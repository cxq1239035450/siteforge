"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Progress,
  Skeleton,
  Space,
  Table,
  Tag,
  Tooltip,
  message,
} from "antd";
import type { TableProps } from "antd";
import {
  ArrowRightOutlined,
  AuditOutlined,
  BgColorsOutlined,
  ExclamationCircleOutlined,
  FileSearchOutlined,
  FormOutlined,
  IdcardOutlined,
  PlusOutlined,
  ReadOutlined,
  ReloadOutlined,
  SearchOutlined,
  SyncOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import type {
  AdminDashboardSummary,
  SessionProfile,
  TenantSiteItem,
} from "@siteforge/contracts";
import type { AdminNavigateOptions } from "../SiteForgeAdminApp";
import { fetchDashboard, setSelectedSiteSlug } from "../api";
import { SitePreview } from "./BuildControls";

interface TodoActionItem {
  key: string;
  label: string;
  count: number;
  unit: string;
  tone: "amber" | "sky" | "indigo" | "danger" | "emerald";
  isPendingAction: boolean;
  targetTab: string;
  targetSubTab?: string;
  targetSite?: TenantSiteItem;
  affectedSitesCount: number;
  icon: ReactNode;
  actionLabel: string;
  emptyFoot: string;
}

interface PillarCardConfig {
  key: string;
  step: string;
  title: string;
  description: string;
  stats: string;
  tone: "amber" | "indigo" | "sky" | "emerald";
  icon: ReactNode;
  primaryCta: {
    label: string;
    tab: string;
    subTab?: string;
    targetSite?: TenantSiteItem;
  };
  secondaryCta: {
    label: string;
    tab: string;
    subTab?: string;
    targetSite?: TenantSiteItem;
  };
}

interface SitePublishStatusMeta {
  label: string;
  color: "success" | "warning" | "default" | "error";
  tip: string;
}

/** 计算站点真实发布与运行状态标签，避免误用静态就绪状态。 */
function getSitePublishStatus(site: TenantSiteItem): SitePublishStatusMeta {
  if (site.degraded) {
    return {
      label: "异常",
      color: "error",
      tip: site.degraded_reason || "站点数据或发布记录异常，请前往排查",
    };
  }
  if (site.forge_candidate) {
    return { label: "源码候选", color: "warning", tip: "从设计台审批导出后在独立域名部署" };
  }
  if (site.candidate_id) {
    return {
      label: "有待发布草稿",
      color: "warning",
      tip:
        site.published === false
          ? "已生成预览候选版本，尚未正式发布上线"
          : "正式站已上线，另有新草稿待审批发布",
    };
  }
  if (site.published === false || site.status === "draft") {
    return {
      label: "未发布",
      color: "default",
      tip: "站点尚未发布上线",
    };
  }
  return {
    label: "已上线",
    color: "success",
    tip: "正式站点已上线运行",
  };
}

/** 根据 0-100 分返回三档 GEO 进度条配色与状态。 */
function getGeoProgressAppearance(score: number): {
  strokeColor: string;
  status: "success" | "normal" | "exception";
} {
  if (score >= 90) {
    return { strokeColor: "#059669", status: "success" };
  }
  if (score >= 60) {
    return { strokeColor: "#d97706", status: "normal" };
  }
  return { strokeColor: "#dc2626", status: "exception" };
}

interface DashboardViewProps {
  session: SessionProfile;
  onNavigate: (menuKey: string, options?: AdminNavigateOptions) => void;
  onSitesLoaded?: (sites: TenantSiteItem[]) => void;
}

/** 渲染 4 大核心支柱运营工作台：顶部今日待办、四大核心入口卡片与全站运行总览矩阵。 */
export function DashboardView({
  session,
  onNavigate,
  onSitesLoaded,
}: DashboardViewProps) {
  const isAdmin = session.role === "admin";
  const [messageApi, contextHolder] = message.useMessage();
  const [summary, setSummary] = useState<AdminDashboardSummary | null>(null);
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  /** 加载总览聚合指标，并将最新站点清单同步回外层壳层以消除重复扫描。 */
  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");
      const data = await fetchDashboard();
      setSummary(data);
      onSitesLoaded?.(data.sites);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "读取总览数据失败";
      setLoadError(msg);
      messageApi.error(msg);
    } finally {
      setLoading(false);
    }
  }, [messageApi, onSitesLoaded]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  /** 切换当前上下文站点并直接跳转到目标核心支柱及子页签。 */
  const jumpToSitePillar = useCallback(
    (slug: string | undefined, targetTab: string, subTab?: string) => {
      if (slug) {
        setSelectedSiteSlug(slug);
      }
      onNavigate(targetTab, {
        siteSlug: slug || undefined,
        subTab,
      });
    },
    [onNavigate]
  );

  const sites = summary?.sites ?? [];

  const filteredSites = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    if (!query) return sites;
    return sites.filter((item) =>
      [item.name, item.slug, item.domain].join(" ").toLowerCase().includes(query)
    );
  }, [keyword, sites]);

  const opsOverview = useMemo(() => {
    const healthySites = sites.filter((s) => !s.degraded);
    const sitesWithNewInquiries = sites
      .filter((s) => (s.new_inquiries_count ?? 0) > 0)
      .sort(
        (a, b) => (b.new_inquiries_count ?? 0) - (a.new_inquiries_count ?? 0)
      );
    const sitesWithSeoFixable = healthySites
      .filter((s) => (s.seo_fixable_count ?? 0) > 0)
      .sort(
        (a, b) => (b.seo_fixable_count ?? 0) - (a.seo_fixable_count ?? 0)
      );
    const sitesWithPendingFaq = sites
      .filter((s) => (s.pending_faq_drafts_count ?? 0) > 0)
      .sort(
        (a, b) =>
          (b.pending_faq_drafts_count ?? 0) - (a.pending_faq_drafts_count ?? 0)
      );
    const sitesWithPendingOpsProposals = isAdmin
      ? sites
          .filter((s) => (s.pending_ops_proposals_count ?? 0) > 0)
          .sort(
            (a, b) =>
              (b.pending_ops_proposals_count ?? 0) -
              (a.pending_ops_proposals_count ?? 0)
          )
      : [];
    const sitesWithCandidates = healthySites.filter((s) =>
      Boolean(s.candidate_id || s.forge_candidate)
    );
    const sitesWithArticles = sites
      .filter((s) => (s.published_articles_count ?? 0) > 0)
      .sort(
        (a, b) =>
          (b.published_articles_count ?? 0) - (a.published_articles_count ?? 0)
      );

    const newInquiriesTotal =
      summary?.new_inquiries_total ??
      sites.reduce((sum, s) => sum + (s.new_inquiries_count ?? 0), 0);
    const seoFixableTotal =
      summary?.seo_fixable_total ??
      sites.reduce((sum, s) => sum + (s.seo_fixable_count ?? 0), 0);
    const pendingFaqTotal =
      summary?.pending_faq_drafts_total ??
      summary?.pending_faq_drafts ??
      sites.reduce((sum, s) => sum + (s.pending_faq_drafts_count ?? 0), 0);
    const pendingOpsProposalsTotal = isAdmin
      ? (summary?.pending_ops_proposals_total ??
          sites.reduce(
            (sum, s) => sum + (s.pending_ops_proposals_count ?? 0),
            0
          ))
      : 0;
    const unpublishedCandidatesTotal =
      summary?.unpublished_candidates_total ?? sitesWithCandidates.length;
    const publishedArticlesTotal =
      summary?.published_articles_total ??
      sites.reduce((sum, s) => sum + (s.published_articles_count ?? 0), 0);

    const degradedSlugs =
      summary?.degraded_sites ??
      sites.filter((s) => s.degraded).map((s) => s.slug);

    const lowestGeoSite = healthySites.filter(s => !s.forge_candidate).sort(
      (a, b) => a.geo_score - b.geo_score
    )[0];

    const topInquirySite = sitesWithNewInquiries[0] ?? sites[0];
    const topSeoFixSite = sitesWithSeoFixable[0] ?? lowestGeoSite ?? sites[0];
    const topFaqSite = sitesWithPendingFaq[0] ?? sites[0];
    const topOpsProposalSite = isAdmin
      ? (sitesWithPendingOpsProposals[0] ?? sites[0])
      : undefined;
    const topCandidateSite = sitesWithCandidates[0] ?? sites[0];
    const topArticleSite = sitesWithArticles[0] ?? sites[0];

    const todoItems: TodoActionItem[] = [
      {
        key: "new-inquiries",
        label: "未跟进询盘",
        count: newInquiriesTotal,
        unit: "条",
        tone: "amber",
        isPendingAction: true,
        targetTab: "enterprise",
        targetSubTab: "inquiries",
        targetSite: topInquirySite,
        affectedSitesCount: sitesWithNewInquiries.length,
        icon: <FormOutlined />,
        actionLabel: "去跟进",
        emptyFoot: "暂无待处理询盘",
      },
      {
        key: "seo-fixable",
        label: "可一键修复 SEO/GEO",
        count: seoFixableTotal,
        unit: "项",
        tone: "danger",
        isPendingAction: true,
        targetTab: "maintenance",
        targetSubTab: "seo-geo",
        targetSite: topSeoFixSite,
        affectedSitesCount: sitesWithSeoFixable.length,
        icon: <ThunderboltOutlined />,
        actionLabel: "去修复",
        emptyFoot: "暂无待修复建议",
      },
      {
        key: "pending-faq",
        label: "待审 FAQ 草案",
        count: pendingFaqTotal,
        unit: "条",
        tone: "sky",
        isPendingAction: true,
        targetTab: "maintenance",
        targetSubTab: "flywheel",
        targetSite: topFaqSite,
        affectedSitesCount: sitesWithPendingFaq.length,
        icon: <SyncOutlined />,
        actionLabel: "去审核",
        emptyFoot: "暂无待审问答",
      },
      {
        key: "candidates",
        label: "待发布改版草稿",
        count: unpublishedCandidatesTotal,
        unit: "个站点",
        tone: "indigo",
        isPendingAction: true,
        targetTab: "maintenance",
        targetSubTab: "studio",
        targetSite: topCandidateSite,
        affectedSitesCount: sitesWithCandidates.length,
        icon: <BgColorsOutlined />,
        actionLabel: "去发布",
        emptyFoot: "全部版本已同步",
      },
      ...(isAdmin
        ? [
            {
              key: "pending-ops-proposals",
              label: "待审运营提案",
              count: pendingOpsProposalsTotal,
              unit: "条",
              tone: "indigo" as const,
              isPendingAction: true,
              targetTab: "maintenance",
              targetSubTab: "self-operate",
              targetSite: topOpsProposalSite,
              affectedSitesCount: sitesWithPendingOpsProposals.length,
              icon: <AuditOutlined />,
              actionLabel: "去审批",
              emptyFoot: "暂无待审运营提案",
            },
          ]
        : []),
      {
        key: "published-articles",
        label: "已发布文章",
        count: publishedArticlesTotal,
        unit: "篇",
        tone: "emerald",
        isPendingAction: false,
        targetTab: "maintenance",
        targetSubTab: "articles",
        targetSite: topArticleSite,
        affectedSitesCount: sitesWithArticles.length,
        icon: <ReadOutlined />,
        actionLabel: "去发文",
        emptyFoot: "点击进入 AI 自设计发文",
      },
    ];

    const pillarCards: PillarCardConfig[] = [
      {
        key: "pillar-enterprise",
        step: "01",
        title: "企业画像",
        description:
          "统一维护企业核验档案、产品目录与实拍图库，并第一时间跟进客户询盘线索。",
        stats: `在册产品 ${summary?.products_total ?? 0} 款 · 累计询盘 ${summary?.inquiries_total ?? 0} 条`,
        tone: "amber",
        icon: <IdcardOutlined />,
        primaryCta: {
          label: "进入企业画像",
          tab: "enterprise",
          subTab: "profile",
          targetSite: sites[0],
        },
        secondaryCta: {
          label:
            newInquiriesTotal > 0
              ? `处理询盘 (${newInquiriesTotal})`
              : "客户询盘",
          tab: "enterprise",
          subTab: "inquiries",
          targetSite: topInquirySite,
        },
      },
      {
        key: "pillar-builder",
        step: "02",
        title: "建站与长期更新",
        description:
          "导入企业资料一键生成独立站，并随时通过自然对话和页面选区持续改版发布。",
        stats: `企业站点 ${summary?.sites_total ?? 0} 个 · 在线页面 ${summary?.pages_total ?? 0} 页`,
        tone: "indigo",
        icon: <BgColorsOutlined />,
        primaryCta: {
          label: "长期对话改版",
          tab: "maintenance",
          subTab: "studio",
          targetSite: topCandidateSite,
        },
        secondaryCta: {
          label: isAdmin ? "新建与管理站点" : "站点列表",
          tab: "builder",
          subTab: "sites",
          targetSite: sites[0],
        },
      },
      {
        key: "pillar-seo",
        step: "03",
        title: "站点维护 · 数据与 SEO/GEO",
        description:
          "每日追踪 AI/搜索引擎爬虫抓取、L1–L8 八层评测健康度、爬虫分流策略与一键修复。",
        stats: `平均评分 ${summary?.average_geo_score ?? 0} / 100 · 可修复 ${seoFixableTotal} 项`,
        tone: "sky",
        icon: <FileSearchOutlined />,
        primaryCta: {
          label: "站点数据看板",
          tab: "maintenance",
          subTab: "analytics",
          targetSite: topSeoFixSite,
        },
        secondaryCta: {
          label:
            seoFixableTotal > 0 ? `SEO 优化 (${seoFixableTotal})` : "SEO/GEO 优化",
          tab: "maintenance",
          subTab: "seo-geo",
          targetSite: topSeoFixSite,
        },
      },
      {
        key: "pillar-articles",
        step: "04",
        title: "站点维护 · 结构、文章与飞轮",
        description:
          "诊断网站拓扑深度与孤岛页，结合实拍资产自主发文，并持续运行巡检与 FAQ 增长飞轮。",
        stats: `全站已发文章 ${publishedArticlesTotal} 篇 · 待审 FAQ ${pendingFaqTotal} 条`,
        tone: "emerald",
        icon: <ReadOutlined />,
        primaryCta: {
          label: "进入文章发布",
          tab: "maintenance",
          subTab: "articles",
          targetSite: topArticleSite,
        },
        secondaryCta: {
          label:
            pendingFaqTotal > 0 ? `审 FAQ (${pendingFaqTotal})` : "网站结构优化",
          tab: "maintenance",
          subTab: pendingFaqTotal > 0 ? "flywheel" : "structure",
          targetSite: pendingFaqTotal > 0 ? topFaqSite : sites[0],
        },
      },
    ];

    return {
      todoItems,
      pillarCards,
      sitesWithPendingOpsProposals,
      totalPending:
        newInquiriesTotal +
        seoFixableTotal +
        pendingFaqTotal +
        unpublishedCandidatesTotal +
        (isAdmin ? pendingOpsProposalsTotal : 0),
      degradedSlugs,
    };
  }, [isAdmin, sites, summary]);

  const columns: TableProps<TenantSiteItem>["columns"] = [
    {
      title: "企业站点",
      dataIndex: "name",
      width: 245,
      render: (_, record) => (
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              flexWrap: "wrap",
            }}
          >
            <strong style={{ color: "#0f172a" }}>{record.name}</strong>
            <span className="mono-chip">{record.slug}</span>
          </div>
          <div className="muted-text" style={{ fontSize: 12, marginTop: 3 }}>
            {record.domain}
          </div>
          <Space size={4} wrap style={{ marginTop: 5 }}>
            {record.locales.map((loc) => (
              <Tag
                key={loc}
                color={loc === record.default_locale ? "geekblue" : undefined}
                style={{ marginInlineEnd: 0, fontSize: 11 }}
              >
                /{loc.toUpperCase()}
              </Tag>
            ))}
            {(record.pending_facts?.length ?? 0) > 0 ? (
              <Tag color="gold" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                待补 {record.pending_facts?.length} 项资料
              </Tag>
            ) : null}
          </Space>
        </div>
      ),
    },
    {
      title: "发布状态",
      width: 124,
      render: (_, record) => {
        const statusMeta = getSitePublishStatus(record);
        return (
          <Tooltip title={statusMeta.tip}>
            <Tag color={statusMeta.color} style={{ marginInlineEnd: 0 }}>
              {statusMeta.label}
            </Tag>
          </Tooltip>
        );
      },
    },
    {
      title: "未处理询盘",
      width: 120,
      render: (_, record) => {
        const newInq = record.new_inquiries_count ?? 0;
        return (
          <Tooltip title={`累计收到 ${record.inquiries_count} 条有效询盘`}>
            <Button
              size="small"
              type={newInq > 0 ? "default" : "text"}
              style={
                newInq > 0
                  ? {
                      borderColor: "#f59e0b",
                      color: "#b45309",
                      background: "#fffbeb",
                    }
                  : { color: "#64748b" }
              }
              onClick={() =>
                jumpToSitePillar(record.slug, "enterprise", "inquiries")
              }
            >
              {newInq > 0 ? `待跟进 ${newInq}` : "0 待处理"}
            </Button>
          </Tooltip>
        );
      },
    },
    {
      title: "已发文章",
      width: 108,
      render: (_, record) => {
        const articlesCount = record.published_articles_count ?? 0;
        return (
          <Button
            size="small"
            type={articlesCount > 0 ? "default" : "text"}
            style={
              articlesCount > 0
                ? {
                    borderColor: "#6ee7b7",
                    color: "#047857",
                    background: "#ecfdf5",
                  }
                : { color: "#64748b" }
            }
            onClick={() => jumpToSitePillar(record.slug, "maintenance", "articles")}
          >
            {articlesCount} 篇
          </Button>
        );
      },
    },
    {
      title: "SEO / GEO 评分",
      dataIndex: "geo_score",
      width: 180,
      render: (score: number, record) => {
        if (record.forge_candidate) return <Tag>源码候选 · 待部署</Tag>;
        if (record.degraded) {
          return (
            <Tooltip
              title={record.degraded_reason || "站点数据异常，暂无法评估"}
            >
              <Tag color="error" icon={<ExclamationCircleOutlined />}>
                检测异常
              </Tag>
            </Tooltip>
          );
        }
        const appearance = getGeoProgressAppearance(score);
        const fixable = record.seo_fixable_count ?? 0;
        const pendingFaq = record.pending_faq_drafts_count ?? 0;
        return (
          <div>
            <Progress
              percent={score}
              size="small"
              strokeColor={appearance.strokeColor}
              status={appearance.status}
            />
            {fixable > 0 || pendingFaq > 0 ? (
              <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
                {fixable > 0 ? (
                  <span style={{ color: "#dc2626", marginInlineEnd: 8 }}>
                    可修复 {fixable} 项
                  </span>
                ) : null}
                {pendingFaq > 0 ? (
                  <span style={{ color: "#0369a1" }}>
                    待审 FAQ {pendingFaq}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "直达核心工作区",
      width: 360,
      render: (_, record) => (
        <Space size={6} wrap>
          <SitePreview site={record} small />
          <Button
            size="small"
            icon={<IdcardOutlined />}
            onClick={() =>
              jumpToSitePillar(record.slug, "enterprise", "profile")
            }
          >
            企业画像
          </Button>
          <Button
            size="small"
            icon={<BgColorsOutlined />}
            onClick={() => jumpToSitePillar(record.slug, "maintenance", "studio")}
          >
            建站改版
          </Button>
          <Button
            size="small"
            icon={<FileSearchOutlined />}
            onClick={() => jumpToSitePillar(record.slug, "maintenance", "analytics")}
          >
            站点维护
          </Button>
          <Button
            size="small"
            icon={<ReadOutlined />}
            onClick={() => jumpToSitePillar(record.slug, "maintenance", "articles")}
          >
            文章
          </Button>
        </Space>
      ),
    },
  ];

  const isFatalError = Boolean(loadError) && !summary && !loading;

  return (
    <div>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>{isAdmin ? "运营总览工作台" : "我的企业站点工作台"}</h1>
          <p>
            {isAdmin
              ? "围绕「企业画像 → 建站更新 → 站点维护（数据看板 / SEO·GEO / 结构 / 文章 / 飞轮）」核心能力，一屏掌握全站待办与运行健康度。"
              : "集中查看已授权企业独立站的客户询盘、页面更新、爬虫与八层健康看板、结构优化及多语种文章发布情况。"}
          </p>
        </div>
        <Space wrap>
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => void loadDashboard()}
          >
            刷新总览
          </Button>
          {isAdmin ? (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => onNavigate("builder", { subTab: "sites" })}
            >
              新建企业独立站
            </Button>
          ) : null}
        </Space>
      </div>

      {loadError ? (
        <Alert
          type="error"
          showIcon
          message="总览数据加载失败"
          description={loadError}
          action={
            <Button
              size="small"
              type="primary"
              ghost
              onClick={() => void loadDashboard()}
            >
              重试加载
            </Button>
          }
          style={{ marginBottom: 18 }}
        />
      ) : null}

      {isFatalError ? (
        <Card className="panel-card">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂时无法获取总览统计，请点击上方按钮重试。"
          >
            <Button type="primary" onClick={() => void loadDashboard()}>
              重新加载
            </Button>
          </Empty>
        </Card>
      ) : (
        <>
          {opsOverview.degradedSlugs.length > 0 ? (
            <Alert
              type="error"
              showIcon
              icon={<WarningOutlined />}
              message={`发现 ${opsOverview.degradedSlugs.length} 个站点运行或数据异常`}
              description={
                <Space wrap size={6} style={{ marginTop: 4 }}>
                  <span>涉及站点：</span>
                  {opsOverview.degradedSlugs.map((slug) => {
                    const matched = sites.find((s) => s.slug === slug);
                    return (
                      <Button
                        key={slug}
                        size="small"
                        danger
                        onClick={() =>
                          jumpToSitePillar(slug, "enterprise", "profile")
                        }
                      >
                        {matched?.name ?? slug}
                      </Button>
                    );
                  })}
                </Space>
              }
              style={{ marginBottom: 16 }}
            />
          ) : null}

          <Card
            className="panel-card dashboard-todo-card"
            size="small"
            style={{ marginBottom: 18 }}
            title={
              <Space size={8}>
                <span>今日运营待办</span>
                {!loading && summary ? (
                  <Tag
                    color={opsOverview.totalPending > 0 ? "orange" : "success"}
                    style={{ marginInlineEnd: 0 }}
                  >
                    {opsOverview.totalPending > 0
                      ? `共 ${opsOverview.totalPending} 项待处理`
                      : "待办已清空"}
                  </Tag>
                ) : null}
              </Space>
            }
          >
            {loading && !summary ? (
              <Skeleton active paragraph={{ rows: 1 }} />
            ) : sites.length === 0 ? (
              <div className="muted-text" style={{ fontSize: 13 }}>
                {isAdmin
                  ? "暂未开通企业独立站，点击右上角「新建企业独立站」即可开始建站。"
                  : "当前账号尚未分配授权站点，请联系管理员为您开通站点权限。"}
              </div>
            ) : (
              <div className="dashboard-todo-grid">
                {opsOverview.todoItems.map((item) => {
                  const hasHighlight = item.count > 0;
                  const targetSlug = item.targetSite?.slug;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={`dashboard-todo-item is-${item.tone} ${
                        hasHighlight ? "has-pending" : "is-clear"
                      }`}
                      disabled={!targetSlug}
                      onClick={() => {
                        if (targetSlug) {
                          jumpToSitePillar(
                            targetSlug,
                            item.targetTab,
                            item.targetSubTab
                          );
                        }
                      }}
                    >
                      <div className="dashboard-todo-top">
                        <span className="dashboard-todo-label">
                          {item.icon} {item.label}
                        </span>
                        <span className="dashboard-todo-count">
                          {item.count}
                          <small>{item.unit}</small>
                        </span>
                      </div>
                      <div className="dashboard-todo-foot">
                        <span>
                          {hasHighlight && item.targetSite
                            ? item.affectedSitesCount > 1
                              ? `覆盖 ${item.affectedSitesCount} 个站点 · ${item.targetSite.name}`
                              : `站点：${item.targetSite.name}`
                            : item.emptyFoot}
                        </span>
                        {targetSlug ? (
                          <span className="dashboard-todo-cta">
                            {hasHighlight || !item.isPendingAction
                              ? item.actionLabel
                              : "查看"}{" "}
                            <ArrowRightOutlined />
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            {isAdmin && opsOverview.sitesWithPendingOpsProposals.length > 1 ? (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 10,
                  borderTop: "1px dashed #e2e8f0",
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <span className="muted-text" style={{ fontSize: 12 }}>
                  各站待审运营提案：
                </span>
                {opsOverview.sitesWithPendingOpsProposals.map((item) => (
                  <Button
                    key={item.slug}
                    size="small"
                    onClick={() =>
                      jumpToSitePillar(item.slug, "maintenance", "self-operate")
                    }
                  >
                    {item.name}（{item.pending_ops_proposals_count ?? 0}）
                  </Button>
                ))}
              </div>
            ) : null}
          </Card>

          <section
            aria-label="四大核心能力入口"
            className="dashboard-pillars-section"
          >
            <div className="dashboard-pillars-grid">
              {opsOverview.pillarCards.map((card) => (
                <div
                  key={card.key}
                  className={`dashboard-pillar-card is-${card.tone}`}
                >
                  {loading && !summary ? (
                    <Skeleton
                      active
                      paragraph={{ rows: 2 }}
                      title={{ width: "60%" }}
                    />
                  ) : (
                    <>
                      <div className="dashboard-pillar-head">
                        <div className="dashboard-pillar-title-group">
                          <span className="dashboard-pillar-num">
                            {card.step}
                          </span>
                          <h3>{card.title}</h3>
                        </div>
                        <span
                          className={`dashboard-pillar-icon is-${card.tone}`}
                        >
                          {card.icon}
                        </span>
                      </div>
                      <p className="dashboard-pillar-desc">
                        {card.description}
                      </p>
                      <div className="dashboard-pillar-stats">{card.stats}</div>
                      <div className="dashboard-pillar-actions">
                        <Button
                          type="primary"
                          size="small"
                          onClick={() =>
                            jumpToSitePillar(
                              card.primaryCta.targetSite?.slug,
                              card.primaryCta.tab,
                              card.primaryCta.subTab
                            )
                          }
                        >
                          {card.primaryCta.label}
                        </Button>
                        <Button
                          size="small"
                          onClick={() =>
                            jumpToSitePillar(
                              card.secondaryCta.targetSite?.slug,
                              card.secondaryCta.tab,
                              card.secondaryCta.subTab
                            )
                          }
                        >
                          {card.secondaryCta.label}
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </section>

          <Card className="panel-card">
            <div className="sf-toolbar">
              <div className="sf-toolbar-title">
                <span>{isAdmin ? "全部站点运行状态" : "我的授权站点"}</span>
                <span className="sf-count-pill">{filteredSites.length}</span>
              </div>
              <search>
                <Input
                  allowClear
                  aria-label="筛选站点"
                  prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
                  placeholder="搜索企业名称、站点标识或域名"
                  style={{ width: 270 }}
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
              </search>
            </div>

            <Table<TenantSiteItem>
              rowKey="slug"
              loading={loading}
              columns={columns}
              dataSource={filteredSites}
              scroll={{ x: 1120 }}
              pagination={false}
              locale={{
                emptyText: (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      keyword.trim()
                        ? "没有匹配的独立站，请更换筛选关键词"
                        : isAdmin
                          ? "当前尚未开通任何企业独立站"
                          : "您的账号暂未分配企业独立站，请联系管理员为您开通站点授权"
                    }
                  >
                    {!keyword.trim() && isAdmin ? (
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() =>
                          onNavigate("builder", { subTab: "sites" })
                        }
                      >
                        新建企业独立站
                      </Button>
                    ) : null}
                  </Empty>
                ),
              }}
            />
          </Card>
        </>
      )}
    </div>
  );
}
