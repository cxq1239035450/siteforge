/**
 * @file WP-09 素材清单（AGT-03 Pass 1）与只读用图清单（AGT-03 Pass 2）
 * @description
 * - Pass 1 (`buildMediaInventory`): 只读扫描企业档案与工作区素材，计算 SHA-256、真实宽高、透明通道、清晰度启发式、
 *   画幅朝向、重复组、SKU/页码/权限、按租户缓存的视觉理解（`sha256:analysisVersion` 去重）及多语种 Alt 文本（生成/合成图强制标注“示意图”/“Illustration”）。
 * - Pass 2 (`walkCompiledImageSlots` + `buildReadOnlyMediaPlan`): 递归遍历试编译页面树中的所有图片槽位，
 *   在不修改原图、不调用付费服务的前提下，为 100% 的槽位输出明确决策（reuse / derive / generate-illustration / adjust-layout / request-reshoot / no-image）。
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { z } from "zod";
import * as agentAdapter from "@siteforge/adapters/src/agent";
import {
  MediaInventorySchema,
  MediaPlanSchema,
  MediaVisualAnalysisSchema,
  buildMediaSlotKey,
  resolveMediaProvenance,
  resolveMediaUsage,
  type CompiledBlock,
  type CompiledBlockLeaf,
  type CompiledPage,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type IndustryKind,
  type MediaAsset,
  type MediaInventory,
  type MediaInventoryItem,
  type MediaOrientation,
  type MediaPlan,
  type MediaPlanSlot,
  type MediaProvenance,
  type MediaRights,
  type MediaSlotAction,
  type MediaSlotEvidence,
  type MediaSlotFallback,
  type MediaSlotViewportSpec,
  type MediaSubjectBBox,
  type MediaUsage,
  type MediaVisualAnalysis,
  type MediaWhitespaceSide,
} from "@siteforge/contracts";
import { detectDossierIndustry } from "@siteforge/generator";
import { writeJson } from "./build-files";
import {
  deriveSubjectBBox,
  inspectJpegDimensions,
  inspectPngDimensions,
  inspectWebpDimensions,
  loadSharpInProcess,
} from "./material-media";

export const MEDIA_INVENTORY_ARTIFACT_FILE = "media-inventory.json";
export const MEDIA_PLAN_ARTIFACT_FILE = "media-plan.json";
export const MEDIA_BINDINGS_ARTIFACT_FILE = "media-bindings.json";
export const MEDIA_VISION_CACHE_FILE = "media-vision-cache.json";
export const DEFAULT_MEDIA_ANALYSIS_VERSION = "v1";

const MAX_VISION_IMAGE_BYTES = 4 * 1024 * 1024;
const SUPPORTED_LOCAL_MEDIA_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".svg"]);
const RESTRICTED_RIGHTS_HINT_RE =
  /(?:shutterstock|gettyimages|istockphoto|adobe-?stock|alamy|depositphotos|dreamstime|watermark|restricted)/i;

/** 视觉分析器单图只读输入载荷（不含客户联系人、询盘或整份企业档案）。 */
export interface MediaVisionAnalyzeInput {
  assetId: string;
  path: string;
  sha256: string;
  width: number;
  height: number;
  orientation: MediaOrientation;
  hasAlpha: boolean;
  provenance: MediaProvenance;
  usage: MediaUsage;
  sku?: string;
  filePath?: string;
  ext?: ".jpg" | ".png" | ".webp";
}

/** AGT-03 Pass 1 素材盘点运行参数。 */
export interface BuildMediaInventoryOptions {
  dossier: EnterpriseDossier;
  rawMediaDir?: string;
  publicMediaDir?: string;
  artifactsDir?: string;
  analysisVersion?: string;
  enableVisionAnalysis?: boolean;
  visionAnalyzer?: (
    input: MediaVisionAnalyzeInput
  ) => Promise<Omit<MediaVisualAnalysis, "analysisVersion"> | null>;
  signal?: AbortSignal;
  generatedAt?: string;
}

/** 试编译页面树中提取出的单个图片槽位描述。 */
export interface CompiledImageSlotRef {
  slotKey: string;
  page: string;
  route: string;
  locale: string;
  blockId: string;
  blockType: string;
  itemKey?: string;
  slot: string;
  purpose: string;
  evidence: MediaSlotEvidence;
  required: boolean;
  sku?: string;
  productSlug?: string;
  categorySlug?: string;
  currentSrc?: string;
  currentAlt?: string;
  currentWidth?: number;
  currentHeight?: number;
  currentMediaRole?: string;
  currentFocalPoint?: string;
  presentationVariant?: string;
  presentationMediaRatio?: string;
  hasTextOverlay: boolean;
}

type AssetSlotHint = "hero" | "factory" | "product" | "case" | "story";

interface CollectedAssetCandidate {
  path: string;
  asset?: MediaAsset;
  slotHint?: AssetSlotHint;
  sku?: string;
  productNames?: Record<string, string>;
  sourcePage?: string;
  filePath?: string;
}

interface LocalRasterInspection {
  width: number;
  height: number;
  hasAlpha: boolean;
  sha256: string;
  sharpnessScore: number;
  dHash: string | null;
  laplacianVariance?: number;
  isBlurry: boolean;
  ext: ".jpg" | ".png" | ".webp" | ".svg";
}

/** 64-bit dHash 感知重复默认汉明距离阈值（同图缩放/重压缩通常 <= 8）。 */
export const DEFAULT_DHASH_HAMMING_THRESHOLD = 10;
/** 拉普拉斯清晰度归一化评分模糊告警门槛（低于该值在首屏/主图位触发清晰度告警）。 */
export const BLURRY_SHARPNESS_SCORE_THRESHOLD = 0.42;
/** 原始 3×3 拉普拉斯响应方差模糊门槛。 */
export const BLURRY_LAPLACIAN_VARIANCE_THRESHOLD = 45;
const LAPLACIAN_MAX_ANALYSIS_EDGE = 256;
const HEX_64BIT_RE = /^[0-9a-f]{16}$/i;

/** 感知重复折叠单条素材输入。 */
export interface PerceptualDuplicateCandidate {
  id: string;
  sha256: string;
  dHash?: string | null;
  width: number;
  height: number;
}

/** 拉普拉斯边缘方差清晰度质检结果。 */
export interface LaplacianSharpnessResult {
  variance: number;
  score: number;
  isBlurry: boolean;
  width: number;
  height: number;
}

/** 基于 sharp 的 64-bit 差异感知哈希（dHash）：按 EXIF 旋转校正并缩放到 9×8 灰度图后逐行比较相邻像素亮度。 */
export async function computePerceptualDHash(
  input: Buffer | string
): Promise<string | null> {
  const sharpFactory = loadSharpInProcess();
  if (!sharpFactory) return null;
  try {
    const { data, info } = await sharpFactory(input, { failOn: "none" })
      .rotate()
      .resize(9, 8, { fit: "fill", kernel: "lanczos3" })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    if (info.width !== 9 || info.height !== 8 || info.channels < 1) {
      return null;
    }
    const stride = info.channels;
    if (data.length < 9 * 8 * stride) {
      return null;
    }

    let bits = 0n;
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const left = data[(y * 9 + x) * stride] ?? 0;
        const right = data[(y * 9 + x + 1) * stride] ?? 0;
        bits = (bits << 1n) | (left > right ? 1n : 0n);
      }
    }
    return bits.toString(16).padStart(16, "0");
  } catch {
    return null;
  }
}

/** 计算两个 64-bit 十六进制感知哈希之间的汉明距离（0..64）。 */
export function hammingDistance64(hashA: string, hashB: string): number {
  const a = hashA.trim();
  const b = hashB.trim();
  if (!HEX_64BIT_RE.test(a) || !HEX_64BIT_RE.test(b)) return 64;
  let diff = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (diff > 0n) {
    diff &= diff - 1n;
    count += 1;
  }
  return count;
}

/** 判断感知哈希是否退化为纯色零梯度（全 0 或全 1），避免把不同纯色占位图误折叠为同一素材。 */
function isDegenerateDHash(hash: string): boolean {
  const lower = hash.trim().toLowerCase();
  return lower === "0000000000000000" || lower === "ffffffffffffffff";
}

/**
 * 感知重复折叠：先按精确 SHA-256 合并，再按 64-bit dHash 汉明距离折叠同图不同尺寸/压缩副本，
 * 优先保留最高像素分辨率原件作为分组代表，返回 `candidate.id -> duplicateGroupId` 映射。
 */
