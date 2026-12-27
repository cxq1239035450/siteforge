/**
 * @file 本机 Antigravity (AGY) CLI 适配器
 * @description 以 `agy --print --mode plan --sandbox --disable-slash-commands --output-format json` 非交互方式运行只读文本与多模态视觉任务。
 * 每次任务使用独立临时目录，严格白名单过滤环境变量，通过 `--json-schema` 约束结构化输出，通过 `--add-dir` 安全传入隔离图片与长提示词文件。
 */
import { selectedAgentProvider } from "./forge-provider";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { z } from "zod";
import { AgentError } from "./agent-error";

/** 当未显式配置 AGY_CLI_MODEL 时，为 `--mode plan` 提供的跨套餐可用默认模型。 */
export const DEFAULT_AGY_MODEL = "gemini-4-hydrogen-medium";

const MAX_PROMPT_CHARS = 200_000;
const INLINE_PROMPT_MAX_CHARS = 6_000;
const MAX_OUTPUT_BYTES = 1_000_000;
const STDERR_TAIL_CHARS = 4_000;
const PROBE_TIMEOUT_MS = 10_000;
const MAX_IMAGES = 24;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES_TOTAL_BYTES = 24 * 1024 * 1024;

const READ_ONLY_INLINE =
  "只根据下文提供的材料作答。禁止调用任何工具、终端、文件系统或网络，禁止执行任何写操作。仅返回要求的 JSON。\n";
const READ_ONLY_WITH_ATTACHMENTS =
  "只允许以只读方式读取下文明确列出的临时附件文件（提示词或图片）。禁止访问工作区外其他任何文件、禁止执行任何终端命令、禁止联网搜索、禁止任何写操作。仅返回要求的 JSON。\n";

/** 子进程只继承运行与 AGY 登录所需的系统变量，严格剥离站点密钥、数据库与第三方 API Key。 */
const ENV_ALLOWLIST = [
  "PATH",
  "PATHEXT",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "TEMP",
  "TMP",
  "TMPDIR",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "USER",
  "USERNAME",
  "LANG",
  "LC_ALL",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "AGY_HOME",
  "AGY_CONFIG_DIR",
  "AGY_ACCOUNT",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
];

const EffortSchema = z.enum(["none", "low", "medium", "high", "xhigh", "max"]);

const ConfigSchema = z.object({
  provider: z.literal("agy-cli"),
  command: z.string().min(1),
  model: z.string().regex(/^[A-Za-z0-9._:-]{1,80}$/).optional(),
  effort: EffortSchema.optional(),
  taskMs: z.coerce.number().int().min(10_000).max(1_800_000),
  concurrency: z.coerce.number().int().min(1).max(8),
  noServer: z.boolean(),
});

/** AGY CLI 适配器已解析的运行配置。 */
export type AgyCliConfig = z.infer<typeof ConfigSchema>;

/** 随提示词附带给 AGY 模型查看的本地图片，只接受 JPEG、PNG 与 WebP。 */
export interface AgyImageInput {
  data: Buffer;
  ext: ".jpg" | ".png" | ".webp";
}

const AgyJsonEnvelopeSchema = z.object({
  conversation_id: z.string().optional(),
  session_id: z.string().optional(),
  status: z.string().optional(),
  structured_output: z.unknown().optional(),
  result: z.unknown().optional(),
  response: z.unknown().optional(),
  error: z.string().optional(),
  finished_reason: z.string().optional(),
});

/** 本机 AGY CLI 适配器异常，消息仅含固定脱敏说明。 */
export class AgyCliError extends AgentError {}

