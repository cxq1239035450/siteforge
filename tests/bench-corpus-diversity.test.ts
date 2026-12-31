import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EnterpriseDossierSchema,
  type CompiledTenantSite,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { parseColor } from "../tools/bench/color.ts";
import {
  applyBenchBlueprintOverrides,
  buildSyntheticPngBuffer,
  evaluateCrossSiteDiversity,
  extractSiteLayoutSignature,
  loadAxeCoreSource,
  loadBenchmarkSources,
  loadCorpusDossier,
  loadOfflineCorpusManifest,
  normalizedEditDistance,
  oklchDistance,
  rgbToOklch,
  scoreWcagAudit,
  selectBenchmarkRoutes,
  type DiversitySiteInput,
} from "../tools/bench/common.ts";
import { pagesOf } from "../tools/bench/runtime.ts";

const ROOT = resolve(import.meta.dirname, "..");
const EXPECTED_CORPUS_IDS = [
  "industrial-valve",
  "optical-sensor",
  "apparel-odm",
  "cleanroom-medical",
] as const;

/** 构造编译后的 4 套离线基准站点，复用真实的 Ingestor + Generator 链路。 */
function compileAllOfflineCorpusSites(): Array<{
  id: string;
  dossier: EnterpriseDossier;
  site: CompiledTenantSite;
}> {
  const { mode, sources } = loadBenchmarkSources(ROOT, { forceOffline: true });
  expect(mode).toBe("offline-corpus");
  const ingestor = new IngestorEngine();
  const generator = new SiteGeneratorEngine();

  return sources.map((source) => {
    const analyzed = ingestor.analyzeHtmlToBlueprint(source.html, {
      sourceUrl: source.finalUrl,
      cssTexts: source.cssTexts,
    });
    const blueprint = applyBenchBlueprintOverrides(
      analyzed.blueprint,
      source.designTokenOverrides
    );
    const site = generator.compileSiteManifest(source.dossier, blueprint);
    return { id: source.id, dossier: source.dossier, site };
  });
}

describe("EXEC-01: Offline benchmark corpus dossiers & manifest", () => {
  it("validates all 4 sanitized offline dossiers against EnterpriseDossierSchema", () => {
    const manifest = loadOfflineCorpusManifest(ROOT);
    const ids = manifest.sites.map((s) => s.id);
    expect(ids).toEqual([...EXPECTED_CORPUS_IDS]);

    const dossiers = new Map<string, EnterpriseDossier>();
    for (const entry of manifest.sites) {
      const dossier = loadCorpusDossier(ROOT, entry);
      const reparsed = EnterpriseDossierSchema.parse(dossier);
      expect(reparsed.tenantId).toBe(entry.id);
      expect(reparsed.domain).toMatch(/\.example\.invalid$/);
      expect(reparsed.contact.email).toMatch(/@[a-z0-9-]+\.example\.invalid$/);
      expect(reparsed.categories.length).toBeGreaterThanOrEqual(2);
      expect(reparsed.products.length).toBeGreaterThanOrEqual(3);
      for (const product of reparsed.products) {
        expect(product.specs.length).toBeGreaterThanOrEqual(3);
        expect(product.faqs.length).toBeGreaterThanOrEqual(1);
      }
      dossiers.set(entry.id, reparsed);
    }

    // 1. 多图工业品：具备多张主图、厂房图与产品实拍
    const valve = dossiers.get("industrial-valve")!;
    expect(valve.industry).toBe("industrial");
    const valveTotalMedia =
      (valve.heroMedia ? 1 : 0) +
      (valve.factoryMedia?.length ?? 0) +
      valve.products.reduce((n, p) => n + p.mediaAssets.length, 0);
    expect(valveTotalMedia).toBeGreaterThanOrEqual(7);

    // 2. 少图传感器：保留至少 2 款无图参数型产品，验证少图场景鲁棒性
    const optics = dossiers.get("optical-sensor")!;
    expect(optics.industry).toBe("components");
    expect(optics.products.filter((p) => p.mediaAssets.length === 0).length).toBeGreaterThanOrEqual(2);

    // 3. 服装 ODM：industry=apparel 且每款具备定性服装属性（面料/工艺/版型）
    const apparel = dossiers.get("apparel-odm")!;
    expect(apparel.industry).toBe("apparel");
    expect(apparel.products.every((p) => (p.attributes?.length ?? 0) >= 2)).toBe(true);

    // 4. 医疗洁净设备：具备 ISO 13485 / GMP 合规资质与洁净室案例
    const medical = dossiers.get("cleanroom-medical")!;
    expect(medical.subVertical).toBe("cleanroom-medical");
    expect(medical.trustSignals.certifications.some((c) => /ISO 13485/i.test(c))).toBe(true);
    expect((medical.caseStudies?.length ?? 0)).toBeGreaterThanOrEqual(1);
  });

  it("falls back cleanly to offline corpus when bench/sites.json is absent and compiles with zero SEO/GEO blockers", () => {
    const { mode, sources } = loadBenchmarkSources(ROOT);
    if (!existsSync(join(ROOT, "bench", "sites.json"))) {
      expect(mode).toBe("offline-corpus");
    }
    expect(sources.length).toBeGreaterThanOrEqual(4);

    const compiled = compileAllOfflineCorpusSites();
    const auditor = new SeoGeoAuditor();
    for (const { id, site } of compiled) {
      const report = auditor.auditCompiledSite(site);
      expect(report.confirmedBlockers, `${id} should have 0 SEO/GEO blockers`).toHaveLength(0);
      expect(report.overallScore, `${id} SEO/GEO score`).toBeGreaterThanOrEqual(80);
    }
  });
});

