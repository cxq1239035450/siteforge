import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type ExcelJS from "exceljs";
import type sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDossierFromMaterials, parseStructuredMaterial } from "@siteforge/ingestor";

const agent = vi.hoisted(() => {
  class AgentError extends Error {}
  return {
    AgentError,
    agentSupportsImages: vi.fn(() => true),
    getAgentStatus: vi.fn(() => ({
      provider: "codex-cli",
      configured: true,
      engine: "codex-cli",
    })),
    runAgentTask: vi.fn(),
  };
});

vi.mock("@siteforge/adapters/src/agent", () => agent);

import {
  computeMediaProfileAsync,
  convertCmykJpegToSrgb,
  enrichDossierWithMaterialMedia,
  extractImagesFromPdfBuffer,
  extractImagesFromPdfBufferAsync,
  inspectJpegDimensions,
  inspectPngDimensions,
  sampleLocalImagesBatchAsync,
} from "../apps/platform/src/lib/material-media";
import {
  finalizeReadableWorkspaceIndex,
  normalizeSingleMaterialFile,
  parseXlsxBuffer,
} from "../apps/platform/src/lib/material-normalizer";
import {
  UNPACK_MANIFEST_FILENAME,
  buildUnpackedWorkspaceManifest,
  detectPdfHybridOrScannedPage,
  detectRepeatedPdfBoilerplateLines,
  readUnpackedWorkspaceManifest,
  unpackXlsxWorkbook,
} from "../apps/platform/src/lib/material-unpacker";
import {
  assignLabelsToImages,
  assignLabelsToImagesDetailed,
  type Rect,
} from "../apps/platform/src/lib/pdf-layout";

const platformRequire = createRequire(join(process.cwd(), "apps", "platform", "package.json"));
const ExcelJs = platformRequire("exceljs") as typeof ExcelJS;
const sharpFn = platformRequire("sharp") as typeof sharp;

const tmpRoot = mkdtempSync(join(tmpdir(), "sf-unpacker-"));

afterAll(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
});

beforeEach(() => {
  agent.runAgentTask.mockReset();
  agent.agentSupportsImages.mockReturnValue(true);
});

/** 生成带自然伪随机纹理的 RGB 原始像素，避免触发纯色底板压缩比过滤。 */
function makeTexturedRgbPixels(width: number, height: number, seedInit = 19): Buffer {
  const buf = Buffer.alloc(width * height * 3);
  let seed = seedInit >>> 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const idx = (y * width + x) * 3;
      buf[idx] = ((x * 3 + (seed >>> 24)) & 0xff);
      buf[idx + 1] = ((y * 5 + ((seed >>> 16) & 0xff)) & 0xff);
      buf[idx + 2] = (((x + y) * 2 + ((seed >>> 8) & 0xff)) & 0xff);
    }
  }
  return buf;
}

