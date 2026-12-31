/**
 * @file AGT-02 品牌文案与双语创译 Agent（Brand Copywriter & Bilingual Editor）
 * @description 独占 `dossier.copy` 写入权（价值主张、企业简介、产品差异化买家摘要、分类摘要、核心优势与站级 `sectionCopy` / `rfqCopy` 多语精修）。
 * 双轨运行：
 * - LLM 模式（AGENT_PROVIDER 已配置且未关闭 AI）：提交脱敏事实清单与 MediaProfile 获取结构化多语文案，经 Proof Guard 逐项拦截编造数字/证书与 AI 模板腔；
 * - 确定性精修模式（未配置模型或回退时）：使用全仓共享的 `stripAiFluffFromDossierFields` 清除 AI 腔、剔除非目标语种脏键、补齐中/英/越差异化文案与细分行业专属区块 Eyebrow/标题。
 */
import { z } from "zod";
import { getAgentStatus, runAgentTask } from "@siteforge/adapters/src/agent";
import {
  findAiFluffMatches,
  normalizeNumericToken,
  stripAiFluffFromDossierFields,
  stripAiFluffText,
} from "@siteforge/seo-geo";
import { detectDossierIndustry } from "@siteforge/generator";
import type {
  CompiledBlock,
  CompiledTenantSite,
  EnterpriseDossier,
  IndustryKind,
  MediaProfile,
  RfqCopy,
  SectionCopyMap,
} from "@siteforge/contracts";
import {
  buildAgentPreferencePromptContext,
  getLongTermPreferences,
  type ExtendedLongTermPreferences,
} from "./tenant-preferences";

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/;
const UNTRANSLATED_EN_SENTENCE_RE = /\b(?:[A-Za-z]{3,}\s+){5,}[A-Za-z]{3,}\b/;
const VIET_DIACRITIC_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const CERT_CLAIM_RE =
  /\b(?:ISO\s*\d{4,5}(?::\d{4})?|API\s*\d+[A-Z]?|ASME\s*[A-Z]\d+(?:\.\d+)?|IATF\s*\d{4,5}|OEKO-TEX|BSCI|WRAP|GRS|GOTS|SIL\s*[1-4]|ATEX|PED\s*\d{4}\/\d+\/EU|FDA\s+Laser\s+Class\s*\d)\b/gi;
const QUANT_CLAIM_RE =
  /\b(?:\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|years?\s+(?:of\s+)?experience|mm|cm|m²|sqm|kW|MW|W|MPa|bar|rpm|ton|tons|kg|gsm|pcs(?:\/(?:hr|year|month))?)|PN\s*\d+|DN\s*\d+|Class\s*\d{2,4}|\d+\s*年(?:制造|行业|生产|研发)?经验)\b/gi;

const PLACEHOLDER_HIGHLIGHT_EN_RE = /^Backed by .+ verified operational capability \(Source:/i;
const PLACEHOLDER_HIGHLIGHT_TITLE_EN_RE = /^Verified Manufacturing Strength \d+$/i;
const GENERIC_PROFILE_EN_RE =
  / specializes in the manufacturing and supply of .+ with traceable technical documentation\.$/i;
const HOLLOW_CTA_EXACT_RE =
  /^(?:learn\s+more|read\s+more|click\s+here|submit|submit\s+now|submit\s+inquiry|submit\s+form|more\s+info|了解更多|查看更多|点击这里|提交|立即提交|提交询盘)$/i;
const HOLLOW_TRADE_CLICHE_RE =
  /\b(?:best\s+quality|leading\s+manufacturer|top\s+quality|high\s+quality\s+products?|professional\s+manufacturer)\b|最佳品质|最佳质量|领先制造商|行业领先制造商/gi;

/** 常见外贸与工业指标英文单位到中文显示单位的本地化映射表（保留 mm/m²/kW/bar/% 等国际工程符号不变）。 */
export const ZH_METRIC_UNIT_LABELS: Readonly<Record<string, string>> = {
  country: "个国家/地区",
  countries: "个国家/地区",
  "countries & regions": "个国家/地区",
  region: "个国家/地区",
  regions: "个国家/地区",
  market: "个市场",
  markets: "个市场",
  "batch tested": "批次全检",
  "hydro tested": "水压全检",
  "pressure tested": "试压全检",
  tested: "全检",
  inspected: "全检",
  "batch inspected": "批次全检",
  "full inspection": "全检",
  day: "天",
  days: "天",
  "working day": "个工作日",
  "working days": "个工作日",
  "business day": "个工作日",
  "business days": "个工作日",
  week: "周",
  weeks: "周",
  month: "个月",
  months: "个月",
  year: "年",
  years: "年",
  hour: "小时",
  hours: "小时",
  hr: "小时",
  hrs: "小时",
  set: "套",
  sets: "套",
  unit: "台",
  units: "台",
  piece: "件",
  pieces: "件",
  pc: "件",
  pcs: "件",
  model: "款",
  models: "款",
  series: "个系列",
  line: "条产线",
  lines: "条产线",
  machine: "台设备",
  machines: "台设备",
  staff: "人",
  employee: "人",
  employees: "人",
  engineer: "名工程师",
  engineers: "名工程师",
  client: "家客户",
  clients: "家客户",
  customer: "家客户",
  customers: "家客户",
  partner: "家伙伴",
  partners: "家伙伴",
  project: "个项目",
  projects: "个项目",
  patent: "项专利",
  patents: "项专利",
  certificate: "项认证",
  certificates: "项认证",
  certification: "项认证",
  certifications: "项认证",
  building: "栋",
  buildings: "栋",
  workshop: "座车间",
  workshops: "座车间",
  plant: "座工厂",
  plants: "座工厂",
  ton: "吨",
  tons: "吨",
  tonne: "吨",
  tonnes: "吨",
  pair: "双",
  pairs: "双",
  batch: "批",
  batches: "批",
  mu: "亩",
  "×100m cny": "亿元人民币",
  "×10m cny": "千万元人民币",
  "pcs/year": "件/年",
  "pcs/month": "件/月",
  "pcs/day": "件/天",
  "pcs/hr": "件/小时",
  "sets/year": "套/年",
  "sets/month": "套/月",
  "units/year": "台/年",
  "units/month": "台/月",
};

const NUMERIC_WITH_TRAILING_UNIT_RE =
  /^((?:MOQ\s+)?)([+-±~<>]?\d[\d,.–\-]*[%+]?)\s+([A-Za-z][A-Za-z &/-]*)$/i;

/** 将常见外贸工业指标英文单位按目标语种本地化（仅翻译单位词，绝不改变任何数值事实）。 */
export function localizeMetricUnit(unit: string | undefined, locale: string): string | undefined {
  const trimmed = unit?.trim();
  if (!trimmed) return undefined;
  if (locale !== "zh") return trimmed;
  const normalized = trimmed.toLowerCase().replace(/\s+/g, " ");
  if (Object.hasOwn(ZH_METRIC_UNIT_LABELS, normalized)) {
    return ZH_METRIC_UNIT_LABELS[normalized];
  }
  if (normalized.includes("/")) {
    const parts = trimmed.split("/").map((part) => part.trim());
    let changed = false;
    const mapped = parts.map((part) => {
      const key = part.toLowerCase().replace(/\s+/g, " ");
      if (Object.hasOwn(ZH_METRIC_UNIT_LABELS, key)) {
        changed = true;
        return ZH_METRIC_UNIT_LABELS[key];
      }
      return part;
    });
    if (changed) {
      return mapped.join("/");
    }
  }
  return trimmed;
}

/** 对“数值 + 英文单位”组合字符串（如 `38+ Countries`、`15–25 Days / MOQ 5 Sets`）执行中文单位本地化，严守数值零改动。 */
export function localizeMetricValueWithUnit(rawValue: string, locale: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed || locale !== "zh") return trimmed;

  const localizeSegment = (segment: string): string => {
    const clean = segment.trim();
    const match = clean.match(NUMERIC_WITH_TRAILING_UNIT_RE);
    if (!match) return clean;
    const [, prefix, numericPart, unitPart] = match;
    const localizedUnit = localizeMetricUnit(unitPart, "zh");
    if (!localizedUnit || localizedUnit === unitPart.trim()) {
      return clean;
    }
    const localizedPrefix = /^moq\s+$/i.test(prefix) ? "起订 " : prefix;
    return `${localizedPrefix}${numericPart} ${localizedUnit}`;
  };

  if (trimmed.includes(" / ")) {
    return trimmed.split(" / ").map(localizeSegment).join(" / ");
  }
  return localizeSegment(trimmed);
}

/** 对编译后站点的中文（`zh`）页面指标与规格单位执行展示本地化，绝不改动英文/越文页面及任何数值。 */
export function localizeCompiledSiteMetricUnits(site: CompiledTenantSite): number {
  let localizedCount = 0;

  const visitBlock = (block: CompiledBlock): void => {
    if (
      (block.blockType === "HeroMetricsBlock" || block.blockType === "FactoryProofGalleryBlock") &&
      Array.isArray(block.props.metrics)
    ) {
      for (const rawItem of block.props.metrics) {
        if (!rawItem || typeof rawItem !== "object") continue;
        const item = rawItem as { value?: unknown; unit?: unknown };
        if (typeof item.unit === "string") {
          const nextUnit = localizeMetricUnit(item.unit, "zh");
          if (nextUnit && nextUnit !== item.unit) {
            item.unit = nextUnit;
            localizedCount += 1;
          }
        }
        if (typeof item.value === "string") {
          const nextValue = localizeMetricValueWithUnit(item.value, "zh");
          if (nextValue !== item.value) {
            item.value = nextValue;
            localizedCount += 1;
          }
        }
      }
    }

    if (block.blockType === "CaseStudiesBlock" && Array.isArray(block.props.items)) {
      for (const rawCase of block.props.items) {
        if (!rawCase || typeof rawCase !== "object") continue;
        const cs = rawCase as { metrics?: unknown };
        if (!Array.isArray(cs.metrics)) continue;
        for (const rawMetric of cs.metrics) {
          if (!rawMetric || typeof rawMetric !== "object") continue;
          const m = rawMetric as { value?: unknown };
          if (typeof m.value === "string") {
            const nextValue = localizeMetricValueWithUnit(m.value, "zh");
            if (nextValue !== m.value) {
              m.value = nextValue;
              localizedCount += 1;
            }
          }
        }
      }
    }

    if (block.blockType === "ProductSpecTableBlock" && Array.isArray(block.props.specs)) {
      for (const rawSpec of block.props.specs) {
        if (!rawSpec || typeof rawSpec !== "object") continue;
        const spec = rawSpec as { value?: unknown; unit?: unknown };
        if (typeof spec.unit === "string") {
          const nextUnit = localizeMetricUnit(spec.unit, "zh");
          if (nextUnit && nextUnit !== spec.unit) {
            spec.unit = nextUnit;
            localizedCount += 1;
          }
        }
        if (typeof spec.value === "string") {
          const nextValue = localizeMetricValueWithUnit(spec.value, "zh");
          if (nextValue !== spec.value) {
            spec.value = nextValue;
            localizedCount += 1;
          }
        }
      }
    }

    if (block.blockType === "ProductShowcaseGridBlock" && Array.isArray(block.props.products)) {
      for (const rawProd of block.props.products) {
        if (!rawProd || typeof rawProd !== "object") continue;
        const prod = rawProd as { keyFacts?: unknown };
        if (!Array.isArray(prod.keyFacts)) continue;
        for (const rawFact of prod.keyFacts) {
          if (!rawFact || typeof rawFact !== "object") continue;
          const fact = rawFact as { value?: unknown };
          if (typeof fact.value === "string") {
            const nextValue = localizeMetricValueWithUnit(fact.value, "zh");
            if (nextValue !== fact.value) {
              fact.value = nextValue;
              localizedCount += 1;
            }
          }
        }
      }
    }

    if (block.slots) {
      for (const children of Object.values(block.slots)) {
        for (const child of children) {
          visitBlock(child);
        }
      }
    }
  };

  for (const page of site.pages) {
    if (page.locale !== "zh") continue;
    for (const block of page.blocks) {
      visitBlock(block);
    }
  }
  return localizedCount;
}

/** 判断文案或 CTA 是否属于空洞按钮词或廉价外贸套话（如 Learn More / Submit / Best Quality / Leading Manufacturer）。 */
export function isHollowCtaOrTradeCliche(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  HOLLOW_TRADE_CLICHE_RE.lastIndex = 0;
  return HOLLOW_CTA_EXACT_RE.test(trimmed) || HOLLOW_TRADE_CLICHE_RE.test(trimmed);
}

/** 剥离短语中的廉价外贸套话（如 Best Quality / Leading Manufacturer），保留真实核心信息。 */
function stripHollowTradeCliches(text: string): string {
  HOLLOW_TRADE_CLICHE_RE.lastIndex = 0;
  return text
    .replace(HOLLOW_TRADE_CLICHE_RE, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^\s*[,;·\-—–、，。]+\s*|\s*[,;·\-—–、，]+\s*$/g, "")
    .trim();
}

/** 品牌文案阶段识别的细分垂直行业标识（覆盖全部异构制造与出海品类）。 */
export type CopySubVertical =
  | "valve-fluid"
  | "laser-photonics"
  | "optics-vision"
  | "cnc-machining"
  | "new-energy-bess"
  | "medical-clean"
  | "filtration-hvac"
  | "electronics-oem"
  | "packaging-oem"
  | "architectural-materials"
  | "food-beverage-machinery"
  | "activewear-odm"
  | "knitwear-atelier"
  | "default";

/** AGT-02 品牌文案与双语创译执行回执（100% 诚实上报实际执行模式与 LLM 调用次数）。 */
export interface BrandCopywriterResult {
  executionModeUsed: "llm" | "deterministic";
  llmCalls: number;
  engine?: string;
  runId?: string;
  fieldsUpdated: number;
  fluffStripped: number;
  orphanLocalesRemoved: number;
  proofGuardRejections: number;
  subVertical?: CopySubVertical;
  preferencesApplied?: number;
  summary: string;
}

