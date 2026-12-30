import { periodResponseTime } from "../analytics/lifecycle";
import type { MaintenanceCopilotStateResponse, OperationsWallSite, SiteAnalyticsDashboardResponse, SiteLifecycleDayPoint } from "@siteforge/contracts";
import type { KanbanColumnKey, TodayIssueItem } from "./MissionControlTypes";

/** 沿用工作台的实际泳道归属，审批与手动完成的事项只计一次。 */
export function groupWallIssues(issues: readonly TodayIssueItem[]) {
  const groups: Record<KanbanColumnKey, TodayIssueItem[]> = {
    critical: [], warning: [], approval: [], done: [],
  };
  for (const item of issues) groups[item.kanbanColumn].push(item);
  const pending = [...groups.critical, ...groups.approval, ...groups.warning];
  return { groups, pending, all: [...pending, ...groups.done] };
}

/** 仅累计已经采集的自然日，区分没有样本和确实发生了零次访问。 */
export function capturedTraffic(days: readonly Pick<SiteLifecycleDayPoint, "trafficCollected" | "botHits" | "humanHits">[]) {
  const rows = days.filter(day => day.trafficCollected);
  if (!rows.length) return null;
  return rows.reduce((totals, day) => ({
    bot: totals.bot + day.botHits,
    human: totals.human + day.humanHits,
  }), { bot: 0, human: 0 });
}

/** 线上巡检与访问记录均无响应样本时，不将服务返回的默认在线率当作实测值。 */
export function hasServiceSample(analytics: SiteAnalyticsDashboardResponse) {
  return analytics.dataSources.liveCheck.windowTotal > 0 ||
    analytics.dailyCrawlers.some(day => day.status2xx + day.status3xx + day.status4xx + day.status5xx > 0);
}

/** 同一批 UTC 自然日计算询盘、AI 归因、访问和抓取，避免混用累计来源占比。 */
function periodFacts(days: readonly SiteLifecycleDayPoint[], hasInquiries: boolean) {
  const traffic = capturedTraffic(days);
  return {
    days: days.length,
    collectedDays: days.filter(day => day.trafficCollected).length,
    visits: traffic?.human ?? null,
    crawls: traffic?.bot ?? null,
    inquiries: hasInquiries && days.length ? days.reduce((n, day) => n + day.inquiriesCount, 0) : null,
    aiInquiries: hasInquiries && days.length ? days.reduce((n, day) => n + day.aiInquiriesCount, 0) : null,
  };
}

/** 时间窗口只作用于获客趋势，日历不足两个周期时不补零作为比较基准。 */
export function wallPeriod(daily: readonly SiteLifecycleDayPoint[], hasInquiries: boolean, span: 7 | 30) {
  const days = daily.slice(-span);
  const before = daily.slice(-span * 2, -span);
  return {
    days,
    latest: periodFacts(days, hasInquiries),
    previous: before.length === span ? periodFacts(before, hasInquiries) : null,
  };
}

const CHANNELS = new Map([
  ["google", ["搜索引擎", "Google"]], ["bing", ["搜索引擎", "Bing / Copilot"]], ["yandex", ["搜索引擎", "Yandex"]],
  ["chatgpt", ["AI 来源", "ChatGPT"]], ["perplexity", ["AI 来源", "Perplexity"]], ["claude", ["AI 来源", "Claude"]],
  ["direct", ["直接访问", "直接访问"]], ["referral", ["其他来源", "外部引荐"]],
]);

/** 只使用和趋势同一组 UTC 日期的渠道数。未知标签合并，避免把外部输入带入对话。 */
export function wallSources(sources: SiteAnalyticsDashboardResponse["inquiryAttribution"]["bySource"], total: number | null) {
  const counts = new Map<string, { group: string; label: string; count: number }>();
  for (const { source, count30d } of sources) {
    if (!count30d) continue;
    const [group, label] = CHANNELS.get(source) ?? ["其他来源", "其他"];
    counts.set(label, { group, label, count: (counts.get(label)?.count ?? 0) + count30d });
  }
  const rows = Array.from(counts.values()).sort((a, b) => b.count - a.count);
  return rows.reduce((n, s) => n + s.count, 0) === total ? rows : [];
}

