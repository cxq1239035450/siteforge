/**
 * @file 6-Agent 流水线 B2B 组件模板库桥接、DESIGN.md 增强与源码锻造提示词单测
 * @description 覆盖纯 TS B2B 模板目录完整性、跨行业确定性选型、designBrief 显式覆写、
 * DESIGN.md（含 WCAG AA 像素采样色与产品图防裁切契约）、ForgeSitePlanSchema 向后兼容，
 * 以及 code-forge 提示词注入与 onAgentTelemetry 阶段遥测上报。
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  type EnterpriseDossier,
  type MediaProfile,
} from "@siteforge/contracts";
import {
  FORGE_B2B_BANNER_PATTERNS,
  FORGE_B2B_MOTION_PATTERNS,
  FORGE_B2B_NAV_PATTERNS,
  FORGE_B2B_WIDGET_PATTERNS,
  ForgeSitePlanSchema,
  PLAN_JSON_SCHEMA,
  buildPlanPrompt,
  buildRound1Prompt,
  buildRound2Prompt,
  forgeCustomSite,
  parseDesignBriefB2bHints,
  renderForgeB2bPatternGuidance,
  resolveTenantWorkspacePaths,
  selectForgeB2bPatterns,
  summarizeDossierForPrompt,
  type ForgeAgentTelemetryEvent,
} from "@siteforge/generator";
import {
  FORGE_DESIGN_DOC_FILE,
  FORGE_DESIGN_RECIPES,
  computeHexContrastRatio,
  isWcagAaCompliantHex,
  renderForgeDesignMarkdown,
  resolveForgeDesignRecipe,
  writeForgeDesignMarkdown,
} from "../packages/generator/src/forge-design-recipes";
import {
  FORGE_NEXT_BUILD_MODE_FILE,
  isUnfixableLockedAssetIssue,
  resolveTargetedReworkFiles,
  syncForgeNextBuildCache,
} from "../packages/generator/src/code-forge";
import * as agyCli from "../packages/adapters/src/agy-cli";
import * as agyForge from "../packages/adapters/src/agy-forge";

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

/** 构造按行业/赛道与产品规模定制的测试企业档案。 */
function makeDossier(params: {
  tenantId: string;
  industry: "industrial" | "apparel" | "components" | "general";
  subVertical?: string;
  brandEn: string;
  brandZh: string;
  summaryEn: string;
  categorySlugs?: string[];
  productCount?: number;
  certifications?: string[];
  includeHeroMedia?: boolean;
  includeProcessSteps?: boolean;
}): EnterpriseDossier {
  const categorySlugs = params.categorySlugs ?? ["core-series"];
  const productCount = params.productCount ?? 4;
  const products = Array.from({ length: productCount }, (_, index) => {
    const n = index + 1;
    const categorySlug = categorySlugs[index % categorySlugs.length];
    return {
      slug: `${categorySlug}-model-${n}`,
      sku: `MDL-${String(n).padStart(3, "0")}`,
      categorySlug,
      names: { en: `${params.brandEn} Model ${n}`, zh: `${params.brandZh} 型号 ${n}` },
      summaries: {
        en: `${params.summaryEn} Verified B2B batch unit #${n}.`,
        zh: `${params.brandZh} 核验工业型号 ${n}。`,
      },
      specs: [
        {
          key: "accuracy",
          label: { en: "Accuracy", zh: "精度" },
          value: `±0.0${n}%`,
          verifiedSource: `datasheet.pdf#p${n}`,
        },
        {
          key: "material",
          label: { en: "Material", zh: "材质" },
          value: "316L",
          verifiedSource: `datasheet.pdf#p${n}`,
        },
      ],
      applications: [`Application ${n}`],
      mediaAssets: [
        {
          path: `/media/product-${n}.png`,
          alt: { en: `${params.brandEn} product ${n}`, zh: `${params.brandZh} 产品 ${n}` },
          width: 900,
          height: 1200,
          isHero: n === 1,
          mediaRole: "cutout" as const,
          provenance: "original" as const,
          verifiedSource: `catalog.pdf#p${n}`,
        },
      ],
      faqs: [],
    };
  });

  return EnterpriseDossierSchema.parse({
    tenantId: params.tenantId,
    industry: params.industry,
    ...(params.subVertical ? { subVertical: params.subVertical } : {}),
    brandName: { en: params.brandEn, zh: params.brandZh },
    legalName: `${params.brandEn} Manufacturing Co., Ltd.`,
    foundedYear: 2012,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: `https://${params.tenantId}.example.com`,
    customHostnames: [],
    ...(params.includeHeroMedia !== false
      ? {
          heroMedia: {
            path: "/media/hero-factory.jpg",
            alt: { en: `${params.brandEn} workshop`, zh: `${params.brandZh} 工厂实景` },
            width: 1600,
            height: 900,
            isHero: true,
            mediaRole: "hero" as const,
            provenance: "original" as const,
            verifiedSource: "profile.pdf#p1",
          },
        }
      : {}),
    factoryMedia: [
      {
        path: "/media/factory-line.jpg",
        alt: { en: `${params.brandEn} production line`, zh: `${params.brandZh} 生产线` },
        width: 1400,
        height: 900,
        mediaRole: "scene" as const,
        provenance: "original" as const,
        verifiedSource: "profile.pdf#p2",
      },
    ],
    companyProfile: {
      summary: { en: params.summaryEn, zh: `${params.brandZh} 源头制造工厂。` },
      verifiedSource: "profile.pdf#p1",
    },
    contact: {
      email: `sales@${params.tenantId}.example.com`,
      phone: "+86-574-8888-1001",
      whatsapp: "+86-138-0000-1001",
      addresses: [
        {
          label: "HQ",
          countryCode: "CN",
          fullAddress: { en: "No. 20 Industrial Park, Ningbo, China", zh: "中国宁波工业园 20 号" },
        },
      ],
    },
    trustSignals: {
      certifications: params.certifications ?? ["ISO 9001:2015", "CE"],
      clientRegions: ["Germany", "United States"],
      factoryMetrics: [
        {
          key: "area",
          label: { en: "Facility Area", zh: "厂房面积" },
          value: "22,000",
          unit: "m²",
          verifiedSource: "profile.pdf#p3",
        },
      ],
    },
    ...(params.includeProcessSteps
      ? {
          processSteps: [
            {
              title: { en: "Drawing Review", zh: "图纸评估" },
              description: { en: "Engineering tolerance verification.", zh: "工程公差核验。" },
              verifiedSource: "profile.pdf#p4",
            },
            {
              title: { en: "Sample Validation", zh: "打样验证" },
              description: { en: "First-article inspection.", zh: "首件全检确认。" },
              verifiedSource: "profile.pdf#p4",
            },
            {
              title: { en: "Mass Production", zh: "批量交付" },
              description: { en: "Traceable batch shipment.", zh: "可追溯批量发运。" },
              verifiedSource: "profile.pdf#p4",
            },
          ],
        }
      : {}),
    categories: categorySlugs.map((slug, idx) => ({
      slug,
      names: { en: `Series ${idx + 1} (${slug})`, zh: `系列 ${idx + 1}` },
    })),
    products,
  });
}

