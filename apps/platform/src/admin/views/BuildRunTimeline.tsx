"use client";

import React, { useEffect, useState } from "react";
import { Alert, Button, Empty, Popconfirm, Select, Skeleton, Space, Tag, Timeline, Typography, message } from "antd";
import type { ActiveBuildRoleId, BuildFinding, BuildRoleId, BuildRoleStep, BuildInspection, BuildVersions, SiteBuildRun } from "@siteforge/contracts";
import {
  AdminRequestError, fetchSiteBuildRun, decideBuildVersion, fetchBuildInspection, fetchBuildVersions, rebuildSiteFromProfile,
} from "../api";
import { BuildProgress, PreviewButton } from "./BuildControls";

export const ACTIVE_BUILD_ROLE_LABELS: Record<ActiveBuildRoleId, string> = {
  "fact-dossier-agent": "AGT-01 事实与证据解析",
  "brand-copywriter-agent": "AGT-02 品牌文案与双语创译",
  "media-art-director-agent": "AGT-03 视觉素材与艺术指导",
  "site-architect-agent": "AGT-04 全站视觉与信息架构师",
  "ui-forge-agent": "AGT-05 双态编译与前端锻造",
  "critic-qa-agent": "AGT-06 多模态视觉与质量审稿",
};

export const BUILD_ROLE_LABELS: Record<BuildRoleId, string> = {
  ...ACTIVE_BUILD_ROLE_LABELS,
  "reference-style-agent": "AGT-02 参考站采集与视觉 DNA（旧版）",
  "media-curator-agent": "AGT-03 视觉素材与配图管理（旧版）",
  "industry-architect-agent": "AGT-04 行业结构设计（旧版）",
  "ia-cro-planner-agent": "AGT-05 信息架构与转化规划（旧版）",
};

const STEP_STATUS: Record<BuildRoleStep["status"], { color: string; label: string; dot: string }> = {
  passed: { color: "success", label: "完成", dot: "green" },
  skipped: { color: "default", label: "跳过", dot: "gray" },
  failed: { color: "error", label: "失败", dot: "red" },
};

const REWORK_OUTCOME: Record<SiteBuildRun["rework"][number]["outcome"], { color: string; label: string }> = {
  improved: { color: "success", label: "已改善" },
  unchanged: { color: "default", label: "无改善" },
  "rolled-back": { color: "warning", label: "退步已回滚" },
};

export const BUILD_MODE_LABELS: Record<SiteBuildRun["mode"], string> = {
  create: "新建",
  rebuild: "重编",
  replan: "按画像重建",
  optimize: "对话优化",
};

type LoadState = "loading" | "ready" | "missing" | "error";

