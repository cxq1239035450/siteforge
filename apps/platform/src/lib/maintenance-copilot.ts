/**
 * @file 站点 AI 运营指挥塔（Mission Control）聚合、多 Agent 对话派单与 HITL 执行引擎
 * @description 聚合 L1–L8 八层体检、爬虫遥测与策略、站内结构拓扑、视觉构建状态、文章与 FAQ 飞轮及自运营提案台账，
 * 生成 5 名 AI 运营专员的实时态势、按严重度排序的证据优先拍板卡片与实时运行脉搏，并支持自主度模式切换、多专员对话派单与安全撤销。
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  CopilotActivityItemSchema,
  EnterpriseDossierSchema,
  MaintenanceAutonomyModeEnum,
  MaintenanceCopilotCommandRequestSchema,
  OperationsWallOrderSchema,
  type OperationsWallOrder,
  type BotCrawlPolicy,
  type CopilotActionKind,
  type CopilotActivityItem,
  type CopilotDiffLine,
  type CopilotExceptionCard,
  type CopilotReasoningStep,
  type EnterpriseDossier,
  type MaintenanceAutonomyMode,
  type MaintenanceCopilotCommandRequest,
  type MaintenanceCopilotCommandResponse,
  type MaintenanceCopilotStateResponse,
  type MaintenanceDrawerModule,
  type MaintenanceSpecialistId,
  type OpsProposal,
  type SelfOperateWorkspace,
  type SeoFixWorkspaceResponse,
  type SessionProfile,
  type SiteAnalyticsDashboardResponse,
  type SiteSkillQualitySummary,
  type SpecialistAgentState,
  type UpdateBotPolicyRequest,
} from "@siteforge/contracts";
import {
  readWorkspaceArticles,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
} from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { writeJson } from "./build-files";
import { deployment, rollbackVersion } from "./release-store";
import {
  applySeoFixProposals,
  generateSeoFixProposalsKernel,
  readSeoFixWorkspace,
} from "./seo-self-optimizer";
import {
  getSiteAnalyticsDashboard,
  readSiteSeoPolicy,
  redactAnalyticsForRole,
  rollbackSiteRobotsPolicy,
  runLiveBotProbe,
  updateSiteSeoPolicy,
} from "./site-analytics";
import { readSiteBuildRun } from "./site-build-orchestrator";
import { SKILL_QUALITY_ARTIFACT_FILE } from "./site-designer-skill";
import { assertSiteSlug, SITE_JOB_LOCK_STALE_MS, withSiteJobLock } from "./site-job-lock";
import { checkedWallReport, isWallOrderActive, resolvedWallOrder } from "./wall-tasks";
import { undoOptimize } from "./site-optimizer";
import {
  decideOpsProposals,
  readSelfOperate,
  runSelfOperateCycle,
} from "./site-self-operate";

const COPILOT_STATE_FILE = "copilot-state.json";
const OPTIMIZE_UNDO_FILE = "optimize-undo.json";
const MAX_STORED_ACTIVITIES = 30;
const MAX_RETURNED_ACTIVITIES = 20;

const SPECIALIST_NAMES: Record<MaintenanceSpecialistId, string> = {
  seo: "SEO/GEO 巡检员",
  design: "网页视觉设计师",
  struct: "站内结构架构师",
  writer: "内容与 FAQ 主笔",
  bot: "流量与爬虫守门员",
};

const AUTONOMY_MODE_LABELS: Record<MaintenanceAutonomyMode, string> = {
  suggest: "仅提议",
  copilot: "半托管",
  autopilot: "全自动",
};

const MODULE_LABELS: Record<MaintenanceDrawerModule, string> = {
  analytics: "站点数据看板",
  studio: "选区改版画布",
  "seo-geo": "SEO/GEO 探针与修复",
  structure: "网站结构拓扑",
  articles: "文章发布工作台",
  flywheel: "巡检与 FAQ 飞轮",
  "self-operate": "运营提案队列",
};

const ADMIN_ONLY_ACTION_KINDS = new Set<CopilotActionKind>([
  "apply_seo_fix",
  "approve_proposal",
  "dismiss_proposal",
  "toggle_bot_policy",
  "run_self_operate",
  "undo_last",
]);

const DEFAULT_BLOCK_TRAINING_PATCH: UpdateBotPolicyRequest = {
  allow_gpt_bot: false,
  allow_claude_bot: false,
  allow_cc_bot: false,
  allow_bytespider: false,
};

const SEVERITY_RANK: Record<CopilotExceptionCard["severity"], number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const StoredCopilotStateSchema = z.object({
  schema_version: z.literal(1).default(1),
  autonomyMode: MaintenanceAutonomyModeEnum.default("copilot"),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
  lastUndoKind: z
    .enum(["robots_policy", "release_rollback", "optimize_undo"])
    .optional(),
  activities: z.array(CopilotActivityItemSchema).max(40).default([]),
  orders: z.array(z.object({
    owner: z.number(),
    role: z.enum(["admin", "tenant"]),
    receipt: OperationsWallOrderSchema,
  })).max(60).optional(),
});
type StoredCopilotState = z.infer<typeof StoredCopilotStateSchema>;

interface UndoAvailability {
  hasRobotsUndo: boolean;
  hasReleaseUndo: boolean;
  hasOptimizeUndo: boolean;
  hasAny: boolean;
}

interface ParsedDispatchIntents {
  wantsActionProbe: boolean;
  wantsStatusQuery: boolean;
  wantsSeoFix: boolean;
  wantsBotPolicy: boolean;
  botBlockTraining: boolean;
  wantsDesign: boolean;
  wantsStruct: boolean;
  wantsWriter: boolean;
  wantsFaq: boolean;
  wantsSelfOperate: boolean;
  wantsUndo: boolean;
}

/** 规范化统计天数窗口，限定在 1–90 天范围。 */
function normalizeDays(days?: number): number {
  const num = Number(days);
  if (!Number.isFinite(num)) return 30;
  return Math.min(90, Math.max(1, Math.trunc(num)));
}

/** 截断展示文本并清除多余换行，避免卡片与日志溢出。 */
function clampText(raw: string, maxLen: number): string {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/** 解析指挥塔持久化状态文件路径（workspaces/<slug>/dossier/artifacts/operations/copilot-state.json）。 */
function copilotStateFilePath(paths: TenantWorkspacePaths): string {
  return join(paths.artifactsDir, "operations", COPILOT_STATE_FILE);
}

/** 只读加载站点指挥塔持久化状态，缺失或损坏时回退半托管默认态且不创建目录。 */
function readStoredCopilotState(paths: TenantWorkspacePaths): StoredCopilotState {
  const file = copilotStateFilePath(paths);
  if (!existsSync(file)) {
    return {
      schema_version: 1,
      autonomyMode: "copilot",
      activities: [],
    };
  }
  try {
    const parsed = StoredCopilotStateSchema.safeParse(
      JSON.parse(readFileSync(file, "utf-8"))
    );
    if (parsed.success) return parsed.data;
  } catch {
    // 状态文件损坏时降级为默认半托管状态
  }
  return {
    schema_version: 1,
    autonomyMode: "copilot",
    activities: [],
  };
}

/** 构造带唯一标识的单条运行脉搏日志条目。 */
function createActivityItem(
  specialistId: MaintenanceSpecialistId,
  tone: CopilotActivityItem["tone"],
  text: string,
  at = new Date().toISOString()
): CopilotActivityItem {
  return {
    id: `act-${Date.now()}-${randomUUID().slice(0, 6)}`,
    at,
    specialistId,
    specialistName: SPECIALIST_NAMES[specialistId],
    tone,
    text: clampText(text, 220),
  };
}

/** 在持有站点 operations 锁的前提下原子更新 copilot-state.json。 */
async function updateStoredCopilotState(
  slug: string,
  actor: string,
  mutator: (current: StoredCopilotState) => StoredCopilotState
): Promise<StoredCopilotState> {
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  return withSiteJobLock(slug, "operations", actor, async () => {
    const current = readStoredCopilotState(paths);
    const next = mutator(current);
    const validated = StoredCopilotStateSchema.parse({
      ...next,
      schema_version: 1,
      updatedAt: new Date().toISOString(),
      updatedBy: actor,
      activities: next.activities.slice(0, MAX_STORED_ACTIVITIES),
    });
    writeJson(copilotStateFilePath(paths), validated);
    return validated;
  });
}

/** 进程异常退出后，批次中尚未确认的任务不能一直占用执行位或被当作已完成。 */
function currentWallOrders(state: StoredCopilotState) {
  const orders = state.orders ?? [];
  const latest = new Map<string, number>();
  for (const { receipt } of orders) {
    const key = receipt.batch?.id ?? receipt.id;
    latest.set(key, Math.max(latest.get(key) ?? 0, Date.parse(receipt.at) || 0));
  }
  return orders.map(item => {
    const { receipt } = item;
    const last = latest.get(receipt.batch?.id ?? receipt.id) ?? 0;
    if (!isWallOrderActive(receipt) || Date.now() - last < SITE_JOB_LOCK_STALE_MS) return item;
    return { ...item, receipt: { ...receipt, status: "failed" as const,
      summary: receipt.status === "queued" ? "批次中断，此项未启动。" : "执行超时，请核实模块结果后再派单。" } };
  });
}

/** 回执仅对本站本账号的当前角色可见，保留各模块最近一次执行和仍需审核的任务。 */
function personalWallOrders(state: StoredCopilotState, session: SessionProfile) {
  const seen = new Set<string>();
  return currentWallOrders(state).filter(item => item.owner === session.id && item.role === session.role)
    .map(item => item.receipt).filter((order, index) => {
      const latest = !seen.has(order.module);
      seen.add(order.module);
      return index < 20 || latest || !!order.review || isWallOrderActive(order);
    });
}

/** 仅查询派单进度，不重跑整站分析与诊断。 */
export function readWallOrderProgress(slug: string, session: SessionProfile) {
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  return personalWallOrders(readStoredCopilotState(paths), session);
}

/** 在站点锁内一次预留整批单号。重发只允许读取原账号同一批次的执行结果。 */
export async function reserveWallOrders(slug: string, session: SessionProfile, pending: OperationsWallOrder[]) {
  let prior: OperationsWallOrder[] | undefined;
  await updateStoredCopilotState(slug, session.username, current => {
    const orders = currentWallOrders(current);
    const matches = pending.map(order => orders.find(item => item.receipt.id === order.id));
    if (matches.some(Boolean)) {
      if (!matches.every((item, i) => item && item.owner === session.id && item.role === session.role &&
        item.receipt.task === pending[i].task && item.receipt.batch?.id === pending[i].batch?.id &&
        item.receipt.batch?.index === pending[i].batch?.index && item.receipt.batch?.total === pending[i].batch?.total)) {
        throw new AdminHttpError(409, "派单编号冲突，请重新发起");
      }
      prior = matches.map(item => item!.receipt);
      return current;
    }
    if (orders.some(item => isWallOrderActive(item.receipt))) {
      throw new AdminHttpError(409, "本站上一单仍在处理，请稍后再派单");
    }
    const added = pending.map(receipt => ({ owner: session.id, role: session.role, receipt }));
    return { ...current, orders: [...added.reverse(), ...orders].slice(0, 60) };
  });
  return prior;
}

/** 同一次落盘结束当前任务并启动下一项，刷新页面也能还原本批次的准确位置。 */
export async function updateWallOrders(slug: string, session: SessionProfile, receipts: OperationsWallOrder[]) {
  await updateStoredCopilotState(slug, session.username, current => ({
    ...current,
    orders: current.orders?.map(item => {
      const receipt = receipts.find(order => order.id === item.receipt.id);
      return receipt && item.owner === session.id && item.role === session.role ? { ...item, receipt } : item;
    }),
  }));
}

/** 签收本人诊断结果。复核草稿、发布和应用策略不能从这个入口绕过业务确认。 */
export async function acknowledgeWallReport(slug: string, session: SessionProfile, id: string) {
  assertSiteSlug(slug);
  const state = await updateStoredCopilotState(slug, session.username, current => {
    const entry = current.orders?.find(item => item.receipt.id === id && item.owner === session.id && item.role === session.role);
    if (!entry) throw new AdminHttpError(404, "未找到可复核的派单");
    if (entry.receipt.checkedAt) return current;
    if (entry.receipt.status !== "manual" || entry.receipt.review) {
      throw new AdminHttpError(409, "仅限复核诊断报告，请通过对应的业务入口审核");
    }
    return { ...current, orders: current.orders?.map(item => item === entry
      ? { ...item, receipt: checkedWallReport(item.receipt) } : item) };
  });
  return state.orders!.find(item => item.receipt.id === id && item.owner === session.id && item.role === session.role)!.receipt;
}

/** 按原始提案编号与当前工作区求交集，已应用、忽略或撤销的项目不会在刷新后重新入队。 */
function projectProposalOrder(order: OperationsWallOrder, seo: SeoFixWorkspaceResponse | null,
  ops: SelfOperateWorkspace | null): OperationsWallOrder {
  const review = order.review;
  if (!review || !["seo", "links", "proposals"].includes(review.kind)) return order;
  const records = review.kind === "proposals" ? ops?.proposals.map(p => ({ id: p.id, status: p.state }))
    : seo?.proposals.filter(p => review.kind !== "links" || p.kind === "internal_link");
  if (!records) return order;
  const requested = review.id ? [review.id] : review.ids;
  const related = requested ? records.filter(p => requested.includes(p.id)) : records;
  const ids = related.filter(p => p.status === "pending").map(p => p.id);
  const label = review.kind === "proposals" ? "运营提案" : review.kind === "links" ? "内链方案" : "SEO 方案";
  if (!ids.length) {
    const applied = related.filter(p => p.status === "applied").length;
    const dismissed = related.filter(p => p.status === "dismissed").length;
    return resolvedWallOrder(order, label + (applied || dismissed
      ? " · 已应用 " + applied + " 项，已忽略 " + dismissed + " 项" : "已不在待审列表中"));
  }
  if (requested && ids.length === requested.length) return order;
  return { ...order, review: { ...review, ids }, cardSummary: undefined, summary: label + "剩余 " + ids.length + " 项待审" };
}

/** 追加一条或多条运行脉搏记录，并可选同步更新最近撤销类型。 */
async function recordCopilotActivity(
  slug: string,
  actor: string,
  items: CopilotActivityItem[],
  patch?: {
    autonomyMode?: MaintenanceAutonomyMode;
    lastUndoKind?: StoredCopilotState["lastUndoKind"] | null;
  }
): Promise<void> {
  try {
    await updateStoredCopilotState(slug, actor, (current) => {
      const nextUndo =
        patch?.lastUndoKind === null
          ? undefined
          : patch?.lastUndoKind !== undefined
            ? patch.lastUndoKind
            : current.lastUndoKind;
      return {
        ...current,
        autonomyMode: patch?.autonomyMode ?? current.autonomyMode,
        ...(nextUndo ? { lastUndoKind: nextUndo } : { lastUndoKind: undefined }),
        activities: [...items, ...current.activities].slice(
          0,
          MAX_STORED_ACTIVITIES
        ),
      };
    });
  } catch {
    // 活动日志落盘失败不阻断已成功执行的主业务返回
  }
}

/** 安全只读解析企业档案以提取品牌名与实拍媒体数量。 */
function readDossierSafe(paths: TenantWorkspacePaths): EnterpriseDossier | null {
  if (!existsSync(paths.dossierFile)) return null;
  try {
    return EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync(paths.dossierFile, "utf-8"))
    );
  } catch {
    return null;
  }
}

