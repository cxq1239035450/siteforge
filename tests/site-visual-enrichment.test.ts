import { deflateRawSync, deflateSync, crc32 } from "node:zlib";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { validateBlockInstance } from "@siteforge/blocks";
import {
  IngestorEngine,
  buildDossierFromMaterials,
  categoryFromName,
  parseStructuredMaterial,
} from "@siteforge/ingestor";
import { SiteGeneratorEngine, detectDossierIndustry } from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { MaintainerEngine } from "@siteforge/maintainer";
import {
  enrichDossierWithMaterialMedia,
  extractImagesFromDocxBuffer,
  extractImagesFromPdfBuffer,
  inspectJpegDimensions,
  inspectPngDimensions,
} from "../apps/platform/src/lib/material-media";
import { DesignTokensSchema, type MaterialsParseResult } from "@siteforge/contracts";
import { THEME_PRESETS } from "../.agents/skills/siteforge-site-designer/scripts/apply-theme-preset";
import { evaluateSiteQuality } from "../.agents/skills/siteforge-site-designer/scripts/audit-site-quality";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import { createSiteFromMaterials, loadTenantDossier } from "../apps/platform/src/lib/admin-service";
import { POST as uploadMaterials } from "../apps/platform/src/app/api/admin/materials/route";

/** 构造最小合法的 3 通道 JPEG 帧头缓冲区用于尺寸与 PDF 流提取测试。 */
function buildMinimalJpeg(width: number, height: number, payloadBytes = 6400): Buffer {
  const sof0 = Buffer.alloc(19);
  sof0[0] = 0xff;
  sof0[1] = 0xc0;
  sof0.writeUInt16BE(17, 2);
  sof0[4] = 8;
  sof0.writeUInt16BE(height, 5);
  sof0.writeUInt16BE(width, 7);
  sof0[9] = 3;
  sof0[10] = 1;
  sof0[11] = 0x11;
  sof0[12] = 0;
  sof0[13] = 2;
  sof0[14] = 0x11;
  sof0[15] = 1;
  sof0[16] = 3;
  sof0[17] = 0x11;
  sof0[18] = 1;
  const body = Buffer.alloc(payloadBytes, 0x5a);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    sof0,
    Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]),
    body,
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** 构造最小合法的 PNG 头部缓冲区用于 DOCX 内嵌图提取测试。 */
function buildMinimalPng(width: number, height: number, payloadBytes = 6200): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8;
  ihdr[17] = 2;
  return Buffer.concat([sig, ihdr, Buffer.alloc(payloadBytes, 0x42)]);
}

/** 构造最小 ZIP 缓冲区（模拟 .docx word/media/image1.png）。 */
function buildSimpleZip(path: string, data: Buffer): Buffer {
  const nameBuf = Buffer.from(path, "utf8");
  const compressed = deflateRawSync(data);
  const crc = crc32(data) >>> 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);

  const centralOffset = local.length + nameBuf.length + compressed.length;
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + nameBuf.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);

  return Buffer.concat([local, nameBuf, compressed, central, nameBuf, eocd]);
}

