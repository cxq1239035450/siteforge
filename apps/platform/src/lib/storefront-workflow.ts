import { DEFAULT_HOME_TEMPLATE_BLOCKS, REGISTERED_CORE_BLOCKS } from "@siteforge/blocks";
import type { CompiledTenantSite, EnterpriseDossier, ProductEntity, SkeletonCandidate, TemplateBlueprint } from "@siteforge/contracts";
import { enforceSkeletonRules } from "@siteforge/ingestor";
import { AgentError, getAgentStatus } from "@siteforge/adapters/src/agent";
import { detectDossierIndustry, normalizeFaq, SiteGeneratorEngine } from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import {
  planReceiptSchema, requestStorefrontPlan, requestStorefrontReview,
  type PlanReceipt, type StorefrontBrief, type StorefrontSelection, type StorefrontSignals, type StorefrontReview,
} from "./storefront-planning";
import { inspectStorefrontSkills } from "./storefront-skills";

export interface DesignPlanningOptions {
  /** 默认决策模式仅使用枚举。保留原有的全文案精修作为显式选项。 */
  aiMode?: "private" | "off" | "source-refinement";
  planningReceipt?: PlanReceipt;
  applyPlannedLayout?: boolean;
  /** 本地骨架融合产出的首页候选，模型只能从中挑选；为空时沿用旧版排布规则。 */
  skeletonCandidates?: SkeletonCandidate[];
  signal?: AbortSignal;
  beforeModel?: () => Promise<void>;
}

/** 本次规划采用的首页骨架：候选清单、当前选中项与选择来源。 */
export interface SkeletonChoice {
  candidates: SkeletonCandidate[];
  chosen: string;
  chosenBy: "model" | "fallback" | "rework";
}

export interface DesignPlan {
  brief: StorefrontBrief;
  planning: "fresh" | "reused" | "disabled" | "unconfigured" | "rejected" | "source-refinement";
  engine?: string;
  runId?: string;
  selection?: StorefrontSelection;
  layoutEditable: boolean;
  applied: string[];
  review?: Awaited<ReturnType<typeof requestStorefrontReview>>;
  reviewStatus: "skipped" | "rejected" | "applied" | "unchanged" | "rolled-back";
  before?: StorefrontSignals;
  after?: StorefrontSignals;
  skeleton?: SkeletonChoice;
}

