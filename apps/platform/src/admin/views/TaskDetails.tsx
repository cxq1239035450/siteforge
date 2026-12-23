import React from "react";
import { Alert, Drawer, Tag } from "antd";
import {
  CheckCircleFilled, ClockCircleOutlined, CloseCircleFilled, HistoryOutlined, LoadingOutlined, StopOutlined,
} from "@ant-design/icons";
import { BuildRoleIdEnum, type TaskEvent, type TaskItem } from "@siteforge/contracts";
import { areas, modes, ReviewResults } from "./ReviewResults";

export const taskStates = {
  paused: { label: "已暂停", color: "gold", icon: <ClockCircleOutlined /> },
  queued: { label: "排队中", color: "gold", icon: <ClockCircleOutlined /> },
  running: { label: "运行中", color: "processing", icon: <LoadingOutlined /> },
  complete: { label: "已完成", color: "green", icon: <CheckCircleFilled /> },
  failed: { label: "失败", color: "red", icon: <CloseCircleFilled /> },
  cancelled: { label: "已取消", color: "default", icon: <StopOutlined /> },
  stale: { label: "已过期", color: "orange", icon: <HistoryOutlined /> },
};
export const yuan = new Intl.NumberFormat("zh-CN", {
  style: "currency", currency: "CNY", minimumFractionDigits: 2, maximumFractionDigits: 6,
});

/** 任务时间统一按操作者所在时区展示，配额日期单独使用 UTC。 */
export function taskTime(value: string) {
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

/** 在列表、详情与二次确认中标明原始复核范围。 */
export function taskTitle({ kind, run, build }: TaskItem) {
  if (build) return "站点生成 · " + build.progress + "/" + BuildRoleIdEnum.options.length + (build.outcome === "blocked" ? " · 未放行" : "");
  if (kind === "crawl") return "网页抓取";
  return run ? areas[run.area] + " · " + modes[run.mode] : "智能复核";
}

/** 任务状态同时保留文字和图形，便于快速查找失败的任务。 */
export function TaskStatus({ state }: Pick<TaskItem, "state">) {
  const { color, label, icon } = taskStates[state];
  return <Tag color={color} icon={icon}>{label}</Tag>;
}

/** 按服务端记录顺序呈现操作人与每次变更。 */
export function TaskEvents({ events }: { events: TaskEvent[] }) {
  if (!events.length) return <span className="muted-text">暂无记录</span>;
  return <ol className="task-events">
    {events.map((event, index) => <li key={event.at + index}>
      <div className="muted-text"><time dateTime={event.at}>{taskTime(event.at)}</time> · {event.actor}</div>
      <div>{event.message}</div>
    </li>)}
  </ol>;
}

/** 同一任务持续更新详情，历史建议只读展示，不关联新版本检查。 */
export function TaskDetails({ task, isAdmin, onClose }: {
  task: TaskItem; isAdmin: boolean; onClose: () => void;
}) {
  const { run, error = run?.error } = task;
  return <Drawer title="任务详情" open width="min(600px, 100vw)" onClose={onClose}>
    <div className="task-detail">
      <h3><TaskStatus state={task.state} />{taskTitle(task)}</h3>
      <div>{task.stage}</div>
      {error && <Alert type="warning" showIcon message={error} />}
      <dl>
        <dt>任务范围</dt><dd>{task.tenant === "@platform" ? "平台公共采集" : task.tenant}</dd>
        <dt>发起人</dt><dd>{task.actor}</dd>
        <dt>创建时间</dt><dd>{taskTime(task.created_at)}</dd>
        <dt>最后更新</dt><dd>{taskTime(task.updated_at)}</dd>
        <dt>尝试次数</dt><dd>{task.attempts}</dd>
        <dt>服务调用</dt><dd>{task.units} 次 · 预估 {yuan.format(task.cost)}</dd>
        <dt>任务 ID</dt><dd><code>{task.id}</code></dd>
        {isAdmin && task.provider_id && <><dt>外部任务 ID</dt><dd><code>{task.provider_id}</code></dd></>}
        {isAdmin && run?.plan && <><dt>AI 分析运行号</dt><dd><code>{run.plan.runId}</code></dd></>}
        {isAdmin && run?.review && <><dt>Bot 任务号</dt><dd><code>{run.review.runId}</code></dd></>}
        <dt>版本</dt><dd><code>{task.revision}</code></dd>
      </dl>
      {run?.evidence && <details>
        <summary style={{ cursor: "pointer" }}>提交时的检查证据（{run.evidence.length} 项）</summary>
        {run.evidence.map(item => <p key={item.id}><strong>{item.title}</strong>　{item.evidence}</p>)}
      </details>}
      {(run?.plan || run?.review) && <div>
        <h3>历史结果</h3>
        <p className="muted-text">以下建议基于任务创建时的证据，请结合当前站点重新核实。</p>
        <ReviewResults run={run} />
      </div>}
      <section>
        <h3>执行记录</h3>
        <TaskEvents events={task.events} />
      </section>
    </div>
  </Drawer>;
}
