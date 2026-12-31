"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import type {
  MaintenanceCopilotStateResponse,
  MaintenanceDrawerModule,
  OperationsWallOrder,
  OperationsWallReview,
  SpecialistAgentState,
  TenantSiteItem,
} from "@siteforge/contracts";
import type { KanbanColumnKey, TodayIssueItem } from "./MissionControlTypes";
import { groupWallIssues, wallComparison, wallFacts, wallPeriod, type WallFacts } from "./wall-summary";
import { useWallDisplay, useWallRefresh } from "./use-wall-display";
import { buildWallDemo } from "./wall-demo";
import { WallChat } from "./WallChat";
import { WallReceipt, type OrderActions } from "./WallDispatch";
import { WallReview } from "./WallReview";
import { WallDemoReview } from "./WallDemoReview";
import { useWallOrders } from "./use-wall-orders";
import { buildWallQueue } from "./wall-queue";
import { checkedWallReport, isWallOrderActive, resolvedWallOrder, WALL_TASKS } from "../../../lib/wall-tasks";
import { acknowledgeWallReport } from "../../api";
import { issueReview, planIssue, type WallPlan } from "./wall-routing";
import { WALL_ICONS, WallTopNav, type WallModule } from "./WallModules";
import {
  buildOperatorCrawlSpotlight,
  buildOperatorDimensionBars,
  buildOperatorFeedItems,
  buildOperatorFunnel,
  buildOperatorModuleBriefs,
  buildOperatorTrendSummary,
  buildOperatorVerdict,
  describeLeadFormStatus,
  operatorHealthGrade,
  toOperatorIssueCopy,
  type OperatorFeedItem,
  type OperatorNavBadge,
  type OperatorTrendSummary,
} from "./wall-operator-copy";
import "./operations-wall.css";
import "./wall-dispatch.css";
import "./wall-progress.css";

interface OperationsWallProps {
  modules: readonly WallModule[];
  suspended: boolean;
  site?: TenantSiteItem;
  demoMode: boolean;
  onDemoChange: (demo: boolean) => void;
  onOpenAnalytics: (period?: number) => void;
  title: string;
  data: MaintenanceCopilotStateResponse | null;
  issues: TodayIssueItem[];
  loading: boolean;
  error: string;
  refresh: () => Promise<void>;
  onSiteChanged?: () => void;
  onMarkDone: (issue: TodayIssueItem) => void;
  onReopen: (id: string) => void;
  openWorkspace: (module?: MaintenanceDrawerModule, issue?: TodayIssueItem) => void;
}

type Detail =
  | { kind: "activity" | "agents" | "status" | "products" | "sources" | "events" | "orders" }
  | { kind: "review"; review: OperationsWallReview; orderId?: string }
  | { kind: "receipt"; orderId: string }
  | { kind: "tasks"; group?: KanbanColumnKey }
  | { kind: "issue"; issue: TodayIssueItem; group?: KanbanColumnKey }
  | { kind: "agent"; agent: SpecialistAgentState };

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"] as const;
const CIRCLE_NUMS = ["①", "②", "③"] as const;
const FEED_BATCH_SIZE = 7;
const COLUMNS = { critical: "紧急必改", approval: "等你确认", warning: "建议优化", done: "已完成" } as const;
const DETAIL_TITLES: Record<Detail["kind"], string> = {
  issue: "任务详情",
  tasks: "全部运营任务",
  activity: "最近运营动态",
  agents: "AI 运营助手",
  agent: "助手说明",
  status: "站点基础概况",
  products: "近 30 天热门询盘产品",
  sources: "近 30 天询盘来源",
  events: "近期站点变更",
  orders: "AI 派单记录",
  review: "核对并处理",
  receipt: "AI 执行详情",
};

/** 顶栏紧凑日期、星期与发光青色数字时钟。 */
function WallClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const pad = (value: number) => String(value).padStart(2, "0");
  const dateText = `${pad(now.getMonth() + 1)}/${pad(now.getDate())}`;
  const weekText = `周${WEEKDAYS[now.getDay()]}`;
  const timeText = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

  return (
    <div className="sf-clock-group">
      <div className="sf-date">
        <span>{dateText}</span>
        <span>{weekText}</span>
      </div>
      <time dateTime={now.toISOString()} className="sf-clock">
        {timeText}
      </time>
    </div>
  );
}

/** KPI 卡片右侧迷你发光折线图或柱状图。 */
function MiniSparkline({
  values,
  color,
  bars,
}: {
  values: Array<number | null>;
  color: string;
  bars?: boolean;
}) {
  const gradId = useId();
  const valid = values.filter((v): v is number => v !== null);
  if (!valid.length) {
    return (
      <svg className="sf-mini-spark" viewBox="0 0 100 32" aria-hidden="true">
        <line x1="2" y1="22" x2="98" y2="22" stroke={color} strokeOpacity="0.28" strokeDasharray="3 3" strokeWidth="1.5" />
      </svg>
    );
  }
  const max = Math.max(1, ...valid);
  if (bars) {
    const count = Math.max(values.length, 1);
    const step = 96 / count;
    const width = Math.max(2, Math.min(7, step * 0.62));
    return (
      <svg className="sf-mini-spark" viewBox="0 0 100 32" aria-hidden="true">
        {values.map((val, idx) => {
          const h = val ? Math.max(4, (val / max) * 26) : 2;
          return (
            <rect
              key={idx}
              x={2 + idx * step}
              y={30 - h}
              width={width}
              height={h}
              rx="1.2"
              fill={color}
              opacity={val ? 0.9 : 0.22}
            />
          );
        })}
      </svg>
    );
  }

  const min = Math.min(...valid);
  const span = Math.max(1, max - min);
  const segments: Array<Array<{ x: number; y: number }>> = [];
  const stepX = values.length > 1 ? 94 / (values.length - 1) : 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (v === null) continue;
    if (i === 0 || values[i - 1] === null) segments.push([]);
    segments[segments.length - 1].push({
      x: 3 + i * stepX,
      y: max === min ? 16 : 27 - ((v - min) / span) * 21,
    });
  }

  return (
    <svg className="sf-mini-spark" viewBox="0 0 100 32" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.34" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {segments.map((seg, idx) => {
        if (seg.length === 1) {
          return <circle key={idx} cx={seg[0].x} cy={seg[0].y} r="2.6" fill={color} />;
        }
        const path = "M" + seg.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L");
        const area = `${path} L${seg[seg.length - 1].x.toFixed(1)} 31 L${seg[0].x.toFixed(1)} 31 Z`;
        const end = seg[seg.length - 1];
        return (
          <g key={idx}>
            <path d={area} fill={`url(#${gradId})`} />
            <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx={end.x} cy={end.y} r="2.6" fill="#ffffff" stroke={color} strokeWidth="1.6" />
          </g>
        );
      })}
    </svg>
  );
}

/** 左侧网站健康仪表盘圆环图。 */
function HealthRingGauge({
  score,
  label,
  tone,
}: {
  score: number;
  label: string;
  tone: "ok" | "blue" | "warn" | "urgent";
}) {
  const gradId = useId();
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference * (1 - clamped / 100);
  const colors = {
    ok: ["#34d399", "#38bdf8"],
    blue: ["#38bdf8", "#60a5fa"],
    warn: ["#fbbf24", "#fb923c"],
    urgent: ["#f87171", "#fb7185"],
  }[tone];

  return (
    <div className="sf-ring-box" data-tone={tone}>
      <svg viewBox="0 0 112 112" className="sf-ring-svg" role="img" aria-label={`网站健康评分 ${score} 分，${label}`}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={colors[0]} />
            <stop offset="100%" stopColor={colors[1]} />
          </linearGradient>
        </defs>
        <circle cx="56" cy="56" r={radius} fill="none" stroke="#18263d" strokeWidth="9" />
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 56 56)"
        />
      </svg>
      <div className="sf-ring-center">
        <strong>{score}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}

