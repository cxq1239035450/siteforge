import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import { getTenantProductsPayload } from "../../../../../../lib/admin-service";

/** 查询已授权站点的核验产品列表与量化技术参数。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    return okJson(getTenantProductsPayload(slug));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
