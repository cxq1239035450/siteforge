"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Card,
  Dropdown,
  Empty,
  Form,
  Input,
  Menu,
  Modal,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
  message,
} from "antd";
import type { MenuProps } from "antd";
import {
  ApartmentOutlined,
  AppstoreOutlined,
  AuditOutlined,
  BarChartOutlined,
  BgColorsOutlined,
  DownOutlined,
  FileSearchOutlined,
  GlobalOutlined,
  HomeOutlined,
  IdcardOutlined,
  KeyOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  RadarChartOutlined,
  ReadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import type {
  ArticleLayout,
  ArticleOrigin,
  SessionProfile,
  TenantSiteItem,
} from "@siteforge/contracts";
import "./admin.css";
import { AdminThemeProvider } from "./AdminThemeProvider";
import {
  TOKEN_STORAGE_KEY,
  changeOwnPassword,
  fetchCurrentSession,
  fetchSites,
  getSelectedSiteSlug,
  getStoredToken,
  logoutAdmin,
  setSelectedSiteSlug,
} from "./api";
import { SitePreview } from "./views/BuildControls";
import { B2B_LIBRARY_TOTAL_COUNT } from "./views/modular/B2bComponentTemplates";
import { LoginView } from "./views/LoginView";
import { DashboardView } from "./views/DashboardView";
import { EnterpriseHubView } from "./views/EnterpriseHubView";
import { BuilderHubView } from "./views/BuilderHubView";
import { SiteMaintenanceHubView } from "./views/SiteMaintenanceHubView";
import { SystemSettingsView } from "./views/SystemSettingsView";
import { MaterialIntakeDock } from "./views/MaterialIntakeDock";

/** 跨模块跳转到文章中心时附带的 AI 选题预填信息。 */
export interface ArticleTopicPrefill {
  topic: string;
  angle?: string;
  category?: string;
  layout?: ArticleLayout;
  relatedProductSlugs?: string[];
  origin?: ArticleOrigin;
  originRef?: string;
}

/** 跨模块导航可选参数：支持目标站点、支柱子页签、设计台路由、产品 SKU 与文章选题预填。 */
export interface AdminNavigateOptions {
  siteSlug?: string;
  subTab?: string;
  route?: string;
  focusProductSku?: string;
  articleTopic?: ArticleTopicPrefill;
}

/** 控制台收口后的顶层主导航支柱键。 */
export type AdminPillarKey =
  | "dashboard"
  | "enterprise"
  | "builder"
  | "maintenance"
  | "system";

interface NormalizedAdminRoute {
  tab: AdminPillarKey;
  subTab?: string;
}

interface ChangePasswordFormValues {
  current_password: string;
  new_password: string;
  confirm_password: string;
}

interface ParsedAdminUrlState {
  rawTab: string;
  rawSub: string;
  site: string;
  route: string;
}

interface SitePublishMeta {
  label: string;
  color: "success" | "warning" | "default" | "error";
  dotClass: "is-online" | "is-warning" | "is-draft" | "is-error";
  tip: string;
}

const PAGE_LABELS: Record<AdminPillarKey, string> = {
  dashboard: "工作台",
  enterprise: "企业画像",
  builder: "建站与更新",
  maintenance: "站点维护",
  system: "系统设置",
};

const SUBTAB_LABELS: Record<string, string> = {
  profile: "企业档案与核验事实",
  products: "产品目录与实拍资产",
  inquiries: "客户询盘线索",
  "mission-control": "AI 运营看板",
  studio: "长期对话与选区改版",
  sites: "新建与站点管理",
  modules: "B2B 组件模板库",
  analytics: "站点数据看板",
  "seo-geo": "SEO/GEO 优化",
  structure: "网站结构优化",
  articles: "文章发布",
  flywheel: "巡检与 FAQ 飞轮",
  "self-operate": "运营提案队列",
  accounts: "账号与权限",
  tasks: "任务与服务状态",
  agents: "Agent 架构",
};

const VALID_SUBTABS: Record<AdminPillarKey, readonly string[]> = {
  dashboard: [],
  enterprise: ["profile", "products", "inquiries"],
  builder: ["sites", "modules"],
  maintenance: [
    "mission-control",
    "analytics",
    "studio",
    "seo-geo",
    "structure",
    "articles",
    "flywheel",
    "self-operate",
  ],
  system: ["accounts", "tasks", "agents"],
};

const DEFAULT_SUBTABS: Partial<Record<AdminPillarKey, string>> = {
  enterprise: "profile",
  builder: "sites",
  maintenance: "mission-control",
  system: "accounts",
};

const LEGACY_TAB_MAP: Record<
  string,
  { tab: AdminPillarKey; subTab?: string }
> = {
  profile: { tab: "enterprise", subTab: "profile" },
  products: { tab: "enterprise", subTab: "products" },
  inquiries: { tab: "enterprise", subTab: "inquiries" },
  sites: { tab: "builder", subTab: "sites" },
  modules: { tab: "builder", subTab: "modules" },
  "mission-control": { tab: "maintenance", subTab: "mission-control" },
  copilot: { tab: "maintenance", subTab: "mission-control" },
  studio: { tab: "maintenance", subTab: "studio" },
  "seo-loop": { tab: "maintenance", subTab: "seo-geo" },
  articles: { tab: "maintenance", subTab: "articles" },
  "seo-geo": { tab: "maintenance", subTab: "seo-geo" },
  maintain: { tab: "maintenance", subTab: "flywheel" },
  review: { tab: "maintenance", subTab: "seo-geo" },
  analytics: { tab: "maintenance", subTab: "analytics" },
  structure: { tab: "maintenance", subTab: "structure" },
  flywheel: { tab: "maintenance", subTab: "flywheel" },
  "self-operate": { tab: "maintenance", subTab: "self-operate" },
  accounts: { tab: "system", subTab: "accounts" },
  tasks: { tab: "system", subTab: "tasks" },
  agents: { tab: "system", subTab: "agents" },
};

const LEGACY_MAINTENANCE_SUBTAB_MAP: Record<string, string> = {
  "mission-control": "mission-control",
  copilot: "mission-control",
  fix: "seo-geo",
  audit: "seo-geo",
  review: "seo-geo",
  maintain: "flywheel",
};

const CANONICAL_PILLAR_KEYS = new Set<AdminPillarKey>([
  "dashboard",
  "enterprise",
  "builder",
  "maintenance",
  "system",
]);

const SITE_WORKSPACE_PILLARS = new Set<AdminPillarKey>([
  "enterprise",
  "builder",
  "maintenance",
]);

/** 判断键名是否为合法的收口后主导航支柱键。 */
function isCanonicalPillarKey(value: string): value is AdminPillarKey {
  return CANONICAL_PILLAR_KEYS.has(value as AdminPillarKey);
}

/** 统一兼容旧版 12 项扁平菜单键与新版 4 大支柱路由，并强制校验管理员系统设置权限边界。 */
export function normalizeAdminRoute(
  rawTab: string,
  rawSubTab?: string,
  isAdmin = false
): NormalizedAdminRoute {
  const trimmedTab = (rawTab || "").trim();
  const trimmedSub = (rawSubTab || "").trim();

  let baseTab = trimmedTab;
  let effectiveSub = trimmedSub;
  if (trimmedTab.includes("/")) {
    const [head, tail] = trimmedTab.split("/", 2);
    baseTab = head.trim();
    if (!effectiveSub && tail) {
      effectiveSub = tail.trim();
    }
  }

  let targetTab: AdminPillarKey = "dashboard";
  let candidateSub = effectiveSub;

  const legacyMatch = LEGACY_TAB_MAP[baseTab];
  if (legacyMatch) {
    targetTab = legacyMatch.tab;
    const mappedLegacySub =
      targetTab === "maintenance" && effectiveSub
        ? (LEGACY_MAINTENANCE_SUBTAB_MAP[effectiveSub] ?? effectiveSub)
        : effectiveSub;
    candidateSub = mappedLegacySub || legacyMatch.subTab || "";
  } else if (isCanonicalPillarKey(baseTab)) {
    targetTab = baseTab;
    if (targetTab === "builder" && effectiveSub === "studio") {
      targetTab = "maintenance";
      candidateSub = "studio";
    } else if (targetTab === "maintenance" && effectiveSub) {
      candidateSub =
        LEGACY_MAINTENANCE_SUBTAB_MAP[effectiveSub] ?? effectiveSub;
    }
  } else {
    return { tab: "dashboard" };
  }

  if (targetTab === "system" && !isAdmin) {
    return { tab: "dashboard" };
  }

  if (
    targetTab === "maintenance" &&
    candidateSub === "self-operate" &&
    !isAdmin
  ) {
    return { tab: "maintenance", subTab: "mission-control" };
  }

  const allowedSubs = VALID_SUBTABS[targetTab];
  if (allowedSubs.length === 0) {
    return { tab: targetTab };
  }

  if (candidateSub && allowedSubs.includes(candidateSub)) {
    return { tab: targetTab, subTab: candidateSub };
  }

  return {
    tab: targetTab,
    subTab: DEFAULT_SUBTABS[targetTab],
  };
}

/** 从浏览器地址栏解析 tab、sub、site 与设计台 route 参数以支持刷新还原和旧直链平滑跳转。 */
function parseAdminUrlState(): ParsedAdminUrlState {
  if (typeof window === "undefined") {
    return { rawTab: "dashboard", rawSub: "", site: "", route: "" };
  }
  const params = new URLSearchParams(window.location.search);
  const rawTab = (params.get("tab") ?? "").trim() || "dashboard";
  const rawSub = (params.get("sub") ?? "").trim();
  const site = (params.get("site") ?? "").trim();
  const rawRoute = (params.get("route") ?? "").trim();
  const route = rawRoute.startsWith("/") ? rawRoute : "";
  return { rawTab, rawSub, site, route };
}

/** 将当前工作台支柱、子页签、选中站点与设计台路由以 replaceState 同步至地址栏。 */
function syncAdminUrlState(
  tab: AdminPillarKey,
  subTab: string | undefined,
  site: string,
  route?: string
): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("tab", tab);

  if (subTab && VALID_SUBTABS[tab].includes(subTab)) {
    url.searchParams.set("sub", subTab);
  } else {
    url.searchParams.delete("sub");
  }

  if (site) {
    url.searchParams.set("site", site);
  } else {
    url.searchParams.delete("site");
  }

  if (
    tab === "maintenance" &&
    subTab === "studio" &&
    route &&
    route.startsWith("/")
  ) {
    url.searchParams.set("route", route);
  } else {
    url.searchParams.delete("route");
  }

  const next = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) {
    window.history.replaceState(null, "", next);
  }
}

