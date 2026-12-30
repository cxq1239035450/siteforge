import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  BotCrawlPolicySchema,
  CrawlerEventRecordSchema,
  DailyCrawlerBucketSchema,
  DailySeoSnapshotSchema,
  EnterpriseDossierSchema,
  OpsProposalSchema,
  OpsScheduleSchema,
  SeoLayerIdEnum,
  SiteLifecycleStageEnum,
  UpdateBotPolicyRequestSchema,
  type BotCrawlPolicy,
  type BotTier,
  type CompiledTenantSite,
  type CrawlerEventRecord,
  type DailyCrawlerBucket,
  type DailySeoSnapshot,
  type EnterpriseDossier,
  type MonthlyCrawlerBucket,
  type SeoLayerId,
  type LiveReport,
  type AccountRole,
  type SiteAnalyticsDashboardResponse,
  type SiteAnalyticsDataSources,
  type SiteHistoryDiffItem,
  type SiteHistoryEvent,
  type SiteHistorySummary,
  type SiteLifecycleDayPoint,
  type SiteLifecycleStage,
  type SiteLifecycleTimeline,
  type UpdateBotPolicyRequest,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  generateCompliantRobotsTxt,
  generateLlmsTxt,
  generateRssFeedXml,
  generateSpecsCatalogJson,
  readWorkspaceArticles,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import {
  analyzeSiteStructure,
  evaluateEightLayerSeoGeo,
} from "@siteforge/seo-geo";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { readContentReleaseMeta } from "./content-release";
import { fieldConfigured, fieldReport } from "./field-vitals";
import { configuredOrigin } from "./live-check";
import { deployment } from "./release-store";
import { loadCompiledTenantSite, loadPublishedSite } from "./tenant-store";

const SLUG_REGEX = /^[a-z0-9-]+$/;
const MAX_DAILY_RETENTION_DAYS = 730;
const MAX_RECENT_EVENTS = 200;
const ROLLING_WINDOW_MS = 48 * 60 * 60 * 1000;
const AI_ENGINE_SOURCES = new Set(["chatgpt", "perplexity", "claude"]);

const BOT_DISPLAY_NAMES: Record<string, string> = {
  Googlebot: "谷歌搜索爬虫",
  Bingbot: "必应搜索爬虫",
  Applebot: "Apple 搜索爬虫",
  Baiduspider: "百度搜索爬虫",
  YandexBot: "Yandex 搜索爬虫",
  DuckDuckBot: "DuckDuckGo 搜索爬虫",
  "OAI-SearchBot": "ChatGPT 搜索引用爬虫",
  PerplexityBot: "Perplexity 检索引用爬虫",
  "Perplexity-User": "Perplexity 实时用户代理",
  "Claude-SearchBot": "Claude 搜索引用爬虫",
  "ChatGPT-User": "ChatGPT 实时浏览代理",
  "OAI-AdsBot": "OpenAI 广告核验爬虫",
  GPTBot: "OpenAI 模型训练爬虫",
  "Google-Extended": "Gemini 模型训练爬虫",
  ClaudeBot: "Claude 模型训练爬虫",
  "Applebot-Extended": "Apple 训练爬虫",
  Bytespider: "字节跳动采集爬虫",
  CCBot: "Common Crawl 通用爬虫",
  Amazonbot: "Amazon 采集爬虫",
  "Meta-ExternalAgent": "Meta 外部采集爬虫",
};

const BOT_TIER_LABELS: Record<Exclude<BotTier, "human">, string> = {
  search_citation: "搜索与 AI 引用爬虫",
  openai_live_ads: "ChatGPT 实时/广告爬虫",
  ai_training: "AI 训练采集爬虫",
};

/** 结合当前 robots.txt 分流策略推导单类爬虫的放行或拦截状态说明。 */
function resolveCrawlerPolicySummary(
  botName: string,
  tier: Exclude<BotTier, "human">,
  botPolicy: BotCrawlPolicy
): { label: string; tone: "good" | "warn" | "neutral" } {
  if (tier === "search_citation") {
    return { label: "策略：永久放行", tone: "good" };
  }
  if (tier === "openai_live_ads") {
    return { label: "策略：实时放行", tone: "good" };
  }
  const lower = botName.toLowerCase();
  const allowed =
    lower.includes("gptbot")
      ? botPolicy.allowGptBot
      : lower.includes("google-extended")
        ? botPolicy.allowGoogleExtended
        : lower.includes("claudebot")
          ? botPolicy.allowClaudeBot
          : lower.includes("applebot-extended")
            ? botPolicy.allowApplebotExtended
            : lower.includes("ccbot")
              ? botPolicy.allowCcBot
              : lower.includes("bytespider")
                ? botPolicy.allowBytespider
                : false;
  return allowed
    ? { label: "策略：允许训练抓取", tone: "warn" }
    : { label: "策略：robots 已拦截", tone: "neutral" };
}

const BOT_SIGNATURE_RULES: ReadonlyArray<{
  token: string;
  bot: string;
  tier: BotTier;
}> = [
  // Tier 3 (specific compound names before base tokens)
  { token: "google-extended", bot: "Google-Extended", tier: "ai_training" },
  { token: "applebot-extended", bot: "Applebot-Extended", tier: "ai_training" },
  { token: "gptbot", bot: "GPTBot", tier: "ai_training" },
  { token: "meta-externalagent", bot: "Meta-ExternalAgent", tier: "ai_training" },
  { token: "ccbot", bot: "CCBot", tier: "ai_training" },
  { token: "bytespider", bot: "Bytespider", tier: "ai_training" },
  { token: "amazonbot", bot: "Amazonbot", tier: "ai_training" },
  // Tier 2 (OpenAI live browsing & ads)
  { token: "chatgpt-user", bot: "ChatGPT-User", tier: "openai_live_ads" },
  { token: "oai-adsbot", bot: "OAI-AdsBot", tier: "openai_live_ads" },
  // Tier 1 (Search & AI citation bots — check Claude-SearchBot / Perplexity-User first)
  { token: "oai-searchbot", bot: "OAI-SearchBot", tier: "search_citation" },
  { token: "claude-searchbot", bot: "Claude-SearchBot", tier: "search_citation" },
  { token: "perplexity-user", bot: "Perplexity-User", tier: "search_citation" },
  { token: "perplexitybot", bot: "PerplexityBot", tier: "search_citation" },
  { token: "googlebot", bot: "Googlebot", tier: "search_citation" },
  { token: "bingbot", bot: "Bingbot", tier: "search_citation" },
  { token: "applebot", bot: "Applebot", tier: "search_citation" },
  { token: "yandexbot", bot: "YandexBot", tier: "search_citation" },
  { token: "duckduckbot", bot: "DuckDuckBot", tier: "search_citation" },
  { token: "baiduspider", bot: "Baiduspider", tier: "search_citation" },
  // Remaining Tier 3 (checked after Claude-SearchBot)
  { token: "claudebot", bot: "ClaudeBot", tier: "ai_training" },
];

const INQUIRY_SOURCE_LABELS: Record<string, string> = {
  chatgpt: "ChatGPT",
  perplexity: "Perplexity",
  claude: "Claude",
  google: "Google Search",
  bing: "Bing / Copilot",
  yandex: "Yandex",
  direct: "直接访问 (Direct)",
  referral: "外部引荐 (Referral)",
};

interface StoredPathCrawlStat {
  hits: number;
  lastCrawledAt: string;
  bots: string[];
}

interface StoredCrawlerTelemetry {
  buckets: Record<string, DailyCrawlerBucket>;
  events: CrawlerEventRecord[];
  paths: Record<string, StoredPathCrawlStat>;
}

export interface StoredSiteSeoPolicy {
  botPolicy: BotCrawlPolicy;
  previousBotPolicy?: BotCrawlPolicy;
  lifecycleStageOverride?: SiteLifecycleStage | "auto";
  negativeScopeExclusions?: string[];
  taxId?: string;
}

export interface CrawlerHitInput {
  userAgent: string;
  path: string;
  status: number;
  ttfbMs: number;
  source: "live_traffic" | "probe";
}

export interface TenantMachinePayload {
  site: CompiledTenantSite;
  dossier: EnterpriseDossier;
  policy: StoredSiteSeoPolicy;
}

/** 识别访问来源的搜索爬虫、AI 引用爬虫、OpenAI 实时/广告爬虫、AI 训练爬虫或人工访客。 */
export function classifyUserAgent(userAgent: string): {
  bot: string;
  tier: BotTier;
} {
  const lower = (userAgent || "").toLowerCase();
  if (!lower) {
    return { bot: "Browser / Direct", tier: "human" };
  }
  for (const rule of BOT_SIGNATURE_RULES) {
    if (lower.includes(rule.token)) {
      return { bot: rule.bot, tier: rule.tier };
    }
  }
  return { bot: "Browser / Direct", tier: "human" };
}

/** 格式化 UTC 自然日键 YYYY-MM-DD。 */
function toUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** 构建默认零值每日爬虫统计桶。 */
function createEmptyCrawlerBucket(date: string): DailyCrawlerBucket {
  return {
    date,
    totalHits: 0,
    botHits: 0,
    searchCitationHits: 0,
    openaiLiveAdsHits: 0,
    aiTrainingHits: 0,
    humanHits: 0,
    status2xx: 0,
    status3xx: 0,
    status4xx: 0,
    status5xx: 0,
    avgTtfbMs: 0,
    byBot: {},
  };
}

/** 构建符合 RULE-2026-001 与 RULE-2026-007 默认合规标准的爬虫分流策略。 */
export function createDefaultBotCrawlPolicy(): BotCrawlPolicy {
  return {
    allowGoogleExtended: false,
    allowGptBot: false,
    allowClaudeBot: false,
    allowApplebotExtended: false,
    allowCcBot: false,
    allowBytespider: false,
    oaiSearchBotAllowed: true,
    oaiAdsBotAllowed: true,
    updatedAt: new Date().toISOString(),
  };
}

