import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  EXPERIMENTAL_HERO_VARIANTS,
  EnterpriseDossierSchema,
  HERO_VARIANT_REGISTRY,
  PUBLIC_HERO_VARIANTS,
  TemplateBlueprintSchema,
  isPublicHeroVariant,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  BLOCK_VARIANT_CATALOG,
  BLOCK_VARIANT_CATALOG_META,
  EXPERIMENTAL_BLOCK_VARIANT_CATALOG,
  REGISTERED_CORE_BLOCKS,
  validateBlockInstance,
} from "@siteforge/blocks";
import {
  BlockRenderer,
  HERO_VARIANTS,
  ParametricFilterClient,
  aggregateParametricFacets,
  buildGoogleFontsHref,
  buildParametricRfqHref,
  classifyParametricFacetKind,
  filterParametricProducts,
  resolveStorefrontTheme,
  type ParametricProductItem,
  type StorefrontBlock,
} from "@siteforge/storefront-ui";
import { SiteGeneratorEngine } from "@siteforge/generator";
import {
  STOREFRONT_VARIANT_CSS,
  buildStandaloneSiteFiles,
  pruneStandaloneCssForSite,
  resolveVerifiedPageOgImage,
  sanitizeStorefrontJsonLdGraph,
} from "../packages/generator/src/standalone-templates";

const root = process.cwd();
const platformRequire = createRequire(join(root, "apps/platform/package.json"));
const { createElement } = platformRequire("react") as {
  createElement: (
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ) => unknown;
};
const { renderToStaticMarkup } = platformRequire("react-dom/server") as {
  renderToStaticMarkup: (element: unknown) => string;
};

