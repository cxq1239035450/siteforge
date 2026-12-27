/**
 * @file 租户已核验媒体资产池与截图校验工具：扫描工作区实拍位图、关联 dossier 角色元数据并校验 WebP 视觉参考图。
 */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import type { SiteMediaAssetItem } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { LIVE_PREVIEW_RUN_ID } from "./build-preview";
import { liveDirectory } from "./release-store";

export type { SiteMediaAssetItem };

const SAFE_SITE_SLUG_RE = /^[a-z0-9-]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRICT_BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const WEBP_DATA_URI_PREFIX_RE = /^data:image\/webp;base64,/i;

/** 未发布站点或新提取 PDF 原图的受鉴权预览作用域标识。 */
export const RAW_PREVIEW_RUN_ID = "raw";

/** 仅允许常规安全文件名与位图扩展名，禁止 SVG 与路径穿越字符。 */
export const VERIFIED_MEDIA_FILENAME_RE = /^[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i;

/** 媒体资产在企业档案中的语义角色分类。 */
export type SiteMediaSourceRole = SiteMediaAssetItem["source_role"];

/** WebP 视觉截图校验结果。 */
export type WebpVerifyResult =
  | { ok: true; buffer: Buffer }
  | { ok: false; error: string };

interface PixelDimensions {
  width: number;
  height: number;
}

interface DossierMediaMeta {
  source_role: SiteMediaSourceRole;
  label?: string;
  related_sku?: string;
  width?: number;
  height?: number;
}

const ROLE_ORDER: Record<SiteMediaSourceRole, number> = {
  hero: 0,
  factory: 1,
  product: 2,
  raw: 3,
};

const ROLE_PRIORITY: Record<SiteMediaSourceRole, number> = {
  hero: 3,
  factory: 2,
  product: 1,
  raw: 0,
};

/** 校验预览引用标识是否为 `"live"`、`"raw"` 或标准 UUID。 */
export function isValidPreviewRef(ref: string | null | undefined): ref is string {
  return Boolean(
    ref && (ref === LIVE_PREVIEW_RUN_ID || ref === RAW_PREVIEW_RUN_ID || UUID_RE.test(ref))
  );
}

/** 解析 PNG 文件头 IHDR 块中的像素宽高。 */
function readPngDimensions(buf: Buffer): PixelDimensions | null {
  if (
    buf.length < 24 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a ||
    buf.toString("ascii", 12, 16) !== "IHDR"
  ) {
    return null;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** 判断 JPEG 标记字节是否为携带图像宽高的 SOF 帧头。 */
function isJpegSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

/** 解析 JPEG 帧头 SOF 段的像素宽高。 */
function readJpegDimensions(buf: Buffer): PixelDimensions | null {
  if (buf.length < 11 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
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
    if (isJpegSofMarker(marker)) {
      if (segLen < 7) return null;
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    offset += segLen;
  }
  return null;
}

/** 解析 WebP 容器内 VP8 / VP8L / VP8X 块头的像素宽高。 */
function readWebpDimensions(buf: Buffer): PixelDimensions | null {
  if (
    buf.length < 25 ||
    buf.toString("ascii", 0, 4) !== "RIFF" ||
    buf.toString("ascii", 8, 12) !== "WEBP"
  ) {
    return null;
  }
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8 " && buf.length >= 30) {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    if (buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === "VP8X" && buf.length >= 30) {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

/** 以纯 Node 二进制头解析读取位图真实像素尺寸，不依赖外部原生图形库。 */
function readImageDimensionsFromFile(filePath: string): PixelDimensions | null {
  let buf: Buffer;
  try {
    buf = readFileSync(filePath);
  } catch {
    return null;
  }
  const ext = extname(filePath).toLowerCase();
  if (ext === ".png") {
    return readPngDimensions(buf) ?? readJpegDimensions(buf) ?? readWebpDimensions(buf);
  }
  if (ext === ".webp") {
    return readWebpDimensions(buf) ?? readPngDimensions(buf) ?? readJpegDimensions(buf);
  }
  return readJpegDimensions(buf) ?? readPngDimensions(buf) ?? readWebpDimensions(buf);
}

/** 安全判断未知值是否为普通对象记录。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 从多语种文案字典提取最适合后台展示的标签文本。 */
function pickLocalizedText(value: unknown, defaultLocale: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const preferred = [value.zh, value[defaultLocale], value.en];
  for (const candidate of preferred) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  for (const candidate of Object.values(value)) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return undefined;
}

/** 提取非空修剪字符串。 */
function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** 提取正整数像素尺寸。 */
function positiveInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : undefined;
}

/** 将媒体条目规范化合并进 dossier 元数据索引，高优先级角色不被低优先级覆盖。 */
function upsertDossierMeta(
  map: Map<string, DossierMediaMeta>,
  rawPath: unknown,
  incoming: DossierMediaMeta
): void {
  const path = nonEmptyString(rawPath);
  if (!path || !path.startsWith("/media/")) return;
  const existing = map.get(path);
  if (!existing) {
    map.set(path, incoming);
    return;
  }
  const promote = ROLE_PRIORITY[incoming.source_role] > ROLE_PRIORITY[existing.source_role];
  map.set(path, {
    source_role: promote ? incoming.source_role : existing.source_role,
    label: promote ? (incoming.label ?? existing.label) : (existing.label ?? incoming.label),
    related_sku: existing.related_sku ?? incoming.related_sku,
    width: existing.width ?? incoming.width,
    height: existing.height ?? incoming.height,
  });
}

/** 解析企业档案中的首屏、工厂图集、产品实拍与案例/故事媒体角色元数据。 */
function readDossierMediaMetadata(dossierFile: string): Map<string, DossierMediaMeta> {
  const map = new Map<string, DossierMediaMeta>();
  if (!existsSync(dossierFile)) return map;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(dossierFile, "utf8"));
  } catch {
    return map;
  }
  if (!isRecord(parsed)) return map;

  const defaultLocale = nonEmptyString(parsed.defaultLocale) ?? "en";

  if (isRecord(parsed.heroMedia)) {
    upsertDossierMeta(map, parsed.heroMedia.path, {
      source_role: "hero",
      label: pickLocalizedText(parsed.heroMedia.alt, defaultLocale) ?? "首屏主视觉图",
      width: positiveInt(parsed.heroMedia.width),
      height: positiveInt(parsed.heroMedia.height),
    });
  }

  const factorySources: unknown[] = [];
  if (Array.isArray(parsed.factoryMedia)) factorySources.push(...parsed.factoryMedia);
  if (Array.isArray(parsed.factoryGallery)) factorySources.push(...parsed.factoryGallery);
  for (const item of factorySources) {
    if (!isRecord(item)) continue;
    upsertDossierMeta(map, item.path, {
      source_role: "factory",
      label: pickLocalizedText(item.alt, defaultLocale) ?? "工厂实景图",
      width: positiveInt(item.width),
      height: positiveInt(item.height),
    });
  }

  if (Array.isArray(parsed.products)) {
    for (const product of parsed.products) {
      if (!isRecord(product)) continue;
      const sku = nonEmptyString(product.sku) ?? nonEmptyString(product.slug);
      const productName = pickLocalizedText(product.names, defaultLocale);
      const assetList: unknown[] = [];
      if (Array.isArray(product.mediaAssets)) assetList.push(...product.mediaAssets);
      if (Array.isArray(product.images)) assetList.push(...product.images);
      for (const asset of assetList) {
        if (typeof asset === "string") {
          upsertDossierMeta(map, asset, {
            source_role: "product",
            label: productName ?? sku ?? "产品实拍图",
            ...(sku ? { related_sku: sku } : {}),
          });
          continue;
        }
        if (!isRecord(asset)) continue;
        upsertDossierMeta(map, asset.path, {
          source_role: "product",
          label: productName ?? pickLocalizedText(asset.alt, defaultLocale) ?? sku ?? "产品实拍图",
          ...(sku ? { related_sku: sku } : {}),
          width: positiveInt(asset.width),
          height: positiveInt(asset.height),
        });
      }
    }
  }

  for (const key of ["caseStudies", "stories"] as const) {
    const entries = parsed[key];
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!isRecord(entry) || !isRecord(entry.image)) continue;
      upsertDossierMeta(map, entry.image.path, {
        source_role: "raw",
        label:
          pickLocalizedText(entry.title, defaultLocale) ??
          pickLocalizedText(entry.image.alt, defaultLocale),
        width: positiveInt(entry.image.width),
        height: positiveInt(entry.image.height),
      });
    }
  }

  return map;
}

