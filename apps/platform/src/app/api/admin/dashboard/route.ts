import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireSession,
} from "../../../../lib/admin-auth";
import { buildAdminDashboard } from "../../../../lib/admin-service";

/** 按当前账号角色与站点授权返回管理总览统计数据。 */
export async function GET(req: NextRequest) {
  try {
    const session = requireSession(req);
    const summary = await buildAdminDashboard(session);
    return okJson(summary);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