export interface BrandCopywriterOptions {
  aiMode?: "private" | "off" | "source-refinement";
  mediaProfile?: MediaProfile;
  workspaceRoot?: string;
  preferencesContext?: string;
  signal?: AbortSignal;
  beforeModel?: () => Promise<void>;
}

const CopyLocalizedSchema = z.object({
  en: z.string().trim().min(2).max(600).optional(),
  zh: z.string().trim().min(2).max(600).optional(),
  vi: z.string().trim().min(2).max(600).optional(),
});

const LlmCopyOutputSchema = z.object({
  headline: CopyLocalizedSchema.optional(),
  subheadline: CopyLocalizedSchema.optional(),
  company_summary: CopyLocalizedSchema.optional(),
  products: z
    .array(
      z.object({
        slug: z.string().min(1),
        summary: CopyLocalizedSchema,
      })
    )
    .max(40)
    .default([]),
  categories: z
    .array(
      z.object({
        slug: z.string().min(1),
        description: CopyLocalizedSchema,
      })
    )
    .max(20)
    .default([]),
  rfq_heading: CopyLocalizedSchema.optional(),
  rfq_subtitle: CopyLocalizedSchema.optional(),
  rfq_submit_label: CopyLocalizedSchema.optional(),
});

const COPYWRITER_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "subheadline", "company_summary", "products", "categories"],
  properties: {
    headline: {
      type: "object",
      additionalProperties: false,
      properties: { en: { type: "string" }, zh: { type: "string" }, vi: { type: "string" } },
    },
    subheadline: {
      type: "object",
      additionalProperties: false,
      properties: { en: { type: "string" }, zh: { type: "string" }, vi: { type: "string" } },
    },
    company_summary: {
      type: "object",
      additionalProperties: false,
      properties: { en: { type: "string" }, zh: { type: "string" }, vi: { type: "string" } },
    },
    products: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["slug", "summary"],
        properties: {
          slug: { type: "string" },
          summary: {
            type: "object",
            additionalProperties: false,
            properties: { en: { type: "string" }, zh: { type: "string" }, vi: { type: "string" } },
          },
        },
      },
    },
    categories: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["slug", "description"],
        properties: {
          slug: { type: "string" },
          description: {
            type: "object",
            additionalProperties: false,
            properties: { en: { type: "string" }, zh: { type: "string" }, vi: { type: "string" } },
          },
        },
      },
    },
    rfq_heading: {
      type: "object",
      additionalProperties: false,
      properties: { en: { type: "string" }, zh: { type: "string" }, vi: { type: "string" } },
    },
    rfq_subtitle: {
      type: "object",
      additionalProperties: false,
      properties: { en: { type: "string" }, zh: { type: "string" }, vi: { type: "string" } },
    },
    rfq_submit_label: {
      type: "object",
      additionalProperties: false,
      properties: { en: { type: "string" }, zh: { type: "string" }, vi: { type: "string" } },
    },
  },
};

function isBareCode(text: string, sku?: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (sku && t.toLowerCase() === sku.trim().toLowerCase()) return true;
  return /^[a-z0-9._/-]{2,24}$/i.test(t) && /[0-9]/.test(t);
}

/** 识别越南语文本中是否混入了未译英文、中文或原样拷贝的英文字段（无越南语变音符号）。 */
function isUntranslatedEnglishInVi(text: string, enReference?: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (CJK_RE.test(t)) return true;
  if (VIET_DIACRITIC_RE.test(t)) return false;
  if (enReference) {
    const enNorm = enReference.trim().toLowerCase();
    if (enNorm.length >= 6 && t.toLowerCase() === enNorm && /[a-zA-Z]{3,}/.test(t)) {
      return true;
    }
  }
  if (
    UNTRANSLATED_EN_SENTENCE_RE.test(t) ||
    /\b(?:engineered for|verified configurations|manufactures|request a |with full technical|reduces|lowering|keep|every|optimized|reports|pressure drop|heat recovery|cross-contamination)\b/i.test(t)
  ) {
    return true;
  }
  const latinWords = t.match(/\b[a-zA-Z]{3,}\b/g) ?? [];
  return latinWords.length >= 4;
}