/** 校验并同步解析本机 `agy` / `agy.exe` 原生可执行文件路径，拒绝 `.cmd/.bat/.ps1` 垫片与任意命令注入。 */
export function resolveAgyBinary(rawBin?: string): string | null {
  const bin = (rawBin ?? process.env.AGY_CLI_BIN ?? "agy").trim();
  if (!bin || /\.(?:cmd|bat|ps1)$/i.test(bin)) return null;

  if (isAbsolute(bin)) {
    try {
      return existsSync(bin) && statSync(bin).isFile() ? bin : null;
    } catch {
      return null;
    }
  }

  if (!/^agy(?:\.exe)?$/i.test(bin)) return null;

  const isWin = process.platform === "win32";
  const names = isWin && !/\.exe$/i.test(bin) ? [`${bin}.exe`, bin] : [bin];
  const pathEnv = process.env.PATH ?? process.env.Path ?? "";

  for (const rawEntry of pathEnv.split(delimiter)) {
    const dir = rawEntry.trim().replace(/^"(.*)"$/, "$1");
    if (!dir) continue;
    for (const name of names) {
      const candidate = join(dir, name);
      try {
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
      } catch {
        // 忽略无权访问的 PATH 目录
      }
    }
  }

  if (isWin) {
    const localAppData = process.env.LOCALAPPDATA?.trim();
    if (localAppData) {
      const fallback = join(localAppData, "agy", "bin", "agy.exe");
      try {
        if (existsSync(fallback) && statSync(fallback).isFile()) return fallback;
      } catch {
        // 忽略回退路径检查异常
      }
    }
  }

  return null;
}

/** 格式化 AGY 引擎展示标识。 */
export function formatAgyEngine(model?: string): string {
  return `agy-cli (${model?.trim() || "default"})`;
}

/** 将布尔型环境变量字符串解析为开关值。 */
function parseFlagEnv(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}

/** 只从服务端环境读取 AGY CLI 配置，并同步确认可执行文件存在。 */
function readConfig() {
  const rawProvider = selectedAgentProvider();
  const resolvedCommand = resolveAgyBinary(process.env.AGY_CLI_BIN);
  return ConfigSchema.safeParse({
    provider: rawProvider,
    command: resolvedCommand ?? "",
    model: process.env.AGY_CLI_MODEL?.trim() || undefined,
    effort: process.env.AGY_CLI_EFFORT?.trim() || undefined,
    taskMs: process.env.AGY_CLI_TIMEOUT_MS?.trim() || 180_000,
    concurrency: process.env.AGY_CLI_CONCURRENCY?.trim() || 2,
    noServer: parseFlagEnv(process.env.AGY_CLI_NO_SERVER),
  });
}

/** 仅在显式选择 AGY 时启用本机 AGY 进程。 */
export function isAgyCliProviderSelected(): boolean {
  const raw = selectedAgentProvider();
  return raw === "agy-cli";
}

/** 只暴露本地 AGY CLI 配置与可执行文件就绪状态，不启动进程，不泄露绝对路径。 */
export function getAgyCliStatus(): { provider: string; configured: boolean; engine: string } {
  if (!isAgyCliProviderSelected()) {
    return { provider: "disabled", configured: false, engine: "" };
  }
  const config = readConfig();
  return {
    provider: "agy-cli",
    configured: config.success,
    engine: config.success ? formatAgyEngine(config.data.model) : "",
  };
}

/** 构造 AGY 子进程环境变量白名单，Windows 下按大写去重匹配。 */
export function buildAgyChildEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV };
  const wanted = new Set(ENV_ALLOWLIST);
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && wanted.has(key.toUpperCase())) env[key] = value;
  }
  return env;
}

/** 组装只读 `agy --print` 参数：启用 plan 模式、沙箱、禁用斜杠命令、JSON 输出与结构化 Schema。 */
export function buildAgyArgs(
  config: Pick<AgyCliConfig, "model" | "effort" | "taskMs" | "noServer">,
  options: {
    prompt: string;
    schemaFile?: string;
    addDirs?: string[];
  },
): string[] {
  const timeoutSeconds = Math.max(10, Math.ceil(config.taskMs / 1000));
  const effectiveModel = config.model ?? DEFAULT_AGY_MODEL;
  return [
    ...(config.noServer ? ["--no-server"] : []),
    "--mode",
    "plan",
    "--sandbox",
    "--disable-slash-commands",
    "--output-format",
    "json",
    "--model",
    effectiveModel,
    ...(config.effort ? ["--effort", config.effort] : []),
    ...(options.schemaFile ? ["--json-schema", options.schemaFile] : []),
    "--print-timeout",
    `${timeoutSeconds}s`,
    ...(options.addDirs ?? []).flatMap((dir) => ["--add-dir", dir]),
    "--print",
    options.prompt,
  ];
}

