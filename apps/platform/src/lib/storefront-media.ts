import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { extname, isAbsolute, relative, resolve } from "node:path";
import { NextResponse } from "next/server";

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;
const MAX_MEDIA_PATH_DEPTH = 6;

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
};

/** 校验目标路径严格位于基准目录内部，杜绝前缀碰撞与目录穿越。 */
function isWithinDirectory(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath);
  return rel.length > 0 && !rel.startsWith("..") && !isAbsolute(rel);
}

/** 根据文件类型与预览状态生成安全响应头（PDF 强制 inline + nosniff + 禁脚本 CSP）。 */
function buildMediaResponseHeaders(
  ext: string,
  contentType: string,
  fileName: string,
  preview: boolean
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Cache-Control": preview ? "private, no-store" : "public, no-cache",
    "X-Content-Type-Options": "nosniff",
  };
  if (ext === ".svg") {
    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  } else if (ext === ".pdf") {
    headers["Content-Disposition"] = `inline; filename="${fileName}"`;
    headers["Content-Security-Policy"] = "default-src 'none'";
  }
  return headers;
}

/** 从指定媒体根目录安全分发图片与 PDF，支持 derived/* 多层路径，逐段阻断路径穿越与符号链接越界。 */
export function serveStorefrontMediaFromBaseDir(
  baseDir: string | null,
  file: string[],
  preview = false
): NextResponse {
  if (
    !baseDir ||
    !Array.isArray(file) ||
    file.length === 0 ||
    file.length > MAX_MEDIA_PATH_DEPTH ||
    file.some((seg) => !seg || seg === "." || seg === ".." || !SAFE_SEGMENT_RE.test(seg))
  ) {
    return new NextResponse(null, { status: 404 });
  }

  const fileName = file[file.length - 1] ?? "";
  const ext = extname(fileName).toLowerCase();
  const contentType = MIME_BY_EXT[ext];
  if (!contentType) {
    return new NextResponse(null, { status: 404 });
  }

  const resolvedBase = resolve(baseDir);
  if (!existsSync(resolvedBase)) {
    return new NextResponse(null, { status: 404 });
  }

  const resolvedFile = resolve(resolvedBase, ...file);
  if (!isWithinDirectory(resolvedBase, resolvedFile)) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    let cursor = resolvedBase;
    for (let i = 0; i < file.length; i += 1) {
      cursor = resolve(cursor, file[i]);
      if (!isWithinDirectory(resolvedBase, cursor) || !existsSync(cursor)) {
        return new NextResponse(null, { status: 404 });
      }
      const stat = lstatSync(cursor);
      if (stat.isSymbolicLink()) {
        return new NextResponse(null, { status: 404 });
      }
      if (i < file.length - 1 && !stat.isDirectory()) {
        return new NextResponse(null, { status: 404 });
      }
      if (i === file.length - 1 && !stat.isFile()) {
        return new NextResponse(null, { status: 404 });
      }
    }

    const realBase = realpathSync(resolvedBase);
    const realFile = realpathSync(resolvedFile);
    if (!isWithinDirectory(realBase, realFile)) {
      return new NextResponse(null, { status: 404 });
    }

    const buffer = readFileSync(realFile);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: buildMediaResponseHeaders(ext, contentType, fileName, preview),
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}

/** 只分发当前版本 public/media 内的图片与 PDF 文档，阻止路径穿越与符号链接跳转到工作区其他位置。 */
export function serveStorefrontMedia(dir: string | null, file: string[], preview = false): NextResponse {
  if (!dir) {
    return new NextResponse(null, { status: 404 });
  }
  return serveStorefrontMediaFromBaseDir(resolve(dir, "public", "media"), file, preview);
}
