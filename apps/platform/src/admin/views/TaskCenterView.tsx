"use client";

import React, { useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Pagination,
  Select,
  Skeleton,
  Space,
  message,
} from "antd";
import { ReloadOutlined, RobotOutlined } from "@ant-design/icons";
import type { TaskAction, TaskCenter, TaskItem } from "@siteforge/contracts";
import { applyTaskAction, fetchTaskCenter } from "../api";
import type { AdminNavigateOptions } from "./SeoGeoAuditView";
import {
  TaskDetails,
  TaskStatus,
  localizeTaskEventMessage,
  taskStates,
  taskTime,
  taskTitle,
  yuan,
} from "./TaskDetails";
import { TaskResources } from "./TaskResources";
import { useSiteWorkspace } from "./useSiteWorkspace";
import "./task-center.css";

const success = {
  pause: "已暂停建站",
  resume: "已恢复建站",
  cancel: "任务已取消",
  retry: "已提交重试请求",
  configure: "本站配额已更新",
  probe: "连通性检查已完成",
} as const;

const stateOptions = [
  { value: "all", label: "全部状态" },
  ...Object.entries(taskStates).map(([value, { label }]) => ({ value, label })),
];

const kindOptions = [
  { value: "all", label: "全部类型" },
  { value: "build", label: "站点生成" },
  { value: "review", label: "智能复核" },
  { value: "crawl", label: "网页抓取" },
  { value: "operate", label: "站点自运营" },
];

const pageSize = 10;
const TASK_LIST_LIMIT = 50;
type ManualAction = Extract<TaskAction, { id: string }>;

interface TaskCenterViewProps {
  slug: string;
  isAdmin: boolean;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}

/** 仅在有任务待处理时自动更新。 */
function hasActiveTask({ tasks }: TaskCenter) {
  return tasks.some(
    (task) => task.state === "queued" || task.state === "running"
  );
}

/** 建站可暂停、继续与取消，复核可取消与重试；同步抓取与站点自运营不提供人工取消或重试。 */
function manualAction(task: TaskItem): ManualAction["action"] | undefined {
  if (task.kind === "crawl" || task.kind === "operate") return;
  if (task.state === "paused") return "cancel";
  if (task.state === "queued" || task.state === "running") return "cancel";
  if (task.state === "failed" || task.state === "cancelled") return "retry";
}

/** 判断某条任务重试时是否受到并发互斥或今日配额限制（建站重试不误受网页抓取配额拦截）。 */
function getRetryBlockReason(
  task: TaskItem,
  guards: { reviewing: boolean; building: boolean; exhausted: boolean }
): string {
  if (task.kind === "review") {
    if (guards.reviewing) return "本站已有复核任务进行中";
    if (guards.exhausted) return "今日服务调用限额不足";
  }
  if (task.kind === "build") {
    if (guards.building) return "本站已有建站任务进行中或已暂停";
  }
  return "";
}

