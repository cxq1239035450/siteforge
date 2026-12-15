import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import { queryTenantInquiries } from "../../../../../../lib/admin-service";

/** 分页查询并搜索已授权站点的精确询盘记录。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    const { searchParams } = new URL(req.url);
    const keyword = searchParams.get("keyword") ?? "";
    const page = Number(searchParams.get("page") ?? "1");
    const pageSize = Number(searchParams.get("page_size") ?? "15");
    return okJson(
      queryTenantInquiries(slug, { keyword, page, page_size: pageSize })
    );
  } catch (error) {
    return handleAdminApiError(error);
  }
}
