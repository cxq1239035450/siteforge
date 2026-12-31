/**
 * @file 路线 B 美工图片二次优化引擎（Agent 2）
 * @description 在源码锻造与页面渲染前对企业实拍素材执行文档/画册整页拦截、Hero 实景提拔、
 * 产品图防裁切 `displayFit` 契约判定（`contain` vs `cover`）及基于 `sharp`（并发上限 2）的
 * WebP / AVIF 工作室留白派生优化，严禁修改 `rawMediaDir` 中的任何原始素材文件。
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import sharp from "sharp";
import {
  isVerifiedRealPhoto,
  resolveMediaProvenance,
  type EnterpriseDossier,
  type MediaAsset,
  type MediaProfile,
  type MediaRole,
} from "@siteforge/contracts";
import { MEDIA_PROCESSOR_SHARP_CONCURRENCY } from "./media-processor";

if (typeof sharp.concurrency === "function") {
  try {
    sharp.concurrency(MEDIA_PROCESSOR_SHARP_CONCURRENCY);
  } catch {
    // 忽略受限运行时动态并发设置异常
  }
}

export type ForgeMediaSlot = "hero" | "factory" | "product" | "case" | "story";

/** 单张素材的装帧、焦点与现代格式派生指令，供 Coding Agent 提示词与审稿门禁共用。 */
export interface ForgeMediaAssetDirective {
  path: string;
  slot: ForgeMediaSlot;
  sku?: string;
  displayFit: "contain" | "cover";
  focalPoint: string;
  isDocumentLike: boolean;
  derivedWebpPath?: string;
  derivedAvifPath?: string;
  width: number;
  height: number;
}

/** 整站美工二次优化执行摘要与全部素材指令清单。 */
export interface ForgeMediaOptimizationResult {
  heroDemotedFromDocument: boolean;
  previousHeroPath?: string;
  selectedHeroPath?: string;
  directives: ForgeMediaAssetDirective[];
  derivedWebpCount: number;
  derivedAvifCount: number;
  containProductCount: number;
  summaryLines: string[];
}

/** 文档/画册整页截图判别输入参数。 */
export interface DocumentPageImageCheckParams {
  path: string;
  source?: string;
  width: number;
  height: number;
  whiteBorderRatio?: number;
  textDensityScore?: number;
}

/** 素材展示适应模式（`contain` / `cover`）判别输入参数。 */
export interface ForgeDisplayFitParams {
  slot: ForgeMediaSlot;
  path: string;
  width: number;
  height: number;
  mediaRole?: string;
  isCutoutLike?: boolean;
}

/** 美工图片二次优化主流程入参。 */
export interface OptimizeForgeMediaAssetsParams {
  dossier: EnterpriseDossier;
  rawMediaDir: string;
  outPublicMediaDir?: string;
  mediaProfile?: MediaProfile;
  generateDerived?: boolean;
}

interface LocalImageInspection {
  absPath: string;
  width: number;
  height: number;
  channels: number;
  hasAlpha: boolean;
  sha256: string;
  decodableBySharp: boolean;
  whiteBorderRatio?: number;
  transparentBorderRatio?: number;
  textDensityScore?: number;
  isCutoutLike?: boolean;
}

interface DerivedOutputPair {
  webpUrlPath: string;
  avifUrlPath: string;
  webpDiskPath: string;
  avifDiskPath: string;
}

const RASTER_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const SAFE_SEGMENT_RE = /[^a-zA-Z0-9._-]+/g;
const FACTORY_SCENE_HINT_RE =
  /(?:factory|workshop|line|smt|plant|facility|production|cleanroom|assembly|cnc|warehouse|atelier|mill|lab|工厂|车间|产线|厂区|实验室)/i;
const CUTOUT_HINT_RE =
  /(?:cutout|isolated|packshot|transparent|studio-white|white-bg|nobg|product-only)/i;
const EXPLICIT_DOCUMENT_NAME_RE =
  /(?:brochure[-_]?page|catalog[-_]?page|pdf[-_]?page|datasheet[-_]?page|spec[-_]?sheet|full[-_]?page|page[-_]?\d+|截图|目录页|画册整页|授权书|证书扫描)/i;
const PDF_BROCHURE_SOURCE_RE =
  /(?:brochure|catalog(?:ue)?|booklet|leaflet|flyer|manual|handbook|profile|datasheet|spec[-_]?sheet|deck|slide|ppt|presentation|pitch|画册|型录|样本|目录|手册|简介|彩页)/i;
const PDF_SLIDE_SOURCE_RE =
  /(?:slide|deck|ppt|presentation|pitch|keynote|演示|宣讲|胶片)/i;
const EXTRACTED_ASSET_NAME_RE = /^asset-\d+-[a-f0-9]{8}\.(?:jpe?g|png|webp)$/i;
const MAX_SUMMARY_CHARS = 1500;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sha256Buffer(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

function sanitizeFileSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(SAFE_SEGMENT_RE, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 64) || "asset";
}

/** 从 JPEG SOF 帧头解析像素宽高，作为最小占位测试缓冲的回退手段。 */
function inspectJpegHeader(buf: Buffer): { width: number; height: number; channels: number } | null {
  if (buf.length < 24 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (segLen < 8) return null;
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      const channels = buf[offset + 7] ?? 3;
      return width > 0 && height > 0 ? { width, height, channels } : null;
    }
    offset += segLen;
  }
  return null;
}

/** 从 PNG IHDR 块解析像素宽高与颜色通道。 */
function inspectPngHeader(buf: Buffer): { width: number; height: number; channels: number } | null {
  if (
    buf.length < 26 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  ) {
    return null;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colorType = buf[25];
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  return width > 0 && height > 0 ? { width, height, channels } : null;
}

/** 从 WebP VP8 / VP8L / VP8X 头部解析像素宽高。 */
function inspectWebpHeader(buf: Buffer): { width: number; height: number; channels: number } | null {
  if (
    buf.length < 30 ||
    buf.toString("ascii", 0, 4) !== "RIFF" ||
    buf.toString("ascii", 8, 12) !== "WEBP"
  ) {
    return null;
  }
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8 " && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height, channels: 3 } : null;
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height, channels: 4 };
  }
  if (chunk === "VP8X" && buf.length >= 30) {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return { width, height, channels: 4 };
  }
  return null;
}

