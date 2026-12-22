import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import { getSiteSupplement } from "../../../../../../lib/admin-service";

/** 返回已授权站点建站时生成的待补充资料（资料模板格式 Markdown）。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    return okJson(getSiteSupplement(slug));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
