/**
 * @file 站点自运营提案台账、周期执行与计量模块（SO-03 / SO-05）
 * @description 聚合 SEO/GEO 修复建议、文章选题与维护飞轮 FAQ 草案为统一运营提案台账，
 * 在只读查询时与原存储实时对账，在定时或手动周期中按计量规则控制模型调用，并在管理员审批时按安全顺序分发执行。
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ArticleTopicSuggestionSchema,
  EnterpriseDossierSchema,
  OpsProposalSchema,
  OpsScheduleSchema,
  SelfOperateActionSchema,
  SelfOperateCycleReportSchema,
  SelfOperateStateSchema,
  SelfOperateWorkspaceSchema,
  SeoFixProposalItemSchema,
  type ArticleTopicSuggestion,
  type EnterpriseDossier,
  type FaqDraftProposalItem,
  type MaintenanceExecutionSummary,
  type OpsProposal,
  type OpsProposalBaseline,
  type OpsProposalCounts,
  type OpsProposalSignal,
  type OpsRiskTier,
  type SelfOperateAction,
  type SelfOperateCycleReport,
  type SelfOperateSignalsSummary,
  type SelfOperateState,
  type SelfOperateWorkspace,
  type SeoFixProposalItem,
  type SessionProfile,
  type SiteAnalyticsDashboardResponse,
  type SiteOperationsSelfOperateSummary,
  type TaskItem,
} from "@siteforge/contracts";
import {
  readWorkspaceArticles,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
} from "@siteforge/generator";
import {
  AdminHttpError,
  requireTaskAdmin,
  resolveWorkspaceRoot,
} from "./admin-auth";
import { writeJson } from "./build-files";
import { deployment } from "./release-store";
import {
  applySeoFixProposals,
  dismissSeoFixProposals,
  generateSeoFixProposalsKernel,
} from "./seo-self-optimizer";
import { getSiteAnalyticsDashboard } from "./site-analytics";
import {
  computeArticleTopicDedupeKey,
  generateSiteArticle,
  suggestArticleTopicsKernel,
} from "./site-articles";
import { assertSiteSlug, withSiteJobLock } from "./site-job-lock";
import { chargeTask, createTask, updateTask } from "./task-store";

const SELF_OPERATE_DIR = "self-operate";
const STATE_FILE = "state.json";
const LEDGER_FILE = "ledger.json";
const CYCLES_DIR = "cycles";
const SEO_FIX_PROPOSALS_FILE = "seo-fix-proposals.json";
const TOPICS_CACHE_FILE = "topics-cache.json";
const MAX_MODEL_CALLS_PER_CYCLE = 2;
const DEFAULT_OBSERVE_DAYS = 28;
const FAQ_DEDUPE_MAX_LEN = 200;

export interface SelfOperateMeteringHooks {
  createTask: typeof createTask;
  chargeTask: typeof chargeTask;
  updateTask: typeof updateTask;
}

export interface RunSelfOperateCycleOptions {
  useModel?: boolean;
  cycleId?: string;
  metering?: SelfOperateMeteringHooks;
}

const STATE_SORT_RANK: Record<OpsProposal["state"], number> = {
  pending: 0,
  applied: 1,
  dismissed: 2,
  expired: 3,
};

/** 判断任务存储数据库是否已配置有效 PostgreSQL 连接串。 */
export function isTaskStoreConfigured(): boolean {
  const url = process.env.SITEFORGE_DATABASE_URL?.trim();
  return Boolean(url && /^postgres(?:ql)?:\/\//i.test(url));
}

/** 校验目标站点工作区是否存在，不存在时抛出 404 错误。 */
export function assertSelfOperateSiteExists(slug: string): TenantWorkspacePaths {
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  if (
    !existsSync(paths.workspaceDir) ||
    (!existsSync(paths.dossierFile) && !existsSync(paths.siteCompiledJsonFile))
  ) {
    throw new AdminHttpError(404, `站点 "${slug}" 不存在`);
  }
  return paths;
}

/** 获取站点自运营目录路径（只返回路径，不创建目录）。 */
function selfOperateDir(paths: TenantWorkspacePaths): string {
  return join(paths.artifactsDir, "operations", SELF_OPERATE_DIR);
}

/** 获取站点自运营状态文件路径。 */
function stateFilePath(paths: TenantWorkspacePaths): string {
  return join(selfOperateDir(paths), STATE_FILE);
}

/** 获取站点自运营台账文件路径。 */
function ledgerFilePath(paths: TenantWorkspacePaths): string {
  return join(selfOperateDir(paths), LEDGER_FILE);
}

/** 获取指定周期报告落盘路径。 */
function cycleReportFilePath(paths: TenantWorkspacePaths, cycleId: string): string {
  return join(selfOperateDir(paths), CYCLES_DIR, `${cycleId}.json`);
}

/** 裁剪文本以严格满足契约字段长度上限。 */
function clampText(text: string, maxLen: number): string {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/** 规范化问答文本用于跨语种、档案无关的稳定匹配。 */
function normalizeFaqText(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ")
    : "";
}

/** 按默认语种优先提取多语字典中的代表性问题文本。 */
function pickDefaultQuestion(
  question: Record<string, string>,
  defaultLocale?: string
): string {
  const ordered = [
    defaultLocale,
    "en",
    "zh",
    ...Object.keys(question).sort(),
  ].filter((item): item is string => Boolean(item));
  for (const lang of ordered) {
    const val = question[lang]?.trim();
    if (val) return val;
  }
  return "";
}

/** 计算与企业档案哈希解耦的 FAQ 草案去重键（受限于 200 字符上限）。 */
export function computeFaqDraftDedupeKey(
  productSlug: string,
  defaultQuestion: string
): string {
  const normSlug = productSlug.normalize("NFKC").trim().toLowerCase();
  const normQ = normalizeFaqText(defaultQuestion);
  const full = `faq_draft:${normSlug}:${normQ}`;
  if (full.length <= FAQ_DEDUPE_MAX_LEN) return full;
  const digest = createHash("sha256").update(full).digest("hex").slice(0, 16);
  return `faq_draft:${normSlug.slice(0, 48)}:${normQ.slice(0, 110)}#${digest}`;
}

/** 基于产品标识与归一化问句派生跨档案变动稳定的 FAQ source_id。 */
function computeFaqDraftStableSourceId(
  productSlug: string,
  defaultQuestion: string
): string {
  const normSlug =
    productSlug
      .normalize("NFKC")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "product";
  const normQ = normalizeFaqText(defaultQuestion);
  const hash = createHash("sha256")
    .update(JSON.stringify([normSlug, normQ]))
    .digest("hex")
    .slice(0, 16);
  return `${normSlug}-${hash}`;
}

/** 安全读取站点调度配置中的自运营开关与间隔天数，绝不写入或创建目录。 */
function readScheduleSelfOperateConfig(paths: TenantWorkspacePaths): {
  enabled: boolean;
  intervalDays: number;
} {
  const file = join(paths.artifactsDir, "operations", "schedule.json");
  if (!existsSync(file)) {
    return { enabled: false, intervalDays: 7 };
  }
  try {
    const parsed = OpsScheduleSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    return {
      enabled: parsed.self_operate,
      intervalDays: parsed.self_operate_interval_days,
    };
  } catch {
    return { enabled: false, intervalDays: 7 };
  }
}

/** 安全读取站点默认语种，档案缺失或损坏时回退 en。 */
function readDefaultLocaleSafe(paths: TenantWorkspacePaths): string {
  if (!existsSync(paths.dossierFile)) return "en";
  try {
    const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync(paths.dossierFile, "utf8"))
    );
    return dossier.defaultLocale || dossier.locales[0] || "en";
  } catch {
    return "en";
  }
}