/** 构造覆盖全套首屏变体与分类/产品/询盘区块的富媒体验证页面区块列表。 */
function buildRichHomeBlocks(heroVariant: string): StorefrontBlock[] {
  return [
    {
      blockId: `home-en-hero-${heroVariant}`,
      blockType: "HeroMetricsBlock",
      presentation: { variant: heroVariant },
      props: {
        badge: "ISO 9001 & API 6D DIRECT FACTORY",
        headline: "Precision Industrial Valves & Flow Systems",
        subheadline: "Zero-leakage forged ball and control valves tested 100% per API 598.",
        primaryCtaLabel: "Request Engineering Quote",
        primaryCtaHref: "/en/contact#rfq",
        secondaryCtaLabel: "Browse Catalog",
        secondaryCtaHref: "#catalog",
        heroImage: {
          src: "/media/hero-valve.jpg",
          alt: "Forged industrial valve assembly",
          width: 1600,
          height: 900,
        },
        featuredLink: {
          label: "Trunnion Ball Valve",
          sku: "VC-BV-100",
          href: "/en/products/vc-bv-100",
        },
        collectionLinks: [
          { label: "Ball Valves", href: "/en/categories/ball-valves", count: 8 },
          { label: "Control Valves", href: "/en/categories/control-valves", count: 6 },
          { label: "Cryogenic Valves", href: "/en/categories/cryogenic-valves", count: 4 },
        ],
        slides: [
          {
            id: "slide-1",
            eyebrow: "SEVERE SERVICE",
            headline: "Forged Trunnion Ball Valves",
            subheadline: "Class 150 to Class 2500 with full EN 10204 3.1 traceability.",
            ctaLabel: "Explore Ball Valves",
            ctaHref: "/en/categories/ball-valves",
            image: {
              src: "/media/hero-slide-1.jpg",
              alt: "CNC valve line",
              width: 1600,
              height: 900,
            },
          },
          {
            id: "slide-2",
            eyebrow: "OEM ENGINEERING",
            headline: "100% Hydrostatic & Cryogenic Testing",
            subheadline: "In-house -196°C test bay and PMI alloy verification.",
            ctaLabel: "View Quality Lab",
            ctaHref: "/en/about",
            image: {
              src: "/media/hero-slide-2.jpg",
              alt: "Hydrostatic test bench",
              width: 1600,
              height: 900,
            },
          },
        ],
        highlights: [
          "100% API 598 shell & seat hydrostatic test",
          "EN 10204 3.1 mill test certificates",
          "Custom STEP / DXF OEM machining",
        ],
        metrics: [
          { label: "Pressure Rating", value: "Class 150–2500" },
          { label: "Batch Inspection", value: "100%", unit: "Tested" },
          { label: "Standard Lead Time", value: "15–25", unit: "Days" },
          { label: "Export Markets", value: "42+", unit: "Countries" },
        ],
      },
    },
    {
      blockId: "home-en-categories",
      blockType: "CategoryMatrixBlock",
      props: {
        heading: "Product Series",
        categories: [
          {
            slug: "ball-valves",
            name: "Ball Valves",
            description: "API 6D trunnion and floating forged ball valves.",
            productCount: 8,
            href: "/en/categories/ball-valves",
            coverImage: {
              src: "/media/cat-ball.jpg",
              alt: "Ball valves series",
              width: 1200,
              height: 900,
            },
          },
          {
            slug: "control-valves",
            name: "Control Valves",
            description: "Precision pneumatic modulating valves for steam and chemical lines.",
            productCount: 6,
            href: "/en/categories/control-valves",
            coverImage: {
              src: "/media/cat-control.jpg",
              alt: "Control valves series",
              width: 1200,
              height: 900,
            },
          },
        ],
      },
    },
    {
      blockId: "home-en-showcase",
      blockType: "ProductShowcaseGridBlock",
      props: {
        heading: "Featured Models",
        products: [
          {
            slug: "vc-bv-100",
            sku: "VC-BV-100",
            categoryName: "Ball Valves",
            name: "Trunnion Forged Ball Valve",
            summary: "Double block and bleed API 6D ball valve.",
            href: "/en/products/vc-bv-100",
            image: {
              src: "/media/vc-bv-100.jpg",
              alt: "VC-BV-100",
              width: 1200,
              height: 900,
            },
            keyFacts: [
              { label: "Material", value: "F316L" },
              { label: "Pressure", value: "PN40" },
            ],
            tags: ["API 6D", "Oil & Gas"],
          },
          {
            slug: "vc-cv-200",
            sku: "VC-CV-200",
            categoryName: "Control Valves",
            name: "Pneumatic Control Valve",
            summary: "ANSI Class VI shutoff modulating valve.",
            href: "/en/products/vc-cv-200",
            image: {
              src: "/media/vc-cv-200.jpg",
              alt: "VC-CV-200",
              width: 1200,
              height: 900,
            },
            keyFacts: [
              { label: "Material", value: "WCB" },
              { label: "Pressure", value: "PN63" },
            ],
            tags: ["CE", "Chemical"],
          },
        ],
      },
    },
    {
      blockId: "home-en-factory",
      blockType: "FactoryProofGalleryBlock",
      props: {
        heading: "Manufacturing Facility",
        methodology: "5-axis CNC machining with full PMI and hydrostatic verification.",
        certifications: ["API 6D", "ISO 9001:2015", "CE PED"],
        addresses: [
          {
            label: "Plant",
            countryCode: "CN",
            fullAddress: "No. 88 Industrial Rd, Wenzhou",
          },
        ],
      },
    },
    {
      blockId: "home-en-rfq",
      blockType: "RfqInquiryFormBlock",
      props: {
        heading: "Request Engineering Quote",
        subheading: "Response within 24 business hours.",
        tenantId: "valvcore-demo",
        locale: "en",
        contactEmail: "sales@valvcore.example.com",
        submitEndpoint: "/api/inquiries",
      },
    },
  ];
}

