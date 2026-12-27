import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({
    configured: true,
    provider: "codex-cli",
    engine: "codex-cli",
  })),
  runAgentTask: vi.fn(),
  agentSupportsImages: vi.fn(() => false),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import {
  BlockContentOverrideSchema,
  ChromeOverridesSchema,
  EnterpriseDossierSchema,
  SiteStructureSchema,
  composeBlueprint,
  deriveCanonicalBlockKey,
  splitBlueprint,
  type EnterpriseDossier,
  type StudioTargetDescriptor,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
  writeWorkspaceBlueprint,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { BlockRenderer } from "@siteforge/storefront-ui";
import {
  AdminHttpError,
  authenticateAccount,
  createTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { writeJson } from "../apps/platform/src/lib/build-files";
import { saveDesignStudioDraft } from "../apps/platform/src/lib/design-studio";
import {
  listVerifiedSiteMedia,
  verifyWebpBuffer,
} from "../apps/platform/src/lib/site-media-pool";
import {
  assertOnlyTargetMutated,
  optimizeSite,
} from "../apps/platform/src/lib/site-optimizer";
import { GET as getSiteMedia } from "../apps/platform/src/app/api/admin/sites/[slug]/media/route";

const platformRequire = createRequire(join(process.cwd(), "apps/platform/package.json"));
const { createElement } = platformRequire("react") as typeof import("react");
const { renderToStaticMarkup } = platformRequire("react-dom/server") as typeof import("react-dom/server");

/** 构造真实 PNG IHDR 二进制缓冲用于像素头解析与错误格式测试。 */
function makePngBuffer(width: number, height: number): Buffer {
  const buf = Buffer.alloc(64);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

/** 构造真实 JPEG SOF0 帧头二进制缓冲用于像素尺寸解析。 */
function makeJpegBuffer(width: number, height: number): Buffer {
  const buf = Buffer.alloc(20);
  buf[0] = 0xff;
  buf[1] = 0xd8; // SOI
  buf[2] = 0xff;
  buf[3] = 0xc0; // SOF0
  buf.writeUInt16BE(11, 4); // segment length
  buf[6] = 8; // precision
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  buf[18] = 0xff;
  buf[19] = 0xd9; // EOI
  return buf;
}

/** 构造真实 RIFF/WEBP VP8X 二进制缓冲，支持自定义总字节大小与像素宽高。 */
function makeWebpBuffer(width: number, height: number, totalBytes = 32): Buffer {
  const size = Math.max(30, totalBytes);
  const buf = Buffer.alloc(size);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(size - 8, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  buf.writeUIntLE(width - 1, 24, 3);
  buf.writeUIntLE(height - 1, 27, 3);
  return buf;
}

/** 构造带双产品（ap400 / ap500）、双语（en / zh）及多张核验媒体的企业档案。 */
function buildCompilerDossier(slug: string): EnterpriseDossier {
  const heroImg = {
    path: "/media/hero-main.webp",
    width: 1280,
    height: 720,
    isHero: true,
    alt: { en: "Hero Banner", zh: "首屏主图" },
    verifiedSource: "brochure.pdf#p1",
  };
  const factoryImg = {
    path: "/media/factory-floor.jpg",
    width: 1200,
    height: 800,
    isHero: false,
    alt: { en: "CNC Workshop", zh: "数控车间" },
    verifiedSource: "brochure.pdf#p2",
  };
  const ap400Img = {
    path: "/media/ap400.png",
    width: 1000,
    height: 750,
    isHero: false,
    alt: { en: "AP400 Servo Press", zh: "AP400 伺服压机" },
    verifiedSource: "brochure.pdf#p3",
  };
  const ap500Img = {
    path: "/media/ap500.png",
    width: 1000,
    height: 750,
    isHero: false,
    alt: { en: "AP500 Servo Press", zh: "AP500 伺服压机" },
    verifiedSource: "brochure.pdf#p4",
  };

  return EnterpriseDossierSchema.parse({
    tenantId: slug,
    brandName: { en: "Precision Drive", zh: "精密驱动" },
    legalName: "Precision Drive Automation Co., Ltd.",
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: "https://precision-drive.example.com",
    industry: "industrial",
    heroMedia: heroImg,
    factoryMedia: [factoryImg],
    contact: {
      email: "rfq@precision-drive.example.com",
      phone: "+86-755-66667777",
      addresses: [
        {
          label: "HQ",
          countryCode: "CN",
          fullAddress: { en: "No. 10 Tech Ave, Shenzhen", zh: "中国深圳市科技大道 10 号" },
        },
      ],
    },
    valueProposition: {
      headline: { en: "Closed-Loop Servo Press Systems", zh: "闭环伺服压装系统" },
      subheadline: { en: "Sub-micron repeatability for EV assembly lines.", zh: "面向新能源装配线的微米级重复定位精度。" },
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "CE"],
      factoryMetrics: [
        {
          key: "repeatability",
          label: { en: "Repeatability", zh: "重复定位精度" },
          value: "0.005",
          unit: "mm",
          verifiedSource: "brochure.pdf#p2",
        },
      ],
      clientRegions: ["Germany", "Japan"],
    },
    processSteps: [
      {
        title: { en: "Application Audit", zh: "工况评估" },
        description: { en: "Review press force curve and fixture geometry.", zh: "评审压装力曲线与治具结构。" },
        verifiedSource: "brochure.pdf#p5",
      },
      {
        title: { en: "Sample Trial", zh: "试压验证" },
        description: { en: "Validate Cpk on customer parts.", zh: "基于客户样件验证过程能力指数。" },
        verifiedSource: "brochure.pdf#p5",
      },
      {
        title: { en: "Line Commissioning", zh: "产线交付" },
        description: { en: "On-site calibration and operator training.", zh: "现场标定与操作培训。" },
        verifiedSource: "brochure.pdf#p5",
      },
    ],
    categories: [
      {
        slug: "servo-presses",
        names: { en: "Servo Presses", zh: "伺服压机" },
        descriptions: { en: "Programmable electric press units.", zh: "可编程电动压装单元。" },
      },
    ],
    products: [
      {
        slug: "ap400",
        sku: "AP400",
        names: { en: "AP400 Bench Servo Press", zh: "AP400 台式伺服压机" },
        categorySlug: "servo-presses",
        summaries: { en: "40 kN electric servo press for precision bearing insertion.", zh: "40 kN 电动伺服压机，适用于精密轴承压装。" },
        attributes: [],
        applications: ["Bearing Press-Fit"],
        mediaAssets: [ap400Img],
        verifiedSource: "brochure.pdf#p3",
        specs: [
          { key: "force", label: { en: "Max Force", zh: "最大压力" }, value: "40", unit: "kN", verifiedSource: "brochure.pdf#p3" },
          { key: "stroke", label: { en: "Stroke", zh: "行程" }, value: "200", unit: "mm", verifiedSource: "brochure.pdf#p3" },
        ],
        faqs: [
          {
            question: { en: "What is the max force of AP400?", zh: "AP400 最大压力是多少？" },
            answer: { en: "AP400 delivers up to 40 kN with 200 mm stroke.", zh: "AP400 最大输出压力 40 kN，行程 200 mm。" },
            verifiedSource: "brochure.pdf#p3",
          },
        ],
      },
      {
        slug: "ap500",
        sku: "AP500",
        names: { en: "AP500 Heavy Servo Press", zh: "AP500 重载伺服压机" },
        categorySlug: "servo-presses",
        summaries: { en: "100 kN servo press engineered for stator housing assembly.", zh: "100 kN 伺服压机，适用于电机定子外壳装配。" },
        attributes: [],
        applications: ["EV Stator Assembly"],
        mediaAssets: [ap500Img],
        verifiedSource: "brochure.pdf#p4",
        specs: [
          { key: "force", label: { en: "Max Force", zh: "最大压力" }, value: "100", unit: "kN", verifiedSource: "brochure.pdf#p4" },
          { key: "stroke", label: { en: "Stroke", zh: "行程" }, value: "300", unit: "mm", verifiedSource: "brochure.pdf#p4" },
        ],
        faqs: [
          {
            question: { en: "What is the max force of AP500?", zh: "AP500 最大压力是多少？" },
            answer: { en: "AP500 delivers up to 100 kN with 300 mm stroke.", zh: "AP500 最大输出压力 100 kN，行程 300 mm。" },
            verifiedSource: "brochure.pdf#p4",
          },
        ],
      },
    ],
  });
}

/** 构造带安全配色与高对比度的基础模板蓝图。 */
async function buildBaseBlueprint(): Promise<TemplateBlueprint> {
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
    headerLayout: "utility-industrial",
    footerLayout: "cta-banded",
  };
  return blueprint;
}

/** 构造带可选 Bearer Token 的模拟 NextRequest。 */
function makeReq(url: string, token?: string): NextRequest {
  return new Request(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }) as unknown as NextRequest;
}

describe("P1：契约安全边界、分层拆分、编译器优先级、媒体池鉴权、服务端硬作用域锁与 AI 选区改版", () => {
  describe("契约安全性与严格校验（BlockContentOverrideSchema / ChromeOverridesSchema）", () => {
    it("接受合法 /media/*.webp|jpg|png、安全站内链接与白名单 localStyle", () => {
      const validBlock = BlockContentOverrideSchema.safeParse({
        eyebrow: { en: "Verified Manufacturing", zh: "核验制造实力" },
        headline: { en: "High-Precision Servo Presses", zh: "高精度伺服压机" },
        primaryCtaHref: "/en/contact?ref=hero#rfq",
        secondaryCtaHref: "#specs-table",
        heroImagePath: "/media/hero-01.webp",
        carouselMode: "on",
        carouselIntervalMs: 6000,
        localStyle: {
          paddingScale: "spacious",
          maxWidth: "wide",
          align: "center",
          overlayOpacity: 0.55,
        },
        slides: [
          {
            slideKey: "slide-hero",
            order: 0,
            imagePath: "/media/banner_a.jpg",
            ctaHref: "/en/products/ap400",
          },
          {
            slideKey: "slide-factory",
            order: 1,
            imagePath: "/media/workshop.png",
            ctaHref: "#inquiry",
          },
        ],
      });
      expect(validBlock.success).toBe(true);

      const validChrome = ChromeOverridesSchema.safeParse({
        utilityBanner: {
          enabled: true,
          announcement: { en: "Direct OEM Quotation", zh: "原厂直供报价" },
          showSocials: true,
          tone: "primary",
        },
        footerCta: {
          enabled: true,
          heading: { en: "Get a Project Quote" },
          primaryCtaLabel: { en: "Contact Engineering" },
          primaryCtaHref: "/en/contact",
          tone: "dark",
        },
      });
      expect(validChrome.success).toBe(true);
    });

    it("拒绝外部图床 URL、SVG、路径穿越、javascript: 链接、未知 CSS 键及越界数值", () => {
      // 外部图片与 SVG 与目录穿越
      expect(
        BlockContentOverrideSchema.safeParse({ heroImagePath: "https://evil.com/x.png" }).success
      ).toBe(false);
      expect(
        BlockContentOverrideSchema.safeParse({ heroImagePath: "/media/x.svg" }).success
      ).toBe(false);
      expect(
        BlockContentOverrideSchema.safeParse({ heroImagePath: "/media/../secret.png" }).success
      ).toBe(false);

      // 不安全 href（javascript:、外部链接、协议相对 //）
      expect(
        BlockContentOverrideSchema.safeParse({ primaryCtaHref: "javascript:alert(1)" }).success
      ).toBe(false);
      expect(
        BlockContentOverrideSchema.safeParse({ primaryCtaHref: "https://evil.com/phish" }).success
      ).toBe(false);
      expect(
        BlockContentOverrideSchema.safeParse({ primaryCtaHref: "//evil.com/path" }).success
      ).toBe(false);
      expect(
        ChromeOverridesSchema.safeParse({
          footerCta: { primaryCtaHref: "javascript:void(0)" },
        }).success
      ).toBe(false);

      // 未知 CSS 键与 strict 顶层未知键
      expect(
        BlockContentOverrideSchema.safeParse({
          localStyle: { background: "red" },
        }).success
      ).toBe(false);
      expect(
        BlockContentOverrideSchema.safeParse({
          customCss: "body { display: none; }",
        }).success
      ).toBe(false);
      expect(
        ChromeOverridesSchema.safeParse({
          injectedBanner: { enabled: true },
        }).success
      ).toBe(false);

      // 越界 carouselIntervalMs 与 overlayOpacity
      expect(
        BlockContentOverrideSchema.safeParse({ carouselIntervalMs: 3999 }).success
      ).toBe(false);
      expect(
        BlockContentOverrideSchema.safeParse({ carouselIntervalMs: 12001 }).success
      ).toBe(false);
      expect(
        BlockContentOverrideSchema.safeParse({ localStyle: { overlayOpacity: 0.24 } }).success
      ).toBe(false);
      expect(
        BlockContentOverrideSchema.safeParse({ localStyle: { overlayOpacity: 0.86 } }).success
      ).toBe(false);
    });
  });

  describe("蓝图分层（splitBlueprint）", () => {
    it("blockOverrides 与 chromeOverrides 仅路由至 design 层且不泄露到 structure 层；缺省时保持旧输出一致", async () => {
      const legacyBlueprint = await buildBaseBlueprint();
      const legacySplit = splitBlueprint(legacyBlueprint);
      expect("blockOverrides" in legacySplit.design).toBe(false);
      expect("chromeOverrides" in legacySplit.design).toBe(false);
      expect("blockOverrides" in legacySplit.structure).toBe(false);
      expect("chromeOverrides" in legacySplit.structure).toBe(false);

      const withOverrides: TemplateBlueprint = {
        ...legacyBlueprint,
        blockOverrides: {
          "home-hero": {
            headline: { en: "Updated Banner", zh: "更新首屏标题" },
            localStyle: { paddingScale: "compact" },
          },
        },
        chromeOverrides: {
          footerCta: {
            enabled: true,
            tone: "dark",
            heading: { en: "Talk to Engineers" },
          },
        },
      };

      const split = splitBlueprint(withOverrides);
      expect(split.design.blockOverrides).toEqual(withOverrides.blockOverrides);
      expect(split.design.chromeOverrides).toEqual(withOverrides.chromeOverrides);
      expect("blockOverrides" in split.structure).toBe(false);
      expect("chromeOverrides" in split.structure).toBe(false);
      expect(JSON.stringify(split.structure)).toBe(JSON.stringify(legacySplit.structure));

      // SiteStructureSchema 严格拒绝携带 blockOverrides / chromeOverrides
      expect(
        SiteStructureSchema.safeParse({
          ...split.structure,
          blockOverrides: withOverrides.blockOverrides,
        }).success
      ).toBe(false);
      expect(
        SiteStructureSchema.safeParse({
          ...split.structure,
          chromeOverrides: withOverrides.chromeOverrides,
        }).success
      ).toBe(false);

      // 往返重组无损保留
      const recomposed = composeBlueprint(split.structure, split.design);
      expect(recomposed.blockOverrides).toEqual(withOverrides.blockOverrides);
      expect(recomposed.chromeOverrides).toEqual(withOverrides.chromeOverrides);
    });
  });

  describe("deriveCanonicalBlockKey 与编译器优先级、跨语种隔离、Hero 轮播合并及 chrome/localStyle 透传", () => {
    it("deriveCanonicalBlockKey 确定性去语种且无碰撞、幂等且保护 chrome:* 键", () => {
      expect(deriveCanonicalBlockKey("home-en-hero", "en")).toBe("home-hero");
      expect(deriveCanonicalBlockKey("home-zh-CN-hero", "zh-CN")).toBe("home-hero");
      expect(deriveCanonicalBlockKey("prod-ap400-en-hero", "en")).toBe("prod-ap400-hero");
      expect(deriveCanonicalBlockKey("prod-ap400-zh-hero", "zh")).toBe("prod-ap400-hero");
      expect(deriveCanonicalBlockKey("prod-ap500-en-hero", "en")).toBe("prod-ap500-hero");
      expect(
        deriveCanonicalBlockKey("home-en-split/slots.left/home-en-factory", "en")
      ).toBe("home-split/slots.left/home-factory");
      expect(deriveCanonicalBlockKey("home-hero")).toBe("home-hero");
      expect(deriveCanonicalBlockKey("chrome:footer-cta")).toBe("chrome:footer-cta");
    });

    it("compileSiteManifest 遵循 exact > canonical > blockType > inferred，跨产品零碰撞且单语文案不跨语种泄露", async () => {
      const dossier = buildCompilerDossier("p1-compile-demo");
      const blueprint = await buildBaseBlueprint();
      blueprint.blockVariants = {
        HeroMetricsBlock: { tone: "tinted" },
        "prod-ap400-hero": { variant: "centered", tone: "dark" },
        "prod-ap400-zh-hero": { variant: "banner" },
      };
      blueprint.blockOverrides = {
        "prod-ap400-hero": {
          headline: { en: "AP400 Precision Banner EN Only" },
          heroImagePath: "/media/factory-floor.jpg",
          localStyle: { paddingScale: "spacious", overlayOpacity: 0.7 },
        },
        "home-hero": {
          carouselIntervalMs: 7500,
          carouselMode: "off",
          slides: [
            { slideKey: "slide-factory", hidden: true },
            {
              slideKey: "slide-hero",
              order: 2,
              headline: { en: "Reordered Hero Slide EN", zh: "重排首屏主帧" },
              imagePath: "/media/ap400.png",
            },
            {
              slideKey: "slide-extra-1",
              order: 0,
              headline: { en: "Extra Banner 1", zh: "新增横幅 1" },
              imagePath: "/media/factory-floor.jpg",
            },
            {
              slideKey: "slide-extra-2",
              order: 1,
              headline: { en: "Extra Banner 2", zh: "新增横幅 2" },
              imagePath: "/media/ap500.png",
            },
            {
              slideKey: "slide-extra-3",
              order: 3,
              headline: { en: "Extra Banner 3", zh: "新增横幅 3" },
              imagePath: "/media/hero-main.webp",
            },
            {
              slideKey: "slide-extra-4",
              order: 4,
              headline: { en: "Extra Banner 4", zh: "新增横幅 4" },
              imagePath: "/media/ap400.png",
            },
          ],
        },
      };
      blueprint.chromeOverrides = {
        utilityBanner: {
          enabled: true,
          announcement: { en: "ISO Certified Dispatch", zh: "ISO 认证发货" },
          tone: "surface",
        },
        footerCta: {
          enabled: true,
          heading: { en: "Request Engineering Quote" },
          tone: "dark",
        },
      };

      const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);

      // 1. chromeOverrides 透传至编译清单
      expect(site.chromeOverrides?.utilityBanner?.tone).toBe("surface");
      expect(site.chromeOverrides?.footerCta?.tone).toBe("dark");

      // 2. all-locales canonical_key (prod-ap400-hero) 仅影响 ap400 的 en/zh，绝不影响 ap500
      const ap400En = site.pages
        .find((p) => p.route === "/en/products/ap400")
        ?.blocks.find((b) => b.blockId === "prod-ap400-en-hero");
      const ap400Zh = site.pages
        .find((p) => p.route === "/zh/products/ap400")
        ?.blocks.find((b) => b.blockId === "prod-ap400-zh-hero");
      const ap500En = site.pages
        .find((p) => p.route === "/en/products/ap500")
        ?.blocks.find((b) => b.blockId === "prod-ap500-en-hero");
      const ap500Zh = site.pages
        .find((p) => p.route === "/zh/products/ap500")
        ?.blocks.find((b) => b.blockId === "prod-ap500-zh-hero");

      expect(ap400En?.presentation).toMatchObject({ variant: "centered", tone: "dark" });
      // exact blockId (prod-ap400-zh-hero) 优先于 canonicalKey (prod-ap400-hero)
      expect(ap400Zh?.presentation).toMatchObject({ variant: "banner", tone: "dark" });
      // ap500 未命中 ap400 的 canonicalKey，仅继承 blockType 级覆写（tone: tinted）
      expect(ap500En?.presentation?.tone).toBe("tinted");
      expect(ap500En?.presentation?.variant).not.toBe("centered");
      expect(ap500Zh?.presentation?.tone).toBe("tinted");

      // 3. 图片与 localStyle 同步到 ap400 的 en/zh，但仅含 en 的 headline 绝不泄露到 zh
      expect((ap400En?.props.heroImage as { src: string }).src).toBe("/media/factory-floor.jpg");
      expect((ap400Zh?.props.heroImage as { src: string }).src).toBe("/media/factory-floor.jpg");
      expect(ap400En?.localStyle).toEqual({ paddingScale: "spacious", overlayOpacity: 0.7 });
      expect(ap400Zh?.localStyle).toEqual({ paddingScale: "spacious", overlayOpacity: 0.7 });
      expect(ap400En?.props.headline).toBe("AP400 Precision Banner EN Only");
      expect(ap400Zh?.props.headline).not.toBe("AP400 Precision Banner EN Only");
      expect((ap500En?.props.heroImage as { src: string }).src).toBe("/media/ap500.png");

      // 4. Hero slides 隐藏、重排、文案/图片覆写、最多 6 帧上限与 carouselMode: "off"
      const homeEnHero = site.pages
        .find((p) => p.route === "/en")
        ?.blocks.find((b) => b.blockId === "home-en-hero");
      expect(homeEnHero?.props.carouselMode).toBe("off");
      expect(homeEnHero?.props.carouselIntervalMs).toBe(7500);
      const slides = homeEnHero?.props.slides as Array<{
        slideKey?: string;
        headline: string;
        image?: { src: string };
      }>;
      expect(Array.isArray(slides)).toBe(true);
      expect(slides.length).toBeLessThanOrEqual(6);
      expect(slides.some((s) => s.slideKey === "slide-factory")).toBe(false);
      expect(slides[0]?.slideKey).toBe("slide-extra-1");
      expect(slides[1]?.slideKey).toBe("slide-extra-2");
      const reorderedHero = slides.find((s) => s.slideKey === "slide-hero");
      expect(reorderedHero?.headline).toBe("Reordered Hero Slide EN");
      expect(reorderedHero?.image?.src).toBe("/media/ap400.png");

      // 渲染验证：carouselMode: "off" 强制单屏首屏，不输出轮播容器
      const heroHtml = renderToStaticMarkup(
        createElement(BlockRenderer, {
          blocks: [homeEnHero!],
          locale: "en",
          pageType: "home",
          heroCarousel: true,
          inspectable: false,
        })
      );
      expect(heroHtml).not.toContain("sf-hero-carousel-section");
    });
  });

  describe("媒体资产池解析（listVerifiedSiteMedia）与 WebP 魔数校验（verifyWebpBuffer）", () => {
    let root: string;
    const slug = "p1-media-demo";

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), "sf-modsel-p1-media-"));
      mkdirSync(join(root, "workspaces"), { recursive: true });
    });

    afterEach(() => {
      rmSync(root, { recursive: true, force: true });
    });

    it("解析 PNG/JPEG/WebP 真实尺寸，排除 SVG、非位图与符号链接，并保留 dossier 角色与 SKU", async () => {
      const paths = resolveTenantWorkspacePaths(root, slug);
      mkdirSync(paths.rawMediaDir, { recursive: true });

      writeFileSync(join(paths.rawMediaDir, "hero-main.webp"), makeWebpBuffer(640, 480));
      writeFileSync(join(paths.rawMediaDir, "factory-floor.jpg"), makeJpegBuffer(800, 600));
      writeFileSync(join(paths.rawMediaDir, "ap400.png"), makePngBuffer(1280, 720));
      writeFileSync(join(paths.rawMediaDir, "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg'></svg>");
      writeFileSync(join(paths.rawMediaDir, "notes.txt"), "not an image");

      // 在媒体目录内构造指向外部目录/文件的符号链接（Windows 无管理员权限时使用 junction）
      const outsideDir = join(root, "outside-secret");
      mkdirSync(outsideDir, { recursive: true });
      const outsidePng = join(outsideDir, "leak.png");
      writeFileSync(outsidePng, makePngBuffer(320, 240));
      const symlinkTarget = join(paths.rawMediaDir, "escaped.png");
      try {
        symlinkSync(outsidePng, symlinkTarget);
      } catch {
        symlinkSync(outsideDir, symlinkTarget, "junction");
      }

      const dossier = buildCompilerDossier(slug);
      writeJson(paths.dossierFile, dossier);

      const items = await listVerifiedSiteMedia(root, slug, "live");
      const returnedPaths = items.map((item) => item.path);

      expect(returnedPaths).toEqual([
        "/media/hero-main.webp",
        "/media/factory-floor.jpg",
        "/media/ap400.png",
      ]);
      expect(returnedPaths).not.toContain("/media/logo.svg");
      expect(returnedPaths).not.toContain("/media/notes.txt");
      expect(returnedPaths).not.toContain("/media/escaped.png");

      const heroItem = items.find((i) => i.path === "/media/hero-main.webp");
      expect(heroItem).toMatchObject({
        width: 640,
        height: 480,
        source_role: "hero",
        preview_url: `/preview/${slug}/live/media/hero-main.webp`,
      });
      const factoryItem = items.find((i) => i.path === "/media/factory-floor.jpg");
      expect(factoryItem).toMatchObject({
        width: 800,
        height: 600,
        source_role: "factory",
      });
      const prodItem = items.find((i) => i.path === "/media/ap400.png");
      expect(prodItem).toMatchObject({
        width: 1280,
        height: 720,
        source_role: "product",
        related_sku: "AP400",
      });
    });

    it("verifyWebpBuffer 接受 <=400KB 合法 WebP，拒绝伪装 PNG、错误 MIME、非法 Base64 及超限缓冲", () => {
      const validWebp = makeWebpBuffer(640, 480, 1024);
      const validRaw = verifyWebpBuffer(validWebp.toString("base64"));
      expect(validRaw.ok).toBe(true);
      if (validRaw.ok) expect(validRaw.buffer.equals(validWebp)).toBe(true);

      const validDataUri = verifyWebpBuffer(
        `data:image/webp;base64,${validWebp.toString("base64")}`
      );
      expect(validDataUri.ok).toBe(true);

      // PNG 字节伪装为 Base64
      const disguisedPng = verifyWebpBuffer(makePngBuffer(320, 240).toString("base64"));
      expect(disguisedPng.ok).toBe(false);

      // 错误 data URI MIME
      const wrongMime = verifyWebpBuffer(
        `data:image/png;base64,${validWebp.toString("base64")}`
      );
      expect(wrongMime.ok).toBe(false);

      // 非法 Base64 字符或未对齐长度
      expect(verifyWebpBuffer("!!!not-valid-base64!!!").ok).toBe(false);
      expect(verifyWebpBuffer("abc").ok).toBe(false);

      // 超过 400KB 上限的合法 WebP
      const oversized = makeWebpBuffer(1920, 1080, 400 * 1024 + 16);
      expect(verifyWebpBuffer(oversized.toString("base64")).ok).toBe(false);
    });
  });

  describe("服务端硬作用域锁（assertOnlyTargetMutated）", () => {
    it("放行合法选区内改动，严格拦截越权区块、全局令牌、结构、跨壳体子区、跨轮播帧及事实档案变更", async () => {
      const base = await buildBaseBlueprint();
      base.blockOverrides = {
        "home-hero": {
          slides: [
            { slideKey: "slide-hero", headline: { en: "Slide 1" } },
            { slideKey: "slide-factory", headline: { en: "Slide 2" } },
          ],
        },
      };
      base.chromeOverrides = {
        utilityBanner: { enabled: true, tone: "deep" },
        footerCta: { enabled: true, tone: "brand" },
      };

      // 1. 合法目标内区块改版 -> 通过
      const okBlock = structuredClone(base);
      okBlock.blockVariants = { "home-en-factory": { variant: "split-showcase", tone: "dark" } };
      expect(() =>
        assertOnlyTargetMutated(base, okBlock, ["home-en-factory"])
      ).not.toThrow();

      // 2. 合法单帧轮播改版 -> 通过
      const okSlide = structuredClone(base);
      okSlide.blockOverrides!["home-hero"].slides![1] = {
        slideKey: "slide-factory",
        headline: { en: "Updated Slide 2" },
      };
      expect(() =>
        assertOnlyTargetMutated(base, okSlide, ["home-hero"], {
          allowedSlideKey: "slide-factory",
        })
      ).not.toThrow();

      // 3. 合法壳体子区改版 -> 通过
      const okChrome = structuredClone(base);
      okChrome.chromeOverrides!.footerCta = { enabled: true, tone: "dark" };
      expect(() =>
        assertOnlyTargetMutated(base, okChrome, ["chrome:footer-cta"], {
          allowChrome: true,
          allowedChromeParts: new Set(["footerCta"]),
        })
      ).not.toThrow();

      // 4. 修改无关区块 blockVariants -> 抛错
      const badUnrelatedVariant = structuredClone(base);
      badUnrelatedVariant.blockVariants = { "home-en-process": { tone: "dark" } };
      expect(() =>
        assertOnlyTargetMutated(base, badUnrelatedVariant, ["home-en-factory"])
      ).toThrow(AdminHttpError);

      // 5. 修改 designTokens -> 抛错
      const badTokens = structuredClone(base);
      badTokens.designTokens.density = "compact";
      expect(() =>
        assertOnlyTargetMutated(base, badTokens, ["home-en-factory"])
      ).toThrow(AdminHttpError);

      // 6. 修改 pageLayouts -> 抛错
      const badLayouts = structuredClone(base);
      badLayouts.pageLayouts[0].sections = [...badLayouts.pageLayouts[0].sections].reverse();
      expect(() =>
        assertOnlyTargetMutated(base, badLayouts, ["home-en-factory"])
      ).toThrow(AdminHttpError);

      // 7. 修改 customBlocks -> 抛错
      const badCustom = structuredClone(base);
      badCustom.customBlocks = [
        { id: "injected", pageType: "home", blockType: "BentoGridBlock" },
      ];
      expect(() =>
        assertOnlyTargetMutated(base, badCustom, ["home-en-factory"])
      ).toThrow(AdminHttpError);

      // 8. 非壳体目标篡改 chromeOverrides -> 抛错
      const badChromeOnBlock = structuredClone(base);
      badChromeOnBlock.chromeOverrides!.footerCta = { enabled: false };
      expect(() =>
        assertOnlyTargetMutated(base, badChromeOnBlock, ["home-en-factory"])
      ).toThrow(AdminHttpError);

      // 9. chrome:footer-cta 目标跨区篡改 utilityBanner -> 抛错
      const badWrongChromePart = structuredClone(base);
      badWrongChromePart.chromeOverrides!.utilityBanner = { enabled: false };
      expect(() =>
        assertOnlyTargetMutated(base, badWrongChromePart, ["chrome:footer-cta"], {
          allowChrome: true,
          allowedChromeParts: new Set(["footerCta"]),
        })
      ).toThrow(AdminHttpError);

      // 10. 单帧轮播目标篡改错误 slideKey 或所属块非轮播字段 -> 抛错
      const badWrongSlide = structuredClone(base);
      badWrongSlide.blockOverrides!["home-hero"].slides![0] = {
        slideKey: "slide-hero",
        headline: { en: "Tampered Slide 1" },
      };
      expect(() =>
        assertOnlyTargetMutated(base, badWrongSlide, ["home-hero"], {
          allowedSlideKey: "slide-factory",
        })
      ).toThrow(AdminHttpError);

      const badHeroFieldDuringSlideEdit = structuredClone(base);
      badHeroFieldDuringSlideEdit.blockOverrides!["home-hero"].showMetrics = false;
      expect(() =>
        assertOnlyTargetMutated(base, badHeroFieldDuringSlideEdit, ["home-hero"], {
          allowedSlideKey: "slide-factory",
        })
      ).toThrow(AdminHttpError);

      // 11. 企业事实档案摘要变化 -> 抛错
      expect(() =>
        assertOnlyTargetMutated(base, base, ["home-en-factory"], {
          beforeDossierDigest: "aaa",
          afterDossierDigest: "bbb",
        })
      ).toThrow(AdminHttpError);
    });
  });

  describe("媒体路由双角色权限、saveDesignStudioDraft 媒体白名单与 scoped optimizeSite 闭环", () => {
    const slug = "p1-studio-demo";
    let root: string;
    let adminPassword: string;

    beforeEach(async () => {
      root = mkdtempSync(join(tmpdir(), "sf-modsel-p1-"));
      mkdirSync(join(root, "workspaces"), { recursive: true });
      adminPassword = `Admin-${randomUUID()}`;
      vi.stubEnv("SITEFORGE_ROOT", root);
      vi.stubEnv("SITEFORGE_AUTH_SECRET", "modsel-p1-test-secret-2026");
      vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", adminPassword);
      vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", `Tenant-${randomUUID()}`);
      vi.spyOn(process, "cwd").mockReturnValue(root);

      agentMock.getAgentStatus.mockReturnValue({
        configured: true,
        provider: "codex-cli",
        engine: "codex-cli",
      });
      agentMock.agentSupportsImages.mockReturnValue(false);
      agentMock.runAgentTask.mockReset();

      const paths = resolveTenantWorkspacePaths(root, slug);
      mkdirSync(paths.rawMediaDir, { recursive: true });
      mkdirSync(paths.artifactsDir, { recursive: true });
      writeFileSync(join(paths.rawMediaDir, "hero-main.webp"), makeWebpBuffer(1280, 720));
      writeFileSync(join(paths.rawMediaDir, "factory-floor.jpg"), makeJpegBuffer(1200, 800));
      writeFileSync(join(paths.rawMediaDir, "ap400.png"), makePngBuffer(1000, 750));
      writeFileSync(join(paths.rawMediaDir, "ap500.png"), makePngBuffer(1000, 750));

      const dossier = buildCompilerDossier(slug);
      const blueprint = await buildBaseBlueprint();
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
          config: { ratio: "50-50", heading: "Factory & Workflow" },
        },
      ];
      writeJson(paths.dossierFile, dossier);
      writeWorkspaceBlueprint(paths, blueprint);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    });

    it("GET /api/admin/sites/[slug]/media 强制双角色权限边界与 preview_ref 校验", async () => {
      const adminToken = authenticateAccount("admin", adminPassword).access_token;
      createTenantSubAccount({
        username: "assigned_ops",
        display_name: "Assigned Tenant",
        password: "TenantPass@2026",
        assigned_sites: [slug],
      });
      createTenantSubAccount({
        username: "unassigned_ops",
        display_name: "Other Tenant",
        password: "OtherPass@2026",
        assigned_sites: ["unrelated-site"],
      });
      const assignedToken = authenticateAccount("assigned_ops", "TenantPass@2026").access_token;
      const unassignedToken = authenticateAccount("unassigned_ops", "OtherPass@2026").access_token;
      const ctx = { params: Promise.resolve({ slug }) };

      // 1. 未登录 -> 401
      const unauthRes = await getSiteMedia(
        makeReq(`http://127.0.0.1:3111/api/admin/sites/${slug}/media`),
        ctx
      );
      expect(unauthRes.status).toBe(401);

      // 2. 未授权租户 -> 403
      const forbiddenRes = await getSiteMedia(
        makeReq(`http://127.0.0.1:3111/api/admin/sites/${slug}/media`, unassignedToken),
        ctx
      );
      expect(forbiddenRes.status).toBe(403);

      // 3. 已授权租户 -> 200
      const tenantRes = await getSiteMedia(
        makeReq(`http://127.0.0.1:3111/api/admin/sites/${slug}/media`, assignedToken),
        ctx
      );
      expect(tenantRes.status).toBe(200);
      expect(tenantRes.headers.get("cache-control")).toBe("private, no-store");
      const tenantBody = (await tenantRes.json()).data as {
        site_slug: string;
        total: number;
        items: Array<{ path: string }>;
      };
      expect(tenantBody.site_slug).toBe(slug);
      expect(tenantBody.total).toBe(4);

      // 4. 管理员 -> 200
      const adminRes = await getSiteMedia(
        makeReq(`http://127.0.0.1:3111/api/admin/sites/${slug}/media`, adminToken),
        ctx
      );
      expect(adminRes.status).toBe(200);

      // 5. 非法 preview_ref -> 400
      const badRefRes = await getSiteMedia(
        makeReq(`http://127.0.0.1:3111/api/admin/sites/${slug}/media?preview_ref=not-a-uuid`, adminToken),
        ctx
      );
      expect(badRefRes.status).toBe(400);
    });

    it("saveDesignStudioDraft 拒绝未核验 /media/missing.jpg（HTTP 400），核验媒体仅写入 design.json", async () => {
      const adminSession = authenticateAccount("admin", adminPassword).profile;
      const paths = resolveTenantWorkspacePaths(root, slug);
      const structureBefore = readFileSync(paths.structureFile, "utf8");

      await expect(
        saveDesignStudioDraft(
          slug,
          {
            block_overrides: {
              "home-hero": {
                heroImagePath: "/media/missing.jpg",
              },
            },
          },
          adminSession
        )
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        saveDesignStudioDraft(
          slug,
          {
            block_overrides: {
              "home-hero": {
                slides: [
                  {
                    slideKey: "slide-factory",
                    imagePath: "/media/missing.jpg",
                  },
                ],
              },
            },
          },
          adminSession
        )
      ).rejects.toMatchObject({ status: 400 });

      const saved = await saveDesignStudioDraft(
        slug,
        {
          block_overrides: {
            "home-hero": {
              heroImagePath: "/media/factory-floor.jpg",
              headline: { en: "Verified Factory Banner" },
            },
          },
          chrome_overrides: {
            footerCta: { enabled: true, tone: "dark" },
          },
          locale_scope: "all-locales",
        },
        adminSession
      );
      expect(saved.candidate_run_id).toBeTruthy();
      expect(readFileSync(paths.structureFile, "utf8")).toBe(structureBefore);
      const savedDesign = JSON.parse(readFileSync(paths.designFile, "utf8")) as {
        blockOverrides?: Record<string, { heroImagePath?: string }>;
        chromeOverrides?: { footerCta?: { tone?: string } };
      };
      expect(savedDesign.blockOverrides?.["home-hero"]?.heroImagePath).toBe(
        "/media/factory-floor.jpg"
      );
      expect(savedDesign.chromeOverrides?.footerCta?.tone).toBe("dark");
    });

    it("scoped optimizeSite 支持嵌套槽位区块、chrome:footer-cta、Hero 单帧 all-locales 及视觉截图守卫", async () => {
      const paths = resolveTenantWorkspacePaths(root, slug);
      const dossier = buildCompilerDossier(slug);
      const initialBlueprint = readWorkspaceBlueprint(paths)!;
      const compiled = new SiteGeneratorEngine().compileSiteManifest(dossier, initialBlueprint);
      const enHome = compiled.pages.find((p) => p.route === "/en")!;
      const splitBlock = enHome.blocks.find((b) => b.blockType === "SplitLayoutBlock")!;
      const leftFactory = splitBlock.slots?.left?.[0]!;
      expect(leftFactory).toBeDefined();

      // 1. 嵌套槽位子区块改版 + !agentSupportsImages() 时优雅忽略非法截图文本
      agentMock.agentSupportsImages.mockReturnValue(false);
      agentMock.runAgentTask.mockResolvedValueOnce({
        text: JSON.stringify({
          presentation: { variant: "editorial-dossier", tone: "dark" },
          blockOverride: { localStyle: { paddingScale: "spacious" } },
          reply: "已将左栏工厂实景区块切换为深色杂志档案风并增大留白。",
        }),
        engine: "codex-cli",
        runId: "run-slot-1",
      });

      const slotTarget: StudioTargetDescriptor = {
        kind: "block",
        target_id: `${splitBlock.blockId}/slots.left/${leftFactory.blockId}`,
        canonical_key: `${deriveCanonicalBlockKey(splitBlock.blockId, "en")}/slots.left/${deriveCanonicalBlockKey(leftFactory.blockId, "en")}`,
        target_type: leftFactory.blockType,
        label: "Factory Proof",
        page_route: "/en",
        locale: "en",
        parent_target_id: splitBlock.blockId,
        slot_name: "left",
      };

      const slotResult = await optimizeSite(
        slug,
        "把左栏工厂实景改成深色杂志风格并加大留白",
        "admin",
        undefined,
        {
          target: slotTarget,
          localeScope: "current-locale",
          elementScreenshotBase64: "not-a-valid-webp-but-ignored-when-vision-disabled",
        }
      );
      expect(slotResult.turn.status).toBe("applied");
      expect(slotResult.diff?.length).toBeGreaterThanOrEqual(2);
      expect(slotResult.diff).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "presentation.variant", after: "editorial-dossier" }),
          expect.objectContaining({ field: "localStyle.paddingScale", after: "spacious" }),
        ])
      );
      // 确认读图关闭时未向 runAgentTask 传入 images 参数
      expect(agentMock.runAgentTask.mock.calls[0]?.length).toBeLessThanOrEqual(3);

      // 2. chrome:footer-cta 改版
      agentMock.runAgentTask.mockResolvedValueOnce({
        text: JSON.stringify({
          chromeOverride: {
            footerCta: {
              tone: "dark",
              heading: { en: "Schedule an Engineering Review" },
              primaryCtaHref: "/en/contact",
            },
          },
          reply: "已将页脚转化带调整为深色风格并更新标题。",
        }),
        engine: "codex-cli",
        runId: "run-chrome-1",
      });

      const chromeTarget: StudioTargetDescriptor = {
        kind: "chrome",
        target_id: "chrome:footer-cta",
        canonical_key: "chrome:footer-cta",
        target_type: "footer-cta",
        label: "Footer CTA Banner",
        page_route: "/en",
        locale: "en",
        parent_target_id: "chrome:footer",
      };

      const chromeResult = await optimizeSite(
        slug,
        "把页脚转化条改成深色并突出工程评审",
        "admin",
        undefined,
        { target: chromeTarget, localeScope: "current-locale" }
      );
      expect(chromeResult.turn.status).toBe("applied");
      expect(chromeResult.diff).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: "footerCta.tone", after: "dark" }),
          expect.objectContaining({
            field: "footerCta.heading",
            locale: "en",
            after: "Schedule an Engineering Review",
          }),
        ])
      );

      // 3. Hero 单帧 subitem + all-locales + 开启视觉能力时校验 WebP 截图
      agentMock.agentSupportsImages.mockReturnValue(true);

      const slideTarget: StudioTargetDescriptor = {
        kind: "subitem",
        target_id: "home-en-hero/slides/home-en-slide-factory",
        canonical_key: "home-hero/slides/slide-factory",
        target_type: "hero-slide",
        label: "Factory Slide",
        page_route: "/en",
        locale: "en",
        parent_target_id: "home-en-hero",
        slide_id: "home-en-slide-factory",
        slide_key: "slide-factory",
      };

      // 读图开启时传入伪装 PNG / 非法 WebP -> 立即 HTTP 400 拒绝
      await expect(
        optimizeSite(slug, "更换工厂轮播帧图片和文案", "admin", undefined, {
          target: slideTarget,
          localeScope: "all-locales",
          elementScreenshotBase64: makePngBuffer(200, 120).toString("base64"),
        })
      ).rejects.toMatchObject({ status: 400 });

      // 传入合法 WebP 截图 -> 通过校验并将图片传递给 runAgentTask，双语文案写入 home-hero
      const validShot = makeWebpBuffer(640, 360, 2048).toString("base64");
      agentMock.runAgentTask.mockResolvedValueOnce({
        text: JSON.stringify({
          slideOverride: {
            slideKey: "slide-factory",
            headline: {
              en: "CNC Precision Press Line",
              zh: "数控精密压装产线",
            },
            imagePath: "/media/ap400.png",
          },
          reply: "已同步更新中英文第 2 帧轮播 Banner 标题并切换为 AP400 核验实拍图。",
        }),
        engine: "codex-cli",
        runId: "run-slide-1",
      });

      const slideResult = await optimizeSite(
        slug,
        "将第 2 张轮播换成 AP400 实拍图并同步更新中英文主标",
        "admin",
        undefined,
        {
          target: slideTarget,
          localeScope: "all-locales",
          elementScreenshotBase64: validShot,
        }
      );
      expect(slideResult.turn.status).toBe("applied");
      expect(slideResult.turn.locale_scope).toBe("all-locales");
      expect(slideResult.diff).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: "slide.headline",
            locale: "en",
            after: "CNC Precision Press Line",
          }),
          expect.objectContaining({
            field: "slide.headline",
            locale: "zh",
            after: "数控精密压装产线",
          }),
          expect.objectContaining({
            field: "slide.imagePath",
            after: "/media/ap400.png",
          }),
        ])
      );
      const lastCallArgs = agentMock.runAgentTask.mock.calls.at(-1);
      expect(Array.isArray(lastCallArgs?.[3])).toBe(true);
      expect((lastCallArgs?.[3] as Array<{ ext: string }>)[0]?.ext).toBe(".webp");

      const updatedBlueprint = readWorkspaceBlueprint(paths);
      expect(updatedBlueprint?.blockOverrides?.["home-hero"]?.slides).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            slideKey: "slide-factory",
            imagePath: "/media/ap400.png",
            headline: {
              en: "CNC Precision Press Line",
              zh: "数控精密压装产线",
            },
          }),
        ])
      );
    });
  });
});
