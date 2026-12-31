import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import sharp, { type Sharp } from "sharp";

/** 进程内 sharp 并发线程上限，防止批量派生转码挤占 SSR 渲染线程。 */
export const MEDIA_PROCESSOR_SHARP_CONCURRENCY = 2;
if (typeof sharp.concurrency === "function") {
  try {
    sharp.concurrency(MEDIA_PROCESSOR_SHARP_CONCURRENCY);
  } catch {
    // 忽略受限运行时动态并发设置异常
  }
}
import {
  MediaBindingsSchema,
  buildMediaSlotKey,
  type MediaBindingEntry,
  type MediaBindingLayoutFallback,
  type MediaBindingVariant,
  type MediaBindings,
  type MediaDerivation,
  type MediaInventory,
  type MediaInventoryItem,
  type MediaPlan,
  type MediaPlanSlot,
  type MediaProvenance,
  type MediaSlotEvidence,
  type MediaSubjectBBox,
  type MediaUsage,
} from "@siteforge/contracts";

/**
 * 本地图片派生处理器（基于 sharp / libvips）。
 *
 * 构建期/建站期将所有多视口派生图（桌面 16:9、移动 4:5、缩略图 1:1）预生成至
 * `public/media/derived/`，因此剥离导出的独立站 Alpine Docker 容器（`node:22-alpine`）
 * 运行时零 `sharp` 依赖，也无需在容器内安装本地二进制。
 */

export const DEFAULT_MEDIA_PROCESSOR_VERSION = "wp10-sharp-v1";
const MAX_SUBJECT_LOSS_RATIO = 0.15;
const RASTER_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".tiff", ".tif", ".gif"]);
const SAFE_FILE_SEGMENT_RE = /[^a-zA-Z0-9._-]+/g;
const MAX_LOCAL_PROCESS_CACHE_ENTRIES = 256;
const localProcessResultCache = new Map<string, ProcessImageLocallyResult>();

export interface MediaTargetSize {
  width: number;
  height: number;
}

