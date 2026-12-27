import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  buildStandaloneSiteFiles,
  resolveTenantWorkspacePaths,
  writeWorkspaceBlueprint,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  BlockRenderer,
  EMPTY_TARGET_ATTRS,
  StorefrontShell,
  sfInteractiveControl,
  sfTarget,
  type ShellPageData,
  type ShellSiteData,
  type StorefrontBlock,
} from "@siteforge/storefront-ui";
import {
  authenticateAccount,
  revokeSessionFromRequest,
  signPreview,
} from "../apps/platform/src/lib/admin-auth";
import { buildFiles, writeJson } from "../apps/platform/src/lib/build-files";
import {
  LIVE_PREVIEW_RUN_ID,
  hasLiveRelease,
  previewPaths,
} from "../apps/platform/src/lib/build-preview";
import { readDesignStudioState } from "../apps/platform/src/lib/design-studio";
import { liveDirectory, promoteVersion } from "../apps/platform/src/lib/release-store";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { GET as getDesignStudio } from "../apps/platform/src/app/api/admin/sites/[slug]/design-studio/route";

const platformRequire = createRequire(join(process.cwd(), "apps/platform/package.json"));
const { createElement } = platformRequire("react") as typeof import("react");
const { renderToStaticMarkup } = platformRequire("react-dom/server") as typeof import("react-dom/server");

const PUBLIC_POLLUTION_RE =
  /data-sf-(?:target|block-id|block-type|variant|inspectable|slide|slot|canonical|interactive-control|source)|StudioPreviewBridge|sf-studio|antd/i;

