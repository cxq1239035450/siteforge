import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isDeepStrictEqual as same } from "node:util";
import type { CompiledTenantSite, EnterpriseDossier, ProductEntity } from "@siteforge/contracts";
import type { TenantWorkspacePaths } from "./workspace-layout";

interface ReviewedProduct extends Pick<ProductEntity, "slug" | "names" | "summaries" | "specs" | "attributes"> {
  category: string;
  sku: string;
  source: string;
  images: { path: string; sha256: string; source: string }[];
  review: string;
}
interface CatalogReview {
  documents: Record<string, string>;
  products: ReviewedProduct[];
  contact: EnterpriseDossier["contact"];
  partnerBrands: EnterpriseDossier["partnerBrands"];
}
interface BrowserRun {
  locale: string;
  width: number;
  height: number;
  passed: boolean;
  inquiry: { prefilled: boolean; submitted: boolean };
  pages: Array<{
    kind: string; headerHeight: number; overflow: number; clippedCards: string[];
    clippedFacts: string[]; brokenImages: string[]; placeholder: boolean;
  }>;
}

/** 读取独立人工核对记录，缺件和损坏都不能视为通过。 */
function evidence<T>(path: string): T | undefined {
  try { return JSON.parse(readFileSync(path, "utf8")) as T; }
  catch { return undefined; }
}

/** 按文件内容核验原件、派生图片和浏览器实测对应的编译版本。 */
function hash(path: string) {
  return existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : "";
}

/** 检查实测矩阵，禁止只凭 passed 字段或过期报告放行。 */
export function browserVerified(site: CompiledTenantSite, paths: TenantWorkspacePaths) {
  const report = evidence<{ tenantId: string; siteHash: string; runs: BrowserRun[]; passed: boolean }>(
    join(paths.artifactsDir, "storefront.json")
  );
  const compiled = evidence<CompiledTenantSite>(paths.siteCompiledJsonFile);
  // 序列化时可选的 undefined 字段会被省略，重新编译时只忽略生成时间。
  if (!compiled || !same(JSON.parse(JSON.stringify({ ...site, generatedAt: "" })), { ...compiled, generatedAt: "" })) return false;
  if (report?.passed !== true || !Array.isArray(report.runs) || report.tenantId !== site.tenantId || !report.siteHash ||
      report.siteHash !== hash(paths.siteCompiledJsonFile)) return false;
  return site.locales.every((locale) => [[375, 812], [1440, 900]].every(([width, height]) =>
    report.runs.some((run) => run?.locale === locale && run.width === width && run.height === height &&
      run.passed === true && run.inquiry?.prefilled === true && run.inquiry.submitted === true && Array.isArray(run.pages) &&
      ["home", "category", "detail", "contact"].every((kind) => run.pages?.some((page) =>
        page?.kind === kind && page.headerHeight > 0 && page.headerHeight <= 100 && page.overflow <= 1 &&
        page.placeholder === false && page.clippedCards?.length === 0 && page.clippedFacts?.length === 0 &&
        page.brokenImages?.length === 0)))));
}

