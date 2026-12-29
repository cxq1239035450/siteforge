import { describe, expect, it } from "vitest";
import type { CompiledTenantSite, EnterpriseDossier } from "@siteforge/contracts";
import {
  buildStandaloneSiteFiles,
  siteUsesMotionRuntime,
} from "../packages/generator/src/standalone-templates";

function makeFixtureSite(overrides?: Partial<CompiledTenantSite>): CompiledTenantSite {
  return {
    tenantId: "motion-test",
    domain: "https://motion-test.example.com",
    locales: ["en"],
    defaultLocale: "en",
    brandName: { en: "Motion Test Co." },
    contact: {
      email: "sales@motion-test.example.com",
      addresses: [],
    },
    designTokens: {
      primaryColor: "#102C3C",
      accentColor: "#C13922",
      surfaceColor: "#F8FAFC",
      neutralPalette: "slate",
      headingFont: "Geist",
      bodyFont: "Inter",
      textColor: "#0F172A",
      radius: "soft",
      headerStyle: "light",
      heroVariant: "split",
      cardStyle: "bordered",
    },
    navigation: { en: [{ label: "Home", href: "/en" }] },
    pages: [
      {
        route: "/en",
        locale: "en",
        pageType: "home",
        title: "Home",
        description: "Motion test home page",
        blocks: [
          {
            blockId: "home-en-hero",
            blockType: "HeroMetricsBlock",
            props: {
              headline: "Industrial Valves",
              primaryCtaLabel: "Request Quote",
              primaryCtaHref: "/en/contact",
              metrics: [],
            },
          },
          {
            blockId: "home-en-products",
            blockType: "ProductShowcaseGridBlock",
            props: { heading: "Products", products: [] },
            presentation: {
              motion: { hover: "lift", loop: "none" },
            },
          },
        ],
      },
    ],
    ...overrides,
  } as CompiledTenantSite;
}

const FIXTURE_DOSSIER = {
  tenantId: "motion-test",
  legalName: "Motion Test Manufacturing Ltd.",
  brandName: { en: "Motion Test Co." },
  domain: "https://motion-test.example.com",
  locales: ["en"],
  defaultLocale: "en",
  industry: "industrial",
  companyProfile: { en: "Industrial valves manufacturer." },
  contact: { email: "sales@motion-test.example.com", addresses: [] },
  trustSignals: {
    certifications: [],
    partnerBrands: [],
    clientRegions: [],
    caseStudies: [],
  },
  categories: [],
  products: [],
  faqs: [],
} as unknown as EnterpriseDossier;

describe("Motion 按需引入与懒加载导出门禁", () => {
  it("纯 CSS 悬停/默认 subtle 站点不引入 motion 依赖，且使用零依赖直通桩", () => {
    const site = makeFixtureSite();
    expect(siteUsesMotionRuntime(site)).toBe(false);

    const files = buildStandaloneSiteFiles({
      site,
      dossier: FIXTURE_DOSSIER,
      robotsTxt: "User-agent: *\nAllow: /\n",
      sitemapXml: "<urlset></urlset>",
      llmsTxt: "# Motion Test\n",
      specsCatalogJson: "{}",
      rssXml: "<rss></rss>",
    });

    const pkgFile = files.find((f) => f.relativePath === "package.json");
    expect(pkgFile).toBeDefined();
    const pkg = JSON.parse(pkgFile!.content) as { dependencies: Record<string, string> };
    expect(pkg.dependencies.motion).toBeUndefined();

    expect(files.some((f) => f.relativePath === "src/components/motion-features.ts")).toBe(
      false
    );
    const stub = files.find((f) => f.relativePath === "src/components/MotionRevealClient.tsx");
    expect(stub?.content).not.toContain('from "motion/');
  });

  it("仅首屏 Hero 误配 motion.enter 时仍不触发 JS 动效打包（保护 LCP）", () => {
    const site = makeFixtureSite();
    site.pages[0].blocks[0].presentation = {
      motion: { enter: "fade-up" },
    };
    expect(siteUsesMotionRuntime(site)).toBe(false);
  });

  it("启用 editorial 档位或非首屏区块 enter 动效时按需注入 motion 与异步 LazyMotion 分包", () => {
    const site = makeFixtureSite();
    site.pages[0].blocks[1].presentation = {
      motion: { enter: "fade-up", hover: "lift" },
    };
    expect(siteUsesMotionRuntime(site)).toBe(true);

    const files = buildStandaloneSiteFiles({
      site,
      dossier: FIXTURE_DOSSIER,
      robotsTxt: "User-agent: *\nAllow: /\n",
      sitemapXml: "<urlset></urlset>",
      llmsTxt: "# Motion Test\n",
      specsCatalogJson: "{}",
      rssXml: "<rss></rss>",
    });

    const pkgFile = files.find((f) => f.relativePath === "package.json");
    const pkg = JSON.parse(pkgFile!.content) as { dependencies: Record<string, string> };
    expect(pkg.dependencies.motion).toBeTruthy();

    const featuresFile = files.find(
      (f) => f.relativePath === "src/components/motion-features.ts"
    );
    expect(featuresFile?.content).toContain("domAnimation");

    const clientFile = files.find(
      (f) => f.relativePath === "src/components/MotionRevealClient.tsx"
    );
    expect(clientFile?.content).toContain("LazyMotion");
    expect(clientFile?.content).toContain('import("./motion-features")');
    expect(clientFile?.content).toContain('reducedMotion="user"');
  });
});
