import type { NextRequest } from "next/server";
import { SiteOptimizeRequestSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession, signPreview } from "../../../../../../lib/admin-auth";
import { PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";
import { optimizeSite, readOptimizeHistory } from "../../../../../../lib/site-optimizer";

/** 返回站点的对话优化记录，仅管理员可见。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireAdminSession(req);
    assertSiteSlug(slug);
    const response = okJson(readOptimizeHistory(slug));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员用一句话调整站点版式与配色，支持传入结构化 target（或兼容 target_block_id）执行选区级局部改版。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const admin = requireAdminSession(req);
    assertSiteSlug(slug);
    const parsed = SiteOptimizeRequestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AdminHttpError(400, parsed.error.issues[0]?.message ?? "消息格式不正确");
    const result = await optimizeSite(
      slug,
      parsed.data.message,
      admin.username,
      !parsed.data.target && parsed.data.target_block_id
        ? { blockId: parsed.data.target_block_id, blockType: parsed.data.target_block_type }
        : undefined,
      {
        rememberPreference: parsed.data.remember_preference,
        target: parsed.data.target,
        localeScope: parsed.data.locale_scope,
        elementScreenshotBase64: parsed.data.element_screenshot_base64,
      }
    );
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    if (result.turn.build_run_id) {
      response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, result.turn.build_run_id), {
        path: "/preview/" + slug + "/" + result.turn.build_run_id,
        httpOnly: true,
        sameSite: "strict",
        secure: new URL(req.url).protocol === "https:",
        maxAge: 900,
      });
    }
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