/** 跨行业加权识别细分垂直领域（打破 4 大行业硬隔离，优先采信显式 dossier.subVertical）。 */
export function detectCopySubVertical(dossier: EnterpriseDossier): CopySubVertical {
  const brandCorpus = [dossier.tenantId, ...Object.values(dossier.brandName), dossier.legalName]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const primaryCorpus = [
    brandCorpus,
    ...dossier.categories.flatMap((c) => Object.values(c.names)),
    ...dossier.products.slice(0, 12).flatMap((p) => Object.values(p.names)),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const explicit = dossier.subVertical?.trim().toLowerCase();
  if (explicit) {
    if (explicit === "fluid-control" || explicit === "valve-fluid") return "valve-fluid";
    if (
      explicit === "laser-photonics" &&
      /\b(?:telecentric|machine\s*vision|optical\s*lens|c-mount|line\s*scan|illuminator|microscope\s*objective|lumen\s*optics|imaging\s*lens)\b|远心镜头|机器视觉|光学镜头|视觉光源|工业相机/.test(primaryCorpus) &&
      !/\b(?:fiber\s*laser|laser\s*cut|laser\s*weld|galvo)\b|光纤激光|激光切割|激光焊接/.test(primaryCorpus)
    ) {
      return "optics-vision";
    }
    if (
      explicit === "activewear-odm" &&
      /\b(?:knitwear|cashmere|merino|sweater|cardigan|pullover|atelier)\b|羊绒|针织衫|毛衣|工坊/.test(brandCorpus)
    ) {
      return "knitwear-atelier";
    }
    const known: readonly CopySubVertical[] = [
      "valve-fluid",
      "laser-photonics",
      "optics-vision",
      "cnc-machining",
      "new-energy-bess",
      "medical-clean",
      "filtration-hvac",
      "electronics-oem",
      "packaging-oem",
      "architectural-materials",
      "food-beverage-machinery",
      "activewear-odm",
      "knitwear-atelier",
    ];
    if ((known as readonly string[]).includes(explicit)) {
      return explicit as CopySubVertical;
    }
  }

  const fullCorpus = [
    primaryCorpus,
    ...Object.values(dossier.valueProposition?.headline ?? {}),
    ...Object.values(dossier.companyProfile?.summary ?? {}),
    // 仅基于品牌、分类、产品名称/摘要与认证判定自身细分行业，避免下游应用场景（applications，如 Food & Beverage / HVAC）反向劫持主行业分类
    ...dossier.products.slice(0, 12).flatMap((p) => Object.values(p.summaries)),
    ...dossier.trustSignals.certifications,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  const scores: Record<Exclude<CopySubVertical, "default">, number> = {
    "valve-fluid": 0,
    "laser-photonics": 0,
    "optics-vision": 0,
    "cnc-machining": 0,
    "new-energy-bess": 0,
    "medical-clean": 0,
    "filtration-hvac": 0,
    "electronics-oem": 0,
    "packaging-oem": 0,
    "architectural-materials": 0,
    "food-beverage-machinery": 0,
    "activewear-odm": 0,
    "knitwear-atelier": 0,
  };

  const add = (key: Exclude<CopySubVertical, "default">, re: RegExp, primaryPts = 20, fullPts = 8) => {
    if (re.test(primaryCorpus)) scores[key] += primaryPts;
    else if (re.test(fullCorpus)) scores[key] += fullPts;
  };

  add("medical-clean", /\b(?:medical|ivd|sterile|surgical|clinical|diagnostic|biopure|iso\s*13485|consumables|reagent|pipette|microfluidic)\b|医疗|无菌|体外诊断|手术|临床|器械/, 32, 16);
  add("packaging-oem", /\b(?:packaging|rigid\s*box|gift\s*box|carton|corrugated|fsc|folding\s*box|cosmetic\s*box|luxury\s*box|paperboard|pulp\s*molded)\b|礼盒|包装|纸盒|彩盒|纸浆模塑/, 34, 18);
  add("architectural-materials", /\b(?:ceramic|porcelain|sintered\s*stone|slab|slabs|terrazzo|tile|tiles|mosaic|quarry|marble|granite|architectural\s*surface)\b|陶瓷|岩板|瓷砖|石材|建材/, 32, 16);
  add("food-beverage-machinery", /\b(?:roaster|roastery|coffee\s*roast|espresso|brewing\s*(?:system|equipment|tank|vessel|machinery)|bakery\s*(?:oven|machinery|equipment|line)|food\s*machinery|beverage\s*(?:machinery|equipment|filling\s*line|bottling\s*line)|chocolate\s*(?:temper|conch|machinery)|conching|dairy\s*process(?:ing)?\s*(?:equipment|line|machinery))\b|咖啡烘焙|烘焙机|食品机械|饮料设备/, 34, 18);
  add("new-energy-bess", /\b(?:bess|energy\s*storage|lfp|lithium\s*battery|battery\s*rack|pcs\s*inverter|microgrid|ess\s*container|photovoltaic|solar\s*storage)\b|储能|磷酸铁锂|储能柜|微电网|逆变器/, 32, 16);
  add("optics-vision", /\b(?:telecentric|machine\s*vision|optical\s*lens|c-mount|line\s*scan|illuminator|microscope\s*objective|lumen\s*optics|imaging\s*lens)\b|远心镜头|机器视觉|光学镜头|视觉光源|工业相机/, 32, 16);
  add("laser-photonics", /\b(?:fiber\s*laser|laser\s*cut|laser\s*weld|galvo|photonics|laser\s*marking|laser\s*cladding)\b|光纤激光|激光切割|激光焊接|振镜|光电激光/, 34, 16);
  if (/\b(?:laser|photon|photonics)\b|激光|光电/.test(brandCorpus)) {
    scores["laser-photonics"] += 8;
  }
  add("valve-fluid", /\b(?:valve|valves|ball\s*valve|control\s*valve|gate\s*valve|butterfly\s*valve|globe\s*valve|check\s*valve|flow\s*control|api\s*6d|api\s*600|api\s*598|trunnion)\b|阀门|球阀|调节阀|闸阀|蝶阀|截止阀|流体控制/, 32, 16);
  add("cnc-machining", /\b(?:5-axis|five-axis|cnc|aerospace\s*machin|impeller|blisk|inconel|milling|turning|lathe|as9100|precision\s*machined|spindle)\b|五轴|数控加工|精密机加|叶盘|铣削|车铣复合/, 34, 16);
  add("filtration-hvac", /\b(?:hepa|ulpa|air\s*filter|filter\s*frame|hvac|ahu|air\s*handling|dust\s*collector|cleanroom\s*filter|ventilation|v-bank)\b|高效过滤|过滤器|滤框|暖通|空气净化|新风机组/, 30, 14);
  add("electronics-oem", /\b(?:pcba|pcb\s*assembl|smt\s*line|bga|solder|automotive\s*pcb|ems\s*manufactur|wire\s*harness|connector\s*assembl|iatf\s*16949)\b|电路板|贴片|电子装联|汽车电子|连接器/, 28, 12);
  add("activewear-odm", /\b(?:activewear|sportswear|athletic|yoga|legging|compression|seamless\s*active|running|fitness|athleisure|performance\s*apparel|sports\s*bra|training\s*top)\b|运动服|瑜伽服|健身服|无缝运动|功能运动装|紧身裤/, 30, 16);
  add("knitwear-atelier", /\b(?:knitwear|cashmere|merino|sweater|cardigan|pullover|flat-bed\s*loom|stoll|whole-garment|yarn\s*atelier)\b|羊绒|针织衫|毛衣|针织工坊|横机/, 30, 16);
  if (/\b(?:knitwear|cashmere|merino|atelier)\b|针织.*工坊|毛衣|羊绒/.test(brandCorpus)) {
    scores["knitwear-atelier"] += 8;
  }

  // 否定互斥：避免光纤激光机被 CNC 词劫持、五轴机加被执行器/阀块劫持、无菌医疗被洁净室滤框劫持、礼盒包装被消费电子客户词劫持、机器视觉光学被 PCB AOI 劫持
  if (scores["laser-photonics"] >= 20 && /\b(?:laser|photon)\b|激光|光电/.test(brandCorpus)) {
    scores["cnc-machining"] = Math.max(0, scores["cnc-machining"] - 24);
  }
  if (scores["cnc-machining"] >= 20) {
    scores["valve-fluid"] = Math.max(0, scores["valve-fluid"] - 24);
  }
  if (scores["medical-clean"] >= 20) {
    scores["filtration-hvac"] = Math.max(0, scores["filtration-hvac"] - 24);
  }
  if (scores["packaging-oem"] >= 20) {
    scores["electronics-oem"] = Math.max(0, scores["electronics-oem"] - 24);
  }
  if (scores["optics-vision"] >= 20) {
    scores["electronics-oem"] = Math.max(0, scores["electronics-oem"] - 24);
  }
  if (scores["laser-photonics"] >= 20) {
    scores["optics-vision"] = Math.max(0, scores["optics-vision"] - 18);
  }
  if (scores["food-beverage-machinery"] >= 20) {
    scores["knitwear-atelier"] = 0;
  }
  // 工业过程仪表/变送器/流量计/传感器的主品类不应被下游 HVAC/食品工况描述反劫持为空气过滤或烘焙机械
  if (
    /\b(?:pressure\s*transmitter|differential\s*pressure|flowmeter|flow\s*meter|level\s*transmitter|temperature\s*transmitter|process\s*instrumentation)\b|变送器|流量计|过程仪表/.test(
      primaryCorpus
    )
  ) {
    if (scores["filtration-hvac"] < 20) scores["filtration-hvac"] = 0;
    if (scores["food-beverage-machinery"] < 20) scores["food-beverage-machinery"] = 0;
  }

  let best: CopySubVertical = "default";
  let bestScore = 0;
  for (const [key, value] of Object.entries(scores) as Array<[Exclude<CopySubVertical, "default">, number]>) {
    if (value > bestScore) {
      bestScore = value;
      best = key;
    }
  }
  return bestScore >= 12 ? best : "default";
}

/** 清理任意 LocalizedMap 中非目标站点的多余语种键（例如在 en/zh 双语站清除脏 `.vi` 键，在纯 en 单语站清除 `.zh`）。 */
function pruneLocaleMap(map: Record<string, string> | undefined, allowed: ReadonlySet<string>): number {
  if (!map) return 0;
  let removed = 0;
  for (const key of Object.keys(map)) {
    if (!allowed.has(key)) {
      Reflect.deleteProperty(map, key);
      removed += 1;
    }
  }
  return removed;
}

/** 剔除档案中不属于 `dossier.locales` 的残留多余语种键（含 sectionCopy / rfqCopy）。 */
export function pruneUnusedLocaleKeys(dossier: EnterpriseDossier): number {
  const allowed = new Set(dossier.locales);
  let removed = 0;
  removed += pruneLocaleMap(dossier.brandName, allowed);
  removed += pruneLocaleMap(dossier.valueProposition?.headline, allowed);
  removed += pruneLocaleMap(dossier.valueProposition?.subheadline, allowed);
  removed += pruneLocaleMap(dossier.companyProfile?.summary, allowed);
  removed += pruneLocaleMap(dossier.trustSignals.manufacturingMethodology, allowed);
  removed += pruneLocaleMap(dossier.heroMedia?.alt, allowed);
  for (const m of dossier.factoryMedia ?? []) removed += pruneLocaleMap(m.alt, allowed);
  for (const a of dossier.contact.addresses) removed += pruneLocaleMap(a.fullAddress, allowed);
  for (const m of dossier.trustSignals.factoryMetrics) removed += pruneLocaleMap(m.label, allowed);
  for (const h of dossier.highlights ?? []) {
    removed += pruneLocaleMap(h.title, allowed);
    removed += pruneLocaleMap(h.description, allowed);
  }
  for (const s of dossier.processSteps ?? []) {
    removed += pruneLocaleMap(s.title, allowed);
    removed += pruneLocaleMap(s.description, allowed);
  }
  for (const c of dossier.categories) {
    removed += pruneLocaleMap(c.names, allowed);
    removed += pruneLocaleMap(c.descriptions, allowed);
  }
  for (const p of dossier.products) {
    removed += pruneLocaleMap(p.names, allowed);
    removed += pruneLocaleMap(p.summaries, allowed);
    for (const s of p.specs) removed += pruneLocaleMap(s.label, allowed);
    for (const a of p.attributes ?? []) {
      removed += pruneLocaleMap(a.label, allowed);
      removed += pruneLocaleMap(a.value, allowed);
    }
    for (const m of p.mediaAssets) removed += pruneLocaleMap(m.alt, allowed);
    for (const f of p.faqs) {
      removed += pruneLocaleMap(f.question, allowed);
      removed += pruneLocaleMap(f.answer, allowed);
    }
  }
  for (const cs of dossier.caseStudies ?? []) {
    removed += pruneLocaleMap(cs.title, allowed);
    removed += pruneLocaleMap(cs.industry, allowed);
    removed += pruneLocaleMap(cs.summary, allowed);
    removed += pruneLocaleMap(cs.outcome, allowed);
    for (const m of cs.metrics ?? []) removed += pruneLocaleMap(m.label, allowed);
    removed += pruneLocaleMap(cs.image?.alt, allowed);
  }
  for (const r of dossier.resources ?? []) {
    removed += pruneLocaleMap(r.title, allowed);
    removed += pruneLocaleMap(r.description, allowed);
  }
  for (const t of dossier.testimonials ?? []) {
    removed += pruneLocaleMap(t.quote, allowed);
    removed += pruneLocaleMap(t.role, allowed);
  }
  for (const st of dossier.stories ?? []) {
    removed += pruneLocaleMap(st.eyebrow, allowed);
    removed += pruneLocaleMap(st.title, allowed);
    removed += pruneLocaleMap(st.body, allowed);
    for (const hl of st.highlights ?? []) removed += pruneLocaleMap(hl, allowed);
    removed += pruneLocaleMap(st.image?.alt, allowed);
    removed += pruneLocaleMap(st.ctaLabel, allowed);
  }
  if (dossier.sectionCopy) {
    for (const entry of Object.values(dossier.sectionCopy)) {
      removed += pruneLocaleMap(entry.eyebrow, allowed);
      removed += pruneLocaleMap(entry.heading, allowed);
      removed += pruneLocaleMap(entry.subtitle, allowed);
    }
  }
  if (dossier.rfqCopy) {
    removed += pruneLocaleMap(dossier.rfqCopy.heading, allowed);
    removed += pruneLocaleMap(dossier.rfqCopy.subtitle, allowed);
    removed += pruneLocaleMap(dossier.rfqCopy.submitLabel, allowed);
  }
  return removed;
}

/**
 * 使用全仓共享的 `stripAiFluffFromDossierFields` 清理档案全部字段中的无依据 AI 腔夸大词（含 `products[].applications[]`），
 * 彻底对齐 `content-guard.ts` 扫描边界，消除返工死锁。
 */
export function stripAiFluffFromDossier(dossier: EnterpriseDossier): number {
  return stripAiFluffFromDossierFields(dossier);
}

/** 从档案核验事实构造 Proof Guard 白名单（数字按浮点归一化 + 认证），阻止模型编造任何未经核实的参数或资质。 */
function buildFactGuard(dossier: EnterpriseDossier): { numbers: Set<string>; certs: string } {
  const numbers = new Set<string>();
  const certChunks: string[] = [];
  const register = (text?: string) => {
    if (!text) return;
    certChunks.push(text.toLowerCase());
    for (const match of text.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? []) {
      numbers.add(normalizeNumericToken(match));
    }
  };

  if (dossier.foundedYear) {
    numbers.add(normalizeNumericToken(String(dossier.foundedYear)));
    const span = Math.max(0, new Date().getFullYear() - dossier.foundedYear);
    for (const y of [span - 1, span, span + 1]) {
      if (y > 0) numbers.add(normalizeNumericToken(String(y)));
    }
  }
  numbers.add(normalizeNumericToken(String(dossier.products.length)));
  numbers.add(normalizeNumericToken(String(dossier.categories.length)));

  for (const cert of dossier.trustSignals.certifications) register(cert);
  for (const m of dossier.trustSignals.factoryMetrics) {
    register(`${m.value} ${m.unit ?? ""}`);
    for (const l of Object.values(m.label)) register(l);
  }
  if (dossier.companyProfile) {
    for (const s of Object.values(dossier.companyProfile.summary)) register(s);
  }
  for (const h of dossier.highlights ?? []) {
    for (const t of [...Object.values(h.title), ...Object.values(h.description)]) register(t);
  }
  for (const s of dossier.processSteps ?? []) {
    for (const t of [...Object.values(s.title), ...Object.values(s.description)]) register(t);
  }
  for (const p of dossier.products) {
    register(p.sku);
    for (const t of [...Object.values(p.names), ...Object.values(p.summaries)]) register(t);
    for (const sp of p.specs) register(`${sp.value} ${sp.unit ?? ""}`);
    for (const attr of p.attributes ?? []) {
      for (const v of Object.values(attr.value)) register(v);
    }
    for (const app of p.applications) register(app);
  }
  for (const cs of dossier.caseStudies ?? []) {
    for (const t of [...Object.values(cs.title), ...Object.values(cs.summary), ...Object.values(cs.outcome)]) register(t);
    for (const m of cs.metrics ?? []) register(m.value);
  }
  return { numbers, certs: certChunks.join(" ") };
}

/** 校验单段模型产出文案是否同时通过 Proof Guard、零 AI 腔、行动导向 CTA（无空洞外贸套话）与目标语种纯净度约束。 */
function passesProofGuard(
  text: string,
  locale: string,
  guard: { numbers: Set<string>; certs: string }
): { ok: boolean; cleaned: string } {
  const cleaned = stripAiFluffText(text);
  if (!cleaned || cleaned.length < 4) return { ok: false, cleaned: "" };
  if (isHollowCtaOrTradeCliche(cleaned)) return { ok: false, cleaned: "" };
  if (locale === "en" && CJK_RE.test(cleaned)) return { ok: false, cleaned: "" };
  if (locale === "zh" && UNTRANSLATED_EN_SENTENCE_RE.test(cleaned)) return { ok: false, cleaned: "" };
  if (locale === "vi" && (CJK_RE.test(cleaned) || isUntranslatedEnglishInVi(cleaned))) {
    return { ok: false, cleaned: "" };
  }
  for (const cert of cleaned.match(CERT_CLAIM_RE) ?? []) {
    const norm = cert.toLowerCase().replace(/\s+/g, " ").trim();
    const compactCert = norm.replace(/\s+/g, "");
    if (!guard.certs.includes(norm) && !guard.certs.replace(/\s+/g, "").includes(compactCert)) {
      return { ok: false, cleaned: "" };
    }
  }
  for (const quant of cleaned.match(QUANT_CLAIM_RE) ?? []) {
    const nums = quant.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? [];
    for (const rawNum of nums) {
      const normalized = normalizeNumericToken(rawNum);
      if (!guard.numbers.has(normalized)) {
        return { ok: false, cleaned: "" };
      }
    }
  }
  return { ok: true, cleaned };
}

function industryNoun(industry: IndustryKind, locale: string): string {
  if (locale === "zh") {
    if (industry === "apparel") return "针织与定制成衣";
    if (industry === "components") return "精密工业零部件";
    if (industry === "industrial") return "工业装备与系统";
    return "核心制造产品";
  }
  if (locale === "vi") {
    if (industry === "apparel") return "dệt kim và trang phục gia công OEM/ODM";
    if (industry === "components") return "linh kiện công nghiệp chính xác";
    if (industry === "industrial") return "thiết bị và hệ thống công nghiệp";
    return "dòng sản phẩm sản xuất trực tiếp tại nhà máy";
  }
  if (industry === "apparel") return "custom apparel & knitwear";
  if (industry === "components") return "precision industrial components";
  if (industry === "industrial") return "industrial equipment & engineered systems";
  return "direct-factory manufacturing lines";
}

type TriText = { en: string; zh: string; vi: string };

interface SubVerticalCopyTemplate {
  eyebrows: Record<string, TriText>;
  headings: Record<string, TriText>;
  rfqHeading: TriText;
  rfqSubtitle: TriText;
  rfqSubmitLabel: TriText;
}

const SUB_VERTICAL_COPY_TEMPLATES: Record<CopySubVertical, SubVerticalCopyTemplate> = {
  "valve-fluid": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "VALVE LINEUP", zh: "阀门产品线", vi: "DÒNG VAN CÔNG NGHIỆP" },
      ComparisonMatrixBlock: { en: "PRESSURE & TRIM MATRIX", zh: "压力与通径选型", vi: "MA TRẬN ÁP SUẤT & DN" },
      FactoryProofGalleryBlock: { en: "HYDROTEST & FOUNDRY", zh: "铸造与试压基地", vi: "XƯỞNG ĐÚC & THỬ ÁP" },
      ProcessTimelineBlock: { en: "API 598 DELIVERY FLOW", zh: "制造与试压流程", vi: "QUY TRÌNH THỬ ÁP API 598" },
      CaseStudiesBlock: { en: "PIPELINE INSTALLATIONS", zh: "管线工况实证", vi: "DỰ ÁN ĐƯỜNG ỐNG THỰC TẾ" },
      ResourceDownloadsBlock: { en: "CV & TORQUE DATASHEETS", zh: "选型手册与图纸", vi: "TÀI LIỆU CV & BẢN VẼ" },
      RfqInquiryFormBlock: { en: "VALVE SIZING DESK", zh: "阀门工程选型", vi: "TƯ VẤN CHỌN VAN" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Engineered Valve Series & Trim Options", zh: "工业阀门系列与工况选型", vi: "Dòng van công nghiệp & lựa chọn kỹ thuật" },
      ComparisonMatrixBlock: { en: "Valve Class, Bore & Metallurgy Matrix", zh: "通径、压力等级与材质对照表", vi: "Bảng đối chiếu kích thước DN, cấp áp suất & vật liệu" },
      FactoryProofGalleryBlock: { en: "Machining, Hardfacing & Hydrotest Facilities", zh: "精密机加、堆焊与水压检验车间", vi: "Cơ sở gia công chính xác & thử áp thủy lực" },
      ProcessTimelineBlock: { en: "From Casting Inspection to Final Hydrotest", zh: "从毛坯光谱检测到出厂水压验收", vi: "Từ kiểm tra phôi đúc đến thử áp xuất xưởng" },
    },
    rfqHeading: {
      en: "Request Valve Sizing & Engineering Quote",
      zh: "提交介质工况 · 获取阀门选型与工程报价",
      vi: "Gửi thông số lưu chất & nhận báo giá chọn van",
    },
    rfqSubtitle: {
      en: "Share nominal size (DN/inch), pressure class, media temperature, and actuation requirements.",
      zh: "请提供公称通径、压力等级、介质温度与执行机构配置要求。",
      vi: "Chia sẻ kích thước danh nghĩa (DN), cấp áp suất, nhiệt độ lưu chất và bộ truyền động.",
    },
    rfqSubmitLabel: {
      en: "Get Valve Sizing & Quote",
      zh: "获取阀门选型与工程报价",
      vi: "Nhận tư vấn chọn van & báo giá",
    },
  },
  "laser-photonics": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "PHOTONIC SYSTEMS", zh: "激光装备矩阵", vi: "HỆ THỐNG LASER QUANG HỌC" },
      ComparisonMatrixBlock: { en: "BEAM & BED PARAMETERS", zh: "功率与幅面参数", vi: "THÔNG SỐ CÔNG SUẤT & KHỔ CẮT" },
      FactoryProofGalleryBlock: { en: "OPTICAL CLEANROOM", zh: "洁净光路标定", vi: "PHÒNG SẠCH QUANG HỌC" },
      ProcessTimelineBlock: { en: "COUPON TRIAL TO FAT", zh: "打样试切至联调", vi: "CẮT THỬ MẪU ĐẾN NGHIỆM THU" },
      CaseStudiesBlock: { en: "PRODUCTION CELL PROOF", zh: "产线节拍案例", vi: "ỨNG DỤNG DÂY CHUYỀN THỰC TẾ" },
      TestimonialsBlock: { en: "PROCESS ENGINEER NOTES", zh: "工艺团队实测反馈", vi: "ĐÁNH GIÁ TỪ KỸ SƯ QUY TRÌNH" },
      RfqInquiryFormBlock: { en: "LASER TRIAL & RFQ", zh: "激光打样与询价", vi: "ĐĂNG KÝ CẮT THỬ LASER" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Fiber Laser & Galvo Optical Workstations", zh: "光纤激光切割与高速振镜焊接系统", vi: "Hệ thống cắt laser sợi quang & hàn quét Galvo" },
      ComparisonMatrixBlock: { en: "Optical Power, Field & Repeatability Matrix", zh: "激光功率、扫描幅面与定位精度对照", vi: "So sánh công suất quang, vùng quét & độ lặp lại" },
      FactoryProofGalleryBlock: { en: "Optical Alignment Bay & Class 1 Safety Lab", zh: "光束准直洁净间与安全标定车间", vi: "Phòng sạch căn chỉnh quang học & kiểm định an toàn" },
      ProcessTimelineBlock: { en: "Sample Coupon Cutting & Commissioning Path", zh: "材质试样验证、出厂验收与产线联调", vi: "Quy trình cắt thử phôi mẫu & bàn giao dây chuyền" },
    },
    rfqHeading: {
      en: "Request a Laser Processing Evaluation & Quote",
      zh: "预约激光打样评估与方案报价",
      vi: "Yêu cầu đánh giá gia công laser & báo giá",
    },
    rfqSubtitle: {
      en: "Share alloy grade, plate thickness, working area, and required laser power range.",
      zh: "请提供工件材质、最大板厚/熔深、有效幅面及目标功率段需求。",
      vi: "Cung cấp mác vật liệu, độ dày tấm, khổ làm việc và dải công suất laser mục tiêu.",
    },
    rfqSubmitLabel: {
      en: "Book Laser Sample & Quote",
      zh: "预约激光打样与方案报价",
      vi: "Đặt lịch cắt thử laser & báo giá",
    },
  },
  "optics-vision": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "IMAGING OPTICS", zh: "光学成像组件", vi: "QUANG HỌC THỊ GIÁC MÁY" },
      ComparisonMatrixBlock: { en: "OPTICAL BENCH SPECS", zh: "光学参数对照", vi: "BẢNG THÔNG SỐ QUANG HỌC" },
      FactoryProofGalleryBlock: { en: "MTF & COATING LAB", zh: "镀膜与 MTF 检测", vi: "PHÒNG ĐO MTF & TRÁNG PHỦ" },
      ProcessTimelineBlock: { en: "OPTICAL DESIGN WORKFLOW", zh: "光学定型与检测", vi: "QUY TRÌNH THIẾT KẾ QUANG HỌC" },
      RfqInquiryFormBlock: { en: "VISION OPTICS DESK", zh: "视觉光学选型", vi: "TƯ VẤN QUANG HỌC" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Telecentric Lenses, Cameras & Vision Illuminators", zh: "工业远心镜头、面阵相机与机器视觉光源", vi: "Ống kính viễn tâm, camera công nghiệp & nguồn sáng thị giác" },
      ComparisonMatrixBlock: { en: "Sensor Format, Working Distance & Mount Summary", zh: "靶面尺寸、工作距离与接口速览", vi: "Tổng hợp khổ cảm biến, khoảng cách làm việc & ngàm ống kính" },
      FactoryProofGalleryBlock: { en: "Precision Grinding, Coating & MTF Metrology", zh: "精密光学冷加工、真空镀膜与 MTF 检测", vi: "Gia công quang học chính xác, tráng phủ & đo MTF" },
      ProcessTimelineBlock: { en: "Optical Simulation, Prototyping & Lot Inspection", zh: "光学仿真评估、样机验证与批量出检", vi: "Mô phỏng quang học, làm mẫu thử & kiểm định lô hàng" },
    },
    rfqHeading: {
      en: "Request Optical Lens & Vision Evaluation Quote",
      zh: "预约机器视觉镜头选型评估与报价",
      vi: "Yêu cầu tư vấn ống kính thị giác máy & báo giá",
    },
    rfqSubtitle: {
      en: "Provide target field of view, working distance, sensor format, and inspection resolution.",
      zh: "请提供检测视野（FOV）、工作距离、靶面尺寸与解析度要求。",
      vi: "Chia sẻ trường nhìn (FOV), khoảng cách làm việc, khổ cảm biến và độ phân giải kiểm tra.",
    },
    rfqSubmitLabel: {
      en: "Request Optical Evaluation & Quote",
      zh: "获取光学镜头评估与报价",
      vi: "Nhận đánh giá ống kính & báo giá",
    },
  },
  "cnc-machining": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "MACHINED HARDWARE", zh: "精密机加件目录", vi: "CHI TIẾT GIA CÔNG CNC" },
      ComparisonMatrixBlock: { en: "TOLERANCE & ALLOY TABLE", zh: "公差与合金规格", vi: "BẢNG DUNG SAI & HỢP KIM" },
      FactoryProofGalleryBlock: { en: "5-AXIS & CMM FLOOR", zh: "五轴车间与三坐标", vi: "XƯỞNG 5 TRỤC & ĐO CMM" },
      ProcessTimelineBlock: { en: "DFM TO FIRST ARTICLE", zh: "DFM 至首件检验", vi: "TỪ PHÂN TÍCH DFM ĐẾN FAI" },
      CaseStudiesBlock: { en: "FLIGHT & TURBINE CASES", zh: "航空精密交付案例", vi: "DỰ ÁN HÀNG KHÔNG & CƠ KHÍ" },
      ResourceDownloadsBlock: { en: "QUALITY & DFM PACKETS", zh: "质量体系与工艺手册", vi: "HỒ SƠ CHẤT LƯỢNG & DFM" },
      TestimonialsBlock: { en: "BUYER AUDIT FEEDBACK", zh: "工程采购审厂评价", vi: "PHẢN HỒI ĐÁNH GIÁ NHÀ MÁY" },
      MediaStoryBlock: { en: "SHOPFLOOR DISCIPLINE", zh: "精密机加工艺纪实", vi: "KỶ LUẬT XƯỞNG CƠ KHÍ" },
      RfqInquiryFormBlock: { en: "STEP / DWG QUOTE DESK", zh: "图纸与机加报价", vi: "BÁO GIÁ THEO BẢN VẼ CAD" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "5-Axis CNC Components & Precision Assemblies", zh: "五轴精密加工件与复杂结构组件", vi: "Linh kiện phay CNC 5 trục & cụm cơ khí chính xác" },
      ComparisonMatrixBlock: { en: "Envelope, Tolerance & Alloy Capability Matrix", zh: "加工行程、公差等级与合金对照矩阵", vi: "Ma trận hành trình, dung sai & hợp kim gia công" },
      FactoryProofGalleryBlock: { en: "Multi-Axis Machining Centers & CMM Metrology", zh: "五轴加工中心与恒温三坐标检验室", vi: "Trung tâm gia công đa trục & phòng đo CMM" },
      ProcessTimelineBlock: { en: "DFM Review, First-Article Inspection & Serialization", zh: "图纸 DFM 评审、首件 FAI 检验与批次追溯", vi: "Đánh giá DFM, kiểm tra mẫu đầu tiên FAI & truy xuất lô" },
    },
    rfqHeading: {
      en: "Upload Drawing Specs for a CNC Machining Quote",
      zh: "提交零件图纸与公差 · 获取五轴 CNC 加工报价",
      vi: "Gửi bản vẽ & dung sai để nhận báo giá gia công CNC",
    },
    rfqSubtitle: {
      en: "Share alloy grade, tightest GD&T tolerance, surface finish, and first-article or batch quantity.",
      zh: "请提供材料牌号、最严形位公差、表面处理及首件/批量需求。",
      vi: "Cung cấp mác hợp kim, dung sai GD&T, xử lý bề mặt và số lượng mẫu/lô sản xuất.",
    },
    rfqSubmitLabel: {
      en: "Upload Drawing for CNC Quote",
      zh: "上传图纸获取 CNC 报价",
      vi: "Gửi bản vẽ nhận báo giá CNC",
    },
  },
  "new-energy-bess": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "STORAGE ARCHITECTURES", zh: "储能系统矩阵", vi: "KIẾN TRÚC LƯU TRỮ ĐIỆN" },
      ComparisonMatrixBlock: { en: "CAPACITY & C-RATE SPEC", zh: "容量与倍率参数", vi: "THÔNG SỐ DUNG LƯỢNG & C-RATE" },
      FactoryProofGalleryBlock: { en: "PACK & THERMAL LAB", zh: "PACK 产线与热管理", vi: "DÂY CHUYỀN PACK & THỬ NHIỆT" },
      ProcessTimelineBlock: { en: "GRID SIZING TO COMMISSIONING", zh: "方案测算至并网", vi: "TỪ THIẾT KẾ ĐẾN HÒA LƯỚI" },
      CaseStudiesBlock: { en: "C&I DEPLOYMENT PROOF", zh: "工商业储能案例", vi: "DỰ ÁN BESS THƯƠNG MẠI" },
      RfqInquiryFormBlock: { en: "BESS SIZING DESK", zh: "储能方案与报价", vi: "TƯ VẤN HỆ THỐNG BESS" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Liquid-Cooled C&I BESS & Utility Storage Blocks", zh: "液冷工商业储能柜与高倍率储能系统", vi: "Tủ lưu trữ năng lượng BESS làm mát bằng chất lỏng" },
      ComparisonMatrixBlock: { en: "Energy Capacity, Voltage Window & Thermal Matrix", zh: "储能容量、直流电压与热管理参数对照", vi: "Bảng so sánh dung lượng, dải điện áp & làm mát" },
      FactoryProofGalleryBlock: { en: "Automated Cell Grading & Rack Integration Line", zh: "电芯分选、模组 PACK 与整柜测试产线", vi: "Dây chuyền phân loại cell & lắp ráp tủ BESS tự động" },
      ProcessTimelineBlock: { en: "Load Profiling, Factory FAT & Grid Commissioning", zh: "负荷测算、出厂 FAT 测试与并网调试流程", vi: "Khảo sát phụ tải, thử nghiệm FAT & vận hành hòa lưới" },
    },
    rfqHeading: {
      en: "Request a BESS Sizing Proposal & Factory Quote",
      zh: "提交负荷曲线 · 获取储能系统配置与报价",
      vi: "Yêu cầu đề xuất cấu hình hệ thống BESS & báo giá",
    },
    rfqSubtitle: {
      en: "Include target MWh/kWh capacity, grid voltage, peak-shaving or backup duty, and regional grid code.",
      zh: "请提供装机容量（kWh/MWh）、并网电压、削峰填谷或备电工况及目标认证标准。",
      vi: "Ghi rõ dung lượng kWh/MWh mục tiêu, điện áp lưới, chế độ vận hành và tiêu chuẩn lưới địa phương.",
    },
    rfqSubmitLabel: {
      en: "Request BESS Proposal & Pricing",
      zh: "获取储能方案与配置报价",
      vi: "Nhận đề xuất hệ thống BESS & báo giá",
    },
  },
  "medical-clean": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "STERILE PORTFOLIO", zh: "无菌医疗产品线", vi: "DANH MỤC Y TẾ VÔ TRÙNG" },
      ComparisonMatrixBlock: { en: "CLEANROOM & LOT SPECS", zh: "洁净与规格对照", vi: "THÔNG SỐ PHÒNG SẠCH" },
      FactoryProofGalleryBlock: { en: "ISO CLASS 5 CLEANROOM", zh: "百级洁净生产基地", vi: "PHÒNG SẠCH ISO CLASS 5" },
      ProcessTimelineBlock: { en: "VALIDATION & LOT RELEASE", zh: "验证与批次放行", vi: "THẨM ĐỊNH & XUẤT LÔ" },
      ResourceDownloadsBlock: { en: "REGULATORY DOSSIERS", zh: "合规与验证文档", vi: "HỒ SƠ PHÁP LÝ & KIỂM ĐỊNH" },
      BuyerFaqAccordionBlock: { en: "QA & STERILITY FAQ", zh: "合规与无菌问答", vi: "HỎI ĐÁP VÔ TRÙNG & QA" },
      RfqInquiryFormBlock: { en: "CLINICAL SUPPLY DESK", zh: "医疗合规样品通道", vi: "YÊU CẦU MẪU Y TẾ" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Cleanroom IVD Consumables & Sterile Assemblies", zh: "无菌体外诊断耗材与洁净医疗组件", vi: "Vật tư chẩn đoán IVD & linh kiện y tế phòng sạch" },
      ComparisonMatrixBlock: { en: "Sterility, Polymer Grade & Dimensional Matrix", zh: "无菌等级、医用树脂与关键尺寸矩阵", vi: "Ma trận độ vô trùng, nhựa y tế & kích thước chuẩn" },
      FactoryProofGalleryBlock: { en: "Validated ISO Cleanrooms & Bioburden QC Lab", zh: "认证洁净车间与微生物/理化检验实验室", vi: "Phòng sạch đạt chuẩn ISO & phòng kiểm nghiệm vi sinh" },
      ProcessTimelineBlock: { en: "IQ/OQ/PQ Validation, Sterilization & Lot Traceability", zh: "工艺验证、灭菌放行与全批次医疗追溯", vi: "Thẩm định IQ/OQ/PQ, tiệt trùng & truy xuất lô y tế" },
    },
    rfqHeading: {
      en: "Request Sterile Medical Samples & Compliance Dossier",
      zh: "申请医疗无菌样品与 ISO 13485 合规档案",
      vi: "Yêu cầu mẫu vật tư y tế vô trùng & hồ sơ tuân thủ",
    },
    rfqSubtitle: {
      en: "Share device SKU, regulatory market, sterilization protocol, and annual demand schedule.",
      zh: "请说明意向医疗耗材/组件型号、目标注册法规、灭菌方式及年度供应计划。",
      vi: "Cung cấp mã sản phẩm y tế, thị trường đăng ký, chuẩn tiệt trùng và kế hoạch cung ứng.",
    },
    rfqSubmitLabel: {
      en: "Request Sterile Samples & Dossier",
      zh: "申请无菌样品与合规档案",
      vi: "Yêu cầu mẫu vô trùng & hồ sơ QA",
    },
  },
  "filtration-hvac": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "FILTRATION RANGE", zh: "工业过滤产品线", vi: "DÒNG LỌC KHÍ CÔNG NGHIỆP" },
      ComparisonMatrixBlock: { en: "AIRFLOW & EFFICIENCY", zh: "风量与过滤效率", vi: "LƯU LƯỢNG & HIỆU SUẤT LỌC" },
      FactoryProofGalleryBlock: { en: "SCAN TEST & PLEAT LINE", zh: "检漏测试与折纸线", vi: "KIỂM TRA RÒ RỈ & DÂY CHUYỀN GẤP LỌC" },
      ProcessTimelineBlock: { en: "EN 1822 TEST FLOW", zh: "生产与逐台检漏", vi: "QUY TRÌNH KIỂM ĐỊNH EN 1822" },
      ResourceDownloadsBlock: { en: "PRESSURE DROP CURVES", zh: "阻力曲线与认证书", vi: "BIỂU ĐỒ TỔN THẤT ÁP & CHỨNG CHỈ" },
      RfqInquiryFormBlock: { en: "HVAC SIZING DESK", zh: "净化选型与询盘", vi: "TƯ VẤN CHỌN LỌC HVAC" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "HEPA / ULPA Filters & Industrial Air Handling Units", zh: "工业高效 HEPA 过滤器与洁净暖通机组", vi: "Bộ lọc khí HEPA / ULPA & thiết bị xử lý không khí HVAC" },
      ComparisonMatrixBlock: { en: "Efficiency Class, Airflow & Pressure Drop Matrix", zh: "过滤等级、额定风量与初阻力对照表", vi: "Bảng so sánh cấp lọc, lưu lượng gió & trở lực ban đầu" },
      FactoryProofGalleryBlock: { en: "Automated Pleating & Individual MPPS Scan Testing", zh: "全自动无隔板折纸产线与逐台扫描检漏", vi: "Dây chuyền gấp lọc tự động & phòng quét kiểm tra MPPS" },
      ProcessTimelineBlock: { en: "Airflow Sizing, Media Pleating & Scan Certification", zh: "风量选型、滤料成型与逐台检漏出厂", vi: "Tính toán lưu lượng, gia công lõi lọc & cấp chứng nhận quét" },
    },
    rfqHeading: {
      en: "Request Industrial Filtration Sizing & OEM Quote",
      zh: "提交风量与尺寸 · 获取工业过滤选型与报价",
      vi: "Yêu cầu tư vấn chọn lọc khí công nghiệp & báo giá OEM",
    },
    rfqSubtitle: {
      en: "Provide nominal frame dimensions (W×H×D), target efficiency class (H13/H14/U15), airflow, and operating humidity.",
      zh: "请提供外形尺寸（W×H×D）、过滤效率等级、额定风量及使用环境温湿度。",
      vi: "Chia sẻ kích thước khung (W×H×D), cấp lọc mục tiêu, lưu lượng gió và độ ẩm vận hành.",
    },
    rfqSubmitLabel: {
      en: "Get Filtration Sizing & Quote",
      zh: "获取过滤风量选型与报价",
      vi: "Nhận tư vấn chọn lọc khí & báo giá",
    },
  },
  "electronics-oem": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "PCBA & EMS ASSEMBLIES", zh: "电子装联产品线", vi: "CỤM MẠCH PCBA & EMS" },
      ComparisonMatrixBlock: { en: "SMT & PROCESS CAPABILITY", zh: "贴装与制程能力", vi: "NĂNG LỰC DÁN SMT & QUY TRÌNH" },
      FactoryProofGalleryBlock: { en: "SMT, AOI & X-RAY LINES", zh: "SMT 与 X-Ray 检测线", vi: "DÂY CHUYỀN SMT, AOI & X-RAY" },
      ProcessTimelineBlock: { en: "BOM TO ICT TEST FLOW", zh: "DFM 至功能测试", vi: "TỪ BOM ĐẾN KIỂM THỬ ICT" },
      RfqInquiryFormBlock: { en: "BOM / GERBER QUOTE", zh: "BOM 与图纸询价", vi: "BÁO GIÁ BOM / GERBER" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Automotive-Grade PCBA & Turnkey Electronic Assemblies", zh: "车规级 PCBA 装联与高可靠电子组件", vi: "Lắp ráp mạch PCBA tiêu chuẩn ô tô & cụm điện tử chìa khóa trao tay" },
      ComparisonMatrixBlock: { en: "Layer Stack, Pitch & Inspection Capability Matrix", zh: "板层结构、最小间距与测试能力矩阵", vi: "Ma trận số lớp mạch, bước chân linh kiện & năng lực kiểm tra" },
      FactoryProofGalleryBlock: { en: "High-Speed SMT Lines, 3D SPI & Automated X-Ray", zh: "高速 SMT 贴片产线、3D SPI 与在线 X-Ray 检验", vi: "Dây chuyền SMT tốc độ cao, 3D SPI & kiểm tra X-Ray tự động" },
      ProcessTimelineBlock: { en: "Gerber DFM, Component Sourcing, SMT & End-of-Line Test", zh: "Gerber 审查、元器件齐套、贴装焊接与终测交付", vi: "Kiểm tra Gerber DFM, cung ứng linh kiện, hàn SMT & kiểm thử cuối chuyền" },
    },
    rfqHeading: {
      en: "Send BOM & Gerber Specs for an Automotive PCBA Quote",
      zh: "提交 BOM 与 Gerber · 获取车规 PCBA 工程报价",
      vi: "Gửi tệp BOM & Gerber để nhận báo giá lắp ráp PCBA",
    },
    rfqSubtitle: {
      en: "Include board layer count, minimum BGA pitch, IPC class, and prototype or series build volume.",
      zh: "请提供板层数、最小 BGA 间距、IPC 等级及样板/量产套数要求。",
      vi: "Ghi rõ số lớp PCB, bước chân BGA nhỏ nhất, tiêu chuẩn IPC và sản lượng mẫu/hàng loạt.",
    },
    rfqSubmitLabel: {
      en: "Upload BOM & Gerber for Quote",
      zh: "提交 BOM 与 Gerber 获取报价",
      vi: "Gửi BOM & Gerber nhận báo giá PCBA",
    },
  },
  "packaging-oem": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "STRUCTURAL PACKAGING", zh: "结构包装作品", vi: "BAO BÌ CẤU TRÚC CAO CẤP" },
      ComparisonMatrixBlock: { en: "BOARD & FINISH MATRIX", zh: "纸克重与工艺矩阵", vi: "BẢNG ĐỊNH LƯỢNG GIẤY & HOÀN THIỆN" },
      FactoryProofGalleryBlock: { en: "PRESS & FINISHING FLOOR", zh: "印艺与后道车间", vi: "XƯỞNG IN & GIA CÔNG HOÀN THIỆN" },
      ProcessTimelineBlock: { en: "DIELINE TO MASS RUN", zh: "刀版打样至大货", vi: "TỪ BẢN VẼ KHUÔN BẾ ĐẾN SẢN XUẤT" },
      TestimonialsBlock: { en: "BRAND PACKAGING NOTES", zh: "品牌包装团队反馈", vi: "ĐÁNH GIÁ TỪ THƯƠNG HIỆU" },
      RfqInquiryFormBlock: { en: "PACKAGING BRIEF DESK", zh: "包装结构与打样询盘", vi: "YÊU CẦU MẪU BAO BÌ" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Rigid Gift Boxes, Molded Pulp & Sustainable Packaging", zh: "高定精品硬盒、环保纸浆模塑与可持续包装", vi: "Hộp cứng cao cấp, khay bột giấy định hình & bao bì bền vững" },
      ComparisonMatrixBlock: { en: "Board Caliper, Coating & Sustainability Matrix", zh: "灰板克重、表面印艺与环保认证对照", vi: "So sánh định lượng bìa, kỹ thuật ép nhũ & chứng nhận bền vững" },
      FactoryProofGalleryBlock: { en: "Offset Printing, Foil Stamping & Rigid-Box Lines", zh: "多色胶印、烫金压纹与全自动精品盒产线", vi: "Hệ thống in offset, ép kim dập nổi & dây chuyền làm hộp cứng" },
      ProcessTimelineBlock: { en: "CAD Dieline, White Dummy, Print Proof & Bulk Packout", zh: "结构刀版、白样核对、上机色样与批量交付", vi: "Thiết kế khuôn bế CAD, mẫu trắng, duyệt màu in & đóng gói hàng loạt" },
    },
    rfqHeading: {
      en: "Request Structural Packaging Samples & OEM Quote",
      zh: "申请结构白样与定制礼盒包装报价",
      vi: "Yêu cầu mẫu cấu trúc hộp & báo giá gia công bao bì OEM",
    },
    rfqSubtitle: {
      en: "Share internal box dimensions (L×W×H), paperboard or FSC stock, finishing effects, and run quantity.",
      zh: "请提供内径尺寸（长×宽×高）、纸张/FSC 基材、烫金压纹工艺及起订数量。",
      vi: "Chia sẻ kích thước lòng hộp (D×R×C), chất liệu giấy FSC, hiệu ứng bề mặt và số lượng đặt hàng.",
    },
    rfqSubmitLabel: {
      en: "Start Custom Packaging Brief",
      zh: "提交包装需求申请结构白样",
      vi: "Gửi yêu cầu thiết kế & mẫu bao bì",
    },
  },
  "architectural-materials": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "ARCHITECTURAL SURFACES", zh: "建筑饰面与岩板", vi: "VẬT LIỆU BỀ MẶT KIẾN TRÚC" },
      ComparisonMatrixBlock: { en: "SLAB FORMAT & SLIP RATING", zh: "规格与物理指标", vi: "QUY CÁCH TẤM & CHỐNG TRƠN" },
      FactoryProofGalleryBlock: { en: "KILN & DIGITAL GLAZING", zh: "窑炉烧成与施釉线", vi: "LÒ NUNG & TRÁNG MEN KỸ THUẬT SỐ" },
      ProcessTimelineBlock: { en: "SWATCH TO CONTAINER LOAD", zh: "小样选色至整柜出口", vi: "TỪ MẪU GẠCH ĐẾN XUẤT CONTAINER" },
      RfqInquiryFormBlock: { en: "SWATCH & PROJECT RFQ", zh: "工程样板与项目询价", vi: "YÊU CẦU MẪU & BÁO GIÁ DỰ ÁN" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Large-Format Sintered Slabs & Architectural Porcelain", zh: "大规格烧结岩板与工程通体瓷砖系列", vi: "Tấm đá nung kết khổ lớn & gạch porcelain kiến trúc" },
      ComparisonMatrixBlock: { en: "Slab Thickness, Water Absorption & Slip Resistance", zh: "板材厚度、吸水率与防滑等级规格对照", vi: "Đối chiếu độ dày tấm, độ hút nước & hệ số chống trượt" },
      FactoryProofGalleryBlock: { en: "Roller Kilns, Press Tonnage & Shade Calibration", zh: "宽体辊道窑、万吨压机与色号分拣产线", vi: "Lò nung con lăn, máy ép tải trọng lớn & phân loại sắc độ" },
      ProcessTimelineBlock: { en: "Sample Swatch Approval, Lot Firing & Export Crating", zh: "色板确认、同批排产烧成与出口木架装箱", vi: "Duyệt mẫu bề mặt, nung đồng lô & đóng kiện gỗ xuất khẩu" },
    },
    rfqHeading: {
      en: "Request Architectural Swatches & Project Export Quote",
      zh: "申请岩板色卡样板与工程出口报价",
      vi: "Yêu cầu hộp mẫu vật liệu & báo giá xuất khẩu dự án",
    },
    rfqSubtitle: {
      en: "Share slab size, thickness (mm), matte or honed finish, project square meterage, and destination port.",
      zh: "请提供规格尺寸、厚度（mm）、表面哑光/柔光工艺、工程面积及目的港。",
      vi: "Cung cấp kích thước tấm, độ dày (mm), hoàn thiện bề mặt, diện tích dự án và cảng đến.",
    },
    rfqSubmitLabel: {
      en: "Request Swatches & CAD Package",
      zh: "申请岩板样块与工程报价",
      vi: "Yêu cầu hộp mẫu & tài liệu CAD",
    },
  },
  "food-beverage-machinery": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "ROASTING MACHINERY", zh: "商用烘焙装备", vi: "MÁY RANG CÔNG NGHIỆP" },
      ComparisonMatrixBlock: { en: "BATCH & BURNER MATRIX", zh: "产能与热源参数", vi: "BẢNG CÔNG SUẤT MẺ & ĐẦU ĐỐT" },
      FactoryProofGalleryBlock: { en: "DRUM FABRICATION BAY", zh: "滚筒精工与装配车间", vi: "XƯỞNG CHẾ TẠO TRỐNG RANG" },
      ProcessTimelineBlock: { en: "BUILD TO ROAST TRIAL", zh: "定制装配至烘焙测试", vi: "LẮP RÁP ĐẾN RANG THỬ NGHIỆM" },
      RfqInquiryFormBlock: { en: "ROASTERY MACHINE QUOTE", zh: "烘焙机型配置询盘", vi: "TƯ VẤN MÁY RANG CÀ PHÊ" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Commercial Drum Roasters, Afterburners & Loaders", zh: "商用铸铁滚筒烘焙机、催化尾气净化与上料系统", vi: "Máy rang trống gang thương mại, bộ xử lý khói & cấp liệu" },
      ComparisonMatrixBlock: { en: "Batch Capacity, Heating Source & Throughput Matrix", zh: "单锅产能、热源方式与小时产出对照表", vi: "So sánh công suất mỗi mẻ, nguồn nhiệt & sản lượng giờ" },
      FactoryProofGalleryBlock: { en: "Cast-Iron Drum Machining & Thermal Commissioning Bay", zh: "双层滚筒动平衡加工与热风曲线测试区", vi: "Gia công trống gang hai lớp & kiểm định biểu đồ nhiệt" },
      ProcessTimelineBlock: { en: "Capacity Sizing, Gas/Voltage Build & Factory Burn-In", zh: "产能选型、燃气电压定制与出厂热机试烘", vi: "Chọn công suất, tùy chỉnh gas/điện áp & chạy thử xuất xưởng" },
    },
    rfqHeading: {
      en: "Request Commercial Roaster Specs & Factory Quote",
      zh: "提交烘焙产能需求 · 获取商用烘焙机配置与报价",
      vi: "Yêu cầu cấu hình máy rang thương mại & báo giá nhà máy",
    },
    rfqSubtitle: {
      en: "Specify target batch weight (kg), natural gas/LPG/electric heating, local voltage, and emission control needs.",
      zh: "请说明目标单锅公斤数、气源/电加热方式、当地电压制式及尾气净化需求。",
      vi: "Nêu rõ khối lượng mẻ rang (kg), nguồn nhiệt gas/điện, điện áp địa phương và yêu cầu xử lý khói.",
    },
    rfqSubmitLabel: {
      en: "Get Roaster Specs & Pricing",
      zh: "获取烘焙机配置与工厂报价",
      vi: "Nhận cấu hình máy rang & báo giá",
    },
  },
  "activewear-odm": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "PERFORMANCE STYLES", zh: "功能运动款式", vi: "BỘ SƯU TẬP THỂ THAO" },
      ComparisonMatrixBlock: { en: "FABRIC & GSM MATRIX", zh: "面料克重规格", vi: "BẢNG CHẤT LIỆU & ĐỊNH LƯỢNG GSM" },
      FactoryProofGalleryBlock: { en: "SEAMLESS KNIT FLOOR", zh: "无缝织造与品控车间", vi: "XƯỞNG DỆT KHÔNG ĐƯỜNG MAY" },
      ProcessTimelineBlock: { en: "TECH PACK TO BULK", zh: "纸样打样至大货", vi: "TỪ TECH PACK ĐẾN HÀNG LOẠT" },
      MediaStoryBlock: { en: "TEXTILE ENGINEERING", zh: "功能面料织造工艺", vi: "KỸ THUẬT VẢI THỂ THAO" },
      TestimonialsBlock: { en: "ATHLEISURE PARTNERS", zh: "合作运动品牌反馈", vi: "ĐỐI TÁC THƯƠNG HIỆU THỂ THAO" },
      RfqInquiryFormBlock: { en: "SAMPLING & ODM DESK", zh: "打样与 ODM 合作", vi: "YÊU CẦU LÀM MẪU ODM" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Seamless Activewear Silhouettes & Performance Knits", zh: "无缝运动上衣、高弹紧身裤与功能针织系列", vi: "Trang phục thể thao không đường may & vải dệt kỹ thuật" },
      ComparisonMatrixBlock: { en: "Yarn Blend, GSM Weight & Compression Matrix", zh: "纱线成分、面料克重与弹力支撑对照", vi: "So sánh thành phần sợi, định lượng GSM & độ co giãn" },
      FactoryProofGalleryBlock: { en: "Circular Knitting Floor, Lab-Dip & AQL Inspection", zh: "圆筒无缝织造机台、潘通定染与 AQL 验货线", vi: "Khu máy dệt tròn, nhuộm màu Pantone & kiểm hàng AQL" },
      ProcessTimelineBlock: { en: "Pantone Lab-Dip, Fit Sample & Private-Label Bulk", zh: "潘通色样、版型试穿确认与私标大货交付", vi: "Nhuộm mẫu màu Pantone, duyệt phom & sản xuất nhãn riêng" },
    },
    rfqHeading: {
      en: "Request Activewear Fit Samples & OEM/ODM Quote",
      zh: "申请运动成衣打样与 OEM/ODM 工厂报价",
      vi: "Yêu cầu mẫu thử đồ thể thao & báo giá OEM/ODM",
    },
    rfqSubtitle: {
      en: "Share style numbers, preferred yarn composition and GSM weight, Pantone shades, and MOQ per colorway.",
      zh: "请告知意向款号、目标纱线成分与克重、潘通色号及单色预计订货量。",
      vi: "Chia sẻ mã mẫu, thành phần sợi và định lượng GSM, mã màu Pantone và số lượng mỗi màu.",
    },
    rfqSubmitLabel: {
      en: "Request Fit Samples & MOQ Quote",
      zh: "申请运动样衣与 OEM 报价",
      vi: "Yêu cầu mẫu thử & báo giá MOQ",
    },
  },
  "knitwear-atelier": {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "ATELIER LOOKBOOK", zh: "工坊针织画册", vi: "BỘ SƯU TẬP DỆT KIM" },
      FactoryProofGalleryBlock: { en: "KNITTING ATELIER", zh: "针织工坊实景", vi: "XƯỞNG DỆT KIM THỦ CÔNG" },
      ProcessTimelineBlock: { en: "YARN TO GARMENT", zh: "选纱至成衣工艺", vi: "TỪ SỢI ĐẾN THÀNH PHẨM" },
      MediaStoryBlock: { en: "WHOLE-GARMENT CRAFT", zh: "一线成型织造故事", vi: "NGHỆ THUẬT DỆT NGUYÊN CHIẾC" },
      TestimonialsBlock: { en: "STUDIO COLLECTORS", zh: "独立设计师品牌评价", vi: "ĐÁNH GIÁ TỪ NHÀ THIẾT KẾ" },
      RfqInquiryFormBlock: { en: "ATELIER SAMPLING", zh: "工坊打样预约", vi: "ĐẶT LỊCH LÀM MẪU" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Fine-Gauge Knitwear & Traceable Yarn Silhouettes", zh: "精细针型成衣与可溯源天然纱线系列", vi: "Dòng dệt kim sợi mịn & len truy xuất nguồn gốc" },
      FactoryProofGalleryBlock: { en: "Flat-Bed Looms, Washing & Light-Table Inspection", zh: "电脑横机车间、缩绒洗水与灯台逐件检验", vi: "Xưởng máy dệt phẳng, giặt xử lý & kiểm tra bàn sáng" },
      ProcessTimelineBlock: { en: "Yarn Tension, Prototype Knitting & Bulk Finishing", zh: "密目选纱、首版样衣织造与大货后整检验", vi: "Chọn độ căng sợi, dệt mẫu đầu & hoàn thiện hàng loạt" },
    },
    rfqHeading: {
      en: "Ask About Atelier Samples & Private-Label Knitwear",
      zh: "预约针织工坊打样与私标定制报价",
      vi: "Tư vấn làm mẫu dệt kim & gia công nhãn riêng",
    },
    rfqSubtitle: {
      en: "Share target silhouettes, yarn composition, gauge preference, and seasonal order quantity.",
      zh: "请告知意向款式、期望纱线成分、针型要求及单季预计数量。",
      vi: "Chia sẻ kiểu dáng, thành phần sợi, cỡ kim dệt và sản lượng dự kiến theo mùa.",
    },
    rfqSubmitLabel: {
      en: "Book Knitwear Sample & Swatches",
      zh: "预约针织样衣与纱卡报价",
      vi: "Đặt làm mẫu dệt kim & bảng màu",
    },
  },
  default: {
    eyebrows: {
      ProductShowcaseGridBlock: { en: "VERIFIED LINEUP", zh: "核心产品阵容", vi: "DANH MỤC ĐÃ XÁC MINH" },
      ComparisonMatrixBlock: { en: "TECHNICAL COMPARISON", zh: "核心参数对照", vi: "SO SÁNH THÔNG SỐ CHÍNH" },
      FactoryProofGalleryBlock: { en: "PRODUCTION BASE", zh: "源头制造基地", vi: "CƠ SỞ SẢN XUẤT TRỰC TIẾP" },
      ProcessTimelineBlock: { en: "DELIVERY PROTOCOL", zh: "打样与交付流程", vi: "QUY TRÌNH GIAO HÀNG" },
      RfqInquiryFormBlock: { en: "FACTORY QUOTE DESK", zh: "直连工厂报价", vi: "BÁO GIÁ TRỰC TIẾP NHÀ MÁY" },
    },
    headings: {
      ProductShowcaseGridBlock: { en: "Direct-Factory Product Range", zh: "源头工厂核验产品阵容", vi: "Danh mục sản phẩm trực tiếp từ nhà máy" },
      ComparisonMatrixBlock: { en: "Model & Specification Overview", zh: "核心型号与规格对照表", vi: "Tổng quan model & thông số kỹ thuật" },
      FactoryProofGalleryBlock: { en: "Manufacturing Lines & Quality Control", zh: "生产制造车间与品控体系", vi: "Dây chuyền sản xuất & kiểm soát chất lượng" },
      ProcessTimelineBlock: { en: "Specification Review, Sampling & Fulfillment", zh: "规格评审、打样确认与批量交付", vi: "Đánh giá thông số, duyệt mẫu & giao hàng hàng loạt" },
    },
    rfqHeading: {
      en: "Request Direct-Factory Specifications & Quote",
      zh: "直连源头制造团队 · 获取规格方案与报价",
      vi: "Nhận tài liệu thông số & báo giá trực tiếp từ nhà máy",
    },
    rfqSubtitle: {
      en: "Share target model references, technical requirements, and expected delivery schedule.",
      zh: "请说明意向产品型号、关键技术要求及目标交付周期。",
      vi: "Chia sẻ model quan tâm, yêu cầu kỹ thuật chính và tiến độ giao hàng dự kiến.",
    },
    rfqSubmitLabel: {
      en: "Get Spec Sheet & Factory Quote",
      zh: "获取规格方案与工厂报价",
      vi: "Nhận tài liệu thông số & báo giá",
    },
  },
};

