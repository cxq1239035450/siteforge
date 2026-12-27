"use client";

import React, { useCallback, useMemo } from "react";
import { Badge, Button, Card, Empty, Space, Tabs, Tag } from "antd";
import type { TabsProps } from "antd";
import {
  BgColorsOutlined,
  GlobalOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import type { SessionProfile, TenantSiteItem } from "@siteforge/contracts";
import type { AdminNavigateOptions } from "../SiteForgeAdminApp";
import { DesignStudioView } from "./DesignStudioView";
import { SitesAndBuilderView } from "./SitesAndBuilderView";
import { BlockForgePanel } from "./BlockForgePanel";
import { ForgeStudioView } from "./ForgeStudioView";

type BuilderSubTab = "studio" | "sites";

export interface BuilderHubViewProps {
  selectedSiteSlug: string;
  site?: TenantSiteItem;
  session: SessionProfile;
  sites: TenantSiteItem[];
  activeSubTab?: string;
  onSubTabChange?: (sub: string) => void;
  initialRoute?: string;
  onSelectSite?: (slug: string) => void;
  onSitesChanged?: () => void;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}

/** 结合外部显式页签与站点发布状态解析默认子页签：已存在且已上线站点默认进入长期改版设计台。 */
function resolveBuilderSubTab(
  raw: string | undefined,
  site: TenantSiteItem | undefined
): BuilderSubTab {
  if (raw === "studio" || raw === "sites") return raw;
  if (site?.forge_candidate || (site && site.published !== false && site.status !== "draft")) {
    return "studio";
  }
  return "sites";
}

/** 渲染支柱二「建站与更新」统一工作台：将长期对话选区改版与新建/站点管理收口于同一入口。 */
export function BuilderHubView({
  selectedSiteSlug,
  site,
  session,
  sites,
  activeSubTab,
  onSubTabChange,
  initialRoute,
  onSelectSite,
  onSitesChanged,
  onNavigate,
}: BuilderHubViewProps) {
  const isAdmin = session.role === "admin";
  const resolvedTab = resolveBuilderSubTab(activeSubTab, site);
  const hasPendingCandidate = Boolean(site?.candidate_id || site?.forge_candidate);

  /** 响应建站与更新子页签切换并回传外层壳层同步地址栏。 */
  const handleTabChange = useCallback(
    (nextKey: string) => {
      const nextTab: BuilderSubTab = nextKey === "sites" ? "sites" : "studio";
      onSubTabChange?.(nextTab);
    },
    [onSubTabChange]
  );

  /** 转发未改动组件 SitesAndBuilderView 的站点变更刷新回调。 */
  const handleSitesChanged = useCallback(() => {
    onSitesChanged?.();
  }, [onSitesChanged]);

  /** 转发未改动组件 SitesAndBuilderView 的跨模块导航回调。 */
  const handleLegacyNavigate = useCallback(
    (menuKey: string) => {
      onNavigate?.(menuKey);
    },
    [onNavigate]
  );

  const tabItems: TabsProps["items"] = useMemo(
    () => [
      {
        key: "studio",
        label: (
          <span className="pillar-tab-label">
            <BgColorsOutlined />
            <span>长期对话与选区改版</span>
            {hasPendingCandidate ? (
              <Badge dot color="#f59e0b" offset={[2, -1]} />
            ) : null}
          </span>
        ),
        children:
          resolvedTab === "studio" ? (
            site && selectedSiteSlug ? (
              site.forge_candidate ? (isAdmin
                ? <ForgeStudioView key={selectedSiteSlug} slug={selectedSiteSlug} onChanged={onSitesChanged} />
                : <Card className="panel-card"><Empty description="源码候选由管理员进行改版与验收" /></Card>) : <DesignStudioView
                key={selectedSiteSlug}
                slug={selectedSiteSlug}
                initialRoute={initialRoute}
                onNavigate={onNavigate}
                onSiteChanged={onSitesChanged}
              />
            ) : (
              <Card className="panel-card">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    sites.length > 0
                      ? "请先选择一个企业独立站，再进入长期对话与选区改版工作台。"
                      : isAdmin
                        ? "当前尚未创建企业独立站，请先在「新建与站点管理」中导入资料生成首个站点。"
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
                      onClick={() => handleTabChange("sites")}
                    >
                      {isAdmin ? "前往新建与站点管理" : "查看站点列表"}
                    </Button>
                  </Space>
                </Empty>
              </Card>
            )
          ) : null,
      },
      {
        key: "sites",
        label: (
          <span className="pillar-tab-label">
            <GlobalOutlined />
            <span>新建与站点管理</span>
            <span className="pillar-tab-count">{sites.length}</span>
          </span>
        ),
        children:
          resolvedTab === "sites" ? (
            <SitesAndBuilderView
              session={session}
              onSiteChanged={handleSitesChanged}
              onNavigate={handleLegacyNavigate}
            />
          ) : null,
      },
    ],
    [
      handleLegacyNavigate,
      handleSitesChanged,
      handleTabChange,
      hasPendingCandidate,
      initialRoute,
      isAdmin,
      onNavigate,
      onSelectSite,
      onSitesChanged,
      resolvedTab,
      selectedSiteSlug,
      session,
      site,
      sites,
    ]
  );

  return (
    <div className="pillar-hub-view">
      <div className="pillar-hub-header">
        <div className="pillar-hub-copy">
          <div className="pillar-hub-title-row">
            <span className="pillar-step-badge">支柱 2</span>
            <h2>建站与更新</h2>
            {hasPendingCandidate ? (
              <Tag color="warning" style={{ marginInlineEnd: 0 }}>
                有待发布改版草稿
              </Tag>
            ) : null}
          </div>
          <p>
            已上线站点可随时通过对话和画布选区持续微调页面并预览发布；需要新开独立站、管理多站版本或导出交付包时可切换至「新建与站点管理」。
          </p>
        </div>

        <Space size={8} wrap className="pillar-hub-meta">
          <Tag style={{ marginInlineEnd: 0 }}>共 {sites.length} 个站点</Tag>
          {isAdmin && site && !site.forge_candidate && <BlockForgePanel key={site.slug} slug={site.slug} />}
          {site ? (
            <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
              当前：{site.name}
            </Tag>
          ) : null}
        </Space>
      </div>

      <Tabs
        className="pillar-hub-tabs"
        activeKey={resolvedTab}
        onChange={handleTabChange}
        items={tabItems}
      />
    </div>
  );
}
