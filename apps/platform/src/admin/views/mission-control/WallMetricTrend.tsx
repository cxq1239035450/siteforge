import { useId } from "react";
import type { SiteAnalyticsDashboardResponse } from "@siteforge/contracts";
import { wallComparison, type WallFacts, type WallIndicator } from "./wall-summary";

/** 有采集的连续日期才连线，单日的独立样本显示为点。 */
function TrafficLine({ values }: { values: (number | null)[] }) {
  const id = useId();
  const samples = values.filter(value => value !== null);
  if (!samples.length) return null;
  const low = Math.min(...samples);
  const high = Math.max(...samples);
  const segments: { x: number; y: number }[][] = [];
  for (const [index, value] of values.entries()) {
    if (value === null) continue;
    if (!index || values[index - 1] === null) segments.push([]);
    const x = 2 + (30 - values.length + index) * 112 / 29;
    const y = high === low ? 14 : 24 - 20 * (value - low) / (high - low);
    segments[segments.length - 1].push({ x, y });
  }
  return <svg viewBox="0 0 116 30" preserveAspectRatio="none" aria-hidden>
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop stopColor="currentColor" stopOpacity=".32" />
      <stop offset="1" stopColor="currentColor" stopOpacity="0" />
    </linearGradient></defs>
    {segments.map((points, index) => {
      const start = points[0];
      const end = points[points.length - 1];
      if (points.length === 1) return <circle key={index} cx={start.x} cy={start.y} r="2" fill="currentColor" />;
      const line = "M" + points.map(({ x, y }) => x.toFixed(1) + " " + y.toFixed(1)).join("L");
      return <g key={index}>
        <path d={line + "V30H" + start.x + "Z"} fill={"url(#" + id + ")"} />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={end.x} cy={end.y} r="2" fill="currentColor" />
      </g>;
    })}
  </svg>;
}

/** 在大数字下方呈现询盘分布、AI 份额、访问变化和各层是否通过，不另占面板。 */
export function WallMetricTrend({ indicator, facts, analytics }: {
  indicator: WallIndicator; facts: WallFacts; analytics: SiteAnalyticsDashboardResponse;
}) {
  const { latest } = facts;
  const days = analytics.lifecycleTimeline.daily.slice(-30);
  if (indicator === "score") {
    if (!facts.layers) return null;
    return <span className="sf-wall-trend" data-key={indicator}>
      <span className="sf-wall-gates" aria-hidden>
        {analytics.eightLayer.layers.map(layer => <i key={layer.id} data-passed={layer.gatePassed} />)}
      </span>
      <span>{facts.passed}/{facts.layers} 层通过</span>
    </span>;
  }
  if (latest[indicator] === null) return null;
  if (indicator === "aiInquiries") {
    if (!latest.inquiries) return null;
    const share = 100 * latest.aiInquiries! / latest.inquiries;
    return <span className="sf-wall-trend" data-key={indicator}>
      <span className="sf-wall-share" aria-hidden><i style={{ width: share + "%" }} /></span>
      <span>占比 {share.toFixed(1)}%</span>
    </span>;
  }
  const compare = wallComparison(facts, indicator);
  const maxInquiries = Math.max(1, ...days.map(day => day.inquiriesCount));
  const coverage = indicator === "inquiries" ? latest.days : latest.collectedDays;
  return <span className="sf-wall-trend" data-key={indicator}
    title={compare ? "与此前 30 天相比，上期 " + compare.before.toLocaleString("zh-CN") : "暂无完整上期数据"}>
    {indicator === "inquiries"
      ? <svg viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden>
        {days.map((day, index) => {
          const height = day.inquiriesCount * 27 / maxInquiries;
          return <rect key={day.date} x={(30 - days.length + index) * 4} y={28 - height}
            width="2.6" height={height || 1.5} opacity={height ? 1 : .35} rx="1" fill="currentColor" />;
        })}
      </svg>
      : <TrafficLine values={days.map(day => day.trafficCollected
        ? (indicator === "visits" ? day.humanHits : day.botHits) : null)} />}
    {compare ? <span>较上期 <b data-down={compare.delta < 0}>{compare.label}</b></span> : <span>记录 {coverage} 天</span>}
  </span>;
}