/** 构造用于 Eject 独立站平权验证的企业档案与已编译站点。 */
function buildParityFixture(): {
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
  site: CompiledTenantSite;
} {
  const dossier = EnterpriseDossierSchema.parse({
    tenantId: "parity-optics",
    industry: "industrial",
    brandName: { en: "LumenCore Photonics", zh: "光核精密光电" },
    legalName: "LumenCore Photonics Manufacturing Co., Ltd.",
    foundedYear: 2016,
    domain: "https://lumencore.example.com",
    locales: ["en", "zh"],
    defaultLocale: "en",
    heroMedia: {
      path: "/media/real-hero-lab.jpg",
      alt: { en: "Optical cleanroom lab", zh: "洁净室光学装配线" },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "original",
      verifiedSource: "brochure.pdf#p1",
    },
    contact: {
      email: "sales@lumencore.example.com",
      phone: "+86-512-88001234",
      addresses: [
        {
          label: "Suzhou Plant",
          countryCode: "CN",
          fullAddress: { en: "18 Photonics Park, Suzhou", zh: "苏州市工业园区光电大道 18 号" },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "CE", "FDA CDRH"],
      clientRegions: ["Germany", "USA", "Japan"],
      factoryMetrics: [
        {
          key: "cleanroom",
          label: { en: "Cleanroom Class", zh: "洁净等级" },
          value: "ISO 6",
          verifiedSource: "brochure.pdf#p2",
        },
      ],
    },
    categories: [
      {
        slug: "fiber-lasers",
        names: { en: "Fiber Lasers", zh: "光纤激光器" },
        descriptions: {
          en: "Continuous-wave and pulsed industrial lasers.",
          zh: "连续与脉冲工业光纤激光器。",
        },
      },
    ],
    products: [
      {
        slug: "lc-1064",
        categorySlug: "fiber-lasers",
        sku: "LC-1064",
        names: { en: "LC-1064 Precision Fiber Laser", zh: "LC-1064 精密光纤激光器" },
        summaries: {
          en: "1064 nm narrow-linewidth industrial fiber laser.",
          zh: "1064 nm 窄线宽工业光纤激光器。",
        },
        applications: ["Wafer Marking", "Micro-Welding"],
        specs: [
          {
            key: "wavelength",
            label: { en: "Wavelength", zh: "工作波长" },
            value: "1064",
            unit: "nm",
            verifiedSource: "datasheet.pdf#p1",
          },
          {
            key: "power",
            label: { en: "Output Power", zh: "输出功率" },
            value: "500",
            unit: "W",
            verifiedSource: "datasheet.pdf#p1",
          },
        ],
        mediaAssets: [
          {
            path: "/media/lc-1064-real.webp",
            alt: { en: "LC-1064 laser module", zh: "LC-1064 激光器实拍" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            verifiedSource: "datasheet.pdf#p1",
          },
          {
            path: "/media/generated-diagram.svg",
            alt: { en: "Illustration diagram", zh: "结构示意图" },
            width: 1200,
            height: 900,
            provenance: "generated",
          },
        ],
        faqs: [
          {
            question: { en: "What wavelength does LC-1064 operate at?", zh: "LC-1064 的工作波长是多少？" },
            answer: { en: "1064 nm central wavelength.", zh: "中心波长为 1064 nm。" },
            verifiedSource: "datasheet.pdf#p1",
          },
        ],
      },
    ],
  });

  const blueprint = TemplateBlueprintSchema.parse({
    templateId: "tpl-parity-test",
    stack: "nextjs-payload",
    designTokens: {
      primaryColor: "#0B132B",
      accentColor: "#1D4ED8",
      surfaceColor: "#F4F7FB",
      neutralPalette: "slate",
      headingFont: "Space Grotesk",
      bodyFont: "Inter",
      textColor: "#0F172A",
      radius: "soft",
      headerStyle: "brand",
      heroVariant: "catalog-search",
      cardStyle: "bordered",
    },
    pageLayouts: [
      {
        pageType: "home",
        routePattern: "/[locale]",
        sections: [...REGISTERED_CORE_BLOCKS],
        requiredSchemas: ["Organization"],
      },
      {
        pageType: "category-index",
        routePattern: "/[locale]/categories/[slug]",
        sections: ["ProductShowcaseGridBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["BreadcrumbList"],
      },
      {
        pageType: "product-detail",
        routePattern: "/[locale]/products/[slug]",
        sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["Product"],
      },
      {
        pageType: "about",
        routePattern: "/[locale]/about",
        sections: ["HeroMetricsBlock", "FactoryProofGalleryBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["Organization"],
      },
      {
        pageType: "contact",
        routePattern: "/[locale]/contact",
        sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
        requiredSchemas: ["Organization"],
      },
    ],
  });

  const engine = new SiteGeneratorEngine();
  const site = engine.compileSiteManifest(dossier, blueprint);
  return { dossier, blueprint, site };
}

describe("EXEC-03 Task 1: 12 种公开 Hero 变体真实 DOM 结构与零幽灵选项契约", () => {
  it("HERO_VARIANTS、PUBLIC_HERO_VARIANTS 与 BLOCK_VARIANT_CATALOG.HeroMetricsBlock 严格对齐且无幽灵选项", () => {
    expect([...HERO_VARIANTS]).toEqual([...PUBLIC_HERO_VARIANTS]);
    expect([...BLOCK_VARIANT_CATALOG.HeroMetricsBlock]).toEqual([...PUBLIC_HERO_VARIANTS]);
    expect(PUBLIC_HERO_VARIANTS).toHaveLength(12);

    // 6 大新增高转化变体全部在公开目录中
    for (const v of [
      "catalog-search",
      "inline-rfq",
      "tabbed-category",
      "carousel-fullbleed",
      "carousel-thumbs",
      "oem-dual-track",
    ] as const) {
      expect(isPublicHeroVariant(v)).toBe(true);
      expect(BLOCK_VARIANT_CATALOG.HeroMetricsBlock).toContain(v);
      expect(
        resolveStorefrontTheme({ primaryColor: "#0F172A", accentColor: "#2563EB", heroVariant: v })
          .dataAttributes["data-hero"]
      ).toBe(v);
    }

    // 8 个未实现实验变体已从公开目录移除，并显式标记 experimental: true
    expect(EXPERIMENTAL_HERO_VARIANTS).toHaveLength(8);
    expect([...EXPERIMENTAL_BLOCK_VARIANT_CATALOG.HeroMetricsBlock]).toEqual([
      ...EXPERIMENTAL_HERO_VARIANTS,
    ]);
    for (const exp of EXPERIMENTAL_HERO_VARIANTS) {
      expect(isPublicHeroVariant(exp)).toBe(false);
      expect(BLOCK_VARIANT_CATALOG.HeroMetricsBlock).not.toContain(exp);
      expect(
        BLOCK_VARIANT_CATALOG_META.HeroMetricsBlock.find((entry) => entry.id === exp)?.experimental
      ).toBe(true);
      expect(
        HERO_VARIANT_REGISTRY.find((entry) => entry.id === exp)?.experimental
      ).toBe(true);
    }

    // 校验器兼容公开与历史实验变体，但坚决拒绝未知非法变体
    const okNew = validateBlockInstance({
      blockId: "home-en-hero",
      blockType: "HeroMetricsBlock",
      props: {
        headline: "Valves",
        subheadline: "API 6D forged valves",
        primaryCtaLabel: "Quote",
        primaryCtaHref: "/en/contact",
        metrics: [],
      },
      sourceFactRefs: ["hero"],
      presentation: { variant: "oem-dual-track" },
    });
    expect(okNew.valid).toBe(true);

    const badUnknown = validateBlockInstance({
      blockId: "home-en-hero-bad",
      blockType: "HeroMetricsBlock",
      props: {
        headline: "Valves",
        subheadline: "API 6D forged valves",
        primaryCtaLabel: "Quote",
        primaryCtaHref: "/en/contact",
        metrics: [],
      },
      sourceFactRefs: ["hero"],
      presentation: { variant: "ghost-unknown-hero" },
    });
    expect(badUnknown.valid).toBe(false);
  });

  it("遍历全部 12 种公开 Hero 变体，每种均渲染出差异化特征 DOM 与无障碍语义", () => {
    const signatureAssertions: Record<string, (html: string) => void> = {
      split: (html) => {
        expect(html).toContain('data-hero-archetype="split"');
        expect(html).toContain("sf-hero-split-section");
      },
      centered: (html) => {
        expect(html).toContain('data-hero-archetype="centered"');
        expect(html).toContain("sf-hero-centered-section");
        expect(html).toContain("sf-hero-centered-stack");
      },
      banner: (html) => {
        expect(html).toContain('data-hero-archetype="banner"');
        expect(html).toContain("sf-hero-banner-section");
      },
      "editorial-fullbleed": (html) => {
        expect(html).toContain('data-hero-archetype="editorial-fullbleed"');
        expect(html).toContain("sf-hero-fullbleed-section");
        expect(html).toContain("sf-fullbleed-scrim");
      },
      "bento-showcase": (html) => {
        expect(html).toContain('data-hero-archetype="bento-showcase"');
        expect(html).toContain("sf-hero-bento-section");
        expect(html).toContain("sf-hero-bento-grid");
      },
      "industrial-spec": (html) => {
        expect(html).toContain('data-hero-archetype="industrial-spec"');
        expect(html).toContain("sf-metrics-strip");
      },
      "catalog-search": (html) => {
        expect(html).toContain('data-hero-archetype="catalog-search"');
        expect(html).toContain("sf-hero-catalog-search-section");
        expect(html).toContain('role="search"');
        expect(html).toContain("sf-hero-search-input");
        expect(html).toContain("sf-hero-hot-pills");
      },
      "inline-rfq": (html) => {
        expect(html).toContain('data-hero-archetype="inline-rfq"');
        expect(html).toContain("sf-hero-inline-rfq-section");
        expect(html).toContain('data-inline-rfq="true"');
        expect(html).toContain('name="company_website_fax"');
        expect(html).toMatch(/<button[^>]+type="submit"[^>]+disabled/);
      },
      "tabbed-category": (html) => {
        expect(html).toContain('data-hero-archetype="tabbed-category"');
        expect(html).toContain("sf-hero-tabbed-section");
        expect(html).toContain('role="tablist"');
        expect(html).toContain('role="tab"');
        expect(html).toContain('aria-selected="true"');
        expect(html).toContain('role="tabpanel"');
        expect(html).toMatch(/role="tabpanel"[^>]*hidden/);
        expect(html).toContain('fetchPriority="high"');
        expect(html).toContain('fetchPriority="low"');
      },
      "carousel-fullbleed": (html) => {
        expect(html).toContain('data-hero-archetype="carousel-fullbleed"');
        expect(html).toContain("sf-hero-carousel-fullbleed");
        expect(html).toContain('data-carousel-mode="fullbleed"');
        expect(html).toContain('aria-roledescription="carousel"');
        expect(html).toContain("sf-carousel-pause");
        expect(html).toContain('fetchPriority="high"');
        expect(html).toContain('loading="eager"');
        expect(html).toContain('fetchPriority="low"');
      },
      "carousel-thumbs": (html) => {
        expect(html).toContain('data-hero-archetype="carousel-thumbs"');
        expect(html).toContain("sf-hero-carousel-thumbs");
        expect(html).toContain('data-carousel-mode="thumbs"');
        expect(html).toContain("sf-carousel-thumb-rail");
        expect(html).toContain("sf-carousel-thumb-btn");
        expect(html).toContain("sf-carousel-pause");
        expect(html).toContain('fetchPriority="high"');
      },
      "oem-dual-track": (html) => {
        expect(html).toContain('data-hero-archetype="oem-dual-track"');
        expect(html).toContain("sf-hero-oem-dual-section");
        expect(html).toContain("sf-hero-dual-tracks");
        expect(html).toContain('data-track="standard"');
        expect(html).toContain('data-track="oem"');
        expect(html).toContain("intent=oem");
      },
    };

    const renderedArchetypes = new Set<string>();
    for (const variant of BLOCK_VARIANT_CATALOG.HeroMetricsBlock) {
      const blocks = buildRichHomeBlocks(variant);
      const html = renderToStaticMarkup(
        createElement(BlockRenderer, {
          blocks,
          locale: "en",
          tenantId: "valvcore-demo",
          pageType: "home",
          heroVariant: variant,
        })
      );
      expect(signatureAssertions[variant], `Missing assertion for ${variant}`).toBeDefined();
      signatureAssertions[variant](html);
      const archetypeMatch = html.match(/data-hero-archetype="([^"]+)"/);
      expect(archetypeMatch?.[1]).toBe(variant);
      renderedArchetypes.add(archetypeMatch![1]);
    }
    expect(renderedArchetypes.size).toBe(12);

    // 验证 CSS 遵循 prefers-reduced-motion 且前台源码零 antd 污染
    const css = readFileSync(
      join(root, "packages/storefront-ui/src/storefront.css"),
      "utf-8"
    );
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain(".sf-carousel-thumb-rail");
    expect(css).toContain(".sf-parametric-filter");

    for (const file of [
      "packages/storefront-ui/src/BlockRenderer.tsx",
      "packages/storefront-ui/src/ParametricFilterClient.tsx",
      "packages/storefront-ui/src/RfqFormClient.tsx",
      "packages/storefront-ui/src/theme.ts",
    ]) {
      const src = readFileSync(join(root, file), "utf-8");
      expect(src).not.toMatch(/from\s+["']antd|@ant-design/);
    }
  });
});

describe("EXEC-03 Task 2: 参数化选型器动态聚合、组合筛选与一键带参询盘", () => {
  const sampleProducts: ParametricProductItem[] = [
    {
      slug: "bv-316-pn40",
      sku: "BV-316-40",
      name: "DN50 Stainless Ball Valve",
      categoryName: "Ball Valves",
      specs: [
        { key: "size", label: "Nominal Size", value: "DN50" },
        { key: "pressure", label: "Pressure Rating", value: "PN40" },
      ],
      attributes: [{ key: "material", label: "Body Material", value: "316L" }],
      certifications: ["API 6D", "CE"],
      keyFacts: [
        { label: "Body Material", value: "316L" },
        { label: "Pressure Rating", value: "PN40" },
      ],
    },
    {
      slug: "bv-wcb-pn63",
      sku: "BV-WCB-63",
      name: "DN100 Forged Carbon Ball Valve",
      categoryName: "Ball Valves",
      specs: [
        { key: "size", label: "Nominal Size", value: "DN100" },
        { key: "pressure", label: "Pressure Rating", value: "PN63" },
      ],
      attributes: [{ key: "material", label: "Body Material", value: "A105" }],
      certifications: ["API 6D", "ATEX"],
      keyFacts: [
        { label: "Body Material", value: "A105" },
        { label: "Pressure Rating", value: "PN63" },
      ],
    },
    {
      slug: "bv-316-pn63",
      sku: "BV-316-63",
      name: "DN100 High-Pressure SS Valve",
      categoryName: "Ball Valves",
      specs: [
        { key: "size", label: "Nominal Size", value: "DN100" },
        { key: "pressure", label: "Pressure Rating", value: "PN63" },
      ],
      attributes: [{ key: "material", label: "Body Material", value: "316L" }],
      certifications: ["ISO 15848", "CE"],
      keyFacts: [
        { label: "Body Material", value: "316L" },
        { label: "Pressure Rating", value: "PN63" },
      ],
    },
  ];

  it("自动识别材质、口径、压力、波长与认证维度，并支持同组 OR / 跨组 AND 精确过滤", () => {
    expect(classifyParametricFacetKind("Body Material")).toBe("material");
    expect(classifyParametricFacetKind("Pressure Rating")).toBe("pressure");
    expect(classifyParametricFacetKind("Wavelength")).toBe("wavelength");
    expect(classifyParametricFacetKind("Nominal Size")).toBe("dimension");
    expect(classifyParametricFacetKind("Certification")).toBe("certification");

    const facets = aggregateParametricFacets(sampleProducts, {
      maxGroups: 4,
      certificationLabel: "Certification",
    });
    expect(facets.length).toBeGreaterThanOrEqual(3);
    expect(facets.map((f) => f.kind)).toContain("material");
    expect(facets.map((f) => f.kind)).toContain("dimension");
    expect(facets.map((f) => f.kind)).toContain("pressure");

    const matKey = facets.find((f) => f.kind === "material")!.key;
    const pressKey = facets.find((f) => f.kind === "pressure")!.key;

    // 跨组 AND: Material=316L AND Pressure=PN63 -> 仅命中 bv-316-pn63
    const andFiltered = filterParametricProducts(sampleProducts, {
      [matKey]: ["316L"],
      [pressKey]: ["PN63"],
    });
    expect(andFiltered.map((p) => p.slug)).toEqual(["bv-316-pn63"]);

    // 同组 OR: Pressure=PN40 OR PN63 + Material=316L -> 命中 2 款 316L
    const orFiltered = filterParametricProducts(sampleProducts, {
      [matKey]: ["316L"],
      [pressKey]: ["PN40", "PN63"],
    });
    expect(orFiltered.map((p) => p.slug)).toEqual(["bv-316-pn40", "bv-316-pn63"]);

    // 一键带参询盘 URL 正确拼装 specs、skus 与 intent
    const href = buildParametricRfqHref({
      contactHref: "/zh/contact#rfq",
      selectedByGroup: { [matKey]: ["316L"], [pressKey]: ["PN63"] },
      facetLabels: { [matKey]: "材质", [pressKey]: "压力等级" },
      categoryName: "球阀系列",
      matchedSkus: ["BV-316-63"],
    });
    const parsed = new URL(href, "https://example.invalid");
    expect(parsed.pathname).toBe("/zh/contact");
    expect(parsed.hash).toBe("#rfq");
    expect(parsed.searchParams.get("intent")).toBe("quote");
    expect(parsed.searchParams.get("category")).toBe("球阀系列");
    expect(parsed.searchParams.get("specs")).toContain("316L");
    expect(parsed.searchParams.get("specs")).toContain("PN63");
    expect(parsed.searchParams.get("skus")).toBe("BV-316-63");
  });

  it("在分类列表区块自动挂载 ParametricFilterClient 并渲染中文‘带着已选规格询盘’入口", () => {
    const blocks: StorefrontBlock[] = [
      {
        blockId: "cat-ball-valves-zh-showcase",
        blockType: "ProductShowcaseGridBlock",
        props: {
          heading: "高压球阀系列",
          products: sampleProducts.map((p) => ({
            slug: p.slug,
            sku: p.sku,
            categoryName: p.categoryName,
            name: p.name,
            summary: `${p.name} summary`,
            href: `/zh/products/${p.slug}`,
            keyFacts: p.keyFacts ?? [],
            specs: p.specs,
            attributes: p.attributes,
            certifications: p.certifications,
            tags: p.certifications ?? [],
          })),
        },
      },
    ];

    const html = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks,
        locale: "zh",
        tenantId: "valvcore-demo",
        pageType: "category-index",
      })
    );

    expect(html).toContain('data-parametric-selector="true"');
    expect(html).toContain('data-parametric-rfq-cta="true"');
    expect(html).toContain("带着已选规格询盘");
    expect(html).toContain('data-sf-slug="bv-316-pn40"');
    expect(html).toContain("Body Material");
    expect(html).toContain("316L");
    expect(html).toContain("PN63");

    // 独立组件直接渲染英文与越文均正常
    const enHtml = renderToStaticMarkup(
      createElement(ParametricFilterClient, {
        gridId: "grid-en",
        products: sampleProducts,
        contactHref: "/en/contact#rfq",
        categoryName: "Ball Valves",
        locale: "en",
      })
    );
    expect(enHtml).toContain("Inquire with Selected Specs");
  });
});

describe("EXEC-03 Task 3: Eject 独立站 100% Hosted <-> Eject 平权门禁", () => {
  it("Eject 输出包含完整 OpenGraph、JSON-LD 净化、联系页 ?product= SSR 预填、multipart 图纸附件接口与零强制 Google Fonts 外链", () => {
    const { dossier, site } = buildParityFixture();

    // 刻意在编译后产品页 JSON-LD 中注入伪造 offers、aggregateRating 与未核验 SVG 图，检验导出净化能力
    const prodPage = site.pages.find((p) => p.route === "/en/products/lc-1064")!;
    prodPage.jsonLdGraph = [
      ...prodPage.jsonLdGraph.filter((e) => e["@type"] !== "Product"),
      {
        "@type": "Product",
        name: "LC-1064 Precision Fiber Laser",
        image: [
          "https://lumencore.example.com/media/generated-diagram.svg",
          "https://lumencore.example.com/media/lc-1064-real.webp",
        ],
        offers: { "@type": "Offer", price: "99999" },
        aggregateRating: { "@type": "AggregateRating", ratingValue: "5.0" },
      },
    ];

    // 直接核验导出的 OG 与 JSON-LD 净化辅助函数
    const ogUrl = resolveVerifiedPageOgImage(site, prodPage, dossier);
    expect(ogUrl).toBe("https://lumencore.example.com/media/lc-1064-real.webp");

    const sanitizedGraph = sanitizeStorefrontJsonLdGraph(prodPage, site.domain, dossier);
    const sanitizedProduct = sanitizedGraph.find((e) => e["@type"] === "Product")!;
    expect(sanitizedProduct.offers).toBeUndefined();
    expect(sanitizedProduct.aggregateRating).toBeUndefined();
    expect(sanitizedProduct.sku).toBe("LC-1064");
    expect(sanitizedProduct.image).toBe("https://lumencore.example.com/media/lc-1064-real.webp");

    const files = buildStandaloneSiteFiles({
      site,
      dossier,
      robotsTxt: "User-agent: *\nAllow: /\n",
      sitemapXml: "<urlset></urlset>",
    });
    const byPath = new Map(files.map((f) => [f.relativePath, f.content]));

    // 零 @siteforge/ 私有包耦合，且包含 ParametricFilterClient 与 storefront-seo
    for (const file of files) {
      expect(file.content).not.toContain("@siteforge/");
    }
    expect(byPath.has("src/components/ParametricFilterClient.tsx")).toBe(true);
    expect(byPath.has("src/lib/storefront-seo.ts")).toBe(true);
    expect(byPath.has("src/data/verified-media.json")).toBe(true);

    // site.json 本身已在导出期完成 JSON-LD 净化
    const exportedSite = JSON.parse(byPath.get("src/data/site.json")!) as CompiledTenantSite;
    const exportedProdPage = exportedSite.pages.find((p) => p.route === "/en/products/lc-1064")!;
    const exportedProdLd = exportedProdPage.jsonLdGraph.find((e) => e["@type"] === "Product")!;
    expect(exportedProdLd.offers).toBeUndefined();
    expect(exportedProdLd.aggregateRating).toBeUndefined();
    expect(exportedProdLd.image).toBe("https://lumencore.example.com/media/lc-1064-real.webp");

    // 路由页具备完整 OpenGraph、JSON-LD 净化与联系页 ?product= SSR 预填
    const routePageTsx = byPath.get("src/app/[locale]/[[...slug]]/page.tsx")!;
    expect(routePageTsx).toContain("openGraph:");
    expect(routePageTsx).toContain("resolveVerifiedPageOgImage");
    expect(routePageTsx).toContain("sanitizeStorefrontJsonLdGraph");
    expect(routePageTsx).toContain("searchParams");
    expect(routePageTsx).toContain("resolvedSearch?.product");
    expect(routePageTsx).toContain("IS_STATIC_EXPORT");

    // 离线安全字体栈：StorefrontShell、布局与样式零强制 fonts.googleapis.com / fonts.gstatic.com 外链
    expect(
      buildGoogleFontsHref({ headingFont: "Space Grotesk", bodyFont: "Inter" }, "en", {
        offlineSafe: true,
      })
    ).toBeNull();
    const shellTsx = byPath.get("src/components/StorefrontShell.tsx")!;
    expect(shellTsx).not.toContain("fonts.googleapis.com");
    expect(shellTsx).not.toContain("fonts.gstatic.com");
    expect(byPath.get("src/app/(root)/layout.tsx")!).not.toContain("fonts.googleapis.com");
    expect(byPath.get("src/app/[locale]/layout.tsx")!).not.toContain("fonts.googleapis.com");
    expect(byPath.get("src/app/globals.css")!).not.toContain("fonts.googleapis.com");
    expect(byPath.get("src/app/globals.css")!.replace(/\r\n/g, "\n")).toContain(
      STOREFRONT_VARIANT_CSS
    );

    // 独立站 /api/inquiries 支持 multipart 附件、魔数校验、蜜罐防垃圾、非公开 UUID 存储与 Webhook 附件转发
    const inquiryRouteTs = byPath.get("src/app/api/inquiries/route.ts")!;
    expect(inquiryRouteTs).toContain("multipart/form-data");
    expect(inquiryRouteTs).toContain("company_website_fax");
    expect(inquiryRouteTs).toContain("ISO-10303-21;");
    expect(inquiryRouteTs).toContain("hasExecutableMagic");
    expect(inquiryRouteTs).toContain("DANGEROUS_MARKUP_RE");
    expect(inquiryRouteTs).toContain("MAX_FILE_BYTES = 10 * 1024 * 1024");
    expect(inquiryRouteTs).toContain("MAX_TOTAL_BYTES = 25 * 1024 * 1024");
    expect(inquiryRouteTs).toContain('".xlsx"');
    expect(inquiryRouteTs).toContain('".csv"');
    expect(inquiryRouteTs).toContain("forwardForm");

    // 对关键生成 TS/TSX 模板执行 TypeScript 语法诊断，确保零编译语法错误
    for (const relPath of [
      "src/lib/storefront-seo.ts",
      "src/app/[locale]/[[...slug]]/page.tsx",
      "src/app/api/inquiries/route.ts",
      "src/components/StorefrontShell.tsx",
    ]) {
      const src = byPath.get(relPath)!;
      const result = ts.transpileModule(src, {
        fileName: relPath,
        reportDiagnostics: true,
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
        },
      });
      expect(result.diagnostics ?? [], `TS syntax diagnostics in ${relPath}`).toHaveLength(0);
    }

    // 可选 CSS 裁剪函数工作正常且不破坏默认导出
    const pruned = pruneStandaloneCssForSite(STOREFRONT_VARIANT_CSS, site);
    expect(pruned.length).toBeLessThanOrEqual(STOREFRONT_VARIANT_CSS.length);
  });
});
