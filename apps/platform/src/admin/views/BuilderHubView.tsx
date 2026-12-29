"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Popconfirm,
  Space,
  Tabs,
  Tag,
  Typography,
  message,
} from "antd";
import {
  AppstoreOutlined,
  BgColorsOutlined,
  FileSearchOutlined,
  GlobalOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import type {
  BuildReadiness,
  SessionProfile,
  TenantSiteItem,
} from "@siteforge/contracts";
import { fetchSiteReadiness, rebuildSiteFromProfile } from "../api";
import type { AdminNavigateOptions } from "../SiteForgeAdminApp";
import {
  BuildReadinessPanel,
  READINESS_STATUS_META,
  SitesAndBuilderView,
  resolveReadinessSupplementItems,
} from "./SitesAndBuilderView";
import { ModuleLibraryView } from "./modular/ModuleLibraryView";
import { B2B_LIBRARY_TOTAL_COUNT } from "./modular/B2bComponentTemplates";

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

/** 渲染支柱二「建站与更新」工作台：专注新建独立站、建站前就绪度核验、多站版本管理与导出（长期对话与选区改版已收口至「站点维护」）。 */
export function BuilderHubView({
  selectedSiteSlug,
  site,
  session,
  sites,
  activeSubTab,
  onSubTabChange,
  onSitesChanged,
  onNavigate,
}: BuilderHubViewProps) {
  const isAdmin = session.role === "admin";
  const currentTab = activeSubTab === "modules" ? "modules" : "sites";
  const hasPendingCandidate = Boolean(site?.candidate_id || site?.forge_candidate);
  const [readiness, setReadiness] = useState<BuildReadiness | null>(null);
  const [readinessLoading, setReadinessLoading] = useState(false);
  const [readinessError, setReadinessError] = useState("");
  const [readinessExpanded, setReadinessExpanded] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();

  /** 拉取当前选中站点的建站前就绪度评估与结构化补料清单。 */
  const loadReadiness = useCallback(async (slug: string) => {
    if (!slug) {
      setReadiness(null);
      setReadinessError("");
      return;
    }
    setReadinessLoading(true);
    setReadinessError("");
    try {
      const next = await fetchSiteReadiness(slug);
      setReadiness(next);
      if (next.status === "not-ready") {
        setReadinessExpanded(true);
      }
    } catch (err) {
      setReadiness(null);
      setReadinessError(
        err instanceof Error ? err.message : "读取建站就绪度失败"
      );
    } finally {
      setReadinessLoading(false);
    }
  }, []);

  useEffect(() => {
    setReadinessExpanded(false);
    void loadReadiness(selectedSiteSlug);
  }, [loadReadiness, selectedSiteSlug]);

  /** 触发当前选中站点重建；当就绪度为 not-ready 时锁定为仅预览模式。 */
  const handleQuickRebuild = useCallback(async () => {
    if (!site || !selectedSiteSlug) return;
    setRebuilding(true);
    try {
      const res = await rebuildSiteFromProfile(selectedSiteSlug);
      if ("task" in res) {
        messageApi.success(
          readiness?.status === "not-ready"
            ? "已以仅预览模式提交重建任务（正式发布已锁定）"
            : "已提交重新构建任务"
        );
      } else {
        messageApi.success(
          readiness?.status === "not-ready"
            ? `已生成仅预览候选（质量分 ${res.quality.total_score}），补齐阻断项后方可发布`
            : `新候选已生成（质量分 ${res.quality.total_score}）`
        );
      }
      onSitesChanged?.();
      await loadReadiness(selectedSiteSlug);
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "重建候选失败");
    } finally {
      setRebuilding(false);
    }
  }, [loadReadiness, messageApi, onSitesChanged, readiness?.status, selectedSiteSlug, site]);

  /** 转发未改动组件 SitesAndBuilderView 的站点变更刷新回调。 */
  const handleSitesChanged = useCallback(() => {
    onSitesChanged?.();
    if (selectedSiteSlug) {
      void loadReadiness(selectedSiteSlug);
    }
  }, [loadReadiness, onSitesChanged, selectedSiteSlug]);

  /** 转发未改动组件 SitesAndBuilderView 的跨模块导航回调。 */
  const handleLegacyNavigate = useCallback(
    (menuKey: string) => {
      onNavigate?.(menuKey);
    },
    [onNavigate]
  );

  const readinessMeta = readiness ? READINESS_STATUS_META[readiness.status] : null;
  const supplementItems = readiness ? resolveReadinessSupplementItems(readiness) : [];
  const isNotReady = readiness?.status === "not-ready";
  const rebuildLockedNoPreview = Boolean(isNotReady && !readiness?.can_preview);

  return (
    <div className="pillar-hub-view">
      {contextHolder}
      <div className="pillar-hub-header">
        <div className="pillar-hub-copy">
          <div className="pillar-hub-title-row">
            <span className="pillar-step-badge">支柱 2</span>
            <h2>{currentTab === "modules" ? "B2B 独立站组件与模块模板库" : "新建与站点管理"}</h2>
            {hasPendingCandidate ? (
              <Tag color="warning" style={{ marginInlineEnd: 0 }}>
                有待发布改版草稿
              </Tag>
            ) : null}
          </div>
          <p>
            {currentTab === "modules"
              ? "完整收录构成 B2B 独立站的全部 120 款组件、动效与模块模板：20 款首屏 Banner 与轮播图、10 款顶栏与导航栏、6 款多语言与币种切换、40 款咨询球与细节小组件、20 款 Motion 与纯 CSS 动效（按需引入与异步懒加载）、5 款页脚架构与 19 类全站积木；支持双视口实时交互演示与复制标准 JSON 配置。"
              : "导入企业资料按最新就绪度与多 Agent 流程新建独立站、管理多站版本与导出独立仓库；已建站点的日常对话微调与选区改版请前往左侧「站点维护 → 长期对话与选区改版」。"}
          </p>
        </div>

        <Space size={8} wrap className="pillar-hub-meta">
          <Tag style={{ marginInlineEnd: 0 }}>共 {sites.length} 个站点</Tag>
          {site ? (
            <Button
              size="small"
              icon={<BgColorsOutlined />}
              onClick={() =>
                onNavigate?.("maintenance", {
                  siteSlug: site.slug,
                  subTab: "studio",
                })
              }
            >
              前往长期对话与选区改版
            </Button>
          ) : null}
        </Space>
      </div>

      <Tabs
        className="pillar-hub-tabs"
        activeKey={currentTab}
        onChange={(key) => onSubTabChange?.(key)}
        items={[
          {
            key: "sites",
            label: (
              <span className="pillar-tab-label">
                <GlobalOutlined />
                <span>新建与站点管理</span>
                <span className="pillar-tab-count">{sites.length}</span>
              </span>
            ),
            children: (
              <>
                {site && selectedSiteSlug ? (
                  <Card
                    size="small"
                    className="panel-card"
                    style={{ marginBottom: 12 }}
                    styles={{ body: { paddingBlock: 10 } }}
                  >
                    <Space direction="vertical" size={10} style={{ width: "100%" }}>
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <Space size={8} wrap>
                          <FileSearchOutlined style={{ color: "#2563eb" }} />
                          <Typography.Text strong>建站就绪度面板</Typography.Text>
                          {readinessMeta ? (
                            <Tag color={readinessMeta.tagColor} style={{ marginInlineEnd: 0 }}>
                              {readinessMeta.label}
                            </Tag>
                          ) : readinessLoading ? (
                            <Tag color="processing" style={{ marginInlineEnd: 0 }}>
                              检查中…
                            </Tag>
                          ) : null}
                          {isNotReady ? (
                            <Tag color="error" style={{ marginInlineEnd: 0 }}>
                              正式发布已锁定 · 仅预览构建
                            </Tag>
                          ) : null}
                          {readiness ? (
                            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                              {readiness.summary}
                            </Typography.Text>
                          ) : null}
                        </Space>

                        <Space size={8} wrap>
                          <Button
                            size="small"
                            onClick={() => setReadinessExpanded((v) => !v)}
                          >
                            {readinessExpanded
                              ? "收起补料清单"
                              : `补料清单 (${supplementItems.length})`}
                          </Button>
                          <Button
                            size="small"
                            icon={<ReloadOutlined />}
                            loading={readinessLoading}
                            onClick={() => void loadReadiness(selectedSiteSlug)}
                          >
                            刷新就绪度
                          </Button>
                          {isAdmin && !site.forge_candidate ? (
                            <Popconfirm
                              title={
                                isNotReady
                                  ? "当前为仅预览模式，确认生成预览候选？"
                                  : "确认按当前资料重新构建候选？"
                              }
                              description={
                                isNotReady
                                  ? "当前站点存在零产品或零联系方式阻断项，正式发布模式已锁定，仅允许生成预览候选。"
                                  : readiness?.status === "ready-with-downgrade"
                                    ? "将按降级规则构建独立候选（缺失证书/案例/规格自动跳过或降级），正式站保持不变。"
                                    : "将按核验资料生成最新可发布候选，经浏览器复验并审批后上线。"
                              }
                              okText={isNotReady ? "仅预览重建" : "开始构建"}
                              cancelText="取消"
                              disabled={
                                rebuilding || readinessLoading || rebuildLockedNoPreview
                              }
                              onConfirm={() => void handleQuickRebuild()}
                            >
                              <Button
                                type={isNotReady ? "default" : "primary"}
                                danger={Boolean(isNotReady)}
                                size="small"
                                icon={<ThunderboltOutlined />}
                                loading={rebuilding}
                                disabled={readinessLoading || rebuildLockedNoPreview}
                              >
                                {rebuildLockedNoPreview
                                  ? "补齐产品后可预览"
                                  : isNotReady
                                    ? "仅预览重建（锁定）"
                                    : readiness?.status === "ready-with-downgrade"
                                      ? "降级重建候选"
                                      : "重新构建候选"}
                              </Button>
                            </Popconfirm>
                          ) : null}
                        </Space>
                      </div>

                      {readinessError ? (
                        <Alert type="error" showIcon message={readinessError} />
                      ) : null}

                      {readinessExpanded ? (
                        <BuildReadinessPanel
                          title={`补料清单与降级策略 · ${site.name}`}
                          readiness={readiness}
                          loading={readinessLoading}
                          error={readinessError}
                          onRefresh={() => void loadReadiness(selectedSiteSlug)}
                        />
                      ) : null}
                    </Space>
                  </Card>
                ) : null}

                <SitesAndBuilderView
                  session={session}
                  onSiteChanged={handleSitesChanged}
                  onNavigate={handleLegacyNavigate}
                />
              </>
            ),
          },
          {
            key: "modules",
            label: (
              <span className="pillar-tab-label">
                <AppstoreOutlined />
                <span>B2B 组件与模块模板库</span>
                <span className="pillar-tab-count">{B2B_LIBRARY_TOTAL_COUNT}</span>
              </span>
            ),
            children: (
              <ModuleLibraryView
                selectedSiteSlug={selectedSiteSlug}
                site={site}
                onNavigate={onNavigate}
              />
            ),
          },
        ]}
      />
    </div>
  );
}
