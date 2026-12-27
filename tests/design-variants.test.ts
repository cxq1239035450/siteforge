import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CompiledTenantSiteSchema,
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { validateBlockInstance } from "@siteforge/blocks";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  SiteGeneratorEngine,
  STOREFRONT_VARIANT_CSS,
  buildFontStack,
  buildStandaloneSiteFiles,
  ensureContrastOnWhite,
  resolveStorefrontTheme,
  sanitizeFontName,
} from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { MaintainerEngine } from "@siteforge/maintainer";

const demoDossier = EnterpriseDossierSchema.parse(
  JSON.parse(
    readFileSync(
      resolve(process.cwd(), "tests", "fixtures", "workspaces", "demo-industrial", "dossier", "dossier.json"),
      "utf-8"
    )
  )
);

/** 为演示档案补充核心优势与公司简介，模拟资料上传后的完整事实。 */
function withHighlights(base: EnterpriseDossier): EnterpriseDossier {
  const dossier = structuredClone(base);
  dossier.companyProfile = {
    summary: {
      en: "Factory-direct builder of CNC polishing cells since 2012.",
      zh: "自 2012 年起专注数控抛光工作站的源头工厂。",
      vi: "Nhà máy sản xuất trực tiếp trạm đánh bóng CNC từ năm 2012.",
    },
    verifiedSource: "company-profile.pdf#p1",
  };
  dossier.highlights = [
    {
      title: { en: "In-house machining", zh: "自有机加工车间", vi: "Gia công nội bộ" },
      description: {
        en: "Frames and spindles are machined in our own workshop.",
        zh: "机架与主轴均在自有车间加工。",
        vi: "Khung và trục chính được gia công tại xưởng riêng.",
      },
      verifiedSource: "company-profile.pdf#p2",
    },
    {
      title: { en: "48h remote support", zh: "48 小时远程支持", vi: "Hỗ trợ từ xa 48h" },
      description: {
        en: "Engineers respond to service tickets within 48 hours.",
        zh: "工程师 48 小时内响应售后工单。",
        vi: "Kỹ sư phản hồi yêu cầu dịch vụ trong 48 giờ.",
      },
      verifiedSource: "company-profile.pdf#p3",
    },
  ];
  return dossier;
}

