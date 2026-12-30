"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Collapse,
  Divider,
  Drawer,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Skeleton,
  Slider,
  Space,
  Switch,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import {
  AimOutlined,
  AppstoreOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  CaretDownOutlined,
  CaretRightOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  CloudUploadOutlined,
  CodeOutlined,
  DeleteOutlined,
  DesktopOutlined,
  DownloadOutlined,
  ExportOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  GlobalOutlined,
  HistoryOutlined,
  InfoCircleOutlined,
  InteractionOutlined,
  LockOutlined,
  MobileOutlined,
  PauseCircleOutlined,
  PictureOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  RedoOutlined,
  ReloadOutlined,
  RocketOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  SendOutlined,
  SlidersOutlined,
  TabletOutlined,
  ThunderboltOutlined,
  UndoOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { previewStudioDraft } from "./studio-preview";
import {
  FOOTER_LAYOUT_LABELS,
  HEADER_LAYOUT_LABELS,
  INDUSTRY_LABELS,
  MOOD_LABELS,
} from "./ReferenceStylePreview";
import {
  AI_ASSEMBLY_PRESETS,
  MODULAR_CATEGORY_ORDER,
  MODULAR_COLUMNS_OPTIONS,
  MODULAR_DENSITY_OPTIONS,
  MODULAR_MEDIA_RATIO_OPTIONS,
  MODULAR_TONE_OPTIONS,
  SCOPED_AI_QUICK_PROMPTS,
  getBlockVariants,
  getModularBlockMeta,
  isRequiredModularBlock,
  mergeLibraryWithCatalog,
  type ModularPickerItem,
} from "./modular/ModularBlockCatalog";
import { BlockWireframeThumb } from "./modular/BlockWireframeThumb";
import { ModularPickerModal } from "./modular/ModularPickerModal";
import { BlueprintExportModal } from "./modular/BlueprintExportModal";
import "./modular/modular-builder.css";
import {
  STUDIO_BRIDGE_CHANNEL,
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  type BlockContentOverride,
  type BlockLocalStyle,
  type BlockPresentation,
  type BuildHistoryItem,
  type BuildInspection,
  type BuildVersions,
  type ChromeOverrides,
  type CustomBlockPlacement,
  type DesignStudioBlockItem,
  type DesignStudioBlockSubitem,
  type DesignStudioPageSummary,
  type DesignStudioSlotMediaItem,
  type DesignStudioState,
  type DesignStudioTokensPatch,
  type DesignTokens,
  type FooterLayout,
  type HeaderLayout,
  type HeroSlideOverride,
  type IndustryKind,
  type LocaleEditScope,
  type PageType,
  type ReleasePointer,
  type ScopedOptimizeDiffItem,
  type SiteMediaAssetItem,
  type SiteOptimizeTurn,
  type StorefrontSkeleton,
  type StudioBridgeMessage,
  type StudioBridgeQuickAction,
  type StudioTargetDescriptor,
  type StudioTargetKind,
  type SurfaceMood,
  type ThemeOverrides,
} from "@siteforge/contracts";
import {
  AdminRequestError,
  decideBuildVersion,
  downloadEjectZip,
  fetchBuildInspection,
  fetchBuildVersions,
  fetchDesignStudio,
  fetchOptimizeHistory,
  fetchSiteMediaPool,
  optimizeSiteDesign,
  requestAdmin,
  saveDesignStudio,
  undoDesignStudio,
  undoOptimizeChange,
} from "../api";

/** 跨模块跳转附加参数契约（与控制台壳体和产品/资料视图保持一致）。 */
export type AdminNavigateOptions = {
  siteSlug?: string;
  route?: string;
  focusProductSku?: string;
};

interface DesignStudioViewProps {
  slug: string;
  fromWall?: boolean;
  initialRoute?: string;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSiteChanged?: () => void;
}

interface MediaPickerTarget {
  kind: "block" | "slide";
  blockId: string;
  canonicalKey: string;
  slideKey?: string;
  label: string;
}

interface LastAiDiffState {
  status: string;
  reply: string;
  warning?: string;
  target: StudioTargetDescriptor;
  localeScope: LocaleEditScope;
  diff: ScopedOptimizeDiffItem[];
}

interface LocalDraftSnapshot {
  tokens: DesignTokens;
  clearedOptionalTokens: Partial<Record<NullableOptionalTokenKey, true>>;
  overrides: ThemeOverrides;
  blockVariants: Record<string, BlockPresentation>;
  blockOverrides: Record<string, BlockContentOverride>;
  chromeOverrides: ChromeOverrides;
  hiddenBlocks: string[];
  customBlocks: CustomBlockPlacement[];
  pageLayouts: Array<{ pageType: PageType; sections: string[] }>;
}

const SAFE_INTERNAL_HREF_RE = /^(?:\/[A-Za-z0-9/_?#=&%-]*|#[A-Za-z0-9_-]+)$/;
const VERIFIED_MEDIA_PATH_RE = /^\/media\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUTO_TOKEN_SENTINEL = "__auto__";

/** 服务端支持通过显式 null 清除并恢复“自动/默认策略”的可选设计令牌键。 */
const NULLABLE_OPTIONAL_TOKEN_KEYS = [
  "heroCarousel",
  "headerLayout",
  "footerLayout",
  "storefrontSkeleton",
  "surfaceMood",
] as const;
type NullableOptionalTokenKey = (typeof NULLABLE_OPTIONAL_TOKEN_KEYS)[number];

const TONE_LABELS: Record<string, string> = {
  default: "默认底色",
  tinted: "浅底色",
  dark: "深主色",
  brand: "品牌色",
  deep: "深墨色",
  primary: "品牌主色",
  surface: "浅灰底",
};

const BUILD_STATE_LABELS: Record<BuildHistoryItem["state"], { label: string; color: string }> = {
  running: { label: "生成中", color: "processing" },
  failed: { label: "生成失败", color: "error" },
  cancelled: { label: "已取消", color: "default" },
  paused: { label: "已暂停", color: "warning" },
  stale: { label: "资料已更新", color: "warning" },
  blocked: { label: "待处理", color: "warning" },
  deliverable: { label: "可发布", color: "success" },
};

const BLOCK_LOCALIZED_FIELDS = [
  "eyebrow",
  "badge",
  "headline",
  "subheadline",
  "primaryCtaLabel",
  "secondaryCtaLabel",
] as const;

const BLOCK_SCALAR_FIELDS = [
  "primaryCtaHref",
  "secondaryCtaHref",
  "heroImagePath",
  "showMetrics",
  "showSpotlight",
  "carouselMode",
  "carouselIntervalMs",
  "splitRatio",
] as const;

const LOCAL_STYLE_FIELDS = [
  "paddingScale",
  "maxWidth",
  "align",
  "overlayOpacity",
] as const;

const SLIDE_LOCALIZED_FIELDS = [
  "eyebrow",
  "headline",
  "subheadline",
  "ctaLabel",
  "secondaryCtaLabel",
] as const;

const SLIDE_SCALAR_FIELDS = [
  "hidden",
  "order",
  "ctaHref",
  "secondaryCtaHref",
  "imagePath",
] as const;

const PAGE_TYPE_LABELS: Record<PageType, string> = {
  home: "首页",
  "category-index": "分类列表",
  "product-detail": "产品详情",
  about: "关于我们",
  contact: "联系与询盘",
  faq: "买家问答",
  "industry-feature": "行业专题",
  articles: "文章列表页",
  "article-detail": "文章详情页",
};

const BLOCK_TYPE_LABELS: Record<string, string> = {
  HeroMetricsBlock: "首屏主视觉",
  BrandLogoWallBlock: "品牌与认证墙",
  FeatureHighlightsBlock: "核心优势",
  CategoryMatrixBlock: "分类导航矩阵",
  ProductShowcaseGridBlock: "产品目录展示",
  ProductSpecTableBlock: "产品规格参数表",
  ComparisonMatrixBlock: "型号参数对比表",
  FactoryProofGalleryBlock: "工厂与资质实景",
  ProcessTimelineBlock: "生产工艺流程",
  CaseStudiesBlock: "工程交付案例",
  ResourceDownloadsBlock: "技术资料下载中心",
  TestimonialsBlock: "核验采购方评价",
  MediaStoryBlock: "制造与产线叙事",
  SplitLayoutBlock: "双栏槽位容器",
  BentoGridBlock: "非对称 Bento 网格",
  BuyerFaqAccordionBlock: "买家常见问题",
  TopicIndexBlock: "专题索引",
  RfqInquiryFormBlock: "在线询盘表单",
};

const KIND_LABELS: Record<StudioTargetKind, string> = {
  chrome: "页头/页脚",
  block: "区块",
  subitem: "单帧",
};

const SLOT_LABELS: Record<string, string> = {
  left: "左栏",
  right: "右栏",
  cells: "单元格",
};

const MEDIA_ROLE_LABELS: Record<SiteMediaAssetItem["source_role"], string> = {
  hero: "首屏主图",
  factory: "工厂实景",
  product: "产品实拍",
  raw: "原始核验图",
};

const CHROME_OUTLINE_ITEMS: ReadonlyArray<{
  target_id: string;
  target_type: string;
  label: string;
  parent_target_id?: string;
}> = [
  {
    target_id: "chrome:utility-banner",
    target_type: "utility-banner",
    label: "顶部联络通栏",
    parent_target_id: "chrome:header",
  },
  {
    target_id: "chrome:header",
    target_type: "header",
    label: "站点页头导航",
  },
  {
    target_id: "chrome:footer-cta",
    target_type: "footer-cta",
    label: "页脚询盘转化横幅",
    parent_target_id: "chrome:footer",
  },
  {
    target_id: "chrome:footer",
    target_type: "footer",
    label: "站点页脚",
  },
];

const VARIANT_LABELS: Record<string, string> = {
  split: "左右分栏",
  centered: "居中构图",
  banner: "主色渐变通栏",
  "editorial-fullbleed": "全幅画册深底",
  "bento-showcase": "拼盘网格首屏",
  "industrial-spec": "工业规格总览",
  "spec-cards": "标准参数卡",
  "lookbook-grid": "3:4 画册网格",
  "asymmetric-feature": "首款主推不对称",
  "compact-list": "紧凑工程目录行",
  cards: "标准等宽卡",
  "bento-grid": "错落 Bento 网格",
  "numbered-editorial": "编号杂志横栏",
  "editorial-tiles": "大图叠层砖块",
  "compact-directory": "双栏紧凑索引",
  mosaic: "标准画廊双栏",
  "split-showcase": "左大右双拼贴",
  "editorial-dossier": "杂志左栏档案",
  grid: "等宽步骤卡",
  "connected-rail": "顶线贯穿轨道",
  "vertical-editorial": "左黏性右纵列",
  "editorial-split": "编辑双栏案例",
  "compact-strip": "紧凑案例横条",
  table: "工程资料清单",
  "card-grid": "下载卡片网格",
  "quotes-grid": "多列评价网格",
  "featured-quote": "大字领衔引语",
  "split-left": "左文右图叙事",
  "split-right": "左图右文叙事",
  "cinema-band": "宽银幕叙事横幅",
  "50-50": "50 / 50 等宽双栏",
  "60-40": "60 / 40 左宽右窄",
  "40-60": "40 / 60 左窄右宽",
  "sticky-left": "左侧吸顶双栏",
  asymmetric: "错落 Bento 网格",
  "metrics-first": "指标领衔网格",
};

const HEADER_SHELL_CARDS: ReadonlyArray<{
  value: HeaderLayout;
  label: string;
  desc: string;
}> = [
  { value: "utility-industrial", label: HEADER_LAYOUT_LABELS["utility-industrial"], desc: "顶部联络+社媒条 + 导航栏" },
  { value: "clean-floating", label: HEADER_LAYOUT_LABELS["clean-floating"], desc: "单层通透留白 + 居中胶囊导航" },
  { value: "centered-editorial", label: HEADER_LAYOUT_LABELS["centered-editorial"], desc: "品牌字标居中 + 左右对称导航" },
  { value: "split-enterprise", label: HEADER_LAYOUT_LABELS["split-enterprise"], desc: "左置品牌与导航 + 右直联电话" },
];

const FOOTER_SHELL_CARDS: ReadonlyArray<{
  value: FooterLayout;
  label: string;
  desc: string;
}> = [
  { value: "enterprise-4col", label: FOOTER_LAYOUT_LABELS["enterprise-4col"], desc: "品牌 + 产品系列 + 导航 + 联系" },
  { value: "cta-banded", label: FOOTER_LAYOUT_LABELS["cta-banded"], desc: "顶部高亮询盘横幅 + 三栏页脚" },
  { value: "minimal-editorial", label: FOOTER_LAYOUT_LABELS["minimal-editorial"], desc: "大字品牌 + 水平导航极简单行" },
  { value: "compact-3col", label: FOOTER_LAYOUT_LABELS["compact-3col"], desc: "标准三栏企业基础页脚" },
];

interface FontPairingOption {
  id: string;
  label: string;
  headingFont: string;
  bodyFont: string;
}

const CURATED_FONT_PAIRINGS: readonly FontPairingOption[] = [
  { id: "space-inter", label: "Space Grotesk + Inter（工业精密）", headingFont: "Space Grotesk", bodyFont: "Inter" },
  { id: "jakarta-inter", label: "Plus Jakarta Sans + Inter（现代几何）", headingFont: "Plus Jakarta Sans", bodyFont: "Inter" },
  { id: "playfair-source", label: "Playfair Display + Source Sans 3（画册衬线）", headingFont: "Playfair Display", bodyFont: "Source Sans 3" },
  { id: "merriweather-inter", label: "Merriweather + Inter（权威编辑）", headingFont: "Merriweather", bodyFont: "Inter" },
  { id: "space-ibm", label: "Space Grotesk + IBM Plex Sans（工程参数）", headingFont: "Space Grotesk", bodyFont: "IBM Plex Sans" },
  { id: "sora-inter", label: "Sora + Inter（深色科技）", headingFont: "Sora", bodyFont: "Inter" },
  { id: "dm-inter", label: "DM Sans + Inter（极简制造）", headingFont: "DM Sans", bodyFont: "Inter" },
  { id: "geist-inter", label: "Geist + Inter（现代 SaaS）", headingFont: "Geist", bodyFont: "Inter" },
];

const CURATED_HEADING_FONTS = [
  "Space Grotesk",
  "Plus Jakarta Sans",
  "Playfair Display",
  "Merriweather",
  "Sora",
  "DM Sans",
  "Geist",
  "Inter",
  "IBM Plex Sans",
] as const;

const CURATED_BODY_FONTS = [
  "Inter",
  "IBM Plex Sans",
  "Source Sans 3",
  "DM Sans",
  "Plus Jakarta Sans",
  "Geist",
] as const;

const SKELETON_OPTIONS: Array<{ value: StorefrontSkeleton; label: string }> = [
  { value: "standard", label: "标准通用骨架" },
  { value: "industrial-precision", label: "精密工业规格" },
  { value: "brand-catalogue", label: "品牌画册目录" },
  { value: "conversion-landing", label: "高转化落地页" },
  { value: "editorial", label: "编辑部图册" },
];

const MEDIA_PICKER_BLOCK_TYPES = new Set([
  "HeroMetricsBlock",
  "MediaStoryBlock",
  "FactoryProofGalleryBlock",
]);

const LIGHT_CANVAS = "#FFFFFF";
const DARK_TECH_CANVAS = "#0B1120";

/** 提取预设卡片短标题，避免在窄栏中折行过长。 */
function presetShortTitle(label: string): string {
  const cut = label.split(/[（(]/)[0]?.trim();
  return cut || label;
}

/** 计算十六进制颜色的 WCAG 2.1 相对亮度。 */
function relativeLuminance(hex: string): number | null {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return null;
  const ch = (i: number) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
}

/** 在客户端实时估算任意两种颜色间的 WCAG 对比度，保存前仍由服务端强制复核。 */
function estimateContrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  if (lumA === null || lumB === null) return 1;
  const hi = Math.max(lumA, lumB);
  const lo = Math.min(lumA, lumB);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

/** 校验站内安全跳转路径格式（仅允许以 / 或 # 开头的站内路径）。 */
function isValidInternalHref(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return !trimmed.startsWith("//") && SAFE_INTERNAL_HREF_RE.test(trimmed);
}

/** 清理多语种文案字典中的空白条目，全部为空时返回 undefined。 */
function cleanLocalizedMap(
  map: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!map) return undefined;
  const next: Record<string, string> = {};
  for (const [loc, raw] of Object.entries(map)) {
    const val = raw.trim();
    if (val) next[loc] = val;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 清理受控局部样式，全部为默认值或空时返回 undefined。 */
function cleanLocalStyle(
  style: BlockLocalStyle | undefined
): BlockLocalStyle | undefined {
  if (!style) return undefined;
  const next: BlockLocalStyle = {};
  if (style.paddingScale) next.paddingScale = style.paddingScale;
  if (style.maxWidth) next.maxWidth = style.maxWidth;
  if (style.align) next.align = style.align;
  if (
    typeof style.overlayOpacity === "number" &&
    Number.isFinite(style.overlayOpacity)
  ) {
    next.overlayOpacity = Math.min(0.85, Math.max(0.25, style.overlayOpacity));
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 清理提交前的单区块覆写映射，移除空字符串与空对象并校验站内链接与媒体白名单。 */
function sanitizeBlockOverridesForSave(
  overrides: Record<string, BlockContentOverride>
): { data: Record<string, BlockContentOverride>; error?: string } {
  const result: Record<string, BlockContentOverride> = {};

  for (const [key, raw] of Object.entries(overrides)) {
    if (!key.trim() || !raw) continue;
    const next: BlockContentOverride = {};

    const copyFields = [
      "eyebrow",
      "badge",
      "headline",
      "subheadline",
      "primaryCtaLabel",
      "secondaryCtaLabel",
    ] as const;
    for (const field of copyFields) {
      const cleaned = cleanLocalizedMap(raw[field]);
      if (cleaned) next[field] = cleaned;
    }

    const hrefFields = ["primaryCtaHref", "secondaryCtaHref"] as const;
    for (const field of hrefFields) {
      const val = raw[field]?.trim();
      if (val) {
        if (!isValidInternalHref(val)) {
          return { data: {}, error: `区块 ${key} 的站内链接「${val}」无效，仅允许以 / 或 # 开头` };
        }
        next[field] = val;
      }
    }

    if (raw.heroImagePath?.trim()) {
      const imgPath = raw.heroImagePath.trim();
      if (!VERIFIED_MEDIA_PATH_RE.test(imgPath)) {
        return { data: {}, error: `区块 ${key} 的图片路径必须来自已核验 /media/* 资产池` };
      }
      next.heroImagePath = imgPath;
    }

    if (typeof raw.showMetrics === "boolean") next.showMetrics = raw.showMetrics;
    if (typeof raw.showSpotlight === "boolean") next.showSpotlight = raw.showSpotlight;
    if (raw.carouselMode) next.carouselMode = raw.carouselMode;
    if (
      typeof raw.carouselIntervalMs === "number" &&
      Number.isFinite(raw.carouselIntervalMs)
    ) {
      next.carouselIntervalMs = Math.min(12000, Math.max(4000, Math.round(raw.carouselIntervalMs)));
    }
    if (raw.splitRatio) next.splitRatio = raw.splitRatio;

    const cleanedLocal = cleanLocalStyle(raw.localStyle);
    if (cleanedLocal) next.localStyle = cleanedLocal;

    if (raw.slides && raw.slides.length > 0) {
      const cleanedSlides: HeroSlideOverride[] = [];
      for (const slide of raw.slides) {
        if (!slide.slideKey || !/^[a-z0-9-]+$/.test(slide.slideKey)) continue;
        const entry: HeroSlideOverride = { slideKey: slide.slideKey };
        let hasMutation = false;

        if (typeof slide.hidden === "boolean") {
          entry.hidden = slide.hidden;
          hasMutation = true;
        }
        if (typeof slide.order === "number" && Number.isFinite(slide.order)) {
          entry.order = Math.min(10, Math.max(0, Math.round(slide.order)));
          hasMutation = true;
        }
        const slideCopyFields = [
          "eyebrow",
          "headline",
          "subheadline",
          "ctaLabel",
          "secondaryCtaLabel",
        ] as const;
        for (const field of slideCopyFields) {
          const cleaned = cleanLocalizedMap(slide[field]);
          if (cleaned) {
            entry[field] = cleaned;
            hasMutation = true;
          }
        }
        for (const field of ["ctaHref", "secondaryCtaHref"] as const) {
          const val = slide[field]?.trim();
          if (val) {
            if (!isValidInternalHref(val)) {
              return {
                data: {},
                error: `轮播单帧 ${slide.slideKey} 的站内链接「${val}」无效，仅允许以 / 或 # 开头`,
              };
            }
            entry[field] = val;
            hasMutation = true;
          }
        }
        if (slide.imagePath?.trim()) {
          const imgPath = slide.imagePath.trim();
          if (!VERIFIED_MEDIA_PATH_RE.test(imgPath)) {
            return {
              data: {},
              error: `轮播单帧 ${slide.slideKey} 的图片路径必须来自已核验 /media/* 资产池`,
            };
          }
          entry.imagePath = imgPath;
          hasMutation = true;
        }

        if (hasMutation) cleanedSlides.push(entry);
      }
      if (cleanedSlides.length > 0) {
        next.slides = cleanedSlides.slice(0, 6);
      }
    }

    if (Object.keys(next).length > 0) {
      result[key] = next;
    }
  }

  return { data: result };
}

/** 清理提交前的壳体覆写配置，移除空白字段并校验页脚按钮站内链接。 */
function sanitizeChromeOverridesForSave(
  chrome: ChromeOverrides
): { data: ChromeOverrides; error?: string } {
  const result: ChromeOverrides = {};

  if (chrome.utilityBanner) {
    const src = chrome.utilityBanner;
    const next: NonNullable<ChromeOverrides["utilityBanner"]> = {};
    if (typeof src.enabled === "boolean") next.enabled = src.enabled;
    if (typeof src.showSocials === "boolean") next.showSocials = src.showSocials;
    if (src.tone) next.tone = src.tone;
    const ann = cleanLocalizedMap(src.announcement);
    if (ann) next.announcement = ann;
    if (Object.keys(next).length > 0) {
      result.utilityBanner = next;
    }
  }

  if (chrome.footerCta) {
    const src = chrome.footerCta;
    const next: NonNullable<ChromeOverrides["footerCta"]> = {};
    if (typeof src.enabled === "boolean") next.enabled = src.enabled;
    if (src.tone) next.tone = src.tone;
    for (const field of ["eyebrow", "heading", "subheading", "primaryCtaLabel"] as const) {
      const cleaned = cleanLocalizedMap(src[field]);
      if (cleaned) next[field] = cleaned;
    }
    const href = src.primaryCtaHref?.trim();
    if (href) {
      if (!isValidInternalHref(href)) {
        return { data: {}, error: `页脚 CTA 链接「${href}」无效，仅允许以 / 或 # 开头` };
      }
      next.primaryCtaHref = href;
    }
    if (Object.keys(next).length > 0) {
      result.footerCta = next;
    }
  }

  return { data: result };
}

/** 将服务端 ISO 时间戳安全格式化为本地可读时间，非法或空值时返回占位符。 */
function formatDateTimeSafe(iso: string | undefined | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= 0) return "—";
  return parsed.toLocaleString();
}

/** 构造提交给服务端的全局令牌增量补丁，将被显式重置的可选令牌编码为 null 以便服务端删除键。 */
function buildDesignTokensPatch(
  nextTokens: DesignTokens,
  baselineTokens: DesignTokens,
  clearedOptional: Partial<Record<NullableOptionalTokenKey, true>>
): DesignStudioTokensPatch {
  const patch: DesignStudioTokensPatch = {};
  const keys = Object.keys(nextTokens) as Array<keyof DesignTokens>;
  for (const key of keys) {
    if (key === "themeOverrides") continue;
    const nextVal = nextTokens[key];
    const baseVal = baselineTokens[key];
    if (nextVal !== undefined && nextVal !== baseVal) {
      (patch as Record<string, unknown>)[key] = nextVal;
    }
  }
  for (const optKey of NULLABLE_OPTIONAL_TOKEN_KEYS) {
    const nextVal = nextTokens[optKey];
    const baseVal = baselineTokens[optKey];
    if (nextVal === undefined && (clearedOptional[optKey] || baseVal !== undefined)) {
      patch[optKey] = null;
    }
  }
  return patch;
}

/** 合并两份多语种文案字典，后者同语种覆盖前者，不同语种全部保留。 */
function mergeLocalizedRecord(
  base?: Record<string, string>,
  extra?: Record<string, string>
): Record<string, string> | undefined {
  if (!base && !extra) return undefined;
  if (!base) return { ...extra };
  if (!extra) return { ...base };
  return { ...base, ...extra };
}

/** 无损合并两条 Hero 轮播单帧覆写，保留不冲突的多语种文案与标量字段。 */
function mergeHeroSlideOverride(
  base: HeroSlideOverride,
  extra: HeroSlideOverride
): HeroSlideOverride {
  const merged: HeroSlideOverride = { ...base, ...extra, slideKey: extra.slideKey || base.slideKey };
  for (const field of SLIDE_LOCALIZED_FIELDS) {
    const combined = mergeLocalizedRecord(base[field], extra[field]);
    if (combined) merged[field] = combined;
    else delete merged[field];
  }
  return merged;
}

/** 无损合并两级区块内容覆写（如去语种键与精确块 ID），保留不冲突的多语种文案、局部样式与轮播单帧。 */
function mergeTwoBlockOverrides(
  base: BlockContentOverride | undefined,
  extra: BlockContentOverride | undefined
): BlockContentOverride {
  if (!base) return extra ? structuredClone(extra) : {};
  if (!extra) return structuredClone(base);

  const merged: BlockContentOverride = { ...base, ...extra };
  for (const field of BLOCK_LOCALIZED_FIELDS) {
    const combined = mergeLocalizedRecord(base[field], extra[field]);
    if (combined) merged[field] = combined;
    else delete merged[field];
  }
  if (base.localStyle || extra.localStyle) {
    merged.localStyle = { ...base.localStyle, ...extra.localStyle };
  }
  if (base.slides?.length || extra.slides?.length) {
    const slideMap = new Map<string, HeroSlideOverride>();
    for (const slide of base.slides ?? []) {
      slideMap.set(slide.slideKey, structuredClone(slide));
    }
    for (const slide of extra.slides ?? []) {
      const prev = slideMap.get(slide.slideKey);
      slideMap.set(
        slide.slideKey,
        prev ? mergeHeroSlideOverride(prev, slide) : structuredClone(slide)
      );
    }
    merged.slides = [...slideMap.values()];
  }
  return merged;
}

/** 判断 Hero 轮播单帧覆写是否已不含任何有效字段。 */
function isHeroSlideEmpty(slide: HeroSlideOverride): boolean {
  for (const field of SLIDE_SCALAR_FIELDS) {
    if (slide[field] !== undefined) return false;
  }
  for (const field of SLIDE_LOCALIZED_FIELDS) {
    const map = slide[field];
    if (map && Object.keys(map).length > 0) return false;
  }
  return true;
}

/** 判断单区块内容覆写对象是否已完全清空。 */
function isBlockOverrideEmpty(entry: BlockContentOverride): boolean {
  for (const field of BLOCK_SCALAR_FIELDS) {
    if (entry[field] !== undefined) return false;
  }
  for (const field of BLOCK_LOCALIZED_FIELDS) {
    const map = entry[field];
    if (map && Object.keys(map).length > 0) return false;
  }
  if (entry.localStyle && Object.keys(entry.localStyle).length > 0) return false;
  if (entry.slides && entry.slides.some((s) => !isHeroSlideEmpty(s))) return false;
  return true;
}

/** 按精确变更差量写入目标覆写键，并仅从单语种精确键中移除发生冲突的子字段，保留其余不冲突的单语种覆写。 */
function applyBlockOverrideDelta(
  prev: Record<string, BlockContentOverride>,
  writeKey: string,
  exactKeys: readonly string[],
  mergedBase: BlockContentOverride,
  nextMerged: BlockContentOverride
): Record<string, BlockContentOverride> {
  const updated: Record<string, BlockContentOverride> = { ...prev };
  const targetEntry: BlockContentOverride = prev[writeKey] ? structuredClone(prev[writeKey]) : {};
  const shadowKeys = exactKeys.filter((k) => k !== writeKey && Boolean(prev[k]));
  const shadowCopies: Record<string, BlockContentOverride> = {};
  for (const sk of shadowKeys) {
    shadowCopies[sk] = structuredClone(prev[sk]);
  }

  for (const field of BLOCK_SCALAR_FIELDS) {
    if (mergedBase[field] !== nextMerged[field]) {
      const nextVal = nextMerged[field];
      if (nextVal !== undefined) {
        (targetEntry as Record<string, unknown>)[field] = nextVal;
      } else {
        delete (targetEntry as Record<string, unknown>)[field];
      }
      for (const sk of shadowKeys) {
        delete (shadowCopies[sk] as Record<string, unknown>)[field];
      }
    }
  }

  for (const field of BLOCK_LOCALIZED_FIELDS) {
    const oldMap = mergedBase[field];
    const newMap = nextMerged[field];
    const locales = new Set([
      ...Object.keys(oldMap ?? {}),
      ...Object.keys(newMap ?? {}),
    ]);
    for (const loc of locales) {
      if (oldMap?.[loc] !== newMap?.[loc]) {
        const nextVal = newMap?.[loc];
        if (nextVal !== undefined) {
          targetEntry[field] = { ...(targetEntry[field] ?? {}), [loc]: nextVal };
        } else if (targetEntry[field]) {
          delete targetEntry[field][loc];
          if (Object.keys(targetEntry[field]).length === 0) {
            delete targetEntry[field];
          }
        }
        for (const sk of shadowKeys) {
          const shadowMap = shadowCopies[sk][field];
          if (shadowMap && Object.hasOwn(shadowMap, loc)) {
            delete shadowMap[loc];
            if (Object.keys(shadowMap).length === 0) {
              delete shadowCopies[sk][field];
            }
          }
        }
      }
    }
  }

  for (const sf of LOCAL_STYLE_FIELDS) {
    const oldVal = mergedBase.localStyle?.[sf];
    const newVal = nextMerged.localStyle?.[sf];
    if (oldVal !== newVal) {
      if (newVal !== undefined) {
        targetEntry.localStyle = { ...(targetEntry.localStyle ?? {}), [sf]: newVal };
      } else if (targetEntry.localStyle) {
        delete (targetEntry.localStyle as Record<string, unknown>)[sf];
        if (Object.keys(targetEntry.localStyle).length === 0) {
          delete targetEntry.localStyle;
        }
      }
      for (const sk of shadowKeys) {
        const shadowStyle = shadowCopies[sk].localStyle;
        if (shadowStyle && Object.hasOwn(shadowStyle, sf)) {
          delete (shadowStyle as Record<string, unknown>)[sf];
          if (Object.keys(shadowStyle).length === 0) {
            delete shadowCopies[sk].localStyle;
          }
        }
      }
    }
  }

  const oldSlideMap = new Map((mergedBase.slides ?? []).map((s) => [s.slideKey, s]));
  const newSlideMap = new Map((nextMerged.slides ?? []).map((s) => [s.slideKey, s]));
  const allSlideKeys = new Set([...oldSlideMap.keys(), ...newSlideMap.keys()]);

  const ensureTargetSlide = (slideKey: string): HeroSlideOverride => {
    const list = targetEntry.slides ?? [];
    let found = list.find((s) => s.slideKey === slideKey);
    if (!found) {
      found = { slideKey };
      targetEntry.slides = [...list, found];
    }
    return found;
  };

  for (const slideKey of allSlideKeys) {
    const oldSlide = oldSlideMap.get(slideKey);
    const newSlide = newSlideMap.get(slideKey);

    for (const sf of SLIDE_SCALAR_FIELDS) {
      if (oldSlide?.[sf] !== newSlide?.[sf]) {
        const nextVal = newSlide?.[sf];
        if (nextVal !== undefined) {
          const ts = ensureTargetSlide(slideKey);
          (ts as Record<string, unknown>)[sf] = nextVal;
        } else {
          const ts = targetEntry.slides?.find((s) => s.slideKey === slideKey);
          if (ts) delete (ts as Record<string, unknown>)[sf];
        }
        for (const sk of shadowKeys) {
          const ss = shadowCopies[sk].slides?.find((s) => s.slideKey === slideKey);
          if (ss) delete (ss as Record<string, unknown>)[sf];
        }
      }
    }

    for (const lf of SLIDE_LOCALIZED_FIELDS) {
      const oldMap = oldSlide?.[lf];
      const newMap = newSlide?.[lf];
      const locales = new Set([
        ...Object.keys(oldMap ?? {}),
        ...Object.keys(newMap ?? {}),
      ]);
      for (const loc of locales) {
        if (oldMap?.[loc] !== newMap?.[loc]) {
          const nextVal = newMap?.[loc];
          if (nextVal !== undefined) {
            const ts = ensureTargetSlide(slideKey);
            ts[lf] = { ...(ts[lf] ?? {}), [loc]: nextVal };
          } else {
            const ts = targetEntry.slides?.find((s) => s.slideKey === slideKey);
            if (ts?.[lf]) {
              delete ts[lf][loc];
              if (Object.keys(ts[lf]).length === 0) delete ts[lf];
            }
          }
          for (const sk of shadowKeys) {
            const ss = shadowCopies[sk].slides?.find((s) => s.slideKey === slideKey);
            if (ss?.[lf] && Object.hasOwn(ss[lf], loc)) {
              delete ss[lf][loc];
              if (Object.keys(ss[lf]).length === 0) delete ss[lf];
            }
          }
        }
      }
    }
  }

  if (targetEntry.slides) {
    targetEntry.slides = targetEntry.slides.filter((s) => !isHeroSlideEmpty(s));
    if (targetEntry.slides.length === 0) delete targetEntry.slides;
  }
  for (const sk of shadowKeys) {
    const shadow = shadowCopies[sk];
    if (shadow.slides) {
      shadow.slides = shadow.slides.filter((s) => !isHeroSlideEmpty(s));
      if (shadow.slides.length === 0) delete shadow.slides;
    }
    if (isBlockOverrideEmpty(shadow)) {
      delete updated[sk];
    } else {
      updated[sk] = shadow;
    }
  }

  if (isBlockOverrideEmpty(targetEntry)) {
    delete updated[writeKey];
  } else {
    updated[writeKey] = targetEntry;
  }

  return updated;
}

/** 合并同区块去语种键与精确块 ID 的内容覆写，便于检查器展示当前生效值。 */
function resolveMergedBlockOverride(
  blockOverrides: Record<string, BlockContentOverride>,
  blockId: string,
  canonicalKey: string,
  legacyBlockId?: string
): BlockContentOverride {
  const byCanonical = canonicalKey !== blockId ? blockOverrides[canonicalKey] : undefined;
  const byLegacy =
    legacyBlockId && legacyBlockId !== blockId && legacyBlockId !== canonicalKey
      ? blockOverrides[legacyBlockId]
      : undefined;
  const byExact = blockOverrides[blockId];
  const step1 = mergeTwoBlockOverrides(byCanonical, byLegacy);
  return mergeTwoBlockOverrides(step1, byExact);
}

/** 计算区块在 DOM 选区协议中的完整目标 ID（嵌套槽位包含 parent/slots.slot/ 前缀）。 */
function resolveBlockTargetId(block: DesignStudioBlockItem): string {
  if (block.parent_block_id && block.slot_name) {
    return `${block.parent_block_id}/slots.${block.slot_name}/${block.block_id}`;
  }
  return block.block_id;
}

/** 计算区块在跨语种覆写中的完整无碰撞键（嵌套槽位包含 parentCanonical/slots.slot/ 前缀）。 */
function resolveBlockCanonicalKey(
  block: DesignStudioBlockItem,
  locale: string,
  parentBlock?: DesignStudioBlockItem
): string {
  const own = block.canonical_key?.trim() || deriveCanonicalBlockKey(block.block_id, locale);
  if (block.parent_block_id && block.slot_name) {
    const parentCanonical =
      parentBlock?.canonical_key?.trim() ||
      deriveCanonicalBlockKey(block.parent_block_id, locale);
    return `${parentCanonical}/slots.${block.slot_name}/${own}`;
  }
  return own;
}

/** 判断指定区块在当前页面草稿中是否处于隐藏状态（兼容块 ID、跨语种键、页类型作用域键与旧版类型键）。 */
function isBlockHiddenForPage(
  block: DesignStudioBlockItem,
  pageType: PageType | undefined,
  hiddenList: readonly string[],
  blockTargetId: string,
  canonical: string
): boolean {
  if (block.locked) return false;
  const scopedTypeKey = pageType ? `${pageType}:${block.block_type}` : "";
  return (
    hiddenList.includes(block.block_id) ||
    hiddenList.includes(blockTargetId) ||
    hiddenList.includes(canonical) ||
    (block.canonical_key ? hiddenList.includes(block.canonical_key) : false) ||
    (scopedTypeKey ? hiddenList.includes(scopedTypeKey) : false) ||
    hiddenList.includes(block.block_type)
  );
}

/** 按优先级合并区块生效表现（默认 → 类型键 → 页类型作用域键 → 跨语种键 → 精确块 ID）。 */
function resolveBlockPresentationForPage(
  block: DesignStudioBlockItem,
  pageType: PageType | undefined,
  variantsMap: Record<string, BlockPresentation>,
  blockTargetId: string,
  canonical: string
): BlockPresentation {
  const scopedTypeKey = pageType ? `${pageType}:${block.block_type}` : "";
  return {
    ...block.presentation,
    ...(variantsMap[block.block_type] ?? {}),
    ...(scopedTypeKey ? variantsMap[scopedTypeKey] ?? {} : {}),
    ...(block.canonical_key ? variantsMap[block.canonical_key] ?? {} : {}),
    ...(variantsMap[block.block_id] ?? {}),
    ...(canonical ? variantsMap[canonical] ?? {} : {}),
    ...(blockTargetId ? variantsMap[blockTargetId] ?? {} : {}),
  };
}

/** 构造区块的标准选区描述符。 */
function buildBlockDescriptor(
  block: DesignStudioBlockItem,
  pageRoute: string,
  locale: string,
  parentBlock?: DesignStudioBlockItem
): StudioTargetDescriptor {
  const targetId = resolveBlockTargetId(block);
  const canonicalKey = resolveBlockCanonicalKey(block, locale, parentBlock);
  return {
    kind: "block",
    target_id: targetId,
    canonical_key: canonicalKey,
    target_type: block.block_type,
    label: BLOCK_TYPE_LABELS[block.block_type] ?? block.block_type,
    page_route: pageRoute,
    locale,
    ...(block.parent_block_id ? { parent_target_id: block.parent_block_id } : {}),
    ...(block.slot_name ? { slot_name: block.slot_name } : {}),
  };
}

/** 构造区块内部子单元（Hero 轮播单帧或 Bento 单元格）的标准选区描述符。 */
function buildSubitemDescriptor(
  block: DesignStudioBlockItem,
  subitem: DesignStudioBlockSubitem,
  pageRoute: string,
  locale: string
): StudioTargetDescriptor {
  return {
    kind: "subitem",
    target_id: subitem.subitem_id,
    canonical_key: subitem.canonical_key,
    target_type: subitem.subitem_type,
    label: subitem.label,
    page_route: pageRoute,
    locale,
    parent_target_id: block.block_id,
    ...(subitem.slide_id ? { slide_id: subitem.slide_id } : {}),
    ...(subitem.slide_key
      ? { slide_key: subitem.slide_key }
      : subitem.slide_id
        ? { slide_key: deriveCanonicalSlideKey(subitem.slide_id, locale) }
        : {}),
  };
}

/** 构造壳体区域的标准选区描述符。 */
function buildChromeDescriptor(
  chromeId: string,
  pageRoute: string,
  locale: string
): StudioTargetDescriptor {
  const found = CHROME_OUTLINE_ITEMS.find((item) => item.target_id === chromeId);
  return {
    kind: "chrome",
    target_id: found?.target_id ?? chromeId,
    canonical_key: found?.target_id ?? chromeId,
    target_type: found?.target_type ?? chromeId.replace(/^chrome:/, ""),
    label: found?.label ?? chromeId,
    page_route: pageRoute,
    locale,
    ...(found?.parent_target_id ? { parent_target_id: found.parent_target_id } : {}),
  };
}

/** 尝试将同源预览画布内当前目标区域的轻量占位或图片渲染为受控 WebP 视觉参考图（失败时优雅降级返回 undefined）。 */
function tryCaptureTargetWebp(
  frame: HTMLIFrameElement | null,
  targetId: string
): string | undefined {
  try {
    const doc = frame?.contentDocument;
    if (!doc) return undefined;
    const el =
      doc.querySelector<HTMLElement>(`[data-sf-target="${CSS.escape(targetId)}"]`) ??
      doc.querySelector<HTMLElement>(`[data-sf-block-id="${CSS.escape(targetId)}"]`);
    if (!el) return undefined;

    const img = el.querySelector<HTMLImageElement>("img");
    if (!img || !img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
      return undefined;
    }
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/webp", 0.78);
    if (!dataUrl.startsWith("data:image/webp;base64,") || dataUrl.length > 520_000) {
      return undefined;
    }
    return dataUrl;
  } catch {
    return undefined;
  }
}

/** 三栏区块/横幅/页头页脚可视化设计台：支持三层大纲树、暂停动画、已核验图库选图、多语种作用域、AI 选区改版及发布回滚闭环。 */
export function DesignStudioView({
  slug,
  fromWall,
  initialRoute,
  onNavigate,
  onSiteChanged,
}: DesignStudioViewProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [modalApi, modalContextHolder] = Modal.useModal();
  const [studio, setStudio] = useState<DesignStudioState | null>(null);
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [routeLoading, setRouteLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiUndoing, setAiUndoing] = useState(false);

  // 版本发布、多版本回滚、独立导出包与持久化 AI 撤销状态
  const [versions, setVersions] = useState<BuildVersions | null>(null);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [releaseDrawerOpen, setReleaseDrawerOpen] = useState(false);
  const [selectedReleaseCandidateId, setSelectedReleaseCandidateId] = useState<string>("");
  const [candidateInspection, setCandidateInspection] = useState<BuildInspection | null>(null);
  const [inspectionLoading, setInspectionLoading] = useState(false);
  const [releaseBusy, setReleaseBusy] = useState<"" | "verify" | "publish" | "rollback">("");
  const [ejectDownloading, setEjectDownloading] = useState(false);
  const [optimizeUndoTurnId, setOptimizeUndoTurnId] = useState<string | null>(null);
  const [lastAppliedAiTurn, setLastAppliedAiTurn] = useState<SiteOptimizeTurn | null>(null);

  const [activeLocale, setActiveLocale] = useState("");
  const [activePageType, setActivePageType] = useState<PageType>("home");
  const [activeRoute, setActiveRoute] = useState<string>("");
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [previewMode, setPreviewMode] = useState<"inspect" | "interact">("inspect");
  const [animationsPaused, setAnimationsPaused] = useState(false);
  const [stageZoom, setStageZoom] = useState<"fit" | "75" | "100">("fit");
  const [stageFullscreen, setStageFullscreen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<string>("block");
  const [leftPanelTab, setLeftPanelTab] = useState<"outline" | "library">("outline");
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [aiAssembleIndex, setAiAssembleIndex] = useState(0);
  const [pickerInsertAfter, setPickerInsertAfter] = useState<string | undefined>(undefined);
  const [pickerInsertHint, setPickerInsertHint] = useState<string | undefined>(undefined);
  const [localUndoStack, setLocalUndoStack] = useState<LocalDraftSnapshot[]>([]);
  const [localRedoStack, setLocalRedoStack] = useState<LocalDraftSnapshot[]>([]);

  // 统一三层选区状态（chrome / block / subitem）+ 面包屑祖先链
  const [selectedTarget, setSelectedTarget] = useState<StudioTargetDescriptor | null>(null);
  const [selectedAncestors, setSelectedAncestors] = useState<StudioTargetDescriptor[]>([]);
  const [localeScope, setLocaleScope] = useState<LocaleEditScope>("current-locale");

  // 大纲折叠状态
  const [chromeSectionOpen, setChromeSectionOpen] = useState(true);
  const [expandedBlockIds, setExpandedBlockIds] = useState<Record<string, boolean>>({});

  // 画布重载与 AI 改版状态
  const [iframeTick, setIframeTick] = useState(0);
  const [aiPrompt, setAiPrompt] = useState("");
  const [includeVisionRef, setIncludeVisionRef] = useState(false);
  const [lastAiDiff, setLastAiDiff] = useState<LastAiDiffState | null>(null);

  // 本地草稿编辑态（点击“保存为预览草稿”才提交服务端编译，绝不直接改动线上正式站）
  const [tokens, setTokens] = useState<DesignTokens | null>(null);
  const [clearedOptionalTokens, setClearedOptionalTokens] = useState<
    Partial<Record<NullableOptionalTokenKey, true>>
  >({});
  const [overrides, setOverrides] = useState<ThemeOverrides>({});
  const [blockVariants, setBlockVariants] = useState<Record<string, BlockPresentation>>({});
  const [blockOverrides, setBlockOverrides] = useState<Record<string, BlockContentOverride>>({});
  const [chromeOverrides, setChromeOverrides] = useState<ChromeOverrides>({});
  const [hiddenBlocks, setHiddenBlocks] = useState<string[]>([]);
  const [customBlocks, setCustomBlocks] = useState<CustomBlockPlacement[]>([]);
  const [pageLayouts, setPageLayouts] = useState<Array<{ pageType: PageType; sections: string[] }>>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  // 已核验 /media/* 媒体选择器状态
  const [mediaPickerTarget, setMediaPickerTarget] = useState<MediaPickerTarget | null>(null);
  const [mediaPool, setMediaPool] = useState<SiteMediaAssetItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaRoleFilter, setMediaRoleFilter] = useState<string>("all");
  const [mediaSearch, setMediaSearch] = useState("");

  // 单槽位素材对照、锁定、局部重做与补拍清单抽屉状态
  const [slotMediaDrawerOpen, setSlotMediaDrawerOpen] = useState(false);
  const [slotMediaFilter, setSlotMediaFilter] = useState<"all" | "reshoot" | "locked">("all");
  const [slotActionBusyKey, setSlotActionBusyKey] = useState<string>("");
  const [slotReworkAssetMap, setSlotReworkAssetMap] = useState<Record<string, string>>({});
  const [slotReworkFallbackMap, setSlotReworkFallbackMap] = useState<
    Record<string, "fit" | "stack" | "">
  >({});
  const [reshootExporting, setReshootExporting] = useState<"" | "markdown" | "json">("");

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const aiInputRef = useRef<TextAreaRef | null>(null);
  const slugRef = useRef(slug);
  slugRef.current = slug;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const studioFetchSeqRef = useRef(0);
  const routeFetchSeqRef = useRef(0);
  const mediaRequestSeqRef = useRef(0);
  const mediaPoolCacheKeyRef = useRef("");
  const lastAppliedInitialRouteRef = useRef<string | undefined>(undefined);
  const [stageSize, setStageSize] = useState({ width: 820, height: 640 });
  const [frameReady, setFrameReady] = useState(0);
  const [overflow, setOverflow] = useState(0);
  const frameWidth = viewport === "desktop" ? 1440 : viewport === "tablet" ? 768 : 390;

  const draftStateRef = useRef<LocalDraftSnapshot | null>(null);
  draftStateRef.current = tokens
    ? {
        tokens,
        clearedOptionalTokens,
        overrides,
        blockVariants,
        blockOverrides,
        chromeOverrides,
        hiddenBlocks,
        customBlocks,
        pageLayouts,
      }
    : null;

  /** 记录当前本地草稿快照以便执行本地撤销/重做。 */
  const pushLocalUndo = useCallback(() => {
    const current = draftStateRef.current;
    if (!current) return;
    const snap = structuredClone(current);
    setLocalUndoStack((prev) => [...prev.slice(-39), snap]);
    setLocalRedoStack([]);
  }, []);

  /** 将指定本地草稿快照还原到当前编辑态。 */
  const applyLocalSnapshot = useCallback((snap: LocalDraftSnapshot) => {
    setTokens(snap.tokens);
    setClearedOptionalTokens(snap.clearedOptionalTokens);
    setOverrides(snap.overrides);
    setBlockVariants(snap.blockVariants);
    setBlockOverrides(snap.blockOverrides);
    setChromeOverrides(snap.chromeOverrides);
    setHiddenBlocks(snap.hiddenBlocks);
    setCustomBlocks(snap.customBlocks);
    setPageLayouts(snap.pageLayouts);
    setDirty(true);
  }, []);

  /** 撤销上一步本地草稿调整（未保存前实时生效）。 */
  const handleLocalUndo = useCallback(() => {
    const current = draftStateRef.current;
    if (!current || localUndoStack.length === 0) return;
    const previous = localUndoStack[localUndoStack.length - 1];
    const currentClone = structuredClone(current);
    setLocalUndoStack((prev) => prev.slice(0, -1));
    setLocalRedoStack((prev) => [...prev.slice(-39), currentClone]);
    applyLocalSnapshot(previous);
    messageApi.info("已撤销上一步本地编辑");
  }, [localUndoStack, applyLocalSnapshot, messageApi]);

  /** 重做已撤销的本地草稿调整。 */
  const handleLocalRedo = useCallback(() => {
    const current = draftStateRef.current;
    if (!current || localRedoStack.length === 0) return;
    const next = localRedoStack[localRedoStack.length - 1];
    const currentClone = structuredClone(current);
    setLocalRedoStack((prev) => prev.slice(0, -1));
    setLocalUndoStack((prev) => [...prev.slice(-39), currentClone]);
    applyLocalSnapshot(next);
    messageApi.info("已重做本地编辑");
  }, [localRedoStack, applyLocalSnapshot, messageApi]);

  /** 向预览 iframe 发送强类型 sf-studio-v2 桥接消息。 */
  const postToPreview = useCallback((payload: StudioBridgeMessage) => {
    iframeRef.current?.contentWindow?.postMessage(payload, window.location.origin);
  }, []);

  /** 当存在未保存修改时弹出二次确认框，防止误操作覆盖草稿。 */
  const confirmIfDirty = useCallback(
    (content: string, onProceed: () => void) => {
      if (!dirtyRef.current) {
        onProceed();
        return;
      }
      modalApi.confirm({
        title: "有未保存更改，确认放弃并切换？",
        content,
        okText: "放弃修改并继续",
        okButtonProps: { danger: true },
        cancelText: "留在此页",
        onOk: onProceed,
      });
    },
    [modalApi]
  );

  /** 未保存草稿时阻止意外关闭或刷新浏览器标签页。 */
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  /** 将服务端状态同步到本地草稿表单。 */
  const hydrateFromState = useCallback((data: DesignStudioState, preferredRoute?: string) => {
    setStudio(data);
    setTokens(data.design_tokens);
    setClearedOptionalTokens({});
    setOverrides(data.theme_overrides ?? {});
    setBlockVariants(data.block_variants ?? {});
    setBlockOverrides(data.block_overrides ?? {});
    setChromeOverrides(data.chrome_overrides ?? {});
    setHiddenBlocks(data.hidden_blocks ?? []);
    setCustomBlocks(data.custom_blocks ?? []);
    setPageLayouts(data.page_layouts ?? []);
    setLocalUndoStack([]);
    setLocalRedoStack([]);
    setDirty(false);

    const targetRoute = preferredRoute || data.active_route || "";
    const matchedPage = targetRoute
      ? data.pages.find((p) => p.route === targetRoute)
      : undefined;

    if (matchedPage) {
      setActiveLocale(matchedPage.locale);
      setActivePageType(matchedPage.page_type);
      setActiveRoute(matchedPage.route);
    } else {
      setActiveLocale((prev) =>
        prev && data.locales.includes(prev) ? prev : data.default_locale
      );
      if (targetRoute) {
        setActiveRoute(targetRoute);
      }
    }
  }, []);

  /** 刷新站点版本发布状态与管理员 AI 改版撤销状态，确保刷新页面后仍清晰可见。 */
  const refreshReleaseContext = useCallback(
    async (canManage: boolean) => {
      const targetSlug = slug;
      setVersionsLoading(true);
      try {
        const [verRes, optRes] = await Promise.all([
          fetchBuildVersions(targetSlug).catch(() => null),
          canManage ? fetchOptimizeHistory(targetSlug).catch(() => null) : Promise.resolve(null),
        ]);
        if (slugRef.current !== targetSlug) return;
        if (verRes) {
          setVersions(verRes);
        }
        if (canManage && optRes) {
          setOptimizeUndoTurnId(optRes.undo_turn_id ?? null);
          const matchedTurn = optRes.undo_turn_id
            ? optRes.turns.find((t) => t.id === optRes.undo_turn_id) ?? null
            : null;
          setLastAppliedAiTurn(matchedTurn);
        } else if (!canManage) {
          setOptimizeUndoTurnId(null);
          setLastAppliedAiTurn(null);
        }
      } finally {
        if (slugRef.current === targetSlug) {
          setVersionsLoading(false);
        }
      }
    },
    [slug]
  );

  /** 拉取当前站点可视化设计台完整状态，并同步版本状态与 AI 撤销信息。 */
  const loadStudio = useCallback(
    async (route?: string) => {
      const seq = ++studioFetchSeqRef.current;
      const targetSlug = slug;
      setLoading(true);
      try {
        const data = await fetchDesignStudio(targetSlug, route);
        if (seq !== studioFetchSeqRef.current || slugRef.current !== targetSlug) return;
        hydrateFromState(data, route);
        void refreshReleaseContext(data.can_manage);
      } catch (error) {
        if (seq !== studioFetchSeqRef.current || slugRef.current !== targetSlug) return;
        messageApi.error(
          error instanceof AdminRequestError ? error.message : "加载可视化设计台失败"
        );
      } finally {
        if (seq === studioFetchSeqRef.current && slugRef.current === targetSlug) {
          setLoading(false);
        }
      }
    },
    [slug, hydrateFromState, refreshReleaseContext, messageApi]
  );

  /** 仅按路由拉取并合并新页面大纲到 studio.pages，严禁覆盖未保存草稿。 */
  const loadRouteOutline = useCallback(
    async (nextRoute: string) => {
      const seq = ++routeFetchSeqRef.current;
      const targetSlug = slug;
      setRouteLoading(true);
      try {
        const data = await fetchDesignStudio(targetSlug, nextRoute);
        if (seq !== routeFetchSeqRef.current || slugRef.current !== targetSlug) return;
        setStudio((prev) => {
          if (!prev || prev.slug !== data.slug) return prev;
          const byRoute = new Map<string, DesignStudioPageSummary>(
            prev.pages.map((p) => [p.route, p])
          );
          for (const page of data.pages) {
            byRoute.set(page.route, page);
          }
          return {
            ...prev,
            pages: [...byRoute.values()],
            available_routes: data.available_routes ?? prev.available_routes,
          };
        });
        const matched = data.pages.find((p) => p.route === nextRoute);
        if (matched) {
          setActiveLocale(matched.locale);
          setActivePageType(matched.page_type);
          setActiveRoute(matched.route);
        }
      } catch (error) {
        if (seq !== routeFetchSeqRef.current || slugRef.current !== targetSlug) return;
        messageApi.error(
          error instanceof AdminRequestError ? error.message : "加载目标页面大纲失败"
        );
      } finally {
        if (seq === routeFetchSeqRef.current && slugRef.current === targetSlug) {
          setRouteLoading(false);
        }
      }
    },
    [slug, messageApi]
  );

  // 切换站点时重置全部站点相关状态并按 initialRoute 初始化加载
  useEffect(() => {
    const normalizedInitial = initialRoute?.trim() || undefined;
    lastAppliedInitialRouteRef.current = normalizedInitial;
    setMediaPool([]);
    mediaPoolCacheKeyRef.current = "";
    setMediaPickerTarget(null);
    setLastAiDiff(null);
    setVersions(null);
    setSelectedReleaseCandidateId("");
    setCandidateInspection(null);
    setOptimizeUndoTurnId(null);
    setLastAppliedAiTurn(null);
    setReleaseDrawerOpen(false);
    void loadStudio(normalizedInitial);
    // initialRoute 的后续变化由下方路由切换副作用无损处理，避免因 initialRoute 变更整页重置草稿
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, loadStudio]);

  const pagesInLocale = useMemo(
    () => (studio?.pages ?? []).filter((p) => p.locale === activeLocale),
    [studio, activeLocale]
  );

  const activePage = useMemo(() => {
    if (activeRoute) {
      const exact = (studio?.pages ?? []).find((p) => p.route === activeRoute);
      if (exact) return exact;
    }
    return (
      pagesInLocale.find((p) => p.page_type === activePageType) ??
      pagesInLocale[0] ??
      null
    );
  }, [studio, activeRoute, pagesInLocale, activePageType]);

  /** 当前语种的完整可选路由清单（优先使用服务端下发的 available_routes，包含各产品详情页）。 */
  const localeRouteOptions = useMemo(() => {
    const routes = (studio?.available_routes ?? []).filter((r) => r.locale === activeLocale);
    if (routes.length > 0) {
      return routes.map((r) => ({
        value: r.route,
        label: r.label || `${PAGE_TYPE_LABELS[r.page_type as PageType] ?? r.page_type} · ${r.route}`,
        pageType: r.page_type as PageType,
      }));
    }
    return pagesInLocale.map((p) => ({
      value: p.route,
      label: `${PAGE_TYPE_LABELS[p.page_type] ?? p.page_type} · ${p.route}`,
      pageType: p.page_type,
    }));
  }, [studio?.available_routes, activeLocale, pagesInLocale]);

  /** 将当前页面的全部区块按顶层顺序 + 嵌套槽位子级重组，保留全深度查找索引。 */
  const { orderedAllBlocks, topLevelBlocks, childrenByParent, blockById } = useMemo(() => {
    if (!activePage) {
      return {
        orderedAllBlocks: [] as DesignStudioBlockItem[],
        topLevelBlocks: [] as DesignStudioBlockItem[],
        childrenByParent: new Map<string, DesignStudioBlockItem[]>(),
        blockById: new Map<string, DesignStudioBlockItem>(),
      };
    }

    const byId = new Map<string, DesignStudioBlockItem>();
    const topRaw: DesignStudioBlockItem[] = [];
    const childrenMap = new Map<string, DesignStudioBlockItem[]>();

    for (const block of activePage.blocks) {
      byId.set(block.block_id, block);
      const scopedTargetId = resolveBlockTargetId(block);
      if (scopedTargetId !== block.block_id) {
        byId.set(scopedTargetId, block);
      }
      if (block.parent_block_id) {
        const list = childrenMap.get(block.parent_block_id) ?? [];
        list.push(block);
        childrenMap.set(block.parent_block_id, list);
      } else {
        topRaw.push(block);
      }
    }

    const layout = pageLayouts.find((l) => l.pageType === activePage.page_type);
    const original = studio?.page_layouts.find((l) => l.pageType === activePage.page_type);
    let orderedTop = topRaw;
    if (layout && layout !== original) {
      const rank = new Map(layout.sections.map((s, idx) => [s, idx]));
      orderedTop = [...topRaw].sort(
        (a, b) => (rank.get(a.block_type) ?? 99) - (rank.get(b.block_type) ?? 99)
      );
    }

    const flattened: DesignStudioBlockItem[] = [];
    const visit = (item: DesignStudioBlockItem) => {
      flattened.push(item);
      const kids = childrenMap.get(item.block_id) ?? [];
      for (const kid of kids) visit(kid);
    };
    for (const rootItem of orderedTop) visit(rootItem);

    // 兜底：若存在孤立子级也一并保留
    for (const block of activePage.blocks) {
      if (!flattened.includes(block)) flattened.push(block);
    }

    return {
      orderedAllBlocks: flattened,
      topLevelBlocks: orderedTop,
      childrenByParent: childrenMap,
      blockById: byId,
    };
  }, [activePage, pageLayouts, studio]);

  /** 根据目标描述符在当前大纲中推导出完整的面包屑祖先链。 */
  const buildAncestorsForTarget = useCallback(
    (target: StudioTargetDescriptor): StudioTargetDescriptor[] => {
      if (!activePage) return [target];
      const chain: StudioTargetDescriptor[] = [target];
      let parentId = target.parent_target_id;
      let guard = 0;

      while (parentId && guard < 6) {
        guard += 1;
        if (parentId.startsWith("chrome:")) {
          const parentDesc = buildChromeDescriptor(parentId, activePage.route, activePage.locale);
          chain.unshift(parentDesc);
          parentId = parentDesc.parent_target_id;
          continue;
        }
        const parentBlock = blockById.get(parentId);
        if (!parentBlock) break;
        const grandParent = parentBlock.parent_block_id
          ? blockById.get(parentBlock.parent_block_id)
          : undefined;
        const parentDesc = buildBlockDescriptor(
          parentBlock,
          activePage.route,
          activePage.locale,
          grandParent
        );
        chain.unshift(parentDesc);
        parentId = parentBlock.parent_block_id;
      }
      return chain;
    },
    [activePage, blockById]
  );

  // 切换页面后若当前选中目标不在新页面中（且非壳体），自动选中首屏第一个顶层区块
  useEffect(() => {
    if (!activePage) return;
    setSelectedTarget((prev) => {
      if (prev && prev.kind === "chrome") {
        return { ...prev, page_route: activePage.route, locale: activePage.locale };
      }
      if (prev && prev.kind === "block" && blockById.has(prev.target_id)) {
        return prev;
      }
      if (prev && prev.kind === "subitem") {
        const hasSubitem = activePage.blocks.some((b) =>
          (b.subitems ?? []).some((s) => s.subitem_id === prev.target_id)
        );
        if (hasSubitem) return prev;
      }
      const first = topLevelBlocks[0];
      if (!first) return null;
      const desc = buildBlockDescriptor(first, activePage.route, activePage.locale);
      setSelectedAncestors([desc]);
      return desc;
    });
  }, [activePage, blockById, topLevelBlocks]);

  /** 选中并高亮任意三层目标（chrome / block / subitem），轮播单帧会自动触发切帧。 */
  const selectAndHighlightTarget = useCallback(
    (
      target: StudioTargetDescriptor | null,
      options?: {
        ancestors?: StudioTargetDescriptor[];
        slideIndex?: number;
        scroll?: boolean;
      }
    ) => {
      setSelectedTarget(target);
      if (!target) {
        setSelectedAncestors([]);
        postToPreview({
          channel: STUDIO_BRIDGE_CHANNEL,
          type: "sf-studio:highlight",
          targetId: null,
        });
        return;
      }

      setSelectedAncestors(options?.ancestors ?? buildAncestorsForTarget(target));

      if (target.kind === "subitem" && target.target_type === "hero-slide" && target.parent_target_id) {
        postToPreview({
          channel: STUDIO_BRIDGE_CHANNEL,
          type: "sf-studio:set-carousel-slide",
          blockId: target.parent_target_id,
          ...(target.slide_id ? { slideId: target.slide_id } : {}),
          ...(typeof options?.slideIndex === "number" ? { slideIndex: options.slideIndex } : {}),
        });
      }

      postToPreview({
        channel: STUDIO_BRIDGE_CHANNEL,
        type: "sf-studio:highlight",
        targetId: target.target_id,
        scroll: options?.scroll !== false,
      });
    },
    [buildAncestorsForTarget, postToPreview]
  );

  /** 切换语种并按需仅补充目标语种首页大纲，绝不丢失未保存草稿。 */
  const handleLocaleChange = useCallback(
    (nextLocale: string) => {
      setActiveLocale(nextLocale);
      const nextHome =
        (studio?.available_routes ?? []).find(
          (r) => r.locale === nextLocale && r.page_type === "home"
        )?.route ??
        (studio?.pages ?? []).find((p) => p.locale === nextLocale && p.page_type === "home")
          ?.route ??
        `/${nextLocale}`;
      setActivePageType("home");
      setActiveRoute(nextHome);
      if (!studio?.pages.some((p) => p.route === nextHome)) {
        void loadRouteOutline(nextHome);
      }
    },
    [studio, loadRouteOutline]
  );

  /** 切换页面路由（支持产品详情页等任意具体路由，未缓存大纲时仅增量合并，保留未保存修改）。 */
  const handleRouteChange = useCallback(
    (nextRoute: string) => {
      setActiveRoute(nextRoute);
      const existing = studio?.pages.find((p) => p.route === nextRoute);
      if (existing) {
        setActiveLocale(existing.locale);
        setActivePageType(existing.page_type);
        return;
      }
      const routeMeta = studio?.available_routes?.find((r) => r.route === nextRoute);
      if (routeMeta) {
        setActiveLocale(routeMeta.locale);
        setActivePageType(routeMeta.page_type as PageType);
      }
      void loadRouteOutline(nextRoute);
    },
    [studio, loadRouteOutline]
  );

  // 监听来自产品页等其他视图传入的 initialRoute 变化，无损导航到指定页面并按需拉取大纲
  useEffect(() => {
    const normalized = initialRoute?.trim() || undefined;
    if (!normalized || !studio || studio.slug !== slug) return;
    if (lastAppliedInitialRouteRef.current === normalized) return;
    lastAppliedInitialRouteRef.current = normalized;
    if (normalized !== activeRoute) {
      handleRouteChange(normalized);
    }
  }, [initialRoute, studio, slug, activeRoute, handleRouteChange]);

  /** 切换暂停动画状态并同步通知画布内的桥接器与轮播组件。 */
  const toggleAnimationsPaused = useCallback(() => {
    setAnimationsPaused((prev) => {
      const next = !prev;
      postToPreview({
        channel: STUDIO_BRIDGE_CHANNEL,
        type: "sf-studio:set-animations-paused",
        paused: next,
      });
      return next;
    });
  }, [postToPreview]);

  /** 加载当前站点的已核验实拍图片池，并与当前 preview_ref 绑定以防旧缓存与过期凭证。 */
  const loadMediaPool = useCallback(
    async (force = false) => {
      const targetSlug = slug;
      const previewRef = studio?.preview_ref ?? null;
      const cacheKey = `${targetSlug}::${previewRef ?? "raw"}`;
      if (!force && mediaPoolCacheKeyRef.current === cacheKey && mediaPool.length > 0) return;
      const seq = ++mediaRequestSeqRef.current;
      setMediaLoading(true);
      try {
        const res = await fetchSiteMediaPool(targetSlug, previewRef);
        if (seq !== mediaRequestSeqRef.current || slugRef.current !== targetSlug) return;
        mediaPoolCacheKeyRef.current = cacheKey;
        setMediaPool(res.items);
      } catch (error) {
        if (seq !== mediaRequestSeqRef.current || slugRef.current !== targetSlug) return;
        messageApi.error(
          error instanceof AdminRequestError ? error.message : "加载已核验媒体池失败"
        );
      } finally {
        if (seq === mediaRequestSeqRef.current && slugRef.current === targetSlug) {
          setMediaLoading(false);
        }
      }
    },
    [slug, studio?.preview_ref, mediaPool.length, messageApi]
  );

  // 预览版本（preview_ref）或站点切换时强制失效媒体池缓存，确保缩略图地址与 Cookie 始终最新
  useEffect(() => {
    setMediaPool([]);
    mediaPoolCacheKeyRef.current = "";
    if (mediaPickerTarget) {
      void loadMediaPool(true);
    }
    // 仅在 slug 或 preview_ref 变化时触发缓存失效
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, studio?.preview_ref]);

  /** 打开已核验媒体选择器模态框，强制刷新缩略图地址与 raw/候选预览 Cookie。 */
  const openMediaPicker = useCallback(
    (target: MediaPickerTarget) => {
      setMediaPickerTarget(target);
      setMediaRoleFilter("all");
      setMediaSearch("");
      void loadMediaPool(true);
    },
    [loadMediaPool]
  );

  /** 更新全局设计令牌的单个字段，显式清空可选令牌时记录以便保存时发送 null 删除键。 */
  const patchToken = <K extends keyof DesignTokens>(key: K, value: DesignTokens[K]) => {
    pushLocalUndo();
    setTokens((prev) => {
      if (!prev) return prev;
      if (value === undefined) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: value };
    });
    if ((NULLABLE_OPTIONAL_TOKEN_KEYS as readonly string[]).includes(key)) {
      const optKey = key as NullableOptionalTokenKey;
      setClearedOptionalTokens((prev) => {
        if (value === undefined) {
          return { ...prev, [optKey]: true };
        }
        if (!prev[optKey]) return prev;
        const next = { ...prev };
        delete next[optKey];
        return next;
      });
    }
    setDirty(true);
  };

  /** 计算当前作用域下（仅当前语言 vs 同步全语言）应写入的区块覆写键。 */
  const resolveWriteKey = useCallback(
    (blockId: string, canonicalKey?: string): string => {
      if (localeScope === "all-locales") {
        return canonicalKey?.trim() || deriveCanonicalBlockKey(blockId, activeLocale);
      }
      return blockId;
    },
    [localeScope, activeLocale]
  );

  /** 更新选中区块的受控 presentation 字段（受多语种作用域控制，自动兼容嵌套槽位限定键）。 */
  const patchBlockPresentation = useCallback(
    (block: DesignStudioBlockItem, patch: Partial<BlockPresentation>) => {
      pushLocalUndo();
      const parentBlock = block.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
      const targetId = resolveBlockTargetId(block);
      const canonical = resolveBlockCanonicalKey(block, activeLocale, parentBlock);
      const writeKey = resolveWriteKey(targetId, canonical);
      setBlockVariants((prev) => {
        const current = prev[writeKey] ?? {};
        const next: BlockPresentation = { ...current, ...patch };
        if (!next.variant) delete next.variant;
        if (!next.tone || next.tone === "default") delete next.tone;
        if (!next.columns) delete next.columns;
        if (!next.mediaRatio || next.mediaRatio === "auto") delete next.mediaRatio;
        const updated = { ...prev, [writeKey]: next };
        // 若同步全语言写入 canonicalKey，清理精确键中的同字段覆写以便预览立刻反映
        const scopedTypeKey = activePage ? `${activePage.page_type}:${block.block_type}` : "";
        const clearTargets = new Set([
          targetId,
          block.block_id,
          ...(scopedTypeKey ? [scopedTypeKey] : []),
          block.block_type,
        ]);
        for (const keyToPrune of clearTargets) {
          if (writeKey !== keyToPrune && updated[keyToPrune]) {
            const copy: BlockPresentation = { ...updated[keyToPrune] };
            for (const field of Object.keys(patch) as Array<keyof BlockPresentation>) {
              delete copy[field];
            }
            if (Object.keys(copy).length === 0) {
              delete updated[keyToPrune];
            } else {
              updated[keyToPrune] = copy;
            }
          }
        }
        return updated;
      });
      setDirty(true);
    },
    [pushLocalUndo, blockById, activeLocale, activePage, resolveWriteKey]
  );

  /** 更新单区块内容、横幅开关、局部样式或 Hero 轮播单帧覆写，按差量保留不冲突的单语种覆写字段。 */
  const updateBlockOverride = useCallback(
    (
      blockId: string,
      canonicalKey: string,
      updater: (current: BlockContentOverride) => BlockContentOverride
    ) => {
      const block = blockById.get(blockId);
      const parentBlock = block?.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
      const exactKey = block ? resolveBlockTargetId(block) : blockId;
      const resolvedCanonical = block
        ? resolveBlockCanonicalKey(block, activeLocale, parentBlock)
        : canonicalKey;
      const writeKey = resolveWriteKey(exactKey, resolvedCanonical);
      const exactKeys = [...new Set([exactKey, ...(block ? [block.block_id] : [])])];
      setBlockOverrides((prev) => {
        const mergedBase = resolveMergedBlockOverride(
          prev,
          exactKey,
          resolvedCanonical,
          block?.block_id
        );
        const nextMerged = updater(mergedBase);
        return applyBlockOverrideDelta(prev, writeKey, exactKeys, mergedBase, nextMerged);
      });
      setDirty(true);
    },
    [blockById, activeLocale, resolveWriteKey]
  );

  /** 更新 Hero 轮播指定单帧（slideKey）的覆写配置。 */
  const updateHeroSlideOverride = useCallback(
    (
      heroBlockId: string,
      heroCanonicalKey: string,
      slideKey: string,
      updater: (current: HeroSlideOverride) => HeroSlideOverride
    ) => {
      updateBlockOverride(heroBlockId, heroCanonicalKey, (current) => {
        const list = [...(current.slides ?? [])];
        const idx = list.findIndex((s) => s.slideKey === slideKey);
        const existing: HeroSlideOverride = idx >= 0 ? list[idx] : { slideKey };
        const nextSlide = updater(existing);
        if (idx >= 0) list[idx] = nextSlide;
        else list.push(nextSlide);
        return { ...current, slides: list };
      });
    },
    [updateBlockOverride]
  );

  /** 更新壳体通栏（utilityBanner / footerCta）覆写配置。 */
  const updateChromeOverride = useCallback(
    (updater: (current: ChromeOverrides) => ChromeOverrides) => {
      setChromeOverrides((prev) => updater(prev));
      setDirty(true);
    },
    []
  );

  /** 切换非核心区块在当前站点的显隐状态（受多语种作用域控制，自动兼容嵌套槽位限定键与页类型作用域键）。 */
  const toggleBlockHidden = useCallback(
    (blockId: string, hide: boolean) => {
      const block = blockById.get(blockId);
      if (block?.locked) return;
      pushLocalUndo();
      const parentBlock = block?.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
      const exactKey = block ? resolveBlockTargetId(block) : blockId;
      const canonical = block
        ? resolveBlockCanonicalKey(block, activeLocale, parentBlock)
        : deriveCanonicalBlockKey(blockId, activeLocale);
      const scopedTypeKey =
        block && activePage ? `${activePage.page_type}:${block.block_type}` : "";
      const writeKey = resolveWriteKey(exactKey, canonical);
      setHiddenBlocks((prev) => {
        const set = new Set(prev);
        if (hide) {
          set.add(writeKey);
        } else {
          set.delete(blockId);
          set.delete(exactKey);
          set.delete(canonical);
          if (block?.canonical_key) set.delete(block.canonical_key);
          if (scopedTypeKey) set.delete(scopedTypeKey);
          if (block?.block_type) set.delete(block.block_type);
        }
        return [...set];
      });
      setDirty(true);
    },
    [pushLocalUndo, blockById, activeLocale, activePage, resolveWriteKey]
  );

  const heroFirst = topLevelBlocks[0]?.block_type === "HeroMetricsBlock";

  /** 按顶层可见大纲移动区块，保留模板中因资料不足暂未渲染的条目。 */
  const moveBlockOrder = useCallback(
    (from: number, to: number) => {
      if (
        !activePage ||
        !studio?.can_manage ||
        !studio.layout_editable ||
        from === to ||
        !topLevelBlocks[from] ||
        !topLevelBlocks[to] ||
        (heroFirst && (from === 0 || to === 0))
      ) {
        return;
      }
      pushLocalUndo();
      const order = topLevelBlocks.map((b) => b.block_type);
      const [moved] = order.splice(from, 1);
      order.splice(to, 0, moved);
      setPageLayouts((prev) =>
        prev.map((layout) =>
          layout.pageType === activePage.page_type
            ? { ...layout, sections: [...new Set([...order, ...layout.sections])] }
            : layout
        )
      );
      setDirty(true);
    },
    [activePage, studio, topLevelBlocks, heroFirst, pushLocalUndo]
  );

  /** 打开「选择模块插入」可视化画廊弹窗并记录目标锚点位置。 */
  const openModularPicker = useCallback(
    (insertAfterBlockType?: string, insertHint?: string) => {
      setPickerInsertAfter(insertAfterBlockType);
      setPickerInsertHint(insertHint);
      setLibraryOpen(true);
    },
    []
  );

  /** 循环切换指定模块的版式变体（支持画布悬浮按钮与检查器联动）。 */
  const handleCycleBlockVariant = useCallback(
    (targetBlock: DesignStudioBlockItem) => {
      if (!studio?.can_manage) {
        messageApi.info("当前为只读预览账号，不可修改模块版式");
        return;
      }
      const variants = getBlockVariants(targetBlock.block_type, targetBlock.allowed_variants);
      if (variants.length === 0) {
        messageApi.info("该模块当前采用标准固定排版，可在右侧调整色调与留白密度");
        return;
      }
      const parentBlock = targetBlock.parent_block_id
        ? blockById.get(targetBlock.parent_block_id)
        : undefined;
      const targetId = resolveBlockTargetId(targetBlock);
      const canonical = resolveBlockCanonicalKey(targetBlock, activeLocale, parentBlock);
      const merged = resolveBlockPresentationForPage(
        targetBlock,
        activePage?.page_type,
        blockVariants,
        targetId,
        canonical
      );
      const curIdx = variants.findIndex((v) => v.id === merged.variant);
      const next = variants[(curIdx + 1) % variants.length];
      patchBlockPresentation(targetBlock, { variant: next.id });
      const blockLabel =
        BLOCK_TYPE_LABELS[targetBlock.block_type] ??
        getModularBlockMeta(targetBlock.block_type).label;
      messageApi.success(`已将「${blockLabel}」切换为「${next.label}」`);
    },
    [
      studio?.can_manage,
      blockById,
      activeLocale,
      activePage?.page_type,
      blockVariants,
      patchBlockPresentation,
      messageApi,
    ]
  );

  /** 移除非必选顶层模块：自定义块从 customBlocks 清理，内置块仅写入当前页/块级 hiddenBlocks（不删 pageLayouts 避免 422）。 */
  const handleDeleteOutlineBlock = useCallback(
    (block: DesignStudioBlockItem) => {
      if (!studio?.can_manage || !activePage) return;
      if (
        block.locked ||
        isRequiredModularBlock(block.block_type) ||
        block.block_type === "ProductSpecTableBlock"
      ) {
        messageApi.warning("核心首屏、规格表与询盘模块受转化护栏保护，不可移除");
        return;
      }
      pushLocalUndo();
      const parentBlock = block.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
      const exactKey = resolveBlockTargetId(block);
      const canonical = resolveBlockCanonicalKey(block, activeLocale, parentBlock);

      if (block.custom_block_id) {
        setCustomBlocks((prev) => prev.filter((item) => item.id !== block.custom_block_id));
        setHiddenBlocks((prev) =>
          prev.filter(
            (key) =>
              key !== block.block_id &&
              key !== exactKey &&
              key !== canonical &&
              key !== block.canonical_key
          )
        );
      } else {
        const scopedKey =
          localeScope === "all-locales"
            ? `${activePage.page_type}:${block.block_type}`
            : resolveWriteKey(exactKey, canonical);
        setHiddenBlocks((prev) => [...new Set([...prev, scopedKey])]);
      }

      if (
        selectedTarget?.kind === "block" &&
        (selectedTarget.target_id === block.block_id || selectedTarget.target_id === exactKey)
      ) {
        const fallback = topLevelBlocks.find((item) => item.block_id !== block.block_id);
        selectAndHighlightTarget(
          fallback ? buildBlockDescriptor(fallback, activePage.route, activePage.locale) : null
        );
      }
      setDirty(true);
      const label =
        BLOCK_TYPE_LABELS[block.block_type] ?? getModularBlockMeta(block.block_type).label;
      messageApi.info(
        block.custom_block_id
          ? `已删除自定义模块「${label}」（可随时点击本地撤销恢复）`
          : `已在本页隐藏「${label}」（可随时点击本地撤销或恢复显示）`
      );
    },
    [
      studio,
      activePage,
      pushLocalUndo,
      blockById,
      activeLocale,
      localeScope,
      resolveWriteKey,
      selectedTarget,
      topLevelBlocks,
      selectAndHighlightTarget,
      messageApi,
    ]
  );

  /** 响应 Shadow DOM 浮动快捷操作条发出的动作指令。 */
  const handleQuickAction = useCallback(
    (action: StudioBridgeQuickAction, target: StudioTargetDescriptor) => {
      selectAndHighlightTarget(target, { scroll: false });

      if (action === "ai-edit") {
        setInspectorTab("block");
        if (studio?.can_manage) {
          window.setTimeout(() => {
            aiInputRef.current?.focus();
          }, 60);
        } else {
          messageApi.info("当前为只读预览账号，无法发起 AI 局部改版");
        }
        return;
      }

      if (action === "swap-media") {
        setInspectorTab("block");
        if (!studio?.can_manage) {
          messageApi.info("当前为只读预览账号，仅可查看媒体库");
        }
        if (target.kind === "subitem" && target.target_type === "hero-slide" && target.parent_target_id) {
          const parentBlock = blockById.get(target.parent_target_id);
          const parentCanonical =
            parentBlock?.canonical_key ??
            deriveCanonicalBlockKey(target.parent_target_id, activeLocale);
          const slideKey =
            target.slide_key ??
            (target.slide_id ? deriveCanonicalSlideKey(target.slide_id, activeLocale) : undefined);
          if (slideKey) {
            openMediaPicker({
              kind: "slide",
              blockId: target.parent_target_id,
              canonicalKey: parentCanonical,
              slideKey,
              label: `${parentBlock?.heading || "首屏轮播"} · ${target.label}`,
            });
          }
          return;
        }
        if (target.kind === "block") {
          openMediaPicker({
            kind: "block",
            blockId: target.target_id,
            canonicalKey: target.canonical_key,
            label: target.label,
          });
        }
        return;
      }

      if (action === "select-parent") {
        if (target.parent_target_id && activePage) {
          const parentBlock = blockById.get(target.parent_target_id);
          if (parentBlock) {
            selectAndHighlightTarget(
              buildBlockDescriptor(parentBlock, activePage.route, activePage.locale)
            );
          } else if (target.parent_target_id.startsWith("chrome:")) {
            selectAndHighlightTarget(
              buildChromeDescriptor(target.parent_target_id, activePage.route, activePage.locale)
            );
          }
        }
        return;
      }

      if (!studio?.can_manage) {
        messageApi.info("当前为只读预览账号，不可修改页面配置");
        return;
      }

      if (action === "move-up" || action === "move-down") {
        if (target.kind === "block") {
          const idx = topLevelBlocks.findIndex((b) => b.block_id === target.target_id);
          if (idx >= 0) {
            moveBlockOrder(idx, action === "move-up" ? idx - 1 : idx + 1);
          }
        } else if (
          target.kind === "subitem" &&
          target.target_type === "hero-slide" &&
          target.parent_target_id
        ) {
          const parentBlock = blockById.get(target.parent_target_id);
          const subitem = parentBlock?.subitems?.find((s) => s.subitem_id === target.target_id);
          const slideKey = target.slide_key ?? subitem?.slide_key;
          if (parentBlock && slideKey) {
            const parentCanonical =
              parentBlock.canonical_key ??
              deriveCanonicalBlockKey(parentBlock.block_id, activeLocale);
            const currentOrder = subitem?.order ?? 0;
            const nextOrder = Math.max(
              0,
              Math.min(10, action === "move-up" ? currentOrder - 1 : currentOrder + 1)
            );
            updateHeroSlideOverride(parentBlock.block_id, parentCanonical, slideKey, (cur) => ({
              ...cur,
              order: nextOrder,
            }));
          }
        }
        return;
      }

      if (action === "toggle-hide") {
        if (target.kind === "block") {
          const block = blockById.get(target.target_id);
          if (block?.locked) {
            messageApi.warning("该核心事实/转化区块已锁定，禁止隐藏");
            return;
          }
          const scopedTypeKey = activePage ? `${activePage.page_type}:${target.target_type}` : "";
          const currentlyHidden =
            hiddenBlocks.includes(target.target_id) ||
            hiddenBlocks.includes(target.canonical_key) ||
            (scopedTypeKey ? hiddenBlocks.includes(scopedTypeKey) : false) ||
            hiddenBlocks.includes(target.target_type);
          toggleBlockHidden(target.target_id, !currentlyHidden);
        } else if (target.target_id === "chrome:utility-banner") {
          updateChromeOverride((cur) => ({
            ...cur,
            utilityBanner: {
              ...cur.utilityBanner,
              enabled: cur.utilityBanner?.enabled === false ? true : false,
            },
          }));
        } else if (target.target_id === "chrome:footer-cta") {
          updateChromeOverride((cur) => ({
            ...cur,
            footerCta: {
              ...cur.footerCta,
              enabled: cur.footerCta?.enabled === false ? true : false,
            },
          }));
        } else if (
          target.kind === "subitem" &&
          target.target_type === "hero-slide" &&
          target.parent_target_id
        ) {
          const parentBlock = blockById.get(target.parent_target_id);
          const slideKey =
            target.slide_key ??
            (target.slide_id ? deriveCanonicalSlideKey(target.slide_id, activeLocale) : undefined);
          if (parentBlock && slideKey) {
            const parentCanonical =
              parentBlock.canonical_key ??
              deriveCanonicalBlockKey(parentBlock.block_id, activeLocale);
            updateHeroSlideOverride(parentBlock.block_id, parentCanonical, slideKey, (cur) => ({
              ...cur,
              hidden: !(cur.hidden === true),
            }));
          }
        }
      }
    },
    [
      selectAndHighlightTarget,
      studio,
      blockById,
      activeLocale,
      openMediaPicker,
      activePage,
      topLevelBlocks,
      moveBlockOrder,
      updateHeroSlideOverride,
      hiddenBlocks,
      toggleBlockHidden,
      updateChromeOverride,
      messageApi,
    ]
  );

  /** 监听预览 iframe 回传的 sf-studio-v2 与兼容旧版消息。 */
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== iframeRef.current?.contentWindow
      ) {
        return;
      }
      const raw = event.data as Record<string, unknown> | null;
      if (!raw || typeof raw.type !== "string") return;

      // sf-studio-v2 强类型协议
      if (raw.channel === STUDIO_BRIDGE_CHANNEL) {
        const msg = raw as unknown as StudioBridgeMessage;
        if (msg.type === "sf-studio:ready") {
          postToPreview({
            channel: STUDIO_BRIDGE_CHANNEL,
            type: "sf-studio:set-mode",
            mode: previewMode,
          });
          postToPreview({
            channel: STUDIO_BRIDGE_CHANNEL,
            type: "sf-studio:set-animations-paused",
            paused: animationsPaused,
          });
          if (previewMode === "inspect" && selectedTarget) {
            postToPreview({
              channel: STUDIO_BRIDGE_CHANNEL,
              type: "sf-studio:highlight",
              targetId: selectedTarget.target_id,
              scroll: false,
            });
          }
          return;
        }

        if (msg.type === "sf-studio:select" && previewMode === "inspect") {
          setSelectedTarget(msg.target);
          setSelectedAncestors(
            msg.target
              ? msg.ancestors && msg.ancestors.length > 0
                ? msg.ancestors
                : buildAncestorsForTarget(msg.target)
              : []
          );
          if (msg.target) {
            setInspectorTab("block");
            if (msg.target.parent_target_id) {
              setExpandedBlockIds((prev) => ({
                ...prev,
                [msg.target!.parent_target_id!]: true,
              }));
            }
          }
          return;
        }

        if (msg.type === "sf-studio:quick-action") {
          handleQuickAction(msg.action, msg.target);
          return;
        }

        if (raw.type === "sf-studio:modular-action") {
          const modAction = raw.action;
          const modTarget = raw.target as StudioTargetDescriptor | undefined;
          if (!modTarget || typeof modAction !== "string") return;
          selectAndHighlightTarget(modTarget, { scroll: false });
          if (modAction === "insert-after") {
            if (!studio?.can_manage) {
              messageApi.info("当前为只读预览账号，不可插入模块");
              return;
            }
            openModularPicker(modTarget.target_type, `插入到「${modTarget.label}」下方`);
          } else if (modAction === "cycle-variant") {
            const targetBlock = blockById.get(modTarget.target_id);
            if (targetBlock) {
              handleCycleBlockVariant(targetBlock);
            }
          }
          return;
        }

        if (msg.type === "sf-studio:route-changed" && msg.route) {
          if (msg.route !== activePage?.route) {
            handleRouteChange(msg.route);
          }
          return;
        }
        return;
      }

      // 向下兼容旧版单向消息（防止任意旧预览片段失联）
      if (raw.type === "sf-studio-select" && typeof raw.blockId === "string" && previewMode === "inspect") {
        const block = blockById.get(raw.blockId);
        if (block && activePage) {
          const desc = buildBlockDescriptor(block, activePage.route, activePage.locale);
          setSelectedTarget(desc);
          setSelectedAncestors(buildAncestorsForTarget(desc));
          setInspectorTab("block");
        }
      } else if (raw.type === "sf-studio-ready") {
        iframeRef.current?.contentWindow?.postMessage(
          { type: "sf-studio:mode", mode: previewMode },
          window.location.origin
        );
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [
    previewMode,
    animationsPaused,
    selectedTarget,
    postToPreview,
    buildAncestorsForTarget,
    handleQuickAction,
    activePage,
    handleRouteChange,
    blockById,
    selectAndHighlightTarget,
    studio?.can_manage,
    openModularPicker,
    handleCycleBlockVariant,
    messageApi,
  ]);

  /** 切换选区编辑与真实交互模式时同步通知 iframe 桥接器。 */
  useEffect(() => {
    postToPreview({
      channel: STUDIO_BRIDGE_CHANNEL,
      type: "sf-studio:set-mode",
      mode: previewMode,
    });
    iframeRef.current?.contentWindow?.postMessage(
      { type: "sf-studio:mode", mode: previewMode },
      window.location.origin
    );
  }, [previewMode, frameReady, postToPreview]);

  /** 同步暂停动画状态至新加载的 iframe。 */
  useEffect(() => {
    postToPreview({
      channel: STUDIO_BRIDGE_CHANNEL,
      type: "sf-studio:set-animations-paused",
      paused: animationsPaused,
    });
  }, [animationsPaused, frameReady, postToPreview]);

  /** 全屏展开画布时支持按 Escape 键快速退出。 */
  useEffect(() => {
    if (!stageFullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStageFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stageFullscreen]);

  /** 观察预览舞台容器尺寸，按自适应或固定比例缩放 iframe 布局视口。 */
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measureStage = () => {
      setStageSize({ width: stage.clientWidth, height: stage.clientHeight });
    };
    measureStage();
    const observer = new ResizeObserver(measureStage);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [frameWidth, frameReady, activePage, stageFullscreen]);

  const fitScale = Math.min(1, Math.max(200, stageSize.width - 24) / frameWidth);
  const effectiveScale = stageZoom === "fit" ? fitScale : stageZoom === "75" ? 0.75 : 1;
  const frameHeight = Math.max(
    560,
    Math.ceil(Math.max(480, stageSize.height - 24) / effectiveScale)
  );
  const scaledWidth = Math.ceil(frameWidth * effectiveScale);
  const scaledHeight = Math.ceil(frameHeight * effectiveScale);
  const zoomPercent = Math.round(effectiveScale * 100);

  /** 应用整套策划字体组合（同步更新标题字体与正文字体）。 */
  const applyFontPairing = (pairingId: string) => {
    const pairing = CURATED_FONT_PAIRINGS.find((item) => item.id === pairingId);
    if (!pairing) return;
    setTokens((prev) =>
      prev ? { ...prev, headingFont: pairing.headingFont, bodyFont: pairing.bodyFont } : prev
    );
    setDirty(true);
  };

  /** 实时全深度乐观预演与横向溢出检测（覆盖候选预览与 live 只读预览双态）。 */
  useEffect(() => {
    const frame = iframeRef.current;
    const doc = frame?.contentDocument;
    if (!frame || !doc?.documentElement || !tokens || !studio?.preview_ref) {
      setOverflow(0);
      return;
    }
    if (dirty) {
      const pageType = activePage?.page_type;
      const previewVariants: Record<string, BlockPresentation> = { ...blockVariants };
      const previewHiddenSet = new Set<string>(hiddenBlocks);
      if (pageType) {
        for (const block of orderedAllBlocks) {
          const scopedTypeKey = `${pageType}:${block.block_type}`;
          const scopedPres = blockVariants[scopedTypeKey];
          if (scopedPres) {
            previewVariants[block.block_id] = {
              ...scopedPres,
              ...(blockVariants[block.block_id] ?? {}),
            };
          }
          if (!block.locked && hiddenBlocks.includes(scopedTypeKey)) {
            previewHiddenSet.add(block.block_id);
          }
        }
      }
      previewStudioDraft(
        frame,
        tokens,
        overrides,
        orderedAllBlocks,
        previewVariants,
        [...previewHiddenSet],
        {
          locale: activePage?.locale || activeLocale,
          blockOverrides,
          chromeOverrides,
          mediaPrefix: studio.preview_base_url ?? "",
          linkPrefix: studio.preview_base_url ?? "",
        }
      );
    }
    const measure = () =>
      setOverflow(Math.max(0, doc.documentElement.scrollWidth - doc.documentElement.clientWidth));
    const observer = new ResizeObserver(measure);
    observer.observe(doc.documentElement);
    const id = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(id);
      observer.disconnect();
    };
  }, [
    studio,
    tokens,
    overrides,
    orderedAllBlocks,
    blockVariants,
    blockOverrides,
    chromeOverrides,
    hiddenBlocks,
    activePage?.locale,
    activePage?.page_type,
    activeLocale,
    frameReady,
    frameWidth,
    dirty,
  ]);

  /** 应用整套行业视觉预设到草稿令牌并即时同步至预览画布。 */
  const applyPreset = (presetId: string) => {
    const preset = studio?.presets.find((p) => p.id === presetId);
    if (!preset) return;
    pushLocalUndo();
    setTokens((prev) => ({
      ...prev,
      ...preset.tokens,
      ...(prev?.storefrontLayout ? { storefrontLayout: prev.storefrontLayout } : {}),
      ...(prev?.storefrontSkeleton ? { storefrontSkeleton: prev.storefrontSkeleton } : {}),
      ...(prev?.brandImage ? { brandImage: prev.brandImage } : {}),
    }));
    setClearedOptionalTokens((prev) => {
      const next = { ...prev };
      for (const optKey of NULLABLE_OPTIONAL_TOKEN_KEYS) {
        if (preset.tokens[optKey] !== undefined) {
          delete next[optKey];
        }
      }
      return next;
    });
    setDirty(true);
    messageApi.info(
      `已载入预设「${presetShortTitle(preset.label)}」，画布已实时更新，点击“保存为预览草稿”生效`
    );
  };

  const selectedBlock = useMemo(() => {
    if (!selectedTarget) return null;
    if (selectedTarget.kind === "block") {
      return blockById.get(selectedTarget.target_id) ?? null;
    }
    if (selectedTarget.kind === "subitem" && selectedTarget.parent_target_id) {
      return blockById.get(selectedTarget.parent_target_id) ?? null;
    }
    return null;
  }, [selectedTarget, blockById]);

  const selectedSubitem = useMemo(() => {
    if (!selectedTarget || selectedTarget.kind !== "subitem" || !selectedBlock) return null;
    return (
      selectedBlock.subitems?.find((s) => s.subitem_id === selectedTarget.target_id) ?? null
    );
  }, [selectedTarget, selectedBlock]);

  /** 向当前页面指定锚点下方插入模块或双层受控布局容器，仅对原蓝图已有且隐藏的内置块走取消隐藏+重排，其余走 customBlocks 避免 422。 */
  const handleAddLibraryBlock = (
    blockType: string,
    item?: ModularPickerItem,
    explicitInsertAfter?: string
  ) => {
    if (!activePage || !studio?.can_manage) return;
    pushLocalUndo();

    const anchorBlock =
      explicitInsertAfter ??
      pickerInsertAfter ??
      (selectedBlock && selectedBlock.block_type !== "RfqInquiryFormBlock"
        ? selectedBlock.block_type
        : undefined);

    const isContainer = blockType === "SplitLayoutBlock" || blockType === "BentoGridBlock";
    const baselineLayout = studio.page_layouts.find((l) => l.pageType === activePage.page_type);
    const allowedInOriginalLayout = Boolean(baselineLayout?.sections.includes(blockType));
    const scopedTypeKey = `${activePage.page_type}:${blockType}`;
    const matchingBlocks = topLevelBlocks.filter((b) => b.block_type === blockType);
    const wasHiddenInPage =
      hiddenBlocks.includes(blockType) ||
      hiddenBlocks.includes(scopedTypeKey) ||
      matchingBlocks.some((b) => {
        const bTargetId = resolveBlockTargetId(b);
        const bCanonical = resolveBlockCanonicalKey(b, activeLocale);
        return isBlockHiddenForPage(b, activePage.page_type, hiddenBlocks, bTargetId, bCanonical);
      });

    if (studio.layout_editable && !isContainer && allowedInOriginalLayout && wasHiddenInPage) {
      const keysToClear = new Set<string>([blockType, scopedTypeKey]);
      for (const b of matchingBlocks) {
        keysToClear.add(b.block_id);
        keysToClear.add(resolveBlockTargetId(b));
        keysToClear.add(resolveBlockCanonicalKey(b, activeLocale));
        if (b.canonical_key) keysToClear.add(b.canonical_key);
      }
      setHiddenBlocks((prev) => prev.filter((key) => !keysToClear.has(key)));
      setPageLayouts((prev) =>
        prev.map((layout) => {
          if (layout.pageType !== activePage.page_type) return layout;
          const without = layout.sections.filter((s) => s !== blockType);
          if (anchorBlock && without.includes(anchorBlock)) {
            const next = [...without];
            next.splice(without.indexOf(anchorBlock) + 1, 0, blockType);
            return { ...layout, sections: next };
          }
          const rfqIdx = without.indexOf("RfqInquiryFormBlock");
          if (rfqIdx >= 0) {
            const next = [...without];
            next.splice(rfqIdx, 0, blockType);
            return { ...layout, sections: next };
          }
          return { ...layout, sections: [...without, blockType] };
        })
      );
    } else if (item?.canInsertCustom === false) {
      if (allowedInOriginalLayout && matchingBlocks[0]) {
        selectAndHighlightTarget(
          buildBlockDescriptor(matchingBlocks[0], activePage.route, activePage.locale)
        );
        setLibraryOpen(false);
        setPickerInsertAfter(undefined);
        setPickerInsertHint(undefined);
        messageApi.info(
          `「${item.label}」已在当前页面中，已为您定位选中，可直接在大纲调整顺序或版式`
        );
        return;
      }
      messageApi.warning(
        `「${item.label}」属于专页内置模块，不支持在当前页面额外自定义插入`
      );
      return;
    } else {
      const suffix = `${blockType.replace(/Block$/, "").toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
      const placement: CustomBlockPlacement = {
        id: suffix,
        blockType,
        pageType: activePage.page_type,
        ...(anchorBlock ? { insertAfter: anchorBlock } : {}),
        ...(blockType === "SplitLayoutBlock"
          ? {
              config: { ratio: "50-50" },
              slotBlocks: {
                left: ["FactoryProofGalleryBlock"],
                right: ["ProcessTimelineBlock"],
              },
            }
          : {}),
      };
      setCustomBlocks((prev) => [...prev, placement]);
    }

    if (item?.defaultPresentation) {
      const defPres = item.defaultPresentation;
      setBlockVariants((prev) => {
        if (prev[scopedTypeKey] || prev[blockType]) return prev;
        const seeded: BlockPresentation = {
          ...(defPres.variant ? { variant: defPres.variant } : {}),
          ...(defPres.tone && defPres.tone !== "default" ? { tone: defPres.tone } : {}),
          ...(defPres.columns ? { columns: defPres.columns } : {}),
          ...(defPres.mediaRatio && defPres.mediaRatio !== "auto"
            ? { mediaRatio: defPres.mediaRatio }
            : {}),
        };
        if (Object.keys(seeded).length === 0) return prev;
        return { ...prev, [scopedTypeKey]: seeded };
      });
    }

    setDirty(true);
    setLibraryOpen(false);
    setPickerInsertAfter(undefined);
    setPickerInsertHint(undefined);
    const label = item?.label ?? BLOCK_TYPE_LABELS[blockType] ?? getModularBlockMeta(blockType).label;
    messageApi.success(
      `已拼接「${label}」${anchorBlock ? `（位于 ${BLOCK_TYPE_LABELS[anchorBlock] ?? anchorBlock} 下方）` : ""}，点击“保存为预览草稿”后将在画布中完整渲染`
    );
  };

  /** 移除尚未固化或已添加的自定义扩展区块 / 布局容器。 */
  const handleRemoveCustomBlock = (customId: string) => {
    pushLocalUndo();
    setCustomBlocks((prev) => prev.filter((item) => item.id !== customId));
    setDirty(true);
  };

  /** AI 智能拼接：按 3 套行业结构预设（高转化短节奏 / 采购参数优先 / B2B 旗舰标准）安全重排与显隐当前页已有区块，严格对齐后端校验规则。 */
  const handleAiSmartAssemble = () => {
    if (!studio?.can_manage || !activePage) return;
    pushLocalUndo();
    const backendPresets = studio.assembly_presets;
    const totalPresets =
      backendPresets && backendPresets.length > 0
        ? backendPresets.length
        : AI_ASSEMBLY_PRESETS.length;
    const nextIdx = (aiAssembleIndex + 1) % totalPresets;
    setAiAssembleIndex(nextIdx);

    const backendPreset = backendPresets?.[nextIdx];
    const fallbackPreset = AI_ASSEMBLY_PRESETS[nextIdx % AI_ASSEMBLY_PRESETS.length];
    const presetLabel = backendPreset?.label ?? fallbackPreset.label;
    const presetSections = backendPreset?.sections ?? fallbackPreset.sections;
    const presetHidden = backendPreset?.hidden_block_types ?? fallbackPreset.hiddenBlocks;
    const presetVariants = backendPreset?.block_variants ?? fallbackPreset.blockVariants;
    const presetDensity =
      backendPreset?.design_tokens_patch?.density ?? fallbackPreset.density;
    const presetHeroVariant = backendPreset?.design_tokens_patch?.heroVariant;
    const presetRhythm = backendPreset?.design_tokens_patch?.sectionRhythm;
    const pageType = activePage.page_type;

    const baselineLayout = studio.page_layouts.find((l) => l.pageType === pageType);
    if (studio.layout_editable && baselineLayout) {
      const allowedSet = new Set<string>(baselineLayout.sections);
      for (const block of topLevelBlocks) {
        allowedSet.add(block.block_type);
      }
      const ordered: string[] = [];
      const pushUnique = (bt: string) => {
        if (allowedSet.has(bt) && !ordered.includes(bt)) {
          ordered.push(bt);
        }
      };
      if (pageType === "home" || baselineLayout.sections[0] === "HeroMetricsBlock") {
        pushUnique("HeroMetricsBlock");
      }
      for (const bt of presetSections) {
        pushUnique(bt);
      }
      for (const bt of baselineLayout.sections) {
        pushUnique(bt);
      }
      setPageLayouts((prev) =>
        prev.map((layout) =>
          layout.pageType === pageType ? { ...layout, sections: ordered } : layout
        )
      );
    }

    const pageBlockTypes = new Set(topLevelBlocks.map((b) => b.block_type));
    const lockedTypes = new Set(
      topLevelBlocks.filter((b) => b.locked).map((b) => b.block_type)
    );
    const presetHiddenSet = new Set(
      presetHidden.filter(
        (bt) =>
          !lockedTypes.has(bt) &&
          !isRequiredModularBlock(bt) &&
          bt !== "ProductSpecTableBlock" &&
          pageBlockTypes.has(bt)
      )
    );
    setHiddenBlocks((prev) => {
      const nextSet = new Set(prev);
      for (const block of topLevelBlocks) {
        if (
          block.locked ||
          isRequiredModularBlock(block.block_type) ||
          block.block_type === "ProductSpecTableBlock"
        ) {
          continue;
        }
        const exactKey = resolveBlockTargetId(block);
        const canonical = resolveBlockCanonicalKey(block, activeLocale);
        const scopedTypeKey = `${pageType}:${block.block_type}`;
        if (presetHiddenSet.has(block.block_type)) {
          nextSet.add(scopedTypeKey);
        } else {
          nextSet.delete(block.block_id);
          nextSet.delete(exactKey);
          nextSet.delete(canonical);
          if (block.canonical_key) nextSet.delete(block.canonical_key);
          nextSet.delete(block.block_type);
          nextSet.delete(scopedTypeKey);
        }
      }
      return [...nextSet];
    });

    setBlockVariants((prev) => {
      const next: Record<string, BlockPresentation> = { ...prev };
      for (const [rawKey, pres] of Object.entries(presetVariants)) {
        const colonIdx = rawKey.indexOf(":");
        const keyPage = colonIdx > 0 ? rawKey.slice(0, colonIdx) : "";
        const bType = colonIdx > 0 ? rawKey.slice(colonIdx + 1) : rawKey;
        if (!keyPage || keyPage === pageType) {
          next[`${pageType}:${bType}`] = { ...pres };
        }
      }
      for (const block of topLevelBlocks) {
        const matched =
          presetVariants[`${pageType}:${block.block_type}`] ??
          presetVariants[block.block_type];
        if (!matched) continue;
        const exactKey = resolveBlockTargetId(block);
        const canonical = resolveBlockCanonicalKey(block, activeLocale);
        next[block.block_id] = { ...matched };
        if (exactKey !== block.block_id) next[exactKey] = { ...matched };
        if (canonical) next[canonical] = { ...matched };
        if (block.canonical_key) next[block.canonical_key] = { ...matched };
      }
      return next;
    });

    setTokens((prev) =>
      prev
        ? {
            ...prev,
            density: presetDensity,
            ...(presetHeroVariant ? { heroVariant: presetHeroVariant } : {}),
            ...(presetRhythm ? { sectionRhythm: presetRhythm } : {}),
          }
        : prev
    );

    setDirty(true);
    messageApi.success(
      `AI 智能拼接已套用「${presetLabel}」，画布已实时更新，点击“保存为预览草稿”持久化`
    );
  };

  /** 放弃当前所有未保存草稿，还原至最近一次服务端保存状态并刷新预览画布。 */
  const handleDiscardDraft = () => {
    if (!studio) return;
    hydrateFromState(studio, activePage?.route || activeRoute);
    setIframeTick((t) => t + 1);
    messageApi.info("已放弃未保存的修改并还原至上次保存状态");
  };

  /** 保存所有草稿更改（含可选令牌 null 重置、区块与页头页脚覆写）并生成新的隔离草稿版本。 */
  const handleSaveDraft = async () => {
    if (!tokens || !studio?.can_manage) return;

    const sanitizedBlocks = sanitizeBlockOverridesForSave(blockOverrides);
    if (sanitizedBlocks.error) {
      messageApi.error(sanitizedBlocks.error);
      return;
    }
    const sanitizedChrome = sanitizeChromeOverridesForSave(chromeOverrides);
    if (sanitizedChrome.error) {
      messageApi.error(sanitizedChrome.error);
      return;
    }

    setSaving(true);
    try {
      const changed = (next: unknown, old: unknown) => JSON.stringify(next) !== JSON.stringify(old);
      const tokenChanges = buildDesignTokensPatch(
        tokens,
        studio.design_tokens,
        clearedOptionalTokens
      );
      const layouts = pageLayouts.filter((layout) =>
        changed(
          layout.sections,
          studio.page_layouts.find((item) => item.pageType === layout.pageType)?.sections
        )
      );

      const res = await saveDesignStudio(slug, {
        base_revision: studio.revision,
        locale_scope: localeScope,
        ...(Object.keys(tokenChanges).length ? { design_tokens: tokenChanges } : {}),
        ...(changed(overrides, studio.theme_overrides) ? { theme_overrides: overrides } : {}),
        ...(changed(blockVariants, studio.block_variants)
          ? { block_variants: blockVariants }
          : {}),
        ...(changed(sanitizedBlocks.data, studio.block_overrides ?? {})
          ? { block_overrides: sanitizedBlocks.data }
          : {}),
        ...(changed(sanitizedChrome.data, studio.chrome_overrides ?? {})
          ? { chrome_overrides: sanitizedChrome.data }
          : {}),
        ...(changed(hiddenBlocks, studio.hidden_blocks) ? { hidden_blocks: hiddenBlocks } : {}),
        ...(changed(customBlocks, studio.custom_blocks ?? [])
          ? { custom_blocks: customBlocks }
          : {}),
        ...(studio.layout_editable && layouts.length ? { page_layouts: layouts } : {}),
      });
      hydrateFromState(res.state, activePage?.route || activeRoute);
      setIframeTick((t) => t + 1);
      setSelectedReleaseCandidateId(res.candidate_run_id);
      void refreshReleaseContext(res.state.can_manage);
      onSiteChanged?.();
      messageApi.success(
        `已保存为待发布草稿 ${res.candidate_run_id.slice(0, 8)}（质量分 ${res.score_before} → ${res.score_after}）`
      );
    } catch (error) {
      messageApi.error(
        error instanceof AdminRequestError ? error.message : "保存草稿失败"
      );
    } finally {
      setSaving(false);
    }
  };

  /** 撤销最近一次设计台保存。 */
  const handleUndo = async () => {
    setUndoing(true);
    try {
      const res = await undoDesignStudio(slug);
      hydrateFromState(res.state, activePage?.route || activeRoute);
      setIframeTick((t) => t + 1);
      setSelectedReleaseCandidateId(res.candidate_run_id);
      void refreshReleaseContext(res.state.can_manage);
      onSiteChanged?.();
      messageApi.success("已撤销上次保存并刷新预览");
    } catch (error) {
      messageApi.error(error instanceof AdminRequestError ? error.message : "撤销失败");
    } finally {
      setUndoing(false);
    }
  };

  /** 针对当前锁定的三层选区目标发送指令，执行服务端硬作用域 AI 局部改版并展示字段级 Diff。 */
  const handleScopedAiOptimize = async () => {
    if (!selectedTarget || !aiPrompt.trim() || !studio?.can_manage) return;
    setAiBusy(true);
    try {
      const screenshot =
        studio.vision_supported && includeVisionRef
          ? tryCaptureTargetWebp(iframeRef.current, selectedTarget.target_id)
          : undefined;

      const res = await optimizeSiteDesign(slug, {
        message: aiPrompt.trim(),
        target: selectedTarget,
        locale_scope: localeScope,
        ...(screenshot ? { element_screenshot_base64: screenshot } : {}),
      });

      const diffItems = res.diff ?? res.turn.diff ?? [];
      setLastAiDiff({
        status: res.turn.status,
        reply: res.turn.reply,
        warning: res.turn.warning,
        target: res.target ?? res.turn.target ?? selectedTarget,
        localeScope: res.turn.locale_scope ?? localeScope,
        diff: diffItems,
      });

      if (res.turn.status === "applied") {
        messageApi.success(res.turn.reply || "已完成当前选区的局部改版");
        setAiPrompt("");
        await loadStudio(activePage?.route || activeRoute);
        setIframeTick((t) => t + 1);
        onSiteChanged?.();
      } else {
        messageApi.warning(res.turn.warning || res.turn.reply || "未应用改动");
      }
    } catch (error) {
      messageApi.error(
        error instanceof AdminRequestError ? error.message : "选区 AI 改版失败"
      );
    } finally {
      setAiBusy(false);
    }
  };

  /** 一键撤销最近一次选区 AI 改版并刷新预览。 */
  const handleUndoAiOptimize = async () => {
    if (!studio?.can_manage) return;
    setAiUndoing(true);
    try {
      await undoOptimizeChange(slug);
      setLastAiDiff(null);
      await loadStudio(activePage?.route || activeRoute);
      setIframeTick((t) => t + 1);
      onSiteChanged?.();
      messageApi.success("已撤销上次 AI 局部改版并恢复预览");
    } catch (error) {
      messageApi.error(
        error instanceof AdminRequestError ? error.message : "撤销 AI 改版失败"
      );
    } finally {
      setAiUndoing(false);
    }
  };

  /** 打开“发布与版本管理”抽屉并拉取最新候选版本、历史正式版列表与复验明细。 */
  const openReleaseDrawer = useCallback(() => {
    if (!studio?.can_manage) return;
    setReleaseDrawerOpen(true);
    void refreshReleaseContext(true);
  }, [studio?.can_manage, refreshReleaseContext]);

  // 版本列表加载后，自动将抽屉默认选中版本对齐至当前设计台候选版本或最新一条记录
  useEffect(() => {
    if (!versions) return;
    const preferred =
      (studio?.candidate_run_id &&
      versions.history.some((item) => item.run_id === studio.candidate_run_id)
        ? studio.candidate_run_id
        : "") ||
      versions.history[0]?.run_id ||
      "";
    setSelectedReleaseCandidateId((prev) =>
      prev && versions.history.some((item) => item.run_id === prev) ? prev : preferred
    );
  }, [versions, studio?.candidate_run_id]);

  // 打开版本抽屉且选中有效 UUID 候选时按需加载其详细浏览器复验结论
  useEffect(() => {
    if (!releaseDrawerOpen || !selectedReleaseCandidateId || !UUID_RE.test(selectedReleaseCandidateId)) {
      setCandidateInspection(null);
      return;
    }
    let alive = true;
    const targetSlug = slug;
    setInspectionLoading(true);
    fetchBuildInspection(targetSlug, selectedReleaseCandidateId)
      .then((detail) => {
        if (alive && slugRef.current === targetSlug) {
          setCandidateInspection(detail);
        }
      })
      .catch(() => {
        if (alive && slugRef.current === targetSlug) {
          setCandidateInspection(null);
        }
      })
      .finally(() => {
        if (alive && slugRef.current === targetSlug) {
          setInspectionLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [releaseDrawerOpen, selectedReleaseCandidateId, slug, versions]);

  /** 在设计台内直接对选定候选版本执行浏览器与 SSR 一键复验。 */
  const handleVerifyCandidate = async (runId: string) => {
    if (!studio?.can_manage || !UUID_RE.test(runId)) return;
    setReleaseBusy("verify");
    try {
      const updated = await decideBuildVersion(slug, "verify", runId);
      setVersions(updated);
      messageApi.success("浏览器复验已完成，请查看下方验收结论");
    } catch (error) {
      messageApi.error(error instanceof AdminRequestError ? error.message : "复验失败");
    } finally {
      setReleaseBusy("");
    }
  };

  /** 在设计台内一键将已通过复验的候选草稿发布为线上正式版，并刷新侧栏及画布状态。 */
  const handlePublishCandidate = async (runId: string) => {
    if (!studio?.can_manage || !UUID_RE.test(runId)) return;
    setReleaseBusy("publish");
    try {
      const updated = await decideBuildVersion(slug, "publish", runId);
      setVersions(updated);
      if (!dirtyRef.current) {
        await loadStudio(activePage?.route || activeRoute);
        setIframeTick((t) => t + 1);
      }
      onSiteChanged?.();
      messageApi.success(`已将版本 ${runId.slice(0, 8)} 发布为线上正式版`);
    } catch (error) {
      messageApi.error(error instanceof AdminRequestError ? error.message : "发布上线失败");
    } finally {
      setReleaseBusy("");
    }
  };

  /** 在设计台内一键回滚线上正式站至指定的历史已发布版本。 */
  const handleRollbackRelease = async (release: ReleasePointer) => {
    if (!studio?.can_manage || !UUID_RE.test(release.id)) return;
    setReleaseBusy("rollback");
    try {
      const updated = await decideBuildVersion(slug, "rollback", release.id, release.id);
      setVersions(updated);
      if (!dirtyRef.current) {
        await loadStudio(activePage?.route || activeRoute);
        setIframeTick((t) => t + 1);
      }
      onSiteChanged?.();
      messageApi.success(`已将线上正式站回滚至版本 ${release.id.slice(0, 8)}`);
    } catch (error) {
      messageApi.error(error instanceof AdminRequestError ? error.message : "回滚版本失败");
    } finally {
      setReleaseBusy("");
    }
  };

  /** 下载当前已审核发布线上正式版的独立部署工程 ZIP 压缩包。 */
  const handleDownloadEjectZip = async () => {
    if (!studio?.can_manage) return;
    setEjectDownloading(true);
    try {
      await downloadEjectZip(slug);
      messageApi.success("独立部署包（.zip）已开始下载");
    } catch (error) {
      messageApi.error(error instanceof AdminRequestError ? error.message : "导出独立部署包失败");
    } finally {
      setEjectDownloading(false);
    }
  };

  /** 从已核验媒体池中选定图片并应用至当前目标（区块主图或轮播单帧）。 */
  const handlePickVerifiedMedia = (asset: SiteMediaAssetItem) => {
    if (!mediaPickerTarget || !studio?.can_manage) return;
    if (mediaPickerTarget.kind === "slide" && mediaPickerTarget.slideKey) {
      updateHeroSlideOverride(
        mediaPickerTarget.blockId,
        mediaPickerTarget.canonicalKey,
        mediaPickerTarget.slideKey,
        (cur) => ({ ...cur, imagePath: asset.path })
      );
    } else {
      updateBlockOverride(mediaPickerTarget.blockId, mediaPickerTarget.canonicalKey, (cur) => ({
        ...cur,
        heroImagePath: asset.path,
      }));
    }
    setMediaPickerTarget(null);
    messageApi.success(`已选择已核验实拍图 ${asset.label}（画布已实时更新，保存为预览草稿后生效）`);
  };

  const filteredMediaPool = useMemo(() => {
    const q = mediaSearch.trim().toLowerCase();
    return mediaPool.filter((item) => {
      if (mediaRoleFilter !== "all" && item.source_role !== mediaRoleFilter) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q) ||
        (item.related_sku ?? "").toLowerCase().includes(q)
      );
    });
  }, [mediaPool, mediaRoleFilter, mediaSearch]);

  const liveContrast = useMemo(() => {
    if (!tokens) return null;
    const isDarkMood = tokens.surfaceMood === "dark-tech";
    if (isDarkMood) {
      const primaryOnWhite = estimateContrastRatio(tokens.primaryColor, LIGHT_CANVAS);
      const primaryOnDark = estimateContrastRatio(tokens.primaryColor, DARK_TECH_CANVAS);
      const accentOnDark = estimateContrastRatio(tokens.accentColor, DARK_TECH_CANVAS);
      const accentOnWhite = estimateContrastRatio(tokens.accentColor, LIGHT_CANVAS);
      const primary = Math.max(primaryOnWhite, primaryOnDark);
      const accent = Math.max(accentOnDark, accentOnWhite);
      return {
        primary,
        accent,
        isDarkMood: true,
        accentOnDark,
        pass: primary >= 4.5 && accent >= 3.0,
      };
    }
    const primary = estimateContrastRatio(tokens.primaryColor, LIGHT_CANVAS);
    const accent = estimateContrastRatio(tokens.accentColor, LIGHT_CANVAS);
    return {
      primary,
      accent,
      isDarkMood: false,
      accentOnDark: accent,
      pass: primary >= 4.5 && accent >= 3.0,
    };
  }, [tokens]);

  const activeFontPairingId = useMemo(() => {
    if (!tokens) return undefined;
    return CURATED_FONT_PAIRINGS.find(
      (item) => item.headingFont === tokens.headingFont && item.bodyFont === tokens.bodyFont
    )?.id;
  }, [tokens]);

  const headingFontOptions = useMemo(() => {
    const set = new Set<string>(CURATED_HEADING_FONTS);
    if (tokens?.headingFont) set.add(tokens.headingFont);
    return [...set].map((font) => ({ value: font, label: font }));
  }, [tokens?.headingFont]);

  const bodyFontOptions = useMemo(() => {
    const set = new Set<string>(CURATED_BODY_FONTS);
    if (tokens?.bodyFont) set.add(tokens.bodyFont);
    return [...set].map((font) => ({ value: font, label: font }));
  }, [tokens?.bodyFont]);

  const mergedLibraryItems = useMemo(() => {
    const raw = mergeLibraryWithCatalog(
      studio?.library_blocks ?? studio?.available_library_blocks,
      topLevelBlocks.map((b) => b.block_type)
    );
    const baselineLayout = activePage
      ? studio?.page_layouts.find((l) => l.pageType === activePage.page_type)
      : undefined;
    return raw.map((item) => {
      if (item.canInsertCustom !== false) return item;
      const inCurrentLayout = Boolean(baselineLayout?.sections.includes(item.blockType));
      if (inCurrentLayout) return item;
      return {
        ...item,
        available: false,
        reason: item.reason ?? "该内置模块仅适用于对应专页，当前页面不支持插入",
      };
    });
  }, [
    studio?.library_blocks,
    studio?.available_library_blocks,
    studio?.page_layouts,
    topLevelBlocks,
    activePage,
  ]);

  const blueprintExportPayload = useMemo(
    () => ({
      tenantId: slug,
      revision: studio?.revision ?? "",
      design: {
        designTokens: tokens,
        themeOverrides: overrides,
      },
      structure: {
        activeRoute: activePage?.route ?? activeRoute,
        activeLocale: activePage?.locale ?? activeLocale,
        pageLayouts,
        hiddenBlocks,
        customBlocks,
        blockVariants,
        blockOverrides,
        chromeOverrides,
        activePageBlocks: orderedAllBlocks.map((b) => {
          const bTargetId = resolveBlockTargetId(b);
          const bCanonical = resolveBlockCanonicalKey(b, activePage?.locale ?? activeLocale);
          return {
            blockId: b.block_id,
            canonicalKey: b.canonical_key,
            blockType: b.block_type,
            hidden: isBlockHiddenForPage(
              b,
              activePage?.page_type,
              hiddenBlocks,
              bTargetId,
              bCanonical
            ),
            presentation: resolveBlockPresentationForPage(
              b,
              activePage?.page_type,
              blockVariants,
              bTargetId,
              bCanonical
            ),
          };
        }),
      },
    }),
    [
      slug,
      studio?.revision,
      tokens,
      overrides,
      activePage?.route,
      activePage?.locale,
      activePage?.page_type,
      activeRoute,
      activeLocale,
      pageLayouts,
      hiddenBlocks,
      customBlocks,
      blockVariants,
      blockOverrides,
      chromeOverrides,
      orderedAllBlocks,
    ]
  );

  if (loading && !studio) {
    return (
      <Card>
        <Skeleton active paragraph={{ rows: 10 }} />
      </Card>
    );
  }

  if (!studio || !tokens) {
    return <Empty description="暂无可用的站点设计配置" />;
  }

  const effectiveLocale = activePage?.locale || activeLocale || studio.default_locale;
  const hasPreview = Boolean(studio.preview_ref && studio.preview_base_url);
  const iframeSrc =
    hasPreview && activePage
      ? `${studio.preview_base_url}${activePage.route}?studio=1&v=${iframeTick}`
      : "";
  const openPreviewUrl =
    hasPreview && activePage ? `${studio.preview_base_url}${activePage.route}` : "";

  const selectedParentBlock =
    selectedBlock?.parent_block_id ? blockById.get(selectedBlock.parent_block_id) : undefined;
  const selectedBlockTargetId = selectedBlock ? resolveBlockTargetId(selectedBlock) : "";
  const selectedCanonicalKey = selectedBlock
    ? resolveBlockCanonicalKey(selectedBlock, effectiveLocale, selectedParentBlock)
    : "";

  const currentPres: BlockPresentation = selectedBlock
    ? resolveBlockPresentationForPage(
        selectedBlock,
        activePage?.page_type,
        blockVariants,
        selectedBlockTargetId,
        selectedCanonicalKey
      )
    : {};

  const currentBlockOverride: BlockContentOverride = selectedBlock
    ? resolveMergedBlockOverride(
        blockOverrides,
        selectedBlockTargetId || selectedBlock.block_id,
        selectedCanonicalKey,
        selectedBlock.block_id
      )
    : {};

  const activeSlideKey =
    selectedTarget?.kind === "subitem"
      ? selectedTarget.slide_key ??
        selectedSubitem?.slide_key ??
        (selectedTarget.slide_id
          ? deriveCanonicalSlideKey(selectedTarget.slide_id, effectiveLocale)
          : undefined)
      : undefined;

  const currentSlideOverride: HeroSlideOverride | undefined =
    activeSlideKey
      ? currentBlockOverride.slides?.find((s) => s.slideKey === activeSlideKey)
      : undefined;

  const liveVersionId = versions?.live ?? null;
  const hasUnpublishedDraft =
    Boolean(studio.candidate_run_id) && studio.candidate_run_id !== liveVersionId;
  const isLivePreview =
    !hasUnpublishedDraft && (Boolean(liveVersionId) || studio.preview_ref === "live");
  const activeCandidateRecord =
    studio.candidate_run_id && versions
      ? versions.history.find((item) => item.run_id === studio.candidate_run_id) ?? null
      : null;
  const selectedCandidateRecord =
    versions?.history.find((item) => item.run_id === selectedReleaseCandidateId) ??
    versions?.history[0] ??
    null;
  const recentReleaseList: ReleasePointer[] = (() => {
    const list = [...(versions?.recent_releases ?? [])];
    if (
      versions?.previous &&
      UUID_RE.test(versions.previous) &&
      !list.some((item) => item.id === versions.previous)
    ) {
      list.push({ id: versions.previous, published_at: "", hash: "" });
    }
    return list;
  })();
  const activeReleaseMeta = recentReleaseList.find((item) => item.id === versions?.live);
  const hasExportableRelease = Boolean(
    versions?.live && versions.live !== "legacy" && !activeReleaseMeta?.legacy
  );

  const canUndoStudio = studio.can_manage && studio.can_undo;
  const canUndoAi = studio.can_manage && Boolean(optimizeUndoTurnId);
  const activeUndoKind: "studio" | "ai" | null = canUndoStudio
    ? "studio"
    : canUndoAi
      ? "ai"
      : null;
  const activeUndoBusy = activeUndoKind === "studio" ? undoing : aiUndoing;

  /** 在“同步全语言”模式下于手动文本输入框上方渲染多语种生效说明。 */
  const renderAllLocalesCopyHint = () => {
    if (localeScope !== "all-locales" || studio.locales.length <= 1) return null;
    return (
      <div
        style={{
          padding: "6px 8px",
          borderRadius: 6,
          background: "#f0f9ff",
          border: "1px solid #bae6fd",
          color: "#0369a1",
          fontSize: 11.5,
          lineHeight: 1.5,
        }}
      >
        <Space size={5} align="start">
          <InfoCircleOutlined style={{ marginTop: 2, flex: "none" }} />
          <span>
            已开启「同步全语言」：版式、色调、间距与图片修改会自动同步到全部语种；手动输入的文字仅更新当前语种（
            <strong>{effectiveLocale.toUpperCase()}</strong>
            ），如需自动同步多语种文案请使用「AI 选区局部改版」。
          </span>
        </Space>
      </div>
    );
  };

  /** 渲染可递归缩进的区块与子单元树节点。 */
  const renderOutlineBlockNode = (
    block: DesignStudioBlockItem,
    idx: number,
    isTopLevel: boolean
  ) => {
    const parentBlock = block.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
    const blockTargetId = resolveBlockTargetId(block);
    const canonical = resolveBlockCanonicalKey(block, effectiveLocale, parentBlock);
    const isSelected =
      selectedTarget?.kind === "block" &&
      (selectedTarget.target_id === blockTargetId || selectedTarget.target_id === block.block_id);
    const isHidden = isBlockHiddenForPage(
      block,
      activePage?.page_type,
      hiddenBlocks,
      blockTargetId,
      canonical
    );
    const pres = resolveBlockPresentationForPage(
      block,
      activePage?.page_type,
      blockVariants,
      blockTargetId,
      canonical
    );
    const childBlocks = childrenByParent.get(block.block_id) ?? [];
    const subitems = block.subitems ?? [];
    const hasNested = childBlocks.length > 0 || subitems.length > 0;
    const isExpanded = expandedBlockIds[block.block_id] ?? false;
    const blockMergedOverride = resolveMergedBlockOverride(
      blockOverrides,
      blockTargetId,
      canonical,
      block.block_id
    );

    const isTopDraggable =
      isTopLevel &&
      studio.can_manage &&
      studio.layout_editable &&
      !(heroFirst && idx === 0);
    const canDeleteBlock =
      isTopLevel &&
      studio.can_manage &&
      !block.locked &&
      !isRequiredModularBlock(block.block_type) &&
      block.block_type !== "ProductSpecTableBlock";
    const blockDisplayLabel =
      BLOCK_TYPE_LABELS[block.block_type] ?? getModularBlockMeta(block.block_type).label;

    return (
      <div
        key={block.block_id}
        style={{
          marginInlineStart: isTopLevel ? 0 : 14,
          borderInlineStart: isTopLevel ? undefined : "2px solid #e2e8f0",
          paddingInlineStart: isTopLevel ? 0 : 8,
        }}
      >
        <div
          draggable={isTopDraggable}
          onDragStart={(e) => {
            if (isTopLevel) {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("application/x-siteforge-block", String(idx));
            }
          }}
          onDragOver={(e) => {
            if (isTopLevel && e.dataTransfer.types.includes("application/x-siteforge-block")) {
              e.preventDefault();
              if (dragOverIdx !== idx) setDragOverIdx(idx);
            }
          }}
          onDragLeave={() => {
            if (dragOverIdx === idx) setDragOverIdx(null);
          }}
          onDragEnd={() => setDragOverIdx(null)}
          onDrop={(e) => {
            if (!isTopLevel) return;
            e.preventDefault();
            setDragOverIdx(null);
            const from = e.dataTransfer.getData("application/x-siteforge-block");
            if (from) moveBlockOrder(Number(from), idx);
          }}
          className={`design-studio-block-item ${isSelected ? "is-selected" : ""} ${isHidden ? "is-hidden" : ""} ${isTopLevel && dragOverIdx === idx ? "is-drag-over" : ""}`}
          onClick={() => {
            if (!activePage) return;
            selectAndHighlightTarget(
              buildBlockDescriptor(block, activePage.route, activePage.locale, parentBlock)
            );
            setInspectorTab("block");
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (!activePage) return;
              selectAndHighlightTarget(
                buildBlockDescriptor(block, activePage.route, activePage.locale, parentBlock)
              );
              setInspectorTab("block");
            }
          }}
        >
          {isTopDraggable ? (
            <span className="sf-mod-drag-handle" aria-hidden="true" title="按住拖拽排序">
              ⋮⋮
            </span>
          ) : null}
          <div className="design-studio-block-meta">
            <Space size={5} wrap>
              {hasNested ? (
                <Button
                  type="text"
                  size="small"
                  style={{ width: 20, height: 20, padding: 0 }}
                  aria-label={isExpanded ? "收起子级" : "展开子级"}
                  aria-expanded={isExpanded}
                  icon={isExpanded ? <CaretDownOutlined /> : <CaretRightOutlined />}
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedBlockIds((prev) => ({
                      ...prev,
                      [block.block_id]: !isExpanded,
                    }));
                  }}
                />
              ) : null}
              {block.slot_name ? (
                <Tag color="purple" style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}>
                  {SLOT_LABELS[block.slot_name] ?? block.slot_name}
                </Tag>
              ) : null}
              <strong>{blockDisplayLabel}</strong>
              {block.locked ? (
                <Tooltip title="核心事实/转化区块禁止隐藏或删除">
                  <LockOutlined style={{ color: "#94a3b8", fontSize: 12 }} />
                </Tooltip>
              ) : null}
            </Space>
            <Typography.Text type="secondary" ellipsis style={{ fontSize: 12 }}>
              {block.heading}
            </Typography.Text>
            <Space size={4} wrap>
              {pres.variant ? (
                <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>
                  {VARIANT_LABELS[pres.variant] ?? pres.variant}
                </Tag>
              ) : null}
              {pres.tone && pres.tone !== "default" ? (
                <Tag color="geekblue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                  {TONE_LABELS[pres.tone] ?? pres.tone}
                </Tag>
              ) : null}
              {subitems.length > 0 ? (
                <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                  {subitems.length} 帧
                </Tag>
              ) : null}
              {childBlocks.length > 0 ? (
                <Tag color="purple" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                  {childBlocks.length} 子区块
                </Tag>
              ) : null}
            </Space>
          </div>

          {studio.can_manage ? (
            <Space size={2} onClick={(e) => e.stopPropagation()}>
              {isTopLevel && studio.layout_editable ? (
                <>
                  <Button
                    type="text"
                    size="small"
                    aria-label="上移区块"
                    disabled={idx === 0 || (heroFirst && idx <= 1)}
                    icon={<ArrowUpOutlined />}
                    onClick={() => moveBlockOrder(idx, idx - 1)}
                  />
                  <Button
                    type="text"
                    size="small"
                    aria-label="下移区块"
                    disabled={idx === topLevelBlocks.length - 1 || (heroFirst && idx === 0)}
                    icon={<ArrowDownOutlined />}
                    onClick={() => moveBlockOrder(idx, idx + 1)}
                  />
                </>
              ) : null}
              {!block.locked ? (
                <Tooltip title={isHidden ? "恢复显示该区块" : "隐藏该区块"}>
                  <Button
                    type="text"
                    size="small"
                    aria-label={isHidden ? "恢复显示该区块" : "隐藏该区块"}
                    icon={isHidden ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                    onClick={() => toggleBlockHidden(block.block_id, !isHidden)}
                  />
                </Tooltip>
              ) : null}
              {canDeleteBlock ? (
                <Tooltip title="从当前页面移除该模块">
                  <Button
                    type="text"
                    danger
                    size="small"
                    aria-label="删除模块"
                    icon={<DeleteOutlined />}
                    onClick={() => handleDeleteOutlineBlock(block)}
                  />
                </Tooltip>
              ) : null}
            </Space>
          ) : null}
        </div>

        {/* 顶层区块下方悬停快捷插入槽 */}
        {isTopLevel && studio.can_manage ? (
          <div
            className={`sf-mod-insert-slot ${idx === topLevelBlocks.length - 1 ? "is-always-visible" : ""}`}
          >
            <button
              type="button"
              className="sf-mod-insert-slot-btn"
              onClick={() =>
                openModularPicker(block.block_type, `插入到「${blockDisplayLabel}」下方`)
              }
            >
              + 在此插入模块
            </button>
          </div>
        ) : null}

        {/* 展开后的子区块（SplitLayout / BentoGrid 嵌套槽位） */}
        {isExpanded && childBlocks.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
            {childBlocks.map((child, childIdx) => renderOutlineBlockNode(child, childIdx, false))}
          </div>
        ) : null}

        {/* 展开后的高价值子单元（Hero 轮播单帧 Banner / Bento 单元格） */}
        {isExpanded && subitems.length > 0 ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 5,
              marginTop: 6,
              marginInlineStart: 14,
              borderInlineStart: "2px solid #bfdbfe",
              paddingInlineStart: 8,
            }}
          >
            {subitems.map((sub) => {
              const subSelected =
                selectedTarget?.kind === "subitem" &&
                selectedTarget.target_id === sub.subitem_id;
              const sKey =
                sub.slide_key ??
                (sub.slide_id ? deriveCanonicalSlideKey(sub.slide_id, effectiveLocale) : "");
              const slideOverrideEntry = sKey
                ? blockMergedOverride.slides?.find((item) => item.slideKey === sKey)
                : undefined;
              const subHidden = slideOverrideEntry?.hidden ?? sub.hidden ?? false;
              const resolvedImgPath = slideOverrideEntry?.imagePath ?? sub.image_path;
              const thumbUrl =
                resolvedImgPath && studio.preview_base_url && resolvedImgPath.startsWith("/media/")
                  ? `${studio.preview_base_url}${resolvedImgPath}`
                  : undefined;

              return (
                <div
                  key={sub.subitem_id}
                  className={`design-studio-block-item ${subSelected ? "is-selected" : ""} ${subHidden ? "is-hidden" : ""}`}
                  style={{ padding: "6px 8px" }}
                  onClick={() => {
                    if (!activePage) return;
                    const desc = buildSubitemDescriptor(
                      block,
                      sub,
                      activePage.route,
                      activePage.locale
                    );
                    selectAndHighlightTarget(desc, { slideIndex: sub.order });
                    setInspectorTab("block");
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (!activePage) return;
                      const desc = buildSubitemDescriptor(
                        block,
                        sub,
                        activePage.route,
                        activePage.locale
                      );
                      selectAndHighlightTarget(desc, { slideIndex: sub.order });
                      setInspectorTab("block");
                    }
                  }}
                >
                  {thumbUrl ? (
                    <img
                      src={thumbUrl}
                      alt={sub.label}
                      style={{
                        width: 34,
                        height: 24,
                        objectFit: "cover",
                        borderRadius: 4,
                        flex: "none",
                        border: "1px solid #e2e8f0",
                      }}
                    />
                  ) : null}
                  <div className="design-studio-block-meta">
                    <Space size={4} wrap>
                      <Tag
                        color={sub.subitem_type === "hero-slide" ? "blue" : "cyan"}
                        style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}
                      >
                        {sub.subitem_type === "hero-slide" ? `第 ${sub.order + 1} 帧` : "单元格"}
                      </Tag>
                      <Typography.Text strong style={{ fontSize: 12 }} ellipsis>
                        {sub.label}
                      </Typography.Text>
                      {subHidden ? (
                        <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>已隐藏</Tag>
                      ) : null}
                    </Space>
                    {sub.headline ? (
                      <Typography.Text type="secondary" ellipsis style={{ fontSize: 11 }}>
                        {sub.headline}
                      </Typography.Text>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  };

  /** 渲染右侧检查器中的 AI 选区局部改版卡片、快捷指令胶囊与绿色事实源护栏条。 */
  const renderScopedAiCard = () => {
    if (!selectedTarget) return null;
    return (
      <>
        {studio.can_manage ? (
          <div className="sf-mod-ai-box" style={{ marginTop: 6 }}>
            <Space
              size={6}
              wrap
              style={{ width: "100%", justifyContent: "space-between", marginBottom: 4 }}
            >
              <span
                className="design-studio-field-label"
                style={{ marginBottom: 0, color: "#1e3a8a" }}
              >
                ✦ 选区级 AI 局部改版
              </span>
              <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                {KIND_LABELS[selectedTarget.kind]} · {selectedTarget.label}
              </Tag>
            </Space>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
                fontSize: 11.5,
                color: "#475569",
                marginBottom: 4,
                flexWrap: "wrap",
              }}
            >
              <span>
                仅改版当前选中区域 ·{" "}
                {localeScope === "all-locales"
                  ? "多语种同步生效"
                  : `仅 ${effectiveLocale.toUpperCase()}`}
              </span>
              <Tooltip title={`技术标识：${selectedTarget.canonical_key}`}>
                <Tag
                  style={{ marginInlineEnd: 0, fontSize: 10, color: "#64748b", cursor: "help" }}
                >
                  技术标识
                </Tag>
              </Tooltip>
            </div>

            <div className="sf-mod-chip-row" aria-label="选区 AI 快捷指令">
              {SCOPED_AI_QUICK_PROMPTS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="sf-mod-prompt-chip"
                  disabled={aiBusy}
                  title={chip.command}
                  onClick={() => {
                    setAiPrompt(chip.command);
                    window.setTimeout(() => aiInputRef.current?.focus(), 30);
                  }}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <Input.TextArea
              ref={aiInputRef}
              rows={2}
              maxLength={400}
          value={aiPrompt}
          onChange={(e) => setAiPrompt(e.target.value)}
          placeholder={
            selectedTarget.kind === "subitem"
              ? "例如：把这帧 Banner 换成工厂实拍图，标题更突出精密制造能力"
              : selectedTarget.kind === "chrome"
                ? "例如：把页脚询盘带改成深色高对比，强调 24 小时工程报价"
                : "例如：把这一屏改成深色背景的 Bento 网格，或收紧上下间距"
          }
        />

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginTop: 8,
            flexWrap: "wrap",
          }}
        >
          {studio.vision_supported ? (
            <Tooltip title="开启后将附带目标区 WebP 视觉参考图给多模态模型，提升视觉排布理解">
              <Space size={6}>
                <Switch
                  size="small"
                  checked={includeVisionRef}
                  onChange={setIncludeVisionRef}
                />
                <span style={{ fontSize: 11.5, color: "#475569" }}>附带视觉参考图</span>
              </Space>
            </Tooltip>
          ) : (
            <span style={{ fontSize: 11, color: "#94a3b8" }}>结构化上下文硬锁定模式</span>
          )}

          <Button
            type="primary"
            size="small"
            icon={<SendOutlined />}
            loading={aiBusy}
            disabled={dirty || !aiPrompt.trim()}
            title={dirty ? "请先保存当前手工草稿再执行 AI 局部改版" : undefined}
            onClick={() => void handleScopedAiOptimize()}
          >
            仅改版当前选区
          </Button>
        </div>

        {lastAiDiff ? (
          <div
            style={{
              marginTop: 10,
              padding: 8,
              borderRadius: 6,
              background: "#ffffff",
              border: "1px solid #cbd5e1",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
                marginBottom: 6,
              }}
            >
              <Space size={4}>
                <Tag
                  color={lastAiDiff.status === "applied" ? "success" : "warning"}
                  style={{ marginInlineEnd: 0, fontSize: 11 }}
                >
                  {lastAiDiff.status === "applied" ? "已应用" : "未生效"}
                </Tag>
                <Typography.Text strong style={{ fontSize: 12 }}>
                  变更对比 ({lastAiDiff.diff.length})
                </Typography.Text>
              </Space>
              {lastAiDiff.status === "applied" ? (
                <Popconfirm
                  title="撤销上一次 AI 选区改版？"
                  okText="撤销"
                  cancelText="取消"
                  onConfirm={() => void handleUndoAiOptimize()}
                >
                  <Button
                    type="link"
                    size="small"
                    danger
                    icon={<UndoOutlined />}
                    loading={aiUndoing}
                    style={{ padding: 0, height: "auto" }}
                  >
                    一键撤销
                  </Button>
                </Popconfirm>
              ) : null}
            </div>
            <Typography.Paragraph style={{ fontSize: 12, marginBottom: 6 }}>
              {lastAiDiff.reply}
            </Typography.Paragraph>
            {lastAiDiff.warning ? (
              <Alert
                type="warning"
                showIcon
                message={lastAiDiff.warning}
                style={{ marginBottom: 6, padding: "4px 8px", fontSize: 11.5 }}
              />
            ) : null}
            {lastAiDiff.diff.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {lastAiDiff.diff.map((item, idx) => (
                  <div
                    key={`${item.target_id}-${item.field}-${item.locale ?? ""}-${idx}`}
                    style={{
                      fontSize: 11.5,
                      padding: "4px 6px",
                      borderRadius: 4,
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                    }}
                  >
                    <Space size={4} wrap>
                      <strong>{item.label}</strong>
                      {item.locale ? (
                        <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>
                          {item.locale.toUpperCase()}
                        </Tag>
                      ) : null}
                    </Space>
                    <div style={{ marginTop: 2, wordBreak: "break-word" }}>
                      <span style={{ color: "#94a3b8", textDecoration: "line-through" }}>
                        {item.before || "（默认）"}
                      </span>
                      <span style={{ marginInline: 6, color: "#64748b" }}>→</span>
                      <span style={{ color: "#1d4ed8", fontWeight: 600 }}>
                        {item.after || "（清除）"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {!lastAiDiff && canUndoAi ? (
          <div
            style={{
              marginTop: 8,
              padding: "6px 8px",
              borderRadius: 6,
              background: "#ffffff",
              border: "1px dashed #cbd5e1",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
              flexWrap: "wrap",
            }}
          >
            <Typography.Text type="secondary" ellipsis style={{ fontSize: 11.5, flex: 1 }}>
              {lastAppliedAiTurn?.reply
                ? `上次 AI 改版：${lastAppliedAiTurn.reply}`
                : "存在可撤销的 AI 局部改版记录"}
            </Typography.Text>
            <Popconfirm
              title="撤销上次 AI 局部改版？"
              okText="确认撤销"
              cancelText="取消"
              onConfirm={() => void handleUndoAiOptimize()}
            >
              <Button
                type="link"
                size="small"
                danger
                icon={<UndoOutlined />}
                loading={aiUndoing}
                style={{ padding: 0, height: "auto" }}
              >
                撤销上次 AI 改版
              </Button>
            </Popconfirm>
          </div>
        ) : null}
          </div>
        ) : null}

        <div className="sf-mod-fact-guard" role="note" style={{ marginTop: 8 }}>
          <strong>事实源护栏已开启：</strong>本面板仅修改 <code>structure.json</code> 与{" "}
          <code>design.json</code>；产品规格、SKU 与认证由 <code>dossier.json</code>{" "}
          只读注入，防止拼接改版产生虚假参数。
        </div>
      </>
    );
  };

  /** 渲染页头与页脚横幅专属属性编辑器。 */
  const renderChromeInspector = () => {
    if (!selectedTarget || selectedTarget.kind !== "chrome") return null;

    if (selectedTarget.target_id === "chrome:utility-banner") {
      const cfg = chromeOverrides.utilityBanner ?? {};
      return (
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <div className="design-studio-inline-row">
            <span>显示顶部联络通栏</span>
            <Switch
              disabled={!studio.can_manage}
              checked={cfg.enabled !== false}
              onChange={(checked) =>
                updateChromeOverride((cur) => ({
                  ...cur,
                  utilityBanner: { ...cur.utilityBanner, enabled: checked },
                }))
              }
            />
          </div>

          <div className="design-studio-inline-row">
            <span>显示社媒快捷图标</span>
            <Switch
              disabled={!studio.can_manage}
              checked={cfg.showSocials !== false}
              onChange={(checked) =>
                updateChromeOverride((cur) => ({
                  ...cur,
                  utilityBanner: { ...cur.utilityBanner, showSocials: checked },
                }))
              }
            />
          </div>

          <div>
            <div className="design-studio-field-label">横幅背景色调</div>
            <Segmented
              block
              disabled={!studio.can_manage}
              value={cfg.tone ?? "deep"}
              onChange={(val) =>
                updateChromeOverride((cur) => ({
                  ...cur,
                  utilityBanner: {
                    ...cur.utilityBanner,
                    tone: val as "deep" | "primary" | "surface",
                  },
                }))
              }
              options={[
                { label: "深墨色", value: "deep" },
                { label: "品牌主色", value: "primary" },
                { label: "浅灰底", value: "surface" },
              ]}
            />
          </div>

          {renderAllLocalesCopyHint()}

          <div>
            <div className="design-studio-field-label">
              顶部公告短文案 ({effectiveLocale.toUpperCase()})
            </div>
            <Input
              disabled={!studio.can_manage}
              maxLength={260}
              placeholder="例如：ISO 9001 核验工厂 · 支持 OEM / ODM 定制打样"
              value={cfg.announcement?.[effectiveLocale] ?? ""}
              onChange={(e) => {
                const value = e.target.value;
                updateChromeOverride((cur) => ({
                  ...cur,
                  utilityBanner: {
                    ...cur.utilityBanner,
                    announcement: {
                      ...(cur.utilityBanner?.announcement ?? {}),
                      [effectiveLocale]: value,
                    },
                  },
                }));
              }}
            />
          </div>
        </Space>
      );
    }

    if (selectedTarget.target_id === "chrome:footer-cta") {
      const cfg = chromeOverrides.footerCta ?? {};
      const hrefValid = isValidInternalHref(cfg.primaryCtaHref ?? "");
      return (
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <div className="design-studio-inline-row">
            <span>显示页脚询盘转化横幅</span>
            <Switch
              disabled={!studio.can_manage}
              checked={cfg.enabled !== false}
              onChange={(checked) =>
                updateChromeOverride((cur) => ({
                  ...cur,
                  footerCta: { ...cur.footerCta, enabled: checked },
                }))
              }
            />
          </div>

          <div>
            <div className="design-studio-field-label">转化横幅色调</div>
            <Segmented
              block
              disabled={!studio.can_manage}
              value={cfg.tone ?? "brand"}
              onChange={(val) =>
                updateChromeOverride((cur) => ({
                  ...cur,
                  footerCta: {
                    ...cur.footerCta,
                    tone: val as "brand" | "dark" | "tinted",
                  },
                }))
              }
              options={[
                { label: "品牌色", value: "brand" },
                { label: "深主色", value: "dark" },
                { label: "浅底色", value: "tinted" },
              ]}
            />
          </div>

          {renderAllLocalesCopyHint()}

          <div>
            <div className="design-studio-field-label">
              眉标文案 ({effectiveLocale.toUpperCase()})
            </div>
            <Input
              disabled={!studio.can_manage}
              maxLength={120}
              placeholder="留空则沿用默认工程直联眉标"
              value={cfg.eyebrow?.[effectiveLocale] ?? ""}
              onChange={(e) => {
                const value = e.target.value;
                updateChromeOverride((cur) => ({
                  ...cur,
                  footerCta: {
                    ...cur.footerCta,
                    eyebrow: { ...(cur.footerCta?.eyebrow ?? {}), [effectiveLocale]: value },
                  },
                }));
              }}
            />
          </div>

          <div>
            <div className="design-studio-field-label">
              主标题 ({effectiveLocale.toUpperCase()})
            </div>
            <Input
              disabled={!studio.can_manage}
              maxLength={200}
              placeholder="例如：需要选型确认或项目正式报价？"
              value={cfg.heading?.[effectiveLocale] ?? ""}
              onChange={(e) => {
                const value = e.target.value;
                updateChromeOverride((cur) => ({
                  ...cur,
                  footerCta: {
                    ...cur.footerCta,
                    heading: { ...(cur.footerCta?.heading ?? {}), [effectiveLocale]: value },
                  },
                }));
              }}
            />
          </div>

          <div>
            <div className="design-studio-field-label">
              副标题说明 ({effectiveLocale.toUpperCase()})
            </div>
            <Input.TextArea
              rows={2}
              disabled={!studio.can_manage}
              maxLength={260}
              placeholder="留空则沿用默认说明"
              value={cfg.subheading?.[effectiveLocale] ?? ""}
              onChange={(e) => {
                const value = e.target.value;
                updateChromeOverride((cur) => ({
                  ...cur,
                  footerCta: {
                    ...cur.footerCta,
                    subheading: { ...(cur.footerCta?.subheading ?? {}), [effectiveLocale]: value },
                  },
                }));
              }}
            />
          </div>

          <div>
            <div className="design-studio-field-label">
              按钮文案 ({effectiveLocale.toUpperCase()})
            </div>
            <Input
              disabled={!studio.can_manage}
              maxLength={80}
              placeholder="例如：获取工程报价"
              value={cfg.primaryCtaLabel?.[effectiveLocale] ?? ""}
              onChange={(e) => {
                const value = e.target.value;
                updateChromeOverride((cur) => ({
                  ...cur,
                  footerCta: {
                    ...cur.footerCta,
                    primaryCtaLabel: {
                      ...(cur.footerCta?.primaryCtaLabel ?? {}),
                      [effectiveLocale]: value,
                    },
                  },
                }));
              }}
            />
          </div>

          <div>
            <div className="design-studio-field-label">按钮站内跳转路径</div>
            <Input
              disabled={!studio.can_manage}
              status={hrefValid ? undefined : "error"}
              maxLength={240}
              placeholder={`例如：/${effectiveLocale}/contact`}
              value={cfg.primaryCtaHref ?? ""}
              onChange={(e) => {
                const value = e.target.value;
                updateChromeOverride((cur) => ({
                  ...cur,
                  footerCta: { ...cur.footerCta, primaryCtaHref: value },
                }));
              }}
            />
            {!hrefValid ? (
              <Typography.Text type="danger" style={{ fontSize: 11 }}>
                仅允许填写站内相对路径（以 / 或 # 开头）
              </Typography.Text>
            ) : null}
          </div>
        </Space>
      );
    }

    // chrome:header / chrome:footer / chrome:breadcrumb
    return (
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        {selectedTarget.target_id === "chrome:header" ? (
          <>
            <div>
              <div className="design-studio-field-label">顶部导航结构</div>
              <Select
                style={{ width: "100%" }}
                disabled={!studio.can_manage}
                value={tokens.headerLayout ?? AUTO_TOKEN_SENTINEL}
                onChange={(val) =>
                  patchToken(
                    "headerLayout",
                    val === AUTO_TOKEN_SENTINEL ? undefined : (val as HeaderLayout)
                  )
                }
                options={[
                  { value: AUTO_TOKEN_SENTINEL, label: "按整站默认自动" },
                  ...HEADER_SHELL_CARDS.map((c) => ({ value: c.value, label: c.label })),
                ]}
              />
            </div>
            <Button
              block
              size="small"
              onClick={() => {
                if (!activePage) return;
                selectAndHighlightTarget(
                  buildChromeDescriptor(
                    "chrome:utility-banner",
                    activePage.route,
                    activePage.locale
                  )
                );
              }}
            >
              编辑顶部联络通栏
            </Button>
          </>
        ) : selectedTarget.target_id === "chrome:footer" ? (
          <>
            <div>
              <div className="design-studio-field-label">页脚结构</div>
              <Select
                style={{ width: "100%" }}
                disabled={!studio.can_manage}
                value={tokens.footerLayout ?? AUTO_TOKEN_SENTINEL}
                onChange={(val) =>
                  patchToken(
                    "footerLayout",
                    val === AUTO_TOKEN_SENTINEL ? undefined : (val as FooterLayout)
                  )
                }
                options={[
                  { value: AUTO_TOKEN_SENTINEL, label: "按整站默认自动" },
                  ...FOOTER_SHELL_CARDS.map((c) => ({ value: c.value, label: c.label })),
                ]}
              />
            </div>
            <Button
              block
              size="small"
              onClick={() => {
                if (!activePage) return;
                selectAndHighlightTarget(
                  buildChromeDescriptor("chrome:footer-cta", activePage.route, activePage.locale)
                );
              }}
            >
              编辑页脚询盘转化横幅
            </Button>
          </>
        ) : (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            面包屑路径由页面层级与结构化数据自动同步生成，确保搜索收录结构一致。
          </Typography.Text>
        )}
      </Space>
    );
  };

  /** 渲染 Hero 轮播单帧（Subitem）专属编辑器。 */
  const renderSubitemInspector = () => {
    if (!selectedTarget || selectedTarget.kind !== "subitem" || !selectedBlock) return null;

    if (selectedTarget.target_type !== "hero-slide" || !activeSlideKey) {
      return (
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            已选中嵌套子单元「{selectedTarget.label}」。可点击下方返回父级区块调整网格排版，或直接发起 AI 局部改版。
          </Typography.Text>
          <Button
            size="small"
            onClick={() => {
              if (!activePage) return;
              selectAndHighlightTarget(
                buildBlockDescriptor(selectedBlock, activePage.route, activePage.locale)
              );
            }}
          >
            选中父级区块 ({BLOCK_TYPE_LABELS[selectedBlock.block_type] ?? selectedBlock.block_type})
          </Button>
        </Space>
      );
    }

    const slideCfg = currentSlideOverride ?? { slideKey: activeSlideKey };
    const effectiveImgPath = slideCfg.imagePath ?? selectedSubitem?.image_path;
    const previewImgUrl =
      effectiveImgPath && studio.preview_base_url && effectiveImgPath.startsWith("/media/")
        ? `${studio.preview_base_url}${effectiveImgPath}`
        : undefined;
    const ctaHrefValid = isValidInternalHref(slideCfg.ctaHref ?? "");
    const secondaryHrefValid = isValidInternalHref(slideCfg.secondaryCtaHref ?? "");

    return (
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <div className="design-studio-inline-row">
          <Space size={6}>
            <Tag color="blue" style={{ marginInlineEnd: 0 }}>
              第 {(slideCfg.order ?? selectedSubitem?.order ?? 0) + 1} 帧
            </Tag>
            <Tooltip title={`单帧技术标识：${activeSlideKey}`}>
              <Tag style={{ marginInlineEnd: 0, fontSize: 10, color: "#64748b", cursor: "help" }}>
                技术标识
              </Tag>
            </Tooltip>
          </Space>
          <Button
            type="link"
            size="small"
            style={{ padding: 0 }}
            onClick={() => {
              if (!activePage) return;
              selectAndHighlightTarget(
                buildBlockDescriptor(selectedBlock, activePage.route, activePage.locale)
              );
            }}
          >
            返回首屏容器
          </Button>
        </div>

        <div className="design-studio-inline-row">
          <span>隐藏当前这一帧</span>
          <Switch
            disabled={!studio.can_manage}
            checked={slideCfg.hidden === true}
            onChange={(checked) =>
              updateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({ ...cur, hidden: checked })
              )
            }
          />
        </div>

        <div>
          <div className="design-studio-inline-row" style={{ marginBottom: 4 }}>
            <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
              轮播展示顺序
            </span>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              第 {(slideCfg.order ?? selectedSubitem?.order ?? 0) + 1} 位
            </Typography.Text>
          </div>
          <Slider
            disabled={!studio.can_manage}
            min={0}
            max={5}
            step={1}
            value={slideCfg.order ?? selectedSubitem?.order ?? 0}
            onChange={(val) =>
              updateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({ ...cur, order: val })
              )
            }
          />
        </div>

        {/* 已核验实拍图选择卡 */}
        <div>
          <div className="design-studio-field-label">单帧背景 / 主视觉图（已核验实拍库）</div>
          <div
            style={{
              border: "1px solid #e2e8f0",
              borderRadius: 8,
              padding: 8,
              background: "#f8fafc",
            }}
          >
            {previewImgUrl ? (
              <img
                src={previewImgUrl}
                alt={selectedTarget.label}
                style={{
                  width: "100%",
                  height: 96,
                  objectFit: "cover",
                  borderRadius: 6,
                  marginBottom: 8,
                  display: "block",
                }}
              />
            ) : null}
            <Typography.Text type="secondary" ellipsis style={{ fontSize: 11.5, display: "block", marginBottom: 6 }}>
              {effectiveImgPath ?? "沿用系统默认配图"}
            </Typography.Text>
            <Space size={6} wrap>
              <Button
                size="small"
                type="primary"
                ghost
                icon={<PictureOutlined />}
                onClick={() =>
                  openMediaPicker({
                    kind: "slide",
                    blockId: selectedBlock.block_id,
                    canonicalKey: selectedCanonicalKey,
                    slideKey: activeSlideKey,
                    label: selectedTarget.label,
                  })
                }
              >
                {studio.can_manage ? "从核验图库换图" : "查看核验图库"}
              </Button>
              {studio.can_manage && slideCfg.imagePath ? (
                <Button
                  size="small"
                  onClick={() =>
                    updateHeroSlideOverride(
                      selectedBlock.block_id,
                      selectedCanonicalKey,
                      activeSlideKey,
                      (cur) => {
                        const copy = { ...cur };
                        delete copy.imagePath;
                        return copy;
                      }
                    )
                  }
                >
                  还原默认图
                </Button>
              ) : null}
            </Space>
          </div>
        </div>

        {renderAllLocalesCopyHint()}

        <div>
          <div className="design-studio-field-label">
            眉标 / 徽标 ({effectiveLocale.toUpperCase()})
          </div>
          <Input
            disabled={!studio.can_manage}
            maxLength={120}
            placeholder="留空沿用默认眉标"
            value={slideCfg.eyebrow?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              updateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({
                  ...cur,
                  eyebrow: { ...(cur.eyebrow ?? {}), [effectiveLocale]: value },
                })
              );
            }}
          />
        </div>

        <div>
          <div className="design-studio-field-label">
            主标题 ({effectiveLocale.toUpperCase()})
          </div>
          <Input
            disabled={!studio.can_manage}
            maxLength={200}
            placeholder={selectedSubitem?.headline || "输入单帧主标题"}
            value={slideCfg.headline?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              updateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({
                  ...cur,
                  headline: { ...(cur.headline ?? {}), [effectiveLocale]: value },
                })
              );
            }}
          />
        </div>

        <div>
          <div className="design-studio-field-label">
            副标题 ({effectiveLocale.toUpperCase()})
          </div>
          <Input.TextArea
            rows={2}
            disabled={!studio.can_manage}
            maxLength={260}
            placeholder={selectedSubitem?.subheadline || "留空沿用默认副标题"}
            value={slideCfg.subheadline?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              updateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({
                  ...cur,
                  subheadline: { ...(cur.subheadline ?? {}), [effectiveLocale]: value },
                })
              );
            }}
          />
        </div>

        <div>
          <div className="design-studio-field-label">
            主按钮文案 ({effectiveLocale.toUpperCase()})
          </div>
          <Input
            disabled={!studio.can_manage}
            maxLength={80}
            placeholder={selectedSubitem?.cta_label || "例如：查看规格参数"}
            value={slideCfg.ctaLabel?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              updateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({
                  ...cur,
                  ctaLabel: { ...(cur.ctaLabel ?? {}), [effectiveLocale]: value },
                })
              );
            }}
          />
        </div>

        <div>
          <div className="design-studio-field-label">主按钮站内跳转路径</div>
          <Input
            disabled={!studio.can_manage}
            status={ctaHrefValid ? undefined : "error"}
            maxLength={240}
            placeholder={selectedSubitem?.cta_href || `/${effectiveLocale}/contact`}
            value={slideCfg.ctaHref ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              updateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({ ...cur, ctaHref: value })
              );
            }}
          />
          {!ctaHrefValid ? (
            <Typography.Text type="danger" style={{ fontSize: 11 }}>
              仅允许以 / 或 # 开头的站内路径
            </Typography.Text>
          ) : null}
        </div>

        <div>
          <div className="design-studio-field-label">
            次按钮文案 ({effectiveLocale.toUpperCase()})
          </div>
          <Input
            disabled={!studio.can_manage}
            maxLength={80}
            placeholder="可选"
            value={slideCfg.secondaryCtaLabel?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              updateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({
                  ...cur,
                  secondaryCtaLabel: {
                    ...(cur.secondaryCtaLabel ?? {}),
                    [effectiveLocale]: value,
                  },
                })
              );
            }}
          />
        </div>

        <div>
          <div className="design-studio-field-label">次按钮站内跳转路径</div>
          <Input
            disabled={!studio.can_manage}
            status={secondaryHrefValid ? undefined : "error"}
            maxLength={240}
            placeholder={`例如：/${effectiveLocale}/about`}
            value={slideCfg.secondaryCtaHref ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              updateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({ ...cur, secondaryCtaHref: value })
              );
            }}
          />
          {!secondaryHrefValid ? (
            <Typography.Text type="danger" style={{ fontSize: 11 }}>
              仅允许以 / 或 # 开头的站内路径
            </Typography.Text>
          ) : null}
        </div>
      </Space>
    );
  };

  /** 渲染页面区块（Block）的完整视觉表现 + 折叠式文案、图片与间距微调面板。 */
  const renderBlockInspector = () => {
    if (!selectedBlock) {
      return <Empty description="请在左侧大纲或画布中点选模块、轮播单帧或页头页脚横幅" />;
    }

    const isHero = selectedBlock.block_type === "HeroMetricsBlock";
    const isSplit = selectedBlock.block_type === "SplitLayoutBlock";
    const supportsImagePicker = MEDIA_PICKER_BLOCK_TYPES.has(selectedBlock.block_type);
    const localStyle = currentBlockOverride.localStyle ?? selectedBlock.local_style ?? {};
    const primaryHrefValid = isValidInternalHref(currentBlockOverride.primaryCtaHref ?? "");
    const secondaryHrefValid = isValidInternalHref(currentBlockOverride.secondaryCtaHref ?? "");
    const blockHeroPreviewUrl =
      currentBlockOverride.heroImagePath && studio.preview_base_url
        ? `${studio.preview_base_url}${currentBlockOverride.heroImagePath}`
        : undefined;
    const technicalIdTooltip =
      selectedCanonicalKey && selectedCanonicalKey !== selectedBlock.block_id
        ? `区块标识：${selectedBlock.block_id} · 跨语种键：${selectedCanonicalKey}`
        : `区块标识：${selectedBlock.block_id}`;

    return (
      <Space direction="vertical" size={14} style={{ width: "100%" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <Typography.Text strong>
            {BLOCK_TYPE_LABELS[selectedBlock.block_type] ?? selectedBlock.block_type}
          </Typography.Text>
          <Tooltip title={technicalIdTooltip}>
            <Tag style={{ marginInlineEnd: 0, fontSize: 10.5, color: "#64748b", cursor: "help" }}>
              技术标识
            </Tag>
          </Tooltip>
        </div>

        {(() => {
          const variantOptions = getBlockVariants(
            selectedBlock.block_type,
            selectedBlock.allowed_variants
          );
          if (variantOptions.length === 0) {
            return (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                该区块使用标准排版，仍可调整明暗色调、网格列数、留白密度与受控文案。
              </Typography.Text>
            );
          }
          return (
            <div>
              <div className="design-studio-inline-row" style={{ marginBottom: 6 }}>
                <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
                  版式变体（一键切换结构）
                </span>
                {studio.can_manage && currentPres.variant ? (
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0, height: "auto", fontSize: 11 }}
                    onClick={() => patchBlockPresentation(selectedBlock, { variant: undefined })}
                  >
                    恢复自动
                  </Button>
                ) : null}
              </div>
              <div className="sf-mod-variant-grid" role="group" aria-label="模块版式变体">
                {variantOptions.map((opt) => {
                  const active = currentPres.variant === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!studio.can_manage}
                      aria-pressed={active}
                      className="sf-mod-variant-pill"
                      onClick={() => patchBlockPresentation(selectedBlock, { variant: opt.id })}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        <div>
          <div className="design-studio-field-label">区块明暗色调（Tone）</div>
          <div className="sf-mod-tone-swatches" role="group" aria-label="区块明暗色调四色快选">
            {MODULAR_TONE_OPTIONS.map((opt) => {
              const active = (currentPres.tone ?? "default") === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!studio.can_manage}
                  aria-pressed={active}
                  className="sf-mod-tone-btn"
                  onClick={() => patchBlockPresentation(selectedBlock, { tone: opt.value })}
                >
                  <span
                    className="sf-mod-tone-dot"
                    style={{ background: opt.swatch }}
                    aria-hidden="true"
                  />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div>
            <div className="design-studio-field-label">网格列数</div>
            <Select
              size="small"
              style={{ width: "100%" }}
              disabled={!studio.can_manage}
              value={currentPres.columns ?? ""}
              onChange={(val) =>
                patchBlockPresentation(selectedBlock, {
                  columns: (val || undefined) as BlockPresentation["columns"],
                })
              }
              options={[
                { value: "", label: "自动列数" },
                ...MODULAR_COLUMNS_OPTIONS.map((c) => ({ value: c.value, label: c.label })),
              ]}
            />
          </div>
          <div>
            <div className="design-studio-field-label">图片画幅</div>
            <Select
              size="small"
              style={{ width: "100%" }}
              disabled={!studio.can_manage}
              value={currentPres.mediaRatio ?? "auto"}
              onChange={(val) =>
                patchBlockPresentation(selectedBlock, {
                  mediaRatio: val as BlockPresentation["mediaRatio"],
                })
              }
              options={MODULAR_MEDIA_RATIO_OPTIONS.map((r) => ({
                value: r.value,
                label: r.label,
              }))}
            />
          </div>
        </div>

        <div>
          <div className="design-studio-field-label">留白密度（Density）</div>
          <Segmented
            block
            size="small"
            disabled={!studio.can_manage}
            value={
              localStyle.paddingScale === "compact"
                ? "compact"
                : localStyle.paddingScale === "spacious"
                  ? "airy"
                  : "balanced"
            }
            onChange={(val) => {
              const targetOpt = MODULAR_DENSITY_OPTIONS.find((item) => item.value === val);
              if (!targetOpt) return;
              pushLocalUndo();
              updateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                ...cur,
                localStyle: {
                  ...cur.localStyle,
                  paddingScale: targetOpt.paddingScale,
                },
              }));
            }}
            options={MODULAR_DENSITY_OPTIONS.map((opt) => ({
              label: opt.label,
              value: opt.value,
            }))}
          />
        </div>

        {!selectedBlock.locked ? (
          <div className="design-studio-inline-row">
            <span>在站点中隐藏该区块</span>
            <Switch
              disabled={!studio.can_manage}
              checked={isBlockHiddenForPage(
                selectedBlock,
                activePage?.page_type,
                hiddenBlocks,
                selectedBlockTargetId,
                selectedCanonicalKey
              )}
              onChange={(checked) =>
                toggleBlockHidden(selectedBlockTargetId || selectedBlock.block_id, checked)
              }
            />
          </div>
        ) : null}

        {/* 可折叠：文案、图片与间距微调 */}
        <Collapse
          size="small"
          defaultActiveKey={isHero || isSplit ? ["override"] : []}
          items={[
            {
              key: "override",
              label: (
                <Space size={6}>
                  <SlidersOutlined />
                  <span>文案、图片与间距微调</span>
                </Space>
              ),
              children: (
                <Space direction="vertical" size={12} style={{ width: "100%" }}>
                  {supportsImagePicker ? (
                    <div>
                      <div className="design-studio-field-label">主视觉图片（已核验实拍库）</div>
                      <div
                        style={{
                          border: "1px solid #e2e8f0",
                          borderRadius: 8,
                          padding: 8,
                          background: "#f8fafc",
                        }}
                      >
                        {blockHeroPreviewUrl ? (
                          <img
                            src={blockHeroPreviewUrl}
                            alt={selectedBlock.heading}
                            style={{
                              width: "100%",
                              height: 88,
                              objectFit: "cover",
                              borderRadius: 6,
                              marginBottom: 6,
                              display: "block",
                            }}
                          />
                        ) : null}
                        <Typography.Text
                          type="secondary"
                          ellipsis
                          style={{ fontSize: 11.5, display: "block", marginBottom: 6 }}
                        >
                          {currentBlockOverride.heroImagePath ?? "沿用系统默认实拍图"}
                        </Typography.Text>
                        <Space size={6} wrap>
                          <Button
                            size="small"
                            type="primary"
                            ghost
                            icon={<PictureOutlined />}
                            onClick={() =>
                              openMediaPicker({
                                kind: "block",
                                blockId: selectedBlock.block_id,
                                canonicalKey: selectedCanonicalKey,
                                label:
                                  BLOCK_TYPE_LABELS[selectedBlock.block_type] ??
                                  selectedBlock.block_type,
                              })
                            }
                          >
                            {studio.can_manage ? "从核验图库换图" : "查看核验图库"}
                          </Button>
                          {studio.can_manage && currentBlockOverride.heroImagePath ? (
                            <Button
                              size="small"
                              onClick={() =>
                                updateBlockOverride(
                                  selectedBlock.block_id,
                                  selectedCanonicalKey,
                                  (cur) => {
                                    const copy = { ...cur };
                                    delete copy.heroImagePath;
                                    return copy;
                                  }
                                )
                              }
                            >
                              还原默认
                            </Button>
                          ) : null}
                        </Space>
                      </div>
                    </div>
                  ) : null}

                  {isHero ? (
                    <>
                      <div className="design-studio-inline-row">
                        <span>显示核心数据指标卡</span>
                        <Switch
                          disabled={!studio.can_manage}
                          checked={currentBlockOverride.showMetrics !== false}
                          onChange={(checked) =>
                            updateBlockOverride(
                              selectedBlock.block_id,
                              selectedCanonicalKey,
                              (cur) => ({ ...cur, showMetrics: checked })
                            )
                          }
                        />
                      </div>

                      <div className="design-studio-inline-row">
                        <span>无图时展示核心能力亮条</span>
                        <Switch
                          disabled={!studio.can_manage}
                          checked={currentBlockOverride.showSpotlight !== false}
                          onChange={(checked) =>
                            updateBlockOverride(
                              selectedBlock.block_id,
                              selectedCanonicalKey,
                              (cur) => ({ ...cur, showSpotlight: checked })
                            )
                          }
                        />
                      </div>

                      <div>
                        <div className="design-studio-field-label">首屏轮播开关</div>
                        <Segmented
                          block
                          disabled={!studio.can_manage}
                          value={currentBlockOverride.carouselMode ?? "auto"}
                          onChange={(val) =>
                            updateBlockOverride(
                              selectedBlock.block_id,
                              selectedCanonicalKey,
                              (cur) => ({
                                ...cur,
                                carouselMode: val as "auto" | "on" | "off",
                              })
                            )
                          }
                          options={[
                            { label: "自动", value: "auto" },
                            { label: "开启轮播", value: "on" },
                            { label: "单屏固定", value: "off" },
                          ]}
                        />
                      </div>

                      <div>
                        <div className="design-studio-inline-row">
                          <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
                            轮播切换间隔
                          </span>
                          <code>{(currentBlockOverride.carouselIntervalMs ?? 5500) / 1000}s</code>
                        </div>
                        <Slider
                          disabled={!studio.can_manage}
                          min={4000}
                          max={12000}
                          step={500}
                          value={currentBlockOverride.carouselIntervalMs ?? 5500}
                          onChange={(val) =>
                            updateBlockOverride(
                              selectedBlock.block_id,
                              selectedCanonicalKey,
                              (cur) => ({ ...cur, carouselIntervalMs: val })
                            )
                          }
                        />
                      </div>
                    </>
                  ) : null}

                  {isSplit ? (
                    <div>
                      <div className="design-studio-field-label">左右两栏宽度比例</div>
                      <Segmented
                        block
                        disabled={!studio.can_manage}
                        value={currentBlockOverride.splitRatio ?? "50-50"}
                        onChange={(val) =>
                          updateBlockOverride(
                            selectedBlock.block_id,
                            selectedCanonicalKey,
                            (cur) => ({
                              ...cur,
                              splitRatio: val as BlockContentOverride["splitRatio"],
                            })
                          )
                        }
                        options={[
                          { label: "50/50", value: "50-50" },
                          { label: "60/40", value: "60-40" },
                          { label: "40/60", value: "40-60" },
                          { label: "左吸顶", value: "sticky-left" },
                        ]}
                      />
                    </div>
                  ) : null}

                  {renderAllLocalesCopyHint()}

                  <div>
                    <div className="design-studio-field-label">
                      展示主标题 ({effectiveLocale.toUpperCase()})
                    </div>
                    <Input
                      disabled={!studio.can_manage}
                      maxLength={200}
                      placeholder={selectedBlock.heading}
                      value={currentBlockOverride.headline?.[effectiveLocale] ?? ""}
                      onChange={(e) => {
                        const value = e.target.value;
                        updateBlockOverride(
                          selectedBlock.block_id,
                          selectedCanonicalKey,
                          (cur) => ({
                            ...cur,
                            headline: { ...(cur.headline ?? {}), [effectiveLocale]: value },
                          })
                        );
                      }}
                    />
                  </div>

                  <div>
                    <div className="design-studio-field-label">
                      展示副标题 ({effectiveLocale.toUpperCase()})
                    </div>
                    <Input.TextArea
                      rows={2}
                      disabled={!studio.can_manage}
                      maxLength={260}
                      placeholder="留空则沿用系统默认文案"
                      value={currentBlockOverride.subheadline?.[effectiveLocale] ?? ""}
                      onChange={(e) => {
                        const value = e.target.value;
                        updateBlockOverride(
                          selectedBlock.block_id,
                          selectedCanonicalKey,
                          (cur) => ({
                            ...cur,
                            subheadline: { ...(cur.subheadline ?? {}), [effectiveLocale]: value },
                          })
                        );
                      }}
                    />
                  </div>

                  <div>
                    <div className="design-studio-field-label">
                      {isHero ? "徽标 / 眉标" : "眉标"} ({effectiveLocale.toUpperCase()})
                    </div>
                    <Input
                      disabled={!studio.can_manage}
                      maxLength={120}
                      placeholder="留空沿用默认"
                      value={
                        (isHero
                          ? currentBlockOverride.badge?.[effectiveLocale]
                          : currentBlockOverride.eyebrow?.[effectiveLocale]) ?? ""
                      }
                      onChange={(e) => {
                        const value = e.target.value;
                        updateBlockOverride(
                          selectedBlock.block_id,
                          selectedCanonicalKey,
                          (cur) =>
                            isHero
                              ? {
                                  ...cur,
                                  badge: { ...(cur.badge ?? {}), [effectiveLocale]: value },
                                }
                              : {
                                  ...cur,
                                  eyebrow: { ...(cur.eyebrow ?? {}), [effectiveLocale]: value },
                                }
                        );
                      }}
                    />
                  </div>

                  <div>
                    <div className="design-studio-field-label">
                      主按钮文案 ({effectiveLocale.toUpperCase()})
                    </div>
                    <Input
                      disabled={!studio.can_manage}
                      maxLength={80}
                      placeholder="留空沿用默认按钮文案"
                      value={currentBlockOverride.primaryCtaLabel?.[effectiveLocale] ?? ""}
                      onChange={(e) => {
                        const value = e.target.value;
                        updateBlockOverride(
                          selectedBlock.block_id,
                          selectedCanonicalKey,
                          (cur) => ({
                            ...cur,
                            primaryCtaLabel: {
                              ...(cur.primaryCtaLabel ?? {}),
                              [effectiveLocale]: value,
                            },
                          })
                        );
                      }}
                    />
                  </div>

                  <div>
                    <div className="design-studio-field-label">主按钮站内跳转路径</div>
                    <Input
                      disabled={!studio.can_manage}
                      status={primaryHrefValid ? undefined : "error"}
                      maxLength={240}
                      placeholder={`例如：/${effectiveLocale}/contact`}
                      value={currentBlockOverride.primaryCtaHref ?? ""}
                      onChange={(e) => {
                        const value = e.target.value;
                        updateBlockOverride(
                          selectedBlock.block_id,
                          selectedCanonicalKey,
                          (cur) => ({ ...cur, primaryCtaHref: value })
                        );
                      }}
                    />
                    {!primaryHrefValid ? (
                      <Typography.Text type="danger" style={{ fontSize: 11 }}>
                        仅允许以 / 或 # 开头的站内路径
                      </Typography.Text>
                    ) : null}
                  </div>

                  {isHero ? (
                    <>
                      <div>
                        <div className="design-studio-field-label">
                          次按钮文案 ({effectiveLocale.toUpperCase()})
                        </div>
                        <Input
                          disabled={!studio.can_manage}
                          maxLength={80}
                          placeholder="可选"
                          value={currentBlockOverride.secondaryCtaLabel?.[effectiveLocale] ?? ""}
                          onChange={(e) => {
                            const value = e.target.value;
                            updateBlockOverride(
                              selectedBlock.block_id,
                              selectedCanonicalKey,
                              (cur) => ({
                                ...cur,
                                secondaryCtaLabel: {
                                  ...(cur.secondaryCtaLabel ?? {}),
                                  [effectiveLocale]: value,
                                },
                              })
                            );
                          }}
                        />
                      </div>

                      <div>
                        <div className="design-studio-field-label">次按钮站内跳转路径</div>
                        <Input
                          disabled={!studio.can_manage}
                          status={secondaryHrefValid ? undefined : "error"}
                          maxLength={240}
                          placeholder={`例如：/${effectiveLocale}/about`}
                          value={currentBlockOverride.secondaryCtaHref ?? ""}
                          onChange={(e) => {
                            const value = e.target.value;
                            updateBlockOverride(
                              selectedBlock.block_id,
                              selectedCanonicalKey,
                              (cur) => ({ ...cur, secondaryCtaHref: value })
                            );
                          }}
                        />
                        {!secondaryHrefValid ? (
                          <Typography.Text type="danger" style={{ fontSize: 11 }}>
                            仅允许以 / 或 # 开头的站内路径
                          </Typography.Text>
                        ) : null}
                      </div>
                    </>
                  ) : null}

                  {/* 受控局部样式白名单 */}
                  <div>
                    <div className="design-studio-field-label">区块上下留白</div>
                    <Segmented
                      block
                      disabled={!studio.can_manage}
                      value={localStyle.paddingScale ?? "normal"}
                      onChange={(val) =>
                        updateBlockOverride(
                          selectedBlock.block_id,
                          selectedCanonicalKey,
                          (cur) => ({
                            ...cur,
                            localStyle: {
                              ...cur.localStyle,
                              paddingScale: val as BlockLocalStyle["paddingScale"],
                            },
                          })
                        )
                      }
                      options={[
                        { label: "紧凑", value: "compact" },
                        { label: "标准", value: "normal" },
                        { label: "宽敞", value: "spacious" },
                      ]}
                    />
                  </div>

                  <div>
                    <div className="design-studio-field-label">内容宽度</div>
                    <Segmented
                      block
                      disabled={!studio.can_manage}
                      value={localStyle.maxWidth ?? "default"}
                      onChange={(val) =>
                        updateBlockOverride(
                          selectedBlock.block_id,
                          selectedCanonicalKey,
                          (cur) => ({
                            ...cur,
                            localStyle: {
                              ...cur.localStyle,
                              maxWidth: val as BlockLocalStyle["maxWidth"],
                            },
                          })
                        )
                      }
                      options={[
                        { label: "窄栏", value: "narrow" },
                        { label: "默认", value: "default" },
                        { label: "宽幅", value: "wide" },
                      ]}
                    />
                  </div>

                  <div>
                    <div className="design-studio-field-label">标题对齐方式</div>
                    <Segmented
                      block
                      disabled={!studio.can_manage}
                      value={localStyle.align ?? "left"}
                      onChange={(val) =>
                        updateBlockOverride(
                          selectedBlock.block_id,
                          selectedCanonicalKey,
                          (cur) => ({
                            ...cur,
                            localStyle: {
                              ...cur.localStyle,
                              align: val as BlockLocalStyle["align"],
                            },
                          })
                        )
                      }
                      options={[
                        { label: "左对齐", value: "left" },
                        { label: "居中对齐", value: "center" },
                      ]}
                    />
                  </div>

                  {isHero ? (
                    <div>
                      <div className="design-studio-inline-row">
                        <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
                          暗角遮罩
                        </span>
                        <code>{Math.round((localStyle.overlayOpacity ?? 0.55) * 100)}%</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={0.25}
                        max={0.85}
                        step={0.05}
                        value={localStyle.overlayOpacity ?? 0.55}
                        onChange={(val) =>
                          updateBlockOverride(
                            selectedBlock.block_id,
                            selectedCanonicalKey,
                            (cur) => ({
                              ...cur,
                              localStyle: { ...cur.localStyle, overlayOpacity: val },
                            })
                          )
                        }
                      />
                    </div>
                  ) : null}
                </Space>
              ),
            },
          ]}
        />
      </Space>
    );
  };

  return (
    <div className={`design-studio-root ${stageFullscreen ? "is-stage-fullscreen" : ""}`}>
      {contextHolder}
      {modalContextHolder}

      {/* 顶部版本状态条：一眼区分线上正式版 / 未上线草稿 / 未保存修改 */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          padding: "9px 14px",
          borderRadius: 10,
          border: dirty
            ? "1px solid #fcd34d"
            : hasUnpublishedDraft
              ? "1px solid #93c5fd"
              : isLivePreview
                ? "1px solid #86efac"
                : "1px solid #e2e8f0",
          background: dirty
            ? "#fffbeb"
            : hasUnpublishedDraft
              ? "#eff6ff"
              : isLivePreview
                ? "#ecfdf5"
                : "#f8fafc",
        }}
      >
        <Space wrap size={8}>
          {dirty ? (
            <Tag color="warning" icon={<WarningOutlined />} style={{ marginInlineEnd: 0 }}>
              有未保存修改
            </Tag>
          ) : hasUnpublishedDraft ? (
            <Tag color="processing" icon={<CloudUploadOutlined />} style={{ marginInlineEnd: 0 }}>
              未上线草稿（线上仍为旧版）
            </Tag>
          ) : isLivePreview ? (
            <Tag color="success" icon={<CheckCircleOutlined />} style={{ marginInlineEnd: 0 }}>
              线上正式版
            </Tag>
          ) : (
            <Tag style={{ marginInlineEnd: 0 }}>尚未生成预览</Tag>
          )}

          {hasUnpublishedDraft && studio.candidate_run_id ? (
            <Tag color="blue" style={{ marginInlineEnd: 0 }}>
              草稿 {studio.candidate_run_id.slice(0, 8)}
            </Tag>
          ) : null}

          {liveVersionId ? (
            <Tag color="green" style={{ marginInlineEnd: 0 }}>
              线上版 {liveVersionId === "legacy" ? "历史版" : liveVersionId.slice(0, 8)}
            </Tag>
          ) : (
            <Tag style={{ marginInlineEnd: 0 }}>线上尚未发布</Tag>
          )}

          {hasUnpublishedDraft && activeCandidateRecord ? (
            <Tag
              color={
                activeCandidateRecord.stale
                  ? "warning"
                  : activeCandidateRecord.verified
                    ? "success"
                    : "default"
              }
              style={{ marginInlineEnd: 0 }}
            >
              {activeCandidateRecord.stale
                ? "资料已更新，需重新生成"
                : activeCandidateRecord.verified
                  ? "已通过复验，可发布"
                  : "待复验"}
            </Tag>
          ) : null}

          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {dirty
              ? "画布正实时预演您的草稿修改，点击「保存为预览草稿」生成草稿版本，不会直接改动线上站点。"
              : hasUnpublishedDraft
                ? liveVersionId
                  ? "当前画布为待发布草稿，线上访客看到的仍是旧版，确认无误后可一键复验并发布上线。"
                  : "当前画布为待发布草稿，站点尚未上线，确认无误后可一键复验并发布。"
                : isLivePreview
                  ? "当前画布与线上正式站一致（无未上线草稿），所有编辑均会先保存为隔离草稿。"
                  : "该站点暂无正式版或草稿预览，请先保存生成首个预览草稿。"}
          </Typography.Text>
        </Space>

        <Space wrap size={8}>
          {studio.can_manage && dirty ? (
            <Popconfirm
              title="放弃所有未保存的修改？"
              description="将还原为最近一次保存的设计状态，当前未保存调整将被清空。"
              okText="确认放弃"
              okButtonProps={{ danger: true }}
              cancelText="保留修改"
              onConfirm={handleDiscardDraft}
            >
              <Button size="small" danger icon={<CloseCircleOutlined />}>
                放弃修改
              </Button>
            </Popconfirm>
          ) : null}

          <Button
            size="small"
            icon={<PictureOutlined />}
            onClick={() => {
              setSlotMediaDrawerOpen(true);
              if (mediaPool.length === 0) void loadMediaPool();
            }}
          >
            素材槽位与局部重做
            {(() => {
              const reshootCount = (studio.slot_media ?? []).filter(
                (s) => s.action === "request-reshoot"
              ).length;
              return reshootCount > 0 ? ` (${reshootCount} 待补拍)` : "";
            })()}
          </Button>

          {studio.can_manage ? (
            <Button
              size="small"
              type={hasUnpublishedDraft && !dirty ? "primary" : "default"}
              icon={<RocketOutlined />}
              onClick={openReleaseDrawer}
            >
              发布与版本管理
            </Button>
          ) : (
            <Tag style={{ marginInlineEnd: 0 }}>只读预览模式</Tag>
          )}
        </Space>
      </div>

      <div className="design-studio-toolbar" data-expanded={fromWall ? toolsExpanded : undefined}>
        {fromWall && <div className="sf-wall-studio-tools">
          <span>{activePage?.route || activeRoute || "站点预览"}</span>
          <Button aria-expanded={toolsExpanded} onClick={() => setToolsExpanded(value => !value)}>
            {toolsExpanded ? "收起工具" : dirty ? "编辑与保存" : "展开编辑工具"}
          </Button>
        </div>}
        <Space wrap size={10}>
          <Select
            size="middle"
            style={{ width: 92 }}
            aria-label="站点语种"
            value={activeLocale}
            onChange={handleLocaleChange}
            options={studio.locales.map((l) => ({ value: l, label: l.toUpperCase() }))}
          />
          <Select
            size="middle"
            showSearch
            loading={routeLoading}
            optionFilterProp="label"
            style={{ width: 220 }}
            aria-label="页面路由选择"
            value={activePage?.route || activeRoute || undefined}
            onChange={handleRouteChange}
            options={localeRouteOptions}
          />
          <Segmented
            value={viewport}
            onChange={(val) => setViewport(val as "desktop" | "tablet" | "mobile")}
            options={[
              { label: "桌面", value: "desktop", icon: <DesktopOutlined /> },
              { label: "平板 768", value: "tablet", icon: <TabletOutlined /> },
              { label: "手机 390", value: "mobile", icon: <MobileOutlined /> },
            ]}
          />
          <Segmented
            value={previewMode}
            onChange={(val) => setPreviewMode(val as "inspect" | "interact")}
            options={[
              { label: "选区编辑", value: "inspect", icon: <AimOutlined /> },
              { label: "交互测试", value: "interact", icon: <InteractionOutlined /> },
            ]}
          />
          <Tooltip title="暂停首屏轮播与过渡动画，方便稳定点选单帧画面">
            <Button
              type={animationsPaused ? "primary" : "default"}
              ghost={animationsPaused}
              icon={animationsPaused ? <PlayCircleOutlined /> : <PauseCircleOutlined />}
              disabled={!hasPreview}
              onClick={toggleAnimationsPaused}
            >
              {animationsPaused ? "已暂停动画" : "暂停动画"}
            </Button>
          </Tooltip>
          {liveContrast ? (
            <Tooltip
              title={
                liveContrast.isDarkMood
                  ? `深色主题已结合暗底与浅色文字校核：主色对比度 ${liveContrast.primary}:1，强调色对比度 ${liveContrast.accent}:1`
                  : `主色对比度 ${liveContrast.primary}:1（需 ≥ 4.5:1），强调色对比度 ${liveContrast.accent}:1（需 ≥ 3.0:1）`
              }
            >
              <Tag
                icon={liveContrast.pass ? <CheckCircleOutlined /> : <WarningOutlined />}
                color={liveContrast.pass ? "success" : "error"}
                style={{ marginInlineEnd: 0 }}
              >
                配色对比度 {liveContrast.pass ? "合格" : "不足"} ({liveContrast.primary}:1)
              </Tag>
            </Tooltip>
          ) : null}
          {studio.score !== null ? (
            <Tag color={studio.score >= 85 ? "geekblue" : "warning"} style={{ marginInlineEnd: 0 }}>
              质量分 {studio.score}
            </Tag>
          ) : null}
        </Space>

        <Space wrap size={8}>
          {studio.can_manage ? (
            <>
              <Tooltip title="撤销本地草稿编辑">
                <Button
                  icon={<UndoOutlined />}
                  disabled={localUndoStack.length === 0}
                  onClick={handleLocalUndo}
                >
                  撤销
                </Button>
              </Tooltip>
              <Tooltip title="重做已撤销的本地草稿编辑">
                <Button
                  aria-label="重做本地草稿编辑"
                  icon={<RedoOutlined />}
                  disabled={localRedoStack.length === 0}
                  onClick={handleLocalRedo}
                />
              </Tooltip>
              <Tooltip title="一键轮换 3 套行业结构预设（高转化短节奏 / 采购参数优先 / B2B 旗舰标准）">
                <Button
                  className="sf-mod-btn-ai"
                  icon={<ThunderboltOutlined />}
                  onClick={handleAiSmartAssemble}
                >
                  AI 智能拼接
                </Button>
              </Tooltip>
            </>
          ) : null}
          <Tooltip title="查看并复制当前页面的 structure.json + design.json 蓝图协议">
            <Button icon={<CodeOutlined />} onClick={() => setExportModalOpen(true)}>
              导出蓝图 JSON
            </Button>
          </Tooltip>
          <Button
            icon={<ReloadOutlined />}
            disabled={!hasPreview}
            onClick={() => setIframeTick((t) => t + 1)}
          >
            刷新画布
          </Button>
          {studio.can_manage && activeUndoKind ? (
            <Popconfirm
              title={
                activeUndoKind === "studio"
                  ? "撤销上次设计台保存？"
                  : "撤销上次 AI 局部改版？"
              }
              description={
                activeUndoKind === "studio"
                  ? "将恢复到上一次保存前的样式与模块配置。"
                  : lastAppliedAiTurn?.reply
                    ? `将回退上次 AI 改动（${lastAppliedAiTurn.reply}）。`
                    : "将回退最近一次 AI 局部改版并恢复先前预览。"
              }
              okText="确认撤销"
              cancelText="取消"
              onConfirm={() =>
                void (activeUndoKind === "studio" ? handleUndo() : handleUndoAiOptimize())
              }
            >
              <Tooltip title="撤销上次保存 / AI 改版（刷新页面后仍可撤销）">
                <Button
                  icon={<RollbackOutlined />}
                  loading={activeUndoBusy}
                  disabled={dirty}
                >
                  {activeUndoKind === "studio" ? "撤销上次保存" : "撤销上次 AI 改版"}
                </Button>
              </Tooltip>
            </Popconfirm>
          ) : studio.can_manage ? (
            <Tooltip title="暂无可撤销的保存或 AI 改版记录">
              <Button icon={<RollbackOutlined />} disabled>
                撤销上次保存 / AI 改版
              </Button>
            </Tooltip>
          ) : null}
          {studio.can_manage ? (
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={saving}
              disabled={
                (!dirty && Boolean(studio.candidate_run_id)) ||
                (dirty && (overflow > 1 || !liveContrast?.pass))
              }
              onClick={() => void handleSaveDraft()}
            >
              保存为预览草稿
            </Button>
          ) : null}
        </Space>
      </div>

      {dirty && overflow > 1 ? (
        <Alert
          type="error"
          showIcon
          message={`当前视口横向溢出 ${overflow}px，请调整样式后保存`}
        />
      ) : null}
      {dirty && !liveContrast?.pass ? (
        <Alert
          type="error"
          showIcon
          message={
            liveContrast?.isDarkMood
              ? "暗色主题配色对比度不足：主色需相对白字或暗底达到 4.5:1，强调色需达到 3:1"
              : "配色对比度不足，主色需达到 4.5:1，强调色需达到 3:1"
          }
        />
      ) : null}

      {!studio.layout_editable ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 4 }}
          message="当前站点基于参考站授权蓝图构建：顶层区块顺序已锁定，仍可自由点选修改轮播单帧、页头与页脚横幅及单区块样式。"
        />
      ) : null}

      <div className="design-studio-grid">
        {/* 左栏：页面大纲 / + 模块积木库双 Tab 拼接面板 */}
        <Card
          size="small"
          className="design-studio-outline"
          title={
            <Space size={6}>
              <span>模块拼接工作栏</span>
              <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                {topLevelBlocks.length} 屏
              </Tag>
            </Space>
          }
          extra={
            studio.can_manage ? (
              <Button
                type="primary"
                size="small"
                icon={<PlusOutlined />}
                onClick={() =>
                  openModularPicker(
                    selectedBlock && selectedBlock.block_type !== "RfqInquiryFormBlock"
                      ? selectedBlock.block_type
                      : undefined,
                    selectedBlock
                      ? `插入到「${BLOCK_TYPE_LABELS[selectedBlock.block_type] ?? selectedBlock.block_type}」下方`
                      : "添加到当前页面"
                  )
                }
              >
                添模块
              </Button>
            ) : null
          }
        >
          <Tabs
            size="small"
            activeKey={leftPanelTab}
            onChange={(key) => setLeftPanelTab(key as "outline" | "library")}
            items={[
              {
                key: "outline",
                label: "页面大纲",
                children: (
                  <>
                    {/* 1) 页头与页脚横幅可折叠分组 */}
                    <div style={{ marginBottom: 12 }}>
                      <button
                        type="button"
                        onClick={() => setChromeSectionOpen((open) => !open)}
                        aria-expanded={chromeSectionOpen}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          width: "100%",
                          padding: "4px 2px",
                          border: 0,
                          background: "transparent",
                          cursor: "pointer",
                          fontSize: 12,
                          fontWeight: 600,
                          color: "#334155",
                        }}
                      >
                        <Space size={5}>
                          {chromeSectionOpen ? <CaretDownOutlined /> : <CaretRightOutlined />}
                          <AppstoreOutlined />
                          <span>页头与页脚横幅</span>
                        </Space>
                        <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                          {CHROME_OUTLINE_ITEMS.length} 项
                        </Typography.Text>
                      </button>

                      {chromeSectionOpen ? (
                        <div className="design-studio-block-list" style={{ marginTop: 6 }}>
                          {CHROME_OUTLINE_ITEMS.map((item) => {
                            const isSelected =
                              selectedTarget?.kind === "chrome" &&
                              selectedTarget.target_id === item.target_id;
                            const isDisabled =
                              (item.target_id === "chrome:utility-banner" &&
                                chromeOverrides.utilityBanner?.enabled === false) ||
                              (item.target_id === "chrome:footer-cta" &&
                                chromeOverrides.footerCta?.enabled === false);
                            const tone =
                              item.target_id === "chrome:utility-banner"
                                ? chromeOverrides.utilityBanner?.tone
                                : item.target_id === "chrome:footer-cta"
                                  ? chromeOverrides.footerCta?.tone
                                  : undefined;

                            return (
                              <div
                                key={item.target_id}
                                className={`design-studio-block-item ${isSelected ? "is-selected" : ""} ${isDisabled ? "is-hidden" : ""}`}
                                style={{ padding: "6px 8px" }}
                                onClick={() => {
                                  if (!activePage) return;
                                  selectAndHighlightTarget(
                                    buildChromeDescriptor(
                                      item.target_id,
                                      activePage.route,
                                      activePage.locale
                                    )
                                  );
                                  setInspectorTab("block");
                                }}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    if (!activePage) return;
                                    selectAndHighlightTarget(
                                      buildChromeDescriptor(
                                        item.target_id,
                                        activePage.route,
                                        activePage.locale
                                      )
                                    );
                                    setInspectorTab("block");
                                  }
                                }}
                              >
                                <div className="design-studio-block-meta">
                                  <Space size={5} wrap>
                                    <Tag color="gold" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                      页头/页脚
                                    </Tag>
                                    <strong style={{ fontSize: 12.5 }}>{item.label}</strong>
                                    {isDisabled ? (
                                      <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>已隐藏</Tag>
                                    ) : null}
                                    {tone ? (
                                      <Tag color="geekblue" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                        {TONE_LABELS[tone] ?? tone}
                                      </Tag>
                                    ) : null}
                                  </Space>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>

                    {/* 2) 自定义扩展区块 */}
                    {customBlocks.filter((c) => c.pageType === activePage?.page_type).length > 0 ? (
                      <div style={{ marginBottom: 10 }}>
                        <div className="design-studio-field-label">自定义插入的扩展区块 / 容器</div>
                        <Space direction="vertical" size={6} style={{ width: "100%" }}>
                          {customBlocks
                            .filter((c) => c.pageType === activePage?.page_type)
                            .map((item) => (
                              <div key={item.id} className="design-studio-block-item">
                                <div className="design-studio-block-meta">
                                  <Space size={4} wrap>
                                    <strong>
                                      {BLOCK_TYPE_LABELS[item.blockType] ?? item.blockType}
                                    </strong>
                                    <Tag color="purple" className="design-studio-custom-badge">
                                      自定义
                                    </Tag>
                                    <Tooltip title={`自定义区块标识：${item.id}`}>
                                      <Tag
                                        style={{
                                          marginInlineEnd: 0,
                                          fontSize: 10,
                                          color: "#64748b",
                                          cursor: "help",
                                        }}
                                      >
                                        技术标识
                                      </Tag>
                                    </Tooltip>
                                  </Space>
                                </div>
                                {studio.can_manage ? (
                                  <Button
                                    type="text"
                                    danger
                                    size="small"
                                    aria-label="移除自定义区块"
                                    icon={<DeleteOutlined />}
                                    onClick={() => handleRemoveCustomBlock(item.id)}
                                  />
                                ) : null}
                              </div>
                            ))}
                        </Space>
                      </div>
                    ) : null}

                    {/* 3) 页面区块层级树（支持拖拽排序、上移/下移、显隐、删除与任意位置插槽） */}
                    <div className="design-studio-field-label">
                      当前页模块（
                      {activePage
                        ? PAGE_TYPE_LABELS[activePage.page_type] ?? activePage.page_type
                        : "当前页"}
                      ）· 支持拖拽排序
                    </div>
                    <div className="design-studio-block-list">
                      {topLevelBlocks.map((block, idx) => renderOutlineBlockNode(block, idx, true))}
                    </div>
                  </>
                ),
              },
              {
                key: "library",
                label: "+ 模块积木库",
                children: (
                  <div>
                    <Typography.Paragraph
                      type="secondary"
                      style={{ fontSize: 11.5, margin: "0 0 8px" }}
                    >
                      点击任意模块卡片即可直接拼接到当前选中模块下方，自动绑定已核验企业事实源。
                    </Typography.Paragraph>
                    {MODULAR_CATEGORY_ORDER.map((cat) => {
                      const catItems = mergedLibraryItems.filter((item) => item.category === cat);
                      if (catItems.length === 0) return null;
                      return (
                        <div key={cat}>
                          <div className="sf-mod-lib-group-title">{cat}</div>
                          <div className="sf-mod-lib-list">
                            {catItems.map((item) => {
                              const disabled = !studio.can_manage || !item.available;
                              return (
                                <button
                                  key={item.blockType}
                                  type="button"
                                  disabled={disabled}
                                  className={`sf-mod-lib-card ${disabled ? "is-disabled" : ""}`}
                                  onClick={() =>
                                    handleAddLibraryBlock(
                                      item.blockType,
                                      item,
                                      selectedBlock &&
                                        selectedBlock.block_type !== "RfqInquiryFormBlock"
                                        ? selectedBlock.block_type
                                        : undefined
                                    )
                                  }
                                >
                                  <BlockWireframeThumb
                                    blockType={item.blockType}
                                    wireframeKind={item.wireframeKind}
                                  />
                                  <div style={{ minWidth: 0 }}>
                                    <div className="sf-mod-lib-card-title">
                                      <span>{item.label}</span>
                                      {!item.available ? (
                                        <Tag
                                          color="warning"
                                          style={{
                                            marginInlineEnd: 0,
                                            fontSize: 10,
                                            lineHeight: "15px",
                                          }}
                                        >
                                          待补档案
                                        </Tag>
                                      ) : null}
                                    </div>
                                    <div className="sf-mod-lib-card-desc">{item.description}</div>
                                    {!item.available && item.reason ? (
                                      <div className="sf-mod-lib-card-reason">{item.reason}</div>
                                    ) : null}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ),
              },
            ]}
          />
        </Card>

        {/* 中栏：双视口双模式缩放预览画布 */}
        <Card
          size="small"
          className="design-studio-canvas-card"
          title={
            <Space size={8} wrap>
              <span>实时预览画布</span>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {previewMode === "interact"
                  ? "交互测试模式：链接、轮播、手风琴与筛选器可真实点击"
                  : "选区编辑模式：点选任意区块、轮播单帧或页头页脚横幅，↑/↓ 切换层级，右键选上级"}
              </Typography.Text>
            </Space>
          }
          extra={
            <Space size={6} wrap>
              <Tooltip title={`当前缩放比例 ${zoomPercent}%`}>
                <Segmented
                  size="small"
                  value={stageZoom}
                  onChange={(val) => setStageZoom(val as "fit" | "75" | "100")}
                  options={[
                    { label: "自适应", value: "fit" },
                    { label: "75%", value: "75" },
                    { label: "100%", value: "100" },
                  ]}
                />
              </Tooltip>
              <Tooltip title={stageFullscreen ? "退出全屏画布 (Esc)" : "全屏展开画布"}>
                <Button
                  size="small"
                  aria-label={stageFullscreen ? "退出全屏画布" : "全屏展开画布"}
                  icon={stageFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                  onClick={() => setStageFullscreen((prev) => !prev)}
                />
              </Tooltip>
              <Tooltip title="在新标签页打开完整前台预览（无设计台选区框）">
                <Button
                  size="small"
                  icon={<ExportOutlined />}
                  href={openPreviewUrl || undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  disabled={!openPreviewUrl}
                >
                  新标签
                </Button>
              </Tooltip>
              {hasUnpublishedDraft && studio.candidate_run_id ? (
                <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
                  待发布草稿 · {studio.candidate_run_id.slice(0, 8)}
                </Tag>
              ) : isLivePreview ? (
                <Tag color="green" style={{ marginInlineEnd: 0 }}>
                  线上正式版
                </Tag>
              ) : (
                <Tag style={{ marginInlineEnd: 0 }}>尚未生成预览</Tag>
              )}
            </Space>
          }
        >
          <div
            ref={stageRef}
            className={`design-studio-stage is-${viewport} is-zoom-${stageZoom} is-mode-${previewMode}`}
          >
            {!hasPreview ? (
              <Empty
                description="该站点尚未发布正式版本，且当前暂无待发布草稿预览"
                style={{ padding: "48px 16px" }}
              >
                <Space wrap>
                  {studio.can_manage ? (
                    <Button
                      type="primary"
                      icon={<SaveOutlined />}
                      loading={saving}
                      onClick={() => void handleSaveDraft()}
                    >
                      生成首个预览草稿
                    </Button>
                  ) : null}
                  {onNavigate ? (
                    <Button
                      onClick={() =>
                        confirmIfDirty(
                          "切换到企业资料页将放弃当前未保存的样式修改，是否继续？",
                          () => onNavigate("profile")
                        )
                      }
                    >
                      前往企业资料查看状态
                    </Button>
                  ) : null}
                </Space>
              </Empty>
            ) : iframeSrc ? (
              <div
                className="design-studio-stage-scaler"
                style={{ width: scaledWidth, height: scaledHeight }}
              >
                <iframe
                  ref={iframeRef}
                  onLoad={() => setFrameReady((value) => value + 1)}
                  style={{
                    width: frameWidth,
                    height: frameHeight,
                    transform: `scale(${effectiveScale})`,
                  }}
                  key={iframeSrc}
                  src={iframeSrc}
                  title="SiteForge Visual Design Preview"
                  className="design-studio-iframe"
                />
              </div>
            ) : (
              <Empty description="当前语种暂无可预览页面" />
            )}
          </div>
        </Card>

        {/* 右栏：选中目标面包屑 + 多语种作用域 + 分层属性面板 + AI 硬作用域改版 */}
        <Card size="small" className="design-studio-inspector" title="样式与属性检查器">
          {/* 选中目标面包屑条 */}
          {selectedTarget ? (
            <div
              style={{
                padding: "6px 8px",
                marginBottom: 10,
                borderRadius: 6,
                background: "#f8fafc",
                border: "1px solid #dbeafe",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 4,
                  fontSize: 12,
                }}
              >
                <Tag color="blue" style={{ marginInlineEnd: 2, fontSize: 10 }}>
                  {KIND_LABELS[selectedTarget.kind]}
                </Tag>
                {(selectedAncestors.length > 0 ? selectedAncestors : [selectedTarget]).map(
                  (crumb, idx, arr) => {
                    const isCurrent = crumb.target_id === selectedTarget.target_id;
                    return (
                      <React.Fragment key={crumb.target_id}>
                        {idx > 0 ? (
                          <span style={{ color: "#94a3b8", userSelect: "none" }}>›</span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => selectAndHighlightTarget(crumb)}
                          style={{
                            border: 0,
                            padding: "1px 4px",
                            borderRadius: 4,
                            background: isCurrent ? "#dbeafe" : "transparent",
                            color: isCurrent ? "#1d4ed8" : "#475569",
                            fontWeight: isCurrent ? 600 : 400,
                            fontSize: 12,
                            cursor: "pointer",
                          }}
                        >
                          {crumb.slot_name ? `[${SLOT_LABELS[crumb.slot_name] ?? crumb.slot_name}] ` : ""}
                          {crumb.label}
                        </button>
                      </React.Fragment>
                    );
                  }
                )}
              </div>
            </div>
          ) : null}

          <Tabs
            size="small"
            activeKey={inspectorTab}
            onChange={setInspectorTab}
            items={[
              {
                key: "block",
                label: "选中目标",
                children: selectedTarget ? (
                  <Space direction="vertical" size={14} style={{ width: "100%" }}>
                    {/* 多语种作用域切换（作用于手工保存与 AI 选区局部改版） */}
                    {studio.locales.length > 1 ? (
                      <div>
                        <div className="design-studio-inline-row" style={{ marginBottom: 4 }}>
                          <Space size={4}>
                            <GlobalOutlined style={{ color: "#64748b", fontSize: 12 }} />
                            <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
                              修改生效语种范围
                            </span>
                          </Space>
                          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                            {localeScope === "all-locales"
                              ? "样式/图片同步全语言"
                              : `仅 ${effectiveLocale.toUpperCase()}`}
                          </Typography.Text>
                        </div>
                        <Segmented
                          block
                          size="small"
                          disabled={!studio.can_manage}
                          value={localeScope}
                          onChange={(val) => setLocaleScope(val as LocaleEditScope)}
                          options={[
                            {
                              label: `仅当前语言 (${effectiveLocale.toUpperCase()})`,
                              value: "current-locale",
                            },
                            { label: "同步全语言", value: "all-locales" },
                          ]}
                        />
                      </div>
                    ) : null}

                    {selectedTarget.kind === "chrome"
                      ? renderChromeInspector()
                      : selectedTarget.kind === "subitem"
                        ? renderSubitemInspector()
                        : renderBlockInspector()}

                    {renderScopedAiCard()}
                  </Space>
                ) : (
                  <Empty description="请在左侧大纲或画布中选中模块、Banner 或通栏" />
                ),
              },
              {
                key: "global",
                label: "全局风格",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <div>
                      <div className="design-studio-field-label">一键行业视觉预设</div>
                      <div
                        className="design-studio-preset-grid"
                        role="group"
                        aria-label="行业美学预设色卡"
                      >
                        {studio.presets.map((preset) => {
                          const isActive =
                            tokens.primaryColor.toUpperCase() ===
                              preset.tokens.primaryColor.toUpperCase() &&
                            tokens.accentColor.toUpperCase() ===
                              preset.tokens.accentColor.toUpperCase() &&
                            (tokens.surfaceMood ?? "clean-white") ===
                              (preset.tokens.surfaceMood ?? "clean-white");
                          const moodKey = preset.tokens.surfaceMood ?? "clean-white";
                          const industryLabel =
                            INDUSTRY_LABELS[preset.industry as IndustryKind] ?? preset.industry;
                          return (
                            <Tooltip key={preset.id} title={preset.label} mouseEnterDelay={0.35}>
                              <button
                                type="button"
                                disabled={!studio.can_manage}
                                aria-pressed={isActive}
                                className={`design-studio-preset-card ${isActive ? "is-active" : ""}`}
                                onClick={() => applyPreset(preset.id)}
                              >
                                <div className="design-studio-preset-swatches" aria-hidden="true">
                                  <span style={{ background: preset.tokens.primaryColor }} />
                                  <span style={{ background: preset.tokens.accentColor }} />
                                  <span style={{ background: preset.tokens.surfaceColor }} />
                                </div>
                                <div className="design-studio-preset-name">
                                  {presetShortTitle(preset.label)}
                                </div>
                                <div className="design-studio-preset-tags">
                                  <span>{industryLabel}</span>
                                  <span>{MOOD_LABELS[moodKey]}</span>
                                  <span>
                                    {VARIANT_LABELS[preset.tokens.heroVariant] ??
                                      preset.tokens.heroVariant}
                                  </span>
                                </div>
                              </button>
                            </Tooltip>
                          );
                        })}
                      </div>
                    </div>

                    <div className="design-studio-color-grid">
                      {(
                        [
                          ["primaryColor", "主色"],
                          ["accentColor", "强调色"],
                          ["surfaceColor", "表面色"],
                          ["textColor", "文字色"],
                        ] as const
                      ).map(([field, label]) => (
                        <label key={field} className="design-studio-color-field">
                          <span>{label}</span>
                          <div className="design-studio-color-input">
                            <input
                              type="color"
                              disabled={!studio.can_manage}
                              value={
                                /^#[0-9a-f]{6}$/i.test(tokens[field]) ? tokens[field] : "#0F172A"
                              }
                              onChange={(e) => patchToken(field, e.target.value.toUpperCase())}
                            />
                            <code>{tokens[field]}</code>
                          </div>
                        </label>
                      ))}
                    </div>

                    <div>
                      <div className="design-studio-inline-row" style={{ marginBottom: 6 }}>
                        <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
                          顶部导航结构
                        </span>
                        {studio.can_manage && tokens.headerLayout !== undefined ? (
                          <Button
                            type="link"
                            size="small"
                            style={{ padding: 0, height: "auto", fontSize: 11.5 }}
                            onClick={() => patchToken("headerLayout", undefined)}
                          >
                            恢复自动
                          </Button>
                        ) : null}
                      </div>
                      <div
                        className="design-studio-shell-grid"
                        role="group"
                        aria-label="顶部导航结构选择"
                      >
                        {HEADER_SHELL_CARDS.map((item) => {
                          const isActive =
                            (tokens.headerLayout ?? "utility-industrial") === item.value;
                          return (
                            <button
                              key={item.value}
                              type="button"
                              disabled={!studio.can_manage}
                              aria-pressed={isActive}
                              className={`design-studio-shell-card ${isActive ? "is-active" : ""}`}
                              onClick={() => patchToken("headerLayout", item.value)}
                            >
                              <div className="design-studio-wireframe" aria-hidden="true">
                                {item.value === "utility-industrial" ? (
                                  <>
                                    <span className="design-studio-wf-bar is-dark" />
                                    <div className="design-studio-wf-row">
                                      <span className="design-studio-wf-bar" style={{ width: "24%" }} />
                                      <span className="design-studio-wf-bar" style={{ width: "40%" }} />
                                      <span
                                        className="design-studio-wf-bar is-accent"
                                        style={{ width: "20%" }}
                                      />
                                    </div>
                                  </>
                                ) : item.value === "clean-floating" ? (
                                  <div className="design-studio-wf-row">
                                    <span className="design-studio-wf-bar" style={{ width: "20%" }} />
                                    <span
                                      className="design-studio-wf-bar"
                                      style={{ width: "44%", borderRadius: 99 }}
                                    />
                                    <span
                                      className="design-studio-wf-bar is-accent"
                                      style={{ width: "18%", borderRadius: 99 }}
                                    />
                                  </div>
                                ) : item.value === "centered-editorial" ? (
                                  <div className="design-studio-wf-row">
                                    <span className="design-studio-wf-bar" style={{ width: "26%" }} />
                                    <span
                                      className="design-studio-wf-bar is-dark"
                                      style={{ width: "26%" }}
                                    />
                                    <span className="design-studio-wf-bar" style={{ width: "26%" }} />
                                  </div>
                                ) : (
                                  <div className="design-studio-wf-row">
                                    <span
                                      className="design-studio-wf-bar is-dark"
                                      style={{ width: "18%" }}
                                    />
                                    <span className="design-studio-wf-bar" style={{ width: "42%" }} />
                                    <span
                                      className="design-studio-wf-bar is-accent"
                                      style={{ width: "22%", marginInlineStart: "auto" }}
                                    />
                                  </div>
                                )}
                              </div>
                              <span className="design-studio-shell-label">{item.label}</span>
                              <span className="design-studio-shell-desc">{item.desc}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="design-studio-inline-row" style={{ marginBottom: 6 }}>
                        <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
                          页脚结构
                        </span>
                        {studio.can_manage && tokens.footerLayout !== undefined ? (
                          <Button
                            type="link"
                            size="small"
                            style={{ padding: 0, height: "auto", fontSize: 11.5 }}
                            onClick={() => patchToken("footerLayout", undefined)}
                          >
                            恢复自动
                          </Button>
                        ) : null}
                      </div>
                      <div
                        className="design-studio-shell-grid"
                        role="group"
                        aria-label="页脚结构选择"
                      >
                        {FOOTER_SHELL_CARDS.map((item) => {
                          const isActive =
                            (tokens.footerLayout ?? "compact-3col") === item.value;
                          return (
                            <button
                              key={item.value}
                              type="button"
                              disabled={!studio.can_manage}
                              aria-pressed={isActive}
                              className={`design-studio-shell-card ${isActive ? "is-active" : ""}`}
                              onClick={() => patchToken("footerLayout", item.value)}
                            >
                              <div className="design-studio-wireframe" aria-hidden="true">
                                {item.value === "enterprise-4col" ? (
                                  <div className="design-studio-wf-cols is-4">
                                    <span />
                                    <span />
                                    <span />
                                    <span />
                                  </div>
                                ) : item.value === "cta-banded" ? (
                                  <>
                                    <span className="design-studio-wf-bar is-accent" />
                                    <div className="design-studio-wf-cols is-3">
                                      <span />
                                      <span />
                                      <span />
                                    </div>
                                  </>
                                ) : item.value === "minimal-editorial" ? (
                                  <>
                                    <div className="design-studio-wf-row">
                                      <span
                                        className="design-studio-wf-bar is-dark"
                                        style={{ width: "34%" }}
                                      />
                                      <span className="design-studio-wf-bar" style={{ width: "52%" }} />
                                    </div>
                                    <span
                                      className="design-studio-wf-bar"
                                      style={{ width: "100%", blockSize: 2 }}
                                    />
                                  </>
                                ) : (
                                  <div className="design-studio-wf-cols is-3">
                                    <span />
                                    <span />
                                    <span />
                                  </div>
                                )}
                              </div>
                              <span className="design-studio-shell-label">{item.label}</span>
                              <span className="design-studio-shell-desc">{item.desc}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="design-studio-field-label">首屏轮播</div>
                      <Segmented
                        block
                        disabled={!studio.can_manage}
                        value={
                          tokens.heroCarousel === true
                            ? "on"
                            : tokens.heroCarousel === false
                              ? "off"
                              : "auto"
                        }
                        onChange={(val) =>
                          patchToken(
                            "heroCarousel",
                            val === "on" ? true : val === "off" ? false : undefined
                          )
                        }
                        options={[
                          { label: "按首屏自动", value: "auto" },
                          { label: "强制轮播", value: "on" },
                          { label: "固定结构首屏", value: "off" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">页面骨架</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.storefrontSkeleton ?? AUTO_TOKEN_SENTINEL}
                        onChange={(val) =>
                          patchToken(
                            "storefrontSkeleton",
                            val === AUTO_TOKEN_SENTINEL ? undefined : (val as StorefrontSkeleton)
                          )
                        }
                        options={[
                          { value: AUTO_TOKEN_SENTINEL, label: "按行业自动匹配" },
                          ...SKELETON_OPTIONS,
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">整站排版风格</div>
                      <Segmented
                        block
                        disabled={!studio.can_manage}
                        value={tokens.storefrontLayout ?? "standard"}
                        onChange={(val) =>
                          patchToken("storefrontLayout", val as DesignTokens["storefrontLayout"])
                        }
                        options={[
                          { label: "标准多区块", value: "standard" },
                          { label: "杂志图册风", value: "editorial" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">字体搭配</div>
                      <Space direction="vertical" size={8} style={{ width: "100%" }}>
                        <Select
                          style={{ width: "100%" }}
                          disabled={!studio.can_manage}
                          placeholder="快速应用精选字体搭配..."
                          value={activeFontPairingId}
                          onChange={applyFontPairing}
                          options={CURATED_FONT_PAIRINGS.map((pair) => ({
                            value: pair.id,
                            label: pair.label,
                          }))}
                        />
                        <div className="design-studio-font-row">
                          <label className="design-studio-font-cell">
                            <span>标题字体</span>
                            <Select
                              size="small"
                              style={{ width: "100%" }}
                              disabled={!studio.can_manage}
                              value={tokens.headingFont}
                              onChange={(val) => patchToken("headingFont", val)}
                              options={headingFontOptions}
                            />
                          </label>
                          <label className="design-studio-font-cell">
                            <span>正文字体</span>
                            <Select
                              size="small"
                              style={{ width: "100%" }}
                              disabled={!studio.can_manage}
                              value={tokens.bodyFont}
                              onChange={(val) => patchToken("bodyFont", val)}
                              options={bodyFontOptions}
                            />
                          </label>
                        </div>
                      </Space>
                    </div>

                    <div>
                      <div className="design-studio-field-label">整体明暗风格</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.surfaceMood ?? AUTO_TOKEN_SENTINEL}
                        onChange={(val) =>
                          patchToken(
                            "surfaceMood",
                            val === AUTO_TOKEN_SENTINEL ? undefined : (val as SurfaceMood)
                          )
                        }
                        options={[
                          { value: AUTO_TOKEN_SENTINEL, label: "按预设自动" },
                          { value: "clean-white", label: "纯白清爽" },
                          { value: "warm-editorial", label: "暖调画册" },
                          { value: "industrial-grid", label: "精密网格" },
                          { value: "dark-tech", label: "深色科技" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">首屏版式</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.heroVariant}
                        onChange={(val) => patchToken("heroVariant", val)}
                        options={[
                          { value: "split", label: "左右分栏" },
                          { value: "centered", label: "居中构图" },
                          { value: "banner", label: "渐变通栏" },
                          { value: "editorial-fullbleed", label: "全幅画册深底" },
                          { value: "bento-showcase", label: "拼盘网格" },
                          { value: "industrial-spec", label: "工业规格总览" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">文字排版风格</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.typographyMood ?? "modern-sans"}
                        onChange={(val) => patchToken("typographyMood", val)}
                        options={[
                          { value: "modern-sans", label: "现代无衬线" },
                          { value: "editorial-serif", label: "优雅衬线编辑部" },
                          { value: "technical-mono", label: "工程等宽数字" },
                          { value: "geometric-bold", label: "几何粗黑大字" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">版面疏密程度</div>
                      <Segmented
                        block
                        disabled={!studio.can_manage}
                        value={tokens.density ?? "balanced"}
                        onChange={(val) => patchToken("density", val as DesignTokens["density"])}
                        options={[
                          { label: "大留白", value: "airy" },
                          { label: "标准", value: "balanced" },
                          { label: "紧凑", value: "compact" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">区块明暗交替</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.sectionRhythm ?? "alternating-tint"}
                        onChange={(val) => patchToken("sectionRhythm", val)}
                        options={[
                          { value: "uniform", label: "统一底色" },
                          { value: "alternating-tint", label: "交替浅底" },
                          { value: "high-contrast-bands", label: "高对比深色节奏带" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">按钮样式</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.buttonStyle ?? "solid"}
                        onChange={(val) => patchToken("buttonStyle", val)}
                        options={[
                          { value: "solid", label: "实心标准" },
                          { value: "pill", label: "全胶囊圆弧" },
                          { value: "outline-mono", label: "等宽线框" },
                          { value: "underline-editorial", label: "编辑部底线" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">图片边框样式</div>
                      <Segmented
                        block
                        disabled={!studio.can_manage}
                        value={tokens.mediaFrame ?? "edge-to-edge"}
                        onChange={(val) =>
                          patchToken("mediaFrame", val as DesignTokens["mediaFrame"])
                        }
                        options={[
                          { label: "满出血", value: "edge-to-edge" },
                          { label: "画框", value: "framed-border" },
                          { label: "棚拍", value: "studio-cutout" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">顶栏 / 卡片 / 圆角</div>
                      <Space direction="vertical" size={8} style={{ width: "100%" }}>
                        <Segmented
                          block
                          disabled={!studio.can_manage}
                          value={tokens.headerStyle}
                          onChange={(val) =>
                            patchToken("headerStyle", val as DesignTokens["headerStyle"])
                          }
                          options={[
                            { label: "浅顶栏", value: "light" },
                            { label: "深顶栏", value: "dark" },
                            { label: "品牌顶栏", value: "brand" },
                          ]}
                        />
                        <Segmented
                          block
                          disabled={!studio.can_manage}
                          value={tokens.cardStyle}
                          onChange={(val) =>
                            patchToken("cardStyle", val as DesignTokens["cardStyle"])
                          }
                          options={[
                            { label: "描边卡", value: "bordered" },
                            { label: "阴影浮起", value: "elevated" },
                            { label: "平铺无框", value: "flat" },
                          ]}
                        />
                        <Segmented
                          block
                          disabled={!studio.can_manage}
                          value={tokens.radius}
                          onChange={(val) => patchToken("radius", val as DesignTokens["radius"])}
                          options={[
                            { label: "直角", value: "sharp" },
                            { label: "小圆角", value: "soft" },
                            { label: "大圆角", value: "round" },
                          ]}
                        />
                      </Space>
                    </div>
                  </Space>
                ),
              },
              {
                key: "overrides",
                label: "精细尺寸",
                children: (
                  <Space direction="vertical" size={14} style={{ width: "100%" }}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      以下尺寸微调会同步生效于预览草稿、线上正式站与独立部署包，数值已限定在安全范围内。
                    </Typography.Text>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>容器最大宽度</span>
                        <code>{overrides.containerMaxPx ?? 1200}px</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={960}
                        max={1440}
                        step={20}
                        value={overrides.containerMaxPx ?? 1200}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, containerMaxPx: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>区块上下间距</span>
                        <code>{overrides.sectionPyPx ?? 64}px</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={32}
                        max={120}
                        step={4}
                        value={overrides.sectionPyPx ?? 64}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, sectionPyPx: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>卡片圆角覆写</span>
                        <code>{overrides.cardRadiusPx ?? 12}px</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={0}
                        max={32}
                        step={2}
                        value={overrides.cardRadiusPx ?? 12}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, cardRadiusPx: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>标题字号比例</span>
                        <code>{(overrides.headingScale ?? 1).toFixed(2)}×</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={0.85}
                        max={1.3}
                        step={0.05}
                        value={overrides.headingScale ?? 1}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, headingScale: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>标题字距</span>
                        <code>{(overrides.headingLetterSpacingEm ?? -0.02).toFixed(2)}em</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={-0.06}
                        max={0.12}
                        step={0.01}
                        value={overrides.headingLetterSpacingEm ?? -0.02}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, headingLetterSpacingEm: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>卡片边框粗细</span>
                        <code>{overrides.borderWidthPx ?? 1}px</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={0}
                        max={3}
                        step={1}
                        value={overrides.borderWidthPx ?? 1}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, borderWidthPx: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    {studio.can_manage ? (
                      <Button
                        block
                        onClick={() => {
                          setOverrides({});
                          setDirty(true);
                        }}
                      >
                        清空全部变量覆写
                      </Button>
                    ) : null}
                  </Space>
                ),
              },
            ]}
          />
        </Card>
      </div>

      {/* 已核验 /media/* 图库选择器模态框 */}
      <Modal
        title={`已核验实拍图库（${mediaPickerTarget?.label ?? "当前选区"}）`}
        open={Boolean(mediaPickerTarget)}
        onCancel={() => setMediaPickerTarget(null)}
        footer={null}
        width={760}
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            所有候选图片均来自本租户工作区已核验的 <code>/media/*</code> 资产池，严格禁止外部图链与虚构配图。
          </Typography.Text>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <Segmented
              size="small"
              value={mediaRoleFilter}
              onChange={(val) => setMediaRoleFilter(String(val))}
              options={[
                { label: `全部 (${mediaPool.length})`, value: "all" },
                { label: "首屏", value: "hero" },
                { label: "工厂", value: "factory" },
                { label: "产品", value: "product" },
                { label: "素材", value: "raw" },
              ]}
            />
            <Space size={6}>
              <Input.Search
                size="small"
                allowClear
                placeholder="按标签、SKU 或文件名筛选"
                style={{ width: 210 }}
                value={mediaSearch}
                onChange={(e) => setMediaSearch(e.target.value)}
              />
              <Button
                size="small"
                icon={<ReloadOutlined />}
                loading={mediaLoading}
                onClick={() => void loadMediaPool(true)}
              >
                刷新
              </Button>
            </Space>
          </div>

          {mediaLoading && mediaPool.length === 0 ? (
            <Skeleton active paragraph={{ rows: 4 }} />
          ) : filteredMediaPool.length === 0 ? (
            <Empty description="当前筛选条件下暂无已核验实拍图片" />
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(168px, 1fr))",
                gap: 10,
                maxHeight: 420,
                overflowY: "auto",
                padding: 2,
              }}
            >
              {filteredMediaPool.map((asset) => {
                const isSelectedAsset =
                  mediaPickerTarget?.kind === "slide"
                    ? currentSlideOverride?.imagePath === asset.path
                    : currentBlockOverride.heroImagePath === asset.path;

                return (
                  <button
                    key={asset.path}
                    type="button"
                    disabled={!studio.can_manage}
                    onClick={() => handlePickVerifiedMedia(asset)}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      padding: 8,
                      borderRadius: 8,
                      textAlign: "start",
                      border: isSelectedAsset ? "2px solid #2563eb" : "1px solid #e2e8f0",
                      background: isSelectedAsset ? "#eff6ff" : "#ffffff",
                      cursor: studio.can_manage ? "pointer" : "default",
                    }}
                  >
                    <img
                      src={asset.preview_url}
                      alt={asset.label}
                      loading="lazy"
                      style={{
                        width: "100%",
                        height: 98,
                        objectFit: "cover",
                        borderRadius: 5,
                        background: "#f1f5f9",
                      }}
                    />
                    <Typography.Text strong ellipsis style={{ fontSize: 12, width: "100%" }}>
                      {asset.label}
                    </Typography.Text>
                    <Space size={4} wrap>
                      <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>
                        {MEDIA_ROLE_LABELS[asset.source_role]}
                      </Tag>
                      {asset.width > 0 && asset.height > 0 ? (
                        <Tag color="default" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                          {asset.width}×{asset.height}
                        </Tag>
                      ) : null}
                      {asset.related_sku ? (
                        <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                          {asset.related_sku}
                        </Tag>
                      ) : null}
                    </Space>
                    <Typography.Text type="secondary" ellipsis style={{ fontSize: 10.5, width: "100%" }}>
                      {asset.path}
                    </Typography.Text>
                  </button>
                );
              })}
            </div>
          )}
        </Space>
      </Modal>

      {/* 带微型线框缩略图的「选择模块插入」可视化画廊弹窗 */}
      <ModularPickerModal
        open={libraryOpen}
        onClose={() => {
          setLibraryOpen(false);
          setPickerInsertAfter(undefined);
          setPickerInsertHint(undefined);
        }}
        onSelect={(blockType, item) => handleAddLibraryBlock(blockType, item)}
        items={mergedLibraryItems}
        existingBlockTypes={topLevelBlocks.map((b) => b.block_type)}
        title={`选择要拼接的页面模块（${activePage ? PAGE_TYPE_LABELS[activePage.page_type] ?? activePage.page_type : "首页"}）`}
        insertHint={pickerInsertHint}
      />

      {/* 导出与复制蓝图协议（structure.json + design.json）弹窗 */}
      <BlueprintExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        slug={slug}
        payload={blueprintExportPayload}
      />

      {/* 素材槽位与局部重做抽屉：原图 vs 派生图对照、单槽位锁定/解锁、单槽位局部重做与一键导出补拍清单 */}
      <Drawer
        title={
          <Space size={8}>
            <PictureOutlined />
            <span>素材槽位与局部重做</span>
          </Space>
        }
        open={slotMediaDrawerOpen}
        onClose={() => setSlotMediaDrawerOpen(false)}
        width={640}
        extra={
          <Space size={6}>
            <Button
              size="small"
              icon={<DownloadOutlined />}
              loading={reshootExporting === "markdown"}
              onClick={async () => {
                setReshootExporting("markdown");
                try {
                  const res = await requestAdmin<{
                    filename: string;
                    content: string;
                    total: number;
                  }>(`/api/admin/sites/${encodeURIComponent(slug)}/design-studio`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "export-reshoot-checklist",
                      format: "markdown",
                    }),
                  });
                  const blob = new Blob([res.content], { type: "text/markdown;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = res.filename;
                  a.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                  messageApi.success(`已导出补拍清单（${res.total} 项）`);
                } catch (err) {
                  messageApi.error(
                    err instanceof Error ? err.message : "导出补拍清单失败"
                  );
                } finally {
                  setReshootExporting("");
                }
              }}
            >
              导出补拍清单 (.md)
            </Button>
            <Button
              size="small"
              icon={<DownloadOutlined />}
              loading={reshootExporting === "json"}
              onClick={async () => {
                setReshootExporting("json");
                try {
                  const res = await requestAdmin<{
                    filename: string;
                    content: string;
                    total: number;
                  }>(`/api/admin/sites/${encodeURIComponent(slug)}/design-studio`, {
                    method: "POST",
                    body: JSON.stringify({
                      action: "export-reshoot-checklist",
                      format: "json",
                    }),
                  });
                  const blob = new Blob([res.content], {
                    type: "application/json;charset=utf-8",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = res.filename;
                  a.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                  messageApi.success(`已导出 JSON 补拍清单（${res.total} 项）`);
                } catch (err) {
                  messageApi.error(
                    err instanceof Error ? err.message : "导出 JSON 补拍清单失败"
                  );
                } finally {
                  setReshootExporting("");
                }
              }}
            >
              JSON
            </Button>
          </Space>
        }
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            支持对比原图与桌面/移动派生变体、锁定槽位防止重建覆盖，以及仅重做单个素材槽位（其余页面保持完全不变）。
          </Typography.Text>

          <Segmented
            size="small"
            value={slotMediaFilter}
            onChange={(v) => setSlotMediaFilter(v as "all" | "reshoot" | "locked")}
            options={[
              { label: `全部槽位 (${(studio.slot_media ?? []).length})`, value: "all" },
              {
                label: `需补拍 (${(studio.slot_media ?? []).filter((s) => s.action === "request-reshoot").length})`,
                value: "reshoot",
              },
              {
                label: `已锁定 (${(studio.slot_media ?? []).filter((s) => s.locked).length})`,
                value: "locked",
              },
            ]}
          />

          {(() => {
            const list: DesignStudioSlotMediaItem[] = (studio.slot_media ?? []).filter((item) => {
              if (slotMediaFilter === "reshoot") return item.action === "request-reshoot";
              if (slotMediaFilter === "locked") return item.locked;
              return true;
            });
            if (list.length === 0) {
              return (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="当前筛选条件下暂无素材槽位"
                />
              );
            }
            const previewUrlOf = (src?: string) => {
              if (!src) return undefined;
              if (src.startsWith("/media/") && studio.preview_ref) {
                return `/api/admin/sites/${encodeURIComponent(slug)}/media?path=${encodeURIComponent(src)}&preview_ref=${encodeURIComponent(studio.preview_ref)}`;
              }
              return src;
            };
            return (
              <Space direction="vertical" size={10} style={{ width: "100%" }}>
                {list.map((slotItem) => {
                  const busy = slotActionBusyKey === slotItem.slot_key;
                  const chosenAsset =
                    slotReworkAssetMap[slotItem.slot_key] ?? slotItem.original_src ?? "";
                  const chosenFallback =
                    slotReworkFallbackMap[slotItem.slot_key] ?? slotItem.layout_fallback ?? "";

                  return (
                    <Card
                      key={slotItem.slot_key}
                      size="small"
                      title={
                        <Space size={6} wrap>
                          <Typography.Text strong style={{ fontSize: 12.5 }}>
                            {slotItem.route} · {slotItem.slot}
                          </Typography.Text>
                          <Tag
                            color={
                              slotItem.action === "request-reshoot"
                                ? "error"
                                : slotItem.action === "derive"
                                  ? "blue"
                                  : "default"
                            }
                            style={{ marginInlineEnd: 0, fontSize: 11 }}
                          >
                            {slotItem.action}
                          </Tag>
                          <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>
                            {slotItem.provenance}
                          </Tag>
                          {slotItem.layout_fallback ? (
                            <Tag color="warning" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                              回退：{slotItem.layout_fallback}
                            </Tag>
                          ) : null}
                        </Space>
                      }
                      extra={
                        <Space size={6}>
                          <Tooltip
                            title={
                              slotItem.locked
                                ? "已锁定：重建或重做不会覆盖此槽位"
                                : "未锁定：允许重建或单槽位重做"
                            }
                          >
                            <Switch
                              size="small"
                              checked={slotItem.locked}
                              disabled={!studio.can_manage || busy}
                              checkedChildren={<LockOutlined />}
                              onChange={async (checked) => {
                                setSlotActionBusyKey(slotItem.slot_key);
                                try {
                                  const res = await requestAdmin<{ state: DesignStudioState }>(
                                    `/api/admin/sites/${encodeURIComponent(slug)}/design-studio`,
                                    {
                                      method: "POST",
                                      body: JSON.stringify({
                                        action: "lock-slot",
                                        slot_key: slotItem.slot_key,
                                        locked: checked,
                                      }),
                                    }
                                  );
                                  setStudio(res.state);
                                  messageApi.success(checked ? "已锁定该素材槽位" : "已解锁该素材槽位");
                                } catch (err) {
                                  messageApi.error(
                                    err instanceof Error ? err.message : "切换槽位锁定失败"
                                  );
                                } finally {
                                  setSlotActionBusyKey("");
                                }
                              }}
                            />
                          </Tooltip>
                        </Space>
                      }
                    >
                      <Space direction="vertical" size={8} style={{ width: "100%" }}>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                            gap: 8,
                          }}
                        >
                          <div style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: 6 }}>
                            <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>
                              原图 ({slotItem.original_width ?? 0}×{slotItem.original_height ?? 0})
                            </div>
                            {slotItem.original_src ? (
                              <img
                                src={previewUrlOf(slotItem.original_src)}
                                alt="原图"
                                style={{
                                  width: "100%",
                                  height: 72,
                                  objectFit: "cover",
                                  borderRadius: 4,
                                  background: "#f8fafc",
                                }}
                              />
                            ) : (
                              <div style={{ fontSize: 11, color: "#94a3b8", padding: "22px 0", textAlign: "center" }}>
                                暂无原图
                              </div>
                            )}
                          </div>
                          <div style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: 6 }}>
                            <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>
                              桌面派生 ({slotItem.desktop ? `${slotItem.desktop.width}×${slotItem.desktop.height}` : "—"})
                            </div>
                            {slotItem.desktop ? (
                              <img
                                src={previewUrlOf(slotItem.desktop.src)}
                                alt="桌面派生图"
                                style={{
                                  width: "100%",
                                  height: 72,
                                  objectFit: "cover",
                                  borderRadius: 4,
                                  background: "#f8fafc",
                                }}
                              />
                            ) : (
                              <div style={{ fontSize: 11, color: "#94a3b8", padding: "22px 0", textAlign: "center" }}>
                                未派生
                              </div>
                            )}
                          </div>
                          <div style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: 6 }}>
                            <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>
                              移动派生 ({slotItem.mobile ? `${slotItem.mobile.width}×${slotItem.mobile.height}` : "—"})
                            </div>
                            {slotItem.mobile ? (
                              <img
                                src={previewUrlOf(slotItem.mobile.src)}
                                alt="移动派生图"
                                style={{
                                  width: "100%",
                                  height: 72,
                                  objectFit: "cover",
                                  borderRadius: 4,
                                  background: "#f8fafc",
                                }}
                              />
                            ) : (
                              <div style={{ fontSize: 11, color: "#94a3b8", padding: "22px 0", textAlign: "center" }}>
                                未派生
                              </div>
                            )}
                          </div>
                        </div>

                        {slotItem.reshoot_spec ? (
                          <Alert
                            type="warning"
                            showIcon
                            message={`待补拍要求：${slotItem.reshoot_spec.sku ? `SKU ${slotItem.reshoot_spec.sku} · ` : ""}${slotItem.reshoot_spec.angle} · 最低 ${slotItem.reshoot_spec.min_width}×${slotItem.reshoot_spec.min_height}`}
                          />
                        ) : null}

                        {studio.can_manage ? (
                          <div
                            style={{
                              display: "flex",
                              gap: 8,
                              flexWrap: "wrap",
                              alignItems: "center",
                            }}
                          >
                            <Select
                              size="small"
                              allowClear
                              placeholder="选择已核验实拍图（可选）"
                              style={{ flex: 1, minWidth: 180 }}
                              disabled={slotItem.locked || busy}
                              value={chosenAsset || undefined}
                              onChange={(val) =>
                                setSlotReworkAssetMap((prev) => ({
                                  ...prev,
                                  [slotItem.slot_key]: val ?? "",
                                }))
                              }
                              options={mediaPool.map((m) => ({
                                value: m.path,
                                label: `${m.label} (${m.path})`,
                              }))}
                            />
                            <Select
                              size="small"
                              allowClear
                              placeholder="构图回退"
                              style={{ width: 110 }}
                              disabled={slotItem.locked || busy}
                              value={chosenFallback || undefined}
                              onChange={(val) =>
                                setSlotReworkFallbackMap((prev) => ({
                                  ...prev,
                                  [slotItem.slot_key]: (val as "fit" | "stack" | undefined) ?? "",
                                }))
                              }
                              options={[
                                { value: "fit", label: "完整适配 fit" },
                                { value: "stack", label: "上下堆叠 stack" },
                              ]}
                            />
                            <Button
                              size="small"
                              type="primary"
                              ghost
                              icon={<ReloadOutlined />}
                              loading={busy}
                              disabled={slotItem.locked}
                              onClick={async () => {
                                setSlotActionBusyKey(slotItem.slot_key);
                                try {
                                  const payload: {
                                    action: "rework-slot";
                                    slot_key: string;
                                    source_asset_path?: string;
                                    layout_fallback?: "fit" | "stack";
                                  } = {
                                    action: "rework-slot",
                                    slot_key: slotItem.slot_key,
                                    ...(chosenAsset ? { source_asset_path: chosenAsset } : {}),
                                    ...(chosenFallback
                                      ? { layout_fallback: chosenFallback as "fit" | "stack" }
                                      : {}),
                                  };
                                  const res = await requestAdmin<{
                                    state: DesignStudioState;
                                    untouched_pages_count: number;
                                  }>(`/api/admin/sites/${encodeURIComponent(slug)}/design-studio`, {
                                    method: "POST",
                                    body: JSON.stringify(payload),
                                  });
                                  setStudio(res.state);
                                  setIframeTick((t) => t + 1);
                                  messageApi.success(
                                    `单槽位局部重做完成（其余 ${res.untouched_pages_count} 个页面保持不变）`
                                  );
                                } catch (err) {
                                  messageApi.error(
                                    err instanceof Error ? err.message : "单槽位局部重做失败"
                                  );
                                } finally {
                                  setSlotActionBusyKey("");
                                }
                              }}
                            >
                              局部重做
                            </Button>
                          </div>
                        ) : null}
                      </Space>
                    </Card>
                  );
                })}
              </Space>
            );
          })()}
        </Space>
      </Drawer>

      {/* 发布与版本管理抽屉（仅管理员可用：一键复验、发布上线、多版本回滚与独立部署包导出） */}
      {studio.can_manage ? (
        <Drawer
          title={
            <Space size={8}>
              <RocketOutlined />
              <span>发布与版本管理</span>
            </Space>
          }
          open={releaseDrawerOpen}
          onClose={() => setReleaseDrawerOpen(false)}
          width={540}
          extra={
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={versionsLoading}
              onClick={() => void refreshReleaseContext(true)}
            >
              刷新版本
            </Button>
          }
        >
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            {dirty ? (
              <Alert
                type="warning"
                showIcon
                message="您当前还有未保存的页面修改"
                description="未保存修改尚未写入待发布草稿。如需把本次改动一起发布上线，请先关闭此抽屉并点击「保存为预览草稿」。"
              />
            ) : null}

            {versions?.active ? (
              <Alert
                type="info"
                showIcon
                message={`站点当前有后台任务运行中（${versions.active.stage}）`}
                description="请等待该构建任务完成后再执行复验、发布或回滚操作。"
              />
            ) : null}

            {/* 1) 当前待发布草稿与一键复验 / 发布上线 */}
            <Card size="small" title="当前草稿复验与发布上线">
              {versionsLoading && !versions ? (
                <Skeleton active paragraph={{ rows: 3 }} />
              ) : !versions || versions.history.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无待发布草稿记录，请先保存设计台修改生成草稿。"
                />
              ) : (
                <Space direction="vertical" size={12} style={{ width: "100%" }}>
                  <div>
                    <div className="design-studio-field-label">选择要核验或发布的草稿版本</div>
                    <Select
                      style={{ width: "100%" }}
                      aria-label="选择草稿版本"
                      value={selectedCandidateRecord?.run_id}
                      onChange={setSelectedReleaseCandidateId}
                      options={versions.history.map((row) => {
                        const stateMeta = BUILD_STATE_LABELS[row.state];
                        const isLiveRow = row.run_id === versions.live;
                        return {
                          value: row.run_id,
                          label: [
                            formatDateTimeSafe(row.started_at),
                            row.run_id.slice(0, 8),
                            isLiveRow ? "当前线上版" : stateMeta.label,
                            row.score !== undefined ? `${row.score} 分` : "",
                            row.stale ? "资料已更新" : "",
                          ]
                            .filter(Boolean)
                            .join(" · "),
                        };
                      })}
                    />
                  </div>

                  {selectedCandidateRecord ? (
                    <>
                      <Space wrap size={6}>
                        <Tag
                          color={
                            selectedCandidateRecord.run_id === versions.live
                              ? "green"
                              : BUILD_STATE_LABELS[selectedCandidateRecord.state].color
                          }
                          style={{ marginInlineEnd: 0 }}
                        >
                          {selectedCandidateRecord.run_id === versions.live
                            ? "当前线上正式版"
                            : BUILD_STATE_LABELS[selectedCandidateRecord.state].label}
                        </Tag>
                        <Tag
                          color={
                            selectedCandidateRecord.verified
                              ? "success"
                              : selectedCandidateRecord.verified_at
                                ? "error"
                                : "default"
                          }
                          style={{ marginInlineEnd: 0 }}
                        >
                          {selectedCandidateRecord.verified
                            ? "浏览器复验已通过"
                            : selectedCandidateRecord.verified_at
                              ? "浏览器复验未通过"
                              : "尚未执行复验"}
                        </Tag>
                        {selectedCandidateRecord.score !== undefined ? (
                          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                            质量分 {selectedCandidateRecord.score}
                          </Tag>
                        ) : null}
                        {typeof selectedCandidateRecord.blockers === "number" ? (
                          <Tag
                            color={selectedCandidateRecord.blockers > 0 ? "warning" : "default"}
                            style={{ marginInlineEnd: 0 }}
                          >
                            待处理问题 {selectedCandidateRecord.blockers} 项
                          </Tag>
                        ) : null}
                      </Space>

                      {selectedCandidateRecord.stale ? (
                        <Alert
                          type="warning"
                          showIcon
                          message="该版本生成后企业资料已发生变更，需重新生成或完整重建后再发布。"
                        />
                      ) : null}
                      {selectedCandidateRecord.error ? (
                        <Alert type="error" showIcon message={selectedCandidateRecord.error} />
                      ) : null}

                      {inspectionLoading ? (
                        <Skeleton active paragraph={{ rows: 2 }} title={false} />
                      ) : candidateInspection?.verification ? (
                        <div
                          style={{
                            padding: "8px 10px",
                            borderRadius: 6,
                            background: "#f8fafc",
                            border: "1px solid #e2e8f0",
                            fontSize: 12,
                          }}
                        >
                          <div style={{ marginBottom: 6 }}>
                            已核查页面 {candidateInspection.verification.checked}/
                            {candidateInspection.verification.expected} · 产品页{" "}
                            {candidateInspection.verification.products} · 链接{" "}
                            {candidateInspection.verification.anchors} · 图片{" "}
                            {candidateInspection.verification.images}
                          </div>
                          <Space wrap size={4}>
                            {candidateInspection.verification.views.map((view) => (
                              <Tag
                                key={`${view.locale}-${view.width}`}
                                color={view.passed ? "success" : "error"}
                                style={{ marginInlineEnd: 0, fontSize: 11 }}
                              >
                                {view.locale.toUpperCase()} {view.width}px{" "}
                                {view.passed ? "通过" : "未通过"}
                              </Tag>
                            ))}
                          </Space>
                          {candidateInspection.verification.errors > 0 ? (
                            <Alert
                              type="warning"
                              showIcon
                              style={{ marginTop: 8 }}
                              message={`复验发现 ${candidateInspection.verification.errors} 项异常`}
                              description={
                                candidateInspection.verification.affected.join("、") ||
                                "请查看构建详情后修复。"
                              }
                            />
                          ) : null}
                        </div>
                      ) : null}

                      <Space wrap size={8}>
                        <Button
                          icon={<SafetyCertificateOutlined />}
                          loading={releaseBusy === "verify"}
                          disabled={
                            Boolean(releaseBusy) ||
                            Boolean(versions.active) ||
                            Boolean(selectedCandidateRecord.stale) ||
                            !UUID_RE.test(selectedCandidateRecord.run_id)
                          }
                          onClick={() => void handleVerifyCandidate(selectedCandidateRecord.run_id)}
                        >
                          一键复验
                        </Button>

                        <Tooltip
                          title={
                            selectedCandidateRecord.run_id === versions.live
                              ? "该版本已是当前线上正式版"
                              : selectedCandidateRecord.stale
                                ? "资料已更新，请重新生成后再发布"
                                : !selectedCandidateRecord.verified
                                  ? "请先点击「一键复验」通过浏览器验收后再发布上线"
                                  : selectedCandidateRecord.state !== "deliverable"
                                    ? "该版本存在阻断问题，暂不可发布"
                                    : undefined
                          }
                        >
                          <Popconfirm
                            title="确认将此草稿发布为线上正式版？"
                            description={`正式站点将立即切换至版本 ${selectedCandidateRecord.run_id.slice(0, 8)}，历史正式版仍会保留可供随时回滚。`}
                            okText="确认发布上线"
                            cancelText="取消"
                            disabled={
                              Boolean(releaseBusy) ||
                              Boolean(versions.active) ||
                              Boolean(selectedCandidateRecord.stale) ||
                              selectedCandidateRecord.state !== "deliverable" ||
                              !selectedCandidateRecord.verified ||
                              versions.live === selectedCandidateRecord.run_id ||
                              !UUID_RE.test(selectedCandidateRecord.run_id)
                            }
                            onConfirm={() =>
                              void handlePublishCandidate(selectedCandidateRecord.run_id)
                            }
                          >
                            <Button
                              type="primary"
                              icon={<CloudUploadOutlined />}
                              loading={releaseBusy === "publish"}
                              disabled={
                                Boolean(releaseBusy) ||
                                Boolean(versions.active) ||
                                Boolean(selectedCandidateRecord.stale) ||
                                selectedCandidateRecord.state !== "deliverable" ||
                                !selectedCandidateRecord.verified ||
                                versions.live === selectedCandidateRecord.run_id ||
                                !UUID_RE.test(selectedCandidateRecord.run_id)
                              }
                            >
                              一键发布上线
                            </Button>
                          </Popconfirm>
                        </Tooltip>
                      </Space>
                    </>
                  ) : null}
                </Space>
              )}
            </Card>

            {/* 2) 近期已发布正式版本与多版本一键回滚 */}
            <Card
              size="small"
              title={
                <Space size={6}>
                  <HistoryOutlined />
                  <span>近期正式版本与一键回滚</span>
                </Space>
              }
            >
              {recentReleaseList.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="暂无可回滚的历史正式版本记录"
                />
              ) : (
                <Space direction="vertical" size={8} style={{ width: "100%" }}>
                  {recentReleaseList.map((release) => {
                    const isCurrentLive = release.id === versions?.live;
                    const canRollback =
                      !isCurrentLive &&
                      UUID_RE.test(release.id) &&
                      !releaseBusy &&
                      !versions?.active;

                    return (
                      <div
                        key={release.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          padding: "8px 10px",
                          borderRadius: 8,
                          border: isCurrentLive ? "1px solid #86efac" : "1px solid #e2e8f0",
                          background: isCurrentLive ? "#f0fdf4" : "#ffffff",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <Space size={6} wrap>
                            <Typography.Text strong>
                              版本 {release.id.slice(0, 8)}
                            </Typography.Text>
                            {isCurrentLive ? (
                              <Tag color="success" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                                当前线上
                              </Tag>
                            ) : null}
                            {release.legacy ? (
                              <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>历史迁移版</Tag>
                            ) : null}
                          </Space>
                          <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
                            发布时间：{formatDateTimeSafe(release.published_at)}
                          </div>
                        </div>

                        {!isCurrentLive && UUID_RE.test(release.id) ? (
                          <Popconfirm
                            title="确认回滚至该历史正式版？"
                            description={`线上正式站将立即切回版本 ${release.id.slice(0, 8)}，企业档案与草稿记录不受影响。`}
                            okText="确认回滚"
                            okButtonProps={{ danger: true }}
                            cancelText="取消"
                            disabled={!canRollback}
                            onConfirm={() => void handleRollbackRelease(release)}
                          >
                            <Button
                              size="small"
                              icon={<RollbackOutlined />}
                              loading={releaseBusy === "rollback"}
                              disabled={!canRollback}
                            >
                              回滚至此版本
                            </Button>
                          </Popconfirm>
                        ) : null}
                      </div>
                    );
                  })}
                </Space>
              )}
            </Card>

            {/* 3) 独立部署包导出 (.zip) */}
            <Card size="small" title="独立部署包导出">
              <Space direction="vertical" size={10} style={{ width: "100%" }}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  将当前已通过验收并发布的线上正式版打包为独立 Next.js + Docker 部署压缩包（.zip），即使后续在设计台保存了未上线草稿也不影响正式版导出。
                </Typography.Text>
                <Space wrap size={8}>
                  <Button
                    type="primary"
                    ghost
                    icon={<DownloadOutlined />}
                    loading={ejectDownloading}
                    disabled={!hasExportableRelease || Boolean(releaseBusy)}
                    onClick={() => void handleDownloadEjectZip()}
                  >
                    导出独立部署包 (.zip)
                  </Button>
                  {!hasExportableRelease ? (
                    <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                      需先完成一次正式版复验并发布后才可导出
                    </Typography.Text>
                  ) : null}
                </Space>
              </Space>
            </Card>

            {onNavigate ? (
              <>
                <Divider style={{ margin: "4px 0" }} />
                <Button
                  block
                  onClick={() =>
                    confirmIfDirty(
                      "离开设计台前往企业资料页将放弃未保存的样式修改，是否继续？",
                      () => {
                        setReleaseDrawerOpen(false);
                        onNavigate("profile");
                      }
                    )
                  }
                >
                  前往企业资料页查看完整构建记录
                </Button>
              </>
            ) : null}
          </Space>
        </Drawer>
      ) : null}
    </div>
  );
}