export interface SubjectSafeCropRegion {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SubjectSafeCropPlan {
  mode: "crop" | "fit";
  region?: SubjectSafeCropRegion;
  lossRatio: number;
}

export interface ProcessImageLocallyOptions {
  /** 原始素材磁盘绝对路径（只读，绝不原地覆盖或修改）。 */
  inputPath: string;
  /** 派生文件输出目录（例如 `<siteDir>/public/media/derived`）。 */
  outputDir: string;
  /** 派生文件公开 URL 前缀，默认 `"/media/derived"`。 */
  publicUrlPrefix?: string;
  /** 原始素材 ID，用于派生文件名与 `MediaDerivation.sourceAssetId` 溯源。 */
  sourceAssetId?: string;
  /** 归一化主体边界框（0..1），优先保证主体完整不被裁切。 */
  subjectBBox?: MediaSubjectBBox;
  /** 兼容旧版焦点坐标字符串（如 `"50% 30%"` / `"left top"`），缺少 `subjectBBox` 时生效。 */
  focalPoint?: string;
  /** 桌面端目标画幅，默认 1280×720（16:9）。 */
  desktopTarget?: MediaTargetSize;
  /** 移动端目标画幅，默认 720×900（4:5）。 */
  mobileTarget?: MediaTargetSize;
  /** 缩略图目标画幅，默认 400×400（1:1）。 */
  thumbnailTarget?: MediaTargetSize;
  /** 是否为文字叠加型首屏：主体放不下时回退 `"stack"` 而非 `"fit"`。 */
  isTextOverlayHero?: boolean;
  /** 主输出格式，默认 `"webp"`。 */
  format?: "webp" | "avif" | "jpeg" | "png";
  /** 当主格式非 `"avif"` 时是否同时输出高压缩 AVIF 现代格式伴生派生文件，默认 `true`。 */
  emitAvif?: boolean;
  /** AVIF 压缩质量（30..90），默认基于主质量自动映射。 */
  avifQuality?: number;
  /** 当主格式为 `"webp"` 时是否同时输出 JPEG/PNG 兼容文件，默认 `true`。 */
  emitFallbackFormat?: boolean;
  /** 压缩质量（1..100），默认 82。 */
  quality?: number;
  /** 处理器版本号，默认 `"wp10-sharp-v1"`。 */
  processorVersion?: string;
}

export interface ProcessedVariantArtifact {
  variant: MediaBindingVariant;
  outputPath: string;
  mode: "crop" | "fit";
  lossRatio: number;
  /** 伴生 AVIF 现代格式派生变体（与 WebP 同源同步产出）。 */
  avifVariant?: MediaBindingVariant;
  avifPath?: string;
  fallbackVariant?: MediaBindingVariant;
  fallbackPath?: string;
  derivation: MediaDerivation;
}

export interface ProcessImageLocallyResult {
  sourceAssetId: string;
  sourceHash: string;
  originalWidth: number;
  originalHeight: number;
  hasAlpha: boolean;
  autoRotated: boolean;
  exifStripped: boolean;
  provenance: "derived-faithful";
  desktop: MediaBindingVariant;
  mobile: MediaBindingVariant;
  thumbnail: MediaBindingVariant;
  artifacts: {
    desktop: ProcessedVariantArtifact;
    mobile: ProcessedVariantArtifact;
    thumbnail: ProcessedVariantArtifact;
  };
  layoutFallback?: MediaBindingLayoutFallback;
  steps: string[];
  derivation: MediaDerivation;
}

export interface ExternalMediaSlotContext {
  slot: MediaPlanSlot;
  sourceItem?: MediaInventoryItem;
  mediaRootDir: string;
  outputDir: string;
  publicUrlPrefix: string;
}

export type ExternalMediaSlotHandler = (
  context: ExternalMediaSlotContext
) => Promise<MediaBindingEntry | null>;

export interface MaterializeMediaBindingsOptions {
  mediaPlan: MediaPlan;
  mediaInventory: MediaInventory;
  /** 工作区原始媒体根目录（例如 `workspaces/<slug>/dossier/raw/media`）。 */
  mediaRootDir: string;
  /** 派生图片输出目录（例如 `workspaces/<slug>/site/public/media/derived`）。 */
  outputDir: string;
  /** 派生图公开访问 URL 前缀，默认 `"/media/derived"`。 */
  publicUrlPrefix?: string;
  /** 构建运行 ID，写入 `media-bindings.json`。 */
  buildRunId?: string;
  /** 可选附加媒体查找目录（如 `site/public/media`），仅允许在目录内只读访问。 */
  fallbackMediaDirs?: string[];
  /** 若提供该路径，自动将校验后的 `MediaBindings` 写入 JSON 文件。 */
  bindingsOutputFile?: string;
  /** 可选受控外部生图/修图回调（由 WP-11 适配器接入）。 */
  externalSlotHandler?: ExternalMediaSlotHandler;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sha256Buffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function sanitizeFileSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(SAFE_FILE_SEGMENT_RE, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 64) || "asset";
}

function normalizeUrlPrefix(prefix?: string): string {
  const cleaned = (prefix ?? "/media/derived").trim().replace(/\/+$/, "");
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

/** 将焦点字符串（百分比或方位关键词）解析为归一化坐标 `(fx, fy)`（0..1）。 */
function parseFocalPoint(focalPoint?: string): { x: number; y: number } {
  if (!focalPoint?.trim()) return { x: 0.5, y: 0.5 };
  const tokens = focalPoint.trim().toLowerCase().split(/\s+/);
  const parseAxis = (token: string | undefined, axis: "x" | "y"): number => {
    if (!token) return 0.5;
    if (token.endsWith("%")) {
      const parsed = Number.parseFloat(token.slice(0, -1));
      if (Number.isFinite(parsed)) return clamp(parsed / 100, 0, 1);
    }
    if (axis === "x") {
      if (token === "left") return 0.2;
      if (token === "right") return 0.8;
    } else {
      if (token === "top") return 0.2;
      if (token === "bottom") return 0.8;
    }
    return 0.5;
  };
  return {
    x: parseAxis(tokens[0], "x"),
    y: parseAxis(tokens[1] ?? tokens[0], "y"),
  };
}

/**
 * 计算主体边界框安全裁切区域：
 * - 在源图内取符合目标纵横比的最大裁切窗口，优先将 `subjectBBox` 完整囊括；
 * - 若主体无法放入目标画幅且裁切损失超过 15%（默认阈值），自动切换为无裁切 `fit` 模式。
 */
export function computeSubjectSafeCrop(params: {
  srcWidth: number;
  srcHeight: number;
  targetWidth: number;
  targetHeight: number;
  subjectBBox?: MediaSubjectBBox;
  focalPoint?: string;
  maxSubjectLossRatio?: number;
}): SubjectSafeCropPlan {
  const srcWidth = Math.max(1, Math.round(params.srcWidth));
  const srcHeight = Math.max(1, Math.round(params.srcHeight));
  const targetWidth = Math.max(1, Math.round(params.targetWidth));
  const targetHeight = Math.max(1, Math.round(params.targetHeight));
  const maxLoss = params.maxSubjectLossRatio ?? MAX_SUBJECT_LOSS_RATIO;

  const targetRatio = targetWidth / targetHeight;
  const srcRatio = srcWidth / srcHeight;

  let cropWidth: number;
  let cropHeight: number;
  if (srcRatio >= targetRatio) {
    cropHeight = srcHeight;
    cropWidth = Math.max(1, Math.min(srcWidth, Math.round(srcHeight * targetRatio)));
  } else {
    cropWidth = srcWidth;
    cropHeight = Math.max(1, Math.min(srcHeight, Math.round(srcWidth / targetRatio)));
  }

  if (params.subjectBBox) {
    const subLeft = Math.floor(clamp(params.subjectBBox.x, 0, 1) * srcWidth);
    const subTop = Math.floor(clamp(params.subjectBBox.y, 0, 1) * srcHeight);
    const subRight = Math.min(
      srcWidth,
      Math.max(subLeft + 1, Math.ceil(clamp(params.subjectBBox.x + params.subjectBBox.width, 0, 1) * srcWidth))
    );
    const subBottom = Math.min(
      srcHeight,
      Math.max(subTop + 1, Math.ceil(clamp(params.subjectBBox.y + params.subjectBBox.height, 0, 1) * srcHeight))
    );
    const subW = Math.max(1, subRight - subLeft);
    const subH = Math.max(1, subBottom - subTop);
    const centerX = subLeft + subW / 2;
    const centerY = subTop + subH / 2;

    let left = Math.round(clamp(centerX - cropWidth / 2, 0, srcWidth - cropWidth));
    let top = Math.round(clamp(centerY - cropHeight / 2, 0, srcHeight - cropHeight));

    if (subW <= cropWidth) {
      if (subLeft < left) left = Math.max(0, subLeft);
      if (subRight > left + cropWidth) left = Math.min(srcWidth - cropWidth, subRight - cropWidth);
    }
    if (subH <= cropHeight) {
      if (subTop < top) top = Math.max(0, subTop);
      if (subBottom > top + cropHeight) top = Math.min(srcHeight - cropHeight, subBottom - cropHeight);
    }

    const interW = Math.max(0, Math.min(left + cropWidth, subRight) - Math.max(left, subLeft));
    const interH = Math.max(0, Math.min(top + cropHeight, subBottom) - Math.max(top, subTop));
    const subjectArea = subW * subH;
    const lossRatio = subjectArea > 0 ? Math.max(0, 1 - (interW * interH) / subjectArea) : 0;

    if (lossRatio > maxLoss) {
      return { mode: "fit", lossRatio };
    }

    return {
      mode: "crop",
      region: { left, top, width: cropWidth, height: cropHeight },
      lossRatio,
    };
  }

  const focal = parseFocalPoint(params.focalPoint);
  const left = Math.round(clamp(focal.x * srcWidth - cropWidth / 2, 0, srcWidth - cropWidth));
  const top = Math.round(clamp(focal.y * srcHeight - cropHeight / 2, 0, srcHeight - cropHeight));

  return {
    mode: "crop",
    region: { left, top, width: cropWidth, height: cropHeight },
    lossRatio: 0,
  };
}

/** 将比例字符串（如 `"16:9"`、`"4:5"`、`"1:1"`）解析为标准像素目标尺寸。 */
export function resolveTargetDimensions(
  ratio: string | undefined,
  kind: "desktop" | "mobile" | "thumbnail"
): MediaTargetSize {
  if (kind === "thumbnail") return { width: 400, height: 400 };
  const cleaned = (ratio ?? "").trim();
  if (cleaned === "16:9") {
    return kind === "desktop" ? { width: 1280, height: 720 } : { width: 720, height: 405 };
  }
  if (cleaned === "4:5") {
    return kind === "desktop" ? { width: 960, height: 1200 } : { width: 720, height: 900 };
  }
  if (cleaned === "4:3") {
    return kind === "desktop" ? { width: 1200, height: 900 } : { width: 720, height: 540 };
  }
  if (cleaned === "3:4") {
    return kind === "desktop" ? { width: 900, height: 1200 } : { width: 720, height: 960 };
  }
  if (cleaned === "1:1") {
    return kind === "desktop" ? { width: 800, height: 800 } : { width: 720, height: 720 };
  }

  const match = /^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/i.exec(cleaned);
  if (match) {
    const rw = Number.parseFloat(match[1] ?? "");
    const rh = Number.parseFloat(match[2] ?? "");
    if (Number.isFinite(rw) && Number.isFinite(rh) && rw > 0 && rh > 0) {
      const baseWidth = kind === "desktop" ? 1280 : 720;
      const computedHeight = Math.max(120, Math.min(1600, Math.round((baseWidth * rh) / rw)));
      return { width: baseWidth, height: computedHeight };
    }
  }

  return kind === "desktop" ? { width: 1280, height: 720 } : { width: 720, height: 900 };
}

async function encodeSharpPipeline(
  pipeline: Sharp,
  format: "webp" | "avif" | "jpeg" | "png",
  quality: number
): Promise<{ data: Buffer; width: number; height: number; format: string }> {
  let formatted: Sharp;
  if (format === "webp") {
    formatted = pipeline.webp({ quality, effort: 1 });
  } else if (format === "avif") {
    formatted = pipeline.avif({
      quality: clamp(Math.round(quality), 30, 90),
      effort: 0,
      chromaSubsampling: "4:2:0",
    });
  } else if (format === "jpeg") {
    formatted = pipeline.jpeg({ quality });
  } else {
    formatted = pipeline.png({ compressionLevel: 3 });
  }
  const { data, info } = await formatted.toBuffer({ resolveWithObject: true });
  return {
    data,
    width: info.width,
    height: info.height,
    format,
  };
}

function writeDerivedFileSafely(targetPath: string, inputPath: string, data: Buffer): void {
  const absTarget = resolve(targetPath);
  const absInput = resolve(inputPath);
  if (absTarget === absInput) {
    throw new Error(`禁止覆盖原始素材文件：${absInput}`);
  }
  mkdirSync(dirname(absTarget), { recursive: true });
  writeFileSync(absTarget, data);
}

/**
 * 本地保真图片处理器（sharp）：
 * - 自动按 EXIF 方向校正并剥离 EXIF / GPS 等元数据；
 * - 按主体边界框为桌面（16:9）、移动（4:5）与缩略图（1:1）生成不裁切主体的响应式变体；
 * - 当主体无法满足目标比例且损失 >15% 时自动降级为无裁切 `fit: "inside"` 并标记 `layoutFallback`；
 * - 绝不修改原始图片文件，仅写入 `outputDir` 并记录完整 `MediaDerivation` 溯源。
 */
export async function processImageLocally(
  options: ProcessImageLocallyOptions
): Promise<ProcessImageLocallyResult> {
  const absInput = resolve(options.inputPath);
  if (!existsSync(absInput)) {
    throw new Error(`原始图片不存在：${absInput}`);
  }

  const sourceBuffer = readFileSync(absInput);
  const sourceHash = sha256Buffer(sourceBuffer);
  const rawStem = basename(absInput, extname(absInput));
  const safeStem = sanitizeFileSegment(options.sourceAssetId ?? rawStem);
  const sourceAssetId = options.sourceAssetId?.trim() || safeStem;
  const outputDir = resolve(options.outputDir);
  mkdirSync(outputDir, { recursive: true });

  const publicUrlPrefix = normalizeUrlPrefix(options.publicUrlPrefix);
  const primaryFormat = options.format ?? "webp";
  const emitAvif = options.emitAvif ?? primaryFormat === "webp";
  const emitFallbackFormat = options.emitFallbackFormat ?? primaryFormat === "webp";
  const quality = clamp(Math.round(options.quality ?? 82), 40, 100);
  const avifQuality = clamp(Math.round(options.avifQuality ?? Math.max(45, quality - 20)), 30, 90);
  const processorVersion = options.processorVersion ?? DEFAULT_MEDIA_PROCESSOR_VERSION;

  const targets: Record<"desktop" | "mobile" | "thumbnail", MediaTargetSize> = {
    desktop: options.desktopTarget ?? { width: 1280, height: 720 },
    mobile: options.mobileTarget ?? { width: 720, height: 900 },
    thumbnail: options.thumbnailTarget ?? { width: 400, height: 400 },
  };
  const bboxSig = options.subjectBBox
    ? `${options.subjectBBox.x.toFixed(4)},${options.subjectBBox.y.toFixed(4)},${options.subjectBBox.width.toFixed(4)},${options.subjectBBox.height.toFixed(4)}`
    : options.focalPoint?.trim() || "center";
  const specDigest = sha256Buffer(
    Buffer.from(
      [
        sourceHash,
        `${targets.desktop.width}x${targets.desktop.height}`,
        `${targets.mobile.width}x${targets.mobile.height}`,
        `${targets.thumbnail.width}x${targets.thumbnail.height}`,
        bboxSig,
        options.isTextOverlayHero ? "overlay" : "plain",
        primaryFormat,
        emitAvif ? `avif:${avifQuality}` : "noavif",
        emitFallbackFormat ? "fb" : "nofb",
        String(quality),
        processorVersion,
      ].join("|"),
      "utf8"
    )
  ).slice(0, 12);
  const memCacheKey = `${outputDir}|${publicUrlPrefix}|${safeStem}|${specDigest}`;
  const cachedResult = localProcessResultCache.get(memCacheKey);
  if (
    cachedResult &&
    existsSync(cachedResult.artifacts.desktop.outputPath) &&
    existsSync(cachedResult.artifacts.mobile.outputPath) &&
    existsSync(cachedResult.artifacts.thumbnail.outputPath) &&
    (!emitAvif ||
      (cachedResult.artifacts.desktop.avifPath &&
        existsSync(cachedResult.artifacts.desktop.avifPath) &&
        cachedResult.artifacts.mobile.avifPath &&
        existsSync(cachedResult.artifacts.mobile.avifPath) &&
        cachedResult.artifacts.thumbnail.avifPath &&
        existsSync(cachedResult.artifacts.thumbnail.avifPath)))
  ) {
    return cachedResult;
  }

  // 在内存中完成 EXIF 自动旋转与元数据剥离，提取真实旋转后的无损原始像素供多尺寸复用。
  const oriented = await sharp(sourceBuffer, { failOn: "none" })
    .rotate()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const srcWidth = oriented.info.width;
  const srcHeight = oriented.info.height;
  const channels = oriented.info.channels;
  const hasAlpha = channels === 4;
  const fallbackFormat: "jpeg" | "png" = hasAlpha ? "png" : "jpeg";

  const buildVariant = async (
    kind: "desktop" | "mobile" | "thumbnail"
  ): Promise<ProcessedVariantArtifact> => {
    const target = targets[kind];
    const plan = computeSubjectSafeCrop({
      srcWidth,
      srcHeight,
      targetWidth: target.width,
      targetHeight: target.height,
      subjectBBox: options.subjectBBox,
      focalPoint: options.focalPoint,
    });

    const basePipeline = (): Sharp => {
      const instance = sharp(oriented.data, {
        raw: { width: srcWidth, height: srcHeight, channels },
      });
      if (plan.mode === "crop" && plan.region) {
        const outW = Math.min(plan.region.width, target.width);
        const outH = Math.max(1, Math.round((outW * target.height) / target.width));
        return instance.extract(plan.region).resize(outW, outH, { fit: "fill" });
      }
      return instance.resize({
        width: target.width,
        height: target.height,
        fit: "inside",
        withoutEnlargement: true,
      });
    };

    const primaryExt = primaryFormat === "jpeg" ? "jpg" : primaryFormat;
    const primaryFileName = `${safeStem}-${specDigest}-${kind}.${primaryExt}`;
    const primaryFilePath = join(outputDir, primaryFileName);

    const shouldEmitAvif = emitAvif && primaryFormat !== "avif";
    const avifFileName = `${safeStem}-${specDigest}-${kind}.avif`;
    const avifFilePath = join(outputDir, avifFileName);

    const shouldEmitFallback = emitFallbackFormat && fallbackFormat !== primaryFormat;
    const fbExt = fallbackFormat === "jpeg" ? "jpg" : "png";
    const fbFileName = `${safeStem}-${specDigest}-${kind}.${fbExt}`;
    const fbFilePath = join(outputDir, fbFileName);

    const needsPrimaryEncode = !existsSync(primaryFilePath);
    const needsAvifEncode = shouldEmitAvif && !existsSync(avifFilePath);
    const needsFallbackEncode = shouldEmitFallback && !existsSync(fbFilePath);

    // 单次裁切缩放提取原始像素后并行编码 WebP / AVIF / 兼容格式，避免同尺寸重复 resize。
    const resizedRaw =
      needsPrimaryEncode || needsAvifEncode || needsFallbackEncode
        ? await basePipeline().raw().toBuffer({ resolveWithObject: true })
        : null;
    const fromResized = (): Sharp => {
      if (!resizedRaw) return basePipeline();
      return sharp(resizedRaw.data, {
        raw: {
          width: resizedRaw.info.width,
          height: resizedRaw.info.height,
          channels: resizedRaw.info.channels,
        },
      });
    };

    const resolvePrimary = async (): Promise<MediaBindingVariant> => {
      if (!needsPrimaryEncode) {
        const existingData = readFileSync(primaryFilePath);
        const existingMeta = await sharp(existingData, { failOn: "none" }).metadata();
        return {
          src: `${publicUrlPrefix}/${primaryFileName}`,
          width: existingMeta.width ?? target.width,
          height: existingMeta.height ?? target.height,
          format: primaryFormat,
          hash: sha256Buffer(existingData),
        };
      }
      const primaryEncoded = await encodeSharpPipeline(fromResized(), primaryFormat, quality);
      writeDerivedFileSafely(primaryFilePath, absInput, primaryEncoded.data);
      return {
        src: `${publicUrlPrefix}/${primaryFileName}`,
        width: primaryEncoded.width,
        height: primaryEncoded.height,
        format: primaryEncoded.format,
        hash: sha256Buffer(primaryEncoded.data),
      };
    };

    const resolveAvif = async (): Promise<MediaBindingVariant | undefined> => {
      if (!shouldEmitAvif) return undefined;
      if (!needsAvifEncode) {
        const existingAvifData = readFileSync(avifFilePath);
        const existingAvifMeta = await sharp(existingAvifData, { failOn: "none" }).metadata();
        return {
          src: `${publicUrlPrefix}/${avifFileName}`,
          width: existingAvifMeta.width ?? target.width,
          height: existingAvifMeta.height ?? target.height,
          format: "avif",
          hash: sha256Buffer(existingAvifData),
        };
      }
      const encodedAvif = await encodeSharpPipeline(fromResized(), "avif", avifQuality);
      writeDerivedFileSafely(avifFilePath, absInput, encodedAvif.data);
      return {
        src: `${publicUrlPrefix}/${avifFileName}`,
        width: encodedAvif.width,
        height: encodedAvif.height,
        format: "avif",
        hash: sha256Buffer(encodedAvif.data),
      };
    };

    const resolveFallback = async (): Promise<MediaBindingVariant | undefined> => {
      if (!shouldEmitFallback) return undefined;
      if (!needsFallbackEncode) {
        const existingFbData = readFileSync(fbFilePath);
        const existingFbMeta = await sharp(existingFbData, { failOn: "none" }).metadata();
        return {
          src: `${publicUrlPrefix}/${fbFileName}`,
          width: existingFbMeta.width ?? target.width,
          height: existingFbMeta.height ?? target.height,
          format: fallbackFormat,
          hash: sha256Buffer(existingFbData),
        };
      }
      const encodedFallback = await encodeSharpPipeline(fromResized(), fallbackFormat, quality);
      writeDerivedFileSafely(fbFilePath, absInput, encodedFallback.data);
      return {
        src: `${publicUrlPrefix}/${fbFileName}`,
        width: encodedFallback.width,
        height: encodedFallback.height,
        format: encodedFallback.format,
        hash: sha256Buffer(encodedFallback.data),
      };
    };

    const [primaryVariant, avifVariant, fallbackVariant] = await Promise.all([
      resolvePrimary(),
      resolveAvif(),
      resolveFallback(),
    ]);
    const avifPath = avifVariant ? avifFilePath : undefined;
    const fallbackPath = fallbackVariant ? fbFilePath : undefined;

    const variantSteps = [
      "exif-orient",
      "strip-exif",
      plan.mode === "crop" ? `subject-crop:${kind}` : `fit-inside:${kind}`,
      `encode:${primaryFormat}`,
      ...(avifVariant ? ["encode:avif"] : []),
    ];

    return {
      variant: primaryVariant,
      outputPath: primaryFilePath,
      mode: plan.mode,
      lossRatio: plan.lossRatio,
      ...(avifVariant ? { avifVariant, avifPath } : {}),
      ...(fallbackVariant ? { fallbackVariant, fallbackPath } : {}),
      derivation: {
        sourceAssetId,
        sourceHash,
        steps: variantSteps,
        outputHash: primaryVariant.hash,
        version: processorVersion,
      },
    };
  };

  const [desktopArtifact, mobileArtifact, thumbnailArtifact] = await Promise.all([
    buildVariant("desktop"),
    buildVariant("mobile"),
    buildVariant("thumbnail"),
  ]);

  const anyFitFallback =
    desktopArtifact.mode === "fit" || mobileArtifact.mode === "fit";
  const layoutFallback: MediaBindingLayoutFallback | undefined = anyFitFallback
    ? options.isTextOverlayHero
      ? "stack"
      : "fit"
    : undefined;

  const steps = Array.from(
    new Set([
      "exif-orient",
      "strip-exif",
      ...desktopArtifact.derivation.steps,
      ...mobileArtifact.derivation.steps,
      ...thumbnailArtifact.derivation.steps,
      ...(layoutFallback ? [`layout-fallback:${layoutFallback}`] : []),
    ])
  );

  const combinedOutputHash = sha256Buffer(
    Buffer.from(
      `${desktopArtifact.variant.hash}:${mobileArtifact.variant.hash}:${thumbnailArtifact.variant.hash}`,
      "utf8"
    )
  );

  const result: ProcessImageLocallyResult = {
    sourceAssetId,
    sourceHash,
    originalWidth: srcWidth,
    originalHeight: srcHeight,
    hasAlpha,
    autoRotated: true,
    exifStripped: true,
    provenance: "derived-faithful",
    desktop: desktopArtifact.variant,
    mobile: mobileArtifact.variant,
    thumbnail: thumbnailArtifact.variant,
    artifacts: {
      desktop: desktopArtifact,
      mobile: mobileArtifact,
      thumbnail: thumbnailArtifact,
    },
    ...(layoutFallback ? { layoutFallback } : {}),
    steps,
    derivation: {
      sourceAssetId,
      sourceHash,
      steps,
      outputHash: combinedOutputHash,
      version: processorVersion,
    },
  };

  if (localProcessResultCache.size >= MAX_LOCAL_PROCESS_CACHE_ENTRIES) {
    const oldestKey = localProcessResultCache.keys().next().value;
    if (oldestKey) localProcessResultCache.delete(oldestKey);
  }
  localProcessResultCache.set(memCacheKey, result);

  return result;
}

/** 安全解析素材在当前租户媒体目录内的本地路径，防止路径穿越越权读取。 */
function resolveLocalAssetPath(
  assetPath: string,
  searchRoots: string[]
): string | null {
  const trimmed = assetPath.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return null;
  const rel = trimmed.replace(/^\/+/, "").replace(/^media\//i, "");
  if (!rel || rel.includes("..")) return null;

  for (const root of searchRoots) {
    const absRoot = resolve(root);
    const candidate = resolve(absRoot, rel);
    if (
      (candidate === absRoot || candidate.startsWith(absRoot + sep)) &&
      existsSync(candidate)
    ) {
      return candidate;
    }
    const baseCandidate = resolve(absRoot, basename(rel));
    if (
      (baseCandidate === absRoot || baseCandidate.startsWith(absRoot + sep)) &&
      existsSync(baseCandidate)
    ) {
      return baseCandidate;
    }
  }
  return null;
}

function mapEvidenceToUsage(evidence: MediaSlotEvidence): MediaUsage {
  switch (evidence) {
    case "verified-product":
      return "product-evidence";
    case "verified-company":
      return "company-evidence";
    case "verified-case":
      return "case-evidence";
    case "illustration":
      return "illustration";
    case "decoration":
    case "none":
    default:
      return "decoration";
  }
}

function isRealEvidenceProvenance(provenance: MediaProvenance): boolean {
  return (
    provenance === "original" ||
    provenance === "legacy-verified" ||
    provenance === "derived-faithful"
  );
}

/**
 * 执行媒体用图计划（`media-plan.json`）中的本地图片派生与绑定，产出强校验 `MediaBindings`（`media-bindings.json`）。
 * 同一源图与画幅规格在多语种间自动复用派生结果，避免重复处理；不覆盖原图且绝不提升生成/未知图的来源等级。
 */
export async function materializeMediaBindings(
  options: MaterializeMediaBindingsOptions
): Promise<MediaBindings> {
  const { mediaPlan, mediaInventory } = options;
  const publicUrlPrefix = normalizeUrlPrefix(options.publicUrlPrefix);
  const outputDir = resolve(options.outputDir);
  mkdirSync(outputDir, { recursive: true });

  const searchRoots = [
    resolve(options.mediaRootDir),
    ...(options.fallbackMediaDirs ?? []).map((dir) => resolve(dir)),
  ];

  const inventoryById = new Map<string, MediaInventoryItem>();
  for (const item of mediaInventory.items) {
    inventoryById.set(item.assetId, item);
  }

  const derivationCache = new Map<string, ProcessImageLocallyResult | null>();
  const bindings: MediaBindingEntry[] = [];
  let totalCostUsd = 0;

  for (const slot of mediaPlan.slots) {
    const slotKey = buildMediaSlotKey({
      route: slot.route,
      blockId: slot.blockId,
      itemKey: slot.itemKey,
      slot: slot.slot,
    });
    const sourceItem = slot.sourceAssetId
      ? inventoryById.get(slot.sourceAssetId)
      : undefined;
    const altByLocale = sourceItem?.localizedAlt ?? {};
    const usage: MediaUsage =
      sourceItem?.usage ?? mapEvidenceToUsage(slot.evidence);

    if (
      slot.action === "generate-illustration" &&
      options.externalSlotHandler
    ) {
      const handled = await options.externalSlotHandler({
        slot,
        sourceItem,
        mediaRootDir: options.mediaRootDir,
        outputDir,
        publicUrlPrefix,
      });
      if (handled) {
        totalCostUsd += handled.costUsd;
        bindings.push(handled);
        continue;
      }
    }

    if (slot.action === "derive" || slot.action === "reuse" || slot.action === "adjust-layout") {
      const localPath = sourceItem
        ? resolveLocalAssetPath(sourceItem.path, searchRoots)
        : null;
      const ext = localPath ? extname(localPath).toLowerCase() : "";
      const isRaster = Boolean(localPath && RASTER_EXTS.has(ext));
      const isTextOverlayHero =
        slot.desktop.textSafeArea !== "none" &&
        slot.desktop.textSafeArea !== "outside";

      let decodeFailed = false;
      if (sourceItem && localPath && isRaster) {
        const desktopTarget = resolveTargetDimensions(slot.desktop.ratio, "desktop");
        const mobileTarget = resolveTargetDimensions(slot.mobile.ratio, "mobile");
        const thumbnailTarget = resolveTargetDimensions("1:1", "thumbnail");
        const bboxKey = sourceItem.subjectBBox
          ? `${sourceItem.subjectBBox.x.toFixed(3)},${sourceItem.subjectBBox.y.toFixed(3)},${sourceItem.subjectBBox.width.toFixed(3)},${sourceItem.subjectBBox.height.toFixed(3)}`
          : sourceItem.focalPoint ?? "center";
        const cacheKey = [
          sourceItem.sha256,
          `${desktopTarget.width}x${desktopTarget.height}`,
          `${mobileTarget.width}x${mobileTarget.height}`,
          bboxKey,
          isTextOverlayHero ? "overlay" : "plain",
        ].join("|");

        let processed = derivationCache.get(cacheKey);
        if (processed === undefined) {
          try {
            processed = await processImageLocally({
              inputPath: localPath,
              outputDir,
              publicUrlPrefix,
              sourceAssetId: sourceItem.assetId,
              subjectBBox: sourceItem.subjectBBox,
              focalPoint: sourceItem.focalPoint,
              desktopTarget,
              mobileTarget,
              thumbnailTarget,
              isTextOverlayHero,
            });
          } catch {
            // 损坏或桩图片（例如仅含文件头的合成测试图）降级回退原引用，避免阻断整批构建。
            processed = null;
          }
          derivationCache.set(cacheKey, processed);
        }

        if (processed) {
          // 仅允许已核验原图派生标记为 derived-faithful，严禁把 generated/composite/unknown 升级为实拍。
          const effectiveProvenance: MediaProvenance = isRealEvidenceProvenance(
            sourceItem.provenance
          )
            ? "derived-faithful"
            : sourceItem.provenance;
          const isIllustration =
            effectiveProvenance === "generated" ||
            usage === "illustration" ||
            usage === "decoration";
          const layoutFallback: MediaBindingLayoutFallback | undefined =
            slot.action === "adjust-layout"
              ? slot.fallback === "split-layout"
                ? "stack"
                : "fit"
              : processed.layoutFallback;

          bindings.push({
            slotKey,
            page: slot.page,
            route: slot.route,
            blockId: slot.blockId,
            ...(slot.itemKey ? { itemKey: slot.itemKey } : {}),
            slot: slot.slot,
            action: slot.action,
            sourceAssetId: sourceItem.assetId,
            sourceHash: processed.sourceHash,
            provenance: effectiveProvenance,
            usage,
            isIllustration,
            altByLocale,
            desktop: processed.desktop,
            mobile: processed.mobile,
            thumbnail: processed.thumbnail,
            ...(layoutFallback ? { layoutFallback } : {}),
            steps: processed.steps,
            costUsd: 0,
          });
          continue;
        }
        decodeFailed = true;
      }

      const fallbackLayout: MediaBindingLayoutFallback | undefined =
        slot.action === "adjust-layout"
          ? slot.fallback === "split-layout"
            ? "stack"
            : "fit"
          : undefined;
      const fallbackProvenance: MediaProvenance = sourceItem?.provenance ?? "unknown";
      const isIllustration =
        fallbackProvenance === "generated" ||
        usage === "illustration" ||
        usage === "decoration";
      const fallbackVariant: MediaBindingVariant | undefined =
        sourceItem && sourceItem.width > 0 && sourceItem.height > 0
          ? {
              src: sourceItem.path,
              width: sourceItem.width,
              height: sourceItem.height,
              format: extname(sourceItem.path).replace(/^\./, "").toLowerCase() || "image",
              hash: sourceItem.sha256,
            }
          : undefined;

      const fallbackReason = decodeFailed
        ? "local-image-decode-failed"
        : !localPath
          ? "source-file-unavailable-locally"
          : undefined;
      bindings.push({
        slotKey,
        page: slot.page,
        route: slot.route,
        blockId: slot.blockId,
        ...(slot.itemKey ? { itemKey: slot.itemKey } : {}),
        slot: slot.slot,
        action: slot.action,
        ...(sourceItem ? { sourceAssetId: sourceItem.assetId, sourceHash: sourceItem.sha256 } : {}),
        provenance: fallbackProvenance,
        usage,
        isIllustration,
        altByLocale,
        ...(fallbackVariant ? { desktop: fallbackVariant } : {}),
        ...(fallbackLayout ? { layoutFallback: fallbackLayout } : {}),
        steps: decodeFailed
          ? ["local-image-decode-failed", "reuse-source-reference"]
          : [sourceItem ? "reuse-source-reference" : "unbound-missing-source"],
        costUsd: 0,
        ...(fallbackReason ? { fallbackReason } : {}),
      });
      continue;
    }

    if (slot.action === "generate-illustration") {
      bindings.push({
        slotKey,
        page: slot.page,
        route: slot.route,
        blockId: slot.blockId,
        ...(slot.itemKey ? { itemKey: slot.itemKey } : {}),
        slot: slot.slot,
        action: slot.action,
        ...(sourceItem ? { sourceAssetId: sourceItem.assetId, sourceHash: sourceItem.sha256 } : {}),
        provenance: "generated",
        usage: slot.evidence === "decoration" ? "decoration" : "illustration",
        isIllustration: true,
        altByLocale,
        steps: ["deferred-local-only"],
        costUsd: 0,
        fallbackReason: "external-image-service-not-configured",
      });
      continue;
    }

    bindings.push({
      slotKey,
      page: slot.page,
      route: slot.route,
      blockId: slot.blockId,
      ...(slot.itemKey ? { itemKey: slot.itemKey } : {}),
      slot: slot.slot,
      action: slot.action,
      ...(sourceItem ? { sourceAssetId: sourceItem.assetId, sourceHash: sourceItem.sha256 } : {}),
      provenance: sourceItem?.provenance ?? "unknown",
      usage,
      isIllustration: false,
      altByLocale,
      steps: [slot.action],
      costUsd: 0,
      fallbackReason: slot.reason,
    });
  }

  const parsed = MediaBindingsSchema.parse({
    schema_version: 1,
    tenant_id: mediaPlan.tenant_id,
    ...(options.buildRunId ? { build_run_id: options.buildRunId } : {}),
    generated_at: new Date().toISOString(),
    total_cost_usd: Number(totalCostUsd.toFixed(6)),
    bindings,
  });

  if (options.bindingsOutputFile) {
    const absOut = resolve(options.bindingsOutputFile);
    mkdirSync(dirname(absOut), { recursive: true });
    writeFileSync(absOut, JSON.stringify(parsed, null, 2), "utf-8");
  }

  return parsed;
}