export function foldPerceptualDuplicates(
  candidates: readonly PerceptualDuplicateCandidate[],
  maxHammingDistance = DEFAULT_DHASH_HAMMING_THRESHOLD
): Map<string, string> {
  const ordered = [...candidates].sort((a, b) => {
    const areaDiff = b.width * b.height - a.width * a.height;
    if (areaDiff !== 0) return areaDiff;
    return a.id.localeCompare(b.id);
  });

  const clusters: Array<{
    groupId: string;
    sha256s: Set<string>;
    hashes: string[];
  }> = [];
  const assignments = new Map<string, string>();

  for (const candidate of ordered) {
    const validHash =
      candidate.dHash &&
      HEX_64BIT_RE.test(candidate.dHash) &&
      !isDegenerateDHash(candidate.dHash)
        ? candidate.dHash.toLowerCase()
        : null;

    let matchedCluster = clusters.find((cluster) => cluster.sha256s.has(candidate.sha256));
    if (!matchedCluster && validHash) {
      matchedCluster = clusters.find((cluster) =>
        cluster.hashes.some(
          (repHash) => hammingDistance64(repHash, validHash) <= maxHammingDistance
        )
      );
    }

    if (matchedCluster) {
      matchedCluster.sha256s.add(candidate.sha256);
      if (validHash && !matchedCluster.hashes.includes(validHash)) {
        matchedCluster.hashes.push(validHash);
      }
      assignments.set(candidate.id, matchedCluster.groupId);
    } else {
      const groupId = `dup-${candidate.sha256.slice(0, 12)}`;
      clusters.push({
        groupId,
        sha256s: new Set([candidate.sha256]),
        hashes: validHash ? [validHash] : [],
      });
      assignments.set(candidate.id, groupId);
    }
  }

  return assignments;
}

/** 判断清晰度评分是否低于模糊缩略图门槛。 */
export function isBlurrySharpness(score: number): boolean {
  return !Number.isFinite(score) || score < BLURRY_SHARPNESS_SCORE_THRESHOLD;
}

/**
 * 基于 sharp 的 3×3 离散拉普拉斯边缘方差清晰度质检：
 * 在灰度缓冲上计算 `[0,1,0; 1,-4,1; 0,1,0]` 响应方差并结合分辨率下限归一化至 `[0, 1]`，
 * 用于在首屏与产品主图排布前识别严重失焦或模糊缩略图。
 */
export async function computeLaplacianSharpness(
  input: Buffer | string
): Promise<LaplacianSharpnessResult | null> {
  const sharpFactory = loadSharpInProcess();
  if (!sharpFactory) return null;
  try {
    const meta = await sharpFactory(input, { failOn: "none" }).metadata();
    const swapped = (meta.orientation ?? 1) >= 5;
    const origWidth = swapped ? (meta.height ?? 0) : (meta.width ?? 0);
    const origHeight = swapped ? (meta.width ?? 0) : (meta.height ?? 0);
    if (origWidth < 3 || origHeight < 3) return null;

    const { data, info } = await sharpFactory(input, { failOn: "none", sequentialRead: true })
      .rotate()
      .resize({
        width: LAPLACIAN_MAX_ANALYSIS_EDGE,
        height: LAPLACIAN_MAX_ANALYSIS_EDGE,
        fit: "inside",
        withoutEnlargement: true,
      })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const w = info.width;
    const h = info.height;
    const stride = info.channels;
    if (w < 3 || h < 3 || stride < 1 || data.length < w * h * stride) {
      return null;
    }

    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let y = 1; y < h - 1; y += 1) {
      const row = y * w;
      const up = (y - 1) * w;
      const down = (y + 1) * w;
      for (let x = 1; x < w - 1; x += 1) {
        const center = data[(row + x) * stride] ?? 0;
        const left = data[(row + x - 1) * stride] ?? 0;
        const right = data[(row + x + 1) * stride] ?? 0;
        const top = data[(up + x) * stride] ?? 0;
        const bottom = data[(down + x) * stride] ?? 0;
        const lap = left + right + top + bottom - 4 * center;
        sum += lap;
        sumSq += lap * lap;
        count += 1;
      }
    }

    if (count === 0) return null;
    const mean = sum / count;
    const variance = Math.max(0, sumSq / count - mean * mean);

    const lapNorm = Math.min(1, Math.log1p(variance) / Math.log1p(1500));
    const maxEdge = Math.max(origWidth, origHeight);
    const minEdge = Math.min(origWidth, origHeight);
    let resFactor: number;
    if (maxEdge >= 1000 && minEdge >= 600) resFactor = 1.0;
    else if (maxEdge >= 640 && minEdge >= 360) resFactor = 0.88;
    else if (maxEdge >= 360 && minEdge >= 220) resFactor = 0.72;
    else resFactor = 0.45;

    const combined = lapNorm * 0.75 + resFactor * 0.25;
    const score = Math.round(Math.min(1, Math.max(0.02, combined)) * 1000) / 1000;
    const isBlurry =
      variance < BLURRY_LAPLACIAN_VARIANCE_THRESHOLD ||
      score < BLURRY_SHARPNESS_SCORE_THRESHOLD ||
      maxEdge < 320;

    return {
      variance: Math.round(variance * 100) / 100,
      score,
      isBlurry,
      width: origWidth,
      height: origHeight,
    };
  } catch {
    return null;
  }
}

const VisionCacheFileSchema = z.object({
  schema_version: z.literal(1),
  tenant_id: z.string().min(1),
  updated_at: z.string().min(1),
  entries: z.record(z.string(), MediaVisualAnalysisSchema),
});

const VisionResponsePayloadSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  background: z.string().trim().min(1).max(120),
  readableText: z.boolean(),
  whitespaceSide: z.enum(["left", "right", "top", "bottom", "none"]).default("none"),
  suitableSlots: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
});

const VISION_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["subject", "background", "readableText", "whitespaceSide", "suitableSlots"],
  properties: {
    subject: { type: "string" },
    background: { type: "string" },
    readableText: { type: "boolean" },
    whitespaceSide: { type: "string", enum: ["left", "right", "top", "bottom", "none"] },
    suitableSlots: { type: "array", items: { type: "string" } },
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

/** 根据像素宽高计算标准画幅朝向分类。 */
function classifyOrientation(width: number, height: number): MediaOrientation {
  if (width <= 0 || height <= 0) return "square";
  const ratio = width / height;
  if (ratio >= 1.1) return "landscape";
  if (ratio <= 0.9) return "portrait";
  return "square";
}

/** 精确检测 PNG 文件是否包含透明通道（colorType 4/6 或存在 tRNS 块）。 */
function detectPngAlpha(buf: Buffer): boolean {
  if (buf.length < 26) return false;
  const colorType = buf[25];
  if (colorType === 4 || colorType === 6) return true;
  return buf.includes(Buffer.from("tRNS", "ascii"));
}

/** 精确检测 WebP 文件是否包含透明通道标记位（VP8X alpha bit 或 VP8L alpha bit）。 */
function detectWebpAlpha(buf: Buffer): boolean {
  if (buf.length < 25) return false;
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8X" && buf.length >= 21) {
    return (buf[20] & 0x10) !== 0;
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    return (buf[24] & 0x10) !== 0;
  }
  return false;
}

