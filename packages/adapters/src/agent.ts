/**
 * @file 解析 Agent 统一入口
 * @description 按 AGENT_PROVIDER 显式选择 Mastra 工作流或本机 Codex CLI，不在两者之间自动降级。
 */
import { AgentError } from "./agent-error";
import { getCodexCliStatus, runCodexCliTask } from "./codex-cli";
import { getMastraStatus, runMastraTask } from "./mastra";

export { AgentError };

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

/** 把只读文本任务交给所选 Agent，返回模型最终回复文本，业务校验由调用方负责。 */
export function runAgentTask(
  prompt: string,
  signal?: AbortSignal,
  jsonSchema?: Record<string, unknown>,
): Promise<AgentResult> {
  return usesCodexCli() ? runCodexCliTask(prompt, signal, jsonSchema) : runMastraTask(prompt, signal, jsonSchema);
}