/** 计算站点企业档案当前内容摘要，用于构成周期计量幂等键。 */
function computeDossierRevision(paths: TenantWorkspacePaths): string {
  if (!existsSync(paths.dossierFile)) return "missing-dossier";
  try {
    return createHash("sha256")
      .update(readFileSync(paths.dossierFile))
      .digest("hex")
      .slice(0, 32);
  } catch {
    return "unreadable-dossier";
  }
}

/** 只读读取 self-operate/state.json，文件缺失或损坏时返回空状态且不创建目录。 */
export function readSelfOperateState(paths: TenantWorkspacePaths): SelfOperateState {
  const file = stateFilePath(paths);
  if (!existsSync(file)) return {};
  try {
    const parsed = SelfOperateStateSchema.safeParse(
      JSON.parse(readFileSync(file, "utf8"))
    );
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

/** 在短暂持有 operations 站点锁后持久化 self-operate/state.json。 */
export async function saveSelfOperateState(
  slug: string,
  actor: string,
  nextState: SelfOperateState
): Promise<SelfOperateState> {
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  const validated = SelfOperateStateSchema.parse({
    ...(nextState.last_cycle_at ? { last_cycle_at: nextState.last_cycle_at } : {}),
    ...(nextState.last_cycle_id ? { last_cycle_id: nextState.last_cycle_id } : {}),
    ...(nextState.last_snapshot_date
      ? { last_snapshot_date: nextState.last_snapshot_date }
      : {}),
    ...(nextState.last_error
      ? { last_error: clampText(nextState.last_error, 500) }
      : {}),
  });
  return withSiteJobLock(slug, "operations", actor, async () => {
    writeJson(stateFilePath(paths), validated);
    return validated;
  });
}

/** 只读读取 self-operate/ledger.json，文件缺失时不创建目录并返回空数组。 */
function readStoredLedger(paths: TenantWorkspacePaths): OpsProposal[] {
  const file = ledgerFilePath(paths);
  if (!existsSync(file)) return [];
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    const items = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as { proposals?: unknown }).proposals)
        ? (raw as { proposals: unknown[] }).proposals
        : [];
    const result: OpsProposal[] = [];
    const seen = new Set<string>();
    for (const entry of items) {
      const parsed = OpsProposalSchema.safeParse(entry);
      if (!parsed.success) continue;
      if (seen.has(parsed.data.id)) continue;
      seen.add(parsed.data.id);
      result.push(parsed.data);
    }
    return result;
  } catch {
    return [];
  }
}

/** 只读读取指定周期的周期报告，不存在或校验失败时返回 undefined。 */
function readCycleReport(
  paths: TenantWorkspacePaths,
  cycleId?: string
): SelfOperateCycleReport | undefined {
  if (!cycleId || !/^[a-zA-Z0-9._-]+$/.test(cycleId)) return undefined;
  const file = cycleReportFilePath(paths, cycleId);
  if (!existsSync(file)) return undefined;
  try {
    const parsed = SelfOperateCycleReportSchema.safeParse(
      JSON.parse(readFileSync(file, "utf8"))
    );
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** 只读读取磁盘中已持久化的 SEO 修复建议条目，用于零开销对账。 */
function readSeoFixProposalsFromDisk(paths: TenantWorkspacePaths): SeoFixProposalItem[] {
  const file = join(paths.draftsDir, SEO_FIX_PROPOSALS_FILE);
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const list = (parsed as { proposals?: unknown }).proposals;
    if (!Array.isArray(list)) return [];
    const valid: SeoFixProposalItem[] = [];
    for (const item of list) {
      const checked = SeoFixProposalItemSchema.safeParse(item);
      if (checked.success) valid.push(checked.data);
    }
    return valid;
  } catch {
    return [];
  }
}

/** 只读读取磁盘中缓存的文章选题列表，供批准选题时获取完整版式与关键词参数。 */
function readTopicsCacheFromDisk(paths: TenantWorkspacePaths): ArticleTopicSuggestion[] {
  const file = join(paths.dossierDir, "articles", TOPICS_CACHE_FILE);
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { topics?: unknown }).topics)
        ? (parsed as { topics: unknown[] }).topics
        : [];
    const valid: ArticleTopicSuggestion[] = [];
    for (const item of list) {
      const checked = ArticleTopicSuggestionSchema.safeParse(item);
      if (checked.success) valid.push(checked.data);
    }
    return valid;
  } catch {
    return [];
  }
}

/** 安全加载维护飞轮快照（用于读取 FAQ 草案），不触发任何巡检执行。 */
async function readMaintenanceSnapshotSafe(
  slug: string
): Promise<MaintenanceExecutionSummary | null> {
  try {
    const { getMaintenanceSnapshot } = await import("./admin-service");
    return await getMaintenanceSnapshot(slug);
  } catch {
    return null;
  }
}

/** 在维护快照中按档案无关去重键定位对应的实时 FAQ 草案条目。 */
function findMatchingFaqDraft(
  proposal: OpsProposal,
  drafts: ReadonlyArray<FaqDraftProposalItem>,
  defaultLocale: string
): FaqDraftProposalItem | undefined {
  for (const draft of drafts) {
    const defaultQ = pickDefaultQuestion(draft.proposedFaq.question, defaultLocale);
    if (computeFaqDraftDedupeKey(draft.productSlug, defaultQ) === proposal.dedupe_key) {
      return draft;
    }
  }
  for (const draft of drafts) {
    for (const q of Object.values(draft.proposedFaq.question)) {
      if (computeFaqDraftDedupeKey(draft.productSlug, q) === proposal.dedupe_key) {
        return draft;
      }
    }
  }
  return undefined;
}

/** 计算单条提案的确定性优先级权重（数值越小越靠前）。 */
function proposalPriorityRank(proposal: OpsProposal): number {
  if (proposal.risk_tier === "manual_only") return 4;
  if (
    proposal.risk_tier === "auto_safe" ||
    proposal.signals.some(
      (s) => s.kind === "link_check" || s.detail.includes("(blocker)")
    )
  ) {
    return 0;
  }
  if (
    proposal.signals.some(
      (s) => s.detail.includes("(warning)") || s.kind === "inquiry"
    )
  ) {
    return 1;
  }
  if (proposal.source === "faq_draft" || proposal.source === "seo_fix") {
    return 2;
  }
  return 3;
}

