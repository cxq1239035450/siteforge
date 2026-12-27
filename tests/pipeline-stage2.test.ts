/**
 * @file Stage 2 管线与建站编译升级专项验收测试
 * @description 覆盖多行业预设分化、行业子画像同步、宽表 CSV 解析、全区块内容守卫、三档产品降级对齐、
 * 首页实拍轮播 SSOT、相关产品/同级分类/频次排序对比表、自适应列数与画幅，以及偏好持久化与对话撤销重编。
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CreateSiteFromDossierInputSchema,
  EnterpriseDossierSchema,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import { REGISTERED_CORE_BLOCKS, validateBlockInstance } from "@siteforge/blocks";
import {
  IngestorEngine,
  SECTION_PATTERN_BLOCKS,
  parseStructuredMaterial,
} from "@siteforge/ingestor";
import {
  FLUID_CONTROL_ATTRIBUTE_TEMPLATES,
  INDUSTRY_ATTRIBUTE_TEMPLATES,
  SiteGeneratorEngine,
  checkDelivery,
  classifyProductTier,
  evaluateBuildReadiness,
  evaluatePageManifest,
  missingIndustryAttributes,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import { auditContentQuality } from "@siteforge/seo-geo";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";
import { factGaps, mediaGaps } from "../apps/platform/src/lib/build-gates";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import {
  THEME_PRESETS,
  applyDeterministicSkillRefinement,
  contrastWithWhite,
  evaluateSiteQuality,
  selectBestThemePreset,
} from "../apps/platform/src/lib/site-designer-skill";
import { optimizeSite, undoOptimize } from "../apps/platform/src/lib/site-optimizer";
import {
  applyLongTermPreferences,
  readTenantPreferences,
  recordTenantPreference,
} from "../apps/platform/src/lib/tenant-preferences";

const generator = new SiteGeneratorEngine();
const ingestor = new IngestorEngine();

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-stage2-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "stage2-admin-pw");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", "stage2-tenant-pw");
  agentMock.getAgentStatus.mockReturnValue({ configured: false, provider: "none", engine: "none" });
  agentMock.runAgentTask.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** 构造通用 CNC 数控装备档案用于验证无阀门串味与多语种输出。 */
