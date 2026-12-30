import React, { useMemo, useState } from "react";
import { Segmented, Tooltip } from "antd";
import { Bug, CalendarDays, ClipboardList, MessageSquareText, ShieldCheck, UserRound } from "lucide-react";
import type { SiteLifecycleTimeline } from "@siteforge/contracts";
import { buildOverviewPeriod, type OverviewPeriod } from "./lifecycle";

export type OverviewMetric = "health" | "pages" | "bots" | "human" | "inquiries";

interface AnalyticsOverviewProps {
  timeline: SiteLifecycleTimeline;
  score: number;
  pages: number;
  hasInquiryStore: boolean;
  focus: OverviewMetric | null;
  onFocus: (metric: OverviewMetric) => void;
}

/** 仅切换今日和本周的五项指标，保持下方综合图的时间范围和曲线选择。 */
export function AnalyticsOverview({ timeline, score, pages, hasInquiryStore, focus, onFocus }: AnalyticsOverviewProps) {
  const [period, setPeriod] = useState<OverviewPeriod>("day");
  const { startDate, endDate, bot, human, inquiries } = useMemo(
    () => buildOverviewPeriod(timeline, period, hasInquiryStore), [timeline, period, hasInquiryStore],
  );
  const scope = period === "day" ? "今日" : "本周";
  const dateLabel = startDate === endDate ? endDate : startDate + " 至 " + endDate;
  const metrics = [
    { key: "health", label: "八层健康分", Icon: ShieldCheck, value: score, unit: "/ 100",
      title: "最近一次体检的加权得分" },
    { key: "pages", label: "站点页面", Icon: ClipboardList, value: pages, unit: "页",
      title: "当前站点的页面总数" },
    { key: "bots", label: "爬虫抓取", Icon: Bug, value: bot, unit: "次",
      title: scope + "的爬虫请求次数" },
    { key: "human", label: "个人访问", Icon: UserRound, value: human, unit: "次",
      title: scope + "疑似真人的请求次数，未按访客去重" },
    { key: "inquiries", label: "询盘", Icon: MessageSquareText, value: inquiries, unit: "条",
      title: scope + "收到的有效询盘" },
  ] as const;
  return <section className="sf-insight-overview" aria-label="关键指标">
    <div className="sf-insight-period">
      <div className="sf-insight-date" aria-live="polite">
        <CalendarDays size={18} aria-hidden />
        <b>{scope}概览</b>
        <span>{dateLabel} UTC</span>
      </div>
      <Segmented<OverviewPeriod> aria-label="指标周期" value={period} onChange={setPeriod}
        options={[{ label: "日", value: "day" }, { label: "周", value: "week" }]} />
    </div>
    <div className="sf-insight-kpis" role="group" aria-label={scope + " 关键指标，选择指标可聚焦对应曲线"}>
      {metrics.map(({ key, label, Icon, value, unit, title }) =>
        <Tooltip key={key} title={title + (focus === key ? "，再次点击恢复综合图" : "，点击聚焦曲线")}>
          <button type="button" aria-pressed={focus === key} onClick={() => onFocus(key)}>
            <Icon aria-hidden="true" />
            <span>{label}</span>
            <div>
              <strong>{value === null ? "—" : value.toLocaleString("zh-CN")}</strong>
              <small>{value === null ? key === "inquiries" ? "暂无记录" : "未采集" : unit}</small>
            </div>
          </button>
        </Tooltip>
      )}
    </div>
  </section>;
}
