/**
 * @file 建站资料内嵌视觉媒体提取与自动配对
 * @description 从上传的 PDF 画册（提取 /DCTDecode RGB/灰度 JPEG 并映射所在页码）、Word (.docx word/media/*) 及独立图片中提取高清产品与工厂实景图，
 * 写入工作区 raw-media（编译时同步至 site/public/media/），并按原文来源页码自动关联至首屏、产品卡片与工厂图集。
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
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
    const head = match[2].slice(0, 2400);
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

/** 从 PDF 二进制流直接提取内嵌 /DCTDecode JPEG 图片并标记页码。 */
export function extractImagesFromPdfBuffer(sourceDoc: string, buf: Buffer): ExtractedMediaCandidate[] {
  const latin1 = buf.toString("latin1");
  const pageMap = mapPdfObjectPages(latin1);
  const results: ExtractedMediaCandidate[] = [];
  let pos = 0;
  while (pos < buf.length && results.length < MAX_EXTRACTED_IMAGES * 2) {
    const dct = latin1.indexOf("/DCTDecode", pos);
    if (dct < 0) break;
    const streamIdx = latin1.indexOf("stream", dct);
    if (streamIdx < 0 || streamIdx - dct > 500) {
      pos = dct + 10;
      continue;
    }
    const headerSlice = latin1.slice(Math.max(0, dct - 320), streamIdx);
    // 跳过复合 Flate+DCT 压缩或 SMask 透明遮罩灰度辅助通道
    if (/\/FlateDecode/.test(headerSlice)) {
      pos = streamIdx + 6;
      continue;
    }
    let start = streamIdx + 6;
    if (buf[start] === 0x0d) start += 1;
    if (buf[start] === 0x0a) start += 1;
    const end = latin1.indexOf("endstream", start);
    if (end <= start) break;
    let trimEnd = end;
    while (trimEnd > start && (buf[trimEnd - 1] === 0x0a || buf[trimEnd - 1] === 0x0d)) {
      trimEnd -= 1;
    }
    const slice = buf.subarray(start, trimEnd);
    const dim = inspectJpegDimensions(slice);
    // PDF 中单通道灰度图多为软遮罩 (SMask)，仅保留 3 通道彩色实拍图
    if (dim && dim.channels === 3 && isUsableShowcaseImage(dim, slice.length)) {
      const objHeader = latin1.slice(Math.max(0, dct - 480), dct);
      const objMatches = [...objHeader.matchAll(/(\d+)\s+0\s+obj\b/g)];
      const objId = objMatches.length ? Number(objMatches[objMatches.length - 1][1]) : undefined;
      const copy = Buffer.from(slice);
      results.push({
        sha256: createHash("sha256").update(copy).digest("hex"),
        ext: ".jpg",
        width: dim.width,
        height: dim.height,
        buffer: copy,
        sourceDoc,
        page: objId ? pageMap.get(objId) : undefined,
      });
    }
    pos = end + 9;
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

  // 按清晰度（像素面积）与横向构图微调排序，同时优先保留不同页码的代表图
  const selected = candidates
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .slice(0, MAX_EXTRACTED_IMAGES)
    .sort((a, b) => (a.page ?? 999) - (b.page ?? 999));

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
  const factoryHits = stored
    .filter(
      (img) =>
        !img.used &&
        img.width >= img.height &&
        factoryAnchors.some(
          (a) => a.doc === img.sourceDoc && a.page !== undefined && a.page === img.page
        )
    )
    .slice(0, 4);

  if (!dossier.factoryMedia?.length && factoryHits.length > 0) {
    for (const img of factoryHits) img.used = true;
    dossier.factoryMedia = factoryHits.map((img) => toAsset(img, brandAlt, false));
  }

  // 3. 首屏主视觉图：优先选高分辨率横向大图（宽 >= 高）
  if (!dossier.heroMedia) {
    const heroCandidate =
      stored
        .filter((img) => img.width >= img.height * 1.1)
        .sort((a, b) => b.width * b.height - a.width * a.height)[0] ?? stored[0];
    if (heroCandidate) {
      dossier.heroMedia = toAsset(heroCandidate, brandAlt, true);
    }
  }

  return { extractedCount: stored.length };
}