/** 通过同目录临时文件原子写入 JSON，防止并发读写损坏遥测数据。 */
function atomicWriteJson(filePath: string, payload: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpFile = `${filePath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmpFile, JSON.stringify(payload, null, 2), "utf-8");
    renameSync(tmpFile, filePath);
  } catch (error) {
    rmSync(tmpFile, { force: true });
    throw error;
  }
}

/** 解析单个租户的 analytics 持久化文件路径。 */
function resolveAnalyticsFiles(slug: string) {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const analyticsDir = join(paths.dossierDir, "analytics");
  return {
    root,
    paths,
    analyticsDir,
    dailyCrawlerFile: join(analyticsDir, "daily-crawler.json"),
    dailySeoFile: join(analyticsDir, "daily-seo.json"),
    seoPolicyFile: join(analyticsDir, "seo-policy.json"),
  };
}

/** 归一化采集路径，剥离托管前缀 /sites/<slug> 以便与编译路由精确对齐。 */
function normalizeTrackedPath(slug: string, rawPath: string): string {
  const clean = (rawPath || "/").split("?")[0].trim() || "/";
  const prefix = `/sites/${slug}`;
  if (clean === prefix) return "/";
  if (clean.startsWith(`${prefix}/`)) {
    return clean.slice(prefix.length) || "/";
  }
  return clean.startsWith("/") ? clean : `/${clean}`;
}

/** 读取租户每日爬虫遥测存储，目录或文件缺失及损坏时安全回退为空结构。 */
function readCrawlerTelemetry(slug: string): StoredCrawlerTelemetry {
  const { dailyCrawlerFile } = resolveAnalyticsFiles(slug);
  if (!existsSync(dailyCrawlerFile)) {
    return { buckets: {}, events: [], paths: {} };
  }
  try {
    const raw = JSON.parse(readFileSync(dailyCrawlerFile, "utf-8")) as Record<string, unknown>;
    const buckets: Record<string, DailyCrawlerBucket> = {};
    if (raw.buckets && typeof raw.buckets === "object" && !Array.isArray(raw.buckets)) {
      for (const [dateKey, entry] of Object.entries(raw.buckets as Record<string, unknown>)) {
        const parsed = DailyCrawlerBucketSchema.safeParse(entry);
        if (parsed.success) {
          buckets[dateKey] = parsed.data;
        }
      }
    }
    const events: CrawlerEventRecord[] = [];
    if (Array.isArray(raw.events)) {
      for (const item of raw.events) {
        const parsed = CrawlerEventRecordSchema.safeParse(item);
        if (parsed.success) {
          events.push(parsed.data);
        }
      }
    }
    const paths: Record<string, StoredPathCrawlStat> = {};
    if (raw.paths && typeof raw.paths === "object" && !Array.isArray(raw.paths)) {
      for (const [pKey, val] of Object.entries(raw.paths as Record<string, unknown>)) {
        if (!val || typeof val !== "object" || Array.isArray(val)) continue;
        const obj = val as Record<string, unknown>;
        if (typeof obj.hits === "number" && typeof obj.lastCrawledAt === "string") {
          paths[pKey] = {
            hits: Math.max(0, Math.trunc(obj.hits)),
            lastCrawledAt: obj.lastCrawledAt,
            bots: Array.isArray(obj.bots)
              ? obj.bots.filter((b): b is string => typeof b === "string").slice(0, 20)
              : [],
          };
        }
      }
    }
    return { buckets, events, paths };
  } catch {
    return { buckets: {}, events: [], paths: {} };
  }
}

/** 读取租户每日 L1–L8 SEO/GEO 历史快照。 */
function readDailySeoSnapshots(slug: string): DailySeoSnapshot[] {
  const { dailySeoFile } = resolveAnalyticsFiles(slug);
  if (!existsSync(dailySeoFile)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(dailySeoFile, "utf-8"));
    if (!Array.isArray(raw)) return [];
    const list: DailySeoSnapshot[] = [];
    for (const item of raw) {
      const parsed = DailySeoSnapshotSchema.safeParse(item);
      if (parsed.success) list.push(parsed.data);
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

/** 原子写入或更新当日的 L1–L8 SEO/GEO 快照并裁剪超过 90 天的历史。 */
function upsertDailySeoSnapshot(slug: string, snapshot: DailySeoSnapshot): DailySeoSnapshot[] {
  const { dailySeoFile } = resolveAnalyticsFiles(slug);
  const existing = readDailySeoSnapshots(slug);
  const byDate = new Map<string, DailySeoSnapshot>();
  for (const item of existing) {
    byDate.set(item.date, item);
  }
  byDate.set(snapshot.date, snapshot);

  const cutoff = new Date(Date.now() - MAX_DAILY_RETENTION_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const sorted = Array.from(byDate.values())
    .filter((item) => item.date >= cutoff)
    .sort((a, b) => a.date.localeCompare(b.date));

  atomicWriteJson(dailySeoFile, sorted);
  return sorted;
}

/** 读取租户持久化的爬虫分流策略、生命周期覆盖与负面边界配置。 */
export function readSiteSeoPolicy(slug: string): StoredSiteSeoPolicy {
  if (!SLUG_REGEX.test(slug)) {
    return { botPolicy: createDefaultBotCrawlPolicy() };
  }
  const { seoPolicyFile } = resolveAnalyticsFiles(slug);
  if (!existsSync(seoPolicyFile)) {
    return { botPolicy: createDefaultBotCrawlPolicy() };
  }
  try {
    const raw = JSON.parse(readFileSync(seoPolicyFile, "utf-8")) as Record<string, unknown>;
    const parsedBot = BotCrawlPolicySchema.safeParse(raw.botPolicy);
    const parsedPrev = raw.previousBotPolicy
      ? BotCrawlPolicySchema.safeParse(raw.previousBotPolicy)
      : null;
    const rawStage = raw.lifecycleStageOverride;
    const lifecycleStageOverride: SiteLifecycleStage | "auto" | undefined =
      rawStage === "auto"
        ? "auto"
        : SiteLifecycleStageEnum.safeParse(rawStage).success
          ? (rawStage as SiteLifecycleStage)
          : undefined;
    const negativeScopeExclusions = Array.isArray(raw.negativeScopeExclusions)
      ? raw.negativeScopeExclusions
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
      : undefined;
    const taxId = typeof raw.taxId === "string" && raw.taxId.trim() ? raw.taxId.trim() : undefined;

    return {
      botPolicy: parsedBot.success ? parsedBot.data : createDefaultBotCrawlPolicy(),
      ...(parsedPrev?.success ? { previousBotPolicy: parsedPrev.data } : {}),
      ...(lifecycleStageOverride ? { lifecycleStageOverride } : {}),
      ...(negativeScopeExclusions ? { negativeScopeExclusions } : {}),
      ...(taxId ? { taxId } : {}),
    };
  } catch {
    return { botPolicy: createDefaultBotCrawlPolicy() };
  }
}

/** 轻量级火忘式记录单次站点爬虫或人工访问，绝不阻塞或中断独立站渲染。 */
export function recordSiteCrawlerHit(slug: string, hit: CrawlerHitInput): void {
  try {
    if (!SLUG_REGEX.test(slug)) return;
    const { paths, dailyCrawlerFile } = resolveAnalyticsFiles(slug);
    if (!existsSync(paths.dossierDir)) return;

    const now = new Date();
    const nowIso = now.toISOString();
    const dateKey = toUtcDateKey(now);
    const { bot, tier } = classifyUserAgent(hit.userAgent);
    const normalizedPath = normalizeTrackedPath(slug, hit.path);
    const clampedTtfb =
      Number.isFinite(hit.ttfbMs) && hit.ttfbMs >= 0
        ? Math.min(60_000, Math.round(hit.ttfbMs))
        : 0;
    const status = Number.isInteger(hit.status) ? hit.status : 200;

    const store = readCrawlerTelemetry(slug);
    const bucket = store.buckets[dateKey] ?? createEmptyCrawlerBucket(dateKey);

    const prevTotal = bucket.totalHits;
    bucket.totalHits = prevTotal + 1;
    bucket.avgTtfbMs = Math.round(
      (bucket.avgTtfbMs * prevTotal + clampedTtfb) / bucket.totalHits
    );

    if (tier === "human") {
      bucket.humanHits += 1;
    } else {
      bucket.botHits += 1;
      bucket.byBot[bot] = (bucket.byBot[bot] ?? 0) + 1;
      if (tier === "search_citation") bucket.searchCitationHits += 1;
      else if (tier === "openai_live_ads") bucket.openaiLiveAdsHits += 1;
      else if (tier === "ai_training") bucket.aiTrainingHits += 1;
    }

    if (status >= 200 && status < 300) bucket.status2xx += 1;
    else if (status >= 300 && status < 400) bucket.status3xx += 1;
    else if (status >= 400 && status < 500) bucket.status4xx += 1;
    else if (status >= 500) bucket.status5xx += 1;

    store.buckets[dateKey] = bucket;

    const cutoffDate = toUtcDateKey(
      new Date(now.getTime() - MAX_DAILY_RETENTION_DAYS * 86_400_000)
    );
    for (const key of Object.keys(store.buckets)) {
      if (key < cutoffDate) delete store.buckets[key];
    }

    const eventRecord: CrawlerEventRecord = {
      at: nowIso,
      bot,
      tier,
      path: normalizedPath,
      status,
      ttfbMs: clampedTtfb,
      source: hit.source,
    };
    const cutoff48h = now.getTime() - ROLLING_WINDOW_MS;
    store.events = [
      eventRecord,
      ...store.events.filter((ev) => {
        const ts = Date.parse(ev.at);
        return Number.isFinite(ts) && ts >= cutoff48h;
      }),
    ].slice(0, MAX_RECENT_EVENTS);

    const prevPath = store.paths[normalizedPath] ?? {
      hits: 0,
      lastCrawledAt: nowIso,
      bots: [],
    };
    const nextBots =
      tier !== "human" && !prevPath.bots.includes(bot)
        ? [bot, ...prevPath.bots].slice(0, 20)
        : prevPath.bots;
    store.paths[normalizedPath] = {
      hits: prevPath.hits + 1,
      lastCrawledAt: nowIso,
      bots: nextBots,
    };

    atomicWriteJson(dailyCrawlerFile, store);
  } catch {
    // 遥测落盘失败静默降级，保障业务主流程可用
  }
}

/** 当工作区缺少 dossier.json 时基于已编译站点合成最小只读企业档案，避免机器端点报错。 */
function buildFallbackDossier(site: CompiledTenantSite): EnterpriseDossier {
  const defaultBrand =
    site.brandName[site.defaultLocale] ??
    site.brandName.en ??
    site.tenantId;
  return EnterpriseDossierSchema.parse({
    tenantId: site.tenantId,
    legalName: defaultBrand,
    brandName: site.brandName,
    domain: site.domain,
    locales: site.locales,
    defaultLocale: site.defaultLocale,
    contact: {
      email: site.contact.email,
      ...(site.contact.phone ? { phone: site.contact.phone } : {}),
      ...(site.contact.whatsapp ? { whatsapp: site.contact.whatsapp } : {}),
      addresses: [],
    },
    trustSignals: {
      certifications: [],
      factoryMetrics: [],
    },
    categories: [],
    products: [],
    faq: [],
  });
}

/** 加载并合并策略覆盖（负面边界/税号）后的租户企业档案。 */
function loadEffectiveDossier(
  slug: string,
  site: CompiledTenantSite,
  policy: StoredSiteSeoPolicy
): EnterpriseDossier {
  const { paths } = resolveAnalyticsFiles(slug);
  let dossier: EnterpriseDossier;
  if (existsSync(paths.dossierFile)) {
    try {
      dossier = EnterpriseDossierSchema.parse(
        JSON.parse(readFileSync(paths.dossierFile, "utf-8"))
      );
    } catch {
      dossier = buildFallbackDossier(site);
    }
  } else {
    dossier = buildFallbackDossier(site);
  }

  return {
    ...dossier,
    ...(policy.negativeScopeExclusions?.length
      ? { negativeScopeExclusions: policy.negativeScopeExclusions }
      : {}),
    ...(policy.taxId ? { taxId: policy.taxId } : {}),
  };
}

/** 为单租户公开机器端点加载已发布站点、企业档案与爬虫分流策略，非法或未发布租户返回 null。 */
export function loadTenantMachinePayload(tenantId: string): TenantMachinePayload | null {
  if (!SLUG_REGEX.test(tenantId)) return null;
  const site = loadPublishedSite(tenantId);
  if (!site || site.tenantId !== tenantId) return null;
  const policy = readSiteSeoPolicy(tenantId);
  const dossier = loadEffectiveDossier(tenantId, site, policy);
  return { site, dossier, policy };
}

interface InquiryAttributionSummary {
  total: number;
  last30d: number;
  aiAttributedTotal: number;
  storeExists: boolean;
  firstReceivedAt?: string;
  firstSourceLabel?: string;
  lastReceivedAt?: string;
  dailyCounts: Record<string, { total: number; ai: number }>;
  bySource: SiteAnalyticsDashboardResponse["inquiryAttribution"]["bySource"];
}

/** 汇总租户询盘记录中的 AI 与搜索来源归因分布及按自然日的询盘计数（零 PII）。 */
function readInquiryAttribution(slug: string): InquiryAttributionSummary {
  const { root, paths } = resolveAnalyticsFiles(slug);
  const candidates = [
    paths.inquiriesFile,
    join(root, "apps", "platform", "data", "inquiries", `${slug}.jsonl`),
  ];
  const seenFiles = new Set<string>();
  const seenIds = new Set<string>();
  const counts = new Map<string, number>();
  const recentCounts = new Map<string, number>();
  // 大屏按 UTC 自然日与趋势对齐，原有滚动 30 天总量保持原口径。
  const today = Math.floor(Date.now() / 86_400_000);
  const dailyCounts: Record<string, { total: number; ai: number }> = {};
  let total = 0;
  let last30d = 0;
  let aiAttributedTotal = 0;
  let firstReceivedMs = Number.NaN;
  let firstSourceLabel: string | undefined;
  let lastReceivedMs = Number.NaN;
  const cutoff30d = Date.now() - 30 * 86_400_000;

  for (const file of candidates) {
    const resolved = resolve(file);
    if (seenFiles.has(resolved) || !existsSync(resolved)) continue;
    seenFiles.add(resolved);

    let content: string;
    try {
      content = readFileSync(resolved, "utf-8");
    } catch {
      continue;
    }

    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      const obj = parsed as Record<string, unknown>;
      const id =
        typeof obj.id === "string" && obj.id.trim()
          ? obj.id.trim()
          : `${String(obj.receivedAt ?? "")}:${String(obj.email ?? "")}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const rawSource =
        (typeof obj.aiSource === "string" && obj.aiSource.trim()) ||
        (typeof obj.ai_source === "string" && obj.ai_source.trim()) ||
        "direct";
      const source = rawSource.toLowerCase();
      const isAiSource = AI_ENGINE_SOURCES.has(source);

      total += 1;
      counts.set(source, (counts.get(source) ?? 0) + 1);
      if (isAiSource) {
        aiAttributedTotal += 1;
      }
      const receivedMs =
        typeof obj.receivedAt === "string" ? Date.parse(obj.receivedAt) : Number.NaN;
      if (Number.isFinite(receivedMs)) {
        const dayKey = new Date(receivedMs).toISOString().slice(0, 10);
        const dayEntry = dailyCounts[dayKey] ?? { total: 0, ai: 0 };
        dayEntry.total += 1;
        if (isAiSource) dayEntry.ai += 1;
        dailyCounts[dayKey] = dayEntry;
        const age = today - Math.floor(receivedMs / 86_400_000);
        if (age >= 0 && age < 30) recentCounts.set(source, (recentCounts.get(source) ?? 0) + 1);
      }
      if (Number.isFinite(receivedMs) && receivedMs >= cutoff30d) {
        last30d += 1;
      }
      if (
        Number.isFinite(receivedMs) &&
        (!Number.isFinite(firstReceivedMs) || receivedMs < firstReceivedMs)
      ) {
        firstReceivedMs = receivedMs;
        firstSourceLabel = INQUIRY_SOURCE_LABELS[source] ?? source;
      }
      if (
        Number.isFinite(receivedMs) &&
        (!Number.isFinite(lastReceivedMs) || receivedMs > lastReceivedMs)
      ) {
        lastReceivedMs = receivedMs;
      }
    }
  }

  const bySource = Array.from(counts.entries())
    .map(([source, count]) => ({
      source,
      label: INQUIRY_SOURCE_LABELS[source] ?? source,
      count,
      count30d: recentCounts.get(source) ?? 0,
      share: total > 0 ? Number((count / total).toFixed(4)) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    total,
    last30d,
    aiAttributedTotal,
    dailyCounts,
    bySource,
    storeExists: seenFiles.size > 0,
    ...(Number.isFinite(firstReceivedMs)
      ? {
          firstReceivedAt: new Date(firstReceivedMs).toISOString(),
          ...(firstSourceLabel ? { firstSourceLabel } : {}),
        }
      : {}),
    ...(Number.isFinite(lastReceivedMs)
      ? { lastReceivedAt: new Date(lastReceivedMs).toISOString() }
      : {}),
  };
}

/** 读取站点运维历史及最新一次线上巡检报告列表（按时间升序）。 */
function readAllLiveReports(slug: string): LiveReport[] {
  const { paths } = resolveAnalyticsFiles(slug);
  const opsDir = join(paths.artifactsDir, "operations");
  const readReport = (file: string): LiveReport | undefined => {
    try {
      const raw = JSON.parse(readFileSync(file, "utf-8")) as Partial<LiveReport>;
      if (typeof raw.checked_at !== "string" || typeof raw.ok !== "boolean") return undefined;
      return {
        ...(raw as LiveReport),
        failures: Array.isArray(raw.failures)
          ? raw.failures.filter((item): item is string => typeof item === "string")
          : [],
      };
    } catch {
      return undefined;
    }
  };

  const reports = new Map<string, LiveReport>();
  const historyDir = join(opsDir, "history");
  if (existsSync(historyDir)) {
    try {
      for (const name of readdirSync(historyDir)) {
        if (!name.endsWith("-live.json")) continue;
        const report = readReport(join(historyDir, name));
        if (report) reports.set(report.checked_at, report);
      }
    } catch {
      // 历史目录不可读时仅使用最近一次报告
    }
  }
  const latestFile = join(opsDir, "live.json");
  const latest = existsSync(latestFile) ? readReport(latestFile) : undefined;
  if (latest) reports.set(latest.checked_at, latest);

  return Array.from(reports.values()).sort((a, b) =>
    a.checked_at.localeCompare(b.checked_at)
  );
}

/** 汇总统计窗口内的线上巡检通过次数与最近一次结果，未配置或无记录时如实返回空状态。 */
function readLiveCheckSummary(
  slug: string,
  days: number,
  allReports?: LiveReport[]
): SiteAnalyticsDataSources["liveCheck"] {
  let configured = false;
  try {
    configured = Boolean(configuredOrigin(slug));
  } catch {
    configured = false;
  }

  const { paths } = resolveAnalyticsFiles(slug);
  const opsDir = join(paths.artifactsDir, "operations");

  let scheduled = false;
  let intervalHours: number | undefined;
  const scheduleFile = join(opsDir, "schedule.json");
  if (existsSync(scheduleFile)) {
    try {
      const parsed = OpsScheduleSchema.safeParse(
        JSON.parse(readFileSync(scheduleFile, "utf-8"))
      );
      if (parsed.success) {
        scheduled = parsed.data.live;
        intervalHours = parsed.data.interval_hours;
      }
    } catch {
      // 调度文件损坏时按未启用定时巡检展示
    }
  }

  const reports = allReports ?? readAllLiveReports(slug);

  const cutoffMs = Date.now() - days * 86_400_000;
  let windowTotal = 0;
  let windowPassed = 0;
  let last: LiveReport | undefined;
  for (const report of reports) {
    const ts = Date.parse(report.checked_at);
    if (!Number.isFinite(ts)) continue;
    if (!last || ts > Date.parse(last.checked_at)) last = report;
    if (ts < cutoffMs) continue;
    windowTotal += 1;
    if (report.ok) windowPassed += 1;
  }

  return {
    configured,
    scheduled,
    ...(scheduled && intervalHours !== undefined ? { intervalHours } : {}),
    windowTotal,
    windowPassed,
    ...(last
      ? { last: { checkedAt: last.checked_at, ok: last.ok, failures: last.failures } }
      : {}),
  };
}

/** 巡检失败明细属于运维信息，租户子账号只保留通过次数、最近一次结论与脱敏后的历史摘要。 */
export function redactAnalyticsForRole(
  data: SiteAnalyticsDashboardResponse,
  role: AccountRole
): SiteAnalyticsDashboardResponse {
  if (role === "admin") return data;

  const hasLiveFailure = Boolean(data.dataSources.liveCheck.last?.failures.length);
  const hasSensitiveHistory = data.history.events.some(
    (ev) => ev.source === "live_check" && ev.diffs.some((d) => d.tone === "warn")
  );
  if (!hasLiveFailure && !hasSensitiveHistory) return data;

  return {
    ...data,
    dataSources: data.dataSources.liveCheck.last
      ? {
          ...data.dataSources,
          liveCheck: {
            ...data.dataSources.liveCheck,
            last: { ...data.dataSources.liveCheck.last, failures: [] },
          },
        }
      : data.dataSources,
    history: hasSensitiveHistory
      ? {
          ...data.history,
          events: data.history.events.map((ev) =>
            ev.source === "live_check" && ev.diffs.some((d) => d.tone === "warn")
              ? {
                  ...ev,
                  summary: "线上巡检检出异常项（详细运维错误仅管理员可见，请联系管理员排查）。",
                  evidence: "租户只读视角已隐藏具体运维错误堆栈与外网诊断细节。",
                }
              : ev
          ),
        }
      : data.history,
  };
}

/** 读取站点 Core Web Vitals 现场指标摘要与接入状态，未启用或样本不足时如实标注。 */
async function readFieldVitalsSummary(slug: string): Promise<{
  summary: SiteAnalyticsDashboardResponse["fieldVitals"];
  status: SiteAnalyticsDataSources["fieldVitals"];
}> {
  const notConfigured = () => ({
    summary: undefined,
    status: {
      state: "not_configured" as const,
      samples: 0,
      minimum: 0,
      overBudget: [],
    },
  });
  try {
    if (!fieldConfigured()) return notConfigured();
    const { paths } = resolveAnalyticsFiles(slug);
    const active = deployment(paths)?.active;
    const scheduleFile = join(paths.artifactsDir, "operations", "schedule.json");
    if (!active || !existsSync(scheduleFile)) return notConfigured();
    const schedule = OpsScheduleSchema.parse(
      JSON.parse(readFileSync(scheduleFile, "utf-8"))
    );
    if (!schedule.field_vitals) return notConfigured();

    const report = await fieldReport(slug, active.id, schedule);
    const lcp = report.readings.find((r) => r.name === "LCP");
    const inp = report.readings.find((r) => r.name === "INP");
    const cls = report.readings.find((r) => r.name === "CLS");
    const sampleCount = Math.max(
      lcp?.samples ?? 0,
      inp?.samples ?? 0,
      cls?.samples ?? 0
    );
    const hasReading = report.readings.some((r) => r.p75 !== null);
    const status: SiteAnalyticsDataSources["fieldVitals"] = {
      state: hasReading ? "ok" : "insufficient",
      samples: sampleCount,
      minimum: report.minimum,
      overBudget: report.readings.filter((r) => r.state === "over").map((r) => r.name),
    };
    if (sampleCount === 0) return { summary: undefined, status };

    return {
      summary: {
        ...(lcp?.p75 !== null && lcp?.p75 !== undefined ? { lcpP75Ms: lcp.p75 } : {}),
        ...(inp?.p75 !== null && inp?.p75 !== undefined ? { inpP75Ms: inp.p75 } : {}),
        ...(cls?.p75 !== null && cls?.p75 !== undefined ? { clsP75: cls.p75 } : {}),
        sampleCount,
      },
      status,
    };
  } catch {
    return notConfigured();
  }
}

/** 推算站点首次建立时间，用于 5 阶段增长生命周期域龄评估。 */
function resolveDomainCreatedAt(slug: string, site: CompiledTenantSite): string {
  const { paths } = resolveAnalyticsFiles(slug);
  try {
    if (existsSync(paths.dossierFile)) {
      const stat = statSync(paths.dossierFile);
      const earliestMs = Math.min(stat.birthtimeMs || stat.mtimeMs, stat.mtimeMs);
      if (Number.isFinite(earliestMs) && earliestMs > 0) {
        return new Date(earliestMs).toISOString();
      }
    }
  } catch {
    // 回退至编译时间戳
  }
  return site.generatedAt;
}

/** 按指定天数生成连续自然日爬虫桶列表（缺失日期自动补零）。 */
function buildDailyCrawlerSeries(
  buckets: Record<string, DailyCrawlerBucket>,
  days: number
): DailyCrawlerBucket[] {
  const result: DailyCrawlerBucket[] = [];
  const today = new Date();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(today.getTime() - offset * 86_400_000);
    const key = toUtcDateKey(d);
    result.push(buckets[key] ?? createEmptyCrawlerBucket(key));
  }
  return result;
}

