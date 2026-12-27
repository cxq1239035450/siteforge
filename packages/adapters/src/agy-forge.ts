/**
 * @file 路线 B 受控写沙箱 AGY Coding Agent 适配器
 * @description 在严格隔离的单站目标目录内以 `agy --mode accept-edits --sandbox --disable-slash-commands` 运行源码编写与修复任务，
 * 隔离环境变量并支持超时进程树强杀、视觉参考图挂载与超长提示词文件传递。
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AgentError } from "./agent-error";
import {
  buildAgyChildEnv,
  DEFAULT_AGY_MODEL,
  describeAgyFailure,
  isAgyCliProviderSelected,
  killAgyProcessTree,
  parseAgyJsonOutput,
  resolveAgyBinary,
  runAgyCliTask,
  type AgyImageInput,
} from "./agy-cli";
import { generateForgeSourceFiles, type ForgeSourceScope } from "./forge-source";

const ENGINE = "agy-cli-forge";
const MAX_PROMPT_CHARS = 240_000;
const INLINE_PROMPT_MAX_CHARS = 6_000;
const MAX_OUTPUT_BYTES = 1_000_000;
const STDERR_TAIL_CHARS = 6_000;
const MAX_IMAGES = 12;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES_TOTAL_BYTES = 24 * 1024 * 1024;

export type AgyEffortLevel = "none" | "low" | "medium" | "high" | "xhigh" | "max";

export interface AgyForgeOptions {
  /** 仅允许写入的独立站隔离目录绝对路径。 */
  workDir: string;
  sourceScope?: ForgeSourceScope;
  /** 本轮编码或修复提示词。 */
  prompt: string;
  /** 可选参考截图或实拍图样本。 */
  images?: AgyImageInput[];
  /** 可选 JSON Schema，用于约束最终文字回执格式。 */
  outputSchema?: Record<string, unknown>;
  /** 单轮超时毫秒数，默认 600_000 (10 分钟)。 */
  timeoutMs?: number;
  /** 推理强度覆盖，默认取 AGY_FORGE_EFFORT / AGY_CLI_EFFORT。 */
  effort?: AgyEffortLevel;
  /** 兼容旧版 reasoning 字段（minimal 自动映射为 low）。 */
  reasoning?: "minimal" | AgyEffortLevel;
  /** 可选模型覆盖。 */
  model?: string;
  /** 是否使用独立嵌入式语言服务。 */
  noServer?: boolean;
  signal?: AbortSignal;
}

export interface AgyForgeResult {
  runId: string;
  engine: string;
  summaryText: string;
  durationMs: number;
}

/** 将历史 reasoning 参数规整为 AGY CLI 支持的 --effort 枚举值。 */
function normalizeEffort(
  raw?: string,
): AgyEffortLevel | undefined {
  const value = raw?.trim().toLowerCase();
  if (!value) return undefined;
  if (value === "minimal") return "low";
  if (
    value === "none" ||
    value === "low" ||
    value === "medium" ||
    value === "high" ||
    value === "xhigh" ||
    value === "max"
  ) {
    return value;
  }
  return undefined;
}

/** 构造路线 B 受控写沙箱 AGY CLI 参数。 */
export function buildAgyForgeArgs(params: {
  prompt: string;
  timeoutMs: number;
  schemaFile?: string;
  addDirs?: string[];
  model?: string;
  effort?: AgyEffortLevel;
  noServer?: boolean;
}): string[] {
  const timeoutSeconds = Math.max(30, Math.ceil(params.timeoutMs / 1000));
  const effectiveModel = params.model?.trim() || DEFAULT_AGY_MODEL;
  return [
    ...(params.noServer ? ["--no-server"] : []),
    "--mode",
    "accept-edits",
    "--sandbox",
    "--disable-slash-commands",
    "--output-format",
    "json",
    "--model",
    effectiveModel,
    ...(params.effort ? ["--effort", params.effort] : []),
    ...(params.schemaFile ? ["--json-schema", params.schemaFile] : []),
    "--print-timeout",
    `${timeoutSeconds}s`,
    ...(params.addDirs ?? []).flatMap((dir) => ["--add-dir", dir]),
    "--print",
    params.prompt,
  ];
}

