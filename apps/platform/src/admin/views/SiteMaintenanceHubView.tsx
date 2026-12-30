"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, Empty, Space, Tag } from "antd";
import {
  ApartmentOutlined,
  AuditOutlined,
  BarChartOutlined,
  BgColorsOutlined,
  CalendarOutlined,
  FileSearchOutlined,
  PlusOutlined,
  ReadOutlined,
  RobotOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import type {
  MaintenanceDrawerModule,
  SessionProfile,
  SiteAnalyticsDashboardResponse,
  TenantSiteItem,
} from "@siteforge/contracts";
import type {
  AdminNavigateOptions,
  ArticleTopicPrefill,
} from "../SiteForgeAdminApp";
import { fetchSiteAnalytics } from "../api";
import { SiteAnalyticsDashboardView } from "./SiteAnalyticsDashboardView";
import { shouldPreviewSample } from "./site-analytics-demo";
import { periodPreset, type LifecycleRangePreset } from "./analytics/lifecycle";
import { DesignStudioView } from "./DesignStudioView";
import { ForgeStudioView } from "./ForgeStudioView";
import { BlockForgePanel } from "./BlockForgePanel";
import { SeoGeoOptimizationHubView } from "./SeoGeoOptimizationHubView";
import { SiteStructureOptimizationView } from "./SiteStructureOptimizationView";
import { ArticlesStudioView } from "./ArticlesStudioView";
import { MaintenanceFlywheelView } from "./MaintenanceFlywheelView";
import { SelfOperateProposalsView } from "./SelfOperateProposalsView";
import { SiteMissionControlView } from "./SiteMissionControlView";
import { InquiriesView } from "./InquiriesView";
import type { WallWorkspaceMode } from "./mission-control/WallWorkspace";
import "./maintenance-hub.css";

/** 站点维护支柱支持的一级子视图键（统一指挥塔 + 7 个专项工作区）。 */
export type MaintenanceHubMenuKey = "mission-control" | MaintenanceDrawerModule;

export interface SiteMaintenanceHubViewProps {
  selectedSiteSlug: string;
  site?: TenantSiteItem;
  sites?: TenantSiteItem[];
  session: SessionProfile;
  activeSubTab?: string;
  onSubTabChange?: (sub: string) => void;
  initialRoute?: string;
  onSelectSite?: (slug: string) => void;
  topicPrefill?: ArticleTopicPrefill | null;
  onConsumePrefill?: () => void;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSiteChanged?: () => void;
}

const VALID_MAINTENANCE_SUBTABS = new Set<MaintenanceHubMenuKey>([
  "mission-control",
  "analytics",
  "studio",
  "seo-geo",
  "structure",
  "articles",
  "flywheel",
  "self-operate",
]);

interface MaintenanceMenuMeta {
  title: string;
  description: string;
  icon: React.ReactNode;
}

const MAINTENANCE_MENU_META: Record<MaintenanceHubMenuKey, MaintenanceMenuMeta> = {
  "mission-control": {
    title: "AI 运营看板",
    description:
      "大屏展示八层体检与今日任务，切换到工作台可预览站点、处理审批和派单。",
    icon: <RobotOutlined />,
  },
  analytics: {
    title: "站点数据看板",
    description:
      "一屏看懂网站体检总分、谷歌和 AI 每天来不来看、客户询盘从哪来，以及今天最该先改什么。",
    icon: <BarChartOutlined />,
  },
  studio: {
    title: "长期对话与选区改版",
    description:
      "通过自然对话、页面画布选区定位与素材槽位局部重做持续精修独立站，并随时预览对比与审批发布。",
    icon: <BgColorsOutlined />,
  },
  "seo-geo": {
    title: "SEO/GEO 优化",
    description:
      "查看 L1–L8 八层评测得分卡与探针明细，一键应用合规修复建议、执行 6 层体检与深度 AI 复核。",
    icon: <FileSearchOutlined />,
  },
  structure: {
    title: "网站结构优化",
    description:
      "基于 BFS 广度优先遍历诊断页面点击深度、孤岛页、正文入链密度、双向 hreflang 与 B2B 核心商业页型骨架。",
    icon: <ApartmentOutlined />,
  },
  articles: {
    title: "文章发布",
    description:
      "面向 B2B 买家意图与 AI 检索引用缺口，完成 AI 选题规划、多语种专业文章撰写、自设计排版与上线发布。",
    icon: <ReadOutlined />,
  },
  flywheel: {
    title: "巡检与 FAQ 飞轮",
    description:
      "定期执行死链与 hreflang 自动巡检，审阅并上线基于买家询盘沉淀的多语种 FAQ 草案，落实日/周/月/季四周期运维。",
    icon: <SyncOutlined />,
  },
  "self-operate": {
    title: "运营提案队列",
    description:
      "集中审阅站点自运营周期自动汇总的 SEO 修复、文章选题与 FAQ 草案提案，按风险档位分级审批并追踪上线结果。",
    icon: <AuditOutlined />,
  },
};

const FOUR_CYCLE_MAINTENANCE_CALENDAR: ReadonlyArray<{
  key: string;
  cadence: string;
  badgeColor: string;
  title: string;
  items: string[];
}> = [
  {
    key: "daily",
    cadence: "每日",
    badgeColor: "geekblue",
    title: "爬虫探针与核心可用性巡查",
    items: [
      "核验 HTTP 200 占比、首页与产品页 TTFB 与 5xx 告警",
      "观察 Googlebot / OAI-SearchBot / PerplexityBot 每日抓取走势",
      "校验 IndexNow 当日配额与新发布内容触达状态",
    ],
  },
  {
    key: "weekly",
    cadence: "每周",
    badgeColor: "cyan",
    title: "FAQ 飞轮审核与热点文章发布",
    items: [
      "审阅并批量上线基于买家询盘与核验规格起草的多语种 FAQ",
      "依据 0 抓取预警与 SEO 选题缺口发布 1–2 篇高转化专业文章",
      "清理全站死链、多语种 hreflang 回链与规范网址偏移",
    ],
  },
  {
    key: "monthly",
    cadence: "每月",
    badgeColor: "purple",
    title: "L1–L8 八层复测与内链拓扑体检",
    items: [
      "复盘 L1–L8 八层加权得分曲线与阻断项清零进度",
      "排查超过 3 跳的过深页面、孤岛页与水词锚文本占比",
      "核查询盘 ai_source 归因分布与高价值转化页面表现",
    ],
  },
  {
    key: "quarterly",
    cadence: "每季度",
    badgeColor: "gold",
    title: "生命周期晋级与爬虫策略复核",
    items: [
      "对照当前阶段红线与晋级标准，评估跨阶段升级时机",
      "复核 RULE-2026-001 / RULE-2026-007 爬虫分流策略与 llms.txt 边界",
      "更新停产 SKU 301 重定向映射与最新年度认证/案例事实源",
    ],
  },
];

/** 将外部子菜单键安全归一化为站点维护支柱支持的子菜单之一，并拦截非管理员访问运营提案队列。 */
function resolveMaintenanceSubTab(
  raw?: string,
  isAdmin = false
): MaintenanceHubMenuKey {
  if (raw === "self-operate") {
    return isAdmin ? "self-operate" : "mission-control";
  }
  if (raw === "copilot") return "mission-control";
  if (raw && VALID_MAINTENANCE_SUBTABS.has(raw as MaintenanceHubMenuKey)) {
    return raw as MaintenanceHubMenuKey;
  }
  if (raw === "fix" || raw === "audit" || raw === "review") return "seo-geo";
  if (raw === "maintain") return "flywheel";
  return "mission-control";
}

/** 渲染「站点维护」工作台：默认呈现 5 专家 AI 运营指挥塔并支持一屏下挂 7 大专项工作区，同时 100% 兼容独立子页直链。 */
export function SiteMaintenanceHubView({
  selectedSiteSlug,
  site,
  sites = [],
  session,
  activeSubTab,
  onSubTabChange,
  initialRoute,
  onSelectSite,
  topicPrefill,
  onConsumePrefill,
  onNavigate,
  onSiteChanged,
}: SiteMaintenanceHubViewProps) {
  const isAdmin = session.role === "admin";
  const activeMenu = resolveMaintenanceSubTab(activeSubTab, isAdmin);
  const menuMeta = MAINTENANCE_MENU_META[activeMenu];

  const [days, setDays] = useState<number>(30);
  const [demoChoice, setDemoChoice] = useState<boolean | null>(null);
  const [entryRange, setEntryRange] = useState<LifecycleRangePreset>("all");
  const [analyticsData, setAnalyticsData] =
    useState<SiteAnalyticsDashboardResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState<boolean>(
    activeMenu !== "mission-control"
  );
  const [analyticsError, setAnalyticsError] = useState<string>("");
  const demoMode = demoChoice ?? shouldPreviewSample(selectedSiteSlug, analyticsData);
  const [activeBoardModule, setActiveBoardModule] =
    useState<MaintenanceDrawerModule | null>(null);
  const [boardRoute, setBoardRoute] = useState<string>();
  const reqSeqRef = useRef(0);

  const visibleBoardModule: MaintenanceDrawerModule | null =
    activeBoardModule === "self-operate" && !isAdmin
      ? null
      : activeBoardModule;

  /** 拉取当前站点的数据看板、L1–L8 八层评测与网站结构拓扑统一快照。 */
  const loadAnalytics = useCallback(
    async (targetDays = days) => {
      if (!selectedSiteSlug) return;
      const seq = ++reqSeqRef.current;
      setAnalyticsLoading(true);
      setAnalyticsError("");
      try {
        const result = await fetchSiteAnalytics(selectedSiteSlug, targetDays);
        if (reqSeqRef.current !== seq) return;
        setAnalyticsData(result);
      } catch (err) {
        if (reqSeqRef.current !== seq) return;
        setAnalyticsError(
          err instanceof Error ? err.message : "加载站点维护数据失败"
        );
      } finally {
        if (reqSeqRef.current === seq) {
          setAnalyticsLoading(false);
        }
      }
    },
    [days, selectedSiteSlug]
  );

  useEffect(() => {
    setDemoChoice(null);
    setActiveBoardModule(null);
    setBoardRoute(undefined);
    setAnalyticsData(null);
    setAnalyticsError("");
  }, [selectedSiteSlug]);

  useEffect(() => {
    if (activeMenu !== "mission-control") setActiveBoardModule(null);
    if (activeMenu !== "analytics") setEntryRange("all");
  }, [activeMenu]);

  useEffect(() => {
    if (activeMenu === "mission-control") {
      return;
    }
    void loadAnalytics(days);
    return () => {
      reqSeqRef.current += 1;
    };
  }, [activeMenu, days, loadAnalytics, selectedSiteSlug]);

  useEffect(() => {
    if (
      activeMenu === "mission-control" &&
      (visibleBoardModule === "analytics" ||
        visibleBoardModule === "structure" ||
        visibleBoardModule === "seo-geo") &&
      !analyticsData &&
      !analyticsLoading &&
      !analyticsError
    ) {
      void loadAnalytics(days);
    }
  }, [
    activeMenu,
    analyticsData,
    analyticsError,
    analyticsLoading,
    days,
    loadAnalytics,
    visibleBoardModule,
  ]);

  /** 在指挥塔中央主画布中原地切换指定专项板块或返回总览（不触发路由跳转，保留非管理员权限边界）。 */
  const handleSelectBoardModule = useCallback(
    (moduleKey: MaintenanceDrawerModule | null) => {
      if (moduleKey === "self-operate" && !isAdmin) return;
      if (moduleKey !== "studio") setBoardRoute(undefined);
      setActiveBoardModule(moduleKey);
    },
    [isAdmin]
  );

  /** 切换站点维护子菜单并回传外层路由壳层，同步左侧多级菜单高亮与地址栏。 */
  const handleSwitchMaintenanceMenu = useCallback(
    (nextKey: string) => {
      const normalized = resolveMaintenanceSubTab(nextKey, isAdmin);
      onSubTabChange?.(normalized);
    },
    [isAdmin, onSubTabChange]
  );

  /** 接收指挥塔拉取回来的统一分析快照，避免同屏重复请求数据看板接口。 */
  const handleAnalyticsSynced = useCallback(
    (next: SiteAnalyticsDashboardResponse, hasOrders = false) => {
      setAnalyticsData(next);
      // 已有本人派单时优先恢复本站结果，保留用户主动切换到演示的选择。
      if (hasOrders) setDemoChoice(current => current ?? false);
      setAnalyticsLoading(false);
      setAnalyticsError("");
    },
    []
  );

  /** 同步探针或策略变更后的最新数据看板响应并触发外层站点汇总刷新。 */
  const handleDataUpdated = useCallback(
    (next: SiteAnalyticsDashboardResponse) => {
      setAnalyticsData(next);
      setAnalyticsError("");
      onSiteChanged?.();
    },
    [onSiteChanged]
  );

  /** 变更任一维护模块内容（改版、修复、发文、FAQ 发布）后同步刷新看板数据与站点计数。 */
  const handleMaintenanceMutated = useCallback(() => {
    void loadAnalytics(days);
    onSiteChanged?.();
  }, [days, loadAnalytics, onSiteChanged]);

  /** 渲染指定的 7 大专项维护模块，统一服务于独立路由页与指挥塔右侧主画布原地切换。 */
  const renderMaintenanceModule = (
    moduleKey: MaintenanceDrawerModule,
    embeddedInMissionControl: boolean,
    mode?: WallWorkspaceMode,
  ): React.ReactNode => {
    const switchTargetHandler = embeddedInMissionControl
      ? (target: MaintenanceDrawerModule) => handleSelectBoardModule(target)
      : handleSwitchMaintenanceMenu;

    if (moduleKey === "analytics") {
      if (mode === "inquiries") return <InquiriesView
        selectedSiteSlug={selectedSiteSlug} session={session} isAdmin={isAdmin}
        onNavigate={onNavigate} onSiteChanged={handleMaintenanceMutated} />;
      return (
        <SiteAnalyticsDashboardView
          key={`${selectedSiteSlug}-analytics`}
          initialRange={mode === "wall" ? periodPreset(30) : entryRange}
          demoMode={demoMode}
          onDemoChange={setDemoChoice}
          selectedSiteSlug={selectedSiteSlug}
          site={site}
          session={session}
          days={days}
          onDaysChange={setDays}
          data={analyticsData}
          loading={analyticsLoading}
          error={analyticsError}
          onReload={() => loadAnalytics(days)}
          onDataUpdated={handleDataUpdated}
          onNavigate={onNavigate}
          onSwitchMaintenanceTab={switchTargetHandler}
        />
      );
    }

    if (moduleKey === "studio") {
      if (!site) {
        return (
          <Card className="panel-card">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                sites.length > 0
                  ? "请先选择一个企业独立站，再进入长期对话与选区改版工作台。"
                  : isAdmin
                    ? "当前尚未创建企业独立站，请先在「建站与更新」中导入资料生成首个站点。"
                    : "当前账号尚未分配授权站点，请联系管理员为您开通站点权限。"
              }
            >
              <Space wrap>
                {sites.length > 0 && onSelectSite ? (
                  <Button
                    type="primary"
                    onClick={() => onSelectSite(sites[0].slug)}
                  >
                    打开 {sites[0].name}
                  </Button>
                ) : null}
                <Button
                  type={sites.length === 0 ? "primary" : "default"}
                  icon={isAdmin ? <PlusOutlined /> : undefined}
                  onClick={() => onNavigate?.("builder", { subTab: "sites" })}
                >
                  {isAdmin ? "前往新建与站点管理" : "查看站点列表"}
                </Button>
              </Space>
            </Empty>
          </Card>
        );
      }
      if (site.forge_candidate) {
        return isAdmin ? (
          <ForgeStudioView
            key={selectedSiteSlug}
            slug={selectedSiteSlug}
            onChanged={handleMaintenanceMutated}
          />
        ) : (
          <Card className="panel-card">
            <Empty description="源码候选由管理员进行改版与验收" />
          </Card>
        );
      }
      return (
        <DesignStudioView
          key={selectedSiteSlug}
          slug={selectedSiteSlug}
          fromWall={mode === "wall"}
          initialRoute={mode === "wall" ? boardRoute ?? initialRoute : initialRoute}
          onNavigate={onNavigate}
          onSiteChanged={handleMaintenanceMutated}
        />
      );
    }

    if (moduleKey === "seo-geo") {
      return (
        <SeoGeoOptimizationHubView
          key={`${selectedSiteSlug}-seogeo`}
          selectedSiteSlug={selectedSiteSlug}
          site={site}
          session={session}
          embeddedInMaintenance
          fromWall={mode === "wall"}
          eightLayerReport={analyticsData?.eightLayer ?? null}
          onRefreshEightLayer={() => loadAnalytics(days)}
          onNavigate={onNavigate}
          onSiteChanged={handleMaintenanceMutated}
        />
      );
    }

    if (moduleKey === "structure") {
      return (
        <SiteStructureOptimizationView
          key={`${selectedSiteSlug}-structure`}
          onEditPage={mode === "wall" && !site?.forge_candidate ? route => {
            setBoardRoute(route);
            handleSelectBoardModule("studio");
          } : undefined}
          fromWall={mode === "wall"}
          selectedSiteSlug={selectedSiteSlug}
          site={site}
          session={session}
          analyticsData={analyticsData}
          loading={analyticsLoading}
          error={analyticsError}
          onReload={() => loadAnalytics(days)}
          onNavigate={onNavigate}
          onSwitchMaintenanceTab={switchTargetHandler}
        />
      );
    }

    if (moduleKey === "articles") {
      return (
        <ArticlesStudioView
          key={`${selectedSiteSlug}-articles`}
          fromWall={mode === "wall"}
          selectedSiteSlug={selectedSiteSlug}
          site={site}
          session={session}
          initialTopic={topicPrefill}
          onTopicConsumed={onConsumePrefill}
          onNavigate={onNavigate}
          onSiteChanged={handleMaintenanceMutated}
        />
      );
    }

    if (moduleKey === "flywheel") {
      return (
        <div className="sf-maint-stack">
          <MaintenanceFlywheelView
            key={`${selectedSiteSlug}-flywheel`}
            liveCheck={mode === "wall" ? analyticsData?.dataSources.liveCheck : undefined}
            onRefreshLiveCheck={mode === "wall" ? () => void loadAnalytics(days) : undefined}
            selectedSiteSlug={selectedSiteSlug}
            session={session}
            isAdmin={isAdmin}
            onNavigate={onNavigate}
            onSiteChanged={handleMaintenanceMutated}
          />

          {/* 四周期维护日历（每日 / 每周 / 每月 / 每季度） */}
          <Card className="panel-card">
            <div className="sf-an-card-head">
              <div>
                <div className="sf-an-card-title">
                  <CalendarOutlined style={{ color: "#2563eb" }} />
                  <span>四周期长效站点维护日历（日 / 周 / 月 / 季）</span>
                </div>
                <div className="sf-an-card-sub">
                  围绕爬虫监控、FAQ 与文章增长、八层复测和生命周期晋级构建标准化长期运维节奏
                </div>
              </div>
            </div>
            <div className="sf-cycle-grid">
              {FOUR_CYCLE_MAINTENANCE_CALENDAR.map((cycle) => (
                <div key={cycle.key} className="sf-cycle-card">
                  <div className="sf-cycle-card-head">
                    <h4>{cycle.title}</h4>
                    <Tag
                      color={cycle.badgeColor}
                      style={{ marginInlineEnd: 0 }}
                    >
                      {cycle.cadence}
                    </Tag>
                  </div>
                  <ul>
                    {cycle.items.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Card>
        </div>
      );
    }

    if (moduleKey === "self-operate" && isAdmin) {
      return (
        <SelfOperateProposalsView
          key={`${selectedSiteSlug}-self-operate`}
          selectedSiteSlug={selectedSiteSlug}
          site={site}
          session={session}
          onNavigate={onNavigate}
          onSiteChanged={handleMaintenanceMutated}
        />
      );
    }

    return null;
  };

  const publishedArticlesCount = site?.published_articles_count ?? 0;
  const hasPendingCandidate = Boolean(site?.candidate_id || site?.forge_candidate);

  if (!selectedSiteSlug) {
    return (
      <Card className="panel-card">
        <Empty description="请先选择已授权的企业站点" />
      </Card>
    );
  }

  return (
    <div className="pillar-hub-view" style={{ minInlineSize: 0 }}>
      {activeMenu !== "mission-control" && activeMenu !== "analytics" ? (
        <div className="pillar-hub-header">
          <div className="pillar-hub-copy">
            <div className="pillar-hub-title-row">
              <span className="pillar-step-badge">站点维护</span>
              <h2>
                <span className="sf-menu-page-icon" aria-hidden="true">
                  {menuMeta.icon}
                </span>{" "}
                {menuMeta.title}
              </h2>
              {site ? (
                <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                  {site.name}
                </Tag>
              ) : null}
              {activeMenu === "studio" && hasPendingCandidate ? (
                <Tag color="warning" style={{ marginInlineEnd: 0 }}>
                  有待发布改版草稿
                </Tag>
              ) : null}
              {analyticsData ? (
                <span
                  className={`sf-stage-pill is-${analyticsData.lifecycle.stage}`}
                >
                  {analyticsData.lifecycle.label}
                </span>
              ) : null}
            </div>
            <p>{menuMeta.description}</p>
          </div>

          <Space size={8} wrap className="pillar-hub-meta">
            {activeMenu === "studio" &&
            isAdmin &&
            site &&
            !site.forge_candidate ? (
              <BlockForgePanel key={site.slug} slug={site.slug} />
            ) : null}
            {analyticsData ? (
              <Tag
                color={
                  analyticsData.eightLayer.weightedScore >= 85
                    ? "success"
                    : analyticsData.eightLayer.weightedScore >= 65
                      ? "warning"
                      : "error"
                }
                style={{ marginInlineEnd: 0 }}
              >
                八层加权 {analyticsData.eightLayer.weightedScore} 分（
                {analyticsData.eightLayer.grade} 级）
              </Tag>
            ) : null}
            <Tag style={{ marginInlineEnd: 0 }}>
              已发文章 {publishedArticlesCount} 篇
            </Tag>
          </Space>
        </div>
      ) : null}

      {activeMenu === "mission-control" ? (
        <SiteMissionControlView
          key={selectedSiteSlug}
          demoMode={demoMode}
          onDemoChange={setDemoChoice}
          onOpenAnalytics={(period) => {
            setEntryRange(periodPreset(period));
            handleSwitchMaintenanceMenu("analytics");
          }}
          selectedSiteSlug={selectedSiteSlug}
          site={site}
          session={session}
          days={days}
          onDaysChange={setDays}
          activeModule={visibleBoardModule}
          onSelectModule={handleSelectBoardModule}
          renderWorkspacePanel={(modKey, mode) => renderMaintenanceModule(modKey, true, mode)}
          panelToolbarExtra={
            visibleBoardModule === "studio" &&
            isAdmin &&
            site &&
            !site.forge_candidate ? (
              <BlockForgePanel key={site.slug} slug={site.slug} />
            ) : null
          }
          onAnalyticsSynced={handleAnalyticsSynced}
          onSiteChanged={onSiteChanged}
        />
      ) : (
        renderMaintenanceModule(activeMenu, false)
      )}
    </div>
  );
}
