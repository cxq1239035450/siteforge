import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import type { NextRequest } from "next/server";
import type { SiteMediaAssetItem, SiteMediaPoolResponse } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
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
import { loadSharpInProcess } from "../../../../../../lib/material-media";
import { readSiteBuildRun } from "../../../../../../lib/site-build-orchestrator";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";
import {
  RAW_PREVIEW_RUN_ID,
  VERIFIED_MEDIA_FILENAME_RE,
  isValidPreviewRef,
  listVerifiedSiteMedia,
} from "../../../../../../lib/site-media-pool";

type Context = { params: Promise<{ slug: string }> };

/** 单张原地上传媒体图片的体积上限（10 MB）。 */
const MEDIA_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

const ALLOWED_MEDIA_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

const FORBIDDEN_MEDIA_MIMES = new Set([
  "image/svg+xml",
  "text/html",
  "application/xhtml+xml",
  "text/xml",
  "application/xml",
  "application/javascript",
  "text/javascript",
  "application/ecmascript",
  "application/x-msdownload",
  "application/x-dosexec",
  "application/x-executable",
  "application/x-sh",
  "application/x-httpd-php",
]);

const DANGEROUS_MARKUP_RE =
  /(?:<!doctype\s+html|<html\b|<head\b|<body\b|<svg\b|<script\b|<iframe\b|<?xml\b|javascript:|on(?:error|load|click)\s*=)/i;

type DetectedRasterFormat = "png" | "jpeg" | "webp";

interface ValidatedUploadedMedia {
  safeFilename: string;
  stem: string;
  extension: ".png" | ".jpg" | ".jpeg" | ".webp";
  format: DetectedRasterFormat;
  sha256: string;
  bytes: Buffer;
}

interface SiteMediaUploadResponse {
  site_slug: string;
  asset: SiteMediaAssetItem;
  derived_webp_path?: string;
  derived_webp_url?: string;
  items: SiteMediaAssetItem[];
  total: number;
}

/** 判断 FormData 字段是否为支持二进制读取的上传文件对象。 */
function isUploadedFile(value: FormDataEntryValue | null): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as File).arrayBuffer === "function" &&
    typeof (value as File).name === "string"
  );
}

/** 检测常见可执行程序魔数头，拦截伪装为位图的 PE/ELF/Mach-O/Shebang 载荷。 */
function hasExecutableSignature(bytes: Buffer): boolean {
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return true;
  if (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21) return true;
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return true;
  }
  return false;
}

/** 通过文件头魔数字节严格识别真实位图格式（仅允许 PNG / JPEG / WebP）。 */
function detectMagicRasterFormat(bytes: Buffer): DetectedRasterFormat | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

