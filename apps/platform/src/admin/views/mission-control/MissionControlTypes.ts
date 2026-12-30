import type {
  CopilotExceptionCard,
  MaintenanceDrawerModule,
  MaintenanceSpecialistId,
  SeoLayerSummary,
  SiteAnalyticsDashboardResponse,
  OperationsWallReview,
  OperationsWallSite,
} from "@siteforge/contracts";

/** 运营看板四列状态泳道键。 */
export type KanbanColumnKey = "critical" | "warning" | "approval" | "done";

/** 今日任务工作区双视图模式：泳道看板或优先级清单。 */
export type BoardViewMode = "kanban" | "list";

/** 清单视图的优先级分类。 */
export type TodayPrioritySeverity = "critical" | "warning" | "todo";

/** 清单视图筛选条件。 */
export type TodayPriorityFilter = "all" | TodayPrioritySeverity;

/** 板块筛选键：全部或 6 大板块之一。 */
export type BoardModuleFilter = "all" | Exclude<MaintenanceDrawerModule, "self-operate">;

/** 健康面板子图表视图模式。 */
export type HealthChartMode = "trend" | "layers";

/** 实时站点缩略预览模式：线上正式站或候选草稿。 */
export type LivePreviewMode = "live" | "candidate";

export interface HealthTrendPoint {
  date: string;
  label: string;
  score: number;
  blockerCount: number;
  warningCount: number;
}

export interface HealthTrendMeta {
  points: HealthTrendPoint[];
  delta: number | null;
  layers: SeoLayerSummary[];
  blockerTotal: number;
  warningTotal: number;
  passedLayers: number;
  totalLayers: number;
}

export interface TodayIssueItem {
  id: string;
  severity: TodayPrioritySeverity;
  /** 原始所属泳道，用于在从「今日已完成」移回时恢复归属列。 */
  baseColumn: Exclude<KanbanColumnKey, "done">;
  /** 当前所在泳道。 */
  kanbanColumn: KanbanColumnKey;
  layerTag: string;
  title: string;
  why: string;
  how: string;
  targetLabel?: string;
  targetModule: MaintenanceDrawerModule;
  actionLabel: string;
  exceptionCard?: CopilotExceptionCard;
  wallReview?: OperationsWallReview;
  wallOrderId?: string;
  aiPrompt?: string;
  /** 由当日真实历史记录自动归入已完成列（不可拖回待办）。 */
  isAutoCompleted?: boolean;
  /** 由操作者在看板内手动核销完成（支持一键移回待办）。 */
  isLocallyCompleted?: boolean;
  completedAt?: string;
}

export interface KanbanColumnMeta {
  key: KanbanColumnKey;
  title: string;
  subtitle: string;
  toneClass: "is-danger" | "is-warn" | "is-blue" | "is-ok";
}

export interface KanbanColumnBucket {
  meta: KanbanColumnMeta;
  items: TodayIssueItem[];
}

export interface BuildTodayIssuesParams {
  exceptions: ReadonlyArray<CopilotExceptionCard>;
  analytics?: SiteAnalyticsDashboardResponse | null;
  site?: OperationsWallSite;
  isAdmin: boolean;
  pendingOpsCount: number;
  localDoneIds?: ReadonlySet<string> | ReadonlyArray<string>;
  /** ISO YYYY-MM-DD 日期字符串，默认取本地今天。 */
  todayDateKey?: string;
}

export const SPECIALIST_DISPLAY_FALLBACK: Record<MaintenanceSpecialistId, string> = {
  seo: "SEO/GEO 巡检员",
  design: "网页视觉设计师",
  writer: "内容与 FAQ 主笔",
  struct: "站内结构架构师",
  bot: "流量与爬虫守门员",
};

export const KANBAN_COLUMN_META: ReadonlyArray<KanbanColumnMeta> = [
  {
    key: "critical",
    title: "必改阻断",
    subtitle: "直接影响收录、合规或 AI 引用的高优问题",
    toneClass: "is-danger",
  },
  {
    key: "warning",
    title: "需关注优化",
    subtitle: "可提分或提升抓取覆盖的中优先级改进",
    toneClass: "is-warn",
  },
  {
    key: "approval",
    title: "待人工审批",
    subtitle: "待拍板改版草稿、FAQ 草案与 AI 提案",
    toneClass: "is-blue",
  },
  {
    key: "done",
    title: "今日已完成",
    subtitle: "今日已发布落盘或已核销处理的运营事项",
    toneClass: "is-ok",
  },
];

