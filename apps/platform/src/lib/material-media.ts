/**
 * @file 建站资料内嵌视觉媒体提取与自动配对
 * @description 从上传的 PDF 画册（提取 JPEG、Flate 包裹的 JPEG 与 RGB 位图并映射所在页码）、Word (.docx word/media/*) 及独立图片中提取高清产品与工厂实景图，
 * 写入工作区 raw-media（编译时同步至 site/public/media/），并按原文来源页码自动关联至首屏、产品卡片与工厂图集。
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { deflateSync, inflateSync } from "node:zlib";
import type { EnterpriseDossier, MediaAsset } from "@siteforge/contracts";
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
  if (ratio < 0.38 || ratio > 3.6) return false;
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
    isHero = false
  ): MediaAsset => ({
    path: entry.webPath,
    alt: altMap,
    width: entry.width,
    height: entry.height,
    isHero,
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
    product.mediaAssets = [{ ...toAsset(hit, product.names, true),
      verifiedSource: hit.sourceDoc + (hit.page ? "#p" + hit.page : "") }];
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
    dossier.factoryMedia = factoryHits.map((img) => toAsset(img, brandAlt, false));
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
      dossier.heroMedia = toAsset(heroCandidate, brandAlt, true);
    }
  }

  return { extractedCount: stored.length };
}