/** 构造含最小 IHDR 文件头的确定性 PNG 缓冲，用于测试核验媒体与轮播渲染。 */
function makePngBuffer(width: number, height: number): Buffer {
  const buf = Buffer.alloc(64);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

/** 构造用于 SSR 零污染与三层标记断言的完整区块列表（含 Hero 轮播、Split 嵌套槽位、Bento 网格与 Editorial 区块）。 */
function buildSampleBlocks(): StorefrontBlock[] {
  return [
    {
      blockId: "home-en-hero",
      blockType: "HeroMetricsBlock",
      canonicalKey: "home-hero",
      presentation: { variant: "industrial-spec" },
      localStyle: {
        paddingScale: "spacious",
        maxWidth: "wide",
        align: "center",
        overlayOpacity: 0.65,
      },
      props: {
        eyebrow: "ISO 9001 Precision Valves",
        headline: "Industrial Flow Control Systems",
        subheadline: "Engineered stainless valves with verified pressure ratings.",
        primaryCtaLabel: "Request Quote",
        primaryCtaHref: "/en/contact",
        secondaryCtaLabel: "Explore Products",
        secondaryCtaHref: "/en/categories/valves",
        carouselMode: "on",
        carouselIntervalMs: 6000,
        showMetrics: true,
        metrics: [{ label: "Pressure Rating", value: "PN40", unit: "bar" }],
        slides: [
          {
            id: "home-en-slide-hero",
            slideKey: "slide-hero",
            eyebrow: "Slide 1",
            headline: "Forged Valve Assemblies",
            subheadline: "Zero-leakage stems tested to EN 12266.",
            ctaLabel: "Request Quote",
            ctaHref: "/en/contact",
            image: {
              src: "/media/hero-main.png",
              alt: "Forged valve assembly",
              width: 1280,
              height: 720,
            },
          },
          {
            id: "home-en-slide-factory",
            slideKey: "slide-factory",
            eyebrow: "Slide 2",
            headline: "Automated CNC Machining Line",
            subheadline: "Five-axis inspection on every valve body.",
            ctaLabel: "View Factory",
            ctaHref: "/en/about",
            image: {
              src: "/media/factory-line.png",
              alt: "CNC machining workshop",
              width: 1280,
              height: 720,
            },
          },
        ],
      },
    },
    {
      blockId: "home-en-split",
      blockType: "SplitLayoutBlock",
      canonicalKey: "home-split",
      props: {
        eyebrow: "Engineering & Delivery",
        heading: "Factory & Process",
        ratio: "60-40",
      },
      slots: {
        left: [
          {
            blockId: "home-en-factory",
            blockType: "FactoryProofGalleryBlock",
            canonicalKey: "home-factory",
            props: {
              heading: "Quality & Certifications",
              certifications: ["ISO 9001:2015", "CE"],
              addresses: [
                {
                  label: "HQ",
                  countryCode: "CN",
                  fullAddress: "No. 18 Industrial Road, Suzhou",
                },
              ],
            },
          },
        ],
        right: [
          {
            blockId: "home-en-process",
            blockType: "ProcessTimelineBlock",
            canonicalKey: "home-process",
            props: {
              heading: "Order Workflow",
              steps: [
                {
                  stepNumber: "01",
                  title: "Drawing Review",
                  description: "Verify CAD tolerances and alloy grades.",
                },
              ],
            },
          },
        ],
      },
    },
    {
      blockId: "home-en-bento",
      blockType: "BentoGridBlock",
      canonicalKey: "home-bento",
      props: {
        eyebrow: "Capabilities",
        heading: "Core Highlights",
        items: [
          {
            id: "cell-iso",
            title: "ISO 9001 Quality Control",
            description: "100% hydrostatic test before dispatch.",
            span: "wide",
          },
          {
            id: "cell-leadtime",
            title: "14-Day Standard Dispatch",
            description: "Stocked valve bodies ready for assembly.",
            span: "normal",
          },
        ],
      },
    },
    {
      blockId: "home-en-editorial-story",
      blockType: "MediaStoryBlock",
      canonicalKey: "home-editorial-story",
      localStyle: { paddingScale: "compact" },
      props: {
        heading: "Editorial Manufacturing Narrative",
        body: "Precision metallurgy built for continuous industrial service.",
      },
    },
  ];
}

/** 构造用于 StorefrontShell 渲染测试的站点与页面数据，启用全部壳体通栏与面包屑。 */
function buildSampleShellData(blocks: StorefrontBlock[]): {
  site: ShellSiteData;
  page: ShellPageData;
} {
  const page: ShellPageData = {
    route: "/en/products/ap-400",
    locale: "en",
    pageType: "product-detail",
    title: "AP-400 Stainless Ball Valve",
    description: "Verified datasheet for AP-400 ball valve.",
    blocks,
    jsonLdGraph: [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: "https://p0-valve.example.com/en" },
          { "@type": "ListItem", position: 2, name: "Ball Valves", item: "https://p0-valve.example.com/en/categories/valves" },
          { "@type": "ListItem", position: 3, name: "AP-400", item: "https://p0-valve.example.com/en/products/ap-400" },
        ],
      },
    ],
  };
  const site: ShellSiteData = {
    tenantId: "p0-valve-demo",
    industry: "industrial",
    domain: "https://p0-valve.example.com",
    locales: ["en", "zh"],
    defaultLocale: "en",
    brandName: { en: "Apex Valve", zh: "顶点阀门" },
    contact: {
      email: "sales@p0-valve.example.com",
      phone: "+86-512-88889999",
      addresses: [
        {
          label: "Factory",
          countryCode: "CN",
          fullAddress: {
            en: "No. 18 Industrial Road, Suzhou",
            zh: "中国苏州市工业路 18 号",
          },
        },
      ],
    },
    designTokens: {
      primaryColor: "#0F172A",
      accentColor: "#1D4ED8",
      surfaceColor: "#FFFFFF",
      textColor: "#0F172A",
      headerLayout: "utility-industrial",
      headerUtilityBar: true,
      footerLayout: "cta-banded",
      heroCarousel: true,
    },
    chromeOverrides: {
      utilityBanner: {
        enabled: true,
        announcement: { en: "24h Engineering RFQ Response", zh: "24 小时工程报价响应" },
        tone: "primary",
      },
      footerCta: {
        enabled: true,
        eyebrow: { en: "Direct Factory Desk" },
        heading: { en: "Need Custom Valve Specifications?" },
        subheading: { en: "Upload drawings for a verified technical quotation." },
        primaryCtaLabel: { en: "Start RFQ" },
        primaryCtaHref: "/en/contact",
        tone: "dark",
      },
    },
    navigation: {
      en: [
        { label: "Home", href: "/en" },
        { label: "Products", href: "/en/categories/valves" },
        { label: "Contact", href: "/en/contact" },
      ],
      zh: [
        { label: "首页", href: "/zh" },
        { label: "产品", href: "/zh/categories/valves" },
        { label: "联系", href: "/zh/contact" },
      ],
    },
    pages: [page],
  };
  return { site, page };
}

