/**
 * @file 解析 Agent 统一入口
 * @description 按 AGENT_PROVIDER 显式选择 Mastra 工作流或本机 Codex CLI，不在两者之间自动降级。
 */
import { AgentError } from "./agent-error";
import { getCodexCliStatus, runCodexCliTask, type CodexImageInput } from "./codex-cli";
import { getMastraStatus, runMastraTask } from "./mastra";

export { AgentError };
export type AgentImageInput = CodexImageInput;

export interface AgentStatus {
  provider: string;
  configured: boolean;
  engine: string;
}

export interface AgentResult {
  text: string;
  runId: string;
  engine: string;
}

/** 当前是否选用本机 Codex CLI。 */
function usesCodexCli(): boolean {
  return process.env.AGENT_PROVIDER?.trim() === "codex-cli";
}

/** 只报告所选 Agent 的本地配置状态，不发起模型调用。 */
export function getAgentStatus(): AgentStatus {
  return usesCodexCli() ? getCodexCliStatus() : getMastraStatus();
}

/** 当前所选 Agent 能否随任务附带图片；目前只有本机 Codex CLI 支持读图。 */
export function agentSupportsImages(): boolean {
  return usesCodexCli() && getCodexCliStatus().configured;
}

/** 把只读任务交给所选 Agent，返回模型最终回复文本，业务校验由调用方负责；附带图片时必须选用 Codex CLI。 */
export function runAgentTask(
  prompt: string,
  signal?: AbortSignal,
  jsonSchema?: Record<string, unknown>,
  images: AgentImageInput[] = [],
): Promise<AgentResult> {
  if (usesCodexCli()) return runCodexCliTask(prompt, signal, jsonSchema, images);
  if (images.length) return Promise.reject(new AgentError("当前解析 Agent 不支持读图，请改用本机 Codex CLI"));
  return runMastraTask(prompt, signal, jsonSchema);
}