/** 清空地址栏中的工作台查询参数，避免退出登录后向下一位登录者透传旧状态。 */
function clearAdminUrlParams(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("tab");
  url.searchParams.delete("sub");
  url.searchParams.delete("site");
  url.searchParams.delete("route");
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

/** 计算站点真实发布状态文案、标签色与指示点样式。 */
function getSitePublishMeta(site: TenantSiteItem): SitePublishMeta {
  if (site.degraded) {
    return {
      label: "异常",
      color: "error",
      dotClass: "is-error",
      tip: site.degraded_reason || "站点数据或发布记录异常，请前往排查",
    };
  }
  if (site.forge_candidate) {
    return { label: "源码候选待验收", color: "warning", dotClass: "is-warning", tip: "源码候选可预览，尚未发布上线" };
  }
  if (site.candidate_id) {
    return {
      label: "有待发布草稿",
      color: "warning",
      dotClass: "is-warning",
      tip:
        site.published === false
          ? "已生成待审批预览版本，尚未正式发布上线"
          : "正式站已上线，另有新草稿待发布",
    };
  }
  if (site.published === false || site.status === "draft") {
    return {
      label: "未发布",
      color: "default",
      dotClass: "is-draft",
      tip: "站点尚未发布上线",
    };
  }
  return {
    label: "已上线",
    color: "success",
    dotClass: "is-online",
    tip: "正式站点已上线运行",
  };
}

/** 渲染单站工作区在加载中或尚无可用授权站点时的统一状态卡片。 */
function NoAuthorizedSiteCard({
  description,
  loading,
  isAdmin,
  onNavigate,
}: {
  description: string;
  loading?: boolean;
  isAdmin: boolean;
  onNavigate: (tab: string, options?: AdminNavigateOptions) => void;
}) {
  if (loading) {
    return (
      <Card className="panel-card">
        <div
          style={{
            display: "grid",
            placeItems: "center",
            paddingBlock: 48,
          }}
        >
          <Space direction="vertical" align="center" size={10}>
            <Spin />
            <span className="muted-text" style={{ fontSize: 13 }}>
              正在加载授权站点...
            </span>
          </Space>
        </div>
      </Card>
    );
  }
  return (
    <Card className="panel-card">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={description}>
        <Space wrap>
          <Button
            type="primary"
            onClick={() => onNavigate("builder", { subTab: "sites" })}
          >
            {isAdmin ? "前往新建与站点管理" : "查看我的站点"}
          </Button>
          <Button onClick={() => onNavigate("dashboard")}>返回工作台</Button>
        </Space>
      </Empty>
    </Card>
  );
}

/** 渲染收口后的 4 大核心支柱 + 工作台 + 底部系统设置多租户运营控制台壳层。 */
export function SiteForgeAdminApp() {
  const [messageApi, contextHolder] = message.useMessage();
  const [passwordForm] = Form.useForm<ChangePasswordFormValues>();
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<SessionProfile | null>(null);
  const [activeKey, setActiveKey] = useState<AdminPillarKey>("dashboard");
  const [activeSubTab, setActiveSubTab] = useState<string | undefined>(
    undefined
  );
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [sidebarOpenKeys, setSidebarOpenKeys] = useState<string[]>([
    "maintenance",
  ]);
  const [sites, setSites] = useState<TenantSiteItem[]>([]);
  const [sitesLoaded, setSitesLoaded] = useState(false);
  const [sitesLoading, setSitesLoading] = useState(false);
  const [sitesError, setSitesError] = useState("");
  const [selectedSite, setSelectedSite] = useState("");
  const [studioRoute, setStudioRoute] = useState<string | undefined>(undefined);
  const [profileFocusSku, setProfileFocusSku] = useState<string | undefined>(
    undefined
  );
  const [pendingArticleTopic, setPendingArticleTopic] =
    useState<ArticleTopicPrefill | null>(null);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const sessionRef = useRef<SessionProfile | null>(null);
  const sitesRef = useRef<TenantSiteItem[]>([]);
  const pendingUrlSiteRef = useRef("");

  sessionRef.current = session;
  sitesRef.current = sites;

  /** 将已获取的授权站点清单写入全局壳层并按地址栏/缓存/首站优先级解析当前站点。 */
  const applyAuthorizedSites = useCallback((list: TenantSiteItem[]) => {
    setSites(list);
    setSitesLoaded(true);
    setSitesError("");
    if (list.length > 0) {
      const requestedFromUrl = pendingUrlSiteRef.current;
      pendingUrlSiteRef.current = "";
      const stored = getSelectedSiteSlug();
      const valid =
        (requestedFromUrl && list.some((s) => s.slug === requestedFromUrl)
          ? requestedFromUrl
          : "") ||
        (stored && list.some((s) => s.slug === stored) ? stored : "") ||
        list[0].slug;
      setSelectedSiteSlug(valid);
      setSelectedSite(valid);
    } else {
      pendingUrlSiteRef.current = "";
      setSelectedSiteSlug("");
      setSelectedSite("");
    }
  }, []);

  /** 主动向服务端拉取当前账号可见的授权站点清单与待办角标计数。 */
  const refreshAuthorizedSites = useCallback(async () => {
    try {
      setSitesLoading(true);
      setSitesError("");
      const list = await fetchSites();
      applyAuthorizedSites(list);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "加载授权站点列表失败，请重试";
      setSitesError(msg);
    } finally {
      setSitesLoading(false);
    }
  }, [applyAuthorizedSites]);

  /** 提供给各业务支柱的轻量站点刷新回调。 */
  const handleRefreshSites = useCallback(() => {
    void refreshAuthorizedSites();
  }, [refreshAuthorizedSites]);

  /** 消费跨模块带入的文章选题预填数据，防止重复触发。 */
  const handleArticleTopicConsumed = useCallback(() => {
    setPendingArticleTopic(null);
  }, []);

  /** 切换全局当前工作区站点并清空跨站不通用的页面路由、SKU 与选题预填参数。 */
  const handleSiteSwitch = useCallback((slug: string) => {
    setSelectedSiteSlug(slug);
    setSelectedSite(slug);
    setStudioRoute(undefined);
    setProfileFocusSku(undefined);
    setPendingArticleTopic(null);
  }, []);

  /** 统一处理控制台跨模块跳转，透明兼容旧版 12 项菜单键并透传目标站点、子页签与文章选题。 */
  const handleNavigate = useCallback(
    (tab: string, options?: AdminNavigateOptions) => {
      const isAdminRole = sessionRef.current?.role === "admin";
      const normalized = normalizeAdminRoute(tab, options?.subTab, isAdminRole);
      if (options?.siteSlug) {
        setSelectedSiteSlug(options.siteSlug);
        setSelectedSite(options.siteSlug);
      }
      setActiveKey(normalized.tab);
      setActiveSubTab(normalized.subTab);

      if (normalized.tab === "maintenance" && normalized.subTab === "studio") {
        setStudioRoute(options?.route?.trim() || undefined);
      } else {
        setStudioRoute(undefined);
      }

      if (normalized.tab === "enterprise" && normalized.subTab === "profile") {
        setProfileFocusSku(options?.focusProductSku?.trim() || undefined);
      } else {
        setProfileFocusSku(undefined);
      }

      if (normalized.tab === "maintenance" && normalized.subTab === "articles") {
        if (options?.articleTopic) {
          setPendingArticleTopic(options.articleTopic);
        }
      } else {
        setPendingArticleTopic(null);
      }
    },
    []
  );

  /** 处理支柱内部子页签切换并清理不再适用的单页深链上下文。 */
  const handleSubTabChange = useCallback(
    (nextSub: string) => {
      setActiveSubTab(nextSub);
      if (activeKey === "maintenance" && nextSub !== "studio") {
        setStudioRoute(undefined);
      }
      if (activeKey === "enterprise" && nextSub !== "profile") {
        setProfileFocusSku(undefined);
      }
      if (activeKey === "maintenance" && nextSub !== "articles") {
        setPendingArticleTopic(null);
      }
    },
    [activeKey]
  );

  /** 清理前端工作区全部敏感会话态并回到登录页。 */
  const resetClientSessionState = useCallback(() => {
    setSession(null);
    setSites([]);
    setSitesLoaded(false);
    setSitesError("");
    setSelectedSite("");
    setActiveSubTab(undefined);
    setStudioRoute(undefined);
    setProfileFocusSku(undefined);
    setPendingArticleTopic(null);
    setPasswordModalOpen(false);
    passwordForm.resetFields();
  }, [passwordForm]);

  /** 执行安全退出登录流程，确保任何网络异常下都能退出至登录页并清理本地站点上下文。 */
  const handleLogout = useCallback(async () => {
    try {
      await logoutAdmin();
    } finally {
      resetClientSessionState();
      setActiveKey("dashboard");
      clearAdminUrlParams();
      messageApi.success("已安全退出当前会话");
    }
  }, [messageApi, resetClientSessionState]);

  /** 提交当前登录账号的自助密码修改请求并保持当前设备在线。 */
  const handleChangeOwnPassword = async () => {
    try {
      const values = await passwordForm.validateFields();
      setChangingPassword(true);
      const result = await changeOwnPassword({
        current_password: values.current_password,
        new_password: values.new_password,
      });
      passwordForm.resetFields();
      setPasswordModalOpen(false);
      if (result.revoked_other_sessions > 0) {
        messageApi.success(
          `密码已修改，当前会话保持有效，已自动退出其他 ${result.revoked_other_sessions} 个设备的登录会话`
        );
      } else {
        messageApi.success("密码已修改，当前会话保持有效");
      }
    } catch (err) {
      if (err instanceof Error) {
        messageApi.error(err.message);
      }
    } finally {
      setChangingPassword(false);
    }
  };

  useEffect(() => {
    const initialUrl = parseAdminUrlState();
    pendingUrlSiteRef.current = initialUrl.site;

    const media = window.matchMedia("(max-width: 768px)");
    setIsMobile(media.matches);
    setCollapsed(media.matches);
    /** 响应视口变化以在小屏下自动收起侧栏并切换顶部站点选择器。 */
    const handleViewport = (event: MediaQueryListEvent) => {
      setIsMobile(event.matches);
      setCollapsed(event.matches);
    };
    media.addEventListener("change", handleViewport);

    /** 响应子页面切换选中站点的自定义事件。 */
    const handleSiteSync = () => {
      const nextSlug = getSelectedSiteSlug();
      setSelectedSite(nextSlug);
    };
    window.addEventListener("siteforge-selected-site-changed", handleSiteSync);

    /** 会话过期或被服务端吊销时立即清理工作区并提示重新登录。 */
    const handleSessionEnd = () => {
      const wasSignedIn = sessionRef.current !== null;
      resetClientSessionState();
      if (wasSignedIn) {
        messageApi.warning("登录会话已过期，请重新登录");
      }
    };
    window.addEventListener("siteforge-session-ended", handleSessionEnd);

    /** 监听其他浏览器标签页对持久化令牌的退出变更，实现跨标签页同步退出。 */
    const handleStorage = (event: StorageEvent) => {
      if (
        (event.key === TOKEN_STORAGE_KEY && !event.newValue) ||
        event.key === null
      ) {
        if (!getStoredToken() && sessionRef.current !== null) {
          resetClientSessionState();
          messageApi.info("账号已在其他标签页退出登录");
        }
      }
    };
    window.addEventListener("storage", handleStorage);

    /** 监听浏览器前进/后退以同步恢复地址栏中的支柱、子页签、站点与设计台路由。 */
    const handlePopState = () => {
      const currentSession = sessionRef.current;
      if (!currentSession) return;
      const parsed = parseAdminUrlState();
      const normalized = normalizeAdminRoute(
        parsed.rawTab,
        parsed.rawSub,
        currentSession.role === "admin"
      );
      setActiveKey(normalized.tab);
      setActiveSubTab(normalized.subTab);
      setStudioRoute(
        normalized.tab === "maintenance" &&
          normalized.subTab === "studio" &&
          parsed.route
          ? parsed.route
          : undefined
      );
      setProfileFocusSku(undefined);
      if (
        !(normalized.tab === "maintenance" && normalized.subTab === "articles")
      ) {
        setPendingArticleTopic(null);
      }
      if (
        parsed.site &&
        sitesRef.current.some((item) => item.slug === parsed.site)
      ) {
        setSelectedSiteSlug(parsed.site);
        setSelectedSite(parsed.site);
      }
    };
    window.addEventListener("popstate", handlePopState);

    const existingToken = getStoredToken();
    if (!existingToken) {
      setBooting(false);
    } else {
      fetchCurrentSession()
        .then(async (profile) => {
          const normalized = normalizeAdminRoute(
            initialUrl.rawTab,
            initialUrl.rawSub,
            profile.role === "admin"
          );
          setActiveKey(normalized.tab);
          setActiveSubTab(normalized.subTab);
          setStudioRoute(
            normalized.tab === "maintenance" &&
              normalized.subTab === "studio" &&
              initialUrl.route
              ? initialUrl.route
              : undefined
          );
          setSession(profile);
          // 工作台首页挂载后会通过 fetchDashboard 一次回填授权站点，避免首屏重复触发全站扫描。
          if (normalized.tab !== "dashboard") {
            await refreshAuthorizedSites();
          }
        })
        .catch(() => {
          resetClientSessionState();
        })
        .finally(() => setBooting(false));
    }

    return () => {
      media.removeEventListener("change", handleViewport);
      window.removeEventListener("siteforge-session-ended", handleSessionEnd);
      window.removeEventListener(
        "siteforge-selected-site-changed",
        handleSiteSync
      );
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [messageApi, refreshAuthorizedSites, resetClientSessionState]);

  // 当从工作台切换至其他支柱且尚未拉取站点清单时自动补拉一次。
  useEffect(() => {
    if (
      session &&
      !booting &&
      activeKey !== "dashboard" &&
      !sitesLoaded &&
      !sitesLoading &&
      !sitesError
    ) {
      void refreshAuthorizedSites();
    }
  }, [
    activeKey,
    booting,
    refreshAuthorizedSites,
    session,
    sitesError,
    sitesLoaded,
    sitesLoading,
  ]);

  const isAdmin = session?.role === "admin";
  const safeRoute = useMemo(
    () =>
      session
        ? normalizeAdminRoute(activeKey, activeSubTab, Boolean(isAdmin))
        : { tab: "dashboard" as AdminPillarKey, subTab: undefined },
    [activeKey, activeSubTab, isAdmin, session]
  );
  const safeActiveKey = safeRoute.tab;

  const currentSiteObj = useMemo(
    () => sites.find((s) => s.slug === selectedSite) ?? null,
    [selectedSite, sites]
  );

  const effectiveSubTab = useMemo(() => {
    if (safeActiveKey === "builder") {
      return safeRoute.subTab || "sites";
    }
    return safeRoute.subTab;
  }, [safeActiveKey, safeRoute.subTab]);

  // 将已登录工作台的支柱、子页签、站点与设计台路由同步到地址栏并更新页面标题。
  useEffect(() => {
    if (booting) return;
    if (!session) {
      document.title = "登录控制台 | SiteForge";
      return;
    }
    if (safeActiveKey !== activeKey) {
      setActiveKey(safeActiveKey);
      setActiveSubTab(safeRoute.subTab);
      return;
    }
    syncAdminUrlState(safeActiveKey, effectiveSubTab, selectedSite, studioRoute);
    const pillarTitle = PAGE_LABELS[safeActiveKey] ?? "工作台";
    const subTitle = effectiveSubTab ? SUBTAB_LABELS[effectiveSubTab] : "";
    document.title = subTitle
      ? `${subTitle} - ${pillarTitle} | SiteForge 控制台`
      : `${pillarTitle} | SiteForge 控制台`;
  }, [
    activeKey,
    booting,
    effectiveSubTab,
    safeActiveKey,
    safeRoute.subTab,
    selectedSite,
    session,
    studioRoute,
  ]);

  const isSiteWorkspace = SITE_WORKSPACE_PILLARS.has(safeActiveKey);
  const isMonitoringPage = safeActiveKey === "maintenance" &&
    (!effectiveSubTab || effectiveSubTab === "mission-control" || effectiveSubTab === "analytics");
  const currentPublishMeta = currentSiteObj
    ? getSitePublishMeta(currentSiteObj)
    : null;

  // 进入「建站与更新」或「站点维护」任意子菜单时自动保持父级多级菜单展开，便于直观切换。
  useEffect(() => {
    if (!collapsed && (safeActiveKey === "maintenance" || safeActiveKey === "builder")) {
      setSidebarOpenKeys((prev) =>
        prev.includes(safeActiveKey) ? prev : [...prev, safeActiveKey]
      );
    }
  }, [collapsed, safeActiveKey]);

  const siteOptions = useMemo(
    () =>
      sites.map((site) => ({
        value: site.slug,
        label: `${site.name}（${site.slug}）`,
      })),
    [sites]
  );

  const newInquiriesCount = currentSiteObj?.new_inquiries_count ?? 0;
  const hasBuilderCandidate = Boolean(currentSiteObj?.candidate_id);
  const seoFixableCount = currentSiteObj?.seo_fixable_count ?? 0;
  const pendingFaqCount = currentSiteObj?.pending_faq_drafts_count ?? 0;
  const pendingOpsProposalsTotal = isAdmin
    ? sites.reduce(
        (sum, item) => sum + (item.pending_ops_proposals_count ?? 0),
        0
      )
    : 0;
  const pendingOpsBadgeCount = isAdmin
    ? currentSiteObj
      ? (currentSiteObj.pending_ops_proposals_count ?? 0)
      : pendingOpsProposalsTotal
    : 0;
  const seoLoopBadgeCount =
    seoFixableCount + pendingFaqCount + (isAdmin ? pendingOpsBadgeCount : 0);
  const seoLoopBadgeColor =
    (currentSiteObj?.seo_blockers_count ?? 0) > 0 ? "#dc2626" : "#0284c7";
  const publishedArticlesCount = currentSiteObj?.published_articles_count ?? 0;
  const maintenanceExpanded =
    !collapsed && sidebarOpenKeys.includes("maintenance");

  /** 构造带实时待办数字、提示圆点或柔和统计胶囊的侧边栏导航项（支持一级与多级子菜单）。 */
  const renderNavItem = (options: {
    key: string;
    label: string;
    icon: React.ReactNode;
    badgeCount?: number;
    badgeColor?: string;
    showDot?: boolean;
    dotTip?: string;
    subtleCount?: number;
    isSubItem?: boolean;
  }) => {
    const {
      key,
      label,
      icon,
      badgeCount = 0,
      badgeColor,
      showDot = false,
      dotTip,
      subtleCount = 0,
      isSubItem = false,
    } = options;

    const useCollapsedText = collapsed && !isSubItem;
    const collapsedIcon =
      useCollapsedText && (badgeCount > 0 || showDot) ? (
        <Badge
          dot
          size="small"
          color={badgeColor || "#f59e0b"}
          offset={[-2, 2]}
        >
          {icon}
        </Badge>
      ) : (
        icon
      );

    const collapsedLabel =
      badgeCount > 0
        ? `${label} (${badgeCount})`
        : subtleCount > 0
          ? `${label} (${subtleCount} 篇)`
          : label;

    return {
      key,
      icon: collapsedIcon,
      label: useCollapsedText ? (
        collapsedLabel
      ) : (
        <span className="admin-nav-label">
          <span>{label}</span>
          {badgeCount > 0 ? (
            <Badge
              count={badgeCount}
              size="small"
              overflowCount={99}
              color={badgeColor}
            />
          ) : showDot ? (
            <Tooltip title={dotTip || "有待发布改版草稿"}>
              <span className="admin-nav-dot" aria-label={dotTip || "待发布"} />
            </Tooltip>
          ) : subtleCount > 0 ? (
            <span className="admin-nav-count-tag">{subtleCount}</span>
          ) : null}
        </span>
      ),
    };
  };

  const maintenanceChildren: NonNullable<MenuProps["items"]> = [
    renderNavItem({
      key: "maintenance/mission-control",
      label: "AI 运营看板",
      icon: <RobotOutlined />,
      isSubItem: true,
    }),
    renderNavItem({
      key: "maintenance/analytics",
      label: "站点数据看板",
      icon: <BarChartOutlined />,
      isSubItem: true,
    }),
    renderNavItem({
      key: "maintenance/studio",
      label: "长期对话与选区改版",
      icon: <BgColorsOutlined />,
      showDot: hasBuilderCandidate,
      dotTip: "当前站点有待发布改版草稿",
      isSubItem: true,
    }),
    renderNavItem({
      key: "maintenance/seo-geo",
      label: "SEO/GEO 优化",
      icon: <FileSearchOutlined />,
      badgeCount: seoFixableCount,
      badgeColor:
        (currentSiteObj?.seo_blockers_count ?? 0) > 0 ? "#dc2626" : "#2563eb",
      isSubItem: true,
    }),
    renderNavItem({
      key: "maintenance/structure",
      label: "网站结构优化",
      icon: <ApartmentOutlined />,
      isSubItem: true,
    }),
    renderNavItem({
      key: "maintenance/articles",
      label: "文章发布",
      icon: <ReadOutlined />,
      subtleCount: publishedArticlesCount,
      isSubItem: true,
    }),
    renderNavItem({
      key: "maintenance/flywheel",
      label: "巡检与 FAQ 飞轮",
      icon: <SyncOutlined />,
      badgeCount: pendingFaqCount,
      badgeColor: "#0284c7",
      isSubItem: true,
    }),
    ...(isAdmin
      ? [
          renderNavItem({
            key: "maintenance/self-operate",
            label: "运营提案队列",
            icon: <AuditOutlined />,
            badgeCount: pendingOpsBadgeCount,
            badgeColor: "#7c3aed",
            isSubItem: true,
          }),
        ]
      : []),
  ];

  const maintenanceParentIcon =
    collapsed && (seoLoopBadgeCount > 0 || hasBuilderCandidate) ? (
      <Badge
        dot
        size="small"
        color={seoLoopBadgeCount > 0 ? seoLoopBadgeColor : "#f59e0b"}
        offset={[-2, 2]}
      >
        <RadarChartOutlined />
      </Badge>
    ) : (
      <RadarChartOutlined />
    );

  const pillarMenuItems: NonNullable<MenuProps["items"]> = [
    renderNavItem({
      key: "enterprise",
      label: "企业画像",
      icon: <IdcardOutlined />,
      badgeCount: newInquiriesCount,
      badgeColor: "#f59e0b",
    }),
    {
      key: "builder",
      icon: <GlobalOutlined />,
      label: collapsed ? (
        "建站与更新"
      ) : (
        <span className="admin-nav-label">
          <span>建站与更新</span>
          {sites.length > 0 ? (
            <span className="admin-nav-count-tag">{sites.length}</span>
          ) : null}
        </span>
      ),
      children: [
        renderNavItem({
          key: "builder/sites",
          label: "新建与站点管理",
          icon: <GlobalOutlined />,
          subtleCount: sites.length,
          isSubItem: true,
        }),
        renderNavItem({
          key: "builder/modules",
          label: "组件与模块模板",
          icon: <AppstoreOutlined />,
          subtleCount: B2B_LIBRARY_TOTAL_COUNT,
          isSubItem: true,
        }),
      ],
    },
    {
      key: "maintenance",
      icon: maintenanceParentIcon,
      label: collapsed ? (
        "站点维护"
      ) : (
        <span className="admin-nav-label">
          <span>站点维护</span>
          {!maintenanceExpanded && seoLoopBadgeCount > 0 ? (
            <Badge
              count={seoLoopBadgeCount}
              size="small"
              overflowCount={99}
              color={seoLoopBadgeColor}
            />
          ) : !maintenanceExpanded && hasBuilderCandidate ? (
            <Tooltip title="当前站点有待发布改版草稿">
              <span className="admin-nav-dot" aria-label="待发布" />
            </Tooltip>
          ) : null}
        </span>
      ),
      children: maintenanceChildren,
    },
  ];

  const primaryMenuItems: MenuProps["items"] = [
    renderNavItem({
      key: "dashboard",
      label: "工作台",
      icon: <HomeOutlined />,
    }),
    ...(collapsed
      ? [{ type: "divider" as const }, ...pillarMenuItems]
      : [
          {
            type: "group" as const,
            key: "grp-pillars",
            label: "三大核心支柱",
            children: pillarMenuItems,
          },
        ]),
  ];

  const bottomAdminItems: MenuProps["items"] = isAdmin
    ? [
        renderNavItem({
          key: "system",
          label: "系统设置",
          icon: <SettingOutlined />,
        }),
      ]
    : [];

  /** 同步多级菜单展开状态，避免侧栏折叠态干扰弹出式二级菜单。 */
  const handleSidebarOpenChange = (keys: string[]) => {
    if (!collapsed) {
      setSidebarOpenKeys(keys);
    }
  };

  const primarySelectedKeys =
    safeActiveKey === "system"
      ? []
      : safeActiveKey === "maintenance"
        ? [`maintenance/${effectiveSubTab || "mission-control"}`]
        : safeActiveKey === "builder"
          ? [`builder/${effectiveSubTab || "sites"}`]
          : [safeActiveKey];

  /** 处理侧边栏点击跳转并在移动端自动收起抽屉导航。 */
  const handleSidebarMenuClick: MenuProps["onClick"] = ({ key }) => {
    handleNavigate(key);
    if (window.matchMedia("(max-width: 768px)").matches) {
      setCollapsed(true);
    }
  };

  const showSidebarSiteSwitcher = !collapsed && !isMobile && sites.length > 0;
  const showHeaderSiteSwitcher = (collapsed || isMobile) && sites.length > 0;

  const accountMenuItems: MenuProps["items"] = session
    ? [
        {
          key: "profile-info",
          label: (
            <div style={{ paddingBlock: 2 }}>
              <div style={{ fontWeight: 600, color: "#0f172a" }}>
                {session.display_name}
              </div>
              <div style={{ fontSize: 12, color: "#64748b" }}>
                @{session.username} ·{" "}
                {isAdmin ? "超级管理员" : "租户运营专员"}
              </div>
            </div>
          ),
          disabled: true,
        },
        { type: "divider" },
        {
          key: "change-password",
          icon: <KeyOutlined />,
          label: "修改密码",
          onClick: () => {
            passwordForm.resetFields();
            setPasswordModalOpen(true);
          },
        },
        { type: "divider" },
        {
          key: "logout",
          danger: true,
          icon: <LogoutOutlined />,
          label: "退出当前会话",
          onClick: () => {
            void handleLogout();
          },
        },
      ]
    : [];

  const initials = session
    ? (session.display_name || session.username || "SF")
        .trim()
        .slice(0, 2)
        .toUpperCase()
    : "SF";

  const currentGeoScore = currentSiteObj?.geo_score ?? 0;
  const geoTagColor =
    currentGeoScore >= 90
      ? "success"
      : currentGeoScore >= 60
        ? "warning"
        : "error";

  const breadcrumbItems = useMemo(() => {
    const items: Array<{ title: string }> = [];
    if (safeActiveKey === "system") {
      items.push({ title: "平台管理" });
    } else if (isSiteWorkspace && currentSiteObj) {
      items.push({ title: currentSiteObj.name });
    } else {
      items.push({ title: "运营控制台" });
    }
    items.push({ title: PAGE_LABELS[safeActiveKey] ?? "工作台" });
    if (effectiveSubTab && SUBTAB_LABELS[effectiveSubTab]) {
      items.push({ title: SUBTAB_LABELS[effectiveSubTab] });
    }
    return items;
  }, [currentSiteObj, effectiveSubTab, isSiteWorkspace, safeActiveKey]);

  return (
    <AdminThemeProvider>
      {contextHolder}
      {booting ? (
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
      ) : !session ? (
        <LoginView
          onSuccess={(result) => {
            const urlState = parseAdminUrlState();
            const normalized = normalizeAdminRoute(
              urlState.rawTab,
              urlState.rawSub,
              result.profile.role === "admin"
            );
            pendingUrlSiteRef.current = urlState.site;
            setSession(result.profile);
            setActiveKey(normalized.tab);
            setActiveSubTab(normalized.subTab);
            setStudioRoute(
              normalized.tab === "maintenance" &&
                normalized.subTab === "studio" &&
                urlState.route
                ? urlState.route
                : undefined
            );
            setSitesLoaded(false);
            setSitesError("");
            if (normalized.tab !== "dashboard") {
              void refreshAuthorizedSites();
            }
          }}
        />
      ) : (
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
                  <span>多租户独立站运营台</span>
                </div>
              ) : null}
              {!collapsed ? (
                <Button
                  type="text"
                  aria-label="关闭导航"
                  icon={<MenuFoldOutlined />}
                  className="admin-mobile-close"
                  onClick={() => setCollapsed(true)}
                />
              ) : null}
            </div>

            {showSidebarSiteSwitcher ? (
              <div className="admin-sidebar-site-box">
                <div className="admin-sidebar-site-label">
                  <span>当前工作区站点</span>
                  {currentPublishMeta ? (
                    <Tooltip title={currentPublishMeta.tip}>
                      <span className="admin-sidebar-site-status">
                        <span
                          className={`admin-sidebar-site-dot ${currentPublishMeta.dotClass}`}
                        />
                        {currentPublishMeta.label}
                      </span>
                    </Tooltip>
                  ) : null}
                </div>
                <Select
                  size="small"
                  style={{ width: "100%" }}
                  aria-label="切换当前工作区站点"
                  value={selectedSite}
                  onChange={handleSiteSwitch}
                  options={siteOptions}
                  popupMatchSelectWidth={false}
                />
              </div>
            ) : null}

            <nav className="admin-sidebar-nav" aria-label="控制台主导航">
              <Menu
                mode="inline"
                theme="light"
                inlineCollapsed={collapsed}
                openKeys={collapsed ? undefined : sidebarOpenKeys}
                onOpenChange={handleSidebarOpenChange}
                selectedKeys={primarySelectedKeys}
                items={primaryMenuItems}
                onClick={handleSidebarMenuClick}
              />
            </nav>

            {isAdmin && bottomAdminItems.length > 0 ? (
              <div className="admin-sidebar-bottom">
                <Menu
                  mode="inline"
                  theme="light"
                  inlineCollapsed={collapsed}
                  selectedKeys={safeActiveKey === "system" ? ["system"] : []}
                  items={bottomAdminItems}
                  onClick={handleSidebarMenuClick}
                />
              </div>
            ) : null}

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

          {!collapsed ? (
            <button
              type="button"
              className="admin-mobile-scrim"
              aria-label="收起导航菜单"
              onClick={() => setCollapsed(true)}
            />
          ) : null}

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
                <Breadcrumb items={breadcrumbItems} />
              </div>

              <div className="header-trailing">
                {showHeaderSiteSwitcher ? (
                  <Select
                    size="middle"
                    aria-label="切换当前站点"
                    style={{ minWidth: 190 }}
                    value={selectedSite}
                    onChange={handleSiteSwitch}
                    options={siteOptions}
                    popupMatchSelectWidth={false}
                  />
                ) : null}

                {currentSiteObj && (!isSiteWorkspace || isMonitoringPage) ? (
                  <SitePreview site={currentSiteObj} small={isMonitoringPage} />
                ) : null}

                <span
                  className={`header-role-pill ${isAdmin ? "" : "is-tenant"}`}
                >
                  <SafetyCertificateOutlined />
                  {isAdmin ? "超级管理员" : "租户隔离态"}
                </span>

                <Dropdown
                  menu={{ items: accountMenuItems }}
                  placement="bottomRight"
                  trigger={["click"]}
                >
                  <button
                    type="button"
                    className="account-entry"
                    aria-label="账号菜单"
                  >
                    <Avatar size={26} className="account-avatar">
                      {initials}
                    </Avatar>
                    <span className="account-name">{session.display_name}</span>
                    <DownOutlined className="account-arrow" />
                  </button>
                </Dropdown>
              </div>
            </header>

            {isSiteWorkspace && !isMonitoringPage && currentSiteObj ? (
              <div
                className="site-context-bar"
                role="region"
                aria-label="当前工作区状态"
              >
                <div className="site-context-main">
                  <span className="site-context-eyebrow">
                    <GlobalOutlined /> {currentSiteObj.name}
                  </span>

                  <div className="site-context-meta">
                    {currentPublishMeta ? (
                      <Tooltip title={currentPublishMeta.tip}>
                        <Tag
                          color={currentPublishMeta.color}
                          style={{ marginInlineEnd: 0 }}
                        >
                          {currentPublishMeta.label}
                        </Tag>
                      </Tooltip>
                    ) : null}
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
                    {currentSiteObj.forge_candidate ? (
                      <Tag color="purple">源码候选{currentSiteObj.forge_visual_score != null ? " · 视觉 " + currentSiteObj.forge_visual_score + " 分" : ""}</Tag>
                    ) : !currentSiteObj.degraded ? (
                      <Tag color={geoTagColor} style={{ marginInlineEnd: 0 }}>
                        SEO/GEO {currentSiteObj.geo_score} 分
                      </Tag>
                    ) : null}
                    {publishedArticlesCount > 0 ? (
                      <Tag color="purple" style={{ marginInlineEnd: 0 }}>
                        已发文章 {publishedArticlesCount} 篇
                      </Tag>
                    ) : null}
                  </div>
                </div>

                <div className="site-context-actions">
                  <SitePreview site={currentSiteObj} small />
                </div>
              </div>
            ) : null}

            <main className="admin-content">
              {sitesError && safeActiveKey !== "dashboard" ? (
                <Alert
                  type="error"
                  showIcon
                  message="授权站点列表加载失败"
                  description={sitesError}
                  action={
                    <Button
                      size="small"
                      loading={sitesLoading}
                      onClick={handleRefreshSites}
                    >
                      重试加载
                    </Button>
                  }
                  style={{ marginBottom: 16 }}
                />
              ) : null}

              {safeActiveKey === "dashboard" ? (
                <DashboardView
                  session={session}
                  onNavigate={handleNavigate}
                  onSitesLoaded={applyAuthorizedSites}
                />
              ) : null}

              {safeActiveKey === "enterprise" ? (
                sitesLoading && !sitesLoaded ? (
                  <NoAuthorizedSiteCard
                    description="正在加载企业画像工作区..."
                    loading
                    isAdmin={Boolean(isAdmin)}
                    onNavigate={handleNavigate}
                  />
                ) : (
                  <EnterpriseHubView
                    selectedSiteSlug={selectedSite}
                    site={currentSiteObj ?? undefined}
                    session={session}
                    activeSubTab={effectiveSubTab}
                    onSubTabChange={handleSubTabChange}
                    focusProductSku={profileFocusSku}
                    onNavigate={handleNavigate}
                    onSiteChanged={handleRefreshSites}
                  />
                )
              ) : null}

              {safeActiveKey === "builder" ? (
                <BuilderHubView
                  selectedSiteSlug={selectedSite}
                  site={currentSiteObj ?? undefined}
                  session={session}
                  sites={sites}
                  activeSubTab={effectiveSubTab}
                  onSubTabChange={handleSubTabChange}
                  initialRoute={studioRoute}
                  onSelectSite={handleSiteSwitch}
                  onSitesChanged={handleRefreshSites}
                  onNavigate={handleNavigate}
                />
              ) : null}

              {safeActiveKey === "maintenance" ? (
                sitesLoading && !sitesLoaded ? (
                  <NoAuthorizedSiteCard
                    description="正在加载站点维护工作区..."
                    loading
                    isAdmin={Boolean(isAdmin)}
                    onNavigate={handleNavigate}
                  />
                ) : currentSiteObj ? (
                  <SiteMaintenanceHubView
                    key={selectedSite}
                    selectedSiteSlug={selectedSite}
                    site={currentSiteObj}
                    sites={sites}
                    session={session}
                    activeSubTab={effectiveSubTab}
                    onSubTabChange={handleSubTabChange}
                    initialRoute={studioRoute}
                    onSelectSite={handleSiteSwitch}
                    topicPrefill={pendingArticleTopic}
                    onConsumePrefill={handleArticleTopicConsumed}
                    onNavigate={handleNavigate}
                    onSiteChanged={handleRefreshSites}
                  />
                ) : (
                  <NoAuthorizedSiteCard
                    description="当前没有可执行站点维护与数据分析的授权站点"
                    isAdmin={Boolean(isAdmin)}
                    onNavigate={handleNavigate}
                  />
                )
              ) : null}

              {safeActiveKey === "system" && isAdmin ? (
                <SystemSettingsView
                  selectedSiteSlug={selectedSite}
                  session={session}
                  sites={sites}
                  activeSubTab={effectiveSubTab}
                  onSubTabChange={handleSubTabChange}
                  onNavigate={handleNavigate}
                />
              ) : null}
            </main>
          </div>

          {isAdmin ? (
            <MaterialIntakeDock
              onNavigateToSites={() =>
                handleNavigate("builder", { subTab: "sites" })
              }
            />
          ) : null}

          <Modal
            title="修改登录密码"
            open={passwordModalOpen}
            onCancel={() => {
              setPasswordModalOpen(false);
              passwordForm.resetFields();
            }}
            onOk={() => void handleChangeOwnPassword()}
            okText="确认修改"
            cancelText="取消"
            confirmLoading={changingPassword}
            destroyOnClose
          >
            <Alert
              type="info"
              showIcon
              message="修改密码后当前设备将保持在线，该账号在其他浏览器或设备上的登录会话会自动退出。"
              style={{ marginBottom: 16 }}
            />
            <Form<ChangePasswordFormValues>
              form={passwordForm}
              layout="vertical"
              requiredMark={false}
            >
              <Form.Item
                label="当前密码"
                name="current_password"
                rules={[{ required: true, message: "请输入当前登录密码" }]}
              >
                <Input.Password
                  placeholder="请输入当前正在使用的密码"
                  autoComplete="current-password"
                />
              </Form.Item>
              <Form.Item
                label="新密码（至少 8 位）"
                name="new_password"
                rules={[
                  { required: true, message: "请输入新密码" },
                  { min: 8, message: "新密码长度至少 8 位" },
                  { max: 128, message: "新密码长度不超过 128 位" },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue("current_password") !== value) {
                        return Promise.resolve();
                      }
                      return Promise.reject(
                        new Error("新密码不能与当前密码相同")
                      );
                    },
                  }),
                ]}
              >
                <Input.Password
                  placeholder="请输入至少 8 位新密码"
                  autoComplete="new-password"
                />
              </Form.Item>
              <Form.Item
                label="确认新密码"
                name="confirm_password"
                dependencies={["new_password"]}
                rules={[
                  { required: true, message: "请再次输入新密码" },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue("new_password") === value) {
                        return Promise.resolve();
                      }
                      return Promise.reject(new Error("两次输入的新密码不一致"));
                    },
                  }),
                ]}
              >
                <Input.Password
                  placeholder="请再次输入新密码以确认"
                  autoComplete="new-password"
                />
              </Form.Item>
            </Form>
          </Modal>
        </div>
      )}
    </AdminThemeProvider>
  );
}
