import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, it, expect } from "vitest";
import { resolveTenantWorkspacePaths, SiteGeneratorEngine } from "@siteforge/generator";
import { visibleMetrics } from "../packages/generator/src/factory-metrics";
import { HIGHLIGHT_DRAFT, candidateRevision, sourceRevision, writeJson } from "../apps/platform/src/lib/build-files";
import { catalogFindings, repairCatalogCopy, repairCatalogHero, highlightRevision, previewHighlights, highlightFindings } from "../apps/platform/src/lib/catalog-repair";
import { factGaps } from "../apps/platform/src/lib/build-gates";
import { apparelFixture } from "./fixtures/apparel";

/** 旧版目录中的编号可修订，人工撰写的事实、原图和已复核内容必须保持不变。 */
function record() {
  const { dossier, blueprint } = apparelFixture();
  dossier.legalName = "样本服装有限公司";
  const p = dossier.products.at(-1)!;
  p.names = { zh: "童鞋", en: "PRODUCT-01 Footwear (7)" };
  p.summaries = { ...p.names };
  const category = dossier.categories.find(c => c.slug === p.categorySlug)!;
  category.descriptions = { en: p.names.en, zh: "童鞋与运动鞋" };
  dossier.valueProposition = {
    headline: { zh: dossier.brandName.zh + " — 旧标题", en: "Apparel catalogue" },
    subheadline: { zh: "标题", en: "Verified Metric 1: 20" },
  };
  return { dossier, blueprint, p, category };
}

describe("产品线和独立款式的候选文案", () => {
  it("英文企业优势只在对应候选预览，待审稿不能替代发布核准或人工文案", () => {
    const root = mkdtempSync(join(tmpdir(), "sf-translate-"));
    try {
      const { dossier: d } = record();
      const paths = resolveTenantWorkspacePaths(root, d.tenantId);
      const beforeSource = sourceRevision(paths);
      const beforeCandidate = candidateRevision(paths);
      d.highlights = [{
        title: { zh: "车间", en: "Verified Manufacturing Strength 01" },
        description: { zh: "有 3 栋车间", en: "Backed by A's verified operational capability (Source: 原件.pdf)" },
        verifiedSource: "原件.pdf#p3",
      }];
      const en = { index: 0, title: "Workshops", description: "The site has 3 workshops." };
      const draft = { source: highlightRevision(d), items: [en] };
      const file = join(paths.dossierDir, HIGHLIGHT_DRAFT);
      writeJson(file, draft);
      expect(sourceRevision(paths)).not.toEqual(beforeSource);
      expect(candidateRevision(paths)).not.toEqual(beforeCandidate);
      const changed = structuredClone(d);
      changed.highlights![0].verifiedSource = "原件.pdf#p2";
      expect(previewHighlights(changed, paths.dossierDir)).toBe(0);
      changed.highlights![0].description.zh = "已搬迁";
      expect(previewHighlights(changed, paths.dossierDir)).toBe(0);
      expect(previewHighlights({ ...d, tenantId: "other" }, paths.dossierDir)).toBe(0);
      const candidate = structuredClone(d);
      expect(previewHighlights(candidate, paths.dossierDir)).toBe(1);
      expect(candidate.highlights![0].description.en).toBe(en.description);
      expect(d.highlights[0].description.en).toContain("Backed by");
      expect(highlightFindings(candidate, paths.dossierDir)[0]).toMatchObject({ auto_fix: false, code: "highlight-localization" });
      writeJson(file, { ...draft, items: [{ ...en, description: "The site has 9 workshops." }] });
      expect(previewHighlights(d, paths.dossierDir)).toBe(0);
      writeJson(file, { source: highlightRevision(candidate), items: [en] });
      expect(previewHighlights(candidate, paths.dossierDir)).toBe(0);
      writeFileSync(file, "broken");
      expect(previewHighlights(d, paths.dossierDir)).toBe(0);
      expect(highlightFindings(candidate, paths.dossierDir)).toHaveLength(1);
      rmSync(file);
      expect(highlightFindings(candidate, paths.dossierDir)).toEqual([]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it("只修自动编号与旧分类，保留人工摘要，返工不会创建新事实", () => {
    const { dossier: d, p, category } = record();
    p.summaries.zh = "请附上儿童脚长分组表。";
    const original = structuredClone(d);
    const findings = catalogFindings(d, false);
    expect(findings.map(f => f.code)).toEqual(["catalog-hero", "category-copy", "catalog-copy"]);
    repairCatalogCopy(d, findings);
    repairCatalogHero(d);
    expect(p.summaries.en).toContain("foot length");
    expect(p.summaries.zh).toBe("请附上儿童脚长分组表。");
    expect(p.specs).toEqual([]);
    expect(category.descriptions?.en).not.toContain("PRODUCT-");
    expect(d.products[0]).toEqual(original.products[0]);
    expect(d.heroMedia).toEqual(d.products[0].mediaAssets[0]);
    expect(catalogFindings(d, false)).toEqual([]);
    expect(factGaps(d).filter(f => f.code === "spec-missing")).toHaveLength(7);
  });

  it("已复核目录和无法对应词条的旧编号交回人工", () => {
    const { dossier: d, p } = record();
    expect(catalogFindings(d, true).every(f => !f.auto_fix)).toBe(true);
    p.names.zh = "未归类系列";
    expect(catalogFindings(d, false).find(f => f.code === "catalog-copy")?.auto_fix).toBe(false);
  });

  it("英文元数据用品牌和主营业务，组织实体列出原名，系列页不提示内部待补任务", () => {
    const { dossier: d, p, blueprint } = record();
    repairCatalogCopy(d, catalogFindings(d, false));
    repairCatalogHero(d);
    const site = new SiteGeneratorEngine().compileSiteManifest(d, blueprint);
    const home = site.pages.find(page => page.route === "/en")!;
    expect(home.title).toContain("Sportswear");
    expect(home.title).not.toContain(d.legalName);
    expect(home.jsonLdGraph.find(node => node["@type"] === "Organization")?.legalName).toBe(d.legalName);
    const line = site.pages.find(page => page.route === "/en/products/" + p.slug)!;
    const spec = line.blocks.find(block => block.blockType === "ProductSpecTableBlock")!;
    expect(spec.props.pendingLabel).toBeUndefined();
    expect(spec.props.summary).toContain("collection overview");
    const style = site.pages.find(page => page.route === "/zh/products/" + d.products[0].slug)!;
    expect(style.blocks.find(b => b.blockType === "ProductSpecTableBlock")?.props.heading).toBe("款式与配色");
  });

  it("本地化产线单位，拦截金额拼接错误与计数冲突，保留档案原值", () => {
    const { dossier: d } = record();
    d.trustSignals.factoryMetrics = [
      { key: "lines", label: { zh: "产线", en: "Lines" }, value: "5", unit: "lines", verifiedSource: "factory.pdf#p2" },
      { key: "staff", label: { zh: "员工人数", en: "Staff" }, value: "~300", unit: "pcs", verifiedSource: "factory.pdf#p2" },
      { key: "exports", label: { zh: "出口额", en: "Exports" }, value: "100M70M", verifiedSource: "factory.pdf#p8" },
    ];
    expect(visibleMetrics(d, "zh").map(m => m.unit)).toEqual(["条"]);
    expect(visibleMetrics(d, "en").map(m => m.unit)).toEqual(["lines"]);
    expect(factGaps(d).filter(f => f.code === "metric-conflict")).toHaveLength(2);
    expect(d.trustSignals.factoryMetrics[1].unit).toBe("pcs");
  });
});
