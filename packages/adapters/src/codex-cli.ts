/**
 * @file 本机 Codex CLI 适配器
 * @description 以 `codex exec` 非交互方式运行只读文本任务。每次任务使用独立空目录，不加载用户配置、
 * MCP 服务、插件与钩子，关闭联网搜索和命令工具，并在只读沙箱中执行。提示词经标准输入传递，不写日志。
 */
import { selectedAgentProvider } from "./forge-provider";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { AgentError } from "./agent-error";

const ENGINE = "codex-cli";
const MAX_PROMPT_CHARS = 200_000;
const MAX_OUTPUT_BYTES = 1_000_000;
const STDERR_TAIL_CHARS = 4_000;
const PROBE_TIMEOUT_MS = 8_000;
const MAX_IMAGES = 24;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES_TOTAL_BYTES = 24 * 1024 * 1024;
const READ_ONLY = "只根据下文提供的材料作答。禁止调用任何工具、终端、文件系统或网络，禁止执行任何写操作。仅返回要求的 JSON。\n";
/** 关闭与文本抽取无关的内置能力，缩小不可信资料可触达的工具面。 */
const DISABLED_FEATURES = [
  "shell_tool", "unified_exec", "multi_agent", "image_generation", "apps", "plugins", "goals", "view_image",
  "hooks", "computer_use", "browser_use", "in_app_browser", "tool_suggest", "sleep_tool",
  "skill_mcp_dependency_install", "skill_search", "code_mode_host",
];
/** 子进程只继承运行和登录所需的系统变量，避免把数据库、会话或第三方密钥带给模型进程。 */
const ENV_ALLOWLIST = [
  "PATH", "PATHEXT", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "TEMP", "TMP", "TMPDIR",
  "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "USER", "USERNAME",
  "LANG", "LC_ALL", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "CODEX_HOME", "CODEX_API_KEY",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR",
];

const ConfigSchema = z.object({
  provider: z.literal("codex-cli"),
  command: z.string().min(1).refine((value) => {
    if (/\.(?:cmd|bat|ps1)$/i.test(value)) return false;
    if (!isAbsolute(value)) return /^codex(?:\.exe)?$/i.test(value);
    return existsSync(value) && statSync(value).isFile();
  }),
  model: z.string().regex(/^[A-Za-z0-9._:-]{1,80}$/).optional(),
  reasoning: z.enum(["minimal", "low", "medium", "high", "xhigh"]),
  taskMs: z.coerce.number().int().min(10_000).max(1_800_000),
  concurrency: z.coerce.number().int().min(1).max(8),
});
type Config = z.infer<typeof ConfigSchema>;

/** 随提示词附带给模型查看的图片，只接受 JPEG、PNG 与 WebP。 */
export interface CodexImageInput {
  data: Buffer;
  ext: ".jpg" | ".png" | ".webp";
}

export class CodexCliError extends AgentError {}

/** 只从服务端环境读取 Codex CLI 配置。 */
export function readCodexConfig() {
  return ConfigSchema.safeParse({
    provider: selectedAgentProvider(),
    command: process.env.CODEX_CLI_PATH?.trim() || "codex",
    model: process.env.CODEX_CLI_MODEL?.trim() || undefined,
    reasoning: process.env.CODEX_CLI_REASONING?.trim() || "low",
    taskMs: process.env.CODEX_CLI_TIMEOUT_MS?.trim() || 300_000,
    concurrency: process.env.CODEX_CLI_CONCURRENCY?.trim() || 2,
  });
}

/** 只暴露配置是否就绪，不启动进程，也不透露可执行文件路径。 */
export function getCodexCliStatus(): { provider: string; configured: boolean; engine: string } {
  const config = readCodexConfig();
  const provider = selectedAgentProvider() === "codex-cli" ? "codex-cli" : "disabled";
  return { provider, configured: config.success, engine: config.success ? ENGINE : "" };
}

/** 构造子进程环境变量白名单，Windows 下变量名大小写不敏感。 */
function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV };
  const wanted = new Set(ENV_ALLOWLIST);
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && wanted.has(key.toUpperCase())) env[key] = value;
  }
  return env;
}