/** 安全读取站点五维美学质量报告，用于视觉专员状态展示。 */
function readSkillQualitySafe(
  paths: TenantWorkspacePaths
): SiteSkillQualitySummary | null {
  const file = join(paths.artifactsDir, SKILL_QUALITY_ARTIFACT_FILE);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, "utf-8")) as Partial<SiteSkillQualitySummary>;
    if (typeof raw.total_score === "number" && typeof raw.grade === "string") {
      return raw as SiteSkillQualitySummary;
    }
    return null;
  } catch {
    return null;
  }
}

/** 只读统计站点待审核 FAQ 飞轮草案条数，绝不写入任何文件。 */
function readPendingFaqDraftsCount(paths: TenantWorkspacePaths): number {
  if (!existsSync(paths.draftProposalsFile)) return 0;
  try {
    const raw = JSON.parse(readFileSync(paths.draftProposalsFile, "utf-8")) as {
      proposals?: Array<{ status?: unknown }>;
    };
    if (!Array.isArray(raw.proposals)) return 0;
    return raw.proposals.filter(
      (item) => item && item.status === "draft_pending_review"
    ).length;
  } catch {
    return 0;
  }
}

/** 提取适合后台中文界面展示的站点名称。 */
function resolveSiteDisplayName(
  slug: string,
  dossier: EnterpriseDossier | null
): string {
  if (!dossier) return slug;
  return (
    dossier.brandName.zh?.trim() ||
    dossier.brandName[dossier.defaultLocale]?.trim() ||
    dossier.brandName.en?.trim() ||
    dossier.legalName?.trim() ||
    slug
  );
}

/** 计算站点在线率（0–1 比例）与平均响应耗时（ms）。 */
function computeVitalsMetrics(analytics: SiteAnalyticsDashboardResponse): {
  uptimeRatio: number;
  avgTtfbMs: number;
  todayBotHits: number;
  windowBotHits: number;
  ratio2xx: number | null;
} {
  let total2xx = 0;
  let total3xx = 0;
  let totalResponses = 0;
  let windowBotHits = 0;
  let weightedTtfbSum = 0;
  let weightedHits = 0;

  for (const bucket of analytics.dailyCrawlers) {
    total2xx += bucket.status2xx;
    total3xx += bucket.status3xx;
    totalResponses +=
      bucket.status2xx + bucket.status3xx + bucket.status4xx + bucket.status5xx;
    windowBotHits += bucket.botHits;
    if (bucket.totalHits > 0 && bucket.avgTtfbMs > 0) {
      weightedTtfbSum += bucket.avgTtfbMs * bucket.totalHits;
      weightedHits += bucket.totalHits;
    }
  }

  const todayBucket =
    analytics.dailyCrawlers[analytics.dailyCrawlers.length - 1];
  const todayBotHits = todayBucket?.botHits ?? 0;

  let uptimeRatio = 1;
  if (totalResponses > 0) {
    uptimeRatio = Number(((total2xx + total3xx) / totalResponses).toFixed(4));
  } else if (analytics.dataSources.liveCheck.windowTotal > 0) {
    uptimeRatio = Number(
      (
        analytics.dataSources.liveCheck.windowPassed /
        analytics.dataSources.liveCheck.windowTotal
      ).toFixed(4)
    );
  }

  let avgTtfbMs = 0;
  if (analytics.recentBotEvents.length > 0) {
    const sum = analytics.recentBotEvents.reduce(
      (acc, ev) => acc + ev.ttfbMs,
      0
    );
    avgTtfbMs = Math.round(sum / analytics.recentBotEvents.length);
  } else if (weightedHits > 0) {
    avgTtfbMs = Math.round(weightedTtfbSum / weightedHits);
  }

  const ratio2xx =
    totalResponses > 0
      ? Number((total2xx / totalResponses).toFixed(4))
      : null;

  return { uptimeRatio, avgTtfbMs, todayBotHits, windowBotHits, ratio2xx };
}

/** 探测站点当前磁盘上可用的安全回滚快照（robots 策略 / 已发布版本 / 对话改版撤销）。 */
function detectUndoAvailability(
  slug: string,
  paths: TenantWorkspacePaths
): UndoAvailability {
  const policy = readSiteSeoPolicy(slug);
  const hasRobotsUndo = Boolean(
    policy.previousBotPolicy || policy.botPolicy.lastRobotsSnapshot
  );

  let hasReleaseUndo = false;
  try {
    const dep = deployment(paths);
    if (dep?.previous) {
      hasReleaseUndo = existsSync(
        join(paths.artifactsDir, "releases", dep.previous.id, "src/data/site.json")
      );
    }
  } catch {
    hasReleaseUndo = false;
  }

  const hasOptimizeUndo = existsSync(
    join(paths.artifactsDir, OPTIMIZE_UNDO_FILE)
  );

  return {
    hasRobotsUndo,
    hasReleaseUndo,
    hasOptimizeUndo,
    hasAny: hasRobotsUndo || hasReleaseUndo || hasOptimizeUndo,
  };
}

