/**
 * @file 内容质量与防编造守卫（P2）
 * @description 在建站与复验阶段对编译后页面执行四类硬性质量检查：
 * 1. 中英文 AI 腔与无依据夸大词黑名单拦截；
 * 2. 同质化产品摘要阈值阻断；
 * 3. CTA 真实可用性检查（路由/邮箱/电话/WhatsApp）；
 * 4. Proof Guard 数值/年份/认证溯源防编造 + 禁止无依据 Offer / AggregateRating Schema。
 */
import type { BuildFinding, CompiledTenantSite, EnterpriseDossier } from "@siteforge/contracts";

/** 单条 AI 腔或夸大宣传违禁模式规则。 */
export interface AiFluffPatternRule {
  pattern: RegExp;
  label: string;
}

/** 合法的工程技术语境后缀：避免把 "EV Ultra-Fast Charging" 或 "ultra-fast laser" 误判为营销夸大词。 */
const ULTRA_FAST_TECH_CONTEXT =
  "(?:(?:ev|dc|ac|hv|hp|picosecond|femtosecond)\\s+)?(?:charg(?:ing|er|ers)|laser(?:s)?|pulsed?|switch(?:ing)?|recovery|diode(?:s)?|response|cur(?:ing|e)|cool(?:ing)?|optic(?:s|al)?|fiber|spectroscopy|imaging|scanning|communication)";

/** 跨全仓共用的中英文 AI 模板腔与夸大宣传违禁模式（单点维护）。 */
export const AI_FLUFF_PATTERNS: ReadonlyArray<AiFluffPatternRule> = [
  {
    pattern: new RegExp(
      `(?:\\b(?:world-class|best in the world|unmatched|unparalleled|revolutionary|cutting-edge|game-?changer|seamlessly|delve into|tapestry|industry[- ]leading|market[- ]leading|leading manufacturer|ultra-fast(?!\\s+${ULTRA_FAST_TECH_CONTEXT})|super high precision|number one|lorem ipsum)\\b|(?<![A-Za-z0-9])#1\\b)`,
      "gi"
    ),
    label: "英文夸大或 AI 腔模板词",
  },
  {
    pattern: /\bit(?:'|’)s not just [^.,;]{2,40},?\s*it(?:'|’)s\b/gi,
    label: "英文典型 AI 对比句式（it's not just X, it's Y）",
  },
  {
    pattern:
      /世界第一|行业顶尖|极致精工|无与伦比|绝对领先|超高精度|重新定义行业|赋能未来|一站式完美解决方案|行业领先|全球领先|顶尖制造/g,
    label: "中文夸大或 AI 腔套话",
  },
];

/** 档案级 AI 腔扫描与清理的单一事实字段清单，确保 Critic 与 Fixer 扫描范围 100% 对齐。 */
export const DOSSIER_FLUFF_SCAN_FIELDS = [
  "valueProposition.headline",
  "valueProposition.subheadline",
  "companyProfile.summary",
  "trustSignals.manufacturingMethodology",
  "highlights[].title",
  "highlights[].description",
  "processSteps[].title",
  "processSteps[].description",
  "categories[].names",
  "categories[].descriptions",
  "products[].names",
  "products[].summaries",
  "products[].applications[]",
  "products[].faqs[].question",
  "products[].faqs[].answer",
  "caseStudies[].title",
  "caseStudies[].industry",
  "caseStudies[].summary",
  "caseStudies[].outcome",
  "resources[].title",
  "resources[].description",
  "testimonials[].quote",
  "testimonials[].role",
  "stories[].eyebrow",
  "stories[].title",
  "stories[].body",
  "stories[].highlights[]",
  "stories[].ctaLabel",
  "sectionCopy.*.eyebrow",
  "sectionCopy.*.heading",
  "sectionCopy.*.subtitle",
  "rfqCopy.heading",
  "rfqCopy.subtitle",
] as const;

export type DossierFluffScanField = (typeof DOSSIER_FLUFF_SCAN_FIELDS)[number];

/** 检索文本中命中的 AI 模板腔或夸大宣传词片段。 */
export function findAiFluffMatches(text: string): Array<{ match: string; label: string }> {
  const hits: Array<{ match: string; label: string }> = [];
  for (const rule of AI_FLUFF_PATTERNS) {
    const matches = text.match(rule.pattern);
    if (!matches?.length) continue;
    for (const sample of matches) {
      hits.push({ match: sample, label: rule.label });
    }
  }
  return hits;
}

