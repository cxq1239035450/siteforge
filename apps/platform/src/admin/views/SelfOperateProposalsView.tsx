"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Skeleton,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import type { ColumnsType, TableProps } from "antd/es/table";
import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  StopOutlined,
} from "@ant-design/icons";
import type {
  OpsProposal,
  OpsProposalOutcomeVerdict,
  OpsProposalSource,
  OpsProposalState,
  OpsRiskTier,
  OpsSignalKind,
  SelfOperateAction,
  SelfOperateWorkspace,
  SessionProfile,
  TenantSiteItem,
} from "@siteforge/contracts";
import type { AdminNavigateOptions } from "../SiteForgeAdminApp";
import {
  decideSelfOperateProposals,
  getSelfOperateWorkspace,
  runSelfOperateCycleApi,
} from "../api";
import { OperationsPanel } from "./OperationsPanel";
import "./maintenance-hub.css";

export interface SelfOperateProposalsViewProps {
  selectedSiteSlug: string;
  site?: TenantSiteItem;
  session: SessionProfile;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSiteChanged?: () => void;
}

type SourceFilter = "all" | OpsProposalSource;
type StateFilter = "all" | OpsProposalState;

interface DismissTarget {
  ids: string[];
  label: string;
}

interface DraftSuccessNotice {
  count: number;
  titles: string[];
}

const SOURCE_META: Record<
  OpsProposalSource,
  { label: string; color: string; workbenchTab: string; workbenchLabel: string }
> = {
  seo_fix: {
    label: "SEO 修复",
    color: "geekblue",
    workbenchTab: "seo-geo",
    workbenchLabel: "前往 SEO 工作台",
  },
  article_topic: {
    label: "文章选题",
    color: "purple",
    workbenchTab: "articles",
    workbenchLabel: "前往文章工作室",
  },
  faq_draft: {
    label: "FAQ 草案",
    color: "cyan",
    workbenchTab: "maintain",
    workbenchLabel: "前往巡检工作台",
  },
};

const RISK_TIER_META: Record<OpsRiskTier, { label: string; color: string }> = {
  auto_safe: { label: "低风险（暂不自动执行）", color: "green" },
  needs_approval: { label: "需管理员批准", color: "gold" },
  manual_only: { label: "仅人工处理", color: "default" },
};

const STATE_META: Record<OpsProposalState, { label: string; color: string }> = {
  pending: { label: "待审批", color: "processing" },
  applied: { label: "已批准", color: "success" },
  dismissed: { label: "已否决", color: "default" },
  expired: { label: "已过期", color: "warning" },
};

const SIGNAL_KIND_META: Record<OpsSignalKind, { label: string; color: string }> =
  {
    audit: { label: "审计", color: "volcano" },
    inquiry: { label: "询盘", color: "purple" },
    crawler: { label: "爬虫", color: "blue" },
    link_check: { label: "巡检", color: "orange" },
    search: { label: "搜索", color: "geekblue" },
    trend: { label: "热点", color: "magenta" },
  };

const OUTCOME_VERDICT_META: Record<
  OpsProposalOutcomeVerdict,
  { label: string; color: string }
> = {
  improved: { label: "效果提升", color: "success" },
  flat: { label: "持平", color: "default" },
  regressed: { label: "指标回落", color: "error" },
  insufficient_data: { label: "样本不足", color: "warning" },
};

