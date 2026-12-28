import type {
  AuditFinding, CompiledBlockLeaf, CompiledTenantSite, EnterpriseDossier, SeoGeoAuditReport,
} from "@siteforge/contracts";
import { flattenCompiledBlocks, isSourcedMeasurement, measureCatalogCoverage, measureDossierCoverage } from "./coverage";
export { flattenCompiledBlocks, isSourcedMeasurement, measureCatalogCoverage, measureDossierCoverage } from "./coverage";
export {
  AI_FLUFF_PATTERNS,
  DOSSIER_FLUFF_SCAN_FIELDS,
  auditContentQuality,
  findAiFluffMatches,
  normalizeNumericToken,
  stripAiFluffFromDossierFields,
  stripAiFluffText,
  type AiFluffPatternRule,
  type DossierFluffScanField,
} from "./content-guard";
export {
  SEO_EIGHT_LAYER_SPECS,
  analyzeSiteStructure,
  evaluateEightLayerSeoGeo,
  evaluateRobotsComplianceRules,
  resolveSiteLifecycleState,
  type EvaluateEightLayerInput,
  type ResolveSiteLifecycleInput,
} from "./l8-evaluator";
import { findAiFluffMatches } from "./content-guard";

export type ScoringVersion = "v1" | "v2";

type Layer = AuditFinding["layer"];
type Scope = NonNullable<SeoGeoAuditReport["scope"]>;
type Metrics = SeoGeoAuditReport["metrics"];
type JsonObject = Record<string, unknown>;

const SEO: Layer = "gatekeeper-indexing";
const LANG: Layer = "i18n-hreflang";
const STRUCTURE: Layer = "snippability-parsing";
const FACTS: Layer = "eeat-geo-evidence";
const SCHEMA: Layer = "schema-parity";
const MEDIA: Layer = "cwv-performance";

/** 按实测范围汇总结果。仅 checkedLayers 内的分值有效，不将未检查的项目计入平均值。 */
class Audit {
  coverage?: ReturnType<typeof measureCatalogCoverage>;
  readonly findings: AuditFinding[] = [];
  readonly metrics: Metrics = {
    pagesAudited: 0, tablesCount: 0, faqItemsCount: 0,
    quantitativeFactsCount: 0, jsonLdEntitiesValidated: 0, promotionalFluffHits: 0,
  };

  constructor(readonly scope: Scope, readonly tenantId: string, readonly target: string, readonly layers: Layer[]) {}

  /** 保留具体页面与可复查的证据。 */
  add(layer: Layer, severity: AuditFinding["severity"], id: string, message: string, remediation: string,
      evidence: string, urlOrFile = this.target) {
    this.findings.push({ layer, severity, id, message, remediation, evidence: evidence.slice(0, 320), urlOrFile, autoFixable: false });
  }

  /** 清单按受影响路由比例扣分，阻断至少扣 35 分，仍由交付门禁单独拦截。单页实测及历史复评沿用原口径。 */
  private score(layer: Layer) {
    if (!this.layers.includes(layer)) return 0;
    const findings = this.findings.filter(f => f.layer === layer);
    if (!this.coverage) {
      return Math.max(0, 100 - findings.reduce((sum, f) => sum + (f.severity === "blocker" ? 35 : 8), 0));
    }
    if (layer === STRUCTURE && this.coverage.structure !== undefined) return this.coverage.structure;
    if (layer === FACTS && this.coverage.facts !== undefined) return this.coverage.facts;
    const affected = new Set(findings.map(f => f.urlOrFile));
    if (!affected.size) return 100;
    const rate = Math.min(1, affected.size / Math.max(this.metrics.pagesAudited, 1));
    const penalty = findings.some(f => f.severity === "blocker") ? 35 + 65 * rate : 35 * rate;
    return Math.max(0, 100 - Math.ceil(penalty));
  }

