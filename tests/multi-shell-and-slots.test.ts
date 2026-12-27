/**
 * @file 渐进式混合架构升级全链路测试（Phase 1-4）
 * @description 覆盖 4 套页头、4 套页脚、6 套首屏几何差异、双层容器槽位（SplitLayout / BentoGrid）、
 * 4 个新 B2B 业务区块、Proof Guard 与 Page Manifest 递归校验、独立站导出同源性以及 Design Studio 权限边界。
 */
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { validateBlockInstance } from "@siteforge/blocks";
import {
  SiteGeneratorEngine,
  buildStandaloneSiteFiles,
  evaluatePageManifest,
  siteStructureIssues,
} from "@siteforge/generator";
import { auditContentQuality } from "@siteforge/seo-geo";
import {
  BlockRenderer,
  StorefrontShell,
  resolveShellLayouts,
  type ShellSiteData,
} from "@siteforge/storefront-ui";

const platformRequire = createRequire(join(process.cwd(), "apps/platform/package.json"));
const { createElement } = platformRequire("react");
const { renderToStaticMarkup } = platformRequire("react-dom/server");

/** 构造包含新 B2B 扩展事实（案例、技术文档、买家评价、制造故事）的核验档案。 */
function createRichDossier(): EnterpriseDossier {
  return EnterpriseDossierSchema.parse({
    tenantId: "hybrid-demo",
    industry: "industrial",
    brandName: { en: "Kestrel Motion", zh: "隼动精工" },
    legalName: "Kestrel Motion Systems Co., Ltd.",
    foundedYear: 2012,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: "https://kestrel.example.com",
    contact: {
      email: "sales@kestrel.example.com",
      phone: "+86-512-6688-9001",
      whatsapp: "+8613800009001",
      socials: [
        { platform: "linkedin", url: "https://linkedin.com/company/kestrel" },
        { platform: "youtube", url: "https://youtube.com/@kestrel" },
      ],
      addresses: [
        {
          label: "Suzhou Plant",
          countryCode: "CN",
          fullAddress: { en: "No. 188 SIP Industrial Park, Suzhou", zh: "苏州工业园区188号" },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "CE"],
      factoryMetrics: [
        {
          key: "plant-area",
          label: { en: "Cleanroom Facility", zh: "洁净厂房面积" },
          value: "18,000",
          unit: "sqm",
          verifiedSource: "profile.md#L4",
        },
        {
          key: "annual-output",
          label: { en: "Annual Output", zh: "年交付产能" },
          value: "42,000",
          unit: "units",
          verifiedSource: "profile.md#L5",
        },
      ],
      clientRegions: ["Germany", "Japan", "North America"],
      manufacturingMethodology: {
        en: "100% laser interferometer calibration before shipment.",
        zh: "全系出厂执行激光干涉仪精度校准。",
      },
    },
    companyProfile: {
      summary: {
        en: "Direct manufacturer of precision linear actuators and rotary stages.",
        zh: "专注精密直线执行器与旋转平台的源头制造工厂。",
      },
      verifiedSource: "profile.md#L1",
    },
    heroMedia: {
      path: "/media/hero-stage.jpg",
      alt: { en: "Precision motion plant", zh: "精密运动平台车间" },
      width: 1400,
      height: 780,
      isHero: true,
    },
    factoryMedia: [
      {
        path: "/media/factory-metrology.jpg",
        alt: { en: "Metrology lab", zh: "计量检测实验室" },
        width: 1200,
        height: 800,
      },
    ],
    highlights: [
      {
        title: { en: "Sub-Micron Repeatability", zh: "亚微米级重复定位" },
        description: {
          en: "Verified ±0.5 um repeatability across 42,000 annual units.",
          zh: "经激光干涉仪核验，实现 ±0.5 微米重复定位精度。",
        },
        verifiedSource: "profile.md#L8",
      },
    ],
    processSteps: [
      {
        title: { en: "Application Engineering", zh: "工况选型评估" },
        description: { en: "Verify load, stroke, and cycle life.", zh: "核验负载、行程与寿命要求。" },
        verifiedSource: "process.md#L1",
      },
      {
        title: { en: "Laser Inspection", zh: "激光干涉校准" },
        description: { en: "Full travel accuracy report per unit.", zh: "逐台出具全行程精度检测报告。" },
        verifiedSource: "process.md#L2",
      },
    ],
    caseStudies: [
      {
        id: "case-wafer",
        title: { en: "Semiconductor Wafer Inspection Line", zh: "半导体晶圆检测产线" },
        industry: { en: "Semiconductor", zh: "半导体装备" },
        summary: {
          en: "Deployed 60 closed-loop linear stages in an ISO Class 5 cleanroom.",
          zh: "在千级洁净车间交付 60 套闭环直线模组。",
        },
        outcome: {
          en: "Cut settling time by 28% with zero unscheduled downtime.",
          zh: "整定时间缩短 28%，全年零非计划停机。",
        },
        metrics: [{ label: { en: "Settling Gain", zh: "整定提速" }, value: "28%" }],
        image: {
          path: "/media/factory-metrology.jpg",
          alt: { en: "Wafer stage deployment", zh: "晶圆平台交付" },
          width: 1200,
          height: 800,
        },
        relatedProductSlug: "km-stage-200",
        verifiedSource: "cases.md#L3",
      },
    ],
    resources: [
      {
        id: "res-cat-2026",
        title: { en: "2026 Linear Stage Engineering Catalog", zh: "2026 精密直线平台选型手册" },
        category: "catalog",
        format: "PDF",
        sizeLabel: "4.8 MB",
        href: "/media/catalog-2026.pdf",
        description: { en: "Full dimensional CAD references and load charts.", zh: "包含全系外形尺寸与负载选型曲线。" },
        verifiedSource: "resources.md#L1",
      },
    ],
    testimonials: [
      {
        id: "test-1",
        quote: {
          en: "Every stage arrived with individual interferometer charts matching our tolerance envelope.",
          zh: "每台出厂均附带实测干涉仪报告，精度与项目要求完全一致。",
        },
        author: "Dr. Lukas Weber",
        role: { en: "VP of Automation", zh: "自动化副总裁" },
        company: "Bavaria Optical GmbH",
        region: "Germany",
        verifiedSource: "testimonials.md#L2",
      },
    ],
    stories: [
      {
        id: "metrology-lab",
        eyebrow: { en: "Quality Architecture", zh: "品控体系" },
        title: { en: "Inside Our Temperature-Controlled Metrology Bay", zh: "走进恒温激光计量实验室" },
        body: {
          en: "Every axis undergoes 12-hour run-in and bidirectional laser mapping before crating.",
          zh: "每条精密模组出厂前均在恒温实验室完成 12 小时跑合与双向激光标定。",
        },
        highlights: [
          { en: "ISO 9001:2015 traceable calibration certificates", zh: "ISO 9001:2015 可溯源校准证书" },
        ],
        image: {
          path: "/media/factory-metrology.jpg",
          alt: { en: "Metrology bay", zh: "计量实验室" },
          width: 1200,
          height: 800,
        },
        ctaLabel: { en: "Inspect Factory Standards", zh: "查看工厂资质" },
        ctaHref: "/about",
        verifiedSource: "story.md#L1",
      },
    ],
    categories: [
      {
        slug: "linear-stages",
        names: { en: "Linear Stages", zh: "精密直线平台" },
        descriptions: { en: "Direct-drive linear motion axes.", zh: "直驱精密直线运动模组。" },
      },
      {
        slug: "rotary-tables",
        names: { en: "Rotary Tables", zh: "直驱旋转台" },
        descriptions: { en: "Zero-backlash direct drive rotary indexing.", zh: "零背隙直驱精密分度台。" },
      },
    ],
    products: [
      {
        slug: "km-stage-200",
        sku: "KM-200",
        categorySlug: "linear-stages",
        names: { en: "KM-200 Direct Drive Stage", zh: "KM-200 直驱直线平台" },
        summaries: { en: "200 mm stroke ironless linear motor stage.", zh: "200mm 行程无铁芯直线电机平台。" },
        specs: [
          { key: "stroke", label: { en: "Stroke", zh: "行程" }, value: "200", unit: "mm", verifiedSource: "km200.md#L2" },
        ],
        applications: ["Wafer Inspection", "Laser Micromachining"],
        mediaAssets: [
          {
            path: "/media/km-200.jpg",
            alt: { en: "KM-200 Stage", zh: "KM-200 平台" },
            width: 1200,
            height: 900,
            isHero: true,
          },
        ],
        faqs: [
          {
            question: { en: "Is vacuum-compatible grease available?", zh: "是否支持真空润滑脂定制？" },
            answer: { en: "Yes, cleanroom and vacuum options are verified on request.", zh: "支持洁净室与低挥发真空润滑方案。" },
            verifiedSource: "km200.md#L12",
          },
        ],
      },
    ],
  });
}

function createBlueprint(extra: Partial<TemplateBlueprint> = {}): TemplateBlueprint {
  return TemplateBlueprintSchema.parse({
    templateId: "b2b-industrial-payload-v2",
    stack: "nextjs-payload",
    designTokens: {
      primaryColor: "#0B132B",
      accentColor: "#1D4ED8",
      surfaceColor: "#F4F7FB",
      headingFont: "Sora",
      bodyFont: "Inter",
      textColor: "#0F172A",
      radius: "soft",
      headerStyle: "dark",
      headerLayout: "split-enterprise",
      footerLayout: "cta-banded",
      heroVariant: "bento-showcase",
      surfaceMood: "dark-tech",
      cardStyle: "elevated",
      ...extra.designTokens,
    },
    ...(extra.customBlocks ? { customBlocks: extra.customBlocks } : {}),
    pageLayouts: [
      {
        pageType: "home",
        routePattern: "/[locale]",
        sections: [
          "HeroMetricsBlock",
          "CategoryMatrixBlock",
          "ProductShowcaseGridBlock",
          "FactoryProofGalleryBlock",
          "ProcessTimelineBlock",
          "BuyerFaqAccordionBlock",
          "RfqInquiryFormBlock",
        ],
        requiredSchemas: ["Organization", "FAQPage"],
      },
      {
        pageType: "category-index",
        routePattern: "/[locale]/categories/[slug]",
        sections: ["ProductShowcaseGridBlock", "CategoryMatrixBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["CollectionPage", "BreadcrumbList"],
      },
      {
        pageType: "product-detail",
        routePattern: "/[locale]/products/[slug]",
        sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "FactoryProofGalleryBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["Product", "BreadcrumbList"],
      },
      {
        pageType: "about",
        routePattern: "/[locale]/about",
        sections: ["FactoryProofGalleryBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
      {
        pageType: "contact",
        routePattern: "/[locale]/contact",
        sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
    ],
  });
}

describe("Phase 1-4 多骨架壳体、双层容器与新 B2B 区块", () => {
  const generator = new SiteGeneratorEngine();

  it("4 套页头与 4 套页脚各自渲染差异化 DOM 结构并保留询盘入口", () => {
    const dossier = createRichDossier();
    const headerVariants = [
      "utility-industrial",
      "clean-floating",
      "centered-editorial",
      "split-enterprise",
    ] as const;
    const footerVariants = [
      "enterprise-4col",
      "cta-banded",
      "minimal-editorial",
      "compact-3col",
    ] as const;

    const headerSignatures = new Set<string>();
    const footerSignatures = new Set<string>();

    for (let i = 0; i < 4; i++) {
      const headerLayout = headerVariants[i];
      const footerLayout = footerVariants[i];
      const bp = createBlueprint({ designTokens: { primaryColor: "#102C3C", accentColor: "#C13922", headerLayout, footerLayout } });
      const site = generator.compileSiteManifest(dossier, bp);
      const page = site.pages.find((p) => p.route === "/en")!;
      const html = renderToStaticMarkup(
        createElement(
          StorefrontShell,
          { site: site as unknown as ShellSiteData, page, locale: "en", slug: [] },
          createElement("div", null, "body")
        )
      );

      expect(html).toContain(`data-header-layout="${headerLayout}"`);
      expect(html).toContain(`data-footer-layout="${footerLayout}"`);
      expect(html).toContain("/en/contact");

      const headerMatch = html.match(/<header[\s\S]*?<\/header>/)?.[0] ?? "";
      const footerMatch = html.match(/<footer[\s\S]*?<\/footer>/)?.[0] ?? "";
      headerSignatures.add(headerMatch);
      footerSignatures.add(footerMatch);
    }

    expect(headerSignatures.size).toBe(4);
    expect(footerSignatures.size).toBe(4);
    expect(resolveShellLayouts({ surfaceMood: "warm-editorial" })).toEqual({
      headerLayout: "centered-editorial",
      footerLayout: "minimal-editorial",
    });
  });

  it("6 套首屏中 Bento、Fullbleed、Centered 与轮播开关渲染出各自独立几何结构", () => {
    const dossier = createRichDossier();

    const bentoSite = generator.compileSiteManifest(
      dossier,
      createBlueprint({ designTokens: { primaryColor: "#0B132B", accentColor: "#1D4ED8", heroVariant: "bento-showcase" } })
    );
    const bentoHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: bentoSite.pages.find((p) => p.route === "/en")!.blocks,
        locale: "en",
        heroVariant: "bento-showcase",
        pageType: "home",
      })
    );
    expect(bentoHtml).toContain("sf-hero-bento-grid");
    expect(bentoHtml).toContain("sf-bento-kpi-tile");

    const fullbleedSite = generator.compileSiteManifest(
      dossier,
      createBlueprint({ designTokens: { primaryColor: "#1C2A24", accentColor: "#854D0E", heroVariant: "editorial-fullbleed" } })
    );
    const fullbleedHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: fullbleedSite.pages.find((p) => p.route === "/en")!.blocks,
        locale: "en",
        heroVariant: "editorial-fullbleed",
        pageType: "home",
      })
    );
    expect(fullbleedHtml).toContain("sf-hero-fullbleed-section");
    expect(fullbleedHtml).toContain("sf-fullbleed-rail");

    const centeredSite = generator.compileSiteManifest(
      dossier,
      createBlueprint({ designTokens: { primaryColor: "#0C4A52", accentColor: "#0E7490", heroVariant: "centered" } })
    );
    const centeredHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: centeredSite.pages.find((p) => p.route === "/en")!.blocks,
        locale: "en",
        heroVariant: "centered",
        heroCarousel: false,
        pageType: "home",
      })
    );
    expect(centeredHtml).toContain("sf-hero-centered-section");
    expect(centeredHtml).toContain("sf-hero-panorama");

    // 开启 heroCarousel=true 时即使在 bento-showcase 也可按需切换为多图轮播
    const forcedCarouselHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: bentoSite.pages.find((p) => p.route === "/en")!.blocks,
        locale: "en",
        heroVariant: "bento-showcase",
        heroCarousel: true,
        pageType: "home",
      })
    );
    expect(forcedCarouselHtml).toContain("sf-hero-carousel-section");
  });

  it("自动编译 4 个新 B2B 区块并物化 SplitLayoutBlock + BentoGridBlock 双层槽位，且通过 Proof Guard、Manifest 与导出检查", () => {
    const dossier = createRichDossier();
    const blueprint = createBlueprint({
      customBlocks: [
        {
          id: "overview-bento",
          blockType: "BentoGridBlock",
          pageType: "home",
          insertAfter: "CategoryMatrixBlock",
        },
        {
          id: "proof-split",
          blockType: "SplitLayoutBlock",
          pageType: "home",
          insertAfter: "ProductShowcaseGridBlock",
          config: { ratio: "60-40" },
          slotBlocks: {
            left: ["FactoryProofGalleryBlock"],
            right: ["ResourceDownloadsBlock"],
          },
        },
      ],
    });

    const site = generator.compileSiteManifest(dossier, blueprint);
    const enHome = site.pages.find((p) => p.route === "/en")!;
    const blockTypes = enHome.blocks.map((b) => b.blockType);

    expect(blockTypes).toContain("CaseStudiesBlock");
    expect(blockTypes).toContain("TestimonialsBlock");
    expect(blockTypes).toContain("MediaStoryBlock");
    expect(blockTypes).toContain("BentoGridBlock");
    expect(blockTypes).toContain("SplitLayoutBlock");

    const splitBlock = enHome.blocks.find((b) => b.blockType === "SplitLayoutBlock")!;
    expect(splitBlock.slots?.left?.map((b) => b.blockType)).toEqual(["FactoryProofGalleryBlock"]);
    expect(splitBlock.slots?.right?.map((b) => b.blockType)).toEqual(["ResourceDownloadsBlock"]);

    // 校验结构规则、页面清单与 Proof Guard 零阻断
    expect(siteStructureIssues(site)).toEqual([]);
    const manifest = evaluatePageManifest(dossier, site, generator.generateSitemapXml(site));
    expect(manifest.passed).toBe(true);
    const contentFindings = auditContentQuality(dossier, site).filter((f) => f.severity === "blocker");
    expect(contentFindings).toEqual([]);

    // 校验超过 2 层的容器嵌套会被 Block 契约拒绝
    const illegalNested = validateBlockInstance({
      blockId: "outer",
      blockType: "SplitLayoutBlock",
      props: { ratio: "50-50" },
      sourceFactRefs: ["customBlocks"],
      slots: {
        left: [
          {
            blockId: "inner",
            blockType: "SplitLayoutBlock",
            props: { ratio: "50-50" },
            sourceFactRefs: ["customBlocks"],
          },
        ],
      },
    });
    expect(illegalNested.valid).toBe(false);

    // 校验完整 SSR 渲染包含所有 6 个新区块 DOM
    const rendered = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: enHome.blocks,
        locale: "en",
        heroVariant: "bento-showcase",
        pageType: "home",
      })
    );
    expect(rendered).toContain("sf-split-layout-section");
    expect(rendered).toContain("sf-bento-grid-section");
    expect(rendered).toContain("sf-cases-section");
    expect(rendered).toContain("sf-resources-section");
    expect(rendered).toContain("sf-testimonials-section");
    expect(rendered).toContain("sf-media-story-section");

    // 校验独立站导出产物 100% 同步新外壳与新区块且零后台依赖
    const exported = buildStandaloneSiteFiles({
      site,
      dossier,
      robotsTxt: generator.generateRobotsTxt(site),
      sitemapXml: generator.generateSitemapXml(site),
    });
    const byPath = new Map(exported.map((f) => [f.relativePath, f.content]));
    expect(byPath.get("src/components/StorefrontShell.tsx")).toContain("centered-editorial");
    expect(byPath.get("src/components/BlockRenderer.tsx")).toContain("SplitLayoutBlock");
    expect(byPath.get("src/app/globals.css")).toContain(".sf-hero-bento-grid");
    expect(byPath.get("package.json")).not.toContain("antd");
  });
});
