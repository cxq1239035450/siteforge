import { z } from "zod";
import * as agentAdapter from "@siteforge/adapters/src/agent";
import type { AgentImageInput } from "@siteforge/adapters/src/agent";
import {
  BlockColumnsEnum,
  BlockMediaRatioEnum,
  BlockToneEnum,
  ButtonStyleEnum,
  DensityEnum,
  FooterLayoutEnum,
  HeaderLayoutEnum,
  IndustryKindEnum,
  MediaFrameEnum,
  ScopedModulePatchSchema,
  SectionRhythmEnum,
  StorefrontSelectionSchema,
  SurfaceMoodEnum,
  TypographyMoodEnum,
  type BlockPresentation,
  type LocaleEditScope,
  type ScopedModulePatch,
  type SiteMediaAssetItem,
  type SkeletonCandidate,
  type StudioTargetDescriptor,
} from "@siteforge/contracts";
import { storefrontSkillGuidance } from "./storefront-skills";

const { getAgentStatus, runAgentTask } = agentAdapter;

/** 安全探测当前解析 Agent 是否支持多模态读图，兼容仅模拟文本接口的测试替身。 */
function safeAgentSupportsImages(): boolean {
  try {
    return typeof agentAdapter.agentSupportsImages === "function"
      ? agentAdapter.agentSupportsImages()
      : false;
  } catch {
    return false;
  }
}

/** 仅允许无客户身份的行业和版型特征进入设计提示词。 */
const briefSchema = z.object({
  industry: IndustryKindEnum,
  grouped: z.boolean(),
  photography: z.boolean(),
  facilities: z.boolean(),
  specifications: z.boolean(),
  /** 风格特征：产品规模、实拍图与参数覆盖率，以及是否有品牌背书和工艺流程。 */
  scale: z.enum(["few", "medium", "large"]),
  photoCoverage: z.enum(["none", "partial", "full"]),
  specCoverage: z.enum(["none", "partial", "full"]),
  brands: z.boolean(),
  process: z.boolean(),
}).strict();

export type StorefrontBrief = z.infer<typeof briefSchema>;

const decisions = StorefrontSelectionSchema.shape;

const reviewDecisions = {
  navigation: z.enum(["categories-first", "keep"]),
  productFaq: z.enum(["features", "specifications", "keep"]),
  missingDescriptions: z.enum(["category-summary", "keep"]),
  duplicateSummaries: z.enum(["append-model", "keep"]),
};

const reviewSignals = z.object({
  delayedDirectory: z.boolean(),
  hasCategoryGaps: z.boolean(),
  duplicateSummaries: z.boolean(),
  unansweredFeatures: z.boolean(),
  unansweredSpecs: z.boolean(),
  failedChecks: z.array(z.enum(["seo-audit", "site-architecture", "copywriting", "cro", "schema", "ai-seo", "modern-web-guidance"])),
}).strict();

export type StorefrontSignals = z.infer<typeof reviewSignals>;
const planSchema = z.object(decisions).strict();
export type StorefrontSelection = z.infer<typeof planSchema>;
const reviewSchema = z.object(reviewDecisions).strict();
export type StorefrontReview = z.infer<typeof reviewSchema>;

const decisionEnvelope = z.object({
  engine: z.string().trim().min(1).max(100),
  runId: z.string().trim().min(1).max(256),
}).strict();

export const planReceiptSchema = decisionEnvelope.extend({
  version: z.literal("storefront-v1"),
  brief: briefSchema,
  selection: planSchema,
  /** 模型从本地候选中挑选的首页骨架编号。 */
  skeleton: z.string().max(40).optional(),
});
export type PlanReceipt = z.infer<typeof planReceiptSchema>;

/** 由决策枚举发出严格结构契约，输出不能包含网址、代码、事实或自由营销文案。 */
function decisionContract(shape: typeof decisions | typeof reviewDecisions) {
  return {
    type: "object",
    additionalProperties: false,
    required: Object.keys(shape),
    properties: Object.fromEntries(Object.entries(shape).map(([key, schema]) =>
      [key, { type: "string", enum: schema.options }])),
  };
}