function pickTri(tri: TriText, locale: string): string {
  if (locale === "zh") return tri.zh;
  if (locale === "vi") return tri.vi;
  return tri.en;
}

/** 根据细分行业与企业核验品牌事实生成站级专属 `sectionCopy` 与 `rfqCopy`，打破 10/10 站同字 Eyebrow 雷同。 */
export function buildTailoredSectionCopy(
  dossier: EnterpriseDossier,
  subVertical: CopySubVertical
): { sectionCopy: SectionCopyMap; rfqCopy: RfqCopy } {
  const tpl = SUB_VERTICAL_COPY_TEMPLATES[subVertical] ?? SUB_VERTICAL_COPY_TEMPLATES.default;
  const locales = dossier.locales;
  const sectionCopy: SectionCopyMap = {};

  const brandShort = (locale: string) => {
    const raw = dossier.brandName[locale]?.trim() || dossier.brandName[dossier.defaultLocale]?.trim() || dossier.tenantId;
    return raw.length <= 28 ? raw : raw.split(/\s+/).slice(0, 2).join(" ");
  };

  for (const [blockType, eyebrowTri] of Object.entries(tpl.eyebrows)) {
    const eyebrow: Record<string, string> = {};
    const heading: Record<string, string> = {};
    const headingTri = tpl.headings[blockType];
    for (const loc of locales) {
      eyebrow[loc] = pickTri(eyebrowTri, loc);
      if (headingTri) {
        heading[loc] = pickTri(headingTri, loc);
      }
    }
    // 在主要展示块融入品牌名以保证同子行业多站也不雷同
    if (blockType === "ProductShowcaseGridBlock") {
      for (const loc of locales) {
        const b = brandShort(loc);
        if (loc === "en" && !CJK_RE.test(b) && !eyebrow[loc].toLowerCase().includes(b.toLowerCase())) {
          eyebrow[loc] = `${b.toUpperCase()} · ${eyebrow[loc]}`;
        }
      }
    }
    sectionCopy[blockType] = {
      eyebrow,
      ...(Object.keys(heading).length ? { heading } : {}),
    };
  }

  const rfqHeading: Record<string, string> = {};
  const rfqSubtitle: Record<string, string> = {};
  const rfqSubmitLabel: Record<string, string> = {};
  for (const loc of locales) {
    rfqHeading[loc] = pickTri(tpl.rfqHeading, loc);
    rfqSubtitle[loc] = pickTri(tpl.rfqSubtitle, loc);
    rfqSubmitLabel[loc] = pickTri(tpl.rfqSubmitLabel, loc);
  }

  return {
    sectionCopy,
    rfqCopy: {
      heading: rfqHeading,
      subtitle: rfqSubtitle,
      submitLabel: rfqSubmitLabel,
    },
  };
}

