import { visibleMetrics } from "./factory-metrics";
import { REQUIRED_BLOCK_TYPES } from "./structure-rules";
export * from "./structure-rules";
import { writeWorkspaceBlueprint } from "./blueprint-files";
export * from "./blueprint-files";
export { metricIssue } from "./factory-metrics";
import { checkDelivery } from "./delivery";
import {
  INDUSTRY_PAGE_SLUGS,
  collectTopicGroups,
  industryPageCopy,
  qualitySteps,
  resolveIndustryPages,
  samplingSteps,
  topicFaqs,
  topicProductLinks,
} from "./industry-pages";
export {
  INDUSTRY_FEATURE_LAYOUT,
  INDUSTRY_PAGE_CATALOG,
  INDUSTRY_PAGE_SLUGS,
  MAX_INDUSTRY_PAGES,
  applyIndustryPlan,
  availableIndustryPages,
  defaultIndustryPlan,
  industryPageCopy,
  industryPageEvidence,
} from "./industry-pages";
export { checkDelivery, browserVerified } from "./delivery";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  CompiledTenantSiteSchema,
  type BlockPresentation,
  type CompiledBlock,
  type CompiledPage,
  type CompiledTenantSite,
  type DesignTokens,
  type EnterpriseDossier,
  type IndustryKind,
  type MediaAsset,
  type ProductEntity,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { validateBlockInstance } from "@siteforge/blocks";
import {
  buildStandaloneSiteFiles,
  sanitizeFontName,
  type ManagedFilePolicy,
} from "./standalone-templates";
import {
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
} from "./workspace-layout";

export {
  STOREFRONT_VARIANT_CSS,
  buildFontStack,
  buildStandaloneSiteFiles,
  ensureContrastOnDark,
  ensureContrastOnWhite,
  resolveStorefrontTheme,
  safeHexColor,
  sanitizeFontName,
  type ButtonStyleVariant,
  type CardVariant,
  type DensityVariant,
  type HeaderVariant,
  type HeroVariant,
  type MediaFrameVariant,
  type RadiusVariant,
  type SectionRhythmVariant,
  type SkeletonVariant,
  type StorefrontTheme,
  type SurfaceMoodVariant,
  type TypographyMoodVariant,
} from "./standalone-templates";

export {
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
};

/** 合并大小写、空白和标点差异，语言之间独立计数。 */
export function normalizeFaq(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]+/gu, "");
}

