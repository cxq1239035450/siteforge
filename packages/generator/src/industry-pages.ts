/**
 * @file 行业专题页结构库
 * @description 定义各行业可选的专题页白名单、每类专题页所需的资料事实、默认组合与导航文案。
 * 专题页只在档案具备对应事实时生成，内容全部来自档案，不编造。
 */
import type {
  EnterpriseDossier,
  IndustryKind,
  IndustryPageKind,
  IndustryPlan,
  ProductEntity,
  TemplateBlueprint,
} from "@siteforge/contracts";
import { visibleMetrics } from "./factory-metrics";

export const INDUSTRY_PAGE_SLUGS: Record<IndustryPageKind, string> = {
  customization: "customization",
  "fabrics-craft": "fabrics-and-craft",
  sampling: "sampling",
  applications: "applications",
  capability: "capability",
  quality: "quality",
};

/** 各行业允许的专题页，顺序即本行业的默认优先级。零部件沿用通用结构。 */
export const INDUSTRY_PAGE_CATALOG: Record<IndustryKind, IndustryPageKind[]> = {
  apparel: ["customization", "fabrics-craft", "sampling", "capability", "quality"],
  industrial: ["applications", "capability", "quality", "customization"],
  components: ["capability", "quality", "customization", "applications"],
  general: ["capability", "quality", "customization", "applications"],
};

export const MAX_INDUSTRY_PAGES = 3;

/** 专题页统一布局，区块按此顺序排列，询盘固定在末尾。 */
export const INDUSTRY_FEATURE_LAYOUT: TemplateBlueprint["pageLayouts"][number] = {
  pageType: "industry-feature",
  routePattern: "/[locale]/[industryPage]",
  sections: [
    "HeroMetricsBlock",
    "TopicIndexBlock",
    "FeatureHighlightsBlock",
    "ProcessTimelineBlock",
    "BrandLogoWallBlock",
    "FactoryProofGalleryBlock",
    "BuyerFaqAccordionBlock",
    "RfqInquiryFormBlock",
  ],
  requiredSchemas: ["BreadcrumbList"],
};

const FABRIC_RE = /面料|材质|成分|布料|工艺|印花|刺绣|fabric|material|composition|technique|craft|print|embroider/i;
const SAMPLING_RE = /打样|样品|样衣|起订|交期|货期|尺码|sample|minimum order|moq|lead time|sizing|size chart/i;
const QC_RE = /质检|检验|品控|检测|测试|验货|质量|qc\b|inspection|quality|testing/i;
const CUSTOM_RE = /定制|oem|odm|贴牌|logo|custom|private label/i;

const MIN_PROCESS_STEPS = 3;
const MIN_APPLICATION_GROUPS = 3;
const MIN_FABRIC_GROUPS = 2;
const MAX_TOPIC_GROUPS = 12;
const MAX_TOPIC_PRODUCT_LINKS = 6;
const MAX_TOPIC_NAME_LENGTH = 60;

function localized(map: Record<string, string> | undefined, locale: string): string {
  if (!map) return "";
  return map[locale] ?? map.en ?? Object.values(map)[0] ?? "";
}

function allText(map: Record<string, string> | undefined): string {
  return Object.values(map ?? {}).join(" ");
}

/** 与询价、打样、起订量相关的工艺步骤与产品问答。 */
export function samplingSteps(dossier: EnterpriseDossier) {
  return (dossier.processSteps ?? []).filter((s) => SAMPLING_RE.test(allText(s.title) + " " + allText(s.description)));
}

/** 质检、检测相关的工艺步骤。 */
export function qualitySteps(dossier: EnterpriseDossier) {
  return (dossier.processSteps ?? []).filter((s) => QC_RE.test(allText(s.title) + " " + allText(s.description)));
}

