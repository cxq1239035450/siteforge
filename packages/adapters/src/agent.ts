/**
 * @file 解析 Agent 统一入口
 * @description 按 AGENT_PROVIDER 显式选择 Mastra 工作流或本机 AGY CLI（兼容历史值 codex-cli 路由至 agy-cli），不在两者之间自动降级。
 */
import { AgentError } from "./agent-error";
import {
  getAgyCliStatus,
  isAgyCliProviderSelected,
  probeAgyCli,
  runAgyCliTask,
  type AgyImageInput,
} from "./agy-cli";
import { getMastraStatus, mastraSupportsVision, runMastraTask } from "./mastra";

export { AgentError };
export type AgentImageInput = AgyImageInput;

export interface AgentStatus {
  provider: string;
  configured: boolean;
  engine: string;
}

export interface AgentCapabilityCheckItem {
  key: string;
  label: string;
  ready: boolean;
  hint: string;
}

export interface AgentCapabilityDiagnostics extends AgentStatus {
  vision_supported: boolean;
  vision_reason: string;
  checklist: AgentCapabilityCheckItem[];
}

export interface AgentReadinessProbeResult {
  provider: string;
  engine: string;
  status: "ok" | "error" | "unchecked";
  vision_supported: boolean;
  detail: string;
  checked_at: string;
}

export interface AgentResult {
  text: string;
  runId: string;
  engine: string;
}

/** 当前是否选用本机 AGY CLI（兼容旧环境变量值 codex-cli）。 */
function usesAgyCli(): boolean {
  return isAgyCliProviderSelected();
}

/** 只报告所选 Agent 的本地配置状态，不发起模型调用。 */
export function getAgentStatus(): AgentStatus {
  return usesAgyCli() ? getAgyCliStatus() : getMastraStatus();
}

/** 当前所选 Agent 能否随任务附带图片；支持本机 AGY CLI 与已开启视觉的 Mastra 多模态工作流。 */
export function agentSupportsImages(): boolean {
  return usesAgyCli() ? getAgyCliStatus().configured : mastraSupportsVision();
}

/** 汇总脱敏的 LLM 与多模态视觉配置自检清单，绝不返回任何密钥、路径或环境变量原文。 */
export function getAgentCapabilityDiagnostics(): AgentCapabilityDiagnostics {
  const rawProvider = process.env.AGENT_PROVIDER?.trim() || "disabled";
  const status = getAgentStatus();
  const visionSupported = agentSupportsImages();
  const isAgyCli = usesAgyCli();
  const isMastra = rawProvider === "mastra";

  const visionReason = !status.configured
    ? "未配置 LLM Provider；当前所有建站与验收均以确定性引擎离线运行"
    : isAgyCli
      ? "本机 AGY CLI 原生支持多模态图片读取（--add-dir 隔离图片目录），AGT-06 视觉审稿就绪"
      : visionSupported
        ? "Mastra 多模态视觉开关已启用（MASTRA_VISION=1 或已指定视觉模型）"
        : "Mastra 文本模式已就绪；如需开启 AGT-06 截图视觉审稿，请设置 MASTRA_VISION=1";

  const checklist: AgentCapabilityCheckItem[] = [
    {
      key: "provider",
      label: "AGENT_PROVIDER 选择",
      ready: isAgyCli || isMastra,
      hint: isAgyCli
        ? rawProvider === "codex-cli"
          ? "已通过兼容别名路由至本机 AGY CLI（建议更新为 AGENT_PROVIDER=agy-cli）"
          : "已选择本机 AGY CLI"
        : isMastra
          ? "已选择 Mastra 工作流"
          : "未设置，可配置 AGENT_PROVIDER=agy-cli 或 mastra",
    },
    {
      key: "endpoint_or_cli",
      label: isAgyCli ? "AGY CLI 可执行配置" : "Mastra 工作流地址",
      ready: status.configured,
      hint: status.configured
        ? `配置有效（引擎：${status.engine}）`
        : isAgyCli
          ? "请确认本机已安装 agy 或正确配置 AGY_CLI_BIN"
          : "请配置有效的 MASTRA_API_URL（http/https）",
    },
    {
      key: "vision",
      label: "多模态看图审稿能力（AGT-06）",
      ready: visionSupported,
      hint: visionReason,
    },
  ];

  return {
    ...status,
    vision_supported: visionSupported,
    vision_reason: visionReason,
    checklist,
  };
}

