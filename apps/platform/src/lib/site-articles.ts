/**
 * @file 独立站自主文章选题、AI 自主排版生成、草稿管理与热发布服务
 * @description 严格基于站点 EnterpriseDossier 核验事实、买家询盘热点、SEO/GEO 审计缺口与已核验 /media/* 实拍图，
 * 提供多语种 B2B/GEO 深度文章策划、结构化自主排版、离线确定性兜底与一键上线/下线重编闭环。
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { getAgentStatus, runAgentTask } from "@siteforge/adapters/src/agent";
import {
  ArticleLayoutEnum,
  ArticleOriginEnum,
  ArticleSectionKindEnum,
  ArticleTopicSuggestionSchema,
  CompiledTenantSiteSchema,
  EnterpriseDossierSchema,
  SiteArticleSchema,
  type ArticleCreateRequest,
  type ArticleFaqItem,
  type ArticleGenerateRequest,
  type ArticleLayout,
  type ArticleMutationResponse,
  type ArticleOrigin,
  type ArticleSection,
  type ArticleTopicSuggestion,
  type ArticleUpdateRequest,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type ProductEntity,
  type SeoGeoAuditReport,
  type SessionProfile,
  type SiteArticle,
  type SiteArticlesWorkspaceResponse,
  type SiteMediaAssetItem,
} from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { writeJson } from "./build-files";
import { republishLiveContentRelease } from "./content-release";
import { assertSiteSlug, withSiteJobLock } from "./site-job-lock";
import {
  listVerifiedSiteMedia,
  listVerifiedSiteMediaPaths,
} from "./site-media-pool";
import { loadPublishedSite } from "./tenant-store";

const LOCALE_CODE_RE = /^[a-z]{2}(?:-[A-Z]{2})?$/;
const SAFE_INTERNAL_HREF_RE = /^(?:\/[A-Za-z0-9/_?#=&%-]*|#[A-Za-z0-9_-]+)$/;
const ARTICLES_SUBDIR = "articles";
const ARTICLES_FILE = "articles.json";
const TOPICS_CACHE_FILE = "topics-cache.json";

interface RecentInquirySnippet {
  id: string;
  locale: string;
  requirements: string;
  productName?: string;
  sku?: string;
  receivedAt: string;
}

const StoredTopicsCacheSchema = z.object({
  generated_at: z.string(),
  focus: z.string().optional(),
  topics: z.array(ArticleTopicSuggestionSchema),
});

/** 判断未知值是否为普通对象字典。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 将文本裁剪至指定字符上限，避免超长文案触发契约拦截。 */
function clampText(raw: string, maxLen: number): string {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;
  return normalized.slice(0, Math.max(1, maxLen - 1)).trimEnd() + "…";
}

/** 构造站点文章存储目录路径。 */
function articlesDir(root: string, slug: string): string {
  return join(resolveTenantWorkspacePaths(root, slug).dossierDir, ARTICLES_SUBDIR);
}

/** 构造站点文章主数据文件路径。 */
function articlesFile(root: string, slug: string): string {
  return join(articlesDir(root, slug), ARTICLES_FILE);
}

/** 构造站点选题建议缓存文件路径。 */
function topicsCacheFile(root: string, slug: string): string {
  return join(articlesDir(root, slug), TOPICS_CACHE_FILE);
}

/** 加载并校验指定站点的 EnterpriseDossier 单一事实源档案。 */
function loadDossier(root: string, slug: string): EnterpriseDossier {
  const paths = resolveTenantWorkspacePaths(root, slug);
  if (!existsSync(paths.dossierFile)) {
    throw new AdminHttpError(404, `站点 "${slug}" 的企业事实档案不存在`);
  }
  try {
    return EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync(paths.dossierFile, "utf-8"))
    );
  } catch {
    throw new AdminHttpError(409, `站点 "${slug}" 的企业事实档案损坏`);
  }
}

/** 过滤并归一化站点的合法语种编码列表。 */
function validLocalesOf(dossier: EnterpriseDossier): string[] {
  const valid = dossier.locales.filter((loc) => LOCALE_CODE_RE.test(loc));
  if (valid.length > 0) return Array.from(new Set(valid));
  return LOCALE_CODE_RE.test(dossier.defaultLocale)
    ? [dossier.defaultLocale]
    : ["en"];
}

/** 按目标语种优先、默认语种次之、回退文本兜底提取多语种字典中的有效文案。 */
function pickLocalized(
  dict: Record<string, string> | undefined,
  locale: string,
  defaultLocale: string,
  fallback = ""
): string {
  if (!dict) return fallback;
  const direct = dict[locale]?.trim();
  if (direct) return direct;
  const def = dict[defaultLocale]?.trim();
  if (def) return def;
  const en = dict.en?.trim();
  if (en) return en;
  const first = Object.values(dict).find((v) => typeof v === "string" && v.trim());
  return first?.trim() || fallback;
}

/** 判断语言编码是否属于中文语系。 */
function isZhLocale(locale: string): boolean {
  return locale === "zh" || locale.startsWith("zh-");
}

/** 判断语言编码是否属于越南语系。 */
function isViLocale(locale: string): boolean {
  return locale === "vi" || locale.startsWith("vi-");
}

/** 安全读取站点 articles.json 中的全部有效文章（兼容顶层数组或包装对象，并按更新时间倒序）。 */
function readStoredArticles(root: string, slug: string): SiteArticle[] {
  const file = articlesFile(root, slug);
  if (!existsSync(file)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf-8"));
    const list: unknown[] = Array.isArray(raw)
      ? raw
      : isRecord(raw) && Array.isArray(raw.articles)
        ? raw.articles
        : [];
    const parsed: SiteArticle[] = [];
    for (const item of list) {
      const checked = SiteArticleSchema.safeParse(item);
      if (checked.success) parsed.push(checked.data);
    }
    return parsed.sort((a, b) => {
      const diff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      if (Number.isFinite(diff) && diff !== 0) return diff;
      return b.createdAt.localeCompare(a.createdAt);
    });
  } catch {
    return [];
  }
}

/** 原子持久化站点文章数组至 workspaces/<slug>/dossier/articles/articles.json。 */
function writeStoredArticles(
  root: string,
  slug: string,
  articles: SiteArticle[]
): void {
  mkdirSync(articlesDir(root, slug), { recursive: true });
  writeJson(articlesFile(root, slug), articles);
}

/** 安全读取站点已缓存的文章选题建议。 */
function readTopicsCache(root: string, slug: string): ArticleTopicSuggestion[] {
  const file = topicsCacheFile(root, slug);
  if (!existsSync(file)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf-8"));
    const wrapped = StoredTopicsCacheSchema.safeParse(raw);
    if (wrapped.success) return wrapped.data.topics;
    if (Array.isArray(raw)) {
      return raw
        .map((item) => ArticleTopicSuggestionSchema.safeParse(item))
        .filter((res): res is { success: true; data: ArticleTopicSuggestion } => res.success)
        .map((res) => res.data);
    }
    return [];
  } catch {
    return [];
  }
}

/** 原子持久化站点文章选题建议缓存。 */
function writeTopicsCache(
  root: string,
  slug: string,
  topics: ArticleTopicSuggestion[],
  focus?: string
): void {
  mkdirSync(articlesDir(root, slug), { recursive: true });
  writeJson(topicsCacheFile(root, slug), {
    generated_at: new Date().toISOString(),
    ...(focus?.trim() ? { focus: focus.trim() } : {}),
    topics,
  });
}

/** 安全读取站点近期买家询盘摘要（逐行容错，跳过损坏行）。 */
function readRecentInquiries(
  root: string,
  slug: string,
  limit = 15
): RecentInquirySnippet[] {
  const paths = resolveTenantWorkspacePaths(root, slug);
  if (!existsSync(paths.inquiriesFile)) return [];
  let content: string;
  try {
    content = readFileSync(paths.inquiriesFile, "utf-8");
  } catch {
    return [];
  }
  const items: RecentInquirySnippet[] = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;
    const requirements =
      typeof parsed.requirements === "string" ? parsed.requirements.trim() : "";
    const productName =
      typeof parsed.productName === "string" ? parsed.productName.trim() : undefined;
    const sku = typeof parsed.sku === "string" ? parsed.sku.trim() : undefined;
    if (!requirements && !productName) continue;
    items.push({
      id:
        typeof parsed.id === "string" && parsed.id.trim()
          ? parsed.id.trim()
          : createHash("sha256").update(trimmed).digest("hex").slice(0, 12),
      locale:
        typeof parsed.locale === "string" && parsed.locale.trim()
          ? parsed.locale.trim()
          : "en",
      requirements: clampText(requirements || productName || "", 200),
      ...(productName ? { productName } : {}),
      ...(sku ? { sku } : {}),
      receivedAt:
        typeof parsed.receivedAt === "string" && parsed.receivedAt.trim()
          ? parsed.receivedAt.trim()
          : new Date(0).toISOString(),
    });
  }
  return items
    .sort((a, b) => (Date.parse(b.receivedAt) || 0) - (Date.parse(a.receivedAt) || 0))
    .slice(0, limit);
}

/** 安全加载当前线上或工作区编译站点清单并执行 6 层 SEO/GEO 审计。 */
function auditCurrentSiteForTopics(
  root: string,
  slug: string
): SeoGeoAuditReport | null {
  try {
    let site: CompiledTenantSite | null = loadPublishedSite(slug);
    if (!site) {
      const paths = resolveTenantWorkspacePaths(root, slug);
      if (existsSync(paths.siteCompiledJsonFile)) {
        site = CompiledTenantSiteSchema.parse(
          JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf-8"))
        );
      }
    }
    if (!site) return null;
    return new SeoGeoAuditor().auditCompiledSite(site);
  } catch {
    return null;
  }
}

/** 将任意标题或主题转换为符合契约的 ASCII kebab-case 文章路径标识。 */
function slugifyTopic(raw: string, fallbackPrefix: string): string {
  const ascii = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96)
    .replace(/-+$/g, "");
  if (ascii.length >= 3) return ascii;
  const safePrefix =
    fallbackPrefix
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "insight";
  const digest = createHash("sha256").update(raw || randomUUID()).digest("hex").slice(0, 6);
  return `${safePrefix}-${digest}`;
}