/** 构造含双语、双产品与双实拍图的企业档案，用于独立导出、live 预览与设计台大纲测试。 */
function buildTwoProductDossier(slug: string): EnterpriseDossier {
  const heroPhoto = {
    path: "/media/hero-main.png",
    width: 1280,
    height: 720,
    isHero: true,
    alt: { en: "Apex valve assembly hero", zh: "顶点阀门总成主图" },
    verifiedSource: "catalog.pdf#p1",
  };
  const factoryPhoto = {
    path: "/media/factory-line.png",
    width: 1280,
    height: 720,
    isHero: false,
    alt: { en: "Automated CNC valve workshop", zh: "自动化数控阀门车间" },
    verifiedSource: "catalog.pdf#p2",
  };

  return EnterpriseDossierSchema.parse({
    tenantId: slug,
    brandName: { en: "Apex Valve", zh: "顶点阀门" },
    legalName: "Apex Industrial Valve Co., Ltd.",
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: "https://apex-valve.example.com",
    industry: "industrial",
    heroMedia: heroPhoto,
    factoryMedia: [factoryPhoto],
    contact: {
      email: "sales@apex-valve.example.com",
      phone: "+86-512-88889999",
      addresses: [
        {
          label: "HQ",
          countryCode: "CN",
          fullAddress: {
            en: "No. 18 Industrial Road, Suzhou",
            zh: "中国苏州市工业路 18 号",
          },
        },
      ],
    },
    valueProposition: {
      headline: {
        en: "Precision Stainless Valves for Process Pipelines",
        zh: "面向流程管线的精密不锈钢阀门",
      },
      subheadline: {
        en: "Hydrostatic tested assemblies with full material traceability.",
        zh: "全量水压测试与完整材质溯源。",
      },
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "CE"],
      factoryMetrics: [
        {
          key: "annual_output",
          label: { en: "Annual Output", zh: "年产能" },
          value: "120000",
          unit: "units",
          verifiedSource: "catalog.pdf#p2",
        },
      ],
      clientRegions: ["Europe", "North America"],
    },
    processSteps: [
      {
        title: { en: "Spec Review", zh: "规格评审" },
        description: { en: "Confirm pressure class and end connections.", zh: "确认压力等级与连接方式。" },
        verifiedSource: "catalog.pdf#p3",
      },
      {
        title: { en: "CNC Machining", zh: "数控加工" },
        description: { en: "Machining and dimensional inspection.", zh: "精密加工与尺寸检验。" },
        verifiedSource: "catalog.pdf#p3",
      },
      {
        title: { en: "Pressure Testing", zh: "压力测试" },
        description: { en: "Hydrostatic shell and seat test.", zh: "壳体与阀座水压测试。" },
        verifiedSource: "catalog.pdf#p3",
      },
    ],
    categories: [
      {
        slug: "ball-valves",
        names: { en: "Ball Valves", zh: "球阀系列" },
        descriptions: {
          en: "Full-bore floating and trunnion industrial ball valves.",
          zh: "全通径浮动与固定式工业球阀。",
        },
      },
    ],
    products: [
      {
        slug: "ap-400",
        sku: "AP-400",
        names: { en: "AP-400 Floating Ball Valve", zh: "AP-400 浮动球阀" },
        categorySlug: "ball-valves",
        summaries: {
          en: "DN50 stainless steel floating ball valve rated to PN40.",
          zh: "DN50 不锈钢浮动球阀，额定压力 PN40。",
        },
        attributes: [],
        applications: ["Chemical Processing"],
        mediaAssets: [heroPhoto],
        verifiedSource: "catalog.pdf#p4",
        specs: [
          {
            key: "nominal_size",
            label: { en: "Nominal Size", zh: "公称通径" },
            value: "50",
            unit: "mm",
            verifiedSource: "catalog.pdf#p4",
          },
          {
            key: "pressure",
            label: { en: "Pressure Rating", zh: "公称压力" },
            value: "40",
            unit: "bar",
            verifiedSource: "catalog.pdf#p4",
          },
        ],
        faqs: [
          {
            question: { en: "What is the rated pressure of AP-400?", zh: "AP-400 额定压力是多少？" },
            answer: { en: "AP-400 is rated to 40 bar across its DN50 bore.", zh: "AP-400 在 DN50 通径下额定压力为 40 bar。" },
            verifiedSource: "catalog.pdf#p4",
          },
        ],
      },
      {
        slug: "ap-500",
        sku: "AP-500",
        names: { en: "AP-500 Trunnion Ball Valve", zh: "AP-500 固定球阀" },
        categorySlug: "ball-valves",
        summaries: {
          en: "DN100 trunnion mounted ball valve rated to PN63.",
          zh: "DN100 固定式球阀，额定压力 PN63。",
        },
        attributes: [],
        applications: ["Oil & Gas"],
        mediaAssets: [factoryPhoto],
        verifiedSource: "catalog.pdf#p5",
        specs: [
          {
            key: "nominal_size",
            label: { en: "Nominal Size", zh: "公称通径" },
            value: "100",
            unit: "mm",
            verifiedSource: "catalog.pdf#p5",
          },
          {
            key: "pressure",
            label: { en: "Pressure Rating", zh: "公称压力" },
            value: "63",
            unit: "bar",
            verifiedSource: "catalog.pdf#p5",
          },
        ],
        faqs: [
          {
            question: { en: "What is the rated pressure of AP-500?", zh: "AP-500 额定压力是多少？" },
            answer: { en: "AP-500 is rated to 63 bar for DN100 pipelines.", zh: "AP-500 适用于 DN100 管线，额定压力 63 bar。" },
            verifiedSource: "catalog.pdf#p5",
          },
        ],
      },
    ],
  });
}

