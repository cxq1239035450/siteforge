import React, { useEffect, useRef, useState } from "react";
import { Alert, Button, Drawer, Space, Tag, Tooltip } from "antd";
import {
  ArrowRightOutlined,
  CheckCircleFilled,
  CheckOutlined,
  ClockCircleOutlined,
  CloseCircleFilled,
  CopyOutlined,
  HistoryOutlined,
  LoadingOutlined,
  StopOutlined,
} from "@ant-design/icons";
import {
  ActiveBuildRoleIdEnum,
  type TaskEvent,
  type TaskItem,
} from "@siteforge/contracts";
import { ReviewResults, areas, modes } from "./ReviewResults";
import type { AdminNavigateOptions } from "./SeoGeoAuditView";

export const taskStates = {
  paused: { label: "已暂停", color: "gold", icon: <ClockCircleOutlined /> },
  queued: { label: "排队中", color: "gold", icon: <ClockCircleOutlined /> },
  running: { label: "运行中", color: "processing", icon: <LoadingOutlined /> },
  complete: { label: "已完成", color: "green", icon: <CheckCircleFilled /> },
  failed: { label: "失败", color: "red", icon: <CloseCircleFilled /> },
  cancelled: { label: "已取消", color: "default", icon: <StopOutlined /> },
  stale: { label: "已过期", color: "orange", icon: <HistoryOutlined /> },
} as const;

export const yuan = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});

const ACTIVE_BUILD_STEPS = ActiveBuildRoleIdEnum.options.length;

let lastCopyAnnouncement = "";

/** 将执行日志与计费日志中的英文服务标识本地化为清晰中文。 */
export function localizeTaskEventMessage(text: string): string {
  return text
    .replace(/\bmastra\b/gi, "AI 分析")
    .replace(/\bbot\b/gi, "智能复核")
    .replace(/\bcrawl\b/gi, "网页抓取")
    .replace(/\bRakazo\b/gi, "智能复核");
}

/** 任务时间统一按操作者所在时区展示，配额日期单独使用 UTC。 */
export function taskTime(value: string) {
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

/** 在列表、详情与二次确认中标明原始复核范围、站点自运营与现役 6-Agent 建站步骤总数。 */
export function taskTitle({ kind, run, build }: TaskItem) {
  if (build) {
    const name = build.mode === "forge" ? "源码建站" : build.mode === "forge-edit" ? "源码改版"
      : build.mode === "block-forge" ? "区块锻造" : "站点生成";
    return `${name} · ${build.progress}/${ACTIVE_BUILD_STEPS}${
      build.outcome === "blocked" ? " · 未放行" : ""
    }`;
  }
  if (kind === "crawl") return "网页抓取";
  if (kind === "operate") return "站点自运营";
  return run ? `${areas[run.area]} · ${modes[run.mode]}` : "智能复核";
}

/** 任务状态同时保留文字和图形，便于快速查找失败的任务。 */
export function TaskStatus({ state }: Pick<TaskItem, "state">) {
  const { color, label, icon } = taskStates[state];
  return (
    <Tag color={color} icon={icon}>
      {label}
    </Tag>
  );
}

/** 按服务端记录顺序呈现操作人与本地化后的每次变更。 */
export function TaskEvents({ events }: { events: TaskEvent[] }) {
  if (!events.length) return <span className="muted-text">暂无记录</span>;
  return (
    <ol className="task-events">
      {events.map((event, index) => (
        <li key={event.at + index}>
          <div className="muted-text">
            <time dateTime={event.at}>{taskTime(event.at)}</time> ·{" "}
            {event.actor}
          </div>
          <div>{localizeTaskEventMessage(event.message)}</div>
        </li>
      ))}
    </ol>
  );
}

/** 非安全上下文下的只读文本复制兜底实现，复制完成后恢复原有焦点。 */
function legacyCopyText(value: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

/** 带无障碍反馈与剪贴板降级的任务标识复制按钮。 */
function CopyValueButton({
  value,
  label,
}: {
  value: string;
  label: string;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  /** 复制目标文本并在按钮旁通过非禁用态气泡播报结果。 */
  async function handleCopy() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        ok = true;
      } else {
        ok = legacyCopyText(value);
      }
    } catch {
      ok = legacyCopyText(value);
    }

    let msg = ok ? "已复制" : "复制失败";
    if (msg === lastCopyAnnouncement) {
      msg += "\u00A0";
    }
    lastCopyAnnouncement = msg;
    setStatus(ok ? "copied" : "failed");
    setAnnouncement(msg);
    timerRef.current = window.setTimeout(() => {
      setStatus("idle");
      setAnnouncement("");
      timerRef.current = null;
    }, 2000);
  }

  return (
    <span className="task-copy-wrap">
      <button
        type="button"
        className="task-copy-btn"
        aria-label={label}
        data-copied={status === "copied" ? "" : undefined}
        data-failed={status === "failed" ? "" : undefined}
        onClick={() => {
          void handleCopy();
        }}
      >
        {status === "copied" ? (
          <CheckOutlined aria-hidden="true" />
        ) : (
          <CopyOutlined aria-hidden="true" />
        )}
      </button>
      <span
        className="task-copy-tip"
        role="status"
        data-visible={status !== "idle" ? "true" : undefined}
      >
        {announcement}
      </span>
    </span>
  );
}

