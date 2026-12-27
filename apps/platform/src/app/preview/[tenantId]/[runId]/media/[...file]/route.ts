import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { checkPreview, resolveWorkspaceRoot } from "../../../../../../lib/admin-auth";
import { previewPaths, PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import {
  RAW_PREVIEW_RUN_ID,
  VERIFIED_MEDIA_FILENAME_RE,
} from "../../../../../../lib/site-media-pool";
import { serveStorefrontMedia } from "../../../../../../lib/storefront-media";

const SAFE_TENANT_SLUG_RE = /^[a-z0-9-]+$/;

const VERIFIED_MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

/** 仅从租户 dossier/raw/media 读取白名单位图文件，严格校验文件名与 realpath 边界，防符号链接越权。 */
function serveRawVerifiedMedia(tenantId: string, file: string[]): NextResponse {
  if (!SAFE_TENANT_SLUG_RE.test(tenantId) || !Array.isArray(file) || file.length !== 1) {
    return new NextResponse(null, { status: 404 });
  }
  const filename = file[0];
  if (!filename || filename === "." || filename === ".." || !VERIFIED_MEDIA_FILENAME_RE.test(filename)) {
    return new NextResponse(null, { status: 404 });
  }
  const contentType = VERIFIED_MIME_BY_EXT[extname(filename).toLowerCase()];
  if (!contentType) {
    return new NextResponse(null, { status: 404 });
  }

  const rawMediaDir = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), tenantId).rawMediaDir;
  if (!existsSync(rawMediaDir)) {
    return new NextResponse(null, { status: 404 });
  }
  const baseDir = resolve(rawMediaDir);
  const resolvedFile = resolve(baseDir, filename);
  if (!resolvedFile.startsWith(baseDir + sep) || !existsSync(resolvedFile)) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    const stat = lstatSync(resolvedFile);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return new NextResponse(null, { status: 404 });
    }
    const realBase = realpathSync(baseDir);
    const realFile = realpathSync(resolvedFile);
    if (!realFile.startsWith(realBase + sep)) {
      return new NextResponse(null, { status: 404 });
    }
    const buffer = readFileSync(realFile);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}

/** 候选、正式态预览及未发布原始素材仅在本次受鉴权预览作用域内可见。 */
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
  const primary = serveStorefrontMedia(paths.siteDir, file, true);
  if (primary.status !== 404) {
    return primary;
  }
  return serveRawVerifiedMedia(tenantId, file);
}