  /** 区分阻断项和可后续改善的发现。 */
  report(): SeoGeoAuditReport {
    const score = (layer: Layer) => this.score(layer);
    return {
      scope: this.scope, checkedLayers: this.layers, tenantId: this.tenantId, target: this.target,
      ...(this.scope === "html" ? {} : { scoringVersion: this.coverage ? "v2" as const : "v1" as const }),
      auditedAt: new Date().toISOString(), metrics: this.metrics,
      overallScore: this.scope === "manifest" && !this.metrics.pagesAudited ? 0 :
        Math.round(this.layers.reduce((total, layer) => total + score(layer), 0) / this.layers.length),
      scores: {
        gatekeeperIndexing: score(SEO), i18nHreflang: score(LANG), snippabilityParsing: score(STRUCTURE),
        eeatGeoEvidence: score(FACTS), schemaParity: score(SCHEMA), cwvPerformance: score(MEDIA),
      },
      confirmedBlockers: this.findings.filter(f => f.severity === "blocker"),
      recommendations: this.findings.filter(f => f.severity !== "blocker"),
    };
  }
}

/** 按目标语言集合检查默认语言。 */
function checkDefault(audit: Audit, input: Pick<EnterpriseDossier, "defaultLocale" | "locales">) {
  if (!input.defaultLocale || !input.locales.includes(input.defaultLocale)) {
    audit.add(LANG, "blocker", "I18N_DEFAULT_LOCALE_MISMATCH", "默认语言不在站点语言列表中",
      "在企业档案中修正默认语言并重新编译。", `默认语言 ${input.defaultLocale}，已配置 ${input.locales.join("、")}`);
  }
}

/** 规范化单个对象、对象数组及缺失字段。 */
function records(value: unknown): JsonObject[] {
  return (Array.isArray(value) ? value : [value]).filter((x): x is JsonObject => Boolean(x) && typeof x === "object");
}

/** 核对结构化数据中可直接在正文找到的关键字段。 */
function checkEntities(audit: Audit, entities: JsonObject[], includes: (text: string) => boolean, url: string) {
  for (const entity of entities) {
    const type = entity["@type"];
    if (!type) {
      audit.add(SCHEMA, "warning", "SCHEMA_TYPE_MISSING", "结构化数据缺少类型", "补齐实体的 @type 字段。", "@type 为空", url);
      continue;
    }
    audit.metrics.jsonLdEntitiesValidated++;
    if (type === "Product") {
      const name = String(entity.name ?? "");
      if (!name || !includes(name)) audit.add(SCHEMA, "blocker", "SCHEMA_PRODUCT_NAME_MISMATCH",
        "产品名称与正文不一致", "从同一条产品记录生成标题和 Product.name。", name || "Product.name 为空", url);
      for (const spec of records(entity.additionalProperty)) {
        const value = String(spec.value ?? "");
        if (!value || !includes(value)) audit.add(SCHEMA, "blocker", "SCHEMA_PRODUCT_SPEC_MISMATCH",
          "正文未找到标注的产品参数值", "核对产品规格表与 additionalProperty 的数值及单位。", `${spec.name} · ${value}`, url);
      }
    }
    if (type === "FAQPage") {
      for (const item of records(entity.mainEntity)) {
        const question = String(item.name ?? "");
        const answer = String(records(item.acceptedAnswer)[0]?.text ?? "");
        if (!question || !includes(question) || !answer || !includes(answer)) {
          audit.add(SCHEMA, "blocker", "SCHEMA_FAQ_PARITY_VIOLATION", "标注的问答未在正文中完整出现",
            "让 FAQ 区块与结构化数据引用同一份问答。", `${question} → ${answer}`, url);
        }
      }
    }
    for (const rating of records(entity.aggregateRating)) {
      const value = String(rating.ratingValue ?? "");
      if (!value || !includes(value) || !["rating", "review", "评分", "评价"].some(includes)) {
        audit.add(SCHEMA, "blocker", "SCHEMA_HIDDEN_AGGREGATE_RATING", "正文缺少评分依据",
          "移除未经核验的评分，或展示来源和真实评分。", `aggregateRating.ratingValue = ${value}`, url);
      }
    }
  }
}