/** 解析 SVG 根元素的 viewBox 或 width/height 属性作为名义尺寸。 */
function inspectSvgDimensions(buf: Buffer): { width: number; height: number } {
  const head = buf.toString("utf8", 0, Math.min(buf.length, 4096));
  const viewBox = head.match(/viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  if (viewBox) {
    const w = Math.round(Number(viewBox[1]));
    const h = Math.round(Number(viewBox[2]));
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  const wMatch = head.match(/\bwidth\s*=\s*["']\s*([\d.]+)/i);
  const hMatch = head.match(/\bheight\s*=\s*["']\s*([\d.]+)/i);
  const w = wMatch ? Math.round(Number(wMatch[1])) : 1200;
  const h = hMatch ? Math.round(Number(hMatch[1])) : 800;
  return { width: w > 0 ? w : 1200, height: h > 0 ? h : 800 };
}

/**
 * 纯 Node 无损清晰度启发式评分（0..1）：结合分辨率下限、总像素量与每像素字节熵，
 * 识别低清缩略图与过度压缩模糊图，严禁修改原文件。
 */
function computeSharpnessScore(
  width: number,
  height: number,
  byteLength: number,
  ext: ".jpg" | ".png" | ".webp" | ".svg"
): number {
  if (ext === ".svg") return 0.95;
  if (width <= 0 || height <= 0 || byteLength <= 0) return 0.1;

  const pixels = width * height;
  const minEdge = Math.min(width, height);
  const maxEdge = Math.max(width, height);
  const bpp = byteLength / pixels;

  let resScore: number;
  if (maxEdge >= 1600 && minEdge >= 900) resScore = 1.0;
  else if (maxEdge >= 1200 && minEdge >= 720) resScore = 0.92;
  else if (maxEdge >= 800 && minEdge >= 500) resScore = 0.8;
  else if (maxEdge >= 500 && minEdge >= 320) resScore = 0.62;
  else resScore = 0.35;

  const expectedBpp = ext === ".png" ? 0.6 : ext === ".webp" ? 0.14 : 0.18;
  const densityRatio = Math.min(1.25, bpp / expectedBpp);
  const detailScore = Math.min(1, Math.max(0.25, 0.35 + densityRatio * 0.55));
  const combined = resScore * 0.68 + detailScore * 0.32;
  return Math.round(Math.min(1, Math.max(0.05, combined)) * 1000) / 1000;
}

/** 只读检查本地媒体文件的真实尺寸、透明通道、SHA-256、64-bit dHash 感知指纹与拉普拉斯清晰度评分。 */
async function inspectLocalMediaAsset(
  filePath: string
): Promise<LocalRasterInspection | null> {
  if (!existsSync(filePath)) return null;
  try {
    const stat = lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
  } catch {
    return null;
  }
  const rawExt = extname(filePath).toLowerCase();
  if (!SUPPORTED_LOCAL_MEDIA_EXTS.has(rawExt)) return null;
  let buf: Buffer;
  try {
    buf = readFileSync(filePath);
  } catch {
    return null;
  }
  const sha256 = createHash("sha256").update(buf).digest("hex");
  if (rawExt === ".svg") {
    const dim = inspectSvgDimensions(buf);
    return {
      width: dim.width,
      height: dim.height,
      hasAlpha: true,
      sha256,
      sharpnessScore: computeSharpnessScore(dim.width, dim.height, buf.length, ".svg"),
      dHash: null,
      isBlurry: false,
      ext: ".svg",
    };
  }
  const normalizedExt: ".jpg" | ".png" | ".webp" =
    rawExt === ".png" ? ".png" : rawExt === ".webp" ? ".webp" : ".jpg";
  const dim =
    normalizedExt === ".png"
      ? inspectPngDimensions(buf)
      : normalizedExt === ".webp"
        ? inspectWebpDimensions(buf)
        : inspectJpegDimensions(buf);
  if (!dim) return null;
  const hasAlpha =
    normalizedExt === ".png"
      ? detectPngAlpha(buf)
      : normalizedExt === ".webp"
        ? detectWebpAlpha(buf)
        : false;
  const [dHash, laplacian] = await Promise.all([
    computePerceptualDHash(buf),
    computeLaplacianSharpness(buf),
  ]);
  const fallbackSharpness = computeSharpnessScore(
    dim.width,
    dim.height,
    buf.length,
    normalizedExt
  );
  const sharpnessScore = laplacian ? laplacian.score : fallbackSharpness;
  return {
    width: dim.width,
    height: dim.height,
    hasAlpha,
    sha256,
    sharpnessScore,
    dHash,
    ...(laplacian ? { laplacianVariance: laplacian.variance } : {}),
    isBlurry: laplacian ? laplacian.isBlurry : isBlurrySharpness(sharpnessScore),
    ext: normalizedExt,
  };
}

/** 按工作区路径规则定位 `/media/<name>` 对应的本地只读文件，拒绝路径穿越。 */
function resolveLocalMediaFile(
  webPath: string,
  rawMediaDir?: string,
  publicMediaDir?: string
): string | undefined {
  if (!/^\/media\/[^/\\]+$/.test(webPath) || webPath.includes("..")) return undefined;
  const fileName = webPath.slice("/media/".length);
  for (const dir of [rawMediaDir, publicMediaDir]) {
    if (!dir) continue;
    const candidate = join(dir, fileName);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

/** 根据来源分类与路径特征判定素材权限状态。 */
function inferMediaRights(
  provenance: MediaProvenance,
  path: string,
  verifiedSource?: string
): MediaRights {
  if (RESTRICTED_RIGHTS_HINT_RE.test(`${path} ${verifiedSource ?? ""}`)) {
    return "restricted";
  }
  if (provenance === "generated" || provenance === "composite") {
    return "generated";
  }
  if (
    provenance === "original" ||
    provenance === "derived-faithful" ||
    provenance === "legacy-verified"
  ) {
    return "verified-client";
  }
  return "unknown";
}

/** 判断语言代码是否为中文区域。 */
function isChineseLocale(locale: string): boolean {
  return /^zh(?:-|$)/i.test(locale.trim());
}

/**
 * 按多语种生成准确、无编造的 Alt 替代文本；
 * 当素材来源为 `generated` 或 `composite` 时，中文强制附加“示意图”，英文及其他语种强制附加“Illustration”。
 */
export function generateLocalizedAltTexts(
  asset: Pick<MediaAsset, "path" | "alt" | "provenance" | "usage" | "mediaRole" | "verifiedSource">,
  dossier: Pick<EnterpriseDossier, "tenantId" | "brandName" | "defaultLocale" | "locales">,
  locales: readonly string[],
  context?: {
    productNames?: Record<string, string>;
    sku?: string;
    slotHint?: AssetSlotHint;
  }
): Record<string, string> {
  const targetLocales = locales.length > 0 ? [...new Set(locales)] : [...dossier.locales];
  const provenance = resolveMediaProvenance(asset);
  const usage = resolveMediaUsage(asset, context?.slotHint);
  const isIllustration = provenance === "generated" || provenance === "composite";
  const result: Record<string, string> = {};

  for (const locale of targetLocales) {
    const brand =
      dossier.brandName[locale]?.trim() ||
      dossier.brandName[dossier.defaultLocale]?.trim() ||
      dossier.tenantId;
    const existing = asset.alt[locale]?.trim();
    const productName =
      context?.productNames?.[locale]?.trim() ||
      context?.productNames?.[dossier.defaultLocale]?.trim();

    let text = existing;
    if (!text) {
      if (isChineseLocale(locale)) {
        if (productName) {
          text = context?.sku && !productName.includes(context.sku)
            ? `${productName}（${context.sku}）产品实拍`
            : `${productName} 产品实拍`;
        } else if (usage === "company-evidence" || context?.slotHint === "factory") {
          text = `${brand} 工厂与生产实景`;
        } else if (usage === "case-evidence" || context?.slotHint === "case") {
          text = `${brand} 行业应用案例实拍`;
        } else if (isIllustration) {
          text = `${brand} 视觉示意`;
        } else {
          text = `${brand} 产品展示图`;
        }
      } else {
        if (productName) {
          text = context?.sku && !productName.includes(context.sku)
            ? `${productName} (${context.sku}) product view`
            : `${productName} product view`;
        } else if (usage === "company-evidence" || context?.slotHint === "factory") {
          text = `${brand} manufacturing facility`;
        } else if (usage === "case-evidence" || context?.slotHint === "case") {
          text = `${brand} industrial case study`;
        } else if (isIllustration) {
          text = `${brand} brand visual`;
        } else {
          text = `${brand} showcase image`;
        }
      }
    }

    if (isIllustration) {
      if (isChineseLocale(locale)) {
        if (!text.includes("示意图")) {
          text = `${text}（示意图）`;
        }
      } else if (!/\billustration\b/i.test(text)) {
        text = `${text} (Illustration)`;
      }
    }

    result[locale] = text;
  }

  return result;
}

/** 读取租户级视觉理解缓存文件（media-vision-cache.json），损坏或缺失时安全返回空表。 */
function readVisionCache(
  cacheFile: string | undefined,
  tenantId: string
): Record<string, MediaVisualAnalysis> {
  if (!cacheFile || !existsSync(cacheFile)) return {};
  try {
    const raw = JSON.parse(readFileSync(cacheFile, "utf8")) as unknown;
    const parsed = VisionCacheFileSchema.safeParse(raw);
    if (!parsed.success || parsed.data.tenant_id !== tenantId) return {};
    return { ...parsed.data.entries };
  } catch {
    return {};
  }
}

/** 安全探测解析 Agent 是否支持多模态读图。 */
function safeVisionAgentAvailable(): boolean {
  try {
    return typeof agentAdapter.agentSupportsImages === "function"
      ? agentAdapter.agentSupportsImages()
      : false;
  } catch {
    return false;
  }
}

/** 通过与 visual-critic.ts 同源的多模态 Agent 接口对单张素材执行只读视觉理解。 */
async function invokeDefaultVisionAnalyzer(
  input: MediaVisionAnalyzeInput,
  signal?: AbortSignal
): Promise<Omit<MediaVisualAnalysis, "analysisVersion"> | null> {
  if (!safeVisionAgentAvailable() || !input.filePath || !input.ext) return null;
  let data: Buffer;
  try {
    data = readFileSync(input.filePath);
  } catch {
    return null;
  }
  if (data.byteLength === 0 || data.byteLength > MAX_VISION_IMAGE_BYTES) return null;

  const prompt = [
    "You are AGT-03 Media Art Director performing read-only visual indexing for a B2B website asset.",
    "Return strict JSON matching the schema with: subject (concise description), background (studio-white|clean-neutral|factory-scene|outdoor-scene|cluttered|abstract), readableText (boolean whether legible text/watermark appears inside image), whitespaceSide (left|right|top|bottom|none where title text could safely sit without colliding with subject), suitableSlots (subset of hero, product-card, product-gallery, category-cover, factory-gallery, case-study, media-story, decoration).",
    `Asset metadata: orientation=${input.orientation}, width=${input.width}, height=${input.height}, hasAlpha=${input.hasAlpha}, usage=${input.usage}.`,
  ].join("\n");

  try {
    const res = await agentAdapter.runAgentTask(
      prompt,
      signal,
      VISION_JSON_SCHEMA,
      [{ data, ext: input.ext }]
    );
    const parsedJson = JSON.parse(res.text) as unknown;
    const validated = VisionResponsePayloadSchema.safeParse(parsedJson);
    if (!validated.success) return null;
    return {
      subject: validated.data.subject,
      background: validated.data.background,
      readableText: validated.data.readableText,
      whitespaceSide: validated.data.whitespaceSide,
      suitableSlots: validated.data.suitableSlots.length
        ? validated.data.suitableSlots
        : ["product-card"],
    };
  } catch {
    return null;
  }
}

/** 在离线或未启用视觉模型时，基于真实尺寸、透明通道、主体边界框与角色推导确定性视觉分析摘要。 */
function buildHeuristicVisualAnalysis(input: {
  orientation: MediaOrientation;
  hasAlpha: boolean;
  provenance: MediaProvenance;
  usage: MediaUsage;
  mediaRole?: MediaAsset["mediaRole"];
  subjectBBox?: MediaSubjectBBox;
  sku?: string;
  analysisVersion: string;
}): MediaVisualAnalysis {
  const bbox = input.subjectBBox;
  let whitespaceSide: MediaWhitespaceSide = "none";
  if (bbox) {
    const leftSpace = bbox.x;
    const rightSpace = 1 - (bbox.x + bbox.width);
    const topSpace = bbox.y;
    const bottomSpace = 1 - (bbox.y + bbox.height);
    const maxSide = Math.max(leftSpace, rightSpace, topSpace, bottomSpace);
    if (maxSide >= 0.18) {
      if (leftSpace === maxSide) whitespaceSide = "left";
      else if (rightSpace === maxSide) whitespaceSide = "right";
      else if (topSpace === maxSide) whitespaceSide = "top";
      else whitespaceSide = "bottom";
    }
  }

  const suitableSlots: string[] = [];
  if (input.provenance === "generated" || input.provenance === "composite") {
    suitableSlots.push("decoration", "media-story");
  } else if (input.usage === "product-evidence") {
    suitableSlots.push("product-card", "product-gallery");
    if (input.orientation === "landscape") suitableSlots.push("hero", "category-cover");
  } else if (input.usage === "company-evidence") {
    suitableSlots.push("factory-gallery", "media-story");
    if (input.orientation === "landscape") suitableSlots.push("hero");
  } else if (input.usage === "case-evidence") {
    suitableSlots.push("case-study", "media-story");
    if (input.orientation === "landscape") suitableSlots.push("hero");
  } else {
    suitableSlots.push("media-story");
  }

  const subject = input.sku
    ? `product-${input.sku}`
    : input.usage === "company-evidence"
      ? "manufacturing-facility"
      : input.usage === "case-evidence"
        ? "industrial-case-scene"
        : input.provenance === "generated"
          ? "brand-illustration"
          : "b2b-visual-subject";

  const background =
    input.mediaRole === "cutout" || input.hasAlpha
      ? "studio-transparent-or-clean"
      : input.provenance === "generated"
        ? "abstract-brand"
        : input.usage === "company-evidence"
          ? "factory-scene"
          : "natural-scene";

  return {
    subject,
    background,
    readableText: false,
    whitespaceSide,
    suitableSlots: [...new Set(suitableSlots)],
    analysisVersion: input.analysisVersion,
  };
}

/** 收集企业档案与本地工作区媒体目录中的所有去重素材条目（严格只读，忽略派生目录与符号链接）。 */
function collectInventoryCandidates(
  dossier: EnterpriseDossier,
  rawMediaDir?: string,
  publicMediaDir?: string
): CollectedAssetCandidate[] {
  const byPath = new Map<string, CollectedAssetCandidate>();

  const registerDossierAsset = (
    asset: MediaAsset | undefined,
    slotHint: AssetSlotHint,
    extra?: { sku?: string; productNames?: Record<string, string> }
  ) => {
    if (!asset?.path?.trim()) return;
    const key = asset.path.trim();
    const existing = byPath.get(key);
    const filePath = resolveLocalMediaFile(key, rawMediaDir, publicMediaDir);
    if (!existing) {
      byPath.set(key, {
        path: key,
        asset,
        slotHint,
        sku: extra?.sku,
        productNames: extra?.productNames,
        sourcePage: asset.verifiedSource?.trim() || undefined,
        filePath,
      });
      return;
    }
    if (!existing.sku && extra?.sku) existing.sku = extra.sku;
    if (!existing.productNames && extra?.productNames) {
      existing.productNames = extra.productNames;
    }
    if (!existing.sourcePage && asset.verifiedSource?.trim()) {
      existing.sourcePage = asset.verifiedSource.trim();
    }
    if (!existing.filePath && filePath) existing.filePath = filePath;
  };

  registerDossierAsset(dossier.heroMedia, "hero");
  for (const media of dossier.factoryMedia ?? []) {
    registerDossierAsset(media, "factory");
  }
  for (const product of dossier.products) {
    const sku = product.sku?.trim() || product.slug;
    for (const media of product.mediaAssets) {
      registerDossierAsset(media, "product", {
        sku,
        productNames: product.names,
      });
    }
  }
  for (const cs of dossier.caseStudies ?? []) {
    registerDossierAsset(cs.image, "case");
  }
  for (const st of dossier.stories ?? []) {
    registerDossierAsset(st.image, "story");
  }

  for (const dir of [rawMediaDir, publicMediaDir]) {
    if (!dir || !existsSync(dir)) continue;
    let entries: string[];
    try {
      entries = readdirSync(dir).sort();
    } catch {
      continue;
    }
    for (const fileName of entries) {
      if (fileName.startsWith(".")) continue;
      const ext = extname(fileName).toLowerCase();
      if (!SUPPORTED_LOCAL_MEDIA_EXTS.has(ext)) continue;
      const fullPath = join(dir, fileName);
      try {
        const stat = lstatSync(fullPath);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
      } catch {
        continue;
      }
      const webPath = `/media/${fileName}`;
      if (!byPath.has(webPath)) {
        byPath.set(webPath, {
          path: webPath,
          filePath: fullPath,
        });
      }
    }
  }

  return [...byPath.values()];
}

/**
 * AGT-03 Pass 1：执行严格只读素材盘点，生成 `media-inventory.json`。
 * - 原文件零改动；
 * - 同一租户内按 `sha256:analysisVersion` 复用 `media-vision-cache.json`，同图跨多语种仅分析一次；
 * - 生成图与合成图的多语种 alt 自动附加“示意图”/“Illustration”。
 */
export async function buildMediaInventory(
  options: BuildMediaInventoryOptions
): Promise<MediaInventory> {
  options.signal?.throwIfAborted();
  const { dossier, rawMediaDir, publicMediaDir, artifactsDir } = options;
  const industry: IndustryKind = dossier.industry ?? detectDossierIndustry(dossier);
  const analysisVersion = options.analysisVersion?.trim() || DEFAULT_MEDIA_ANALYSIS_VERSION;
  const shouldInvokeVision = Boolean(options.visionAnalyzer || options.enableVisionAnalysis);
  const cacheFile = artifactsDir ? join(artifactsDir, MEDIA_VISION_CACHE_FILE) : undefined;
  const visionCache = readVisionCache(cacheFile, dossier.tenantId);
  let visionCacheDirty = false;

  const candidates = collectInventoryCandidates(dossier, rawMediaDir, publicMediaDir);
  const items: MediaInventoryItem[] = [];
  const duplicateInputs: PerceptualDuplicateCandidate[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    options.signal?.throwIfAborted();
    const candidate = candidates[i];
    const localInfo = candidate.filePath
      ? await inspectLocalMediaAsset(candidate.filePath)
      : null;

    const syntheticAsset: MediaAsset = candidate.asset ?? {
      path: candidate.path,
      alt: {},
      width: localInfo?.width ?? 1200,
      height: localInfo?.height ?? 800,
      isHero: false,
      provenance: /\.svg(?:[?#]|$)/i.test(candidate.path) ? "generated" : "original",
    };

    const width = localInfo?.width ?? syntheticAsset.width ?? 0;
    const height = localInfo?.height ?? syntheticAsset.height ?? 0;
    const hasAlpha = localInfo
      ? localInfo.hasAlpha
      : /\.svg(?:[?#]|$)/i.test(candidate.path);
    const sha256 =
      localInfo?.sha256 ??
      createHash("sha256").update(`ref:${candidate.path}`).digest("hex");
    const sharpnessScore =
      localInfo?.sharpnessScore ??
      computeSharpnessScore(
        width,
        height,
        Math.max(1, width * height * 0.25),
        /\.svg(?:[?#]|$)/i.test(candidate.path) ? ".svg" : ".jpg"
      );
    const orientation = classifyOrientation(width, height);
    const duplicateGroupId = `dup-${sha256.slice(0, 12)}`;
    const provenance = resolveMediaProvenance(syntheticAsset);
    const usage = resolveMediaUsage(syntheticAsset, candidate.slotHint);
    const rights = inferMediaRights(provenance, candidate.path, syntheticAsset.verifiedSource);
    const assetId =
      syntheticAsset.id?.trim() || `asset-${String(i + 1).padStart(3, "0")}`;

    const slotForBBox: AssetSlotHint = candidate.slotHint ?? (usage === "company-evidence" ? "factory" : "product");
    const focalPoint =
      syntheticAsset.focalPoint ??
      (industry === "apparel" && height > 0 && width / height < 0.95
        ? "50% 22%"
        : slotForBBox === "hero" && height > 0 && width / height >= 1.5
          ? "50% 45%"
          : "50% 50%");
    const subjectBBox = deriveSubjectBBox(
      {
        width: width > 0 ? width : 1200,
        height: height > 0 ? height : 800,
        mediaRole: syntheticAsset.mediaRole,
        focalPoint,
        subjectBBox: syntheticAsset.subjectBBox,
      },
      { slot: slotForBBox, industry }
    );

    const cacheKey = `${sha256}:${analysisVersion}`;
    let visualAnalysis: MediaVisualAnalysis | undefined = visionCache[cacheKey];

    if (!visualAnalysis && shouldInvokeVision) {
      const analyzeInput: MediaVisionAnalyzeInput = {
        assetId,
        path: candidate.path,
        sha256,
        width,
        height,
        orientation,
        hasAlpha,
        provenance,
        usage,
        ...(candidate.sku ? { sku: candidate.sku } : {}),
        ...(candidate.filePath ? { filePath: candidate.filePath } : {}),
        ...(localInfo && localInfo.ext !== ".svg" ? { ext: localInfo.ext } : {}),
      };
      const analyzed = options.visionAnalyzer
        ? await options.visionAnalyzer(analyzeInput)
        : await invokeDefaultVisionAnalyzer(analyzeInput, options.signal);

      if (analyzed) {
        visualAnalysis = MediaVisualAnalysisSchema.parse({
          ...analyzed,
          analysisVersion,
        });
        visionCache[cacheKey] = visualAnalysis;
        visionCacheDirty = true;
      }
    }

    if (!visualAnalysis) {
      visualAnalysis = buildHeuristicVisualAnalysis({
        orientation,
        hasAlpha,
        provenance,
        usage,
        mediaRole: syntheticAsset.mediaRole,
        subjectBBox,
        sku: candidate.sku,
        analysisVersion: shouldInvokeVision ? `${analysisVersion}-fallback` : `heuristic-${analysisVersion}`,
      });
    }

    const localizedAlt = generateLocalizedAltTexts(
      syntheticAsset,
      dossier,
      dossier.locales,
      {
        productNames: candidate.productNames,
        sku: candidate.sku,
        slotHint: candidate.slotHint,
      }
    );

    duplicateInputs.push({
      id: assetId,
      sha256,
      dHash: localInfo?.dHash ?? null,
      width,
      height,
    });

    items.push({
      assetId,
      path: candidate.path,
      sha256,
      width,
      height,
      hasAlpha,
      sharpnessScore,
      orientation,
      duplicateGroupId,
      provenance,
      usage,
      ...(candidate.sku ? { sku: candidate.sku } : {}),
      ...(candidate.sourcePage ? { sourcePage: candidate.sourcePage } : {}),
      rights,
      focalPoint,
      subjectBBox,
      visualAnalysis,
      localizedAlt,
    });
  }

  // 使用 64-bit dHash 汉明距离折叠同图不同尺寸/压缩副本，统一归并到高分辨率代表组。
  const foldedGroups = foldPerceptualDuplicates(duplicateInputs);
  for (const item of items) {
    const folded = foldedGroups.get(item.assetId);
    if (folded) {
      item.duplicateGroupId = folded;
    }
  }

  if (visionCacheDirty && cacheFile) {
    writeJson(cacheFile, {
      schema_version: 1,
      tenant_id: dossier.tenantId,
      updated_at: options.generatedAt ?? new Date().toISOString(),
      entries: visionCache,
    });
  }

  return MediaInventorySchema.parse({
    schema_version: 1,
    tenant_id: dossier.tenantId,
    generated_at: options.generatedAt ?? new Date().toISOString(),
    items,
  });
}

/** 提取区块媒体对象中的通用字段（兼容对象结构与纯字符串路径）。 */
function extractImageProps(value: unknown): {
  src?: string;
  alt?: string;
  width?: number;
  height?: number;
  mediaRole?: string;
  focalPoint?: string;
} {
  if (typeof value === "string") {
    return { src: readString(value) };
  }
  if (!isRecord(value)) return {};
  return {
    src: readString(value.src) ?? readString(value.path),
    alt: readString(value.alt),
    width: readNumber(value.width),
    height: readNumber(value.height),
    mediaRole: readString(value.mediaRole),
    focalPoint: readString(value.focalPoint),
  };
}

/** 从路由中解析产品或分类 slug（如 `/en/products/ap400` -> `ap400`）。 */
function parseSlugFromRoute(route: string, kind: "products" | "categories"): string | undefined {
  const segs = route.split(/[?#]/)[0].split("/").filter(Boolean);
  if (segs.length >= 3 && segs[1] === kind) return segs[2];
  return undefined;
}

/** 递归遍历单个区块及其受控嵌套槽位，提取全部图片位。 */
function collectBlockImageSlots(
  page: CompiledPage,
  block: CompiledBlock | CompiledBlockLeaf,
  siteHeroVariant: string,
  out: CompiledImageSlotRef[]
): void {
  const props = block.props;
  const presentationVariant = block.presentation?.variant;
  const presentationMediaRatio = block.presentation?.mediaRatio;
  const routeProductSlug = parseSlugFromRoute(page.route, "products");
  const routeCategorySlug = parseSlugFromRoute(page.route, "categories");

  const pushSlot = (spec: {
    itemKey?: string;
    slot: string;
    purpose: string;
    evidence: MediaSlotEvidence;
    required: boolean;
    sku?: string;
    productSlug?: string;
    categorySlug?: string;
    image?: unknown;
    hasTextOverlay?: boolean;
  }) => {
    const img = extractImageProps(spec.image);
    const slotKey = buildMediaSlotKey({
      route: page.route,
      blockId: block.blockId,
      itemKey: spec.itemKey,
      slot: spec.slot,
    });
    out.push({
      slotKey,
      page: page.pageType,
      route: page.route,
      locale: page.locale,
      blockId: block.blockId,
      blockType: block.blockType,
      ...(spec.itemKey ? { itemKey: spec.itemKey } : {}),
      slot: spec.slot,
      purpose: spec.purpose,
      evidence: spec.evidence,
      required: spec.required,
      ...(spec.sku ? { sku: spec.sku } : {}),
      ...(spec.productSlug ? { productSlug: spec.productSlug } : {}),
      ...(spec.categorySlug ? { categorySlug: spec.categorySlug } : {}),
      ...(img.src ? { currentSrc: img.src } : {}),
      ...(img.alt ? { currentAlt: img.alt } : {}),
      ...(img.width ? { currentWidth: img.width } : {}),
      ...(img.height ? { currentHeight: img.height } : {}),
      ...(img.mediaRole ? { currentMediaRole: img.mediaRole } : {}),
      ...(img.focalPoint ? { currentFocalPoint: img.focalPoint } : {}),
      ...(presentationVariant ? { presentationVariant } : {}),
      ...(presentationMediaRatio ? { presentationMediaRatio } : {}),
      hasTextOverlay: Boolean(spec.hasTextOverlay),
    });
  };

  switch (block.blockType) {
    case "HeroMetricsBlock": {
      const effectiveVariant = presentationVariant ?? siteHeroVariant;
      const overlayHero =
        effectiveVariant === "banner" ||
        effectiveVariant === "editorial-fullbleed" ||
        effectiveVariant === "centered";
      const heroEvidence: MediaSlotEvidence =
        page.pageType === "product-detail" ? "verified-product" : "verified-company";
      const slides = Array.isArray(props.slides) ? props.slides : [];
      if (slides.length > 0) {
        slides.forEach((rawSlide, index) => {
          if (!isRecord(rawSlide)) return;
          const slideKey =
            readString(rawSlide.slideKey) ??
            readString(rawSlide.id) ??
            `slide-${index}`;
          pushSlot({
            itemKey: slideKey,
            slot: "slide",
            purpose: "首屏轮播主视觉展示并保障标题可读性",
            evidence: heroEvidence,
            required: index === 0,
            productSlug: routeProductSlug,
            categorySlug: routeCategorySlug,
            image: rawSlide.image,
            hasTextOverlay: overlayHero,
          });
        });
      }
      if (props.heroImage !== undefined || slides.length === 0) {
        pushSlot({
          slot: "primary",
          purpose:
            page.pageType === "product-detail"
              ? "产品首屏主图展示并保持主体完整"
              : "首屏品牌主视觉展示并为标题保留安全留白",
          evidence: heroEvidence,
          required: page.pageType === "home" || page.pageType === "product-detail",
          productSlug: routeProductSlug,
          categorySlug: routeCategorySlug,
          image: props.heroImage,
          hasTextOverlay: overlayHero,
        });
      }
      if (Array.isArray(props.galleryImages)) {
        props.galleryImages.forEach((img, index) => {
          pushSlot({
            itemKey: `gallery-${index}`,
            slot: "gallery",
            purpose: "首屏辅助实拍图集展示",
            evidence: heroEvidence,
            required: false,
            productSlug: routeProductSlug,
            image: img,
            hasTextOverlay: false,
          });
        });
      }
      break;
    }

    case "CategoryMatrixBlock": {
      const categories = Array.isArray(props.categories) ? props.categories : [];
      categories.forEach((rawCat, index) => {
        if (!isRecord(rawCat)) return;
        const slug = readString(rawCat.slug) ?? `cat-${index}`;
        pushSlot({
          itemKey: slug,
          slot: "cover",
          purpose: `展示分类「${readString(rawCat.name) ?? slug}」代表性实拍封面`,
          evidence: "verified-product",
          required: false,
          categorySlug: slug,
          image: rawCat.coverImage,
          hasTextOverlay: presentationVariant === "editorial-tiles",
        });
      });
      break;
    }

    case "ProductShowcaseGridBlock": {
      const products = Array.isArray(props.products) ? props.products : [];
      products.forEach((rawProd, index) => {
        if (!isRecord(rawProd)) return;
        const slug = readString(rawProd.slug) ?? `product-${index}`;
        const sku = readString(rawProd.sku) ?? slug;
        pushSlot({
          itemKey: slug,
          slot: "card",
          purpose: `展示产品「${readString(rawProd.name) ?? sku}」实拍卡片主图`,
          evidence: "verified-product",
          required: true,
          sku,
          productSlug: slug,
          image: rawProd.image,
          hasTextOverlay: false,
        });
      });
      break;
    }

    case "ProductSpecTableBlock": {
      const sku = readString(props.sku) ?? routeProductSlug;
      const productName = readString(props.productName) ?? sku ?? "product";
      const gallery = Array.isArray(props.gallery) ? props.gallery : [];
      if (gallery.length > 0) {
        gallery.forEach((img, index) => {
          pushSlot({
            itemKey: `gallery-${index}`,
            slot: index === 0 ? "primary" : "gallery",
            purpose:
              index === 0
                ? `产品详情主图展示（${productName}），需保持主体完整且禁止使用生成图`
                : `产品详情多角度实拍图（${productName}）`,
            evidence: "verified-product",
            required: index === 0,
            sku,
            productSlug: routeProductSlug,
            image: img,
            hasTextOverlay: false,
          });
        });
      } else {
        pushSlot({
          itemKey: sku ?? "gallery-0",
          slot: "primary",
          purpose: `产品详情主图展示（${productName}），缺失真实实拍时必须进入补拍清单`,
          evidence: "verified-product",
          required: true,
          sku,
          productSlug: routeProductSlug,
          image: undefined,
          hasTextOverlay: false,
        });
      }

      const related = Array.isArray(props.relatedProducts) ? props.relatedProducts : [];
      related.forEach((rawRel, index) => {
        if (!isRecord(rawRel)) return;
        const slug = readString(rawRel.slug) ?? `related-${index}`;
        const relSku = readString(rawRel.sku) ?? slug;
        pushSlot({
          itemKey: `related-${slug}`,
          slot: "related-card",
          purpose: `相关推荐产品「${readString(rawRel.name) ?? relSku}」缩略卡片图`,
          evidence: "verified-product",
          required: false,
          sku: relSku,
          productSlug: slug,
          image: rawRel.image,
          hasTextOverlay: false,
        });
      });
      break;
    }

    case "FactoryProofGalleryBlock": {
      const gallery = Array.isArray(props.gallery) ? props.gallery : [];
      if (gallery.length > 0) {
        gallery.forEach((img, index) => {
          pushSlot({
            itemKey: `factory-${index}`,
            slot: "gallery",
            purpose: "展示工厂车间、产线或检验能力的真实实景图",
            evidence: "verified-company",
            required: index === 0,
            image: img,
            hasTextOverlay: false,
          });
        });
      } else {
        pushSlot({
          itemKey: "factory-0",
          slot: "gallery",
          purpose: "展示工厂实景或产能证明照片（严禁用生成图替代）",
          evidence: "verified-company",
          required: true,
          image: undefined,
          hasTextOverlay: false,
        });
      }
      break;
    }

    case "CaseStudiesBlock": {
      const items = Array.isArray(props.items) ? props.items : [];
      items.forEach((rawCase, index) => {
        if (!isRecord(rawCase)) return;
        const id = readString(rawCase.id) ?? `case-${index}`;
        pushSlot({
          itemKey: id,
          slot: "case-cover",
          purpose: `展示工程案例「${readString(rawCase.title) ?? id}」应用实拍图`,
          evidence: "verified-case",
          required: false,
          image: rawCase.image,
          hasTextOverlay: false,
        });
      });
      break;
    }

    case "MediaStoryBlock": {
      pushSlot({
        slot: "story-media",
        purpose: `图文叙事配图（${readString(props.heading) ?? block.blockId}）`,
        evidence: "verified-company",
        required: false,
        image: props.image,
        hasTextOverlay: presentationVariant === "cinema-band",
      });
      break;
    }

    case "BentoGridBlock": {
      const items = Array.isArray(props.items) ? props.items : [];
      items.forEach((rawItem, index) => {
        if (!isRecord(rawItem)) return;
        if (rawItem.image === undefined) return;
        const id = readString(rawItem.id) ?? `bento-${index}`;
        pushSlot({
          itemKey: id,
          slot: "bento-card",
          purpose: `Bento 卡片配图（${readString(rawItem.title) ?? id}）`,
          evidence: "decoration",
          required: false,
          image: rawItem.image,
          hasTextOverlay: true,
        });
      });
      break;
    }

    case "BrandLogoWallBlock": {
      const brands = Array.isArray(props.brands) ? props.brands : [];
      brands.forEach((rawBrand, index) => {
        if (!isRecord(rawBrand)) return;
        const logoImg = rawBrand.logo ?? rawBrand.image;
        if (logoImg === undefined) return;
        const name = readString(rawBrand.name) ?? `brand-${index}`;
        pushSlot({
          itemKey: `brand-${index}`,
          slot: "logo",
          purpose: `合作品牌「${name}」标识展示`,
          evidence: "verified-company",
          required: false,
          image: logoImg,
          hasTextOverlay: false,
        });
      });
      break;
    }

    case "ArticleListBlock": {
      const articles = Array.isArray(props.articles) ? props.articles : [];
      articles.forEach((rawArt, index) => {
        if (!isRecord(rawArt)) return;
        const slug = readString(rawArt.slug) ?? readString(rawArt.id) ?? `article-${index}`;
        if (rawArt.coverImage === undefined) return;
        pushSlot({
          itemKey: slug,
          slot: "article-cover",
          purpose: `文章列表封面图（${readString(rawArt.title) ?? slug}）`,
          evidence: "illustration",
          required: false,
          image: rawArt.coverImage,
          hasTextOverlay: false,
        });
      });
      break;
    }

    case "ArticleDetailBlock": {
      if (props.coverImage !== undefined) {
        pushSlot({
          slot: "article-cover",
          purpose: `文章主封面图（${readString(props.title) ?? block.blockId}）`,
          evidence: "illustration",
          required: false,
          image: props.coverImage,
          hasTextOverlay: false,
        });
      }
      const sections = Array.isArray(props.sections) ? props.sections : [];
      sections.forEach((rawSec, index) => {
        if (!isRecord(rawSec)) return;
        if (rawSec.imagePath === undefined && rawSec.kind !== "media-callout") return;
        const id = readString(rawSec.id) ?? `section-${index}`;
        pushSlot({
          itemKey: id,
          slot: "section-media",
          purpose: `文章内文插图（${readString(rawSec.heading) ?? id}）`,
          evidence: "illustration",
          required: false,
          image: rawSec.imagePath,
          hasTextOverlay: false,
        });
      });
      const related = Array.isArray(props.relatedProducts) ? props.relatedProducts : [];
      related.forEach((rawRel, index) => {
        if (!isRecord(rawRel)) return;
        if (rawRel.imagePath === undefined) return;
        const slug = readString(rawRel.slug) ?? `related-${index}`;
        pushSlot({
          itemKey: `related-${slug}`,
          slot: "related-card",
          purpose: `文章关联产品卡片图（${readString(rawRel.name) ?? slug}）`,
          evidence: "verified-product",
          required: false,
          sku: readString(rawRel.sku) ?? slug,
          productSlug: slug,
          image: rawRel.imagePath,
          hasTextOverlay: false,
        });
      });
      break;
    }

    case "SplitLayoutBlock":
      // 容器自身不直接持图，递归进入 slots
      break;

    default: {
      // 兼容沙箱锻造区块的常见图片字段
      for (const field of ["heroImage", "image", "coverImage"] as const) {
        if (props[field] !== undefined) {
          pushSlot({
            slot: field === "heroImage" ? "primary" : field,
            purpose: `扩展区块 ${block.blockType} 图片位（${field}）`,
            evidence: "decoration",
            required: false,
            image: props[field],
            hasTextOverlay: false,
          });
        }
      }
      if (Array.isArray(props.gallery)) {
        props.gallery.forEach((img, index) => {
          pushSlot({
            itemKey: `gallery-${index}`,
            slot: "gallery",
            purpose: `扩展区块 ${block.blockType} 图集位`,
            evidence: "decoration",
            required: false,
            image: img,
            hasTextOverlay: false,
          });
        });
      }
      break;
    }
  }

  if ("slots" in block && block.slots) {
    for (const children of Object.values(block.slots)) {
      for (const child of children) {
        collectBlockImageSlots(page, child, siteHeroVariant, out);
      }
    }
  }
}

/**
 * 递归遍历试编译站点树的所有页面与区块（含 SplitLayout/BentoGrid 嵌套槽位与轮播/卡片条目），
 * 按 `page + route + blockId + itemKey + slot` 精确定位每一个图片槽位。
 */
export function walkCompiledImageSlots(site: CompiledTenantSite): CompiledImageSlotRef[] {
  const slots: CompiledImageSlotRef[] = [];
  const siteHeroVariant = site.designTokens.heroVariant ?? "split";
  for (const page of site.pages) {
    for (const block of page.blocks) {
      collectBlockImageSlots(page, block, siteHeroVariant, slots);
    }
  }
  return slots;
}

/** 将比例字符串（如 "16:9" / "4:5"）解析为宽高比数值。 */
function parseAspectRatio(ratio: string): number {
  const m = ratio.match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
  if (!m) return 1.5;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w > 0 && h > 0 ? w / h : 1.5;
}

/** 判断素材是否为已核验实拍位图（严禁生成/合成/未知/受限素材充当真实证据）。 */
function isVerifiedRealInventoryItem(item: MediaInventoryItem): boolean {
  if (/\.svg(?:[?#]|$)/i.test(item.path)) return false;
  if (item.rights === "restricted") return false;
  return (
    item.provenance === "original" ||
    item.provenance === "derived-faithful" ||
    item.provenance === "legacy-verified"
  );
}

/** 判断图片槽位是否要求真实核验实拍证据。 */
function isEvidenceSlot(evidence: MediaSlotEvidence): boolean {
  return (
    evidence === "verified-product" ||
    evidence === "verified-company" ||
    evidence === "verified-case"
  );
}

/** 为指定槽位推导桌面端与移动端目标画幅比例及文字安全区要求。 */
function resolveSlotViewportSpecs(
  slotRef: CompiledImageSlotRef,
  industry: IndustryKind
): { desktop: MediaSlotViewportSpec; mobile: MediaSlotViewportSpec } {
  const explicitRatio =
    slotRef.presentationMediaRatio && slotRef.presentationMediaRatio !== "auto"
      ? slotRef.presentationMediaRatio
      : undefined;

  if (slotRef.blockType === "HeroMetricsBlock") {
    if (slotRef.hasTextOverlay) {
      const safeArea =
        slotRef.presentationVariant === "editorial-fullbleed" ? "bottom" : "left";
      return {
        desktop: { ratio: explicitRatio ?? "16:9", textSafeArea: safeArea },
        mobile: { ratio: "4:5", textSafeArea: "outside" },
      };
    }
    return {
      desktop: { ratio: explicitRatio ?? "4:3", textSafeArea: "outside" },
      mobile: { ratio: "4:5", textSafeArea: "outside" },
    };
  }

  if (
    slotRef.blockType === "ProductShowcaseGridBlock" ||
    slotRef.blockType === "ProductSpecTableBlock"
  ) {
    const productRatio =
      explicitRatio ??
      (industry === "apparel"
        ? "3:4"
        : slotRef.currentMediaRole === "cutout"
          ? "1:1"
          : "4:3");
    return {
      desktop: { ratio: productRatio, textSafeArea: "outside" },
      mobile: { ratio: industry === "apparel" ? "4:5" : "1:1", textSafeArea: "outside" },
    };
  }

  if (slotRef.blockType === "CategoryMatrixBlock") {
    return {
      desktop: {
        ratio: explicitRatio ?? (industry === "apparel" ? "3:4" : "4:3"),
        textSafeArea: slotRef.hasTextOverlay ? "bottom" : "outside",
      },
      mobile: { ratio: "4:3", textSafeArea: "outside" },
    };
  }

  if (
    slotRef.blockType === "FactoryProofGalleryBlock" ||
    slotRef.blockType === "CaseStudiesBlock" ||
    slotRef.blockType === "MediaStoryBlock"
  ) {
    return {
      desktop: {
        ratio: explicitRatio ?? "16:9",
        textSafeArea: slotRef.hasTextOverlay ? "left" : "outside",
      },
      mobile: { ratio: "4:3", textSafeArea: "outside" },
    };
  }

  return {
    desktop: {
      ratio: explicitRatio ?? "4:3",
      textSafeArea: slotRef.hasTextOverlay ? "bottom" : "none",
    },
    mobile: { ratio: "4:3", textSafeArea: "outside" },
  };
}

/** 判断带文字叠加的槽位是否与原图主体发生冲突（触发“先改布局再扩图”原则）。 */
function hasTextSubjectCollision(
  slotRef: CompiledImageSlotRef,
  desktopSpec: MediaSlotViewportSpec,
  asset: MediaInventoryItem
): boolean {
  if (!slotRef.hasTextOverlay) return false;
  if (desktopSpec.textSafeArea === "outside" || desktopSpec.textSafeArea === "none") {
    return false;
  }
  const whitespace = asset.visualAnalysis?.whitespaceSide;
  if (whitespace && whitespace === desktopSpec.textSafeArea) return false;
  if (whitespace === "none") return true;

  const bbox = asset.subjectBBox;
  if (!bbox) return false;
  if (desktopSpec.textSafeArea === "left") return bbox.x < 0.28;
  if (desktopSpec.textSafeArea === "right") return bbox.x + bbox.width > 0.72;
  if (desktopSpec.textSafeArea === "top") return bbox.y < 0.25;
  if (desktopSpec.textSafeArea === "bottom") return bbox.y + bbox.height > 0.75;
  return false;
}

/** 构造缺失真实实拍证据时的结构化客户补拍规格。 */
function buildReshootSpec(slotRef: CompiledImageSlotRef): {
  sku?: string;
  angle: string;
  minWidth: number;
  minHeight: number;
} {
  if (slotRef.evidence === "verified-company") {
    return {
      angle:
        slotRef.blockType === "HeroMetricsBlock"
          ? "wide-workshop-hero-16x9"
          : "wide-facility-production-line",
      minWidth: 1600,
      minHeight: 900,
    };
  }
  if (slotRef.evidence === "verified-case") {
    return {
      angle: "on-site-application-horizontal",
      minWidth: 1400,
      minHeight: 900,
    };
  }
  return {
    ...(slotRef.sku ? { sku: slotRef.sku } : {}),
    angle:
      slotRef.slot === "primary"
        ? "front-three-quarter-clean-lighting"
        : "clean-product-card-view",
    minWidth: 1200,
    minHeight: 900,
  };
}

/**
 * AGT-03 Pass 2：基于试编译站点树与只读素材清单生成 `media-plan.json`。
 * - 严格只读：不修改任何文件，不调用任何付费修图/生图服务；
 * - 保证 100% 槽位决策覆盖率（`decidedSlots === totalSlots`）；
 * - 严禁以生成图或其他 SKU 图片冒充真实产品/工厂/案例证据。
 */
export function buildReadOnlyMediaPlan(
  site: CompiledTenantSite,
  dossier: EnterpriseDossier,
  inventory: MediaInventory,
  generatedAt?: string
): MediaPlan {
  const industry: IndustryKind =
    site.industry ?? dossier.industry ?? detectDossierIndustry(dossier);
  const walkedSlots = walkCompiledImageSlots(site);

  const byPath = new Map<string, MediaInventoryItem>();
  const verifiedBySku = new Map<string, MediaInventoryItem[]>();
  const verifiedCompany: MediaInventoryItem[] = [];
  const verifiedCase: MediaInventoryItem[] = [];

  for (const item of inventory.items) {
    byPath.set(item.path.trim(), item);
    if (!isVerifiedRealInventoryItem(item)) continue;
    if (item.sku) {
      const skuKey = item.sku.trim().toLowerCase();
      const bucket = verifiedBySku.get(skuKey) ?? [];
      bucket.push(item);
      verifiedBySku.set(skuKey, bucket);
    }
    if (item.usage === "company-evidence") verifiedCompany.push(item);
    if (item.usage === "case-evidence") verifiedCase.push(item);
  }

  const productSkuBySlug = new Map<string, string>();
  for (const product of dossier.products) {
    productSkuBySlug.set(product.slug, product.sku?.trim() || product.slug);
  }

  /** 在多个已核验候选素材中优先选择未模糊且清晰度更高的原图，防止模糊缩略图抢占首屏/主图位。 */
  const pickSharpestCandidate = (
    list: readonly MediaInventoryItem[] | undefined
  ): MediaInventoryItem | undefined => {
    if (!list || list.length === 0) return undefined;
    return [...list].sort((a, b) => {
      const aSharp = isBlurrySharpness(a.sharpnessScore) ? 0 : 1;
      const bSharp = isBlurrySharpness(b.sharpnessScore) ? 0 : 1;
      if (bSharp !== aSharp) return bSharp - aSharp;
      const scoreDiff = b.sharpnessScore - a.sharpnessScore;
      if (Math.abs(scoreDiff) > 0.001) return scoreDiff;
      return b.width * b.height - a.width * a.height;
    })[0];
  };

  const findAssetForSlot = (slotRef: CompiledImageSlotRef): MediaInventoryItem | undefined => {
    if (slotRef.currentSrc) {
      const direct = byPath.get(slotRef.currentSrc.trim());
      if (direct) return direct;
    }
    if (slotRef.evidence === "verified-product") {
      const skuLookup = (
        slotRef.sku ??
        (slotRef.productSlug ? productSkuBySlug.get(slotRef.productSlug) : undefined)
      )?.trim().toLowerCase();
      if (skuLookup) {
        return pickSharpestCandidate(verifiedBySku.get(skuLookup));
      }
      return undefined;
    }
    if (slotRef.evidence === "verified-company") {
      if (slotRef.blockType === "HeroMetricsBlock") {
        const landscapes = verifiedCompany.filter((item) => item.orientation === "landscape");
        return pickSharpestCandidate(landscapes) ?? pickSharpestCandidate(verifiedCompany);
      }
      return pickSharpestCandidate(verifiedCompany);
    }
    if (slotRef.evidence === "verified-case") {
      return pickSharpestCandidate(verifiedCase);
    }
    return undefined;
  };

  const planSlots: MediaPlanSlot[] = [];
  const byAction: Record<MediaSlotAction, number> = {
    reuse: 0,
    derive: 0,
    "generate-illustration": 0,
    "adjust-layout": 0,
    "request-reshoot": 0,
    "no-image": 0,
  };

  for (const slotRef of walkedSlots) {
    const { desktop, mobile } = resolveSlotViewportSpecs(slotRef, industry);
    const matched = findAssetForSlot(slotRef);
    const requiresEvidence = isEvidenceSlot(slotRef.evidence);
    const baseChecks = [
      ...(slotRef.sku ? ["sku-match"] : []),
      ...(requiresEvidence ? ["evidence-verified"] : []),
    ];

    let action: MediaSlotAction;
    let sourceAssetId: string | undefined;
    let allowedEdits: string[] = [];
    let fallback: MediaSlotFallback;
    let reviewChecks: string[];
    let reason: string;
    let reshootSpec: MediaPlanSlot["reshootSpec"];

    if (!matched) {
      if (requiresEvidence) {
        if (slotRef.required) {
          action = "request-reshoot";
          fallback = "reshoot-checklist";
          reviewChecks = [...baseChecks, "reshoot-received"];
          reshootSpec = buildReshootSpec(slotRef);
          reason = slotRef.sku
            ? `产品 ${slotRef.sku} 缺少已核验真实实拍图，严禁编造或借用其他型号，已列入补拍清单`
            : "该必需实证槽位缺少已核验真实实拍图，严禁用生成图替代，已列入补拍清单";
        } else {
          action = "no-image";
          fallback = "no-image";
          reviewChecks = ["layout-clean-without-image"];
          reason = "可选实证槽位暂无已核验原图，降级为无图紧凑布局以保持事实真实性";
        }
      } else if (slotRef.required) {
        action = "generate-illustration";
        allowedEdits = ["generate-decoration"];
        fallback = "no-image";
        reviewChecks = ["illustration-labeled", "not-counted-as-evidence"];
        reason = "该槽位为非实证装饰/示意位，可生成品牌风格示意图并强制标注“示意图”";
      } else {
        action = "no-image";
        fallback = "no-image";
        reviewChecks = ["layout-clean-without-image"];
        reason = "可选装饰槽位无现成素材，保持无图留白布局避免视觉冗余";
      }
    } else if (requiresEvidence && !isVerifiedRealInventoryItem(matched)) {
      if (slotRef.required) {
        action = "request-reshoot";
        fallback = "reshoot-checklist";
        reviewChecks = [...baseChecks, "reshoot-received"];
        reshootSpec = buildReshootSpec(slotRef);
        reason = `当前关联素材（${matched.assetId}, provenance=${matched.provenance}）非已核验实拍原件，不可充当真实证据，需补拍`;
      } else {
        action = "no-image";
        fallback = "no-image";
        reviewChecks = ["layout-clean-without-image", "not-counted-as-evidence"];
        reason = `当前关联素材（${matched.assetId}）非已核验实拍，可选槽位改用无图布局`;
      }
    } else if (matched.provenance === "generated" || matched.provenance === "composite") {
      action = "reuse";
      sourceAssetId = matched.assetId;
      allowedEdits = [];
      fallback = "fit-contain";
      reviewChecks = ["illustration-labeled", "not-counted-as-evidence"];
      reason = `复用既有示意图/装饰素材（${matched.assetId}），保留“示意图”标注且不计入实拍数`;
    } else {
      sourceAssetId = matched.assetId;
      const srcRatio = matched.height > 0 ? matched.width / matched.height : 1.5;
      const targetRatio = parseAspectRatio(desktop.ratio);
      const aspectDelta = Math.abs(srcRatio - targetRatio) / Math.max(0.1, targetRatio);
      const needsResponsiveCrop =
        aspectDelta > 0.12 ||
        matched.width > 1600 ||
        slotRef.slot === "primary" ||
        slotRef.slot === "slide" ||
        !/\.webp$/i.test(matched.path);

      if (hasTextSubjectCollision(slotRef, desktop, matched)) {
        action = "adjust-layout";
        allowedEdits = ["crop", "resize", "compress"];
        fallback = "split-layout";
        reviewChecks = [...baseChecks, "subject-visible", "title-clear"];
        reason = `素材 ${matched.assetId} 主体落入标题叠加区，按“先改布局再扩图”原则切换分栏或外置标题后再做保真适配`;
      } else if (needsResponsiveCrop) {
        action = "derive";
        allowedEdits = ["crop", "resize", "compress"];
        fallback = slotRef.hasTextOverlay ? "split-layout" : "fit-contain";
        reviewChecks = [
          ...baseChecks,
          "subject-visible",
          ...(slotRef.hasTextOverlay ? ["title-clear"] : ["aspect-preserved"]),
        ];
        reason = `对已核验原图 ${matched.assetId}（${matched.width}×${matched.height}）执行本地只读派生，生成桌面（${desktop.ratio}）与手机（${mobile.ratio}）保真版本`;
      } else {
        action = "reuse";
        allowedEdits = [];
        fallback = "fit-contain";
        reviewChecks = [...baseChecks, "subject-visible"];
        reason = `已核验原图 ${matched.assetId} 分辨率与目标画幅（${desktop.ratio}）一致，直接保真复用`;
      }
      if (
        (slotRef.blockType === "HeroMetricsBlock" ||
          slotRef.slot === "primary" ||
          slotRef.slot === "slide") &&
        isBlurrySharpness(matched.sharpnessScore)
      ) {
        reviewChecks = [...reviewChecks, "blurry-thumbnail-warning"];
        reason = `${reason}（清晰度告警：拉普拉斯评分 ${matched.sharpnessScore.toFixed(2)} 偏低，建议替换高清实拍图）`;
      }
    }

    byAction[action] += 1;
    planSlots.push({
      page: slotRef.page,
      route: slotRef.route,
      blockId: slotRef.blockId,
      ...(slotRef.itemKey ? { itemKey: slotRef.itemKey } : {}),
      slot: slotRef.slot,
      purpose: slotRef.purpose,
      evidence: slotRef.evidence,
      required: slotRef.required,
      ...(sourceAssetId ? { sourceAssetId } : {}),
      desktop,
      mobile,
      action,
      allowedEdits,
      fallback,
      reviewChecks: [...new Set(reviewChecks)],
      reason,
      ...(reshootSpec ? { reshootSpec } : {}),
    });
  }

  const totalSlots = planSlots.length;
  const decidedSlots = planSlots.length;
  const coverageRate = totalSlots === 0 ? 1 : Number((decidedSlots / totalSlots).toFixed(4));

  return MediaPlanSchema.parse({
    schema_version: 1,
    tenant_id: site.tenantId || dossier.tenantId,
    generated_at: generatedAt ?? new Date().toISOString(),
    slots: planSlots,
    summary: {
      totalSlots,
      decidedSlots,
      coverageRate,
      byAction,
      reshootCount: byAction["request-reshoot"],
    },
  });
}

/** 将校验通过的 `media-inventory.json` 原子写入构建目录。 */
export function writeMediaInventoryArtifact(
  buildDir: string,
  inventory: MediaInventory
): string {
  const validated = MediaInventorySchema.parse(inventory);
  const filePath = join(buildDir, MEDIA_INVENTORY_ARTIFACT_FILE);
  writeJson(filePath, validated);
  return filePath;
}

/** 将校验通过的 `media-plan.json` 原子写入构建目录。 */
export function writeMediaPlanArtifact(
  buildDir: string,
  plan: MediaPlan
): string {
  const validated = MediaPlanSchema.parse(plan);
  const filePath = join(buildDir, MEDIA_PLAN_ARTIFACT_FILE);
  writeJson(filePath, validated);
  return filePath;
}
