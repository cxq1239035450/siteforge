import React from "react";
import {
  AddToBasketButton,
  CaseStudyDossierClient,
  ComparisonFilter,
  HeroCarouselClient,
  HeroCatalogSearchClient,
  HeroInlineRfqClient,
  HeroTabbedCategoryClient,
  ProductCompareButton,
  ProductGalleryClient,
  ProductShowcaseFilter,
  RfqFormClient,
  type CaseStudyDossierItem,
  type GalleryImageItem,
  type HeroCarouselSlide,
  type HeroSearchableProductItem,
  type HeroTabbedCategoryItem,
  type RfqProductContext,
  type ShowcaseCompareItem,
  type ShowcaseFacetGroup,
} from "./RfqFormClient";
import {
  ParametricFilterClient,
  type ParametricProductItem,
  type ParametricSpecEntry,
} from "./ParametricFilterClient";
import {
  MotionRevealClient,
  type StorefrontMotionDuration,
  type StorefrontMotionEnter,
} from "./MotionRevealClient";
import { imageMediaAttrs } from "./theme";
import {
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  sfTarget,
} from "./studio-target";

export interface BlockMotionConfig {
  enter?: StorefrontMotionEnter;
  hover?: "none" | "lift" | "border-glow" | "image-zoom" | "cta-arrow";
  loop?: "none" | "marquee" | "pulse" | "shimmer";
  duration?: StorefrontMotionDuration;
  delayMs?: number;
}

export interface BlockPresentation {
  variant?: string;
  tone?: "default" | "tinted" | "dark" | "brand";
  columns?: "2" | "3" | "4";
  mediaRatio?: "auto" | "16:9" | "4:3" | "1:1" | "3:4";
  motion?: BlockMotionConfig;
}

export interface BlockLocalStyle {
  paddingScale?: "compact" | "normal" | "spacious";
  maxWidth?: "narrow" | "default" | "wide";
  align?: "left" | "center";
  overlayOpacity?: number;
}

export interface StorefrontBlock {
  blockId: string;
  blockType: string;
  canonicalKey?: string;
  props: Record<string, unknown>;
  sourceFactRefs?: string[];
  presentation?: BlockPresentation;
  localStyle?: BlockLocalStyle;
  slots?: Record<string, StorefrontBlock[]>;
}

/** 独立站向后兼容别名。 */
export type StandaloneBlock = StorefrontBlock;

export interface ResponsiveImageVariant {
  src: string;
  width: number;
  height: number;
  format?: string;
}

export interface BlockResponsiveMedia {
  desktop?: ResponsiveImageVariant;
  mobile?: ResponsiveImageVariant;
  thumbnail?: ResponsiveImageVariant;
}

type BlockImage = GalleryImageItem & {
  responsive?: BlockResponsiveMedia;
  layoutFallback?: "fit" | "stack";
  isIllustration?: boolean;
  caption?: string;
};
type SupportedLocale = "en" | "zh" | "vi";

interface HeroProps {
  eyebrow?: string;
  badge?: string;
  headline: string;
  subheadline?: string;
  primaryCtaLabel: string;
  primaryCtaHref: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  collectionLinks?: Array<{ label: string; href: string; count: number }>;
  heroImage?: BlockImage;
  galleryImages?: BlockImage[];
  slides?: HeroCarouselSlide[];
  featuredLink?: { label: string; sku?: string; href: string };
  spotlightTitle?: string;
  highlights?: string[];
  showMetrics?: boolean;
  showSpotlight?: boolean;
  carouselMode?: "auto" | "on" | "off";
  carouselIntervalMs?: number;
  metrics: Array<{ label: string; value: string; unit?: string }>;
}

interface BrandWallProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  brands: Array<{ name: string; logoUrl?: string }>;
  certifications?: string[];
  regions?: string[];
}

interface HighlightsProps {
  eyebrow?: string;
  heading: string;
  intro?: string;
  items: Array<{
    title: string;
    description: string;
    icon?: string;
    badge?: string;
    verifiedSource?: string;
  }>;
}

interface TopicIndexProps {
  eyebrow?: string;
  heading: string;
  intro?: string;
  countLabel?: string;
  items: Array<{
    name: string;
    note?: string;
    productCount: number;
    products: Array<{ name: string; href: string }>;
  }>;
}

interface CategoryProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  unitLabel?: string;
  categories: Array<{
    slug: string;
    name: string;
    description: string;
    productCount: number;
    href: string;
    coverImage?: BlockImage;
    sampleTags?: string[];
  }>;
}

interface ShowcaseProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  ctaLabel?: string;
  filterPlaceholder?: string;
  siblingCategories?: Array<{
    name: string;
    href: string;
    count: number;
    active?: boolean;
  }>;
  products: Array<{
    slug: string;
    sku?: string;
    name: string;
    summary: string;
    categoryName?: string;
    href: string;
    image?: BlockImage;
    keyFacts: Array<{ label: string; value: string }>;
    tags: string[];
    specs?: ParametricSpecEntry[];
    attributes?: Array<{ key?: string; label: string; value: string }>;
    certifications?: string[];
  }>;
}

interface RelatedProductItem {
  slug: string;
  sku?: string;
  name: string;
  summary: string;
  href: string;
  image?: BlockImage;
  keyFacts?: Array<{ label: string; value: string }>;
}

interface SpecTableProps {
  eyebrow?: string;
  heading: string;
  summary?: string;
  sku?: string;
  caption: string;
  applications: string[];
  gallery?: BlockImage[];
  relatedProducts?: RelatedProductItem[];
  pendingLabel?: string;
  columnLabels?: { parameter: string; value: string; source: string };
  specs: Array<{ key: string; label: string; value: string; unit?: string; verifiedSource: string }>;
  attributes?: Array<{ key: string; label: string; value: string; verifiedSource: string }>;
}

interface ComparisonProps {
  eyebrow?: string;
  heading: string;
  caption: string;
  specColumns: Array<{ key: string; label: string }>;
  rows: Array<{ sku: string; productName: string; href: string; values: Record<string, string> }>;
}

interface FactoryProps {
  eyebrow?: string;
  heading: string;
  legalName?: string;
  foundedYear?: number;
  methodology?: string;
  pendingLabel?: string;
  certifications: string[];
  clientRegions?: string[];
  regionHeading?: string;
  gallery?: BlockImage[];
  metrics?: Array<{ label: string; value: string; unit?: string }>;
  addresses: Array<{ label: string; countryCode: string; fullAddress: string }>;
}

interface ProcessProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  steps: Array<{ stepNumber: string; title: string; description: string }>;
}

interface FaqProps {
  eyebrow?: string;
  heading: string;
  groupName?: string;
  items: Array<{ id: string; question: string; answer: string }>;
}

interface RfqProps {
  eyebrow?: string;
  heading: string;
  subheading: string;
  tenantId: string;
  locale: string;
  contactEmail?: string;
  contactPhone?: string;
  whatsapp?: string;
  submitEndpoint: string;
  product?: RfqProductContext;
  choices?: Record<string, RfqProductContext>;
  checklistTitle?: string;
  checklistItems?: string[];
  formLabels?: {
    requirementsLabel?: string;
    requirementsHint?: string;
    submitLabel?: string;
  };
}

interface CaseStudiesProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  items: Array<{
    id: string;
    title: string;
    industry: string;
    summary: string;
    outcome: string;
    metrics?: Array<{ label: string; value: string }>;
    image?: BlockImage;
    href?: string;
    verifiedSource: string;
  }>;
}

interface ResourceDownloadsProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  downloadLabel?: string;
  items: Array<{
    id: string;
    title: string;
    category: "catalog" | "datasheet" | "cad" | "certificate" | "manual";
    format: string;
    sizeLabel?: string;
    href: string;
    description?: string;
    verifiedSource: string;
  }>;
}

interface TestimonialsProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  items: Array<{
    id: string;
    quote: string;
    author: string;
    role: string;
    company: string;
    region?: string;
    verifiedSource: string;
  }>;
}

interface MediaStoryProps {
  eyebrow?: string;
  heading: string;
  body: string;
  highlights?: string[];
  image?: BlockImage;
  ctaLabel?: string;
  ctaHref?: string;
  verifiedSource?: string;
}

interface SplitLayoutProps {
  eyebrow?: string;
  heading?: string;
  subheading?: string;
  ratio?: "50-50" | "60-40" | "40-60" | "sticky-left";
}

interface BentoGridProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  items?: Array<{
    id: string;
    badge?: string;
    title: string;
    value?: string;
    description?: string;
    href?: string;
    image?: BlockImage;
    span?: "normal" | "wide" | "tall";
  }>;
}

type ArticleLayoutPreset =
  | "editorial-guide"
  | "case-deep-dive"
  | "comparison-brief"
  | "product-spotlight";

type ArticleSectionKind =
  | "prose"
  | "key-takeaways"
  | "comparison-table"
  | "media-callout"
  | "cta-banner";

interface ArticleListItem {
  id: string;
  slug: string;
  title: string;
  summary: string;
  category: string;
  layout: string;
  coverImage?: string;
  readingMinutes: number;
  publishedAt?: string;
  href: string;
  tags?: string[];
}

interface ArticleListProps {
  eyebrow?: string;
  heading: string;
  intro?: string;
  categories?: string[];
  articles: ArticleListItem[];
  ctaLabel?: string;
  ctaHref?: string;
}

interface ArticleDetailSectionItem {
  id: string;
  kind: ArticleSectionKind;
  heading: string;
  body: string;
  bullets?: string[];
  tableHeaders?: string[];
  tableRows?: string[][];
  imagePath?: string;
  imageCaption?: string;
  ctaLabel?: string;
  ctaHref?: string;
}

interface ArticleDetailFaqItem {
  question: string;
  answer: string;
  sourceRef?: string;
}

interface ArticleDetailRelatedProduct {
  slug: string;
  name: string;
  sku: string;
  summary: string;
  href: string;
  imagePath?: string;
}

interface ArticleDetailProps {
  articleId: string;
  slug: string;
  layout: ArticleLayoutPreset;
  category: string;
  title: string;
  summary: string;
  authorName: string;
  readingMinutes: number;
  publishedAt?: string;
  updatedAt?: string;
  tags?: string[];
  coverImage?: string;
  backHref: string;
  backLabel: string;
  sections: ArticleDetailSectionItem[];
  faqs?: ArticleDetailFaqItem[];
  relatedProducts?: ArticleDetailRelatedProduct[];
  sourceRefs?: string[];
}

interface BlockUiCopy {
  verifiedManufacturer: string;
  manufacturingQuality: string;
  manufacturingFallbackTitle: string;
  exploreCapabilities: string;
  applicationsEyebrow: string;
  applicationsFallbackTitle: string;
  exploreApplications: string;
  featuredSeries: string;
  viewSpecifications: string;
  productRange: string;
  exploreSeries: string;
  coreCapabilities: string;
  trustedPartnerships: string;
  coreStrengths: string;
  productPortfolio: string;
  modelsVerified: string;
  featuredCatalog: string;
  siblingNavLabel: string;
  tagFacetLabel: string;
  verifiedDatasheet: string;
  relatedProductsHeading: string;
  parameterMatrix: string;
  modelColumn: string;
  estPrefix: string;
  addressLabel: string;
  deliveryRegions: string;
  productionWorkflow: string;
  buyerQa: string;
  directInquiry: string;
  checklistTitle: string;
  checklistItems: string[];
  emailLabel: string;
  phoneLabel: string;
  colParam: string;
  colValue: string;
  colSource: string;
  caseStudiesEyebrow: string;
  caseOutcomeLabel: string;
  caseDetailCta: string;
  resourcesEyebrow: string;
  downloadLabel: string;
  requestFileLabel: string;
  resellerPrompt: string;
  resellerCtaLabel: string;
  resourceCategories: Record<"catalog" | "datasheet" | "cad" | "certificate" | "manual", string>;
  testimonialsEyebrow: string;
  mediaStoryEyebrow: string;
  bentoEyebrow: string;
  articlesEyebrow: string;
  articleReadMore: string;
  articleReadTimeSuffix: string;
  articleEmptyTitle: string;
  articleEmptyDesc: string;
  articleFeaturedBadge: string;
  articleTocHeading: string;
  articleAuthorPrefix: string;
  articleUpdatedLabel: string;
  articleTakeawaysLabel: string;
  articleFaqEyebrow: string;
  articleFaqHeading: string;
  articleRelatedEyebrow: string;
  articleRelatedHeading: string;
  articleSourcesHeading: string;
  articleBackFallback: string;
  articleLayoutLabels: Record<ArticleLayoutPreset, string>;
  dualTrackStandardKicker: string;
  dualTrackStandardTitle: string;
  dualTrackStandardDesc: string;
  dualTrackStandardCta: string;
  dualTrackOemKicker: string;
  dualTrackOemTitle: string;
  dualTrackOemDesc: string;
  dualTrackOemCta: string;
}

const BLOCK_UI: Record<SupportedLocale, BlockUiCopy> = {
  en: {
    verifiedManufacturer: "Verified Manufacturer",
    manufacturingQuality: "Manufacturing & Quality",
    manufacturingFallbackTitle: "Verified Production & Quality Assurance",
    exploreCapabilities: "Explore capabilities",
    applicationsEyebrow: "Key Applications",
    applicationsFallbackTitle: "Engineered for Reliable Delivery",
    exploreApplications: "Explore solutions",
    featuredSeries: "Featured Series",
    viewSpecifications: "View Specifications",
    productRange: "Product Series",
    exploreSeries: "Explore series",
    coreCapabilities: "Core Capabilities",
    trustedPartnerships: "Trusted Partnerships",
    coreStrengths: "Core Strengths",
    productPortfolio: "Product Portfolio",
    modelsVerified: "models verified",
    featuredCatalog: "Featured Catalog",
    siblingNavLabel: "Product categories",
    tagFacetLabel: "Applications & Tags",
    verifiedDatasheet: "Verified Datasheet",
    relatedProductsHeading: "Related Products",
    parameterMatrix: "Parameter Matrix",
    modelColumn: "Model",
    estPrefix: "Est.",
    addressLabel: "Address",
    deliveryRegions: "Service & Delivery Regions",
    productionWorkflow: "Production Workflow",
    buyerQa: "Buyer Q&A",
    directInquiry: "Direct Inquiry",
    checklistTitle: "Helpful details for a faster quote",
    checklistItems: [
      "Target model / SKU, material or finish preferences",
      "Key dimensions, technical requirements & estimated quantity",
      "Target delivery schedule or OEM / ODM customization notes",
    ],
    emailLabel: "Email",
    phoneLabel: "Phone",
    colParam: "Parameter",
    colValue: "Value",
    colSource: "Verification",
    caseStudiesEyebrow: "Verified Case Studies",
    caseOutcomeLabel: "Verified Outcome",
    caseDetailCta: "View Related Model",
    resourcesEyebrow: "Technical Documentation",
    downloadLabel: "Download",
    requestFileLabel: "Request File",
    resellerPrompt: "Looking for regional distribution or partner pricing?",
    resellerCtaLabel: "Become a Reseller",
    resourceCategories: {
      catalog: "Catalog",
      datasheet: "Datasheet",
      cad: "CAD Drawing",
      certificate: "Certificate",
      manual: "Manual",
    },
    testimonialsEyebrow: "Verified Buyer Feedback",
    mediaStoryEyebrow: "Manufacturing Story",
    bentoEyebrow: "Engineering Highlights",
    articlesEyebrow: "Articles & Insights",
    articleReadMore: "Read article",
    articleReadTimeSuffix: "min read",
    articleEmptyTitle: "Technical insights coming soon",
    articleEmptyDesc:
      "Verified engineering guides, application deep dives, and selection briefs will be published here.",
    articleFeaturedBadge: "Featured",
    articleTocHeading: "On this page",
    articleAuthorPrefix: "By",
    articleUpdatedLabel: "Updated",
    articleTakeawaysLabel: "Key Takeaways",
    articleFaqEyebrow: "Buyer Questions",
    articleFaqHeading: "Frequently Asked Questions",
    articleRelatedEyebrow: "Referenced Models",
    articleRelatedHeading: "Related Verified Products",
    articleSourcesHeading: "Verified Source References",
    articleBackFallback: "Back to Articles",
    articleLayoutLabels: {
      "editorial-guide": "Editorial Guide",
      "case-deep-dive": "Case Deep Dive",
      "comparison-brief": "Comparison Brief",
      "product-spotlight": "Product Spotlight",
    },
    dualTrackStandardKicker: "TRACK 01 · STANDARD CATALOG",
    dualTrackStandardTitle: "Standard Product Selection",
    dualTrackStandardDesc: "Browse verified models, datasheets, and ready-to-configure standard series.",
    dualTrackStandardCta: "Browse Standard Models",
    dualTrackOemKicker: "TRACK 02 · OEM / ODM ENGINEERING",
    dualTrackOemTitle: "Custom Drawings & OEM / ODM",
    dualTrackOemDesc: "Submit STEP/PDF drawings, material specs, or custom tolerances for factory quotation.",
    dualTrackOemCta: "Start Custom OEM Quote",
  },
  zh: {
    verifiedManufacturer: "源头工厂 · 核验档案",
    manufacturingQuality: "制造实力与品质体系",
    manufacturingFallbackTitle: "严格制造标准与全流程质检",
    exploreCapabilities: "查看制造实力",
    applicationsEyebrow: "行业与应用场景",
    applicationsFallbackTitle: "定制方案与稳定交付保障",
    exploreApplications: "探索应用场景",
    featuredSeries: "主力产品",
    viewSpecifications: "查看规格与选型",
    productRange: "产品系列",
    exploreSeries: "浏览该系列",
    coreCapabilities: "核心制造能力",
    trustedPartnerships: "合作伙伴与资质",
    coreStrengths: "核心优势",
    productPortfolio: "产品系列",
    modelsVerified: "款在册型号",
    featuredCatalog: "核心产品目录",
    siblingNavLabel: "产品系列切换",
    tagFacetLabel: "应用与标签",
    verifiedDatasheet: "核验规格参数",
    relatedProductsHeading: "相关产品推荐",
    parameterMatrix: "参数对比矩阵",
    modelColumn: "产品型号",
    estPrefix: "创立于",
    addressLabel: "企业地址",
    deliveryRegions: "服务与交付区域",
    productionWorkflow: "制造与交付流程",
    buyerQa: "常见技术问答",
    directInquiry: "直接询盘对接",
    checklistTitle: "提供以下信息有助于更快精准报价",
    checklistItems: [
      "意向产品型号、材质或表面工艺要求",
      "关键尺寸规格、技术指标与预计采购数量",
      "期望交期安排或 OEM / ODM 定制打样需求",
    ],
    emailLabel: "电子邮箱",
    phoneLabel: "联系电话",
    colParam: "参数项",
    colValue: "核验值",
    colSource: "资料依据",
    caseStudiesEyebrow: "核验工程案例",
    caseOutcomeLabel: "实测交付成效",
    caseDetailCta: "查看关联型号",
    resourcesEyebrow: "技术文档与选型资料",
    downloadLabel: "下载资料",
    requestFileLabel: "索取完整文档",
    resellerPrompt: "寻求区域经销授权或海外代理渠道合作？",
    resellerCtaLabel: "成为代理商",
    resourceCategories: {
      catalog: "产品型录",
      datasheet: "规格参数表",
      cad: "CAD 图纸",
      certificate: "认证证书",
      manual: "技术手册",
    },
    testimonialsEyebrow: "合作采购方评价",
    mediaStoryEyebrow: "制造与工艺叙事",
    bentoEyebrow: "核心工程亮点",
    articlesEyebrow: "文章与技术洞察",
    articleReadMore: "阅读全文",
    articleReadTimeSuffix: "分钟阅读",
    articleEmptyTitle: "技术洞察与选型文章即将发布",
    articleEmptyDesc: "经核验的工程选型指南、应用案例解析与技术对比文章发布后将展示于此。",
    articleFeaturedBadge: "精选导读",
    articleTocHeading: "本文目录",
    articleAuthorPrefix: "作者",
    articleUpdatedLabel: "更新于",
    articleTakeawaysLabel: "核心要点",
    articleFaqEyebrow: "延伸问答",
    articleFaqHeading: "常见技术问答",
    articleRelatedEyebrow: "本文提及产品",
    articleRelatedHeading: "关联核验产品推荐",
    articleSourcesHeading: "核验资料依据",
    articleBackFallback: "返回文章列表",
    articleLayoutLabels: {
      "editorial-guide": "选型指南",
      "case-deep-dive": "案例深析",
      "comparison-brief": "方案对比",
      "product-spotlight": "产品专题",
    },
    dualTrackStandardKicker: "通道 01 · 标准现货选型",
    dualTrackStandardTitle: "标准产品目录选型",
    dualTrackStandardDesc: "直接查阅在册核验型号、规格参数表与常规交付系列，快速确认选型。",
    dualTrackStandardCta: "浏览标准型号目录",
    dualTrackOemKicker: "通道 02 · OEM / ODM 定制",
    dualTrackOemTitle: "来图加工与非标定制",
    dualTrackOemDesc: "上传 STEP/PDF 图纸、材质或特殊工况指标，由工程团队核验评审报价。",
    dualTrackOemCta: "提交 OEM 图纸定制询盘",
  },
  vi: {
    verifiedManufacturer: "Nhà sản xuất xác minh",
    manufacturingQuality: "Năng lực sản xuất & Chất lượng",
    manufacturingFallbackTitle: "Quy trình sản xuất chuẩn hóa & Kiểm định",
    exploreCapabilities: "Xem năng lực sản xuất",
    applicationsEyebrow: "Ứng dụng tiêu biểu",
    applicationsFallbackTitle: "Giải pháp tùy chỉnh & Giao hàng ổn định",
    exploreApplications: "Khám phá giải pháp",
    featuredSeries: "Dòng sản phẩm nổi bật",
    viewSpecifications: "Xem thông số kỹ thuật",
    productRange: "Dòng sản phẩm",
    exploreSeries: "Xem dòng sản phẩm",
    coreCapabilities: "Năng lực cốt lõi",
    trustedPartnerships: "Đối tác & Chứng nhận",
    coreStrengths: "Thế mạnh cốt lõi",
    productPortfolio: "Danh mục sản phẩm",
    modelsVerified: "mẫu đã xác minh",
    featuredCatalog: "Sản phẩm tiêu biểu",
    siblingNavLabel: "Chuyển danh mục sản phẩm",
    tagFacetLabel: "Ứng dụng & Nhãn",
    verifiedDatasheet: "Bảng thông số xác minh",
    relatedProductsHeading: "Sản phẩm liên quan",
    parameterMatrix: "Bảng so sánh thông số",
    modelColumn: "Mẫu mã",
    estPrefix: "Thành lập",
    addressLabel: "Địa chỉ",
    deliveryRegions: "Khu vực phục vụ & Giao hàng",
    productionWorkflow: "Quy trình sản xuất",
    buyerQa: "Câu hỏi thường gặp",
    directInquiry: "Liên hệ trực tiếp",
    checklistTitle: "Thông tin giúp báo giá nhanh và chính xác hơn",
    checklistItems: [
      "Mã sản phẩm / SKU, yêu cầu vật liệu hoặc hoàn thiện",
      "Kích thước, yêu cầu kỹ thuật chính và số lượng dự kiến",
      "Tiến độ giao hàng mong muốn hoặc yêu cầu OEM / ODM",
    ],
    emailLabel: "Email",
    phoneLabel: "Điện thoại",
    colParam: "Thông số",
    colValue: "Giá trị",
    colSource: "Chứng từ xác minh",
    caseStudiesEyebrow: "Dự án thực tế xác minh",
    caseOutcomeLabel: "Kết quả xác minh",
    caseDetailCta: "Xem mẫu liên quan",
    resourcesEyebrow: "Tài liệu kỹ thuật",
    downloadLabel: "Tải tài liệu",
    requestFileLabel: "Yêu cầu tài liệu",
    resellerPrompt: "Tìm kiếm hợp tác phân phối khu vực hoặc chính sách đại lý?",
    resellerCtaLabel: "Trở thành Đại lý",
    resourceCategories: {
      catalog: "Catalogue",
      datasheet: "Bảng thông số",
      cad: "Bản vẽ CAD",
      certificate: "Chứng nhận",
      manual: "Hướng dẫn",
    },
    testimonialsEyebrow: "Đánh giá từ khách hàng",
    mediaStoryEyebrow: "Câu chuyện sản xuất",
    bentoEyebrow: "Điểm nhấn kỹ thuật",
    articlesEyebrow: "Bài viết & Phân tích",
    articleReadMore: "Đọc bài viết",
    articleReadTimeSuffix: "phút đọc",
    articleEmptyTitle: "Bài viết chuyên sâu sắp ra mắt",
    articleEmptyDesc:
      "Các hướng dẫn chọn mẫu, phân tích ứng dụng và so sánh kỹ thuật đã xác minh sẽ xuất hiện tại đây.",
    articleFeaturedBadge: "Nổi bật",
    articleTocHeading: "Mục lục",
    articleAuthorPrefix: "Tác giả",
    articleUpdatedLabel: "Cập nhật",
    articleTakeawaysLabel: "Điểm chính",
    articleFaqEyebrow: "Giải đáp kỹ thuật",
    articleFaqHeading: "Câu hỏi thường gặp",
    articleRelatedEyebrow: "Mẫu mã đề cập",
    articleRelatedHeading: "Sản phẩm xác minh liên quan",
    articleSourcesHeading: "Tài liệu nguồn xác minh",
    articleBackFallback: "Quay lại danh sách bài viết",
    articleLayoutLabels: {
      "editorial-guide": "Hướng dẫn chuyên sâu",
      "case-deep-dive": "Phân tích dự án",
      "comparison-brief": "So sánh giải pháp",
      "product-spotlight": "Tiêu điểm sản phẩm",
    },
    dualTrackStandardKicker: "LUỒNG 01 · DANH MỤC TIÊU CHUẨN",
    dualTrackStandardTitle: "Chọn mẫu tiêu chuẩn sẵn có",
    dualTrackStandardDesc: "Tra cứu các mã sản phẩm đã xác minh, thông số kỹ thuật và dòng sản phẩm tiêu chuẩn.",
    dualTrackStandardCta: "Xem danh mục tiêu chuẩn",
    dualTrackOemKicker: "LUỒNG 02 · GIA CÔNG OEM / ODM",
    dualTrackOemTitle: "Gia công theo bản vẽ & OEM / ODM",
    dualTrackOemDesc: "Gửi bản vẽ STEP/PDF, yêu cầu vật liệu hoặc dung sai riêng để nhận báo giá từ nhà máy.",
    dualTrackOemCta: "Gửi yêu cầu OEM theo bản vẽ",
  },
};

