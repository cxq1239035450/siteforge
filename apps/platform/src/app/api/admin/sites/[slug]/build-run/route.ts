import type { NextRequest } from "next/server";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireSiteAccess,
  resolveWorkspaceRoot,
} from "../../../../../../lib/admin-auth";
import { readSiteBuildRun } from "../../../../../../lib/site-build-orchestrator";

/** 返回已授权站点最近一次建站总控记录（六类职责执行、返工与遗留问题）。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    const run = readSiteBuildRun(resolveWorkspaceRoot(), slug);
    if (!run) throw new AdminHttpError(404, "该站点还没有建站总控记录");
    return okJson(run);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