/** 去除外层 Markdown 代码围栏。 */
function stripCodeFence(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1").trim();
}

/** 从可能包含重复块或附加说明的回复中提取最后一个合法 JSON 对象或数组。 */
function extractLastValidJson(text: string): string | null {
  const trimmed = stripCodeFence(text);
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    // 继续尝试向后提取末尾 JSON 块
  }

  for (let i = trimmed.length - 1; i >= 0; i--) {
    const ch = trimmed[i];
    if (ch !== "}" && ch !== "]") continue;
    const open = ch === "}" ? "{" : "[";
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let j = i; j >= 0; j--) {
      const c = trimmed[j];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') {
        inString = true;
        continue;
      }
      if (c === ch) depth++;
      else if (c === open) {
        depth--;
        if (depth === 0) {
          const candidate = trimmed.slice(j, i + 1);
          try {
            JSON.parse(candidate);
            return candidate;
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

/** 尝试将 stdout 解析为 JSON 对象（兼容前置日志行）。 */
function parseJsonObjectFromStdout(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    const direct: unknown = JSON.parse(trimmed);
    if (direct && typeof direct === "object" && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    // 尝试按行从末尾解析
  }

  const lines = trimmed.split(/\r?\n/).reverse();
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith("{") || !line.endsWith("}")) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // 跳过非 JSON 行
    }
  }
  return null;
}

/** 根据退出码与错误摘要返回固定脱敏故障说明，绝不回显原始提示词或凭据。 */
export function describeAgyFailure(code: number | null, detailText: string): string {
  return classifyAgyFailure(code, detailText).message;
}

/** 用固定错误类型标记仅适用于只读调用的临时中断，避免按翻译后的报错文本判断。 */
function classifyAgyFailure(code: number | null, detailText: string): AgyCliError {
  if (/not logged in|login required|unauthenticated|unauthori[sz]ed|\b401\b|invalid (?:api key|credentials)|token (?:has )?expired|oauth/i.test(detailText)) {
    return new AgyCliError("AGY CLI 未登录或凭据已失效，请在服务器上运行 agy login");
  }
  if (/\b403\b|access denied|permission denied|forbidden|not authorized/i.test(detailText))
    return new AgyCliError("AGY CLI 无权执行此任务，请核对账号和沙箱权限");
  if (/\b429\b|resource_exhausted|rate limit|usage limit|quota/i.test(detailText)) {
    return new AgyCliError("AGY CLI 调用额度受限（HTTP 429），请稍后重试");
  }
  if (/plan model not specified|invalid model|unknown model|model not found/i.test(detailText)) {
    return new AgyCliError("AGY CLI 模型配置无效，请检查 AGY_CLI_MODEL 或运行 agy models 核对");
  }
  if (/print_timeout|deadline_exceeded|timed out|timeout/i.test(detailText)) {
    return new AgyCliError("AGY CLI 任务执行超时", true);
  }
  if (/\b(?:502|503|504)\b|service unavailable|bad gateway|unavailable/i.test(detailText)) {
    return new AgyCliError("AGY CLI 上游服务暂不可用（HTTP 503）");
  }
  return new AgyCliError("AGY CLI 任务未成功完成（退出码 " + (code ?? "无") + "）", code === 3);
}

