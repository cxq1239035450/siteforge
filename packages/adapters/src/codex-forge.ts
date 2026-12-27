/**
 * @file 路线 B 受控写沙箱 Coding Agent 适配器
 * @description 支持只读模型输出受限源文件清单，或在单站候选目录内以 workspace-write 模式运行。
 * 不加载用户全局配置、规则和插件，严格隔离环境变量，支持取消、超时和视觉参考。
 */
import { selectedAgentProvider } from "./forge-provider";
import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AgentError } from "./agent-error";
import { execCodex, readCodexConfig, runCodexCliTask, type CodexImageInput } from "./codex-cli";
import { generateForgeSourceFiles, type ForgeSourceScope } from "./forge-source";

const ENGINE = "codex-cli-forge";
const MAX_PROMPT_CHARS = 240_000;
const MAX_OUTPUT_BYTES = 1_000_000;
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

export interface CodexForgeOptions {
  /** 仅允许写入的独立站隔离目录绝对路径。 */
  workDir: string;
  sourceScope?: ForgeSourceScope;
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
    "-c", 'web_search="disabled"',
    "-c", "project_doc_max_bytes=0",
    "-c", "sandbox_workspace_write.exclude_tmpdir_env_var=true",
    "-c", "sandbox_workspace_write.exclude_slash_tmp=true",
    "-c", "mcp_servers={}",
    "-c", `model_reasoning_effort=${JSON.stringify(params.reasoning)}`,
    ...FORGE_DISABLED_FEATURES.flatMap((name) => ["--disable", name]),
  ];
}

/** 在指定隔离工作区目录中执行一轮 Coding Agent 实时写代码或报错自愈任务。 */
export async function runCodexWorkspaceForge(
  options: CodexForgeOptions
): Promise<CodexForgeResult> {
  if (selectedAgentProvider() !== "codex-cli") {
    throw new AgentError("路线 B Coding Agent 锻造需要配置 AGENT_PROVIDER=codex-cli");
  }
  const absWorkDir = resolve(options.workDir);
  if (!existsSync(absWorkDir) || !statSync(absWorkDir).isDirectory()) {
    throw new AgentError("目标写沙箱目录不存在");
  }
  if (!options.prompt.trim() || options.prompt.length > MAX_PROMPT_CHARS) {
    throw new AgentError("锻造提示词为空或超出最大长度限制");
  }
  const config = readCodexConfig();
  if (!config.success) throw new AgentError("Codex CLI 配置无效");
  const model = options.model?.trim() || process.env.CODEX_FORGE_MODEL?.trim() || config.data.model;
  const reasoning = options.reasoning || process.env.CODEX_FORGE_REASONING?.trim() || "medium";
  const timeoutMs = options.timeoutMs ?? Number(process.env.CODEX_FORGE_TIMEOUT_MS?.trim() || 600_000);
  if ((model && !/^[A-Za-z0-9._:-]{1,80}$/.test(model)) || !["minimal", "low", "medium", "high", "xhigh"].includes(reasoning)
      || !Number.isInteger(timeoutMs) || timeoutMs < 10_000 || timeoutMs > 1_800_000) {
    throw new AgentError("Codex 源码生成模型、推理强度或超时设置无效");
  }

  const images = options.images ?? [];
  if (images.length > MAX_IMAGES) {
    throw new AgentError(`单轮最多附带 ${MAX_IMAGES} 张视觉参考图`);
  }
  let totalImageBytes = 0;
  for (const img of images) {
    if (![".jpg", ".png", ".webp"].includes(img.ext)) throw new AgentError("参考图格式无效");
    if (img.data.length > MAX_IMAGE_BYTES) {
      throw new AgentError("单张参考图超过 8 MiB 上限");
    }
    totalImageBytes += img.data.length;
  }
  if (totalImageBytes > MAX_IMAGES_TOTAL_BYTES) {
    throw new AgentError("参考图总大小超过 24 MiB 上限");
  }

  const startedAt = Date.now();
  const mode = process.env.CODEX_FORGE_MODE?.trim() || (process.platform === "win32" && options.sourceScope ? "structured" : "workspace-write");
  if (mode === "structured") {
    if (!options.sourceScope || options.outputSchema) throw new AgentError("结构化源码任务需要独立的可写文件清单");
    const result = await generateForgeSourceFiles(absWorkDir, options.sourceScope, options.prompt, options.signal,
      (task, schema) => runCodexCliTask(task, options.signal, schema, images,
        { model, reasoning: reasoning as NonNullable<CodexForgeOptions["reasoning"]>, taskMs: timeoutMs }));
    return { ...result, engine: ENGINE, durationMs: Date.now() - startedAt };
  }
  if (mode !== "workspace-write") throw new AgentError("CODEX_FORGE_MODE 只能为 structured 或 workspace-write");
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

    const timeout = AbortSignal.timeout(timeoutMs);
    const stop = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    try {
      stop.throwIfAborted();
      await execCodex(config.data.command, args, absWorkDir, options.prompt, stop);
    } catch (error) {
      if (options.signal?.aborted) throw new AgentError("锻造任务已取消");
      if (timeout.aborted) throw new AgentError("Codex 源码生成超时");
      throw error;
    }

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