/** 优先在尺寸分隔符处换行，保持单个数值完整。 */
function wrapMeasurement(value: string) {
  return value.split(/(?=×)|(?<=\/)/).map((part, index) => (
    <React.Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </React.Fragment>
  ));
}

const ZH_METRIC_UNIT_MAP: Record<string, string> = {
  countries: "个国家/地区",
  "countries & regions": "个国家/地区",
  "countries/regions": "个国家/地区",
  regions: "个地区",
  "batch tested": "批次全检",
  tested: "全检",
  inspection: "全检",
  days: "天",
  day: "天",
  "working days": "个工作日",
  "business days": "个工作日",
  weeks: "周",
  months: "个月",
  hours: "小时",
  hrs: "小时",
  years: "年",
  yrs: "年",
  sets: "套",
  set: "套",
  units: "台/套",
  unit: "台/套",
  "units/year": "台/年",
  "sets/year": "套/年",
  pcs: "件",
  pieces: "件",
  sqm: "㎡",
  "sq.m": "㎡",
  "m²": "㎡",
  m2: "㎡",
  clients: "家客户",
  customers: "家客户",
  projects: "项工程",
  engineers: "名工程师",
  employees: "名员工",
  staff: "名员工",
  lines: "条产线",
  "production lines": "条产线",
  patents: "项专利",
  certifications: "项认证",
  tons: "吨",
  mt: "吨",
};

/** 在中文站点展示量化指标单位时将共享单字段英文单位本地化，严禁改动任何数值事实。 */
function localizeDisplayMetricUnit(
  unit: string | undefined,
  locale: SupportedLocale
): string {
  const trimmed = (unit ?? "").trim();
  if (!trimmed || locale !== "zh") return trimmed;
  if (/[\u4e00-\u9fff]/.test(trimmed)) return trimmed;
  const normalized = trimmed.toLowerCase().replace(/\s+/g, " ");
  return ZH_METRIC_UNIT_MAP[normalized] ?? trimmed;
}

/** 根据显式语言、区块 ID 与内置询盘语种推断页面语言，确保中/英/越三语兜底零串语。 */
function inferPageLocale(
  blocks: StorefrontBlock[],
  explicitLocale?: string
): SupportedLocale {
  if (explicitLocale === "zh" || explicitLocale === "vi" || explicitLocale === "en") {
    return explicitLocale;
  }
  const rfqLocale = blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props?.locale;
  if (rfqLocale === "zh" || rfqLocale === "vi" || rfqLocale === "en") {
    return rfqLocale;
  }
  for (const b of blocks) {
    if (/(?:^|-)zh(?:-|$)/.test(b.blockId)) return "zh";
    if (/(?:^|-)vi(?:-|$)/.test(b.blockId)) return "vi";
    if (/(?:^|-)en(?:-|$)/.test(b.blockId)) return "en";
  }
  const firstText = String(
    blocks[0]?.props?.headline ??
      blocks[0]?.props?.heading ??
      blocks[0]?.props?.title ??
      ""
  );
  if (/[\u4e00-\u9fff]/.test(firstText)) return "zh";
  return "en";
}