/** 展示站点最近一次建站中总控对七类职责的调度过程、返工轮次与遗留问题。 */
function LegacyRun({ slug }: { slug: string }) {
  const [run, setRun] = useState<SiteBuildRun | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setState("loading");
    fetchSiteBuildRun(slug)
      .then((data) => {
        if (!alive) return;
        setRun(data);
        setState("ready");
      })
      .catch((err: unknown) => {
        if (!alive) return;
        if (err instanceof AdminRequestError && err.status === 404) {
          setState("missing");
          return;
        }
        setError(err instanceof Error ? err.message : "读取建站记录失败");
        setState("error");
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  if (state === "loading") return <Skeleton active paragraph={{ rows: 6 }} />;
  if (state === "missing") {
    return <Empty description="该站点在建站总控上线前创建，暂无建站过程记录。重新执行 site:provision 后可生成。" />;
  }
  if (state === "error" || !run) return <Alert type="error" showIcon message={error || "读取建站记录失败"} />;
  return <BuildRunDetails run={run} />;
}

const states = { running: "执行中", failed: "执行失败", cancelled: "已取消", paused: "已暂停",
  stale: "已过期", blocked: "待处理", deliverable: "可审批" };

/** 保持正式版、所选候选与执行中任务的状态独立。管理员可选定角色重跑，后续阶段一律重新校验。 */
export function BuildRunTimeline({ slug, revision, submittedJob, onChange }: {
  slug: string; revision?: string; submittedJob?: string; onChange?: () => void;
}) {
  const [versions, setVersions] = useState<BuildVersions>();
  const [inspection, setInspection] = useState<BuildInspection>();
  const [selected, setSelected] = useState<string>();
  const [role, setRole] = useState<BuildRoleId>("critic-qa-agent");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [notice, context] = message.useMessage();
  const status = versions?.history.find(row => row.run_id === selected) ?? versions?.history[0];
  const id = status?.run_id;

  useEffect(() => {
    let alive = true;
    fetchBuildVersions(slug).then(data => { if (alive) { setVersions(data); setError(""); } })
      .catch(err => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [slug, revision, tick]);

  useEffect(() => {
    let alive = true;
    setInspection(undefined);
    if (id) fetchBuildInspection(slug, id).then(data => { if (alive) setInspection(data); })
      .catch(err => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [slug, id, versions]);

  /** 操作后重新读取服务端状态，不提前标记为成功。 */
  async function act(action: "verify" | "publish" | "rollback" | "rebuild", target: string) {
    setBusy(action);
    try {
      if (action === "rebuild") {
        const result = await rebuildSiteFromProfile(slug, { parent: target, from: role });
        notice.success("task" in result ? "已提交指定角色重跑" : "已生成新的候选");
        setSelected(undefined);
      } else {
        const data = await decideBuildVersion(slug, action, target);
        setVersions(data);
        notice.success(action === "verify" ? "已复验，请查看结论" : action === "publish" ? "已批准发布" : "已切回上一版");
      }
      onChange?.();
    } catch (err) { notice.error(err instanceof Error ? err.message : "版本操作失败"); }
    finally { setBusy(""); setTick(n => n + 1); }
  }
  if (!versions) return error ? <Alert type="error" message={error} action={<Button onClick={() => setTick(n => n + 1)}>重试</Button>} /> : <Skeleton active />;
  const active = submittedJob ? { tenant: slug, id: submittedJob } : versions.active;
  const verification = inspection?.status.run_id === id ? inspection?.verification : undefined;
  const disabled = Boolean(busy || active);
  const complete = !!inspection?.run && inspection.run.run_id === id;
  return <Space direction="vertical" style={{ width: "100%" }} size={12}>
    {context}
    {error && <Alert type="error" message={error} />}
    <Space wrap>
      <Tag color={versions.live ? "green" : "default"}>正式站 · {versions.live?.slice(0, 8) || "未发布"}</Tag>
      {versions.can_manage && versions.previous && <Popconfirm title="恢复上一版正式站？"
        description={"将切换到 " + versions.previous.slice(0, 8) + "，企业档案和候选历史保留。"}
        okText="确认回退" cancelText="取消" onConfirm={() => act("rollback", versions.previous!)}>
        <Button size="small" disabled={disabled} loading={busy === "rollback"}>回退上一版</Button>
      </Popconfirm>}
      <Button size="small" onClick={() => setTick(n => n + 1)}>刷新版本</Button>
    </Space>
    {active && <BuildProgress job={active} key={active.id} onFinish={() => {
      setSelected(undefined); setTick(n => n + 1); onChange?.();
    }} />}
    {status && id ? <>
      <Select aria-label="查看建站历史" value={id} onChange={setSelected} style={{ width: "100%" }}
        options={versions.history.map(row => ({ value: row.run_id, label: [
          row.started_at && new Date(row.started_at).toLocaleString(), row.run_id.slice(0, 8),
          row.run_id === versions.live ? "正式版" : states[row.state],
          row.score !== undefined ? row.score + " 分" : row.completed + "/" + Object.keys(ACTIVE_BUILD_ROLE_LABELS).length, row.stale && "资料已更新",
        ].filter(Boolean).join(" · ") }))} />
      {status.stale && <Alert showIcon type="warning" message="企业资料已更新。可查看历史，需完整重建后再审批。" />}
      {status.error && <Alert type="warning" message={status.error} />}
      <Space wrap>
        {complete && <PreviewButton slug={slug} id={id} />}
        {complete && <Tag color={status.verified ? "success" : "default"}>
          {status.verified ? "浏览器已通过" : status.verified_at ? "浏览器未通过" : "浏览器待验收"}</Tag>}
        {versions.can_manage && complete && <>
          <Button disabled={disabled || status.stale} loading={busy === "verify"} onClick={() => void act("verify", id)}>浏览器复验</Button>
          <Popconfirm title="批准此版本上线？" description={"将重新核对全部证据，正式域名切换到 " + id.slice(0, 8)}
            okText="批准发布" cancelText="取消" onConfirm={() => act("publish", id)}>
            <Button type="primary" disabled={disabled || status.stale || status.state !== "deliverable" || !status.verified || versions.live === id}
              loading={busy === "publish"}>批准发布</Button>
          </Popconfirm>
        </>}
      </Space>
      {verification && <div>
        <Typography.Text>SSR {verification.checked}/{verification.expected} 页 · 产品详情 {verification.products} 页 · 链接 {verification.anchors} 个 · 表单 {verification.forms} 个 · 图片 {verification.images} 张</Typography.Text>
        <div>{verification.views.map(view => <Tag key={view.locale + view.width} color={view.passed ? "success" : "error"}>
          {view.locale.toUpperCase()} {view.width}px {view.passed ? "通过" : "未通过"}</Tag>)}</div>
        {verification.errors > 0 && <Alert type="warning" message={"页面检查发现 " + verification.errors + " 项问题"}
          description={verification.affected.join("、") || "请查看验收明细"} />}
      </div>}
      {versions.can_manage && !status.stale && status.completed > 0 && <Space wrap>
        <Select aria-label="重跑起始角色" value={role} onChange={setRole} disabled={disabled} style={{ minWidth: 228 }}
          options={Object.entries(ACTIVE_BUILD_ROLE_LABELS).map(([value, label], i) => ({ value, label, disabled: i > status.completed }))} />
        <Popconfirm title="从选定角色重跑？" description="复用通过校验的前置阶段，重新运行该角色及其下游，生成独立候选。"
          okText="确认重跑" cancelText="取消" onConfirm={() => act("rebuild", id)}>
          <Button disabled={disabled || Object.keys(ACTIVE_BUILD_ROLE_LABELS).indexOf(role) > status.completed}
            loading={busy === "rebuild"}>从此角色重跑</Button>
        </Popconfirm>
      </Space>}
      {inspection?.run ? <BuildRunDetails run={inspection.run} /> : inspection ? <Timeline items={inspection.steps.map(step => ({
        color: STEP_STATUS[step.status].dot, children: step.code + " " + step.name + " · " + step.summary,
      }))} /> : !error && <Skeleton active />}
    </> : !active && <LegacyRun slug={slug} />}
  </Space>;
}

/** 渲染一次建站记录的结论、七类职责时间线、返工轮次与遗留问题。 */
export function BuildRunDetails({ run }: { run: SiteBuildRun }) {
  const autoFixable = run.open_findings.filter((f) => f.auto_fix).length;
  const verdict = run.outcome === "deliverable" ? "可交付" : "未放行";
  const grade = run.quality.grade.includes(verdict) ? "" : ` · ${run.quality.grade}`;
  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Alert
        type={run.outcome === "deliverable" ? "success" : "warning"}
        showIcon
        message={`${verdict} · 质量分 ${run.quality.total_score}${grade}`}
        description={
          <span className="muted-text" style={{ fontSize: 12 }}>
            {BUILD_MODE_LABELS[run.mode]} · {run.source === "admin" ? "后台" : "命令行"} ·
            用时 {(run.duration_ms / 1000).toFixed(1)} 秒 · 返工 {run.rework.length}/{run.max_rework_rounds} 轮 ·
            {new Date(run.finished_at).toLocaleString()}
          </span>
        }
      />

      <div>
        <Typography.Title level={5} style={{ marginTop: 0 }}>6-Agent 并行执行过程</Typography.Title>
        <Timeline
          items={run.steps.map((step, index) => ({
            key: `${step.role}-${step.round}-${index}`,
            color: STEP_STATUS[step.status].dot,
            children: (
              <div>
                <Space size={6} wrap>
                  <strong>{step.code} {step.name}</strong>
                  <Tag color={STEP_STATUS[step.status].color} style={{ marginInlineEnd: 0 }}>
                    {STEP_STATUS[step.status].label}
                  </Tag>
                  {step.parallel_group ? (
                    <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>并行 · {step.parallel_group}</Tag>
                  ) : null}
                  {step.execution_mode_used ? (
                    <Tag color={step.execution_mode_used === "llm" ? "purple" : "cyan"} style={{ marginInlineEnd: 0 }}>
                      {step.execution_mode_used}{step.llm_calls ? ` (${step.llm_calls}次)` : ""}
                    </Tag>
                  ) : null}
                  {step.round > 0 ? (
                    <Tag color="purple" style={{ marginInlineEnd: 0 }}>返工第 {step.round} 轮</Tag>
                  ) : null}
                  {step.reused && <Tag>复用检查点</Tag>}
                  <Tag color={step.contract === "failed" ? "error" : "default"}>契约{step.contract === "failed" ? "失败" : step.contract === "passed" ? "通过" : "未执行"}</Tag>
                  {step.quality_status && <Tag color={step.quality_status === "blocked" ? "warning" : "default"}>
                    质量{{ passed: "通过", blocked: "受阻", review: "待复查", unchecked: "未检查" }[step.quality_status]}</Tag>}
                  <span className="muted-text" style={{ fontSize: 12 }}>{step.duration_ms} ms</span>
                </Space>
                <div>{step.summary}</div>
                {step.note ? <div className="muted-text" style={{ fontSize: 12 }}>{step.note}</div> : null}
              </div>
            ),
          }))}
        />
      </div>

      {run.rework.length ? (
        <div>
          <Typography.Title level={5} style={{ marginTop: 0 }}>定向返工</Typography.Title>
          <Space direction="vertical" size={8} style={{ width: "100%" }}>
            {run.rework.map((round) => (
              <div key={round.round}>
                <Space size={6} wrap>
                  <strong>第 {round.round} 轮</strong>
                  <Tag color={REWORK_OUTCOME[round.outcome].color}>{REWORK_OUTCOME[round.outcome].label}</Tag>
                  <span className="muted-text" style={{ fontSize: 12 }}>
                    质量分 {round.score_before} → {round.score_after} · 问题 {round.blockers_before} → {round.blockers_after}
                  </span>
                </Space>
                {round.dispatched.map((d) => (
                  <div key={d.role} className="muted-text" style={{ fontSize: 12 }}>
                    派给 {BUILD_ROLE_LABELS[d.role]}：{d.actions.length ? d.actions.join("、") : "无可执行动作"}
                  </div>
                ))}
              </div>
            ))}
          </Space>
        </div>
      ) : null}

      <div>
        <Typography.Title level={5} style={{ marginTop: 0 }}>
          遗留问题（{run.open_findings.length} 项{autoFixable ? `，其中 ${autoFixable} 项返工后仍未解决` : ""}）
        </Typography.Title>
        {run.open_findings.length ? (
          <FindingList findings={run.open_findings} />
        ) : (
          <span className="muted-text">没有遗留问题。</span>
        )}
      </div>
    </Space>
  );
}

/** 按责任职责分组列出遗留问题，并标明需要人工处理还是可自动返工。 */
function FindingList({ findings }: { findings: BuildFinding[] }) {
  const owners = [...new Set(findings.map((f) => f.owner))];
  return (
    <Space direction="vertical" size={10} style={{ width: "100%" }}>
      {owners.map((owner) => (
        <div key={owner}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{BUILD_ROLE_LABELS[owner]}</div>
          {findings.filter((f) => f.owner === owner).map((f, i) => (
            <div key={`${f.code}-${i}`} style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
              <Tag color={f.auto_fix ? "purple" : "orange"} style={{ marginInlineEnd: 0, flex: "none" }}>
                {f.auto_fix ? "自动返工未解决" : "需人工"}
              </Tag>
              <div><Typography.Text>{f.message}</Typography.Text>
                {f.next_action && <div className="muted-text" style={{ fontSize: 12 }}>{[f.product, f.page, f.next_action].filter(Boolean).join(" · ")}</div>}
              </div>
            </div>
          ))}
        </div>
      ))}
    </Space>
  );
}
