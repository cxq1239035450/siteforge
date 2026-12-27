/**
 * @file Mastra 工作流 HTTP 适配器
 * @description 按 KnowFrame 的运行协议调用只读文本任务。只校验传输结果，业务内容由调用方检查。
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AgentError } from "./agent-error";

const GRACE_MS = 60_000;
const AGY_INLINE_LIMIT = 8_000;
const MAX_IMAGES = 16;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES_TOTAL_BYTES = 24 * 1024 * 1024;
const VISION_MODEL_RE = /(?:gemini|gpt-4o|gpt-4\.1|gpt-5|claude-3|claude-4|claude-sonnet|claude-opus|qwen-?2?\.?5?-?vl|llava|pixtral)/i;
const READ_ONLY = "只根据下文提供的材料作答。禁止使用工具、终端、文件系统或网络，禁止执行任何写操作。仅返回要求的 JSON。\n";

/** 随 Mastra 多模态任务附带的图片载荷，仅接受 JPEG、PNG 与 WebP。 */
export interface MastraImageInput {
  data: Buffer;
  ext: ".jpg" | ".png" | ".webp";
}
const EngineSchema = z.enum(["agy", "codex"]);
const ConfigSchema = z.object({
  provider: z.literal("mastra"),
  engine: EngineSchema,
  url: z.string().url().refine((text) => {
    try {
      const url = new URL(text);
      return ["http:", "https:"].includes(url.protocol) &&
        !url.username && !url.password && !url.search && !url.hash;
    } catch {
      return false;
    }
  }),
  workflow: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  requestMs: z.coerce.number().int().positive().max(1_800_000),
  pollMs: z.coerce.number().int().positive().max(1_800_000),
  taskMs: z.coerce.number().int().positive().max(1_800_000),
});
type Config = z.infer<typeof ConfigSchema>;

const RunSchema = z.object({ status: z.string().min(1), result: z.unknown().optional() });
const ResultSchema = z.object({
  output: z.string().trim().min(1),
  engine: EngineSchema,
  durationMs: z.number().finite().nonnegative(),
});
const AgyEnvelopeSchema = z.object({
  status: z.literal("SUCCESS").nullish(),
  structured_output: z.unknown().optional(),
  response: z.unknown().optional(),
});

export class MastraError extends AgentError {}
class RequestTimeout extends MastraError {}

/** 只从服务端环境读取已声明的工作流配置。 */
function readConfig() {
  const engine = process.env.MASTRA_ASSISTANT_ENGINE?.trim() || process.env.MASTRA_ENGINE?.trim() || "agy";
  const workflow = engine === "codex" ? process.env.MASTRA_CODEX_WORKFLOW_ID : process.env.MASTRA_AGY_WORKFLOW_ID;
  return ConfigSchema.safeParse({
    provider: process.env.AGENT_PROVIDER?.trim(),
    url: process.env.MASTRA_API_URL?.trim(),
    engine,
    workflow: workflow?.trim() || engine + "-task",
    requestMs: process.env.MASTRA_REQUEST_TIMEOUT_MS || 30_000,
    pollMs: process.env.MASTRA_POLL_INTERVAL_MS || 3_000,
    taskMs: process.env.MASTRA_TASK_TIMEOUT_MS || 120_000,
  });
}

/** 只暴露配置状态，不探测远端，也不向前端透露地址或令牌。 */
export function getMastraStatus(): { provider: string; configured: boolean; engine: string } {
  const config = readConfig();
  const provider = process.env.AGENT_PROVIDER?.trim() === "mastra" ? "mastra" : "disabled";
  return { provider, configured: config.success, engine: config.success ? config.data.engine : "" };
}

/** 检测 Mastra 工作流是否已声明支持多模态图像输入（MASTRA_VISION=1 或指定视觉模型）。 */
export function mastraSupportsVision(): boolean {
  const config = readConfig();
  if (!config.success) return false;
  const flag = process.env.MASTRA_VISION?.trim().toLowerCase();
  if (flag === "0" || flag === "false") return false;
  if (flag === "1" || flag === "true") return true;
  const modelHint = process.env.MASTRA_VISION_MODEL?.trim() || process.env.MASTRA_MODEL?.trim() || "";
  return Boolean(modelHint && VISION_MODEL_RE.test(modelHint));
}

/** 将受控图片扩展名映射为标准 MIME 类型。 */
function imageExtToMime(ext: MastraImageInput["ext"]): string {
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

/** 提取 agy 信封或 Codex 正文，保留原始业务 JSON 和调用者的校验标记。 */
function extractOutput(engine: Config["engine"], output: string): string {
  let text = output;
  if (engine === "agy") {
    const envelope = AgyEnvelopeSchema.safeParse(JSON.parse(output));
    if (!envelope.success) throw new MastraError("Mastra 的 agy 任务未返回有效结果");
    const { structured_output: value, response } = envelope.data;
    text = value && typeof value === "object" && !Array.isArray(value)
      ? JSON.stringify(value) : typeof response === "string" ? response : "";
  }
  const content = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1").trim();
  if (!content) throw new MastraError("Mastra 返回了空结果");
  return content;
}

/** 单次请求受任务取消和请求超时共同约束，错误内容不回传上游响应、请求地址或密钥。 */
async function request(
  config: Config,
  path: string,
  signal: AbortSignal,
  body?: Record<string, unknown>,
): Promise<z.infer<typeof RunSchema> | null> {
  const key = process.env.MASTRA_API_KEY?.trim();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (key) headers.Authorization = "Bearer " + key;
  if (body) headers["Content-Type"] = "application/json";
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), config.requestMs);
  try {
    const endpoint = config.url.replace(/\/+$/, "") + "/api/workflows/" + encodeURIComponent(config.workflow);
    const response = await fetch(endpoint + path, {
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([signal, timeout.signal]),
    });
    if (!body && response.status === 404) return null;
    if (!response.ok) throw new MastraError("Mastra 请求失败（HTTP " + response.status + "）");
    if (body) {
      await response.body?.cancel();
      return null;
    }
    const parsed = RunSchema.safeParse(await response.json());
    if (!parsed.success) throw new MastraError("Mastra 的运行状态格式无效");
    return parsed.data;
  } catch (error) {
    if (timeout.signal.aborted) throw new RequestTimeout("Mastra 请求超时");
    if (error instanceof MastraError) throw error;
    throw new MastraError("无法读取 Mastra 工作流响应");
  } finally {
    clearTimeout(timer);
  }
}