/** 在站点已有文章集合内分配唯一不冲突的文章 slug。 */
function allocateUniqueSlug(
  desired: string,
  existing: SiteArticle[],
  ignoreArticleId?: string
): string {
  const taken = new Set(
    existing
      .filter((item) => item.id !== ignoreArticleId)
      .map((item) => item.slug.toLowerCase())
  );
  if (!taken.has(desired.toLowerCase())) return desired;
  for (let i = 2; i < 1000; i += 1) {
    const suffix = `-${i}`;
    const candidate = `${desired.slice(0, 120 - suffix.length)}${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${desired.slice(0, 108)}-${randomUUID().slice(0, 8)}`;
}

/** 按文章全部段落与问答正文估算阅读分钟数。 */
function estimateReadingMinutes(
  sections: ArticleSection[],
  faqs: ArticleFaqItem[] | undefined,
  defaultLocale: string
): number {
  let score = 0;
  for (const sec of sections) {
    const text = pickLocalized(sec.body, defaultLocale, defaultLocale);
    score += text.length;
    const bullets = sec.bullets?.[defaultLocale] ?? Object.values(sec.bullets ?? {})[0];
    if (bullets) score += bullets.join(" ").length;
    const rows = sec.tableRows?.[defaultLocale] ?? Object.values(sec.tableRows ?? {})[0];
    if (rows) score += rows.flat().join(" ").length;
  }
  for (const faq of faqs ?? []) {
    score += pickLocalized(faq.answer, defaultLocale, defaultLocale).length;
  }
  const minutes = Math.ceil(score / (isZhLocale(defaultLocale) ? 380 : 900));
  return Math.max(2, Math.min(18, minutes || 3));
}

/** 严格校验文章中显式指定的封面图与段落配图均位于本站已核验 /media/* 媒体池内。 */
function assertVerifiedArticleMedia(
  coverImage: string | undefined,
  sections: ArticleSection[] | undefined,
  verifiedPaths: Set<string>
): void {
  if (coverImage !== undefined && !verifiedPaths.has(coverImage)) {
    throw new AdminHttpError(
      400,
      `封面图片 "${coverImage}" 不在当前站点的已核验媒体库中`
    );
  }
  for (const sec of sections ?? []) {
    if (sec.imagePath !== undefined && !verifiedPaths.has(sec.imagePath)) {
      throw new AdminHttpError(
        400,
        `段落配图 "${sec.imagePath}" 不在当前站点的已核验媒体库中`
      );
    }
  }
}

/** 从 AI 输出文本中容错提取 JSON 对象或数组。 */
function parseJsonFromAgentText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/** 根据主题关键词、关联产品数量与意图自动规划最合适的文章自主排版模式。 */
function inferArticleLayout(
  topic: string,
  angle: string | undefined,
  relatedProducts: ProductEntity[]
): ArticleLayout {
  const text = `${topic} ${angle ?? ""}`.toLowerCase();
  if (/(compar|vs\b|selection|matrix|difference|benchmark|对比|选型|参数比较|型号区别)/i.test(text)) {
    return "comparison-brief";
  }
  if (/(case|project|deployment|workshop|workflow|application|案例|工况|产线|应用场景|实测)/i.test(text)) {
    return "case-deep-dive";
  }
  if (
    relatedProducts.length === 1 &&
    /(spotlight|deep dive|review|spec|datasheet|sku|model|详解|深度解析|规格|参数)/i.test(text)
  ) {
    return "product-spotlight";
  }
  return "editorial-guide";
}

/** 从企业档案、询盘上下文和审计缺口构造 5–8 条确定性 SSOT 选题建议（离线可用，零幻觉）。 */
function buildDeterministicTopics(
  dossier: EnterpriseDossier,
  inquiries: RecentInquirySnippet[],
  audit: SeoGeoAuditReport | null,
  existingArticles: SiteArticle[],
  focus?: string
): ArticleTopicSuggestion[] {
  const defLoc = dossier.defaultLocale;
  const zhPrimary = isZhLocale(defLoc);
  const brand = pickLocalized(dossier.brandName, defLoc, defLoc, dossier.legalName);
  const products = dossier.products;
  const categories = dossier.categories;
  const certs = dossier.trustSignals.certifications;
  const existingTitles = new Set(
    existingArticles.map((a) => pickLocalized(a.title, defLoc, defLoc).toLowerCase())
  );

  const suggestions: ArticleTopicSuggestion[] = [];
  const seenKeys = new Set<string>();
  const addTopic = (item: Omit<ArticleTopicSuggestion, "id">) => {
    const key = item.topic.toLowerCase();
    if (seenKeys.has(key) || existingTitles.has(key)) return;
    seenKeys.add(key);
    const id = `topic-${createHash("sha256").update(key).digest("hex").slice(0, 10)}`;
    const parsed = ArticleTopicSuggestionSchema.safeParse({
      id,
      ...item,
      topic: clampText(item.topic, 240),
      angle: clampText(item.angle, 400),
      target_keyword: clampText(item.target_keyword, 160),
      category: clampText(item.category, 60),
      reason: clampText(item.reason, 400),
      related_product_slugs: item.related_product_slugs.slice(0, 6),
    });
    if (parsed.success) suggestions.push(parsed.data);
  };

  const productLabel = (p: ProductEntity): string =>
    pickLocalized(p.names, defLoc, defLoc, p.slug);

  // 1. 聚焦关键词优先选题（管理员显式指定 focus 时）
  if (focus?.trim()) {
    const trimmedFocus = focus.trim();
    const matchedProducts = products.filter((p) => {
      const hay = `${p.slug} ${p.sku ?? ""} ${Object.values(p.names).join(" ")} ${p.applications.join(" ")}`.toLowerCase();
      return hay.includes(trimmedFocus.toLowerCase());
    });
    const rel = (matchedProducts.length > 0 ? matchedProducts : products.slice(0, 2)).map((p) => p.slug);
    addTopic({
      topic: zhPrimary
        ? `${brand} ${trimmedFocus} 工程选型与核验参数指南`
        : `${trimmedFocus}: Engineering Selection & Verified Specification Guide by ${brand}`,
      angle: zhPrimary
        ? `围绕「${trimmedFocus}」汇总已核验的产品规格表、验收要点与典型采购问答。`
        : `Structure verified product specifications, acceptance criteria, and buyer Q&A specifically around "${trimmedFocus}".`,
      target_keyword: trimmedFocus,
      recommended_layout: matchedProducts.length > 1 ? "comparison-brief" : "editorial-guide",
      category: zhPrimary ? "选型指南" : "Engineering Guide",
      related_product_slugs: rel,
      origin: "ai-topic",
      origin_ref: `focus:${trimmedFocus.slice(0, 120)}`,
      reason: zhPrimary
        ? `直接响应运营指定的重点主题「${trimmedFocus}」，并锚定站点核验产品参数。`
        : `Directly targets the operator focus "${trimmedFocus}" using verified dossier specifications.`,
    });
  }

  // 2. 买家询盘热点驱动选题
  for (const inq of inquiries.slice(0, 2)) {
    const matched = products.find(
      (p) =>
        (inq.sku && p.sku?.toLowerCase() === inq.sku.toLowerCase()) ||
        (inq.productName &&
          Object.values(p.names).some((n) =>
            n.toLowerCase().includes(inq.productName!.toLowerCase())
          ))
    );
    const targetProd = matched ?? products[0];
    const prodTitle = targetProd ? productLabel(targetProd) : brand;
    const snippet = clampText(inq.requirements, 72);
    addTopic({
      topic: zhPrimary
        ? `买家高频采购解答：${prodTitle} 工况适配与交付核验`
        : `Buyer Inquiry Brief: Specifying ${prodTitle} for Production Requirements`,
      angle: zhPrimary
        ? `结合真实买家询盘诉求（${snippet}），拆解核验参数对照、选配核对表与报价前必答问题。`
        : `Directly answers recent buyer demand ("${snippet}") with verified specs, checklist items, and engineering FAQ.`,
      target_keyword: targetProd?.sku
        ? `${prodTitle} ${targetProd.sku} specifications`
        : `${prodTitle} buyer guide`,
      recommended_layout: "case-deep-dive",
      category: zhPrimary ? "采购实战" : "Buyer Brief",
      related_product_slugs: targetProd ? [targetProd.slug] : [],
      origin: "inquiry",
      origin_ref: `inquiry:${inq.id}`,
      reason: zhPrimary
        ? "源自近期真实买家询盘，将重复沟通的规格与交付问题沉淀为可被搜索与 AI 引用的公开指南。"
        : "Derived from a real buyer inquiry to capture high-intent search and AI-assistant questions.",
    });
  }

  // 3. SEO/GEO 多产品参数横向对比选题（提升 Snippability 表格密度与 AI 引用率）
  if (products.length >= 2) {
    const topProducts = products.slice(0, 4);
    const names = topProducts.slice(0, 2).map(productLabel).join(" vs ");
    addTopic({
      topic: zhPrimary
        ? `${brand} 核心型号参数对比与工程选型矩阵（${topProducts.map((p) => p.sku || p.slug).join(" / ")}）`
        : `${names}: Verified Specification Comparison & B2B Selection Matrix`,
      angle: zhPrimary
        ? "用结构化参数对比表呈现各型号关键量化指标、适用工况与配置差异，方便采购团队和 AI 引擎快速抽取。"
        : "Present side-by-side verified quantitative specs and operating boundaries for engineering procurement and AI extraction.",
      target_keyword: `${brand} product specification comparison`,
      recommended_layout: "comparison-brief",
      category: zhPrimary ? "型号对比" : "Comparison",
      related_product_slugs: topProducts.map((p) => p.slug),
      origin: "seo-gap",
      origin_ref: audit ? `seo-score:${audit.scores.snippabilityParsing}` : "seo-gap:comparison",
      reason: zhPrimary
        ? "对比表格与量化参数摘要可显著提升 GEO 可抽取性（Snippability）及长尾对比搜索覆盖。"
        : "Structured comparison tables strengthen GEO snippability and high-intent B2B comparison queries.",
    });
  }

  // 4. 单品深度解析（Product Spotlight）
  for (const prod of products.slice(0, 2)) {
    const name = productLabel(prod);
    const topSpec = prod.specs[0];
    const specHint = topSpec
      ? `${pickLocalized(topSpec.label, defLoc, defLoc, topSpec.key)} ${topSpec.value}${topSpec.unit ? ` ${topSpec.unit}` : ""}`
      : prod.sku ?? prod.slug;
    addTopic({
      topic: zhPrimary
        ? `${name}${prod.sku ? ` (${prod.sku})` : ""} 核心参数拆解与现场应用解析`
        : `${name}${prod.sku ? ` (${prod.sku})` : ""}: Technical Specifications & Application Breakdown`,
      angle: zhPrimary
        ? `以已核验数据（如 ${specHint}）为主线，梳理设备结构要点、关键参数表及常见工程问答。`
        : `Anchor a technical spotlight around verified measurements (${specHint}), structured spec tables, and engineering FAQs.`,
      target_keyword: `${name} ${prod.sku ?? "specifications"}`.trim(),
      recommended_layout: "product-spotlight",
      category: zhPrimary ? "产品解析" : "Product Spotlight",
      related_product_slugs: [prod.slug],
      origin: "ai-topic",
      origin_ref: `product:${prod.slug}`,
      reason: zhPrimary
        ? `围绕核心产品 ${name} 建立深度内链与结构化 Article + FAQPage Schema，承接型号精准搜索。`
        : `Builds deep internal links and Article + FAQPage structured data around ${name}.`,
    });
  }

  // 5. 资质认证 / 质量控制与制造流程选题（强化 E-E-A-T 实体信任）
  const certList = certs.slice(0, 4).join(", ");
  addTopic({
    topic: zhPrimary
      ? `${brand} 质量追溯、制造流程与采购验收清单${certList ? `（${certList}）` : ""}`
      : `${brand} Manufacturing Workflow, Quality Verification & Buyer Inspection Checklist`,
    angle: zhPrimary
      ? `基于企业档案中的${certs.length > 0 ? `认证资质（${certList}）` : "工厂核验指标"}与工艺步骤，说明打样、质检与交付验收流程。`
      : `Document verified process steps${certList ? `, certifications (${certList}),` : ""} and factory inspection checkpoints for B2B buyers.`,
    target_keyword: `${brand} quality control manufacturing process`,
    recommended_layout: "editorial-guide",
    category: zhPrimary ? "质量与制造" : "Quality & Process",
    related_product_slugs: products.slice(0, 2).map((p) => p.slug),
    origin: "seo-gap",
    origin_ref: audit ? `eeat-score:${audit.scores.eeatGeoEvidence}` : "seo-gap:eeat",
    reason: zhPrimary
      ? "补齐 E-E-A-T 实体信任与出厂验收证据，提升 AI 回答引擎对品牌制造实力的推荐权重。"
      : "Reinforces E-E-A-T manufacturing trust signals for both procurement teams and AI answer engines.",
  });

  // 6. 行业应用场景 / 案例专题选题
  const topCat = categories[0];
  const catName = topCat
    ? pickLocalized(topCat.names, defLoc, defLoc, topCat.slug)
    : brand;
  const appList = Array.from(
    new Set(products.flatMap((p) => p.applications).filter(Boolean))
  ).slice(0, 3);
  addTopic({
    topic: zhPrimary
      ? `${catName} 行业应用场景与采购规格评估方法${appList.length ? `：${appList.join(" / ")}` : ""}`
      : `How B2B Buyers Evaluate ${catName} for ${appList[0] ?? "Industrial Production"}`,
    angle: zhPrimary
      ? "从采购前置条件、工况参数核对、维护要点到 RFQ 询价资料清单，提供可落地的评估框架。"
      : "Provide a practical procurement framework covering operating parameters, maintenance checks, and RFQ preparation.",
    target_keyword: `${catName} B2B buying guide`,
    recommended_layout: "case-deep-dive",
    category: zhPrimary ? "行业洞察" : "Industry Insights",
    related_product_slugs: products.slice(0, 3).map((p) => p.slug),
    origin: "ai-topic",
    origin_ref: topCat ? `category:${topCat.slug}` : "dossier:applications",
    reason: zhPrimary
      ? "覆盖品类级中漏斗搜索需求，通过内部链接将行业读者精准引导至产品详情与询盘页。"
      : "Captures category-level mid-funnel discovery traffic and routes readers to verified product pages and RFQ forms.",
  });

  // 7. 兜底补齐：确保至少返回 5 条高质量 B2B/GEO 选题（即便单品极简档案）
  const extraBlueprints: Array<Omit<ArticleTopicSuggestion, "id">> = [
    {
      topic: zhPrimary
        ? `向 ${brand} 提交工程询盘（RFQ）前需要准备哪些技术参数？`
        : `RFQ Preparation Checklist: Technical Data Needed Before Requesting a Quote from ${brand}`,
      angle: zhPrimary
        ? "整理尺寸、产能、电源/工艺条件、批量与交付周期等核心询价要素，缩短技术澄清周期。"
        : "Outline the exact dimensions, capacity targets, tolerances, and batch specs required for fast engineering quotes.",
      target_keyword: `${brand} RFQ technical checklist`,
      recommended_layout: "editorial-guide",
      category: zhPrimary ? "询价指南" : "Procurement",
      related_product_slugs: products.slice(0, 2).map((p) => p.slug),
      origin: "seo-gap",
      origin_ref: "seo-gap:conversion-guide",
      reason: zhPrimary
        ? "直接承接高转化采购意图，降低无效询盘沟通成本并提升站内询盘转化率。"
        : "Captures bottom-of-funnel procurement intent and improves RFQ completeness.",
    },
    {
      topic: zhPrimary
        ? `${catName} 常见技术误区与核验参数核对表`
        : `Common Specification Pitfalls When Sourcing ${catName} — Verified Checklist`,
      angle: zhPrimary
        ? "以站内真实规格指标为基准，帮助工程采购团队核查关键参数口径与交付验收标准。"
        : "Help engineering buyers verify real measurement units, tolerances, and acceptance criteria against dossier specs.",
      target_keyword: `${catName} specification checklist`,
      recommended_layout: "comparison-brief",
      category: zhPrimary ? "技术专栏" : "Technical Brief",
      related_product_slugs: products.slice(0, 3).map((p) => p.slug),
      origin: "ai-topic",
      origin_ref: "dossier:specs",
      reason: zhPrimary
        ? "面向专业采购人员的高信息密度清单内容，易于在搜索结果与 AI 问答中被直接引用。"
        : "High-density technical checklists perform strongly in organic search and AI citation engines.",
    },
    {
      topic: zhPrimary
        ? `${brand} 定制化配合、打样验证与批量交付标准说明`
        : `OEM/ODM Customization, Sampling Validation & Batch Delivery Standards at ${brand}`,
      angle: zhPrimary
        ? "基于档案中已核验的企业能力与交付节点，透明呈现从需求确认到批量验收的合作路径。"
        : "Document transparent engineering collaboration milestones from requirement review through sample approval and shipment.",
      target_keyword: `${brand} OEM ODM customization process`,
      recommended_layout: "editorial-guide",
      category: zhPrimary ? "定制与交付" : "OEM & Delivery",
      related_product_slugs: products.slice(0, 2).map((p) => p.slug),
      origin: "ai-topic",
      origin_ref: "dossier:process",
      reason: zhPrimary
        ? "回应海外 B2B 客户最关心的定制门槛、打样验证与交付透明度问题。"
        : "Addresses top B2B buyer questions around customization workflow, sample verification, and lead times.",
    },
  ];
  for (const extra of extraBlueprints) {
    if (suggestions.length >= 6) break;
    addTopic(extra);
  }

  return suggestions.slice(0, 8);
}

/** 构造请求 AI 策划文章选题时的 JSON Schema 契约。 */
const TOPICS_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["topics"],
  properties: {
    topics: {
      type: "array",
      minItems: 5,
      maxItems: 8,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "topic",
          "angle",
          "target_keyword",
          "recommended_layout",
          "category",
          "related_product_slugs",
          "origin",
          "reason",
        ],
        properties: {
          topic: { type: "string", minLength: 4, maxLength: 220 },
          angle: { type: "string", minLength: 8, maxLength: 380 },
          target_keyword: { type: "string", minLength: 2, maxLength: 140 },
          recommended_layout: {
            type: "string",
            enum: [
              "editorial-guide",
              "case-deep-dive",
              "comparison-brief",
              "product-spotlight",
            ],
          },
          category: { type: "string", minLength: 2, maxLength: 50 },
          related_product_slugs: {
            type: "array",
            maxItems: 6,
            items: { type: "string" },
          },
          origin: {
            type: "string",
            enum: ["ai-topic", "inquiry", "seo-gap", "manual"],
          },
          origin_ref: { type: "string", maxLength: 180 },
          reason: { type: "string", minLength: 6, maxLength: 360 },
        },
      },
    },
  },
};

