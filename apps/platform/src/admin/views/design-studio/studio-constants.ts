/**
 * @file 可视化设计台共享类型契约、中文标签字典与壳体/字体/预设常量目录。
 */
import type {
  BlockContentOverride,
  BlockPresentation,
  BuildHistoryItem,
  ChromeOverrides,
  CustomBlockPlacement,
  DesignStudioState,
  DesignTokens,
  FooterLayout,
  HeaderLayout,
  LocaleEditScope,
  PageType,
  ScopedOptimizeDiffItem,
  SiteMediaAssetItem,
  StorefrontSkeleton,
  StudioTargetDescriptor,
  StudioTargetKind,
  ThemeOverrides,
} from "@siteforge/contracts";
import { FOOTER_LAYOUT_LABELS, HEADER_LAYOUT_LABELS } from "../ReferenceStylePreview";

/** 跨模块跳转附加参数契约（与控制台壳体和产品/资料视图保持一致）。 */
export type AdminNavigateOptions = {
  siteSlug?: string;
  route?: string;
  focusProductSku?: string;
};

/** 可视化设计台主视图组件入参。 */
export interface DesignStudioViewProps {
  slug: string;
  fromWall?: boolean;
  initialRoute?: string;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSiteChanged?: () => void;
}

/** 已核验图库选图目标上下文。 */
export interface MediaPickerTarget {
  kind: "block" | "slide";
  blockId: string;
  canonicalKey: string;
  slideKey?: string;
  label: string;
}

/** 最近一次选区级 AI 改版字段 Diff 展示态。 */
export interface LastAiDiffState {
  status: string;
  reply: string;
  warning?: string;
  target: StudioTargetDescriptor;
  localeScope: LocaleEditScope;
  diff: ScopedOptimizeDiffItem[];
}

/** 设计台多步版本历史条目摘要（与服务端 `design-studio-revisions.json` 对齐）。 */
export interface StudioRevisionItem {
  id: string;
  index: number;
  created_at: string;
  actor: string;
  action: "baseline" | "save" | "undo" | "redo" | "restore";
  summary: string;
  run_id: string | null;
  revision_hash: string;
  layers: Array<"design" | "structure">;
  is_current: boolean;
  on_active_branch: boolean;
}

/** 设计台多步撤销/重做版本栈汇总。 */
export interface StudioRevisionHistory {
  cursor: number;
  total: number;
  can_undo: boolean;
  can_redo: boolean;
  entries: StudioRevisionItem[];
}

/** 附带多步版本栈元信息的设计台前端状态扩展。 */
export interface ExtendedDesignStudioState extends DesignStudioState {
  can_redo?: boolean;
  revision_history?: StudioRevisionHistory;
}

/** 服务端支持通过显式 null 清除并恢复“自动/默认策略”的可选设计令牌键。 */
export const NULLABLE_OPTIONAL_TOKEN_KEYS = [
  "heroCarousel",
  "headerLayout",
  "footerLayout",
  "storefrontSkeleton",
  "surfaceMood",
] as const;

export type NullableOptionalTokenKey = (typeof NULLABLE_OPTIONAL_TOKEN_KEYS)[number];

