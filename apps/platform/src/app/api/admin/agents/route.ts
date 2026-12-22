import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireSession,
} from "../../../../lib/admin-auth";
import { getAgentArchitectureSnapshot } from "../../../../lib/agent-architecture";
import { listAllTenantIds } from "../../../../lib/tenant-store";

/** 获取多 Agent 协作架构、脱敏接入状态，以及当前账号可见站点的真实建站统计。 */
export async function GET(req: NextRequest) {
  try {
    const session = requireSession(req);
    const all = listAllTenantIds();
    const visible = session.role === "admin" ? all : all.filter((slug) => session.assigned_sites.includes(slug));
    const payload = getAgentArchitectureSnapshot(visible);
    return okJson(payload);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
