import type { NextRequest } from "next/server";
import { handleAdminApiError, okJson, requireSiteAccess } from "../../../../../../lib/admin-auth";
import { assessSiteReadiness } from "../../../../../../lib/build-readiness";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";

/** 返回已授权站点的建站前就绪度评估、三档产品分层与含目标页面/位置的结构化补料清单。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    return okJson(assessSiteReadiness(slug));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