/**
 * 确定性文案精修：仅在缺失、模板占位、串语或存在产品间完全重复摘要时，依据真实规格/认证/工艺补齐差异化文案。
 * 支持中 / 英 / 越三语原生模板，严格只写入 `dossier.locales` 中的语种键，绝不写入多余语种。
 */
function runDeterministicCraft(dossier: EnterpriseDossier, subVertical: CopySubVertical): number {
  let updated = 0;
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const locales = dossier.locales;
  const certs = dossier.trustSignals.certifications.slice(0, 3);
  const catNamesFor = (locale: string) =>
    dossier.categories
      .map((c) => c.names[locale]?.trim() || c.names[dossier.defaultLocale]?.trim() || "")
      .filter((name) => name && (locale !== "en" || !CJK_RE.test(name)) && (locale !== "vi" || !CJK_RE.test(name)))
      .slice(0, 3);

  // 0. 写入标准细分行业标记与专属站级 sectionCopy / rfqCopy（不覆盖人工或 LLM 已定制的内容）
  if (!dossier.subVertical && subVertical !== "default") {
    dossier.subVertical =
      subVertical === "optics-vision"
        ? "laser-photonics"
        : subVertical === "knitwear-atelier"
          ? "activewear-odm"
          : subVertical;
    updated += 1;
  }
  const tailored = buildTailoredSectionCopy(dossier, subVertical);
  if (!dossier.sectionCopy || Object.keys(dossier.sectionCopy).length === 0) {
    dossier.sectionCopy = tailored.sectionCopy;
    updated += 1;
  } else {
    for (const [blockType, entry] of Object.entries(tailored.sectionCopy)) {
      if (!dossier.sectionCopy[blockType]) {
        dossier.sectionCopy[blockType] = entry;
        updated += 1;
      }
    }
  }
  const existingRfqHeading = dossier.rfqCopy?.heading ?? {};
  const existingRfqSubtitle = dossier.rfqCopy?.subtitle ?? {};
  const existingRfqSubmit = dossier.rfqCopy?.submitLabel ?? {};
  const nextRfqHeading: Record<string, string> = {};
  const nextRfqSubtitle: Record<string, string> = {};
  const nextRfqSubmit: Record<string, string> = {};
  let rfqChanged = !dossier.rfqCopy;
  for (const loc of locales) {
    const curHeading = existingRfqHeading[loc]?.trim() ?? "";
    if (!curHeading || isHollowCtaOrTradeCliche(curHeading)) {
      nextRfqHeading[loc] = tailored.rfqCopy.heading?.[loc] ?? "";
      if (nextRfqHeading[loc] !== curHeading) rfqChanged = true;
    } else {
      nextRfqHeading[loc] = curHeading;
    }
    const curSubtitle = existingRfqSubtitle[loc]?.trim() ?? "";
    if (!curSubtitle || isHollowCtaOrTradeCliche(curSubtitle)) {
      nextRfqSubtitle[loc] = tailored.rfqCopy.subtitle?.[loc] ?? "";
      if (nextRfqSubtitle[loc] !== curSubtitle) rfqChanged = true;
    } else {
      nextRfqSubtitle[loc] = curSubtitle;
    }
    const curSubmit = existingRfqSubmit[loc]?.trim() ?? "";
    if (!curSubmit || isHollowCtaOrTradeCliche(curSubmit)) {
      nextRfqSubmit[loc] = tailored.rfqCopy.submitLabel?.[loc] ?? "";
      if (nextRfqSubmit[loc] !== curSubmit) rfqChanged = true;
    } else {
      nextRfqSubmit[loc] = curSubmit;
    }
  }
  if (rfqChanged) {
    dossier.rfqCopy = {
      heading: nextRfqHeading,
      subtitle: nextRfqSubtitle,
      submitLabel: nextRfqSubmit,
    };
    updated += 1;
  }

  // 0b. 清理既有价值主张中的廉价外贸套话（Best Quality / Leading Manufacturer 等）
  if (dossier.valueProposition) {
    for (const loc of locales) {
      for (const field of ["headline", "subheadline"] as const) {
        const current = dossier.valueProposition[field][loc]?.trim() ?? "";
        if (current && isHollowCtaOrTradeCliche(current)) {
          const cleaned = stripHollowTradeCliches(current);
          if (cleaned && cleaned !== current) {
            dossier.valueProposition[field][loc] = cleaned;
            updated += 1;
          }
        }
      }
    }
  }

  // 1. 补齐空缺、占位或串语的公司简介（严格基于真实分类、认证与成立年份，支持 zh/vi/en）
  if (dossier.companyProfile) {
    for (const locale of locales) {
      const current = dossier.companyProfile.summary[locale]?.trim() ?? "";
      const needsCraft =
        !current ||
        (locale === "en" && (CJK_RE.test(current) || GENERIC_PROFILE_EN_RE.test(current))) ||
        (locale === "zh" && UNTRANSLATED_EN_SENTENCE_RE.test(current)) ||
        (locale === "vi" && isUntranslatedEnglishInVi(current, dossier.companyProfile.summary.en));
      if (!needsCraft) continue;
      const brand = dossier.brandName[locale] ?? dossier.brandName[dossier.defaultLocale] ?? dossier.legalName;
      const cats = catNamesFor(locale);
      if (locale === "zh") {
        const yearPart = dossier.foundedYear ? `创立于 ${dossier.foundedYear} 年，` : "";
        const certPart = certs.length ? `，通过 ${certs.join("、")} 体系认证` : "";
        dossier.companyProfile.summary.zh = `${brand}${yearPart}专注${cats.join("、") || industryNoun(industry, "zh")}的研发制造与交付${certPart}。`;
      } else if (locale === "vi") {
        const yearPart = dossier.foundedYear ? ` thành lập năm ${dossier.foundedYear},` : "";
        const certPart = certs.length ? ` đạt chuẩn ${certs.join(", ")}` : "";
        dossier.companyProfile.summary.vi = `${brand}${yearPart} chuyên sản xuất và cung ứng ${cats.join(", ") || industryNoun(industry, "vi")}${certPart}.`;
      } else {
        const yearPart = dossier.foundedYear ? ` founded in ${dossier.foundedYear}` : "";
        const certPart = certs.length ? ` under ${certs.join(", ")} compliance` : "";
        dossier.companyProfile.summary[locale] = `${brand}${yearPart} manufactures ${cats.join(", ") || industryNoun(industry, "en")}${certPart}.`;
      }
      updated += 1;
    }
  }

  // 2. 补齐分类描述（支持 zh / vi / en，避免分类页空摘要或越语塞英文）
  for (const cat of dossier.categories) {
    const catProducts = dossier.products.filter((p) => p.categorySlug === cat.slug);
    if (!catProducts.length) continue;
    for (const locale of locales) {
      const current = cat.descriptions?.[locale]?.trim() ?? "";
      const invalid =
        !current ||
        (locale === "en" && CJK_RE.test(current)) ||
        (locale === "zh" && UNTRANSLATED_EN_SENTENCE_RE.test(current)) ||
        (locale === "vi" && isUntranslatedEnglishInVi(current, cat.descriptions?.en));
      if (!invalid) continue;
      const modelLabels = catProducts
        .map((p) => p.names[locale]?.trim() || p.sku || "")
        .filter((v) => v && (locale !== "en" || !CJK_RE.test(v)) && (locale !== "vi" || !CJK_RE.test(v)))
        .slice(0, 3);
      if (!modelLabels.length) continue;
      cat.descriptions ??= {};
      if (locale === "zh") {
        cat.descriptions.zh = `覆盖 ${modelLabels.join("、")} 等 ${catProducts.length} 款核验规格，支持按工况选型与打样。`;
      } else if (locale === "vi") {
        cat.descriptions.vi = `Gồm ${catProducts.length} cấu hình đã xác minh như ${modelLabels.join(", ")} kèm đầy đủ thông số kỹ thuật.`;
      } else {
        cat.descriptions[locale] = `${catProducts.length} verified configurations including ${modelLabels.join(", ")} with full technical specifications.`;
      }
      updated += 1;
    }
  }

  // 3. 检测并消除产品摘要缺失、串语或跨款重复，结合真实 specs / attributes / applications 打造差异化买家摘要
  for (const locale of locales) {
    const summaryCounts = new Map<string, number>();
    for (const p of dossier.products) {
      const norm = (p.summaries[locale] ?? "").trim().toLowerCase();
      if (norm) summaryCounts.set(norm, (summaryCounts.get(norm) ?? 0) + 1);
    }

    for (const p of dossier.products) {
      const current = p.summaries[locale]?.trim() ?? "";
      const norm = current.toLowerCase();
      const duplicated = Boolean(norm && (summaryCounts.get(norm) ?? 0) > 1);
      const invalid =
        !current ||
        isBareCode(current, p.sku) ||
        (locale === "en" && CJK_RE.test(current)) ||
        (locale === "zh" && UNTRANSLATED_EN_SENTENCE_RE.test(current)) ||
        (locale === "vi" && isUntranslatedEnglishInVi(current, p.summaries.en));
      if (!invalid && !duplicated) continue;

      const cat = dossier.categories.find((c) => c.slug === p.categorySlug);
      const catLabel = cat?.names[locale]?.trim() || industryNoun(industry, locale);
      const specSnippets = p.specs
        .slice(0, 3)
        .map((s) => {
          const lbl = s.label[locale]?.trim() || s.label.en || s.key;
          const unit = localizeMetricUnit(s.unit, locale);
          const val = localizeMetricValueWithUnit(s.value, locale);
          return `${lbl} ${val}${unit ? ` ${unit}` : ""}`;
        })
        .filter((s) => (locale !== "en" && locale !== "vi") || !CJK_RE.test(s));
      const attrSnippets = (p.attributes ?? [])
        .slice(0, 2)
        .map((a) => `${a.label[locale]?.trim() || a.key}: ${a.value[locale]?.trim() || ""}`)
        .filter((s) => !s.endsWith(": ") && ((locale !== "en" && locale !== "vi") || !CJK_RE.test(s)));
      const appSnippets = p.applications
        .slice(0, 2)
        .filter((app) => (locale !== "en" && locale !== "vi") || !CJK_RE.test(app));
      const evidenceParts = [...specSnippets, ...attrSnippets, ...appSnippets].slice(0, 3);
      const title = p.names[locale]?.trim() || p.sku || p.slug;

      if (locale === "zh") {
        p.summaries.zh = evidenceParts.length
          ? `${title}，核心指标涵盖${evidenceParts.join("、")}，适用于${catLabel}采购选型。`
          : `${title}，归属${catLabel}核验产品系列。`;
      } else if (locale === "vi") {
        p.summaries.vi = evidenceParts.length
          ? `${title} thuộc dòng ${catLabel} với các thông số xác minh: ${evidenceParts.join("; ")}.`
          : `${title} thuộc danh mục ${catLabel} đã kiểm chứng từ nhà máy.`;
      } else {
        p.summaries[locale] = evidenceParts.length
          ? `${title} engineered for ${catLabel} with ${evidenceParts.join("; ")}.`
          : `${title} in the verified ${catLabel} range.`;
      }
      updated += 1;
    }
  }

  // 4. 清理核心优势中的占位套话与越语串语（保留真实 verifiedSource 与事实）
  for (const [idx, h] of (dossier.highlights ?? []).entries()) {
    for (const locale of locales) {
      const desc = h.description[locale]?.trim() ?? "";
      const title = h.title[locale]?.trim() ?? "";
      if (locale === "en" && (PLACEHOLDER_HIGHLIGHT_TITLE_EN_RE.test(title) || !title || CJK_RE.test(title))) {
        const stepTitle = dossier.processSteps?.[idx]?.title.en?.trim();
        if (stepTitle && !CJK_RE.test(stepTitle)) {
          h.title.en = stepTitle;
          updated += 1;
        }
      }
      if (locale === "en" && (PLACEHOLDER_HIGHLIGHT_EN_RE.test(desc) || !desc || CJK_RE.test(desc))) {
        const stepDesc = dossier.processSteps?.[idx]?.description.en?.trim();
        if (stepDesc && !CJK_RE.test(stepDesc)) {
          h.description.en = stepDesc;
          updated += 1;
        }
      }
      if (locale === "vi") {
        const brandVi = dossier.brandName.vi ?? dossier.brandName.en ?? dossier.tenantId;
        if (!title || isUntranslatedEnglishInVi(title, h.title.en)) {
          const stepTitleVi = dossier.processSteps?.[idx]?.title.vi?.trim();
          const stepTitleEn = dossier.processSteps?.[idx]?.title.en?.trim();
          h.title.vi =
            stepTitleVi && !isUntranslatedEnglishInVi(stepTitleVi, stepTitleEn)
              ? stepTitleVi
              : `Năng lực kỹ thuật xác minh 0${idx + 1} — ${brandVi}`;
          updated += 1;
        }
        if (!desc || isUntranslatedEnglishInVi(desc, h.description.en)) {
          const stepDescVi = dossier.processSteps?.[idx]?.description.vi?.trim();
          const stepDescEn = dossier.processSteps?.[idx]?.description.en?.trim();
          h.description.vi =
            stepDescVi && !isUntranslatedEnglishInVi(stepDescVi, stepDescEn)
              ? stepDescVi
              : `Đáp ứng tiêu chuẩn sản xuất và kiểm soát chất lượng trực tiếp tại ${brandVi} (Nguồn: ${h.verifiedSource}).`;
          updated += 1;
        }
      }
    }
  }

  // 5. 补齐首屏价值主张（仅当缺失或存在串语时，严格基于真实指标与认证，支持 zh/vi/en）
  const vp = dossier.valueProposition;
  const needVp =
    !vp ||
    locales.some((loc) => {
      const h = vp.headline[loc]?.trim() ?? "";
      const sub = vp.subheadline[loc]?.trim() ?? "";
      return (
        !h ||
        sub.length < 18 ||
        (loc === "en" && (CJK_RE.test(h) || CJK_RE.test(sub))) ||
        (loc === "zh" && (UNTRANSLATED_EN_SENTENCE_RE.test(h) || UNTRANSLATED_EN_SENTENCE_RE.test(sub))) ||
        (loc === "vi" && (isUntranslatedEnglishInVi(h, vp?.headline.en) || isUntranslatedEnglishInVi(sub, vp?.subheadline.en)))
      );
    });
  if (needVp) {
    const nextHeadline: Record<string, string> = {};
    const nextSubheadline: Record<string, string> = {};
    for (const locale of locales) {
      const prevH = vp?.headline[locale]?.trim() ?? "";
      const prevSub = vp?.subheadline[locale]?.trim() ?? "";
      const brand = dossier.brandName[locale] ?? dossier.brandName[dossier.defaultLocale] ?? dossier.tenantId;
      const cats = catNamesFor(locale);
      const metrics = dossier.trustSignals.factoryMetrics
        .slice(0, 2)
        .map((m) => {
          const unit = localizeMetricUnit(m.unit, locale);
          const val = localizeMetricValueWithUnit(m.value, locale);
          return `${m.label[locale]?.trim() || m.key} ${val}${unit ? ` ${unit}` : ""}`;
        })
        .filter((s) => (locale !== "en" && locale !== "vi") || !CJK_RE.test(s));

      const prevHValid =
        Boolean(prevH) &&
        (locale !== "en" || !CJK_RE.test(prevH)) &&
        (locale !== "vi" || !isUntranslatedEnglishInVi(prevH, vp?.headline.en));

      if (prevHValid) {
        nextHeadline[locale] = prevH;
      } else if (locale === "zh") {
        nextHeadline.zh = `${brand} · ${cats.join("与") || industryNoun(industry, "zh")}`;
      } else if (locale === "vi") {
        nextHeadline.vi = `${brand} — ${cats.join(" & ") || industryNoun(industry, "vi")}`;
      } else {
        nextHeadline[locale] = `${brand} — ${cats.join(" & ") || industryNoun(industry, "en")}`;
      }

      const prevSubValid =
        prevSub.length >= 18 &&
        (locale !== "en" || !CJK_RE.test(prevSub)) &&
        (locale !== "vi" || !isUntranslatedEnglishInVi(prevSub, vp?.subheadline.en));

      if (prevSubValid) {
        nextSubheadline[locale] = prevSub;
      } else if (locale === "zh") {
        const parts = [
          metrics.length ? metrics.join("、") : "",
          certs.length ? `遵循 ${certs.join(" / ")} 标准` : "",
          dossier.products.length ? `在册 ${dossier.products.length} 款核验产品支持按参数询价与打样` : "支持按图纸与工况定制交付",
        ].filter(Boolean);
        nextSubheadline.zh = parts.join("，") + "。";
      } else if (locale === "vi") {
        const parts = [
          metrics.length ? metrics.join(" · ") : "",
          certs.length ? `Đạt chứng nhận ${certs.join(", ")}` : "",
          dossier.products.length
            ? `${dossier.products.length} model đã xác minh sẵn sàng tra cứu thông số và báo giá`
            : "Gia công theo thông số kỹ thuật với hồ sơ QA truy xuất nguồn gốc",
        ].filter(Boolean);
        nextSubheadline.vi = parts.join(". ") + ".";
      } else {
        const parts = [
          metrics.length ? metrics.join(" · ") : "",
          certs.length ? `Certified to ${certs.join(", ")}` : "",
          dossier.products.length
            ? `${dossier.products.length} verified models ready for specification review and RFQ`
            : "Built to customer specifications with traceable QA documentation",
        ].filter(Boolean);
        nextSubheadline[locale] = parts.join(". ") + ".";
      }
    }
    dossier.valueProposition = { headline: nextHeadline, subheadline: nextSubheadline };
    updated += 1;
  }

  // 6. 纯中文站（未启用英文/越文）直接将共享指标、规格与案例单位字段本地化为中文，严禁改动任何数值事实
  if (locales.length === 1 && locales[0] === "zh") {
    for (const metric of dossier.trustSignals.factoryMetrics) {
      const nextUnit = localizeMetricUnit(metric.unit, "zh");
      if (nextUnit && nextUnit !== metric.unit) {
        metric.unit = nextUnit;
        updated += 1;
      }
      const nextVal = localizeMetricValueWithUnit(metric.value, "zh");
      if (nextVal !== metric.value) {
        metric.value = nextVal;
        updated += 1;
      }
    }
    for (const prod of dossier.products) {
      for (const spec of prod.specs) {
        const nextUnit = localizeMetricUnit(spec.unit, "zh");
        if (nextUnit && nextUnit !== spec.unit) {
          spec.unit = nextUnit;
          updated += 1;
        }
        const nextVal = localizeMetricValueWithUnit(spec.value, "zh");
        if (nextVal !== spec.value) {
          spec.value = nextVal;
          updated += 1;
        }
      }
    }
    for (const cs of dossier.caseStudies ?? []) {
      for (const metric of cs.metrics ?? []) {
        const nextVal = localizeMetricValueWithUnit(metric.value, "zh");
        if (nextVal !== metric.value) {
          metric.value = nextVal;
          updated += 1;
        }
      }
    }
  }

  return updated;
}

