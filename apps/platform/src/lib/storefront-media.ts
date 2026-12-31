import { lstat, open, realpath, stat, type FileHandle } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve } from "node:path";
import { NextResponse } from "next/server";

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;
const CONTENT_HASH_SEGMENT_RE = /(?:^|[-_.])[a-f0-9]{8,}(?:[-_.]|$)/i;
const MAX_MEDIA_PATH_DEPTH = 6;
const STREAM_CHUNK_BYTES = 64 * 1024;

export const CACHE_CONTROL_PREVIEW = "private, no-store";
export const CACHE_CONTROL_IMMUTABLE_DERIVED = "public, max-age=31536000, immutable";
export const CACHE_CONTROL_ORIGINAL_MEDIA = "public, max-age=300, stale-while-revalidate=86400";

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

/** 媒体分发可选参数：控制预览态隔离与 If-None-Match 协商缓存校验。 */
export interface ServeStorefrontMediaOptions {
  preview?: boolean;
  request?: Pick<Request, "headers">;
  ifNoneMatch?: string | null;
}

/** 校验目标路径严格位于基准目录内部，杜绝前缀碰撞与目录穿越。 */
function isWithinDirectory(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath);
  return rel.length > 0 && !rel.startsWith("..") && !isAbsolute(rel);
}

/** 判断路径是否属于内容哈希派生图（位于 `derived/` 且含内容哈希段），可下发长期不可变缓存。 */
export function isContentHashedDerivedMediaPath(file: readonly string[]): boolean {
  if (file.length < 2 || file[0] !== "derived") return false;
  return file.slice(1).some((segment) => CONTENT_HASH_SEGMENT_RE.test(segment));
}

/** 基于文件字节数与纳秒级修改时间生成弱 ETag（零文件内容同步读取，换图即失效）。 */
export function buildWeakFileEtag(sizeBytes: bigint, mtimeNs: bigint): string {
  return `W/"${sizeBytes.toString(16)}-${mtimeNs.toString(16)}"`;
}

/** 按 RFC 9110 弱比较规则判断请求头 `If-None-Match` 是否命中当前资源 ETag。 */
export function matchesIfNoneMatch(ifNoneMatch: string | null | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const trimmed = ifNoneMatch.trim();
  if (!trimmed) return false;
  if (trimmed === "*") return true;
  const normalizeWeak = (tag: string): string => tag.trim().replace(/^W\//i, "");
  const target = normalizeWeak(etag);
  return trimmed
    .split(",")
    .map((candidate) => normalizeWeak(candidate))
    .some((candidate) => candidate.length > 0 && candidate === target);
}

/** 解析调用方传入的布尔 preview 标记或扩展选项对象。 */
function normalizeServeOptions(
  previewOrOptions: boolean | ServeStorefrontMediaOptions
): { preview: boolean; ifNoneMatch: string | null } {
  if (typeof previewOrOptions === "boolean") {
    return { preview: previewOrOptions, ifNoneMatch: null };
  }
  const preview = previewOrOptions.preview === true;
  const ifNoneMatch =
    previewOrOptions.ifNoneMatch !== undefined
      ? previewOrOptions.ifNoneMatch
      : previewOrOptions.request?.headers.get("if-none-match") ?? null;
  return { preview, ifNoneMatch };
}

/** 根据文件类型、分级缓存策略与 ETag 生成安全响应头（PDF 强制 inline + nosniff + 禁脚本 CSP）。 */
function buildMediaResponseHeaders(params: {
  ext: string;
  contentType: string;
  fileName: string;
  preview: boolean;
  isImmutableDerived: boolean;
  etag?: string;
  lastModified?: string;
  contentLength?: string;
}): Record<string, string> {
  const cacheControl = params.preview
    ? CACHE_CONTROL_PREVIEW
    : params.isImmutableDerived
      ? CACHE_CONTROL_IMMUTABLE_DERIVED
      : CACHE_CONTROL_ORIGINAL_MEDIA;

  const headers: Record<string, string> = {
    "Content-Type": params.contentType,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
  };
  if (params.etag) {
    headers.ETag = params.etag;
  }
  if (params.lastModified) {
    headers["Last-Modified"] = params.lastModified;
  }
  if (params.contentLength !== undefined) {
    headers["Content-Length"] = params.contentLength;
  }
  if (params.ext === ".svg") {
    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  } else if (params.ext === ".pdf") {
    headers["Content-Disposition"] = `inline; filename="${params.fileName}"`;
    headers["Content-Security-Policy"] = "default-src 'none'";
  }
  return headers;
}

/** 按需异步打开文件并以 Web ReadableStream 分块流式读取，不阻塞事件循环且避免未消费响应在 Windows 遗留文件锁。 */
function createAsyncFileReadableStream(filePath: string, totalSize: number): ReadableStream<Uint8Array> {
  let handle: FileHandle | null = null;
  let position = 0;

  const closeHandle = async (): Promise<void> => {
    if (!handle) return;
    const active = handle;
    handle = null;
    try {
      await active.close();
    } catch {
      // 忽略句柄已关闭导致的重复关闭异常
    }
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (totalSize <= 0) {
          await closeHandle();
          controller.close();
          return;
        }
        if (!handle) {
          handle = await open(filePath, "r");
        }
        const remaining = totalSize - position;
        if (remaining <= 0) {
          await closeHandle();
          controller.close();
          return;
        }
        const toRead = Math.min(STREAM_CHUNK_BYTES, remaining);
        const buffer = Buffer.allocUnsafe(toRead);
        const { bytesRead } = await handle.read(buffer, 0, toRead, position);
        if (bytesRead <= 0) {
          await closeHandle();
          controller.close();
          return;
        }
        position += bytesRead;
        controller.enqueue(new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead));
        if (position >= totalSize) {
          await closeHandle();
          controller.close();
        }
      } catch (error) {
        await closeHandle();
        controller.error(error);
      }
    },
    async cancel() {
      await closeHandle();
    },
  });
}

