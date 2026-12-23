import type { NextRequest } from "next/server";
import { ProfileExtractRequestSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../../../../lib/admin-auth";
import { assertSiteSlug } from "../../../../../../../lib/site-job-lock";
import { extractProfileSuggestions, readProfileSuggestions } from "../../../../../../../lib/site-profile-facts";

/** 返回最近一次读图提取的待确认建议，仅管理员可见。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireAdminSession(req);
    assertSiteSlug(slug);
    const response = okJson(readProfileSuggestions(slug));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员让模型读取本站原件页面图片，按所选范围生成公司信息与产品的待确认建议。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const admin = requireAdminSession(req);
    assertSiteSlug(slug);
    const parsed = ProfileExtractRequestSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new AdminHttpError(400, "读图范围不正确");
    return okJson(await extractProfileSuggestions(slug, admin.username, req.signal, parsed.data.scope));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
