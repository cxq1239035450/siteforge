import type { NextRequest } from "next/server";
import { validateCrawlTarget } from "@siteforge/adapters";
import { SkeletonLibraryActionSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../lib/admin-auth";
import { adminCrawlAccess, meteredCrawl } from "../../../../lib/metered-crawl";
import {
  SKELETON_STALE_DAYS,
  readSkeletonLibrary,
  refreshSkeletonLibrary,
  updateSkeletonAdminUrls,
} from "../../../../lib/skeleton-library";

/** 管理员查看整站骨架库：样本结构、来源、抓取时间与跳过原因。 */
export async function GET(req: NextRequest) {
  try {
    requireAdminSession(req);
    return okJson({ ...readSkeletonLibrary(), stale_days: SKELETON_STALE_DAYS });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员刷新骨架库（逐站计量抓取，遇到人机校验跳过），或添加、移除自选骨架站点。 */
export async function POST(req: NextRequest) {
  try {
    requireAdminSession(req);
    const parsed = SkeletonLibraryActionSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AdminHttpError(400, parsed.error.issues[0]?.message ?? "请求参数无效");
    const body = parsed.data;
    if (body.action === "refresh") {
      const access = adminCrawlAccess(req);
      return okJson(await refreshSkeletonLibrary(async (url) => {
        const page = await meteredCrawl({ ...access, tenant: "@platform", url, purpose: "blueprint" });
        return { html: page.rawHtml, css: page.stylesheets ?? [] };
      }, { signal: req.signal }));
    }
    let url: string;
    try {
      url = validateCrawlTarget(body.url).href;
    } catch {
      throw new AdminHttpError(400, "请使用不含账号密码的公开 HTTP 或 HTTPS 网址");
    }
    return okJson(updateSkeletonAdminUrls(body.action, url));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
