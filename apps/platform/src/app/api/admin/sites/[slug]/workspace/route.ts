import { handleAdminApiError, okJson, requireSiteAccess } from "../../../../../../lib/admin-auth";
import { inspectWorkspace } from "../../../../../../lib/workspace";

/** 返回当前授权范围内的站点工作清单，不触发生成、巡检或审批。 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    const response = okJson(await inspectWorkspace(slug));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