/** 在采样 RGBA 像素缓冲上计算白边比例、透明边比例、抠图特征与文档正文/表格纹理密度。 */
function analyzeSampledRgbaBuffer(
  data: Uint8Array,
  width: number,
  height: number
): {
  whiteBorderRatio: number;
  transparentBorderRatio: number;
  textDensityScore: number;
  isCutoutLike: boolean;
} {
  if (width < 4 || height < 4 || data.length < width * height * 4) {
    return {
      whiteBorderRatio: 0,
      transparentBorderRatio: 0,
      textDensityScore: 0,
      isCutoutLike: false,
    };
  }

  const borderX = Math.max(2, Math.round(width * 0.06));
  const borderY = Math.max(2, Math.round(height * 0.06));

  let borderTotal = 0;
  let borderWhite = 0;
  let borderTransparent = 0;
  let borderCutout = 0;

  let interiorTotal = 0;
  let interiorWhite = 0;
  let interiorNonCutout = 0;

  const lumGrid = new Uint8Array(width * height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const off = idx * 4;
      const r = data[off];
      const g = data[off + 1];
      const b = data[off + 2];
      const a = data[off + 3];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const isTransparent = a < 200;
      const isNearWhite =
        !isTransparent && r >= 234 && g >= 234 && b >= 234 && maxC - minC <= 22;
      const lum = isTransparent ? 255 : (r * 77 + g * 150 + b * 29) >> 8;
      lumGrid[idx] = lum;

      const onBorder =
        x < borderX || x >= width - borderX || y < borderY || y >= height - borderY;
      if (onBorder) {
        borderTotal += 1;
        if (isTransparent) {
          borderTransparent += 1;
          borderCutout += 1;
        } else if (isNearWhite) {
          borderWhite += 1;
          borderCutout += 1;
        }
      } else {
        interiorTotal += 1;
        if (isNearWhite) interiorWhite += 1;
        if (!isTransparent && !isNearWhite) interiorNonCutout += 1;
      }
    }
  }

  const whiteBorderRatio = borderTotal > 0 ? borderWhite / borderTotal : 0;
  const transparentBorderRatio = borderTotal > 0 ? borderTransparent / borderTotal : 0;
  const cutoutBorderRatio = borderTotal > 0 ? borderCutout / borderTotal : 0;
  const interiorWhiteRatio = interiorTotal > 0 ? interiorWhite / interiorTotal : 0;
  const isCutoutLike =
    cutoutBorderRatio >= 0.72 &&
    interiorTotal > 0 &&
    interiorNonCutout / interiorTotal >= 0.04;

  // 统计页面内部纸面与文字/表格线的水平及垂直高对比跃迁密度，用于区分文档整页与纯白底产品抠图。
  const xStart = borderX;
  const xEnd = Math.max(xStart + 2, width - borderX);
  const yStart = borderY;
  const yEnd = Math.max(yStart + 2, height - borderY);
  const innerW = xEnd - xStart;
  const innerH = yEnd - yStart;

  let textLikeRows = 0;
  let totalInkTransitions = 0;
  const bandCount = 8;
  const bandInkHits = new Uint8Array(bandCount);

  for (let y = yStart; y < yEnd; y += 1) {
    let rowTransitions = 0;
    let rowBrightCount = 0;
    for (let x = xStart; x < xEnd; x += 1) {
      const cur = lumGrid[y * width + x];
      if (cur >= 210) rowBrightCount += 1;
      if (x > xStart) {
        const prev = lumGrid[y * width + x - 1];
        const diff = Math.abs(cur - prev);
        if (diff >= 52 && Math.max(cur, prev) >= 205 && Math.min(cur, prev) <= 170) {
          rowTransitions += 1;
          totalInkTransitions += 1;
        }
      }
    }
    if (rowTransitions >= 4 && rowBrightCount / innerW >= 0.2) {
      textLikeRows += 1;
      const band = Math.min(bandCount - 1, Math.floor(((y - yStart) * bandCount) / innerH));
      bandInkHits[band] = 1;
    }
  }

  let multiLineCols = 0;
  for (let x = xStart; x < xEnd; x += 1) {
    let colTransitions = 0;
    let colBrightCount = 0;
    for (let y = yStart; y < yEnd; y += 1) {
      const cur = lumGrid[y * width + x];
      if (cur >= 210) colBrightCount += 1;
      if (y > yStart) {
        const prev = lumGrid[(y - 1) * width + x];
        const diff = Math.abs(cur - prev);
        if (diff >= 52 && Math.max(cur, prev) >= 205 && Math.min(cur, prev) <= 170) {
          colTransitions += 1;
          totalInkTransitions += 1;
          const band = Math.min(bandCount - 1, Math.floor(((y - yStart) * bandCount) / innerH));
          bandInkHits[band] = 1;
        }
      }
    }
    // 单个产品实体在任意列最多穿过顶/底 2 次边界；多行排版文档/表格会穿过 >= 6 次黑白跳变
    if (colTransitions >= 6 && colBrightCount / innerH >= 0.25) {
      multiLineCols += 1;
    }
  }

  const textRowRatio = innerH > 0 ? textLikeRows / innerH : 0;
  const multiLineColRatio = innerW > 0 ? multiLineCols / innerW : 0;
  const bandSpread =
    bandInkHits.reduce((acc, flag) => acc + flag, 0) / bandCount;
  const transitionRate = clamp(totalInkTransitions / Math.max(1, innerW * innerH * 0.16), 0, 1);

  let rawScore =
    0.35 * Math.max(textRowRatio, multiLineColRatio) +
    0.25 * Math.min(1, (textRowRatio + multiLineColRatio) * 0.85) +
    0.25 * transitionRate +
    0.15 * bandSpread;

  // 若内部几乎没有白纸底色（如深色厂房/设备实景照片），按白纸占比大幅衰减文档分
  if (interiorWhiteRatio < 0.32) {
    rawScore *= interiorWhiteRatio / 0.32;
  }

  return {
    whiteBorderRatio: Number(whiteBorderRatio.toFixed(4)),
    transparentBorderRatio: Number(transparentBorderRatio.toFixed(4)),
    textDensityScore: Number(clamp(rawScore, 0, 1).toFixed(4)),
    isCutoutLike,
  };
}

/** 安全解析工作区 rawMediaDir 内的本地素材绝对路径，拒绝目录穿越与外部 URL。 */
function resolveSafeRawMediaPath(assetPath: string, rawMediaDir: string): string | null {
  const trimmed = assetPath.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) return null;
  const rel = trimmed.replace(/^\/+/, "").replace(/^media\//i, "");
  if (!rel || rel.includes("..") || /[\\:\0]/.test(rel)) return null;
  const absRoot = resolve(rawMediaDir);
  const direct = resolve(absRoot, rel);
  if (direct.startsWith(absRoot + sep) && existsSync(direct)) return direct;
  const byBase = resolve(absRoot, basename(rel));
  if (byBase.startsWith(absRoot + sep) && existsSync(byBase)) return byBase;
  return null;
}