/** 校验并规范化单张上传媒体图片：拦截路径穿越、SVG/HTML 伪装、超限体积与非法魔数。 */
function validateUploadedMedia(input: {
  rawFilename: string;
  declaredMime: string;
  bytes: Buffer;
}): ValidatedUploadedMedia {
  const rawName = input.rawFilename.trim();
  if (!rawName) {
    throw new AdminHttpError(400, "缺少上传图片文件名");
  }
  if (
    rawName.includes("..") ||
    rawName.includes("/") ||
    rawName.includes("\\") ||
    rawName.includes("\0") ||
    rawName.startsWith(".")
  ) {
    throw new AdminHttpError(400, "非法文件名，禁止路径穿越字符或隐藏文件名");
  }

  const normalizedMime = input.declaredMime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalizedMime && FORBIDDEN_MEDIA_MIMES.has(normalizedMime)) {
    throw new AdminHttpError(400, "不支持的图片 MIME 类型，禁止上传 SVG、HTML 或可执行载荷");
  }

  const ext = extname(rawName).toLowerCase();
  if (!ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
    throw new AdminHttpError(400, "仅支持上传 PNG、JPEG 或 WebP 格式的真实位图图片");
  }

  const { bytes } = input;
  if (bytes.length === 0) {
    throw new AdminHttpError(400, "上传图片内容为空");
  }
  if (bytes.length > MEDIA_UPLOAD_MAX_BYTES) {
    throw new AdminHttpError(400, "图片体积超过 10 MB 上限");
  }
  if (hasExecutableSignature(bytes)) {
    throw new AdminHttpError(400, "检测到非法可执行文件头，已拒绝上传");
  }

  const detected = detectMagicRasterFormat(bytes);
  if (!detected) {
    const headText = bytes.subarray(0, Math.min(bytes.length, 4096)).toString("utf8");
    if (DANGEROUS_MARKUP_RE.test(headText)) {
      throw new AdminHttpError(400, "检测到伪装的 SVG/HTML/脚本内容，已拒绝上传");
    }
    throw new AdminHttpError(400, "图片魔数校验失败，仅允许真实 PNG、JPEG 或 WebP 文件");
  }

  const expectedFormat: DetectedRasterFormat =
    ext === ".png" ? "png" : ext === ".webp" ? "webp" : "jpeg";
  if (detected !== expectedFormat) {
    throw new AdminHttpError(400, "文件扩展名与真实图片二进制魔数不匹配，已拒绝上传");
  }

  const rawStem = rawName.slice(0, rawName.length - ext.length);
  const safeStem =
    rawStem
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/\.{2,}/g, "-")
      .replace(/^[_.-]+|[_.-]+$/g, "")
      .slice(0, 64) || "uploaded-photo";

  const extension = ext as ".png" | ".jpg" | ".jpeg" | ".webp";
  const safeFilename = `${safeStem}${extension}`;
  if (!VERIFIED_MEDIA_FILENAME_RE.test(safeFilename)) {
    throw new AdminHttpError(400, "规范化后的图片文件名不合法");
  }

  return {
    safeFilename,
    stem: safeStem,
    extension,
    format: detected,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes,
  };
}

/** 在不覆盖既有同名核验资产的前提下分配落盘文件名，并二次核验真实目录边界。 */
function resolveSafeUploadFilename(
  rawMediaDir: string,
  validated: ValidatedUploadedMedia
): { filename: string; absolutePath: string } {
  const baseDir = resolve(rawMediaDir);
  let filename = validated.safeFilename;
  let candidatePath = resolve(baseDir, filename);
  if (existsSync(candidatePath)) {
    filename = `${validated.stem}-${validated.sha256.slice(0, 8)}${validated.extension}`;
    candidatePath = resolve(baseDir, filename);
  }
  if (!VERIFIED_MEDIA_FILENAME_RE.test(filename) || !candidatePath.startsWith(baseDir + sep)) {
    throw new AdminHttpError(400, "目标保存路径越界，已拒绝写入");
  }
  return { filename, absolutePath: candidatePath };
}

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

