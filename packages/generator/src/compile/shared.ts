import type { CompiledBlock, ProductEntity, EnterpriseDossier, IndustryKind, MediaAsset } from "@siteforge/contracts";
import { visibleMetrics } from "../factory-metrics";

/** 合并大小写、空白和标点差异，语言之间独立计数。 */
export function normalizeFaq(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]+/gu, "");
}

export interface UiLabels {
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

export const UI_DICTIONARY: Record<string, UiLabels> = {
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

export const INDUSTRY_UI_OVERRIDES: Record<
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

export const APPAREL_SIGNAL_RE =
  /运动鞋|跑鞋|飞织鞋|童鞋|服饰|服装|瑜伽|紧身衣|紧身裤|文胸|健身衣|健身裤|短裤|棒球裙|t恤|球衣|足球.*套装|棉衣|羽绒服|马甲|夹克|卫衣|牛仔裤|梭织|针织|吊挂生产|\b(?:apparel|garments?|footwear|sneakers?|jerseys?|sportswear|activewear|jackets?|textiles?)\b/i;
export const COMPONENTS_SIGNAL_RE =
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

export function getUi(locale: string, industry: IndustryKind = "industrial"): UiLabels {
  const base = UI_DICTIONARY[locale] ?? UI_DICTIONARY.en;
  if (industry === "industrial") return base;
  const patch =
    INDUSTRY_UI_OVERRIDES[industry]?.[locale] ??
    (locale !== "zh" ? INDUSTRY_UI_OVERRIDES[industry]?.en : undefined);
  return patch ? { ...base, ...patch } : base;
}

/** 根据核心优势标题与描述推断语义化矢量图标键，提升卡片视觉辨识度。 */
export function inferHighlightIcon(title: string, description: string): string {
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
export function isBareModelCode(name: string, sku?: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (sku && trimmed.toLowerCase() === sku.trim().toLowerCase()) return true;
  return /^[a-z0-9._/-]{2,24}$/i.test(trimmed) && /[0-9]/.test(trimmed);
}

/** 仅将浏览器可直出加载的绝对路径或外链媒体转为区块图片属性。 */
export function toBlockImage(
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
export function collectPartnerBrands(dossier: EnterpriseDossier) {
  return (dossier.partnerBrands ?? []).filter((brand) => {
    const name = brand.name.trim().toLowerCase();
    return !Object.values(dossier.brandName).some((own) => own && name.startsWith(own.toLowerCase())) &&
      !/自有|制造基地|manufacturing base|global brand|own brand/i.test(name);
  });
}

/** 为首屏精选最具代表性的 4~6 项核心指标，过滤长串历年流水账，保持首屏视觉呼吸感。 */
export function selectHeroMetrics(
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

export type NavKey = "home" | "products" | "industry" | "about" | "faq" | "contact";

export const PLAIN_ABOUT_LABELS: Record<string, string> = { en: "About Us", zh: "关于我们", vi: "Về chúng tôi" };

/** 按参考站导航类别的首次出现顺序重排已存在的导航项，未出现的类别保持默认相对顺序排在后面。 */
export function orderNavigation<T>(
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
export function joinDistinct(parts: Array<string | undefined>, separator: string): string {
  return Array.from(
    new Set(parts.map((part) => part?.trim() ?? "").filter(Boolean))
  ).join(separator);
}

export function pickLocalized(
  map: Record<string, string> | undefined,
  locale: string,
  fallback = ""
): string {
  if (!map) return fallback;
  return map[locale] ?? map.en ?? Object.values(map)[0] ?? fallback;
}

/** 选取前 4 项规格作为对比列，材质属性存在时追加一列，便于买家横向比对型号。 */
export function buildComparisonBlock(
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