/** 中央大屏核心走势可视化（带悬停交互十字准线与 HUD 浮窗，零拉伸自适应尺寸）。 */
function BigScreenTrendChart({ trend }: { trend: OperatorTrendSummary }) {
  const visitGrad = useId();
  const crawlGrad = useId();
  const svgWrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 520, height: 210 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const node = svgWrapRef.current;
    if (!node) return;
    const update = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const points = trend.points;
  if (!points.length) return null;

  const { width, height } = size;
  const padL = 34;
  const padR = 16;
  const padT = 14;
  const padB = 24;
  const plotW = Math.max(80, width - padL - padR);
  const plotH = Math.max(60, height - padT - padB);

  const trafficValues = points
    .flatMap((p) => [p.visits, p.crawls])
    .filter((v): v is number => v !== null);
  const maxTraffic = Math.max(4, ...trafficValues);
  const maxInquiries = Math.max(1, ...points.map((p) => p.inquiries));
  const stepX = points.length > 1 ? plotW / (points.length - 1) : 0;

  const xOf = (idx: number) => (points.length > 1 ? padL + idx * stepX : padL + plotW / 2);
  const yOf = (val: number) => padT + plotH - (val / maxTraffic) * (plotH - 6);

  const buildSegments = (getter: (pt: OperatorTrendSummary["points"][number]) => number | null) => {
    const segs: Array<Array<{ x: number; y: number }>> = [];
    for (let i = 0; i < points.length; i += 1) {
      const val = getter(points[i]);
      if (val === null) continue;
      if (i === 0 || getter(points[i - 1]) === null) segs.push([]);
      segs[segs.length - 1].push({ x: xOf(i), y: yOf(val) });
    }
    return segs;
  };

  const visitSegments = buildSegments((p) => p.visits);
  const crawlSegments = buildSegments((p) => p.crawls);

  const yTicks = [maxTraffic, Math.round(maxTraffic / 2), 0];
  const labelIndices =
    points.length <= 7
      ? points.map((_, idx) => idx)
      : [0, Math.floor((points.length - 1) / 3), Math.floor(((points.length - 1) * 2) / 3), points.length - 1];
  const activeIdx = hoverIdx !== null && points[hoverIdx] ? hoverIdx : points.length - 1;
  const activePt = points[activeIdx];

  return (
    <div className="sf-hero-chart" onMouseLeave={() => setHoverIdx(null)}>
      <div className="sf-hero-chart-bar">
        <div className="sf-hero-legend" aria-hidden="true">
          <span><i className="is-cyan" />真人访客</span>
          <span><i className="is-violet" />谷歌/AI 抓取</span>
          <span><i className="is-mint" />客户询盘</span>
        </div>
        {activePt && (
          <div className="sf-hero-hud">
            <strong>{activePt.label}</strong>
            <span>访客 <b>{activePt.visits ?? "未采"}</b></span>
            <span>抓取 <b>{activePt.crawls ?? "未采"}</b></span>
            <span>询盘 <b>{activePt.inquiries}</b></span>
          </div>
        )}
      </div>

      <div className="sf-hero-svg-wrap" ref={svgWrapRef}>
        <svg
          className="sf-hero-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`近 ${trend.span} 天访客、谷歌与 AI 抓取及客户询盘大屏走势图`}
        >
          <defs>
            <linearGradient id={visitGrad} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={crawlGrad} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#a78bfa" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#a78bfa" stopOpacity="0" />
            </linearGradient>
          </defs>

          {yTicks.map((tick, i) => {
            const y = padT + (i / 2) * plotH;
            return (
              <g key={i}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="#1d2d47"
                  strokeDasharray={i === 2 ? undefined : "3 4"}
                  strokeWidth="1"
                />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#64748b">
                  {tick}
                </text>
              </g>
            );
          })}

          {points.map((pt, idx) => {
            if (!pt.inquiries) return null;
            const x = xOf(idx);
            const barW = Math.max(5, Math.min(14, plotW / Math.max(points.length * 1.9, 1)));
            const barH = Math.max(8, (pt.inquiries / maxInquiries) * (plotH * 0.45));
            return (
              <rect
                key={pt.date}
                x={x - barW / 2}
                y={padT + plotH - barH}
                width={barW}
                height={barH}
                rx="3"
                fill="#34d399"
                opacity="0.82"
              />
            );
          })}

          {crawlSegments.map((seg, idx) => {
            if (seg.length === 1) {
              return <circle key={`c-${idx}`} cx={seg[0].x} cy={seg[0].y} r="3.5" fill="#a78bfa" />;
            }
            const line = "M" + seg.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L");
            const area = `${line} L${seg[seg.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L${seg[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
            return (
              <g key={`c-${idx}`}>
                <path d={area} fill={`url(#${crawlGrad})`} />
                <path d={line} fill="none" stroke="#a78bfa" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </g>
            );
          })}

          {visitSegments.map((seg, idx) => {
            if (seg.length === 1) {
              return <circle key={`v-${idx}`} cx={seg[0].x} cy={seg[0].y} r="4.5" fill="#38bdf8" />;
            }
            const line = "M" + seg.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" L");
            const area = `${line} L${seg[seg.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L${seg[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
            return (
              <g key={`v-${idx}`}>
                <path d={area} fill={`url(#${visitGrad})`} />
                <path d={line} fill="none" stroke="#38bdf8" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </g>
            );
          })}

          {activePt && (
            <g>
              <line
                x1={xOf(activeIdx)}
                x2={xOf(activeIdx)}
                y1={padT}
                y2={padT + plotH}
                stroke="#38bdf8"
                strokeOpacity="0.4"
                strokeDasharray="3 3"
                strokeWidth="1.2"
              />
              {activePt.crawls !== null && (
                <circle cx={xOf(activeIdx)} cy={yOf(activePt.crawls)} r="4" fill="#0b1322" stroke="#a78bfa" strokeWidth="2.2" />
              )}
              {activePt.visits !== null && (
                <circle cx={xOf(activeIdx)} cy={yOf(activePt.visits)} r="5" fill="#0b1322" stroke="#38bdf8" strokeWidth="2.6" />
              )}
            </g>
          )}

          {labelIndices.map((idx) => {
            const pt = points[idx];
            if (!pt) return null;
            const anchor = idx === 0 ? "start" : idx === points.length - 1 ? "end" : "middle";
            return (
              <text key={pt.date} x={xOf(idx)} y={height - 5} textAnchor={anchor} fontSize="11" fill="#7c93b2">
                {pt.label}
              </text>
            );
          })}

          {points.map((pt, idx) => {
            const hitW = points.length > 1 ? plotW / points.length : plotW;
            const hitX = Math.max(padL, xOf(idx) - hitW / 2);
            return (
              <rect
                key={`hit-${pt.date}`}
                x={hitX}
                y={padT}
                width={hitW}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/** 汇总站点基础概况字段。 */
function statusFields(facts: WallFacts) {
  const catalog = [
    facts.products != null && `${facts.products} 款产品`,
    facts.languages.length > 0 &&
      (facts.languages.length > 3 ? `${facts.languages.length} 种语言` : facts.languages.join(" / ").toUpperCase()),
  ]
    .filter(Boolean)
    .join(" · ");

  const leads =
    facts.totalInquiries == null
      ? "暂无询盘记录"
      : `累计 ${facts.totalInquiries} 条${facts.newInquiries ? ` · ${facts.newInquiries} 条待跟进` : ""}`;

  return [
    { name: "发布状态", value: `${facts.online ? "已正式上线" : "尚未上线"} · 共 ${facts.pages} 个页面` },
    { name: "产品与语言", value: catalog || "暂无记录" },
    { name: "客户询盘", value: leads },
    { name: "自动巡检", value: `${facts.check}${facts.responseMs != null ? ` · 平均响应 ${facts.responseMs} ms` : ""}` },
    { name: "谷歌搜索后台", value: facts.searchConnected ? "已接入" : "暂未接入" },
  ];
}

/** 语义化动态列表。 */
function Activities({ entries }: { entries: MaintenanceCopilotStateResponse["activities"] }) {
  if (!entries.length) return <p>暂无运营动态</p>;
  return (
    <ul className="sf-wall-activity">
      {entries.map((item) => (
        <li key={item.id}>
          <time dateTime={item.at}>
            {new Date(item.at).toLocaleString("zh-CN", {
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
          <span>
            <strong>{item.specialistName} · </strong>
            {item.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** 全屏内原生模态详情框。 */
function WallDetail({
  detail,
  close,
  children,
  locked,
}: {
  detail: Detail;
  close: () => void;
  children: React.ReactNode;
  locked: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    ref.current?.scrollTo(0, 0);
  }, [detail]);

  return (
    <dialog
      className="sf-wall-detail"
      data-kind={detail.kind}
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) close();
      }}
      onClick={(event) => {
        if (!locked && event.target === event.currentTarget) close();
      }}
    >
      <div>
        <header>
          <h2 id={titleId}>{DETAIL_TITLES[detail.kind]}</h2>
          <button type="button" aria-label="关闭窗口" disabled={locked} onClick={close}>
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** 融合大屏统一顶栏、一句话白话结论栏与现代深色可视化内容矩阵的站点运营指挥大屏。 */
export function OperationsWall({
  data: snapshot,
  issues: actualIssues,
  title,
  site,
  demoMode,
  onDemoChange,
  onOpenAnalytics,
  loading,
  error,
  refresh,
  openWorkspace,
  modules,
  suspended,
  onMarkDone,
  onReopen,
  onSiteChanged,
}: OperationsWallProps) {
  const canPreview = snapshot?.slug === "bellmont-valves";
  const sample = useMemo(
    () => (canPreview && demoMode && snapshot ? buildWallDemo(snapshot) : null),
    [canPreview, demoMode, snapshot],
  );
  const [demoDone, setDemoDone] = useState<string[]>([]);
  const [decisions, setDecisions] = useState<Record<string, { message: string; issue: TodayIssueItem }>>({});
  const data = sample?.data ?? snapshot;
  const admin = !!sample || !!snapshot?.canExecuteAdminActions;
  const scope = (data?.slug ?? "") + (sample ? ":sample" : ":site");

  const [intent, setIntent] = useState<{ scope: string; plan: WallPlan }>();
  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [checkError, setCheckError] = useState("");
  const { orders: rawOrders, receive, activeId, progressError, setReceipts } = useWallOrders(
    data?.slug ?? "",
    !!sample,
    data?.wallOrders,
    submitting,
    refresh,
  );
  const dispatching = submitting || !!activeId;

  const orders = useMemo(
    () =>
      sample
        ? rawOrders.map((order) => {
            const decision = order.review?.id && decisions[order.review.id];
            return decision ? resolvedWallOrder(order, decision.message) : order;
          })
        : rawOrders,
    [rawOrders, sample, decisions],
  );

  const issues = useMemo(() => {
    if (!sample) return buildWallQueue(actualIssues, orders, data?.wallSite);
    const current = sample.issues
      .filter((issue) => !decisions[issue.id])
      .map(
        (issue): TodayIssueItem =>
          demoDone.includes(issue.id) ? { ...issue, kanbanColumn: "done", isLocallyCompleted: true } : issue,
      );
    const completed = Object.values(decisions).map(({ issue }) => issue);
    return buildWallQueue([...completed, ...current], orders, data?.wallSite, true);
  }, [actualIssues, sample, demoDone, orders, decisions, data?.wallSite]);

  const [auto, setAuto] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selected, setSelected] = useState("");
  const [selectedFeedId, setSelectedFeedId] = useState("");
  const [trendSpan, setTrendSpan] = useState<7 | 30>(30);
  const [heatTab, setHeatTab] = useState<"pages" | "engines">("pages");
  const [visibleFeedCount, setVisibleFeedCount] = useState(FEED_BATCH_SIZE);
  const [loadingMoreFeed, setLoadingMoreFeed] = useState(false);
  const [queueHovered, setQueueHovered] = useState(false);
  const [queueFocused, setQueueFocused] = useState(false);
  const [queueManualPause, setQueueManualPause] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const queueScrollRef = useRef<HTMLDivElement>(null);
  const queueSentinelRef = useRef<HTMLDivElement>(null);
  const loadMoreTimerRef = useRef<number | null>(null);
  const loadMoreFeedRef = useRef<() => void>(() => {});
  const hasMoreFeedRef = useRef(false);
  const display = useWallDisplay();
  const expanded = display.mode !== "inline";

  const summary = useMemo(() => groupWallIssues(issues), [issues]);
  const facts = useMemo(() => {
    if (!data) return;
    const current = wallFacts(data, data.wallSite ?? site);
    if (!sample) return current;
    const approved = Object.values(decisions).filter(
      (d) => d.issue.targetModule === "articles" && d.message.startsWith("模拟通过"),
    );
    const followed = decisions["sample-leads"];
    return {
      ...current,
      articleDrafts: issues.filter((item) => item.wallReview?.kind === "articles" && item.kanbanColumn !== "done").length,
      articles: (current.articles ?? 0) + approved.length,
      newInquiries: followed ? 0 : current.newInquiries,
      operations:
        followed && current.operations?.leads
          ? {
              ...current.operations,
              leads: {
                ...current.operations.leads,
                waiting24h: 0,
                oldestHours: undefined,
                contacted: current.operations.leads.contacted + (current.newInquiries ?? 0),
              },
            }
          : current.operations,
    };
  }, [data, site, sample, issues, decisions]);

  const focus = summary.pending.find((issue) => issue.id === selected) ?? summary.pending[0];
  const moduleBriefs = useMemo(
    () => (data && facts ? buildOperatorModuleBriefs(modules, facts, data.analytics, summary.pending, orders) : []),
    [data, facts, modules, summary.pending, orders],
  );
  const navBadges = useMemo(() => {
    const map: Partial<Record<WallModule["key"], OperatorNavBadge>> = {};
    for (const brief of moduleBriefs) {
      if (brief.navBadge) map[brief.key] = brief.navBadge;
    }
    return map;
  }, [moduleBriefs]);

  const trend = useMemo(
    () => (data && facts ? buildOperatorTrendSummary(data.analytics, facts, trendSpan) : null),
    [data, facts, trendSpan],
  );
  const verdict = useMemo(
    () => (data && facts ? buildOperatorVerdict(facts, data.analytics, summary.pending, trendSpan) : null),
    [data, facts, summary.pending, trendSpan],
  );
  const funnel = useMemo(
    () => (data && facts ? buildOperatorFunnel(facts, data.analytics, trendSpan) : null),
    [data, facts, trendSpan],
  );
  const crawlSpotlight = useMemo(
    () => (data && facts ? buildOperatorCrawlSpotlight(data.analytics, facts) : null),
    [data, facts],
  );
  const feedItems = useMemo(
    () => (data && facts ? buildOperatorFeedItems(issues, data.analytics, facts) : []),
    [issues, data, facts],
  );
  const dimensions = useMemo(
    () => (data ? buildOperatorDimensionBars(data.analytics) : []),
    [data],
  );
  const leadForm = useMemo(() => (data ? describeLeadFormStatus(data.analytics) : null), [data]);

  const periodData = useMemo(
    () =>
      data && facts
        ? wallPeriod(data.analytics.lifecycleTimeline.daily, facts.totalInquiries !== null, trendSpan)
        : null,
    [data, facts, trendSpan],
  );
  const recentSpan = periodData?.days ?? [];
  const visitsDelta = periodData ? wallComparison(periodData, "visits") : null;
  const crawlsDelta = periodData ? wallComparison(periodData, "crawls") : null;

  const statuses = facts ? statusFields(facts) : [];
  const lastTime =
    data && new Date(data.generatedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const group = detail?.kind === "tasks" ? detail.group : undefined;
  const taskList = group ? summary.groups[group] : summary.all;
  const completedSummary = summary.groups.done
    .slice(0, 2)
    .map((item) => item.title.replace(/^完成\s*/, ""))
    .join(" · ");
  const latestBulletin = completedSummary || data?.activities[0]?.text;

  useWallRefresh(!suspended && auto && !loading && !detail && !dispatching && !reviewing, refresh, data?.generatedAt);

  // 绑定 F 键切换大屏全屏，在输入法、输入框或弹窗打开时自动让位。
  useEffect(() => {
    if (suspended) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== "f" && event.key !== "F") return;
      if (document.querySelector(".sf-wall-detail[open]")) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']"))
      ) {
        return;
      }
      event.preventDefault();
      void display.toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [suspended, display]);

  /** 切换数据源前清空演练状态。 */
  function changeSource(next: boolean) {
    if (next === !!sample || dispatching || reviewing) return;
    setDetail(null);
    setSelected("");
    setIntent(undefined);
    setReceipts([]);
    setDemoDone([]);
    setDecisions({});
    onDemoChange(next);
  }

  /** 真实站点写入后刷新大屏。 */
  async function syncAfterAction() {
    await refresh();
    onSiteChanged?.();
  }

  /** 区分真实审批与演示审批。 */
  function reviewFor(issue: TodayIssueItem) {
    if (issue.kanbanColumn === "done") return;
    return sample ? issue.wallReview : issueReview(issue, data?.wallSite?.candidate_id || data?.wallSite?.forge_candidate);
  }

  /** 点击待办条目：待审类直接打开审核窗口，其他项高亮焦点。 */
  function selectIssue(issue: TodayIssueItem, openDetail = false) {
    if (issue.kanbanColumn !== "done") setSelected(issue.id);
    const target = reviewFor(issue);
    if (target) setDetail({ kind: "review", review: target, orderId: issue.wallOrderId });
    else if (issue.wallOrderId && !issue.wallReview) actions.onReport(issue.wallOrderId);
    else if (openDetail) setDetail({ kind: "issue", issue, group });
  }

  /** 主行动按钮：审核类进复核，其余交给 AI 派单。 */
  function assign(issue: TodayIssueItem) {
    if (reviewFor(issue) || issue.wallOrderId) selectIssue(issue);
    else if (!dispatching) actions.onPlan(planIssue(issue, admin));
  }

  /** 标记今日已办结或移回待办。 */
  function toggleDone(issue: TodayIssueItem) {
    if (sample) {
      setDemoDone((prev) => (issue.isLocallyCompleted ? prev.filter((id) => id !== issue.id) : [...prev, issue.id]));
    } else if (issue.isLocallyCompleted) {
      onReopen(issue.id);
    } else {
      onMarkDone(issue);
    }
    if (issue.isLocallyCompleted) setSelected(issue.id);
    setDetail(null);
  }

  const actions: OrderActions = {
    onPlan: (plan) => {
      if (dispatching) return;
      setDetail(null);
      setIntent({ scope, plan: { ...plan } });
    },
    onReview: (review, orderId) => setDetail({ kind: "review", review, orderId }),
    onReport: (orderId) => {
      setCheckError("");
      setDetail({ kind: "receipt", orderId });
    },
    onIssue: (id) => {
      const issue = issues.find((item) => item.id === id);
      setDetail(issue ? { kind: "issue", issue } : { kind: "tasks" });
    },
  };

  const current = detail?.kind === "issue" ? detail.issue : undefined;
  const review = current && reviewFor(current);
  const canClose =
    current &&
    !review &&
    current.kanbanColumn !== "done" &&
    (sample ||
      (current.baseColumn !== "approval" &&
        (!current.exceptionCard || current.exceptionCard.actionKind === "open_module") &&
        !current.id.startsWith("todo-")));
  const viewed =
    detail && "orderId" in detail && detail.orderId ? orders.find((order) => order.id === detail.orderId) : undefined;
  const simulated =
    sample && detail?.kind === "review"
      ? summary.pending.find((item) => item.wallReview?.id && item.wallReview.id === detail.review.id)
      : undefined;

  /** 模拟演示回写。 */
  function decideDemo(message: string) {
    const key = simulated?.wallReview?.id;
    if (!sample || !simulated || !key) return;
    setDecisions((prev) => ({
      ...prev,
      [key]: {
        message,
        issue: {
          ...simulated,
          title: message,
          kanbanColumn: "done",
          isAutoCompleted: true,
          how: "已完成模拟处理。",
        },
      },
    }));
    setDetail(null);
  }

  /** 确认人工复核。 */
  async function checkReport(order: OperationsWallOrder) {
    if (!data || order.status !== "manual" || reviewing || dispatching) return;
    setReviewing(true);
    setCheckError("");
    try {
      receive([sample ? checkedWallReport(order) : await acknowledgeWallReport(data.slug, order.id)]);
      if (!sample) await refresh();
      setDetail(null);
    } catch (cause) {
      setCheckError(cause instanceof Error ? cause.message : "未能记录复核，请重试。");
    } finally {
      setReviewing(false);
    }
  }

  /** 打开完整看板或数据分析页。 */
  function open(module?: MaintenanceDrawerModule, issue?: TodayIssueItem) {
    setDetail(null);
    if (expanded) display.leave();
    if (module === "analytics") onOpenAnalytics(trendSpan);
    else if (!sample || (!module && !issue)) openWorkspace(module, issue);
  }

  /** 点击顶部六模块导航或状态灯，直接切入对应模块工作区。 */
  function enterModule(module: WallModule["key"]) {
    setDetail(null);
    if (expanded) display.leave();
    openWorkspace(module);
  }

  const healthGrade = facts ? operatorHealthGrade(facts.score) : null;
  const effectiveHeatTab: "pages" | "engines" =
    heatTab === "pages" && crawlSpotlight && !crawlSpotlight.pages.length && crawlSpotlight.engines.length
      ? "engines"
      : heatTab;

  const visibleFeedItems = useMemo(
    () => feedItems.slice(0, visibleFeedCount),
    [feedItems, visibleFeedCount],
  );
  const hasMoreFeed = visibleFeedCount < feedItems.length;

  // 切换站点或数据源时重置滚动清单批次与选中态。
  useEffect(() => {
    setVisibleFeedCount(FEED_BATCH_SIZE);
    setSelectedFeedId("");
    setLoadingMoreFeed(false);
    if (loadMoreTimerRef.current !== null) {
      window.clearTimeout(loadMoreTimerRef.current);
      loadMoreTimerRef.current = null;
    }
    if (queueScrollRef.current) queueScrollRef.current.scrollTop = 0;
  }, [scope]);

  /** 分批追加更多真实待办与巡检清单，支持滚动触底与点击兜底加载。 */
  function loadMoreFeed() {
    if (!hasMoreFeed || loadingMoreFeed) return;
    setLoadingMoreFeed(true);
    if (loadMoreTimerRef.current !== null) window.clearTimeout(loadMoreTimerRef.current);
    loadMoreTimerRef.current = window.setTimeout(() => {
      setVisibleFeedCount((prev) => Math.min(feedItems.length, prev + FEED_BATCH_SIZE));
      setLoadingMoreFeed(false);
      loadMoreTimerRef.current = null;
    }, 140);
  }

  // 在滚动容器内使用 IntersectionObserver，滚到接近底部自动追加下一批清单。
  useEffect(() => {
    const root = queueScrollRef.current;
    const sentinel = queueSentinelRef.current;
    if (!root || !sentinel || !hasMoreFeed || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreFeed();
        }
      },
      { root, rootMargin: "48px 0px", threshold: 0.05 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  });

  useEffect(
    () => () => {
      if (loadMoreTimerRef.current !== null) window.clearTimeout(loadMoreTimerRef.current);
    },
    [],
  );

  // 监听系统减少动态效果偏好。
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(media.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  loadMoreFeedRef.current = loadMoreFeed;
  hasMoreFeedRef.current = hasMoreFeed;
  const queueAutoPaused =
    queueHovered || queueFocused || queueManualPause || reducedMotion || suspended || Boolean(detail);

  // 右栏待办清单自动平滑滚动，触底自动追加下一批清单，鼠标悬停或键盘聚焦立即暂停。
  useEffect(() => {
    if (queueAutoPaused || feedItems.length === 0) return;
    let frameId = 0;
    let lastTime = 0;
    let carry = 0;
    let bottomHoldUntil = 0;
    const pxPerSec = 22;

    const step = (now: number) => {
      const el = queueScrollRef.current;
      if (!el) return;
      if (!lastTime) {
        lastTime = now;
        frameId = window.requestAnimationFrame(step);
        return;
      }
      const dt = Math.min(80, Math.max(0, now - lastTime));
      lastTime = now;

      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll > 2) {
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40 && hasMoreFeedRef.current) {
          loadMoreFeedRef.current();
        }
        if (el.scrollTop >= maxScroll - 1 && !hasMoreFeedRef.current) {
          if (!bottomHoldUntil) bottomHoldUntil = now + 1500;
          if (now >= bottomHoldUntil) {
            el.scrollTop = 0;
            carry = 0;
            bottomHoldUntil = 0;
          }
        } else {
          bottomHoldUntil = 0;
          carry += (pxPerSec * dt) / 1000;
          const whole = Math.floor(carry);
          if (whole >= 1) {
            el.scrollTop = Math.min(maxScroll, el.scrollTop + whole);
            carry -= whole;
          }
        }
      } else if (hasMoreFeedRef.current) {
        loadMoreFeedRef.current();
      }
      frameId = window.requestAnimationFrame(step);
    };

    frameId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frameId);
  }, [queueAutoPaused, feedItems.length]);

  /** 点击滚动清单中的任意一项：联动顶部焦点卡，待审项直接打开审核弹窗。 */
  function selectFeedItem(item: OperatorFeedItem) {
    setSelectedFeedId(item.id);
    if (item.issue) {
      selectIssue(item.issue);
    }
  }

  const activeFeedItem =
    feedItems.find((item) => item.id === selectedFeedId) ??
    (focus ? feedItems.find((item) => item.issue?.id === focus.id) : undefined) ??
    feedItems[0];
  const spotlightIssue = activeFeedItem?.issue;
  const focusReviewable = !!(spotlightIssue && (reviewFor(spotlightIssue) || spotlightIssue.wallOrderId));

  return (
    <section
      ref={display.screen}
      className="sf-wall sf-screen"
      hidden={suspended}
      data-mode={display.mode}
      aria-label="站点运营可视化大屏"
      data-source={sample ? "sample" : "site"}
    >
      <div className="sf-screen-shell">
        {/* ── 保留 #1：统一深色大屏顶栏（站点 | 7 项居中导航 | 周期/工具/时钟） ── */}
        <header className="sf-screen-hd" data-has-preview={canPreview ? "true" : undefined}>
          <div className="sf-hd-brand">
            <div className="sf-site-row">
              <h1 className="sf-site-name" title={title}>
                {title}
              </h1>
              {facts && (
                <button
                  type="button"
                  className="sf-status-pill"
                  data-tone={facts.online ? "ok" : "warn"}
                  onClick={() => setDetail({ kind: "status" })}
                  title="查看站点基础概况"
                >
                  <i aria-hidden="true" />
                  {facts.online ? `已上线 · ${facts.pages} 页` : facts.draft ? "待上线 · 有草稿" : `未上线 · ${facts.pages} 页`}
                </button>
              )}
            </div>
            <div className="sf-hd-meta">
              <span>{lastTime ? `更新于 ${lastTime}` : "实时监测中"}</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                className="sf-meta-auto"
                role="switch"
                aria-checked={auto}
                title="切换每分钟自动刷新"
                onClick={() => setAuto((v) => !v)}
              >
                {auto ? "自动刷新" : "已暂停自动刷新"}
              </button>
            </div>
          </div>

          <WallTopNav
            modules={modules}
            active="overview"
            badges={navBadges}
            variant="inline"
            className="sf-screen-nav"
            onSelectOverview={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            onSelectModule={enterModule}
          />

          <div className="sf-hd-right">
            <div className="sf-seg" role="group" aria-label="选择统计周期">
              <button
                type="button"
                aria-label="近 7 天"
                aria-pressed={trendSpan === 7}
                onClick={() => setTrendSpan(7)}
              >
                7天
              </button>
              <button
                type="button"
                aria-label="近 30 天"
                aria-pressed={trendSpan === 30}
                onClick={() => setTrendSpan(30)}
              >
                30天
              </button>
            </div>

            {canPreview && (
              <div className="sf-seg" role="group" aria-label="切换数据源">
                <button
                  type="button"
                  disabled={dispatching}
                  aria-pressed={!sample}
                  onClick={() => changeSource(false)}
                >
                  本站
                </button>
                <button
                  type="button"
                  disabled={dispatching}
                  aria-pressed={!!sample}
                  onClick={() => changeSource(true)}
                >
                  演示
                </button>
              </div>
            )}

            <button
              type="button"
              className="sf-icon-btn is-square"
              onClick={() => void refresh()}
              disabled={loading || dispatching}
              title={lastTime ? `刷新数据（上次 ${lastTime}）` : "刷新数据"}
              aria-label="刷新大屏数据"
            >
              <RefreshCw className={loading ? "sf-wall-rotating" : ""} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="sf-icon-btn"
              onClick={() => setDetail({ kind: "orders" })}
              title="查看 AI 派单记录"
            >
              <ClipboardList aria-hidden="true" />
              <span>派单</span>
              {orders.length > 0 && <em className="sf-hd-count">{orders.length}</em>}
            </button>

            <button
              ref={display.button}
              type="button"
              className="sf-icon-btn is-fs"
              aria-pressed={expanded}
              title={expanded ? "退出全屏（Esc / F）" : "全屏展示（F）"}
              onClick={() => void display.toggle()}
            >
              {expanded ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
              <span>{expanded ? "退出" : "全屏"}</span>
            </button>

            {!suspended && <WallClock />}
          </div>
        </header>

        {error && data && (
          <div className="sf-screen-warn" role="status">
            <AlertCircle size={14} aria-hidden="true" />
            刷新失败，当前为 {lastTime} 快照：{error}
          </div>
        )}

        {!data || !facts || !trend || !verdict ? (
          <div className="sf-screen-empty" role="status">
            <p>{error || (loading ? "正在加载运营大屏数据…" : "暂无运营大屏数据")}</p>
            {!loading && (
              <button type="button" className="sf-screen-cta" onClick={() => void refresh()}>
                重新加载
              </button>
            )}
          </div>
        ) : (
          <div className="sf-screen-stage">
            {/* ── 保留 #2：全宽紧凑一句话白话结论条 ── */}
            <section className="sf-verdict" data-tone={verdict.tone} aria-label="站点运营一句话结论">
              <span className="sf-verdict-tag" data-tone={verdict.tone}>
                {verdict.tag}
              </span>
              <p className="sf-verdict-main">
                {verdict.leadText}
                <em>{verdict.highlightText}</em>
                {verdict.tailText}
              </p>
              <p className="sf-verdict-next" title={verdict.topActions.join(" · ")}>
                {verdict.topActions.length > 0 ? (
                  <>
                    <span>今天先做：</span>
                    {verdict.topActions.map((act, idx) => (
                      <b key={act}>
                        {CIRCLE_NUMS[idx] ?? `${idx + 1}.`} {act}
                      </b>
                    ))}
                  </>
                ) : (
                  <span>当前无紧急待办，可继续更新内容扩大搜索覆盖</span>
                )}
              </p>
            </section>

            {/* ── 第一层：4 张现代深色发光 KPI 瓷砖（联动顶栏 7 天 / 30 天） ── */}
            <section className="sf-screen-kpis" aria-label="核心经营大数">
              <button
                type="button"
                className="sf-kpi-tile"
                data-accent="mint"
                onClick={() => enterModule("analytics")}
              >
                <div className="sf-kpi-copy">
                  <span className="sf-kpi-name">近 {trendSpan} 天客户询盘</span>
                  <div className="sf-kpi-num-row">
                    {trend.inquiriesTotal !== null ? (
                      <>
                        <strong>{trend.inquiriesTotal.toLocaleString("zh-CN")}</strong>
                        <small>条</small>
                      </>
                    ) : trend.collected ? (
                      <>
                        <strong>0</strong>
                        <small>条</small>
                      </>
                    ) : (
                      <strong className="is-word">暂无询盘</strong>
                    )}
                    {(facts.newInquiries ?? 0) > 0 && (
                      <span className="sf-chip" data-tone="urgent">
                        {facts.newInquiries} 待回复
                      </span>
                    )}
                  </div>
                  <span className="sf-kpi-sub">
                    {(facts.newInquiries ?? 0) > 0
                      ? `累计 ${facts.totalInquiries ?? facts.newInquiries} 条 · 请优先跟进`
                      : trend.inquiriesTotal && trend.inquiriesTotal > 0
                        ? `其中 AI 推荐 ${trend.aiInquiriesTotal ?? 0} 条`
                        : leadForm?.label ?? "询盘表单监测中"}
                  </span>
                </div>
                <MiniSparkline values={recentSpan.map((d) => d.inquiriesCount)} color="#34d399" bars />
              </button>

              <button
                type="button"
                className="sf-kpi-tile"
                data-accent="cyan"
                onClick={() => enterModule("analytics")}
              >
                <div className="sf-kpi-copy">
                  <span className="sf-kpi-name">近 {trendSpan} 天真人访客</span>
                  <div className="sf-kpi-num-row">
                    {trend.collected && trend.visitsTotal !== null ? (
                      <>
                        <strong>{trend.visitsTotal.toLocaleString("zh-CN")}</strong>
                        <small>人次</small>
                      </>
                    ) : (
                      <strong className="is-word">暂未采集</strong>
                    )}
                    {visitsDelta && (
                      <span className="sf-chip" data-tone={visitsDelta.delta < 0 ? "warn" : "ok"}>
                        {visitsDelta.label}
                      </span>
                    )}
                  </div>
                  <span className="sf-kpi-sub">
                    {trend.collected && trend.visitsTotal !== null
                      ? `日均 ${trend.dailyAvgVisits ?? 0} 人次 · 近 ${trendSpan} 天已采集`
                      : "上线接入统计后实时展示"}
                  </span>
                </div>
                <MiniSparkline
                  values={recentSpan.map((d) => (d.trafficCollected ? d.humanHits : null))}
                  color="#38bdf8"
                />
              </button>

              <button
                type="button"
                className="sf-kpi-tile"
                data-accent="violet"
                onClick={() => enterModule("analytics")}
              >
                <div className="sf-kpi-copy">
                  <span className="sf-kpi-name">谷歌 & AI 引擎抓取</span>
                  <div className="sf-kpi-num-row">
                    {trend.collected && trend.crawlsTotal !== null ? (
                      <>
                        <strong>{trend.crawlsTotal.toLocaleString("zh-CN")}</strong>
                        <small>次</small>
                      </>
                    ) : (
                      <strong className="is-word">暂未采集</strong>
                    )}
                    {crawlsDelta && (
                      <span className="sf-chip" data-tone={crawlsDelta.delta < 0 ? "warn" : "blue"}>
                        {crawlsDelta.label}
                      </span>
                    )}
                  </div>
                  <span className="sf-kpi-sub">
                    {trend.collected && trend.crawlsTotal !== null
                      ? "搜索引擎与 AI 主动读取页面"
                      : "暂未捕获搜索引擎抓取日志"}
                  </span>
                </div>
                <MiniSparkline
                  values={recentSpan.map((d) => (d.trafficCollected ? d.botHits : null))}
                  color="#a78bfa"
                />
              </button>

              <button
                type="button"
                className="sf-kpi-tile"
                data-accent={facts.blockers > 0 ? "hot" : "ok"}
                onClick={() => enterModule("seo-geo")}
              >
                <div className="sf-kpi-copy">
                  <span className="sf-kpi-name">网站综合健康度</span>
                  <div className="sf-kpi-num-row">
                    <strong>{facts.score}</strong>
                    <small>分</small>
                    {healthGrade && (
                      <span className="sf-chip" data-tone={healthGrade.tone}>
                        {healthGrade.label}
                      </span>
                    )}
                  </div>
                  <span className="sf-kpi-sub">
                    {facts.blockers > 0
                      ? `${facts.blockers} 项必改问题待修 · 共 ${facts.pages} 页`
                      : facts.warnings > 0
                        ? `无严重阻断 · ${facts.warnings} 项可优化`
                        : `基础体检全部通过 · 共 ${facts.pages} 页`}
                  </span>
                </div>
                <div className="sf-kpi-meter" aria-hidden="true">
                  <div className="sf-kpi-gates">
                    {data.analytics.eightLayer.layers.map((layer) => (
                      <i key={layer.id} data-passed={layer.gatePassed} />
                    ))}
                  </div>
                  <span>{facts.passed}/{facts.layers} 项通过</span>
                </div>
              </button>
            </section>

            {/* ── 第二层：全宽三栏数据可视化主舞台（左仪表+状态灯 / 中核心大趋势+双小图 / 右今日作战雷达） ── */}
            <div className="sf-screen-grid">
              {/* 左栏：健康圆环仪表盘 + 六大模块状态灯阵 */}
              <div className="sf-screen-col">
                <section className="sf-panel sf-health-panel" aria-label="网站健康仪表盘">
                  <header className="sf-panel-head">
                    <h2>网站健康仪表盘</h2>
                    <button type="button" className="sf-panel-link" onClick={() => enterModule("seo-geo")}>
                      去优化 <ChevronRight aria-hidden="true" />
                    </button>
                  </header>
                  <div className="sf-health-body">
                    {healthGrade && (
                      <HealthRingGauge score={facts.score} label={healthGrade.label} tone={healthGrade.tone} />
                    )}
                    <div className="sf-dim-bars">
                      {dimensions.map((dim) => (
                        <div key={dim.id} className="sf-dim-row" title={dim.hint}>
                          <div className="sf-dim-top">
                            <span>{dim.label}</span>
                            <strong data-tone={dim.tone}>{dim.score} 分</strong>
                          </div>
                          <div className="sf-dim-track">
                            <i data-tone={dim.tone} style={{ width: `${dim.score}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                <section className="sf-panel sf-status-grid-panel" aria-label="六个模块运行状态灯">
                  <header className="sf-panel-head">
                    <h2>六大板块实时状态</h2>
                    <span className="sf-panel-hint">点任意块进入</span>
                  </header>
                  <div className="sf-lamp-grid">
                    {moduleBriefs.map((brief) => {
                      const Icon = WALL_ICONS[brief.key];
                      const activeOrder = brief.order && isWallOrderActive(brief.order);
                      return (
                        <button
                          key={brief.key}
                          type="button"
                          className="sf-lamp-tile"
                          data-tone={activeOrder ? "blue" : brief.tone}
                          title={brief.summary}
                          onClick={() => enterModule(brief.key)}
                        >
                          <div className="sf-lamp-top">
                            <Icon aria-hidden="true" />
                            <span>{brief.shortName}</span>
                            <i className="sf-lamp-dot" aria-hidden="true" />
                          </div>
                          <strong className="sf-lamp-val">{brief.metric}</strong>
                          <span className="sf-lamp-sub">
                            {activeOrder ? (
                              <>
                                <LoaderCircle className="sf-wall-rotating" aria-hidden="true" />
                                AI 处理中
                              </>
                            ) : (
                              brief.statusLabel
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* 中栏：近 N 天获客趋势大图 + 底部双联小可视化 */}
              <div className="sf-screen-col sf-screen-col-center">
                <section className="sf-panel sf-chart-panel" aria-label="访客与询盘实时走势">
                  <header className="sf-panel-head">
                    <div className="sf-panel-title-wrap">
                      <h2>访客与询盘实时走势</h2>
                      <span className="sf-panel-summary">
                        {trend.hasTraffic || trend.hasInquiries
                          ? `真人 ${trend.visitsTotal ?? 0} · 谷歌/AI ${trend.crawlsTotal ?? 0} · 询盘 ${trend.inquiriesTotal ?? 0}`
                          : "等待线上访客数据进入"}
                      </span>
                    </div>
                    <span className="sf-panel-hint">近 {trendSpan} 天</span>
                  </header>

                  {trend.hasTraffic || trend.hasInquiries ? (
                    <BigScreenTrendChart trend={trend} />
                  ) : (
                    <div className="sf-cold-visual">
                      <div className="sf-cold-nodes">
                        <div className="sf-cold-node" data-ok={true}>
                          <b>01</b>
                          <strong>页面已生成</strong>
                          <span>{facts.pages} 页 · {facts.products ?? 0} 款产品</span>
                        </div>
                        <i className="sf-cold-line" aria-hidden="true" />
                        <div className="sf-cold-node" data-ok={!!leadForm?.ok}>
                          <b>02</b>
                          <strong>询盘表单检测</strong>
                          <span>{leadForm?.label ?? "待检测"}</span>
                        </div>
                        <i className="sf-cold-line" aria-hidden="true" />
                        <div className="sf-cold-node" data-ok={facts.online}>
                          <b>03</b>
                          <strong>{facts.online ? "等待客户来访" : "等待正式上线"}</strong>
                          <span>{facts.online ? "已就绪，访客进入后实时绘线" : "预览确认后即可上线统计"}</span>
                        </div>
                      </div>
                      <p className="sf-cold-note">{trend.takeaway}</p>
                    </div>
                  )}
                </section>

                {/* 中栏底部：获客转化漏斗 + 谷歌/AI 抓取热榜（热门页面 / 来访引擎） */}
                <div className="sf-sub-row">
                  <section className="sf-panel sf-mini-panel sf-funnel-panel" aria-label="获客转化漏斗">
                    <header className="sf-panel-head">
                      <h2>获客转化漏斗</h2>
                      <button
                        type="button"
                        className="sf-panel-link"
                        onClick={() =>
                          facts.inquirySources.length ? setDetail({ kind: "sources" }) : enterModule("analytics")
                        }
                      >
                        转化率 {trend.conversionRateLabel} <ChevronRight aria-hidden="true" />
                      </button>
                    </header>

                    {funnel && (
                      <>
                        <div className="sf-funnel-flow">
                          {funnel.nodes.map((node, idx) => {
                            const shortLabel =
                              node.id === "crawl" ? "被搜到" : node.id === "visit" ? "来看站" : "留询盘";
                            const shortUnit =
                              node.valueText === "未采集"
                                ? "待统计"
                                : node.id === "crawl"
                                  ? "次抓取"
                                  : node.id === "visit"
                                    ? "人次"
                                    : "条询盘";
                            const arrow = idx < 2 ? funnel.arrows[idx] : null;
                            return (
                              <React.Fragment key={node.id}>
                                <button
                                  type="button"
                                  className="sf-funnel-node"
                                  data-state={node.state}
                                  title={`${node.label}：${node.valueText}${node.unit}`}
                                  onClick={() => enterModule(node.id === "crawl" ? "seo-geo" : "analytics")}
                                >
                                  <span className="sf-funnel-k">{shortLabel}</span>
                                  <strong className="sf-funnel-v">{node.valueText}</strong>
                                  <span className="sf-funnel-u">{shortUnit}</span>
                                </button>
                                {arrow && (
                                  <div
                                    className="sf-funnel-arrow"
                                    data-broken={arrow.broken ? "true" : undefined}
                                    title={arrow.reason}
                                    aria-hidden="true"
                                  >
                                    <i />
                                  </div>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </div>
                        <div className="sf-funnel-foot">
                          <span>
                            AI 询盘 <b>{trend.aiInquiriesTotal ?? 0}</b> 条
                          </span>
                          {funnel.arrows[1].broken ? (
                            <span className="sf-funnel-alert">卡点：{funnel.arrows[1].reason ?? "没人留言"}</span>
                          ) : funnel.arrows[0].broken ? (
                            <span className="sf-funnel-alert">卡点：{funnel.arrows[0].reason ?? "尚无抓取"}</span>
                          ) : (
                            <span>{trend.collected ? "全链路监测正常" : "上线后实时追踪"}</span>
                          )}
                        </div>
                      </>
                    )}
                  </section>

                  <section className="sf-panel sf-mini-panel sf-heat-panel" aria-label="热门页面与来访引擎热榜">
                    <header className="sf-panel-head">
                      <h2>{crawlSpotlight?.hasInquiryProducts && effectiveHeatTab === "pages" ? "热询产品" : "来访热榜"}</h2>
                      <div className="sf-mini-tabs" role="group" aria-label="切换热榜维度">
                        <button
                          type="button"
                          aria-pressed={effectiveHeatTab === "pages"}
                          onClick={() => setHeatTab("pages")}
                        >
                          {crawlSpotlight?.hasInquiryProducts ? "热询产品" : "热门页"}
                        </button>
                        <button
                          type="button"
                          aria-pressed={effectiveHeatTab === "engines"}
                          onClick={() => setHeatTab("engines")}
                        >
                          来访引擎
                        </button>
                      </div>
                    </header>

                    {crawlSpotlight && (
                      <div className="sf-heat-body">
                        {effectiveHeatTab === "pages" ? (
                          crawlSpotlight.pages.length > 0 ? (
                            <div className="sf-heat-list">
                              {crawlSpotlight.pages.slice(0, 3).map((bar) => (
                                <button
                                  key={bar.id}
                                  type="button"
                                  className="sf-heat-row"
                                  title={bar.subLabel ? `${bar.label}（${bar.subLabel}）` : bar.label}
                                  onClick={() => enterModule(bar.moduleKey)}
                                >
                                  <div className="sf-heat-top">
                                    <span className="sf-heat-name">{bar.label}</span>
                                    <strong data-tone={bar.tone}>{bar.valueText}</strong>
                                  </div>
                                  <div className="sf-dim-track">
                                    <i data-tone={bar.tone} style={{ width: `${Math.round(bar.ratio * 100)}%` }} />
                                  </div>
                                </button>
                              ))}
                            </div>
                          ) : (
                            <div className="sf-heat-empty">
                              <span>暂未捕获页面抓取明细</span>
                              <button type="button" className="sf-panel-link" onClick={() => setHeatTab("engines")}>
                                查看引擎状态 <ChevronRight aria-hidden="true" />
                              </button>
                            </div>
                          )
                        ) : (
                          <div className="sf-heat-list">
                            {crawlSpotlight.engines.slice(0, 3).map((bar) => (
                              <button
                                key={bar.id}
                                type="button"
                                className="sf-heat-row"
                                title={bar.subLabel ? `${bar.label} · ${bar.subLabel}` : bar.label}
                                onClick={() => enterModule(bar.moduleKey)}
                              >
                                <div className="sf-heat-top">
                                  <span className="sf-heat-name">{bar.label}</span>
                                  <strong data-tone={bar.tone}>{bar.valueText}</strong>
                                </div>
                                <div className="sf-dim-track">
                                  <i data-tone={bar.tone} style={{ width: `${Math.round(bar.ratio * 100)}%` }} />
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="sf-heat-foot">
                          <span>已拦 {crawlSpotlight.blockedTrainersCount}/6 类 AI 训练爬虫</span>
                          <button type="button" className="sf-panel-link" onClick={() => enterModule("analytics")}>
                            看明细 <ChevronRight aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                </div>
              </div>

              {/* 右栏：今日作战焦点 + 无限滚动加载的待办清单 */}
              <div className="sf-screen-col">
                <section
                  className="sf-panel sf-focus-panel"
                  data-tone={activeFeedItem?.tone ?? "ok"}
                  aria-label="当前聚焦处理事项"
                >
                  <header className="sf-panel-head">
                    <span className="sf-chip" data-tone={activeFeedItem?.tone ?? "ok"}>
                      {activeFeedItem ? `当前聚焦 · ${activeFeedItem.badge}` : "今日队列已清空"}
                    </span>
                    {activeFeedItem && <span className="sf-panel-hint">{activeFeedItem.moduleLabel}</span>}
                  </header>

                  {activeFeedItem ? (
                    <>
                      <h3 className="sf-focus-title" title={activeFeedItem.headline}>
                        {activeFeedItem.headline}
                      </h3>
                      <div className="sf-focus-brief">
                        <p>
                          <b>影响</b>
                          <span>{activeFeedItem.impact}</span>
                        </p>
                        <p>
                          <b>建议</b>
                          <span>{activeFeedItem.step}</span>
                        </p>
                      </div>
                      <div className="sf-focus-btns">
                        {spotlightIssue ? (
                          <button
                            type="button"
                            className="sf-screen-cta"
                            disabled={dispatching && !focusReviewable}
                            onClick={() => assign(spotlightIssue)}
                          >
                            {focusReviewable ? (
                              <>
                                <ClipboardList aria-hidden="true" />
                                去核对处理
                              </>
                            ) : (
                              <>
                                <Send aria-hidden="true" />
                                让 AI 处理
                              </>
                            )}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="sf-screen-cta"
                            onClick={() => enterModule(activeFeedItem.moduleKey)}
                          >
                            <Send aria-hidden="true" />
                            {activeFeedItem.actionLabel}
                          </button>
                        )}
                        <button
                          type="button"
                          className="sf-screen-ghost"
                          onClick={() => enterModule(activeFeedItem.moduleKey)}
                        >
                          进板块
                        </button>
                        {spotlightIssue && (
                          <button
                            type="button"
                            className="sf-screen-ghost"
                            onClick={() => setDetail({ kind: "issue", issue: spotlightIssue })}
                          >
                            详情
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="sf-focus-clear">
                      <CheckCircle2 aria-hidden="true" />
                      <div>
                        <strong>暂无紧急待办</strong>
                        <p>当前站点状态稳定，可发布新文章或关注询盘走势。</p>
                      </div>
                    </div>
                  )}
                </section>

                <section
                  className="sf-panel sf-queue-panel"
                  aria-label="自动滚动待办清单"
                  data-paused={queueAutoPaused ? "true" : undefined}
                  onMouseEnter={() => setQueueHovered(true)}
                  onMouseLeave={() => setQueueHovered(false)}
                  onFocusCapture={() => setQueueFocused(true)}
                  onBlurCapture={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setQueueFocused(false);
                    }
                  }}
                >
                  <header className="sf-panel-head">
                    <div className="sf-queue-head-left">
                      <h2>待办清单</h2>
                      <span
                        className="sf-queue-counts"
                        title={`必改 ${summary.groups.critical.length} · 待审 ${summary.groups.approval.length} · 已加载 ${visibleFeedItems.length}/${feedItems.length}`}
                      >
                        {summary.groups.critical.length > 0 && (
                          <b className="is-hot">必{summary.groups.critical.length}</b>
                        )}
                        {summary.groups.approval.length > 0 && (
                          <b className="is-warn">审{summary.groups.approval.length}</b>
                        )}
                        <b>
                          {visibleFeedItems.length}/{feedItems.length}
                        </b>
                      </span>
                    </div>
                    <div className="sf-queue-head-right">
                      <button
                        type="button"
                        className="sf-queue-scroll-pill"
                        data-paused={queueAutoPaused ? "true" : undefined}
                        aria-pressed={queueManualPause}
                        title={
                          queueManualPause
                            ? "点击恢复自动滚动"
                            : queueHovered || queueFocused
                              ? "鼠标聚焦已暂停（移开后自动恢复）"
                              : "正在自动滚动（悬停或聚焦自动暂停，点击可固定暂停）"
                        }
                        onClick={() => setQueueManualPause((prev) => !prev)}
                      >
                        {queueAutoPaused ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                        <span>{queueAutoPaused ? "已暂停" : "滚动中"}</span>
                      </button>
                      <button type="button" className="sf-panel-link" onClick={() => setDetail({ kind: "tasks" })}>
                        全部 <ChevronRight aria-hidden="true" />
                      </button>
                    </div>
                  </header>

                  <div
                    ref={queueScrollRef}
                    className="sf-queue-list"
                    onScroll={(event) => {
                      const el = event.currentTarget;
                      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 28) {
                        loadMoreFeed();
                      }
                    }}
                  >
                    {visibleFeedItems.length > 0 ? (
                      <>
                        {visibleFeedItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="sf-queue-row"
                            data-column={item.column}
                            aria-pressed={activeFeedItem?.id === item.id}
                            title={`${item.headline}（${item.moduleLabel}）`}
                            onClick={() => selectFeedItem(item)}
                          >
                            <i className="sf-queue-dot" aria-hidden="true" />
                            <span className="sf-queue-tag">{item.badge}</span>
                            <span className="sf-queue-text">{item.headline}</span>
                            {item.issue?.wallOrderId ? (
                              <small className="sf-queue-ai">AI</small>
                            ) : (
                              <small className="sf-queue-act">{item.actionLabel}</small>
                            )}
                            <ChevronRight aria-hidden="true" />
                          </button>
                        ))}
                        <div ref={queueSentinelRef} className="sf-queue-sentinel">
                          {hasMoreFeed ? (
                            <button
                              type="button"
                              className="sf-queue-load-more"
                              disabled={loadingMoreFeed}
                              onClick={loadMoreFeed}
                            >
                              {loadingMoreFeed ? (
                                <>
                                  <LoaderCircle className="sf-wall-rotating" aria-hidden="true" />
                                  正在加载更多清单…
                                </>
                              ) : (
                                <>向下滚动加载更多（还有 {feedItems.length - visibleFeedItems.length} 项）</>
                              )}
                            </button>
                          ) : (
                            <span className="sf-queue-end">
                              <CheckCircle2 size={12} aria-hidden="true" />
                              已加载全部 {feedItems.length} 项运营清单
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="sf-queue-done">
                        <Clock3 size={15} aria-hidden="true" />
                        <span>今日已完成 {summary.groups.done.length} 项，暂无积压</span>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </div>

            {/* ── 第三层：底部深色 AI 指挥球 + 单行实时播报条 ── */}
            <div className="sf-wall-bottom">
              <div className="sf-wall-bulletin">
                <button
                  type="button"
                  aria-label="查看全部运营动态"
                  onClick={() => setDetail({ kind: "activity" })}
                >
                  <strong>{completedSummary ? "最近完成" : "实时播报"}</strong>
                  <span title={latestBulletin}>
                    {latestBulletin || "系统正常运行中，可点左侧 AI 球随时提问或派单"}
                  </span>
                </button>
                <button type="button" onClick={() => setDetail({ kind: "agents" })}>
                  {data.activeAgentsCount} 位 AI 助手在岗
                  <ChevronRight aria-hidden="true" />
                </button>
              </div>

              <WallChat
                key={scope}
                slug={data.slug}
                demo={!!sample}
                focus={focus}
                online={facts.online}
                admin={admin}
                candidate={data.wallSite?.candidate_id || data.wallSite?.forge_candidate}
                intent={intent?.scope === scope ? intent.plan : undefined}
                actions={actions}
                onRecords={() => setDetail({ kind: "orders" })}
                onTasks={() => setDetail({ kind: "tasks" })}
                orders={orders}
                progressError={progressError}
                onBusy={setSubmitting}
                onFinish={syncAfterAction}
                onReceipts={receive}
              />
            </div>
          </div>
        )}
      </div>

      {/* ── 深色大屏原生详情 / 审核 / 派单弹窗 ── */}
      {detail && data && facts && (
        <WallDetail detail={detail} locked={reviewing} close={() => setDetail(null)}>
          {sample && <p role="note">模拟演示模式 · 所有操作不会写入真实站点</p>}

          {detail.kind === "receipt" && viewed && (
            <>
              <h3>{WALL_TASKS[viewed.task].label}</h3>
              <WallReceipt order={viewed} demo={!!sample} admin={admin} actions={actions} expanded />
              {viewed.status === "manual" && (
                <p role="note">确认已复核只记录你已看过这份报告。原有告警会在修复并复查通过后自动消除。</p>
              )}
              {checkError && <p role="alert">{checkError}</p>}
              <footer>
                <button type="button" disabled={reviewing} onClick={() => setDetail({ kind: "orders" })}>
                  全部派单记录
                </button>
                <button type="button" disabled={reviewing} onClick={() => setDetail(null)}>
                  返回大屏
                </button>
                {viewed.status === "manual" && (
                  <button
                    className="sf-wall-present"
                    type="button"
                    disabled={reviewing || dispatching}
                    onClick={() => void checkReport(viewed)}
                  >
                    {reviewing ? "正在记录…" : "确认已复核"}
                  </button>
                )}
              </footer>
            </>
          )}

          {detail.kind === "orders" && (
            <>
              <p>{orders.length ? `最近 ${orders.length} 条 AI 派单回执。` : "暂无派单记录，选择任意模块即可派发任务。"}</p>
              <div className="sf-orders">
                {orders.map((order) => (
                  <WallReceipt key={order.id} order={order} demo={!!sample} admin={admin} actions={actions} />
                ))}
              </div>
              <footer>
                <button
                  className="sf-wall-present"
                  type="button"
                  disabled={dispatching}
                  onClick={() => actions.onPlan({ tasks: [] })}
                >
                  新建派单
                </button>
              </footer>
            </>
          )}

          {detail.kind === "review" && (
            <>
              {viewed && (
                <p className="sf-review-origin">
                  <Sparkles aria-hidden="true" />
                  AI 派单 · {WALL_TASKS[viewed.task].label}
                </p>
              )}
              {viewed && !sample && (
                <details className="sf-review-result">
                  <summary>{viewed.summary}</summary>
                  {viewed.details.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                  {!viewed.details.length && <p>{WALL_TASKS[viewed.task].effect}</p>}
                </details>
              )}
              {sample ? (
                simulated ? (
                  <WallDemoReview
                    review={detail.review}
                    order={viewed}
                    issue={simulated}
                    complete={decideDemo}
                    close={() => setDetail(null)}
                  />
                ) : (
                  <p>这项演示任务已处理。</p>
                )
              ) : (
                <WallReview
                  slug={data.slug}
                  admin={admin}
                  review={detail.review}
                  initialId={viewed?.review?.id}
                  forgeId={data.wallSite?.forge_candidate}
                  dispatching={dispatching}
                  onBusy={setReviewing}
                  onFinish={syncAfterAction}
                  close={() => setDetail(null)}
                />
              )}
            </>
          )}

          {detail.kind === "sources" && (
            <>
              <p>按近 30 天收到的客户询盘统计，渠道来自客户提交时的自动标记。</p>
              <ol className="sf-wall-products">
                {facts.inquirySources.map(({ label, count }) => (
                  <li key={label}>
                    <span>{label}</span>
                    <strong>
                      {count} 条 · {((100 * count) / (facts.latest.inquiries || 1)).toFixed(1)}%
                    </strong>
                    <meter min={0} max={facts.latest.inquiries || 1} value={count} aria-label={label} />
                  </li>
                ))}
              </ol>
              <footer>
                <button type="button" className="sf-wall-present" onClick={() => enterModule("analytics")}>
                  查看数据看板
                </button>
              </footer>
            </>
          )}

          {detail.kind === "products" && (
            <>
              <p>仅统计能匹配在册产品的有效客户询盘。同一条询盘中每款产品只计一次。</p>
              <ol className="sf-wall-products">
                {facts.inquiryProducts.map(({ name, count }, index) => (
                  <li key={index}>
                    <span>{name}</span>
                    <strong>{count} 条</strong>
                    <meter min={0} max={Math.max(count, facts.latest.inquiries ?? 0)} value={count} aria-label={name} />
                  </li>
                ))}
              </ol>
            </>
          )}

          {detail.kind === "status" && (
            <>
              {statuses.map((field) => (
                <p key={field.name}>
                  <strong>{field.name}：</strong>
                  {field.value}
                </p>
              ))}
              {facts.articles != null && (
                <p>
                  <strong>已发文章：</strong>
                  {facts.articles} 篇
                </p>
              )}
              {facts.pendingFaqs != null && (
                <p>
                  <strong>待审 FAQ：</strong>
                  {facts.pendingFaqs} 条
                </p>
              )}
              <p>
                <strong>数据快照：</strong>
                {new Date(data.generatedAt).toLocaleString("zh-CN")}
              </p>
            </>
          )}

          {detail.kind === "events" && (
            <>
              {data.analytics.history.events.length ? (
                <ul className="sf-wall-activity">
                  {data.analytics.history.events.slice(0, 30).map((event) => (
                    <li key={event.id}>
                      <time dateTime={event.at}>{event.date}</time>
                      <div>
                        <strong>{event.title}</strong>
                        {event.summary && event.summary !== event.title && <p>{event.summary}</p>}
                        {!!event.diffs.length && <p>{event.diffs.map((diff) => diff.label).join(" · ")}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>暂无站点变更记录</p>
              )}
              <footer>
                <button type="button" className="sf-wall-present" onClick={() => enterModule("analytics")}>
                  查看数据看板
                </button>
              </footer>
            </>
          )}

          {detail.kind === "activity" && <Activities entries={data.activities} />}

          {detail.kind === "agents" &&
            data.specialists.map((agent) => (
              <button
                type="button"
                className="sf-wall-row"
                key={agent.id}
                onClick={() => setDetail({ kind: "agent", agent })}
              >
                <span>{agent.name}</span>
                <span>
                  {agent.statusLabel} · {agent.metricText}
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
            ))}

          {detail.kind === "tasks" && (
            <>
              <div role="group" aria-label="按任务状态筛选" className="sf-wall-filters">
                <button type="button" aria-pressed={!group} onClick={() => setDetail({ kind: "tasks" })}>
                  全部 {summary.all.length}
                </button>
                {(Object.keys(COLUMNS) as KanbanColumnKey[]).map((key) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={group === key}
                    onClick={() => setDetail({ kind: "tasks", group: key })}
                  >
                    {COLUMNS[key]} {summary.groups[key].length}
                  </button>
                ))}
              </div>
              {taskList.length ? (
                taskList.map((issue) => {
                  const copy = toOperatorIssueCopy(issue, facts);
                  return (
                    <button
                      type="button"
                      className="sf-wall-row"
                      data-column={issue.kanbanColumn}
                      key={issue.id}
                      data-order={issue.wallOrderId}
                      data-review={reviewFor(issue)?.kind}
                      onClick={() => selectIssue(issue, true)}
                    >
                      <span>{copy.badge}</span>
                      <span>{copy.headline}</span>
                      {issue.wallOrderId && (
                        <small className="sf-queue-ai">
                          <Sparkles aria-hidden="true" />
                          AI
                        </small>
                      )}
                      <ChevronRight aria-hidden="true" />
                    </button>
                  );
                })
              ) : (
                <p>当前分类暂无任务</p>
              )}
            </>
          )}

          {detail.kind === "issue" && (
            <>
              <h3>{toOperatorIssueCopy(detail.issue, facts).headline}</h3>
              {detail.issue.targetLabel && <p>涉及范围：{detail.issue.targetLabel}</p>}
              <h4>为什么重要</h4>
              <p>{toOperatorIssueCopy(detail.issue, facts).impact}</p>
              <h4>建议怎么做</h4>
              <p>{toOperatorIssueCopy(detail.issue, facts).step}</p>
              {detail.issue.exceptionCard?.diffLines.map((line, index) => (
                <p key={index} data-change={line.kind}>
                  {line.kind === "remove" ? "− " : line.kind === "add" ? "+ " : ""}
                  {line.text}
                </p>
              ))}
              {canClose && !sample && <p role="note">今日办结只更新本机清单，检测结果仍以复查为准。</p>}
              <footer>
                <button type="button" onClick={() => setDetail({ kind: "tasks", group: detail.group })}>
                  返回任务列表
                </button>
                {detail.issue.isLocallyCompleted || canClose ? (
                  <button type="button" disabled={dispatching} onClick={() => toggleDone(detail.issue)}>
                    {detail.issue.isLocallyCompleted ? "移回待办" : sample ? "模拟办结" : "今日办结"}
                  </button>
                ) : null}
                {!sample && (
                  <button type="button" onClick={() => open(undefined, detail.issue)}>
                    在工作台查看
                  </button>
                )}
                {detail.issue.kanbanColumn !== "done" && (
                  <button
                    className="sf-wall-present"
                    type="button"
                    disabled={dispatching}
                    onClick={() => assign(detail.issue)}
                  >
                    {review ? "核对并处理" : detail.issue.wallOrderId ? "查看报告" : "让 AI 帮忙处理"}
                  </button>
                )}
              </footer>
            </>
          )}

          {detail.kind === "agent" && (
            <>
              <h3>
                {detail.agent.name} · {detail.agent.statusLabel}
              </h3>
              <p>{detail.agent.headline}</p>
              <ul>
                {detail.agent.evidence.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
              <footer>
                <button type="button" onClick={() => setDetail({ kind: "agents" })}>
                  返回助手列表
                </button>
                {!sample && (
                  <button
                    className="sf-wall-present"
                    type="button"
                    onClick={() => open(detail.agent.targetModule)}
                  >
                    查看负责板块
                  </button>
                )}
              </footer>
            </>
          )}
        </WallDetail>
      )}
    </section>
  );
}
