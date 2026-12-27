/**
 * @file 整站骨架检索与融合：从参考页只抽取结构（区块顺序、首屏类型、节奏、导航），
 * 按位置投票与硬规则把样本融合成 2–3 个首页骨架候选。只重组平台已有区块，不生成文字。
 */
import type {
  EnterpriseDossier,
  SkeletonArchetype,
  SkeletonCandidate,
  SkeletonSample,
} from "@siteforge/contracts";
import { analyzeReferencePage } from "./reference-style";

const HERO = "HeroMetricsBlock";
const RFQ = "RfqInquiryFormBlock";
const CATEGORY = "CategoryMatrixBlock";
const SHOWCASE = "ProductShowcaseGridBlock";
const COMPARISON = "ComparisonMatrixBlock";

/** 首页可参与排布的平台区块（主视觉与询盘位置固定）。 */
export const HOME_SKELETON_BODY_BLOCKS = [
  CATEGORY, SHOWCASE, COMPARISON, "FeatureHighlightsBlock", "FactoryProofGalleryBlock",
  "ProcessTimelineBlock", "BrandLogoWallBlock", "CaseStudiesBlock", "ResourceDownloadsBlock",
  "TestimonialsBlock", "MediaStoryBlock", "BuyerFaqAccordionBlock",
] as const;

/** 平台尚无对应区块、只记录为后续候选的参考站区块类别。 */
const FUTURE_PATTERNS = new Set(["news"]);

/** 参考站区块类别到平台区块的映射；第二次出现的 products 视为产品画廊。 */
const PATTERN_BLOCK: Record<string, string | null> = {
  hero: HERO,
  features: "FeatureHighlightsBlock",
  products: CATEGORY,
  specs: COMPARISON,
  comparison: COMPARISON,
  about: "FactoryProofGalleryBlock",
  certifications: "FactoryProofGalleryBlock",
  // 数字条带在平台中由实力证明区块承载。
  stats: "FactoryProofGalleryBlock",
  process: "ProcessTimelineBlock",
  logos: "BrandLogoWallBlock",
  cases: "CaseStudiesBlock",
  testimonials: "TestimonialsBlock",
  video: "MediaStoryBlock",
  faq: "BuyerFaqAccordionBlock",
  contact: RFQ,
};

interface ArchetypePrior {
  order: string[];
  hero: SkeletonCandidate["hero"];
  cards: SkeletonCandidate["cards"];
}

/** 四种骨架原型的先验顺序与视觉默认值，样本投票在此基础上调整。 */
export const SKELETON_PRIORS: Record<SkeletonArchetype, ArchetypePrior> = {
  "industrial-precision": {
    order: [SHOWCASE, CATEGORY, "FeatureHighlightsBlock", "FactoryProofGalleryBlock", COMPARISON, "ProcessTimelineBlock", "BrandLogoWallBlock", "BuyerFaqAccordionBlock"],
    hero: "industrial-spec", cards: "bordered",
  },
  "brand-catalogue": {
    order: [SHOWCASE, CATEGORY, "BrandLogoWallBlock", "FeatureHighlightsBlock", "FactoryProofGalleryBlock", "ProcessTimelineBlock", "BuyerFaqAccordionBlock", COMPARISON],
    hero: "centered", cards: "flat",
  },
  "conversion-landing": {
    order: ["BrandLogoWallBlock", "FeatureHighlightsBlock", CATEGORY, SHOWCASE, "ProcessTimelineBlock", "BuyerFaqAccordionBlock", "FactoryProofGalleryBlock", COMPARISON],
    hero: "banner", cards: "elevated",
  },
  editorial: {
    order: [SHOWCASE, CATEGORY, "ProcessTimelineBlock", "FactoryProofGalleryBlock", "BrandLogoWallBlock", "FeatureHighlightsBlock", "BuyerFaqAccordionBlock", COMPARISON],
    hero: "split", cards: "flat",
  },
};

