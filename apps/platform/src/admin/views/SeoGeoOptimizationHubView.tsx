"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Collapse,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Progress,
  Skeleton,
  Space,
  Steps,
  Tabs,
  Tag,
  Tooltip,
  message,
} from "antd";
import type { TabsProps } from "antd";
import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  EditOutlined,
  ExportOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  PictureOutlined,
  ReloadOutlined,
  RobotOutlined,
  RocketOutlined,
  SafetyCertificateOutlined,
  ScanOutlined,
  SyncOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import type {
  ArticleLayout,
  ArticleOrigin,
  SeoEightLayerReport,
  SeoFixApplyResult,
  SeoFixOverride,
  SeoFixProposalItem,
  SeoFixProposalKind,
  SeoFixProposalSeverity,
  SeoFixProposalStatus,
  SeoFixWorkspaceResponse,
  SeoProbeResult,
  SessionProfile,
  TenantSiteItem,
} from "@siteforge/contracts";
import {
  applySeoFixProposals,
  dismissSeoFixProposals,
  fetchSeoFixWorkspace,
  fetchSiteAnalytics,
  generateSeoFixProposals,
} from "../api";
import {
  SeoGeoAuditView,
  type AdminNavigateOptions as ChildNavigateOptions,
} from "./SeoGeoAuditView";
import { MaintenanceFlywheelView } from "./MaintenanceFlywheelView";
import { ReviewView } from "./ReviewView";
import "./seo-hub.css";
import "./maintenance-hub.css";

/** 跨模块传递至文章工作室的选题预填参数。 */
export interface ArticleTopicPrefill {
  topic: string;
  angle?: string;
  category?: string;
  layout?: ArticleLayout;
  relatedProductSlugs?: string[];
  origin?: ArticleOrigin;
  originRef?: string;
}

/** 控制台统一跨支柱导航参数契约。 */
export interface AdminNavigateOptions {
  siteSlug?: string;
  subTab?: string;
  route?: string;
  focusProductSku?: string;
  articleTopic?: ArticleTopicPrefill;
}

/** 当前登录后台会话用户类型别名（与共享契约 SessionProfile 一致）。 */
export type AdminSessionUser = SessionProfile;

/** 统一 SEO/GEO 自检与优化中心组件入参。 */
export interface SeoGeoOptimizationHubViewProps {
  selectedSiteSlug: string;
  site?: TenantSiteItem;
  session: SessionProfile;
  activeSubTab?: string;
  onSubTabChange?: (sub: string) => void;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSiteChanged?: () => void;
  embeddedInMaintenance?: boolean;
  fromWall?: boolean;
  eightLayerReport?: SeoEightLayerReport | null;
  onRefreshEightLayer?: () => Promise<void>;
}

type SeoHubSubTab = "fix" | "audit" | "maintain" | "review";
type KindFilter = "all" | SeoFixProposalKind;

interface LayerDisplayMeta {
  scoreKey: string;
  layerId: string;
  label: string;
}

interface TweakDraftState {
  proposal: SeoFixProposalItem;
  locales: string[];
  question: Record<string, string>;
  answer: Record<string, string>;
  headline: Record<string, string>;
  subheadline: Record<string, string>;
  hasHeadline: boolean;
  hasSubheadline: boolean;
  ctaHref: string;
}

const VALID_SUB_TABS: ReadonlySet<SeoHubSubTab> = new Set([
  "fix",
  "audit",
  "maintain",
  "review",
]);

const LAYER_META_LIST: ReadonlyArray<LayerDisplayMeta> = [
  {
    scoreKey: "gatekeeperIndexing",
    layerId: "gatekeeper-indexing",
    label: "索引准入",
  },
  {
    scoreKey: "i18nHreflang",
    layerId: "i18n-hreflang",
    label: "多语互链",
  },
  {
    scoreKey: "cwvPerformance",
    layerId: "cwv-performance",
    label: "首屏媒体",
  },
  {
    scoreKey: "snippabilityParsing",
    layerId: "snippability-parsing",
    label: "可提取结构",
  },
  {
    scoreKey: "eeatGeoEvidence",
    layerId: "eeat-geo-evidence",
    label: "事实与证据",
  },
  {
    scoreKey: "schemaParity",
    layerId: "schema-parity",
    label: "结构化数据",
  },
];

const LAYER_LABEL_BY_ANY_KEY: Record<string, string> = LAYER_META_LIST.reduce<
  Record<string, string>
>((acc, item) => {
  acc[item.scoreKey] = item.label;
  acc[item.layerId] = item.label;
  return acc;
}, {});

const SEVERITY_META: Record<
  SeoFixProposalSeverity,
  { label: string; color: string; cardClass: string }
> = {
  blocker: { label: "阻断项", color: "error", cardClass: "is-blocker" },
  warning: { label: "警告", color: "warning", cardClass: "is-warning" },
  opportunity: {
    label: "优化建议",
    color: "geekblue",
    cardClass: "is-opportunity",
  },
};

const KIND_META: Record<
  SeoFixProposalKind,
  { label: string; color: string }
> = {
  faq_coverage: { label: "FAQ 补全", color: "purple" },
  meta_and_copy: { label: "文案与标题优化", color: "cyan" },
  internal_link: { label: "内链修复", color: "volcano" },
  article_topic: { label: "文章选题补缺", color: "geekblue" },
  media_alt_hint: { label: "实拍图提示", color: "gold" },
};

const KIND_FILTER_ORDER: ReadonlyArray<{ key: KindFilter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "faq_coverage", label: "FAQ 补全" },
  { key: "meta_and_copy", label: "文案与标题优化" },
  { key: "internal_link", label: "内链修复" },
  { key: "article_topic", label: "文章选题补缺" },
  { key: "media_alt_hint", label: "实拍图提示" },
];

const STATUS_FILTER_ORDER: ReadonlyArray<{
  key: SeoFixProposalStatus;
  label: string;
  tone: string;
}> = [
  { key: "pending", label: "待处理", tone: "is-new" },
  { key: "applied", label: "已应用", tone: "is-won" },
  { key: "dismissed", label: "已忽略", tone: "is-archived" },
];

const LOCALE_LABELS: Record<string, string> = {
  zh: "简体中文 (ZH)",
  en: "英语 (EN)",
  vi: "越南语 (VI)",
};

/** 校验并规范化内部子页签标识。 */
function isValidSubTab(value?: string): value is SeoHubSubTab {
  return Boolean(value && VALID_SUB_TABS.has(value as SeoHubSubTab));
}

/** 按 0-100 分值返回三档语义样式、进度色与运营评级说明。 */
function resolveScoreTier(score: number): {
  tierClass: "is-ok" | "is-warn" | "is-danger";
  strokeColor: string;
  label: string;
} {
  if (score >= 90) {
    return {
      tierClass: "is-ok",
      strokeColor: "#059669",
      label: "优秀 · 准备度充足",
    };
  }
  if (score >= 60) {
    return {
      tierClass: "is-warn",
      strokeColor: "#d97706",
      label: "良好 · 建议补强",
    };
  }
  return {
    tierClass: "is-danger",
    strokeColor: "#dc2626",
    label: "偏低 · 需优先优化",
  };
}

/** 格式化 ISO 时间戳为运营可读的中文时间文本。 */
function formatDateTime(raw?: string): string {
  if (!raw) return "";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleString("zh-CN", { hour12: false });
}

/** 将层级键名（驼峰或短横线）映射为中文展示名。 */
function formatLayerName(key: string): string {
  return LAYER_LABEL_BY_ANY_KEY[key] ?? key;
}

/** 将多语种标识映射为友好的表单标题。 */
function formatLocaleLabel(locale: string): string {
  return LOCALE_LABELS[locale] ?? locale.toUpperCase();
}

/** 从实拍图提示建议中提取最准确的产品定位 SKU 或产品标识。 */
function extractMediaFocusSku(proposal: SeoFixProposalItem): string | undefined {
  if (proposal.payload.kind !== "media_alt_hint") return undefined;
  const assetPath = proposal.payload.asset_path;
  if (assetPath.startsWith("missing-media:")) {
    const skuOrSlug = assetPath.slice("missing-media:".length).trim();
    if (skuOrSlug) return skuOrSlug;
  }
  const parenMatch = proposal.target_label.match(/\(([^()]{2,64})\)\s*$/);
  if (parenMatch?.[1]?.trim()) {
    return parenMatch[1].trim();
  }
  return proposal.payload.product_slug;
}