function makeCncDossier(withPhotos = false): EnterpriseDossier {
  const makeMedia = (file: string, isHero = false) => ({
    path: `/media/${file}`,
    alt: { en: file, zh: file, vi: file },
    width: 1200,
    height: 800,
    isHero,
    verifiedSource: `catalog.pdf#${file}`,
  });
  return EnterpriseDossierSchema.parse({
    tenantId: "cnc-stage2",
    industry: "industrial",
    brandName: { en: "Kestrel CNC", zh: "隼科数控", vi: "Kestrel CNC" },
    legalName: "Kestrel Precision Machinery Co., Ltd.",
    foundedYear: 2015,
    locales: ["en", "zh", "vi"],
    defaultLocale: "en",
    domain: "https://kestrel-cnc.example.com",
    customHostnames: [],
    ...(withPhotos
      ? {
          heroMedia: makeMedia("cnc-hero.jpg", true),
          factoryMedia: [makeMedia("cnc-workshop.jpg", false)],
        }
      : {}),
    contact: {
      email: "sales@kestrel-cnc.example.com",
      phone: "+86-755-66661234",
      addresses: [
        {
          label: "Factory",
          countryCode: "CN",
          fullAddress: {
            en: "Shenzhen Industrial Park",
            zh: "深圳工业园区",
            vi: "Khu công nghiệp Thâm Quyến",
          },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015"],
      factoryMetrics: [
        {
          key: "plant",
          label: { en: "Plant Area", zh: "厂房面积", vi: "Diện tích nhà máy" },
          value: "12,000",
          unit: "m²",
          verifiedSource: "profile.pdf#p2",
        },
      ],
      clientRegions: ["Europe", "Southeast Asia"],
    },
    categories: [
      {
        slug: "machining-centers",
        names: { en: "Machining Centers", zh: "数控加工中心", vi: "Trung tâm gia công CNC" },
        descriptions: { en: "5-axis CNC centers.", zh: "五轴数控加工中心。", vi: "Trung tâm gia công 5 trục." },
      },
      {
        slug: "polishing-cells",
        names: { en: "Polishing Cells", zh: "自动化抛光单元", vi: "Trạm đánh bóng tự động" },
        descriptions: { en: "Robotic polishing.", zh: "机器人抛光单元。", vi: "Đánh bóng bằng robot." },
      },
    ],
    products: [
      {
        slug: "kc-500",
        sku: "KC-500",
        categorySlug: "machining-centers",
        names: { en: "KC-500 5-Axis CNC Mill", zh: "KC-500 五轴数控铣床", vi: "KC-500 Máy phay CNC 5 trục" },
        summaries: {
          en: "High-rigidity 5-axis machining center with 15 kW spindle.",
          zh: "高刚性 15 kW 五轴数控加工中心。",
          vi: "Trung tâm gia công 5 trục công suất 15 kW.",
        },
        specs: [
          { key: "rare_axis", label: { en: "Rotary Tilt", zh: "旋转角度", vi: "Góc nghiêng" }, value: "120", unit: "deg", verifiedSource: "spec.pdf#p1" },
          { key: "power", label: { en: "Spindle Power", zh: "主轴功率", vi: "Công suất trục chính" }, value: "15", unit: "kW", verifiedSource: "spec.pdf#p1" },
          { key: "accuracy", label: { en: "Repeatability", zh: "重复定位精度", vi: "Độ lặp lại" }, value: "±0.005", unit: "mm", verifiedSource: "spec.pdf#p1" },
        ],
        applications: ["Aerospace brackets"],
        mediaAssets: withPhotos ? [makeMedia("kc-500.jpg", true)] : [],
        faqs: [],
      },
      {
        slug: "kc-800",
        sku: "KC-800",
        categorySlug: "machining-centers",
        names: { en: "KC-800 Heavy CNC Center", zh: "KC-800 重型数控加工中心", vi: "KC-800 Trung tâm CNC hạng nặng" },
        summaries: {
          en: "Heavy-duty gantry center for aluminum and steel dies.",
          zh: "面向铝模与钢模的重型龙门加工中心。",
          vi: "Trung tâm gia công giàn hạng nặng.",
        },
        specs: [
          { key: "power", label: { en: "Spindle Power", zh: "主轴功率", vi: "Công suất trục chính" }, value: "22", unit: "kW", verifiedSource: "spec.pdf#p2" },
          { key: "accuracy", label: { en: "Repeatability", zh: "重复定位精度", vi: "Độ lặp lại" }, value: "±0.008", unit: "mm", verifiedSource: "spec.pdf#p2" },
          { key: "table_load", label: { en: "Table Load", zh: "工作台载重", vi: "Tải trọng bàn" }, value: "1200", unit: "kg", verifiedSource: "spec.pdf#p2" },
        ],
        applications: ["Mold making"],
        mediaAssets: withPhotos ? [makeMedia("kc-800.jpg", true)] : [],
        faqs: [],
      },
      {
        slug: "kp-200",
        sku: "KP-200",
        categorySlug: "polishing-cells",
        names: { en: "KP-200 Robotic Polisher", zh: "KP-200 机器人抛光站", vi: "KP-200 Trạm đánh bóng robot" },
        summaries: {
          en: "Dual-spindle robotic polishing cell for sanitary hardware.",
          zh: "面向卫浴五金的双主轴机器人抛光工作站。",
          vi: "Trạm đánh bóng robot hai trục chính.",
        },
        specs: [
          { key: "power", label: { en: "Spindle Power", zh: "主轴功率", vi: "Công suất trục chính" }, value: "7.5", unit: "kW", verifiedSource: "spec.pdf#p3" },
          { key: "accuracy", label: { en: "Repeatability", zh: "重复定位精度", vi: "Độ lặp lại" }, value: "±0.02", unit: "mm", verifiedSource: "spec.pdf#p3" },
          { key: "table_load", label: { en: "Table Load", zh: "工作台载重", vi: "Tải trọng bàn" }, value: "300", unit: "kg", verifiedSource: "spec.pdf#p3" },
        ],
        applications: ["Sanitary hardware"],
        mediaAssets: withPhotos ? [makeMedia("kp-200.jpg", true)] : [],
        faqs: [],
      },
    ],
  });
}

describe("Deliverable 1：去单站过拟合、多行业主题预设与统一行业子画像", () => {
  it("precision-cnc 与 industrial-valve 视觉彻底分化，并新增 electronics-oem 与 medical-clean 预设", () => {
    const cnc = THEME_PRESETS["precision-cnc"];
    const valve = THEME_PRESETS["industrial-valve"];
    const electronics = THEME_PRESETS["electronics-oem"];
    const medical = THEME_PRESETS["medical-clean"];

    expect(cnc.tokens.primaryColor).not.toBe(valve.tokens.primaryColor);
    expect(cnc.tokens.accentColor).not.toBe(valve.tokens.accentColor);
    expect(cnc.tokens.surfaceColor).not.toBe(valve.tokens.surfaceColor);
    expect(cnc.tokens.heroVariant).not.toBe(valve.tokens.heroVariant);
    expect(electronics).toBeDefined();
    expect(medical).toBeDefined();

    for (const preset of [cnc, valve, electronics, medical]) {
      expect(contrastWithWhite(preset.tokens.primaryColor)).toBeGreaterThanOrEqual(4.5);
      expect(contrastWithWhite(preset.tokens.accentColor)).toBeGreaterThanOrEqual(4.5);
      expect(preset.tokens.headingFont).not.toBe(preset.tokens.bodyFont);
    }

    const base = makeCncDossier();
    expect(selectBestThemePreset(base).id).toBe("precision-cnc");

    const pcbaDossier = EnterpriseDossierSchema.parse({
      ...base,
      tenantId: "pcba-oem",
      industry: "components",
      brandName: { en: "Nova PCBA", zh: "诺华电路板" },
      categories: [{ slug: "pcba", names: { en: "PCBA Assemblies", zh: "PCBA 电子装联" } }],
    });
    expect(selectBestThemePreset(pcbaDossier).id).toBe("electronics-oem");

    const medDossier = EnterpriseDossierSchema.parse({
      ...base,
      tenantId: "med-clean",
      industry: "general",
      brandName: { en: "MediPure Clinical", zh: "美迪洁医疗器械" },
      categories: [{ slug: "sterile", names: { en: "Sterile Surgical Supplies", zh: "无菌手术耗材" } }],
    });
    expect(selectBestThemePreset(medDossier).id).toBe("medical-clean");
  });

  it("readiness 工业默认属性模板不再泄漏阀门术语，仅流体控制子画像启用阀门模板", () => {
    const industrialCorpus = JSON.stringify(INDUSTRY_ATTRIBUTE_TEMPLATES.industrial);
    expect(industrialCorpus).not.toMatch(/阀体|API 6D|WCB|CF8M/);
    expect(JSON.stringify(FLUID_CONTROL_ATTRIBUTE_TEMPLATES)).toContain("阀体材质");

    const cncDossier = makeCncDossier();
    cncDossier.products[0].specs = [];
    const cncMissing = missingIndustryAttributes(cncDossier.products[0], "industrial", "cnc-machining");
    expect(cncMissing.map((m) => m.labelZh).join(" ")).not.toContain("阀体");

    const valveMissing = missingIndustryAttributes(cncDossier.products[0], "industrial", "fluid-control");
    expect(valveMissing.map((m) => m.labelZh).join(" ")).toContain("阀体");
  });

  it("navigation 与 context 共享统一子画像，并向三语区块下发 filterPlaceholder / checklist / eyebrow", async () => {
    const blueprint = await ingestor.buildTemplateBlueprint({});

    // 1. 阀门子画像：导航与正文一致使用 Products / 产品中心 / Sản phẩm
    const valveDossier = EnterpriseDossierSchema.parse({
      ...makeCncDossier(),
      tenantId: "valve-sync",
      brandName: { en: "Delta Valve", zh: "德尔塔阀门", vi: "Delta Valve" },
      categories: [
        { slug: "control-valves", names: { en: "Control Valves", zh: "调节阀", vi: "Van điều khiển" } },
      ],
    });
    valveDossier.products.forEach((p) => (p.categorySlug = "control-valves"));
    const valveSite = generator.compileSiteManifest(valveDossier, blueprint);
    expect(valveSite.navigation.en[1].label).toBe("Products");
    expect(valveSite.navigation.zh[1].label).toBe("产品中心");
    expect(valveSite.navigation.vi[1].label).toBe("Sản phẩm");

    // 2. CNC 数控站：零阀门文案，中英越三语均产出本地化 eyebrow、filterPlaceholder 与 checklist
    const cncSite = generator.compileSiteManifest(makeCncDossier(), blueprint);
    for (const [locale, expectedEyebrow] of [
      ["en", "DIRECT FACTORY INQUIRY"],
      ["zh", "在线询盘"],
      ["vi", "YÊU CẦU BÁO GIÁ"],
    ] as const) {
      const home = cncSite.pages.find((p) => p.route === `/${locale}`)!;
      const rfq = home.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")!;
      const showcase = home.blocks.find((b) => b.blockType === "ProductShowcaseGridBlock")!;
      expect(rfq.props.eyebrow).toBe(expectedEyebrow);
      expect(typeof rfq.props.checklistTitle).toBe("string");
      expect(Array.isArray(rfq.props.checklistItems)).toBe(true);
      expect(JSON.stringify(rfq.props)).not.toMatch(/operating temperature & pressure|压力等级|DN100|PN40|valve/i);
      expect(typeof showcase.props.filterPlaceholder).toBe("string");
      expect(String(showcase.props.filterPlaceholder)).not.toMatch(/DN100|PN40|WCB|valve/i);
    }
  });
});

describe("Deliverable 2：区块注册、非破坏骨架排布、偏好持久化与对话结构调整", () => {
  it("REGISTERED_CORE_BLOCKS 包含全部核心展示区块，reference-style 直接映射 process 与 logos", () => {
    for (const block of [
      "ProductShowcaseGridBlock",
      "BrandLogoWallBlock",
      "ProcessTimelineBlock",
      "TopicIndexBlock",
    ] as const) {
      expect(REGISTERED_CORE_BLOCKS).toContain(block);
    }
    expect(SECTION_PATTERN_BLOCKS.process.blockType).toBe("ProcessTimelineBlock");
    expect(SECTION_PATTERN_BLOCKS.logos.blockType).toBe("BrandLogoWallBlock");

    const html = `<html><body>
      <section class="hero"><h1>Industrial Maker</h1></section>
      <section class="partners"><h2>Trusted Partners</h2><p>OEM clients</p></section>
      <section class="process"><h2>Manufacturing Process</h2><p>Step 1 to 3</p></section>
      <section class="contact"><h2>Contact</h2><form><input name="email"></form></section>
    </body></html>`;
    const analyzed = ingestor.analyzeHtmlToBlueprint(html);
    expect(analyzed.matchedBlocks).toContain("BrandLogoWallBlock");
    expect(analyzed.matchedBlocks).toContain("ProcessTimelineBlock");
    expect(analyzed.unmatchedSectionsForForge.map((s) => s.suggestedBlockName)).not.toContain("ProcessStepsBlock");
    expect(analyzed.unmatchedSectionsForForge.map((s) => s.suggestedBlockName)).not.toContain("LogoWallBlock");
  });

  it("tenant-preferences 持久化并回填 blockVariants 与 themeOverrides", async () => {
    const dossierDir = join(root, "workspaces", "pref-v2", "dossier");
    mkdirSync(dossierDir, { recursive: true });
    recordTenantPreference(dossierDir, {
      id: "turn-pref-1",
      message: "保存区块变体和圆角变量",
      changes: [{ field: "primary_color", before: "#0F172A", after: "#0F2942" }],
      longTerm: true,
      blockVariants: { FactoryProofGalleryBlock: { variant: "editorial-dossier", tone: "dark" } },
      themeOverrides: { containerMaxPx: 1320, cardRadiusPx: 12 },
    });

    const prefs = readTenantPreferences(dossierDir);
    expect(prefs.long_term.blockVariants?.FactoryProofGalleryBlock).toEqual({
      variant: "editorial-dossier",
      tone: "dark",
    });
    expect(prefs.long_term.themeOverrides).toEqual({ containerMaxPx: 1320, cardRadiusPx: 12 });

    const freshBp = await ingestor.buildTemplateBlueprint({});
    const applied = applyLongTermPreferences(dossierDir, freshBp.designTokens, freshBp);
    expect(applied).toEqual(expect.arrayContaining(["primaryColor", "themeOverrides", "blockVariants"]));
    expect(freshBp.designTokens.themeOverrides).toEqual({ containerMaxPx: 1320, cardRadiusPx: 12 });
    expect(freshBp.blockVariants?.FactoryProofGalleryBlock).toEqual({
      variant: "editorial-dossier",
      tone: "dark",
    });
  });

  it("site-optimizer 支持在可编辑蓝图上应用 journey/detail，且 undoOptimize 重编预览产物", async () => {
    const slug = "opt-sync-demo";
    await createAndProvisionSite(
      CreateSiteFromDossierInputSchema.parse({
        slug,
        brand_en: "Optima CNC",
        brand_zh: "优迈数控",
        legal_name: "Optima CNC Machinery Co., Ltd.",
        domain: "https://optima-cnc.example.com",
        locales: ["en", "zh"],
        default_locale: "en",
        contact_email: "sales@optima-cnc.example.com",
        contact_phone: "+86-755-88889999",
        address_en: "No. 12 Tech Ave, Shenzhen",
        address_zh: "深圳市科技大道 12 号",
        certifications: ["ISO 9001"],
        initial_product_name_en: "OC-300 CNC Mill",
        initial_product_name_zh: "OC-300 数控铣床",
        initial_product_sku: "OC-300",
        initial_specs_markdown: "| Power | 12 | kW | spec.pdf#p1 |\n| Weight | 1800 | kg | spec.pdf#p2 |",
      })
    );

    const paths = resolveTenantWorkspacePaths(root, slug);
    const beforeSite = JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf8"));
    const originalPrimary = beforeSite.designTokens.primaryColor;

    agentMock.getAgentStatus.mockReturnValue({ configured: true, provider: "codex-cli", engine: "codex-cli" });
    agentMock.runAgentTask.mockResolvedValue({
      text: JSON.stringify({
        hero: "centered",
        cards: "keep",
        journey: "comparison",
        detail: "sampling",
        surface_mood: "keep",
        density: "keep",
        section_rhythm: "keep",
        button_style: "keep",
        media_frame: "keep",
        typography_mood: "keep",
        primary_color: "#1E3A8A",
        accent_color: "keep",
        reply: "首页改为参数对比优先，详情页优先展示问答，主色换深蓝。",
      }),
      engine: "codex-cli",
      runId: "run-opt-journey",
    });

    const applied = await optimizeSite(slug, "首页先放参数对比，主色换深蓝", "admin");
    expect(applied.turn.status).toBe("applied");
    expect(applied.turn.changes.map((c) => c.field)).toEqual(
      expect.arrayContaining(["hero", "journey", "detail", "primary_color"])
    );
    expect(applied.turn.ignored).toEqual([]);

    const undone = await undoOptimize(slug, "admin");
    expect(undone.turn.status).toBe("undone");
    const restoredSite = JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf8"));
    expect(restoredSite.designTokens.primaryColor).toBe(originalPrimary);
  });
});

describe("Deliverable 3：三档降级策略对齐、全区块内容守卫与全变体自愈", () => {
  it("inquiry-detail 产品在 factGaps / mediaGaps 仅记非阻断审阅提示，checkDelivery 不再硬阻断缺数值规格", async () => {
    const dossier = makeCncDossier(false);
    dossier.products[0].specs = [];
    expect(classifyProductTier(dossier.products[0])).toBe("inquiry-detail");

    const paths = resolveTenantWorkspacePaths(root, dossier.tenantId);
    const fGaps = factGaps(dossier);
    const mGaps = mediaGaps(dossier, paths);
    expect(fGaps.find((g) => g.code === "spec-missing")).toMatchObject({
      severity: "warning",
      status: "review",
    });
    expect(mGaps.find((g) => g.code === "photo-missing")).toMatchObject({
      severity: "warning",
      status: "review",
    });

    const blueprint = await ingestor.buildTemplateBlueprint({});
    const site = generator.compileSiteManifest(dossier, blueprint);
    const blockers = checkDelivery(dossier, site);
    expect(blockers.some((b) => b.includes("缺少数值规格"))).toBe(false);
  });

  it("content-guard 扫描 slides 与全部区块并检查编译后摘要同质性；page-manifest 捕获幻灯片死链", async () => {
    const dossier = makeCncDossier(true);
    const blueprint = await ingestor.buildTemplateBlueprint({});
    const site = generator.compileSiteManifest(dossier, blueprint);

    // 1. 注入幻灯片 AI 腔与无效 ctaHref，以及 FactoryProofGallery / RfqInquiryForm 的夸大词
    const homeEn = site.pages.find((p) => p.route === "/en")!;
    const hero = homeEn.blocks.find((b) => b.blockType === "HeroMetricsBlock")!;
    const slides = hero.props.slides as Array<{ headline: string; ctaHref: string }>;
    expect(slides.length).toBeGreaterThanOrEqual(2);
    slides[1].headline = "World-class revolutionary machining bay";
    slides[1].ctaHref = "/en/broken-slide-route";

    const manifest = evaluatePageManifest(dossier, site, generator.generateSitemapXml(site));
    expect(manifest.passed).toBe(false);
    expect(
      manifest.checks.some(
        (c) => c.code === "manifest-internal-deadlink" && c.reason.includes("/en/broken-slide-route")
      )
    ).toBe(true);

    const guard = auditContentQuality(dossier, site);
    expect(guard.some((f) => f.code === "content-ai-fluff")).toBe(true);
    expect(guard.some((f) => f.code === "content-invalid-cta" && f.evidence?.includes("slides[1].ctaHref"))).toBe(true);

    // 2. 确定性摘要合成结合属性与参数区分每款 SKU，避免自触发 content-homogeneity
    const fourProdDossier = makeCncDossier(false);
    fourProdDossier.products = [0, 1, 2, 3].map((idx) => ({
      slug: `model-${idx + 1}`,
      sku: `M-${idx + 1}`,
      categorySlug: "machining-centers",
      names: { en: `M-${idx + 1}`, zh: `M-${idx + 1}`, vi: `M-${idx + 1}` },
      summaries: { en: `M-${idx + 1}`, zh: `M-${idx + 1}`, vi: `M-${idx + 1}` },
      specs: [],
      attributes: [
        {
          key: "spindle",
          label: { en: "Spindle Type", zh: "主轴类型" },
          value: { en: ["BT40 Direct", "HSK-A63", "BT50 Gear", "HSK-E40"][idx], zh: ["BT40直连", "HSK-A63", "BT50齿轮", "HSK-E40"][idx] },
          verifiedSource: `spec.pdf#p${idx + 1}`,
        },
      ],
      applications: [],
      mediaAssets: [],
      faqs: [],
    }));
    const bp = await ingestor.buildTemplateBlueprint({});
    applyDeterministicSkillRefinement({ dossier: fourProdDossier, blueprint: bp });
    const compiledFour = generator.compileSiteManifest(fourProdDossier, bp);
    const guardFour = auditContentQuality(fourProdDossier, compiledFour);
    expect(guardFour.some((f) => f.code === "content-homogeneity")).toBe(false);

    // 3. evaluateSiteQuality 在磁盘尚未写出 sitemap.xml 时也能运行内存 sitemap 1:1 对账
    const evalRes = evaluateSiteQuality({ dossier: fourProdDossier, blueprint: bp, site: compiledFour });
    expect(evalRes.pageManifest.passed).toBe(true);
    expect(evalRes.pageManifest.sitemap_missing).toEqual([]);
  });

  it("forgeFixer 自动修复 editorial-fullbleed 与 split 首屏对比度问题", async () => {
    const dossier = makeCncDossier(false);
    const blueprint = await ingestor.buildTemplateBlueprint({});
    blueprint.designTokens.heroVariant = "split";
    blueprint.designTokens.surfaceColor = "#FFFFFF";
    blueprint.designTokens.textColor = "#D4D4D8";

    const { run } = await runSiteBuild({
      workspaceRoot: root,
      slug: "split-contrast-heal",
      mode: "create",
      source: "admin",
      dossier: { ...dossier, tenantId: "split-contrast-heal", domain: "https://split-heal.example.com" },
      forgeMode: "layout-only",
      reworkEnabled: true,
      collectReference: async () => ({ blueprint, skipped: true, summary: "测试 split 对比度返工" }),
    });
    expect(run.rework.length).toBeGreaterThanOrEqual(1);
    expect(run.rework[0].dispatched[0].actions).toContain("darken-hero-text");
    expect(run.open_findings.some((f) => f.code === "contrast-hero")).toBe(false);
  });
});

describe("Deliverable 4：多行业编译增强与宽格式 B2B 规格表解析", () => {
  it("有 >=2 张独立实拍图时编译首页 slides，无图站点不生成虚假占位轮播", async () => {
    const blueprint = await ingestor.buildTemplateBlueprint({});
    const withPhotos = generator.compileSiteManifest(makeCncDossier(true), blueprint);
    const homePhotosHero = withPhotos.pages.find((p) => p.route === "/en")!.blocks[0];
    const slides = homePhotosHero.props.slides as Array<{ id: string; image?: { src: string }; ctaHref: string }>;
    expect(Array.isArray(slides)).toBe(true);
    expect(slides.length).toBeGreaterThanOrEqual(3);
    expect(new Set(slides.map((s) => s.image?.src)).size).toBe(slides.length);
    for (const page of withPhotos.pages) {
      for (const block of page.blocks) {
        expect(validateBlockInstance(block).valid).toBe(true);
      }
    }

    const noPhotos = generator.compileSiteManifest(makeCncDossier(false), blueprint);
    const homeNoPhotosHero = noPhotos.pages.find((p) => p.route === "/en")!.blocks[0];
    expect(homeNoPhotosHero.props.slides).toBeUndefined();
  });

  it("详情页输出 relatedProducts 并保留单图 gallery，分类页输出 siblingCategories，对比表按跨款覆盖频次排序", async () => {
    const blueprint = await ingestor.buildTemplateBlueprint({});
    const site = generator.compileSiteManifest(makeCncDossier(true), blueprint);

    // 1. 详情页 relatedProducts 与单图 gallery / galleryImages
    const detail = site.pages.find((p) => p.route === "/en/products/kc-500")!;
    const hero = detail.blocks.find((b) => b.blockType === "HeroMetricsBlock")!;
    const specTable = detail.blocks.find((b) => b.blockType === "ProductSpecTableBlock")!;
    expect(hero.props.galleryImages).toHaveLength(1);
    expect(specTable.props.gallery).toHaveLength(1);
    const related = specTable.props.relatedProducts as Array<{ slug: string }>;
    expect(related.map((r) => r.slug)).toEqual(["kc-800", "kp-200"]);

    // 2. 分类页 siblingCategories
    const catPage = site.pages.find((p) => p.route === "/en/categories/machining-centers")!;
    const catShowcase = catPage.blocks.find((b) => b.blockType === "ProductShowcaseGridBlock")!;
    expect(catShowcase.props.siblingCategories).toEqual([
      { name: "Machining Centers", href: "/en/categories/machining-centers", count: 2, active: true },
      { name: "Polishing Cells", href: "/en/categories/polishing-cells", count: 1, active: false },
    ]);

    // 3. 对比表按跨产品覆盖频次排序（power 与 accuracy 覆盖 3 款，table_load 覆盖 2 款，rare_axis 仅 1 款排最后）
    const homeComparison = site.pages
      .find((p) => p.route === "/en")!
      .blocks.find((b) => b.blockType === "ComparisonMatrixBlock")!;
    const colKeys = (homeComparison.props.specColumns as Array<{ key: string }>).map((c) => c.key);
    expect(colKeys.slice(0, 3)).toEqual(["power", "accuracy", "table_load"]);
    expect(colKeys[3]).toBe("rare_axis");

    // 4. 自适应列数、行业画幅与交替底色 tone
    const homeShowcase = site.pages
      .find((p) => p.route === "/en")!
      .blocks.find((b) => b.blockType === "ProductShowcaseGridBlock")!;
    expect(homeShowcase.presentation?.columns).toBe("3");
    expect(homeShowcase.presentation?.mediaRatio).toBe("4:3");

    const homeBlocks = site.pages.find((p) => p.route === "/en")!.blocks;
    const tones = homeBlocks.slice(1).map((b) => b.presentation?.tone ?? "default");
    for (let i = 1; i < tones.length; i++) {
      expect(tones[i]).not.toBe(tones[i - 1]);
    }
  });

  it("materials.ts 支持宽格式 B2B 规格矩阵 CSV（含列头单位拆分与定性属性归类）", () => {
    const wideCsv = [
      "SKU,Product Name,Category,Rated Power (kW),Working Area (mm),Repeatability,Body Material,Applications,Source",
      'LC-3015,"Fiber Laser 3kW / 3千瓦光纤激光切割机",Fiber Lasers,3,3000x1500,±0.02 mm,Carbon Steel,"Sheet Metal, Cabinets",brochure.pdf#p2',
      'LC-6025,"Heavy Laser 12kW / 12千瓦重型激光",Fiber Lasers,12,6050x2550,±0.03 mm,Welded Steel Frame,Shipbuilding,brochure.pdf#p4',
    ].join("\n");

    const parsed = parseStructuredMaterial("laser-matrix.csv", wideCsv);
    expect(parsed.recognized).toBe(true);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.draft.products).toHaveLength(2);
    expect(parsed.draft.categories[0].slug).toBe("fiber-lasers");

    const first = parsed.draft.products[0];
    expect(first.sku).toBe("LC-3015");
    expect(first.names).toEqual({ en: "Fiber Laser 3kW", zh: "3千瓦光纤激光切割机" });
    expect(first.applications).toEqual(["Sheet Metal", "Cabinets"]);
    expect(first.specs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "rated_power", value: "3", unit: "kW", verifiedSource: "brochure.pdf#p2" }),
        expect.objectContaining({ key: "working_area", value: "3000x1500", unit: "mm", verifiedSource: "brochure.pdf#p2" }),
        expect.objectContaining({ key: "repeatability", value: "±0.02", unit: "mm", verifiedSource: "brochure.pdf#p2" }),
      ])
    );
    expect(first.attributes).toEqual([
      expect.objectContaining({
        key: "body_material",
        value: { en: "Carbon Steel" },
        verifiedSource: "brochure.pdf#p2",
      }),
    ]);
  });
});
