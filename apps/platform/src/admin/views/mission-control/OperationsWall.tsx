"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronRight, ClipboardList, Globe2, Maximize, Minimize, Monitor, RefreshCw, Send, Sparkles, X } from "lucide-react";
import type {
  MaintenanceCopilotStateResponse, MaintenanceDrawerModule, OperationsWallOrder, OperationsWallReview, SpecialistAgentState, TenantSiteItem,
} from "@siteforge/contracts";
import type { KanbanColumnKey, TodayIssueItem } from "./MissionControlTypes";
import { groupWallIssues, wallFacts, wallIssueText, type WallFacts, type WallIndicator } from "./wall-summary";
import { WallMetricTrend } from "./WallMetricTrend";
import { useWallDisplay, useWallRefresh } from "./use-wall-display";
import { buildWallDemo } from "./wall-demo";
import { WallChat } from "./WallChat";
import { WallReceipt, type OrderActions } from "./WallDispatch";
import { WallReview } from "./WallReview";
import { WallDemoReview } from "./WallDemoReview";
import { useWallOrders } from "./use-wall-orders";
import { buildWallQueue, visibleWallQueue } from "./wall-queue";
import { checkedWallReport, resolvedWallOrder, WALL_TASKS } from "../../../lib/wall-tasks";
import { acknowledgeWallReport } from "../../api";
import { issueReview, planIssue, type WallPlan } from "./wall-routing";
import { WallModules, type WallModule } from "./WallModules";
import { WallInsights } from "./WallInsights";
import "./operations-wall.css";
import "./wall-insights.css";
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
  | { kind: "metric"; metric: Metric }
  | { kind: "tasks"; group?: KanbanColumnKey }
  | { kind: "issue"; issue: TodayIssueItem; group?: KanbanColumnKey }
  | { kind: "agent"; agent: SpecialistAgentState };

interface Metric {
  indicator?: WallIndicator;
  label: string;
  value: string | number;
  unit?: string;
  explanation: string;
}

const COLUMNS = { critical: "必改", approval: "待审", warning: "关注", done: "完成" } as const;
const DETAIL_TITLES = {
  issue: "任务详情", tasks: "今日任务", activity: "运营动态", agents: "AI 专员",
  agent: "专员详情", status: "站点状态", metric: "指标说明", products: "近 30 天产品询盘",
  sources: "近 30 天询盘来源", events: "近期变化", orders: "派单记录", review: "处理待办",
  receipt: "执行详情",
};

/** 独立更新时间，保留最近一次快照的时间用于判断数据新鲜度。 */
function WallClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <time dateTime={now.toISOString()} className="sf-wall-clock">
    {now.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" })}
    {" "}{now.toLocaleTimeString("zh-CN", { hour12: false })}
  </time>;
}

/** 站点未发布时优先交代发布准备，有运营记录后展示询盘与获取流量的情况。 */
function primaryMetrics(facts: WallFacts): Metric[] {
  const { latest, pages, layers, score, passed } = facts;
  const health: Metric = {
    indicator: "score",
    label: "技术体检", value: score, unit: "分",
    explanation: `本站共 ${pages} 页。` + (layers ? `技术体检 ${layers} 层中有 ${passed} 层通过。` : "暂无分层结果。")
      + "评分反映技术检查情况，搜索曝光和询盘需要分别核实。",
  };
  const visits: Metric = {
    indicator: "visits",
    label: "近 30 天访问", value: latest.visits ?? "未采集", unit: "次",
    explanation: latest.visits == null ? "近 30 天没有可用的访问日志。请核对站点发布状态和访问采集配置。"
      : `近 30 个 UTC 自然日中有 ${latest.collectedDays} 天记录了访问。这里按疑似真人请求计数，同一位买家可能访问多次。`,
  };
  if (!facts.online && !latest.inquiries && latest.visits === null) return [
    { label: "发布状态", value: "未上线", explanation: facts.draft ? "已有候选稿，需要审核后再正式发布。" : "暂未发布正式版本。" },
    { label: "待审草稿", value: Number(facts.draft), unit: "份", explanation: "这里只统计当前站点的改版候选稿，FAQ 草案和运营提案在待办队列中查看。" },
    { label: "站点页面", value: pages, unit: "页", explanation: "站点结构检查覆盖的页面总数，包含不同语言的页面。实际收录情况请查看搜索数据。" },
    { ...visits, label: "访问记录" }, health,
  ];
  return [
    { indicator: "inquiries", label: "近 30 天询盘", value: latest.inquiries ?? "暂无记录", unit: "条",
      explanation: "按 UTC 日期统计近 30 天入库的询盘。" + (facts.totalInquiries == null ? "目前没有询盘记录。" : `累计收到 ${facts.totalInquiries} 条。`) },
    { indicator: "aiInquiries", label: "其中 AI 来源", value: latest.aiInquiries ?? "暂无记录", unit: "条",
      explanation: "同期询盘中带有 AI 来源标记的条数。单独的爬虫访问无法证明买家来自 AI 推荐。" },
    visits,
    { indicator: "crawls", label: "近 30 天抓取", value: latest.crawls ?? "未采集", unit: "次",
      explanation: (latest.crawls == null ? "近 30 天未采集到爬虫请求数据。" : "按访问日志中的爬虫请求次数统计。")
        + (facts.searchConnected ? "请结合搜索后台核对实际收录。" : "尚未接入搜索数据，无法由抓取量推断收录情况。") },
    health,
  ];
}

