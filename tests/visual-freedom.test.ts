import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BlockPresentationSchema,
  DesignTokensSchema,
  EnterpriseDossierSchema,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { BLOCK_VARIANT_CATALOG, REGISTERED_CORE_BLOCKS, validateBlockInstance } from "@siteforge/blocks";
import {
  BlockRenderer,
  ensureContrastOnDark,
  resolveStorefrontTheme,
} from "@siteforge/storefront-ui";
import { SiteGeneratorEngine, buildStandaloneSiteFiles } from "@siteforge/generator";
import { THEME_PRESETS } from "../apps/platform/src/lib/site-designer-skill";

const platformRequire = createRequire(join(process.cwd(), "apps/platform/package.json"));
const { createElement } = platformRequire("react");
const { renderToStaticMarkup } = platformRequire("react-dom/server");

const sampleDossier: EnterpriseDossier = EnterpriseDossierSchema.parse({
  tenantId: "visual-test",
  industry: "industrial",
  brandName: { en: "Vortex Photonics", zh: "涡旋光电" },
  legalName: "Vortex Photonics Precision Co., Ltd.",
  foundedYear: 2014,
  domain: "https://vortex-photonics.example.com",
  locales: ["en", "zh"],
  defaultLocale: "en",
  contact: {
    email: "sales@vortex-photonics.example.com",
    phone: "+86-512-66668888",
    addresses: [
      {
        label: "Suzhou HQ",
        countryCode: "CN",
        fullAddress: { en: "No. 18 Optics Ave, Suzhou", zh: "江苏省苏州市光电大道 18 号" },
      },
    ],
  },
  trustSignals: {
    certifications: ["ISO 9001:2015", "CE Laser Class 1"],
    clientRegions: ["Europe", "North America", "Japan"],
    manufacturingMethodology: {
      en: "Cleanroom optical alignment with interferometric inspection.",
      zh: "无尘光学装调与干涉仪全检体系。",
    },
    factoryMetrics: [
      { key: "capacity", label: { en: "Annual Output", zh: "年产能" }, value: "1200", unit: "units", verifiedSource: "brochure.pdf#p2" },
    ],
  },
  highlights: [
    { title: { en: "Sub-Micron Stability", zh: "亚微米级稳定性" }, description: { en: "Closed-loop thermal control.", zh: "闭环温控设计。" }, verifiedSource: "brochure.pdf#p3" },
    { title: { en: "Modular Optical Bench", zh: "模块化光路平台" }, description: { en: "Fast field service.", zh: "支持现场快速维护。" }, verifiedSource: "brochure.pdf#p4" },
  ],
  processSteps: [
    { title: { en: "Optical Design", zh: "光路设计" }, description: { en: "Simulation and tolerance analysis.", zh: "仿真与公差分析。" }, verifiedSource: "brochure.pdf#p5" },
    { title: { en: "Cleanroom Assembly", zh: "洁净装调" }, description: { en: "ISO Class 6 assembly.", zh: "百级洁净室装配。" }, verifiedSource: "brochure.pdf#p5" },
  ],
  categories: [
    { slug: "fiber-lasers", names: { en: "Fiber Lasers", zh: "光纤激光器" }, descriptions: { en: "High stability industrial lasers.", zh: "高稳定性工业光纤激光器。" } },
  ],
  products: [
    {
      slug: "vp-3000",
      categorySlug: "fiber-lasers",
      sku: "VP-3000",
      names: { en: "VP-3000 Industrial Fiber Laser", zh: "VP-3000 工业光纤激光器" },
      summaries: { en: "3kW continuous wave fiber laser for precision cutting.", zh: "用于精密切割的 3kW 连续光纤激光器。" },
      applications: ["Precision Cutting", "Welding"],
      mediaAssets: [{ path: "/media/vp-3000.webp", alt: { en: "VP-3000", zh: "VP-3000" }, width: 1200, height: 800 }],
      specs: [
        { key: "power", label: { en: "Output Power", zh: "输出功率" }, value: "3000", unit: "W", verifiedSource: "datasheet.pdf#p1" },
        { key: "stability", label: { en: "Power Stability", zh: "功率稳定性" }, value: "±1.0", unit: "%", verifiedSource: "datasheet.pdf#p1" },
      ],
      faqs: [
        {
          question: { en: "What is the output power of VP-3000?", zh: "VP-3000 的输出功率是多少？" },
          answer: { en: "VP-3000 delivers 3000 W rated output power.", zh: "VP-3000 额定输出功率为 3000 W。" },
          verifiedSource: "datasheet.pdf#p1",
        },
      ],
    },
  ],
});

