/** 独立服装回归样本。测试图片和原件摘要只写入临时目录，绝不用于业务站的人工复核。 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EnterpriseDossierSchema, TemplateBlueprintSchema } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";

const blueprintFile = new URL("../../workspaces/demo-industrial/dossier/blueprint.json", import.meta.url);

/** 各行业样本共用仓内演示模板，每次提供独立副本供测试编辑。 */
export function fixtureBlueprint() {
  return TemplateBlueprintSchema.parse(JSON.parse(readFileSync(blueprintFile, "utf8")));
}

/** 固定产品线数量、原件页码和待核验款号，避免依赖开发机上的私有预览目录。 */
export function apparelFixture() {
  const blueprint = fixtureBlueprint();
  const skus = ["HY29916", "HY29806", "3125FL0010-M", "HY30206", "HY30307", "3156FL0373", "3136FL4162"];
  const dossier = EnterpriseDossierSchema.parse({
    tenantId: "nuoxi-preview", industry: "apparel", brandName: { zh: "样品目录", en: "Test catalogue" },
    legalName: "Fixture Ltd", locales: ["en", "zh"], defaultLocale: "en", domain: "https://kit.example",
    valueProposition: { headline: { zh: "运动服装", en: "Sportswear" },
      subheadline: { zh: "查询样衣的款式和配色，提交打样要求。", en: "Compare sample designs and colours before sending a request." } },
    contact: { email: "sample@example.invalid", phone: "", addresses: [] },
    trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
    factoryMedia: [{ path: "/media/factory.jpg", alt: { zh: "厂房", en: "Workshop" }, width: 1200, height: 600, isHero: false }],
    categories: [
      { slug: "teamwear", names: { zh: "球队服装", en: "Teamwear" } },
      { slug: "yoga-fitness-wear", names: { zh: "瑜伽服", en: "Yoga clothing" } },
      { slug: "athletic-footwear", names: { zh: "运动鞋", en: "Athletic footwear" } },
    ],
    products: Array.from({ length: 37 }, (_, i) => {
      const sku = skus[i];
      const names = sku ? { zh: "足球训练衣 " + (i + 1), en: "Training shirt " + (i + 1) } :
        { zh: "服饰系列 " + i, en: "Collection " + i };
      const source = "fixture.pdf#p2";
      return {
        sku, slug: (sku || "line-" + i).toLowerCase(), names, verifiedSource: source,
        categorySlug: sku ? "teamwear" : i < 13 ? "yoga-fitness-wear" : "athletic-footwear",
        summaries: { zh: "短袖款采用拼色几何图案。", en: "Short sleeves and geometric colour panels." },
        attributes: sku ? [{ key: "collar", label: { zh: "领型", en: "Neck" },
          value: { zh: "V领", en: "V-neck" }, verifiedSource: source }] : [],
        reviewNote: sku ? "需人工核验" : undefined, specs: [], applications: [], faqs: [],
        mediaAssets: sku ? [{ path: "/media/shirt-" + i + ".jpg", alt: names, isHero: true,
          width: 900, height: 600, verifiedSource: source + "@" + sku }] : [],
      };
    }),
  });
  return { blueprint, dossier };
}

/** 为原件差异测试建立独立基线，返回的数据仍允许测试故意篡改。 */
export function reviewedCatalogueFixture(data: ReturnType<typeof apparelFixture>) {
  const { dossier } = data;
  const root = mkdtempSync(join(tmpdir(), "sf-catalogue-test-"));
  const paths = resolveTenantWorkspacePaths(root, dossier.tenantId);
  const originals = join(paths.rawDir, "materials");
  for (const dir of [originals, paths.sitePublicMediaDir, paths.rawMediaDir]) mkdirSync(dir, { recursive: true });
  const bytes = Buffer.from("test catalogue");
  writeFileSync(join(originals, "fixture.pdf"), bytes);
  const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  writeFileSync(join(paths.dossierDir, "catalog-review.json"), JSON.stringify({
    documents: { "fixture.pdf": hash(bytes) }, contact: dossier.contact, partnerBrands: dossier.partnerBrands ?? [],
    products: dossier.products.map(p => ({
      slug: p.slug, names: p.names, summaries: p.summaries, sku: p.sku ?? "", specs: p.specs,
      category: p.categorySlug, attributes: p.attributes, review: p.reviewNote ?? "", source: p.verifiedSource,
      images: p.mediaAssets.map(m => {
        const sample = Buffer.from(p.slug);
        for (const dir of [paths.sitePublicMediaDir, paths.rawMediaDir]) writeFileSync(join(dir, m.path.slice(7)), sample);
        return { path: m.path, sha256: hash(sample), source: m.verifiedSource };
      }),
    })),
  }));
  return { ...data, paths, root };
}
