import type { SiteAnalyticsDashboardResponse } from "@siteforge/contracts";
import { ChevronRight } from "lucide-react";
import { WallChanges } from "./WallChanges";
import type { WallFacts } from "./wall-summary";

interface WallInsightsProps {
  analytics: SiteAnalyticsDashboardResponse;
  facts: WallFacts;
  show: (name: "sources" | "products" | "events") => void;
  open: (module: "seo-geo" | "structure") => void;
}

const SWATCHES = ["#51e9c4", "#71caff", "#91a7ff"];

/** 圆环显示当期全部询盘。超过三种渠道时将长尾合并，完整明细可点开查看。 */
function InquiryMix({ facts, show }: Pick<WallInsightsProps, "facts" | "show">) {
  const sources = facts.inquirySources;
  const total = facts.latest.inquiries ?? 0;
  const rows = sources.length <= 3 ? sources : [
    ...sources.slice(0, 2),
    { label: "其他渠道", count: sources.slice(2).reduce((n, item) => n + item.count, 0) },
  ];
  const stops = rows.map(({ count }, index) => {
    const start = rows.slice(0, index).reduce((n, item) => n + item.count, 0);
    return SWATCHES[index] + " " + (100 * start / total) + "% " + (100 * (start + count) / total) + "%";
  });
  return <button type="button" className="sf-wall-rank" aria-label="查看近 30 天询盘来源" onClick={() => show("sources")}>
    <span className="sf-rank-head">询盘来源<small>近 30 天</small></span>
    <span className="sf-rank-content">
      <span className="sf-rank-ring" aria-hidden style={{ background: "conic-gradient(" + stops.join(",") + ")" }}>
        <span><b>{total.toLocaleString("zh-CN")}</b><small>条询盘</small></span>
      </span>
      <span className="sf-rank-list sf-rank-sources">
        {rows.map(({ label, count }, i) => <span key={label}>
          <i style={{ background: SWATCHES[i] }} /><span title={label}>{label}</span>
          <b>{count} 条</b><small>{(100 * count / total).toFixed(1)}%</small>
        </span>)}
      </span>
    </span>
  </button>;
}

/** 同一封询盘可匹配多款产品，条形长度相对于排名第一的产品，避免误解为份额。 */
function InquiryProducts({ facts, show }: Pick<WallInsightsProps, "facts" | "show">) {
  const items = facts.inquiryProducts.slice(0, 3);
  return <button type="button" className="sf-wall-rank" aria-label="查看热门产品询盘明细"
    title="近 30 天按询盘数排名的在册产品" onClick={() => show("products")}>
    <span className="sf-rank-head">热门产品<span>（询盘 Top {items.length}）</span></span>
    <span className="sf-rank-list sf-rank-bars">
      {items.map(({ name, count }, i) => <span key={i}>
        <span title={name}>{name}</span><i><i style={{ width: 100 * count / Math.max(1, items[0].count) + "%" }} /></i><b>{count} 条</b>
      </span>)}
    </span>
  </button>;
}

/** 没有访问或询盘样本时，用站点真实体检记录展示检测变化和薄弱层级。 */
function SiteAudit({ analytics, facts, open }: Omit<WallInsightsProps, "show">) {
  const { layers } = analytics.eightLayer;
  const previous = analytics.dailySeo.filter(d => d.date < analytics.eightLayer.auditedAt.slice(0, 10)).at(-1);
  return <section className="sf-wall-changes sf-wall-audit" aria-label="站点体检变化">
    <header>
      <h2>八层技术体检</h2>
      <span>{previous ? "上次 " + previous.overallScore + " 分 → 本次 " + facts.score + " 分" : "暂无访问记录"}</span>
      <button type="button" onClick={() => open("seo-geo")}>查看诊断<ChevronRight aria-hidden /></button>
    </header>
    <div className="sf-audit-layers">
      {layers.map(layer => <span key={layer.id} data-column={!layer.gatePassed ? "critical" : layer.warningCount ? "approval" : "done"}
        title={layer.name + " · " + layer.gateSummary}>
        <b>{layer.id}</b><span>{layer.name}</span><i><i style={{ width: layer.score + "%" }} /></i><strong>{layer.score}</strong>
      </span>)}
      {!layers.length && <span>暂无分层体检数据</span>}
    </div>
  </section>;
}

/** 大屏不以虚构的访问或转化填补冷启动期，按采集情况分别切换每一块内容。 */
export function WallInsights({ analytics, facts, show, open }: WallInsightsProps) {
  const structure = analytics.structure;
  const { history } = analytics;
  const events = history.events.slice(0, 3);
  return <>
    {facts.latest.visits != null || !!facts.latest.inquiries
      ? <WallChanges analytics={analytics} facts={facts} />
      : <SiteAudit analytics={analytics} facts={facts} open={open} />}
    {facts.inquirySources.length > 0
      ? <InquiryMix facts={facts} show={show} />
      : <button type="button" className="sf-wall-rank" aria-label="查看近期变化" onClick={() => show("events")}>
        <span className="sf-rank-head">近期变化</span>
        <span className="sf-rank-list sf-rank-facts">
          {events.map(event => <span key={event.id}><time>{event.date.slice(5).replace("-", "/")}</time>
            <span title={event.title}>{event.title}</span></span>)}
          {!events.length && <span>暂无站点变更记录</span>}
        </span>
      </button>}
    {facts.inquiryProducts.length > 0
      ? <InquiryProducts facts={facts} show={show} />
      : <button type="button" className="sf-wall-rank" onClick={() => open("structure")}>
        <span className="sf-rank-head">页面检查<small>{facts.pages} 页</small></span>
        <span className="sf-rank-list sf-rank-facts">
          <span>超过 3 跳的页面<b>{structure.deepPages.length} 页</b></span>
          <span>缺少一级标题<b>{structure.nodes.filter(node => !node.hasH1).length} 页</b></span>
          <span>多语言链接双向匹配<b>{(100 * structure.hreflangReciprocalRate).toFixed(0)}%</b></span>
        </span>
      </button>}
  </>;
}
