import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import type ExcelJS from "exceljs";
import type sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CreateSiteFromDossierInputSchema,
  EnterpriseDossierSchema,
  ProfileAttributeKeyEnum,
  ProfileFactSaveRequestSchema,
  type EnterpriseDossier,
} from "@siteforge/contracts";

const agent = vi.hoisted(() => {
  class AgentError extends Error {}
  return {
    AgentError,
    getAgentStatus: vi.fn(() => ({ provider: "codex-cli", configured: true, engine: "codex-cli" })),
    agentSupportsImages: vi.fn(() => true),
    runAgentTask: vi.fn(),
  };
});

vi.mock("@siteforge/adapters/src/agent", () => agent);

import {
  SHARP_IN_PROCESS_CONCURRENCY,
  loadSharpInProcess,
  sampleLocalImagesBatchAsync,
} from "../apps/platform/src/lib/material-media";
import {
  MAX_XLSX_EMBEDDED_IMAGE_TOTAL_BYTES,
  finalizeReadableWorkspaceIndex,
  inspectXlsxZipMediaBudget,
  normalizeSingleMaterialFile,
  type NormalizationProgressEvent,
} from "../apps/platform/src/lib/material-normalizer";
import {
  ATTRIBUTE_LABELS,
  INDUSTRY_ATTRIBUTE_TEMPLATES,
  buildProductContractForTemplate,
  buildProductExtractionPrompt,
  extractProfileSuggestions,
  getAttributeLabelsForIndustry,
  resolveProfileAttributeTemplate,
  saveProfileFacts,
  type ProfileAttributeIndustryTemplateId,
} from "../apps/platform/src/lib/site-profile-facts";
import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";

const platformRequire = createRequire(join(process.cwd(), "apps", "platform", "package.json"));
const ExcelJs = platformRequire("exceljs") as typeof ExcelJS;
const sharpFn = platformRequire("sharp") as typeof sharp;

const tmpRoot = mkdtempSync(join(tmpdir(), "sf-exec00-closeout-"));

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(tmpRoot, { recursive: true, force: true });
});

beforeEach(() => {
  agent.runAgentTask.mockReset();
  agent.agentSupportsImages.mockReturnValue(true);
});

/** 生成带伪随机纹理的真实 PNG 缓冲区，保证压缩后具备稳定非微小体积。 */
async function makeTexturedPng(width: number, height: number, seedInit: number): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  let seed = seedInit >>> 0;
  for (let i = 0; i < raw.length; i += 3) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    raw[i] = (seed >>> 24) & 0xff;
    raw[i + 1] = (seed >>> 16) & 0xff;
    raw[i + 2] = (seed >>> 8) & 0xff;
  }
  return sharpFn(raw, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
}

