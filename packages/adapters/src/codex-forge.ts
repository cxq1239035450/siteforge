/**
 * @file 历史 Codex Forge 兼容转发层（已迁移至本机 AGY Forge）
 * @description 保留历史导出符号，统一委托给 `agy-forge.ts`，不再执行 `codex` 可执行文件。
 */
import {
  buildAgyForgeArgs,
  runAgyWorkspaceForge,
  type AgyEffortLevel,
  type AgyForgeOptions,
  type AgyForgeResult,
} from "./agy-forge";

/** @deprecated 请改用 `AgyForgeOptions`。 */
export type CodexForgeOptions = AgyForgeOptions;

/** @deprecated 请改用 `AgyForgeResult`。 */
export type CodexForgeResult = AgyForgeResult;

/** @deprecated 请改用 `buildAgyForgeArgs`。 */
export function buildCodexForgeArgs(params: {
  workDir: string;
  outputFile: string;
  schemaFile?: string;
  imageFiles?: string[];
  model?: string;
  reasoning: string;
}): string[] {
  const effort: AgyEffortLevel | undefined =
    params.reasoning === "minimal"
      ? "low"
      : (params.reasoning as AgyEffortLevel);
  return buildAgyForgeArgs({
    prompt: "",
    timeoutMs: 600_000,
    schemaFile: params.schemaFile,
    addDirs: params.imageFiles?.length ? [params.workDir] : undefined,
    model: params.model,
    effort,
  });
}

/** @deprecated 请改用 `runAgyWorkspaceForge`。 */
export function runCodexWorkspaceForge(
  options: CodexForgeOptions,
): Promise<CodexForgeResult> {
  return runAgyWorkspaceForge(options);
}
