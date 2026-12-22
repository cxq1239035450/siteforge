import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EnterpriseDossierSchema, TemplateBlueprintSchema } from "@siteforge/contracts";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { measureCatalogCoverage, SeoGeoAuditor } from "@siteforge/seo-geo";
import { evaluateSiteQuality } from "../apps/platform/src/lib/site-designer-skill";

const auditor = new SeoGeoAuditor();

/** 按同一原始资料构建不同规模的内存样本，不修改租户目录。 */
function fixture(count: number) {
  const dir = "workspaces/nuoxi-preview/dossier/";
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(dir + "dossier.json", "utf8")));
  const blueprint = TemplateBlueprintSchema.parse(JSON.parse(readFileSync(dir + "blueprint.json", "utf8")));
  const first = dossier.products[0];
  dossier.products = Array.from({ length: count }, (_, index) => ({
    ...structuredClone(first),
    sku: "CASE-" + index, slug: "case-" + index, faqs: [],
  }));
  const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  const details = site.pages.filter(p => p.pageType === "product-detail");
  return { site, dossier, blueprint, details };
}

describe("站点质量与 SEO/GEO 版本化复评", () => {
  it("缺口按适用页覆盖率计算，保留每个路由的补资料提示，旧口径可复算", () => {
    const small = fixture(1);
    const large = fixture(24);
    const a = auditor.auditCompiledSite(small.site);
    const b = auditor.auditCompiledSite(large.site);
    expect(a.scores).toEqual(b.scores);
    expect(b.scores.snippabilityParsing).toBe(45);
    expect(b.scores.eeatGeoEvidence).toBe(60);
    expect(b.recommendations.filter(r => r.id === "FAQ_COVERAGE")).toHaveLength(large.details.length);
    expect(b.recommendations.filter(r => r.id === "MODEL_MEASUREMENT_MISSING")).toHaveLength(large.details.length);
    const legacy = auditor.auditCompiledSite(large.site, "v1");
    expect(legacy.scores.snippabilityParsing).toBe(0);
    expect(legacy.scores.eeatGeoEvidence).toBe(100);
    expect(legacy.overallScore).toBe(80);
    expect(auditor.auditDossierReadiness(small.dossier).scores)
      .toEqual(auditor.auditDossierReadiness(large.dossier).scores);
  });

  it("套话、仅换款号、同问题或同答案的重复问答不能拿满分", () => {
    const { site, details } = fixture(3);
    for (const page of details) {
      const sku = page.blocks.find(b => b.blockType === "ProductSpecTableBlock")!.props.sku;
      const answer = "Compare " + sku + " and the sample shown on page 2.";
      page.blocks.push({
        blockId: "test-faq", blockType: "BuyerFaqAccordionBlock", sourceFactRefs: [],
        props: { items: [
          { question: "What should I compare?", answer },
          { question: "  WHAT should I compare! ", answer: "A different answer to the same question." },
          { question: "What is the reference?", answer },
          { question: "More details?", answer: "Contact us for details." },
        ] },
      });
    }
    const coverage = measureCatalogCoverage(site);
    expect(coverage.faqSlots).toEqual(details.length);
    expect(coverage.distinctSlots).toEqual(site.locales.length);
    expect(coverage.completeFaqPages).toBe(0);
    for (const [i, page] of details.entries()) {
      page.blocks.at(-1)!.props.items = [
        { question: "What should I compare?", answer: "See the red sleeve on page " + i },
        { question: "How long?", answer: "The reference length is " + i + " cm." },
      ];
    }
    expect(auditor.auditCompiledSite(site).scores.snippabilityParsing).toBe(100);
  });

  it("厂区产量、款号及无来源数字不进入数值规格，重复语言不重复统计产品事实", () => {
    const { site, details } = fixture(2);
    for (const page of details) {
      const table = page.blocks.find(b => b.blockType === "ProductSpecTableBlock")!.props;
      table.specs = [
        { key: "code", label: "Model", value: table.sku, verifiedSource: "spec.pdf#p2" },
        { key: "width", label: "Width", value: "40", unit: "cm", verifiedSource: " " },
      ];
    }
    expect(auditor.auditCompiledSite(site).metrics.quantitativeFactsCount).toBe(0);
    expect(auditor.auditCompiledSite(site).scores.eeatGeoEvidence).toBeLessThan(60);
    for (const page of details) {
      const table = page.blocks.find(b => b.blockType === "ProductSpecTableBlock")!.props;
      if (table.sku === "CASE-0") table.specs = [
        { key: "width", label: "Width", value: "40", unit: "cm", verifiedSource: "spec.pdf#p2" },
      ];
    }
    const coverage = measureCatalogCoverage(site);
    expect(coverage.measuredModels).toBe(site.locales.length);
    expect(coverage.quantitativeFactsCount).toBe(1);
    expect(auditor.auditCompiledSite(site).scores.eeatGeoEvidence).toBeGreaterThan(60);
  });

  it("把技能失败纳入相应维度，缺少当前版本实测时不授予浏览器分", () => {
    const input = fixture(2);
    const base = evaluateSiteQuality(input);
    const legacy = evaluateSiteQuality({ ...input, scoringVersion: "v1" });
    expect(base.dimensions[1].deductions.join(" ")).toContain("浏览器");
    input.details[0].blocks.find(b => b.blockType === "HeroMetricsBlock")!.props.primaryCtaHref = "/lost";
    const broken = evaluateSiteQuality(input);
    expect(broken.dimensions[2].score).toBeLessThan(base.dimensions[2].score);
    expect(broken.dimensions[2].deductions.join(" ")).toContain("cro");
    expect(evaluateSiteQuality({ ...input, scoringVersion: "v1" }).dimensions[2].score).toBe(legacy.dimensions[2].score);
    expect(broken.deliverable).toBe(false);
  });
});