export const BOARD_MODULE_FILTERS: ReadonlyArray<{
  key: BoardModuleFilter;
  label: string;
}> = [
  { key: "all", label: "全部板块" },
  { key: "seo-geo", label: "SEO/GEO" },
  { key: "structure", label: "网站结构" },
  { key: "studio", label: "选区改版" },
  { key: "articles", label: "文章发布" },
  { key: "flywheel", label: "巡检与 FAQ" },
  { key: "analytics", label: "数据看板" },
];

/** 获取本地日期键 YYYY-MM-DD，用于隔离当日看板核销状态与匹配今日历史完成项。 */
export function getTodayDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** 将日期字符串格式化为紧凑的 MM/DD 刻度标签。 */
export function formatShortDateLabel(raw: string): string {
  if (!raw) return "--";
  const match = raw.match(/(\d{2})-(\d{2})(?:T|$)/);
  if (match) return `${match[1]}/${match[2]}`;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10);
  const m = String(parsed.getMonth() + 1).padStart(2, "0");
  const d = String(parsed.getDate()).padStart(2, "0");
  return `${m}/${d}`;
}

/** 根据分数返回语义颜色，保持低噪音视觉层级。 */
export function getScoreColor(score: number): string {
  if (score >= 85) return "#059669";
  if (score >= 65) return "#d97706";
  return "#dc2626";
}

/** 组装站点真实健康度历史趋势数据（优先使用 dailySeo 快照，单日基线时回退结合历史首日分值）。 */
export function buildHealthTrendMeta(
  analytics: SiteAnalyticsDashboardResponse | null | undefined,
  overallScore: number
): HealthTrendMeta {
  const layers = analytics?.eightLayer.layers ?? [];
  const blockerTotal = layers.reduce((sum, l) => sum + l.blockerCount, 0);
  const warningTotal = layers.reduce((sum, l) => sum + l.warningCount, 0);
  const passedLayers = layers.filter(
    (l) => l.blockerCount === 0 && l.score >= 70
  ).length;

  const rawDaily = analytics?.dailySeo ?? [];
  let points: HealthTrendPoint[] = rawDaily.slice(-14).map((snap) => ({
    date: snap.date,
    label: formatShortDateLabel(snap.date),
    score: Math.round(snap.overallScore),
    blockerCount: snap.blockerCount,
    warningCount: snap.warningCount,
  }));

  if (points.length === 0) {
    const todayLabel = formatShortDateLabel(
      analytics?.eightLayer.auditedAt ?? new Date().toISOString()
    );
    if (
      typeof analytics?.history.scoreFrom === "number" &&
      analytics.history.firstEventAt
    ) {
      points = [
        {
          date: analytics.history.firstEventAt,
          label: formatShortDateLabel(analytics.history.firstEventAt),
          score: Math.round(analytics.history.scoreFrom),
          blockerCount: blockerTotal,
          warningCount: warningTotal,
        },
        {
          date: analytics.eightLayer.auditedAt,
          label: todayLabel,
          score: Math.round(overallScore),
          blockerCount: blockerTotal,
          warningCount: warningTotal,
        },
      ];
    } else {
      points = [
        {
          date: analytics?.eightLayer.auditedAt ?? "今天",
          label: "今天",
          score: Math.round(overallScore),
          blockerCount: blockerTotal,
          warningCount: warningTotal,
        },
      ];
    }
  } else if (
    points.length === 1 &&
    typeof analytics?.history.scoreFrom === "number" &&
    Math.round(analytics.history.scoreFrom) !== points[0].score
  ) {
    points = [
      {
        date: analytics.history.firstEventAt ?? "初版",
        label: analytics.history.firstEventAt
          ? formatShortDateLabel(analytics.history.firstEventAt)
          : "初版",
        score: Math.round(analytics.history.scoreFrom),
        blockerCount: points[0].blockerCount,
        warningCount: points[0].warningCount,
      },
      ...points,
    ];
  }

  const firstScore = points[0]?.score ?? Math.round(overallScore);
  const lastScore = points[points.length - 1]?.score ?? Math.round(overallScore);
  const delta = points.length >= 2 ? lastScore - firstScore : null;

  return {
    points,
    delta,
    layers,
    blockerTotal,
    warningTotal,
    passedLayers,
    totalLayers: layers.length || 8,
  };
}

/** 根据历史事件来源映射到对应的专项维护板块，便于从「今日已完成」卡片回溯详情。 */
function mapHistorySourceToModule(
  source: NonNullable<SiteAnalyticsDashboardResponse["history"]["events"][number]>["source"]
): MaintenanceDrawerModule {
  switch (source) {
    case "deployment":
    case "build":
      return "studio";
    case "seo":
      return "seo-geo";
    case "article":
      return "articles";
    case "faq":
    case "maintenance":
    case "policy":
      return "flywheel";
    case "crawler":
    case "live_check":
    case "inquiry":
    default:
      return "analytics";
  }
}