/** 构造发送给外部 LLM 的精炼脱敏品牌文案 brief（不含客户联系人隐私，包含细分行业、MediaProfile 与租户长期文案偏好上下文）。 */
function buildCopywriterPrompt(
  dossier: EnterpriseDossier,
  subVertical: CopySubVertical,
  mediaProfile?: MediaProfile,
  preferenceContext?: string
): string {
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const compactFacts = {
    industry,
    subVertical,
    locales: dossier.locales,
    ...(mediaProfile ? { mediaProfile } : {}),
    brand: dossier.brandName,
    foundedYear: dossier.foundedYear,
    certifications: dossier.trustSignals.certifications,
    factoryMetrics: dossier.trustSignals.factoryMetrics.slice(0, 6).map((m) => ({
      label: m.label,
      value: `${m.value}${m.unit ? " " + m.unit : ""}`,
    })),
    processSteps: (dossier.processSteps ?? []).slice(0, 4).map((s) => s.title),
    categories: dossier.categories.map((c) => ({ slug: c.slug, names: c.names })),
    products: dossier.products.slice(0, 20).map((p) => ({
      slug: p.slug,
      sku: p.sku,
      category: p.categorySlug,
      names: p.names,
      specs: p.specs.slice(0, 4).map((s) => `${s.label.en || s.key}=${s.value}${s.unit ?? ""}`),
      applications: p.applications.slice(0, 3),
    })),
  };
  return [
    "你是 SiteForge 品牌文案与双语创译总监（AGT-02 Brand Copywriter & Bilingual Editor）。",
    "任务：仅基于下方已核验的企业事实 JSON，为目标语种撰写克制、专业、具细分行业差异度的 B2B 官网核心文案，严格按 JSON Schema 返回。",
    "硬性护栏：",
    `1. 仅输出目标语种键：[${dossier.locales.join(", ")}]，严禁输出未启用的语种键。`,
    "2. 严格遵守 Proof Guard：严禁编造任何未出现在输入事实中的数字、年份、认证编号、产能或交期承诺。",
    "3. 零 AI 腔夸大词与廉价外贸套话：严禁使用 world-class、industry-leading、market-leading、unmatched、revolutionary、cutting-edge、seamlessly、Best Quality、Leading Manufacturer、Top Quality、it's not just X it's Y、世界第一、行业领先、全球领先、最佳品质、领先制造商等空洞宣传词。",
    "4. 行动导向 CTA 约束：严禁生成 Learn More、Submit、Click Here、Read More、了解更多、提交等空洞按钮文案；rfq_heading 与 rfq_submit_label 必须贴合该细分行业直指买家结果（如 Get Engineering Quote / Upload Drawing for CNC Quote / Request Technical Proposal / Start Custom Brief / 获取工程报价 / 申请样衣打样）。",
    "5. 英文必须地道克制、零中文混入；中文符合该细分行业工程表达；越南语（vi）必须输出完整自然越文、零中英文混杂。",
    "6. 每款产品的 summary 必须围绕自身真实型号、核心参数与工况形成差异化描述，禁止套用同一句模板。",
    ...(preferenceContext ? ["", preferenceContext] : []),
    JSON.stringify(compactFacts),
  ].join("\n");
}

