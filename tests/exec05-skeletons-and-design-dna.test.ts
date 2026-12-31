/**
 * @file EXEC-05 离线 6 大 B2B 行业骨架库、Playwright 渲染态 DESIGN.md 提取与合规回退单测
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DesignTokensSchema,
  EnterpriseDossierSchema,
  SkeletonLibrarySchema,
  type DesignTokens,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import {
  B2B_INDUSTRY_VERTICALS,
  HOME_SKELETON_BODY_BLOCKS,
  buildStaticDesignDna,
  calibrateDesignTokensWcagAA,
  contrastRatioHex,
  detectBotChallengeSignal,
  discoverSystemBrowserExecutable,
  extractReferenceDesignDna,
  fuseSkeletonCandidates,
  hexToOklch,
  loadOfflineDesignPresetMarkdown,
  loadOfflineSkeletonLibrary,
  resolveB2bIndustryVertical,
  retrieveOfflineIndustrySkeletons,
  retrieveSkeletonSamples,
  sampleIndustryVertical,
  skeletonFeatures,
  type B2bIndustryVertical,
  type SkeletonFeatures,
} from "@siteforge/ingestor";
import { collectSkeletonSamples, readSkeletonLibrary } from "../apps/platform/src/lib/skeleton-library";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const SKELETON_LIBRARY_PATH = join(REPO_ROOT, "apps", "platform", "data", "skeleton-library.json");
const PRESETS_DIR = join(REPO_ROOT, "apps", "platform", "data", "design-presets");

const FORBIDDEN_REFERENCE_BRAND_PATTERNS: ReadonlyArray<RegExp> = [
  /\bcanva\b/i,
  /\bhubspot\b/i,
  /\bzapier\b/i,
  /\blinear\.app\b/i,
  /\bstripe\b/i,
  /\bvercel\b/i,
  /\bcloudflare\b/i,
  /\batlassian\b/i,
  /\bahrefs\b/i,
  /\bshopify\b/i,
  /\bnotion\b/i,
  /\bfigma\b/i,
  /\bastro\.build\b/i,
  /\btailwindcss\b/i,
  /\bbasecamp\b/i,
  /\bkeyence\b/i,
  /\bboschrexroth\b/i,
  /\bglobal\.abb\b/i,
];

const ALL_AVAILABLE_BLOCKS = [
  "HeroMetricsBlock",
  ...HOME_SKELETON_BODY_BLOCKS,
  "RfqInquiryFormBlock",
];

/** 构造用于测试的最小行业骨架特征。 */
function verticalFeatures(vertical: B2bIndustryVertical, extra: Partial<SkeletonFeatures> = {}): SkeletonFeatures {
  const industryMap: Record<B2bIndustryVertical, string> = {
    "industrial-sensors": "components",
    "valves-fluid-heavy": "industrial",
    "optics-semiconductor": "components",
    "medical-cleanroom": "industrial",
    "apparel-odm": "apparel",
    "new-energy-power": "industrial",
  };
  return {
    industry: industryMap[vertical],
    subVertical: vertical,
    vertical,
    categories: 3,
    products: 10,
    photoRatio: vertical === "apparel-odm" ? 0.9 : 0.6,
    specRatio: vertical === "apparel-odm" ? 0.3 : 0.9,
    available: ALL_AVAILABLE_BLOCKS,
    ...extra,
  };
}

