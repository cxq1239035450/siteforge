import { existsSync, readFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { resolveWorkspaceRoot } from "../../../../../lib/admin-auth";

export const runtime = "nodejs";

const TENANT_SLUG_RE = /^[a-z0-9-]+$/;
const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

/** 为平台多租户 SSR 预览路由安全分发站点工作区内的图片素材（零越权路径遍历风险）。 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ tenantId: string; file: string[] }> }
) {
  const { tenantId, file } = await context.params;
  if (
    !TENANT_SLUG_RE.test(tenantId) ||
    !Array.isArray(file) ||
    file.length === 0 ||
    file.some((seg) => !SAFE_SEGMENT_RE.test(seg) || seg === "." || seg === "..")
  ) {
    return new NextResponse(null, { status: 404 });
  }

  const ext = extname(file[file.length - 1] ?? "").toLowerCase();
  const contentType = MIME_BY_EXT[ext];
  if (!contentType) {
    return new NextResponse(null, { status: 404 });
  }

  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, tenantId);
  const candidateRoots = [
    resolve(join(paths.siteDir, "public", "media")),
    resolve(paths.rawMediaDir),
  ];

  for (const baseDir of candidateRoots) {
    const resolvedFile = resolve(baseDir, ...file);
    if (
      resolvedFile !== baseDir &&
      resolvedFile.startsWith(baseDir + sep) &&
      existsSync(resolvedFile)
    ) {
      const buffer = readFileSync(resolvedFile);
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
          "X-Content-Type-Options": "nosniff",
          ...(ext === ".svg"
            ? { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" }
            : {}),
        },
      });
    }
  }

  return new NextResponse(null, { status: 404 });
}