const direction = [
  "你负责 B2B 独立站信息架构与排版，仅返回给定枚举。无需工具、外部资料、客户信息或自由文本。",
  "按 Pentagram 的精简导航和多维索引组织浏览与检索。借鉴 Nike 的单幅主视觉、短标题与主动作，紧接系列入口。",
  "按 Patagonia 的方法把每项证据和对应生产地点放在一起。按 Awwwards 的移动交互关注点保持搜索易见、触控充分、键盘可用。",
  "只采用通用设计原则。所有实体、图片、问答、数字与翻译由本地按逐款证据绑定。",
].join("\n");

const SKELETON_GUIDE = [
  "首页骨架候选由本地按骨架库样本投票与硬规则生成，你只能从 candidates 的 id 中选一个 skeleton。",
  "industrial-precision 工业精密：参数对比与目录靠前、编号分节、紧凑方正，适合参数充足的工业品。",
  "brand-catalogue 品牌画册：大留白、居中大标题、产品画廊领衔，适合实拍图充足、注重品牌感的品类。",
  "conversion-landing 高转化落地页：信任条紧跟首屏、短节奏、询盘区强化，适合图片或参数不足、以询盘为主的站点。",
  "editorial 图册目录：多品类实拍图目录与筛选。fit 是本地匹配分，可参考但不必选最高。hero 与 cards 一般沿用所选候选的默认值。",
].join("\n");

/** 候选骨架发给模型时只保留编号、原型、区块顺序与匹配分，不含任何站点文字。 */
function candidateBrief(candidates: SkeletonCandidate[]) {
  return candidates.map(({ id, archetype, home, hero, cards, fit }) => ({ id, archetype, home, hero, cards, fit }));
}

/** 有骨架候选时由 skeleton 取代 layout：版式由所选骨架决定，模型不再单独选择。 */
function planContract(candidates: SkeletonCandidate[]) {
  const base = decisionContract(decisions);
  if (!candidates.length) return base;
  const properties = Object.fromEntries(Object.entries(base.properties).filter(([key]) => key !== "layout"));
  return {
    ...base,
    required: [...base.required.filter((key) => key !== "layout"), "skeleton"],
    properties: { ...properties, skeleton: { type: "string", enum: candidates.map((c) => c.id) } },
  };
}

/** 为行业场景规划首页、详情和证据优先级。调用只接收严格白名单与本地骨架候选，不读企业档案或本地技能文件。 */
export async function requestStorefrontPlan(input: StorefrontBrief, signal?: AbortSignal, candidates: SkeletonCandidate[] = []): Promise<PlanReceipt> {
  signal?.throwIfAborted();
  const brief = briefSchema.parse(input);
  if (!getAgentStatus().configured) throw new Error("未配置规划引擎");
  const prompt = [
    direction, storefrontSkillGuidance(),
    "有多类商品时优先 collections，统一数值参数充足时考虑 comparison，以工厂合作为主时考虑 capabilities。",
    candidates.length ? SKELETON_GUIDE
      : "layout：多品类且实拍图充足（photoCoverage 为 full 或 partial）时可用 editorial 目录，否则用 standard。",
    "选择首屏版式及商品卡处理，保证内容层次清楚。",
    "详情先呈现产品证据。detail 决定表格后先呈现选样问答 sampling 还是工厂证据 evidence。question 选择定性特征或数值规格作为问答依据。proof 决定先呈现设施还是工艺。",
    JSON.stringify(candidates.length ? { brief, candidates: candidateBrief(candidates) } : brief),
  ].join("\n");
  const { text, engine, runId } = await runAgentTask(prompt, signal, planContract(candidates));
  signal?.throwIfAborted();
  const raw = JSON.parse(text) as Record<string, unknown>;
  const picked = candidates.find((c) => c.id === raw.skeleton);
  const rest = Object.fromEntries(Object.entries(raw).filter(([key]) => key !== "skeleton"));
  const selection = candidates.length ? { ...rest, layout: picked?.archetype === "editorial" ? "editorial" : "standard" } : rest;
  return planReceiptSchema.parse({
    version: "storefront-v1", engine, runId, brief, selection, ...(picked ? { skeleton: picked.id } : {}),
  });
}