/** 构造带指定子行业信号的最小合法企业档案。 */
function sampleDossier(tenantId: string, industry: "industrial" | "apparel" | "components", subVertical: string, productTitle: string): EnterpriseDossier {
  return EnterpriseDossierSchema.parse({
    tenantId,
    industry,
    subVertical,
    brandName: { en: "Test Brand", zh: "测试品牌" },
    legalName: "Test Manufacturing Co., Ltd.",
    locales: ["en"],
    defaultLocale: "en",
    domain: `https://${tenantId}.example.invalid`,
    contact: { email: "sales@example.invalid", phone: "+1-555-0100", addresses: [] },
    trustSignals: { certifications: ["ISO 9001"], factoryMetrics: [], clientRegions: ["EU"] },
    categories: [
      { slug: "series-a", names: { en: "Series A" } },
      { slug: "series-b", names: { en: "Series B" } },
    ],
    products: [
      {
        slug: "model-1",
        sku: "M-01",
        categorySlug: "series-a",
        names: { en: productTitle },
        summaries: { en: "Verified B2B specification unit." },
        specs: [
          { key: "rating", label: { en: "Rating" }, value: "100", unit: "mm", verifiedSource: "datasheet.pdf#p1" },
        ],
        applications: [subVertical],
        mediaAssets: [{ path: "/media/m1.webp", alt: { en: productTitle }, width: 1200, height: 900, isHero: false }],
        faqs: [],
      },
    ],
  });
}

