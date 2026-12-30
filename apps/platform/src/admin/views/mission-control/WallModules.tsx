import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight, BarChart3, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Clock3,
  FileText, GitFork, LoaderCircle, Palette, RefreshCw, ScanSearch, SquarePen,
} from "lucide-react";
import type { MaintenanceDrawerModule, OperationsWallOrder, SiteAnalyticsDashboardResponse } from "@siteforge/contracts";
import { isWallOrderActive, WALL_MODULE_NAMES, WALL_TASKS } from "../../../lib/wall-tasks";
import { describeModules } from "./wall-module-summary";
import type { WallFacts } from "./wall-summary";
import type { TodayIssueItem } from "./MissionControlTypes";

type ModuleKey = Exclude<MaintenanceDrawerModule, "self-operate">;
export interface WallModule {
  key: ModuleKey;
  name: string;
  shortName: string;
  agentLabel: string;
}

type ModuleState = ReturnType<typeof describeModules>[ModuleKey];

export const WALL_ICONS = {
  analytics: BarChart3, studio: Palette, "seo-geo": ScanSearch,
  structure: GitFork, articles: FileText, flywheel: RefreshCw,
};

const STAGES = {
  queued: ["排队中", Clock3], running: ["执行中", LoaderCircle], review: ["待审核", SquarePen],
  done: ["已完成", CheckCircle2], manual: ["待复核", CircleAlert], failed: ["执行失败", CircleAlert],
} as const;

/** 只在任务运行时计时，不用估算百分比代替真实进度。 */
function RunningTime({ at }: { at: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(at)) / 1000));
  return <span>{seconds < 1 ? "刚启动" : seconds < 60 ? seconds + " 秒" : Math.floor(seconds / 60) + " 分 " + seconds % 60 + " 秒"}</span>;
}