/** 复审只传入合法的规划选项与是否发现问题，不发送路由、页面片段或数量。 */
export async function requestStorefrontReview(plan: StorefrontSelection, findings: StorefrontSignals, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const selection = planSchema.parse(plan);
  const signals = reviewSignals.parse(findings);
  const prompt = [
    direction, storefrontSkillGuidance(),
    "根据本地预编译检查结果选出必要的修复动作。只在对应问题存在时选择动作，其他用 keep。",
    "delayedDirectory 可将目录移到主视觉后。hasCategoryGaps 可用分类内现有商品名填补空白分类摘要。",
    "duplicateSummaries 可在重复产品摘要中补充本款编码。unansweredFeatures 或 unansweredSpecs 可用逐款原件支持的对应事实解答采购问题，无直接证据则保留人工核验。",
    JSON.stringify({ selection, signals }),
  ].join("\n");
  const { text, engine, runId } = await runAgentTask(prompt, signal, decisionContract(reviewDecisions));
  signal?.throwIfAborted();
  return { ...decisionEnvelope.parse({ engine, runId }), selection: reviewSchema.parse(JSON.parse(text)) };
}

const adjustKeep = (values: readonly [string, ...string[]]) => z.enum([...values, "keep"] as [string, ...string[]]);
const adjustmentSchema = z.object({
  hero: adjustKeep(decisions.hero.options),
  cards: adjustKeep(decisions.cards.options),
  journey: adjustKeep(decisions.journey.options),
  detail: adjustKeep(decisions.detail.options),
  header_layout: adjustKeep(HeaderLayoutEnum.options).default("keep"),
  footer_layout: adjustKeep(FooterLayoutEnum.options).default("keep"),
  surface_mood: adjustKeep(SurfaceMoodEnum.options).default("keep"),
  density: adjustKeep(DensityEnum.options).default("keep"),
  section_rhythm: adjustKeep(SectionRhythmEnum.options).default("keep"),
  button_style: adjustKeep(ButtonStyleEnum.options).default("keep"),
  media_frame: adjustKeep(MediaFrameEnum.options).default("keep"),
  typography_mood: adjustKeep(TypographyMoodEnum.options).default("keep"),
  primary_color: z.string().trim().max(16),
  accent_color: z.string().trim().max(16),
  reply: z.string().trim().max(300),
}).strict();
export type StorefrontAdjustment = z.infer<typeof adjustmentSchema>;

const ADJUSTMENT_ENUM_KEYS = [
  "hero",
  "cards",
  "journey",
  "detail",
  "header_layout",
  "footer_layout",
  "surface_mood",
  "density",
  "section_rhythm",
  "button_style",
  "media_frame",
  "typography_mood",
] as const;

const ADJUSTMENT_ENUM_OPTIONS: Record<(typeof ADJUSTMENT_ENUM_KEYS)[number], readonly string[]> = {
  hero: [...decisions.hero.options, "keep"],
  cards: [...decisions.cards.options, "keep"],
  journey: [...decisions.journey.options, "keep"],
  detail: [...decisions.detail.options, "keep"],
  header_layout: [...HeaderLayoutEnum.options, "keep"],
  footer_layout: [...FooterLayoutEnum.options, "keep"],
  surface_mood: [...SurfaceMoodEnum.options, "keep"],
  density: [...DensityEnum.options, "keep"],
  section_rhythm: [...SectionRhythmEnum.options, "keep"],
  button_style: [...ButtonStyleEnum.options, "keep"],
  media_frame: [...MediaFrameEnum.options, "keep"],
  typography_mood: [...TypographyMoodEnum.options, "keep"],
};

/** 对话调整的结构契约：版式与风格枚举可选 keep，颜色与一句中文说明为短字符串。 */
const adjustmentContract = {
  type: "object",
  additionalProperties: false,
  required: Object.keys(adjustmentSchema.shape),
  properties: {
    ...Object.fromEntries(ADJUSTMENT_ENUM_KEYS.map((key) =>
      [key, { type: "string", enum: ADJUSTMENT_ENUM_OPTIONS[key] }])),
    primary_color: { type: "string", description: "#RRGGBB 或 keep" },
    accent_color: { type: "string", description: "#RRGGBB 或 keep" },
    reply: { type: "string", description: "一句中文说明本次调整或无法调整的原因，不超过 80 字" },
  },
};