/** 解析 `agy --output-format json` 标准输出信封，优先提取结构化 `structured_output`。 */
export function parseAgyJsonOutput(
  stdout: string,
  hasSchema: boolean,
): { text: string; conversationId: string } {
  if (Buffer.byteLength(stdout, "utf8") > MAX_OUTPUT_BYTES) {
    throw new AgyCliError("AGY CLI 返回内容过长");
  }
  const trimmed = stdout.trim();
  if (!trimmed) throw new AgyCliError("AGY CLI 返回了空结果", true);

  const obj = parseJsonObjectFromStdout(trimmed);
  const looksLikeEnvelope =
    obj !== null &&
    ("status" in obj ||
      "structured_output" in obj ||
      "response" in obj ||
      "result" in obj ||
      "conversation_id" in obj ||
      "session_id" in obj ||
      "error" in obj);

  if (obj && looksLikeEnvelope) {
    const parsed = AgyJsonEnvelopeSchema.safeParse(obj);
    if (!parsed.success) {
      throw new AgyCliError("AGY CLI 输出信封格式无效");
    }
    const env = parsed.data;
    if (env.status && env.status.toUpperCase() !== "SUCCESS") {
      throw classifyAgyFailure(null, `${env.error ?? ""} ${env.finished_reason ?? ""}`);
    }
    const conversationId = (env.conversation_id ?? env.session_id ?? "").trim();

    let text = "";
    if (env.structured_output !== undefined && env.structured_output !== null) {
      text =
        typeof env.structured_output === "string"
          ? stripCodeFence(env.structured_output)
          : JSON.stringify(env.structured_output);
    } else if (env.result !== undefined && env.result !== null) {
      text =
        typeof env.result === "string"
          ? stripCodeFence(env.result)
          : JSON.stringify(env.result);
    } else if (env.response !== undefined && env.response !== null) {
      if (typeof env.response === "string") {
        const cleaned = stripCodeFence(env.response);
        text = hasSchema ? (extractLastValidJson(cleaned) ?? cleaned) : cleaned;
      } else {
        text = JSON.stringify(env.response);
      }
    }

    if (!text.trim()) throw new AgyCliError("AGY CLI 返回了空结果", true);
    return { text: text.trim(), conversationId };
  }

  const fallback = hasSchema ? (extractLastValidJson(trimmed) ?? stripCodeFence(trimmed)) : stripCodeFence(trimmed);
  if (!fallback) throw new AgyCliError("AGY CLI 返回了空结果", true);
  return { text: fallback, conversationId: "" };
}

let running = 0;
const waiting: Array<() => void> = [];

/** 限制同时运行的 AGY 进程数，排队期间支持取消信号。 */
function acquireSlot(limit: number, signal: AbortSignal): Promise<() => void> {
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else running--;
  };
  if (running < limit) {
    running++;
    return Promise.resolve(release);
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const index = waiting.indexOf(grant);
      if (index >= 0) waiting.splice(index, 1);
      reject(new AgyCliError("已停止等待 AGY CLI 任务"));
    };
    const grant = () => {
      signal.removeEventListener("abort", onAbort);
      resolve(release);
    };
    if (signal.aborted) return onAbort();
    waiting.push(grant);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** 终止 AGY 及其派生进程，Windows 使用 taskkill 结束整棵进程树。 */
export function killAgyProcessTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      }).on("error", () => undefined);
    } else {
      process.kill(-child.pid, "SIGKILL");
    }
  } catch {
    child.kill("SIGKILL");
  }
}

/** 执行一次非交互 `agy --print` 子进程并收集 JSON 标准输出与末尾错误日志。 */
function execAgy(
  command: string,
  args: string[],
  cwd: string,
  stop: AbortSignal,
): Promise<{ stdout: string; stderrTail: string }> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stdoutOverflow = false;
    let stderrTail = "";
    let settled = false;

    const child = spawn(command, args, {
      cwd,
      env: buildAgyChildEnv(),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      stop.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve({ stdout, stderrTail });
    };

    const onAbort = () => {
      killAgyProcessTree(child);
      finish(new AgyCliError("AGY CLI 任务已停止"));
    };

    stop.addEventListener("abort", onAbort, { once: true });
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (stdoutOverflow) return;
      stdout += chunk;
      if (Buffer.byteLength(stdout, "utf8") > MAX_OUTPUT_BYTES + 65_536) {
        stdoutOverflow = true;
        killAgyProcessTree(child);
        finish(new AgyCliError("AGY CLI 返回内容过长"));
      }
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
    });

    child.once("error", (error: NodeJS.ErrnoException) => {
      finish(
        new AgyCliError(
          error.code === "ENOENT"
            ? "找不到 AGY CLI，请安装或设置 AGY_CLI_BIN"
            : "无法启动 AGY CLI",
        ),
      );
    });

    child.once("close", (code) => {
      if (code === 0) {
        finish();
        return;
      }
      const envObj = parseJsonObjectFromStdout(stdout);
      const envError = typeof envObj?.error === "string" ? envObj.error : "";
      const envReason = typeof envObj?.finished_reason === "string" ? envObj.finished_reason : "";
      finish(classifyAgyFailure(code, `${envError} ${envReason} ${stderrTail}`));
    });

    child.stdin?.on("error", () => undefined);
    child.stdin?.end();
    if (stop.aborted) onAbort();
  });
}

