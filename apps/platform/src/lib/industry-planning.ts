/**
 * @file 行业结构设计：按行业白名单与资料事实决定独立站的专题页组合。
 * 模型只能从本地核对过的可用专题页中挑选与排序，未配置或回执无效时按行业默认优先级兜底。
 */
import { z } from "zod";
import { AgentError, getAgentStatus, runAgentTask } from "@siteforge/adapters/src/agent";
import {
  IndustryKindEnum,
  IndustryPageKindEnum,
  IndustryPlanSchema,
  type EnterpriseDossier,
  type IndustryPageKind,
  type IndustryPlan,
} from "@siteforge/contracts";
import {
  MAX_INDUSTRY_PAGES,
  availableIndustryPages,
  defaultIndustryPlan,
  detectDossierIndustry,
  industryPageEvidence,
} from "@siteforge/generator";

/** 发给模型的行业简报：只有行业、可用专题页与资料充足度，不含企业身份或原文。 */
const industryBriefSchema = z.object({
  industry: IndustryKindEnum,
  available: z.array(z.object({
    page: IndustryPageKindEnum,
    evidence: z.enum(["thin", "solid", "rich"]),
  }).strict()),
  scale: z.enum(["few", "medium", "large"]),
  photography: z.boolean(),
}).strict();
export type IndustryBrief = z.infer<typeof industryBriefSchema>;

export interface IndustryDecision {
  plan: IndustryPlan;
  brief: IndustryBrief;
  /** fresh 模型挑选；unconfigured/disabled/empty/rejected 均为本地兜底。 */
  status: "fresh" | "unconfigured" | "disabled" | "empty" | "rejected";
  engine?: string;
  runId?: string;
}

export interface IndustryPlanningOptions {
  aiMode?: "private" | "off" | "source-refinement";
  signal?: AbortSignal;
  beforeModel?: () => Promise<void>;
}

const PAGE_GUIDE = [
  "customization 定制流程：OEM/ODM 从询价到交付的步骤。",
  "fabrics-craft 面料与工艺：按面料、成分、印花刺绣等工艺归集产品。",
  "sampling 打样与起订：样品、起订量、交期与尺码等采购问答。",
  "applications 应用场景：按使用场景或行业归集产品。",
  "capability 工厂实力：产能指标、车间实景与优势。",
  "quality 质量与认证：认证证书与质检步骤。",
].join("\n");

/** 按事实条数给出充足度，模型只看到粗粒度档位。 */
function evidenceLevel(count: number): IndustryBrief["available"][number]["evidence"] {
  return count >= 8 ? "rich" : count >= 4 ? "solid" : "thin";
}

/** 从档案提取不含企业身份的行业结构简报。 */
export function industryBrief(dossier: EnterpriseDossier): IndustryBrief {
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const evidence = industryPageEvidence(dossier);
  const total = dossier.products.length;
  return {
    industry,
    available: availableIndustryPages(dossier, industry).map((page) => ({ page, evidence: evidenceLevel(evidence[page]) })),
    scale: total <= 12 ? "few" : total <= 60 ? "medium" : "large",
    photography: dossier.products.some((p) => p.mediaAssets.some((m) => !/\.svg($|[?#])/i.test(m.path))),
  };
}

/** 结构契约：pages 只能取本次可用的专题页，最多三个且不重复。 */
function industryContract(available: IndustryPageKind[]) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["pages"],
    properties: {
      pages: {
        type: "array",
        minItems: 1,
        maxItems: Math.min(MAX_INDUSTRY_PAGES, available.length),
        uniqueItems: true,
        items: { type: "string", enum: available },
      },
    },
  };
}

/** 请模型为该行业挑选并排序专题页；只发送行业简报，回执逐项核对白名单。 */
export async function requestIndustryPlan(brief: IndustryBrief, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const parsed = industryBriefSchema.parse(brief);
  const available = parsed.available.map((a) => a.page);
  if (!available.length) throw new AgentError("没有可用的行业专题页");
  const prompt = [
    "你负责 B2B 外贸独立站的行业信息架构，只返回给定结构。无需工具、外部资料、客户信息或自由文本。",
    "在首页、产品、关于、FAQ、联系之外，为该行业挑选最多 3 个专题页放入主导航，按采购方关注度从高到低排序。",
    "只能从 available 中挑选。evidence 为资料充足度，thin 的页面除非对该行业采购决策关键，否则靠后或不选。",
    "服装类采购方通常先看定制能力、面料工艺与打样起订；工业设备与零部件采购方通常先看应用场景、工厂实力与质量认证。",
    PAGE_GUIDE,
    JSON.stringify(parsed),
  ].join("\n");
  const { text, engine, runId } = await runAgentTask(prompt, signal, industryContract(available));
  signal?.throwIfAborted();
  const raw = z.object({ pages: z.array(IndustryPageKindEnum).min(1) }).strict().parse(JSON.parse(text));
  const allowed = new Set(available);
  const pages = [...new Set(raw.pages)];
  if (pages.some((page) => !allowed.has(page))) throw new AgentError("行业结构回执超出可用专题页");
  return {
    engine,
    runId,
    plan: IndustryPlanSchema.parse({ industry: parsed.industry, pages: pages.slice(0, MAX_INDUSTRY_PAGES), chosenBy: "model" }),
  };
}

/** 决定本站的行业专题页组合：能用模型则由模型挑选，否则或回执无效时按行业默认优先级。 */
export async function planIndustryStructure(dossier: EnterpriseDossier, options: IndustryPlanningOptions = {}): Promise<IndustryDecision> {
  options.signal?.throwIfAborted();
  const brief = industryBrief(dossier);
  const fallback = defaultIndustryPlan(dossier, brief.industry);
  if (!brief.available.length) return { plan: fallback, brief, status: "empty" };
  if (options.aiMode === "off" || options.aiMode === "source-refinement") return { plan: fallback, brief, status: "disabled" };
  if (!getAgentStatus().configured) return { plan: fallback, brief, status: "unconfigured" };
  await options.beforeModel?.();
  try {
    const receipt = await requestIndustryPlan(brief, options.signal);
    return { plan: receipt.plan, brief, status: "fresh", engine: receipt.engine, runId: receipt.runId };
  } catch {
    options.signal?.throwIfAborted();
    return { plan: fallback, brief, status: "rejected" };
  }
}