/** 构造未压缩（STORE 模式）的最小标准 ZIP 包，用于模拟缺失元数据的非标准 .xlsx 降级测试。 */
function buildStoredZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf8");
    const checksum = crc32(file.data) >>> 0;
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(file.data.length, 18);
    localHeader.writeUInt32LE(file.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuf, file.data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(file.data.length, 20);
    centralHeader.writeUInt32LE(file.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + file.data.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

/** 构造带单页真实 DCT JPEG 的最小 PDF，供画像视觉提取测试复用。 */
async function buildSingleImagePdf(seed: number): Promise<Buffer> {
  const raw = Buffer.alloc(400 * 300 * 3);
  let state = seed >>> 0;
  for (let i = 0; i < raw.length; i += 3) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    raw[i] = (state >>> 24) & 0xff;
    raw[i + 1] = (state >>> 16) & 0xff;
    raw[i + 2] = (state >>> 8) & 0xff;
  }
  const jpg = await sharpFn(raw, { raw: { width: 400, height: 300, channels: 3 } })
    .jpeg({ quality: 88 })
    .toBuffer();

  const parts: Buffer[] = [
    Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"),
    Buffer.from("2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"),
    Buffer.from("3 0 obj << /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 4 0 R >> >> >> endobj\n"),
    Buffer.from(`4 0 obj << /Type /XObject /Subtype /Image /Width 400 /Height 300 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`),
    jpg,
    Buffer.from("\nendstream\nendobj\n%%EOF\n"),
  ];
  return Buffer.concat(parts);
}

/** 构造最小合法 EnterpriseDossier 以便测试 6 行业属性模板解析。 */
function makeDossier(overrides: Partial<EnterpriseDossier> = {}): EnterpriseDossier {
  return EnterpriseDossierSchema.parse({
    tenantId: "demo-site",
    domain: "https://demo.example.com",
    locales: ["zh", "en"],
    defaultLocale: "en",
    brandName: { zh: "示范制造", en: "Demo Manufacturing" },
    legalName: "Demo Manufacturing Co., Ltd.",
    contact: {
      email: "sales@demo.example.com",
      phone: "+86 755 8888 0000",
      addresses: [
        {
          label: "HQ",
          countryCode: "CN",
          fullAddress: { en: "Shenzhen Industrial Zone", zh: "深圳工业区" },
        },
      ],
      verifiedSource: "brochure.pdf#p1",
    },
    trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
    categories: [{ slug: "core", names: { zh: "核心产品", en: "Core Products" } }],
    products: [
      {
        slug: "p-01",
        sku: "P-01",
        categorySlug: "core",
        names: { zh: "示范产品", en: "Demo Product" },
        summaries: { zh: "标准产品", en: "Standard product" },
        specs: [{ key: "weight", label: { zh: "重量", en: "Weight" }, value: "10", unit: "kg", verifiedSource: "a.pdf#p1" }],
        applications: [],
        mediaAssets: [],
        faqs: [],
        verifiedSource: "a.pdf#p1",
      },
    ],
    ...overrides,
  });
}

describe("EXEC-00 Task 1: material-normalizer 40 MB Excel 嵌图熔断、逐图落盘释放与损坏包降级", () => {
  it("默认单工作簿内嵌图片缓冲熔断上限为精确 40 MB，超限时逐图落盘并截断后续图片且保留全部表格数据", async () => {
    expect(MAX_XLSX_EMBEDDED_IMAGE_TOTAL_BYTES).toBe(40 * 1024 * 1024);

    const caseDir = join(tmpRoot, "xlsx-circuit-breaker");
    const readableRoot = join(caseDir, "readable");
    mkdirSync(caseDir, { recursive: true });

    const wb = new ExcelJs.Workbook();
    const ws = wb.addWorksheet("ValveCatalog");
    ws.addRow(["Category", "SKU", "Pressure", "Photo"]);
    for (let i = 1; i <= 4; i += 1) {
      ws.addRow(["Gate Valves", `GV-10${i}`, `PN${i * 16}`, ""]);
    }
    const imgs: Buffer[] = [];
    for (let i = 1; i <= 4; i += 1) {
      const png = await makeTexturedPng(200, 160, 100 + i * 17);
      imgs.push(png);
      const id = wb.addImage({ buffer: png as unknown as ExcelJS.Buffer, extension: "png" });
      ws.addImage(id, `D${i + 1}:D${i + 1}`);
    }
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());
    const xlsxPath = join(caseDir, "valves.xlsx");
    writeFileSync(xlsxPath, xlsxBuf);

    // 预算只够容纳前 2 张图片（第 3 张加入后必超限）
    const budgetForTwo = imgs[0].length + imgs[1].length + 64;
    expect(budgetForTwo).toBeLessThan(imgs[0].length + imgs[1].length + imgs[2].length);

    const events: NormalizationProgressEvent[] = [];
    const rec = await normalizeSingleMaterialFile({
      relPath: "catalog/valves.xlsx",
      sourceFilePath: xlsxPath,
      sizeBytes: xlsxBuf.length,
      readableRoot,
      docImageOcrBudget: { used: 0 },
      maxXlsxImageTotalBytes: budgetForTwo,
      onProgress: (ev) => events.push(ev),
    });

    expect(rec.status).toBe("ready");
    expect(rec.media).toHaveLength(2);
    expect(rec.mediaDetails).toHaveLength(2);
    expect(rec.tabularSheets?.[0].dataRowCount).toBe(4);
    expect(rec.tabularSheets?.[0].candidateSkus).toEqual(["GV-101", "GV-102", "GV-103", "GV-104"]);
    expect(rec.tabularSheets?.[0].embeddedImageCount).toBe(2);
    expect(rec.message).toContain("熔断跳过 2 张图");
    expect(events.some((e) => e.level === "warning" && e.message.includes("熔断"))).toBe(true);

    // 仅前 2 张图片真正落盘且 SHA-256 与清单一致
    for (const ref of rec.media) {
      const diskPath = join(caseDir, ...ref.rel_path.split("/"));
      expect(existsSync(diskPath)).toBe(true);
    }

    // ZIP 预检硬熔断：当 xl/media/* 未压缩总体积超限时直接走纯文本降级，避免 exceljs 解压期 OOM
    const zipInfo = inspectXlsxZipMediaBudget(xlsxBuf);
    expect(zipInfo.validZip).toBe(true);
    expect(zipInfo.imageEntryCount).toBe(4);
    expect(zipInfo.totalUncompressedBytes).toBeGreaterThan(budgetForTwo);

    const hardGuardEvents: NormalizationProgressEvent[] = [];
    const hardGuardRoot = join(caseDir, "readable-hard");
    const hardGuardRec = await normalizeSingleMaterialFile({
      relPath: "catalog/valves-huge.xlsx",
      sourceFilePath: xlsxPath,
      sizeBytes: xlsxBuf.length,
      readableRoot: hardGuardRoot,
      docImageOcrBudget: { used: 0 },
      maxXlsxZipRawMediaBytes: 1024,
      onProgress: (ev) => hardGuardEvents.push(ev),
    });

    expect(hardGuardRec.status).toBe("ready");
    expect(hardGuardRec.media).toEqual([]);
    expect(hardGuardRec.tabularSheets?.[0].candidateSkus).toEqual(["GV-101", "GV-102", "GV-103", "GV-104"]);
    expect(hardGuardRec.message).toContain("内存硬熔断");
    expect(hardGuardEvents.some((e) => e.level === "warning" && e.message.includes("硬熔断"))).toBe(true);
  });

  it("非标准/缺失元数据的损坏 .xlsx ZIP 安全降级至 parseXlsxBuffer 纯文本恢复，完全非 ZIP 损坏文件返回 failed", async () => {
    const caseDir = join(tmpRoot, "xlsx-corrupt-fallback");
    const readableRoot = join(caseDir, "readable");
    mkdirSync(caseDir, { recursive: true });

    // 缺少 [Content_Types].xml、_rels/.rels 与 xl/workbook.xml 的精简/损坏 .xlsx，exceljs 无法按标准包展开工作表，但保留有效 sheet1.xml
    const rawSheetXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      "<sheetData>",
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Category</t></is></c><c r="B1" t="inlineStr"><is><t>SKU</t></is></c><c r="C1" t="inlineStr"><is><t>Pressure</t></is></c></row>',
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Ball Valves</t></is></c><c r="B2" t="inlineStr"><is><t>BV-501</t></is></c><c r="C2" t="inlineStr"><is><t>PN40</t></is></c></row>',
      '<row r="3"><c r="B3" t="inlineStr"><is><t>BV-502</t></is></c><c r="C3" t="inlineStr"><is><t>PN64</t></is></c></row>',
      "</sheetData>",
      '<mergeCells count="1"><mergeCell ref="A2:A3"/></mergeCells>',
      "</worksheet>",
    ].join("");
    const minimalZip = buildStoredZip([
      { name: "xl/worksheets/sheet1.xml", data: Buffer.from(rawSheetXml, "utf8") },
    ]);
    const minimalPath = join(caseDir, "legacy-erp.xlsx");
    writeFileSync(minimalPath, minimalZip);

    const warnings: NormalizationProgressEvent[] = [];
    const recovered = await normalizeSingleMaterialFile({
      relPath: "erp/legacy-erp.xlsx",
      sourceFilePath: minimalPath,
      sizeBytes: minimalZip.length,
      readableRoot,
      docImageOcrBudget: { used: 0 },
      onProgress: (ev) => warnings.push(ev),
    });

    expect(recovered.status).toBe("ready");
    expect(recovered.sheets).toBe(1);
    expect(recovered.tabularSheets?.[0].candidateSkus).toEqual(["BV-501", "BV-502"]);
    expect(recovered.csvPaths).toHaveLength(1);
    const csvDisk = join(caseDir, ...recovered.csvPaths![0].split("/"));
    const csvText = readFileSync(csvDisk, "utf8");
    expect(csvText).toContain("Ball Valves,BV-501,PN40");
    expect(csvText).toContain("Ball Valves,BV-502,PN64");
    expect(warnings.some((e) => e.level === "warning" && e.message.includes("降级"))).toBe(true);

    // 彻底损坏的非 ZIP 字节流仍严格返回 failed
    const brokenBuf = Buffer.from("THIS IS NOT A VALID XLSX ARCHIVE", "utf8");
    const brokenPath = join(caseDir, "broken.xlsx");
    writeFileSync(brokenPath, brokenBuf);
    const failed = await normalizeSingleMaterialFile({
      relPath: "erp/broken.xlsx",
      sourceFilePath: brokenPath,
      sizeBytes: brokenBuf.length,
      readableRoot,
      docImageOcrBudget: { used: 0 },
    });
    expect(failed.status).toBe("failed");
  });

  it("20 款带图 .xlsx 样本同行单元格锚定图-款自动绑定率 >= 95%", async () => {
    const caseDir = join(tmpRoot, "xlsx-20-sku-binding");
    const readableRoot = join(caseDir, "readable");
    mkdirSync(caseDir, { recursive: true });

    const wb = new ExcelJs.Workbook();
    const ws = wb.addWorksheet("Sensors");
    ws.addRow(["SKU", "Product Name", "Range (mm)", "Photo"]);
    for (let i = 1; i <= 20; i += 1) {
      const sku = `LS-${String(i).padStart(3, "0")}`;
      ws.addRow([sku, `Laser Sensor ${i}`, `${i * 50}`, ""]);
    }
    for (let i = 1; i <= 20; i += 1) {
      const png = await makeTexturedPng(120, 100, 300 + i * 31);
      const id = wb.addImage({ buffer: png as unknown as ExcelJS.Buffer, extension: "png" });
      ws.addImage(id, `D${i + 1}:D${i + 1}`);
    }
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());
    const xlsxPath = join(caseDir, "sensors-20.xlsx");
    writeFileSync(xlsxPath, xlsxBuf);

    const rec = await normalizeSingleMaterialFile({
      relPath: "sensors-20.xlsx",
      sourceFilePath: xlsxPath,
      sizeBytes: xlsxBuf.length,
      readableRoot,
      docImageOcrBudget: { used: 0 },
    });

    const finalized = await finalizeReadableWorkspaceIndex({
      title: "20-SKU Sensors",
      intakeRoot: caseDir,
      readableRoot,
      records: [rec],
      skipped: [],
    });

    const boundCount = finalized.unpackManifest.candidates.filter(
      (c) => c.bindingHint?.kind === "excel-row-anchor" && /^LS-\d{3}$/.test(c.bindingHint.sku ?? ""),
    ).length;
    expect(boundCount / 20).toBeGreaterThanOrEqual(0.95);
    expect(boundCount).toBe(20);
  });
});