/** 结合人工微调覆写计算建议卡片展示用的「修改后」预览文本。 */
function resolveEffectiveAfterPreview(
  proposal: SeoFixProposalItem,
  override: SeoFixOverride | undefined,
  defaultLocale: string
): string {
  if (!override) {
    return proposal.after_preview || "应用后将自动更新站点档案与线上编译版本";
  }
  if (proposal.payload.kind === "faq_coverage") {
    const q =
      override.question?.[defaultLocale] ??
      Object.values(override.question ?? {})[0] ??
      proposal.payload.question[defaultLocale] ??
      "";
    const a =
      override.answer?.[defaultLocale] ??
      Object.values(override.answer ?? {})[0] ??
      proposal.payload.answer[defaultLocale] ??
      "";
    return `Q: ${q}\nA: ${a}`.trim();
  }
  if (proposal.payload.kind === "meta_and_copy") {
    const headline =
      override.headline?.[defaultLocale] ??
      Object.values(override.headline ?? {})[0];
    const subheadline =
      override.subheadline?.[defaultLocale] ??
      Object.values(override.subheadline ?? {})[0];
    if (headline && subheadline) {
      return `主标题：${headline}\n副标题：${subheadline}`;
    }
    return subheadline || headline || proposal.after_preview || "";
  }
  if (proposal.payload.kind === "internal_link" && override.ctaHref) {
    return `有效站内链接：${override.ctaHref}`;
  }
  return proposal.after_preview || "";
}

/** 根据单条建议与已有微调构造弹窗表单初始草稿。 */
function createTweakDraft(
  proposal: SeoFixProposalItem,
  existingOverride: SeoFixOverride | undefined,
  siteLocales: string[]
): TweakDraftState | null {
  const payload = proposal.payload;
  if (payload.kind === "faq_coverage") {
    const payloadLocales = Array.from(
      new Set([
        ...Object.keys(payload.question),
        ...Object.keys(payload.answer),
      ])
    );
    const locales =
      payloadLocales.length > 0
        ? payloadLocales
        : siteLocales.length > 0
          ? siteLocales
          : ["en", "zh"];
    const question: Record<string, string> = {};
    const answer: Record<string, string> = {};
    for (const lang of locales) {
      question[lang] =
        existingOverride?.question?.[lang] ?? payload.question[lang] ?? "";
      answer[lang] =
        existingOverride?.answer?.[lang] ?? payload.answer[lang] ?? "";
    }
    return {
      proposal,
      locales,
      question,
      answer,
      headline: {},
      subheadline: {},
      hasHeadline: false,
      hasSubheadline: false,
      ctaHref: "",
    };
  }

  if (payload.kind === "meta_and_copy") {
    const hasHeadline = Boolean(
      (payload.headline && Object.keys(payload.headline).length > 0) ||
        (existingOverride?.headline &&
          Object.keys(existingOverride.headline).length > 0)
    );
    const hasSubheadline = Boolean(
      (payload.subheadline && Object.keys(payload.subheadline).length > 0) ||
        (existingOverride?.subheadline &&
          Object.keys(existingOverride.subheadline).length > 0)
    );
    const showHeadline = hasHeadline || !hasSubheadline;
    const showSubheadline = hasSubheadline || !hasHeadline;
    const payloadLocales = Array.from(
      new Set([
        ...Object.keys(payload.headline ?? {}),
        ...Object.keys(payload.subheadline ?? {}),
      ])
    );
    const locales =
      payloadLocales.length > 0
        ? payloadLocales
        : siteLocales.length > 0
          ? siteLocales
          : ["en", "zh"];
    const headline: Record<string, string> = {};
    const subheadline: Record<string, string> = {};
    for (const lang of locales) {
      if (showHeadline) {
        headline[lang] =
          existingOverride?.headline?.[lang] ?? payload.headline?.[lang] ?? "";
      }
      if (showSubheadline) {
        subheadline[lang] =
          existingOverride?.subheadline?.[lang] ??
          payload.subheadline?.[lang] ??
          "";
      }
    }
    return {
      proposal,
      locales,
      question: {},
      answer: {},
      headline,
      subheadline,
      hasHeadline: showHeadline,
      hasSubheadline: showSubheadline,
      ctaHref: "",
    };
  }

  if (payload.kind === "internal_link") {
    return {
      proposal,
      locales: siteLocales,
      question: {},
      answer: {},
      headline: {},
      subheadline: {},
      hasHeadline: false,
      hasSubheadline: false,
      ctaHref: existingOverride?.ctaHref ?? payload.suggested_href,
    };
  }

  return null;
}

/** 校验微调表单内容并组装服务端可接收的 SeoFixOverride 对象。 */
function validateTweakDraft(
  draft: TweakDraftState
): { override: SeoFixOverride } | { error: string } {
  const kind = draft.proposal.payload.kind;
  if (kind === "faq_coverage") {
    const question: Record<string, string> = {};
    const answer: Record<string, string> = {};
    for (const lang of draft.locales) {
      const q = (draft.question[lang] ?? "").trim();
      const a = (draft.answer[lang] ?? "").trim();
      if (!q || !a) {
        return {
          error: `请完整填写 ${formatLocaleLabel(lang)} 的买家问题与核验答复`,
        };
      }
      question[lang] = q;
      answer[lang] = a;
    }
    return { override: { question, answer } };
  }

  if (kind === "meta_and_copy") {
    const headline: Record<string, string> = {};
    const subheadline: Record<string, string> = {};
    for (const lang of draft.locales) {
      if (draft.hasHeadline) {
        const h = (draft.headline[lang] ?? "").trim();
        if (h) headline[lang] = h;
      }
      if (draft.hasSubheadline) {
        const s = (draft.subheadline[lang] ?? "").trim();
        if (s) subheadline[lang] = s;
      }
    }
    if (
      Object.keys(headline).length === 0 &&
      Object.keys(subheadline).length === 0
    ) {
      return { error: "请至少保留一项非空标题或副标题文案" };
    }
    return {
      override: {
        ...(Object.keys(headline).length > 0 ? { headline } : {}),
        ...(Object.keys(subheadline).length > 0 ? { subheadline } : {}),
      },
    };
  }

  if (kind === "internal_link") {
    const href = draft.ctaHref.trim();
    if (!href || !href.startsWith("/") || href.startsWith("//")) {
      return { error: "请填写以 / 开头的合法站内相对路径（例如 /en/contact）" };
    }
    return { override: { ctaHref: href } };
  }

  return { error: "当前建议类型不支持微调编辑" };
}

/** 切换站点时重建优化中心工作区，隔离上一站点的诊断建议、勾选状态与微调草稿。 */
export function SeoGeoOptimizationHubView(
  props: SeoGeoOptimizationHubViewProps
) {
  if (!props.selectedSiteSlug) {
    return (
      <Card className="panel-card">
        <Empty description="请先选择已授权的企业站点">
          {props.onNavigate ? (
            <Button
              type="primary"
              onClick={() =>
                props.onNavigate?.("builder", { subTab: "sites" })
              }
            >
              前往建站与更新
            </Button>
          ) : null}
        </Empty>
      </Card>
    );
  }
  return (
    <SeoOptimizationHubWorkspace
      key={props.selectedSiteSlug}
      {...props}
    />
  );
}