/** 清理文案中的无依据 AI 腔夸大词与典型 AI 模板句式，并修复残留连词、冠词、标点与句首大小写。 */
export function stripAiFluffText(text: string): string {
  const originalTrimmed = text.trim();
  const startedWithUpper = /^[A-Z]/.test(originalTrimmed);
  let out = text;

  // 1. 保留承载句法主干的名词（如 "leading manufacturer" -> "manufacturer"，"顶尖制造" -> "制造"），避免删除后塌陷为病句。
  out = out
    .replace(/\bleading\s+(manufacturer)\b/gi, "$1")
    .replace(/顶尖制造/g, "制造")
    .replace(
      /(?:世界第一|行业顶尖|极致精工|无与伦比|绝对领先|超高精度|行业领先|全球领先)的/g,
      ""
    );

  // 2. 清除所有命中的 AI 模板腔与夸大词。
  for (const rule of AI_FLUFF_PATTERNS) {
    out = out.replace(rule.pattern, "");
  }

  // 3. 修复删除形容词后残留的孤立连词、多余逗号与冠词搭配。
  out = out
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/,\s*,+/g, ",")
    .replace(/\b(and|or)\s+(?:and|or)\b/gi, "$1")
    // 清理 "is a and manufacturer" / "is a, and manufacturer" 等冠词/限定词后紧跟连词的断句
    .replace(/\b(a|an|the|our|your|their|this|that)\s*,?\s*(?:and|or)\s+/gi, "$1 ")
    // 清理系动词、介词或常见谓语动词后紧跟孤立逗号+连词的断句
    .replace(
      /\b(is|are|was|were|be|as|of|for|with|by|delivering|providing|offering|building|making|creating|offers|provides|delivers|builds|makes|creates|supplies|manufactures|produces|features)\s*,?\s*(?:and|or)\s+/gi,
      "$1 "
    )
    // 清理冠词或谓语动词后紧跟的孤立逗号
    .replace(
      /\b(a|an|the|our|your|their|this|that|is|are|was|were|delivering|providing|offering|building|making|creating|offers|provides|delivers|builds|makes|creates|supplies|manufactures|produces|features)\s*,\s*/gi,
      "$1 "
    )
    .replace(/,\s*(?:and|or)\s*([.!?;:])/gi, "$1")
    .replace(/\s+(?:and|or)\s*([.!?;:])/gi, "$1")
    // 清理句号后残留的句首孤立连词
    .replace(/([.!?]\s+)(?:and|or)\s+/gi, "$1")
    // 清理中英文标点多余空白与空顿号/逗号
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/,\s*([.!?])/g, "$1")
    .replace(/、\s*、+/g, "、")
    .replace(/，\s*，+/g, "，")
    .replace(/([，、；：])\s*([。！？；])/g, "$2")
    .replace(/([。！？]\s*)[，、；：]+/g, "$1")
    // 去除首尾残余标点与孤立句首连词（如 "and 5-axis CNC..."）
    .replace(/^[\s,;:、，；：—–-]+/, "")
    .replace(/^(?:and|or)\s+/i, "")
    .replace(/^[\s,;:、，；：—–-]+/, "")
    .replace(/[\s,;:、，；：—–-]+$/, "")
    // 修正基础冠词 a/an（排除 uni-/use-/util-/eu-/one 与全大写缩写词）
    .replace(/\ba\s+(?!(?:uni|use|util|eu|one\b))([aeiou][a-z]+)/g, "an $1")
    .replace(/\bA\s+(?!(?:uni|use|util|eu|one\b))([aeiou][a-z]+)/g, "An $1")
    .replace(/\ban\s+([bcdfgjklmnpqrstvwxyz][a-z]+)/g, "a $1")
    .replace(/\bAn\s+([bcdfgjklmnpqrstvwxyz][a-z]+)/g, "A $1")
    .replace(/\s{2,}/g, " ")
    .trim();

  // 4. 恢复句首大小写（原句首大写或句号后小写时自动首字母大写）。
  if (startedWithUpper && /^[a-z]/.test(out)) {
    out = out[0].toUpperCase() + out.slice(1);
  }
  out = out.replace(/([.!?]\s+)([a-z])/g, (_, prefix: string, ch: string) => prefix + ch.toUpperCase());

  return out;
}

