/**
 * @file 路线 B 受控写沙箱 Coding Agent 适配器
 * @description 在严格隔离的单站候选目录内以 `--sandbox workspace-write` 运行 `codex exec`，
 * 仅允许编辑目标独立站源码，不加载用户全局配置/规则/插件，严格隔离环境变量，支持超时强杀与附图视觉参考。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { AgentError } from "./agent-error";
import type { CodexImageInput } from "./codex-cli";

const ENGINE = "codex-cli-forge";
const MAX_PROMPT_CHARS = 240_000;
const MAX_OUTPUT_BYTES = 1_000_000;
const STDERR_TAIL_CHARS = 6_000;
const MAX_IMAGES = 12;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES_TOTAL_BYTES = 24 * 1024 * 1024;

/** 仅禁用无关的外部插件、浏览器、多代理与全局钩子，保留工作区内的文件编辑与检索能力。 */
const FORGE_DISABLED_FEATURES = [
  "multi_agent",
  "image_generation",
  "apps",
  "plugins",
  "goals",
  "hooks",
  "computer_use",
  "browser_use",
  "in_app_browser",
  "tool_suggest",
  "sleep_tool",
  "skill_mcp_dependency_install",
  "skill_search",
  "code_mode_host",
];

const ENV_ALLOWLIST = [
  "PATH", "PATHEXT", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "TEMP", "TMP", "TMPDIR",
  "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "USER", "USERNAME",
  "LANG", "LC_ALL", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "CODEX_HOME", "CODEX_API_KEY",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR",
];

export interface CodexForgeOptions {
  /** 仅允许写入的独立站隔离目录绝对路径。 */
  workDir: string;
  /** 本轮编码或修复提示词。 */
  prompt: string;
  /** 可选参考截图或实拍图样本。 */
  images?: CodexImageInput[];
  /** 可选 JSON Schema，用于约束最终文字回执格式。 */
  outputSchema?: Record<string, unknown>;
  /** 单轮超时毫秒数，默认 600_000 (10 分钟)。 */
  timeoutMs?: number;
  /** 推理强度覆盖，默认取 CODEX_FORGE_REASONING 或 medium。 */
  reasoning?: "minimal" | "low" | "medium" | "high" | "xhigh";
  /** 可选模型覆盖。 */
  model?: string;
  signal?: AbortSignal;
}

export interface CodexForgeResult {
  runId: string;
  engine: string;
  summaryText: string;
  durationMs: number;
}

function resolveCodexCommand(): string {
  const command = process.env.CODEX_CLI_PATH?.trim() || "codex";
  if (/\.(?:cmd|bat|ps1)$/i.test(command)) {
    throw new AgentError("CODEX_CLI_PATH 必须指向原生可执行文件，不能使用 .cmd/.bat/.ps1 垫片");
  }
  if (isAbsolute(command)) {
    if (!existsSync(command) || !statSync(command).isFile()) {
      throw new AgentError(`CODEX_CLI_PATH 指向的可执行文件不存在：${command}`);
    }
  } else if (!/^codex(?:\.exe)?$/i.test(command)) {
    throw new AgentError(`不支持的 CODEX_CLI_PATH：${command}`);
  }
  return command;
}

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { NODE_ENV: process.env.NODE_ENV };
  const wanted = new Set(ENV_ALLOWLIST);
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && wanted.has(key.toUpperCase())) env[key] = value;
  }
  return env;
}

function killTree(child: ChildProcess) {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
    } else {
      child.kill("SIGKILL");
    }
  } catch {
    // 进程已退出时忽略
  }
}

/** 构造受控写沙箱参数：将写入权限严格限制在 targetWorkDir 内部。 */
export function buildCodexForgeArgs(params: {
  workDir: string;
  outputFile: string;
  schemaFile?: string;
  imageFiles?: string[];
  model?: string;
  reasoning: string;
}): string[] {
  return [
    "exec", "-",
    "--ignore-user-config", "--ignore-rules",
    "--sandbox", "workspace-write",
    "--ephemeral", "--skip-git-repo-check",
    "--color", "never",
    "--cd", params.workDir,
    "-o", params.outputFile,
    ...(params.schemaFile ? ["--output-schema", params.schemaFile] : []),
    ...(params.imageFiles ?? []).flatMap((file) => ["-i", file]),
    ...(params.model ? ["-m", params.model] : []),
    "-c", "web_search=disabled",
    "-c", "mcp_servers={}",
    "-c", `model_reasoning_effort=${JSON.stringify(params.reasoning)}`,
    ...FORGE_DISABLED_FEATURES.flatMap((name) => ["--disable", name]),
  ];
}

