import type { BlockPresentation } from "@siteforge/contracts";

/** 可视化模块积木库的中文业务分类。 */
export type ModularBlockCategory =
  | "首屏与引导"
  | "信任与背书"
  | "产品与转化"
  | "内容与 GEO"
  | "布局容器";

/** 微型 CSS 线框缩略图渲染标识。 */
export type ModularWireframeKind =
  | "hero-split"
  | "brand-logos"
  | "feature-highlights"
  | "category-matrix"
  | "product-grid"
  | "spec-table"
  | "comparison-matrix"
  | "factory-proof"
  | "process-timeline"
  | "case-studies"
  | "resource-downloads"
  | "testimonials"
  | "media-story"
  | "split-layout"
  | "bento-grid"
  | "topic-index"
  | "article-list"
  | "faq-accordion"
  | "rfq-form";

/** 单个版式变体的展示元数据。 */
export interface ModularVariantOption {
  id: string;
  label: string;
}

/** 模块插入时的默认视觉呈现参数。 */
export interface ModularDefaultPresentation {
  variant?: string;
  tone?: BlockPresentation["tone"];
  density?: "compact" | "balanced" | "airy";
  columns?: BlockPresentation["columns"];
  mediaRatio?: BlockPresentation["mediaRatio"];
}

/** 共享模块积木目录单条元数据。 */
export interface ModularBlockMeta {
  blockType: string;
  label: string;
  category: ModularBlockCategory;
  wireframeKind: ModularWireframeKind;
  description: string;
  required?: boolean;
  variants: ModularVariantOption[];
  defaultPresentation: ModularDefaultPresentation;
}

/** 「选择模块插入」弹窗与积木库统一消费的条目结构。 */
export interface ModularPickerItem {
  blockType: string;
  label: string;
  category: ModularBlockCategory;
  wireframeKind: ModularWireframeKind | string;
  description: string;
  available: boolean;
  reason?: string;
  required?: boolean;
  canInsertCustom?: boolean;
  alreadyAdded?: boolean;
  variants: ModularVariantOption[];
  defaultPresentation: ModularDefaultPresentation;
}

/** AI 智能拼接行业结构预设。 */
export interface AiAssemblyPreset {
  id: "high-conversion-short" | "spec-first" | "b2b-flagship";
  label: string;
  badge: string;
  description: string;
  sections: string[];
  hiddenBlocks: string[];
  blockVariants: Record<string, BlockPresentation>;
  density: "compact" | "balanced" | "airy";
}

/** 兼容新旧服务端 library_blocks 条目的输入形态。 */
export interface BackendLibraryBlockLike {
  block_type: string;
  label?: string;
  category?: string;
  description?: string;
  available?: boolean;
  reason?: string;
  required?: boolean;
  can_insert_custom?: boolean;
  wireframe_kind?: string;
  variants?: ReadonlyArray<{ id: string; label: string }>;
  default_presentation?: {
    variant?: string;
    tone?: string;
    density?: string;
    columns?: string | number;
    mediaRatio?: string;
  };
}

export const MODULAR_CATEGORY_ORDER: readonly ModularBlockCategory[] = [
  "首屏与引导",
  "信任与背书",
  "产品与转化",
  "内容与 GEO",
  "布局容器",
];

export const REQUIRED_MODULAR_BLOCK_TYPES: readonly string[] = [
  "HeroMetricsBlock",
  "RfqInquiryFormBlock",
];