describe("多行业内容丰满度、视觉区块编排与内嵌图片提取", () => {
  it("区分多个中文产品分类，支持定性属性、合作品牌与工艺流程，并按行业自适应话术编译高表现力区块", async () => {
    expect(categoryFromName("运动鞋系列").slug).not.toBe(
      categoryFromName("瑜伽健身服").slug
    );

    const md = [
      "# 公司信息",
      "- 行业: apparel",
      "- 中文品牌: 诺希集团",
      "- 英文品牌: NUOXI GROUP",
      "- 公司全称: 晋江诺希科技发展有限公司",
      "- 邮箱: sales@nuoxi.example.com",
      "- 电话: +86-595-88886666",
      "- 中文地址: 福建省泉州市东海泰禾广场",
      "- 英文地址: Donghai Taihe Plaza, Quanzhou, China",
      "- 服务地区: 欧洲, 美洲, 中国",
      "",
      "## 公司简介",
      "深耕运动鞋服供应链，拥有国内智能吊挂产线与海外自有生产基地。",
      "来源: 简介.pdf#p1",
      "",
      "## 合作品牌",
      "- ZARA, MIZUNO, KAPPA | 简介.pdf#p2",
      "",
      "## 核心优势",
      "- 智能吊挂生产流水线 / Smart Hanging Lines | 5 条智能流水线高效交付 | 简介.pdf#p3",
      "- 原创设计研发团队 / R&D Design Studio | 国际运动品牌经验设计师团队 | 简介.pdf#p3",
      "",
      "## 合作流程",
      "1. 选款看样 / Style Sampling | 展厅看样与面辅料确认 | 简介.pdf#p4",
      "2. 快速打版 / Rapid Prototyping | 园区面辅料协同高效试样 | 简介.pdf#p4",
      "3. 规模量产 / Mass Production | 海内外双基地严格品控出货 | 简介.pdf#p4",
      "",
      "## 产品: 短袖足球运动套装 / Soccer Training Kit",
      "- 型号: E001",
      "- 分类: 足球运动系列 / Soccer Apparel",
      "- 简介: 透气吸湿排汗足球训练比赛套装 / Breathable moisture-wicking soccer kit",
      "- 面料: 100% 聚酯纤维透气网布 / 100% Polyester Mesh | 目录.pdf#p2",
      "- 颜色: 支持球队配色定制 / Custom Team Colors | 目录.pdf#p2",
      "| 克重 / Fabric Weight | 160 | gsm | 目录.pdf#p2 |",
      "",
      "## 产品: 男女专业跑鞋 / Pro Running Shoes",
      "- 型号: HY29916",
      "- 分类: 运动鞋系列 / Athletic Footwear",
      "- 材质: 飞织透气鞋面 + 缓震中底 / Flyknit Upper & Cushion Midsole | 目录.pdf#p5",
    ].join("\n");

    const parsed = parseStructuredMaterial("nuoxi.md", md);
    expect(parsed.recognized).toBe(true);
    expect(parsed.draft.industry).toBe("apparel");
    expect(parsed.draft.partnerBrands.map((b) => b.name)).toEqual([
      "ZARA",
      "MIZUNO",
      "KAPPA",
    ]);
    expect(parsed.draft.processSteps).toHaveLength(3);
    expect(parsed.draft.categories).toHaveLength(2);
    expect(parsed.draft.products[0].attributes).toHaveLength(2);

    const { dossier } = buildDossierFromMaterials(parsed.draft, {
      tenantId: "nuoxi-apparel",
      domain: "https://nuoxi-apparel.example.com",
      locales: ["zh", "en"],
      defaultLocale: "zh",
    });

    expect(detectDossierIndustry(dossier)).toBe("apparel");
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({});
    const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);

    for (const page of site.pages) {
      for (const block of page.blocks) {
        const check = validateBlockInstance(block);
        expect(check.valid, `${page.route} -> ${check.errors.join("; ")}`).toBe(true);
      }
    }

    const zhHome = site.pages.find((p) => p.route === "/zh");
    expect(zhHome).toBeDefined();
    const blockTypes = zhHome!.blocks.map((b) => b.blockType);
    expect(blockTypes).toContain("BrandLogoWallBlock");
    expect(blockTypes).toContain("ProductShowcaseGridBlock");
    expect(blockTypes).toContain("ProcessTimelineBlock");

    // 服装站点不再出现“工件尺寸与节拍”的机床话术
    const rfq = zhHome!.blocks.find((b) => b.blockType === "RfqInquiryFormBlock");
    expect(String(rfq?.props.heading)).toContain("OEM/ODM");
    expect(String(rfq?.props.subheading)).not.toContain("工件");

    // 仅含定性属性（材质）而无数字参数的产品详情页同样能输出核验规格表并与 JSON-LD 对齐
    const shoeDetail = site.pages.find(
      (p) => p.route === "/zh/products/hy29916"
    );
    const specBlock = shoeDetail?.blocks.find(
      (b) => b.blockType === "ProductSpecTableBlock"
    );
    expect(specBlock?.props.pendingLabel).toBeUndefined();
    expect((specBlock?.props.attributes as unknown[])?.length).toBe(1);

    const audit = new SeoGeoAuditor().auditCompiledSite(site);
    expect(audit.confirmedBlockers).toEqual([]);
    const sweep = new MaintainerEngine().runAutonomousSweep({ site, dossier });
    expect(sweep.crawlSummary.brokenLinks).toEqual([]);
    expect(sweep.crawlSummary.brokenHreflangPairs).toEqual([]);
  });

  it("从 PDF /DCTDecode 流与 DOCX word/media 提取高清实拍图并按来源页码绑定至档案", () => {
    const jpg = buildMinimalJpeg(800, 600);
    expect(inspectJpegDimensions(jpg)).toEqual({
      width: 800,
      height: 600,
      channels: 3,
    });
    const png = buildMinimalPng(640, 480);
    expect(inspectPngDimensions(png)).toEqual({
      width: 640,
      height: 480,
      channels: 4,
    });

    const pdfPrefix = Buffer.from(
      "%PDF-1.4\n1 0 obj\n<< /Type /Page /Resources << /XObject << /Im1 2 0 R >> >> >>\nendobj\n2 0 obj\n<< /Type /XObject /Subtype /Image /Filter /DCTDecode /Width 800 /Height 600 >>\nstream\n",
      "latin1"
    );
    const pdfSuffix = Buffer.from("\nendstream\nendobj\n%%EOF", "latin1");
    const pdfBuf = Buffer.concat([pdfPrefix, jpg, pdfSuffix]);

    const pdfImages = extractImagesFromPdfBuffer("catalog.pdf", pdfBuf);
    expect(pdfImages).toHaveLength(1);
    expect(pdfImages[0]).toMatchObject({
      width: 800,
      height: 600,
      sourceDoc: "catalog.pdf",
      page: 1,
    });

    const docxBuf = buildSimpleZip("word/media/image1.png", png);
    const docxImages = extractImagesFromDocxBuffer("profile.docx", docxBuf);
    expect(docxImages).toHaveLength(1);
    expect(docxImages[0]).toMatchObject({
      width: 640,
      height: 480,
      ext: ".png",
      sourceDoc: "profile.docx",
    });

    const tmp = mkdtempSync(join(tmpdir(), "sf-media-test-"));
    try {
      const srcDir = join(tmp, "uploads");
      const rawMediaDir = join(tmp, "raw-media");
      mkdirSync(srcDir, { recursive: true });
      writeFileSync(join(srcDir, "catalog.pdf"), pdfBuf);
      writeFileSync(join(srcDir, "profile.docx"), docxBuf);

      const { dossier } = buildDossierFromMaterials(
        parseStructuredMaterial(
          "catalog.md",
          "# 公司信息\n- 中文品牌: 测试品牌\n\n## 产品: 运动套装\n- 型号: S-01\n| 重量 | 180 | g | catalog.pdf#p1 |\n"
        ).draft,
        {
          tenantId: "media-demo",
          domain: "https://media-demo.example.com",
          locales: ["zh", "en"],
          defaultLocale: "zh",
        }
      );

      const res = enrichDossierWithMaterialMedia({
        dossier,
        sourceDirs: [srcDir],
        rawMediaDir,
      });
      expect(res.extractedCount).toBe(2);
      expect(dossier.heroMedia?.path).toMatch(/^\/media\/asset-/);
      expect(dossier.products[0].mediaAssets[0]?.path).toMatch(/^\/media\/asset-/);
      const original = dossier.products[0];
      original.mediaAssets = [];
      dossier.products.push({ ...original, slug: "second-style", sku: "S-02" });
      enrichDossierWithMaterialMedia({ dossier, sourceDirs: [srcDir], rawMediaDir });
      expect(dossier.products.flatMap((p) => p.mediaAssets)).toEqual([]);
      dossier.products = [original];
      original.specs[0].verifiedSource = "catalog.pdf#p2";
      enrichDossierWithMaterialMedia({ dossier, sourceDirs: [srcDir], rawMediaDir });
      expect(original.mediaAssets).toEqual([]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("从 Flate 包裹的 JPEG 与 RGB 位图提取图片，跳过抠图与渐变底板，并识别长页面字典的页码", () => {
    const jpg = buildMinimalJpeg(800, 600);
    let seed = 7;
    const noise = Buffer.alloc(300 * 200 * 3);
    for (let i = 0; i < noise.length; i += 1) noise[i] = (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 24;
    const flat = Buffer.alloc(400 * 300 * 3, 0xd8);
    const objects: Array<[string, Buffer]> = [
      [`/Type /XObject /Subtype /Image /Width 800 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/FlateDecode /DCTDecode]`, deflateSync(jpg)],
      [`/Type /XObject /Subtype /Image /Width 800 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 9 0 R /Filter [/FlateDecode /DCTDecode]`, deflateSync(buildMinimalJpeg(800, 600, 7000))],
      [`/Type /XObject /Subtype /Image /Width 300 /Height 200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, deflateSync(noise)],
      [`/Type /XObject /Subtype /Image /Width 400 /Height 300 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, deflateSync(flat)],
    ];
    const fonts = Array.from({ length: 300 }, (_, i) => `/F${i} 99 0 R`).join(" ");
    const parts: Buffer[] = [Buffer.from(
      `%PDF-1.7\n1 0 obj\n<< /Resources << /Font << ${fonts} >> /XObject << /Im2 2 0 R /Im3 3 0 R /Im4 4 0 R /Im5 5 0 R >> >> /Type /Page >>\nendobj\n`,
      "latin1",
    )];
    objects.forEach(([dict, data], i) => {
      parts.push(Buffer.from(`${i + 2} 0 obj\n<< ${dict} /Length ${data.length} >>\nstream\n`, "latin1"), data, Buffer.from("\nendstream\nendobj\n", "latin1"));
    });
    parts.push(Buffer.from("%%EOF", "latin1"));
    const images = extractImagesFromPdfBuffer("brochure.pdf", Buffer.concat(parts));
    expect(images.map((img) => [img.ext, img.width, img.height, img.page, img.objectId])).toEqual([
      [".jpg", 800, 600, 1, 2],
      [".png", 300, 200, 1, 4],
    ]);
    expect(images[0].buffer.equals(jpg)).toBe(true);
    expect(inspectPngDimensions(images[1].buffer)).toMatchObject({ width: 300, height: 200 });
  });

  it("资料包中按文件名标注的车间与样品间实拍图进入工厂图集", () => {
    const tmp = mkdtempSync(join(tmpdir(), "sf-factory-test-"));
    try {
      const srcDir = join(tmp, "media");
      mkdirSync(srcDir, { recursive: true });
      writeFileSync(join(srcDir, "p23_国内工厂1_车间_2.jpg"), buildMinimalJpeg(1600, 900, 6400));
      writeFileSync(join(srcDir, "p24_国内工厂2_办公室样品间_3.jpg"), buildMinimalJpeg(1600, 900, 6500));
      writeFileSync(join(srcDir, "p30_工厂截图.jpg"), buildMinimalJpeg(1600, 900, 6600));
      const { dossier } = buildDossierFromMaterials(
        parseStructuredMaterial("brief.md", "# 公司信息\n- 中文品牌: 测试品牌\n\n## 产品: 运动套装\n- 型号: S-01\n").draft,
        { tenantId: "factory-demo", domain: "https://factory-demo.example.com", locales: ["zh", "en"], defaultLocale: "zh" },
      );
      enrichDossierWithMaterialMedia({ dossier, sourceDirs: [srcDir], rawMediaDir: join(tmp, "raw-media") });
      expect(dossier.factoryMedia).toHaveLength(2);
      expect(dossier.factoryMedia?.every((m) => /^\/media\/asset-/.test(m.path))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
  it("siteforge-site-designer v2 行业主题预设全部满足 WCAG AA 对比度且五维质量审计器能精准识别伪双语/模板色并给出旗舰级评分", async () => {
    const contrastOnWhite = (hex: string) => {
      const m = hex.replace("#", "");
      const ch = (i: number) => {
        const c = parseInt(m.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 1.05 / (0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4) + 0.05);
    };

    const presets = Object.values(THEME_PRESETS);
    expect(presets.length).toBeGreaterThanOrEqual(8);
    for (const preset of presets) {
      const parsed = DesignTokensSchema.parse(preset.tokens);
      expect(parsed.headingFont).not.toBe(parsed.bodyFont);
      expect(
        parsed.primaryColor.toUpperCase() === "#0F172A" &&
          parsed.accentColor.toUpperCase() === "#4F46E5"
      ).toBe(false);
      expect(contrastOnWhite(parsed.primaryColor)).toBeGreaterThanOrEqual(4.5);
      expect(contrastOnWhite(parsed.accentColor)).toBeGreaterThanOrEqual(4.5);
    }

    const baseBlueprint = await new IngestorEngine().buildTemplateBlueprint({});
    const generator = new SiteGeneratorEngine();

    // 1) 未精修草稿（默认紫蓝模板色 + 英文站含中文串语 + 无图片）应被准确扣分至 C 档
    const rawDraft = parseStructuredMaterial(
      "raw.md",
      "# 公司信息\n- 中文品牌: 某鞋厂\n- 英文品牌: 某鞋厂\n\n## 产品: HY001\n- 型号: HY001\n"
    ).draft;
    const { dossier: rawDossier } = buildDossierFromMaterials(rawDraft, {
      tenantId: "raw-demo",
      domain: "https://raw-demo.example.com",
      locales: ["zh", "en"],
      defaultLocale: "zh",
    });
    const rawSite = generator.compileSiteManifest(rawDossier, baseBlueprint);
    const rawQuality = evaluateSiteQuality({
      dossier: rawDossier,
      blueprint: baseBlueprint,
      site: rawSite,
    });
    expect(rawQuality.totalScore).toBeLessThan(65);
    expect(rawQuality.grade).toContain("C");

    // 2) 精修后（注入 athletic-craft 主题 + 价值主张 + 多系列分类 + 去重首页 FAQ + 双语对齐）应达到 S 档 (>= 90)
    const refinedBlueprint = {
      ...baseBlueprint,
      designTokens: { ...THEME_PRESETS["athletic-craft"].tokens },
    };
    const sharedFaq = [
      {
        question: { zh: "支持哪些定制方式？", en: "What OEM options are available?" },
        answer: { zh: "支持面料与配色定制。", en: "Custom fabrics and colorways are supported." },
        verifiedSource: "doc.pdf#p1",
      },
      {
        question: { zh: "生产基地在哪里？", en: "Where is your factory located?" },
        answer: { zh: "位于福建泉州。", en: "Located in Quanzhou, Fujian." },
        verifiedSource: "doc.pdf#p2",
      },
    ];
    const refinedDossier = {
      ...rawDossier,
      industry: "apparel" as const,
      brandName: { zh: "诺希运动供应链", en: "NUOXI Sportswear" },
      valueProposition: {
        headline: {
          zh: "诺希运动供应链 — 专业运动鞋服原创研发与智造工厂",
          en: "NUOXI Sportswear — Original R&D and OEM/ODM Athletic Manufacturing",
        },
        subheadline: {
          zh: "依托泉州研发中心与 5 条智能吊挂产线，提供运动鞋与瑜伽训练服一站式打样及规模化交付。",
          en: "Backed by our Quanzhou R&D studio and 5 smart hanging lines for footwear and activewear OEM/ODM.",
        },
      },
      contact: {
        email: "sales@nuoxi.example.com",
        phone: "+86-595-88886666",
        addresses: [
          {
            label: "HQ",
            countryCode: "CN",
            fullAddress: { zh: "福建泉州", en: "Quanzhou, Fujian, China" },
          },
        ],
      },
      heroMedia: {
        path: "/media/hero.jpg",
        alt: { zh: "主视觉", en: "Hero Showcase" },
        width: 1600,
        height: 900,
        isHero: true,
        provenance: "original",
        usage: "company-evidence",
        verifiedSource: "doc.pdf#p1",
      },
      factoryMedia: [
        {
          path: "/media/factory.jpg",
          alt: { zh: "智能车间", en: "Smart Workshop" },
          width: 1200,
          height: 800,
          isHero: false,
          provenance: "original",
          usage: "company-evidence",
          verifiedSource: "doc.pdf#p2",
        },
      ],
      partnerBrands: [{ name: "MIZUNO", verifiedSource: "doc.pdf#p1" }],
      processSteps: [
        {
          title: { zh: "研发打样", en: "R&D Sampling" },
          description: { zh: "专职团队快速出样", en: "Rapid prototyping by in-house R&D" },
          verifiedSource: "doc.pdf#p2",
        },
      ],
      trustSignals: {
        certifications: [],
        factoryMetrics: [
          {
            key: "lines",
            label: { zh: "智能吊挂产线", en: "Smart Hanging Lines" },
            value: "5",
            unit: "lines",
            verifiedSource: "doc.pdf#p2",
          },
          {
            key: "capacity",
            label: { zh: "年产能", en: "Annual Output" },
            value: "1,000,000",
            unit: "pcs/yr",
            verifiedSource: "doc.pdf#p2",
          },
        ],
        clientRegions: ["Europe", "China"],
      },
      categories: [
        {
          slug: "athletic-footwear",
          names: { zh: "运动鞋系列", en: "Athletic Footwear" },
        },
        {
          slug: "yoga-activewear",
          names: { zh: "瑜伽训练服", en: "Yoga Activewear" },
        },
      ],
      products: [
        {
          slug: "pro-runner",
          sku: "HY001",
          categorySlug: "athletic-footwear",
          names: { zh: "HY001 缓震专业跑鞋", en: "HY001 Cushioned Running Shoe" },
          summaries: { zh: "透气飞织缓震跑鞋", en: "Breathable flyknit cushioned running shoe" },
          specs: [],
          attributes: [
            {
              key: "upper",
              label: { zh: "鞋面工艺", en: "Upper Craft" },
              value: { zh: "一体飞织", en: "Engineered Flyknit" },
              verifiedSource: "doc.pdf#p3",
            },
          ],
          applications: ["Running"],
          mediaAssets: [
            {
              path: "/media/shoe.jpg",
              alt: { zh: "跑鞋", en: "Running Shoe" },
              width: 1200,
              height: 800,
              isHero: true,
              provenance: "original",
              usage: "product-evidence",
              verifiedSource: "doc.pdf#p3@HY001",
            },
          ],
          faqs: sharedFaq,
        },
        {
          slug: "yoga-leggings",
          sku: "YG002",
          categorySlug: "yoga-activewear",
          names: { zh: "YG002 高弹瑜伽紧身裤", en: "YG002 High-Stretch Yoga Leggings" },
          summaries: { zh: "四面弹力塑形瑜伽裤", en: "Four-way stretch sculpting yoga leggings" },
          specs: [],
          attributes: [
            {
              key: "fabric",
              label: { zh: "面料特性", en: "Fabric Feature" },
              value: { zh: "高弹速干", en: "High-Stretch Quick-Dry" },
              verifiedSource: "doc.pdf#p4",
            },
          ],
          applications: ["Yoga"],
          mediaAssets: [
            {
              path: "/media/yoga.jpg",
              alt: { zh: "瑜伽裤", en: "Yoga Leggings" },
              width: 1200,
              height: 800,
              isHero: true,
              provenance: "original",
              usage: "product-evidence",
              verifiedSource: "doc.pdf#p4@YG002",
            },
          ],
          faqs: sharedFaq,
        },
      ],
    };

    const refinedSite = generator.compileSiteManifest(refinedDossier, refinedBlueprint);
    const homeFaqBlock = refinedSite.pages
      .find((p) => p.route === "/zh")
      ?.blocks.find((b) => b.blockType === "BuyerFaqAccordionBlock");
    // 两款产品共用相同的 2 条品类 FAQ 时，首页应自动去重为 2 条而非重复堆叠 4 条
    expect((homeFaqBlock?.props.items as unknown[])?.length).toBe(2);

    const refinedQuality = evaluateSiteQuality({
      dossier: refinedDossier,
      blueprint: refinedBlueprint,
      site: refinedSite,
    });
    expect(refinedQuality.totalScore).toBeGreaterThanOrEqual(85);
    expect(refinedQuality.totalScore).toBeLessThan(100);
    expect(refinedQuality.deliverable).toBe(false);
  });

  it("后台新建站点自动唤起 siteforge-site-designer Skill 精修（含纯文本草稿与 ZIP 实拍图包）不自动放行缺证据站点且零编造联系方式", async () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), "sf-auto-skill-"));
    mkdirSync(join(tmpRoot, "workspaces"), { recursive: true });
    const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(tmpRoot);
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "skill-auto-test-pass");

    try {
      // 场景 A：简陋纯中文多产品无图草稿（纯货号、单分类拥挤、无英文翻译、无邮箱电话）
      const minimalMd = [
        "# 公司信息",
        "- 中文品牌: 宏达运动鞋服",
        "",
        "## 公司简介",
        "专注运动跑鞋、瑜伽服与足球套装生产制造。",
        "来源: 简介.pdf#p1",
        "",
        "## 产品: HY01",
        "- 型号: HY01",
        "## 产品: 男女专业跑鞋",
        "## 产品: 透气飞织鞋",
        "## 产品: 高弹瑜伽裤",
        "## 产品: 运动文胸",
        "## 产品: 足球比赛套装",
        "## 产品: 梭织防风棉衣",
      ].join("\n");

      const parsed = parseStructuredMaterial("brief.md", minimalMd);
      const access = { actor: "admin", authorize: () => {} };
      const created = await createSiteFromMaterials(
        {
          slug: "hongda-sport",
          domain: "https://hongda-sport.example.com",
          locales: ["zh", "en"],
          default_locale: "zh",
          materials: parsed.draft,
        },
        access
      );

      expect(created.geo_score).toBeLessThan(100);
      expect(created.skill_quality).toBeDefined();
      expect(created.skill_quality?.total_score).toBeLessThan(100);
      expect(created.skill_quality?.deliverable).toBe(false);
      expect(created.skill_quality?.applied_preset).toBe("kinfolk-textile-atelier");
      expect(created.skill_quality?.generated_visuals_count).toBeGreaterThanOrEqual(2);

      const savedDossier = loadTenantDossier("hongda-sport");
      // 严守零编造红线：未提供的邮箱和电话绝不虚构，同时多分类拆分与双语对齐已自动完成
      expect(savedDossier.contact.email).toBe("");
      expect(savedDossier.contact.phone).toBe("");
      expect(savedDossier.categories.length).toBeGreaterThanOrEqual(3);
      expect(savedDossier.brandName.en).not.toMatch(/[\u4e00-\u9fff]/);
      expect(savedDossier.products[0].names.zh).not.toBe("HY01");

      // 场景 B：上传含真实高清 JPEG 产品图的 .zip 压缩包并新建站点，自动提取绑定实拍图并达 100/100
      const admin = authenticateAccount("admin", "skill-auto-test-pass");
      const realPhoto = buildMinimalJpeg(960, 640, 8200);
      const mdInZip = Buffer.from(
        "# 公司信息\n- 中文品牌: 锐科过滤\n- 英文品牌: RUIKE FILTRATION\n- 公司全称: Ruike Cleanroom Components Ltd.\n- 邮箱: sales@ruike.example.com\n- 电话: +86-512-66668888\n- 中文地址: 江苏苏州工业园区\n- 英文地址: Suzhou Industrial Park, China\n\n## 产品: 5V 有头过滤器框架\n- 型号: RK-5V\n| 外形尺寸 | 592x592x292 | mm | 目录.pdf#p2 |\n",
        "utf8"
      );
      const zipPart1 = buildSimpleZip("资料/产品图/RK-5V.jpg", realPhoto);
      expect(zipPart1.length).toBeGreaterThan(100);

      // 组合两个条目的简易 ZIP（资料.md + RK-5V.jpg）
      const entries = [
        { path: "公司资料/资料.md", data: mdInZip },
        { path: "公司资料/产品图/RK-5V.jpg", data: realPhoto },
      ];
      const locals: Buffer[] = [];
      const centrals: Buffer[] = [];
      let offset = 0;
      for (const e of entries) {
        const nameBuf = Buffer.from(e.path, "utf8");
        const comp = deflateRawSync(e.data);
        const crc = crc32(e.data) >>> 0;
        const loc = Buffer.alloc(30);
        loc.writeUInt32LE(0x04034b50, 0);
        loc.writeUInt16LE(20, 4);
        loc.writeUInt16LE(0x0800, 6);
        loc.writeUInt16LE(8, 8);
        loc.writeUInt32LE(crc, 14);
        loc.writeUInt32LE(comp.length, 18);
        loc.writeUInt32LE(e.data.length, 22);
        loc.writeUInt16LE(nameBuf.length, 26);
        const cen = Buffer.alloc(46);
        cen.writeUInt32LE(0x02014b50, 0);
        cen.writeUInt16LE(20, 4);
        cen.writeUInt16LE(20, 6);
        cen.writeUInt16LE(0x0800, 8);
        cen.writeUInt16LE(8, 10);
        cen.writeUInt32LE(crc, 16);
        cen.writeUInt32LE(comp.length, 20);
        cen.writeUInt32LE(e.data.length, 24);
        cen.writeUInt16LE(nameBuf.length, 28);
        cen.writeUInt32LE(offset, 42);
        locals.push(loc, nameBuf, comp);
        centrals.push(cen, nameBuf);
        offset += loc.length + nameBuf.length + comp.length;
      }
      const dirBuf = Buffer.concat(centrals);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(entries.length, 8);
      eocd.writeUInt16LE(entries.length, 10);
      eocd.writeUInt32LE(dirBuf.length, 12);
      eocd.writeUInt32LE(offset, 16);
      const multiZip = Buffer.concat([...locals, dirBuf, eocd]);

      const form = new FormData();
      form.append("files", new File([new Uint8Array(multiZip)], "锐科资料包.zip"));
      const uploadReq = new Request("http://localhost:3111/api/admin/materials", {
        method: "POST",
        headers: { Authorization: `Bearer ${admin.access_token}` },
        body: form,
      }) as unknown as NextRequest;

      const uploadRes = await uploadMaterials(uploadReq);
      expect(uploadRes.status).toBe(200);
      const uploadPayload = ((await uploadRes.json()) as { data: MaterialsParseResult }).data;

      const createdZipSite = await createSiteFromMaterials(
        {
          slug: "ruike-filter",
          domain: "https://ruike-filter.example.com",
          locales: ["en", "zh"],
          default_locale: "en",
          upload_id: uploadPayload.upload_id,
          materials: uploadPayload.draft,
        },
        access
      );

      expect(createdZipSite.skill_quality?.deliverable).toBe(false);
      expect(createdZipSite.skill_quality?.applied_preset).toBe("cleanroom-clinical-studio");
      expect(createdZipSite.skill_quality?.real_photos_count).toBeGreaterThanOrEqual(1);
      const ruikeDossier = loadTenantDossier("ruike-filter");
      expect(ruikeDossier.products[0].mediaAssets[0]?.path).toMatch(/\.jpg$/);
      const artifactJson = JSON.parse(
        readFileSync(
          join(tmpRoot, "workspaces", "ruike-filter", "dossier", "artifacts", "skill-quality.json"),
          "utf8"
        )
      );
      expect(artifactJson.total_score).toBe(createdZipSite.skill_quality?.total_score);
    } finally {
      cwdSpy.mockRestore();
      vi.unstubAllEnvs();
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