describe("EXEC-01: Runtime page sampling (product-detail + category/about/contact)", () => {
  it("selects home, category-index, product-detail, about, and contact on all 4 compiled sites", () => {
    const compiled = compileAllOfflineCorpusSites();
    for (const { id, site } of compiled) {
      const selected = selectBenchmarkRoutes(site);
      expect(selected[0]?.pageType, `${id} first route must be home for throttled LCP`).toBe("home");
      const types = new Set(selected.map((s) => s.pageType));
      expect(types.has("category-index"), `${id} missing category-index`).toBe(true);
      expect(types.has("product-detail"), `${id} missing product-detail`).toBe(true);
      expect(types.has("about"), `${id} missing about`).toBe(true);
      expect(types.has("contact"), `${id} missing contact`).toBe(true);

      const urls = pagesOf(site, `bench-${id}`, "http://127.0.0.1:3199");
      const detailEntry = urls.find((u) => u.pageType === "product-detail");
      expect(detailEntry?.url).toMatch(
        new RegExp(`^http://127\\.0\\.0\\.1:3199/sites/bench-${id}/en/products/[a-z0-9-]+$`)
      );
    }
  });

  it("picks product-detail even when navigation omits product routes and deduplicates hash anchors", () => {
    const compiled = compileAllOfflineCorpusSites()[0]!;
    const strippedNavSite: CompiledTenantSite = {
      ...compiled.site,
      navigation: {
        en: [
          { label: "Home", href: "/en" },
          { label: "Catalog Anchor", href: "/en#catalog" },
        ],
      },
    };
    const selected = selectBenchmarkRoutes(strippedNavSite);
    expect(selected.some((s) => s.pageType === "product-detail")).toBe(true);
    expect(selected.some((s) => s.pageType === "category-index")).toBe(true);
    expect(selected.some((s) => s.pageType === "about")).toBe(true);
    expect(selected.some((s) => s.pageType === "contact")).toBe(true);
    expect(selected.some((s) => s.route.includes("#"))).toBe(false);
  });
});

