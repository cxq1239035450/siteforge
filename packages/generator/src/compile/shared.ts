import {
  buildMediaSlotKey,
  type CompiledBlock,
  type CompiledTenantSite,
  type ProductEntity,
  type EnterpriseDossier,
  type IndustryKind,
  type MediaAsset,
  type MediaBindingEntry,
  type MediaBindings,
  type RfqCopy,
  type SectionCopyEntry,
  type SectionCopyMap,
} from "@siteforge/contracts";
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
  filterPlaceholder: string;
  checklistTitle: string;
  checklistItems: string[];
  caseStudiesHeading: string;
  caseStudiesSubheading: string;
  resourcesHeading: string;
  resourcesSubheading: string;
  testimonialsHeading: string;
  testimonialsSubheading: string;
  mediaStoryHeading: string;
  bentoHeading: string;
  bentoSubheading: string;
  eyebrows: Record<string, string>;
}

const DEFAULT_EYEBROWS: Record<string, Record<string, string>> = {
  en: {
    BrandLogoWallBlock: "GLOBAL PARTNERS",
    FeatureHighlightsBlock: "CORE CAPABILITIES",
    CategoryMatrixBlock: "PRODUCT CATEGORIES",
    ProductShowcaseGridBlock: "PRODUCT PORTFOLIO",
    ProductSpecTableBlock: "TECHNICAL DATASHEET",
    ComparisonMatrixBlock: "SPECIFICATION MATRIX",
    FactoryProofGalleryBlock: "MANUFACTURING & QUALITY",
    ProcessTimelineBlock: "WORKFLOW & DELIVERY",
    BuyerFaqAccordionBlock: "TECHNICAL Q&A",
    RfqInquiryFormBlock: "DIRECT FACTORY INQUIRY",
    TopicIndexBlock: "TOPIC INDEX",
    CaseStudiesBlock: "VERIFIED CASE STUDIES",
    ResourceDownloadsBlock: "TECHNICAL RESOURCES",
    TestimonialsBlock: "BUYER FEEDBACK",
    MediaStoryBlock: "ENGINEERING STORY",
    BentoGridBlock: "KEY HIGHLIGHTS",
  },
  zh: {
    BrandLogoWallBlock: "合作品牌",
    FeatureHighlightsBlock: "业务能力",
    CategoryMatrixBlock: "系列目录",
    ProductShowcaseGridBlock: "产品目录",
    ProductSpecTableBlock: "产品资料",
    ComparisonMatrixBlock: "型号选型",
    FactoryProofGalleryBlock: "生产基地",
    ProcessTimelineBlock: "合作流程",
    BuyerFaqAccordionBlock: "常见问题",
    RfqInquiryFormBlock: "在线询盘",
    TopicIndexBlock: "专题索引",
    CaseStudiesBlock: "工程案例",
    ResourceDownloadsBlock: "资料下载",
    TestimonialsBlock: "客户评价",
    MediaStoryBlock: "制造叙事",
    BentoGridBlock: "核心矩阵",
  },
  vi: {
    BrandLogoWallBlock: "ĐỐI TÁC TOÀN CẦU",
    FeatureHighlightsBlock: "NĂNG LỰC CỐT LÕI",
    CategoryMatrixBlock: "DANH MỤC SẢN PHẨM",
    ProductShowcaseGridBlock: "SẢN PHẨM TIÊU BIỂU",
    ProductSpecTableBlock: "HỒ SƠ KỸ THUẬT",
    ComparisonMatrixBlock: "SO SÁNH THÔNG SỐ",
    FactoryProofGalleryBlock: "NHÀ MÁY & CHẤT LƯỢNG",
    ProcessTimelineBlock: "QUY TRÌNH SẢN XUẤT",
    BuyerFaqAccordionBlock: "CÂU HỎI THƯỜNG GẶP",
    RfqInquiryFormBlock: "YÊU CẦU BÁO GIÁ",
    TopicIndexBlock: "CHUYÊN ĐỀ",
    CaseStudiesBlock: "DỰ ÁN THỰC TẾ",
    ResourceDownloadsBlock: "TÀI LIỆU KỸ THUẬT",
    TestimonialsBlock: "ĐÁNH GIÁ KHÁCH HÀNG",
    MediaStoryBlock: "CÂU CHUYỆN SẢN XUẤT",
    BentoGridBlock: "ĐIỂM NHẤN KỸ THUẬT",
  },
};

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
    filterPlaceholder: "Search by model, SKU, or application...",
    checklistTitle: "What to include in your engineering inquiry",
    checklistItems: [
      "Target model / SKU or required equipment type",
      "Workpiece material, max dimensions (mm) & tolerance",
      "Target cycle time, output capacity & delivery schedule",
    ],
    caseStudiesHeading: "Verified Project Installations & Case Studies",
    caseStudiesSubheading: "Documented deployments, field operating conditions, and measured outcomes.",
    resourcesHeading: "Technical Catalogs, CAD & Certifications",
    resourcesSubheading: "Download verified specification sheets, compliance documents, and product catalogs.",
    testimonialsHeading: "What Procurement & Engineering Teams Say",
    testimonialsSubheading: "Verified feedback from recurring global industrial buyers.",
    mediaStoryHeading: "Inside Our Manufacturing & Quality System",
    bentoHeading: "Engineering Highlights at a Glance",
    bentoSubheading: "Key verified metrics, core series, and production milestones.",
    eyebrows: DEFAULT_EYEBROWS.en,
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
    filterPlaceholder: "按型号、系列或应用场景关键词筛选...",
    checklistTitle: "提交技术询盘建议提供",
    checklistItems: [
      "意向设备型号或目标产线工艺类型",
      "工件材质、最大加工尺寸（mm）与精度要求",
      "期望产能节拍、电源制式与交付周期",
    ],
    caseStudiesHeading: "标杆工程交付案例",
    caseStudiesSubheading: "真实客户产线落地记录、工况参数与实测交付表现。",
    resourcesHeading: "技术型录、图纸与资质文档中心",
    resourcesSubheading: "获取在册产品选型手册、核验参数表与国际认证文件。",
    testimonialsHeading: "全球采购与工程团队反馈",
    testimonialsSubheading: "来自长期合作工业客户与品牌方的核验交付评价。",
    mediaStoryHeading: "走进精密制造与品控现场",
    bentoHeading: "核心实力与产品矩阵速览",
    bentoSubheading: "关键核验指标、核心系列与工厂交付亮点一屏直达。",
    eyebrows: DEFAULT_EYEBROWS.zh,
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
    filterPlaceholder: "Tìm theo model, mã SKU hoặc ứng dụng...",
    checklistTitle: "Thông tin nên gửi kèm yêu cầu kỹ thuật",
    checklistItems: [
      "Model thiết bị hoặc loại dây chuyền quan tâm",
      "Vật liệu phôi, kích thước tối đa (mm) và dung sai",
      "Sản lượng mục tiêu, nguồn điện và tiến độ giao hàng",
    ],
    caseStudiesHeading: "Dự án triển khai thực tế đã xác minh",
    caseStudiesSubheading: "Hồ sơ lắp đặt thực tế, điều kiện vận hành và kết quả đo đạc.",
    resourcesHeading: "Catalogue kỹ thuật, bản vẽ CAD & Chứng nhận",
    resourcesSubheading: "Tải xuống tài liệu thông số kỹ thuật và chứng nhận chất lượng xác minh.",
    testimonialsHeading: "Đánh giá từ đội ngũ kỹ thuật & thu mua",
    testimonialsSubheading: "Phản hồi thực tế từ các đối tác sản xuất hợp tác lâu dài.",
    mediaStoryHeading: "Bên trong hệ thống sản xuất & kiểm định",
    bentoHeading: "Tổng quan năng lực kỹ thuật",
    bentoSubheading: "Chỉ số xác minh, dòng sản phẩm chủ lực và năng lực nhà máy.",
    eyebrows: DEFAULT_EYEBROWS.vi,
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
      processHeading: "Sampling & Atelier Process",
      faqHeading: "Questions about the collection",
      testimonialsHeading: "What Partner Brands & Designers Say",
      testimonialsSubheading: "Verified feedback from independent activewear and fashion labels.",
      mediaStoryHeading: "Inside Our Knitting Atelier",
      inquiryHeading: "Ask about samples and OEM/ODM options",
      inquirySubheading: "Share target styles, fabric preferences, sizing range, and estimated order quantity.",
      highlightsHeading: "Production capabilities",
      unitVerified: "styles in catalog",
      formReqLabel: "Target Styles, Fabrics & Estimated Quantity",
      formReqHint: "Describe target category, fabric weight/composition, custom branding, and target MOQ.",
      formSubmitLabel: "Request Sampling & Factory Quote",
      filterPlaceholder: "Search by style number, fabric, or collection...",
      checklistTitle: "What to include for sampling & quotes",
      checklistItems: [
        "Style numbers or collection references",
        "Preferred fabric composition, GSM weight & colourways",
        "Size breakdown, custom branding & estimated quantity",
      ],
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
      processHeading: "打样开发与成衣制造流程",
      faqHeading: "选款常见问题",
      testimonialsHeading: "合作服装品牌与买手真实评价",
      testimonialsSubheading: "来自长期合作独立运动与时装品牌的核验交付反馈。",
      mediaStoryHeading: "走进针织成衣工坊",
      inquiryHeading: "咨询打样与 OEM/ODM 定制",
      inquirySubheading: "请告知意向品类、目标面料工艺、尺码区间及预计订货量。",
      highlightsHeading: "生产能力",
      unitVerified: "款",
      formReqLabel: "意向品类、面料工艺与订货需求",
      formReqHint: "请注明款号、尺码、面料或印花要求和预计数量。",
      formSubmitLabel: "提交看样与定制咨询",
      filterPlaceholder: "按款号、品类、面料或配色关键词筛选...",
      checklistTitle: "打样与大货报价建议提供",
      checklistItems: [
        "意向款号或参考系列名称",
        "期望面料成分、克重（GSM）与配色要求",
        "尺码分配、标牌定制工艺与预计下单数量",
      ],
    },
    vi: {
      products: "Bộ sưu tập",
      about: "Xưởng sản xuất",
      requestQuote: "Yêu cầu mẫu thử",
      viewCatalog: "Khám phá bộ sưu tập",
      categoriesHeading: "Chọn theo bộ sưu tập",
      showcaseHeading: "Mẫu tiêu biểu & Dòng sản phẩm",
      showcaseSubheading: "So sánh phom dáng, phối màu và gửi yêu cầu làm mẫu trực tiếp.",
      showcaseCta: "Xem chi tiết mẫu",
      specsHeading: "Thông số chất liệu & kiểu dáng",
      comparisonHeading: "So sánh mẫu & thông số",
      factoryProofHeading: "Bên trong nhà xưởng",
      faqHeading: "Câu hỏi thường gặp về đặt mẫu",
      inquiryHeading: "Tư vấn làm mẫu & gia công OEM/ODM",
      inquirySubheading: "Chia sẻ mã mẫu, chất liệu vải, bảng size và số lượng dự kiến.",
      highlightsHeading: "Năng lực sản xuất",
      unitVerified: "mẫu trong danh mục",
      formReqLabel: "Mã mẫu, chất liệu & số lượng dự kiến",
      formReqHint: "Ghi rõ mã mẫu, định lượng vải, màu sắc và sản lượng mục tiêu.",
      formSubmitLabel: "Gửi yêu cầu làm mẫu & báo giá",
      filterPlaceholder: "Tìm theo mã mẫu, chất liệu hoặc bộ sưu tập...",
      checklistTitle: "Thông tin đặt mẫu & báo giá",
      checklistItems: [
        "Mã mẫu hoặc dòng sản phẩm tham khảo",
        "Thành phần vải, định lượng (GSM) và phối màu mong muốn",
        "Bảng size, yêu cầu gắn nhãn OEM và số lượng dự kiến",
      ],
    },
  },
  components: {
    en: {
      products: "Products",
      about: "Tooling & Factory",
      requestQuote: "Request a quote",
      viewCatalog: "Browse Product Catalog",
      categoriesHeading: "Product Series & Standard Families",
      showcaseHeading: "Standard & Custom Component Portfolio",
      showcaseSubheading: "In-house tooling, precision forming, and OEM/ODM component manufacturing.",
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
      formReqHint: "Include standard SKU or custom dimensions (mm), material, finish, and order volume.",
      formSubmitLabel: "Request Sample & Factory Quote",
      filterPlaceholder: "Search by SKU, dimensions (mm), or material...",
      checklistTitle: "Component sizing & OEM checklist",
      checklistItems: [
        "Standard SKU or custom dimensions (mm) / drawing",
        "Material grade, color & surface finish requirements",
        "Sample quantity, tooling needs & target batch volume",
      ],
    },
    zh: {
      products: "产品中心",
      about: "模具与工厂实力",
      requestQuote: "询价与定制",
      viewCatalog: "浏览标准型号库",
      categoriesHeading: "核心产品与标准规格体系",
      showcaseHeading: "主力标准型号与定制配件矩阵",
      showcaseSubheading: "自有模具与精密成型产线，支持尺寸、材质、表面工艺与 OEM 定制。",
      showcaseCta: "查看尺寸与规格",
      specsHeading: "产品规格尺寸与材质参数表",
      comparisonHeading: "标准型号尺寸与参数对比矩阵",
      factoryProofHeading: "自有模具车间与生产制造基地",
      faqHeading: "选型适配、开模与 OEM 交付问答",
      inquiryHeading: "申请样品寄送 · 获取定制尺寸与开模报价",
      inquirySubheading: "请提供目标型号、外形尺寸要求、材质偏好或来图来样说明。",
      highlightsHeading: "核心制造优势",
      unitVerified: "项产品与系列",
      formReqLabel: "目标型号、定制尺寸与采购需求",
      formReqHint: "请注明意向 SKU、外形尺寸(mm)、材质/颜色定制要求及预计采购批量。",
      formSubmitLabel: "提交样品与定制询盘",
      filterPlaceholder: "按型号 SKU、外形尺寸或材质筛选...",
      checklistTitle: "配件选型与开模建议提供",
      checklistItems: [
        "标准型号 SKU 或非标定制外形尺寸（mm）/ 图纸",
        "材质牌号、颜色与表面处理要求",
        "寄样需求、开模配合及预计采购批量",
      ],
    },
    vi: {
      products: "Sản phẩm",
      about: "Khuôn mẫu & Nhà máy",
      requestQuote: "Yêu cầu báo giá",
      viewCatalog: "Xem danh mục tiêu chuẩn",
      categoriesHeading: "Dòng sản phẩm & Quy cách tiêu chuẩn",
      showcaseHeading: "Danh mục linh kiện tiêu chuẩn & gia công",
      showcaseSubheading: "Gia công khuôn nội bộ, định hình chính xác và sản xuất OEM/ODM.",
      showcaseCta: "Xem kích thước & thông số",
      specsHeading: "Bảng kích thước & vật liệu",
      comparisonHeading: "Ma trận SKU & thông số tiêu chuẩn",
      factoryProofHeading: "Xưởng khuôn & Cơ sở sản xuất",
      faqHeading: "Câu hỏi về kích thước, khuôn & OEM",
      inquiryHeading: "Đăng ký mẫu thử & báo giá gia công OEM",
      inquirySubheading: "Gửi mã SKU, kích thước (mm), yêu cầu vật liệu hoặc bản vẽ kỹ thuật.",
      highlightsHeading: "Thế mạnh khuôn mẫu & sản xuất",
      unitVerified: "mã sản phẩm",
      formReqLabel: "Mã SKU, kích thước & yêu cầu gia công",
      formReqHint: "Nêu rõ SKU tiêu chuẩn hoặc kích thước (mm), vật liệu và sản lượng.",
      formSubmitLabel: "Gửi yêu cầu mẫu & báo giá",
      filterPlaceholder: "Tìm theo mã SKU, kích thước (mm) hoặc vật liệu...",
      checklistTitle: "Thông tin báo giá linh kiện & OEM",
      checklistItems: [
        "Mã SKU tiêu chuẩn hoặc kích thước đặt riêng (mm)",
        "Vật liệu, màu sắc và yêu cầu hoàn thiện bề mặt",
        "Số lượng mẫu thử, yêu cầu khuôn và sản lượng dự kiến",
      ],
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
      filterPlaceholder: "Search by product name, SKU, or specification...",
      checklistTitle: "What to include in your inquiry",
      checklistItems: [
        "Target product models or category of interest",
        "Key specifications, customization or packaging needs",
        "Estimated order volume & destination market",
      ],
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
      filterPlaceholder: "按产品名称、型号或规格关键词筛选...",
      checklistTitle: "询盘建议提供以下信息",
      checklistItems: [
        "意向产品型号或核心产品系列",
        "关键规格参数、定制标识或包装要求",
        "预计采购批量与目标交付市场",
      ],
    },
    vi: {
      products: "Sản phẩm",
      requestQuote: "Nhận báo giá trực tiếp từ nhà máy",
      viewCatalog: "Khám phá danh mục sản phẩm",
      categoriesHeading: "Danh mục sản phẩm chính",
      inquiryHeading: "Liên hệ đội ngũ sản xuất để nhận báo giá",
      inquirySubheading: "Chia sẻ thông số sản phẩm, yêu cầu tùy chỉnh và tiến độ giao hàng.",
      highlightsHeading: "Thế mạnh & Năng lực cốt lõi",
      unitVerified: "sản phẩm đã xác minh",
      formReqLabel: "Thông số sản phẩm & Yêu cầu cung ứng",
      formReqHint: "Mô tả model quan tâm, chi tiết tùy chỉnh và sản lượng dự kiến.",
      formSubmitLabel: "Gửi yêu cầu trực tiếp",
      filterPlaceholder: "Tìm theo tên sản phẩm, mã SKU hoặc thông số...",
      checklistTitle: "Thông tin nên cung cấp khi hỏi giá",
      checklistItems: [
        "Model sản phẩm hoặc danh mục quan tâm",
        "Thông số chính, yêu cầu tùy chỉnh hoặc đóng gói",
        "Sản lượng dự kiến và thị trường giao hàng",
      ],
    },
  },
};

