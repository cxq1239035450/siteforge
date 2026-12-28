/**
 * @file 建站资料内嵌视觉媒体提取与自动配对
 * @description 从上传的 PDF 画册（提取 JPEG、Flate 包裹的 JPEG 与 RGB 位图并映射所在页码）、Word (.docx word/media/*) 及独立图片中提取高清产品与工厂实景图，
 * 写入工作区 raw-media（编译时同步至 site/public/media/），并按原文来源页码自动关联至首屏、产品卡片与工厂图集。
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { deflateSync, inflateSync } from "node:zlib";
import {
  MediaProfileSchema,
  MediaSubjectBBoxSchema,
  getMediaOriginKey,
  isVerifiedRealPhoto,
  resolveMediaProvenance,
  type EnterpriseDossier,
  type IndustryKind,
  type MediaAsset,
  type MediaProfile,
  type MediaRole,
  type MediaSubjectBBox,
  type MediaUsage,
} from "@siteforge/contracts";
import { detectDossierIndustry } from "@siteforge/generator";
import { listZipEntries, readZipEntry } from "./zip-archive";

const MAX_EXTRACTED_IMAGES = 24;
const MAX_SINGLE_IMAGE_BYTES = 8 * 1024 * 1024;
const MIN_IMAGE_BYTES = 5 * 1024;
const MIN_WIDTH = 220;
const MIN_HEIGHT = 150;

export interface ExtractedMediaCandidate {
  sha256: string;
  ext: ".jpg" | ".png" | ".webp";
  width: number;
  height: number;
  buffer: Buffer;
  sourceDoc: string;
  page?: number;
  /** PDF 内图片的间接对象号，用于与页面排版中的图片引用对应。 */
  objectId?: number;
}

interface ImageDimensions {
  width: number;
  height: number;
  channels: number;
}