/** 把管理员的一句话转成版式、视觉气质与配色；只发送当前选择、无身份行业特征与原话，不读企业档案。 */
export async function requestStorefrontAdjustment(input: {
  brief: StorefrontBrief;
  current: Pick<StorefrontSelection, "hero" | "cards" | "journey" | "detail">;
  colors: { primary_color: string; accent_color: string };
  visual?: {
    header_layout?: string;
    footer_layout?: string;
    surface_mood?: string;
    density?: string;
    section_rhythm?: string;
    button_style?: string;
    media_frame?: string;
    typography_mood?: string;
  };
  message: string;
}, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!getAgentStatus().configured) throw new Error("未配置规划引擎");
  const prompt = [
    "你负责按管理员的一句话调整 B2B 独立站的版式、视觉气质与配色，只返回给定结构。无需工具或外部资料。",
    "只能修改给定枚举字段与 primary_color、accent_color 两个颜色；不需要改的字段返回 keep。",
    "hero: split 左文右图，banner 整幅主色渐变色块且白字，centered 居中标题，editorial-fullbleed 全幅画册深底首屏，bento-showcase 拼盘网格首屏，industrial-spec 工业规格总览首屏。",
    "header_layout: utility-industrial 顶部联络条双层工业页头，clean-floating 单层极简胶囊悬浮页头，centered-editorial 居中品牌字标画册页头，split-enterprise 左置品牌导航企业页头。",
    "footer_layout: enterprise-4col 四栏工业页脚，cta-banded 顶部询盘横幅转化页脚，minimal-editorial 极简画册单行页脚，compact-3col 紧凑三栏页脚。",
    "cards: flat 无边框，bordered 描边，elevated 投影浮起。",
    "surface_mood: clean-white 纯白清爽，warm-editorial 暖调画册，industrial-grid 精密网格，dark-tech 深色科技暗夜。",
    "density: airy 大留白，balanced 标准，compact 紧凑高密度。section_rhythm: uniform 统一，alternating-tint 交替浅底，high-contrast-bands 深色对比节律带。",
    "button_style: solid 实心，pill 胶囊，outline-mono 工业线框等宽，underline-editorial 编辑部底线。media_frame: edge-to-edge 满出血，framed-border 画框，studio-cutout 棚拍留白。typography_mood: modern-sans 现代无衬线，editorial-serif 优雅衬线，technical-mono 工程等宽，geometric-bold 粗黑几何。",
    "journey: collections 首页先展示系列与产品目录，capabilities 先展示工厂能力与工艺，comparison 先展示参数对比表。detail: evidence 详情页参数表后先放工厂证据，sampling 先放选样问答。",
    "颜色用 #RRGGBB。主色作为白字背景，与白色对比度须不低于 4.5；强调色与白色对比度须不低于 3。偏亮的颜色请改用同色相的深色版本。",
    "不能修改文字、产品、参数、图片或公司事实。若要求涉及这些，相关字段返回 keep，并在 reply 中说明需要通过补充资料流程处理。",
    "reply 用一句中文说明做了什么调整，不超过 80 字。",
    JSON.stringify({
      brief: briefSchema.parse(input.brief),
      current: input.current,
      colors: input.colors,
      ...(input.visual ? { visual: input.visual } : {}),
      message: input.message.slice(0, 500),
    }),
  ].join("\n");
  const { text, engine, runId } = await runAgentTask(prompt, signal, adjustmentContract);
  signal?.throwIfAborted();
  return { ...decisionEnvelope.parse({ engine, runId }), adjustment: adjustmentSchema.parse(JSON.parse(text)) };
}

const blockAdjustmentSchema = z
  .object({
    variant: z.string().trim().min(1).max(40),
    tone: adjustKeep(BlockToneEnum.options),
    columns: adjustKeep(BlockColumnsEnum.options),
    media_ratio: adjustKeep(BlockMediaRatioEnum.options),
    reply: z.string().trim().max(300),
  })
  .strict();
export type BlockAdjustment = z.infer<typeof blockAdjustmentSchema>;