/** 渲染统一的 SEO/GEO 自检与优化闭环工作台：一键自检修复、L1–L8 八层评测明细、6 层详细体检与深度 AI 复核。 */
function SeoOptimizationHubWorkspace({
  selectedSiteSlug,
  site,
  session,
  activeSubTab,
  onSubTabChange,
  onNavigate,
  onSiteChanged,
  embeddedInMaintenance = false,
  fromWall = false,
  eightLayerReport: externalEightLayer,
  onRefreshEightLayer,
}: SeoGeoOptimizationHubViewProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [internalSubTab, setInternalSubTab] = useState<SeoHubSubTab>(() =>
    isValidSubTab(activeSubTab) && !(embeddedInMaintenance && activeSubTab === "maintain")
      ? activeSubTab
      : "fix"
  );
  const [localEightLayer, setLocalEightLayer] =
    useState<SeoEightLayerReport | null>(null);
  const [loadingEightLayer, setLoadingEightLayer] = useState(false);
  const [showWallLayers, setShowWallLayers] = useState(false);
  const [workspace, setWorkspace] = useState<SeoFixWorkspaceResponse | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<SeoFixProposalStatus>("pending");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<Record<string, SeoFixOverride>>(
    {}
  );
  const [applyResult, setApplyResult] = useState<SeoFixApplyResult | null>(
    null
  );
  const [fixApplyVersion, setFixApplyVersion] = useState(0);
  const [tweakDraft, setTweakDraft] = useState<TweakDraftState | null>(null);
  const [tweakError, setTweakError] = useState("");
  const requestIdRef = useRef(0);

  const isAdmin = session.role === "admin";
  const canManage = isAdmin && (workspace?.can_manage ?? true);
  const effectiveExternalSub =
    isValidSubTab(activeSubTab) &&
    !(embeddedInMaintenance && activeSubTab === "maintain")
      ? activeSubTab
      : undefined;
  const currentSubTab: SeoHubSubTab = effectiveExternalSub ?? internalSubTab;
  const effectiveEightLayer = externalEightLayer ?? localEightLayer;
  const failedChecks = effectiveEightLayer?.probes.filter(probe => probe.status === "fail") ?? [];
  const warnings = effectiveEightLayer?.probes.filter(probe => probe.status === "warning") ?? [];
  const firstIssue = failedChecks[0] ?? warnings[0];
  const siteLocales = useMemo(
    () => (site?.locales?.length ? site.locales : ["en", "zh"]),
    [site?.locales]
  );
  const defaultLocale = site?.default_locale || siteLocales[0] || "en";
  const liveSiteUrl =
    site?.preview_url ||
    `/sites/${encodeURIComponent(selectedSiteSlug)}/${encodeURIComponent(defaultLocale)}`;

  useEffect(() => {
    if (
      isValidSubTab(activeSubTab) &&
      !(embeddedInMaintenance && activeSubTab === "maintain")
    ) {
      setInternalSubTab(activeSubTab);
    }
  }, [activeSubTab, embeddedInMaintenance]);

  useEffect(() => {
    if (externalEightLayer !== undefined) return;
    let active = true;
    setLoadingEightLayer(true);
    fetchSiteAnalytics(selectedSiteSlug, 7)
      .then((res) => {
        if (active) setLocalEightLayer(res.eightLayer);
      })
      .catch(() => {
        // 八层摘要拉取失败时不阻断 6 层修复工作台
      })
      .finally(() => {
        if (active) setLoadingEightLayer(false);
      });
    return () => {
      active = false;
    };
  }, [externalEightLayer, selectedSiteSlug]);

  /** 切换内部子页签并同步通知外层导航壳层更新 URL 参数。 */
  const switchSubTab = useCallback(
    (next: SeoHubSubTab) => {
      setInternalSubTab(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange]
  );

  /** 拉取当前站点只读 SEO/GEO 修复工作台数据（不触发写操作）。 */
  const loadWorkspace = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError("");
    try {
      const data = await fetchSeoFixWorkspace(selectedSiteSlug);
      if (requestIdRef.current !== reqId) return;
      if (data.site_slug !== selectedSiteSlug) {
        throw new Error("诊断数据与当前站点不符，请刷新重试");
      }
      setWorkspace(data);
    } catch (err) {
      if (requestIdRef.current === reqId) {
        setError(
          err instanceof Error ? err.message : "加载 SEO/GEO 优化工作台失败"
        );
      }
    } finally {
      if (requestIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }, [selectedSiteSlug]);

  useEffect(() => {
    void loadWorkspace();
    return () => {
      requestIdRef.current += 1;
    };
  }, [loadWorkspace]);

  const proposals = useMemo(
    () => workspace?.proposals ?? [],
    [workspace?.proposals]
  );

  // 当待处理可执行列表变更时，清理失效的勾选 ID
  useEffect(() => {
    const selectableSet = new Set(
      proposals
        .filter((item) => item.status === "pending" && item.auto_applicable)
        .map((item) => item.id)
    );
    setSelectedIds((prev) => prev.filter((id) => selectableSet.has(id)));
  }, [proposals]);

  const statusCounts = useMemo(() => {
    let pending = 0;
    let applied = 0;
    let dismissed = 0;
    let pendingAuto = 0;
    for (const item of proposals) {
      if (item.status === "pending") {
        pending += 1;
        if (item.auto_applicable) pendingAuto += 1;
      } else if (item.status === "applied") {
        applied += 1;
      } else if (item.status === "dismissed") {
        dismissed += 1;
      }
    }
    return { pending, applied, dismissed, pendingAuto };
  }, [proposals]);

  const statusFilteredProposals = useMemo(
    () => proposals.filter((item) => item.status === statusFilter),
    [proposals, statusFilter]
  );

  const kindCounts = useMemo(() => {
    const counts: Record<KindFilter, number> = {
      all: statusFilteredProposals.length,
      faq_coverage: 0,
      meta_and_copy: 0,
      internal_link: 0,
      article_topic: 0,
      media_alt_hint: 0,
    };
    for (const item of statusFilteredProposals) {
      counts[item.kind] += 1;
    }
    return counts;
  }, [statusFilteredProposals]);

  const visibleProposals = useMemo(() => {
    if (kindFilter === "all") return statusFilteredProposals;
    return statusFilteredProposals.filter((item) => item.kind === kindFilter);
  }, [statusFilteredProposals, kindFilter]);

  const visibleAutoApplicableIds = useMemo(
    () =>
      visibleProposals
        .filter((item) => item.status === "pending" && item.auto_applicable)
        .map((item) => item.id),
    [visibleProposals]
  );

  const selectedVisibleCount = useMemo(() => {
    const selectedSet = new Set(selectedIds);
    return visibleAutoApplicableIds.filter((id) => selectedSet.has(id)).length;
  }, [selectedIds, visibleAutoApplicableIds]);

  const allVisibleSelected =
    visibleAutoApplicableIds.length > 0 &&
    selectedVisibleCount === visibleAutoApplicableIds.length;
  const someVisibleSelected =
    selectedVisibleCount > 0 &&
    selectedVisibleCount < visibleAutoApplicableIds.length;

  const busy = loading || generating || applying || dismissing;

  /** 管理员触发重新全量扫描并生成最新一批可执行修复草案。 */
  const handleGenerateProposals = async () => {
    if (!canManage || busy) return;
    const reqId = ++requestIdRef.current;
    setGenerating(true);
    setError("");
    try {
      const next = await generateSeoFixProposals(selectedSiteSlug);
      if (requestIdRef.current !== reqId) return;
      setWorkspace(next);
      setStatusFilter("pending");
      setApplyResult(null);
      onSiteChanged?.();
      const pendingCount = next.proposals.filter(
        (p) => p.status === "pending"
      ).length;
      void messageApi.success(
        `已完成重新扫描（当前综合评分 ${next.overall_score} 分，共 ${pendingCount} 项待处理优化建议）`
      );
    } catch (err) {
      if (requestIdRef.current === reqId) {
        setError(
          err instanceof Error ? err.message : "重新扫描并生成修复草案失败"
        );
      }
    } finally {
      if (requestIdRef.current === reqId) {
        setGenerating(false);
      }
    }
  };

  /** 批量或单条应用可执行修复建议并触发热发布，展示真实分数提升对比。 */
  const executeApplyProposals = async (
    targetIds: string[],
    overrideMap?: Record<string, SeoFixOverride>
  ): Promise<boolean> => {
    if (!canManage || targetIds.length === 0) return false;
    setApplying(true);
    setActiveActionId(targetIds.length === 1 ? targetIds[0] : null);
    setError("");
    try {
      const payloadOverrides: Record<string, SeoFixOverride> = {};
      for (const id of targetIds) {
        const merged = overrideMap?.[id] ?? overrides[id];
        if (merged) {
          payloadOverrides[id] = merged;
        }
      }
      const result = await applySeoFixProposals(
        selectedSiteSlug,
        targetIds,
        Object.keys(payloadOverrides).length > 0 ? payloadOverrides : undefined
      );
      setWorkspace(result.workspace);
      setApplyResult(result);
      if (result.applied_ids.length > 0) {
        setFixApplyVersion((v) => v + 1);
      }
      const appliedSet = new Set(result.applied_ids);
      setSelectedIds((prev) => prev.filter((id) => !appliedSet.has(id)));
      setOverrides((prev) => {
        const next = { ...prev };
        for (const id of result.applied_ids) {
          delete next[id];
        }
        return next;
      });
      onSiteChanged?.();
      const scoreDiff = result.after_score - result.before_score;
      const diffText =
        scoreDiff > 0
          ? `，综合评分提升 +${scoreDiff} 分`
          : scoreDiff < 0
            ? `，综合评分变化 ${scoreDiff} 分`
            : "";
      void messageApi.success(
        result.applied_ids.length > 0
          ? `已应用 ${result.applied_ids.length} 项优化${result.live_updated ? "并热发布上线" : ""}${diffText}`
          : "选中的建议均已生效或无需重复应用"
      );
      return true;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "应用修复建议失败，请核对后重试";
      setError(msg);
      void messageApi.error(msg);
      return false;
    } finally {
      setApplying(false);
      setActiveActionId(null);
    }
  };

  /** 批量或单条忽略修复建议，忽略后重新扫描不会重复弹出。 */
  const executeDismissProposals = async (targetIds: string[]) => {
    if (!canManage || targetIds.length === 0) return;
    setDismissing(true);
    setActiveActionId(targetIds.length === 1 ? targetIds[0] : null);
    setError("");
    try {
      const next = await dismissSeoFixProposals(selectedSiteSlug, targetIds);
      setWorkspace(next);
      const dismissedSet = new Set(targetIds);
      setSelectedIds((prev) => prev.filter((id) => !dismissedSet.has(id)));
      setOverrides((prev) => {
        const copy = { ...prev };
        for (const id of targetIds) {
          delete copy[id];
        }
        return copy;
      });
      onSiteChanged?.();
      void messageApi.success(`已忽略 ${targetIds.length} 项优化建议`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "忽略建议失败，请稍后重试";
      setError(msg);
      void messageApi.error(msg);
    } finally {
      setDismissing(false);
      setActiveActionId(null);
    }
  };

  /** 切换单条可执行建议的批量勾选状态。 */
  const toggleSelectProposal = (proposalId: string, checked: boolean) => {
    setSelectedIds((prev) => {
      if (checked) {
        return prev.includes(proposalId) ? prev : [...prev, proposalId];
      }
      return prev.filter((id) => id !== proposalId);
    });
  };

  /** 全选或取消全选当前筛选视图下全部支持一键应用的待处理建议。 */
  const handleToggleSelectAllVisible = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of visibleAutoApplicableIds) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return Array.from(next);
    });
  };

  /** 打开单条可执行建议的微调内容弹窗。 */
  const openTweakModal = (proposal: SeoFixProposalItem) => {
    const draft = createTweakDraft(proposal, overrides[proposal.id], siteLocales);
    if (!draft) return;
    setTweakError("");
    setTweakDraft(draft);
  };

  /** 保存微调内容到本地覆写映射，不立即触发热发布。 */
  const handleSaveTweakOnly = () => {
    if (!tweakDraft) return;
    const validated = validateTweakDraft(tweakDraft);
    if ("error" in validated) {
      setTweakError(validated.error);
      return;
    }
    const proposalId = tweakDraft.proposal.id;
    setOverrides((prev) => ({
      ...prev,
      [proposalId]: validated.override,
    }));
    setSelectedIds((prev) =>
      prev.includes(proposalId) ? prev : [...prev, proposalId]
    );
    setTweakDraft(null);
    setTweakError("");
    void messageApi.success("已保存微调内容，可随批量或单条应用生效");
  };

  /** 保存微调内容并立即单独应用该建议至线上站点。 */
  const handleSaveTweakAndApply = async () => {
    if (!tweakDraft || !canManage) return;
    const validated = validateTweakDraft(tweakDraft);
    if ("error" in validated) {
      setTweakError(validated.error);
      return;
    }
    const proposalId = tweakDraft.proposal.id;
    setTweakError("");
    const ok = await executeApplyProposals([proposalId], {
      [proposalId]: validated.override,
    });
    if (ok) {
      setTweakDraft(null);
    } else {
      setTweakError("立即应用失败，请检查下方提示或调整内容后重试");
    }
  };

  /** 将文章选题补缺建议一键交接至站点维护 -> 文章发布中心生成。 */
  const handleJumpToArticleStudio = (proposal: SeoFixProposalItem) => {
    if (proposal.payload.kind !== "article_topic") return;
    const p = proposal.payload;
    onNavigate?.("maintenance", {
      siteSlug: selectedSiteSlug,
      subTab: "articles",
      articleTopic: {
        topic: p.topic,
        angle: p.angle,
        category: p.category,
        layout: p.recommended_layout,
        relatedProductSlugs: p.related_product_slugs,
        origin: "seo-gap",
        originRef: proposal.id,
      },
    });
  };

  /** 将实拍图或 Alt 提示精准跳转至企业画像或可视化设计台处理。 */
  const handleJumpToMediaFix = (
    proposal: SeoFixProposalItem,
    destination: "auto" | "profile" | "studio" = "auto"
  ) => {
    if (proposal.payload.kind !== "media_alt_hint") return;
    const preferProfile =
      destination === "profile" ||
      (destination === "auto" && proposal.payload.media_owner === "product");
    if (preferProfile) {
      onNavigate?.("enterprise", {
        siteSlug: selectedSiteSlug,
        subTab: "profile",
        focusProductSku: extractMediaFocusSku(proposal),
      });
      return;
    }
    onNavigate?.("maintenance", {
      siteSlug: selectedSiteSlug,
      subTab: "studio",
      route: proposal.target_route,
    });
  };

  /** 协调内嵌子视图发起的跨页导航：属于本中心内部页签时原地切换，其余转发外层壳层。 */
  const handleChildNavigate = useCallback(
    (tab: string, options?: ChildNavigateOptions) => {
      const sameSite =
        !options?.siteSlug || options.siteSlug === selectedSiteSlug;
      if (sameSite) {
        if (tab === "seo-geo") {
          switchSubTab("audit");
          return;
        }
        if (tab === "maintain") {
          if (embeddedInMaintenance) {
            onNavigate?.("maintenance", {
              siteSlug: selectedSiteSlug,
              subTab: "flywheel",
            });
            return;
          }
          switchSubTab("maintain");
          return;
        }
        if (tab === "review") {
          switchSubTab("review");
          return;
        }
      }
      onNavigate?.(tab, options);
    },
    [embeddedInMaintenance, onNavigate, selectedSiteSlug, switchSubTab]
  );

  /** 当内嵌运维飞轮发布 FAQ 或巡检变化时，同步刷新一键修复工作台与外层站点计数。 */
  const handleChildSiteChanged = useCallback(() => {
    void loadWorkspace();
    void onRefreshEightLayer?.();
    onSiteChanged?.();
  }, [loadWorkspace, onRefreshEightLayer, onSiteChanged]);

  // 计算顶部 4 步闭环流程当前所处阶段
  const activeStepIndex = useMemo(() => {
    if (applyResult || currentSubTab === "review") return 3;
    if (currentSubTab === "audit" || currentSubTab === "maintain") return 0;
    if (selectedIds.length > 0) return 2;
    if (statusCounts.pending > 0) return 1;
    if (statusCounts.applied > 0) return 3;
    return 0;
  }, [
    applyResult,
    currentSubTab,
    selectedIds.length,
    statusCounts.applied,
    statusCounts.pending,
  ]);

  const overallScore = workspace?.overall_score ?? site?.geo_score ?? 0;
  const scoreTier = resolveScoreTier(overallScore);

  const nonZeroDeltas = useMemo(() => {
    if (!applyResult) return [];
    return Object.entries(applyResult.layer_deltas)
      .filter(([, delta]) => delta !== 0)
      .sort((a, b) => b[1] - a[1]);
  }, [applyResult]);

  /** 渲染默认「自检与一键修复」主工作面板。 */
  const renderFixWorkspace = () => {
    if (loading && !workspace) {
      return (
        <Card className="panel-card">
          <Skeleton active paragraph={{ rows: 6 }} />
        </Card>
      );
    }

    return (
      <div className="sf-seo-fix-stack">
        {!isAdmin ? (
          <Alert
            type="info"
            showIcon
            message="当前为租户只读视图"
            description="你可以完整查看本站 6 层评分、待处理建议与改前改后效果预览；重新扫描生成草案、微调内容与一键上线操作由系统管理员统一执行。"
          />
        ) : null}

        {error ? (
          <Alert
            type="error"
            showIcon
            message="操作未完成"
            description={error}
            action={
              <Button size="small" onClick={() => void loadWorkspace()}>
                刷新重试
              </Button>
            }
          />
        ) : null}

        {/* 从大屏进入时沿用八层体检口径，首屏预留给修复方案，按需展开检查证据。 */}
        {fromWall && effectiveEightLayer ? <section className="sf-wall-seo-overview" aria-label="八层体检结果">
          <div>
            <div className="sf-wall-panel-heading">
              <h1>八层体检 {effectiveEightLayer.weightedScore} 分</h1>
              <span>必改 {failedChecks.length} 项 · 警告 {warnings.length} 项</span>
            </div>
            <p>{firstIssue ? firstIssue.layer + " · " + firstIssue.title : "本次体检未发现必改项或警告"}</p>
          </div>
          <Space wrap>
            <Button aria-expanded={showWallLayers} onClick={() => setShowWallLayers(value => !value)}>
              {showWallLayers ? "收起八层明细" : "查看八层明细"}
            </Button>
            <Button icon={<ReloadOutlined />} loading={loading} disabled={generating || applying || dismissing}
              onClick={() => { void loadWorkspace(); void onRefreshEightLayer?.(); }}>刷新结果</Button>
            {canManage && <Button type="primary" icon={<ScanOutlined />} loading={generating}
              disabled={loading || applying || dismissing} onClick={() => void handleGenerateProposals()}>
              重新扫描并生成修复草案
            </Button>}
          </Space>
        </section> : <section
          className="sf-seo-overview-strip"
          aria-label="站点 SEO 与 GEO 评分总览"
        >
          <div className="sf-seo-score-hero">
            <Progress
              type="circle"
              size={76}
              percent={overallScore}
              strokeColor={scoreTier.strokeColor}
              strokeWidth={8}
            />
            <div className="sf-seo-score-copy">
              <div className="sf-seo-score-eyebrow">综合 SEO / GEO 评分</div>
              <div className="sf-seo-score-headline">
                <span className="sf-seo-score-number">{overallScore}</span>
                <span className={`sf-seo-score-tier ${scoreTier.tierClass}`}>
                  {scoreTier.label}
                </span>
              </div>
              <div className="sf-seo-counters-row">
                <span
                  className={`sf-seo-counter-chip ${
                    (workspace?.blockers_count ?? 0) > 0 ? "is-blocker" : ""
                  }`}
                >
                  阻断项 {workspace?.blockers_count ?? 0}
                </span>
                <span
                  className={`sf-seo-counter-chip ${
                    (workspace?.warnings_count ?? 0) > 0 ? "is-warning" : ""
                  }`}
                >
                  警告 {workspace?.warnings_count ?? 0}
                </span>
                <span className="sf-seo-counter-chip is-actionable">
                  可一键修复 {statusCounts.pendingAuto} 项
                </span>
              </div>
              <div className="sf-seo-scan-time">
                {workspace?.last_generated_at
                  ? `最近扫描生成于 ${formatDateTime(workspace.last_generated_at)}`
                  : "已基于当前线上/编译版本自动生成初始优化草案"}
              </div>
            </div>
          </div>

          <div className="sf-seo-layers-col">
            <div className="sf-seo-layers-head">
              <strong>6 层健康度分布（点击可跳转详细体检）</strong>
              <Space wrap size={8}>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={loading}
                  disabled={generating || applying || dismissing}
                  onClick={() => void loadWorkspace()}
                >
                  刷新评分
                </Button>
                {canManage ? (
                  <Button
                    type="primary"
                    icon={<ScanOutlined />}
                    loading={generating}
                    disabled={loading || applying || dismissing}
                    onClick={() => void handleGenerateProposals()}
                  >
                    重新扫描并生成修复草案
                  </Button>
                ) : null}
              </Space>
            </div>

            <div className="sf-seo-layer-chips">
              {LAYER_META_LIST.map((layerMeta) => {
                const layerScore =
                  workspace?.layer_scores?.[layerMeta.scoreKey] ?? 0;
                const tier = resolveScoreTier(layerScore).tierClass;
                return (
                  <button
                    key={layerMeta.scoreKey}
                    type="button"
                    className="sf-seo-layer-chip"
                    onClick={() => switchSubTab("audit")}
                  >
                    <span className="sf-seo-layer-chip-top">
                      <span className="sf-seo-layer-chip-name">
                        {layerMeta.label}
                      </span>
                      <span className={`sf-seo-layer-chip-score ${tier}`}>
                        {layerScore}
                      </span>
                    </span>
                    <span className="sf-seo-layer-chip-bar" aria-hidden="true">
                      <span
                        className={`sf-seo-layer-chip-fill ${tier}`}
                        style={{
                          width: `${Math.max(4, Math.min(100, layerScore))}%`,
                        }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>}

        {/* 1b. L1–L8 八层评测得分卡与可折叠探针明细 */}
        {effectiveEightLayer && (!fromWall || showWallLayers) ? (
          <Card
            className="panel-card"
            loading={loadingEightLayer && !effectiveEightLayer}
          >
            <div className="sf-an-card-head">
              <div>
                <div className="sf-an-card-title">
                  <SafetyCertificateOutlined style={{ color: "#2563eb" }} />
                  <span>
                    L1–L8 八层 GEO &amp; SEO 评测得分卡与探针明细（加权{" "}
                    {effectiveEightLayer.weightedScore} 分 ·{" "}
                    {effectiveEightLayer.grade} 级）
                  </span>
                </div>
                <div className="sf-an-card-sub">
                  按 L1–L8 权重分层折叠展示全部自动化探针证据、严重级别与合规条款校验结果
                </div>
              </div>
              <Space size={6} wrap>
                {effectiveEightLayer.activeRules.map((rule) => (
                  <Tooltip key={rule.id} title={rule.summary}>
                    <Tag
                      color={
                        rule.status === "compliant"
                          ? "success"
                          : rule.status === "warning"
                            ? "warning"
                            : "error"
                      }
                      style={{ marginInlineEnd: 0 }}
                    >
                      {rule.id} ·{" "}
                      {rule.status === "compliant"
                        ? "合规"
                        : rule.status === "warning"
                          ? "关注"
                          : "违规"}
                    </Tag>
                  </Tooltip>
                ))}
                {onRefreshEightLayer ? (
                  <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    onClick={() => void onRefreshEightLayer()}
                  >
                    刷新八层探针
                  </Button>
                ) : null}
              </Space>
            </div>

            <Collapse
              size="small"
              defaultActiveKey={fromWall && firstIssue ? [firstIssue.layer] : []}
              items={effectiveEightLayer.layers.map((layer) => {
                const layerProbes = effectiveEightLayer.probes.filter(
                  (probe: SeoProbeResult) => probe.layer === layer.id
                );
                const tier = resolveScoreTier(layer.score);
                return {
                  key: layer.id,
                  label: (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: 8,
                        width: "100%",
                      }}
                    >
                      <Space size={6} wrap>
                        <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                          {layer.id}
                        </Tag>
                        <strong>{layer.name}</strong>
                        <span className="mono-chip">权重 {layer.weight}%</span>
                        {layer.activeRules?.map((r) => (
                          <Tag
                            key={r}
                            color="purple"
                            style={{ marginInlineEnd: 0, fontSize: 11 }}
                          >
                            {r}
                          </Tag>
                        ))}
                      </Space>
                      <Space size={8} wrap>
                        <Tag
                          color={layer.gatePassed ? "success" : "error"}
                          style={{ marginInlineEnd: 0 }}
                        >
                          {layer.gatePassed ? "门禁通过" : "待整改"}
                        </Tag>
                        <span className="muted-text" style={{ fontSize: 12 }}>
                          通过 {layer.passedCount}/{layer.totalCount}
                          {layer.blockerCount > 0
                            ? ` · 阻断 ${layer.blockerCount}`
                            : ""}
                          {layer.warningCount > 0
                            ? ` · 警告 ${layer.warningCount}`
                            : ""}
                        </span>
                        <strong
                          className={`sf-seo-layer-chip-score ${tier.tierClass}`}
                        >
                          {layer.score} 分
                        </strong>
                      </Space>
                    </div>
                  ),
                  children: (
                    <div>
                      <div
                        className="muted-text"
                        style={{ fontSize: 12, marginBottom: 10 }}
                      >
                        门禁标准：{layer.gateSummary}
                      </div>
                      {layerProbes.length === 0 ? (
                        <div className="muted-text" style={{ fontSize: 12 }}>
                          该层级暂无明细探针记录。
                        </div>
                      ) : (
                        layerProbes.map((probe) => (
                          <div key={probe.id} className="sf-l8-probe-row">
                            <div>
                              <div className="sf-l8-probe-title">
                                <Tag
                                  color={
                                    probe.status === "pass"
                                      ? "success"
                                      : probe.status === "fail"
                                        ? "error"
                                        : probe.status === "warning"
                                          ? "warning"
                                          : "default"
                                  }
                                  style={{ marginInlineEnd: 0 }}
                                >
                                  {probe.status === "pass"
                                    ? "通过"
                                    : probe.status === "fail"
                                      ? "未通过"
                                      : probe.status === "warning"
                                        ? "警告"
                                        : "不适用"}
                                </Tag>
                                <span>{probe.title}</span>
                                <span className="mono-chip">{probe.id}</span>
                                {probe.ruleRef ? (
                                  <Tag
                                    color="purple"
                                    style={{ marginInlineEnd: 0, fontSize: 11 }}
                                  >
                                    {probe.ruleRef}
                                  </Tag>
                                ) : null}
                              </div>
                              {probe.evidence ? (
                                <div className="sf-l8-probe-evidence">
                                  证据：{probe.evidence}
                                  {probe.urlOrFile ? (
                                    <span
                                      className="mono-chip"
                                      style={{ marginInlineStart: 6 }}
                                    >
                                      {probe.urlOrFile}
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}
                              {probe.status !== "pass" && probe.remediation ? (
                                <div className="sf-l8-probe-remediation">
                                  整改建议：{probe.remediation}
                                </div>
                              ) : null}
                            </div>
                            <Space size={4} align="start">
                              <Tag
                                color={
                                  probe.impact === "high"
                                    ? "volcano"
                                    : probe.impact === "medium"
                                      ? "gold"
                                      : "default"
                                }
                                style={{ marginInlineEnd: 0, fontSize: 11 }}
                              >
                                {probe.impact === "high"
                                  ? "高影响"
                                  : probe.impact === "medium"
                                    ? "中影响"
                                    : "低影响"}
                              </Tag>
                              <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>
                                {probe.priority} · {probe.weightPoints}pt
                              </Tag>
                            </Space>
                          </div>
                        ))
                      )}
                    </div>
                  ),
                };
              })}
            />
          </Card>
        ) : null}

        {/* 2. 应用后实时评分对比喜报横幅 */}
        {applyResult ? (
          <section
            className="sf-seo-delta-banner"
            role="status"
            aria-live="polite"
          >
            <div className="sf-seo-delta-top">
              <div className="sf-seo-delta-headline">
                <span className="sf-seo-delta-icon" aria-hidden="true">
                  <RocketOutlined />
                </span>
                <div>
                  <div className="sf-seo-delta-title">
                    {applyResult.live_updated
                      ? `已确认并热发布 ${applyResult.applied_ids.length} 项优化上线`
                      : `已将 ${applyResult.applied_ids.length} 项优化写入站点档案`}
                  </div>
                  <div className="sf-seo-delta-score-line">
                    <span>综合评分</span>
                    <span className="sf-seo-delta-score-jump">
                      {applyResult.before_score} → {applyResult.after_score}
                    </span>
                    {applyResult.after_score - applyResult.before_score > 0 ? (
                      <span className="sf-seo-delta-badge is-up">
                        +{applyResult.after_score - applyResult.before_score} 分
                      </span>
                    ) : (
                      <span className="sf-seo-delta-badge is-flat">
                        {applyResult.after_score === applyResult.before_score
                          ? "保持高分"
                          : `${applyResult.after_score - applyResult.before_score} 分`}
                      </span>
                    )}
                    {applyResult.skipped_ids.length > 0 ? (
                      <span className="muted-text" style={{ fontSize: 12 }}>
                        （另有 {applyResult.skipped_ids.length} 项已跳过）
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              <Space wrap size={8}>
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
                <Button
                  size="small"
                  icon={<FileSearchOutlined />}
                  onClick={() => switchSubTab("audit")}
                >
                  复查 6 层详情
                </Button>
                <Button
                  size="small"
                  type="text"
                  onClick={() => setApplyResult(null)}
                >
                  收起
                </Button>
              </Space>
            </div>

            <div className="sf-seo-delta-pills">
              {nonZeroDeltas.length > 0 ? (
                nonZeroDeltas.map(([layerKey, delta]) => (
                  <span
                    key={layerKey}
                    className={`sf-seo-delta-pill ${
                      delta < 0 ? "is-negative" : ""
                    }`}
                  >
                    <span>{formatLayerName(layerKey)}</span>
                    <strong>{delta > 0 ? `+${delta}` : delta}</strong>
                  </span>
                ))
              ) : (
                <span className="sf-seo-delta-pill">
                  已完成档案同步与编译清单热发布，各层评分保持稳健
                </span>
              )}
            </div>
          </section>
        ) : null}

        {/* 3. 状态筛选 + 分类筛选 */}
        <div className="sf-seo-filters-bar">
          <div className="sf-seo-filters-row">
            <div
              className="sf-status-pills"
              role="group"
              aria-label="按建议处理状态筛选"
              style={{ marginBottom: 0 }}
            >
              {STATUS_FILTER_ORDER.map((tab) => {
                const count =
                  tab.key === "pending"
                    ? statusCounts.pending
                    : tab.key === "applied"
                      ? statusCounts.applied
                      : statusCounts.dismissed;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    className={`sf-status-pill ${tab.tone} ${
                      statusFilter === tab.key ? "is-active" : ""
                    }`}
                    aria-pressed={statusFilter === tab.key}
                    onClick={() => setStatusFilter(tab.key)}
                  >
                    <span>{tab.label}</span>
                    <span className="sf-status-pill-count">{count}</span>
                  </button>
                );
              })}
            </div>

            <div
              className="sf-seo-kind-pills"
              role="group"
              aria-label="按优化类别筛选"
            >
              {KIND_FILTER_ORDER.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`sf-seo-kind-pill ${
                    kindFilter === item.key ? "is-active" : ""
                  }`}
                  aria-pressed={kindFilter === item.key}
                  onClick={() => setKindFilter(item.key)}
                >
                  <span>{item.label}</span>
                  <span className="sf-seo-kind-count">
                    {kindCounts[item.key]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 管理员批量应用 / 忽略工具栏 */}
          {canManage &&
          statusFilter === "pending" &&
          visibleAutoApplicableIds.length > 0 ? (
            <div className="sf-seo-batch-bar">
              <div className="sf-seo-batch-left">
                <Checkbox
                  checked={allVisibleSelected}
                  indeterminate={someVisibleSelected}
                  disabled={busy}
                  onChange={(e) =>
                    handleToggleSelectAllVisible(e.target.checked)
                  }
                >
                  全选当前可一键应用项（{visibleAutoApplicableIds.length}）
                </Checkbox>
                <span className="sf-seo-batch-hint">
                  已选 <strong>{selectedIds.length}</strong> 项可执行优化
                </span>
              </div>

              <Space wrap size={8}>
                <Popconfirm
                  title={`确认一键应用并上线这 ${selectedIds.length} 项优化？`}
                  description="系统将把选中的 FAQ、文案或内链修复写入企业档案与设计覆写并立即热发布上线，同时自动重算 6 层评分变化。"
                  okText="确认应用上线"
                  cancelText="再检查一下"
                  disabled={selectedIds.length === 0 || busy}
                  onConfirm={() => {
                    void executeApplyProposals(selectedIds);
                  }}
                >
                  <Button
                    type="primary"
                    icon={<ThunderboltOutlined />}
                    loading={applying && activeActionId === null}
                    disabled={selectedIds.length === 0 || busy}
                  >
                    一键确认并应用上线 ({selectedIds.length} 项)
                  </Button>
                </Popconfirm>

                <Popconfirm
                  title={`确认批量忽略选中的 ${selectedIds.length} 项建议？`}
                  description="忽略后这些建议会归档至「已忽略」，后续重新扫描不会再次弹出。"
                  okText="确认忽略"
                  cancelText="取消"
                  disabled={selectedIds.length === 0 || busy}
                  onConfirm={() => {
                    void executeDismissProposals(selectedIds);
                  }}
                >
                  <Button
                    icon={<CloseCircleOutlined />}
                    loading={dismissing && activeActionId === null}
                    disabled={selectedIds.length === 0 || busy}
                  >
                    批量忽略
                  </Button>
                </Popconfirm>
              </Space>
            </div>
          ) : null}
        </div>

        {/* 4. 修复建议卡片列表 */}
        {visibleProposals.length === 0 ? (
          <Card className="panel-card">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                statusFilter === "pending"
                  ? kindFilter === "all"
                    ? "太棒了！当前暂无待处理的 SEO/GEO 优化建议，站点各层表现良好。"
                    : "当前分类下暂无待处理建议，可切换其他分类或点击「重新扫描并生成修复草案」。"
                  : statusFilter === "applied"
                    ? "暂无已应用的优化记录"
                    : "暂无已忽略的建议记录"
              }
            >
              {canManage && statusFilter === "pending" && kindFilter === "all" ? (
                <Button
                  type="primary"
                  icon={<ScanOutlined />}
                  loading={generating}
                  onClick={() => void handleGenerateProposals()}
                >
                  重新扫描并生成修复草案
                </Button>
              ) : null}
            </Empty>
          </Card>
        ) : (
          <div className="sf-seo-proposal-list">
            {visibleProposals.map((proposal) => {
              const sevMeta = SEVERITY_META[proposal.severity];
              const kindMeta = KIND_META[proposal.kind];
              const isPending = proposal.status === "pending";
              const isSelectable =
                canManage && isPending && proposal.auto_applicable;
              const isSelected = selectedIds.includes(proposal.id);
              const hasOverride = Boolean(overrides[proposal.id]);
              const isCardBusy = activeActionId === proposal.id;
              const afterPreviewText = resolveEffectiveAfterPreview(
                proposal,
                overrides[proposal.id],
                defaultLocale
              );

              return (
                <article
                  key={proposal.id}
                  className={`sf-seo-proposal-card ${sevMeta.cardClass} ${
                    isSelected ? "is-selected" : ""
                  } ${!canManage || !isPending ? "no-check" : ""}`}
                >
                  {canManage && isPending ? (
                    <div className="sf-seo-proposal-check">
                      {isSelectable ? (
                        <Checkbox
                          aria-label={`选择修复建议：${proposal.title}`}
                          checked={isSelected}
                          disabled={busy}
                          onChange={(e) =>
                            toggleSelectProposal(proposal.id, e.target.checked)
                          }
                        />
                      ) : (
                        <Tooltip title="该项需跳转至对应运营中心手动完成，不可批量自动应用">
                          <Checkbox disabled aria-label="不支持批量自动应用" />
                        </Tooltip>
                      )}
                    </div>
                  ) : null}

                  <div className="sf-seo-proposal-body">
                    <div className="sf-seo-proposal-head">
                      <div className="sf-seo-proposal-tags">
                        <Tag color={sevMeta.color}>{sevMeta.label}</Tag>
                        <Tag color={kindMeta.color}>{kindMeta.label}</Tag>
                        <Tag>{formatLayerName(proposal.layer)}</Tag>
                        {proposal.auto_applicable ? (
                          <Tag color="success">支持一键上线</Tag>
                        ) : (
                          <Tag color="default">引导前往处理</Tag>
                        )}
                        {hasOverride && isPending ? (
                          <Tag color="gold">已微调待应用</Tag>
                        ) : null}
                        {proposal.status === "applied" ? (
                          <Tag color="success" icon={<CheckCircleOutlined />}>
                            已应用上线
                          </Tag>
                        ) : null}
                        {proposal.status === "dismissed" ? (
                          <Tag color="default" icon={<CloseCircleOutlined />}>
                            已忽略
                          </Tag>
                        ) : null}
                      </div>

                      <div className="sf-seo-proposal-target">
                        <span>定位：{proposal.target_label}</span>
                        {proposal.target_route ? (
                          <span className="mono-chip">
                            {proposal.target_route}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <h3 className="sf-seo-proposal-title">{proposal.title}</h3>
                    <p className="sf-seo-proposal-desc">
                      {proposal.description}
                    </p>

                    <div className="sf-seo-proposal-impact">
                      <strong>预期收益</strong>
                      <span>{proposal.expected_impact}</span>
                    </div>

                    {proposal.before_preview || afterPreviewText ? (
                      <div className="sf-seo-diff-grid">
                        <div className="sf-seo-diff-box is-before">
                          <div className="sf-seo-diff-label">
                            <span>修改前</span>
                          </div>
                          <div>{proposal.before_preview || "（当前缺失或待补全）"}</div>
                        </div>
                        <div className="sf-seo-diff-arrow" aria-hidden="true">
                          <ArrowRightOutlined />
                        </div>
                        <div className="sf-seo-diff-box is-after">
                          <div className="sf-seo-diff-label">
                            <span>修改后</span>
                            {hasOverride && isPending ? (
                              <Tag
                                color="gold"
                                style={{ marginInlineEnd: 0, fontSize: 10.5 }}
                              >
                                已微调
                              </Tag>
                            ) : null}
                          </div>
                          <div>{afterPreviewText}</div>
                        </div>
                      </div>
                    ) : null}

                    <div className="sf-seo-proposal-footer">
                      <span className="sf-seo-proposal-meta-time">
                        {proposal.status === "applied" && proposal.applied_at
                          ? `已于 ${formatDateTime(proposal.applied_at)} 应用上线`
                          : proposal.status === "dismissed" &&
                              proposal.dismissed_at
                            ? `已于 ${formatDateTime(proposal.dismissed_at)} 忽略归档`
                            : `生成于 ${formatDateTime(proposal.created_at)}`}
                      </span>

                      {isPending ? (
                        <Space wrap size={8}>
                          {proposal.auto_applicable && canManage ? (
                            <>
                              <Button
                                size="small"
                                icon={<EditOutlined />}
                                disabled={busy}
                                onClick={() => openTweakModal(proposal)}
                              >
                                微调内容
                              </Button>
                              <Popconfirm
                                title="确认单独应用此项优化并上线？"
                                description="将立即写入档案或设计覆写并同步更新线上版本。"
                                okText="确认应用"
                                cancelText="取消"
                                disabled={busy}
                                onConfirm={() => {
                                  void executeApplyProposals([proposal.id]);
                                }}
                              >
                                <Button
                                  size="small"
                                  type="primary"
                                  ghost
                                  icon={<ThunderboltOutlined />}
                                  loading={applying && isCardBusy}
                                  disabled={busy}
                                >
                                  单独应用
                                </Button>
                              </Popconfirm>
                            </>
                          ) : null}

                          {proposal.kind === "article_topic" ? (
                            canManage ? (
                              <Button
                                size="small"
                                type="primary"
                                icon={<FileTextOutlined />}
                                disabled={!onNavigate || busy}
                                onClick={() =>
                                  handleJumpToArticleStudio(proposal)
                                }
                              >
                                去文章中心自设计生成
                              </Button>
                            ) : (
                              <Tag style={{ marginInlineEnd: 0 }}>
                                需由管理员前往文章中心生成
                              </Tag>
                            )
                          ) : null}

                          {proposal.kind === "media_alt_hint" ? (
                            <>
                              <Button
                                size="small"
                                type={canManage ? "primary" : "default"}
                                ghost={canManage}
                                icon={<PictureOutlined />}
                                disabled={!onNavigate || busy}
                                onClick={() =>
                                  handleJumpToMediaFix(proposal, "auto")
                                }
                              >
                                去补充实拍图 / 改版
                              </Button>
                              {proposal.payload.kind === "media_alt_hint" &&
                              proposal.payload.media_owner === "product" &&
                              proposal.target_route ? (
                                <Button
                                  size="small"
                                  type="link"
                                  disabled={!onNavigate || busy}
                                  onClick={() =>
                                    handleJumpToMediaFix(proposal, "studio")
                                  }
                                >
                                  去设计台查看页面
                                </Button>
                              ) : null}
                            </>
                          ) : null}

                          {canManage ? (
                            <Popconfirm
                              title="忽略这条优化建议？"
                              description="忽略后不会自动应用，后续重新扫描也不再重复提示。"
                              okText="确认忽略"
                              cancelText="取消"
                              disabled={busy}
                              onConfirm={() => {
                                void executeDismissProposals([proposal.id]);
                              }}
                            >
                              <Button
                                size="small"
                                loading={dismissing && isCardBusy}
                                disabled={busy}
                              >
                                忽略
                              </Button>
                            </Popconfirm>
                          ) : null}
                        </Space>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const tabItems: TabsProps["items"] = [
    {
      key: "fix",
      label: (
        <span className="sf-seo-hub-tab-label">
          <ThunderboltOutlined />
          <span>{fromWall ? "体检与修复方案" : "八层探针与一键修复"}</span>
          {statusCounts.pending > 0 ? (
            <Badge
              count={statusCounts.pending}
              size="small"
              overflowCount={99}
              color="#2563eb"
            />
          ) : null}
        </span>
      ),
      children: renderFixWorkspace(),
    },
    {
      key: "audit",
      label: (
        <span className="sf-seo-hub-tab-label">
          <FileSearchOutlined />
          <span>6 层详细体检</span>
        </span>
      ),
      children:
        currentSubTab === "audit" ? (
          <div className="sf-seo-hub-embedded">
            <SeoGeoAuditView
              key={`${selectedSiteSlug}:${fixApplyVersion}`}
              session={session}
              selectedSiteSlug={selectedSiteSlug}
              onNavigate={handleChildNavigate}
            />
          </div>
        ) : null,
    },
    ...(!embeddedInMaintenance
      ? [
          {
            key: "maintain",
            label: (
              <span className="sf-seo-hub-tab-label">
                <SyncOutlined />
                <span>巡检与 FAQ 飞轮</span>
                {(site?.pending_faq_drafts_count ?? 0) > 0 ? (
                  <Badge
                    count={site?.pending_faq_drafts_count}
                    size="small"
                    overflowCount={99}
                    color="#0284c7"
                  />
                ) : null}
              </span>
            ),
            children:
              currentSubTab === "maintain" ? (
                <div className="sf-seo-hub-embedded">
                  <MaintenanceFlywheelView
                    key={`${selectedSiteSlug}:${fixApplyVersion}`}
                    selectedSiteSlug={selectedSiteSlug}
                    session={session}
                    isAdmin={isAdmin}
                    onNavigate={handleChildNavigate}
                    onSiteChanged={handleChildSiteChanged}
                  />
                </div>
              ) : null,
          },
        ]
      : []),
    {
      key: "review",
      label: (
        <span className="sf-seo-hub-tab-label">
          <RobotOutlined />
          <span>深度 AI 复核</span>
        </span>
      ),
      children:
        currentSubTab === "review" ? (
          <div className="sf-seo-hub-embedded">
            <ReviewView
              key={`${selectedSiteSlug}:${fixApplyVersion}`}
              slug={selectedSiteSlug}
              isAdmin={isAdmin}
              onNavigate={handleChildNavigate}
            />
          </div>
        ) : null,
    },
  ];

  return (
    <div className="sf-seo-hub">
      {contextHolder}
      {!embeddedInMaintenance ? (
        <div className="page-heading">
          <div>
            <h1>SEO/GEO 自检与优化中心</h1>
            <p>
              打通 L1–L8 八层体检发现问题、生成可执行修复草案、确认一键热发布上线与评分对比复查的完整增长闭环。
            </p>
          </div>
          <Space wrap>
            <Button
              icon={<ExportOutlined />}
              href={liveSiteUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              查看线上站点
            </Button>
          </Space>
        </div>
      ) : null}

      {/* 顶部 4 步闭环引导条 */}
      {!fromWall && <Card className="sf-seo-hub-steps-card">
        <div className="sf-seo-hub-steps-head">
          <span className="sf-seo-hub-steps-title">
            <ThunderboltOutlined />
            <span>四步增长自优化闭环</span>
          </span>
          <Tag color={overallScore >= 90 ? "success" : "processing"}>
            当前综合评分 {overallScore} / 100
          </Tag>
        </div>
        <Steps
          size="small"
          current={activeStepIndex}
          items={[
            {
              title: "1. 自动体检发现问题",
              description: "扫描 6 层 SEO/GEO 指标与站内断链",
            },
            {
              title: "2. 生成可执行修复草案",
              description: "汇集 FAQ、文案、内链、选题与实拍图提示",
            },
            {
              title: "3. 确认并一键应用上线",
              description: "支持微调后批量热发布至线上站点",
            },
            {
              title: "4. 评分对比复查",
              description: "实时核对各层得分提升与复核记录",
            },
          ]}
        />
      </Card>}

      {/* 统一内部页签容器 */}
      <Card className="sf-seo-hub-tabs-card">
        <Tabs
          className="sf-seo-hub-tabs"
          activeKey={currentSubTab}
          items={tabItems}
          destroyInactiveTabPane={false}
          onChange={(nextKey) => {
            if (isValidSubTab(nextKey)) {
              switchSubTab(nextKey);
            }
          }}
        />
      </Card>

      {/* 微调可执行修复内容弹窗 */}
      <Modal
        title="微调优化内容（应用前确认）"
        open={Boolean(tweakDraft)}
        width="min(680px, 96vw)"
        onCancel={() => {
          if (applying) return;
          setTweakDraft(null);
          setTweakError("");
        }}
        footer={
          tweakDraft ? (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <div>
                {overrides[tweakDraft.proposal.id] ? (
                  <Button
                    size="small"
                    disabled={applying}
                    onClick={() => {
                      const id = tweakDraft.proposal.id;
                      setOverrides((prev) => {
                        const next = { ...prev };
                        delete next[id];
                        return next;
                      });
                      const reset = createTweakDraft(
                        tweakDraft.proposal,
                        undefined,
                        siteLocales
                      );
                      setTweakDraft(reset);
                      setTweakError("");
                    }}
                  >
                    恢复推荐原文
                  </Button>
                ) : null}
              </div>
              <Space wrap>
                <Button
                  disabled={applying}
                  onClick={() => {
                    setTweakDraft(null);
                    setTweakError("");
                  }}
                >
                  取消
                </Button>
                <Button disabled={applying} onClick={handleSaveTweakOnly}>
                  仅保存微调
                </Button>
                <Button
                  type="primary"
                  icon={<ThunderboltOutlined />}
                  loading={applying}
                  onClick={() => void handleSaveTweakAndApply()}
                >
                  保存并立即应用上线
                </Button>
              </Space>
            </div>
          ) : null
        }
        destroyOnClose
      >
        {tweakDraft ? (
          <div className="sf-seo-tweak-stack">
            <Alert
              type="info"
              showIcon
              message={tweakDraft.proposal.title}
              description="微调后的内容会先保存在本地草案中，点击「保存并立即应用上线」或在列表页勾选批量应用后才会正式发布上线。"
            />

            {tweakError ? (
              <Alert type="error" showIcon message={tweakError} />
            ) : null}

            {tweakDraft.proposal.payload.kind === "faq_coverage" ? (
              <>
                <div className="muted-text" style={{ fontSize: 12.5 }}>
                  事实依据来源：
                  <span className="mono-chip" style={{ marginInlineStart: 6 }}>
                    {tweakDraft.proposal.payload.source_ref}
                  </span>
                </div>
                {tweakDraft.locales.map((lang) => (
                  <div key={lang} className="sf-seo-tweak-locale-card">
                    <Tag
                      color="geekblue"
                      style={{ justifySelf: "start", marginInlineEnd: 0 }}
                    >
                      {formatLocaleLabel(lang)}
                    </Tag>
                    <div>
                      <label
                        htmlFor={`seo-tweak-faq-q-${lang}`}
                        className="sf-seo-tweak-field-label"
                      >
                        买家问题
                      </label>
                      <Input
                        id={`seo-tweak-faq-q-${lang}`}
                        maxLength={260}
                        value={tweakDraft.question[lang] ?? ""}
                        onChange={(e) =>
                          setTweakDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  question: {
                                    ...prev.question,
                                    [lang]: e.target.value,
                                  },
                                }
                              : null
                          )
                        }
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`seo-tweak-faq-a-${lang}`}
                        className="sf-seo-tweak-field-label"
                      >
                        核验事实答复
                      </label>
                      <Input.TextArea
                        id={`seo-tweak-faq-a-${lang}`}
                        rows={3}
                        maxLength={1200}
                        showCount
                        value={tweakDraft.answer[lang] ?? ""}
                        onChange={(e) =>
                          setTweakDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  answer: {
                                    ...prev.answer,
                                    [lang]: e.target.value,
                                  },
                                }
                              : null
                          )
                        }
                      />
                    </div>
                  </div>
                ))}
              </>
            ) : null}

            {tweakDraft.proposal.payload.kind === "meta_and_copy" ? (
              <>
                {tweakDraft.proposal.payload.fluff_terms?.length ? (
                  <Space wrap size={6}>
                    <span className="muted-text" style={{ fontSize: 12.5 }}>
                      已识别待清理夸大词：
                    </span>
                    {tweakDraft.proposal.payload.fluff_terms.map((term) => (
                      <Tag key={term} color="warning">
                        {term}
                      </Tag>
                    ))}
                  </Space>
                ) : null}
                {tweakDraft.locales.map((lang) => (
                  <div key={lang} className="sf-seo-tweak-locale-card">
                    <Tag
                      color="geekblue"
                      style={{ justifySelf: "start", marginInlineEnd: 0 }}
                    >
                      {formatLocaleLabel(lang)}
                    </Tag>
                    {tweakDraft.hasHeadline ? (
                      <div>
                        <label
                          htmlFor={`seo-tweak-copy-h-${lang}`}
                          className="sf-seo-tweak-field-label"
                        >
                          主标题（Headline）
                        </label>
                        <Input
                          id={`seo-tweak-copy-h-${lang}`}
                          maxLength={260}
                          value={tweakDraft.headline[lang] ?? ""}
                          onChange={(e) =>
                            setTweakDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    headline: {
                                      ...prev.headline,
                                      [lang]: e.target.value,
                                    },
                                  }
                                : null
                            )
                          }
                        />
                      </div>
                    ) : null}
                    {tweakDraft.hasSubheadline ? (
                      <div>
                        <label
                          htmlFor={`seo-tweak-copy-s-${lang}`}
                          className="sf-seo-tweak-field-label"
                        >
                          副标题（Subheadline）
                        </label>
                        <Input.TextArea
                          id={`seo-tweak-copy-s-${lang}`}
                          rows={2}
                          maxLength={260}
                          showCount
                          value={tweakDraft.subheadline[lang] ?? ""}
                          onChange={(e) =>
                            setTweakDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    subheadline: {
                                      ...prev.subheadline,
                                      [lang]: e.target.value,
                                    },
                                  }
                                : null
                            )
                          }
                        />
                      </div>
                    ) : null}
                  </div>
                ))}
              </>
            ) : null}

            {tweakDraft.proposal.payload.kind === "internal_link" ? (
              <div className="sf-seo-tweak-locale-card">
                <div className="muted-text" style={{ fontSize: 12.5 }}>
                  原失效链接：
                  <span className="mono-chip" style={{ marginInlineStart: 6 }}>
                    {tweakDraft.proposal.payload.current_href || "未知"}
                  </span>
                </div>
                <div>
                  <label
                    htmlFor="seo-tweak-link-href"
                    className="sf-seo-tweak-field-label"
                  >
                    替换后的有效站内路径（ctaHref）
                  </label>
                  <Input
                    id="seo-tweak-link-href"
                    maxLength={240}
                    placeholder={`例如 /${defaultLocale}/contact`}
                    value={tweakDraft.ctaHref}
                    onChange={(e) =>
                      setTweakDraft((prev) =>
                        prev ? { ...prev, ctaHref: e.target.value } : null
                      )
                    }
                  />
                </div>
                <div className="muted-text" style={{ fontSize: 12 }}>
                  仅支持填写本站已编译存在的站内相对路径（例如 /
                  {defaultLocale}/products、/{defaultLocale}/contact、/
                  {defaultLocale}/about）。
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