/** 细分行业子画像：跨主行业加权识别，用于统一导航、页面标题、眉标与询盘引导，杜绝行业硬隔离导致串味。 */
export type IndustrySubVertical =
  | "valve-fluid"
  | "laser-photonics"
  | "cnc-machining"
  | "new-energy-bess"
  | "medical-clean"
  | "filtration-hvac"
  | "electronics-oem"
  | "packaging-oem"
  | "architectural-materials"
  | "food-beverage-machinery"
  | "activewear-odm"
  | "default";

const CANONICAL_SUB_VERTICALS = new Set<IndustrySubVertical>([
  "valve-fluid",
  "laser-photonics",
  "cnc-machining",
  "new-energy-bess",
  "medical-clean",
  "filtration-hvac",
  "electronics-oem",
  "packaging-oem",
  "architectural-materials",
  "food-beverage-machinery",
  "activewear-odm",
  "default",
]);

/** 将外部或历史子行业标识（如 fluid-control）归一化为标准子行业枚举。 */
export function normalizeSubVertical(value?: string): IndustrySubVertical | undefined {
  if (!value) return undefined;
  const norm = value.trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (!norm) return undefined;
  if (norm === "fluid-control" || norm === "valves" || norm === "valve") return "valve-fluid";
  if (norm === "optics" || norm === "photonics" || norm === "machine-vision") return "laser-photonics";
  if (norm === "bess" || norm === "energy-storage") return "new-energy-bess";
  if (norm === "medical" || norm === "ivd" || norm === "cleanroom-medical") return "medical-clean";
  if (norm === "hvac" || norm === "filtration") return "filtration-hvac";
  if (norm === "pcba" || norm === "pcb" || norm === "ems") return "electronics-oem";
  if (norm === "packaging" || norm === "luxury-packaging") return "packaging-oem";
  if (norm === "ceramics" || norm === "sintered-stone" || norm === "stone") return "architectural-materials";
  if (norm === "roastery" || norm === "coffee-roaster" || norm === "food-machinery") {
    return "food-beverage-machinery";
  }
  if (norm === "activewear" || norm === "athleisure" || norm === "knitwear") return "activewear-odm";
  if (CANONICAL_SUB_VERTICALS.has(norm as IndustrySubVertical)) {
    return norm as IndustrySubVertical;
  }
  return undefined;
}

interface SubVerticalRule {
  id: Exclude<IndustrySubVertical, "default">;
  strong: RegExp;
  support?: RegExp;
  negativePrimary?: RegExp;
  negativePenalty?: number;
}

const SUB_VERTICAL_RULES: ReadonlyArray<SubVerticalRule> = [
  {
    id: "valve-fluid",
    strong:
      /\b(?:valves?|ball\s+valves?|gate\s+valves?|control\s+valves?|butterfly\s+valves?|globe\s+valves?|check\s+valves?|flow\s+control|api\s*600|api\s*6d|asme\s*b16\.34|trunnion|van\s+(?:điều\s+khiển|công\s+nghiệp|bi|cổng|bướm))\b|阀门|调节阀|球阀|闸阀|蝶阀|截止阀|流体控制|泵阀/gi,
    support: /\b(?:actuator|pump|flange|pipeline|hydraulic|regulator|severe\s+service)\b|执行机构|法兰|管路/gi,
  },
  {
    id: "laser-photonics",
    strong:
      /\b(?:laser|photonics|optics|micro[- ]optical|telecentric|collimator|aspheric|fused[- ]silica|machine[- ]vision|coaxpress|global[- ]shutter|galvo|fiber\s+laser|metrology\s+lens(?:es)?|vision\s+(?:lens(?:es)?|cameras?)|lidar\s+optics)\b|激光|光电|光学|远心|镜头|机器视觉|工业相机|准直|振镜|熔融石英|光纤切割/gi,
    support: /\b(?:optical|wavelength|magnification|distortion|aperture|ultrafast)\b|波段|倍率|焦距/gi,
    negativePrimary: /\b(?:cnc|5[- ]axis|as9100d?|impellers?|turbine\s+housings?)\b|五轴精密数控|叶盘/gi,
    negativePenalty: 6,
  },
  {
    id: "cnc-machining",
    strong:
      /\b(?:cnc|5[- ]axis|3[- ]axis|machining|machined|polishing|polisher|grinding|milling|lathe|turning|spindle|impellers?|blisk|inconel|as9100d?|robotic\s+cell)\b|数控|五轴|机加工|叶盘|涡轮壳体|打磨|抛光|铣床|车床|加工中心/gi,
    support: /\b(?:aerospace\s+components?|titanium|tolerance|gd&t|manifold)\b|航空结构件|钛合金|高温合金/gi,
  },
  {
    id: "new-energy-bess",
    strong:
      /\b(?:bess|energy\s+storage|battery\s+(?:storage|cluster|rack|pack|container)|grid[- ]forming|pcs\s+skid|liquid[- ]cooled\s+(?:bess|utility)|ul\s*9540a?|ess\s+container|lfp\s+(?:battery|rack|cluster))\b|储能|液冷储能|电池簇|磷酸铁锂|构网型|变流升压|变流器|微电网/gi,
    support: /\b(?:mwh|kwh|microgrids?|solar|wind\s+shifting|photovoltaic|peak\s+shaving|1500v)\b|风光大基地|削峰填谷/gi,
    negativePrimary: /\b(?:pcba?|ems\b|smt\b|hdi\b|iatf\s*16949)\b|电路板|印制板/gi,
    negativePenalty: 6,
  },
  {
    id: "medical-clean",
    strong:
      /\b(?:medical|surgical|clinical|diagnostic|diagnostics|ivd|sterile|biobanking|microfluidic|microfluidics|pipette|luer|cryogenic\s+vials?|iso\s*13485|fda\s*510\(?k\)?|ce\s*mdr|sal\s*10)\b|医用|医疗|手术|临床|体外诊断|微流控|移液|无菌|鲁尔|冻存管|器械/gi,
    support: /\b(?:immunoassay|pcr|biocompatibility|healthcare|dental|angiography|infusion)\b|灭菌|生物相容/gi,
  },
  {
    id: "filtration-hvac",
    strong:
      /\b(?:hepa|ulpa|hvac|filter\s*frames?|air\s*filters?|v-?bank|fan\s*filter\s*units?|ffus?|heat\s*recovery|en\s*1822|eurovent|activated\s*carbon|cassette\s*frames?|ahu\b|erv\b)\b|过滤器|滤框|滤网|滤芯|热回收|换热芯体|风机过滤单元|暖通|有头框架|无头框架/gi,
    support: /\b(?:cleanroom\s+(?:hepa|filtration|air|ffu)|gel[- ]seal|airflow|laminar)\b|洁净过滤|液槽密封/gi,
    negativePrimary:
      /\b(?:medical|ivd|sterile|iso\s*13485|fda\s*510\(?k\)?|ce\s*mdr|pipette|luer|microfluidic|biobanking)\b|医用|体外诊断|无菌|微流控/gi,
    negativePenalty: 12,
  },
  {
    id: "electronics-oem",
    strong:
      /\b(?:pcba?|ems\b|smt\b|hdi\b|gerber|bga\b|ipc[- ]a[- ]610|iatf\s*16949|rf\s+transceiver|mmwave|wire\s+harness|electronics\s+(?:assembly|manufacturing|oem)|heavy[- ]copper|adas\s+.*pcba|bms\s+.*pcba)\b|电路板|印制板|高频\s*pcba|汽车电子|线束|射频收发板|电子制造/gi,
    support: /\b(?:impedance|rogers|connector|sensor|semiconductor)\b|连接器|传感器|阻抗/gi,
    negativePrimary:
      /\b(?:packaging|rigid\s+box(?:es)?|gift\s+box(?:es)?|molded[- ]pulp|bagasse|optics|telecentric|machine[- ]vision|lenses?|cameras?|collimator)\b|礼盒|包装|纸塑|光学|镜头|工业相机/gi,
    negativePenalty: 10,
  },
  {
    id: "packaging-oem",
    strong:
      /\b(?:packaging|rigid\s+box(?:es)?|gift\s+box(?:es)?|presentation\s+box(?:es)?|clamshell\s+box|shoulder\s+box|molded[- ]pulp|bagasse|coffrets?|paperboard|corrugated|folding\s+carton|foil[- ]stamped|collapsible\s+luxury)\b|包装|礼盒|精装硬盒|纸塑|内托|天地盒|天地盖|烫金|瓦楞|彩盒|甘蔗渣/gi,
    support: /\b(?:fsc\b|unboxing|board\s+caliper|dieline|fragrance\s+flacons?|cosmetics)\b|刀版|灰板/gi,
  },
  {
    id: "architectural-materials",
    strong:
      /\b(?:sintered\s+stone|porcelain\s+slabs?|porcelain\s+panels?|architectural\s+(?:surfaces?|porcelain|stone|ceramics?)|terrazzo|travertine|calacatta|ceramic\s+tiles?|countertop\s+slabs?|facade\s+.*(?:slab|porcelain|panel)|quartz\s+slabs?|marble\s+slabs?)\b|岩板|瓷砖|建筑陶瓷|烧结石|幕墙板|台面板|水磨石|洞石|建筑饰面/gi,
    support: /\b(?:bookmatched|rectified|rainscreen|slip\s+rating|water\s+absorption|breaking\s+load)\b|连纹|防滑|吸水率/gi,
  },
  {
    id: "food-beverage-machinery",
    strong:
      /\b(?:coffee\s+roasters?|roastery|drum\s+roaster|afterburner|cold[- ]brew|beverage\s+processing|food\s+(?:processing|machinery)|dairy\s+equipment|brewing\s+equipment|sanitary\s+.*(?:skid|tank|extraction))\b|咖啡烘焙机|烘焙装备|冷萃|饮品加工|食品机械|食品级|萃取系统|烘焙机|酿造设备/gi,
    support: /\b(?:roasting|catalytic|aisi\s*316l|rtd\s+beverage|nitro\s+coffee|voc\s+reduction)\b|滚筒|后燃|不锈钢萃取/gi,
  },
  {
    id: "activewear-odm",
    strong:
      /\b(?:activewear|athleisure|seamless\s+(?:compression|activewear|knitwear|bra|legging)|leggings?|sports?\s+bra|knitwear|sportswear|yoga\s+(?:wear|clothing)|training\s+top|studio\s+(?:jacket|outerwear)|apparel\s+(?:odm|oem|factory)|teamwear)\b|运动服|轻运动|无缝针织|紧身裤|运动文胸|瑜伽服|针织成衣|运动外套|训练上衣|球队服装/gi,
    support: /\b(?:garments?|gsm|wicking|stretch|interlock|ribbed|apparel|footwear)\b|克重|透气|针织|梭织|服饰|服装/gi,
  },
];

