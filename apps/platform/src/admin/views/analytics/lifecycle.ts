/** @file 统一折线、表格和指标带的 UTC 聚合及筛选口径。 */
import type { SiteHistoryCategory, SiteHistoryEvent, SiteLifecycleDayPoint, SiteLifecycleTimeline } from "@siteforge/contracts";

export interface LifecycleChartBucket {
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

export const PERIOD_DAYS = [7, 14, 30, 90] as const;
export type LifecycleRangePreset = "all" | `${typeof PERIOD_DAYS[number]}d`;

/** 把大屏的滚动口径转换为折线图时间预设，存量指标打开完整生命周期。 */
export function periodPreset(days?: number): LifecycleRangePreset {
  const period = PERIOD_DAYS.find(value => value === days);
  return period ? `${period}d` : "all";
}

/** 仅滚动范围受天数限制，全周期保留所有历史数据。 */
export function periodLength(preset: LifecycleRangePreset) {
  return preset === "all" ? undefined : Number.parseInt(preset, 10);
}
export type LifecycleGranularityMode = "auto" | "day" | "week" | "month";
export type OverviewPeriod = "day" | "week";
export type ServiceMetricMode = "ttfb" | "health" | "growth";
export type HistoryCategoryFilter = "all" | SiteHistoryCategory;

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

/** 指标只使用服务端统计日当天，或当周周一至当天的记录，与下方折线图的筛选范围独立。 */
export function buildOverviewPeriod(timeline: SiteLifecycleTimeline, period: OverviewPeriod, hasInquiryStore: boolean) {
  const { endDate } = timeline;
  const startDate = period === "day" ? endDate : getUtcWeekMonday(endDate);
  const daily = timeline.daily.filter(day => day.date >= startDate && day.date <= endDate);
  const collected = daily.filter(day => day.trafficCollected);
  return {
    startDate, endDate,
    bot: collected.length ? collected.reduce((sum, day) => sum + day.botHits, 0) : null,
    human: collected.length ? collected.reduce((sum, day) => sum + day.humanHits, 0) : null,
    inquiries: hasInquiryStore && daily.length ? daily.reduce((sum, day) => sum + day.inquiriesCount, 0) : null,
  };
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
export function aggregateLifecycleBuckets(params: {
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
  const sliceSize = periodLength(rangePreset) ?? daily.length;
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

/** 将日期字符串裁剪为紧凑的 MM-DD 坐标轴标签。 */
export function shortDateLabel(dateStr: string): string {
  const parts = dateStr.split("-");
  if (parts.length === 3) return `${parts[1]}-${parts[2]}`;
  return dateStr;
}

/** 将 YYYY-MM 月份键格式化为可读中文月份标签。 */
export function formatMonthHeading(monthKey: string): string {
  const parts = monthKey.split("-");
  if (parts.length === 2) return `${parts[0]} 年 ${parts[1]} 月`;
  return monthKey;
}

/** 分类数只统计当前时间段，切换挂标类别时不改变其他类别的基数。 */
export function summarizeEvents(buckets: readonly LifecycleChartBucket[]) {
  const counts: Record<HistoryCategoryFilter, number> = {
    all: 0, release: 0, seo: 0, content: 0, traffic: 0, ops: 0,
  };
  for (const bucket of buckets) {
    counts.all += bucket.allEvents.length;
    for (const item of bucket.allEvents) counts[item.category]++;
  }
  return counts;
}

/** 有响应采样时优先查看速度，无访问记录时优先展示已留存的体检或页面快照。 */
export function defaultServiceMetric(buckets: readonly LifecycleChartBucket[]): ServiceMetricMode {
  if (buckets.some(bucket => bucket.avgTtfbMs !== null)) return "ttfb";
  if (buckets.some(bucket => bucket.seoScore !== null || bucket.liveCheckTotal > 0)) return "health";
  return buckets.some(bucket => bucket.pagesCount !== null || bucket.inquiriesCount > 0) ? "growth" : "ttfb";
}

/** 区间响应耗时按真实请求数加权，保持切换日、周、月时汇总值一致。 */
export function periodResponseTime(days: readonly SiteLifecycleDayPoint[], start?: string) {
  let weighted = 0, visits = 0, sum = 0, samples = 0;
  for (const day of days) {
    if ((start && day.date < start) || day.avgTtfbMs === null || day.avgTtfbMs <= 0) continue;
    weighted += day.totalHits * day.avgTtfbMs;
    visits += day.totalHits;
    sum += day.avgTtfbMs;
    samples++;
  }
  return visits ? Math.round(weighted / visits) : samples ? Math.round(sum / samples) : null;
}
