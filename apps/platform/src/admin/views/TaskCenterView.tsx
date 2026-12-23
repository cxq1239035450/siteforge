"use client";

import React, { useState } from "react";
import { Alert, Button, Card, Empty, Modal, Pagination, Select, Skeleton, Space, message } from "antd";
import { ReloadOutlined, RobotOutlined } from "@ant-design/icons";
import type { TaskAction, TaskCenter, TaskItem } from "@siteforge/contracts";
import { applyTaskAction, fetchTaskCenter } from "../api";
import { TaskDetails, TaskStatus, taskStates, taskTime, taskTitle, yuan } from "./TaskDetails";
import { TaskResources } from "./TaskResources";
import { useSiteWorkspace } from "./useSiteWorkspace";
import "./task-center.css";

const success = {
  pause: "已暂停建站", resume: "已恢复建站", cancel: "任务已取消", retry: "已提交重试请求", configure: "本站配额已更新", probe: "连通性检查已完成",
};
const stateOptions = [
  { value: "all", label: "全部状态" },
  ...Object.entries(taskStates).map(([value, { label }]) => ({ value, label })),
];
const kindOptions = [
  { value: "all", label: "全部类型" }, { value: "build", label: "站点生成" }, { value: "review", label: "智能复核" }, { value: "crawl", label: "网页抓取" },
];
const pageSize = 10;
type ManualAction = Extract<TaskAction, { id: string }>;

interface TaskCenterViewProps {
  slug: string;
  isAdmin: boolean;
  onNavigate: (key: string) => void;
}

/** 仅在有任务待处理时自动更新。 */
function hasActiveTask({ tasks }: TaskCenter) {
  return tasks.some(task => task.state === "queued" || task.state === "running");
}

/** 建站可暂停、继续与取消，复核可取消与重试。 */
function manualAction(task: TaskItem): ManualAction["action"] | undefined {
  if (task.kind === "crawl") return;
  if (task.state === "paused") return "cancel";
  if (task.state === "queued" || task.state === "running") return "cancel";
  if (task.state === "failed" || task.state === "cancelled") return "retry";
}