/** 将原件复核、生成内容与浏览器结果分别判定，评分不能抵消阻断项。 */
export function checkDelivery(dossier: EnterpriseDossier, site: CompiledTenantSite, paths?: TenantWorkspacePaths) {
  const blockers = new Set<string>();
  const review = paths && evidence<CatalogReview>(join(paths.dossierDir, "catalog-review.json"));
  if (review && (!review.documents || !Array.isArray(review.products) ||
      review.products.some((p) => typeof p?.source !== "string" || !Array.isArray(p.images) ||
        p.images.some((img) => !img || typeof img.path !== "string")))) {
    return ["原件与商品对应复核记录损坏"];
  }
  const catalog = new Map(review?.products?.map((row) => [row.slug, row]));
  if (dossier.products.length && (!review || !Object.keys(review.documents ?? {}).length)) {
    blockers.add("缺少独立的原件与商品对应复核记录");
  }
  if (review && paths) {
    for (const [name, expected] of Object.entries(review.documents)) {
      if (!name || name === "." || name === ".." || basename(name) !== name || !expected || hash(join(paths.rawDir, "materials", name)) !== expected)
        blockers.add("原件已变化或缺失：" + name);
    }
    if (!same(review.contact, dossier.contact) || !same(review.partnerBrands, dossier.partnerBrands ?? []))
      blockers.add("联络信息或客户背书与复核记录不符");
    if (catalog.size !== review.products.length || catalog.size !== dossier.products.length || new Set(dossier.products.map((p) => p.slug)).size !== catalog.size)
      blockers.add("产品清单缺项或重复");
  }
  const pages = new Map(site.pages.map((page) => [page.route, page]));
  const block = (route: string, type: string) => pages.get(route)?.blocks.find((b) => b.blockType === type)?.props;
  const rfq = (route: string, locale: string) => {
    const form = block(route, "RfqInquiryFormBlock");
    if (form?.tenantId !== dossier.tenantId || form.locale !== locale || form.submitEndpoint !== "/api/inquiries")
      blockers.add(route + " 询盘端点、租户或语言错误");
    return form;
  };
  const missingSpecs: string[] = [];
  const pending: string[] = [];
  for (const p of dossier.products) {
    const id = p.sku || p.slug;
    const row = catalog.get(p.slug);
    if (review && !row) blockers.add(id + " 缺少逐款复核");
    if (p.reviewNote || row?.review) pending.push(id);
    if (p.sku && !p.specs.some((s) => /\d/.test(s.value) && s.verifiedSource)) missingSpecs.push(id);
    if (row && paths && review) {
      if (!row.source || !review.documents[row.source.split("#")[0]] || row.source !== p.verifiedSource ||
          row.sku !== (p.sku ?? "") || row.category !== p.categorySlug) blockers.add(id + " 款号、品类或原件锚点不符");
      if (!same(row.names, p.names) || !same(row.summaries, p.summaries)) blockers.add(id + " 品名或描述偏离原件复核稿");
      if (!same(row.specs, p.specs) || !same(row.attributes, p.attributes)) blockers.add(id + " 尺寸、材质或属性错误");
      if (row.images.length !== p.mediaAssets.length || row.images.some((img, i) =>
        !img.source || !img.sha256 || img.path !== p.mediaAssets[i]?.path || img.source !== p.mediaAssets[i]?.verifiedSource ||
        !/^\/media\/[^/\\]+$/.test(img.path) || [paths.rawMediaDir, paths.sitePublicMediaDir].some((dir) =>
          hash(join(dir, basename(img.path))) !== img.sha256))) blockers.add(id + " 商品图片或图片来源不符");
    }
    for (const locale of site.locales) {
      const route = "/" + locale + "/products/" + p.slug;
      const hero = block(route, "HeroMetricsBlock");
      const table = block(route, "ProductSpecTableBlock");
      const category = block("/" + locale + "/categories/" + p.categorySlug, "ProductShowcaseGridBlock");
      const card = (category?.products as Array<{slug: string; name: string; href: string; image?: {src: string}; keyFacts: Array<{value: string}> }> | undefined)?.find((c) => c.slug === p.slug);
      const photo = (p.mediaAssets.find((m) => m.isHero) ?? p.mediaAssets[0])?.path;
      if (!card || card.href !== route || card.name !== p.names[locale] || card.image?.src !== photo ||
          (hero?.heroImage as {src?: string} | undefined)?.src !== photo || hero?.headline !== p.names[locale] ||
          (p.summaries[locale] && hero?.subheadline !== p.summaries[locale])) blockers.add(route + " 图文或分类卡片不一致");
      const facts = [...p.specs.map((s) => ({ key: s.key, label: s.label[locale], value: s.value, unit: s.unit })),
        ...(p.attributes ?? []).map((a) => ({ key: a.key, label: a.label[locale], value: a.value[locale], unit: undefined }))];
      const rows = [...(table?.specs as typeof facts ?? []), ...(table?.attributes as typeof facts ?? [])];
      if (!table || rows.length !== facts.length || facts.some((f, i) => f.key !== rows[i]?.key ||
          f.value !== rows[i]?.value || f.unit !== rows[i]?.unit || f.label !== rows[i]?.label ||
          (i < 3 && card?.keyFacts?.[i]?.value !== [f.value, f.unit].filter(Boolean).join(" "))))
        blockers.add(route + " 关键参数缺失或显示值错误");
      const context = rfq(route, locale)?.product;
      if (hero?.primaryCtaHref !== "/" + locale + "/contact?product=" + p.slug ||
          !same(context, { sku: p.sku ?? "", productName: p.names[locale], sourcePage: route,
            specifications: facts.map((f) => [f.label, f.value, f.unit].filter(Boolean).join(" ")).join(" · ") }))
        blockers.add(route + " 询盘入口或预填内容不完整");
    }
  }
  if (missingSpecs.length) blockers.add("缺少数值规格：" + missingSpecs.join("、"));
  if (pending.length) blockers.add("待人工核验：" + pending.join("、"));
  for (const locale of site.locales) {
    rfq("/" + locale + "/contact", locale);
    const home = pages.get("/" + locale)?.blocks ?? [];
    const featured = home.slice(0, 3).map((b) => b.blockType);
    if (dossier.industry === "apparel" && !featured.includes("ProductShowcaseGridBlock"))
      blockers.add(locale + " 首页未突出服装系列");
    if (dossier.industry === "components" && !featured.includes("ComparisonMatrixBlock"))
      blockers.add(locale + " 首页缺少参数选型入口");
  }
  if (!paths || !browserVerified(site, paths)) blockers.add("缺少当前版本完整的移动端、桌面端询盘与可见性实测，或实测未通过");
  return [...blockers];
}