export const MODULAR_VARIANT_LABELS: Record<string, string> = {
  split: "左右分栏",
  centered: "居中构图",
  banner: "主色渐变通栏",
  "editorial-fullbleed": "全幅画册深底",
  "bento-showcase": "拼盘网格首屏",
  "industrial-spec": "工业规格总览",
  "industry-pathway": "行业场景分流首屏",
  "inline-rfq": "首屏嵌入式快速询价",
  "asymmetric-proof": "非对称主图与浮动背书",
  "catalog-search": "SKU 与参数直搜型",
  "oem-dual-track": "OEM/ODM 双轨分流型",
  "video-factory-tour": "云探厂视频沉浸型",
  "tabbed-category": "交互分类切屏型",
  "lookbook-editorial": "B2B 品牌画册热点型",
  "product-demo-split": "产品即演示交互型",
  "carousel-fullbleed": "全屏多图轮播 Banner",
  "carousel-thumbs": "缩略图导航轮播 Banner",
  "carousel-split-product": "左文右产品轮播 Banner",
  "carousel-tradeshow-promo": "外贸展会与新品双帧轮播",
  "split-video-carousel": "视频与实拍混合轮播",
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
  "magazine-grid": "杂志卡片网格",
  "editorial-list": "编辑纵列清单",
  "card-rows": "横向摘要行",
};

export const MODULAR_TONE_OPTIONS: ReadonlyArray<{
  value: NonNullable<BlockPresentation["tone"]>;
  label: string;
  swatch: string;
}> = [
  { value: "default", label: "纯白", swatch: "#ffffff" },
  { value: "tinted", label: "浅灰", swatch: "#e2e8f0" },
  { value: "brand", label: "品牌色", swatch: "#1d4ed8" },
  { value: "dark", label: "暗夜", swatch: "#0f172a" },
];

export const MODULAR_DENSITY_OPTIONS: ReadonlyArray<{
  value: "compact" | "balanced" | "airy";
  label: string;
  paddingScale: "compact" | "normal" | "spacious";
}> = [
  { value: "compact", label: "紧凑", paddingScale: "compact" },
  { value: "balanced", label: "均衡", paddingScale: "normal" },
  { value: "airy", label: "大留白", paddingScale: "spacious" },
];

export const MODULAR_COLUMNS_OPTIONS: ReadonlyArray<{
  value: NonNullable<BlockPresentation["columns"]>;
  label: string;
}> = [
  { value: "2", label: "2 列" },
  { value: "3", label: "3 列" },
  { value: "4", label: "4 列" },
];

export const MODULAR_MEDIA_RATIO_OPTIONS: ReadonlyArray<{
  value: NonNullable<BlockPresentation["mediaRatio"]>;
  label: string;
}> = [
  { value: "auto", label: "自动原比例" },
  { value: "16:9", label: "16:9 宽屏" },
  { value: "4:3", label: "4:3 标准" },
  { value: "3:4", label: "3:4 竖版画册" },
  { value: "1:1", label: "1:1 方图" },
];

export const SCOPED_AI_QUICK_PROMPTS: ReadonlyArray<{
  label: string;
  command: string;
}> = [
  { label: "暗色高对比", command: "将当前模块改为暗夜深色背景并提升文字对比度" },
  { label: "换版式", command: "切换为另一种更适合 B2B 展示的版式变体" },
  { label: "2 列大留白", command: "调整为 2 列宽幅展示并加大上下留白呼吸感" },
  { label: "品牌色强调", command: "切换为品牌主色高亮强调背景以突出转化重点" },
  { label: "紧凑工程风", command: "收紧当前模块上下留白并切换为更紧凑的工程信息密度" },
];