/** 在确定性模式下将租户长期核验术语偏好安全应用至文案层（通过 Proof Guard 与零 AI 腔校验，绝不编造数字或认证）。 */
function applyLongTermCopyPreferences(
  dossier: EnterpriseDossier,
  longTerm: ExtendedLongTermPreferences,
  guard: { numbers: Set<string>; certs: string }
): number {
  let applied = 0;
  const termEntries = Object.entries(longTerm.terminology ?? {}).filter(
    ([from, to]) => from.trim().length > 0 && to.trim().length > 0 && from !== to
  );
  if (termEntries.length > 0) {
    const rewriteMap = (map?: Record<string, string>) => {
      if (!map) return;
      for (const locale of dossier.locales) {
        const current = map[locale];
        if (!current) continue;
        let candidate = current;
        for (const [from, to] of termEntries) {
          if (candidate.includes(from)) {
            candidate = candidate.split(from).join(to);
          }
        }
        if (candidate !== current) {
          const check = passesProofGuard(candidate, locale, guard);
          if (check.ok) {
            map[locale] = check.cleaned;
            applied += 1;
          }
        }
      }
    };
    rewriteMap(dossier.valueProposition?.headline);
    rewriteMap(dossier.valueProposition?.subheadline);
    rewriteMap(dossier.companyProfile?.summary);
    for (const c of dossier.categories) rewriteMap(c.descriptions);
    for (const p of dossier.products) rewriteMap(p.summaries);
    rewriteMap(dossier.rfqCopy?.heading);
    rewriteMap(dossier.rfqCopy?.subtitle);
    rewriteMap(dossier.rfqCopy?.submitLabel);
  }
  return applied;
}

