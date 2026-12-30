import { useId, useState } from "react";
import type { SiteAnalyticsDashboardResponse, SiteLifecycleDayPoint } from "@siteforge/contracts";
import { wallComparison, wallPeriod, type WallFacts } from "./wall-summary";

type Period = ReturnType<typeof wallPeriod>;

/** 各指标独立标明当前总数和相对于上一个等长窗口的变化。 */
function ChangeLabel({ period, name, label }: {
  period: Period; name: "visits" | "inquiries" | "aiInquiries"; label: string;
}) {
  const value = period.latest[name];
  const change = wallComparison(period, name);
  const unit = name === "visits" ? "次" : "条";
  const hint = change ? "上期 " + change.before.toLocaleString("zh-CN") + " " + unit
    : "上期或本期记录不完整，暂不计算变化";
  return <span data-metric={name} title={hint}>
    {label}<b>{value?.toLocaleString("zh-CN") ?? (name === "visits" ? "未采集" : "暂无记录")}</b>
    {change && <em data-down={change.delta < 0}>{change.label}</em>}
  </span>;
}

/** 仅连接连续的已采集日期，断采处留空，不让流量看起来突然跌至零。 */
function visitLines(days: SiteLifecycleDayPoint[], max: number) {
  const lines: { x: number; y: number }[][] = [];
  days.forEach((day, i) => {
    if (!day.trafficCollected) return;
    if (!days[i - 1]?.trafficCollected) lines.push([]);
    lines[lines.length - 1].push({ x: 100 * (i + .5) / days.length, y: 100 - 100 * day.humanHits / max });
  });
  return lines;
}

/** 让日期的完整读数既可悬停查看，也可通过键盘、触屏和读屏软件逐日查看。 */
function DayPlot({ period, active, select }: {
  period: Period; active: number | null; select: (index: number | null) => void;
}) {
  const id = useId();
  const { days, latest } = period;
  const hasVisits = latest.visits !== null;
  const hasLeads = latest.inquiries !== null;
  const maxVisits = Math.max(...days.map(d => d.trafficCollected ? d.humanHits : 0));
  const maxLeads = Math.max(...days.map(d => d.inquiriesCount));
  const step = 10 ** Math.floor(Math.log10(Math.max(1, maxVisits / 3)));
  const visitScale = 3 * step * Math.max(1, Math.ceil(maxVisits / (3 * step)));
  const leadScale = 3 * Math.max(2, Math.ceil(maxLeads / 3));
  const index = active ?? days.length - 1;
  const day = days[index];
  if (!day || (!hasVisits && !hasLeads)) return <div className="sf-wall-empty">本期未采集到访问或询盘</div>;
  const description = day.date + " UTC，访问 " + (day.trafficCollected ? day.humanHits + " 次" : "未采集") +
    (hasLeads ? "，询盘 " + day.inquiriesCount + " 条，其中 AI 来源 " + day.aiInquiriesCount + " 条" : "，暂无询盘记录");
  return <div className="sf-change-plot" data-count={days.length} role="slider" tabIndex={0}
    aria-label="逐日访问与询盘" aria-valuetext={description} aria-valuemin={1} aria-valuemax={days.length} aria-valuenow={index + 1}
    onKeyDown={event => {
      const keys: Record<string, number> = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1,
        ArrowUp: index + 1, Home: 0, End: days.length - 1 };
      if (Object.hasOwn(keys, event.key)) {
        event.preventDefault();
        select(Math.max(0, Math.min(days.length - 1, keys[event.key])));
      }
    }}
    onFocus={() => select(index)} onBlur={() => select(null)}
    onPointerMove={event => {
      const box = event.currentTarget.getBoundingClientRect();
      select(Math.max(0, Math.min(days.length - 1, Math.floor((event.clientX - box.left) * days.length / box.width))));
    }}
    onPointerLeave={event => { if (event.pointerType !== "touch") select(null); }}>
    {[3, 2, 1, 0].map(step => <div key={step} className="sf-change-tick" style={{ bottom: 100 * step / 3 + "%" }}>
      {hasVisits && <span>{(visitScale * step / 3).toLocaleString("zh-CN")}</span>}
      {hasLeads && <b>{leadScale * step / 3}</b>}
    </div>)}
    <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#62baff" stopOpacity=".3" />
          <stop offset="1" stopColor="#62baff" stopOpacity=".018" />
        </linearGradient>
      </defs>
      {visitLines(days, visitScale).map((points, i) => {
        const line = "M" + points.map(p => p.x + " " + p.y).join("L");
        return <g key={i}>
          <path d={line + "V100H" + points[0].x + "Z"} fill={"url(#" + id + ")"} />
          <path d={line} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </g>;
      })}
    </svg>
    {days.map((d, i) => {
      const isolated = !days[i - 1]?.trafficCollected && !days[i + 1]?.trafficCollected;
      const tick = days.length <= 7 || i === 0 || i === days.length - 1 || (i % 5 === 0 && i < days.length - 3);
      return <div key={d.date} className="sf-change-day" data-active={active === i} aria-hidden>
        {hasLeads && d.inquiriesCount > 0 && <i style={{ height: 100 * d.inquiriesCount / leadScale + "%" }} />}
        {d.trafficCollected && (days.length <= 7 || active === i || isolated || i === days.length - 1) &&
          <b style={{ bottom: 100 * d.humanHits / visitScale + "%" }} />}
        {tick && <time dateTime={d.date}>{d.date.slice(5).replace("-", "/")}</time>}
      </div>;
    })}
    {active !== null && <output className="sf-change-tip" aria-hidden style={index < days.length / 2 ? {} : { left: 0, right: "auto" }}>
      <strong>{day.date.slice(5).replace("-", "/")} UTC</strong>
      <span>访问 {day.trafficCollected ? day.humanHits : "未采集"}</span>
      {hasLeads && <span>询盘 {day.inquiriesCount} · AI {day.aiInquiriesCount}</span>}
    </output>}
  </div>;
}