/** 沿用值守大屏的文档线稿，警示符号随当前事项状态变化。 */
function FocusIllustration({ clear }: { clear: boolean }) {
  return <svg className="sf-wall-art" aria-hidden viewBox="0 0 152 154" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round">
    <path d="m24 41 63-21 29 13 9 85-64 23-29-13z" opacity=".16" fill="currentColor"/>
    <path d="m24 41 63-21 29 13 9 85-64 23-29-13m20-75L24 41l9 87m27 13-8-88 64-20M46 65l-16-7m69-31L36 48l9 86" opacity=".32"/>
    <path d="m38 39 48-16 21 14 7 78-68 23z" fill="var(--panel)" opacity=".85"/>
    <path d="m31 35 48-16 22 15 8 77-69 22z" fill="var(--panel)"/>
    <path d="m79 19 2 22 20-7M44 51l25-8M45 58l37-12" opacity=".73"/>
    <path d="m48 74 25-8 2 20-25 8zM50 75l24 10m-1-18L51 92m-4-20 5 23m20-32 4 24M60 69l-1-5m-5 2 10-4" opacity=".82"/>
    <path d="m52 108 31-10m-30 16 24-8M17 19h10M22 14v10m94 110h12m-6-6v12M111 16h9m-4-4v8" opacity=".5"/>
    <circle cx="104" cy="92" r="26" stroke="var(--signal)" fill="var(--panel)" strokeWidth="2"/>
    <path stroke="var(--signal)" strokeWidth="3.8" strokeLinecap="round" d={clear ? "m92 93 8 8 16-18" : "M104 79v16m0 8v1"}/>
  </svg>;
}

/** 让选中的待办直接成为大屏重点，完整文本从详情打开。 */
function WallFocus({ issue, facts, show, act, reviewable, busy }: {
  issue?: TodayIssueItem; facts: WallFacts; show: (detail: Detail) => void;
  act?: (issue: TodayIssueItem) => void; reviewable: boolean; busy: boolean;
}) {
  const text = issue ? wallIssueText(issue, facts) : {
    area: "站点值守", headline: "暂无待处理事项",
    why: facts.online ? "当前队列已清空，可继续查看运营动态。" : "当前尚未上线，请核对发布准备情况。",
    how: facts.online ? "留意新询盘和巡检结果。" : "确认页面和询盘流程后再发布。",
  };
  return <article className="sf-wall-focus" data-column={issue?.kanbanColumn ?? "done"} aria-live="polite">
    <header>
      <strong>{issue ? COLUMNS[issue.kanbanColumn] : "已清空"}</strong>
      <h2 title={text.headline}>{text.headline}</h2>
    </header>
    <div className="sf-wall-lead">
      <FocusIllustration clear={!issue} />
      <div>
        <p title={text.why}>{text.why}</p>
        <p className="sf-wall-next" title={text.how}><strong>下一步</strong>{text.how}</p>
      </div>
    </div>
    <div className="sf-focus-actions">
      <button type="button" aria-label="查看详情" title="查看详情"
        onClick={() => show(issue ? { kind: "issue", issue } : { kind: "status" })}>
        {act && "查看详情"}<ChevronRight aria-hidden />
      </button>
      {issue && act && <button type="button" disabled={busy && !reviewable} onClick={() => act(issue)}>
        {reviewable ? <><ClipboardList aria-hidden />处理待办</> : <><Send aria-hidden />AI 派单</>}
      </button>}
    </div>
  </article>;
}