describe("EXEC-01: Cross-site OKLCH color & structural layout diversity gate", () => {
  it("computes accurate OKLCH distances and Levenshtein layout edit distances", () => {
    const navy = parseColor("#10375C")!;
    const nearNavy = parseColor("#133B61")!;
    const burgundy = parseColor("#8B2635")!;
    const teal = parseColor("#0F6B5E")!;

    expect(rgbToOklch(navy).L).toBeGreaterThan(0.2);
    expect(rgbToOklch(navy).L).toBeLessThan(0.5);
    expect(oklchDistance(navy, navy).distance).toBe(0);
    expect(oklchDistance(navy, nearNavy).distance).toBeLessThan(0.03);
    expect(oklchDistance(navy, burgundy).distance).toBeGreaterThan(0.15);
    expect(oklchDistance(navy, teal).distance).toBeGreaterThan(0.1);

    expect(normalizedEditDistance(["A", "B", "C"], ["A", "B", "C"])).toBe(0);
    expect(normalizedEditDistance(["A", "B", "C"], ["D", "E", "F"])).toBe(1);
    expect(normalizedEditDistance(["A", "B", "C", "D"], ["A", "C", "B", "E"])).toBeGreaterThan(0.4);
  });

  it("passes cross-site diversity gate across all 4 compiled offline corpus sites with 0 alerts", () => {
    const compiled = compileAllOfflineCorpusSites();
    const inputs = compiled.map(({ site }) => extractSiteLayoutSignature(site));
    const report = evaluateCrossSiteDiversity(inputs);

    expect(report.applicable).toBe(true);
    expect(report.siteCount).toBe(4);
    expect(report.pairCount).toBe(6);
    expect(report.uniquePrimaryClusters).toBe(4);
    expect(report.minOklchDistance).toBeGreaterThanOrEqual(0.08);
    expect(report.minSignatureDistance).toBeGreaterThanOrEqual(0.3);
    expect(report.alerts).toHaveLength(0);
    expect(report.penaltyPoints).toBe(0);
    expect(report.score).toBeGreaterThanOrEqual(0.75);
  });

  it("detects template sameness and deducts penalty points when sites share #102C3C and identical layout", () => {
    const clonedLayout = [
      "HeroMetricsBlock",
      "FeatureHighlightsBlock",
      "CategoryMatrixBlock",
      "ProductSpecTableBlock",
      "FactoryProofGalleryBlock",
      "BuyerFaqAccordionBlock",
      "RfqInquiryFormBlock",
    ];
    const clonedSites: DiversitySiteInput[] = [
      {
        id: "valve-clone",
        primaryColor: "#102C3C",
        headerStyle: "dark",
        heroVariant: "split",
        cardStyle: "bordered",
        radius: "sharp",
        homeSections: clonedLayout,
        source: "compiled-manifest",
      },
      {
        id: "apparel-clone",
        primaryColor: "#123041",
        headerStyle: "dark",
        heroVariant: "split",
        cardStyle: "bordered",
        radius: "sharp",
        homeSections: clonedLayout,
        source: "compiled-manifest",
      },
      {
        id: "medical-clone",
        primaryColor: "#102C3C",
        headerStyle: "dark",
        heroVariant: "split",
        cardStyle: "bordered",
        radius: "sharp",
        homeSections: clonedLayout,
        source: "compiled-manifest",
      },
    ];

    const report = evaluateCrossSiteDiversity(clonedSites);
    expect(report.applicable).toBe(true);
    expect(report.uniquePrimaryClusters).toBe(1);
    expect(report.alerts.length).toBe(3);
    expect(report.penaltyPoints).toBeGreaterThan(25);
    expect(report.score).toBeLessThan(0.3);
  });

  it("returns non-applicable and zero penalty for single-site benchmark runs", () => {
    const compiled = compileAllOfflineCorpusSites()[0]!;
    const report = evaluateCrossSiteDiversity([extractSiteLayoutSignature(compiled.site)]);
    expect(report.applicable).toBe(false);
    expect(report.penaltyPoints).toBe(0);
    expect(report.alerts).toHaveLength(0);
  });
});

describe("EXEC-01: WCAG / axe-core helper, offline PNG generator & verify-storefront hygiene", () => {
  it("loads axe-core bundle and scores WCAG 2.1 AA audits strictly", () => {
    const axeSource = loadAxeCoreSource();
    expect(axeSource).not.toBeNull();
    expect(axeSource!.length).toBeGreaterThan(100_000);

    const cleanScore = scoreWcagAudit({
      engine: "axe-core",
      wcagLevel: "2.1-AA",
      passed: 10,
      total: 10,
      failed: [],
      criticalCount: 0,
      seriousCount: 0,
      moderateCount: 0,
      minorCount: 0,
      violations: [],
    });
    expect(cleanScore).toBe(1);

    const criticalScore = scoreWcagAudit({
      engine: "axe-core",
      wcagLevel: "2.1-AA",
      passed: 10,
      total: 10,
      failed: ["axe[critical]:image-alt(2)"],
      criticalCount: 1,
      seriousCount: 1,
      moderateCount: 0,
      minorCount: 0,
      violations: [],
    });
    expect(criticalScore).toBeLessThan(0.6);
  });

  it("synthesizes valid PNG buffers matching exact IHDR dimensions", () => {
    const buf = buildSyntheticPngBuffer(900, 600, [16, 55, 92]);
    expect(buf.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect(buf.readUInt32BE(16)).toBe(900);
    expect(buf.readUInt32BE(20)).toBe(600);
  });

  it("contains zero hardcoded xg or nuoxi-preview tenant assumptions in tools/verify-storefront.mjs", () => {
    const source = readFileSync(join(ROOT, "tools", "verify-storefront.mjs"), "utf8");
    expect(source).not.toMatch(/\bnuoxi-preview\b|\bnuoxi-arch\b|\bhy29916\b|\b001isun\b|\b030ISUN\b|584059fd/);
    expect(source).not.toMatch(/tenantId\s*===\s*["']xg["']/);
    expect(source).not.toMatch(/targets\s*=\s*\{\s*xg\s*:/);
  });
});