/** 管理员原地上传已核验位图图片（PNG/JPEG/WebP，<= 10 MB），强制魔数与防穿越校验并异步通过 sharp 派生 WebP。 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    requireSiteAccess(req, slug);
    requireAdminSession(req);
    assertSiteSlug(slug);

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      throw new AdminHttpError(400, "请以 multipart/form-data 格式上传图片文件");
    }

    const rawFile = formData.get("file") ?? formData.get("image");
    if (!isUploadedFile(rawFile)) {
      throw new AdminHttpError(400, "缺少上传图片文件字段（file）");
    }
    if (rawFile.size > MEDIA_UPLOAD_MAX_BYTES) {
      throw new AdminHttpError(400, "图片体积超过 10 MB 上限");
    }

    const rawFilenameOverride = formData.get("filename");
    const rawFilename =
      typeof rawFilenameOverride === "string" && rawFilenameOverride.trim()
        ? rawFilenameOverride.trim()
        : rawFile.name;

    const bytes = Buffer.from(await rawFile.arrayBuffer());
    const validated = validateUploadedMedia({
      rawFilename,
      declaredMime: rawFile.type || "",
      bytes,
    });

    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    mkdirSync(paths.rawMediaDir, { recursive: true });
    mkdirSync(paths.sitePublicMediaDir, { recursive: true });

    const { filename, absolutePath } = resolveSafeUploadFilename(paths.rawMediaDir, validated);
    writeFileSync(absolutePath, validated.bytes);

    // 同步至站点公开媒体目录（以及当前有效隔离候选目录）以支持设计台即时预览
    const sitePublicCopy = resolve(paths.sitePublicMediaDir, filename);
    if (sitePublicCopy.startsWith(resolve(paths.sitePublicMediaDir) + sep)) {
      writeFileSync(sitePublicCopy, validated.bytes);
    }

    const activePreviewRef = resolveDefaultPreviewRef(root, slug);
    let candidatePublicMediaDir: string | null = null;
    if (activePreviewRef && activePreviewRef !== LIVE_PREVIEW_RUN_ID && activePreviewRef !== RAW_PREVIEW_RUN_ID) {
      try {
        const candFiles = buildFiles(root, slug, activePreviewRef);
        mkdirSync(candFiles.candidate.rawMediaDir, { recursive: true });
        mkdirSync(candFiles.candidate.sitePublicMediaDir, { recursive: true });
        const candRawCopy = resolve(candFiles.candidate.rawMediaDir, filename);
        const candPublicCopy = resolve(candFiles.candidate.sitePublicMediaDir, filename);
        if (candRawCopy.startsWith(resolve(candFiles.candidate.rawMediaDir) + sep)) {
          writeFileSync(candRawCopy, validated.bytes);
        }
        if (candPublicCopy.startsWith(resolve(candFiles.candidate.sitePublicMediaDir) + sep)) {
          writeFileSync(candPublicCopy, validated.bytes);
          candidatePublicMediaDir = candFiles.candidate.sitePublicMediaDir;
        }
      } catch {
        // 忽略候选镜像同步异常，主 raw-media 已安全持久化
      }
    }

    // 使用进程内异步 sharp 派生优化 WebP（遵循 sharp.concurrency(2)，无阻塞子进程）
    let derivedWebpPath: string | undefined;
    let derivedWebpUrl: string | undefined;
    const sharpFactory = loadSharpInProcess();
    if (sharpFactory) {
      try {
        const derivedDir = join(paths.sitePublicMediaDir, "derived");
        mkdirSync(derivedDir, { recursive: true });
        const derivedFilename = `${validated.stem}-${validated.sha256.slice(0, 8)}.webp`;
        const derivedAbs = resolve(derivedDir, derivedFilename);
        if (derivedAbs.startsWith(resolve(derivedDir) + sep)) {
          const derivedBuffer = await sharpFactory(validated.bytes)
            .rotate()
            .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
            .webp({ quality: 82 })
            .toBuffer();
          writeFileSync(derivedAbs, derivedBuffer);
          if (candidatePublicMediaDir) {
            const candDerivedDir = join(candidatePublicMediaDir, "derived");
            mkdirSync(candDerivedDir, { recursive: true });
            const candDerivedAbs = resolve(candDerivedDir, derivedFilename);
            if (candDerivedAbs.startsWith(resolve(candDerivedDir) + sep)) {
              writeFileSync(candDerivedAbs, derivedBuffer);
            }
          }
          derivedWebpPath = `/media/derived/${derivedFilename}`;
        }
      } catch {
        // 极简测试桩图片无法解码像素流时优雅保留原图，不阻断合法文件头校验通过的上传
      }
    }

    const previewRef = activePreviewRef ?? RAW_PREVIEW_RUN_ID;
    if (derivedWebpPath) {
      derivedWebpUrl = `/preview/${slug}/${previewRef}${derivedWebpPath}`;
    }

    const items = await listVerifiedSiteMedia(root, slug, previewRef);
    const webPath = `/media/${filename}`;
    const uploadedAsset: SiteMediaAssetItem =
      items.find((item) => item.path === webPath) ?? {
        path: webPath,
        preview_url: `/preview/${slug}/${previewRef}/media/${filename}`,
        width: 0,
        height: 0,
        aspect_ratio: 0,
        source_role: "raw",
        label: filename,
      };

    const payload: SiteMediaUploadResponse = {
      site_slug: slug,
      asset: uploadedAsset,
      ...(derivedWebpPath ? { derived_webp_path: derivedWebpPath } : {}),
      ...(derivedWebpUrl ? { derived_webp_url: derivedWebpUrl } : {}),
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