/** 针对单个选中区块解读管理员的一句话，只输出该区块合法的 presentation JSON Patch。 */
export async function requestBlockAdjustment(
  input: {
    brief: StorefrontBrief;
    blockId: string;
    blockType: string;
    allowedVariants: string[];
    current: BlockPresentation;
    message: string;
  },
  signal?: AbortSignal
) {
  signal?.throwIfAborted();
  if (!getAgentStatus().configured) throw new Error("未配置规划引擎");
  const variantOptions = [...new Set([...input.allowedVariants, "keep"])];
  const contract = {
    type: "object",
    additionalProperties: false,
    required: ["variant", "tone", "columns", "media_ratio", "reply"],
    properties: {
      variant: { type: "string", enum: variantOptions },
      tone: { type: "string", enum: [...BlockToneEnum.options, "keep"] },
      columns: { type: "string", enum: [...BlockColumnsEnum.options, "keep"] },
      media_ratio: { type: "string", enum: [...BlockMediaRatioEnum.options, "keep"] },
      reply: { type: "string", description: "一句中文说明对该区块做了什么调整，不超过 80 字" },
    },
  };
  const prompt = [
    "你负责根据管理员的一句话，只调整单个选中区块的视觉表现（variant、tone、columns、media_ratio），不需要改的字段返回 keep。",
    "绝不修改任何文字、产品事实、参数或链接。若用户要求改事实文案，所有字段返回 keep 并在 reply 说明需在资料档案中修改。",
    "tone: default 默认底色，tinted 柔和表面色，dark 深主色配白字，brand 品牌渐变色配白字。",
    "columns: 2/3/4 网格列数；media_ratio: auto/16:9/4:3/1:1/3:4 图片裁切画幅。",
    JSON.stringify({
      brief: briefSchema.parse(input.brief),
      block_id: input.blockId,
      block_type: input.blockType,
      allowed_variants: input.allowedVariants,
      current: input.current,
      message: input.message.slice(0, 500),
    }),
  ].join("\n");
  const { text, engine, runId } = await runAgentTask(prompt, signal, contract);
  signal?.throwIfAborted();
  const parsed = blockAdjustmentSchema.parse(JSON.parse(text));
  if (parsed.variant !== "keep" && !input.allowedVariants.includes(parsed.variant)) {
    parsed.variant = "keep";
  }
  return { ...decisionEnvelope.parse({ engine, runId }), adjustment: parsed };
}

/** 选区级局部改版上下文载荷：仅传递目标模块、合法枚举、核验媒体清单与最小事实切片。 */
export interface ScopedModulePatchInput {
  brief: StorefrontBrief;
  target: StudioTargetDescriptor;
  localeScope: LocaleEditScope;
  siteLocales: string[];
  allowedVariants: string[];
  targetSnapshot: Record<string, unknown>;
  verifiedMedia: Array<
    Pick<SiteMediaAssetItem, "path" | "aspect_ratio" | "source_role" | "label" | "related_sku">
  >;
  dossierFactSlice: Record<string, unknown>;
  message: string;
  screenshotWebp?: Buffer;
}

/** 为指定语种列表构造严格的多语种展示文案 JSON Schema，避免开放字典被结构化输出模式拒收。 */
function buildLocalizedCopyJsonSchema(locales: string[]): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    properties: Object.fromEntries(
      locales.map((loc) => [loc, { type: "string", minLength: 1, maxLength: 260 }])
    ),
  };
}