/** 卡片上的回执与模块入口独立，点击待审回执直接打开对应产物。 */
function ModuleOrder({ order, inspect, admin }: {
  order: OperationsWallOrder; inspect: (order: OperationsWallOrder) => void; admin: boolean;
}) {
  const { status, task, at, batch, review } = order;
  const [stage, Icon] = STAGES[status];
  const active = isWallOrderActive(order);
  const restricted = !admin && review && review.kind !== "leads" && review.kind !== "faq";
  const label = restricted ? "待管理员审核" : order.checkedAt ? "已复核" : review?.kind === "leads" ? "待跟进" : stage;
  const action = restricted ? "查看内容" : status === "failed" ? "查看原因" : status === "manual" ? "去复核"
    : review ? (review.kind === "leads" ? "登记跟进" : "去审核") : "查看结果";
  const time = new Date(order.checkedAt ?? at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const summary = active ? WALL_TASKS[task].label : order.cardSummary || order.summary;
  return <button type="button" className="sf-card-order" data-state={status}
    aria-label={WALL_MODULE_NAMES[order.module] + " · " + label + " · " + (active ? "查看进度" : action)}
    title={WALL_TASKS[task].label + " · " + label + "\n" + order.summary} onClick={() => inspect(order)}>
    <span className="sf-card-status">
      <b><Icon aria-hidden />{label}</b>
      {batch && active && <small>第 {batch.index}/{batch.total} 项</small>}
      {!active && <time dateTime={order.checkedAt ?? at}>{time}</time>}
      <span>{status === "running" ? <RunningTime at={at} /> : status === "queued" ? "查看进度" : action}<ChevronRight aria-hidden /></span>
    </span>
    <span className="sf-card-outcome">{summary}</span>
  </button>;
}

/** 主数与核对项保留站点指标，底行随当前派单变成可独立操作的实时回执。 */
function ModuleCard({ module: { key, name, agentLabel }, state, current, enter, demo, order, inspect, admin }: {
  module: WallModule; state: ModuleState; current?: TodayIssueItem; enter: (key: ModuleKey) => void; demo: boolean;
  order?: OperationsWallOrder; inspect: (order: OperationsWallOrder) => void; admin: boolean;
}) {
  const Icon = WALL_ICONS[key];
  const action = current ?? state.action;
  const heading = demo && key !== "analytics" ? "进入本站真实工作区 · " + name : "进入" + name;
  const summary = state.rows.map(([label, value]) => label + " " + value).join("，");
  return <article className="sf-wall-module" data-module={key} data-column={current?.kanbanColumn} data-state={order?.status}>
    <button className="sf-module-open" type="button" title={heading + "\n" + summary + "\n" + state.next} onClick={() => enter(key)}>
    <span className="sf-wall-module-head">
      <span className="sf-wall-symbol"><Icon aria-hidden /></span>
      <span className="sf-wall-module-name">{name}<small>{agentLabel}</small></span>
      <ArrowUpRight aria-hidden />
    </span>
    <span className="sf-wall-module-kpi" data-tone={state.tone}>
      <strong className={typeof state.value === "number" ? "is-number" : ""}>{state.value}</strong>
      {state.unit && <span>{state.unit}</span>}
      {state.badge && <small>{state.badge}</small>}
    </span>
    <span className="sf-wall-module-details">
      {state.rows.map(([label, value, note]) => <span key={label} title={note || (label + " " + value)}>
        <span>{label}</span><b>{value}</b>
      </span>)}
    </span>
    {!order && <span className="sf-wall-module-notice" data-column={action?.kanbanColumn} title={state.next}>
      <i aria-hidden /><span>{state.next}</span>
    </span>}
    </button>
    {order && <ModuleOrder order={order} inspect={inspect} admin={admin} />}
  </article>;
}

const SIDES = ["left", "right"] as const;
type Side = typeof SIDES[number];

/** 桌面左右独立伸缩，手机让出首屏给趋势和待办，按需打开一组操作。 */
export function WallModules({ modules, analytics, facts, focus, pending, demo, admin, enter, orders, inspect, children }: {
  modules: readonly WallModule[];
  analytics: SiteAnalyticsDashboardResponse;
  pending: readonly TodayIssueItem[];
  facts: WallFacts;
  focus?: TodayIssueItem;
  demo: boolean;
  admin: boolean;
  enter: (key: ModuleKey) => void;
  orders: readonly OperationsWallOrder[];
  inspect: (order: OperationsWallOrder) => void;
  children: ReactNode;
}) {
  const id = useId();
  const main = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [desktop, setDesktop] = useState({ left: true, right: true });
  const [mobile, setMobile] = useState<Side | null>(null);
  useEffect(() => {
    const wall = main.current?.closest(".sf-wall");
    if (!wall) return;
    const resize = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setCompact(entry.contentRect.width <= 760);
    });
    resize.observe(wall);
    return () => resize.disconnect();
  }, []);
  const opened = compact ? { left: mobile === "left", right: mobile === "right" } : desktop;
  const groups = { left: modules.slice(0, 3), right: modules.slice(3) };
  const states = describeModules(facts, analytics, pending);
  if (focus && focus.targetModule !== "self-operate") {
    const card = states[focus.targetModule];
    if (card.action?.id !== focus.id) card.next = focus.title;
  }
  /** 桌面与手机各自保留开合选择，进入专项工具不重置大屏。 */
  function toggle(side: Side) {
    if (compact) setMobile(current => current === side ? null : side);
    else setDesktop(current => ({ ...current, [side]: !current[side] }));
  }

  return <div className="sf-wall-main" ref={main} data-left={opened.left} data-right={opened.right}>
    {SIDES.map(side => {
      const left = side === "left";
      const action = opened[side] ? "收起" : "展开";
      const label = action + (left ? "左侧" : "右侧") + "运营板块";
      const Arrow = opened[side] === left ? ChevronLeft : ChevronRight;
      const current = !opened[side] && groups[side].some(item => item.key === focus?.targetModule);
      const waiting = !opened[side] && orders.some(order => groups[side].some(item => item.key === order.module)
        && (order.review || order.status === "manual" || isWallOrderActive(order)));
      return <button type="button" className="sf-wall-handle" key={side} data-side={side}
        data-column={waiting ? "approval" : current ? focus?.kanbanColumn : undefined}
        aria-label={label} title={label + " · " + groups[side].map(item => item.shortName).join("、")}
        aria-expanded={opened[side]} aria-controls={id + side} onClick={() => toggle(side)}>
        <Arrow aria-hidden /><span>{compact ? left ? "数据 · 改版 · SEO" : "结构 · 文章 · 巡检" : action}</span>
      </button>;
    })}
    <nav className="sf-wall-modules" aria-label="六大运营板块">
      {SIDES.map(side => <div key={side} id={id + side} className="sf-wall-drawer" data-side={side}
        inert={!opened[side]} aria-hidden={!opened[side]}>
        <div className="sf-wall-stack">
          {groups[side].map(item => <ModuleCard key={item.key} module={item} state={states[item.key]}
            order={orders.find(order => order.module === item.key)} inspect={inspect} admin={admin}
            current={focus?.targetModule === item.key ? focus : undefined} enter={enter} demo={demo} />)}
        </div>
      </div>)}
    </nav>
    {children}
  </div>;
}