/** 按 DOSSIER_FLUFF_SCAN_FIELDS 统一清理企业档案全部可见文本字段（含 products[].applications[]），返回清理字段数。 */
export function stripAiFluffFromDossierFields(dossier: EnterpriseDossier): number {
  let stripped = 0;

  const cleanMap = (map?: Record<string, string>) => {
    if (!map) return;
    for (const key of Object.keys(map)) {
      const raw = map[key];
      if (!raw || !findAiFluffMatches(raw).length) continue;
      const next = stripAiFluffText(raw);
      if (next && next !== raw) {
        map[key] = next;
        stripped += 1;
      }
    }
  };

  cleanMap(dossier.valueProposition?.headline);
  cleanMap(dossier.valueProposition?.subheadline);
  cleanMap(dossier.companyProfile?.summary);
  cleanMap(dossier.trustSignals.manufacturingMethodology);

  for (const h of dossier.highlights ?? []) {
    cleanMap(h.title);
    cleanMap(h.description);
  }
  for (const s of dossier.processSteps ?? []) {
    cleanMap(s.title);
    cleanMap(s.description);
  }
  for (const c of dossier.categories) {
    cleanMap(c.names);
    cleanMap(c.descriptions);
  }
  for (const p of dossier.products) {
    cleanMap(p.names);
    cleanMap(p.summaries);
    if (Array.isArray(p.applications) && p.applications.length > 0) {
      const nextApps: string[] = [];
      let appChanged = false;
      for (const app of p.applications) {
        if (!app || !findAiFluffMatches(app).length) {
          nextApps.push(app);
          continue;
        }
        const cleaned = stripAiFluffText(app);
        if (cleaned !== app) {
          appChanged = true;
          stripped += 1;
        }
        if (cleaned) nextApps.push(cleaned);
      }
      if (appChanged) p.applications = nextApps;
    }
    for (const f of p.faqs) {
      cleanMap(f.question);
      cleanMap(f.answer);
    }
  }
  for (const cs of dossier.caseStudies ?? []) {
    cleanMap(cs.title);
    cleanMap(cs.industry);
    cleanMap(cs.summary);
    cleanMap(cs.outcome);
  }
  for (const r of dossier.resources ?? []) {
    cleanMap(r.title);
    cleanMap(r.description);
  }
  for (const t of dossier.testimonials ?? []) {
    cleanMap(t.quote);
    cleanMap(t.role);
  }
  for (const st of dossier.stories ?? []) {
    cleanMap(st.eyebrow);
    cleanMap(st.title);
    cleanMap(st.body);
    for (const hl of st.highlights ?? []) cleanMap(hl);
    cleanMap(st.ctaLabel);
  }
  for (const entry of Object.values(dossier.sectionCopy ?? {})) {
    cleanMap(entry.eyebrow);
    cleanMap(entry.heading);
    cleanMap(entry.subtitle);
  }
  cleanMap(dossier.rfqCopy?.heading);
  cleanMap(dossier.rfqCopy?.subtitle);

  return stripped;
}

/** 将数值文本归一化为规范数值字符串（去除千分位逗号与无意义尾随零，如 "0.40" === "0.4"、"5,000" === "5000"）。 */
export function normalizeNumericToken(raw: string): string {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned || cleaned.length > 15) return cleaned;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? String(parsed) : cleaned;
}

/** 常见国际与行业认证编号模式，用于校验正文是否出现未登记认证。 */
const CERT_CLAIM_RE = /\b(?:ISO\s*\d{4,5}(?::\d{4})?|API\s*\d+[A-Z]?|ASME\s*[A-Z]\d+(?:\.\d+)?|IATF\s*\d{4,5}|OEKO-TEX|BSCI|WRAP|SIL\s*[1-4]|ATEX|PED\s*\d{4}\/\d+\/EU|FDA\s+Laser\s+Class\s*\d)\b/gi;

/** 正文中的显式量化声明（百分比、年限、带明确物理单位的数字）。 */
const QUANT_CLAIM_RE = /\b(?:\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|years?\s+(?:of\s+)?experience|mm|cm|m²|sqm|kW|MW|MPa|bar|rpm|ton|tons|kg|gsm|pcs\/(?:hr|year|month))|PN\s*\d+|DN\s*\d+|Class\s*\d{2,4}|\d+\s*年(?:制造|行业|生产|研发)?经验)\b/gi;