/** 点击站点标题后查看补充信息，说明上线前的采集状态。 */
function statusFields(facts: WallFacts, preparation: boolean) {
  const { check, responseMs, searchConnected, pages, languages, products, totalInquiries, newInquiries, latest } = facts;
  const catalog = [products != null && products + " 款产品", languages.length > 0 &&
    (languages.length > 3 ? languages.length + " 种语言" : languages.join(" / ").toUpperCase())].filter(Boolean).join(" · ");
  const leads = totalInquiries == null ? "暂无记录" :
    (preparation ? latest.inquiries + " 条" : totalInquiries + " 条") + (newInquiries != null ? " · 待跟进 " + newInquiries : "");
  return [
    preparation ? { name: "爬虫抓取", value: "未采集" } :
      { name: "站点发布", value: (facts.online ? "已上线" : "未上线") + " · " + pages + " 页" },
    { name: "产品与语言", value: catalog || "暂无记录" },
    { name: preparation ? "近 30 天询盘" : "累计询盘", value: leads },
    { name: "线上巡检", value: check + (responseMs != null ? " · " + responseMs + " ms" : "") },
    { name: "搜索数据", value: searchConnected ? "已接入" : "未接入" },
  ];
}

/** 以语义列表保留完整运营记录，时间使用当前浏览器所在时区。 */
function Activities({ entries }: { entries: MaintenanceCopilotStateResponse["activities"] }) {
  if (!entries.length) return <p>暂无运营动态</p>;
  return <ul className="sf-wall-activity">
    {entries.map(item => <li key={item.id}>
      <time dateTime={item.at}>{new Date(item.at).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</time>
      <span><strong>{item.specialistName} · </strong>{item.text}</span>
    </li>)}
  </ul>;
}

/** 让浏览器管理全屏内的详情焦点、Esc 和关闭后焦点还原。 */
function WallDetail({ detail, close, children, locked }: {
  detail: Detail; close: () => void; children: React.ReactNode; locked: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => { ref.current?.scrollTo(0, 0); }, [detail]);
  return <dialog className="sf-wall-detail" data-kind={detail.kind} ref={ref} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); if (!locked) close(); }}
    onClick={event => { if (!locked && event.target === event.currentTarget) close(); }}>
    <div>
      <header>
        <h2 id={title}>{DETAIL_TITLES[detail.kind]}</h2>
        <button type="button" aria-label="关闭详情" disabled={locked} onClick={close}><X size={20} /></button>
      </header>
      {children}
    </div>
  </dialog>;
}