/** 根据目标层级与可用资产构造紧致、严格的 ScopedModulePatch JSON Schema。 */
function buildScopedModulePatchContract(input: {
  target: StudioTargetDescriptor;
  activeLocales: string[];
  allowedVariants: string[];
  mediaPaths: string[];
}): Record<string, unknown> {
  const localizedCopy = buildLocalizedCopyJsonSchema(input.activeLocales);
  const hrefSchema = {
    type: "string",
    description: "站内相对路径（以 / 开头）或页内锚点（以 # 开头）",
  };
  const mediaPathSchema: Record<string, unknown> =
    input.mediaPaths.length > 0
      ? { type: "string", enum: input.mediaPaths }
      : { type: "string", pattern: "^/media/[A-Za-z0-9._-]+\\.(?:jpe?g|png|webp)$" };

  const slideProperties: Record<string, unknown> = {
    slideKey:
      input.target.slide_key
        ? { type: "string", enum: [input.target.slide_key] }
        : { type: "string", pattern: "^[a-z0-9-]+$" },
    hidden: { type: "boolean" },
    order: { type: "integer", minimum: 0, maximum: 10 },
    eyebrow: localizedCopy,
    headline: localizedCopy,
    subheadline: localizedCopy,
    ctaLabel: localizedCopy,
    ctaHref: hrefSchema,
    secondaryCtaLabel: localizedCopy,
    secondaryCtaHref: hrefSchema,
    ...(input.mediaPaths.length > 0 ? { imagePath: mediaPathSchema } : {}),
  };

  const slideSchema: Record<string, unknown> = {
    type: "object",
    additionalProperties: false,
    required: ["slideKey"],
    properties: slideProperties,
  };

  const properties: Record<string, unknown> = {
    reply: {
      type: "string",
      description: "一句中文说明本次局部修改或无法修改的原因，不超过 120 字",
    },
    rejectedReason: {
      type: "string",
      description: "若用户要求修改企业事实、规格参数或不存在的图片，在此简述拒绝原因",
    },
  };

  if (input.target.kind === "chrome") {
    const chromeProps: Record<string, unknown> = {};
    if (
      input.target.target_id === "chrome:utility-banner" ||
      input.target.target_id === "chrome:header"
    ) {
      chromeProps.utilityBanner = {
        type: "object",
        additionalProperties: false,
        properties: {
          enabled: { type: "boolean" },
          announcement: localizedCopy,
          showSocials: { type: "boolean" },
          tone: { type: "string", enum: ["deep", "primary", "surface"] },
        },
      };
    }
    if (
      input.target.target_id === "chrome:footer-cta" ||
      input.target.target_id === "chrome:footer"
    ) {
      chromeProps.footerCta = {
        type: "object",
        additionalProperties: false,
        properties: {
          enabled: { type: "boolean" },
          eyebrow: localizedCopy,
          heading: localizedCopy,
          subheading: localizedCopy,
          primaryCtaLabel: localizedCopy,
          primaryCtaHref: hrefSchema,
          tone: { type: "string", enum: ["brand", "dark", "tinted"] },
        },
      };
    }
    if (Object.keys(chromeProps).length > 0) {
      properties.chromeOverride = {
        type: "object",
        additionalProperties: false,
        properties: chromeProps,
      };
    }
  } else if (input.target.kind === "subitem" && input.target.target_type === "hero-slide") {
    properties.slideOverride = slideSchema;
  } else {
    const presentationProps: Record<string, unknown> = {
      tone: { type: "string", enum: [...BlockToneEnum.options] },
      columns: { type: "string", enum: [...BlockColumnsEnum.options] },
      mediaRatio: { type: "string", enum: [...BlockMediaRatioEnum.options] },
    };
    if (input.allowedVariants.length > 0) {
      presentationProps.variant = { type: "string", enum: [...input.allowedVariants] };
    }
    properties.presentation = {
      type: "object",
      additionalProperties: false,
      properties: presentationProps,
    };
    properties.blockOverride = {
      type: "object",
      additionalProperties: false,
      properties: {
        eyebrow: localizedCopy,
        badge: localizedCopy,
        headline: localizedCopy,
        subheadline: localizedCopy,
        primaryCtaLabel: localizedCopy,
        primaryCtaHref: hrefSchema,
        secondaryCtaLabel: localizedCopy,
        secondaryCtaHref: hrefSchema,
        ...(input.mediaPaths.length > 0 ? { heroImagePath: mediaPathSchema } : {}),
        showMetrics: { type: "boolean" },
        showSpotlight: { type: "boolean" },
        carouselMode: { type: "string", enum: ["auto", "on", "off"] },
        carouselIntervalMs: { type: "integer", minimum: 4000, maximum: 12000 },
        splitRatio: { type: "string", enum: ["50-50", "60-40", "40-60", "sticky-left"] },
        localStyle: {
          type: "object",
          additionalProperties: false,
          properties: {
            paddingScale: { type: "string", enum: ["compact", "normal", "spacious"] },
            maxWidth: { type: "string", enum: ["narrow", "default", "wide"] },
            align: { type: "string", enum: ["left", "center"] },
            overlayOpacity: { type: "number", minimum: 0.25, maximum: 0.85 },
          },
        },
        ...(input.target.target_type === "HeroMetricsBlock"
          ? {
              slides: {
                type: "array",
                maxItems: 6,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["slideKey"],
                  properties: {
                    ...slideProperties,
                    slideKey: { type: "string", pattern: "^[a-z0-9-]+$" },
                  },
                },
              },
            }
          : {}),
      },
    };
  }

  return {
    type: "object",
    additionalProperties: false,
    required: ["reply"],
    properties,
  };
}