/** 构造真实 3 通道 sRGB PNG 缓冲区。 */
async function makeRealPng(width: number, height: number, seed = 11): Promise<Buffer> {
  const raw = makeTexturedRgbPixels(width, height, seed);
  return sharpFn(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

/** 构造真实 4 通道 CMYK JPEG 缓冲区（用于验证印刷四色自动转 sRGB）。 */
async function makeRealCmykJpeg(width: number, height: number, seed = 37): Promise<Buffer> {
  const raw = makeTexturedRgbPixels(width, height, seed);
  return sharpFn(raw, { raw: { width, height, channels: 3 } })
    .toColorspace("cmyk")
    .jpeg({ quality: 92 })
    .toBuffer();
}

/** 构造真实 3 通道 sRGB JPEG 缓冲区。 */
async function makeRealSrgbJpeg(width: number, height: number, seed = 53): Promise<Buffer> {
  const raw = makeTexturedRgbPixels(width, height, seed);
  return sharpFn(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
}

/** 构造透明边框 + 居中不透明主体的 8 位灰度遮罩像素。 */
function makeCutoutAlphaMask(width: number, height: number): Buffer {
  const alpha = Buffer.alloc(width * height, 0);
  const x0 = Math.floor(width * 0.2);
  const x1 = Math.floor(width * 0.8);
  const y0 = Math.floor(height * 0.2);
  const y1 = Math.floor(height * 0.8);
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      alpha[y * width + x] = 255;
    }
  }
  return alpha;
}

/** 将 PDF 间接对象数组拼装为带合法 xref 表的 PDF 1.4 字节流。 */
function assemblePdf(objects: Buffer[]): Buffer {
  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offsets: number[] = [];
  let cursor = chunks[0].length;
  objects.forEach((body, idx) => {
    offsets.push(cursor);
    const chunk = Buffer.concat([
      Buffer.from(`${idx + 1} 0 obj\n`, "latin1"),
      body,
      Buffer.from("\nendobj\n", "latin1"),
    ]);
    chunks.push(chunk);
    cursor += chunk.length;
  });
  const xrefStart = cursor;
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((off) => `${String(off).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    String(xrefStart),
    "%%EOF\n",
  ].join("\n");
  chunks.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(chunks);
}

describe("Layer 1: ExcelJS 拆包（合并单元格展开、内嵌图锚点与精确行数统计）", () => {
  it("展开垂直/水平合并单元格，提取带 1-based 单元格锚点与同行 SKU 的内嵌图（含 CMYK 转 sRGB），并记录 tabularRowCounts", async () => {
    const wb = new ExcelJs.Workbook();
    const ws1 = wb.addWorksheet("GateValves");
    ws1.addRow(["Category", "SKU", "Spec", "Value", "Photo"]);
    ws1.addRow(["Forged Gate Valves", "GV-100", "Pressure", "Class 800", ""]);
    ws1.addRow(["", "GV-200", { richText: [{ text: "Nominal " }, { text: "Size" }] }, "DN50", ""]);
    ws1.addRow(["", "GV-300", "Body Material", { formula: "CONCAT(\"A\",\"105\")", result: "A105" }, ""]);
    ws1.addRow(["Check Valves", "CV-400", "Standard API 602", "", ""]);

    ws1.mergeCells("A2:A4");
    ws1.mergeCells("C5:D5");

    const pngBuf = await makeRealPng(260, 200, 12);
    const cmykJpgBuf = await makeRealCmykJpeg(320, 240, 24);
    expect(inspectJpegDimensions(cmykJpgBuf)?.channels).toBe(4);
    const thumbPngBuf = await makeRealPng(120, 120, 36);

    const imgId1 = wb.addImage({ buffer: pngBuf as unknown as ExcelJS.Buffer, extension: "png" });
    const imgId2 = wb.addImage({ buffer: cmykJpgBuf as unknown as ExcelJS.Buffer, extension: "jpeg" });
    const imgId3 = wb.addImage({ buffer: thumbPngBuf as unknown as ExcelJS.Buffer, extension: "png" });

    ws1.addImage(imgId1, "E2:E2");
    ws1.addImage(imgId2, "E3:F4");
    ws1.addImage(imgId3, { tl: { col: 4, row: 4 }, ext: { width: 120, height: 120 } });

    const ws2 = wb.addWorksheet("Flanges");
    ws2.addRow(["型号", "英文名称", "压力等级"]);
    ws2.addRow(["FL-150", "Weld Neck Flange", "PN16"]);
    ws2.addRow(["FL-300", "Slip-On Flange", "PN40"]);

    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    // 1) 验证异步 exceljs 完整拆包
    const unpacked = await unpackXlsxWorkbook(xlsxBuf, { sourceFile: "catalog/valves.xlsx" });
    expect(unpacked.sheets).toHaveLength(2);
    expect(unpacked.totalMergedCellsExpanded).toBe(3);
    expect(unpacked.totalDataRows).toBe(6);

    const sheet1 = unpacked.sheets[0];
    expect(sheet1.name).toBe("GateValves");
    expect(sheet1.rows[1][0]).toBe("Forged Gate Valves");
    expect(sheet1.rows[2][0]).toBe("Forged Gate Valves");
    expect(sheet1.rows[3][0]).toBe("Forged Gate Valves");
    expect(sheet1.rows[2][2]).toBe("Nominal Size");
    expect(sheet1.rows[3][3]).toBe("A105");
    expect(sheet1.rows[4][2]).toBe("Standard API 602");
    expect(sheet1.rows[4][3]).toBe("Standard API 602");

    expect(sheet1.images).toHaveLength(3);
    expect(sheet1.images[0].cellAnchor).toEqual({
      sheetName: "GateValves",
      startRow: 2,
      startCol: 5,
      endRow: 2,
      endCol: 5,
      a1Range: "E2",
    });
    expect(sheet1.images[0].anchoredRowNumbers).toEqual([2]);
    expect(sheet1.images[0].rowContext?.inferredSku).toBe("GV-100");
    expect(sheet1.images[0].mime).toBe("image/png");
    expect(sheet1.images[0].sha256).toBe(
      createHash("sha256").update(sheet1.images[0].buffer).digest("hex"),
    );

    expect(sheet1.images[1].cellAnchor).toEqual({
      sheetName: "GateValves",
      startRow: 3,
      startCol: 5,
      endRow: 4,
      endCol: 6,
      a1Range: "E3:F4",
    });
    expect(sheet1.images[1].anchoredRowNumbers).toEqual([3, 4]);
    expect(sheet1.images[1].rowContext?.inferredSku).toBe("GV-200");
    expect(sheet1.images[1].convertedFromCmyk).toBe(true);
    expect(inspectJpegDimensions(sheet1.images[1].buffer)?.channels).toBe(3);

    expect(sheet1.images[2].cellAnchor).toEqual({
      sheetName: "GateValves",
      startRow: 5,
      startCol: 5,
      endRow: 5,
      endCol: 5,
      a1Range: "E5",
    });
    expect(sheet1.images[2].rowContext?.inferredSku).toBe("CV-400");

    // 验证 tabularRowCounts 精确记录行数与全部 SKU
    expect(unpacked.tabularRowCounts[0]).toMatchObject({
      sourceFile: "catalog/valves.xlsx",
      sheetName: "GateValves",
      totalNonEmptyRows: 5,
      dataRowCount: 4,
      mergedCellCount: 3,
      embeddedImageCount: 3,
      candidateSkus: ["GV-100", "GV-200", "GV-300", "CV-400"],
    });
    expect(unpacked.tabularRowCounts[1]).toMatchObject({
      sheetName: "Flanges",
      totalNonEmptyRows: 3,
      dataRowCount: 2,
      candidateSkus: ["FL-150", "FL-300"],
    });

    // 2) 验证同步向后兼容 parseXlsxBuffer 同样支持 <mergeCell> 值展开
    const syncSheets = parseXlsxBuffer(xlsxBuf);
    expect(syncSheets).toHaveLength(2);
    expect(syncSheets[0].rows[1][0]).toBe("Forged Gate Valves");
    expect(syncSheets[0].rows[2][0]).toBe("Forged Gate Valves");
    expect(syncSheets[0].rows[3][0]).toBe("Forged Gate Valves");
    expect(syncSheets[0].rows[4][3]).toBe("Standard API 602");
  });
});

describe("Layer 1: PDF /SMask 透明合成、CMYK 转 sRGB 与进程内直连 sharp 采样", () => {
  it("无损保留 PDF Flate+SMask 与 DCT+SMask 透明通道，并将 CMYK JPEG 转为 sRGB，同时跳过损坏遮罩引用", async () => {
    const flateW = 260;
    const flateH = 200;
    const flateRgb = makeTexturedRgbPixels(flateW, flateH, 71);
    const flateAlpha = makeCutoutAlphaMask(flateW, flateH);
    const flateRgbDeflated = deflateSync(flateRgb);
    const flateAlphaDeflated = deflateSync(flateAlpha);

    const dctW = 320;
    const dctH = 240;
    const dctJpeg = await makeRealSrgbJpeg(dctW, dctH, 83);
    const dctAlpha = makeCutoutAlphaMask(dctW, dctH);
    const dctAlphaDeflated = deflateSync(dctAlpha);

    const cmykJpeg = await makeRealCmykJpeg(400, 300, 97);
    expect(inspectJpegDimensions(cmykJpeg)?.channels).toBe(4);
    const brokenMaskedDeflated = deflateSync(await makeRealSrgbJpeg(300, 220, 101));

    const contentStream = "q 260 0 0 200 20 500 cm /Im1 Do Q q 320 0 0 240 20 200 cm /Im2 Do Q q 400 0 0 300 320 200 cm /Im3 Do Q";
    const pdfBuf = assemblePdf([
      Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
      Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
      Buffer.from(
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 800] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R /Im2 7 0 R /Im3 9 0 R /Im4 10 0 R >> >> >>",
      ),
      Buffer.from(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream`),
      // 5: Flate RGB + /SMask 6 0 R
      Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width ${flateW} /Height ${flateH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask 6 0 R /Length ${flateRgbDeflated.length} >>\nstream\n`,
        ),
        flateRgbDeflated,
        Buffer.from("\nendstream"),
      ]),
      // 6: SMask for 5
      Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width ${flateW} /Height ${flateH} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${flateAlphaDeflated.length} >>\nstream\n`,
        ),
        flateAlphaDeflated,
        Buffer.from("\nendstream"),
      ]),
      // 7: DCT JPEG + /SMask 8 0 R
      Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width ${dctW} /Height ${dctH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /SMask 8 0 R /Length ${dctJpeg.length} >>\nstream\n`,
        ),
        dctJpeg,
        Buffer.from("\nendstream"),
      ]),
      // 8: SMask for 7
      Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width ${dctW} /Height ${dctH} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${dctAlphaDeflated.length} >>\nstream\n`,
        ),
        dctAlphaDeflated,
        Buffer.from("\nendstream"),
      ]),
      // 9: 4-channel CMYK DCT JPEG
      Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width 400 /Height 300 /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /DCTDecode /Length ${cmykJpeg.length} >>\nstream\n`,
        ),
        cmykJpeg,
        Buffer.from("\nendstream"),
      ]),
      // 10: Flate+DCT with dangling /SMask 999 0 R -> must be skipped safely
      Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width 300 /Height 220 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/FlateDecode /DCTDecode] /SMask 999 0 R /Length ${brokenMaskedDeflated.length} >>\nstream\n`,
        ),
        brokenMaskedDeflated,
        Buffer.from("\nendstream"),
      ]),
    ]);

    // 同步提取：支持 Flate RGB + SMask 透明 PNG 合成，跳过缺失 SMask 的 Flate+DCT
    const syncExtracted = extractImagesFromPdfBuffer("masked.pdf", pdfBuf);
    const syncFlateCutout = syncExtracted.find((img) => img.objectId === 5);
    expect(syncFlateCutout).toBeDefined();
    expect(syncFlateCutout?.ext).toBe(".png");
    expect(syncFlateCutout?.hasAlphaMask).toBe(true);
    expect(inspectPngDimensions(syncFlateCutout!.buffer)).toMatchObject({ width: flateW, height: flateH });
    expect(syncExtracted.some((img) => img.objectId === 10)).toBe(false);

    // 异步提取：完整支持 Flate+SMask、DCT+SMask 透明合成与 CMYK JPEG -> sRGB 转换
    const asyncExtracted = await extractImagesFromPdfBufferAsync("masked.pdf", pdfBuf);
    expect(asyncExtracted.map((img) => img.objectId)).toEqual([5, 7, 9]);

    const flateOut = asyncExtracted.find((img) => img.objectId === 5)!;
    expect(flateOut).toMatchObject({ ext: ".png", hasAlphaMask: true, width: flateW, height: flateH, page: 1 });
    const flateRgba = await sharpFn(flateOut.buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(flateRgba.data[3]).toBe(0); // 左上角透明
    const flateCenter = (Math.floor(flateH / 2) * flateW + Math.floor(flateW / 2)) * 4;
    expect(flateRgba.data[flateCenter + 3]).toBe(255); // 中心主体不透明

    const dctOut = asyncExtracted.find((img) => img.objectId === 7)!;
    expect(dctOut).toMatchObject({ ext: ".png", hasAlphaMask: true, width: dctW, height: dctH, page: 1 });
    const dctRgba = await sharpFn(dctOut.buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(dctRgba.data[3]).toBe(0);
    const dctCenter = (Math.floor(dctH / 2) * dctW + Math.floor(dctW / 2)) * 4;
    expect(dctRgba.data[dctCenter + 3]).toBe(255);

    const cmykOut = asyncExtracted.find((img) => img.objectId === 9)!;
    expect(cmykOut).toMatchObject({ ext: ".jpg", convertedFromCmyk: true, width: 400, height: 300, page: 1 });
    expect(inspectJpegDimensions(cmykOut.buffer)?.channels).toBe(3);

    // 独立转换辅助函数校验
    const directConverted = await convertCmykJpegToSrgb(cmykJpeg);
    expect(directConverted?.converted).toBe(true);
    expect(directConverted?.channels).toBe(3);
  });

  it("独立 CMYK 图片在 normalizeSingleMaterialFile 中转为 sRGB 保留，不再静默过滤", async () => {
    const workDir = join(tmpRoot, "cmyk-standalone");
    const readableRoot = join(workDir, "readable");
    mkdirSync(workDir, { recursive: true });
    const cmykPath = join(workDir, "GV-900.jpg");
    const cmykBuf = await makeRealCmykJpeg(420, 300, 123);
    writeFileSync(cmykPath, cmykBuf);

    const rec = await normalizeSingleMaterialFile({
      relPath: "photos/GV-900.jpg",
      sourceFilePath: cmykPath,
      sizeBytes: cmykBuf.length,
      readableRoot,
      docImageOcrBudget: { used: 0 },
      hasDocumentFiles: true,
    });

    expect(rec.status).toBe("ready");
    expect(rec.media).toHaveLength(1);
    expect(rec.mediaDetails?.[0]).toMatchObject({
      convertedFromCmyk: true,
      mime: "image/jpeg",
      width: 420,
      height: 300,
    });
    expect(rec.mediaDetails?.[0].bindingHint?.sku).toBe("GV-900");
    const written = readFileSync(join(readableRoot, "photos", "GV-900.jpg"));
    expect(inspectJpegDimensions(written)?.channels).toBe(3);
  });

  it("进程内直连 sharp 采样（零 spawnSync）：准确识别白底抠图与高饱和主色", async () => {
    // 验证 material-media.ts 不再包含阻塞事件循环的 spawnSync
    const mediaSource = readFileSync(
      join(process.cwd(), "apps", "platform", "src", "lib", "material-media.ts"),
      "utf8",
    );
    expect(mediaSource).not.toContain("spawnSync");

    const rawMediaDir = join(tmpRoot, "sharp-sample-media");
    mkdirSync(rawMediaDir, { recursive: true });

    // 白底居中亮橙色产品实拍（JPEG）
    const w = 160;
    const h = 160;
    const rgb = Buffer.alloc(w * h * 3, 255);
    for (let y = 40; y < 120; y += 1) {
      for (let x = 40; x < 120; x += 1) {
        const idx = (y * w + x) * 3;
        rgb[idx] = 224;
        rgb[idx + 1] = 88;
        rgb[idx + 2] = 16;
      }
    }
    const cutoutJpgPath = join(rawMediaDir, "valve-cutout.jpg");
    await sharpFn(rgb, { raw: { width: w, height: h, channels: 3 } })
      .jpeg({ quality: 95 })
      .toFile(cutoutJpgPath);

    const sampled = await sampleLocalImagesBatchAsync([cutoutJpgPath]);
    const analysis = sampled.get(cutoutJpgPath);
    expect(analysis).not.toBeNull();
    expect(analysis?.isCutoutLike).toBe(true);
    expect(analysis?.dominantAccentHex).toMatch(/^#[0-9A-F]{6}$/);
    expect(analysis!.vibrantScore).toBeGreaterThan(0);

    const { dossier } = buildDossierFromMaterials(
      parseStructuredMaterial(
        "demo.md",
        "# 公司信息\n- 中文品牌: 锐阀流体\n\n## 产品: 精密阀门\n- 型号: RV-01\n| 口径 | 50 | mm | a.pdf#p1 |\n",
      ).draft,
      {
        tenantId: "sharp-demo",
        domain: "https://sharp-demo.example.com",
        locales: ["en", "zh"],
        defaultLocale: "en",
      },
    );
    dossier.products[0].mediaAssets = [
      {
        path: "/media/valve-cutout.jpg",
        alt: { en: "Valve", zh: "阀门" },
        width: w,
        height: h,
        isHero: true,
        provenance: "original",
        usage: "product-evidence",
        verifiedSource: "a.pdf#p1",
      },
    ];

    const profile = await computeMediaProfileAsync(dossier, rawMediaDir);
    expect(profile.visualMetaphorMode).toBe("uniform-cutout");
    expect(profile.suggestedAccentHex).toMatch(/^#[0-9A-F]{6}$/);
  });

  it("enrichDossierWithMaterialMedia 在多 SKU 同页 PDF 与同哈希暂存 SKU 图片并存时保留双向匹配与 PDF 页码溯源", async () => {
    const caseRoot = join(tmpRoot, "enrich-multi-sku-alias");
    const originalDir = join(caseRoot, "original");
    const stagedMediaDir = join(caseRoot, "staged-media");
    const rawMediaDir = join(caseRoot, "raw-media");
    mkdirSync(originalDir, { recursive: true });
    mkdirSync(stagedMediaDir, { recursive: true });

    const imgSku1 = await makeRealSrgbJpeg(640, 480, 211);
    const imgSku2 = await makeRealSrgbJpeg(640, 480, 223);
    const contentStream = "q 260 0 0 195 30 480 cm /Im1 Do Q q 260 0 0 195 320 480 cm /Im2 Do Q";
    const multiSkuPdf = assemblePdf([
      Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
      Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
      Buffer.from(
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R /Im2 6 0 R >> >> >>",
      ),
      Buffer.from(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream`),
      Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width 640 /Height 480 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgSku1.length} >>\nstream\n`,
        ),
        imgSku1,
        Buffer.from("\nendstream"),
      ]),
      Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width 640 /Height 480 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgSku2.length} >>\nstream\n`,
        ),
        imgSku2,
        Buffer.from("\nendstream"),
      ]),
    ]);

    writeFileSync(join(originalDir, "brochure.pdf"), multiSkuPdf);
    // 模拟 Layer 2+3 核验后在 verified.dir/media 中写入与 PDF 内嵌图完全同 SHA-256 的 <SKU>.jpg 副本
    writeFileSync(join(stagedMediaDir, "GV-101.jpg"), imgSku1);
    writeFileSync(join(stagedMediaDir, "GV-102.jpg"), imgSku2);

    const { dossier } = buildDossierFromMaterials(
      parseStructuredMaterial(
        "multi-sku.md",
        [
          "# 公司信息",
          "- 中文品牌: 恒力阀门",
          "",
          "## 产品: 高压闸阀",
          "- 型号: GV-101",
          "| 口径 | 50 | mm | brochure.pdf#p1 |",
          "",
          "## 产品: 高压截止阀",
          "- 型号: GV-102",
          "| 口径 | 80 | mm | brochure.pdf#p1 |",
        ].join("\n"),
      ).draft,
      {
        tenantId: "hengli-multi-sku",
        domain: "https://hengli.example.com",
        locales: ["zh", "en"],
        defaultLocale: "zh",
      },
    );

    const res = enrichDossierWithMaterialMedia({
      dossier,
      sourceDirs: [originalDir, stagedMediaDir, rawMediaDir],
      rawMediaDir,
    });

    expect(res.extractedCount).toBe(2);
    const p1 = dossier.products.find((p) => p.sku === "GV-101")!;
    const p2 = dossier.products.find((p) => p.sku === "GV-102")!;
    expect(p1.mediaAssets).toHaveLength(1);
    expect(p2.mediaAssets).toHaveLength(1);
    expect(p1.mediaAssets[0].verifiedSource).toBe("brochure.pdf#p1");
    expect(p2.mediaAssets[0].verifiedSource).toBe("brochure.pdf#p1");
    expect(p1.mediaAssets[0].path).not.toBe(p2.mediaAssets[0].path);

    const sha1 = createHash("sha256").update(imgSku1).digest("hex").slice(0, 8);
    const sha2 = createHash("sha256").update(imgSku2).digest("hex").slice(0, 8);
    expect(p1.mediaAssets[0].path).toContain(sha1);
    expect(p2.mediaAssets[0].path).toContain(sha2);
  });
});

describe("Layer 1: PDF 混合页检测、整页渲染 PNG 与 _unpack-manifest.json 清单", () => {
  it("识别页眉页脚 + 图片内嵌规格表的混合页（修复 rawText.length >= 30 盲区），放过纯文本高密度页", () => {
    const repeated = detectRepeatedPdfBoilerplateLines([
      "ACME INDUSTRIAL CO., LTD. - 2026 CATALOG\nSection 1\nPage 1 of 4",
      "ACME INDUSTRIAL CO., LTD. - 2026 CATALOG\nModel A1\nPage 2 of 4",
      "ACME INDUSTRIAL CO., LTD. - 2026 CATALOG\nModel B2\nPage 3 of 4",
      "ACME INDUSTRIAL CO., LTD. - 2026 CATALOG\nContact\nPage 4 of 4",
    ]);
    expect(repeated.size).toBeGreaterThanOrEqual(2);

    // 混合页：总字符 > 70（旧逻辑会跳过 OCR），但去掉页眉页脚后仅剩短标题 + 大幅规格表图
    const hybrid = detectPdfHybridOrScannedPage({
      pageNumber: 2,
      rawText: "ACME INDUSTRIAL CO., LTD. - 2026 CATALOG\nSeries V500 Technical Spec Table\nPage 2 of 4",
      repeatedBoilerplateLines: repeated,
      pageImages: [{ width: 1024, height: 768 }],
    });
    expect(hybrid.needsVisionOcr).toBe(true);
    expect(hybrid.reason).toBe("hybrid");

    // 纯文本高密度页：无需调用 VLM OCR
    const denseText =
      "High-pressure industrial forged steel gate valve engineered for petrochemical pipelines. ".repeat(8);
    const textRich = detectPdfHybridOrScannedPage({
      pageNumber: 3,
      rawText: denseText,
      repeatedBoilerplateLines: repeated,
      pageImages: [{ width: 640, height: 480 }],
    });
    expect(textRich.needsVisionOcr).toBe(false);
    expect(textRich.reason).toBe("text-rich");
  });

  it("混合页 PDF + Excel + CSV 联合标准化：触发混合页 OCR、输出渲染 PNG 并落盘 _unpack-manifest.json", async () => {
    const intakeRoot = join(tmpRoot, "hybrid-manifest-case");
    const readableRoot = join(intakeRoot, "readable");
    mkdirSync(readableRoot, { recursive: true });

    // 构造 2 页真实 PDF：第 1 页有 80+ 字符页眉页脚 + 大幅 JPEG 规格图（混合页）；第 2 页有 450+ 字符纯正文
    const specTableJpeg = await makeRealSrgbJpeg(900, 680, 145);
    const p1Stream =
      "BT /F1 11 Tf 40 760 Td (ACME FLUID SYSTEMS CO., LTD. - 2026 CATALOG) Tj 0 -700 Td (Page 1 of 2 - Specification Sheet) Tj ET\n" +
      "q 500 0 0 380 40 200 cm /Im1 Do Q";
    const p2Text =
      "Forged steel globe and check valves manufactured under API 602 and ASME B16.34 standards with full hydrostatic shell testing and traceable heat numbers for global refinery projects. ".repeat(
        3,
      );
    const p2Stream = `BT /F1 11 Tf 40 720 Td (${p2Text}) Tj ET`;

    const hybridPdf = assemblePdf([
      Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
      Buffer.from("<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>"),
      Buffer.from(
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> /XObject << /Im1 8 0 R >> >> >>",
      ),
      Buffer.from(
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
      ),
      Buffer.from(`<< /Length ${Buffer.byteLength(p1Stream)} >>\nstream\n${p1Stream}\nendstream`),
      Buffer.from(`<< /Length ${Buffer.byteLength(p2Stream)} >>\nstream\n${p2Stream}\nendstream`),
      Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
      Buffer.concat([
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width 900 /Height 680 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${specTableJpeg.length} >>\nstream\n`,
        ),
        specTableJpeg,
        Buffer.from("\nendstream"),
      ]),
    ]);
    const pdfDiskPath = join(intakeRoot, "hybrid-catalog.pdf");
    writeFileSync(pdfDiskPath, hybridPdf);

    // 构造含合并单元格与内嵌图的 Excel
    const wb = new ExcelJs.Workbook();
    const ws = wb.addWorksheet("SpecList");
    ws.addRow(["Category", "SKU", "Pressure", "Photo"]);
    ws.addRow(["Valves", "AC-100", "PN40", ""]);
    ws.addRow(["", "AC-200", "PN64", ""]);
    ws.mergeCells("A2:A3");
    const xlImg = await makeRealPng(220, 180, 177);
    const xlImgId = wb.addImage({ buffer: xlImg as unknown as ExcelJS.Buffer, extension: "png" });
    ws.addImage(xlImgId, "D2:D2");
    const xlsxDiskPath = join(intakeRoot, "specs.xlsx");
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());
    writeFileSync(xlsxDiskPath, xlsxBuf);

    // 构造 CSV 表
    const csvDiskPath = join(intakeRoot, "extra.csv");
    const csvBody = "SKU,Name,Size\nEX-01,Bypass Valve,DN25\nEX-02,Relief Valve,DN40\n";
    writeFileSync(csvDiskPath, csvBody, "utf8");

    agent.runAgentTask.mockResolvedValue({
      runId: "ocr-hybrid-1",
      engine: "codex-cli",
      text: JSON.stringify({
        pages: [
          {
            image_index: 1,
            heading: "Series AC Specification Table",
            verbatim_text: "Model AC-100 Max Temp 425 C",
            tables_markdown: "| SKU | Pressure |\n| --- | --- |\n| AC-100 | PN40 |",
            photo_caption: "Industrial valve specification chart",
          },
        ],
      }),
    });

    const pdfRec = await normalizeSingleMaterialFile({
      relPath: "01-catalog/hybrid-catalog.pdf",
      sourceFilePath: pdfDiskPath,
      sizeBytes: hybridPdf.length,
      readableRoot,
      docImageOcrBudget: { used: 0 },
      hasDocumentFiles: true,
    });
    const xlsxRec = await normalizeSingleMaterialFile({
      relPath: "02-specs/specs.xlsx",
      sourceFilePath: xlsxDiskPath,
      sizeBytes: xlsxBuf.length,
      readableRoot,
      docImageOcrBudget: { used: 0 },
      hasDocumentFiles: true,
    });
    const csvRec = await normalizeSingleMaterialFile({
      relPath: "02-specs/extra.csv",
      sourceFilePath: csvDiskPath,
      sizeBytes: Buffer.byteLength(csvBody),
      readableRoot,
      docImageOcrBudget: { used: 0 },
      hasDocumentFiles: true,
    });

    // 验证混合页第 1 页成功触发 VLM OCR，且第 2 页纯文本未被冗余调用
    expect(agent.runAgentTask).toHaveBeenCalledTimes(1);
    expect(pdfRec.status).toBe("vision_ocr");
    expect(pdfRec.hybridPages).toHaveLength(1);
    expect(pdfRec.hybridPages?.[0]).toMatchObject({ page: 1, reason: "hybrid" });
    expect(pdfRec.pageRenders).toHaveLength(1);
    expect(pdfRec.pageRenders?.[0].mime).toBe("image/png");
    expect(pdfRec.media).toHaveLength(1);

    // 验证 finalizeReadableWorkspaceIndex 写出 _unpack-manifest.json 并完成稳定编号与行图回填
    const finalized = await finalizeReadableWorkspaceIndex({
      title: "ACME 混合资料包",
      intakeRoot,
      readableRoot,
      records: [pdfRec, xlsxRec, csvRec],
      skipped: [],
    });

    expect(existsSync(join(intakeRoot, UNPACK_MANIFEST_FILENAME))).toBe(true);
    const loaded = await readUnpackedWorkspaceManifest(intakeRoot);
    expect(loaded).not.toBeNull();
    expect(loaded).toEqual(finalized.unpackManifest);

    expect(loaded!.candidates.map((c) => c.candidateId)).toEqual(["img_01", "img_02"]);
    for (const candidate of loaded!.candidates) {
      const absFile = join(intakeRoot, ...candidate.relPath.split("/"));
      expect(existsSync(absFile)).toBe(true);
      const actualSha = createHash("sha256").update(readFileSync(absFile)).digest("hex");
      expect(candidate.sha256).toBe(actualSha);
    }

    const excelCandidate = loaded!.candidates.find((c) => c.sourceFile === "02-specs/specs.xlsx")!;
    expect(excelCandidate.cellAnchor).toMatchObject({
      sheetName: "SpecList",
      startRow: 2,
      startCol: 4,
      endRow: 2,
      endCol: 4,
      a1Range: "D2",
    });
    expect(excelCandidate.bindingHint?.sku).toBe("AC-100");

    const xlsxSheetSummary = loaded!.tabularRowCounts.find((s) => s.sheetName === "SpecList")!;
    expect(xlsxSheetSummary.dataRowCount).toBe(2);
    expect(xlsxSheetSummary.candidateSkus).toEqual(["AC-100", "AC-200"]);
    expect(xlsxSheetSummary.rows[0].anchoredCandidateIds).toEqual([excelCandidate.candidateId]);

    const csvSheetSummary = loaded!.tabularRowCounts.find((s) => s.sourceFile === "02-specs/extra.csv")!;
    expect(csvSheetSummary.dataRowCount).toBe(2);
    expect(csvSheetSummary.candidateSkus).toEqual(["EX-01", "EX-02"]);

    expect(loaded!.pageRenders).toHaveLength(1);
    expect(loaded!.pageRenders[0].renderId).toBe("page_01");
    expect(loaded!.hybridPagesDetected).toHaveLength(1);
    expect(loaded!.hybridPagesDetected[0]).toMatchObject({
      sourceFile: "01-catalog/hybrid-catalog.pdf",
      page: 1,
      reason: "hybrid",
    });
  });

  it("buildUnpackedWorkspaceManifest 拦截越界与绝对路径，确保白名单路径安全", () => {
    const manifest = buildUnpackedWorkspaceManifest({
      title: "Security Check",
      records: [
        {
          relPath: "doc.pdf",
          mediaDetails: [
            {
              relPath: "../escape.png",
              sha256: "a".repeat(64),
              sourceFile: "doc.pdf",
              width: 300,
              height: 200,
              bytes: 1000,
              mime: "image/png",
            },
            {
              relPath: "/abs/path.jpg",
              sha256: "b".repeat(64),
              sourceFile: "doc.pdf",
              width: 300,
              height: 200,
              bytes: 1000,
              mime: "image/jpeg",
            },
            {
              relPath: "readable/_media/safe.jpg",
              sha256: "c".repeat(64),
              sourceFile: "doc.pdf",
              sourcePage: 1,
              width: 300,
              height: 200,
              bytes: 1000,
              mime: "image/jpeg",
            },
          ],
        },
      ],
    });
    expect(manifest.candidates).toHaveLength(1);
    expect(manifest.candidates[0]).toMatchObject({
      candidateId: "img_01",
      relPath: "readable/_media/safe.jpg",
    });
  });
});