/** 按状态（pending → applied → dismissed → expired）、严重度优先级与首次出现时间确定性排序。 */
function sortOpsProposals(list: ReadonlyArray<OpsProposal>): OpsProposal[] {
  return [...list].sort((a, b) => {
    const stateDiff = STATE_SORT_RANK[a.state] - STATE_SORT_RANK[b.state];
    if (stateDiff !== 0) return stateDiff;
    const priorityDiff = proposalPriorityRank(a) - proposalPriorityRank(b);
    if (priorityDiff !== 0) return priorityDiff;
    const seenDiff = a.first_seen_at.localeCompare(b.first_seen_at);
    if (seenDiff !== 0) return seenDiff;
    return a.id.localeCompare(b.id);
  });
}

/** 统计运营提案台账按状态分布的数量。 */
function countProposalsByState(proposals: ReadonlyArray<OpsProposal>): OpsProposalCounts {
  const counts: OpsProposalCounts = {
    pending: 0,
    applied: 0,
    dismissed: 0,
    expired: 0,
  };
  for (const item of proposals) {
    counts[item.state] += 1;
  }
  return counts;
}

/** 将台账条目与 SEO 修复建议、维护飞轮 FAQ 草案及已发布文章实时对账（纯内存计算，不写盘）。 */
async function reconcileProposalsAgainstLiveStores(
  root: string,
  slug: string,
  paths: TenantWorkspacePaths,
  proposals: ReadonlyArray<OpsProposal>,
  preloadedMaintenance?: MaintenanceExecutionSummary | null
): Promise<OpsProposal[]> {
  if (proposals.length === 0) return [];

  const needsSeo = proposals.some((p) => p.source === "seo_fix");
  const needsFaq = proposals.some((p) => p.source === "faq_draft");
  const needsArticles = proposals.some(
    (p) =>
      p.state === "applied" &&
      !p.effective_at &&
      (p.source === "article_topic" || p.dedupe_key.startsWith("article_topic:"))
  );

  const seoById = new Map<string, SeoFixProposalItem>();
  if (needsSeo) {
    for (const item of readSeoFixProposalsFromDisk(paths)) {
      seoById.set(item.id, item);
    }
  }

  const maintenance = needsFaq
    ? preloadedMaintenance !== undefined
      ? preloadedMaintenance
      : await readMaintenanceSnapshotSafe(slug)
    : null;
  const faqDrafts = maintenance?.proposals ?? [];
  const defaultLocale = needsFaq ? readDefaultLocaleSafe(paths) : "en";

  const publishedArticleByOriginRef = new Map<string, string>();
  if (needsArticles) {
    for (const article of readWorkspaceArticles(root, slug)) {
      if (article.status === "published" && article.originRef) {
        const effectiveAt = article.publishedAt || article.updatedAt;
        if (effectiveAt && !publishedArticleByOriginRef.has(article.originRef)) {
          publishedArticleByOriginRef.set(article.originRef, effectiveAt);
        }
      }
    }
  }

  const nowIso = new Date().toISOString();
  const reconciled = proposals.map((proposal): OpsProposal => {
    let next = proposal;

    if (next.source === "seo_fix") {
      const liveSeo = seoById.get(next.source_id);
      if (liveSeo) {
        if (liveSeo.status === "applied" && next.state !== "applied") {
          const appliedAt = liveSeo.applied_at ?? nowIso;
          next = {
            ...next,
            state: "applied",
            decided_at: next.decided_at ?? appliedAt,
            effective_at: next.effective_at ?? appliedAt,
          };
        } else if (liveSeo.status === "dismissed" && next.state !== "dismissed") {
          next = {
            ...next,
            state: "dismissed",
            decided_at: next.decided_at ?? liveSeo.dismissed_at ?? nowIso,
          };
        }
      }
    } else if (next.source === "faq_draft" && faqDrafts.length > 0) {
      const matchedDraft = findMatchingFaqDraft(next, faqDrafts, defaultLocale);
      if (matchedDraft) {
        if (matchedDraft.status === "approved" && next.state !== "applied") {
          const appliedAt = maintenance?.executed_at ?? nowIso;
          next = {
            ...next,
            state: "applied",
            decided_at: next.decided_at ?? appliedAt,
            effective_at: next.effective_at ?? appliedAt,
          };
        } else if (matchedDraft.status === "rejected" && next.state !== "dismissed") {
          next = {
            ...next,
            state: "dismissed",
            decided_at: next.decided_at ?? matchedDraft.rejected_at ?? nowIso,
            ...(matchedDraft.rejected_reason && !next.dismiss_reason
              ? { dismiss_reason: clampText(matchedDraft.rejected_reason, 300) }
              : {}),
          };
        }
      }
    }

    if (
      next.state === "applied" &&
      !next.effective_at &&
      (next.source === "article_topic" || next.dedupe_key.startsWith("article_topic:"))
    ) {
      const effectiveAt = publishedArticleByOriginRef.get(`ops-proposal:${next.id}`);
      if (effectiveAt) {
        next = { ...next, effective_at: effectiveAt };
      }
    }

    return next;
  });

  return sortOpsProposals(reconciled);
}

/** 汇总看板响应中的核心运营信号摘要。 */
function extractSignalsSummary(
  analytics: SiteAnalyticsDashboardResponse
): SelfOperateSignalsSummary {
  const crawlerHits30d = analytics.dailyCrawlers.reduce(
    (sum, bucket) => sum + bucket.botHits,
    0
  );
  return {
    seo_score: analytics.eightLayer.weightedScore,
    zero_crawl_pages: analytics.zeroCrawlPages.length,
    inquiries_30d: analytics.inquiryAttribution.last30d,
    crawler_hits_30d: crawlerHits30d,
  };
}

/** 提取提案批准时记录的观测基线指标。 */
function extractBaseline(
  analytics: SiteAnalyticsDashboardResponse
): OpsProposalBaseline {
  const summary = extractSignalsSummary(analytics);
  return {
    seo_score: summary.seo_score ?? 0,
    crawler_hits_30d: summary.crawler_hits_30d,
    inquiries_30d: summary.inquiries_30d,
  };
}

/** 判断异常是否属于每站日额度耗尽或 429 限流错误。 */
function isQuotaExhaustedError(error: unknown): boolean {
  if (error instanceof AdminHttpError && error.status === 429) return true;
  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    (error as { status?: unknown }).status === 429
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /限额|额度|quota|429/i.test(message);
}

/** 生成与风险档位匹配的 SEO 修复建议档位标签。 */
function classifySeoFixRiskTier(item: SeoFixProposalItem): OpsRiskTier {
  if (!item.auto_applicable) return "manual_only";
  if (item.kind === "internal_link") return "auto_safe";
  return "needs_approval";
}