/** 在指定隔离工作区目录中执行一轮 Coding Agent 实时写代码或报错自愈任务。 */
export async function runCodexWorkspaceForge(
  options: CodexForgeOptions
): Promise<CodexForgeResult> {
  if (process.env.AGENT_PROVIDER?.trim() !== "codex-cli") {
    throw new AgentError("路线 B Coding Agent 锻造需要配置 AGENT_PROVIDER=codex-cli");
  }
  const absWorkDir = resolve(options.workDir);
  if (!existsSync(absWorkDir) || !statSync(absWorkDir).isDirectory()) {
    throw new AgentError(`目标写沙箱目录不存在：${absWorkDir}`);
  }
  if (!options.prompt.trim() || options.prompt.length > MAX_PROMPT_CHARS) {
    throw new AgentError("锻造提示词为空或超出最大长度限制");
  }
  const command = resolveCodexCommand();
  const model = options.model ?? process.env.CODEX_FORGE_MODEL?.trim() ?? process.env.CODEX_CLI_MODEL?.trim() ?? undefined;
  const reasoning =
    options.reasoning ??
    (process.env.CODEX_FORGE_REASONING?.trim() as CodexForgeOptions["reasoning"] | undefined) ??
    "medium";
  const timeoutMs =
    options.timeoutMs ??
    Math.max(30_000, Number(process.env.CODEX_FORGE_TIMEOUT_MS?.trim() || 600_000));

  const images = options.images ?? [];
  if (images.length > MAX_IMAGES) {
    throw new AgentError(`单轮最多附带 ${MAX_IMAGES} 张视觉参考图`);
  }
  let totalImageBytes = 0;
  for (const img of images) {
    if (img.data.length > MAX_IMAGE_BYTES) {
      throw new AgentError("单张参考图超过 8 MiB 上限");
    }
    totalImageBytes += img.data.length;
  }
  if (totalImageBytes > MAX_IMAGES_TOTAL_BYTES) {
    throw new AgentError("参考图总大小超过 24 MiB 上限");
  }

  const startedAt = Date.now();
  const runId = `codex-forge-${randomUUID()}`;
  const scratchDir = await mkdtemp(join(tmpdir(), "siteforge-codex-forge-"));
  const outputFile = join(scratchDir, "last-message.txt");
  const schemaFile = options.outputSchema ? join(scratchDir, "schema.json") : undefined;
  const imageFiles: string[] = [];

  try {
    if (schemaFile && options.outputSchema) {
      await writeFile(schemaFile, JSON.stringify(options.outputSchema), "utf8");
    }
    if (images.length > 0) {
      const imgDir = join(scratchDir, "images");
      await mkdir(imgDir, { recursive: true });
      for (let i = 0; i < images.length; i++) {
        const file = join(imgDir, `ref-${i + 1}${images[i].ext}`);
        await writeFile(file, images[i].data);
        imageFiles.push(file);
      }
    }

    const args = buildCodexForgeArgs({
      workDir: absWorkDir,
      outputFile,
      schemaFile,
      imageFiles,
      model,
      reasoning,
    });

    await new Promise<void>((resolvePromise, rejectPromise) => {
      options.signal?.throwIfAborted();
      const child = spawn(command, args, {
        cwd: absWorkDir,
        env: childEnv(),
        stdio: ["pipe", "ignore", "pipe"],
        windowsHide: true,
      });

      let stderrTail = "";
      let timedOut = false;
      let aborted = false;

      child.stderr?.on("data", (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString("utf8")).slice(-STDERR_TAIL_CHARS);
      });

      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child);
      }, timeoutMs);

      const onAbort = () => {
        aborted = true;
        killTree(child);
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });

      child.on("error", (err) => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        rejectPromise(new AgentError(`无法启动 Codex CLI：${err.message}`));
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        if (aborted) {
          rejectPromise(new AgentError("锻造任务已取消"));
          return;
        }
        if (timedOut) {
          rejectPromise(new AgentError(`Coding Agent 执行超时（>${Math.round(timeoutMs / 1000)}s）`));
          return;
        }
        if (code !== 0) {
          rejectPromise(
            new AgentError(
              `Coding Agent 退出码 ${code}${stderrTail ? `：${stderrTail.trim().slice(-400)}` : ""}`
            )
          );
          return;
        }
        resolvePromise();
      });

      child.stdin?.end(options.prompt, "utf8");
    });

    const summaryText = existsSync(outputFile)
      ? (await readFile(outputFile, "utf8")).slice(0, MAX_OUTPUT_BYTES).trim()
      : "";

    return {
      runId,
      engine: ENGINE,
      summaryText,
      durationMs: Date.now() - startedAt,
    };
  } finally {
    await rm(scratchDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