describe("Layer 1: PDF 方向性空间邻近绑定（pdf-layout.ts）", () => {
  it("2×2 标准多 SKU 画册网格：图注在图片正下方时 4/4 精确绑定", () => {
    const images: Array<{ id: string; rect: Rect }> = [
      { id: "r1c1", rect: [50, 480, 250, 650] },
      { id: "r1c2", rect: [310, 480, 510, 650] },
      { id: "r2c1", rect: [50, 210, 250, 380] },
      { id: "r2c2", rect: [310, 210, 510, 380] },
    ];
    const labels = [
      { text: "SKU-101", x: 148, y: 460 },
      { text: "SKU-102", x: 408, y: 460 },
      { text: "SKU-201", x: 152, y: 190 },
      { text: "SKU-202", x: 412, y: 190 },
    ];
    const detailed = assignLabelsToImagesDetailed(labels, images);
    expect(detailed).toHaveLength(4);
    expect(detailed.every((d) => d.zone === "below")).toBe(true);
    expect(Object.fromEntries(assignLabelsToImages(labels, images))).toEqual({
      r1c1: "SKU-101",
      r1c2: "SKU-102",
      r2c1: "SKU-201",
      r2c2: "SKU-202",
    });
  });

  it("支持左图右款号表与左上角角标布局，且矩形内命中优先级高于外部邻近标签", () => {
    const rightTableImages: Array<{ id: string; rect: Rect }> = [
      { id: "row1", rect: [40, 500, 180, 610] },
      { id: "row2", rect: [40, 340, 180, 450] },
    ];
    const rightLabels = [
      { text: "M-500", x: 220, y: 560 },
      { text: "M-600", x: 220, y: 400 },
    ];
    const rightDetailed = assignLabelsToImagesDetailed(rightLabels, rightTableImages);
    expect(rightDetailed.map((d) => [d.imageId, d.label, d.zone])).toEqual([
      ["row1", "M-500", "right"],
      ["row2", "M-600", "right"],
    ]);

    const topLeftImages: Array<{ id: string; rect: Rect }> = [
      { id: "cardA", rect: [60, 400, 260, 560] },
      { id: "cardB", rect: [320, 400, 520, 560] },
    ];
    const topLeftLabels = [
      { text: "TL-01", x: 85, y: 578 },
      { text: "TL-02", x: 345, y: 578 },
    ];
    const tlDetailed = assignLabelsToImagesDetailed(topLeftLabels, topLeftImages);
    expect(tlDetailed.map((d) => [d.imageId, d.label, d.zone])).toEqual([
      ["cardA", "TL-01", "top-left"],
      ["cardB", "TL-02", "top-left"],
    ]);

    // 同一张图既有矩形内标签也有外部下方标签时，矩形内命中绝对优先
    const priorityMap = assignLabelsToImages(
      [
        { text: "INSIDE-SKU", x: 150, y: 480 },
        { text: "BELOW-SKU", x: 150, y: 382 },
      ],
      [{ id: "img1", rect: [60, 400, 260, 560] }],
    );
    expect(priorityMap.get("img1")).toBe("INSIDE-SKU");
  });

  it("拒绝重叠加歧义、双图等距中缝歧义及过远页脚标签", () => {
    // 1. 矩形内重叠歧义仍保持不分配
    const overlapImages: Array<{ id: string; rect: Rect }> = [
      { id: "upper", rect: [470.9, 435.5, 814, 593.7] },
      { id: "lower", rect: [470.9, 320.7, 815.2, 479.9] },
    ];
    expect(assignLabelsToImages([{ text: "HY30307", x: 634.7, y: 444.8 }], overlapImages).size).toBe(0);

    // 2. 两张等宽图紧邻且唯一标签落在两图正下方等距中点 -> 歧义拒绝
    const twinImages: Array<{ id: string; rect: Rect }> = [
      { id: "left", rect: [100, 400, 220, 520] },
      { id: "right", rect: [240, 400, 360, 520] },
    ];
    expect(assignLabelsToImages([{ text: "AMBIG-1", x: 230, y: 380 }], twinImages).size).toBe(0);

    // 3. 远端页脚标签超出自适应阈值 -> 不误配
    expect(
      assignLabelsToImages(
        [{ text: "FOOTER-999", x: 160, y: 80 }],
        [{ id: "hero", rect: [100, 400, 260, 560] }],
      ).size,
    ).toBe(0);
  });
});
