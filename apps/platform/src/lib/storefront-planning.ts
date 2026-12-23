import { z } from "zod";
import { getAgentStatus, runAgentTask } from "@siteforge/adapters/src/agent";
import {
  BlockColumnsEnum,
  BlockMediaRatioEnum,
  BlockToneEnum,
  ButtonStyleEnum,
  DensityEnum,
  IndustryKindEnum,
  MediaFrameEnum,
  SectionRhythmEnum,
  StorefrontSelectionSchema,
  SurfaceMoodEnum,
  TypographyMoodEnum,
  type BlockPresentation,
  type SkeletonCandidate,
} from "@siteforge/contracts";
import { storefrontSkillGuidance } from "./storefront-skills";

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
