"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  EditOutlined,
  ExportOutlined,
  FileSearchOutlined,
  ReloadOutlined,
  ScanOutlined,
} from "@ant-design/icons";
import {
  DEFAULT_MAINTENANCE_PIPELINES,
  type FaqDraftProposalItem,
  type FaqDraftProposalSource,
  type FaqDraftProposalStatus,
  type MaintenanceExecutionSummary,
  type SiteAnalyticsDataSources,
  type SessionProfile,
} from "@siteforge/contracts";
import {
  fetchMaintenanceSnapshot,
  runMaintenanceAction,
  runSiteMaintenance,
} from "../api";
import type { AdminNavigateOptions } from "./SeoGeoAuditView";
import { OperationsPanel } from "./OperationsPanel";
import "./maintenance.css";

interface MaintenanceFlywheelViewProps {
  selectedSiteSlug: string;
  liveCheck?: SiteAnalyticsDataSources["liveCheck"];
  onRefreshLiveCheck?: () => void;
  session?: SessionProfile;
  isAdmin?: boolean;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSiteChanged?: () => void;
}

interface PublishSuccessNotice {
  count: number;
  liveUpdated: boolean;
  releaseId?: string;
  geoScore: number;
}

interface RejectTarget {
  mode: "single" | "batch";
  ids: string[];
  label: string;
}

const cadenceNames = {
  hourly: "每小时",
  daily: "每天",
  weekly: "每周",
  monthly: "每月",
} as const;

const languageNames: Record<string, string> = {
  zh: "简体中文 (ZH)",
  en: "英语 (EN)",
  vi: "越南语 (VI)",
};

const FAQ_SOURCE_META: Record<
  FaqDraftProposalSource,
  { label: string; color: string }
> = {
  inquiry: { label: "来自客户询盘", color: "purple" },
  sweep: { label: "巡检生成", color: "geekblue" },
  manual: { label: "手动创建", color: "cyan" },
};

const IN_PLATFORM_PIPELINE_IDS = new Set([
  "siteone-deadlink-hreflang-healer",
  "geo-schema-drift-audit",
  "search-ai-prompt-flywheel",
]);

/** 提取草稿在默认语种或中文/英文下的展示问题摘要。 */
function getPrimaryQuestion(
  item: FaqDraftProposalItem,
  locales: string[]
): string {
  const candidates = ["zh", ...locales, "en"];
  for (const lang of candidates) {
    const text = item.proposedFaq.question[lang]?.trim();
    if (text) return text;
  }
  return Object.values(item.proposedFaq.question).find((v) => v.trim()) ?? "未命名问答";
}

/** 提取草稿在默认语种或中文/英文下的回答摘要。 */
function getPrimaryAnswer(
  item: FaqDraftProposalItem,
  locales: string[]
): string {
  const candidates = ["zh", ...locales, "en"];
  for (const lang of candidates) {
    const text = item.proposedFaq.answer[lang]?.trim();
    if (text) return text;
  }
  return Object.values(item.proposedFaq.answer).find((v) => v.trim()) ?? "";
}

/** 换站时销毁旧站的弹窗、选中项与异步请求上下文。 */
export function MaintenanceFlywheelView(props: MaintenanceFlywheelViewProps) {
  return props.selectedSiteSlug ? (
    <SiteMaintenance key={props.selectedSiteSlug} {...props} />
  ) : (
    <Card className="panel-card">
      <Empty description="请先选择已授权的站点" />
    </Card>
  );
}

