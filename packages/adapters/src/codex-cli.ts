/**
 * @file 历史 Codex CLI 兼容转发层（已迁移至本机 AGY CLI）
 * @description 保留历史导出符号以避免旧模块导入崩溃，所有调用统一委托给 `agy-cli.ts`，不再执行 `codex` 可执行文件。
 */
import {
  AgyCliError,
  buildAgyArgs,
  getAgyCliStatus,
  probeAgyCli,
  runAgyCliTask,
  type AgyImageInput,
} from "./agy-cli";

/** @deprecated 请改用 `AgyImageInput`。 */
export type CodexImageInput = AgyImageInput;

/** @deprecated 请改用 `AgyCliError`。 */
export class CodexCliError extends AgyCliError {}

/** @deprecated 请改用 `getAgyCliStatus`。 */
export function getCodexCliStatus(): { provider: string; configured: boolean; engine: string } {
  return getAgyCliStatus();
}

/** @deprecated 请改用 `buildAgyArgs`。 */
export function buildCodexArgs(
  config: { model?: string; reasoning?: "minimal" | "low" | "medium" | "high" | "xhigh" },
  paths: { workDir: string; outputFile: string; schemaFile?: string; imageFiles?: string[] },
): string[] {
  const effort = config.reasoning === "minimal" ? "low" : config.reasoning;
  const addDirs = paths.imageFiles?.length ? [paths.workDir] : undefined;
  return buildAgyArgs(
    {
      model: config.model,
      effort,
      taskMs: 180_000,
      noServer: false,
    },
    {
      prompt: "",
      schemaFile: paths.schemaFile,
      addDirs,
    },
  );
}

/** @deprecated 请改用 `runAgyCliTask`。 */
export function runCodexCliTask(
  prompt: string,
  signal?: AbortSignal,
  jsonSchema?: Record<string, unknown>,
  images: CodexImageInput[] = [],
): Promise<{ text: string; runId: string; engine: string }> {
  return runAgyCliTask(prompt, signal, jsonSchema, images);
}

/** @deprecated 请改用 `probeAgyCli`。 */
export function probeCodexCli(): Promise<{
  status: "ok" | "error" | "unchecked";
  detail: string;
}> {
  return probeAgyCli();
}