/** 提取常见 HTML 属性，不依赖属性顺序。 */
function attribute(tag: string, name: string): string {
  const match = tag.match(new RegExp("\\s" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? "";
}

/** 只检查各用户代理组的全站禁止规则，避免将其他组的禁令算入通配组。 */
function checkRobots(audit: Audit, robots: string) {
  const groups: { agents: string[]; rules: string[] }[] = [];
  for (const line of robots.split(/\r?\n/)) {
    const directive = line.split("#")[0].trim().toLowerCase().match(/^(user-agent|allow|disallow)\s*:\s*(.*)/);
    if (!directive) continue;
    const current = groups.at(-1);
    if (directive[1] === "user-agent") {
      if (!current || current.rules.length) groups.push({ agents: [directive[2]], rules: [] });
      else current.agents.push(directive[2]);
    } else current?.rules.push(directive[1] + ":" + directive[2]);
  }
  for (const bot of ["Googlebot", "Bingbot", "GPTBot", "ClaudeBot", "PerplexityBot"]) {
    const exact = groups.filter(g => g.agents.includes(bot.toLowerCase()));
    const rules = (exact.length ? exact : groups.filter(g => g.agents.includes("*"))).flatMap(g => g.rules);
    if (rules.includes("disallow:/") && !rules.includes("allow:/")) {
      audit.add(SEO, "blocker", "ROBOTS_BLOCKS_" + bot.toUpperCase(), bot + " 的根路径被禁止抓取",
        "核对该爬虫的访问策略和路径例外。", "robots.txt · Disallow: /");
    }
  }
}

/** 同语言的首页、目录页与详情页复用问答只统计一次。 */
function faqKey(locale: string, question: string) {
  return locale + "/" + question.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]+/gu, "");
}

/** 收集单个编译页面与全部嵌套槽位区块中的可见文案，供站点模式 AI 腔与夸大宣传检测使用。 */
function collectCompiledPageCopy(
  page: CompiledTenantSite["pages"][number],
  allBlocks: ReadonlyArray<CompiledBlockLeaf>
): string {
  const chunks = new Set<string>();
  const push = (...values: unknown[]) => {
    for (const value of values) {
      if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed) chunks.add(trimmed);
      }
    }
  };
  const pushArrayStrings = (value: unknown) => {
    if (!Array.isArray(value)) return;
    for (const item of value) push(item);
  };
  const pushArrayFields = (value: unknown, keys: readonly string[]) => {
    if (!Array.isArray(value)) return;
    for (const row of records(value)) {
      for (const key of keys) push(row[key]);
    }
  };

  push(page.title, page.description);
  for (const block of allBlocks) {
    const p = block.props;
    push(
      p.eyebrow, p.badge, p.headline, p.subheadline,
      p.primaryCtaLabel, p.secondaryCtaLabel, p.spotlightTitle,
      p.heading, p.subheading, p.intro, p.caption,
      p.productName, p.summary, p.methodology, p.body,
      p.ctaLabel, p.checklistTitle, p.filterPlaceholder,
    );
    pushArrayStrings(p.highlights);
    pushArrayStrings(p.applications);
    pushArrayStrings(p.certifications);
    pushArrayStrings(p.checklistItems);
    pushArrayFields(p.slides, ["eyebrow", "headline", "subheadline", "ctaLabel", "secondaryCtaLabel"]);
    pushArrayFields(p.items, [
      "title", "description", "badge", "value", "question", "answer",
      "name", "note", "industry", "summary", "outcome", "quote", "author", "role", "company",
    ]);
    pushArrayFields(p.categories, ["name", "description"]);
    pushArrayFields(p.products, ["name", "summary"]);
    pushArrayFields(p.relatedProducts, ["name", "summary"]);
    pushArrayFields(p.steps, ["title", "description"]);
    pushArrayFields(p.specs, ["label", "value"]);
    pushArrayFields(p.attributes, ["label", "value"]);
    pushArrayFields(p.metrics, ["label"]);
    pushArrayFields(p.rows, ["productName"]);
    pushArrayFields(p.articles, ["title", "summary"]);
    pushArrayFields(p.sections, ["heading", "body", "imageCaption", "ctaLabel"]);
    pushArrayFields(p.faqs, ["question", "answer"]);
    if (p.featuredLink && typeof p.featuredLink === "object") {
      push((p.featuredLink as JsonObject).label);
    }
    pushArrayFields(p.collectionLinks, ["label"]);
    if (p.formLabels && typeof p.formLabels === "object") {
      const fl = p.formLabels as JsonObject;
      push(fl.requirementsLabel, fl.requirementsHint, fl.submitLabel);
    }
  }
  return [...chunks].join("\n");
}