/** 收集站点内关联产品，优先使用显式指定 slug，其次按主题关键词匹配，最后回退主推产品。 */
function resolveRelatedProducts(
  dossier: EnterpriseDossier,
  requestedSlugs: string[] | undefined,
  topic: string,
  angle?: string
): ProductEntity[] {
  const bySlug = new Map(dossier.products.map((p) => [p.slug, p]));
  const picked: ProductEntity[] = [];
  for (const s of requestedSlugs ?? []) {
    const found = bySlug.get(s);
    if (found && !picked.some((p) => p.slug === found.slug)) {
      picked.push(found);
    }
  }
  if (picked.length > 0) return picked.slice(0, 6);

  const query = `${topic} ${angle ?? ""}`.toLowerCase();
  const matched = dossier.products.filter((p) => {
    const hay = [
      p.slug,
      p.sku ?? "",
      ...Object.values(p.names),
      ...p.applications,
    ]
      .join(" ")
      .toLowerCase();
    return query
      .split(/[\s,.;:/\\()[\]-]+/)
      .filter((tok) => tok.length >= 2)
      .some((tok) => hay.includes(tok));
  });
  if (matched.length > 0) return matched.slice(0, 4);
  return dossier.products.slice(0, 3);
}

/** 从站内已核验媒体池中挑选文章封面图与内文配图（仅返回真实存在于 verifiedPaths 中的 /media/* 路径）。 */
function pickVerifiedArticleImages(
  dossier: EnterpriseDossier,
  relatedProducts: ProductEntity[],
  verifiedMedia: SiteMediaAssetItem[],
  verifiedPaths: Set<string>
): { coverImage?: string; sectionImage?: string; sectionCaption: Record<string, string> } {
  const locales = validLocalesOf(dossier);
  const defLoc = dossier.defaultLocale;
  const candidates: Array<{ path: string; alt?: Record<string, string>; label: string }> = [];
  const seen = new Set<string>();
  const push = (path: string | undefined, alt?: Record<string, string>, label?: string) => {
    if (!path || seen.has(path) || !verifiedPaths.has(path)) return;
    seen.add(path);
    candidates.push({ path, alt, label: label || path });
  };

  for (const prod of relatedProducts) {
    const hero = prod.mediaAssets.find((m) => m.isHero) ?? prod.mediaAssets[0];
    if (hero) {
      push(
        hero.path,
        hero.alt,
        pickLocalized(prod.names, defLoc, defLoc, prod.slug)
      );
    }
    for (const asset of prod.mediaAssets) {
      push(asset.path, asset.alt, pickLocalized(prod.names, defLoc, defLoc, prod.slug));
    }
  }
  if (dossier.heroMedia) {
    push(dossier.heroMedia.path, dossier.heroMedia.alt, dossier.legalName);
  }
  for (const fm of dossier.factoryMedia ?? []) {
    push(fm.path, fm.alt, dossier.legalName);
  }
  for (const item of verifiedMedia) {
    push(item.path, undefined, item.label);
  }

  const cover = candidates[0];
  const secondary = candidates[1] ?? candidates[0];
  const sectionCaption: Record<string, string> = {};
  for (const loc of locales) {
    const brand = pickLocalized(dossier.brandName, loc, defLoc, dossier.legalName);
    const captionBase = secondary
      ? pickLocalized(secondary.alt, loc, defLoc, secondary.label)
      : brand;
    if (isZhLocale(loc)) {
      sectionCaption[loc] = clampText(`${captionBase}（${brand} 实拍核验素材）`, 240);
    } else if (isViLocale(loc)) {
      sectionCaption[loc] = clampText(`${captionBase} — Hình ảnh xác thực từ ${brand}`, 240);
    } else {
      sectionCaption[loc] = clampText(`${captionBase} — Verified media from ${brand}`, 240);
    }
  }

  return {
    ...(cover ? { coverImage: cover.path } : {}),
    ...(secondary ? { sectionImage: secondary.path } : {}),
    sectionCaption,
  };
}

/** 收集关联产品与企业档案中的真实核验来源锚点。 */
function collectGroundedSourceRefs(
  dossier: EnterpriseDossier,
  relatedProducts: ProductEntity[]
): string[] {
  const refs = new Set<string>();
  for (const prod of relatedProducts) {
    if (prod.verifiedSource?.trim()) refs.add(prod.verifiedSource.trim());
    for (const spec of prod.specs) {
      if (spec.verifiedSource.trim()) refs.add(spec.verifiedSource.trim());
    }
    for (const attr of prod.attributes ?? []) {
      if (attr.verifiedSource.trim()) refs.add(attr.verifiedSource.trim());
    }
  }
  for (const metric of dossier.trustSignals.factoryMetrics) {
    if (metric.verifiedSource.trim()) refs.add(metric.verifiedSource.trim());
  }
  for (const step of dossier.processSteps ?? []) {
    if (step.verifiedSource.trim()) refs.add(step.verifiedSource.trim());
  }
  for (const hl of dossier.highlights ?? []) {
    if (hl.verifiedSource.trim()) refs.add(hl.verifiedSource.trim());
  }
  if (dossier.companyProfile?.verifiedSource?.trim()) {
    refs.add(dossier.companyProfile.verifiedSource.trim());
  }
  if (refs.size === 0) {
    refs.add("dossier.json");
  }
  return Array.from(refs).slice(0, 16);
}