type SubVerticalUiPatch = Partial<Omit<UiLabels, "eyebrows">> & {
  eyebrows?: Record<string, string>;
};

export const SUB_VERTICAL_UI_OVERRIDES: Record<
  Exclude<IndustrySubVertical, "default">,
  Record<string, SubVerticalUiPatch>
> = {
  "valve-fluid": {
    en: {
      products: "Products",
      viewCatalog: "Explore Products",
      categoriesHeading: "Valve & Flow-Control Categories",
      showcaseHeading: "Product Range & Engineering Selection",
      comparisonHeading: "Model Selection & Parameter Comparison",
      inquiryHeading: "Request Valve Sizing & Engineering Quote",
      inquirySubheading: "Share your valve model, media, size/pressure rating, and target quantity.",
      formReqLabel: "Operating Conditions & Technical Requirements",
      formReqHint: "Include media, nominal size (DN/inch), pressure class (PN/Class), temperature, and quantity.",
      filterPlaceholder: "Search by valve model, DN/Class, or body material...",
      checklistTitle: "Valve sizing & selection checklist",
      checklistItems: [
        "Valve type, nominal size (DN/inch) & pressure class (PN/Class)",
        "Process media, operating temperature & pressure drop",
        "Body/trim material, end connection & actuation type",
      ],
      eyebrows: {
        CategoryMatrixBlock: "VALVE FAMILIES",
        ProductShowcaseGridBlock: "FLOW-CONTROL PORTFOLIO",
        ComparisonMatrixBlock: "PRESSURE & SIZING MATRIX",
        FactoryProofGalleryBlock: "FOUNDRY & PRESSURE TESTING",
        RfqInquiryFormBlock: "VALVE SIZING RFQ",
      },
    },
    zh: {
      products: "产品中心",
      viewCatalog: "浏览产品系列",
      categoriesHeading: "核心阀门与流体控制系列",
      showcaseHeading: "核心产品与工程选型",
      comparisonHeading: "型号选型与技术参数对比",
      inquiryHeading: "提交工况参数 · 获取阀门选型与工程报价",
      inquirySubheading: "请提供介质工况、公称通径/压力等级、材质要求及预计采购量。",
      formReqLabel: "工况介质、通径压力与交付技术要求",
      formReqHint: "请说明介质、通径(DN)、压力等级(PN/Class)、温度及预计数量。",
      filterPlaceholder: "按阀门型号、通径/压力等级或材质筛选...",
      checklistTitle: "阀门选型建议提供",
      checklistItems: [
        "阀门类型、公称通径（DN）与压力等级（PN/Class）",
        "介质成分、工作温度与压差工况",
        "阀体/内件材质、连接方式及执行机构要求",
      ],
      eyebrows: {
        CategoryMatrixBlock: "阀门系列",
        ProductShowcaseGridBlock: "流体控制矩阵",
        ComparisonMatrixBlock: "通径压力选型",
        FactoryProofGalleryBlock: "铸造与试压检验",
        RfqInquiryFormBlock: "阀门工况询盘",
      },
    },
    vi: {
      products: "Sản phẩm",
      viewCatalog: "Khám phá dòng van",
      categoriesHeading: "Danh mục van & thiết bị đường ống",
      showcaseHeading: "Danh mục sản phẩm & lựa chọn kỹ thuật",
      comparisonHeading: "So sánh thông số & lựa chọn model van",
      inquiryHeading: "Gửi điều kiện vận hành & nhận báo giá van",
      inquirySubheading: "Cung cấp model van, lưu chất, kích thước DN/cấp áp suất và số lượng dự kiến.",
      formReqLabel: "Điều kiện vận hành & Yêu cầu kỹ thuật",
      formReqHint: "Ghi rõ lưu chất, kích thước danh nghĩa (DN), cấp áp suất (PN/Class), nhiệt độ và số lượng.",
      filterPlaceholder: "Tìm theo model van, DN/PN hoặc vật liệu thân van...",
      checklistTitle: "Thông tin chọn van & báo giá",
      checklistItems: [
        "Loại van, kích thước danh nghĩa (DN) và cấp áp suất (PN/Class)",
        "Lưu chất, nhiệt độ làm việc và chênh áp",
        "Vật liệu thân/lõi van, kiểu kết nối và bộ truyền động",
      ],
      eyebrows: {
        CategoryMatrixBlock: "DÒNG VAN CÔNG NGHIỆP",
        ProductShowcaseGridBlock: "DANH MỤC ĐIỀU KHIỂN LƯU CHẤT",
        ComparisonMatrixBlock: "SO SÁNH DN & ÁP SUẤT",
        FactoryProofGalleryBlock: "ĐÚC & THỬ ÁP XUẤT XƯỞNG",
        RfqInquiryFormBlock: "YÊU CẦU BÁO GIÁ VAN",
      },
    },
  },
  "laser-photonics": {
    en: {
      categoriesHeading: "Laser, Optics & Photonics Categories",
      showcaseHeading: "Optical Systems & Photonics Portfolio",
      comparisonHeading: "Optical & Laser Performance Comparison",
      inquiryHeading: "Request an Optical & Laser Engineering Quote",
      inquirySubheading:
        "Share your wavelength, working distance or power band, optical/processing spec, and target volume.",
      formReqLabel: "Optical, Wavelength & Application Specifications",
      formReqHint:
        "Include wavelength or laser power (kW), working distance/field of view, interface/material, and target quantity.",
      formSubmitLabel: "Request Optical Evaluation & Quote",
      filterPlaceholder: "Search by model, wavelength, magnification, or power (kW)...",
      checklistTitle: "Optical & laser specification checklist",
      checklistItems: [
        "Target optical/laser model, wavelength band, or power range",
        "Working distance, field of view, or material thickness & bed size",
        "Sensor/interface mount, sample evaluation & delivery schedule",
      ],
      eyebrows: {
        CategoryMatrixBlock: "OPTICS & LASER SYSTEMS",
        ProductShowcaseGridBlock: "PHOTONICS LINEUP",
        ComparisonMatrixBlock: "OPTICAL BENCHMARK",
        FactoryProofGalleryBlock: "CLEANROOM METROLOGY & ASSEMBLY",
        RfqInquiryFormBlock: "OPTICAL ENGINEERING RFQ",
      },
    },
    zh: {
      categoriesHeading: "光电、光学与激光系统系列",
      showcaseHeading: "核心光学组件与激光装备矩阵",
      comparisonHeading: "光学与激光性能参数对比",
      inquiryHeading: "提交光学与激光应用参数 · 获取选型报价",
      inquirySubheading: "请提供工作波段、工作距离/幅面或功率段要求、接口规格及预计采购量。",
      formReqLabel: "光学波段、工艺参数与选型要求",
      formReqHint: "请注明波长或功率段、工作距离/视野、接口/材质及预计批量。",
      formSubmitLabel: "提交光学评估与报价需求",
      filterPlaceholder: "按型号、波段、倍率或功率（kW）筛选...",
      checklistTitle: "光学与激光选型建议提供",
      checklistItems: [
        "意向型号、工作波段或目标功率段",
        "工作距离/视野范围，或板材材质与加工幅面",
        "相机接口/安装方式、打样评估与交付周期",
      ],
      eyebrows: {
        CategoryMatrixBlock: "光电与光学系列",
        ProductShowcaseGridBlock: "光学与激光产品库",
        ComparisonMatrixBlock: "光学参数对照",
        FactoryProofGalleryBlock: "光学检测与洁净装调",
        RfqInquiryFormBlock: "光学工程询盘",
      },
    },
    vi: {
      categoriesHeading: "Danh mục hệ thống quang học & laser",
      showcaseHeading: "Danh mục quang học & thiết bị laser",
      comparisonHeading: "So sánh thông số quang học & laser",
      inquiryHeading: "Yêu cầu tư vấn kỹ thuật quang học & laser",
      inquirySubheading:
        "Chia sẻ bước sóng, khoảng cách làm việc hoặc dải công suất, thông số ứng dụng và số lượng dự kiến.",
      formReqLabel: "Bước sóng, thông số quang học & yêu cầu ứng dụng",
      formReqHint:
        "Ghi rõ bước sóng hoặc công suất (kW), khoảng cách làm việc/trường nhìn và số lượng mục tiêu.",
      formSubmitLabel: "Gửi yêu cầu đánh giá & báo giá",
      filterPlaceholder: "Tìm theo model, bước sóng, độ phóng đại hoặc công suất...",
      checklistTitle: "Thông tin chọn thiết bị quang học & laser",
      checklistItems: [
        "Model quan tâm, dải bước sóng hoặc công suất mục tiêu",
        "Khoảng cách làm việc, trường nhìn hoặc vật liệu & khổ gia công",
        "Chuẩn ngàm/kết nối, yêu cầu mẫu thử và tiến độ giao hàng",
      ],
      eyebrows: {
        CategoryMatrixBlock: "QUANG HỌC & LASER",
        ProductShowcaseGridBlock: "DANH MỤC QUANG ĐIỆN TỬ",
        ComparisonMatrixBlock: "SO SÁNH THÔNG SỐ QUANG HỌC",
        FactoryProofGalleryBlock: "ĐO LƯỜNG & LẮP RÁP QUANG HỌC",
        RfqInquiryFormBlock: "BÁO GIÁ KỸ THUẬT QUANG HỌC",
      },
    },
  },
  "cnc-machining": {
    en: {
      categoriesHeading: "Precision CNC Machining & Equipment Categories",
      showcaseHeading: "Precision Machined Parts & CNC Portfolio",
      comparisonHeading: "Tolerance, Envelope & Machining Comparison",
      inquiryHeading: "Request a CNC Machining DFM Review & Quote",
      inquirySubheading:
        "Share your STEP/2D drawings, alloy grade, tightest tolerance (mm), and batch quantity.",
      formReqLabel: "Alloy Grade, Tolerance & Machining Requirements",
      formReqHint:
        "Include material grade, max envelope (mm), GD&T tolerance, surface finish (Ra), and batch size.",
      formSubmitLabel: "Submit CNC DFM & RFQ",
      filterPlaceholder: "Search by part number, alloy, axis count, or tolerance...",
      checklistTitle: "CNC machining & DFM quote checklist",
      checklistItems: [
        "2D/3D STEP drawings, alloy grade & target part/machine model",
        "Critical GD&T tolerances (mm), surface roughness (Ra) & NDT standard",
        "First-article (FAI) quantity, recurring batch volume & lead time",
      ],
      eyebrows: {
        CategoryMatrixBlock: "MACHINING CAPABILITIES",
        ProductShowcaseGridBlock: "5-AXIS PRECISION HARDWARE",
        ComparisonMatrixBlock: "TOLERANCE & ENVELOPE MATRIX",
        FactoryProofGalleryBlock: "CMM METROLOGY & 5-AXIS FLOOR",
        RfqInquiryFormBlock: "CNC DFM & QUOTE",
      },
    },
    zh: {
      categoriesHeading: "精密数控加工与核心结构件系列",
      showcaseHeading: "五轴精密加工与数控装备矩阵",
      comparisonHeading: "公差精度、尺寸包络与加工参数对比",
      inquiryHeading: "提交图纸与公差 · 获取数控加工 DFM 与报价",
      inquirySubheading: "请提供材料牌号、最大外形尺寸、关键形位公差及首件/批量需求。",
      formReqLabel: "材质牌号、公差精度与加工技术要求",
      formReqHint: "请注明合金牌号、尺寸包络（mm）、公差/粗糙度及首件与批量。",
      formSubmitLabel: "提交数控加工 DFM 询盘",
      filterPlaceholder: "按型号、合金牌号、轴数或公差筛选...",
      checklistTitle: "数控加工与 DFM 报价建议提供",
      checklistItems: [
        "2D/3D 图纸、合金牌号或目标机型型号",
        "关键形位公差（mm）、表面粗糙度（Ra）与无损检测要求",
        "首件（FAI）数量、月度/年度批量与期望交期",
      ],
      eyebrows: {
        CategoryMatrixBlock: "五轴精密制造",
        ProductShowcaseGridBlock: "核心加工件与装备",
        ComparisonMatrixBlock: "公差与包络对比",
        FactoryProofGalleryBlock: "三坐标计量与加工车间",
        RfqInquiryFormBlock: "图纸 DFM 询盘",
      },
    },
    vi: {
      categoriesHeading: "Danh mục gia công CNC chính xác",
      showcaseHeading: "Chi tiết gia công CNC & thiết bị tiêu biểu",
      comparisonHeading: "So sánh dung sai & kích thước gia công",
      inquiryHeading: "Gửi bản vẽ DFM & nhận báo giá gia công CNC",
      inquirySubheading:
        "Chia sẻ bản vẽ STEP/2D, mác hợp kim, dung sai chặt nhất (mm) và sản lượng đặt hàng.",
      formReqLabel: "Vật liệu hợp kim, dung sai & yêu cầu gia công",
      formReqHint: "Ghi rõ mác vật liệu, kích thước tối đa (mm), dung sai GD&T và số lượng lô hàng.",
      formSubmitLabel: "Gửi yêu cầu DFM & báo giá CNC",
      filterPlaceholder: "Tìm theo mã chi tiết, hợp kim, số trục hoặc dung sai...",
      checklistTitle: "Thông tin báo giá & DFM gia công CNC",
      checklistItems: [
        "Bản vẽ 2D/3D STEP, mác hợp kim hoặc model máy quan tâm",
        "Dung sai GD&T (mm), độ nhám bề mặt (Ra) và tiêu chuẩn kiểm tra",
        "Số lượng mẫu đầu tiên (FAI), sản lượng định kỳ và tiến độ giao hàng",
      ],
      eyebrows: {
        CategoryMatrixBlock: "GIA CÔNG CNC 5 TRỤC",
        ProductShowcaseGridBlock: "CHI TIẾT CHÍNH XÁC CAO",
        ComparisonMatrixBlock: "MA TRẬN DUNG SAI & KÍCH THƯỚC",
        FactoryProofGalleryBlock: "ĐO CMM & XƯỞNG GIA CÔNG",
        RfqInquiryFormBlock: "YÊU CẦU BÁO GIÁ DFM CNC",
      },
    },
  },
  "new-energy-bess": {
    en: {
      products: "BESS Systems",
      categoriesHeading: "Energy Storage & Grid-Forming Categories",
      showcaseHeading: "Liquid-Cooled BESS & Power Conversion Portfolio",
      comparisonHeading: "BESS Capacity, Voltage & Efficiency Comparison",
      inquiryHeading: "Request a BESS Sizing Proposal & Grid-Connection Quote",
      inquirySubheading:
        "Share your target MWh/kWh capacity, AC grid voltage/frequency, C-rate, and project location.",
      formReqLabel: "Project Capacity (MWh/kWh), Grid Voltage & C-Rate",
      formReqHint:
        "Include total energy (kWh/MWh), power rating (kW/MW), AC grid standard (UL/IEC), and COD target.",
      formSubmitLabel: "Request BESS Engineering Quote",
      filterPlaceholder: "Search by BESS model, MWh/kWh capacity, or PCS rating...",
      checklistTitle: "Energy storage project sizing checklist",
      checklistItems: [
        "Target energy capacity (kWh/MWh), power rating (kW/MW) & C-rate",
        "Grid voltage/frequency, interconnection code (UL 9540 / IEC) & site climate",
        "Use case (peak shaving, PV+BESS, microgrid) & target delivery schedule",
      ],
      eyebrows: {
        CategoryMatrixBlock: "STORAGE ARCHITECTURE",
        ProductShowcaseGridBlock: "UTILITY & C&I BESS LINEUP",
        ComparisonMatrixBlock: "ENERGY & EFFICIENCY MATRIX",
        FactoryProofGalleryBlock: "PACK INTEGRATION & UL TESTING",
        RfqInquiryFormBlock: "BESS PROJECT SIZING",
      },
    },
    zh: {
      products: "储能系统",
      categoriesHeading: "液冷储能与变流升压产品系列",
      showcaseHeading: "核心储能集装箱、工商业柜与 PCS 矩阵",
      comparisonHeading: "储能容量、电压平台与效率参数对比",
      inquiryHeading: "提交储能容量与并网工况 · 获取方案与报价",
      inquirySubheading: "请提供装机容量（MWh/kWh）、并网电压频率、充放倍率及项目所在地区。",
      formReqLabel: "装机容量、并网制式与充放电工况要求",
      formReqHint: "请注明储能容量（kWh/MWh）、功率（kW/MW）、并网认证（UL/IEC）及交付节点。",
      formSubmitLabel: "提交储能工程方案询盘",
      filterPlaceholder: "按储能机型、容量（kWh/MWh）或 PCS 功率筛选...",
      checklistTitle: "储能项目选型建议提供",
      checklistItems: [
        "项目容量（kWh/MWh）、额定功率（kW/MW）与充放电倍率（C-rate）",
        "并网电压/频率、目标市场认证（UL 9540A / IEC）及环境温度",
        "应用场景（削峰填谷/风光配储/微网）与预计并网交付时间",
      ],
      eyebrows: {
        CategoryMatrixBlock: "储能系统架构",
        ProductShowcaseGridBlock: "液冷储能与变流矩阵",
        ComparisonMatrixBlock: "容量与效率对照",
        FactoryProofGalleryBlock: "集成产线与并网测试",
        RfqInquiryFormBlock: "储能项目选型询盘",
      },
    },
    vi: {
      products: "Hệ thống BESS",
      categoriesHeading: "Danh mục hệ thống lưu trữ năng lượng BESS",
      showcaseHeading: "Hệ thống BESS làm mát bằng chất lỏng & PCS",
      comparisonHeading: "So sánh dung lượng, điện áp & hiệu suất BESS",
      inquiryHeading: "Yêu cầu thiết kế cấu hình & báo giá hệ thống BESS",
      inquirySubheading:
        "Chia sẻ dung lượng MWh/kWh, điện áp lưới AC, hệ số C-rate và vị trí dự án.",
      formReqLabel: "Dung lượng (MWh/kWh), điện áp lưới & hệ số C-rate",
      formReqHint:
        "Nêu rõ dung lượng (kWh/MWh), công suất (kW/MW), tiêu chuẩn hòa lưới (UL/IEC) và tiến độ.",
      formSubmitLabel: "Gửi yêu cầu báo giá kỹ thuật BESS",
      filterPlaceholder: "Tìm theo model BESS, dung lượng kWh/MWh hoặc công suất PCS...",
      checklistTitle: "Thông tin cấu hình dự án lưu trữ năng lượng",
      checklistItems: [
        "Dung lượng mục tiêu (kWh/MWh), công suất (kW/MW) và hệ số C-rate",
        "Điện áp/tần số lưới, tiêu chuẩn chứng nhận (UL 9540 / IEC) và khí hậu",
        "Ứng dụng (cắt đỉnh, điện mặt trời+BESS, lưới vi mô) và tiến độ giao hàng",
      ],
      eyebrows: {
        CategoryMatrixBlock: "KIẾN TRÚC LƯU TRỮ ĐIỆN",
        ProductShowcaseGridBlock: "HỆ THỐNG BESS & PCS",
        ComparisonMatrixBlock: "SO SÁNH DUNG LƯỢNG & HIỆU SUẤT",
        FactoryProofGalleryBlock: "TÍCH HỢP PACK & KIỂM ĐỊNH UL",
        RfqInquiryFormBlock: "BÁO GIÁ DỰ ÁN BESS",
      },
    },
  },
  "medical-clean": {
    en: {
      products: "Medical Products",
      categoriesHeading: "Cleanroom Medical & IVD Product Categories",
      showcaseHeading: "ISO Class 5 Sterile Consumables & IVD Portfolio",
      comparisonHeading: "Medical Consumables & Sterile Specification Matrix",
      inquiryHeading: "Request Medical Device Samples & Compliance Dossier",
      inquirySubheading:
        "Share target product models, regulatory market (FDA/CE MDR), sterilization standard, and annual supply plan.",
      formReqLabel: "Target Models, Sterilization & Regulatory Requirements",
      formReqHint:
        "Include device/consumable SKU, cleanroom class, EtO/Gamma sterilization, biocompatibility & annual volume.",
      formSubmitLabel: "Request Medical Sample & Dossier",
      filterPlaceholder: "Search by medical SKU, sterile class, or ISO standard...",
      checklistTitle: "Medical & clean-supply inquiry checklist",
      checklistItems: [
        "Target device / IVD consumable model & dimensional specification",
        "Regulatory market (FDA 510(k) / CE MDR), ISO 13485 & sterilization standard",
        "Sample evaluation quantity, packaging & annual supply forecast",
      ],
      eyebrows: {
        CategoryMatrixBlock: "CLINICAL & IVD PLATFORMS",
        ProductShowcaseGridBlock: "STERILE CONSUMABLES CATALOG",
        ComparisonMatrixBlock: "REGULATORY & DIMENSIONAL MATRIX",
        FactoryProofGalleryBlock: "ISO CLASS 5 CLEANROOM & QA",
        RfqInquiryFormBlock: "COMPLIANCE & SAMPLE REQUEST",
      },
    },
    zh: {
      products: "医疗耗材",
      categoriesHeading: "洁净室医用耗材与 IVD 产品系列",
      showcaseHeading: "无菌医疗耗材与体外诊断组件矩阵",
      comparisonHeading: "医用耗材规格与无菌等级参数对比",
      inquiryHeading: "申请医疗洁净样品评估与合规技术档案",
      inquirySubheading: "请说明目标器械/耗材型号、注册市场法规（FDA/CE MDR）、灭菌标准及采购计划。",
      formReqLabel: "目标型号、灭菌方式与法规合规要求",
      formReqHint: "请注明耗材型号、洁净等级、环氧乙烷/伽马灭菌、生物相容性及年需求量。",
      formSubmitLabel: "申请医疗样品与合规档案",
      filterPlaceholder: "按医用型号、无菌等级或执行标准筛选...",
      checklistTitle: "医疗与洁净耗材询盘建议提供",
      checklistItems: [
        "意向器械或 IVD 洁净耗材型号与尺寸规格要求",
        "目标注册市场（FDA / CE MDR）、ISO 13485 与灭菌/包装标准",
        "评估样品数量及年度采购供应计划",
      ],
      eyebrows: {
        CategoryMatrixBlock: "医疗与体外诊断",
        ProductShowcaseGridBlock: "无菌耗材与微流控",
        ComparisonMatrixBlock: "无菌与规格对照",
        FactoryProofGalleryBlock: "ISO 5 级洁净厂房",
        RfqInquiryFormBlock: "医疗合规与试样申请",
      },
    },
    vi: {
      products: "Vật tư y tế",
      categoriesHeading: "Danh mục vật tư y tế phòng sạch & IVD",
      showcaseHeading: "Vật tư vô trùng & linh kiện chẩn đoán IVD",
      comparisonHeading: "So sánh quy cách & tiêu chuẩn vô trùng",
      inquiryHeading: "Yêu cầu mẫu thiết bị y tế & hồ sơ tuân thủ",
      inquirySubheading:
        "Chia sẻ model quan tâm, thị trường lưu hành (FDA/CE MDR), tiêu chuẩn tiệt trùng và dự báo cung ứng.",
      formReqLabel: "Model mục tiêu, tiêu chuẩn tiệt trùng & quy định lưu hành",
      formReqHint:
        "Nêu rõ mã vật tư, cấp phòng sạch, phương pháp tiệt trùng EtO/Gamma và sản lượng năm.",
      formSubmitLabel: "Đăng ký mẫu y tế & hồ sơ tuân thủ",
      filterPlaceholder: "Tìm theo mã vật tư y tế, cấp vô trùng hoặc tiêu chuẩn ISO...",
      checklistTitle: "Thông tin hỏi giá thiết bị & vật tư y tế",
      checklistItems: [
        "Model thiết bị / vật tư IVD và quy cách kích thước yêu cầu",
        "Thị trường lưu hành (FDA / CE MDR), ISO 13485 và chuẩn tiệt trùng",
        "Số lượng mẫu đánh giá và kế hoạch cung ứng hàng năm",
      ],
      eyebrows: {
        CategoryMatrixBlock: "Y TẾ & CHẨN ĐOÁN IVD",
        ProductShowcaseGridBlock: "VẬT TƯ PHÒNG SẠCH VÔ TRÙNG",
        ComparisonMatrixBlock: "BẢNG QUY CÁCH VÔ TRÙNG",
        FactoryProofGalleryBlock: "PHÒNG SẠCH ISO 5 & QA",
        RfqInquiryFormBlock: "ĐĂNG KÝ MẪU & HỒ SƠ Y TẾ",
      },
    },
  },
  "filtration-hvac": {
    en: {
      products: "Filtration & HVAC",
      categoriesHeading: "Cleanroom Filtration & HVAC System Categories",
      showcaseHeading: "HEPA Filters, Heat Recovery & Cleanroom Air Portfolio",
      comparisonHeading: "Airflow, Efficiency & Pressure-Drop Matrix",
      inquiryHeading: "Request Filtration & HVAC Technical Selection Quote",
      inquirySubheading:
        "Share your target filter class (H14/F9), dimensions (W×H×D), airflow (m³/h), and pressure-drop limits.",
      formReqLabel: "Filter Class, Dimensions (mm) & Rated Airflow",
      formReqHint:
        "Include EN 1822 / ISO 16890 grade, W×H×D dimensions (mm), airflow (m³/h), and project volume.",
      formSubmitLabel: "Request Filtration & HVAC Quote",
      filterPlaceholder: "Search by filter SKU, EN 1822 class, dimensions, or airflow...",
      checklistTitle: "Filtration & HVAC sizing checklist",
      checklistItems: [
        "Filter efficiency class (EN 1822 H14 / ISO 16890 ePM1) or heat-recovery target",
        "Dimensions (W×H×D mm), gasket/gel seal type & frame material",
        "Rated airflow (m³/h), initial pressure-drop limit & batch volume",
      ],
      eyebrows: {
        CategoryMatrixBlock: "CLEAN AIR & HEAT RECOVERY",
        ProductShowcaseGridBlock: "HEPA & HVAC PORTFOLIO",
        ComparisonMatrixBlock: "AIRFLOW & EFFICIENCY MATRIX",
        FactoryProofGalleryBlock: "EN 1822 SCAN LAB & PRODUCTION",
        RfqInquiryFormBlock: "FILTRATION & HVAC RFQ",
      },
    },
    zh: {
      products: "过滤与暖通",
      categoriesHeading: "洁净室高效过滤与暖通热回收系列",
      showcaseHeading: "HEPA 过滤器、换热芯体与 FFU 产品矩阵",
      comparisonHeading: "过滤效率、风量与初阻力参数对比",
      inquiryHeading: "提交风量与过滤等级 · 获取暖通净化选型报价",
      inquirySubheading: "请提供过滤等级（H14/F9）、外形尺寸（W×H×D）、额定风量（m³/h）及项目批量。",
      formReqLabel: "过滤等级、外形尺寸（mm）与风量阻力要求",
      formReqHint: "请注明 EN 1822 / ISO 16890 等级、外形尺寸（mm）、额定风量及预计批量。",
      formSubmitLabel: "提交过滤与暖通选型询盘",
      filterPlaceholder: "按过滤器型号、过滤等级、尺寸（mm）或风量筛选...",
      checklistTitle: "洁净过滤与暖通选型建议提供",
      checklistItems: [
        "过滤效率等级（EN 1822 H14 / F9）或热回收效率要求",
        "外形尺寸（W×H×D mm）、密封形式（液槽/垫片）与框架材质",
        "额定风量（m³/h）、初阻力上限及预计采购批量",
      ],
      eyebrows: {
        CategoryMatrixBlock: "洁净过滤与热回收",
        ProductShowcaseGridBlock: "HEPA 与暖通产品库",
        ComparisonMatrixBlock: "风量阻力对照",
        FactoryProofGalleryBlock: "EN 1822 检漏实验室",
        RfqInquiryFormBlock: "过滤暖通选型询盘",
      },
    },
    vi: {
      products: "Lọc khí & HVAC",
      categoriesHeading: "Danh mục lọc HEPA phòng sạch & thiết bị HVAC",
      showcaseHeading: "Bộ lọc HEPA, lõi thu hồi nhiệt & FFU tiêu biểu",
      comparisonHeading: "So sánh hiệu suất lọc, lưu lượng & tổn thất áp suất",
      inquiryHeading: "Yêu cầu chọn cấu hình lọc khí & báo giá HVAC",
      inquirySubheading:
        "Gửi cấp lọc mục tiêu (H14/F9), kích thước (W×H×D), lưu lượng gió (m³/h) và số lượng dự án.",
      formReqLabel: "Cấp lọc, kích thước (mm) & lưu lượng gió định mức",
      formReqHint:
        "Nêu rõ cấp EN 1822 / ISO 16890, kích thước W×H×D (mm), lưu lượng (m³/h) và số lượng.",
      formSubmitLabel: "Gửi yêu cầu chọn cấu hình & báo giá",
      filterPlaceholder: "Tìm theo mã bộ lọc, cấp EN 1822, kích thước hoặc lưu lượng...",
      checklistTitle: "Thông tin chọn bộ lọc & thiết bị HVAC",
      checklistItems: [
        "Cấp hiệu suất lọc (EN 1822 H14 / ISO 16890) hoặc mục tiêu thu hồi nhiệt",
        "Kích thước (W×H×D mm), kiểu làm kín rãnh gel/gioăng và vật liệu khung",
        "Lưu lượng gió định mức (m³/h), tổn thất áp suất đầu và số lượng lô hàng",
      ],
      eyebrows: {
        CategoryMatrixBlock: "LỌC KHÍ & THU HỒI NHIỆT",
        ProductShowcaseGridBlock: "DANH MỤC HEPA & HVAC",
        ComparisonMatrixBlock: "LƯU LƯỢNG & HIỆU SUẤT LỌC",
        FactoryProofGalleryBlock: "PHÒNG THỬ NGHIỆM EN 1822",
        RfqInquiryFormBlock: "BÁO GIÁ LỌC KHÍ & HVAC",
      },
    },
  },
  "electronics-oem": {
    en: {
      categoriesHeading: "PCBA & Electronics Manufacturing Categories",
      showcaseHeading: "Automotive, RF & High-Reliability PCBA Portfolio",
      comparisonHeading: "Layer Stackup, Impedance & Board Specification Matrix",
      inquiryHeading: "Request a PCBA & Electronics Engineering Quote",
      inquirySubheading: "Send your BOM, Gerber files, electrical ratings, and prototype-to-production schedule.",
      formReqLabel: "BOM, Gerber Stackup & Assembly Requirements",
      formReqHint: "Include layer count, copper weight, BGA pitch, IPC Class 2/3, conformal coating & batch volume.",
      formSubmitLabel: "Submit BOM & PCBA RFQ",
      filterPlaceholder: "Search by part number, layer count, impedance, or copper weight...",
      checklistTitle: "Electronics & PCBA sourcing checklist",
      checklistItems: [
        "Part number, BOM / Gerber files & PCB stackup drawing",
        "Impedance, heavy-copper, IPC-A-610 Class 3 & ICT/AOI test specs",
        "Prototype lead time & target mass-production volume",
      ],
      eyebrows: {
        CategoryMatrixBlock: "EMS & PCBA PLATFORMS",
        ProductShowcaseGridBlock: "HIGH-RELIABILITY ASSEMBLIES",
        ComparisonMatrixBlock: "STACKUP & ELECTRICAL MATRIX",
        FactoryProofGalleryBlock: "SMT LINES & X-RAY INSPECTION",
        RfqInquiryFormBlock: "BOM & GERBER RFQ",
      },
    },
    zh: {
      categoriesHeading: "PCBA 与电子制造服务系列",
      showcaseHeading: "车规级、射频高频与厚铜 PCBA 矩阵",
      comparisonHeading: "层数叠构、阻抗与电气参数对比",
      inquiryHeading: "提交 BOM / 图纸 · 获取电子制造与 PCBA 报价",
      inquirySubheading: "请提供 BOM 清单、Gerber 文件、安规测试要求及打样/量产批量。",
      formReqLabel: "BOM 清单、叠层阻抗与贴片测试要求",
      formReqHint: "请注明层数、铜厚、最小 BGA 间距、IPC 三级要求及打样/量产数量。",
      formSubmitLabel: "提交 BOM 与 PCBA 询盘",
      filterPlaceholder: "按料号、层数、阻抗或板厚规格筛选...",
      checklistTitle: "电子元器件 / PCBA 询价建议提供",
      checklistItems: [
        "目标料号、BOM/Gerber 文件或叠层结构图纸",
        "特性阻抗、厚铜/高频板材、IPC-A-610 三级与 AOI/X-Ray 检测要求",
        "打样套数及后续量产预计批量",
      ],
      eyebrows: {
        CategoryMatrixBlock: "电子制造与 PCBA",
        ProductShowcaseGridBlock: "高可靠板卡矩阵",
        ComparisonMatrixBlock: "叠层与阻抗参数",
        FactoryProofGalleryBlock: "SMT 产线与检测中心",
        RfqInquiryFormBlock: "BOM 与图纸报价",
      },
    },
    vi: {
      categoriesHeading: "Danh mục sản xuất PCBA & điện tử EMS",
      showcaseHeading: "Bo mạch PCBA ô tô, RF & độ tin cậy cao",
      comparisonHeading: "So sánh số lớp mạch, trở kháng & thông số điện",
      inquiryHeading: "Gửi BOM / bản vẽ & nhận báo giá PCBA điện tử",
      inquirySubheading: "Chia sẻ tệp BOM, Gerber, thông số điện và tiến độ mẫu/sản xuất hàng loạt.",
      formReqLabel: "Tệp BOM, cấu trúc lớp & yêu cầu lắp ráp SMT",
      formReqHint: "Ghi rõ số lớp mạch, độ dày đồng, bước chân BGA, chuẩn IPC Class 3 và sản lượng.",
      formSubmitLabel: "Gửi BOM & yêu cầu báo giá PCBA",
      filterPlaceholder: "Tìm theo mã linh kiện, số lớp mạch hoặc trở kháng...",
      checklistTitle: "Thông tin báo giá linh kiện điện tử / PCBA",
      checklistItems: [
        "Mã linh kiện, tệp BOM / Gerber và bản vẽ cấu trúc lớp",
        "Trở kháng, đồng dày, chuẩn IPC-A-610 Class 3 và kiểm thử AOI/X-Ray",
        "Số lượng mẫu thử và sản lượng sản xuất hàng loạt",
      ],
      eyebrows: {
        CategoryMatrixBlock: "SẢN XUẤT PCBA & EMS",
        ProductShowcaseGridBlock: "BO MẠCH ĐỘ TIN CẬY CAO",
        ComparisonMatrixBlock: "SO SÁNH CẤU TRÚC LỚP",
        FactoryProofGalleryBlock: "DÂY CHUYỀN SMT & X-RAY",
        RfqInquiryFormBlock: "BÁO GIÁ BOM & GERBER",
      },
    },
  },
  "packaging-oem": {
    en: {
      products: "Packaging",
      categoriesHeading: "Luxury Rigid Box & Sustainable Packaging Categories",
      showcaseHeading: "Custom Presentation Boxes & Molded-Pulp Portfolio",
      comparisonHeading: "Box Structure, Board Caliper & MOQ Comparison",
      inquiryHeading: "Request Custom Packaging Dielines, Samples & Quote",
      inquirySubheading:
        "Share your box dimensions (L×W×H), board caliper/pulp insert style, finishing craft, and target MOQ.",
      formReqLabel: "Box Dimensions, Structural Style & Finishing Requirements",
      formReqHint:
        "Include L×W×H (mm), rigid board or molded-pulp insert spec, foil/emboss finish, FSC preference, and MOQ.",
      formSubmitLabel: "Request Structural Sample & Quote",
      filterPlaceholder: "Search by box style, SKU, caliper (mm), or MOQ...",
      checklistTitle: "Custom packaging & sample checklist",
      checklistItems: [
        "Box structure (magnetic, shoulder, collapsible) & L×W×H dimensions (mm)",
        "Board caliper, molded-pulp insert tolerance & FSC/sustainability requirement",
        "Surface finishing (hot foil, embossing, lamination), sample count & order MOQ",
      ],
      eyebrows: {
        CategoryMatrixBlock: "STRUCTURAL PACKAGING",
        ProductShowcaseGridBlock: "RIGID BOX & PULP PORTFOLIO",
        ComparisonMatrixBlock: "STRUCTURE & MOQ MATRIX",
        FactoryProofGalleryBlock: "FSC CRAFT ATELIER & TOOLING",
        RfqInquiryFormBlock: "PACKAGING SAMPLE & DIELINE",
      },
    },
    zh: {
      products: "包装系列",
      categoriesHeading: "精装硬质礼盒与环保纸塑包装系列",
      showcaseHeading: "定制礼盒结构与干压纸塑内托矩阵",
      comparisonHeading: "盒型结构、纸板厚度与起订量对比",
      inquiryHeading: "申请包装结构打样、刀版与 OEM 报价",
      inquirySubheading: "请提供盒型尺寸（长×宽×高）、纸板克重/纸塑内托要求、表面工艺及预计起订量。",
      formReqLabel: "盒型尺寸、内托结构与印刷烫金工艺要求",
      formReqHint: "请注明长×宽×高（mm）、灰板厚度或纸塑内托要求、烫金/压纹工艺及预计数量。",
      formSubmitLabel: "申请包装白样与定制报价",
      filterPlaceholder: "按盒型、型号、板厚（mm）或起订量筛选...",
      checklistTitle: "定制包装与打样建议提供",
      checklistItems: [
        "目标盒型（磁吸盒/天地盒/折叠盒）与外形尺寸（mm）",
        "灰板厚度、纸塑内托公差及 FSC 可持续认证需求",
        "表面工艺（烫金/击凸/覆膜）、打样数量与大货预计批量",
      ],
      eyebrows: {
        CategoryMatrixBlock: "奢品包装结构",
        ProductShowcaseGridBlock: "精装盒与纸塑内托",
        ComparisonMatrixBlock: "板厚与起订量对比",
        FactoryProofGalleryBlock: "FSC 环保工坊与制版",
        RfqInquiryFormBlock: "结构打样与报价",
      },
    },
    vi: {
      products: "Bao bì",
      categoriesHeading: "Danh mục hộp cứng cao cấp & khay bột giấy",
      showcaseHeading: "Hộp quà tặng tùy chỉnh & khay định hình sinh thái",
      comparisonHeading: "So sánh kết cấu hộp, định lượng giấy & MOQ",
      inquiryHeading: "Yêu cầu khuôn bế, mẫu hộp & báo giá bao bì OEM",
      inquirySubheading:
        "Chia sẻ kích thước hộp (D×R×C), độ dày bìa/khay bột giấy, kỹ thuật ép kim và số lượng MOQ.",
      formReqLabel: "Kích thước hộp, kết cấu & yêu cầu hoàn thiện bề mặt",
      formReqHint:
        "Ghi rõ D×R×C (mm), kết cấu hộp/khay bột giấy, ép kim/dập nổi, tiêu chuẩn FSC và MOQ.",
      formSubmitLabel: "Đăng ký mẫu kết cấu & báo giá",
      filterPlaceholder: "Tìm theo kiểu hộp, mã SKU, độ dày (mm) hoặc MOQ...",
      checklistTitle: "Thông tin báo giá & làm mẫu bao bì",
      checklistItems: [
        "Kiểu hộp (nam châm, hộp âm dương, hộp gấp) và kích thước D×R×C (mm)",
        "Độ dày bìa cứng, khay bột giấy ép khô và yêu cầu chứng nhận FSC",
        "Hoàn thiện bề mặt (ép kim, dập nổi, cán màng), mẫu thử và số lượng đặt hàng",
      ],
      eyebrows: {
        CategoryMatrixBlock: "KẾT CẤU BAO BÌ CAO CẤP",
        ProductShowcaseGridBlock: "HỘP CỨNG & KHAY BỘT GIẤY",
        ComparisonMatrixBlock: "SO SÁNH ĐỘ DÀY & MOQ",
        FactoryProofGalleryBlock: "XƯỞNG BAO BÌ FSC & KHUÔN BẾ",
        RfqInquiryFormBlock: "YÊU CẦU MẪU & KHUÔN BẾ",
      },
    },
  },
  "architectural-materials": {
    en: {
      products: "Surfaces & Slabs",
      categoriesHeading: "Architectural Stone & Porcelain Slab Collections",
      showcaseHeading: "Large-Format Sintered Stone & Facade Surfaces",
      comparisonHeading: "Slab Format, Thickness & Mechanical Rating Matrix",
      inquiryHeading: "Request Architectural Sample Swatches & Project Quote",
      inquirySubheading:
        "Share your slab format (mm), thickness, surface finish, project area (m²), and destination port.",
      formReqLabel: "Slab Format, Finish & Project Area (m²)",
      formReqHint:
        "Include format (e.g. 3200×1600 mm), thickness (9/12/20 mm), matte/honed finish, slip rating, and total m².",
      formSubmitLabel: "Request Swatch Box & Project Quote",
      filterPlaceholder: "Search by collection, slab size (mm), thickness, or slip rating...",
      checklistTitle: "Architectural surface & project quote checklist",
      checklistItems: [
        "Target surface collection, slab format (mm) & thickness (mm)",
        "Application (facade, countertop, flooring), finish & slip/load rating",
        "Estimated project area (m²), sample swatch box needs & delivery port",
      ],
      eyebrows: {
        CategoryMatrixBlock: "ARCHITECTURAL COLLECTIONS",
        ProductShowcaseGridBlock: "SINTERED SLABS & PANELS",
        ComparisonMatrixBlock: "FORMAT & PERFORMANCE MATRIX",
        FactoryProofGalleryBlock: "KILN LINE & SLAB CALIBRATION",
        RfqInquiryFormBlock: "SWATCH & PROJECT RFQ",
      },
    },
    zh: {
      products: "岩板与瓷砖",
      categoriesHeading: "建筑岩板与大规格瓷砖系列",
      showcaseHeading: "工程岩板、幕墙大板与台面饰面矩阵",
      comparisonHeading: "岩板规格、厚度与物理性能对比",
      inquiryHeading: "申请建筑岩板样块盒与工程项目报价",
      inquirySubheading: "请提供板材规格（mm）、厚度、表面工艺、预计工程面积（m²）及目的港。",
      formReqLabel: "板材规格、表面工艺与项目工程量（m²）",
      formReqHint: "请注明规格（如 3200×1600 mm）、厚度（9/12/20 mm）、哑光/精抛工艺及总面积。",
      formSubmitLabel: "申请岩板样块与工程报价",
      filterPlaceholder: "按系列名称、规格尺寸（mm）、厚度或防滑等级筛选...",
      checklistTitle: "工程岩板选样与报价建议提供",
      checklistItems: [
        "意向纹理系列、大板规格（mm）与厚度要求",
        "应用场景（幕墙/台面/地面）、表面工艺与防滑/断裂模数要求",
        "预计项目面积（m²）、样块寄送需求及交付港口",
      ],
      eyebrows: {
        CategoryMatrixBlock: "建筑饰面系列",
        ProductShowcaseGridBlock: "大规格岩板与幕墙板",
        ComparisonMatrixBlock: "规格与力学性能",
        FactoryProofGalleryBlock: "辊道窑产线与品控",
        RfqInquiryFormBlock: "工程样块与报价",
      },
    },
    vi: {
      products: "Đá & Gạch kiến trúc",
      categoriesHeading: "Bộ sưu tập đá nung kết & gạch khổ lớn",
      showcaseHeading: "Tấm đá nung kết & bề mặt kiến trúc tiêu biểu",
      comparisonHeading: "So sánh khổ tấm, độ dày & thông số cơ lý",
      inquiryHeading: "Yêu cầu hộp mẫu đá & báo giá dự án kiến trúc",
      inquirySubheading:
        "Chia sẻ khổ tấm (mm), độ dày, bề mặt hoàn thiện, diện tích dự án (m²) và cảng giao hàng.",
      formReqLabel: "Khổ tấm, bề mặt hoàn thiện & khối lượng dự án (m²)",
      formReqHint:
        "Ghi rõ kích thước (vd 3200×1600 mm), độ dày (9/12/20 mm), độ chống trượt và tổng m².",
      formSubmitLabel: "Đăng ký hộp mẫu & báo giá dự án",
      filterPlaceholder: "Tìm theo bộ sưu tập, khổ tấm (mm), độ dày hoặc cấp chống trượt...",
      checklistTitle: "Thông tin yêu cầu mẫu & báo giá vật liệu",
      checklistItems: [
        "Bộ sưu tập bề mặt, khổ tấm (mm) và độ dày mong muốn",
        "Ứng dụng (mặt dựng, mặt bếp, lát sàn), hoàn thiện và cấp chống trượt",
        "Tổng diện tích dự án (m²), nhu cầu hộp mẫu và cảng nhận hàng",
      ],
      eyebrows: {
        CategoryMatrixBlock: "BỘ SƯU TẬP KIẾN TRÚC",
        ProductShowcaseGridBlock: "ĐÁ NUNG KẾT & TẤM KHỔ LỚN",
        ComparisonMatrixBlock: "SO SÁNH KHỔ TẤM & ĐỘ DÀY",
        FactoryProofGalleryBlock: "DÂY CHUYỀN NUNG & KIỂM ĐỊNH",
        RfqInquiryFormBlock: "YÊU CẦU MẪU & BÁO GIÁ DỰ ÁN",
      },
    },
  },
  "food-beverage-machinery": {
    en: {
      products: "Machinery",
      categoriesHeading: "Roasting & Beverage Processing Equipment Categories",
      showcaseHeading: "Commercial Coffee Roasters & Sanitary Processing Skids",
      comparisonHeading: "Batch Capacity, Throughput & Thermal Specification Matrix",
      inquiryHeading: "Request a Roastery & Beverage Line Engineering Quote",
      inquirySubheading:
        "Share your target batch size or hourly output (kg/h or L), utility power/gas type, and facility exhaust requirements.",
      formReqLabel: "Batch Capacity, Fuel/Power Utility & Line Scope",
      formReqHint:
        "Include batch size (kg or L), hourly throughput, gas/electric utility, afterburner/CIP needs, and voltage.",
      formSubmitLabel: "Request Equipment Layout & Quote",
      filterPlaceholder: "Search by roaster capacity (kg), skid volume (L), or model...",
      checklistTitle: "Roastery & beverage equipment sizing checklist",
      checklistItems: [
        "Target equipment model, batch capacity (kg / L) & hourly output target",
        "Gas type (NG/LPG) or electrical utility (voltage/Hz) & emission compliance",
        "Sanitary grade (AISI 316L / CIP), layout footprint & target commissioning date",
      ],
      eyebrows: {
        CategoryMatrixBlock: "ROASTING & EXTRACTION SYSTEMS",
        ProductShowcaseGridBlock: "COMMERCIAL MACHINERY LINEUP",
        ComparisonMatrixBlock: "CAPACITY & THERMAL BENCHMARK",
        FactoryProofGalleryBlock: "CAST-IRON FOUNDRY & SANITARY FAB",
        RfqInquiryFormBlock: "ROASTERY LINE ENGINEERING RFQ",
      },
    },
    zh: {
      products: "烘焙与饮品装备",
      categoriesHeading: "商用咖啡烘焙机与饮品加工装备系列",
      showcaseHeading: "核心滚筒烘焙机、尾气净化与冷萃机组",
      comparisonHeading: "单锅产能、热功率与工艺参数对比",
      inquiryHeading: "提交产能与能源配置 · 获取烘焙与产线报价",
      inquirySubheading: "请提供目标单锅/小时产能（kg/h 或 L）、燃气/电力制式及环保排放与厂房要求。",
      formReqLabel: "目标产能、能源制式与产线配置要求",
      formReqHint: "请注明单锅容量（kg/L）、小时产量、天然气/液化气或电压制式及尾气后燃需求。",
      formSubmitLabel: "提交设备选型与产线询盘",
      filterPlaceholder: "按烘焙容量（kg）、萃取容积（L）或型号筛选...",
      checklistTitle: "烘焙与饮品装备选型建议提供",
      checklistItems: [
        "意向设备型号、单批容量（kg / L）与期望小时产能",
        "能源配置（天然气/液化气/三相电制式）与环保排放要求",
        "食品级材质/CIP 清洗要求、厂房空间与期望投产周期",
      ],
      eyebrows: {
        CategoryMatrixBlock: "烘焙与萃取装备",
        ProductShowcaseGridBlock: "商用产线核心机型",
        ComparisonMatrixBlock: "产能与热工参数",
        FactoryProofGalleryBlock: "铸铁滚筒与卫生级制造",
        RfqInquiryFormBlock: "烘焙产线选型询盘",
      },
    },
    vi: {
      products: "Thiết bị rang & đồ uống",
      categoriesHeading: "Danh mục máy rang cà phê & dây chuyền đồ uống",
      showcaseHeading: "Máy rang thương mại, tháp xử lý khí & hệ chiết xuất",
      comparisonHeading: "So sánh công suất mẻ, lưu lượng & thông số nhiệt",
      inquiryHeading: "Yêu cầu cấu hình thiết bị & báo giá dây chuyền",
      inquirySubheading:
        "Chia sẻ công suất mẻ hoặc sản lượng giờ (kg/h hoặc L), nguồn gas/điện và yêu cầu xử lý khí thải.",
      formReqLabel: "Công suất mẻ, nguồn năng lượng & cấu hình dây chuyền",
      formReqHint:
        "Nêu rõ tải mẻ (kg/L), sản lượng giờ, loại gas/điện áp và nhu cầu bộ đốt khí thải/CIP.",
      formSubmitLabel: "Gửi yêu cầu báo giá thiết bị",
      filterPlaceholder: "Tìm theo công suất rang (kg), dung tích (L) hoặc model...",
      checklistTitle: "Thông tin chọn máy rang & dây chuyền đồ uống",
      checklistItems: [
        "Model thiết bị, tải trọng mẻ (kg / L) và sản lượng giờ mục tiêu",
        "Nguồn gas (NG/LPG) hoặc điện áp/tần số và tiêu chuẩn khí thải",
        "Yêu cầu chuẩn vệ sinh AISI 316L / CIP, mặt bằng và tiến độ lắp đặt",
      ],
      eyebrows: {
        CategoryMatrixBlock: "HỆ THỐNG RANG & CHIẾT XUẤT",
        ProductShowcaseGridBlock: "THIẾT BỊ THƯƠNG MẠI CHỦ LỰC",
        ComparisonMatrixBlock: "SO SÁNH CÔNG SUẤT & NHIỆT",
        FactoryProofGalleryBlock: "CHẾ TẠO TRỐNG GANG & INOX 316L",
        RfqInquiryFormBlock: "BÁO GIÁ DÂY CHUYỀN RANG XAY",
      },
    },
  },
  "activewear-odm": {
    en: {
      inquiryHeading: "Request Seamless Activewear Samples & ODM Quote",
      inquirySubheading:
        "Share target silhouettes, fabric GSM & stretch composition, size range, and color-way MOQ.",
      formSubmitLabel: "Request Activewear Sample & Quote",
      eyebrows: {
        CategoryMatrixBlock: "ACTIVEWEAR COLLECTIONS",
        ProductShowcaseGridBlock: "PERFORMANCE KNITWEAR STUDIO",
        ComparisonMatrixBlock: "GSM, STRETCH & MOQ MATRIX",
        FactoryProofGalleryBlock: "SEAMLESS KNITTING ATELIER",
        RfqInquiryFormBlock: "ODM SAMPLING & MOQ REQUEST",
      },
    },
    zh: {
      inquiryHeading: "申请运动针织样衣评估与 OEM/ODM 报价",
      inquirySubheading: "请告知意向运动款式、面料克重（GSM）与弹力成分、尺码区间及单色预计起订量。",
      formSubmitLabel: "提交运动成衣打样咨询",
      eyebrows: {
        CategoryMatrixBlock: "运动成衣系列",
        ProductShowcaseGridBlock: "无缝高弹针织款式",
        ComparisonMatrixBlock: "克重与起订量对比",
        FactoryProofGalleryBlock: "无缝针织成衣工坊",
        RfqInquiryFormBlock: "打样与贴牌咨询",
      },
    },
    vi: {
      inquiryHeading: "Yêu cầu mẫu đồ thể thao không đường may & báo giá ODM",
      inquirySubheading:
        "Chia sẻ phom dáng, định lượng vải (GSM), độ co giãn, bảng size và số lượng MOQ theo màu.",
      formSubmitLabel: "Gửi yêu cầu mẫu đồ thể thao & báo giá",
      eyebrows: {
        CategoryMatrixBlock: "BỘ SƯU TẬP ĐỒ THỂ THAO",
        ProductShowcaseGridBlock: "XƯỞNG DỆT KIM KHÔNG ĐƯỜNG MAY",
        ComparisonMatrixBlock: "SO SÁNH ĐỊNH LƯỢNG GSM & MOQ",
        FactoryProofGalleryBlock: "XƯỞNG DỆT & KIỂM ĐỊNH VẢI",
        RfqInquiryFormBlock: "ĐẶT MẪU & BÁO GIÁ ODM",
      },
    },
  },
};