/** 将档案、编译清单和外部单页分别检查，避免混用检查结论。 */
export class SeoGeoAuditor {
  /** 资料预审不计入网页或 JSON-LD 实测量。 */
  auditDossierReadiness(dossier: EnterpriseDossier, version: ScoringVersion = "v2"): SeoGeoAuditReport {
    const audit = new Audit("dossier", dossier.tenantId, "dossier:" + dossier.tenantId, [LANG, STRUCTURE, FACTS]);
    if (version === "v2") audit.coverage = measureDossierCoverage(dossier);
    checkDefault(audit, dossier);
    audit.metrics.quantitativeFactsCount = dossier.trustSignals.factoryMetrics.length;
    const faqKeys = new Set<string>();
    for (const product of dossier.products) {
      const path = "/products/" + product.slug;
      audit.metrics.quantitativeFactsCount += product.specs.length;
      for (const faq of product.faqs) for (const locale of dossier.locales) {
        if (faq.question[locale] && faq.answer[locale]) faqKeys.add(faqKey(locale, faq.question[locale]));
      }
      audit.metrics.faqItemsCount = faqKeys.size;
      const available = audit.coverage ? product.specs.filter(s => isSourcedMeasurement(s, product.sku)).length : product.specs.length;
      if (available < 3 && (!audit.coverage || product.sku)) audit.add(FACTS, "opportunity", "GEO_LOW_SPEC_DENSITY_" + product.slug.toUpperCase(),
        "可用于选型的产品参数较少", "从已核验的手册补充关键规格、单位和来源。", available + " 条参数", path);
      const count = audit.coverage ? Math.min(...dossier.locales.map(locale =>
        audit.coverage?.pages.get("/" + locale + path)?.faq ?? 0)) : product.faqs.length;
      if (count < 2) audit.add(STRUCTURE, "opportunity", "GEO_EXPAND_BUYER_FAQ_" + product.slug.toUpperCase(),
        "买家问答较少", "结合真实询盘补充适用场景与选型限制。", count + " 条问答", path);
    }
    if (audit.coverage) audit.metrics.quantitativeFactsCount = audit.coverage.quantitativeFactsCount;
    return audit.report();
  }