/** 递归清洗模型输出中的 null、空串与空对象，便于严格契约校验且避免空壳补丁覆盖原值。 */
function pruneNullAndEmptyObjects(value: unknown, preserveTopReply = false): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(value)) {
    const cleaned = value
      .map((item) => pruneNullAndEmptyObjects(item))
      .filter((item) => item !== undefined);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      const cleaned = pruneNullAndEmptyObjects(entry);
      if (cleaned !== undefined) out[key] = cleaned;
    }
    if (preserveTopReply && typeof out.reply !== "string") {
      out.reply = "已完成选区目标解析。";
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return value;
}

/** 针对统一三层选区目标（chrome / block / subitem）构造高信噪比紧凑上下文并请求严格 ScopedModulePatch。 */
export async function requestScopedModulePatch(
  input: ScopedModulePatchInput,
  signal?: AbortSignal
): Promise<{ engine: string; runId: string; patch: ScopedModulePatch }> {
  signal?.throwIfAborted();
  if (!getAgentStatus().configured) throw new Error("未配置规划引擎");

  const activeLocales =
    input.localeScope === "all-locales"
      ? [...new Set(input.siteLocales.length ? input.siteLocales : [input.target.locale])]
      : [input.target.locale];
  const mediaPaths = input.verifiedMedia.map((m) => m.path);
  const contract = buildScopedModulePatchContract({
    target: input.target,
    activeLocales,
    allowedVariants: input.allowedVariants,
    mediaPaths,
  });

  const images: AgentImageInput[] =
    input.screenshotWebp && safeAgentSupportsImages()
      ? [{ data: input.screenshotWebp, ext: ".webp" }]
      : [];

  const prompt = [
    "你是 B2B 企业独立站的选区级模块局部改版专家，只返回严格符合 JSON Schema 的 ScopedModulePatch 对象，不输出 Markdown 或多余文字。",
    "严格遵守以下硬规则：",
    "1. 只允许修改当前锁定目标（target）对应的受控视觉表现、展示文案、局部样式或已核验图片，严禁修改任何其他模块、页面或全局配色。",
    "2. 零幻觉底线：严禁编造产品型号、技术参数、认证证书、产能数字、联系方式或客户评价；若管理员要求修改企业事实档案，请不输出任何改动字段，并在 rejectedReason 与 reply 中提示前往企业资料档案补充。",
    "3. 媒体白名单：任何 heroImagePath 或 imagePath 必须严格选自 verified_media 列表中的真实路径，禁止编造路径或外部链接。",
    "4. 链接安全：任何 *Href 字段只能填写站内相对路径（以 / 开头）或页内锚点（以 # 开头），禁止外部网址或脚本链接。",
    input.localeScope === "all-locales"
      ? `5. 多语种同步模式（all-locales）：请结合 dossier_fact_slice 中的品牌名称与行业术语，为全部语种 [${activeLocales.join(", ")}] 一并生成准确、地道的营销展示文案。`
      : `5. 单语种模式（current-locale）：展示文案字典仅允许填写当前语种 "${input.target.locale}"，不要改动其他语种。`,
    "6. 仅输出需要变更的字段；无需修改的字段请直接省略。",
    JSON.stringify({
      brief: briefSchema.parse(input.brief),
      target: input.target,
      locale_scope: input.localeScope,
      active_locales: activeLocales,
      allowed_variants: input.allowedVariants,
      target_snapshot: input.targetSnapshot,
      verified_media: input.verifiedMedia.slice(0, 40),
      dossier_fact_slice: input.dossierFactSlice,
      has_visual_screenshot: images.length > 0,
      message: input.message.slice(0, 500),
    }),
  ].join("\n");

  const { text, engine, runId } =
    images.length > 0
      ? await runAgentTask(prompt, signal, contract, images)
      : await runAgentTask(prompt, signal, contract);
  signal?.throwIfAborted();

  const raw = JSON.parse(text) as unknown;
  const cleaned = pruneNullAndEmptyObjects(raw, true);
  const patch = ScopedModulePatchSchema.parse(cleaned);
  return {
    ...decisionEnvelope.parse({ engine, runId }),
    patch,
  };
}
