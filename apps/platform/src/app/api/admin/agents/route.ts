import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireAdminSession,
  requireSession,
} from "../../../../lib/admin-auth";
import {
  getAgentArchitectureSnapshot,
  getAgentReadinessDiagnostics,
  runAgentReadinessSelfCheck,
} from "../../../../lib/agent-architecture";
import { listAllTenantIds } from "../../../../lib/tenant-store";

/** 获取多 Agent 协作架构、脱敏接入状态、LLM/视觉/队列自检诊断，以及当前账号可见站点的真实建站统计。 */
export async function GET(req: NextRequest) {
  try {
    const session = requireSession(req);
    const all = listAllTenantIds();
    const visible = session.role === "admin" ? all : all.filter((slug) => session.assigned_sites.includes(slug));
    const payload = getAgentArchitectureSnapshot(visible);
    const diagnostics = getAgentReadinessDiagnostics(visible);
    return okJson({ ...payload, diagnostics });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员按需触发只读 LLM / 多模态视觉连通性自检（不产生模型推理调用，不泄露密钥）。 */
export async function POST(req: NextRequest) {
  try {
    requireAdminSession(req);
    const visible = listAllTenantIds();
    const diagnostics = await runAgentReadinessSelfCheck(visible);
    return okJson({ diagnostics });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