  /** 仅检查清单中的路由、区块与结构化数据，不推断线上页面是否可访问。 */
  auditCompiledSite(site: CompiledTenantSite, version: ScoringVersion = "v2"): SeoGeoAuditReport {
    const audit = new Audit("manifest", site.tenantId, site.domain, site.pages.length ? [SEO, LANG, STRUCTURE, FACTS, SCHEMA] : [SEO, LANG]);
    checkDefault(audit, site);
    audit.metrics.pagesAudited = site.pages.length;
    if (!site.pages.length) {
      audit.add(SEO, "blocker", "EMPTY_SITE", "站点没有可检查的页面", "检查语言与路由配置，重新编译站点。", "pages = []");
      return audit.report();
    }
    const domain = site.domain.replace(/\/$/, "");
    if (version === "v2") audit.coverage = measureCatalogCoverage(site);
    const faqKeys = new Set<string>();
    const routes = new Map(site.pages.map(page => [page.route, page]));
    for (const page of site.pages) {
      const path = page.route;
      if (page.canonicalUrl !== domain + path) audit.add(SEO, "blocker", "CANONICAL_MISMATCH",
        "规范网址与当前路由不符", "按发布域名和当前路由重新生成 canonical。", page.canonicalUrl || "canonical 缺失", path);
      const suffix = path.slice(page.locale.length + 1);
      for (const key of [...site.locales, "x-default"]) {
        const locale = key === "x-default" ? site.defaultLocale : key;
        const target = "/" + locale + suffix;
        if (page.alternates[key] !== domain + target || routes.get(target)?.locale !== locale) {
          audit.add(LANG, "blocker", key === "x-default" && !page.alternates[key] ? "PAGE_MISSING_X_DEFAULT_" + path : "ALTERNATE_MISMATCH_" + key,
            "语言链接缺失或指向错误页面", "检查对应译文路由，重新生成各语言链接和默认链接。",
            key + " → " + (page.alternates[key] || "缺失") + "，预期 " + domain + target, path);
        }
      }
      const allBlocks = flattenCompiledBlocks(page.blocks);
      const specBlocks = allBlocks.filter(b => b.blockType === "ProductSpecTableBlock");
      const specs = specBlocks.flatMap(b => records(b.props.specs));
      const attributes = specBlocks.flatMap(b => records(b.props.attributes));
      const allDatasheetRows = [...specs, ...attributes];
      const faq = [
        ...allBlocks.filter(b => b.blockType === "BuyerFaqAccordionBlock").flatMap(b => records(b.props.items)),
        ...allBlocks.filter(b => b.blockType === "ArticleDetailBlock").flatMap(b => records(b.props.faqs)),
      ];
      audit.metrics.tablesCount += specBlocks.length + allBlocks.filter(b => b.blockType === "ComparisonMatrixBlock").length;
      audit.metrics.quantitativeFactsCount += specs.length;
      for (const item of faq) if (item.question && item.answer) faqKeys.add(faqKey(page.locale, String(item.question)));
      audit.metrics.faqItemsCount = faqKeys.size;
      const promotional = findAiFluffMatches(collectCompiledPageCopy(page, allBlocks)).map((item) => item.match);
      if (promotional.length) {
        audit.metrics.promotionalFluffHits += promotional.length;
        audit.add(FACTS, "warning", "PROMOTIONAL_FLUFF_DETECTED", "发现需核实的宣传用语",
          "用有出处的实测数据说明产品差异。", [...new Set(promotional)].slice(0, 4).join("、"), path);
      }
      if (page.pageType === "product-detail") {
        const coverage = audit.coverage?.pages.get(path);
        if (!(coverage?.hasTable ?? allDatasheetRows.length)) audit.add(STRUCTURE, "warning", "PRODUCT_MISSING_SPECS", "产品缺少规格表内容",
          "补充可见的规格表和对应参数。", "规格记录 0 条", path);
        const missing = allDatasheetRows.filter(s => !String(s.verifiedSource ?? "").trim());
        if (coverage?.missingSource ?? missing.length) audit.add(FACTS, "warning", "MISSING_SOURCE", "部分参数缺少可读内容或来源",
          "在企业档案中补充参数、原始文件和页码。",
          missing.map(s => s.label).join("、") || "不完整的行数 " + coverage?.missingSource, path);
        if (coverage?.numbered && !coverage.measured) audit.add(FACTS, "opportunity", "MODEL_MEASUREMENT_MISSING",
          "款号无带来源的数值规格", "核对原厂数据表并补充实际参数，系列概览及工厂产量不代替产品数值。",
          "可溯源数值 0 条", path);
        const available = coverage?.faq ?? faq.length;
        if (available < 2) audit.add(STRUCTURE, "opportunity", "FAQ_COVERAGE", "可补充买家常问的问题",
          "结合实际选型需求补充有实质答案的独立问答，审核后发布。", "问答 " + available + " 条", path);
        if (!page.jsonLdGraph.some(e => e["@type"] === "Product")) audit.add(SCHEMA, "warning", "PRODUCT_SCHEMA_MISSING",
          "未提供产品结构化数据", "从产品规格表生成 Product 实体。", "Product 实体 0 个", path);
      }
      const fields = new Set([
        ...specBlocks.map(b => b.props.productName),
        ...specs.map(s => [s.value, s.unit].filter(Boolean).join(" ")),
        ...attributes.map(a => String(a.value ?? "")),
        ...faq.flatMap(f => [f.question, f.answer]),
        ...allBlocks.map(b => b.props.headline),
      ]);
      checkEntities(audit, page.jsonLdGraph, text => fields.has(text), path);
    }
    if (audit.coverage && audit.coverage.distinctSlots < audit.coverage.faqSlots) {
      audit.add(STRUCTURE, "opportunity", "FAQ_REPETITION", "多款复用相同答案",
        "通用采购说明可保留在公共问答页，详情页按产品差异回答具体问题。",
        "按每页前两条有效问答统计，同语言独立答案 " + audit.coverage.distinctSlots + "/" + audit.coverage.faqSlots);
    }
    if (audit.coverage) audit.metrics.quantitativeFactsCount = audit.coverage.quantitativeFactsCount;
    return audit.report();
  }