/** 使用进程内 sharp（并发上限 2）读取图片真实尺寸与文档/抠图统计特征，无法解码时安全回退头部探测。 */
async function inspectLocalMediaFile(
  absPath: string,
  cache: Map<string, LocalImageInspection | null>
): Promise<LocalImageInspection | null> {
  const key = resolve(absPath);
  if (cache.has(key)) return cache.get(key) ?? null;
  if (!existsSync(key)) {
    cache.set(key, null);
    return null;
  }
  const ext = extname(key).toLowerCase();
  if (!RASTER_EXTS.has(ext)) {
    cache.set(key, null);
    return null;
  }

  let buf: Buffer;
  try {
    buf = readFileSync(key);
  } catch {
    cache.set(key, null);
    return null;
  }
  if (buf.length < 24) {
    cache.set(key, null);
    return null;
  }
  const sha256 = sha256Buffer(buf);

  try {
    const meta = await sharp(buf, { failOn: "none" }).metadata();
    const oriented = await sharp(buf, { failOn: "none" })
      .rotate()
      .resize(180, 180, { fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const rotatedDimensions =
      meta.orientation && meta.orientation >= 5 && meta.orientation <= 8
        ? { width: meta.height ?? oriented.info.width, height: meta.width ?? oriented.info.height }
        : { width: meta.width ?? oriented.info.width, height: meta.height ?? oriented.info.height };

    const metrics = analyzeSampledRgbaBuffer(
      oriented.data,
      oriented.info.width,
      oriented.info.height
    );
    const hasAlpha = Boolean(meta.hasAlpha) || metrics.transparentBorderRatio >= 0.05;
    const result: LocalImageInspection = {
      absPath: key,
      width: Math.max(1, rotatedDimensions.width),
      height: Math.max(1, rotatedDimensions.height),
      channels: hasAlpha ? 4 : meta.channels ?? 3,
      hasAlpha,
      sha256,
      decodableBySharp: true,
      whiteBorderRatio: metrics.whiteBorderRatio,
      transparentBorderRatio: metrics.transparentBorderRatio,
      textDensityScore: metrics.textDensityScore,
      isCutoutLike: metrics.isCutoutLike,
    };
    cache.set(key, result);
    return result;
  } catch {
    // 最小占位测试图或损坏缓冲安全降级为纯头部解析，不中断整批优化流程
    const header =
      ext === ".png"
        ? inspectPngHeader(buf)
        : ext === ".webp"
          ? inspectWebpHeader(buf)
          : inspectJpegHeader(buf);
    if (!header) {
      cache.set(key, null);
      return null;
    }
    const result: LocalImageInspection = {
      absPath: key,
      width: header.width,
      height: header.height,
      channels: header.channels,
      hasAlpha: header.channels === 4,
      sha256,
      decodableBySharp: false,
    };
    cache.set(key, result);
    return result;
  }
}

/** 判断纵横比是否吻合 A4 / US Letter 竖横画册整页、16:9 演示稿幻灯片或双页跨页比例。 */
function inspectBrochurePageAspect(width: number, height: number): {
  isPortraitPage: boolean;
  isLandscapePage: boolean;
  isExactLandscapePage: boolean;
  isSlide16x9: boolean;
  isTwoPageSpread: boolean;
} {
  if (width <= 0 || height <= 0) {
    return {
      isPortraitPage: false,
      isLandscapePage: false,
      isExactLandscapePage: false,
      isSlide16x9: false,
      isTwoPageSpread: false,
    };
  }
  const ratio = width / height;
  const isPortraitPage = ratio >= 0.62 && ratio <= 0.86;
  const a4LandscapeDiff = Math.abs(ratio - Math.SQRT2);
  const letterLandscapeDiff = Math.abs(ratio - 11 / 8.5);
  const isLandscapePage = a4LandscapeDiff <= 0.045 || letterLandscapeDiff <= 0.035;
  const isExactLandscapePage = a4LandscapeDiff <= 0.025 || letterLandscapeDiff <= 0.02;
  const isSlide16x9 = Math.abs(ratio - 16 / 9) <= 0.03;
  const isTwoPageSpread =
    Math.abs(ratio - 2 * Math.SQRT2) <= 0.14 || Math.abs(ratio - (2 * 11) / 8.5) <= 0.09;
  return {
    isPortraitPage,
    isLandscapePage,
    isExactLandscapePage,
    isSlide16x9,
    isTwoPageSpread,
  };
}

/**
 * 判别图片是否疑似 PDF 画册/产品型录/演示稿整页截图或白底文档扫描页（严禁提拔为首屏 Hero Banner）。
 * 综合来源锚点（`.pdf#p...`）、A4/Letter/16:9 幻灯片/双页跨页比例、白边留白占比及文档正文/表格纹理密度；
 * 即使 PDF 画册封面为深色或满幅彩色背景（`whiteBorder < 0.35`）也不短路放行，同时保护真实工厂实拍与白底产品抠图。
 */
export function isLikelyDocumentPageImage(params: DocumentPageImageCheckParams): boolean {
  const source = (params.source ?? "").trim();
  const pathLower = params.path.trim().toLowerCase();
  const fromPdf = /\.pdf(?:[#?]|$)/i.test(source) || /\.pdf\b/i.test(source);
  const explicitDocName = EXPLICIT_DOCUMENT_NAME_RE.test(
    `${pathLower} ${source.toLowerCase()}`
  );
  const isPdfBrochureSource = fromPdf && PDF_BROCHURE_SOURCE_RE.test(source);
  const isPdfSlideSource = fromPdf && PDF_SLIDE_SOURCE_RE.test(source);
  const pdfPageMatch = source.match(/#p(\d+)\b/i);
  const pdfPageNo = pdfPageMatch ? Number(pdfPageMatch[1]) : undefined;
  const hasExplicitFactoryPath =
    FACTORY_SCENE_HINT_RE.test(pathLower) &&
    !explicitDocName &&
    !PDF_BROCHURE_SOURCE_RE.test(pathLower);

  const aspect = inspectBrochurePageAspect(params.width, params.height);
  const isBrochureRatio =
    aspect.isPortraitPage || aspect.isLandscapePage || aspect.isTwoPageSpread;
  const isPdfPageRatio = isBrochureRatio || aspect.isSlide16x9;
  const isDarkPdfBrochureOrSlide =
    fromPdf &&
    !hasExplicitFactoryPath &&
    ((isPdfBrochureSource && isPdfPageRatio) ||
      (isPdfSlideSource && aspect.isSlide16x9) ||
      aspect.isTwoPageSpread ||
      (pdfPageNo === 1 && isPdfPageRatio && !FACTORY_SCENE_HINT_RE.test(source)));

  const whiteBorder = params.whiteBorderRatio;
  const textDensity = params.textDensityScore;

  // 若已有像素统计明确显示为满幅非白边实拍且无文档纹理，保护真实实拍图不被误判；
  // 但源自 PDF 画册/目录/演示稿且纵横比匹配整页/幻灯片/跨页时，严禁因深色封面而短路放行。
  if (
    whiteBorder !== undefined &&
    whiteBorder < 0.35 &&
    (textDensity === undefined || textDensity < 0.2) &&
    !explicitDocName &&
    !isDarkPdfBrochureOrSlide
  ) {
    return false;
  }

  // 1. 高白边占比（>= 0.78）的文档页面：需伴随正文/表格纹理、PDF 来源或整页版式比例，避免误杀白底产品抠图
  if (whiteBorder !== undefined && whiteBorder >= 0.78) {
    if (textDensity !== undefined && textDensity >= 0.16) return true;
    if (fromPdf && (isPdfPageRatio || textDensity === undefined || textDensity >= 0.1)) {
      return true;
    }
    if (explicitDocName) return true;
    if (isBrochureRatio && textDensity === undefined && params.width >= 500 && params.height >= 500) {
      return true;
    }
  }

  // 2. 源自 PDF 的 A4 / Letter / 16:9 演示稿 / 双页跨页整页版式截图（含深色或彩色满幅封面）
  if (fromPdf) {
    if (isDarkPdfBrochureOrSlide) {
      return true;
    }
    if (aspect.isPortraitPage) {
      if (
        whiteBorder === undefined ||
        whiteBorder >= 0.45 ||
        (textDensity !== undefined && textDensity >= 0.16)
      ) {
        return true;
      }
    }
    if (aspect.isLandscapePage) {
      if (whiteBorder !== undefined && whiteBorder >= 0.65) return true;
      if (textDensity !== undefined && textDensity >= 0.16) return true;
      if (whiteBorder === undefined && (explicitDocName || aspect.isExactLandscapePage)) {
        return true;
      }
    }
    if (aspect.isSlide16x9 && !hasExplicitFactoryPath) {
      if (whiteBorder !== undefined && whiteBorder >= 0.45) return true;
      if (textDensity !== undefined && textDensity >= 0.16) return true;
      if (whiteBorder === undefined && (explicitDocName || isPdfSlideSource || isPdfBrochureSource)) {
        return true;
      }
    }
  }

  // 3. 文件名显式标注整页截图/目录页且符合白边或文本/版式特征
  if (
    explicitDocName &&
    (isPdfPageRatio ||
      (whiteBorder !== undefined && whiteBorder >= 0.55) ||
      (textDensity !== undefined && textDensity >= 0.18))
  ) {
    return true;
  }

  return false;
}

/**
 * 为不同页面槽位的素材判定防裁切渲染契约（`contain` vs `cover`）：
 * - 产品槽位默认采用 `contain` 保护仪表表头、法兰、探杆与接插件完整展示；
 *   仅显式标记为 `mediaRole === "scene"` 且 `isCutoutLike === false` 且横向 1.1..2.0 的非 PNG 场景图允许 `cover`。
 * - 首屏 Hero 与工厂实景槽位使用 `cover`。
 */
export function classifyForgeDisplayFit(params: ForgeDisplayFitParams): "contain" | "cover" {
  if (params.slot === "hero" || params.slot === "factory") {
    return "cover";
  }

  const ratio = params.height > 0 ? params.width / params.height : 1;
  const isPng = /\.png(?:[?#]|$)/i.test(params.path);
  const hasCutoutHint = CUTOUT_HINT_RE.test(params.path);

  if (params.slot === "product") {
    const isExplicitLifestyleScene =
      params.mediaRole === "scene" &&
      params.isCutoutLike === false &&
      !isPng &&
      !hasCutoutHint &&
      ratio >= 1.1 &&
      ratio <= 2.0;
    return isExplicitLifestyleScene ? "cover" : "contain";
  }

  if (
    params.mediaRole === "cutout" ||
    params.mediaRole === "diagram" ||
    params.isCutoutLike === true
  ) {
    return "contain";
  }
  return "cover";
}

/** 计算给定槽位的安全 CSS `object-position` 焦点坐标。 */
function resolveSafeFocalPoint(
  asset: MediaAsset,
  slot: ForgeMediaSlot,
  width: number,
  height: number,
  industry?: string
): string {
  if (asset.focalPoint?.trim()) return asset.focalPoint.trim();
  const ratio = height > 0 ? width / height : 1.5;
  if (slot === "hero") return "50% 45%";
  if (slot === "product" && industry === "apparel" && ratio < 0.95) {
    return "50% 22%";
  }
  return "50% 50%";
}

/** 安全写出派生文件，严格禁止任何写入覆盖 `rawMediaDir` 原始素材。 */
function writeDerivedOutputSafely(targetPath: string, originalInputPath: string, data: Buffer): void {
  const absTarget = resolve(targetPath);
  const absInput = resolve(originalInputPath);
  if (absTarget === absInput) {
    throw new Error(`禁止覆盖原始素材文件：${absInput}`);
  }
  mkdirSync(dirname(absTarget), { recursive: true });
  writeFileSync(absTarget, data);
}

/** 基于进程内 sharp 生成工作室留白 WebP 与 AVIF 二次派生文件（只读原图，零覆盖原文件）。 */
async function generateDerivedWebpAndAvif(params: {
  inspection: LocalImageInspection;
  slot: ForgeMediaSlot;
  displayFit: "contain" | "cover";
  outPublicMediaDir: string;
  derivedCache: Map<string, DerivedOutputPair | null>;
}): Promise<DerivedOutputPair | null> {
  const { inspection, slot, displayFit, outPublicMediaDir, derivedCache } = params;
  if (!inspection.decodableBySharp) return null;

  const isStudioPaddedContain = slot === "product" && displayFit === "contain";
  const modeKey = isStudioPaddedContain
    ? inspection.isCutoutLike
      ? inspection.hasAlpha
        ? "stage-alpha"
        : "stage-white"
      : "stage-clean"
    : "scene";
  const cacheKey = `${inspection.sha256}|${modeKey}`;
  if (derivedCache.has(cacheKey)) {
    return derivedCache.get(cacheKey) ?? null;
  }

  const derivedDir = join(resolve(outPublicMediaDir), "derived");
  const rawStem = basename(inspection.absPath, extname(inspection.absPath));
  const safeStem = sanitizeFileSegment(rawStem);
  const hashPrefix = inspection.sha256.slice(0, 8);
  const baseName = `${safeStem}-${hashPrefix}-${modeKey}`;
  const webpFileName = `${baseName}.webp`;
  const avifFileName = `${baseName}.avif`;
  const webpDiskPath = join(derivedDir, webpFileName);
  const avifDiskPath = join(derivedDir, avifFileName);

  try {
    const sourceBuffer = readFileSync(inspection.absPath);
    const maxWidth = isStudioPaddedContain ? 1200 : 1600;
    const maxHeight = 1200;

    let resized = await sharp(sourceBuffer, { failOn: "none" })
      .rotate()
      .resize({
        width: maxWidth,
        height: maxHeight,
        fit: "inside",
        withoutEnlargement: true,
      })
      .raw()
      .toBuffer({ resolveWithObject: true });

    // 对白底或透明抠图产品应用轻微工作室安全留白，避免主体贴边造成视觉压迫
    if (isStudioPaddedContain && inspection.isCutoutLike) {
      const pad = clamp(Math.round(Math.min(resized.info.width, resized.info.height) * 0.04), 8, 32);
      const padBackground = inspection.hasAlpha
        ? { r: 0, g: 0, b: 0, alpha: 0 }
        : { r: 255, g: 255, b: 255, alpha: 1 };
      resized = await sharp(resized.data, {
        raw: {
          width: resized.info.width,
          height: resized.info.height,
          channels: resized.info.channels,
        },
      })
        .extend({
          top: pad,
          bottom: pad,
          left: pad,
          right: pad,
          background: padBackground,
        })
        .raw()
        .toBuffer({ resolveWithObject: true });
    }

    const fromResized = () =>
      sharp(resized.data, {
        raw: {
          width: resized.info.width,
          height: resized.info.height,
          channels: resized.info.channels,
        },
      });

    const webpQuality = isStudioPaddedContain ? 82 : 84;
    const avifQuality = isStudioPaddedContain ? 60 : 62;

    const [webpBuf, avifBuf] = await Promise.all([
      fromResized().webp({ quality: webpQuality, effort: 1 }).toBuffer(),
      fromResized()
        .avif({ quality: avifQuality, effort: 0, chromaSubsampling: "4:2:0" })
        .toBuffer(),
    ]);

    writeDerivedOutputSafely(webpDiskPath, inspection.absPath, webpBuf);
    writeDerivedOutputSafely(avifDiskPath, inspection.absPath, avifBuf);

    const pair: DerivedOutputPair = {
      webpUrlPath: `/media/derived/${webpFileName}`,
      avifUrlPath: `/media/derived/${avifFileName}`,
      webpDiskPath,
      avifDiskPath,
    };
    derivedCache.set(cacheKey, pair);
    return pair;
  } catch {
    derivedCache.set(cacheKey, null);
    return null;
  }
}

interface HeroReplacementCandidate {
  path: string;
  absPath: string;
  width: number;
  height: number;
  sha256: string;
  verifiedSource: string;
  provenance: "original" | "derived-faithful" | "legacy-verified";
  alt?: Record<string, string>;
  score: number;
}

/** 收集所有产品唯一主图标识，防止 Hero 降级提拔误抢占产品专属实拍主图。 */
async function collectProtectedProductPrimaryKeys(
  dossier: EnterpriseDossier,
  rawMediaDir: string,
  inspectionCache: Map<string, LocalImageInspection | null>
): Promise<{ paths: Set<string>; hashes: Set<string> }> {
  const paths = new Set<string>();
  const hashes = new Set<string>();
  for (const product of dossier.products) {
    const realAssets = product.mediaAssets.filter((m) => isVerifiedRealPhoto(m));
    const primary = realAssets.find((m) => m.isHero) ?? realAssets[0];
    if (!primary) continue;
    paths.add(primary.path.trim().toLowerCase());
    const local = resolveSafeRawMediaPath(primary.path, rawMediaDir);
    if (local) {
      const info = await inspectLocalMediaFile(local, inspectionCache);
      if (info) hashes.add(info.sha256);
    }
  }
  return { paths, hashes };
}

interface KnownAssetProvenance {
  sourceByPath: Map<string, string>;
  sourceByHash: Map<string, string>;
  pdfDocumentPaths: Set<string>;
  pdfDocumentHashes: Set<string>;
  dossierHasPdfMaterials: boolean;
}

/** 汇总全档案所有已登记素材的来源锚点与内容哈希，避免扫描 `rawMediaDir` 时丢失 `.pdf` 溯源。 */
async function collectKnownAssetProvenance(
  dossier: EnterpriseDossier,
  rawMediaDir: string,
  inspectionCache: Map<string, LocalImageInspection | null>
): Promise<KnownAssetProvenance> {
  const sourceByPath = new Map<string, string>();
  const sourceByHash = new Map<string, string>();
  const pdfDocumentPaths = new Set<string>();
  const pdfDocumentHashes = new Set<string>();
  let dossierHasPdfMaterials = (dossier.resources ?? []).some(
    (res) => /\.pdf(?:[#?]|$)/i.test(res.href) || /\.pdf\b/i.test(res.verifiedSource)
  );

  const isPdfRef = (ref?: string): boolean => Boolean(ref && /\.pdf\b/i.test(ref));
  const mergeSource = (map: Map<string, string>, key: string, src: string): void => {
    const existing = map.get(key);
    if (!existing || (isPdfRef(src) && !isPdfRef(existing))) {
      map.set(key, src);
    }
  };

  const allAssets: MediaAsset[] = [];
  if (dossier.heroMedia) allAssets.push(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) allAssets.push(m);
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) allAssets.push(m);
  }
  for (const cs of dossier.caseStudies ?? []) {
    if (cs.image) allAssets.push(cs.image);
  }
  for (const st of dossier.stories ?? []) {
    if (st.image) allAssets.push(st.image);
  }

  for (const asset of allAssets) {
    const normPath = asset.path.trim().toLowerCase();
    const src = asset.verifiedSource?.trim();
    if (src && isPdfRef(src)) dossierHasPdfMaterials = true;
    if (normPath && src) mergeSource(sourceByPath, normPath, src);

    const localPath = resolveSafeRawMediaPath(asset.path, rawMediaDir);
    const info = localPath ? await inspectLocalMediaFile(localPath, inspectionCache) : null;
    if (info && src) mergeSource(sourceByHash, info.sha256, src);

    if (src && isPdfRef(src)) {
      const width = info?.width ?? asset.width;
      const height = info?.height ?? asset.height;
      const isDoc = isLikelyDocumentPageImage({
        path: asset.path,
        source: src,
        width,
        height,
        whiteBorderRatio: info?.whiteBorderRatio,
        textDensityScore: info?.textDensityScore,
      });
      if (isDoc) {
        if (normPath) pdfDocumentPaths.add(normPath);
        if (info?.sha256) pdfDocumentHashes.add(info.sha256);
      }
    }
  }

  return {
    sourceByPath,
    sourceByHash,
    pdfDocumentPaths,
    pdfDocumentHashes,
    dossierHasPdfMaterials,
  };
}

/** 从 `dossier.factoryMedia` 与 `rawMediaDir` 挑选最佳非文档实景横幅图，严格保留 PDF 溯源防止文档扫描页回流。 */
async function findBestHeroReplacement(params: {
  dossier: EnterpriseDossier;
  rawMediaDir: string;
  demotedPath: string;
  demotedHash?: string;
  protectedProducts: { paths: Set<string>; hashes: Set<string> };
  inspectionCache: Map<string, LocalImageInspection | null>;
  knownProvenance?: KnownAssetProvenance;
}): Promise<HeroReplacementCandidate | null> {
  const { dossier, rawMediaDir, demotedPath, demotedHash, protectedProducts, inspectionCache } = params;
  const knownProvenance =
    params.knownProvenance ??
    (await collectKnownAssetProvenance(dossier, rawMediaDir, inspectionCache));
  const seenKeys = new Set<string>();
  const rejectedDocPaths = new Set<string>(knownProvenance.pdfDocumentPaths);
  const rejectedDocHashes = new Set<string>(knownProvenance.pdfDocumentHashes);
  rejectedDocPaths.add(demotedPath.trim().toLowerCase());
  if (demotedHash) rejectedDocHashes.add(demotedHash);
  const candidates: HeroReplacementCandidate[] = [];

  const isPdfRef = (ref?: string): boolean => Boolean(ref && /\.pdf\b/i.test(ref));

  const registerCandidate = async (input: {
    path: string;
    source?: string;
    provenance?: MediaAsset["provenance"];
    alt?: Record<string, string>;
    width?: number;
    height?: number;
    fromFactorySlot: boolean;
  }) => {
    const normPath = input.path.trim().toLowerCase();
    if (!normPath || rejectedDocPaths.has(normPath)) return;
    if (protectedProducts.paths.has(normPath)) return;

    const localPath = resolveSafeRawMediaPath(input.path, rawMediaDir);
    if (!localPath) return;
    const info = await inspectLocalMediaFile(localPath, inspectionCache);
    if (!info) return;

    if (rejectedDocHashes.has(info.sha256)) return;
    if (protectedProducts.hashes.has(info.sha256)) return;
    if (seenKeys.has(info.sha256) || seenKeys.has(normPath)) return;

    const width = info.width || input.width || 0;
    const height = info.height || input.height || 0;
    if (width < 320 || height < 200) return;
    const ratio = width / height;
    if (ratio < 1.05) return;

    const knownPathSource = knownProvenance.sourceByPath.get(normPath);
    const knownHashSource = knownProvenance.sourceByHash.get(info.sha256);
    const sourceCandidates = [input.source?.trim(), knownPathSource, knownHashSource].filter(
      (s): s is string => Boolean(s)
    );
    let effectiveSource =
      sourceCandidates.find((s) => isPdfRef(s)) ?? sourceCandidates[0] ?? basename(localPath);

    // 若素材未在 dossier 显式登记但命名符合 PDF 拆图规则且具备画册/跨页版式，按 PDF 派生溯源核查以防文档页漏网
    if (
      !isPdfRef(effectiveSource) &&
      !input.fromFactorySlot &&
      knownProvenance.dossierHasPdfMaterials &&
      EXTRACTED_ASSET_NAME_RE.test(basename(localPath))
    ) {
      const aspect = inspectBrochurePageAspect(width, height);
      const looksLikeExtractedBrochure =
        aspect.isPortraitPage ||
        aspect.isLandscapePage ||
        aspect.isTwoPageSpread ||
        (aspect.isSlide16x9 &&
          (info.whiteBorderRatio === undefined ||
            info.whiteBorderRatio >= 0.45 ||
            (info.textDensityScore ?? 0) >= 0.16));
      if (looksLikeExtractedBrochure) {
        effectiveSource = "material-brochure.pdf";
      }
    }

    const isDoc = isLikelyDocumentPageImage({
      path: input.path,
      source: effectiveSource,
      width,
      height,
      whiteBorderRatio: info.whiteBorderRatio,
      textDensityScore: info.textDensityScore,
    });
    if (isDoc) {
      rejectedDocPaths.add(normPath);
      rejectedDocHashes.add(info.sha256);
      return;
    }

    seenKeys.add(info.sha256);
    seenKeys.add(normPath);

    let score = 0;
    if (input.fromFactorySlot) score += 300;
    if (FACTORY_SCENE_HINT_RE.test(`${input.path} ${effectiveSource}`)) score += 450;
    if (info.isCutoutLike === false) score += 200;
    if (info.isCutoutLike === true) score -= 250;
    if (ratio >= 1.25 && ratio <= 2.2) score += 120;
    score += Math.min(200, Math.round((width * height) / 15_000));

    const safeProvenance: HeroReplacementCandidate["provenance"] =
      input.provenance === "derived-faithful" || input.provenance === "legacy-verified"
        ? input.provenance
        : "original";

    candidates.push({
      path: input.path,
      absPath: localPath,
      width,
      height,
      sha256: info.sha256,
      verifiedSource: effectiveSource || basename(localPath),
      provenance: safeProvenance,
      alt: input.alt,
      score,
    });
  };

  for (const media of dossier.factoryMedia ?? []) {
    if (!isVerifiedRealPhoto(media)) continue;
    const provenance = resolveMediaProvenance(media);
    await registerCandidate({
      path: media.path,
      source: media.verifiedSource,
      provenance,
      alt: media.alt,
      width: media.width,
      height: media.height,
      fromFactorySlot: true,
    });
  }

  if (rawMediaDir && existsSync(rawMediaDir)) {
    const entries = readdirSync(rawMediaDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith(".")) continue;
      const ext = extname(entry.name).toLowerCase();
      if (!RASTER_EXTS.has(ext)) continue;
      const fullPath = join(rawMediaDir, entry.name);
      try {
        if (statSync(fullPath).size < 24) continue;
      } catch {
        continue;
      }
      const mediaPath = `/media/${entry.name}`;
      const knownSource = knownProvenance.sourceByPath.get(mediaPath.toLowerCase());
      await registerCandidate({
        path: mediaPath,
        source: knownSource ?? entry.name,
        provenance: "original",
        fromFactorySlot: false,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] ?? null;
}

/** 构造紧凑分组的媒体装帧提示摘要（总长度受控在 ~1,500 字符以内，引导统一经 `getMediaRenderProps()` 消费 WebP/AVIF）。 */
function buildConciseMediaSummaryLines(params: {
  heroDemotedFromDocument: boolean;
  previousHeroPath?: string;
  selectedHeroPath?: string;
  directives: ForgeMediaAssetDirective[];
  containProductCount: number;
  derivedWebpCount: number;
  derivedAvifCount: number;
  mediaProfile?: MediaProfile;
}): string[] {
  const {
    heroDemotedFromDocument,
    previousHeroPath,
    selectedHeroPath,
    directives,
    containProductCount,
    derivedWebpCount,
    derivedAvifCount,
    mediaProfile,
  } = params;

  const lines: string[] = [];
  const heroDirective = directives.find((d) => d.slot === "hero");
  if (heroDemotedFromDocument && selectedHeroPath) {
    lines.push(
      `Hero 守卫已降级文档整页 ${previousHeroPath ?? "unknown"}，提拔真实横幅 ${selectedHeroPath}（displayFit: cover, object-position: 50% 45%）。`
    );
  } else if (selectedHeroPath) {
    lines.push(
      `Hero 主图：${selectedHeroPath}（${heroDirective?.width ?? 0}×${heroDirective?.height ?? 0}, displayFit: ${heroDirective?.displayFit ?? "cover"}, object-position: ${heroDirective?.focalPoint ?? "50% 45%"}）。`
    );
  }

  lines.push(
    `现代格式与渲染契约：所有实拍素材已持久化 displayFit、derivedWebpPath（${derivedWebpCount} 份）与 derivedAvifPath（${derivedAvifCount} 份），组件统一调用 src/lib/dossier.ts 的 getMediaRenderProps(asset, slot) 渲染 <picture>（AVIF + WebP + 原图回退）及精确 object-fit/object-position。`
  );

  const formatSkuGroup = (items: ForgeMediaAssetDirective[], maxListed: number): string => {
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const item of items) {
      const sku = item.sku?.trim() || basename(item.path);
      if (seen.has(sku)) continue;
      seen.add(sku);
      const ratio = item.height > 0 ? item.width / item.height : 1;
      const extremeTag = ratio < 0.65 || ratio > 1.85 ? `(${ratio.toFixed(2)})` : "";
      labels.push(`${sku}${extremeTag}`);
    }
    if (labels.length <= maxListed) return labels.join(", ");
    return `${labels.slice(0, maxListed).join(", ")} 等共 ${labels.length} 款`;
  };

  const productDirectives = directives.filter((d) => d.slot === "product");
  const containProducts = productDirectives.filter((d) => d.displayFit === "contain");
  const coverProducts = productDirectives.filter((d) => d.displayFit === "cover");

  if (containProducts.length > 0) {
    lines.push(
      `产品防裁切 displayFit: contain（${containProducts.length} 项，object-fit: contain + 留白 padding，严禁裁切表头/法兰/探杆）：${formatSkuGroup(containProducts, 12)}。`
    );
  }
  if (coverProducts.length > 0) {
    lines.push(
      `产品实景 displayFit: cover（${coverProducts.length} 项，object-fit: cover 满幅场景）：${formatSkuGroup(coverProducts, 8)}。`
    );
  }

  const profileNote = mediaProfile?.visualMetaphorMode
    ? ` · 视觉隐喻: ${mediaProfile.visualMetaphorMode}`
    : "";
  const accentNote = mediaProfile?.suggestedAccentHex
    ? ` · 物理主色参考: ${mediaProfile.suggestedAccentHex}`
    : "";
  const statsLine = `媒体二次优化统计：共审校 ${directives.length} 项素材，产品防裁切 contain 共 ${containProductCount} 项，派生 WebP ${derivedWebpCount} 份 / AVIF ${derivedAvifCount} 份${profileNote}${accentNote}。`;
  lines.push(statsLine);

  // 总长度硬上限保护，确保提示词始终精炼（<= 1,500 字符）
  if (lines.join("\n").length > MAX_SUMMARY_CHARS) {
    const trimmed: string[] = [];
    let used = 0;
    const reserve = statsLine.length + 1;
    for (let i = 0; i < lines.length - 1; i += 1) {
      const candidate = lines[i];
      const budget = MAX_SUMMARY_CHARS - reserve - used - (trimmed.length > 0 ? 1 : 0);
      if (budget <= 24) break;
      if (candidate.length <= budget) {
        trimmed.push(candidate);
        used += candidate.length + (trimmed.length > 1 ? 1 : 0);
      } else {
        trimmed.push(`${candidate.slice(0, budget - 1)}…`);
        break;
      }
    }
    trimmed.push(statsLine);
    return trimmed;
  }

  return lines;
}

/**
 * 执行路线 B 美工图片二次优化引擎（Agent 2）：
 * 1. 核查 `heroMedia` 是否误选了 PDF 画册/白底文档整页，命中时自动降级并从工厂实景或素材库提拔真实横幅照片；
 * 2. 遍历首屏、工厂、产品、案例与故事全部素材槽位，产出精确的 `displayFit`（产品防裁切 `contain`）与焦点契约并持久化回 `dossier`；
 * 3. 可选使用进程内 `sharp`（`concurrency(2)`）批量生成不覆盖原图的 WebP + AVIF 现代格式派生图并写回资产路径，输出紧凑指令摘要。
 */
export async function optimizeForgeMediaAssets(
  params: OptimizeForgeMediaAssetsParams
): Promise<ForgeMediaOptimizationResult> {
  const { dossier, rawMediaDir, outPublicMediaDir, mediaProfile } = params;
  const shouldGenerateDerived = params.generateDerived !== false && Boolean(outPublicMediaDir);
  const inspectionCache = new Map<string, LocalImageInspection | null>();
  const derivedCache = new Map<string, DerivedOutputPair | null>();

  let heroDemotedFromDocument = false;
  let previousHeroPath: string | undefined;
  let selectedHeroPath: string | undefined = dossier.heroMedia?.path;

  // 1. 首屏 Hero 文档整页拦截与实景提拔守卫
  if (dossier.heroMedia) {
    const heroLocal = resolveSafeRawMediaPath(dossier.heroMedia.path, rawMediaDir);
    const heroInfo = heroLocal ? await inspectLocalMediaFile(heroLocal, inspectionCache) : null;
    const heroWidth = heroInfo?.width ?? dossier.heroMedia.width;
    const heroHeight = heroInfo?.height ?? dossier.heroMedia.height;
    const heroIsDoc = isLikelyDocumentPageImage({
      path: dossier.heroMedia.path,
      source: dossier.heroMedia.verifiedSource,
      width: heroWidth,
      height: heroHeight,
      whiteBorderRatio: heroInfo?.whiteBorderRatio,
      textDensityScore: heroInfo?.textDensityScore,
    });

    if (heroIsDoc) {
      const [protectedProducts, knownProvenance] = await Promise.all([
        collectProtectedProductPrimaryKeys(dossier, rawMediaDir, inspectionCache),
        collectKnownAssetProvenance(dossier, rawMediaDir, inspectionCache),
      ]);
      const replacement = await findBestHeroReplacement({
        dossier,
        rawMediaDir,
        demotedPath: dossier.heroMedia.path,
        demotedHash: heroInfo?.sha256,
        protectedProducts,
        inspectionCache,
        knownProvenance,
      });

      if (replacement) {
        previousHeroPath = dossier.heroMedia.path;
        heroDemotedFromDocument = true;
        selectedHeroPath = replacement.path;
        const preservedAlt =
          replacement.alt && Object.keys(replacement.alt).length > 0
            ? { ...replacement.alt }
            : Object.keys(dossier.heroMedia.alt).length > 0
              ? { ...dossier.heroMedia.alt }
              : Object.fromEntries(
                  dossier.locales.map((loc) => [
                    loc,
                    dossier.brandName[loc] ??
                      dossier.brandName[dossier.defaultLocale] ??
                      dossier.tenantId,
                  ])
                );

        const {
          displayFit: _oldFit,
          derivedWebpPath: _oldWebp,
          derivedAvifPath: _oldAvif,
          ...restHero
        } = dossier.heroMedia;
        dossier.heroMedia = {
          ...restHero,
          path: replacement.path,
          alt: preservedAlt,
          width: replacement.width,
          height: replacement.height,
          isHero: true,
          mediaRole: "hero",
          focalPoint: "50% 45%",
          provenance: "original",
          usage: dossier.heroMedia.usage ?? "company-evidence",
          verifiedSource: replacement.verifiedSource,
        };
      }
    } else {
      if (heroInfo) {
        dossier.heroMedia.width = heroInfo.width;
        dossier.heroMedia.height = heroInfo.height;
      }
      if (!dossier.heroMedia.focalPoint) {
        dossier.heroMedia.focalPoint = "50% 45%";
      }
      if (!dossier.heroMedia.mediaRole) {
        dossier.heroMedia.mediaRole = "hero";
      }
      selectedHeroPath = dossier.heroMedia.path;
    }
  }

  // 2. 遍历全部槽位产出装帧指令与 WebP/AVIF 派生变体，并持久化回 dossier 媒体资产
  const directives: ForgeMediaAssetDirective[] = [];
  const derivedWebpFiles = new Set<string>();
  const derivedAvifFiles = new Set<string>();
  let containProductCount = 0;

  const processSlotAsset = async (
    asset: MediaAsset,
    slot: ForgeMediaSlot,
    sku?: string
  ): Promise<void> => {
    const localPath = resolveSafeRawMediaPath(asset.path, rawMediaDir);
    const info = localPath ? await inspectLocalMediaFile(localPath, inspectionCache) : null;
    const width = info?.width ?? asset.width;
    const height = info?.height ?? asset.height;

    if (info) {
      asset.width = info.width;
      asset.height = info.height;
    }

    const isDocumentLike = isLikelyDocumentPageImage({
      path: asset.path,
      source: asset.verifiedSource,
      width,
      height,
      whiteBorderRatio: info?.whiteBorderRatio,
      textDensityScore: info?.textDensityScore,
    });

    let effectiveRole: MediaRole | undefined = asset.mediaRole;
    if (!effectiveRole) {
      if (slot === "hero") effectiveRole = "hero";
      else if (slot === "product" && info?.isCutoutLike) effectiveRole = "cutout";
      else if (slot === "product" && CUTOUT_HINT_RE.test(asset.path)) effectiveRole = "cutout";
    }
    if (!asset.mediaRole && effectiveRole) {
      asset.mediaRole = effectiveRole;
    }

    const displayFit = classifyForgeDisplayFit({
      slot,
      path: asset.path,
      width,
      height,
      mediaRole: effectiveRole,
      isCutoutLike: info?.isCutoutLike,
    });
    const focalPoint = resolveSafeFocalPoint(asset, slot, width, height, dossier.industry);
    if (!asset.focalPoint) asset.focalPoint = focalPoint;
    asset.displayFit = displayFit;
    if (slot === "product" && displayFit === "contain") {
      containProductCount += 1;
    }

    let derivedWebpPath: string | undefined;
    let derivedAvifPath: string | undefined;
    if (shouldGenerateDerived && outPublicMediaDir) {
      if (info && !isDocumentLike) {
        const derived = await generateDerivedWebpAndAvif({
          inspection: info,
          slot,
          displayFit,
          outPublicMediaDir,
          derivedCache,
        });
        if (derived) {
          derivedWebpPath = derived.webpUrlPath;
          derivedAvifPath = derived.avifUrlPath;
          asset.derivedWebpPath = derivedWebpPath;
          asset.derivedAvifPath = derivedAvifPath;
          derivedWebpFiles.add(derived.webpDiskPath);
          derivedAvifFiles.add(derived.avifDiskPath);
        } else {
          delete asset.derivedWebpPath;
          delete asset.derivedAvifPath;
        }
      } else {
        delete asset.derivedWebpPath;
        delete asset.derivedAvifPath;
      }
    }

    directives.push({
      path: asset.path,
      slot,
      ...(sku ? { sku } : {}),
      displayFit,
      focalPoint,
      isDocumentLike,
      ...(derivedWebpPath ? { derivedWebpPath } : {}),
      ...(derivedAvifPath ? { derivedAvifPath } : {}),
      width,
      height,
    });
  };

  if (dossier.heroMedia) {
    await processSlotAsset(dossier.heroMedia, "hero");
  }
  for (const factoryAsset of dossier.factoryMedia ?? []) {
    await processSlotAsset(factoryAsset, "factory");
  }
  for (const product of dossier.products) {
    const skuLabel = product.sku?.trim() || product.slug;
    for (const productAsset of product.mediaAssets) {
      await processSlotAsset(productAsset, "product", skuLabel);
    }
  }
  for (const cs of dossier.caseStudies ?? []) {
    if (cs.image) await processSlotAsset(cs.image, "case");
  }
  for (const story of dossier.stories ?? []) {
    if (story.image) await processSlotAsset(story.image, "story");
  }

  // 3. 汇总 Coding Agent 提示词可直接消费的紧凑装帧契约摘要
  const summaryLines = buildConciseMediaSummaryLines({
    heroDemotedFromDocument,
    previousHeroPath,
    selectedHeroPath,
    directives,
    containProductCount,
    derivedWebpCount: derivedWebpFiles.size,
    derivedAvifCount: derivedAvifFiles.size,
    mediaProfile,
  });

  return {
    heroDemotedFromDocument,
    ...(previousHeroPath ? { previousHeroPath } : {}),
    ...(selectedHeroPath ? { selectedHeroPath } : {}),
    directives,
    derivedWebpCount: derivedWebpFiles.size,
    derivedAvifCount: derivedAvifFiles.size,
    containProductCount,
    summaryLines,
  };
}