/** 平台内置全量模块积木目录（与 packages/blocks BLOCK_VARIANT_CATALOG 对齐）。 */
export const MODULAR_BLOCK_CATALOG: readonly ModularBlockMeta[] = [
  {
    blockType: "HeroMetricsBlock",
    label: "首屏价值主张 (Hero)",
    category: "首屏与引导",
    wireframeKind: "hero-split",
    description: "品牌核心定位、行动按钮、轮播主图与关键产能指标位。",
    required: true,
    variants: [
      { id: "split", label: "左右分栏" },
      { id: "centered", label: "居中构图" },
      { id: "banner", label: "主色渐变通栏" },
      { id: "editorial-fullbleed", label: "全幅画册深底" },
      { id: "bento-showcase", label: "拼盘网格首屏" },
      { id: "industrial-spec", label: "工业规格总览" },
      { id: "industry-pathway", label: "行业场景分流首屏" },
      { id: "inline-rfq", label: "首屏嵌入式快速询价" },
      { id: "asymmetric-proof", label: "非对称主图与浮动背书" },
      { id: "catalog-search", label: "SKU 与参数直搜型" },
      { id: "oem-dual-track", label: "OEM/ODM 双轨分流型" },
      { id: "video-factory-tour", label: "云探厂视频沉浸型" },
      { id: "tabbed-category", label: "交互分类切屏型" },
      { id: "lookbook-editorial", label: "B2B 品牌画册热点型" },
      { id: "product-demo-split", label: "产品即演示交互型" },
      { id: "carousel-fullbleed", label: "全屏多图轮播 Banner" },
      { id: "carousel-thumbs", label: "缩略图导航轮播 Banner" },
      { id: "carousel-split-product", label: "左文右产品轮播 Banner" },
      { id: "carousel-tradeshow-promo", label: "外贸展会与新品双帧轮播" },
      { id: "split-video-carousel", label: "视频与实拍混合轮播" },
    ],
    defaultPresentation: { variant: "split", tone: "default", density: "balanced", columns: "2", mediaRatio: "4:3" },
  },
  {
    blockType: "BrandLogoWallBlock",
    label: "品牌与认证背书墙",
    category: "信任与背书",
    wireframeKind: "brand-logos",
    description: "集中展示核验国际认证徽章、服务区域与合作客户背书。",
    variants: [],
    defaultPresentation: { tone: "tinted", density: "compact", columns: "4", mediaRatio: "16:9" },
  },
  {
    blockType: "FeatureHighlightsBlock",
    label: "核心制造优势",
    category: "信任与背书",
    wireframeKind: "feature-highlights",
    description: "提炼核验制造能力、研发交付与品控差异化亮点。",
    variants: [
      { id: "cards", label: "标准等宽卡" },
      { id: "bento-grid", label: "错落 Bento 网格" },
      { id: "numbered-editorial", label: "编号杂志横栏" },
    ],
    defaultPresentation: { variant: "cards", tone: "default", density: "balanced", columns: "3", mediaRatio: "4:3" },
  },
  {
    blockType: "CategoryMatrixBlock",
    label: "产品分类导航矩阵",
    category: "产品与转化",
    wireframeKind: "category-matrix",
    description: "按产品大类引导买家快速进入细分目录与技术选型页。",
    variants: [
      { id: "cards", label: "标准等宽卡" },
      { id: "editorial-tiles", label: "大图叠层砖块" },
      { id: "compact-directory", label: "双栏紧凑索引" },
    ],
    defaultPresentation: { variant: "cards", tone: "tinted", density: "balanced", columns: "3", mediaRatio: "4:3" },
  },
  {
    blockType: "ProductShowcaseGridBlock",
    label: "核心产品矩阵",
    category: "产品与转化",
    wireframeKind: "product-grid",
    description: "自动绑定已核验 SKU、实拍图、产品摘要与关键技术参数。",
    variants: [
      { id: "spec-cards", label: "标准参数卡" },
      { id: "lookbook-grid", label: "3:4 画册网格" },
      { id: "asymmetric-feature", label: "首款主推不对称" },
      { id: "compact-list", label: "紧凑工程目录行" },
    ],
    defaultPresentation: { variant: "spec-cards", tone: "default", density: "balanced", columns: "3", mediaRatio: "4:3" },
  },
  {
    blockType: "ComparisonMatrixBlock",
    label: "型号参数对比表",
    category: "产品与转化",
    wireframeKind: "comparison-matrix",
    description: "便于采购工程师与 AI 搜索直接提取对比的结构化规格矩阵。",
    variants: [],
    defaultPresentation: { tone: "tinted", density: "balanced", columns: "3", mediaRatio: "16:9" },
  },
  {
    blockType: "ProductSpecTableBlock",
    label: "单品规格参数表",
    category: "产品与转化",
    wireframeKind: "spec-table",
    description: "展示带原件溯源标注的完整工程规格参数与应用场景。",
    variants: [],
    defaultPresentation: { tone: "default", density: "balanced", mediaRatio: "4:3" },
  },
  {
    blockType: "FactoryProofGalleryBlock",
    label: "工厂与资质实景",
    category: "信任与背书",
    wireframeKind: "factory-proof",
    description: "呈现制造基地实拍画廊、产能指标与可核验资质地址。",
    variants: [
      { id: "mosaic", label: "标准画廊双栏" },
      { id: "split-showcase", label: "左大右双拼贴" },
      { id: "editorial-dossier", label: "杂志左栏档案" },
    ],
    defaultPresentation: { variant: "mosaic", tone: "tinted", density: "balanced", columns: "2", mediaRatio: "16:9" },
  },
  {
    blockType: "ProcessTimelineBlock",
    label: "生产与品控流程",
    category: "信任与背书",
    wireframeKind: "process-timeline",
    description: "展示从选型打样、精密加工到质检发运的四步透明流程。",
    variants: [
      { id: "grid", label: "等宽步骤卡" },
      { id: "connected-rail", label: "顶线贯穿轨道" },
      { id: "vertical-editorial", label: "左黏性右纵列" },
    ],
    defaultPresentation: { variant: "grid", tone: "default", density: "balanced", columns: "4", mediaRatio: "4:3" },
  },
  {
    blockType: "CaseStudiesBlock",
    label: "工程交付案例",
    category: "信任与背书",
    wireframeKind: "case-studies",
    description: "展示真实客户行业场景、交付成效与可量化项目成果。",
    variants: [
      { id: "cards", label: "标准等宽卡" },
      { id: "editorial-split", label: "编辑双栏案例" },
      { id: "compact-strip", label: "紧凑案例横条" },
    ],
    defaultPresentation: { variant: "cards", tone: "tinted", density: "balanced", columns: "2", mediaRatio: "16:9" },
  },
  {
    blockType: "TestimonialsBlock",
    label: "核验采购方评价",
    category: "信任与背书",
    wireframeKind: "testimonials",
    description: "展示真实合作采购商与工程负责人的实名评价背书。",
    variants: [
      { id: "quotes-grid", label: "多列评价网格" },
      { id: "featured-quote", label: "大字领衔引语" },
    ],
    defaultPresentation: { variant: "quotes-grid", tone: "default", density: "balanced", columns: "3" },
  },
  {
    blockType: "ResourceDownloadsBlock",
    label: "技术型录与资料下载",
    category: "产品与转化",
    wireframeKind: "resource-downloads",
    description: "集中呈现 PDF 型录、规格书、CAD 图纸与认证证书下载入口。",
    variants: [
      { id: "table", label: "工程资料清单" },
      { id: "card-grid", label: "下载卡片网格" },
    ],
    defaultPresentation: { variant: "table", tone: "tinted", density: "balanced", columns: "2" },
  },
  {
    blockType: "MediaStoryBlock",
    label: "产线与制造叙事",
    category: "内容与 GEO",
    wireframeKind: "media-story",
    description: "图文叙事结合核验亮点列表，立体呈现制造实力与品牌工艺。",
    variants: [
      { id: "split-left", label: "左文右图叙事" },
      { id: "split-right", label: "左图右文叙事" },
      { id: "cinema-band", label: "宽银幕叙事横幅" },
    ],
    defaultPresentation: { variant: "split-left", tone: "default", density: "balanced", mediaRatio: "16:9" },
  },
  {
    blockType: "TopicIndexBlock",
    label: "行业应用专题索引",
    category: "内容与 GEO",
    wireframeKind: "topic-index",
    description: "按行业工况或材质维度归集在册产品并串联详情内链。",
    variants: [],
    defaultPresentation: { tone: "tinted", density: "balanced", columns: "3" },
  },
  {
    blockType: "ArticleListBlock",
    label: "行业洞察与文章列表",
    category: "内容与 GEO",
    wireframeKind: "article-list",
    description: "聚合已发布技术指南、选型文章与深度案例，持续强化 GEO 引用。",
    variants: [
      { id: "magazine-grid", label: "杂志卡片网格" },
      { id: "editorial-list", label: "编辑纵列清单" },
      { id: "card-rows", label: "横向摘要行" },
    ],
    defaultPresentation: { variant: "magazine-grid", tone: "default", density: "balanced", columns: "3", mediaRatio: "16:9" },
  },
  {
    blockType: "BuyerFaqAccordionBlock",
    label: "买家高频问答 (FAQ)",
    category: "内容与 GEO",
    wireframeKind: "faq-accordion",
    description: "直接回答起订量、打样周期、认证与交期，兼顾 GEO/AEO 问答提取。",
    variants: [],
    defaultPresentation: { tone: "default", density: "balanced", columns: "2" },
  },
  {
    blockType: "RfqInquiryFormBlock",
    label: "工程询盘表单 (RFQ)",
    category: "产品与转化",
    wireframeKind: "rfq-form",
    description: "绑定核验联络方式与防垃圾蜜罐校验的 B2B 询价转化入口。",
    required: true,
    variants: [],
    defaultPresentation: { tone: "brand", density: "balanced", columns: "2" },
  },
  {
    blockType: "SplitLayoutBlock",
    label: "双栏槽位分栏容器",
    category: "布局容器",
    wireframeKind: "split-layout",
    description: "将两个现有业务区块并排组合为 50/50、60/40 或左吸顶双栏。",
    variants: [
      { id: "50-50", label: "50 / 50 等宽双栏" },
      { id: "60-40", label: "60 / 40 左宽右窄" },
      { id: "40-60", label: "40 / 60 左窄右宽" },
      { id: "sticky-left", label: "左侧吸顶双栏" },
    ],
    defaultPresentation: { variant: "50-50", tone: "default", density: "balanced", columns: "2" },
  },
  {
    blockType: "BentoGridBlock",
    label: "非对称 Bento 网格",
    category: "布局容器",
    wireframeKind: "bento-grid",
    description: "聚合核验分类、核心指标与工厂亮点组成错落 Bento 卡片网格。",
    variants: [
      { id: "asymmetric", label: "错落 Bento 网格" },
      { id: "metrics-first", label: "指标领衔网格" },
    ],
    defaultPresentation: { variant: "asymmetric", tone: "tinted", density: "balanced", columns: "3" },
  },
];