/** 构造不含新增 B2B 模板字段的存量 ForgeSitePlan 测试样本。 */
function makeLegacyPlan() {
  return {
    brandPositioning: { en: "Precision B2B Factory", zh: "精密 B2B 工厂" },
    heroHeadline: { en: "Verified Industrial Supply", zh: "核验工业直供" },
    heroSubheadline: { en: "Direct engineering manufacturing.", zh: "源头工程制造。" },
    designSystem: {
      aesthetic: "structured industrial",
      primaryHex: "#0B1120",
      accentHex: "#1D4ED8",
      surfaceHex: "#FFFFFF",
      canvasHex: "#F4F6FA",
      inkHex: "#0F172A",
      headingStyle: "geometric sans",
    },
    navigation: [
      { key: "home", label: { en: "Home", zh: "首页" }, hrefSuffix: "", children: [] },
      { key: "products", label: { en: "Products", zh: "产品" }, hrefSuffix: "/categories/core-series", children: [] },
      { key: "about", label: { en: "About", zh: "关于" }, hrefSuffix: "/about", children: [] },
      { key: "contact", label: { en: "Contact", zh: "联系" }, hrefSuffix: "/contact", children: [] },
    ],
    customPages: [
      {
        slug: "oem-odm",
        title: { en: "OEM & ODM", zh: "定制制造" },
        subtitle: { en: "Custom manufacturing capability.", zh: "定制制造能力。" },
        sections: ["process", "quality"],
      },
    ],
    homeSections: ["hero", "products", "scenarios", "factory", "inquiry"],
  };
}

describe("B2B 组件模板库目录与零硬编码规范", () => {
  it("包含至少 10 款核心 Banner、4 款 Nav、6 款高转化 Widget 与 4 款 L1 0KB Motion，且零深海蓝硬编码泄露", () => {
    expect(FORGE_B2B_BANNER_PATTERNS.length).toBeGreaterThanOrEqual(10);
    const bannerIds = FORGE_B2B_BANNER_PATTERNS.map((b) => b.id);
    for (const requiredBanner of [
      "industrial-spec",
      "catalog-search",
      "inline-rfq",
      "tabbed-category",
      "oem-dual-track",
      "bento-showcase",
      "editorial-fullbleed",
      "split",
      "carousel-fullbleed",
      "carousel-thumbs",
    ]) {
      expect(bannerIds).toContain(requiredBanner);
    }

    for (const banner of FORGE_B2B_BANNER_PATTERNS) {
      expect(banner.name.length).toBeGreaterThan(0);
      expect(banner.englishName.length).toBeGreaterThan(0);
      expect(banner.bestIndustries.length).toBeGreaterThan(0);
      expect(banner.conversionLogic.length).toBeGreaterThan(10);
      expect(banner.structureChecklist.length).toBeGreaterThanOrEqual(3);
      expect(banner.copyFormula.length).toBeGreaterThan(5);
      expect(banner.pitfallNote.length).toBeGreaterThan(5);
      expect(banner.tailwindV4Hints.length).toBeGreaterThan(0);
    }

    expect(FORGE_B2B_NAV_PATTERNS.map((n) => n.id)).toEqual([
      "utility-industrial",
      "split-enterprise",
      "clean-floating",
      "centered-editorial",
    ]);

    expect(FORGE_B2B_WIDGET_PATTERNS.map((w) => w.id)).toEqual([
      "widget-consult-orb",
      "widget-rfq-basket",
      "widget-quick-sku-search",
      "widget-cert-badge-strip",
      "widget-mobile-sticky-bar",
      "widget-process-timeline",
    ]);

    for (const motion of FORGE_B2B_MOTION_PATTERNS) {
      expect(motion.tier).toBe("L1-pure-css-0kb");
      expect(motion.runtimeJsBytes).toBe(0);
      expect(motion.reducedMotionRule).toContain("prefers-reduced-motion");
      expect(motion.heroGuardrail).toMatch(/opacity:\s*1|零隐藏/);
    }

    const serializedAll = JSON.stringify({
      FORGE_B2B_BANNER_PATTERNS,
      FORGE_B2B_NAV_PATTERNS,
      FORGE_B2B_WIDGET_PATTERNS,
      FORGE_B2B_MOTION_PATTERNS,
    });
    expect(serializedAll).not.toContain("#102C3C");
    expect(serializedAll).not.toContain("#0D2533");
  });
});

