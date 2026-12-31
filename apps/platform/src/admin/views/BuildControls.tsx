"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Popconfirm, Progress, Space, Tag, message } from "antd";
import { ExportOutlined } from "@ant-design/icons";
import { ActiveBuildRoleIdEnum, type TaskItem, type TenantSiteItem } from "@siteforge/contracts";
import { applyTaskAction, authorizePreview, fetchBuildTask } from "../api";

export const BUILD_ROLE_COUNT = ActiveBuildRoleIdEnum.options.length;

/** 点击时为候选签发短时授权，地址栏只展示站点和版本。 */
export function PreviewButton({ slug, id, href, small }: {
  slug: string; id?: string; href?: string; small?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [notice, context] = message.useMessage();

  /** 预先打开标签以保留本次点击的用户手势，授权失败后关闭空白页。 */
  async function openCandidate() {
    if (!id) return;
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    setPending(true);
    try {
      const { url } = await authorizePreview(slug, id);
      if (tab && !tab.closed) tab.location.replace(url);
      else window.location.assign(url);
    } catch (error) {
      tab?.close();
      notice.error(error instanceof Error ? error.message : "无法预览该版本");
    } finally { setPending(false); }
  }
  return <>{context}<Button size={small ? "small" : "middle"} loading={pending} icon={<ExportOutlined />}
    disabled={!id && !href} href={id ? undefined : href} target={id ? undefined : "_blank"} rel="noopener noreferrer"
    onClick={id ? () => void openCandidate() : undefined}>{id ? "预览候选" : "查看正式站"}</Button></>;
}

/** 新站和待审批重建优先展示候选，旧站保留正式站入口。 */
export function SitePreview({ site, small }: { site: TenantSiteItem; small?: boolean }) {
  return <PreviewButton slug={site.slug} id={site.candidate_id ?? site.forge_candidate} small={small}
    href={site.published === false ? undefined : site.preview_url} />;
}

type Track = Pick<TaskItem, "tenant" | "id">;

/** 创建和重建共用可恢复的进度显示，页面退出只停止轮询。 */
export function BuildProgress({ job, onFinish, onDismiss, onRetry }: {
  job: Track; onFinish: (task: TaskItem) => void; onDismiss?: () => void; onRetry?: (id: string) => void;
}) {
  const [task, setTask] = useState<TaskItem>();
  const [id, setId] = useState(job.id);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [tick, setTick] = useState(0);
  const latest = useRef(onFinish);
  latest.current = onFinish;

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    /** 按任务编号读取进度，不轮询整站历史或重新请求模型。 */
    async function poll() {
      try {
        const current = await fetchBuildTask(job.tenant, id);
        if (closed) return;
        setTask(current);
        setError("");
        if (["queued", "running", "paused"].includes(current.state)) {
          timer = setTimeout(poll, current.state === "paused" ? 6000 : 2000);
        } else latest.current(current);
      } catch (err) {
        if (!closed) setError(err instanceof Error ? err.message : "进度读取失败");
      }
    }
    void poll();
    return () => { closed = true; clearTimeout(timer); };
  }, [id, job.tenant, tick]);

  /** 同站点变更必须等待服务器确认，重试切换到新任务编号。 */
  async function change(action: "cancel" | "pause" | "resume" | "retry") {
    setPending(true);
    try {
      const result = await applyTaskAction(job.tenant, { action, id });
      if (action === "retry") {
        const next = result.tasks.find(t => t.build && t.id !== id && (t.build.parent === id || ["running", "queued"].includes(t.state)));
        if (!next) throw new Error("请在任务中心查看重试记录");
        setTask(next);
        setId(next.id);
        onRetry?.(next.id);
      }
      setTick(n => n + 1);
    } catch (err) { setError(err instanceof Error ? err.message : "操作失败"); }
    finally { setPending(false); }
  }
  const active = task && ["queued", "running", "paused"].includes(task.state);
  const stopped = task?.state === "cancelled" || task?.state === "failed";
  const count = task?.build?.progress ?? 0;
  return <Alert style={{ marginBlock: 10 }} type={error || stopped ? "warning" : "info"} showIcon
    message={<span role="status" aria-live="polite">{job.tenant} · {task?.stage || "读取建站进度"} · {count}/{BUILD_ROLE_COUNT}</span>}
    description={<Space direction="vertical" style={{ width: "100%" }}>
      <Progress size="small" percent={Math.min(100, Math.round(100 * count / BUILD_ROLE_COUNT))} showInfo={false} aria-label="已完成角色" />
      {error || task?.error ? <span role="alert">{error || task?.error}</span> : null}
      <Space wrap>
        {task?.build?.provider && <Tag color="blue">{task.build.provider === "codex-cli" ? "Codex CLI" : "AGY CLI"}</Tag>}
        <Tag>{id.slice(0, 8)}</Tag>
        {active && <><Button size="small" disabled={pending} onClick={() => void change(task.state === "paused" ? "resume" : "pause")}>
          {task.state === "paused" ? "继续建站" : "暂停"}
        </Button><Popconfirm title="取消本次建站？" description="保留已经完成的阶段和正式站。" okText="取消任务" cancelText="保留任务"
          onConfirm={() => change("cancel")}><Button size="small" disabled={pending}>取消任务</Button></Popconfirm></>}
        {stopped && <Button size="small" disabled={pending} onClick={() => void change("retry")}>从检查点重试</Button>}
        {error && <Button size="small" onClick={() => setTick(n => n + 1)}>刷新进度</Button>}
        {!active && onDismiss && <Button type="text" size="small" onClick={onDismiss}>关闭</Button>}
      </Space>
    </Space>} />;
}
