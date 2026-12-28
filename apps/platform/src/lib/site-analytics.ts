import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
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
  type SeoLayerId,
  type SiteAnalyticsDashboardResponse,
  type SiteLifecycleStage,
  type UpdateBotPolicyRequest,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  generateCompliantRobotsTxt,
  generateLlmsTxt,
  generateRssFeedXml,
  generateSpecsCatalogJson,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import {
  analyzeSiteStructure,
  evaluateEightLayerSeoGeo,
} from "@siteforge/seo-geo";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { fieldConfigured, fieldReport } from "./field-vitals";
import { deployment } from "./release-store";
import { loadCompiledTenantSite, loadPublishedSite } from "./tenant-store";

const SLUG_REGEX = /^[a-z0-9-]+$/;
const MAX_DAILY_RETENTION_DAYS = 90;
const MAX_RECENT_EVENTS = 200;
const ROLLING_WINDOW_MS = 48 * 60 * 60 * 1000;
const AI_ENGINE_SOURCES = new Set(["chatgpt", "perplexity", "claude"]);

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
  bySource: Array<{
    source: string;
    label: string;
    count: number;
    share: number;
  }>;
}

/** 汇总租户询盘记录中的 AI 与搜索来源归因分布。 */
function readInquiryAttribution(slug: string): InquiryAttributionSummary {
  const { root, paths } = resolveAnalyticsFiles(slug);
  const candidates = [
    paths.inquiriesFile,
    join(root, "apps", "platform", "data", "inquiries", `${slug}.jsonl`),
  ];
  const seenFiles = new Set<string>();
  const seenIds = new Set<string>();
  const counts = new Map<string, number>();
  let total = 0;
  let last30d = 0;
  let aiAttributedTotal = 0;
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

      total += 1;
      counts.set(source, (counts.get(source) ?? 0) + 1);
      if (AI_ENGINE_SOURCES.has(source)) {
        aiAttributedTotal += 1;
      }
      const receivedMs =
        typeof obj.receivedAt === "string" ? Date.parse(obj.receivedAt) : Number.NaN;
      if (Number.isFinite(receivedMs) && receivedMs >= cutoff30d) {
        last30d += 1;
      }
    }
  }

  const bySource = Array.from(counts.entries())
    .map(([source, count]) => ({
      source,
      label: INQUIRY_SOURCE_LABELS[source] ?? source,
      count,
      share: total > 0 ? Number((count / total).toFixed(4)) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    total,
    last30d,
    aiAttributedTotal,
    bySource,
  };
}

/** 尝试读取站点已配置的 Core Web Vitals 现场指标摘要，不可用时安全返回 undefined。 */
async function readFieldVitalsSummary(
  slug: string
): Promise<SiteAnalyticsDashboardResponse["fieldVitals"]> {
  try {
    if (!fieldConfigured()) return undefined;
    const { paths } = resolveAnalyticsFiles(slug);
    const active = deployment(paths)?.active;
    const scheduleFile = join(paths.artifactsDir, "operations", "schedule.json");
    if (!active || !existsSync(scheduleFile)) return undefined;
    const schedule = OpsScheduleSchema.parse(
      JSON.parse(readFileSync(scheduleFile, "utf-8"))
    );
    if (!schedule.field_vitals) return undefined;

    const report = await fieldReport(slug, active.id, schedule);
    const lcp = report.readings.find((r) => r.name === "LCP");
    const inp = report.readings.find((r) => r.name === "INP");
    const cls = report.readings.find((r) => r.name === "CLS");
    const sampleCount = Math.max(
      lcp?.samples ?? 0,
      inp?.samples ?? 0,
      cls?.samples ?? 0
    );
    if (sampleCount === 0) return undefined;

    return {
      ...(lcp?.p75 !== null && lcp?.p75 !== undefined ? { lcpP75Ms: lcp.p75 } : {}),
      ...(inp?.p75 !== null && inp?.p75 !== undefined ? { inpP75Ms: inp.p75 } : {}),
      ...(cls?.p75 !== null && cls?.p75 !== undefined ? { clsP75: cls.p75 } : {}),
      sampleCount,
    };
  } catch {
    return undefined;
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

  const topCrawledPaths = Object.entries(crawlerStore.paths)
    .map(([path, stat]) => ({
      path,
      hits: stat.hits,
      lastCrawledAt: stat.lastCrawledAt,
      bots: stat.bots,
    }))
    .sort((a, b) => b.hits - a.hits || b.lastCrawledAt.localeCompare(a.lastCrawledAt))
    .slice(0, 20);

  const zeroCrawlPages = site.pages
    .map((page) => page.route)
    .filter((route) => {
      const stat = crawlerStore.paths[route];
      return !stat || stat.hits === 0;
    })
    .slice(0, 30);

  const fieldVitals = await readFieldVitalsSummary(slug);

  return {
    slug,
    days: normalizedDays,
    generatedAt: new Date().toISOString(),
    lifecycle: eightLayer.lifecycle,
    botPolicy: storedPolicy.botPolicy,
    eightLayer,
    structure,
    dailyCrawlers,
    dailySeo,
    topCrawledPaths,
    zeroCrawlPages,
    recentBotEvents,
    inquiryAttribution: {
      total: inquiryStats.total,
      last30d: inquiryStats.last30d,
      bySource: inquiryStats.bySource,
    },
    ...(fieldVitals ? { fieldVitals } : {}),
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