/** 将内部来源路径与锚点格式化为面向买家的可读核验标识，避免泄露仓库目录或内部文件名。 */
function formatVerifiedSource(source: string, lang: SupportedLocale): string {
  const page = /#p(?:age)?[=:]?(\d+)/i.exec(source)?.[1];
  if (page) {
    if (lang === "zh") return `官方画册第 ${page} 页`;
    if (lang === "vi") return `Catalogue tr. ${page}`;
    return `Catalogue p. ${page}`;
  }
  const row = /#r(?:ow)?[=:]?(\d+)/i.exec(source)?.[1];
  if (row) {
    if (lang === "zh") return `核验规格表第 ${row} 行`;
    if (lang === "vi") return `Bảng thông số dòng ${row}`;
    return `Spec Sheet #${row}`;
  }
  if (/\.(?:xlsx?|csv)(?:$|[#@])/i.test(source)) {
    if (lang === "zh") return "核验规格表";
    if (lang === "vi") return "Bảng thông số xác minh";
    return "Verified Spec Sheet";
  }
  if (/\.(?:docx?|pdf)(?:$|[#@])/i.test(source)) {
    if (lang === "zh") return "核验产品手册";
    if (lang === "vi") return "Tài liệu sản phẩm";
    return "Product Datasheet";
  }
  if (lang === "zh") return "核验技术档案";
  if (lang === "vi") return "Hồ sơ kỹ thuật";
  return "Verified Dossier";
}

/** 将 WhatsApp 原始号码清洗为可点击的 wa.me 链接。 */
function buildWhatsappHref(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, "");
  return digits.length >= 6 ? `https://wa.me/${digits}` : null;
}

/** 判断图片对象是否具备有效的站内或远程路径。 */
function isValidBlockImage(img?: BlockImage): img is BlockImage {
  return Boolean(img && (img.src.startsWith("http") || img.src.startsWith("/")));
}

/** 判断单字符串媒体路径是否合法（站内 /media/* 或远程 http(s) 地址）。 */
function isValidMediaPath(src?: string): src is string {
  return Boolean(
    typeof src === "string" &&
      (src.startsWith("/") || src.startsWith("http://") || src.startsWith("https://"))
  );
}

/** 将响应式派生图片格式映射为 `<source type>` MIME 类型，未知格式返回 undefined。 */
function responsiveVariantMimeType(variant?: ResponsiveImageVariant): string | undefined {
  if (!variant) return undefined;
  const raw = (variant.format ?? "").trim().toLowerCase();
  const ext = variant.src.split(/[?#]/)[0]?.split(".").pop()?.toLowerCase() ?? "";
  const token = raw || ext;
  if (token === "webp") return "image/webp";
  if (token === "avif") return "image/avif";
  if (token === "jpeg" || token === "jpg") return "image/jpeg";
  if (token === "png") return "image/png";
  return undefined;
}

/** 构造 `<img>` 的宽度描述符 `srcSet` 列表，按宽度升序去重供浏览器择优加载。 */
function buildResponsiveSrcSet(
  image: BlockImage,
  resolveMedia: (path: string) => string
): string | undefined {
  const responsive = image.responsive;
  if (!responsive) return undefined;
  const candidates: Array<{ src: string; width: number }> = [];
  const push = (src: string | undefined, width: number | undefined) => {
    if (!isValidMediaPath(src) || typeof width !== "number" || width <= 0) return;
    const resolved = resolveMedia(src);
    if (candidates.some((entry) => entry.src === resolved)) return;
    candidates.push({ src: resolved, width: Math.round(width) });
  };
  push(responsive.thumbnail?.src, responsive.thumbnail?.width);
  push(responsive.mobile?.src, responsive.mobile?.width);
  push(responsive.desktop?.src, responsive.desktop?.width);
  push(image.src, image.width);
  if (candidates.length === 0) return undefined;
  candidates.sort((a, b) => a.width - b.width);
  return candidates.map((entry) => `${entry.src} ${entry.width}w`).join(", ");
}

/** 按页面语种返回统一的示意图徽章文案，防止装饰/生成图被误读为现场实拍。 */
function illustrationBadgeText(locale: SupportedLocale): string {
  if (locale === "zh") return "示意图";
  if (locale === "vi") return "Minh họa";
  return "Illustration";
}

interface ResponsivePictureProps {
  image: BlockImage;
  resolveMedia: (path: string) => string;
  locale: SupportedLocale;
  className?: string;
  pictureClassName?: string;
  sizes?: string;
  fetchPriority?: "high" | "low";
  loading?: "eager" | "lazy";
}

/**
 * 响应式媒体渲染辅助组件：
 * - 绑定 `responsive.mobile` 或 `responsive.desktop` 时输出语义化 `<picture>` + `<source>` + `srcSet`；
 * - 禁止对 `<picture>` 使用 `display: contents`，避免 `<source>` 泄漏进 CSS subgrid 行轨道引发叠字；
 * - 支持 `layoutFallback === "fit"` 无裁切适配与 `isIllustration` 示意图轻量标注；
 * - 未绑定响应式派生字段时完全透明回退到原始 `<img>`，保障存量站点零回归。
 */
function ResponsivePicture({
  image,
  resolveMedia,
  locale,
  className,
  pictureClassName,
  sizes,
  fetchPriority,
  loading,
}: ResponsivePictureProps) {
  const mediaAttrs = imageMediaAttrs(image);
  const mobile =
    image.responsive?.mobile && isValidMediaPath(image.responsive.mobile.src)
      ? image.responsive.mobile
      : undefined;
  const desktop =
    image.responsive?.desktop && isValidMediaPath(image.responsive.desktop.src)
      ? image.responsive.desktop
      : undefined;
  const hasResponsive = Boolean(mobile || desktop);
  const isFit = image.layoutFallback === "fit";
  const imgClassName = [className, isFit ? "object-contain sf-media-fit" : ""]
    .filter(Boolean)
    .join(" ") || undefined;
  const imgStyle: React.CSSProperties | undefined =
    mediaAttrs.style || isFit
      ? {
          ...(mediaAttrs.style ?? {}),
          ...(isFit ? { objectFit: "contain" as const } : {}),
        }
      : undefined;

  const fallbackAttrs = image.layoutFallback
    ? { "data-layout-fallback": image.layoutFallback }
    : {};
  const roleAttr = mediaAttrs["data-media-role"]
    ? { "data-media-role": mediaAttrs["data-media-role"] }
    : {};

  const srcSet = hasResponsive ? buildResponsiveSrcSet(image, resolveMedia) : undefined;
  const resolvedSizes = hasResponsive
    ? (sizes ?? "(max-width: 767px) 100vw, 50vw")
    : undefined;
  const fallbackSrc = resolveMedia(desktop?.src ?? image.src);
  const fallbackWidth = desktop?.width ?? image.width;
  const fallbackHeight = desktop?.height ?? image.height;

  const imgElement = (
    <img
      className={imgClassName}
      src={hasResponsive ? fallbackSrc : resolveMedia(image.src)}
      srcSet={srcSet}
      sizes={resolvedSizes}
      alt={image.alt}
      width={hasResponsive ? fallbackWidth : image.width}
      height={hasResponsive ? fallbackHeight : image.height}
      fetchPriority={fetchPriority}
      loading={loading}
      style={imgStyle}
      {...roleAttr}
      {...fallbackAttrs}
    />
  );

  const resolvedPictureClass = ["sf-responsive-picture", pictureClassName]
    .filter(Boolean)
    .join(" ");

  const mediaNode = hasResponsive ? (
    <picture className={resolvedPictureClass}>
      {mobile ? (
        <source
          media="(max-width: 767px)"
          srcSet={resolveMedia(mobile.src)}
          width={mobile.width}
          height={mobile.height}
          type={responsiveVariantMimeType(mobile)}
        />
      ) : null}
      {desktop ? (
        <source
          media="(min-width: 768px)"
          srcSet={resolveMedia(desktop.src)}
          width={desktop.width}
          height={desktop.height}
          type={responsiveVariantMimeType(desktop)}
        />
      ) : null}
      {imgElement}
    </picture>
  ) : (
    imgElement
  );

  if (!image.isIllustration && !image.caption) {
    return mediaNode;
  }

  return (
    <>
      {mediaNode}
      {image.isIllustration ? (
        <span
          className="sf-illustration-badge"
          data-illustration="true"
          style={{
            position: "absolute",
            right: "0.5rem",
            bottom: "0.5rem",
            zIndex: 2,
            padding: "0.15rem 0.5rem",
            fontSize: "0.72rem",
            lineHeight: 1.35,
            borderRadius: "999px",
            background: "rgba(15, 23, 42, 0.72)",
            color: "#F8FAFC",
            backdropFilter: "blur(4px)",
            pointerEvents: "none",
          }}
        >
          {illustrationBadgeText(locale)}
        </span>
      ) : null}
      {image.caption ? (
        <span
          className="sf-media-caption"
          style={{
            display: "block",
            marginTop: "0.35rem",
            fontSize: "0.78rem",
            opacity: 0.78,
          }}
        >
          {image.caption}
        </span>
      ) : null}
    </>
  );
}

/** 归一化文章自设计排版预设，确保非法或缺失值安全回退为 editorial-guide。 */
function normalizeArticleLayout(layout?: string): ArticleLayoutPreset {
  switch (layout) {
    case "editorial-guide":
    case "case-deep-dive":
    case "comparison-brief":
    case "product-spotlight":
      return layout;
    default:
      return "editorial-guide";
  }
}

/** 将 ISO 日期确定性地格式化为 UTC 展示日期，避免 SSR 与客户端时区水合差异。 */
function formatArticleDate(
  iso: string | undefined,
  locale: SupportedLocale
): { display: string; dateTime: string } | null {
  const trimmed = typeof iso === "string" ? iso.trim() : "";
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return { display: trimmed, dateTime: trimmed };
  }
  const isoDay = parsed.toISOString().slice(0, 10);
  const intlLocale = locale === "zh" ? "zh-CN" : locale === "vi" ? "vi-VN" : "en-US";
  try {
    const display = new Intl.DateTimeFormat(intlLocale, {
      year: "numeric",
      month: locale === "en" ? "short" : "numeric",
      day: "numeric",
      timeZone: "UTC",
    }).format(parsed);
    return { display, dateTime: isoDay };
  } catch {
    return { display: isoDay, dateTime: isoDay };
  }
}

/** 将正文按空行拆分为独立自然段，保障长文语义化分段排版。 */
function splitArticleParagraphs(body: string): string[] {
  if (!body) return [];
  return body
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** 为文章正文章节生成安全且稳定的页内目录锚点 ID。 */
function buildArticleSectionAnchor(blockId: string, sectionId: string, idx: number): string {
  const cleanSec = sectionId
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${blockId}-sec-${cleanSec || idx + 1}`;
}

/** 将文章核验来源标识清洗为面向买家的可读标签并去重，避免泄露仓库内部路径。 */
function formatArticleSourceRefs(refs: string[], lang: SupportedLocale): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of refs) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    let label: string;
    if (/^product[:/]/i.test(trimmed)) {
      const slug = trimmed.replace(/^product[:/]/i, "").trim();
      label =
        lang === "zh"
          ? `核验产品档案 · ${slug}`
          : lang === "vi"
            ? `Hồ sơ sản phẩm · ${slug}`
            : `Verified Product · ${slug}`;
    } else if (/^faq[:/]/i.test(trimmed)) {
      label =
        lang === "zh"
          ? "已核验买家问答库"
          : lang === "vi"
            ? "Kho câu hỏi xác minh"
            : "Verified Buyer FAQ";
    } else if (/^company(?::|$)/i.test(trimmed) || /^dossier[:/]company/i.test(trimmed)) {
      label =
        lang === "zh"
          ? "企业资质与工厂档案"
          : lang === "vi"
            ? "Hồ sơ năng lực doanh nghiệp"
            : "Verified Company Profile";
    } else if (
      /[\\/]/.test(trimmed) ||
      /\.(?:pdf|xlsx?|csv|docx?|json)(?:$|[#@])/i.test(trimmed)
    ) {
      label = formatVerifiedSource(trimmed, lang);
    } else {
      label = trimmed;
    }
    if (!seen.has(label)) {
      seen.add(label);
      result.push(label);
    }
  }
  return result;
}

/** 渲染核心优势与视觉占位卡片共用的轻量语义矢量图标，零外部图标库依赖。 */
function FeatureIconSvg({ name }: { name?: string }) {
  switch (name) {
    case "sparkles":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z" />
        </svg>
      );
    case "award":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="9" r="5.25" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.5 13.2L7 21l5-2.6L17 21l-1.5-7.8" />
        </svg>
      );
    case "globe":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" d="M3.6 9h16.8M3.6 15h16.8M12 3c2.6 2.5 4 5.6 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.6-4-9s1.4-6.5 4-9z" />
        </svg>
      );
    case "shield":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l7.5 3v5.6c0 4.6-3.1 8.6-7.5 9.9-4.4-1.3-7.5-5.3-7.5-9.9V6L12 3z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.2l2 2 4-4.2" />
        </svg>
      );
    case "layers":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.5L3.5 8 12 12.5 20.5 8 12 3.5zM3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5" />
        </svg>
      );
    case "bolt":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 2.5L5.5 13h6l-1 8.5L18.5 11h-6l1-8.5z" />
        </svg>
      );
    case "factory":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 20.5h18M4.5 20.5V9.5l5 3V9.5l5 3V6.5h5v14M8 16.5h1.5M13 16.5h1.5" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
        </svg>
      );
  }
}

/** 提取品牌或产品名称前两个字符用于无图视觉封面的几何徽标。 */
function shortMonogram(label: string): string {
  return (
    label
      .replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, "")
      .slice(0, 2)
      .toUpperCase() || "SF"
  );
}

const BLOCK_LABELS: Record<SupportedLocale, Record<string, string>> = {
  zh: {
    HeroMetricsBlock: "首屏主视觉",
    BrandLogoWallBlock: "合作品牌墙",
    FeatureHighlightsBlock: "核心优势",
    TopicIndexBlock: "专题应用索引",
    CategoryMatrixBlock: "产品系列目录",
    ProductShowcaseGridBlock: "产品展示网格",
    ProductSpecTableBlock: "规格参数表",
    ComparisonMatrixBlock: "参数对比矩阵",
    FactoryProofGalleryBlock: "工厂与资质实景",
    ProcessTimelineBlock: "制造交付流程",
    BuyerFaqAccordionBlock: "常见技术问答",
    RfqInquiryFormBlock: "在线询盘表单",
    CaseStudiesBlock: "工程应用案例",
    ResourceDownloadsBlock: "技术文档下载",
    TestimonialsBlock: "客户评价",
    MediaStoryBlock: "品牌工艺叙事",
    SplitLayoutBlock: "双栏槽位容器",
    BentoGridBlock: "Bento 亮点网格",
    ArticleListBlock: "文章与洞察列表",
    ArticleDetailBlock: "文章正文与排版",
  },
  en: {
    HeroMetricsBlock: "Hero Banner",
    BrandLogoWallBlock: "Brand & Partner Wall",
    FeatureHighlightsBlock: "Core Highlights",
    TopicIndexBlock: "Topic Index",
    CategoryMatrixBlock: "Category Matrix",
    ProductShowcaseGridBlock: "Product Showcase",
    ProductSpecTableBlock: "Specification Table",
    ComparisonMatrixBlock: "Comparison Matrix",
    FactoryProofGalleryBlock: "Factory & Certifications",
    ProcessTimelineBlock: "Production Process",
    BuyerFaqAccordionBlock: "Buyer FAQ",
    RfqInquiryFormBlock: "RFQ Inquiry Form",
    CaseStudiesBlock: "Case Studies",
    ResourceDownloadsBlock: "Technical Downloads",
    TestimonialsBlock: "Testimonials",
    MediaStoryBlock: "Media Story",
    SplitLayoutBlock: "Split Layout",
    BentoGridBlock: "Bento Grid",
    ArticleListBlock: "Articles & Insights",
    ArticleDetailBlock: "Article Detail",
  },
  vi: {
    HeroMetricsBlock: "Banner đầu trang",
    BrandLogoWallBlock: "Đối tác & Chứng nhận",
    FeatureHighlightsBlock: "Điểm mạnh cốt lõi",
    TopicIndexBlock: "Danh mục ứng dụng",
    CategoryMatrixBlock: "Danh mục sản phẩm",
    ProductShowcaseGridBlock: "Lưới trưng bày sản phẩm",
    ProductSpecTableBlock: "Bảng thông số kỹ thuật",
    ComparisonMatrixBlock: "Bảng so sánh thông số",
    FactoryProofGalleryBlock: "Nhà máy & Năng lực",
    ProcessTimelineBlock: "Quy trình sản xuất",
    BuyerFaqAccordionBlock: "Câu hỏi thường gặp",
    RfqInquiryFormBlock: "Biểu mẫu báo giá",
    CaseStudiesBlock: "Dự án tiêu biểu",
    ResourceDownloadsBlock: "Tài liệu kỹ thuật",
    TestimonialsBlock: "Đánh giá khách hàng",
    MediaStoryBlock: "Câu chuyện sản xuất",
    SplitLayoutBlock: "Bố cục hai cột",
    BentoGridBlock: "Lưới điểm nhấn Bento",
    ArticleListBlock: "Bài viết & Phân tích",
    ArticleDetailBlock: "Chi tiết bài viết",
  },
};

/** 解析区块的人类可读标签，供设计台悬浮框与面包屑直接展示。 */
function resolveBlockLabel(block: StorefrontBlock, locale: SupportedLocale): string {
  return BLOCK_LABELS[locale][block.blockType] ?? BLOCK_LABELS.en[block.blockType] ?? block.blockType;
}

/** 将白名单局部样式转换为纯净语义 CSS 类名，确保公开 HTML 零编辑器属性。 */
function localStyleClasses(localStyle?: BlockLocalStyle): string {
  if (!localStyle) return "";
  const classes: string[] = [];
  if (localStyle.paddingScale === "compact") classes.push("sf-block--pad-compact");
  else if (localStyle.paddingScale === "spacious") classes.push("sf-block--pad-spacious");
  if (localStyle.maxWidth === "narrow") classes.push("sf-block--width-narrow");
  else if (localStyle.maxWidth === "wide") classes.push("sf-block--width-wide");
  if (localStyle.align === "center") classes.push("sf-block--align-center");
  return classes.join(" ");
}

/** 为基础区块类名追加局部样式语义修饰类。 */
function withLocalClass(baseClass: string, localStyle?: BlockLocalStyle): string {
  const extra = localStyleClasses(localStyle);
  return extra ? `${baseClass} ${extra}` : baseClass;
}

/** 将受控遮罩透明度转换为行内 CSS 自定义属性，区间严格收敛在 0.55–0.92，兜底 WCAG AA 叠图文字对比度。 */
function localStyleInline(localStyle?: BlockLocalStyle): React.CSSProperties | undefined {
  if (
    typeof localStyle?.overlayOpacity === "number" &&
    Number.isFinite(localStyle.overlayOpacity)
  ) {
    const clamped = Math.min(0.92, Math.max(0.55, localStyle.overlayOpacity));
    return { "--sf-hero-overlay-opacity": String(clamped) } as React.CSSProperties;
  }
  return undefined;
}

/** 为指向联系页且尚未携带分流参数的链接补齐 `?intent=`，自动预选对应 RFQ 咨询类型。 */
function appendContactIntentQuery(href: string, intent: string): string {
  if (!href || /[?&]intent=/i.test(href)) return href;
  const [withoutHash, hash] = href.split("#");
  const separator = withoutHash.includes("?") ? "&" : "?";
  return `${withoutHash}${separator}intent=${encodeURIComponent(intent)}${hash ? `#${hash}` : ""}`;
}

/** 汇总单个区块的变体、色调、列数与画幅数据属性，并在预览设计台模式下通过 sfTarget 输出三层选区锚点。 */
function sectionAttrs(
  block: StorefrontBlock,
  inspectable = false,
  context?: {
    locale?: SupportedLocale;
    targetId?: string;
    canonicalKey?: string;
    parentTargetId?: string;
    slotName?: string;
  }
): Record<string, string | undefined> {
  const pres = block.presentation;
  const locale = context?.locale ?? "en";
  const targetAttrs = sfTarget(inspectable, {
    kind: "block",
    targetId: context?.targetId ?? block.blockId,
    blockId: block.blockId,
    canonicalKey: context?.canonicalKey ?? deriveCanonicalBlockKey(block.blockId, locale),
    targetType: block.blockType,
    label: resolveBlockLabel(block, locale),
    parentTargetId: context?.parentTargetId,
    slotName: context?.slotName,
    variant: pres?.variant ?? "default",
  });
  return {
    ...targetAttrs,
    ...(pres?.variant ? { "data-variant": pres.variant } : {}),
    ...(pres?.tone && pres.tone !== "default" ? { "data-tone": pres.tone } : {}),
    ...(pres?.columns ? { "data-columns": pres.columns } : {}),
    ...(pres?.mediaRatio && pres.mediaRatio !== "auto" ? { "data-media-ratio": pres.mediaRatio } : {}),
    ...(pres?.motion?.hover && pres.motion.hover !== "none"
      ? { "data-motion-hover": pres.motion.hover }
      : {}),
    ...(pres?.motion?.loop && pres.motion.loop !== "none"
      ? { "data-motion-loop": pres.motion.loop }
      : {}),
    ...(pres?.motion?.duration ? { "data-motion-duration": pres.motion.duration } : {}),
  };
}

/** 从首页各核验区块中提取真实、去重的视觉图片构造轮播素材；不足 2 张独立实拍图时返回空数组避免编造空屏。 */
function buildHomepageCarouselSlides(
  block: StorefrontBlock,
  hero: HeroProps,
  allBlocks: StorefrontBlock[],
  resolveHref: (href: string) => string,
  resolveMedia: (src: string) => string,
  ui: BlockUiCopy,
  locale: SupportedLocale
): HeroCarouselSlide[] {
  const validImg = (img?: BlockImage): BlockImage | undefined =>
    isValidBlockImage(img) ? { ...img, src: resolveMedia(img.src) } : undefined;

  if (hero.slides && hero.slides.length >= 2) {
    return hero.slides.slice(0, 6).map((s, idx) => {
      const id = s.id || `${block.blockId}-slide-${idx + 1}`;
      return {
        ...s,
        id,
        slideKey: s.slideKey || deriveCanonicalSlideKey(id, locale),
        ctaHref: resolveHref(s.ctaHref),
        ...(s.secondaryCtaHref ? { secondaryCtaHref: resolveHref(s.secondaryCtaHref) } : {}),
        ...(validImg(s.image) ? { image: validImg(s.image) } : {}),
      };
    });
  }

  const heroImg = validImg(hero.heroImage);
  const usedSrcs = new Set<string>(heroImg ? [heroImg.src] : []);
  const slides: HeroCarouselSlide[] = [
    {
      id: `${block.blockId}-slide-1`,
      slideKey: "slide-hero",
      eyebrow: hero.badge ?? hero.eyebrow ?? ui.verifiedManufacturer,
      headline: hero.headline,
      subheadline: hero.subheadline,
      ctaLabel: hero.primaryCtaLabel,
      ctaHref: resolveHref(hero.primaryCtaHref),
      secondaryCtaLabel: hero.secondaryCtaLabel,
      secondaryCtaHref: hero.secondaryCtaHref ? resolveHref(hero.secondaryCtaHref) : undefined,
      ...(heroImg ? { image: heroImg } : {}),
    },
  ];

  const factoryBlock = allBlocks.find((b) => b.blockType === "FactoryProofGalleryBlock")
    ?.props as unknown as FactoryProps | undefined;
  const categoryBlock = allBlocks.find((b) => b.blockType === "CategoryMatrixBlock")
    ?.props as unknown as CategoryProps | undefined;
  const showcaseBlock = allBlocks.find((b) => b.blockType === "ProductShowcaseGridBlock")
    ?.props as unknown as ShowcaseProps | undefined;
  const highlightsBlock = allBlocks.find((b) => b.blockType === "FeatureHighlightsBlock")
    ?.props as unknown as HighlightsProps | undefined;

  const factoryGallery = (factoryBlock?.gallery ?? [])
    .map((img) => validImg(img))
    .filter((img): img is BlockImage => Boolean(img && !usedSrcs.has(img.src)));

  if (factoryGallery[0] && slides.length < 4) {
    usedSrcs.add(factoryGallery[0].src);
    slides.push({
      id: `${block.blockId}-slide-factory-1`,
      slideKey: "slide-factory-1",
      eyebrow: factoryBlock?.eyebrow || ui.manufacturingQuality,
      headline: factoryBlock?.heading || ui.manufacturingFallbackTitle,
      subheadline:
        factoryBlock?.methodology ||
        (factoryBlock?.certifications?.length
          ? factoryBlock.certifications.join(" · ")
          : hero.subheadline),
      ctaLabel: ui.exploreCapabilities,
      ctaHref: resolveHref(hero.primaryCtaHref),
      image: factoryGallery[0],
    });
  }

  const showcaseProducts = showcaseBlock?.products ?? [];
  const categories = categoryBlock?.categories ?? [];

  if (factoryGallery[1] && slides.length < 4) {
    usedSrcs.add(factoryGallery[1].src);
    const appTags = Array.from(
      new Set(showcaseProducts.flatMap((prod) => prod.tags ?? []).filter(Boolean))
    ).slice(0, 3);
    slides.push({
      id: `${block.blockId}-slide-factory-2`,
      slideKey: "slide-factory-2",
      eyebrow: ui.applicationsEyebrow,
      headline:
        appTags.length > 0
          ? appTags.join(" · ")
          : highlightsBlock?.items?.[0]?.title || ui.applicationsFallbackTitle,
      subheadline:
        highlightsBlock?.items?.[0]?.description ||
        factoryBlock?.methodology ||
        hero.subheadline,
      ctaLabel: ui.exploreApplications,
      ctaHref: resolveHref(hero.secondaryCtaHref ?? hero.primaryCtaHref),
      image: factoryGallery[1],
    });
  }

  for (const prod of showcaseProducts) {
    if (slides.length >= 4) break;
    const img = validImg(prod.image);
    if (!img || usedSrcs.has(img.src)) continue;
    usedSrcs.add(img.src);
    const factLine = prod.keyFacts
      .slice(0, 2)
      .map((f) => `${f.label}: ${f.value}`)
      .join(" · ");
    slides.push({
      id: `${block.blockId}-slide-prod-${prod.slug}`,
      slideKey: `slide-prod-${prod.slug}`,
      eyebrow: [prod.categoryName, prod.sku].filter(Boolean).join(" · ") || ui.featuredSeries,
      headline: prod.name,
      subheadline: prod.summary || factLine || undefined,
      ctaLabel: ui.viewSpecifications,
      ctaHref: resolveHref(prod.href),
      image: img,
    });
  }

  for (const cat of categories) {
    if (slides.length >= 4) break;
    const img = validImg(cat.coverImage);
    if (!img || usedSrcs.has(img.src)) continue;
    const catHref = resolveHref(cat.href);
    if (slides.some((s) => s.ctaHref === catHref)) continue;
    usedSrcs.add(img.src);
    slides.push({
      id: `${block.blockId}-slide-cat-${cat.slug}`,
      slideKey: `slide-cat-${cat.slug}`,
      eyebrow: ui.productRange,
      headline: cat.name,
      subheadline: cat.description || undefined,
      ctaLabel: ui.exploreSeries,
      ctaHref: catHref,
      image: img,
    });
  }

  // 严格要求至少 2 张独立核验实拍图才启用自动轮播，禁止在无图站点编造文字空屏
  return usedSrcs.size >= 2 && slides.length >= 2 ? slides : [];
}

/** 自动从产品目录的 keyFacts 与 tags 推导高区分度可点击筛选属性组，适用于任意行业。 */
function deriveShowcaseFacets(
  products: ShowcaseProps["products"],
  tagGroupLabel: string
): ShowcaseFacetGroup[] {
  if (products.length < 2) return [];
  const total = products.length;
  const groups: ShowcaseFacetGroup[] = [];

  const byFactLabel = new Map<string, Map<string, number>>();
  for (const prod of products) {
    const seenInProd = new Set<string>();
    for (const fact of prod.keyFacts) {
      const label = fact.label.trim();
      const val = fact.value.trim();
      if (!label || !val || val.length > 34) continue;
      const key = `${label}::${val}`;
      if (seenInProd.has(key)) continue;
      seenInProd.add(key);
      let map = byFactLabel.get(label);
      if (!map) {
        map = new Map<string, number>();
        byFactLabel.set(label, map);
      }
      map.set(val, (map.get(val) ?? 0) + 1);
    }
  }

  const rankedLabels = [...byFactLabel.entries()]
    .map(([label, valMap]) => {
      const candidates = [...valMap.entries()]
        .filter(([, count]) => count >= 1 && count < total)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const multiHitCount = candidates.filter(([, count]) => count >= 2).length;
      return { label, candidates, multiHitCount };
    })
    .filter((entry) => entry.candidates.length >= 2 && entry.candidates.length <= 12)
    .sort((a, b) => b.multiHitCount - a.multiHitCount || a.candidates.length - b.candidates.length);

  for (const entry of rankedLabels.slice(0, 2)) {
    groups.push({
      label: entry.label,
      values: entry.candidates.slice(0, 5).map(([value, count]) => ({ value, count })),
    });
  }

  if (groups.length < 2) {
    const tagCounts = new Map<string, number>();
    for (const prod of products) {
      for (const tag of new Set(prod.tags.map((t) => t.trim()).filter((t) => t && t.length <= 30))) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
    const tagEntries = [...tagCounts.entries()]
      .filter(([, count]) => count >= 1 && count < total)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 6);
    if (tagEntries.length >= 2) {
      groups.push({
        label: tagGroupLabel,
        values: tagEntries.map(([value, count]) => ({ value, count })),
      });
    }
  }

  return groups;
}

/** 按区块协议顺序渲染客户独立站语义化 SSR 区块，平台托管端与独立导出站共用同一源码。 */
export function BlockRenderer({
  blocks,
  sections,
  linkPrefix = "",
  mediaPrefix = "",
  inspectable = false,
  locale,
  tenantId,
  heroVariant,
  heroCarousel,
  pageType,
  mediaFrame,
  motionProfile,
}: {
  blocks: StorefrontBlock[];
  sections?: Record<string, React.ReactNode>;
  linkPrefix?: string;
  mediaPrefix?: string;
  inspectable?: boolean;
  locale?: string;
  tenantId?: string;
  heroVariant?: string;
  heroCarousel?: boolean;
  pageType?: string;
  mediaFrame?: string;
  motionProfile?: "none" | "subtle" | "editorial" | "expressive";
}) {
  const pageLocale = inferPageLocale(blocks, locale);
  const ui = BLOCK_UI[pageLocale];
  const resolvedTenantId =
    tenantId ??
    String(blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props?.tenantId ?? "");

  /** 为多租户本地预览路径自动补齐站点路由前缀。 */
  const resolveHref = (href: string) =>
    href.startsWith("/") && linkPrefix ? `${linkPrefix}${href}` : href;

  /** 将 /media/* 静态资源解析到当前站点工作区媒体路由。 */
  const resolveMedia = (src: string) =>
    src.startsWith("/media/") && mediaPrefix ? `${mediaPrefix}${src}` : src;

  // 若产品详情首屏已渲染交互图库，规格表区块不再重复平铺同一组图片
  let heroRenderedGallerySrcs = new Set<string>();

  /** 渲染单个区块实例，支持双层受控容器槽位递归（depth < 2），确保托管端与导出端完全同源。 */
  const renderBlock = (
    block: StorefrontBlock,
    index: number,
    depth = 0,
    parentTargetId?: string,
    slotName?: string,
    parentCanonicalKey?: string
  ): React.ReactNode => {
        const ownCanonicalKey =
          block.canonicalKey?.trim() || deriveCanonicalBlockKey(block.blockId, pageLocale);
        const blockTargetId =
          parentTargetId && slotName
            ? `${parentTargetId}/slots.${slotName}/${block.blockId}`
            : block.blockId;
        const blockCanonicalKey =
          parentCanonicalKey && slotName
            ? `${parentCanonicalKey}/slots.${slotName}/${ownCanonicalKey}`
            : ownCanonicalKey;
        const blockStyle = localStyleInline(block.localStyle);
        const blockStyleProp = blockStyle ? { style: blockStyle } : {};
        const presAttrs = sectionAttrs(block, inspectable, {
          locale: pageLocale,
          targetId: blockTargetId,
          canonicalKey: blockCanonicalKey,
          parentTargetId,
          slotName,
        });

        if (depth === 0 && sections && Object.hasOwn(sections, block.blockId)) {
          const section = sections[block.blockId];
          if (!section) return null;
          const localCls = localStyleClasses(block.localStyle);
          if (inspectable || Object.keys(presAttrs).length > 0 || localCls || blockStyle) {
            const wrapperClass = [!inspectable ? "sf-section-override" : "", localCls]
              .filter(Boolean)
              .join(" ");
            return (
              <div
                key={block.blockId}
                className={wrapperClass || undefined}
                {...blockStyleProp}
                {...presAttrs}
              >
                {section}
              </div>
            );
          }
          return <React.Fragment key={block.blockId}>{section}</React.Fragment>;
        }
        const HeadingTag = depth === 0 && index === 0 ? "h1" : depth > 0 ? "h3" : "h2";

        switch (block.blockType) {
          case "HeroMetricsBlock": {
            const p = block.props as unknown as HeroProps;
            const effectiveVariant = block.presentation?.variant ?? heroVariant ?? "split";
            const visibleMetrics = p.showMetrics === false ? [] : p.metrics;
            const isHomepageHero =
              index === 0 && (pageType === "home" || block.blockId.startsWith("home-"));
            const isProductDetailHero =
              index === 0 && (pageType === "product-detail" || block.blockId.startsWith("prod-"));
            const isInnerPageHero =
              index === 0 &&
              (pageType === "industry-feature" ||
                pageType === "about" ||
                block.blockId.startsWith("industry-") ||
                block.blockId.startsWith("about-"));
            const innerHeroMod = isInnerPageHero ? " sf-hero-inner-page" : "";

            const isExplicitCarouselVariant =
              effectiveVariant === "carousel-fullbleed" ||
              effectiveVariant === "carousel-thumbs";
            const isDedicatedNonCarouselVariant =
              effectiveVariant === "catalog-search" ||
              effectiveVariant === "inline-rfq" ||
              effectiveVariant === "tabbed-category" ||
              effectiveVariant === "oem-dual-track" ||
              effectiveVariant === "bento-showcase" ||
              effectiveVariant === "editorial-fullbleed" ||
              effectiveVariant === "centered" ||
              effectiveVariant === "banner";

            const allowCarousel =
              p.carouselMode === "off"
                ? false
                : isExplicitCarouselVariant || p.carouselMode === "on"
                  ? true
                  : isDedicatedNonCarouselVariant
                    ? false
                    : isHomepageHero
                      ? heroCarousel === true ||
                        (heroCarousel !== false &&
                          (effectiveVariant === "industrial-spec" || effectiveVariant === "carousel"))
                      : heroCarousel !== false && Array.isArray(p.slides) && p.slides.length >= 2;
            const rawCarouselSlides = allowCarousel
              ? buildHomepageCarouselSlides(
                  block,
                  p,
                  blocks,
                  resolveHref,
                  resolveMedia,
                  ui,
                  pageLocale
                )
              : [];
            const fallbackSingleSlide: HeroCarouselSlide = {
              id: `${block.blockId}-slide-1`,
              slideKey: "slide-hero",
              eyebrow: p.badge ?? p.eyebrow ?? ui.verifiedManufacturer,
              headline: p.headline,
              subheadline: p.subheadline,
              ctaLabel: p.primaryCtaLabel,
              ctaHref: resolveHref(p.primaryCtaHref),
              secondaryCtaLabel: p.secondaryCtaLabel,
              secondaryCtaHref: p.secondaryCtaHref ? resolveHref(p.secondaryCtaHref) : undefined,
              ...(isValidBlockImage(p.heroImage)
                ? { image: { ...p.heroImage, src: resolveMedia(p.heroImage.src) } }
                : {}),
            };
            const carouselSlides =
              rawCarouselSlides.length >= 2
                ? rawCarouselSlides
                : isExplicitCarouselVariant
                  ? [fallbackSingleSlide]
                  : [];

            if (carouselSlides.length >= 2 || (isExplicitCarouselVariant && carouselSlides.length >= 1)) {
              const carouselModeProp =
                effectiveVariant === "carousel-fullbleed"
                  ? "fullbleed"
                  : effectiveVariant === "carousel-thumbs"
                    ? "thumbs"
                    : "default";
              const carouselSectionCls =
                effectiveVariant === "carousel-fullbleed"
                  ? "sf-hero sf-hero-carousel-section sf-hero-carousel-fullbleed"
                  : effectiveVariant === "carousel-thumbs"
                    ? "sf-hero sf-hero-carousel-section sf-hero-carousel-thumbs"
                    : "sf-hero sf-hero-carousel-section";
              return (
                <section
                  key={block.blockId}
                  className={withLocalClass(carouselSectionCls, block.localStyle)}
                  data-hero-archetype={effectiveVariant}
                  {...blockStyleProp}
                  {...presAttrs}
                >
                  <HeroCarouselClient
                    slides={carouselSlides}
                    zh={pageLocale === "zh"}
                    locale={pageLocale}
                    mediaFrame={mediaFrame}
                    showCollectionLinks={false}
                    secondaryCtaLabel={p.secondaryCtaLabel}
                    inspectable={inspectable}
                    blockId={blockTargetId}
                    canonicalKey={blockCanonicalKey}
                    carouselIntervalMs={p.carouselIntervalMs}
                    mode={carouselModeProp}
                  />
                  {visibleMetrics.length > 0 ? (
                    <div className="sf-hero-kpi-wrap">
                      <div className="sf-container">
                        <dl
                          className="sf-metrics-grid sf-metrics-strip"
                          data-metric-count={String(visibleMetrics.length)}
                        >
                          {visibleMetrics.map((m) => {
                            const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                            return (
                              <div
                                key={`${m.label}-${m.value}`}
                                className="sf-metric-card"
                              >
                                <dt>{m.label}</dt>
                                <dd>
                                  {wrapMeasurement(String(m.value))}
                                  {unitText ? (
                                    <span className="sf-metric-unit"> {unitText}</span>
                                  ) : null}
                                </dd>
                              </div>
                            );
                          })}
                        </dl>
                      </div>
                    </div>
                  ) : null}
                </section>
              );
            }

            // 产品详情页收集 heroImage + galleryImages + 规格表 gallery 作为首屏交互图库
            const productGallery: BlockImage[] = [];
            if (isProductDetailHero) {
              const seenSrc = new Set<string>();
              const specBlockProps = blocks.find((b) => b.blockType === "ProductSpecTableBlock")
                ?.props as unknown as SpecTableProps | undefined;
              const candidates = [
                p.heroImage,
                ...(p.galleryImages ?? []),
                ...(specBlockProps?.gallery ?? []),
              ];
              for (const img of candidates) {
                if (!isValidBlockImage(img)) continue;
                const resolvedSrc = resolveMedia(img.src);
                if (seenSrc.has(resolvedSrc)) continue;
                seenSrc.add(resolvedSrc);
                productGallery.push({ ...img, src: resolvedSrc });
              }
              heroRenderedGallerySrcs = seenSrc;
            }

            const hasValidImage = isProductDetailHero
              ? productGallery.length > 0
              : isValidBlockImage(p.heroImage);

            // 无图首屏（非 centered）从页面已有核验事实填充右侧能力聚光面板，避免桌面端右侧大片留空
            let spotlightHighlights = p.highlights ?? [];
            if (
              p.showSpotlight !== false &&
              !hasValidImage &&
              spotlightHighlights.length === 0 &&
              (p.showSpotlight === true || effectiveVariant !== "centered")
            ) {
              const hlBlock = blocks.find((b) => b.blockType === "FeatureHighlightsBlock")
                ?.props as unknown as HighlightsProps | undefined;
              const catBlock = blocks.find((b) => b.blockType === "CategoryMatrixBlock")
                ?.props as unknown as CategoryProps | undefined;
              const facBlock = blocks.find((b) => b.blockType === "FactoryProofGalleryBlock")
                ?.props as unknown as FactoryProps | undefined;
              spotlightHighlights = Array.from(
                new Set(
                  [
                    ...(hlBlock?.items ?? []).slice(0, 4).map((i) => i.title),
                    ...(catBlock?.categories ?? []).slice(0, 3).map((c) => c.name),
                    ...(facBlock?.certifications ?? []).slice(0, 3),
                  ].filter(Boolean)
                )
              ).slice(0, 4);
            }

            const hasSpotlight =
              p.showSpotlight !== false && !hasValidImage && spotlightHighlights.length > 0;

            // 架构 1: Bento 网格首屏（非产品详情页专用，左侧主视觉卡片 + 右上实拍舞台 + 右下双指标格）
            if (!isProductDetailHero && effectiveVariant === "bento-showcase") {
              const bentoMetrics = visibleMetrics.slice(0, 2);
              const extraMetrics = visibleMetrics.slice(2);
              return (
                <section
                  key={block.blockId}
                  className={withLocalClass(
                    (hasValidImage
                      ? "sf-hero sf-hero-bento-section has-hero-image"
                      : "sf-hero sf-hero-bento-section") + innerHeroMod,
                    block.localStyle
                  )}
                  data-hero-archetype="bento-showcase"
                  {...blockStyleProp}
                  {...presAttrs}
                >
                  <div className="sf-container sf-hero-inner">
                    <div className="sf-hero-bento-grid">
                      <div className="sf-hero-bento-main sf-hero-copy">
                        {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                        <HeadingTag className="sf-hero-title">{p.headline}</HeadingTag>
                        {p.subheadline ? (
                          <p className="sf-hero-lead">{p.subheadline}</p>
                        ) : null}
                        <div className="sf-cta-row">
                          <a className="sf-btn" href={resolveHref(p.primaryCtaHref)}>
                            {p.primaryCtaLabel}
                          </a>
                          {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                            <a
                              className="sf-btn sf-btn-secondary"
                              href={resolveHref(p.secondaryCtaHref)}
                            >
                              {p.secondaryCtaLabel}
                            </a>
                          ) : null}
                        </div>
                        {p.collectionLinks?.length ? (
                          <nav className="sf-collection-links" aria-label={p.secondaryCtaLabel}>
                            {p.collectionLinks.map((link) => (
                              <a key={link.href} href={resolveHref(link.href)}>
                                {link.label}
                                <small>
                                  ({link.count}) <span aria-hidden="true">↗</span>
                                </small>
                              </a>
                            ))}
                          </nav>
                        ) : null}
                      </div>

                      <div className="sf-hero-bento-side">
                        {hasValidImage && p.heroImage ? (
                          <div
                            className="sf-hero-bento-visual sf-hero-media"
                            data-layout-fallback={p.heroImage.layoutFallback}
                          >
                            <ResponsivePicture
                              image={p.heroImage}
                              resolveMedia={resolveMedia}
                              locale={pageLocale}
                              sizes="(max-width: 767px) 100vw, 50vw"
                              fetchPriority={index === 0 ? "high" : undefined}
                              loading={index === 0 ? undefined : "lazy"}
                            />
                            {p.featuredLink ? (
                              <a
                                className="sf-hero-product"
                                href={resolveHref(p.featuredLink.href)}
                              >
                                {p.featuredLink.sku ? <span>{p.featuredLink.sku}</span> : null}
                                {p.featuredLink.label}
                                <span aria-hidden="true">→</span>
                              </a>
                            ) : null}
                          </div>
                        ) : hasSpotlight ? (
                          <aside
                            className="sf-hero-spotlight"
                            aria-label={p.spotlightTitle ?? ui.coreCapabilities}
                          >
                            <div className="sf-spotlight-head">
                              <span className="sf-spotlight-icon">
                                <FeatureIconSvg name="layers" />
                              </span>
                              <span>{p.spotlightTitle ?? ui.coreCapabilities}</span>
                            </div>
                            <ul className="sf-spotlight-list">
                              {spotlightHighlights.map((item) => (
                                <li key={item}>
                                  <span className="sf-spotlight-dot" aria-hidden="true" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          </aside>
                        ) : null}

                        {bentoMetrics.length > 0 ? (
                          <dl className="sf-hero-bento-kpis">
                            {bentoMetrics.map((m) => {
                              const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                              return (
                                <div key={`${m.label}-${m.value}`} className="sf-metric-card sf-bento-kpi-tile">
                                  <dt>{m.label}</dt>
                                  <dd>
                                    {wrapMeasurement(String(m.value))}
                                    {unitText ? <span className="sf-metric-unit"> {unitText}</span> : null}
                                  </dd>
                                </div>
                              );
                            })}
                          </dl>
                        ) : null}
                      </div>
                    </div>

                    {extraMetrics.length > 0 ? (
                      <dl className="sf-metrics-grid sf-bento-extra-metrics">
                        {extraMetrics.map((m) => {
                          const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                          return (
                            <div key={`${m.label}-${m.value}`} className="sf-metric-card">
                              <dt>{m.label}</dt>
                              <dd>
                                {wrapMeasurement(String(m.value))}
                                {unitText ? <span className="sf-metric-unit"> {unitText}</span> : null}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    ) : null}
                  </div>
                </section>
              );
            }

            // 架构 2: 全幅编辑画册首屏（底置排版主视觉 + 右侧竖排系列导航/核验指标）
            if (!isProductDetailHero && effectiveVariant === "editorial-fullbleed") {
              return (
                <section
                  key={block.blockId}
                  className={withLocalClass(
                    (hasValidImage
                      ? "sf-hero sf-hero-fullbleed-section has-hero-image"
                      : "sf-hero sf-hero-fullbleed-section") + innerHeroMod,
                    block.localStyle
                  )}
                  data-hero-archetype="editorial-fullbleed"
                  {...blockStyleProp}
                  {...presAttrs}
                >
                  {hasValidImage && p.heroImage ? (
                    <ResponsivePicture
                      image={p.heroImage}
                      resolveMedia={resolveMedia}
                      locale={pageLocale}
                      className="sf-fullbleed-bg"
                      pictureClassName="sf-fullbleed-picture"
                      sizes="100vw"
                      fetchPriority={index === 0 ? "high" : undefined}
                      loading={index === 0 ? undefined : "lazy"}
                    />
                  ) : (
                    <div className="sf-carousel-architectural-bg" aria-hidden="true" />
                  )}
                  <div className="sf-fullbleed-scrim" aria-hidden="true" />
                  <div className="sf-container sf-fullbleed-inner">
                    <div className="sf-fullbleed-copy">
                      {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                      <HeadingTag className="sf-hero-title">{p.headline}</HeadingTag>
                      {p.subheadline ? (
                        <p className="sf-hero-lead">{p.subheadline}</p>
                      ) : null}
                      <div className="sf-cta-row">
                        <a className="sf-btn" href={resolveHref(p.primaryCtaHref)}>
                          {p.primaryCtaLabel}
                        </a>
                        {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                          <a
                            className="sf-btn sf-btn-secondary"
                            href={resolveHref(p.secondaryCtaHref)}
                          >
                            {p.secondaryCtaLabel}
                          </a>
                        ) : null}
                      </div>
                    </div>

                    {(p.collectionLinks?.length || visibleMetrics.length > 0) ? (
                      <div className="sf-fullbleed-rail">
                        {p.collectionLinks?.length ? (
                          <nav className="sf-fullbleed-collections" aria-label={p.secondaryCtaLabel}>
                            {p.collectionLinks.map((link) => (
                              <a key={link.href} href={resolveHref(link.href)}>
                                <span>{link.label}</span>
                                <small>
                                  ({link.count}) <span aria-hidden="true">↗</span>
                                </small>
                              </a>
                            ))}
                          </nav>
                        ) : (
                          <dl className="sf-fullbleed-metrics">
                            {visibleMetrics.slice(0, 3).map((m) => {
                              const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                              return (
                                <div key={`${m.label}-${m.value}`} className="sf-fullbleed-metric-item">
                                  <dt>{m.label}</dt>
                                  <dd>
                                    {wrapMeasurement(String(m.value))}
                                    {unitText ? <span className="sf-metric-unit"> {unitText}</span> : null}
                                  </dd>
                                </div>
                              );
                            })}
                          </dl>
                        )}
                      </div>
                    ) : null}
                  </div>
                  {p.collectionLinks?.length && visibleMetrics.length > 0 ? (
                    <div className="sf-fullbleed-kpi-bar">
                      <div className="sf-container">
                        <dl className="sf-metrics-grid">
                          {visibleMetrics.map((m) => {
                            const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                            return (
                              <div key={`${m.label}-${m.value}`} className="sf-metric-card">
                                <dt>{m.label}</dt>
                                <dd>
                                  {wrapMeasurement(String(m.value))}
                                  {unitText ? <span className="sf-metric-unit"> {unitText}</span> : null}
                                </dd>
                              </div>
                            );
                          })}
                        </dl>
                      </div>
                    </div>
                  ) : null}
                </section>
              );
            }

            // 架构 3: 居中对称全景首屏（居中排版标题与双按钮 + 底部宽幅全景实拍横幅）
            if (!isProductDetailHero && effectiveVariant === "centered") {
              return (
                <section
                  key={block.blockId}
                  className={withLocalClass(
                    (hasValidImage
                      ? "sf-hero sf-hero-centered-section has-hero-image"
                      : "sf-hero sf-hero-centered-section") + innerHeroMod,
                    block.localStyle
                  )}
                  data-hero-archetype="centered"
                  {...blockStyleProp}
                  {...presAttrs}
                >
                  <div className="sf-container sf-hero-inner sf-hero-centered-stack">
                    <div className="sf-hero-copy sf-hero-centered-copy">
                      {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                      <HeadingTag className="sf-hero-title">{p.headline}</HeadingTag>
                      {p.subheadline ? (
                        <p className="sf-hero-lead">{p.subheadline}</p>
                      ) : null}
                      <div className="sf-cta-row">
                        <a className="sf-btn" href={resolveHref(p.primaryCtaHref)}>
                          {p.primaryCtaLabel}
                        </a>
                        {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                          <a
                            className="sf-btn sf-btn-secondary"
                            href={resolveHref(p.secondaryCtaHref)}
                          >
                            {p.secondaryCtaLabel}
                          </a>
                        ) : null}
                      </div>
                      {p.collectionLinks?.length ? (
                        <nav className="sf-collection-links" aria-label={p.secondaryCtaLabel}>
                          {p.collectionLinks.map((link) => (
                            <a key={link.href} href={resolveHref(link.href)}>
                              {link.label}
                              <small>
                                ({link.count}) <span aria-hidden="true">↗</span>
                              </small>
                            </a>
                          ))}
                        </nav>
                      ) : null}
                    </div>

                    {hasValidImage && p.heroImage ? (
                      <div
                        className="sf-hero-panorama sf-hero-media"
                        data-layout-fallback={p.heroImage.layoutFallback}
                      >
                        <ResponsivePicture
                          image={p.heroImage}
                          resolveMedia={resolveMedia}
                          locale={pageLocale}
                          sizes="100vw"
                          fetchPriority={index === 0 ? "high" : undefined}
                          loading={index === 0 ? undefined : "lazy"}
                        />
                        {p.featuredLink ? (
                          <a
                            className="sf-hero-product"
                            href={resolveHref(p.featuredLink.href)}
                          >
                            {p.featuredLink.sku ? <span>{p.featuredLink.sku}</span> : null}
                            {p.featuredLink.label}
                            <span aria-hidden="true">→</span>
                          </a>
                        ) : null}
                      </div>
                    ) : null}

                    {visibleMetrics.length > 0 ? (
                      <dl className="sf-metrics-grid">
                        {visibleMetrics.map((m) => {
                          const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                          return (
                            <div key={`${m.label}-${m.value}`} className="sf-metric-card">
                              <dt>{m.label}</dt>
                              <dd>
                                {wrapMeasurement(String(m.value))}
                                {unitText ? <span className="sf-metric-unit"> {unitText}</span> : null}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    ) : null}
                  </div>
                </section>
              );
            }

            // 架构 4: SKU 与参数直搜首屏（首屏型号/参数直搜框 + 热门分类直达胶囊）
            if (!isProductDetailHero && effectiveVariant === "catalog-search") {
              const showcaseBlockProps = blocks.find(
                (b) => b.blockType === "ProductShowcaseGridBlock"
              )?.props as unknown as ShowcaseProps | undefined;
              const categoryBlockProps = blocks.find(
                (b) => b.blockType === "CategoryMatrixBlock"
              )?.props as unknown as CategoryProps | undefined;
              const searchableItems: HeroSearchableProductItem[] = (
                showcaseBlockProps?.products ?? []
              ).map((prod) => ({
                slug: prod.slug,
                sku: prod.sku,
                name: prod.name,
                categoryName: prod.categoryName,
                summary: prod.summary,
                specLine: prod.keyFacts
                  .slice(0, 2)
                  .map((f) => `${f.label}: ${f.value}`)
                  .join(" · "),
                href: resolveHref(prod.href),
              }));
              const hotLinks =
                p.collectionLinks && p.collectionLinks.length > 0
                  ? p.collectionLinks.map((l) => ({
                      label: l.label,
                      href: resolveHref(l.href),
                      count: l.count,
                    }))
                  : (categoryBlockProps?.categories ?? []).slice(0, 5).map((cat) => ({
                      label: cat.name,
                      href: resolveHref(cat.href),
                      count: cat.productCount,
                    }));
              const catalogAnchorHref =
                hotLinks[0]?.href ??
                (p.secondaryCtaHref ? resolveHref(p.secondaryCtaHref) : "#catalog");

              return (
                <section
                  key={block.blockId}
                  className={withLocalClass(
                    (hasValidImage
                      ? "sf-hero sf-hero-catalog-search-section has-hero-image"
                      : "sf-hero sf-hero-catalog-search-section") + innerHeroMod,
                    block.localStyle
                  )}
                  data-hero-archetype="catalog-search"
                  {...blockStyleProp}
                  {...presAttrs}
                >
                  <div className="sf-container sf-hero-inner">
                    <div className={hasValidImage ? "sf-hero-split has-visual" : "sf-hero-split"}>
                      <div className="sf-hero-copy">
                        {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                        <HeadingTag className="sf-hero-title">{p.headline}</HeadingTag>
                        {p.subheadline ? (
                          <p className="sf-hero-lead">{p.subheadline}</p>
                        ) : null}
                        <HeroCatalogSearchClient
                          items={searchableItems}
                          hotLinks={hotLinks}
                          catalogHref={catalogAnchorHref}
                          locale={pageLocale}
                        />
                        <div className="sf-cta-row">
                          <a className="sf-btn" href={resolveHref(p.primaryCtaHref)}>
                            {p.primaryCtaLabel}
                          </a>
                          {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                            <a
                              className="sf-btn sf-btn-secondary"
                              href={resolveHref(p.secondaryCtaHref)}
                            >
                              {p.secondaryCtaLabel}
                            </a>
                          ) : null}
                        </div>
                      </div>

                      {hasValidImage && p.heroImage ? (
                        <div
                          className="sf-hero-media"
                          data-layout-fallback={p.heroImage.layoutFallback}
                        >
                          <ResponsivePicture
                            image={p.heroImage}
                            resolveMedia={resolveMedia}
                            locale={pageLocale}
                            sizes="(max-width: 767px) 100vw, 45vw"
                            fetchPriority={index === 0 ? "high" : undefined}
                            loading={index === 0 ? undefined : "lazy"}
                          />
                          {p.featuredLink ? (
                            <a
                              className="sf-hero-product"
                              href={resolveHref(p.featuredLink.href)}
                            >
                              {p.featuredLink.sku ? <span>{p.featuredLink.sku}</span> : null}
                              {p.featuredLink.label}
                              <span aria-hidden="true">→</span>
                            </a>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {visibleMetrics.length > 0 ? (
                      <dl
                        className="sf-metrics-grid sf-metrics-strip"
                        data-metric-count={String(visibleMetrics.length)}
                      >
                        {visibleMetrics.map((m) => {
                          const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                          return (
                            <div key={`${m.label}-${m.value}`} className="sf-metric-card">
                              <dt>{m.label}</dt>
                              <dd>
                                {wrapMeasurement(String(m.value))}
                                {unitText ? <span className="sf-metric-unit"> {unitText}</span> : null}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    ) : null}
                  </div>
                </section>
              );
            }

            // 架构 5: 首屏嵌入式快速询价（左价值主张与核验背书 + 右侧蜜罐保护快速询盘卡）
            if (!isProductDetailHero && effectiveVariant === "inline-rfq") {
              const pageRfqProps = blocks.find((b) => b.blockType === "RfqInquiryFormBlock")
                ?.props as unknown as RfqProps | undefined;
              const inlineSubmitEndpoint = linkPrefix.startsWith("/preview/")
                ? `${linkPrefix}/inquiries`
                : pageRfqProps?.submitEndpoint || "/api/inquiries";
              const inlineTenantId = resolvedTenantId || pageRfqProps?.tenantId || "";
              const proofBullets =
                spotlightHighlights.length > 0
                  ? spotlightHighlights
                  : (
                      (
                        blocks.find((b) => b.blockType === "FactoryProofGalleryBlock")?.props as
                          | FactoryProps
                          | undefined
                      )?.certifications ?? []
                    ).slice(0, 4);

              return (
                <section
                  key={block.blockId}
                  className={withLocalClass(
                    "sf-hero sf-hero-inline-rfq-section" + innerHeroMod,
                    block.localStyle
                  )}
                  data-hero-archetype="inline-rfq"
                  {...blockStyleProp}
                  {...presAttrs}
                >
                  <div className="sf-container sf-hero-inner">
                    <div className="sf-hero-inline-rfq-grid">
                      <div className="sf-hero-copy sf-hero-inline-rfq-copy">
                        {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                        <HeadingTag className="sf-hero-title">{p.headline}</HeadingTag>
                        {p.subheadline ? (
                          <p className="sf-hero-lead">{p.subheadline}</p>
                        ) : null}
                        {proofBullets.length > 0 ? (
                          <ul className="sf-inline-rfq-proof-list">
                            {proofBullets.slice(0, 4).map((item) => (
                              <li key={item}>
                                <span className="sf-cert-check" aria-hidden="true">✓</span>
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <div className="sf-cta-row">
                          {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                            <a
                              className="sf-btn sf-btn-secondary"
                              href={resolveHref(p.secondaryCtaHref)}
                            >
                              {p.secondaryCtaLabel}
                            </a>
                          ) : (
                            <a className="sf-btn sf-btn-secondary" href={resolveHref(p.primaryCtaHref)}>
                              {p.primaryCtaLabel}
                            </a>
                          )}
                        </div>
                        {visibleMetrics.length > 0 ? (
                          <dl
                            className="sf-metrics-grid sf-inline-rfq-metrics"
                            data-metric-count={String(visibleMetrics.length)}
                          >
                            {visibleMetrics.slice(0, 4).map((m) => {
                              const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                              return (
                                <div key={`${m.label}-${m.value}`} className="sf-metric-card">
                                  <dt>{m.label}</dt>
                                  <dd>
                                    {wrapMeasurement(String(m.value))}
                                    {unitText ? <span className="sf-metric-unit"> {unitText}</span> : null}
                                  </dd>
                                </div>
                              );
                            })}
                          </dl>
                        ) : null}
                      </div>

                      <div className="sf-hero-inline-rfq-aside">
                        <HeroInlineRfqClient
                          tenantId={inlineTenantId}
                          locale={pageLocale}
                          submitEndpoint={inlineSubmitEndpoint}
                          contactEmail={pageRfqProps?.contactEmail}
                          title={pageRfqProps?.heading}
                          subtitle={pageRfqProps?.subheading}
                        />
                      </div>
                    </div>
                  </div>
                </section>
              );
            }

            // 架构 6: 交互分类切屏首屏（按行业工况/产品系列切换精选产品预览，WAI-ARIA tablist）
            if (!isProductDetailHero && effectiveVariant === "tabbed-category") {
              const categoryBlockProps = blocks.find(
                (b) => b.blockType === "CategoryMatrixBlock"
              )?.props as unknown as CategoryProps | undefined;
              const showcaseBlockProps = blocks.find(
                (b) => b.blockType === "ProductShowcaseGridBlock"
              )?.props as unknown as ShowcaseProps | undefined;
              const allProducts = showcaseBlockProps?.products ?? [];
              const categories = categoryBlockProps?.categories ?? [];
              const tabItems: HeroTabbedCategoryItem[] = [];

              if (categories.length > 0) {
                for (const cat of categories.slice(0, 5)) {
                  const matchingProds = allProducts.filter(
                    (prod) =>
                      prod.categoryName?.toLowerCase() === cat.name.toLowerCase() ||
                      prod.href.includes(cat.slug)
                  );
                  const chosenProds = matchingProds.length > 0 ? matchingProds : allProducts;
                  tabItems.push({
                    id: cat.slug,
                    label: cat.name,
                    description: cat.description,
                    count: cat.productCount,
                    href: resolveHref(cat.href),
                    ...(isValidBlockImage(cat.coverImage)
                      ? { coverImage: { ...cat.coverImage, src: resolveMedia(cat.coverImage.src) } }
                      : {}),
                    products: chosenProds.slice(0, 3).map((prod) => ({
                      slug: prod.slug,
                      sku: prod.sku,
                      name: prod.name,
                      specLine: prod.keyFacts
                        .slice(0, 2)
                        .map((f) => `${f.label}: ${f.value}`)
                        .join(" · "),
                      href: resolveHref(prod.href),
                      ...(isValidBlockImage(prod.image)
                        ? { image: { ...prod.image, src: resolveMedia(prod.image.src) } }
                        : {}),
                    })),
                  });
                }
              } else if (p.collectionLinks && p.collectionLinks.length > 0) {
                for (const link of p.collectionLinks.slice(0, 5)) {
                  const slugId =
                    link.href
                      .split("/")
                      .filter(Boolean)
                      .pop() ?? link.label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
                  const matchingProds = allProducts.filter(
                    (prod) => prod.categoryName?.toLowerCase() === link.label.toLowerCase()
                  );
                  tabItems.push({
                    id: slugId,
                    label: link.label,
                    count: link.count,
                    href: resolveHref(link.href),
                    ...(isValidBlockImage(p.heroImage)
                      ? { coverImage: { ...p.heroImage, src: resolveMedia(p.heroImage.src) } }
                      : {}),
                    products: (matchingProds.length > 0 ? matchingProds : allProducts)
                      .slice(0, 3)
                      .map((prod) => ({
                        slug: prod.slug,
                        sku: prod.sku,
                        name: prod.name,
                        specLine: prod.keyFacts
                          .slice(0, 2)
                          .map((f) => `${f.label}: ${f.value}`)
                          .join(" · "),
                        href: resolveHref(prod.href),
                        ...(isValidBlockImage(prod.image)
                          ? { image: { ...prod.image, src: resolveMedia(prod.image.src) } }
                          : {}),
                      })),
                  });
                }
              } else {
                tabItems.push({
                  id: "featured",
                  label: ui.featuredSeries,
                  description: p.subheadline,
                  count: allProducts.length || undefined,
                  href: resolveHref(p.secondaryCtaHref ?? p.primaryCtaHref),
                  ...(isValidBlockImage(p.heroImage)
                    ? { coverImage: { ...p.heroImage, src: resolveMedia(p.heroImage.src) } }
                    : {}),
                  products: allProducts.slice(0, 3).map((prod) => ({
                    slug: prod.slug,
                    sku: prod.sku,
                    name: prod.name,
                    specLine: prod.keyFacts
                      .slice(0, 2)
                      .map((f) => `${f.label}: ${f.value}`)
                      .join(" · "),
                    href: resolveHref(prod.href),
                    ...(isValidBlockImage(prod.image)
                      ? { image: { ...prod.image, src: resolveMedia(prod.image.src) } }
                      : {}),
                  })),
                });
              }

              return (
                <section
                  key={block.blockId}
                  className={withLocalClass(
                    "sf-hero sf-hero-tabbed-section" + innerHeroMod,
                    block.localStyle
                  )}
                  data-hero-archetype="tabbed-category"
                  {...blockStyleProp}
                  {...presAttrs}
                >
                  <div className="sf-container sf-hero-inner">
                    <div className="sf-hero-tabbed-header">
                      <div className="sf-hero-copy">
                        {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                        <HeadingTag className="sf-hero-title">{p.headline}</HeadingTag>
                        {p.subheadline ? (
                          <p className="sf-hero-lead">{p.subheadline}</p>
                        ) : null}
                      </div>
                      <div className="sf-cta-row">
                        <a className="sf-btn" href={resolveHref(p.primaryCtaHref)}>
                          {p.primaryCtaLabel}
                        </a>
                        {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                          <a
                            className="sf-btn sf-btn-secondary"
                            href={resolveHref(p.secondaryCtaHref)}
                          >
                            {p.secondaryCtaLabel}
                          </a>
                        ) : null}
                      </div>
                    </div>

                    <HeroTabbedCategoryClient tabs={tabItems} locale={pageLocale} />

                    {visibleMetrics.length > 0 ? (
                      <dl
                        className="sf-metrics-grid sf-metrics-strip"
                        data-metric-count={String(visibleMetrics.length)}
                      >
                        {visibleMetrics.map((m) => {
                          const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                          return (
                            <div key={`${m.label}-${m.value}`} className="sf-metric-card">
                              <dt>{m.label}</dt>
                              <dd>
                                {wrapMeasurement(String(m.value))}
                                {unitText ? <span className="sf-metric-unit"> {unitText}</span> : null}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    ) : null}
                  </div>
                </section>
              );
            }

            // 架构 7: OEM / ODM 双轨分流首屏（左标准现货目录选型通道 + 右定制来图 OEM/ODM 通道）
            if (!isProductDetailHero && effectiveVariant === "oem-dual-track") {
              const categoryBlockProps = blocks.find(
                (b) => b.blockType === "CategoryMatrixBlock"
              )?.props as unknown as CategoryProps | undefined;
              const factoryBlockProps = blocks.find(
                (b) => b.blockType === "FactoryProofGalleryBlock"
              )?.props as unknown as FactoryProps | undefined;
              const processBlockProps = blocks.find(
                (b) => b.blockType === "ProcessTimelineBlock"
              )?.props as unknown as ProcessProps | undefined;

              const standardLinks =
                p.collectionLinks && p.collectionLinks.length > 0
                  ? p.collectionLinks.slice(0, 4).map((l) => ({
                      label: l.label,
                      href: resolveHref(l.href),
                      count: l.count,
                    }))
                  : (categoryBlockProps?.categories ?? []).slice(0, 4).map((cat) => ({
                      label: cat.name,
                      href: resolveHref(cat.href),
                      count: cat.productCount,
                    }));
              const standardHref =
                standardLinks[0]?.href ??
                (p.secondaryCtaHref ? resolveHref(p.secondaryCtaHref) : "#catalog");
              const oemContactRaw = /\/contact(?:$|[?#])/i.test(p.primaryCtaHref)
                ? appendContactIntentQuery(p.primaryCtaHref, "oem")
                : `/${pageLocale}/contact?intent=oem#rfq`;
              const oemPoints = Array.from(
                new Set(
                  [
                    ...(factoryBlockProps?.certifications ?? []).slice(0, 2),
                    ...(processBlockProps?.steps ?? []).slice(0, 2).map((s) => s.title),
                    ...(p.highlights ?? []).slice(0, 2),
                  ].filter(Boolean)
                )
              ).slice(0, 3);

              return (
                <section
                  key={block.blockId}
                  className={withLocalClass(
                    (hasValidImage
                      ? "sf-hero sf-hero-oem-dual-section has-hero-image"
                      : "sf-hero sf-hero-oem-dual-section") + innerHeroMod,
                    block.localStyle
                  )}
                  data-hero-archetype="oem-dual-track"
                  {...blockStyleProp}
                  {...presAttrs}
                >
                  <div className="sf-container sf-hero-inner">
                    <div className="sf-hero-dual-intro">
                      <div className="sf-hero-copy">
                        {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                        <HeadingTag className="sf-hero-title">{p.headline}</HeadingTag>
                        {p.subheadline ? (
                          <p className="sf-hero-lead">{p.subheadline}</p>
                        ) : null}
                      </div>
                      {hasValidImage && p.heroImage ? (
                        <div
                          className="sf-hero-dual-media sf-hero-media"
                          data-layout-fallback={p.heroImage.layoutFallback}
                        >
                          <ResponsivePicture
                            image={p.heroImage}
                            resolveMedia={resolveMedia}
                            locale={pageLocale}
                            sizes="(max-width: 767px) 100vw, 42vw"
                            fetchPriority={index === 0 ? "high" : undefined}
                            loading={index === 0 ? undefined : "lazy"}
                          />
                        </div>
                      ) : null}
                    </div>

                    <div className="sf-hero-dual-tracks">
                      <article className="sf-dual-track-card is-standard" data-track="standard">
                        <span className="sf-dual-track-kicker">
                          {ui.dualTrackStandardKicker}
                        </span>
                        <h2 className="sf-dual-track-title">{ui.dualTrackStandardTitle}</h2>
                        <p className="sf-dual-track-desc">{ui.dualTrackStandardDesc}</p>
                        {standardLinks.length > 0 ? (
                          <nav className="sf-dual-track-links" aria-label={ui.productRange}>
                            {standardLinks.map((link) => (
                              <a key={link.href} href={link.href} className="sf-dual-track-chip">
                                <span>{link.label}</span>
                                <small>({link.count})</small>
                              </a>
                            ))}
                          </nav>
                        ) : null}
                        <div className="sf-dual-track-foot">
                          <a className="sf-btn sf-btn-secondary" href={standardHref}>
                            <span>{p.secondaryCtaLabel || ui.dualTrackStandardCta}</span>
                            <span aria-hidden="true">→</span>
                          </a>
                        </div>
                      </article>

                      <article className="sf-dual-track-card is-oem" data-track="oem">
                        <span className="sf-dual-track-kicker">{ui.dualTrackOemKicker}</span>
                        <h2 className="sf-dual-track-title">{ui.dualTrackOemTitle}</h2>
                        <p className="sf-dual-track-desc">
                          {factoryBlockProps?.methodology || ui.dualTrackOemDesc}
                        </p>
                        {oemPoints.length > 0 ? (
                          <ul className="sf-dual-track-list">
                            {oemPoints.map((pt) => (
                              <li key={pt}>
                                <span className="sf-cert-check" aria-hidden="true">✓</span>
                                <span>{pt}</span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <div className="sf-dual-track-foot">
                          <a className="sf-btn" href={resolveHref(oemContactRaw)}>
                            <span>{p.primaryCtaLabel || ui.dualTrackOemCta}</span>
                            <span aria-hidden="true">→</span>
                          </a>
                        </div>
                      </article>
                    </div>

                    {visibleMetrics.length > 0 ? (
                      <dl
                        className="sf-metrics-grid sf-metrics-strip"
                        data-metric-count={String(visibleMetrics.length)}
                      >
                        {visibleMetrics.map((m) => {
                          const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                          return (
                            <div key={`${m.label}-${m.value}`} className="sf-metric-card">
                              <dt>{m.label}</dt>
                              <dd>
                                {wrapMeasurement(String(m.value))}
                                {unitText ? <span className="sf-metric-unit"> {unitText}</span> : null}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                    ) : null}
                  </div>
                </section>
              );
            }

            const splitClass =
              hasValidImage || hasSpotlight
                ? "sf-hero-split has-visual"
                : "sf-hero-split";

            const rfqProduct = isProductDetailHero
              ? (blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props?.product as
                  | RfqProductContext
                  | undefined)
              : undefined;
            const detailSlug = isProductDetailHero
              ? rfqProduct?.sourcePage?.split("/").pop() ||
                block.blockId.replace(/^prod-/, "").replace(new RegExp(`-${pageLocale}-hero$`), "")
              : "";

            const renderHeroCollectionLinks = Boolean(
              p.collectionLinks?.length &&
                effectiveVariant !== "industrial-spec" &&
                !isHomepageHero
            );

            const baseHeroVariantClass =
              effectiveVariant === "banner"
                ? "sf-hero sf-hero-banner-section"
                : effectiveVariant === "industrial-spec"
                  ? "sf-hero sf-hero-industrial-spec"
                  : "sf-hero sf-hero-split-section";

            return (
              <section
                key={block.blockId}
                className={withLocalClass(
                  (hasValidImage ? `${baseHeroVariantClass} has-hero-image` : baseHeroVariantClass) +
                    innerHeroMod,
                  block.localStyle
                )}
                data-hero-archetype={effectiveVariant}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container sf-hero-inner">
                  <div className={splitClass}>
                    <div className="sf-hero-copy">
                      {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                      <HeadingTag className="sf-hero-title">
                        {p.headline}
                      </HeadingTag>
                      {p.subheadline ? (
                        <p className="sf-hero-lead">{p.subheadline}</p>
                      ) : null}
                      <div className="sf-cta-row">
                        <a
                          className="sf-btn"
                          href={resolveHref(p.primaryCtaHref)}
                        >
                          {p.primaryCtaLabel}
                        </a>
                        {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                          <a
                            className="sf-btn sf-btn-secondary"
                            href={resolveHref(p.secondaryCtaHref)}
                          >
                            {p.secondaryCtaLabel}
                          </a>
                        ) : null}
                        {isProductDetailHero && resolvedTenantId && detailSlug ? (
                          <AddToBasketButton
                            tenantId={resolvedTenantId}
                            locale={pageLocale}
                            item={{
                              slug: detailSlug,
                              productName: rfqProduct?.productName || p.headline,
                              sku:
                                rfqProduct?.sku ||
                                (p.badge?.startsWith("SKU:") ? p.badge.replace(/^SKU:\s*/i, "").trim() : ""),
                              specifications:
                                rfqProduct?.specifications ||
                                p.metrics
                                  .slice(0, 3)
                                  .map((m) => `${m.label} ${m.value}${m.unit ? ` ${m.unit}` : ""}`)
                                  .join(" · "),
                              sourcePage: rfqProduct?.sourcePage || `/${pageLocale}/products/${detailSlug}`,
                            }}
                          />
                        ) : null}
                      </div>
                      {renderHeroCollectionLinks && p.collectionLinks ? (
                        <nav className="sf-collection-links" aria-label={p.secondaryCtaLabel}>
                          {p.collectionLinks.map((link) => (
                            <a key={link.href} href={resolveHref(link.href)}>
                              {link.label}
                              <small>
                                ({link.count}) <span aria-hidden="true">↗</span>
                              </small>
                            </a>
                          ))}
                        </nav>
                      ) : null}
                    </div>

                    {isProductDetailHero && productGallery.length > 0 ? (
                      <div className="sf-hero-media">
                        <ProductGalleryClient
                          images={productGallery}
                          locale={pageLocale}
                          featuredLink={
                            p.featuredLink
                              ? { ...p.featuredLink, href: resolveHref(p.featuredLink.href) }
                              : undefined
                          }
                        />
                      </div>
                    ) : hasValidImage && p.heroImage ? (
                      <div
                        className="sf-hero-media"
                        data-layout-fallback={p.heroImage.layoutFallback}
                      >
                        <ResponsivePicture
                          image={p.heroImage}
                          resolveMedia={resolveMedia}
                          locale={pageLocale}
                          sizes="(max-width: 767px) 100vw, 50vw"
                          fetchPriority={index === 0 ? "high" : undefined}
                          loading={index === 0 ? undefined : "lazy"}
                        />
                        {p.featuredLink ? (
                          <a
                            className="sf-hero-product"
                            href={resolveHref(p.featuredLink.href)}
                          >
                            {p.featuredLink.sku ? (
                              <span>{p.featuredLink.sku}</span>
                            ) : null}
                            {p.featuredLink.label}
                            <span aria-hidden="true">→</span>
                          </a>
                        ) : null}
                      </div>
                    ) : hasSpotlight ? (
                      <aside
                        className="sf-hero-spotlight"
                        aria-label={p.spotlightTitle ?? ui.coreCapabilities}
                      >
                        <div className="sf-spotlight-head">
                          <span className="sf-spotlight-icon">
                            <FeatureIconSvg name="layers" />
                          </span>
                          <span>{p.spotlightTitle ?? ui.coreCapabilities}</span>
                        </div>
                        <ul className="sf-spotlight-list">
                          {spotlightHighlights.map((item) => (
                            <li key={item}>
                              <span className="sf-spotlight-dot" aria-hidden="true" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </aside>
                    ) : null}
                  </div>

                  {visibleMetrics.length > 0 ? (
                    <dl
                      className={
                        effectiveVariant === "industrial-spec" && !isProductDetailHero
                          ? "sf-metrics-grid sf-metrics-strip"
                          : "sf-metrics-grid"
                      }
                      data-metric-count={String(visibleMetrics.length)}
                    >
                      {visibleMetrics.map((m) => {
                        const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                        return (
                          <div
                            key={`${m.label}-${m.value}`}
                            className="sf-metric-card"
                          >
                            <dt>{m.label}</dt>
                            <dd>
                              {wrapMeasurement(String(m.value))}
                              {unitText ? (
                                <span className="sf-metric-unit"> {unitText}</span>
                              ) : null}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  ) : null}
                </div>
              </section>
            );
          }

          case "BrandLogoWallBlock": {
            const p = block.props as unknown as BrandWallProps;
            if (!p.brands?.length && !p.certifications?.length) return null;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-brand-wall-section", block.localStyle)}
                aria-labelledby={headingId}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-brand-wall-head">
                    <div>
                      <span className="sf-eyebrow">
                        {p.eyebrow ?? ui.trustedPartnerships}
                      </span>
                      <HeadingTag id={headingId} className="sf-brand-wall-title">
                        {p.heading}
                      </HeadingTag>
                      {p.subheading ? (
                        <p className="sf-section-subtitle">{p.subheading}</p>
                      ) : null}
                    </div>
                    {p.regions && p.regions.length > 0 ? (
                      <div className="sf-brand-regions">
                        {p.regions.slice(0, 6).map((reg) => (
                          <span key={reg} className="sf-pill-neutral">
                            {reg}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {p.brands.length > 0 ? (
                    <ul className="sf-brand-wall-grid">
                      {p.brands.map((brand) => {
                        const hasLogo = Boolean(
                          brand.logoUrl &&
                            (brand.logoUrl.startsWith("/") || brand.logoUrl.startsWith("http"))
                        );
                        return (
                          <li key={brand.name} className="sf-brand-tile">
                            {hasLogo && brand.logoUrl ? (
                              <img
                                className="sf-brand-tile-logo"
                                src={resolveMedia(brand.logoUrl)}
                                alt={brand.name}
                                loading="lazy"
                              />
                            ) : (
                              <span className="sf-brand-tile-mark" aria-hidden="true">
                                {shortMonogram(brand.name)}
                              </span>
                            )}
                            <span className="sf-brand-tile-name">{brand.name}</span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : p.certifications && p.certifications.length > 0 ? (
                    <div className="sf-cert-grid">
                      {p.certifications.map((cert) => (
                        <span key={cert} className="sf-cert-pill">
                          <span className="sf-cert-check" aria-hidden="true">
                            ✓
                          </span>
                          <span>{cert}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </section>
            );
          }

          case "FeatureHighlightsBlock": {
            const p = block.props as unknown as HighlightsProps;
            if (!p.items || p.items.length === 0) return null;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-feature-section", block.localStyle)}
                aria-labelledby={headingId}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.coreStrengths}
                    </span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.intro ? (
                      <p className="sf-feature-intro">{p.intro}</p>
                    ) : null}
                  </div>
                  <div className="sf-feature-grid">
                    {p.items.map((item, idx) => (
                      <article key={item.title} className="sf-feature-card">
                        <div className="sf-feature-card-top">
                          <span className="sf-feature-icon">
                            <FeatureIconSvg name={item.icon} />
                          </span>
                          <span className="sf-feature-index" aria-hidden="true">
                            {item.badge ?? String(idx + 1).padStart(2, "0")}
                          </span>
                        </div>
                        <div className="sf-feature-body">
                          <h3>{item.title}</h3>
                          <p>{item.description}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "TopicIndexBlock": {
            const p = block.props as unknown as TopicIndexProps;
            if (!p.items?.length) return null;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section", block.localStyle)}
                aria-labelledby={headingId}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    {p.eyebrow ? (
                      <span className="sf-eyebrow">{p.eyebrow}</span>
                    ) : null}
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.intro ? (
                      <p className="sf-feature-intro">{p.intro}</p>
                    ) : null}
                  </div>
                  <div className="sf-feature-grid">
                    {p.items.map((item) => (
                      <article key={item.name} className="sf-feature-card">
                        <div className="sf-feature-card-top">
                          <span className="sf-feature-index">
                            {item.productCount}
                            {p.countLabel ? ` ${p.countLabel}` : ""}
                          </span>
                        </div>
                        <h3>{item.name}</h3>
                        {item.note ? <p>{item.note}</p> : null}
                        <ul>
                          {item.products.map((prod) => (
                            <li key={prod.href}>
                              <a href={resolveHref(prod.href)}>{prod.name}</a>
                            </li>
                          ))}
                        </ul>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "CategoryMatrixBlock": {
            const p = block.props as unknown as CategoryProps;
            if (!p.categories || p.categories.length === 0) return null;
            return (
              <section
                id="catalog"
                key={block.blockId}
                className={withLocalClass("sf-section sf-section-alt sf-category-section", block.localStyle)}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.productPortfolio}
                    </span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.subheading ? (
                      <p className="sf-section-subtitle">{p.subheading}</p>
                    ) : null}
                  </div>
                  <div className="sf-card-grid">
                    {p.categories.map((cat) => {
                      const hasCover = isValidBlockImage(cat.coverImage);
                      return (
                        <article
                          key={cat.slug}
                          className={hasCover ? "sf-card has-cover" : "sf-card"}
                        >
                          {hasCover && cat.coverImage ? (
                            <div
                              className="sf-card-media-box sf-card-cover-box"
                              data-media-role={cat.coverImage.mediaRole ?? "scene"}
                              data-layout-fallback={cat.coverImage.layoutFallback}
                            >
                              <ResponsivePicture
                                image={cat.coverImage}
                                resolveMedia={resolveMedia}
                                locale={pageLocale}
                                className="sf-card-cover"
                                sizes="(max-width: 767px) 100vw, 33vw"
                                loading="lazy"
                              />
                            </div>
                          ) : null}
                          <h3>
                            <a
                              className="sf-card-link"
                              href={resolveHref(cat.href)}
                            >
                              {cat.name}
                            </a>
                          </h3>
                          <div className="sf-card-content">
                            <p>{cat.description}</p>
                            {cat.sampleTags && cat.sampleTags.length > 0 ? (
                              <div className="sf-tag-row">
                                {cat.sampleTags.map((tag) => (
                                  <span key={tag} className="sf-tag-chip">
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </div>
                          <footer>
                            <span className="sf-pill-neutral">
                              {cat.productCount} {p.unitLabel ?? ui.modelsVerified}
                            </span>
                            <span aria-hidden="true">→</span>
                          </footer>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          }

          case "ProductShowcaseGridBlock": {
            const p = block.props as unknown as ShowcaseProps;
            if (!p.products || p.products.length === 0) return null;
            const headingId = `${block.blockId}-heading`;
            const gridId = `${block.blockId}-grid`;
            const categoryCountMap = new Map<string, number>();
            for (const prod of p.products) {
              if (!prod.categoryName) continue;
              categoryCountMap.set(prod.categoryName, (categoryCountMap.get(prod.categoryName) ?? 0) + 1);
            }
            const filterCategories = [...categoryCountMap.entries()].map(([name, count]) => ({ name, count }));
            const derivedFacets = deriveShowcaseFacets(p.products, ui.tagFacetLabel);
            const compareItems: ShowcaseCompareItem[] = p.products.map((prod) => ({
              slug: prod.slug,
              sku: prod.sku,
              name: prod.name,
              categoryName: prod.categoryName,
              href: resolveHref(prod.href),
              keyFacts: prod.keyFacts,
            }));

            const hasCategoryMatrix = blocks.some(
              (b) => b.blockType === "CategoryMatrixBlock"
            );
            const provideCatalogAnchor =
              !hasCategoryMatrix &&
              !blocks.slice(0, index).some((b) => b.blockType === "ProductShowcaseGridBlock");

            // 当首页隐藏 CategoryMatrixBlock 且 Hero 承载 collectionLinks 时，自动迁入产品选型中心的分类胶囊群，保障全部分类直达零断链
            const heroCollectionFallback: NonNullable<ShowcaseProps["siblingCategories"]> =
              !hasCategoryMatrix &&
              (pageType === "home" || blocks[0]?.blockType === "HeroMetricsBlock")
                ? ((
                    blocks.find((b) => b.blockType === "HeroMetricsBlock")?.props as
                      | HeroProps
                      | undefined
                  )?.collectionLinks ?? []).map((link) => ({
                    name: link.label,
                    href: link.href,
                    count: link.count,
                  }))
                : [];

            const resolvedSiblingCategories: NonNullable<ShowcaseProps["siblingCategories"]> =
              p.siblingCategories && p.siblingCategories.length >= 2
                ? p.siblingCategories
                : heroCollectionFallback.length >= 2
                  ? heroCollectionFallback
                  : [];

            const isCategoryListing =
              pageType === "category-index" || block.blockId.startsWith("cat-");
            const showFilterToolbar = isCategoryListing
              ? p.products.length >= 2
              : p.products.length >= 3;
            const parametricProducts: ParametricProductItem[] = isCategoryListing
              ? p.products.map((prod) => ({
                  slug: prod.slug,
                  sku: prod.sku,
                  name: prod.name,
                  categoryName: prod.categoryName,
                  keyFacts: prod.keyFacts,
                  specs: prod.specs,
                  attributes: prod.attributes,
                  tags: prod.tags,
                  certifications: prod.certifications,
                }))
              : [];

            const headerNode = (
              <div className="sf-section-header">
                <span className="sf-eyebrow">
                  {p.eyebrow ?? ui.featuredCatalog}
                </span>
                <HeadingTag id={headingId} className="sf-section-title">
                  {p.heading}
                </HeadingTag>
                {p.subheading ? (
                  <p className="sf-section-subtitle">{p.subheading}</p>
                ) : null}
              </div>
            );

            const siblingCategoriesNode =
              resolvedSiblingCategories.length >= 2 ? (
                <nav className="sf-sibling-categories" aria-label={ui.siblingNavLabel}>
                  {resolvedSiblingCategories.map((cat) => (
                    <a
                      key={cat.href}
                      href={resolveHref(cat.href)}
                      className={`sf-sibling-cat-link${cat.active ? " is-active" : ""}`}
                      aria-current={cat.active ? "page" : undefined}
                    >
                      <span>{cat.name}</span>
                      <small className="sf-cat-count-badge">{cat.count}</small>
                    </a>
                  ))}
                </nav>
              ) : null;

            return (
              <section
                key={block.blockId}
                id={provideCatalogAnchor ? "catalog" : undefined}
                className={withLocalClass("sf-section sf-showcase-section", block.localStyle)}
                aria-labelledby={headingId}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  {showFilterToolbar ? (
                    <ProductShowcaseFilter
                      gridId={gridId}
                      categories={
                        resolvedSiblingCategories.length >= 2 ? [] : filterCategories
                      }
                      facets={isCategoryListing ? [] : derivedFacets}
                      compareItems={compareItems}
                      totalCount={p.products.length}
                      zh={pageLocale === "zh"}
                      locale={pageLocale}
                      filterPlaceholder={p.filterPlaceholder}
                      headerSlot={headerNode}
                      categoryNavSlot={siblingCategoriesNode}
                    />
                  ) : (
                    <>
                      <div className="sf-showcase-top">{headerNode}</div>
                      {siblingCategoriesNode}
                    </>
                  )}

                  {isCategoryListing && parametricProducts.length >= 2 ? (
                    <ParametricFilterClient
                      gridId={gridId}
                      products={parametricProducts}
                      contactHref={resolveHref(`/${pageLocale}/contact#rfq`)}
                      categoryName={p.heading}
                      locale={pageLocale}
                    />
                  ) : null}

                  <div id={gridId} className="sf-product-grid">
                    {p.products.map((prod, position) => {
                      const firstCard = index === 0 && position === 0;
                      const hasImg = isValidBlockImage(prod.image);
                      const displayFacts = prod.keyFacts.slice(0, 3);
                      const facetTokens = [
                        ...prod.keyFacts.map((f) => f.value.trim()),
                        ...(prod.specs ?? []).map((s) =>
                          s.unit ? `${s.value.trim()} ${s.unit.trim()}` : s.value.trim()
                        ),
                        ...(prod.attributes ?? []).map((a) => a.value.trim()),
                        ...(prod.certifications ?? []).map((c) => c.trim()),
                        ...prod.tags.map((t) => t.trim()),
                      ].filter(Boolean);
                      const facetAttr = facetTokens.length > 0 ? `|${facetTokens.join("|")}|` : "";

                      return (
                        <article
                          key={prod.slug}
                          data-sf-slug={prod.slug}
                          data-sf-category={prod.categoryName ?? ""}
                          data-sf-facets={facetAttr}
                          data-sf-sku={prod.sku ?? ""}
                          className={
                            hasImg
                              ? "sf-product-card has-image"
                              : "sf-product-card"
                          }
                        >
                          {hasImg && prod.image ? (
                            <div
                              className="sf-card-media-box"
                              data-media-role={prod.image.mediaRole ?? "scene"}
                              data-layout-fallback={prod.image.layoutFallback}
                            >
                              <ResponsivePicture
                                image={prod.image}
                                resolveMedia={resolveMedia}
                                locale={pageLocale}
                                className="sf-product-img"
                                sizes="(max-width: 767px) 100vw, 33vw"
                                fetchPriority={firstCard ? "high" : undefined}
                                loading={firstCard ? "eager" : "lazy"}
                              />
                            </div>
                          ) : (
                            <div
                              className="sf-card-media-box sf-product-visual-placeholder"
                              aria-hidden="true"
                            >
                              <span className="sf-placeholder-monogram">
                                {shortMonogram(prod.sku || prod.name)}
                              </span>
                              {prod.categoryName ? (
                                <span className="sf-placeholder-cat">
                                  {prod.categoryName}
                                </span>
                              ) : null}
                            </div>
                          )}

                          <header className="sf-product-head">
                            <div className="sf-product-badges">
                              {prod.categoryName ? (
                                <span className="sf-cat-chip">
                                  {prod.categoryName}
                                </span>
                              ) : null}
                              {prod.sku ? (
                                <span className="sf-sku-chip">{prod.sku}</span>
                              ) : null}
                            </div>
                            <h3>
                              <a
                                className="sf-card-link"
                                href={resolveHref(prod.href)}
                              >
                                {prod.name}
                              </a>
                            </h3>
                          </header>

                          <div className="sf-product-body">
                            <p className="sf-product-summary">{prod.summary}</p>
                            {displayFacts.length > 0 ? (
                              <dl className="sf-product-facts">
                                {displayFacts.map((fact) => (
                                  <div key={fact.label}>
                                    <dt>{fact.label}</dt>
                                    <dd>{wrapMeasurement(fact.value)}</dd>
                                  </div>
                                ))}
                              </dl>
                            ) : prod.tags.length > 0 ? (
                              <div className="sf-tag-row">
                                {prod.tags.slice(0, 3).map((tag) => (
                                  <span key={tag} className="sf-tag-chip">
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </div>

                          <footer className="sf-product-foot">
                            <span className="sf-product-foot-cta">
                              {p.ctaLabel ?? ui.viewSpecifications} <span aria-hidden="true">→</span>
                            </span>
                            <div className="sf-card-actions">
                              {p.products.length >= 2 ? (
                                <ProductCompareButton
                                  gridId={gridId}
                                  slug={prod.slug}
                                  productName={prod.name}
                                  locale={pageLocale}
                                />
                              ) : null}
                              {resolvedTenantId ? (
                                <AddToBasketButton
                                  tenantId={resolvedTenantId}
                                  locale={pageLocale}
                                  compact
                                  item={{
                                    slug: prod.slug,
                                    productName: prod.name,
                                    sku: prod.sku ?? "",
                                    specifications: prod.keyFacts
                                      .slice(0, 3)
                                      .map((f) => `${f.label} ${f.value}`)
                                      .join(" · "),
                                    sourcePage: prod.href,
                                  }}
                                />
                              ) : null}
                            </div>
                          </footer>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          }

          case "ProductSpecTableBlock": {
            const p = block.props as unknown as SpecTableProps;
            const captionId = `${block.blockId}-caption`;
            const rows = [
              ...p.specs.map((spec) => ({
                key: `spec-${spec.key}`,
                label: spec.label,
                value: `${spec.value}${spec.unit ? ` ${spec.unit}` : ""}`,
                verifiedSource: spec.verifiedSource,
              })),
              ...(p.attributes ?? []).map((attr) => ({
                key: `attr-${attr.key}`,
                label: attr.label,
                value: attr.value,
                verifiedSource: attr.verifiedSource,
              })),
            ];
            const cols = p.columnLabels ?? {
              parameter: ui.colParam,
              value: ui.colValue,
              source: ui.colSource,
            };
            const unrenderedGallery = (p.gallery ?? []).filter(
              (img) => isValidBlockImage(img) && !heroRenderedGallerySrcs.has(resolveMedia(img.src))
            );

            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section", block.localStyle)}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.verifiedDatasheet}
                    </span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.summary ? (
                      <p className="sf-section-subtitle">{p.summary}</p>
                    ) : null}
                  </div>

                  {p.sku || p.applications.length > 0 ? (
                    <div className="sf-spec-meta-bar">
                      {p.sku ? (
                        <span className="sf-pill-neutral">SKU · {p.sku}</span>
                      ) : null}
                      {p.applications.map((app) => (
                        <span key={app} className="sf-pill-neutral">
                          {app}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {unrenderedGallery.length > 1 ? (
                    <div className="sf-spec-gallery">
                      {unrenderedGallery.map((img) => (
                        <div
                          key={img.src}
                          className="sf-card-media-box sf-spec-gallery-item"
                          data-media-role={img.mediaRole ?? "scene"}
                          data-layout-fallback={img.layoutFallback}
                        >
                          <ResponsivePicture
                            image={img}
                            resolveMedia={resolveMedia}
                            locale={pageLocale}
                            sizes="(max-width: 767px) 100vw, 33vw"
                            loading="lazy"
                          />
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {rows.length === 0 ? (
                    p.pendingLabel ? (
                      <p className="sf-pending">{p.pendingLabel}</p>
                    ) : null
                  ) : (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby={captionId}
                      className="table-wrapper"
                    >
                      <table
                        className="sf-data-table"
                        style={
                          {
                            "--label-2": `"${cols.value.replace(/"/g, "")}"`,
                            "--label-3": `"${cols.source.replace(/"/g, "")}"`,
                          } as React.CSSProperties
                        }
                      >
                        <caption id={captionId}>{p.caption}</caption>
                        <thead>
                          <tr>
                            <th scope="col">{cols.parameter}</th>
                            <th scope="col">{cols.value}</th>
                            <th scope="col">{cols.source}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row) => (
                            <tr key={row.key}>
                              <th scope="row">{row.label}</th>
                              <td className="sf-td-mono">{row.value}</td>
                              <td>
                                <span className="sf-td-source">
                                  <span className="sf-source-check" aria-hidden="true">✓</span>
                                  <span>{formatVerifiedSource(row.verifiedSource, pageLocale)}</span>
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {p.relatedProducts && p.relatedProducts.length > 0 ? (
                    <div className="sf-related-products">
                      <h3 className="sf-related-heading">{ui.relatedProductsHeading}</h3>
                      <div className="sf-related-grid">
                        {p.relatedProducts.slice(0, 4).map((rel) => {
                          const hasRelImg = isValidBlockImage(rel.image);
                          return (
                            <article
                              key={rel.slug}
                              className={hasRelImg ? "sf-product-card has-image" : "sf-product-card"}
                            >
                              {hasRelImg && rel.image ? (
                                <div
                                  className="sf-card-media-box"
                                  data-media-role={rel.image.mediaRole ?? "scene"}
                                  data-layout-fallback={rel.image.layoutFallback}
                                >
                                  <ResponsivePicture
                                    image={rel.image}
                                    resolveMedia={resolveMedia}
                                    locale={pageLocale}
                                    className="sf-product-img"
                                    sizes="(max-width: 767px) 100vw, 25vw"
                                    loading="lazy"
                                  />
                                </div>
                              ) : null}
                              <header className="sf-product-head">
                                {rel.sku ? (
                                  <div className="sf-product-badges">
                                    <span className="sf-sku-chip">{rel.sku}</span>
                                  </div>
                                ) : null}
                                <h4>
                                  <a className="sf-card-link" href={resolveHref(rel.href)}>
                                    {rel.name}
                                  </a>
                                </h4>
                              </header>
                              <div className="sf-product-body">
                                <p className="sf-product-summary">{rel.summary}</p>
                                {rel.keyFacts && rel.keyFacts.length > 0 ? (
                                  <dl className="sf-product-facts">
                                    {rel.keyFacts.slice(0, 2).map((fact) => (
                                      <div key={fact.label}>
                                        <dt>{fact.label}</dt>
                                        <dd>{wrapMeasurement(fact.value)}</dd>
                                      </div>
                                    ))}
                                  </dl>
                                ) : null}
                              </div>
                              <footer className="sf-product-foot">
                                <span className="sf-product-foot-cta">
                                  {ui.viewSpecifications} <span aria-hidden="true">→</span>
                                </span>
                                {resolvedTenantId ? (
                                  <div className="sf-card-actions">
                                    <AddToBasketButton
                                      tenantId={resolvedTenantId}
                                      locale={pageLocale}
                                      compact
                                      item={{
                                        slug: rel.slug,
                                        productName: rel.name,
                                        sku: rel.sku ?? "",
                                        specifications: (rel.keyFacts ?? [])
                                          .slice(0, 2)
                                          .map((f) => `${f.label} ${f.value}`)
                                          .join(" · "),
                                        sourcePage: rel.href,
                                      }}
                                    />
                                  </div>
                                ) : null}
                              </footer>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              </section>
            );
          }

          case "ComparisonMatrixBlock": {
            const p = block.props as unknown as ComparisonProps;
            if (p.rows.length === 0) return null;
            const captionId = `${block.blockId}-caption`;
            const cssVars: Record<string, string> = { "--label-2": '"SKU"' };
            p.specColumns.forEach((col, i) => {
              cssVars[`--label-${i + 3}`] = `"${col.label.replace(/"/g, "")}"`;
            });

            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-section-alt", block.localStyle)}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.parameterMatrix}
                    </span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>
                  <ComparisonFilter
                    captionId={captionId}
                    zh={pageLocale === "zh"}
                    locale={pageLocale}
                  />
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby={captionId}
                    className="table-wrapper"
                  >
                    <table
                      className="sf-data-table"
                      style={cssVars as React.CSSProperties}
                    >
                      <caption id={captionId}>{p.caption}</caption>
                      <thead>
                        <tr>
                          <th scope="col">{ui.modelColumn}</th>
                          <th scope="col">SKU</th>
                          {p.specColumns.map((col) => (
                            <th key={col.key} scope="col">
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {p.rows.map((row) => (
                          <tr key={row.sku}>
                            <th scope="row">
                              <a href={resolveHref(row.href)}>
                                {row.productName}
                              </a>
                            </th>
                            <td className="sf-td-mono">{row.sku}</td>
                            {p.specColumns.map((col) => (
                              <td key={col.key} className="sf-td-mono">
                                {row.values[col.key] ?? "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            );
          }

          case "FactoryProofGalleryBlock": {
            const p = block.props as unknown as FactoryProps;
            const validGallery = (p.gallery ?? []).filter((img) => isValidBlockImage(img));
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-factory-section", block.localStyle)}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.manufacturingQuality}
                    </span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>

                  {validGallery.length > 0 ? (
                    <div className="sf-factory-gallery">
                      {validGallery.slice(0, 3).map((img) => (
                        <figure key={img.src} className="sf-factory-photo">
                          <ResponsivePicture
                            image={img}
                            resolveMedia={resolveMedia}
                            locale={pageLocale}
                            sizes="(max-width: 767px) 100vw, 33vw"
                            loading="lazy"
                          />
                        </figure>
                      ))}
                    </div>
                  ) : null}

                  <div className="sf-factory-grid">
                    <div className="sf-factory-panel">
                      <div className="sf-factory-entity">
                        {p.legalName ? (
                          <strong>{p.legalName}</strong>
                        ) : p.pendingLabel ? (
                          <strong className="sf-pending">
                            {p.pendingLabel}
                          </strong>
                        ) : null}
                        {p.foundedYear ? (
                          <span className="sf-pill-neutral">
                            {ui.estPrefix} {p.foundedYear}
                          </span>
                        ) : null}
                      </div>
                      {p.methodology ? (
                        <p className="sf-factory-methodology">{p.methodology}</p>
                      ) : null}
                      {p.metrics && p.metrics.length > 0 ? (
                        <dl className="sf-factory-kpis">
                          {p.metrics.slice(0, 6).map((m) => {
                            const unitText = localizeDisplayMetricUnit(m.unit, pageLocale);
                            return (
                              <div key={`${m.label}-${m.value}`}>
                                <dt>{m.label}</dt>
                                <dd>
                                  {m.value}
                                  {unitText ? ` ${unitText}` : ""}
                                </dd>
                              </div>
                            );
                          })}
                        </dl>
                      ) : null}
                      {p.certifications.length > 0 ? (
                        <div className="sf-cert-grid">
                          {p.certifications.map((cert) => (
                            <span key={cert} className="sf-cert-pill">
                              <span
                                className="sf-cert-check"
                                aria-hidden="true"
                              >
                                ✓
                              </span>
                              <span>{cert}</span>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="sf-address-list">
                      {p.addresses.map((addr) => (
                        <div key={addr.label} className="sf-address-card">
                          <div className="sf-address-head">
                            <span>{addr.label}</span>
                            <span className="sf-pill-neutral">
                              {addr.countryCode}
                            </span>
                          </div>
                          <p>{addr.fullAddress}</p>
                        </div>
                      ))}
                      {p.addresses.length === 0 && p.pendingLabel ? (
                        <div className="sf-address-card">
                          <div className="sf-address-head">
                            <span>{ui.addressLabel}</span>
                          </div>
                          <p className="sf-pending">{p.pendingLabel}</p>
                        </div>
                      ) : null}
                      {p.clientRegions && p.clientRegions.length > 0 ? (
                        <div className="sf-address-card">
                          <div className="sf-address-head">
                            <span>{p.regionHeading ?? ui.deliveryRegions}</span>
                          </div>
                          <p>{p.clientRegions.join(" · ")}</p>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          case "ProcessTimelineBlock": {
            const p = block.props as unknown as ProcessProps;
            if (!p.steps || p.steps.length === 0) return null;
            const headingId = `${block.blockId}-heading`;
            const isVerticalEditorial =
              block.presentation?.variant === "vertical-editorial";
            const processSectionClass = isVerticalEditorial
              ? "sf-section sf-section-alt sf-process-section"
              : "sf-section sf-section-alt sf-process-section sf-process-section--frameless";
            return (
              <section
                key={block.blockId}
                className={withLocalClass(processSectionClass, block.localStyle)}
                aria-labelledby={headingId}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container sf-process-shell">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.productionWorkflow}
                    </span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.subheading ? (
                      <p className="sf-section-subtitle">{p.subheading}</p>
                    ) : null}
                  </div>
                  <ol className="sf-process-grid">
                    {p.steps.map((step, stepIdx) => {
                      const rawNum = step.stepNumber.trim();
                      const formattedNum = /^\d{1,2}$/.test(rawNum)
                        ? rawNum.padStart(2, "0")
                        : rawNum || String(stepIdx + 1).padStart(2, "0");
                      return (
                        <li key={`${step.stepNumber}-${stepIdx}`} className="sf-process-step">
                          <span className="sf-process-num" aria-hidden="true">
                            {formattedNum}
                          </span>
                          <div className="sf-process-copy">
                            <h3>{step.title}</h3>
                            <p>{step.description}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </section>
            );
          }

          case "BuyerFaqAccordionBlock": {
            const p = block.props as unknown as FaqProps;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-section-alt sf-accordion", block.localStyle)}
                aria-labelledby={headingId}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.buyerQa}
                    </span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>
                  <div className="sf-accordion-list">
                    {p.items.map((item) => (
                      <details key={item.id} name={p.groupName || undefined}>
                        <summary>{item.question}</summary>
                        <div className="sf-accordion-answer">
                          <p style={{ margin: 0 }}>{item.answer}</p>
                        </div>
                      </details>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "RfqInquiryFormBlock": {
            const p = block.props as unknown as RfqProps;
            const headingId = `${block.blockId}-rfq-heading`;
            const rfqLang = inferPageLocale(blocks, p.locale || pageLocale);
            const rfqUi = BLOCK_UI[rfqLang];
            const checklistTitle = p.checklistTitle || rfqUi.checklistTitle;
            const checklistItems =
              p.checklistItems && p.checklistItems.length > 0
                ? p.checklistItems
                : rfqUi.checklistItems;
            const whatsappHref = buildWhatsappHref(p.whatsapp);

            return (
              <section
                id="rfq"
                key={block.blockId}
                className={withLocalClass("sf-section sf-section-alt sf-rfq-section", block.localStyle)}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-rfq-layout">
                    <div className="sf-rfq-intro">
                      <span className="sf-eyebrow">
                        {p.eyebrow ?? rfqUi.directInquiry}
                      </span>
                      <HeadingTag id={headingId} className="sf-section-title">
                        {p.heading}
                      </HeadingTag>
                      <p className="sf-section-subtitle">{p.subheading}</p>

                      <div className="sf-rfq-checklist">
                        <strong>{checklistTitle}</strong>
                        <ul>
                          {checklistItems.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>

                      {(p.contactEmail || p.contactPhone || p.whatsapp) && (
                        <div className="sf-rfq-contact-cards">
                          {p.contactEmail && (
                            <a className="sf-rfq-channel" href={`mailto:${p.contactEmail}`}>
                              <span>{rfqUi.emailLabel}</span>
                              <strong>{p.contactEmail}</strong>
                            </a>
                          )}
                          {p.contactPhone && (
                            <a className="sf-rfq-channel" href={`tel:${p.contactPhone}`}>
                              <span>{rfqUi.phoneLabel}</span>
                              <strong>{p.contactPhone}</strong>
                            </a>
                          )}
                          {p.whatsapp && whatsappHref && (
                            <a
                              className="sf-rfq-channel"
                              href={whatsappHref}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <span>WhatsApp</span>
                              <strong>{p.whatsapp}</strong>
                            </a>
                          )}
                        </div>
                      )}
                      <div className="sf-rfq-partner-strip">
                        <span>{rfqUi.resellerPrompt}</span>
                        <a
                          className="sf-reseller-link"
                          href={resolveHref(`/${rfqLang}/contact?intent=reseller#rfq`)}
                        >
                          {rfqUi.resellerCtaLabel} <span aria-hidden="true">→</span>
                        </a>
                      </div>
                    </div>

                    <div className="sf-rfq-form-card">
                      <RfqFormClient
                        headingId={headingId}
                        tenantId={p.tenantId}
                        locale={p.locale}
                        contactEmail={p.contactEmail}
                        submitEndpoint={
                          linkPrefix.startsWith("/preview/")
                            ? linkPrefix + "/inquiries"
                            : p.submitEndpoint
                        }
                        product={p.product}
                        choices={p.choices}
                        customLabels={p.formLabels}
                      />
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          case "CaseStudiesBlock": {
            const p = block.props as unknown as CaseStudiesProps;
            if (!p.items?.length) return null;
            const caseVariant = block.presentation?.variant;
            const useStaticVariant =
              caseVariant === "editorial-split" || caseVariant === "compact-strip";
            const dossierItems: CaseStudyDossierItem[] = p.items.map((item) => ({
              id: item.id,
              title: item.title,
              industry: item.industry,
              summary: item.summary,
              outcome: item.outcome,
              metrics: item.metrics,
              ...(isValidBlockImage(item.image)
                ? {
                    image: {
                      src: resolveMedia(item.image.src),
                      alt: item.image.alt,
                      width: item.image.width,
                      height: item.image.height,
                      mediaRole: item.image.mediaRole,
                      focalPoint: item.image.focalPoint,
                    },
                  }
                : {}),
              ...(item.href ? { href: resolveHref(item.href) } : {}),
            }));

            return (
              <section
                key={block.blockId}
                className={withLocalClass(
                  useStaticVariant
                    ? "sf-section sf-section-alt sf-cases-section"
                    : "sf-section sf-section-alt sf-cases-section sf-cases-section--dossier",
                  block.localStyle
                )}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.caseStudiesEyebrow}
                    </span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                    {p.subheading ? (
                      <p className="sf-section-subtitle">{p.subheading}</p>
                    ) : null}
                  </div>
                  {useStaticVariant ? (
                    <div className="sf-cases-grid">
                      {p.items.map((item) => {
                        const hasImg = isValidBlockImage(item.image);
                        return (
                          <article
                            key={item.id}
                            className={hasImg ? "sf-case-card has-image" : "sf-case-card"}
                          >
                            {hasImg && item.image ? (
                              <div className="sf-case-media">
                                <ResponsivePicture
                                  image={item.image}
                                  resolveMedia={resolveMedia}
                                  locale={pageLocale}
                                  sizes="(max-width: 767px) 100vw, 33vw"
                                  loading="lazy"
                                />
                              </div>
                            ) : null}
                            <div className="sf-case-body">
                              <span className="sf-case-industry">{item.industry}</span>
                              <h3 className="sf-case-title">{item.title}</h3>
                              <p className="sf-case-summary">{item.summary}</p>
                              <div className="sf-case-outcome">
                                <strong>{ui.caseOutcomeLabel}</strong>
                                <p>{item.outcome}</p>
                              </div>
                              {item.metrics && item.metrics.length > 0 ? (
                                <dl className="sf-case-metrics">
                                  {item.metrics.slice(0, 3).map((m) => (
                                    <div key={`${item.id}-${m.label}`}>
                                      <dt>{m.label}</dt>
                                      <dd>{wrapMeasurement(m.value)}</dd>
                                    </div>
                                  ))}
                                </dl>
                              ) : null}
                              {item.href ? (
                                <a className="sf-case-link" href={resolveHref(item.href)}>
                                  {ui.caseDetailCta} <span aria-hidden="true">→</span>
                                </a>
                              ) : null}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <CaseStudyDossierClient
                      items={dossierItems}
                      locale={pageLocale}
                      outcomeLabel={ui.caseOutcomeLabel}
                      detailCtaLabel={ui.caseDetailCta}
                    />
                  )}
                </div>
              </section>
            );
          }

          case "ResourceDownloadsBlock": {
            const p = block.props as unknown as ResourceDownloadsProps;
            if (!p.items?.length) return null;
            const variant = block.presentation?.variant ?? "table";
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-resources-section", block.localStyle)}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.resourcesEyebrow}
                    </span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                    {p.subheading ? (
                      <p className="sf-section-subtitle">{p.subheading}</p>
                    ) : null}
                  </div>
                  <div
                    className={
                      variant === "card-grid"
                        ? "sf-resources-grid"
                        : "sf-resources-list"
                    }
                  >
                    {p.items.map((item) => {
                      const isDirectMedia =
                        item.href.startsWith("/media/") ||
                        /\.(?:pdf|zip|step|stp|dxf|dwg|xlsx?|csv|docx?)(?:[?#]|$)/i.test(item.href);
                      const actionHref = isDirectMedia
                        ? resolveMedia(item.href)
                        : resolveHref(
                            /\/contact(?:$|[?#])/i.test(item.href)
                              ? appendContactIntentQuery(item.href, "datasheet")
                              : item.href
                          );
                      const actionLabel =
                        p.downloadLabel ??
                        (isDirectMedia ? ui.downloadLabel : ui.requestFileLabel);
                      return (
                        <article key={item.id} className="sf-resource-row">
                          <div className="sf-resource-main">
                            <div className="sf-resource-chips">
                              <span className="sf-resource-cat">
                                {ui.resourceCategories[item.category]}
                              </span>
                              <span className="sf-resource-fmt">
                                {item.format}
                                {item.sizeLabel ? ` · ${item.sizeLabel}` : ""}
                              </span>
                            </div>
                            <h3 className="sf-resource-title">{item.title}</h3>
                            {item.description ? (
                              <p className="sf-resource-desc">{item.description}</p>
                            ) : null}
                          </div>
                          <div className="sf-resource-action">
                            <a
                              href={actionHref}
                              className="sf-btn sf-btn-secondary sf-resource-btn"
                              {...(isDirectMedia ? { download: "" } : {})}
                            >
                              {actionLabel} <span aria-hidden="true">{isDirectMedia ? "↓" : "→"}</span>
                            </a>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  <div className="sf-resources-partner-bar">
                    <span className="sf-resources-partner-copy">{ui.resellerPrompt}</span>
                    <a
                      className="sf-btn sf-btn-secondary sf-reseller-link"
                      href={resolveHref(`/${pageLocale}/contact?intent=reseller#rfq`)}
                    >
                      {ui.resellerCtaLabel} <span aria-hidden="true">→</span>
                    </a>
                  </div>
                </div>
              </section>
            );
          }

          case "TestimonialsBlock": {
            const p = block.props as unknown as TestimonialsProps;
            if (!p.items?.length) return null;
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-section-alt sf-testimonials-section", block.localStyle)}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? ui.testimonialsEyebrow}
                    </span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                    {p.subheading ? (
                      <p className="sf-section-subtitle">{p.subheading}</p>
                    ) : null}
                  </div>
                  <div className="sf-testimonials-grid">
                    {p.items.map((item) => (
                      <figure key={item.id} className="sf-testimonial-card">
                        <svg
                          className="sf-quote-mark"
                          viewBox="0 0 24 24"
                          width="24"
                          height="24"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <path d="M7.17 17c.51 0 .98-.29 1.2-.74l1.42-2.84c.14-.28.21-.58.21-.89V8c0-.55-.45-1-1-1H5c-.55 0-1 .45-1 1v4c0 .55.45 1 1 1h2l-1.03 2.06c-.45.89.2 1.94 1.2 1.94zm10 0c.51 0 .98-.29 1.2-.74l1.42-2.84c.14-.28.21-.58.21-.89V8c0-.55-.45-1-1-1h-4c-.55 0-1 .45-1 1v4c0 .55.45 1 1 1h2l-1.03 2.06c-.45.89.2 1.94 1.2 1.94z" />
                        </svg>
                        <blockquote className="sf-testimonial-quote">
                          “{item.quote}”
                        </blockquote>
                        <figcaption className="sf-testimonial-author">
                          <strong>{item.author}</strong>
                          <span>
                            {item.role} · {item.company}
                          </span>
                          {item.region ? (
                            <span className="sf-testimonial-region">{item.region}</span>
                          ) : null}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "MediaStoryBlock": {
            const p = block.props as unknown as MediaStoryProps;
            const hasImg = isValidBlockImage(p.image);
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-media-story-section", block.localStyle)}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div
                    className={
                      hasImg ? "sf-media-story-grid has-image" : "sf-media-story-grid"
                    }
                  >
                    <div className="sf-media-story-copy">
                      <span className="sf-eyebrow">
                        {p.eyebrow ?? ui.mediaStoryEyebrow}
                      </span>
                      <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                      <p className="sf-media-story-body">{p.body}</p>
                      {p.highlights && p.highlights.length > 0 ? (
                        <ul className="sf-media-story-list">
                          {p.highlights.map((hl) => (
                            <li key={hl}>{hl}</li>
                          ))}
                        </ul>
                      ) : null}
                      {p.ctaLabel && p.ctaHref ? (
                        <div className="sf-cta-row">
                          <a className="sf-btn" href={resolveHref(p.ctaHref)}>
                            {p.ctaLabel} <span aria-hidden="true">→</span>
                          </a>
                        </div>
                      ) : null}
                    </div>
                    {hasImg && p.image ? (
                      <div
                        className="sf-media-story-visual"
                        data-layout-fallback={p.image.layoutFallback}
                      >
                        <ResponsivePicture
                          image={p.image}
                          resolveMedia={resolveMedia}
                          locale={pageLocale}
                          sizes="(max-width: 767px) 100vw, 50vw"
                          loading="lazy"
                        />
                      </div>
                    ) : null}
                  </div>
                </div>
              </section>
            );
          }

          case "SplitLayoutBlock": {
            const p = block.props as unknown as SplitLayoutProps;
            const leftBlocks = depth < 2 ? (block.slots?.left ?? []) : [];
            const rightBlocks = depth < 2 ? (block.slots?.right ?? []) : [];
            if (leftBlocks.length === 0 && rightBlocks.length === 0) return null;
            const variantRatio = block.presentation?.variant;
            const resolvedRatio: SplitLayoutProps["ratio"] =
              variantRatio === "50-50" ||
              variantRatio === "60-40" ||
              variantRatio === "40-60" ||
              variantRatio === "sticky-left"
                ? variantRatio
                : (p.ratio ?? "50-50");
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-split-layout-section", block.localStyle)}
                data-ratio={resolvedRatio}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  {p.heading ? (
                    <div className="sf-section-header">
                      {p.eyebrow ? <span className="sf-eyebrow">{p.eyebrow}</span> : null}
                      <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                      {p.subheading ? (
                        <p className="sf-section-subtitle">{p.subheading}</p>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="sf-split-layout-grid">
                    <div className="sf-split-slot sf-split-slot-left">
                      {leftBlocks.map((child, ci) => (
                        <div key={child.blockId} className="sf-slot-child">
                          {renderBlock(child, ci + 1, depth + 1, blockTargetId, "left", blockCanonicalKey)}
                        </div>
                      ))}
                    </div>
                    <div className="sf-split-slot sf-split-slot-right">
                      {rightBlocks.map((child, ci) => (
                        <div key={child.blockId} className="sf-slot-child">
                          {renderBlock(child, ci + 1, depth + 1, blockTargetId, "right", blockCanonicalKey)}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          case "BentoGridBlock": {
            const p = block.props as unknown as BentoGridProps;
            const slotCells = depth < 2 ? (block.slots?.cells ?? []) : [];
            const items = p.items ?? [];
            if (items.length === 0 && slotCells.length === 0) return null;
            return (
              <section
                key={block.blockId}
                className={withLocalClass("sf-section sf-bento-grid-section", block.localStyle)}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">{p.eyebrow ?? ui.bentoEyebrow}</span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                    {p.subheading ? (
                      <p className="sf-section-subtitle">{p.subheading}</p>
                    ) : null}
                  </div>
                  {items.length > 0 ? (
                    <div className="sf-bento-canvas">
                      {items.map((item) => {
                        const hasImg = isValidBlockImage(item.image);
                        return (
                          <article
                            key={item.id}
                            className={`sf-bento-cell is-${item.span ?? "normal"}${hasImg ? " has-image" : ""}`}
                            {...sfTarget(inspectable, {
                              kind: "subitem",
                              targetId: `${blockTargetId}/items/${item.id}`,
                              canonicalKey: `${blockCanonicalKey}/items/${item.id}`,
                              targetType: "bento-item",
                              label: item.title || item.id,
                              parentTargetId: blockTargetId,
                              slotName: "items",
                            })}
                          >
                            {hasImg && item.image ? (
                              <div className="sf-bento-cell-media">
                                <ResponsivePicture
                                  image={item.image}
                                  resolveMedia={resolveMedia}
                                  locale={pageLocale}
                                  sizes="(max-width: 767px) 100vw, 33vw"
                                  loading="lazy"
                                />
                              </div>
                            ) : null}
                            <div className="sf-bento-cell-body">
                              {item.badge ? (
                                <span className="sf-bento-badge">{item.badge}</span>
                              ) : null}
                              {item.value ? (
                                <p className="sf-bento-value">{wrapMeasurement(item.value)}</p>
                              ) : null}
                              <h3 className="sf-bento-title">
                                {item.href ? (
                                  <a className="sf-card-link" href={resolveHref(item.href)}>
                                    {item.title}
                                  </a>
                                ) : (
                                  item.title
                                )}
                              </h3>
                              {item.description ? (
                                <p className="sf-bento-desc">{item.description}</p>
                              ) : null}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : null}
                  {slotCells.length > 0 ? (
                    <div className="sf-bento-slot-cells">
                      {slotCells.map((child, ci) => (
                        <div key={child.blockId} className="sf-slot-child">
                          {renderBlock(child, ci + 1, depth + 1, blockTargetId, "cells", blockCanonicalKey)}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </section>
            );
          }

          case "ArticleListBlock": {
            const p = block.props as unknown as ArticleListProps;
            const headingId = `${block.blockId}-heading`;
            const rawVariant = block.presentation?.variant;
            const variant =
              rawVariant === "editorial-list" || rawVariant === "card-rows"
                ? rawVariant
                : "magazine-grid";
            const articles = Array.isArray(p.articles) ? p.articles : [];
            const categories = (p.categories ?? []).filter(Boolean);
            const categoryCounts = new Map<string, number>();
            for (const item of articles) {
              if (item.category) {
                categoryCounts.set(item.category, (categoryCounts.get(item.category) ?? 0) + 1);
              }
            }
            const CardHeadingTag = HeadingTag === "h1" ? "h2" : "h3";

            /** 渲染单篇杂志化文章卡片，根据 lead 与 variant 自适应视觉层级。 */
            const renderArticleCard = (
              article: ArticleListItem,
              position: number,
              isLead = false
            ) => {
              const hasCover = isValidMediaPath(article.coverImage);
              const pubDate = formatArticleDate(article.publishedAt, pageLocale);
              const cardClasses = [
                "sf-article-card",
                isLead ? "sf-article-card--lead" : "",
                variant === "editorial-list" ? "sf-article-card--row" : "",
                variant === "card-rows" ? "sf-article-card--compact" : "",
                hasCover ? "has-cover" : "",
              ]
                .filter(Boolean)
                .join(" ");
              const itemTarget = sfTarget(Boolean(inspectable), {
                kind: "subitem",
                targetId: `${blockTargetId}/articles/${article.id}`,
                canonicalKey: `${blockCanonicalKey}/articles/${article.slug}`,
                targetType: "article-card",
                label: article.title,
                parentTargetId: blockTargetId,
                slotName: "articles",
              });

              return (
                <article key={article.id} className={cardClasses} {...itemTarget}>
                  {hasCover && article.coverImage ? (
                    <div className="sf-article-card-media">
                      <img
                        src={resolveMedia(article.coverImage)}
                        alt={article.title}
                        fetchPriority={index === 0 && position === 0 ? "high" : undefined}
                        loading={index === 0 && position === 0 ? "eager" : "lazy"}
                      />
                    </div>
                  ) : null}

                  <div className="sf-article-card-body">
                    <div className="sf-article-card-meta">
                      {isLead ? (
                        <span className="sf-article-featured-badge">
                          {ui.articleFeaturedBadge}
                        </span>
                      ) : null}
                      {article.category ? (
                        <span className="sf-article-category-pill">{article.category}</span>
                      ) : null}
                      <span className="sf-article-meta-sep" aria-hidden="true">
                        ·
                      </span>
                      <span className="sf-article-read-time">
                        {article.readingMinutes} {ui.articleReadTimeSuffix}
                      </span>
                      {pubDate ? (
                        <>
                          <span className="sf-article-meta-sep" aria-hidden="true">
                            ·
                          </span>
                          <time className="sf-article-date" dateTime={pubDate.dateTime}>
                            {pubDate.display}
                          </time>
                        </>
                      ) : null}
                    </div>

                    <CardHeadingTag className="sf-article-card-title">
                      <a className="sf-card-link" href={resolveHref(article.href)}>
                        {article.title}
                      </a>
                    </CardHeadingTag>

                    {article.summary ? (
                      <p className="sf-article-card-summary">{article.summary}</p>
                    ) : null}

                    {article.tags && article.tags.length > 0 && variant !== "card-rows" ? (
                      <div className="sf-tag-row sf-article-card-tags">
                        {article.tags.slice(0, isLead ? 4 : 3).map((tag) => (
                          <span key={tag} className="sf-tag-chip">
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <footer className="sf-article-card-foot">
                      <span className="sf-article-card-cta">
                        {ui.articleReadMore} <span aria-hidden="true">→</span>
                      </span>
                    </footer>
                  </div>
                </article>
              );
            };

            const leadArticle = variant === "magazine-grid" ? articles[0] : undefined;
            const gridArticles =
              variant === "magazine-grid" ? articles.slice(1) : articles;

            return (
              <section
                key={block.blockId}
                className={withLocalClass(
                  `sf-section sf-article-list sf-article-list--${variant}`,
                  block.localStyle
                )}
                aria-labelledby={headingId}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-article-list-header-bar">
                    <div className="sf-section-header">
                      <span className="sf-eyebrow">
                        {p.eyebrow ?? ui.articlesEyebrow}
                      </span>
                      <HeadingTag id={headingId} className="sf-section-title">
                        {p.heading}
                      </HeadingTag>
                      {p.intro ? (
                        <p className="sf-section-subtitle">{p.intro}</p>
                      ) : null}
                    </div>
                    {p.ctaLabel && p.ctaHref && articles.length > 0 ? (
                      <div className="sf-article-list-action">
                        <a
                          className="sf-btn sf-btn-secondary"
                          href={resolveHref(p.ctaHref)}
                        >
                          {p.ctaLabel} <span aria-hidden="true">→</span>
                        </a>
                      </div>
                    ) : null}
                  </div>

                  {categories.length > 0 && articles.length > 0 ? (
                    <div className="sf-article-categories" role="list">
                      {categories.map((cat) => {
                        const count = categoryCounts.get(cat);
                        return (
                          <span key={cat} role="listitem" className="sf-article-cat-pill">
                            <span>{cat}</span>
                            {typeof count === "number" && count > 0 ? (
                              <small>{count}</small>
                            ) : null}
                          </span>
                        );
                      })}
                    </div>
                  ) : null}

                  {articles.length === 0 ? (
                    <div className="sf-article-empty">
                      <span className="sf-article-empty-icon" aria-hidden="true">
                        <FeatureIconSvg name="layers" />
                      </span>
                      <CardHeadingTag className="sf-article-empty-title">
                        {ui.articleEmptyTitle}
                      </CardHeadingTag>
                      <p className="sf-article-empty-desc">{ui.articleEmptyDesc}</p>
                      {p.ctaLabel && p.ctaHref ? (
                        <a
                          className="sf-btn sf-btn-secondary"
                          href={resolveHref(p.ctaHref)}
                        >
                          {p.ctaLabel} <span aria-hidden="true">→</span>
                        </a>
                      ) : null}
                    </div>
                  ) : variant === "magazine-grid" ? (
                    <div className="sf-article-magazine-stack">
                      {leadArticle ? renderArticleCard(leadArticle, 0, true) : null}
                      {gridArticles.length > 0 ? (
                        <div className="sf-article-grid">
                          {gridArticles.map((art, i) =>
                            renderArticleCard(art, i + 1, false)
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : variant === "editorial-list" ? (
                    <div className="sf-article-editorial-rows">
                      {articles.map((art, i) => renderArticleCard(art, i, false))}
                    </div>
                  ) : (
                    <div className="sf-article-compact-grid">
                      {articles.map((art, i) => renderArticleCard(art, i, false))}
                    </div>
                  )}
                </div>
              </section>
            );
          }

          case "ArticleDetailBlock": {
            const p = block.props as unknown as ArticleDetailProps;
            const variantOverride = block.presentation?.variant;
            const resolvedLayout: ArticleLayoutPreset =
              variantOverride === "editorial-guide" ||
              variantOverride === "case-deep-dive" ||
              variantOverride === "comparison-brief" ||
              variantOverride === "product-spotlight"
                ? variantOverride
                : normalizeArticleLayout(p.layout);
            const sections = Array.isArray(p.sections) ? p.sections : [];
            const faqs = Array.isArray(p.faqs) ? p.faqs : [];
            const relatedProducts = Array.isArray(p.relatedProducts)
              ? p.relatedProducts
              : [];
            const formattedSources = formatArticleSourceRefs(
              Array.isArray(p.sourceRefs) ? p.sourceRefs : [],
              pageLocale
            );
            const hasCover = isValidMediaPath(p.coverImage);
            const pubDate = formatArticleDate(p.publishedAt, pageLocale);
            const updDate = formatArticleDate(p.updatedAt, pageLocale);
            const showUpdated = Boolean(
              updDate && (!pubDate || updDate.dateTime !== pubDate.dateTime)
            );
            const SectionHeadingTag = HeadingTag === "h1" ? "h2" : "h3";
            const SubCardHeadingTag = SectionHeadingTag === "h2" ? "h3" : "h4";
            const tocHeadingId = `${block.blockId}-toc-heading`;
            const faqHeadingId = `${block.blockId}-faq-heading`;
            const relatedHeadingId = `${block.blockId}-related-heading`;

            const tocEntries = sections
              .map((sec, idx) => ({
                id: sec.id,
                anchor: buildArticleSectionAnchor(block.blockId, sec.id, idx),
                heading: sec.heading,
                kind: sec.kind,
                indexLabel: String(idx + 1).padStart(2, "0"),
              }))
              .filter((entry) => entry.heading.trim().length > 0);

            const showSidebarToc =
              (resolvedLayout === "editorial-guide" ||
                resolvedLayout === "case-deep-dive") &&
              tocEntries.length >= 2;
            const showJumpNav = !showSidebarToc && tocEntries.length >= 3;

            return (
              <section
                key={block.blockId}
                className={withLocalClass(
                  `sf-section sf-article-detail sf-article-detail--${resolvedLayout}`,
                  block.localStyle
                )}
                {...blockStyleProp}
                {...presAttrs}
              >
                <div className="sf-container sf-article-detail-container">
                  {p.backHref ? (
                    <nav
                      className="sf-article-back-nav"
                      aria-label={p.backLabel || ui.articleBackFallback}
                    >
                      <a
                        className="sf-article-back-link"
                        href={resolveHref(p.backHref)}
                      >
                        <span aria-hidden="true">←</span>
                        <span>{p.backLabel || ui.articleBackFallback}</span>
                      </a>
                    </nav>
                  ) : null}

                  <article className="sf-article-entry">
                    <header
                      className={
                        hasCover ? "sf-article-hero has-cover" : "sf-article-hero"
                      }
                    >
                      <div className="sf-article-hero-copy">
                        <div className="sf-article-kicker">
                          {p.category ? (
                            <span className="sf-article-category-pill">
                              {p.category}
                            </span>
                          ) : null}
                          <span className="sf-article-layout-tag">
                            {ui.articleLayoutLabels[resolvedLayout]}
                          </span>
                        </div>

                        <HeadingTag className="sf-article-title">{p.title}</HeadingTag>

                        {p.summary ? (
                          <p className="sf-article-summary">{p.summary}</p>
                        ) : null}

                        <div className="sf-article-hero-meta">
                          {p.authorName ? (
                            <span className="sf-article-meta-item">
                              <span className="sf-article-meta-label">
                                {ui.articleAuthorPrefix}
                              </span>{" "}
                              <strong>{p.authorName}</strong>
                            </span>
                          ) : null}
                          {pubDate ? (
                            <span className="sf-article-meta-item">
                              <time dateTime={pubDate.dateTime}>{pubDate.display}</time>
                            </span>
                          ) : null}
                          {showUpdated && updDate ? (
                            <span className="sf-article-meta-item">
                              {ui.articleUpdatedLabel}{" "}
                              <time dateTime={updDate.dateTime}>{updDate.display}</time>
                            </span>
                          ) : null}
                          <span className="sf-article-meta-item sf-article-read-time">
                            {p.readingMinutes} {ui.articleReadTimeSuffix}
                          </span>
                        </div>

                        {p.tags && p.tags.length > 0 ? (
                          <div className="sf-tag-row sf-article-hero-tags">
                            {p.tags.map((tag) => (
                              <span key={tag} className="sf-tag-chip">
                                {tag}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>

                      {hasCover && p.coverImage ? (
                        <figure className="sf-article-cover">
                          <img
                            src={resolveMedia(p.coverImage)}
                            alt={p.title}
                            fetchPriority={index === 0 ? "high" : undefined}
                            loading={index === 0 ? "eager" : "lazy"}
                          />
                        </figure>
                      ) : null}
                    </header>

                    {showJumpNav ? (
                      <nav
                        className="sf-article-jump-nav"
                        aria-label={ui.articleTocHeading}
                      >
                        <span className="sf-article-jump-label">
                          {ui.articleTocHeading}
                        </span>
                        <div className="sf-article-jump-pills">
                          {tocEntries.map((entry) => (
                            <a
                              key={entry.id}
                              className="sf-article-jump-pill"
                              href={`#${entry.anchor}`}
                            >
                              {entry.heading}
                            </a>
                          ))}
                        </div>
                      </nav>
                    ) : null}

                    <div
                      className={
                        showSidebarToc
                          ? "sf-article-body-layout has-toc"
                          : "sf-article-body-layout"
                      }
                    >
                      {showSidebarToc ? (
                        <aside
                          className="sf-article-toc"
                          aria-labelledby={tocHeadingId}
                        >
                          <p id={tocHeadingId} className="sf-article-toc-title">
                            {ui.articleTocHeading}
                          </p>
                          <nav aria-labelledby={tocHeadingId}>
                            <ol className="sf-article-toc-list">
                              {tocEntries.map((entry) => (
                                <li key={entry.id}>
                                  <a
                                    className="sf-article-toc-link"
                                    href={`#${entry.anchor}`}
                                  >
                                    <span
                                      className="sf-article-toc-num"
                                      aria-hidden="true"
                                    >
                                      {entry.indexLabel}
                                    </span>
                                    <span>{entry.heading}</span>
                                  </a>
                                </li>
                              ))}
                            </ol>
                          </nav>
                        </aside>
                      ) : null}

                      <div className="sf-article-sections">
                        {sections.map((sec, secIdx) => {
                          const anchorId = buildArticleSectionAnchor(
                            block.blockId,
                            sec.id,
                            secIdx
                          );
                          const paragraphs = splitArticleParagraphs(sec.body);
                          const bullets = (sec.bullets ?? []).filter(Boolean);
                          const hasSecImage = isValidMediaPath(sec.imagePath);
                          const secNum = String(secIdx + 1).padStart(2, "0");
                          const sectionTarget = sfTarget(Boolean(inspectable), {
                            kind: "subitem",
                            targetId: `${blockTargetId}/sections/${sec.id}`,
                            canonicalKey: `${blockCanonicalKey}/sections/${sec.id}`,
                            targetType: `article-section:${sec.kind}`,
                            label: sec.heading || sec.id,
                            parentTargetId: blockTargetId,
                            slotName: "sections",
                          });

                          if (sec.kind === "key-takeaways") {
                            return (
                              <section
                                key={sec.id}
                                id={anchorId}
                                className="sf-article-section sf-article-takeaways"
                                {...sectionTarget}
                              >
                                <span className="sf-article-takeaways-eyebrow">
                                  {ui.articleTakeawaysLabel}
                                </span>
                                <SectionHeadingTag className="sf-article-section-heading">
                                  {sec.heading}
                                </SectionHeadingTag>
                                {paragraphs.map((para, pi) => (
                                  <p key={pi} className="sf-article-prose-p">
                                    {para}
                                  </p>
                                ))}
                                {bullets.length > 0 ? (
                                  <ul className="sf-article-takeaways-list">
                                    {bullets.map((bullet, bi) => (
                                      <li key={bi}>{bullet}</li>
                                    ))}
                                  </ul>
                                ) : null}
                              </section>
                            );
                          }

                          if (sec.kind === "comparison-table") {
                            const headers = (sec.tableHeaders ?? []).filter(Boolean);
                            const rows = sec.tableRows ?? [];
                            const tableCaptionId = `${anchorId}-caption`;
                            const tableCssVars: Record<string, string> = {};
                            headers.slice(1).forEach((hdr, colIdx) => {
                              tableCssVars[`--label-${colIdx + 2}`] = `"${hdr.replace(/["\\]/g, "")}"`;
                            });

                            return (
                              <section
                                key={sec.id}
                                id={anchorId}
                                className="sf-article-section sf-article-section--comparison"
                                {...sectionTarget}
                              >
                                <SectionHeadingTag className="sf-article-section-heading">
                                  {resolvedLayout === "case-deep-dive" ? (
                                    <span
                                      className="sf-article-sec-num"
                                      aria-hidden="true"
                                    >
                                      {secNum}
                                    </span>
                                  ) : null}
                                  <span>{sec.heading}</span>
                                </SectionHeadingTag>
                                {paragraphs.map((para, pi) => (
                                  <p key={pi} className="sf-article-prose-p">
                                    {para}
                                  </p>
                                ))}
                                {headers.length > 0 && rows.length > 0 ? (
                                  <div
                                    tabIndex={0}
                                    role="region"
                                    aria-labelledby={tableCaptionId}
                                    className="table-wrapper sf-article-table-wrap"
                                  >
                                    <table
                                      className="sf-data-table sf-article-table"
                                      style={tableCssVars as React.CSSProperties}
                                    >
                                      <caption
                                        id={tableCaptionId}
                                        className="visually-hidden"
                                      >
                                        {sec.heading}
                                      </caption>
                                      <thead>
                                        <tr>
                                          {headers.map((hdr, colIdx) => (
                                            <th key={`${hdr}-${colIdx}`} scope="col">
                                              {hdr}
                                            </th>
                                          ))}
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {rows.map((row, rowIdx) => (
                                          <tr key={rowIdx}>
                                            <th scope="row">{row[0] ?? "—"}</th>
                                            {headers.slice(1).map((_, colIdx) => (
                                              <td key={colIdx}>
                                                {row[colIdx + 1] ?? "—"}
                                              </td>
                                            ))}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : null}
                                {bullets.length > 0 ? (
                                  <ul className="sf-article-bullet-list">
                                    {bullets.map((bullet, bi) => (
                                      <li key={bi}>{bullet}</li>
                                    ))}
                                  </ul>
                                ) : null}
                              </section>
                            );
                          }

                          if (sec.kind === "media-callout") {
                            return (
                              <section
                                key={sec.id}
                                id={anchorId}
                                className={
                                  hasSecImage
                                    ? "sf-article-section sf-article-media-callout has-image"
                                    : "sf-article-section sf-article-media-callout"
                                }
                                {...sectionTarget}
                              >
                                <div className="sf-article-media-callout-copy">
                                  <SectionHeadingTag className="sf-article-section-heading">
                                    {resolvedLayout === "case-deep-dive" ? (
                                      <span
                                        className="sf-article-sec-num"
                                        aria-hidden="true"
                                      >
                                        {secNum}
                                      </span>
                                    ) : null}
                                    <span>{sec.heading}</span>
                                  </SectionHeadingTag>
                                  {paragraphs.map((para, pi) => (
                                    <p key={pi} className="sf-article-prose-p">
                                      {para}
                                    </p>
                                  ))}
                                  {bullets.length > 0 ? (
                                    <ul className="sf-article-bullet-list">
                                      {bullets.map((bullet, bi) => (
                                        <li key={bi}>{bullet}</li>
                                      ))}
                                    </ul>
                                  ) : null}
                                  {sec.ctaLabel && sec.ctaHref ? (
                                    <div className="sf-article-callout-cta">
                                      <a
                                        className="sf-btn sf-btn-secondary"
                                        href={resolveHref(sec.ctaHref)}
                                      >
                                        {sec.ctaLabel} <span aria-hidden="true">→</span>
                                      </a>
                                    </div>
                                  ) : null}
                                </div>

                                {hasSecImage && sec.imagePath ? (
                                  <figure className="sf-article-callout-figure">
                                    <img
                                      src={resolveMedia(sec.imagePath)}
                                      alt={sec.imageCaption || sec.heading}
                                      loading="lazy"
                                    />
                                    {sec.imageCaption ? (
                                      <figcaption>{sec.imageCaption}</figcaption>
                                    ) : null}
                                  </figure>
                                ) : null}
                              </section>
                            );
                          }

                          if (sec.kind === "cta-banner") {
                            return (
                              <section
                                key={sec.id}
                                id={anchorId}
                                className="sf-article-section sf-article-cta-banner"
                                {...sectionTarget}
                              >
                                <div className="sf-article-cta-copy">
                                  <SectionHeadingTag className="sf-article-cta-heading">
                                    {sec.heading}
                                  </SectionHeadingTag>
                                  {paragraphs.map((para, pi) => (
                                    <p key={pi} className="sf-article-cta-body">
                                      {para}
                                    </p>
                                  ))}
                                  {bullets.length > 0 ? (
                                    <ul className="sf-article-cta-bullets">
                                      {bullets.map((bullet, bi) => (
                                        <li key={bi}>{bullet}</li>
                                      ))}
                                    </ul>
                                  ) : null}
                                </div>
                                {sec.ctaLabel && sec.ctaHref ? (
                                  <div className="sf-article-cta-action">
                                    <a
                                      className="sf-btn sf-article-cta-btn"
                                      href={resolveHref(sec.ctaHref)}
                                    >
                                      {sec.ctaLabel} <span aria-hidden="true">→</span>
                                    </a>
                                  </div>
                                ) : null}
                              </section>
                            );
                          }

                          return (
                            <section
                              key={sec.id}
                              id={anchorId}
                              className="sf-article-section sf-article-section--prose"
                              {...sectionTarget}
                            >
                              <SectionHeadingTag className="sf-article-section-heading">
                                {resolvedLayout === "case-deep-dive" ? (
                                  <span
                                    className="sf-article-sec-num"
                                    aria-hidden="true"
                                  >
                                    {secNum}
                                  </span>
                                ) : null}
                                <span>{sec.heading}</span>
                              </SectionHeadingTag>
                              {paragraphs.map((para, pi) => (
                                <p key={pi} className="sf-article-prose-p">
                                  {para}
                                </p>
                              ))}
                              {bullets.length > 0 ? (
                                <ul className="sf-article-bullet-list">
                                  {bullets.map((bullet, bi) => (
                                    <li key={bi}>{bullet}</li>
                                  ))}
                                </ul>
                              ) : null}
                              {hasSecImage && sec.imagePath ? (
                                <figure className="sf-article-inline-figure">
                                  <img
                                    src={resolveMedia(sec.imagePath)}
                                    alt={sec.imageCaption || sec.heading}
                                    loading="lazy"
                                  />
                                  {sec.imageCaption ? (
                                    <figcaption>{sec.imageCaption}</figcaption>
                                  ) : null}
                                </figure>
                              ) : null}
                            </section>
                          );
                        })}
                      </div>
                    </div>

                    {faqs.length > 0 ? (
                      <section
                        className="sf-article-faq sf-accordion"
                        aria-labelledby={faqHeadingId}
                      >
                        <div className="sf-article-subblock-head">
                          <span className="sf-eyebrow">{ui.articleFaqEyebrow}</span>
                          <SectionHeadingTag
                            id={faqHeadingId}
                            className="sf-article-subblock-title"
                          >
                            {ui.articleFaqHeading}
                          </SectionHeadingTag>
                        </div>
                        <div className="sf-accordion-list sf-article-faq-list">
                          {faqs.map((faq, fi) => (
                            <details key={`${faq.question}-${fi}`}>
                              <summary>{faq.question}</summary>
                              <div className="sf-accordion-answer">
                                <p className="sf-article-faq-answer-p">{faq.answer}</p>
                                {faq.sourceRef ? (
                                  <span className="sf-td-source sf-article-faq-source">
                                    <span
                                      className="sf-source-check"
                                      aria-hidden="true"
                                    >
                                      ✓
                                    </span>
                                    <span>
                                      {formatVerifiedSource(faq.sourceRef, pageLocale)}
                                    </span>
                                  </span>
                                ) : null}
                              </div>
                            </details>
                          ))}
                        </div>
                      </section>
                    ) : null}

                    {relatedProducts.length > 0 ? (
                      <section
                        className="sf-article-related-products"
                        aria-labelledby={relatedHeadingId}
                      >
                        <div className="sf-article-subblock-head">
                          <span className="sf-eyebrow">
                            {ui.articleRelatedEyebrow}
                          </span>
                          <SectionHeadingTag
                            id={relatedHeadingId}
                            className="sf-article-subblock-title"
                          >
                            {ui.articleRelatedHeading}
                          </SectionHeadingTag>
                        </div>
                        <div className="sf-article-related-grid">
                          {relatedProducts.map((rel) => {
                            const hasRelImg = isValidMediaPath(rel.imagePath);
                            return (
                              <article
                                key={rel.slug}
                                className={
                                  hasRelImg
                                    ? "sf-article-related-card has-image"
                                    : "sf-article-related-card"
                                }
                              >
                                {hasRelImg && rel.imagePath ? (
                                  <div className="sf-article-related-media">
                                    <img
                                      src={resolveMedia(rel.imagePath)}
                                      alt={rel.name}
                                      loading="lazy"
                                    />
                                  </div>
                                ) : null}
                                <div className="sf-article-related-body">
                                  {rel.sku ? (
                                    <span className="sf-sku-chip">{rel.sku}</span>
                                  ) : null}
                                  <SubCardHeadingTag className="sf-article-related-title">
                                    <a
                                      className="sf-card-link"
                                      href={resolveHref(rel.href)}
                                    >
                                      {rel.name}
                                    </a>
                                  </SubCardHeadingTag>
                                  {rel.summary ? (
                                    <p className="sf-article-related-summary">
                                      {rel.summary}
                                    </p>
                                  ) : null}
                                  <footer className="sf-article-card-foot">
                                    <span className="sf-article-card-cta">
                                      {ui.viewSpecifications}{" "}
                                      <span aria-hidden="true">→</span>
                                    </span>
                                  </footer>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    ) : null}

                    {formattedSources.length > 0 ? (
                      <footer className="sf-article-sources">
                        <p className="sf-article-sources-title">
                          {ui.articleSourcesHeading}
                        </p>
                        <ul className="sf-article-sources-list">
                          {formattedSources.map((srcLabel) => (
                            <li key={srcLabel} className="sf-td-source">
                              <span className="sf-source-check" aria-hidden="true">
                                ✓
                              </span>
                              <span>{srcLabel}</span>
                            </li>
                          ))}
                        </ul>
                      </footer>
                    ) : null}
                  </article>
                </div>
              </section>
            );
          }

          default:
            return null;
        }
  };

  /** 仅在非首屏 Hero 且显式启用入场动效或站点档位为 editorial/expressive 时，按需包裹懒加载 Motion 容器。 */
  const renderWithOptionalMotion = (block: StorefrontBlock, index: number): React.ReactNode => {
    const rendered = renderBlock(block, index, 0);
    if (!rendered || inspectable || block.blockType === "HeroMetricsBlock") {
      return rendered;
    }
    const explicitEnter = block.presentation?.motion?.enter;
    const effectiveEnter: StorefrontMotionEnter =
      explicitEnter ??
      (motionProfile === "editorial" || motionProfile === "expressive"
        ? "fade-up"
        : "none");
    if (effectiveEnter === "none") {
      return rendered;
    }
    return (
      <MotionRevealClient
        key={block.blockId}
        enter={effectiveEnter}
        duration={block.presentation?.motion?.duration ?? (motionProfile === "editorial" ? "slow" : "base")}
        delayMs={block.presentation?.motion?.delayMs ?? 0}
      >
        {rendered}
      </MotionRevealClient>
    );
  };

  return <>{blocks.map((block, index) => renderWithOptionalMotion(block, index))}</>;
}