/** 汇总跨板块真实问题、待审批项与今日已完成事项，输出同时支撑泳道看板与优先级清单的统一集合。 */
export function buildTodayPriorityIssues({
  exceptions,
  analytics,
  site,
  isAdmin,
  pendingOpsCount,
  localDoneIds,
  todayDateKey,
}: BuildTodayIssuesParams): TodayIssueItem[] {
  const items: TodayIssueItem[] = [];
  const seenKeys = new Set<string>();
  const doneSet =
    localDoneIds instanceof Set ? localDoneIds : new Set(localDoneIds ?? []);
  const todayKey = todayDateKey || getTodayDateKey();

  const pushUnique = (
    draft: Omit<TodayIssueItem, "kanbanColumn" | "isLocallyCompleted">
  ) => {
    const normKey = `${draft.layerTag}::${draft.title.trim().toLowerCase()}`;
    if (seenKeys.has(normKey)) return;
    seenKeys.add(normKey);
    const isLocallyCompleted = !draft.isAutoCompleted && doneSet.has(draft.id);
    items.push({
      ...draft,
      isLocallyCompleted,
      kanbanColumn:
        draft.isAutoCompleted || isLocallyCompleted ? "done" : draft.baseColumn,
    });
  };

  for (const card of exceptions) {
    if (!isAdmin && card.targetModule === "self-operate") continue;
    if (card.id === "exc-struct-zero-crawl" && !analytics?.dataSources.telemetry.collected) continue;
    const severity: TodayPrioritySeverity =
      card.severity === "critical"
        ? "critical"
        : card.severity === "warning"
          ? "warning"
          : "todo";
    const baseColumn: Exclude<KanbanColumnKey, "done"> =
      card.severity === "critical" ? "critical" : "approval";
    pushUnique({
      id: `exc-${card.id}`,
      severity,
      baseColumn,
      layerTag: card.badge || SPECIALIST_DISPLAY_FALLBACK[card.specialistId],
      title: card.title,
      why: card.evidenceSummary || "系统巡检识别到影响站点收录或转化的异常项。",
      how: card.proposedSummary || "点击右侧按钮可直接查看差异并批准执行修复。",
      targetModule: card.targetModule ?? "seo-geo",
      actionLabel:
        card.actionKind === "open_module"
          ? card.actionLabel || "进入对应板块"
          : "批准执行",
      exceptionCard: card,
    });
  }

  const layerNameMap = new Map(
    (analytics?.eightLayer.layers ?? []).map((l) => [l.id, l.name])
  );
  const failingProbes = (analytics?.eightLayer.probes ?? [])
    .filter((p) => p.status === "fail" || p.status === "warning")
    .sort((a, b) => {
      const rank = (status: string, impact: string) =>
        (status === "fail" ? 0 : 10) +
        (impact === "high" ? 0 : impact === "medium" ? 1 : 2);
      return rank(a.status, a.impact) - rank(b.status, b.impact);
    });

  // 单项修复卡沿用探针的层级、证据和建议，队列保留可打开审批的那一个入口。
  const linked = new Map(items.filter(item => item.exceptionCard?.relatedProbeId)
    .map(item => [item.exceptionCard?.relatedProbeId, item]));
  for (const probe of failingProbes.slice(0, 8)) {
    const layerTitle = layerNameMap.get(probe.layer);
    const layerTag = layerTitle ? `${probe.layer} ${layerTitle}` : probe.layer;
    const repair = linked.get(probe.id);
    if (repair) {
      repair.layerTag = layerTag;
      repair.why = probe.evidence || repair.why;
      repair.how = probe.remediation || repair.how;
      repair.targetLabel = probe.urlOrFile;
      continue;
    }
    const isFail = probe.status === "fail";
    pushUnique({
      id: `probe-${probe.id}`,
      severity: isFail ? "critical" : "warning",
      baseColumn: isFail ? "critical" : "warning",
      layerTag,
      title: probe.title,
      why:
        probe.evidence ||
        `${probe.layer} 自动化探针未通过（影响等级：${
          probe.impact === "high" ? "高" : probe.impact === "medium" ? "中" : "低"
        }），会直接拉低搜索引擎收录与 AI 搜索引用权重。`,
      how:
        probe.remediation ||
        "进入 SEO/GEO 优化工作台查看具体检查项并生成修复补丁。",
      targetLabel: probe.urlOrFile,
      targetModule: "seo-geo",
      actionLabel: "AI 诊断修复",
      aiPrompt: `请针对 ${probe.layer} 问题「${probe.title}」给出可执行修复方案：${probe.remediation}`,
    });
  }

  const zeroCrawlCount = analytics?.dataSources.telemetry.collected ? analytics.zeroCrawlPageTotal : 0;
  if (zeroCrawlCount > 0 && !exceptions.some(card => card.id === "exc-struct-zero-crawl")) {
    const sampleUrls = (analytics?.zeroCrawlPages ?? []).slice(0, 3).join("、");
    const isCritical = zeroCrawlCount >= 3;
    pushUnique({
      id: "struct-zero-crawl",
      severity: isCritical ? "critical" : "warning",
      baseColumn: isCritical ? "critical" : "warning",
      layerTag: "网站结构",
      title: `${zeroCrawlCount} 个页面尚无访问记录`,
      why: sampleUrls
        ? `未触达路径包括 ${sampleUrls}${zeroCrawlCount > 3 ? " 等" : ""}，可检查入站内链和点击深度。`
        : "已采集的访问记录中尚未出现这些页面。",
      how: "进入「网站结构优化」核对孤岛页与 3 跳以上页面，在核心分类页与高流量文章内补充锚文本内链，再重新提交巡检。",
      targetLabel: `${zeroCrawlCount} 个页面`,
      targetModule: "structure",
      actionLabel: "去补内链",
      aiPrompt: `帮我排查这 ${zeroCrawlCount} 个 未触达页面，并给出分类页与正文内链补齐方案`,
    });
  }

  for (const rec of (analytics?.structure.recommendations ?? []).slice(0, 3)) {
    const isBlocker = rec.severity === "blocker";
    pushUnique({
      id: `struct-rec-${rec.id}`,
      severity: isBlocker
        ? "critical"
        : rec.severity === "warning"
          ? "warning"
          : "todo",
      baseColumn: isBlocker ? "critical" : "warning",
      layerTag: "站内拓扑",
      title: rec.title,
      why: rec.detail || "站内拓扑巡检发现页面层级或互链规范待优化。",
      how: "进入「网站结构优化」查看具体受影响节点清单，按建议调整导航入口或 Hreflang 互链。",
      targetModule: "structure",
      actionLabel: "查看结构",
      aiPrompt: `请结合站内结构建议「${rec.title}」输出具体修改步骤`,
    });
  }

  const followups = site?.new_inquiries_count ?? 0;
  if (followups > 0) {
    pushUnique({
      id: "todo-followups", severity: "todo", baseColumn: "approval", layerTag: "询盘跟进",
      title: followups + " 条新询盘待跟进",
      why: "这些询盘还没有跟进记录，优先核对等待时间最长的买家。",
      how: "联系买家后登记已联系或已报价。更新记录不会自动发送消息。",
      targetModule: "analytics", actionLabel: "登记跟进",
    });
  }

  if (site?.candidate_id || site?.forge_candidate) {
    pushUnique({
      id: "todo-studio-draft",
      severity: "todo",
      baseColumn: "approval",
      layerTag: "选区改版",
      title: "存在待审页面改版候选草稿，等待确认上线",
      why: "当前草稿尚未推送到正式线上环境，新视觉或转化区块暂未对访客与爬虫生效。",
      how: "进入「长期对话与选区改版」对比线上版与候选版桌面/移动预览效果，确认无误后一键发布。",
      targetModule: "studio",
      actionLabel: "去对比发布",
    });
  }

  const pendingFaqs = site?.pending_faq_drafts_count ?? 0;
  if (pendingFaqs > 0) {
    pushUnique({
      id: "todo-faq-drafts",
      severity: "todo",
      baseColumn: "approval",
      layerTag: "FAQ 飞轮",
      title: `${pendingFaqs} 条买家高频 FAQ 草案等待审核发布`,
      why: "这些问答沉淀自真实买家关注点，发布后会自动写入多语种页面与 FAQPage 结构化数据，提升 AI 搜索引用率。",
      how: "进入「巡检与 FAQ 飞轮」核对规格与交期等事实溯源依据，批量批准上线。",
      targetLabel: `${pendingFaqs} 条待审`,
      targetModule: "flywheel",
      actionLabel: "去审批 FAQ",
    });
  }

  if (isAdmin && pendingOpsCount > 0) {
    pushUnique({
      id: "todo-ops-proposals",
      severity: "todo",
      baseColumn: "approval",
      layerTag: "运营提案",
      title: `${pendingOpsCount} 条站点自运营提案待人工确认`,
      why: "AI 巡检已起草结构或内容改进提案，处于人工把关队列中等待审批。",
      how: "打开「运营提案」核查改动前后对比摘要，决定批量批准或驳回。",
      targetLabel: `${pendingOpsCount} 条待审`,
      targetModule: "self-operate",
      actionLabel: "审核提案",
    });
  }

  const pendingFactsCount = site?.pending_facts?.length ?? 0;
  if (pendingFactsCount > 0) {
    pushUnique({
      id: "todo-pending-facts",
      severity: "todo",
      baseColumn: "warning",
      layerTag: "企业资料",
      title: `仍有 ${pendingFactsCount} 项企业事实资料待补充`,
      why: `缺失资料（如 ${site?.pending_facts?.slice(0, 2).join("、") ?? "资质或规格信息"}）会在页面显示待补充，影响海外 B2B 买家信任度与 GEO 引用完整度。`,
      how: "补全企业档案中的真实认证、交期或工厂数据后刷新站点，即可消除占位项。",
      targetLabel: `${pendingFactsCount} 项待补`,
      targetModule: "studio",
      actionLabel: "补充资料",
    });
  }

  const drafts = site?.draft_articles_count ?? 0;
  if (drafts > 0) {
    pushUnique({
      id: "todo-article-drafts", severity: "todo", baseColumn: "approval", layerTag: "文章发布",
      title: drafts + " 篇文章草稿待审",
      why: "草稿尚未发布，买家还看不到这些内容。",
      how: "逐篇核对各语言的产品规格、正文和来源，再由管理员确认发布。",
      targetModule: "articles", actionLabel: "核对文章",
    });
  } else if ((site?.published_articles_count ?? 0) === 0) {
    pushUnique({
      id: "todo-first-article",
      severity: "todo",
      baseColumn: "warning",
      layerTag: "文章发布",
      title: "尚未发布首篇 B2B 行业选型指南文章",
      why: "缺少深度技术指南与型号对比内容，难以承接长尾搜索词与 Perplexity / ChatGPT 的行业选型提问。",
      how: "进入「文章发布」围绕在册核心产品生成首篇多语种选型指南，并挂载对应产品内链。",
      targetModule: "articles",
      actionLabel: "规划首篇文章",
      aiPrompt:
        "结合当前站点在册产品规格，帮我规划首篇高转化英文 B2B 选型指南文章大纲",
    });
  }

  // 将今日已落盘的真实历史事件同步到「今日已完成」泳道，增强运营闭环反馈
  const completedTodayEvents = (analytics?.history.events ?? [])
    .filter(
      (ev) =>
        ev.date === todayKey &&
        (ev.source === "deployment" ||
          ev.source === "seo" ||
          ev.source === "article" ||
          ev.source === "faq" ||
          ev.source === "policy" ||
          ev.source === "maintenance")
    )
    .slice(0, 4);

  for (const ev of completedTodayEvents) {
    pushUnique({
      id: `done-ev-${ev.id}`,
      severity: "todo",
      baseColumn: "approval",
      layerTag: ev.version ? `已落盘 ${ev.version}` : "今日已落盘",
      title: ev.title,
      why: ev.summary || "该项站点优化与运维动作已在今天完成并写入站点记录。",
      how: ev.evidence || "可切入对应板块复核上线效果或继续推进下一项待办。",
      targetLabel: ev.routes?.[0] ?? ev.actor,
      targetModule: mapHistorySourceToModule(ev.source),
      actionLabel: "查看板块",
      isAutoCompleted: true,
      completedAt: ev.at,
    });
  }

  const order: Record<TodayPrioritySeverity, number> = {
    critical: 0,
    warning: 1,
    todo: 2,
  };
  return items.sort((a, b) => {
    const aDone = a.kanbanColumn === "done" ? 1 : 0;
    const bDone = b.kanbanColumn === "done" ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    return order[a.severity] - order[b.severity];
  });
}

/** 按板块筛选条件将今日运营事项分桶到四列状态泳道中。 */
export function groupIssuesIntoKanbanColumns(
  items: ReadonlyArray<TodayIssueItem>,
  moduleFilter: BoardModuleFilter = "all"
): KanbanColumnBucket[] {
  const filtered =
    moduleFilter === "all"
      ? items
      : items.filter((item) => {
          if (moduleFilter === "flywheel" && item.targetModule === "self-operate") {
            return true;
          }
          return item.targetModule === moduleFilter;
        });

  return KANBAN_COLUMN_META.map((meta) => ({
    meta,
    items: filtered.filter((item) => item.kanbanColumn === meta.key),
  }));
}