/** 扫描租户工作区与已发布媒体目录，去重并严格过滤符号链接、非法扩展名与路径穿越。 */
function collectVerifiedMediaFiles(
  root: string,
  slug: string
): Map<string, { filename: string; absolutePath: string }> {
  const discovered = new Map<string, { filename: string; absolutePath: string }>();
  if (!SAFE_SITE_SLUG_RE.test(slug)) return discovered;

  const paths = resolveTenantWorkspacePaths(root, slug);
  const dirs: string[] = [paths.rawMediaDir];
  try {
    const liveDir = liveDirectory(root, slug);
    if (liveDir) dirs.push(join(liveDir, "public", "media"));
  } catch {
    // 发布指针异常时仍安全回退扫描本地工作区核验媒体目录。
  }
  dirs.push(paths.sitePublicMediaDir);

  const visitedDirs = new Set<string>();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    let realBaseDir: string;
    try {
      realBaseDir = realpathSync(dir);
    } catch {
      continue;
    }
    if (visitedDirs.has(realBaseDir)) continue;
    visitedDirs.add(realBaseDir);

    const resolvedBaseDir = resolve(dir);
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name)
      );
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink() || !VERIFIED_MEDIA_FILENAME_RE.test(entry.name)) continue;
      const webPath = `/media/${entry.name}`;
      if (discovered.has(webPath)) continue;

      const resolvedFile = resolve(resolvedBaseDir, entry.name);
      if (!resolvedFile.startsWith(resolvedBaseDir + sep)) continue;
      try {
        const stat = lstatSync(resolvedFile);
        if (stat.isSymbolicLink() || !stat.isFile()) continue;
        const realFile = realpathSync(resolvedFile);
        if (!realFile.startsWith(realBaseDir + sep)) continue;
        discovered.set(webPath, { filename: entry.name, absolutePath: realFile });
      } catch {
        continue;
      }
    }
  }

  return discovered;
}