/** 合并信号列表并去重截断至契约上限 8 条。 */
function mergeSignals(
  base: ReadonlyArray<OpsProposalSignal>,
  extra: ReadonlyArray<OpsProposalSignal>
): OpsProposalSignal[] {
  const result: OpsProposalSignal[] = [];
  const seen = new Set<string>();
  for (const sig of [...base, ...extra]) {
    const key = `${sig.kind}:${sig.detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ kind: sig.kind, detail: clampText(sig.detail, 300) });
    if (result.length >= 8) break;
  }
  return result;
}

/** 将 FAQ 草案条目映射为统一运营提案候选结构。 */
function mapFaqDraftToCandidate(
  draft: FaqDraftProposalItem,
  defaultLocale: string,
  cycleId: string,
  nowIso: string
): OpsProposal {
  const defaultQ = pickDefaultQuestion(draft.proposedFaq.question, defaultLocale);
  const defaultA = pickDefaultQuestion(draft.proposedFaq.answer, defaultLocale);
  const sourceId = computeFaqDraftStableSourceId(draft.productSlug, defaultQ);
  const dedupeKey = computeFaqDraftDedupeKey(draft.productSlug, defaultQ);
  const sourceRefs = draft.groundedSourceRefs
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 3);
  const signal: OpsProposalSignal =
    draft.source === "inquiry"
      ? {
          kind: "inquiry",
          detail: clampText(`买家询盘转化的待审 FAQ 草案（产品：${draft.productSlug}）`, 300),
        }
      : {
          kind: "audit",
          detail: clampText(
            `维护飞轮 FAQ 草案（产品：${draft.productSlug}，依据：${sourceRefs.join("、") || "核验档案"}）`,
            300
          ),
        };

  return OpsProposalSchema.parse({
    id: `faq_draft:${sourceId}`,
    source: "faq_draft",
    source_id: sourceId,
    dedupe_key: dedupeKey,
    title: clampText(defaultQ || `产品 ${draft.productSlug} 待审 FAQ`, 240),
    summary: clampText(
      defaultA
        ? `产品 ${draft.productSlug} 问答草稿：${defaultA}`
        : `针对产品 ${draft.productSlug} 的待审多语 FAQ 草案。`,
      800
    ),
    signals: [signal],
    risk_tier: "needs_approval",
    target_route: clampText(`/${defaultLocale}/products/${draft.productSlug}`, 240),
    state: "pending",
    first_seen_at: nowIso,
    last_seen_cycle: cycleId,
    observe_days: DEFAULT_OBSERVE_DAYS,
  });
}

/** 将文章选题建议映射为统一运营提案候选结构。 */
function mapArticleTopicToCandidate(
  topic: ArticleTopicSuggestion,
  defaultLocale: string,
  cycleId: string,
  nowIso: string
): OpsProposal {
  const dedupeKey = computeArticleTopicDedupeKey(
    topic.target_keyword,
    topic.related_product_slugs
  );
  const signalKind: OpsProposalSignal["kind"] =
    topic.origin === "inquiry" ? "inquiry" : "audit";
  const signals: OpsProposalSignal[] = [
    {
      kind: signalKind,
      detail: clampText(topic.reason || `目标词：${topic.target_keyword}`, 300),
    },
  ];
  const summaryParts = [
    topic.angle,
    `目标词：${topic.target_keyword}`,
    `推荐版式：${topic.recommended_layout}`,
    topic.related_product_slugs.length > 0
      ? `关联产品：${topic.related_product_slugs.join(", ")}`
      : "",
  ].filter(Boolean);

  return OpsProposalSchema.parse({
    id: `article_topic:${topic.id}`,
    source: "article_topic",
    source_id: topic.id,
    dedupe_key: dedupeKey,
    title: clampText(topic.topic, 240),
    summary: clampText(summaryParts.join(" · "), 800),
    signals,
    risk_tier: "needs_approval",
    target_route: clampText(`/${defaultLocale}/articles`, 240),
    state: "pending",
    first_seen_at: nowIso,
    last_seen_cycle: cycleId,
    observe_days: DEFAULT_OBSERVE_DAYS,
  });
}

/** 将 SEO/GEO 修复建议映射为统一运营提案候选结构。 */
function mapSeoFixToCandidate(
  item: SeoFixProposalItem,
  zeroCrawlSet: ReadonlySet<string>,
  cycleId: string,
  nowIso: string
): OpsProposal {
  const dedupeKey =
    item.payload.kind === "article_topic"
      ? computeArticleTopicDedupeKey(
          item.payload.target_keyword,
          item.payload.related_product_slugs
        )
      : `seo_fix:${item.id}`;

  const primarySignal: OpsProposalSignal =
    item.kind === "internal_link"
      ? {
          kind: "link_check",
          detail: clampText(`${item.layer} (${item.severity}): ${item.expected_impact}`, 300),
        }
      : {
          kind: "audit",
          detail: clampText(`${item.layer} (${item.severity}): ${item.expected_impact}`, 300),
        };
  const signals: OpsProposalSignal[] = [primarySignal];
  if (item.target_route && zeroCrawlSet.has(item.target_route)) {
    signals.push({
      kind: "crawler",
      detail: clampText(`近 30 天零爬虫抓取页面：${item.target_route}`, 300),
    });
  }

  return OpsProposalSchema.parse({
    id: `seo_fix:${item.id}`,
    source: "seo_fix",
    source_id: item.id,
    dedupe_key: dedupeKey,
    title: clampText(item.title, 240),
    summary: clampText(item.description, 800),
    signals,
    risk_tier: classifySeoFixRiskTier(item),
    ...(item.target_route ? { target_route: clampText(item.target_route, 240) } : {}),
    state: "pending",
    first_seen_at: nowIso,
    last_seen_cycle: cycleId,
    observe_days: DEFAULT_OBSERVE_DAYS,
  });
}

/** 解析本周期的文件安全周期编号（默认按 UTC 日期构造，确保同日重试复用幂等键且兼容 Windows 文件名）。 */
function resolveCycleId(explicit?: string): string {
  if (explicit) {
    const cleaned = explicit.trim().replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 120);
    if (cleaned) return cleaned;
  }
  return `cycle-${new Date().toISOString().slice(0, 10)}`;
}

/** 轻量级计算指定站点当前待审批运营提案数量，只读且绝不创建目录或文件。 */
export async function countPendingOpsProposals(slug: string): Promise<number> {
  try {
    assertSiteSlug(slug);
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    if (!existsSync(ledgerFilePath(paths))) return 0;
    const stored = readStoredLedger(paths);
    if (stored.length === 0) return 0;
    const reconciled = await reconcileProposalsAgainstLiveStores(root, slug, paths, stored);
    return reconciled.filter((item) => item.state === "pending").length;
  } catch {
    return 0;
  }
}

/** 轻量级读取运维面板展示所需的自运营摘要，只读且绝不创建目录或文件。 */
export async function readSelfOperateSummary(
  slug: string
): Promise<SiteOperationsSelfOperateSummary> {
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  const state = readSelfOperateState(paths);
  const pendingCount = await countPendingOpsProposals(slug);
  return {
    ...(state.last_cycle_at ? { last_cycle_at: state.last_cycle_at } : {}),
    pending_count: pendingCount,
    ...(state.last_error ? { last_error: state.last_error } : {}),
  };
}

/** 读取站点自运营工作台状态与实时对账后的提案台账，只读且不创建 self-operate 目录。 */
export async function readSelfOperate(slug: string): Promise<SelfOperateWorkspace> {
  const paths = assertSelfOperateSiteExists(slug);
  const root = resolveWorkspaceRoot();
  const { enabled, intervalDays } = readScheduleSelfOperateConfig(paths);
  const state = readSelfOperateState(paths);
  const storedLedger = readStoredLedger(paths);
  const proposals = await reconcileProposalsAgainstLiveStores(
    root,
    slug,
    paths,
    storedLedger
  );
  const latestCycle = readCycleReport(paths, state.last_cycle_id);
  const counts = countProposalsByState(proposals);

  return SelfOperateWorkspaceSchema.parse({
    slug,
    enabled,
    interval_days: intervalDays,
    state,
    proposals,
    ...(latestCycle ? { latest_cycle: latestCycle } : {}),
    counts,
  });
}

/** 执行一次完整的站点自运营周期（只产出提案草案与周期报告，绝不修改线上发布指针）。 */
export async function runSelfOperateCycle(
  slug: string,
  actor: string,
  options?: RunSelfOperateCycleOptions
): Promise<SelfOperateCycleReport> {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const cycleId = resolveCycleId(options?.cycleId);
  const startedAt = new Date().toISOString();
  const todayUtc = startedAt.slice(0, 10);
  const resolvedActor = actor.trim() || "system:scheduler";
  const requestedModel = options?.useModel ?? false;
  const errors: string[] = [];

  const prevState = readSelfOperateState(paths);

  // Step 1: 读取信号摘要；站点尚未编译时记录错误并平稳结束周期，不触碰线上发布指针
  let analytics: SiteAnalyticsDashboardResponse;
  try {
    analytics = await getSiteAnalyticsDashboard(slug);
  } catch (error) {
    const message = clampText(
      error instanceof Error ? error.message : "站点尚未编译或数据不可用，无法执行自运营周期",
      500
    );
    const finishedAt = new Date().toISOString();
    const existingLedger = readStoredLedger(paths);
    const report = SelfOperateCycleReportSchema.parse({
      cycle_id: cycleId,
      started_at: startedAt,
      finished_at: finishedAt,
      actor: resolvedActor,
      signals_summary: {
        zero_crawl_pages: 0,
        inquiries_30d: 0,
        crawler_hits_30d: 0,
      },
      added: 0,
      continued: 0,
      expired: 0,
      total_pending: existingLedger.filter((item) => item.state === "pending").length,
      model_calls: 0,
      errors: [message],
    });
    const nextState: SelfOperateState = {
      ...prevState,
      last_cycle_at: finishedAt,
      last_cycle_id: cycleId,
      last_error: message,
    };
    await withSiteJobLock(slug, "operations", resolvedActor, async () => {
      writeJson(cycleReportFilePath(paths, cycleId), report);
      writeJson(stateFilePath(paths), SelfOperateStateSchema.parse(nextState));
    });
    return report;
  }

  const signalsSummary = extractSignalsSummary(analytics);
  const zeroCrawlSet = new Set(analytics.zeroCrawlPages);
  const defaultLocale = readDefaultLocaleSafe(paths);

  // Step 2: 读取现有台账并先与原存储对账，再提取全部已否决选题的去重键
  const preloadedMaintenance = await readMaintenanceSnapshotSafe(slug);
  const prevLedger = await reconcileProposalsAgainstLiveStores(
    root,
    slug,
    paths,
    readStoredLedger(paths),
    preloadedMaintenance
  );
  const excludedTopicKeys = new Set<string>(
    prevLedger
      .filter(
        (item) =>
          item.state === "dismissed" &&
          item.dedupe_key.startsWith("article_topic:")
      )
      .map((item) => item.dedupe_key)
  );

  // SO-05 计量控制：定时触发的模型调用绝不允许绕过任务计量；额度耗尽时自动降级确定性规则
  const metering: SelfOperateMeteringHooks | null = options?.metering
    ? options.metering
    : isTaskStoreConfigured()
      ? { createTask, chargeTask, updateTask }
      : null;

  let effectiveUseModel = requestedModel;
  let quotaExhausted = false;
  let operateTask: TaskItem | null = null;
  let activeMeteredTask = false;
  let chargedCalls = 0;

  if (requestedModel) {
    if (!metering) {
      if (resolvedActor.startsWith("system:")) {
        effectiveUseModel = false;
        errors.push(
          "未配置任务数据库，定时自运营已自动降级为确定性规则（0 次模型调用）"
        );
      }
    } else {
      const activeDeploymentId = deployment(paths)?.active?.id ?? "none";
      const dossierRevision = computeDossierRevision(paths);
      const dedupeKey = createHash("sha256")
        .update(JSON.stringify([cycleId, activeDeploymentId, dossierRevision]))
        .digest("hex");
      const taskRevision = createHash("sha256")
        .update(JSON.stringify([activeDeploymentId, dossierRevision]))
        .digest("hex");

      try {
        operateTask = await metering.createTask({
          tenant: slug,
          actor: resolvedActor,
          kind: "operate",
          revision: taskRevision,
          key: dedupeKey,
        });
        if (operateTask.state === "running") {
          activeMeteredTask = true;
        } else {
          // 同一周期与同版本重跑命中已完成的幂等任务时，不重复调用模型也不重复计费
          effectiveUseModel = false;
        }
      } catch (error) {
        effectiveUseModel = false;
        if (isQuotaExhaustedError(error)) {
          quotaExhausted = true;
          errors.push("本站今日调用次数已达到限额，已退回确定性规则完成周期");
        } else {
          const msg = error instanceof Error ? error.message : String(error);
          errors.push(clampText(`自运营计量任务创建失败，已退回确定性规则：${msg}`, 500));
        }
      }
    }
  }

  let beforeModelCall: (() => Promise<void>) | undefined;
  if (effectiveUseModel && activeMeteredTask && metering && operateTask) {
    const taskRef = operateTask;
    beforeModelCall = async () => {
      if (quotaExhausted || chargedCalls >= MAX_MODEL_CALLS_PER_CYCLE) {
        throw new AdminHttpError(429, "本周期模型调用已达到上限或额度已用尽");
      }
      try {
        await metering.chargeTask(slug, taskRef.id, taskRef.attempts, "mastra");
        chargedCalls += 1;
      } catch (error) {
        if (isQuotaExhaustedError(error)) {
          quotaExhausted = true;
          effectiveUseModel = false;
          const quotaMsg = "本站今日调用次数已达到限额，后续步骤退回确定性规则";
          if (!errors.includes(quotaMsg)) errors.push(quotaMsg);
        } else {
          const msg = error instanceof Error ? error.message : String(error);
          errors.push(clampText(`模型计量扣费失败，已跳过模型调用：${msg}`, 500));
        }
        throw error;
      }
    };
  }

  let modelCalls = 0;

  try {
    // Step 3: 调用无会话 SEO 修复建议内核
    const seoResult = await generateSeoFixProposalsKernel(slug, resolvedActor, {
      polish: effectiveUseModel && !quotaExhausted,
      ...(beforeModelCall ? { beforeModelCall } : {}),
    });
    if (seoResult.model_called) {
      modelCalls += 1;
    }
    if (seoResult.model_error && !isQuotaExhaustedError(new Error(seoResult.model_error))) {
      errors.push(clampText(`SEO 文案润色降级：${seoResult.model_error}`, 500));
    }

    // Step 4: 两次内核调用间续租心跳，避免 120 秒租约超时
    if (activeMeteredTask && metering && operateTask) {
      try {
        await metering.updateTask(slug, operateTask.id, operateTask.attempts, {});
      } catch {
        // 心跳异常不中断已完成的确定性周期
      }
    }

    // Step 5: 调用无会话文章选题内核，并传入历史已否决选题去重键
    const topicsResult = await suggestArticleTopicsKernel(slug, {
      useModel: effectiveUseModel && !quotaExhausted,
      excludedKeys: excludedTopicKeys,
      ...(beforeModelCall ? { beforeModelCall } : {}),
    });
    if (topicsResult.model_called) {
      modelCalls += 1;
    }
    if (
      topicsResult.model_error &&
      !isQuotaExhaustedError(new Error(topicsResult.model_error))
    ) {
      errors.push(clampText(`文章选题模型降级：${topicsResult.model_error}`, 500));
    }

    // Step 6: 只读读取维护飞轮待审 FAQ 草案，绝不触发 executeSiteMaintenance
    const maintenanceSnapshot =
      preloadedMaintenance ?? (await readMaintenanceSnapshotSafe(slug));

    // Step 7: 将三来源映射并去重合并入台账
    const nowIso = new Date().toISOString();
    const candidatesByDedupe = new Map<string, OpsProposal>();
    const activeFaqAllLocaleKeys = new Set<string>();
    const faqDedupeByLocaleKey = new Map<string, string>();

    // 7a. 先纳入待审 FAQ 草案（使用档案无关的 dedupe_key 与稳定 source_id）
    for (const draft of maintenanceSnapshot?.proposals ?? []) {
      if (draft.status !== "draft_pending_review") continue;
      const candidate = mapFaqDraftToCandidate(draft, defaultLocale, cycleId, nowIso);
      if (!candidatesByDedupe.has(candidate.dedupe_key)) {
        candidatesByDedupe.set(candidate.dedupe_key, candidate);
      }
      activeFaqAllLocaleKeys.add(candidate.dedupe_key);
      faqDedupeByLocaleKey.set(candidate.dedupe_key, candidate.dedupe_key);
      for (const q of Object.values(draft.proposedFaq.question)) {
        const localeKey = computeFaqDraftDedupeKey(draft.productSlug, q);
        activeFaqAllLocaleKeys.add(localeKey);
        faqDedupeByLocaleKey.set(localeKey, candidate.dedupe_key);
      }
    }

    // 记录台账中已存在的 FAQ 草案去重键（含已批准/已否决），防止重叠的 SEO FAQ 重复入账
    const existingFaqDedupeKeys = new Set<string>(
      prevLedger
        .filter((item) => item.source === "faq_draft")
        .map((item) => item.dedupe_key)
    );

    // 7b. 纳入文章选题建议（优先于 SEO 修复建议中的 article_topic 载荷，使其支持直接生成草稿）
    for (const topic of topicsResult.topics) {
      const candidate = mapArticleTopicToCandidate(topic, defaultLocale, cycleId, nowIso);
      if (!candidatesByDedupe.has(candidate.dedupe_key)) {
        candidatesByDedupe.set(candidate.dedupe_key, candidate);
      }
    }

    // 7c. 纳入待处理的 SEO 修复建议，并与重叠的 FAQ 草案及文章选题合并去重
    for (const seoItem of seoResult.proposals) {
      if (seoItem.status !== "pending") continue;

      if (seoItem.payload.kind === "faq_coverage") {
        const faqPayload = seoItem.payload;
        const faqCandidateKeys = [
          computeFaqDraftDedupeKey(
            faqPayload.product_slug,
            pickDefaultQuestion(faqPayload.question, defaultLocale)
          ),
          ...Object.values(faqPayload.question).map((q) =>
            computeFaqDraftDedupeKey(faqPayload.product_slug, q)
          ),
        ];
        const matchedLocaleKey = faqCandidateKeys.find((key) =>
          activeFaqAllLocaleKeys.has(key)
        );
        if (matchedLocaleKey) {
          const canonicalFaqKey = faqDedupeByLocaleKey.get(matchedLocaleKey);
          if (canonicalFaqKey) {
            const existing = candidatesByDedupe.get(canonicalFaqKey);
            if (existing) {
              candidatesByDedupe.set(canonicalFaqKey, {
                ...existing,
                signals: mergeSignals(existing.signals, [
                  {
                    kind: "audit",
                    detail: clampText(
                      `${seoItem.layer} (${seoItem.severity}): ${seoItem.expected_impact}`,
                      300
                    ),
                  },
                ]),
              });
            }
          }
          continue;
        }
        if (faqCandidateKeys.some((key) => existingFaqDedupeKeys.has(key))) {
          continue;
        }
      }

      const candidate = mapSeoFixToCandidate(seoItem, zeroCrawlSet, cycleId, nowIso);
      const existingByDedupe = candidatesByDedupe.get(candidate.dedupe_key);
      if (existingByDedupe) {
        // 同一 article_topic 同时出现在 SEO 诊断与选题推荐时合并为单条并保留双方信号
        candidatesByDedupe.set(candidate.dedupe_key, {
          ...existingByDedupe,
          signals: mergeSignals(existingByDedupe.signals, candidate.signals),
        });
        continue;
      }
      candidatesByDedupe.set(candidate.dedupe_key, candidate);
    }

    // 7d. 与历史台账合并：永久保留 dismissed 与 applied，延续 pending，标记缺失项为 expired
    const dismissedByDedupe = new Set<string>();
    const dismissedById = new Set<string>();
    const preservedEntries: OpsProposal[] = [];
    const seenDedupeKeys = new Set<string>();
    const seenIds = new Set<string>();
    const prevPendingByDedupe = new Map<string, OpsProposal>();
    const prevPendingById = new Map<string, OpsProposal>();
    const prevExpiredByDedupe = new Map<string, OpsProposal>();
    const prevExpiredById = new Map<string, OpsProposal>();

    for (const item of prevLedger) {
      if (item.state === "dismissed") {
        dismissedByDedupe.add(item.dedupe_key);
        dismissedById.add(item.id);
        preservedEntries.push(item);
        seenDedupeKeys.add(item.dedupe_key);
        seenIds.add(item.id);
      } else if (item.state === "applied") {
        preservedEntries.push(item);
        seenDedupeKeys.add(item.dedupe_key);
        seenIds.add(item.id);
      } else if (item.state === "pending") {
        prevPendingByDedupe.set(item.dedupe_key, item);
        prevPendingById.set(item.id, item);
      } else {
        prevExpiredByDedupe.set(item.dedupe_key, item);
        prevExpiredById.set(item.id, item);
      }
    }

    const nextEntries: OpsProposal[] = [...preservedEntries];
    const matchedPrevPendingIds = new Set<string>();
    const matchedPrevExpiredIds = new Set<string>();
    let added = 0;
    let continued = 0;
    let expired = 0;

    for (const candidate of candidatesByDedupe.values()) {
      if (
        dismissedByDedupe.has(candidate.dedupe_key) ||
        dismissedById.has(candidate.id) ||
        seenDedupeKeys.has(candidate.dedupe_key) ||
        seenIds.has(candidate.id)
      ) {
        continue;
      }

      const prevPending =
        prevPendingByDedupe.get(candidate.dedupe_key) ??
        prevPendingById.get(candidate.id);
      if (prevPending) {
        matchedPrevPendingIds.add(prevPending.id);
        const merged = OpsProposalSchema.parse({
          ...prevPending,
          source: candidate.source,
          source_id: candidate.source_id,
          dedupe_key: candidate.dedupe_key,
          title: candidate.title,
          summary: candidate.summary,
          signals: candidate.signals,
          risk_tier: candidate.risk_tier,
          ...(candidate.target_route
            ? { target_route: candidate.target_route }
            : {}),
          state: "pending",
          last_seen_cycle: cycleId,
        });
        nextEntries.push(merged);
        seenDedupeKeys.add(merged.dedupe_key);
        seenIds.add(merged.id);
        continued += 1;
        continue;
      }

      const prevExpired =
        prevExpiredByDedupe.get(candidate.dedupe_key) ??
        prevExpiredById.get(candidate.id);
      if (prevExpired) {
        matchedPrevExpiredIds.add(prevExpired.id);
        const revived = OpsProposalSchema.parse({
          ...prevExpired,
          source: candidate.source,
          source_id: candidate.source_id,
          dedupe_key: candidate.dedupe_key,
          title: candidate.title,
          summary: candidate.summary,
          signals: candidate.signals,
          risk_tier: candidate.risk_tier,
          ...(candidate.target_route
            ? { target_route: candidate.target_route }
            : {}),
          state: "pending",
          last_seen_cycle: cycleId,
        });
        nextEntries.push(revived);
        seenDedupeKeys.add(revived.dedupe_key);
        seenIds.add(revived.id);
        added += 1;
        continue;
      }

      nextEntries.push(candidate);
      seenDedupeKeys.add(candidate.dedupe_key);
      seenIds.add(candidate.id);
      added += 1;
    }

    for (const prev of prevLedger) {
      if (prev.state === "pending" && !matchedPrevPendingIds.has(prev.id)) {
        if (!seenIds.has(prev.id)) {
          nextEntries.push({ ...prev, state: "expired" });
          seenIds.add(prev.id);
          seenDedupeKeys.add(prev.dedupe_key);
          expired += 1;
        }
      } else if (prev.state === "expired" && !matchedPrevExpiredIds.has(prev.id)) {
        if (!seenIds.has(prev.id)) {
          nextEntries.push(prev);
          seenIds.add(prev.id);
          seenDedupeKeys.add(prev.dedupe_key);
        }
      }
    }

    const sortedLedger = sortOpsProposals(nextEntries);
    const totalPending = sortedLedger.filter((item) => item.state === "pending").length;
    const finishedAt = new Date().toISOString();

    const report = SelfOperateCycleReportSchema.parse({
      cycle_id: cycleId,
      started_at: startedAt,
      finished_at: finishedAt,
      actor: resolvedActor,
      signals_summary: signalsSummary,
      added,
      continued,
      expired,
      total_pending: totalPending,
      model_calls: modelCalls,
      ...(quotaExhausted ? { quota_exhausted: true } : {}),
      errors: errors.slice(0, 50),
    });

    const nextState: SelfOperateState = SelfOperateStateSchema.parse({
      last_cycle_at: finishedAt,
      last_cycle_id: cycleId,
      last_snapshot_date: todayUtc,
      ...(errors.length > 0 ? { last_error: clampText(errors[0], 500) } : {}),
    });

    await withSiteJobLock(slug, "operations", resolvedActor, async () => {
      writeJson(ledgerFilePath(paths), sortedLedger);
      writeJson(cycleReportFilePath(paths, cycleId), report);
      writeJson(stateFilePath(paths), nextState);
    });

    if (activeMeteredTask && metering && operateTask) {
      try {
        await metering.updateTask(slug, operateTask.id, operateTask.attempts, {
          state: "complete",
          stage: quotaExhausted
            ? "自运营周期完成（额度用尽，已退回确定性规则）"
            : "自运营周期完成",
        });
      } catch {
        // 落盘结果已提交，任务终态写入失败不回滚已生成的台账
      }
    }

    return report;
  } catch (error) {
    const message = clampText(
      error instanceof Error ? error.message : "自运营周期执行异常",
      500
    );
    if (activeMeteredTask && metering && operateTask) {
      try {
        await metering.updateTask(slug, operateTask.id, operateTask.attempts, {
          state: "failed",
          stage: "自运营周期失败",
          error: message,
        });
      } catch {
        // 忽略任务终态回写失败
      }
    }
    throw error;
  }
}

/** 管理员批量批准或否决运营提案，先复核权限与实时对账，再按 faq_draft → seo_fix → article_topic 安全顺序分发执行。 */
export async function decideOpsProposals(
  slug: string,
  session: SessionProfile,
  rawAction: Extract<SelfOperateAction, { action: "approve" | "dismiss" }>
): Promise<SelfOperateWorkspace> {
  requireTaskAdmin(session.username);
  const paths = assertSelfOperateSiteExists(slug);
  const parsedAction = SelfOperateActionSchema.parse(rawAction);
  if (parsedAction.action === "run") {
    throw new AdminHttpError(400, "审批接口仅支持 approve 或 dismiss 动作");
  }

  const root = resolveWorkspaceRoot();
  const storedLedger = readStoredLedger(paths);
  const reconciled = await reconcileProposalsAgainstLiveStores(
    root,
    slug,
    paths,
    storedLedger
  );

  const byId = new Map(reconciled.map((item) => [item.id, item]));
  const uniqueIds = Array.from(new Set(parsedAction.ids));
  const targets: OpsProposal[] = [];

  for (const id of uniqueIds) {
    const found = byId.get(id);
    if (!found) {
      throw new AdminHttpError(400, `未找到运营提案 "${id}"`);
    }
    if (found.state !== "pending") {
      throw new AdminHttpError(400, `运营提案 "${found.title}" 当前不是待审状态`);
    }
    if (parsedAction.action === "approve" && found.risk_tier === "manual_only") {
      throw new AdminHttpError(
        400,
        `运营提案 "${found.title}" 属于仅人工处理项，请前往原工作台操作`
      );
    }
    targets.push(found);
  }

  const defaultLocale = readDefaultLocaleSafe(paths);
  const { batchFaqProposals, getMaintenanceSnapshot } =
    await import("./admin-service");

  const updatedById = new Map<string, OpsProposal>(
    reconciled.map((item) => [item.id, item])
  );
  const decidedAt = new Date().toISOString();
  let ledgerDirty = false;

  try {
    if (parsedAction.action === "approve") {
      let baseline: OpsProposalBaseline | undefined;
      try {
        const analytics = await getSiteAnalyticsDashboard(slug);
        baseline = extractBaseline(analytics);
      } catch {
        baseline = undefined;
      }

      const faqTargets = targets.filter((t) => t.source === "faq_draft");
      const seoTargets = targets.filter((t) => t.source === "seo_fix");
      const topicTargets = targets.filter((t) => t.source === "article_topic");

      // 1. 先原子批量批准 FAQ 草案，单次核验快照、单次热发布并避免后续 SEO 修复触发 409 snapshot_stale
      if (faqTargets.length > 0) {
        const snapshot = await getMaintenanceSnapshot(slug);
        const liveIds: string[] = [];
        for (const item of faqTargets) {
          const liveDraft = snapshot
            ? findMatchingFaqDraft(item, snapshot.proposals, defaultLocale)
            : undefined;
          if (!liveDraft) {
            throw new AdminHttpError(
              409,
              `未找到 FAQ 草案「${item.title}」的实时记录，请刷新后重试`
            );
          }
          if (liveDraft.status !== "draft_pending_review") {
            throw new AdminHttpError(
              409,
              `FAQ 草案「${item.title}」状态已变更，请刷新后重试`
            );
          }
          liveIds.push(liveDraft.id);
        }
        await batchFaqProposals(
          slug,
          "batch_approve",
          liveIds,
          undefined,
          session.username
        );
        const appliedAt = new Date().toISOString();
        for (const item of faqTargets) {
          updatedById.set(item.id, {
            ...item,
            state: "applied",
            decided_at: decidedAt,
            decided_by: session.username,
            effective_at: appliedAt,
            ...(baseline ? { baseline } : {}),
          });
        }
        ledgerDirty = true;
      }

      // 2. 再批量应用可执行 SEO/GEO 修复建议（立即热发布上线）
      if (seoTargets.length > 0) {
        const applyResult = await applySeoFixProposals(
          slug,
          session,
          seoTargets.map((item) => item.source_id)
        );
        const appliedSourceIds = new Set(applyResult.applied_ids);
        const appliedAt = new Date().toISOString();
        const skippedItems: OpsProposal[] = [];
        for (const item of seoTargets) {
          if (!appliedSourceIds.has(item.source_id)) {
            skippedItems.push(item);
            continue;
          }
          updatedById.set(item.id, {
            ...item,
            state: "applied",
            decided_at: decidedAt,
            decided_by: session.username,
            effective_at: appliedAt,
            ...(baseline ? { baseline } : {}),
          });
          ledgerDirty = true;
        }
        if (skippedItems.length > 0) {
          throw new AdminHttpError(
            409,
            `SEO 修复建议「${skippedItems[0].title}」未能应用，请刷新后检查原工作台状态`
          );
        }
      }

      // 3. 最后生成文章草稿（仅生成 draft，不修改线上发布指针，effective_at 留空待发布后对账补齐）
      if (topicTargets.length > 0) {
        const cachedTopics = readTopicsCacheFromDisk(paths);
        for (const item of topicTargets) {
          const cached =
            cachedTopics.find((t) => t.id === item.source_id) ??
            cachedTopics.find(
              (t) =>
                computeArticleTopicDedupeKey(
                  t.target_keyword,
                  t.related_product_slugs
                ) === item.dedupe_key
            );
          await generateSiteArticle(slug, session, {
            action: "generate",
            topic: clampText(cached?.topic ?? item.title, 240),
            angle: clampText(cached?.angle ?? item.summary, 400),
            ...(cached?.category ? { category: cached.category } : {}),
            ...(cached?.recommended_layout
              ? { layout: cached.recommended_layout }
              : {}),
            ...(cached?.related_product_slugs.length
              ? { related_product_slugs: cached.related_product_slugs }
              : {}),
            origin: cached?.origin ?? "ai-topic",
            origin_ref: `ops-proposal:${item.id}`,
          });
          updatedById.set(item.id, {
            ...item,
            state: "applied",
            decided_at: decidedAt,
            decided_by: session.username,
            ...(baseline ? { baseline } : {}),
          });
          ledgerDirty = true;
        }
      }
    } else {
      const trimmedReason = parsedAction.reason?.trim()
        ? clampText(parsedAction.reason.trim(), 300)
        : undefined;
      const seoTargets = targets.filter((t) => t.source === "seo_fix");
      const faqTargets = targets.filter((t) => t.source === "faq_draft");
      const topicTargets = targets.filter((t) => t.source === "article_topic");

      if (seoTargets.length > 0) {
        await dismissSeoFixProposals(
          slug,
          session,
          seoTargets.map((item) => item.source_id)
        );
        for (const item of seoTargets) {
          updatedById.set(item.id, {
            ...item,
            state: "dismissed",
            decided_at: decidedAt,
            decided_by: session.username,
            ...(trimmedReason ? { dismiss_reason: trimmedReason } : {}),
          });
        }
        ledgerDirty = true;
      }

      if (faqTargets.length > 0) {
        const snapshot = await getMaintenanceSnapshot(slug);
        const liveIds = Array.from(
          new Set(
            faqTargets
              .map((item) =>
                snapshot
                  ? findMatchingFaqDraft(item, snapshot.proposals, defaultLocale)
                  : undefined
              )
              .filter(
                (draft): draft is FaqDraftProposalItem =>
                  Boolean(draft && draft.status === "draft_pending_review")
              )
              .map((draft) => draft.id)
          )
        );
        if (liveIds.length > 0) {
          await batchFaqProposals(
            slug,
            "batch_reject",
            liveIds,
            trimmedReason,
            session.username
          );
        }
        for (const item of faqTargets) {
          updatedById.set(item.id, {
            ...item,
            state: "dismissed",
            decided_at: decidedAt,
            decided_by: session.username,
            ...(trimmedReason ? { dismiss_reason: trimmedReason } : {}),
          });
        }
        ledgerDirty = true;
      }

      if (topicTargets.length > 0) {
        for (const item of topicTargets) {
          updatedById.set(item.id, {
            ...item,
            state: "dismissed",
            decided_at: decidedAt,
            decided_by: session.username,
            ...(trimmedReason ? { dismiss_reason: trimmedReason } : {}),
          });
        }
        ledgerDirty = true;
      }
    }
  } finally {
    if (ledgerDirty) {
      const nextLedger = sortOpsProposals(Array.from(updatedById.values()));
      await withSiteJobLock(slug, "operations", session.username, async () => {
        writeJson(ledgerFilePath(paths), nextLedger);
      });
    }
  }

  return readSelfOperate(slug);
}