/** 结合设计令牌、骨架与行业特征为高频区块分配差异化版式变体，并优先应用蓝图显式覆写。 */
function resolveDefaultBlockPresentation(
  block: CompiledBlock,
  tokens: DesignTokens,
  industry: IndustryKind,
  overrides?: Record<string, BlockPresentation>
): BlockPresentation | undefined {
  const inferred: BlockPresentation = {};
  const mood = tokens.surfaceMood;
  const skeleton = tokens.storefrontSkeleton;
  const typo = tokens.typographyMood;

  switch (block.blockType) {
    case "HeroMetricsBlock": {
      if (
        tokens.heroVariant === "editorial-fullbleed" ||
        tokens.heroVariant === "bento-showcase" ||
        tokens.heroVariant === "industrial-spec"
      ) {
        inferred.variant = tokens.heroVariant;
      }
      break;
    }
    case "ProductShowcaseGridBlock": {
      const products = (block.props as { products?: Array<{ image?: unknown }> }).products ?? [];
      const photoCount = products.filter((item) => Boolean(item.image)).length;
      if (skeleton === "brand-catalogue" || mood === "warm-editorial") {
        inferred.variant = industry === "apparel" ? "asymmetric-feature" : "lookbook-grid";
      } else if (skeleton === "industrial-precision" || (industry === "components" && tokens.density === "compact")) {
        inferred.variant = "compact-list";
      } else if (mood === "dark-tech" || (photoCount >= 4 && tokens.heroVariant === "bento-showcase")) {
        inferred.variant = "asymmetric-feature";
      }
      break;
    }
    case "FeatureHighlightsBlock": {
      if (skeleton === "brand-catalogue" || mood === "warm-editorial" || typo === "editorial-serif") {
        inferred.variant = "numbered-editorial";
      } else if (mood === "dark-tech" || skeleton === "conversion-landing" || tokens.heroVariant === "bento-showcase") {
        inferred.variant = "bento-grid";
      }
      break;
    }
    case "CategoryMatrixBlock": {
      const cats = (block.props as { categories?: Array<{ coverImage?: unknown }> }).categories ?? [];
      const hasCovers = cats.some((c) => Boolean(c.coverImage));
      if ((skeleton === "brand-catalogue" || mood === "warm-editorial") && hasCovers) {
        inferred.variant = "editorial-tiles";
      } else if (skeleton === "industrial-precision" || mood === "industrial-grid") {
        inferred.variant = "compact-directory";
      }
      break;
    }
    case "FactoryProofGalleryBlock": {
      if (mood === "warm-editorial" || typo === "editorial-serif") {
        inferred.variant = "editorial-dossier";
      } else if (mood === "industrial-grid" || mood === "dark-tech" || skeleton === "conversion-landing") {
        inferred.variant = "split-showcase";
      }
      break;
    }
    case "ProcessTimelineBlock": {
      if (skeleton === "industrial-precision" || mood === "industrial-grid") {
        inferred.variant = "connected-rail";
      } else if (skeleton === "brand-catalogue" || mood === "warm-editorial") {
        inferred.variant = "vertical-editorial";
      }
      break;
    }
    default:
      break;
  }

  const merged: BlockPresentation = {
    ...inferred,
    ...(block.presentation ?? {}),
    ...(overrides?.[block.blockType] ?? {}),
    ...(overrides?.[block.blockId] ?? {}),
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

export type DeliveryMode = "fleet-hosted" | "standalone-eject" | "dual-ready";

export interface ManagedSiteManifest {
  schemaVersion: 1;
  tenantId: string;
  templateVersion: string;
  syncedAt: string;
  managedFiles: Record<
    string,
    {
      sha256: string;
      policy: ManagedFilePolicy;
    }
  >;
}

export interface MaterializeSiteResult {
  site: CompiledTenantSite;
  siteDir: string;
  exportedFiles: string[];
  updatedFiles: string[];
  skippedCustomizedFiles: string[];
}

export interface ProvisionWorkspaceResult extends MaterializeSiteResult {
  paths: TenantWorkspacePaths;
  registryPath: string;
}

export const TEMPLATE_VERSION = "nextjs16-dual-v2";

/** 统一换行符计算文本 SHA-256，防止 Windows CRLF 与 LF 差异误判文件已被人工修改。 */
export function computeNormalizedSha256(content: string): string {
  return createHash("sha256")
    .update(content.replace(/\r\n/g, "\n"), "utf-8")
    .digest("hex");
}

/** 检查独立站目录内当前有哪些受管模板文件已被人工定制修改。 */
export function inspectCustomizedSiteFiles(siteDir: string): string[] {
  const lockPath = join(siteDir, "siteforge.manifest.json");
  if (!existsSync(lockPath)) return [];
  try {
    const manifest = JSON.parse(
      readFileSync(lockPath, "utf-8")
    ) as ManagedSiteManifest;
    const customized: string[] = [];
    for (const [relPath, meta] of Object.entries(manifest.managedFiles ?? {})) {
      if (meta.policy !== "template") continue;
      const absPath = join(siteDir, relPath);
      if (!existsSync(absPath)) continue;
      const currentHash = computeNormalizedSha256(
        readFileSync(absPath, "utf-8")
      );
      if (currentHash !== meta.sha256) {
        customized.push(relPath);
      }
    }
    return customized;
  } catch {
    return [];
  }
}

interface UiLabels {
  home: string;
  products: string;
  about: string;
  contact: string;
  requestQuote: string;
  viewCatalog: string;
  categoriesHeading: string;
  showcaseHeading: string;
  showcaseSubheading: string;
  showcaseCta: string;
  brandsHeading: string;
  processHeading: string;
  specsHeading: string;
  comparisonHeading: string;
  factoryProofHeading: string;
  faqHeading: string;
  inquiryHeading: string;
  inquirySubheading: string;
  highlightsHeading: string;
  faqNav: string;
  pending: string;
  unitVerified: string;
  spotlightTitle: string;
  regionHeading: string;
  emailLabel: string;
  phoneLabel: string;
  specColParam: string;
  specColValue: string;
  specColSource: string;
  formReqLabel: string;
  formReqHint: string;
  formSubmitLabel: string;
}

const UI_DICTIONARY: Record<string, UiLabels> = {
  en: {
    home: "Home",
    products: "Equipment",
    about: "Factory & Quality",
    contact: "Request Quote",
    requestQuote: "Request Engineering Quote",
    viewCatalog: "Explore Equipment",
    categoriesHeading: "Industrial Equipment Categories",
    showcaseHeading: "Featured Product Portfolio",
    showcaseSubheading: "Verified models, core specifications, and direct factory supply.",
    showcaseCta: "View Specifications",
    brandsHeading: "Trusted by Global Partners & Brands",
    processHeading: "Engineering & Manufacturing Workflow",
    specsHeading: "Technical Specifications",
    comparisonHeading: "Model Selection & Parameter Comparison",
    factoryProofHeading: "Manufacturing Capability & Certifications",
    faqHeading: "Engineering & Buyer FAQs",
    inquiryHeading: "Request a Custom Automation Solution & Quote",
    inquirySubheading:
      "Send your workpiece dimensions, material, and target cycle time.",
    highlightsHeading: "Why Engineers Choose Us",
    faqNav: "FAQ",
    pending: "To be supplemented",
    unitVerified: "models verified",
    spotlightTitle: "Verified Capability Snapshot",
    regionHeading: "Service & Delivery Regions",
    emailLabel: "Direct Business Email",
    phoneLabel: "Factory Phone / WhatsApp",
    specColParam: "Parameter",
    specColValue: "Value",
    specColSource: "Source Anchor",
    formReqLabel: "Workpiece Specs & Target Cycle Time",
    formReqHint: "Include material, max dimensions (mm), and daily output target.",
    formSubmitLabel: "Send Engineering RFQ",
  },
  zh: {
    home: "首页",
    products: "核心设备",
    about: "工厂实力与资质",
    contact: "获取报价",
    requestQuote: "获取工程技术方案与报价",
    viewCatalog: "浏览设备矩阵",
    categoriesHeading: "工业自动化设备分类",
    showcaseHeading: "精选产品与核心系列",
    showcaseSubheading: "源头工厂在册款式、核验规格与直连定制交付。",
    showcaseCta: "查看详情与规格",
    brandsHeading: "全球合作品牌与客户背书",
    processHeading: "研发打样与生产交付流程",
    specsHeading: "核心技术参数表",
    comparisonHeading: "设备型号选型与参数对比",
    factoryProofHeading: "生产制造实力与国际认证资质",
    faqHeading: "买家常见技术与交付问答 (FAQ)",
    inquiryHeading: "提交工件需求 · 获取定制自动化方案",
    inquirySubheading: "请提供工件尺寸、材质及目标节拍要求。",
    highlightsHeading: "核心优势",
    faqNav: "常见问题",
    pending: "待补充",
    unitVerified: "款在册产品",
    spotlightTitle: "企业核心能力速览",
    regionHeading: "全球服务与交付市场",
    emailLabel: "企业直连邮箱",
    phoneLabel: "工厂电话 / 微信 / WhatsApp",
    specColParam: "参数 / 属性",
    specColValue: "规格说明",
    specColSource: "档案出处",
    formReqLabel: "工件材质、尺寸与节拍技术要求",
    formReqHint: "请简要说明工件尺寸(mm)、材质及期望产能节拍。",
    formSubmitLabel: "提交工程技术询盘",
  },
  vi: {
    home: "Trang chủ",
    products: "Thiết bị",
    about: "Nhà máy & Chứng nhận",
    contact: "Yêu cầu báo giá",
    requestQuote: "Nhận tư vấn kỹ thuật & báo giá",
    viewCatalog: "Xem danh mục thiết bị",
    categoriesHeading: "Danh mục thiết bị tự động hóa",
    showcaseHeading: "Danh mục sản phẩm tiêu biểu",
    showcaseSubheading: "Thông số đã kiểm chứng và cung ứng trực tiếp từ nhà máy.",
    showcaseCta: "Xem chi tiết",
    brandsHeading: "Đối tác & Thương hiệu hợp tác",
    processHeading: "Quy trình sản xuất & hợp tác",
    specsHeading: "Thông số kỹ thuật đã kiểm chứng",
    comparisonHeading: "So sánh thông số & lựa chọn model",
    factoryProofHeading: "Năng lực sản xuất & Chứng nhận quốc tế",
    faqHeading: "Câu hỏi thường gặp từ khách hàng (FAQ)",
    inquiryHeading: "Gửi yêu cầu báo giá giải pháp tự động hóa",
    inquirySubheading:
      "Vui lòng gửi kích thước phôi, vật liệu và chu kỳ mục tiêu.",
    highlightsHeading: "Vì sao kỹ sư chọn chúng tôi",
    faqNav: "Câu hỏi thường gặp",
    pending: "Đang cập nhật",
    unitVerified: "sản phẩm đã xác minh",
    spotlightTitle: "Tổng quan năng lực cốt lõi",
    regionHeading: "Thị trường cung ứng",
    emailLabel: "Email liên hệ trực tiếp",
    phoneLabel: "Điện thoại / WhatsApp",
    specColParam: "Thông số",
    specColValue: "Giá trị",
    specColSource: "Nguồn hồ sơ",
    formReqLabel: "Kích thước phôi & Yêu cầu kỹ thuật",
    formReqHint: "Ghi rõ vật liệu, kích thước tối đa (mm) và sản lượng mục tiêu.",
    formSubmitLabel: "Gửi yêu cầu báo giá kỹ thuật",
  },
};

const INDUSTRY_UI_OVERRIDES: Record<
  Exclude<IndustryKind, "industrial">,
  Record<string, Partial<UiLabels>>
> = {
  apparel: {
    en: {
      products: "Collections",
      about: "Production",
      requestQuote: "Request a sample",
      viewCatalog: "Explore Collections",
      categoriesHeading: "Shop by collection",
      showcaseHeading: "Featured Styles & Product Lines",
      showcaseSubheading: "Compare cuts and colourways, then select a style for sampling.",
      showcaseCta: "View Style Details",
      specsHeading: "Material & Style Specifications",
      comparisonHeading: "Style & Specification Matrix",
      factoryProofHeading: "Inside the factory",
      faqHeading: "Questions about the collection",
      inquiryHeading: "Ask about samples and OEM/ODM options",
      inquirySubheading: "Share target styles, fabric preferences, sizing range, and estimated order quantity.",
      highlightsHeading: "Production capabilities",
      unitVerified: "styles in catalog",
      formReqLabel: "Target Styles, Fabrics & Estimated Quantity",
      formReqHint: "Describe target category, fabric weight/composition, custom branding, and target MOQ.",
      formSubmitLabel: "Request Sampling & Factory Quote",
    },
    zh: {
      products: "产品系列",
      about: "生产基地",
      requestQuote: "咨询打样",
      viewCatalog: "浏览全系产品",
      categoriesHeading: "按系列选款",
      showcaseHeading: "精选款式与核心产品线",
      showcaseSubheading: "查看版型与配色，按款号咨询样品。",
      showcaseCta: "查看款式规格",
      specsHeading: "款式规格与面辅料档案",
      comparisonHeading: "款式选型与规格矩阵",
      factoryProofHeading: "走进生产车间",
      faqHeading: "选款常见问题",
      inquiryHeading: "咨询打样与 OEM/ODM 定制",
      inquirySubheading: "请告知意向品类、目标面料工艺、尺码区间及预计订货量。",
      highlightsHeading: "生产能力",
      unitVerified: "款",
      formReqLabel: "意向品类、面料工艺与订货需求",
      formReqHint: "请注明款号、尺码、面料或印花要求和预计数量。",
      formSubmitLabel: "提交看样与定制咨询",
    },
  },
  components: {
    en: {
      products: "Products",
      about: "Tooling & Factory",
      requestQuote: "Request a quote",
      viewCatalog: "Browse Product Catalog",
      categoriesHeading: "Product Series & Standard Families",
      showcaseHeading: "Standard & Custom-Moulded Models",
      showcaseSubheading: "In-house mould development, precision forming, and OEM private-label manufacturing.",
      showcaseCta: "View Dimensions & Specs",
      specsHeading: "Dimensions & Material Datasheet",
      comparisonHeading: "Standard SKU & Dimension Matrix",
      factoryProofHeading: "In-House Tooling & Manufacturing Base",
      faqHeading: "Sizing, Tooling & OEM/ODM FAQs",
      inquiryHeading: "Request Samples, Custom Sizes, or OEM Tooling",
      inquirySubheading: "Send target SKU, W×H×D dimensions, material preference, or technical drawings.",
      highlightsHeading: "Tooling & Production Strengths",
      unitVerified: "catalog entries",
      formReqLabel: "Target SKU, Dimensions & Custom Requirements",
      formReqHint: "Include standard SKU or custom W×H×D (mm), material, color, and order volume.",
      formSubmitLabel: "Request Sample & Factory Quote",
    },
    zh: {
      products: "产品中心",
      about: "模具与工厂实力",
      requestQuote: "询价与定制",
      viewCatalog: "浏览标准型号库",
      categoriesHeading: "核心产品与标准规格体系",
      showcaseHeading: "主力标准型号与定制配件矩阵",
      showcaseSubheading: "自有模具开发与注塑成型产线，支持尺寸、颜色、材质与品牌标识全维度定制。",
      showcaseCta: "查看尺寸与规格",
      specsHeading: "产品规格尺寸与材质参数表",
      comparisonHeading: "标准型号尺寸与参数对比矩阵",
      factoryProofHeading: "自有模具车间与生产制造基地",
      faqHeading: "选型适配、开模与 OEM 交付问答",
      inquiryHeading: "申请样品寄送 · 获取定制尺寸与开模报价",
      inquirySubheading: "请提供目标型号、长宽高尺寸要求、材质偏好或来图来样说明。",
      highlightsHeading: "核心制造优势",
      unitVerified: "项产品与系列",
      formReqLabel: "目标型号、定制尺寸与采购需求",
      formReqHint: "请注明意向 SKU、外形尺寸(mm)、材质/颜色定制要求及预计采购批量。",
      formSubmitLabel: "提交样品与定制询盘",
    },
  },
  general: {
    en: {
      products: "Products",
      requestQuote: "Request Direct Factory Quote",
      viewCatalog: "Explore Product Catalog",
      categoriesHeading: "Core Product Categories",
      inquiryHeading: "Contact Our Manufacturing Team for a Custom Quote",
      inquirySubheading: "Share your product specifications, customization needs, and target delivery schedule.",
      highlightsHeading: "Core Strengths & Capabilities",
      unitVerified: "items verified",
      formReqLabel: "Product Specifications & Sourcing Requirements",
      formReqHint: "Describe target product models, customization details, and estimated volume.",
      formSubmitLabel: "Submit Direct Inquiry",
    },
    zh: {
      products: "产品中心",
      requestQuote: "获取源头工厂定制报价",
      viewCatalog: "浏览产品目录",
      categoriesHeading: "核心产品分类",
      inquiryHeading: "直连源头制造团队 · 获取定制方案与报价",
      inquirySubheading: "请说明您的产品规格要求、定制需求及预期交付周期。",
      highlightsHeading: "核心优势",
      unitVerified: "款在册产品",
      formReqLabel: "产品规格与定制采购需求",
      formReqHint: "请简要说明意向产品型号、定制规格及预计采购数量。",
      formSubmitLabel: "提交合作询盘",
    },
  },
};

const APPAREL_SIGNAL_RE =
  /运动鞋|跑鞋|飞织鞋|童鞋|服饰|服装|瑜伽|紧身衣|紧身裤|文胸|健身衣|健身裤|短裤|棒球裙|t恤|球衣|足球.*套装|棉衣|羽绒服|马甲|夹克|卫衣|牛仔裤|梭织|针织|吊挂生产|\b(?:apparel|garments?|footwear|sneakers?|jerseys?|sportswear|activewear|jackets?|textiles?)\b/i;
const COMPONENTS_SIGNAL_RE =
  /过滤器|滤框|滤芯|有头框架|无头框架|注塑|开模|模具|洁净室|hvac|\b(?:filter frames?|hepa|injection mould\w*|moulding|cassette frames?|activated carbon)\b/i;

/** 根据显式行业标记或档案核心品类词识别行业画像；常规机械设备及空白极简档案保持默认工业模式。 */
export function detectDossierIndustry(dossier: EnterpriseDossier): IndustryKind {
  if (dossier.industry) return dossier.industry;
  const corpus = [
    ...dossier.categories.flatMap((c) => Object.values(c.names)),
    ...dossier.products.slice(0, 16).flatMap((p) => [
      ...Object.values(p.names),
      ...Object.values(p.summaries),
    ]),
    ...Object.values(dossier.companyProfile?.summary ?? {}),
  ].join(" ");
  if (APPAREL_SIGNAL_RE.test(corpus)) return "apparel";
  if (COMPONENTS_SIGNAL_RE.test(corpus)) return "components";
  return "industrial";
}

function getUi(locale: string, industry: IndustryKind = "industrial"): UiLabels {
  const base = UI_DICTIONARY[locale] ?? UI_DICTIONARY.en;
  if (industry === "industrial") return base;
  const patch =
    INDUSTRY_UI_OVERRIDES[industry]?.[locale] ??
    (locale !== "zh" ? INDUSTRY_UI_OVERRIDES[industry]?.en : undefined);
  return patch ? { ...base, ...patch } : base;
}

/** 根据核心优势标题与描述推断语义化矢量图标键，提升卡片视觉辨识度。 */
function inferHighlightIcon(title: string, description: string): string {
  const text = `${title} ${description}`.toLowerCase();
  if (/研发|设计|创新|团队|r&d|design|innovat|engineer/.test(text)) return "sparkles";
  if (/品牌|合作|客户|伙伴|partner|brand|client|trusted/.test(text)) return "award";
  if (/欧|美|全球|海外|出口|国际|市场|global|europe|america|world|export|region/.test(text)) return "globe";
  if (/质|认证|检测|标准|验厂|iso|ce\b|quality|certif|inspect|check/.test(text)) return "shield";
  if (/定制|oem|odm|打样|试样|包装|custom|sample|private label|mould|tooling/.test(text)) return "layers";
  if (/快|效|一站式|小时|响应|节拍|fast|rapid|24h|48h|one-stop|cycle/.test(text)) return "bolt";
  if (/工厂|车间|基地|产线|流水线|园区|产能|factory|plant|workshop|production|line/.test(text)) return "factory";
  return "compass";
}

/** 判断名称是否仅为纯货号/型号编码（例如 HY29916、001ISUN、E001），避免直接拼成生硬的官网大标题。 */
function isBareModelCode(name: string, sku?: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (sku && trimmed.toLowerCase() === sku.trim().toLowerCase()) return true;
  return /^[a-z0-9._/-]{2,24}$/i.test(trimmed) && /[0-9]/.test(trimmed);
}

/** 仅将浏览器可直出加载的绝对路径或外链媒体转为区块图片属性。 */
function toBlockImage(
  asset: MediaAsset | undefined,
  locale: string,
  fallbackAlt: string
): { src: string; alt: string; width: number; height: number } | undefined {
  if (!asset) return undefined;
  if (!asset.path.startsWith("/") && !asset.path.startsWith("http")) return undefined;
  return {
    src: asset.path,
    alt: pickLocalized(asset.alt, locale, fallbackAlt),
    width: asset.width,
    height: asset.height,
  };
}

/** 客户墙只接收明确列出的合作方，禁止从企业简介里的大写词猜测客户。 */
function collectPartnerBrands(dossier: EnterpriseDossier) {
  return (dossier.partnerBrands ?? []).filter((brand) => {
    const name = brand.name.trim().toLowerCase();
    return !Object.values(dossier.brandName).some((own) => own && name.startsWith(own.toLowerCase())) &&
      !/自有|制造基地|manufacturing base|global brand|own brand/i.test(name);
  });
}

/** 为首屏精选最具代表性的 4~6 项核心指标，过滤长串历年流水账，保持首屏视觉呼吸感。 */
function selectHeroMetrics(
  dossier: EnterpriseDossier,
  featuredProduct: ProductEntity | undefined,
  locale: string
): Array<{ label: string; value: string; unit?: string; verifiedSource: string }> {
  const allFactory = visibleMetrics(dossier, locale).map((m) => ({
    label: pickLocalized(m.label, locale, m.key),
    value: m.value,
    unit: m.unit,
    verifiedSource: m.verifiedSource,
    historical: /^(?:19|20)\d{2}(?:\s*年|\b)/.test(m.label.zh || pickLocalized(m.label, locale, m.key)),
  }));
  const currentMetrics = allFactory.filter((m) => !m.historical);
  const chosenFactory = (currentMetrics.length >= 3 ? currentMetrics : allFactory).slice(0, 4);
  const neededSpecs = Math.max(0, 4 - chosenFactory.length);
  const productSpecs = featuredProduct
    ? featuredProduct.specs.slice(0, Math.max(neededSpecs, chosenFactory.length === 0 ? 3 : 0)).map((s) => ({
        label: pickLocalized(s.label, locale, s.key),
        value: s.value,
        unit: s.unit,
        verifiedSource: s.verifiedSource,
      }))
    : [];
  return [
    ...chosenFactory.map(({ historical: _h, ...rest }) => rest),
    ...productSpecs,
  ].slice(0, 4);
}

type NavKey = "home" | "products" | "industry" | "about" | "faq" | "contact";

const PLAIN_ABOUT_LABELS: Record<string, string> = { en: "About Us", zh: "关于我们", vi: "Về chúng tôi" };

/** 按参考站导航类别的首次出现顺序重排已存在的导航项，未出现的类别保持默认相对顺序排在后面。 */
function orderNavigation<T>(
  items: Array<{ key: NavKey; item: T }>,
  navKinds: readonly string[] | undefined
): T[] {
  if (!navKinds?.length) return items.map((entry) => entry.item);
  const rank = (key: NavKey, index: number) => {
    const position = navKinds.indexOf(key);
    return position === -1 ? navKinds.length + index : position;
  };
  return items
    .map((entry, index) => ({ ...entry, order: rank(entry.key, index) }))
    .sort((a, b) => a.order - b.order)
    .map((entry) => entry.item);
}

/** 拼接非空且不重复的文本片段，资料缺失时不留下多余的分隔符。 */
function joinDistinct(parts: Array<string | undefined>, separator: string): string {
  return Array.from(
    new Set(parts.map((part) => part?.trim() ?? "").filter(Boolean))
  ).join(separator);
}

function pickLocalized(
  map: Record<string, string> | undefined,
  locale: string,
  fallback = ""
): string {
  if (!map) return fallback;
  return map[locale] ?? map.en ?? Object.values(map)[0] ?? fallback;
}

export class SiteGeneratorEngine {
  /** 将 EnterpriseDossier + TemplateBlueprint 编译为强校验的多语言整站 JSON 清单。 */
  compileSiteManifest(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint
  ): CompiledTenantSite {
    const baseDomain = dossier.domain.replace(/\/$/, "");
    const domainHost = new URL(baseDomain).host;
    const hostnames = Array.from(
      new Set([
        domainHost,
        `${dossier.tenantId}.localhost:3111`,
        `${dossier.tenantId}.siteforge.local`,
        ...dossier.customHostnames,
      ])
    );

    const industry = detectDossierIndustry(dossier);
    const partnerBrands = collectPartnerBrands(dossier);
    const processSteps = dossier.processSteps ?? [];
    const hasAnyProductFaq = dossier.products.some((p) => p.faqs.length > 0);
    const faqPageEnabled =
      hasAnyProductFaq &&
      blueprint.pageLayouts.some(
        (layout) => layout.pageType === "faq" && layout.sections.length > 0
      );
    const highlights = dossier.highlights ?? [];
    const industryPages = resolveIndustryPages(dossier, blueprint, industry);
    // 行业版“关于”标签写的是工厂/资质，已有对应专题页时改用中性标签，避免导航出现同名入口。
    const plainAbout = industryPages.some((kind) => kind === "capability" || kind === "quality");

    const navigation: CompiledTenantSite["navigation"] = {};
    /** 多系列目录定位到首页完整矩阵，单系列仍直接进入产品列表。 */
    const catalogHref = (locale: string) => dossier.categories.length > 1
      ? `/${locale}#catalog`
      : dossier.categories.length ? `/${locale}/categories/${dossier.categories[0].slug}` : `/${locale}/about`;
    const categoryCounts = new Map<string, number>();
    for (const product of dossier.products) {
      categoryCounts.set(product.categorySlug, (categoryCounts.get(product.categorySlug) ?? 0) + 1);
    }
    for (const locale of dossier.locales) {
      const ui = getUi(locale, industry);
      const firstCat = dossier.categories[0];
      const navEntries: Array<{
        key: NavKey;
        item: { label: string; href: string };
      }> = [
        { key: "home", item: { label: ui.home, href: `/${locale}` } },
        ...(firstCat
          ? [
              {
                key: "products" as const,
                item: {
                  label: ui.products,
                  href: catalogHref(locale),
                },
              },
            ]
          : []),
        ...industryPages.map((kind) => ({
          key: "industry" as const,
          item: {
            label: industryPageCopy(kind, industry, locale).nav,
            href: `/${locale}/${INDUSTRY_PAGE_SLUGS[kind]}`,
          },
        })),
        { key: "about", item: { label: plainAbout ? PLAIN_ABOUT_LABELS[locale] ?? PLAIN_ABOUT_LABELS.en : ui.about, href: `/${locale}/about` } },
        ...(faqPageEnabled
          ? [
              {
                key: "faq" as const,
                item: { label: ui.faqNav, href: `/${locale}/faq` },
              },
            ]
          : []),
        {
          key: "contact",
          item: { label: ui.contact, href: `/${locale}/contact` },
        },
      ];
      navigation[locale] = orderNavigation(
        navEntries,
        blueprint.reference?.navKinds
      );
    }

    const buildAlternates = (suffixPath: string): Record<string, string> => {
      const alts: Record<string, string> = {};
      for (const loc of dossier.locales) {
        alts[loc] = `${baseDomain}/${loc}${suffixPath}`;
      }
      alts["x-default"] = `${baseDomain}/${dossier.defaultLocale}${suffixPath}`;
      return alts;
    };

    const pages: CompiledPage[] = [];

    for (const locale of dossier.locales) {
      const ui = getUi(locale, industry);
      const brand = pickLocalized(dossier.brandName, locale, dossier.legalName);

      // 机构实体保留原始注册名，页面标题与摘要使用对应语言的品牌和主营业务。
      const registeredName = locale !== "zh" && /\p{Script=Han}/u.test(dossier.legalName) ? "" : dossier.legalName;
      const orgSchema: Record<string, unknown> = {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: brand,
        ...(dossier.legalName ? { legalName: dossier.legalName } : {}),
        url: `${baseDomain}/${locale}`,
        ...(dossier.contact.email ? { email: dossier.contact.email } : {}),
        ...(dossier.contact.phone ? { telephone: dossier.contact.phone } : {}),
        ...(dossier.foundedYear
          ? { foundingDate: String(dossier.foundedYear) }
          : {}),
        address: dossier.contact.addresses.map((a) => ({
          "@type": "PostalAddress",
          addressCountry: a.countryCode,
          streetAddress: pickLocalized(a.fullAddress, locale),
        })),
      };

      const makeRfqBlock = (idPrefix: string, product?: { productName: string; sku: string; specifications: string; sourcePage: string }): CompiledBlock => ({
        blockId: `${idPrefix}-rfq`,
        blockType: "RfqInquiryFormBlock",
        props: {
          ...(product ? { product } : {}),
          heading: ui.inquiryHeading,
          subheading: ui.inquirySubheading,
          tenantId: dossier.tenantId,
          locale,
          contactEmail: dossier.contact.email,
          contactPhone: dossier.contact.phone,
          whatsapp: dossier.contact.whatsapp,
          emailLabel: ui.emailLabel,
          phoneLabel: ui.phoneLabel,
          formLabels: {
            requirementsLabel: ui.formReqLabel,
            requirementsHint: ui.formReqHint,
            submitLabel: ui.formSubmitLabel,
          },
          submitEndpoint: "/api/inquiries",
        },
        sourceFactRefs: ["contact.email", "contact.phone"],
      });

      const methodologyText = pickLocalized(
        dossier.trustSignals.manufacturingMethodology,
        locale
      );
      const profileSummary = pickLocalized(
        dossier.companyProfile?.summary,
        locale
      );
      const methodologyFromProfile = !methodologyText && Boolean(profileSummary);
      const factoryGallery = (dossier.factoryMedia ?? [])
        .map((m) => toBlockImage(m, locale, brand))
        .filter((img): img is NonNullable<typeof img> => Boolean(img));
      const factoryMetrics = visibleMetrics(dossier, locale)
        .slice(0, 8)
        .map((m) => ({
          label: pickLocalized(m.label, locale, m.key),
          value: m.value,
          unit: m.unit,
          verifiedSource: m.verifiedSource,
        }));

      const makeFactoryBlock = (idPrefix: string): CompiledBlock => ({
        blockId: `${idPrefix}-factory`,
        blockType: "FactoryProofGalleryBlock",
        props: {
          heading: ui.factoryProofHeading,
          legalName: dossier.legalName,
          foundedYear: dossier.foundedYear,
          methodology: methodologyText || profileSummary,
          certifications: dossier.trustSignals.certifications,
          clientRegions: dossier.trustSignals.clientRegions,
          regionHeading: ui.regionHeading,
          ...(factoryGallery.length > 0 ? { gallery: factoryGallery } : {}),
          ...(factoryMetrics.length > 0 ? { metrics: factoryMetrics } : {}),
          addresses: dossier.contact.addresses.map((a) => ({
            label: a.label,
            countryCode: a.countryCode,
            fullAddress: pickLocalized(a.fullAddress, locale),
          })),
        },
        sourceFactRefs: [
          "legalName",
          "trustSignals.certifications",
          "contact.addresses",
          ...(methodologyFromProfile ? ["companyProfile"] : []),
        ],
      });

      const localHighlights = highlights.filter(h => !/^Verified Manufacturing Strength \d+$/i.test(h.title[locale] ?? "") &&
          !/^Backed by .+ verified operational capability \(Source:/i.test(h.description[locale] ?? ""));

      const makeHighlightsBlock = (
        idPrefix: string,
        limit?: number
      ): CompiledBlock[] => {
        const subset = limit ? localHighlights.slice(0, limit) : localHighlights;
        return subset.length > 0
          ? [
              {
                blockId: `${idPrefix}-highlights`,
                blockType: "FeatureHighlightsBlock",
                props: {
                  heading: ui.highlightsHeading,
                  ...(profileSummary ? { intro: profileSummary } : {}),
                  items: subset.map((h, idx) => {
                    const title = pickLocalized(h.title, locale);
                    const description = pickLocalized(h.description, locale);
                    return {
                      title,
                      description,
                      verifiedSource: h.verifiedSource,
                      icon: inferHighlightIcon(title, description),
                      badge: String(idx + 1).padStart(2, "0"),
                    };
                  }),
                },
                sourceFactRefs: [
                  "highlights",
                  ...(profileSummary ? ["companyProfile"] : []),
                ],
              },
            ]
          : [];
      };

      const makeProcessBlock = (idPrefix: string): CompiledBlock[] =>
        processSteps.length > 0
          ? [
              {
                blockId: `${idPrefix}-process`,
                blockType: "ProcessTimelineBlock",
                props: {
                  heading: ui.processHeading,
                  steps: processSteps.map((s, idx) => ({
                    stepNumber: String(idx + 1).padStart(2, "0"),
                    title: pickLocalized(s.title, locale),
                    description: pickLocalized(s.description, locale),
                    verifiedSource: s.verifiedSource,
                  })),
                },
                sourceFactRefs: ["processSteps"],
              },
            ]
          : [];

      const describeProductSummary = (prod: ProductEntity): string => {
        const prodName = pickLocalized(prod.names, locale, prod.slug);
        const rawSummary = pickLocalized(prod.summaries, locale).trim();
        if (
          rawSummary &&
          rawSummary.toLowerCase() !== prodName.toLowerCase() &&
          rawSummary.toLowerCase() !== (prod.sku ?? "").toLowerCase()
        ) {
          return rawSummary;
        }
        const cat = dossier.categories.find((c) => c.slug === prod.categorySlug);
        const catLabel = cat ? pickLocalized(cat.names, locale) : "";
        const specSnippets = [
          ...prod.specs.slice(0, 2).map(
            (s) =>
              `${pickLocalized(s.label, locale, s.key)}: ${s.value}${s.unit ? ` ${s.unit}` : ""}`
          ),
          ...(prod.attributes ?? []).slice(0, 2).map(
            (a) =>
              `${pickLocalized(a.label, locale, a.key)}: ${pickLocalized(a.value, locale)}`
          ),
        ].slice(0, 2);
        const appSnippet = prod.applications.slice(0, 3).join(" / ");
        return (
          joinDistinct([catLabel, ...specSnippets, appSnippet], " · ") ||
          joinDistinct([prodName, brand], " · ")
        );
      };

      const buildShowcaseBlock = (
        blockId: string,
        sourceProducts: ProductEntity[],
        heading: string,
        subheading?: string
      ): CompiledBlock[] => {
        if (sourceProducts.length === 0) return [];
        return [
          {
            blockId,
            blockType: "ProductShowcaseGridBlock",
            props: {
              heading,
              ...(subheading ? { subheading } : {}),
              ctaLabel: ui.showcaseCta,
              products: sourceProducts.map((prod) => {
                const prodName = pickLocalized(prod.names, locale, prod.slug);
                const cat = dossier.categories.find(
                  (c) => c.slug === prod.categorySlug
                );
                const hero =
                  prod.mediaAssets.find((m) => m.isHero) ?? prod.mediaAssets[0];
                const keyFacts = [
                  ...prod.specs.slice(0, 3).map((s) => ({
                    label: pickLocalized(s.label, locale, s.key),
                    value: `${s.value}${s.unit ? ` ${s.unit}` : ""}`,
                  })),
                  ...(prod.attributes ?? []).slice(0, 3).map((a) => ({
                    label: pickLocalized(a.label, locale, a.key),
                    value: pickLocalized(a.value, locale),
                  })),
                ].slice(0, 3);
                const img = toBlockImage(hero, locale, prodName);
                return {
                  slug: prod.slug,
                  ...(prod.sku ? { sku: prod.sku } : {}),
                  ...(cat
                    ? { categoryName: pickLocalized(cat.names, locale, cat.slug) }
                    : {}),
                  name: prodName,
                  summary: describeProductSummary(prod),
                  href: `/${locale}/products/${prod.slug}`,
                  ...(img ? { image: img } : {}),
                  tags: prod.applications.slice(0, 3),
                  keyFacts,
                };
              }),
            },
            sourceFactRefs: ["products"],
          },
        ];
      };

      const featuredProduct =
        dossier.products.find(
          (p) =>
            !isBareModelCode(pickLocalized(p.names, locale, p.slug), p.sku) &&
            (p.mediaAssets.length > 0 || p.specs.length > 0)
        ) ??
        dossier.products.find(
          (p) => !isBareModelCode(pickLocalized(p.names, locale, p.slug), p.sku)
        ) ??
        dossier.products[0];

      const homeMetrics = selectHeroMetrics(dossier, industry === "components" ? undefined : featuredProduct, locale);

      const deduplicateFaqEntries = (
        items: Array<{ id: string; question: string; answer: string }>,
        limit: number
      ) => {
        const seen = new Set<string>();
        const unique: Array<{ id: string; question: string; answer: string }> = [];
        for (const item of items) {
          const norm = normalizeFaq(item.question);
          if (!norm || seen.has(norm)) continue;
          seen.add(norm);
          unique.push(item);
          if (unique.length >= limit) break;
        }
        return unique;
      };

      const rawSiteFaqs = dossier.products.flatMap((p) =>
        p.faqs.map((f, idx) => ({
          id: `${p.slug}-faq-${idx + 1}`,
          question: pickLocalized(f.question, locale),
          answer: pickLocalized(f.answer, locale),
        }))
      );
      const homeFaqs = deduplicateFaqEntries(rawSiteFaqs, 8);

      const heroMediaAsset =
        dossier.heroMedia ??
        featuredProduct?.mediaAssets.find((m) => m.isHero) ??
        featuredProduct?.mediaAssets[0] ??
        dossier.products.flatMap((p) => p.mediaAssets)[0] ??
        dossier.factoryMedia?.[0];
      const heroImage = toBlockImage(heroMediaAsset, locale, brand);
      // 同一图片出现在多个款式时，不能据此将主图绑定到任意一款。
      const matches = heroImage ? dossier.products.filter(product =>
        product.mediaAssets.some(asset => asset.path === heroImage.src)) : [];
      const heroProduct = matches.length === 1 ? matches[0] : undefined;

      const featuredName = featuredProduct
        ? pickLocalized(featuredProduct.names, locale)
        : "";
      const categoryHeadlinePart = dossier.categories
        .slice(0, 3)
        .map((c) => pickLocalized(c.names, locale))
        .filter(Boolean)
        .join(" · ");
      const computedHeroHeadline =
        pickLocalized(dossier.valueProposition?.headline, locale) ||
        (categoryHeadlinePart && dossier.categories.length > 1
          ? joinDistinct([brand, categoryHeadlinePart], " — ")
          : featuredName && !isBareModelCode(featuredName, featuredProduct?.sku)
          ? joinDistinct([brand, featuredName], " — ")
          : categoryHeadlinePart
            ? joinDistinct([brand, categoryHeadlinePart], " — ")
            : joinDistinct([brand, registeredName || featuredName], " — "));

      const featuredRawSummary = featuredProduct
        ? pickLocalized(featuredProduct.summaries, locale)
        : "";
      const computedHeroSubheadline =
        pickLocalized(dossier.valueProposition?.subheadline, locale) ||
        profileSummary ||
        (dossier.products.length === 1 && featuredRawSummary &&
        !isBareModelCode(featuredRawSummary, featuredProduct?.sku) &&
        featuredRawSummary !== featuredName
          ? featuredRawSummary
          : "") ||
        categoryHeadlinePart ||
        (featuredProduct ? describeProductSummary(featuredProduct) : brand);

      const heroSpotlightItems = Array.from(
        new Set(
          [
            ...localHighlights.slice(0, 4).map((h) => pickLocalized(h.title, locale)),
            ...dossier.categories
              .slice(0, 3)
              .map((c) => pickLocalized(c.names, locale)),
            ...dossier.trustSignals.certifications.slice(0, 3),
          ].filter(Boolean)
        )
      ).slice(0, 4);

      // 首页产品精选：优先带图片、有明确名称或带规格参数的代表款（最多 8 款，保持版面紧凑有设计感）
      const homeFeaturedProducts = [...dossier.products]
        .sort((a, b) => {
          const score = (p: ProductEntity) =>
            (p.mediaAssets.length > 0 ? 4 : 0) +
            (p.specs.length + (p.attributes?.length ?? 0) > 0 ? 2 : 0) +
            (!isBareModelCode(pickLocalized(p.names, locale, p.slug), p.sku) ? 1 : 0);
          return score(b) - score(a);
        })
        .slice(0, 8);

      const hasQuantitativeSpecs = dossier.products.some(
        (p) => p.specs.length > 0
      );

      const homeBlocks: CompiledBlock[] = [
        {
          blockId: `home-${locale}-hero`,
          blockType: "HeroMetricsBlock",
          props: {
            badge:
              dossier.trustSignals.certifications.join(" · ") ||
              (dossier.foundedYear ? (locale === "zh" ? "创立于 " : "Est. ") + dossier.foundedYear : undefined),
            headline: computedHeroHeadline,
            subheadline: computedHeroSubheadline,
            primaryCtaLabel: ui.requestQuote,
            primaryCtaHref: `/${locale}/contact`,
            secondaryCtaLabel: dossier.categories.length ? ui.viewCatalog : ui.about,
            secondaryCtaHref: catalogHref(locale),
            ...(dossier.categories.length > 1 ? {
              collectionLinks: dossier.categories.filter(cat => categoryCounts.has(cat.slug)).slice(0, 4).map(cat => ({
                label: pickLocalized(cat.names, locale, cat.slug),
                href: `/${locale}/categories/${cat.slug}`,
                count: categoryCounts.get(cat.slug)!,
              })),
            } : {}),
            ...(heroImage ? { heroImage } : {}),
            ...(heroProduct ? { featuredLink: {
              label: pickLocalized(heroProduct.names, locale, heroProduct.slug),
              sku: heroProduct.sku,
              href: `/${locale}/products/${heroProduct.slug}`,
            } } : {}),
            ...(heroSpotlightItems.length > 0
              ? {
                  spotlightTitle: ui.spotlightTitle,
                  highlights: heroSpotlightItems,
                }
              : {}),
            // 型号总数已在导语展示时不再生成重复指标，保留其余有效参数。
            metrics: homeMetrics.filter((m) => !(industry === "components" &&
              m.unit === "SKUs" && computedHeroSubheadline.split(/[^0-9]+/).includes(m.value))),
          },
          sourceFactRefs: ["brandName", "trustSignals.factoryMetrics", "categories", "products"],
        },
        ...(partnerBrands.length > 0
          ? [
              {
                blockId: `home-${locale}-brands`,
                blockType: "BrandLogoWallBlock",
                props: {
                  heading: ui.brandsHeading,
                  brands: partnerBrands,
                  certifications: dossier.trustSignals.certifications,
                  regions: dossier.trustSignals.clientRegions,
                },
                sourceFactRefs: ["partnerBrands", "trustSignals.certifications"],
              },
            ]
          : []),
        ...makeHighlightsBlock(`home-${locale}`, 6),
        ...(dossier.categories.length > 0
          ? [
              {
                blockId: `home-${locale}-categories`,
                blockType: "CategoryMatrixBlock",
                props: {
                  heading: ui.categoriesHeading,
                  unitLabel: ui.unitVerified,
                  categories: dossier.categories.map((cat) => {
                    const catProducts = dossier.products.filter(
                      (p) => p.categorySlug === cat.slug
                    );
                    const catHeroAsset = catProducts
                      .flatMap((p) => p.mediaAssets)
                      .find(
                        (m) => m.path.startsWith("/") || m.path.startsWith("http")
                      );
                    const catName = pickLocalized(cat.names, locale, cat.slug);
                    const coverImage = toBlockImage(catHeroAsset, locale, catName);
                    const sampleNames = catProducts
                      .filter(
                        (p) =>
                          !isBareModelCode(
                            pickLocalized(p.names, locale, p.slug),
                            p.sku
                          )
                      )
                      .slice(0, 4)
                      .map((p) => pickLocalized(p.names, locale));
                    return {
                      slug: cat.slug,
                      name: catName,
                      description:
                        pickLocalized(cat.descriptions, locale) ||
                        catProducts
                          .slice(0, 5)
                          .map((p) => pickLocalized(p.names, locale))
                          .join(" / "),
                      productCount: catProducts.length,
                      href: `/${locale}/categories/${cat.slug}`,
                      ...(coverImage ? { coverImage } : {}),
                      ...(sampleNames.length > 0
                        ? { sampleTags: sampleNames }
                        : {}),
                    };
                  }),
                },
                sourceFactRefs: ["categories", "products"],
              },
            ]
          : []),
        ...(dossier.products.length > 1 ||
        dossier.products.some(
          (p) => p.mediaAssets.length > 0 || (p.attributes?.length ?? 0) > 0
        )
          ? buildShowcaseBlock(
              `home-${locale}-showcase`,
              homeFeaturedProducts,
              ui.showcaseHeading,
              ui.showcaseSubheading
            )
          : []),
        ...(hasQuantitativeSpecs
          ? [
              this.buildComparisonBlock(
                `home-${locale}-comparison`,
                dossier.products
                  .filter((p) => p.specs.length > 0)
                  .slice(0, industry === "components" ? undefined : 12),
                locale,
                ui.comparisonHeading
              ),
            ]
          : []),
        makeFactoryBlock(`home-${locale}`),
        ...makeProcessBlock(`home-${locale}`),
        ...(homeFaqs.length > 0
          ? [
              {
                blockId: `home-${locale}-faq`,
                blockType: "BuyerFaqAccordionBlock",
                props: {
                  heading: ui.faqHeading,
                  groupName: `home-faq-${locale}`,
                  items: homeFaqs,
                },
                sourceFactRefs: ["products[].faqs"],
              },
            ]
          : []),
        makeRfqBlock(`home-${locale}`),
      ];

      const homeSchemas: Array<Record<string, unknown>> = [orgSchema];
      if (homeFaqs.length > 0) {
        homeSchemas.push({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: homeFaqs.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: f.answer,
            },
          })),
        });
      }

      pages.push({
        route: `/${locale}`,
        locale,
        pageType: "home",
        title: joinDistinct([brand, registeredName || (locale === "en" &&
          !/\p{Script=Han}/u.test(computedHeroHeadline) && computedHeroHeadline.length <= 60 ? computedHeroHeadline : "")], " | "),
        description: computedHeroSubheadline,
        canonicalUrl: `${baseDomain}/${locale}`,
        alternates: buildAlternates(""),
        blocks: homeBlocks,
        jsonLdGraph: homeSchemas,
      });

      for (const cat of dossier.categories) {
        const catName = pickLocalized(cat.names, locale, cat.slug);
        const catProducts = dossier.products.filter(
          (p) => p.categorySlug === cat.slug
        );
        const suffix = `/categories/${cat.slug}`;

        const catWithSpecs = catProducts.filter((p) => p.specs.length > 0);
        const catBlocks: CompiledBlock[] = [
          ...buildShowcaseBlock(
            `cat-${cat.slug}-${locale}-showcase`,
            catProducts,
            catName,
            pickLocalized(cat.descriptions, locale) || ui.showcaseSubheading
          ),
          ...(catWithSpecs.length > 0
            ? [
                this.buildComparisonBlock(
                  `cat-${cat.slug}-${locale}-matrix`,
                  catWithSpecs,
                  locale,
                  `${catName} — ${ui.comparisonHeading}`
                ),
              ]
            : []),
          makeRfqBlock(`cat-${cat.slug}-${locale}`),
        ];

        pages.push({
          route: `/${locale}${suffix}`,
          locale,
          pageType: "category-index",
          title: `${catName} | ${brand}`,
          description: joinDistinct([catName, brand, pickLocalized(cat.descriptions, locale) ||
            catProducts.slice(0, 3).map(product => pickLocalized(product.names, locale)).join(" / ")], " · "),
          canonicalUrl: `${baseDomain}/${locale}${suffix}`,
          alternates: buildAlternates(suffix),
          blocks: catBlocks,
          jsonLdGraph: [
            {
              "@context": "https://schema.org",
              "@type": "CollectionPage",
              name: catName,
              url: `${baseDomain}/${locale}${suffix}`,
            },
            {
              "@context": "https://schema.org",
              "@type": "BreadcrumbList",
              itemListElement: [
                {
                  "@type": "ListItem",
                  position: 1,
                  name: ui.home,
                  item: `${baseDomain}/${locale}`,
                },
                {
                  "@type": "ListItem",
                  position: 2,
                  name: catName,
                  item: `${baseDomain}/${locale}${suffix}`,
                },
              ],
            },
          ],
        });
      }

      for (const prod of dossier.products) {
        const prodName = pickLocalized(prod.names, locale, prod.slug);
        const prodSummary = describeProductSummary(prod);
        const suffix = `/products/${prod.slug}`;
        const parent = dossier.categories.find(cat => cat.slug === prod.categorySlug);
        const categoryLink = parent ? {
          label: pickLocalized(parent.names, locale, parent.slug),
          href: `/${locale}/categories/${parent.slug}`,
        } : undefined;
        const prodHero =
          prod.mediaAssets.find((m) => m.isHero) ?? prod.mediaAssets[0];
        const prodHeroImage = toBlockImage(prodHero, locale, prodName);
        const prodGallery = prod.mediaAssets
          .map((m) => toBlockImage(m, locale, prodName))
          .filter((img): img is NonNullable<typeof img> => Boolean(img));

        const localizedSpecs = prod.specs.map((s) => ({
          key: s.key,
          label: pickLocalized(s.label, locale, s.key),
          value: s.value,
          unit: s.unit,
          verifiedSource: s.verifiedSource,
        }));
        const localizedAttributes = (prod.attributes ?? []).map((a) => ({
          key: a.key,
          label: pickLocalized(a.label, locale, a.key),
          value: pickLocalized(a.value, locale),
          verifiedSource: a.verifiedSource,
        }));

        const localizedFaqs = deduplicateFaqEntries(prod.faqs.map((f, i) => ({
          id: `${prod.slug}-${locale}-faq-${i + 1}`,
          question: pickLocalized(f.question, locale),
          answer: pickLocalized(f.answer, locale),
        })), prod.faqs.length);

        // 无款号且没有规格或属性的服装条目只代表产品线，向买家说明询价所需信息。
        const apparelWithoutDetails = industry === "apparel" && !localizedSpecs.length && !localizedAttributes.length;
        // 服装款式缺参数时同样改为询价引导，避免公开页面出现内部待补资料提示。
        const seriesOnly = apparelWithoutDetails && (locale === "zh" || locale === "en");
        const detailsHeading = seriesOnly ? (locale === "zh" ? "询价前准备" : "What to include in your request")
          : industry === "apparel" && !localizedSpecs.length && localizedAttributes.length && (locale === "zh" || locale === "en")
            ? (locale === "zh" ? "款式与配色" : "Style and colours") : ui.specsHeading;
        const prodBlocks: CompiledBlock[] = [
          {
            blockId: `prod-${prod.slug}-${locale}-hero`,
            blockType: "HeroMetricsBlock",
            props: {
              badge: prod.sku ? `SKU: ${prod.sku}` : undefined,
              headline: prodName,
              subheadline: prodSummary,
              primaryCtaLabel: ui.requestQuote,
              primaryCtaHref: `/${locale}/contact?product=${prod.slug}`,
              ...(categoryLink ? {
                secondaryCtaLabel: categoryLink.label,
                secondaryCtaHref: categoryLink.href,
              } : {}),
              ...(prodHeroImage ? { heroImage: prodHeroImage } : {}),
              ...(prod.applications.length > 0
                ? {
                    spotlightTitle: ui.spotlightTitle,
                    highlights: prod.applications.slice(0, 4),
                  }
                : {}),
              metrics: localizedSpecs.slice(0, 4),
            },
            sourceFactRefs: [
              `products.${prod.slug}.names`,
              `products.${prod.slug}.specs`,
            ],
          },
          {
            blockId: `prod-${prod.slug}-${locale}-spectable`,
            blockType: "ProductSpecTableBlock",
            props: {
              heading: detailsHeading,
              caption: `${prodName} — ${detailsHeading}`,
              productName: prodName,
              sku: prod.sku,
              summary: seriesOnly
                ? prod.sku
                  ? locale === "zh" ? "请附上款号、尺码分布、配色和预计数量，向工厂确认面料、工艺与打样安排。"
                    : "Share the style number, size breakdown, colours and estimated quantities to confirm fabric, construction and sampling with the factory."
                  : locale === "zh" ? "这是系列概览。请附上参考款式、尺码和预计数量，向工厂确认具体规格与样品。"
                    : "This is a collection overview. Share a reference style, sizing and estimated quantities to check sample options and specifications with the factory."
                : prodSummary,
              applications: prod.applications,
              ...(prodGallery.length > 1 ? { gallery: prodGallery } : {}),
              specs: localizedSpecs,
              ...(localizedAttributes.length > 0
                ? { attributes: localizedAttributes }
                : {}),
              columnLabels: {
                parameter: ui.specColParam,
                value: ui.specColValue,
                source: ui.specColSource,
              },
              ...(!apparelWithoutDetails && localizedSpecs.length === 0 && localizedAttributes.length === 0
                ? { pendingLabel: `${ui.specsHeading}: ${ui.pending}` }
                : {}),
            },
            sourceFactRefs: [`products.${prod.slug}.names`, `products.${prod.slug}.specs`, `products.${prod.slug}.attributes`],
          },
          makeFactoryBlock(`prod-${prod.slug}-${locale}`),
          ...(localizedFaqs.length > 0
            ? [
                {
                  blockId: `prod-${prod.slug}-${locale}-faq`,
                  blockType: "BuyerFaqAccordionBlock",
                  props: {
                    heading: ui.faqHeading,
                    groupName: `prod-faq-${prod.slug}-${locale}`,
                    items: localizedFaqs,
                  },
                  sourceFactRefs: [`products.${prod.slug}.faqs`],
                },
              ]
            : []),
          makeRfqBlock(`prod-${prod.slug}-${locale}`, {
            productName: prodName,
            sku: prod.sku ?? "",
            sourcePage: `/${locale}${suffix}`,
            specifications: [
              ...localizedSpecs.map((s) => [s.label, s.value, s.unit].filter(Boolean).join(" ")),
              ...localizedAttributes.map((a) => [a.label, a.value].join(" ")),
            ].join(" · "),
          }),
        ];

        const prodSchemas: Array<Record<string, unknown>> = [
          {
            "@context": "https://schema.org",
            "@type": "Product",
            name: prodName,
            description: prodSummary,
            ...(prod.sku ? { sku: prod.sku } : {}),
            ...(prodHeroImage && prodHeroImage.src.startsWith("http")
              ? { image: prodHeroImage.src }
              : prodHeroImage
                ? { image: `${baseDomain}${prodHeroImage.src}` }
                : {}),
            brand: { "@type": "Brand", name: brand },
            additionalProperty: [
              ...localizedSpecs.map((s) => ({
                "@type": "PropertyValue",
                name: s.label,
                value: s.unit ? `${s.value} ${s.unit}` : s.value,
              })),
              ...localizedAttributes.map((a) => ({
                "@type": "PropertyValue",
                name: a.label,
                value: a.value,
              })),
            ],
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              {
                "@type": "ListItem",
                position: 1,
                name: ui.home,
                item: `${baseDomain}/${locale}`,
              },
              ...(categoryLink ? [{
                "@type": "ListItem",
                position: 2,
                name: categoryLink.label,
                item: baseDomain + categoryLink.href,
              }] : []),
              {
                "@type": "ListItem",
                position: categoryLink ? 3 : 2,
                name: prodName,
                item: `${baseDomain}/${locale}${suffix}`,
              },
            ],
          },
        ];

        if (localizedFaqs.length > 0) {
          prodSchemas.push({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: localizedFaqs.map((f) => ({
              "@type": "Question",
              name: f.question,
              acceptedAnswer: { "@type": "Answer", text: f.answer },
            })),
          });
        }

        pages.push({
          route: `/${locale}${suffix}`,
          locale,
          pageType: "product-detail",
          title: `${prodName} | ${brand}`,
          description: prodSummary,
          canonicalUrl: `${baseDomain}/${locale}${suffix}`,
          alternates: buildAlternates(suffix),
          blocks: prodBlocks,
          jsonLdGraph: prodSchemas,
        });
      }

      pages.push({
        route: `/${locale}/about`,
        locale,
        pageType: "about",
        title: `${ui.about} | ${brand}`,
        description: joinDistinct(
          [registeredName || brand, dossier.trustSignals.certifications.join(", ")],
          " — "
        ),
        canonicalUrl: `${baseDomain}/${locale}/about`,
        alternates: buildAlternates("/about"),
        blocks: [
          ...makeHighlightsBlock(`about-${locale}`),
          makeFactoryBlock(`about-${locale}`),
          // 工艺流程已有独立的定制专题页时，关于页不再重复展示。
          ...(industryPages.includes("customization") ? [] : makeProcessBlock(`about-${locale}`)),
          ...(partnerBrands.length > 0
            ? [
                {
                  blockId: `about-${locale}-brands`,
                  blockType: "BrandLogoWallBlock",
                  props: {
                    heading: ui.brandsHeading,
                    brands: partnerBrands,
                    certifications: dossier.trustSignals.certifications,
                    regions: dossier.trustSignals.clientRegions,
                  },
                  sourceFactRefs: ["partnerBrands"],
                },
              ]
            : []),
          makeRfqBlock(`about-${locale}`),
        ],
        jsonLdGraph: [orgSchema],
      });

      if (faqPageEnabled) {
        const faqItems = deduplicateFaqEntries(
          dossier.products.flatMap((p) =>
            p.faqs.map((f, i) => ({
              id: `faq-${locale}-${p.slug}-${i + 1}`,
              question: pickLocalized(f.question, locale),
              answer: pickLocalized(f.answer, locale),
            }))
          ),
          24
        );
        pages.push({
          route: `/${locale}/faq`,
          locale,
          pageType: "faq",
          title: `${ui.faqNav} | ${brand}`,
          description: `${ui.faqHeading} — ${brand}`,
          canonicalUrl: `${baseDomain}/${locale}/faq`,
          alternates: buildAlternates("/faq"),
          blocks: [
            {
              blockId: `faq-${locale}-accordion`,
              blockType: "BuyerFaqAccordionBlock",
              props: {
                heading: ui.faqHeading,
                groupName: `faq-page-${locale}`,
                items: faqItems,
              },
              sourceFactRefs: ["products[].faqs"],
            },
            makeRfqBlock(`faq-${locale}`),
          ],
          jsonLdGraph: [
            {
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: faqItems.map((f) => ({
                "@type": "Question",
                name: f.question,
                acceptedAnswer: { "@type": "Answer", text: f.answer },
              })),
            },
            {
              "@context": "https://schema.org",
              "@type": "BreadcrumbList",
              itemListElement: [
                {
                  "@type": "ListItem",
                  position: 1,
                  name: ui.home,
                  item: `${baseDomain}/${locale}`,
                },
                {
                  "@type": "ListItem",
                  position: 2,
                  name: ui.faqNav,
                  item: `${baseDomain}/${locale}/faq`,
                },
              ],
            },
          ],
        });
      }

      for (const kind of industryPages) {
        const copy = industryPageCopy(kind, industry, locale);
        const slug = INDUSTRY_PAGE_SLUGS[kind];
        const route = `/${locale}/${slug}`;
        const id = `industry-${slug}-${locale}`;
        const blocks: CompiledBlock[] = [{
          blockId: `${id}-hero`,
          blockType: "HeroMetricsBlock",
          props: {
            badge: brand,
            headline: copy.title,
            subheadline: copy.intro,
            primaryCtaLabel: ui.requestQuote,
            primaryCtaHref: `/${locale}/contact`,
            ...(dossier.categories.length ? { secondaryCtaLabel: ui.viewCatalog, secondaryCtaHref: catalogHref(locale) } : {}),
            ...(kind === "capability" && factoryGallery[0] ? { heroImage: factoryGallery[0] } : {}),
            metrics: kind === "capability" ? factoryMetrics.slice(0, 4) : [],
          },
          sourceFactRefs: ["brandName", ...(kind === "capability" ? ["trustSignals.factoryMetrics"] : [])],
        }];
        const stepsBlock = (steps: typeof processSteps, heading: string): CompiledBlock[] => steps.length ? [{
          blockId: `${id}-process`,
          blockType: "ProcessTimelineBlock",
          props: {
            heading,
            steps: steps.map((s, idx) => ({
              stepNumber: String(idx + 1).padStart(2, "0"),
              title: pickLocalized(s.title, locale),
              description: pickLocalized(s.description, locale),
              verifiedSource: s.verifiedSource,
            })),
          },
          sourceFactRefs: ["processSteps"],
        }] : [];
        const faqItems = kind === "sampling" || kind === "customization"
          ? topicFaqs(dossier, kind).slice(0, 12).map((f, i) => ({
              id: `${id}-faq-${i + 1}`,
              question: pickLocalized(f.question, locale),
              answer: pickLocalized(f.answer, locale),
            })).filter((f) => f.question && f.answer)
          : [];
        if (kind === "applications" || kind === "fabrics-craft") {
          const groups = collectTopicGroups(dossier, kind, locale);
          blocks.push({
            blockId: `${id}-topics`,
            blockType: "TopicIndexBlock",
            props: {
              heading: copy.title,
              countLabel: ui.unitVerified,
              items: groups.map((g) => ({
                name: g.name,
                ...(g.note ? { note: g.note } : {}),
                productCount: g.products.length,
                products: topicProductLinks(g.products, locale),
                ...(g.verifiedSource ? { verifiedSource: g.verifiedSource } : {}),
              })),
            },
            sourceFactRefs: [kind === "applications" ? "products[].applications" : "products[].attributes"],
          });
          if (kind === "fabrics-craft") blocks.push(...makeHighlightsBlock(id));
        } else if (kind === "customization") {
          blocks.push(...stepsBlock(processSteps, copy.title));
        } else if (kind === "sampling") {
          blocks.push(...stepsBlock(samplingSteps(dossier), copy.title));
        } else if (kind === "capability") {
          blocks.push(...makeHighlightsBlock(id), makeFactoryBlock(id));
        } else if (kind === "quality") {
          if (dossier.trustSignals.certifications.length) {
            blocks.push({
              blockId: `${id}-certifications`,
              blockType: "BrandLogoWallBlock",
              props: {
                heading: copy.title,
                brands: [],
                certifications: dossier.trustSignals.certifications,
                regions: dossier.trustSignals.clientRegions,
              },
              sourceFactRefs: ["trustSignals.certifications"],
            });
          }
          blocks.push(...stepsBlock(qualitySteps(dossier), ui.processHeading), makeFactoryBlock(id));
        }
        if (faqItems.length) {
          blocks.push({
            blockId: `${id}-faq`,
            blockType: "BuyerFaqAccordionBlock",
            props: { heading: ui.faqHeading, groupName: `${id}-faq`, items: faqItems },
            sourceFactRefs: ["products[].faqs"],
          });
        }
        blocks.push(makeRfqBlock(id));
        pages.push({
          route,
          locale,
          pageType: "industry-feature",
          title: `${copy.title} | ${brand}`,
          description: `${copy.intro} — ${brand}`,
          canonicalUrl: `${baseDomain}${route}`,
          alternates: buildAlternates(`/${slug}`),
          blocks,
          jsonLdGraph: [
            {
              "@context": "https://schema.org",
              "@type": "BreadcrumbList",
              itemListElement: [
                { "@type": "ListItem", position: 1, name: ui.home, item: `${baseDomain}/${locale}` },
                { "@type": "ListItem", position: 2, name: copy.nav, item: `${baseDomain}${route}` },
              ],
            },
            ...(faqItems.length ? [{
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: faqItems.map((f) => ({
                "@type": "Question",
                name: f.question,
                acceptedAnswer: { "@type": "Answer", text: f.answer },
              })),
            }] : []),
          ],
        });
      }

      pages.push({
        route: `/${locale}/contact`,
        locale,
        pageType: "contact",
        title: `${ui.contact} | ${brand}`,
        description: [
          ui.inquirySubheading,
          joinDistinct([dossier.contact.email, dossier.contact.phone], " / "),
        ]
          .filter(Boolean)
          .join(" "),
        canonicalUrl: `${baseDomain}/${locale}/contact`,
        alternates: buildAlternates("/contact"),
        blocks: [
          makeRfqBlock(`contact-${locale}`),
          makeFactoryBlock(`contact-${locale}`),
        ],
        jsonLdGraph: [orgSchema],
      });
    }

    for (const page of pages) {
      const layout = blueprint.pageLayouts.find(
        (item) => item.pageType === page.pageType
      );
      if (!layout?.sections.length)
        throw new Error(`缺少页面布局：${page.pageType}`);
      const order = new Map(
        layout.sections.map((name, index) => [name, index])
      );
      const extendedAnchor: Record<string, string> = {
        BrandLogoWallBlock: "HeroMetricsBlock",
        ProductShowcaseGridBlock: "CategoryMatrixBlock",
        ProcessTimelineBlock: "FactoryProofGalleryBlock",
      };
      const rfqRank = order.get("RfqInquiryFormBlock") ?? layout.sections.length;
      const rank = (block: CompiledBlock) => {
        const direct = order.get(block.blockType);
        if (direct !== undefined) return direct;
        const anchorName = extendedAnchor[block.blockType];
        const anchorIdx = anchorName ? order.get(anchorName) : undefined;
        if (anchorIdx !== undefined) return anchorIdx + 0.4;
        return Math.max(0, rfqRank - 0.2);
      };
      page.blocks.sort((a, b) => rank(a) - rank(b));
      const hiddenSet = new Set(blueprint.hiddenBlocks ?? []);
      if (hiddenSet.size > 0) {
        page.blocks = page.blocks.filter(
          (block) =>
            REQUIRED_BLOCK_TYPES.has(block.blockType) ||
            (!hiddenSet.has(block.blockId) && !hiddenSet.has(block.blockType))
        );
      }
      for (const block of page.blocks) {
        const resolved = resolveDefaultBlockPresentation(
          block,
          blueprint.designTokens,
          industry,
          blueprint.blockVariants
        );
        if (resolved) block.presentation = resolved;
      }
      // 整站骨架只列出有内容的区块，未列入的首页区块视为空区块隐藏。
      const skeleton = blueprint.designTokens.storefrontSkeleton;
      if (page.pageType === "home" && skeleton && skeleton !== "standard") {
        page.blocks = page.blocks.filter((b) => order.has(b.blockType));
      }
      // 仅调整默认工业蓝图，参考站与自定义区块顺序保持原样。
      if (page.pageType === "home" && blueprint.templateId === "b2b-industrial-payload-v2" &&
          layout.sections.join(",") === "HeroMetricsBlock,FeatureHighlightsBlock,CategoryMatrixBlock,ProductSpecTableBlock,FactoryProofGalleryBlock,ComparisonMatrixBlock,BuyerFaqAccordionBlock,RfqInquiryFormBlock") {
        const sequence = industry === "apparel"
          ? ["HeroMetricsBlock", "ProductShowcaseGridBlock", "CategoryMatrixBlock", "ProcessTimelineBlock", "FactoryProofGalleryBlock", "BrandLogoWallBlock"]
          : industry === "components"
            ? ["HeroMetricsBlock", "ComparisonMatrixBlock", "CategoryMatrixBlock", "FeatureHighlightsBlock", "FactoryProofGalleryBlock"]
            : [];
        if (sequence.length) {
          const priority = (b: CompiledBlock) => sequence.includes(b.blockType) ? sequence.indexOf(b.blockType) : sequence.length;
          page.blocks.sort((a, b) => priority(a) - priority(b));
          if (industry === "components" && page.blocks.some((b) => b.blockType === "ComparisonMatrixBlock")) {
            page.blocks = page.blocks.filter((b) => b.blockType !== "ProductShowcaseGridBlock");
          }
        }
      }
    }

    const zhEyebrows: Record<string, string> = {
      BrandLogoWallBlock: "合作品牌", FeatureHighlightsBlock: "业务能力", CategoryMatrixBlock: "系列目录",
      ProductShowcaseGridBlock: "产品目录", ProductSpecTableBlock: "产品资料", ComparisonMatrixBlock: "型号选型",
      FactoryProofGalleryBlock: "生产基地", ProcessTimelineBlock: "合作流程", BuyerFaqAccordionBlock: "常见问题",
      RfqInquiryFormBlock: "在线询盘",
    };
    for (const page of pages) {
      if (page.locale !== "zh") continue;
      for (const block of page.blocks) {
        if (zhEyebrows[block.blockType]) block.props.eyebrow ??= zhEyebrows[block.blockType];
      }
    }

    const validationErrors: string[] = [];
    for (const p of pages) {
      for (const b of p.blocks) {
        const res = validateBlockInstance(b);
        if (!res.valid) {
          validationErrors.push(`${p.route} -> ${res.errors.join("; ")}`);
        }
      }
    }
    if (validationErrors.length > 0) {
      throw new Error(
        `Block validation failed:\n${validationErrors.join("\n")}`
      );
    }

    return CompiledTenantSiteSchema.parse({
      tenantId: dossier.tenantId,
      generatedAt: new Date().toISOString(),
      industry,
      domain: baseDomain,
      hostnames,
      locales: dossier.locales,
      defaultLocale: dossier.defaultLocale,
      brandName: dossier.brandName,
      contact: dossier.contact,
      designTokens: {
        ...blueprint.designTokens,
        // 功能开关写入编译版本，既有快照沿用旧展示，换版式时保留选款能力。
        ...(industry === "apparel" ? { catalogFinder: blueprint.designTokens.catalogFinder ?? true } : {}),
        headingFont:
          sanitizeFontName(blueprint.designTokens.headingFont) || "Geist",
        bodyFont: sanitizeFontName(blueprint.designTokens.bodyFont) || "Inter",
      },
      navigation,
      pages,
    });
  }

  /** 生成放行主流搜索与 AI 回答引擎的 robots.txt。 */
  generateRobotsTxt(site: CompiledTenantSite): string {
    return [
      "User-agent: *",
      "Allow: /",
      "Disallow: /api/",
      "Disallow: /admin/",
      "",
      "# Explicit Search & AI Answer Engine Grounding Access",
      "User-agent: Googlebot",
      "Allow: /",
      "",
      "User-agent: Bingbot",
      "Allow: /",
      "",
      "User-agent: GPTBot",
      "Allow: /",
      "",
      "User-agent: ClaudeBot",
      "Allow: /",
      "",
      "User-agent: PerplexityBot",
      "Allow: /",
      "",
      `Sitemap: ${site.domain}/sitemap.xml`,
      "",
    ].join("\n");
  }

  /** 生成带 xhtml:link 双向自引用 hreflang + x-default 的 XML Sitemap。 */
  generateSitemapXml(site: CompiledTenantSite): string {
    const entries = site.pages
      .map((page) => {
        const altTags = Object.entries(page.alternates)
          .map(
            ([lang, href]) =>
              `    <xhtml:link rel="alternate" hreflang="${lang}" href="${href}" />`
          )
          .join("\n");
        return [
          "  <url>",
          `    <loc>${page.canonicalUrl}</loc>`,
          `    <lastmod>${site.generatedAt}</lastmod>`,
          altTags,
          "  </url>",
        ].join("\n");
      })
      .join("\n");

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      entries,
      "</urlset>",
      "",
    ].join("\n");
  }

  /**
   * 方案三 + 方案四核心：物化并按 SHA-256 指纹增量同步双态独立站工程。
   * - `data-always` 数据文件（site.json / robots.txt / sitemap.xml）始终刷新；
   * - `template` 工程代码文件仅在未被人工定制修改或显式指定 `force: true` 时覆盖升级。
   */
  materializeStandaloneSite(params: {
    dossier: EnterpriseDossier;
    blueprint: TemplateBlueprint;
    siteDir: string;
    rawMediaDir?: string;
    compiledSite?: CompiledTenantSite;
    force?: boolean;
  }): MaterializeSiteResult {
    const { dossier, blueprint, siteDir, rawMediaDir, force = false } = params;
    const site =
      params.compiledSite ?? this.compileSiteManifest(dossier, blueprint);
    const robotsTxt = this.generateRobotsTxt(site);
    const sitemapXml = this.generateSitemapXml(site);

    mkdirSync(join(siteDir, "public", "media"), { recursive: true });
    if (rawMediaDir && existsSync(rawMediaDir)) {
      cpSync(rawMediaDir, join(siteDir, "public", "media"), {
        recursive: true,
      });
    }

    const lockPath = join(siteDir, "siteforge.manifest.json");
    let previousManifest: ManagedSiteManifest | null = null;
    if (existsSync(lockPath)) {
      try {
        previousManifest = JSON.parse(
          readFileSync(lockPath, "utf-8")
        ) as ManagedSiteManifest;
      } catch {
        previousManifest = null;
      }
    }

    const generatedFiles = buildStandaloneSiteFiles({
      site,
      dossier,
      robotsTxt,
      sitemapXml,
    });

    const nextManagedFiles: ManagedSiteManifest["managedFiles"] = {};
    const exportedFiles: string[] = [];
    const updatedFiles: string[] = [];
    const skippedCustomizedFiles: string[] = [];

    for (const item of generatedFiles) {
      const absPath = join(siteDir, item.relativePath);
      const targetHash = computeNormalizedSha256(item.content);
      const prevRecord = previousManifest?.managedFiles?.[item.relativePath];
      const fileExists = existsSync(absPath);

      if (!fileExists || item.policy === "data-always" || force) {
        mkdirSync(dirname(absPath), { recursive: true });
        const existingHash = fileExists
          ? computeNormalizedSha256(readFileSync(absPath, "utf-8"))
          : "";
        if (!fileExists || existingHash !== targetHash) {
          writeFileSync(absPath, item.content, "utf-8");
          updatedFiles.push(item.relativePath);
        }
        nextManagedFiles[item.relativePath] = {
          sha256: targetHash,
          policy: item.policy,
        };
        exportedFiles.push(absPath);
        continue;
      }

      const diskHash = computeNormalizedSha256(readFileSync(absPath, "utf-8"));
      const isUnmodifiedTemplate =
        (prevRecord && diskHash === prevRecord.sha256) ||
        diskHash === targetHash;

      if (isUnmodifiedTemplate) {
        if (diskHash !== targetHash) {
          writeFileSync(absPath, item.content, "utf-8");
          updatedFiles.push(item.relativePath);
        }
        nextManagedFiles[item.relativePath] = {
          sha256: targetHash,
          policy: item.policy,
        };
      } else {
        skippedCustomizedFiles.push(item.relativePath);
        nextManagedFiles[item.relativePath] = {
          sha256: prevRecord?.sha256 ?? targetHash,
          policy: item.policy,
        };
      }
      exportedFiles.push(absPath);
    }

    const manifestPayload: ManagedSiteManifest = {
      schemaVersion: 1,
      tenantId: site.tenantId,
      templateVersion: TEMPLATE_VERSION,
      syncedAt: new Date().toISOString(),
      managedFiles: nextManagedFiles,
    };
    writeFileSync(lockPath, JSON.stringify(manifestPayload, null, 2), "utf-8");
    exportedFiles.push(lockPath);

    return {
      site,
      siteDir,
      exportedFiles,
      updatedFiles,
      skippedCustomizedFiles,
    };
  }

  /**
   * 建站与重编统一入口：校验域名唯一性后，一次性写入单个企业工作区的 `dossier/`（企业资料）与 `site/`（双态企业独立站）。
   */
  provisionWorkspace(params: {
    workspaceRoot: string;
    dossier: EnterpriseDossier;
    blueprint: TemplateBlueprint;
    forceTemplateSync?: boolean;
  }): ProvisionWorkspaceResult {
    const {
      workspaceRoot,
      dossier,
      blueprint,
      forceTemplateSync = false,
    } = params;
    const site = this.compileSiteManifest(dossier, blueprint);
    const platformDataRoot = join(workspaceRoot, "apps", "platform", "data");
    const registryPath = this.registerSiteInFleetRegistry(
      site,
      platformDataRoot
    );

    const paths = resolveTenantWorkspacePaths(workspaceRoot, site.tenantId);
    mkdirSync(paths.rawMediaDir, { recursive: true });
    mkdirSync(paths.draftsDir, { recursive: true });
    mkdirSync(paths.inquiriesDir, { recursive: true });
    mkdirSync(paths.artifactsDir, { recursive: true });

    writeWorkspaceBlueprint(paths, blueprint);
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf-8");

    const materialized = this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: paths.siteDir,
      rawMediaDir: paths.rawMediaDir,
      compiledSite: site,
      force: forceTemplateSync,
    });

    return {
      ...materialized,
      paths,
      registryPath,
    };
  }

  /** 兼容集群注册接口：校验并写入域名路由表及工作区独立站编译产物。 */
  provisionToFleet(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint,
    platformDataRoot: string
  ): {
    site: CompiledTenantSite;
    siteJsonPath: string;
    registryPath: string;
  } {
    const workspaceRoot = findSiteForgeRoot(
      join(platformDataRoot, "..", "..", "..")
    );
    const site = this.compileSiteManifest(dossier, blueprint);
    const registryPath = this.registerSiteInFleetRegistry(
      site,
      platformDataRoot
    );
    const paths = resolveTenantWorkspacePaths(workspaceRoot, site.tenantId);
    this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: paths.siteDir,
      rawMediaDir: paths.rawMediaDir,
      compiledSite: site,
    });
    return {
      site,
      siteJsonPath: paths.siteCompiledJsonFile,
      registryPath,
    };
  }

  /** 将双态独立站物化或同步到指定目标目录（默认对应 workspaces/<slug>/site）。 */
  ejectStandaloneRepo(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint,
    outputRepoDir: string,
    options: { force?: boolean; rawMediaDir?: string } = {}
  ): MaterializeSiteResult {
    const site = this.compileSiteManifest(dossier, blueprint);
    const paths = resolveTenantWorkspacePaths(findSiteForgeRoot(), dossier.tenantId);
    const blockers = checkDelivery(dossier, site, paths);
    if (blockers.length) throw new Error("交付被阻止：" + blockers.join("；"));
    return this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: outputRepoDir,
      compiledSite: site,
      rawMediaDir: options.rawMediaDir,
      force: options.force,
    });
  }

  /** 原子更新集群域名注册表并拦截跨租户域名抢占。 */
  private registerSiteInFleetRegistry(
    site: CompiledTenantSite,
    platformDataRoot: string
  ): string {
    mkdirSync(platformDataRoot, { recursive: true });
    const registryPath = join(platformDataRoot, "registry.json");
    let registry: {
      updatedAt: string;
      tenants: Record<
        string,
        {
          tenantId: string;
          domain: string;
          locales: string[];
          defaultLocale: string;
          hostnames: string[];
        }
      >;
      hostnameMap: Record<string, string>;
    } = {
      updatedAt: new Date().toISOString(),
      tenants: {},
      hostnameMap: {},
    };

    if (existsSync(registryPath)) {
      registry = JSON.parse(readFileSync(registryPath, "utf-8"));
    }

    for (const hostname of site.hostnames) {
      const owner = registry.hostnameMap[hostname.toLowerCase()];
      if (owner && owner !== site.tenantId) {
        throw new Error(`域名已分配给其他站点：${hostname}`);
      }
    }
    for (const [hostname, owner] of Object.entries(registry.hostnameMap)) {
      if (owner === site.tenantId) delete registry.hostnameMap[hostname];
    }

    registry.updatedAt = new Date().toISOString();
    registry.tenants[site.tenantId] = {
      tenantId: site.tenantId,
      domain: site.domain,
      locales: site.locales,
      defaultLocale: site.defaultLocale,
      hostnames: site.hostnames,
    };
    for (const h of site.hostnames) {
      registry.hostnameMap[h.toLowerCase()] = site.tenantId;
    }

    const pendingPath = `${registryPath}.${process.pid}.tmp`;
    writeFileSync(pendingPath, JSON.stringify(registry, null, 2), "utf-8");
    renameSync(pendingPath, registryPath);
    return registryPath;
  }

  private buildComparisonBlock(
    blockId: string,
    products: ProductEntity[],
    locale: string,
    heading: string
  ): CompiledBlock {
    const firstSpecs = Array.from(new Map(products.flatMap((p) => p.specs.map((s) => [s.key, s] as const))).values()).slice(0, 4);
    const specColumns = firstSpecs.map((s) => ({
      key: s.key,
      label: pickLocalized(s.label, locale, s.key),
    }));

    if (products.some((p) => p.attributes?.some((a) => a.key === "material"))) {
      specColumns.push({ key: "material", label: locale === "zh" ? "材质" : "Material" });
    }
    const rows = products.map((p) => {
      const values: Record<string, string> = {};
      for (const col of specColumns) {
        const hit = p.specs.find((s) => s.key === col.key);
        values[col.key] = hit
          ? `${hit.value}${hit.unit ? ` ${hit.unit}` : ""}`
          : pickLocalized(p.attributes?.find((a) => a.key === col.key)?.value, locale, "—");
      }
      return {
        productName: pickLocalized(p.names, locale, p.slug),
        sku: p.sku ?? p.slug.toUpperCase(),
        href: `/${locale}/products/${p.slug}`,
        values,
      };
    });

    return {
      blockId,
      blockType: "ComparisonMatrixBlock",
      props: {
        heading,
        caption: heading,
        specColumns,
        rows,
      },
      sourceFactRefs: ["products[].specs"],
    };
  }
}