/** 早期静态编译快照使用的旧子画像兼容文案（保持 4/4 编译快照零漂移）。 */
const LEGACY_SUB_VERTICAL_SNAPSHOT_PATCHES: Partial<
  Record<Exclude<IndustrySubVertical, "default">, Record<string, Partial<UiLabels>>>
> = {
  "laser-photonics": {
    en: {
      filterPlaceholder: "Search by laser model, power (kW), or bed size...",
      checklistTitle: "Laser application & sizing checklist",
      checklistItems: [
        "Target laser model or power range (kW)",
        "Sheet/tube material, max thickness (mm) & working bed size",
        "Automation, assist gas & target delivery schedule",
      ],
    },
    zh: {
      filterPlaceholder: "按激光机型、功率（kW）或加工幅面筛选...",
      checklistTitle: "激光选型与打样建议提供",
      checklistItems: [
        "意向激光机型或目标功率段（kW）",
        "板材/管材材质、最大切割厚度（mm）与加工幅面",
        "上下料自动化需求与期望交付周期",
      ],
    },
    vi: {
      filterPlaceholder: "Tìm theo model laser, công suất (kW) hoặc khổ cắt...",
      checklistTitle: "Thông tin chọn máy laser",
      checklistItems: [
        "Model quan tâm hoặc dải công suất laser (kW)",
        "Vật liệu tấm/ống, độ dày tối đa (mm) và khổ bàn cắt",
        "Yêu cầu tự động hóa nạp phôi và tiến độ giao hàng",
      ],
    },
  },
  "cnc-machining": {
    en: {
      filterPlaceholder: "Search by machine model, axis count, or accuracy...",
    },
    zh: {
      filterPlaceholder: "按设备型号、加工工位或定位精度筛选...",
    },
    vi: {
      filterPlaceholder: "Tìm theo model máy, số trạm hoặc độ chính xác...",
    },
  },
};