/** 在指定隔离工作区目录中执行一轮 AGY Coding Agent 实时写代码或报错自愈任务。 */
export async function runAgyWorkspaceForge(
  options: AgyForgeOptions,
): Promise<AgyForgeResult> {
  if (!isAgyCliProviderSelected()) {
    throw new AgentError("路线 B Coding Agent 锻造需要配置 AGENT_PROVIDER=agy-cli");
  }
  const absWorkDir = resolve(options.workDir);
  if (!existsSync(absWorkDir) || !statSync(absWorkDir).isDirectory()) {
    throw new AgentError(`目标写沙箱目录不存在：${absWorkDir}`);
  }
  if (!options.prompt.trim() || options.prompt.length > MAX_PROMPT_CHARS) {
    throw new AgentError("锻造提示词为空或超出最大长度限制");
  }

  const command = resolveAgyBinary(process.env.AGY_CLI_BIN);
  if (!command) {
    throw new AgentError("找不到 AGY CLI 可执行文件，请安装 agy 或正确设置 AGY_CLI_BIN");
  }

  const model =
    options.model?.trim() ||
    process.env.AGY_FORGE_MODEL?.trim() ||
    process.env.AGY_CLI_MODEL?.trim() ||
    undefined;
  const effort = normalizeEffort(
    options.effort ??
      options.reasoning ??
      process.env.AGY_FORGE_EFFORT ??
      process.env.AGY_CLI_EFFORT ??
      "medium",
  );
  const timeoutMs =
    options.timeoutMs ??
    Math.max(
      30_000,
      Number(process.env.AGY_FORGE_TIMEOUT_MS?.trim() || process.env.AGY_CLI_TIMEOUT_MS?.trim() || 600_000),
    );
  const noServer =
    options.noServer ??
    ["1", "true"].includes((process.env.AGY_CLI_NO_SERVER ?? "").trim().toLowerCase());

  const images = options.images ?? [];
  if (images.length > MAX_IMAGES) {
    throw new AgentError(`单轮最多附带 ${MAX_IMAGES} 张视觉参考图`);
  }
  let totalImageBytes = 0;
  for (const img of images) {
    if (img.data.length > MAX_IMAGE_BYTES || ![".jpg", ".png", ".webp"].includes(img.ext)) {
      throw new AgentError("单张参考图格式不支持或超过 8 MiB 上限");
    }
    totalImageBytes += img.data.length;
  }
  if (totalImageBytes > MAX_IMAGES_TOTAL_BYTES) {
    throw new AgentError("参考图总大小超过 24 MiB 上限");
  }

  const startedAt = Date.now();
  const mode = process.env.AGY_FORGE_MODE?.trim() || "workspace-write";
  if (mode === "structured") {
    if (!options.sourceScope || options.outputSchema) throw new AgentError("结构化源码任务需要独立的可写文件清单");
    const result = await generateForgeSourceFiles(absWorkDir, options.sourceScope, options.prompt, options.signal,
      (task, schema) => runAgyCliTask(task, options.signal, schema, images,
        { model, effort, taskMs: timeoutMs, noServer }));
    return { ...result, engine: model ? `${ENGINE} (${model})` : ENGINE, durationMs: Date.now() - startedAt };
  }
  if (mode !== "workspace-write") throw new AgentError("AGY_FORGE_MODE 只能为 structured 或 workspace-write");
  const scratchDir = await mkdtemp(join(tmpdir(), "siteforge-agy-forge-"));
  const schemaFile = options.outputSchema ? join(scratchDir, "schema.json") : undefined;
  const addDirs: string[] = [];
  const imageFiles: string[] = [];

  try {
    if (schemaFile && options.outputSchema) {
      await writeFile(schemaFile, JSON.stringify(options.outputSchema), "utf8");
    }
    if (images.length > 0) {
      const imgDir = join(scratchDir, "images");
      await mkdir(imgDir, { recursive: true });
      for (let i = 0; i < images.length; i++) {
        const file = join(imgDir, `ref-${String(i + 1).padStart(2, "0")}${images[i].ext}`);
        await writeFile(file, images[i].data);
        imageFiles.push(file);
      }
      addDirs.push(imgDir);
    }

    const imageNotice = imageFiles.length
      ? [
          "【视觉参考图片 — 请先只读查看后再执行源码修改】",
          ...imageFiles.map((file, idx) => `- 参考图 ${idx + 1}: ${file}`),
          "",
        ].join("\n")
      : "";
    const fullPrompt = `${imageNotice}${options.prompt}`;

    let cliPrompt: string;
    if (fullPrompt.length > INLINE_PROMPT_MAX_CHARS) {
      const promptDir = join(scratchDir, "prompt");
      await mkdir(promptDir, { recursive: true });
      const promptFile = join(promptDir, "forge-prompt.md");
      await writeFile(promptFile, fullPrompt, "utf8");
      addDirs.push(promptDir);
      cliPrompt = imageFiles.length
        ? [
            `请先读取完整编码任务说明文件：${promptFile}`,
            "并查看以下视觉参考图后在当前工作区目录中完成源码修改：",
            ...imageFiles.map((file, idx) => `- 参考图 ${idx + 1}: ${file}`),
          ].join("\n")
        : `请先读取完整编码任务说明文件：${promptFile}\n严格按文件中的要求在当前工作区目录内完成修改并返回简明变更摘要。`;
    } else {
      cliPrompt = fullPrompt;
    }

    const args = buildAgyForgeArgs({
      prompt: cliPrompt,
      timeoutMs,
      schemaFile,
      addDirs,
      model,
      effort,
      noServer,
    });

    const stdout = await new Promise<string>((resolvePromise, rejectPromise) => {
      options.signal?.throwIfAborted();
      const child = spawn(command, args, {
        cwd: absWorkDir,
        env: buildAgyChildEnv(),
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        detached: process.platform !== "win32",
      });

      let stdoutBuf = "";
      let stderrTail = "";
      let timedOut = false;
      let aborted = false;

      child.stdout?.setEncoding("utf8");
      child.stdout?.on("data", (chunk: string) => {
        if (Buffer.byteLength(stdoutBuf, "utf8") <= MAX_OUTPUT_BYTES + 65_536) {
          stdoutBuf += chunk;
        }
      });

      child.stderr?.setEncoding("utf8");
      child.stderr?.on("data", (chunk: string) => {
        stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL_CHARS);
      });

      const timer = setTimeout(() => {
        timedOut = true;
        killAgyProcessTree(child);
      }, timeoutMs);

      const onAbort = () => {
        aborted = true;
        killAgyProcessTree(child);
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });

      child.on("error", (err) => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        rejectPromise(new AgentError(`无法启动 AGY CLI：${err.message}`));
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        if (aborted) {
          rejectPromise(new AgentError("锻造任务已取消"));
          return;
        }
        if (timedOut) {
          rejectPromise(
            new AgentError(`Coding Agent 执行超时（>${Math.round(timeoutMs / 1000)}s）`),
          );
          return;
        }
        if (code !== 0) {
          rejectPromise(new AgentError(describeAgyFailure(code, stderrTail)));
          return;
        }
        resolvePromise(stdoutBuf);
      });

      child.stdin?.on("error", () => undefined);
      child.stdin?.end();
    });

    let summaryText = "";
    let conversationId = "";
    if (stdout.trim()) {
      try {
        const parsed = parseAgyJsonOutput(stdout, Boolean(options.outputSchema));
        summaryText = parsed.text.slice(0, MAX_OUTPUT_BYTES).trim();
        conversationId = parsed.conversationId;
      } catch {
        summaryText = stdout.slice(0, MAX_OUTPUT_BYTES).trim();
      }
    }

    const runId = conversationId ? `agy-forge-${conversationId}` : `agy-forge-${randomUUID()}`;
    return {
      runId,
      engine: model ? `${ENGINE} (${model})` : ENGINE,
      summaryText,
      durationMs: Date.now() - startedAt,
    };
  } finally {
    await rm(scratchDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(
      () => undefined,
    );
  }
}
