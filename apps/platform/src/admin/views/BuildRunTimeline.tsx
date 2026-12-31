"use client";

import React, { useEffect, useState } from "react";
import { Alert, Button, Empty, Popconfirm, Select, Skeleton, Space, Tag, Timeline, Typography, message } from "antd";
import type { ActiveBuildRoleId, BuildFinding, BuildRoleId, BuildRoleStep, BuildInspection, BuildVersions, SiteBuildRun } from "@siteforge/contracts";
import {
  AdminRequestError, fetchSiteBuildRun, decideBuildVersion, fetchBuildInspection, fetchBuildVersions, rebuildSiteFromProfile,
} from "../api";
import { BuildProgress, PreviewButton } from "./BuildControls";

export const ACTIVE_BUILD_ROLE_LABELS: Record<ActiveBuildRoleId, string> = {
  "fact-dossier-agent": "AGT-01 知识库与事实解析",
  "media-art-director-agent": "AGT-03 美工图片二次优化",
  "brand-copywriter-agent": "AGT-02 品牌多语文案",
  "site-architect-agent": "AGT-04 UI 架构与 B2B 模板选型",
  "ui-forge-agent": "AGT-05 Coding Agent 源码锻造",
  "critic-qa-agent": "AGT-06 独立站点评审与视觉返工",
};

/** 1 主管 + 6 Agent 源码锻造全链路顺序定义（展示并行阶段 AGT-02 ∥ AGT-04）。 */
export const FORGE_BUILD_ROLE_ORDER: ReadonlyArray<{
  role: ActiveBuildRoleId;
  code: string;
  label: string;
  parallel?: boolean;
}> = [
  { role: "fact-dossier-agent", code: "AGT-01", label: "知识库与事实解析" },
  { role: "media-art-director-agent", code: "AGT-03", label: "美工图片二次优化" },
  { role: "brand-copywriter-agent", code: "AGT-02", label: "品牌多语文案", parallel: true },
  { role: "site-architect-agent", code: "AGT-04", label: "UI 架构与 B2B 模板选型", parallel: true },
  { role: "ui-forge-agent", code: "AGT-05", label: "Coding Agent 源码锻造" },
  { role: "critic-qa-agent", code: "AGT-06", label: "独立站点评审与视觉返工" },
];

export const BUILD_ROLE_LABELS: Record<BuildRoleId, string> = {
  ...ACTIVE_BUILD_ROLE_LABELS,
  "reference-style-agent": "AGT-02 参考站采集与视觉 DNA（旧版）",
  "media-curator-agent": "AGT-03 视觉素材与配图管理（旧版）",
  "industry-architect-agent": "AGT-04 行业结构设计（旧版）",
  "ia-cro-planner-agent": "AGT-05 信息架构与转化规划（旧版）",
};

/** 从 SiteBuildRun 步骤与引擎记录中提取 1 主管 + 6 Agent 源码锻造关键徽章信号。 */
export interface ForgePipelineSignals {
  isForgePipeline: boolean;
  provider?: string;
  selectedBanner?: string;
  selectedWidgets: string[];
  derivedWebpCount?: number;
  derivedAvifCount?: number;
  containProductCount?: number;
  heroDemotedFromDocument: boolean;
  antiCropStatus?: "passed" | "failed" | "contain-enforced";
  vlmScore?: number;
}

