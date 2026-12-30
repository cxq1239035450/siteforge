"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Skeleton,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  Activity,
  ArrowDownWideNarrow,
  ArrowRight,
  ArrowUpNarrowWide,
  Bot,
  ChartNoAxesCombined,
  SlidersHorizontal,
  CalendarRange,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  History,
  Info,
  Layers,
  ListChecks,
  Lock,
  MessageSquareQuote,
  Network,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Table as TableIcon,
  Terminal,
  TrendingUp,
} from "lucide-react";
import type {
  CrawlerEventRecord,
  SeoLayerId,
  SeoLayerSummary,
  SessionProfile,
  SiteAnalyticsDashboardResponse,
  SiteHistoryCategory,
  SiteHistoryEvent,
  SiteLifecycleDayPoint,
  TenantSiteItem,
  UpdateBotPolicyRequest,
} from "@siteforge/contracts";
import type { AdminNavigateOptions } from "../SiteForgeAdminApp";
import {
  rollbackSiteRobotsPolicy,
  runSiteAnalyticsProbe,
  updateSiteBotPolicy,
} from "../api";
import {
  EChartPanel,
  type DashboardChartOption,
  type EChartClickPayload,
} from "../components/EChartPanel";
import { buildSiteAnalyticsDemoData } from "./site-analytics-demo";
import { AnalyticsOverview, type OverviewMetric } from "./analytics/AnalyticsOverview";
import {
  aggregateLifecycleBuckets, defaultServiceMetric, formatMonthHeading, PERIOD_DAYS, periodLength, periodResponseTime, shortDateLabel, summarizeEvents,
  type HistoryCategoryFilter, type LifecycleChartBucket, type LifecycleGranularityMode,
  type LifecycleRangePreset, type ServiceMetricMode,
} from "./analytics/lifecycle";
import {
  buildLifecycleChart, formatCount, HISTORY_CATEGORY_HEX, HISTORY_CATEGORY_META, TIER_META,
} from "./analytics/lifecycle-chart";
import "./maintenance-hub.css";
import "./analytics/analytics-dashboard.css";

export type MaintenanceSubTab =
  | "analytics"
  | "studio"
  | "seo-geo"
  | "structure"
  | "articles"
  | "flywheel"
  | "self-operate";

export interface SiteAnalyticsDashboardViewProps {
  demoMode: boolean;
  onDemoChange: (demo: boolean) => void;
  initialRange: LifecycleRangePreset;
  selectedSiteSlug: string;
  site?: TenantSiteItem;
  session: SessionProfile;
  days: number;
  onDaysChange: (nextDays: number) => void;
  data: SiteAnalyticsDashboardResponse | null;
  loading: boolean;
  error: string;
  onReload: () => Promise<void>;
  onDataUpdated: (next: SiteAnalyticsDashboardResponse) => void;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSwitchMaintenanceTab?: (subTab: MaintenanceSubTab) => void;
}

interface PendingItem {
  key: string;
  priority: "P0" | "P1" | "P2";
  title: string;
  detail: string;
  source: string;
  ctaLabel?: string;
  targetTab?: MaintenanceSubTab;
}

interface DataLedgerRow {
  key: string;
  dimension: string;
  metric: string;
  value: string;
  statusTone: "ok" | "warn" | "danger" | "muted";
  scopeAndSource: string;
  explanation: string;
}

type SourceChipStatus = "ok" | "warn" | "off";
type RecordFilterMode = "all" | "bot" | "human";
type HistoryViewMode = "timeline" | "table";
type HistorySortOrder = "desc" | "asc";

const ATTRIBUTION_COLORS: Record<string, string> = {
  chatgpt: "#10b981",
  perplexity: "#0ea5e9",
  claude: "#8b5cf6",
  google: "#4f46e5",
  bing: "#0284c7",
  yandex: "#f59e0b",
  referral: "#64748b",
  direct: "#94a3b8",
};

const LAYER_PLAIN_META: Record<
  SeoLayerId,
  { shortName: string; plainName: string; hint: string }
> = {
  L1: { shortName: "基础速度", plainName: "网站基础速度与结构", hint: "打开是否流畅、有没有打不开的页面" },
  L2: { shortName: "允许抓取", plainName: "谷歌和 AI 能否顺利抓取", hint: "有没有误封搜索引擎或 ChatGPT 抓取" },
  L3: { shortName: "多语言", plainName: "多语言版本完整度", hint: "不同语言版本是否完整对应、不串台" },
  L4: { shortName: "内容易引用", plainName: "内容能不能被 AI 直接引用", hint: "产品规格表、问答与核心卖点是否清晰" },
  L5: { shortName: "品牌身份", plainName: "公司与产品身份清晰度", hint: "搜索引擎能否看懂你是谁、卖什么产品" },
  L6: { shortName: "真实溯源", plainName: "参数真实有出处（防编造）", hint: "认证与参数均有据可查，防止 AI 介绍出错" },
  L7: { shortName: "主动推送", plainName: "主动通知搜索引擎抓取", hint: "上新页面能否及时通知谷歌和必应来抓取" },
  L8: { shortName: "询盘转化", plainName: "页面能否促成客户发询盘", hint: "询盘入口是否清晰、表单能不能顺利提交" },
};

const PRIORITY_ORDER: Record<PendingItem["priority"], number> = { P0: 0, P1: 1, P2: 2 };
const IMPACT_ORDER: Record<"high" | "medium" | "low", number> = { high: 0, medium: 1, low: 2 };

/** 把 ISO 时间格式化为本地「MM-DD HH:mm」，用于标注数据新鲜度与历史节点。 */
function formatShortTime(iso: string | undefined | null): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** 把 ISO 时间格式化为本地日期「YYYY-MM-DD」。 */
function formatDateOnly(iso: string | undefined | null): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso.slice(0, 10);
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** 格式化 48 小时事件日志的精确到秒本地时间。 */
function formatEventTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/** 按得分返回三档视觉颜色类与主色。 */
function resolveScoreStyle(score: number): {
  tierClass: "is-ok" | "is-warn" | "is-danger";
  strokeColor: string;
} {
  if (score >= 85) return { tierClass: "is-ok", strokeColor: "#10b981" };
  if (score >= 65) return { tierClass: "is-warn", strokeColor: "#f59e0b" };
  return { tierClass: "is-danger", strokeColor: "#ef4444" };
}

/** 将体检等级翻译为中文评价与标签颜色。 */
function resolvePlainGrade(grade: "S" | "A" | "B" | "C" | "D"): {
  color: string;
  label: string;
  short: string;
} {
  if (grade === "S") return { color: "success", label: "S 级 · 表现优秀", short: "S 级" };
  if (grade === "A") return { color: "success", label: "A 级 · 整体健康", short: "A 级" };
  if (grade === "B") return { color: "processing", label: "B 级 · 基本达标", short: "B 级" };
  if (grade === "C") return { color: "warning", label: "C 级 · 存在短板", short: "C 级" };
  return { color: "error", label: "D 级 · 急需整改", short: "D 级" };
}

/** 把内部合规规则编号翻译为通俗中文标签。 */
function plainRuleName(ruleId: string): string {
  if (ruleId === "RULE-2026-001") return "谷歌搜索抓取通道";
  if (ruleId === "RULE-2026-007") return "ChatGPT 搜索抓取通道";
  return ruleId;
}

/** 计算站点整站顶部运行状态徽章，统一反映异常、未发布、待发布草稿与正常上线状态。 */
function resolveSiteLiveBadge(
  site: TenantSiteItem | undefined,
  runningDays: number,
  blockerTotal: number,
  liveCheckFailed: boolean
): { tone: "online" | "warning" | "danger" | "draft"; text: string } {
  if (site?.degraded || liveCheckFailed) {
    return {
      tone: "danger",
      text: site?.degraded
        ? "站点数据异常 · 请排查"
        : `线上巡检未通过 · 已运行 ${runningDays} 天`,
    };
  }
  if (site?.published === false || site?.status === "draft") {
    return { tone: "draft", text: "尚未正式发布上线" };
  }
  if (blockerTotal > 0 || site?.candidate_id) {
    const note =
      blockerTotal > 0
        ? `含 ${blockerTotal} 项必改`
        : "有待发布改版草稿";
    return { tone: "warning", text: `需关注 · 已运行 ${runningDays} 天（${note}）` };
  }
  return { tone: "online", text: `运行正常 · 已上线 ${runningDays} 天` };
}

/** 根据爬虫名称推导当前 robots.txt 分流策略展示标签。 */
function resolveBotPolicyBadge(
  botName: string,
  botPolicy: SiteAnalyticsDashboardResponse["botPolicy"]
): { label: string; color: string } {
  const lower = botName.toLowerCase();
  if (
    lower.includes("googlebot") ||
    lower.includes("oai-searchbot") ||
    lower.includes("perplexity") ||
    lower.includes("bingbot") ||
    lower.includes("claude-searchbot") ||
    lower.includes("duckduckbot") ||
    lower.includes("applebot")
  ) {
    return { label: "搜索/AI 放行", color: "success" };
  }
  if (lower.includes("chatgpt-user") || lower.includes("oai-adsbot")) {
    return { label: "实时浏览放行", color: "cyan" };
  }
  if (lower.includes("gptbot")) {
    return botPolicy.allowGptBot
      ? { label: "允许训练", color: "warning" }
      : { label: "已拦截", color: "default" };
  }
  if (lower.includes("google-extended")) {
    return botPolicy.allowGoogleExtended
      ? { label: "允许训练", color: "warning" }
      : { label: "已拦截", color: "default" };
  }
  if (lower.includes("claudebot")) {
    return botPolicy.allowClaudeBot
      ? { label: "允许训练", color: "warning" }
      : { label: "已拦截", color: "default" };
  }
  if (lower.includes("ccbot")) {
    return botPolicy.allowCcBot
      ? { label: "允许采集", color: "warning" }
      : { label: "已拦截", color: "default" };
  }
  if (lower.includes("bytespider")) {
    return botPolicy.allowBytespider
      ? { label: "允许采集", color: "warning" }
      : { label: "已拦截", color: "default" };
  }
  return { label: "已识别", color: "default" };
}

/** 计算某个历史事件发生于站点首次发布/创建后的第几天。 */
function calcDaySinceOrigin(eventAt: string, originAt: string | null): number | null {
  if (!originAt) return null;
  const evMs = Date.parse(eventAt);
  const originMs = Date.parse(originAt);
  if (!Number.isFinite(evMs) || !Number.isFinite(originMs)) return null;
  return Math.max(1, Math.floor((evMs - originMs) / 86_400_000) + 1);
}

/** 渲染数据源接入状态小标签，真实区分「已采集 / 样本不足 / 未接入」。 */
function SourceChip({
  label,
  status,
  detail,
  tip,
}: {
  label: string;
  status: SourceChipStatus;
  detail: string;
  tip?: string;
}) {
  const chip = (
    <span className={`sf-an-source-chip is-${status}`}>
      <span className="sf-an-source-dot" aria-hidden="true" />
      <span className="sf-an-source-label">{label}</span>
      <span className="sf-an-source-detail">{detail}</span>
    </span>
  );
  return tip ? <Tooltip title={tip}>{chip}</Tooltip> : chip;
}