/** 三套 AI 智能拼接行业结构预设，供设计台与新建向导一键轮换套用。 */
export const AI_ASSEMBLY_PRESETS: readonly AiAssemblyPreset[] = [
  {
    id: "high-conversion-short",
    label: "高转化短节奏（5 屏）",
    badge: "视觉画册短链路",
    description: "暗夜 Bento 首屏直出核心价值，紧接不对称主推产品、交付案例、FAQ 与品牌色询盘。",
    sections: [
      "HeroMetricsBlock",
      "ProductShowcaseGridBlock",
      "CaseStudiesBlock",
      "BuyerFaqAccordionBlock",
      "RfqInquiryFormBlock",
    ],
    hiddenBlocks: [
      "BrandLogoWallBlock",
      "FeatureHighlightsBlock",
      "CategoryMatrixBlock",
      "ComparisonMatrixBlock",
      "FactoryProofGalleryBlock",
      "ProcessTimelineBlock",
      "TopicIndexBlock",
    ],
    blockVariants: {
      HeroMetricsBlock: { variant: "bento-showcase", tone: "dark" },
      ProductShowcaseGridBlock: { variant: "asymmetric-feature", tone: "default", columns: "2", mediaRatio: "4:3" },
      CaseStudiesBlock: { variant: "cards", tone: "tinted", columns: "2" },
      BuyerFaqAccordionBlock: { tone: "default" },
      RfqInquiryFormBlock: { tone: "brand" },
    },
    density: "airy",
  },
  {
    id: "spec-first",
    label: "采购参数优先（6 屏）",
    badge: "工程选型导向",
    description: "强化工业规格总览首屏、认证背书、紧凑目录行、横向参数对比表与贯穿工艺轨道。",
    sections: [
      "HeroMetricsBlock",
      "BrandLogoWallBlock",
      "ProductShowcaseGridBlock",
      "ComparisonMatrixBlock",
      "ProcessTimelineBlock",
      "BuyerFaqAccordionBlock",
      "RfqInquiryFormBlock",
    ],
    hiddenBlocks: [
      "FeatureHighlightsBlock",
      "CategoryMatrixBlock",
      "FactoryProofGalleryBlock",
      "TopicIndexBlock",
    ],
    blockVariants: {
      HeroMetricsBlock: { variant: "industrial-spec", tone: "default" },
      BrandLogoWallBlock: { tone: "tinted" },
      ProductShowcaseGridBlock: { variant: "compact-list", tone: "default" },
      ComparisonMatrixBlock: { tone: "tinted" },
      ProcessTimelineBlock: { variant: "connected-rail", tone: "default" },
      BuyerFaqAccordionBlock: { tone: "tinted" },
      RfqInquiryFormBlock: { tone: "brand" },
    },
    density: "compact",
  },
  {
    id: "b2b-flagship",
    label: "B2B 旗舰标准（8 屏）",
    badge: "全链路权威背书",
    description: "完整覆盖首屏定位、认证墙、核心优势、分类矩阵、产品目录、工厂实景、交付流程与询盘。",
    sections: [
      "HeroMetricsBlock",
      "BrandLogoWallBlock",
      "FeatureHighlightsBlock",
      "CategoryMatrixBlock",
      "ProductShowcaseGridBlock",
      "FactoryProofGalleryBlock",
      "ProcessTimelineBlock",
      "BuyerFaqAccordionBlock",
      "RfqInquiryFormBlock",
    ],
    hiddenBlocks: [],
    blockVariants: {
      HeroMetricsBlock: { variant: "split", tone: "default" },
      BrandLogoWallBlock: { tone: "tinted" },
      FeatureHighlightsBlock: { variant: "bento-grid", tone: "default", columns: "3" },
      CategoryMatrixBlock: { variant: "cards", tone: "tinted", columns: "3" },
      ProductShowcaseGridBlock: { variant: "spec-cards", tone: "default", columns: "3", mediaRatio: "4:3" },
      FactoryProofGalleryBlock: { variant: "split-showcase", tone: "tinted" },
      ProcessTimelineBlock: { variant: "grid", tone: "default", columns: "4" },
      BuyerFaqAccordionBlock: { tone: "tinted" },
      RfqInquiryFormBlock: { tone: "brand" },
    },
    density: "balanced",
  },
];

