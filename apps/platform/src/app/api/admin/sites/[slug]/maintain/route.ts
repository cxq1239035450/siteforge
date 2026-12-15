import type { NextRequest } from "next/server";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import {
  approveFaqProposal,
  executeSiteMaintenance,
  getMaintenanceSnapshot,
} from "../../../../../../lib/admin-service";

/** 仅返回上次结果，查看工作台不触发巡检或改写草稿。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    const response = okJson(await getMaintenanceSnapshot(slug));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 手动巡检已授权站点，生成待审问答。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    const summary = await executeSiteMaintenance(slug);
    return okJson(summary);
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 审核通过单条 FAQ 草案并同步发布至站点多语种页面。 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    const body = await req.json().catch(() => null);
    if (typeof body?.draft_id !== "string" || !body.draft_id.trim()) {
      throw new AdminHttpError(400, "缺少草稿标识，请刷新后重新审核");
    }
    const summary = await approveFaqProposal(slug, body.draft_id.trim());
    return okJson(summary);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
