/**
 * @file 路线 B 独立站三大定死约束（首页首块轮播图 / 图片最多重复 2 次 / 全站板块有计划呈现）单元与实机 Playwright 验收测试
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EnterpriseDossierSchema, type EnterpriseDossier } from "@siteforge/contracts";
import {
  FORGE_LOCKED_HOME_HERO_CAROUSEL,
  FORGE_MAX_HOME_INQUIRY_FORMS,
  FORGE_MAX_IMAGE_USES_PER_LOCALE,
  FORGE_MAX_IMAGE_USES_PER_PAGE,
  buildForgeSiteGovernancePlan,
  collectStaticSiteAuditRecords,
  evaluateHomeHeroCarousel,
  evaluatePlannedSectionDistribution,
  evaluateSiteImageReuseBudget,
  normalizeCanonicalMediaAssetKey,
  renderBatchGovernanceSlice,
  renderForgeGovernanceMarkdown,
  selectForgeB2bPatterns,
} from "@siteforge/generator";
import { resolveTargetedReworkFiles } from "../packages/generator/src/code-forge";
import {
  buildForgeVisualReviewPrompt,
  inspectForgeExport,
} from "../packages/generator/src/forge-critic";
import { buildForgeSeoFiles } from "../packages/generator/src/forge-scaffold";

const fixtureDossier = EnterpriseDossierSchema.parse(
  JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8"))
);

let workDir: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), "sf-governance-"));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
});

/** 构造用于多图场景与多产品分配测试的企业档案。 */
function makeRichDossier(): EnterpriseDossier {
  const base = structuredClone(fixtureDossier);
  return EnterpriseDossierSchema.parse({
    ...base,
    tenantId: "gov-industrial-test",
    locales: ["en", "zh"],
    defaultLocale: "en",
    heroMedia: {
      path: "/media/factory-1.jpg",
      alt: { en: "Factory 1", zh: "工厂 1" },
      width: 1600,
      height: 900,
      isHero: true,
      derivedWebpPath: "/media/derived/factory-1-11111111-scene.webp",
      derivedAvifPath: "/media/derived/factory-1-11111111-scene.avif",
      provenance: "original",
      verifiedSource: "factory-1.jpg",
    },
    factoryMedia: [
      {
        path: "/media/factory-1.jpg",
        alt: { en: "Factory 1", zh: "工厂 1" },
        width: 1600,
        height: 900,
        provenance: "original",
        verifiedSource: "factory-1.jpg",
      },
      {
        path: "/media/factory-2.jpg",
        alt: { en: "Factory 2", zh: "工厂 2" },
        width: 1600,
        height: 900,
        provenance: "original",
        verifiedSource: "factory-2.jpg",
      },
      {
        path: "/media/factory-3.jpg",
        alt: { en: "Factory 3", zh: "工厂 3" },
        width: 1600,
        height: 900,
        provenance: "original",
        verifiedSource: "factory-3.jpg",
      },
      {
        path: "/media/factory-4.jpg",
        alt: { en: "Factory 4", zh: "工厂 4" },
        width: 1600,
        height: 900,
        provenance: "original",
        verifiedSource: "factory-4.jpg",
      },
    ],
    categories: [
      { slug: "pressure", names: { en: "Pressure Transmitters", zh: "压力变送器" } },
      { slug: "flow", names: { en: "Flowmeters", zh: "流量计" } },
    ],
    products: [
      {
        ...structuredClone(base.products[0]),
        slug: "pt-601",
        sku: "PT-601",
        categorySlug: "pressure",
        mediaAssets: [
          {
            path: "/media/pt-601.png",
            alt: { en: "PT-601", zh: "PT-601" },
            width: 800,
            height: 800,
            isHero: true,
            mediaRole: "cutout",
            displayFit: "contain",
            derivedWebpPath: "/media/derived/pt-601-22222222-stage-alpha.webp",
            derivedAvifPath: "/media/derived/pt-601-22222222-stage-alpha.avif",
            provenance: "original",
            verifiedSource: "pt-601.png",
          },
        ],
      },
      {
        ...structuredClone(base.products[0]),
        slug: "pt-602",
        sku: "PT-602",
        categorySlug: "pressure",
        mediaAssets: [
          {
            path: "/media/pt-602.png",
            alt: { en: "PT-602", zh: "PT-602" },
            width: 800,
            height: 800,
            isHero: true,
            mediaRole: "cutout",
            displayFit: "contain",
            provenance: "original",
            verifiedSource: "pt-602.png",
          },
          {
            path: "/media/pt-602-alt.png",
            alt: { en: "PT-602 Alt", zh: "PT-602 侧面" },
            width: 800,
            height: 800,
            isHero: false,
            mediaRole: "cutout",
            displayFit: "contain",
            provenance: "original",
            verifiedSource: "pt-602-alt.png",
          },
        ],
      },
    ],
  });
}

