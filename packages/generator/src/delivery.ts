import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isDeepStrictEqual as same } from "node:util";
import {
  normalizeFindingOwner,
  type BuildFinding,
  type CompiledPage,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type ProductEntity,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { resolveFinalPagePlan } from "./compile/layout";
import { classifyProductTier } from "./readiness";
import { siteStructureIssues } from "./structure-rules";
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

/** 将数值片段规范化为浮点字符串（去除千分位逗号与无意义尾随零），供摘要改写核验使用。 */
function normalizeDeliveryNumber(raw: string): string {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned || cleaned.length > 15) return cleaned;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? String(parsed) : cleaned;
}

const SUMMARY_QUANT_RE =
  /\b\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|mm|cm|m²|sqm|kW|MW|MWh|kWh|MPa|bar|psi|rpm|kg|ton|tons|gsm|µm|kPa|kV|Hz|mL|µL|L|pcs)\b/gi;
const SUMMARY_CERT_RE =
  /\b(?:ISO\s*\d{4,5}(?::\d{4})?|API\s*\d+[A-Z]?|ASME\s*[A-Z]\d+(?:\.\d+)?|IATF\s*\d{4,5}|FDA\s*510\(?k\)?|CE\s*MDR|UL\s*\d+[A-Z]?|EN\s*1822|OEKO-TEX|BSCI|WRAP|SIL\s*[1-4]|ATEX)\b/gi;
const FOOTWEAR_TERM_RE = /\b(?:sneakers?|footwear|outsole|midsole|shoes?)\b|运动鞋|跑鞋|鞋底|球鞋/i;

/**
 * 校验被文案 Agent 润色后的产品摘要是否依然非空且忠实于原件复核事实：
 * 允许文案措辞优化（不再因逐字不等死锁 LLM 润色），但严禁清空描述、编造未核验数值/认证或跨品类篡改。
 */
function isPolishedSummaryGrounded(
  product: ProductEntity,
  reviewed: ReviewedProduct,
  dossier: EnterpriseDossier
): boolean {
  const reviewedCorpusChunks: string[] = [
    reviewed.sku,
    reviewed.category,
    ...Object.values(reviewed.names ?? {}),
    ...Object.values(reviewed.summaries ?? {}),
    ...reviewed.specs.flatMap((s) => [`${s.value} ${s.unit ?? ""}`, ...Object.values(s.label)]),
    ...(reviewed.attributes ?? []).flatMap((a) => [...Object.values(a.label), ...Object.values(a.value)]),
    ...product.applications,
    ...dossier.trustSignals.certifications,
    ...dossier.trustSignals.factoryMetrics.flatMap((m) => [`${m.value} ${m.unit ?? ""}`, ...Object.values(m.label)]),
    ...Object.values(dossier.companyProfile?.summary ?? {}),
  ];
  const reviewedCorpus = reviewedCorpusChunks.filter(Boolean).join(" ").toLowerCase();
  const reviewedIsFootwear = FOOTWEAR_TERM_RE.test(reviewedCorpus);

  const allowedNumbers = new Set<string>();
  for (const rawNum of reviewedCorpus.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? []) {
    const cleaned = rawNum.replace(/,/g, "");
    allowedNumbers.add(cleaned);
    allowedNumbers.add(normalizeDeliveryNumber(cleaned));
  }
  if (dossier.foundedYear) {
    allowedNumbers.add(String(dossier.foundedYear));
  }

  for (const [locale, original] of Object.entries(reviewed.summaries ?? {})) {
    const origTrim = original?.trim() ?? "";
    const nextTrim = product.summaries[locale]?.trim() ?? "";
    if (origTrim && !nextTrim) return false;
    if (origTrim.length >= 12 && nextTrim.length < 4) return false;
  }

  for (const [locale, summary] of Object.entries(product.summaries ?? {})) {
    const trimmed = summary?.trim() ?? "";
    if (!trimmed) continue;
    if (trimmed === (reviewed.summaries?.[locale]?.trim() ?? "")) continue;

    if (!reviewedIsFootwear && FOOTWEAR_TERM_RE.test(trimmed)) {
      return false;
    }

    for (const match of trimmed.matchAll(SUMMARY_QUANT_RE)) {
      const numMatch = match[0].match(/\d+(?:,\d{3})*(?:\.\d+)?/)?.[0];
      if (!numMatch) continue;
      const cleaned = numMatch.replace(/,/g, "");
      if (!allowedNumbers.has(cleaned) && !allowedNumbers.has(normalizeDeliveryNumber(cleaned))) {
        return false;
      }
    }

    for (const match of trimmed.matchAll(SUMMARY_CERT_RE)) {
      const certNorm = match[0].replace(/\s+/g, " ").trim().toLowerCase();
      if (!reviewedCorpus.includes(certNorm)) {
        return false;
      }
    }
  }

  return true;
}