/** 客户端本地撤销/重做快照结构。 */
export interface LocalDraftSnapshot {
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

/** 原地媒体图片上传响应结构。 */
export interface UploadedMediaResult {
  site_slug: string;
  asset: SiteMediaAssetItem;
  derived_webp_path?: string;
  derived_webp_url?: string;
  items: SiteMediaAssetItem[];
  total: number;
}

export const SAFE_INTERNAL_HREF_RE = /^(?:\/[A-Za-z0-9/_?#=&%-]*|#[A-Za-z0-9_-]+)$/;
export const VERIFIED_MEDIA_PATH_RE = /^\/media\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const AUTO_TOKEN_SENTINEL = "__auto__";
export const LIGHT_CANVAS = "#FFFFFF";
export const DARK_TECH_CANVAS = "#0B1120";

export const TONE_LABELS: Record<string, string> = {
  default: "默认底色",
  tinted: "浅底色",
  dark: "深主色",
  brand: "品牌色",
  deep: "深墨色",
  primary: "品牌主色",
  surface: "浅灰底",
};

export const BUILD_STATE_LABELS: Record<
  BuildHistoryItem["state"],
  { label: string; color: string }
> = {
  running: { label: "生成中", color: "processing" },
  failed: { label: "生成失败", color: "error" },
  cancelled: { label: "已取消", color: "default" },
  paused: { label: "已暂停", color: "warning" },
  stale: { label: "资料已更新", color: "warning" },
  blocked: { label: "待处理", color: "warning" },
  deliverable: { label: "可发布", color: "success" },
};

export const BLOCK_LOCALIZED_FIELDS = [
  "eyebrow",
  "badge",
  "headline",
  "subheadline",
  "primaryCtaLabel",
  "secondaryCtaLabel",
] as const;

export const BLOCK_SCALAR_FIELDS = [
  "primaryCtaHref",
  "secondaryCtaHref",
  "heroImagePath",
  "showMetrics",
  "showSpotlight",
  "carouselMode",
  "carouselIntervalMs",
  "splitRatio",
] as const;

export const LOCAL_STYLE_FIELDS = [
  "paddingScale",
  "maxWidth",
  "align",
  "overlayOpacity",
] as const;

export const SLIDE_LOCALIZED_FIELDS = [
  "eyebrow",
  "headline",
  "subheadline",
  "ctaLabel",
  "secondaryCtaLabel",
] as const;

export const SLIDE_SCALAR_FIELDS = [
  "hidden",
  "order",
  "ctaHref",
  "secondaryCtaHref",
  "imagePath",
] as const;

export const PAGE_TYPE_LABELS: Record<PageType, string> = {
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

export const BLOCK_TYPE_LABELS: Record<string, string> = {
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

export const KIND_LABELS: Record<StudioTargetKind, string> = {
  chrome: "页头/页脚",
  block: "区块",
  subitem: "单帧",
};

export const SLOT_LABELS: Record<string, string> = {
  left: "左栏",
  right: "右栏",
  cells: "单元格",
};

export const MEDIA_ROLE_LABELS: Record<SiteMediaAssetItem["source_role"], string> = {
  hero: "首屏主图",
  factory: "工厂实景",
  product: "产品实拍",
  raw: "原始核验图",
};

export const CHROME_OUTLINE_ITEMS: ReadonlyArray<{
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

export const VARIANT_LABELS: Record<string, string> = {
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

export const HEADER_SHELL_CARDS: ReadonlyArray<{
  value: HeaderLayout;
  label: string;
  desc: string;
}> = [
  {
    value: "utility-industrial",
    label: HEADER_LAYOUT_LABELS["utility-industrial"],
    desc: "顶部联络+社媒条 + 导航栏",
  },
  {
    value: "clean-floating",
    label: HEADER_LAYOUT_LABELS["clean-floating"],
    desc: "单层通透留白 + 居中胶囊导航",
  },
  {
    value: "centered-editorial",
    label: HEADER_LAYOUT_LABELS["centered-editorial"],
    desc: "品牌字标居中 + 左右对称导航",
  },
  {
    value: "split-enterprise",
    label: HEADER_LAYOUT_LABELS["split-enterprise"],
    desc: "左置品牌与导航 + 右直联电话",
  },
];

export const FOOTER_SHELL_CARDS: ReadonlyArray<{
  value: FooterLayout;
  label: string;
  desc: string;
}> = [
  {
    value: "enterprise-4col",
    label: FOOTER_LAYOUT_LABELS["enterprise-4col"],
    desc: "品牌 + 产品系列 + 导航 + 联系",
  },
  {
    value: "cta-banded",
    label: FOOTER_LAYOUT_LABELS["cta-banded"],
    desc: "顶部高亮询盘横幅 + 三栏页脚",
  },
  {
    value: "minimal-editorial",
    label: FOOTER_LAYOUT_LABELS["minimal-editorial"],
    desc: "大字品牌 + 水平导航极简单行",
  },
  {
    value: "compact-3col",
    label: FOOTER_LAYOUT_LABELS["compact-3col"],
    desc: "标准三栏企业基础页脚",
  },
];

export interface FontPairingOption {
  id: string;
  label: string;
  headingFont: string;
  bodyFont: string;
}

export const CURATED_FONT_PAIRINGS: readonly FontPairingOption[] = [
  {
    id: "space-inter",
    label: "Space Grotesk + Inter（工业精密）",
    headingFont: "Space Grotesk",
    bodyFont: "Inter",
  },
  {
    id: "jakarta-inter",
    label: "Plus Jakarta Sans + Inter（现代几何）",
    headingFont: "Plus Jakarta Sans",
    bodyFont: "Inter",
  },
  {
    id: "playfair-source",
    label: "Playfair Display + Source Sans 3（画册衬线）",
    headingFont: "Playfair Display",
    bodyFont: "Source Sans 3",
  },
  {
    id: "merriweather-inter",
    label: "Merriweather + Inter（权威编辑）",
    headingFont: "Merriweather",
    bodyFont: "Inter",
  },
  {
    id: "space-ibm",
    label: "Space Grotesk + IBM Plex Sans（工程参数）",
    headingFont: "Space Grotesk",
    bodyFont: "IBM Plex Sans",
  },
  {
    id: "sora-inter",
    label: "Sora + Inter（深色科技）",
    headingFont: "Sora",
    bodyFont: "Inter",
  },
  {
    id: "dm-inter",
    label: "DM Sans + Inter（极简制造）",
    headingFont: "DM Sans",
    bodyFont: "Inter",
  },
  {
    id: "geist-inter",
    label: "Geist + Inter（现代 SaaS）",
    headingFont: "Geist",
    bodyFont: "Inter",
  },
];

export const CURATED_HEADING_FONTS = [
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

export const CURATED_BODY_FONTS = [
  "Inter",
  "IBM Plex Sans",
  "Source Sans 3",
  "DM Sans",
  "Plus Jakarta Sans",
  "Geist",
] as const;

export const SKELETON_OPTIONS: Array<{ value: StorefrontSkeleton; label: string }> = [
  { value: "standard", label: "标准通用骨架" },
  { value: "industrial-precision", label: "精密工业规格" },
  { value: "brand-catalogue", label: "品牌画册目录" },
  { value: "conversion-landing", label: "高转化落地页" },
  { value: "editorial", label: "编辑部图册" },
];

export const MEDIA_PICKER_BLOCK_TYPES = new Set([
  "HeroMetricsBlock",
  "MediaStoryBlock",
  "FactoryProofGalleryBlock",
]);