const CATALOG_BY_TYPE = new Map<string, ModularBlockMeta>(
  MODULAR_BLOCK_CATALOG.map((item) => [item.blockType, item])
);

/** 根据区块类型读取共享模块目录元数据，未知扩展区块自动返回安全兜底项。 */
export function getModularBlockMeta(blockType: string): ModularBlockMeta {
  const found = CATALOG_BY_TYPE.get(blockType);
  if (found) return found;
  return {
    blockType,
    label: blockType,
    category: "内容与 GEO",
    wireframeKind: "feature-highlights",
    description: "绑定企业已核验事实档案的扩展页面模块。",
    variants: [],
    defaultPresentation: { tone: "default", density: "balanced" },
  };
}

/** 结合服务端白名单与本地目录，返回某区块的全部合法版式变体选项。 */
export function getBlockVariants(
  blockType: string,
  allowedVariants?: readonly string[]
): ModularVariantOption[] {
  const meta = getModularBlockMeta(blockType);
  if (!allowedVariants || allowedVariants.length === 0) {
    return meta.variants;
  }
  const metaLabelMap = new Map(meta.variants.map((v) => [v.id, v.label]));
  return allowedVariants.map((id) => ({
    id,
    label: metaLabelMap.get(id) ?? MODULAR_VARIANT_LABELS[id] ?? id,
  }));
}