export const APPAREL_SIGNAL_RE =
  /运动鞋|跑鞋|飞织鞋|童鞋|服饰|服装|瑜伽|紧身衣|紧身裤|文胸|健身衣|健身裤|短裤|棒球裙|t恤|球衣|足球.*套装|棉衣|羽绒服|马甲|夹克|卫衣|牛仔裤|梭织|针织|吊挂生产|\b(?:apparel|garments?|footwear|sneakers?|jerseys?|sportswear|activewear|jackets?|textiles?)\b/i;
export const COMPONENTS_SIGNAL_RE =
  /过滤器|滤框|滤芯|有头框架|无头框架|注塑|开模|模具|洁净室|hvac|紧固件|轴承|连接器|密封件|电路板|pcba|\b(?:filter frames?|hepa|injection mould\w*|moulding|cassette frames?|activated carbon|fasteners?|bearings?|connectors?|gaskets?|pcba?s?)\b/i;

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

function countDistinctMatches(text: string, regex: RegExp): number {
  if (!text) return 0;
  const flags = regex.flags.includes("g") ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  const distinct = new Set<string>();
  for (const m of text.matchAll(re)) {
    const token = m[0].trim().toLowerCase();
    if (token) distinct.add(token);
  }
  return distinct.size;
}

/**
 * 跨主行业加权识别细分垂直领域（含显式 `dossier.subVertical` 优先与互斥负向惩罚）：
 * 消除按 4 大 industry 硬隔离导致的串味（如无菌 IVD 医疗误判滤框、礼盒/光学误判 PCBA）。
 */
