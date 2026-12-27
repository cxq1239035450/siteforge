"use client";

import React, { useMemo, useState } from "react";
import { Button, Card, Result, Segmented, Space, Tabs, Tag } from "antd";
import type { TabsProps } from "antd";
import {
  ApartmentOutlined,
  ProfileOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import type { SessionProfile, TenantSiteItem } from "@siteforge/contracts";
import type { AdminNavigateOptions } from "../SiteForgeAdminApp";
import { AccountsView } from "./AccountsView";
import { TaskCenterView } from "./TaskCenterView";
import { AgentArchitectureView } from "./AgentArchitectureView";

type SystemSubTab = "accounts" | "tasks" | "agents";

export interface SystemSettingsViewProps {
  selectedSiteSlug: string;
  session: SessionProfile;
  sites: TenantSiteItem[];
  activeSubTab?: string;
  onSubTabChange?: (sub: string) => void;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}

/** 将外部传入的页签参数归一化为系统设置支持的子页签键。 */
function resolveSystemSubTab(raw?: string): SystemSubTab {
  if (raw === "tasks" || raw === "agents") return raw;
  return "accounts";
}

/** 渲染仅限超级管理员访问的底部「系统设置」工作台：收口账号权限、任务服务状态与 Agent 架构。 */
export function SystemSettingsView({
  selectedSiteSlug,
  session,
  sites,
  activeSubTab,
  onSubTabChange,
  onNavigate,
}: SystemSettingsViewProps) {
  const isAdmin = session.role === "admin";
  const resolvedTab = resolveSystemSubTab(activeSubTab);
  const [taskScope, setTaskScope] = useState<"site" | "platform">("site");

  const currentSite = useMemo(
    () => sites.find((item) => item.slug === selectedSiteSlug) ?? null,
    [selectedSiteSlug, sites]
  );

  const effectivePlatformScope = taskScope === "platform" || !currentSite;
  const taskSlug = effectivePlatformScope ? "@platform" : currentSite.slug;

  /** 响应系统设置内部页签切换并通知外层壳层同步地址栏。 */
  const handleTabChange = (nextKey: string) => {
    onSubTabChange?.(resolveSystemSubTab(nextKey));
  };

  /** 转发未改动组件 AgentArchitectureView 的跨模块导航回调。 */
  const handleAgentNavigate = (menuKey: string) => {
    onNavigate?.(menuKey);
  };

  if (!isAdmin) {
    return (
      <Card className="panel-card">
        <Result
          status="403"
          title="仅超级管理员可访问系统设置"
          subTitle="当前账号属于租户运营角色，如需调整站点授权或查看全局任务与服务状态，请联系系统管理员。"
          extra={
            <Button type="primary" onClick={() => onNavigate?.("dashboard")}>
              返回工作台
            </Button>
          }
        />
      </Card>
    );
  }

  const tabItems: TabsProps["items"] = [
    {
      key: "accounts",
      label: (
        <span className="pillar-tab-label">
          <TeamOutlined />
          <span>账号与权限</span>
        </span>
      ),
      children:
        resolvedTab === "accounts" ? <AccountsView session={session} /> : null,
    },
    {
      key: "tasks",
      label: (
        <span className="pillar-tab-label">
          <ProfileOutlined />
          <span>任务与服务状态</span>
        </span>
      ),
      children:
        resolvedTab === "tasks" ? (
          <div>
            <div className="system-task-scope-bar">
              <Space size={10} wrap>
                <span className="muted-text" style={{ fontSize: 13 }}>
                  查看范围：
                </span>
                <Segmented
                  aria-label="任务范围"
                  options={[
                    {
                      label: currentSite
                        ? `当前站点（${currentSite.name}）`
                        : "当前站点（未选择）",
                      value: "site",
                      disabled: !currentSite,
                    },
                    { label: "平台公共采集", value: "platform" },
                  ]}
                  value={effectivePlatformScope ? "platform" : "site"}
                  onChange={(value) =>
                    setTaskScope(value === "platform" ? "platform" : "site")
                  }
                />
              </Space>
              <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                {effectivePlatformScope
                  ? "范围：平台公共配额与全局抓取"
                  : `站点标识：${currentSite?.slug}`}
              </Tag>
            </div>
            <TaskCenterView
              key={taskSlug}
              slug={taskSlug}
              isAdmin
              onNavigate={onNavigate}
            />
          </div>
        ) : null,
    },
    {
      key: "agents",
      label: (
        <span className="pillar-tab-label">
          <ApartmentOutlined />
          <span>Agent 架构</span>
        </span>
      ),
      children:
        resolvedTab === "agents" ? (
          <AgentArchitectureView
            session={session}
            onNavigate={handleAgentNavigate}
          />
        ) : null,
    },
  ];

  return (
    <div className="pillar-hub-view">
      <div className="pillar-hub-header">
        <div className="pillar-hub-copy">
          <div className="pillar-hub-title-row">
            <span className="pillar-step-badge is-system">
              <SafetyCertificateOutlined /> 平台管理
            </span>
            <h2>系统设置</h2>
          </div>
          <p>
            仅超级管理员可见：集中管理租户账号与站点授权、排查异步任务与外部服务连通性，并查看多 Agent 协同配置状态。
          </p>
        </div>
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