/** 组装 `codex exec` 参数：只读沙箱、忽略用户配置与规则、不持久化会话、不联网搜索。 */
export function buildCodexArgs(
  config: Pick<Config, "model" | "reasoning">,
  paths: { workDir: string; outputFile: string; schemaFile?: string; imageFiles?: string[] },
): string[] {
  return [
    "exec", "-",
    "--ignore-user-config", "--ignore-rules",
    "--sandbox", "read-only",
    "--ephemeral", "--skip-git-repo-check",
    "--color", "never",
    "--cd", paths.workDir,
    "-c", 'web_search="disabled"',
    "-c", "project_doc_max_bytes=0",
    "-c", `model_reasoning_effort="${config.reasoning}"`,
    ...DISABLED_FEATURES.flatMap((feature) => ["--disable", feature]),
    ...(config.model ? ["--model", config.model] : []),
    ...(paths.schemaFile ? ["--output-schema", paths.schemaFile] : []),
    // 图片只作为首条消息的附件交给 CLI 读取，模型侧的 view_image 等工具仍保持关闭。
    ...(paths.imageFiles ?? []).flatMap((file) => ["--image", file]),
    "--output-last-message", paths.outputFile,
  ];
}

let running = 0;
const waiting: Array<() => void> = [];

/** 限制同时运行的 Codex 进程数，排队期间可被取消。 */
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
      reject(new CodexCliError("已停止等待 Codex CLI 任务"));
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

/** 终止 Codex 及其派生进程，Windows 使用 taskkill 结束整棵进程树。 */
function killTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => undefined);
    } else {
      process.kill(-child.pid, "SIGKILL");
    }
  } catch {
    child.kill("SIGKILL");
  }
}

/** 根据退出码与标准错误末尾判断失败类型，只返回固定说明，不回显进程输出。 */
function describeFailure(code: number | null, stderrTail: string): string {
  if (/not logged in|login required|unauthori[sz]ed|\b401\b|invalid api key|token (?:has )?expired/i.test(stderrTail)) {
    return "Codex CLI 未登录或凭据已失效，请在服务器上运行 codex login";
  }
  if (/\b429\b|rate limit|usage limit|quota/i.test(stderrTail)) return "Codex CLI 调用额度受限（HTTP 429），请稍后重试";
  if (/\b(?:502|503|504)\b|service unavailable|bad gateway/i.test(stderrTail)) return "Codex CLI 上游服务暂不可用（HTTP 503）";
  return "Codex CLI 任务未成功完成（退出码 " + (code ?? "无") + "）";
}

/** 运行一次 `codex exec` 并等待退出，提示词只经标准输入传入。 */
export function execCodex(command: string, args: string[], cwd: string, prompt: string, stop: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let stderrTail = "";
    let settled = false;
    const child = spawn(command, args, {
      cwd,
      env: childEnv(),
      stdio: ["pipe", "ignore", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      stop.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onAbort = () => {
      killTree(child);
      finish(new CodexCliError("Codex CLI 任务已停止"));
    };
    stop.addEventListener("abort", onAbort, { once: true });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
    });
    child.once("error", (error: NodeJS.ErrnoException) => {
      finish(new CodexCliError(error.code === "ENOENT" ? "找不到 Codex CLI，请安装或设置 CODEX_CLI_PATH" : "无法启动 Codex CLI"));
    });
    child.once("close", (code) => {
      if (code === 0) finish();
      else finish(new CodexCliError(describeFailure(code, stderrTail)));
    });
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(prompt, "utf8");
    if (stop.aborted) onAbort();
  });
}

/** 读取模型最终回复，去掉可能的 Markdown 代码围栏，超长或为空时拒收。 */
async function readOutput(file: string): Promise<string> {
  let raw: Buffer;
  try {
    raw = await readFile(file);
  } catch {
    throw new CodexCliError("Codex CLI 未写出最终回复", true);
  }
  if (raw.byteLength > MAX_OUTPUT_BYTES) throw new CodexCliError("Codex CLI 返回内容过长");
  const content = raw.toString("utf8").trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1").trim();
  if (!content) throw new CodexCliError("Codex CLI 返回了空结果", true);
  return content;
}