/** 列出指定租户全部已核验 `/media/*` 实拍图片路径集合，供保存与 AI 局部改版白名单校验复用。 */
export async function listVerifiedSiteMediaPaths(
  root: string,
  slug: string
): Promise<Set<string>> {
  return new Set(collectVerifiedMediaFiles(root, slug).keys());
}

/** 扫描并组装指定租户的已核验媒体资产池（含真实宽高、宽高比、档案角色标签与预览地址）。 */
export async function listVerifiedSiteMedia(
  root: string,
  slug: string,
  previewRef?: string | null
): Promise<SiteMediaAssetItem[]> {
  if (!SAFE_SITE_SLUG_RE.test(slug)) return [];

  const paths = resolveTenantWorkspacePaths(root, slug);
  const discovered = collectVerifiedMediaFiles(root, slug);
  const metaMap = readDossierMediaMetadata(paths.dossierFile);
  const effectivePreviewRef = isValidPreviewRef(previewRef) ? previewRef : RAW_PREVIEW_RUN_ID;

  const items: SiteMediaAssetItem[] = [];
  for (const [webPath, fileInfo] of discovered.entries()) {
    const meta = metaMap.get(webPath);
    const dim = readImageDimensionsFromFile(fileInfo.absolutePath);
    const width = dim?.width ?? meta?.width ?? 0;
    const height = dim?.height ?? meta?.height ?? 0;
    const aspectRatio =
      width > 0 && height > 0 ? Math.round((width / height) * 1000) / 1000 : 0;
    const previewUrl = `/preview/${slug}/${effectivePreviewRef}/media/${fileInfo.filename}`;

    items.push({
      path: webPath,
      preview_url: previewUrl,
      width,
      height,
      aspect_ratio: aspectRatio,
      source_role: meta?.source_role ?? "raw",
      label: meta?.label ?? fileInfo.filename,
      ...(meta?.related_sku ? { related_sku: meta.related_sku } : {}),
    });
  }

  items.sort((a, b) => {
    const roleDiff = ROLE_ORDER[a.source_role] - ROLE_ORDER[b.source_role];
    return roleDiff !== 0 ? roleDiff : a.path.localeCompare(b.path);
  });

  return items;
}

/** 严格校验 Base64 编码的 WebP 视觉截图（校验编码语法、RIFF/WEBP 魔数与解码体积上限）。 */
export function verifyWebpBuffer(
  base64: string,
  maxBytes = 400 * 1024
): WebpVerifyResult {
  if (typeof base64 !== "string") {
    return { ok: false, error: "视觉截图格式无效，需提供 Base64 字符串" };
  }
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    return { ok: false, error: "截图体积上限配置无效" };
  }

  let normalized = base64.trim();
  if (normalized.startsWith("data:")) {
    if (!WEBP_DATA_URI_PREFIX_RE.test(normalized)) {
      return { ok: false, error: "仅支持 image/webp 格式的视觉参考图" };
    }
    normalized = normalized.replace(WEBP_DATA_URI_PREFIX_RE, "");
  }
  normalized = normalized.replace(/[\r\n]+/g, "");

  if (!normalized) {
    return { ok: false, error: "视觉截图内容为空" };
  }

  const maxBase64Length = Math.ceil(maxBytes / 3) * 4 + 4;
  if (normalized.length > maxBase64Length) {
    return {
      ok: false,
      error: `视觉截图体积超过上限（最大 ${Math.floor(maxBytes / 1024)}KB）`,
    };
  }

  if (normalized.length % 4 !== 0 || !STRICT_BASE64_RE.test(normalized)) {
    return { ok: false, error: "视觉截图 Base64 编码格式无效" };
  }

  const buffer = Buffer.from(normalized, "base64");
  if (buffer.length < 12) {
    return { ok: false, error: "视觉截图文件头不完整，非有效 WebP 图片" };
  }
  if (buffer.length > maxBytes) {
    return {
      ok: false,
      error: `视觉截图解码体积超过上限（最大 ${Math.floor(maxBytes / 1024)}KB）`,
    };
  }
  if (
    buffer.toString("ascii", 0, 4) !== "RIFF" ||
    buffer.toString("ascii", 8, 12) !== "WEBP"
  ) {
    return { ok: false, error: "视觉截图文件头校验失败，仅允许标准 WebP 图片" };
  }

  return { ok: true, buffer };
}
