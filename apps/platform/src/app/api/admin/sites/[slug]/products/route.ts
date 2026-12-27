import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import { getTenantProductsPayload } from "../../../../../../lib/admin-service";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";

/** 查询已授权站点的核验产品列表、目录分类与量化技术参数。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const response = okJson(getTenantProductsPayload(slug));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