/** 在当前站点内跟踪任务、查看历史结果及用量，切换站点时由外层重建工作区。 */
export function TaskCenterView({ slug, isAdmin, onNavigate }: TaskCenterViewProps) {
  const { data, reading, writing, error, actionError, pending, updatedAt, refresh, submit } =
    useSiteWorkspace(slug, fetchTaskCenter, applyTaskAction, hasActiveTask);
  const [toast, context] = message.useMessage();
  const [state, setState] = useState("all");
  const [kind, setKind] = useState("all");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState("");
  const [confirmation, setConfirmation] = useState<ManualAction>();
  const publicScope = slug === "@platform";
  const selected = data?.tasks.find(task => task.id === selectedId);
  const target = confirmation && data?.tasks.find(task => task.id === confirmation.id);
  const retry = confirmation?.action === "retry";
  const conflict = !!confirmation && (!target || manualAction(target) !== confirmation.action);

  /** 提交前再次校验当前状态和站点，避免把过时的确认应用到变化后的任务。 */
  async function act(input: TaskAction) {
    if (!isAdmin || !data?.enabled || writing) return false;
    if ("id" in input) {
      const task = data.tasks.find(item => item.id === input.id && item.tenant === slug);
      if (!task || (input.action === "pause" || input.action === "resume"
        ? task.kind !== "build" : manualAction(task) !== input.action)) return false;
    }
    if (!await submit(input)) return false;
    void toast.success(success[input.action]);
    if ("id" in input) {
      setConfirmation(undefined);
      setState("all");
      setPage(1);
    }
    return true;
  }

  if (!data) return reading ? <Skeleton active /> : <Alert type="error" showIcon message={error}
    action={<Button onClick={refresh}>重试</Button>} />;
  if (data.tasks.some(task => task.tenant !== slug || (task.run && task.run.tenant_id !== slug))) {
    return <Alert type="error" message="任务数据与当前站点不匹配，请重新选择站点。" />;
  }

  const filtered = data.tasks.filter(task => (kind === "all" || task.kind === kind)
    && (state === "all" || task.state === state));
  const current = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);
  const refreshLabel = updatedAt?.toLocaleTimeString("zh-CN", { hour12: false });
  const exhausted = !!data.usage && data.usage.used >= data.usage.limit;
  const reviewing = data.tasks.some(task => task.kind === "review" && manualAction(task) === "cancel");

  return <div className="task-center">
    {context}
    <div className="page-heading">
      <div>
        <h1>任务中心</h1>
        <p>{publicScope ? "查看蓝图预览和未指定站点的外部审计记录与用量。平台公共采集单独计算配额。"
          : "查看本站的建站、抓取和复核进度、历史结果与服务用量。"}{!isAdmin && "当前账号仅可查看。"}</p>
      </div>
      <Space wrap>
        <Button icon={<ReloadOutlined />} onClick={refresh} loading={reading} disabled={writing}>刷新</Button>
        {!publicScope && <Button type="primary" icon={<RobotOutlined />} onClick={() => onNavigate("review")}>智能复核</Button>}
      </Space>
    </div>
    {(error || actionError) && <Alert type="error" showIcon message={error || actionError}
      description="请刷新并确认最新状态后再操作。" />}
    {!data.enabled ? <Alert showIcon type="info" message="暂未启用任务数据库"
      description={<>
        {!publicScope && "智能复核仍可同步执行。"}启用数据库后可在这里跟踪任务和用量。
        {isAdmin && <p>请先运行 <code>pnpm infra:up</code>，再运行 <code>pnpm dev:knowframe</code>。</p>}
      </>} /> : <>
      <TaskResources data={data} slug={slug} isAdmin={isAdmin} busy={writing}
        error={actionError} onAction={act} />
      <Card className="panel-card task-history">
        <div className="task-section-head">
          <div>
            <h2>任务记录</h2>
            <div className="muted-text">{pending && "每 5 秒自动更新 · "}上次更新 {refreshLabel}</div>
          </div>
          <Space wrap>
            {!publicScope && <Select aria-label="任务类型" value={kind} options={kindOptions} style={{ width: 116 }}
              onChange={value => { setKind(value); setPage(1); }} />}
            <Select aria-label="任务状态" value={state} options={stateOptions} style={{ width: 116 }}
              onChange={value => { setState(value); setPage(1); }} />
          </Space>
        </div>
        {!visible.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={data.tasks.length ? "没有符合筛选条件的任务" : "暂无任务记录"} /> :
          <ul className="task-list">
            {visible.map(task => {
              const action = isAdmin && manualAction(task);
              const blocked = action === "retry" && ((task.kind === "review" && reviewing) || exhausted);
              return <li key={task.id} className="task-row">
                <div className="task-summary">
                  <div className="task-name"><TaskStatus state={task.state} /><strong>{taskTitle(task)}</strong></div>
                  <div>{task.stage}{task.attempts > 0 && " · 尝试 " + task.attempts + " 次"}</div>
                  {task.error && <div className="task-error">{task.error}</div>}
                  <div className="muted-text">{task.actor} · {taskTime(task.updated_at)} 更新 · 版本 {task.revision.slice(0, 8)}</div>
                </div>
                <div>
                  <div>{task.units} 次调用</div>
                  <div className="muted-text">预估 {yuan.format(task.cost)}</div>
                </div>
                <div>
                  <Space wrap>
                    <Button onClick={() => setSelectedId(task.id)}>详情</Button>
                    {task.build && action === "cancel" && <Button disabled={writing || !!error}
                      onClick={() => void act({ id: task.id, action: task.state === "paused" ? "resume" : "pause" })}>
                      {task.state === "paused" ? "继续" : "暂停"}
                    </Button>}
                    {action && <Button danger={action === "cancel"} disabled={writing || blocked || !!error}
                      onClick={() => setConfirmation({ action, id: task.id })}>
                      {action === "cancel" ? "取消" : "重试"}
                    </Button>}
                  </Space>
                  {blocked && <div className="muted-text">{exhausted ? "今日限额不足" : "本站已有复核进行中"}</div>}
                </div>
              </li>;
            })}
          </ul>}
        <Pagination current={current} pageSize={pageSize} total={filtered.length} onChange={setPage}
          align="end" hideOnSinglePage simple showSizeChanger={false} />
      </Card>
      {selected && <TaskDetails task={selected} isAdmin={isAdmin} onClose={() => setSelectedId("")} />}
      {isAdmin && confirmation && <Modal open title={retry ? "重试任务？" : "取消任务？"}
        okText={retry ? "确认重试" : "确认取消"} cancelText="返回"
        okButtonProps={{ danger: !retry, disabled: conflict || !!error || (retry && ((target?.kind === "review" && reviewing) || exhausted)) }}
        confirmLoading={writing} onCancel={() => { if (!writing) setConfirmation(undefined); }}
        onOk={() => void act(confirmation)}>
        {target && <p>{slug} · {taskTitle(target)} · 版本 {target.revision.slice(0, 8)}</p>}
        {conflict ? <Alert type="warning" message="任务状态已变更，请返回列表查看。" /> :
          <p>{retry ? "将按原任务请求重新提交。服务调用会占用今日配额，可能产生费用。"
            : "取消后将停止后续处理。已经发送的外部请求可能仍会执行并计费。"}</p>}
        {(actionError || error) && <Alert type="error" showIcon message={actionError || error} />}
      </Modal>}
    </>}
  </div>;
}