export function detectDossierSubVertical(
  dossier: EnterpriseDossier,
  _industry: IndustryKind = detectDossierIndustry(dossier),
  explicitOverride?: string
): IndustrySubVertical {
  const explicit = normalizeSubVertical(explicitOverride ?? dossier.subVertical);
  if (explicit) return explicit;

  const primaryText = [
    ...Object.values(dossier.brandName),
    dossier.legalName,
    ...Object.values(dossier.valueProposition?.headline ?? {}),
    ...dossier.categories.flatMap((c) => Object.values(c.names)),
  ]
    .filter(Boolean)
    .join(" ");

  const secondaryText = [
    ...Object.values(dossier.valueProposition?.subheadline ?? {}),
    ...dossier.products.slice(0, 12).flatMap((p) => Object.values(p.names)),
  ]
    .filter(Boolean)
    .join(" ");

  const contextText = [
    ...Object.values(dossier.companyProfile?.summary ?? {}),
    ...dossier.trustSignals.certifications,
  ]
    .filter(Boolean)
    .join(" ");

  const appText = dossier.products
    .slice(0, 12)
    .flatMap((p) => p.applications)
    .filter(Boolean)
    .join(" ");

  let bestId: IndustrySubVertical = "default";
  let bestScore = 0;

  for (const rule of SUB_VERTICAL_RULES) {
    let score =
      countDistinctMatches(primaryText, rule.strong) * 6 +
      countDistinctMatches(secondaryText, rule.strong) * 2.5 +
      countDistinctMatches(contextText, rule.strong) * 2 +
      countDistinctMatches(appText, rule.strong) * 0.5;

    if (rule.support) {
      score +=
        countDistinctMatches(primaryText, rule.support) * 2 +
        countDistinctMatches(secondaryText, rule.support) * 1.2 +
        countDistinctMatches(contextText, rule.support) * 0.8;
    }

    if (rule.negativePrimary && rule.negativePenalty) {
      const negHits =
        countDistinctMatches(primaryText, rule.negativePrimary) +
        countDistinctMatches(secondaryText, rule.negativePrimary) * 0.5;
      if (negHits > 0) {
        score -= rule.negativePenalty * Math.min(negHits, 3);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestId = rule.id;
    }
  }

  return bestScore >= 3 ? bestId : "default";
}

export function getUi(locale: string, industry: IndustryKind = "industrial"): UiLabels {
  const base = UI_DICTIONARY[locale] ?? UI_DICTIONARY.en;
  if (industry === "industrial") return base;
  const patch =
    INDUSTRY_UI_OVERRIDES[industry]?.[locale] ??
    (locale !== "zh" ? INDUSTRY_UI_OVERRIDES[industry]?.en : undefined);
  return patch ? { ...base, ...patch } : base;
}

/** 严格按目标语种提取站级定制文案，禁止在已有完整字典的中文/越语页回退到英文造成串语。 */
export function pickStrictLocalized(
  map: Record<string, string> | undefined,
  locale: string
): string | undefined {
  if (!map) return undefined;
  const direct = map[locale]?.trim();
  if (direct) return direct;
  const baseLocale = locale.split("-")[0];
  if (baseLocale && baseLocale !== locale) {
    const base = map[baseLocale]?.trim();
    if (base) return base;
  }
  if (!UI_DICTIONARY[locale]) {
    const fallback = map.en?.trim();
    if (fallback) return fallback;
  }
  return undefined;
}

/** 从站级 sectionCopy 映射中按区块标准名或简写别名查找对应定制文案条目。 */
export function resolveSectionCopyEntry(
  sectionCopy: SectionCopyMap | undefined,
  keys: readonly string[]
): SectionCopyEntry | undefined {
  if (!sectionCopy) return undefined;
  for (const key of keys) {
    const entry = sectionCopy[key];
    if (entry) return entry;
  }
  return undefined;
}

const SECTION_COPY_BLOCK_ALIASES: Record<string, readonly string[]> = {
  BrandLogoWallBlock: ["BrandLogoWallBlock", "brands"],
  FeatureHighlightsBlock: ["FeatureHighlightsBlock", "highlights"],
  CategoryMatrixBlock: ["CategoryMatrixBlock", "categories"],
  ProductShowcaseGridBlock: ["ProductShowcaseGridBlock", "showcase", "products"],
  ProductSpecTableBlock: ["ProductSpecTableBlock", "specs"],
  ComparisonMatrixBlock: ["ComparisonMatrixBlock", "comparison"],
  FactoryProofGalleryBlock: ["FactoryProofGalleryBlock", "factory"],
  ProcessTimelineBlock: ["ProcessTimelineBlock", "process"],
  BuyerFaqAccordionBlock: ["BuyerFaqAccordionBlock", "faq"],
  RfqInquiryFormBlock: ["RfqInquiryFormBlock", "rfq"],
  TopicIndexBlock: ["TopicIndexBlock", "topics"],
  CaseStudiesBlock: ["CaseStudiesBlock", "cases"],
  ResourceDownloadsBlock: ["ResourceDownloadsBlock", "resources"],
  TestimonialsBlock: ["TestimonialsBlock", "testimonials"],
  MediaStoryBlock: ["MediaStoryBlock", "story"],
  BentoGridBlock: ["BentoGridBlock", "bento"],
};

/** 将 `dossier.sectionCopy` 与 `dossier.rfqCopy`（以及可选蓝图层覆写）叠加到站点 UI 文案与区块眉标。 */
function applyDynamicSectionAndRfqCopy(
  ui: UiLabels,
  locale: string,
  sectionCopy?: SectionCopyMap,
  rfqCopy?: RfqCopy
): UiLabels {
  if (!sectionCopy && !rfqCopy) return ui;

  const nextEyebrows: Record<string, string> = { ...ui.eyebrows };
  const next: UiLabels = { ...ui, eyebrows: nextEyebrows };

  if (sectionCopy) {
    for (const [blockType, aliases] of Object.entries(SECTION_COPY_BLOCK_ALIASES)) {
      const entry = resolveSectionCopyEntry(sectionCopy, aliases);
      const customEyebrow = pickStrictLocalized(entry?.eyebrow, locale);
      if (customEyebrow) nextEyebrows[blockType] = customEyebrow;
    }

    const applyHeading = (aliases: readonly string[], assign: (value: string) => void) => {
      const entry = resolveSectionCopyEntry(sectionCopy, aliases);
      const heading = pickStrictLocalized(entry?.heading, locale);
      if (heading) assign(heading);
    };
    const applySubtitle = (aliases: readonly string[], assign: (value: string) => void) => {
      const entry = resolveSectionCopyEntry(sectionCopy, aliases);
      const subtitle = pickStrictLocalized(entry?.subtitle, locale);
      if (subtitle) assign(subtitle);
    };

    applyHeading(SECTION_COPY_BLOCK_ALIASES.CategoryMatrixBlock, (v) => { next.categoriesHeading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.ProductShowcaseGridBlock, (v) => { next.showcaseHeading = v; });
    applySubtitle(SECTION_COPY_BLOCK_ALIASES.ProductShowcaseGridBlock, (v) => { next.showcaseSubheading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.ComparisonMatrixBlock, (v) => { next.comparisonHeading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.FactoryProofGalleryBlock, (v) => { next.factoryProofHeading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.FeatureHighlightsBlock, (v) => { next.highlightsHeading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.ProcessTimelineBlock, (v) => { next.processHeading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.CaseStudiesBlock, (v) => { next.caseStudiesHeading = v; });
    applySubtitle(SECTION_COPY_BLOCK_ALIASES.CaseStudiesBlock, (v) => { next.caseStudiesSubheading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.ResourceDownloadsBlock, (v) => { next.resourcesHeading = v; });
    applySubtitle(SECTION_COPY_BLOCK_ALIASES.ResourceDownloadsBlock, (v) => { next.resourcesSubheading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.TestimonialsBlock, (v) => { next.testimonialsHeading = v; });
    applySubtitle(SECTION_COPY_BLOCK_ALIASES.TestimonialsBlock, (v) => { next.testimonialsSubheading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.MediaStoryBlock, (v) => { next.mediaStoryHeading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.BentoGridBlock, (v) => { next.bentoHeading = v; });
    applySubtitle(SECTION_COPY_BLOCK_ALIASES.BentoGridBlock, (v) => { next.bentoSubheading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.BrandLogoWallBlock, (v) => { next.brandsHeading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.BuyerFaqAccordionBlock, (v) => { next.faqHeading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.ProductSpecTableBlock, (v) => { next.specsHeading = v; });
    applyHeading(SECTION_COPY_BLOCK_ALIASES.RfqInquiryFormBlock, (v) => { next.inquiryHeading = v; });
    applySubtitle(SECTION_COPY_BLOCK_ALIASES.RfqInquiryFormBlock, (v) => { next.inquirySubheading = v; });
  }

  const rfqHeading = pickStrictLocalized(rfqCopy?.heading, locale);
  if (rfqHeading) next.inquiryHeading = rfqHeading;
  const rfqSubtitle = pickStrictLocalized(rfqCopy?.subtitle, locale);
  if (rfqSubtitle) next.inquirySubheading = rfqSubtitle;

  return next;
}

/** 按企业档案的主行业、细分垂直画像及站级定制文案解析统一 UI 文案，确保中英越三语完全一致。 */
export function resolveDossierUi(
  dossier: EnterpriseDossier,
  locale: string,
  industry: IndustryKind = detectDossierIndustry(dossier),
  options?: {
    legacySubVerticalCopy?: boolean;
    subVerticalOverride?: string;
    sectionCopy?: SectionCopyMap;
    rfqCopy?: RfqCopy;
  }
): UiLabels {
  const base = getUi(locale, industry);
  const subVertical = detectDossierSubVertical(dossier, industry, options?.subVerticalOverride);
  const mergedSectionCopy = options?.sectionCopy
    ? { ...(dossier.sectionCopy ?? {}), ...options.sectionCopy }
    : dossier.sectionCopy;
  const mergedRfqCopy = options?.rfqCopy
    ? {
        heading: { ...(dossier.rfqCopy?.heading ?? {}), ...(options.rfqCopy.heading ?? {}) },
        subtitle: { ...(dossier.rfqCopy?.subtitle ?? {}), ...(options.rfqCopy.subtitle ?? {}) },
      }
    : dossier.rfqCopy;

  let resolved = base;
  if (subVertical !== "default") {
    const legacyGuarded =
      options?.legacySubVerticalCopy &&
      (subVertical === "laser-photonics" ||
        subVertical === "cnc-machining" ||
        subVertical === "activewear-odm");
    if (legacyGuarded) {
      // 兼容未配置现代主题令牌的早期静态编译快照（demo-industrial / huachen-laser / apparel-*），保持 4/4 快照零漂移。
      const legacyPatch =
        LEGACY_SUB_VERTICAL_SNAPSHOT_PATCHES[subVertical]?.[locale] ??
        (locale !== "zh" ? LEGACY_SUB_VERTICAL_SNAPSHOT_PATCHES[subVertical]?.en : undefined);
      if (legacyPatch) {
        resolved = { ...base, ...legacyPatch };
      }
    } else {
      const subPatch =
        SUB_VERTICAL_UI_OVERRIDES[subVertical]?.[locale] ??
        (locale !== "zh" ? SUB_VERTICAL_UI_OVERRIDES[subVertical]?.en : undefined);
      if (subPatch) {
        const { eyebrows: subEyebrows, ...restPatch } = subPatch;
        resolved = {
          ...base,
          ...restPatch,
          eyebrows: subEyebrows ? { ...base.eyebrows, ...subEyebrows } : base.eyebrows,
        };
      }
    }
  }

  return applyDynamicSectionAndRfqCopy(resolved, locale, mergedSectionCopy, mergedRfqCopy);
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

/** 仅将浏览器可直出加载的绝对路径或外链媒体转为区块图片属性，并按需透传媒体角色与焦点坐标。 */
export function toBlockImage(
  asset: MediaAsset | undefined,
  locale: string,
  fallbackAlt: string
):
  | {
      src: string;
      alt: string;
      width: number;
      height: number;
      mediaRole?: MediaAsset["mediaRole"];
      focalPoint?: string;
    }
  | undefined {
  if (!asset) return undefined;
  if (!asset.path.startsWith("/") && !asset.path.startsWith("http")) return undefined;
  return {
    src: asset.path,
    alt: pickLocalized(asset.alt, locale, fallbackAlt),
    width: asset.width,
    height: asset.height,
    ...(asset.mediaRole ? { mediaRole: asset.mediaRole } : {}),
    ...(asset.focalPoint ? { focalPoint: asset.focalPoint } : {}),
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

/**
 * 按跨产品覆盖频次选取前 4 项核心规格作为对比列（同频次保留原顺序），材质属性存在时追加一列。
 * 当跨产品规格重合率低于 50% 或出现全行空白（100% `—`）的异构产品目录时，自动降级为
 * 「所属系列 / 核心规格参数 / 核心应用场景」摘要表，杜绝满屏 `—` 占位符。
 */
export function buildComparisonBlock(
  blockId: string,
  products: ProductEntity[],
  locale: string,
  heading: string,
  categories?: EnterpriseDossier["categories"],
  caption?: string
): CompiledBlock {
  const specStats = new Map<
    string,
    { spec: ProductEntity["specs"][number]; count: number; firstIndex: number }
  >();
  let seq = 0;
  for (const product of products) {
    const seenKeys = new Set<string>();
    for (const spec of product.specs) {
      if (seenKeys.has(spec.key)) continue;
      seenKeys.add(spec.key);
      const existing = specStats.get(spec.key);
      if (existing) {
        existing.count += 1;
      } else {
        specStats.set(spec.key, { spec, count: 1, firstIndex: seq++ });
      }
    }
  }
  const topSpecs = Array.from(specStats.values())
    .sort((a, b) => b.count - a.count || a.firstIndex - b.firstIndex)
    .slice(0, 4)
    .map((entry) => entry.spec);
  const specColumns = topSpecs.map((s) => ({
    key: s.key,
    label: pickLocalized(s.label, locale, s.key),
  }));

  if (products.some((p) => p.attributes?.some((a) => a.key === "material"))) {
    specColumns.push({
      key: "material",
      label: locale === "zh" ? "材质" : locale === "vi" ? "Vật liệu" : "Material",
    });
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

  // 检测异构稀疏矩阵：仅对 >= 2 款产品的对比表启用，保留单品与同质目录的原始参数矩阵输出。
  if (products.length >= 2 && specColumns.length > 0) {
    const totalCells = rows.length * specColumns.length;
    let filledCells = 0;
    let allDashRows = 0;
    for (const row of rows) {
      let rowFilled = 0;
      for (const col of specColumns) {
        if (row.values[col.key] && row.values[col.key] !== "—") {
          filledCells += 1;
          rowFilled += 1;
        }
      }
      if (rowFilled === 0) allDashRows += 1;
    }
    const overlapRatio = totalCells > 0 ? filledCells / totalCells : 1;
    if (overlapRatio < 0.5 || allDashRows > 0) {
      const catBySlug = new Map(
        (categories ?? []).map((cat) => [cat.slug, pickLocalized(cat.names, locale, cat.slug)])
      );
      const summaryColumns = [
        {
          key: "category",
          label: locale === "zh" ? "所属系列" : locale === "vi" ? "Danh mục" : "Category",
        },
        {
          key: "key_specs",
          label:
            locale === "zh"
              ? "核心规格参数"
              : locale === "vi"
                ? "Thông số chính"
                : "Key Specifications",
        },
        {
          key: "core_application",
          label:
            locale === "zh"
              ? "核心应用场景"
              : locale === "vi"
                ? "Ứng dụng chính"
                : "Core Application",
        },
      ];
      const summaryRows = products.map((p) => {
        const categoryLabel =
          catBySlug.get(p.categorySlug) ||
          p.categorySlug
            .split("-")
            .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
            .join(" ");
        const keySpecList = [
          ...p.specs.slice(0, 3).map((s) => {
            const label = pickLocalized(s.label, locale, s.key);
            const val = s.unit ? `${s.value} ${s.unit}` : s.value;
            return `${label}: ${val}`;
          }),
          ...(p.specs.length === 0
            ? (p.attributes ?? []).slice(0, 3).map((a) => {
                const label = pickLocalized(a.label, locale, a.key);
                return `${label}: ${pickLocalized(a.value, locale)}`;
              })
            : []),
        ];
        const keySpecsText =
          keySpecList.join(" · ") || pickLocalized(p.summaries, locale, p.sku ?? p.slug);
        const appText =
          p.applications.slice(0, 2).join(" / ") ||
          pickLocalized(p.summaries, locale, categoryLabel);
        return {
          productName: pickLocalized(p.names, locale, p.slug),
          sku: p.sku ?? p.slug.toUpperCase(),
          href: `/${locale}/products/${p.slug}`,
          values: {
            category: categoryLabel,
            key_specs: keySpecsText,
            core_application: appText,
          },
        };
      });
      return {
        blockId,
        blockType: "ComparisonMatrixBlock",
        props: {
          heading,
          caption: caption || heading,
          specColumns: summaryColumns,
          rows: summaryRows,
        },
        sourceFactRefs: ["products[].specs", "products[].applications", "categories"],
      };
    }
  }

  return {
    blockId,
    blockType: "ComparisonMatrixBlock",
    props: {
      heading,
      caption: caption || heading,
      specColumns,
      rows,
    },
    sourceFactRefs: ["products[].specs"],
  };
}

interface BoundBlockImageRecord {
  src: string;
  alt: string;
  width: number;
  height: number;
  mediaRole?: "cutout" | "scene" | "diagram" | "hero";
  focalPoint?: string;
  responsive?: {
    desktop?: { src: string; width: number; height: number; format?: string };
    mobile?: { src: string; width: number; height: number; format?: string };
    thumbnail?: { src: string; width: number; height: number; format?: string };
  };
  layoutFallback?: "fit" | "stack";
  isIllustration?: boolean;
  caption?: string;
}

function isBlockImageRecord(value: unknown): value is BoundBlockImageRecord {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.src === "string" &&
    typeof candidate.alt === "string" &&
    typeof candidate.width === "number" &&
    typeof candidate.height === "number"
  );
}

function stripVariantHash(
  variant: MediaBindingEntry["desktop"]
): { src: string; width: number; height: number; format?: string } | undefined {
  if (!variant) return undefined;
  return {
    src: variant.src,
    width: variant.width,
    height: variant.height,
    ...(variant.format ? { format: variant.format } : {}),
  };
}

function mergeBindingIntoBlockImage(
  existing: unknown,
  binding: MediaBindingEntry | undefined,
  locale: string
): unknown {
  if (!binding) return existing;
  if (binding.action === "no-image" || binding.action === "request-reshoot") {
    return existing;
  }

  const desktop = stripVariantHash(binding.desktop);
  const mobile = stripVariantHash(binding.mobile);
  const thumbnail = stripVariantHash(binding.thumbnail);
  const hasResponsive = Boolean(desktop || mobile || thumbnail);
  const responsive = hasResponsive
    ? {
        ...(desktop ? { desktop } : {}),
        ...(mobile ? { mobile } : {}),
        ...(thumbnail ? { thumbnail } : {}),
      }
    : undefined;

  const localizedAlt = pickLocalized(binding.altByLocale, locale, "").trim();

  if (isBlockImageRecord(existing)) {
    if (!responsive && !binding.layoutFallback && !binding.isIllustration && !localizedAlt) {
      return existing;
    }
    const next: BoundBlockImageRecord = {
      ...existing,
      ...(localizedAlt ? { alt: localizedAlt } : {}),
      ...(responsive ? { responsive } : {}),
      ...(binding.layoutFallback ? { layoutFallback: binding.layoutFallback } : {}),
      ...(binding.isIllustration ? { isIllustration: true } : {}),
    };
    return next;
  }

  if (!desktop) return existing;
  return {
    src: desktop.src,
    alt: localizedAlt || (binding.isIllustration ? (locale === "zh" ? "示意图" : "Illustration") : ""),
    width: desktop.width,
    height: desktop.height,
    ...(responsive ? { responsive } : {}),
    ...(binding.layoutFallback ? { layoutFallback: binding.layoutFallback } : {}),
    ...(binding.isIllustration ? { isIllustration: true } : {}),
  } satisfies BoundBlockImageRecord;
}

/**
 * 将 `media-bindings.json` 中的多视口派生资源与布局降级标记绑定到已编译站点区块树上（纯函数，不修改原对象）。
 * 仅在存在匹配绑定时写入 `responsive` / `layoutFallback` / `isIllustration`，未绑定区块保持零变化。
 */
export function applyMediaBindingsToCompiledSite(
  site: CompiledTenantSite,
  bindings: MediaBindings | null | undefined
): CompiledTenantSite {
  if (!bindings || bindings.bindings.length === 0) {
    return site;
  }

  const bySlotKey = new Map<string, MediaBindingEntry>();
  for (const entry of bindings.bindings) {
    bySlotKey.set(entry.slotKey, entry);
    bySlotKey.set(
      buildMediaSlotKey({
        route: entry.route,
        blockId: entry.blockId,
        itemKey: entry.itemKey,
        slot: entry.slot,
      }),
      entry
    );
  }

  const lookupBinding = (
    route: string,
    blockId: string,
    itemKeys: Array<string | undefined>,
    slotAliases: readonly string[]
  ): MediaBindingEntry | undefined => {
    const cleanItems = Array.from(
      new Set(itemKeys.map((k) => k?.trim()).filter((k): k is string => Boolean(k)))
    );
    if (cleanItems.length > 0) {
      for (const itemKey of cleanItems) {
        for (const slot of slotAliases) {
          const hit = bySlotKey.get(buildMediaSlotKey({ route, blockId, itemKey, slot }));
          if (hit) return hit;
        }
      }
      return undefined;
    }
    for (const slot of slotAliases) {
      const hit = bySlotKey.get(buildMediaSlotKey({ route, blockId, slot }));
      if (hit) return hit;
    }
    return undefined;
  };

  const applyToBlock = (
    block: CompiledBlock,
    route: string,
    locale: string
  ): CompiledBlock => {
    let propsChanged = false;
    const nextProps: Record<string, unknown> = { ...block.props };

    const updateSingleField = (field: string, slotAliases: readonly string[]) => {
      const binding = lookupBinding(route, block.blockId, [], slotAliases);
      if (!binding) return;
      const merged = mergeBindingIntoBlockImage(nextProps[field], binding, locale);
      if (merged !== nextProps[field]) {
        nextProps[field] = merged;
        propsChanged = true;
      }
    };

    const updateImageArrayField = (
      field: string,
      slotAliases: readonly string[],
      itemKeyBuilder?: (idx: number) => Array<string | undefined>
    ) => {
      const list = nextProps[field];
      if (!Array.isArray(list) || list.length === 0) return;
      let arrayChanged = false;
      const updated = list.map((img, idx) => {
        const keys = itemKeyBuilder
          ? itemKeyBuilder(idx)
          : [`gallery-${idx}`, String(idx)];
        const binding = lookupBinding(route, block.blockId, keys, slotAliases);
        if (!binding) return img;
        const merged = mergeBindingIntoBlockImage(img, binding, locale);
        if (merged !== img) arrayChanged = true;
        return merged;
      });
      if (arrayChanged) {
        nextProps[field] = updated;
        propsChanged = true;
      }
    };

    const updateNestedItemField = (
      listField: string,
      imageField: string,
      slotAliases: readonly string[],
      extractKeys: (item: Record<string, unknown>, idx: number) => Array<string | undefined>
    ) => {
      const list = nextProps[listField];
      if (!Array.isArray(list) || list.length === 0) return;
      let listChanged = false;
      const updated = list.map((rawItem, idx) => {
        if (!rawItem || typeof rawItem !== "object") return rawItem;
        const item = rawItem as Record<string, unknown>;
        const binding = lookupBinding(
          route,
          block.blockId,
          extractKeys(item, idx),
          slotAliases
        );
        if (!binding) return rawItem;
        const merged = mergeBindingIntoBlockImage(item[imageField], binding, locale);
        if (merged !== item[imageField]) {
          listChanged = true;
          return { ...item, [imageField]: merged };
        }
        return rawItem;
      });
      if (listChanged) {
        nextProps[listField] = updated;
        propsChanged = true;
      }
    };

    switch (block.blockType) {
      case "HeroMetricsBlock":
        updateSingleField("heroImage", ["primary", "heroImage", "hero"]);
        updateNestedItemField("slides", "image", ["slide", "image", "primary"], (item, idx) => [
          typeof item.slideKey === "string" ? item.slideKey : undefined,
          typeof item.id === "string" ? item.id : undefined,
          `slide-${idx}`,
          String(idx),
        ]);
        updateImageArrayField("galleryImages", ["gallery", "galleryImages", "galleryImage", "image"], (idx) => [
          `gallery-${idx}`,
          String(idx),
        ]);
        break;
      case "CategoryMatrixBlock":
        updateNestedItemField("categories", "coverImage", ["cover", "coverImage", "image"], (item, idx) => [
          typeof item.slug === "string" ? item.slug : undefined,
          String(idx),
        ]);
        break;
      case "ProductShowcaseGridBlock":
        updateNestedItemField("products", "image", ["card", "image", "primary", "product"], (item, idx) => [
          typeof item.slug === "string" ? item.slug : undefined,
          typeof item.sku === "string" ? item.sku : undefined,
          String(idx),
        ]);
        break;
      case "ProductSpecTableBlock":
        updateImageArrayField("gallery", ["primary", "gallery", "image"], (idx) => [
          `gallery-${idx}`,
          idx === 0 && typeof nextProps.sku === "string" ? nextProps.sku : undefined,
          String(idx),
        ]);
        updateNestedItemField("relatedProducts", "image", ["related-card", "related", "image"], (item, idx) => [
          typeof item.slug === "string" ? `related-${item.slug}` : undefined,
          typeof item.slug === "string" ? item.slug : undefined,
          typeof item.sku === "string" ? item.sku : undefined,
          String(idx),
        ]);
        break;
      case "FactoryProofGalleryBlock":
        updateImageArrayField("gallery", ["gallery", "image", "factory"], (idx) => [
          `factory-${idx}`,
          `gallery-${idx}`,
          String(idx),
        ]);
        break;
      case "CaseStudiesBlock":
        updateNestedItemField("items", "image", ["case-cover", "image", "case"], (item, idx) => [
          typeof item.id === "string" ? item.id : undefined,
          String(idx),
        ]);
        break;
      case "MediaStoryBlock":
        updateSingleField("image", ["story-media", "image", "primary", "story"]);
        break;
      case "BentoGridBlock":
        updateNestedItemField("items", "image", ["bento-card", "image", "bento"], (item, idx) => [
          typeof item.id === "string" ? item.id : undefined,
          String(idx),
        ]);
        break;
      default:
        break;
    }

    let slotsChanged = false;
    let nextSlots = block.slots;
    if (block.slots) {
      const updatedSlots: Record<string, CompiledBlock[]> = {};
      for (const [slotName, children] of Object.entries(block.slots)) {
        const updatedChildren = children.map((child) => {
          const nextChild = applyToBlock(child, route, locale);
          if (nextChild !== child) slotsChanged = true;
          return nextChild;
        });
        updatedSlots[slotName] = updatedChildren;
      }
      if (slotsChanged) {
        nextSlots = updatedSlots;
      }
    }

    if (!propsChanged && !slotsChanged) return block;
    return {
      ...block,
      ...(propsChanged ? { props: nextProps } : {}),
      ...(slotsChanged && nextSlots ? { slots: nextSlots } : {}),
    };
  };

  let anyPageChanged = false;
  const nextPages = site.pages.map((page) => {
    let pageChanged = false;
    const nextBlocks = page.blocks.map((block) => {
      const updated = applyToBlock(block, page.route, page.locale);
      if (updated !== block) pageChanged = true;
      return updated;
    });
    if (!pageChanged) return page;
    anyPageChanged = true;
    return { ...page, blocks: nextBlocks };
  });

  if (!anyPageChanged) return site;
  return {
    ...site,
    pages: nextPages,
  };
}