/** 只读探测当前配置引擎的可用性（不发起模型推理调用，不泄露密钥或上游正文）。 */
export async function probeAgentReadiness(): Promise<AgentReadinessProbeResult> {
  const checked_at = new Date().toISOString();
  const status = getAgentStatus();
  const visionSupported = agentSupportsImages();
  if (!status.configured) {
    return {
      provider: status.provider,
      engine: status.engine,
      status: "unchecked",
      vision_supported: false,
      detail: "未配置外部 LLM Provider，当前处于零模型确定性模式（离线建站完全可用）。",
      checked_at,
    };
  }
  if (usesAgyCli()) {
    const probed = await probeAgyCli();
    return {
      provider: status.provider,
      engine: status.engine,
      status: probed.status,
      vision_supported: visionSupported,
      detail: probed.detail,
      checked_at,
    };
  }
  const baseUrl = process.env.MASTRA_API_URL?.trim() ?? "";
  const engine = status.engine || "agy";
  const workflowId =
    (engine === "codex" ? process.env.MASTRA_CODEX_WORKFLOW_ID : process.env.MASTRA_AGY_WORKFLOW_ID)?.trim() ||
    `${engine}-task`;
  if (!baseUrl || !/^[a-zA-Z0-9_-]+$/.test(workflowId)) {
    return {
      provider: status.provider,
      engine,
      status: "error",
      vision_supported: visionSupported,
      detail: "Mastra 工作流配置无效。",
      checked_at,
    };
  }
  const headers: Record<string, string> = { Accept: "application/json" };
  const apiKey = process.env.MASTRA_API_KEY?.trim();
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  try {
    const endpoint = `${baseUrl.replace(/\/+$/, "")}/api/workflows/${encodeURIComponent(workflowId)}`;
    const response = await fetch(endpoint, {
      method: "GET",
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    void response.body?.cancel().catch(() => undefined);
    if (response.status === 401 || response.status === 403) {
      return {
        provider: status.provider,
        engine,
        status: "error",
        vision_supported: visionSupported,
        detail: `Mastra 可达但认证被拒绝（HTTP ${response.status}）。`,
        checked_at,
      };
    }
    if (!response.ok) {
      return {
        provider: status.provider,
        engine,
        status: "error",
        vision_supported: visionSupported,
        detail: `Mastra 工作流探针返回 HTTP ${response.status}。`,
        checked_at,
      };
    }
    return {
      provider: status.provider,
      engine,
      status: "ok",
      vision_supported: visionSupported,
      detail: `Mastra 工作流已连通（${visionSupported ? "支持多模态读图" : "纯文本模式"}，本次未发起模型调用）。`,
      checked_at,
    };
  } catch {
    return {
      provider: status.provider,
      engine,
      status: "error",
      vision_supported: visionSupported,
      detail: "无法连接 Mastra 工作流端点或探测超时。",
      checked_at,
    };
  }
}

/** 把只读任务交给所选 Agent，返回模型最终回复文本，业务校验由调用方负责；多模态图片仅发往支持读图的引擎。 */
export function runAgentTask(
  prompt: string,
  signal?: AbortSignal,
  jsonSchema?: Record<string, unknown>,
  images: AgentImageInput[] = [],
): Promise<AgentResult> {
  if (usesAgyCli()) return runAgyCliTask(prompt, signal, jsonSchema, images);
  if (images.length && !mastraSupportsVision()) {
    return Promise.reject(
      new AgentError("当前解析 Agent 未开启读图，请改用本机 AGY CLI（AGENT_PROVIDER=agy-cli）或设置 MASTRA_VISION=1"),
    );
  }
  return runMastraTask(prompt, signal, jsonSchema, images);
}