/** 在独立隔离临时目录中运行一次只读 AGY CLI 文本或多模态任务，结束后自动清理临时目录。 */
export async function runAgyCliTask(
  prompt: string,
  signal?: AbortSignal,
  jsonSchema?: Record<string, unknown>,
  images: AgyImageInput[] = [],
  overrides?: Pick<AgyCliConfig, "model" | "effort" | "taskMs" | "noServer">,
): Promise<{ text: string; runId: string; engine: string }> {
  const settings = readConfig();
  if (!settings.success) throw new AgyCliError("AGY CLI 未配置或配置无效");
  const validated = ConfigSchema.safeParse({ ...settings.data, ...overrides });
  if (!validated.success) throw new AgyCliError("AGY CLI 任务配置无效");
  const config = validated.data;

  if (!prompt.trim()) throw new AgyCliError("AGY CLI 任务内容为空");
  if (images.length > MAX_IMAGES) {
    throw new AgyCliError("单次任务最多附带 " + MAX_IMAGES + " 张图片");
  }
  if (
    images.some(
      (image) =>
        image.data.byteLength > MAX_IMAGE_BYTES ||
        ![".jpg", ".png", ".webp"].includes(image.ext),
    )
  ) {
    throw new AgyCliError("附带图片格式不支持或单张超过 8 MiB");
  }
  if (images.reduce((sum, image) => sum + image.data.byteLength, 0) > MAX_IMAGES_TOTAL_BYTES) {
    throw new AgyCliError("附带图片总量超过 24 MiB");
  }
  if (prompt.length > MAX_PROMPT_CHARS) {
    throw new AgyCliError("AGY CLI 任务超过 " + MAX_PROMPT_CHARS + " 字符，请精简资料");
  }

  const engine = formatAgyEngine(config.model);
  const timeout = AbortSignal.timeout(config.taskMs);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let release: (() => void) | undefined;
  let dir: string | undefined;

  try {
    release = await acquireSlot(config.concurrency, stop);
    dir = await mkdtemp(join(tmpdir(), "siteforge-agy-"));
    const workDir = join(dir, "work");
    await mkdir(workDir);

    let schemaFile: string | undefined;
    if (jsonSchema !== undefined) {
      schemaFile = join(dir, "schema.json");
      await writeFile(schemaFile, JSON.stringify(jsonSchema), "utf8");
    }

    const addDirs: string[] = [];
    const imageFiles: string[] = [];
    if (images.length > 0) {
      const imageDir = join(dir, "images");
      await mkdir(imageDir);
      for (const [index, image] of images.entries()) {
        const file = join(imageDir, `image-${String(index + 1).padStart(2, "0")}${image.ext}`);
        await writeFile(file, image.data);
        imageFiles.push(file);
      }
      addDirs.push(imageDir);
    }

    const imageHeader = imageFiles.length
      ? [
          "【附带视觉图片 — 请务必先使用只读文件读取工具逐一查看下方全部图片再作答】",
          ...imageFiles.map((file, idx) => `- 图片 ${idx + 1}: ${file}`),
          "",
        ].join("\n")
      : "";

    const prefix =
      imageFiles.length > 0 || prompt.length > INLINE_PROMPT_MAX_CHARS
        ? READ_ONLY_WITH_ATTACHMENTS
        : READ_ONLY_INLINE;
    const fullTask = prefix + imageHeader + prompt;

    if (fullTask.length > MAX_PROMPT_CHARS + 4_000) {
      throw new AgyCliError("AGY CLI 任务超过 " + MAX_PROMPT_CHARS + " 字符，请精简资料");
    }

    let cliPrompt: string;
    if (fullTask.length > INLINE_PROMPT_MAX_CHARS) {
      const promptDir = join(dir, "prompt");
      await mkdir(promptDir);
      const promptFile = join(promptDir, "task-prompt.md");
      await writeFile(promptFile, fullTask, "utf8");
      addDirs.push(promptDir);
      cliPrompt = imageFiles.length
        ? [
            READ_ONLY_WITH_ATTACHMENTS.trim(),
            `请先读取完整任务说明文件：${promptFile}`,
            "并务必逐一查看下列全部附带图片文件后再输出严格 JSON：",
            ...imageFiles.map((file, idx) => `- 图片 ${idx + 1}: ${file}`),
          ].join("\n")
        : `${READ_ONLY_WITH_ATTACHMENTS.trim()}\n请先读取完整任务说明文件：${promptFile}\n严格按文件中的全部约束作答，仅返回要求的 JSON。`;
    } else {
      cliPrompt = fullTask;
    }

    const args = buildAgyArgs(config, {
      prompt: cliPrompt,
      schemaFile,
      addDirs,
    });

    const { stdout } = await execAgy(config.command, args, workDir, stop);
    const parsed = parseAgyJsonOutput(stdout, jsonSchema !== undefined);
    const runId = parsed.conversationId
      ? `siteforge-agy-${parsed.conversationId}`
      : `siteforge-agy-${randomUUID()}`;
    return { text: parsed.text, runId, engine };
  } catch (error) {
    if (signal?.aborted) throw new AgyCliError("AGY CLI 任务已取消");
    if (timeout.aborted) throw new AgyCliError("AGY CLI 任务执行超时", true);
    if (error instanceof AgyCliError) throw error;
    throw new AgyCliError("AGY CLI 任务结果无法读取");
  } finally {
    release?.();
    if (dir) {
      await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(
        () => undefined,
      );
    }
  }
}