/**
 * 执行 AGT-02 品牌文案与双语创译：独占修改 `dossier` 文案层（含 `sectionCopy`/`rfqCopy`），
 * 自动注入租户长期偏好记忆（`long_term`），返回诚实执行模式与改动统计。
 */
export async function runBrandCopywriter(
  dossier: EnterpriseDossier,
  options: BrandCopywriterOptions = {}
): Promise<BrandCopywriterResult> {
  options.signal?.throwIfAborted();
  const subVertical = detectCopySubVertical(dossier);
  const orphanLocalesRemoved = pruneUnusedLocaleKeys(dossier);
  const fluffStripped = stripAiFluffFromDossier(dossier);

  const longTermPrefs = getLongTermPreferences(dossier.tenantId, options.workspaceRoot);
  const preferenceContext =
    options.preferencesContext ??
    buildAgentPreferencePromptContext(dossier.tenantId, {
      workspaceRoot: options.workspaceRoot,
      agent: "copywriter",
    });

  let llmCalls = 0;
  let engine: string | undefined;
  let runId: string | undefined;
  let proofGuardRejections = 0;
  let llmApplied = 0;

  const agentStatus = getAgentStatus();
  const allowLlm = options.aiMode !== "off" && agentStatus.configured;
  const guard = buildFactGuard(dossier);

  if (allowLlm) {
    await options.beforeModel?.();
    try {
      const res = await runAgentTask(
        buildCopywriterPrompt(dossier, subVertical, options.mediaProfile, preferenceContext),
        options.signal,
        COPYWRITER_JSON_SCHEMA
      );
      llmCalls = 1;
      engine = res.engine;
      runId = res.runId;
      const parsed = LlmCopyOutputSchema.safeParse(JSON.parse(res.text));
      if (parsed.success) {
        const out = parsed.data;
        const applyField = (
          target: Record<string, string>,
          incoming?: Record<string, string | undefined>
        ) => {
          if (!incoming) return;
          for (const locale of dossier.locales) {
            const raw = incoming[locale];
            if (!raw) continue;
            const check = passesProofGuard(raw, locale, guard);
            if (!check.ok) {
              proofGuardRejections += 1;
              continue;
            }
            if (target[locale] !== check.cleaned) {
              target[locale] = check.cleaned;
              llmApplied += 1;
            }
          }
        };

        if (out.headline || out.subheadline) {
          dossier.valueProposition ??= { headline: {}, subheadline: {} };
          applyField(dossier.valueProposition.headline, out.headline);
          applyField(dossier.valueProposition.subheadline, out.subheadline);
        }
        if (out.company_summary && dossier.companyProfile) {
          applyField(dossier.companyProfile.summary, out.company_summary);
        }
        for (const item of out.products) {
          const prod = dossier.products.find((p) => p.slug === item.slug);
          if (prod) applyField(prod.summaries, item.summary);
        }
        for (const item of out.categories) {
          const cat = dossier.categories.find((c) => c.slug === item.slug);
          if (cat) {
            cat.descriptions ??= {};
            applyField(cat.descriptions, item.description);
          }
        }
        if (out.rfq_heading || out.rfq_subtitle || out.rfq_submit_label) {
          dossier.rfqCopy ??= {};
          if (out.rfq_heading) {
            dossier.rfqCopy.heading ??= {};
            applyField(dossier.rfqCopy.heading, out.rfq_heading);
          }
          if (out.rfq_subtitle) {
            dossier.rfqCopy.subtitle ??= {};
            applyField(dossier.rfqCopy.subtitle, out.rfq_subtitle);
          }
          if (out.rfq_submit_label) {
            dossier.rfqCopy.submitLabel ??= {};
            applyField(dossier.rfqCopy.submitLabel, out.rfq_submit_label);
          }
        }
      }
    } catch (error) {
      options.signal?.throwIfAborted();
      if (error instanceof Error && options.signal?.aborted) throw error;
    }
  }

  const craftUpdated = runDeterministicCraft(dossier, subVertical);
  const prefTermApplied = applyLongTermCopyPreferences(dossier, longTermPrefs, guard);
  const finalOrphans = pruneUnusedLocaleKeys(dossier);
  const finalFluff = stripAiFluffFromDossier(dossier);

  const fieldsUpdated = llmApplied + craftUpdated + prefTermApplied;
  const totalFluff = fluffStripped + finalFluff;
  const totalOrphans = orphanLocalesRemoved + finalOrphans;
  const executionModeUsed: "llm" | "deterministic" = llmCalls > 0 ? "llm" : "deterministic";
  const preferencesApplied =
    prefTermApplied + (preferenceContext && llmCalls > 0 ? 1 : 0);

  const summary =
    executionModeUsed === "llm"
      ? `AI 多语创译精修 ${fieldsUpdated} 处文案（细分领域 ${subVertical}，Proof Guard 拦截 ${proofGuardRejections} 项，清 AI 腔 ${totalFluff} 处，清多余语种键 ${totalOrphans} 项）`
      : `确定性多语精修 ${fieldsUpdated} 处（细分领域 ${subVertical}，清 AI 腔 ${totalFluff} 处，清多余语种键 ${totalOrphans} 项，语种 ${dossier.locales.join("/")}）`;

  return {
    executionModeUsed,
    llmCalls,
    ...(engine ? { engine } : {}),
    ...(runId ? { runId } : {}),
    fieldsUpdated,
    fluffStripped: totalFluff,
    orphanLocalesRemoved: totalOrphans,
    proofGuardRejections,
    subVertical,
    ...(preferencesApplied > 0 ? { preferencesApplied } : {}),
    summary,
  };
}