function makeBlueprint(overrides: Partial<TemplateBlueprint> = {}): TemplateBlueprint {
  return {
    templateId: "tpl-visual-test",
    stack: "nextjs-payload",
    designTokens: DesignTokensSchema.parse({
      primaryColor: "#0B132B",
      accentColor: "#1D4ED8",
      surfaceColor: "#F4F7FB",
      neutralPalette: "slate",
      headingFont: "Sora",
      bodyFont: "Inter",
      textColor: "#0F172A",
      radius: "soft",
      headerStyle: "brand",
      heroVariant: "bento-showcase",
      cardStyle: "elevated",
      surfaceMood: "dark-tech",
      density: "balanced",
      sectionRhythm: "high-contrast-bands",
      buttonStyle: "pill",
      mediaFrame: "framed-border",
      typographyMood: "geometric-bold",
    }),
    pageLayouts: [
      { pageType: "home", routePattern: "/[locale]", sections: [...REGISTERED_CORE_BLOCKS], requiredSchemas: ["Organization"] },
      { pageType: "category-index", routePattern: "/[locale]/categories/[slug]", sections: ["ProductShowcaseGridBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"], requiredSchemas: ["BreadcrumbList"] },
      { pageType: "product-detail", routePattern: "/[locale]/products/[slug]", sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "FactoryProofGalleryBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock"], requiredSchemas: ["Product"] },
      { pageType: "about", routePattern: "/[locale]/about", sections: ["HeroMetricsBlock", "FeatureHighlightsBlock", "FactoryProofGalleryBlock", "RfqInquiryFormBlock"], requiredSchemas: ["Organization"] },
      { pageType: "contact", routePattern: "/[locale]/contact", sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"], requiredSchemas: ["Organization"] },
      { pageType: "faq", routePattern: "/[locale]/faq", sections: ["BuyerFaqAccordionBlock", "RfqInquiryFormBlock"], requiredSchemas: ["FAQPage"] },
      { pageType: "industry-feature", routePattern: "/[locale]/[feature]", sections: ["HeroMetricsBlock", "ProcessTimelineBlock", "FactoryProofGalleryBlock", "RfqInquiryFormBlock"], requiredSchemas: ["BreadcrumbList"] },
    ],
    ...overrides,
  };
}