/** 读取步骤 outputs 中首个命中的非空字符串字段。 */
function readOutputString(
  outputs: Record<string, string | number | boolean> | undefined,
  keys: readonly string[]
): string | undefined {
  if (!outputs) return undefined;
  for (const key of keys) {
    const value = outputs[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

/** 读取步骤 outputs 中首个命中的有限数字字段。 */
function readOutputNumber(
  outputs: Record<string, string | number | boolean> | undefined,
  keys: readonly string[]
): number | undefined {
  if (!outputs) return undefined;
  for (const key of keys) {
    const value = outputs[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

/** 读取步骤 outputs 中首个命中的布尔字段。 */
function readOutputBoolean(
  outputs: Record<string, string | number | boolean> | undefined,
  keys: readonly string[]
): boolean | undefined {
  if (!outputs) return undefined;
  for (const key of keys) {
    const value = outputs[key];
    if (typeof value === "boolean") return value;
  }
  return undefined;
}

/** 将底层 provider 标识规范化为后台可读名称。 */
function formatForgeProviderName(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes("codex")) return "Codex CLI";
  if (lower.includes("agy")) return "AGY CLI";
  return raw;
}

/** 解析建站运行记录中的 1 主管 + 6 Agent 源码锻造全链路指标，兼容新旧 build-run.json 格式。 */
export function extractForgePipelineSignals(run: SiteBuildRun): ForgePipelineSignals {
  const latestByRole = new Map<BuildRoleId, BuildRoleStep>();
  for (const step of run.steps) {
    latestByRole.set(step.role, step);
  }

  const engineMatch = run.engines?.find((item) =>
    /forge|codex-cli|agy-cli|code-forge|coding/i.test(`${item.stage} ${item.engine}`)
  );

  const mediaStep = latestByRole.get("media-art-director-agent");
  const archStep = latestByRole.get("site-architect-agent");
  const forgeStep = latestByRole.get("ui-forge-agent");
  const criticStep = latestByRole.get("critic-qa-agent");

  const providerRaw =
    readOutputString(forgeStep?.outputs, ["forge_provider", "provider", "cli_provider"]) ??
    readOutputString(archStep?.outputs, ["forge_provider", "provider"]) ??
    engineMatch?.engine;
  const provider = providerRaw ? formatForgeProviderName(providerRaw) : undefined;

  const selectedBanner =
    readOutputString(archStep?.outputs, [
      "selected_banner_pattern",
      "selectedBannerPattern",
      "banner_pattern",
      "b2b_banner",
      "banner",
    ]) ??
    readOutputString(forgeStep?.outputs, [
      "selected_banner_pattern",
      "selectedBannerPattern",
      "banner_pattern",
      "b2b_banner",
    ]);

  const widgetsRaw =
    readOutputString(archStep?.outputs, [
      "selected_widgets",
      "selectedWidgets",
      "b2b_widgets",
      "widgets",
    ]) ??
    readOutputString(forgeStep?.outputs, [
      "selected_widgets",
      "selectedWidgets",
      "b2b_widgets",
      "widgets",
    ]);
  const selectedWidgets = widgetsRaw
    ? Array.from(
        new Set(
          widgetsRaw
            .split(/[,，|]/)
            .map((item) => item.trim())
            .filter(Boolean)
        )
      )
    : [];

  const derivedWebpCount = readOutputNumber(mediaStep?.outputs, [
    "derived_webp_count",
    "derivedWebpCount",
    "webp_count",
  ]);
  const derivedAvifCount = readOutputNumber(mediaStep?.outputs, [
    "derived_avif_count",
    "derivedAvifCount",
    "avif_count",
  ]);
  const containProductCount = readOutputNumber(mediaStep?.outputs, [
    "contain_product_count",
    "containProductCount",
    "anti_crop_products",
  ]);
  const heroDemotedFromDocument = Boolean(
    readOutputBoolean(mediaStep?.outputs, [
      "hero_demoted_from_document",
      "heroDemotedFromDocument",
    ])
  );

  const antiCropBool = readOutputBoolean(criticStep?.outputs, [
    "anti_crop_passed",
    "antiCropPassed",
    "product_anti_crop_passed",
  ]);
  const cropIssuesCount = readOutputNumber(criticStep?.outputs, [
    "product_crop_issues",
    "crop_issues",
    "cropped_products",
  ]);
  let antiCropStatus: ForgePipelineSignals["antiCropStatus"];
  if (antiCropBool === false || (cropIssuesCount !== undefined && cropIssuesCount > 0)) {
    antiCropStatus = "failed";
  } else if (antiCropBool === true || cropIssuesCount === 0) {
    antiCropStatus = "passed";
  } else if (containProductCount !== undefined && containProductCount > 0) {
    antiCropStatus = "contain-enforced";
  }

  const vlmScore =
    readOutputNumber(criticStep?.outputs, [
      "vlm_score",
      "vlmScore",
      "visual_score",
      "visualScore",
    ]) ?? readOutputNumber(forgeStep?.outputs, ["vlm_score", "visual_score"]);

  const hasForgeStepMarker = run.steps.some((step) => {
    const track = readOutputString(step.outputs, ["build_track", "pipeline", "track"]);
    if (track && /forge/i.test(track)) return true;
    return /Coding Agent|源码锻造|B2B 模板|美工图片二次优化/i.test(`${step.name} ${step.summary}`);
  });

  const isForgePipeline = Boolean(
    engineMatch ||
      hasForgeStepMarker ||
      selectedBanner ||
      selectedWidgets.length > 0 ||
      derivedWebpCount !== undefined ||
      derivedAvifCount !== undefined ||
      containProductCount !== undefined ||
      vlmScore !== undefined ||
      antiCropStatus !== undefined
  );

  return {
    isForgePipeline,
    ...(provider ? { provider } : {}),
    ...(selectedBanner ? { selectedBanner } : {}),
    selectedWidgets,
    ...(derivedWebpCount !== undefined ? { derivedWebpCount } : {}),
    ...(derivedAvifCount !== undefined ? { derivedAvifCount } : {}),
    ...(containProductCount !== undefined ? { containProductCount } : {}),
    heroDemotedFromDocument,
    ...(antiCropStatus ? { antiCropStatus } : {}),
    ...(vlmScore !== undefined ? { vlmScore } : {}),
  };
}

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

const states = { running: "执行中", failed: "执行失败", cancelled: "已取消", paused: "已暂停",
  stale: "已过期", blocked: "待处理", deliverable: "可审批" };

/** 保持正式版、所选候选与执行中任务的状态独立。支持旧版候选与 1 主管 + 6 Agent 源码锻造全链路时间线并存展示。 */
export function BuildRunTimeline({ slug, revision, submittedJob, onChange }: {
  slug: string; revision?: string; submittedJob?: string; onChange?: () => void;
}) {
  const [versions, setVersions] = useState<BuildVersions>();
  const [inspection, setInspection] = useState<BuildInspection>();
  const [siteRun, setSiteRun] = useState<SiteBuildRun | null>(null);
  const [siteRunState, setSiteRunState] = useState<LoadState>("loading");
  const [siteRunError, setSiteRunError] = useState("");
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

  useEffect(() => {
    let alive = true;
    setSiteRun(null);
    setSiteRunState("loading");
    setSiteRunError("");
    fetchSiteBuildRun(slug)
      .then((data) => {
        if (!alive) return;
        setSiteRun(data);
        setSiteRunState("ready");
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setSiteRun(null);
        if (err instanceof AdminRequestError && err.status === 404) {
          setSiteRunState("missing");
          return;
        }
        setSiteRunError(err instanceof Error ? err.message : "读取建站记录失败");
        setSiteRunState("error");
      });
    return () => { alive = false; };
  }, [slug, revision, tick]);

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
  const siteRunSignals = siteRun ? extractForgePipelineSignals(siteRun) : null;
  const matchedVersionSiteRun = siteRun && id && siteRun.run_id === id ? siteRun : null;
  const displayRun = inspection?.run ?? matchedVersionSiteRun;
  const canPreviewSelected = complete || Boolean(matchedVersionSiteRun && siteRunSignals?.isForgePipeline);
  const showSupplementalForgeRun = Boolean(
    !displayRun &&
      siteRun &&
      siteRunSignals?.isForgePipeline &&
      status &&
      !["running", "paused"].includes(status.state)
  );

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
        {canPreviewSelected && <PreviewButton slug={slug} id={id} />}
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
        <Select aria-label="重跑起始角色" value={role} onChange={setRole} disabled={disabled} style={{ minWidth: 248 }}
          options={Object.entries(ACTIVE_BUILD_ROLE_LABELS).map(([value, label], i) => ({ value, label, disabled: i > status.completed }))} />
        <Popconfirm title="从选定角色重跑？" description="复用通过校验的前置阶段，重新运行该角色及其下游，生成独立候选。"
          okText="确认重跑" cancelText="取消" onConfirm={() => act("rebuild", id)}>
          <Button disabled={disabled || Object.keys(ACTIVE_BUILD_ROLE_LABELS).indexOf(role) > status.completed}
            loading={busy === "rebuild"}>从此角色重跑</Button>
        </Popconfirm>
      </Space>}
      {displayRun ? <BuildRunDetails run={displayRun} /> : inspection ? <>
        <Timeline items={inspection.steps.map(step => ({
          color: STEP_STATUS[step.status].dot, children: step.code + " " + step.name + " · " + step.summary,
        }))} />
        {showSupplementalForgeRun && siteRun ? (
          <Space direction="vertical" style={{ width: "100%" }} size={10}>
            <Space wrap>
              <Tag color="purple" style={{ marginInlineEnd: 0 }}>最新源码锻造全链路 · {siteRun.run_id.slice(0, 8)}</Tag>
              <PreviewButton slug={slug} id={siteRun.run_id} small />
            </Space>
            <BuildRunDetails run={siteRun} />
          </Space>
        ) : null}
      </> : !error && <Skeleton active />}
    </> : !active && (
      siteRunState === "loading" ? <Skeleton active paragraph={{ rows: 6 }} /> :
      siteRunState === "ready" && siteRun ? (
        <Space direction="vertical" style={{ width: "100%" }} size={12}>
          {siteRunSignals?.isForgePipeline ? (
            <Space wrap>
              <PreviewButton slug={slug} id={siteRun.run_id} />
              <Tag color="purple" style={{ marginInlineEnd: 0 }}>源码锻造候选 · {siteRun.run_id.slice(0, 8)}</Tag>
            </Space>
          ) : null}
          <BuildRunDetails run={siteRun} />
        </Space>
      ) : siteRunState === "error" ? (
        <Alert type="error" showIcon message={siteRunError || "读取建站记录失败"} />
      ) : (
        <Empty description="该站点在建站总控上线前创建，暂无建站过程记录。重新执行建站后可生成完整时间线。" />
      )
    )}
  </Space>;
}

/** 渲染单个步骤在源码锻造模式下的关键产出微徽章。 */
function StepTelemetryBadges({ step }: { step: BuildRoleStep }) {
  const badges: React.ReactNode[] = [];
  if (step.role === "media-art-director-agent") {
    const webp = readOutputNumber(step.outputs, ["derived_webp_count", "derivedWebpCount", "webp_count"]);
    const avif = readOutputNumber(step.outputs, ["derived_avif_count", "derivedAvifCount", "avif_count"]);
    const containCount = readOutputNumber(step.outputs, ["contain_product_count", "containProductCount"]);
    const demoted = readOutputBoolean(step.outputs, ["hero_demoted_from_document", "heroDemotedFromDocument"]);
    if (webp !== undefined || avif !== undefined) {
      badges.push(
        <Tag key="derived" color="cyan" style={{ marginInlineEnd: 0 }}>
          派生 WebP {webp ?? 0} · AVIF {avif ?? 0}
        </Tag>
      );
    }
    if (containCount !== undefined && containCount > 0) {
      badges.push(
        <Tag key="contain" color="geekblue" style={{ marginInlineEnd: 0 }}>
          防裁切 contain · {containCount} 款
        </Tag>
      );
    }
    if (demoted) {
      badges.push(
        <Tag key="demoted" color="gold" style={{ marginInlineEnd: 0 }}>
          PDF 首图已自动降级替换
        </Tag>
      );
    }
  } else if (step.role === "site-architect-agent") {
    const banner = readOutputString(step.outputs, ["selected_banner_pattern", "selectedBannerPattern", "banner_pattern", "b2b_banner"]);
    const widgets = readOutputString(step.outputs, ["selected_widgets", "selectedWidgets", "b2b_widgets"]);
    if (banner) {
      badges.push(
        <Tag key="banner" color="blue" style={{ marginInlineEnd: 0 }}>
          B2B Banner: {banner}
        </Tag>
      );
    }
    if (widgets) {
      badges.push(
        <Tag key="widgets" color="cyan" style={{ marginInlineEnd: 0 }}>
          B2B Widgets: {widgets}
        </Tag>
      );
    }
  } else if (step.role === "critic-qa-agent") {
    const vlm = readOutputNumber(step.outputs, ["vlm_score", "vlmScore", "visual_score", "visualScore"]);
    const antiCrop = readOutputBoolean(step.outputs, ["anti_crop_passed", "antiCropPassed"]);
    const cropIssues = readOutputNumber(step.outputs, ["product_crop_issues", "crop_issues"]);
    if (vlm !== undefined) {
      badges.push(
        <Tag key="vlm" color={vlm >= 85 ? "success" : "warning"} style={{ marginInlineEnd: 0 }}>
          VLM 视觉分 {vlm}/100
        </Tag>
      );
    }
    if (antiCrop === true || cropIssues === 0) {
      badges.push(
        <Tag key="anticrop-ok" color="success" style={{ marginInlineEnd: 0 }}>
          产品防裁切通过
        </Tag>
      );
    } else if (antiCrop === false || (cropIssues !== undefined && cropIssues > 0)) {
      badges.push(
        <Tag key="anticrop-fail" color="error" style={{ marginInlineEnd: 0 }}>
          检出产品裁切 {cropIssues ?? 1} 项
        </Tag>
      );
    }
  }
  if (!badges.length) return null;
  return <Space size={[4, 4]} wrap style={{ marginTop: 4 }}>{badges}</Space>;
}

/** 渲染一次建站记录的结论、1 主管 + 6 Agent 源码锻造或标准时间线、返工轮次与遗留问题。 */
export function BuildRunDetails({ run }: { run: SiteBuildRun }) {
  const autoFixable = run.open_findings.filter((f) => f.auto_fix).length;
  const verdict = run.outcome === "deliverable" ? "可交付" : "未放行";
  const grade = run.quality.grade.includes(verdict) ? "" : ` · ${run.quality.grade}`;
  const forgeSignals = extractForgePipelineSignals(run);

  const latestStepStatusByRole = new Map<BuildRoleId, BuildRoleStep["status"]>();
  for (const step of run.steps) {
    latestStepStatusByRole.set(step.role, step.status);
  }

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Alert
        type={run.outcome === "deliverable" ? "success" : "warning"}
        showIcon
        message={
          <Space size={6} wrap>
            <span>{verdict} · 质量分 {run.quality.total_score}{grade}</span>
            {forgeSignals.isForgePipeline ? (
              <Tag color="purple" style={{ marginInlineEnd: 0 }}>1 主管 + 6 Agent 源码锻造</Tag>
            ) : null}
            {forgeSignals.provider ? (
              <Tag color="blue" style={{ marginInlineEnd: 0 }}>{forgeSignals.provider}</Tag>
            ) : null}
          </Space>
        }
        description={
          <span className="muted-text" style={{ fontSize: 12 }}>
            {BUILD_MODE_LABELS[run.mode]} · {run.source === "admin" ? "后台" : "命令行"} ·
            用时 {(run.duration_ms / 1000).toFixed(1)} 秒 · 返工 {run.rework.length}/{run.max_rework_rounds} 轮 ·
            {new Date(run.finished_at).toLocaleString()}
          </span>
        }
      />

      {forgeSignals.isForgePipeline ? (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: 10,
            border: "1px solid var(--adm-border, #e2e8f0)",
            background: "var(--adm-canvas, #f8fafc)",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: "#334155", marginBottom: 8 }}>
            1 主管 + 6 Agent 协同链路（ORCH-00 确定性总控调度）
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 8 }}>
            {FORGE_BUILD_ROLE_ORDER.map((node, index) => {
              const stepStatus = latestStepStatusByRole.get(node.role);
              const color = stepStatus ? STEP_STATUS[stepStatus].color : "default";
              const separator =
                index === 0 ? null : node.role === "site-architect-agent" ? "∥" : "→";
              return (
                <React.Fragment key={node.role}>
                  {separator ? (
                    <span style={{ color: "#94a3b8", fontSize: 12, fontWeight: 600 }}>{separator}</span>
                  ) : null}
                  <Tag color={color} style={{ marginInlineEnd: 0 }}>
                    {node.code} {node.label}
                  </Tag>
                </React.Fragment>
              );
            })}
          </div>
          <Space size={[6, 6]} wrap>
            {forgeSignals.selectedBanner ? (
              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                B2B 首屏：{forgeSignals.selectedBanner}
              </Tag>
            ) : null}
            {forgeSignals.selectedWidgets.length > 0 ? (
              <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
                B2B 小组件：{forgeSignals.selectedWidgets.join(" / ")}
              </Tag>
            ) : null}
            {(forgeSignals.derivedWebpCount !== undefined || forgeSignals.derivedAvifCount !== undefined) ? (
              <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                美工派生：WebP {forgeSignals.derivedWebpCount ?? 0} · AVIF {forgeSignals.derivedAvifCount ?? 0}
              </Tag>
            ) : null}
            {forgeSignals.antiCropStatus ? (
              <Tag
                color={
                  forgeSignals.antiCropStatus === "failed"
                    ? "error"
                    : forgeSignals.antiCropStatus === "passed"
                      ? "success"
                      : "geekblue"
                }
                style={{ marginInlineEnd: 0 }}
              >
                {forgeSignals.antiCropStatus === "failed"
                  ? "防裁切：存在产品裁切待修复"
                  : forgeSignals.antiCropStatus === "passed"
                    ? "防裁切：全站实测通过"
                    : `防裁切：已启用 contain 保护 (${forgeSignals.containProductCount ?? 0} 款)`}
              </Tag>
            ) : null}
            {forgeSignals.heroDemotedFromDocument ? (
              <Tag color="gold" style={{ marginInlineEnd: 0 }}>
                文档页首图已降级替换
              </Tag>
            ) : null}
            {forgeSignals.vlmScore !== undefined ? (
              <Tag
                color={forgeSignals.vlmScore >= 85 ? "success" : "warning"}
                style={{ marginInlineEnd: 0 }}
              >
                VLM 视觉评分：{forgeSignals.vlmScore}/100
              </Tag>
            ) : null}
          </Space>
        </div>
      ) : null}

      <div>
        <Typography.Title level={5} style={{ marginTop: 0 }}>
          {forgeSignals.isForgePipeline
            ? "1 主管 + 6 Agent 源码锻造全链路时间线"
            : "6-Agent 并行执行过程"}
        </Typography.Title>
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
                <StepTelemetryBadges step={step} />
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