/** 读取站点最近一次巡检记录，提供可定位的链接修复清单及完整的 FAQ 编辑、审核、驳回与批量闭环。 */
function SiteMaintenance({
  selectedSiteSlug: slug,
  liveCheck,
  onRefreshLiveCheck,
  session,
  isAdmin: isAdminProp,
  onNavigate,
  onSiteChanged,
}: MaintenanceFlywheelViewProps) {
  const isAdmin = isAdminProp ?? session?.role === "admin";
  const [messageApi, contextHolder] = message.useMessage();
  const [snapshot, setSnapshot] = useState<MaintenanceExecutionSummary | null>(
    null
  );
  const [status, setStatus] = useState<
    "reading" | "running" | "publishing" | "rejecting" | "idle"
  >("reading");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [statusTab, setStatusTab] =
    useState<FaqDraftProposalStatus>("draft_pending_review");
  const [patrolTab, setPatrolTab] = useState("broken-links");
  const [patrolExpanded, setPatrolExpanded] = useState(!liveCheck);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [editQuestions, setEditQuestions] = useState<Record<string, string>>({});
  const [editAnswers, setEditAnswers] = useState<Record<string, string>>({});
  const [editSourceRef, setEditSourceRef] = useState("");
  const [modalError, setModalError] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<RejectTarget | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState("");
  const [publishNotice, setPublishNotice] =
    useState<PublishSuccessNotice | null>(null);

  useEffect(() => {
    let active = true;
    fetchMaintenanceSnapshot(slug)
      .then((result) => {
        if (result && result.tenant_id !== slug) {
          throw new Error("站点已切换，请刷新记录");
        }
        if (active) setSnapshot(result);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "无法读取巡检记录");
        }
      })
      .finally(() => {
        if (active) setStatus("idle");
      });
    return () => {
      active = false;
    };
  }, [slug, refresh]);

  const busy = status !== "idle";
  const allProposals = useMemo(() => snapshot?.proposals ?? [], [snapshot]);
  const pending = useMemo(
    () => allProposals.filter((item) => item.status === "draft_pending_review"),
    [allProposals]
  );
  const approved = useMemo(
    () => allProposals.filter((item) => item.status === "approved"),
    [allProposals]
  );
  const rejected = useMemo(
    () => allProposals.filter((item) => item.status === "rejected"),
    [allProposals]
  );

  const rows =
    statusTab === "approved"
      ? approved
      : statusTab === "rejected"
        ? rejected
        : pending;

  const selected = allProposals.find((item) => item.id === selectedId);
  const activeLocales = useMemo(() => {
    if (snapshot?.locales?.length) return snapshot.locales;
    const keys = Object.keys(selected?.proposedFaq.question ?? {});
    return keys.length ? keys : ["en", "zh"];
  }, [snapshot?.locales, selected]);

  const defaultLocale = activeLocales[0] ?? "en";
  const liveSiteUrl = `/sites/${encodeURIComponent(slug)}/${encodeURIComponent(defaultLocale)}`;

  const brokenLinkItems = snapshot?.broken_link_items ?? [];
  const brokenHreflangItems = snapshot?.broken_hreflang_items ?? [];
  const missingCanonicals = snapshot?.missing_canonicals ?? [];
  const redirectSuggestions = snapshot?.redirect_suggestions ?? [];
  const totalPatrolIssues =
    brokenLinkItems.length +
    brokenHreflangItems.length +
    missingCanonicals.length +
    redirectSuggestions.length;
  const legacyCountOnly =
    Boolean(snapshot?.executed_at) &&
    totalPatrolIssues === 0 &&
    ((snapshot?.broken_links ?? 0) > 0 ||
      (snapshot?.broken_hreflang_pairs ?? 0) > 0);

  /** 当巡检异常列表更新时，自动定位到首个非空异常标签页。 */
  useEffect(() => {
    if (brokenLinkItems.length > 0) setPatrolTab("broken-links");
    else if (brokenHreflangItems.length > 0) setPatrolTab("hreflang");
    else if (missingCanonicals.length > 0) setPatrolTab("canonicals");
    else if (redirectSuggestions.length > 0) setPatrolTab("redirects");
  }, [
    brokenLinkItems.length,
    brokenHreflangItems.length,
    missingCanonicals.length,
    redirectSuggestions.length,
  ]);

  /** 待审草稿列表变化时清理已失效的勾选键。 */
  useEffect(() => {
    const validIds = new Set(pending.map((item) => item.id));
    setSelectedRowKeys((prev) => prev.filter((id) => validIds.has(id)));
  }, [pending]);

  const selectedPendingItems = useMemo(
    () => pending.filter((item) => selectedRowKeys.includes(item.id)),
    [pending, selectedRowKeys]
  );
  const batchStaleBlocked =
    Boolean(snapshot?.snapshot_stale) &&
    selectedPendingItems.some((item) => item.source !== "inquiry");

  const isSelectedPending = selected?.status === "draft_pending_review";
  const staleBlockedForSelected =
    Boolean(snapshot?.snapshot_stale) && selected?.source !== "inquiry";
  const hasEditedSource = editSourceRef.trim().length > 0;
  const missingEditedContent =
    !activeLocales.length ||
    activeLocales.some(
      (lang) => !editQuestions[lang]?.trim() || !editAnswers[lang]?.trim()
    );
  const canApprove =
    Boolean(isSelectedPending) &&
    snapshot?.tenant_id === slug &&
    !staleBlockedForSelected &&
    hasEditedSource &&
    !missingEditedContent;

  /** 使用只读接口重新加载巡检快照，清除过期审批上下文。 */
  const reload = () => {
    onRefreshLiveCheck?.();
    setSelectedId("");
    setSelectedRowKeys([]);
    setConfirmed(false);
    setModalError("");
    setStatus("reading");
    setError("");
    setRefresh((value) => value + 1);
  };

  /** 执行整站清单巡检，刷新链接明细与待审 FAQ 草案，不自动发布线上变更。 */
  const run = async () => {
    if (busy || selected) return;
    setStatus("running");
    setError("");
    try {
      const result = await runSiteMaintenance(slug);
      if (result.tenant_id !== slug) {
        throw new Error("巡检结果不属于当前站点，请刷新记录");
      }
      setSnapshot(result);
      setStatusTab("draft_pending_review");
      setPatrolExpanded(true);
      onSiteChanged?.();
      void messageApi.success(
        `巡检完成，已核验 ${result.scanned_pages} 个编译页面`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "巡检失败，请重新读取记录"
      );
    } finally {
      setStatus("idle");
    }
  };

  /** 打开草稿审核与编辑弹窗，预填充当前全部启用语种问答和来源字段。 */
  const openDraft = (draft: FaqDraftProposalItem) => {
    const nextQ: Record<string, string> = {};
    const nextA: Record<string, string> = {};
    const langs = snapshot?.locales?.length
      ? snapshot.locales
      : Object.keys(draft.proposedFaq.question);
    for (const lang of langs) {
      nextQ[lang] = draft.proposedFaq.question[lang] ?? "";
      nextA[lang] = draft.proposedFaq.answer[lang] ?? "";
    }
    setEditQuestions(nextQ);
    setEditAnswers(nextA);
    setEditSourceRef(
      draft.groundedSourceRefs.filter((ref) => ref.trim()).join(", ")
    );
    setModalError("");
    setConfirmed(false);
    setSelectedId(draft.id);
  };

  /** 提交人工编辑并核验通过的单条 FAQ 草案；失败时保留弹窗与编辑内容并展示行内错误。 */
  const publish = async () => {
    if (busy || !selected || !confirmed || !canApprove) return;
    setStatus("publishing");
    setModalError("");
    try {
      const questionPayload: Record<string, string> = {};
      const answerPayload: Record<string, string> = {};
      for (const lang of activeLocales) {
        questionPayload[lang] = (editQuestions[lang] ?? "").trim();
        answerPayload[lang] = (editAnswers[lang] ?? "").trim();
      }
      const result = await runMaintenanceAction(slug, {
        action: "approve",
        draft_id: selected.id,
        question: questionPayload,
        answer: answerPayload,
        source_ref: editSourceRef.trim(),
      });
      if (result.tenant_id !== slug) {
        throw new Error("发布结果与当前站点不符，请刷新记录");
      }
      setSnapshot(result);
      setSelectedId("");
      setConfirmed(false);
      setModalError("");
      setPublishNotice({
        count: 1,
        liveUpdated: Boolean(result.live_updated),
        releaseId: result.published_release_id,
        geoScore: result.geo_score,
      });
      onSiteChanged?.();
      void messageApi.success(
        result.live_updated
          ? `已发布 ${selected.productSlug} 的多语种买家问答并更新线上站点`
          : `已将 ${selected.productSlug} 的多语种买家问答写入档案`
      );
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : "发布未完成，请核对内容后重试"
      );
    } finally {
      setStatus("idle");
    }
  };

  /** 批量审批勾选的待审草稿，服务端在一次重编发布中完成全部上线。 */
  const batchApprove = async () => {
    if (busy || selectedRowKeys.length === 0 || batchStaleBlocked) return;
    setStatus("publishing");
    setError("");
    try {
      const count = selectedRowKeys.length;
      const result = await runMaintenanceAction(slug, {
        action: "batch_approve",
        proposal_ids: selectedRowKeys,
      });
      if (result.tenant_id !== slug) {
        throw new Error("批量发布结果与当前站点不符，请刷新记录");
      }
      setSnapshot(result);
      setSelectedRowKeys([]);
      setPublishNotice({
        count,
        liveUpdated: Boolean(result.live_updated),
        releaseId: result.published_release_id,
        geoScore: result.geo_score,
      });
      onSiteChanged?.();
      void messageApi.success(
        result.live_updated
          ? `已批量上线 ${count} 条买家问答并同步更新线上站点`
          : `已批量写入 ${count} 条买家问答至企业档案`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "批量发布失败，请刷新后重试"
      );
    } finally {
      setStatus("idle");
    }
  };

  /** 打开单条或批量忽略/驳回原因弹窗。 */
  const openRejectModal = (target: RejectTarget) => {
    setRejectTarget(target);
    setRejectReason("");
    setRejectError("");
  };

  /** 提交单条或批量驳回/忽略请求，失败时保留弹窗以便重试。 */
  const confirmReject = async () => {
    if (busy || !rejectTarget) return;
    setStatus("rejecting");
    setRejectError("");
    const trimmedReason = rejectReason.trim();
    try {
      const result =
        rejectTarget.mode === "single"
          ? await runMaintenanceAction(slug, {
              action: "reject",
              draft_id: rejectTarget.ids[0],
              ...(trimmedReason ? { reason: trimmedReason } : {}),
            })
          : await runMaintenanceAction(slug, {
              action: "batch_reject",
              proposal_ids: rejectTarget.ids,
              ...(trimmedReason ? { reason: trimmedReason } : {}),
            });
      if (result.tenant_id !== slug) {
        throw new Error("操作结果与当前站点不符，请刷新记录");
      }
      setSnapshot(result);
      setSelectedRowKeys((prev) =>
        prev.filter((id) => !rejectTarget.ids.includes(id))
      );
      if (rejectTarget.ids.includes(selectedId)) {
        setSelectedId("");
      }
      setRejectTarget(null);
      setRejectReason("");
      onSiteChanged?.();
      void messageApi.success(
        rejectTarget.mode === "single"
          ? "已忽略该条 FAQ 草案"
          : `已批量忽略 ${rejectTarget.ids.length} 条 FAQ 草案`
      );
    } catch (err) {
      setRejectError(
        err instanceof Error ? err.message : "忽略操作未完成，请稍后重试"
      );
    } finally {
      setStatus("idle");
    }
  };

  const faqColumns: ColumnsType<FaqDraftProposalItem> = [
    {
      title: "产品与来源",
      key: "meta",
      width: 240,
      render: (_value, item) => {
        const sourceKey: FaqDraftProposalSource = item.source ?? "sweep";
        const sourceInfo = FAQ_SOURCE_META[sourceKey];
        const refsCount = new Set(
          item.groundedSourceRefs.filter((r) => r.trim())
        ).size;
        return (
          <div className="sf-faq-cell-meta">
            <span className="mono-chip">{item.productSlug}</span>
            <Space size={4} wrap>
              <Tag color={sourceInfo.color} style={{ marginInlineEnd: 0 }}>
                {sourceInfo.label}
              </Tag>
              {item.edited && (
                <Tag color="gold" style={{ marginInlineEnd: 0 }}>
                  已人工编辑
                </Tag>
              )}
              <Tag style={{ marginInlineEnd: 0 }}>{refsCount} 处出处</Tag>
            </Space>
          </div>
        );
      },
    },
    {
      title: "买家问答内容",
      key: "content",
      render: (_value, item) => {
        const question = getPrimaryQuestion(item, activeLocales);
        const answer = getPrimaryAnswer(item, activeLocales);
        const coveredLocales = activeLocales.filter(
          (lang) =>
            item.proposedFaq.question[lang]?.trim() &&
            item.proposedFaq.answer[lang]?.trim()
        );
        return (
          <div className="sf-faq-cell-copy">
            <div className="sf-draft-question">{question}</div>
            {answer && <div className="sf-draft-answer-preview">{answer}</div>}
            <Space size={4} wrap style={{ marginBlockStart: 6 }}>
              {activeLocales.map((lang) => {
                const ok = coveredLocales.includes(lang);
                return (
                  <Tag
                    key={lang}
                    color={ok ? "default" : "warning"}
                    style={{ marginInlineEnd: 0, fontSize: 11 }}
                  >
                    {lang.toUpperCase()}
                    {ok ? "" : " 待补"}
                  </Tag>
                );
              })}
            </Space>
          </div>
        );
      },
    },
    {
      title: "状态说明",
      key: "status",
      width: 170,
      render: (_value, item) => {
        if (item.status === "approved") {
          return (
            <Tag color="success" icon={<CheckCircleOutlined />}>
              已写入档案并上线
            </Tag>
          );
        }
        if (item.status === "rejected") {
          return (
            <div className="sf-faq-status-col">
              <Tag color="default" icon={<CloseCircleOutlined />}>
                已忽略
              </Tag>
              {item.rejected_reason && (
                <span className="sf-faq-reject-reason">
                  原因：{item.rejected_reason}
                </span>
              )}
              {item.rejected_at && (
                <span className="sf-faq-reject-time">
                  {new Date(item.rejected_at).toLocaleString("zh-CN", {
                    hour12: false,
                  })}
                </span>
              )}
            </div>
          );
        }
        const staleItem =
          Boolean(snapshot?.snapshot_stale) && item.source !== "inquiry";
        return (
          <div className="sf-faq-status-col">
            <Tag color={staleItem ? "warning" : "processing"}>
              {staleItem ? "需先重扫对齐" : "待人工审核"}
            </Tag>
          </div>
        );
      },
    },
    {
      title: "操作",
      key: "actions",
      width: 190,
      render: (_value, item) => {
        if (item.status !== "draft_pending_review") {
          return (
            <Button
              size="small"
              disabled={busy}
              onClick={() => openDraft(item)}
            >
              查看详情
            </Button>
          );
        }
        const staleItem =
          Boolean(snapshot?.snapshot_stale) && item.source !== "inquiry";
        return (
          <Space size={6} wrap>
            <Button
              size="small"
              type={staleItem ? "default" : "primary"}
              ghost={!staleItem}
              icon={<EditOutlined />}
              disabled={busy}
              onClick={() => openDraft(item)}
            >
              {staleItem ? "查看草稿" : "审核编辑"}
            </Button>
            <Button
              size="small"
              disabled={busy}
              onClick={() =>
                openRejectModal({
                  mode: "single",
                  ids: [item.id],
                  label: getPrimaryQuestion(item, activeLocales),
                })
              }
            >
              忽略
            </Button>
          </Space>
        );
      },
    },
  ];

  return (
    <div className="sf-maintain">
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>运维巡检与 FAQ 飞轮</h1>
          {!liveCheck && <p>
            排查全站死链、多语言互链与规范网址异常，审核或编辑基于企业规格与客户询盘生成的买家 FAQ 并一键同步上线。
          </p>}
        </div>
        <Space wrap>
          {isAdmin && <OperationsPanel key={slug} slug={slug} />}
          <Button icon={<ReloadOutlined />} disabled={busy} onClick={reload}>
            刷新快照
          </Button>
          <Button
            type="primary"
            icon={<ScanOutlined />}
            loading={status === "running"}
            disabled={busy || !!selected}
            onClick={run}
          >
            执行整站巡检
          </Button>
        </Space>
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            <Button size="small" disabled={busy} onClick={reload}>
              重新读取
            </Button>
          }
        />
      )}

      {snapshot?.snapshot_stale && (
        <Alert
          type="warning"
          showIcon
          message="站点资料或页面近期已更新，旧批次巡检生成的 FAQ 草稿需先重新巡检对齐（来自客户询盘的草稿仍可直接审核）。"
          action={
            <Button
              size="small"
              type="primary"
              ghost
              loading={status === "running"}
              disabled={busy || !!selected}
              onClick={run}
            >
              立即重新巡检
            </Button>
          }
        />
      )}

      {publishNotice && (
        <Alert
          type="success"
          showIcon
          closable
          onClose={() => setPublishNotice(null)}
          message={
            publishNotice.liveUpdated
              ? `已将 ${publishNotice.count} 条买家问答写入企业档案并同步发布上线`
              : `已将 ${publishNotice.count} 条买家问答写入企业档案并更新编译清单`
          }
          description={`当前站点最新 GEO 综合评分：${publishNotice.geoScore} 分。${
            publishNotice.liveUpdated
              ? "线上独立站前台与 FAQPage 结构化数据均已同步更新。"
              : "当前站点尚未正式发布上线，可在站点管理完成发布。"
          }`}
          action={
            <Space wrap>
              {publishNotice.liveUpdated && (
                <Button
                  size="small"
                  type="primary"
                  icon={<ExportOutlined />}
                  href={liveSiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  查看线上站点
                </Button>
              )}
              {onNavigate && (
                <Button
                  size="small"
                  icon={<FileSearchOutlined />}
                  onClick={() => onNavigate("seo-geo")}
                >
                  前往 SEO/GEO 查看评分变化
                </Button>
              )}
            </Space>
          }
        />
      )}

      {liveCheck && <div className="sf-wall-check" aria-label="线上巡检记录">
        <strong>线上巡检</strong>
        {liveCheck.last ? <>
          <Tag color={liveCheck.last.ok ? "success" : "error"}>{liveCheck.last.ok ? "通过" : "异常"}</Tag>
          <time dateTime={liveCheck.last.checkedAt}>{new Date(liveCheck.last.checkedAt).toLocaleString("zh-CN", { hour12: false })}</time>
          {liveCheck.windowTotal > 0 && <span>统计期内通过 {liveCheck.windowPassed} / {liveCheck.windowTotal} 次</span>}
          {!liveCheck.last.ok && liveCheck.last.failures.length > 0 && <details>
            <summary>失败原因（{liveCheck.last.failures.length}）</summary>
            <ul>{liveCheck.last.failures.map((reason, index) => <li key={index}>{reason}</li>)}</ul>
          </details>}
        </> : <span>{liveCheck.configured ? "已配置，等待首次检查" : "未配置"}</span>}
      </div>}
      <Card className="panel-card" loading={status === "reading"}>
        <div className="sf-maintain-head">
          <strong>{liveCheck ? "站内链接与页面巡检" : "最近一次整站巡检快照"}</strong>
          <Space wrap size={8}>
            {snapshot?.executed_at && (
              <Tag color={snapshot.geo_score >= 90 ? "success" : "processing"}>
                GEO {snapshot.geo_score} 分
              </Tag>
            )}
            <Tag color={snapshot?.executed_at ? "geekblue" : "default"}>
              {snapshot?.executed_at
                ? `执行于 ${new Date(snapshot.executed_at).toLocaleString("zh-CN", { hour12: false })}`
                : "尚未执行巡检"}
            </Tag>
          </Space>
        </div>

        {snapshot?.executed_at ? (
          <>
            <div className="sf-check-grid">
              <div className="sf-check-tile is-neutral">
                <span className="sf-check-label">扫描编译页面</span>
                <strong className="sf-check-value">{snapshot.scanned_pages}</strong>
              </div>
              <button
                type="button"
                className="sf-check-tile is-interactive"
                onClick={() => {
                  setPatrolExpanded(true);
                  setPatrolTab("broken-links");
                }}
              >
                <span className="sf-check-label">站内失效链接</span>
                <strong
                  className="sf-check-value"
                  data-issue={!!snapshot.broken_links}
                >
                  {snapshot.broken_links}
                </strong>
              </button>
              <button
                type="button"
                className="sf-check-tile is-interactive"
                onClick={() => {
                  setPatrolExpanded(true);
                  setPatrolTab("hreflang");
                }}
              >
                <span className="sf-check-label">Hreflang 互链异常</span>
                <strong
                  className="sf-check-value"
                  data-issue={!!snapshot.broken_hreflang_pairs}
                >
                  {snapshot.broken_hreflang_pairs}
                </strong>
              </button>
              <button
                type="button"
                className="sf-check-tile is-interactive"
                onClick={() => onNavigate?.("seo-geo")}
                disabled={!onNavigate}
              >
                <span className="sf-check-label">6 层审计阻断项</span>
                <strong
                  className="sf-check-value"
                  data-issue={!!snapshot.blockers_count}
                >
                  {snapshot.blockers_count}
                </strong>
              </button>
            </div>

            <div className="sf-patrol-panel">
              <div className="sf-patrol-panel-head">
                <Space wrap size={8}>
                  <strong>巡检异常与修复清单</strong>
                  <Tag color={totalPatrolIssues > 0 ? "warning" : "success"}>
                    {totalPatrolIssues > 0
                      ? `共 ${totalPatrolIssues} 条待定位项`
                      : "未发现链接与路由异常"}
                  </Tag>
                </Space>
                {totalPatrolIssues > 0 && (
                  <Button
                    size="small"
                    type="link"
                    onClick={() => setPatrolExpanded((prev) => !prev)}
                  >
                    {patrolExpanded ? "收起清单" : "展开查看明细"}
                  </Button>
                )}
              </div>

              {legacyCountOnly && (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBlockStart: 10 }}
                  message="历史快照未记录逐条失效路径，请点击右上角「执行整站巡检」生成可定位的修复明细。"
                />
              )}

              {totalPatrolIssues > 0 && patrolExpanded && (
                <Tabs
                  activeKey={patrolTab}
                  onChange={setPatrolTab}
                  size="small"
                  style={{ marginBlockStart: 8 }}
                  items={[
                    {
                      key: "broken-links",
                      label: `失效链接 (${brokenLinkItems.length})`,
                      children:
                        brokenLinkItems.length === 0 ? (
                          <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="本次巡检未发现站内失效链接"
                          />
                        ) : (
                          <ul className="sf-patrol-list">
                            {brokenLinkItems.map((item, idx) => (
                              <li
                                key={`${item.source}-${item.target}-${idx}`}
                                className="sf-patrol-row"
                              >
                                <div className="sf-patrol-copy">
                                  <div className="sf-patrol-line">
                                    <Tag color="error">HTTP {item.status}</Tag>
                                    <span className="muted-text">来源页</span>
                                    <span className="mono-chip">
                                      {item.source}
                                    </span>
                                    <span className="muted-text">指向</span>
                                    <span className="mono-chip">
                                      {item.target}
                                    </span>
                                  </div>
                                </div>
                                {onNavigate && (
                                  <Space size={4} wrap>
                                    <Button
                                      size="small"
                                      type="link"
                                      icon={<ArrowRightOutlined />}
                                      iconPosition="end"
                                      onClick={() =>
                                        onNavigate("studio", {
                                          route: item.source.startsWith("/")
                                            ? item.source
                                            : undefined,
                                        })
                                      }
                                    >
                                      去修复 · 页面设计
                                    </Button>
                                    <Button
                                      size="small"
                                      type="link"
                                      onClick={() => onNavigate("seo-geo")}
                                    >
                                      查看体检
                                    </Button>
                                  </Space>
                                )}
                              </li>
                            ))}
                          </ul>
                        ),
                    },
                    {
                      key: "hreflang",
                      label: `多语言互链 (${brokenHreflangItems.length})`,
                      children:
                        brokenHreflangItems.length === 0 ? (
                          <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="多语种 Hreflang 互链完整"
                          />
                        ) : (
                          <ul className="sf-patrol-list">
                            {brokenHreflangItems.map((item, idx) => (
                              <li
                                key={`${item.route}-${item.locale ?? ""}-${idx}`}
                                className="sf-patrol-row"
                              >
                                <div className="sf-patrol-copy">
                                  <div className="sf-patrol-line">
                                    <span className="mono-chip">
                                      {item.route}
                                    </span>
                                    {item.locale && (
                                      <Tag color="geekblue">{item.locale}</Tag>
                                    )}
                                    {item.target && (
                                      <span className="mono-chip">
                                        {item.target}
                                      </span>
                                    )}
                                  </div>
                                  <div className="sf-patrol-detail">
                                    {item.detail}
                                  </div>
                                </div>
                                {onNavigate && (
                                  <Space size={4} wrap>
                                    <Button
                                      size="small"
                                      type="link"
                                      icon={<ArrowRightOutlined />}
                                      iconPosition="end"
                                      onClick={() => onNavigate("seo-geo")}
                                    >
                                      去修复 · SEO 体检
                                    </Button>
                                    <Button
                                      size="small"
                                      type="link"
                                      onClick={() => onNavigate("profile")}
                                    >
                                      核对企业资料
                                    </Button>
                                  </Space>
                                )}
                              </li>
                            ))}
                          </ul>
                        ),
                    },
                    {
                      key: "canonicals",
                      label: `缺失规范网址 (${missingCanonicals.length})`,
                      children:
                        missingCanonicals.length === 0 ? (
                          <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="全部页面规范网址（Canonical）齐全"
                          />
                        ) : (
                          <ul className="sf-patrol-list">
                            {missingCanonicals.map((route) => (
                              <li key={route} className="sf-patrol-row">
                                <div className="sf-patrol-copy">
                                  <div className="sf-patrol-line">
                                    <Tag color="warning">缺失 Canonical</Tag>
                                    <span className="mono-chip">{route}</span>
                                  </div>
                                </div>
                                {onNavigate && (
                                  <Space size={4} wrap>
                                    <Button
                                      size="small"
                                      type="link"
                                      icon={<ArrowRightOutlined />}
                                      iconPosition="end"
                                      onClick={() => onNavigate("seo-geo")}
                                    >
                                      去修复 · SEO 体检
                                    </Button>
                                    <Button
                                      size="small"
                                      type="link"
                                      onClick={() =>
                                        onNavigate("studio", {
                                          route: route.startsWith("/")
                                            ? route
                                            : undefined,
                                        })
                                      }
                                    >
                                      页面设计
                                    </Button>
                                  </Space>
                                )}
                              </li>
                            ))}
                          </ul>
                        ),
                    },
                    {
                      key: "redirects",
                      label: `301 重定向建议 (${redirectSuggestions.length})`,
                      children:
                        redirectSuggestions.length === 0 ? (
                          <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="暂无需要人工确认的重定向建议"
                          />
                        ) : (
                          <ul className="sf-patrol-list">
                            {redirectSuggestions.map((item, idx) => (
                              <li
                                key={`${item.from}-${item.to}-${idx}`}
                                className="sf-patrol-row"
                              >
                                <div className="sf-patrol-copy">
                                  <div className="sf-patrol-line">
                                    <Tag color="blue">{item.code} 建议</Tag>
                                    <span className="mono-chip">
                                      {item.from}
                                    </span>
                                    <span className="muted-text">→</span>
                                    <span className="mono-chip">{item.to}</span>
                                  </div>
                                  <div className="sf-patrol-detail">
                                    仅作安全建议，需人工确认目标路由后再配置网关或页面链接。
                                  </div>
                                </div>
                                {onNavigate && (
                                  <Button
                                    size="small"
                                    type="link"
                                    icon={<ArrowRightOutlined />}
                                    iconPosition="end"
                                    onClick={() => onNavigate("studio")}
                                  >
                                    去修复 · 页面设计
                                  </Button>
                                )}
                              </li>
                            ))}
                          </ul>
                        ),
                    },
                  ]}
                />
              )}
            </div>
          </>
        ) : null}

        <p className="muted-text sf-check-note">
          手动巡检针对已编译整站路由图谱执行离线核验，并根据在册量化规格起草待审买家问答，不会在未经确认前改动线上页面。
        </p>
      </Card>

      <Card className="panel-card" loading={status === "reading"}>
        <div className="sf-maintain-head">
          <Space size={8} wrap>
            <strong>买家 FAQ 飞轮草案</strong>
            <span className="sf-count-pill">{rows.length}</span>
          </Space>
          <Segmented
            value={statusTab}
            options={[
              {
                label: `待审核 (${pending.length})`,
                value: "draft_pending_review",
              },
              { label: `已上线 (${approved.length})`, value: "approved" },
              { label: `已忽略 (${rejected.length})`, value: "rejected" },
            ]}
            onChange={(value) => {
              setStatusTab(value as FaqDraftProposalStatus);
              setSelectedRowKeys([]);
            }}
          />
        </div>

        {statusTab === "draft_pending_review" && selectedRowKeys.length > 0 && (
          <div className="sf-batch-bar" role="region" aria-label="批量审批操作条">
            <span className="sf-batch-count">
              已勾选 <strong>{selectedRowKeys.length}</strong> 条待审草案
            </span>
            <Space wrap size={8}>
              <Tooltip
                title={
                  batchStaleBlocked
                    ? "勾选条目包含已过期的巡检草案，请先点击右上角「执行整站巡检」对齐后再批量上线"
                    : undefined
                }
              >
                <Popconfirm
                  title={`确认批量审核并上线 ${selectedRowKeys.length} 条问答？`}
                  description="系统将一次性写入企业档案并仅执行一次站点重编译与发布上线。"
                  okText="确认批量上线"
                  cancelText="取消"
                  disabled={busy || batchStaleBlocked}
                  onConfirm={() => {
                    void batchApprove();
                  }}
                >
                  <Button
                    type="primary"
                    size="small"
                    loading={status === "publishing"}
                    disabled={busy || batchStaleBlocked}
                  >
                    批量审核上线
                  </Button>
                </Popconfirm>
              </Tooltip>
              <Button
                size="small"
                disabled={busy}
                onClick={() =>
                  openRejectModal({
                    mode: "batch",
                    ids: selectedRowKeys,
                    label: `所选的 ${selectedRowKeys.length} 条待审草案`,
                  })
                }
              >
                批量忽略
              </Button>
              <Button
                size="small"
                type="text"
                disabled={busy}
                onClick={() => setSelectedRowKeys([])}
              >
                清空勾选
              </Button>
            </Space>
          </div>
        )}

        <div className="sf-faq-table-wrap">
          <Table<FaqDraftProposalItem>
            rowKey="id"
            columns={faqColumns}
            dataSource={rows}
            size="middle"
            scroll={{ x: "max-content" }}
            pagination={
              rows.length > 8
                ? { pageSize: 8, showSizeChanger: false }
                : false
            }
            rowSelection={
              statusTab === "draft_pending_review" && pending.length > 0
                ? {
                    selectedRowKeys,
                    onChange: (keys) =>
                      setSelectedRowKeys(keys.map((k) => String(k))),
                    getCheckboxProps: () => ({ disabled: busy }),
                  }
                : undefined
            }
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    error
                      ? "暂时无法读取问答记录"
                      : statusTab === "approved"
                        ? "暂无已审核上线的历史问答"
                        : statusTab === "rejected"
                          ? "暂无已忽略的问答草案"
                          : "当前无待审核问答（可点击「执行整站巡检」生成新草案，或在「精确询盘」中将客户提问转为 FAQ）"
                  }
                />
              ),
            }}
          />
        </div>
      </Card>

      <Card className="panel-card">
        <div className="sf-maintain-head">
          <strong>长期巡检能力与周期规划</strong>
          <Tag icon={<ClockCircleOutlined />}>手动检查与按站调度</Tag>
        </div>
        <p className="muted-text sf-check-note">
          「执行整站巡检」可检查站内链接、SEO/GEO 和问答草案。管理员可在「线上检查与定时任务」中配置正式站探测、首页性能预算和执行周期。下方为建议频率。
        </p>
        <div className="sf-plan-grid">
          {DEFAULT_MAINTENANCE_PIPELINES.map((job) => {
            const inPlatform = IN_PLATFORM_PIPELINE_IDS.has(job.id);
            return (
              <div className="sf-plan-card" key={job.id}>
                <div className="sf-plan-card-tags">
                  <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                    {cadenceNames[job.cadence]}
                  </Tag>
                  <Tag
                    color={inPlatform ? "success" : "default"}
                    style={{ marginInlineEnd: 0 }}
                  >
                    {inPlatform ? "整站巡检" : "需配置线上检查"}
                  </Tag>
                </div>
                <span className="sf-plan-card-name">{job.name}</span>
              </div>
            );
          })}
        </div>

        {isAdmin && (
          <details className="sf-maintain-dev-note">
            <summary>管理员命令行参考</summary>
            <p className="muted-text">
              站内巡检可运行
              <code>pnpm site:maintain {slug}</code>。复查已授权的正式站和性能预算可运行 <code>pnpm check:live {slug} --lighthouse</code>。
            </p>
          </details>
        )}
      </Card>

      <Modal
        open={!!selected}
        width={740}
        title={
          isSelectedPending
            ? "审核、编辑并发布多语种买家问答"
            : selected?.status === "approved"
              ? "已上线买家问答详情"
              : "已忽略买家问答详情"
        }
        onCancel={() => {
          if (!busy) {
            setSelectedId("");
            setModalError("");
          }
        }}
        closable={!busy}
        maskClosable={!busy}
        keyboard={!busy}
        footer={
          isSelectedPending ? (
            <div className="sf-faq-modal-footer">
              <Button
                danger
                disabled={busy}
                onClick={() => {
                  if (!selected) return;
                  openRejectModal({
                    mode: "single",
                    ids: [selected.id],
                    label: getPrimaryQuestion(selected, activeLocales),
                  });
                }}
              >
                驳回 / 忽略
              </Button>
              <Space wrap>
                <Button
                  onClick={() => {
                    setSelectedId("");
                    setModalError("");
                  }}
                  disabled={busy}
                >
                  取消
                </Button>
                <Button
                  type="primary"
                  loading={status === "publishing"}
                  disabled={!confirmed || !canApprove || busy}
                  onClick={() => {
                    void publish();
                  }}
                >
                  确认核验并发布上线
                </Button>
              </Space>
            </div>
          ) : (
            <Button onClick={() => setSelectedId("")}>关闭</Button>
          )
        }
      >
        {selected && (
          <div className="sf-faq-review">
            <Space wrap size={8}>
              <span className="muted-text">目标站点</span>
              <span className="mono-chip">/{slug}/</span>
              <span className="muted-text">关联产品</span>
              <span className="mono-chip">{selected.productSlug}</span>
              <Tag
                color={
                  FAQ_SOURCE_META[selected.source ?? "sweep"].color
                }
                style={{ marginInlineEnd: 0 }}
              >
                {FAQ_SOURCE_META[selected.source ?? "sweep"].label}
              </Tag>
            </Space>

            {isSelectedPending && (
              <Alert
                type={staleBlockedForSelected ? "warning" : "info"}
                showIcon
                message={
                  staleBlockedForSelected
                    ? "当前巡检草稿已过期，请关闭弹窗后先执行一次整站巡检再发布。"
                    : "可先在下方直接修改各语种问答文案与出处；确认发布后将写入企业档案，并同步更新已发布线上站点与 FAQPage 结构化数据。"
                }
              />
            )}

            {selected.status === "rejected" && (
              <Alert
                type="info"
                showIcon
                message="该条问答已被忽略，后续巡检不会重复生成相同草案。"
                description={
                  selected.rejected_reason
                    ? `忽略原因：${selected.rejected_reason}`
                    : undefined
                }
              />
            )}

            <div>
              <label
                htmlFor="sf-faq-source-ref"
                className="sf-faq-field-label"
              >
                事实溯源出处
              </label>
              {isSelectedPending ? (
                <Input
                  id="sf-faq-source-ref"
                  value={editSourceRef}
                  disabled={busy || staleBlockedForSelected}
                  maxLength={240}
                  placeholder="例如：产品技术手册.pdf#p12 或 客户询盘实录"
                  onChange={(event) => {
                    setEditSourceRef(event.target.value);
                    if (modalError) setModalError("");
                  }}
                />
              ) : (
                <div className="sf-faq-refs">
                  {selected.groundedSourceRefs.length
                    ? selected.groundedSourceRefs.map((ref) => (
                        <code key={ref}>{ref}</code>
                      ))
                    : "未提供溯源出处"}
                </div>
              )}
            </div>

            {activeLocales.map((lang) => (
              <section key={lang} className="sf-faq-lang-card">
                <Tag color="geekblue">{languageNames[lang] ?? lang}</Tag>
                {isSelectedPending ? (
                  <div className="sf-faq-lang-fields">
                    <div>
                      <label
                        htmlFor={`sf-faq-q-${lang}`}
                        className="sf-faq-field-label"
                      >
                        买家问题
                      </label>
                      <Input
                        id={`sf-faq-q-${lang}`}
                        value={editQuestions[lang] ?? ""}
                        disabled={busy || staleBlockedForSelected}
                        maxLength={400}
                        placeholder={`请输入 ${languageNames[lang] ?? lang} 问题`}
                        onChange={(event) => {
                          setEditQuestions((prev) => ({
                            ...prev,
                            [lang]: event.target.value,
                          }));
                          if (modalError) setModalError("");
                        }}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`sf-faq-a-${lang}`}
                        className="sf-faq-field-label"
                      >
                        核验回答
                      </label>
                      <Input.TextArea
                        id={`sf-faq-a-${lang}`}
                        rows={3}
                        showCount
                        maxLength={2000}
                        value={editAnswers[lang] ?? ""}
                        disabled={busy || staleBlockedForSelected}
                        placeholder={`请输入 ${languageNames[lang] ?? lang} 核验回答`}
                        onChange={(event) => {
                          setEditAnswers((prev) => ({
                            ...prev,
                            [lang]: event.target.value,
                          }));
                          if (modalError) setModalError("");
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    <strong>
                      {selected.proposedFaq.question[lang] || "缺少该语种问题"}
                    </strong>
                    <p>
                      {selected.proposedFaq.answer[lang] || "缺少该语种回答"}
                    </p>
                  </>
                )}
              </section>
            ))}

            {isSelectedPending && (!hasEditedSource || missingEditedContent) && (
              <Alert
                type="warning"
                message="请填写事实溯源出处以及全部启用语种的问题与回答后再发布"
                showIcon
              />
            )}

            {isSelectedPending && modalError && (
              <Alert
                type="error"
                showIcon
                message="发布失败，当前编辑内容已保留"
                description={modalError}
              />
            )}

            {isSelectedPending && (
              <div className="sf-faq-confirm-box">
                <Checkbox
                  checked={confirmed}
                  disabled={busy || !canApprove}
                  onChange={(event) => setConfirmed(event.target.checked)}
                >
                  我已对照原始资料核验上述全部语种问答参数无误，确认写入档案并同步上线
                </Checkbox>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={!!rejectTarget}
        title={
          rejectTarget?.mode === "batch"
            ? "批量忽略待审 FAQ 草案"
            : "驳回并忽略此 FAQ 草案"
        }
        okText="确认忽略"
        cancelText="取消"
        okButtonProps={{ danger: true, loading: status === "rejecting" }}
        cancelButtonProps={{ disabled: busy }}
        closable={!busy}
        maskClosable={!busy}
        keyboard={!busy}
        onCancel={() => {
          if (!busy) {
            setRejectTarget(null);
            setRejectError("");
          }
        }}
        onOk={() => {
          void confirmReject();
        }}
      >
        {rejectTarget && (
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <div>
              即将忽略：<strong>{rejectTarget.label}</strong>
              。忽略后将归档至「已忽略」列表，后续整站巡检不会再次重复起草。
            </div>
            <div>
              <label htmlFor="sf-faq-reject-reason" className="sf-faq-field-label">
                忽略原因（选填）
              </label>
              <Input.TextArea
                id="sf-faq-reject-reason"
                rows={3}
                maxLength={400}
                showCount
                disabled={busy}
                value={rejectReason}
                placeholder="例如：与现有问答重复、参数已更新或暂不对外公开…"
                onChange={(event) => setRejectReason(event.target.value)}
              />
            </div>
            {rejectError && (
              <Alert type="error" showIcon message={rejectError} />
            )}
          </Space>
        )}
      </Modal>
    </div>
  );
}