/** 构造带 Authorization Bearer 头的模拟请求，用于签发与撤销预览凭证。 */
function makeAuthRequest(url: string, token?: string): NextRequest {
  return new Request(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }) as unknown as NextRequest;
}

describe("P0：三层选区标记协议、零污染 SSR、独立导出同源、live 预览鉴权与设计台大纲", () => {
  describe("sfTarget 与 sfInteractiveControl 纯函数零污染契约", () => {
    it("非预览态恒定返回冻结空对象 EMPTY_TARGET_ATTRS", () => {
      expect(Object.isFrozen(EMPTY_TARGET_ATTRS)).toBe(true);
      expect(EMPTY_TARGET_ATTRS).toEqual({});

      const blockOff = sfTarget(false, {
        kind: "block",
        targetId: "home-en-hero",
        targetType: "HeroMetricsBlock",
        label: "Hero",
        variant: "split",
      });
      const chromeOff = sfTarget(false, {
        kind: "chrome",
        targetId: "chrome:footer-cta",
        targetType: "footer-cta",
        label: "Footer CTA",
      });
      const subitemOff = sfTarget(false, {
        kind: "subitem",
        targetId: "home-en-hero/slides/home-en-slide-hero",
        targetType: "hero-slide",
        label: "Slide 1",
        slideId: "home-en-slide-hero",
        slideKey: "slide-hero",
      });

      expect(blockOff).toBe(EMPTY_TARGET_ATTRS);
      expect(chromeOff).toBe(EMPTY_TARGET_ATTRS);
      expect(subitemOff).toBe(EMPTY_TARGET_ATTRS);
      expect(sfInteractiveControl(false)).toBe(EMPTY_TARGET_ATTRS);
    });

    it("预览态按三层粒度准确输出 data-sf-* 属性与交互控件透传属性", () => {
      const blockAttrs = sfTarget(true, {
        kind: "block",
        targetId: "home-en-split/slots.left/home-en-factory",
        blockId: "home-en-factory",
        canonicalKey: "home-split/slots.left/home-factory",
        targetType: "FactoryProofGalleryBlock",
        label: "Factory Proof",
        parentTargetId: "home-en-split",
        slotName: "left",
        variant: "split-showcase",
      });
      expect(blockAttrs).toMatchObject({
        "data-sf-target": "home-en-split/slots.left/home-en-factory",
        "data-sf-canonical-key": "home-split/slots.left/home-factory",
        "data-sf-target-kind": "block",
        "data-sf-target-type": "FactoryProofGalleryBlock",
        "data-sf-target-label": "Factory Proof",
        "data-sf-target-parent": "home-en-split",
        "data-sf-slot": "left",
        "data-sf-block-id": "home-en-factory",
        "data-sf-block-type": "FactoryProofGalleryBlock",
        "data-sf-variant": "split-showcase",
      });

      expect(sfInteractiveControl(true)).toEqual({
        "data-sf-interactive-control": "true",
      });
    });
  });

  describe("React SSR 零污染硬断言与三层预览标记输出", () => {
    it("公开态（studioInspectable=false）SSR HTML 零选区/后台属性污染且正常渲染 chromeOverrides 与 localStyle", () => {
      const blocks = buildSampleBlocks();
      const { site, page } = buildSampleShellData(blocks);
      const editorialSections = {
        "home-en-editorial-story": createElement(
          "section",
          { className: "sf-editorial-custom" },
          "Editorial Story Body"
        ),
      };

      const publicHtml = renderToStaticMarkup(
        createElement(
          StorefrontShell,
          {
            site,
            page,
            locale: "en",
            slug: ["products", "ap-400"],
            studioInspectable: false,
          },
          createElement(BlockRenderer, {
            blocks,
            locale: "en",
            pageType: "home",
            heroCarousel: true,
            inspectable: false,
            sections: editorialSections,
          })
        )
      );

      expect(publicHtml).not.toMatch(PUBLIC_POLLUTION_RE);
      // 语义内容、chromeOverrides、localStyle 与 Editorial 区块在公开态仍完整生效
      expect(publicHtml).toContain("24h Engineering RFQ Response");
      expect(publicHtml).toContain("Need Custom Valve Specifications?");
      expect(publicHtml).toContain("sf-block--pad-spacious");
      expect(publicHtml).toContain("--sf-hero-overlay-opacity:0.65");
      expect(publicHtml).toContain("Editorial Story Body");
    });

    it("预览态（studioInspectable=true）完整输出 chrome / 递归 block / subitem 三层标记与轮播控件透传", () => {
      const blocks = buildSampleBlocks();
      const { site, page } = buildSampleShellData(blocks);
      const editorialSections = {
        "home-en-editorial-story": createElement(
          "section",
          { className: "sf-editorial-custom" },
          "Editorial Story Body"
        ),
      };

      const studioHtml = renderToStaticMarkup(
        createElement(
          StorefrontShell,
          {
            site,
            page,
            locale: "en",
            slug: ["products", "ap-400"],
            studioInspectable: true,
          },
          createElement(BlockRenderer, {
            blocks,
            locale: "en",
            pageType: "home",
            heroCarousel: true,
            inspectable: true,
            sections: editorialSections,
          })
        )
      );

      // Tier 1: Chrome
      expect(studioHtml).toContain('data-sf-target="chrome:utility-banner"');
      expect(studioHtml).toContain('data-sf-target="chrome:header"');
      expect(studioHtml).toContain('data-sf-target="chrome:breadcrumb"');
      expect(studioHtml).toContain('data-sf-target="chrome:footer-cta"');
      expect(studioHtml).toContain('data-sf-target="chrome:footer"');
      expect(studioHtml).toContain('data-sf-target-parent="chrome:header"');
      expect(studioHtml).toContain('data-sf-target-parent="chrome:footer"');

      // Tier 2: Blocks (含递归 SplitLayout 槽位子区块与 Editorial 区块包装)
      expect(studioHtml).toContain('data-sf-target="home-en-hero"');
      expect(studioHtml).toContain('data-sf-target="home-en-split"');
      expect(studioHtml).toContain('data-sf-target="home-en-split/slots.left/home-en-factory"');
      expect(studioHtml).toContain('data-sf-target="home-en-split/slots.right/home-en-process"');
      expect(studioHtml).toContain('data-sf-target-parent="home-en-split"');
      expect(studioHtml).toContain('data-sf-slot="left"');
      expect(studioHtml).toContain('data-sf-slot="right"');
      expect(studioHtml).toContain('data-sf-target="home-en-editorial-story"');

      // Tier 3: Subitems (Hero slides + Bento cells) & 轮播交互控件打孔透传
      expect(studioHtml).toContain('data-sf-target-kind="subitem"');
      expect(studioHtml).toContain('data-sf-slide-id="home-en-slide-hero"');
      expect(studioHtml).toContain('data-sf-slide-key="slide-hero"');
      expect(studioHtml).toContain('data-sf-slide-id="home-en-slide-factory"');
      expect(studioHtml).toContain('data-sf-slide-key="slide-factory"');
      expect(studioHtml).toContain('data-sf-target="home-en-bento/items/cell-iso"');
      expect(studioHtml).toContain('data-sf-target="home-en-bento/items/cell-leadtime"');
      expect(studioHtml).toContain('data-sf-interactive-control="true"');
    });
  });

  describe("独立导出站模板同步：buildStandaloneSiteFiles 输出 src/components/studio-target.ts", () => {
    it("独立导出文件清单包含零依赖的 src/components/studio-target.ts", async () => {
      const dossier = buildTwoProductDossier("p0-eject-demo");
      const blueprint = await new IngestorEngine().buildTemplateBlueprint({
        baseTemplateId: "b2b-industrial-payload-v2",
      });
      const compiled = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
      const files = buildStandaloneSiteFiles({
        site: compiled,
        dossier,
        robotsTxt: "User-agent: *\nAllow: /\n",
        sitemapXml: '<?xml version="1.0" encoding="UTF-8"?><urlset></urlset>',
      });

      const studioTargetFile = files.find(
        (f) => f.relativePath === "src/components/studio-target.ts"
      );
      expect(studioTargetFile).toBeDefined();
      expect(studioTargetFile?.policy).toBe("template");
      expect(studioTargetFile?.content).toContain("export const EMPTY_TARGET_ATTRS");
      expect(studioTargetFile?.content).toContain("export function sfTarget(");
      expect(studioTargetFile?.content).toContain("export function sfInteractiveControl(");
      expect(studioTargetFile?.content).not.toMatch(/@siteforge\/|antd/);
    });
  });

  describe("live 预览鉴权边界（previewPaths）与 readDesignStudioState 大纲状态", () => {
    const slug = "p0-live-demo";
    let root: string;
    let adminPassword: string;

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), "sf-modsel-p0-"));
      mkdirSync(join(root, "workspaces"), { recursive: true });
      adminPassword = `Admin-${randomUUID()}`;
      vi.stubEnv("SITEFORGE_ROOT", root);
      vi.stubEnv("SITEFORGE_AUTH_SECRET", "modsel-p0-test-secret-2026");
      vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", adminPassword);
      vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", `Tenant-${randomUUID()}`);
      vi.stubEnv("AGENT_PROVIDER", "");
      vi.stubEnv("MASTRA_API_URL", "");
      vi.spyOn(process, "cwd").mockReturnValue(root);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    });

    /** 在隔离临时根目录写入未发布双语双产品工作区（含嵌套 SplitLayoutBlock 与双实拍图）。 */
    async function seedWorkspace(): Promise<{
      dossier: EnterpriseDossier;
      blueprint: TemplateBlueprint;
    }> {
      const paths = resolveTenantWorkspacePaths(root, slug);
      mkdirSync(paths.rawMediaDir, { recursive: true });
      mkdirSync(paths.artifactsDir, { recursive: true });
      writeFileSync(join(paths.rawMediaDir, "hero-main.png"), makePngBuffer(1280, 720));
      writeFileSync(join(paths.rawMediaDir, "factory-line.png"), makePngBuffer(1280, 720));

      const dossier = buildTwoProductDossier(slug);
      const blueprint = await new IngestorEngine().buildTemplateBlueprint({
        baseTemplateId: "b2b-industrial-payload-v2",
      });
      blueprint.designTokens = {
        ...blueprint.designTokens,
        primaryColor: "#0F172A",
        accentColor: "#1D4ED8",
        surfaceColor: "#FFFFFF",
        textColor: "#0F172A",
        heroCarousel: true,
      };
      blueprint.customBlocks = [
        {
          id: "ops-split",
          pageType: "home",
          blockType: "SplitLayoutBlock",
          insertAfter: "HeroMetricsBlock",
          slotBlocks: {
            left: ["FactoryProofGalleryBlock"],
            right: ["ProcessTimelineBlock"],
          },
          config: { ratio: "60-40", heading: "Factory & Delivery" },
        },
      ];

      writeJson(paths.dossierFile, dossier);
      writeWorkspaceBlueprint(paths, blueprint);
      // 显式写入未发布发布指针（active: null），模拟新建尚未发布站点
      writeJson(join(paths.artifactsDir, "deployment.json"), {
        active: null,
        previous: null,
        events: [
          {
            at: new Date().toISOString(),
            actor: "system",
            action: "snapshot",
            id: null,
          },
        ],
      });
      return { dossier, blueprint };
    }

    it("previewPaths(slug, 'live', token) 严格执行未发布拒绝、非法 slug 拒绝、禁止 CLI verifierValid 及撤销失效", async () => {
      const { dossier, blueprint } = await seedWorkspace();
      const login = authenticateAccount("admin", adminPassword);
      const authReq = makeAuthRequest(`http://127.0.0.1:3111/api/admin/sites/${slug}`, login.access_token);
      const liveCookie = signPreview(authReq, slug, LIVE_PREVIEW_RUN_ID);

      // 1. 未发布站点（active: null）：live 预览必须拒绝
      expect(hasLiveRelease(root, slug)).toBe(false);
      expect(previewPaths(slug, LIVE_PREVIEW_RUN_ID, liveCookie)).toBeNull();

      // 2. 生成一次隔离候选并正式晋升发布到 releases/
      const { run } = await runSiteBuild({
        workspaceRoot: root,
        slug,
        mode: "rebuild",
        source: "admin",
        dossier,
        collectReference: async () => ({ blueprint, summary: "P0 测试蓝图" }),
        control: { actor: "admin" },
      });
      const paths = resolveTenantWorkspacePaths(root, slug);
      const candidateFiles = buildFiles(root, slug, run.run_id);
      promoteVersion(paths, candidateFiles.candidate.siteDir, run.run_id, "admin");

      const expectedLiveDir = liveDirectory(root, slug);
      expect(expectedLiveDir).toBeTruthy();
      expect(hasLiveRelease(root, slug)).toBe(true);

      // 3. 合法签名 HMAC Cookie 成功解析正式版不可变目录
      const resolved = previewPaths(slug, LIVE_PREVIEW_RUN_ID, liveCookie);
      expect(resolved).not.toBeNull();
      expect(resolved?.siteDir).toBe(expectedLiveDir);
      expect(existsSync(resolved!.siteCompiledJsonFile)).toBe(true);

      // 4. 非法 slug（路径穿越 / 大写字母）一律拒绝
      expect(previewPaths("../etc", LIVE_PREVIEW_RUN_ID, liveCookie)).toBeNull();
      expect(previewPaths("P0-LIVE-DEMO", LIVE_PREVIEW_RUN_ID, liveCookie)).toBeNull();
      expect(previewPaths("bad/slug", LIVE_PREVIEW_RUN_ID, liveCookie)).toBeNull();

      // 5. CLI verifierValid 临时 64-hex 令牌：在候选 UUID 上有效，但对 "live" 严格拒绝
      const cliToken = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
      const cliHash = createHash("sha256").update(cliToken).digest("hex");
      const verifierDir = join(candidateFiles.dir, "verifiers");
      mkdirSync(verifierDir, { recursive: true });
      writeJson(join(verifierDir, `${cliHash}.json`), {
        hash: cliHash,
        expires: Date.now() + 60_000,
      });
      // 同时在 live 路径尝试伪造 verifiers 目录，确保 live 分支完全不查 verifierValid
      const fakeLiveVerifierDir = join(paths.artifactsDir, "builds", "live", "verifiers");
      mkdirSync(fakeLiveVerifierDir, { recursive: true });
      writeJson(join(fakeLiveVerifierDir, `${cliHash}.json`), {
        hash: cliHash,
        expires: Date.now() + 60_000,
      });
      expect(previewPaths(slug, run.run_id, cliToken)).not.toBeNull();
      expect(previewPaths(slug, LIVE_PREVIEW_RUN_ID, cliToken)).toBeNull();

      // 6. 伪造 / 篡改 Cookie 拒绝
      expect(previewPaths(slug, LIVE_PREVIEW_RUN_ID, `${liveCookie}tampered`)).toBeNull();
      expect(previewPaths(slug, LIVE_PREVIEW_RUN_ID, "")).toBeNull();

      // 7. 会话注销后既有 live Cookie 立即失效
      revokeSessionFromRequest(authReq);
      expect(previewPaths(slug, LIVE_PREVIEW_RUN_ID, liveCookie)).toBeNull();
    });

    it("readDesignStudioState 准确计算三态 preview_ref、递归 slots、Hero 轮播 subitems 及 ?route= 非代表产品页", async () => {
      const { dossier, blueprint } = await seedWorkspace();
      const login = authenticateAccount("admin", adminPassword);

      // 状态 1：未发布且无候选 -> preview_ref 为 null
      const unpublishedState = await readDesignStudioState(slug, login.profile);
      expect(unpublishedState.preview_ref).toBeNull();
      expect(unpublishedState.preview_base_url).toBeNull();

      // 验证递归槽位区块（parent_block_id / slot_name / depth）与 Hero 轮播单帧 subitems
      const enHome = unpublishedState.pages.find((p) => p.route === "/en");
      expect(enHome).toBeDefined();
      const splitBlock = enHome?.blocks.find((b) => b.block_type === "SplitLayoutBlock");
      expect(splitBlock).toBeDefined();
      expect(splitBlock?.depth).toBe(0);

      const leftChildren = enHome?.blocks.filter(
        (b) => b.parent_block_id === splitBlock?.block_id && b.slot_name === "left"
      );
      const rightChildren = enHome?.blocks.filter(
        (b) => b.parent_block_id === splitBlock?.block_id && b.slot_name === "right"
      );
      expect(leftChildren?.length).toBe(1);
      expect(leftChildren?.[0]?.depth).toBe(1);
      expect(leftChildren?.[0]?.block_type).toBe("FactoryProofGalleryBlock");
      expect(rightChildren?.length).toBe(1);
      expect(rightChildren?.[0]?.depth).toBe(1);
      expect(rightChildren?.[0]?.block_type).toBe("ProcessTimelineBlock");

      const heroBlock = enHome?.blocks.find((b) => b.block_type === "HeroMetricsBlock");
      expect(heroBlock?.subitems?.length).toBeGreaterThanOrEqual(2);
      expect(heroBlock?.subitems?.[0]).toMatchObject({
        subitem_type: "hero-slide",
        slide_key: "slide-hero",
      });

      // 默认仅加载代表产品页（ap-400），不包含第二个产品页（ap-500）
      expect(unpublishedState.pages.some((p) => p.route === "/en/products/ap-400")).toBe(true);
      expect(unpublishedState.pages.some((p) => p.route === "/en/products/ap-500")).toBe(false);

      // 显式传入 ?route=/en/products/ap-500 动态加载非代表产品详情页大纲
      const routedState = await readDesignStudioState(slug, login.profile, {
        route: "/en/products/ap-500",
      });
      expect(routedState.active_route).toBe("/en/products/ap-500");
      const ap500Page = routedState.pages.find((p) => p.route === "/en/products/ap-500");
      expect(ap500Page).toBeDefined();
      expect(ap500Page?.blocks.some((b) => b.block_id === "prod-ap-500-en-hero")).toBe(true);

      // 状态 2：存在有效隔离候选 -> preview_ref 为候选 UUID
      const { run } = await runSiteBuild({
        workspaceRoot: root,
        slug,
        mode: "rebuild",
        source: "admin",
        dossier,
        collectReference: async () => ({ blueprint, summary: "P0 候选测试" }),
        control: { actor: "admin" },
      });
      const candidateState = await readDesignStudioState(slug, login.profile);
      expect(candidateState.preview_ref).toBe(run.run_id);
      expect(candidateState.preview_base_url).toBe(`/preview/${slug}/${run.run_id}`);

      // 状态 3：发布正式版且清除当前活动候选 -> preview_ref 自动切换为 "live"
      const paths = resolveTenantWorkspacePaths(root, slug);
      promoteVersion(paths, buildFiles(root, slug, run.run_id).candidate.siteDir, run.run_id, "admin");
      rmSync(join(paths.artifactsDir, "build-run.json"), { force: true });

      const liveState = await readDesignStudioState(slug, login.profile);
      expect(liveState.candidate_run_id).toBeNull();
      expect(liveState.preview_ref).toBe(LIVE_PREVIEW_RUN_ID);
      expect(liveState.preview_base_url).toBe(`/preview/${slug}/live`);

      // 通过路由层 GET ?route=/en/products/ap-500 顺带核验 Cookie 签发到 /preview/<slug>/live
      const routeRes = await getDesignStudio(
        makeAuthRequest(
          `http://127.0.0.1:3111/api/admin/sites/${slug}/design-studio?route=/en/products/ap-500`,
          login.access_token
        ),
        { params: Promise.resolve({ slug }) }
      );
      expect(routeRes.status).toBe(200);
      expect(routeRes.headers.get("set-cookie") ?? "").toContain(`Path=/preview/${slug}/live`);
      const routePayload = (await routeRes.json()).data as {
        active_route?: string;
        preview_ref: string | null;
        pages: Array<{ route: string }>;
      };
      expect(routePayload.preview_ref).toBe("live");
      expect(routePayload.active_route).toBe("/en/products/ap-500");
      expect(routePayload.pages.some((p) => p.route === "/en/products/ap-500")).toBe(true);
    });
  });
});
