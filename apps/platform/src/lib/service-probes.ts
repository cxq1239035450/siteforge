/**
 * @file 任务中心服务自检
 * @description 只读已配置服务的元数据。Rakazo 只核对服务端确认属于本站和当前 Bot 的任务状态，缺少凭据证明时仅探测根地址。
 * 选用本机 CLI 时只核对登录状态，不发送资料，也不产生模型调用。
 */
import { getCrawlerStatus } from "@siteforge/adapters";
import { getAgentStatus, probeAgentReadiness } from "@siteforge/adapters/src/agent";
import { getMastraStatus } from "@siteforge/adapters/src/mastra";
import { getRakazoStatus } from "@siteforge/adapters/src/rakazo";
import type { ServiceProbe } from "@siteforge/contracts";
import { z } from "zod";

const TIMEOUT_MS = 5_000;
const METADATA_LIMIT = 256 * 1024;
const taskState = z.object({ id: z.string(), status: z.string() });
const plugins = z.array(z.object({
  name: z.string(),
  modes: z.array(z.string()),
  status: z.string(),
}));
const workflow = z.object({
  name: z.string().optional(),
  id: z.string().optional(),
  workflowId: z.string().optional(),
  steps: z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]),
});

type Service = "Crawler Hub" | "Mastra" | "Rakazo Tasks";
type Result = Pick<ServiceProbe, "status" | "detail">;

/** 只接受服务端配置的根地址，禁止用户信息、查询参数、片段和隐式协议。 */
function trustedBase(value: string | undefined): string {
  const raw = value?.trim() ?? "";
  const url = URL.parse(raw);
  if (!url || !/^https?:\/\/[^/\\]/i.test(raw) || /[?#\\\r\n]/.test(raw) || url.username || url.password) {
    throw new Error("服务配置无效");
  }
  return url.href.replace(/\/+$/, "");
}

/** 仅构造三个固定 GET 目标，不接受客户端传入的地址、密钥或任务号。 */
function endpoint(name: Service, validatedTaskId?: string) {
  const env = process.env;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (name === "Crawler Hub") {
    const status = getCrawlerStatus();
    if (!status.configured || status.provider !== "crawler-hub") return null;
    headers["X-Client-Name"] = "siteforge";
    headers["X-API-Key"] = env.CRAWLER_HUB_API_KEY!.trim();
    return { url: trustedBase(env.CRAWLER_HUB_URL) + "/api/plugins", headers };
  }
  if (name === "Mastra") {
    const status = getMastraStatus();
    if (!status.configured) return null;
    const id = (status.engine === "codex" ? env.MASTRA_CODEX_WORKFLOW_ID : env.MASTRA_AGY_WORKFLOW_ID)?.trim()
      || status.engine + "-task";
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) return null;
    const key = env.MASTRA_API_KEY?.trim();
    if (key) headers.Authorization = "Bearer " + key;
    return { url: trustedBase(env.MASTRA_API_URL) + "/api/workflows/" + encodeURIComponent(id), headers, id };
  }
  if (!getRakazoStatus().configured) return null;
  const base = trustedBase(env.RAKAZO_URL).replace(/\/api\/v1$/, "");
  if (validatedTaskId === undefined) return { url: base + "/", headers: { Accept: "text/html" } };
  if (typeof validatedTaskId !== "string" || !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,199}$/.test(validatedTaskId)) {
    throw new Error("任务编号格式无效");
  }
  headers.Authorization = "Bearer " + env.RAKAZO_API_KEY!.trim();
  return { url: base + "/api/v1/tasks/" + encodeURIComponent(validatedTaskId), headers, id: validatedTaskId };
}

/** 仅解码受限的 JSON 元数据，避免将登录页或网关错误页判作服务正常。 */
async function readMetadata(response: Response): Promise<unknown> {
  if (!response.body || !/^application\/json\b/i.test(response.headers.get("content-type") ?? "")) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > METADATA_LIMIT) return null;
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    reader.releaseLock();
  }
}

