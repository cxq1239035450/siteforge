import { z } from "zod";
import { getAgentStatus, runAgentTask } from "@siteforge/adapters/src/agent";
import { IndustryKindEnum } from "@siteforge/contracts";
import { storefrontSkillGuidance } from "./storefront-skills";

/** 仅允许无客户身份的行业和版型特征进入设计提示词。 */
const briefSchema = z.object({
  industry: IndustryKindEnum,
  grouped: z.boolean(),
  photography: z.boolean(),
  facilities: z.boolean(),
  specifications: z.boolean(),
}).strict();

export type StorefrontBrief = z.infer<typeof briefSchema>;

const decisions = {
  journey: z.enum(["collections", "capabilities", "comparison"]),
  layout: z.enum(["editorial", "standard"]),
  hero: z.enum(["split", "banner", "centered"]),
  cards: z.enum(["flat", "bordered", "elevated"]),
  detail: z.enum(["evidence", "sampling"]),
  question: z.enum(["features", "specifications"]),
  proof: z.enum(["facilities", "process"]),
};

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

/** 为行业场景规划首页、详情和证据优先级。调用只接收严格白名单，不读企业档案或本地技能文件。 */
export async function requestStorefrontPlan(input: StorefrontBrief, signal?: AbortSignal): Promise<PlanReceipt> {
  signal?.throwIfAborted();
  const brief = briefSchema.parse(input);
  if (!getAgentStatus().configured) throw new Error("未配置规划引擎");
  const prompt = [
    direction, storefrontSkillGuidance(),
    "有多类商品时优先 collections，统一数值参数充足时考虑 comparison，以工厂合作为主时考虑 capabilities。",
    "有图片的多品类服饰适用 editorial 目录；其他行业使用 standard。选择首屏版式及商品卡处理，保证内容层次清楚。",
    "详情先呈现产品证据。detail 决定表格后先呈现选样问答 sampling 还是工厂证据 evidence。question 选择定性特征或数值规格作为问答依据。proof 决定先呈现设施还是工艺。",
    JSON.stringify(brief),
  ].join("\n");
  const { text, engine, runId } = await runAgentTask(prompt, signal, decisionContract(decisions));
  signal?.throwIfAborted();
  return planReceiptSchema.parse({ version: "storefront-v1", engine, runId, brief, selection: JSON.parse(text) });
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