/** 将服务端返回的旧英文分类或新中文分类统一映射为标准中文分组。 */
export function normalizeLibraryCategory(
  rawCategory: string | undefined,
  fallbackBlockType?: string
): ModularBlockCategory {
  if (
    rawCategory === "首屏与引导" ||
    rawCategory === "信任与背书" ||
    rawCategory === "产品与转化" ||
    rawCategory === "内容与 GEO" ||
    rawCategory === "布局容器"
  ) {
    return rawCategory;
  }
  if (fallbackBlockType && CATALOG_BY_TYPE.has(fallbackBlockType)) {
    return CATALOG_BY_TYPE.get(fallbackBlockType)!.category;
  }
  if (rawCategory === "layout") return "布局容器";
  if (rawCategory === "conversion") return "产品与转化";
  return "内容与 GEO";
}

/** 将后端 default_presentation 安全归一化为前端强类型默认视觉配置。 */
function normalizeDefaultPresentation(
  raw: BackendLibraryBlockLike["default_presentation"],
  fallback: ModularDefaultPresentation
): ModularDefaultPresentation {
  if (!raw) return fallback;
  const tone =
    raw.tone === "default" || raw.tone === "tinted" || raw.tone === "dark" || raw.tone === "brand"
      ? raw.tone
      : fallback.tone;
  const density =
    raw.density === "compact" || raw.density === "balanced" || raw.density === "airy"
      ? raw.density
      : fallback.density;
  const colsStr = raw.columns !== undefined ? String(raw.columns) : undefined;
  const columns =
    colsStr === "2" || colsStr === "3" || colsStr === "4" ? colsStr : fallback.columns;
  const mediaRatio =
    raw.mediaRatio === "auto" ||
    raw.mediaRatio === "16:9" ||
    raw.mediaRatio === "4:3" ||
    raw.mediaRatio === "1:1" ||
    raw.mediaRatio === "3:4"
      ? raw.mediaRatio
      : fallback.mediaRatio;
  return {
    variant: raw.variant || fallback.variant,
    tone,
    density,
    columns,
    mediaRatio,
  };
}