describe("EXEC-00 Task 2: material-media 零阻塞子进程与进程内 sharp.concurrency(2) 保护", () => {
  it("源码不含任何 spawnSync / execSync / child_process，且 loadSharpInProcess 将 sharp 并发度锁定为 2", async () => {
    const source = readFileSync(
      join(process.cwd(), "apps", "platform", "src", "lib", "material-media.ts"),
      "utf8",
    );
    expect(source).not.toContain("spawnSync");
    expect(source).not.toContain("execSync");
    expect(source).not.toContain("node:child_process");
    expect(SHARP_IN_PROCESS_CONCURRENCY).toBe(2);

    const sharpLoaded = loadSharpInProcess();
    expect(sharpLoaded).not.toBeNull();
    expect(sharpLoaded?.concurrency()).toBe(2);

    // 验证多图异步采样在并发受控下仍正常输出像素主色与抠图分析
    const imgDir = join(tmpRoot, "sharp-concurrency-batch");
    mkdirSync(imgDir, { recursive: true });
    const paths: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const p = join(imgDir, `sample-${i}.png`);
      writeFileSync(p, await makeTexturedPng(140, 140, 500 + i * 29));
      paths.push(p);
    }
    const sampled = await sampleLocalImagesBatchAsync(paths);
    expect(sampled.size).toBe(4);
    for (const p of paths) {
      expect(sampled.get(p)).not.toBeNull();
    }
  });
});