describe("跨行业确定性选型与 designBrief 显式覆写", () => {
  it("工业阀门、服装画册、医疗洁净、电子元器件与 CNC 定制档案确定性分发至差异化模板组合", () => {
    const valveDossier = makeDossier({
      tenantId: "valvcore-flow",
      industry: "industrial",
      subVertical: "valve-fluid",
      brandEn: "ValvCore",
      brandZh: "阀科重工",
      summaryEn: "API 6D forged trunnion ball valves and severe-service industrial control valves.",
    });
    const apparelDossier = makeDossier({
      tenantId: "velaire-knit",
      industry: "apparel",
      subVertical: "apparel-odm",
      brandEn: "Velaire",
      brandZh: "维莱尔工坊",
      summaryEn: "Small-batch merino knitwear and activewear ODM atelier for fashion brands.",
      includeProcessSteps: true,
    });
    const medicalDossier = makeDossier({
      tenantId: "steriflow-med",
      industry: "general",
      subVertical: "medical-clean",
      brandEn: "SteriFlow",
      brandZh: "洁流医疗",
      summaryEn: "ISO 13485 cleanroom laminar flow modules and sterile surgical filtration systems.",
      certifications: ["ISO 13485:2016", "CE MDR"],
    });
    const electronicsDossier = makeDossier({
      tenantId: "chipgrid-elec",
      industry: "components",
      subVertical: "electronics-oem",
      brandEn: "ChipGrid",
      brandZh: "芯格电子",
      summaryEn: "Industrial connectors, SMD electronic components, and sensor modules distributor.",
      categorySlugs: ["connectors", "sensors", "relays", "cables"],
      productCount: 10,
    });
    const cncDossier = makeDossier({
      tenantId: "proto-cnc",
      industry: "industrial",
      subVertical: "cnc-machining",
      brandEn: "ProtoCNC",
      brandZh: "精工机加",
      summaryEn: "5-axis CNC machining and custom sheet metal parts from STEP/DXF drawings.",
      includeProcessSteps: true,
    });

    const valveSel = selectForgeB2bPatterns(valveDossier);
    const apparelSel = selectForgeB2bPatterns(apparelDossier);
    const medicalSel = selectForgeB2bPatterns(medicalDossier);
    const electronicsSel = selectForgeB2bPatterns(electronicsDossier);
    const cncSel = selectForgeB2bPatterns(cncDossier);

    // 确定性复算完全一致，且默认强制锁定首页第 1 块为交互式轮播图（carousel-thumbs / carousel-fullbleed）
    expect(selectForgeB2bPatterns(valveDossier)).toEqual(valveSel);

    // 工业阀门（默认锁定轮播图）
    expect(valveSel.banner.id).toBe("carousel-thumbs");
    expect(valveSel.banner.isCarousel).toBe(true);
    expect(valveSel.nav.id).toBe("utility-industrial");
    expect(valveSel.motion.id).toBe("l1-industrial-crisp");
    expect(valveSel.widgets.map((w) => w.id)).toContain("widget-consult-orb");
    expect(valveSel.widgets.length).toBeGreaterThanOrEqual(2);
    expect(valveSel.widgets.length).toBeLessThanOrEqual(3);

    // 服装画册（默认锁定轮播图，保留画册导航与动效差异化）
    expect(apparelSel.banner.id).toBe("carousel-fullbleed");
    expect(apparelSel.nav.id).toBe("centered-editorial");
    expect(apparelSel.motion.id).toBe("l1-editorial-zoom");
    expect(apparelSel.widgets.map((w) => w.id)).toContain("widget-process-timeline");

    // 医疗洁净
    expect(medicalSel.banner.id).toBe("carousel-fullbleed");
    expect(medicalSel.nav.id).toBe("clean-floating");
    expect(medicalSel.motion.id).toBe("l1-cleanroom-calm");
    expect(medicalSel.widgets.map((w) => w.id)).toContain("widget-cert-badge-strip");

    // 电子多料号目录
    expect(electronicsSel.banner.id).toBe("carousel-thumbs");
    expect(electronicsSel.nav.id).toBe("split-enterprise");
    expect(electronicsSel.motion.id).toBe("l1-industrial-crisp");
    expect(electronicsSel.widgets.map((w) => w.id)).toEqual(
      expect.arrayContaining(["widget-quick-sku-search", "widget-rfq-basket"])
    );

    // 按图定制 CNC
    expect(cncSel.banner.id).toBe("carousel-fullbleed");
    expect(cncSel.nav.id).toBe("utility-industrial");
    expect(cncSel.widgets.map((w) => w.id)).toContain("widget-process-timeline");

    // 显式关闭 enforceHeroCarousel 时保留全量 11 款非轮播行业分流能力
    expect(selectForgeB2bPatterns(valveDossier, { enforceHeroCarousel: false }).banner.id).toBe("industrial-spec");
    expect(selectForgeB2bPatterns(apparelDossier, { enforceHeroCarousel: false }).banner.id).toBe("editorial-fullbleed");
    expect(selectForgeB2bPatterns(medicalDossier, { enforceHeroCarousel: false }).banner.id).toBe("split");
    expect(selectForgeB2bPatterns(electronicsDossier, { enforceHeroCarousel: false }).banner.id).toBe("catalog-search");
    expect(selectForgeB2bPatterns(cncDossier, { enforceHeroCarousel: false }).banner.id).toBe("inline-rfq");
  });

  it("尊重 designBrief 自由文本关键词、结构化标签与别名覆写，默认锁定首页首块轮播并避免误判否定语", () => {
    const valveDossier = makeDossier({
      tenantId: "brief-override-valve",
      industry: "industrial",
      subVertical: "valve-fluid",
      brandEn: "OverrideValve",
      brandZh: "覆写阀门",
      summaryEn: "Forged industrial ball valves.",
    });

    // 1. 自由文本：默认锁定轮播首块，并自动承接 catalog-search 为快速检索小组件 + 悬浮咨询球 + 询盘篮
    const freeTextSel = selectForgeB2bPatterns(valveDossier, {
      designBrief: "希望采用 catalog-search 首屏，右侧带悬浮咨询球并支持多型号询盘篮。",
    });
    expect(freeTextSel.banner.isCarousel).toBe(true);
    expect(freeTextSel.widgets.map((w) => w.id)).toEqual(
      expect.arrayContaining(["widget-consult-orb", "widget-rfq-basket", "widget-quick-sku-search"])
    );
    expect(
      selectForgeB2bPatterns(valveDossier, {
        designBrief: "希望采用 catalog-search 首屏",
        enforceHeroCarousel: false,
      }).banner.id
    ).toBe("catalog-search");

    // 2. 后台 Step 2 结构化标记：[B2B Banner: inline-rfq] [B2B Widgets: widget-consult-orb, widget-mobile-sticky-bar]
    const structuredSel = selectForgeB2bPatterns(valveDossier, {
      designBrief:
        "强调欧美工程认证 [B2B Banner: inline-rfq] [B2B Widgets: widget-consult-orb, widget-mobile-sticky-bar]",
    });
    expect(structuredSel.banner.isCarousel).toBe(true);
    expect(structuredSel.widgets.map((w) => w.id)).toEqual(
      expect.arrayContaining(["widget-consult-orb", "widget-mobile-sticky-bar"])
    );
    // 咨询球与移动端底栏并存时，渲染出的蓝图必须包含双组件避让护栏
    const dualGuidance = renderForgeB2bPatternGuidance(structuredSel);
    expect(dualGuidance).toContain("FloatingConsultOrb");
    expect(dualGuidance).toContain("calc(76px + env(safe-area-inset-bottom))");
    expect(dualGuidance).toContain("src/lib/dossier.ts");
    expect(dualGuidance).toContain("NEVER invent reply SLAs");

    // 3. 轮播与缩略图轮播关键词
    expect(selectForgeB2bPatterns(valveDossier, { designBrief: "首屏需要多图轮播展示主推产线" }).banner.id).toBe(
      "carousel-fullbleed"
    );
    expect(selectForgeB2bPatterns(valveDossier, { designBrief: "采用缩略图轮播切换三个产品系列" }).banner.id).toBe(
      "carousel-thumbs"
    );

    // 4. 否定句“不要轮播”不得误触发轮播模板
    const negatedHints = parseDesignBriefB2bHints("简洁工程风，不要轮播，也无需询盘篮");
    expect(negatedHints.bannerId).toBeUndefined();
    expect(negatedHints.widgetIds).toEqual([]);

    // 5. 兼容旧模块库小组件 ID 别名（widget-command-search / widget-cert-badges / widget-mobile-bottom-bar）
    const aliasSel = selectForgeB2bPatterns(valveDossier, {
      preferredBanner: "tabbed-category",
      preferredWidgets: ["widget-command-search", "widget-cert-badges", "widget-mobile-bottom-bar"],
      enforceHeroCarousel: false,
    });
    expect(aliasSel.banner.id).toBe("tabbed-category");
    expect(aliasSel.widgets.map((w) => w.id)).toEqual([
      "widget-quick-sku-search",
      "widget-cert-badge-strip",
      "widget-mobile-sticky-bar",
    ]);
  });
});

