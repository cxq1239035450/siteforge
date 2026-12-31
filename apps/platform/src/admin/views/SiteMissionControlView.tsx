"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Alert, Button, Skeleton, Tooltip, message } from "antd";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FileText,
  GitFork,
  LayoutGrid,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Palette,
  Radar,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import type {
  CopilotActionKind,
  CopilotExceptionCard,
  MaintenanceAutonomyMode,
  MaintenanceCopilotCommandRequest,
  MaintenanceCopilotCommandResponse,
  MaintenanceCopilotStateResponse,
  MaintenanceDrawerModule,
  MaintenanceSpecialistId,
  SessionProfile,
  SiteAnalyticsDashboardResponse,
  SpecialistAgentState,
  TenantSiteItem,
} from "@siteforge/contracts";
import {
  fetchMaintenanceCopilotState,
  sendMaintenanceCopilotCommand,
} from "../api";
import {
  buildHealthTrendMeta,
  buildTodayPriorityIssues,
  getScoreColor,
  getTodayDateKey,
  SPECIALIST_DISPLAY_FALLBACK,
  type BoardModuleFilter,
  type BoardViewMode,
  type HealthChartMode,
  type TodayIssueItem,
  type TodayPriorityFilter,
} from "./mission-control/MissionControlTypes";
import { SiteLivePreviewCard } from "./mission-control/SiteLivePreviewCard";
import { MissionControlKanbanBoard } from "./mission-control/MissionControlKanbanBoard";
import { OperationsWall } from "./mission-control/OperationsWall";
import {
  WallWorkspace,
  type WallWorkspaceMode,
  type WallWorkspaceSiteStatus,
} from "./mission-control/WallWorkspace";
import { buildWallDemo } from "./mission-control/wall-demo";
import { buildWallQueue } from "./mission-control/wall-queue";
import {
  buildOperatorModuleBanner,
  buildOperatorModuleBriefs,
  type OperatorModuleKey,
  type OperatorNavBadge,
} from "./mission-control/wall-operator-copy";
import { PERIOD_DAYS } from "./analytics/lifecycle";
import { groupWallIssues, hasServiceSample, wallFacts } from "./mission-control/wall-summary";
import "./mission-control.css";

export interface SiteMissionControlViewProps {
  demoMode: boolean;
  onDemoChange: (demo: boolean) => void;
  onOpenAnalytics: (period?: number) => void;
  selectedSiteSlug: string;
  site?: TenantSiteItem;
  session: SessionProfile;
  days: number;
  onDaysChange: (nextDays: number) => void;
  activeModule: MaintenanceDrawerModule | null;
  onSelectModule: (moduleKey: MaintenanceDrawerModule | null) => void;
  renderWorkspacePanel: (moduleKey: MaintenanceDrawerModule, mode?: WallWorkspaceMode) => React.ReactNode;
  panelToolbarExtra?: React.ReactNode;
  onAnalyticsSynced?: (analytics: SiteAnalyticsDashboardResponse, hasOrders?: boolean) => void;
  onSiteChanged?: () => void;
}

interface AutonomyOption {
  value: MaintenanceAutonomyMode;
  label: string;
  tooltip: string;
}

interface BoardTileConfig {
  key: Exclude<MaintenanceDrawerModule, "self-operate">;
  name: string;
  shortName: string;
  specialistId: MaintenanceSpecialistId;
  agentLabel: string;
  toneClass: string;
  quickPrompts: ReadonlyArray<{ label: string; prompt: string }>;
}

interface OverviewMetricRow {
  label: string;
  value: string;
  tone?: "default" | "ok" | "warn" | "danger" | "blue";
}

interface OverviewSparkBar {
  heightPct: number;
  tone?: "default" | "hi" | "ok" | "warn" | "danger";
}

interface BoardTileLiveSummary {
  statusText: string;
  statusTone: "is-ok" | "is-blue" | "is-warn" | "is-danger";
  kpiVal: string;
  kpiSub: string;
  pillCount: number;
  pillAlert: boolean;
  sparkBars: OverviewSparkBar[];
  rows: OverviewMetricRow[];
}

interface ChatLogItem {
  id: string;
  role: "user" | "ai";
  text: string;
  reasoningSteps?: MaintenanceCopilotCommandResponse["reasoningSteps"];
  openModule?: MaintenanceDrawerModule | null;
}

type DrawerTabKey = "chat" | "approvals" | "pulse";

