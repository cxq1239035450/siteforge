import type { NextRequest } from "next/server";
import { handleAdminApiError, okJson, requireSiteAccess } from "../../../../../../lib/admin-auth";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";
import { buildEnterpriseProfile } from "../../../../../../lib/site-profile";

/** 返回已授权站点的企业画像；租户只读，管理员额外可见操作入口。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const response = okJson(await buildEnterpriseProfile(slug, session));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
