import type { NextRequest } from "next/server";
import { handleAdminApiError, okJson, requireSiteAccess, signPreview } from "../../../../../../lib/admin-auth";
import { PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";
import { RAW_PREVIEW_RUN_ID } from "../../../../../../lib/site-media-pool";
import { buildEnterpriseProfile } from "../../../../../../lib/site-profile";

/** 返回已授权站点的企业画像并签发受限原始素材预览凭证；租户只读，管理员额外可见操作入口。 */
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
    response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, RAW_PREVIEW_RUN_ID), {
      path: `/preview/${slug}/${RAW_PREVIEW_RUN_ID}`,
      httpOnly: true,
      sameSite: "strict",
      secure: new URL(req.url).protocol === "https:",
      maxAge: 900,
    });
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