/** 以本站快照或独立演示驱动整屏，刷新保留当前仍待处理的选中项。 */
export function OperationsWall({
  data: snapshot, issues: actualIssues, title, site, demoMode, onDemoChange, onOpenAnalytics,
  loading, error, refresh, openWorkspace, modules, suspended, onMarkDone, onReopen, onSiteChanged,
}: OperationsWallProps) {
  const canPreview = snapshot?.slug === "bellmont-valves";
  const sample = useMemo(() => canPreview && demoMode && snapshot ? buildWallDemo(snapshot) : null,
    [canPreview, demoMode, snapshot]);
  const [demoDone, setDemoDone] = useState<string[]>([]);
  const [decisions, setDecisions] = useState<Record<string, { message: string; issue: TodayIssueItem }>>({});
  const data = sample?.data ?? snapshot;
  const admin = !!sample || !!snapshot?.canExecuteAdminActions;
  const scope = (data?.slug ?? "") + (sample ? ":sample" : ":site");
  const [intent, setIntent] = useState<{ scope: string; plan: WallPlan }>();
  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [checkError, setCheckError] = useState("");
  const { orders: rawOrders, receive, activeId, progressError, setReceipts } =
    useWallOrders(data?.slug ?? "", !!sample, data?.wallOrders, submitting, refresh);
  const dispatching = submitting || !!activeId;
  const orders = useMemo(() => sample ? rawOrders.map(order => {
    const decision = order.review?.id && decisions[order.review.id];
    return decision ? resolvedWallOrder(order, decision.message) : order;
  }) : rawOrders, [rawOrders, sample, decisions]);
  const issues = useMemo(() => {
    if (!sample) return buildWallQueue(actualIssues, orders, data?.wallSite);
    const current = sample.issues.filter(issue => !decisions[issue.id]).map((issue): TodayIssueItem =>
      demoDone.includes(issue.id) ? { ...issue, kanbanColumn: "done", isLocallyCompleted: true } : issue);
    const completed = Object.values(decisions).map(({ issue }) => issue);
    return buildWallQueue([...completed, ...current], orders, data?.wallSite, true);
  }, [actualIssues, sample, demoDone, orders, decisions, data?.wallSite]);
  const [auto, setAuto] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selected, setSelected] = useState("");
  const display = useWallDisplay();
  const entry = useRef<{ module: WallModule["key"]; expanded: boolean; scrollY: number } | null>(null);
  const expanded = display.mode !== "inline";
  const summary = useMemo(() => groupWallIssues(issues), [issues]);
  const facts = useMemo(() => {
    if (!data) return;
    const current = wallFacts(data, data.wallSite ?? site);
    if (!sample) return current;
    const approved = Object.values(decisions).filter(d => d.issue.targetModule === "articles" && d.message.startsWith("模拟通过"));
    const followed = decisions["sample-leads"];
    return { ...current,
      articleDrafts: issues.filter(item => item.wallReview?.kind === "articles" && item.kanbanColumn !== "done").length,
      articles: (current.articles ?? 0) + approved.length,
      newInquiries: followed ? 0 : current.newInquiries,
      operations: followed && current.operations?.leads ? { ...current.operations, leads: {
        ...current.operations.leads, waiting24h: 0, oldestHours: undefined,
        contacted: current.operations.leads.contacted + (current.newInquiries ?? 0),
      } } : current.operations,
    };
  }, [data, site, sample, issues, decisions]);
  const focus = summary.pending.find(issue => issue.id === selected) ?? summary.pending[0];
  const metrics = facts ? primaryMetrics(facts) : [];
  const statuses = facts ? statusFields(facts, metrics[0].label === "发布状态") : [];
  const lastTime = data && new Date(data.generatedAt).toLocaleTimeString("zh-CN", { hour12: false });
  const group = detail?.kind === "tasks" ? detail.group : undefined;
  const taskList = group ? summary.groups[group] : summary.all;
  const completed = summary.groups.done.slice(0, 2).map(item => item.title.replace(/^完成\s*/, "")).join("　·　");
  const activity = completed || data?.activities[0]?.text;
  const topProduct = facts?.inquiryProducts[0];
  useWallRefresh(!suspended && auto && !loading && !detail && !dispatching && !reviewing, refresh, data?.generatedAt);
  useEffect(() => {
    if (suspended || !entry.current) return;
    const { module, expanded, scrollY } = entry.current;
    entry.current = null;
    if (expanded) void display.toggle();
    else {
      window.scrollTo({ top: scrollY, behavior: "instant" });
      display.screen.current?.querySelector<HTMLButtonElement>(`[data-module="${module}"] .sf-module-open`)?.focus({ preventScroll: true });
    }
  }, [suspended, display]);
  /** 切换数据源前就清空本轮演练，避免新对话复用上一份意图。 */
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

  /** 只在真实站点写入后更新看板和上层站点汇总。 */
  async function syncAfterAction() {
    await refresh();
    onSiteChanged?.();
  }

  /** 演示复核与真实审批严格分流，避免演练编号用于真实站点。 */
  function reviewFor(issue: TodayIssueItem) {
    if (issue.kanbanColumn === "done") return;
    return sample ? issue.wallReview : issueReview(issue, data?.wallSite?.candidate_id || data?.wallSite?.forge_candidate);
  }

  /** 复核类事项一次点击进入处理界面，其余事项留在大屏切换焦点。 */
  function selectIssue(issue: TodayIssueItem, fromList = false) {
    if (issue.kanbanColumn !== "done") setSelected(issue.id);
    const target = reviewFor(issue);
    if (target) setDetail({ kind: "review", review: target, orderId: issue.wallOrderId });
    else if (issue.wallOrderId && !issue.wallReview) actions.onReport(issue.wallOrderId);
    else if (fromList) setDetail({ kind: "issue", issue, group });
  }

  /** 待审产物直接进入核对面板，诊断项交给相应模块。 */
  function assign(issue: TodayIssueItem) {
    if (reviewFor(issue) || issue.wallOrderId) selectIssue(issue);
    else if (!dispatching) actions.onPlan(planIssue(issue, admin));
  }

  /** 手动核销只影响今日清单，模拟数据只更新当前演练。 */
  function toggleDone(issue: TodayIssueItem) {
    if (sample) setDemoDone(prev => issue.isLocallyCompleted ? prev.filter(id => id !== issue.id) : [...prev, issue.id]);
    else if (issue.isLocallyCompleted) onReopen(issue.id);
    else onMarkDone(issue);
    if (issue.isLocallyCompleted) setSelected(issue.id);
    setDetail(null);
  }

  const actions: OrderActions = {
    onPlan: plan => {
      if (dispatching) return;
      setDetail(null);
      setIntent({ scope, plan: { ...plan } });
    },
    onReview: (review, orderId) => setDetail({ kind: "review", review, orderId }),
    onReport: orderId => {
      setCheckError("");
      setDetail({ kind: "receipt", orderId });
    },
    onIssue: id => {
      const issue = issues.find(item => item.id === id);
      setDetail(issue ? { kind: "issue", issue } : { kind: "tasks" });
    },
  };
  const current = detail?.kind === "issue" ? detail.issue : undefined;
  const review = current && reviewFor(current);
  const canClose = current && !review && current.kanbanColumn !== "done" && (sample || (
    current.baseColumn !== "approval" && (!current.exceptionCard || current.exceptionCard.actionKind === "open_module") &&
    !current.id.startsWith("todo-")));
  const viewed = detail && "orderId" in detail && detail.orderId ? orders.find(order => order.id === detail.orderId) : undefined;
  const simulated = sample && detail?.kind === "review" ? summary.pending.find(item =>
    item.wallReview?.id && item.wallReview.id === detail.review.id) : undefined;

  /** 演练只改当前页面的记录，关闭对应待办并同步卡片回执。 */
  function decideDemo(message: string) {
    const key = simulated?.wallReview?.id;
    if (!sample || !simulated || !key) return;
    setDecisions(prev => ({ ...prev, [key]: { message, issue: {
      ...simulated, title: message, kanbanColumn: "done", isAutoCompleted: true, how: "已完成模拟处理。",
    } } }));
    setDetail(null);
  }

  /** 点击卡片回执直接复核对应对象，普通结果展开执行明细。 */
  function inspect(order: OperationsWallOrder) {
    if (order.review) actions.onReview(order.review, order.id);
    else actions.onReport(order.id);
  }

  /** 只记录本份报告已复核，原有问题需后续修复并复查。 */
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

  /** 从大屏显式进入另一个页面，模拟数据不能转成可执行的真实事项。 */
  function open(module?: MaintenanceDrawerModule, issue?: TodayIssueItem) {
    setDetail(null);
    if (expanded) display.leave();
    if (module === "analytics") onOpenAnalytics(30);
    else if (!sample || (!module && !issue)) openWorkspace(module, issue);
  }

  /** 大屏六张卡片直接进入现有页内工作区，不把演示任务或操作指令传入真实站点。 */
  function enterModule(module: WallModule["key"]) {
    setDetail(null);
    entry.current = { module, expanded, scrollY: window.scrollY };
    if (expanded) display.leave();
    openWorkspace(module);
  }

  return <section ref={display.screen} className="sf-wall" hidden={suspended} data-mode={display.mode}
    aria-label="站点值守大屏" data-source={sample ? "sample" : "site"}>
    <div className="sf-wall-board">
      <header className="sf-wall-head">
        <div className="sf-wall-brand">
          {canPreview ? <svg viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m3 13 15 8-15 8zm30 0-15 8 15 8zM18 19V7M11 7h14M10 4v6m16-6v6"/>
            <circle cx="18" cy="21" r="4.2" fill="var(--bg)" />
          </svg> : <Globe2 aria-hidden />}
          <h1 title={title}>{title}</h1>
          <button className="sf-wall-subtitle" type="button" onClick={() => data && setDetail({ kind: "status" })}
            title="查看站点状态">站点运营中心</button>
        </div>
        <div className="sf-wall-tools">
          {canPreview && <div className="sf-wall-source" role="group" aria-label="大屏数据">
            <button type="button" disabled={dispatching} aria-pressed={!sample} onClick={() => changeSource(false)}>本站快照</button>
            <button type="button" disabled={dispatching} aria-pressed={!!sample} onClick={() => changeSource(true)}>模拟演示</button>
          </div>}
          {!suspended && <WallClock />}
          <button type="button" onClick={() => void refresh()} disabled={loading || dispatching}
            aria-label="刷新运营数据" title={lastTime ? "最近更新 " + lastTime : "刷新运营数据"}>
            <RefreshCw className={loading ? "sf-wall-rotating" : ""} aria-hidden />
          </button>
          <button type="button" className="sf-wall-auto" role="switch" aria-checked={auto} aria-label="自动刷新"
            title="每 60 秒更新一次，切到后台或查看详情时暂停" onClick={() => setAuto(value => !value)}>
            <span>自动刷新</span><i aria-hidden />
          </button>
          <button type="button" onClick={() => open()} aria-label={sample ? "真实工作台" : "运营工作台"}
            title={sample ? "前往真实运营工作台" : "运营工作台"}>
            <Monitor aria-hidden /><span>{sample ? "真实工作台" : "运营工作台"}</span>
          </button>
          <button className="sf-wall-present" ref={display.button} type="button" aria-pressed={expanded}
            aria-label={expanded ? "退出全屏" : "全屏展示"} title={expanded ? "退出全屏（Esc）" : "隐藏导航并全屏展示"}
            onClick={() => void display.toggle()}>
            {expanded ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
            <span>{expanded ? "退出全屏" : "全屏展示"}</span>
          </button>
        </div>
      </header>
      {error && data && <div className="sf-wall-warning" role="status">刷新失败，当前为 {lastTime} 的快照。{error}</div>}
      {!data || !facts ? <div className="sf-wall-empty" role="status">
        {error || (loading ? "正在读取站点数据…" : "暂无运营数据")}
        {!loading && <button type="button" onClick={() => void refresh()}>重新加载</button>}
      </div> : <>
        <div className="sf-wall-metrics" aria-label="运营指标">
          {metrics.map(metric => <button key={metric.label} type="button" onClick={() => setDetail({ kind: "metric", metric })}>
            <span className="sf-wall-metric-name">{metric.label}</span>
            {typeof metric.value === "number"
              ? <strong>{metric.value.toLocaleString("zh-CN")}<small>{metric.unit}</small></strong>
              : <strong className="sf-wall-word">{metric.value}</strong>}
            {metric.indicator && <WallMetricTrend indicator={metric.indicator} facts={facts} analytics={data.analytics} />}
          </button>)}
        </div>
        <WallModules modules={modules} facts={facts} analytics={data.analytics} focus={focus} admin={admin}
          pending={summary.pending} demo={!!sample} enter={enterModule} orders={orders} inspect={inspect}>
          <div className="sf-wall-center">
            <div className="sf-wall-hub">
              <WallInsights analytics={data.analytics} facts={facts} show={kind => setDetail({ kind })} open={enterModule} />
              <WallFocus issue={focus} facts={facts} show={setDetail} act={assign} busy={dispatching}
                reviewable={!!(focus && (reviewFor(focus) || focus.wallOrderId))} />
              <section className="sf-wall-work" aria-label="当前任务">
                <header>
                  <h2>待办队列</h2>
                  <button type="button" className="sf-records" aria-label="查看派单记录" title="查看派单记录"
                    onClick={() => setDetail({ kind: "orders" })}><ClipboardList aria-hidden />
                    <span>派单记录</span>{orders.length || null}
                  </button>
                  <button type="button" aria-label="查看全部任务" className="sf-queue-counts" onClick={() => setDetail({ kind: "tasks" })}>
                    <span>待处理 {summary.pending.length}</span><span>已完成 {summary.groups.done.length}</span><ChevronRight aria-hidden />
                  </button>
                </header>
                <div className="sf-wall-queue">
                  {visibleWallQueue(summary.pending).map(issue => <button type="button" className="sf-wall-row" key={issue.id}
                    data-column={issue.kanbanColumn} aria-pressed={focus?.id === issue.id} title={issue.title}
                    data-order={issue.wallOrderId} data-review={reviewFor(issue)?.kind ?? (issue.wallOrderId ? "report" : undefined)} onClick={() => selectIssue(issue)}>
                    <span>{issue.wallReview?.kind === "leads" ? "跟进" : issue.wallOrderId && !issue.wallReview && issue.kanbanColumn === "approval" ? "复核" : COLUMNS[issue.kanbanColumn]}</span>
                    <span>{wallIssueText(issue, facts).label}</span>
                    {issue.wallOrderId && <small className="sf-queue-ai"><Sparkles aria-hidden />AI</small>}
                    <ChevronRight aria-hidden />
                  </button>)}
                  {!summary.pending.length && <span className="sf-wall-empty">暂无待处理任务</span>}
                </div>
              </section>
            </div>
          </div>
        </WallModules>
        <div className="sf-wall-bottom">
          <div className="sf-wall-bulletin">
            <button type="button" aria-label="查看全部运营动态" onClick={() => setDetail({ kind: "activity" })}>
              <strong>{completed ? "最近完成" : "运营动态"}</strong><span title={activity}>{activity || "暂无运营动态"}</span>
            </button>
            {topProduct && <button type="button" aria-label="查看近 30 天产品询盘" onClick={() => setDetail({ kind: "products" })}>
              <strong>询盘最多</strong><span title={topProduct.name}>{topProduct.name}</span><b>{topProduct.count} 条</b>
            </button>}
            <button type="button" onClick={() => setDetail({ kind: "agents" })}>
              {data.activeAgentsCount} 名 AI 专员在岗<ChevronRight aria-hidden />
            </button>
          </div>
          <WallChat key={scope} slug={data.slug} demo={!!sample}
            focus={focus} online={facts.online} admin={admin} candidate={data.wallSite?.candidate_id || data.wallSite?.forge_candidate}
            intent={intent?.scope === scope ? intent.plan : undefined} actions={actions}
            onRecords={() => setDetail({ kind: "orders" })} onTasks={() => setDetail({ kind: "tasks" })}
            orders={orders} progressError={progressError} onBusy={setSubmitting} onFinish={syncAfterAction} onReceipts={receive} />
        </div>
      </>}
      {detail && data && facts && <WallDetail detail={detail} locked={reviewing} close={() => setDetail(null)}>
        {sample && <p role="note">模拟演示 · 不会写入本站</p>}
        {detail.kind === "receipt" && viewed && <>
          <h3>{WALL_TASKS[viewed.task].label}</h3>
          <WallReceipt order={viewed} demo={!!sample} admin={admin} actions={actions} expanded />
          {viewed.status === "manual" && <p role="note">复核只记录你已看过这份报告。原有告警会保留，直至复查通过。</p>}
          {checkError && <p role="alert">{checkError}</p>}
          <footer>
            <button type="button" disabled={reviewing} onClick={() => setDetail({ kind: "orders" })}>全部派单记录</button>
            <button type="button" disabled={reviewing} onClick={() => setDetail(null)}>返回大屏</button>
            {viewed.status === "manual" && <button className="sf-wall-present" type="button" disabled={reviewing || dispatching}
              onClick={() => void checkReport(viewed)}>{reviewing ? "正在记录…" : "确认已复核"}</button>}
          </footer>
        </>}
        {detail.kind === "orders" && <>
          <p>{orders.length ? "最近 " + orders.length + " 条派单回执，审批状态以打开时为准。" : "暂无派单，选择模块开始处理。"}</p>
          <div className="sf-orders">{orders.map(order => <WallReceipt key={order.id} order={order}
            demo={!!sample} admin={admin} actions={actions} />)}</div>
          <footer><button className="sf-wall-present" type="button" disabled={dispatching}
            onClick={() => actions.onPlan({ tasks: [] })}>新建派单</button></footer>
        </>}
        {detail.kind === "review" && <>
          {viewed && <p className="sf-review-origin"><Sparkles aria-hidden />AI 派单 · {WALL_TASKS[viewed.task].label}</p>}
          {viewed && !sample && <details className="sf-review-result">
            <summary>{viewed.summary}</summary>
            {viewed.details.map((line, i) => <p key={i}>{line}</p>)}
            {!viewed.details.length && <p>{WALL_TASKS[viewed.task].effect}</p>}
          </details>}
          {sample ? simulated ? <WallDemoReview review={detail.review} order={viewed} issue={simulated}
            complete={decideDemo} close={() => setDetail(null)} /> : <p>这项演示任务已处理。</p> :
            <WallReview slug={data.slug} admin={admin} review={detail.review} initialId={viewed?.review?.id} forgeId={data.wallSite?.forge_candidate}
              dispatching={dispatching} onBusy={setReviewing} onFinish={syncAfterAction} close={() => setDetail(null)} />}
        </>}
        {detail.kind === "sources" && <>
          <p>按近 30 个 UTC 自然日入库的询盘统计，渠道来自询盘记录中的来源标记。</p>
          <ol className="sf-wall-products">
            {facts.inquirySources.map(({ label, count }) => <li key={label}>
              <span>{label}</span><strong>{count} 条 · {(100 * count / (facts.latest.inquiries || 1)).toFixed(1)}%</strong>
              <meter min={0} max={facts.latest.inquiries || 1} value={count} aria-label={label} />
            </li>)}
          </ol>
          <footer><button type="button" className="sf-wall-present" onClick={() => enterModule("analytics")}>查看站点数据看板</button></footer>
        </>}
        {detail.kind === "products" && <>
          <p>仅统计能匹配在册产品的非垃圾询盘。同一条询盘中，每款产品只计一次。</p>
          <ol className="sf-wall-products">
            {facts.inquiryProducts.map(({ name, count }, index) => <li key={index}>
              <span>{name}</span><strong>{count} 条</strong>
              <meter min={0} max={Math.max(count, facts.latest.inquiries ?? 0)} value={count} aria-label={name} />
            </li>)}
          </ol>
        </>}
        {detail.kind === "metric" && <>
          <h3>{detail.metric.label}　{detail.metric.value.toLocaleString("zh-CN")}{typeof detail.metric.value === "number" && detail.metric.unit}</h3>
          <p>{detail.metric.explanation}</p>
          <footer><button type="button" className="sf-wall-present" onClick={() => open("analytics")}>打开站点数据分析</button></footer>
        </>}
        {detail.kind === "status" && <>
          {statuses.map(field => <p key={field.name}>{field.name}　{field.value}</p>)}
          {facts.articles != null && <p>已发文章　{facts.articles} 篇</p>}
          {facts.pendingFaqs != null && <p>待审 FAQ　{facts.pendingFaqs} 条</p>}
          {facts.responseMs != null && <p>响应时间为近 30 天已采集请求的平均首字节时间。</p>}
          <p>快照时间　{new Date(data.generatedAt).toLocaleString("zh-CN")}</p>
        </>}
        {detail.kind === "events" && <>
          {data.analytics.history.events.length ? <ul className="sf-wall-activity">
            {data.analytics.history.events.slice(0, 30).map(event => <li key={event.id}>
              <time dateTime={event.at}>{event.date}</time>
              <div>
                <strong>{event.title}</strong>
                {event.summary && event.summary !== event.title && <p>{event.summary}</p>}
                {!!event.diffs.length && <p>{event.diffs.map(diff => diff.label).join(" · ")}</p>}
              </div>
            </li>)}
          </ul> : <p>暂无站点变更记录</p>}
          <footer><button type="button" className="sf-wall-present" onClick={() => enterModule("analytics")}>查看站点数据看板</button></footer>
        </>}
        {detail.kind === "activity" && <Activities entries={data.activities} />}
        {detail.kind === "agents" && data.specialists.map(agent =>
          <button type="button" className="sf-wall-row" key={agent.id} onClick={() => setDetail({ kind: "agent", agent })}>
            <span>{agent.name}</span><span>{agent.statusLabel} · {agent.metricText}</span><ChevronRight aria-hidden />
          </button>)}
        {detail.kind === "tasks" && <>
          <div role="group" aria-label="按任务状态筛选" className="sf-wall-filters">
            <button type="button" aria-pressed={!group} onClick={() => setDetail({ kind: "tasks" })}>
              全部 {summary.all.length}
            </button>
            {(Object.keys(COLUMNS) as KanbanColumnKey[]).map(key => <button type="button" key={key}
              aria-pressed={group === key} onClick={() => setDetail({ kind: "tasks", group: key })}>
              {COLUMNS[key]} {summary.groups[key].length}
            </button>)}
          </div>
          {taskList.length ? taskList.map(issue => <button type="button" className="sf-wall-row" data-column={issue.kanbanColumn}
            key={issue.id} data-order={issue.wallOrderId} data-review={reviewFor(issue)?.kind} onClick={() => selectIssue(issue, true)}>
            <span>{issue.kanbanColumn !== "done" && issue.wallReview?.kind === "leads" ? "跟进" : COLUMNS[issue.kanbanColumn]}</span>
            <span>{issue.title}</span>{issue.wallOrderId && <small className="sf-queue-ai"><Sparkles aria-hidden />AI</small>}<ChevronRight aria-hidden />
          </button>) : <p>当前分类暂无任务</p>}
        </>}
        {detail.kind === "issue" && <>
          <h3>{detail.issue.title}</h3>
          {detail.issue.targetLabel && <p>{detail.issue.targetLabel}</p>}
          <h4>原因</h4><p>{detail.issue.why}</p>
          <h4>处理建议</h4><p>{detail.issue.how}</p>
          {detail.issue.exceptionCard?.diffLines.map((line, index) =>
            <p key={index} data-change={line.kind}>{line.kind === "remove" ? "− " : line.kind === "add" ? "+ " : ""}{line.text}</p>)}
          {canClose && !sample && <p role="note">今日办结只更新本机清单，检测结果仍以复查为准。</p>}
          <footer>
            <button type="button" onClick={() => setDetail({ kind: "tasks", group: detail.group })}>返回任务列表</button>
            {detail.issue.isLocallyCompleted || canClose ? <button type="button" disabled={dispatching}
              onClick={() => toggleDone(detail.issue)}>{detail.issue.isLocallyCompleted ? "移回待办" : sample ? "模拟办结" : "今日办结"}</button> : null}
            {!sample && <button type="button" onClick={() => open(undefined, detail.issue)}>在工作台查看</button>}
            {detail.issue.kanbanColumn !== "done" && <button className="sf-wall-present" type="button" disabled={dispatching}
              onClick={() => assign(detail.issue)}>{review ? "审核并处理" : detail.issue.wallOrderId ? "复核报告" : "交给 AI 派单"}</button>}
          </footer>
        </>}
        {detail.kind === "agent" && <>
          <h3>{detail.agent.name} · {detail.agent.statusLabel}</h3>
          <p>{detail.agent.headline}</p>
          <ul>{detail.agent.evidence.map((item, index) => <li key={index}>{item}</li>)}</ul>
          <footer>
            <button type="button" onClick={() => setDetail({ kind: "agents" })}>返回专员列表</button>
            {!sample && <button className="sf-wall-present" type="button" onClick={() => open(detail.agent.targetModule)}>查看负责板块</button>}
          </footer>
        </>}
      </WallDetail>}
    </div>
  </section>;
}
