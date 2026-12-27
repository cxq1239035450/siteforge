/**
 * @file 首席网页设计师 Agent（AGT-04 Full-Site Visual & IA Architect · Composable Design Grammar）
 * @description 从 6 套静态原型升级为「正交可组合设计语法（Composable Design Grammar）」：
 * - 14+ 行业定制 WCAG AA 色板库（按细分垂直领域 + 品牌种子自动匹配，杜绝多站撞色）；
 * - 12 组精选 Google Fonts 字体配对（与 `@siteforge/storefront-ui` 的 `TYPOGRAPHY_PRESETS` 严格对齐）；
 * - Stage 1.5 `MediaProfile` 感知（横图自动禁 3:4 竖框、0 实拍图切换文本/规格优先布局、`components` 初始必留规格对照表）；
 * - 内容驱动首页区块动态编排（保留企业真实拥有的案例/文档/证言/故事资产，不再被静态 hiddenBlocks 静默丢弃）；
 * - 支持扩展版 LLM 创意总监正交令牌组合，以及返工后无损回写 `web-designer-brief.json`。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  FooterLayoutEnum,
  HeaderLayoutEnum,
  HeroVariantEnum,
  SurfaceMoodEnum,
  WebDesignArchitectureSchema,
  type BlockPresentation,
  type CustomBlockPlacement,
  type DesignGrammar,
  type DesignTokens,
  type EnterpriseDossier,
  type FooterLayout,
  type HeaderLayout,
  type HeroVariant,
  type IndustryKind,
  type IndustryPageKind,
  type InnerPageLayout,
  type MediaProfile,
  type SurfaceMood,
  type TemplateBlueprint,
  type WebDesignArchitectRequest,
  type WebDesignArchitecture,
} from "@siteforge/contracts";
import { getAgentStatus, runAgentTask } from "@siteforge/adapters/src/agent";
import {
  applyIndustryPlan,
  availableIndustryPages,
  detectDossierIndustry,
  ensureContrastOnWhite,
  industryPageCopy,
} from "@siteforge/generator";
import {
  SUPPORTED_GOOGLE_FONTS,
  TYPOGRAPHY_PRESETS,
  type TypographyPreset,
} from "@siteforge/storefront-ui";
import { detectCopySubVertical, type CopySubVertical } from "./brand-copywriter-agent";

export const WEB_DESIGNER_ARTIFACT_FILE = "web-designer-brief.json";

/** 设计师内部用于感知资料丰富度与媒体实测画像的脱敏结构信号（不含任何客户隐私或联系方式）。 */
interface DesignDossierSignals {
  industry: IndustryKind;
  subVertical: CopySubVertical;
  brandEn: string;
  brandZh: string;
  slugSeed: string;
  corpus: string;
  locales: string[];
  defaultLocale: string;
  productsCount: number;
  categoriesCount: number;
  hasSpecs: boolean;
  hasFactoryMedia: boolean;
  hasPartnerBrands: boolean;
  hasProcessSteps: boolean;
  hasCaseStudies: boolean;
  hasResources: boolean;
  hasTestimonials: boolean;
  hasStories: boolean;
  hasFaqs: boolean;
  availableIndustryPages: IndustryPageKind[];
  mediaProfile?: MediaProfile;
}

/** 行业定制 WCAG AA（>= 4.5:1）色板定义。 */
export interface DesignPaletteSpec {
  id: string;
  label: string;
  primaryColor: string;
  accentColor: string;
  surfaceColor: string;
  textColor: string;
  neutralPalette: "slate" | "stone";
  rationale: string;
}

/** 14 套覆盖多细分行业、全量通过 WCAG AA（>= 5.0:1）校验的定制色板库。 */
export const DESIGN_PALETTE_LIBRARY: Record<string, DesignPaletteSpec> = {
  "valve-steel-crimson": {
    id: "valve-steel-crimson",
    label: "深海钢蓝 × 工业赤红",
    primaryColor: "#102C3C",
    accentColor: "#C13922",
    surfaceColor: "#F1F4F5",
    textColor: "#112D3E",
    neutralPalette: "slate",
    rationale: "主色 #102C3C（深海钢蓝）承担流体工程秩序感，强调色 #C13922（工业赤红）用于主行动点与选型高亮，满足 WCAG AA 对比度。",
  },
  "obsidian-cobalt": {
    id: "obsidian-cobalt",
    label: "曜石深蓝 × 精密钴蓝",
    primaryColor: "#0B132B",
    accentColor: "#1D4ED8",
    surfaceColor: "#F4F7FB",
    textColor: "#0F172A",
    neutralPalette: "slate",
    rationale: "深曜石蓝 #0B132B 与暗夜画布形成精密光学层次，精密钴蓝 #1D4ED8 在浅深双画布自动维持高对比可读性。",
  },
  "kinfolk-forest-bronze": {
    id: "kinfolk-forest-bronze",
    label: "静奢墨绿 × 古铜琥珀",
    primaryColor: "#1C2A24",
    accentColor: "#854D0E",
    surfaceColor: "#FBF9F5",
    textColor: "#1F2421",
    neutralPalette: "stone",
    rationale: "暖米画布 #FBF9F5 搭配深墨绿 #1C2A24 与古铜棕 #854D0E，烘托天然羊绒、有机棉与针织肌理温度。",
  },
  "aerospace-titanium-amber": {
    id: "aerospace-titanium-amber",
    label: "航空钛蓝 × 精密琥珀",
    primaryColor: "#162438",
    accentColor: "#B45309",
    surfaceColor: "#F3F6FA",
    textColor: "#101B2D",
    neutralPalette: "slate",
    rationale: "航空钛蓝 #162438 传达五轴切削与精密计量沉稳感，工业琥珀 #B45309（5.0:1）点亮关键公差与报价入口。",
  },
  "bess-graphite-emerald": {
    id: "bess-graphite-emerald",
    label: "储能深墨 × 能源翠绿",
    primaryColor: "#0D1F1C",
    accentColor: "#047857",
    surfaceColor: "#F0F7F5",
    textColor: "#0D2420",
    neutralPalette: "slate",
    rationale: "深墨绿黑 #0D1F1C 配高对比能源翠绿 #047857（5.5:1），呼应液冷储能柜与清洁电网装备属性。",
  },
  "clinical-teal-cyan": {
    id: "clinical-teal-cyan",
    label: "临床深青 × 无菌青蓝",
    primaryColor: "#0C4A52",
    accentColor: "#0E7490",
    surfaceColor: "#F4FAFB",
    textColor: "#0F292E",
    neutralPalette: "slate",
    rationale: "临床深青 #0C4A52 与洁净青蓝 #0E7490 兼具法规专业权威与无菌室通透呼吸感。",
  },
  "nordic-fjord-cobalt": {
    id: "nordic-fjord-cobalt",
    label: "北欧峡湾蓝 × 洁净天蓝",
    primaryColor: "#12355B",
    accentColor: "#0369A1",
    surfaceColor: "#F2F7FB",
    textColor: "#0F2640",
    neutralPalette: "slate",
    rationale: "北欧峡湾深蓝 #12355B 与空气洁净蓝 #0369A1（5.9:1）强化工业 HEPA 过滤与暖通工程清爽专业感。",
  },
  "pcba-indigo-teal": {
    id: "pcba-indigo-teal",
    label: "车规深靛 × 焊盘青绿",
    primaryColor: "#1B1F3B",
    accentColor: "#0F766E",
    surfaceColor: "#F4F6FA",
    textColor: "#161B33",
    neutralPalette: "slate",
    rationale: "深靛夜蓝 #1B1F3B 与阻焊青绿 #0F766E（5.5:1）契合车规 PCBA 与 SMT 精密装联工程语义。",
  },
  "activewear-obsidian-terracotta": {
    id: "activewear-obsidian-terracotta",
    label: "运动炭黑 × 暖陶活力橙",
    primaryColor: "#1C1917",
    accentColor: "#C2410C",
    surfaceColor: "#FAF6F2",
    textColor: "#1C1917",
    neutralPalette: "stone",
    rationale: "暖炭黑 #1C1917 搭配赤陶活力橙 #C2410C（5.2:1）与暖米画布，兼顾现代运动张力与时尚画册质感。",
  },
  "packaging-espresso-burgundy": {
    id: "packaging-espresso-burgundy",
    label: "礼盒黑檀 × 勃艮第红",
    primaryColor: "#291C22",
    accentColor: "#9F1239",
    surfaceColor: "#FAF7F8",
    textColor: "#23171D",
    neutralPalette: "stone",
    rationale: "黑檀深棕 #291C22 配勃艮第酒红 #9F1239（7.2:1），呈现高定礼盒与环保精装印刷的奢华工艺气质。",
  },
  "mineral-basalt-ochre": {
    id: "mineral-basalt-ochre",
    label: "玄武岩灰 × 窑烧赭红",
    primaryColor: "#2C2926",
    accentColor: "#9A3412",
    surfaceColor: "#F7F4EF",
    textColor: "#262320",
    neutralPalette: "stone",
    rationale: "玄武岩深灰 #2C2926 与窑烧赭土红 #9A3412（7.1:1）贴合建筑岩板与陶瓷饰面的矿物肌理美学。",
  },
  "roastery-walnut-copper": {
    id: "roastery-walnut-copper",
    label: "烘焙胡桃 × 锻铜焦糖",
    primaryColor: "#2E1F16",
    accentColor: "#A14B1A",
    surfaceColor: "#F9F5F0",
    textColor: "#281A12",
    neutralPalette: "stone",
    rationale: "深烘焙胡桃棕 #2E1F16 与锻铜焦糖 #A14B1A（5.8:1）呼应铸铁滚筒咖啡烘焙机械的温润重工质感。",
  },
  "roastery-espresso-sienna": {
    id: "roastery-espresso-sienna",
    label: "意式浓缩棕 × 焦糖赭铜",
    primaryColor: "#24160F",
    accentColor: "#9A3F14",
    surfaceColor: "#FAF5EE",
    textColor: "#21150F",
    neutralPalette: "stone",
    rationale: "浓缩烘焙深棕 #24160F 配焦糖赭铜 #9A3F14（6.4:1）与奶油暖纸底色，专属商用烘焙与饮品装备轮换方案。",
  },
  "optics-midnight-indigo": {
    id: "optics-midnight-indigo",
    label: "光学午夜蓝 × 镀膜靛紫",
    primaryColor: "#171738",
    accentColor: "#4338CA",
    surfaceColor: "#F5F6FC",
    textColor: "#141432",
    neutralPalette: "slate",
    rationale: "光学午夜蓝 #171738 配镜头镀膜靛紫 #4338CA（7.6:1），凸显远心镜头与机器视觉系统精密解析力。",
  },
  "heritage-navy-burgundy": {
    id: "heritage-navy-burgundy",
    label: "海军深蓝 × 经典酒红",
    primaryColor: "#172554",
    accentColor: "#9F1239",
    surfaceColor: "#F8F9FC",
    textColor: "#1E293B",
    neutralPalette: "slate",
    rationale: "海军深蓝 #172554 承载综合制造集团体量感，勃艮第红 #9F1239 构成克制高对比行动点视觉焦点。",
  },
};

const PALETTE_LIST = Object.values(DESIGN_PALETTE_LIBRARY);
const SUPPORTED_FONT_LOOKUP = new Map(SUPPORTED_GOOGLE_FONTS.map((f) => [f.toLowerCase(), f]));

/** 细分行业对应的默认正交设计语法配方（色板 + 字体配对 + 壳层微调 + 同族安全轮换池）。 */
interface SubVerticalGrammarRecipe {
  paletteId: string;
  typographyId: string;
  variationPalettes?: string[];
  variationTypographies?: string[];
  headerLayout?: HeaderLayout;
  footerLayout?: FooterLayout;
  heroVariant?: HeroVariant;
  surfaceMood?: SurfaceMood;
  heroCarousel?: boolean;
}