function normalizeToken(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/** 从已核验的企业档案中收集允许出现在页面上的数字、单位短语与认证白名单。 */
function buildVerifiedFactCorpus(dossier: EnterpriseDossier): {
  corpus: string;
  numbers: Set<string>;
  certs: string[];
} {
  const chunks: string[] = [];
  const numbers = new Set<string>();

  const registerText = (text?: string) => {
    if (!text) return;
    chunks.push(text);
    const nums = text.match(/\d+(?:,\d{3})*(?:\.\d+)?/g);
    if (nums) {
      for (const n of nums) {
        const cleaned = n.replace(/,/g, "");
        numbers.add(cleaned);
        numbers.add(normalizeNumericToken(cleaned));
      }
    }
  };

  if (dossier.foundedYear) {
    const currentYear = new Date().getFullYear();
    const span = Math.max(0, currentYear - dossier.foundedYear);
    numbers.add(String(dossier.foundedYear));
    // 兼容跨年计算 1 年误差
    for (const y of [span - 1, span, span + 1]) {
      if (y > 0) numbers.add(String(y));
    }
  }
  numbers.add(String(dossier.products.length));
  numbers.add(String(dossier.categories.length));

  for (const cert of dossier.trustSignals.certifications) registerText(cert);
  for (const metric of dossier.trustSignals.factoryMetrics) {
    if (metric.verifiedSource?.trim()) {
      registerText(`${metric.value} ${metric.unit ?? ""}`);
      for (const l of Object.values(metric.label)) registerText(l);
    }
  }
  if (dossier.trustSignals.manufacturingMethodology) {
    for (const m of Object.values(dossier.trustSignals.manufacturingMethodology)) registerText(m);
  }
  if (dossier.companyProfile?.verifiedSource?.trim()) {
    for (const s of Object.values(dossier.companyProfile.summary)) registerText(s);
  }
  for (const h of dossier.highlights ?? []) {
    if (h.verifiedSource?.trim()) {
      for (const v of [...Object.values(h.title), ...Object.values(h.description)]) registerText(v);
    }
  }
  for (const step of dossier.processSteps ?? []) {
    if (step.verifiedSource?.trim()) {
      for (const v of [...Object.values(step.title), ...Object.values(step.description)]) registerText(v);
    }
  }
  for (const cs of dossier.caseStudies ?? []) {
    if (cs.verifiedSource?.trim()) {
      for (const v of [
        ...Object.values(cs.title),
        ...Object.values(cs.industry),
        ...Object.values(cs.summary),
        ...Object.values(cs.outcome),
      ]) {
        registerText(v);
      }
      for (const m of cs.metrics ?? []) {
        registerText(m.value);
        for (const l of Object.values(m.label)) registerText(l);
      }
    }
  }
  for (const r of dossier.resources ?? []) {
    if (r.verifiedSource?.trim()) {
      for (const v of [...Object.values(r.title), ...Object.values(r.description ?? {})]) registerText(v);
      registerText(r.sizeLabel);
    }
  }
  for (const t of dossier.testimonials ?? []) {
    if (t.verifiedSource?.trim()) {
      for (const v of [...Object.values(t.quote), ...Object.values(t.role)]) registerText(v);
      registerText(t.company);
      registerText(t.author);
    }
  }
  for (const st of dossier.stories ?? []) {
    if (st.verifiedSource?.trim()) {
      for (const v of [
        ...Object.values(st.title),
        ...Object.values(st.body),
        ...Object.values(st.eyebrow ?? {}),
      ]) {
        registerText(v);
      }
      for (const h of st.highlights ?? []) {
        for (const v of Object.values(h)) {
          if (typeof v === "string") registerText(v);
        }
      }
    }
  }
  for (const p of dossier.products) {
    registerText(p.sku);
    for (const v of Object.values(p.names)) registerText(v);
    for (const s of p.specs) {
      if (s.verifiedSource?.trim()) {
        registerText(`${s.value} ${s.unit ?? ""}`);
        for (const l of Object.values(s.label)) registerText(l);
      }
    }
    for (const a of p.attributes ?? []) {
      if (a.verifiedSource?.trim()) {
        for (const v of [...Object.values(a.label), ...Object.values(a.value)]) registerText(v);
      }
    }
    for (const f of p.faqs) {
      if (f.verifiedSource?.trim()) {
        for (const v of [...Object.values(f.question), ...Object.values(f.answer)]) registerText(v);
      }
    }
    for (const app of p.applications) registerText(app);
  }

  return {
    corpus: normalizeToken(chunks.join(" \n ")),
    numbers,
    certs: dossier.trustSignals.certifications.map(normalizeToken),
  };
}

/** 收集全部区块的公开可见文案片段，杜绝幻灯片、商品卡、分类、工艺与询盘文案成为检查盲区。 */
function collectPublicCopy(site: CompiledTenantSite): Array<{ page: string; text: string; kind: string }> {
  const entries: Array<{ page: string; text: string; kind: string }> = [];
  const pushText = (page: string, kind: string, parts: Array<unknown>) => {
    const joined = parts
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .join(" · ");
    if (joined) entries.push({ page, text: joined, kind });
  };

  const inspectBlock = (pageRoute: string, block: CompiledTenantSite["pages"][number]["blocks"][number]) => {
    const p = block.props as Record<string, unknown>;
    switch (block.blockType) {
      case "HeroMetricsBlock": {
        pushText(pageRoute, "hero", [
          p.eyebrow,
          p.badge,
          p.headline,
          p.subheadline,
          p.spotlightTitle,
          ...(Array.isArray(p.highlights) ? p.highlights : []),
        ]);
        if (Array.isArray(p.slides)) {
          for (const slide of p.slides as Array<Record<string, unknown>>) {
            pushText(pageRoute, "hero", [
              slide.eyebrow,
              slide.headline,
              slide.subheadline,
              slide.ctaLabel,
              slide.secondaryCtaLabel,
            ]);
          }
        }
        break;
      }
      case "FeatureHighlightsBlock": {
        pushText(pageRoute, "highlight", [p.eyebrow, p.heading, p.intro]);
        if (Array.isArray(p.items)) {
          for (const item of p.items as Array<{ title?: string; description?: string }>) {
            pushText(pageRoute, "highlight", [item.title, item.description]);
          }
        }
        break;
      }
      case "CategoryMatrixBlock": {
        pushText(pageRoute, "category", [p.eyebrow, p.heading, p.subheading]);
        if (Array.isArray(p.categories)) {
          for (const cat of p.categories as Array<{ name?: string; description?: string }>) {
            pushText(pageRoute, "category", [cat.name, cat.description]);
          }
        }
        break;
      }
      case "ProductShowcaseGridBlock": {
        pushText(pageRoute, "showcase", [p.eyebrow, p.heading, p.subheading, p.filterPlaceholder]);
        if (Array.isArray(p.products)) {
          for (const prod of p.products as Array<{ name?: string; summary?: string }>) {
            pushText(pageRoute, "showcase", [prod.name, prod.summary]);
          }
        }
        break;
      }
      case "ProductSpecTableBlock": {
        pushText(pageRoute, "spec", [
          p.eyebrow,
          p.heading,
          p.summary,
          ...(Array.isArray(p.applications) ? p.applications : []),
        ]);
        break;
      }
      case "FactoryProofGalleryBlock": {
        pushText(pageRoute, "factory", [
          p.eyebrow,
          p.heading,
          p.methodology,
          ...(Array.isArray(p.certifications) ? p.certifications : []),
        ]);
        break;
      }
      case "ProcessTimelineBlock": {
        pushText(pageRoute, "process", [p.eyebrow, p.heading, p.subheading]);
        if (Array.isArray(p.steps)) {
          for (const step of p.steps as Array<{ title?: string; description?: string }>) {
            pushText(pageRoute, "process", [step.title, step.description]);
          }
        }
        break;
      }
      case "BrandLogoWallBlock": {
        pushText(pageRoute, "brands", [p.eyebrow, p.heading, p.subheading]);
        break;
      }
      case "ComparisonMatrixBlock": {
        pushText(pageRoute, "comparison", [p.eyebrow, p.heading, p.caption]);
        break;
      }
      case "BuyerFaqAccordionBlock": {
        pushText(pageRoute, "faq", [p.eyebrow, p.heading]);
        if (Array.isArray(p.items)) {
          for (const item of p.items as Array<{ question?: string; answer?: string }>) {
            pushText(pageRoute, "faq", [item.question, item.answer]);
          }
        }
        break;
      }
      case "RfqInquiryFormBlock": {
        pushText(pageRoute, "rfq", [
          p.eyebrow,
          p.heading,
          p.subheading,
          p.checklistTitle,
          ...(Array.isArray(p.checklistItems) ? p.checklistItems : []),
        ]);
        break;
      }
      case "TopicIndexBlock": {
        pushText(pageRoute, "topic", [p.eyebrow, p.heading, p.intro]);
        if (Array.isArray(p.items)) {
          for (const item of p.items as Array<{ name?: string; note?: string }>) {
            pushText(pageRoute, "topic", [item.name, item.note]);
          }
        }
        break;
      }
      case "CaseStudiesBlock": {
        pushText(pageRoute, "case", [p.eyebrow, p.heading, p.subheading]);
        if (Array.isArray(p.items)) {
          for (const item of p.items as Array<{ title?: string; industry?: string; summary?: string; outcome?: string }>) {
            pushText(pageRoute, "case", [item.title, item.industry, item.summary, item.outcome]);
          }
        }
        break;
      }
      case "ResourceDownloadsBlock": {
        pushText(pageRoute, "resource", [p.eyebrow, p.heading, p.subheading]);
        if (Array.isArray(p.items)) {
          for (const item of p.items as Array<{ title?: string; description?: string }>) {
            pushText(pageRoute, "resource", [item.title, item.description]);
          }
        }
        break;
      }
      case "TestimonialsBlock": {
        pushText(pageRoute, "testimonial", [p.eyebrow, p.heading, p.subheading]);
        if (Array.isArray(p.items)) {
          for (const item of p.items as Array<{ quote?: string; author?: string; role?: string; company?: string }>) {
            pushText(pageRoute, "testimonial", [item.quote, item.author, item.role, item.company]);
          }
        }
        break;
      }
      case "MediaStoryBlock": {
        pushText(pageRoute, "story", [
          p.eyebrow,
          p.heading,
          p.body,
          ...(Array.isArray(p.highlights) ? p.highlights : []),
        ]);
        break;
      }
      case "SplitLayoutBlock": {
        pushText(pageRoute, "layout", [p.eyebrow, p.heading, p.subheading]);
        break;
      }
      case "BentoGridBlock": {
        pushText(pageRoute, "bento", [p.eyebrow, p.heading, p.subheading]);
        if (Array.isArray(p.items)) {
          for (const item of p.items as Array<{ badge?: string; title?: string; value?: string; description?: string }>) {
            pushText(pageRoute, "bento", [item.badge, item.title, item.value, item.description]);
          }
        }
        break;
      }
      default:
        break;
    }
    if (block.slots) {
      for (const children of Object.values(block.slots)) {
        for (const child of children) {
          inspectBlock(pageRoute, child);
        }
      }
    }
  };

  for (const page of site.pages) {
    for (const block of page.blocks) {
      inspectBlock(page.route, block);
    }
  }
  return entries;
}

/**
 * 执行 P2 内容质量与防编造守卫，直接返回带明确 code、owner 与修复建议的结构化 BuildFinding。
 */
export function auditContentQuality(
  dossier: EnterpriseDossier,
  site: CompiledTenantSite
): BuildFinding[] {
  const findings: BuildFinding[] = [];
  const routes = new Set(site.pages.map((p) => p.route));

  // 1. 中英文 AI 腔与夸大词检测
  const seenFluff = new Set<string>();
  for (const entry of collectPublicCopy(site)) {
    for (const rule of AI_FLUFF_PATTERNS) {
      const matches = entry.text.match(rule.pattern);
      if (!matches?.length) continue;
      const sample = matches[0];
      const dedupeKey = `${entry.page}::${sample.toLowerCase()}`;
      if (seenFluff.has(dedupeKey)) continue;
      seenFluff.add(dedupeKey);
      findings.push({
        code: "content-ai-fluff",
        owner: "brand-copywriter-agent",
        severity: "blocker",
        status: "blocked",
        page: entry.page,
        message: `${entry.page} 检出${rule.label}「${sample}」`,
        evidence: `${entry.kind}: ${sample}`,
        next_action: "删除无依据宣传词或 AI 模板句式，替换为带原件出处的具体工艺或量化参数",
        requires_human: false,
        auto_fix: true,
      });
    }
  }

  // 2. 同质化产品摘要阈值阻断（基于编译后实际公开展示的产品摘要检查，避免纯规格目录被误杀）
  if (dossier.products.length >= 4) {
    const pagesByRoute = new Map(site.pages.map((p) => [p.route, p]));
    for (const locale of dossier.locales) {
      const unique = new Set<string>();
      let namedCount = 0;
      for (const product of dossier.products) {
        const name = product.names[locale]?.trim();
        if (!name) continue;
        namedCount += 1;
        const compiledPage = pagesByRoute.get(`/${locale}/products/${product.slug}`);
        const compiledHero = compiledPage?.blocks.find((b) => b.blockType === "HeroMetricsBlock");
        const visibleSummary =
          (typeof compiledHero?.props.subheadline === "string" && compiledHero.props.subheadline.trim()) ||
          product.summaries[locale] ||
          "";
        let summary = visibleSummary.toLowerCase().replaceAll(name.toLowerCase(), "");
        if (product.sku) summary = summary.replaceAll(product.sku.toLowerCase(), "");
        const stripped = summary.normalize("NFKC").replace(/[\s\p{P}]+/gu, "");
        if (stripped) unique.add(stripped);
      }
      if (namedCount >= 4 && unique.size / namedCount < 0.5) {
        findings.push({
          code: "content-homogeneity",
          owner: "ui-forge-agent",
          severity: "blocker",
          status: "blocked",
          page: `/${locale}`,
          message: `${locale} 产品摘要高度同质化（去品名与款号后独立摘要仅 ${unique.size}/${namedCount}）`,
          evidence: `unique_summaries=${unique.size}/${namedCount}`,
          next_action: "按每款产品的真实尺寸、材质或应用场景改写差异化摘要，避免千篇一律模板套话",
          requires_human: true,
          auto_fix: false,
        });
      }
    }
  }

  // 3. CTA 真实可用性检查（含首屏主副按钮及所有轮播幻灯片 CTA）
  const checkHeroHref = (pageRoute: string, key: string, href: unknown) => {
    if (typeof href !== "string" || !href.trim()) return;
    const clean = href.split(/[?#]/)[0];
    const validExternal = /^(?:mailto:[^@\s]+@[^@\s]+|tel:\+?[\d\s()-]{5,}|https:\/\/(?:wa\.me|api\.whatsapp\.com)\/)/i.test(href);
    const validInternal = clean.startsWith("/") && routes.has(clean);
    const validAnchor = href.startsWith("#");
    if (!validInternal && !validExternal && !validAnchor) {
      findings.push({
        code: "content-invalid-cta",
        owner: "ui-forge-agent",
        severity: "blocker",
        status: "blocked",
        page: pageRoute,
        message: `${pageRoute} 首屏 CTA（${key}）指向无效目标：${href}`,
        evidence: `${key}=${href}`,
        next_action: "将 CTA 修正为真实存在的站内询盘/目录路由或已核验联系方式",
        requires_human: false,
        auto_fix: false,
      });
    }
  };
  for (const page of site.pages) {
    for (const block of page.blocks) {
      const p = block.props as Record<string, unknown>;
      if (block.blockType === "HeroMetricsBlock") {
        checkHeroHref(page.route, "primaryCtaHref", p.primaryCtaHref);
        checkHeroHref(page.route, "secondaryCtaHref", p.secondaryCtaHref);
        if (Array.isArray(p.slides)) {
          for (const [idx, slide] of (p.slides as Array<Record<string, unknown>>).entries()) {
            checkHeroHref(page.route, `slides[${idx}].ctaHref`, slide.ctaHref);
            checkHeroHref(page.route, `slides[${idx}].secondaryCtaHref`, slide.secondaryCtaHref);
          }
        }
      }
      if (block.blockType === "RfqInquiryFormBlock") {
        const endpoint = typeof p.submitEndpoint === "string" ? p.submitEndpoint.trim() : "";
        if (!endpoint || (!endpoint.startsWith("/api/") && !/^https?:\/\//i.test(endpoint))) {
          findings.push({
            code: "content-invalid-cta",
            owner: "ui-forge-agent",
            severity: "blocker",
            status: "blocked",
            page: page.route,
            message: `${page.route} 询盘表单缺少合法提交端点`,
            evidence: `submitEndpoint=${endpoint || "empty"}`,
            next_action: "配置有效的 /api/inquiries 或 HTTPS 询盘接收端点",
            requires_human: false,
            auto_fix: false,
          });
        }
      }
    }
  }

  // 4. Schema 防编造检查（禁止无依据 Offer / AggregateRating）
  for (const page of site.pages) {
    for (const entity of page.jsonLdGraph) {
      if (entity.offers) {
        findings.push({
          code: "content-fabricated-offer",
          owner: "ui-forge-agent",
          severity: "blocker",
          status: "blocked",
          page: page.route,
          message: `${page.route} 输出了未经核验价格依据的 Offer 结构化数据`,
          evidence: "jsonLd.offers present without verified pricing",
          next_action: "B2B 报价制产品未提供公开标价时移除 Offer 字段",
          requires_human: false,
          auto_fix: false,
        });
      }
      if (entity.aggregateRating) {
        findings.push({
          code: "content-fabricated-rating",
          owner: "ui-forge-agent",
          severity: "blocker",
          status: "blocked",
          page: page.route,
          message: `${page.route} 输出了无真实评价依据的 AggregateRating 结构化数据`,
          evidence: "jsonLd.aggregateRating present without verified reviews",
          next_action: "移除无来源评价星级，防止搜索引擎结构化数据违规惩罚",
          requires_human: false,
          auto_fix: false,
        });
      }
    }
  }

  // 5. Proof Guard：首屏与核心叙述中的认证与量化数字必须可追溯至档案已核验事实
  const verified = buildVerifiedFactCorpus(dossier);
  const seenClaims = new Set<string>();
  for (const entry of collectPublicCopy(site)) {
    // 5a. 检查认证声明是否都在认证白名单或已核验原文中
    for (const match of entry.text.matchAll(CERT_CLAIM_RE)) {
      const claim = match[0].trim();
      const norm = normalizeToken(claim);
      const grounded =
        verified.certs.some((c) => c.includes(norm) || norm.includes(c)) ||
        verified.corpus.includes(norm);
      if (!grounded && !seenClaims.has(`cert::${norm}`)) {
        seenClaims.add(`cert::${norm}`);
        findings.push({
          code: "content-unverified-claim",
          owner: "fact-dossier-agent",
          severity: "blocker",
          status: "blocked",
          page: entry.page,
          message: `${entry.page} 出现档案未核验的认证声明「${claim}」`,
          evidence: `${entry.kind}: ${claim}`,
          next_action: "若企业确实持有该认证，请先补入企业档案 trustSignals.certifications 并附原件；否则删除该声明",
          requires_human: true,
          auto_fix: false,
        });
      }
    }

    // 5b. 检查显式量化声明（年限/百分比/带物理单位数字）是否能回溯到档案已核验数字（按数值归一化比对）
    if (entry.kind === "hero") {
      for (const match of entry.text.matchAll(QUANT_CLAIM_RE)) {
        const phrase = match[0].trim();
        const rawNum = phrase.match(/\d+(?:,\d{3})*(?:\.\d+)?/)?.[0];
        if (!rawNum) continue;
        const cleanedNum = rawNum.replace(/,/g, "");
        const normalizedNum = normalizeNumericToken(cleanedNum);
        const grounded =
          verified.numbers.has(cleanedNum) ||
          verified.numbers.has(normalizedNum) ||
          verified.corpus.includes(normalizeToken(phrase));
        if (!grounded && !seenClaims.has(`quant::${entry.page}::${normalizedNum}`)) {
          seenClaims.add(`quant::${entry.page}::${normalizedNum}`);
          findings.push({
            code: "content-unverified-claim",
            owner: "fact-dossier-agent",
            severity: "blocker",
            status: "blocked",
            page: entry.page,
            message: `${entry.page} 出现无法追溯到已核验事实的量化声明「${phrase}」`,
            evidence: `${entry.kind}: ${phrase}`,
            next_action: "对照企业原件核实该数字并写入带 verifiedSource 的参数或工厂指标，严禁编造数字",
            requires_human: true,
            auto_fix: false,
          });
        }
      }
    }
  }

  return findings;
}