/** 只运行 `agy login --status` 核对本机登录状态，不输出账号信息，不发送任何资料，不消耗模型额度。 */
export async function probeAgyCli(): Promise<{
  status: "ok" | "error" | "unchecked";
  detail: string;
}> {
  if (!isAgyCliProviderSelected()) {
    return { status: "unchecked", detail: "未启用或配置不完整，未启动进程。" };
  }
  const settings = readConfig();
  if (!settings.success) {
    return {
      status: "error",
      detail: "找不到 AGY CLI 可执行文件或配置无效，请安装 agy 或设置 AGY_CLI_BIN。",
    };
  }

  const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS);
  return new Promise((resolve) => {
    let settled = false;
    const child = spawn(settings.data.command, ["login", "--status"], {
      cwd: tmpdir(),
      env: buildAgyChildEnv(),
      stdio: "ignore",
      windowsHide: true,
      detached: process.platform !== "win32",
    });

    const done = (result: { status: "ok" | "error" | "unchecked"; detail: string }) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      resolve(result);
    };

    const onAbort = () => {
      killAgyProcessTree(child);
      done({ status: "error", detail: "AGY CLI 状态检查超时。" });
    };

    signal.addEventListener("abort", onAbort, { once: true });
    child.once("error", (error: NodeJS.ErrnoException) =>
      done({
        status: "error",
        detail:
          error.code === "ENOENT"
            ? "找不到 AGY CLI，请安装或设置 AGY_CLI_BIN。"
            : "无法启动 AGY CLI。",
      }),
    );
    child.once("close", (code) =>
      done(
        code === 0
          ? { status: "ok", detail: "本机 AGY CLI 已登录。本次未执行模型任务。" }
          : { status: "error", detail: "AGY CLI 未登录或登录状态无效，请在服务器上运行 agy login。" },
      ),
    );
  });
}