/** 读取当日保存在本地的看板已核销事项 ID 列表。 */
function readTodayLocalDoneIds(slug: string, dateKey: string): string[] {
  if (typeof window === "undefined" || !slug) return [];
  try {
    const raw = window.localStorage.getItem(`siteforge:mc-done:${slug}:${dateKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

/** 持久化当日在看板中手动核销的事项 ID 列表。 */
function writeTodayLocalDoneIds(
  slug: string,
  dateKey: string,
  ids: ReadonlyArray<string>
): void {
  if (typeof window === "undefined" || !slug) return;
  try {
    const key = `siteforge:mc-done:${slug}:${dateKey}`;
    if (ids.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(ids));
    }
  } catch {
    // 忽略隐私模式或配额受限
  }
}

const AUTONOMY_OPTIONS: ReadonlyArray<AutonomyOption> = [
  {
    value: "suggest",
    label: "仅提议",
    tooltip: "仅提议：AI 负责巡检与起草方案，所有站内修改均由人工确认后再执行",
  },
  {
    value: "copilot",
    label: "半托管",
    tooltip: "半托管：日常巡检自动运行，高影响修复与策略调整先呈交人工拍板",
  },
  {
    value: "autopilot",
    label: "全自动",
    tooltip: "全自动 7×24：合规修复与爬虫策略自动执行，并自动保留撤销快照",
  },
];

const DAYS_OPTIONS = PERIOD_DAYS.map(value => ({ value, label: value + "天" }));

/** 方案 A 的 6 大 Bento 总览卡片配置（3×2 网格总览，点击任意卡原地切入全宽工作区并在顶部展开直切胶囊栏）。 */
const SIX_BOARD_TILES: ReadonlyArray<BoardTileConfig> = [
  {
    key: "analytics",
    name: "站点数据看板",
    shortName: "数据看板",
    specialistId: "bot",
    agentLabel: "数据与转化监测员",
    toneClass: "is-blue",
    quickPrompts: [
      { label: "全面巡检打分", prompt: "立即执行一次全面巡检并汇报站点最新得分与状态" },
      { label: "拦住训练爬虫", prompt: "帮我检查并拦截 AI 训练爬虫，同时保持搜索引用通道畅通" },
      { label: "汇总优先改进项", prompt: "基于当前数据看板帮我列出今天最该先改的 3 件事" },
    ],
  },
  {
    key: "studio",
    name: "长期对话与选区改版",
    shortName: "选区改版",
    specialistId: "design",
    agentLabel: "网页视觉设计师",
    toneClass: "is-violet",
    quickPrompts: [
      { label: "优化首页首屏表达", prompt: "结合当前选区改版画布，帮我诊断首页首屏转化表达与视觉层次" },
      { label: "检查待发布草稿", prompt: "汇总当前站点的改版候选状态与发布前检查项" },
      { label: "检查全站视觉一致性", prompt: "排查当前站点各页面的配色对比度、图幅与按钮一致性" },
    ],
  },
  {
    key: "seo-geo",
    name: "SEO/GEO 优化",
    shortName: "SEO/GEO",
    specialistId: "seo",
    agentLabel: "SEO/GEO 巡检员",
    toneClass: "is-red",
    quickPrompts: [
      { label: "修掉必改问题", prompt: "检查当前必改问题并准备修复方案" },
      { label: "复测 L1–L8 得分", prompt: "立即执行一次全面巡检并汇报 L1–L8 八层最新得分" },
      { label: "核查 AI 引用与 Schema", prompt: "排查产品 JSON-LD、hreflang 与 llms.txt 完整性" },
    ],
  },
  {
    key: "structure",
    name: "网站结构优化",
    shortName: "网站结构",
    specialistId: "struct",
    agentLabel: "站内结构架构师",
    toneClass: "is-cyan",
    quickPrompts: [
      { label: "补齐未收录页入口", prompt: "排查未收录和 0 抓取页面，给出站内结构补链方案" },
      { label: "诊断过深与孤岛页", prompt: "检查超过 3 跳的深层页面与孤岛页并建议导流入口" },
      { label: "核查多语种互链", prompt: "核对多语种页面的双向 hreflang 与目录层级一致性" },
    ],
  },
  {
    key: "articles",
    name: "文章发布",
    shortName: "文章发布",
    specialistId: "writer",
    agentLabel: "内容与 FAQ 主笔",
    toneClass: "is-amber",
    quickPrompts: [
      { label: "规划英文选型文章", prompt: "结合产品规格准备英文选型指南文章选题并给出大纲" },
      { label: "分析 AI 引用内容缺口", prompt: "结合零抓取页与产品卖点，推荐 3 篇高转化 B2B 技术文章选题" },
      { label: "复核文章事实溯源", prompt: "检查近期文章的参数引用与关联产品内链是否完整" },
    ],
  },
  {
    key: "flywheel",
    name: "巡检与 FAQ 飞轮",
    shortName: "巡检与 FAQ",
    specialistId: "writer",
    agentLabel: "流量与爬虫守门员",
    toneClass: "is-green",
    quickPrompts: [
      { label: "汇总待审 FAQ 草稿", prompt: "帮我梳理当前待审批的买家 FAQ 草稿及其核验依据" },
      { label: "执行死链与巡检", prompt: "立即执行一次全面巡检，确认全站死链与爬虫放行状态" },
      { label: "检查训练爬虫拦截", prompt: "帮我检查并拦截 AI 训练爬虫，同时保持搜索引用通道畅通" },
    ],
  },
];

const OVERVIEW_QUICK_PROMPTS: ReadonlyArray<{ label: string; prompt: string }> = [
  { label: "修掉必改问题", prompt: "检查当前必改问题并准备修复方案" },
  { label: "全面巡检打分", prompt: "立即执行一次全面巡检并汇报站点最新得分与状态" },
  { label: "补齐未收录页", prompt: "排查未收录和 0 抓取页面，带我进入站内结构补齐入口" },
  { label: "拦住训练爬虫", prompt: "帮我检查并拦截 AI 训练爬虫，同时保持搜索引用通道畅通" },
];

const MODULE_LABELS: Record<MaintenanceDrawerModule, string> = {
  analytics: "站点数据看板",
  studio: "长期对话与选区改版",
  "seo-geo": "SEO/GEO 优化",
  structure: "网站结构优化",
  articles: "文章发布",
  flywheel: "巡检与 FAQ 飞轮",
  "self-operate": "运营提案队列",
};

const RISK_TIER_LABELS: Record<CopilotExceptionCard["riskTier"], string> = {
  L0: "L0 只读",
  L1: "L1 可撤销",
  L2: "L2 需复核",
};

const SEVERITY_LABELS: Record<CopilotExceptionCard["severity"], string> = {
  critical: "必改阻断",
  warning: "需关注",
  info: "优化建议",
};

const AUTO_SWITCH_PROMPT_PATTERN =
  /打开|画布|改首页|进入|切到|切换|写.*文章|选型文章|未收录|0\s*抓取|补齐.*入口|站内结构/;

/** 返回 6+1 专项板块对应的语义矢量图标。 */
function renderModuleIcon(key: MaintenanceDrawerModule, size = 16): React.ReactNode {
  switch (key) {
    case "analytics":
      return <BarChart3 size={size} aria-hidden="true" />;
    case "studio":
      return <Palette size={size} aria-hidden="true" />;
    case "seo-geo":
      return <ScanSearch size={size} aria-hidden="true" />;
    case "structure":
      return <GitFork size={size} aria-hidden="true" />;
    case "articles":
      return <FileText size={size} aria-hidden="true" />;
    case "flywheel":
      return <RefreshCw size={size} aria-hidden="true" />;
    case "self-operate":
      return <ClipboardCheck size={size} aria-hidden="true" />;
  }
}

/** 格式化在线率百分比，兼容后端返回 0..1 比率或 0..100 百分数。 */
function formatUptimeRatio(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio < 0) return "—";
  const pct = ratio <= 1 ? ratio * 100 : ratio;
  const rounded = Math.round(pct * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

/** 格式化平均响应耗时。 */
function formatTtfbMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "待测";
  return `${Math.round(ms)}ms`;
}

/** 将活动脉搏时间戳格式化为紧凑的 HH:mm:ss。 */
function formatPulseTime(raw: string): string {
  if (!raw) return "--:--:--";
  if (/^\d{2}:\d{2}:\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.slice(0, 8);
  return parsed.toLocaleTimeString("zh-CN", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** 判断某项拍板动作是否需要管理员变更权限。 */
function requiresAdminMutation(actionKind: CopilotActionKind): boolean {
  return actionKind !== "run_probe" && actionKind !== "open_module";
}

/** 默认在值守大屏查看数据、派单和复核待办，工作台提供各板块的完整工具。 */
export function SiteMissionControlView({
  demoMode,
  onDemoChange,
  onOpenAnalytics,
  selectedSiteSlug,
  site,
  session,
  days,
  onDaysChange,
  activeModule,
  onSelectModule,
  renderWorkspacePanel,
  panelToolbarExtra,
  onAnalyticsSynced,
  onSiteChanged,
}: SiteMissionControlViewProps) {
  const commandInputId = useId();
  const commandInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const reqSeqRef = useRef(0);
  const [todayDateKey, setTodayDateKey] = useState(() => getTodayDateKey());
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [entryIssueId, setEntryIssueId] = useState<string>();
  const onWall = !workspaceOpen && activeModule !== "self-operate";

  /** 长时间投屏跨过本地午夜后，切换到新一天的任务记录。 */
  useEffect(() => {
    const updateDay = () => setTodayDateKey(getTodayDateKey());
    const timer = window.setInterval(updateDay, 60_000);
    document.addEventListener("visibilitychange", updateDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", updateDay);
    };
  }, []);

  useEffect(() => {
    if (entryIssueId && workspaceOpen) setEntryIssueId(undefined);
  }, [entryIssueId, workspaceOpen]);

  const [state, setState] = useState<MaintenanceCopilotStateResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");

  const [activeExceptionId, setActiveExceptionId] = useState<string | null>(null);
  const [pinnedException, setPinnedException] =
    useState<CopilotExceptionCard | null>(null);

  const [promptValue, setPromptValue] = useState<string>("");
  const [submittingCommand, setSubmittingCommand] = useState<boolean>(false);
  const [executingActionId, setExecutingActionId] = useState<string | null>(null);
  const [switchingAutonomy, setSwitchingAutonomy] =
    useState<MaintenanceAutonomyMode | null>(null);
  const [probing, setProbing] = useState<boolean>(false);
  const [undoing, setUndoing] = useState<boolean>(false);

  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTabKey>("chat");
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [boardViewMode, setBoardViewMode] = useState<BoardViewMode>("kanban");
  const [boardModuleFilter, setBoardModuleFilter] =
    useState<BoardModuleFilter>("all");
  const [issueFilter, setIssueFilter] = useState<TodayPriorityFilter>("all");
  const [localDoneIds, setLocalDoneIds] = useState<string[]>([]);
  const [healthChartMode, setHealthChartMode] = useState<HealthChartMode>("trend");
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [chatLogs, setChatLogs] = useState<ChatLogItem[]>([
    {
      id: "welcome",
      role: "ai",
      text: "欢迎使用 AI 运营看板：可在四列泳道看板中直接追踪今日阻断、优化与审批事项，点击下方 6 大板块卡片页内全宽切换（零跳转），底部悬浮对话栏始终跟随。",
    },
  ]);

  const isAdmin = session.role === "admin";
  const canExecuteAdminActions = state?.canExecuteAdminActions ?? isAdmin;

  /** 拉取当前站点 5 专家 AI 运营看板实时状态快照并同步外层看板数据。 */
  const loadCopilotState = useCallback(
    async (targetDays = days) => {
      if (!selectedSiteSlug) return;
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setError("");
      try {
        const res = await fetchMaintenanceCopilotState(selectedSiteSlug, targetDays);
        if (reqSeqRef.current !== seq) return;
        setState(res);
        onAnalyticsSynced?.(res.analytics, !!res.wallOrders?.length);
      } catch (err) {
        if (reqSeqRef.current !== seq) return;
        setError(
          err instanceof Error ? err.message : "加载 AI 运营看板状态失败"
        );
      } finally {
        if (reqSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    [days, onAnalyticsSynced, selectedSiteSlug]
  );

  useEffect(() => {
    // 切站时由外层 key 重建，切换日期时保留已打开的分析模块和上次成功快照。
    setPinnedException(null);
    setActiveExceptionId(null);
    setDrawerOpen(false);
    setIssueFilter("all");
    setBoardModuleFilter("all");
    setHoveredTrendIdx(null);
    void loadCopilotState(days);
    return () => {
      reqSeqRef.current += 1;
    };
  }, [days, loadCopilotState, selectedSiteSlug]);

  useEffect(() => {
    setLocalDoneIds(readTodayLocalDoneIds(selectedSiteSlug, todayDateKey));
  }, [selectedSiteSlug, todayDateKey]);

  /** 全屏专注看板模式下锁定底层页面滚动，避免出现双滚动条。 */
  useEffect(() => {
    if (!focusMode) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [focusMode]);

  /** 支持 Ctrl+K / Cmd+K 快捷聚焦底部悬浮 AI 对话输入框，以及 Esc 优先收起抽屉或退出专注模式。 */
  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (onWall) return;
        event.preventDefault();
        window.requestAnimationFrame(() => commandInputRef.current?.focus());
        return;
      }
      if (event.key === "Escape") {
        if (drawerOpen) {
          setDrawerOpen(false);
        } else if (focusMode) {
          setFocusMode(false);
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [drawerOpen, focusMode, onWall]);

  /** 新消息到达时自动滚动对话区至最新一条。 */
  useEffect(() => {
    if (!drawerOpen || drawerTab !== "chat") return;
    const box = chatScrollRef.current;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  }, [chatLogs, drawerOpen, drawerTab]);

  /** 合并后端异常列表与对话刚生成的待拍板建议卡片。 */
  const effectiveExceptions = useMemo<CopilotExceptionCard[]>(() => {
    const base = state?.exceptions ?? [];
    if (!pinnedException) return base;
    if (base.some((item) => item.id === pinnedException.id)) return base;
    return [pinnedException, ...base];
  }, [pinnedException, state?.exceptions]);

  const activeExceptionIndex = useMemo(() => {
    if (effectiveExceptions.length === 0) return -1;
    if (activeExceptionId) {
      const idx = effectiveExceptions.findIndex((item) => item.id === activeExceptionId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [activeExceptionId, effectiveExceptions]);

  const activeException =
    activeExceptionIndex >= 0 ? effectiveExceptions[activeExceptionIndex] : null;

  const activeTileConfig = useMemo<BoardTileConfig | null>(() => {
    if (!activeModule || activeModule === "self-operate") return null;
    return SIX_BOARD_TILES.find((item) => item.key === activeModule) ?? null;
  }, [activeModule]);

  const activeSpecialistId: MaintenanceSpecialistId =
    activeTileConfig?.specialistId ?? "seo";

  const specialistById = useMemo(() => {
    const map = new Map<MaintenanceSpecialistId, SpecialistAgentState>();
    for (const item of state?.specialists ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [state?.specialists]);

  /** 向后端指挥塔提交统一指令，并同步刷新本地状态与外层看板数据。 */
  const invokeCopilotCommand = useCallback(
    async (
      payload: MaintenanceCopilotCommandRequest,
      options?: { notifySiteChanged?: boolean }
    ): Promise<MaintenanceCopilotCommandResponse> => {
      const res = await sendMaintenanceCopilotCommand(selectedSiteSlug, {
        ...payload,
        days,
      });
      setState(res.state);
      onAnalyticsSynced?.(res.state.analytics);
      if (options?.notifySiteChanged || res.executed) {
        onSiteChanged?.();
      }
      return res;
    },
    [days, onAnalyticsSynced, onSiteChanged, selectedSiteSlug]
  );

  /** 切换 3 档 AI 托管自主度（仅提议 / 半托管 / 全自动）。 */
  const handleSetAutonomy = useCallback(
    async (nextMode: MaintenanceAutonomyMode) => {
      if (!canExecuteAdminActions) return;
      if (state?.autonomyMode === nextMode || switchingAutonomy) return;
      setSwitchingAutonomy(nextMode);
      try {
        const res = await invokeCopilotCommand(
          { action: "set_autonomy", autonomyMode: nextMode },
          { notifySiteChanged: true }
        );
        const label =
          AUTONOMY_OPTIONS.find((item) => item.value === nextMode)?.label ?? nextMode;
        message.success(res.reply || `已切换为「${label}」模式`);
      } catch (err) {
        message.error(err instanceof Error ? err.message : "切换托管模式失败");
      } finally {
        setSwitchingAutonomy(null);
      }
    },
    [canExecuteAdminActions, invokeCopilotCommand, state?.autonomyMode, switchingAutonomy]
  );

  /** 触发一次整站全面巡检并刷新八层体检与爬虫状态。 */
  const handleRunFullProbe = useCallback(async () => {
    if (probing) return;
    setProbing(true);
    try {
      const res = await invokeCopilotCommand(
        { action: "execute", actionKind: "run_probe" },
        { notifySiteChanged: true }
      );
      setChatLogs((prev) => [
        ...prev,
        {
          id: `probe-${Date.now()}`,
          role: "ai",
          text: res.reply || "全面巡检已完成，6 大板块实时体征已更新。",
          reasoningSteps: res.reasoningSteps,
          openModule: res.openDrawerModule ?? null,
        },
      ]);
      message.success(res.reply || "全面巡检已完成，站点数据已刷新");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "全面巡检执行失败");
    } finally {
      setProbing(false);
    }
  }, [invokeCopilotCommand, probing]);

  /** 切换人工拍板卡片的上一条或下一条。 */
  const handleStepException = useCallback(
    (delta: number) => {
      if (effectiveExceptions.length <= 1) return;
      const nextIdx =
        (activeExceptionIndex + delta + effectiveExceptions.length) %
        effectiveExceptions.length;
      const target = effectiveExceptions[nextIdx];
      if (target) {
        setActiveExceptionId(target.id);
      }
    },
    [activeExceptionIndex, effectiveExceptions]
  );

  /** 批准并执行当前人工拍板台展示的修复或策略提案。 */
  const handleApproveException = useCallback(
    async (card: CopilotExceptionCard) => {
      if (card.actionKind === "open_module") {
        const target = card.targetModule ?? "analytics";
        onSelectModule(target);
        setDrawerOpen(false);
        return;
      }
      if (!canExecuteAdminActions && requiresAdminMutation(card.actionKind)) {
        message.warning("当前为租户只读视角，仅管理员可执行站内修改");
        return;
      }
      setExecutingActionId(card.id);
      try {
        const res = await invokeCopilotCommand(
          {
            action: "execute",
            exceptionId: card.id,
            actionKind: card.actionKind,
            proposalId: card.proposalId,
            targetModule: card.targetModule,
            botPolicyPatch: card.botPolicyPatch,
            confirm: true,
          },
          { notifySiteChanged: true }
        );
        setPinnedException(null);
        setActiveExceptionId(null);
        setChatLogs((prev) => [
          ...prev,
          {
            id: `exec-${Date.now()}`,
            role: "ai",
            text: res.reply || `已批准并执行「${card.title}」`,
            reasoningSteps: res.reasoningSteps,
            openModule: res.openDrawerModule ?? null,
          },
        ]);
        setDrawerTab("chat");
        message.success(res.reply || "已批准并执行完成");
        if (res.openDrawerModule) {
          onSelectModule(res.openDrawerModule);
        }
      } catch (err) {
        message.error(err instanceof Error ? err.message : "执行拍板操作失败");
      } finally {
        setExecutingActionId(null);
      }
    },
    [canExecuteAdminActions, invokeCopilotCommand, onSelectModule]
  );

  /** 一键撤销最近一次留有快照的策略或修复变更。 */
  const handleUndoLast = useCallback(async () => {
    if (!canExecuteAdminActions || !state?.hasUndoSnapshot || undoing) return;
    setUndoing(true);
    try {
      const res = await invokeCopilotCommand(
        { action: "undo" },
        { notifySiteChanged: true }
      );
      setPinnedException(null);
      setChatLogs((prev) => [
        ...prev,
        {
          id: `undo-${Date.now()}`,
          role: "ai",
          text: res.reply || "已撤销最近一次修改并恢复快照。",
        },
      ]);
      message.success(res.reply || "已撤销最近一次修改并恢复快照");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "撤销操作失败");
    } finally {
      setUndoing(false);
    }
  }, [canExecuteAdminActions, invokeCopilotCommand, state?.hasUndoSnapshot, undoing]);

  /** 通过底部悬浮对话栏向 5 人专家团队派发自然语言任务，并在需要时自动原地切换对应板块。 */
  const handleDispatchPrompt = useCallback(
    async (rawPrompt: string) => {
      const trimmed = rawPrompt.trim();
      if (!trimmed || submittingCommand) return;
      setSubmittingCommand(true);
      setDrawerOpen(true);
      setDrawerTab("chat");
      setChatLogs((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          role: "user",
          text: trimmed,
        },
      ]);
      setPromptValue("");

      try {
        const res = await invokeCopilotCommand({
          action: "dispatch",
          prompt: trimmed,
          specialistId: activeSpecialistId,
        });
        setChatLogs((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "ai",
            text: res.reply || "已派发给对应 AI 专员处理。",
            reasoningSteps: res.reasoningSteps,
            openModule: res.openDrawerModule ?? null,
          },
        ]);
        if (res.pendingAction) {
          setPinnedException(res.pendingAction);
          setActiveExceptionId(res.pendingAction.id);
          setDrawerTab("approvals");
        }
        if (
          res.openDrawerModule &&
          !res.needsApproval &&
          AUTO_SWITCH_PROMPT_PATTERN.test(trimmed)
        ) {
          onSelectModule(res.openDrawerModule);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "指令派发失败";
        setChatLogs((prev) => [
          ...prev,
          { id: `err-${Date.now()}`, role: "ai", text: `派单遇到异常：${msg}` },
        ]);
        message.error(msg);
      } finally {
        setSubmittingCommand(false);
      }
    },
    [activeSpecialistId, invokeCopilotCommand, onSelectModule, submittingCommand]
  );

  /** 提交底部悬浮对话表单。 */
  const handleFormSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void handleDispatchPrompt(promptValue);
    },
    [handleDispatchPrompt, promptValue]
  );

  /** 为 6 大板块卡片与顶栏胶囊提取真实业务数据（核心指标、真实趋势条与 3 条关键运行摘要，彻底替代静态功能介绍）。 */
  const tileLiveMetrics = useMemo<
    Record<Exclude<MaintenanceDrawerModule, "self-operate">, BoardTileLiveSummary>
  >(() => {
    const analytics = state?.analytics;
    const layers = analytics?.eightLayer.layers ?? [];
    const weightedScore =
      analytics?.eightLayer.weightedScore ?? state?.overallScore ?? site?.geo_score ?? 0;
    const blockerCount = layers.reduce((sum, layer) => sum + layer.blockerCount, 0);
    const warningCount = layers.reduce((sum, layer) => sum + layer.warningCount, 0);
    const passedLayers = layers.filter((layer) => layer.blockerCount === 0 && layer.score >= 70).length;
    const weakestLayer =
      layers.length > 0
        ? [...layers].sort((a, b) => a.score - b.score)[0]
        : null;

    const structure = analytics?.structure;
    const collected = analytics?.dataSources.telemetry.collected;
    const zeroCrawlCount = collected ? analytics.zeroCrawlPageTotal : 0;
    const totalPages = structure?.totalPages ?? state?.totalPages ?? site?.pages_count ?? 0;
    const productsCount = site?.products_count ?? 0;
    const localesText = (site?.locales ?? ["en", "zh"]).map((l) => l.toUpperCase()).join(" / ");

    const dailyCrawlers = analytics?.dailyCrawlers ?? [];
    const recentCrawlers = dailyCrawlers.slice(-7);
    const totalBotHits = dailyCrawlers.reduce((sum, b) => sum + b.botHits, 0);
    const searchCitationHits = dailyCrawlers.reduce((sum, b) => sum + b.searchCitationHits, 0);
    const aiTrainingHits = dailyCrawlers.reduce((sum, b) => sum + b.aiTrainingHits, 0);
    const maxCrawlerHits = Math.max(1, ...recentCrawlers.map((b) => b.totalHits));

    const inquiriesTotal = analytics?.inquiryAttribution.total ?? site?.inquiries_count ?? 0;
    const inquiries30d = analytics?.inquiryAttribution.last30d ?? 0;
    const topInquirySource = analytics?.inquiryAttribution.bySource[0];

    const publishedArticles = site?.published_articles_count ?? 0;
    const pendingFaqs = site?.pending_faq_drafts_count ?? 0;
    const pendingOps = isAdmin ? (site?.pending_ops_proposals_count ?? 0) : 0;
    const hasDraft = Boolean(site?.candidate_id || site?.forge_candidate);
    const uptimeLabel = state && hasServiceSample(state.analytics) ? formatUptimeRatio(state.uptimeRatio) : "待测";
    const ttfbLabel = state ? formatTtfbMs(state.avgTtfbMs) : "待测";

    const designSpec = specialistById.get("design");
    const seoSpec = specialistById.get("seo");
    const writerSpec = specialistById.get("writer");
    const botSpec = specialistById.get("bot");

    const historyEvents = analytics?.history.events ?? [];
    const latestArticleEvent = historyEvents.find((ev) => ev.source === "article");
    const latestDesignEvent = historyEvents.find(
      (ev) => ev.source === "deployment" || ev.source === "build"
    );
    const firstSeoException = (state?.exceptions ?? []).find(
      (ex) => ex.specialistId === "seo"
    );
    const botPolicy = analytics?.botPolicy;
    const blockedTrainingCount = botPolicy
      ? [
          botPolicy.allowGptBot,
          botPolicy.allowClaudeBot,
          botPolicy.allowGoogleExtended,
          botPolicy.allowApplebotExtended,
          botPolicy.allowCcBot,
          botPolicy.allowBytespider,
        ].filter((allowed) => !allowed).length
      : 0;
    const allTrainingBlocked = Boolean(botPolicy && blockedTrainingCount === 6);
    const liveCheck = analytics?.dataSources.liveCheck;

    const seoSparkBars: OverviewSparkBar[] =
      layers.length > 0
        ? layers.map((layer) => ({
            heightPct: Math.max(20, Math.min(100, Math.round(layer.score))),
            tone:
              layer.blockerCount > 0 || layer.score < 65
                ? "danger"
                : layer.score < 85
                  ? "warn"
                  : "ok",
          }))
        : [80, 82, 85, 84, 86, 88, 90].map((v) => ({ heightPct: v, tone: "default" }));

    const analyticsSparkBars: OverviewSparkBar[] =
      recentCrawlers.length > 0
        ? recentCrawlers.map((b, idx) => ({
            heightPct: Math.max(18, Math.round((b.totalHits / maxCrawlerHits) * 100)),
            tone: idx === recentCrawlers.length - 1 ? "hi" : "default",
          }))
        : [42, 54, 60, 66, 72, 80, 88].map((v, idx) => ({
            heightPct: v,
            tone: idx === 6 ? "hi" : "default",
          }));

    const structureDepthBars: OverviewSparkBar[] = (() => {
      const nodes = structure?.nodes ?? [];
      if (nodes.length === 0) {
        return [90, 75, 45, 22].map((v) => ({ heightPct: v, tone: "default" }));
      }
      const counts = [0, 0, 0, 0];
      for (const n of nodes) {
        if (n.depth <= 1) counts[0] += 1;
        else if (n.depth === 2) counts[1] += 1;
        else if (n.depth === 3) counts[2] += 1;
        else counts[3] += 1;
      }
      const maxC = Math.max(1, ...counts);
      return counts.map((c, idx) => ({
        heightPct: Math.max(16, Math.round((c / maxC) * 100)),
        tone: idx === 3 && c > 0 ? "danger" : idx <= 1 ? "ok" : "default",
      }));
    })();

    const pendingFactsCount = site?.pending_facts?.length ?? 0;
    const fixableCount = site?.seo_fixable_count ?? 0;
    const commercialHealthy =
      structure?.commercialPageTypes.filter((c) => c.healthy).length ?? 0;
    const commercialTotal = structure?.commercialPageTypes.length ?? 0;

    return {
      analytics: {
        statusText: analytics?.lifecycle.label ?? (weightedScore >= 85 ? "运行健康" : "持续优化"),
        statusTone:
          weightedScore >= 85 ? "is-ok" : weightedScore >= 65 ? "is-warn" : "is-danger",
        kpiVal: `${weightedScore} 分`,
        kpiSub: `${state?.grade ?? "A"} 级 · 在线率 ${uptimeLabel} · ${ttfbLabel}`,
        pillCount: 0,
        pillAlert: false,
        sparkBars: analyticsSparkBars,
        rows: [
          {
            label: "站点资产",
            value: `${totalPages} 页 · ${productsCount} 款产品 · ${localesText}`,
          },
          {
            label: `近 ${days} 天抓取`,
            value:
              totalBotHits > 0
                ? `爬虫 ${totalBotHits} 次（搜索引用 ${searchCitationHits} · 训练 ${aiTrainingHits}）`
                : "暂无外部爬虫记录，建议执行探针体检",
            tone: totalBotHits > 0 ? "blue" : "warn",
          },
          {
            label: "有效询盘",
            value:
              inquiriesTotal > 0
                ? `累计 ${inquiriesTotal} 条（近 30 天 ${inquiries30d}${topInquirySource ? ` · ${topInquirySource.label}` : ""}）`
                : "近 30 天 0 条询盘 · 待增强转化入口",
            tone: inquiries30d > 0 ? "ok" : "default",
          },
        ],
      },
      studio: {
        statusText: hasDraft ? "有待审草稿" : "线上已同步",
        statusTone: hasDraft ? "is-blue" : "is-ok",
        kpiVal: hasDraft ? "待发布候选" : (analytics?.history.currentVersionLabel || "已发布"),
        kpiSub: `累计发布 ${analytics?.history.releasesCount ?? 0} 次 · 运行 ${analytics?.history.runningDays ?? 0} 天`,
        pillCount: hasDraft ? 1 : 0,
        pillAlert: false,
        sparkBars: [
          { heightPct: site?.skill_quality?.total_score ?? 85, tone: "ok" },
          { heightPct: hasDraft ? 92 : 70, tone: hasDraft ? "hi" : "default" },
          { heightPct: pendingFactsCount > 0 ? 45 : 95, tone: pendingFactsCount > 0 ? "warn" : "ok" },
          { heightPct: 84, tone: "default" },
        ],
        rows: [
          {
            label: "版本状态",
            value: hasDraft
              ? `存在待审候选（${site?.forge_candidate ? "源码候选" : site?.candidate_id?.slice(0, 12) || "设计草稿"}）`
              : latestDesignEvent
                ? `最近发布：${latestDesignEvent.title}（${latestDesignEvent.date}）`
                : "线上与草稿一致，随时可开启选区改版",
            tone: hasDraft ? "blue" : "ok",
          },
          {
            label: "页面质量",
            value: site?.skill_quality
              ? `精修评分 ${site.skill_quality.total_score} 分 · 待补资料 ${pendingFactsCount} 项`
              : `待补企业资料 ${pendingFactsCount} 项 · 定制文件 ${site?.customized_files_count ?? 0} 个`,
            tone: pendingFactsCount > 0 ? "warn" : "ok",
          },
          {
            label: "设计师聚焦",
            value: designSpec?.headline || designSpec?.evidence[0] || "支持画布选区局部重做与视觉精修",
          },
        ],
      },
      "seo-geo": {
        statusText: blockerCount > 0 ? `${blockerCount} 项待修` : "无阻断项",
        statusTone: blockerCount > 0 ? "is-danger" : "is-ok",
        kpiVal: `${weightedScore} 分`,
        kpiSub:
          layers.length > 0
            ? `L1–L8 过关 ${passedLayers}/${layers.length} 层 · 警告 ${warningCount} 项`
            : `${state?.grade ?? "A"} 级评级`,
        pillCount: blockerCount,
        pillAlert: blockerCount > 0,
        sparkBars: seoSparkBars,
        rows: [
          {
            label: "首要短板",
            value: weakestLayer
              ? `${weakestLayer.id} ${weakestLayer.name}（${weakestLayer.score} 分）`
              : "全部 8 层指标均衡通过",
            tone:
              weakestLayer && (weakestLayer.blockerCount > 0 || weakestLayer.score < 70)
                ? "danger"
                : "ok",
          },
          {
            label: "待修统计",
            value: `必改阻断 ${blockerCount} 项 · 警告 ${warningCount} 项 · 可一键修复 ${fixableCount} 项`,
            tone: blockerCount > 0 ? "danger" : fixableCount > 0 ? "warn" : "ok",
          },
          {
            label: "优先动作",
            value: firstSeoException?.title || seoSpec?.headline || "八层探针已就绪，可随时执行复测",
          },
        ],
      },
      structure: {
        statusText: !collected ? "访问未采集" : zeroCrawlCount > 0 ? `${zeroCrawlCount} 页未触达` : "全部已触达",
        statusTone: !collected ? "is-blue" : zeroCrawlCount > 0 ? "is-warn" : "is-ok",
        kpiVal: `${totalPages} 页`,
        kpiSub: `最大深度 ${structure?.maxDepth ?? 0} 跳 · 孤岛 ${structure?.orphanPages.length ?? 0} 页`,
        pillCount: zeroCrawlCount,
        pillAlert: false,
        sparkBars: structureDepthBars,
        rows: [
          {
            label: "触达与深度",
            value: `${collected ? `未触达 ${zeroCrawlCount} 页` : "等待采集"} · 超 3 跳 ${structure?.deepPages.length ?? 0} 页 · 均入链 ${(structure?.avgInboundLinks ?? 0).toFixed(1)}`,
            tone: zeroCrawlCount > 0 || (structure?.deepPages.length ?? 0) > 0 ? "warn" : "ok",
          },
          {
            label: "多语与骨架",
            value: `Hreflang 互链 ${Math.round((structure?.hreflangReciprocalRate ?? 1) * 100)}%${commercialTotal > 0 ? ` · 商业页型 ${commercialHealthy}/${commercialTotal}` : ""}`,
            tone: (structure?.hreflangReciprocalRate ?? 1) >= 0.95 ? "ok" : "warn",
          },
          {
            label: "首条建议",
            value:
              structure?.recommendations[0]?.title ||
              (collected && analytics?.zeroCrawlPages[0]
                ? `待引流页面：${analytics.zeroCrawlPages[0]}`
                : "全站导航与正文内链拓扑健康"),
          },
        ],
      },
      articles: {
        statusText: publishedArticles > 0 ? `已发 ${publishedArticles} 篇` : "待发首篇",
        statusTone: publishedArticles > 0 ? "is-ok" : "is-warn",
        kpiVal: `${publishedArticles} 篇`,
        kpiSub: `覆盖 ${productsCount} 款产品 · ${localesText} 语种`,
        pillCount: 0,
        pillAlert: false,
        sparkBars: [
          { heightPct: Math.min(100, Math.max(20, publishedArticles * 16)), tone: publishedArticles > 0 ? "ok" : "warn" },
          { heightPct: Math.min(100, Math.max(24, productsCount * 4)), tone: "default" },
          { heightPct: zeroCrawlCount > 0 ? 78 : 40, tone: zeroCrawlCount > 0 ? "hi" : "default" },
          { heightPct: 68, tone: "default" },
        ],
        rows: [
          {
            label: "最新发布",
            value: latestArticleEvent
              ? `${latestArticleEvent.title}（${latestArticleEvent.date}）`
              : "当前 0 篇已发文章，建议优先上线核心选型指南",
            tone: latestArticleEvent ? "ok" : "warn",
          },
          {
            label: "选题缺口",
            value:
              zeroCrawlCount > 0
                ? `${zeroCrawlCount} 个 未触达页可结合行业指南文章做内链导流`
                : `可围绕 ${productsCount} 款在册产品扩展长尾选型与对比文`,
            tone: zeroCrawlCount > 0 ? "blue" : "default",
          },
          {
            label: "主笔状态",
            value: writerSpec?.headline || writerSpec?.evidence[0] || "已就绪，支持一键多语种成文与排版",
          },
        ],
      },
      flywheel: {
        statusText: pendingFaqs > 0 ? `${pendingFaqs} 条 FAQ 待审` : "巡检正常",
        statusTone: pendingFaqs > 0 ? "is-blue" : "is-ok",
        kpiVal: pendingFaqs > 0 ? `${pendingFaqs} 条待审` : `在线 ${uptimeLabel}`,
        kpiSub:
          liveCheck?.last
            ? `上次拨测${liveCheck.last.ok ? "通过" : "异常"} · 响应 ${ttfbLabel}`
            : `平均响应 ${ttfbLabel} · 实时守护中`,
        pillCount: pendingFaqs,
        pillAlert: false,
        sparkBars: [
          { heightPct: Math.max(24, Math.round((state?.uptimeRatio ?? 1) * 100)), tone: "ok" },
          { heightPct: allTrainingBlocked ? 92 : Math.max(30, blockedTrainingCount * 15), tone: allTrainingBlocked ? "ok" : "warn" },
          { heightPct: pendingFaqs > 0 ? 85 : 35, tone: pendingFaqs > 0 ? "hi" : "default" },
          { heightPct: pendingOps > 0 ? 76 : 30, tone: pendingOps > 0 ? "hi" : "default" },
        ],
        rows: [
          {
            label: "爬虫分流",
            value: botPolicy
              ? `搜索引用${botPolicy.oaiSearchBotAllowed ? "已放行" : "受限"} · 训练爬虫已拦 ${blockedTrainingCount}/6`
              : "默认放行搜索引用并监测训练爬虫",
            tone: allTrainingBlocked ? "ok" : "warn",
          },
          {
            label: "待审飞轮",
            value: `待审 FAQ ${pendingFaqs} 条${isAdmin ? ` · 待审运营提案 ${pendingOps} 条` : ""}`,
            tone: pendingFaqs > 0 || pendingOps > 0 ? "blue" : "ok",
          },
          {
            label: "守护结论",
            value: botSpec?.headline || botSpec?.metricText || "四周期巡检与 FAQ 飞轮正常运行",
          },
        ],
      },
    };
  }, [days, isAdmin, site, specialistById, state]);

  const siteTitle = state?.siteName ?? site?.name ?? selectedSiteSlug;
  const overallScore = state?.overallScore ?? site?.geo_score ?? 0;
  const scoreTone =
    overallScore >= 85 ? "is-good" : overallScore >= 65 ? "is-warn" : "is-danger";
  const uptimeText = state && hasServiceSample(state.analytics) ? formatUptimeRatio(state.uptimeRatio) : "待测";
  const ttfbText = state ? formatTtfbMs(state.avgTtfbMs) : "待测";
  const currentSite = state?.wallSite ?? site;
  const pendingOpsCount = isAdmin ? (currentSite?.pending_ops_proposals_count ?? 0) : 0;

  /** 组装真实健康度历史趋势数据。 */
  const healthTrendMeta = useMemo(
    () => buildHealthTrendMeta(state?.analytics, overallScore),
    [overallScore, state?.analytics]
  );

  /** 汇总跨板块真实问题、待审批项与今日已完成事项。 */
  const todayPriorityIssues = useMemo<TodayIssueItem[]>(
    () =>
      buildTodayPriorityIssues({
        exceptions: effectiveExceptions,
        analytics: state?.analytics,
        site: currentSite,
        isAdmin,
        pendingOpsCount,
        localDoneIds,
        todayDateKey,
      }),
    [
      effectiveExceptions,
      isAdmin,
      localDoneIds,
      pendingOpsCount,
      currentSite,
      state?.analytics,
      todayDateKey,
    ]
  );

  const issueCounts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let todo = 0;
    for (const item of todayPriorityIssues) {
      if (item.kanbanColumn === "done") continue;
      if (item.severity === "critical") critical += 1;
      else if (item.severity === "warning") warning += 1;
      else todo += 1;
    }
    return { all: critical + warning + todo, critical, warning, todo };
  }, [todayPriorityIssues]);

  /** 将纯诊断或待办事项标记为今日已核销（按站点与当日持久化在本地）。 */
  const handleMarkIssueDone = useCallback(
    (issue: TodayIssueItem) => {
      setLocalDoneIds((prev) => {
        if (prev.includes(issue.id)) return prev;
        const next = [...prev, issue.id];
        writeTodayLocalDoneIds(selectedSiteSlug, todayDateKey, next);
        return next;
      });
      message.success(`已归入「今日已完成」：${issue.title}`);
    },
    [selectedSiteSlug, todayDateKey]
  );

  /** 将今日手动核销的卡片恢复回原有待办泳道。 */
  const handleReopenIssue = useCallback(
    (issueId: string) => {
      setLocalDoneIds((prev) => {
        if (!prev.includes(issueId)) return prev;
        const next = prev.filter((id) => id !== issueId);
        writeTodayLocalDoneIds(selectedSiteSlug, todayDateKey, next);
        return next;
      });
      message.info("已将该卡片移回待办泳道");
    },
    [selectedSiteSlug, todayDateKey]
  );

  /** 一键清空当前站点今日手动核销记录。 */
  const handleClearLocalDone = useCallback(() => {
    setLocalDoneIds([]);
    writeTodayLocalDoneIds(selectedSiteSlug, todayDateKey, []);
    message.info("已重置今日手动核销记录");
  }, [selectedSiteSlug, todayDateKey]);

  /** 拖拽含真实站内写操作的提案卡片至完成列时，安全拉起人工拍板确认而非跳过审批。 */
  const handleRequestApprovalForDrop = useCallback(
    (issue: TodayIssueItem) => {
      if (!issue.exceptionCard) return;
      if (
        !canExecuteAdminActions &&
        requiresAdminMutation(issue.exceptionCard.actionKind)
      ) {
        message.warning("当前为租户只读视角，仅系统管理员可批准执行站内修改");
        return;
      }
      setPinnedException(issue.exceptionCard);
      setActiveExceptionId(issue.exceptionCard.id);
      setDrawerTab("approvals");
      setDrawerOpen(true);
      message.info("该事项涉及真实站内修改，请先在拍板台确认后执行");
    },
    [canExecuteAdminActions]
  );

  /** 执行单条卡片的主操作（打开拍板审批、发起 AI 修复或原地切入对应板块）。 */
  const handleTodayIssuePrimaryAction = useCallback(
    (issue: TodayIssueItem) => {
      if (issue.exceptionCard) {
        if (
          issue.exceptionCard.actionKind !== "open_module" &&
          !canExecuteAdminActions &&
          requiresAdminMutation(issue.exceptionCard.actionKind)
        ) {
          onSelectModule(issue.targetModule);
          return;
        }
        setPinnedException(issue.exceptionCard);
        setActiveExceptionId(issue.exceptionCard.id);
        setDrawerTab("approvals");
        setDrawerOpen(true);
        return;
      }
      if (issue.aiPrompt) {
        void handleDispatchPrompt(issue.aiPrompt);
        return;
      }
      onSelectModule(issue.targetModule);
    },
    [canExecuteAdminActions, handleDispatchPrompt, onSelectModule]
  );

  /** 计算顶部健康度环形仪表盘的周长与进度偏移量。 */
  const gaugeMetrics = useMemo(() => {
    const radius = 44;
    const circumference = 2 * Math.PI * radius;
    const clamped = Math.max(0, Math.min(100, overallScore));
    const offset = circumference * (1 - clamped / 100);
    return {
      radius,
      circumference,
      offset,
      strokeColor: getScoreColor(clamped),
    };
  }, [overallScore]);

  /** 生成健康趋势折线图坐标、路径与面积数据。 */
  const trendChartGeometry = useMemo(() => {
    const pts = healthTrendMeta.points;
    const width = 420;
    const height = 148;
    const padL = 30;
    const padR = 16;
    const padT = 14;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const minY = Math.max(0, Math.min(50, ...pts.map((p) => p.score)) - 10);
    const maxY = 100;
    const spanY = Math.max(20, maxY - minY);

    const coords = pts.map((p, idx) => {
      const cx =
        pts.length === 1
          ? padL + plotW * 0.5
          : padL + (idx / (pts.length - 1)) * plotW;
      const cy = padT + (1 - (p.score - minY) / spanY) * plotH;
      return { ...p, cx, cy };
    });

    const linePath =
      coords.length >= 2
        ? coords
            .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.cx.toFixed(1)},${c.cy.toFixed(1)}`)
            .join(" ")
        : "";
    const areaPath =
      coords.length >= 2
        ? `${linePath} L${coords[coords.length - 1].cx.toFixed(1)},${(height - padB).toFixed(1)} L${coords[0].cx.toFixed(1)},${(height - padB).toFixed(1)} Z`
        : "";

    const yTicks = [100, Math.round((100 + minY) / 2), minY].map((val) => ({
      val,
      y: padT + (1 - (val - minY) / spanY) * plotH,
    }));

    return { width, height, padL, padR, padT, padB, coords, linePath, areaPath, yTicks };
  }, [healthTrendMeta.points]);

  const activeTrendPoint =
    hoveredTrendIdx !== null && trendChartGeometry.coords[hoveredTrendIdx]
      ? trendChartGeometry.coords[hoveredTrendIdx]
      : trendChartGeometry.coords[trendChartGeometry.coords.length - 1] ?? null;

  const todayFocusHeadline = useMemo(() => {
    if (issueCounts.critical > 0) {
      return `今日优先：先清零 ${issueCounts.critical} 项必改阻断${
        issueCounts.warning > 0 ? `，再处理 ${issueCounts.warning} 项警告` : ""
      }`;
    }
    if (issueCounts.warning > 0) {
      return `无严重阻断 · 今日建议修复 ${issueCounts.warning} 项警告并推进 ${issueCounts.todo} 项日常增长`;
    }
    if (issueCounts.todo > 0) {
      return `技术指标健康 · 今日有 ${issueCounts.todo} 项内容与运营待办待确认`;
    }
    return "全站技术与运营指标健康，可聚焦扩展新产品长尾文章与询盘转化";
  }, [issueCounts.critical, issueCounts.todo, issueCounts.warning]);

  const activeModuleTitle = activeModule
    ? (MODULE_LABELS[activeModule] ?? activeModule)
    : "6 板块指挥总览";

  const activeTileMetric =
    activeModule && activeModule !== "self-operate"
      ? tileLiveMetrics[activeModule]
      : activeModule === "self-operate"
        ? {
            statusText: pendingOpsCount > 0 ? `${pendingOpsCount} 条待审` : "队列清空",
            statusTone: pendingOpsCount > 0 ? "is-blue" : "is-ok",
          }
        : {
            statusText:
              effectiveExceptions.length > 0
                ? `${effectiveExceptions.length} 项待拍板`
                : "全站健康",
            statusTone: effectiveExceptions.length > 0 ? "is-warn" : "is-ok",
          };

  const activeQuickPrompts =
    activeTileConfig?.quickPrompts ?? OVERVIEW_QUICK_PROMPTS;

  /** 从演示大屏进入可操作的工作台，保留现有权限、审批和任务处理路径。 */
  function enterWorkspace(module?: MaintenanceDrawerModule, issue?: TodayIssueItem) {
    setWorkspaceOpen(!module || module === "self-operate" || !!issue);
    setEntryIssueId(issue?.id);
    onSelectModule(module ?? null);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  /** 关闭编辑面板后回到值守大屏，保留本次工作台对话。 */
  function showWall() {
    setWorkspaceOpen(false);
    setDrawerOpen(false);
    setFocusMode(false);
    onSelectModule(null);
    void loadCopilotState(days);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  /** 为单模块工作区顶栏与摘要条提供与运营总览同源的角标、站点状态与模块摘要。 */
  const workspaceWallContext = useMemo(() => {
    if (!onWall || !activeModule || !state) {
      return null;
    }
    const useSample = state.slug === "bellmont-valves" && demoMode;
    const sample = useSample ? buildWallDemo(state) : null;
    const wallData = sample?.data ?? state;
    const wallOrders = wallData.wallOrders ?? [];
    const wallIssues = sample
      ? buildWallQueue(sample.issues, wallOrders, wallData.wallSite, true)
      : buildWallQueue(todayPriorityIssues, wallOrders, wallData.wallSite);
    const { pending } = groupWallIssues(wallIssues);
    const facts = wallFacts(wallData, wallData.wallSite ?? site);
    const briefs = buildOperatorModuleBriefs(
      SIX_BOARD_TILES,
      facts,
      wallData.analytics,
      pending,
      wallOrders,
    );
    const navBadges: Partial<Record<OperatorModuleKey, OperatorNavBadge>> = {};
    for (const brief of briefs) {
      if (brief.navBadge) navBadges[brief.key] = brief.navBadge;
    }
    const siteStatus: WallWorkspaceSiteStatus = {
      label: facts.online
        ? `已上线 · ${facts.pages} 页`
        : facts.draft
          ? "待上线 · 有草稿"
          : `未上线 · ${facts.pages} 页`,
      tone: facts.online ? "ok" : "warn",
    };
    const banner = buildOperatorModuleBanner(
      activeModule,
      facts,
      wallData.analytics,
      pending,
    );
    return { navBadges, siteStatus, banner };
  }, [activeModule, demoMode, onWall, site, state, todayPriorityIssues]);

  if (onWall) {
    return <>
      {activeModule && <WallWorkspace key="wall-desk" siteName={siteTitle} active={activeModule} demo={demoMode}
        modules={SIX_BOARD_TILES} onSelect={onSelectModule} onBack={showWall}
        navBadges={workspaceWallContext?.navBadges}
        siteStatus={workspaceWallContext?.siteStatus}
        banner={workspaceWallContext?.banner}
        extra={panelToolbarExtra} renderPanel={renderWorkspacePanel} />}
      <OperationsWall key="ops-wall" data={state} title={siteTitle} issues={todayPriorityIssues} modules={SIX_BOARD_TILES}
        suspended={!!activeModule} site={site} demoMode={demoMode} onDemoChange={onDemoChange} onOpenAnalytics={onOpenAnalytics}
        loading={loading} error={error} refresh={loadCopilotState} openWorkspace={enterWorkspace}
        onSiteChanged={onSiteChanged} onMarkDone={handleMarkIssueDone} onReopen={handleReopenIssue} />
    </>;
  }

  return (
    <div className={`sf-mcb-root${focusMode ? " is-focus-mode" : ""}`}>
      {/* ── 顶部看板指挥抬头 ── */}
      <header className="sf-mcb-header">
        <div className="sf-mcb-brand">
          <button type="button" className="sf-mcb-ghost-btn" onClick={showWall}>
            <ChevronLeft size={15} aria-hidden="true" /> 返回大屏
          </button>
          <Tooltip title={siteTitle}>
            <h1 className="sf-mcb-site-title">{siteTitle}</h1>
          </Tooltip>
          <span className="sf-mcb-online-chip">
            <span className="sf-mcb-pulse-dot" aria-hidden="true" />
            <span>{state ? state.activeAgentsCount + " 名 AI 专员在岗" : "正在读取专员状态"}</span>
          </span>
        </div>

        <div className="sf-mcb-controls">
          <div className="sf-mcb-vitals" aria-label="站点核心体征">
            <span className={`sf-mcb-vital ${scoreTone}`}>
              体检 <strong>{overallScore} 分</strong>
            </span>
            <span className="sf-mcb-vital is-good">
              在线率 <strong>{uptimeText}</strong>
            </span>
            <span className="sf-mcb-vital is-cyan">
              响应 <strong>{ttfbText}</strong>
            </span>
          </div>

          <div className="sf-mcb-seg" role="group" aria-label="统计时间窗口">
            {DAYS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`sf-mcb-seg-btn${days === opt.value ? " is-active" : ""}`}
                aria-pressed={days === opt.value}
                onClick={() => onDaysChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="sf-mcb-seg" role="group" aria-label="AI 托管自主度档位">
            {AUTONOMY_OPTIONS.map((option) => {
              const isActive = (state?.autonomyMode ?? "copilot") === option.value;
              const isBusy = switchingAutonomy === option.value;
              const disabled = !canExecuteAdminActions || Boolean(switchingAutonomy);
              const tip = canExecuteAdminActions
                ? option.tooltip
                : "当前为租户只读视角，仅系统管理员可调整 AI 托管档位";
              return (
                <Tooltip key={option.value} title={tip}>
                  <button
                    type="button"
                    className={`sf-mcb-seg-btn${isActive ? " is-active" : ""}`}
                    aria-pressed={isActive}
                    disabled={disabled}
                    onClick={() => void handleSetAutonomy(option.value)}
                  >
                    {isBusy ? (
                      <Loader2 size={12} className="sf-mc-spin" aria-hidden="true" />
                    ) : null}
                    {option.label}
                  </button>
                </Tooltip>
              );
            })}
          </div>

          {effectiveExceptions.length > 0 ? (
            <button
              type="button"
              className="sf-mcb-alert-chip"
              onClick={() => {
                setDrawerTab("approvals");
                setDrawerOpen(true);
              }}
            >
              <ShieldCheck size={14} aria-hidden="true" />
              <span>{effectiveExceptions.length} 项待拍板</span>
            </button>
          ) : null}

          {isAdmin ? (
            <button
              type="button"
              className={`sf-mcb-ghost-btn${activeModule === "self-operate" ? " is-active" : ""}`}
              onClick={() => onSelectModule("self-operate")}
            >
              <ClipboardCheck size={14} aria-hidden="true" />
              <span>运营提案</span>
              {pendingOpsCount > 0 ? (
                <span className="sf-mcb-count-dot">{pendingOpsCount}</span>
              ) : null}
            </button>
          ) : null}

          <Tooltip title={focusMode ? "退出全屏专注看板（Esc）" : "进入 100% 全屏专注运营看板模式"}>
            <button
              type="button"
              className={`sf-mcb-ghost-btn${focusMode ? " is-active" : ""}`}
              aria-pressed={focusMode}
              onClick={() => setFocusMode((v) => !v)}
            >
              {focusMode ? (
                <Minimize2 size={14} aria-hidden="true" />
              ) : (
                <Maximize2 size={14} aria-hidden="true" />
              )}
              <span>{focusMode ? "退出专注" : "专注工作台"}</span>
            </button>
          </Tooltip>

          <button
            type="button"
            className="sf-mcb-primary-btn"
            disabled={probing || loading}
            onClick={() => void handleRunFullProbe()}
          >
            {probing ? (
              <Loader2 size={14} className="sf-mc-spin" aria-hidden="true" />
            ) : (
              <Radar size={14} aria-hidden="true" />
            )}
            全面巡检
          </button>
        </div>
      </header>

      {error && !state ? (
        <Alert
          type="error"
          showIcon
          message="AI 运营指挥塔状态加载失败"
          description={error}
          action={
            <Button size="small" onClick={() => void loadCopilotState(days)}>
              重试加载
            </Button>
          }
        />
      ) : null}

      {/* ── 双模式看板主舞台：首屏 1:1 大屏（实时预览 + 健康趋势）+ 四列泳道看板/清单 + 6 板块快览 ── */}
      {loading && !state ? (
        <div className="sf-mcb-canvas">
          <Skeleton active paragraph={{ rows: 7 }} />
        </div>
      ) : !activeModule ? (
        <div className="sf-mca-overview-stack">
          {/* 第一屏大屏区：左「实时站点缩略预览」与右「站点健康趋势」横向 1:1 并排 */}
          <div className="sf-mca-overview-hero">
            <SiteLivePreviewCard
              selectedSiteSlug={selectedSiteSlug}
              site={site}
              siteTitle={siteTitle}
              totalPages={state?.totalPages ?? site?.pages_count ?? 0}
              releasesCount={state?.analytics.history.releasesCount ?? 0}
              onOpenStudio={() => onSelectModule("studio")}
            />

            {/* 右：健康度仪表盘 + 健康趋势 / L1-L8 切换面板 */}
            <section className="sf-mca-health-panel" aria-label="站点健康趋势与八层得分">
              <div className="sf-mca-panel-head">
                <div className="sf-mca-panel-title-group">
                  <TrendingUp size={15} color="#2563eb" aria-hidden="true" />
                  <h2 className="sf-mca-panel-title">站点健康趋势</h2>
                </div>
                <div className="sf-mcb-seg" role="tablist" aria-label="健康视图切换">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={healthChartMode === "trend"}
                    className={`sf-mcb-seg-btn${healthChartMode === "trend" ? " is-active" : ""}`}
                    onClick={() => setHealthChartMode("trend")}
                  >
                    健康趋势
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={healthChartMode === "layers"}
                    className={`sf-mcb-seg-btn${healthChartMode === "layers" ? " is-active" : ""}`}
                    onClick={() => setHealthChartMode("layers")}
                  >
                    L1–L8 矩阵
                  </button>
                </div>
              </div>

              <div className="sf-mca-gauge-row">
                <div className="sf-mca-gauge-box" aria-label={`综合健康度 ${overallScore} 分`}>
                  <svg width="106" height="106" viewBox="0 0 106 106" aria-hidden="true">
                    <circle
                      cx="53"
                      cy="53"
                      r={gaugeMetrics.radius}
                      fill="none"
                      stroke="#e2e8f0"
                      strokeWidth="9.5"
                    />
                    <circle
                      cx="53"
                      cy="53"
                      r={gaugeMetrics.radius}
                      fill="none"
                      stroke={gaugeMetrics.strokeColor}
                      strokeWidth="9.5"
                      strokeLinecap="round"
                      strokeDasharray={gaugeMetrics.circumference}
                      strokeDashoffset={gaugeMetrics.offset}
                      transform="rotate(-90 53 53)"
                    />
                  </svg>
                  <div className="sf-mca-gauge-center">
                    <span className="sf-mca-gauge-num">{overallScore}</span>
                    <span className="sf-mca-gauge-sub">{state?.grade ?? "A"} 级</span>
                  </div>
                </div>

                <div className="sf-mca-gauge-meta">
                  <div className="sf-mca-gauge-delta-row">
                    <span className="sf-mca-gauge-heading">综合 SEO/GEO 健康度</span>
                    {healthTrendMeta.delta !== null ? (
                      <span
                        className={`sf-mca-delta-pill ${
                          healthTrendMeta.delta > 0
                            ? "is-up"
                            : healthTrendMeta.delta < 0
                              ? "is-down"
                              : "is-flat"
                        }`}
                      >
                        {healthTrendMeta.delta > 0
                          ? `↑ +${healthTrendMeta.delta} 分`
                          : healthTrendMeta.delta < 0
                            ? `↓ ${healthTrendMeta.delta} 分`
                            : "较期初持平"}
                      </span>
                    ) : (
                      <span className="sf-mca-delta-pill is-flat">基线已建立</span>
                    )}
                  </div>

                  <div className="sf-mca-sev-mini-grid">
                    <button
                      type="button"
                      className={`sf-mca-sev-mini is-danger${
                        boardViewMode === "list" && issueFilter === "critical"
                          ? " is-active"
                          : ""
                      }`}
                      onClick={() => {
                        setBoardViewMode("list");
                        setIssueFilter((cur) =>
                          cur === "critical" ? "all" : "critical"
                        );
                      }}
                    >
                      <span>必改阻断</span>
                      <strong>{issueCounts.critical}</strong>
                    </button>
                    <button
                      type="button"
                      className={`sf-mca-sev-mini is-warn${
                        boardViewMode === "list" && issueFilter === "warning"
                          ? " is-active"
                          : ""
                      }`}
                      onClick={() => {
                        setBoardViewMode("list");
                        setIssueFilter((cur) =>
                          cur === "warning" ? "all" : "warning"
                        );
                      }}
                    >
                      <span>需关注</span>
                      <strong>{issueCounts.warning}</strong>
                    </button>
                    <button
                      type="button"
                      className="sf-mca-sev-mini is-ok"
                      onClick={() => onSelectModule("seo-geo")}
                    >
                      <span>八层过关</span>
                      <strong>
                        {healthTrendMeta.passedLayers}/{healthTrendMeta.totalLayers}
                      </strong>
                    </button>
                  </div>
                </div>
              </div>

              {healthChartMode === "trend" ? (
                <div className="sf-mca-trend-box">
                  <div className="sf-mca-trend-readout">
                    <span>
                      {activeTrendPoint
                        ? `快照 ${activeTrendPoint.label}：${activeTrendPoint.score} 分（阻断 ${activeTrendPoint.blockerCount} · 警告 ${activeTrendPoint.warningCount}）`
                        : "暂无历史快照"}
                    </span>
                    <span className="sf-mca-trend-hint">
                      {healthTrendMeta.points.length >= 2
                        ? `共 ${healthTrendMeta.points.length} 次巡检记录`
                        : "首日基线，每日自动累计"}
                    </span>
                  </div>

                  <svg
                    className="sf-mca-trend-svg"
                    viewBox={`0 0 ${trendChartGeometry.width} ${trendChartGeometry.height}`}
                    role="img"
                    aria-label="站点历史健康度得分趋势图"
                    onMouseLeave={() => setHoveredTrendIdx(null)}
                  >
                    <defs>
                      <linearGradient id="sfMcHealthGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2563eb" stopOpacity="0.22" />
                        <stop offset="100%" stopColor="#2563eb" stopOpacity="0.01" />
                      </linearGradient>
                    </defs>
                    {trendChartGeometry.yTicks.map((tick) => (
                      <g key={tick.val}>
                        <line
                          x1={trendChartGeometry.padL}
                          y1={tick.y}
                          x2={trendChartGeometry.width - trendChartGeometry.padR}
                          y2={tick.y}
                          stroke="#e2e8f0"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={trendChartGeometry.padL - 6}
                          y={tick.y + 3.5}
                          textAnchor="end"
                          fill="#94a3b8"
                          fontSize="10"
                          fontFamily="var(--adm-mono)"
                        >
                          {tick.val}
                        </text>
                      </g>
                    ))}

                    {trendChartGeometry.areaPath ? (
                      <path d={trendChartGeometry.areaPath} fill="url(#sfMcHealthGrad)" />
                    ) : null}
                    {trendChartGeometry.linePath ? (
                      <path
                        d={trendChartGeometry.linePath}
                        fill="none"
                        stroke="#2563eb"
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ) : null}

                    {trendChartGeometry.coords.map((pt, idx) => {
                      const isActive =
                        hoveredTrendIdx === idx ||
                        (hoveredTrendIdx === null &&
                          idx === trendChartGeometry.coords.length - 1);
                      const showLabel =
                        trendChartGeometry.coords.length <= 6 ||
                        idx === 0 ||
                        idx === trendChartGeometry.coords.length - 1 ||
                        idx === Math.floor(trendChartGeometry.coords.length / 2);
                      return (
                        <g
                          key={`${pt.date}-${idx}`}
                          onMouseEnter={() => setHoveredTrendIdx(idx)}
                          style={{ cursor: "pointer" }}
                        >
                          <circle
                            cx={pt.cx}
                            cy={pt.cy}
                            r={isActive ? 5 : 3.5}
                            fill={isActive ? "#2563eb" : "#ffffff"}
                            stroke="#2563eb"
                            strokeWidth="2"
                          />
                          <circle cx={pt.cx} cy={pt.cy} r="14" fill="transparent" />
                          {showLabel ? (
                            <text
                              x={pt.cx}
                              y={trendChartGeometry.height - 7}
                              textAnchor="middle"
                              fill={isActive ? "#0f172a" : "#64748b"}
                              fontSize="10"
                              fontWeight={isActive ? "700" : "500"}
                              fontFamily="var(--adm-mono)"
                            >
                              {pt.label}
                            </text>
                          ) : null}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              ) : (
                <div className="sf-mca-layer-matrix" aria-label="L1 到 L8 分层得分">
                  {healthTrendMeta.layers.map((layer) => {
                    const color = getScoreColor(layer.score);
                    return (
                      <button
                        key={layer.id}
                        type="button"
                        className="sf-mca-layer-bar-row"
                        onClick={() => onSelectModule("seo-geo")}
                      >
                        <span className="sf-mca-layer-name">
                          {layer.id} {layer.name}
                        </span>
                        <span className="sf-mca-layer-track" aria-hidden="true">
                          <span
                            className="sf-mca-layer-fill"
                            style={{
                              width: `${Math.max(4, Math.min(100, layer.score))}%`,
                              background: color,
                            }}
                          />
                        </span>
                        <span className="sf-mca-layer-score" style={{ color }}>
                          {Math.round(layer.score)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="sf-mca-today-banner">
                <span className="sf-mca-today-banner-text">{todayFocusHeadline}</span>
                <button
                  type="button"
                  className="sf-mca-link-btn"
                  onClick={() => onSelectModule("analytics")}
                >
                  数据看板 →
                </button>
              </div>
            </section>
          </div>

          {/* 主体工作区：四列泳道看板（Kanban）↔ 优先级清单双模式 */}
          <MissionControlKanbanBoard
            initialIssueId={entryIssueId}
            issues={todayPriorityIssues}
            viewMode={boardViewMode}
            onViewModeChange={setBoardViewMode}
            moduleFilter={boardModuleFilter}
            onModuleFilterChange={setBoardModuleFilter}
            listSeverityFilter={issueFilter}
            onListSeverityFilterChange={setIssueFilter}
            canExecuteAdminActions={canExecuteAdminActions}
            submittingCommand={submittingCommand}
            onPrimaryAction={handleTodayIssuePrimaryAction}
            onSelectModule={onSelectModule}
            onMarkIssueDone={handleMarkIssueDone}
            onReopenIssue={handleReopenIssue}
            onRequestApprovalForDrop={handleRequestApprovalForDrop}
            onClearLocalDone={handleClearLocalDone}
            localDoneCount={localDoneIds.length}
          />

          <div className="sf-mca-section-label">
            <span>六大运营板块快览 · 点击任意卡片原地全宽切换工作区</span>
            <span>零路由跳转 · 底部悬浮 AI 指令栏始终跟随</span>
          </div>

          <section className="sf-mca-bento-grid" aria-label="6 大运营板块总览看板">
            {SIX_BOARD_TILES.map((tile) => {
              const live = tileLiveMetrics[tile.key];
              return (
                <button
                  key={tile.key}
                  type="button"
                  className="sf-mca-bento-card"
                  onClick={() => onSelectModule(tile.key)}
                >
                  <div className="sf-mca-card-head">
                    <div className="sf-mca-card-id">
                      <span className={`sf-mcb-tile-icon is-lg ${tile.toneClass}`}>
                        {renderModuleIcon(tile.key, 17)}
                      </span>
                      <div className="sf-mca-card-titles">
                        <span className="sf-mca-card-name">{tile.name}</span>
                        <span className="sf-mca-card-agent">{tile.agentLabel}</span>
                      </div>
                    </div>
                    <span className={`sf-mcb-status-pill ${live.statusTone}`}>
                      {live.statusText}
                    </span>
                  </div>

                  <div className="sf-mca-kpi-strip">
                    <div style={{ minInlineSize: 0 }}>
                      <div className="sf-mca-kpi-val">{live.kpiVal}</div>
                      <div className="sf-mca-kpi-sub">{live.kpiSub}</div>
                    </div>
                    <div className="sf-mca-spark" aria-hidden="true">
                      {live.sparkBars.map((bar, idx) => (
                        <span
                          key={`${tile.key}-bar-${idx}`}
                          style={{ height: `${Math.max(18, Math.round(bar.heightPct * 0.3))}px` }}
                          className={bar.tone && bar.tone !== "default" ? `is-${bar.tone}` : ""}
                        />
                      ))}
                    </div>
                  </div>

                  <dl className="sf-mca-fact-list">
                    {live.rows.map((row) => (
                      <div key={`${tile.key}-${row.label}`} className="sf-mca-fact-row">
                        <dt>{row.label}</dt>
                        <dd className={row.tone && row.tone !== "default" ? `is-${row.tone}` : ""}>
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  <div className="sf-mca-card-foot">
                    <span>点击页内切换进入工作区</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </div>
                </button>
              );
            })}
          </section>
        </div>
      ) : (
        <div className="sf-mca-focused-wrap">
          {/* 顶部 6 板块页内直切胶囊栏 */}
          <nav className="sf-mca-pill-rail" aria-label="6 板块页内直切栏">
            <button
              type="button"
              className="sf-mca-rail-pill"
              onClick={() => onSelectModule(null)}
            >
              <LayoutGrid size={14} aria-hidden="true" />
              <span>6 板块总览</span>
            </button>

            <span className="sf-mca-rail-sep" aria-hidden="true" />

            {SIX_BOARD_TILES.map((tile) => {
              const isSelected = activeModule === tile.key;
              const live = tileLiveMetrics[tile.key];
              return (
                <button
                  key={tile.key}
                  type="button"
                  className={`sf-mca-rail-pill${isSelected ? " is-active" : ""}`}
                  aria-current={isSelected ? "page" : undefined}
                  onClick={() => onSelectModule(tile.key)}
                >
                  {renderModuleIcon(tile.key, 14)}
                  <span>{tile.shortName}</span>
                  {live.pillCount > 0 ? (
                    <span
                      className={`sf-mca-rail-count${live.pillAlert ? " is-alert" : ""}`}
                    >
                      {live.pillCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {/* 100% 全宽单板块深度工作区 */}
          <section className="sf-mcb-canvas" aria-label={`当前板块：${activeModuleTitle}`}>
            <div className="sf-mcb-canvas-head">
              <div className="sf-mcb-canvas-title-wrap">
                <h2 className="sf-mcb-canvas-title">
                  <span
                    className={`sf-mcb-tile-icon ${
                      activeTileConfig?.toneClass ?? "is-blue"
                    }`}
                  >
                    {renderModuleIcon(activeModule, 16)}
                  </span>
                  <span>{activeModuleTitle}</span>
                  <span className={`sf-mcb-status-pill ${activeTileMetric.statusTone}`}>
                    {activeTileMetric.statusText}
                  </span>
                </h2>
                <p className="sf-mcb-canvas-sub">
                  负责 AI 专员：
                  {activeModule === "self-operate"
                    ? "站点自运营审批总控"
                    : (activeTileConfig?.agentLabel ?? "AI 专员")}
                  {" · "}页内全宽即时切换（零页面跳转），底部对话栏已自动同步当前板块上下文
                </p>
              </div>

              <div className="sf-mcb-canvas-actions">
                {panelToolbarExtra}
                <button
                  type="button"
                  className="sf-mcb-ghost-btn"
                  onClick={() => onSelectModule(null)}
                >
                  <LayoutGrid size={14} aria-hidden="true" />
                  返回 6 板块总览
                </button>
                <button
                  type="button"
                  className="sf-mcb-primary-btn"
                  disabled={submittingCommand}
                  onClick={() =>
                    void handleDispatchPrompt(
                      `请结合「${activeModuleTitle}」当前真实数据，帮我诊断最优先的改进项与可执行方案`
                    )
                  }
                >
                  <Sparkles size={14} aria-hidden="true" />
                  让 AI 诊断本板块
                </button>
              </div>
            </div>

            <div className="sf-mcb-canvas-body">
              {renderWorkspacePanel(activeModule)}
            </div>
          </section>
        </div>
      )}

      {/* ── 底部居中常驻毛玻璃悬浮 AI 对话栏（总览态与单板块态无缝跟随） ── */}
      <div className="sf-mcb-float-dock">
        {drawerOpen ? (
          <div
            className="sf-mcb-drawer"
            role="region"
            aria-label="AI 运营指挥对话与人工拍板面板"
          >
            <div className="sf-mcb-drawer-head">
              <div className="sf-mcb-drawer-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === "chat"}
                  className={`sf-mcb-drawer-tab${drawerTab === "chat" ? " is-active" : ""}`}
                  onClick={() => setDrawerTab("chat")}
                >
                  <MessageSquare size={13} aria-hidden="true" />
                  AI 对话
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === "approvals"}
                  className={`sf-mcb-drawer-tab${drawerTab === "approvals" ? " is-active" : ""}`}
                  onClick={() => setDrawerTab("approvals")}
                >
                  <ShieldCheck size={13} aria-hidden="true" />
                  人工拍板
                  {effectiveExceptions.length > 0 ? (
                    <span className="sf-mcb-count-dot is-red">
                      {effectiveExceptions.length}
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === "pulse"}
                  className={`sf-mcb-drawer-tab${drawerTab === "pulse" ? " is-active" : ""}`}
                  onClick={() => setDrawerTab("pulse")}
                >
                  <Activity size={13} aria-hidden="true" />
                  运行脉搏
                </button>
              </div>

              <button
                type="button"
                className="sf-mcb-drawer-close"
                aria-label="收起悬浮对话面板"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={14} aria-hidden="true" />
                收起
              </button>
            </div>

            {drawerTab === "chat" ? (
              <div className="sf-mcb-chat-list" ref={chatScrollRef} aria-live="polite">
                {chatLogs.map((item) => (
                  <div
                    key={item.id}
                    className={`sf-mcb-chat-msg ${item.role === "user" ? "is-user" : "is-ai"}`}
                  >
                    <div>{item.text}</div>
                    {item.reasoningSteps && item.reasoningSteps.length > 0 ? (
                      <ol className="sf-mcb-steps">
                        {item.reasoningSteps.map((step, idx) => (
                          <li key={`${item.id}-s-${idx}`}>
                            {step.status === "done" ? (
                              <CheckCircle2 size={12} aria-hidden="true" />
                            ) : step.status === "pending_approval" ? (
                              <Clock size={12} aria-hidden="true" />
                            ) : (
                              <Sparkles size={12} aria-hidden="true" />
                            )}
                            <span>
                              [{SPECIALIST_DISPLAY_FALLBACK[step.specialistId]}]{" "}
                              {step.step}
                            </span>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                    {item.openModule ? (
                      <button
                        type="button"
                        className="sf-mcb-inline-switch-btn"
                        onClick={() => onSelectModule(item.openModule!)}
                      >
                        切至「{MODULE_LABELS[item.openModule]}」查看
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : drawerTab === "approvals" ? (
              <div className="sf-mcb-approval-body">
                {activeException ? (
                  <>
                    <div className="sf-mcb-approval-top">
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <span
                          className={`sf-mcb-status-pill ${
                            activeException.severity === "critical"
                              ? "is-danger"
                              : activeException.severity === "warning"
                                ? "is-warn"
                                : "is-blue"
                          }`}
                        >
                          {activeException.badge ||
                            SEVERITY_LABELS[activeException.severity]}
                        </span>
                        <span className="sf-mcb-status-pill is-neutral">
                          {SPECIALIST_DISPLAY_FALLBACK[activeException.specialistId]}
                        </span>
                        <span className="sf-mcb-status-pill is-neutral">
                          {RISK_TIER_LABELS[activeException.riskTier]}
                        </span>
                      </div>
                      {effectiveExceptions.length > 1 ? (
                        <div className="sf-mcb-pager">
                          <button
                            type="button"
                            aria-label="上一条待拍板项"
                            onClick={() => handleStepException(-1)}
                          >
                            <ChevronLeft size={14} aria-hidden="true" />
                          </button>
                          <span>
                            {activeExceptionIndex + 1}/{effectiveExceptions.length}
                          </span>
                          <button
                            type="button"
                            aria-label="下一条待拍板项"
                            onClick={() => handleStepException(1)}
                          >
                            <ChevronRight size={14} aria-hidden="true" />
                          </button>
                        </div>
                      ) : null}
                    </div>

                    <h3 className="sf-mcb-approval-title">{activeException.title}</h3>
                    <p className="sf-mcb-approval-desc">
                      <strong>依据：</strong>
                      {activeException.evidenceSummary} ·{" "}
                      <strong>建议：</strong>
                      {activeException.proposedSummary}
                    </p>

                    {activeException.diffLines.length > 0 ? (
                      <div className="sf-mcb-diff-box" aria-label="预计变更对比预览">
                        {activeException.diffLines.slice(0, 5).map((line, index) => (
                          <div
                            key={`${activeException.id}-d-${index}`}
                            className={`sf-mcb-diff-line is-${line.kind}`}
                          >
                            <span>
                              {line.kind === "remove"
                                ? "-"
                                : line.kind === "add"
                                  ? "+"
                                  : " "}
                            </span>
                            <span>{line.text}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    <div className="sf-mcb-approval-actions">
                      <Tooltip
                        title={
                          !canExecuteAdminActions &&
                          requiresAdminMutation(activeException.actionKind)
                            ? "当前为租户只读视角，仅系统管理员可执行站内修改"
                            : activeException.actionLabel
                        }
                      >
                        <button
                          type="button"
                          className="sf-mcb-primary-btn"
                          disabled={
                            executingActionId === activeException.id ||
                            (!canExecuteAdminActions &&
                              requiresAdminMutation(activeException.actionKind))
                          }
                          onClick={() => void handleApproveException(activeException)}
                        >
                          {executingActionId === activeException.id ? (
                            <Loader2 size={13} className="sf-mc-spin" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 size={13} aria-hidden="true" />
                          )}
                          {activeException.actionKind === "open_module"
                            ? activeException.actionLabel || "切换到对应板块"
                            : "批准并执行"}
                        </button>
                      </Tooltip>

                      {state?.hasUndoSnapshot && canExecuteAdminActions ? (
                        <button
                          type="button"
                          className="sf-mcb-ghost-btn"
                          disabled={undoing}
                          onClick={() => void handleUndoLast()}
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          撤销上次
                        </button>
                      ) : null}

                      {activeException.targetModule ? (
                        <button
                          type="button"
                          className="sf-mcb-ghost-btn"
                          onClick={() => {
                            onSelectModule(activeException.targetModule!);
                            setDrawerOpen(false);
                          }}
                        >
                          切至对应板块
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <div className="sf-mcb-empty-approval">
                    <CheckCircle2 size={16} color="#059669" aria-hidden="true" />
                    <span>当前无必须人工介入的阻断项，5 名 AI 专员持续值守中。</span>
                    {state?.hasUndoSnapshot && canExecuteAdminActions ? (
                      <button
                        type="button"
                        className="sf-mcb-ghost-btn"
                        disabled={undoing}
                        onClick={() => void handleUndoLast()}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        撤销上次修改
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            ) : (
              <ul className="sf-mcb-pulse-list" role="list">
                {(state?.activities ?? []).length > 0 ? (
                  state!.activities.slice(0, 12).map((act) => (
                    <li key={act.id} className="sf-mcb-pulse-item">
                      <span className={`sf-mcb-pulse-status is-${act.tone}`} />
                      <span className="sf-mcb-pulse-time">
                        [{formatPulseTime(act.at)}]
                      </span>
                      <span>
                        <strong>{act.specialistName}</strong> {act.text}
                      </span>
                    </li>
                  ))
                ) : (
                  <li className="sf-mcb-pulse-item">等待新的巡检或派单活动记录…</li>
                )}
              </ul>
            )}
          </div>
        ) : null}

        {/* 常驻毛玻璃悬浮指令输入框 */}
        <div className="sf-mcb-float-bar">
          <div className="sf-mcb-float-top">
            <span className="sf-mcb-context-pill">
              {activeModule ? (
                renderModuleIcon(activeModule, 12)
              ) : (
                <LayoutGrid size={12} aria-hidden="true" />
              )}
              <span>
                当前上下文：{activeModuleTitle} ·{" "}
                {!activeModule
                  ? "5 名 AI 专员全局协同"
                  : activeModule === "self-operate"
                    ? "自运营审批"
                    : (activeTileConfig?.agentLabel ?? "AI 专员")}
              </span>
            </span>

            <div className="sf-mcb-quick-chips" aria-label="当前板块快捷指令">
              {activeQuickPrompts.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="sf-mcb-quick-chip"
                  disabled={submittingCommand}
                  onClick={() => void handleDispatchPrompt(item.prompt)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <form className="sf-mcb-input-row" onSubmit={handleFormSubmit}>
            <Tooltip title={drawerOpen ? "收起对话与拍板面板" : "展开对话与拍板面板"}>
              <button
                type="button"
                className="sf-mcb-orb-btn"
                aria-expanded={drawerOpen}
                aria-label={drawerOpen ? "收起对话面板" : "展开对话面板"}
                onClick={() => setDrawerOpen((v) => !v)}
              >
                <Sparkles size={15} aria-hidden="true" />
                {effectiveExceptions.length > 0 ? (
                  <span className="sf-mcb-orb-badge">
                    {effectiveExceptions.length}
                  </span>
                ) : null}
              </button>
            </Tooltip>

            <label htmlFor={commandInputId} className="sf-mc-sr-only">
              向 5 人 AI 专家团队下达综合指令
            </label>
            <input
              ref={commandInputRef}
              id={commandInputId}
              type="text"
              className="sf-mcb-input"
              value={promptValue}
              disabled={submittingCommand}
              placeholder={`在「${activeModuleTitle}」直接向 AI 派单（例如：修掉必改问题、补齐未收录页、打开画布改首页）…`}
              onFocus={() => {
                if (chatLogs.length > 1) setDrawerOpen(true);
              }}
              onChange={(event) => setPromptValue(event.target.value)}
            />

            <kbd className="sf-mcb-kbd" aria-hidden="true">
              ⌘K
            </kbd>

            <button
              type="submit"
              className="sf-mcb-primary-btn"
              disabled={submittingCommand || !promptValue.trim()}
            >
              {submittingCommand ? (
                <Loader2 size={14} className="sf-mc-spin" aria-hidden="true" />
              ) : (
                <Send size={14} aria-hidden="true" />
              )}
              派单执行
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
