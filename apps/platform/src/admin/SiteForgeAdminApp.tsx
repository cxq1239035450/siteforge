"use client";

import React, { useEffect, useState } from "react";
import {
  Avatar,
  Breadcrumb,
  Button,
  Dropdown,
  Menu,
  Segmented,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
} from "antd";
import type { MenuProps } from "antd";
import {
  ApartmentOutlined,
  AppstoreOutlined,
  BgColorsOutlined,
  DashboardOutlined,
  DownOutlined,
  ExportOutlined,
  FileSearchOutlined,
  FormOutlined,
  GlobalOutlined,
  IdcardOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  ProfileOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  ShoppingOutlined,
  SyncOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { SitePreview } from "./views/BuildControls";
import type { SessionProfile, TenantSiteItem } from "@siteforge/contracts";
import "./admin.css";
import { AdminThemeProvider } from "./AdminThemeProvider";
import {
  fetchCurrentSession,
  fetchSites,
  getSelectedSiteSlug,
  getStoredToken,
  logoutAdmin,
  setSelectedSiteSlug,
} from "./api";
import { LoginView } from "./views/LoginView";
import { DashboardView } from "./views/DashboardView";
import { SitesAndBuilderView } from "./views/SitesAndBuilderView";
import { TemplateSitesView } from "./views/TemplateSitesView";
import { AgentArchitectureView } from "./views/AgentArchitectureView";
import { ProductsDossierView } from "./views/ProductsDossierView";
import { InquiriesView } from "./views/InquiriesView";
import { SeoGeoAuditView } from "./views/SeoGeoAuditView";
import { MaintenanceFlywheelView } from "./views/MaintenanceFlywheelView";
import { ReviewView } from "./views/ReviewView";
import { TaskCenterView } from "./views/TaskCenterView";
import { AccountsView } from "./views/AccountsView";
import { EnterpriseProfileView } from "./views/EnterpriseProfileView";
import { DesignStudioView } from "./views/DesignStudioView";
import { MaterialIntakeDock } from "./views/MaterialIntakeDock";

const PAGE_LABELS: Record<string, string> = {
  dashboard: "管理总览",
  sites: "站点与建站工坊",
  templates: "模板站",
  agents: "Agent 架构",
  products: "产品与事实档案",
  inquiries: "精确询盘",
  "seo-geo": "SEO & GEO 审计",
  maintain: "自动化运维飞轮",
  review: "智能复核",
  tasks: "任务中心",
  accounts: "租户账号管理",
  profile: "企业画像",
  studio: "可视化设计台",
};

const SITE_WORKSPACE_KEYS = new Set([
  "profile",
  "studio",
  "products",
  "inquiries",
  "seo-geo",
  "maintain",
  "review",
  "tasks",
]);

/** 渲染遵循多租户隔离规范的通透浅色企业 SaaS 控制台壳层、分区侧栏与站点工作区上下文条。 */
export function SiteForgeAdminApp() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<SessionProfile | null>(null);
  const [activeKey, setActiveKey] = useState("dashboard");
  const [collapsed, setCollapsed] = useState(false);
  const [sites, setSites] = useState<TenantSiteItem[]>([]);
  const [selectedSite, setSelectedSite] = useState("");
  const [platformTasks, setPlatformTasks] = useState(false);
  const [pendingTemplateUrl, setPendingTemplateUrl] = useState("");

  /** 刷新当前账号可见的授权站点选择器数据。 */
  const refreshAuthorizedSites = async () => {
    try {
      const list = await fetchSites();
      setSites(list);
      if (list.length > 0) {
        const current = getSelectedSiteSlug();
        const valid = list.some((s) => s.slug === current)
          ? current
          : list[0].slug;
        setSelectedSiteSlug(valid);
        setSelectedSite(valid);
      } else {
        setSelectedSiteSlug("");
        setSelectedSite("");
      }
    } catch {
      // handled by individual views
    }
  };

  /** 同步全局当前选中的站点标识。 */
  const handleSiteSwitch = (slug: string) => {
    setSelectedSiteSlug(slug);
    setSelectedSite(slug);
  };

  useEffect(() => {
    const media = window.matchMedia("(max-width: 768px)");
    setCollapsed(media.matches);
    /** 响应视口尺寸变化以在小屏下自动收起侧栏。 */
    const handleViewport = (event: MediaQueryListEvent) =>
      setCollapsed(event.matches);
    media.addEventListener("change", handleViewport);

    /** 响应子页面切换选中站点的自定义事件。 */
    const handleSiteSync = () => {
      setSelectedSite(getSelectedSiteSlug());
      setPlatformTasks(false);
    };
    window.addEventListener("siteforge-selected-site-changed", handleSiteSync);
    /** 会话失效时立即卸载当前工作区，停止轮询并清除站点数据。 */
    const handleSessionEnd = () => {
      setSession(null);
      setSites([]);
      setSelectedSite("");
    };
    window.addEventListener("siteforge-session-ended", handleSessionEnd);

    const existingToken = getStoredToken();
    if (!existingToken) {
      setBooting(false);
    } else {
      fetchCurrentSession()
        .then((profile) => {
          setSession(profile);
          return refreshAuthorizedSites();
        })
        .catch(() => setSession(null))
        .finally(() => setBooting(false));
    }

    return () => {
      media.removeEventListener("change", handleViewport);
      window.removeEventListener("siteforge-session-ended", handleSessionEnd);
      window.removeEventListener(
        "siteforge-selected-site-changed",
        handleSiteSync
      );
    };
  }, []);

  if (booting) {
    return (
      <AdminThemeProvider>
        <div
          style={{
            minBlockSize: "100dvh",
            display: "grid",
            placeItems: "center",
            background: "#f8fafc",
          }}
        >
          <Spin size="large" />
        </div>
      </AdminThemeProvider>
    );
  }

  if (!session) {
    return (
      <AdminThemeProvider>
        <LoginView
          onSuccess={(result) => {
            setSession(result.profile);
            setActiveKey("dashboard");
            void refreshAuthorizedSites();
          }}
        />
      </AdminThemeProvider>
    );
  }

  const isAdmin = session.role === "admin";
  const isSiteWorkspace = SITE_WORKSPACE_KEYS.has(activeKey);
  const currentSiteObj = sites.find((s) => s.slug === selectedSite) ?? null;
  const publicScope = isAdmin && activeKey === "tasks" && (platformTasks || !currentSiteObj);
  const taskSlug = publicScope ? "@platform" : currentSiteObj?.slug;
  const initials = (session.display_name || session.username || "SF")
    .trim()
    .slice(0, 2)
    .toUpperCase();

  const platformChildren: NonNullable<MenuProps["items"]> = [
    {
      key: "dashboard",
      icon: <DashboardOutlined />,
      label: isAdmin ? "管理总览" : "网站概览",
    },
    {
      key: "sites",
      icon: <GlobalOutlined />,
      label: isAdmin ? "站点与建站工坊" : "我的网站",
    },
    {
      key: "templates",
      icon: <AppstoreOutlined />,
      label: "模板站",
    },
    {
      key: "agents",
      icon: <ApartmentOutlined />,
      label: "Agent 架构",
    },
    ...(isAdmin
      ? [
          {
            key: "accounts",
            icon: <TeamOutlined />,
            label: "租户账号管理",
          },
        ]
      : []),
  ];

  const workspaceChildren: NonNullable<MenuProps["items"]> = [
    { key: "profile", icon: <IdcardOutlined />, label: "企业画像" },
    { key: "studio", icon: <BgColorsOutlined />, label: "可视化设计台" },
    {
      key: "products",
      icon: <ShoppingOutlined />,
      label: "产品与事实档案",
    },
    {
      key: "inquiries",
      icon: <FormOutlined />,
      label: "精确询盘",
    },
    {
      key: "seo-geo",
      icon: <FileSearchOutlined />,
      label: "SEO & GEO 审计",
    },
    {
      key: "maintain",
      icon: <SyncOutlined />,
      label: "自动化运维飞轮",
    },
    { key: "review", icon: <RobotOutlined />, label: "智能复核" },
    { key: "tasks", icon: <ProfileOutlined />, label: "任务中心" },
  ];

  const menuItems: MenuProps["items"] = collapsed
    ? [...platformChildren, { type: "divider" }, ...workspaceChildren]
    : [
        {
          type: "group",
          key: "grp-platform",
          label: isAdmin ? "平台与集群" : "总览与站点",
          children: platformChildren,
        },
        {
          type: "group",
          key: "grp-workspace",
          label: "单站运营工作区",
          children: workspaceChildren,
        },
      ];

  const accountMenuItems: MenuProps["items"] = [
    {
      key: "profile-info",
      label: (
        <div style={{ paddingBlock: 2 }}>
          <div style={{ fontWeight: 600, color: "#0f172a" }}>
            {session.display_name}
          </div>
          <div style={{ fontSize: 12, color: "#64748b" }}>
            @{session.username} · {isAdmin ? "系统超级管理员" : "租户授权账号"}
          </div>
        </div>
      ),
      disabled: true,
    },
    { type: "divider" },
    {
      key: "logout",
      danger: true,
      label: "退出当前会话",
      onClick: () => {
        void logoutAdmin().then(() => {
          setSession(null);
          setSites([]);
          setSelectedSite("");
        });
      },
    },
  ];

  const siteOptions = sites.map((s) => ({
    value: s.slug,
    label: `${s.name} (/${s.slug}/)`,
  }));

  return (
    <AdminThemeProvider>
      <div id="layoutPage">
        <aside className={`admin-sidebar ${collapsed ? "is-collapsed" : ""}`}>
          <div className="admin-brand">
            <div className="admin-brand-mark">SF</div>
            {!collapsed ? (
              <div className="admin-brand-copy">
                <div className="admin-brand-title-row">
                  <strong>SiteForge</strong>
                  <span className="admin-brand-badge">v2</span>
                </div>
                <span>Enterprise Site Factory</span>
              </div>
            ) : null}
            {!collapsed && <Button type="text" aria-label="关闭导航" icon={<MenuFoldOutlined />}
              className="admin-mobile-close" onClick={() => setCollapsed(true)} />}
          </div>

          {!collapsed && sites.length > 0 ? (
            <div className="admin-sidebar-site-box">
              <div className="admin-sidebar-site-label">
                <span>当前工作区站点</span>
                <span className="admin-sidebar-site-dot" title="已就绪" />
              </div>
              <Select
                size="small"
                style={{ width: "100%" }}
                value={selectedSite}
                onChange={handleSiteSwitch}
                options={siteOptions}
                popupMatchSelectWidth={false}
              />
            </div>
          ) : null}

          <div className="admin-sidebar-nav">
            <Menu
              mode="inline"
              theme="light"
              inlineCollapsed={collapsed}
              selectedKeys={[activeKey]}
              items={menuItems}
              onClick={({ key }) => {
                setActiveKey(key);
                if (key !== "tasks") setPlatformTasks(false);
                if (window.matchMedia("(max-width: 768px)").matches) setCollapsed(true);
              }}
            />
          </div>

          {!collapsed ? (
            <div className="admin-sidebar-footer">
              <span className="admin-sidebar-footer-dot" />
              <div className="admin-sidebar-footer-text">
                <strong>{isAdmin ? "全局管理工作台" : "租户隔离工作台"}</strong>
                <span>
                  {isAdmin
                    ? `已注册 ${sites.length} 个企业站点`
                    : `已授权 ${sites.length} 个企业站点`}
                </span>
              </div>
            </div>
          ) : null}
        </aside>
        {!collapsed && <button type="button" className="admin-mobile-scrim" aria-label="收起导航菜单" onClick={() => setCollapsed(true)} />}

        <div className="admin-shell">
          <header id="headerPage">
            <div className="header-leading">
              <Button
                type="text"
                className="collapse-button"
                aria-label={collapsed ? "展开侧边导航" : "收起侧边导航"}
                icon={
                  collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />
                }
                onClick={() => setCollapsed((v) => !v)}
              />
              <Breadcrumb
                items={[
                  {
                    title: publicScope ? "平台公共采集" : isSiteWorkspace
                      ? "单站运营工作区"
                      : isAdmin
                        ? "平台与集群"
                        : "总览与站点",
                  },
                  ...(isSiteWorkspace && !publicScope && currentSiteObj
                    ? [{ title: currentSiteObj.name }]
                    : []),
                  { title: PAGE_LABELS[activeKey] ?? "工作区" },
                ]}
              />
            </div>

            <div className="header-trailing">
              {sites.length > 0 && !isSiteWorkspace ? (
                <Select
                  size="middle"
                  style={{ minWidth: 200 }}
                  value={selectedSite}
                  onChange={handleSiteSwitch}
                  options={siteOptions}
                  popupMatchSelectWidth={false}
                />
              ) : null}

              {currentSiteObj && !isSiteWorkspace ? (
                <SitePreview site={currentSiteObj} />
              ) : null}

              <span
                className={`header-role-pill ${isAdmin ? "" : "is-tenant"}`}
              >
                <SafetyCertificateOutlined />
                {isAdmin ? "全局管理态" : "租户隔离态"}
              </span>

              <Dropdown
                menu={{ items: accountMenuItems }}
                placement="bottomRight"
                trigger={["click"]}
              >
                <Space className="account-entry" size={8}>
                  <Avatar size={26} className="account-avatar">
                    {initials}
                  </Avatar>
                  <span className="account-name">{session.display_name}</span>
                  <DownOutlined className="account-arrow" />
                </Space>
              </Dropdown>
            </div>
          </header>

          {isSiteWorkspace ? (
            <div className="site-context-bar" role="region" aria-label="当前工作区">
              <div className="site-context-main">
                {isAdmin && activeKey === "tasks" ? (
                  <Segmented
                    aria-label="任务范围"
                    options={[
                      { label: "本站", value: "site", disabled: !currentSiteObj },
                      { label: "平台公共采集", value: "platform" },
                    ]}
                    value={publicScope ? "platform" : "site"}
                    onChange={value => setPlatformTasks(value === "platform")}
                  />
                ) : <span className="site-context-eyebrow">
                  <GlobalOutlined /> 当前站点工作区
                </span>}
                {!publicScope && sites.length > 0 ? (
                  <Select
                    size="middle"
                    style={{ width: 230, maxWidth: "100%" }}
                    value={selectedSite}
                    onChange={handleSiteSwitch}
                    options={siteOptions}
                    popupMatchSelectWidth={false}
                  />
                ) : null}
                {!publicScope && currentSiteObj ? (
                  <div className="site-context-meta">
                    <span className="site-context-domain">
                      {currentSiteObj.domain}
                    </span>
                    <Space size={4} wrap>
                      {currentSiteObj.locales.map((loc) => (
                        <Tag
                          key={loc}
                          color={
                            loc === currentSiteObj.default_locale
                              ? "geekblue"
                              : undefined
                          }
                          style={{ marginInlineEnd: 0 }}
                        >
                          /{loc.toUpperCase()}
                        </Tag>
                      ))}
                    </Space>
                    <Tag
                      color={
                        currentSiteObj.geo_score >= 90 ? "success" : "processing"
                      }
                      style={{ marginInlineEnd: 0 }}
                    >
                      GEO {currentSiteObj.geo_score} 分
                    </Tag>
                  </div>
                ) : null}
              </div>

              {!publicScope && currentSiteObj ? (
                <div className="site-context-actions">
                  <SitePreview site={currentSiteObj} small />
                </div>
              ) : null}
            </div>
          ) : null}

          <main className="admin-content">
            {activeKey === "dashboard" ? (
              <DashboardView session={session} onNavigate={setActiveKey} />
            ) : null}
            {activeKey === "sites" ? (
              <SitesAndBuilderView
                session={session}
                onSiteChanged={() => void refreshAuthorizedSites()}
                onNavigate={setActiveKey}
                initialReferenceUrl={pendingTemplateUrl}
                onConsumeInitialReferenceUrl={() => setPendingTemplateUrl("")}
              />
            ) : null}
            {activeKey === "templates" ? (
              <TemplateSitesView
                session={session}
                onNavigate={setActiveKey}
                onUseTemplate={(url) => {
                  setPendingTemplateUrl(url);
                  setActiveKey("sites");
                }}
              />
            ) : null}
            {activeKey === "agents" ? (
              <AgentArchitectureView
                session={session}
                onNavigate={setActiveKey}
              />
            ) : null}
            {activeKey === "profile" ? (currentSiteObj ? (
              <EnterpriseProfileView
                key={selectedSite}
                slug={selectedSite}
                previewUrl={currentSiteObj.preview_url}
                onSiteChanged={() => void refreshAuthorizedSites()}
              />
            ) : <p>暂无可查看画像的授权站点</p>) : null}
            {activeKey === "studio" ? (currentSiteObj ? (
              <DesignStudioView
                key={selectedSite}
                slug={selectedSite}
                onNavigate={setActiveKey}
              />
            ) : <p>暂无可编辑设计的授权站点</p>) : null}
            {activeKey === "products" ? (
              <ProductsDossierView selectedSiteSlug={selectedSite} />
            ) : null}
            {activeKey === "inquiries" ? (
              <InquiriesView selectedSiteSlug={selectedSite} />
            ) : null}
            {activeKey === "seo-geo" ? (
              <SeoGeoAuditView
                session={session}
                selectedSiteSlug={selectedSite}
              />
            ) : null}
            {activeKey === "maintain" ? (
              <MaintenanceFlywheelView selectedSiteSlug={selectedSite} />
            ) : null}
            {activeKey === "review" ? (currentSiteObj ? (
              <ReviewView key={selectedSite} slug={selectedSite} isAdmin={isAdmin} onNavigate={setActiveKey} />
            ) : <p>暂无可复核的授权站点</p>) : null}
            {activeKey === "tasks" ? (taskSlug ? (
              <TaskCenterView key={taskSlug} slug={taskSlug} isAdmin={isAdmin} onNavigate={setActiveKey} />
            ) : <p>暂无可查看任务的授权站点</p>) : null}
            {activeKey === "accounts" && isAdmin ? <AccountsView /> : null}
          </main>
        </div>
        {isAdmin ? (
          <MaterialIntakeDock onNavigateToSites={() => setActiveKey("sites")} />
        ) : null}
      </div>
    </AdminThemeProvider>
  );
}