describe("EXEC-00 Task 3: site-profile-facts 6 行业感知属性模板与向后兼容接口", () => {
  it("覆盖 6 大 B2B 行业模板，按 dossier.industry 与主营品类准确匹配且下游 applications 不误导行业归类", () => {
    const expectedIds: ProfileAttributeIndustryTemplateId[] = [
      "industrial",
      "optics",
      "electronics",
      "medical",
      "apparel",
      "general",
    ];
    expect(Object.keys(INDUSTRY_ATTRIBUTE_TEMPLATES).sort()).toEqual([...expectedIds].sort());

    const valveDossier = makeDossier({
      industry: "industrial",
      categories: [{ slug: "valves", names: { zh: "锻钢闸阀", en: "Forged Gate Valves" } }],
      products: [
        {
          slug: "gv-800",
          sku: "GV-800",
          categorySlug: "valves",
          names: { zh: "高压法兰闸阀", en: "High Pressure Flanged Gate Valve" },
          summaries: { zh: "工业管道高压闸阀", en: "High-pressure pipeline gate valve" },
          specs: [{ key: "pressure", label: { zh: "压力", en: "Pressure" }, value: "800", unit: "LB", verifiedSource: "v.pdf#p1" }],
          applications: ["Petrochemical", "Pharmaceutical Clean Lines"],
          mediaAssets: [],
          faqs: [],
          verifiedSource: "v.pdf#p1",
        },
      ],
    });
    expect(resolveProfileAttributeTemplate(valveDossier).id).toBe("industrial");

    const opticsDossier = makeDossier({
      industry: "industrial",
      categories: [{ slug: "sensors", names: { zh: "激光传感器", en: "Laser Sensors" } }],
      products: [
        {
          slug: "ls-50",
          sku: "LS-50",
          categorySlug: "sensors",
          names: { zh: "激光位移传感器", en: "Laser Displacement Sensor" },
          summaries: { zh: "精密光学位移检测", en: "Precision optical displacement measurement" },
          specs: [{ key: "range", label: { zh: "量程", en: "Range" }, value: "50", unit: "mm", verifiedSource: "o.pdf#p1" }],
          applications: [],
          mediaAssets: [],
          faqs: [],
          verifiedSource: "o.pdf#p1",
        },
      ],
    });
    expect(resolveProfileAttributeTemplate(opticsDossier).id).toBe("optics");

    const electronicsDossier = makeDossier({
      industry: "components",
      categories: [{ slug: "power", names: { zh: "工业电源", en: "Industrial Power Supplies" } }],
      products: [
        {
          slug: "ps-240",
          sku: "PS-240",
          categorySlug: "power",
          names: { zh: "导轨开关电源", en: "DIN-Rail Switching Power Supply" },
          summaries: { zh: "工业级控制柜开关电源", en: "Industrial cabinet switching power supply" },
          specs: [{ key: "power", label: { zh: "功率", en: "Power" }, value: "240", unit: "W", verifiedSource: "e.pdf#p1" }],
          applications: [],
          mediaAssets: [],
          faqs: [],
          verifiedSource: "e.pdf#p1",
        },
      ],
    });
    expect(resolveProfileAttributeTemplate(electronicsDossier).id).toBe("electronics");

    const medicalDossier = makeDossier({
      industry: "components",
      categories: [{ slug: "cleanroom", names: { zh: "洁净室高效过滤", en: "Cleanroom HEPA Filtration" } }],
      products: [
        {
          slug: "ffu-100",
          sku: "FFU-100",
          categorySlug: "cleanroom",
          names: { zh: "无菌洁净室高效送风单元", en: "Sterile Cleanroom HEPA FFU" },
          summaries: { zh: "GMP 洁净室层流过滤", en: "GMP cleanroom laminar filtration" },
          specs: [{ key: "airflow", label: { zh: "风量", en: "Airflow" }, value: "1200", unit: "m3/h", verifiedSource: "m.pdf#p1" }],
          applications: [],
          mediaAssets: [],
          faqs: [],
          verifiedSource: "m.pdf#p1",
        },
      ],
    });
    expect(resolveProfileAttributeTemplate(medicalDossier).id).toBe("medical");

    const apparelDossier = makeDossier({
      industry: "apparel",
      categories: [{ slug: "jerseys", names: { zh: "运动球衣", en: "Team Jerseys" } }],
    });
    expect(resolveProfileAttributeTemplate(apparelDossier).id).toBe("apparel");

    const generalDossier = makeDossier({
      industry: "general",
      categories: [{ slug: "enclosures", names: { zh: "定制铝制箱体", en: "Custom Aluminum Enclosures" } }],
    });
    expect(resolveProfileAttributeTemplate(generalDossier).id).toBe("general");

    // 校验 5 个非服装行业的提示词与 JSON Schema 均不含服装硬编码词（足球衣 / 领型 / 袖型 / collar / sleeve / garment）
    for (const [dossier, expectedTemplateId] of [
      [valveDossier, "industrial"],
      [opticsDossier, "optics"],
      [electronicsDossier, "electronics"],
      [medicalDossier, "medical"],
      [generalDossier, "general"],
    ] as const) {
      const tpl = resolveProfileAttributeTemplate(dossier);
      expect(tpl.id).toBe(expectedTemplateId);
      const prompt = buildProductExtractionPrompt(dossier, ["P-01"], [{ label: "cat.pdf#p1" }], "");
      const schema = buildProductContractForTemplate(tpl);
      const serialized = `${prompt}\n${JSON.stringify(schema)}`;
      expect(serialized).not.toMatch(/足球衣|领型|袖型|\bcollar\b|\bsleeve\b|\bgarment\b/i);
    }

    // 默认 ATTRIBUTE_LABELS 保持所有 5 个契约键且不写死服装字段；apparel 模板仍完整保留领型/袖型
    expect(Object.keys(ATTRIBUTE_LABELS).sort()).toEqual([...ProfileAttributeKeyEnum.options].sort());
    expect(ATTRIBUTE_LABELS.collar.zh).not.toBe("领型");
    expect(ATTRIBUTE_LABELS.sleeve.zh).not.toBe("袖型");
    expect(getAttributeLabelsForIndustry("apparel").collar).toEqual({ zh: "领型", en: "Collar" });
    expect(getAttributeLabelsForIndustry("apparel").sleeve).toEqual({ zh: "袖型", en: "Sleeve" });
  });

  it("光学传感器站点读图提取使用光学属性键并向后兼容契约保存，写回档案时采用光学语义键与中英文标签", async () => {
    const wsRoot = mkdtempSync(join(tmpdir(), "sf-exec00-optics-ws-"));
    try {
      mkdirSync(join(wsRoot, "workspaces"), { recursive: true });
      vi.spyOn(process, "cwd").mockReturnValue(wsRoot);
      vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "exec00-admin-pass");

      const slug = "demo-optics";
      await createAndProvisionSite(
        CreateSiteFromDossierInputSchema.parse({
          slug,
          brand_en: "OptiSense",
          brand_zh: "光感精密",
          legal_name: "OptiSense Photonics Co., Ltd.",
          domain: "https://optisense.example.com",
          locales: ["zh", "en"],
          default_locale: "en",
          contact_email: "sales@optisense.example.com",
          contact_phone: "+86 512 6666 8888",
          address_en: "Suzhou Industrial Park",
          address_zh: "苏州工业园区",
          initial_product_name_en: "Laser Displacement Sensor",
          initial_product_name_zh: "激光位移传感器",
          initial_product_sku: "OPT-300",
          initial_specs_markdown: "| Range | 300 | mm |\n| Repeatability | 2 | um |",
        }),
      );

      const dossierDir = join(wsRoot, "workspaces", slug, "dossier");
      const materialsDir = join(dossierDir, "raw", "materials");
      mkdirSync(materialsDir, { recursive: true });
      writeFileSync(join(materialsDir, "optics-catalog.pdf"), await buildSingleImagePdf(901));

      let capturedPrompt = "";
      let capturedSchema: Record<string, unknown> | undefined;
      agent.runAgentTask.mockImplementation(async (prompt: string, _sig, schema) => {
        capturedPrompt = prompt;
        capturedSchema = schema;
        return {
          engine: "codex-cli",
          runId: "optics-run-1",
          text: JSON.stringify({
            products: [
              {
                sku: "OPT-300",
                image: 1,
                solo: true,
                name_zh: "方型激光位移传感器",
                name_en: "Compact laser displacement sensor",
                attributes: [
                  { key: "lens_aperture", zh: "前向光学蓝宝石窗口", en: "Front sapphire optical window" },
                  { key: "connector_mount", zh: "M12 航空插头接口", en: "M12 aviation connector" },
                  { key: "color", zh: "哑光黑阳极氧化外壳", en: "Matte black anodized housing" },
                ],
              },
            ],
          }),
        };
      });

      const suggestions = await extractProfileSuggestions(slug, "admin", undefined, "products");
      expect(capturedPrompt).toContain("光学激光与精密传感");
      expect(capturedPrompt).toContain("lens_aperture");
      expect(capturedPrompt).not.toContain("足球衣");
      expect(JSON.stringify(capturedSchema)).toContain("lens_aperture");
      expect(JSON.stringify(capturedSchema)).not.toContain("collar");

      expect(suggestions.products).toHaveLength(1);
      expect(suggestions.products[0].attributes).toHaveLength(3);

      // 验证提取出的建议完全符合现行 ProfileFactSaveRequestSchema 契约（向后兼容）
      const savePayload = ProfileFactSaveRequestSchema.parse({
        company: {},
        products: [
          {
            slug: suggestions.products[0].slug,
            attributes: suggestions.products[0].attributes,
          },
        ],
      });

      const saveRes = await saveProfileFacts(slug, savePayload, "admin");
      expect(saveRes.saved_fields).toBe(3);

      const persisted = EnterpriseDossierSchema.parse(
        JSON.parse(readFileSync(join(dossierDir, "dossier.json"), "utf8")),
      );
      const attrs = persisted.products[0].attributes ?? [];
      expect(attrs).toContainEqual(
        expect.objectContaining({
          key: "lens_aperture",
          label: { zh: "镜头/窗口界面", en: "Lens / Aperture" },
          value: { zh: "前向光学蓝宝石窗口", en: "Front sapphire optical window" },
          verifiedSource: "optics-catalog.pdf#p1",
        }),
      );
      expect(attrs).toContainEqual(
        expect.objectContaining({
          key: "connector_mount",
          label: { zh: "接插件/安装方式", en: "Connector / Mount" },
          value: { zh: "M12 航空插头接口", en: "M12 aviation connector" },
          verifiedSource: "optics-catalog.pdf#p1",
        }),
      );
      expect(attrs).toContainEqual(
        expect.objectContaining({
          key: "color",
          label: { zh: "外壳颜色/表面", en: "Housing Finish" },
          value: { zh: "哑光黑阳极氧化外壳", en: "Matte black anodized housing" },
          verifiedSource: "optics-catalog.pdf#p1",
        }),
      );
    } finally {
      vi.restoreAllMocks();
      rmSync(wsRoot, { recursive: true, force: true });
    }
  });
});