/** 以站点全生命周期综合折线图为核心，按需展开访问、进程、健康与治理明细。 */
export function SiteAnalyticsDashboardView({
  demoMode,
  onDemoChange,
  initialRange,
  selectedSiteSlug,
  site,
  session,
  days,
  onDaysChange,
  data: rawData,
  loading,
  error,
  onReload,
  onDataUpdated,
  onSwitchMaintenanceTab,
}: SiteAnalyticsDashboardViewProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const reportRef = useRef<HTMLElement | null>(null);
  const [report, setReport] = useState("visits");
  const [layersOpen, setLayersOpen] = useState(false);
  const [focus, setFocus] = useState<OverviewMetric | null>(null);
  const [probing, setProbing] = useState(false);
  const [updatingPolicyKey, setUpdatingPolicyKey] = useState<string | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const [rangePreset, setRangePreset] = useState<LifecycleRangePreset>(initialRange);
  const [granularityMode, setGranularityMode] = useState<LifecycleGranularityMode>("auto");
  const [showServiceAxis, setShowServiceAxis] = useState<boolean>(true);
  const [serviceOverride, setServiceMetricMode] = useState<ServiceMetricMode | null>(null);
  const [showBotLine, setShowBotLine] = useState(true);
  const [showHumanLine, setShowHumanLine] = useState(true);
  const [splitBots, setSplitBots] = useState(false);
  const [eventTrackFilter, setEventTrackFilter] = useState<HistoryCategoryFilter>("all");
  const [showChartTable, setShowChartTable] = useState(false);
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);
  const [recordFilter, setRecordFilter] = useState<RecordFilterMode>("all");

  const [historyCategory, setHistoryCategory] = useState<HistoryCategoryFilter>("all");
  const [historyMonthFilter, setHistoryMonthFilter] = useState<string>("");
  const [historyView, setHistoryView] = useState<HistoryViewMode>("timeline");
  const [historyOrder, setHistoryOrder] = useState<HistorySortOrder>("desc");
  const [historySearch, setHistorySearch] = useState("");
  const [highlightedEventId, setHighlightedEventId] = useState<string | null>(null);
  const [selectedHistoryEvent, setSelectedHistoryEvent] = useState<SiteHistoryEvent | null>(null);

  const isAdmin = session.role === "admin";
  const data = useMemo<SiteAnalyticsDashboardResponse | null>(
    () => (rawData && demoMode ? buildSiteAnalyticsDemoData(rawData, site) : rawData),
    [rawData, demoMode, site]
  );

  /** 指标再次选中时恢复综合图，手动图层设置不会残留到其他预设。 */
  const applyFocus = (metric: OverviewMetric | null) => {
    const next = metric === focus ? null : metric;
    setFocus(next);
    setShowBotLine(!next || next === "bots");
    setShowHumanLine(!next || next === "human");
    setShowServiceAxis(next !== "bots" && next !== "human");
    setServiceMetricMode(next === "health" ? "health" : next === "pages" || next === "inquiries" ? "growth" : null);
    setSplitBots(false);
    setShowChartTable(false);
  };

  /** 切换数据源时关闭跨数据集详情，并重置筛选和手动图层。 */
  const handleDemoModeChange = (nextDemo: boolean) => {
    onDemoChange(nextDemo);
    applyFocus(null);
    setSelectedBucketKey(null);
    setSelectedHistoryEvent(null);
    setHistoryCategory("all");
    setHistorySearch("");
    setHistoryMonthFilter("");
    setHighlightedEventId(null);
    setEventTrackFilter("all");
  };

  /** 切换主图日期范围并同步下方滚动统计窗口。 */
  const handleRangePresetChange = (next: LifecycleRangePreset) => {
    setRangePreset(next);
    setSelectedBucketKey(null);
    const period = periodLength(next);
    if (period && days !== period) onDaysChange(period);
  };

  /** 模拟搜索与 AI 爬虫请求本站并重新计算站点体检，结果以「探针」身份写入访问记录。 */
  const handleRunProbe = async () => {
    if (demoMode) {
      void messageApi.info("当前处于模拟演示模式，请先切回「真实数据」再执行线上探针体检");
      return;
    }
    if (probing) return;
    setProbing(true);
    try {
      const next = await runSiteAnalyticsProbe(selectedSiteSlug, days);
      onDataUpdated(next);
      void messageApi.success(
        `探针与体检已完成：最新体检 ${next.eightLayer.weightedScore} 分（${resolvePlainGrade(next.eightLayer.grade).label}）`
      );
    } catch (err) {
      void messageApi.error(err instanceof Error ? err.message : "体检失败，请稍后重试");
    } finally {
      setProbing(false);
    }
  };

  /** 切换 AI 训练类爬虫的抓取开关，并自动备份修改前的规则以便随时撤销。 */
  const handleToggleBotPolicy = async (key: string, payload: UpdateBotPolicyRequest) => {
    if (demoMode) {
      void messageApi.info("当前处于模拟演示模式，切回「真实数据」后可修改爬虫抓取权限");
      return;
    }
    if (!isAdmin || updatingPolicyKey) return;
    setUpdatingPolicyKey(key);
    try {
      const next = await updateSiteBotPolicy(selectedSiteSlug, payload, days);
      onDataUpdated(next);
      void messageApi.success("抓取权限已更新，旧配置已自动备份，可随时撤销");
    } catch (err) {
      void messageApi.error(err instanceof Error ? err.message : "更新抓取权限失败");
    } finally {
      setUpdatingPolicyKey(null);
    }
  };

  /** 撤销到上一次保存的爬虫抓取权限配置。 */
  const handleRollbackRobots = async () => {
    if (demoMode) {
      void messageApi.info("当前处于模拟演示模式，切回「真实数据」后可执行撤销恢复");
      return;
    }
    if (!isAdmin || rollingBack) return;
    setRollingBack(true);
    try {
      const next = await rollbackSiteRobotsPolicy(selectedSiteSlug, days);
      onDataUpdated(next);
      void messageApi.success("已恢复到修改前的抓取权限设置");
    } catch (err) {
      void messageApi.error(err instanceof Error ? err.message : "撤销恢复失败");
    } finally {
      setRollingBack(false);
    }
  };

  /** 激活历史面板后再定位事件，尊重浏览器减少动态效果的偏好。 */
  const jumpToHistoryEvent = (eventId?: string) => {
    setReport("history");
    setHistoryCategory("all");
    setHistoryMonthFilter("");
    setHistorySearch("");
    setHistoryView("timeline");
    setHighlightedEventId(eventId ?? null);
    window.requestAnimationFrame(() => {
      const node = eventId ? document.getElementById(`sf-hist-node-${eventId}`) : null;
      const target = node ?? reportRef.current;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target?.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: node ? "center" : "start" });
    });
  };

  /** 汇总当前时间窗口内的个人访问、分层爬虫流量、排行与平均响应耗时。 */
  const traffic = useMemo(() => {
    const buckets = data?.dailyCrawlers ?? [];
    const telemetry = data?.dataSources.telemetry;
    const firstDate = telemetry?.collected ? telemetry.firstDate : undefined;
    const isCollected = (date: string) => Boolean(firstDate && date >= firstDate);

    const totals = { human: 0, search: 0, live: 0, training: 0, bot: 0, all: 0 };
    const byBot: Record<string, number> = {};
    let ttfbWeightedSum = 0;
    let ttfbWeight = 0;

    for (const bucket of buckets) {
      if (!isCollected(bucket.date)) continue;
      totals.human += bucket.humanHits;
      totals.search += bucket.searchCitationHits;
      totals.live += bucket.openaiLiveAdsHits;
      totals.training += bucket.aiTrainingHits;
      totals.bot += bucket.botHits;
      totals.all += bucket.totalHits;
      if (bucket.totalHits > 0 && bucket.avgTtfbMs > 0) {
        ttfbWeightedSum += bucket.avgTtfbMs * bucket.totalHits;
        ttfbWeight += bucket.totalHits;
      }
      for (const [bot, count] of Object.entries(bucket.byBot ?? {})) {
        byBot[bot] = (byBot[bot] ?? 0) + count;
      }
    }

    const botRows = Object.entries(byBot)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
    const windowStart = buckets[0]?.date;
    const partialSince =
      firstDate && windowStart && firstDate > windowStart ? firstDate : undefined;
    const avgTtfbMs = ttfbWeight > 0 ? Math.round(ttfbWeightedSum / ttfbWeight) : 0;

    return {
      buckets,
      isCollected,
      totals,
      botRows,
      collected: Boolean(firstDate),
      partialSince,
      avgTtfbMs,
    };
  }, [data?.dailyCrawlers, data?.dataSources.telemetry]);

  /** 建立历史事件 ID 索引并按当前视野与粒度生成全生命周期综合折线图数据桶。 */
  const lifecycleView = useMemo(() => {
    const historyEvents = data?.history.events ?? [];
    const eventById = new Map<string, SiteHistoryEvent>();
    for (const ev of historyEvents) {
      eventById.set(ev.id, ev);
    }
    const daily = data?.lifecycleTimeline.daily ?? [];
    const { buckets, effectiveGranularity } = aggregateLifecycleBuckets({
      daily,
      eventById,
      rangePreset,
      granularityMode: granularityMode === "auto" && rangePreset === "all"
        ? data?.lifecycleTimeline.defaultGranularity ?? "auto" : granularityMode,
      eventCategoryFilter: eventTrackFilter,
    });
    const bucketByKey = new Map<string, LifecycleChartBucket>();
    for (const b of buckets) {
      bucketByKey.set(b.key, b);
    }
    return { buckets, bucketByKey, effectiveGranularity };
  }, [
    data?.history.events,
    data?.lifecycleTimeline.daily,
    data?.lifecycleTimeline.defaultGranularity,
    eventTrackFilter,
    granularityMode,
    rangePreset,
  ]);

  const lifecycleBuckets = lifecycleView.buckets;
  const selectedLifecycleBucket = selectedBucketKey
    ? lifecycleView.bucketByKey.get(selectedBucketKey) ?? null
    : null;

  const serviceMetricMode = serviceOverride ?? defaultServiceMetric(lifecycleBuckets);
  const hasInquiryStore = Boolean(data?.dataSources.inquiries.storeExists);
  const lifecycleChartOption = useMemo<DashboardChartOption>(() =>
    buildLifecycleChart({
      lifecycleBuckets, showBotLine, showHumanLine, showServiceAxis, serviceMetricMode, splitBots, focus, hasInquiryStore,
    }), [lifecycleBuckets, showBotLine, showHumanLine, showServiceAxis, serviceMetricMode, splitBots, focus, hasInquiryStore]);

  /** 点击折线图内顶部事件挂标或任意折线节点时，弹出该日期/周期的完整信息弹窗。 */
  const handleLifecycleChartClick = (params: EChartClickPayload) => {
    if (params.name && lifecycleView.bucketByKey.has(params.name)) {
      setSelectedBucketKey(params.name);
      return;
    }
    if (typeof params.dataIndex === "number" && lifecycleBuckets[params.dataIndex]) {
      setSelectedBucketKey(lifecycleBuckets[params.dataIndex].key);
    }
  };

  /** 生成 8 项体检均衡度雷达图（ECharts）。 */
  const radarOption = useMemo<DashboardChartOption>(() => {
    const layers = data?.eightLayer.layers ?? [];
    return {
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(15, 23, 42, 0.94)",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
      },
      radar: {
        radius: "66%",
        center: ["50%", "52%"],
        splitNumber: 4,
        axisName: { color: "#334155", fontSize: 11.5, fontWeight: 600 },
        splitLine: { lineStyle: { color: "#e2e8f0" } },
        splitArea: { areaStyle: { color: ["#ffffff", "#f8fafc"] } },
        axisLine: { lineStyle: { color: "#e2e8f0" } },
        indicator: layers.map((l) => ({
          name: LAYER_PLAIN_META[l.id]?.shortName ?? l.name,
          max: 100,
        })),
      },
      series: [
        {
          name: "8 项体检得分",
          type: "radar",
          symbol: "circle",
          symbolSize: 5,
          lineStyle: { color: "#4f46e5", width: 2.2 },
          itemStyle: { color: "#4f46e5" },
          areaStyle: { color: "rgba(79, 70, 229, 0.14)" },
          data: [{ name: "当前得分", value: layers.map((l) => l.score) }],
        },
      ],
    };
  }, [data?.eightLayer.layers]);

  /** 生成每日八层体检总分走势图（ECharts）。 */
  const scoreTrendOption = useMemo<DashboardChartOption>(() => {
    const snaps = data?.dailySeo ?? [];
    return {
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(15, 23, 42, 0.94)",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
      },
      grid: { top: 24, left: 38, right: 20, bottom: 28 },
      xAxis: {
        type: "category",
        boundaryGap: snaps.length <= 1,
        data: snaps.map((s) => shortDateLabel(s.date)),
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisLabel: { color: "#64748b", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        interval: 25,
        splitLine: { lineStyle: { color: "#f1f5f9", type: "dashed" } },
        axisLabel: { color: "#64748b", fontSize: 11 },
      },
      series: [
        {
          name: "体检总分",
          type: "line",
          smooth: true,
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { color: "#4f46e5", width: 2.4 },
          areaStyle: {
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: "rgba(79, 70, 229, 0.2)" },
                { offset: 1, color: "rgba(79, 70, 229, 0.01)" },
              ],
            },
          },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: "#10b981", type: "dashed", width: 1.5 },
            label: {
              formatter: "80分健康线",
              color: "#059669",
              fontSize: 10.5,
              position: "insideEndTop",
            },
            data: [{ yAxis: 80 }],
          },
          data: snaps.map((s) => ({
            value: s.overallScore,
            itemStyle: {
              color: s.blockerCount > 0 ? "#dc2626" : "#4f46e5",
              borderColor: "#ffffff",
              borderWidth: 2,
            },
          })),
        },
      ],
    };
  }, [data?.dailySeo]);

  /** 生成询盘来源分布水平柱状图（ECharts）。 */
  const attributionOption = useMemo<DashboardChartOption>(() => {
    const sources = data?.inquiryAttribution.bySource ?? [];
    return {
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "rgba(15, 23, 42, 0.94)",
        borderWidth: 0,
        textStyle: { color: "#f8fafc", fontSize: 12 },
      },
      grid: { top: 8, left: 108, right: 48, bottom: 16 },
      xAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: "#f1f5f9", type: "dashed" } },
        axisLabel: { color: "#64748b", fontSize: 11 },
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: sources.map((s) => s.label),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#334155", fontSize: 12 },
      },
      series: [
        {
          name: "询盘条数",
          type: "bar",
          barMaxWidth: 16,
          label: { show: true, position: "right", color: "#334155", fontSize: 11.5, formatter: "{c} 条" },
          data: sources.map((s) => ({
            value: s.count,
            itemStyle: {
              color: ATTRIBUTION_COLORS[s.source.toLowerCase()] ?? "#64748b",
              borderRadius: [0, 6, 6, 0],
            },
          })),
        },
      ],
    };
  }, [data?.inquiryAttribution.bySource]);

  /** 只根据真实信号生成待处理事项，按严重程度排序且最多展示 5 条。 */
  const pendingItems = useMemo<PendingItem[]>(() => {
    if (!data) return [];
    const items: PendingItem[] = [];
    const { liveCheck, telemetry, fieldVitals } = data.dataSources;

    if (liveCheck.last && !liveCheck.last.ok) {
      items.push({
        key: "live-failed",
        priority: "P0",
        title: `最近一次线上巡检未通过（${formatShortTime(liveCheck.last.checkedAt)}）`,
        detail:
          liveCheck.last.failures.length > 0
            ? liveCheck.last.failures.join("；")
            : isAdmin
              ? "巡检报告未返回明细，请进入巡检记录排查。"
              : "详细错误仅管理员可见，请联系管理员处理。",
        source: "线上巡检",
        ...(isAdmin ? { ctaLabel: "去运维巡检", targetTab: "flywheel" as const } : {}),
      });
    }

    const blockerTotal = data.eightLayer.layers.reduce((sum, l) => sum + l.blockerCount, 0);
    if (blockerTotal > 0) {
      const topFails = data.eightLayer.probes
        .filter((p) => p.status === "fail")
        .sort((a, b) => IMPACT_ORDER[a.impact] - IMPACT_ORDER[b.impact])
        .slice(0, 2)
        .map((p) => p.title);
      items.push({
        key: "seo-blockers",
        priority: "P0",
        title: `站点体检发现 ${blockerTotal} 个必改项`,
        detail:
          topFails.length > 0
            ? `优先处理：${topFails.join("；")}`
            : "前往 SEO/GEO 页面逐条排查并修复。",
        source: "站点静态体检",
        ctaLabel: "去 SEO/GEO 修复",
        targetTab: "seo-geo",
      });
    }

    if (fieldVitals.state === "ok" && fieldVitals.overBudget.length > 0) {
      items.push({
        key: "vitals-over",
        priority: "P1",
        title: `访客实测性能超预算：${fieldVitals.overBudget.join("、")}`,
        detail: "近 28 天访客浏览器上报 p75 超过站点性能预算。",
        source: "现场性能上报",
        ...(isAdmin ? { ctaLabel: "去运维巡检", targetTab: "flywheel" as const } : {}),
      });
    }

    if (telemetry.collected && data.zeroCrawlPageTotal > 0) {
      items.push({
        key: "never-requested",
        priority: "P1",
        title: `${data.zeroCrawlPageTotal} 个页面从未出现在访问记录中`,
        detail: "真人、爬虫和探针均未请求过这些页面，建议检查首页/栏目内链入口与 sitemap。",
        source: "站点访问记录（累计）",
        ctaLabel: "去结构优化",
        targetTab: "structure",
      });
    }

    if (data.structure.orphanPages.length > 0) {
      items.push({
        key: "orphan-pages",
        priority: "P1",
        title: `${data.structure.orphanPages.length} 个页面缺少站内入口（孤岛页）`,
        detail: "没有任何站内链接指向这些页面，访客和爬虫都难以到达。",
        source: "站点结构分析",
        ctaLabel: "去结构优化",
        targetTab: "structure",
      });
    }

    if (!telemetry.collected) {
      items.push({
        key: "no-telemetry",
        priority: "P2",
        title: "尚无任何访问记录",
        detail: "站点正式发布并产生访问或爬虫抓取后将自动记录。",
        source: "站点访问记录",
      });
    }

    if (!liveCheck.configured && liveCheck.windowTotal === 0) {
      items.push({
        key: "live-not-configured",
        priority: "P2",
        title: "未配置线上巡检，暂无法统计可用率",
        detail: "开启正式域名定时巡检后可自动计算巡检通过率。",
        source: "线上巡检",
        ...(isAdmin ? { ctaLabel: "去配置巡检", targetTab: "flywheel" as const } : {}),
      });
    }

    return items
      .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority])
      .slice(0, 5);
  }, [data, isAdmin]);

  /** 按筛选条件过滤近 48 小时实时访问与爬虫流水。 */
  const filteredRecentEvents = useMemo<CrawlerEventRecord[]>(() => {
    const events = data?.recentBotEvents ?? [];
    if (recordFilter === "human") return events.filter((e) => e.tier === "human");
    if (recordFilter === "bot") return events.filter((e) => e.tier !== "human");
    return events;
  }, [data?.recentBotEvents, recordFilter]);

  /** 统计历史进程各分类数量、月份列表及按过滤/排序规则整理后的分组结果。 */
  const historyViewData = useMemo(() => {
    const allEvents = data?.history.events ?? [];
    const counts: Record<HistoryCategoryFilter, number> = {
      all: allEvents.length,
      release: 0,
      seo: 0,
      content: 0,
      traffic: 0,
      ops: 0,
    };
    const monthSummaryMap = new Map<string, { month: string; total: number; releases: number }>();

    for (const ev of allEvents) {
      counts[ev.category] += 1;
      const mKey = ev.date.slice(0, 7);
      const existing = monthSummaryMap.get(mKey) ?? { month: mKey, total: 0, releases: 0 };
      existing.total += 1;
      if (ev.category === "release") existing.releases += 1;
      monthSummaryMap.set(mKey, existing);
    }

    const monthsAsc = Array.from(monthSummaryMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month)
    );

    const query = historySearch.trim().toLowerCase();
    const filtered = allEvents.filter((ev) => {
      if (historyCategory !== "all" && ev.category !== historyCategory) return false;
      if (historyMonthFilter && !ev.date.startsWith(historyMonthFilter)) return false;
      if (query) {
        const hay = [
          ev.title,
          ev.summary,
          ev.version ?? "",
          ev.actor,
          ev.date,
          ...(ev.routes ?? []),
          ...ev.diffs.map((d) => d.label),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) =>
      historyOrder === "desc" ? b.at.localeCompare(a.at) : a.at.localeCompare(b.at)
    );

    const grouped: Array<{ month: string; heading: string; events: SiteHistoryEvent[] }> = [];
    const byMonth = new Map<string, SiteHistoryEvent[]>();
    for (const ev of sorted) {
      const mKey = ev.date.slice(0, 7);
      const list = byMonth.get(mKey);
      if (list) list.push(ev);
      else byMonth.set(mKey, [ev]);
    }
    for (const [mKey, list] of byMonth.entries()) {
      grouped.push({
        month: mKey,
        heading: formatMonthHeading(mKey),
        events: list,
      });
    }

    return {
      counts,
      monthsAsc,
      sorted,
      grouped,
      hasFilter:
        historyCategory !== "all" ||
        Boolean(historyMonthFilter) ||
        Boolean(historySearch.trim()),
    };
  }, [
    data?.history.events,
    historyCategory,
    historyMonthFilter,
    historyOrder,
    historySearch,
  ]);

  const lifecycleTableColumns: ColumnsType<LifecycleChartBucket> = [
    {
      title:
        lifecycleView.effectiveGranularity === "month"
          ? "月份"
          : lifecycleView.effectiveGranularity === "week"
            ? "自然周 (UTC)"
            : "日期 (UTC)",
      dataIndex: "fullLabel",
      width: lifecycleView.effectiveGranularity === "week" ? 206 : 148,
      render: (val: string, row) => (
        <Button type="link" size="small" onClick={() => setSelectedBucketKey(row.key)}>
          {val}
        </Button>
      ),
    },
    {
      title: "站点爬虫 (搜索/实时/训练)",
      dataIndex: "bot",
      width: 170,
      render: (val: number, row) =>
        row.trafficCollected ? (
          <span>
            <strong>{formatCount(val)}</strong>{" "}
            <span className="muted-text" style={{ fontSize: 11.5 }}>
              ({row.search}/{row.live}/{row.training})
            </span>
          </span>
        ) : (
          <span className="muted-text">未采集</span>
        ),
    },
    {
      title: "个人访问",
      dataIndex: "human",
      width: 96,
      render: (val: number, row) =>
        row.trafficCollected ? `${formatCount(val)} 次` : <span className="muted-text">未采集</span>,
    },
    {
      title: "服务响应 & HTTP 成功率",
      key: "service",
      width: 178,
      render: (_val, row) => (
        <Space size={4} wrap>
          <span>{row.avgTtfbMs !== null ? `${row.avgTtfbMs}ms` : "—"}</span>
          <span className="muted-text">/</span>
          <span>{row.httpSuccessRate !== null ? `${row.httpSuccessRate}%` : "—"}</span>
          {row.error4xx5xx > 0 ? (
            <Tag color="error" style={{ marginInlineEnd: 0, fontSize: 10.5 }}>
              异常 {row.error4xx5xx}
            </Tag>
          ) : null}
        </Space>
      ),
    },
    {
      title: "体检分 / 巡检 / 询盘",
      key: "health",
      width: 186,
      render: (_val, row) => (
        <Space size={4} wrap>
          <span>{row.seoScore !== null ? `${row.seoScore}分` : "—"}</span>
          {row.liveCheckTotal > 0 ? (
            <Tag
              color={row.liveCheckFailed > 0 ? "error" : "success"}
              style={{ marginInlineEnd: 0, fontSize: 10.5 }}
            >
              巡检 {row.liveCheckPassed}/{row.liveCheckTotal}
            </Tag>
          ) : null}
          {row.inquiriesCount > 0 ? (
            <Tag color="geekblue" style={{ marginInlineEnd: 0, fontSize: 10.5 }}>
              询盘 {row.inquiriesCount}
            </Tag>
          ) : null}
        </Space>
      ),
    },
    {
      title: "文章发布 / 网站更新等事件",
      key: "events",
      render: (_val, row) =>
        row.events.length > 0 ? (
          <Space size={4} wrap>
            {row.events.slice(0, 2).map((ev) => (
              <Button
                key={ev.id}
                type="link"
                size="small"
                style={{ padding: 0, height: "auto", fontSize: 12 }}
                onClick={() => jumpToHistoryEvent(ev.id)}
              >
                [{HISTORY_CATEGORY_META[ev.category].short}] {ev.title}
              </Button>
            ))}
            {row.events.length > 2 ? (
              <Button
                size="small"
                type="text"
                onClick={() => setSelectedBucketKey(row.key)}
              >
                +{row.events.length - 2} 条
              </Button>
            ) : null}
          </Space>
        ) : (
          <span className="muted-text">—</span>
        ),
    },
  ];

  const historyTableColumns: ColumnsType<SiteHistoryEvent> = [
    {
      title: "时间 / 运行天数",
      dataIndex: "at",
      width: 144,
      render: (at: string) => {
        const dayNum = calcDaySinceOrigin(at, data?.history.publishedAt ?? null);
        return (
          <div>
            <div className="sf-an-mono-time">{formatShortTime(at)}</div>
            {dayNum !== null ? (
              <div style={{ fontSize: 11, color: "#64748b" }}>第 {dayNum} 天</div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "类型",
      dataIndex: "category",
      width: 82,
      render: (cat: SiteHistoryCategory) => {
        const meta = HISTORY_CATEGORY_META[cat];
        return (
          <Tag color={meta.tagColor} style={{ marginInlineEnd: 0 }}>
            {meta.short}
          </Tag>
        );
      },
    },
    {
      title: "版本/标识",
      dataIndex: "version",
      width: 118,
      render: (ver?: string) => (ver ? <span className="mono-chip">{ver}</span> : "—"),
    },
    {
      title: "进程与变更摘要",
      dataIndex: "title",
      render: (title: string, record) => (
        <div>
          <strong style={{ color: "#0f172a", fontSize: 12.5 }}>{title}</strong>
          <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{record.summary}</div>
        </div>
      ),
    },
    {
      title: "量化变化",
      dataIndex: "diffs",
      width: 210,
      render: (diffs: SiteHistoryEvent["diffs"]) => (
        <Space size={4} wrap>
          {diffs.map((d) => (
            <Tag
              key={d.label}
              color={d.tone === "good" ? "success" : d.tone === "warn" ? "warning" : "default"}
              style={{ marginInlineEnd: 0, fontSize: 11 }}
            >
              {d.label}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: "执行来源",
      dataIndex: "actor",
      width: 116,
      render: (actor: string) => <span style={{ fontSize: 12, color: "#475569" }}>{actor}</span>,
    },
    {
      title: "证据",
      key: "detail",
      width: 76,
      render: (_val, record) => (
        <Button size="small" onClick={() => setSelectedHistoryEvent(record)}>
          查看
        </Button>
      ),
    },
  ];

  const ledgerColumns: ColumnsType<DataLedgerRow> = [
    {
      title: "模块维度",
      dataIndex: "dimension",
      width: 112,
      render: (val: string) => <span className="sf-an-ledger-dim">{val}</span>,
    },
    {
      title: "核心指标",
      dataIndex: "metric",
      width: 170,
      render: (val: string) => <strong style={{ fontSize: 12.5 }}>{val}</strong>,
    },
    {
      title: "当前具体数值",
      dataIndex: "value",
      width: 240,
      render: (val: string, row) => (
        <span className={`sf-an-ledger-val is-${row.statusTone}`}>{val}</span>
      ),
    },
    {
      title: "范围与数据源",
      dataIndex: "scopeAndSource",
      width: 195,
      render: (val: string) => <span className="sf-an-ledger-src">{val}</span>,
    },
    {
      title: "口径与真实说明",
      dataIndex: "explanation",
      render: (val: string) => <span className="sf-an-ledger-exp">{val}</span>,
    },
  ];

  if (loading && !data) {
    return (
      <Card className="panel-card">
        <Skeleton active paragraph={{ rows: 9 }} />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Alert
        type="error"
        showIcon
        message="数据看板加载失败"
        description={error}
        action={
          <Button size="small" onClick={() => void onReload()}>
            重新加载
          </Button>
        }
      />
    );
  }

  if (!data) {
    return (
      <Card className="panel-card">
        <Empty description="暂时还没有该网站的看板数据">
          <Button type="primary" onClick={() => void onReload()}>
            刷新看板
          </Button>
        </Empty>
      </Card>
    );
  }

  const { lifecycle, botPolicy, eightLayer, structure, dataSources, history } = data;
  const { telemetry, liveCheck, inquiries, fieldVitals, searchConsole } = dataSources;
  const siteBasePath = `/sites/${encodeURIComponent(selectedSiteSlug)}`;
  const gradeMeta = resolvePlainGrade(eightLayer.grade);
  const blockerTotal = eightLayer.layers.reduce((sum, l) => sum + l.blockerCount, 0);
  const warningTotal = eightLayer.layers.reduce((sum, l) => sum + l.warningCount, 0);
  const passedGateCount = eightLayer.layers.filter((l) => l.gatePassed).length;
  const sortedLayers = [...eightLayer.layers].sort((a, b) => a.score - b.score);
  const weakestLayer = sortedLayers[0];
  const strongestLayer = sortedLayers[sortedLayers.length - 1];

  const windowScope = rangePreset === "all"
    ? `全生命周期（${data.lifecycleTimeline.totalDays} 天）`
    : `近 ${periodLength(rangePreset)} 天`;
  const totalPages = lifecycle.totalPages;
  const touchedPages =
    telemetry.collected && totalPages >= data.zeroCrawlPageTotal
      ? totalPages - data.zeroCrawlPageTotal
      : undefined;
  const coveragePct =
    touchedPages !== undefined && totalPages > 0
      ? Math.round((touchedPages / totalPages) * 100)
      : undefined;
  const maxTopHits = Math.max(1, ...data.topCrawledPaths.map((p) => p.hits));
  const topSources = data.inquiryAttribution.bySource.slice(0, 3);

  const productsCount = demoMode ? 18 : site?.products_count;
  const articlesCount = demoMode ? 5 : site?.published_articles_count ?? 0;
  const pendingFaqsCount = demoMode ? 4 : site?.pending_faq_drafts_count ?? 0;
  const localesList = site?.locales?.map((l) => l.toUpperCase()) ?? [];
  const siteDisplayName = site?.name ?? selectedSiteSlug;

  const liveCheckValue =
    liveCheck.windowTotal > 0 ? `${liveCheck.windowPassed}/${liveCheck.windowTotal}` : undefined;
  const liveCheckPct =
    liveCheck.windowTotal > 0
      ? Math.round((liveCheck.windowPassed / liveCheck.windowTotal) * 100)
      : undefined;
  const liveFrequency =
    liveCheck.scheduled && liveCheck.intervalHours
      ? `每 ${liveCheck.intervalHours}h 巡检`
      : "手动巡检";

  const vitalsChip: { status: SourceChipStatus; detail: string } =
    fieldVitals.state === "ok"
      ? { status: "ok", detail: `28天 ${formatCount(fieldVitals.samples)} 样本` }
      : fieldVitals.state === "insufficient"
        ? { status: "warn", detail: `样本不足 ${fieldVitals.samples}/${fieldVitals.minimum}` }
        : { status: "off", detail: "未启用" };

  const liveChip: { status: SourceChipStatus; detail: string } = liveCheck.last
    ? {
        status: liveCheck.last.ok ? "ok" : "warn",
        detail: `${formatShortTime(liveCheck.last.checkedAt)} ${liveCheck.last.ok ? "通过" : "未通过"}`,
      }
    : liveCheck.configured
      ? { status: "warn", detail: "已配置暂无记录" }
      : { status: "off", detail: "未配置" };

  const effectiveSiteForBadge: TenantSiteItem | undefined =
    demoMode && site
      ? {
          ...site,
          published: true,
          status: "online",
          degraded: false,
          candidate_id: undefined,
        }
      : site;
  const liveBadge = resolveSiteLiveBadge(
    effectiveSiteForBadge,
    history.runningDays,
    blockerTotal,
    Boolean(liveCheck.last && !liveCheck.last.ok)
  );

  // 当前全生命周期折线视野内的核心统计汇总
  const collectedLifecycleBuckets = lifecycleBuckets.filter((b) => b.trafficCollected);
  const periodHumanSum = collectedLifecycleBuckets.reduce((sum, b) => sum + b.human, 0);
  const periodBotSum = collectedLifecycleBuckets.reduce((sum, b) => sum + b.bot, 0);
  const periodStatusOk = lifecycleBuckets.reduce(
    (sum, b) => sum + b.status2xx + b.status3xx,
    0
  );
  const periodStatusTotal = lifecycleBuckets.reduce(
    (sum, b) => sum + b.status2xx + b.status3xx + b.status4xx + b.status5xx,
    0
  );
  const periodHttpSuccessRate =
    periodStatusTotal > 0
      ? Number(((periodStatusOk / periodStatusTotal) * 100).toFixed(1))
      : null;
  const periodError4xx5xx = lifecycleBuckets.reduce((sum, b) => sum + b.error4xx5xx, 0);
  const firstBucket = lifecycleBuckets[0];
  const lastBucket = lifecycleBuckets[lifecycleBuckets.length - 1];
  const rangeDays = lifecycleBuckets.reduce((sum, bucket) => sum + bucket.daysCount, 0);
  const periodAvgTtfb = periodResponseTime(data.lifecycleTimeline.daily, firstBucket?.startDate);
  const periodInquiries = lifecycleBuckets.reduce((sum, bucket) => sum + bucket.inquiriesCount, 0);
  const periodEvents = summarizeEvents(lifecycleBuckets);
  const periodEventsCount = periodEvents[eventTrackFilter];
  const periodArticleOrReleaseCount = periodEvents.release + periodEvents.content;
  const noTraffic = !collectedLifecycleBuckets.length;
  const noCurves = Array.isArray(lifecycleChartOption.series) && lifecycleChartOption.series.length === 1;
  const maxBotRankHits = Math.max(1, ...traffic.botRows.map(([, c]) => c));

  const dataLedgerRows: DataLedgerRow[] = [
    {
      key: "content",
      dimension: "站点内容资产",
      metric: "页面 / 产品 / 语种 / 文章",
      value: `${totalPages} 页 · ${productsCount !== undefined ? `${productsCount} 款产品` : "产品数待同步"} · ${localesList.length > 0 ? localesList.join("/") : "默认语种"} · ${articlesCount} 篇文章`,
      statusTone: "ok",
      scopeAndSource: "实时 · 站点编译档案与事实库",
      explanation: `当前站点处于「${lifecycle.label}」；待审核买家 FAQ 草案 ${pendingFaqsCount} 条。`,
    },
    {
      key: "traffic",
      dimension: "访问与爬虫",
      metric: "个人访问 / 站点爬虫（分通道）",
      value: traffic.collected
        ? `真人 ${formatCount(traffic.totals.human)} 次 · 爬虫 ${formatCount(traffic.totals.bot)} 次（搜索/AI ${traffic.totals.search} · ChatGPT ${traffic.totals.live} · 训练 ${traffic.totals.training}）`
        : "未采集（暂无访问记录）",
      statusTone: traffic.collected ? "ok" : "muted",
      scopeAndSource: `近 ${days} 天（UTC）· 站点访问记录`,
      explanation: `按 User-Agent 识别（非独立访客，未做反向 DNS 校验）；近 48h 含探针 ${telemetry.probeEventsLast48h} 条${traffic.avgTtfbMs > 0 ? `，平均耗时 ${traffic.avgTtfbMs}ms` : ""}。`,
    },
    {
      key: "coverage",
      dimension: "页面覆盖与结构",
      metric: "已触达页 / 从未访问页 / 拓扑深度",
      value:
        touchedPages !== undefined && coveragePct !== undefined
          ? `已触达 ${touchedPages}/${totalPages} 页（${coveragePct}%）· 从未访问 ${data.zeroCrawlPageTotal} 页 · 孤岛 ${structure.orphanPages.length} 页 · 最深 ${structure.maxDepth} 层`
          : `全站 ${totalPages} 页 · 孤岛 ${structure.orphanPages.length} 页 · 最深 ${structure.maxDepth} 层`,
      statusTone:
        structure.orphanPages.length || (telemetry.collected && data.zeroCrawlPageTotal) ? "warn" : "ok",
      scopeAndSource: "建站累计 · 访问记录 + BFS 拓扑",
      explanation: "访问记录包含真人、爬虫与探针；被抓取不等于被搜索引擎收录，确认收录需接入 Search Console。",
    },
    {
      key: "health",
      dimension: "八层健康体检",
      metric: "加权总分 / 过关 / 必改 / 警告",
      value: `${eightLayer.weightedScore} 分（${eightLayer.grade} 级）· 过关 ${passedGateCount}/${eightLayer.layers.length} · 必改 ${blockerTotal} · 警告 ${warningTotal}`,
      statusTone: blockerTotal > 0 ? "danger" : warningTotal > 0 ? "warn" : "ok",
      scopeAndSource: "最新静态体检 · 站点生成文件",
      explanation: `最强项：${strongestLayer ? `${LAYER_PLAIN_META[strongestLayer.id]?.shortName} ${strongestLayer.score}分` : "—"}；最弱项：${weakestLayer ? `${LAYER_PLAIN_META[weakestLayer.id]?.shortName} ${weakestLayer.score}分` : "—"}。`,
    },
    {
      key: "inquiries",
      dimension: "商机询盘转化",
      metric: "近 30 天询盘 / 累计询盘 / 来源",
      value: inquiries.storeExists
        ? `近 30 天 ${formatCount(data.inquiryAttribution.last30d)} 条 · 累计 ${formatCount(data.inquiryAttribution.total)} 条`
        : "暂无记录（尚未收到询盘）",
      statusTone: data.inquiryAttribution.total > 0 ? "ok" : "muted",
      scopeAndSource: "近 30 天固定 & 累计 · 询盘表单库",
      explanation:
        topSources.length > 0
          ? `累计主要来源：${topSources.map((s) => `${s.label} ${s.count}条`).join("、")}（按 aiSource / UTM / Referrer 判定）。`
          : "已自动开启 aiSource、UTM 与来源网址追踪，无法判定时归为「直接访问」。",
    },
    {
      key: "history",
      dimension: "全量历史进程",
      metric: "发布起点 / 迭代版本 / 进程记录",
      value: `发布 ${formatDateOnly(history.publishedAt)} · 运行 ${history.runningDays} 天 · 累计 ${history.totalEvents} 条进程（发布 ${history.releasesCount} 次 / 回滚 ${history.rollbacksCount} 次）`,
      statusTone: "ok",
      scopeAndSource: "建站至今 · 发布/体检/内容/巡检留痕",
      explanation: "完整聚合站点发布、回滚、SEO 评分里程碑、文章与 FAQ 上线、爬虫首抓与线上巡检真实记录。",
    },
  ];

  /** 一键复制纯文本/Markdown 站点数据简报，便于直接发群或向管理层汇报。 */
  const handleCopyBrief = async () => {
    const lines = [
      `【${demoMode ? "模拟演示 · " : ""}${siteDisplayName} · 站点状态简报（${windowScope} · 更新于 ${formatShortTime(data.generatedAt)}）】`,
      `一、整站状态：${liveBadge.text}；八层体检 ${eightLayer.weightedScore} 分（${gradeMeta.short}），过关 ${passedGateCount}/8，必改 ${blockerTotal} 项。`,
      `二、具体数据总账：`,
      ...dataLedgerRows.map((row) => `- [${row.dimension}] ${row.metric}：${row.value}（${row.scopeAndSource}）`),
      pendingItems.length > 0
        ? `三、当前优先待办（${pendingItems.length} 项）：${pendingItems.map((p) => p.title).join("；")}`
        : `三、当前优先待办：已接入数据源暂未发现异常待办。`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedSummary(true);
      void messageApi.success("已复制本页完整站点数据简报");
      setTimeout(() => setCopiedSummary(false), 2200);
    } catch {
      void messageApi.error("浏览器未授予剪贴板权限，请手动复制");
    }
  };

  return (
    <div className="sf-maint-stack sf-an-dashboard-root sf-an-master-root sf-an-v2-root sf-insights" data-source={demoMode ? "sample" : "actual"}>
      {contextHolder}

      {error ? (
        <Alert
          type="warning"
          showIcon
          message="刷新时发生异常，下方展示最近一次成功加载的数据快照"
          description={error}
        />
      ) : null}

      <header className="sf-insight-head" aria-label="站点身份与快捷操作">
        <div className="sf-insight-identity">
          <h1>站点数据看板</h1>
          <div>
            <strong title={[site?.domain, history.currentVersionLabel, lifecycle.label].filter(Boolean).join(" · ")}>{siteDisplayName}</strong>
            <span className={`sf-an-v2-live-pill is-${liveBadge.tone}`}>
              <span className="sf-an-v2-pulse-dot" aria-hidden="true" />{demoMode ? "模拟站点" : liveBadge.text}
            </span>
            <time dateTime={data.generatedAt}>更新于 {formatShortTime(data.generatedAt)}</time>
          </div>
        </div>

        <div className="sf-an-header-actions">
          <Segmented
            aria-label="数据来源"
            disabled={probing || rollingBack || Boolean(updatingPolicyKey)}
            value={demoMode ? "demo" : "real"}
            options={[
              { label: "真实数据", value: "real" },
              { label: "模拟演示", value: "demo" },
            ]}
            onChange={(val) => handleDemoModeChange(val === "demo")}
          />
          <Button
            icon={<History size={14} strokeWidth={2} />}
            onClick={() => jumpToHistoryEvent()}
          >
            历史进程
          </Button>
          <Button
            icon={<RefreshCw size={14} strokeWidth={2} />}
            loading={loading}
            disabled={probing}
            onClick={() => void onReload()}
          >
            刷新
          </Button>
          <Tooltip title={demoMode ? "切回真实数据后可运行探针" : "模拟 8 类搜索与 AI 爬虫巡查本站并重新计算体检分，探针请求会单独标注"}>
            <Button
              type="primary"
              icon={<Activity size={16} strokeWidth={2.2} />}
              loading={probing}
              disabled={demoMode}
              onClick={() => void handleRunProbe()}
            >
              探针体检
            </Button>
          </Tooltip>
        </div>
        {demoMode && (
          <div className="sf-insight-status" role="status">
            <span><Info size={14} aria-hidden />120 天模拟样本，不计入真实统计</span>
          </div>
        )}
      </header>

      <AnalyticsOverview key={demoMode ? "sample" : "actual"} timeline={data.lifecycleTimeline}
        score={eightLayer.weightedScore} pages={totalPages} hasInquiryStore={hasInquiryStore}
        focus={focus} onFocus={applyFocus} />

      <section className="sf-an-v3-lifecycle-section" aria-label="站点全生命周期综合折线图">
        <Card className="panel-card sf-an-editorial-card sf-an-v3-lifecycle-card">
          <div className="sf-insight-toolbar">
            <div className="sf-insight-chart-label">
              <ChartNoAxesCombined size={24} strokeWidth={2.2} aria-hidden />
              <h2>站点全生命周期综合折线图</h2>
              {firstBucket && lastBucket && (
                <span>{firstBucket.startDate} 至 {lastBucket.endDate}（共 {rangeDays} 天）
                  · 按{{ day: "日", week: "周", month: "月" }[lifecycleView.effectiveGranularity]}统计
                </span>
              )}
            </div>
            <div className="sf-insight-controls">
              <Segmented
                aria-label="日期范围"
                value={rangePreset}
                options={[
                  { label: "全周期", value: "all" },
                  ...PERIOD_DAYS.map(period => ({ label: period + "天", value: period + "d" })),
                ]}
                onChange={(val) => handleRangePresetChange(val as LifecycleRangePreset)}
              />
              <Select<LifecycleGranularityMode> value={granularityMode} aria-label="时间粒度" popupMatchSelectWidth={132}
                options={[
                  { label: "自动粒度", value: "auto" },
                  { label: "按日", value: "day" },
                  { label: "按周", value: "week" },
                  { label: "按月", value: "month" },
                ]}
                onChange={(value) => { setGranularityMode(value); setSelectedBucketKey(null); }}
              />
              <Button icon={<SlidersHorizontal size={15} />} aria-expanded={layersOpen}
                type={layersOpen ? "primary" : "default"} ghost={layersOpen}
                onClick={() => setLayersOpen(value => !value)}>
                图层
              </Button>
              <Button icon={showChartTable ? <ChartNoAxesCombined size={15} /> : <TableIcon size={15} />}
                onClick={() => setShowChartTable(value => !value)}>
                {showChartTable ? "折线图" : "数据表"}
              </Button>
            </div>
          </div>
          {layersOpen && (
            <div className="sf-an-v3-control-deck">
              <div className="sf-an-v3-deck-row">
                <div className="sf-an-v3-layer-group" role="group" aria-label="爬虫与访问曲线开关">
                  <span className="sf-an-v3-group-label">
                    <Bot size={13} strokeWidth={2.1} color="#2563eb" />
                    曲线图层
                  </span>
                  <Button
                    size="small"
                    type={showBotLine ? "primary" : "default"}
                    ghost={showBotLine}
                    aria-pressed={showBotLine}
                    onClick={() => { setFocus(null); setShowBotLine((prev) => !prev); setShowChartTable(false); }}
                  >
                    站点爬虫
                  </Button>
                  {showBotLine ? (
                    <Button
                      size="small"
                      type={splitBots ? "primary" : "default"}
                      ghost={splitBots}
                      aria-pressed={splitBots}
                      onClick={() => { setFocus(null); setSplitBots((prev) => !prev); setShowChartTable(false); }}
                    >
                      {splitBots ? "已细分3通道" : "细分通道"}
                    </Button>
                  ) : null}
                  <Button
                    size="small"
                    type={showHumanLine ? "primary" : "default"}
                    ghost={showHumanLine}
                    aria-pressed={showHumanLine}
                    onClick={() => { setFocus(null); setShowHumanLine((prev) => !prev); setShowChartTable(false); }}
                  >
                    个人访问
                  </Button>
                </div>

                <div className="sf-an-v3-layer-group sf-an-v3-layer-right" role="group" aria-label="右轴服务数据维度选择">
                  <span className="sf-an-v3-group-label">
                    <Server size={13} strokeWidth={2.1} color="#d97706" />
                    服务右轴
                  </span>
                  <Button
                    size="small"
                    type={showServiceAxis ? "primary" : "default"}
                    ghost={showServiceAxis}
                    aria-pressed={showServiceAxis}
                    onClick={() => { setFocus(null); setShowServiceAxis((prev) => !prev); setShowChartTable(false); }}
                  >
                    {showServiceAxis ? "已显示" : "已隐藏"}
                  </Button>
                  {showServiceAxis ? (
                    <Segmented
                      size="small"
                      value={serviceMetricMode}
                      options={[
                        { label: "响应耗时", value: "ttfb" },
                        { label: "可用率与健康", value: "health" },
                        { label: "询盘与页面", value: "growth" },
                      ]}
                      onChange={(val) => {
                        setFocus(null);
                        setServiceMetricMode(val as ServiceMetricMode);
                        setShowChartTable(false);
                      }}
                    />
                  ) : null}
                </div>
                <Button size="small" type="link" onClick={() => applyFocus(null)} icon={<RotateCcw size={13} />}>
                  恢复默认
                </Button>
              </div>
            </div>
          )}
          {lifecycleBuckets.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无可展示的站点生命周期记录"
            />
          ) : showChartTable ? (
            <div
              className="sf-an-table-region"
              tabIndex={0}
              role="region"
              aria-label="站点全生命周期爬虫、服务与事件明细表"
            >
              <Table<LifecycleChartBucket>
                key={rangePreset + granularityMode + eventTrackFilter}
                rowKey="key"
                size="small"
                columns={lifecycleTableColumns}
                dataSource={[...lifecycleBuckets].reverse()}
                scroll={{ x: 960 }}
                pagination={
                  lifecycleBuckets.length > 10
                    ? { pageSize: 10, showSizeChanger: false, size: "small" }
                    : false
                }
              />
            </div>
          ) : (
            <div className="sf-an-v3-chart-frame">
              <EChartPanel
                option={lifecycleChartOption}
                height={400}
                ariaLabel={`${windowScope}站点全生命周期爬虫、服务运行与文章/网站更新及爬虫首访事件综合折线图`}
                onChartClick={handleLifecycleChartClick}
              />
              {(noCurves || (noTraffic && !focus)) && (
                <div className="sf-insight-gap" role="status">
                  <span>{noCurves ? "当前图层没有可展示的样本" : "尚未采集访问数据，已保留体检和事件记录"}</span>
                  {noCurves && (focus || serviceOverride || !showServiceAxis || !showBotLine || !showHumanLine) ? (
                    <Button type="link" size="small" onClick={() => applyFocus(null)}>恢复综合图</Button>
                  ) : !demoMode && noTraffic ? (
                    <Button type="link" size="small" onClick={() => handleDemoModeChange(true)}>查看模拟曲线</Button>
                  ) : null}
                </div>
              )}
            </div>
          )}

          <div className="sf-insight-events" role="group" aria-label="图内事件分类筛选">
            <strong>事件筛选</strong>
            {(Object.keys(HISTORY_CATEGORY_META) as HistoryCategoryFilter[]).map(cat => (
              <button key={cat} type="button" aria-pressed={eventTrackFilter === cat}
                onClick={() => setEventTrackFilter(cat)}>
                {cat !== "all" && <i aria-hidden="true" style={{ background: HISTORY_CATEGORY_HEX[cat] }} />}
                {HISTORY_CATEGORY_META[cat].short} ({periodEvents[cat]})
              </button>
            ))}
            <span aria-live="polite">当前展示 <b>{periodEventsCount}</b> 条事件</span>
          </div>
          <div className="sf-an-v2-source-bar" aria-label={demoMode ? "模拟数据源状态" : "数据源接入状态"}>
            <div className="sf-an-v2-source-left">
              <span className="sf-an-source-title">{demoMode ? "模拟数据源" : "数据源核验"}</span>
              <SourceChip
                label="访问记录"
                status={telemetry.collected ? "ok" : "off"}
                detail={
                  telemetry.collected
                    ? `最近 ${formatShortTime(telemetry.lastRecordedAt)}`
                    : "未采集"
                }
                tip={
                  telemetry.collected
                    ? `近 48 小时含探针 ${telemetry.probeEventsLast48h} 条，已与真实访问区分标注。`
                    : "尚无访问记录"
                }
              />
              <SourceChip
                label="Search Console"
                status={searchConsole.connected ? "ok" : "off"}
                detail={searchConsole.connected ? "已接入" : "未接入"}
                tip="接入后可展示真实搜索展示量、点击与收录状态（爬虫抓取 ≠ 收录）"
              />
              <SourceChip label="线上巡检" status={liveChip.status} detail={liveChip.detail} />
              <SourceChip label="现场性能" status={vitalsChip.status} detail={vitalsChip.detail} />
              <SourceChip
                label="询盘库"
                status={inquiries.storeExists ? "ok" : "off"}
                detail={
                  inquiries.storeExists
                    ? inquiries.lastReceivedAt
                      ? `最近 ${formatShortTime(inquiries.lastReceivedAt)}`
                      : "已就绪"
                    : "暂无记录"
                }
              />
            </div>
            <Tooltip title="个人访问与站点爬虫按 User-Agent 分流统计，按 UTC 自然日统计，探针请求会单独标注。">
              <span className="sf-an-kpi-def" tabIndex={0}>
                <Info size={12} strokeWidth={2.2} />
                UTC 口径说明
              </span>
            </Tooltip>
          </div>
        </Card>
      </section>

      <section className="sf-insight-reports" ref={reportRef} aria-label="站点分析明细">
        <Tabs activeKey={report} onChange={setReport} destroyOnHidden items={[
          {
            key: "visits", label: "访问与爬虫",
            children: <div className="sf-insight-report-body">
              <div className="sf-an-v2-chart-foot">
                <div className="sf-an-v2-cf-item">
                  <span>{windowScope} 爬虫 / 个人访问</span>
                  <strong>
                    {collectedLifecycleBuckets.length > 0
                      ? `${formatCount(periodBotSum)} / ${formatCount(periodHumanSum)} 次`
                      : "暂无访问记录"}
                  </strong>
                </div>
                <div className="sf-an-v2-cf-item">
                  <span>区间询盘</span>
                  <strong>{hasInquiryStore ? formatCount(periodInquiries) + " 条" : "暂无记录"}</strong>
                </div>
                <div className="sf-an-v2-cf-item">
                  <span>服务平均响应 TTFB</span>
                  <strong>{periodAvgTtfb !== null ? `${periodAvgTtfb} ms` : "待测"}</strong>
                </div>
                <div className="sf-an-v2-cf-item">
                  <span>HTTP 2xx/3xx 成功率</span>
                  <strong>
                    {periodHttpSuccessRate !== null
                      ? `${periodHttpSuccessRate}%${periodError4xx5xx > 0 ? `（异常 ${periodError4xx5xx}）` : ""}`
                      : "待采集"}
                  </strong>
                </div>
                <div className="sf-an-v2-cf-item">
                  <span>区间全部事件 / 发文与更新</span>
                  <strong>
                    {formatCount(periodEvents.all)} 条（更新/发文 {formatCount(periodArticleOrReleaseCount)}）
                  </strong>
                </div>
              </div>
              <section className="sf-an-v3-records-grid" aria-label="近48小时实时访问流水与活跃爬虫排行">
                <Card className="panel-card sf-an-editorial-card sf-an-v2-records-card">
                  <div className="sf-an-v2-rec-wrap">
                    <div className="sf-an-v2-rec-toolbar">
                      <div className="sf-an-card-title">
                        <Activity size={15} strokeWidth={2.1} color="#10b981" />
                        <span>近 48 小时实时访问与爬虫流水 ({data.recentBotEvents.length})</span>
                      </div>
                      <Space size={8} wrap>
                        <Segmented
                          size="small"
                          value={recordFilter}
                          options={[
                            { label: "全部", value: "all" },
                            { label: "仅爬虫", value: "bot" },
                            { label: "仅个人", value: "human" },
                          ]}
                          onChange={(val) => setRecordFilter(val as RecordFilterMode)}
                        />
                        <span className="sf-an-v2-rec-count">
                          匹配 {filteredRecentEvents.length} 条
                        </span>
                      </Space>
                    </div>

                    {filteredRecentEvents.length === 0 ? (
                      <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="最近 48 小时无匹配的访问或爬虫记录"
                      />
                    ) : (
                      <div
                        className="sf-an-v2-rec-scroll"
                        role="region"
                        aria-label="近48小时实时个人与爬虫访问记录"
                        tabIndex={0}
                      >
                        {filteredRecentEvents.slice(0, 40).map((ev, idx) => {
                          const meta = TIER_META[ev.tier];
                          const isOk = ev.status >= 200 && ev.status < 300;
                          return (
                            <div
                              key={`${ev.at}-${ev.bot}-${ev.path}-${idx}`}
                              className="sf-an-v2-rec-row"
                            >
                              <div className="sf-an-v2-rec-top">
                                <span className="sf-an-v2-rec-who">
                                  <strong>{ev.bot}</strong>
                                  <Tag
                                    color={meta.color}
                                    style={{ marginInlineEnd: 0, fontSize: 10.5, lineHeight: "16px" }}
                                  >
                                    {ev.tier === "human"
                                      ? "个人访问"
                                      : ev.tier === "search_citation"
                                        ? "搜索/AI"
                                        : ev.tier === "openai_live_ads"
                                          ? "ChatGPT实时"
                                          : "AI训练"}
                                  </Tag>
                                </span>
                                <span className="sf-an-mono-time">
                                  {formatEventTime(ev.at)}
                                </span>
                              </div>
                              <div className="sf-an-v2-rec-bottom">
                                <Tooltip title={ev.path}>
                                  <span className="sf-an-v2-rec-path">{ev.path}</span>
                                </Tooltip>
                                <span className="sf-an-v2-rec-metrics">
                                  {ev.source === "live_traffic" ? (
                                    <Tag
                                      color="success"
                                      style={{ marginInlineEnd: 0, fontSize: 10.5 }}
                                    >
                                      已渲染
                                    </Tag>
                                  ) : (
                                    <Tag
                                      color={
                                        isOk
                                          ? "success"
                                          : ev.status >= 400
                                            ? "error"
                                            : "warning"
                                      }
                                      style={{ marginInlineEnd: 0, fontSize: 10.5 }}
                                    >
                                      HTTP {ev.status}
                                    </Tag>
                                  )}
                                  <span>{Math.round(ev.ttfbMs)}ms</span>
                                  <Tag
                                    color={ev.source === "live_traffic" ? "purple" : "default"}
                                    style={{ marginInlineEnd: 0, fontSize: 10.5 }}
                                  >
                                    {ev.source === "live_traffic" ? "真实" : "探针"}
                                  </Tag>
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </Card>

                <Card className="panel-card sf-an-editorial-card sf-an-v2-records-card">
                  <div className="sf-an-v2-rec-wrap">
                    <div className="sf-an-v2-rec-toolbar">
                      <div className="sf-an-card-title">
                        <Bot size={15} strokeWidth={2.1} color="#2563eb" />
                        <span>近 {days} 天活跃爬虫排行 ({traffic.botRows.length})</span>
                      </div>
                      <Tag color="success" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                        搜索/AI 永久放行
                      </Tag>
                    </div>
                    {traffic.botRows.length === 0 ? (
                      <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="当前统计窗口尚无已知爬虫抓取记录"
                      />
                    ) : (
                      <div className="sf-an-v2-rec-scroll" tabIndex={0}>
                        {traffic.botRows.slice(0, 14).map(([botName, count]) => {
                          const pct = Math.max(8, Math.round((count / maxBotRankHits) * 100));
                          const policyBadge = resolveBotPolicyBadge(botName, botPolicy);
                          return (
                            <div key={botName} className="sf-an-v2-bot-rank-row">
                              <div className="sf-an-v2-rec-top">
                                <span className="sf-an-v2-rec-who">
                                  <Bot size={13} strokeWidth={2} color="#2563eb" />
                                  <strong>{botName}</strong>
                                </span>
                                <Space size={6}>
                                  <span
                                    className="sf-an-mono-time"
                                    style={{ fontWeight: 700, color: "#0f172a" }}
                                  >
                                    {formatCount(count)} 次
                                  </span>
                                  <Tag
                                    color={policyBadge.color}
                                    style={{ marginInlineEnd: 0, fontSize: 10.5 }}
                                  >
                                    {policyBadge.label}
                                  </Tag>
                                </Space>
                              </div>
                              <div className="sf-url-heat-track" aria-hidden="true">
                                <span
                                  className="sf-url-heat-fill"
                                  style={{ inlineSize: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </Card>
              </section>
            </div>,
          },
          {
            key: "history", label: "历史进程",
            children: <div className="sf-insight-report-body">
              <section
                id="sf-site-history-section"
                className="sf-an-v2-history-card"
                aria-label="站点从发布到现在的所有历史进程"
              >
                <div className="sf-an-v2-history-head">
                  <div>
                    <div className="sf-an-v2-history-title-row">
                      <History size={17} strokeWidth={2.2} color="#2563eb" />
                      <h3>站点全生命周期历史进程（从首次发布至今）</h3>
                      <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                        {formatDateOnly(history.publishedAt)} → 至今 · 共运行 {history.runningDays} 天
                      </Tag>
                    </div>
                    <p className="sf-an-v2-history-sub">
                      统一聚合发布/回滚快照、建站编译、八层 SEO/GEO 评分演进、文章与 FAQ 上线、爬虫首抓与线上巡检真实留痕
                    </p>
                  </div>

                  <Space size={8} wrap>
                    <Segmented
                      size="small"
                      value={historyView}
                      options={[
                        { label: "时间轴视图", value: "timeline" },
                        { label: "全量总表", value: "table" },
                      ]}
                      onChange={(val) => setHistoryView(val as HistoryViewMode)}
                    />
                    <Button
                      size="small"
                      icon={
                        historyOrder === "desc" ? (
                          <ArrowDownWideNarrow size={13} strokeWidth={2} />
                        ) : (
                          <ArrowUpNarrowWide size={13} strokeWidth={2} />
                        )
                      }
                      onClick={() =>
                        setHistoryOrder((prev) => (prev === "desc" ? "asc" : "desc"))
                      }
                    >
                      {historyOrder === "desc" ? "最新优先" : "从发布起点看"}
                    </Button>
                  </Space>
                </div>

                {/* 发布至今累计成长轨迹横幅 */}
                <div className="sf-an-v2-ribbon">
                  <div className="sf-an-v2-ribbon-top">
                    <span className="sf-an-v2-ribbon-kicker">
                      <Clock size={14} strokeWidth={2.1} color="#60a5fa" />
                      <span>从发布至今累计演进摘要（点击月份胶囊快速定位阶段）</span>
                    </span>
                    <div className="sf-an-v2-ribbon-deltas">
                      <span className="sf-an-v2-delta-chip">
                        <span>发布版本</span>
                        <strong>{history.releasesCount} 次</strong>
                        {history.rollbacksCount > 0 ? <em>回滚 {history.rollbacksCount}</em> : null}
                      </span>
                      <span className="sf-an-v2-delta-chip">
                        <span>八层体检</span>
                        <strong>
                          {history.scoreFrom !== undefined
                            ? `${history.scoreFrom} → ${history.scoreNow} 分`
                            : `${history.scoreNow} 分`}
                        </strong>
                        {history.scoreFrom !== undefined && history.scoreNow !== history.scoreFrom ? (
                          <em>
                            {history.scoreNow > history.scoreFrom ? "+" : ""}
                            {history.scoreNow - history.scoreFrom}
                          </em>
                        ) : null}
                      </span>
                      <span className="sf-an-v2-delta-chip">
                        <span>页面规模</span>
                        <strong>
                          {history.pagesFrom !== undefined
                            ? `${history.pagesFrom} → ${history.pagesNow} 页`
                            : `${history.pagesNow} 页`}
                        </strong>
                      </span>
                      <span className="sf-an-v2-delta-chip">
                        <span>真实留痕</span>
                        <strong>{history.totalEvents} 条进程</strong>
                      </span>
                    </div>
                  </div>

                  {historyViewData.monthsAsc.length > 0 ? (
                    <div className="sf-an-v2-stage-pills" role="group" aria-label="按月份快捷筛选历史进程">
                      {historyViewData.monthsAsc.map((m) => {
                        const isSelected = historyMonthFilter === m.month;
                        return (
                          <button
                            key={m.month}
                            type="button"
                            className={`sf-an-v2-stage-pill ${isSelected ? "is-active" : ""}`}
                            aria-pressed={isSelected}
                            onClick={() =>
                              setHistoryMonthFilter((prev) => (prev === m.month ? "" : m.month))
                            }
                          >
                            <span className="sf-an-v2-stage-month">{formatMonthHeading(m.month)}</span>
                            <span className="sf-an-v2-stage-meta">
                              {m.total} 条进程{m.releases > 0 ? ` · ${m.releases} 发布` : ""}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                {/* 分类筛选与搜索栏 */}
                <div className="sf-an-v2-history-toolbar">
                  <div className="sf-an-v2-cat-pills" role="group" aria-label="按历史事件分类筛选">
                    {(Object.keys(HISTORY_CATEGORY_META) as HistoryCategoryFilter[]).map((cat) => {
                      const isSelected = historyCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          className={`sf-an-v2-cat-btn ${isSelected ? "is-active" : ""}`}
                          aria-pressed={isSelected}
                          onClick={() => setHistoryCategory(cat)}
                        >
                          <span>{HISTORY_CATEGORY_META[cat].label}</span>
                          <span className="sf-an-v2-cat-num">{historyViewData.counts[cat]}</span>
                        </button>
                      );
                    })}
                  </div>

                  <Space size={8} wrap>
                    <Input
                      size="small"
                      allowClear
                      prefix={<Search size={13} strokeWidth={2} color="#94a3b8" />}
                      placeholder="搜索版本、页面、事件或执行者"
                      value={historySearch}
                      style={{ inlineSize: 220 }}
                      onChange={(e) => setHistorySearch(e.target.value)}
                    />
                    {historyViewData.hasFilter ? (
                      <Button
                        size="small"
                        onClick={() => {
                          setHistoryCategory("all");
                          setHistoryMonthFilter("");
                          setHistorySearch("");
                          setHighlightedEventId(null);
                        }}
                      >
                        重置筛选
                      </Button>
                    ) : null}
                  </Space>
                </div>

                {/* 历史进程内容区：时间轴 vs 全量总表 */}
                {historyViewData.sorted.length === 0 ? (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      historyViewData.hasFilter
                        ? "当前筛选条件下暂无匹配的历史进程"
                        : "尚无记录的历史进程"
                    }
                  />
                ) : historyView === "table" ? (
                  <div
                    className="sf-an-table-region"
                    tabIndex={0}
                    role="region"
                    aria-label="站点发布至今全部历史进程台账"
                  >
                    <Table<SiteHistoryEvent>
                      rowKey="id"
                      size="small"
                      columns={historyTableColumns}
                      dataSource={historyViewData.sorted}
                      scroll={{ x: 860 }}
                      pagination={
                        historyViewData.sorted.length > 10
                          ? { pageSize: 10, showSizeChanger: false, size: "small" }
                          : false
                      }
                    />
                  </div>
                ) : (
                  <div className="sf-an-v2-timeline-groups">
                    {historyViewData.grouped.map((group) => (
                      <div key={group.month} className="sf-an-v2-month-group">
                        <div className="sf-an-v2-month-head">
                          <h4>{group.heading}</h4>
                          <span className="sf-an-mono-time">共 {group.events.length} 条进程</span>
                        </div>
                        <ol className="sf-an-v2-timeline-list">
                          {group.events.map((ev) => {
                            const catMeta = HISTORY_CATEGORY_META[ev.category];
                            const dayNum = calcDaySinceOrigin(ev.at, history.publishedAt);
                            const isHighlighted = highlightedEventId === ev.id;
                            return (
                              <li
                                key={ev.id}
                                id={`sf-hist-node-${ev.id}`}
                                className="sf-an-v2-tl-item"
                              >
                                <div className="sf-an-v2-tl-time">
                                  <div className="sf-an-mono-time">{formatShortTime(ev.at)}</div>
                                  {dayNum !== null ? (
                                    <span className="sf-an-v2-day-tag">第 {dayNum} 天</span>
                                  ) : null}
                                </div>
                                <div className="sf-an-v2-tl-dotcol">
                                  <span
                                    className={`sf-an-v2-tl-dot ${catMeta.dotClass}`}
                                    aria-hidden="true"
                                  >
                                    {catMeta.symbol}
                                  </span>
                                </div>
                                <div
                                  className={`sf-an-v2-tl-card ${isHighlighted ? "is-highlighted" : ""}`}
                                >
                                  <div className="sf-an-v2-tl-head">
                                    <div className="sf-an-v2-tl-title-wrap">
                                      <Tag color={catMeta.tagColor} style={{ marginInlineEnd: 0 }}>
                                        {catMeta.short}
                                      </Tag>
                                      {ev.version ? (
                                        <span className="mono-chip">{ev.version}</span>
                                      ) : null}
                                      <strong className="sf-an-v2-tl-title">{ev.title}</strong>
                                    </div>
                                    <span className="sf-an-v2-tl-actor">执行：{ev.actor}</span>
                                  </div>
                                  <p className="sf-an-v2-tl-desc">{ev.summary}</p>
                                  <div className="sf-an-v2-tl-foot">
                                    <Space size={6} wrap>
                                      {ev.diffs.map((d) => (
                                        <Tag
                                          key={d.label}
                                          color={
                                            d.tone === "good"
                                              ? "success"
                                              : d.tone === "warn"
                                                ? "warning"
                                                : "default"
                                          }
                                          style={{ marginInlineEnd: 0, fontSize: 11 }}
                                        >
                                          {d.label}
                                        </Tag>
                                      ))}
                                    </Space>
                                    <Button
                                      size="small"
                                      onClick={() => setSelectedHistoryEvent(ev)}
                                    >
                                      查看快照与证据
                                    </Button>
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>,
          },
          {
            key: "health", label: "健康与待办",
            children: <div className="sf-insight-report-body">
              <section className="sf-an-v2-hero sf-an-v3-status-strip-card" aria-label="站点核心状态">
                <div className="sf-an-v2-vital-strip">
                  <div className="sf-an-v2-vital-cell">
                    <div className="sf-an-v2-vital-head">
                      <span>可用率与速度</span>
                      <Tag
                        color={
                          liveCheck.last
                            ? liveCheck.last.ok
                              ? "success"
                              : "error"
                            : "default"
                        }
                        style={{ marginInlineEnd: 0, fontSize: 11 }}
                      >
                        {liveCheck.last
                          ? liveCheck.last.ok
                            ? "巡检通过"
                            : "巡检异常"
                          : liveCheck.configured
                            ? "暂无记录"
                            : "未配置"}
                      </Tag>
                    </div>
                    <div className="sf-an-v2-vital-val">
                      <strong
                        className={
                          liveCheckPct !== undefined
                            ? liveCheckPct >= 95
                              ? "is-emerald"
                              : "is-amber"
                            : "is-muted"
                        }
                      >
                        {liveCheckPct !== undefined ? `${liveCheckPct}%` : "未配置"}
                      </strong>
                      <span>
                        {liveCheckValue ? `通过 ${liveCheckValue}` : liveFrequency}
                      </span>
                    </div>
                    <div className="sf-an-v2-vital-sub">
                      <span>
                        响应{" "}
                        <strong>{periodAvgTtfb !== null ? `${periodAvgTtfb}ms` : "待测"}</strong>
                      </span>
                      <span>·</span>
                      <span>现场性能 {vitalsChip.detail}</span>
                    </div>
                  </div>

                  <div className="sf-an-v2-vital-cell">
                    <div className="sf-an-v2-vital-head">
                      <span>八层 SEO/GEO 健康</span>
                      <Tag color={gradeMeta.color} style={{ marginInlineEnd: 0, fontSize: 11 }}>
                        {gradeMeta.short}
                      </Tag>
                    </div>
                    <div className="sf-an-v2-vital-val">
                      <strong>{eightLayer.weightedScore}</strong>
                      <span>/ 100 · {passedGateCount}/{eightLayer.layers.length} 过关</span>
                    </div>
                    <div className="sf-an-v2-l8-micro" aria-label="L1 到 L8 门禁状态微条">
                      {eightLayer.layers.map((layer) => (
                        <Tooltip
                          key={layer.id}
                          title={`${layer.id} ${LAYER_PLAIN_META[layer.id]?.shortName ?? layer.name}：${layer.score} 分（${layer.gatePassed ? "已过关" : "需整改"}）`}
                        >
                          <span
                            className={`sf-an-v2-l8-seg ${
                              !layer.gatePassed
                                ? "is-fail"
                                : layer.score >= 85
                                  ? "is-ok"
                                  : "is-warn"
                            }`}
                          />
                        </Tooltip>
                      ))}
                    </div>
                  </div>

                  <div className="sf-an-v2-vital-cell">
                    <div className="sf-an-v2-vital-head">
                      <span>站点资产与抓取覆盖</span>
                      <Tag
                        color={
                          coveragePct === undefined
                            ? "default"
                            : coveragePct >= 85
                              ? "success"
                              : "warning"
                        }
                        style={{ marginInlineEnd: 0, fontSize: 11 }}
                      >
                        {coveragePct !== undefined ? `覆盖 ${coveragePct}%` : "待采集"}
                      </Tag>
                    </div>
                    <div className="sf-an-v2-vital-val">
                      <strong>{formatCount(totalPages)}</strong>
                      <span>页 · {localesList.length > 0 ? localesList.join("/") : "默认语种"}</span>
                    </div>
                    <div className="sf-an-v2-vital-sub">
                      <span>
                        <strong>{productsCount !== undefined ? formatCount(productsCount) : "—"}</strong> 产品
                      </span>
                      <span>·</span>
                      <span>
                        <strong>{formatCount(articlesCount)}</strong> 文章
                      </span>
                      <span>·</span>
                      <span>
                        未触达 <strong>{telemetry.collected ? data.zeroCrawlPageTotal : "—"}</strong> 页
                      </span>
                    </div>
                  </div>

                  <div className="sf-an-v2-vital-cell">
                    <div className="sf-an-v2-vital-head">
                      <span>个人访问（{windowScope}）</span>
                      <Tag
                        color={!noTraffic ? "green" : "default"}
                        style={{ marginInlineEnd: 0, fontSize: 11 }}
                      >
                        {!noTraffic ? "已采集" : "未采集"}
                      </Tag>
                    </div>
                    <div className="sf-an-v2-vital-val">
                      <strong className={!noTraffic ? "is-emerald" : "is-muted"}>
                        {!noTraffic ? formatCount(periodHumanSum) : "未采集"}
                      </strong>
                      <span>{!noTraffic ? "次疑似真人" : "尚无访问记录"}</span>
                    </div>
                    <div className="sf-an-v2-vital-sub">
                      <span>
                        站点爬虫{" "}
                        <strong>
                          {!noTraffic ? `${formatCount(periodBotSum)} 次` : "—"}
                        </strong>
                      </span>
                      {!noTraffic ? (
                        <>
                          <span>·</span>
                          <span>搜索/AI {formatCount(collectedLifecycleBuckets.reduce((sum, bucket) => sum + bucket.search, 0))}</span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <div className="sf-an-v2-vital-cell">
                    <div className="sf-an-v2-vital-head">
                      <span>询盘转化与待办</span>
                      <Tag
                        color={
                          blockerTotal > 0
                            ? "error"
                            : pendingItems.length > 0
                              ? "warning"
                              : "success"
                        }
                        style={{ marginInlineEnd: 0, fontSize: 11 }}
                      >
                        {pendingItems.length > 0 ? `${pendingItems.length} 项待办` : "无异常待办"}
                      </Tag>
                    </div>
                    <div className="sf-an-v2-vital-val">
                      <strong className={inquiries.storeExists ? "is-primary" : "is-muted"}>
                        {inquiries.storeExists
                          ? formatCount(data.inquiryAttribution.last30d)
                          : "暂无"}
                      </strong>
                      <span>{inquiries.storeExists ? "条近30天询盘" : "尚未收到询盘"}</span>
                    </div>
                    <div className="sf-an-v2-vital-sub">
                      <span>
                        累计 <strong>{formatCount(data.inquiryAttribution.total)}</strong> 条
                      </span>
                      <span>·</span>
                      <span>
                        待审 FAQ <strong>{pendingFaqsCount}</strong>
                      </span>
                    </div>
                  </div>
                </div>
              </section>
              <section className="sf-an-v2-bottom-bento" aria-label="八层健康快览与优先待办">
                <Card className="panel-card sf-an-editorial-card">
                  <div className="sf-an-card-head">
                    <div>
                      <div className="sf-an-card-title">
                        <Layers size={16} strokeWidth={2.1} color="#2563eb" />
                        <span>L1–L8 八层健康快览</span>
                      </div>
                      <div className="sf-an-card-sub">
                        一眼识别短板维度，点击任意卡片直达修复页面
                      </div>
                    </div>
                    <Tag color={gradeMeta.color} style={{ marginInlineEnd: 0 }}>
                      加权 {eightLayer.weightedScore} 分 · {passedGateCount}/8 过关
                    </Tag>
                  </div>
                  <div className="sf-an-v2-l8-grid">
                    {eightLayer.layers.map((layer: SeoLayerSummary) => {
                      const style = resolveScoreStyle(layer.score);
                      const plain = LAYER_PLAIN_META[layer.id];
                      return (
                        <button
                          key={layer.id}
                          type="button"
                          className={`sf-an-v2-l8-tile ${layer.gatePassed ? "" : "is-fail"}`}
                          onClick={() =>
                            onSwitchMaintenanceTab?.(layer.id === "L7" ? "structure" : "seo-geo")
                          }
                        >
                          <div className="sf-an-v2-l8-top">
                            <span>
                              {layer.id} · {plain?.shortName ?? layer.name}
                            </span>
                            <span className={`sf-an-v2-l8-state ${layer.gatePassed ? "is-ok" : "is-fail"}`}>
                              {layer.gatePassed ? "过关" : "必改"}
                            </span>
                          </div>
                          <div className="sf-an-v2-l8-score">
                            <strong>{layer.score}</strong>
                            <small> 分</small>
                          </div>
                          <div className="sf-an-v2-l8-track" aria-hidden="true">
                            <span
                              style={{
                                inlineSize: `${layer.score}%`,
                                background: style.strokeColor,
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </Card>

                <Card className="panel-card sf-an-editorial-card">
                  <div className="sf-an-card-head">
                    <div>
                      <div className="sf-an-card-title">
                        <ListChecks size={16} strokeWidth={2.1} color="#2563eb" />
                        <span>{demoMode ? "模拟待办" : "当前待办"}</span>
                      </div>
                      <div className="sf-an-card-sub">
                        按体检、巡检和访问记录中的严重程度排序
                      </div>
                    </div>
                    <Tag color={pendingItems.length > 0 ? "warning" : "success"} style={{ marginInlineEnd: 0 }}>
                      {pendingItems.length} 项
                    </Tag>
                  </div>
                  {pendingItems.length === 0 ? (
                    <Alert
                      type="success"
                      showIcon
                      message="已接入数据源暂未发现异常待办"
                      description="未接入的外部数据源（如 Search Console / 定时线上巡检）不在自动判定范围内。"
                    />
                  ) : (
                    <ul className="sf-an-action-list">
                      {pendingItems.map((item) => (
                        <li key={item.key} className="sf-an-action-item">
                          <div className="sf-an-action-copy">
                            <div className="sf-an-action-title-row">
                              <Tag
                                color={
                                  item.priority === "P0"
                                    ? "error"
                                    : item.priority === "P1"
                                      ? "warning"
                                      : "default"
                                }
                                style={{ marginInlineEnd: 0, fontWeight: 700 }}
                              >
                                {item.priority}
                              </Tag>
                              <strong>{item.title}</strong>
                            </div>
                            <p>{item.detail}</p>
                          </div>
                          {!demoMode && item.ctaLabel && item.targetTab ? (
                            <Button
                              size="small"
                              type={item.priority === "P0" ? "primary" : "default"}
                              onClick={() => item.targetTab && onSwitchMaintenanceTab?.(item.targetTab)}
                            >
                              <span>{item.ctaLabel}</span>
                              <ArrowRight size={13} strokeWidth={2} />
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </section>
            </div>,
          },
          {
            key: "analysis", label: "深度分析",
            children: <div className="sf-insight-report-body">
              <Card className="panel-card sf-an-editorial-card" aria-label="深度分析、爬虫治理与数据总账">
                <Tabs
                  defaultActiveKey="coverage"
                  tabBarExtraContent={
                    <Button
                      size="small"
                      icon={
                        copiedSummary ? (
                          <Check size={13} strokeWidth={2.2} />
                        ) : (
                          <Copy size={13} strokeWidth={2} />
                        )
                      }
                      onClick={() => void handleCopyBrief()}
                    >
                      {copiedSummary ? "已复制数据简报" : "复制本页数据简报"}
                    </Button>
                  }
                  items={[
                    {
                      key: "coverage",
                      label: (
                        <span className="sf-an-v2-tab-label">
                          <Globe size={14} strokeWidth={2} />
                          页面覆盖与结构
                        </span>
                      ),
                      children: (
                        <div className="sf-maint-stack" style={{ gap: 12 }}>
                          <div className="sf-an-card-head">
                            <div className="sf-an-card-sub">
                              对比建站累计最常被请求的页面与从未有访问记录的页面（抓取 ≠ 收录，确认收录需接入 Search Console）
                            </div>
                            <Space size={8} wrap>
                              <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                                覆盖率 {coveragePct !== undefined ? `${coveragePct}%` : "—"}
                              </Tag>
                              <Tag
                                color={structure.orphanPages.length > 0 ? "warning" : "success"}
                                style={{ marginInlineEnd: 0 }}
                              >
                                孤岛 {structure.orphanPages.length} · 最深 {structure.maxDepth} 层
                              </Tag>
                              <Button
                                size="small"
                                icon={<Network size={13} strokeWidth={2} />}
                                onClick={() => onSwitchMaintenanceTab?.("structure")}
                              >
                                优化页面结构
                              </Button>
                            </Space>
                          </div>
                          <div className="sf-an-two-col sf-an-url-compare-grid">
                            <div className="sf-an-url-col">
                              <div className="sf-an-subcol-title">
                                <span>
                                  累计请求最多（Top {Math.min(8, data.topCrawledPaths.length)}）
                                </span>
                              </div>
                              {data.topCrawledPaths.length === 0 ? (
                                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚无页面访问记录" />
                              ) : (
                                <ul className="sf-url-list">
                                  {data.topCrawledPaths.slice(0, 8).map((item) => (
                                    <li key={item.path} className="sf-url-row is-with-bar">
                                      <div className="sf-url-row-top">
                                        <span className="sf-url-path" title={item.path}>
                                          {item.path}
                                        </span>
                                        <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                                          {formatCount(item.hits)} 次
                                        </Tag>
                                      </div>
                                      <div className="sf-url-heat-track" aria-hidden="true">
                                        <span
                                          className="sf-url-heat-fill"
                                          style={{
                                            inlineSize: `${Math.max(8, Math.round((item.hits / maxTopHits) * 100))}%`,
                                          }}
                                        />
                                      </div>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                            <div className="sf-an-url-col">
                              <div className="sf-an-subcol-title is-danger">
                                <span>
                                  未触达页面{telemetry.collected ? `（共 ${data.zeroCrawlPageTotal} 页）` : "（未采集）"}
                                </span>
                              </div>
                              {!telemetry.collected ? (
                                <Empty
                                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                                  description="暂无访问记录，无法判定未触达页面"
                                />
                              ) : data.zeroCrawlPages.length === 0 ? (
                                <Alert
                                  type="success"
                                  showIcon
                                  message="全站页面均已至少产生过一次访问或抓取记录"
                                />
                              ) : (
                                <ul className="sf-url-list">
                                  {data.zeroCrawlPages.slice(0, 8).map((urlPath) => (
                                    <li key={urlPath} className="sf-url-row">
                                      <span className="sf-url-path" title={urlPath}>
                                        {urlPath}
                                      </span>
                                      <Tag color="warning" style={{ marginInlineEnd: 0 }}>
                                        从未访问
                                      </Tag>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: "health-charts",
                      label: (
                        <span className="sf-an-v2-tab-label">
                          <Radar size={14} strokeWidth={2} />
                          八层雷达与评分走势
                        </span>
                      ),
                      children: (
                        <div className="sf-an-two-col-radar">
                          <div>
                            <div className="sf-an-card-head" style={{ marginBottom: 8 }}>
                              <div className="sf-an-card-title">
                                <Radar size={15} strokeWidth={2.1} color="#0891b2" />
                                <span>八层体检维度均衡度</span>
                              </div>
                              {weakestLayer ? (
                                <Tag
                                  color={
                                    weakestLayer.score >= 85
                                      ? "success"
                                      : weakestLayer.score >= 65
                                        ? "warning"
                                        : "error"
                                  }
                                  style={{ marginInlineEnd: 0 }}
                                >
                                  最低：{LAYER_PLAIN_META[weakestLayer.id]?.shortName} {weakestLayer.score} 分
                                </Tag>
                              ) : null}
                            </div>
                            <EChartPanel
                              option={radarOption}
                              height={248}
                              ariaLabel="八层体检均衡度雷达图"
                            />
                          </div>
                          <div>
                            <div className="sf-an-card-head" style={{ marginBottom: 8 }}>
                              <div className="sf-an-card-title">
                                <TrendingUp size={15} strokeWidth={2.1} color="#059669" />
                                <span>每日八层体检总分走势</span>
                              </div>
                              <Button
                                size="small"
                                type="primary"
                                ghost
                                onClick={() => onSwitchMaintenanceTab?.("seo-geo")}
                              >
                                去 SEO/GEO 修复
                              </Button>
                            </div>
                            {data.dailySeo.length === 0 ? (
                              <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description="暂无每日体检历史快照"
                              />
                            ) : (
                              <EChartPanel
                                option={scoreTrendOption}
                                height={248}
                                ariaLabel="每日八层体检总分走势图"
                              />
                            )}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: "policy",
                      label: (
                        <span className="sf-an-v2-tab-label">
                          <ShieldCheck size={14} strokeWidth={2} />
                          爬虫分流策略与机器文件
                        </span>
                      ),
                      children: (
                        <div className="sf-maint-stack" style={{ gap: 12 }}>
                          <div className="sf-an-card-head">
                            <Space size={6} wrap>
                              {eightLayer.activeRules.map((rule) => (
                                <Tooltip key={rule.id} title={`${rule.id}：${rule.summary}`}>
                                  <Tag
                                    color={
                                      rule.status === "compliant"
                                        ? "success"
                                        : rule.status === "warning"
                                          ? "warning"
                                          : "error"
                                    }
                                    style={{ marginInlineEnd: 0 }}
                                  >
                                    {plainRuleName(rule.id)}：
                                    {rule.status === "compliant" ? "已放行" : "需检查"}
                                  </Tag>
                                </Tooltip>
                              ))}
                            </Space>
                            <Space size={6} wrap>
                              {!demoMode && isAdmin && botPolicy.lastRobotsSnapshot ? (
                                <Popconfirm
                                  title="确认撤销刚才的抓取权限改动？"
                                  description="系统将恢复修改前的 robots.txt 配置。"
                                  okText="确认恢复"
                                  cancelText="取消"
                                  onConfirm={() => void handleRollbackRobots()}
                                >
                                  <Button
                                    size="small"
                                    icon={<RotateCcw size={13} strokeWidth={2} />}
                                    loading={rollingBack}
                                  >
                                    撤销
                                  </Button>
                                </Popconfirm>
                              ) : null}
                              <Button
                                size="small"
                                icon={<ExternalLink size={12} strokeWidth={2} />}
                                href={`${siteBasePath}/robots.txt`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                robots.txt
                              </Button>
                              <Button
                                size="small"
                                icon={<ExternalLink size={12} strokeWidth={2} />}
                                href={`${siteBasePath}/llms.txt`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                llms.txt
                              </Button>
                              <Button
                                size="small"
                                icon={<ExternalLink size={12} strokeWidth={2} />}
                                href={`${siteBasePath}/specs-catalog.json`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                specs.json
                              </Button>
                            </Space>
                          </div>

                          {demoMode || !isAdmin ? (
                            <Alert
                              type="info"
                              showIcon
                              message={demoMode ? "演示模式中爬虫策略只读，切回真实数据后可按权限管理" : "爬虫分流开关由系统管理员统一管理"}
                            />
                          ) : null}

                          <div className="sf-policy-grid">
                            <div className="sf-policy-item is-locked">
                              <div className="sf-policy-copy">
                                <span className="sf-policy-name">
                                  <Lock size={13} strokeWidth={2.2} /> 谷歌搜索（Googlebot）
                                </span>
                                <span className="sf-policy-desc">保障自然排名与 AI 摘要，强制放行</span>
                              </div>
                              <Tag color="success" style={{ marginInlineEnd: 0, flexShrink: 0 }}>
                                永久放行
                              </Tag>
                            </div>
                            <div className="sf-policy-item is-locked">
                              <div className="sf-policy-copy">
                                <span className="sf-policy-name">
                                  <Lock size={13} strokeWidth={2.2} /> ChatGPT 搜索（OAI-SearchBot）
                                </span>
                                <span className="sf-policy-desc">保障 ChatGPT 检索推荐，强制放行</span>
                              </div>
                              <Tag color="success" style={{ marginInlineEnd: 0, flexShrink: 0 }}>
                                永久放行
                              </Tag>
                            </div>
                            <div className="sf-policy-item">
                              <div className="sf-policy-copy">
                                <span className="sf-policy-name">Gemini 训练（Google-Extended）</span>
                                <span className="sf-policy-desc">关闭不影响谷歌搜索排名</span>
                              </div>
                              <Switch
                                checked={botPolicy.allowGoogleExtended}
                                disabled={demoMode || !isAdmin || Boolean(updatingPolicyKey)}
                                loading={updatingPolicyKey === "allow_google_extended"}
                                checkedChildren="允许"
                                unCheckedChildren="拦截"
                                onChange={(checked) =>
                                  void handleToggleBotPolicy("allow_google_extended", {
                                    allow_google_extended: checked,
                                  })
                                }
                              />
                            </div>
                            <div className="sf-policy-item">
                              <div className="sf-policy-copy">
                                <span className="sf-policy-name">OpenAI 训练（GPTBot）</span>
                                <span className="sf-policy-desc">关闭不影响 ChatGPT 搜索引用</span>
                              </div>
                              <Switch
                                checked={botPolicy.allowGptBot}
                                disabled={demoMode || !isAdmin || Boolean(updatingPolicyKey)}
                                loading={updatingPolicyKey === "allow_gpt_bot"}
                                checkedChildren="允许"
                                unCheckedChildren="拦截"
                                onChange={(checked) =>
                                  void handleToggleBotPolicy("allow_gpt_bot", {
                                    allow_gpt_bot: checked,
                                  })
                                }
                              />
                            </div>
                            <div className="sf-policy-item">
                              <div className="sf-policy-copy">
                                <span className="sf-policy-name">Claude 训练（ClaudeBot）</span>
                                <span className="sf-policy-desc">关闭仍保留 Claude 搜索引用</span>
                              </div>
                              <Switch
                                checked={botPolicy.allowClaudeBot}
                                disabled={demoMode || !isAdmin || Boolean(updatingPolicyKey)}
                                loading={updatingPolicyKey === "allow_claude_bot"}
                                checkedChildren="允许"
                                unCheckedChildren="拦截"
                                onChange={(checked) =>
                                  void handleToggleBotPolicy("allow_claude_bot", {
                                    allow_claude_bot: checked,
                                  })
                                }
                              />
                            </div>
                            <div className="sf-policy-item">
                              <div className="sf-policy-copy">
                                <span className="sf-policy-name">通用采集（CCBot / Bytespider）</span>
                                <span className="sf-policy-desc">关闭可节省服务器抓取带宽</span>
                              </div>
                              <Switch
                                checked={botPolicy.allowCcBot && botPolicy.allowBytespider}
                                disabled={demoMode || !isAdmin || Boolean(updatingPolicyKey)}
                                loading={updatingPolicyKey === "allow_cc_bytespider"}
                                checkedChildren="允许"
                                unCheckedChildren="拦截"
                                onChange={(checked) =>
                                  void handleToggleBotPolicy("allow_cc_bytespider", {
                                    allow_cc_bot: checked,
                                    allow_bytespider: checked,
                                  })
                                }
                              />
                            </div>
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: "ledger",
                      label: (
                        <span className="sf-an-v2-tab-label">
                          <FileSpreadsheet size={14} strokeWidth={2} />
                          询盘归因、总账与阶段参考
                        </span>
                      ),
                      children: (
                        <div className="sf-maint-stack" style={{ gap: 16 }}>
                          {data.inquiryAttribution.total > 0 ? (
                            <div>
                              <div className="sf-an-card-title" style={{ marginBottom: 6 }}>
                                <MessageSquareQuote size={15} strokeWidth={2.1} color="#d97706" />
                                <span>累计询盘来源归因分布（共 {formatCount(data.inquiryAttribution.total)} 条）</span>
                              </div>
                              <EChartPanel
                                option={attributionOption}
                                height={Math.max(124, data.inquiryAttribution.bySource.length * 30 + 24)}
                                ariaLabel="询盘来源归因分布柱状图"
                              />
                            </div>
                          ) : (
                            <div className="sf-an-inline-empty-note">
                              询盘来源：{inquiries.storeExists ? "当前记录为空" : "尚无询盘记录"}（已自动开启 aiSource / UTM / Referrer 归因）
                            </div>
                          )}

                          <div className="sf-an-ledger-table-card">
                            <div className="sf-an-ledger-table-head">
                              <div className="sf-an-card-title">
                                <Terminal size={15} strokeWidth={2.1} color="#059669" />
                                <span>全站具体数据明细总账（含统计范围、来源与口径说明）</span>
                              </div>
                              <span className="sf-an-ledger-hint">
                                每一行均基于真实记录，未接入或未配置项绝不伪造为 0
                              </span>
                            </div>
                            <div
                              className="sf-an-table-region"
                              tabIndex={0}
                              role="region"
                              aria-label="全站具体数据明细总账表"
                            >
                              <Table<DataLedgerRow>
                                rowKey="key"
                                size="small"
                                columns={ledgerColumns}
                                dataSource={dataLedgerRows}
                                pagination={false}
                                scroll={{ x: 860 }}
                              />
                            </div>
                          </div>

                          <div className="sf-an-two-col">
                            <div className="sf-lifecycle-box is-redline">
                              <div className="sf-an-box-head">
                                <ShieldAlert size={15} strokeWidth={2.2} color="#dc2626" />
                                <h4>{lifecycle.label} · 避免做法（阶段规则参考）</h4>
                              </div>
                              <ul>
                                {lifecycle.forbiddenRedlines.map((line) => (
                                  <li key={line}>{line}</li>
                                ))}
                              </ul>
                            </div>

                            <div className="sf-lifecycle-box is-grad">
                              <div className="sf-an-box-head">
                                <Activity size={15} strokeWidth={2.2} color="#059669" />
                                <h4>进入下一阶段的参考条件</h4>
                              </div>
                              <ul>
                                {lifecycle.graduationCriteria.map((line) => (
                                  <li key={line}>{line}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        </div>
                      ),
                    },
                  ]}
                />
              </Card>
            </div>,
          },
        ]} />
      </section>

      {/* 点击折线图内事件挂标或曲线节点弹出的完整信息弹窗 */}
      <Modal
        open={Boolean(selectedLifecycleBucket)}
        title={
          selectedLifecycleBucket ? (
            <Space size={8} wrap>
              <CalendarRange size={16} strokeWidth={2.1} color="#2563eb" />
              <span className="sf-an-mono-time">{selectedLifecycleBucket.fullLabel}</span>
              {selectedLifecycleBucket.daysCount > 1 ? (
                <Tag style={{ marginInlineEnd: 0 }}>
                  汇总 {selectedLifecycleBucket.daysCount} 天
                </Tag>
              ) : null}
              <Tag
                color={selectedLifecycleBucket.events.length > 0 ? "geekblue" : "default"}
                style={{ marginInlineEnd: 0 }}
              >
                {selectedLifecycleBucket.events.length > 0
                  ? `${selectedLifecycleBucket.events.length} 条记录事件`
                  : "运行数据快照"}
              </Tag>
            </Space>
          ) : null
        }
        footer={
          <Button type="primary" onClick={() => setSelectedBucketKey(null)}>
            关闭
          </Button>
        }
        onCancel={() => setSelectedBucketKey(null)}
        width={680}
      >
        {selectedLifecycleBucket ? (
          <div className="sf-an-v3-node-modal">
            {/* 周期内爬虫与服务数据快照 */}
            <div className="sf-an-v3-node-kpi-grid">
              <div className="sf-an-v3-node-kpi">
                <span>站点爬虫</span>
                <strong>
                  {selectedLifecycleBucket.trafficCollected
                    ? `${formatCount(selectedLifecycleBucket.bot)} 次`
                    : "未采集"}
                </strong>
                <small>
                  {selectedLifecycleBucket.trafficCollected
                    ? `搜索 ${selectedLifecycleBucket.search} · 实时 ${selectedLifecycleBucket.live} · 训练 ${selectedLifecycleBucket.training}`
                    : "该时段尚未产生遥测"}
                </small>
              </div>
              <div className="sf-an-v3-node-kpi">
                <span>个人访问（真人）</span>
                <strong>
                  {selectedLifecycleBucket.trafficCollected
                    ? `${formatCount(selectedLifecycleBucket.human)} 次`
                    : "未采集"}
                </strong>
                <small>
                  {selectedLifecycleBucket.inquiriesCount > 0
                    ? `区间询盘 ${selectedLifecycleBucket.inquiriesCount} 条（AI ${selectedLifecycleBucket.aiInquiriesCount}）`
                    : inquiries.storeExists ? "区间无新增询盘" : "暂无询盘记录"}
                </small>
              </div>
              <div className="sf-an-v3-node-kpi">
                <span>服务响应与状态</span>
                <strong>
                  {selectedLifecycleBucket.avgTtfbMs !== null
                    ? `${selectedLifecycleBucket.avgTtfbMs} ms`
                    : "—"}
                </strong>
                <small>
                  HTTP 成功率{" "}
                  {selectedLifecycleBucket.httpSuccessRate !== null
                    ? `${selectedLifecycleBucket.httpSuccessRate}%`
                    : "—"}
                  {selectedLifecycleBucket.error4xx5xx > 0
                    ? ` · 4xx/5xx ${selectedLifecycleBucket.error4xx5xx}`
                    : ""}
                </small>
              </div>
              <div className="sf-an-v3-node-kpi">
                <span>健康体检与巡检</span>
                <strong>
                  {selectedLifecycleBucket.seoScore !== null
                    ? `${selectedLifecycleBucket.seoScore} 分`
                    : "沿用前值"}
                </strong>
                <small>
                  {selectedLifecycleBucket.liveCheckTotal > 0
                    ? `线上巡检 ${selectedLifecycleBucket.liveCheckPassed}/${selectedLifecycleBucket.liveCheckTotal}`
                    : "未执行线上巡检"}
                  {selectedLifecycleBucket.pagesCount !== null
                    ? ` · ${selectedLifecycleBucket.pagesCount} 页`
                    : ""}
                </small>
              </div>
            </div>

            {/* 关联的全部事件详情（爬虫首访、文章发布、网站更新、SEO、巡检） */}
            <div className="sf-an-v3-node-events-section">
              <div className="sf-an-v2-modal-label">
                筛选后的事件详情（共 {selectedLifecycleBucket.events.length} 条）
              </div>
              {selectedLifecycleBucket.events.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="该时段无爬虫首访、文章发布、网站更新或巡检事件记录"
                />
              ) : (
                <div className="sf-an-v3-node-event-list">
                  {selectedLifecycleBucket.events.map((ev) => {
                    const dayNum = calcDaySinceOrigin(ev.at, history.publishedAt);
                    return (
                      <div key={ev.id} className="sf-an-v3-node-event-card">
                        <div className="sf-an-v3-node-event-head">
                          <Space size={6} wrap>
                            <Tag
                              color={HISTORY_CATEGORY_META[ev.category].tagColor}
                              style={{ marginInlineEnd: 0 }}
                            >
                              {HISTORY_CATEGORY_META[ev.category].short}
                            </Tag>
                            {ev.version ? <span className="mono-chip">{ev.version}</span> : null}
                            <strong>{ev.title}</strong>
                          </Space>
                          <span className="sf-an-mono-time">
                            {formatShortTime(ev.at)}
                            {dayNum !== null ? ` · 第 ${dayNum} 天` : ""}
                          </span>
                        </div>
                        <p className="sf-an-v3-node-event-desc">{ev.summary}</p>
                        <div className="sf-an-v3-node-event-meta">
                          <Space size={5} wrap>
                            <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>
                              来源：{ev.actor}
                            </Tag>
                            {ev.diffs.map((d) => (
                              <Tag
                                key={d.label}
                                color={
                                  d.tone === "good"
                                    ? "success"
                                    : d.tone === "warn"
                                      ? "warning"
                                      : "default"
                                }
                                style={{ marginInlineEnd: 0, fontSize: 11 }}
                              >
                                {d.label}
                              </Tag>
                            ))}
                          </Space>
                          <Button
                            size="small"
                            type="link"
                            onClick={() => {
                              setSelectedBucketKey(null);
                              jumpToHistoryEvent(ev.id);
                            }}
                          >
                            定位时间轴
                          </Button>
                        </div>
                        {ev.routes && ev.routes.length > 0 ? (
                          <div className="sf-an-v3-node-event-routes">
                            <span>涉及路径：</span>
                            {ev.routes.map((route) => (
                              <span key={route} className="mono-chip">
                                {route}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {ev.evidence ? (
                          <div className="sf-an-v3-node-event-evidence">{ev.evidence}</div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* 历史进程节点快照与留痕证据详情弹窗 */}
      <Modal
        open={Boolean(selectedHistoryEvent)}
        title={
          selectedHistoryEvent ? (
            <Space size={8} wrap>
              <Tag
                color={HISTORY_CATEGORY_META[selectedHistoryEvent.category].tagColor}
                style={{ marginInlineEnd: 0 }}
              >
                {HISTORY_CATEGORY_META[selectedHistoryEvent.category].label}
              </Tag>
              {selectedHistoryEvent.version ? (
                <span className="mono-chip">{selectedHistoryEvent.version}</span>
              ) : null}
              <span>{selectedHistoryEvent.title}</span>
            </Space>
          ) : null
        }
        footer={
          <Button type="primary" onClick={() => setSelectedHistoryEvent(null)}>
            关闭
          </Button>
        }
        onCancel={() => setSelectedHistoryEvent(null)}
        width={600}
      >
        {selectedHistoryEvent ? (
          <div className="sf-an-v2-modal-body">
            <p className="sf-an-v2-modal-desc">{selectedHistoryEvent.summary}</p>
            <div className="sf-an-v2-modal-meta">
              <div className="sf-an-v2-modal-cell">
                <span>发生时间</span>
                <strong>{formatShortTime(selectedHistoryEvent.at)}</strong>
              </div>
              <div className="sf-an-v2-modal-cell">
                <span>站点运行坐标</span>
                <strong>
                  {(() => {
                    const dayNum = calcDaySinceOrigin(
                      selectedHistoryEvent.at,
                      history.publishedAt
                    );
                    return dayNum !== null ? `上线第 ${dayNum} 天` : selectedHistoryEvent.date;
                  })()}
                </strong>
              </div>
              <div className="sf-an-v2-modal-cell">
                <span>执行来源</span>
                <strong>{selectedHistoryEvent.actor}</strong>
              </div>
              <div className="sf-an-v2-modal-cell">
                <span>节点类型</span>
                <strong>
                  {selectedHistoryEvent.isCurrentRelease
                    ? "当前线上运行版本"
                    : selectedHistoryEvent.releaseId
                      ? "历史已发布快照"
                      : "过程审计留痕"}
                </strong>
              </div>
            </div>

            {selectedHistoryEvent.diffs.length > 0 ? (
              <div>
                <div className="sf-an-v2-modal-label">前后量化变化</div>
                <Space size={6} wrap>
                  {selectedHistoryEvent.diffs.map((d) => (
                    <Tag
                      key={d.label}
                      color={
                        d.tone === "good"
                          ? "success"
                          : d.tone === "warn"
                            ? "warning"
                            : "default"
                      }
                      style={{ marginInlineEnd: 0 }}
                    >
                      {d.label}
                    </Tag>
                  ))}
                </Space>
              </div>
            ) : null}

            {selectedHistoryEvent.routes && selectedHistoryEvent.routes.length > 0 ? (
              <div>
                <div className="sf-an-v2-modal-label">涉及页面与机器端点</div>
                <Space size={6} wrap>
                  {selectedHistoryEvent.routes.map((route) => (
                    <span key={route} className="mono-chip">
                      {route}
                    </span>
                  ))}
                </Space>
              </div>
            ) : null}

            {selectedHistoryEvent.evidence ? (
              <div className="sf-an-v2-modal-evidence">
                <strong>留痕证据与核验来源</strong>
                <p>{selectedHistoryEvent.evidence}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