/** 标杆站榜单维度对应的骨架原型；其余维度按结构判断。 */
const DIMENSION_ARCHETYPE: Record<string, SkeletonArchetype> = {
  "industrial-b2b": "industrial-precision",
  "design-leaders": "brand-catalogue",
  "cro-conversion": "conversion-landing",
};

/** 检索与融合所需的站点特征，只含数量比例与可用区块，不含企业身份。 */
export interface SkeletonFeatures {
  industry: string;
  categories: number;
  products: number;
  /** 有实拍图（非 SVG）的产品占比。 */
  photoRatio: number;
  /** 有带出处数值参数的产品占比。 */
  specRatio: number;
  /** 生成器当前能填出内容的首页区块。 */
  available: string[];
}

/** 从档案与预编译首页统计骨架特征。 */
export function skeletonFeatures(dossier: EnterpriseDossier, available: string[]): SkeletonFeatures {
  const total = dossier.products.length || 1;
  const photo = dossier.products.filter((p) => p.mediaAssets.some((m) => !/\.svg($|[?#])/i.test(m.path))).length;
  const specs = dossier.products.filter((p) => p.specs.some((s) => s.verifiedSource?.trim() && /\d/.test(s.value))).length;
  return {
    industry: dossier.industry ?? "general",
    categories: dossier.categories.length,
    products: dossier.products.length,
    photoRatio: dossier.products.length ? photo / total : 0,
    specRatio: dossier.products.length ? specs / total : 0,
    available: [...new Set(available)],
  };
}

/** 按维度或结构判断样本属于哪种骨架原型。 */
function classifyArchetype(dimension: string | undefined, blocks: string[], patterns: string[]): SkeletonArchetype {
  if (dimension && DIMENSION_ARCHETYPE[dimension]) return DIMENSION_ARCHETYPE[dimension];
  if (blocks.includes(COMPARISON)) return "industrial-precision";
  const contact = patterns.indexOf("contact");
  if (patterns.length <= 6 || (contact >= 0 && contact < patterns.length / 2)) return "conversion-landing";
  return "brand-catalogue";
}

export interface SkeletonSampleMeta {
  id: string;
  url: string;
  source: SkeletonSample["source"];
  dimension?: string;
}

/** 从参考页抽取结构样本；页面文字只用于分类，不写入样本。 */
export function extractSkeletonSample(html: string, css: string[], meta: SkeletonSampleMeta, capturedAt: string): SkeletonSample {
  const analysis = analyzeReferencePage(html, css);
  const patterns = analysis.sections.map((s) => s.pattern as string).slice(0, 40);
  const blocks: string[] = [];
  for (const pattern of patterns) {
    let block = PATTERN_BLOCK[pattern];
    if (block === CATEGORY && blocks.includes(CATEGORY)) block = SHOWCASE;
    if (block && !blocks.includes(block)) blocks.push(block);
  }
  const hero = analysis.tokenSources.heroVariant !== "default" ? analysis.designTokens.heroVariant : undefined;
  const cards = analysis.tokenSources.cardStyle !== "default" ? analysis.designTokens.cardStyle : undefined;
  // 至少识别出一个可排布区块且页面有足够分段时才算有效结构；未识别的分段仍体现节奏。
  const usable = blocks.some((b) => b !== HERO && b !== RFQ) && patterns.length >= 4;
  return {
    ...meta,
    archetype: classifyArchetype(meta.dimension, blocks, patterns),
    status: usable ? "ok" : "failed",
    ...(usable ? {} : { reason: "页面可识别的区块不足" }),
    captured_at: capturedAt,
    blocks,
    patterns,
    ...(hero ? { hero_variant: hero } : {}),
    ...(cards ? { card_style: cards } : {}),
    nav_kinds: analysis.navKinds.slice(0, 20),
    rhythm: patterns.length >= 10 ? "dense" : patterns.length <= 5 ? "airy" : "balanced",
    unmapped: [...new Set(patterns.filter((p) => FUTURE_PATTERNS.has(p)))],
  };
}

/** 抓取失败或遇到人机校验时登记的空样本，供下次刷新与运行记录展示。 */
export function unavailableSkeletonSample(meta: SkeletonSampleMeta, status: "blocked" | "failed", reason: string, capturedAt: string): SkeletonSample {
  return {
    ...meta, archetype: DIMENSION_ARCHETYPE[meta.dimension ?? ""] ?? "brand-catalogue", status,
    reason: reason.slice(0, 200), captured_at: capturedAt, blocks: [], patterns: [], nav_kinds: [], rhythm: "balanced", unmapped: [],
  };
}

/** 当前站点适用的骨架原型；图册版式要求多品类且至少一半产品有实拍图。 */
export function eligibleArchetypes(features: SkeletonFeatures): SkeletonArchetype[] {
  const all: SkeletonArchetype[] = ["industrial-precision", "brand-catalogue", "conversion-landing"];
  return features.photoRatio >= 0.5 && features.categories > 1 ? [...all, "editorial"] : all;
}

/** 样本与站点的相关度：同类原型、行业相关维度与新鲜度加分。 */
function relevance(sample: SkeletonSample, features: SkeletonFeatures, now: number): number {
  let score = eligibleArchetypes(features).includes(sample.archetype) ? 1 : 0;
  if (sample.dimension === "industrial-b2b" && ["industrial", "components"].includes(features.industry)) score += 1;
  if (sample.dimension === "design-leaders" && (features.industry === "apparel" || features.photoRatio >= 0.5)) score += 1;
  if (sample.dimension === "cro-conversion") score += 0.5;
  if (sample.source === "admin") score += 0.5;
  if (now - Date.parse(sample.captured_at) < 30 * 86_400_000) score += 0.5;
  return score;
}

/** 从骨架库检索最相关的可用样本（默认最多 8 个）。 */
export function retrieveSkeletonSamples(samples: SkeletonSample[], features: SkeletonFeatures, limit = 8, now = Date.now()): SkeletonSample[] {
  return samples
    .filter((s) => s.status === "ok" && s.blocks.some((b) => b !== HERO && b !== RFQ))
    .map((s) => ({ s, score: relevance(s, features, now) }))
    .sort((a, b) => b.score - a.score || b.s.captured_at.localeCompare(a.s.captured_at))
    .slice(0, limit)
    .map(({ s }) => s);
}

/** 硬规则：主视觉第一、询盘最后、隐藏无内容区块，多品类时分类入口与行业必需区块进入前 3。 */
export function enforceSkeletonRules(order: string[], features: SkeletonFeatures): { home: string[]; rules: string[] } {
  const rules = ["hero-first", "rfq-last"];
  let body = [...new Set(order)].filter((b) => b !== HERO && b !== RFQ);
  for (const hidden of body.filter((b) => !features.available.includes(b))) rules.push("hide-empty:" + hidden);
  body = body.filter((b) => features.available.includes(b));
  const required: string[] = [];
  if (features.industry === "apparel" && body.includes(SHOWCASE)) required.push(SHOWCASE);
  if (features.industry === "components" && body.includes(COMPARISON)) required.push(COMPARISON);
  if (features.categories > 1 && body.includes(CATEGORY)) required.push(CATEGORY);
  const slots = 2;
  for (const block of required) {
    if (body.indexOf(block) < slots) continue;
    body.splice(body.indexOf(block), 1);
    let at = slots - 1;
    while (at > 0 && required.includes(body[at])) at--;
    body.splice(at, 0, block);
    rules.push((block === CATEGORY ? "categories-top3:" : "industry-top3:") + block);
  }
  return { home: [HERO, ...body, RFQ], rules };
}

/** 骨架原型与站点特征的匹配分，样本支持度最多加 1 分。 */
function archetypeFit(archetype: SkeletonArchetype, f: SkeletonFeatures, support: number): number {
  const has = (block: string) => f.available.includes(block);
  const base = {
    "industrial-precision": 1 + 3 * f.specRatio + (["components", "industrial"].includes(f.industry) ? 1 : 0) + (has(COMPARISON) ? 0.5 : 0),
    "brand-catalogue": 1 + 3 * f.photoRatio + (f.industry === "apparel" ? 1 : 0) + (has("BrandLogoWallBlock") ? 0.5 : 0),
    "conversion-landing": 1.5 + (f.products <= 24 ? 0.5 : 0) + (has("BuyerFaqAccordionBlock") ? 0.3 : 0) + (f.photoRatio < 0.3 && f.specRatio < 0.3 ? 1 : 0),
    editorial: 0.8 + 3 * f.photoRatio + (f.industry === "apparel" ? 1 : 0),
  }[archetype];
  return Math.round((base + Math.min(1, support * 0.25)) * 100) / 100;
}

/** 同类样本中出现最多的取值，平局或没有样本时用先验值。 */
function majority<T extends string>(values: Array<T | undefined>, fallback: T): T {
  const counts = new Map<T, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return ranked.length && (ranked.length === 1 || ranked[0][1] > ranked[1][1]) ? ranked[0][0] : fallback;
}

/**
 * 位置投票融合：每个区块的位置 = 0.6 × 原型先验位置 + 0.4 × 样本加权平均位置（同原型样本权重 2），
 * 再套用硬规则，按匹配分取前 max 个候选。
 */
export function fuseSkeletonCandidates(samples: SkeletonSample[], features: SkeletonFeatures, max = 3): {
  candidates: SkeletonCandidate[];
  futurePatterns: string[];
} {
  const usable = samples.filter((s) => s.status === "ok");
  const candidates = eligibleArchetypes(features).map((archetype): SkeletonCandidate => {
    const prior = SKELETON_PRIORS[archetype];
    const votes = new Map<string, { sum: number; weight: number }>();
    let voters = 0;
    for (const sample of usable) {
      const body = sample.blocks.filter((b) => b !== HERO && b !== RFQ);
      if (!body.length) continue;
      voters++;
      const weight = sample.archetype === archetype ? 2 : 1;
      body.forEach((block, i) => {
        const v = votes.get(block) ?? { sum: 0, weight: 0 };
        v.sum += weight * (body.length === 1 ? 0.5 : i / (body.length - 1));
        v.weight += weight;
        votes.set(block, v);
      });
    }
    const last = Math.max(1, prior.order.length - 1);
    const position = (block: string) => {
      const p = prior.order.indexOf(block);
      const priorPos = p >= 0 ? p / last : 1;
      const v = votes.get(block);
      return v ? 0.6 * priorPos + 0.4 * (v.sum / v.weight) : priorPos;
    };
    const order = [...HOME_SKELETON_BODY_BLOCKS].sort((a, b) => position(a) - position(b));
    const { home, rules } = enforceSkeletonRules(order, features);
    const same = usable.filter((s) => s.archetype === archetype);
    return {
      id: archetype,
      archetype,
      home,
      hero: majority(same.map((s) => s.hero_variant), prior.hero),
      cards: majority(same.map((s) => s.card_style), prior.cards),
      fit: archetypeFit(archetype, features, same.length),
      votes: voters,
      rules: rules.slice(0, 20),
    };
  });
  candidates.sort((a, b) => b.fit - a.fit);
  return {
    candidates: candidates.slice(0, Math.max(2, Math.min(3, max))),
    futurePatterns: [...new Set(usable.flatMap((s) => s.unmapped))].slice(0, 20),
  };
}

/** 由骨架首页顺序推出浏览路径，供对话优化沿用同一口径。 */
export function journeyOfSkeleton(home: string[]): "collections" | "capabilities" | "comparison" {
  const lead = home.find((b) => b !== HERO && b !== "BrandLogoWallBlock");
  if (lead === COMPARISON) return "comparison";
  if (lead === CATEGORY || lead === SHOWCASE) return "collections";
  return "capabilities";
}