/** 在当前站点内跟踪任务、检查外部服务连通性、查看历史结果及用量，切换站点时由外层重建工作区。 */
export function TaskCenterView({
  slug,
  isAdmin,
  onNavigate,
}: TaskCenterViewProps) {
  const {
    data,
    reading,
    writing,
    error,
    actionError,
    pending,
    updatedAt,
    refresh,
    submit,
  } = useSiteWorkspace(slug, fetchTaskCenter, applyTaskAction, hasActiveTask);
  const [toast, context] = message.useMessage();
  const [state, setState] = useState("all");
  const [kind, setKind] = useState("all");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState("");
  const [confirmation, setConfirmation] = useState<ManualAction>();
  const [resourceModalOpen, setResourceModalOpen] = useState(false);

  const publicScope = slug === "@platform";
  const selected = data?.tasks.find((task) => task.id === selectedId);
  const target =
    confirmation && data?.tasks.find((task) => task.id === confirmation.id);
  const retry = confirmation?.action === "retry";
  const conflict =
    !!confirmation && (!target || manualAction(target) !== confirmation.action);

  /** 提交前再次校验角色、状态和站点，允许在未启用任务数据库时执行只读连通性检查。 */
  async function act(input: TaskAction) {
    if (!isAdmin || writing) return false;
    if (!data?.enabled && input.action !== "probe") return false;
    if ("id" in input) {
      const task = data?.tasks.find(
        (item) => item.id === input.id && item.tenant === slug
      );
      if (
        !task ||
        (input.action === "pause" || input.action === "resume"
          ? task.kind !== "build"
          : manualAction(task) !== input.action)
      ) {
        return false;
      }
    }
    if (!(await submit(input))) return false;
    void toast.success(success[input.action]);
    if ("id" in input) {
      setConfirmation(undefined);
      setState("all");
      setPage(1);
    }
    return true;
  }

  const filtered = useMemo(() => {
    if (!data) return [];
    const query = keyword.trim().toLowerCase();
    return data.tasks.filter((task) => {
      if (kind !== "all" && task.kind !== kind) return false;
      if (state !== "all" && task.state !== state) return false;
      if (!query) return true;
      return (
        taskTitle(task).toLowerCase().includes(query) ||
        localizeTaskEventMessage(task.stage).toLowerCase().includes(query) ||
        (task.error
          ? localizeTaskEventMessage(task.error).toLowerCase().includes(query)
          : false) ||
        task.actor.toLowerCase().includes(query) ||
        task.id.toLowerCase().includes(query) ||
        task.revision.toLowerCase().includes(query)
      );
    });
  }, [data, kind, state, keyword]);

  if (!data) {
    return reading ? (
      <Skeleton active />
    ) : (
      <Alert
        type="error"
        showIcon
        message={error || "无法加载任务中心"}
        action={
          <Button size="small" onClick={refresh}>
            重试
          </Button>
        }
      />
    );
  }
  if (
    data.tasks.some(
      (task) => task.tenant !== slug || (task.run && task.run.tenant_id !== slug)
    )
  ) {
    return (
      <Alert
        type="error"
        showIcon
        message="任务数据与当前站点不匹配，请重新选择站点。"
      />
    );
  }

  const current = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize))
  );
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);
  const refreshLabel = updatedAt?.toLocaleTimeString("zh-CN", {
    hour12: false,
  });
  const exhausted = !!data.usage && data.usage.used >= data.usage.limit;
  const reviewing = data.tasks.some(
    (task) => task.kind === "review" && manualAction(task) === "cancel"
  );
  const building = data.tasks.some(
    (task) =>
      task.kind === "build" &&
      (task.state === "queued" ||
        task.state === "running" ||
        task.state === "paused")
  );
  const guards = { reviewing, building, exhausted };
  const targetRetryReason =
    retry && target ? getRetryBlockReason(target, guards) : "";
  const showPageAlert = Boolean(
    error || (actionError && !confirmation && !resourceModalOpen)
  );
  const hitHistoryCap = data.tasks.length >= TASK_LIST_LIMIT;

  return (
    <div className="task-center">
      {context}
      <div className="page-heading">
        <div>
          <h1>任务中心</h1>
          <p>
            {publicScope
              ? "查看平台公共网页抓取记录、外部服务连通性与每日用量。平台公共采集单独计算配额。"
              : "查看本站的建站、网页抓取、智能复核与站点自运营进度、历史结果与服务用量。"}
            {!isAdmin && " 当前账号仅可只读查看。"}
          </p>
        </div>
        <Space wrap>
          <Button
            icon={<ReloadOutlined />}
            onClick={refresh}
            loading={reading}
            disabled={writing}
          >
            刷新
          </Button>
          {!publicScope && onNavigate && (
            <Button
              type="primary"
              icon={<RobotOutlined />}
              onClick={() => onNavigate("review")}
            >
              智能复核
            </Button>
          )}
        </Space>
      </div>

      {showPageAlert && (
        <Alert
          type="error"
          showIcon
          message={error || actionError}
          description="请刷新并确认最新状态后再操作。"
          action={
            <Button size="small" onClick={refresh} disabled={writing}>
              刷新状态
            </Button>
          }
        />
      )}

      {!data.enabled ? (
        <>
          <Alert
            showIcon
            type="info"
            message="当前运行在本地轻量模式（暂未连接任务数据库）"
            description={
              <div className="task-offline-desc">
                <div>
                  {!publicScope
                    ? "单站体检、运维巡检与同步复核仍可正常使用；接入任务数据库后，可在此追踪异步任务历史、执行重试与管理每日配额。"
                    : "接入任务数据库后，可在此查看平台公共采集历史与每日配额统计。"}
                  {isAdmin && " 下方仍可实时检查各项外部服务的连通性。"}
                </div>
                {isAdmin && (
                  <details className="task-dev-details">
                    <summary>管理员技术部署参考</summary>
                    <p className="muted-text">
                      如需启用 PostgreSQL 持久化任务队列与后台执行器，请在服务主机先启动基础设施（
                      <code>pnpm infra:up</code>），再启动配套队列服务（
                      <code>pnpm dev:knowframe</code>）。
                    </p>
                  </details>
                )}
              </div>
            }
          />
          {isAdmin && (
            <TaskResources
              data={data}
              slug={slug}
              isAdmin={isAdmin}
              busy={writing}
              error={actionError}
              onAction={act}
              onModalOpenChange={setResourceModalOpen}
            />
          )}
        </>
      ) : (
        <>
          <TaskResources
            data={data}
            slug={slug}
            isAdmin={isAdmin}
            busy={writing}
            error={actionError}
            onAction={act}
            onModalOpenChange={setResourceModalOpen}
          />

          <Card className="panel-card task-history">
            <div className="task-section-head">
              <div>
                <h2>任务记录</h2>
                <div className="muted-text">
                  {pending && "每 5 秒自动更新 · "}上次更新 {refreshLabel}
                </div>
              </div>
              <Space wrap>
                <Input.Search
                  allowClear
                  aria-label="搜索任务记录"
                  placeholder="搜索任务名称、阶段、错误或 ID…"
                  value={keyword}
                  onChange={(event) => {
                    setKeyword(event.target.value);
                    setPage(1);
                  }}
                  style={{ width: "min(230px, 100%)" }}
                />
                {!publicScope && (
                  <Select
                    aria-label="任务类型"
                    value={kind}
                    options={kindOptions}
                    style={{ width: 116 }}
                    onChange={(value) => {
                      setKind(value);
                      setPage(1);
                    }}
                  />
                )}
                <Select
                  aria-label="任务状态"
                  value={state}
                  options={stateOptions}
                  style={{ width: 116 }}
                  onChange={(value) => {
                    setState(value);
                    setPage(1);
                  }}
                />
              </Space>
            </div>

            {hitHistoryCap && (
              <div className="task-truncation-hint">
                当前展示最近 {TASK_LIST_LIMIT} 条任务记录（进行中任务优先置顶），可使用上方筛选或关键词快速定位。
              </div>
            )}

            {!visible.length ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  data.tasks.length ? "没有符合筛选条件的任务" : "暂无任务记录"
                }
              >
                {data.tasks.length > 0 && (
                  <Button
                    size="small"
                    onClick={() => {
                      setKind("all");
                      setState("all");
                      setKeyword("");
                      setPage(1);
                    }}
                  >
                    重置筛选
                  </Button>
                )}
              </Empty>
            ) : (
              <ul className="task-list">
                {visible.map((task) => {
                  const action = isAdmin && manualAction(task);
                  const blockReason =
                    action === "retry"
                      ? getRetryBlockReason(task, guards)
                      : "";
                  const blocked = Boolean(blockReason);
                  return (
                    <li key={task.id} className="task-row">
                      <div className="task-summary">
                        <div className="task-name">
                          <TaskStatus state={task.state} />
                          <strong>{taskTitle(task)}</strong>
                        </div>
                        <div>
                          {localizeTaskEventMessage(task.stage)}
                            {task.build && " · 已用 " + Math.max(0, Math.round(
                              ((task.state === "queued" || task.state === "running" ? Date.now() : Date.parse(task.updated_at))
                                - Date.parse(task.created_at)) / 1000
                            )) + " 秒"}
                          {task.attempts > 0 && ` · 尝试 ${task.attempts} 次`}
                        </div>
                        {task.error && (
                          <div className="task-error">
                            {localizeTaskEventMessage(task.error)}
                          </div>
                        )}
                        <div className="muted-text">
                          {task.actor} · {taskTime(task.updated_at)} 更新 · 版本{" "}
                          {task.revision.slice(0, 8)}
                        </div>
                      </div>
                      <div>
                        <div>{task.units} 次调用</div>
                        <div className="muted-text">
                          预估 {yuan.format(task.cost)}
                        </div>
                      </div>
                      <div>
                        <Space wrap>
                          <Button onClick={() => setSelectedId(task.id)}>
                            详情
                          </Button>
                          {task.build && action === "cancel" && (
                            <Button
                              disabled={writing || !!error}
                              onClick={() => {
                                void act({
                                  id: task.id,
                                  action:
                                    task.state === "paused"
                                      ? "resume"
                                      : "pause",
                                });
                              }}
                            >
                              {task.state === "paused" ? "继续" : "暂停"}
                            </Button>
                          )}
                          {action && (
                            <Button
                              danger={action === "cancel"}
                              disabled={writing || blocked || !!error}
                              onClick={() =>
                                setConfirmation({ action, id: task.id })
                              }
                            >
                              {action === "cancel" ? "取消" : "重试"}
                            </Button>
                          )}
                        </Space>
                        {blocked && (
                          <div className="muted-text" style={{ marginBlockStart: 4, fontSize: 12 }}>
                            {blockReason}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <Pagination
              current={current}
              pageSize={pageSize}
              total={filtered.length}
              onChange={setPage}
              align="end"
              hideOnSinglePage
              simple
              showSizeChanger={false}
            />
          </Card>

          {selected && (
            <TaskDetails
              task={selected}
              isAdmin={isAdmin}
              onClose={() => setSelectedId("")}
              onNavigate={onNavigate}
            />
          )}

          {isAdmin && confirmation && (
            <Modal
              open
              title={retry ? "重试任务？" : "取消任务？"}
              okText={retry ? "确认重试" : "确认取消"}
              cancelText="返回"
              okButtonProps={{
                danger: !retry,
                disabled: conflict || !!error || Boolean(targetRetryReason),
              }}
              confirmLoading={writing}
              onCancel={() => {
                if (!writing) setConfirmation(undefined);
              }}
              onOk={() => {
                void act(confirmation);
              }}
            >
              {target && (
                <p>
                  {slug} · {taskTitle(target)} · 版本{" "}
                  {target.revision.slice(0, 8)}
                </p>
              )}
              {conflict ? (
                <Alert
                  type="warning"
                  message="任务状态已变更，请返回列表查看。"
                />
              ) : targetRetryReason ? (
                <Alert type="warning" showIcon message={targetRetryReason} />
              ) : (
                <p>
                  {retry
                    ? "将按原任务请求重新提交。若涉及外部 AI 或网页抓取调用，可能会计入今日服务配额。"
                    : "取消后将停止后续处理。已经发送的外部请求可能仍会执行并计费。"}
                </p>
              )}
              {(actionError || error) && (
                <Alert
                  type="error"
                  showIcon
                  message={actionError || error}
                />
              )}
            </Modal>
          )}
        </>
      )}
    </div>
  );
}
