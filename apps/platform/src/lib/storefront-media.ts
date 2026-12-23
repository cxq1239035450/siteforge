import { existsSync, realpathSync, readFileSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { NextResponse } from "next/server";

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

/** 只分发当前版本 public/media 内的图片，阻止符号链接跳转到工作区其他位置。 */
export function serveStorefrontMedia(dir: string | null, file: string[], preview = false) {
  if (
    !dir ||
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

  const baseDir = resolve(dir, "public", "media");
  const resolvedFile = resolve(baseDir, ...file);
  if (resolvedFile.startsWith(baseDir + sep) && existsSync(resolvedFile) &&
      realpathSync(resolvedFile).startsWith(realpathSync(baseDir) + sep)) {
    const buffer = readFileSync(resolvedFile);
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": preview ? "private, no-store" : "public, no-cache",
        "X-Content-Type-Options": "nosniff",
        ...(ext === ".svg"
          ? { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" }
          : {}),
      },
    });
  }

  return new NextResponse(null, { status: 404 });
}
