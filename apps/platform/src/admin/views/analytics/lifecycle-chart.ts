import type { BotTier, SiteHistoryCategory } from "@siteforge/contracts";
import type { LineSeriesOption, ScatterSeriesOption } from "echarts/charts";
import type { DashboardChartOption } from "../../components/EChartPanel";
import { shortDateLabel, type HistoryCategoryFilter, type LifecycleChartBucket, type ServiceMetricMode } from "./lifecycle";
import type { OverviewMetric } from "./AnalyticsOverview";

interface ChartTooltipParam {
  dataIndex?: number;
  axisValueIndex?: number;
  seriesType?: string;
  value?: unknown;
}

export const HISTORY_CATEGORY_HEX: Record<SiteHistoryCategory, string> = {
  release: "#2563eb",
  content: "#10b981",
  seo: "#7c3aed",
  ops: "#ea580c",
  traffic: "#0284c7",
};

export const TIER_META: Record<BotTier, { label: string; color: string; hex: string }> = {
  search_citation: { label: "搜索与 AI 引用爬虫", color: "geekblue", hex: "#4f46e5" },
  openai_live_ads: { label: "ChatGPT 实时/广告爬虫", color: "cyan", hex: "#0ea5e9" },
  ai_training: { label: "AI 训练爬虫", color: "orange", hex: "#f59e0b" },
  human: { label: "个人访问（疑似真人）", color: "green", hex: "#10b981" },
};

export const HISTORY_CATEGORY_META: Record<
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