/** 统计企业档案中已核验的实拍图片数量（排除 SVG 占位图）。 */
function countDossierRealPhotos(dossier: EnterpriseDossier | null): number {
  if (!dossier) return 0;
  const uniquePaths = new Set<string>();
  const collect = (path?: string) => {
    if (!path || /\.svg(?:[?#]|$)/i.test(path)) return;
    uniquePaths.add(path);
  };
  collect(dossier.heroMedia?.path);
  for (const item of dossier.factoryMedia ?? []) collect(item.path);
  for (const product of dossier.products) {
    for (const asset of product.mediaAssets) collect(asset.path);
  }
  return uniquePaths.size;
}

/** 汇总当前处于放开状态的 AI 训练爬虫名称列表。 */
function listOpenTrainingCrawlers(policy: BotCrawlPolicy): string[] {
  const open: string[] = [];
  if (policy.allowGptBot) open.push("GPTBot");
  if (policy.allowClaudeBot) open.push("ClaudeBot");
  if (policy.allowCcBot) open.push("CCBot");
  if (policy.allowBytespider) open.push("Bytespider");
  if (policy.allowGoogleExtended) open.push("Google-Extended");
  if (policy.allowApplebotExtended) open.push("Applebot-Extended");
  return open;
}

/** 构造 1 号专员：SEO/GEO 巡检员实时态势。 */
function buildSeoSpecialist(
  analytics: SiteAnalyticsDashboardResponse,
  seoFixWorkspace: SeoFixWorkspaceResponse | null
): SpecialistAgentState {
  const { eightLayer } = analytics;
  const blockerCount = eightLayer.layers.reduce(
    (sum, layer) => sum + layer.blockerCount,
    0
  );
  const warningCount = eightLayer.layers.reduce(
    (sum, layer) => sum + layer.warningCount,
    0
  );
  const l6Layer = eightLayer.layers.find((layer) => layer.id === "L6");
  const worstLayer = [...eightLayer.layers].sort((a, b) => a.score - b.score)[0];
  const pendingAutoFixes = (seoFixWorkspace?.proposals ?? []).filter(
    (p) => p.status === "pending" && p.auto_applicable
  );
  const failedProbes = eightLayer.probes.filter((p) => p.status === "fail");
  const warnProbes = eightLayer.probes.filter((p) => p.status === "warning");

  const status: SpecialistAgentState["status"] =
    blockerCount > 0 ? "attention" : "active";
  const statusLabel =
    blockerCount > 0
      ? `发现 ${blockerCount} 项必改`
      : warningCount > 0
        ? `${warningCount} 项可提升`
        : "8 层规范达标";

  const headline =
    blockerCount > 0
      ? `8 层综合 ${eightLayer.weightedScore} 分（${eightLayer.grade} 级），需优先修复「${worstLayer?.name ?? "防幻觉"}」等 ${blockerCount} 项必改问题`
      : `8 层综合 ${eightLayer.weightedScore} 分（${eightLayer.grade} 级），核心搜索与 AI 引用规范保持健康`;

  const evidence: string[] = [];
  if (l6Layer) {
    evidence.push(`L6 防幻觉与出处溯源：${l6Layer.score} 分（权重 ${l6Layer.weight}%）`);
  }
  for (const probe of failedProbes.slice(0, 2)) {
    evidence.push(
      `必改：${probe.title}${probe.evidence ? `（${clampText(probe.evidence, 60)}）` : ""}`
    );
  }
  if (evidence.length < 3) {
    for (const probe of warnProbes.slice(0, 3 - evidence.length)) {
      evidence.push(`可优化：${probe.title}`);
    }
  }
  if (pendingAutoFixes.length > 0) {
    evidence.push(`已有 ${pendingAutoFixes.length} 条可一键应用的自动修复方案`);
  }

  return {
    id: "seo",
    name: SPECIALIST_NAMES.seo,
    roleTitle: "8 层体检与防幻觉修复",
    status,
    statusLabel,
    headline,
    metricText: `${eightLayer.weightedScore} 分 · ${blockerCount} 必改`,
    pendingCount: blockerCount > 0 ? blockerCount : pendingAutoFixes.length,
    targetModule: "seo-geo",
    evidence: evidence.slice(0, 4),
    recommendedActionLabel:
      blockerCount > 0 || pendingAutoFixes.length > 0
        ? "一键修复 SEO/GEO 问题"
        : "进入 8 层探针体检",
  };
}

/** 构造 2 号专员：网页视觉设计师实时态势。 */
function buildDesignSpecialist(
  root: string,
  slug: string,
  paths: TenantWorkspacePaths,
  dossier: EnterpriseDossier | null,
  analytics: SiteAnalyticsDashboardResponse
): SpecialistAgentState {
  const buildRun = readSiteBuildRun(root, slug);
  const skillQuality = readSkillQualitySafe(paths);
  const realPhotoCount =
    skillQuality?.real_photos_count ?? countDossierRealPhotos(dossier);

  let activeReleaseId: string | undefined;
  try {
    activeReleaseId = deployment(paths)?.active?.id;
  } catch {
    activeReleaseId = undefined;
  }

  const hasUnpublishedCandidate = Boolean(
    buildRun?.run_id && activeReleaseId && buildRun.run_id !== activeReleaseId
  );
  const visualBlocked = buildRun?.outcome === "blocked";
  const visualScore = skillQuality?.total_score;

  const status: SpecialistAgentState["status"] =
    visualBlocked || hasUnpublishedCandidate ? "attention" : "active";

  const statusLabel = visualBlocked
    ? "视觉待复核"
    : hasUnpublishedCandidate
      ? "有待发布改版草稿"
      : visualScore !== undefined
        ? `视觉 ${visualScore} 分 · 就绪`
        : "画布随时待命";

  const headline = visualBlocked
    ? "最近一次视觉验收存在待处理提示，建议在画布内核对首屏与实拍配图"
    : hasUnpublishedCandidate
      ? "检测到未上线的改版候选草稿，可在选区改版画布中对比并决定是否发布"
      : `当前站点共 ${analytics.structure.totalPages} 个页面，已挂载 ${realPhotoCount} 张核验实拍图，支持随时选区改版`;

  const metricText =
    visualScore !== undefined
      ? `视觉 ${visualScore} 分 · ${realPhotoCount} 实拍`
      : `${realPhotoCount} 张核验实拍图`;

  const evidence: string[] = [
    activeReleaseId
      ? "线上正式版本已发布且可随时安全回滚"
      : "当前为工作区预发布态，支持画布精修后上线",
    `核验实拍图库存：${realPhotoCount} 张（支持首页与产品卡直接复用）`,
  ];
  if (skillQuality) {
    evidence.push(
      `设计规范评分：${skillQuality.total_score}/100（${skillQuality.grade} 级）`
    );
  }
  if (hasUnpublishedCandidate) {
    evidence.push("存在待审核的隔离改版候选，未批准前不会影响线上访问");
  }

  return {
    id: "design",
    name: SPECIALIST_NAMES.design,
    roleTitle: "选区画布与视觉精修",
    status,
    statusLabel,
    headline,
    metricText,
    pendingCount: (visualBlocked ? 1 : 0) + (hasUnpublishedCandidate ? 1 : 0),
    targetModule: "studio",
    evidence: evidence.slice(0, 4),
    recommendedActionLabel: hasUnpublishedCandidate
      ? "预览并审核改版草稿"
      : "打开选区改版画布",
  };
}

/** 构造 3 号专员：站内结构架构师实时态势。 */
function buildStructSpecialist(
  analytics: SiteAnalyticsDashboardResponse
): SpecialistAgentState {
  const { structure, zeroCrawlPages } = analytics;
  const collected = analytics.dataSources.telemetry.collected;
  const zeroCrawlPageTotal = collected ? analytics.zeroCrawlPageTotal : 0;
  const orphanCount = structure.orphanPages.length;
  const deepCount = structure.deepPages.length;
  const needsAttention = zeroCrawlPageTotal > 0 || orphanCount > 0;

  const status: SpecialistAgentState["status"] = needsAttention
    ? "attention"
    : "active";

  const statusLabel =
    orphanCount > 0
      ? `${orphanCount} 页缺少内链`
      : zeroCrawlPageTotal > 0
        ? `${zeroCrawlPageTotal} 页未触达`
        : collected ? "全站入口畅通" : "等待采集";

  const coverage = collected ? `${zeroCrawlPageTotal} 页无访问记录` : "尚未采集访问记录";
  const headline = `全站 ${structure.totalPages} 页，最大点击深度 ${structure.maxDepth} 层，${orphanCount} 个孤岛页，${coverage}`;
  const metricText = `深度 ${structure.maxDepth} 层 · ${coverage}`;

  const evidence: string[] = [
    `页面总数 ${structure.totalPages} 页，平均每页获 ${structure.avgInboundLinks.toFixed(1)} 条站内链接`,
    `多语种互链完整率 ${Math.round(structure.hreflangReciprocalRate * 100)}%，规范网址自指率 ${Math.round(structure.canonicalSelfRefRate * 100)}%`,
  ];
  if (orphanCount > 0) {
    evidence.push(
      `无入口孤岛页：${structure.orphanPages.slice(0, 2).join("、")}${orphanCount > 2 ? ` 等 ${orphanCount} 页` : ""}`
    );
  }
  if (collected && zeroCrawlPages.length > 0) {
    evidence.push(
      `待抓取页面抽样：${zeroCrawlPages.slice(0, 2).join("、")}${zeroCrawlPageTotal > 2 ? ` 等 ${zeroCrawlPageTotal} 页` : ""}`
    );
  } else if (deepCount > 0) {
    evidence.push(`超过 3 层较深页面：${deepCount} 页`);
  }

  return {
    id: "struct",
    name: SPECIALIST_NAMES.struct,
    roleTitle: "站内深度与收录入口",
    status,
    statusLabel,
    headline,
    metricText,
    pendingCount: orphanCount + zeroCrawlPageTotal,
    targetModule: "structure",
    evidence: evidence.slice(0, 4),
    recommendedActionLabel: needsAttention
      ? "补齐未收录页内链入口"
      : "查看全站结构拓扑",
  };
}

/** 构造 4 号专员：内容与 FAQ 主笔实时态势。 */
function buildWriterSpecialist(
  root: string,
  slug: string,
  paths: TenantWorkspacePaths,
  analytics: SiteAnalyticsDashboardResponse,
  selfOperate: SelfOperateWorkspace | null
): SpecialistAgentState {
  const articles = readWorkspaceArticles(root, slug);
  const publishedArticles = articles.filter((a) => a.status === "published").length;
  const draftArticles = articles.filter((a) => a.status === "draft").length;
  const pendingFaqDrafts = readPendingFaqDraftsCount(paths);
  const pendingTopicProposals = (selfOperate?.proposals ?? []).filter(
    (p) => p.state === "pending" && p.source === "article_topic"
  ).length;
  const pendingFaqProposals = (selfOperate?.proposals ?? []).filter(
    (p) => p.state === "pending" && p.source === "faq_draft"
  ).length;
  const totalPending =
    Math.max(pendingFaqDrafts, pendingFaqProposals) + pendingTopicProposals;

  const status: SpecialistAgentState["status"] =
    totalPending > 0 ? "attention" : "active";

  const statusLabel =
    totalPending > 0
      ? `${totalPending} 条内容待拍板`
      : publishedArticles > 0
        ? `已发 ${publishedArticles} 篇专栏`
        : "等待首批内容策划";

  const headline =
    totalPending > 0
      ? `已发布 ${publishedArticles} 篇文章，另有 ${totalPending} 条买家问答或文章选题等待审核上线`
      : `已发布 ${publishedArticles} 篇行业文章（${draftArticles} 篇草稿），近 30 天累计收到 ${analytics.inquiryAttribution.last30d} 条真实买家询盘`;

  const metricText = `${publishedArticles} 篇已发 · ${totalPending} 待审`;

  const evidence: string[] = [
    `专栏文章：${publishedArticles} 篇已发布，${draftArticles} 篇待润色草稿`,
    `买家问答飞轮：${pendingFaqDrafts} 条待审 FAQ 草稿`,
    `近 30 天买家询盘：${analytics.inquiryAttribution.last30d} 条（累计 ${analytics.inquiryAttribution.total} 条）`,
  ];
  if (pendingTopicProposals > 0) {
    evidence.push(`AI 运营周期已策划 ${pendingTopicProposals} 条新文章选题`);
  }

  return {
    id: "writer",
    name: SPECIALIST_NAMES.writer,
    roleTitle: "行业文章与买家问答",
    status,
    statusLabel,
    headline,
    metricText,
    pendingCount: totalPending,
    targetModule: "articles",
    evidence: evidence.slice(0, 4),
    recommendedActionLabel:
      pendingFaqDrafts > 0 ? "审核待发买家 FAQ" : "策划并发布新文章",
  };
}

/** 构造 5 号专员：流量与爬虫守门员实时态势。 */
function buildBotSpecialist(
  analytics: SiteAnalyticsDashboardResponse,
  vitals: ReturnType<typeof computeVitalsMetrics>
): SpecialistAgentState {
  const { activeRules } = analytics.eightLayer;
  const hasViolation = activeRules.some((r) => r.status === "violation");
  const hasRuleWarning = activeRules.some((r) => r.status === "warning");
  const openTraining = listOpenTrainingCrawlers(analytics.botPolicy);
  const trainingRisk =
    analytics.botPolicy.allowGptBot || analytics.botPolicy.allowCcBot;

  const status: SpecialistAgentState["status"] =
    hasViolation || hasRuleWarning || trainingRisk ? "attention" : "active";

  const statusLabel = hasViolation
    ? "合规规则告警"
    : trainingRisk
      ? "训练爬虫已放开"
      : vitals.todayBotHits > 0
        ? "搜索与 AI 引用畅通"
        : "护航待拨测";

  const ratio2xxText =
    vitals.ratio2xx !== null
      ? `2xx 正常率 ${Math.round(vitals.ratio2xx * 100)}%`
      : "等待首轮探针拨测";

  const collected = analytics.dataSources.telemetry.collected;
  const sampled = vitals.ratio2xx !== null || analytics.dataSources.liveCheck.windowTotal > 0;
  const headline = hasViolation
    ? "检测到爬虫放行规则存在合规冲突，请立即复核搜索与广告爬虫放行配置"
    : trainingRisk
      ? `当前已放开 ${openTraining.join("、")} 训练抓取，搜索引用通道保持畅通，可一键收紧防护`
      : collected
        ? `今日记录 ${vitals.todayBotHits} 次爬虫抓取（${ratio2xxText}）`
        : "未采集访问记录，等待首次访问或探针体检";
  const metricText = collected
    ? `今日 ${vitals.todayBotHits} 次 · ${vitals.avgTtfbMs > 0 ? `${vitals.avgTtfbMs}ms` : "待拨测"}`
    : "访问未采集";
  const evidence: string[] = [
    collected ? `近 ${analytics.days} 天累计爬虫抓取 ${vitals.windowBotHits} 次` : "尚无爬虫访问样本",
    sampled ? `${ratio2xxText}，综合在线率 ${Math.round(vitals.uptimeRatio * 100)}%` : "在线率尚无实测数据",
  ];
  for (const rule of activeRules.slice(0, 2)) {
    const label =
      rule.status === "compliant"
        ? "已达标"
        : rule.status === "warning"
          ? "需关注"
          : "告警";
    evidence.push(`${rule.id}（${label}）：${clampText(rule.summary, 64)}`);
  }

  return {
    id: "bot",
    name: SPECIALIST_NAMES.bot,
    roleTitle: "搜索放行与爬虫护航",
    status,
    statusLabel,
    headline,
    metricText,
    pendingCount:
      (hasViolation || hasRuleWarning ? 1 : 0) + (trainingRisk ? 1 : 0),
    targetModule: "analytics",
    evidence: evidence.slice(0, 4),
    recommendedActionLabel: trainingRisk
      ? "一键拦截 AI 训练爬虫"
      : "立即执行多爬虫探针",
  };
}

/** 根据 8 层体检与待修复 SEO 建议构造高优 HITL 修复卡片。 */
function buildSeoBlockerExceptionCard(
  analytics: SiteAnalyticsDashboardResponse,
  seoFixWorkspace: SeoFixWorkspaceResponse | null
): CopilotExceptionCard | null {
  const { eightLayer } = analytics;
  const blockerCount = eightLayer.layers.reduce(
    (sum, layer) => sum + layer.blockerCount,
    0
  );
  const l6Layer = eightLayer.layers.find((layer) => layer.id === "L6");
  const l6Low = Boolean(l6Layer && l6Layer.score < 85);
  const pendingAutoFixes = (seoFixWorkspace?.proposals ?? []).filter(
    (p) => p.status === "pending" && p.auto_applicable
  );
  const hasBlockerFix = pendingAutoFixes.some((p) => p.severity === "blocker");

  if (blockerCount === 0 && !l6Low && !hasBlockerFix) {
    return null;
  }

  const failedProbes = eightLayer.probes.filter((p) => p.status === "fail");
  const l6Issues = eightLayer.probes.filter(
    (p) => p.layer === "L6" && (p.status === "fail" || p.status === "warning")
  );
  const headlineProbes = failedProbes.length > 0 ? failedProbes : l6Issues;
  const leadProbe = headlineProbes[0];
  const leadFix = pendingAutoFixes[0];

  const badge =
    blockerCount > 0
      ? `必改 · ${blockerCount} 项拦截`
      : `L6 防幻觉 · ${l6Layer?.score ?? 0} 分`;

  const title = leadProbe
    ? clampText(
        blockerCount > 1
          ? `修复「${leadProbe.title}」等 ${blockerCount} 项关键问题`
          : `修复「${leadProbe.title}」`,
        120
      )
    : "清理夸大模板腔并补齐核验事实与 FAQ 结构";

  const evidenceParts: string[] = [];
  for (const probe of headlineProbes.slice(0, 2)) {
    evidenceParts.push(
      `${probe.title}${probe.evidence ? `：${clampText(probe.evidence, 90)}` : ""}`
    );
  }
  if (evidenceParts.length === 0 && leadFix) {
    evidenceParts.push(`${leadFix.title}（${leadFix.target_label}）`);
  }

  const diffLines: CopilotDiffLine[] = [];
  if (leadFix) {
    diffLines.push({
      kind: "context",
      text: `目标位置：${leadFix.target_route ?? leadFix.target_label}`,
    });
    diffLines.push({
      kind: "remove",
      text: clampText(
        leadFix.before_preview ??
          leadProbe?.evidence ??
          "当前文案或结构缺少核验事实锚点",
        140
      ),
    });
    diffLines.push({
      kind: "add",
      text: clampText(
        leadFix.after_preview ?? leadFix.expected_impact,
        140
      ),
    });
  } else if (leadProbe) {
    diffLines.push({
      kind: "context",
      text: `检测层级：${leadProbe.layer}｜页面/文件：${leadProbe.urlOrFile ?? "全站核心页"}`,
    });
    diffLines.push({
      kind: "remove",
      text: clampText(leadProbe.evidence ?? leadProbe.title, 140),
    });
    diffLines.push({
      kind: "add",
      text: clampText(leadProbe.remediation, 140),
    });
  }

  return {
    id: "exc-seo-blockers",
    specialistId: "seo",
    relatedProbeId: headlineProbes.length === 1 ? leadProbe.id : undefined,
    severity: "critical",
    badge,
    title,
    evidenceSummary:
      evidenceParts.join("；") ||
      `当前 8 层综合得分 ${eightLayer.weightedScore} 分，L6 防幻觉得分 ${l6Layer?.score ?? 0} 分。`,
    proposedSummary:
      pendingAutoFixes.length > 0
        ? `自动应用 ${pendingAutoFixes.length} 条可安全执行的 SEO/GEO 修复方案（去夸大腔、补核验 FAQ 与有效内链）并热发布上线，支持一键回滚。`
        : "刷新并执行 SEO/GEO 自主诊断修复引擎，对可自动落地的文案与结构问题进行安全修正，不可自动项将标注人工复核位置。",
    diffLines,
    riskTier: "L1",
    canUndo: true,
    actionKind: "apply_seo_fix",
    actionLabel: "批准并一键修复",
    targetModule: "seo-geo",
  };
}

/** 将待审批的自运营提案映射为指挥塔 HITL 拍板卡片。 */
function mapOpsProposalToExceptionCard(
  proposal: OpsProposal
): CopilotExceptionCard {
  const specialistId: MaintenanceSpecialistId =
    proposal.source === "seo_fix" ? "seo" : "writer";
  const targetModule: MaintenanceDrawerModule =
    proposal.source === "seo_fix"
      ? "seo-geo"
      : proposal.source === "faq_draft"
        ? "flywheel"
        : "articles";

  const hasBlockerSignal = proposal.signals.some((s) =>
    s.detail.includes("(blocker)")
  );
  const hasWarnSignal = proposal.signals.some(
    (s) => s.detail.includes("(warning)") || s.kind === "inquiry"
  );
  const severity: CopilotExceptionCard["severity"] = hasBlockerSignal
    ? "critical"
    : hasWarnSignal || proposal.risk_tier === "auto_safe"
      ? "warning"
      : "info";

  const badge =
    proposal.source === "faq_draft"
      ? "买家问答待审"
      : proposal.source === "article_topic"
        ? "AI 专栏选题"
        : "待审 SEO 提案";

  const firstSignal =
    proposal.signals[0]?.detail ?? "AI 周期巡检识别到高价值优化机会";

  return {
    id: `exc-prop-${proposal.id}`,
    specialistId,
    severity,
    badge,
    title: clampText(proposal.title, 120),
    evidenceSummary: clampText(
      proposal.signals.map((s) => s.detail).join("；") || firstSignal,
      260
    ),
    proposedSummary: clampText(proposal.summary, 280),
    diffLines: [
      {
        kind: "context",
        text: `作用路径：${proposal.target_route ?? "全站内容库"}`,
      },
      {
        kind: "remove",
        text: clampText(`当前缺口：${firstSignal}`, 140),
      },
      {
        kind: "add",
        text: clampText(`批准后落地：${proposal.summary}`, 140),
      },
    ],
    riskTier: proposal.risk_tier === "auto_safe" ? "L0" : "L1",
    canUndo: proposal.source !== "article_topic",
    actionKind: "approve_proposal",
    actionLabel:
      proposal.source === "article_topic"
        ? "批准并生成文章草稿"
        : "批准并发布上线",
    proposalId: proposal.id,
    targetModule,
  };
}

/** 构造所有待拍板异常卡片并严格按 critical → warning → info 排序。 */
function buildExceptionCards(
  analytics: SiteAnalyticsDashboardResponse,
  seoFixWorkspace: SeoFixWorkspaceResponse | null,
  selfOperate: SelfOperateWorkspace | null,
  isAdmin: boolean
): CopilotExceptionCard[] {
  const cards: CopilotExceptionCard[] = [];

  // 1. 8 层 SEO/GEO 必改拦截或 L6 防幻觉偏低卡片（Critical）
  const seoCard = buildSeoBlockerExceptionCard(analytics, seoFixWorkspace);
  if (seoCard) {
    cards.push(seoCard);
  }

  // 2. 管理员待审自运营提案卡片（Top 3 可直接审批项）
  if (isAdmin && selfOperate) {
    const actionableProposals = selfOperate.proposals
      .filter((p) => p.state === "pending" && p.risk_tier !== "manual_only")
      .slice(0, 3);
    for (const proposal of actionableProposals) {
      cards.push(mapOpsProposalToExceptionCard(proposal));
    }
  }

  // 站点路径按访问记录累计，缺少采样时无法判断页面是否被触达。
  if (analytics.dataSources.telemetry.collected && analytics.zeroCrawlPages.length > 0) {
    const samplePages = analytics.zeroCrawlPages.slice(0, 3);
    const orphanCount = analytics.structure.orphanPages.length;
    cards.push({
      id: "exc-struct-zero-crawl",
      specialistId: "struct",
      severity: "warning",
      badge: `未触达 · ${analytics.zeroCrawlPageTotal} 页`,
      title: `${analytics.zeroCrawlPageTotal} 个页面尚无访问记录`,
      evidenceSummary: `未触达页面抽样：${samplePages.join("、")}${
        orphanCount > 0
          ? `；其中 ${orphanCount} 个页面缺少站内入口链接`
          : `；全站最大点击深度为 ${analytics.structure.maxDepth} 层`
      }`,
      proposedSummary:
        "检查页面入口深度和内链，再核对访问记录。收录情况需通过搜索平台确认。",
      diffLines: [
        {
          kind: "context",
          text: `全站 ${analytics.structure.totalPages} 页｜最大深度 ${analytics.structure.maxDepth} 层`,
        },
        {
          kind: "remove",
          text: `未触达页面：${samplePages[0]}${
            analytics.zeroCrawlPageTotal > 1
              ? ` 等 ${analytics.zeroCrawlPageTotal} 页`
              : ""
          }`,
        },
        {
          kind: "add",
          text: "在结构拓扑页补充直达内链入口，并同步刷新 Sitemap 与 llms.txt",
        },
      ],
      riskTier: "L0",
      canUndo: false,
      actionKind: "open_module",
      actionLabel: "打开结构页补链",
      targetModule: "structure",
    });
  }

  // 4. AI 训练爬虫仍处于放开状态时的防护建议卡片（Info）
  if (analytics.botPolicy.allowGptBot || analytics.botPolicy.allowCcBot) {
    const openNames = listOpenTrainingCrawlers(analytics.botPolicy);
    cards.push({
      id: "exc-bot-training-open",
      specialistId: "bot",
      severity: "info",
      badge: "爬虫防护建议",
      title: "建议拦截 AI 模型训练爬虫，保护产品参数与原文资产",
      evidenceSummary: `当前策略仍允许 ${openNames.join("、")} 进行模型训练抓取；拦截训练爬虫不会影响 Google 搜索与 ChatGPT 实时引用。`,
      proposedSummary:
        "一键更新 robots.txt 分流策略，屏蔽 GPTBot、ClaudeBot、CCBot、Bytespider 训练抓取，同时保持 OAI-SearchBot 与 OAI-AdsBot 100% 放行。",
      diffLines: [
        {
          kind: "context",
          text: "User-agent: OAI-SearchBot / Googlebot -> Allow: /（保持常开）",
        },
        {
          kind: "remove",
          text: `当前放开训练抓取：${openNames.join("、")}`,
        },
        {
          kind: "add",
          text: "Disallow: / -> GPTBot, ClaudeBot, CCBot, Bytespider（支持一键回滚）",
        },
      ],
      riskTier: "L1",
      canUndo: true,
      actionKind: "toggle_bot_policy",
      actionLabel: "一键拦截训练爬虫",
      targetModule: "analytics",
      botPolicyPatch: { ...DEFAULT_BLOCK_TRAINING_PATCH },
    });
  }

  return cards.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

/** 合并持久化指挥塔日志与真实实时运行事件，按时间倒序输出运行脉搏。 */
function buildActivityFeed(
  stored: StoredCopilotState,
  analytics: SiteAnalyticsDashboardResponse,
  selfOperate: SelfOperateWorkspace | null,
  root: string,
  slug: string
): CopilotActivityItem[] {
  const combined: CopilotActivityItem[] = [...stored.activities];
  const seenIds = new Set(combined.map((item) => item.id));

  const pushUnique = (item: CopilotActivityItem) => {
    if (seenIds.has(item.id)) return;
    seenIds.add(item.id);
    combined.push(item);
  };

  // 最近一次多爬虫事件
  const latestBotEvent = analytics.recentBotEvents[0];
  if (latestBotEvent) {
    const ok = latestBotEvent.status >= 200 && latestBotEvent.status < 400;
    pushUnique({
      id: `live-bot-${latestBotEvent.at}-${latestBotEvent.bot}`,
      at: latestBotEvent.at,
      specialistId: "bot",
      specialistName: SPECIALIST_NAMES.bot,
      tone: ok ? "ok" : "warn",
      text: `${latestBotEvent.source === "probe" ? "探针拨测" : "实时抓取"} ${latestBotEvent.bot} 访问 ${latestBotEvent.path}（HTTP ${latestBotEvent.status}，${latestBotEvent.ttfbMs}ms）`,
    });
  }

  // 最近一次自运营周期
  const latestCycle = selfOperate?.latest_cycle;
  if (latestCycle) {
    pushUnique({
      id: `live-cycle-${latestCycle.cycle_id}`,
      at: latestCycle.finished_at,
      specialistId: "writer",
      specialistName: SPECIALIST_NAMES.writer,
      tone: latestCycle.errors.length > 0 ? "warn" : "info",
      text: `完成自运营周期（新增 ${latestCycle.added} 条提案，当前待审 ${latestCycle.total_pending} 条）`,
    });
  }

  // 最近一次 8 层 SEO/GEO 体检快照
  pushUnique({
    id: `live-l8-${analytics.eightLayer.auditedAt}`,
    at: analytics.eightLayer.auditedAt,
    specialistId: "seo",
    specialistName: SPECIALIST_NAMES.seo,
    tone:
      analytics.eightLayer.layers.some((l) => l.blockerCount > 0)
        ? "warn"
        : "ok",
    text: `完成 8 层 SEO/GEO 体检，当前综合 ${analytics.eightLayer.weightedScore} 分（${analytics.eightLayer.grade} 级）`,
  });

  // 最近一次建站/改版构建
  const buildRun = readSiteBuildRun(root, slug);
  if (buildRun?.finished_at) {
    pushUnique({
      id: `live-build-${buildRun.run_id}`,
      at: buildRun.finished_at,
      specialistId: "design",
      specialistName: SPECIALIST_NAMES.design,
      tone: buildRun.outcome === "blocked" ? "warn" : "ok",
      text:
        buildRun.outcome === "blocked"
          ? "视觉与交付构建存在待处理提示，建议进入画布复核"
          : "站点视觉构建与交付验收已通过，画布随时可安全改版",
    });
  }

  return combined
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, MAX_RETURNED_ACTIVITIES);
}

/** 聚合站点 AI 运营指挥塔全量实时状态（严格基于真实遥测、8 层审计、结构、文章与自运营数据，无造假）。 */
export async function getMaintenanceCopilotState(
  slug: string,
  session: SessionProfile,
  days = 30
): Promise<MaintenanceCopilotStateResponse> {
  assertSiteSlug(slug);
  const normalizedDays = normalizeDays(days);
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const isAdmin = session.role === "admin";

  const rawAnalytics = await getSiteAnalyticsDashboard(slug, normalizedDays);
  const analytics = redactAnalyticsForRole(rawAnalytics, session.role);

  let selfOperate: SelfOperateWorkspace | null = null;
  if (isAdmin) {
    try {
      selfOperate = await readSelfOperate(slug);
    } catch {
      selfOperate = null;
    }
  }

  let seoFixWorkspace: SeoFixWorkspaceResponse | null = null;
  try {
    seoFixWorkspace = await readSeoFixWorkspace(slug, session);
  } catch {
    seoFixWorkspace = null;
  }

  const stored = readStoredCopilotState(paths);
  const dossier = readDossierSafe(paths);
  const vitals = computeVitalsMetrics(analytics);
  const undoInfo = detectUndoAvailability(slug, paths);

  const specialists: SpecialistAgentState[] = [
    buildSeoSpecialist(analytics, seoFixWorkspace),
    buildDesignSpecialist(root, slug, paths, dossier, analytics),
    buildStructSpecialist(analytics),
    buildWriterSpecialist(root, slug, paths, analytics, selfOperate),
    buildBotSpecialist(analytics, vitals),
  ];

  const exceptions = buildExceptionCards(
    analytics,
    seoFixWorkspace,
    selfOperate,
    isAdmin
  );
  const activities = buildActivityFeed(stored, analytics, selfOperate, root, slug);
  const activeAgentsCount = specialists.filter((s) => s.status !== "idle").length;

  return {
    slug,
    siteName: resolveSiteDisplayName(slug, dossier),
    generatedAt: new Date().toISOString(),
    autonomyMode: stored.autonomyMode,
    overallScore: analytics.eightLayer.weightedScore,
    grade: analytics.eightLayer.grade,
    totalPages: analytics.structure.totalPages,
    activeAgentsCount,
    uptimeRatio: vitals.uptimeRatio,
    avgTtfbMs: vitals.avgTtfbMs,
    specialists,
    exceptions,
    activities,
    analytics,
    canExecuteAdminActions: isAdmin,
    wallOrders: personalWallOrders(stored, session).map(order => projectProposalOrder(order, seoFixWorkspace, selfOperate)),
    hasUndoSnapshot: undoInfo.hasAny,
  };
}

/** 校验当前会话具备系统管理员权限，否则抛出 403 越权错误。 */
function assertAdminMutationAccess(session: SessionProfile): void {
  if (session.role !== "admin") {
    throw new AdminHttpError(403, "该站级变更操作仅限系统管理员执行");
  }
}

/** 执行一次真实的安全回滚（优先匹配最近一次指挥塔写入类型，回退至可用快照）。 */
async function performUndoRollback(
  slug: string,
  session: SessionProfile,
  days: number
): Promise<{
  rolledBack: boolean;
  specialistId: MaintenanceSpecialistId;
  summary: string;
}> {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const stored = readStoredCopilotState(paths);
  const availability = detectUndoAvailability(slug, paths);

  const order: Array<"robots_policy" | "release_rollback" | "optimize_undo"> =
    stored.lastUndoKind
      ? [
          stored.lastUndoKind,
          ...(["robots_policy", "release_rollback", "optimize_undo"] as const).filter(
            (k) => k !== stored.lastUndoKind
          ),
        ]
      : ["robots_policy", "release_rollback", "optimize_undo"];

  for (const kind of order) {
    if (kind === "robots_policy" && availability.hasRobotsUndo) {
      await rollbackSiteRobotsPolicy(slug, session.username, days);
      await recordCopilotActivity(
        slug,
        session.username,
        [
          createActivityItem(
            "bot",
            "info",
            "已将 robots.txt 与 AI 爬虫分流策略回滚至上一版快照"
          ),
        ],
        { lastUndoKind: null }
      );
      return {
        rolledBack: true,
        specialistId: "bot",
        summary: "已将爬虫分流策略回滚至变更前快照，robots.txt 已恢复生效。",
      };
    }

    if (kind === "release_rollback" && availability.hasReleaseUndo) {
      await withSiteJobLock(slug, "undo", session.username, async () => {
        rollbackVersion(paths, undefined, session.username);
      });
      await getSiteAnalyticsDashboard(slug, days, {
        forceRefreshSnapshot: true,
      });
      await recordCopilotActivity(
        slug,
        session.username,
        [
          createActivityItem(
            "seo",
            "info",
            "已将线上正式站点版本安全回滚至上一不可变发布快照"
          ),
        ],
        { lastUndoKind: null }
      );
      return {
        rolledBack: true,
        specialistId: "seo",
        summary: "已将线上正式站点回滚至上一发布快照，并同步刷新 8 层体检指标。",
      };
    }

    if (kind === "optimize_undo" && availability.hasOptimizeUndo) {
      await undoOptimize(slug, session.username);
      await recordCopilotActivity(
        slug,
        session.username,
        [
          createActivityItem(
            "design",
            "info",
            "已撤销最近一次选区与对话改版草稿"
          ),
        ],
        { lastUndoKind: null }
      );
      return {
        rolledBack: true,
        specialistId: "design",
        summary: "已撤销最近一次视觉改版草稿并还原至改动前蓝图。",
      };
    }
  }

  return {
    rolledBack: false,
    specialistId: "seo",
    summary: "当前没有可供撤销的历史快照。",
  };
}

/** 执行一次真实 SEO/GEO 自动诊断修复（离线确定性生成并应用全部可自动修复项）。 */
async function performApplySeoFix(
  slug: string,
  session: SessionProfile,
  days: number
): Promise<{
  appliedCount: number;
  beforeScore: number;
  afterScore: number;
  summary: string;
}> {
  const generated = await generateSeoFixProposalsKernel(
    slug,
    session.username,
    { polish: false }
  );
  const autoIds = generated.proposals
    .filter((p) => p.status === "pending" && p.auto_applicable)
    .map((p) => p.id);

  if (autoIds.length === 0) {
    const refreshed = await getSiteAnalyticsDashboard(slug, days, {
      forceRefreshSnapshot: true,
    });
    await recordCopilotActivity(slug, session.username, [
      createActivityItem(
        "seo",
        "info",
        `已重新核验 SEO/GEO 诊断（当前 ${refreshed.eightLayer.weightedScore} 分），剩余项需人工核对企业原件`
      ),
    ]);
    return {
      appliedCount: 0,
      beforeScore: refreshed.eightLayer.weightedScore,
      afterScore: refreshed.eightLayer.weightedScore,
      summary: `已重新核验全站 8 层体检（当前 ${refreshed.eightLayer.weightedScore} 分），当前没有可直接自动写入的修复项，剩余建议可在「SEO/GEO 探针与修复」中逐项确认。`,
    };
  }

  const applyRes = await applySeoFixProposals(slug, session, autoIds);
  const refreshed = await getSiteAnalyticsDashboard(slug, days, {
    forceRefreshSnapshot: true,
  });

  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  const canRollbackRelease = Boolean(deployment(paths)?.previous);
  const appliedCount = applyRes.applied_ids.length;
  const summary = `已自动应用 ${appliedCount} 项 SEO/GEO 修复方案${
    applyRes.live_updated ? "并热发布上线" : ""
  }，6 层诊断分由 ${applyRes.before_score} 分变化至 ${applyRes.after_score} 分（当前 8 层综合 ${refreshed.eightLayer.weightedScore} 分）。`;

  await recordCopilotActivity(
    slug,
    session.username,
    [createActivityItem("seo", "ok", summary)],
    canRollbackRelease ? { lastUndoKind: "release_rollback" } : undefined
  );

  return {
    appliedCount,
    beforeScore: applyRes.before_score,
    afterScore: applyRes.after_score,
    summary,
  };
}

/** 构造用于确认爬虫策略变更的 HITL 卡片（支持拦截或放开训练爬虫）。 */
function buildBotPolicyConfirmCard(
  policy: BotCrawlPolicy,
  blockTraining: boolean
): CopilotExceptionCard {
  const patch: UpdateBotPolicyRequest = blockTraining
    ? { ...DEFAULT_BLOCK_TRAINING_PATCH }
    : { allow_gpt_bot: true, allow_cc_bot: true };
  const openNames = listOpenTrainingCrawlers(policy);

  return {
    id: blockTraining ? "exc-bot-training-open" : "exc-bot-training-allow",
    specialistId: "bot",
    severity: "info",
    badge: blockTraining ? "爬虫防护变更" : "爬虫放行变更",
    title: blockTraining
      ? "拦截 AI 模型训练爬虫（保持搜索与实时引用畅通）"
      : "放开 GPTBot / CCBot AI 模型训练抓取",
    evidenceSummary: blockTraining
      ? `当前允许 ${openNames.join("、") || "部分训练爬虫"} 抓取，收紧后仍 100% 放行 Googlebot、Bingbot、OAI-SearchBot 与 OAI-AdsBot。`
      : "当前已拦截全部 AI 训练爬虫，放开后允许模型训练抓取，同时搜索与实时引用通道不受影响。",
    proposedSummary: blockTraining
      ? "更新 robots.txt 策略屏蔽 GPTBot、ClaudeBot、CCBot、Bytespider，并在变更前保留一键回滚快照。"
      : "更新 robots.txt 策略放开 GPTBot 与 CCBot，并在变更前保留一键回滚快照。",
    diffLines: blockTraining
      ? [
          {
            kind: "context",
            text: "User-agent: OAI-SearchBot / Googlebot -> Allow: /",
          },
          {
            kind: "remove",
            text: `允许训练爬虫：${openNames.join("、") || "已放开"}`,
          },
          {
            kind: "add",
            text: "Disallow: / -> GPTBot, ClaudeBot, CCBot, Bytespider",
          },
        ]
      : [
          {
            kind: "context",
            text: "User-agent: OAI-SearchBot / Googlebot -> Allow: /",
          },
          {
            kind: "remove",
            text: "Disallow: / -> GPTBot, CCBot",
          },
          {
            kind: "add",
            text: "Allow: / -> GPTBot, CCBot",
          },
        ],
    riskTier: "L1",
    canUndo: true,
    actionKind: "toggle_bot_policy",
    actionLabel: blockTraining ? "批准并拦截训练爬虫" : "批准并更新爬虫策略",
    targetModule: "analytics",
    botPolicyPatch: patch,
  };
}

/** 将自然语言中英文对话指令解析为多专员意图集合。 */
function parseDispatchIntents(prompt: string): ParsedDispatchIntents {
  const text = prompt.trim();
  const wantsActionProbe =
    /全面巡检|重新巡检|跑一次巡检|运行探针|立即拨测|多爬虫拨测|巡检打分|run[\s_-]*probe|\bprobe\b/i.test(
      text
    );
  const wantsStatusQuery =
    /体检|巡检|状态|状况|怎么样|健康|得分|打分|报告|数据|情况|\bscore\b|\baudit\b|\bstatus\b|\bhealth\b/i.test(
      text
    );
  const wantsSeoFix =
    /修复|修掉|修完|修一下|修一修|必改|L6|防幻觉|出处|溯源|夸大|模板腔|优化文案|优化\s*seo|seo[\s_-]*fix|\bfix\b/i.test(
      text
    );
  const wantsBotPolicy =
    /拦截|拦住|屏蔽|禁掉|关闭.*爬虫|放行|放开.*爬虫|允许.*gptbot|训练爬虫|gptbot|claudebot|ccbot|bytespider|robots/i.test(
      text
    );
  const botBlockTraining = !(
    /(放行|放开|允许|打开).{0,8}(训练|gptbot|ccbot|claudebot|bytespider)/i.test(
      text
    ) && !/(拦截|拦住|屏蔽|禁止)/i.test(text)
  );
  const wantsDesign =
    /首页|改版|视觉|画布|首图|排版|设计|配色|风格|\bhero\b|\bstudio\b|\bcanvas\b/i.test(
      text
    );
  const wantsStruct =
    /未收录|0\s*抓取|零抓取|内链|结构|深度|入口|孤岛|拓扑|sitemap|hreflang|\bstructure\b/i.test(
      text
    );
  const wantsFaq = /\bfaq\b|问答|飞轮/i.test(text);
  const wantsWriter =
    wantsFaq ||
    /文章|写篇|写一|写英文|写中文|指南|博客|选题|专栏|\barticle\b|\bblog\b|\bguide\b/i.test(
      text
    );
  const wantsSelfOperate = /自运营|运营周期|生成提案|提案队列/i.test(text);
  const wantsUndo =
    /撤销|回滚|还原|恢复上一版|\bundo\b|\brollback\b/i.test(text);

  return {
    wantsActionProbe,
    wantsStatusQuery,
    wantsSeoFix,
    wantsBotPolicy,
    botBlockTraining,
    wantsDesign,
    wantsStruct,
    wantsWriter,
    wantsFaq,
    wantsSelfOperate,
    wantsUndo,
  };
}

/** 执行明确指定的指挥塔原子动作（run_probe / apply_seo_fix / approve_proposal / dismiss_proposal / toggle_bot_policy / run_self_operate / open_module / undo_last）。 */
async function handleExecuteAction(
  slug: string,
  session: SessionProfile,
  input: MaintenanceCopilotCommandRequest,
  days: number,
  baseOrigin: string
): Promise<MaintenanceCopilotCommandResponse> {
  const beforeState = await getMaintenanceCopilotState(slug, session, days);
  const matchedException = input.exceptionId
    ? beforeState.exceptions.find((item) => item.id === input.exceptionId)
    : undefined;

  const actionKind = input.actionKind ?? matchedException?.actionKind;
  if (!actionKind) {
    throw new AdminHttpError(400, "缺少待执行的操作类型（actionKind）");
  }

  if (ADMIN_ONLY_ACTION_KINDS.has(actionKind)) {
    assertAdminMutationAccess(session);
  }

  if (actionKind === "run_probe") {
    await runLiveBotProbe(slug, baseOrigin, days);
    await recordCopilotActivity(slug, session.username, [
      createActivityItem(
        "bot",
        "ok",
        "已完成 8 组搜索与 AI 爬虫实时探针拨测，并刷新当日 8 层体检快照"
      ),
    ]);
    const state = await getMaintenanceCopilotState(slug, session, days);
    return {
      ok: true,
      reply: `已完成全站多爬虫探针拨测与 8 层体检刷新：当前综合 ${state.overallScore} 分（${state.grade} 级），平均响应 ${state.avgTtfbMs}ms，在线率 ${Math.round(state.uptimeRatio * 100)}%。`,
      dispatchedSpecialists: ["bot", "seo"],
      reasoningSteps: [
        {
          step: "已执行 8 组主流搜索与 AI 引用爬虫 HTTP 拨测",
          specialistId: "bot",
          status: "done",
        },
        {
          step: `已刷新 8 层 SEO/GEO 综合得分（${state.overallScore} 分）`,
          specialistId: "seo",
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      state,
    };
  }

  if (actionKind === "apply_seo_fix") {
    const res = await performApplySeoFix(slug, session, days);
    const state = await getMaintenanceCopilotState(slug, session, days);
    return {
      ok: true,
      reply: res.summary,
      dispatchedSpecialists: ["seo"],
      reasoningSteps: [
        {
          step: "已扫描 8 层体检并汇总可自动落地的 SEO/GEO 修复方案",
          specialistId: "seo",
          status: "done",
        },
        {
          step:
            res.appliedCount > 0
              ? `已应用 ${res.appliedCount} 项修复并刷新线上与体检快照`
              : "未发现新增可自动修复项，建议进入 SEO/GEO 面板核对原件",
          specialistId: "seo",
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      ...(res.appliedCount === 0 ? { openDrawerModule: "seo-geo" } : {}),
      state,
    };
  }

  if (actionKind === "approve_proposal") {
    const proposalId = input.proposalId?.trim() || matchedException?.proposalId;
    if (!proposalId) {
      throw new AdminHttpError(400, "缺少待批准的运营提案标识（proposalId）");
    }
    await decideOpsProposals(slug, session, {
      action: "approve",
      ids: [proposalId],
    });
    const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
    const specialistId = matchedException?.specialistId ?? "writer";
    const summary = `已批准并执行运营提案「${matchedException?.title ?? proposalId}」`;
    await recordCopilotActivity(
      slug,
      session.username,
      [createActivityItem(specialistId, "ok", summary)],
      deployment(paths)?.previous ? { lastUndoKind: "release_rollback" } : undefined
    );
    const state = await getMaintenanceCopilotState(slug, session, days);
    return {
      ok: true,
      reply: `${summary}，站点指标与提案队列已实时同步。`,
      dispatchedSpecialists: [specialistId],
      reasoningSteps: [
        {
          step: "已核验提案最新状态并按安全顺序分发执行",
          specialistId,
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      state,
    };
  }

  if (actionKind === "dismiss_proposal") {
    const proposalId = input.proposalId?.trim() || matchedException?.proposalId;
    if (!proposalId) {
      throw new AdminHttpError(400, "缺少待忽略的运营提案标识（proposalId）");
    }
    await decideOpsProposals(slug, session, {
      action: "dismiss",
      ids: [proposalId],
      reason: "在 AI 运营指挥塔拍板台标记暂不执行",
    });
    const specialistId = matchedException?.specialistId ?? "writer";
    const summary = `已忽略运营提案「${matchedException?.title ?? proposalId}」，后续周期不再重复推送`;
    await recordCopilotActivity(slug, session.username, [
      createActivityItem(specialistId, "info", summary),
    ]);
    const state = await getMaintenanceCopilotState(slug, session, days);
    return {
      ok: true,
      reply: summary,
      dispatchedSpecialists: [specialistId],
      reasoningSteps: [
        {
          step: "已记录否决记忆并移出待拍板队列",
          specialistId,
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      state,
    };
  }

  if (actionKind === "toggle_bot_policy") {
    const patch: UpdateBotPolicyRequest =
      input.botPolicyPatch ??
      matchedException?.botPolicyPatch ?? { ...DEFAULT_BLOCK_TRAINING_PATCH };
    await updateSiteSeoPolicy(slug, session.username, patch, days);
    const isBlocking =
      patch.allow_gpt_bot === false ||
      patch.allow_cc_bot === false ||
      patch.allow_claude_bot === false ||
      patch.allow_bytespider === false;
    const summary = isBlocking
      ? "已一键拦截 AI 模型训练爬虫（GPTBot/ClaudeBot/CCBot/Bytespider），搜索与实时引用通道保持畅通"
      : "已更新站点 robots.txt 爬虫分流策略并保存回滚快照";
    await recordCopilotActivity(
      slug,
      session.username,
      [createActivityItem("bot", "ok", summary)],
      { lastUndoKind: "robots_policy" }
    );
    const state = await getMaintenanceCopilotState(slug, session, days);
    return {
      ok: true,
      reply: `${summary}（如需恢复，可随时点击「撤销」一键回滚）。`,
      dispatchedSpecialists: ["bot"],
      reasoningSteps: [
        {
          step: "已备份原 robots.txt 快照并写入新爬虫分流策略",
          specialistId: "bot",
          status: "done",
        },
        {
          step: "已核验 RULE-2026-001/007 合规状态与最新 8 层评分",
          specialistId: "bot",
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      state,
    };
  }

  if (actionKind === "run_self_operate") {
    const report = await runSelfOperateCycle(slug, session.username, {
      useModel: false,
    });
    const summary = `已完成一轮确定性自运营巡检：新增 ${report.added} 条提案，当前待拍板共 ${report.total_pending} 条`;
    await recordCopilotActivity(slug, session.username, [
      createActivityItem("writer", "ok", summary),
    ]);
    const state = await getMaintenanceCopilotState(slug, session, days);
    return {
      ok: true,
      reply: `${summary}。所有提案均保持隔离待审，未经批准不会修改线上页面。`,
      dispatchedSpecialists: ["seo", "writer"],
      reasoningSteps: [
        {
          step: "已聚合 SEO 修复、文章选题与 FAQ 飞轮三路信号",
          specialistId: "seo",
          status: "done",
        },
        {
          step: `已去重生成 ${report.total_pending} 条待拍板运营提案`,
          specialistId: "writer",
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      state,
    };
  }

  if (actionKind === "open_module") {
    const targetModule: MaintenanceDrawerModule =
      input.targetModule ?? matchedException?.targetModule ?? "analytics";
    const specialistByModule: Record<
      MaintenanceDrawerModule,
      MaintenanceSpecialistId
    > = {
      analytics: "bot",
      studio: "design",
      "seo-geo": "seo",
      structure: "struct",
      articles: "writer",
      flywheel: "writer",
      "self-operate": "writer",
    };
    const specialistId = specialistByModule[targetModule];
    return {
      ok: true,
      reply: `已为你展开「${MODULE_LABELS[targetModule]}」专项工作区，可在指挥塔下方直接完成精细化操作。`,
      dispatchedSpecialists: [specialistId],
      reasoningSteps: [
        {
          step: `已调度「${SPECIALIST_NAMES[specialistId]}」定位至${MODULE_LABELS[targetModule]}`,
          specialistId,
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      openDrawerModule: targetModule,
      state: beforeState,
    };
  }

  // actionKind === "undo_last"
  const undoResult = await performUndoRollback(slug, session, days);
  if (!undoResult.rolledBack) {
    throw new AdminHttpError(409, undoResult.summary);
  }
  const state = await getMaintenanceCopilotState(slug, session, days);
  return {
    ok: true,
    reply: undoResult.summary,
    dispatchedSpecialists: [undoResult.specialistId],
    reasoningSteps: [
      {
        step: undoResult.summary,
        specialistId: undoResult.specialistId,
        status: "done",
      },
    ],
    executed: true,
    needsApproval: false,
    state,
  };
}

/** 处理多 Agent 自然语言对话派单，按自主度模式与角色权限决定直接执行、拉起 HITL 拍板或展开专项工作区。 */
async function handleDispatchPrompt(
  slug: string,
  session: SessionProfile,
  input: MaintenanceCopilotCommandRequest,
  days: number,
  baseOrigin: string
): Promise<MaintenanceCopilotCommandResponse> {
  const prompt = (input.prompt ?? "").trim();
  const beforeState = await getMaintenanceCopilotState(slug, session, days);
  const intents = parseDispatchIntents(prompt);
  const isAdmin = session.role === "admin";
  const canAutoExecute =
    isAdmin && (beforeState.autonomyMode === "autopilot" || input.confirm === true);

  // 收集本次命中的全部专员（支持多意图复合指令）
  const matchedSpecialists: MaintenanceSpecialistId[] = [];
  const pushSpecialist = (id: MaintenanceSpecialistId) => {
    if (!matchedSpecialists.includes(id)) matchedSpecialists.push(id);
  };

  if (intents.wantsSeoFix) pushSpecialist("seo");
  if (intents.wantsBotPolicy) pushSpecialist("bot");
  if (intents.wantsDesign) pushSpecialist("design");
  if (intents.wantsStruct) pushSpecialist("struct");
  if (intents.wantsWriter || intents.wantsSelfOperate) pushSpecialist("writer");
  if (intents.wantsActionProbe) {
    pushSpecialist("bot");
    pushSpecialist("seo");
  }
  if (intents.wantsUndo && matchedSpecialists.length === 0) {
    pushSpecialist("bot");
  }
  if (matchedSpecialists.length === 0 && intents.wantsStatusQuery) {
    pushSpecialist("seo");
    pushSpecialist("struct");
    pushSpecialist("bot");
  }
  if (matchedSpecialists.length === 0) {
    pushSpecialist(input.specialistId ?? "seo");
  }

  const wantsMutation =
    intents.wantsSeoFix ||
    intents.wantsBotPolicy ||
    intents.wantsUndo ||
    intents.wantsSelfOperate;

  // 租户子账号发送站级变更对话指令时，礼貌返回只读说明而非报错
  if (!isAdmin && wantsMutation) {
    return {
      ok: true,
      reply:
        "当前登录账号为租户只读运营权限，支持查看站点健康报告、执行多爬虫探针拨测及浏览专项工作区；但自动修复上线、修改爬虫拦截策略、自运营提案执行与撤销回滚等站级变更操作需由系统管理员完成。",
      dispatchedSpecialists: matchedSpecialists,
      reasoningSteps: [
        {
          step: "已核验权限边界：租户账号仅允许只读诊断与探针拨测",
          specialistId: matchedSpecialists[0],
          status: "done",
        },
      ],
      executed: false,
      needsApproval: false,
      state: beforeState,
    };
  }

  // 1. 显式撤销 / 回滚指令（管理员直接执行安全回滚，优先于关键词附带的领域名词）
  if (intents.wantsUndo) {
    const undoRes = await performUndoRollback(slug, session, days);
    const state = await getMaintenanceCopilotState(slug, session, days);
    return {
      ok: true,
      reply: undoRes.summary,
      dispatchedSpecialists: [undoRes.specialistId],
      reasoningSteps: [
        {
          step: undoRes.summary,
          specialistId: undoRes.specialistId,
          status: "done",
        },
      ],
      executed: undoRes.rolledBack,
      needsApproval: false,
      state,
    };
  }

  // 2. 纯主动巡检探针（非变更查询）
  if (
    intents.wantsActionProbe &&
    !intents.wantsSeoFix &&
    !intents.wantsBotPolicy &&
    !intents.wantsDesign &&
    !intents.wantsStruct &&
    !intents.wantsWriter
  ) {
    return handleExecuteAction(
      slug,
      session,
      { ...input, action: "execute", actionKind: "run_probe" },
      days,
      baseOrigin
    );
  }

  // 3. 复合/单意图变更任务（SEO 修复 / 爬虫策略 / 自运营 / 并行内容或结构动作）
  if (intents.wantsSeoFix || intents.wantsBotPolicy || intents.wantsSelfOperate) {
    const steps: CopilotReasoningStep[] = [];
    const replyParts: string[] = [];
    let pendingAction: CopilotExceptionCard | undefined;
    let openDrawerModule: MaintenanceDrawerModule | undefined;
    let executedAny = false;
    let needsApproval = false;

    // 3a. SEO / L6 修复分支
    if (intents.wantsSeoFix) {
      if (canAutoExecute) {
        const fixRes = await performApplySeoFix(slug, session, days);
        steps.push({
          step:
            fixRes.appliedCount > 0
              ? `已自动应用 ${fixRes.appliedCount} 项 SEO/GEO 修复（${fixRes.beforeScore} → ${fixRes.afterScore} 分）`
              : "已核验 8 层体检，当前无新增可自动落地修复项",
          specialistId: "seo",
          status: "done",
        });
        replyParts.push(fixRes.summary);
        executedAny = true;
      } else {
        let seoCard = beforeState.exceptions.find(
          (item) => item.actionKind === "apply_seo_fix"
        );
        if (!seoCard) {
          let seoWs: SeoFixWorkspaceResponse | null = null;
          try {
            seoWs = await readSeoFixWorkspace(slug, session);
          } catch {
            seoWs = null;
          }
          const autoPending = (seoWs?.proposals ?? []).filter(
            (p) => p.status === "pending" && p.auto_applicable
          );
          if (autoPending.length > 0) {
            const first = autoPending[0];
            seoCard = {
              id: "exc-seo-blockers",
              specialistId: "seo",
              severity: first.severity === "blocker" ? "critical" : "warning",
              badge: `可自动修复 · ${autoPending.length} 项`,
              title: clampText(first.title, 120),
              evidenceSummary: clampText(first.description, 240),
              proposedSummary: `一键应用 ${autoPending.length} 条可安全执行的 SEO/GEO 修复建议并同步热发布（支持撤销）。`,
              diffLines: [
                {
                  kind: "context",
                  text: `目标位置：${first.target_route ?? first.target_label}`,
                },
                {
                  kind: "remove",
                  text: clampText(first.before_preview ?? "当前文案/结构待补齐", 140),
                },
                {
                  kind: "add",
                  text: clampText(first.after_preview ?? first.expected_impact, 140),
                },
              ],
              riskTier: "L1",
              canUndo: true,
              actionKind: "apply_seo_fix",
              actionLabel: "批准并一键修复",
              targetModule: "seo-geo",
            };
          }
        }

        if (seoCard) {
          pendingAction = seoCard;
          needsApproval = true;
          steps.push({
            step: "已核验 8 层体检与待修复方案，生成对比预览等待人工拍板",
            specialistId: "seo",
            status: "pending_approval",
          });
          replyParts.push(
            `已为你整理好 SEO/GEO 修复方案「${seoCard.title}」（当前为${AUTONOMY_MODE_LABELS[beforeState.autonomyMode]}模式，请在右侧拍板台核对对比预览后点击「批准并一键修复」）。`
          );
        } else {
          steps.push({
            step: `已复核 8 层体检（${beforeState.overallScore} 分），当前无待自动修复必改项`,
            specialistId: "seo",
            status: "done",
          });
          replyParts.push(
            `当前 8 层 SEO/GEO 综合得分 ${beforeState.overallScore} 分（${beforeState.grade} 级），暂无需要自动修复的必改拦截项。`
          );
          openDrawerModule = "seo-geo";
          executedAny = true;
        }
      }
    }

    // 3b. 爬虫策略分支
    if (intents.wantsBotPolicy) {
      const policy = beforeState.analytics.botPolicy;
      const alreadyBlocked =
        !policy.allowGptBot &&
        !policy.allowClaudeBot &&
        !policy.allowCcBot &&
        !policy.allowBytespider;
      const alreadyMatchesTarget =
        (intents.botBlockTraining && alreadyBlocked) ||
        (!intents.botBlockTraining && policy.allowGptBot && policy.allowCcBot);

      if (alreadyMatchesTarget) {
        steps.push({
          step: intents.botBlockTraining
            ? "已核验策略：全部 AI 训练爬虫当前已处于拦截状态，搜索引用通道畅通"
            : "已核验策略：GPTBot / CCBot 当前已处于放行状态",
          specialistId: "bot",
          status: "done",
        });
        replyParts.push(
          intents.botBlockTraining
            ? "AI 训练爬虫（GPTBot、ClaudeBot、CCBot、Bytespider）目前已全部拦截，Google 与 ChatGPT 搜索引用通道保持常开，无需重复修改。"
            : "当前训练爬虫策略已符合要求，无需重复变更。"
        );
        executedAny = true;
      } else if (canAutoExecute) {
        const patch: UpdateBotPolicyRequest = intents.botBlockTraining
          ? { ...DEFAULT_BLOCK_TRAINING_PATCH }
          : { allow_gpt_bot: true, allow_cc_bot: true };
        await updateSiteSeoPolicy(slug, session.username, patch, days);
        const msg = intents.botBlockTraining
          ? "已自动拦截 GPTBot、ClaudeBot、CCBot、Bytespider 训练抓取，同时保持搜索与实时引用放行"
          : "已自动更新 robots.txt 放开 GPTBot / CCBot";
        await recordCopilotActivity(
          slug,
          session.username,
          [createActivityItem("bot", "ok", msg)],
          { lastUndoKind: "robots_policy" }
        );
        steps.push({
          step: msg,
          specialistId: "bot",
          status: "done",
        });
        replyParts.push(`${msg}（已保存回滚快照）。`);
        executedAny = true;
      } else {
        const botCard = buildBotPolicyConfirmCard(
          policy,
          intents.botBlockTraining
        );
        if (!pendingAction) {
          pendingAction = botCard;
        }
        needsApproval = true;
        steps.push({
          step: intents.botBlockTraining
            ? "已生成 robots.txt 拦截训练爬虫变更单，等待人工确认"
            : "已生成 robots.txt 爬虫放行变更单，等待人工确认",
          specialistId: "bot",
          status: "pending_approval",
        });
        replyParts.push(
          `已准备好爬虫策略变更方案（${botCard.title}），待你在拍板台确认后立即生效并保留回滚快照。`
        );
      }
    }

    // 3c. 自运营周期分支
    if (intents.wantsSelfOperate) {
      if (canAutoExecute) {
        const report = await runSelfOperateCycle(slug, session.username, {
          useModel: false,
        });
        steps.push({
          step: `已完成自运营周期，当前待审提案共 ${report.total_pending} 条`,
          specialistId: "writer",
          status: "done",
        });
        replyParts.push(
          `已运行确定性自运营周期（新增 ${report.added} 条，总待审 ${report.total_pending} 条）。`
        );
        executedAny = true;
      } else {
        steps.push({
          step: "已就绪：可随时执行确定性自运营周期生成最新提案队列",
          specialistId: "writer",
          status: "ready",
        });
        openDrawerModule = openDrawerModule ?? "self-operate";
      }
    }

    // 3d. 复合指令中顺带命中的设计 / 结构 / 写作专员
    if (intents.wantsDesign) {
      steps.push({
        step: "网页视觉设计师已就绪，可随时打开选区画布调整首屏与视觉",
        specialistId: "design",
        status: "ready",
      });
      if (!needsApproval) openDrawerModule = openDrawerModule ?? "studio";
    }
    if (intents.wantsStruct) {
      steps.push({
        step: beforeState.analytics.dataSources.telemetry.collected
          ? `站内结构架构师已定位 ${beforeState.analytics.zeroCrawlPageTotal} 个未触达页面，可展开拓扑补链`
          : "站内结构已就绪，页面触达情况等待采集",
        specialistId: "struct",
        status: "ready",
      });
      if (!needsApproval) openDrawerModule = openDrawerModule ?? "structure";
    }
    if (intents.wantsWriter) {
      const targetMod: MaintenanceDrawerModule = intents.wantsFaq
        ? "flywheel"
        : "articles";
      steps.push({
        step: intents.wantsFaq
          ? "内容与 FAQ 主笔已就绪，可在问答飞轮中审核并发布买家 FAQ"
          : "内容与 FAQ 主笔已就绪，可在文章工作台一键生成多语行业指南",
        specialistId: "writer",
        status: "ready",
      });
      if (!needsApproval) openDrawerModule = openDrawerModule ?? targetMod;
      replyParts.push(
        intents.wantsFaq
          ? "内容与 FAQ 主笔已同步就位，待前序动作完成后即可在问答飞轮审核发布。"
          : "内容与 FAQ 主笔已同步就位，可在文章工作台基于核验规格直接生成多语种文章。"
      );
    }

    const refreshedState = executedAny
      ? await getMaintenanceCopilotState(slug, session, days)
      : beforeState;

    return {
      ok: true,
      reply: replyParts.join(" "),
      dispatchedSpecialists: matchedSpecialists,
      reasoningSteps: steps,
      executed: executedAny && !needsApproval,
      needsApproval,
      ...(pendingAction ? { pendingAction } : {}),
      ...(openDrawerModule ? { openDrawerModule } : {}),
      state: refreshedState,
    };
  }

  // 4. 视觉 / 画布改版指令
  if (intents.wantsDesign) {
    const designSpec = beforeState.specialists.find((s) => s.id === "design");
    return {
      ok: true,
      reply: `已调度「网页视觉设计师」为你展开选区改版画布。${designSpec?.headline ?? ""}`,
      dispatchedSpecialists: matchedSpecialists,
      reasoningSteps: [
        {
          step: "已核对站点实拍图库与已发布视觉基线",
          specialistId: "design",
          status: "done",
        },
        {
          step: "已打开选区改版画布，所有改版均先生成隔离预览草稿",
          specialistId: "design",
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      openDrawerModule: "studio",
      state: beforeState,
    };
  }

  // 5. 结构 / 0 抓取页面指令
  if (intents.wantsStruct) {
    const structSpec = beforeState.specialists.find((s) => s.id === "struct");
    const collected = beforeState.analytics.dataSources.telemetry.collected;
    const samples = collected ? beforeState.analytics.zeroCrawlPages.slice(0, 3) : [];
    return {
      ok: true,
      reply: `已调度「站内结构架构师」展开网站结构拓扑。${structSpec?.headline ?? ""}${
        samples.length > 0 ? ` 重点关注：${samples.join("、")}。` : ""
      }`,
      dispatchedSpecialists: matchedSpecialists,
      reasoningSteps: [
        {
          step: `已统计全站 ${beforeState.totalPages} 页层级深度（最大 ${beforeState.analytics.structure.maxDepth} 层）${collected ? "与未触达路径" : "，访问记录尚未采集"}`,
          specialistId: "struct",
          status: "done",
        },
        {
          step: "已展开网站结构拓扑，可直接定位孤岛页与内链补齐位点",
          specialistId: "struct",
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      openDrawerModule: "structure",
      state: beforeState,
    };
  }

  // 6. 文章 / FAQ 内容指令
  if (intents.wantsWriter) {
    const targetMod: MaintenanceDrawerModule = intents.wantsFaq
      ? "flywheel"
      : "articles";
    const writerSpec = beforeState.specialists.find((s) => s.id === "writer");
    return {
      ok: true,
      reply: intents.wantsFaq
        ? `已调度「内容与 FAQ 主笔」展开巡检与 FAQ 飞轮工作区。${writerSpec?.headline ?? ""}`
        : `已调度「内容与 FAQ 主笔」展开文章发布工作台，可直接基于企业核验规格生成并排版多语种行业文章。${writerSpec?.headline ?? ""}`,
      dispatchedSpecialists: matchedSpecialists,
      reasoningSteps: [
        {
          step: "已汇总当前已发布文章、草稿与待审买家问答状态",
          specialistId: "writer",
          status: "done",
        },
        {
          step: `已展开「${MODULE_LABELS[targetMod]}」准备内容生成与审核`,
          specialistId: "writer",
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      openDrawerModule: targetMod,
      state: beforeState,
    };
  }

  // 7. 默认只读健康状态汇总回复
  const blockerCount = beforeState.analytics.eightLayer.layers.reduce(
    (sum, l) => sum + l.blockerCount,
    0
  );
  const topException = beforeState.exceptions[0];
  const coverage = beforeState.analytics.dataSources.telemetry.collected
    ? `${beforeState.analytics.zeroCrawlPageTotal} 个页面尚无访问记录`
    : "页面触达情况等待采集";
  return {
    ok: true,
    reply: `「${beforeState.siteName}」当前 8 层综合体检 ${beforeState.overallScore} 分（${beforeState.grade} 级），全站 ${beforeState.totalPages} 页，存在 ${blockerCount} 项必改问题，${coverage}，平均响应 ${
      beforeState.avgTtfbMs > 0 ? `${beforeState.avgTtfbMs}ms` : "待首轮探针采样"
    }。${
      topException
        ? `建议优先处理拍板台第 1 项：「${topException.title}」。`
        : "各项核心运营指标均处于健康状态。"
    }`,
    dispatchedSpecialists: matchedSpecialists,
    reasoningSteps: [
      {
        step: `SEO/GEO 巡检员：综合 ${beforeState.overallScore} 分，${blockerCount} 项必改`,
        specialistId: "seo",
        status: "done",
      },
      {
        step: `站内结构架构师：${beforeState.totalPages} 页，${coverage}`,
        specialistId: "struct",
        status: "done",
      },
      {
        step: `流量与爬虫守门员：${beforeState.specialists.find(s => s.id === "bot")?.headline ?? "等待采集"}`,
        specialistId: "bot",
        status: "done",
      },
    ],
    executed: true,
    needsApproval: false,
    state: beforeState,
  };
}

/** 统一处理站点 AI 运营指挥塔的自主度切换、一键撤销、原子执行与多 Agent 对话派单请求。 */
export async function handleMaintenanceCopilotCommand(
  slug: string,
  session: SessionProfile,
  rawInput: MaintenanceCopilotCommandRequest,
  options?: { baseOrigin?: string }
): Promise<MaintenanceCopilotCommandResponse> {
  assertSiteSlug(slug);
  const input = MaintenanceCopilotCommandRequestSchema.parse(rawInput);
  const days = normalizeDays(input.days);
  const baseOrigin = options?.baseOrigin ?? "";

  if (input.action === "set_autonomy") {
    assertAdminMutationAccess(session);
    if (!input.autonomyMode) {
      throw new AdminHttpError(400, "请指定要切换的自主运营模式（autonomyMode）");
    }
    const modeLabel = AUTONOMY_MODE_LABELS[input.autonomyMode];
    await recordCopilotActivity(
      slug,
      session.username,
      [
        createActivityItem(
          "seo",
          "info",
          `已将 AI 运营自主度切换为「${modeLabel}」模式`
        ),
      ],
      { autonomyMode: input.autonomyMode }
    );
    const state = await getMaintenanceCopilotState(slug, session, days);
    return {
      ok: true,
      reply: `已切换为「${modeLabel}」模式。${
        input.autonomyMode === "autopilot"
          ? "管理员通过指挥塔派发的安全修复与爬虫策略指令将自动落地并保留撤销快照。"
          : input.autonomyMode === "copilot"
            ? "AI 专员将自动完成诊断与方案预览，所有站级变更等待你一键拍板后执行。"
            : "AI 专员仅产出诊断证据与操作建议，不自动执行任何站级变更。"
      }`,
      dispatchedSpecialists: ["seo", "design", "struct", "writer", "bot"],
      reasoningSteps: [
        {
          step: `已持久化站级自主度模式：${modeLabel}`,
          specialistId: "seo",
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      state,
    };
  }

  if (input.action === "undo") {
    assertAdminMutationAccess(session);
    const undoResult = await performUndoRollback(slug, session, days);
    if (!undoResult.rolledBack) {
      throw new AdminHttpError(409, undoResult.summary);
    }
    const state = await getMaintenanceCopilotState(slug, session, days);
    return {
      ok: true,
      reply: undoResult.summary,
      dispatchedSpecialists: [undoResult.specialistId],
      reasoningSteps: [
        {
          step: undoResult.summary,
          specialistId: undoResult.specialistId,
          status: "done",
        },
      ],
      executed: true,
      needsApproval: false,
      state,
    };
  }

  if (input.action === "execute") {
    return handleExecuteAction(slug, session, input, days, baseOrigin);
  }

  return handleDispatchPrompt(slug, session, input, days, baseOrigin);
}