const SUB_VERTICAL_GRAMMAR: Partial<Record<CopySubVertical, SubVerticalGrammarRecipe>> = {
  "valve-fluid": {
    paletteId: "valve-steel-crimson",
    typographyId: "swiss-industrial",
  },
  "laser-photonics": {
    paletteId: "obsidian-cobalt",
    typographyId: "obsidian-precision",
  },
  "knitwear-atelier": {
    paletteId: "kinfolk-forest-bronze",
    typographyId: "kinfolk-editorial",
  },
  "cnc-machining": {
    paletteId: "aerospace-titanium-amber",
    typographyId: "monograph-merriweather",
    headerLayout: "split-enterprise",
    footerLayout: "enterprise-4col",
    heroVariant: "industrial-spec",
    surfaceMood: "industrial-grid",
    heroCarousel: false,
  },
  "new-energy-bess": {
    paletteId: "bess-graphite-emerald",
    typographyId: "engineered-outfit",
    headerLayout: "split-enterprise",
    footerLayout: "cta-banded",
    heroVariant: "bento-showcase",
    surfaceMood: "dark-tech",
    heroCarousel: false,
  },
  "medical-clean": {
    paletteId: "clinical-teal-cyan",
    typographyId: "clinical-clarity",
    headerLayout: "clean-floating",
    footerLayout: "cta-banded",
    heroVariant: "centered",
    surfaceMood: "clean-white",
    heroCarousel: false,
  },
  "filtration-hvac": {
    paletteId: "nordic-fjord-cobalt",
    typographyId: "architectural-manrope",
    headerLayout: "utility-industrial",
    footerLayout: "enterprise-4col",
    heroVariant: "industrial-spec",
    surfaceMood: "industrial-grid",
    heroCarousel: true,
  },
  "electronics-oem": {
    paletteId: "pcba-indigo-teal",
    typographyId: "datasheet-mono",
    headerLayout: "split-enterprise",
    footerLayout: "compact-3col",
    heroVariant: "split",
    surfaceMood: "industrial-grid",
    heroCarousel: false,
  },
  "activewear-odm": {
    paletteId: "activewear-obsidian-terracotta",
    typographyId: "atelier-instrument",
    headerLayout: "centered-editorial",
    footerLayout: "minimal-editorial",
    heroVariant: "editorial-fullbleed",
    surfaceMood: "warm-editorial",
    heroCarousel: false,
  },
  "packaging-oem": {
    paletteId: "packaging-espresso-burgundy",
    typographyId: "heritage-serif",
    headerLayout: "clean-floating",
    footerLayout: "enterprise-4col",
    heroVariant: "banner",
    surfaceMood: "clean-white",
    heroCarousel: true,
  },
  "architectural-materials": {
    paletteId: "mineral-basalt-ochre",
    typographyId: "craft-fraunces",
    headerLayout: "clean-floating",
    footerLayout: "minimal-editorial",
    heroVariant: "centered",
    surfaceMood: "warm-editorial",
    heroCarousel: false,
  },
  "food-beverage-machinery": {
    paletteId: "roastery-walnut-copper",
    typographyId: "journal-newsreader",
    variationPalettes: ["roastery-walnut-copper", "roastery-espresso-sienna"],
    variationTypographies: ["journal-newsreader"],
    headerLayout: "utility-industrial",
    footerLayout: "compact-3col",
    heroVariant: "banner",
    surfaceMood: "clean-white",
    heroCarousel: true,
  },
  "optics-vision": {
    paletteId: "optics-midnight-indigo",
    typographyId: "obsidian-precision",
    headerLayout: "split-enterprise",
    footerLayout: "cta-banded",
    heroVariant: "centered",
    surfaceMood: "dark-tech",
    heroCarousel: false,
  },
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function findTypographyPreset(id?: string): TypographyPreset | undefined {
  if (!id) return undefined;
  return TYPOGRAPHY_PRESETS.find((t) => t.id === id);
}

interface ArchetypeBlueprintSpec {
  id: string;
  conceptName: string;
  conceptTagline: string;
  designThesis: string;
  layoutRationale: string;
  colorRationale: string;
  typography: WebDesignArchitecture["typography"];
  designTokens: DesignTokens;
  preferredIndustryPages: IndustryPageKind[];
  enableFaqPage: boolean;
  navRationale: string;
  innerPageNotes: WebDesignArchitecture["inner_page_notes"];
  buildInnerPageLayouts: (signals: DesignDossierSignals, industryPages: IndustryPageKind[]) => Record<string, InnerPageLayout>;
  buildHomeArchitecture: (signals: DesignDossierSignals) => WebDesignArchitecture["home_architecture"];
}

/** 构造各原型差异化的可执行内页版式规则，驱动 about / product / category / contact / 专题页。 */
function buildArchetypeInnerPages(
  archetypeId: string,
  industryPages: IndustryPageKind[]
): Record<string, InnerPageLayout> {
  const layouts: Record<string, InnerPageLayout> = {};
  if (archetypeId === "swiss-technical-monograph") {
    layouts.about = {
      heroVariant: "industrial-spec",
      sections: ["HeroMetricsBlock", "MediaStoryBlock", "FactoryProofGalleryBlock", "ProcessTimelineBlock", "BrandLogoWallBlock", "RfqInquiryFormBlock"],
      accentTone: "tinted",
      introLayout: "technical-dossier",
    };
    layouts["product-detail"] = {
      heroVariant: "split",
      sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "FactoryProofGalleryBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts["category-index"] = {
      heroVariant: "split",
      sections: ["ProductShowcaseGridBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts.contact = {
      heroVariant: "split",
      sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
      accentTone: "default",
    };
  } else if (archetypeId === "obsidian-hardware-showcase") {
    layouts.about = {
      heroVariant: "centered",
      sections: ["HeroMetricsBlock", "MediaStoryBlock", "ProcessTimelineBlock", "FactoryProofGalleryBlock", "BrandLogoWallBlock", "RfqInquiryFormBlock"],
      accentTone: "dark",
      introLayout: "dark-stage",
    };
    layouts["product-detail"] = {
      heroVariant: "split",
      sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "CaseStudiesBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
      accentTone: "dark",
    };
    layouts["category-index"] = {
      heroVariant: "centered",
      sections: ["ProductShowcaseGridBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
      accentTone: "dark",
    };
    layouts.contact = {
      heroVariant: "centered",
      sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
      accentTone: "dark",
    };
  } else if (archetypeId === "kinfolk-textile-atelier") {
    layouts.about = {
      heroVariant: "editorial-fullbleed",
      sections: ["HeroMetricsBlock", "MediaStoryBlock", "FactoryProofGalleryBlock", "ProcessTimelineBlock", "TestimonialsBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
      introLayout: "editorial-story",
    };
    layouts["product-detail"] = {
      heroVariant: "split",
      sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "ProcessTimelineBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts["category-index"] = {
      heroVariant: "centered",
      sections: ["ProductShowcaseGridBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts.contact = {
      heroVariant: "centered",
      sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
      accentTone: "default",
    };
  } else if (archetypeId === "cleanroom-clinical-studio") {
    layouts.about = {
      heroVariant: "centered",
      sections: ["HeroMetricsBlock", "FeatureHighlightsBlock", "FactoryProofGalleryBlock", "ProcessTimelineBlock", "RfqInquiryFormBlock"],
      accentTone: "tinted",
      introLayout: "clinical-clean",
    };
    layouts["product-detail"] = {
      heroVariant: "split",
      sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "ResourceDownloadsBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts["category-index"] = {
      heroVariant: "centered",
      sections: ["ProductShowcaseGridBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts.contact = {
      heroVariant: "centered",
      sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
      accentTone: "default",
    };
  } else if (archetypeId === "architectural-components-matrix") {
    layouts.about = {
      heroVariant: "split",
      sections: ["HeroMetricsBlock", "FactoryProofGalleryBlock", "ProcessTimelineBlock", "BrandLogoWallBlock", "RfqInquiryFormBlock"],
      accentTone: "tinted",
      introLayout: "compact-spec",
    };
    layouts["product-detail"] = {
      heroVariant: "split",
      sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "FactoryProofGalleryBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts["category-index"] = {
      heroVariant: "split",
      sections: ["ProductShowcaseGridBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts.contact = {
      heroVariant: "split",
      sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
      accentTone: "default",
    };
  } else {
    layouts.about = {
      heroVariant: "banner",
      sections: ["HeroMetricsBlock", "MediaStoryBlock", "FactoryProofGalleryBlock", "BrandLogoWallBlock", "TestimonialsBlock", "RfqInquiryFormBlock"],
      accentTone: "tinted",
      introLayout: "flagship-monolith",
    };
    layouts["product-detail"] = {
      heroVariant: "split",
      sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "FactoryProofGalleryBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts["category-index"] = {
      heroVariant: "centered",
      sections: ["ProductShowcaseGridBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
    layouts.contact = {
      heroVariant: "split",
      sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
      accentTone: "default",
    };
  }

  for (const kind of industryPages) {
    if (kind === "quality") {
      layouts[kind] = {
        heroVariant: archetypeId === "obsidian-hardware-showcase" ? "centered" : "split",
        sections: ["HeroMetricsBlock", "BrandLogoWallBlock", "FactoryProofGalleryBlock", "ProcessTimelineBlock", "ResourceDownloadsBlock", "RfqInquiryFormBlock"],
        accentTone: archetypeId === "obsidian-hardware-showcase" ? "dark" : "tinted",
      };
    } else if (kind === "capability") {
      layouts[kind] = {
        heroVariant: archetypeId === "obsidian-hardware-showcase" ? "centered" : "split",
        sections: ["HeroMetricsBlock", "FeatureHighlightsBlock", "FactoryProofGalleryBlock", "ProcessTimelineBlock", "ResourceDownloadsBlock", "RfqInquiryFormBlock"],
        accentTone: archetypeId === "obsidian-hardware-showcase" ? "dark" : "tinted",
      };
    } else if (kind === "applications") {
      layouts[kind] = {
        heroVariant: archetypeId === "obsidian-hardware-showcase" ? "centered" : "split",
        sections: ["HeroMetricsBlock", "TopicIndexBlock", "CaseStudiesBlock", "RfqInquiryFormBlock"],
        accentTone: archetypeId === "obsidian-hardware-showcase" ? "dark" : "default",
      };
    } else if (kind === "fabrics-craft") {
      layouts[kind] = {
        heroVariant: archetypeId === "kinfolk-textile-atelier" ? "editorial-fullbleed" : "split",
        sections: ["HeroMetricsBlock", "TopicIndexBlock", "MediaStoryBlock", "FeatureHighlightsBlock", "RfqInquiryFormBlock"],
        accentTone: "default",
      };
    } else if (kind === "customization") {
      layouts[kind] = {
        heroVariant: archetypeId === "kinfolk-textile-atelier" ? "editorial-fullbleed" : "split",
        sections: ["HeroMetricsBlock", "ProcessTimelineBlock", "FeatureHighlightsBlock", "RfqInquiryFormBlock"],
        accentTone: "default",
      };
    } else if (kind === "sampling") {
      layouts[kind] = {
        heroVariant: "split",
        sections: ["HeroMetricsBlock", "BuyerFaqAccordionBlock", "ProcessTimelineBlock", "RfqInquiryFormBlock"],
        accentTone: "default",
      };
    }
  }
  return layouts;
}

/** 根据资料存在性动态筛选并装配首页区块顺序、隐藏列表、可嵌套容器与专属变体。 */
function buildSwissMonographHome(signals: DesignDossierSignals): WebDesignArchitecture["home_architecture"] {
  const sections = [
    "HeroMetricsBlock",
    "ProductShowcaseGridBlock",
    "ComparisonMatrixBlock",
    "CaseStudiesBlock",
    "FactoryProofGalleryBlock",
    "ResourceDownloadsBlock",
    "ProcessTimelineBlock",
    "RfqInquiryFormBlock",
  ];
  const hiddenBlocks = [
    "home:BrandLogoWallBlock",
    "home:FeatureHighlightsBlock",
    "home:CategoryMatrixBlock",
    "home:MediaStoryBlock",
    "home:TestimonialsBlock",
    "home:BuyerFaqAccordionBlock",
  ];
  const customBlocks: CustomBlockPlacement[] = [];
  if (signals.hasResources) {
    customBlocks.push({
      id: "designer-factory-downloads-split",
      pageType: "home",
      blockType: "SplitLayoutBlock",
      insertAfter: signals.hasCaseStudies ? "CaseStudiesBlock" : "ComparisonMatrixBlock",
      config: { ratio: "60-40" },
      slotBlocks: {
        left: ["FactoryProofGalleryBlock"],
        right: ["ResourceDownloadsBlock"],
      },
      presentation: { tone: "tinted" },
    });
  }
  const blockVariants: Record<string, BlockPresentation> = {
    "home:ProductShowcaseGridBlock": { variant: "compact-list", tone: "default", mediaRatio: "4:3" },
    "home:ComparisonMatrixBlock": { tone: "tinted" },
    "home:CaseStudiesBlock": { variant: "editorial-split", tone: "default" },
    "home:FactoryProofGalleryBlock": { variant: "split-showcase" },
    "home:ResourceDownloadsBlock": { variant: "table" },
    "home:ProcessTimelineBlock": { variant: "connected-rail", tone: "default" },
    "home:RfqInquiryFormBlock": { tone: "tinted" },
  };
  const narrativeSteps = [
    { title: "01 工业多图首屏", block_type: "HeroMetricsBlock", note: "高清产线与代表机型 + 4 项核心量化指标，首屏建立重工信任" },
    { title: "02 工程参数行产品目录", block_type: "ProductShowcaseGridBlock", note: "紧贴首屏呈现带交互筛选与关键参数的工程规格行目录" },
    ...(signals.hasSpecs
      ? [{ title: "03 型号规格对照矩阵", block_type: "ComparisonMatrixBlock", note: "等宽字体吸顶表头横向对比压力/口径/精度等核心参数" }]
      : []),
    ...(signals.hasCaseStudies
      ? [{ title: "04 标杆工况交付案例", block_type: "CaseStudiesBlock", note: "以图文分栏与量化结果佐证严苛工况运行可靠性" }]
      : []),
    signals.hasResources
      ? { title: "05 工厂实景 × 技术文档双栏 (60/40)", block_type: "SplitLayoutBlock", note: "左栏 60% 制造基地图集，右栏 40% 型录/CAD/认证下载，打破垂直堆叠" }
      : { title: "05 制造基地与资质实景", block_type: "FactoryProofGalleryBlock", note: "以 Bento 实景画廊展示车间设备与质量体系认证" },
    ...(signals.hasProcessSteps
      ? [{ title: "06 制造与检验流程轴", block_type: "ProcessTimelineBlock", note: "横向阶梯节点呈现铸造、机加工、试压与出厂验收节点" }]
      : []),
    { title: "07 工程询盘分栏卡", block_type: "RfqInquiryFormBlock", note: "结构化技术参数询盘表，承接高意向 B2B 采购转化" },
  ];
  return {
    sections,
    hidden_blocks: hiddenBlocks,
    custom_blocks: customBlocks,
    block_variants: blockVariants,
    narrative_steps: narrativeSteps,
  };
}

function buildObsidianHardwareHome(signals: DesignDossierSignals): WebDesignArchitecture["home_architecture"] {
  const sections = [
    "HeroMetricsBlock",
    "BrandLogoWallBlock",
    "ProductShowcaseGridBlock",
    "CaseStudiesBlock",
    "TestimonialsBlock",
    "BuyerFaqAccordionBlock",
    "RfqInquiryFormBlock",
  ];
  const hiddenBlocks = [
    "home:CategoryMatrixBlock",
    "home:FeatureHighlightsBlock",
    "home:ComparisonMatrixBlock",
    "home:FactoryProofGalleryBlock",
    "home:ProcessTimelineBlock",
    "home:MediaStoryBlock",
    "home:ResourceDownloadsBlock",
  ];
  const customBlocks: CustomBlockPlacement[] = [
    {
      id: "designer-tech-bento",
      pageType: "home",
      blockType: "BentoGridBlock",
      insertAfter: "ProductShowcaseGridBlock",
      presentation: { variant: "asymmetric" },
    },
  ];
  if (signals.hasTestimonials && signals.hasFaqs) {
    customBlocks.push({
      id: "designer-trust-faq-split",
      pageType: "home",
      blockType: "SplitLayoutBlock",
      insertAfter: signals.hasCaseStudies ? "CaseStudiesBlock" : "designer-tech-bento",
      config: { ratio: "50-50" },
      slotBlocks: {
        left: ["TestimonialsBlock"],
        right: ["BuyerFaqAccordionBlock"],
      },
    });
  }
  const blockVariants: Record<string, BlockPresentation> = {
    "home:ProductShowcaseGridBlock": {
      variant: "spec-cards",
      columns: signals.productsCount <= 2 ? "2" : "3",
      mediaRatio: "4:3",
    },
    "home:BentoGridBlock": { variant: "asymmetric" },
    "home:CaseStudiesBlock": { variant: "cards" },
    "home:TestimonialsBlock": { variant: "featured-quote" },
  };
  const narrativeSteps = [
    { title: "01 暗夜精密首屏", block_type: "HeroMetricsBlock", note: "关闭轮播，采用暗夜舞台直接呈现旗舰硬件与遥测参数" },
    ...(signals.hasPartnerBrands
      ? [{ title: "02 深色客户信任条", block_type: "BrandLogoWallBlock", note: "紧凑深色条带展示核心行业合作客户与认证背书" }]
      : []),
    { title: "03 旗舰硬件陈列网格", block_type: "ProductShowcaseGridBlock", note: "暗底硬科技产品卡片，聚焦高功率/高精度代表机型" },
    { title: "04 非对称能力拼盘 (BentoGrid)", block_type: "BentoGridBlock", note: "融合核心系列、产线指标与技术亮点，形成现代科技感视觉锚点" },
    ...(signals.hasCaseStudies
      ? [{ title: "05 产线节拍实证案例", block_type: "CaseStudiesBlock", note: "暗底高亮指标卡直观呈现良率、节拍与能耗提升实证" }]
      : []),
    signals.hasTestimonials && signals.hasFaqs
      ? { title: "06 买家证言 × 高频问答双栏 (50/50)", block_type: "SplitLayoutBlock", note: "左栏采购证言、右栏技术答疑并排消除采购异议" }
      : { title: "06 技术问答与信任背书", block_type: "BuyerFaqAccordionBlock", note: "收敛至单栏极简手风琴，快速解答集成与售后疑问" },
    { title: "07 极简居中技术询盘", block_type: "RfqInquiryFormBlock", note: "聚焦式暗夜表单，搭配顶部 CTA 转化带页脚闭环留资" },
  ];
  return {
    sections,
    hidden_blocks: hiddenBlocks,
    custom_blocks: customBlocks,
    block_variants: blockVariants,
    narrative_steps: narrativeSteps,
  };
}

function buildKinfolkEditorialHome(signals: DesignDossierSignals): WebDesignArchitecture["home_architecture"] {
  const sections = [
    "HeroMetricsBlock",
    "ProductShowcaseGridBlock",
    "MediaStoryBlock",
    "ProcessTimelineBlock",
    "TestimonialsBlock",
    "RfqInquiryFormBlock",
  ];
  const hiddenBlocks = [
    "home:BrandLogoWallBlock",
    "home:FeatureHighlightsBlock",
    "home:CategoryMatrixBlock",
    "home:ComparisonMatrixBlock",
    "home:FactoryProofGalleryBlock",
    "home:CaseStudiesBlock",
    "home:ResourceDownloadsBlock",
    "home:BuyerFaqAccordionBlock",
  ];
  if (!signals.hasStories) {
    const idx = hiddenBlocks.indexOf("home:FactoryProofGalleryBlock");
    if (idx >= 0) hiddenBlocks.splice(idx, 1);
    sections.splice(2, 0, "FactoryProofGalleryBlock");
  }
  const ratio: BlockPresentation["mediaRatio"] =
    signals.mediaProfile?.productOrientation === "landscape"
      ? "4:3"
      : signals.mediaProfile?.productOrientation === "square"
        ? "1:1"
        : signals.mediaProfile?.productOrientation === "none"
          ? "auto"
          : "3:4";
  const blockVariants: Record<string, BlockPresentation> = {
    "home:ProductShowcaseGridBlock": {
      variant: "lookbook-grid",
      columns: signals.productsCount <= 2 ? "2" : "3",
      mediaRatio: ratio,
      tone: "default",
    },
    "home:MediaStoryBlock": { variant: "split-right" },
    "home:FactoryProofGalleryBlock": { variant: "editorial-dossier", tone: "tinted" },
    "home:ProcessTimelineBlock": { variant: "vertical-editorial", tone: "default" },
    "home:TestimonialsBlock": { variant: "featured-quote", tone: "tinted" },
    "home:RfqInquiryFormBlock": { tone: "default" },
  };
  const narrativeSteps = [
    { title: "01 全幅静奢编辑部首屏", block_type: "HeroMetricsBlock", note: "居中衬线大标题叠印于全幅工坊大片之上，克制留白零广告噪点" },
    { title: "02 杂志画册成衣陈列", block_type: "ProductShowcaseGridBlock", note: "按实拍纵横比自动匹配画册卡片画幅，杜绝横图竖裁" },
    signals.hasStories
      ? { title: "03 工坊工艺全幅叙事", block_type: "MediaStoryBlock", note: "沉浸式纱线、针织机台与可持续认证深度图文叙事" }
      : { title: "03 制造工坊与可持续认证", block_type: "FactoryProofGalleryBlock", note: "以画廊卡片展示工坊实拍与 OEKO-TEX / GOTS 认证" },
    ...(signals.hasProcessSteps
      ? [{ title: "04 垂直打样与成衣流程", block_type: "ProcessTimelineBlock", note: "编辑部纵览时间线交代选纱、打样、大货与验货节奏" }]
      : []),
    ...(signals.hasTestimonials
      ? [{ title: "05 无框居中买手引语", block_type: "TestimonialsBlock", note: "杂志级大号衬线拉引语，强化海外独立设计师品牌背书" }]
      : []),
    { title: "06 舒缓居中打样预约", block_type: "RfqInquiryFormBlock", note: "大留白居中表单对接打样与 OEM/ODM 合作需求" },
  ];
  return {
    sections,
    hidden_blocks: hiddenBlocks,
    custom_blocks: [],
    block_variants: blockVariants,
    narrative_steps: narrativeSteps,
  };
}

function buildCleanroomClinicalHome(signals: DesignDossierSignals): WebDesignArchitecture["home_architecture"] {
  const sections = [
    "HeroMetricsBlock",
    "CategoryMatrixBlock",
    "FeatureHighlightsBlock",
    "ProductShowcaseGridBlock",
    "ResourceDownloadsBlock",
    "FactoryProofGalleryBlock",
    "BuyerFaqAccordionBlock",
    "RfqInquiryFormBlock",
  ];
  const hiddenBlocks = [
    "home:BrandLogoWallBlock",
    "home:ComparisonMatrixBlock",
    "home:ProcessTimelineBlock",
    "home:CaseStudiesBlock",
    "home:MediaStoryBlock",
    "home:TestimonialsBlock",
  ];
  const customBlocks: CustomBlockPlacement[] = [];
  if (signals.hasResources) {
    customBlocks.push({
      id: "designer-clinical-docs-split",
      pageType: "home",
      blockType: "SplitLayoutBlock",
      insertAfter: "ProductShowcaseGridBlock",
      config: { ratio: "40-60" },
      slotBlocks: {
        left: ["ResourceDownloadsBlock"],
        right: ["FactoryProofGalleryBlock"],
      },
      presentation: { tone: "tinted" },
    });
  }
  const blockVariants: Record<string, BlockPresentation> = {
    "home:CategoryMatrixBlock": { variant: "cards", tone: "tinted" },
    "home:FeatureHighlightsBlock": { variant: "numbered-editorial", tone: "default" },
    "home:ProductShowcaseGridBlock": { variant: "spec-cards", columns: "3", mediaRatio: "4:3", tone: "tinted" },
    "home:ResourceDownloadsBlock": { variant: "table" },
    "home:FactoryProofGalleryBlock": { variant: "split-showcase" },
    "home:BuyerFaqAccordionBlock": { tone: "default" },
    "home:RfqInquiryFormBlock": { tone: "tinted" },
  };
  const narrativeSteps = [
    { title: "01 居中洁净权威首屏", block_type: "HeroMetricsBlock", note: "居中大标题与悬浮胶囊顶栏相呼应，传递洁净、精密与可信赖气质" },
    { title: "02 横向滑动系列入口", block_type: "CategoryMatrixBlock", note: "轻盈圆角分类卡片带出全线产品结构" },
    { title: "03 编号编辑部核心优势", block_type: "FeatureHighlightsBlock", note: "大留白编号列表清晰拆解洁净度、合规认证与品控体系" },
    { title: "04 精选产品网格", block_type: "ProductShowcaseGridBlock", note: "干净悬浮投影卡片展示核验代表型号" },
    signals.hasResources
      ? { title: "05 合规文档 × 洁净车间双栏 (40/60)", block_type: "SplitLayoutBlock", note: "左栏认证与检验文档下载，右栏车间实景背书" }
      : { title: "05 洁净基地与资质图库", block_type: "FactoryProofGalleryBlock", note: "呈现合规生产环境与质量认证" },
    ...(signals.hasFaqs
      ? [{ title: "06 合规与交付常见问题", block_type: "BuyerFaqAccordionBlock", note: "单栏清爽问答消除审计与认证疑虑" }]
      : []),
    { title: "07 悬浮居中询盘卡", block_type: "RfqInquiryFormBlock", note: "简洁表单配合底部 CTA 转化带完成线索承接" },
  ];
  return {
    sections,
    hidden_blocks: hiddenBlocks,
    custom_blocks: customBlocks,
    block_variants: blockVariants,
    narrative_steps: narrativeSteps,
  };
}

function buildComponentsMatrixHome(signals: DesignDossierSignals): WebDesignArchitecture["home_architecture"] {
  const sections = [
    "HeroMetricsBlock",
    "ComparisonMatrixBlock",
    "ProductShowcaseGridBlock",
    "ProcessTimelineBlock",
    "FactoryProofGalleryBlock",
    "RfqInquiryFormBlock",
  ];
  const hiddenBlocks = [
    "home:BrandLogoWallBlock",
    "home:CategoryMatrixBlock",
    "home:FeatureHighlightsBlock",
    "home:CaseStudiesBlock",
    "home:MediaStoryBlock",
    "home:ResourceDownloadsBlock",
    "home:TestimonialsBlock",
    "home:BuyerFaqAccordionBlock",
  ];
  const customBlocks: CustomBlockPlacement[] = [
    {
      id: "designer-components-bento",
      pageType: "home",
      blockType: "BentoGridBlock",
      insertAfter: "ProductShowcaseGridBlock",
      presentation: { variant: "metrics-first", tone: "tinted" },
    },
  ];
  const ratio: BlockPresentation["mediaRatio"] =
    signals.mediaProfile?.productOrientation === "landscape"
      ? "4:3"
      : signals.mediaProfile?.productOrientation === "portrait"
        ? "3:4"
        : "1:1";
  const blockVariants: Record<string, BlockPresentation> = {
    "home:ComparisonMatrixBlock": { tone: "tinted" },
    "home:ProductShowcaseGridBlock": { variant: "compact-list", tone: "default", mediaRatio: ratio },
    "home:BentoGridBlock": { variant: "metrics-first", tone: "tinted" },
    "home:ProcessTimelineBlock": { variant: "grid", tone: "default" },
    "home:FactoryProofGalleryBlock": { variant: "mosaic", tone: "tinted" },
    "home:RfqInquiryFormBlock": { tone: "default" },
  };
  const narrativeSteps = [
    { title: "01 左右分栏精密参数首屏", block_type: "HeroMetricsBlock", note: "左置紧凑导航 + 等宽线框按钮，直奔工程规格与模具能力" },
    ...(signals.hasSpecs
      ? [{ title: "02 高密度紧凑选型表", block_type: "ComparisonMatrixBlock", note: "紧随首屏给出多型号公差、材质与尺寸对照矩阵" }]
      : []),
    { title: "03 精密零部件规格行", block_type: "ProductShowcaseGridBlock", note: "工整陈列 + 参数速览，适配高频 SKU 检索" },
    { title: "04 制造能力 Bento 矩阵", block_type: "BentoGridBlock", note: "整合系列分类、产线规模与核心工艺优势" },
    ...(signals.hasProcessSteps
      ? [{ title: "05 紧凑模具/量产工序卡", block_type: "ProcessTimelineBlock", note: "模块化卡片交代开模、注塑/机加与全检节拍" }]
      : []),
    { title: "06 工厂 Bento 实证画廊", block_type: "FactoryProofGalleryBlock", note: "设备、检测室与 ISO 体系集中核验" },
    { title: "07 工程图纸与报价表单", block_type: "RfqInquiryFormBlock", note: "分栏表单支持直接附上尺寸、材质与年需求量" },
  ];
  return {
    sections,
    hidden_blocks: hiddenBlocks,
    custom_blocks: customBlocks,
    block_variants: blockVariants,
    narrative_steps: narrativeSteps,
  };
}

function buildMonolithShowcaseHome(signals: DesignDossierSignals): WebDesignArchitecture["home_architecture"] {
  const sections = [
    "HeroMetricsBlock",
    "BrandLogoWallBlock",
    "CategoryMatrixBlock",
    "ProductShowcaseGridBlock",
    "MediaStoryBlock",
    "TestimonialsBlock",
    "RfqInquiryFormBlock",
  ];
  const hiddenBlocks = [
    "home:FeatureHighlightsBlock",
    "home:ComparisonMatrixBlock",
    "home:FactoryProofGalleryBlock",
    "home:ProcessTimelineBlock",
    "home:CaseStudiesBlock",
    "home:ResourceDownloadsBlock",
    "home:BuyerFaqAccordionBlock",
  ];
  if (!signals.hasStories) {
    const idx = hiddenBlocks.indexOf("home:FactoryProofGalleryBlock");
    if (idx >= 0) hiddenBlocks.splice(idx, 1);
    sections.splice(4, 0, "FactoryProofGalleryBlock");
  }
  const blockVariants: Record<string, BlockPresentation> = {
    "home:BrandLogoWallBlock": { tone: "default" },
    "home:CategoryMatrixBlock": { variant: "editorial-tiles", tone: "tinted" },
    "home:ProductShowcaseGridBlock": { variant: "spec-cards", columns: "3", mediaRatio: "4:3", tone: "default" },
    "home:MediaStoryBlock": { variant: "split-left", tone: "tinted" },
    "home:FactoryProofGalleryBlock": { variant: "split-showcase", tone: "tinted" },
    "home:TestimonialsBlock": { variant: "quotes-grid", tone: "default" },
    "home:RfqInquiryFormBlock": { tone: "tinted" },
  };
  const narrativeSteps = [
    { title: "01 权威通栏横幅首屏", block_type: "HeroMetricsBlock", note: "高对比横幅首屏，彰显国际制造集团格局" },
    ...(signals.hasPartnerBrands
      ? [{ title: "02 资质与全球伙伴卡片带", block_type: "BrandLogoWallBlock", note: "证书与国际合作背书卡片紧跟首屏建立第一信任" }]
      : []),
    { title: "03 全幅视觉叠字系列矩阵", block_type: "CategoryMatrixBlock", note: "高质感大图分类卡快速引导海外采购商进入目标产线" },
    { title: "04 精选产品陈列网格", block_type: "ProductShowcaseGridBlock", note: "三栏悬浮阴影产品卡兼顾信息完整与呼吸感" },
    signals.hasStories
      ? { title: "05 品牌与全球供应故事", block_type: "MediaStoryBlock", note: "图文分栏讲述全球交付体系与本地化响应能力" }
      : { title: "05 制造基地与品控图集", block_type: "FactoryProofGalleryBlock", note: "实景展示产能与质控保障" },
    ...(signals.hasTestimonials
      ? [{ title: "06 多区域买家实证评语墙", block_type: "TestimonialsBlock", note: "多栏海外采购评价构建跨洲际信任闭环" }]
      : []),
    { title: "07 国际采购分栏询盘", block_type: "RfqInquiryFormBlock", note: "结构化报价表单配合四栏企业页脚完成转化" },
  ];
  return {
    sections,
    hidden_blocks: hiddenBlocks,
    custom_blocks: [],
    block_variants: blockVariants,
    narrative_steps: narrativeSteps,
  };
}

/** 6 套真正异构的建筑级基础结构原型（作为正交设计语法的骨架基座）。 */
export const WEB_DESIGN_ARCHETYPES: readonly ArchetypeBlueprintSpec[] = [
  {
    id: "swiss-technical-monograph",
    conceptName: "瑞士精密工程专论 · Swiss Technical Monograph",
    conceptTagline: "重工流体与严苛工况设备的理性参数架构",
    designThesis:
      "借鉴瑞士国际主义平面与德国工业型录体系：以高对比深蓝与工业点缀建立克制的工程权威感，首页直接采用多图首屏、工程参数行目录、吸顶对照矩阵以及 60/40 工厂实景与技术文档双栏组合，把每一寸屏幕留给可验证的工程数据与交付证据。",
    layoutRationale:
      "采用工业双层页头（联络条+主导航）+ 多图轮播工业首屏 + 60/40 工厂与下载双栏容器 + 四栏全览页脚，并将高频技术能力与认证深度下沉至独立能力页与质量页。",
    colorRationale: DESIGN_PALETTE_LIBRARY["valve-steel-crimson"].rationale,
    typography: {
      heading_font: "Space Grotesk",
      body_font: "Inter",
      cjk_font: "Noto Sans SC",
      mono_font: "IBM Plex Mono",
    },
    designTokens: {
      primaryColor: "#102C3C",
      accentColor: "#C13922",
      surfaceColor: "#F1F4F5",
      neutralPalette: "slate",
      headingFont: "Space Grotesk",
      bodyFont: "Inter",
      textColor: "#112D3E",
      radius: "sharp",
      headerStyle: "light",
      headerLayout: "utility-industrial",
      footerLayout: "enterprise-4col",
      heroVariant: "industrial-spec",
      heroCarousel: true,
      cardStyle: "bordered",
      surfaceMood: "industrial-grid",
      density: "balanced",
      sectionRhythm: "alternating-tint",
      buttonStyle: "solid",
      mediaFrame: "framed-border",
      typographyMood: "geometric-bold",
    },
    preferredIndustryPages: ["capability", "quality"],
    enableFaqPage: true,
    navRationale: "面向严谨的 EPC 与工业采购工程师，保留「生产能力」「质量与认证」「常见问题」3 个深度查验入口，构成完整的工程型录导航。",
    innerPageNotes: {
      about: "配以工厂实景首屏、制造故事、车间图集、工艺轴与合作品牌墙，强化源头工厂可信度。",
      topic: "能力页与质量页均配置专属实景头图，并分别聚合核心优势、认证矩阵与技术资料下载中心。",
      product_detail: "突出多维量化规格参数表、工况应用与带产品上下文的快捷询盘入口。",
    },
    buildInnerPageLayouts: (_s, pages) => buildArchetypeInnerPages("swiss-technical-monograph", pages),
    buildHomeArchitecture: buildSwissMonographHome,
  },
  {
    id: "obsidian-hardware-showcase",
    conceptName: "暗夜硬件精密展厅 · Obsidian Hardware Showcase",
    conceptTagline: "面向激光光电、新能源储能与高端智造的暗色 Bento 旗舰体系",
    designThesis:
      "跳出传统白底外贸站套路，借鉴顶级硬件发布会与精密深色界面：在 #090E1A 曜石暗夜画布上点亮关键遥测参数，关闭陈旧轮播，改用非对称 Bento 或聚焦首屏、中段能力拼盘与 50/50 证言问答双栏，营造一眼可辨的高端科技装备品格。",
    layoutRationale:
      "采用深色左置导航企业顶栏（精炼主导航）+ 暗夜硬件首屏 + 中段 BentoGrid 能力拼盘 + 50/50 证言问答双栏 + 顶部转化带页脚。",
    colorRationale: DESIGN_PALETTE_LIBRARY["obsidian-cobalt"].rationale,
    typography: {
      heading_font: "Sora",
      body_font: "Inter",
      cjk_font: "Noto Sans SC",
      mono_font: "JetBrains Mono",
    },
    designTokens: {
      primaryColor: "#0B132B",
      accentColor: "#1D4ED8",
      surfaceColor: "#F4F7FB",
      neutralPalette: "slate",
      headingFont: "Sora",
      bodyFont: "Inter",
      textColor: "#0F172A",
      radius: "soft",
      headerStyle: "brand",
      headerLayout: "split-enterprise",
      footerLayout: "cta-banded",
      heroVariant: "bento-showcase",
      heroCarousel: false,
      cardStyle: "elevated",
      surfaceMood: "dark-tech",
      density: "balanced",
      sectionRhythm: "uniform",
      buttonStyle: "solid",
      mediaFrame: "framed-border",
      typographyMood: "geometric-bold",
    },
    preferredIndustryPages: ["applications"],
    enableFaqPage: false,
    navRationale: "坚持极简科技产品官网克制原则，顶栏仅保留 4 项核心导航（首页、产品、应用行业、关于我们），把 FAQ 无缝融入首页 50/50 转化双栏。",
    innerPageNotes: {
      about: "暗夜画布呈现智造基地首屏、产线故事与自动化工序，突出研发与交付实力。",
      topic: "应用行业页结合行业主题索引与实证交付案例卡片，直接对应产线集成场景。",
      product_detail: "暗底高亮硬件主视觉与等宽遥测规格表，强化精密仪器质感。",
    },
    buildInnerPageLayouts: (_s, pages) => buildArchetypeInnerPages("obsidian-hardware-showcase", pages),
    buildHomeArchitecture: buildObsidianHardwareHome,
  },
  {
    id: "kinfolk-textile-atelier",
    conceptName: "静奢暖调杂志画册 · Kinfolk Textile Atelier",
    conceptTagline: "面向时尚针织与服饰工坊的衬线留白编辑部架构",
    designThesis:
      "彻底摒弃冰冷工业风与参数表格堆砌，以独立设计杂志为标尺：采用暖米画布、高对比衬线标题与大留白呼吸节奏。首页精简为舒缓画册叙事——全幅静奢首屏、贴合实拍比例的画册陈列、工坊全幅故事、垂直工艺叙事与杂志拉引语。",
    layoutRationale:
      "采用对称居中画册页头（左右各 2 项导航环绕居中衬线品牌名）+ 全幅沉浸首屏（无轮播）+ 低噪画册叙事 + 极简画册页脚。",
    colorRationale: DESIGN_PALETTE_LIBRARY["kinfolk-forest-bronze"].rationale,
    typography: {
      heading_font: "Cormorant Garamond",
      body_font: "Source Sans 3",
      cjk_font: "Noto Serif SC",
    },
    designTokens: {
      primaryColor: "#1C2A24",
      accentColor: "#854D0E",
      surfaceColor: "#FBF9F5",
      neutralPalette: "stone",
      headingFont: "Cormorant Garamond",
      bodyFont: "Source Sans 3",
      textColor: "#1F2421",
      radius: "soft",
      headerStyle: "light",
      headerLayout: "centered-editorial",
      footerLayout: "minimal-editorial",
      heroVariant: "editorial-fullbleed",
      heroCarousel: false,
      catalogFinder: false,
      cardStyle: "flat",
      surfaceMood: "warm-editorial",
      density: "airy",
      sectionRhythm: "uniform",
      buttonStyle: "underline-editorial",
      mediaFrame: "edge-to-edge",
      typographyMood: "editorial-serif",
    },
    preferredIndustryPages: ["fabrics-craft"],
    enableFaqPage: false,
    navRationale: "顶栏严格收敛为 4 项（左右各 2 项形成黄金对称），保留「面料与工艺」专题页承载纱线与版型细节，避免工业菜单破坏画册气质。",
    innerPageNotes: {
      about: "以编辑部大留白节奏呈现工坊大片、可持续认证与打样工艺，传递独立品牌质感。",
      topic: "面料与工艺页配备工坊实拍头图、面料索引、制造故事与核心工艺亮点。",
      product_detail: "匹配实拍比例的成衣展示与克制材质规格排版，突出面料支数与打样起订体验。",
    },
    buildInnerPageLayouts: (_s, pages) => buildArchetypeInnerPages("kinfolk-textile-atelier", pages),
    buildHomeArchitecture: buildKinfolkEditorialHome,
  },
  {
    id: "cleanroom-clinical-studio",
    conceptName: "洁净医疗现代展馆 · Cleanroom Clinical Studio",
    conceptTagline: "面向洁净医疗、建筑材质与合规制造的通透悬浮体系",
    designThesis:
      "以北欧现代医疗与建筑材料展馆为设计原型：大面积通透画布配悬浮胶囊顶栏、居中大留白首屏、系列入口与 40/60 文档车间双栏，让采购审计与合规查验一目了然。",
    layoutRationale:
      "悬浮胶囊单层页头 + 居中聚焦首屏 + 系列滑动条 + 40/60 资料下载与车间图集双栏 + 顶部转化带页脚。",
    colorRationale: DESIGN_PALETTE_LIBRARY["clinical-teal-cyan"].rationale,
    typography: {
      heading_font: "Plus Jakarta Sans",
      body_font: "Inter",
      cjk_font: "Noto Sans SC",
    },
    designTokens: {
      primaryColor: "#0C4A52",
      accentColor: "#0E7490",
      surfaceColor: "#F4FAFB",
      neutralPalette: "slate",
      headingFont: "Plus Jakarta Sans",
      bodyFont: "Inter",
      textColor: "#0F292E",
      radius: "round",
      headerStyle: "light",
      headerLayout: "clean-floating",
      footerLayout: "cta-banded",
      heroVariant: "centered",
      heroCarousel: false,
      cardStyle: "elevated",
      surfaceMood: "clean-white",
      density: "airy",
      sectionRhythm: "alternating-tint",
      buttonStyle: "pill",
      mediaFrame: "studio-cutout",
      typographyMood: "modern-sans",
    },
    preferredIndustryPages: ["quality"],
    enableFaqPage: true,
    navRationale: "围绕合规采购路径，突出「质量与认证」与「常见问题」，顶栏清爽控制在 5 项以内。",
    innerPageNotes: {
      about: "干净卡片式工厂实景、体系认证与交付流程，凸显合规透明度。",
      topic: "质量与认证页融合证书墙、检验节点与检测报告下载列表。",
      product_detail: "柔和投影卡片搭配清晰规格表与合规 FAQ，降低审厂沟通门槛。",
    },
    buildInnerPageLayouts: (_s, pages) => buildArchetypeInnerPages("cleanroom-clinical-studio", pages),
    buildHomeArchitecture: buildCleanroomClinicalHome,
  },
  {
    id: "architectural-components-matrix",
    conceptName: "精密部件工程矩阵 · Architectural Components Matrix",
    conceptTagline: "面向高 SKU 零部件、模具与电子装联的紧凑检索架构",
    designThesis:
      "专为多型号零部件与电子装联打造的建筑感检索型录：等宽线框按钮与紧凑网格密度，首屏后即刻给出型号对照矩阵与规格行目录，帮助工程师 10 秒定位公差与匹配型号。",
    layoutRationale:
      "深色左置企业页头 + 左右分栏首屏 + 紧凑对照矩阵 + 规格行目录 + Bento 能力矩阵 + 紧凑三栏页脚。",
    colorRationale: DESIGN_PALETTE_LIBRARY["pcba-indigo-teal"].rationale,
    typography: {
      heading_font: "DM Sans",
      body_font: "IBM Plex Sans",
      cjk_font: "Noto Sans SC",
      mono_font: "IBM Plex Mono",
    },
    designTokens: {
      primaryColor: "#1E293B",
      accentColor: "#047857",
      surfaceColor: "#F4F7F6",
      neutralPalette: "slate",
      headingFont: "DM Sans",
      bodyFont: "IBM Plex Sans",
      textColor: "#1E293B",
      radius: "soft",
      headerStyle: "dark",
      headerLayout: "split-enterprise",
      footerLayout: "compact-3col",
      heroVariant: "split",
      heroCarousel: false,
      cardStyle: "bordered",
      surfaceMood: "industrial-grid",
      density: "compact",
      sectionRhythm: "high-contrast-bands",
      buttonStyle: "outline-mono",
      mediaFrame: "framed-border",
      typographyMood: "technical-mono",
    },
    preferredIndustryPages: ["capability"],
    enableFaqPage: true,
    navRationale: "以工程师选型效率为核心，导航收敛为产品目录、生产能力、关于我们与技术 FAQ。",
    innerPageNotes: {
      about: "紧凑呈现模具车间、CNC/检测设备与质量流程，信息密度高且条理清晰。",
      topic: "生产能力页聚焦产能指标、检测装备与规格下载。",
      product_detail: "高密度等宽参数表与快速询价联动，方便批量选型。",
    },
    buildInnerPageLayouts: (_s, pages) => buildArchetypeInnerPages("architectural-components-matrix", pages),
    buildHomeArchitecture: buildComponentsMatrixHome,
  },
  {
    id: "atelier-monolith-showcase",
    conceptName: "国际工贸权威旗舰 · Atelier Monolith Showcase",
    conceptTagline: "面向高定包装、商用机械与综合制造集团的衬线高对比旗舰架构",
    designThesis:
      "以欧洲制造集团年报与现代出海品牌官网为灵感：高对比节律与衬线标题结合通栏横幅首屏、全幅叠字系列卡与多区域采购评语，兼具集团体量感与高端审美。",
    layoutRationale:
      "悬浮单层浅色顶栏 + 通栏轮播横幅首屏 + 资质伙伴卡片带 + 叠字视觉系列矩阵 + 图文故事 + 四栏企业页脚。",
    colorRationale: DESIGN_PALETTE_LIBRARY["heritage-navy-burgundy"].rationale,
    typography: {
      heading_font: "Playfair Display",
      body_font: "Inter",
      cjk_font: "Noto Serif SC",
    },
    designTokens: {
      primaryColor: "#172554",
      accentColor: "#9F1239",
      surfaceColor: "#F8F9FC",
      neutralPalette: "slate",
      headingFont: "Playfair Display",
      bodyFont: "Inter",
      textColor: "#1E293B",
      radius: "soft",
      headerStyle: "light",
      headerLayout: "clean-floating",
      footerLayout: "enterprise-4col",
      heroVariant: "banner",
      heroCarousel: true,
      cardStyle: "elevated",
      surfaceMood: "clean-white",
      density: "balanced",
      sectionRhythm: "high-contrast-bands",
      buttonStyle: "solid",
      mediaFrame: "edge-to-edge",
      typographyMood: "editorial-serif",
    },
    preferredIndustryPages: ["applications"],
    enableFaqPage: false,
    navRationale: "顶栏保持 4 项克制结构（首页、产品、应用场景、关于我们），把重点留给首屏转化与多系列入口。",
    innerPageNotes: {
      about: "衬线标题与高对比区块交替呈现企业发展沿革、制造基地与全球市场版图。",
      topic: "应用场景页将应用行业索引与典型客户交付案例并置展示。",
      product_detail: "均衡展示产品图、结构化规格与全球出口交付保障。",
    },
    buildInnerPageLayouts: (_s, pages) => buildArchetypeInnerPages("atelier-monolith-showcase", pages),
    buildHomeArchitecture: buildMonolithShowcaseHome,
  },
];

const DEFAULT_LOCALE_NAV = {
  zh: { home: "首页", products: "产品中心", about: "关于我们", faq: "常见问题" },
  en: { home: "Home", products: "Products", about: "About Us", faq: "FAQ" },
  vi: { home: "Trang chủ", products: "Sản phẩm", about: "Về chúng tôi", faq: "Hỏi đáp" },
};

/** 从建站向导请求或完整企业档案提取无隐私的结构信号（含细分垂直领域与 Stage 1.5 MediaProfile）。 */
function extractSignals(
  input: WebDesignArchitectRequest & { dossier?: EnterpriseDossier; mediaProfile?: MediaProfile }
): DesignDossierSignals {
  const dossier = input.dossier;
  const draft = input.materials;
  const locales = dossier?.locales ?? input.locales ?? ["en", "zh"];
  const defaultLocale = dossier?.defaultLocale ?? locales[0] ?? "en";
  const brandEn =
    dossier?.brandName.en ??
    input.brand_en?.trim() ??
    draft?.brandName.en ??
    input.slug ??
    "Enterprise";
  const brandZh =
    dossier?.brandName.zh ??
    input.brand_zh?.trim() ??
    draft?.brandName.zh ??
    brandEn;
  const products = dossier?.products ?? draft?.products ?? [];
  const categories = dossier?.categories ?? draft?.categories ?? [];
  const corpus = [
    brandEn,
    brandZh,
    dossier?.legalName ?? draft?.legalName ?? "",
    input.slug ?? "",
    ...Object.values(dossier?.companyProfile?.summary ?? draft?.companyProfile?.summary ?? {}),
    ...categories.flatMap((c) => Object.values(c.names)),
    ...products.slice(0, 12).flatMap((p) => [...Object.values(p.names), ...p.applications]),
  ]
    .join(" ")
    .toLowerCase();

  const detectedIndustry: IndustryKind =
    input.industry ??
    dossier?.industry ??
    draft?.industry ??
    (dossier
      ? detectDossierIndustry(dossier)
      : /服装|针织|鞋|面料|羊绒|服饰|apparel|knitwear|garment|textile|fashion|footwear|yoga|sportswear|activewear/.test(corpus)
        ? "apparel"
        : /过滤|模具|注塑|连接器|传感器|五金|紧固件|pcba|filter|mould|mold|connector|component|hardware/.test(corpus)
          ? "components"
          : /阀门|激光|数控|自动化|机械|设备|机床|光电|泵|烘焙|储能|valve|laser|photon|cnc|machinery|automation|robot|industrial|roaster|bess/.test(corpus)
            ? "industrial"
            : "general");

  const subVertical: CopySubVertical = dossier
    ? detectCopySubVertical(dossier)
    : /医疗|无菌|ivd|medical|sterile|clinical/.test(corpus)
      ? "medical-clean"
      : /礼盒|包装|packaging|gift box|fsc/.test(corpus)
        ? "packaging-oem"
        : /岩板|陶瓷|瓷砖|ceramic|porcelain|slab|stone/.test(corpus)
          ? "architectural-materials"
          : /咖啡烘焙|烘焙机|roaster|roastery|food machinery/.test(corpus)
            ? "food-beverage-machinery"
            : /储能|bess|battery rack|microgrid/.test(corpus)
              ? "new-energy-bess"
              : /远心镜头|机器视觉|telecentric|optics/.test(corpus)
                ? "optics-vision"
                : /激光|光电|laser|photon/.test(corpus)
                  ? "laser-photonics"
                  : /阀门|valve|actuator|pipeline/.test(corpus)
                    ? "valve-fluid"
                    : /五轴|数控|cnc|machin/.test(corpus)
                      ? "cnc-machining"
                      : /过滤|hepa|hvac|filter/.test(corpus)
                        ? "filtration-hvac"
                        : /pcba|smt|connector|electronics/.test(corpus)
                          ? "electronics-oem"
                          : /运动服|瑜伽|activewear|sportswear/.test(corpus)
                            ? "activewear-odm"
                            : /羊绒|针织|knitwear|cashmere|atelier/.test(corpus)
                              ? "knitwear-atelier"
                              : "default";

  const availPages: IndustryPageKind[] = dossier
    ? availableIndustryPages(dossier, detectedIndustry)
    : detectedIndustry === "apparel"
      ? ["fabrics-craft", "customization", "sampling", "capability"]
      : detectedIndustry === "industrial"
        ? ["capability", "quality", "applications", "customization"]
        : ["capability", "quality", "applications"];

  return {
    industry: detectedIndustry,
    subVertical,
    brandEn,
    brandZh,
    slugSeed: dossier?.tenantId ?? input.slug ?? brandEn,
    corpus,
    locales,
    defaultLocale,
    productsCount: products.length,
    categoriesCount: categories.length,
    hasSpecs: products.some((p) => p.specs.length > 0),
    hasFactoryMedia: ((dossier?.factoryMedia ?? draft?.factoryMedia)?.length ?? 0) > 0,
    hasPartnerBrands: ((dossier?.partnerBrands ?? draft?.partnerBrands)?.length ?? 0) > 0,
    hasProcessSteps: ((dossier?.processSteps ?? draft?.processSteps)?.length ?? 0) > 0,
    hasCaseStudies: ((dossier?.caseStudies ?? draft?.caseStudies)?.length ?? 0) > 0,
    hasResources: ((dossier?.resources ?? draft?.resources)?.length ?? 0) > 0,
    hasTestimonials: ((dossier?.testimonials ?? draft?.testimonials)?.length ?? 0) > 0,
    hasStories: ((dossier?.stories ?? draft?.stories)?.length ?? 0) > 0,
    hasFaqs: products.some((p) => p.faqs.length > 0),
    availableIndustryPages: availPages,
    mediaProfile: input.mediaProfile,
  };
}

/** 判断企业是否属于重工业/机械设备范畴（防止 variation_index 轮换误配纺织画册原型）。 */
function isHeavyIndustrialMachinery(signals: DesignDossierSignals): boolean {
  return (
    signals.subVertical === "food-beverage-machinery" ||
    signals.subVertical === "valve-fluid" ||
    signals.subVertical === "cnc-machining" ||
    signals.subVertical === "new-energy-bess" ||
    signals.subVertical === "filtration-hvac" ||
    signals.subVertical === "laser-photonics"
  );
}

/** 按企业信号、细分行业与管理员创意简报对 6 大骨架原型排序，彻底修复 `/\bmono\b/` 词边界、`hasStories` 偏斜与重工防错配。 */
function rankArchetypes(
  signals: DesignDossierSignals,
  brief?: string
): ArchetypeBlueprintSpec[] {
  const b = (brief ?? "").toLowerCase().replace(/不要轮播|关闭轮播|no carousel/g, "");
  const c = signals.corpus;
  const heavyMachinery = isHeavyIndustrialMachinery(signals);
  const briefExplicitlyEditorialTextile = /kinfolk|lookbook|textile|服饰|针织|时尚|画册/.test(b);
  const isHvacEquipment =
    signals.subVertical === "filtration-hvac" &&
    (signals.industry === "industrial" ||
      /\b(?:hvac|ahu|erv|heat\s*recovery|ventilation|nordic)\b|暖通|热回收|新风|机组/.test(c));
  const isCleanroomFilterComponent =
    signals.subVertical === "filtration-hvac" &&
    !isHvacEquipment &&
    /\b(?:cleanroom|clean\s*room)\b|洁净|净化/.test(c);

  const scoreFor = (spec: ArchetypeBlueprintSpec): number => {
    let score = 0;

    // 1. 管理员创意简报（修复 /\bmono\b/ 词边界避免 "monolith" 误劫持 + 防止 "warm" 将重工机械塞进纺织原型）
    if (b) {
      if (spec.id === "obsidian-hardware-showcase" && /暗黑|暗夜|深色|科技|光电|激光|bento|linear|apple|dark|obsidian|tech|futuristic/.test(b)) score += 60;
      if (
        spec.id === "kinfolk-textile-atelier" &&
        (briefExplicitlyEditorialTextile ||
          (!heavyMachinery && /极简|杂志|衬线|静奢|留白|暖调|editorial|minimal|luxury|warm|serif/.test(b)))
      ) {
        score += 60;
      }
      if (spec.id === "swiss-technical-monograph" && /瑞士|重工|工业|阀门|参数|工程|下载|swiss|industrial|valve|technical|monograph|heavy/.test(b)) score += 60;
      if (spec.id === "cleanroom-clinical-studio" && /洁净|医疗|清爽|胶囊|悬浮|临床|白底|clean|medical|clinical|floating|pill|airy/.test(b)) score += 60;
      if (spec.id === "architectural-components-matrix" && /精密|部件|模具|紧凑|矩阵|电子|等宽|\b(?:component|matrix|compact|mono|mould|pcb|pcba)\b/.test(b)) score += 60;
      if (spec.id === "atelier-monolith-showcase" && /集团|工贸|权威|红蓝|横幅|出海|旗舰|\b(?:monolith|flagship|global|heritage|burgundy)\b/.test(b)) score += 60;
    }

    // 2. 细分行业优先路由（权重高于通用大行业 +16 词项，确保 10 类异构行业与 components 细分精准散开到最匹配骨架）
    if (spec.id === "obsidian-hardware-showcase") {
      if (signals.subVertical === "laser-photonics" || signals.subVertical === "new-energy-bess" || signals.subVertical === "optics-vision") score += 64;
      else if (/激光|光电|光纤|光学|半导体|机器人|储能|laser|photon|optic|lidar|robot|semiconductor|bess/.test(c)) score += 42;
      else if (signals.industry === "industrial") score += 14;
    }
    if (spec.id === "swiss-technical-monograph") {
      if (signals.subVertical === "valve-fluid" || signals.subVertical === "cnc-machining" || isHvacEquipment) score += 64;
      else if (/阀门|阀体|流体|泵|管线|化工|石化|重工|电站|valve|pipeline|actuator|flow|process|heavy|cnc/.test(c)) score += 44;
      else if (signals.industry === "industrial") score += 26;
    }
    if (spec.id === "kinfolk-textile-atelier") {
      if (signals.subVertical === "activewear-odm" || signals.subVertical === "knitwear-atelier" || signals.industry === "apparel") {
        score += 64;
      }
      if (/羊绒|针织|棉麻|时装|成衣|纱线|工坊|运动服|knitwear|cashmere|atelier|textile|apparel|fashion|activewear/.test(c)) score += 18;
      if (heavyMachinery && !briefExplicitlyEditorialTextile) score -= 50;
    }
    if (spec.id === "cleanroom-clinical-studio") {
      if (signals.subVertical === "medical-clean" || signals.subVertical === "architectural-materials" || isCleanroomFilterComponent) score += 64;
      else if (/医疗|临床|洁净|净化|无菌|环保|medical|cleanroom|biotech|sterile/.test(c)) score += 42;
      else if (signals.industry === "general") score += 16;
    }
    if (spec.id === "architectural-components-matrix") {
      if (signals.subVertical === "electronics-oem") score += 64;
      else if (signals.industry === "components") score += 40;
      if (/模具|注塑|紧固|轴承|连接器|线束|五金|pcba|mould|mold|fastener|bearing|connector/.test(c)) score += 16;
    }
    if (spec.id === "atelier-monolith-showcase") {
      if (signals.subVertical === "packaging-oem" || signals.subVertical === "food-beverage-machinery") score += 64;
      else if (signals.industry === "general") score += 30;
      if (/集团|国际|贸易|包装|礼盒|烘焙|家具|综合|group|global|supply|export|trading|packaging|roaster/.test(c)) score += 16;
    }

    // 3. 对称资料丰富度微调（修复原 hasStories 仅偏斜纺织原型的不对称加分）
    if (spec.id === "swiss-technical-monograph" && signals.hasResources && signals.hasSpecs) score += 6;
    if (spec.id === "obsidian-hardware-showcase" && signals.hasCaseStudies && signals.hasTestimonials) score += 6;
    if (spec.id === "kinfolk-textile-atelier" && signals.hasStories && signals.industry === "apparel") score += 6;
    if (spec.id === "atelier-monolith-showcase" && signals.hasStories && signals.industry !== "apparel") score += 6;

    return score;
  };

  return [...WEB_DESIGN_ARCHETYPES].sort((a, bSpec) => scoreFor(bSpec) - scoreFor(a));
}

/** 内容驱动动态首页区块编排器：依据企业实际核验资产与行业硬规，保留丰富的信任区块并适配媒体画幅。 */
function composeContentDrivenHome(
  baseHome: WebDesignArchitecture["home_architecture"],
  signals: DesignDossierSignals,
  tokens: DesignTokens
): { home: WebDesignArchitecture["home_architecture"]; contentDrivenSections: string[] } {
  const sections = [...baseHome.sections];
  const hidden = new Set(baseHome.hidden_blocks);
  const customBlocks = structuredClone(baseHome.custom_blocks);
  const blockVariants = structuredClone(baseHome.block_variants);
  const narrativeSteps = structuredClone(baseHome.narrative_steps);
  const contentDrivenSections: string[] = [];

  const unhideAndInsert = (blockType: string, insertBefore = "RfqInquiryFormBlock", variant?: BlockPresentation) => {
    hidden.delete(blockType);
    hidden.delete(`home:${blockType}`);
    if (!sections.includes(blockType)) {
      const idx = sections.indexOf(insertBefore);
      if (idx >= 0) sections.splice(idx, 0, blockType);
      else sections.push(blockType);
    }
    if (variant && !blockVariants[`home:${blockType}`]) {
      blockVariants[`home:${blockType}`] = variant;
    }
    contentDrivenSections.push(blockType);
  };

  // 1. P0 行业硬规：components 站点且具备规格数据时，初始架构绝不隐藏 ComparisonMatrixBlock（根治 4/10 无谓返工）
  if (signals.industry === "components" && signals.hasSpecs) {
    hidden.delete("ComparisonMatrixBlock");
    hidden.delete("home:ComparisonMatrixBlock");
    const rest = sections.filter((s) => s !== "ComparisonMatrixBlock");
    const heroIdx = rest.indexOf("HeroMetricsBlock");
    rest.splice(heroIdx + 1, 0, "ComparisonMatrixBlock");
    sections.splice(0, sections.length, ...rest);
    if (!blockVariants["home:ComparisonMatrixBlock"]) {
      blockVariants["home:ComparisonMatrixBlock"] = { tone: tokens.surfaceMood === "dark-tech" ? "default" : "tinted" };
    }
    contentDrivenSections.push("ComparisonMatrixBlock");
  }

  // 2. P1 内容驱动：企业真实拥有已核验的案例、文档、证言、制造故事时，保留展示而非被静态原型丢弃（修复 kestrel-cnc 丢失 8 项资产）
  if (signals.hasCaseStudies) {
    unhideAndInsert("CaseStudiesBlock", "RfqInquiryFormBlock", {
      variant: tokens.surfaceMood === "dark-tech" ? "cards" : "editorial-split",
      tone: "default",
    });
  }
  if (signals.hasResources) {
    unhideAndInsert("ResourceDownloadsBlock", "RfqInquiryFormBlock", { variant: "table" });
  }
  if (signals.hasTestimonials) {
    unhideAndInsert("TestimonialsBlock", "RfqInquiryFormBlock", {
      variant: tokens.surfaceMood === "warm-editorial" ? "featured-quote" : "quotes-grid",
    });
  }
  if (signals.hasStories && sections.length < 10) {
    unhideAndInsert("MediaStoryBlock", "RfqInquiryFormBlock", { variant: "split-left" });
  }

  // 3. P0 Stage 1.5 MediaProfile 画幅与无图感知适配（同步约束首页与分类页，杜绝 warm-editorial 在分类页回退 lookbook-grid 3:4 裁切横图）
  const mp = signals.mediaProfile;
  const showcaseVariant: BlockPresentation = { ...(blockVariants["home:ProductShowcaseGridBlock"] ?? {}) };
  const categoryShowcaseVariant: BlockPresentation = {
    ...(blockVariants["category-index:ProductShowcaseGridBlock"] ?? {}),
  };
  if (mp) {
    if (mp.uniqueRealPhotos === 0) {
      // 0 实拍图站点自动采用文本/规格优先紧凑行列表，避免空图片卡片洞
      showcaseVariant.variant = "compact-list";
      showcaseVariant.mediaRatio = "auto";
      categoryShowcaseVariant.variant = "compact-list";
      categoryShowcaseVariant.mediaRatio = "auto";
      blockVariants["category-index:ProductShowcaseGridBlock"] = categoryShowcaseVariant;
    } else if (mp.productOrientation === "landscape" || (mp.dominantProductRatio !== null && mp.dominantProductRatio >= 1.1)) {
      // 横幅实拍图绝不允许分配 3:4 竖框或 lookbook-grid 竖卡（根治首页及分类页 43.8% 裁切阻断）
      if (!showcaseVariant.mediaRatio || showcaseVariant.mediaRatio === "3:4") {
        showcaseVariant.mediaRatio = "4:3";
      }
      if (showcaseVariant.variant === "lookbook-grid") {
        showcaseVariant.variant = "spec-cards";
      }
      categoryShowcaseVariant.mediaRatio = "4:3";
      if (!categoryShowcaseVariant.variant || categoryShowcaseVariant.variant === "lookbook-grid") {
        categoryShowcaseVariant.variant = "spec-cards";
      }
      blockVariants["category-index:ProductShowcaseGridBlock"] = categoryShowcaseVariant;
    } else if (mp.productOrientation === "portrait") {
      showcaseVariant.mediaRatio = "3:4";
      categoryShowcaseVariant.mediaRatio = "3:4";
      blockVariants["category-index:ProductShowcaseGridBlock"] = categoryShowcaseVariant;
    } else if (mp.productOrientation === "square") {
      showcaseVariant.mediaRatio = "1:1";
      categoryShowcaseVariant.mediaRatio = "1:1";
      blockVariants["category-index:ProductShowcaseGridBlock"] = categoryShowcaseVariant;
    }
    blockVariants["home:ProductShowcaseGridBlock"] = showcaseVariant;
  }

  return {
    home: {
      sections,
      hidden_blocks: [...hidden],
      custom_blocks: customBlocks,
      block_variants: blockVariants,
      narrative_steps: narrativeSteps,
    },
    contentDrivenSections: [...new Set(contentDrivenSections)],
  };
}

/** 为站点解析正交可组合的色板、字体配对与壳层策略。 */
function resolveComposableGrammar(
  spec: ArchetypeBlueprintSpec,
  signals: DesignDossierSignals,
  variationIndex: number
): {
  palette: DesignPaletteSpec;
  typography: TypographyPreset;
  recipe?: SubVerticalGrammarRecipe;
} {
  const recipe = SUB_VERTICAL_GRAMMAR[signals.subVertical];
  const basePalette =
    (recipe?.paletteId && DESIGN_PALETTE_LIBRARY[recipe.paletteId]) ||
    PALETTE_LIST[hashSeed(`${signals.slugSeed}:${signals.subVertical}`) % PALETTE_LIST.length];

  // 当 variationIndex > 0 时优先使用同行业色板/字体安全轮换池，避免串色或跨行业撞脸（如烘焙机撞光学靛蓝）
  const paletteIdx = PALETTE_LIST.findIndex((p) => p.id === basePalette.id);
  const variationPaletteId =
    recipe?.variationPalettes?.length
      ? recipe.variationPalettes[variationIndex % recipe.variationPalettes.length]
      : undefined;
  const palette =
    (variationPaletteId && DESIGN_PALETTE_LIBRARY[variationPaletteId]) ||
    (variationIndex > 0 && paletteIdx >= 0
      ? PALETTE_LIST[(paletteIdx + variationIndex) % PALETTE_LIST.length]
      : basePalette);

  const defaultTypo =
    findTypographyPreset(recipe?.typographyId) ??
    TYPOGRAPHY_PRESETS.find((t) => t.headingFont === spec.typography.heading_font) ??
    TYPOGRAPHY_PRESETS[hashSeed(signals.slugSeed) % TYPOGRAPHY_PRESETS.length];
  const typoIdx = TYPOGRAPHY_PRESETS.findIndex((t) => t.id === defaultTypo.id);
  const variationTypoId =
    recipe?.variationTypographies?.length
      ? recipe.variationTypographies[variationIndex % recipe.variationTypographies.length]
      : undefined;
  const typography =
    (variationTypoId && findTypographyPreset(variationTypoId)) ||
    (variationIndex > 0 && typoIdx >= 0
      ? TYPOGRAPHY_PRESETS[(typoIdx + variationIndex) % TYPOGRAPHY_PRESETS.length]
      : defaultTypo);

  return { palette, typography, recipe };
}

/** 构造基于可组合设计语法、MediaProfile、创意简报与色板覆写的完整架构方案。 */
function materializeArchetype(
  spec: ArchetypeBlueprintSpec,
  signals: DesignDossierSignals,
  variationIndex: number,
  options: {
    primaryColor?: string;
    accentColor?: string;
    surfaceColor?: string;
    headingFont?: string;
    bodyFont?: string;
    headerLayout?: HeaderLayout;
    footerLayout?: FooterLayout;
    heroVariant?: HeroVariant;
    surfaceMood?: SurfaceMood;
    paletteFamily?: string;
    brief?: string;
  }
): WebDesignArchitecture {
  const tokens: DesignTokens = structuredClone(spec.designTokens);
  const { palette: resolvedPalette, typography: resolvedTypo, recipe } = resolveComposableGrammar(
    spec,
    signals,
    variationIndex
  );

  // 对非默认轮换时的显式细分行业套用正交色板、字体与壳层微调（同时保真 3 大旗舰测试站原样）
  const palette =
    (options.paletteFamily && DESIGN_PALETTE_LIBRARY[options.paletteFamily]) || resolvedPalette;
  const preserveArchetypePalette =
    signals.subVertical === "default" && variationIndex === 0 && !options.paletteFamily;

  if (!preserveArchetypePalette) {
    tokens.primaryColor = palette.primaryColor;
    tokens.accentColor = palette.accentColor;
    tokens.surfaceColor = palette.surfaceColor;
    tokens.textColor = palette.textColor;
    tokens.neutralPalette = palette.neutralPalette;

    tokens.headingFont = resolvedTypo.headingFont;
    tokens.bodyFont = resolvedTypo.bodyFont;
    tokens.typographyMood = resolvedTypo.typographyMood;

    if (recipe && variationIndex === 0) {
      const skipIndustrialShellOverride =
        signals.subVertical === "filtration-hvac" && spec.id === "cleanroom-clinical-studio";
      if (!skipIndustrialShellOverride) {
        if (recipe.headerLayout) tokens.headerLayout = recipe.headerLayout;
        if (recipe.footerLayout) tokens.footerLayout = recipe.footerLayout;
        if (recipe.heroVariant) tokens.heroVariant = recipe.heroVariant;
        if (recipe.surfaceMood) tokens.surfaceMood = recipe.surfaceMood;
        if (typeof recipe.heroCarousel === "boolean") tokens.heroCarousel = recipe.heroCarousel;
      }
    }
  }

  // LLM 或显式外部覆写
  if (options.headerLayout) tokens.headerLayout = options.headerLayout;
  if (options.footerLayout) tokens.footerLayout = options.footerLayout;
  if (options.heroVariant) tokens.heroVariant = options.heroVariant;
  if (options.surfaceMood) tokens.surfaceMood = options.surfaceMood;
  if (options.surfaceColor) tokens.surfaceColor = options.surfaceColor;

  const validHeading = options.headingFont ? SUPPORTED_FONT_LOOKUP.get(options.headingFont.toLowerCase()) : undefined;
  const validBody = options.bodyFont ? SUPPORTED_FONT_LOOKUP.get(options.bodyFont.toLowerCase()) : undefined;
  if (validHeading) tokens.headingFont = validHeading;
  if (validBody) tokens.bodyFont = validBody;
  if (tokens.headingFont === tokens.bodyFont) {
    tokens.bodyFont = tokens.headingFont === "Inter" ? "IBM Plex Sans" : "Inter";
  }

  if (options.primaryColor) {
    tokens.primaryColor = ensureContrastOnWhite(options.primaryColor, tokens.primaryColor, 4.5);
  }
  if (options.accentColor) {
    tokens.accentColor = ensureContrastOnWhite(options.accentColor, tokens.accentColor, 4.5);
  }

  // 根据创意简报微调局部交互细节（涵盖轮播、密度、选款器 catalogFinder 与图册版式 editorial）
  const briefLower = (options.brief ?? "").toLowerCase();
  if (/不要轮播|关闭轮播|静帧|no carousel/.test(briefLower)) {
    tokens.heroCarousel = false;
  } else if (/要轮播|开启轮播|轮播图|carousel/.test(briefLower)) {
    tokens.heroCarousel = true;
  }
  if (/更宽松|大留白|呼吸感|airy/.test(briefLower)) {
    tokens.density = "airy";
  } else if (/更紧凑|高密度|compact/.test(briefLower)) {
    tokens.density = "compact";
  }
  if (/不要选款器|关闭选款器|no catalog ?finder/.test(briefLower)) {
    tokens.catalogFinder = false;
  } else if (/选款器|目录筛选|catalog ?finder|style picker/.test(briefLower)) {
    tokens.catalogFinder = true;
  }
  if (/标准版式|standard layout/.test(briefLower)) {
    tokens.storefrontLayout = "standard";
  } else if (/图册版式|杂志目录|editorial layout|storefront editorial/.test(briefLower)) {
    tokens.storefrontLayout = "editorial";
  }

  // Stage 1.5 MediaProfile 无图适配：0 实拍图站点自动避开强依赖实景大图的 bento-showcase 空洞
  if (signals.mediaProfile?.uniqueRealPhotos === 0) {
    if (
      tokens.heroVariant === "bento-showcase" ||
      (tokens.heroVariant === "editorial-fullbleed" && signals.industry !== "apparel")
    ) {
      tokens.heroVariant = "centered";
    }
    tokens.heroCarousel = false;
  }

  const availSet = new Set(signals.availableIndustryPages);
  let curatedIndustryPages = spec.preferredIndustryPages.filter((p) => availSet.has(p));
  if (curatedIndustryPages.length === 0 && signals.availableIndustryPages.length > 0) {
    curatedIndustryPages = signals.availableIndustryPages.slice(0, 1);
  }
  const enableFaqPage = spec.enableFaqPage && (signals.hasFaqs || signals.productsCount === 0);

  const navLang =
    signals.defaultLocale === "zh" ? "zh" : signals.defaultLocale === "vi" ? "vi" : "en";
  const labels = DEFAULT_LOCALE_NAV[navLang];
  const navPreview = [
    labels.home,
    ...(signals.categoriesCount > 0 || signals.productsCount > 0 ? [labels.products] : []),
    ...curatedIndustryPages.map((kind) => industryPageCopy(kind, signals.industry, navLang).nav),
    labels.about,
    ...(enableFaqPage ? [labels.faq] : []),
  ];

  const baseHome = spec.buildHomeArchitecture(signals);
  const { home: composedHome, contentDrivenSections } = composeContentDrivenHome(baseHome, signals, tokens);
  const innerPageLayouts = spec.buildInnerPageLayouts(signals, curatedIndustryPages);

  const designGrammar: DesignGrammar = {
    palette_family: preserveArchetypePalette ? spec.id : palette.id,
    typography_pair: resolvedTypo.id,
    header_layout: tokens.headerLayout ?? "utility-industrial",
    footer_layout: tokens.footerLayout ?? "enterprise-4col",
    hero_style: tokens.heroVariant,
    content_driven_sections: contentDrivenSections,
  };

  const cjkFont =
    tokens.typographyMood === "editorial-serif" ? "Noto Serif SC" : "Noto Sans SC";

  return WebDesignArchitectureSchema.parse({
    archetype_id: spec.id,
    concept_name: spec.conceptName,
    concept_tagline: spec.conceptTagline,
    design_thesis: options.brief
      ? `${spec.designThesis}（已结合创意方向「${options.brief.slice(0, 60)}」完成定向可组合语法编排）`
      : spec.designThesis,
    layout_rationale: spec.layoutRationale,
    color_rationale: preserveArchetypePalette ? spec.colorRationale : palette.rationale,
    typography: {
      heading_font: tokens.headingFont,
      body_font: tokens.bodyFont,
      cjk_font: cjkFont,
      mono_font: resolvedTypo.monoFont,
    },
    design_tokens: tokens,
    navigation_strategy: {
      industry_pages: curatedIndustryPages,
      enable_faq_page: enableFaqPage,
      nav_preview: navPreview,
      rationale: spec.navRationale,
    },
    home_architecture: composedHome,
    inner_page_notes: { ...spec.innerPageNotes },
    inner_page_layouts: innerPageLayouts,
    design_grammar: designGrammar,
    engine: "creative-director",
    variation_index: variationIndex,
    ...(options.brief ? { brief_used: options.brief } : {}),
  });
}

/**
 * 将已生成的架构方案与 Stage 1.5 `MediaProfile` 及行业硬规对齐（保护外部预先传入 `designArchitecture` 的建站路径）：
 * - 横图（`landscape` / `dominantProductRatio >= 1.1`）强制消除 `3:4` 竖框；
 * - 0 实拍图站点自动避开 `bento-showcase` 空洞并切换紧凑产品规格列表；
 * - `components` 站点具备规格时绝不隐藏 `ComparisonMatrixBlock`。
 */
export function reconcileArchitectureWithMediaProfile(
  architecture: WebDesignArchitecture,
  dossier: EnterpriseDossier,
  mediaProfile?: MediaProfile
): WebDesignArchitecture {
  const next = structuredClone(architecture);
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const hasSpecs = dossier.products.some((p) => p.specs.length > 0);

  if (industry === "components" && hasSpecs) {
    next.home_architecture.hidden_blocks = next.home_architecture.hidden_blocks.filter(
      (b) => b !== "ComparisonMatrixBlock" && b !== "home:ComparisonMatrixBlock"
    );
    if (!next.home_architecture.sections.includes("ComparisonMatrixBlock")) {
      const heroIdx = next.home_architecture.sections.indexOf("HeroMetricsBlock");
      next.home_architecture.sections.splice(heroIdx + 1, 0, "ComparisonMatrixBlock");
    }
  }

  if (mediaProfile) {
    const showcaseKey = next.home_architecture.block_variants["home:ProductShowcaseGridBlock"]
      ? "home:ProductShowcaseGridBlock"
      : next.home_architecture.block_variants.ProductShowcaseGridBlock
        ? "ProductShowcaseGridBlock"
        : "home:ProductShowcaseGridBlock";
    const curShowcase: BlockPresentation = { ...(next.home_architecture.block_variants[showcaseKey] ?? {}) };
    const curCategoryShowcase: BlockPresentation = {
      ...(next.home_architecture.block_variants["category-index:ProductShowcaseGridBlock"] ?? {}),
    };

    if (mediaProfile.uniqueRealPhotos === 0) {
      if (
        next.design_tokens.heroVariant === "bento-showcase" ||
        (next.design_tokens.heroVariant === "editorial-fullbleed" && industry !== "apparel")
      ) {
        next.design_tokens.heroVariant = "centered";
      }
      next.design_tokens.heroCarousel = false;
      curShowcase.variant = "compact-list";
      curShowcase.mediaRatio = "auto";
      curCategoryShowcase.variant = "compact-list";
      curCategoryShowcase.mediaRatio = "auto";
      next.home_architecture.block_variants[showcaseKey] = curShowcase;
      next.home_architecture.block_variants["category-index:ProductShowcaseGridBlock"] = curCategoryShowcase;
    } else if (
      mediaProfile.productOrientation === "landscape" ||
      (mediaProfile.dominantProductRatio !== null && mediaProfile.dominantProductRatio >= 1.1)
    ) {
      if (!curShowcase.mediaRatio || curShowcase.mediaRatio === "3:4") {
        curShowcase.mediaRatio = "4:3";
      }
      if (curShowcase.variant === "lookbook-grid") {
        curShowcase.variant = "spec-cards";
      }
      next.home_architecture.block_variants[showcaseKey] = curShowcase;
      curCategoryShowcase.mediaRatio = "4:3";
      if (!curCategoryShowcase.variant || curCategoryShowcase.variant === "lookbook-grid") {
        curCategoryShowcase.variant = "spec-cards";
      }
      next.home_architecture.block_variants["category-index:ProductShowcaseGridBlock"] = curCategoryShowcase;
    } else if (mediaProfile.productOrientation === "portrait") {
      curShowcase.mediaRatio = "3:4";
      curCategoryShowcase.mediaRatio = "3:4";
      next.home_architecture.block_variants[showcaseKey] = curShowcase;
      next.home_architecture.block_variants["category-index:ProductShowcaseGridBlock"] = curCategoryShowcase;
    }
  }

  if (next.design_grammar) {
    next.design_grammar.hero_style = next.design_tokens.heroVariant;
  }

  return WebDesignArchitectureSchema.parse(next);
}

/** 返工完成后将最终 `TemplateBlueprint` 同步回 `WebDesignArchitecture`，确保落盘的 `web-designer-brief.json` 永不回退。 */
export function syncArchitectureFromBlueprint(
  architecture: WebDesignArchitecture,
  blueprint: TemplateBlueprint
): WebDesignArchitecture {
  const next = structuredClone(architecture);
  next.design_tokens = structuredClone(blueprint.designTokens);
  next.home_architecture.hidden_blocks = [...(blueprint.hiddenBlocks ?? [])];
  next.home_architecture.custom_blocks = structuredClone(blueprint.customBlocks ?? []);
  if (blueprint.blockVariants) {
    next.home_architecture.block_variants = structuredClone(blueprint.blockVariants);
  }
  const homeLayout = blueprint.pageLayouts.find((l) => l.pageType === "home");
  if (homeLayout && homeLayout.sections.length >= 4 && homeLayout.sections.length <= 12) {
    next.home_architecture.sections = [...homeLayout.sections];
  }
  next.navigation_strategy.enable_faq_page = blueprint.pageLayouts.some((l) => l.pageType === "faq");
  if (blueprint.industryPlan) {
    next.navigation_strategy.industry_pages = [...blueprint.industryPlan.pages];
  }
  if (blueprint.innerPageLayouts && Object.keys(blueprint.innerPageLayouts).length > 0) {
    next.inner_page_layouts = structuredClone(blueprint.innerPageLayouts);
  }
  if (next.design_grammar) {
    next.design_grammar.header_layout = blueprint.designTokens.headerLayout ?? next.design_grammar.header_layout;
    next.design_grammar.footer_layout = blueprint.designTokens.footerLayout ?? next.design_grammar.footer_layout;
    next.design_grammar.hero_style = blueprint.designTokens.heroVariant;
  }
  const parsed = WebDesignArchitectureSchema.safeParse(next);
  return parsed.success ? parsed.data : architecture;
}

const LlmCreativeProposalSchema = z.object({
  archetype_id: z.enum([
    "swiss-technical-monograph",
    "obsidian-hardware-showcase",
    "kinfolk-textile-atelier",
    "cleanroom-clinical-studio",
    "architectural-components-matrix",
    "atelier-monolith-showcase",
  ]),
  concept_name: z.string().min(4).max(100),
  concept_tagline: z.string().min(4).max(160),
  design_thesis: z.string().min(20).max(520),
  palette_family: z.string().max(60).optional(),
  primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  accent_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  surface_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  heading_font: z.string().max(50).optional(),
  body_font: z.string().max(50).optional(),
  header_layout: HeaderLayoutEnum.optional(),
  footer_layout: FooterLayoutEnum.optional(),
  hero_variant: HeroVariantEnum.optional(),
  surface_mood: SurfaceMoodEnum.optional(),
  hero_carousel: z.boolean().optional(),
  enable_faq_page: z.boolean().optional(),
  catalog_finder: z.boolean().optional(),
  preferred_sections: z.array(z.string().max(60)).max(12).optional(),
});

const LLM_CREATIVE_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["archetype_id", "concept_name", "concept_tagline", "design_thesis"],
  properties: {
    archetype_id: {
      type: "string",
      enum: WEB_DESIGN_ARCHETYPES.map((a) => a.id),
    },
    concept_name: { type: "string" },
    concept_tagline: { type: "string" },
    design_thesis: { type: "string" },
    palette_family: { type: "string", enum: Object.keys(DESIGN_PALETTE_LIBRARY) },
    primary_color: { type: "string" },
    accent_color: { type: "string" },
    surface_color: { type: "string" },
    heading_font: { type: "string", enum: [...SUPPORTED_GOOGLE_FONTS] },
    body_font: { type: "string", enum: [...SUPPORTED_GOOGLE_FONTS] },
    header_layout: { type: "string", enum: ["utility-industrial", "clean-floating", "centered-editorial", "split-enterprise"] },
    footer_layout: { type: "string", enum: ["enterprise-4col", "cta-banded", "minimal-editorial", "compact-3col"] },
    hero_variant: { type: "string", enum: ["split", "centered", "banner", "editorial-fullbleed", "bento-showcase", "industrial-spec"] },
    surface_mood: { type: "string", enum: ["clean-white", "warm-editorial", "industrial-grid", "dark-tech"] },
    hero_carousel: { type: "boolean" },
    enable_faq_page: { type: "boolean" },
    catalog_finder: { type: "boolean" },
    preferred_sections: { type: "array", items: { type: "string" } },
  },
};

/** 首席网页设计师构思结果及诚实遥测（包含实际 LLM 调用次数与 runId）。 */
export interface WebDesignArchitectTelemetry {
  architecture: WebDesignArchitecture;
  executionModeUsed: "llm" | "deterministic";
  llmCalls: number;
  engine?: string;
  runId?: string;
}

/**
 * 呼叫全站视觉与信息架构师（AGT-04）构思独一无二的整站可组合设计语法架构方案并返回诚实遥测。
 * - 接收 Stage 1.5 `MediaProfile` 以彻底消除盲选容器与裁切失真；
 * - 当服务端配置了外部 LLM 时（含 variation_index > 0 轮换），允许模型自由正交组合色板、字体、壳层与区块语法；
 * - 未配置模型或模型不可用时，运行内置可组合设计语法引擎毫秒级响应。
 */
export async function architectWebDesignWithTelemetry(
  input: WebDesignArchitectRequest & {
    dossier?: EnterpriseDossier;
    mediaProfile?: MediaProfile;
    signal?: AbortSignal;
    aiMode?: "private" | "off" | "source-refinement";
    beforeModel?: () => Promise<void>;
  }
): Promise<WebDesignArchitectTelemetry> {
  const signals = extractSignals(input);
  const variationIndex = Math.max(0, Math.min(20, input.variation_index ?? 0));
  const rankedAll = rankArchetypes(signals, input.design_brief);
  const briefExplicitlyEditorialTextile = /kinfolk|lookbook|textile|服饰|针织|时尚|画册/i.test(input.design_brief ?? "");
  // 重工/机械类企业轮换方案时剔除纺织画册原型，避免 apex-roastery 类错配
  const rotationPool =
    isHeavyIndustrialMachinery(signals) && !briefExplicitlyEditorialTextile
      ? rankedAll.filter((a) => a.id !== "kinfolk-textile-atelier")
      : rankedAll;
  const effectivePool = rotationPool.length > 0 ? rotationPool : rankedAll;
  const pickedSpec = effectivePool[variationIndex % effectivePool.length] ?? WEB_DESIGN_ARCHETYPES[0];

  const baseArch = materializeArchetype(pickedSpec, signals, variationIndex, {
    primaryColor: input.primary_color,
    accentColor: input.accent_color,
    brief: input.design_brief,
  });

  const agentStatus = getAgentStatus();
  if (!agentStatus.configured || input.aiMode === "off") {
    return {
      architecture: baseArch,
      executionModeUsed: "deterministic",
      llmCalls: 0,
    };
  }

  const priorCount = variationIndex % effectivePool.length;
  const forbiddenIds = priorCount > 0 ? effectivePool.slice(0, priorCount).map((a) => a.id) : [];

  try {
    await input.beforeModel?.();
    const prompt = [
      "你是 SiteForge 全站视觉与信息架构师（AGT-04 Full-Site Visual & IA Architect）。",
      "请根据以下脱敏的企业结构信号、Stage 1.5 媒体实测画像（MediaProfile）与创意简报，自由组合正交设计语法（基础骨架 + 色板族/自定义色 + 字体配对 + 页头/页脚/首屏变体 + 区块组合）。",
      "严禁编造任何企业事实，只输出符合 JSON Schema 的设计决策。",
      "",
      `行业枚举: ${signals.industry}, 细分行业: ${signals.subVertical}`,
      `产品数: ${signals.productsCount}, 分类数: ${signals.categoriesCount}, 含参数表: ${signals.hasSpecs}, 含案例: ${signals.hasCaseStudies}, 含技术下载: ${signals.hasResources}, 含品牌故事: ${signals.hasStories}, 含客户证言: ${signals.hasTestimonials}`,
      ...(signals.mediaProfile
        ? [
            `Stage 1.5 媒体画像: uniqueRealPhotos=${signals.mediaProfile.uniqueRealPhotos}, hasHero=${signals.mediaProfile.hasHeroPhoto}, hasFactory=${signals.mediaProfile.hasFactoryPhoto}, orientation=${signals.mediaProfile.productOrientation}, ratio=${signals.mediaProfile.dominantProductRatio ?? "null"}`,
          ]
        : []),
      `可用专题页: ${signals.availableIndustryPages.join(", ") || "无"}`,
      `方案轮换序号 variation_index: ${variationIndex}`,
      ...(forbiddenIds.length
        ? [`请避开已展示过的原型（必须选择新的视觉方向）: ${forbiddenIds.join(", ")}`]
        : []),
      `创意简报: ${input.design_brief || "无额外指定，请根据细分行业特性构思最具辨识度的独立站设计语法"}`,
      "",
      "可选骨架原型:",
      ...effectivePool.map(
        (a) => `- ${a.id}: ${a.conceptName}（${a.designTokens.headerLayout} / ${a.designTokens.heroVariant} / ${a.designTokens.surfaceMood}）`
      ),
      `可选色板族 palette_family: ${Object.keys(DESIGN_PALETTE_LIBRARY).join(", ")}`,
      `支持字体: ${SUPPORTED_GOOGLE_FONTS.join(", ")}`,
    ].join("\n");

    const res = await runAgentTask(prompt, input.signal, LLM_CREATIVE_JSON_SCHEMA);
    const parsed = LlmCreativeProposalSchema.safeParse(JSON.parse(res.text));
    if (!parsed.success) {
      return {
        architecture: baseArch,
        executionModeUsed: "llm",
        llmCalls: 1,
        engine: res.engine,
        runId: res.runId,
      };
    }

    const forbiddenSet = new Set(forbiddenIds);
    const chosen =
      (!forbiddenSet.has(parsed.data.archetype_id)
        ? effectivePool.find((a) => a.id === parsed.data.archetype_id)
        : undefined) ?? pickedSpec;

    const llmArch = materializeArchetype(chosen, signals, variationIndex, {
      primaryColor: input.primary_color ?? parsed.data.primary_color,
      accentColor: input.accent_color ?? parsed.data.accent_color,
      surfaceColor: parsed.data.surface_color,
      headingFont: parsed.data.heading_font,
      bodyFont: parsed.data.body_font,
      headerLayout: parsed.data.header_layout,
      footerLayout: parsed.data.footer_layout,
      heroVariant: parsed.data.hero_variant,
      surfaceMood: parsed.data.surface_mood,
      paletteFamily: parsed.data.palette_family,
      brief: input.design_brief,
    });
    if (typeof parsed.data.hero_carousel === "boolean") {
      llmArch.design_tokens.heroCarousel = parsed.data.hero_carousel;
    }
    if (typeof parsed.data.catalog_finder === "boolean") {
      llmArch.design_tokens.catalogFinder = parsed.data.catalog_finder;
    }
    if (typeof parsed.data.enable_faq_page === "boolean") {
      llmArch.navigation_strategy.enable_faq_page = parsed.data.enable_faq_page;
      const navLang = signals.defaultLocale === "zh" ? "zh" : signals.defaultLocale === "vi" ? "vi" : "en";
      const faqLabel = DEFAULT_LOCALE_NAV[navLang].faq;
      const filteredNav = llmArch.navigation_strategy.nav_preview.filter((item) => item !== faqLabel);
      llmArch.navigation_strategy.nav_preview = parsed.data.enable_faq_page
        ? [...filteredNav, faqLabel]
        : filteredNav;
    }
    if (parsed.data.preferred_sections && parsed.data.preferred_sections.length >= 4) {
      const validSections = [...new Set(["HeroMetricsBlock", ...parsed.data.preferred_sections, "RfqInquiryFormBlock"])].slice(0, 12);
      llmArch.home_architecture.sections = validSections;
      llmArch.home_architecture.hidden_blocks = llmArch.home_architecture.hidden_blocks.filter(
        (b) => !validSections.includes(b.replace(/^home:/, ""))
      );
    }

    const finalArch = input.dossier
      ? reconcileArchitectureWithMediaProfile(llmArch, input.dossier, input.mediaProfile)
      : llmArch;

    const architecture = WebDesignArchitectureSchema.parse({
      ...finalArch,
      concept_name: parsed.data.concept_name,
      concept_tagline: parsed.data.concept_tagline,
      design_thesis: parsed.data.design_thesis,
      engine: "llm",
    });
    return {
      architecture,
      executionModeUsed: "llm",
      llmCalls: 1,
      engine: res.engine,
      runId: res.runId,
    };
  } catch (error) {
    input.signal?.throwIfAborted();
    if (error instanceof Error && input.signal?.aborted) throw error;
    return {
      architecture: baseArch,
      executionModeUsed: "deterministic",
      llmCalls: 0,
    };
  }
}

/** 呼叫首席网页设计师 Agent 构思独一无二的整站视觉与信息架构方案（兼容原有单值返回接口）。 */
export async function architectWebDesign(
  input: WebDesignArchitectRequest & { dossier?: EnterpriseDossier; mediaProfile?: MediaProfile; signal?: AbortSignal }
): Promise<WebDesignArchitecture> {
  const { architecture } = await architectWebDesignWithTelemetry(input);
  return architecture;
}

/**
 * 同步并清理冗余的 `HeroMetricsBlock` 区块变体覆写，防止 `blockVariants` 永久遮蔽全局 `designTokens.heroVariant`。
 */
export function syncHeroVariantOverride(blueprint: TemplateBlueprint): void {
  if (!blueprint.blockVariants) return;
  for (const key of ["HeroMetricsBlock", "home:HeroMetricsBlock"] as const) {
    const entry = blueprint.blockVariants[key];
    if (!entry) continue;
    if ("variant" in entry) {
      Reflect.deleteProperty(entry, "variant");
    }
    if (Object.keys(entry).length === 0) {
      Reflect.deleteProperty(blueprint.blockVariants, key);
    }
  }
  if (Object.keys(blueprint.blockVariants).length === 0) {
    delete blueprint.blockVariants;
  }
}

/**
 * 将全站视觉与信息架构师（AGT-04）构思的可组合设计语法方案完整写入 TemplateBlueprint：
 * 包括色板/字体/页头/首屏/页脚令牌、页面作用域 blockVariants、可执行 innerPageLayouts、首页容器编排以及核验后的专题页。
 */
export function applyWebDesignArchitecture(
  blueprint: TemplateBlueprint,
  rawArchitecture: WebDesignArchitecture,
  dossier: EnterpriseDossier,
  overrides?: { primaryColor?: string; accentColor?: string },
  mediaProfile?: MediaProfile
): TemplateBlueprint {
  const architecture = reconcileArchitectureWithMediaProfile(rawArchitecture, dossier, mediaProfile);
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const tokens: DesignTokens = {
    ...structuredClone(architecture.design_tokens),
    ...(overrides?.primaryColor ? { primaryColor: overrides.primaryColor } : {}),
    ...(overrides?.accentColor ? { accentColor: overrides.accentColor } : {}),
  };

  blueprint.designTokens = tokens;

  const scopedVariants: Record<string, BlockPresentation> = {};
  for (const [rawKey, rawVal] of Object.entries(architecture.home_architecture.block_variants)) {
    const cleaned: BlockPresentation = structuredClone(rawVal);
    const isHeroKey = rawKey === "HeroMetricsBlock" || rawKey === "home:HeroMetricsBlock";
    if (isHeroKey && cleaned.variant === tokens.heroVariant) {
      delete cleaned.variant;
    }
    if (Object.keys(cleaned).length === 0) continue;
    const scopedKey = rawKey.includes(":") ? rawKey : `home:${rawKey}`;
    scopedVariants[scopedKey] = cleaned;
  }
  if (Object.keys(scopedVariants).length > 0) blueprint.blockVariants = scopedVariants;
  else delete blueprint.blockVariants;
  syncHeroVariantOverride(blueprint);

  blueprint.hiddenBlocks = [...architecture.home_architecture.hidden_blocks];
  blueprint.customBlocks = structuredClone(architecture.home_architecture.custom_blocks);

  const homeLayout = blueprint.pageLayouts.find((l) => l.pageType === "home");
  if (homeLayout) {
    homeLayout.sections = [...architecture.home_architecture.sections];
  }

  const hasFaqLayout = blueprint.pageLayouts.some((l) => l.pageType === "faq");
  if (architecture.navigation_strategy.enable_faq_page && !hasFaqLayout) {
    blueprint.pageLayouts.push({
      pageType: "faq",
      routePattern: "/[locale]/faq",
      sections: ["BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
      requiredSchemas: ["FAQPage", "BreadcrumbList"],
    });
  } else if (!architecture.navigation_strategy.enable_faq_page && hasFaqLayout) {
    blueprint.pageLayouts = blueprint.pageLayouts.filter((l) => l.pageType !== "faq");
  }

  const available = new Set(availableIndustryPages(dossier, industry));
  const validIndustryPages = architecture.navigation_strategy.industry_pages.filter((p) =>
    available.has(p)
  );
  applyIndustryPlan(blueprint, {
    industry,
    pages: validIndustryPages,
    chosenBy: architecture.engine === "llm" ? "model" : "fallback",
  });

  const innerLayouts =
    architecture.inner_page_layouts && Object.keys(architecture.inner_page_layouts).length > 0
      ? structuredClone(architecture.inner_page_layouts)
      : buildArchetypeInnerPages(architecture.archetype_id, validIndustryPages);
  if (Object.keys(innerLayouts).length > 0) {
    blueprint.innerPageLayouts = innerLayouts;
  }

  return blueprint;
}

/** 读取已持久化的设计师架构简报（供 replan 画像重建保真沿用）；缺失或损坏返回 undefined。 */
export function readPersistedWebDesignerBrief(artifactsDir: string): WebDesignArchitecture | undefined {
  const file = join(artifactsDir, WEB_DESIGNER_ARTIFACT_FILE);
  if (!existsSync(file)) return undefined;
  try {
    const parsed = WebDesignArchitectureSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** 将设计师架构简报落盘至 dossier/artifacts/web-designer-brief.json，便于后台追溯。 */
export function persistWebDesignerBrief(
  artifactsDir: string,
  architecture: WebDesignArchitecture
): void {
  mkdirSync(artifactsDir, { recursive: true });
  writeFileSync(
    join(artifactsDir, WEB_DESIGNER_ARTIFACT_FILE),
    JSON.stringify(architecture, null, 2),
    "utf8"
  );
}