/** 千分位格式化计数，保持数字列对齐易读。 */
export function formatCount(value: number): string {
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

interface ChartLayers {
  lifecycleBuckets: LifecycleChartBucket[];
  showBotLine: boolean;
  showHumanLine: boolean;
  splitBots: boolean;
  showServiceAxis: boolean;
  serviceMetricMode: ServiceMetricMode;
  focus: OverviewMetric | null;
  hasInquiryStore: boolean;
}

/** 将流量、右轴指标与事件挂标映射到同一日期索引，保留缺测区间。 */
export function buildLifecycleChart({
  lifecycleBuckets, showBotLine, showHumanLine, splitBots, showServiceAxis, serviceMetricMode, focus, hasInquiryStore,
}: ChartLayers): DashboardChartOption {
  const showPointDots = lifecycleBuckets.length <= 180;
  const hasTraffic = lifecycleBuckets.some(bucket => bucket.trafficCollected);
  const leftAxisVisible = (showBotLine || showHumanLine) && hasTraffic;
  const onlyRightAxis = showServiceAxis && !leftAxisVisible;
  const labels = lifecycleBuckets.map((b) => b.label);

  const lineSeries: LineSeriesOption[] = [];

  if (showBotLine && hasTraffic) {
    if (splitBots) {
      lineSeries.push(
        {
          name: TIER_META.search_citation.label,
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 0,
          smooth: 0.14,
          showSymbol: showPointDots,
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { color: TIER_META.search_citation.hex, width: 2.2 },
          itemStyle: { color: TIER_META.search_citation.hex },
          data: lifecycleBuckets.map((b) => (b.trafficCollected ? b.search : null)),
        },
        {
          name: TIER_META.openai_live_ads.label,
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 0,
          smooth: 0.14,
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
          smooth: 0.14,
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
        name: "站点爬虫（次）",
        type: "line",
        xAxisIndex: 0,
        yAxisIndex: 0,
        smooth: 0.14,
        showSymbol: showPointDots,
        symbol: "circle",
        symbolSize: 7,
        lineStyle: { color: "#2563eb", width: 2.6 },
        itemStyle: { color: "#ffffff", borderColor: "#2563eb", borderWidth: 2 },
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

  if (showHumanLine && hasTraffic) {
    lineSeries.push({
      name: "个人访问（次）",
      type: "line",
      xAxisIndex: 0,
      yAxisIndex: 0,
      smooth: 0.14,
      showSymbol: showPointDots,
      symbol: "circle",
      symbolSize: 7,
      lineStyle: { color: "#10b981", width: 2.3 },
      itemStyle: { color: "#ffffff", borderColor: "#01ac7d", borderWidth: 2 },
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
        name: "服务响应 TTFB（ms）",
        type: "line",
        xAxisIndex: 0,
        yAxisIndex: 1,
        smooth: 0.14,
        showSymbol: showPointDots,
        symbol: "circle",
        symbolSize: 7,
        lineStyle: { color: "#ec8e09", width: 2.2 },
        itemStyle: { color: "#ffffff", borderColor: "#ec8e09", borderWidth: 2 },
        data: lifecycleBuckets.map((b) => b.avgTtfbMs),
        ...(anomalyPoints.length > 0 ? { markPoint: { data: anomalyPoints } } : {}),
      });
    } else if (serviceMetricMode === "health") {
      lineSeries.push(
        {
          name: "HTTP 成功率（%）",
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
          id: "health", name: "八层健康分",
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 1,
          smooth: 0.2,
          connectNulls: true,
          showSymbol: true,
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { color: "#7c3aed", width: 2.2 },
          itemStyle: { color: "#7c3aed", borderColor: "#ffffff", borderWidth: 1.5 },
          data: lifecycleBuckets.map((b) => b.seoScore),
        }
      );
      if (lifecycleBuckets.some((b) => b.liveCheckTotal > 0)) {
        lineSeries.push({
          name: "线上巡检通过率（%）",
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
          id: "pages", name: "站点页面（页）",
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
          id: "inquiries", name: "有效询盘（条）",
          type: "line",
          xAxisIndex: 0,
          yAxisIndex: 1,
          smooth: 0.2,
          showSymbol: showPointDots || lifecycleBuckets.some((b) => b.inquiriesCount > 0),
          symbol: "circle",
          symbolSize: 7,
          lineStyle: { color: "#059669", width: 2.2 },
          itemStyle: { color: "#059669", borderColor: "#ffffff", borderWidth: 1.5 },
          data: lifecycleBuckets.map((b) => hasInquiryStore ? b.inquiriesCount : null),
        }
      );
    }
  }
  const visibleLines = lineSeries.filter(series => {
    if (focus && series.yAxisIndex === 1 && focus !== series.id) return false;
    return series.data?.some(value => value !== null);
  });
  for (const series of visibleLines) {
    // 长区间的圆点随横轴可见刻度自适应，保留离散的体检与页面快照。
    if (!series.connectNulls && lifecycleBuckets.length > 32) series.showAllSymbol = false;
  }
  const hasRightAxis = visibleLines.some(line => line.yAxisIndex === 1);

  // 事件都可点击，文字标签按时间均匀留白，避免挤在同一个自然周。
  let lastLabel = -Infinity;
  const eventPinData = lifecycleBuckets.flatMap((bucket, index) => {
    if (!bucket.events.length) return [];
    const primary = bucket.primaryCategory ?? "release";
    const color = HISTORY_CATEGORY_HEX[primary];
    const multiple = bucket.events.length > 1;
    const count = bucket.events.length;
    const label = shortDateLabel(bucket.daysCount > 1 && multiple ? bucket.startDate : bucket.events[0].date) + " " +
      (multiple ? count + " 条事件" : HISTORY_CATEGORY_META[primary].short);
    const showLabel = index - lastLabel >= Math.max(1, Math.ceil(lifecycleBuckets.length / 6));
    if (showLabel) lastLabel = index;
    return [{
      name: bucket.key,
      value: [index, 100] as [number, number],
      symbol: "circle",
      symbolOffset: [0, -5],
      symbolSize: showLabel ? multiple ? 14 : 11 : 7,
      itemStyle: { color, opacity: 1, borderColor: "#fff", borderWidth: showLabel ? 1.6 : 1 },
      label: {
        show: showLabel, position: "top" as const,
        color, backgroundColor: color + "14", borderRadius: 5,
        padding: [4, 7], fontWeight: 600, fontSize: 12, formatter: label, distance: 5,
      },
    }];
  });
  const eventGuideLines = eventPinData.filter(pin => pin.label.show).map(pin => ({
    xAxis: pin.value[0],
    lineStyle: { color: pin.itemStyle.color + "70", type: "dashed" as const, width: 1.2 },
  }));
  const eventPinSeries: ScatterSeriesOption = {
    name: "事件挂标",
    type: "scatter",
    xAxisIndex: 0,
    yAxisIndex: 2,
    clip: false,
    z: 9,
    cursor: "pointer",
    data: eventPinData,
    labelLayout: { hideOverlap: true },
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

  const rightYAxis = {
    type: "value" as const,
    show: hasRightAxis,
    min: 0,
    ...(serviceMetricMode === "health" ? { max: 100, interval: 25 } : { minInterval: 1 }),
    splitLine: { show: onlyRightAxis, lineStyle: { color: "#dbe4f0", type: "dashed" as const } },
    axisLabel: {
      color: "#55667d", fontSize: 12,
      formatter: serviceMetricMode === "ttfb" ? "{value} ms" : "{value}",
    },
  };

  const lineLegendNames = visibleLines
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
        const position = firstParam?.seriesType === "scatter" && Array.isArray(firstParam.value)
          ? firstParam.value[0] : undefined;
        const idx = typeof position === "number" ? position : firstParam?.axisValueIndex ?? firstParam?.dataIndex;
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
          : `<div style="color:#94a3b8;font-size:11.5px;line-height:1.6">爬虫和个人访问在此期间尚未采集</div>`;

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

        const visibleEvents = b.events.slice(0, 4);
        const eventsBlock =
          visibleEvents.length > 0
            ? `<div style="margin-top:7px;padding-top:6px;border-top:1px solid rgba(148,163,184,0.22)">
                <div style="font-size:11px;color:#93c5fd;font-weight:600;margin-bottom:4px">事件记录（共 ${b.events.length} 条 · 点击弹出详情）</div>
                ${visibleEvents
                  .map((ev) => {
                    const dotColor = HISTORY_CATEGORY_HEX[ev.category];
                    const short = HISTORY_CATEGORY_META[ev.category].short;
                    return `<div style="font-size:11.5px;line-height:1.5;max-width:296px;white-space:normal;color:#e2e8f0"><span style="display:inline-block;width:7px;height:7px;border-radius:99px;background:${dotColor};margin-right:6px"></span>[${escapeTooltipHtml(short)}] ${escapeTooltipHtml(ev.title)}</div>`;
                  })
                  .join("")}
                ${b.events.length > 4 ? `<div style="font-size:11px;color:#94a3b8;margin-top:2px">+ 其余 ${b.events.length - 4} 条事件，点击弹出完整详情</div>` : ""}
              </div>`
            : `<div style="margin-top:6px;font-size:11px;color:#94a3b8">点击节点查看运行记录</div>`;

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
      bottom: 3, left: "center",
      data: lineLegendNames, itemWidth: 22, itemHeight: 10, itemGap: 24,
      textStyle: { color: "#2d405a", fontSize: 13 },
    },
    grid: {
      left: leftAxisVisible ? 53 : 46, right: hasRightAxis ? 66 : 46,
      top: eventPinData.length ? 51 : 20, bottom: lifecycleBuckets.length >= 2 ? 101 : 57,
    },
    xAxis: {
      type: "category", boundaryGap: lifecycleBuckets.length <= 1, data: labels,
      axisLine: { lineStyle: { color: "#cbd5e1" } },
      axisTick: { show: false },
      splitLine: { show: true, lineStyle: { color: "#e3eaf4", type: "dashed" } },
      axisLabel: { color: "#506079", fontSize: 12, hideOverlap: true, margin: 12 },
    },
    yAxis: [
      {
        type: "value", show: leftAxisVisible, minInterval: 1,
        splitLine: { lineStyle: { color: "#dbe4f0", type: "dashed" } },
        axisLabel: { color: "#506079", fontSize: 12 },
      },
      rightYAxis,
      { type: "value", min: 0, max: 100, show: false },
    ],
    ...(lifecycleBuckets.length >= 2
      ? {
          dataZoom: [
            {
              type: "inside" as const,
              zoomOnMouseWheel: "ctrl" as const,
              moveOnMouseWheel: false,
              preventDefaultMouseMove: false,
              xAxisIndex: 0,
              filterMode: "none" as const,
            },
            {
              type: "slider" as const,
              xAxisIndex: 0,
              height: 24,
              bottom: 40,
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
    series: [...visibleLines, eventPinSeries],
  };
}