/** 格式化 ISO 时间字符串为本地 24 小时制中文时间。 */
function formatTimestamp(iso?: string): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** 渲染管理员专属「运营提案队列」视图，集中审批站点自运营周期生成的三类提案。 */
export function SelfOperateProposalsView({
  selectedSiteSlug,
  site,
  session,
  onNavigate,
  onSiteChanged,
}: SelfOperateProposalsViewProps) {
  const isAdmin = session.role === "admin";
  const [messageApi, messageContextHolder] = message.useMessage();
  const [modalApi, modalContextHolder] = Modal.useModal();

  const [workspace, setWorkspace] = useState<SelfOperateWorkspace | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>("");
  const [busyAction, setBusyAction] = useState<
    "run" | "approve" | "dismiss" | null
  >(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [stateFilter, setStateFilter] = useState<StateFilter>("pending");
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);

  const [dismissTarget, setDismissTarget] = useState<DismissTarget | null>(null);
  const [dismissReason, setDismissReason] = useState<string>("");
  const [draftNotice, setDraftNotice] = useState<DraftSuccessNotice | null>(
    null
  );

  const reqSeqRef = useRef<number>(0);

  /** 加载指定站点的自运营周期状态与提案台账。 */
  const loadWorkspace = useCallback(async () => {
    if (!isAdmin || !selectedSiteSlug) return;
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setLoadError("");
    try {
      const data = await getSelfOperateWorkspace(selectedSiteSlug);
      if (reqSeqRef.current !== seq) return;
      setWorkspace(data);
    } catch (err) {
      if (reqSeqRef.current !== seq) return;
      setLoadError(
        err instanceof Error ? err.message : "加载运营提案队列失败"
      );
    } finally {
      if (reqSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [isAdmin, selectedSiteSlug]);

  useEffect(() => {
    setWorkspace(null);
    setSelectedRowKeys([]);
    setDismissTarget(null);
    setDismissReason("");
    setDraftNotice(null);
    void loadWorkspace();
    return () => {
      reqSeqRef.current += 1;
    };
  }, [loadWorkspace, selectedSiteSlug]);

  useEffect(() => {
    setSelectedRowKeys([]);
  }, [sourceFilter, stateFilter]);

  const filteredProposals = useMemo(() => {
    const items = workspace?.proposals ?? [];
    return items.filter((item) => {
      if (stateFilter !== "all" && item.state !== stateFilter) return false;
      if (sourceFilter !== "all" && item.source !== sourceFilter) return false;
      return true;
    });
  }, [sourceFilter, stateFilter, workspace?.proposals]);

  const selectedPending = useMemo(() => {
    if (selectedRowKeys.length === 0) return [];
    const selectedSet = new Set(selectedRowKeys);
    return filteredProposals.filter(
      (item) => item.state === "pending" && selectedSet.has(item.id)
    );
  }, [filteredProposals, selectedRowKeys]);

  const approvableSelected = useMemo(
    () => selectedPending.filter((item) => item.risk_tier !== "manual_only"),
    [selectedPending]
  );

  const manualOnlySelectedCount =
    selectedPending.length - approvableSelected.length;

  const cycleErrors = useMemo(() => {
    const unique = new Set<string>();
    for (const err of workspace?.latest_cycle?.errors ?? []) {
      const trimmed = err.trim();
      if (trimmed) unique.add(trimmed);
    }
    const lastErr = workspace?.state.last_error?.trim();
    if (lastErr) unique.add(lastErr);
    return Array.from(unique);
  }, [workspace?.latest_cycle?.errors, workspace?.state.last_error]);

  const mutating = busyAction !== null;

  /** 跳转到提案来源对应的原始运维工作台。 */
  const handleJumpWorkbench = useCallback(
    (source: OpsProposalSource) => {
      const targetTab = SOURCE_META[source].workbenchTab;
      onNavigate?.(targetTab, { siteSlug: selectedSiteSlug });
    },
    [onNavigate, selectedSiteSlug]
  );

  /** 立即运行一次当前站点的自运营周期并刷新台账与全站待办计数。 */
  const handleRunCycle = async () => {
    if (!isAdmin || mutating || !selectedSiteSlug) return;
    setBusyAction("run");
    setDraftNotice(null);
    try {
      const next = await runSelfOperateCycleApi(selectedSiteSlug);
      setWorkspace(next);
      setSelectedRowKeys([]);
      onSiteChanged?.();
      const cycle = next.latest_cycle;
      if (cycle?.quota_exhausted) {
        void messageApi.warning(
          `周期已完成（新增 ${cycle.added} 条，待审批 ${next.counts.pending} 条），当日模型额度已用尽，已退回确定性规则生成`
        );
      } else if (cycle && cycle.errors.length > 0) {
        void messageApi.warning(
          `周期已完成，但包含 ${cycle.errors.length} 条告警，请查看顶部详情`
        );
      } else if (cycle) {
        void messageApi.success(
          `自运营周期已完成：新增 ${cycle.added} 条、延续 ${cycle.continued} 条，当前待审批 ${next.counts.pending} 条`
        );
      } else {
        void messageApi.success("自运营周期运行完成");
      }
    } catch (err) {
      void messageApi.error(
        err instanceof Error ? err.message : "运行自运营周期失败"
      );
    } finally {
      setBusyAction(null);
    }
  };

  /** 执行一批已校验的非 manual_only 待审提案批准请求并反馈结果。 */
  const executeApproveProposals = async (
    targets: OpsProposal[],
    skippedManualCount = 0
  ) => {
    const safeTargets = targets.filter(
      (item) => item.state === "pending" && item.risk_tier !== "manual_only"
    );
    if (safeTargets.length === 0 || !selectedSiteSlug) return;

    const liveItems = safeTargets.filter(
      (item) => item.source === "seo_fix" || item.source === "faq_draft"
    );
    const topicItems = safeTargets.filter(
      (item) => item.source === "article_topic"
    );

    setBusyAction("approve");
    setBusyRowId(safeTargets.length === 1 ? safeTargets[0].id : null);
    try {
      const next = await decideSelfOperateProposals(selectedSiteSlug, {
        action: "approve",
        ids: safeTargets.map((item) => item.id),
      });
      setWorkspace(next);
      setSelectedRowKeys([]);
      onSiteChanged?.();

      if (topicItems.length > 0) {
        setDraftNotice({
          count: topicItems.length,
          titles: topicItems.map((item) => item.title),
        });
      } else {
        setDraftNotice(null);
      }

      const summaryParts: string[] = [];
      if (liveItems.length > 0) {
        summaryParts.push(`已批准 ${liveItems.length} 条线上提案并立即上线`);
      }
      if (topicItems.length > 0) {
        summaryParts.push(
          `已为 ${topicItems.length} 条文章选题生成草稿，请前往「文章工作室」编辑发布`
        );
      }
      if (skippedManualCount > 0) {
        summaryParts.push(`已跳过 ${skippedManualCount} 条仅人工处理提案`);
      }
      void messageApi.success(summaryParts.join("；") || "提案已批准处理");
    } catch (err) {
      void messageApi.error(
        err instanceof Error ? err.message : "批准运营提案失败"
      );
    } finally {
      setBusyAction(null);
      setBusyRowId(null);
    }
  };

  /** 批准单条待审提案（仅限非 manual_only 项）。 */
  const handleApproveSingle = async (proposal: OpsProposal) => {
    if (
      mutating ||
      proposal.state !== "pending" ||
      proposal.risk_tier === "manual_only"
    ) {
      return;
    }
    await executeApproveProposals([proposal]);
  };

  /** 触发批量批准流程；若选中项包含 SEO 修复或 FAQ 草案则弹窗二次确认立即上线影响。 */
  const handleBatchApprove = () => {
    if (mutating || approvableSelected.length === 0) return;

    const liveItems = approvableSelected.filter(
      (item) => item.source === "seo_fix" || item.source === "faq_draft"
    );
    const topicItems = approvableSelected.filter(
      (item) => item.source === "article_topic"
    );

    if (liveItems.length > 0) {
      modalApi.confirm({
        title: "确认批量批准提案",
        icon: <ExclamationCircleOutlined />,
        content: (
          <Space direction="vertical" size={6}>
            <Typography.Text strong type="warning">
              包含 SEO 修复或 FAQ 草案，批准后将立即上线。
            </Typography.Text>
            <Typography.Text>
              本次将批准 {approvableSelected.length} 条提案：其中{" "}
              {liveItems.length} 条将通过现有发布与回滚链路立即热发布上线
              {topicItems.length > 0
                ? `，${topicItems.length} 条文章选题仅生成草稿供文章工作室审校发布`
                : ""}
              。
            </Typography.Text>
            {manualOnlySelectedCount > 0 ? (
              <Typography.Text type="secondary">
                已自动排除所选中的 {manualOnlySelectedCount}{" "}
                条「仅人工处理」提案，请前往原工作台人工处理。
              </Typography.Text>
            ) : null}
          </Space>
        ),
        okText: "确认批准并上线",
        cancelText: "取消",
        onOk: () =>
          executeApproveProposals(approvableSelected, manualOnlySelectedCount),
      });
      return;
    }

    void executeApproveProposals(approvableSelected, manualOnlySelectedCount);
  };

  /** 打开单条或批量否决弹窗并重置原因输入。 */
  const openDismissModal = (items: OpsProposal[]) => {
    const pendingItems = items.filter((item) => item.state === "pending");
    if (pendingItems.length === 0 || mutating) return;
    setDismissReason("");
    setDismissTarget({
      ids: pendingItems.map((item) => item.id),
      label:
        pendingItems.length === 1
          ? pendingItems[0].title
          : `${pendingItems.length} 条待审批提案`,
    });
  };

  /** 提交提案否决请求并持久化否决记忆，阻止后续周期重复生成。 */
  const handleConfirmDismiss = async () => {
    if (!dismissTarget || mutating || !selectedSiteSlug) return;
    const trimmedReason = dismissReason.trim();
    const payload: Extract<SelfOperateAction, { action: "dismiss" }> =
      trimmedReason
        ? {
            action: "dismiss",
            ids: dismissTarget.ids,
            reason: trimmedReason,
          }
        : {
            action: "dismiss",
            ids: dismissTarget.ids,
          };

    setBusyAction("dismiss");
    setBusyRowId(dismissTarget.ids.length === 1 ? dismissTarget.ids[0] : null);
    try {
      const next = await decideSelfOperateProposals(selectedSiteSlug, payload);
      setWorkspace(next);
      setSelectedRowKeys([]);
      setDismissTarget(null);
      setDismissReason("");
      onSiteChanged?.();
      void messageApi.success(
        `已否决 ${payload.ids.length} 条提案，后续自运营周期将不再重复提出`
      );
    } catch (err) {
      void messageApi.error(
        err instanceof Error ? err.message : "否决运营提案失败"
      );
    } finally {
      setBusyAction(null);
      setBusyRowId(null);
    }
  };

  if (!isAdmin) {
    return (
      <Card className="panel-card">
        <Alert
          type="warning"
          showIcon
          message="仅平台管理员可访问运营提案队列"
          description="请使用管理员账号查看并审批自运营提案，或前往「巡检与 FAQ 飞轮」审核本站 FAQ 草案。"
        />
      </Card>
    );
  }

  if (loading && !workspace) {
    return (
      <Card className="panel-card">
        <Skeleton active paragraph={{ rows: 7 }} />
      </Card>
    );
  }

  if (loadError && !workspace) {
    return (
      <Alert
        type="error"
        showIcon
        message="加载运营提案队列失败"
        description={loadError}
        action={
          <Button size="small" onClick={() => void loadWorkspace()}>
            重试加载
          </Button>
        }
      />
    );
  }

  if (!workspace) {
    return (
      <Card className="panel-card">
        <Empty description="暂无该站点的自运营提案记录">
          <Button type="primary" onClick={() => void loadWorkspace()}>
            刷新提案队列
          </Button>
        </Empty>
      </Card>
    );
  }

  const latestCycle = workspace.latest_cycle;
  const lastCycleTime =
    workspace.state.last_cycle_at ?? latestCycle?.finished_at;

  const columns: ColumnsType<OpsProposal> = [
    {
      title: "来源",
      dataIndex: "source",
      width: 108,
      render: (source: OpsProposalSource) => {
        const meta = SOURCE_META[source];
        return (
          <Tag color={meta.color} style={{ marginInlineEnd: 0 }}>
            {meta.label}
          </Tag>
        );
      },
    },
    {
      title: "风险档位",
      dataIndex: "risk_tier",
      width: 172,
      render: (tier: OpsRiskTier) => {
        const meta = RISK_TIER_META[tier];
        return (
          <Tag color={meta.color} style={{ marginInlineEnd: 0 }}>
            {meta.label}
          </Tag>
        );
      },
    },
    {
      title: "提案内容",
      key: "content",
      width: 310,
      render: (_val, record) => (
        <div style={{ display: "grid", gap: 4 }}>
          <strong style={{ color: "#0f172a", lineHeight: 1.4 }}>
            {record.title}
          </strong>
          <div className="muted-text" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
            {record.summary}
          </div>
          {record.target_route ? (
            <div>
              <span className="mono-chip">{record.target_route}</span>
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: "依据信号",
      dataIndex: "signals",
      width: 210,
      render: (signals: OpsProposal["signals"]) => {
        if (!signals || signals.length === 0) {
          return <span className="muted-text">—</span>;
        }
        return (
          <Space size={[4, 4]} wrap>
            {signals.map((sig, index) => {
              const meta = SIGNAL_KIND_META[sig.kind];
              const compactDetail =
                sig.detail.length > 26
                  ? `${sig.detail.slice(0, 26)}…`
                  : sig.detail;
              return (
                <Tooltip key={`${sig.kind}-${index}`} title={sig.detail}>
                  <Tag
                    color={meta.color}
                    style={{ marginInlineEnd: 0, fontSize: 11.5 }}
                  >
                    {meta.label}：{compactDetail}
                  </Tag>
                </Tooltip>
              );
            })}
          </Space>
        );
      },
    },
    {
      title: "状态",
      dataIndex: "state",
      width: 175,
      render: (state: OpsProposalState, record) => {
        const meta = STATE_META[state];
        return (
          <Space direction="vertical" size={3}>
            <Tag color={meta.color} style={{ marginInlineEnd: 0 }}>
              {meta.label}
            </Tag>
            {state === "applied" && record.effective_at ? (
              <span className="muted-text" style={{ fontSize: 11.5 }}>
                上线于 {formatTimestamp(record.effective_at)}
              </span>
            ) : state === "applied" && record.source === "article_topic" ? (
              <span className="muted-text" style={{ fontSize: 11.5 }}>
                草稿已生成，待文章工作室发布
              </span>
            ) : null}
            {state === "dismissed" && record.dismiss_reason ? (
              <Tooltip title={record.dismiss_reason}>
                <span className="muted-text" style={{ fontSize: 11.5 }}>
                  原因：
                  {record.dismiss_reason.length > 28
                    ? `${record.dismiss_reason.slice(0, 28)}…`
                    : record.dismiss_reason}
                </span>
              </Tooltip>
            ) : null}
            {record.outcome ? (
              <Tooltip title={record.outcome.detail}>
                <Tag
                  color={OUTCOME_VERDICT_META[record.outcome.verdict].color}
                  style={{ marginInlineEnd: 0, fontSize: 11 }}
                >
                  复盘：{OUTCOME_VERDICT_META[record.outcome.verdict].label}
                </Tag>
              </Tooltip>
            ) : null}
          </Space>
        );
      },
    },
    {
      title: "首次出现时间",
      dataIndex: "first_seen_at",
      width: 150,
      render: (value: string, record) => (
        <div style={{ fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
          <div>{formatTimestamp(value)}</div>
          <div className="muted-text" style={{ fontSize: 11, marginTop: 2 }}>
            周期 {record.last_seen_cycle}
          </div>
        </div>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 210,
      fixed: "right",
      render: (_val, record) => {
        const rowBusy = busyRowId === record.id;
        if (record.state !== "pending") {
          if (record.state === "applied" && record.source === "article_topic") {
            return (
              <Button
                size="small"
                type="link"
                icon={<ArrowRightOutlined />}
                onClick={() => handleJumpWorkbench("article_topic")}
              >
                前往文章工作室
              </Button>
            );
          }
          return (
            <Button
              size="small"
              type="link"
              onClick={() => handleJumpWorkbench(record.source)}
            >
              {SOURCE_META[record.source].workbenchLabel}
            </Button>
          );
        }

        if (record.risk_tier === "manual_only") {
          return (
            <Space size={6} wrap>
              <Button
                size="small"
                icon={<ArrowRightOutlined />}
                disabled={mutating}
                onClick={() => handleJumpWorkbench(record.source)}
              >
                {SOURCE_META[record.source].workbenchLabel}
              </Button>
              <Button
                size="small"
                danger
                loading={rowBusy && busyAction === "dismiss"}
                disabled={mutating}
                onClick={() => openDismissModal([record])}
              >
                否决
              </Button>
            </Space>
          );
        }

        if (record.source === "article_topic") {
          return (
            <Space size={6} wrap>
              <Button
                size="small"
                type="primary"
                loading={rowBusy && busyAction === "approve"}
                disabled={mutating}
                onClick={() => void handleApproveSingle(record)}
              >
                生成草稿
              </Button>
              <Button
                size="small"
                danger
                loading={rowBusy && busyAction === "dismiss"}
                disabled={mutating}
                onClick={() => openDismissModal([record])}
              >
                否决
              </Button>
            </Space>
          );
        }

        return (
          <Space size={6} wrap>
            <Popconfirm
              title="批准后立即上线"
              description="批准后将通过现有内容热发布与回滚链路立即上线，确认执行吗？"
              okText="批准并上线"
              cancelText="取消"
              disabled={mutating}
              onConfirm={() => void handleApproveSingle(record)}
            >
              <Button
                size="small"
                type="primary"
                loading={rowBusy && busyAction === "approve"}
                disabled={mutating}
              >
                批准
              </Button>
            </Popconfirm>
            <Button
              size="small"
              danger
              loading={rowBusy && busyAction === "dismiss"}
              disabled={mutating}
              onClick={() => openDismissModal([record])}
            >
              否决
            </Button>
          </Space>
        );
      },
    },
  ];

  const rowSelection: TableProps<OpsProposal>["rowSelection"] = {
    selectedRowKeys,
    onChange: (keys) => {
      setSelectedRowKeys(keys.map((key) => String(key)));
    },
    getCheckboxProps: (record) => ({
      disabled: record.state !== "pending" || mutating,
    }),
  };

  return (
    <div className="sf-maint-stack">
      {messageContextHolder}
      {modalContextHolder}

      <div className="sf-an-header-bar">
        <div className="sf-an-header-left">
          <div className="sf-an-header-title-row">
            <h3>{site?.name ?? workspace.slug} · 自运营状态</h3>
            <Tag
              color={workspace.enabled ? "success" : "default"}
              style={{ marginInlineEnd: 0 }}
            >
              {workspace.enabled ? "自动周期已开启" : "自动周期未开启"}
            </Tag>
            <Tag style={{ marginInlineEnd: 0 }}>
              每 {workspace.interval_days} 天运行
            </Tag>
            {workspace.state.last_cycle_id ? (
              <span className="mono-chip">{workspace.state.last_cycle_id}</span>
            ) : null}
          </div>
          <p className="sf-an-header-sub">
            最近周期：{formatTimestamp(lastCycleTime)}
            {latestCycle
              ? ` · 新增 ${latestCycle.added} / 延续 ${latestCycle.continued} / 过期 ${latestCycle.expired} · 模型调用 ${latestCycle.model_calls} 次`
              : " · 尚未运行过自运营周期"}
            {latestCycle?.signals_summary
              ? ` · 信号摘要：SEO ${latestCycle.signals_summary.seo_score ?? "—"} 分 · 零抓取 ${latestCycle.signals_summary.zero_crawl_pages} 页 · 30天爬虫 ${latestCycle.signals_summary.crawler_hits_30d} · 30天询盘 ${latestCycle.signals_summary.inquiries_30d}`
              : ""}
          </p>
        </div>

        <div className="sf-an-header-actions">
          <OperationsPanel
            key={`${selectedSiteSlug}-ops-panel`}
            slug={selectedSiteSlug}
            buttonLabel="自运营周期配置"
            onScheduleSaved={() => void loadWorkspace()}
          />
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            disabled={mutating}
            onClick={() => void loadWorkspace()}
          >
            刷新
          </Button>
          <Button
            type="primary"
            icon={<PlayCircleOutlined />}
            loading={busyAction === "run"}
            disabled={loading || mutating}
            onClick={() => void handleRunCycle()}
          >
            立即运行一次
          </Button>
        </div>
      </div>

      {loadError ? (
        <Alert
          type="error"
          showIcon
          message="刷新提案队列失败"
          description={loadError}
          action={
            <Button size="small" onClick={() => void loadWorkspace()}>
              重试
            </Button>
          }
        />
      ) : null}

      {latestCycle?.quota_exhausted ? (
        <Alert
          type="warning"
          showIcon
          message="本站当日模型额度已用尽"
          description="本次自运营周期已自动退回确定性规则生成提案，未产生额外模型消耗；明天额度重置后可恢复模型润色与选题扩展。"
        />
      ) : null}

      {cycleErrors.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          message={`最近一次自运营周期包含 ${cycleErrors.length} 条告警或错误`}
          description={
            <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>
              {cycleErrors.map((errText) => (
                <li key={errText}>{errText}</li>
              ))}
            </ul>
          }
        />
      ) : null}

      {draftNotice ? (
        <Alert
          type="success"
          showIcon
          closable
          onClose={() => setDraftNotice(null)}
          message={`已生成 ${draftNotice.count} 篇待发布文章草稿`}
          description={`涉及选题：${draftNotice.titles.join("、")}。文章选题批准仅生成草稿，不会直接上线。`}
          action={
            <Button
              size="small"
              type="primary"
              onClick={() => handleJumpWorkbench("article_topic")}
            >
              前往文章工作室
            </Button>
          }
        />
      ) : null}

      <div
        className="sf-an-kpi-grid"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))" }}
      >
        <div
          className="sf-an-kpi-card"
          role="button"
          tabIndex={0}
          style={{ cursor: "pointer" }}
          onClick={() => setStateFilter("pending")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") setStateFilter("pending");
          }}
        >
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">待审批提案</span>
            <span className="sf-an-kpi-icon is-indigo">
              <ClockCircleOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{workspace.counts.pending}</span>
            <span className="sf-an-kpi-unit">条</span>
          </div>
          <div className="sf-an-kpi-foot">等待管理员分级审批或转人工处理</div>
        </div>

        <div
          className="sf-an-kpi-card"
          role="button"
          tabIndex={0}
          style={{ cursor: "pointer" }}
          onClick={() => setStateFilter("applied")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") setStateFilter("applied");
          }}
        >
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">已批准应用</span>
            <span className="sf-an-kpi-icon is-emerald">
              <CheckCircleOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{workspace.counts.applied}</span>
            <span className="sf-an-kpi-unit">条</span>
          </div>
          <div className="sf-an-kpi-foot">已上线修复、FAQ 或已生成文章草稿</div>
        </div>

        <div
          className="sf-an-kpi-card"
          role="button"
          tabIndex={0}
          style={{ cursor: "pointer" }}
          onClick={() => setStateFilter("dismissed")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") setStateFilter("dismissed");
          }}
        >
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">已否决（永久记忆）</span>
            <span className="sf-an-kpi-icon is-danger">
              <CloseCircleOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{workspace.counts.dismissed}</span>
            <span className="sf-an-kpi-unit">条</span>
          </div>
          <div className="sf-an-kpi-foot">后续周期自动排除，不再重复提出</div>
        </div>

        <div
          className="sf-an-kpi-card"
          role="button"
          tabIndex={0}
          style={{ cursor: "pointer" }}
          onClick={() => setStateFilter("expired")}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") setStateFilter("expired");
          }}
        >
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">已过期</span>
            <span className="sf-an-kpi-icon is-amber">
              <StopOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{workspace.counts.expired}</span>
            <span className="sf-an-kpi-unit">条</span>
          </div>
          <div className="sf-an-kpi-foot">原存储已消除或不再适用的历史提案</div>
        </div>
      </div>

      <Card className="panel-card">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginBottom: 14,
          }}
        >
          <Space wrap size={10}>
            <Segmented<StateFilter>
              value={stateFilter}
              onChange={(val) => setStateFilter(val)}
              options={[
                { label: `待审批 (${workspace.counts.pending})`, value: "pending" },
                { label: `已批准 (${workspace.counts.applied})`, value: "applied" },
                {
                  label: `已否决 (${workspace.counts.dismissed})`,
                  value: "dismissed",
                },
                { label: `已过期 (${workspace.counts.expired})`, value: "expired" },
                {
                  label: `全部 (${workspace.proposals.length})`,
                  value: "all",
                },
              ]}
            />
            <Select<SourceFilter>
              aria-label="按来源筛选提案"
              style={{ width: 150 }}
              value={sourceFilter}
              onChange={(val) => setSourceFilter(val)}
              options={[
                { label: "全部来源", value: "all" },
                { label: "SEO 修复", value: "seo_fix" },
                { label: "文章选题", value: "article_topic" },
                { label: "FAQ 草案", value: "faq_draft" },
              ]}
            />
          </Space>

          <Space wrap size={8}>
            {selectedPending.length > 0 ? (
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                已选 {selectedPending.length} 条待审
                {manualOnlySelectedCount > 0
                  ? `（含 ${manualOnlySelectedCount} 条仅人工处理）`
                  : ""}
              </Typography.Text>
            ) : null}
            <Tooltip
              title={
                selectedPending.length > 0 && approvableSelected.length === 0
                  ? "所选提案均为「仅人工处理」，不可批量批准，请前往原工作台处理"
                  : manualOnlySelectedCount > 0
                    ? "批量批准仅处理非「仅人工处理」项"
                    : undefined
              }
            >
              <Button
                type="primary"
                loading={busyAction === "approve" && busyRowId === null}
                disabled={approvableSelected.length === 0 || mutating}
                onClick={handleBatchApprove}
              >
                批量批准
                {approvableSelected.length > 0
                  ? ` (${approvableSelected.length})`
                  : ""}
              </Button>
            </Tooltip>
            <Button
              danger
              loading={busyAction === "dismiss" && busyRowId === null}
              disabled={selectedPending.length === 0 || mutating}
              onClick={() => openDismissModal(selectedPending)}
            >
              批量否决
              {selectedPending.length > 0 ? ` (${selectedPending.length})` : ""}
            </Button>
          </Space>
        </div>

        <Table<OpsProposal>
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={filteredProposals}
          rowSelection={rowSelection}
          scroll={{ x: 1280 }}
          pagination={{
            pageSize: 20,
            showSizeChanger: false,
            hideOnSinglePage: true,
          }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  workspace.proposals.length === 0
                    ? "当前暂无运营提案，点击「立即运行一次」生成首份提案清单"
                    : "当前筛选条件下暂无匹配的运营提案"
                }
              >
                {workspace.proposals.length === 0 ? (
                  <Button
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    loading={busyAction === "run"}
                    onClick={() => void handleRunCycle()}
                  >
                    立即运行一次
                  </Button>
                ) : null}
              </Empty>
            ),
          }}
        />
      </Card>

      <Modal
        title={
          dismissTarget && dismissTarget.ids.length > 1
            ? `批量否决 ${dismissTarget.ids.length} 条提案`
            : "否决运营提案"
        }
        open={Boolean(dismissTarget)}
        onCancel={() => {
          if (busyAction === "dismiss") return;
          setDismissTarget(null);
          setDismissReason("");
        }}
        onOk={() => void handleConfirmDismiss()}
        okText="确认否决"
        okButtonProps={{ danger: true }}
        cancelText="取消"
        confirmLoading={busyAction === "dismiss"}
        destroyOnClose
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Alert
            type="info"
            showIcon
            message={`即将否决：${dismissTarget?.label ?? ""}`}
            description="否决后的提案将永久记入台账记忆，后续自运营周期不会重复生成相同建议。"
          />
          <div>
            <Typography.Text strong style={{ display: "block", marginBottom: 6 }}>
              否决原因（选填，最多 300 字）
            </Typography.Text>
            <Input.TextArea
              value={dismissReason}
              onChange={(e) => setDismissReason(e.target.value)}
              maxLength={300}
              showCount
              rows={3}
              placeholder="例如：该关键词与当前产品线定位不符、文案风格暂不调整等"
            />
          </div>
        </Space>
      </Modal>
    </div>
  );
}