describe("EXEC-05 离线 6 大 B2B 垂直行业骨架库（24 套）", () => {
  it("通过 SkeletonLibrarySchema 校验，覆盖 6 大行业 × 4 套互异骨架且 100% status=ok", () => {
    const raw = JSON.parse(readFileSync(SKELETON_LIBRARY_PATH, "utf8")) as unknown;
    const contractParsed = SkeletonLibrarySchema.safeParse(raw);
    expect(contractParsed.success).toBe(true);

    const library = loadOfflineSkeletonLibrary(SKELETON_LIBRARY_PATH);
    expect(library.offline_ready).toBe(true);
    expect(library.samples).toHaveLength(24);
    expect(library.industries).toEqual([...B2B_INDUSTRY_VERTICALS]);

    const rawText = JSON.stringify(library);
    for (const forbidden of FORBIDDEN_REFERENCE_BRAND_PATTERNS) {
      expect(rawText).not.toMatch(forbidden);
    }

    for (const vertical of B2B_INDUSTRY_VERTICALS) {
      const group = library.samples.filter((s) => s.industry === vertical && s.dimension === vertical);
      expect(group).toHaveLength(4);

      const blockSignatures = new Set(group.map((s) => s.blocks.join("|")));
      const heroVariants = new Set(group.map((s) => s.hero_variant));
      expect(blockSignatures.size).toBe(4);
      expect(heroVariants.size).toBe(4);

      for (const sample of group) {
        expect(sample.status).toBe("ok");
        expect(sample.source).toBe("catalog");
        expect(sample.offline_verified).toBe(true);
        expect(sample.offline_ready).toBe(true);
        expect([
          "split",
          "centered",
          "banner",
          "editorial-fullbleed",
          "bento-showcase",
          "industrial-spec",
          "catalog-search",
          "inline-rfq",
          "tabbed-category",
          "carousel-fullbleed",
          "carousel-thumbs",
          "oem-dual-track",
        ]).toContain(sample.hero_variant);
        expect(sample.blocks[0]).toBe("HeroMetricsBlock");
        expect(sample.blocks.at(-1)).toBe("RfqInquiryFormBlock");
        expect(sample.section_genes).toHaveLength(sample.blocks.length);
        expect(sample.section_genes.map((g) => g.block)).toEqual(sample.blocks);
        expect(existsSync(join(REPO_ROOT, sample.design_preset))).toBe(true);

        // 核验 W3C DTCG 语义令牌（OKLCH 精度 + WCAG AA 对比度门槛）
        const colors = sample.dtcg_tokens.color;
        for (const token of Object.values(colors)) {
          expect(token.$type).toBe("color");
          expect(token.$value).toMatch(/^oklch\(\d+\.\d{4} \d+\.\d{4} \d+\.\d\)$/);
          expect(token.$value).toBe(hexToOklch(token.$extensions.siteforge.hex));
        }
        const surfaceHex = colors.surface.$extensions.siteforge.hex;
        const canvasHex = colors.canvas.$extensions.siteforge.hex;
        expect(contrastRatioHex(colors.primary.$extensions.siteforge.hex, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatioHex(colors.accent.$extensions.siteforge.hex, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatioHex(colors.accent.$extensions.siteforge.hex, surfaceHex)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatioHex(colors.accent.$extensions.siteforge.hex, canvasHex)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatioHex(colors.ink.$extensions.siteforge.hex, surfaceHex)).toBeGreaterThanOrEqual(7.0);
        expect(contrastRatioHex(colors.mutedInk.$extensions.siteforge.hex, canvasHex)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("6 份离线行业 DESIGN.md 预设均存在、严格少于 200 行且零参考站品牌文案", () => {
    for (const vertical of B2B_INDUSTRY_VERTICALS) {
      const presetPath = join(PRESETS_DIR, `${vertical}.design.md`);
      expect(existsSync(presetPath)).toBe(true);
      const md = loadOfflineDesignPresetMarkdown(vertical, PRESETS_DIR);
      const lineCount = md.split(/\r?\n/).length;
      expect(lineCount).toBeGreaterThan(40);
      expect(lineCount).toBeLessThan(200);
      expect(md).toContain("oklch(");
      expect(md).toContain("WCAG");
      expect(md.toLowerCase()).toContain("anti-slop");
      for (const forbidden of FORBIDDEN_REFERENCE_BRAND_PATTERNS) {
        expect(md).not.toMatch(forbidden);
      }
    }
  });

  it("6 大行业均以 100% 离线确定性命中本行业 4 套骨架，且建站零外网补充抓取", async () => {
    const platformLib = readSkeletonLibrary(SKELETON_LIBRARY_PATH);
    expect(platformLib.samples).toHaveLength(24);
    const fetchSpy = vi.fn(async () => ({ html: "", css: [] }));

    for (const vertical of B2B_INDUSTRY_VERTICALS) {
      const feat = verticalFeatures(vertical);
      const first = retrieveOfflineIndustrySkeletons(feat, { libraryPath: SKELETON_LIBRARY_PATH, limit: 8 });
      const second = retrieveOfflineIndustrySkeletons(feat, { libraryPath: SKELETON_LIBRARY_PATH, limit: 8 });
      expect(first.vertical).toBe(vertical);
      expect(first.hitRate).toBe(1);
      expect(first.exactIndustryHits).toBe(4);
      expect(first.matched.map((s) => s.id)).toEqual(second.matched.map((s) => s.id));
      expect(first.matched.slice(0, 4).every((s) => sampleIndustryVertical(s) === vertical)).toBe(true);

      // 通过 SkeletonLibrarySchema 解析后的样本集合仍保持行业对齐排前 4 且不触发外网抓取
      const rankedFromContract = retrieveSkeletonSamples(platformLib.samples, feat, 8);
      expect(rankedFromContract.slice(0, 4).every((s) => sampleIndustryVertical(s) === vertical)).toBe(true);

      const collected = await collectSkeletonSamples(feat, { fetchPage: fetchSpy, file: SKELETON_LIBRARY_PATH });
      expect(collected.liveSamples).toBe(0);
      expect(collected.librarySamples).toBeGreaterThanOrEqual(5);
      expect(collected.samples.slice(0, 4).every((s) => sampleIndustryVertical(s) === vertical)).toBe(true);

      const { candidates } = fuseSkeletonCandidates(collected.samples, feat);
      expect(candidates.length).toBeGreaterThanOrEqual(2);
      expect(candidates.length).toBeLessThanOrEqual(3);
      for (const candidate of candidates) {
        expect(candidate.home[0]).toBe("HeroMetricsBlock");
        expect(candidate.home.at(-1)).toBe("RfqInquiryFormBlock");
      }
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("能从企业档案关键词确定性推导 6 大垂直行业", () => {
    expect(skeletonFeatures(sampleDossier("s1", "components", "photoelectric-sensors", "Laser Photoelectric Switch"), ALL_AVAILABLE_BLOCKS).vertical).toBe("industrial-sensors");
    expect(skeletonFeatures(sampleDossier("s2", "industrial", "valves-fluid", "API 6D Forged Ball Valve"), ALL_AVAILABLE_BLOCKS).vertical).toBe("valves-fluid-heavy");
    expect(skeletonFeatures(sampleDossier("s3", "components", "wafer-optics", "UV Interferometer Lens"), ALL_AVAILABLE_BLOCKS).vertical).toBe("optics-semiconductor");
    expect(skeletonFeatures(sampleDossier("s4", "industrial", "sterile-gmp", "ISO 13485 HEPA Cleanroom Unit"), ALL_AVAILABLE_BLOCKS).vertical).toBe("medical-cleanroom");
    expect(skeletonFeatures(sampleDossier("s5", "apparel", "knitwear-odm", "Merino Wool Knit Cardigan"), ALL_AVAILABLE_BLOCKS).vertical).toBe("apparel-odm");
    expect(skeletonFeatures(sampleDossier("s6", "industrial", "utility-bess", "5MWh Liquid Cooled Energy Storage"), ALL_AVAILABLE_BLOCKS).vertical).toBe("new-energy-power");
    expect(resolveB2bIndustryVertical("new-energy-power")).toBe("new-energy-power");
  });
});

describe("EXEC-05 WCAG AA 自动对比度校准与反爬探测", () => {
  it("浅底低对比度黄/浅蓝/浅灰令牌被自动加深至 WCAG AA/AAA", () => {
    const poorTokens: DesignTokens = {
      primaryColor: "#93C5FD",
      accentColor: "#FFE600",
      surfaceColor: "#FFFFFF",
      neutralPalette: "slate",
      headingFont: "Inter",
      bodyFont: "Inter",
      textColor: "#94A3B8",
      radius: "soft",
      headerStyle: "light",
      heroVariant: "split",
      cardStyle: "bordered",
    };
    const { tokens, report } = calibrateDesignTokensWcagAA(poorTokens);
    expect(report.aaCompliant).toBe(true);
    expect(report.primaryOnWhiteRatio).toBeGreaterThanOrEqual(4.5);
    expect(report.accentOnWhiteRatio).toBeGreaterThanOrEqual(4.5);
    expect(report.inkOnSurfaceRatio).toBeGreaterThanOrEqual(7.0);
    expect(report.adjustments.length).toBeGreaterThanOrEqual(3);
    expect(DesignTokensSchema.safeParse(tokens).success).toBe(true);
  });

  it("深色表面搭配暗色正文时自动提亮至高对比浅墨色", () => {
    const darkPoor: DesignTokens = {
      primaryColor: "#38BDF8",
      accentColor: "#FACC15",
      surfaceColor: "#0B1120",
      neutralPalette: "slate",
      headingFont: "Sora",
      bodyFont: "Inter",
      textColor: "#1E293B",
      radius: "soft",
      headerStyle: "dark",
      heroVariant: "split",
      cardStyle: "bordered",
    };
    const { report } = calibrateDesignTokensWcagAA(darkPoor);
    expect(report.aaCompliant).toBe(true);
    expect(report.inkOnSurfaceRatio).toBeGreaterThanOrEqual(7.0);
    expect(report.primaryOnWhiteRatio).toBeGreaterThanOrEqual(4.5);
    expect(report.accentOnWhiteRatio).toBeGreaterThanOrEqual(4.5);
  });

  it("准确识别 403、Cloudflare Turnstile、Akamai 与 CAPTCHA 拦截信号", () => {
    expect(detectBotChallengeSignal({ status: 403 })).toMatchObject({ blocked: true, reason: "http-403" });
    expect(detectBotChallengeSignal({ status: 200, headers: { "cf-mitigated": "challenge" } })).toMatchObject({
      blocked: true,
      reason: "bot-challenge",
    });
    expect(detectBotChallengeSignal({ status: 200, hasTurnstileIframe: true })).toMatchObject({
      blocked: true,
      reason: "captcha",
    });
    expect(
      detectBotChallengeSignal({
        status: 200,
        title: "Just a moment...",
        bodySample: "Checking your browser before accessing. Verify you are human.",
      })
    ).toMatchObject({ blocked: true, reason: "captcha" });
    expect(
      detectBotChallengeSignal({
        status: 200,
        title: "Access Denied",
        bodySample: "You don't have permission to access this server. Reference #18.2a3f.akamai",
      })
    ).toMatchObject({ blocked: true, reason: "bot-challenge" });
    expect(detectBotChallengeSignal({ status: 200, title: "Industrial Valves", bodySample: "Pressure class PN40" })).toEqual({
      blocked: false,
    });
  });

  it("浏览器不可用时回退静态 HTML/CSS 路径且零参考文案泄漏", async () => {
    const html = `<!doctype html><html><head><style>
      body{background:#fffdf9;color:#1c1917;font-family:'Playfair Display',serif}
      .btn-primary{background:#facc15;color:#111;border-radius:14px}
      .card{border:1px solid #e2d9ce;border-radius:14px}
    </style></head><body>
      <section class="hero"><h1>CANARY_STATIC_BRAND_SLOGAN_771</h1><a class="btn-primary" href="/rfq">RIVAL_SECRET_CTA</a></section>
    </body></html>`;
    const result = await extractReferenceDesignDna("https://offline-static.example.invalid/", {
      industry: "apparel-odm",
      disableBrowser: true,
      staticFallbackHtml: html,
      presetsDir: PRESETS_DIR,
    });
    expect(result.sourceMode).toBe("static-html-css");
    expect(result.fallbackTriggered).toBe(false);
    expect(result.designJson.wcagReport.aaCompliant).toBe(true);
    expect(result.designJson.wcagReport.accentOnWhiteRatio).toBeGreaterThanOrEqual(4.5);
    expect(result.designMarkdown.split(/\r?\n/).length).toBeLessThan(200);
    expect(JSON.stringify(result.designJson)).not.toMatch(/CANARY_STATIC_BRAND_SLOGAN_771|RIVAL_SECRET_CTA/);
    expect(result.designMarkdown).not.toMatch(/CANARY_STATIC_BRAND_SLOGAN_771|RIVAL_SECRET_CTA/);

    const directStatic = buildStaticDesignDna(html, [], "apparel-odm");
    expect(directStatic.designJson.designTokens.radius).toBe("round");
  });
});

describe("EXEC-05 Playwright 渲染态 getComputedStyle 提取与 403/反爬/超时干净回退", () => {
  const CANARY_STRINGS = [
    "CANARY_RIVAL_HEADLINE_9941",
    "SECRET_MARKETING_PROMISE_8820",
    "PROPRIETARY_COMPANY_COPYRIGHT_5512",
  ];
  let baseUrl = "";
  let closeServer: (() => Promise<void>) | null = null;
  const openSlowTimers = new Set<ReturnType<typeof setTimeout>>();

  beforeAll(async () => {
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const path = req.url ?? "/";
      if (path === "/styled-split") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${CANARY_STRINGS[0]}</title>
  <style>
    body { margin: 0; background: #F4F6FA; color: #334155; font-family: "Inter", sans-serif; font-size: 17px; line-height: 28px; }
    header { background: #0B1120; color: #FFFFFF; height: 72px; display: flex; align-items: center; padding: 0 32px; }
    .hero { display: flex; align-items: center; justify-content: space-between; width: 1200px; margin: 0 auto; padding: 64px 0; min-height: 540px; }
    .hero-copy { width: 540px; }
    .hero-media { width: 580px; height: 420px; display: block; background: #1E293B; }
    h1 { font-family: "Sora", sans-serif; font-size: 52px; line-height: 58px; font-weight: 700; margin: 0 0 16px; }
    h2 { font-family: "Sora", sans-serif; font-size: 34px; line-height: 42px; font-weight: 600; }
    .cta-btn { display: inline-block; background: #FFE033; color: #111827; border-radius: 10px; padding: 14px 28px; text-decoration: none; }
    .card { background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 10px; padding: 24px; width: 320px; }
  </style>
</head>
<body>
  <header><span>${CANARY_STRINGS[2]}</span></header>
  <main>
    <section class="hero">
      <div class="hero-copy">
        <h1>${CANARY_STRINGS[0]}</h1>
        <p>${CANARY_STRINGS[1]} Precision metrology specifications for industrial automation buyers.</p>
        <a class="cta-btn" href="#rfq">Request Quote</a>
      </div>
      <svg class="hero-media" viewBox="0 0 580 420" width="580" height="420"><rect width="580" height="420" fill="#1E293B" /></svg>
    </section>
    <section style="background:#FFFFFF;padding:48px;">
      <h2>${CANARY_STRINGS[1]}</h2>
      <div class="card"><p>Engineering card detail text.</p></div>
    </section>
  </main>
</body>
</html>`);
        return;
      }

      if (path === "/forbidden-403") {
        res.writeHead(403, {
          "content-type": "text/html; charset=utf-8",
          server: "cloudflare",
          "cf-mitigated": "challenge",
        });
        res.end("<html><title>Attention Required!</title><body>Access Denied</body></html>");
        return;
      }

      if (path === "/turnstile-captcha") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><html><head><title>Just a moment...</title></head>
          <body><div class="cf-turnstile"></div><p>Verify you are human to continue.</p></body></html>`);
        return;
      }

      if (path === "/slow-timeout") {
        const timer = setTimeout(() => {
          openSlowTimers.delete(timer);
          if (!res.writableEnded) {
            res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            res.end("<html><body>Too late</body></html>");
          }
        }, 8_000);
        openSlowTimers.add(timer);
        req.on("close", () => {
          clearTimeout(timer);
          openSlowTimers.delete(timer);
        });
        return;
      }

      res.writeHead(404);
      res.end("Not Found");
    });

    await new Promise<void>((resolveReady) => {
      server.listen(0, "127.0.0.1", () => resolveReady());
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind local test server");
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolveClose) => {
        for (const timer of openSlowTimers) clearTimeout(timer);
        openSlowTimers.clear();
        server.close(() => resolveClose());
      });
  });

  afterAll(async () => {
    await closeServer?.();
  });

  it("真实 Playwright 提取 getComputedStyle 色彩/排版/圆角/首屏分栏，自动校准 WCAG AA 且零参考文案泄漏", async () => {
    const browserPath = discoverSystemBrowserExecutable();
    expect(browserPath).not.toBeNull();

    const result = await extractReferenceDesignDna(`${baseUrl}/styled-split`, {
      industry: "optics-semiconductor",
      timeoutMs: 5_000,
      presetsDir: PRESETS_DIR,
    });

    expect(result.sourceMode).toBe("playwright-computed");
    expect(result.fallbackTriggered).toBe(false);
    expect(result.industryVertical).toBe("optics-semiconductor");

    // 真实渲染计算排版与圆角
    expect(result.designJson.typographyMetrics.h1.fontSizePx).toBe(52);
    expect(result.designJson.typographyMetrics.h2.fontSizePx).toBe(34);
    expect(result.designJson.typographyMetrics.body.fontSizePx).toBe(17);
    expect(result.designJson.radiusMetrics.buttonRadiusPx).toBe(10);
    expect(result.designJson.radiusMetrics.cardRadiusPx).toBe(10);

    // 首屏左右分栏几何
    expect(result.designJson.heroGeometry.layout).toBe("split");
    expect(result.designJson.heroGeometry.leftPercent).toBeGreaterThanOrEqual(35);
    expect(result.designJson.heroGeometry.leftPercent).toBeLessThanOrEqual(65);
    expect(result.designJson.heroGeometry.leftPercent + result.designJson.heroGeometry.rightPercent).toBe(100);

    // 原始低对比黄按钮 #FFE033 被自动加深至满足 WCAG AA >= 4.5:1
    expect(result.designJson.designTokens.primaryColor).toBe("#0B1120");
    expect(result.designJson.designTokens.accentColor).not.toBe("#FFE033");
    expect(result.designJson.wcagReport.aaCompliant).toBe(true);
    expect(result.designJson.wcagReport.accentOnWhiteRatio).toBeGreaterThanOrEqual(4.5);
    expect(result.designJson.wcagReport.inkOnSurfaceRatio).toBeGreaterThanOrEqual(7.0);
    expect(result.designJson.wcagReport.adjustments.length).toBeGreaterThan(0);
    expect(DesignTokensSchema.safeParse(result.designJson.designTokens).success).toBe(true);

    // DESIGN.md 精简少于 200 行且零参考站金丝雀文案泄漏
    expect(result.designMarkdown.split(/\r?\n/).length).toBeLessThan(200);
    const jsonBlob = JSON.stringify(result.designJson);
    for (const canary of CANARY_STRINGS) {
      expect(jsonBlob).not.toContain(canary);
      expect(result.designMarkdown).not.toContain(canary);
    }
  }, 15_000);

  it("遇到 HTTP 403 / 反爬网关立即中止并干净降级为对应行业离线 DESIGN.md", async () => {
    const result = await extractReferenceDesignDna(`${baseUrl}/forbidden-403`, {
      industry: "valves-fluid-heavy",
      timeoutMs: 5_000,
      presetsDir: PRESETS_DIR,
    });
    expect(result.sourceMode).toBe("offline-preset");
    expect(result.fallbackTriggered).toBe(true);
    expect(["http-403", "bot-challenge"]).toContain(result.fallbackReason);
    expect(result.industryVertical).toBe("valves-fluid-heavy");
    expect(result.elapsedMs).toBeLessThan(5_000);
    expect(result.designJson.designTokens.primaryColor).toBe("#102C3C");
    expect(result.designMarkdown).toContain("valves-fluid-heavy");
    expect(result.designMarkdown.split(/\r?\n/).length).toBeLessThan(200);
  }, 15_000);

  it("遇到 Cloudflare Turnstile / CAPTCHA 页面立即停止不绕过并回退离线行业预设", async () => {
    const result = await extractReferenceDesignDna(`${baseUrl}/turnstile-captcha`, {
      industry: "medical-cleanroom",
      timeoutMs: 5_000,
      presetsDir: PRESETS_DIR,
    });
    expect(result.sourceMode).toBe("offline-preset");
    expect(result.fallbackTriggered).toBe(true);
    expect(result.fallbackReason).toBe("captcha");
    expect(result.industryVertical).toBe("medical-cleanroom");
    expect(result.elapsedMs).toBeLessThan(5_000);
    expect(result.designJson.designTokens.primaryColor).toBe("#0C4A52");
    expect(result.designMarkdown).toContain("medical-cleanroom");
  }, 15_000);

  it("导航超时（5s 熔断上限）干净降级为对应行业离线 DESIGN.md", async () => {
    const result = await extractReferenceDesignDna(`${baseUrl}/slow-timeout`, {
      industry: "new-energy-power",
      timeoutMs: 1_800,
      presetsDir: PRESETS_DIR,
    });
    expect(result.sourceMode).toBe("offline-preset");
    expect(result.fallbackTriggered).toBe(true);
    expect(result.fallbackReason).toBe("timeout");
    expect(result.industryVertical).toBe("new-energy-power");
    expect(result.elapsedMs).toBeLessThan(5_000);
    expect(result.designJson.designTokens.primaryColor).toBe("#063729");
    expect(result.designMarkdown).toContain("new-energy-power");
  }, 15_000);
});

describe("EXEC-05 .gitignore /bench/ 锚定修复", () => {
  it("根 .gitignore 已将 bench/ 锚定为 /bench/ 以允许跟踪 tools/bench/*", () => {
    const lines = readFileSync(join(REPO_ROOT, ".gitignore"), "utf8").split(/\r?\n/);
    expect(lines).toContain("/bench/");
    expect(lines).not.toContain("bench/");
  });
});