  /** 外部 URL 检查仅分析服务端响应中的静态标记，不运行脚本或测速。 */
  auditRawHtmlPage(input: {
    tenantId: string;
    url: string;
    html: string;
    robotsTxt?: string;
    expectedLocales?: string[];
  }): SeoGeoAuditReport {
    const { url, tenantId } = input;
    const html = input.html.replace(/<!--[\s\S]*?-->/g, "");
    const audit = new Audit("html", tenantId, url, [SEO, LANG, STRUCTURE, FACTS, SCHEMA, MEDIA]);
    audit.metrics.pagesAudited = 1;
    if (input.robotsTxt) checkRobots(audit, input.robotsTxt);
    const markup = html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
    const links = markup.match(/<link\b[^>]*>/gi) ?? [];
    const meta = (markup.match(/<meta\b[^>]*>/gi) ?? []).filter(tag => attribute(tag, "name").toLowerCase() === "robots")
      .map(tag => attribute(tag, "content")).join(", ");
    if (/\bnoindex\b/i.test(meta)) audit.add(SEO, "blocker", "META_NOINDEX_DETECTED", "页面声明禁止索引",
      "若页面需要收录，请移除 noindex 指令。", meta);
    if (/\bnosnippet\b/i.test(meta)) audit.add(SEO, "blocker", "META_NOSNIPPET_BLOCKS_AI_OVERVIEWS",
      "页面限制搜索摘要", "若允许搜索摘要，请移除 nosnippet 指令。", meta);
    if (!links.some(tag => attribute(tag, "rel").toLowerCase() === "canonical" && attribute(tag, "href"))) {
      audit.add(SEO, "blocker", "MISSING_CANONICAL_TAG", "缺少规范网址", "在页面头部添加指向规范网址的链接。", "未检测到 canonical");
    }
    if (!attribute(markup.match(/<html\b[^>]*>/i)?.[0] ?? "", "lang")) {
      audit.add(LANG, "warning", "MISSING_HTML_LANG", "缺少页面语言声明", "在 html 根元素设置 lang。", "html[lang] 为空");
    }
    if (/[?&](?:lang|locale)=/i.test(url)) audit.add(LANG, "blocker", "QUERY_PARAM_LOCALE_URL",
      "语言通过查询参数区分", "为每种语言分配独立目录。", url);
    const expectedLocales = (input.expectedLocales ?? [])
      .map((locale) => locale.trim())
      .filter(Boolean);
    const alternates = links.filter(tag => attribute(tag, "rel").toLowerCase() === "alternate" && attribute(tag, "href"));
    if (expectedLocales.length === 0) {
      const declared = [...new Set(alternates.map(tag => attribute(tag, "hreflang").trim()).filter(Boolean))].slice(0, 8);
      audit.add(
        LANG,
        "opportunity",
        "HREFLANG_EXPECTED_LOCALES_UNSPECIFIED",
        "未指定预期语种，无法完整核验多语种 hreflang 互链",
        "传入站点预期语种列表或在整站清单模式下核验全部语种 alternate 与 x-default 回链。",
        declared.length
          ? `未指定预期语种；页面已声明 hreflang：${declared.join("、")}`
          : '未指定预期语种，且页面未检测到 rel="alternate" hreflang 链接'
      );
    } else if (expectedLocales.length > 1) {
      for (const lang of [...expectedLocales, "x-default"]) {
        if (!alternates.some(tag => attribute(tag, "hreflang").toLowerCase() === lang.toLowerCase())) {
          audit.add(LANG, lang === "x-default" ? "warning" : "blocker",
            "MISSING_HREFLANG_" + lang.toUpperCase().replace("-", "_"), "缺少语言链接", "补充对应语言的 alternate 链接。", lang);
        }
      }
    }
    const body = markup.replace(/<head\b[^>]*>[\s\S]*?<\/head>/i, "");
    const text = body.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/&plusmn;/g, "±").replace(/&quot;/g, '"').replace(/&#(?:39|x27);/gi, "'").replace(/\s+/g, " ").trim();
    const headings = (body.match(/<h1[\s>]/gi) ?? []).length;
    if (headings !== 1) audit.add(STRUCTURE, "warning", "H1_STRUCTURE_ISSUE", "主标题数量异常", "保留一个描述页面主题的 H1。", "H1 数量 " + headings);
    audit.metrics.tablesCount = (body.match(/<table[\s>]/gi) ?? []).length;
    audit.metrics.faqItemsCount = (body.match(/<details[\s>]|itemprop=["']acceptedAnswer["']/gi) ?? []).length;
    if (!audit.metrics.tablesCount && /\/products\//i.test(url)) audit.add(STRUCTURE, "warning", "PRODUCT_PAGE_MISSING_HTML_SPEC_TABLE",
      "缺少可读取的产品规格表", "将规格数据输出为语义化 HTML 表格。", "table 元素 0 个");
    const numbers = text.match(/(?:±\s?\d+(?:\.\d+)?|\d+(?:,\d{3})*(?:\.\d+)?\s*(?:mm|cm|m²|sqm|kW|V|Hz|rpm|kg|ton|sec\/pc|pcs\/hr|%|bar|MPa)|ISO\s*\d{4}(?::\d{4})?|CE\s+Machinery)/gi) ?? [];
    audit.metrics.quantitativeFactsCount = numbers.length;
    if (numbers.length < 3 && /\/products\//i.test(url)) audit.add(FACTS, "opportunity", "LOW_GEO_QUANTITATIVE_DENSITY",
      "识别到的量化信息较少", "按实测资料补充型号、尺寸、公差或功率。", numbers.join("、") || "未识别到常用单位或认证编号");
    const promotional = findAiFluffMatches(text).map((item) => item.match);
    audit.metrics.promotionalFluffHits = promotional.length;
    if (promotional.length) audit.add(FACTS, "warning", "PROMOTIONAL_FLUFF_DETECTED", "发现需核实的宣传用语",
      "用有出处的实测数据说明产品差异。", promotional.slice(0, 4).join("、"));

    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
      .filter(script => attribute(script[1], "type").toLowerCase() === "application/ld+json");
    if (!scripts.length) audit.add(SCHEMA, "warning", "MISSING_JSON_LD_SCHEMA", "缺少结构化数据",
      "根据页面类型添加与正文一致的 JSON-LD。", "JSON-LD 脚本 0 个");
    for (const script of scripts) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(script[2]);
      } catch {
        audit.add(SCHEMA, "blocker", "INVALID_JSON_LD_SYNTAX", "结构化数据无法解析", "修正 JSON-LD 语法后重新生成。", script[2].slice(0, 120));
        continue;
      }
      const entities = records(parsed).flatMap(item => records(item["@graph"] ?? item));
      checkEntities(audit, entities, value => text.toLowerCase().includes(value.replace(/\s+/g, " ").trim().toLowerCase()), url);
    }
    const images = body.match(/<img\b[^>]*>/gi) ?? [];
    for (const tag of images) {
      if (attribute(tag, "fetchpriority") === "high" && attribute(tag, "loading") === "lazy") {
        audit.add(MEDIA, "warning", "LCP_IMAGE_CONFLICTING_LAZY", "高优先级图片同时启用了懒加载",
          "移除首屏主图的 lazy 属性。", attribute(tag, "src") || tag);
      }
    }
    const missingAlt = images.filter(tag => !/\salt\s*=/i.test(tag));
    if (missingAlt.length) audit.add(MEDIA, "warning", "IMAGES_MISSING_ALT", "图片缺少替代文本属性",
      "补充本地化 alt，装饰图片使用空值。", missingAlt.length + " 张 · " + attribute(missingAlt[0], "src"));
    return audit.report();
  }
}