/** 构造带 FAQ 布局、深色页头、圆角、横幅首屏与参考导航顺序的蓝图。 */
function referenceBlueprint(base: TemplateBlueprint): TemplateBlueprint {
  return TemplateBlueprintSchema.parse({
    ...base,
    designTokens: {
      ...base.designTokens,
      headingFont: "Playfair Display",
      bodyFont: 'Inter"; } body { display:none',
      radius: "round",
      headerStyle: "dark",
      heroVariant: "banner",
      cardStyle: "elevated",
    },
    reference: {
      navKinds: ["home", "about", "products", "faq", "contact"],
      sectionPatterns: ["hero", "features", "faq", "contact"],
    },
    pageLayouts: [
      ...base.pageLayouts,
      {
        pageType: "faq",
        routePattern: "/[locale]/faq",
        sections: ["BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["FAQPage", "BreadcrumbList"],
      },
    ],
  });
}

describe("参考站风格变体、核心优势区块与 FAQ 页", () => {
  const ingestor = new IngestorEngine();
  const generator = new SiteGeneratorEngine();
  const auditor = new SeoGeoAuditor();
  const maintainer = new MaintainerEngine();

  it("按参考蓝图编译核心优势、FAQ 页与导航顺序，且全站审计与巡检通过", async () => {
    const dossier = withHighlights(demoDossier);
    const blueprint = referenceBlueprint(await ingestor.buildTemplateBlueprint({}));
    const site = generator.compileSiteManifest(dossier, blueprint);

    const expectedHeadings: Record<string, string> = {
      en: "Why Engineers Choose Us",
      zh: "核心优势",
      vi: "Vì sao kỹ sư chọn chúng tôi",
    };
    for (const locale of dossier.locales) {
      for (const route of [`/${locale}`, `/${locale}/about`]) {
        const page = site.pages.find((p) => p.route === route);
        const block = page?.blocks.find((b) => b.blockType === "FeatureHighlightsBlock");
        expect(block, route).toBeDefined();
        expect(block?.props.heading).toBe(expectedHeadings[locale]);
        expect(block?.props.intro).toBe(dossier.companyProfile?.summary[locale]);
        const items = block?.props.items as Array<{ title: string; verifiedSource: string }>;
        expect(items.map((i) => i.title)).toEqual(
          dossier.highlights?.map((h) => h.title[locale])
        );
        expect(items[0].verifiedSource).toBe("company-profile.pdf#p2");
        expect(block?.sourceFactRefs).toEqual(["highlights", "companyProfile"]);
      }

      const faqPage = site.pages.find((p) => p.route === `/${locale}/faq`);
      expect(faqPage?.pageType).toBe("faq");
      expect(faqPage?.canonicalUrl).toBe(`${site.domain}/${locale}/faq`);
      expect(faqPage?.alternates["x-default"]).toBe(`${site.domain}/en/faq`);
      expect(faqPage?.blocks.map((b) => b.blockType)).toEqual([
        "BuyerFaqAccordionBlock",
        "RfqInquiryFormBlock",
      ]);
      expect(faqPage?.jsonLdGraph.map((e) => e["@type"])).toEqual([
        "FAQPage",
        "BreadcrumbList",
      ]);

      const nav = site.navigation[locale];
      expect(nav.map((n) => n.href)).toEqual([
        `/${locale}`,
        `/${locale}/about`,
        `/${locale}/categories/${dossier.categories[0].slug}`,
        `/${locale}/faq`,
        `/${locale}/contact`,
      ]);
    }
    expect(site.navigation.zh.find((n) => n.href === "/zh/faq")?.label).toBe("常见问题");
    expect(site.navigation.vi.find((n) => n.href === "/vi/faq")?.label).toBe(
      "Câu hỏi thường gặp"
    );

    const homeEn = site.pages.find((p) => p.route === "/en");
    expect(homeEn?.description).toBeTruthy();
    const aboutEn = site.pages.find((p) => p.route === "/en/about");
    const factory = aboutEn?.blocks.find((b) => b.blockType === "FactoryProofGalleryBlock");
    expect(factory?.props.methodology).toBe(dossier.companyProfile?.summary.en);
    expect(factory?.sourceFactRefs).toContain("companyProfile");

    expect(site.pages.length).toBe(18);
    for (const page of site.pages) {
      for (const block of page.blocks) {
        expect(validateBlockInstance(block).valid, `${page.route} ${block.blockId}`).toBe(true);
      }
    }

    expect(site.designTokens.radius).toBe("round");
    expect(site.designTokens.headerStyle).toBe("dark");
    expect(site.designTokens.heroVariant).toBe("banner");
    expect(site.designTokens.bodyFont).toBe("Inter body displaynone");
    expect(site.designTokens.headingFont).toBe("Playfair Display");

    const sweep = maintainer.runAutonomousSweep({ site, dossier });
    expect(sweep.crawlSummary.brokenLinks).toHaveLength(0);
    expect(sweep.crawlSummary.brokenHreflangPairs).toHaveLength(0);
    const audit = auditor.auditCompiledSite(site);
    expect(audit.confirmedBlockers).toHaveLength(0);
  });

  it("默认蓝图不生成 FAQ 页，无核心优势资料时不输出该区块", async () => {
    const blueprint = await ingestor.buildTemplateBlueprint({});
    const site = generator.compileSiteManifest(demoDossier, blueprint);
    expect(site.pages.length).toBe(15);
    expect(site.pages.some((p) => p.pageType === "faq")).toBe(false);
    expect(
      site.pages.some((p) => p.blocks.some((b) => b.blockType === "FeatureHighlightsBlock"))
    ).toBe(false);
    expect(site.navigation.en.map((n) => n.href)).toEqual([
      "/en",
      `/en/categories/${demoDossier.categories[0].slug}`,
      "/en/about",
      "/en/contact",
    ]);
    expect(site.designTokens.radius).toBe("soft");
  });

  it("FAQ 布局存在但档案没有任何产品问答时不生成 FAQ 页", async () => {
    const dossier = structuredClone(demoDossier);
    for (const product of dossier.products) product.faqs = [];
    const blueprint = referenceBlueprint(await ingestor.buildTemplateBlueprint({}));
    const site = generator.compileSiteManifest(dossier, blueprint);
    expect(site.pages.length).toBe(15);
    expect(site.navigation.en.some((n) => n.href === "/en/faq")).toBe(false);
  });

  it("字体名清洗、对比度兜底与旧 site.json 缺省变体", () => {
    expect(sanitizeFontName('Inter"; } body { display:none')).toBe("Inter body displaynone");
    expect(sanitizeFontName("x".repeat(80))).toHaveLength(40);
    const malicious = buildFontStack('Inter"; } body { display:none');
    expect(malicious.startsWith('"Inter body displaynone", ')).toBe(true);
    expect(malicious).not.toMatch(/[;{}]/);
    expect(buildFontStack("Playfair Display")).toContain("serif");
    expect(buildFontStack("Playfair Display")).not.toContain("sans-serif");
    expect(buildFontStack("Noto Sans SC")).toContain('"Microsoft YaHei"');
    expect(buildFontStack("")).toMatch(/^Inter, /);

    expect(ensureContrastOnWhite("#0F172A", "#000000")).toBe("#0F172A");
    expect(ensureContrastOnWhite("#FFE600", "#000000")).not.toBe("#FFE600");
    expect(ensureContrastOnWhite("red; background:url(x)", "#0F172A")).toBe("#0F172A");

    const legacy = resolveStorefrontTheme({
      primaryColor: "#0F172A",
      accentColor: "#4F46E5",
      surfaceColor: "#F8FAFC",
    });
    expect(legacy.dataAttributes).toEqual({
      "data-radius": "soft",
      "data-header": "light",
      "data-hero": "split",
      "data-cards": "bordered",
    });
    expect(legacy.style["--sf-text"]).toBe("#0F172A");

    for (const tenant of ["demo-industrial", "huachen-laser"]) {
      const raw = JSON.parse(
        readFileSync(
          resolve(process.cwd(), "tests", "fixtures", "workspaces", tenant, "site", "src", "data", "site.json"),
          "utf-8"
        )
      );
      const parsed = CompiledTenantSiteSchema.parse(raw);
      const theme = resolveStorefrontTheme(parsed.designTokens);
      expect(theme.dataAttributes["data-radius"]).toMatch(/^(sharp|soft|round)$/);
    }
  });

  it("独立站导出模板同步变体 CSS、核心优势渲染与主题解析", async () => {
    const dossier = withHighlights(demoDossier);
    const blueprint = referenceBlueprint(await ingestor.buildTemplateBlueprint({}));
    const site = generator.compileSiteManifest(dossier, blueprint);
    const files = buildStandaloneSiteFiles({
      site,
      dossier,
      robotsTxt: generator.generateRobotsTxt(site),
      sitemapXml: generator.generateSitemapXml(site),
    });
    const byPath = new Map(files.map((f) => [f.relativePath, f.content]));

    const css = (byPath.get("src/app/globals.css") ?? "").replace(/\r\n/g, "\n");
    expect(css).toContain(STOREFRONT_VARIANT_CSS);
    for (const selector of [
      '[data-radius="sharp"]',
      '[data-radius="round"]',
      '[data-header="dark"]',
      '[data-header="brand"]',
      '[data-hero="centered"]',
      '[data-hero="banner"]',
      '[data-cards="elevated"]',
      '[data-cards="flat"]',
      ".sf-feature-card",
      "var(--sf-font-heading)",
    ]) {
      expect(css, selector).toContain(selector);
    }
    const sharedCss = readFileSync(
      resolve(process.cwd(), "packages", "storefront-ui", "src", "storefront.css"),
      "utf-8"
    );
    expect(sharedCss.replace(/\r\n/g, "\n")).toContain(STOREFRONT_VARIANT_CSS);
    const platformLayout = readFileSync(
      resolve(process.cwd(), "apps", "platform", "src", "app", "layout.tsx"),
      "utf-8"
    );
    expect(platformLayout).toContain("@siteforge/storefront-ui/storefront.css");

    const renderer = byPath.get("src/components/BlockRenderer.tsx") ?? "";
    expect(renderer).toContain('case "FeatureHighlightsBlock"');
    expect(renderer).toContain('className="sf-feature-grid"');

    const theme = byPath.get("src/lib/storefront-theme.ts") ?? "";
    expect(theme).toContain("export function resolveStorefrontTheme");
    expect(theme).toContain(String.raw`/[^\p{L}\p{N} -]/gu`);
    expect(theme).not.toContain("@siteforge/");

    const page = byPath.get("src/app/[locale]/[[...slug]]/page.tsx") ?? "";
    const shell = byPath.get("src/components/StorefrontShell.tsx");
    expect(shell ?? page).toContain("{...theme.dataAttributes}");
    expect(page).toContain('from "../../../lib/storefront-theme"');

    const siteJson = JSON.parse(byPath.get("src/data/site.json") ?? "{}");
    expect(
      siteJson.pages.some((p: { route: string }) => p.route === "/en/faq")
    ).toBe(true);
  });
});
