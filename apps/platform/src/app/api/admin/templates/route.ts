import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireSession,
} from "../../../../lib/admin-auth";
import { getTemplateSiteCatalog } from "../../../../lib/template-catalog";

/** 获取按多维度排名整理的标杆模板站库（所有已登录管理员与租户均可浏览）。 */
export async function GET(req: NextRequest) {
  try {
    requireSession(req);
    const { searchParams } = new URL(req.url);
    const dimension = searchParams.get("dimension") ?? undefined;
    const keyword = searchParams.get("q") ?? undefined;
    const catalog = getTemplateSiteCatalog({ dimension, keyword });
    return okJson(catalog);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