/** 解析 JPEG SOF0/SOF1/SOF2 帧头获取像素宽高与颜色通道数，剔除浏览器易反色的 4 通道 CMYK 图。 */
export function inspectJpegDimensions(buf: Buffer): ImageDimensions | null {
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

/** 解析 PNG IHDR 块获取像素宽高。 */
export function inspectPngDimensions(buf: Buffer): ImageDimensions | null {
  if (
    buf.length < 24 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  ) {
    return null;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height, channels: 4 } : null;
}

/** 解析 WebP VP8 / VP8L / VP8X 头部获取像素宽高。 */
export function inspectWebpDimensions(buf: Buffer): ImageDimensions | null {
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

/** 判断图片尺寸与长宽比是否适合作为产品或工厂展示图（过滤细长分割线、小图标与二维码小图）。 */
function isUsableShowcaseImage(dim: ImageDimensions | null, byteLength: number): dim is ImageDimensions {
  if (!dim || byteLength < MIN_IMAGE_BYTES || byteLength > MAX_SINGLE_IMAGE_BYTES) return false;
  if (dim.channels !== 1 && dim.channels !== 3 && dim.channels !== 4) return false;
  if (dim.width < MIN_WIDTH || dim.height < MIN_HEIGHT) return false;
  const ratio = dim.width / dim.height;
  // 全身服装图常为 1:3，保留有足够横向细节的竖版素材，仍排除窄条和长截图。
  const portrait = dim.width >= 400 && dim.height >= 1000 && ratio >= 1 / 3;
  if ((ratio < 0.38 && !portrait) || ratio > 3.6) return false;
  // 极小正方图且体积很小通常是二维码或小徽标
  if (Math.abs(ratio - 1) < 0.06 && dim.width <= 320 && byteLength < 22 * 1024) return false;
  return true;
}

/** 判断图片缓冲区是否为清晰可用的产品/工厂展示位图（支持 .jpg/.jpeg/.png/.webp）。 */
export function isUsableRasterBuffer(ext: string, buf: Buffer): boolean {
  const lower = ext.toLowerCase();
  const dim =
    lower === ".png"
      ? inspectPngDimensions(buf)
      : lower === ".webp"
        ? inspectWebpDimensions(buf)
        : lower === ".jpg" || lower === ".jpeg"
          ? inspectJpegDimensions(buf)
          : null;
  return isUsableShowcaseImage(dim, buf.length);
}

/** 建立 PDF 间接对象号到首次引用页码的近似映射，便于把画册某页的图片配给同页抽取的产品。 */
function mapPdfObjectPages(latin1: string): Map<number, number> {
  const pageObjects: Array<{ dict: string; resourcesRef?: number }> = [];
  const objMap = new Map<number, string>();
  const objRe = /(\d+)\s+0\s+obj\b([\s\S]*?)endobj/g;
  let match: RegExpExecArray | null;
  while ((match = objRe.exec(latin1)) !== null) {
    const id = Number(match[1]);
    const streamAt = match[2].indexOf("stream");
    // 版式复杂的页面字典可达数万字符，/Type /Page 常位于末尾，不能按固定长度截断。
    const head = (streamAt >= 0 ? match[2].slice(0, streamAt) : match[2]).slice(0, 200_000);
    objMap.set(id, head);
    if (/\/Type\s*\/Page\b(?!s)/.test(head)) {
      const resRef = head.match(/\/Resources\s+(\d+)\s+0\s+R/);
      pageObjects.push({ dict: head, resourcesRef: resRef ? Number(resRef[1]) : undefined });
    }
  }
  const imageObjToPage = new Map<number, number>();
  pageObjects.forEach((page, idx) => {
    const pageNo = idx + 1;
    const combined = page.dict + (page.resourcesRef ? "\n" + (objMap.get(page.resourcesRef) ?? "") : "");
    const xobjRef = combined.match(/\/XObject\s+(\d+)\s+0\s+R/);
    const scope = combined + (xobjRef ? "\n" + (objMap.get(Number(xobjRef[1])) ?? "") : "");
    const refRe = /(\d+)\s+0\s+R/g;
    let refMatch: RegExpExecArray | null;
    while ((refMatch = refRe.exec(scope)) !== null) {
      const target = Number(refMatch[1]);
      if (!imageObjToPage.has(target)) imageObjToPage.set(target, pageNo);
    }
  });
  return imageObjToPage;
}

/** 单份 PDF 最多抽取的候选图数量，画册常见 40–100 款，过低会截断后半本的款式图。 */
const MAX_PDF_IMAGES = 160;
/** 纯 Flate 位图解压后的像素字节上限，防止异常尺寸耗尽内存。 */
const MAX_RAW_PIXEL_BYTES = 48 * 1024 * 1024;
const FLAT_IMAGE_COMPRESSION_RATIO = 8;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** 将 PDF 中 8 位 RGB 的 Flate 位图封装为 PNG；带 PNG 预测器的数据流可直接作为 IDAT。 */
function encodePdfRgbAsPng(width: number, height: number, stream: Buffer, pngPredicted: boolean): Buffer | null {
  const rowBytes = width * 3;
  let idat: Buffer;
  if (pngPredicted) {
    idat = stream;
  } else {
    let raw: Buffer;
    try {
      raw = inflateSync(stream, { maxOutputLength: MAX_RAW_PIXEL_BYTES });
    } catch {
      return null;
    }
    if (raw.length < rowBytes * height) return null;
    const rows = Buffer.alloc((rowBytes + 1) * height);
    for (let y = 0; y < height; y += 1) raw.copy(rows, y * (rowBytes + 1) + 1, y * rowBytes, (y + 1) * rowBytes);
    idat = deflateSync(rows);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * 从 PDF 二进制流提取内嵌图片并标记页码：支持 /DCTDecode JPEG、Flate 再包一层的 JPEG，
 * 以及无透明遮罩的 8 位 RGB Flate 位图（转为 PNG）。JPX 与灰度遮罩通道不提取。
 */
export function extractImagesFromPdfBuffer(sourceDoc: string, buf: Buffer): ExtractedMediaCandidate[] {
  const latin1 = buf.toString("latin1");
  const pageMap = mapPdfObjectPages(latin1);
  const results: ExtractedMediaCandidate[] = [];
  const objRe = /(\d+)\s+0\s+obj\s*<</g;
  let match: RegExpExecArray | null;
  while ((match = objRe.exec(latin1)) !== null && results.length < MAX_PDF_IMAGES) {
    const dictStart = match.index + match[0].length;
    const streamIdx = latin1.indexOf("stream", dictStart);
    if (streamIdx < 0) break;
    const dict = latin1.slice(dictStart, streamIdx);
    if (/endobj/.test(dict)) continue;
    if (dict.length > 4000 || !/\/Subtype\s*\/Image\b/.test(dict)) {
      const skip = latin1.indexOf("endstream", streamIdx);
      if (skip > 0) objRe.lastIndex = skip;
      continue;
    }
    const filterMatch = dict.match(/\/Filter\s*(\/\w+|\[[^\]]*\])/);
    const filters = filterMatch ? [...filterMatch[1].matchAll(/\/(\w+)/g)].map((m) => m[1]) : [];
    let start = streamIdx + 6;
    if (buf[start] === 0x0d) start += 1;
    if (buf[start] === 0x0a) start += 1;
    const declared = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
    let end = declared ? start + Number(declared[1]) : -1;
    if (end < 0 || end > buf.length || !/^\s*endstream/.test(latin1.slice(end, end + 12))) {
      end = latin1.indexOf("endstream", start);
      while (end > start && (buf[end - 1] === 0x0a || buf[end - 1] === 0x0d)) end -= 1;
    }
    if (end <= start) continue;
    objRe.lastIndex = end;
    const stream = buf.subarray(start, end);
    const objectId = Number(match[1]);

    let image: Buffer | null = null;
    let ext: ".jpg" | ".png" = ".jpg";
    let dim: ImageDimensions | null = null;
    // 带软遮罩的图是抠图素材（logo、透明底商品），丢掉透明通道后背景会变黑，不适合直接展示。
    const masked = /\/SMask\s+\d+\s+\d+\s+R/.test(dict);
    if (filters.length === 1 && filters[0] === "DCTDecode") {
      image = Buffer.from(stream);
    } else if (masked) {
      continue;
    } else if (filters.length === 2 && filters[0] === "FlateDecode" && filters[1] === "DCTDecode") {
      try {
        image = inflateSync(stream, { maxOutputLength: MAX_SINGLE_IMAGE_BYTES });
      } catch {
        image = null;
      }
    } else if (filters.length === 1 && filters[0] === "FlateDecode") {
      const width = Number(dict.match(/\/Width\s+(\d+)/)?.[1] ?? 0);
      const height = Number(dict.match(/\/Height\s+(\d+)/)?.[1] ?? 0);
      const predictor = Number(dict.match(/\/Predictor\s+(\d+)/)?.[1] ?? 1);
      const rgb = /\/ColorSpace\s*\/DeviceRGB\b/.test(dict) && /\/BitsPerComponent\s+8\b/.test(dict);
      if (rgb && width > 0 && height > 0 && width * height * 3 <= MAX_RAW_PIXEL_BYTES &&
          (predictor === 1 || predictor >= 10)) {
        image = encodePdfRgbAsPng(width, height, stream, predictor >= 10);
        ext = ".png";
        // 实拍图压缩比通常在 5 倍以内，渐变底板与纯色装饰图可达 20 倍以上。
        if (image && (width * height * 3) / image.length > FLAT_IMAGE_COMPRESSION_RATIO) image = null;
        if (image) dim = { width, height, channels: 3 };
      }
    }
    if (!image) continue;
    if (ext === ".jpg") dim = inspectJpegDimensions(image);
    // PDF 中单通道灰度图多为软遮罩 (SMask)，仅保留 3 通道彩色实拍图
    if (!dim || dim.channels !== 3 || !isUsableShowcaseImage(dim, image.length)) continue;
    results.push({
      sha256: createHash("sha256").update(image).digest("hex"),
      ext,
      width: dim.width,
      height: dim.height,
      buffer: image,
      sourceDoc,
      page: pageMap.get(objectId),
      objectId,
    });
  }
  return results;
}
/** 从 Word (.docx) 压缩包内的 word/media/* 提取内嵌图片。 */
export function extractImagesFromDocxBuffer(sourceDoc: string, buf: Buffer): ExtractedMediaCandidate[] {
  const results: ExtractedMediaCandidate[] = [];
  let entries;
  try {
    entries = listZipEntries(buf, 600);
  } catch {
    return [];
  }
  for (const entry of entries) {
    if (entry.isDirectory || entry.encrypted || !/^word\/media\//i.test(entry.path)) continue;
    if (entry.uncompressedSize < MIN_IMAGE_BYTES || entry.uncompressedSize > MAX_SINGLE_IMAGE_BYTES) continue;
    const ext = extname(entry.path).toLowerCase();
    if (ext !== ".jpg" && ext !== ".jpeg" && ext !== ".png" && ext !== ".webp") continue;
    let data: Buffer;
    try {
      data = readZipEntry(buf, entry, MAX_SINGLE_IMAGE_BYTES);
    } catch {
      continue;
    }
    const dim =
      ext === ".png"
        ? inspectPngDimensions(data)
        : ext === ".webp"
          ? inspectWebpDimensions(data)
          : inspectJpegDimensions(data);
    if (!isUsableShowcaseImage(dim, data.length)) continue;
    results.push({
      sha256: createHash("sha256").update(data).digest("hex"),
      ext: ext === ".jpeg" ? ".jpg" : (ext as ".jpg" | ".png" | ".webp"),
      width: dim.width,
      height: dim.height,
      buffer: data,
      sourceDoc,
    });
    if (results.length >= MAX_EXTRACTED_IMAGES) break;
  }
  return results;
}

/** 解析来源字符串中的「文件名」与可选「#p页码」。 */
function parseSourceAnchor(ref: string | undefined): Array<{ doc: string; page?: number }> {
  if (!ref) return [];
  return ref
    .split(/,\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = part.match(/^(.+?)(?:#p(\d+)|#L\d+)?$/i);
      return { doc: m?.[1]?.trim() ?? part, page: m?.[2] ? Number(m[2]) : undefined };
    });
}

/**
 * 扫描资料目录（暂存上传目录或工作区 raw/materials）中的 PDF、DOCX 与独立图片，
 * 将精选高清图落盘至 rawMediaDir，并按来源页码为 dossier 自动补齐首屏图、工厂实景图与产品展示图。
 */
export function enrichDossierWithMaterialMedia(params: {
  dossier: EnterpriseDossier;
  sourceDirs: string[];
  rawMediaDir: string;
}): { extractedCount: number } {
  const { dossier, sourceDirs, rawMediaDir } = params;
  const seenHashes = new Set<string>();
  const candidates: ExtractedMediaCandidate[] = [];

  for (const dir of sourceDirs) {
    if (!dir || !existsSync(dir)) continue;
    for (const fileName of readdirSync(dir).sort()) {
      if (fileName.startsWith(".")) continue;
      const ext = extname(fileName).toLowerCase();
      const fullPath = join(dir, fileName);
      let buf: Buffer;
      try {
        buf = readFileSync(fullPath);
      } catch {
        continue;
      }
      let extracted: ExtractedMediaCandidate[] = [];
      if (ext === ".pdf") {
        extracted = extractImagesFromPdfBuffer(fileName, buf);
      } else if (ext === ".docx") {
        extracted = extractImagesFromDocxBuffer(fileName, buf);
      } else if (ext === ".jpg" || ext === ".jpeg" || ext === ".png" || ext === ".webp") {
        const dim =
          ext === ".png"
            ? inspectPngDimensions(buf)
            : ext === ".webp"
              ? inspectWebpDimensions(buf)
              : inspectJpegDimensions(buf);
        if (isUsableShowcaseImage(dim, buf.length)) {
          extracted = [
            {
              sha256: createHash("sha256").update(buf).digest("hex"),
              ext: ext === ".jpeg" ? ".jpg" : (ext as ".jpg" | ".png" | ".webp"),
              width: dim.width,
              height: dim.height,
              buffer: buf,
              sourceDoc: fileName,
            },
          ];
        }
      }
      for (const item of extracted) {
        if (seenHashes.has(item.sha256)) continue;
        seenHashes.add(item.sha256);
        candidates.push(item);
      }
    }
  }

  if (!candidates.length) return { extractedCount: 0 };

  // 预先定位与产品 SKU 精确同名或唯一同页匹配的图片，确保单品实拍图不被 24 张通用大图上限截断
  const preAnchors = dossier.products.map((product) =>
    [
      ...parseSourceAnchor(product.verifiedSource),
      ...product.specs.flatMap((spec) => parseSourceAnchor(spec.verifiedSource)),
    ].filter((a) => a.page !== undefined)
  );
  const preMatches = dossier.products.map((product, index) => {
    const tokens = [product.sku, product.slug]
      .map((v) => v?.trim().toLowerCase())
      .filter(Boolean);
    const exact = candidates.filter(
      (image) =>
        /\.(?:jpe?g|png|webp)$/i.test(image.sourceDoc) &&
        tokens.includes(image.sourceDoc.replace(/\.[^.]+$/, "").toLowerCase())
    );
    if (exact.length) return exact;
    return candidates.filter((image) =>
      preAnchors[index].some(
        (a) =>
          a.doc === image.sourceDoc &&
          a.page === image.page &&
          preAnchors.filter((refs) => refs.some((r) => r.doc === a.doc && r.page === a.page))
            .length === 1
      )
    );
  });
  const priorityShas = new Set<string>();
  for (const group of preMatches) {
    if (group.length === 1) priorityShas.add(group[0].sha256);
  }
  for (const img of candidates) {
    if (
      img.width >= img.height &&
      /工厂|车间|产线|样品间|factory|workshop/i.test(img.sourceDoc)
    ) {
      priorityShas.add(img.sha256);
    }
  }

  const priorityCandidates = candidates.filter((c) => priorityShas.has(c.sha256)).slice(0, 180);
  const generalCandidates = candidates
    .filter((c) => !priorityShas.has(c.sha256))
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .slice(0, MAX_EXTRACTED_IMAGES);

  const selected = [...priorityCandidates, ...generalCandidates].sort(
    (a, b) => (a.page ?? 999) - (b.page ?? 999)
  );

  mkdirSync(rawMediaDir, { recursive: true });
  const existingFilesInRawMedia = existsSync(rawMediaDir) ? readdirSync(rawMediaDir) : [];
  const referencedPaths = new Set<string>([
    ...(dossier.heroMedia?.path ? [dossier.heroMedia.path] : []),
    ...(dossier.factoryMedia ?? []).map((m) => m.path),
    ...dossier.products.flatMap((p) => p.mediaAssets.map((m) => m.path)),
  ]);
  const brandAlt = Object.fromEntries(
    dossier.locales.map((loc) => [
      loc,
      dossier.brandName[loc] ?? dossier.brandName[dossier.defaultLocale] ?? dossier.tenantId,
    ])
  );

  const stored = selected.map((item, idx) => {
    const hashSuffix = `-${item.sha256.slice(0, 8)}${item.ext}`;
    const existingName = existingFilesInRawMedia.find((f) => f.endsWith(hashSuffix));
    const mediaName =
      existingName ?? `asset-${String(idx + 1).padStart(2, "0")}${hashSuffix}`;
    if (!existingName) {
      writeFileSync(join(rawMediaDir, mediaName), item.buffer);
    }
    const webPath = `/media/${mediaName}`;
    return {
      ...item,
      webPath,
      used: referencedPaths.has(webPath),
    };
  });

  const toAsset = (
    entry: (typeof stored)[number],
    altMap: Record<string, string>,
    isHero = false,
    usage: MediaUsage = "company-evidence"
  ): MediaAsset => ({
    path: entry.webPath,
    alt: altMap,
    width: entry.width,
    height: entry.height,
    isHero,
    provenance: "original",
    usage,
    verifiedSource: entry.sourceDoc + (entry.page ? "#p" + entry.page : ""),
  });

  // 只在候选集未截断前判定唯一性。同页多款、多图、企业 FAQ 均不足以定位商品。
  const anchors = dossier.products.map((product) => [
    ...parseSourceAnchor(product.verifiedSource),
    ...product.specs.flatMap((spec) => parseSourceAnchor(spec.verifiedSource)),
  ].filter((a) => a.page !== undefined));
  const matches = dossier.products.map((product, index) => {
    const tokens = [product.sku, product.slug].map((v) => v?.trim().toLowerCase()).filter(Boolean);
    const exact = candidates.filter((image) => /\.(?:jpe?g|png|webp)$/i.test(image.sourceDoc) &&
      tokens.includes(image.sourceDoc.replace(/\.[^.]+$/, "").toLowerCase()));
    if (exact.length) return exact;
    return candidates.filter((image) => anchors[index].some((a) =>
      a.doc === image.sourceDoc && a.page === image.page &&
      anchors.filter((refs) => refs.some((r) => r.doc === a.doc && r.page === a.page)).length === 1));
  });
  dossier.products.forEach((product, index) => {
    if (product.mediaAssets.length) return;
    const group = matches[index];
    const candidate = group[0];
    if (group.length !== 1 || matches.some((other) => other !== group && other.includes(candidate))) return;
    const hit = stored.find((item) => !item.used && item.sha256 === candidate.sha256);
    if (!hit) return;
    hit.used = true;
    product.mediaAssets = [toAsset(hit, product.names, true, "product-evidence")];
  });

  // 2. 匹配工厂实景图（公司简介与工厂产能指标引用的页码优先）
  const factoryAnchors = [
    ...parseSourceAnchor(dossier.companyProfile?.verifiedSource),
    ...dossier.trustSignals.factoryMetrics.flatMap((m) => parseSourceAnchor(m.verifiedSource)),
    ...(dossier.highlights ?? []).flatMap((h) => parseSourceAnchor(h.verifiedSource)),
  ];
  const anchorFactoryHits = stored.filter(
    (img) =>
      !img.used &&
      img.width >= img.height &&
      factoryAnchors.some(
        (a) => a.doc === img.sourceDoc && a.page !== undefined && a.page === img.page
      )
  );
  const namedFactoryHits = stored.filter(
    (img) =>
      !img.used &&
      img.width >= img.height &&
      !anchorFactoryHits.includes(img) &&
      /工厂|车间|产线|样品间|factory|workshop/i.test(img.sourceDoc) &&
      !/截图/i.test(img.sourceDoc)
  );
  const factoryHits = [...anchorFactoryHits, ...namedFactoryHits].slice(0, 4);

  if (!dossier.factoryMedia?.length && factoryHits.length > 0) {
    for (const img of factoryHits) img.used = true;
    dossier.factoryMedia = factoryHits.map((img) => toAsset(img, brandAlt, false, "company-evidence"));
  }

  // 3. 首屏主视觉图：优先选高分辨率横向大图（宽 >= 高）
  if (!dossier.heroMedia) {
    const nonSlideLandscape = stored
      .filter(
        (img) =>
          !img.used &&
          img.width >= img.height * 1.1 &&
          !/截图|目录|授权书|Logo|decor/i.test(img.sourceDoc)
      )
      .sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const heroCandidate =
      nonSlideLandscape ??
      stored
        .filter((img) => img.width >= img.height * 1.1)
        .sort((a, b) => b.width * b.height - a.width * a.height)[0] ??
      stored[0];
    if (heroCandidate) {
      dossier.heroMedia = toAsset(heroCandidate, brandAlt, true, "company-evidence");
    }
  }

  return { extractedCount: stored.length };
}

/** 解析本地位图文件的实际像素尺寸与通道数（支持 PNG / JPEG / WebP）。 */
export function inspectLocalImageFile(
  filePath: string
): { width: number; height: number; channels: number; ext: ".jpg" | ".png" | ".webp"; sha256: string } | null {
  if (!existsSync(filePath)) return null;
  const rawExt = extname(filePath).toLowerCase();
  if (![".jpg", ".jpeg", ".png", ".webp"].includes(rawExt)) return null;
  let buf: Buffer;
  try {
    buf = readFileSync(filePath);
  } catch {
    return null;
  }
  const dim =
    rawExt === ".png"
      ? inspectPngDimensions(buf)
      : rawExt === ".webp"
        ? inspectWebpDimensions(buf)
        : inspectJpegDimensions(buf);
  if (!dim) return null;
  return {
    width: dim.width,
    height: dim.height,
    channels: dim.channels,
    ext: rawExt === ".jpeg" ? ".jpg" : (rawExt as ".jpg" | ".png" | ".webp"),
    sha256: createHash("sha256").update(buf).digest("hex"),
  };
}

/** 判断媒体条目是否为已核验实拍位图（仅 original / derived-faithful / legacy-verified，排除生成图、合成图与未知来源图）。 */
export function isRealPhotoAsset(asset?: MediaAsset): asset is MediaAsset {
  return Boolean(asset && isVerifiedRealPhoto(asset));
}

/**
 * 全仓唯一真实实拍图去重统计口径（AGT-03 / AGT-05 / AGT-06 共用），
 * 按来源校验并回溯到原始素材标识（getMediaOriginKey）去重统计，同一原件的多尺寸派生版本只计为 1 张。
 */
export function countUniqueRealPhotos(dossier: EnterpriseDossier): number {
  const unique = new Set<string>();
  const register = (asset?: MediaAsset) => {
    if (isRealPhotoAsset(asset)) unique.add(getMediaOriginKey(asset));
  };
  register(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) register(m);
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) register(m);
  }
  for (const cs of dossier.caseStudies ?? []) register(cs.image);
  for (const st of dossier.stories ?? []) register(st.image);
  return unique.size;
}

/** 计算本地 `/media/*` 资源的内容哈希与路径键，用于跨槽位撞图检测。 */
function mediaIdentityKey(assetPath: string, rawMediaDir?: string): string {
  if (rawMediaDir && /^\/media\/[^/\\]+$/.test(assetPath)) {
    const file = join(rawMediaDir, assetPath.slice("/media/".length));
    const inspected = inspectLocalImageFile(file);
    if (inspected) return inspected.sha256;
  }
  return assetPath.trim().toLowerCase();
}

/**
 * 统一跨槽位撞图消解（P1-4）：
 * 检测 `factoryMedia` 是否与任一产品主图（或唯一实拍图）重复（按路径或内容 SHA-256）；
 * 若发生冲突，优先从 `rawMediaDir` 提拔未占用的真实场景图，其次复用不冲突的 `heroMedia` 实景图，
 * 或在保留其他非冲突工厂图的前提下剔除冲突项，确保产品详情页专属配图与工厂图集零互殴。
 */
export function reconcileCrossSlotMedia(
  dossier: EnterpriseDossier,
  rawMediaDir?: string
): { reconciled: number; promoted: string[]; remainingCollisions: string[] } {
  const factory = dossier.factoryMedia ?? [];
  if (!factory.length || !dossier.products.length) {
    return { reconciled: 0, promoted: [], remainingCollisions: [] };
  }

  const productPrimaryKeys = new Set<string>();
  const allProductKeys = new Set<string>();
  for (const product of dossier.products) {
    const realAssets = product.mediaAssets.filter(isRealPhotoAsset);
    const primary = realAssets.find((m) => m.isHero) ?? realAssets[0];
    if (primary) productPrimaryKeys.add(mediaIdentityKey(primary.path, rawMediaDir));
    for (const m of realAssets) allProductKeys.add(mediaIdentityKey(m.path, rawMediaDir));
  }

  // 检查是否与产品实拍存在重叠（优先以产品主图/全部产品图判定，确保与 storefront-score.ts 口径 100% 一致）
  const collidesWithProduct = (asset: MediaAsset): boolean => {
    if (!isRealPhotoAsset(asset)) return false;
    const key = mediaIdentityKey(asset.path, rawMediaDir);
    return productPrimaryKeys.has(key);
  };

  if (!factory.some(collidesWithProduct)) {
    return { reconciled: 0, promoted: [], remainingCollisions: [] };
  }

  const brandAlt = Object.fromEntries(
    dossier.locales.map((loc) => [
      loc,
      dossier.brandName[loc] ?? dossier.brandName[dossier.defaultLocale] ?? dossier.tenantId,
    ])
  );

  const existingFactoryKeys = new Set(
    factory.filter((m) => !collidesWithProduct(m)).map((m) => mediaIdentityKey(m.path, rawMediaDir))
  );
  const heroKey =
    dossier.heroMedia && isRealPhotoAsset(dossier.heroMedia)
      ? mediaIdentityKey(dossier.heroMedia.path, rawMediaDir)
      : undefined;

  // 1. 扫描 rawMediaDir 中未被任何产品、首屏主图和工厂占用的真实位图作为优先候选（避免误拿 hero 图覆盖工厂并丢失原始 alt/focalPoint）
  const unusedLocalCandidates: Array<{ path: string; width: number; height: number; sha256: string }> = [];
  if (rawMediaDir && existsSync(rawMediaDir)) {
    for (const fileName of readdirSync(rawMediaDir).sort()) {
      if (fileName.startsWith(".") || /\.svg$/i.test(fileName)) continue;
      const fullPath = join(rawMediaDir, fileName);
      const info = inspectLocalImageFile(fullPath);
      if (!info) continue;
      if (
        allProductKeys.has(info.sha256) ||
        existingFactoryKeys.has(info.sha256) ||
        (heroKey && info.sha256 === heroKey)
      ) {
        continue;
      }
      unusedLocalCandidates.push({
        path: `/media/${fileName}`,
        width: info.width,
        height: info.height,
        sha256: info.sha256,
      });
    }
    unusedLocalCandidates.sort((a, b) => {
      const aLand = a.width >= a.height ? 1 : 0;
      const bLand = b.width >= b.height ? 1 : 0;
      if (aLand !== bLand) return bLand - aLand;
      return b.width * b.height - a.width * a.height;
    });
  }

  let reconciled = 0;
  const promoted: string[] = [];
  const nextFactory: MediaAsset[] = [];

  for (const item of factory) {
    if (!collidesWithProduct(item)) {
      nextFactory.push(item);
      continue;
    }
    // 尝试提拔未占用的本地实拍图
    const unused = unusedLocalCandidates.shift();
    if (unused) {
      existingFactoryKeys.add(unused.sha256);
      nextFactory.push({
        path: unused.path,
        alt: { ...brandAlt },
        width: unused.width,
        height: unused.height,
        isHero: false,
        mediaRole: "scene",
        focalPoint: "50% 50%",
        provenance: "original",
        usage: "company-evidence",
        ...(item.verifiedSource ? { verifiedSource: item.verifiedSource } : {}),
      });
      promoted.push(unused.path);
      reconciled += 1;
      continue;
    }

    // 其次：复用不与任何产品主图冲突的 heroMedia 实景图，并完整保留原始 alt、像素尺寸与焦点元数据
    if (dossier.heroMedia && isRealPhotoAsset(dossier.heroMedia)) {
      const candidateHeroKey = heroKey ?? mediaIdentityKey(dossier.heroMedia.path, rawMediaDir);
      if (!productPrimaryKeys.has(candidateHeroKey) && !existingFactoryKeys.has(candidateHeroKey)) {
        existingFactoryKeys.add(candidateHeroKey);
        const preservedAlt = Object.keys(dossier.heroMedia.alt).length
          ? { ...dossier.heroMedia.alt }
          : Object.keys(item.alt).length
            ? { ...item.alt }
            : { ...brandAlt };
        nextFactory.push({
          path: dossier.heroMedia.path,
          alt: preservedAlt,
          width: dossier.heroMedia.width,
          height: dossier.heroMedia.height,
          isHero: false,
          mediaRole: dossier.heroMedia.mediaRole === "cutout" ? "cutout" : "scene",
          focalPoint: dossier.heroMedia.focalPoint ?? item.focalPoint ?? "50% 50%",
          ...(dossier.heroMedia.subjectBBox
            ? { subjectBBox: dossier.heroMedia.subjectBBox }
            : item.subjectBBox
              ? { subjectBBox: item.subjectBBox }
              : {}),
          ...(dossier.heroMedia.provenance ? { provenance: dossier.heroMedia.provenance } : {}),
          ...(dossier.heroMedia.usage ? { usage: dossier.heroMedia.usage } : {}),
          ...(dossier.heroMedia.derivation ? { derivation: dossier.heroMedia.derivation } : {}),
          ...(dossier.heroMedia.verifiedSource
            ? { verifiedSource: dossier.heroMedia.verifiedSource }
            : item.verifiedSource
              ? { verifiedSource: item.verifiedSource }
              : {}),
        });
        promoted.push(dossier.heroMedia.path);
        reconciled += 1;
        continue;
      }
    }

    // 若已有其他非冲突工厂图，直接去重移除该冲突项
    if (existingFactoryKeys.size > 0) {
      reconciled += 1;
      continue;
    }

    // 兜底：无替代图且仅此一张时保留，并在 remainingCollisions 中显式上报
    nextFactory.push(item);
  }

  dossier.factoryMedia = nextFactory;
  const remainingCollisions = nextFactory
    .filter(collidesWithProduct)
    .map((m) => m.path);
  return { reconciled, promoted, remainingCollisions };
}

/** 解析 CSS focalPoint 百分比字符串（如 "50% 22%"）为归一化中心坐标。 */
function parseFocalPointNormalized(focalPoint?: string): { fx: number; fy: number } {
  if (!focalPoint) return { fx: 0.5, fy: 0.5 };
  const parts = focalPoint.trim().split(/\s+/);
  const parseAxis = (token: string | undefined, axis: "x" | "y"): number => {
    if (!token) return 0.5;
    const lower = token.toLowerCase();
    if (lower === "center") return 0.5;
    if (axis === "x" && lower === "left") return 0.25;
    if (axis === "x" && lower === "right") return 0.75;
    if (axis === "y" && lower === "top") return 0.2;
    if (axis === "y" && lower === "bottom") return 0.8;
    const pct = lower.match(/^(\d+(?:\.\d+)?)%$/);
    if (pct) {
      const n = Number(pct[1]) / 100;
      if (Number.isFinite(n)) return Math.min(1, Math.max(0, n));
    }
    return 0.5;
  };
  return {
    fx: parseAxis(parts[0], "x"),
    fy: parseAxis(parts[1] ?? parts[0], "y"),
  };
}

/** 将数值保留三位小数并限制在闭区间 [min, max] 内。 */
function clampBBoxNumber(value: number, min: number, max: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * 根据图片像素比例、视觉角色、焦点坐标与行业特征推导归一化主体边界框（0..1），
 * 已存在合法 `subjectBBox` 时原样保留，不修改既有 `focalPoint`。
 */
export function deriveSubjectBBox(
  asset: Pick<MediaAsset, "width" | "height" | "mediaRole" | "focalPoint" | "subjectBBox">,
  options: { slot: "hero" | "factory" | "product" | "case" | "story"; industry: IndustryKind }
): MediaSubjectBBox {
  if (asset.subjectBBox) {
    const parsed = MediaSubjectBBoxSchema.safeParse(asset.subjectBBox);
    if (
      parsed.success &&
      parsed.data.x + parsed.data.width <= 1.001 &&
      parsed.data.y + parsed.data.height <= 1.001
    ) {
      return {
        x: clampBBoxNumber(parsed.data.x, 0, 0.99),
        y: clampBBoxNumber(parsed.data.y, 0, 0.99),
        width: clampBBoxNumber(parsed.data.width, 0.01, 1 - parsed.data.x),
        height: clampBBoxNumber(parsed.data.height, 0.01, 1 - parsed.data.y),
      };
    }
  }

  const ratio = asset.height > 0 ? asset.width / asset.height : 1.5;
  const { fx, fy } = parseFocalPointNormalized(asset.focalPoint);

  if (asset.mediaRole === "diagram") {
    return { x: 0.05, y: 0.05, width: 0.9, height: 0.9 };
  }
  if (options.industry === "apparel" && ratio < 0.95) {
    // 竖幅服装/模特实拍保护头部与全身廓形，避免移动端或宽幅裁头
    return { x: 0.18, y: 0.06, width: 0.64, height: 0.84 };
  }

  let boxW = 0.78;
  let boxH = 0.76;
  if (asset.mediaRole === "cutout") {
    boxW = 0.72;
    boxH = 0.76;
  } else if (options.slot === "hero" && ratio >= 1.5) {
    boxW = 0.62;
    boxH = 0.72;
  } else if (options.slot === "product") {
    boxW = ratio < 0.9 ? 0.7 : 0.76;
    boxH = ratio > 1.4 ? 0.72 : 0.78;
  } else {
    boxW = 0.8;
    boxH = 0.76;
  }

  const x = clampBBoxNumber(fx - boxW / 2, 0, 1 - boxW);
  const y = clampBBoxNumber(fy - boxH / 2, 0, 1 - boxH);
  return {
    x,
    y,
    width: clampBBoxNumber(boxW, 0.05, 1 - x),
    height: clampBBoxNumber(boxH, 0.05, 1 - y),
  };
}

/**
 * 为单张媒体资产解析真实本地像素尺寸，并按行业与画幅比例智能标注 `mediaRole`、`focalPoint` 与 `subjectBBox`（防裁头与白底抠图变形）。
 */
export function artDirectMediaAsset(
  asset: MediaAsset,
  options: { slot: "hero" | "factory" | "product" | "case" | "story"; industry: IndustryKind; rawMediaDir?: string }
): boolean {
  let changed = false;
  let channels = 3;
  if (options.rawMediaDir && /^\/media\/[^/\\]+$/.test(asset.path) && !/\.svg$/i.test(asset.path)) {
    const inspected = inspectLocalImageFile(join(options.rawMediaDir, asset.path.slice("/media/".length)));
    if (inspected) {
      channels = inspected.channels;
      if (asset.width !== inspected.width || asset.height !== inspected.height) {
        asset.width = inspected.width;
        asset.height = inspected.height;
        changed = true;
      }
    }
  }

  const ratio = asset.height > 0 ? asset.width / asset.height : 1.5;
  const provenance = resolveMediaProvenance(asset);
  let inferredRole: MediaRole;
  if (/\.svg(?:[?#]|$)/i.test(asset.path) || provenance === "generated") {
    inferredRole = "diagram";
  } else if (options.slot === "hero") {
    inferredRole = "hero";
  } else if (options.slot === "product") {
    const cutoutHint = /cutout|isolated|packshot|transparent|studio-white|white-bg/i.test(
      `${asset.path} ${Object.values(asset.alt).join(" ")}`
    );
    const pngAlphaCutout = /\.png$/i.test(asset.path) && channels === 4 && ratio >= 0.7 && ratio <= 1.45;
    inferredRole = cutoutHint || pngAlphaCutout ? "cutout" : "scene";
  } else {
    inferredRole = "scene";
  }

  if (!asset.mediaRole) {
    asset.mediaRole = inferredRole;
    changed = true;
  }

  if (!asset.focalPoint) {
    if (options.industry === "apparel" && ratio < 0.95) {
      // 竖幅服饰/模特实拍图焦点上移至 22%，防止上身与头部被裁切
      asset.focalPoint = "50% 22%";
    } else if (options.slot === "hero" && ratio >= 1.5) {
      asset.focalPoint = "50% 45%";
    } else {
      asset.focalPoint = "50% 50%";
    }
    changed = true;
  }

  if (!asset.subjectBBox) {
    asset.subjectBBox = deriveSubjectBBox(asset, {
      slot: options.slot,
      industry: options.industry,
    });
    changed = true;
  }

  return changed;
}

/** 计算 Stage 1.5 媒体实测画像（实拍总数、主图/工厂图覆盖、产品主导纵横比与朝向），供 Stage 2 文案与架构并行分支感知。 */
export function computeMediaProfile(dossier: EnterpriseDossier, rawMediaDir?: string): MediaProfile {
  const uniqueRealPhotos = countUniqueRealPhotos(dossier);
  const hasHeroPhoto = isRealPhotoAsset(dossier.heroMedia);
  const hasFactoryPhoto = (dossier.factoryMedia ?? []).some(isRealPhotoAsset);

  const ratios: number[] = [];
  for (const product of dossier.products) {
    const realAssets = product.mediaAssets.filter(isRealPhotoAsset);
    const primary = realAssets.find((m) => m.isHero) ?? realAssets[0];
    if (!primary) continue;
    let width = primary.width;
    let height = primary.height;
    if (rawMediaDir && /^\/media\/[^/\\]+$/.test(primary.path)) {
      const inspected = inspectLocalImageFile(join(rawMediaDir, primary.path.slice("/media/".length)));
      if (inspected) {
        width = inspected.width;
        height = inspected.height;
      }
    }
    if (width > 0 && height > 0) {
      ratios.push(width / height);
    }
  }

  let dominantProductRatio: number | null = null;
  let productOrientation: MediaProfile["productOrientation"] = "none";
  if (ratios.length > 0) {
    const sorted = [...ratios].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median =
      sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    dominantProductRatio = Math.round(median * 1000) / 1000;
    if (dominantProductRatio >= 1.1) productOrientation = "landscape";
    else if (dominantProductRatio <= 0.9) productOrientation = "portrait";
    else productOrientation = "square";
  }

  return MediaProfileSchema.parse({
    uniqueRealPhotos,
    hasHeroPhoto,
    hasFactoryPhoto,
    dominantProductRatio,
    productOrientation,
  });
}

/** 对整份档案的全部媒体槽位执行尺寸校准、视觉角色标注、焦点坐标推导与跨槽位撞图消解，并产出 Stage 1.5 MediaProfile。 */
export function artDirectDossierMedia(
  dossier: EnterpriseDossier,
  rawMediaDir?: string
): {
  inspectedAssets: number;
  updatedAssets: number;
  reconciledCollisions: number;
  promotedPaths: string[];
  remainingCollisions: string[];
  uniqueRealPhotos: number;
  mediaProfile: MediaProfile;
} {
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const { reconciled, promoted, remainingCollisions } = reconcileCrossSlotMedia(dossier, rawMediaDir);

  let inspectedAssets = 0;
  let updatedAssets = 0;
  const apply = (asset: MediaAsset | undefined, slot: "hero" | "factory" | "product" | "case" | "story") => {
    if (!asset) return;
    inspectedAssets += 1;
    if (artDirectMediaAsset(asset, { slot, industry, rawMediaDir })) updatedAssets += 1;
  };

  apply(dossier.heroMedia, "hero");
  for (const m of dossier.factoryMedia ?? []) apply(m, "factory");
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) apply(m, "product");
  }
  for (const cs of dossier.caseStudies ?? []) apply(cs.image, "case");
  for (const st of dossier.stories ?? []) apply(st.image, "story");

  const mediaProfile = computeMediaProfile(dossier, rawMediaDir);
  return {
    inspectedAssets,
    updatedAssets,
    reconciledCollisions: reconciled,
    promotedPaths: promoted,
    remainingCollisions,
    uniqueRealPhotos: mediaProfile.uniqueRealPhotos,
    mediaProfile,
  };
}