/** 按主题筛选产品问答（同一问题只保留一次）。 */
export function topicFaqs(dossier: EnterpriseDossier, topic: "sampling" | "customization") {
  const re = topic === "sampling" ? SAMPLING_RE : CUSTOM_RE;
  const seen = new Set<string>();
  return dossier.products.flatMap((p) => p.faqs).filter((faq) => {
    const key = allText(faq.question).toLowerCase().replace(/\s+/g, "");
    if (seen.has(key) || !re.test(allText(faq.question) + " " + allText(faq.answer))) return false;
    seen.add(key);
    return true;
  });
}

export interface TopicGroup {
  name: string;
  note?: string;
  products: ProductEntity[];
  verifiedSource?: string;
}

/** 按应用场景或面料工艺归集产品，产品数多的主题在前。 */
export function collectTopicGroups(
  dossier: EnterpriseDossier,
  kind: "applications" | "fabrics-craft",
  locale: string,
): TopicGroup[] {
  const groups = new Map<string, TopicGroup>();
  const add = (name: string, product: ProductEntity, note?: string, source?: string) => {
    const clean = name.trim();
    if (!clean || clean.length > MAX_TOPIC_NAME_LENGTH) return;
    const key = clean.toLowerCase();
    const group = groups.get(key) ?? { name: clean, products: [], ...(note ? { note } : {}), ...(source ? { verifiedSource: source } : {}) };
    if (!group.products.includes(product)) group.products.push(product);
    groups.set(key, group);
  };
  for (const product of dossier.products) {
    if (kind === "applications") {
      const source = product.verifiedSource ?? product.specs[0]?.verifiedSource;
      for (const app of product.applications) add(app, product, undefined, source);
    } else {
      for (const attr of product.attributes ?? []) {
        if (!FABRIC_RE.test(attr.key + " " + allText(attr.label))) continue;
        add(localized(attr.value, locale), product, localized(attr.label, locale), attr.verifiedSource);
      }
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.products.length - a.products.length)
    .slice(0, MAX_TOPIC_GROUPS);
}

export function topicProductLinks(products: ProductEntity[], locale: string) {
  return products.slice(0, MAX_TOPIC_PRODUCT_LINKS).map((p) => ({
    name: localized(p.names, locale) || p.sku || p.slug,
    href: `/${locale}/products/${p.slug}`,
  }));
}

/** 统计每类专题页可用的事实数量，0 表示资料不足、不能生成该页。 */
export function industryPageEvidence(dossier: EnterpriseDossier): Record<IndustryPageKind, number> {
  const locale = dossier.defaultLocale;
  const steps = dossier.processSteps ?? [];
  const realFactoryMedia = (dossier.factoryMedia ?? []).filter((m) => !m.path.endsWith(".svg")).length;
  const metrics = visibleMetrics(dossier, locale).length;
  const highlights = (dossier.highlights ?? []).length;
  const applications = collectTopicGroups(dossier, "applications", locale).length;
  const fabrics = collectTopicGroups(dossier, "fabrics-craft", locale).length;
  const sampling = samplingSteps(dossier).length + topicFaqs(dossier, "sampling").length;
  const quality = dossier.trustSignals.certifications.length + qualitySteps(dossier).length;
  return {
    customization: steps.length >= MIN_PROCESS_STEPS ? steps.length : 0,
    "fabrics-craft": fabrics >= MIN_FABRIC_GROUPS ? fabrics : 0,
    sampling: sampling >= 2 ? sampling : 0,
    applications: applications >= MIN_APPLICATION_GROUPS ? applications : 0,
    capability: metrics >= 2 || realFactoryMedia >= 1 || highlights >= 3 ? metrics + realFactoryMedia + highlights : 0,
    quality,
  };
}

/** 本行业白名单中资料足以支撑的专题页。 */
export function availableIndustryPages(dossier: EnterpriseDossier, industry: IndustryKind): IndustryPageKind[] {
  const evidence = industryPageEvidence(dossier);
  return INDUSTRY_PAGE_CATALOG[industry].filter((kind) => evidence[kind] > 0);
}

/** 未配置模型或回执无效时，按行业默认优先级取前三个可用专题页。 */
export function defaultIndustryPlan(dossier: EnterpriseDossier, industry: IndustryKind): IndustryPlan {
  return {
    industry,
    pages: availableIndustryPages(dossier, industry).slice(0, MAX_INDUSTRY_PAGES),
    chosenBy: "fallback",
  };
}

/** 编译时再次按当前资料核对方案，资料变动后不会生成空专题页。 */
export function resolveIndustryPages(
  dossier: EnterpriseDossier,
  blueprint: TemplateBlueprint,
  industry: IndustryKind,
): IndustryPageKind[] {
  const plan = blueprint.industryPlan;
  if (!plan || plan.industry !== industry) return [];
  if (!blueprint.pageLayouts.some((l) => l.pageType === "industry-feature" && l.sections.length)) return [];
  const available = new Set(availableIndustryPages(dossier, industry));
  return [...new Set(plan.pages)].filter((kind) => available.has(kind)).slice(0, MAX_INDUSTRY_PAGES);
}

/** 写入行业方案并补齐专题页布局，返回是否有改动。 */
export function applyIndustryPlan(blueprint: TemplateBlueprint, plan: IndustryPlan): boolean {
  const before = JSON.stringify([blueprint.industryPlan, blueprint.pageLayouts]);
  blueprint.industryPlan = { ...plan, pages: [...plan.pages] };
  if (!blueprint.pageLayouts.some((l) => l.pageType === "industry-feature")) {
    blueprint.pageLayouts.push({
      ...INDUSTRY_FEATURE_LAYOUT,
      sections: [...INDUSTRY_FEATURE_LAYOUT.sections],
      requiredSchemas: [...INDUSTRY_FEATURE_LAYOUT.requiredSchemas],
    });
  }
  return before !== JSON.stringify([blueprint.industryPlan, blueprint.pageLayouts]);
}

interface PageCopy {
  nav: string;
  title: string;
  intro: string;
}

type CopyTable = Partial<Record<IndustryKind, PageCopy>> & { default: PageCopy };

const COPY: Record<"zh" | "en" | "vi", Record<IndustryPageKind, CopyTable>> = {
  zh: {
    customization: {
      default: { nav: "定制服务", title: "定制服务流程", intro: "从需求确认、方案评审到批量交付的完整定制流程。" },
      apparel: { nav: "OEM/ODM 定制", title: "OEM/ODM 定制流程", intro: "从款式确认、打样到大货交付的完整定制流程。" },
      industrial: { nav: "定制方案", title: "非标定制流程", intro: "从工况评估、方案设计到安装验收的定制流程。" },
    },
    "fabrics-craft": {
      default: { nav: "面料与工艺", title: "面料与工艺", intro: "按面料与工艺查找对应款式。" },
    },
    sampling: {
      default: { nav: "打样与起订", title: "打样与起订说明", intro: "打样流程、起订量与交期相关说明。" },
    },
    applications: {
      default: { nav: "应用场景", title: "应用场景", intro: "按应用场景查找适配的产品。" },
      industrial: { nav: "应用行业", title: "应用行业", intro: "按应用行业与工况查找适配的设备型号。" },
    },
    capability: {
      default: { nav: "生产能力", title: "生产能力", intro: "工厂规模、产线与核心制造能力。" },
      apparel: { nav: "生产基地", title: "生产基地与产能", intro: "生产基地、车间产线与核心制造能力。" },
    },
    quality: {
      default: { nav: "质量与认证", title: "质量与认证", intro: "认证资质与质量检验流程。" },
    },
  },
  en: {
    customization: {
      default: { nav: "Customization", title: "Customization process", intro: "From requirement review and solution approval to volume delivery." },
      apparel: { nav: "OEM/ODM", title: "OEM/ODM customization", intro: "From style brief and sampling to bulk production and delivery." },
      industrial: { nav: "Custom solutions", title: "Custom engineering process", intro: "From application review and solution design to installation and acceptance." },
    },
    "fabrics-craft": {
      default: { nav: "Fabrics & Craft", title: "Fabrics and craft", intro: "Browse styles by fabric and finishing technique." },
    },
    sampling: {
      default: { nav: "Sampling & MOQ", title: "Sampling and minimum orders", intro: "How sampling works, minimum order quantities and lead times." },
    },
    applications: {
      default: { nav: "Applications", title: "Applications", intro: "Find the right products by application." },
      industrial: { nav: "Industries", title: "Industries and applications", intro: "Find the right models by industry and working condition." },
    },
    capability: {
      default: { nav: "Capabilities", title: "Manufacturing capabilities", intro: "Factory scale, production lines and core manufacturing strengths." },
      apparel: { nav: "Production", title: "Production base and capacity", intro: "Production base, workshop lines and core manufacturing strengths." },
    },
    quality: {
      default: { nav: "Quality", title: "Quality and certifications", intro: "Certifications and quality inspection procedures." },
    },
  },
  vi: {
    customization: {
      default: {
        nav: "Tùy chỉnh",
        title: "Quy trình tùy chỉnh OEM/ODM",
        intro: "Từ tiếp nhận yêu cầu, duyệt giải pháp kỹ thuật đến sản xuất và giao hàng hàng loạt.",
      },
      apparel: {
        nav: "OEM/ODM",
        title: "Quy trình may mặc OEM/ODM",
        intro: "Từ xác nhận mẫu thiết kế, làm mẫu thử đến sản xuất đại trà và giao hàng.",
      },
      industrial: {
        nav: "Giải pháp riêng",
        title: "Quy trình thiết kế theo yêu cầu",
        intro: "Từ khảo sát điều kiện vận hành, thiết kế phương án đến lắp đặt và nghiệm thu.",
      },
    },
    "fabrics-craft": {
      default: {
        nav: "Chất liệu",
        title: "Chất liệu và kỹ thuật hoàn thiện",
        intro: "Tra cứu dòng sản phẩm theo chất liệu vải và kỹ thuật gia công.",
      },
    },
    sampling: {
      default: {
        nav: "Mẫu & MOQ",
        title: "Quy trình làm mẫu và số lượng tối thiểu",
        intro: "Hướng dẫn đặt mẫu thử, số lượng đặt hàng tối thiểu (MOQ) và thời gian giao hàng.",
      },
    },
    applications: {
      default: {
        nav: "Ứng dụng",
        title: "Lĩnh vực ứng dụng",
        intro: "Tìm kiếm sản phẩm phù hợp theo từng ứng dụng thực tế.",
      },
      industrial: {
        nav: "Ngành ứng dụng",
        title: "Ngành nghề và điều kiện ứng dụng",
        intro: "Lựa chọn model thiết bị phù hợp theo ngành nghề và điều kiện vận hành.",
      },
    },
    capability: {
      default: {
        nav: "Năng lực",
        title: "Năng lực sản xuất",
        intro: "Quy mô nhà máy, dây chuyền thiết bị và thế mạnh sản xuất cốt lõi.",
      },
      apparel: {
        nav: "Nhà xưởng",
        title: "Cơ sở sản xuất và công suất",
        intro: "Quy mô xưởng may, dây chuyền sản xuất và năng lực cung ứng cốt lõi.",
      },
    },
    quality: {
      default: {
        nav: "Chất lượng",
        title: "Chất lượng và chứng nhận",
        intro: "Hệ thống chứng nhận quốc tế và quy trình kiểm soát chất lượng.",
      },
    },
  },
};

/** 专题页导航与标题文案：支持中、英、越三语，其他语种回退英文。 */
export function industryPageCopy(kind: IndustryPageKind, industry: IndustryKind, locale: string): PageCopy {
  const lang: "zh" | "en" | "vi" = locale === "zh" ? "zh" : locale === "vi" ? "vi" : "en";
  const table = COPY[lang][kind];
  return table[industry] ?? table.default;
}
