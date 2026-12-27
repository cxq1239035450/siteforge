"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Progress,
  Radio,
  Row,
  Skeleton,
  Space,
  Statistic,
  Steps,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import {
  BgColorsOutlined,
  CheckCircleOutlined,
  CloudUploadOutlined,
  DownloadOutlined,
  ExportOutlined,
  FileZipOutlined,
  ReloadOutlined,
  RocketOutlined,
  RollbackOutlined,
  SendOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import type {
  BuildReadiness,
  BuildVersions,
  EnterpriseProfile,
  OptimizableField,
  ProfileFactSaveResult,
  ReleasePointer,
  SiteOptimizeHistory,
  SiteOptimizeTurn,
  StorefrontSelectionChoice,
} from "@siteforge/contracts";
import {
  AdminRequestError,
  authorizePreview,
  decideBuildVersion,
  downloadEjectZip,
  fetchBuildVersions,
  fetchEnterpriseProfile,
  fetchOptimizeHistory,
  fetchSiteReadiness,
  rebuildSiteFromProfile,
  sendOptimizeMessage,
  undoOptimizeChange,
} from "../api";
import { BuildRunTimeline } from "./BuildRunTimeline";
import { PreviewButton } from "./BuildControls";
import { ProfileFactsPanel } from "./ProfileFactsPanel";
import { CatalogReviewPanel } from "./CatalogReviewPanel";

/** 跨视图跳转上下文参数（与控制台壳层导航契约一致）。 */
export type AdminNavigateOptions = {
  siteSlug?: string;
  route?: string;
  focusProductSku?: string;
};

interface EnterpriseProfileViewProps {
  slug: string;
  previewUrl?: string;
  focusProductSku?: string;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSiteChanged?: () => void;
}

const CHOICE_LABELS: Record<
  keyof StorefrontSelectionChoice,
  { title: string; values: Record<string, string> }
> = {
  hero: {
    title: "首屏版式",
    values: {
      split: "左文右图",
      banner: "整幅色块",
      centered: "居中标题",
      "editorial-fullbleed": "全幅画册深底",
      "bento-showcase": "拼盘网格",
      "industrial-spec": "工业规格总览",
    },
  },
  cards: {
    title: "卡片样式",
    values: { flat: "无边框", bordered: "描边", elevated: "投影浮起" },
  },
  journey: {
    title: "首页路径",
    values: {
      collections: "先系列目录",
      capabilities: "先工厂能力",
      comparison: "先参数对比",
    },
  },
  detail: {
    title: "详情页顺序",
    values: { evidence: "先工厂证据", sampling: "先选样问答" },
  },
  layout: {
    title: "目录版式",
    values: { editorial: "杂志式目录", standard: "标准目录" },
  },
  proof: {
    title: "证据顺序",
    values: { facilities: "先设施", process: "先工艺" },
  },
  question: {
    title: "问答依据",
    values: { features: "定性特征", specifications: "数值规格" },
  },
};

const VISUAL_TOKEN_VALUES: Record<string, Record<string, string>> = {
  header_layout: {
    "utility-industrial": "双层工业联络条",
    "clean-floating": "悬浮胶囊单层",
    "centered-editorial": "居中品牌画册",
    "split-enterprise": "左置导航企业栏",
  },
  footer_layout: {
    "enterprise-4col": "四栏企业全览",
    "cta-banded": "顶部询盘转化带",
    "minimal-editorial": "极简画册单行",
    "compact-3col": "经典紧凑三栏",
  },
  hero_carousel: { true: "强制轮播", false: "固定结构首屏" },
  surface_mood: {
    "clean-white": "纯白清爽",
    "warm-editorial": "暖调画册",
    "industrial-grid": "精密网格",
    "dark-tech": "深色科技",
  },
  density: { airy: "大留白", balanced: "标准", compact: "紧凑高密度" },
  section_rhythm: {
    uniform: "统一底色",
    "alternating-tint": "交替浅底",
    "high-contrast-bands": "深色对比带",
  },
  button_style: {
    solid: "实心按钮",
    pill: "胶囊圆弧",
    "outline-mono": "等宽线框",
    "underline-editorial": "编辑部底线",
  },
  media_frame: {
    "edge-to-edge": "满出血",
    "framed-border": "精密画框",
    "studio-cutout": "棚拍留白",
  },
  typography_mood: {
    "modern-sans": "现代无衬线",
    "editorial-serif": "优雅衬线",
    "technical-mono": "工程等宽",
    "geometric-bold": "粗黑几何",
  },
};

const FIELD_LABELS: Record<OptimizableField, string> = {
  hero: "首屏版式",
  header_layout: "页头结构",
  footer_layout: "页脚结构",
  hero_carousel: "首屏轮播",
  cards: "卡片样式",
  journey: "首页路径",
  detail: "详情页顺序",
  primary_color: "主色",
  accent_color: "强调色",
  surface_mood: "视觉气质",
  density: "版面密度",
  section_rhythm: "区块节奏",
  button_style: "按钮形态",
  media_frame: "图片画框",
  typography_mood: "排版气质",
  block_variant: "区块变体",
  block_tone: "区块色调",
  block_columns: "区块列数",
  block_media_ratio: "区块画幅",
};

const TURN_STATUS: Record<
  SiteOptimizeTurn["status"],
  { color: string; label: string }
> = {
  applied: { color: "success", label: "已应用" },
  rejected: { color: "error", label: "已拒绝" },
  "no-change": { color: "default", label: "无改动" },
  undone: { color: "warning", label: "已撤销" },
  failed: { color: "error", label: "失败" },
};

const LOCK_LABELS = {
  catalog: "原件逐款复核",
  build: "自动建站",
  optimize: "对话优化",
  undo: "撤销",
  extract: "读图提取",
  facts: "保存补充事实",
  operations: "线上运维检查",
} as const;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 把枚举值翻译为中文；颜色字段原样显示色值。 */
function valueLabel(field: OptimizableField, value: string): string {
  if (field === "primary_color" || field === "accent_color") return value;
  if (field in VISUAL_TOKEN_VALUES) {
    return VISUAL_TOKEN_VALUES[field][value] ?? value;
  }
  return (
    CHOICE_LABELS[field as keyof StorefrontSelectionChoice]?.values[value] ??
    value
  );
}

/** 格式化日期时间，非法时间安全回退。 */
function formatDateTime(iso?: string): string {
  if (!iso) return "时间未知";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString();
}

/** 色块加色值，便于肉眼核对主色与强调色。 */
function Swatch({ color }: { color: string }) {
  return (
    <Space size={6}>
      <span
        aria-hidden
        style={{
          display: "inline-block",
          inlineSize: 16,
          blockSize: 16,
          borderRadius: 4,
          background: color,
          border: "1px solid #e2e8f0",
        }}
      />
      <code>{color}</code>
    </Space>
  );
}

/** 单轮对话：展示原话、改动明细、质量分对比，并在已应用轮次提供预览变更与直达设计台/发布区按钮。 */
function TurnItem({
  slug,
  turn,
  onNavigateStudio,
  onScrollToVersions,
}: {
  slug: string;
  turn: SiteOptimizeTurn;
  onNavigateStudio?: () => void;
  onScrollToVersions: () => void;
}) {
  const [previewPending, setPreviewPending] = useState(false);
  const [notice, noticeContext] = message.useMessage();
  const scoreDiff =
    turn.score_before !== null && turn.score_after !== null
      ? turn.score_after - turn.score_before
      : null;

  /** 为本轮优化生成的隔离候选签发预览授权并在新标签页打开预览。 */
  async function openTurnPreview() {
    if (!turn.build_run_id) return;
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    setPreviewPending(true);
    try {
      const { url } = await authorizePreview(slug, turn.build_run_id);
      if (tab && !tab.closed) tab.location.replace(url);
      else window.location.assign(url);
    } catch (err) {
      tab?.close();
      notice.error(err instanceof Error ? err.message : "无法预览此变更版本");
    } finally {
      setPreviewPending(false);
    }
  }

  return (
    <div className="profile-turn">
      {noticeContext}
      <div className="profile-turn-user">
        <span className="muted-text" style={{ fontSize: 12 }}>
          {turn.actor} · {formatDateTime(turn.at)}
        </span>
        <div>{turn.message}</div>
      </div>
      <div className="profile-turn-reply">
        <Space size={6} wrap>
          <Tag
            color={TURN_STATUS[turn.status].color}
            style={{ marginInlineEnd: 0 }}
          >
            {TURN_STATUS[turn.status].label}
          </Tag>
          <span>{turn.reply}</span>
        </Space>
        {turn.changes.length ? (
          <ul className="profile-turn-changes">
            {turn.changes.map((c) => (
              <li key={c.field}>
                {FIELD_LABELS[c.field]}：{valueLabel(c.field, c.before)} →{" "}
                {valueLabel(c.field, c.after)}
              </li>
            ))}
          </ul>
        ) : null}
        {turn.ignored.length ? (
          <div className="muted-text" style={{ fontSize: 12 }}>
            未执行：{turn.ignored.join("；")}
          </div>
        ) : null}
        {turn.score_before !== null && turn.score_after !== null ? (
          <div className="muted-text" style={{ fontSize: 12 }}>
            质量分 {turn.score_before} → {turn.score_after}
            {scoreDiff ? `（${scoreDiff > 0 ? "+" : ""}${scoreDiff}）` : ""} ·
            问题 {turn.findings_before ?? "-"} → {turn.findings_after ?? "-"}
          </div>
        ) : null}
        {turn.warning ? (
          <Alert
            type={turn.status === "rejected" ? "error" : "warning"}
            showIcon
            message={turn.warning}
            style={{ marginTop: 6 }}
          />
        ) : null}
        {turn.status === "applied" ? (
          <Space wrap size={6} style={{ marginTop: 8 }}>
            {turn.build_run_id ? (
              <Button
                size="small"
                icon={<ExportOutlined />}
                loading={previewPending}
                onClick={() => void openTurnPreview()}
              >
                预览变更
              </Button>
            ) : null}
            {onNavigateStudio ? (
              <Button
                size="small"
                icon={<BgColorsOutlined />}
                onClick={onNavigateStudio}
              >
                打开可视化设计台
              </Button>
            ) : null}
            <Button
              size="small"
              icon={<RocketOutlined />}
              onClick={onScrollToVersions}
            >
              查看版本发布
            </Button>
          </Space>
        ) : null}
      </div>
    </div>
  );
}

/** 企业画像：按“健康度 → 补事实 → 生成预览 → 发布与导出”四步闭环管理单站资料、候选与线上版本。 */
export function EnterpriseProfileView({
  slug,
  previewUrl,
  focusProductSku,
  onNavigate,
  onSiteChanged,
}: EnterpriseProfileViewProps) {
  const [profile, setProfile] = useState<EnterpriseProfile | null>(null);
  const [readiness, setReadiness] = useState<BuildReadiness | null>(null);
  const [versions, setVersions] = useState<BuildVersions | null>(null);
  const [history, setHistory] = useState<SiteOptimizeHistory | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "build" | "optimize" | "undo">("");
  const [jobId, setJobId] = useState<string>();
  const [draft, setDraft] = useState("");
  const [showAllFacts, setShowAllFacts] = useState(false);
  const [factsBusy, setFactsBusy] = useState(false);
  const [versionRefreshKey, setVersionRefreshKey] = useState(0);
  const [savedFactsNotice, setSavedFactsNotice] = useState<{
    savedFields: number;
    removedGaps: number;
  } | null>(null);
  const [freshCandidateId, setFreshCandidateId] = useState<string | null>(null);
  const [localFocusSku, setLocalFocusSku] = useState<string | undefined>(
    focusProductSku
  );
  const [rollbackOpen, setRollbackOpen] = useState(false);
  const [rollbackTargetId, setRollbackTargetId] = useState<string>("");
  const [rollbackBusy, setRollbackBusy] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();

  const readinessSectionRef = useRef<HTMLDivElement | null>(null);
  const factsSectionRef = useRef<HTMLDivElement | null>(null);
  const buildTimelineSectionRef = useRef<HTMLDivElement | null>(null);
  const releaseSectionRef = useRef<HTMLDivElement | null>(null);
  const scrolledFocusRef = useRef<string>("");

  /** 重新读取企业画像、建站就绪度、版本发布指针与对话记录。 */
  const refresh = useCallback(async () => {
    try {
      const [next, ready, ver] = await Promise.all([
        fetchEnterpriseProfile(slug),
        fetchSiteReadiness(slug).catch(() => null),
        fetchBuildVersions(slug).catch(() => null),
      ]);
      setProfile(next);
      setReadiness(ready);
      setVersions(ver);
      setError("");
      if (next.can_manage) {
        setHistory(await fetchOptimizeHistory(slug));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取企业画像失败");
    }
  }, [slug]);

  useEffect(() => {
    setProfile(null);
    setReadiness(null);
    setVersions(null);
    setJobId(undefined);
    setHistory(null);
    setSavedFactsNotice(null);
    setFreshCandidateId(null);
    setVersionRefreshKey(0);
    setRollbackOpen(false);
    setRollbackTargetId("");
    scrolledFocusRef.current = "";
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setLocalFocusSku(focusProductSku);
    scrolledFocusRef.current = "";
  }, [focusProductSku]);

  useEffect(() => {
    if (!profile || !localFocusSku) return;
    const key = `${slug}:${localFocusSku}`;
    if (scrolledFocusRef.current === key) return;
    scrolledFocusRef.current = key;
    factsSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, [profile, localFocusSku, slug]);

  /** 平滑滚动到页面内的指定运营区块。 */
  const scrollToSection = useCallback(
    (ref: React.RefObject<HTMLDivElement | null>) => {
      ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    []
  );

  /** 将当前就绪度面板生成的客户补料清单导出为 Markdown 文件。 */
  function downloadReadinessSupplement() {
    if (!readiness?.supplement_markdown) return;
    const blob = new Blob([readiness.supplement_markdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `客户补料清单-${slug}.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** 按当前画像重新生成可预览候选，并同步刷新版本时间线与控制台站点状态。 */
  async function runBuild() {
    setBusy("build");
    try {
      const run = await rebuildSiteFromProfile(slug);
      setSavedFactsNotice(null);
      if ("task" in run) {
        setJobId(run.task.id);
        setFreshCandidateId(null);
        messageApi.success("已提交候选生成任务，可在下方版本记录查看实时进度");
        scrollToSection(buildTimelineSectionRef);
      } else {
        setFreshCandidateId(run.run_id);
        setVersionRefreshKey((k) => k + 1);
        messageApi.success(
          `新候选已生成（质量分 ${run.quality.total_score}），可直接预览或进入版本审批`
        );
        onSiteChanged?.();
      }
    } catch (err) {
      messageApi.error(
        err instanceof AdminRequestError || err instanceof Error
          ? err.message
          : "生成候选失败"
      );
    } finally {
      setBusy("");
      await refresh();
    }
  }

  /** 发送一句话给模型解读并应用版式与配色调整。 */
  async function send() {
    const text = draft.trim();
    if (text.length < 2) return;
    setBusy("optimize");
    try {
      const { turn, history: next } = await sendOptimizeMessage(slug, {
        message: text,
      });
      setHistory(next);
      setDraft("");
      if (turn.status === "applied") {
        setVersionRefreshKey((k) => k + 1);
        if (turn.build_run_id) setFreshCandidateId(turn.build_run_id);
        onSiteChanged?.();
      }
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "发送失败");
    } finally {
      setBusy("");
      await refresh();
    }
  }

  /** 撤销最近一次已应用的对话改动。 */
  async function undo() {
    setBusy("undo");
    try {
      const { history: next } = await undoOptimizeChange(slug);
      setHistory(next);
      setVersionRefreshKey((k) => k + 1);
      messageApi.success("已恢复到改动前");
      onSiteChanged?.();
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "撤销失败");
    } finally {
      setBusy("");
      await refresh();
    }
  }

  /** 补充核验事实保存成功后，强制刷新版本时间线、通知父级并弹出重建引导条。 */
  function handleFactsSaved(result: ProfileFactSaveResult) {
    setSavedFactsNotice({
      savedFields: result.saved_fields,
      removedGaps: result.removed_gaps,
    });
    setFreshCandidateId(null);
    setVersionRefreshKey((k) => k + 1);
    onSiteChanged?.();
    void refresh();
  }

  /** 将指定历史正式发布版本设为当前线上版本。 */
  async function handleConfirmRollback() {
    if (!rollbackTargetId) return;
    setRollbackBusy(true);
    try {
      const updated = await decideBuildVersion(
        slug,
        "rollback",
        rollbackTargetId,
        rollbackTargetId
      );
      setVersions(updated);
      setVersionRefreshKey((k) => k + 1);
      setRollbackOpen(false);
      messageApi.success(
        `已回退线上正式站至版本 ${rollbackTargetId.slice(0, 8)}`
      );
      onSiteChanged?.();
      await refresh();
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "回退历史版本失败"
      );
    } finally {
      setRollbackBusy(false);
    }
  }

  /** 触发下载当前已审核发布正式站的独立部署包 (.zip)。 */
  async function handleDownloadEjectZip() {
    setExportingZip(true);
    try {
      await downloadEjectZip(slug);
      messageApi.success("独立部署包 (.zip) 已开始下载");
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "导出独立部署包失败"
      );
    } finally {
      setExportingZip(false);
    }
  }

  const rollbackCandidates = useMemo((): ReleasePointer[] => {
    if (!versions) return [];
    const seen = new Set<string>();
    const list: ReleasePointer[] = [];
    for (const entry of versions.recent_releases ?? []) {
      if (entry.id === versions.live || !UUID_RE.test(entry.id) || seen.has(entry.id)) {
        continue;
      }
      seen.add(entry.id);
      list.push(entry);
    }
    if (
      versions.previous &&
      versions.previous !== versions.live &&
      UUID_RE.test(versions.previous) &&
      !seen.has(versions.previous)
    ) {
      list.push({
        id: versions.previous,
        published_at: "",
        hash: "",
      });
    }
    return list;
  }, [versions]);

  /** 打开多版本回退弹窗并预选最近可回退版本。 */
  function openRollbackModal() {
    setRollbackTargetId(rollbackCandidates[0]?.id ?? "");
    setRollbackOpen(true);
  }

  if (!profile) {
    return error ? (
      <Alert
        type="error"
        showIcon
        message={error}
        action={<Button onClick={() => void refresh()}>重试</Button>}
      />
    ) : (
      <Skeleton active paragraph={{ rows: 8 }} />
    );
  }

  const { company, counts, design, lock, completeness } = profile;
  const locked =
    lock.busy || Boolean(busy) || factsBusy || Boolean(jobId) || rollbackBusy;
  const photoPercent = counts.products
    ? Math.round((counts.products_with_photos / counts.products) * 100)
    : 0;
  const sourcedPercent = counts.specs_total
    ? Math.round((counts.sourced_specs / counts.specs_total) * 100)
    : 0;
  const run = profile.build_run;
  const intakeCategories = run?.steps.find(
    (s) => s.role === "fact-dossier-agent" && s.round === 0
  )?.outputs.categories;
  const categoryNote =
    typeof intakeCategories === "number" && intakeCategories !== counts.categories
      ? `资料原有 ${intakeCategories} 个，锻造后按证据归为 ${counts.categories} 个`
      : undefined;

  const canPreviewBuild = readiness ? readiness.can_preview !== false : true;
  const isPreviewOnlyBuild =
    readiness?.status === "not-ready" && canPreviewBuild;
  const latestHistory = versions?.history[0];
  const candidateIsStale = Boolean(latestHistory?.stale);
  const needsRebuildBanner =
    profile.can_manage && (Boolean(savedFactsNotice) || candidateIsStale);

  const activeReleaseMeta = versions?.recent_releases?.find(
    (entry) => entry.id === versions.live
  );
  const hasExportableRelease = Boolean(
    versions?.live && versions.live !== "legacy" && !activeReleaseMeta?.legacy
  );
  const hasLiveSite = Boolean(versions?.live);

  const blockerCount =
    readiness?.gaps.filter((g) => g.severity === "blocker").length ?? 0;
  const downgradeCount =
    readiness?.gaps.filter((g) => g.severity === "downgrade").length ?? 0;

  let currentStep = 0;
  if (localFocusSku) {
    currentStep = 1;
  } else if (savedFactsNotice || candidateIsStale || jobId) {
    currentStep = 2;
  } else if (hasLiveSite || (latestHistory?.verified && latestHistory.state === "deliverable")) {
    currentStep = 3;
  } else if (run?.candidate_hash || freshCandidateId) {
    currentStep = 2;
  } else if ((readiness?.gaps.length ?? 0) > 0 || profile.pending_facts.length > 0) {
    currentStep = 1;
  }

  /** 点击顶部 4 步流程栏时滚动至对应操作卡片。 */
  function handleStepClick(stepIndex: number) {
    const targets = [
      readinessSectionRef,
      factsSectionRef,
      buildTimelineSectionRef,
      releaseSectionRef,
    ];
    const target = targets[stepIndex];
    if (target?.current) {
      scrollToSection(target);
    } else {
      scrollToSection(buildTimelineSectionRef);
    }
  }

  const timelineRevision = `${jobId ?? run?.run_id ?? ""}:${versionRefreshKey}`;

  return (
    <Space
      direction="vertical"
      size={16}
      style={{ width: "100%" }}
      className="profile-view"
    >
      {contextHolder}

      <Card size="small">
        <Steps
          size="small"
          current={currentStep}
          onChange={handleStepClick}
          items={[
            {
              title: "1. 资料健康度",
              description: readiness
                ? blockerCount > 0
                  ? `${blockerCount} 项发布阻断`
                  : readiness.gaps.length > 0
                    ? `${readiness.gaps.length} 项待优化`
                    : "已通过检查"
                : "查看完整度",
            },
            {
              title: "2. 补充核验事实",
              description:
                profile.pending_facts.length > 0
                  ? `${profile.pending_facts.length} 项待补明细`
                  : "事实已补齐",
            },
            {
              title: "3. 生成/预览候选",
              description: savedFactsNotice || candidateIsStale
                ? "资料已更新，待重新生成"
                : latestHistory
                  ? `最新候选 ${latestHistory.run_id.slice(0, 8)}`
                  : "生成隔离候选",
            },
            {
              title: "4. 审批发布与导出",
              description: hasLiveSite
                ? `线上版 ${versions?.live?.slice(0, 8)}`
                : "复验后上线与打包",
            },
          ]}
        />
      </Card>

      {needsRebuildBanner ? (
        <Alert
          type="warning"
          showIcon
          message={
            savedFactsNotice
              ? `已更新 ${savedFactsNotice.savedFields} 项核验事实${
                  savedFactsNotice.removedGaps > 0
                    ? `（消除 ${savedFactsNotice.removedGaps} 项待补）`
                    : ""
                }，需重新生成候选以生效`
              : "已更新核验事实，当前候选版本已过期，需重新生成候选以生效"
          }
          description={
            isPreviewOnlyBuild
              ? "当前仍有正式发布阻断项，正式发布门禁保持开启；您可先一键生成可预览候选检查最新内容效果，补齐阻断项后再审批发布。"
              : "新生成的隔离候选不会影响线上正式站，预览确认并完成浏览器复验后再批准发布。"
          }
          action={
            <Space wrap>
              <Button
                type="primary"
                size="small"
                icon={<ThunderboltOutlined />}
                loading={busy === "build"}
                disabled={(locked && busy !== "build") || !canPreviewBuild}
                onClick={() => void runBuild()}
              >
                生成候选并预览
              </Button>
              {savedFactsNotice ? (
                <Button
                  size="small"
                  onClick={() => setSavedFactsNotice(null)}
                >
                  稍后处理
                </Button>
              ) : null}
            </Space>
          }
        />
      ) : null}

      {freshCandidateId && !needsRebuildBanner ? (
        <Alert
          type="success"
          showIcon
          closable
          onClose={() => setFreshCandidateId(null)}
          message={`新候选 ${freshCandidateId.slice(0, 8)} 已生成，可立即预览效果或前往审批上线`}
          action={
            <Space wrap>
              <PreviewButton slug={slug} id={freshCandidateId} small />
              {onNavigate ? (
                <Button
                  size="small"
                  icon={<BgColorsOutlined />}
                  onClick={() => onNavigate("studio", { siteSlug: slug })}
                >
                  打开可视化设计台
                </Button>
              ) : null}
              <Button
                size="small"
                icon={<RocketOutlined />}
                onClick={() => scrollToSection(buildTimelineSectionRef)}
              >
                去版本审批
              </Button>
            </Space>
          }
        />
      ) : null}

      <Card>
        <Space direction="vertical" size={8} style={{ width: "100%" }}>
          <Space
            size={8}
            wrap
            style={{ justifyContent: "space-between", width: "100%" }}
          >
            <Space size={8} wrap>
              <Typography.Title level={4} style={{ margin: 0 }}>
                {company.brand_name}
              </Typography.Title>
              <Tag color="geekblue">{company.industry}</Tag>
              {lock.busy ? (
                <Tag color="processing">
                  {LOCK_LABELS[lock.kind ?? "build"]}进行中 · {lock.actor}
                </Tag>
              ) : null}
            </Space>
            <Space size={8} wrap>
              <PreviewButton
                slug={slug}
                href={previewUrl}
                id={freshCandidateId ?? (run?.candidate_hash ? run.run_id : undefined)}
              />
              {onNavigate ? (
                <Button
                  icon={<BgColorsOutlined />}
                  onClick={() => onNavigate("studio", { siteSlug: slug })}
                >
                  可视化设计台
                </Button>
              ) : null}
              <Button
                icon={<ReloadOutlined />}
                onClick={() => void refresh()}
                disabled={Boolean(busy)}
              >
                刷新
              </Button>
              {profile.can_manage ? (
                <Popconfirm
                  title={
                    isPreviewOnlyBuild
                      ? "生成预览候选（正式发布仍受门禁保护）"
                      : "按画像生成新候选"
                  }
                  description={
                    isPreviewOnlyBuild
                      ? "当前存在正式发布阻断项，本次将生成可预览的隔离候选供核查效果；正式站保持不变，补齐阻断项并复验通过后才可批准发布。"
                      : "将按最新核验资料与配图生成独立候选。正式站保持当前版本，需通过复验并批准后才会切换。"
                  }
                  okText="开始生成"
                  cancelText="取消"
                  onConfirm={() => void runBuild()}
                  disabled={locked || !canPreviewBuild}
                >
                  <Button
                    type="primary"
                    icon={<ThunderboltOutlined />}
                    loading={busy === "build"}
                    disabled={(locked && busy !== "build") || !canPreviewBuild}
                    title={
                      !canPreviewBuild
                        ? "当前资料尚不足以生成预览，请先补齐基础公司与产品信息"
                        : undefined
                    }
                  >
                    {!canPreviewBuild
                      ? "补齐基础资料后可生成"
                      : isPreviewOnlyBuild
                        ? "生成预览候选"
                        : "按画像生成候选"}
                  </Button>
                </Popconfirm>
              ) : null}
            </Space>
          </Space>
          <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
            <Descriptions.Item label="公司全称">
              {company.legal_name}
            </Descriptions.Item>
            <Descriptions.Item label="域名">{company.domain}</Descriptions.Item>
            <Descriptions.Item label="语种">
              {company.locales
                .map((l) => (l === company.default_locale ? `${l}（默认）` : l))
                .join("、")}
            </Descriptions.Item>
            <Descriptions.Item label="邮箱">
              {company.email || "未提供"}
            </Descriptions.Item>
            <Descriptions.Item label="电话">
              {company.phone || "未提供"}
            </Descriptions.Item>
            <Descriptions.Item label="地址">
              {company.addresses} 条
            </Descriptions.Item>
          </Descriptions>
        </Space>
      </Card>

      {profile.can_manage ? (
        <div ref={releaseSectionRef}>
          <Card
            size="small"
            title={
              <Space size={8} wrap>
                <CloudUploadOutlined style={{ color: "#4f46e5" }} />
                <span>线上发布与独立部署包</span>
                {hasLiveSite ? (
                  <Tag icon={<CheckCircleOutlined />} color="success">
                    线上运行中 ·{" "}
                    {versions?.live === "legacy"
                      ? "初始正式版"
                      : versions?.live?.slice(0, 8)}
                  </Tag>
                ) : (
                  <Tag color="default">尚未正式发布</Tag>
                )}
                {activeReleaseMeta?.published_at ? (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    发布于 {formatDateTime(activeReleaseMeta.published_at)}
                  </Typography.Text>
                ) : null}
              </Space>
            }
          >
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                {hasExportableRelease
                  ? "正式版本快照已锁定，补充资料或编辑草稿不会影响线上运行与独立包导出；可随时回退至近期已发布版本或下载离线部署包。"
                  : hasLiveSite
                    ? "当前为旧版直接托管站，在下方版本记录完成一次新候选复验并批准发布后，即可启用多版本回退与独立部署包导出。"
                    : "请先在下方「建站版本与审批」中对最新候选完成浏览器复验并批准上线，上线后可随时下载独立部署包 (.zip)。"}
              </Typography.Text>

              <Space wrap size={8}>
                {hasLiveSite && previewUrl ? (
                  <Button
                    size="small"
                    icon={<ExportOutlined />}
                    href={previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    访问正式站
                  </Button>
                ) : null}
                <Tooltip
                  title={
                    rollbackCandidates.length === 0
                      ? "暂无可回退的历史正式发布版本"
                      : `共有 ${rollbackCandidates.length} 个历史正式版本可供一键回退`
                  }
                >
                  <Button
                    size="small"
                    icon={<RollbackOutlined />}
                    disabled={locked || rollbackCandidates.length === 0}
                    loading={rollbackBusy}
                    onClick={openRollbackModal}
                  >
                    多版本回退
                    {rollbackCandidates.length > 0
                      ? ` (${rollbackCandidates.length})`
                      : ""}
                  </Button>
                </Tooltip>
                <Tooltip
                  title={
                    hasExportableRelease
                      ? "下载当前线上已审正式版本的完整 Next.js 独立部署 ZIP 压缩包"
                      : "仅通过复验并批准发布的正式版本支持导出独立部署包"
                  }
                >
                  <Button
                    size="small"
                    type="primary"
                    ghost
                    icon={<FileZipOutlined />}
                    loading={exportingZip}
                    disabled={locked || !hasExportableRelease}
                    onClick={() => void handleDownloadEjectZip()}
                  >
                    导出独立部署包 (.zip)
                  </Button>
                </Tooltip>
              </Space>
            </div>
          </Card>
        </div>
      ) : null}

      <div ref={readinessSectionRef}>
        <Card
          size="small"
          title={
            <Space size={8} wrap>
              <span>资料健康度与待补缺口</span>
              {readiness ? (
                <Tag
                  color={
                    readiness.status === "ready"
                      ? "success"
                      : readiness.status === "ready-with-downgrade"
                        ? "warning"
                        : "error"
                  }
                >
                  {readiness.status === "ready"
                    ? "资料就绪，待建站验收"
                    : readiness.status === "ready-with-downgrade"
                      ? "可降级建站，待验收"
                      : canPreviewBuild
                        ? "暂不可正式发布（可生成预览）"
                        : "暂不可建站"}
                </Tag>
              ) : null}
              <Tag color="default">
                完整度 {completeness.score} 分
              </Tag>
            </Space>
          }
          extra={
            <Space wrap size={6}>
              {profile.can_manage ? (
                <CatalogReviewPanel key={slug} slug={slug} disabled={locked}
                  onSigned={() => { setVersionRefreshKey(n => n + 1); void refresh(); }} />
              ) : null}
              {profile.can_manage ? (
                <Button
                  size="small"
                  type="primary"
                  ghost
                  onClick={() => scrollToSection(factsSectionRef)}
                >
                  去补充核验事实
                </Button>
              ) : null}
              {readiness?.supplement_markdown ? (
                <Button
                  size="small"
                  icon={<DownloadOutlined />}
                  onClick={downloadReadinessSupplement}
                >
                  导出客户补料清单 (.md)
                </Button>
              ) : null}
            </Space>
          }
        >
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            {readiness ? (
              <>
                <Alert
                  type={
                    readiness.status === "ready"
                      ? "success"
                      : readiness.status === "ready-with-downgrade"
                        ? "warning"
                        : "error"
                  }
                  showIcon
                  message={readiness.summary}
                  description={
                    readiness.downgrades.length
                      ? `降级策略：${readiness.downgrades.join("；")}`
                      : undefined
                  }
                />
                <Space size={8} wrap>
                  <Tag color="blue">
                    完整详情页：{readiness.product_tiers.full_detail} 款
                  </Tag>
                  <Tag color="gold">
                    降级询盘详情：{readiness.product_tiers.inquiry_detail} 款
                  </Tag>
                  <Tag>
                    纯系列概览：{readiness.product_tiers.series_only} 项
                  </Tag>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    口径说明：「发布门禁缺口」为当前实时计算的建站放行检查项（阻断{" "}
                    {blockerCount} / 降级 {downgradeCount}）；「档案待补明细」为逐条记录的资料字段清单（共{" "}
                    {profile.pending_facts.length} 项），两者在下方补充核验事实保存后同步消除。
                  </Typography.Text>
                </Space>
              </>
            ) : null}

            <Tabs
              size="small"
              items={[
                {
                  key: "readiness-gaps",
                  label: `发布门禁缺口 (${readiness?.gaps.length ?? 0})`,
                  children:
                    readiness && readiness.gaps.length > 0 ? (
                      <Table
                        size="small"
                        pagination={{ pageSize: 6, hideOnSinglePage: true }}
                        rowKey={(row) =>
                          `${row.code}-${row.field}-${row.item}`
                        }
                        dataSource={readiness.gaps}
                        columns={[
                          {
                            title: "级别",
                            dataIndex: "severity",
                            width: 88,
                            render: (sev: string) => (
                              <Tag
                                color={
                                  sev === "blocker"
                                    ? "error"
                                    : sev === "downgrade"
                                      ? "warning"
                                      : "default"
                                }
                              >
                                {sev === "blocker"
                                  ? "阻断"
                                  : sev === "downgrade"
                                    ? "降级"
                                    : "建议"}
                              </Tag>
                            ),
                          },
                          {
                            title: "缺失项",
                            dataIndex: "item",
                            render: (text: string, row) => (
                              <Space wrap size={6}>
                                <span>{text}</span>
                                {row.product ? (
                                  <span className="mono-chip">
                                    {row.product}
                                  </span>
                                ) : null}
                              </Space>
                            ),
                          },
                          { title: "为什么需要", dataIndex: "why" },
                          {
                            title: "可接受资料形式",
                            dataIndex: "accepted_formats",
                          },
                          ...(profile.can_manage
                            ? [
                                {
                                  title: "操作",
                                  width: 96,
                                  render: (_: unknown, row: BuildReadiness["gaps"][number]) => (
                                    <Button
                                      type="link"
                                      size="small"
                                      style={{ paddingInline: 0 }}
                                      onClick={() => {
                                        if (row.product) {
                                          setLocalFocusSku(row.product);
                                          scrolledFocusRef.current = "";
                                        }
                                        scrollToSection(factsSectionRef);
                                      }}
                                    >
                                      去补充
                                    </Button>
                                  ),
                                },
                              ]
                            : []),
                        ]}
                      />
                    ) : (
                      <Alert
                        type="success"
                        showIcon
                        message="当前无发布门禁缺口，各项资料满足建站发布要求。"
                      />
                    ),
                },
                {
                  key: "pending-facts",
                  label: `档案待补明细 (${profile.pending_facts.length})`,
                  children: profile.pending_facts.length ? (
                    <div>
                      <ul className="profile-pending">
                        {(showAllFacts
                          ? profile.pending_facts
                          : profile.pending_facts.slice(0, 10)
                        ).map((fact) => (
                          <li key={fact}>{fact}</li>
                        ))}
                      </ul>
                      {profile.pending_facts.length > 10 ? (
                        <Button
                          type="link"
                          size="small"
                          style={{ paddingInline: 0 }}
                          onClick={() => setShowAllFacts((v) => !v)}
                        >
                          {showAllFacts
                            ? "收起"
                            : `展开全部 ${profile.pending_facts.length} 项`}
                        </Button>
                      ) : null}
                      <div
                        className="muted-text"
                        style={{ fontSize: 12, marginTop: 8 }}
                      >
                        事实类内容仅通过补充核验资料修改，对话优化不会改动。
                        {profile.can_manage
                          ? "可在下方「补充核验事实」表单中核对并保存。"
                          : ""}
                      </div>
                    </div>
                  ) : (
                    <span className="muted-text">
                      当前档案没有待补充事实明细。
                    </span>
                  ),
                },
              ]}
            />
          </Space>
        </Card>
      </div>

      <div ref={buildTimelineSectionRef}>
        <Card size="small" title="建站版本与审批">
          <BuildRunTimeline
            slug={slug}
            key={slug}
            submittedJob={jobId}
            revision={timelineRevision}
            onChange={() => {
              setJobId(undefined);
              setVersionRefreshKey((k) => k + 1);
              void refresh();
              onSiteChanged?.();
            }}
          />
        </Card>
      </div>

      <Card size="small" title="资料完整度">
        <Row gutter={[24, 16]} align="middle">
          <Col xs={24} md={6} style={{ textAlign: "center" }}>
            <Progress
              type="dashboard"
              percent={completeness.score}
              format={(p) => `${p} 分`}
              status={completeness.score < 60 ? "exception" : "normal"}
              aria-label={`资料完整度 ${completeness.score} 分`}
            />
          </Col>
          <Col xs={24} md={18}>
            <div className="profile-completeness">
              {completeness.items.map((item) => (
                <div key={item.key} className="profile-completeness-item">
                  <span>
                    {item.label}
                    <span className="muted-text" style={{ fontSize: 12 }}>
                      {" "}
                      · 占 {item.weight} 分
                    </span>
                  </span>
                  <Progress
                    size="small"
                    percent={
                      item.total
                        ? Math.round((item.done / item.total) * 100)
                        : 0
                    }
                    format={() => `${item.done}/${item.total}`}
                    status={item.done === item.total ? "success" : "normal"}
                  />
                </div>
              ))}
            </div>
          </Col>
        </Row>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="产品" value={counts.products} suffix="款" />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="分类" value={counts.categories} suffix="个" />
            {categoryNote ? (
              <div className="muted-text" style={{ fontSize: 12 }}>
                {categoryNote}
              </div>
            ) : null}
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="认证" value={counts.certifications} suffix="项" />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card size="small">
            <Statistic title="产品问答" value={counts.faqs} suffix="条" />
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card size="small" title="参数出处覆盖">
            <Progress
              percent={sourcedPercent}
              format={() => `${counts.sourced_specs}/${counts.specs_total}`}
            />
            <Space size={[6, 6]} wrap style={{ marginTop: 8 }}>
              {profile.spec_sources.length ? (
                profile.spec_sources.map((s) => (
                  <Tag key={s.source}>
                    {s.source} · {s.count} 条
                  </Tag>
                ))
              ) : (
                <span className="muted-text">暂无带出处的参数</span>
              )}
            </Space>
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card size="small" title="实拍图覆盖">
            <Progress
              percent={photoPercent}
              status={photoPercent < 50 ? "exception" : "normal"}
              format={() =>
                `${counts.products_with_photos}/${counts.products}`
              }
            />
            <div className="muted-text" style={{ marginTop: 8 }}>
              工厂实景 {counts.factory_photos} 张 · 首屏实拍图
              {counts.hero_photo ? "已有" : "缺失"}
            </div>
          </Card>
        </Col>
      </Row>

      <Card
        size="small"
        title={
          design.candidate_run_id
            ? "候选版式与配色 · " + design.candidate_run_id.slice(0, 8)
            : "当前版式与配色"
        }
        extra={
          onNavigate ? (
            <Button
              size="small"
              type="primary"
              ghost
              icon={<BgColorsOutlined />}
              onClick={() => onNavigate("studio", { siteSlug: slug })}
            >
              打开可视化设计台
            </Button>
          ) : null
        }
      >
        <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
          <Descriptions.Item label="主色">
            <Swatch color={design.primary_color} />
          </Descriptions.Item>
          <Descriptions.Item label="强调色">
            <Swatch color={design.accent_color} />
          </Descriptions.Item>
          <Descriptions.Item label="首屏版式">
            {CHOICE_LABELS.hero.values[design.hero_variant] ??
              design.hero_variant}
          </Descriptions.Item>
          <Descriptions.Item label="卡片样式">
            {CHOICE_LABELS.cards.values[design.card_style] ?? design.card_style}
          </Descriptions.Item>
          {design.surface_mood ? (
            <Descriptions.Item label="视觉气质">
              {VISUAL_TOKEN_VALUES.surface_mood[design.surface_mood] ??
                design.surface_mood}
            </Descriptions.Item>
          ) : null}
          {design.density ? (
            <Descriptions.Item label="版面密度">
              {VISUAL_TOKEN_VALUES.density[design.density] ?? design.density}
            </Descriptions.Item>
          ) : null}
          {design.typography_mood ? (
            <Descriptions.Item label="排版气质">
              {VISUAL_TOKEN_VALUES.typography_mood[design.typography_mood] ??
                design.typography_mood}
            </Descriptions.Item>
          ) : null}
          {design.button_style ? (
            <Descriptions.Item label="按钮形态">
              {VISUAL_TOKEN_VALUES.button_style[design.button_style] ??
                design.button_style}
            </Descriptions.Item>
          ) : null}
          {design.selection
            ? (["journey", "detail", "layout", "proof"] as const).map(
                (key) => (
                  <Descriptions.Item key={key} label={CHOICE_LABELS[key].title}>
                    {CHOICE_LABELS[key].values[design.selection![key]] ??
                      design.selection![key]}
                  </Descriptions.Item>
                )
              )
            : null}
        </Descriptions>
        <div className="muted-text" style={{ fontSize: 12 }}>
          {design.engine ? `规划引擎 ${design.engine}` : "尚无模型规划记录"}
          {design.planning ? ` · ${design.planning}` : ""}
          {design.layout_editable ? "" : " · 参考站蓝图，区块顺序不可改"}
        </div>
      </Card>

      {profile.can_manage ? (
        <div ref={factsSectionRef}>
          <ProfileFactsPanel
            slug={slug}
            profile={profile}
            locked={locked && !factsBusy}
            messageApi={messageApi}
            focusProductSku={localFocusSku}
            onBusyChange={setFactsBusy}
            onSaved={handleFactsSaved}
          />
        </div>
      ) : null}

      {profile.can_manage ? (
        <Card
          size="small"
          title="对话优化（版式与配色）"
          extra={
            <Space size={8}>
              {onNavigate ? (
                <Button
                  size="small"
                  icon={<BgColorsOutlined />}
                  onClick={() => onNavigate("studio", { siteSlug: slug })}
                >
                  打开可视化设计台
                </Button>
              ) : null}
              {history?.undo_turn_id ? (
                <Popconfirm
                  title="撤销上一次改动？"
                  okText="撤销"
                  cancelText="取消"
                  onConfirm={() => void undo()}
                  disabled={locked}
                >
                  <Button
                    size="small"
                    icon={<RollbackOutlined />}
                    loading={busy === "undo"}
                    disabled={locked && busy !== "undo"}
                  >
                    撤销上一次改动
                  </Button>
                </Popconfirm>
              ) : null}
            </Space>
          }
        >
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            {history?.turns.length ? (
              <div className="profile-chat" aria-live="polite">
                {history.turns.slice(-20).map((turn) => (
                  <TurnItem
                    key={turn.id}
                    slug={slug}
                    turn={turn}
                    onNavigateStudio={
                      onNavigate
                        ? () => onNavigate("studio", { siteSlug: slug })
                        : undefined
                    }
                    onScrollToVersions={() =>
                      scrollToSection(buildTimelineSectionRef)
                    }
                  />
                ))}
              </div>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="例如：首屏改成左文右图，卡片加投影，主色换深蓝"
              />
            )}
            <Space.Compact style={{ width: "100%" }}>
              <Input.TextArea
                aria-label="对话优化消息"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={500}
                autoSize={{ minRows: 1, maxRows: 4 }}
                placeholder="用一句话描述想调整的首屏、卡片、首页路径、详情页顺序或配色"
                disabled={locked}
                onPressEnter={(e) => {
                  if (!e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              <Button
                type="primary"
                icon={<SendOutlined />}
                loading={busy === "optimize"}
                disabled={locked || draft.trim().length < 2}
                onClick={() => void send()}
              >
                发送
              </Button>
            </Space.Compact>
          </Space>
        </Card>
      ) : null}

      <Modal
        title="多版本回退线上正式站"
        open={rollbackOpen}
        okText="确认回退到所选版本"
        cancelText="取消"
        confirmLoading={rollbackBusy}
        okButtonProps={{ danger: true, disabled: !rollbackTargetId }}
        onOk={() => void handleConfirmRollback()}
        onCancel={() => setRollbackOpen(false)}
        destroyOnHidden
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Alert
            type="warning"
            showIcon
            message="回退会立即切换正式站对外内容，但不会删除当前档案或任何候选历史。"
          />
          {rollbackCandidates.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无可回退的历史正式版本"
            />
          ) : (
            <Radio.Group
              style={{ width: "100%" }}
              value={rollbackTargetId}
              onChange={(e) => setRollbackTargetId(String(e.target.value))}
            >
              <Space direction="vertical" size={8} style={{ width: "100%" }}>
                {rollbackCandidates.map((release) => (
                  <Card
                    key={release.id}
                    size="small"
                    style={{
                      borderColor:
                        rollbackTargetId === release.id ? "#4f46e5" : "#e2e8f0",
                      background:
                        rollbackTargetId === release.id ? "#eef2ff" : "#ffffff",
                      cursor: "pointer",
                    }}
                    onClick={() => setRollbackTargetId(release.id)}
                  >
                    <Radio value={release.id}>
                      <Space wrap size={6}>
                        <strong>版本 {release.id.slice(0, 8)}</strong>
                        {release.id === versions?.previous ? (
                          <Tag color="blue">上一正式版</Tag>
                        ) : null}
                        {release.legacy ? (
                          <Tag color="default">旧版快照</Tag>
                        ) : null}
                        {release.published_at ? (
                          <span className="muted-text" style={{ fontSize: 12 }}>
                            发布于 {formatDateTime(release.published_at)}
                          </span>
                        ) : null}
                      </Space>
                    </Radio>
                  </Card>
                ))}
              </Space>
            </Radio.Group>
          )}
        </Space>
      </Modal>
    </Space>
  );
}