describe("DESIGN.md 增强：B2B 蓝图、像素采样主色 WCAG AA 校验与产品图防裁切契约", () => {
  it("嵌入选定 B2B 模板、防裁切规则与合规 suggestedAccentHex，并拒绝不达标浅色像素采样色", () => {
    const opticsDossier = makeDossier({
      tenantId: "photon-optics",
      industry: "components",
      subVertical: "optics-vision",
      brandEn: "PhotonLab",
      brandZh: "光子光学",
      summaryEn: "Precision optical sensors and laser displacement modules.",
    });
    const recipe = resolveForgeDesignRecipe(opticsDossier);
    expect(recipe.id).toBe("optics-semiconductor");

    const aaCompliantProfile: MediaProfile = {
      uniqueRealPhotos: 8,
      hasHeroPhoto: true,
      hasFactoryPhoto: true,
      dominantProductRatio: 0.75,
      productOrientation: "portrait",
      suggestedAccentHex: "#B91C1C",
      visualMetaphorMode: "uniform-cutout",
      aspectRatioSpread: 0.12,
    };
    expect(computeHexContrastRatio("#B91C1C", "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(isWcagAaCompliantHex("#B91C1C", "#FFFFFF")).toBe(true);

    const patterns = selectForgeB2bPatterns(opticsDossier, {
      mediaProfile: aaCompliantProfile,
      designBrief: "[B2B Banner: carousel-thumbs] [B2B Widgets: widget-consult-orb, widget-rfq-basket]",
    });

    const md = renderForgeDesignMarkdown(opticsDossier, recipe, undefined, {
      b2bPatterns: patterns,
      mediaProfile: aaCompliantProfile,
      mediaDirectivesSummary: "- MDL-001 (/media/product-1.png): displayFit=contain (tall industrial probe)",
      tailwindV4: true,
    });

    expect(md).toContain("`carousel-thumbs`");
    expect(md).toContain("FloatingConsultOrb");
    expect(md).toContain("QuoteBasketDrawer");
    expect(md).toContain("prefers-reduced-motion");
    expect(md).toContain("Media Pixel-Sampled Accent (WCAG AA Verified)");
    expect(md).toContain("`#B91C1C`");
    expect(md).toContain("object-fit: contain; padding: 12px;");
    expect(md).toContain("object-fit: cover");
    expect(md).toContain("MDL-001 (/media/product-1.png): displayFit=contain");
    expect(md).toContain("Tailwind v4 `@theme` Mode");
    // 非重工阀门行业零深海蓝泄露
    expect(md).not.toContain("#102C3C");
    expect(md).not.toContain("#0D2533");

    // 低对比浅黄色像素采样色必须被 WCAG AA 守卫拒绝，保留配方 AA 基线色
    const lowContrastProfile: MediaProfile = {
      ...aaCompliantProfile,
      suggestedAccentHex: "#FDE047",
    };
    expect(isWcagAaCompliantHex("#FDE047", "#FFFFFF")).toBe(false);
    const rejectedMd = renderForgeDesignMarkdown(opticsDossier, recipe, undefined, {
      mediaProfile: lowContrastProfile,
    });
    expect(rejectedMd).toContain("Media Pixel-Sampled Accent Rejected");
    expect(rejectedMd).toContain(`\`${recipe.palette.accentHex}\``);

    // writeForgeDesignMarkdown 同步支持新参数且向后兼容旧 3 参数调用
    const dir = mkdtempSync(join(tmpdir(), "sf-b2b-design-md-"));
    tempDirs.push(dir);
    const written = writeForgeDesignMarkdown(dir, opticsDossier, FORGE_DESIGN_RECIPES["optics-semiconductor"], undefined, {
      b2bPatterns: patterns,
      mediaProfile: aaCompliantProfile,
    });
    expect(existsSync(written.filePath)).toBe(true);
    expect(readFileSync(written.filePath, "utf8")).toContain("FloatingConsultOrb");
  });
});

describe("ForgeSitePlanSchema 向后兼容、提示词注入与 6-Agent 遥测", () => {
  it("存量 forge-plan.json 无新增字段仍可完整解析，新字段支持 null 归一化并校验上限", () => {
    const legacy = makeLegacyPlan();
    const parsedLegacy = ForgeSitePlanSchema.safeParse(legacy);
    expect(parsedLegacy.success).toBe(true);
    if (parsedLegacy.success) {
      expect(parsedLegacy.data.selectedBannerPattern).toBeUndefined();
      expect(parsedLegacy.data.selectedNavPattern).toBeUndefined();
      expect(parsedLegacy.data.selectedWidgets).toBeUndefined();
      expect(parsedLegacy.data.selectedMotionStrategy).toBeUndefined();
    }

    const parsedNulls = ForgeSitePlanSchema.parse({
      ...legacy,
      selectedBannerPattern: null,
      selectedNavPattern: null,
      selectedWidgets: null,
      selectedMotionStrategy: null,
    });
    expect(parsedNulls.selectedBannerPattern).toBeUndefined();
    expect(parsedNulls.selectedWidgets).toBeUndefined();

    const parsedWithPatterns = ForgeSitePlanSchema.parse({
      ...legacy,
      selectedBannerPattern: "catalog-search",
      selectedNavPattern: "split-enterprise",
      selectedWidgets: ["widget-consult-orb", "widget-rfq-basket"],
      selectedMotionStrategy: "l1-industrial-crisp",
    });
    expect(parsedWithPatterns.selectedBannerPattern).toBe("catalog-search");
    expect(parsedWithPatterns.selectedWidgets).toEqual(["widget-consult-orb", "widget-rfq-basket"]);

    // selectedWidgets 超过 4 项必须拒绝
    expect(
      ForgeSitePlanSchema.safeParse({
        ...legacy,
        selectedWidgets: ["w1", "w2", "w3", "w4", "w5"],
      }).success
    ).toBe(false);

    // PLAN_JSON_SCHEMA 同步暴露 4 个新字段
    expect(PLAN_JSON_SCHEMA.properties).toHaveProperty("selectedBannerPattern");
    expect(PLAN_JSON_SCHEMA.properties).toHaveProperty("selectedNavPattern");
    expect(PLAN_JSON_SCHEMA.properties).toHaveProperty("selectedWidgets");
    expect(PLAN_JSON_SCHEMA.properties).toHaveProperty("selectedMotionStrategy");
  });

  it("buildPlanPrompt / buildRound1Prompt / buildRound2Prompt 注入 B2B 选定模板、防裁切契约与白名单挂载红线", () => {
    const dossier = makeDossier({
      tenantId: "sensor-corp",
      industry: "components",
      subVertical: "sensors",
      brandEn: "SensorCorp",
      brandZh: "传感科技",
      summaryEn: "High-precision industrial pressure and level transmitters.",
    });
    const plan = ForgeSitePlanSchema.parse({
      ...makeLegacyPlan(),
      selectedBannerPattern: "inline-rfq",
      selectedNavPattern: "split-enterprise",
      selectedWidgets: ["widget-consult-orb", "widget-quick-sku-search"],
      selectedMotionStrategy: "l1-industrial-crisp",
    });
    const mediaDirectivesSummary =
      "- MDL-001 (/media/product-1.png): slot=product displayFit=contain (protect vertical probe head)";

    const planPrompt = buildPlanPrompt(dossier, {
      designBrief: "使用 carousel-thumbs 首屏并开启悬浮咨询球",
      mediaDirectivesSummary,
    });
    expect(planPrompt).toContain("carousel-thumbs");
    expect(planPrompt).toContain("FloatingConsultOrb");
    expect(planPrompt).toContain("selectedBannerPattern");
    expect(planPrompt).toContain("object-fit: contain; padding: 12px;");
    expect(planPrompt).toContain("protect vertical probe head");

    const round1Prompt = buildRound1Prompt(dossier, plan, {
      designBrief: "使用 carousel-thumbs 首屏并开启悬浮咨询球",
      mediaDirectivesSummary,
    });
    expect(round1Prompt).toContain("carousel-thumbs");
    expect(round1Prompt).toContain("HeroCarousel");
    expect(round1Prompt).toContain("FloatingConsultOrb");
    expect(round1Prompt).toContain("src/components/SiteFooter.tsx");
    expect(round1Prompt).toContain("严禁新增白名单外文件");
    expect(round1Prompt).toContain("src/lib/dossier.ts");
    expect(round1Prompt).toContain("object-fit: contain; padding: 12px;");
    expect(round1Prompt).toContain("protect vertical probe head");

    const round2Prompt = buildRound2Prompt(dossier, plan, {
      designBrief: "使用 carousel-thumbs 首屏并开启悬浮咨询球",
      mediaDirectivesSummary,
    });
    expect(round2Prompt).toContain("FloatingConsultOrb");
    expect(round2Prompt).toContain("object-fit: contain; padding: 12px;");
    expect(round2Prompt).toContain("protect vertical probe head");
  });

  it("forgeCustomSite 写出含 B2B 模板与 mediaProfile 的 DESIGN.md，并实时上报 onAgentTelemetry", async () => {
    const root = mkdtempSync(join(tmpdir(), "sf-b2b-telemetry-"));
    tempDirs.push(root);
    const dossier = makeDossier({
      tenantId: "telemetry-sensor",
      industry: "components",
      subVertical: "sensors",
      brandEn: "TelemetrySensor",
      brandZh: "遥测传感",
      summaryEn: "Industrial telemetry sensors and transmitters.",
    });
    const paths = resolveTenantWorkspacePaths(root, dossier.tenantId);
    mkdirSync(paths.dossierDir, { recursive: true });
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf8");

    const planned = {
      ...makeLegacyPlan(),
      selectedBannerPattern: "catalog-search",
      selectedNavPattern: "split-enterprise",
      selectedWidgets: ["widget-consult-orb", "widget-rfq-basket"],
      selectedMotionStrategy: "l1-industrial-crisp",
    };

    vi.stubEnv("AGENT_PROVIDER", "agy-cli");
    vi.spyOn(agyCli, "runAgyCliTask").mockResolvedValue({
      text: JSON.stringify(planned),
      engine: "agy",
      runId: randomUUID(),
    });
    let capturedPrompt = "";
    vi.spyOn(agyForge, "runAgyWorkspaceForge").mockImplementation(async ({ prompt }) => {
      capturedPrompt = prompt;
      throw new Error("stop-after-round1-telemetry");
    });

    const telemetryEvents: ForgeAgentTelemetryEvent[] = [];
    const mediaProfile: MediaProfile = {
      uniqueRealPhotos: 6,
      hasHeroPhoto: true,
      hasFactoryPhoto: true,
      dominantProductRatio: 0.75,
      productOrientation: "portrait",
      suggestedAccentHex: "#0F766E",
      visualMetaphorMode: "uniform-cutout",
    };

    await expect(
      forgeCustomSite({
        workspaceRoot: root,
        targetSlug: dossier.tenantId,
        designBrief: "[B2B Banner: catalog-search] [B2B Widgets: widget-consult-orb, widget-rfq-basket]",
        mediaProfile,
        mediaDirectivesSummary: "- MDL-001: displayFit=contain",
        onAgentTelemetry: (event) => telemetryEvents.push(event),
      })
    ).rejects.toThrow("stop-after-round1-telemetry");

    // DESIGN.md 落地 B2B 轮播模板与像素采样色
    const designMd = readFileSync(join(paths.siteDir, FORGE_DESIGN_DOC_FILE), "utf8");
    expect(designMd).toContain("`carousel-thumbs`");
    expect(designMd).toContain("FloatingConsultOrb");
    expect(designMd).toContain("QuoteBasketDrawer");
    expect(designMd).toContain("`#0F766E`");
    expect(designMd).toContain("MDL-001: displayFit=contain");

    // Round 1 提示词同步获得 B2B 模板和媒体构图指令
    expect(capturedPrompt).toContain("carousel-thumbs");
    expect(capturedPrompt).toContain("FloatingConsultOrb");
    expect(capturedPrompt).toContain("MDL-001: displayFit=contain");

    // 遥测准确记录 AGT-04 成功与 AGT-05 失败
    expect(telemetryEvents.map((e) => [e.role, e.status])).toEqual([
      ["site-architect-agent", "passed"],
      ["ui-forge-agent", "failed"],
    ]);
    expect(telemetryEvents[0].llmCalls).toBe(1);
    expect(telemetryEvents[0].outputs.bannerPattern).toBe("carousel-thumbs");
    expect(telemetryEvents[0].outputs.widgets).toContain("widget-consult-orb");
    expect(telemetryEvents[1].llmCalls).toBe(1);
  });
});

describe("W2-B 优化：工业仪表子行业防误判、提示词去重瘦身、.next 模式缓存、定向返工与 3 波并行", () => {
  it("process-instrumentation 与含 Cleanroom/Pharmaceutical/HVAC 下游应用的工业变送器厂绝不误判为 medical-cleanroom，且激活 WCAG AA 实拍主色", () => {
    const baseHuanyu = makeDossier({
      tenantId: "huanyu-sensing-check",
      industry: "industrial",
      subVertical: "process-instrumentation",
      brandEn: "Huanyu Sensing",
      brandZh: "寰宇感知传感",
      summaryEn:
        "Monocrystalline silicon pressure transmitters, differential pressure, electromagnetic flowmeters, temperature and level transmitters.",
      categorySlugs: ["pressure-transmitters", "flowmeters", "level-transmitters", "temperature-transmitters"],
      productCount: 8,
    });
    const withDownstreamApps: EnterpriseDossier = {
      ...baseHuanyu,
      products: baseHuanyu.products.map((p) => ({
        ...p,
        names: { en: `${p.sku} Differential Pressure Transmitter`, zh: `${p.sku} 单晶硅差压变送器` },
        applications: ["Cleanroom", "Pharmaceutical", "Food & Beverage", "HVAC"],
      })),
    };

    // 1. 显式子行业映射（process-instrumentation / industrial-sensors / instrumentation / flow-control）均归入 industrial-heavy
    for (const sub of [
      "process-instrumentation",
      "industrial-sensors",
      "instrumentation",
      "flow-control",
    ] as const) {
      const candidate = { ...withDownstreamApps, subVertical: sub };
      const recipe = resolveForgeDesignRecipe(candidate);
      expect(recipe.id, `subVertical=${sub}`).toBe("industrial-heavy");
      expect(recipe.id).not.toBe("medical-cleanroom");
      const patterns = selectForgeB2bPatterns(candidate);
      expect(patterns.nav.id).toBe("utility-industrial");
      expect(patterns.motion.id).toBe("l1-industrial-crisp");
    }

    // 2. 即使缺失 subVertical，下游 applications 含 Cleanroom/Pharmaceutical/HVAC 也不得反劫持为 medical-cleanroom
    const withoutSubVertical: EnterpriseDossier = { ...withDownstreamApps };
    delete withoutSubVertical.subVertical;
    expect(resolveForgeDesignRecipe(withoutSubVertical).id).toBe("industrial-heavy");
    expect(selectForgeB2bPatterns(withoutSubVertical).nav.id).toBe("utility-industrial");

    // 3. 实拍主色 #1979AB 通过 WCAG AA 后成为 DESIGN.md 生效主强调色（优先覆盖配方默认 #C13922）
    const cobaltProfile: MediaProfile = {
      uniqueRealPhotos: 27,
      hasHeroPhoto: true,
      hasFactoryPhoto: true,
      dominantProductRatio: 0.85,
      productOrientation: "portrait",
      suggestedAccentHex: "#1979AB",
      visualMetaphorMode: "uniform-cutout",
    };
    const recipe = resolveForgeDesignRecipe(withDownstreamApps);
    const planWithDefaultAccent = ForgeSitePlanSchema.parse({
      ...makeLegacyPlan(),
      designSystem: {
        ...makeLegacyPlan().designSystem,
        primaryHex: recipe.palette.primaryHex,
        accentHex: recipe.palette.accentHex,
        singleAccentHex: recipe.palette.accentHex,
      },
    });
    const designMd = renderForgeDesignMarkdown(withDownstreamApps, recipe, planWithDefaultAccent, {
      mediaProfile: cobaltProfile,
    });
    expect(designMd).toContain("Primary Active Accent**: `#1979AB`");
    expect(designMd).toContain("Media Pixel-Sampled Accent (WCAG AA Verified)");
    expect(designMd).not.toContain("BRAND | MED");
  });

  it("buildRound1Prompt / buildRound2Prompt 消除 B2B 模板与媒体指令重复、动态协调 Hero/Header，并在 TW4 模式下零 .sf- 泄露", () => {
    const bigDossier = makeDossier({
      tenantId: "huanyu-dedup-test",
      industry: "industrial",
      subVertical: "process-instrumentation",
      brandEn: "Huanyu Sensing",
      brandZh: "寰宇感知传感",
      summaryEn: "Industrial pressure transmitters and flowmeters with in-house calibration.",
      categorySlugs: ["pressure", "diff-pressure", "flow", "level", "temp"],
      productCount: 23,
    });
    const mediaDir = Array.from(
      { length: 20 },
      (_, i) => `- MDL-${String(i + 1).padStart(3, "0")} (/media/product-${i + 1}.png): displayFit=contain`
    ).join("\n");
    const plan = ForgeSitePlanSchema.parse({
      ...makeLegacyPlan(),
      selectedBannerPattern: "inline-rfq",
      selectedNavPattern: "split-enterprise",
      selectedWidgets: ["widget-consult-orb", "widget-cert-badge-strip", "widget-rfq-basket"],
      selectedMotionStrategy: "l1-industrial-crisp",
    });

    const round1NoTw = buildRound1Prompt(bigDossier, plan, {
      mediaDirectivesSummary: mediaDir,
      tailwindV4: false,
    });
    const round2NoTw = buildRound2Prompt(bigDossier, plan, {
      mediaDirectivesSummary: mediaDir,
      tailwindV4: false,
    });

    // B2B 模板与媒体指令仅在 DESIGN.md 出现 1 次（无 2x/3x 重复）
    const countOccurrences = (haystack: string, needle: string) =>
      haystack.split(needle).length - 1;
    expect(countOccurrences(round1NoTw, "### B2B SSOT Contract")).toBe(1);
    expect(countOccurrences(round2NoTw, "### B2B SSOT Contract")).toBe(1);
    expect(countOccurrences(round1NoTw, "MDL-001 (/media/product-1.png): displayFit=contain")).toBe(1);
    expect(countOccurrences(round2NoTw, "MDL-001 (/media/product-1.png): displayFit=contain")).toBe(1);

    // 显著瘦身（原 23-SKU 基线 ~54.6K / ~31.6K，即使加入三大定死治理矩阵仍保持紧凑高效）
    expect(round1NoTw.length).toBeLessThan(34_000);
    expect(round2NoTw.length).toBeLessThan(22_000);

    // 默认锁定轮播首块 + split-enterprise 时，Hero/Header 动态跟随已选 B2B 模板而不与“极简 4 要素/双层页头”冲突
    expect(round1NoTw).toContain("首页第 1 块必须为交互式多图轮播图 `carousel-thumbs`");
    expect(round1NoTw).not.toContain("Hero 内极简 4 要素");
    expect(round1NoTw).toContain("Nav `split-enterprise`");
    expect(round1NoTw).not.toContain("双层外贸工业权威页头");

    // 具体移动端 375px / <picture> / 本地化上传 / 差异化 CTA 规范已注入
    expect(round1NoTw).toContain("getMediaRenderProps");
    expect(round1NoTw).toContain("<picture>");
    expect(round1NoTw).toContain("<= 68px");
    expect(round1NoTw).toContain("padding-bottom: 84px");
    expect(round1NoTw).toContain("选择文件");
    expect(round1NoTw).toContain("差异化");

    // Tailwind v4 模式下彻底剥离 .sf-* 规则
    const round1Tw = buildRound1Prompt(bigDossier, plan, {
      mediaDirectivesSummary: mediaDir,
      tailwindV4: true,
    });
    const round2Tw = buildRound2Prompt(bigDossier, plan, {
      mediaDirectivesSummary: mediaDir,
      tailwindV4: true,
    });
    expect(round1Tw).not.toMatch(/\.sf-/);
    expect(round2Tw).not.toMatch(/\.sf-/);
  });

  it("summarizeDossierForPrompt 完整暴露 AGT-02 精修产出的 valueProposition / sectionCopy / rfqCopy", () => {
    const dossier = makeDossier({
      tenantId: "copy-flow-sensor",
      industry: "industrial",
      subVertical: "process-instrumentation",
      brandEn: "CopyFlow",
      brandZh: "文案流传",
      summaryEn: "Process instrumentation manufacturer.",
    });
    const enriched: EnterpriseDossier = {
      ...dossier,
      valueProposition: {
        headline: { en: "Precision Silicon Pressure Transmitters", zh: "高精度单晶硅压力变送器" },
        subheadline: { en: "Direct factory calibration and export compliance.", zh: "源头标定与出口合规直供。" },
      },
      sectionCopy: {
        ProductShowcaseGridBlock: {
          eyebrow: { en: "PROCESS PORTFOLIO", zh: "过程仪表矩阵" },
          heading: { en: "Pressure & Flow Series", zh: "压力与流量全系" },
        },
      },
      rfqCopy: {
        heading: { en: "Request Model-Code Selection", zh: "获取选型代码与报价" },
        subtitle: { en: "Share media, range, and output signal.", zh: "请提供介质、量程与输出信号。" },
      },
    };

    const summary = summarizeDossierForPrompt(enriched);
    expect(summary.valueProposition).toEqual(enriched.valueProposition);
    expect(summary.sectionCopy).toEqual(enriched.sectionCopy);
    expect(summary.rfqCopy).toEqual(enriched.rfqCopy);
  });

  it("syncForgeNextBuildCache 仅在构建模式切换时清理 .next，同模式自愈与返工完整保留增量缓存", () => {
    const siteDir = mkdtempSync(join(tmpdir(), "sf-next-cache-"));
    tempDirs.push(siteDir);
    const cacheSentinel = join(siteDir, ".next", "cache", "webpack", "sentinel.txt");
    mkdirSync(dirname(cacheSentinel), { recursive: true });
    writeFileSync(cacheSentinel, "stale-without-marker", "utf8");

    // 首次无标记时清理并写入 preview 模式标记
    const first = syncForgeNextBuildCache(siteDir, "preview:/forge-preview/demo/run-1");
    expect(first).toEqual({ cleared: true, mode: "preview:/forge-preview/demo/run-1" });
    expect(existsSync(cacheSentinel)).toBe(false);
    expect(readFileSync(join(siteDir, ".next", FORGE_NEXT_BUILD_MODE_FILE), "utf8").trim()).toBe(
      "preview:/forge-preview/demo/run-1"
    );

    // 同模式再次构建：保留 .next/cache 增量产物，不冷清
    mkdirSync(dirname(cacheSentinel), { recursive: true });
    writeFileSync(cacheSentinel, "warm-incremental-cache", "utf8");
    const second = syncForgeNextBuildCache(siteDir, "preview:/forge-preview/demo/run-1");
    expect(second).toEqual({ cleared: false, mode: "preview:/forge-preview/demo/run-1" });
    expect(readFileSync(cacheSentinel, "utf8")).toBe("warm-incremental-cache");

    // 切换至 production 模式：立即清理缓存防止预览 loader 污染正式构建
    const third = syncForgeNextBuildCache(siteDir, "production");
    expect(third).toEqual({ cleared: true, mode: "production" });
    expect(existsSync(cacheSentinel)).toBe(false);
    expect(readFileSync(join(siteDir, ".next", FORGE_NEXT_BUILD_MODE_FILE), "utf8").trim()).toBe("production");
  });

  it("isUnfixableLockedAssetIssue 识别锁定资产缺失阻断，resolveTargetedReworkFiles 精准收窄局部代码返工范围", () => {
    const siteDir = mkdtempSync(join(tmpdir(), "sf-rework-intel-"));
    tempDirs.push(siteDir);
    mkdirSync(join(siteDir, "public", "media"), { recursive: true });
    writeFileSync(join(siteDir, "public", "media", "existing.pdf"), "%PDF-1.4", "utf8");

    const dossier = makeDossier({
      tenantId: "rework-intel",
      industry: "industrial",
      subVertical: "process-instrumentation",
      brandEn: "ReworkIntel",
      brandZh: "返工智检",
      summaryEn: "Industrial pressure transmitters.",
    });
    const dossierWithPdf: EnterpriseDossier = {
      ...dossier,
      resources: [
        {
          id: "brochure",
          title: { en: "Brochure", zh: "样本" },
          category: "catalog",
          format: "PDF",
          href: "/media/huanyu-brochure-12p.pdf",
          verifiedSource: "brochure.pdf#p1",
        },
        {
          id: "existing",
          title: { en: "Spec", zh: "规格" },
          category: "datasheet",
          format: "PDF",
          href: "/media/existing.pdf",
          verifiedSource: "existing.pdf#p1",
        },
      ],
    };

    // 缺失的档案声明 PDF 阻断 -> 非代码可修，应短路
    expect(
      isUnfixableLockedAssetIssue("档案技术资料文件不存在 /media/huanyu-brochure-12p.pdf", siteDir, dossierWithPdf)
    ).toBe(true);
    expect(
      isUnfixableLockedAssetIssue(
        "/en/ @1440 失效链接 /forge-preview/rework-intel/run-1/media/huanyu-brochure-12p.pdf",
        siteDir,
        dossierWithPdf
      )
    ).toBe(true);
    // 档案未声明的幻觉路径或磁盘已存在的文件 -> 代码问题，不短路
    expect(
      isUnfixableLockedAssetIssue("/en/ @1440 资源不可用 /media/hallucinated.jpg", siteDir, dossierWithPdf)
    ).toBe(false);
    expect(
      isUnfixableLockedAssetIssue("/en/ @1440 失效链接 /media/existing.pdf", siteDir, dossierWithPdf)
    ).toBe(false);

    const allFiles = [
      "src/app/globals.css",
      "src/app/layout.tsx",
      "src/components/SiteHeader.tsx",
      "src/components/SiteFooter.tsx",
      "src/components/InquiryForm.tsx",
      "src/components/ProductShowcaseTabs.tsx",
      "src/app/[locale]/page.tsx",
      "src/app/[locale]/about/page.tsx",
      "src/app/[locale]/contact/page.tsx",
      "src/app/[locale]/categories/[slug]/page.tsx",
      "src/app/[locale]/products/[slug]/page.tsx",
    ];
    expect(
      resolveTargetedReworkFiles(
        ["/en/ @375 移动端悬浮组件（FloatingConsultOrb）遮挡主按钮"],
        allFiles,
        ["en", "zh"]
      )
    ).toEqual(["src/app/globals.css", "src/components/SiteFooter.tsx"]);
    expect(
      resolveTargetedReworkFiles(["/en/contact/ @375 询盘模拟提交失败"], allFiles, ["en", "zh"])
    ).toEqual(["src/app/[locale]/contact/page.tsx", "src/app/globals.css", "src/components/InquiryForm.tsx"]);
    // 全局视觉低分回退 undefined（交由全量 frontend 返工）
    expect(
      resolveTargetedReworkFiles(["视觉评分 78，要求至少 85"], allFiles, ["en", "zh"])
    ).toBeUndefined();
  });

  it("AGY 3 波并行生成在 Wave B / Wave C 真正并发、冻结波次上下文并顺序提交连续 agyBatches 检查点", async () => {
    const root = mkdtempSync(join(tmpdir(), "sf-agy-waves-"));
    tempDirs.push(root);
    const dossier = makeDossier({
      tenantId: "wave-parallel-demo",
      industry: "industrial",
      subVertical: "process-instrumentation",
      brandEn: "WaveDemo",
      brandZh: "波次并行",
      summaryEn: "Industrial pressure transmitters.",
    });
    const paths = resolveTenantWorkspacePaths(root, dossier.tenantId);
    mkdirSync(paths.dossierDir, { recursive: true });
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf8");

    vi.stubEnv("AGENT_PROVIDER", "agy-cli");
    vi.stubEnv("AGY_FORGE_MODE", "structured");
    vi.spyOn(agyCli, "runAgyCliTask").mockResolvedValue({
      text: JSON.stringify(makeLegacyPlan()),
      engine: "agy",
      runId: randomUUID(),
    });

    let activeCalls = 0;
    let maxConcurrent = 0;
    const waveCContexts: string[][] = [];
    vi.spyOn(agyForge, "runAgyWorkspaceForge").mockImplementation(async ({ workDir, sourceScope }) => {
      activeCalls++;
      maxConcurrent = Math.max(maxConcurrent, activeCalls);
      try {
        await delay(25);
        const editable = sourceScope?.editable ?? [];
        if (editable.includes("src/app/[locale]/about/page.tsx")) {
          waveCContexts.push(sourceScope?.context ?? []);
        }
        for (const file of editable) {
          mkdirSync(dirname(join(workDir, file)), { recursive: true });
          writeFileSync(
            join(workDir, file),
            file.endsWith(".css") ? "body{margin:0}" : "export default function Page(){return null}"
          );
        }
        return { runId: randomUUID(), engine: "agy", summaryText: "ok", durationMs: 25 };
      } finally {
        activeCalls--;
      }
    });

    const checkpointSteps: Array<number | "complete"> = [];
    await expect(
      forgeCustomSite({
        workspaceRoot: root,
        targetSlug: dossier.tenantId,
        onCheckpoint: (cp) => {
          if (cp.stage === "plan") return;
          if (cp.agyBatches !== undefined) {
            checkpointSteps.push(cp.agyBatches);
          } else {
            checkpointSteps.push("complete");
            throw new Error("stop-after-wave-c-complete");
          }
        },
      })
    ).rejects.toThrow("stop-after-wave-c-complete");

    // Wave B (并发 2) 与 Wave C (并发 3) 实际发生并行执行
    expect(maxConcurrent).toBeGreaterThanOrEqual(2);
    // 检查点仍严格按批次下标顺序连续提交（1..6 -> complete）
    expect(checkpointSteps).toEqual([1, 2, 3, 4, 5, 6, "complete"]);
    // Wave C 上下文被冻结为 Wave A+B 公共文件，绝不混入同波兄弟页面（如首页或分类详情页）
    expect(waveCContexts).toHaveLength(1);
    expect(waveCContexts[0]).toContain("src/components/SiteHeader.tsx");
    expect(waveCContexts[0]).not.toContain("src/app/[locale]/page.tsx");
    expect(waveCContexts[0]).not.toContain("src/app/[locale]/categories/[slug]/page.tsx");
  });
});