/** 融合服务端动态 library_blocks 可用性与本地线框元数据，向后兼容旧版契约字段。 */
export function mergeLibraryWithCatalog(
  libraryBlocks?: readonly BackendLibraryBlockLike[],
  existingBlockTypes?: readonly string[]
): ModularPickerItem[] {
  const existingSet = new Set(existingBlockTypes ?? []);
  if (!libraryBlocks || libraryBlocks.length === 0) {
    return MODULAR_BLOCK_CATALOG.map((meta) => ({
      blockType: meta.blockType,
      label: meta.label,
      category: meta.category,
      wireframeKind: meta.wireframeKind,
      description: meta.description,
      available: true,
      required: meta.required,
      alreadyAdded: existingSet.has(meta.blockType),
      variants: meta.variants,
      defaultPresentation: meta.defaultPresentation,
    }));
  }

  return libraryBlocks.map((entry) => {
    const meta = getModularBlockMeta(entry.block_type);
    const variants: ModularVariantOption[] =
      entry.variants && entry.variants.length > 0
        ? entry.variants.map((v) => ({
            id: v.id,
            label: v.label || MODULAR_VARIANT_LABELS[v.id] || v.id,
          }))
        : meta.variants;

    return {
      blockType: entry.block_type,
      label: entry.label || meta.label,
      category: normalizeLibraryCategory(entry.category, entry.block_type),
      wireframeKind: entry.wireframe_kind || meta.wireframeKind,
      description: entry.description || meta.description,
      available: entry.available !== false,
      reason: entry.reason,
      required: entry.required ?? meta.required,
      canInsertCustom: entry.can_insert_custom,
      alreadyAdded: existingSet.has(entry.block_type),
      variants,
      defaultPresentation: normalizeDefaultPresentation(
        entry.default_presentation,
        meta.defaultPresentation
      ),
    };
  });
}

/** 判断指定模块类型是否属于不可删除/隐藏的核心必选模块。 */
export function isRequiredModularBlock(blockType: string): boolean {
  return REQUIRED_MODULAR_BLOCK_TYPES.includes(blockType);
}