/** 从档案提取不含企业身份的行业与版型特征，规划与对话调整共用。 */
export function storefrontBrief(dossier: EnterpriseDossier): StorefrontBrief {
  const total = dossier.products.length;
  const coverage = (count: number) => count === 0 ? "none" as const : count >= total ? "full" as const : "partial" as const;
  return {
    industry: dossier.industry ?? detectDossierIndustry(dossier),
    grouped: dossier.categories.length > 1,
    photography: [dossier.heroMedia, ...dossier.products.flatMap(p => p.mediaAssets)]
      .some(m => m && !/\.svg($|[?#])/i.test(m.path)),
    facilities: Boolean(dossier.factoryMedia?.some(m => m.verifiedSource) || dossier.processSteps?.length),
    specifications: dossier.products.some(p => p.specs.some(s => s.verifiedSource && /\d/.test(s.value))),
    scale: total <= 12 ? "few" : total <= 60 ? "medium" : "large",
    photoCoverage: coverage(dossier.products.filter(p => p.mediaAssets.some(m => !/\.svg($|[?#])/i.test(m.path))).length),
    specCoverage: coverage(dossier.products.filter(p => p.specs.some(s => s.verifiedSource && /\d/.test(s.value))).length),
    brands: Boolean(dossier.partnerBrands?.length),
    process: Boolean(dossier.processSteps?.length),
  };
}

/** 预研计划可复用到同类场景。发起任务时不加载本地资料原文或客户端传入的提示词。 */
export async function planSite(dossier: EnterpriseDossier, blueprint: TemplateBlueprint, options: DesignPlanningOptions): Promise<DesignPlan> {
  options.signal?.throwIfAborted();
  const home = blueprint.pageLayouts.find(p => p.pageType === "home");
  const initial =
    home?.sections.join() === DEFAULT_HOME_TEMPLATE_BLOCKS.join() ||
    home?.sections.join() === REGISTERED_CORE_BLOCKS.join();
  const brief = storefrontBrief(dossier);
  const layoutEditable = !blueprint.sourceUrl && !blueprint.reference && (options.applyPlannedLayout ?? initial);
  const candidates = layoutEditable ? options.skeletonCandidates ?? [] : [];
  const state: DesignPlan = {
    planning: "disabled", brief, applied: [], reviewStatus: "skipped", layoutEditable,
    // 没有模型或模型回执无效时，按本地匹配分最高的候选排版。
    ...(candidates.length ? { skeleton: { candidates, chosen: candidates[0].id, chosenBy: "fallback" as const } } : {}),
  };
  if (options.aiMode === "off") return state;
  if (options.aiMode === "source-refinement") return { ...state, planning: "source-refinement" };
  const agent = getAgentStatus();
  if (!agent.configured && !options.planningReceipt) return { ...state, planning: "unconfigured" };
  if (!options.planningReceipt) await options.beforeModel?.();
  try {
    const receipt = options.planningReceipt ? planReceiptSchema.parse(options.planningReceipt)
      : await requestStorefrontPlan(brief, options.signal, candidates);
    if (JSON.stringify(receipt.brief) !== JSON.stringify(brief) || (agent.configured && receipt.engine !== agent.engine)) {
      if (options.beforeModel) throw new AgentError("规划回执与任务配置不符");
      return { ...state, planning: "rejected" };
    }
    const picked = candidates.find(c => c.id === receipt.skeleton);
    return {
      ...state, planning: options.planningReceipt ? "reused" : "fresh",
      selection: receipt.selection, engine: receipt.engine, runId: receipt.runId,
      ...(picked ? { skeleton: { candidates, chosen: picked.id, chosenBy: "model" as const } } : {}),
    };
  } catch (error) {
    options.signal?.throwIfAborted();
    if (options.beforeModel) throw error instanceof AgentError ? error : new AgentError("规划回执未通过契约校验");
    return { ...state, planning: "rejected" };
  }
}

/** 排序固定平台区块，保留扩展区块，询盘永远在最后。 */
function orderSections(blueprint: TemplateBlueprint, pageType: "home" | "product-detail", priority: string[]) {
  const layout = blueprint.pageLayouts.find(l => l.pageType === pageType);
  if (!layout) return false;
  const next = [...new Set([...priority, ...layout.sections.filter(id => id !== "RfqInquiryFormBlock"), "RfqInquiryFormBlock"])];
  if (next.join() === layout.sections.join()) return false;
  layout.sections = next;
  return true;
}

/** 把骨架候选写入首页区块顺序与设计令牌；返回实际改动项。规划选定的首屏与卡片优先于候选默认值。 */
export function applySkeletonCandidate(blueprint: TemplateBlueprint, candidate: SkeletonCandidate,
  selection?: Pick<StorefrontSelection, "hero" | "cards">): string[] {
  const tokens = blueprint.designTokens;
  const applied: string[] = [];
  const specializedHeroes = new Set(["industrial-spec", "editorial-fullbleed", "bento-showcase"]);
  const nextHero = selection?.hero
    ?? (specializedHeroes.has(tokens.heroVariant) ? tokens.heroVariant : candidate.hero);
  const visual = {
    heroVariant: nextHero,
    cardStyle: selection?.cards ?? candidate.cards,
    storefrontSkeleton: candidate.archetype,
  };
  const editorial = candidate.archetype === "editorial";
  if (Object.entries(visual).some(([k, v]) => Reflect.get(tokens, k) !== v) ||
      (tokens.storefrontLayout === "editorial") !== editorial) {
    Object.assign(tokens, visual);
    if (editorial) tokens.storefrontLayout = "editorial";
    else Reflect.deleteProperty(tokens, "storefrontLayout");
    applied.push("visual");
  }
  const home = blueprint.pageLayouts.find(l => l.pageType === "home");
  if (home && home.sections.join() !== candidate.home.join()) {
    home.sections = [...candidate.home];
    applied.push("home");
  }
  return applied;
}

/** 已有骨架时，对话优化改变浏览路径只把对应入口提前，并重新套用骨架硬规则。 */
function shiftSkeletonJourney(plan: DesignPlan, blueprint: TemplateBlueprint, journey: StorefrontSelection["journey"]) {
  const home = blueprint.pageLayouts.find(l => l.pageType === "home");
  if (!home) return false;
  const leads = {
    collections: ["CategoryMatrixBlock", "ProductShowcaseGridBlock"],
    capabilities: ["FeatureHighlightsBlock", "FactoryProofGalleryBlock", "ProcessTimelineBlock"],
    comparison: ["ComparisonMatrixBlock"],
  }[journey];
  const lead = leads.find(b => home.sections.includes(b));
  if (!lead || home.sections.indexOf(lead) <= 2) return false;
  const moved = home.sections.filter(b => b !== lead);
  moved.splice(1, 0, lead);
  const { home: next } = enforceSkeletonRules(moved, {
    industry: plan.brief.industry, categories: plan.brief.grouped ? 2 : 1, products: 0,
    photoRatio: 0, specRatio: 0, available: home.sections,
  });
  if (next.join() === home.sections.join()) return false;
  home.sections = next;
  return true;
}

/** 把已验证的编排决定转为真实路由区块与设计令牌，未授权的参考站排序保持不变。 */
export function applySitePlan(plan: DesignPlan, blueprint: TemplateBlueprint) {
  if (!plan.layoutEditable) return;
  const chosen = plan.selection;
  const skeleton = plan.skeleton?.candidates.find(c => c.id === plan.skeleton?.chosen);
  if (skeleton) plan.applied.push(...applySkeletonCandidate(blueprint, skeleton, chosen));
  if (!chosen) return;
  const tokens = blueprint.designTokens;
  const active = tokens.storefrontSkeleton && tokens.storefrontSkeleton !== "standard";
  if (!skeleton) {
    const visual = {
      heroVariant: chosen.hero,
      cardStyle: chosen.cards,
      ...(!active && tokens.storefrontLayout === undefined && chosen.layout === "editorial" &&
          plan.brief.grouped && plan.brief.photography
        ? { storefrontLayout: "editorial" as const } : {}),
    };
    if (Object.entries(visual).some(([k, v]) => Reflect.get(tokens, k) !== v)) {
      Object.assign(tokens, visual);
      plan.applied.push("visual");
    }
    if (active) {
      if (shiftSkeletonJourney(plan, blueprint, chosen.journey)) plan.applied.push("home");
    } else {
      const evidence = ["FactoryProofGalleryBlock", "ProcessTimelineBlock"];
      if (chosen.proof === "process") evidence.reverse();
      const catalog = ["CategoryMatrixBlock", "ProductShowcaseGridBlock"];
      if (chosen.journey === "comparison" && plan.brief.specifications) catalog.unshift("ComparisonMatrixBlock");
      else catalog.push("ComparisonMatrixBlock");
      const story = ["FeatureHighlightsBlock", ...evidence, "BrandLogoWallBlock"];
      const sequence = chosen.journey === "capabilities" && plan.brief.facilities ? [...story, ...catalog] : [...catalog, ...story];
      if (orderSections(blueprint, "home", ["HeroMetricsBlock", ...sequence, "BuyerFaqAccordionBlock"])) plan.applied.push("home");
    }
  }
  const detail = ["FactoryProofGalleryBlock", "BuyerFaqAccordionBlock"];
  if (chosen.detail === "sampling") detail.reverse();
  if (orderSections(blueprint, "product-detail", ["HeroMetricsBlock", "ProductSpecTableBlock", ...detail])) plan.applied.push("product-detail");
}
/** 仅从该款原始证据中选取尚未解释的选购要点，允许有缺件的产品继续保持待复核。 */
function buyerQuestion(product: ProductEntity, kind: StorefrontSelection["question"], locales: string[]) {
  if (product.reviewNote || !product.sku || product.faqs.length >= 2 || locales.some(l => l !== "zh" && l !== "en")) return;
  const facts = kind === "features" ? product.attributes ?? [] : product.specs;
  for (const fact of facts) {
    if (!fact.verifiedSource.trim() || /^(range|category|collection|series)$/i.test(fact.key)) continue;
    const question: Record<string, string> = {};
    const answer: Record<string, string> = {};
    const supported = locales.every(locale => {
      const label = fact.label[locale]?.trim();
      const value = typeof fact.value === "string"
        ? [fact.value.trim(), "unit" in fact && fact.unit].filter(Boolean).join(" ")
        : fact.value[locale]?.trim();
      if (!label || !value || (locale === "en" && /[\u3400-\u9fff]/.test(label + value))) return false;
      question[locale] = locale === "zh" ? `选购 ${product.sku} 时，${label}如何确认？` : `What does the catalogue list for ${product.sku} under “${label}”?`;
      answer[locale] = locale === "zh" ? `${product.sku} 的${label}为${value.replace(/。$/, "")}。` : `${product.sku} — ${label}: ${value.replace(/\.$/, "")}.`;
      return !product.faqs.some(f =>
        normalizeFaq(f.question[locale] ?? "") === normalizeFaq(question[locale]) ||
        normalizeFaq(f.answer[locale] ?? "").includes(normalizeFaq(value)));
    });
    if (supported) return { question, answer, verifiedSource: fact.verifiedSource };
  }
}

/** 保存重复项的集合，避免全站任意一处重复就改写所有摘要。 */
function duplicateDescriptions(dossier: EnterpriseDossier) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const p of dossier.products) for (const locale of dossier.locales) {
    const key = locale + "/" + p.summaries[locale]?.trim().toLowerCase();
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return duplicates;
}

/** 复审发给模型的报告仅含可执行的枚举信号，故障路径和产品资料只在本地使用。 */
function reviewSignals(dossier: EnterpriseDossier, site: CompiledTenantSite): StorefrontSignals {
  return {
    delayedDirectory: site.pages.some(p => p.pageType === "home" && p.blocks.findIndex(b => b.blockType === "CategoryMatrixBlock") > 2),
    hasCategoryGaps: dossier.categories.some(c => dossier.locales.some(l => !c.descriptions?.[l]?.trim())),
    duplicateSummaries: duplicateDescriptions(dossier).size > 0,
    unansweredFeatures: dossier.products.some(p => buyerQuestion(p, "features", dossier.locales)),
    unansweredSpecs: dossier.products.some(p => buyerQuestion(p, "specifications", dossier.locales)),
    failedChecks: inspectStorefrontSkills(dossier, site).filter(c => c.failed).map(c => c.skill) as StorefrontSignals["failedChecks"],
  };
}

/** 局部补齐已有事实，保留审核状态、货号、图款关系、企业档案和管理员自定义信息。 */
function repair(plan: DesignPlan, decision: StorefrontReview, dossier: EnterpriseDossier, blueprint: TemplateBlueprint) {
  const changes = new Set<string>();
  if (plan.layoutEditable && plan.before?.delayedDirectory && decision.navigation === "categories-first") {
    if (orderSections(blueprint, "home", ["HeroMetricsBlock", "CategoryMatrixBlock"])) changes.add("categories-first");
  }
  if (decision.missingDescriptions === "category-summary" && plan.before?.hasCategoryGaps) {
    for (const c of dossier.categories) {
      const rows = dossier.products.filter(p => p.categorySlug === c.slug && !p.reviewNote);
      for (const lang of dossier.locales) {
        if (c.descriptions?.[lang]?.trim()) continue;
        const names = rows.map(p => p.names[lang]?.trim()).filter(Boolean).slice(0, 3);
        if (!names.length) continue;
        c.descriptions ??= {};
        c.descriptions[lang] = names.join(lang === "zh" ? "、" : ", ");
        changes.add("category-summary");
      }
    }
  }
  const duplicates = duplicateDescriptions(dossier);
  for (const p of dossier.products) {
    if (p.reviewNote || !p.sku) continue;
    if (decision.duplicateSummaries === "append-model") {
      for (const lang of dossier.locales) {
        const summary = p.summaries[lang];
        if (summary && duplicates.has(lang + "/" + summary.trim().toLowerCase()) && !summary.includes(p.sku)) {
          p.summaries[lang] = p.sku + " · " + summary;
          changes.add("append-model");
        }
      }
    }
    if (decision.productFaq !== "keep") {
      const faq = buyerQuestion(p, decision.productFaq, dossier.locales);
      if (faq) {
        p.faqs.push(faq);
        changes.add("product-faq:" + decision.productFaq);
      }
    }
  }
  return [...changes];
}

/** 只执行一轮受约束修复。预编译后再次跑技能与 SEO 审计，新增问题时舍弃本轮补丁。 */
export async function reviewSitePlan(plan: DesignPlan, dossier: EnterpriseDossier, blueprint: TemplateBlueprint,
  preview: CompiledTenantSite, signal?: AbortSignal, beforeModel?: () => Promise<void>) {
  signal?.throwIfAborted();
  plan.before = reviewSignals(dossier, preview);
  plan.after = plan.before;
  if (!plan.selection || !getAgentStatus().configured) return preview;
  await beforeModel?.();
  try {
    plan.review = await requestStorefrontReview(plan.selection, plan.before, signal);
  } catch (error) {
    signal?.throwIfAborted();
    if (beforeModel) throw error instanceof AgentError ? error : new AgentError("复审回执未通过契约校验");
    plan.reviewStatus = "rejected";
    return preview;
  }
  const candidate = structuredClone(dossier);
  const candidateBlueprint = structuredClone(blueprint);
  const actions = repair(plan, plan.review.selection, candidate, candidateBlueprint);
  if (!actions.length) {
    plan.reviewStatus = "unchanged";
    return preview;
  }
  let revised: CompiledTenantSite;
  try {
    revised = new SiteGeneratorEngine().compileSiteManifest(candidate, candidateBlueprint);
  } catch {
    // 本地原始清单已经通过编译。若可选修复触发区块约束，丢弃副本并保留初版。
    plan.reviewStatus = "rolled-back";
    return preview;
  }
  const audit = new SeoGeoAuditor();
  const baseline = audit.auditCompiledSite(preview);
  const result = audit.auditCompiledSite(revised);
  const oldChecks = inspectStorefrontSkills(dossier, preview);
  const regressions = inspectStorefrontSkills(candidate, revised).some(c =>
    c.failed > (oldChecks.find(b => b.skill === c.skill)?.failed ?? 0));
  if (regressions || result.confirmedBlockers.length > baseline.confirmedBlockers.length || result.overallScore < baseline.overallScore) {
    plan.reviewStatus = "rolled-back";
    return preview;
  }
  Object.assign(dossier, candidate);
  Object.assign(blueprint, candidateBlueprint);
  plan.reviewStatus = "applied";
  plan.applied.push(...actions);
  plan.after = reviewSignals(dossier, revised);
  return revised;
}
