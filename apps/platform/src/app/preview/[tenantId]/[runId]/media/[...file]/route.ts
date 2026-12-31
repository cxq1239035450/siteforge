import { extname, resolve } from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { checkPreview, resolveWorkspaceRoot } from "../../../../../../lib/admin-auth";
import { previewPaths, PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import {
  RAW_PREVIEW_RUN_ID,
  VERIFIED_MEDIA_FILENAME_RE,
} from "../../../../../../lib/site-media-pool";
import {
  serveStorefrontMedia,
  serveStorefrontMediaFromBaseDir,
} from "../../../../../../lib/storefront-media";

export const runtime = "nodejs";

const SAFE_TENANT_SLUG_RE = /^[a-z0-9-]+$/;
const VERIFIED_PDF_FILENAME_RE = /^[A-Za-z0-9._-]+\.pdf$/i;

const VERIFIED_MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

/** 仅从租户 dossier/raw/media 异步流式读取白名单位图或 PDF 文档，严格校验文件名与 realpath 边界，防符号链接越权。 */
async function serveRawVerifiedMedia(tenantId: string, file: string[]): Promise<NextResponse> {
  if (!SAFE_TENANT_SLUG_RE.test(tenantId) || !Array.isArray(file) || file.length !== 1) {
    return new NextResponse(null, { status: 404 });
  }
  const filename = file[0];
  if (
    !filename ||
    filename === "." ||
    filename === ".." ||
    (!VERIFIED_MEDIA_FILENAME_RE.test(filename) && !VERIFIED_PDF_FILENAME_RE.test(filename))
  ) {
    return new NextResponse(null, { status: 404 });
  }
  const ext = extname(filename).toLowerCase();
  if (!VERIFIED_MIME_BY_EXT[ext]) {
    return new NextResponse(null, { status: 404 });
  }

  const rawMediaDir = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), tenantId).rawMediaDir;
  return serveStorefrontMediaFromBaseDir(rawMediaDir, [filename], { preview: true });
}

/** 候选、正式态预览及未发布原始素材仅在本次受鉴权预览作用域内可见，支持 derived/* 与 PDF 异步流式直出。 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ tenantId: string; runId: string; file: string[] }> }
) {
  const { tenantId, runId, file } = await context.params;
  const token = req.cookies.get(PREVIEW_COOKIE)?.value;
  if (!token || !SAFE_TENANT_SLUG_RE.test(tenantId)) {
    return new NextResponse(null, { status: 404 });
  }

  if (runId === RAW_PREVIEW_RUN_ID) {
    if (!checkPreview(token, tenantId, RAW_PREVIEW_RUN_ID)) {
      return new NextResponse(null, { status: 404 });
    }
    return serveRawVerifiedMedia(tenantId, file);
  }

  const paths = previewPaths(tenantId, runId, token);
  if (!paths) {
    return new NextResponse(null, { status: 404 });
  }
  const primary = await serveStorefrontMedia(paths.siteDir, file, { preview: true, request: req });
  if (primary.status !== 404) {
    return primary;
  }
  const expectedMediaDir = resolve(paths.siteDir, "public", "media");
  if (paths.sitePublicMediaDir && resolve(paths.sitePublicMediaDir) !== expectedMediaDir) {
    const directMedia = await serveStorefrontMediaFromBaseDir(paths.sitePublicMediaDir, file, {
      preview: true,
      request: req,
    });
    if (directMedia.status !== 404) {
      return directMedia;
    }
  }
  if (Array.isArray(file) && file.length >= 2 && file[0] === "derived") {
    const workspaceSiteDir = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), tenantId).siteDir;
    const derivedFallback = await serveStorefrontMedia(workspaceSiteDir, file, {
      preview: true,
      request: req,
    });
    if (derivedFallback.status !== 404) {
      return derivedFallback;
    }
  }
  return serveRawVerifiedMedia(tenantId, file);
}