/** 构造模拟宽幅场景 JPEG，供 Playwright 实机验收使用。 */
async function createSceneJpeg(destPath: string, colorHex: string): Promise<void> {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">`,
    `<rect width="1600" height="900" fill="${colorHex}" />`,
    `<rect x="140" y="240" width="520" height="360" fill="#334155" />`,
    `<rect x="760" y="200" width="600" height="420" fill="#1E293B" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 84 }).toBuffer());
}

/** 构造模拟正方形设备 PNG，供 Playwright 实机验收使用。 */
async function createProductPng(destPath: string, colorHex: string): Promise<void> {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800">`,
    `<rect x="180" y="180" width="440" height="440" rx="28" fill="${colorHex}" />`,
    `<circle cx="400" cy="400" r="110" fill="#0F172A" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).png().toBuffer());
}

describe("1. 定死建站治理规划：首页首块轮播、图片配额 <=2 与全站板块分工矩阵", () => {
  it("默认强制锁定首页第一块为交互式轮播图（carousel-fullbleed / carousel-thumbs）", () => {
    expect(FORGE_LOCKED_HOME_HERO_CAROUSEL).toBe(true);
    expect(FORGE_MAX_IMAGE_USES_PER_PAGE).toBe(1);
    expect(FORGE_MAX_IMAGE_USES_PER_LOCALE).toBe(2);
    expect(FORGE_MAX_HOME_INQUIRY_FORMS).toBe(1);

    const dossier = makeRichDossier();
    // 即便 designBrief 请求 inline-rfq 或 catalog-search，默认仍锁定轮播图，并自动提拔配套小组件
    const fromRfqBrief = selectForgeB2bPatterns(dossier, {
      designBrief: "希望采用 inline-rfq 首屏并强调防爆认证",
    });
    expect(fromRfqBrief.banner.isCarousel).toBe(true);
    expect(["carousel-fullbleed", "carousel-thumbs"]).toContain(fromRfqBrief.banner.id);
    expect(fromRfqBrief.widgets.map((w) => w.id)).toContain("widget-consult-orb");

    const fromSearchBrief = selectForgeB2bPatterns(dossier, {
      designBrief: "[B2B Banner: catalog-search]",
    });
    expect(fromSearchBrief.banner.isCarousel).toBe(true);
    expect(fromSearchBrief.widgets.map((w) => w.id)).toContain("widget-quick-sku-search");

    // 显式指定 carousel-fullbleed / carousel-thumbs 精确响应
    expect(
      selectForgeB2bPatterns(dossier, { preferredBanner: "carousel-fullbleed" }).banner.id
    ).toBe("carousel-fullbleed");
    expect(
      selectForgeB2bPatterns(dossier, { preferredBanner: "carousel-thumbs" }).banner.id
    ).toBe("carousel-thumbs");
  });

  it("buildForgeSiteGovernancePlan 分配互不重复的 3 帧轮播图，且每张厂景图全站 <= 2 次、各板块独占归属清晰", () => {
    const dossier = makeRichDossier();
    const governance = buildForgeSiteGovernancePlan(dossier, [
      { slug: "solutions", title: { en: "Solutions", zh: "行业方案" } },
      { slug: "quality-oem", title: { en: "Quality & OEM", zh: "品控与定制" } },
    ]);

    // 1. 轮播图 3 帧各用不同实拍图
    expect(governance.heroCarouselSlides).toHaveLength(3);
    const slidePaths = governance.heroCarouselSlides.map((s) => s.imagePath);
    expect(new Set(slidePaths).size).toBe(3);

    // 2. 所有场景图全站分配次数 <= 2
    for (const [imgPath, uses] of Object.entries(governance.sceneImageBudget)) {
      expect(uses.length, imgPath).toBeLessThanOrEqual(2);
    }

    // 3. 独占板块分工不跨页撞车
    expect(governance.singletonOwners["hero-carousel"]).toBe("home");
    expect(governance.singletonOwners["metrics-strip"]).toBe("home");
    expect(governance.singletonOwners["case-studies"]).toBe("custom:solutions");
    expect(governance.singletonOwners["process-timeline"]).toBe("custom:quality-oem");
    expect(governance.singletonOwners["resource-downloads"]).toBe("custom:quality-oem");
    expect(governance.singletonOwners["factory-strength"]).toBe("about");

    const homePage = governance.pages.find((p) => p.routeKey === "home")!;
    const aboutPage = governance.pages.find((p) => p.routeKey === "about")!;
    const categoryPage = governance.pages.find((p) => p.routeKey === "category")!;
    const contactPage = governance.pages.find((p) => p.routeKey === "contact")!;

    expect(homePage.maxInquiryForms).toBe(1);
    expect(homePage.forbiddenSections).toContain("process-timeline");
    expect(homePage.forbiddenSections).toContain("case-studies");
    expect(aboutPage.allowInquiryForm).toBe(false);
    expect(categoryPage.allowInquiryForm).toBe(false);
    expect(contactPage.allowInquiryForm).toBe(true);
    expect(contactPage.assignedSceneImages).toEqual([]);

    const md = renderForgeGovernanceMarkdown(governance);
    expect(md).toContain("HARD LOCKED RULE 1");
    expect(md).toContain("HARD LOCKED RULE 2");
    expect(md).toContain("HARD LOCKED RULE 3");
    expect(md).toContain("hero-carousel");

    const homeSlice = renderBatchGovernanceSlice(governance, ["home"]);
    expect(homeSlice).toContain("首页第 1 块强制轮播图分配");
    expect(homeSlice).toContain("严禁重复板块");
  });
});

describe("2. 确定性门禁单测：轮播交互、规范化图片去重与全站板块规划审计", () => {
  it("normalizeCanonicalMediaAssetKey 将 AVIF/WebP 派生图与预览前缀归一化至同一原图键", () => {
    const dossier = makeRichDossier();
    const base = "/forge-preview/gov-industrial-test/run-01";
    expect(normalizeCanonicalMediaAssetKey(`${base}/media/factory-1.jpg`, base, dossier)).toBe(
      "/media/factory-1.jpg"
    );
    expect(
      normalizeCanonicalMediaAssetKey(
        `${base}/media/derived/factory-1-11111111-scene.avif`,
        base,
        dossier
      )
    ).toBe("/media/factory-1.jpg");
    expect(
      normalizeCanonicalMediaAssetKey(
        "/media/derived/pt-601-22222222-stage-alpha.webp",
        base,
        dossier
      )
    ).toBe("/media/pt-601.png");
  });

  it("evaluateHomeHeroCarousel 拦截静态首块、帧数不足、点击无效与帧内重复图，放行完整轮播", () => {
    expect(
      evaluateHomeHeroCarousel({
        firstSectionIsCarousel: false,
        slideCount: 0,
        hasInteractiveControls: false,
        activeSlideChangedAfterClick: false,
        firstSlideVisible: true,
        duplicateSlideImageKeys: [],
        firstSectionTag: "hero",
      })[0]
    ).toContain("首页第一块必须为交互式轮播图");

    const multiErrors = evaluateHomeHeroCarousel({
      firstSectionIsCarousel: true,
      slideCount: 2,
      hasInteractiveControls: true,
      activeSlideChangedAfterClick: false,
      firstSlideVisible: false,
      duplicateSlideImageKeys: ["/media/factory-1.jpg"],
    });
    expect(multiErrors.some((e) => e.includes("未发生真实帧切换"))).toBe(true);
    expect(multiErrors.some((e) => e.includes("第 1 帧初始不可见"))).toBe(true);
    expect(multiErrors.some((e) => e.includes("重复使用了同一张图片"))).toBe(true);

    expect(
      evaluateHomeHeroCarousel({
        firstSectionIsCarousel: true,
        slideCount: 3,
        hasInteractiveControls: true,
        activeSlideChangedAfterClick: true,
        firstSlideVisible: true,
        duplicateSlideImageKeys: [],
      })
    ).toEqual([]);
  });

  it("evaluateSiteImageReuseBudget 拦截同页重复、厂景跨页 >2 次、关联产品跨详情页复贴与多图产品单图滥用", () => {
    const dossier = makeRichDossier();

    const violations = evaluateSiteImageReuseBudget(
      [
        {
          route: "/en/",
          locale: "en",
          isProductDetail: false,
          imageSrcs: [
            "/media/factory-1.jpg",
            "/media/derived/factory-1-11111111-scene.webp", // 同页重复！
            "/media/pt-601.png",
            "/media/pt-602.png",
          ],
        },
        {
          route: "/en/about/",
          locale: "en",
          isProductDetail: false,
          imageSrcs: ["/media/factory-1.jpg"], // factory-1 累计 3 次 > 2
        },
        {
          route: "/en/categories/pressure/",
          locale: "en",
          isProductDetail: false,
          imageSrcs: ["/media/pt-601.png", "/media/pt-602.png"],
        },
        {
          route: "/en/products/pt-601/",
          locale: "en",
          isProductDetail: true,
          productSlug: "pt-601",
          imageSrcs: ["/media/pt-601.png", "/media/pt-602.png"], // 在 pt-601 详情页贴了 pt-602！
        },
        {
          route: "/en/products/pt-602/",
          locale: "en",
          isProductDetail: true,
          productSlug: "pt-602",
          imageSrcs: ["/media/pt-602.png"], // 多图产品 pt-602 全站 3 次复用同一张！
        },
      ],
      dossier
    );

    expect(violations.some((v) => v.includes("同页最多 1 次"))).toBe(true);
    expect(violations.some((v) => v.includes("/media/factory-1.jpg") && v.includes("超过最多 2 次上限"))).toBe(true);
    expect(violations.some((v) => v.includes("/media/pt-602.png") && v.includes("其他产品详情页重复出现"))).toBe(true);

    // 规范分配：同页 <= 1、厂景 <= 2、单图产品仅自有详情 + 分类 + 首页、多图产品轮换用图 -> 0 阻断
    const clean = evaluateSiteImageReuseBudget(
      [
        {
          route: "/en/",
          locale: "en",
          isProductDetail: false,
          imageSrcs: ["/media/factory-1.jpg", "/media/factory-2.jpg", "/media/pt-601.png", "/media/pt-602.png"],
        },
        {
          route: "/en/about/",
          locale: "en",
          isProductDetail: false,
          imageSrcs: ["/media/factory-1.jpg"],
        },
        {
          route: "/en/quality-oem/",
          locale: "en",
          isProductDetail: false,
          imageSrcs: ["/media/factory-2.jpg"],
        },
        {
          route: "/en/categories/pressure/",
          locale: "en",
          isProductDetail: false,
          imageSrcs: ["/media/pt-601.png", "/media/pt-602.png"],
        },
        {
          route: "/en/products/pt-601/",
          locale: "en",
          isProductDetail: true,
          productSlug: "pt-601",
          imageSrcs: ["/media/pt-601.png"],
        },
        {
          route: "/en/products/pt-602/",
          locale: "en",
          isProductDetail: true,
          productSlug: "pt-602",
          imageSrcs: ["/media/pt-602-alt.png"],
        },
      ],
      dossier
    );
    expect(clean).toEqual([]);
  });

  it("evaluatePlannedSectionDistribution 拦截首页双表单、内页滥贴表单、分类页重复标签及跨页复贴独占板块", () => {
    const violations = evaluatePlannedSectionDistribution([
      {
        route: "/en/",
        locale: "en",
        pageKind: "home",
        sectionIds: ["hero-carousel", "metrics-strip", "product-showcase", "process-timeline", "resource-downloads"],
        inquiryFormCount: 2,
        categorySwitcherCount: 0,
      },
      {
        route: "/en/about/",
        locale: "en",
        pageKind: "about",
        sectionIds: ["factory-strength", "process-timeline", "metrics-strip"],
        inquiryFormCount: 1,
        categorySwitcherCount: 0,
      },
      {
        route: "/en/categories/pressure/",
        locale: "en",
        pageKind: "category",
        sectionIds: ["category-catalog", "resource-downloads"],
        inquiryFormCount: 1,
        categorySwitcherCount: 2,
      },
      {
        route: "/en/contact/",
        locale: "en",
        pageKind: "contact",
        sectionIds: ["contact-channels", "inquiry-form"],
        inquiryFormCount: 1,
        categorySwitcherCount: 0,
      },
    ]);

    expect(violations.some((v) => v.includes("首页") && v.includes("2 个完整询盘表单"))).toBe(true);
    expect(violations.some((v) => v.includes("/en/about/") && v.includes("不应重复堆砌完整询盘表单"))).toBe(true);
    expect(violations.some((v) => v.includes("重复渲染了 2 组分类/系列切换导航"))).toBe(true);
    expect(violations.some((v) => v.includes("process-timeline") && v.includes("跨 2 个页面重复出现"))).toBe(true);
    expect(violations.some((v) => v.includes("resource-downloads") && v.includes("跨 2 个页面重复出现"))).toBe(true);
    expect(violations.some((v) => v.includes("metrics-strip") && v.includes("跨 2 个页面重复出现"))).toBe(true);

    // 规范分工矩阵 -> 0 阻断
    const clean = evaluatePlannedSectionDistribution([
      {
        route: "/en/",
        locale: "en",
        pageKind: "home",
        sectionIds: ["hero-carousel", "metrics-strip", "product-showcase", "faq-accordion", "inquiry-form"],
        inquiryFormCount: 1,
        categorySwitcherCount: 0,
      },
      {
        route: "/en/solutions/",
        locale: "en",
        pageKind: "custom",
        sectionIds: ["operating-conditions", "case-studies"],
        inquiryFormCount: 0,
        categorySwitcherCount: 0,
      },
      {
        route: "/en/quality-oem/",
        locale: "en",
        pageKind: "custom",
        sectionIds: ["process-timeline", "certifications-compliance", "resource-downloads"],
        inquiryFormCount: 0,
        categorySwitcherCount: 0,
      },
      {
        route: "/en/categories/pressure/",
        locale: "en",
        pageKind: "category",
        sectionIds: ["category-catalog"],
        inquiryFormCount: 0,
        categorySwitcherCount: 1,
      },
      {
        route: "/en/products/pt-601/",
        locale: "en",
        pageKind: "product-detail",
        sectionIds: ["product-detail-workbench", "inquiry-form"],
        inquiryFormCount: 1,
        categorySwitcherCount: 0,
      },
      {
        route: "/en/about/",
        locale: "en",
        pageKind: "about",
        sectionIds: ["factory-strength"],
        inquiryFormCount: 0,
        categorySwitcherCount: 0,
      },
      {
        route: "/en/contact/",
        locale: "en",
        pageKind: "contact",
        sectionIds: ["contact-channels", "inquiry-form"],
        inquiryFormCount: 1,
        categorySwitcherCount: 0,
      },
    ]);
    expect(clean).toEqual([]);
  });

  it("resolveTargetedReworkFiles 精准路由轮播问题并安全放行跨页重复问题至全量修复；VLM 提示词同步纳入三大定死项", () => {
    const allFiles = [
      "src/app/globals.css",
      "src/app/[locale]/page.tsx",
      "src/components/ProductShowcaseTabs.tsx",
      "src/components/SiteHeader.tsx",
      "src/app/[locale]/about/page.tsx",
    ];
    const carouselFiles = resolveTargetedReworkFiles(
      ["/en/ @1440 首页第一块必须为交互式轮播图（Hero Carousel）"],
      allFiles,
      ["en", "zh"]
    );
    expect(carouselFiles).toEqual([
      "src/app/[locale]/page.tsx",
      "src/app/globals.css",
      "src/components/ProductShowcaseTabs.tsx",
    ]);

    // 跨页重复板块/图片问题需要跨文件清理，必须安全回退至 undefined（全量 frontend）
    expect(
      resolveTargetedReworkFiles(
        ["板块规划违规：制造/OEM 流程步进条（process-timeline）在 /en/ 跨 3 个页面重复出现"],
        allFiles,
        ["en", "zh"]
      )
    ).toBeUndefined();

    const prompt = buildForgeVisualReviewPrompt("test");
    expect(prompt).toContain("必须为交互式多图轮播图");
    expect(prompt).toContain("每张图同页最多 1 次、整站最多 2 次");
    expect(prompt).toContain("严禁首页出现双表单");
  });
});

describe.runIf(process.env.SITEFORGE_TEST_BROWSER === "1")(
  "3. Playwright 实机集成验收：首页首块轮播图点击切换 + 图片 <=2 + 板块规划分布",
  () => {
    it("违规站点拦截静态首块、图片 3 次复贴与跨页重复板块；合规站点 0 阻断通过", async () => {
      const miniDossier: EnterpriseDossier = {
        ...structuredClone(fixtureDossier),
        locales: ["en"],
        defaultLocale: "en",
        resources: [],
        categories: fixtureDossier.categories.slice(0, 1),
        products: [
          {
            ...structuredClone(fixtureDossier.products[0]),
            mediaAssets: [
              {
                path: "/media/pt-601.png",
                alt: { en: "PT-601" },
                width: 800,
                height: 800,
                isHero: true,
                mediaRole: "cutout",
                provenance: "original",
                verifiedSource: "pt-601.png",
              },
            ],
          },
        ],
        heroMedia: {
          path: "/media/scene-1.jpg",
          alt: { en: "Scene 1" },
          width: 1600,
          height: 900,
          isHero: true,
          provenance: "original",
          verifiedSource: "scene-1.jpg",
        },
        factoryMedia: [
          {
            path: "/media/scene-1.jpg",
            alt: { en: "Scene 1" },
            width: 1600,
            height: 900,
            provenance: "original",
            verifiedSource: "scene-1.jpg",
          },
          {
            path: "/media/scene-2.jpg",
            alt: { en: "Scene 2" },
            width: 1600,
            height: 900,
            provenance: "original",
            verifiedSource: "scene-2.jpg",
          },
        ],
      };

      const siteRoot = join(workDir, "site-out");
      const mediaDir = join(siteRoot, "media");
      mkdirSync(mediaDir, { recursive: true });
      await Promise.all([
        createSceneJpeg(join(mediaDir, "scene-1.jpg"), "#0F2942"),
        createSceneJpeg(join(mediaDir, "scene-2.jpg"), "#1E3A5F"),
        createProductPng(join(mediaDir, "pt-601.png"), "#1979AB"),
      ]);

      const productSlug = miniDossier.products[0].slug;
      const categorySlug = miniDossier.categories[0].slug;

      const styles =
        "<style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#0f172a;font-family:sans-serif}" +
        "header{height:64px;background:#0f2942;color:#fff;padding:12px 16px;display:flex;align-items:center;justify-content:space-between}" +
        "main{padding:16px 16px 96px}" +
        ".carousel{position:relative;min-height:420px;background:#0f2942;color:#fff;padding:24px}" +
        ".slide{position:relative}.slide[hidden]{display:none}" +
        ".slide-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.35}" +
        ".slide-body{position:relative;z-index:2;background:rgba(15,41,66,0.88);padding:16px;max-width:560px}" +
        ".cta{display:inline-flex;align-items:center;min-height:44px;padding:10px 18px;background:#c13922;color:#fff;text-decoration:none;border:0;cursor:pointer}" +
        ".ctrl{min-width:44px;min-height:44px;background:#183c52;color:#fff;border:1px solid #fff;cursor:pointer;margin-right:8px}" +
        "</style>";

      const formSnippet =
        `<form id="rfq"><input name="fullName" /><input type="email" name="email" /><textarea name="requirements"></textarea>` +
        `<input type="hidden" name="tenantId" value="${miniDossier.tenantId}" />` +
        `<button class="cta" type="submit">Request Engineering Quote</button></form>` +
        `<script>document.querySelectorAll("form").forEach(f=>f.addEventListener("submit",async e=>{e.preventDefault();` +
        `const data=Object.fromEntries(new FormData(e.currentTarget));` +
        `await fetch("/api/inquiries",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});}));</script>`;

      // 1) 先写入违规版本：静态首块（非轮播）、scene-1 跨 3 页重复、首页双表单、关于页重复表单与流程条
      const badHome =
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">${styles}</head><body>` +
        `<header><span>Brand</span></header><main>` +
        `<section data-sf-section="hero-banner" class="carousel"><img class="slide-bg" src="/media/scene-1.jpg" alt="Hero" />` +
        `<div class="slide-body"><h1>Static Non-Carousel Hero</h1><p>ISO 9001 industrial manufacturer.</p>` +
        `<a class="cta" href="/en/contact/">Request Quote</a></div></section>` +
        `<section data-sf-section="process-timeline"><h2>OEM Process</h2></section>` +
        `<section data-sf-section="inquiry-form">${formSnippet}</section>` +
        `<section>${formSnippet.replace('id="rfq"', 'id="rfq2"')}</section>` +
        `</main></body></html>`;
      const badAbout =
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">${styles}</head><body>` +
        `<header><span>Brand</span></header><main>` +
        `<section data-sf-section="factory-strength"><h1>About Factory</h1><img src="/media/scene-1.jpg" alt="Factory" style="width:320px;height:180px;object-fit:cover" /></section>` +
        `<section data-sf-section="process-timeline"><h2>OEM Process</h2></section>` +
        `<section>${formSnippet}</section></main></body></html>`;
      const badCategory =
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">${styles}</head><body>` +
        `<header><span>Brand</span></header><main><section data-sf-section="category-catalog"><h1>Catalog</h1>` +
        `<img src="/media/scene-1.jpg" alt="Extra Scene" style="width:320px;height:180px;object-fit:cover" />` +
        `<div class="category-pills"><a href="/en/categories/${categorySlug}/">Cat 1</a><a href="/en/categories/other/">Cat 2</a></div>` +
        `<div class="category-pills"><a href="/en/categories/${categorySlug}/">Cat 1</a><a href="/en/categories/other/">Cat 2</a></div>` +
        `<a href="/en/products/${productSlug}/"><img src="/media/pt-601.png" alt="PT-601" style="width:200px;height:200px;object-fit:contain" /></a>` +
        `</section></main></body></html>`;
      const productPage =
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">${styles}</head><body>` +
        `<header><span>Brand</span></header><main><section data-sf-section="product-detail-workbench"><h1>PT-601</h1>` +
        `<img src="/media/pt-601.png" alt="PT-601" style="width:240px;height:240px;object-fit:contain" />` +
        `</section></main></body></html>`;
      const contactPage =
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">${styles}</head><body>` +
        `<header><span>Brand</span></header><main><section data-sf-section="contact-channels"><h1>Contact Engineering</h1>` +
        `${formSnippet}</section></main></body></html>`;

      for (const [rel, html] of Object.entries({
        en: badHome,
        "en/about": badAbout,
        "en/contact": contactPage,
        [`en/categories/${categorySlug}`]: badCategory,
        [`en/products/${productSlug}`]: productPage,
      })) {
        mkdirSync(join(siteRoot, rel), { recursive: true });
        writeFileSync(join(siteRoot, rel, "index.html"), html, "utf8");
      }
      writeFileSync(join(siteRoot, "sitemap.xml"), buildForgeSeoFiles(miniDossier).sitemapXml, "utf8");

      const staticAudit = collectStaticSiteAuditRecords(siteRoot, ["en"]);
      expect(staticAudit.imageRecords).toHaveLength(5);

      const badReport = await inspectForgeExport({ dir: siteRoot, dossier: miniDossier });
      expect(badReport.issues.some((i) => i.includes("首页第一块必须为交互式轮播图"))).toBe(true);
      expect(badReport.issues.some((i) => i.includes("/media/scene-1.jpg") && i.includes("超过最多 2 次上限"))).toBe(true);
      expect(badReport.issues.some((i) => i.includes("2 个完整询盘表单"))).toBe(true);
      expect(badReport.issues.some((i) => i.includes("/en/about/") && i.includes("不应重复堆砌完整询盘表单"))).toBe(true);
      expect(badReport.issues.some((i) => i.includes("process-timeline") && i.includes("跨 2 个页面重复出现"))).toBe(true);
      expect(badReport.issues.some((i) => i.includes("重复渲染了 2 组分类/系列切换导航"))).toBe(true);

      // 2) 修正为完全合规版本：首块 2 帧交互轮播（不同图）、每图 <= 2、各板块无重复 -> 0 阻断！
      const goodHome =
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">${styles}</head><body>` +
        `<header><span>Brand</span></header><main>` +
        `<section data-sf-section="hero-carousel" aria-roledescription="carousel" data-sf-carousel="hero" class="carousel">` +
        `<div class="slide" data-sf-slide="0" data-sf-slide-active="true"><img class="slide-bg" src="/media/scene-1.jpg" alt="Slide 1" />` +
        `<div class="slide-body"><h1>Precision Industrial Transmitters</h1><p>ISO 9001 certified instrumentation factory.</p>` +
        `<a class="cta" href="/en/contact/">Request Technical Proposal</a></div></div>` +
        `<div class="slide" data-sf-slide="1" data-sf-slide-active="false" hidden><img class="slide-bg" src="/media/scene-2.jpg" alt="Slide 2" />` +
        `<div class="slide-body"><h2>Calibrated Flow &amp; Pressure Lineup</h2><p>Direct factory OEM engineering.</p>` +
        `<a class="cta" href="/en/categories/${categorySlug}/">Explore Catalog</a></div></div>` +
        `<div role="tablist" style="position:relative;z-index:3;margin-top:16px">` +
        `<button type="button" role="tab" class="ctrl" aria-selected="true" data-sf-slide-trigger="0">01 Overview</button>` +
        `<button type="button" role="tab" class="ctrl" aria-selected="false" data-sf-slide-trigger="1">02 Lineup</button>` +
        `</div></section>` +
        `<section data-sf-section="product-showcase" style="margin-top:620px"><h2>Featured Range</h2>` +
        `<a href="/en/products/${productSlug}/"><img src="/media/pt-601.png" alt="PT-601" style="width:200px;height:200px;object-fit:contain" /></a></section>` +
        `<script>` +
        `const slides=[...document.querySelectorAll("[data-sf-slide]")];` +
        `const tabs=[...document.querySelectorAll("[data-sf-slide-trigger]")];` +
        `tabs.forEach((btn,idx)=>btn.addEventListener("click",()=>{slides.forEach((s,i)=>{const on=i===idx;s.hidden=!on;s.setAttribute("data-sf-slide-active",String(on));});tabs.forEach((b,i)=>b.setAttribute("aria-selected",String(i===idx)));}));` +
        `</script></main></body></html>`;
      const goodAbout =
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">${styles}</head><body>` +
        `<header><span>Brand</span></header><main>` +
        `<section data-sf-section="factory-strength"><h1>About Factory</h1><img src="/media/scene-1.jpg" alt="Factory" style="width:320px;height:180px;object-fit:cover" /></section>` +
        `<section data-sf-section="process-timeline"><h2>OEM Process</h2><a class="cta" href="/en/contact/">Start Project</a></section>` +
        `</main></body></html>`;
      const goodCategory =
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">${styles}</head><body>` +
        `<header><span>Brand</span></header><main><section data-sf-section="category-catalog"><h1>Catalog</h1>` +
        `<div class="category-pills"><a href="/en/categories/${categorySlug}/" style="display:inline-flex;align-items:center;min-width:44px;min-height:44px;padding:8px 12px">Cat 1</a></div>` +
        `<a href="/en/products/${productSlug}/" style="display:inline-block;min-width:200px;min-height:200px"><img src="/media/pt-601.png" alt="PT-601" style="width:200px;height:200px;object-fit:contain;display:block" /></a>` +
        `</section></main></body></html>`;

      writeFileSync(join(siteRoot, "en/index.html"), goodHome, "utf8");
      writeFileSync(join(siteRoot, "en/about/index.html"), goodAbout, "utf8");
      writeFileSync(join(siteRoot, `en/categories/${categorySlug}/index.html`), goodCategory, "utf8");

      const goodReport = await inspectForgeExport({ dir: siteRoot, dossier: miniDossier });
      expect(goodReport.issues).toEqual([]);
      expect(goodReport.submissions).toBe(2);
    }, 90_000);
  }
);
