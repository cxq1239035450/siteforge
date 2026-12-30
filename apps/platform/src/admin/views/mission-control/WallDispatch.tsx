"use client";

import { Check, ChevronRight, CircleAlert, ClipboardList, LoaderCircle, Send, X } from "lucide-react";
import type { OperationsWallOrder, OperationsWallReview, OperationsWallTask } from "@siteforge/contracts";
import { isWallOrderActive, WALL_CHECKS, WALL_MODULE_NAMES, WALL_TASKS } from "../../../lib/wall-tasks";
import type { TodayIssueItem } from "./MissionControlTypes";
import { ALL_CHECKS, MODULES, planIssue, TASKS, type WallPlan } from "./wall-routing";
import { WALL_ICONS } from "./WallModules";

const STATES = { queued: "排队中", running: "执行中", done: "已完成", review: "待处理", manual: "待复核", failed: "执行失败" };
const NEXT: Record<OperationsWallReview["kind"], string> = {
  leads: "登记跟进", articles: "核对文章", candidate: "检查候选稿", bots: "核对策略",
  seo: "审核方案", links: "审核内链", proposals: "审核提案", faq: "审核 FAQ",
};

export interface OrderActions {
  onReview: (review: OperationsWallReview, orderId?: string) => void;
  onReport: (id: string) => void;
  onIssue: (id: string) => void;
  onPlan: (plan: WallPlan) => void;
}

/** 对话和历史记录共用回执，同一条业务记录每次处理前都会重新取数。 */
export function WallReceipt({ order, actions, admin, demo, expanded }: {
  order: OperationsWallOrder; actions: OrderActions; admin: boolean; demo: boolean; expanded?: boolean;
}) {
  const { status, task, review, issueId } = order;
  const Icon = status === "running" ? LoaderCircle : status === "done" ? Check : CircleAlert;
  const next = task === "audit" ? "seo_plan" : task === "structure" ? "link_plan" : undefined;
  return <article className="sf-order" data-state={status}>
    <div className="sf-order-top">
      <b><Icon aria-hidden />{demo && "模拟 · "}{WALL_MODULE_NAMES[order.module]}</b>
      <span>{order.checkedAt ? "已复核" : STATES[status]}</span>
      <time dateTime={order.at} title={"派单编号 " + order.id}>{new Date(order.at).toLocaleString("zh-CN", {
        month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
      })}</time>
    </div>
    <p>{order.summary}</p>
    {order.details.length > 0 && <details open={expanded}>
      <summary>执行明细 · {order.details.length} 项</summary>
      <ul>{order.details.map((line, index) => <li key={index}>{line}</li>)}</ul>
    </details>}
    {!isWallOrderActive(order) && <div className="sf-order-links">
      {review && <button type="button" onClick={() => actions.onReview(review, order.id)}>{NEXT[review.kind]}<ChevronRight aria-hidden /></button>}
      {!expanded && status === "manual" && <button type="button" onClick={() => actions.onReport(order.id)}>复核报告<ChevronRight aria-hidden /></button>}
      {issueId && <button type="button" onClick={() => actions.onIssue(issueId)}>处理关联待办<ChevronRight aria-hidden /></button>}
      {admin && next && status === "manual" && <button type="button" onClick={() => actions.onPlan({ tasks: [next] })}>{WALL_TASKS[next].label}</button>}
      {status === "failed" && <button type="button" onClick={() => actions.onPlan({ tasks: [task] })}>调整后重派</button>}
    </div>}
  </article>;
}

/** 展开后选择一个或多个模块，每个模块只执行一项明确任务。 */
export function WallDispatch({ selection, admin, demo, focus, change, close, onRecords }: {
  selection: WallPlan; admin: boolean; demo: boolean; focus?: TodayIssueItem;
  change: (plan: WallPlan) => void; close: () => void; onRecords: () => void;
}) {
  const { tasks, issue } = selection;

  /** 切换模块后不把原待办错误关联到其他模块。 */
  function select(task: OperationsWallTask, remove = false) {
    const other = tasks.filter(t => WALL_TASKS[t].module !== WALL_TASKS[task].module);
    change({ tasks: remove ? other : [...other, task], issue: !remove && !other.length && tasks.length === 1 &&
      WALL_TASKS[tasks[0]].module === WALL_TASKS[task].module ? issue : undefined });
  }

  return <div className="sf-wall-dialogue sf-dispatch" role="group" aria-label="选择派单模块">
    <div className="sf-dispatch-top">
      <b><Send aria-hidden />{demo ? "模拟派单" : "AI 派单"}</b>
      <span>{demo ? "仅演练，不会写入本站" : "可多选 · 发布前需确认"}</span>
      <button type="button" onClick={onRecords}><ClipboardList aria-hidden />派单记录</button>
      <button type="button" aria-label="关闭派单面板" onClick={close}><X aria-hidden /></button>
    </div>
    <div className="sf-dispatch-grid">
      {MODULES.map(key => {
        const Icon = WALL_ICONS[key];
        const current = tasks.find(t => WALL_TASKS[t].module === key);
        const choices = TASKS.filter(t => WALL_TASKS[t].module === key && (admin || !WALL_TASKS[t].admin));
        const value = current && choices.includes(current) ? current : WALL_CHECKS[key];
        return <div key={key} data-selected={!!current}>
          <button type="button" aria-label={"派给" + WALL_MODULE_NAMES[key]} aria-pressed={!!current}
            onClick={() => select(value, !!current)}><Icon aria-hidden />{WALL_MODULE_NAMES[key]}
            <span>{current && <Check aria-hidden />}</span>
          </button>
          {choices.length > 1 ? <select value={value} aria-label={WALL_MODULE_NAMES[key] + "任务"}
            onChange={e => select(e.currentTarget.value as OperationsWallTask)}>
            {choices.map(t => <option key={t} value={t}>{WALL_TASKS[t].label}</option>)}
          </select> : <button className="sf-only-task" type="button" onClick={() => select(value, !!current)}>{WALL_TASKS[value].label}</button>}
        </div>;
      })}
    </div>
    <div className="sf-dispatch-bottom">
      <button type="button" onClick={() => change({ tasks: ALL_CHECKS })}>六项检查</button>
      {focus && <button type="button" title={focus.title} onClick={() => change(planIssue(focus, admin))}>处理当前待办</button>}
      <span>{issue ? "关联 · " + issue.title : tasks.length === 1 ? WALL_TASKS[tasks[0]].effect :
        tasks.length ? "已选 " + tasks.length + " 个模块，按顺序执行" : "选择模块，或直接输入任务"}</span>
    </div>
  </div>;
}
