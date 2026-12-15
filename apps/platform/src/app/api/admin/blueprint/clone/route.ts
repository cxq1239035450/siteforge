import type { NextRequest } from "next/server";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
} from "../../../../../lib/admin-auth";
import { adminCrawlAccess } from "../../../../../lib/metered-crawl";
import { previewReferenceBlueprint } from "../../../../../lib/admin-service";

/** 逆向解析参考网站的路由、视觉 Token 与区块映射（仅管理员可调用）。 */
export async function POST(req: NextRequest) {
  try {
    const access = adminCrawlAccess(req);
    const body = await req.json().catch(() => null);
    const url = typeof body?.reference_url === "string" ? body.reference_url.trim() : "";
    if (!url) {
      throw new AdminHttpError(400, "请输入有效的参考网站 URL");
    }
    const preview = await previewReferenceBlueprint(url, access);
    return okJson(preview);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