/** 在大屏和问答中共享同一口径。历史时间轴可能始于建站日，不能据此推断已发布。 */
export function wallFacts(
  data: Pick<MaintenanceCopilotStateResponse, "analytics" | "totalPages" | "overallScore" | "activeAgentsCount">,
  site: OperationsWallSite | undefined,
) {
  const { dataSources: sources, lifecycleTimeline, inquiryAttribution, eightLayer } = data.analytics;
  const hasInquiries = sources.inquiries.storeExists || inquiryAttribution.total > 0;
  const { days: recent, latest, previous } = wallPeriod(lifecycleTimeline.daily, hasInquiries, 30);
  const live = sources.liveCheck;
  const weakest = [...eightLayer.layers].sort((a, b) => a.score - b.score)[0];
  const current = !site?.degraded ? site : undefined;
  const online = current?.published ?? current?.status === "online";
  return {
    online,
    draft: !!(current?.candidate_id || current?.forge_candidate),
    pages: data.totalPages,
    products: current?.products_count,
    operations: current?.wall_metrics,
    inquiryProducts: current?.inquiry_products_30d ?? [],
    inquirySources: wallSources(inquiryAttribution.bySource, latest.inquiries),
    languages: current?.locales ?? [],
    articles: current?.published_articles_count,
    articleDrafts: current?.draft_articles_count,
    pendingFacts: current?.pending_facts?.length ?? 0,
    pendingFaqs: current?.pending_faq_drafts_count,
    releases: data.analytics.history.releasesCount,
    releaseLabel: data.analytics.history.currentVersionLabel,
    depth: data.analytics.structure.maxDepth,
    orphanPages: data.analytics.structure.orphanPages.length,
    noTrafficPages: sources.telemetry.collected ? data.analytics.zeroCrawlPageTotal : null,
    score: data.overallScore,
    weakest: weakest && { layer: weakest.id, score: weakest.score, name: weakest.name },
    blockers: eightLayer.layers.reduce((sum, layer) => sum + layer.blockerCount, 0),
    warnings: eightLayer.layers.reduce((sum, layer) => sum + layer.warningCount, 0),
    layers: eightLayer.layers.length,
    passed: eightLayer.layers.filter(layer => layer.gatePassed).length,
    activeAgents: data.activeAgentsCount,
    latest,
    previous,
    totalInquiries: hasInquiries ? inquiryAttribution.total : null,
    newInquiries: hasInquiries ? current?.new_inquiries_count : undefined,
    check: live.last ? (live.last.ok ? "通过" : "异常") : live.configured ? "待巡检" : "未配置",
    lastCheck: live.last?.checkedAt,
    responseMs: periodResponseTime(recent.filter(day => day.trafficCollected)),
    searchConnected: sources.searchConsole.connected,
  };
}

export type WallFacts = ReturnType<typeof wallFacts>;
export type WallIndicator = "inquiries" | "aiInquiries" | "visits" | "crawls" | "score";

/** 只比较两个完整的等长窗口。零基数显示新增量，不把断采日算成零。 */
export function wallComparison({ latest, previous }: Pick<WallFacts, "latest" | "previous">, key: Exclude<WallIndicator, "score">) {
  if (latest[key] === null || !previous || previous[key] === null) return null;
  const count = key === "inquiries" || key === "aiInquiries";
  if (!count && (latest.collectedDays !== latest.days || previous.collectedDays !== latest.days)) return null;
  const delta = latest[key] - previous[key];
  const change = count || !previous[key]
    ? Math.abs(delta) + (count ? " 条" : " 次")
    : (Math.abs(delta) * 100 / previous[key]).toLocaleString("zh-CN", { maximumFractionDigits: 1 }) + "%";
  return {
    delta,
    label: delta === 0 ? "持平" : (delta > 0 ? "+" : "−") + change,
    before: previous[key],
  };
}

const HEADLINES: Record<string, string> = {
  "sample-0": "球阀规格书无法下载",
  "sample-1": "核对低温阀门选型指南",
  "sample-2": "复核蝶阀剖面图",
  "sample-3": "检查 4 个页面的入口",
  "sample-4": "核对目录访问策略",
  "probe-L1_title": "核对页面标题",
  "probe-L1_meta_description": "检查搜索摘要",
  "probe-L4_net_body_depth": "复核页面正文",
  "probe-L4_h2_direct_answer": "核对正文分节",
  "probe-L4_numeric_data": "补充可核验的技术参数",
  "probe-L6_ssot_numeric_consistency": "核对产品参数与原件",
  "todo-first-article": "规划首篇行业指南",
};

/** 将常见检查项压缩为远距离可读的标题，完整证据与建议保留在详情中。 */
export function wallIssueText(issue: TodayIssueItem, facts: WallFacts) {
  if (issue.id === "todo-studio-draft") {
    const missing = facts.latest.visits === null;
    return {
      label: "改版候选稿", area: "发布准备",
      headline: facts.online ? "改版候选稿等待审核" : "站点尚未正式上线",
      why: facts.online ? "候选稿尚未发布，访客仍看到当前线上版本。"
        : "候选稿等待审核。" + (missing ? "访问数据尚未采集，暂时无法判断获客表现。" : ""),
      how: "复核页面，验证询盘能否成功入库。",
    };
  }
  if (issue.id === "todo-pending-facts") {
    return {
      label: "补齐 " + facts.pendingFacts + " 项企业资料", area: "企业资料",
      headline: "企业资料待补充", why: "有 " + facts.pendingFacts + " 项资料缺失，买家无法核对相关信息。",
      how: "按原件补齐企业档案并复核页面。",
    };
  }
  const probeId = issue.exceptionCard?.relatedProbeId;
  const key = probeId ? "probe-" + probeId : issue.id;
  const headline = HEADLINES[key] ?? issue.title;
  if (key === "probe-L6_ssot_numeric_consistency") {
    return {
      label: headline, area: "L6 · 参数核验", headline,
      why: issue.why.replace("参数原件锚点覆盖率", "原件覆盖").replace("未核验声明", "未核验"),
      how: "逐项对照企业档案，补齐参数来源。",
    };
  }
  if (issue.exceptionCard?.id === "exc-seo-blockers" && !probeId && facts.blockers > 1) {
    const label = facts.blockers + " 项技术问题待修复";
    return { label, area: "SEO/GEO 优化", headline: label, why: issue.why, how: "先核对必改项，再复查修复结果。" };
  }
  return {
    label: key.startsWith("sample-") ? issue.title : headline,
    area: issue.layerTag, headline, why: issue.why, how: issue.how,
  };
}
