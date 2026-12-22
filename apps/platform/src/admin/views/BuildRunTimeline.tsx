"use client";

import React, { useEffect, useState } from "react";
import { Alert, Empty, Skeleton, Space, Tag, Timeline, Typography } from "antd";
import type { BuildFinding, BuildRoleId, BuildRoleStep, SiteBuildRun } from "@siteforge/contracts";
import { AdminRequestError, fetchSiteBuildRun } from "../api";

export const BUILD_ROLE_LABELS: Record<BuildRoleId, string> = {
  "fact-dossier-agent": "AGT-01 资料核验与事实解析",
  "reference-style-agent": "AGT-02 参考站采集与视觉 DNA",
  "media-curator-agent": "AGT-03 视觉素材与配图管理",
  "ia-cro-planner-agent": "AGT-04 信息架构与转化规划",
  "ui-forge-agent": "AGT-05 前端精修与双态锻造",
  "critic-qa-agent": "AGT-06 独立复核与质量审稿",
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

type LoadState = "loading" | "ready" | "missing" | "error";

/** 展示站点最近一次建站中总控对六类职责的调度过程、返工轮次与遗留问题。 */
export function BuildRunTimeline({ slug }: { slug: string }) {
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
            {run.mode === "create" ? "新建" : "重编"} · {run.source === "admin" ? "后台" : "命令行"} ·
            用时 {(run.duration_ms / 1000).toFixed(1)} 秒 · 返工 {run.rework.length}/{run.max_rework_rounds} 轮 ·
            {new Date(run.finished_at).toLocaleString()}
          </span>
        }
      />

      <div>
        <Typography.Title level={5} style={{ marginTop: 0 }}>六类职责执行过程</Typography.Title>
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
                  {step.round > 0 ? (
                    <Tag color="purple" style={{ marginInlineEnd: 0 }}>返工第 {step.round} 轮</Tag>
                  ) : null}
                  {step.contract === "failed" ? <Tag color="error">契约未通过</Tag> : null}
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
              <Typography.Text>{f.message}</Typography.Text>
            </div>
          ))}
        </div>
      ))}
    </Space>
  );
}
