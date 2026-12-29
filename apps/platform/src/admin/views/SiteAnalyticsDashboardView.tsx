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
import type { LineSeriesOption, ScatterSeriesOption } from "echarts/charts";
import {
  Activity,
  ArrowDownWideNarrow,
  ArrowRight,
  ArrowUpNarrowWide,
  BarChart3,
  Bot,
  CalendarRange,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  GitCommitHorizontal,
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
  Zap,
} from "lucide-react";
import type {
  BotTier,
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
import "./maintenance-hub.css";

export type MaintenanceSubTab =
  | "analytics"
  | "studio"
  | "seo-geo"
  | "structure"
  | "articles"
  | "flywheel"
  | "self-operate";

export interface SiteAnalyticsDashboardViewProps {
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

interface LifecycleChartBucket {
  key: string;
  label: string;
  fullLabel: string;
  startDate: string;
  endDate: string;
  daysCount: number;
  trafficCollected: boolean;
  human: number;
  bot: number;
  search: number;
  live: number;
  training: number;
  avgTtfbMs: number | null;
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  error4xx5xx: number;
  httpSuccessRate: number | null;
  liveCheckTotal: number;
  liveCheckPassed: number;
  liveCheckFailed: number;
  liveCheckPassRate: number | null;
  seoScore: number | null;
  seoBlockers: number | null;
  pagesCount: number | null;
  inquiriesCount: number;
  aiInquiriesCount: number;
  events: SiteHistoryEvent[];
  allEvents: SiteHistoryEvent[];
  primaryCategory: SiteHistoryCategory | null;
}

interface ChartTooltipParam {
  dataIndex?: number;
  axisValueIndex?: number;
}

type SourceChipStatus = "ok" | "warn" | "off";
type LifecycleRangePreset = "all" | "7d" | "30d" | "90d";
type LifecycleGranularityMode = "auto" | "day" | "week" | "month";
type ServiceMetricMode = "ttfb" | "health" | "growth";
type RecordFilterMode = "all" | "bot" | "human";
type HistoryCategoryFilter = "all" | SiteHistoryCategory;
type HistoryViewMode = "timeline" | "table";
type HistorySortOrder = "desc" | "asc";

const HISTORY_CATEGORY_HEX: Record<SiteHistoryCategory, string> = {
  release: "#2563eb",
  content: "#10b981",
  seo: "#7c3aed",
  ops: "#ea580c",
  traffic: "#0284c7",
};

const EVENT_PRIORITY_ORDER: Record<SiteHistoryCategory, number> = {
  release: 0,
  content: 1,
  ops: 2,
  seo: 3,
  traffic: 4,
};

/** 计算指定 UTC 日期所在自然周的周一日期（YYYY-MM-DD），用于按周聚合生命周期折线。 */
function getUtcWeekMonday(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = dt.getUTCDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
}

/** 从事件集合中挑出优先级最高的主分类，用于事件轨着色。 */
function resolvePrimaryEventCategory(
  events: SiteHistoryEvent[]
): SiteHistoryCategory | null {
  if (events.length === 0) return null;
  let best = events[0].category;
  for (let i = 1; i < events.length; i += 1) {
    if (EVENT_PRIORITY_ORDER[events[i].category] < EVENT_PRIORITY_ORDER[best]) {
      best = events[i].category;
    }
  }
  return best;
}

/** 按视野与时间粒度将全生命周期日度序列聚合为统一的折线与事件轨数据桶。 */
function aggregateLifecycleBuckets(params: {
  daily: SiteLifecycleDayPoint[];
  eventById: Map<string, SiteHistoryEvent>;
  rangePreset: LifecycleRangePreset;
  granularityMode: LifecycleGranularityMode;
  eventCategoryFilter: HistoryCategoryFilter;
}): {
  buckets: LifecycleChartBucket[];
  effectiveGranularity: "day" | "week" | "month";
} {
  const { daily, eventById, rangePreset, granularityMode, eventCategoryFilter } = params;
  const sliceSize =
    rangePreset === "7d"
      ? 7
      : rangePreset === "30d"
        ? 30
        : rangePreset === "90d"
          ? 90
          : daily.length;
  const sliced = sliceSize < daily.length ? daily.slice(-sliceSize) : daily;

  const effectiveGranularity: "day" | "week" | "month" =
    granularityMode !== "auto"
      ? granularityMode
      : sliced.length <= 90
        ? "day"
        : sliced.length <= 365
          ? "week"
          : "month";

  interface BucketAcc {
    key: string;
    startDate: string;
    endDate: string;
    daysCount: number;
    trafficCollected: boolean;
    human: number;
    bot: number;
    search: number;
    live: number;
    training: number;
    ttfbWeightedSum: number;
    ttfbWeight: number;
    ttfbSimpleSum: number;
    ttfbSimpleCount: number;
    status2xx: number;
    status3xx: number;
    status4xx: number;
    status5xx: number;
    liveCheckTotal: number;
    liveCheckPassed: number;
    liveCheckFailed: number;
    seoScore: number | null;
    seoBlockers: number | null;
    pagesCount: number | null;
    inquiriesCount: number;
    aiInquiriesCount: number;
    allEventsMap: Map<string, SiteHistoryEvent>;
  }

  const accMap = new Map<string, BucketAcc>();
  for (const pt of sliced) {
    const key =
      effectiveGranularity === "day"
        ? pt.date
        : effectiveGranularity === "week"
          ? getUtcWeekMonday(pt.date)
          : pt.date.slice(0, 7);

    let acc = accMap.get(key);
    if (!acc) {
      acc = {
        key,
        startDate: pt.date,
        endDate: pt.date,
        daysCount: 0,
        trafficCollected: false,
        human: 0,
        bot: 0,
        search: 0,
        live: 0,
        training: 0,
        ttfbWeightedSum: 0,
        ttfbWeight: 0,
        ttfbSimpleSum: 0,
        ttfbSimpleCount: 0,
        status2xx: 0,
        status3xx: 0,
        status4xx: 0,
        status5xx: 0,
        liveCheckTotal: 0,
        liveCheckPassed: 0,
        liveCheckFailed: 0,
        seoScore: null,
        seoBlockers: null,
        pagesCount: null,
        inquiriesCount: 0,
        aiInquiriesCount: 0,
        allEventsMap: new Map<string, SiteHistoryEvent>(),
      };
      accMap.set(key, acc);
    }

    acc.endDate = pt.date;
    acc.daysCount += 1;
    if (pt.trafficCollected) {
      acc.trafficCollected = true;
      acc.human += pt.humanHits;
      acc.bot += pt.botHits;
      acc.search += pt.searchCitationHits;
      acc.live += pt.openaiLiveAdsHits;
      acc.training += pt.aiTrainingHits;
    }
    if (pt.avgTtfbMs !== null && pt.avgTtfbMs > 0) {
      if (pt.totalHits > 0) {
        acc.ttfbWeightedSum += pt.avgTtfbMs * pt.totalHits;
        acc.ttfbWeight += pt.totalHits;
      } else {
        acc.ttfbSimpleSum += pt.avgTtfbMs;
        acc.ttfbSimpleCount += 1;
      }
    }
    acc.status2xx += pt.status2xx;
    acc.status3xx += pt.status3xx;
    acc.status4xx += pt.status4xx;
    acc.status5xx += pt.status5xx;
    acc.liveCheckTotal += pt.liveCheckTotal;
    acc.liveCheckPassed += pt.liveCheckPassed;
    acc.liveCheckFailed += pt.liveCheckFailed;
    if (pt.seoScore !== null) acc.seoScore = pt.seoScore;
    if (pt.seoBlockers !== null) acc.seoBlockers = pt.seoBlockers;
    if (pt.pagesCount !== null) acc.pagesCount = pt.pagesCount;
    acc.inquiriesCount += pt.inquiriesCount;
    acc.aiInquiriesCount += pt.aiInquiriesCount;
    for (const id of pt.eventIds) {
      const ev = eventById.get(id);
      if (ev) acc.allEventsMap.set(ev.id, ev);
    }
  }

  const buckets: LifecycleChartBucket[] = Array.from(accMap.values()).map((acc) => {
    const statusTotal = acc.status2xx + acc.status3xx + acc.status4xx + acc.status5xx;
    const error4xx5xx = acc.status4xx + acc.status5xx;
    const httpSuccessRate =
      statusTotal > 0
        ? Number((((acc.status2xx + acc.status3xx) / statusTotal) * 100).toFixed(1))
        : null;
    const avgTtfbMs =
      acc.ttfbWeight > 0
        ? Math.round(acc.ttfbWeightedSum / acc.ttfbWeight)
        : acc.ttfbSimpleCount > 0
          ? Math.round(acc.ttfbSimpleSum / acc.ttfbSimpleCount)
          : null;
    const liveCheckPassRate =
      acc.liveCheckTotal > 0
        ? Number(((acc.liveCheckPassed / acc.liveCheckTotal) * 100).toFixed(1))
        : null;
    const allEvents = Array.from(acc.allEventsMap.values()).sort((a, b) =>
      b.at.localeCompare(a.at)
    );
    const events =
      eventCategoryFilter === "all"
        ? allEvents
        : allEvents.filter((ev) => ev.category === eventCategoryFilter);

    const label =
      effectiveGranularity === "day"
        ? shortDateLabel(acc.startDate)
        : effectiveGranularity === "week"
          ? `${shortDateLabel(acc.startDate)}周`
          : acc.key.slice(2);
    const fullLabel =
      effectiveGranularity === "day"
        ? acc.startDate
        : effectiveGranularity === "week"
          ? `${acc.startDate} ~ ${acc.endDate}`
          : formatMonthHeading(acc.key);

    return {
      key: acc.key,
      label,
      fullLabel,
      startDate: acc.startDate,
      endDate: acc.endDate,
      daysCount: acc.daysCount,
      trafficCollected: acc.trafficCollected,
      human: acc.human,
      bot: acc.bot,
      search: acc.search,
      live: acc.live,
      training: acc.training,
      avgTtfbMs,
      status2xx: acc.status2xx,
      status3xx: acc.status3xx,
      status4xx: acc.status4xx,
      status5xx: acc.status5xx,
      error4xx5xx,
      httpSuccessRate,
      liveCheckTotal: acc.liveCheckTotal,
      liveCheckPassed: acc.liveCheckPassed,
      liveCheckFailed: acc.liveCheckFailed,
      liveCheckPassRate,
      seoScore: acc.seoScore,
      seoBlockers: acc.seoBlockers,
      pagesCount: acc.pagesCount,
      inquiriesCount: acc.inquiriesCount,
      aiInquiriesCount: acc.aiInquiriesCount,
      events,
      allEvents,
      primaryCategory: resolvePrimaryEventCategory(events),
    };
  });

  return { buckets, effectiveGranularity };
}

const TIER_META: Record<BotTier, { label: string; color: string; hex: string }> = {
  search_citation: { label: "搜索与 AI 引用爬虫", color: "geekblue", hex: "#4f46e5" },
  openai_live_ads: { label: "ChatGPT 实时/广告爬虫", color: "cyan", hex: "#0ea5e9" },
  ai_training: { label: "AI 训练爬虫", color: "orange", hex: "#f59e0b" },
  human: { label: "个人访问（疑似真人）", color: "green", hex: "#10b981" },
};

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

const HISTORY_CATEGORY_META: Record<
  HistoryCategoryFilter,
  { label: string; short: string; tagColor: string; dotClass: string; symbol: string }
> = {
  all: { label: "全部进程", short: "全部", tagColor: "default", dotClass: "is-release", symbol: "全" },
  release: { label: "版本发布/回滚", short: "发布", tagColor: "blue", dotClass: "is-release", symbol: "V" },
  seo: { label: "SEO/GEO 演进", short: "SEO", tagColor: "purple", dotClass: "is-seo", symbol: "S" },
  content: { label: "内容与产品", short: "内容", tagColor: "green", dotClass: "is-content", symbol: "C" },
  traffic: { label: "爬虫与流量里程碑", short: "流量", tagColor: "cyan", dotClass: "is-traffic", symbol: "T" },
  ops: { label: "巡检与异常处置", short: "巡检", tagColor: "orange", dotClass: "is-ops", symbol: "O" },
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

/** 将日期字符串裁剪为紧凑的 MM-DD 坐标轴标签。 */
function shortDateLabel(dateStr: string): string {
  const parts = dateStr.split("-");
  if (parts.length === 3) return `${parts[1]}-${parts[2]}`;
  return dateStr;
}

/** 将 YYYY-MM 月份键格式化为可读中文月份标签。 */
function formatMonthHeading(monthKey: string): string {
  const parts = monthKey.split("-");
  if (parts.length === 2) return `${parts[0]} 年 ${parts[1]} 月`;
  return monthKey;
}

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

/** 千分位格式化计数，保持数字列对齐易读。 */
function formatCount(value: number): string {
  return value.toLocaleString("zh-CN");
}

/** 转义 ECharts 富文本 Tooltip 中的 HTML 特殊字符，防止动态文案注入。 */
function escapeTooltipHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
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

/** 渲染优化版站点数据看板：第一板块全宽呈现站点全生命周期综合折线图（爬虫、服务与文章/网站更新事件轨），其下承接整站体征、实时流水、全量历史进程与深度治理模块。 */
export function SiteAnalyticsDashboardView({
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
  const historySectionRef = useRef<HTMLElement | null>(null);

  const [demoMode, setDemoMode] = useState<boolean>(false);
  const [probing, setProbing] = useState(false);
  const [updatingPolicyKey, setUpdatingPolicyKey] = useState<string | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const [rangePreset, setRangePreset] = useState<LifecycleRangePreset>("all");
  const [granularityMode, setGranularityMode] = useState<LifecycleGranularityMode>("auto");
  const [showServiceAxis, setShowServiceAxis] = useState<boolean>(true);
  const [serviceMetricMode, setServiceMetricMode] = useState<ServiceMetricMode>("ttfb");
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

  /** 在真实数据与 120 天全功能模拟数据之间切换预览，并清空当前展开节点避免跨数据集索引错位。 */
  const handleDemoModeChange = (nextDemo: boolean) => {
    setDemoMode(nextDemo);
    setSelectedBucketKey(null);
    setHistoryMonthFilter("");
    setHighlightedEventId(null);
  };

  /** 切换全生命周期折线图时间视野（全生命周期 / 近 7 天 / 近 30 天 / 近 90 天），并同步下方滚动统计窗口。 */
  const handleRangePresetChange = (next: LifecycleRangePreset) => {
    setRangePreset(next);
    setSelectedBucketKey(null);
    if (next === "7d" && days !== 7) onDaysChange(7);
    else if (next === "30d" && days !== 30) onDaysChange(30);
    else if (next === "90d" && days !== 90) onDaysChange(90);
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

  /** 平滑滚动并高亮定位至指定历史进程节点，支持从折线图标记点击直达。 */
  const jumpToHistoryEvent = (eventId: string) => {
    setHistoryCategory("all");
    setHistoryMonthFilter("");
    setHistorySearch("");
    setHistoryView("timeline");
    setHighlightedEventId(eventId);
    window.requestAnimationFrame(() => {
      const node = document.getElementById(`sf-hist-node-${eventId}`);
      if (node) {
        node.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        historySectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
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
      granularityMode,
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
    eventTrackFilter,
    granularityMode,
    rangePreset,
  ]);

  const lifecycleBuckets = lifecycleView.buckets;
  const selectedLifecycleBucket = selectedBucketKey
    ? lifecycleView.bucketByKey.get(selectedBucketKey) ?? null
    : null;

  /** 基于项目 ECharts 构建单画布「站点全生命周期综合折线图」：图内顶部挂标 + 竖向虚线统一融合事件与爬虫/服务曲线，点击节点弹出信息弹窗。 */
  const lifecycleChartOption = useMemo<DashboardChartOption>(() => {
    const showPointDots = lifecycleBuckets.length <= 24;
    const labels = lifecycleBuckets.map((b) => b.label);

    const eventGuideLines = lifecycleBuckets
      .map((b, idx) => {
        if (b.events.length === 0) return null;
        const primary = b.primaryCategory ?? "release";
        return {
          xAxis: idx,
          lineStyle: {
            color: `${HISTORY_CATEGORY_HEX[primary]}42`,
            type: "dashed" as const,
            width: 1.25,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const lineSeries: LineSeriesOption[] = [];

    if (showBotLine) {
      if (splitBots) {
        lineSeries.push(
          {
            name: TIER_META.search_citation.label,
            type: "line",
            xAxisIndex: 0,
            yAxisIndex: 0,
            smooth: 0.22,
            showSymbol: showPointDots,
            symbol: "circle",
            symbolSize: 6,
            lineStyle: { color: TIER_META.search_citation.hex, width: 2.2 },
            itemStyle: { color: TIER_META.search_citation.hex },
            data: lifecycleBuckets.map((b) => (b.trafficCollected ? b.search : null)),
          },
          {
            name: TIER_META.openai_live_ads.label,
            type: "line",
            xAxisIndex: 0,
            yAxisIndex: 0,
            smooth: 0.22,
            showSymbol: showPointDots,
            symbol: "circle",
            symbolSize: 5,
            lineStyle: { color: TIER_META.openai_live_ads.hex, width: 2 },
            itemStyle: { color: TIER_META.openai_live_ads.hex },
            data: lifecycleBuckets.map((b) => (b.trafficCollected ? b.live : null)),
          },
          {
            name: TIER_META.ai_training.label,
            type: "line",
            xAxisIndex: 0,
            yAxisIndex: 0,
            smooth: 0.22,
            showSymbol: showPointDots,
            symbol: "circle",
            symbolSize: 5,
            lineStyle: { color: TIER_META.ai_training.hex, width: 1.8, type: "dashed" },
            itemStyle: { color: TIER_META.ai_training.hex },
            data: lifecycleBuckets.map((b) => (b.trafficCollected ? b.training : null)),
          }
        );
      } else {
        lineSeries.push({
          name: "站点爬虫 (左轴)",
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 0,
          smooth: 0.22,
          showSymbol: showPointDots,
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { color: "#2563eb", width: 2.5 },
          itemStyle: { color: "#2563eb", borderColor: "#ffffff", borderWidth: 1.5 },
          areaStyle: {
            color: {
              type: "linear",
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: "rgba(37, 99, 235, 0.14)" },
                { offset: 1, color: "rgba(37, 99, 235, 0.01)" },
              ],
            },
          },
          data: lifecycleBuckets.map((b) => (b.trafficCollected ? b.bot : null)),
        });
      }
    }

    if (showHumanLine) {
      lineSeries.push({
        name: "个人访问 (左轴)",
        type: "line",
        xAxisIndex: 0,
        yAxisIndex: 0,
        smooth: 0.22,
        showSymbol: showPointDots,
        symbol: "circle",
        symbolSize: 6,
        lineStyle: { color: "#10b981", width: 2.3 },
        itemStyle: { color: "#10b981", borderColor: "#ffffff", borderWidth: 1.5 },
        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: "rgba(16, 185, 129, 0.14)" },
              { offset: 1, color: "rgba(16, 185, 129, 0.01)" },
            ],
          },
        },
        data: lifecycleBuckets.map((b) => (b.trafficCollected ? b.human : null)),
      });
    }

    // 右轴服务数据曲线（支持一键开关及按量纲分维度展示）
    if (showServiceAxis) {
      if (serviceMetricMode === "ttfb") {
        const anomalyPoints = lifecycleBuckets
          .map((b, idx) => {
            if (b.error4xx5xx === 0 && b.liveCheckFailed === 0) return null;
            return {
              name: b.key,
              coord: [idx, b.avgTtfbMs ?? 0] as [number, number],
              value:
                b.liveCheckFailed > 0
                  ? `巡检异常 ${b.liveCheckFailed}`
                  : `4xx/5xx ${b.error4xx5xx}`,
              symbol: "triangle",
              symbolSize: 11,
              itemStyle: { color: "#dc2626", borderColor: "#ffffff", borderWidth: 1.5 },
              label: { show: false },
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        lineSeries.push({
          name: "服务响应 TTFB (ms·右轴)",
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 1,
          smooth: 0.22,
          showSymbol: showPointDots,
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { color: "#d97706", width: 2.2 },
          itemStyle: { color: "#d97706", borderColor: "#ffffff", borderWidth: 1.5 },
          data: lifecycleBuckets.map((b) => b.avgTtfbMs),
          ...(anomalyPoints.length > 0 ? { markPoint: { data: anomalyPoints } } : {}),
        });
      } else if (serviceMetricMode === "health") {
        lineSeries.push(
          {
            name: "HTTP 成功率 (%·右轴)",
            type: "line",
            xAxisIndex: 0,
            yAxisIndex: 1,
            smooth: 0.2,
            showSymbol: showPointDots,
            symbol: "circle",
            symbolSize: 5,
            lineStyle: { color: "#059669", width: 2.1 },
            itemStyle: { color: "#059669" },
            data: lifecycleBuckets.map((b) => b.httpSuccessRate),
          },
          {
            name: "八层 SEO/GEO 健康分 (右轴)",
            type: "line",
            xAxisIndex: 0,
            yAxisIndex: 1,
            smooth: 0.2,
            connectNulls: true,
            showSymbol: true,
            symbol: "circle",
            symbolSize: 6,
            lineStyle: { color: "#7c3aed", width: 2.2 },
            itemStyle: { color: "#7c3aed", borderColor: "#ffffff", borderWidth: 1.5 },
            data: lifecycleBuckets.map((b) => b.seoScore),
          }
        );
        if (lifecycleBuckets.some((b) => b.liveCheckTotal > 0)) {
          lineSeries.push({
            name: "线上巡检通过率 (%·右轴)",
            type: "line",
            xAxisIndex: 0,
            yAxisIndex: 1,
            smooth: 0.2,
            connectNulls: true,
            showSymbol: true,
            symbol: "diamond",
            symbolSize: 7,
            lineStyle: { color: "#0284c7", width: 1.8, type: "dashed" },
            itemStyle: { color: "#0284c7" },
            data: lifecycleBuckets.map((b) => b.liveCheckPassRate),
          });
        }
      } else {
        lineSeries.push(
          {
            name: "站点页面规模 (右轴)",
            type: "line",
            xAxisIndex: 0,
            yAxisIndex: 1,
            smooth: 0.15,
            connectNulls: true,
            showSymbol: true,
            symbol: "circle",
            symbolSize: 5,
            lineStyle: { color: "#6366f1", width: 2.1 },
            itemStyle: { color: "#6366f1" },
            data: lifecycleBuckets.map((b) => b.pagesCount),
          },
          {
            name: "有效询盘 (右轴)",
            type: "line",
            xAxisIndex: 0,
            yAxisIndex: 1,
            smooth: 0.2,
            showSymbol: showPointDots || lifecycleBuckets.some((b) => b.inquiriesCount > 0),
            symbol: "circle",
            symbolSize: 6,
            lineStyle: { color: "#059669", width: 2.2 },
            itemStyle: { color: "#059669", borderColor: "#ffffff", borderWidth: 1.5 },
            data: lifecycleBuckets.map((b) => b.inquiriesCount),
          }
        );
      }
    }

    // 图内顶部事件挂标（锚定在单画布顶端竖虚线顶点，不遮挡任何曲线且点击直接弹出信息弹窗）
    const eventPinData = lifecycleBuckets
      .map((b, idx) => {
        if (b.events.length === 0) return null;
        const primary = b.primaryCategory ?? "release";
        const isSelected = selectedBucketKey === b.key;
        const color = HISTORY_CATEGORY_HEX[primary];
        const isBotFirstVisit =
          b.events.length === 1 &&
          b.events[0].source === "crawler" &&
          Boolean(b.events[0].version?.includes("首访"));
        const singleBadgeGlyph = isBotFirstVisit
          ? "爬"
          : primary === "release"
            ? "发"
            : primary === "content"
              ? "文"
              : primary === "ops"
                ? "检"
                : primary === "seo"
                  ? "S"
                  : "流";
        return {
          name: b.key,
          value: [idx, 105] as [number, number],
          symbol: primary === "release" ? "diamond" : "circle",
          symbolSize: isSelected
            ? b.events.length > 1
              ? 24
              : 20
            : b.events.length > 1
              ? 21
              : 17,
          itemStyle: {
            color,
            borderColor: isSelected ? "#0f172a" : "#ffffff",
            borderWidth: isSelected ? 2.4 : 2,
            shadowBlur: isSelected ? 9 : 4,
            shadowColor: "rgba(15, 23, 42, 0.24)",
          },
          label: {
            show: true,
            formatter: b.events.length > 1 ? String(b.events.length) : singleBadgeGlyph,
            color: "#ffffff",
            fontSize: 10,
            fontWeight: 700,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const eventPinSeries: ScatterSeriesOption = {
      name: "事件挂标",
      type: "scatter",
      xAxisIndex: 0,
      yAxisIndex: 2,
      clip: false,
      z: 9,
      cursor: "pointer",
      data: eventPinData,
      ...(eventGuideLines.length > 0
        ? {
            markLine: {
              silent: true,
              symbol: ["none", "none"],
              label: { show: false },
              data: eventGuideLines,
            },
          }
        : {}),
    };

    const rightYAxis =
      serviceMetricMode === "ttfb"
        ? {
            type: "value" as const,
            show: showServiceAxis,
            name: "TTFB (ms·右轴)",
            nameLocation: "end" as const,
            nameGap: 34,
            nameTextStyle: {
              color: "#92400e",
              fontSize: 11,
              fontWeight: 600,
              align: "right" as const,
              padding: [0, -56, 0, 0],
            },
            min: 0,
            splitLine: { show: false },
            axisLabel: { color: "#92400e", fontSize: 11, formatter: "{value}ms" },
          }
        : serviceMetricMode === "health"
          ? {
              type: "value" as const,
              show: showServiceAxis,
              name: "健康 / 成功率 (%·右轴)",
              nameLocation: "end" as const,
              nameGap: 34,
              nameTextStyle: {
                color: "#5b21b6",
                fontSize: 11,
                fontWeight: 600,
                align: "right" as const,
                padding: [0, -56, 0, 0],
              },
              min: 0,
              max: 100,
              interval: 25,
              splitLine: { show: false },
              axisLabel: { color: "#5b21b6", fontSize: 11, formatter: "{value}%" },
            }
          : {
              type: "value" as const,
              show: showServiceAxis,
              name: "询盘 / 页面数 (右轴)",
              nameLocation: "end" as const,
              nameGap: 34,
              nameTextStyle: {
                color: "#4338ca",
                fontSize: 11,
                fontWeight: 600,
                align: "right" as const,
                padding: [0, -56, 0, 0],
              },
              minInterval: 1,
              splitLine: { show: false },
              axisLabel: { color: "#4338ca", fontSize: 11 },
            };

    const lineLegendNames = lineSeries
      .map((s) => (typeof s.name === "string" ? s.name : ""))
      .filter(Boolean);

    return {
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "rgba(15, 23, 42, 0.96)",
        borderColor: "rgba(148, 163, 184, 0.25)",
        borderWidth: 1,
        padding: [10, 12],
        textStyle: { color: "#f8fafc", fontSize: 12 },
        formatter: (rawParams: unknown) => {
          const list = Array.isArray(rawParams) ? (rawParams as ChartTooltipParam[]) : [];
          const firstParam = list[0];
          const idx =
            typeof firstParam?.axisValueIndex === "number"
              ? firstParam.axisValueIndex
              : firstParam?.dataIndex;
          if (idx === undefined || !lifecycleBuckets[idx]) return "";
          const b = lifecycleBuckets[idx];

          const headerMeta =
            b.daysCount > 1 ? `汇总 ${b.daysCount} 天` : "UTC 自然日";
          const trafficRows = b.trafficCollected
            ? [
                `<div style="display:flex;justify-content:space-between;gap:14px;line-height:1.65"><span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#2563eb;margin-right:6px"></span>站点爬虫</span><strong>${formatCount(b.bot)} 次</strong></div>`,
                `<div style="display:flex;justify-content:space-between;gap:14px;font-size:11px;color:#cbd5e1;padding-left:14px;line-height:1.5"><span>搜索/AI · 实时 · 训练</span><span>${formatCount(b.search)} / ${formatCount(b.live)} / ${formatCount(b.training)}</span></div>`,
                `<div style="display:flex;justify-content:space-between;gap:14px;line-height:1.65"><span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#10b981;margin-right:6px"></span>个人访问（真人）</span><strong>${formatCount(b.human)} 次</strong></div>`,
              ].join("")
            : `<div style="color:#94a3b8;font-size:11.5px;line-height:1.6">爬虫/个人访问：当日尚未采集</div>`;

          const serviceLines: string[] = [];
          serviceLines.push(
            `TTFB ${b.avgTtfbMs !== null ? `${b.avgTtfbMs}ms` : "—"} · HTTP 成功率 ${b.httpSuccessRate !== null ? `${b.httpSuccessRate}%` : "—"}`
          );
          if (b.error4xx5xx > 0) {
            serviceLines.push(
              `<span style="color:#fca5a5">异常响应：4xx ${b.status4xx} / 5xx ${b.status5xx}</span>`
            );
          }
          const healthParts: string[] = [];
          if (b.seoScore !== null) healthParts.push(`八层体检 ${b.seoScore} 分`);
          if (b.pagesCount !== null) healthParts.push(`页面 ${b.pagesCount} 页`);
          if (b.liveCheckTotal > 0) {
            healthParts.push(
              b.liveCheckFailed > 0
                ? `<span style="color:#fca5a5">线上巡检 ${b.liveCheckPassed}/${b.liveCheckTotal}</span>`
                : `线上巡检 ${b.liveCheckPassed}/${b.liveCheckTotal}`
            );
          }
          if (b.inquiriesCount > 0) {
            healthParts.push(
              `询盘 ${b.inquiriesCount} 条${b.aiInquiriesCount > 0 ? `（AI ${b.aiInquiriesCount}）` : ""}`
            );
          }
          if (healthParts.length > 0) {
            serviceLines.push(healthParts.join(" · "));
          }

          const visibleEvents = b.allEvents.slice(0, 4);
          const eventsBlock =
            visibleEvents.length > 0
              ? `<div style="margin-top:7px;padding-top:6px;border-top:1px solid rgba(148,163,184,0.22)">
                  <div style="font-size:11px;color:#93c5fd;font-weight:600;margin-bottom:4px">事件记录（共 ${b.allEvents.length} 条 · 点击弹出详情）</div>
                  ${visibleEvents
                    .map((ev) => {
                      const dotColor = HISTORY_CATEGORY_HEX[ev.category];
                      const short = HISTORY_CATEGORY_META[ev.category].short;
                      return `<div style="font-size:11.5px;line-height:1.5;max-width:296px;white-space:normal;color:#e2e8f0"><span style="display:inline-block;width:7px;height:7px;border-radius:99px;background:${dotColor};margin-right:6px"></span>[${escapeTooltipHtml(short)}] ${escapeTooltipHtml(ev.title)}</div>`;
                    })
                    .join("")}
                  ${b.allEvents.length > 4 ? `<div style="font-size:11px;color:#94a3b8;margin-top:2px">+ 其余 ${b.allEvents.length - 4} 条事件，点击弹出完整详情</div>` : ""}
                </div>`
              : `<div style="margin-top:6px;font-size:11px;color:#94a3b8">点击节点可打开当日运行信息弹窗</div>`;

          return [
            `<div style="display:flex;justify-content:space-between;gap:14px;border-bottom:1px solid rgba(148,163,184,0.22);padding-bottom:5px;margin-bottom:6px;font-weight:700"><span>${escapeTooltipHtml(b.fullLabel)}</span><span style="color:#94a3b8;font-weight:500">${headerMeta}</span></div>`,
            trafficRows,
            `<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(148,163,184,0.22);font-size:11.5px;color:#fde68a;line-height:1.55">${serviceLines.join("<br/>")}</div>`,
            eventsBlock,
          ].join("");
        },
      },
      axisPointer: {
        lineStyle: { color: "#94a3b8", width: 1, type: "dashed" },
      },
      legend: {
        type: "scroll",
        top: 4,
        left: 10,
        right: 10,
        data: lineLegendNames,
        icon: "roundRect",
        itemWidth: 10,
        itemHeight: 10,
        itemGap: 16,
        textStyle: { color: "#475569", fontSize: 12 },
      },
      grid: {
        left: 58,
        right: showServiceAxis ? 74 : 24,
        top: 90,
        bottom: 72,
      },
      xAxis: {
        type: "category",
        boundaryGap: lifecycleBuckets.length <= 1,
        data: labels,
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisLabel: { color: "#64748b", fontSize: 11, margin: 10 },
      },
      yAxis: [
        {
          type: "value",
          name: "访问 / 爬虫 (次·左轴)",
          nameLocation: "end",
          nameGap: 34,
          nameTextStyle: {
            color: "#334155",
            fontSize: 11,
            fontWeight: 600,
            align: "left",
            padding: [0, 0, 0, -46],
          },
          minInterval: 1,
          splitLine: { lineStyle: { color: "#f1f5f9", type: "dashed" } },
          axisLabel: { color: "#64748b", fontSize: 11 },
        },
        rightYAxis,
        {
          type: "value",
          min: 0,
          max: 100,
          show: false,
        },
      ],
      ...(lifecycleBuckets.length >= 2
        ? {
            dataZoom: [
              {
                type: "inside" as const,
                xAxisIndex: 0,
                filterMode: "none" as const,
              },
              {
                type: "slider" as const,
                xAxisIndex: 0,
                height: 24,
                bottom: 10,
                borderColor: "#e2e8f0",
                backgroundColor: "#f8fafc",
                fillerColor: "rgba(37, 99, 235, 0.12)",
                handleStyle: { color: "#2563eb", borderColor: "#ffffff" },
                textStyle: { color: "#64748b", fontSize: 10.5 },
                filterMode: "none" as const,
              },
            ],
          }
        : {}),
      series: [...lineSeries, eventPinSeries],
    };
  }, [
    lifecycleBuckets,
    selectedBucketKey,
    serviceMetricMode,
    showBotLine,
    showHumanLine,
    showServiceAxis,
    splitBots,
  ]);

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
      width: 152,
      render: (val: string) => <span className="sf-an-mono-time">{val}</span>,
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
        row.allEvents.length > 0 ? (
          <Space size={4} wrap>
            {row.allEvents.slice(0, 2).map((ev) => (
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
            {row.allEvents.length > 2 ? (
              <Button
                size="small"
                type="text"
                onClick={() => setSelectedBucketKey(row.key)}
              >
                +{row.allEvents.length - 2} 条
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

  const windowScope =
    rangePreset === "all"
      ? `全生命周期（${data.lifecycleTimeline.totalDays} 天）`
      : rangePreset === "7d"
        ? "近 7 天"
        : rangePreset === "30d"
          ? "近 30 天"
          : "近 90 天";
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
  const periodAvgTtfb = (() => {
    const withTtfb = lifecycleBuckets.filter((b) => b.avgTtfbMs !== null && b.avgTtfbMs > 0);
    if (withTtfb.length === 0) return traffic.avgTtfbMs;
    return Math.round(
      withTtfb.reduce((sum, b) => sum + (b.avgTtfbMs ?? 0), 0) / withTtfb.length
    );
  })();
  const periodEventsCount = lifecycleBuckets.reduce((sum, b) => sum + b.allEvents.length, 0);
  const periodArticleOrReleaseCount = lifecycleBuckets.reduce(
    (sum, b) =>
      sum +
      b.allEvents.filter((ev) => ev.category === "release" || ev.category === "content").length,
    0
  );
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
        data.zeroCrawlPageTotal > 0 || structure.orphanPages.length > 0 ? "warn" : "ok",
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
      `【${siteDisplayName} · 站点状态简报（${windowScope} · 更新于 ${formatShortTime(data.generatedAt)}）】`,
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
    <div className="sf-maint-stack sf-an-dashboard-root sf-an-v2-root">
      {contextHolder}

      {error ? (
        <Alert
          type="warning"
          showIcon
          message="刷新时发生异常，下方展示最近一次成功加载的数据快照"
          description={error}
        />
      ) : null}

      {/* ==================== 紧凑顶部站点身份与快捷操作栏 ==================== */}
      <header className="sf-an-v3-topbar" aria-label="站点身份与快捷操作">
        <div className="sf-an-v2-site-id">
          <div className="sf-an-v2-title-row">
            <h2>{siteDisplayName}</h2>
            <span className={`sf-an-v2-live-pill is-${liveBadge.tone}`}>
              <span className="sf-an-v2-pulse-dot" aria-hidden="true" />
              <span>{liveBadge.text}</span>
            </span>
            {history.currentVersionLabel ? (
              <span className="mono-chip">当前线上 {history.currentVersionLabel}</span>
            ) : null}
          </div>
          <div className="sf-an-v2-meta-row">
            {site?.domain ? <span className="mono-chip">{site.domain}</span> : null}
            <span>生命周期起点 {data.lifecycleTimeline.originDate}</span>
            <span aria-hidden="true">·</span>
            <span>累计 {history.totalEvents} 条事件</span>
            <span aria-hidden="true">·</span>
            <span>更新于 {formatShortTime(data.generatedAt)}</span>
          </div>
        </div>

        <div className="sf-an-header-actions">
          <Segmented
            size="middle"
            value={demoMode ? "demo" : "real"}
            options={[
              { label: "真实数据", value: "real" },
              { label: "模拟演示", value: "demo" },
            ]}
            onChange={(val) => handleDemoModeChange(val === "demo")}
          />
          <Button
            icon={<History size={14} strokeWidth={2} />}
            onClick={() =>
              historySectionRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              })
            }
          >
            历史进程 ({history.totalEvents})
          </Button>
          <Button
            icon={<RefreshCw size={14} strokeWidth={2} />}
            loading={loading}
            disabled={probing}
            onClick={() => void onReload()}
          >
            刷新
          </Button>
          <Tooltip title="模拟 8 类搜索与 AI 爬虫巡查本站并重新计算八层体检分（探针请求会单独标注）">
            <Button
              type="primary"
              icon={<Zap size={14} strokeWidth={2.2} />}
              loading={probing}
              onClick={() => void handleRunProbe()}
            >
              探针体检
            </Button>
          </Tooltip>
        </div>
      </header>

      {demoMode ? (
        <div className="sf-an-v3-demo-banner" role="status">
          <div className="sf-an-v3-demo-banner-copy">
            <Tag color="processing" style={{ marginInlineEnd: 0, fontWeight: 600 }}>
              演示数据预览
            </Tag>
            <span>
              当前展示 120 天全生命周期模拟样本（覆盖爬虫/真人、服务 TTFB 与 5xx 异常、版本发版/回滚、多篇发文、同日多事件聚合、巡检恢复与 AI 询盘归因），不修改站点真实数据。
            </span>
          </div>
          <Button size="small" onClick={() => handleDemoModeChange(false)}>
            切回真实数据
          </Button>
        </div>
      ) : null}

      {/* ==================== 第一板块：站点全生命周期综合折线图（爬虫 + 服务 + 文章/更新事件） ==================== */}
      <section className="sf-an-v3-lifecycle-section" aria-label="站点全生命周期综合折线图">
        <Card className="panel-card sf-an-editorial-card sf-an-v3-lifecycle-card">
          <div className="sf-an-card-head sf-an-v3-card-head">
            <div className="sf-an-v3-head-copy">
              <div className="sf-an-card-title sf-an-v3-title-line">
                <BarChart3 size={17} strokeWidth={2.2} color="#2563eb" />
                <h3>站点全生命周期综合折线图</h3>
                <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                  {data.lifecycleTimeline.originDate} → {data.lifecycleTimeline.endDate} · 共{" "}
                  {data.lifecycleTimeline.totalDays} 天
                </Tag>
              </div>
              <div className="sf-an-card-sub">
                同一时间轴联动呈现爬虫抓取、个人访问、服务运行指标，以及文章发布、网站更新、SEO 变更与巡检事件
              </div>
            </div>

            <div className="sf-an-v3-head-controls">
              <Segmented
                size="small"
                value={rangePreset}
                options={[
                  { label: "全周期", value: "all" },
                  { label: "7天", value: "7d" },
                  { label: "30天", value: "30d" },
                  { label: "90天", value: "90d" },
                ]}
                onChange={(val) => handleRangePresetChange(val as LifecycleRangePreset)}
              />
              <Segmented
                size="small"
                value={granularityMode}
                options={[
                  { label: "自动", value: "auto" },
                  { label: "日", value: "day" },
                  { label: "周", value: "week" },
                  { label: "月", value: "month" },
                ]}
                onChange={(val) => {
                  setGranularityMode(val as LifecycleGranularityMode);
                  setSelectedBucketKey(null);
                }}
              />
              <Button
                size="small"
                type={showChartTable ? "primary" : "default"}
                ghost={showChartTable}
                icon={<TableIcon size={13} strokeWidth={2} />}
                onClick={() => setShowChartTable((prev) => !prev)}
              >
                {showChartTable ? "折线图" : "数据表"}
              </Button>
            </div>
          </div>

          {/* 整合式图层与事件筛选控制区（两行紧凑一体，消除多余碎片条） */}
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
                  onClick={() => setShowBotLine((prev) => !prev)}
                >
                  站点爬虫
                </Button>
                {showBotLine ? (
                  <Button
                    size="small"
                    type={splitBots ? "primary" : "default"}
                    ghost={splitBots}
                    onClick={() => setSplitBots((prev) => !prev)}
                  >
                    {splitBots ? "已细分3通道" : "细分通道"}
                  </Button>
                ) : null}
                <Button
                  size="small"
                  type={showHumanLine ? "primary" : "default"}
                  ghost={showHumanLine}
                  onClick={() => setShowHumanLine((prev) => !prev)}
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
                  onClick={() => setShowServiceAxis((prev) => !prev)}
                >
                  {showServiceAxis ? "已显示" : "已隐藏"}
                </Button>
                {showServiceAxis ? (
                  <Segmented
                    size="small"
                    value={serviceMetricMode}
                    options={[
                      { label: "TTFB 耗时 & 异常", value: "ttfb" },
                      { label: "可用率 & 健康分", value: "health" },
                      { label: "询盘 & 页面规模", value: "growth" },
                    ]}
                    onChange={(val) => setServiceMetricMode(val as ServiceMetricMode)}
                  />
                ) : null}
              </div>
            </div>

            <div className="sf-an-v3-deck-row is-events" role="group" aria-label="图内事件挂标分类筛选">
              <div className="sf-an-v3-event-legend">
                <span className="sf-an-v3-group-label">
                  <GitCommitHorizontal size={13} strokeWidth={2.1} color="#4f46e5" />
                  图内事件挂标
                </span>
                {(Object.keys(HISTORY_CATEGORY_META) as HistoryCategoryFilter[]).map((cat) => {
                  const isSelected = eventTrackFilter === cat;
                  const dotColor = cat === "all" ? "#334155" : HISTORY_CATEGORY_HEX[cat];
                  return (
                    <button
                      key={cat}
                      type="button"
                      className={`sf-an-v3-ev-pill ${isSelected ? "is-active" : ""}`}
                      aria-pressed={isSelected}
                      onClick={() => setEventTrackFilter(cat)}
                    >
                      <span
                        className="sf-an-v3-ev-dot"
                        style={{ background: dotColor }}
                        aria-hidden="true"
                      />
                      <span>
                        {cat === "all"
                          ? `全部 (${historyViewData.counts.all})`
                          : `${HISTORY_CATEGORY_META[cat].short} (${historyViewData.counts[cat]})`}
                      </span>
                    </button>
                  );
                })}
              </div>

              <span className="sf-an-v3-day1-hint">
                <CalendarRange size={12} strokeWidth={2} />
                {lifecycleBuckets.length === 1
                  ? "上线第 1 天 · 随后续每日访问与更新自动延伸曲线"
                  : "点击图内顶部事件徽标或曲线节点，直接弹出完整信息弹窗"}
              </span>
            </div>
          </div>

          {/* 统一单画布 ECharts 全生命周期折线图 / 无障碍语义数据表 */}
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
                height={428}
                ariaLabel={`${windowScope}站点全生命周期爬虫、服务运行与文章/网站更新及爬虫首访事件综合折线图`}
                onChartClick={handleLifecycleChartClick}
              />
            </div>
          )}

          {/* 第一板块底部 4 项周期综合摘要 */}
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
              <span>服务平均响应 TTFB</span>
              <strong>{periodAvgTtfb > 0 ? `${periodAvgTtfb} ms` : "待测"}</strong>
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
              <span>视野内事件 / 发文与更新</span>
              <strong>
                {formatCount(periodEventsCount)} 条（更新/发文 {formatCount(periodArticleOrReleaseCount)}）
              </strong>
            </div>
          </div>
        </Card>
      </section>

      {/* ==================== 第二板块：站点核心状态体征带 + 五大数据源透明核验 ==================== */}
      <section className="sf-an-v2-hero sf-an-v3-status-strip-card" aria-label="站点核心状态体征与数据源核验">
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
                <strong>{periodAvgTtfb > 0 ? `${periodAvgTtfb}ms` : "待测"}</strong>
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
                color={traffic.collected ? "green" : "default"}
                style={{ marginInlineEnd: 0, fontSize: 11 }}
              >
                {traffic.collected ? "已采集" : "未采集"}
              </Tag>
            </div>
            <div className="sf-an-v2-vital-val">
              <strong className={traffic.collected ? "is-emerald" : "is-muted"}>
                {traffic.collected ? formatCount(periodHumanSum) : "未采集"}
              </strong>
              <span>{traffic.collected ? "次疑似真人" : "尚无访问记录"}</span>
            </div>
            <div className="sf-an-v2-vital-sub">
              <span>
                站点爬虫{" "}
                <strong>
                  {traffic.collected ? `${formatCount(periodBotSum)} 次` : "—"}
                </strong>
              </span>
              {traffic.collected ? (
                <>
                  <span>·</span>
                  <span>搜索/AI {formatCount(traffic.totals.search)}</span>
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

        {/* 数据源透明核验微带 */}
        <div className="sf-an-v2-source-bar" aria-label="五大真实数据源接入状态">
          <div className="sf-an-v2-source-left">
            <span className="sf-an-source-title">数据源核验</span>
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
          <Tooltip title="个人访问与站点爬虫按 User-Agent 分流统计（探针请求单独标注）；未接入或未配置的数据源如实显示，绝不伪造为 0。">
            <span className="sf-an-kpi-def" tabIndex={0}>
              <Info size={12} strokeWidth={2.2} />
              UTC 口径说明
            </span>
          </Tooltip>
        </div>
      </section>

      {/* ==================== 第三板块：近 48h 实时访问记录流水 + 活跃爬虫排行 ==================== */}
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

      {/* ==================== 核心区域 3：站点从发布到现在的所有历史进程 ==================== */}
      <section
        ref={historySectionRef}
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

      {/* ==================== 区域 4：八层健康快览 + 真实待办 ==================== */}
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
                <span>当前触发待办（真实信号）</span>
              </div>
              <div className="sf-an-card-sub">
                仅由真实体检、巡检与遥测触发，按严重程度排序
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
                  {item.ctaLabel && item.targetTab ? (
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

      {/* ==================== 区域 5：深度拆解与治理工具（按需切换，保持首屏精炼） ==================== */}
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
                          从未有访问记录的页面（共 {data.zeroCrawlPageTotal} 页）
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
                      {isAdmin && botPolicy.lastRobotsSnapshot ? (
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

                  {!isAdmin ? (
                    <Alert
                      type="info"
                      showIcon
                      message="租户只读模式：爬虫分流开关由系统管理员统一管理"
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
                        disabled={!isAdmin || Boolean(updatingPolicyKey)}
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
                        disabled={!isAdmin || Boolean(updatingPolicyKey)}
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
                        disabled={!isAdmin || Boolean(updatingPolicyKey)}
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
                        disabled={!isAdmin || Boolean(updatingPolicyKey)}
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
                color={selectedLifecycleBucket.allEvents.length > 0 ? "geekblue" : "default"}
                style={{ marginInlineEnd: 0 }}
              >
                {selectedLifecycleBucket.allEvents.length > 0
                  ? `${selectedLifecycleBucket.allEvents.length} 条记录事件`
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
                    ? `当日询盘 ${selectedLifecycleBucket.inquiriesCount} 条（AI ${selectedLifecycleBucket.aiInquiriesCount}）`
                    : "当日无新增询盘"}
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
                当日/周期事件详情（共 {selectedLifecycleBucket.allEvents.length} 条）
              </div>
              {selectedLifecycleBucket.allEvents.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="该时段无爬虫首访、文章发布、网站更新或巡检事件记录"
                />
              ) : (
                <div className="sf-an-v3-node-event-list">
                  {selectedLifecycleBucket.allEvents.map((ev) => {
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