/** 将原件复核、生成内容与浏览器结果分别判定，评分不能抵消阻断项；尊重页面计划中显式声明的 forbidden 约束。 */
export function checkDelivery(
  dossier: EnterpriseDossier,
  site: CompiledTenantSite,
  paths?: TenantWorkspacePaths,
  findings?: BuildFinding[],
  blueprint?: TemplateBlueprint
) {
  const blockers = new Set<string>();
  /** 直接在产生问题处记录规范化 6-Agent 归属，中文提示可以独立调整。 */
  function report(code: string, owner: BuildFinding["owner"], message: string, product?: string, page?: string, auto = false) {
    const canonicalOwner = normalizeFindingOwner(owner);
    if (!blockers.has(message)) {
      findings?.push({
        code,
        owner: canonicalOwner,
        resolution: "open",
        message,
        product,
        page,
        auto_fix: auto,
      });
    }
    blockers.add(message);
  }
  const reportFacts = (message: string, product?: string) => report("facts", "fact-dossier-agent", message, product);
  const render = (message: string, page: string) => report("render", "ui-forge-agent", message, undefined, page);
  const review = paths && evidence<CatalogReview>(join(paths.dossierDir, "catalog-review.json"));
  if (review && (!review.documents || !Array.isArray(review.products) ||
      review.products.some((p) => typeof p?.source !== "string" || !Array.isArray(p.images) ||
        p.images.some((img) => !img || typeof img.path !== "string")))) {
    reportFacts("原件与商品对应复核记录损坏");
    return [...blockers];
  }
  const catalog = new Map(review?.products?.map((row) => [row.slug, row]));
  if (dossier.products.length && (!review || !Object.keys(review.documents ?? {}).length)) {
    reportFacts("缺少独立的原件与商品对应复核记录");
  }
  if (review && paths) {
    for (const [name, expected] of Object.entries(review.documents)) {
      if (!name || name === "." || name === ".." || basename(name) !== name || !expected || hash(join(paths.rawDir, "materials", name)) !== expected)
        reportFacts("原件已变化或缺失：" + name);
    }
    if (!same(review.contact, dossier.contact) || !same(review.partnerBrands, dossier.partnerBrands ?? []))
      reportFacts("联络信息或客户背书与复核记录不符");
    if (catalog.size !== review.products.length || catalog.size !== dossier.products.length || new Set(dossier.products.map((p) => p.slug)).size !== catalog.size)
      reportFacts("产品清单缺项或重复");
  }
  const pages = new Map(site.pages.map((page) => [page.route, page]));
  const block = (route: string, type: string) => pages.get(route)?.blocks.find((b) => b.blockType === type)?.props;
  const rfq = (route: string, locale: string) => {
    const form = block(route, "RfqInquiryFormBlock");
    if (form?.tenantId !== dossier.tenantId || form.locale !== locale || form.submitEndpoint !== "/api/inquiries")
      render(route + " 询盘端点、租户或语言错误", route);
    return form;
  };
  const pending: string[] = [];
  for (const p of dossier.products) {
    const id = p.sku || p.slug;
    const row = catalog.get(p.slug);
    const tier = classifyProductTier(p, dossier.industry);
    if (review && !row) reportFacts(id + " 缺少逐款复核", id);
    if (p.reviewNote || row?.review) pending.push(id);
    // 遵循三档就绪契约：inquiry-detail 缺数值规格已自动降级为询盘引导形态，仅记非阻断审阅提示而不硬阻断交付。
    if (tier === "inquiry-detail" && p.sku && !p.specs.some((s) => /\d/.test(s.value) && s.verifiedSource)) {
      findings?.push({
        code: "spec-missing",
        owner: "fact-dossier-agent",
        severity: "warning",
        status: "review",
        product: id,
        message: id + " 缺少带出处的数值规格（已降级为询盘引导详情页）",
        auto_fix: false,
      });
    }
    if (row && paths && review) {
      if (!row.source || !review.documents[row.source.split("#")[0]] || row.source !== p.verifiedSource ||
          row.sku !== (p.sku ?? "") || row.category !== p.categorySlug) reportFacts(id + " 款号、品类或原件锚点不符", id);
      if (!same(row.names, p.names)) reportFacts(id + " 品名偏离原件复核稿", id);
      if (!same(row.summaries, p.summaries) && !isPolishedSummaryGrounded(p, row, dossier)) {
        reportFacts(id + " 描述偏离原件事实或包含未核验改写", id);
      }
      if (!same(row.specs, p.specs) || !same(row.attributes, p.attributes)) reportFacts(id + " 尺寸、材质或属性错误", id);
      if (row.images.length !== p.mediaAssets.length || row.images.some((img, i) =>
        !img.source || !img.sha256 || img.path !== p.mediaAssets[i]?.path || img.source !== p.mediaAssets[i]?.verifiedSource ||
        !/^\/media\/[^/\\]+$/.test(img.path) || [paths.rawMediaDir, paths.sitePublicMediaDir].some((dir) =>
          hash(join(dir, basename(img.path))) !== img.sha256))) report("media-source", "media-art-director-agent", id + " 商品图片或图片来源不符", id);
    }
    for (const locale of site.locales) {
      const route = "/" + locale + "/products/" + p.slug;
      const hero = block(route, "HeroMetricsBlock");
      const table = block(route, "ProductSpecTableBlock");
      const category = block("/" + locale + "/categories/" + p.categorySlug, "ProductShowcaseGridBlock");
      const card = (category?.products as Array<{slug: string; name: string; href: string; image?: {src: string}; keyFacts: Array<{value: string}> }> | undefined)?.find((c) => c.slug === p.slug);
      const photo = (p.mediaAssets.find((m) => m.isHero) ?? p.mediaAssets[0])?.path;
      // 摘要只是重复品名或款号时，生成器会改写为带分类与参数的描述，此时不要求逐字一致。
      const summary = p.summaries[locale]?.trim();
      const ownSummary = summary && ![p.names[locale], p.sku].some((v) => v?.trim().toLowerCase() === summary.toLowerCase());
      if (!p.names[locale]?.trim()) reportFacts(id + " 缺少 " + locale + " 品名", id);
      if (!card || card.href !== route || card.name !== p.names[locale] || hero?.headline !== p.names[locale] ||
          (ownSummary && hero?.subheadline !== summary)) render(route + " 图文或分类卡片不一致", route);
      if (card?.image?.src !== photo || (hero?.heroImage as {src?: string} | undefined)?.src !== photo)
        report("media-render", "ui-forge-agent", route + " 图文或分类卡片图片与档案不一致", id, route);
      const facts = [...p.specs.map((s) => ({ key: s.key, label: s.label[locale], value: s.value, unit: s.unit })),
        ...(p.attributes ?? []).map((a) => ({ key: a.key, label: a.label[locale], value: a.value[locale], unit: undefined }))];
      const rows = [...(table?.specs as typeof facts ?? []), ...(table?.attributes as typeof facts ?? [])];
      if (!table || rows.length !== facts.length || facts.some((f, i) => f.key !== rows[i]?.key ||
          f.value !== rows[i]?.value || f.unit !== rows[i]?.unit || f.label !== rows[i]?.label ||
          (i < 3 && card?.keyFacts?.[i]?.value !== [f.value, f.unit].filter(Boolean).join(" "))))
        render(route + " 关键参数缺失或显示值错误", route);
      const context = rfq(route, locale)?.product;
      if (hero?.primaryCtaHref !== "/" + locale + "/contact?product=" + p.slug ||
          !same(context, { sku: p.sku ?? "", productName: p.names[locale], sourcePage: route,
            specifications: facts.map((f) => [f.label, f.value, f.unit].filter(Boolean).join(" ")).join(" · ") }))
        render(route + " 询盘入口或预填内容不完整", route);
    }
  }
  const storedStructure = !blueprint && paths
    ? evidence<Partial<TemplateBlueprint>>(paths.structureFile) ??
      evidence<Partial<TemplateBlueprint>>(paths.blueprintFile)
    : undefined;
  const effectiveConstraintsBlueprint: TemplateBlueprint | undefined = blueprint
    ? blueprint
    : storedStructure?.pageConstraints?.length
      ? ({
          templateId: storedStructure.templateId ?? "stored",
          stack: storedStructure.stack ?? "nextjs-payload",
          designTokens: site.designTokens,
          pageLayouts: storedStructure.pageLayouts ?? [],
          innerPageLayouts: storedStructure.innerPageLayouts,
          hiddenBlocks: storedStructure.hiddenBlocks,
          customBlocks: storedStructure.customBlocks,
          pageConstraints: storedStructure.pageConstraints,
        } as TemplateBlueprint)
      : undefined;

  const isForbiddenOnPage = (page: CompiledPage | undefined, blockType: string): boolean => {
    if (!page) return false;
    if (page.forbiddenBlocks?.includes(blockType)) return true;
    if (!effectiveConstraintsBlueprint?.pageConstraints?.length) return false;
    return resolveFinalPagePlan(
      { pageType: page.pageType, route: page.route, locale: page.locale },
      effectiveConstraintsBlueprint
    ).isBlockForbidden(blockType);
  };

  if (pending.length) report("manual-review-summary", "fact-dossier-agent", "待人工核验：" + pending.join("、"));
  for (const locale of site.locales) {
    rfq("/" + locale + "/contact", locale);
    const homePage = pages.get("/" + locale);
    const home = homePage?.blocks ?? [];
    const featured = home.slice(0, 3).map((b) => b.blockType);
    if (
      dossier.industry === "apparel" &&
      !featured.includes("ProductShowcaseGridBlock") &&
      !isForbiddenOnPage(homePage, "ProductShowcaseGridBlock")
    )
      report("home-featured", "site-architect-agent", locale + " 首页未突出服装系列", undefined, "/" + locale, true);
    if (
      dossier.industry === "components" &&
      !featured.includes("ComparisonMatrixBlock") &&
      !isForbiddenOnPage(homePage, "ComparisonMatrixBlock")
    )
      report("home-featured", "site-architect-agent", locale + " 首页缺少参数选型入口", undefined, "/" + locale, true);
  }
  for (const issue of siteStructureIssues(site)) {
    if (issue.code === "hero-order" && issue.page) {
      const targetPage = pages.get(issue.page);
      const heroControlledByPlan =
        Boolean(targetPage?.heroHoistDisabled) ||
        Boolean(
          targetPage &&
            effectiveConstraintsBlueprint?.pageConstraints?.length &&
            !resolveFinalPagePlan(
              { pageType: targetPage.pageType, route: targetPage.route, locale: targetPage.locale },
              effectiveConstraintsBlueprint
            ).allowHeroHoist
        );
      if (heroControlledByPlan) continue;
    }
    const owner = normalizeFindingOwner(
      issue.code === "topic-empty" ? "industry-architect-agent" : "ia-cro-planner-agent"
    );
    report("structure-" + issue.code, owner, issue.message, undefined, issue.page);
  }
  if (!paths || !browserVerified(site, paths)) report("browser-check", "critic-qa-agent", "缺少当前版本完整的移动端、桌面端询盘与可见性实测，或实测未通过");
  return [...blockers];
}