describe("方案一：共享渲染包、多维风格 Token 与区块变体矩阵", () => {
  it("resolveStorefrontTheme 解析全部新增 6 维风格令牌且兼容缺失新字段的旧配置", () => {
    const legacy = resolveStorefrontTheme({ primaryColor: "#0F172A", accentColor: "#4F46E5" });
    expect(legacy.dataAttributes["data-hero"]).toBe("split");
    expect(legacy.dataAttributes["data-mood"]).toBeUndefined();
    expect(legacy.style["--sf-accent-light"]).toMatch(/^#[0-9A-F]{6}$/);

    const rich = resolveStorefrontTheme({
      primaryColor: "#0B132B",
      accentColor: "#1D4ED8",
      heroVariant: "bento-showcase",
      surfaceMood: "dark-tech",
      density: "compact",
      sectionRhythm: "high-contrast-bands",
      buttonStyle: "outline-mono",
      mediaFrame: "studio-cutout",
      typographyMood: "technical-mono",
    });
    expect(rich.dataAttributes).toMatchObject({
      "data-hero": "bento-showcase",
      "data-mood": "dark-tech",
      "data-density": "compact",
      "data-rhythm": "high-contrast-bands",
      "data-button": "outline-mono",
      "data-media-frame": "studio-cutout",
      "data-typography": "technical-mono",
    });
    expect(ensureContrastOnDark("#1D4ED8", "#93C5FD")).toMatch(/^#[0-9A-F]{6}$/);
  });

  it("编译清单自动分配区块变体，并优先应用 blueprint.blockVariants 覆写", () => {
    const engine = new SiteGeneratorEngine();
    const bp = makeBlueprint({
      blockVariants: {
        ProcessTimelineBlock: { variant: "vertical-editorial", tone: "dark" },
      },
    });
    const site = engine.compileSiteManifest(sampleDossier, bp);
    const home = site.pages.find((p) => p.route === "/en")!;
    const hero = home.blocks.find((b) => b.blockType === "HeroMetricsBlock")!;
    const features = home.blocks.find((b) => b.blockType === "FeatureHighlightsBlock")!;
    const process = home.blocks.find((b) => b.blockType === "ProcessTimelineBlock")!;

    expect(hero.presentation?.variant).toBe("bento-showcase");
    expect(features.presentation?.variant).toBe("bento-grid");
    expect(process.presentation).toEqual({ variant: "vertical-editorial", tone: "dark" });

    // SSR 输出携带区块级变体与色调数据属性
    const html = renderToStaticMarkup(createElement(BlockRenderer, { blocks: home.blocks }));
    expect(html).toContain('data-variant="bento-showcase"');
    expect(html).toContain('data-variant="bento-grid"');
    expect(html).toContain('data-variant="vertical-editorial"');
    expect(html).toContain('data-tone="dark"');
  });

  it("独立站导出直接复用 packages/storefront-ui 单一源码且零 @siteforge/ 依赖", () => {
    const engine = new SiteGeneratorEngine();
    const bp = makeBlueprint();
    const site = engine.compileSiteManifest(sampleDossier, bp);
    const files = buildStandaloneSiteFiles({
      site,
      dossier: sampleDossier,
      robotsTxt: "User-agent: *\nAllow: /\n",
      sitemapXml: "<urlset></urlset>",
    });
    const css = files.find((f) => f.relativePath === "src/app/globals.css")?.content ?? "";
    const theme = files.find((f) => f.relativePath === "src/lib/storefront-theme.ts")?.content ?? "";
    const renderer = files.find((f) => f.relativePath === "src/components/BlockRenderer.tsx")?.content ?? "";
    expect(css).toContain('data-mood="dark-tech"');
    expect(css).toContain('data-variant="editorial-tiles"');
    expect(theme).toContain("ensureContrastOnDark");
    expect(renderer).toContain("data-variant");
    for (const file of files) {
      expect(file.content).not.toContain("@siteforge/");
    }
  });

  it("validateBlockInstance 校验区块 presentation 变体白名单并拦截非法变体", () => {
    expect(BLOCK_VARIANT_CATALOG.HeroMetricsBlock).toContain("editorial-fullbleed");
    expect(BlockPresentationSchema.safeParse({ variant: "bento-grid", tone: "dark", columns: "3" }).success).toBe(true);

    const ok = validateBlockInstance({
      blockId: "h-1",
      blockType: "FeatureHighlightsBlock",
      props: {
        heading: "Strengths",
        items: [{ title: "T1", description: "D1", verifiedSource: "doc.pdf#p1" }],
      },
      sourceFactRefs: ["highlights"],
      presentation: { variant: "bento-grid", tone: "dark" },
    });
    expect(ok.valid).toBe(true);

    const bad = validateBlockInstance({
      blockId: "h-2",
      blockType: "FeatureHighlightsBlock",
      props: {
        heading: "Strengths",
        items: [{ title: "T1", description: "D1", verifiedSource: "doc.pdf#p1" }],
      },
      sourceFactRefs: ["highlights"],
      presentation: { variant: "nonexistent-variant" },
    });
    expect(bad.valid).toBe(false);
  });

  it("全部 8 套行业主题预设均已配置完整的差异化视觉维度", () => {
    const presets = Object.values(THEME_PRESETS);
    expect(presets.length).toBeGreaterThanOrEqual(8);
    const moods = new Set(presets.map((p) => p.tokens.surfaceMood));
    const heroes = new Set(presets.map((p) => p.tokens.heroVariant));
    const buttons = new Set(presets.map((p) => p.tokens.buttonStyle));
    expect(moods.size).toBeGreaterThanOrEqual(4);
    expect(heroes.size).toBeGreaterThanOrEqual(4);
    expect(buttons.size).toBeGreaterThanOrEqual(4);
  });
});