/** 上部趋势的时间范围独立于全屏的 30 天总览。右表随选中日期定位到相邻七天。 */
export function WallChanges({ analytics, facts }: { analytics: SiteAnalyticsDashboardResponse; facts: WallFacts }) {
  const [span, setSpan] = useState<7 | 30>(7);
  const [date, setDate] = useState<string | null>(null);
  const period = wallPeriod(analytics.lifecycleTimeline.daily, facts.totalInquiries != null, span);
  const { days } = period;
  const active = days.findIndex(day => day.date === date);
  const offset = Math.max(0, Math.min(days.length - 7, active < 0 ? days.length : active - 3));
  return <section className="sf-wall-changes" aria-label="访问与询盘变化">
    <header>
      <h2>访问与询盘</h2>
      <div role="group" aria-label="趋势周期">
        {([7, 30] as const).map(size => <button key={size} type="button" aria-pressed={span === size}
          onClick={() => { setSpan(size); setDate(null); }}>{size} 天</button>)}
      </div>
    </header>
    <div className="sf-change-body">
      <div className="sf-change-series">
        <div className="sf-change-totals">
          <small>较上期</small>
          <ChangeLabel period={period} label="访问" name="visits" />
          <ChangeLabel period={period} label="询盘" name="inquiries" />
          <ChangeLabel period={period} label="AI" name="aiInquiries" />
        </div>
        <DayPlot period={period} active={active < 0 ? null : active} select={i => setDate(i == null ? null : days[i]?.date ?? null)} />
      </div>
      <table className="sf-change-days" aria-label="逐日明细，日期按 UTC 统计">
        <thead><tr><th>日期</th><th>访问</th><th>询盘</th></tr></thead>
        <tbody>{days.slice(offset, offset + 7).map(d => <tr key={d.date} data-active={d.date === date}>
          <th scope="row">{d.date.slice(5).replace("-", "/")}</th>
          <td>{d.trafficCollected ? d.humanHits.toLocaleString("zh-CN") : "—"}</td>
          <td>{facts.totalInquiries != null ? d.inquiriesCount : "—"}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}
