import { existsSync } from "node:fs";
import type { NextRequest } from "next/server";
import type { SiteMediaPoolResponse } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireSiteAccess,
  resolveWorkspaceRoot,
  signPreview,
} from "../../../../../../lib/admin-auth";
import { buildFiles, candidateRevision, sourceRevision } from "../../../../../../lib/build-files";
import {
  LIVE_PREVIEW_RUN_ID,
  PREVIEW_COOKIE,
  hasLiveRelease,
} from "../../../../../../lib/build-preview";
import { readSiteBuildRun } from "../../../../../../lib/site-build-orchestrator";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";
import {
  RAW_PREVIEW_RUN_ID,
  isValidPreviewRef,
  listVerifiedSiteMedia,
} from "../../../../../../lib/site-media-pool";

type Context = { params: Promise<{ slug: string }> };

/** 解析站点当前默认预览标识：优先复用有效隔离候选，其次使用已发布正式态 `"live"`。 */
function resolveDefaultPreviewRef(root: string, slug: string): string | null {
  const paths = resolveTenantWorkspacePaths(root, slug);
  const run = readSiteBuildRun(root, slug);
  if (run && run.slug === slug) {
    try {
      const files = buildFiles(root, slug, run.run_id);
      if (
        existsSync(files.result) &&
        existsSync(files.candidate.siteCompiledJsonFile) &&
        run.input_hash === sourceRevision(paths) &&
        run.candidate_hash === candidateRevision(files.candidate)
      ) {
        return run.run_id;
      }
    } catch {
      // 忽略损坏候选记录，回退检查正式发布版本。
    }
  }
  return hasLiveRelease(root, slug) ? LIVE_PREVIEW_RUN_ID : null;
}

/** 确认目标预览标识对应的正式版、原始素材区或候选构建确实可读，以便签发匹配作用域的预览 Cookie。 */
function isPreviewRefAvailable(root: string, slug: string, previewRef: string): boolean {
  if (previewRef === RAW_PREVIEW_RUN_ID) {
    return true;
  }
  if (previewRef === LIVE_PREVIEW_RUN_ID) {
    return hasLiveRelease(root, slug);
  }
  try {
    const files = buildFiles(root, slug, previewRef);
    return existsSync(files.result) && existsSync(files.candidate.siteCompiledJsonFile);
  } catch {
    return false;
  }
}

/** 查询指定租户站点的已核验 `/media/*` 实拍图片池，管理员与授权租户只读可见。 */
export async function GET(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    requireSiteAccess(req, slug);
    assertSiteSlug(slug);

    const root = resolveWorkspaceRoot();
    const rawPreviewRef = new URL(req.url).searchParams.get("preview_ref")?.trim() ?? "";
    let previewRef: string;
    if (rawPreviewRef) {
      if (!isValidPreviewRef(rawPreviewRef)) {
        throw new AdminHttpError(400, "预览标识无效");
      }
      previewRef = rawPreviewRef;
    } else {
      previewRef = resolveDefaultPreviewRef(root, slug) ?? RAW_PREVIEW_RUN_ID;
    }

    const items = await listVerifiedSiteMedia(root, slug, previewRef);
    const payload: SiteMediaPoolResponse = {
      site_slug: slug,
      items,
      total: items.length,
    };
    const response = okJson(payload);
    response.headers.set("Cache-Control", "private, no-store");
    if (isPreviewRefAvailable(root, slug, previewRef)) {
      response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, previewRef), {
        path: `/preview/${slug}/${previewRef}`,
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