/** 基于站点单一事实源与已核验媒体构建多语种、零幻觉、结构丰富的确定性 B2B/GEO 文章。 */
function buildDeterministicArticle(params: {
  dossier: EnterpriseDossier;
  input: ArticleGenerateRequest;
  layout: ArticleLayout;
  relatedProducts: ProductEntity[];
  verifiedMedia: SiteMediaAssetItem[];
  verifiedPaths: Set<string>;
  existingArticles: SiteArticle[];
  session: SessionProfile;
}): SiteArticle {
  const {
    dossier,
    input,
    layout,
    relatedProducts,
    verifiedMedia,
    verifiedPaths,
    existingArticles,
    session,
  } = params;
  const locales = validLocalesOf(dossier);
  const defLoc = dossier.defaultLocale;
  const now = new Date().toISOString();
  const sourceRefs = collectGroundedSourceRefs(dossier, relatedProducts);
  const primarySourceRef = sourceRefs[0] ?? "dossier.json";
  const images = pickVerifiedArticleImages(
    dossier,
    relatedProducts,
    verifiedMedia,
    verifiedPaths
  );

  const primaryProduct = relatedProducts[0];
  const category =
    input.category?.trim() ||
    (isZhLocale(defLoc) ? "技术洞察" : "Engineering Guide");
  const topicText = input.topic.trim();
  const angleText = input.angle?.trim() || "";

  const title: Record<string, string> = {};
  const summary: Record<string, string> = {};
  const seoTitle: Record<string, string> = {};
  const seoDescription: Record<string, string> = {};

  for (const loc of locales) {
    const brand = pickLocalized(dossier.brandName, loc, defLoc, dossier.legalName);
    const prodName = primaryProduct
      ? pickLocalized(primaryProduct.names, loc, defLoc, primaryProduct.slug)
      : brand;
    const topicHasCjk = /[\u4e00-\u9fa5]/.test(topicText);

    if (isZhLocale(loc)) {
      const baseTitle = topicHasCjk
        ? topicText
        : `${brand} ${prodName}：${topicText}`;
      title[loc] = clampText(baseTitle, 240);
      summary[loc] = clampText(
        angleText && /[\u4e00-\u9fa5]/.test(angleText)
          ? angleText
          : `基于 ${brand} 核验档案与产品规格数据，系统梳理 ${prodName} 的核心技术指标、选型对比表、交付验收清单及买家常见问题。`,
        480
      );
      seoTitle[loc] = clampText(`${title[loc]} | ${brand}`, 240);
      seoDescription[loc] = clampText(summary[loc], 300);
    } else if (isViLocale(loc)) {
      const baseTitle = !topicHasCjk
        ? `${topicText} — ${brand}`
        : `Hướng dẫn kỹ thuật & thông số xác thực ${prodName} | ${brand}`;
      title[loc] = clampText(baseTitle, 240);
      summary[loc] = clampText(
        `Tổng hợp thông số kỹ thuật đã xác thực, bảng so sánh cấu hình và câu hỏi thường gặp của khách mua hàng B2B cho ${prodName} tại ${brand}.`,
        480
      );
      seoTitle[loc] = clampText(`${title[loc]} | ${brand}`, 240);
      seoDescription[loc] = clampText(summary[loc], 300);
    } else {
      const baseTitle = !topicHasCjk
        ? topicText
        : `${prodName} Technical Specification & B2B Selection Guide | ${brand}`;
      title[loc] = clampText(baseTitle, 240);
      summary[loc] = clampText(
        angleText && !/[\u4e00-\u9fa5]/.test(angleText)
          ? angleText
          : `Grounded in verified engineering records from ${brand}, this brief covers key quantitative specifications, side-by-side selection parameters, quality verification checkpoints, and buyer FAQs for ${prodName}.`,
        480
      );
      seoTitle[loc] = clampText(`${title[loc]} | ${brand}`, 240);
      seoDescription[loc] = clampText(summary[loc], 300);
    }
  }

  // Section 1: Prose overview
  const secOverviewHeading: Record<string, string> = {};
  const secOverviewBody: Record<string, string> = {};
  for (const loc of locales) {
    const brand = pickLocalized(dossier.brandName, loc, defLoc, dossier.legalName);
    const profileText = pickLocalized(dossier.companyProfile?.summary, loc, defLoc);
    const prodNames = relatedProducts
      .map((p) => pickLocalized(p.names, loc, defLoc, p.slug))
      .join(isZhLocale(loc) ? "、" : ", ");
    const certsText = dossier.trustSignals.certifications.slice(0, 4).join(", ");

    if (isZhLocale(loc)) {
      secOverviewHeading[loc] = "工程选型背景与核验数据口径";
      const parts = [
        `在 B2B 采购评估中，准确核对设备规格、适用工况与交付验证口径是缩短选型周期的关键。本文围绕「${title[loc]}」，全部参数与结论均直接引用自 ${brand}（${dossier.legalName}）在册企业核验档案。`,
        prodNames ? `重点覆盖产品包括：${prodNames}。` : "",
        profileText ? `企业能力说明：${profileText}` : "",
        certsText ? `已核验体系与合规资质：${certsText}。` : "",
      ].filter(Boolean);
      secOverviewBody[loc] = clampText(parts.join(" "), 3800);
    } else if (isViLocale(loc)) {
      secOverviewHeading[loc] = "Bối cảnh kỹ thuật và phạm vi dữ liệu xác thực";
      const parts = [
        `Trong quy trình đánh giá nhà cung cấp B2B, việc đối chiếu thông số đo lường thực tế giúp giảm rủi ro khi đặt hàng. Tài liệu này tổng hợp trực tiếp dữ liệu đã xác thực từ hồ sơ của ${brand} (${dossier.legalName}).`,
        prodNames ? `Sản phẩm liên quan: ${prodNames}.` : "",
        profileText ? profileText : "",
        certsText ? `Chứng nhận đã xác thực: ${certsText}.` : "",
      ].filter(Boolean);
      secOverviewBody[loc] = clampText(parts.join(" "), 3800);
    } else {
      secOverviewHeading[loc] = "Engineering Context & Verified Specification Scope";
      const parts = [
        `B2B engineering procurement depends on verifiable specifications rather than generic claims. Every measurement and compliance reference in this guide is drawn directly from the verified enterprise dossier of ${brand} (${dossier.legalName}).`,
        prodNames ? `Covered models: ${prodNames}.` : "",
        profileText ? profileText : "",
        certsText ? `Verified certifications on record: ${certsText}.` : "",
      ].filter(Boolean);
      secOverviewBody[loc] = clampText(parts.join(" "), 3800);
    }
  }

  // Section 2: Key takeaways (bullets)
  const secTakeawaysHeading: Record<string, string> = {};
  const secTakeawaysBody: Record<string, string> = {};
  const secTakeawaysBullets: Record<string, string[]> = {};
  for (const loc of locales) {
    const brand = pickLocalized(dossier.brandName, loc, defLoc, dossier.legalName);
    const bullets: string[] = [];

    for (const prod of relatedProducts.slice(0, 3)) {
      const pName = pickLocalized(prod.names, loc, defLoc, prod.slug);
      const specLine = prod.specs
        .slice(0, 3)
        .map((s) => `${pickLocalized(s.label, loc, defLoc, s.key)}: ${s.value}${s.unit ? ` ${s.unit}` : ""}`)
        .join(isZhLocale(loc) ? "，" : ", ");
      if (specLine) {
        bullets.push(clampText(`${pName}${prod.sku ? ` (${prod.sku})` : ""} — ${specLine}`, 280));
      }
    }
    for (const metric of dossier.trustSignals.factoryMetrics.slice(0, 2)) {
      const mLabel = pickLocalized(metric.label, loc, defLoc, metric.key);
      bullets.push(
        clampText(`${mLabel}: ${metric.value}${metric.unit ? ` ${metric.unit}` : ""} (${metric.verifiedSource})`, 280)
      );
    }
    for (const step of (dossier.processSteps ?? []).slice(0, 2)) {
      const sTitle = pickLocalized(step.title, loc, defLoc);
      const sDesc = pickLocalized(step.description, loc, defLoc);
      if (sTitle) {
        bullets.push(clampText(sDesc ? `${sTitle}: ${sDesc}` : sTitle, 280));
      }
    }
    if (dossier.trustSignals.certifications.length > 0 && bullets.length < 5) {
      const certLabel = isZhLocale(loc)
        ? `在册资质认证：${dossier.trustSignals.certifications.join("、")}`
        : isViLocale(loc)
          ? `Chứng nhận chất lượng: ${dossier.trustSignals.certifications.join(", ")}`
          : `Verified certifications: ${dossier.trustSignals.certifications.join(", ")}`;
      bullets.push(clampText(certLabel, 280));
    }
    if (bullets.length < 3) {
      bullets.push(
        clampText(
          isZhLocale(loc)
            ? `所有型号参数与交期说明均支持按工件图纸与 ${brand} 工程团队一对一复核。`
            : isViLocale(loc)
              ? `Mọi thông số và tiến độ giao hàng đều được đội ngũ kỹ thuật ${brand} đối chiếu theo bản vẽ thực tế.`
              : `All model parameters and lead-time schedules can be reviewed directly against drawings with the ${brand} engineering team.`,
          280
        )
      );
    }
    if (bullets.length < 3) {
      bullets.push(
        clampText(
          isZhLocale(loc)
            ? `档案来源锚点覆盖：${sourceRefs.slice(0, 3).join(" / ")}。`
            : `Grounded dossier references: ${sourceRefs.slice(0, 3).join(", ")}.`,
          280
        )
      );
    }

    secTakeawaysHeading[loc] = isZhLocale(loc)
      ? "核心核验要点与采购决策摘要"
      : isViLocale(loc)
        ? "Điểm cốt lõi cần kiểm tra trước khi đặt hàng"
        : "Key Verified Takeaways for Procurement Teams";
    secTakeawaysBody[loc] = isZhLocale(loc)
      ? "以下关键核验事实直接提取自企业档案与产品参数表，可用于内部选型评审与供应商准入核对："
      : isViLocale(loc)
        ? "Các thông số cốt lõi dưới đây được trích xuất trực tiếp từ hồ sơ xác thực phục vụ đánh giá kỹ thuật:"
        : "The verified checkpoints below are extracted directly from dossier records to support technical evaluation and supplier qualification:";
    secTakeawaysBullets[loc] = bullets.slice(0, 6);
  }

  // Section 3: Comparison table built strictly from verified product specs
  const specKeysOrder: string[] = [];
  const specLabelByKey = new Map<string, Record<string, string>>();
  for (const prod of relatedProducts) {
    for (const s of prod.specs) {
      if (!specLabelByKey.has(s.key)) {
        specLabelByKey.set(s.key, s.label);
        specKeysOrder.push(s.key);
      }
    }
  }
  const topSpecKeys = specKeysOrder.slice(0, 3);

  const secTableHeading: Record<string, string> = {};
  const secTableBody: Record<string, string> = {};
  const secTableHeaders: Record<string, string[]> = {};
  const secTableRows: Record<string, string[][]> = {};

  for (const loc of locales) {
    const isZh = isZhLocale(loc);
    const isVi = isViLocale(loc);
    secTableHeading[loc] = isZh
      ? "核验规格参数对照表"
      : isVi
        ? "Bảng đối chiếu thông số kỹ thuật xác thực"
        : "Verified Specification Matrix";
    secTableBody[loc] = isZh
      ? "下表按统一指标口径汇总相关型号已核验数据，便于快速对比核心性能与适用场景："
      : isVi
        ? "Bảng dưới đây tổng hợp các thông số đo lường đã xác thực cho từng dòng sản phẩm liên quan:"
        : "Compare verified quantitative specifications and target applications across relevant models below:";

    if (relatedProducts.length > 0 && topSpecKeys.length > 0) {
      const headers = [
        isZh ? "型号 / 产品" : isVi ? "Model / Sản phẩm" : "Model / Product",
        "SKU",
        ...topSpecKeys.map((key) =>
          clampText(pickLocalized(specLabelByKey.get(key), loc, defLoc, key), 96)
        ),
        isZh ? "适用场景" : isVi ? "Ứng dụng" : "Applications",
      ].slice(0, 6);

      const rows = relatedProducts.slice(0, 8).map((prod) => {
        const name = clampText(pickLocalized(prod.names, loc, defLoc, prod.slug), 180);
        const skuVal = clampText(prod.sku || prod.slug, 80);
        const specCells = topSpecKeys.map((key) => {
          const hit = prod.specs.find((s) => s.key === key);
          return hit
            ? clampText(`${hit.value}${hit.unit ? ` ${hit.unit}` : ""}`, 180)
            : "—";
        });
        const appCell = clampText(prod.applications.slice(0, 2).join(" / ") || "—", 180);
        return [name, skuVal, ...specCells, appCell].slice(0, headers.length);
      });
      secTableHeaders[loc] = headers;
      secTableRows[loc] = rows;
    } else {
      secTableHeaders[loc] = isZh
        ? ["核验维度", "档案数据", "来源锚点"]
        : isVi
          ? ["Hạng mục", "Dữ liệu xác thực", "Nguồn"]
          : ["Verification Dimension", "Verified Record", "Source Reference"];
      const rows: string[][] = [
        [
          isZh ? "制造主体" : isVi ? "Đơn vị sản xuất" : "Legal Entity",
          clampText(dossier.legalName, 180),
          "dossier.json#legalName",
        ],
        [
          isZh ? "支持语种" : isVi ? "Ngôn ngữ hỗ trợ" : "Supported Locales",
          locales.join(", "),
          "dossier.json#locales",
        ],
      ];
      if (dossier.trustSignals.certifications.length > 0) {
        rows.push([
          isZh ? "资质认证" : isVi ? "Chứng nhận" : "Certifications",
          clampText(dossier.trustSignals.certifications.join(", "), 180),
          "dossier.json#trustSignals.certifications",
        ]);
      }
      secTableRows[loc] = rows;
    }
  }

  // Section 4: Media callout (with verified image when available)
  const secMediaHeading: Record<string, string> = {};
  const secMediaBody: Record<string, string> = {};
  for (const loc of locales) {
    const brand = pickLocalized(dossier.brandName, loc, defLoc, dossier.legalName);
    const stepsText = (dossier.processSteps ?? [])
      .slice(0, 4)
      .map((step, i) => `${i + 1}. ${pickLocalized(step.title, loc, defLoc)}`)
      .join(isZhLocale(loc) ? "；" : "; ");
    const methodology = pickLocalized(
      dossier.trustSignals.manufacturingMethodology,
      loc,
      defLoc
    );

    if (isZhLocale(loc)) {
      secMediaHeading[loc] = "现场实拍、工艺验证与出厂检验";
      secMediaBody[loc] = clampText(
        [
          methodology || `${brand} 在打样确认、装配检验与出厂测试环节坚持按核验标准执行。`,
          stepsText ? `标准合作流程节点：${stepsText}。` : "",
          dossier.trustSignals.clientRegions.length > 0
            ? `服务覆盖区域：${dossier.trustSignals.clientRegions.join("、")}。`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        3800
      );
    } else if (isViLocale(loc)) {
      secMediaHeading[loc] = "Kiểm chứng quy trình sản xuất & kiểm tra xuất xưởng";
      secMediaBody[loc] = clampText(
        [
          methodology || `${brand} duy trì quy trình kiểm tra mẫu, lắp ráp và nghiệm thu xuất xưởng theo hồ sơ kỹ thuật.`,
          stepsText ? `Các bước triển khai tiêu chuẩn: ${stepsText}.` : "",
          dossier.trustSignals.clientRegions.length > 0
            ? `Khu vực khách hàng: ${dossier.trustSignals.clientRegions.join(", ")}.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        3800
      );
    } else {
      secMediaHeading[loc] = "Manufacturing Verification & Factory Inspection";
      secMediaBody[loc] = clampText(
        [
          methodology || `${brand} follows documented verification checkpoints from engineering review through sample sign-off and pre-shipment inspection.`,
          stepsText ? `Documented workflow milestones: ${stepsText}.` : "",
          dossier.trustSignals.clientRegions.length > 0
            ? `Served regions: ${dossier.trustSignals.clientRegions.join(", ")}.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        3800
      );
    }
  }

  // Section 5: Conversion CTA Banner
  const secCtaHeading: Record<string, string> = {};
  const secCtaBody: Record<string, string> = {};
  const secCtaLabel: Record<string, string> = {};
  for (const loc of locales) {
    const brand = pickLocalized(dossier.brandName, loc, defLoc, dossier.legalName);
    const emailHint = dossier.contact.email;
    if (isZhLocale(loc)) {
      secCtaHeading[loc] = `获取 ${brand} 工程方案、选型图纸与正式报价`;
      secCtaBody[loc] = clampText(
        emailHint
          ? `提交工件参数、目标产能或定制要求，我们的工程团队将结合核验型号快速回复方案（联系邮箱：${emailHint}）。`
          : `提交工件参数、目标产能或定制要求，我们的工程团队将结合核验型号快速回复选型方案与报价。`,
        1000
      );
      secCtaLabel[loc] = "提交工程询盘";
    } else if (isViLocale(loc)) {
      secCtaHeading[loc] = `Nhận bản vẽ kỹ thuật & báo giá từ ${brand}`;
      secCtaBody[loc] = clampText(
        emailHint
          ? `Gửi yêu cầu thông số, sản lượng mục tiêu hoặc bản vẽ để đội ngũ kỹ thuật phản hồi báo giá chi tiết (${emailHint}).`
          : `Gửi yêu cầu thông số hoặc bản vẽ để đội ngũ kỹ thuật tư vấn cấu hình phù hợp và báo giá.`,
        1000
      );
      secCtaLabel[loc] = "Gửi yêu cầu báo giá";
    } else {
      secCtaHeading[loc] = `Request Technical Drawings & Quotation from ${brand}`;
      secCtaBody[loc] = clampText(
        emailHint
          ? `Share your workpiece specifications, target batch size, or customization notes to receive a tailored engineering quotation (direct email: ${emailHint}).`
          : `Share your workpiece specifications, target batch size, or customization notes to receive a tailored engineering quotation.`,
        1000
      );
      secCtaLabel[loc] = "Request Engineering Quote";
    }
  }

  const sections: ArticleSection[] = [
    {
      id: "sec-overview",
      kind: "prose",
      heading: secOverviewHeading,
      body: secOverviewBody,
    },
    {
      id: "sec-takeaways",
      kind: "key-takeaways",
      heading: secTakeawaysHeading,
      body: secTakeawaysBody,
      bullets: secTakeawaysBullets,
    },
    {
      id: "sec-comparison",
      kind: "comparison-table",
      heading: secTableHeading,
      body: secTableBody,
      tableHeaders: secTableHeaders,
      tableRows: secTableRows,
    },
    {
      id: "sec-media-proof",
      kind: "media-callout",
      heading: secMediaHeading,
      body: secMediaBody,
      ...(images.sectionImage
        ? {
            imagePath: images.sectionImage,
            imageCaption: images.sectionCaption,
          }
        : {}),
    },
    {
      id: "sec-cta",
      kind: "cta-banner",
      heading: secCtaHeading,
      body: secCtaBody,
      ctaLabel: secCtaLabel,
      ctaHref: "/contact",
    },
  ];

  // Grounded FAQs (3 items covering specs, QA/certs, and RFQ contact)
  const faq1Q: Record<string, string> = {};
  const faq1A: Record<string, string> = {};
  const faq2Q: Record<string, string> = {};
  const faq2A: Record<string, string> = {};
  const faq3Q: Record<string, string> = {};
  const faq3A: Record<string, string> = {};

  for (const loc of locales) {
    const brand = pickLocalized(dossier.brandName, loc, defLoc, dossier.legalName);
    const prodName = primaryProduct
      ? pickLocalized(primaryProduct.names, loc, defLoc, primaryProduct.slug)
      : brand;
    const specLine = (primaryProduct?.specs ?? [])
      .slice(0, 4)
      .map((s) => `${pickLocalized(s.label, loc, defLoc, s.key)}: ${s.value}${s.unit ? ` ${s.unit}` : ""}`)
      .join(isZhLocale(loc) ? "；" : ", ");
    const certsText = dossier.trustSignals.certifications.join(", ");

    if (isZhLocale(loc)) {
      faq1Q[loc] = clampText(`如何核实 ${prodName} 的核心技术规格？`, 240);
      faq1A[loc] = clampText(
        specLine
          ? `${prodName} 档案已核验参数包括：${specLine}。全部数值均绑定原始技术资料来源（${primarySourceRef}）。`
          : `${prodName} 的详细技术参数均收录于 ${brand} 在册档案，可通过工程询盘索取对应型号规格书。`,
        1100
      );
      faq2Q[loc] = clampText(`${brand} 在质量体系与出厂验收方面提供哪些证明？`, 240);
      faq2A[loc] = clampText(
        certsText
          ? `${brand} 已核验体系与认证包括：${certsText}，并在出厂前依据流程节点完成性能与装配验收。`
          : `${brand} 按在册工艺步骤执行打样确认、过程巡检与出厂测试，支持客户按技术协议进行验收。`,
        1100
      );
      faq3Q[loc] = clampText(`如何向 ${brand} 提交技术图纸或申请定制报价？`, 240);
      faq3A[loc] = clampText(
        dossier.contact.email
          ? `可通过站内联系页面提交需求，或直接发送规格参数至 ${dossier.contact.email}，工程团队将按具体工况核价。`
          : `请直接通过站内工程询盘表单提交型号需求、数量与工况参数，工程团队将及时回复。`,
        1100
      );
    } else if (isViLocale(loc)) {
      faq1Q[loc] = clampText(`Làm thế nào để xác nhận thông số kỹ thuật chính của ${prodName}?`, 240);
      faq1A[loc] = clampText(
        specLine
          ? `Thông số xác thực của ${prodName} gồm: ${specLine} (nguồn: ${primarySourceRef}).`
          : `Thông số chi tiết của ${prodName} được lưu trong hồ sơ kỹ thuật chính thức của ${brand}.`,
        1100
      );
      faq2Q[loc] = clampText(`${brand} áp dụng quy trình kiểm tra chất lượng nào trước khi xuất xưởng?`, 240);
      faq2A[loc] = clampText(
        certsText
          ? `${brand} sở hữu các chứng nhận xác thực (${certsText}) và kiểm định thiết bị trước khi bàn giao.`
          : `${brand} thực hiện kiểm tra mẫu, đối chiếu bản vẽ và nghiệm thu kỹ thuật theo từng công đoạn sản xuất.`,
        1100
      );
      faq3Q[loc] = clampText(`Làm thế nào để gửi bản vẽ kỹ thuật và nhận báo giá từ ${brand}?`, 240);
      faq3A[loc] = clampText(
        dossier.contact.email
          ? `Quý khách có thể gửi yêu cầu qua biểu mẫu liên hệ hoặc email trực tiếp tới ${dossier.contact.email}.`
          : `Vui lòng gửi thông số kỹ thuật và số lượng dự kiến qua biểu mẫu liên hệ trên trang.`,
        1100
      );
    } else {
      faq1Q[loc] = clampText(`What verified specifications should buyers confirm for ${prodName}?`, 240);
      faq1A[loc] = clampText(
        specLine
          ? `Verified specifications on record for ${prodName} include: ${specLine} (source: ${primarySourceRef}).`
          : `Verified specifications for ${prodName} are maintained in the ${brand} engineering dossier and datasheet set.`,
        1100
      );
      faq2Q[loc] = clampText(`How does ${brand} verify manufacturing quality before shipment?`, 240);
      faq2A[loc] = clampText(
        certsText
          ? `${brand} holds verified certifications (${certsText}) and conducts documented pre-shipment verification against technical agreements.`
          : `${brand} follows documented tooling review, sample verification, and pre-shipment inspection checkpoints prior to dispatch.`,
        1100
      );
      faq3Q[loc] = clampText(`How can procurement teams request technical drawings or a quote from ${brand}?`, 240);
      faq3A[loc] = clampText(
        dossier.contact.email
          ? `Submit your specifications through the site contact form or email ${dossier.contact.email} directly with target quantities and drawings.`
          : `Submit your model selection, target quantities, and technical parameters via the site RFQ contact form.`,
        1100
      );
    }
  }

  const faqs: ArticleFaqItem[] = [
    { question: faq1Q, answer: faq1A, sourceRef: primarySourceRef },
    {
      question: faq2Q,
      answer: faq2A,
      sourceRef:
        dossier.trustSignals.certifications.length > 0
          ? "dossier.json#trustSignals.certifications"
          : primarySourceRef,
    },
    {
      question: faq3Q,
      answer: faq3A,
      sourceRef: dossier.contact.email
        ? "dossier.json#contact.email"
        : "dossier.json#contact",
    },
  ];

  const tags = Array.from(
    new Set(
      [
        category,
        dossier.industry ?? "b2b",
        ...relatedProducts.map((p) => p.sku || p.slug).slice(0, 3),
        ...dossier.trustSignals.certifications.slice(0, 2),
      ]
        .map((t) => clampText(t, 40))
        .filter(Boolean)
    )
  ).slice(0, 6);

  const desiredSlug = slugifyTopic(
    title.en || topicText,
    primaryProduct?.slug || layout
  );
  const uniqueSlug = allocateUniqueSlug(desiredSlug, existingArticles);
  const brandDefault = pickLocalized(
    dossier.brandName,
    defLoc,
    defLoc,
    dossier.legalName
  );
  const authorName = clampText(
    session.display_name?.trim() || `${brandDefault} Editorial`,
    80
  );

  return SiteArticleSchema.parse({
    id: randomUUID(),
    slug: uniqueSlug,
    status: "draft",
    layout,
    category: clampText(category, 60),
    tags,
    locales,
    title,
    summary,
    seoTitle,
    seoDescription,
    ...(images.coverImage ? { coverImage: images.coverImage } : {}),
    sections,
    faqs,
    relatedProductSlugs: relatedProducts.map((p) => p.slug).slice(0, 6),
    sourceRefs,
    origin: input.origin ?? "ai-topic",
    ...(input.origin_ref?.trim()
      ? { originRef: clampText(input.origin_ref, 200) }
      : {}),
    readingMinutes: estimateReadingMinutes(sections, faqs, defLoc),
    authorName,
    createdAt: now,
    updatedAt: now,
  });
}

/** 规范化来自 AI 的多语种字典：仅保留站点合法语种、裁剪长度并用确定性兜底补齐缺漏语种。 */
function normalizeLocalizedMap(
  raw: unknown,
  fallback: Record<string, string>,
  locales: string[],
  maxLen: number
): Record<string, string> {
  const result: Record<string, string> = {};
  const src = isRecord(raw) ? raw : {};
  for (const loc of locales) {
    const val = src[loc];
    if (typeof val === "string" && val.trim()) {
      result[loc] = clampText(val, maxLen);
    } else if (fallback[loc]) {
      result[loc] = clampText(fallback[loc], maxLen);
    } else {
      const anyText =
        Object.values(src).find((v): v is string => typeof v === "string" && v.trim().length > 0) ??
        Object.values(fallback)[0] ??
        "Verified Information";
      result[loc] = clampText(anyText, maxLen);
    }
  }
  return result;
}

/** 规范化来自 AI 的多语种列表字段（bullets / tableHeaders）。 */
function normalizeLocalizedStringArray(
  raw: unknown,
  locales: string[],
  maxItems: number,
  maxItemLen: number
): Record<string, string[]> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, string[]> = {};
  let hasAny = false;
  for (const loc of locales) {
    const candidate = raw[loc] ?? Object.values(raw).find(Array.isArray);
    if (!Array.isArray(candidate)) continue;
    const cleaned = candidate
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => clampText(v, maxItemLen))
      .slice(0, maxItems);
    if (cleaned.length > 0) {
      out[loc] = cleaned;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

/** 规范化来自 AI 的多语种表格行字段（tableRows）。 */
function normalizeLocalizedTableRows(
  raw: unknown,
  locales: string[]
): Record<string, string[][]> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, string[][]> = {};
  let hasAny = false;
  for (const loc of locales) {
    const candidate = raw[loc] ?? Object.values(raw).find(Array.isArray);
    if (!Array.isArray(candidate)) continue;
    const rows: string[][] = [];
    for (const row of candidate.slice(0, 12)) {
      if (!Array.isArray(row)) continue;
      const cells = row
        .slice(0, 6)
        .map((cell) => clampText(typeof cell === "string" ? cell : String(cell ?? ""), 200));
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length > 0) {
      out[loc] = rows;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

/** 合并并校验 AI 生成的文章草稿，严格剔除未核验媒体路径并回退补齐任意缺失字段。 */
function mergeAiArticleWithFallback(
  rawAi: unknown,
  fallback: SiteArticle,
  locales: string[],
  verifiedPaths: Set<string>,
  existingArticles: SiteArticle[]
): SiteArticle {
  if (!isRecord(rawAi)) return fallback;

  const layoutParsed = ArticleLayoutEnum.safeParse(rawAi.layout);
  const layout: ArticleLayout = layoutParsed.success
    ? layoutParsed.data
    : fallback.layout;

  const title = normalizeLocalizedMap(rawAi.title, fallback.title, locales, 260);
  const summary = normalizeLocalizedMap(rawAi.summary, fallback.summary, locales, 500);
  const seoTitle = normalizeLocalizedMap(
    rawAi.seoTitle,
    fallback.seoTitle ?? title,
    locales,
    260
  );
  const seoDescription = normalizeLocalizedMap(
    rawAi.seoDescription,
    fallback.seoDescription ?? summary,
    locales,
    320
  );

  const rawCover =
    typeof rawAi.coverImage === "string" ? rawAi.coverImage.trim() : undefined;
  const coverImage =
    rawCover && verifiedPaths.has(rawCover) ? rawCover : fallback.coverImage;

  const parsedSections: ArticleSection[] = [];
  if (Array.isArray(rawAi.sections)) {
    rawAi.sections.slice(0, 8).forEach((entry, idx) => {
      if (!isRecord(entry)) return;
      const kindParsed = ArticleSectionKindEnum.safeParse(entry.kind);
      const kind = kindParsed.success ? kindParsed.data : "prose";
      const fbSec = fallback.sections[idx] ?? fallback.sections[0];
      const id =
        typeof entry.id === "string" && entry.id.trim()
          ? clampText(entry.id.trim().replace(/[^a-zA-Z0-9_-]/g, "-"), 60)
          : `sec-${idx + 1}`;
      const heading = normalizeLocalizedMap(entry.heading, fbSec.heading, locales, 260);
      const body = normalizeLocalizedMap(entry.body, fbSec.body, locales, 4000);
      const bullets = normalizeLocalizedStringArray(entry.bullets, locales, 8, 300);
      const tableHeaders = normalizeLocalizedStringArray(
        entry.tableHeaders,
        locales,
        6,
        100
      );
      const tableRows = normalizeLocalizedTableRows(entry.tableRows, locales);

      const rawImg =
        typeof entry.imagePath === "string" ? entry.imagePath.trim() : undefined;
      const imagePath =
        rawImg && verifiedPaths.has(rawImg)
          ? rawImg
          : kind === "media-callout"
            ? fbSec.imagePath
            : undefined;
      const imageCaption =
        imagePath && isRecord(entry.imageCaption)
          ? normalizeLocalizedMap(
              entry.imageCaption,
              fbSec.imageCaption ?? heading,
              locales,
              260
            )
          : imagePath
            ? fbSec.imageCaption
            : undefined;

      const rawHref =
        typeof entry.ctaHref === "string" ? entry.ctaHref.trim() : undefined;
      const ctaHref =
        rawHref &&
        !rawHref.startsWith("//") &&
        SAFE_INTERNAL_HREF_RE.test(rawHref)
          ? clampText(rawHref, 240)
          : kind === "cta-banner"
            ? "/contact"
            : undefined;
      const ctaLabel =
        ctaHref && isRecord(entry.ctaLabel)
          ? normalizeLocalizedMap(
              entry.ctaLabel,
              fbSec.ctaLabel ?? heading,
              locales,
              260
            )
          : ctaHref
            ? fbSec.ctaLabel
            : undefined;

      parsedSections.push({
        id,
        kind,
        heading,
        body,
        ...(bullets ? { bullets } : {}),
        ...(tableHeaders ? { tableHeaders } : {}),
        ...(tableRows ? { tableRows } : {}),
        ...(imagePath ? { imagePath } : {}),
        ...(imageCaption ? { imageCaption } : {}),
        ...(ctaLabel ? { ctaLabel } : {}),
        ...(ctaHref ? { ctaHref } : {}),
      });
    });
  }

  const sections =
    parsedSections.length >= 3 ? parsedSections : fallback.sections;

  const parsedFaqs: ArticleFaqItem[] = [];
  if (Array.isArray(rawAi.faqs)) {
    rawAi.faqs.slice(0, 6).forEach((entry, idx) => {
      if (!isRecord(entry)) return;
      const fbFaq = fallback.faqs?.[idx] ?? fallback.faqs?.[0];
      if (!fbFaq) return;
      const question = normalizeLocalizedMap(
        entry.question,
        fbFaq.question,
        locales,
        260
      );
      const answer = normalizeLocalizedMap(
        entry.answer,
        fbFaq.answer,
        locales,
        1200
      );
      const sourceRef =
        typeof entry.sourceRef === "string" && entry.sourceRef.trim()
          ? clampText(entry.sourceRef, 200)
          : fbFaq.sourceRef;
      parsedFaqs.push({ question, answer, sourceRef });
    });
  }
  const faqs = parsedFaqs.length >= 2 ? parsedFaqs : fallback.faqs;

  const rawSlug =
    typeof rawAi.slug === "string" && rawAi.slug.trim()
      ? slugifyTopic(rawAi.slug, fallback.slug)
      : fallback.slug;
  const uniqueSlug = allocateUniqueSlug(rawSlug, existingArticles);

  const rawTags = Array.isArray(rawAi.tags)
    ? rawAi.tags
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        .map((t) => clampText(t, 40))
        .slice(0, 8)
    : [];
  const rawCategory =
    typeof rawAi.category === "string" && rawAi.category.trim()
      ? clampText(rawAi.category, 60)
      : fallback.category;

  const rawSourceRefs = Array.isArray(rawAi.sourceRefs)
    ? rawAi.sourceRefs
        .filter((r): r is string => typeof r === "string" && r.trim().length > 0)
        .map((r) => clampText(r, 200))
        .slice(0, 20)
    : [];

  return SiteArticleSchema.parse({
    ...fallback,
    slug: uniqueSlug,
    layout,
    category: rawCategory,
    tags: rawTags.length > 0 ? rawTags : fallback.tags,
    title,
    summary,
    seoTitle,
    seoDescription,
    ...(coverImage ? { coverImage } : {}),
    sections,
    ...(faqs ? { faqs } : {}),
    sourceRefs:
      rawSourceRefs.length > 0
        ? Array.from(new Set([...rawSourceRefs, ...fallback.sourceRefs])).slice(0, 20)
        : fallback.sourceRefs,
    readingMinutes: estimateReadingMinutes(sections, faqs, locales[0] ?? "en"),
  });
}

/** 构造文章对外访问路径元数据。 */
function buildArticleUrls(
  slug: string,
  defaultLocale: string,
  articleSlug: string,
  status: SiteArticle["status"]
): { articles_url: string; article_url?: string } {
  const articles_url = `/sites/${slug}/${defaultLocale}/articles`;
  return status === "published"
    ? { articles_url, article_url: `${articles_url}/${articleSlug}` }
    : { articles_url };
}

/** 查询指定站点的自主文章工作台（文章列表、语种、发布统计与选题建议）。 */
export async function listSiteArticlesWorkspace(
  slug: string,
  session: SessionProfile
): Promise<SiteArticlesWorkspaceResponse> {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const dossier = loadDossier(root, slug);
  const articles = readStoredArticles(root, slug);
  const publishedCount = articles.filter((a) => a.status === "published").length;
  const draftCount = articles.filter((a) => a.status === "draft").length;

  let topics = readTopicsCache(root, slug);
  if (topics.length === 0) {
    const inquiries = readRecentInquiries(root, slug, 10);
    const audit = auditCurrentSiteForTopics(root, slug);
    topics = buildDeterministicTopics(dossier, inquiries, audit, articles);
  }

  return {
    site_slug: slug,
    locales: dossier.locales,
    default_locale: dossier.defaultLocale,
    articles,
    published_count: publishedCount,
    draft_count: draftCount,
    topics,
    can_manage: session.role === "admin",
  };
}

/** 读取单篇文章详情，供编辑抽屉或接口按 ID 查询。 */
export function getSiteArticle(slug: string, articleId: string): SiteArticle {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const articles = readStoredArticles(root, slug);
  const found = articles.find((item) => item.id === articleId);
  if (!found) {
    throw new AdminHttpError(404, "未找到对应的文章");
  }
  return found;
}

const ARTICLE_TOPIC_DEDUPE_MAX_LEN = 200;

export interface SuggestArticleTopicsKernelOptions {
  focus?: string;
  useModel?: boolean;
  excludedKeys?: ReadonlySet<string>;
  beforeModelCall?: () => Promise<void> | void;
}

export interface SuggestArticleTopicsKernelResult {
  topics: ArticleTopicSuggestion[];
  model_called: boolean;
  model_error?: string;
}

/** 计算文章选题的确定性去重键（归一化目标关键词 + 排序去重关联产品，超长时截断并附加 SHA-256 摘要以适配 200 字符上限）。 */
export function computeArticleTopicDedupeKey(
  targetKeyword: string,
  relatedProductSlugs: readonly string[]
): string {
  const normKeyword = targetKeyword
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const sortedSlugs = Array.from(
    new Set(
      relatedProductSlugs
        .map((item) => item.normalize("NFKC").trim().toLowerCase())
        .filter((item) => item.length > 0)
    )
  )
    .sort()
    .join(",");
  const full = `article_topic:${normKeyword}|${sortedSlugs}`;
  if (full.length <= ARTICLE_TOPIC_DEDUPE_MAX_LEN) return full;
  const digest = createHash("sha256").update(full).digest("hex").slice(0, 16);
  return `article_topic:${normKeyword.slice(0, 120)}#${digest}`;
}

/** 无会话依赖的文章选题策划内核：支持仅运行确定性规则、排除已否决去重键，并在过滤后写入选题缓存。 */
export async function suggestArticleTopicsKernel(
  slug: string,
  options?: SuggestArticleTopicsKernelOptions
): Promise<SuggestArticleTopicsKernelResult> {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const dossier = loadDossier(root, slug);
  const existingArticles = readStoredArticles(root, slug);
  const inquiries = readRecentInquiries(root, slug, 15);
  const audit = auditCurrentSiteForTopics(root, slug);
  const focus = options?.focus;
  const useModel = options?.useModel !== false;
  const excludedKeys = options?.excludedKeys;
  const isExcluded = (topic: ArticleTopicSuggestion): boolean =>
    Boolean(
      excludedKeys &&
        excludedKeys.size > 0 &&
        excludedKeys.has(
          computeArticleTopicDedupeKey(
            topic.target_keyword,
            topic.related_product_slugs
          )
        )
    );

  const fallbackTopics = buildDeterministicTopics(
    dossier,
    inquiries,
    audit,
    existingArticles,
    focus
  );

  let finalTopics = fallbackTopics;
  let modelCalled = false;
  let modelError: string | undefined;

  if (useModel && getAgentStatus().configured) {
    let allowed = true;
    if (options?.beforeModelCall) {
      try {
        await options.beforeModelCall();
      } catch (error) {
        allowed = false;
        modelError = error instanceof Error ? error.message : String(error);
      }
    }

    if (allowed) {
      const validProductSlugs = new Set(dossier.products.map((p) => p.slug));
      const briefPayload = {
        brand: dossier.brandName,
        legalName: dossier.legalName,
        industry: dossier.industry ?? "general",
        locales: dossier.locales,
        defaultLocale: dossier.defaultLocale,
        focus: focus?.trim() || null,
        certifications: dossier.trustSignals.certifications.slice(0, 10),
        products: dossier.products.slice(0, 12).map((p) => ({
          slug: p.slug,
          sku: p.sku ?? "",
          name: pickLocalized(p.names, dossier.defaultLocale, dossier.defaultLocale, p.slug),
          specs: p.specs.slice(0, 4).map((s) => `${s.key}=${s.value}${s.unit ?? ""}`),
          applications: p.applications.slice(0, 3),
          faqsCount: p.faqs.length,
        })),
        recentInquiries: inquiries.slice(0, 8).map((inq) => ({
          id: inq.id,
          product: inq.productName ?? inq.sku ?? "",
          requirements: inq.requirements,
        })),
        seoGaps: audit
          ? {
              overallScore: audit.overallScore,
              scores: audit.scores,
              blockers: audit.confirmedBlockers.slice(0, 5).map((b) => b.message),
              recommendations: audit.recommendations.slice(0, 5).map((r) => r.message),
            }
          : null,
        existingTitles: existingArticles
          .slice(0, 20)
          .map((a) => pickLocalized(a.title, dossier.defaultLocale, dossier.defaultLocale)),
      };

      const prompt = [
        "你是 B2B 外贸独立站 SEO/GEO 内容主编，请严格基于下方企业核验档案、真实买家询盘和 SEO 审计缺口，策划 6 条高转化、零幻觉的文章选题。",
        "要求：",
        "1. 只返回符合给定 JSON Schema 的结构，不要输出任何额外解释。",
        "2. 选题语言与站点 defaultLocale 保持一致，切忌空洞营销套话（禁止 world-leading / revolutionary / 行业领先 等虚词）。",
        "3. related_product_slugs 只能填写下方 products 中真实存在的 slug。",
        "4. 覆盖不同排版模式（editorial-guide / case-deep-dive / comparison-brief / product-spotlight）并避免与 existingTitles 重复。",
        JSON.stringify(briefPayload),
      ].join("\n");

      modelCalled = true;
      try {
        const res = await runAgentTask(
          prompt,
          AbortSignal.timeout(45_000),
          TOPICS_JSON_SCHEMA
        );
        const parsedJson = parseJsonFromAgentText(res.text);
        const rawTopics =
          isRecord(parsedJson) && Array.isArray(parsedJson.topics)
            ? parsedJson.topics
            : Array.isArray(parsedJson)
              ? parsedJson
              : [];
        const validated: ArticleTopicSuggestion[] = [];
        const seen = new Set<string>();
        for (const item of rawTopics) {
          if (!isRecord(item)) continue;
          const rawTopicStr =
            typeof item.topic === "string" ? clampText(item.topic, 240) : "";
          if (!rawTopicStr || seen.has(rawTopicStr.toLowerCase())) continue;
          const related = Array.isArray(item.related_product_slugs)
            ? item.related_product_slugs
                .filter(
                  (s): s is string =>
                    typeof s === "string" && validProductSlugs.has(s)
                )
                .slice(0, 6)
            : [];
          const originParsed = ArticleOriginEnum.safeParse(item.origin);
          const layoutParsed = ArticleLayoutEnum.safeParse(item.recommended_layout);
          const candidate = ArticleTopicSuggestionSchema.safeParse({
            id: `topic-${createHash("sha256").update(rawTopicStr).digest("hex").slice(0, 10)}`,
            topic: rawTopicStr,
            angle:
              typeof item.angle === "string" && item.angle.trim()
                ? clampText(item.angle, 400)
                : rawTopicStr,
            target_keyword:
              typeof item.target_keyword === "string" && item.target_keyword.trim()
                ? clampText(item.target_keyword, 160)
                : rawTopicStr.slice(0, 80),
            recommended_layout: layoutParsed.success
              ? layoutParsed.data
              : "editorial-guide",
            category:
              typeof item.category === "string" && item.category.trim()
                ? clampText(item.category, 60)
                : isZhLocale(dossier.defaultLocale)
                  ? "行业洞察"
                  : "Insights",
            related_product_slugs: related,
            origin: originParsed.success ? originParsed.data : "ai-topic",
            ...(typeof item.origin_ref === "string" && item.origin_ref.trim()
              ? { origin_ref: clampText(item.origin_ref, 200) }
              : {}),
            reason:
              typeof item.reason === "string" && item.reason.trim()
                ? clampText(item.reason, 400)
                : "基于站点核验事实与搜索需求策划。",
          });
          if (candidate.success && !isExcluded(candidate.data)) {
            seen.add(rawTopicStr.toLowerCase());
            validated.push(candidate.data);
          }
        }

        if (validated.length > 0) {
          const merged = [...validated];
          for (const fb of fallbackTopics) {
            if (merged.length >= 6) break;
            if (isExcluded(fb)) continue;
            if (!seen.has(fb.topic.toLowerCase())) {
              seen.add(fb.topic.toLowerCase());
              merged.push(fb);
            }
          }
          finalTopics = merged.slice(0, 8);
        }
      } catch (error) {
        modelError = error instanceof Error ? error.message : String(error);
        finalTopics = fallbackTopics;
      }
    }
  }

  const filteredTopics =
    excludedKeys && excludedKeys.size > 0
      ? finalTopics.filter((item) => !isExcluded(item))
      : finalTopics;

  writeTopicsCache(root, slug, filteredTopics, focus);
  return {
    topics: filteredTopics,
    model_called: modelCalled,
    ...(modelError ? { model_error: modelError } : {}),
  };
}

/** 结合企业档案、买家询盘热点与 SEO/GEO 缺口生成 5–8 条高价值 B2B 文章选题，并持久化缓存。 */
export async function suggestArticleTopics(
  slug: string,
  _session: SessionProfile,
  focus?: string
): Promise<ArticleTopicSuggestion[]> {
  const result = await suggestArticleTopicsKernel(slug, {
    focus,
    useModel: true,
  });
  return result.topics;
}

/** 按主题、企业核验档案与已核验媒体池生成自主排版的多语种草稿文章，并原子落盘。 */
export async function generateSiteArticle(
  slug: string,
  session: SessionProfile,
  input: ArticleGenerateRequest
): Promise<SiteArticle> {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const dossier = loadDossier(root, slug);
  const locales = validLocalesOf(dossier);
  const verifiedMedia = await listVerifiedSiteMedia(root, slug);
  const verifiedPaths = await listVerifiedSiteMediaPaths(root, slug);
  const existingSnapshot = readStoredArticles(root, slug);
  const relatedProducts = resolveRelatedProducts(
    dossier,
    input.related_product_slugs,
    input.topic,
    input.angle
  );
  const targetLayout =
    input.layout ?? inferArticleLayout(input.topic, input.angle, relatedProducts);

  const deterministicFallback = buildDeterministicArticle({
    dossier,
    input,
    layout: targetLayout,
    relatedProducts,
    verifiedMedia,
    verifiedPaths,
    existingArticles: existingSnapshot,
    session,
  });

  let generatedArticle = deterministicFallback;

  if (getAgentStatus().configured) {
    const factBundle = {
      topic: input.topic,
      angle: input.angle ?? "",
      requestedLayout: input.layout ?? targetLayout,
      requestedCategory: input.category ?? deterministicFallback.category,
      locales,
      defaultLocale: dossier.defaultLocale,
      brandName: dossier.brandName,
      legalName: dossier.legalName,
      industry: dossier.industry ?? "general",
      contactEmail: dossier.contact.email,
      certifications: dossier.trustSignals.certifications,
      factoryMetrics: dossier.trustSignals.factoryMetrics.slice(0, 6),
      processSteps: (dossier.processSteps ?? []).slice(0, 5),
      verifiedMedia: verifiedMedia.slice(0, 12).map((m) => ({
        path: m.path,
        role: m.source_role,
        label: m.label,
        related_sku: m.related_sku ?? "",
      })),
      relatedProducts: relatedProducts.map((p) => ({
        slug: p.slug,
        sku: p.sku ?? "",
        names: p.names,
        summaries: p.summaries,
        specs: p.specs.slice(0, 8),
        applications: p.applications,
      })),
    };

    const prompt = [
      "你是 B2B 独立站资深技术主编与排版设计师，请根据下方企业单一事实源，自主设计文章排版并撰写覆盖全部 locales 的结构化文章 JSON。",
      "硬性规范：",
      "1. 严禁编造任何未出现在事实源中的参数、认证、客户或案例；严禁营销空话（禁止 world-leading / revolutionary / 行业领先 等）。",
      "2. 仅允许从 verifiedMedia[].path 中挑选 coverImage 与 section.imagePath；若无合适图片则省略。",
      "3. 生成 4-5 个结构化 sections，须组合使用 prose、key-takeaways、comparison-table、media-callout、cta-banner；ctaHref 只能为 /contact 或站内相对路径。",
      "4. 生成 2-3 条带真实 sourceRef 的 faqs；所有标题/正文/要点/表格/问答均须覆盖全部 locales 键。",
      "5. 只输出单个 JSON 对象，包含字段：slug, layout, category, tags, title, summary, seoTitle, seoDescription, coverImage, sections, faqs, sourceRefs。",
      JSON.stringify(factBundle),
    ].join("\n");

    try {
      const res = await runAgentTask(prompt, AbortSignal.timeout(60_000));
      const parsedJson = parseJsonFromAgentText(res.text);
      generatedArticle = mergeAiArticleWithFallback(
        parsedJson,
        deterministicFallback,
        locales,
        verifiedPaths,
        existingSnapshot
      );
    } catch {
      generatedArticle = deterministicFallback;
    }
  }

  // 在站点写锁内重新读取最新文章列表，确保 slug 唯一并原子落盘为草稿。
  return withSiteJobLock(slug, "facts", session.username, async () => {
    const latest = readStoredArticles(root, slug);
    const uniqueSlug = allocateUniqueSlug(generatedArticle.slug, latest);
    const persisted = SiteArticleSchema.parse({
      ...generatedArticle,
      slug: uniqueSlug,
      status: "draft",
    });
    writeStoredArticles(root, slug, [persisted, ...latest]);
    return persisted;
  });
}

/** 手工创建单篇文章草稿（严格校验站内核验媒体白名单与 slug 唯一性）。 */
export async function createSiteArticle(
  slug: string,
  session: SessionProfile,
  rawArticle: ArticleCreateRequest["article"]
): Promise<ArticleMutationResponse> {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  return withSiteJobLock(slug, "facts", session.username, async () => {
    const dossier = loadDossier(root, slug);
    const verifiedPaths = await listVerifiedSiteMediaPaths(root, slug);
    assertVerifiedArticleMedia(
      rawArticle.coverImage,
      rawArticle.sections,
      verifiedPaths
    );

    const existing = readStoredArticles(root, slug);
    if (
      existing.some(
        (item) => item.slug.toLowerCase() === rawArticle.slug.toLowerCase()
      )
    ) {
      throw new AdminHttpError(409, `文章路径标识 "${rawArticle.slug}" 已存在`);
    }

    const now = new Date().toISOString();
    const status = rawArticle.status ?? "draft";
    const locales =
      rawArticle.locales && rawArticle.locales.length > 0
        ? rawArticle.locales
        : validLocalesOf(dossier);

    const article = SiteArticleSchema.parse({
      ...rawArticle,
      id: rawArticle.id?.trim() || randomUUID(),
      status,
      tags: rawArticle.tags ?? [],
      locales,
      relatedProductSlugs: rawArticle.relatedProductSlugs ?? [],
      sourceRefs:
        rawArticle.sourceRefs && rawArticle.sourceRefs.length > 0
          ? rawArticle.sourceRefs
          : ["dossier.json"],
      origin: rawArticle.origin ?? "manual",
      readingMinutes:
        rawArticle.readingMinutes ??
        estimateReadingMinutes(
          rawArticle.sections,
          rawArticle.faqs,
          dossier.defaultLocale
        ),
      authorName: clampText(
        rawArticle.authorName?.trim() ||
          session.display_name?.trim() ||
          session.username,
        80
      ),
      createdAt: rawArticle.createdAt?.trim() || now,
      updatedAt: now,
      ...(status === "published"
        ? { publishedAt: rawArticle.publishedAt?.trim() || now }
        : {}),
    });

    writeStoredArticles(root, slug, [article, ...existing]);

    if (article.status === "published") {
      const repub = await republishLiveContentRelease(root, slug, {
        kind: "article",
        actor: session.username,
        summary: `发布文章：${pickLocalized(article.title, dossier.defaultLocale, dossier.defaultLocale, article.slug)}`,
        entityIds: [article.id],
      });
      return {
        article,
        live_updated: repub.live_updated,
        ...(repub.published_release_id
          ? { published_release_id: repub.published_release_id }
          : {}),
        ...buildArticleUrls(slug, dossier.defaultLocale, article.slug, article.status),
      };
    }

    return {
      article,
      live_updated: false,
      ...buildArticleUrls(slug, dossier.defaultLocale, article.slug, article.status),
    };
  });
}

/** 更新指定文章内容与排版；若文章处于已发布状态，在站点写锁内自动热发布同步线上版本。 */
export async function updateSiteArticle(
  slug: string,
  articleId: string,
  patch: ArticleUpdateRequest,
  session: SessionProfile
): Promise<ArticleMutationResponse> {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  return withSiteJobLock(slug, "facts", session.username, async () => {
    const dossier = loadDossier(root, slug);
    const articles = readStoredArticles(root, slug);
    const index = articles.findIndex((item) => item.id === articleId);
    if (index < 0) {
      throw new AdminHttpError(404, "未找到对应的文章");
    }

    const verifiedPaths = await listVerifiedSiteMediaPaths(root, slug);
    assertVerifiedArticleMedia(patch.coverImage, patch.sections, verifiedPaths);

    const current = articles[index];
    if (
      patch.slug &&
      patch.slug.toLowerCase() !== current.slug.toLowerCase() &&
      articles.some(
        (item) =>
          item.id !== articleId &&
          item.slug.toLowerCase() === patch.slug!.toLowerCase()
      )
    ) {
      throw new AdminHttpError(409, `文章路径标识 "${patch.slug}" 已存在`);
    }

    const nextSections = patch.sections ?? current.sections;
    const nextFaqs = patch.faqs ?? current.faqs;
    const nextReadingMinutes =
      patch.readingMinutes ??
      (patch.sections || patch.faqs
        ? estimateReadingMinutes(nextSections, nextFaqs, dossier.defaultLocale)
        : current.readingMinutes);

    // 若编辑了标题/摘要但未显式修改 SEO 元信息，且原 SEO 字段系由旧标题/旧摘要自动派生，则自动保持同步。
    let syncedSeoTitle = patch.seoTitle;
    if (patch.title !== undefined && patch.seoTitle === undefined && current.seoTitle) {
      const nextSeoTitle: Record<string, string> = { ...current.seoTitle };
      let changed = false;
      for (const [loc, newTitle] of Object.entries(patch.title)) {
        const oldTitle = current.title[loc]?.trim();
        const oldSeo = current.seoTitle[loc]?.trim();
        if (oldSeo && oldTitle && oldSeo.startsWith(oldTitle)) {
          const suffix = oldSeo.slice(oldTitle.length);
          nextSeoTitle[loc] = clampText(`${newTitle}${suffix}`, 260);
          changed = true;
        }
      }
      if (changed) syncedSeoTitle = nextSeoTitle;
    }

    let syncedSeoDescription = patch.seoDescription;
    if (
      patch.summary !== undefined &&
      patch.seoDescription === undefined &&
      current.seoDescription
    ) {
      const nextSeoDesc: Record<string, string> = { ...current.seoDescription };
      let changed = false;
      for (const [loc, newSummary] of Object.entries(patch.summary)) {
        const oldSummary = current.summary[loc]?.trim();
        const oldSeoDesc = current.seoDescription[loc]?.trim();
        if (
          oldSeoDesc &&
          oldSummary &&
          oldSeoDesc === clampText(oldSummary, 300)
        ) {
          nextSeoDesc[loc] = clampText(newSummary, 300);
          changed = true;
        }
      }
      if (changed) syncedSeoDescription = nextSeoDesc;
    }

    const updated = SiteArticleSchema.parse({
      ...current,
      ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
      ...(patch.layout !== undefined ? { layout: patch.layout } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
      ...(patch.locales !== undefined ? { locales: patch.locales } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
      ...(syncedSeoTitle !== undefined ? { seoTitle: syncedSeoTitle } : {}),
      ...(syncedSeoDescription !== undefined
        ? { seoDescription: syncedSeoDescription }
        : {}),
      ...(patch.coverImage !== undefined ? { coverImage: patch.coverImage } : {}),
      ...(patch.sections !== undefined ? { sections: patch.sections } : {}),
      ...(patch.faqs !== undefined ? { faqs: patch.faqs } : {}),
      ...(patch.relatedProductSlugs !== undefined
        ? { relatedProductSlugs: patch.relatedProductSlugs }
        : {}),
      ...(patch.sourceRefs !== undefined ? { sourceRefs: patch.sourceRefs } : {}),
      ...(patch.origin !== undefined ? { origin: patch.origin } : {}),
      ...(patch.originRef !== undefined ? { originRef: patch.originRef } : {}),
      ...(patch.authorName !== undefined ? { authorName: patch.authorName } : {}),
      readingMinutes: nextReadingMinutes,
      updatedAt: new Date().toISOString(),
    });

    articles[index] = updated;
    writeStoredArticles(root, slug, articles);

    if (updated.status === "published") {
      const repub = await republishLiveContentRelease(root, slug, {
        kind: "article",
        actor: session.username,
        summary: `更新已发布文章：${pickLocalized(updated.title, dossier.defaultLocale, dossier.defaultLocale, updated.slug)}`,
        entityIds: [updated.id],
      });
      return {
        article: updated,
        live_updated: repub.live_updated,
        ...(repub.published_release_id
          ? { published_release_id: repub.published_release_id }
          : {}),
        ...buildArticleUrls(slug, dossier.defaultLocale, updated.slug, updated.status),
      };
    }

    return {
      article: updated,
      live_updated: false,
      ...buildArticleUrls(slug, dossier.defaultLocale, updated.slug, updated.status),
    };
  });
}

/** 删除指定文章；若删除的是已发布文章，自动重编并同步更新线上正式版本。 */
export async function deleteSiteArticle(
  slug: string,
  articleId: string,
  session: SessionProfile
): Promise<{
  deleted: true;
  id: string;
  live_updated: boolean;
  published_release_id?: string;
}> {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  return withSiteJobLock(slug, "facts", session.username, async () => {
    const articles = readStoredArticles(root, slug);
    const index = articles.findIndex((item) => item.id === articleId);
    if (index < 0) {
      throw new AdminHttpError(404, "未找到对应的文章");
    }

    const removed = articles[index];
    const remaining = articles.filter((item) => item.id !== articleId);
    writeStoredArticles(root, slug, remaining);

    if (removed.status === "published") {
      const repub = await republishLiveContentRelease(root, slug, {
        kind: "article",
        actor: session.username,
        summary: `删除已发布文章：${removed.slug}`,
        entityIds: [removed.id],
      });
      return {
        deleted: true,
        id: articleId,
        live_updated: repub.live_updated,
        ...(repub.published_release_id
          ? { published_release_id: repub.published_release_id }
          : {}),
      };
    }

    return {
      deleted: true,
      id: articleId,
      live_updated: false,
    };
  });
}

/** 切换文章发布状态（publish / unpublish / archive），发布或下线时自动热发布同步线上独立站。 */
export async function transitionSiteArticleStatus(
  slug: string,
  articleId: string,
  action: "publish" | "unpublish" | "archive",
  session: SessionProfile
): Promise<ArticleMutationResponse> {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  return withSiteJobLock(slug, "facts", session.username, async () => {
    const dossier = loadDossier(root, slug);
    const articles = readStoredArticles(root, slug);
    const index = articles.findIndex((item) => item.id === articleId);
    if (index < 0) {
      throw new AdminHttpError(404, "未找到对应的文章");
    }

    const current = articles[index];
    const nextStatus: SiteArticle["status"] =
      action === "publish"
        ? "published"
        : action === "unpublish"
          ? "draft"
          : "archived";

    if (nextStatus === "published") {
      const verifiedPaths = await listVerifiedSiteMediaPaths(root, slug);
      assertVerifiedArticleMedia(current.coverImage, current.sections, verifiedPaths);
    }

    const now = new Date().toISOString();
    const updated = SiteArticleSchema.parse({
      ...current,
      status: nextStatus,
      updatedAt: now,
      ...(nextStatus === "published"
        ? { publishedAt: current.publishedAt ?? now }
        : {}),
    });

    articles[index] = updated;
    writeStoredArticles(root, slug, articles);

    const wasPublished = current.status === "published";
    const isNowPublished = updated.status === "published";
    const shouldRepublish = wasPublished || isNowPublished;

    if (shouldRepublish) {
      const actionLabel =
        action === "publish" ? "发布" : action === "unpublish" ? "下线" : "归档";
      const repub = await republishLiveContentRelease(root, slug, {
        kind: "article",
        actor: session.username,
        summary: `${actionLabel}文章：${pickLocalized(updated.title, dossier.defaultLocale, dossier.defaultLocale, updated.slug)}`,
        entityIds: [updated.id],
      });
      return {
        article: updated,
        live_updated: repub.live_updated,
        ...(repub.published_release_id
          ? { published_release_id: repub.published_release_id }
          : {}),
        ...buildArticleUrls(slug, dossier.defaultLocale, updated.slug, updated.status),
      };
    }

    return {
      article: updated,
      live_updated: false,
      ...buildArticleUrls(slug, dossier.defaultLocale, updated.slug, updated.status),
    };
  });
}