interface TaskDetailsProps {
  task: TaskItem;
  isAdmin: boolean;
  onClose: () => void;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}

/** 同一任务持续更新详情，历史建议只读展示，并提供前往复核、SEO 体检或企业档案的快捷入口。 */
export function TaskDetails({
  task,
  isAdmin,
  onClose,
  onNavigate,
}: TaskDetailsProps) {
  const { run, error = run?.error } = task;
  const canJumpSite = Boolean(onNavigate) && task.tenant !== "@platform";

  /** 关闭抽屉并跳转到对应的单站运营工作区。 */
  function jumpTo(tab: string) {
    if (!onNavigate) return;
    onClose();
    onNavigate(tab);
  }

  const quickLinks: Array<{ tab: string; label: string }> =
    task.kind === "build"
      ? [
          { tab: "sites", label: "前往站点管理" },
          { tab: "profile", label: "前往企业档案" },
          { tab: "seo-geo", label: "前往 SEO 体检" },
        ]
      : task.kind === "crawl"
        ? [
            { tab: "seo-geo", label: "前往 SEO 体检" },
            { tab: "review", label: "前往复核中心" },
          ]
        : task.kind === "operate"
          ? [
              ...(isAdmin
                ? [{ tab: "maintenance/self-operate", label: "前往运营提案" }]
                : []),
              { tab: "maintain", label: "前往巡检飞轮" },
              { tab: "seo-geo", label: "前往 SEO 体检" },
            ]
          : [
              { tab: "review", label: "前往复核中心" },
              { tab: "seo-geo", label: "前往 SEO 体检" },
              { tab: "profile", label: "前往企业档案" },
            ];

  return (
    <Drawer
      title="任务详情"
      open
      width="min(620px, 100vw)"
      onClose={onClose}
    >
      <div className="task-detail">
        <h3>
          <TaskStatus state={task.state} />
          {taskTitle(task)}
        </h3>
        <div>{localizeTaskEventMessage(task.stage)}</div>

        {canJumpSite && (
          <div className="task-detail-actions">
            <Space wrap size={8}>
              {quickLinks.map((link, idx) => (
                <Button
                  key={link.tab}
                  size="small"
                  type={idx === 0 ? "primary" : "default"}
                  ghost={idx === 0}
                  icon={<ArrowRightOutlined />}
                  iconPosition="end"
                  onClick={() => jumpTo(link.tab)}
                >
                  {link.label}
                </Button>
              ))}
            </Space>
          </div>
        )}

        {error && (
          <Alert
            type="warning"
            showIcon
            message={localizeTaskEventMessage(error)}
          />
        )}

        <dl>
          <dt>任务范围</dt>
          <dd>{task.tenant === "@platform" ? "平台公共采集" : task.tenant}</dd>
          <dt>发起人</dt>
          <dd>{task.actor}</dd>
          <dt>创建时间</dt>
          <dd>{taskTime(task.created_at)}</dd>
          <dt>最后更新</dt>
          <dd>{taskTime(task.updated_at)}</dd>
          <dt>尝试次数</dt>
          <dd>{task.attempts}</dd>
          <dt>服务调用</dt>
          <dd>
            {task.units} 次 · 预估 {yuan.format(task.cost)}
          </dd>
          <dt>任务 ID</dt>
          <dd className="task-code-cell">
            <code className="mono-chip">{task.id}</code>
            <CopyValueButton value={task.id} label="复制任务 ID" />
          </dd>
          {isAdmin && task.provider_id && (
            <>
              <dt>外部任务 ID</dt>
              <dd className="task-code-cell">
                <code className="mono-chip">{task.provider_id}</code>
                <CopyValueButton
                  value={task.provider_id}
                  label="复制外部任务 ID"
                />
              </dd>
            </>
          )}
          {isAdmin && run?.plan && (
            <>
              <dt>AI 分析运行号</dt>
              <dd>
                <code className="mono-chip">{run.plan.runId}</code>
              </dd>
            </>
          )}
          {isAdmin && run?.review && (
            <>
              <dt>智能复核运行号</dt>
              <dd>
                <code className="mono-chip">{run.review.runId}</code>
              </dd>
            </>
          )}
          <dt>数据版本</dt>
          <dd className="task-code-cell">
            <Tooltip title={`完整版本哈希：${task.revision}`}>
              <code className="mono-chip">{task.revision.slice(0, 8)}</code>
            </Tooltip>
            <CopyValueButton value={task.revision} label="复制完整版本哈希" />
          </dd>
        </dl>

        {run?.evidence && (
          <details className="task-evidence-details">
            <summary>提交时的检查证据（{run.evidence.length} 项）</summary>
            <ul className="task-evidence-list">
              {run.evidence.map((item) => (
                <li key={item.id}>
                  <strong>{item.title}</strong>
                  <span>{item.evidence}</span>
                </li>
              ))}
            </ul>
          </details>
        )}

        {(run?.plan || run?.review) && (
          <div>
            <h3 style={{ marginBlockEnd: 6 }}>历史复核结果</h3>
            <p className="muted-text" style={{ marginBlockStart: 0 }}>
              以下建议基于任务创建时的站点证据，请结合当前站点状态核实后再执行修改。
            </p>
            <ReviewResults run={run} isAdmin={isAdmin} />
          </div>
        )}

        <section>
          <h3>执行记录</h3>
          <TaskEvents events={task.events} />
        </section>
      </div>
    </Drawer>
  );
}