/** 从指定媒体根目录异步流式安全分发图片与 PDF，支持分级缓存（预览 no-store / 内容哈希 derived immutable / 原图 ETag+304），逐段阻断路径穿越与符号链接越界。 */
export async function serveStorefrontMediaFromBaseDir(
  baseDir: string | null,
  file: string[],
  previewOrOptions: boolean | ServeStorefrontMediaOptions = false
): Promise<NextResponse> {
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
  const resolvedFile = resolve(resolvedBase, ...file);
  if (!isWithinDirectory(resolvedBase, resolvedFile)) {
    return new NextResponse(null, { status: 404 });
  }

  const { preview, ifNoneMatch } = normalizeServeOptions(previewOrOptions);

  try {
    const baseStat = await lstat(resolvedBase);
    if (!baseStat.isDirectory()) {
      return new NextResponse(null, { status: 404 });
    }

    let cursor = resolvedBase;
    for (let i = 0; i < file.length; i += 1) {
      cursor = resolve(cursor, file[i]);
      if (!isWithinDirectory(resolvedBase, cursor)) {
        return new NextResponse(null, { status: 404 });
      }
      const segStat = await lstat(cursor);
      if (segStat.isSymbolicLink()) {
        return new NextResponse(null, { status: 404 });
      }
      if (i < file.length - 1 && !segStat.isDirectory()) {
        return new NextResponse(null, { status: 404 });
      }
      if (i === file.length - 1 && !segStat.isFile()) {
        return new NextResponse(null, { status: 404 });
      }
    }

    const [realBase, realFile] = await Promise.all([
      realpath(resolvedBase),
      realpath(resolvedFile),
    ]);
    if (!isWithinDirectory(realBase, realFile)) {
      return new NextResponse(null, { status: 404 });
    }

    const fileStat = await stat(realFile, { bigint: true });
    if (!fileStat.isFile()) {
      return new NextResponse(null, { status: 404 });
    }

    const isImmutableDerived = isContentHashedDerivedMediaPath(file);
    const etag = preview ? undefined : buildWeakFileEtag(fileStat.size, fileStat.mtimeNs);
    const lastModified = preview
      ? undefined
      : new Date(Number(fileStat.mtimeMs)).toUTCString();

    if (!preview && etag && matchesIfNoneMatch(ifNoneMatch, etag)) {
      return new NextResponse(null, {
        status: 304,
        headers: buildMediaResponseHeaders({
          ext,
          contentType,
          fileName,
          preview,
          isImmutableDerived,
          etag,
          lastModified,
        }),
      });
    }

    const totalSize = Number(fileStat.size);
    const stream = createAsyncFileReadableStream(realFile, totalSize);
    return new NextResponse(stream, {
      status: 200,
      headers: buildMediaResponseHeaders({
        ext,
        contentType,
        fileName,
        preview,
        isImmutableDerived,
        etag,
        lastModified,
        contentLength: String(totalSize),
      }),
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}

/** 只分发当前版本 public/media 内的图片与 PDF 文档，阻止路径穿越与符号链接跳转到工作区其他位置。 */
export async function serveStorefrontMedia(
  dir: string | null,
  file: string[],
  previewOrOptions: boolean | ServeStorefrontMediaOptions = false
): Promise<NextResponse> {
  if (!dir) {
    return new NextResponse(null, { status: 404 });
  }
  return serveStorefrontMediaFromBaseDir(resolve(dir, "public", "media"), file, previewOrOptions);
}