/** 只报告被本次探测直接验证的能力，绝不将任务不存在或 HTML 代理页判作成功。 */
async function classify(name: Service, response: Response, id?: string): Promise<Result> {
  const code = response.status;
  if (name === "Rakazo Tasks" && !id) {
    return {
      status: code === 429 || code >= 500 ? "error" : "unchecked",
      detail: "根地址可达（HTTP " + code + "），未发送凭据，未验证专属 Bot。",
    };
  }
  if (code === 401 || code === 403) {
    return { status: "error", detail: "服务可达，凭据或访问权限被拒绝（HTTP " + code + "）。" };
  }
  if (!response.ok) return { status: "error", detail: "服务可达，接口返回 HTTP " + code + "，请核对配置和服务状态。" };
  const data = await readMetadata(response);
  if (name === "Rakazo Tasks") {
    // Tasks 接口可附带输入和输出，只取顶层编号与状态，不处理任务内容。
    const parsed = taskState.safeParse(data);
    if (!parsed.success || parsed.data.id !== id) {
      return { status: "error", detail: "服务可达，任务编号不匹配或状态格式无效。" };
    }
    if (parsed.data.status !== "completed") {
      return { status: "unchecked", detail: "历史任务可读，但未确认任务已完成。" };
    }
    return { status: "ok", detail: "凭据有效，本站专属 Bot 的已完成任务可读。本次未创建任务。" };
  }
  if (name === "Crawler Hub") {
    const parsed = plugins.safeParse(data);
    if (!parsed.success) return { status: "error", detail: "服务可达，未收到可识别的插件清单。" };
    const firecrawl = parsed.data.find(plugin => plugin.name === "firecrawl");
    if (!firecrawl?.modes.includes("scrape") || firecrawl.status !== "running") {
      return { status: "error", detail: "插件清单可读，未确认 Firecrawl 单页抓取已启用。" };
    }
    return { status: "ok", detail: "Firecrawl 插件运行中，支持单页抓取。本次未抓取网页。" };
  }
  const parsed = workflow.safeParse(data);
  if (!parsed.success || (parsed.data.id ?? parsed.data.workflowId ?? parsed.data.name) !== id) {
    return { status: "error", detail: "服务可达，当前工作流信息缺失或与配置不符。" };
  }
  return { status: "ok", detail: "当前工作流定义可读。本次未执行模型任务。" };
}

/** 限制每个服务的请求时间，错误只映射为固定说明，不记录上游响应。 */
async function probe(name: Service, validatedTaskId?: string): Promise<ServiceProbe> {
  let target;
  try {
    target = endpoint(name, validatedTaskId);
  } catch {
    return { name, status: "error", detail: "服务地址或任务编号无效，未发出请求。", checked_at: null };
  }
  if (!target) return { name, status: "unchecked", detail: "未启用或配置不完整，未发出请求。", checked_at: null };

  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let result: Result;
  let response: Response | undefined;
  try {
    response = await fetch(target.url, {
      method: "GET", redirect: "error", cache: "no-store", headers: target.headers, signal,
    });
    result = await classify(name, response, target.id);
  } catch {
    result = { status: "error", detail: signal.aborted ? "探测超时，请稍后重试。" :
      response ? "服务可达，响应格式异常。" : "连接失败或发生重定向，请核对服务地址。" };
  } finally {
    void response?.body?.cancel().catch(() => undefined);
  }
  return { name, ...result, checked_at: new Date().toISOString() };
}

/** 仅返回所选 CLI 的名称和脱敏登录状态。 */
async function probeLocalAgent(): Promise<ServiceProbe> {
  const { provider, status, detail, checked_at } = await probeAgentReadiness();
  return { name: provider === "codex-cli" ? "Codex CLI" : "AGY CLI", status, detail, checked_at: status === "unchecked" ? null : checked_at };
}

/** 只由服务端传入经本站、当前 Bot 及已完成复核记录核验的任务号，不接受用户提供的编号。 */
export function probeServices(validatedTaskId?: string): Promise<ServiceProbe[]> {
  return Promise.all([
    probe("Crawler Hub"),
    ["agy-cli", "codex-cli"].includes(getAgentStatus().provider) ? probeLocalAgent() : probe("Mastra"),
    probe("Rakazo Tasks", validatedTaskId),
  ]);
}