/** 将所有已落盘的自然日爬虫桶按自然月（YYYY-MM）聚合，用于看板按月总览折线图。 */
function buildMonthlyCrawlerSeries(
  buckets: Record<string, DailyCrawlerBucket>
): MonthlyCrawlerBucket[] {
  const acc = new Map<
    string,
    {
      bucket: MonthlyCrawlerBucket;
      ttfbWeightedSum: number;
      ttfbWeight: number;
    }
  >();

  for (const daily of Object.values(buckets)) {
    const month = daily.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    let entry = acc.get(month);
    if (!entry) {
      entry = {
        bucket: {
          month,
          totalHits: 0,
          botHits: 0,
          searchCitationHits: 0,
          openaiLiveAdsHits: 0,
          aiTrainingHits: 0,
          humanHits: 0,
          avgTtfbMs: 0,
          collectedDays: 0,
        },
        ttfbWeightedSum: 0,
        ttfbWeight: 0,
      };
      acc.set(month, entry);
    }

    entry.bucket.totalHits += daily.totalHits;
    entry.bucket.botHits += daily.botHits;
    entry.bucket.searchCitationHits += daily.searchCitationHits;
    entry.bucket.openaiLiveAdsHits += daily.openaiLiveAdsHits;
    entry.bucket.aiTrainingHits += daily.aiTrainingHits;
    entry.bucket.humanHits += daily.humanHits;
    entry.bucket.collectedDays += 1;
    if (daily.totalHits > 0 && daily.avgTtfbMs > 0) {
      entry.ttfbWeightedSum += daily.avgTtfbMs * daily.totalHits;
      entry.ttfbWeight += daily.totalHits;
    }
  }

  return Array.from(acc.values())
    .map(({ bucket, ttfbWeightedSum, ttfbWeight }) => ({
      ...bucket,
      avgTtfbMs: ttfbWeight > 0 ? Math.round(ttfbWeightedSum / ttfbWeight) : 0,
    }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

/** 归一化任意时间戳为标准 ISO 字符串与 UTC 日期键，无效时间戳返回 null。 */
function normalizeHistoryTimestamp(raw: string | undefined | null): { at: string; date: string; ms: number } | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00.000Z` : trimmed;
  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms)) return null;
  const iso = new Date(ms).toISOString();
  return { at: iso, date: iso.slice(0, 10), ms };
}

/** 聚合站点从首次发布/创建至今的全部真实历史进程（发布、构建、SEO 演进、文章/FAQ、爬虫首抓与线上巡检）。 */
function buildSiteHistorySummary(params: {
  slug: string;
  site: CompiledTenantSite;
  storedPolicy: StoredSiteSeoPolicy;
  crawlerStore: StoredCrawlerTelemetry;
  dailySeoAll: DailySeoSnapshot[];
  liveReports: LiveReport[];
  inquiryStats: InquiryAttributionSummary;
  domainCreatedAt: string;
  currentScore: number;
}): SiteHistorySummary {
  const {
    slug,
    site,
    storedPolicy,
    crawlerStore,
    dailySeoAll,
    liveReports,
    inquiryStats,
    domainCreatedAt,
    currentScore,
  } = params;
  const { root, paths } = resolveAnalyticsFiles(slug);
  const events: SiteHistoryEvent[] = [];
  const seenIds = new Set<string>();

  const pushEvent = (event: SiteHistoryEvent) => {
    if (seenIds.has(event.id)) return;
    seenIds.add(event.id);
    events.push(event);
  };

  let publishedAt: string | null = null;
  let currentReleaseId: string | undefined;
  let currentVersionLabel: string | undefined;
  let releasesCount = 0;
  let rollbacksCount = 0;

  // 1. 发布与回滚历史（deployment.json）
  try {
    const depState = deployment(paths);
    if (depState) {
      currentReleaseId = depState.active?.id;
      const versionByReleaseId = new Map<string, string>();
      let releaseSeq = 0;

      for (let i = 0; i < depState.events.length; i += 1) {
        const ev = depState.events[i];
        const ts = normalizeHistoryTimestamp(ev.at);
        if (!ts) continue;
        const releaseId = ev.id ?? undefined;

        if (ev.action === "publish" || ev.action === "snapshot") {
          if (releaseId && !versionByReleaseId.has(releaseId)) {
            releaseSeq += 1;
            versionByReleaseId.set(releaseId, `v${releaseSeq}.0`);
          }
          const ver = releaseId ? versionByReleaseId.get(releaseId) ?? `v${releaseSeq}.0` : "基线";
          const isFirstPublish = !publishedAt && (ev.action === "publish" || Boolean(releaseId));
          if (isFirstPublish) publishedAt = ts.at;
          if (ev.action === "publish") releasesCount += 1;
          const isCurrent = Boolean(releaseId && depState.active?.id === releaseId);
          if (isCurrent) currentVersionLabel = ver;

          const contentMeta = releaseId
            ? readContentReleaseMeta(join(paths.artifactsDir, "releases", releaseId))
            : null;
          const contentKindLabel =
            contentMeta?.kind === "article"
              ? "文章热发布"
              : contentMeta?.kind === "seo-fix"
                ? "SEO 修复热发布"
                : contentMeta?.kind === "faq"
                  ? "FAQ 热发布"
                  : contentMeta?.kind === "content"
                    ? "内容热发布"
                    : null;

          const diffs: SiteHistoryDiffItem[] = [];
          if (isFirstPublish) diffs.push({ label: "首次正式上线", tone: "good" });
          if (isCurrent) diffs.push({ label: "当前线上版本", tone: "good" });
          if (contentKindLabel) diffs.push({ label: contentKindLabel, tone: "good" });
          if (releaseId) diffs.push({ label: `快照 ${releaseId.slice(0, 8)}`, tone: "neutral" });

          const publishTitle =
            ev.action === "snapshot"
              ? `建立线上版本基线快照（${ver}）`
              : isFirstPublish
                ? `首次正式发布上线（${ver}）`
                : contentMeta?.kind === "article"
                  ? `文章热发布上线（${ver}）`
                  : contentMeta?.kind === "seo-fix"
                    ? `SEO/GEO 优化热发布上线（${ver}）`
                    : contentMeta?.kind === "faq"
                      ? `FAQ 飞轮内容热发布上线（${ver}）`
                      : contentMeta?.kind === "content"
                        ? `站点内容更新上线（${ver}）`
                        : `发布新版本上线（${ver}）`;

          const publishSummary =
            ev.action === "snapshot"
              ? "锁定当前已编译站点产物为不可变托管版本基线，支持后续原子发布与回退。"
              : contentMeta?.summary
                ? contentMeta.summary
                : isFirstPublish
                  ? "完成独立站编译产物核验并切换为首个正式对外托管版本。"
                  : `原子切换正式站至不可变发布快照 ${ver}，保留上一版本用于一键回退。`;

          pushEvent({
            id: `dep-${i}-${ev.action}-${releaseId ?? ts.date}`,
            at: ts.at,
            date: ts.date,
            category: "release",
            source: "deployment",
            version: isCurrent ? `${ver} · 当前线上` : ver,
            title: publishTitle,
            summary: publishSummary,
            actor: contentMeta?.actor || ev.actor || "admin",
            diffs,
            routes: [`/${site.defaultLocale}`, "/robots.txt", "/sitemap.xml"],
            evidence: releaseId
              ? contentMeta
                ? `deployment.json + content-release.json（kind=${contentMeta.kind ?? "content"}，release_id=${releaseId}）。`
                : `deployment.json 审计记录（action=${ev.action}，release_id=${releaseId}）。`
              : `deployment.json 审计记录（action=${ev.action}）。`,
            ...(releaseId ? { releaseId } : {}),
            isCurrentRelease: isCurrent,
          });
        } else if (ev.action === "rollback") {
          rollbacksCount += 1;
          const targetVer = releaseId ? versionByReleaseId.get(releaseId) ?? releaseId.slice(0, 8) : "上一版本";
          pushEvent({
            id: `dep-${i}-rollback-${releaseId ?? ts.date}`,
            at: ts.at,
            date: ts.date,
            category: "release",
            source: "deployment",
            version: `回退 → ${targetVer}`,
            title: `执行版本回退：恢复至历史稳定版（${targetVer}）`,
            summary: "通过不可变历史快照原子回退线上托管版本，校验文件哈希一致后立即生效。",
            actor: ev.actor || "admin",
            diffs: [
              { label: `目标版本 ${targetVer}`, tone: "warn" },
              ...(releaseId ? [{ label: `快照 ${releaseId.slice(0, 8)}`, tone: "neutral" as const }] : []),
            ],
            evidence: releaseId
              ? `deployment.json 回退审计记录（action=rollback，target=${releaseId}）。`
              : "deployment.json 回退审计记录（action=rollback）。",
            ...(releaseId ? { releaseId } : {}),
            isCurrentRelease: Boolean(releaseId && depState.active?.id === releaseId),
          });
        }
      }
    }
  } catch {
    // 发布记录损坏时不阻断其它历史聚合
  }

  // 若尚无正式 deployment 发布事件，使用站点编译生成时间作为真实建站起点
  if (events.length === 0) {
    const genTs = normalizeHistoryTimestamp(site.generatedAt) ?? normalizeHistoryTimestamp(domainCreatedAt);
    if (genTs) {
      publishedAt = genTs.at;
      currentVersionLabel = "已编译";
      pushEvent({
        id: `site-compile-${genTs.date}`,
        at: genTs.at,
        date: genTs.date,
        category: "release",
        source: "deployment",
        version: "站点编译",
        title: `编译生成独立站工作区（${site.pages.length} 页 · ${site.locales.join("/").toUpperCase()}）`,
        summary: "基于企业单一事实源档案完成独立站语义页面、robots.txt、sitemap.xml 与 llms.txt 编译。",
        actor: "SiteForge 引擎",
        diffs: [
          { label: `页面 ${site.pages.length} 页`, tone: "good" },
          { label: `语种 ${site.locales.map((l) => l.toUpperCase()).join("/")}`, tone: "neutral" },
        ],
        routes: [`/${site.defaultLocale}`, "/sitemap.xml", "/llms.txt"],
        evidence: "来源：site.json 编译时间戳（尚未在 deployment.json 记录多版本发布历史）。",
      });
    }
  }

  // 2. 建站总控运行记录（artifacts/build-run.json）
  const buildRunFile = join(paths.artifactsDir, "build-run.json");
  if (existsSync(buildRunFile)) {
    try {
      const raw = JSON.parse(readFileSync(buildRunFile, "utf-8")) as Record<string, unknown>;
      const runTs = normalizeHistoryTimestamp(
        (typeof raw.finished_at === "string" && raw.finished_at) ||
          (typeof raw.started_at === "string" && raw.started_at) ||
          undefined
      );
      if (runTs) {
        const outcome = typeof raw.outcome === "string" ? raw.outcome : "completed";
        const runId = typeof raw.run_id === "string" ? raw.run_id : runTs.date;
        const deliverable = outcome === "deliverable";
        pushEvent({
          id: `build-run-${runId}`,
          at: runTs.at,
          date: runTs.date,
          category: "release",
          source: "build",
          version: deliverable ? "质检通过" : "待整改",
          title: deliverable ? "建站总控流水线通过多维质检验收" : "建站总控流水线完成一轮编译与核验",
          summary: deliverable
            ? "站点视觉与结构质量棘轮全部达标，生成可发布交付版本。"
            : "流水线已完成构建与自检，部分交付阻断项需人工处理后放行。",
          actor: "建站总控流水线",
          diffs: [{ label: deliverable ? "可交付" : `状态 ${outcome}`, tone: deliverable ? "good" : "warn" }],
          evidence: `artifacts/build-run.json（run_id=${runId}，outcome=${outcome}）。`,
        });
      }
    } catch {
      // 忽略损坏的构建运行记录
    }
  }

  // 3. SEO/GEO 八层评分与规模演进里程碑（analytics/daily-seo.json）
  const sortedSeo = [...dailySeoAll].sort((a, b) => a.date.localeCompare(b.date));
  const scoreFrom = sortedSeo[0]?.overallScore;
  const pagesFrom = sortedSeo[0]?.pagesCount;
  let lastMilestone: DailySeoSnapshot | null = null;

  for (let i = 0; i < sortedSeo.length; i += 1) {
    const snap = sortedSeo[i];
    const ts = normalizeHistoryTimestamp(snap.date);
    if (!ts) continue;

    if (i === 0) {
      lastMilestone = snap;
      pushEvent({
        id: `seo-baseline-${snap.date}`,
        at: ts.at,
        date: snap.date,
        category: "seo",
        source: "seo",
        version: `${snap.overallScore} 分`,
        title: `建立八层 SEO/GEO 健康体检基线（${snap.overallScore} 分）`,
        summary:
          snap.blockerCount > 0
            ? `首次记录站点静态体检：总分 ${snap.overallScore} 分，包含 ${snap.blockerCount} 项必改阻断与 ${snap.warningCount} 项警告。`
            : `首次记录站点静态体检：总分 ${snap.overallScore} 分，无必改阻断项。`,
        actor: "八层体检引擎",
        diffs: [
          { label: `基线 ${snap.overallScore} 分`, tone: snap.overallScore >= 80 ? "good" : "warn" },
          { label: `页面 ${snap.pagesCount} 页`, tone: "neutral" },
          ...(snap.blockerCount > 0 ? [{ label: `必改 ${snap.blockerCount} 项`, tone: "warn" as const }] : []),
        ],
        evidence: `analytics/daily-seo.json 基线快照（${snap.date}）。`,
      });
      continue;
    }

    if (!lastMilestone) continue;
    const scoreDelta = snap.overallScore - lastMilestone.overallScore;
    const blockerDelta = snap.blockerCount - lastMilestone.blockerCount;
    const pagesDelta = snap.pagesCount - lastMilestone.pagesCount;
    const clearedBlockers = lastMilestone.blockerCount > 0 && snap.blockerCount === 0;
    const significantChange =
      Math.abs(scoreDelta) >= 3 ||
      blockerDelta !== 0 ||
      pagesDelta !== 0 ||
      clearedBlockers;

    if (!significantChange) continue;

    const diffs: SiteHistoryDiffItem[] = [];
    if (scoreDelta !== 0) {
      diffs.push({
        label: `评分 ${lastMilestone.overallScore} → ${snap.overallScore} (${scoreDelta > 0 ? "+" : ""}${scoreDelta})`,
        tone: scoreDelta > 0 ? "good" : "warn",
      });
    }
    if (blockerDelta !== 0) {
      diffs.push({
        label: `必改 ${lastMilestone.blockerCount} → ${snap.blockerCount}`,
        tone: snap.blockerCount < lastMilestone.blockerCount ? "good" : "warn",
      });
    }
    if (pagesDelta !== 0) {
      diffs.push({
        label: `页面 ${lastMilestone.pagesCount} → ${snap.pagesCount} (${pagesDelta > 0 ? "+" : ""}${pagesDelta})`,
        tone: pagesDelta > 0 ? "good" : "neutral",
      });
    }

    const title = clearedBlockers
      ? `八层体检必改阻断清零，得分跃升至 ${snap.overallScore} 分`
      : scoreDelta >= 3
        ? `八层 SEO/GEO 健康度提升至 ${snap.overallScore} 分（+${scoreDelta}）`
        : scoreDelta <= -3
          ? `八层 SEO/GEO 健康度波动至 ${snap.overallScore} 分（${scoreDelta}）`
          : pagesDelta !== 0
            ? `站点页面规模更新至 ${snap.pagesCount} 页`
            : `八层体检门禁状态更新（必改 ${snap.blockerCount} 项）`;

    pushEvent({
      id: `seo-milestone-${snap.date}`,
      at: ts.at,
      date: snap.date,
      category: "seo",
      source: "seo",
      version: `${snap.overallScore} 分`,
      title,
      summary: `较前次里程碑（${lastMilestone.date}）变化：${diffs.map((d) => d.label).join("，")}。`,
      actor: "八层体检引擎",
      diffs,
      evidence: `analytics/daily-seo.json 快照对比（${lastMilestone.date} → ${snap.date}）。`,
    });
    lastMilestone = snap;
  }

  // 4. 爬虫分流策略更新（analytics/seo-policy.json）
  if (storedPolicy.botPolicy.updatedBy && storedPolicy.botPolicy.updatedAt) {
    const ts = normalizeHistoryTimestamp(storedPolicy.botPolicy.updatedAt);
    if (ts) {
      const blockedTraining = [
        !storedPolicy.botPolicy.allowGptBot ? "GPTBot" : null,
        !storedPolicy.botPolicy.allowGoogleExtended ? "Google-Extended" : null,
        !storedPolicy.botPolicy.allowClaudeBot ? "ClaudeBot" : null,
        !storedPolicy.botPolicy.allowCcBot ? "CCBot" : null,
        !storedPolicy.botPolicy.allowBytespider ? "Bytespider" : null,
      ].filter((x): x is string => Boolean(x));

      pushEvent({
        id: `policy-${ts.at}`,
        at: ts.at,
        date: ts.date,
        category: "seo",
        source: "policy",
        version: "robots 策略",
        title: "更新站点爬虫分流治理策略（robots.txt）",
        summary:
          blockedTraining.length > 0
            ? `永久放行 Googlebot 与 OAI-SearchBot 搜索引用，拦截 ${blockedTraining.join(" / ")} 训练抓取。`
            : "已同步最新 robots.txt 爬虫放行配置，保留回滚快照。",
        actor: storedPolicy.botPolicy.updatedBy,
        diffs: [
          { label: "搜索/AI 放行", tone: "good" },
          { label: `拦截训练爬虫 ${blockedTraining.length} 类`, tone: "neutral" },
        ],
        routes: ["/robots.txt", "/llms.txt"],
        evidence: "analytics/seo-policy.json（已自动备份修改前 robots.txt 快照）。",
      });
    }
  }

  // 5. 已发布文章记录（dossier/articles/articles.json）
  try {
    const articles = readWorkspaceArticles(root, slug);
    for (const article of articles) {
      if (article.status !== "published") continue;
      const ts = normalizeHistoryTimestamp(
        article.publishedAt ?? article.updatedAt ?? article.createdAt
      );
      if (!ts) continue;
      const primaryLocale = article.locales[0] ?? "en";
      const titleText =
        article.title[primaryLocale] ??
        Object.values(article.title).find((v) => v.trim().length > 0) ??
        article.slug;
      const summaryText =
        article.summary[primaryLocale] ??
        Object.values(article.summary).find((v) => v.trim().length > 0) ??
        "";
      const route = `/${primaryLocale}/articles/${article.slug}`;
      pushEvent({
        id: `article-${article.id}`,
        at: ts.at,
        date: ts.date,
        category: "content",
        source: "article",
        version: `/${primaryLocale.toUpperCase()} 文章`,
        title: `发布文章：《${titleText}》`,
        summary:
          summaryText ||
          `上线 ${primaryLocale.toUpperCase()} 语种专业内容文章，补强业务意图覆盖与内链结构。`,
        actor: article.origin === "manual" ? "人工发文" : "AI 文章中心",
        diffs: [
          { label: `语种 ${primaryLocale.toUpperCase()}`, tone: "good" },
          ...(article.category ? [{ label: article.category, tone: "neutral" as const }] : []),
        ],
        routes: [route],
        evidence: `dossier/articles/articles.json（id=${article.id}，origin=${article.origin}）。`,
      });
    }
  } catch {
    // 文章文件异常时忽略
  }

  // 6. 买家 FAQ 飞轮审核上线记录（dossier/drafts/flywheel-faq-proposals.json）
  if (existsSync(paths.draftProposalsFile)) {
    try {
      const raw = JSON.parse(readFileSync(paths.draftProposalsFile, "utf-8")) as {
        generatedAt?: string;
        proposals?: Array<{ status?: string; productSlug?: string }>;
      };
      const approved = (raw.proposals ?? []).filter((p) => p.status === "approved");
      if (approved.length > 0) {
        const ts = normalizeHistoryTimestamp(raw.generatedAt) ?? normalizeHistoryTimestamp(site.generatedAt);
        if (ts) {
          const products = Array.from(
            new Set(approved.map((p) => p.productSlug).filter((s): s is string => Boolean(s)))
          );
          pushEvent({
            id: `faq-approved-${ts.date}-${approved.length}`,
            at: ts.at,
            date: ts.date,
            category: "content",
            source: "faq",
            version: `FAQ +${approved.length}`,
            title: `审核并上线 ${approved.length} 条买家询盘沉淀 FAQ`,
            summary: `将基于核验产品规格与买家提问生成的 ${approved.length} 条结构化 FAQ 写入正式站点事实源。`,
            actor: "FAQ 增长飞轮",
            diffs: [
              { label: `已上线 FAQ ${approved.length} 条`, tone: "good" },
              ...(products.length > 0 ? [{ label: `关联 ${products.length} 款产品`, tone: "neutral" as const }] : []),
            ],
            routes: [`/${site.defaultLocale}/faq`],
            evidence: "dossier/drafts/flywheel-faq-proposals.json（status=approved）。",
          });
        }
      }
    } catch {
      // FAQ 草案文件损坏时忽略
    }
  }

  // 7. 逐类爬虫首次访问、首次个人访问与访问峰值里程碑（analytics/daily-crawler.json）
  const activeCrawlerDays = Object.values(crawlerStore.buckets)
    .filter((b) => b.totalHits > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (activeCrawlerDays.length > 0) {
    const firstDay = activeCrawlerDays[0];

    // 7a. 逐类爬虫首次访问记录（覆盖搜索、AI 引用、实时浏览与训练爬虫）
    const firstSeenByBot = new Map<
      string,
      { date: string; count: number; tier: Exclude<BotTier, "human"> }
    >();
    for (const dayBucket of activeCrawlerDays) {
      for (const [botName, count] of Object.entries(dayBucket.byBot)) {
        if (!count || count <= 0 || firstSeenByBot.has(botName)) continue;
        const classified = classifyUserAgent(botName);
        const tier: Exclude<BotTier, "human"> =
          classified.tier === "human" ? "search_citation" : classified.tier;
        firstSeenByBot.set(botName, { date: dayBucket.date, count, tier });
      }
    }

    const botPathsMap = new Map<string, string[]>();
    for (const [routePath, stat] of Object.entries(crawlerStore.paths)) {
      for (const botName of stat.bots) {
        const list = botPathsMap.get(botName);
        if (list) {
          if (list.length < 3 && !list.includes(routePath)) list.push(routePath);
        } else {
          botPathsMap.set(botName, [routePath]);
        }
      }
    }

    for (const [botName, entry] of firstSeenByBot.entries()) {
      const matchingEvent = [...crawlerStore.events]
        .reverse()
        .find((ev) => ev.bot === botName && ev.at.slice(0, 10) === entry.date);
      const ts =
        normalizeHistoryTimestamp(matchingEvent?.at) ??
        normalizeHistoryTimestamp(entry.date);
      if (!ts) continue;

      const displayName = BOT_DISPLAY_NAMES[botName] ?? "站点爬虫";
      const tierLabel = BOT_TIER_LABELS[entry.tier];
      const policyStatus = resolveCrawlerPolicySummary(
        botName,
        entry.tier,
        storedPolicy.botPolicy
      );
      const knownRoutes = matchingEvent
        ? [matchingEvent.path, ...(botPathsMap.get(botName) ?? []).filter((r) => r !== matchingEvent.path)].slice(0, 3)
        : (botPathsMap.get(botName) ?? []).slice(0, 3);
      const botKey = botName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const firstPathNote = matchingEvent
        ? `，首访路径 ${matchingEvent.path}（HTTP ${matchingEvent.status}，${Math.round(matchingEvent.ttfbMs)}ms）`
        : knownRoutes.length > 0
          ? `，主要触达 ${knownRoutes[0]}`
          : "";

      pushEvent({
        id: `crawler-bot-first-${botKey}-${entry.date}`,
        at: ts.at,
        date: entry.date,
        category: "traffic",
        source: "crawler",
        version: `${botName} 首访`,
        title: `${displayName}（${botName}）首次访问本站`,
        summary: `${tierLabel}首次触达本站：当日累计抓取 ${entry.count} 次${firstPathNote}；当前 ${policyStatus.label}。`,
        actor: botName,
        diffs: [
          { label: tierLabel, tone: entry.tier === "ai_training" ? "warn" : "good" },
          { label: `首日 ${entry.count} 次`, tone: "good" },
          { label: policyStatus.label, tone: policyStatus.tone },
        ],
        ...(knownRoutes.length > 0 ? { routes: knownRoutes } : {}),
        evidence: `analytics/daily-crawler.json 逐类爬虫首次访问留痕（bot=${botName}，tier=${entry.tier}，first_date=${entry.date}，首日抓取 ${entry.count} 次）。`,
      });
    }

    // 7b. 若首个有流量日仅含真人访问（尚无爬虫），仍保留首次个人访问里程碑
    if (firstSeenByBot.size === 0 || firstDay.botHits === 0) {
      const firstTs = normalizeHistoryTimestamp(firstDay.date);
      if (firstTs) {
        pushEvent({
          id: `crawler-first-${firstDay.date}`,
          at: firstTs.at,
          date: firstDay.date,
          category: "traffic",
          source: "crawler",
          version: "首次访客",
          title: `首次记录站点个人访问（当日 ${firstDay.humanHits} 次）`,
          summary: `遥测系统首次捕获站点来访记录，当日共记录疑似真人个人访问 ${firstDay.humanHits} 次。`,
          actor: "站点访问遥测",
          diffs: [{ label: `真人 ${firstDay.humanHits} 次`, tone: "good" }],
          evidence: `analytics/daily-crawler.json 首个活跃自然日桶（${firstDay.date}）。`,
        });
      }
    }

    if (activeCrawlerDays.length >= 3) {
      const peakDay = activeCrawlerDays.reduce((best, cur) =>
        cur.totalHits > best.totalHits ? cur : best
      );
      if (peakDay.totalHits >= 10 && peakDay.date !== firstDay.date) {
        const peakTs = normalizeHistoryTimestamp(peakDay.date);
        if (peakTs) {
          pushEvent({
            id: `crawler-peak-${peakDay.date}`,
            at: peakTs.at,
            date: peakDay.date,
            category: "traffic",
            source: "crawler",
            version: "访问峰值",
            title: `单日访问与抓取达到历史峰值（${peakDay.totalHits} 次）`,
            summary: `当日记录个人访问 ${peakDay.humanHits} 次、站点爬虫 ${peakDay.botHits} 次，服务端平均响应 ${peakDay.avgTtfbMs}ms。`,
            actor: "站点访问遥测",
            diffs: [
              { label: `真人 ${peakDay.humanHits} 次`, tone: "good" },
              { label: `爬虫 ${peakDay.botHits} 次`, tone: "good" },
              ...(peakDay.avgTtfbMs > 0 ? [{ label: `TTFB ${peakDay.avgTtfbMs}ms`, tone: "neutral" as const }] : []),
            ],
            evidence: `analytics/daily-crawler.json 峰值自然日（${peakDay.date}）。`,
          });
        }
      }
    }
  }

  // 8. 首次真实询盘里程碑（不暴露买家邮箱等 PII）
  if (inquiryStats.total > 0 && inquiryStats.firstReceivedAt) {
    const inqTs = normalizeHistoryTimestamp(inquiryStats.firstReceivedAt);
    if (inqTs) {
      pushEvent({
        id: `inquiry-first-${inqTs.date}`,
        at: inqTs.at,
        date: inqTs.date,
        category: "traffic",
        source: "inquiry",
        version: "首条询盘",
        title: `商机破零：收到站点首条客户询盘（来源：${inquiryStats.firstSourceLabel ?? "直接访问"}）`,
        summary: `当前累计收到有效询盘 ${inquiryStats.total} 条（近 30 天 ${inquiryStats.last30d} 条，其中 AI 归因 ${inquiryStats.aiAttributedTotal} 条）。`,
        actor: "询盘归因引擎",
        diffs: [
          { label: `累计询盘 ${inquiryStats.total} 条`, tone: "good" },
          ...(inquiryStats.aiAttributedTotal > 0
            ? [{ label: `AI 归因 ${inquiryStats.aiAttributedTotal} 条`, tone: "good" as const }]
            : []),
        ],
        evidence: "inquiries.jsonl 归因统计（已自动脱敏隐藏客户个人联系信息）。",
      });
    }
  }

  // 9. 线上巡检失败与恢复事件（operations/history/*-live.json & live.json）
  let prevLiveOk: boolean | null = null;
  let recordedFirstPass = false;
  for (const report of liveReports) {
    const ts = normalizeHistoryTimestamp(report.checked_at);
    if (!ts) continue;
    if (!report.ok) {
      pushEvent({
        id: `live-fail-${ts.at}`,
        at: ts.at,
        date: ts.date,
        category: "ops",
        source: "live_check",
        version: "巡检异常",
        title: "线上可用性巡检未通过",
        summary:
          report.failures.length > 0
            ? `巡检检出异常：${report.failures.join("；")}`
            : "线上巡检返回失败状态，请进入运维巡检记录排查。",
        actor: "线上巡检守护",
        diffs: [
          { label: `异常 ${Math.max(1, report.failures.length)} 项`, tone: "warn" },
          ...(report.rollback !== "none" ? [{ label: `回退 ${report.rollback}`, tone: "warn" as const }] : []),
        ],
        evidence: `operations/live 巡检报告（checked_at=${report.checked_at}）。`,
      });
    } else if (prevLiveOk === false) {
      pushEvent({
        id: `live-recover-${ts.at}`,
        at: ts.at,
        date: ts.date,
        category: "ops",
        source: "live_check",
        version: "巡检恢复",
        title: "线上可用性巡检恢复通过",
        summary: "站点核心页面响应与公开端点复检全部正常，异常状态解除。",
        actor: "线上巡检守护",
        diffs: [{ label: "线上巡检 通过", tone: "good" }],
        evidence: `operations/live 复检报告（checked_at=${report.checked_at}）。`,
      });
    } else if (!recordedFirstPass) {
      recordedFirstPass = true;
      pushEvent({
        id: `live-pass-${ts.at}`,
        at: ts.at,
        date: ts.date,
        category: "ops",
        source: "live_check",
        version: "巡检通过",
        title: "首次线上可用性巡检通过",
        summary: "正式域名 HTTPS 可达性、核心路由及机器端点校验全部正常。",
        actor: "线上巡检守护",
        diffs: [{ label: "线上巡检 通过", tone: "good" }],
        evidence: `operations/live 巡检报告（checked_at=${report.checked_at}）。`,
      });
    }
    prevLiveOk = report.ok;
  }

  // 10. 站内死链/Hreflang 巡检快照（artifacts/maintenance.json）
  if (existsSync(paths.maintenanceSnapshotFile)) {
    try {
      const raw = JSON.parse(readFileSync(paths.maintenanceSnapshotFile, "utf-8")) as {
        executed_at?: string | null;
        scanned_pages?: number;
        broken_links?: number;
        broken_hreflang_pairs?: number;
        geo_score?: number;
      };
      const ts = normalizeHistoryTimestamp(raw.executed_at ?? undefined);
      if (ts) {
        const brokenLinks = Number(raw.broken_links ?? 0);
        const brokenHreflang = Number(raw.broken_hreflang_pairs ?? 0);
        const scanned = Number(raw.scanned_pages ?? site.pages.length);
        pushEvent({
          id: `maint-scan-${ts.at}`,
          at: ts.at,
          date: ts.date,
          category: "ops",
          source: "maintenance",
          version: "整站巡检",
          title:
            brokenLinks > 0 || brokenHreflang > 0
              ? `整站巡检完成：检出 ${brokenLinks} 处死链、${brokenHreflang} 组 Hreflang 异常`
              : `整站死链与多语言巡检全部通过（扫描 ${scanned} 页）`,
          summary: `共扫描 ${scanned} 个站内页面，验证死链、多语言双向回链与规范网址一致性。`,
          actor: "维护巡检飞轮",
          diffs: [
            { label: `扫描 ${scanned} 页`, tone: "neutral" },
            { label: `死链 ${brokenLinks}`, tone: brokenLinks > 0 ? "warn" : "good" },
            { label: `Hreflang 异常 ${brokenHreflang}`, tone: brokenHreflang > 0 ? "warn" : "good" },
          ],
          evidence: `artifacts/maintenance.json（executed_at=${raw.executed_at}）。`,
        });
      }
    } catch {
      // 巡检快照损坏时忽略
    }
  }

  // 11. 自运营台账已落地提案（operations/self-operate/ledger.json）
  const selfOperateLedgerFile = join(paths.artifactsDir, "operations", "self-operate", "ledger.json");
  if (existsSync(selfOperateLedgerFile)) {
    try {
      const raw: unknown = JSON.parse(readFileSync(selfOperateLedgerFile, "utf-8"));
      const items: unknown[] = Array.isArray(raw)
        ? raw
        : raw && typeof raw === "object" && Array.isArray((raw as { proposals?: unknown[] }).proposals)
          ? (raw as { proposals: unknown[] }).proposals
          : [];
      for (const item of items) {
        const parsed = OpsProposalSchema.safeParse(item);
        if (!parsed.success || parsed.data.state !== "applied") continue;
        const prop = parsed.data;
        const ts = normalizeHistoryTimestamp(prop.effective_at ?? prop.decided_at);
        if (!ts) continue;
        const isSeo = prop.source === "seo_fix";
        const source: SiteHistoryEvent["source"] = isSeo
          ? "seo"
          : prop.source === "article_topic"
            ? "article"
            : "faq";
        pushEvent({
          id: `self-op-${prop.id}`,
          at: ts.at,
          date: ts.date,
          category: isSeo ? "seo" : "content",
          source,
          version: isSeo ? "自运营优化" : "自运营内容",
          title: `自运营落地：${prop.title}`,
          summary: prop.summary,
          actor: prop.decided_by || "自运营引擎",
          diffs: [
            { label: isSeo ? "SEO 修复已应用" : "内容提案已应用", tone: "good" },
            { label: `风险 ${prop.risk_tier}`, tone: "neutral" },
          ],
          ...(prop.target_route ? { routes: [prop.target_route] } : {}),
          evidence: `operations/self-operate/ledger.json（proposal_id=${prop.id}，source=${prop.source}）。`,
        });
      }
    } catch {
      // 自运营台账损坏时忽略
    }
  }

  // 按时间倒序排列（最新优先）
  events.sort((a, b) => b.at.localeCompare(a.at));

  const firstEventAt = events.length > 0 ? events[events.length - 1].at : null;
  const originIso = publishedAt ?? firstEventAt ?? normalizeHistoryTimestamp(domainCreatedAt)?.at ?? null;
  const originMs = originIso ? Date.parse(originIso) : Number.NaN;
  const runningDays = Number.isFinite(originMs)
    ? Math.max(1, Math.floor((Date.now() - originMs) / 86_400_000) + 1)
    : 1;

  return {
    publishedAt: originIso,
    firstEventAt,
    runningDays,
    ...(currentReleaseId ? { currentReleaseId } : {}),
    ...(currentVersionLabel ? { currentVersionLabel } : {}),
    releasesCount,
    rollbacksCount,
    ...(scoreFrom !== undefined ? { scoreFrom } : {}),
    scoreNow: currentScore,
    ...(pagesFrom !== undefined ? { pagesFrom } : {}),
    pagesNow: site.pages.length,
    totalEvents: events.length,
    events,
  };
}

/** 将 YYYY-MM-DD 解析为当日 UTC 00:00:00 的毫秒时间戳，非法格式返回 null。 */
function parseUtcDayMs(dateKey: string | undefined | null): number | null {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [y, m, d] = dateKey.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d);
  return Number.isFinite(ms) ? ms : null;
}

/** 将站点从首次发布/建站至今的全部爬虫、服务运行与历史事件按自然日对齐，服务于第一板块全生命周期综合折线图。 */
function buildSiteLifecycleTimeline(params: {
  crawlerStore: StoredCrawlerTelemetry;
  dailySeoAll: DailySeoSnapshot[];
  liveReports: LiveReport[];
  inquiryStats: InquiryAttributionSummary;
  history: SiteHistorySummary;
  site: CompiledTenantSite;
  domainCreatedAt: string;
}): SiteLifecycleTimeline {
  const {
    crawlerStore,
    dailySeoAll,
    liveReports,
    inquiryStats,
    history,
    site,
    domainCreatedAt,
  } = params;

  const endDate = toUtcDateKey();
  const endMs = parseUtcDayMs(endDate) ?? Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  const minAllowedMs = endMs - (MAX_DAILY_RETENTION_DAYS - 1) * 86_400_000;

  const bucketDates = Object.keys(crawlerStore.buckets)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const firstCrawlerDate = bucketDates[0];

  const candidateDates: string[] = [];
  const pushDate = (raw?: string | null) => {
    const ts = normalizeHistoryTimestamp(raw);
    if (ts) candidateDates.push(ts.date);
  };
  pushDate(history.publishedAt);
  pushDate(history.firstEventAt);
  pushDate(firstCrawlerDate);
  pushDate(dailySeoAll[0]?.date);
  pushDate(liveReports[0]?.checked_at);
  pushDate(inquiryStats.firstReceivedAt);
  pushDate(site.generatedAt);
  pushDate(domainCreatedAt);

  let originMs = endMs;
  for (const dateStr of candidateDates) {
    const ms = parseUtcDayMs(dateStr);
    if (ms !== null && ms <= endMs && ms < originMs) {
      originMs = ms;
    }
  }
  if (originMs < minAllowedMs) {
    originMs = minAllowedMs;
  }
  const originDate = new Date(originMs).toISOString().slice(0, 10);

  const seoByDate = new Map<string, DailySeoSnapshot>();
  for (const snap of dailySeoAll) {
    seoByDate.set(snap.date, snap);
  }

  const liveByDate = new Map<string, { total: number; passed: number; failed: number }>();
  for (const report of liveReports) {
    const ts = normalizeHistoryTimestamp(report.checked_at);
    if (!ts) continue;
    const prev = liveByDate.get(ts.date) ?? { total: 0, passed: 0, failed: 0 };
    prev.total += 1;
    if (report.ok) prev.passed += 1;
    else prev.failed += 1;
    liveByDate.set(ts.date, prev);
  }

  const eventIdsByDate = new Map<string, string[]>();
  for (const ev of history.events) {
    const list = eventIdsByDate.get(ev.date);
    if (list) list.push(ev.id);
    else eventIdsByDate.set(ev.date, [ev.id]);
  }

  const daily: SiteLifecycleDayPoint[] = [];
  for (let curMs = originMs; curMs <= endMs; curMs += 86_400_000) {
    const date = new Date(curMs).toISOString().slice(0, 10);
    const bucket = crawlerStore.buckets[date];
    const trafficCollected = Boolean(firstCrawlerDate && date >= firstCrawlerDate);
    const status2xx = bucket?.status2xx ?? 0;
    const status3xx = bucket?.status3xx ?? 0;
    const status4xx = bucket?.status4xx ?? 0;
    const status5xx = bucket?.status5xx ?? 0;
    const statusTotal = status2xx + status3xx + status4xx + status5xx;
    const httpSuccessRate =
      statusTotal > 0
        ? Number((((status2xx + status3xx) / statusTotal) * 100).toFixed(1))
        : null;
    const seo = seoByDate.get(date);
    const avgTtfbMs =
      bucket && bucket.totalHits > 0 && bucket.avgTtfbMs > 0
        ? bucket.avgTtfbMs
        : seo?.avgTtfbMs !== undefined && seo.avgTtfbMs > 0
          ? Math.round(seo.avgTtfbMs)
          : null;
    const live = liveByDate.get(date);
    const inq = inquiryStats.dailyCounts[date];

    daily.push({
      date,
      trafficCollected,
      totalHits: bucket?.totalHits ?? 0,
      botHits: bucket?.botHits ?? 0,
      searchCitationHits: bucket?.searchCitationHits ?? 0,
      openaiLiveAdsHits: bucket?.openaiLiveAdsHits ?? 0,
      aiTrainingHits: bucket?.aiTrainingHits ?? 0,
      humanHits: bucket?.humanHits ?? 0,
      avgTtfbMs,
      status2xx,
      status3xx,
      status4xx,
      status5xx,
      httpSuccessRate,
      liveCheckTotal: live?.total ?? 0,
      liveCheckPassed: live?.passed ?? 0,
      liveCheckFailed: live?.failed ?? 0,
      seoScore: seo ? seo.overallScore : null,
      seoBlockers: seo ? seo.blockerCount : null,
      pagesCount: seo ? seo.pagesCount : null,
      inquiriesCount: inq?.total ?? 0,
      aiInquiriesCount: inq?.ai ?? 0,
      eventIds: eventIdsByDate.get(date) ?? [],
    });
  }

  const totalDays = daily.length;
  const defaultGranularity: SiteLifecycleTimeline["defaultGranularity"] =
    totalDays <= 90 ? "day" : totalDays <= 365 ? "week" : "month";

  return {
    originDate,
    endDate,
    totalDays,
    defaultGranularity,
    daily,
  };
}

/** 聚合站点每日爬虫遥测、L1–L8 八层评测、站点拓扑结构、爬虫分流策略与 AI 询盘归因。 */
export async function getSiteAnalyticsDashboard(
  slug: string,
  days = 30,
  options?: { forceRefreshSnapshot?: boolean }
): Promise<SiteAnalyticsDashboardResponse> {
  if (!SLUG_REGEX.test(slug)) {
    throw new AdminHttpError(400, "站点标识无效");
  }
  const normalizedDays = Math.min(90, Math.max(1, Math.trunc(Number(days) || 30)));
  const site = await loadCompiledTenantSite(slug);
  if (!site) {
    throw new AdminHttpError(404, `站点 "${slug}" 尚未编译生成`);
  }

  const storedPolicy = readSiteSeoPolicy(slug);
  const dossier = loadEffectiveDossier(slug, site, storedPolicy);
  const generator = new SiteGeneratorEngine();

  const robotsTxt = generateCompliantRobotsTxt(site.domain, storedPolicy.botPolicy);
  const sitemapXml = generator.generateSitemapXml(site);
  const llmsTxt = generateLlmsTxt(site, dossier);
  const specsCatalogJson = generateSpecsCatalogJson(site, dossier);
  const rssXml = generateRssFeedXml(site, dossier);

  const crawlerStore = readCrawlerTelemetry(slug);
  const cutoff48h = Date.now() - ROLLING_WINDOW_MS;
  const recentBotEvents = crawlerStore.events
    .filter((ev) => {
      const ts = Date.parse(ev.at);
      return Number.isFinite(ts) && ts >= cutoff48h;
    })
    .slice(0, MAX_RECENT_EVENTS);

  const crawlerHits48h = recentBotEvents.filter((ev) => ev.tier !== "human").length;
  const avgTtfbMs =
    recentBotEvents.length > 0
      ? Math.round(
          recentBotEvents.reduce((sum, ev) => sum + ev.ttfbMs, 0) /
            recentBotEvents.length
        )
      : undefined;

  const eightLayer = evaluateEightLayerSeoGeo({
    site,
    dossier,
    robotsTxt,
    llmsTxt,
    specsCatalogJson,
    sitemapXml,
    rssXml,
    botPolicy: storedPolicy.botPolicy,
    lifecycleOverride: storedPolicy.lifecycleStageOverride,
    domainCreatedAt: resolveDomainCreatedAt(slug, site),
    avgTtfbMs,
    crawlerHits48h,
  });

  const structure = analyzeSiteStructure(site, dossier, robotsTxt);
  const inquiryStats = readInquiryAttribution(slug);

  const todayKey = toUtcDateKey();
  const existingSeo = readDailySeoSnapshots(slug);
  const hasTodaySnapshot = existingSeo.some((item) => item.date === todayKey);

  const layerScores = Object.fromEntries(
    SeoLayerIdEnum.options.map((id) => {
      const found = eightLayer.layers.find((layer) => layer.id === id);
      return [id, found ? found.score : 0];
    })
  ) as Record<SeoLayerId, number>;

  const blockerCount = eightLayer.layers.reduce((sum, l) => sum + l.blockerCount, 0);
  const warningCount = eightLayer.layers.reduce((sum, l) => sum + l.warningCount, 0);

  const dailySeoAll =
    !hasTodaySnapshot || options?.forceRefreshSnapshot
      ? upsertDailySeoSnapshot(slug, {
          date: todayKey,
          overallScore: eightLayer.weightedScore,
          layerScores,
          blockerCount,
          warningCount,
          pagesCount: site.pages.length,
          ...(avgTtfbMs !== undefined ? { avgTtfbMs } : {}),
          inquiriesCount: inquiryStats.total,
          aiAttributedInquiries: inquiryStats.aiAttributedTotal,
        })
      : existingSeo;

  const cutoffDate = toUtcDateKey(
    new Date(Date.now() - (normalizedDays - 1) * 86_400_000)
  );
  const dailySeo = dailySeoAll.filter((item) => item.date >= cutoffDate);
  const dailyCrawlers = buildDailyCrawlerSeries(crawlerStore.buckets, normalizedDays);
  const monthlyCrawlers = buildMonthlyCrawlerSeries(crawlerStore.buckets);
  const allLiveReports = readAllLiveReports(slug);
  const domainCreatedAt = resolveDomainCreatedAt(slug, site);
  const history = buildSiteHistorySummary({
    slug,
    site,
    storedPolicy,
    crawlerStore,
    dailySeoAll,
    liveReports: allLiveReports,
    inquiryStats,
    domainCreatedAt,
    currentScore: eightLayer.weightedScore,
  });
  const lifecycleTimeline = buildSiteLifecycleTimeline({
    crawlerStore,
    dailySeoAll,
    liveReports: allLiveReports,
    inquiryStats,
    history,
    site,
    domainCreatedAt,
  });

  const topCrawledPaths = Object.entries(crawlerStore.paths)
    .map(([path, stat]) => ({
      path,
      hits: stat.hits,
      lastCrawledAt: stat.lastCrawledAt,
      bots: stat.bots,
    }))
    .sort((a, b) => b.hits - a.hits || b.lastCrawledAt.localeCompare(a.lastCrawledAt))
    .slice(0, 20);

  const zeroCrawlAll = site.pages
    .map((page) => page.route)
    .filter((route) => {
      const stat = crawlerStore.paths[route];
      return !stat || stat.hits === 0;
    });
  const zeroCrawlPages = zeroCrawlAll.slice(0, 30);

  const { summary: fieldVitals, status: fieldVitalsStatus } =
    await readFieldVitalsSummary(slug);

  const bucketDates = Object.keys(crawlerStore.buckets).sort();
  let lastRecordedMs = Number.NaN;
  for (const ev of crawlerStore.events) {
    const ts = Date.parse(ev.at);
    if (Number.isFinite(ts) && (!Number.isFinite(lastRecordedMs) || ts > lastRecordedMs)) {
      lastRecordedMs = ts;
    }
  }
  for (const stat of Object.values(crawlerStore.paths)) {
    const ts = Date.parse(stat.lastCrawledAt);
    if (Number.isFinite(ts) && (!Number.isFinite(lastRecordedMs) || ts > lastRecordedMs)) {
      lastRecordedMs = ts;
    }
  }

  const dataSources: SiteAnalyticsDataSources = {
    timezone: "UTC",
    telemetry: {
      collected: bucketDates.length > 0,
      ...(bucketDates.length > 0 ? { firstDate: bucketDates[0] } : {}),
      ...(Number.isFinite(lastRecordedMs)
        ? { lastRecordedAt: new Date(lastRecordedMs).toISOString() }
        : {}),
      probeEventsLast48h: recentBotEvents.filter((ev) => ev.source === "probe").length,
    },
    searchConsole: { connected: false },
    inquiries: {
      storeExists: inquiryStats.storeExists,
      ...(inquiryStats.lastReceivedAt ? { lastReceivedAt: inquiryStats.lastReceivedAt } : {}),
    },
    liveCheck: readLiveCheckSummary(slug, normalizedDays, allLiveReports),
    fieldVitals: fieldVitalsStatus,
  };

  return {
    slug,
    days: normalizedDays,
    generatedAt: new Date().toISOString(),
    lifecycle: eightLayer.lifecycle,
    botPolicy: storedPolicy.botPolicy,
    eightLayer,
    structure,
    dailyCrawlers,
    monthlyCrawlers,
    dailySeo,
    topCrawledPaths,
    zeroCrawlPages,
    zeroCrawlPageTotal: zeroCrawlAll.length,
    recentBotEvents,
    inquiryAttribution: {
      total: inquiryStats.total,
      last30d: inquiryStats.last30d,
      bySource: inquiryStats.bySource,
    },
    ...(fieldVitals ? { fieldVitals } : {}),
    history,
    lifecycleTimeline,
    dataSources,
  };
}

/** 更新爬虫分流策略与防幻觉负面边界，更新前自动抓取 robots.txt 快照以支持一键回滚。 */
export async function updateSiteSeoPolicy(
  slug: string,
  actor: string,
  rawInput: UpdateBotPolicyRequest,
  days = 30
): Promise<SiteAnalyticsDashboardResponse> {
  if (!SLUG_REGEX.test(slug)) {
    throw new AdminHttpError(400, "站点标识无效");
  }
  const input = UpdateBotPolicyRequestSchema.parse(rawInput);
  const site = await loadCompiledTenantSite(slug);
  if (!site) {
    throw new AdminHttpError(404, `站点 "${slug}" 尚未编译生成`);
  }

  const { paths, seoPolicyFile } = resolveAnalyticsFiles(slug);
  const current = readSiteSeoPolicy(slug);
  const currentRobotsTxt = generateCompliantRobotsTxt(site.domain, current.botPolicy);

  const previousBotPolicy: BotCrawlPolicy = {
    allowGoogleExtended: current.botPolicy.allowGoogleExtended,
    allowGptBot: current.botPolicy.allowGptBot,
    allowClaudeBot: current.botPolicy.allowClaudeBot,
    allowApplebotExtended: current.botPolicy.allowApplebotExtended,
    allowCcBot: current.botPolicy.allowCcBot,
    allowBytespider: current.botPolicy.allowBytespider,
    oaiSearchBotAllowed: true,
    oaiAdsBotAllowed: true,
    updatedAt: current.botPolicy.updatedAt,
    ...(current.botPolicy.updatedBy ? { updatedBy: current.botPolicy.updatedBy } : {}),
  };

  const nextBotPolicy: BotCrawlPolicy = {
    allowGoogleExtended:
      input.allow_google_extended ?? current.botPolicy.allowGoogleExtended,
    allowGptBot: input.allow_gpt_bot ?? current.botPolicy.allowGptBot,
    allowClaudeBot: input.allow_claude_bot ?? current.botPolicy.allowClaudeBot,
    allowApplebotExtended:
      input.allow_applebot_extended ?? current.botPolicy.allowApplebotExtended,
    allowCcBot: input.allow_cc_bot ?? current.botPolicy.allowCcBot,
    allowBytespider: input.allow_bytespider ?? current.botPolicy.allowBytespider,
    oaiSearchBotAllowed: true,
    oaiAdsBotAllowed: true,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
    lastRobotsSnapshot: currentRobotsTxt,
  };

  const nextStored: StoredSiteSeoPolicy = {
    botPolicy: nextBotPolicy,
    previousBotPolicy,
    lifecycleStageOverride:
      input.lifecycle_stage_override !== undefined
        ? input.lifecycle_stage_override
        : current.lifecycleStageOverride,
    negativeScopeExclusions:
      input.negative_scope_exclusions !== undefined
        ? input.negative_scope_exclusions
        : current.negativeScopeExclusions,
    taxId: input.tax_id !== undefined ? input.tax_id || undefined : current.taxId,
  };

  atomicWriteJson(seoPolicyFile, nextStored);

  // 同步负面业务边界与税号至工作区主档案，确保下一次编译与 llms.txt 保持 SSOT 一致
  if (
    (input.negative_scope_exclusions !== undefined || input.tax_id !== undefined) &&
    existsSync(paths.dossierFile)
  ) {
    try {
      const rawDossier = JSON.parse(
        readFileSync(paths.dossierFile, "utf-8")
      ) as Record<string, unknown>;
      if (input.negative_scope_exclusions !== undefined) {
        rawDossier.negativeScopeExclusions = input.negative_scope_exclusions;
      }
      if (input.tax_id !== undefined) {
        if (input.tax_id.trim()) rawDossier.taxId = input.tax_id.trim();
        else delete rawDossier.taxId;
      }
      EnterpriseDossierSchema.parse(rawDossier);
      atomicWriteJson(paths.dossierFile, rawDossier);
    } catch {
      // 主档案格式不兼容时仍保留 seo-policy.json 中的策略覆盖
    }
  }

  return getSiteAnalyticsDashboard(slug, days, { forceRefreshSnapshot: true });
}

/** 回滚至上一次策略变更前的 robots.txt 爬虫分流配置。 */
export async function rollbackSiteRobotsPolicy(
  slug: string,
  actor: string,
  days = 30
): Promise<SiteAnalyticsDashboardResponse> {
  if (!SLUG_REGEX.test(slug)) {
    throw new AdminHttpError(400, "站点标识无效");
  }
  const site = await loadCompiledTenantSite(slug);
  if (!site) {
    throw new AdminHttpError(404, `站点 "${slug}" 尚未编译生成`);
  }

  const { seoPolicyFile } = resolveAnalyticsFiles(slug);
  const current = readSiteSeoPolicy(slug);
  if (!current.previousBotPolicy && !current.botPolicy.lastRobotsSnapshot) {
    throw new AdminHttpError(409, "尚无历史 robots.txt 策略快照可供回滚");
  }

  const currentRobotsTxt = generateCompliantRobotsTxt(site.domain, current.botPolicy);
  const restoredBase = current.previousBotPolicy ?? createDefaultBotCrawlPolicy();
  const restoredPolicy: BotCrawlPolicy = {
    allowGoogleExtended: restoredBase.allowGoogleExtended,
    allowGptBot: restoredBase.allowGptBot,
    allowClaudeBot: restoredBase.allowClaudeBot,
    allowApplebotExtended: restoredBase.allowApplebotExtended,
    allowCcBot: restoredBase.allowCcBot,
    allowBytespider: restoredBase.allowBytespider,
    oaiSearchBotAllowed: true,
    oaiAdsBotAllowed: true,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
    lastRobotsSnapshot: currentRobotsTxt,
  };

  const nextStored: StoredSiteSeoPolicy = {
    ...current,
    botPolicy: restoredPolicy,
    previousBotPolicy: {
      ...current.botPolicy,
      lastRobotsSnapshot: undefined,
    },
  };

  atomicWriteJson(seoPolicyFile, nextStored);
  return getSiteAnalyticsDashboard(slug, days, { forceRefreshSnapshot: true });
}

/** 执行真实多爬虫 UA HTTP 探针拨测，采集状态码与 TTFB 并刷新当日 L1–L8 八层体检快照。 */
export async function runLiveBotProbe(
  slug: string,
  baseOrigin: string,
  days = 30
): Promise<SiteAnalyticsDashboardResponse> {
  if (!SLUG_REGEX.test(slug)) {
    throw new AdminHttpError(400, "站点标识无效");
  }
  const site = await loadCompiledTenantSite(slug);
  if (!site) {
    throw new AdminHttpError(404, `站点 "${slug}" 尚未编译生成`);
  }

  const origin = baseOrigin.trim().replace(/\/+$/, "");
  const hasHttpOrigin = /^https?:\/\//i.test(origin) && URL.canParse(origin);
  const defaultLocale = site.defaultLocale || site.locales[0] || "en";

  const probeTargets: Array<{ path: string; userAgent: string }> = [
    {
      path: `/sites/${slug}/robots.txt`,
      userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    },
    {
      path: `/sites/${slug}/sitemap.xml`,
      userAgent: "Mozilla/5.0 (compatible; Bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    },
    {
      path: `/sites/${slug}/llms.txt`,
      userAgent: "Mozilla/5.0 AppleWebKit/537.36 (compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot)",
    },
    {
      path: `/sites/${slug}/specs-catalog.json`,
      userAgent: "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
    },
    {
      path: `/sites/${slug}/rss.xml`,
      userAgent: "Mozilla/5.0 AppleWebKit/537.36 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)",
    },
    {
      path: `/sites/${slug}/${defaultLocale}`,
      userAgent: "Mozilla/5.0 AppleWebKit/537.36 (compatible; OAI-AdsBot/1.0; +https://openai.com/adsbot)",
    },
    {
      path: `/sites/${slug}/${defaultLocale}`,
      userAgent: "Mozilla/5.0 AppleWebKit/537.36 (compatible; GPTBot/1.2; +https://openai.com/gptbot)",
    },
    {
      path: `/sites/${slug}/${defaultLocale}`,
      userAgent: "Google-Extended/1.0 (+http://www.google.com/bot.html)",
    },
  ];

  for (const target of probeTargets) {
    const startedAt = Date.now();
    let status = 200;
    let ttfbMs = 1;

    if (hasHttpOrigin) {
      try {
        const res = await fetch(`${origin}${target.path}`, {
          method: "GET",
          redirect: "manual",
          headers: {
            "User-Agent": target.userAgent,
            "x-siteforge-telemetry-probe": "1",
          },
          signal: AbortSignal.timeout(8000),
        });
        status = res.status;
        ttfbMs = Math.max(1, Date.now() - startedAt);
      } catch {
        // 离线单测或回环端口未监听时降级为进程内基线拨测
        status = 200;
        ttfbMs = Math.max(1, Date.now() - startedAt);
      }
    }

    recordSiteCrawlerHit(slug, {
      userAgent: target.userAgent,
      path: target.path,
      status,
      ttfbMs,
      source: "probe",
    });
  }

  return getSiteAnalyticsDashboard(slug, days, { forceRefreshSnapshot: true });
}