/** 在独立临时目录中运行一次只读 Codex 任务，结束后删除目录，任务之间不共享文件或会话。 */
export async function runCodexCliTask(
  prompt: string,
  signal?: AbortSignal,
  jsonSchema?: Record<string, unknown>,
  images: CodexImageInput[] = [],
  overrides?: Pick<Config, "model" | "reasoning" | "taskMs">,
): Promise<{ text: string; runId: string; engine: string }> {
  const settings = readCodexConfig();
  if (!settings.success) throw new CodexCliError("Codex CLI 未配置或配置无效");
  const validated = ConfigSchema.safeParse({ ...settings.data, ...overrides });
  if (!validated.success) throw new CodexCliError("Codex CLI 任务配置无效");
  const config = validated.data;
  if (!prompt.trim()) throw new CodexCliError("Codex CLI 任务内容为空");
  if (images.length > MAX_IMAGES) throw new CodexCliError("单次任务最多附带 " + MAX_IMAGES + " 张图片");
  if (images.some((image) => image.data.byteLength > MAX_IMAGE_BYTES || ![".jpg", ".png", ".webp"].includes(image.ext))) {
    throw new CodexCliError("附带图片格式不支持或单张超过 8 MiB");
  }
  if (images.reduce((sum, image) => sum + image.data.byteLength, 0) > MAX_IMAGES_TOTAL_BYTES) {
    throw new CodexCliError("附带图片总量超过 24 MiB");
  }
  const task = READ_ONLY + prompt;
  if (task.length > MAX_PROMPT_CHARS) throw new CodexCliError("Codex CLI 任务超过 " + MAX_PROMPT_CHARS + " 字符，请精简资料");
  const runId = "siteforge-codex-" + randomUUID();
  const timeout = AbortSignal.timeout(config.taskMs);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let release: (() => void) | undefined;
  let dir: string | undefined;
  try {
    release = await acquireSlot(config.concurrency, stop);
    dir = await mkdtemp(join(tmpdir(), "siteforge-codex-"));
    const workDir = join(dir, "work");
    await mkdir(workDir);
    const outputFile = join(dir, "last-message.txt");
    let schemaFile: string | undefined;
    if (jsonSchema !== undefined) {
      schemaFile = join(dir, "schema.json");
      await writeFile(schemaFile, JSON.stringify(jsonSchema), "utf8");
    }
    const imageFiles: string[] = [];
    if (images.length) {
      const imageDir = join(dir, "images");
      await mkdir(imageDir);
      for (const [index, image] of images.entries()) {
        const file = join(imageDir, `image-${String(index + 1).padStart(2, "0")}${image.ext}`);
        await writeFile(file, image.data);
        imageFiles.push(file);
      }
    }
    await execCodex(config.command, buildCodexArgs(config, { workDir, outputFile, schemaFile, imageFiles }), workDir, task, stop);
    return { text: await readOutput(outputFile), runId, engine: ENGINE };
  } catch (error) {
    if (signal?.aborted) throw new CodexCliError("Codex CLI 任务已取消");
    if (timeout.aborted) throw new CodexCliError("Codex CLI 任务执行超时", true);
    if (error instanceof CodexCliError) throw error;
    throw new CodexCliError("Codex CLI 任务结果无法读取");
  } finally {
    release?.();
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => undefined);
  }
}

/** 只运行 `codex login status` 核对本机登录状态，不发送任何资料，也不产生模型调用。 */
export async function probeCodexCli(): Promise<{ status: "ok" | "error" | "unchecked"; detail: string }> {
  const settings = readCodexConfig();
  if (!settings.success) return { status: "unchecked", detail: "未启用或配置不完整，未启动进程。" };
  const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS);
  return new Promise((resolve) => {
    let settled = false;
    const child = spawn(settings.data.command, ["login", "status"], {
      cwd: tmpdir(), env: childEnv(), stdio: "ignore", windowsHide: true, detached: process.platform !== "win32",
    });
    const done = (result: { status: "ok" | "error" | "unchecked"; detail: string }) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      resolve(result);
    };
    const onAbort = () => {
      killTree(child);
      done({ status: "error", detail: "Codex CLI 状态检查超时。" });
    };
    signal.addEventListener("abort", onAbort, { once: true });
    child.once("error", (error: NodeJS.ErrnoException) => done({
      status: "error",
      detail: error.code === "ENOENT" ? "找不到 Codex CLI，请安装或设置 CODEX_CLI_PATH。" : "无法启动 Codex CLI。",
    }));
    child.once("close", (code) => done(code === 0
      ? { status: "ok", detail: "本机 Codex CLI 已登录。本次未执行模型任务。" }
      : { status: "error", detail: "Codex CLI 未登录或登录状态无效，请在服务器上运行 codex login。" }));
  });
}