/** 取消等待时立即中止当前轮询间隔。 */
function waitForPoll(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, delay);
    function onAbort() {
      clearTimeout(timer);
      reject(new MastraError("已停止等待 Mastra 任务"));
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** 使用独立的短超时发送取消请求，保留导致取消的原始错误。 */
async function cancelRun(config: Config, runPath: string): Promise<void> {
  try {
    await request(config, runPath + "/cancel", AbortSignal.timeout(2_000), {});
  } catch {
    // 远端取消失败时，仍然向调用方报告本地超时或取消。
  }
}

/** 只通过 HTTP 创建、启动并轮询同一工作流。任务之间不共享运行标识或本地文件；启用视觉时可随载荷附带受控图片。 */
export async function runMastraTask(
  prompt: string,
  signal?: AbortSignal,
  jsonSchema?: Record<string, unknown>,
  images: MastraImageInput[] = [],
): Promise<{ text: string; runId: string; engine: string }> {
  const settings = readConfig();
  if (!settings.success) throw new MastraError("Mastra 未配置或配置无效");
  const config = settings.data;
  if (!prompt.trim()) throw new MastraError("Mastra 任务内容为空");
  if (images.length) {
    if (!mastraSupportsVision()) {
      throw new MastraError("当前 Mastra 未启用多模态读图，请配置 MASTRA_VISION=1 或指定视觉模型");
    }
    if (images.length > MAX_IMAGES) throw new MastraError("单次任务最多附带 " + MAX_IMAGES + " 张图片");
    if (images.some((image) => image.data.byteLength > MAX_IMAGE_BYTES || ![".jpg", ".png", ".webp"].includes(image.ext))) {
      throw new MastraError("附带图片格式不支持或单张超过 8 MiB");
    }
    if (images.reduce((sum, image) => sum + image.data.byteLength, 0) > MAX_IMAGES_TOTAL_BYTES) {
      throw new MastraError("附带图片总量超过 24 MiB");
    }
  }
  const encodedImages = images.map((image) => ({
    mimeType: imageExtToMime(image.ext),
    data: image.data.toString("base64"),
  }));
  const task = READ_ONLY + prompt;
  if (config.engine === "agy" && task.length > AGY_INLINE_LIMIT) {
    throw new MastraError("agy 任务超过 8000 字符，请精简资料或改用 codex");
  }
  // 入口没有租户幂等键，不能用提示词摘要跨租户复用历史运行。
  const runId = "siteforge-" + randomUUID();
  const runPath = "/runs/" + runId;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), config.taskMs + GRACE_MS);
  const stop = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal;
  const getRun = () => request(config, runPath + "?fields=result,error", stop);
  let active = false;
  try {
    stop.throwIfAborted();
    let run = await getRun();
    if (!run) {
      await request(config, "/create-run?runId=" + runId, stop, {});
    }
    active = !run || run.status === "pending" || run.status === "running";
    if (!run || run.status === "pending") {
      await request(config, "/start?runId=" + runId, stop, {
        inputData: {
          task,
          timeoutMs: config.taskMs,
          mode: "plan",
          webSearch: false,
          outputFormat: "json",
          ...(jsonSchema === undefined ? {} : { jsonSchema }),
          ...(encodedImages.length ? { images: encodedImages } : {}),
        },
      });
    }
    while (!run || run.status === "running" || run.status === "pending") {
      await waitForPoll(config.pollMs, stop);
      run = await getRun();
      if (!run) throw new MastraError("Mastra 运行记录已丢失，请重新提交");
    }
    active = false;
    if (run.status !== "success") throw new MastraError("Mastra 工作流未成功完成");
    const parsed = ResultSchema.safeParse(run.result);
    if (!parsed.success || parsed.data.engine !== config.engine) {
      throw new MastraError("Mastra 返回的任务结果格式或引擎不符");
    }
    return { text: extractOutput(config.engine, parsed.data.output), runId, engine: parsed.data.engine };
  } catch (error) {
    if (active && (stop.aborted || error instanceof RequestTimeout)) await cancelRun(config, runPath);
    if (signal?.aborted) throw new MastraError("Mastra 任务已取消");
    if (timeout.signal.aborted) throw new MastraError("Mastra 工作流执行超时");
    if (error instanceof MastraError) throw error;
    throw new MastraError("Mastra 任务结果无法解析");
  } finally {
    clearTimeout(timer);
  }
}
