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
  PageDesignPlanSchema,
  SurfaceMoodEnum,
  WebDesignArchitectureSchema,
  getMediaOriginKey,
  isVerifiedRealPhoto,
  type BlockPresentation,
  type CompiledBlock,
  type CompiledPage,
  type CompiledTenantSite,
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
  type PageBlockConstraint,
  type PageDesignPlan,
  type PageDesignPlanEntry,
  type ScopedPageConstraint,
  type StructuralCandidateSummary,
  type SurfaceMood,
  type TemplateBlueprint,
  type WebDesignArchitectRequest,
  type WebDesignArchitecture,
} from "@siteforge/contracts";
import { getAgentStatus, runAgentTask } from "@siteforge/adapters/src/agent";
import {
  SiteGeneratorEngine,
  applyIndustryPlan,
  availableIndustryPages,
  detectDossierIndustry,
  ensureContrastOnWhite,
  industryPageCopy,
  resolveB2bDesignSkillRecipe,
  siteStructureIssues,
  type B2bDesignSkillRecipe,
} from "@siteforge/generator";
import {
  SUPPORTED_GOOGLE_FONTS,
  TYPOGRAPHY_PRESETS,
  type TypographyPreset,
} from "@siteforge/storefront-ui";
import { detectCopySubVertical, type CopySubVertical } from "./brand-copywriter-agent";
import {
  applyLongTermPreferences,
  buildAgentPreferencePromptContext,
  getLongTermPreferences,
  hasLongTermPreferences,
  type ExtendedLongTermPreferences,
} from "./tenant-preferences";

export const WEB_DESIGNER_ARTIFACT_FILE = "web-designer-brief.json";
export const PAGE_DESIGN_PLAN_ARTIFACT_FILE = "page-design-plan.json";

/** 设计师内部用于感知资料丰富度、B2B 设计技能配方与媒体实测画像的脱敏结构信号（不含任何客户隐私或联系方式）。 */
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
  hasHighlights: boolean;
  hasCertifications: boolean;
  hasFactoryMetrics: boolean;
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
  b2bRecipe: B2bDesignSkillRecipe;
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

/** 根据资料存在性动态筛选并装配首页 8 段黄金异构区块顺序、隐藏列表、可嵌套容器与专属变体。 */
function buildSwissMonographHome(signals: DesignDossierSignals): WebDesignArchitecture["home_architecture"] {
  const useHighlights = signals.hasHighlights && signals.industry !== "components";
  const keepComparisonOnHome =
    signals.industry === "components" || (!useHighlights && !signals.hasCaseStudies && signals.hasSpecs);
  const sections: string[] = [
    "HeroMetricsBlock",
    "ProductShowcaseGridBlock",
    ...(keepComparisonOnHome ? ["ComparisonMatrixBlock"] : []),
    ...(useHighlights ? ["FeatureHighlightsBlock"] : []),
    ...(signals.hasCaseStudies ? ["CaseStudiesBlock"] : []),
    ...(signals.hasProcessSteps ? ["ProcessTimelineBlock"] : []),
    "FactoryProofGalleryBlock",
    ...(signals.hasResources
      ? ["ResourceDownloadsBlock"]
      : signals.hasFaqs
        ? ["BuyerFaqAccordionBlock"]
        : []),
    "RfqInquiryFormBlock",
  ];
  const hiddenBlocks = [
    "home:BrandLogoWallBlock",
    ...(!useHighlights ? ["home:FeatureHighlightsBlock"] : []),
    "home:CategoryMatrixBlock",
    ...(!keepComparisonOnHome ? ["home:ComparisonMatrixBlock"] : []),
    "home:MediaStoryBlock",
    "home:TestimonialsBlock",
    ...(signals.hasResources ? ["home:BuyerFaqAccordionBlock"] : []),
  ];
  const customBlocks: CustomBlockPlacement[] = [];
  if (signals.hasResources) {
    customBlocks.push({
      id: "designer-factory-downloads-split",
      pageType: "home",
      blockType: "SplitLayoutBlock",
      insertAfter: signals.hasProcessSteps
        ? "ProcessTimelineBlock"
        : signals.hasCaseStudies
          ? "CaseStudiesBlock"
          : useHighlights
            ? "FeatureHighlightsBlock"
            : keepComparisonOnHome
              ? "ComparisonMatrixBlock"
              : "ProductShowcaseGridBlock",
      config: { ratio: "60-40" },
      slotBlocks: {
        left: ["FactoryProofGalleryBlock"],
        right: ["ResourceDownloadsBlock"],
      },
      presentation: { tone: "tinted" },
    });
  }
  const blockVariants: Record<string, BlockPresentation> = {
    "home:ProductShowcaseGridBlock": {
      variant: signals.mediaProfile?.uniqueRealPhotos === 0 ? "compact-list" : "spec-cards",
      columns: signals.productsCount <= 2 ? "2" : "3",
      tone: "default",
      mediaRatio: "4:3",
    },
    ...(keepComparisonOnHome ? { "home:ComparisonMatrixBlock": { tone: "tinted" } } : {}),
    ...(useHighlights
      ? { "home:FeatureHighlightsBlock": { variant: "numbered-editorial", tone: "tinted" } }
      : {}),
    "home:CaseStudiesBlock": { variant: "cards", tone: "default" },
    "home:ProcessTimelineBlock": { variant: "connected-rail", tone: "tinted" },
    "home:FactoryProofGalleryBlock": { variant: "split-showcase", tone: "default" },
    "home:ResourceDownloadsBlock": { variant: "table" },
    "home:RfqInquiryFormBlock": { tone: "tinted" },
  };
  const narrativeSteps = [
    { title: "01 工业精简首屏与无框 4 指标条", block_type: "HeroMetricsBlock", note: "左文右景定向渐变首屏 + 无框 4 栏核心量化指标，首折建立大厂信任" },
    { title: "02 产品选型中心与直角规格卡", block_type: "ProductShowcaseGridBlock", note: "承载全部分类筛选胶囊、快搜与 3–6 张直角极简旗舰卡，隐藏冗余分类矩阵" },
    ...(useHighlights
      ? [{ title: "03 工况边界与核心制造优势", block_type: "FeatureHighlightsBlock", note: "无框编号优势栏拆解试压标准、精度公差与可追溯质保体系" }]
      : keepComparisonOnHome
        ? [{ title: "03 型号规格对照矩阵", block_type: "ComparisonMatrixBlock", note: "等宽字体吸顶表头横向对比压力/口径/精度等核心参数" }]
        : []),
    ...(signals.hasCaseStudies
      ? [{ title: "04 主从交互项目案例档案柜", block_type: "CaseStudiesBlock", note: "左 60% 主案例大图指标 + 右 40% 深色索引切换栏，佐证严苛工况交付" }]
      : []),
    ...(signals.hasProcessSteps
      ? [{ title: "05 OEM 制造与检验无框编号流程", block_type: "ProcessTimelineBlock", note: "01/02/03 顶线编号步骤呈现 DFM、机加工、试压与出口交付节点" }]
      : []),
    signals.hasResources
      ? { title: "06 工厂实景 × 技术文档双栏 (60/40)", block_type: "SplitLayoutBlock", note: "左栏 60% 制造基地与资质实景，右栏 40% 免登录 PDF 型录/证书/NDA 直下" }
      : { title: "06 制造基地与资质实景", block_type: "FactoryProofGalleryBlock", note: "50/50 展示车间设备、认证矩阵与全球出口版图" },
    { title: "07 深海蓝工程询盘收尾带", block_type: "RfqInquiryFormBlock", note: "结构化技术参数询盘表衔接深色企业页脚，承接高意向 B2B 采购转化" },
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

/** 当无完整企业档案（如向导预演）时构造最小脱敏档案用于解析 B2B 设计技能配方。 */
function buildSyntheticDossierForRecipe(params: {
  slugSeed: string;
  industry: IndustryKind;
  subVertical: CopySubVertical;
  brandEn: string;
  brandZh: string;
  locales: string[];
  defaultLocale: string;
  draft?: WebDesignArchitectRequest["materials"];
}): EnterpriseDossier {
  const safeSlug = params.slugSeed
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "preview-site";
  return {
    tenantId: safeSlug,
    industry: params.industry,
    ...(params.subVertical !== "default" ? { subVertical: params.subVertical } : {}),
    brandName: { en: params.brandEn, zh: params.brandZh },
    legalName: params.draft?.legalName || params.brandEn,
    locales: params.locales,
    defaultLocale: params.defaultLocale,
    domain: `https://${safeSlug}.example.com`,
    customHostnames: [],
    contact: { email: "", phone: "", addresses: [] },
    trustSignals: {
      certifications: params.draft?.trustSignals?.certifications ?? [],
      factoryMetrics: params.draft?.trustSignals?.factoryMetrics ?? [],
      clientRegions: params.draft?.trustSignals?.clientRegions ?? [],
    },
    categories: params.draft?.categories ?? [],
    products: params.draft?.products ?? [],
  };
}

/** 限制字符串最大长度，确保满足 WebDesignArchitectureSchema 字段长度上限。 */
function clipArchitectureText(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return trimmed.slice(0, Math.max(1, maxLen - 1)).trimEnd() + "…";
}

/** 根据 recipe.homepageProductLimit（3–6 款）计算首页精选产品展示上限。 */
function resolveHomepageProductCap(recipe: B2bDesignSkillRecipe): number {
  return Math.max(3, Math.min(6, recipe.homepageProductLimit.max));
}

/** 将首页 ProductShowcaseGridBlock 的展示产品收敛至 3–6 款上限（绝不删减分类页全量产品）。 */
export function capHomepageShowcaseProducts(site: CompiledTenantSite, limit: number): void {
  const safeLimit = Math.max(3, Math.min(6, Math.round(limit)));
  const trimBlock = (block: CompiledBlock) => {
    if (block.blockType === "ProductShowcaseGridBlock" && Array.isArray(block.props.products)) {
      if (block.props.products.length > safeLimit) {
        block.props.products = block.props.products.slice(0, safeLimit);
      }
    }
    if (block.slots) {
      for (const children of Object.values(block.slots)) {
        for (const child of children) {
          trimBlock(child);
        }
      }
    }
  };
  for (const page of site.pages) {
    if (page.pageType !== "home") continue;
    for (const block of page.blocks) {
      trimBlock(block);
    }
  }
}

/** 从建站向导请求或完整企业档案提取无隐私的结构信号（含细分垂直领域、B2B 设计技能配方与 Stage 1.5 MediaProfile）。 */
function extractSignals(
  input: WebDesignArchitectRequest & {
    dossier?: EnterpriseDossier;
    mediaProfile?: MediaProfile;
    workspaceRoot?: string;
  }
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

  const recipeDossier =
    dossier ??
    buildSyntheticDossierForRecipe({
      slugSeed: input.slug ?? brandEn,
      industry: detectedIndustry,
      subVertical,
      brandEn,
      brandZh,
      locales,
      defaultLocale,
      draft,
    });
  const b2bRecipe = resolveB2bDesignSkillRecipe(recipeDossier, {
    workspaceRoot: input.workspaceRoot,
    subVertical: subVertical !== "default" ? subVertical : undefined,
  });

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
    hasHighlights: ((dossier?.highlights ?? draft?.highlights)?.length ?? 0) > 0,
    hasCertifications: ((dossier?.trustSignals.certifications ?? draft?.trustSignals?.certifications)?.length ?? 0) > 0,
    hasFactoryMetrics: ((dossier?.trustSignals.factoryMetrics ?? draft?.trustSignals?.factoryMetrics)?.length ?? 0) > 0,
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
    b2bRecipe,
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

const HOME_TRUST_BLOCK_TYPES = new Set([
  "BrandLogoWallBlock",
  "FactoryProofGalleryBlock",
  "CaseStudiesBlock",
  "TestimonialsBlock",
  "FeatureHighlightsBlock",
  "BentoGridBlock",
]);

/** 保证存在信任资产（认证/指标/合作品牌/案例）时，至少一个有实据的 Trust 区块位于首页前 3 屏，并控制区块总数不超过 12。 */
function ensureTrustSectionInFirstThree(
  sections: string[],
  hidden: Set<string>,
  trustFlags: {
    hasCertifications: boolean;
    hasFactoryMetrics: boolean;
    hasPartnerBrands: boolean;
    hasCaseStudies: boolean;
  }
): string | undefined {
  const hasTrustAssets =
    trustFlags.hasCertifications ||
    trustFlags.hasFactoryMetrics ||
    trustFlags.hasPartnerBrands ||
    trustFlags.hasCaseStudies;
  if (!hasTrustAssets) return undefined;

  const isVisibleTrustBlock = (blockType: string) =>
    HOME_TRUST_BLOCK_TYPES.has(blockType) &&
    !hidden.has(blockType) &&
    !hidden.has(`home:${blockType}`);

  if (sections.slice(1, 3).some(isVisibleTrustBlock)) {
    return undefined;
  }

  const preferredTrustBlock = trustFlags.hasPartnerBrands
    ? "BrandLogoWallBlock"
    : trustFlags.hasCaseStudies
      ? "CaseStudiesBlock"
      : "FactoryProofGalleryBlock";

  hidden.delete(preferredTrustBlock);
  hidden.delete(`home:${preferredTrustBlock}`);

  const existingIdx = sections.indexOf(preferredTrustBlock);
  if (existingIdx >= 0) {
    sections.splice(existingIdx, 1);
  }

  const heroIdx = Math.max(0, sections.indexOf("HeroMetricsBlock"));
  const catalogBlocks = new Set([
    "ProductShowcaseGridBlock",
    "CategoryMatrixBlock",
    "ComparisonMatrixBlock",
  ]);
  const insertAt = catalogBlocks.has(sections[heroIdx + 1] ?? "")
    ? Math.min(heroIdx + 2, sections.length)
    : Math.min(heroIdx + 1, sections.length);
  sections.splice(insertAt, 0, preferredTrustBlock);

  while (sections.length > 12) {
    const removableIdx = sections.findIndex(
      (s, i) =>
        i > 2 &&
        s !== "ProductShowcaseGridBlock" &&
        s !== "ResourceDownloadsBlock" &&
        s !== "RfqInquiryFormBlock" &&
        s !== preferredTrustBlock
    );
    if (removableIdx < 0) break;
    sections.splice(removableIdx, 1);
  }

  return preferredTrustBlock;
}

const DEFAULT_AI_CLICHE_PRIMARY = "#0F172A";
const DEFAULT_AI_CLICHE_ACCENT = "#4F46E5";

/** 路线 A 首页 8 段黄金异构主线顺序（其余深度次级区块优雅下沉至内页与分类页）。 */
export const GOLDEN_EIGHT_HOME_SECTIONS = [
  "HeroMetricsBlock",
  "ProductShowcaseGridBlock",
  "FeatureHighlightsBlock",
  "CaseStudiesBlock",
  "ProcessTimelineBlock",
  "FactoryProofGalleryBlock",
  "ResourceDownloadsBlock",
  "RfqInquiryFormBlock",
] as const;

/** 当满配站点首页渲染区块超过 8 段时，按此顺序优先下沉次级区块到内页/分类页。 */
const HOME_SLIM_SINK_PRIORITY = [
  "CategoryMatrixBlock",
  "ComparisonMatrixBlock",
  "BrandLogoWallBlock",
  "BuyerFaqAccordionBlock",
  "MediaStoryBlock",
  "TestimonialsBlock",
] as const;

const GOLDEN_HOME_MAX_SECTIONS = 8;

/** 计算十六进制颜色的 HSL 色相角（0–360）与饱和度（0–1），用于识别冷蓝同质化强调色。 */
function parseHexHsl(hex: string): { h: number; s: number; l: number } | null {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return null;
  const r = parseInt(m[1].slice(0, 2), 16) / 255;
  const g = parseInt(m[1].slice(2, 4), 16) / 255;
  const b = parseInt(m[1].slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  if (delta === 0) return { h: 0, s: 0, l };
  const s = delta / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === r) h = 60 * (((g - b) / delta) % 6);
  else if (max === g) h = 60 * ((b - r) / delta + 2);
  else h = 60 * ((r - g) / delta + 4);
  if (h < 0) h += 360;
  return { h, s, l };
}

/** 判断颜色是否属于低暖度冷蓝/灰蓝/靛紫色相（用于防止工业深海蓝底盘被冷蓝采样色洗成全冷单调站）。 */
function isCoolBlueOrNeutralHex(hex: string): boolean {
  const hsl = parseHexHsl(hex);
  if (!hsl) return true;
  if (hsl.s < 0.18) return true;
  return hsl.h >= 175 && hsl.h <= 275;
}

/** 判断颜色对是否为系统未定制的默认紫蓝模板色（#0F172A + #4F46E5）。 */
function isDefaultClicheColorPair(primary?: string, accent?: string): boolean {
  return (
    primary?.trim().toUpperCase() === DEFAULT_AI_CLICHE_PRIMARY &&
    accent?.trim().toUpperCase() === DEFAULT_AI_CLICHE_ACCENT
  );
}

/** 判断赛道是否属于冷底暖点工业旗舰赛道（阀门流体、精密 CNC 与通用 OEM 工厂）。 */
function isCoolBaseWarmAccentTrack(
  subVertical: CopySubVertical,
  recipeArchetype?: B2bDesignSkillRecipe["archetype"]
): boolean {
  if (subVertical === "valve-fluid" || subVertical === "cnc-machining") return true;
  return subVertical === "default" && recipeArchetype === "oem-factory";
}

/** 根据工业细分赛道返回通过白底 WCAG AA (>= 4.5:1) 的冷底暖点工业旗舰色板。 */
function resolveIndustrialWarmFlagshipPalette(subVertical: CopySubVertical): DesignPaletteSpec {
  if (subVertical === "cnc-machining") {
    return DESIGN_PALETTE_LIBRARY["aerospace-titanium-amber"];
  }
  return DESIGN_PALETTE_LIBRARY["valve-steel-crimson"];
}

/** 判断单个首页区块类型在当前企业档案下是否具备真实可渲染数据。 */
function hasHomeBlockData(
  blockType: string,
  flags: {
    productsCount: number;
    categoriesCount: number;
    hasSpecs: boolean;
    hasHighlights: boolean;
    hasCertifications: boolean;
    hasFactoryMetrics: boolean;
    hasFactoryMedia: boolean;
    hasPartnerBrands: boolean;
    hasProcessSteps: boolean;
    hasCaseStudies: boolean;
    hasResources: boolean;
    hasTestimonials: boolean;
    hasStories: boolean;
    hasFaqs: boolean;
  }
): boolean {
  switch (blockType) {
    case "HeroMetricsBlock":
    case "RfqInquiryFormBlock":
    case "SplitLayoutBlock":
    case "BentoGridBlock":
      return true;
    case "ProductShowcaseGridBlock":
      return flags.productsCount > 0;
    case "CategoryMatrixBlock":
      return flags.categoriesCount > 0;
    case "FeatureHighlightsBlock":
      return flags.hasHighlights;
    case "ComparisonMatrixBlock":
      return flags.hasSpecs;
    case "FactoryProofGalleryBlock":
      return flags.hasFactoryMedia || flags.hasFactoryMetrics || flags.hasCertifications;
    case "ProcessTimelineBlock":
      return flags.hasProcessSteps;
    case "CaseStudiesBlock":
      return flags.hasCaseStudies;
    case "ResourceDownloadsBlock":
      return flags.hasResources;
    case "BrandLogoWallBlock":
      return flags.hasPartnerBrands;
    case "MediaStoryBlock":
      return flags.hasStories;
    case "TestimonialsBlock":
      return flags.hasTestimonials;
    case "BuyerFaqAccordionBlock":
      return flags.hasFaqs;
    default:
      return true;
  }
}

/** 统计当前首页中实际具备数据且未被隐藏的可见区块数量（用于控制首页不超过 8 段黄金节奏）。 */
function countVisibleDataBackedHomeSections(
  sections: readonly string[],
  hidden: ReadonlySet<string>,
  flags: Parameters<typeof hasHomeBlockData>[1]
): number {
  let count = 0;
  const seen = new Set<string>();
  for (const blockType of sections) {
    if (seen.has(blockType)) continue;
    seen.add(blockType);
    if (hidden.has(blockType) || hidden.has(`home:${blockType}`)) continue;
    if (hasHomeBlockData(blockType, flags)) count += 1;
  }
  return count;
}

/** 当首页数据驱动区块超过 8 段时，隐藏冗余分类矩阵并将次级深度区块下沉到内页/分类页。 */
function slimHomeSectionsToGoldenEight(params: {
  sections: string[];
  hidden: Set<string>;
  industry: IndustryKind;
  flags: Parameters<typeof hasHomeBlockData>[1];
  lockedBlockTypes?: ReadonlySet<string>;
}): string[] {
  const { sections, hidden, industry, flags, lockedBlockTypes } = params;
  const isLocked = (blockType: string) => Boolean(lockedBlockTypes?.has(blockType));
  const sunk: string[] = [];

  const sinkBlock = (blockType: string) => {
    if (isLocked(blockType)) return;
    const idx = sections.indexOf(blockType);
    if (idx >= 0) sections.splice(idx, 1);
    hidden.add(`home:${blockType}`);
    sunk.push(blockType);
  };

  if (countVisibleDataBackedHomeSections(sections, hidden, flags) <= GOLDEN_HOME_MAX_SECTIONS) {
    return sunk;
  }

  for (const candidate of HOME_SLIM_SINK_PRIORITY) {
    if (countVisibleDataBackedHomeSections(sections, hidden, flags) <= GOLDEN_HOME_MAX_SECTIONS) {
      break;
    }
    if (candidate === "CategoryMatrixBlock" && !sections.includes("ProductShowcaseGridBlock")) {
      continue;
    }
    if (candidate === "ComparisonMatrixBlock" && industry === "components" && flags.hasSpecs) {
      continue;
    }
    if (candidate === "BuyerFaqAccordionBlock" && !flags.hasResources) {
      continue;
    }
    if (sections.includes(candidate) || (!hidden.has(candidate) && !hidden.has(`home:${candidate}`))) {
      sinkBlock(candidate);
    }
  }

  return sunk;
}

/** 从企业档案直接汇总首页区块存在性标记，供无设计架构的骨架编排路径执行 8 段瘦身。 */
function buildDossierHomeFlags(dossier: EnterpriseDossier): Parameters<typeof hasHomeBlockData>[1] {
  return {
    productsCount: dossier.products.length,
    categoriesCount: dossier.categories.length,
    hasSpecs: dossier.products.some((p) => p.specs.length > 0),
    hasHighlights: (dossier.highlights?.length ?? 0) > 0,
    hasCertifications: dossier.trustSignals.certifications.length > 0,
    hasFactoryMetrics: dossier.trustSignals.factoryMetrics.length > 0,
    hasFactoryMedia: (dossier.factoryMedia?.length ?? 0) > 0,
    hasPartnerBrands: (dossier.partnerBrands?.length ?? 0) > 0,
    hasProcessSteps: (dossier.processSteps?.length ?? 0) > 0,
    hasCaseStudies: (dossier.caseStudies?.length ?? 0) > 0,
    hasResources: (dossier.resources?.length ?? 0) > 0,
    hasTestimonials: (dossier.testimonials?.length ?? 0) > 0,
    hasStories: (dossier.stories?.length ?? 0) > 0,
    hasFaqs: dossier.products.some((p) => p.faqs.length > 0),
  };
}

/**
 * 对非参考站蓝图执行路线 A 首页 8 段黄金异构瘦身：
 * 当骨架或默认布局在满配工厂档案下把 10–14 个区块全堆在首页时，自动收敛为 8 段黄金主线
 *（Hero -> ProductShowcase -> FeatureHighlights -> CaseStudies -> ProcessTimeline -> FactoryProof -> ResourceDownloads/FAQ -> RFQ），
 * 隐藏冗余 `home:CategoryMatrixBlock` 与次级深度区块并将其保留在内页（`/about`、`/capability`、`/quality`、分类页），
 * 同时严守 `blockOverrides` 人工锁定、`pageConstraints` 必需区块及 `components` 规格对照表硬规。
 */
export function slimBloatedHomeBlueprint(
  dossier: EnterpriseDossier,
  blueprint: TemplateBlueprint
): { slimmed: boolean; homeSections: string[]; hiddenAdded: string[] } {
  if (blueprint.sourceUrl || blueprint.reference) {
    const cur = blueprint.pageLayouts.find((l) => l.pageType === "home")?.sections ?? [];
    return { slimmed: false, homeSections: [...cur], hiddenAdded: [] };
  }
  const homeLayout = blueprint.pageLayouts.find((l) => l.pageType === "home");
  if (!homeLayout) {
    return { slimmed: false, homeSections: [], hiddenAdded: [] };
  }

  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const flags = buildDossierHomeFlags(dossier);
  const hiddenSet = new Set(blueprint.hiddenBlocks ?? []);

  // 统计当前实际可渲染的首页数据区块总数（考虑默认会渲染的未隐藏区块）
  const candidateTypes = new Set<string>(homeLayout.sections);
  const allStandardHomeBlocks = [
    "HeroMetricsBlock",
    "BrandLogoWallBlock",
    "FeatureHighlightsBlock",
    "CategoryMatrixBlock",
    "ProductShowcaseGridBlock",
    "ComparisonMatrixBlock",
    "FactoryProofGalleryBlock",
    "ProcessTimelineBlock",
    "CaseStudiesBlock",
    "MediaStoryBlock",
    "ResourceDownloadsBlock",
    "TestimonialsBlock",
    "BuyerFaqAccordionBlock",
    "RfqInquiryFormBlock",
  ];
  for (const bt of allStandardHomeBlocks) {
    if (!hiddenSet.has(bt) && !hiddenSet.has(`home:${bt}`) && hasHomeBlockData(bt, flags)) {
      candidateTypes.add(bt);
    }
  }
  const activeCountBefore = countVisibleDataBackedHomeSections([...candidateTypes], hiddenSet, flags);
  if (activeCountBefore <= GOLDEN_HOME_MAX_SECTIONS) {
    return { slimmed: false, homeSections: [...homeLayout.sections], hiddenAdded: [] };
  }

  const isExplicitlyHidden = (bt: string): boolean =>
    hiddenSet.has(bt) || hiddenSet.has(`home:${bt}`);

  // 保护设计台人工锁定（blockOverrides）与 home pageConstraints required 区块不被瘦身移除（不擅自解禁已显式隐藏的区块）
  const lockedTypes = new Set<string>(["HeroMetricsBlock", "RfqInquiryFormBlock"]);
  if (flags.productsCount > 0 && !isExplicitlyHidden("ProductShowcaseGridBlock")) {
    lockedTypes.add("ProductShowcaseGridBlock");
  }
  if (industry === "components" && flags.hasSpecs && !isExplicitlyHidden("ComparisonMatrixBlock")) {
    lockedTypes.add("ComparisonMatrixBlock");
  }
  if (flags.hasResources && !isExplicitlyHidden("ResourceDownloadsBlock")) {
    lockedTypes.add("ResourceDownloadsBlock");
  }

  for (const key of Object.keys(blueprint.blockOverrides ?? {})) {
    const lower = key.toLowerCase();
    if (!lower.startsWith("home-")) continue;
    if (lower.includes("brand")) lockedTypes.add("BrandLogoWallBlock");
    if (lower.includes("categor")) lockedTypes.add("CategoryMatrixBlock");
    if (lower.includes("compar")) lockedTypes.add("ComparisonMatrixBlock");
    if (lower.includes("story") || lower.includes("media")) lockedTypes.add("MediaStoryBlock");
    if (lower.includes("testim")) lockedTypes.add("TestimonialsBlock");
    if (lower.includes("faq")) lockedTypes.add("BuyerFaqAccordionBlock");
  }
  for (const scoped of blueprint.pageConstraints ?? []) {
    if (scoped.pageType !== "home") continue;
    for (const rule of scoped.constraints) {
      if (rule.rule === "required" && !isExplicitlyHidden(rule.blockType)) {
        lockedTypes.add(rule.blockType);
      }
    }
  }

  const keepComparison = industry === "components" && flags.hasSpecs && !isExplicitlyHidden("ComparisonMatrixBlock");
  const goldenSections: string[] = ["HeroMetricsBlock"];
  if (keepComparison) goldenSections.push("ComparisonMatrixBlock");
  if (flags.productsCount > 0 && !isExplicitlyHidden("ProductShowcaseGridBlock")) {
    goldenSections.push("ProductShowcaseGridBlock");
  }
  if (flags.hasHighlights && !keepComparison && !isExplicitlyHidden("FeatureHighlightsBlock")) {
    goldenSections.push("FeatureHighlightsBlock");
  }
  if (flags.hasCaseStudies && !isExplicitlyHidden("CaseStudiesBlock")) {
    goldenSections.push("CaseStudiesBlock");
  }
  if (flags.hasProcessSteps && !isExplicitlyHidden("ProcessTimelineBlock")) {
    goldenSections.push("ProcessTimelineBlock");
  }
  if (hasHomeBlockData("FactoryProofGalleryBlock", flags) && !isExplicitlyHidden("FactoryProofGalleryBlock")) {
    goldenSections.push("FactoryProofGalleryBlock");
  }
  if (flags.hasResources && !isExplicitlyHidden("ResourceDownloadsBlock")) {
    goldenSections.push("ResourceDownloadsBlock");
  } else if (flags.hasFaqs && !isExplicitlyHidden("BuyerFaqAccordionBlock")) {
    goldenSections.push("BuyerFaqAccordionBlock");
  }
  for (const locked of lockedTypes) {
    if (
      locked !== "RfqInquiryFormBlock" &&
      !goldenSections.includes(locked) &&
      !isExplicitlyHidden(locked) &&
      hasHomeBlockData(locked, flags)
    ) {
      goldenSections.push(locked);
    }
  }
  goldenSections.push("RfqInquiryFormBlock");

  const goldenSet = new Set(goldenSections);
  const hiddenAdded: string[] = [];
  for (const bt of allStandardHomeBlocks) {
    if (goldenSet.has(bt) || lockedTypes.has(bt)) continue;
    const scopedHidden = `home:${bt}`;
    if (!hiddenSet.has(bt) && !hiddenSet.has(scopedHidden)) {
      hiddenSet.add(scopedHidden);
      hiddenAdded.push(scopedHidden);
    }
  }

  homeLayout.sections = goldenSections;
  blueprint.hiddenBlocks = [...hiddenSet];
  blueprint.homepageProductLimit = Math.min(blueprint.homepageProductLimit ?? 6, 6);

  // 确保下沉的次级深度区块在内页（/about、/capability、/quality、分类页）完整承接
  const nextInner: Record<string, InnerPageLayout> = { ...(blueprint.innerPageLayouts ?? {}) };
  if (!nextInner.about) {
    nextInner.about = {
      heroVariant: "split",
      sections: [
        "HeroMetricsBlock",
        "MediaStoryBlock",
        "FactoryProofGalleryBlock",
        "ProcessTimelineBlock",
        "BrandLogoWallBlock",
        "TestimonialsBlock",
        "RfqInquiryFormBlock",
      ],
      accentTone: "tinted",
    };
  }
  if (!nextInner.quality) {
    nextInner.quality = {
      heroVariant: "split",
      sections: [
        "HeroMetricsBlock",
        "BrandLogoWallBlock",
        "FactoryProofGalleryBlock",
        "ProcessTimelineBlock",
        "ResourceDownloadsBlock",
        "RfqInquiryFormBlock",
      ],
      accentTone: "tinted",
    };
  }
  if (!nextInner.capability) {
    nextInner.capability = {
      heroVariant: "split",
      sections: [
        "HeroMetricsBlock",
        "FeatureHighlightsBlock",
        "FactoryProofGalleryBlock",
        "ProcessTimelineBlock",
        "ResourceDownloadsBlock",
        "RfqInquiryFormBlock",
      ],
      accentTone: "tinted",
    };
  }
  if (!nextInner["category-index"]) {
    nextInner["category-index"] = {
      heroVariant: "split",
      sections: ["ProductShowcaseGridBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
      accentTone: "default",
    };
  }
  blueprint.innerPageLayouts = nextInner;

  // 为 8 段黄金首页区块补齐交替背景节奏（#FFFFFF default / #F1F4F5-#F3F7F9 tinted），不覆盖已有显式变体
  const nextVariants: Record<string, BlockPresentation> = { ...(blueprint.blockVariants ?? {}) };
  const middleSections = goldenSections.filter(
    (bt) => bt !== "HeroMetricsBlock" && bt !== "RfqInquiryFormBlock"
  );
  middleSections.forEach((bt, idx) => {
    const key = `home:${bt}`;
    const tone: BlockPresentation["tone"] = idx % 2 === 0 ? "default" : "tinted";
    if (!nextVariants[key]) {
      nextVariants[key] = {
        tone,
        ...(bt === "CaseStudiesBlock" ? { variant: "cards" } : {}),
        ...(bt === "ProcessTimelineBlock" ? { variant: "connected-rail" } : {}),
        ...(bt === "FactoryProofGalleryBlock" ? { variant: "split-showcase" } : {}),
        ...(bt === "ResourceDownloadsBlock" ? { variant: "card-grid" } : {}),
      };
    } else if (!nextVariants[key].tone) {
      nextVariants[key] = { ...nextVariants[key], tone };
    }
  });
  if (!nextVariants["home:RfqInquiryFormBlock"]) {
    nextVariants["home:RfqInquiryFormBlock"] = { tone: "tinted" };
  }
  blueprint.blockVariants = nextVariants;

  return { slimmed: true, homeSections: goldenSections, hiddenAdded };
}

/** 内容驱动动态首页区块编排器：依据企业实际核验资产、B2B 设计技能配方与行业硬规，收敛首页至 8 段黄金异构结构并适配媒体画幅。 */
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

  const homeFlags = {
    productsCount: signals.productsCount,
    categoriesCount: signals.categoriesCount,
    hasSpecs: signals.hasSpecs,
    hasHighlights: signals.hasHighlights,
    hasCertifications: signals.hasCertifications,
    hasFactoryMetrics: signals.hasFactoryMetrics,
    hasFactoryMedia: signals.hasFactoryMedia,
    hasPartnerBrands: signals.hasPartnerBrands,
    hasProcessSteps: signals.hasProcessSteps,
    hasCaseStudies: signals.hasCaseStudies,
    hasResources: signals.hasResources,
    hasTestimonials: signals.hasTestimonials,
    hasStories: signals.hasStories,
    hasFaqs: signals.hasFaqs,
  };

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

  // 2. P1 内容驱动：优先保留核心案例与技术下载；证言与制造故事仅在首页总段数不超过 8 段时留在首页，超限时优雅下沉到内页（/about、/quality）
  if (signals.hasCaseStudies) {
    unhideAndInsert("CaseStudiesBlock", "RfqInquiryFormBlock", {
      variant: "cards",
      tone: "default",
    });
  }
  if (signals.hasResources) {
    unhideAndInsert("ResourceDownloadsBlock", "RfqInquiryFormBlock", { variant: "table" });
  }
  if (
    signals.hasTestimonials &&
    (sections.includes("TestimonialsBlock") ||
      countVisibleDataBackedHomeSections(sections, hidden, homeFlags) < GOLDEN_HOME_MAX_SECTIONS)
  ) {
    unhideAndInsert("TestimonialsBlock", "RfqInquiryFormBlock", {
      variant: tokens.surfaceMood === "warm-editorial" ? "featured-quote" : "quotes-grid",
    });
  }
  if (
    signals.hasStories &&
    (sections.includes("MediaStoryBlock") ||
      countVisibleDataBackedHomeSections(sections, hidden, homeFlags) < GOLDEN_HOME_MAX_SECTIONS)
  ) {
    unhideAndInsert("MediaStoryBlock", "RfqInquiryFormBlock", { variant: "split-left" });
  }

  // 2b. B2B 黄金首页信任前置：存在认证/工厂指标/合作品牌/案例时，确保 Trust 区块位于首页前 3 屏
  const promotedTrust = ensureTrustSectionInFirstThree(sections, hidden, {
    hasCertifications: signals.hasCertifications,
    hasFactoryMetrics: signals.hasFactoryMetrics,
    hasPartnerBrands: signals.hasPartnerBrands,
    hasCaseStudies: signals.hasCaseStudies,
  });
  if (promotedTrust) {
    contentDrivenSections.push(promotedTrust);
  }

  // 2b2. 满配档案首页黄金瘦身：当首页数据区块超过 8 段时，隐藏冗余分类矩阵与次级区块（次级内容完整保留在 /about、/capability、/quality 与分类页）
  slimHomeSectionsToGoldenEight({
    sections,
    hidden,
    industry: signals.industry,
    flags: homeFlags,
  });

  // 2c. 按 B2B 设计技能配方（homepageProductLimit 3–6 款）收敛首页核心产品网格列数与叙事说明（不删分类页全量产品）
  const homeProductCap = resolveHomepageProductCap(signals.b2bRecipe);
  const visibleHomeProductCount = Math.min(Math.max(signals.productsCount, 1), homeProductCap);
  const showcaseVariant: BlockPresentation = { ...(blockVariants["home:ProductShowcaseGridBlock"] ?? {}) };
  if (showcaseVariant.variant !== "compact-list") {
    showcaseVariant.columns = visibleHomeProductCount <= 2 ? "2" : visibleHomeProductCount === 4 ? "2" : "3";
  }
  const showcaseStep = narrativeSteps.find((s) => s.block_type === "ProductShowcaseGridBlock");
  if (showcaseStep && !showcaseStep.note.includes("款")) {
    showcaseStep.note = clipArchitectureText(
      `${showcaseStep.note}（首页收敛展示 ${signals.b2bRecipe.homepageProductLimit.min}–${homeProductCap} 款核心代表作，全量归入分类页）`,
      235
    );
  }

  // 3. P0 Stage 1.5 MediaProfile 画幅、视觉隐喻同源与无图感知适配（同步约束首页与分类页，杜绝 warm-editorial 裁切横图与拼凑感）
  const mp = signals.mediaProfile;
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

    if (mp.visualMetaphorMode === "mixed-needs-framing") {
      // 白底抠图与实景图混用时，统一卡片展示变体与柔和底盒比例避免拼凑感
      if (showcaseVariant.variant === "lookbook-grid") {
        showcaseVariant.variant = "spec-cards";
      }
      if (!showcaseVariant.mediaRatio || showcaseVariant.mediaRatio === "auto") {
        showcaseVariant.mediaRatio = mp.productOrientation === "square" ? "1:1" : "4:3";
      }
      if (!categoryShowcaseVariant.variant || categoryShowcaseVariant.variant === "lookbook-grid") {
        categoryShowcaseVariant.variant = "spec-cards";
      }
      if (!categoryShowcaseVariant.mediaRatio || categoryShowcaseVariant.mediaRatio === "auto") {
        categoryShowcaseVariant.mediaRatio = showcaseVariant.mediaRatio;
      }
      blockVariants["category-index:ProductShowcaseGridBlock"] = categoryShowcaseVariant;
    }
    blockVariants["home:ProductShowcaseGridBlock"] = showcaseVariant;
  } else {
    blockVariants["home:ProductShowcaseGridBlock"] = showcaseVariant;
  }

  return {
    home: {
      sections: sections.slice(0, 12),
      hidden_blocks: [...hidden],
      custom_blocks: customBlocks,
      block_variants: blockVariants,
      narrative_steps: narrativeSteps.slice(0, 12),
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

/** 构造基于可组合设计语法、B2B 设计技能配方、MediaProfile、创意简报与色板覆写的完整架构方案。 */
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
    mediaFrame?: DesignTokens["mediaFrame"];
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
  const b2bRecipe = signals.b2bRecipe;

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
  } else {
    // 通用细分赛道直接对齐 B2B 设计技能配方的 Google Fonts 推荐字体配对
    const recipeHeading = SUPPORTED_FONT_LOOKUP.get(b2bRecipe.recommendedFonts.heading.toLowerCase());
    const recipeBody = SUPPORTED_FONT_LOOKUP.get(b2bRecipe.recommendedFonts.body.toLowerCase());
    if (recipeHeading) tokens.headingFont = recipeHeading;
    if (recipeBody) tokens.bodyFont = recipeBody;
  }

  const recipeMono = SUPPORTED_FONT_LOOKUP.get(b2bRecipe.recommendedFonts.mono.toLowerCase());
  if (!tokens.monoFont && recipeMono) {
    tokens.monoFont = recipeMono;
  }

  // LLM 或显式外部覆写
  if (options.headerLayout) tokens.headerLayout = options.headerLayout;
  if (options.footerLayout) tokens.footerLayout = options.footerLayout;
  if (options.heroVariant) tokens.heroVariant = options.heroVariant;
  if (options.surfaceMood) tokens.surfaceMood = options.surfaceMood;
  if (options.surfaceColor) tokens.surfaceColor = options.surfaceColor;
  if (options.mediaFrame) tokens.mediaFrame = options.mediaFrame;

  const validHeading = options.headingFont ? SUPPORTED_FONT_LOOKUP.get(options.headingFont.toLowerCase()) : undefined;
  const validBody = options.bodyFont ? SUPPORTED_FONT_LOOKUP.get(options.bodyFont.toLowerCase()) : undefined;
  if (validHeading) tokens.headingFont = validHeading;
  if (validBody) tokens.bodyFont = validBody;
  if (tokens.headingFont === tokens.bodyFont) {
    tokens.bodyFont = tokens.headingFont === "Inter" ? "IBM Plex Sans" : "Inter";
  }

  const overridesIsClicheDefault = isDefaultClicheColorPair(
    options.primaryColor,
    options.accentColor
  );
  const warmIndustrialTrack = isCoolBaseWarmAccentTrack(signals.subVertical, b2bRecipe.archetype);
  const warmIndustrialPalette = resolveIndustrialWarmFlagshipPalette(signals.subVertical);

  if (options.primaryColor && !overridesIsClicheDefault) {
    tokens.primaryColor = ensureContrastOnWhite(options.primaryColor, tokens.primaryColor, 4.5);
  }
  let usedPhysicalAccent = false;
  if (options.accentColor && !overridesIsClicheDefault) {
    tokens.accentColor = ensureContrastOnWhite(options.accentColor, tokens.accentColor, 4.5);
  } else if (
    signals.mediaProfile?.suggestedAccentHex &&
    signals.mediaProfile.suggestedAccentHex.trim().toUpperCase() !== DEFAULT_AI_CLICHE_ACCENT
  ) {
    const candidateHex = signals.mediaProfile.suggestedAccentHex;
    // 工业阀门/CNC/OEM 赛道严守冷底暖点视觉张力：若物理采样色为冷蓝/灰蓝，保留深海蓝底盘配工业红橙/琥珀暖强调色
    const rejectColdMonochrome =
      warmIndustrialTrack &&
      isCoolBlueOrNeutralHex(candidateHex) &&
      !isCoolBlueOrNeutralHex(tokens.accentColor);
    if (!rejectColdMonochrome) {
      tokens.accentColor = ensureContrastOnWhite(candidateHex, tokens.accentColor, 4.5);
      usedPhysicalAccent = true;
    }
  }

  // 永久封堵未定制紫蓝模板色（#4F46E5）穿透到最终令牌（管理员单独显式覆盖除外）
  const explicitClicheAccent =
    !overridesIsClicheDefault &&
    options.accentColor?.trim().toUpperCase() === DEFAULT_AI_CLICHE_ACCENT;
  if (!explicitClicheAccent && tokens.accentColor.trim().toUpperCase() === DEFAULT_AI_CLICHE_ACCENT) {
    tokens.accentColor = warmIndustrialTrack
      ? warmIndustrialPalette.accentColor
      : palette.accentColor;
    if (tokens.primaryColor.trim().toUpperCase() === DEFAULT_AI_CLICHE_PRIMARY) {
      tokens.primaryColor = warmIndustrialTrack
        ? warmIndustrialPalette.primaryColor
        : palette.primaryColor;
    }
  }

  // 当检测到白底抠图与实景图混用且无显式媒体框偏好时，统一产品卡为柔和底盒样式避免拼凑感
  if (signals.mediaProfile?.visualMetaphorMode === "mixed-needs-framing" && !options.mediaFrame) {
    tokens.mediaFrame = "studio-cutout";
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

  const baseColorRationale = preserveArchetypePalette ? spec.colorRationale : palette.rationale;
  const colorRationale = clipArchitectureText(
    usedPhysicalAccent
      ? `遵循 60/30/10 单强调色纪律，主强调色 ${tokens.accentColor} 采样自实拍产品物理主色并校准至白底 WCAG AA >= 4.5:1。${baseColorRationale}`
      : baseColorRationale,
    395
  );
  const designThesis = clipArchitectureText(
    options.brief
      ? `${spec.designThesis}（已结合 B2B 配方 ${b2bRecipe.archetype}[${b2bRecipe.skills.join("+")}] 与创意方向「${options.brief.slice(0, 60)}」编排）`
      : `${spec.designThesis}（已接入 B2B 技能配方 ${b2bRecipe.archetype}：${b2bRecipe.skills.join(" + ")}，对标 ${b2bRecipe.benchmarkRef}）`,
    595
  );

  return WebDesignArchitectureSchema.parse({
    archetype_id: spec.id,
    concept_name: spec.conceptName,
    concept_tagline: spec.conceptTagline,
    design_thesis: designThesis,
    layout_rationale: spec.layoutRationale,
    color_rationale: colorRationale,
    typography: {
      heading_font: tokens.headingFont,
      body_font: tokens.bodyFont,
      cjk_font: cjkFont,
      mono_font: tokens.monoFont ?? resolvedTypo.monoFont,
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
 * 将已生成的架构方案与 Stage 1.5 `MediaProfile`、B2B 外贸信任/资源规范及行业硬规对齐（保护外部预先传入 `designArchitecture` 的建站路径）：
 * - 横图（`landscape` / `dominantProductRatio >= 1.1`）强制消除 `3:4` 竖框；
 * - 0 实拍图站点自动避开 `bento-showcase` 空洞并切换紧凑产品规格列表；
 * - `mixed-needs-framing` 统一产品卡媒体框为柔和底盒（`studio-cutout`），并在无长期偏好冲突时优先采用 `suggestedAccentHex`；
 * - 保证有信任资产时 Trust 区块位于首页前 3 屏、有 `resources` 时保留 `ResourceDownloadsBlock`、`components` 站点具备规格时不隐藏 `ComparisonMatrixBlock`。
 */
export function reconcileArchitectureWithMediaProfile(
  architecture: WebDesignArchitecture,
  dossier: EnterpriseDossier,
  mediaProfile?: MediaProfile,
  options?: { workspaceRoot?: string; preserveAccentColor?: boolean }
): WebDesignArchitecture {
  const next = structuredClone(architecture);
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const hasSpecs = dossier.products.some((p) => p.specs.length > 0);
  const longTermPrefs = hasLongTermPreferences(dossier.tenantId, options?.workspaceRoot)
    ? getLongTermPreferences(dossier.tenantId, options?.workspaceRoot)
    : undefined;

  if (industry === "components" && hasSpecs) {
    next.home_architecture.hidden_blocks = next.home_architecture.hidden_blocks.filter(
      (b) => b !== "ComparisonMatrixBlock" && b !== "home:ComparisonMatrixBlock"
    );
    if (!next.home_architecture.sections.includes("ComparisonMatrixBlock")) {
      const heroIdx = next.home_architecture.sections.indexOf("HeroMetricsBlock");
      next.home_architecture.sections.splice(heroIdx + 1, 0, "ComparisonMatrixBlock");
    }
  }

  // 有 resources 时确保首页保留 ResourceDownloadsBlock，不被静态原型静默丢弃
  if ((dossier.resources?.length ?? 0) > 0) {
    next.home_architecture.hidden_blocks = next.home_architecture.hidden_blocks.filter(
      (b) => b !== "ResourceDownloadsBlock" && b !== "home:ResourceDownloadsBlock"
    );
    if (!next.home_architecture.sections.includes("ResourceDownloadsBlock")) {
      const rfqIdx = next.home_architecture.sections.indexOf("RfqInquiryFormBlock");
      if (rfqIdx >= 0) next.home_architecture.sections.splice(rfqIdx, 0, "ResourceDownloadsBlock");
      else next.home_architecture.sections.push("ResourceDownloadsBlock");
    }
  }

  // 有信任资产时确保 Trust 区块位于首页前 3 屏
  const hiddenSet = new Set(next.home_architecture.hidden_blocks);
  ensureTrustSectionInFirstThree(next.home_architecture.sections, hiddenSet, {
    hasCertifications: dossier.trustSignals.certifications.length > 0,
    hasFactoryMetrics: dossier.trustSignals.factoryMetrics.length > 0,
    hasPartnerBrands: (dossier.partnerBrands?.length ?? 0) > 0,
    hasCaseStudies: (dossier.caseStudies?.length ?? 0) > 0,
  });
  slimHomeSectionsToGoldenEight({
    sections: next.home_architecture.sections,
    hidden: hiddenSet,
    industry,
    flags: buildDossierHomeFlags(dossier),
  });
  next.home_architecture.hidden_blocks = [...hiddenSet];
  next.home_architecture.sections = next.home_architecture.sections.slice(0, 12);

  const subVertical = detectCopySubVertical(dossier);
  const b2bRecipe = resolveB2bDesignSkillRecipe(dossier, {
    workspaceRoot: options?.workspaceRoot,
    subVertical: subVertical !== "default" ? subVertical : undefined,
  });
  const warmIndustrialTrack = isCoolBaseWarmAccentTrack(subVertical, b2bRecipe.archetype);
  const warmIndustrialPalette = resolveIndustrialWarmFlagshipPalette(subVertical);

  // 先永久封堵未定制紫蓝模板色（#4F46E5）通过外部传入或缓存架构穿透，再进入物理采色对齐，防止冷蓝采样色借紫蓝冷底洗白暖色板
  if (
    !options?.preserveAccentColor &&
    next.design_tokens.accentColor.trim().toUpperCase() === DEFAULT_AI_CLICHE_ACCENT
  ) {
    next.design_tokens.accentColor = warmIndustrialPalette.accentColor;
    if (next.design_tokens.primaryColor.trim().toUpperCase() === DEFAULT_AI_CLICHE_PRIMARY) {
      next.design_tokens.primaryColor = warmIndustrialPalette.primaryColor;
    }
  }

  if (mediaProfile) {
    // 60/30/10 单强调色：物理采样主色在未与显式覆写或长期偏好冲突时生效；工业冷底暖点赛道不接受冷蓝单色覆盖
    if (
      mediaProfile.suggestedAccentHex &&
      mediaProfile.suggestedAccentHex.trim().toUpperCase() !== DEFAULT_AI_CLICHE_ACCENT &&
      !options?.preserveAccentColor &&
      !longTermPrefs?.accentColor
    ) {
      const rejectColdMonochrome =
        warmIndustrialTrack &&
        isCoolBlueOrNeutralHex(mediaProfile.suggestedAccentHex) &&
        !isCoolBlueOrNeutralHex(next.design_tokens.accentColor);
      if (!rejectColdMonochrome) {
        next.design_tokens.accentColor = ensureContrastOnWhite(
          mediaProfile.suggestedAccentHex,
          next.design_tokens.accentColor,
          4.5
        );
      }
    }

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

    if (mediaProfile.visualMetaphorMode === "mixed-needs-framing") {
      if (!longTermPrefs?.mediaFrame) {
        next.design_tokens.mediaFrame = "studio-cutout";
      }
      if (curShowcase.variant === "lookbook-grid") {
        curShowcase.variant = "spec-cards";
      }
      if (!curShowcase.mediaRatio || curShowcase.mediaRatio === "auto") {
        curShowcase.mediaRatio = mediaProfile.productOrientation === "square" ? "1:1" : "4:3";
      }
      next.home_architecture.block_variants[showcaseKey] = curShowcase;
      if (!curCategoryShowcase.variant || curCategoryShowcase.variant === "lookbook-grid") {
        curCategoryShowcase.variant = "spec-cards";
      }
      if (!curCategoryShowcase.mediaRatio || curCategoryShowcase.mediaRatio === "auto") {
        curCategoryShowcase.mediaRatio = curShowcase.mediaRatio;
      }
      next.home_architecture.block_variants["category-index:ProductShowcaseGridBlock"] = curCategoryShowcase;
    }
  }

  if (next.design_grammar) {
    next.design_grammar.hero_style = next.design_tokens.heroVariant;
  }

  // 永久封堵未定制紫蓝模板色（#4F46E5）通过外部传入或缓存架构穿透
  if (
    !options?.preserveAccentColor &&
    next.design_tokens.accentColor.trim().toUpperCase() === DEFAULT_AI_CLICHE_ACCENT
  ) {
    next.design_tokens.accentColor = warmIndustrialPalette.accentColor;
    if (next.design_tokens.primaryColor.trim().toUpperCase() === DEFAULT_AI_CLICHE_PRIMARY) {
      next.design_tokens.primaryColor = warmIndustrialPalette.primaryColor;
    }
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

/** 买家采购任务画像分类（驱动页面约束与结构候选分化）。 */
export type BuyerWorkflowKind =
  | "industrial-robotics"
  | "sensors-components"
  | "apparel-knitwear"
  | "photo-scarce-optics";

/** 两个编译站点之间的结构距离分解（纯样式变更如色板、字体、文案、装饰 SVG 必须返回 total === 0）。 */
export interface StructuralDistanceBreakdown {
  total: number;
  blockEditDistance: number;
  primaryInteractionDiff: number;
  aboveFoldDiff: number;
  mediaRatioDiff: number;
}

/** 结构候选试编译与择优的输入选项。 */
export interface SelectStructuralCandidateOptions {
  mediaProfile?: MediaProfile;
  designBrief?: string;
  redesign?: boolean;
  previousCandidateId?: string;
  overrides?: { primaryColor?: string; accentColor?: string };
}

/** 结构候选试编译与择优的输出结果。 */
export interface StructuralCandidateSelectionResult {
  blueprint: TemplateBlueprint;
  pageDesignPlan: PageDesignPlan;
  selectedCandidateId: string;
  variationIndex: number;
  buyerWorkflow: BuyerWorkflowKind;
  compiledSite: CompiledTenantSite;
  pairwiseDistances: Array<{
    a: string;
    b: string;
    distance: StructuralDistanceBreakdown;
  }>;
}

interface BuyerTaskContext {
  workflow: BuyerWorkflowKind;
  industry: IndustryKind;
  subVertical: CopySubVertical;
  uniqueRealPhotos: number;
  hasRealHeroPhoto: boolean;
  hasRealFactoryPhoto: boolean;
  photoScarce: boolean;
  productsCount: number;
  categoriesCount: number;
  comparableSpecProducts: number;
  hasComparableCategory: boolean;
  hasCaseStudies: boolean;
  hasResources: boolean;
  hasHighlights: boolean;
  hasProcessSteps: boolean;
  hasStories: boolean;
  hasTestimonials: boolean;
  hasFaqs: boolean;
}

interface BuiltStructuralCandidate {
  id: string;
  label: string;
  targetArchetypeId: string;
  blueprint: TemplateBlueprint;
  pages: PageDesignPlanEntry[];
  pageConstraints: ScopedPageConstraint[];
  workflowPriorityBonus: number;
  rationale: string;
}

/** 仅认可非 SVG 位图 URL 作为真实实拍视觉素材，装饰性 SVG 一律不计入结构距离与媒体占比。 */
function isRealMediaSrc(src: unknown): boolean {
  return (
    typeof src === "string" &&
    src.trim().length > 0 &&
    !/\.svg(?:[?#]|$)/i.test(src.trim())
  );
}

/** 统计企业档案中按原件去重后的已核验实拍图数量（兼容未传 mediaProfile 的纯内存调用）。 */
function countVerifiedRealPhotosFromDossier(dossier: EnterpriseDossier): number {
  const keys = new Set<string>();
  if (isVerifiedRealPhoto(dossier.heroMedia)) {
    keys.add(getMediaOriginKey(dossier.heroMedia!));
  }
  for (const asset of dossier.factoryMedia ?? []) {
    if (isVerifiedRealPhoto(asset)) keys.add(getMediaOriginKey(asset));
  }
  for (const prod of dossier.products) {
    for (const asset of prod.mediaAssets) {
      if (isVerifiedRealPhoto(asset)) keys.add(getMediaOriginKey(asset));
    }
  }
  for (const story of dossier.stories ?? []) {
    if (isVerifiedRealPhoto(story.image)) keys.add(getMediaOriginKey(story.image!));
  }
  for (const cs of dossier.caseStudies ?? []) {
    if (isVerifiedRealPhoto(cs.image)) keys.add(getMediaOriginKey(cs.image!));
  }
  return keys.size;
}

/** 判断指定产品集合中是否至少有 2 款产品具备可比规格字段。 */
function hasComparableSpecPair(products: EnterpriseDossier["products"]): boolean {
  const withSpecs = products.filter((p) => p.specs.length > 0);
  if (withSpecs.length < 2) return false;
  const keyCounts = new Map<string, number>();
  for (const prod of withSpecs) {
    const seen = new Set<string>();
    for (const spec of prod.specs) {
      const k = spec.key.trim().toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
    }
  }
  return [...keyCounts.values()].some((count) => count >= 2);
}

/** 分析企业档案的产品规模、可比规格、实拍图充足度与买家采购流程画像。 */
export function detectBuyerWorkflow(
  dossier: EnterpriseDossier,
  mediaProfile?: MediaProfile
): BuyerWorkflowKind {
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const subVertical = detectCopySubVertical(dossier);
  const uniqueRealPhotos =
    mediaProfile?.uniqueRealPhotos ?? countVerifiedRealPhotosFromDossier(dossier);
  const corpus = [
    dossier.tenantId,
    dossier.legalName,
    ...Object.values(dossier.brandName),
    ...dossier.categories.flatMap((c) => Object.values(c.names)),
    ...dossier.products.slice(0, 12).flatMap((p) => [...Object.values(p.names), ...p.applications]),
  ]
    .join(" ")
    .toLowerCase();

  if (
    industry === "apparel" ||
    subVertical === "knitwear-atelier" ||
    subVertical === "activewear-odm" ||
    /服装|针织|羊绒|服饰|成衣|瑜伽|knitwear|apparel|garment|activewear|textile/.test(corpus)
  ) {
    return "apparel-knitwear";
  }

  const isOpticsDomain =
    subVertical === "optics-vision" ||
    /光学|远心镜头|机器视觉|镜头|准直|微光学|optics|telecentric|collimator|machine-vision|micro-optics|spectro/.test(corpus);
  const hasSvgDiagramPlaceholder =
    Boolean(dossier.heroMedia?.path && /\.svg(?:[?#]|$)/i.test(dossier.heroMedia.path)) ||
    Boolean(dossier.factoryMedia?.some((m) => /\.svg(?:[?#]|$)/i.test(m.path)));
  if (
    (isOpticsDomain && uniqueRealPhotos < Math.max(2, dossier.products.length)) ||
    (uniqueRealPhotos === 0 && industry === "components" && hasSvgDiagramPlaceholder)
  ) {
    return "photo-scarce-optics";
  }

  const isHeavyIndustrialVertical =
    subVertical === "valve-fluid" ||
    subVertical === "cnc-machining" ||
    subVertical === "laser-photonics" ||
    subVertical === "new-energy-bess" ||
    subVertical === "food-beverage-machinery";

  const isSensorOrComponent =
    !isHeavyIndustrialVertical &&
    (industry === "components" ||
      subVertical === "electronics-oem" ||
      subVertical === "filtration-hvac" ||
      /传感|变送器|流量计|液位|仪表|连接器|紧固件|模具|注塑|sensor|transmitter|flowmeter|instrumentation|connector|pcba|fastener|mould|mold/.test(corpus));
  if (isSensorOrComponent) {
    return "sensors-components";
  }

  return "industrial-robotics";
}

/** 提取买家任务规划所需的全部结构与素材上下文。 */
function analyzeBuyerTaskContext(
  dossier: EnterpriseDossier,
  mediaProfile?: MediaProfile
): BuyerTaskContext {
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const subVertical = detectCopySubVertical(dossier);
  const uniqueRealPhotos =
    mediaProfile?.uniqueRealPhotos ?? countVerifiedRealPhotosFromDossier(dossier);
  const hasRealHeroPhoto =
    mediaProfile?.hasHeroPhoto ?? isVerifiedRealPhoto(dossier.heroMedia);
  const hasRealFactoryPhoto =
    mediaProfile?.hasFactoryPhoto ??
    (dossier.factoryMedia ?? []).some((m) => isVerifiedRealPhoto(m));
  const workflow = detectBuyerWorkflow(dossier, mediaProfile);
  const comparableSpecProducts = dossier.products.filter((p) => p.specs.length > 0).length;
  const hasComparableCategory = dossier.categories.some((cat) =>
    hasComparableSpecPair(dossier.products.filter((p) => p.categorySlug === cat.slug))
  );

  return {
    workflow,
    industry,
    subVertical,
    uniqueRealPhotos,
    hasRealHeroPhoto,
    hasRealFactoryPhoto,
    photoScarce: workflow === "photo-scarce-optics" || uniqueRealPhotos === 0,
    productsCount: dossier.products.length,
    categoriesCount: dossier.categories.length,
    comparableSpecProducts,
    hasComparableCategory,
    hasCaseStudies: (dossier.caseStudies?.length ?? 0) > 0,
    hasResources: (dossier.resources?.length ?? 0) > 0,
    hasHighlights: (dossier.highlights?.length ?? 0) > 0,
    hasProcessSteps: (dossier.processSteps?.length ?? 0) > 0,
    hasStories: (dossier.stories?.length ?? 0) > 0,
    hasTestimonials: (dossier.testimonials?.length ?? 0) > 0,
    hasFaqs: dossier.products.some((p) => p.faqs.length > 0),
  };
}

/** 计算两个字符串数组的 Levenshtein 编辑距离。 */
function levenshteinSequence(a: readonly string[], b: readonly string[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[n];
}

/** 提取区块结构签名（包含容器槽位类型，但严格剥离文案、配色、字体与装饰图）。 */
function serializeBlockStructure(block: CompiledBlock): string {
  if (!block.slots || Object.keys(block.slots).length === 0) {
    return block.blockType;
  }
  const slotSig = Object.keys(block.slots)
    .sort()
    .map((slot) => `${slot}:${block.slots![slot].map((child) => child.blockType).join("+")}`)
    .join("|");
  return `${block.blockType}[${slotSig}]`;
}

/** 识别编译后首页的首要交互结构模式。 */
function classifyHomePrimaryInteraction(page: CompiledPage | undefined): string {
  if (!page || page.blocks.length === 0) return "empty";
  const bodyBlocks = page.blocks.filter(
    (b) => b.blockType !== "HeroMetricsBlock" && b.blockType !== "RfqInquiryFormBlock"
  );
  const firstBody = bodyBlocks[0]?.blockType ?? "none";
  const hasComparison = page.blocks.some((b) => b.blockType === "ComparisonMatrixBlock");
  const showcase = page.blocks.find((b) => b.blockType === "ProductShowcaseGridBlock");
  const rawVariant = showcase?.presentation?.variant;
  const showcaseMode =
    rawVariant === "compact-list"
      ? "compact-list"
      : rawVariant === "lookbook-grid"
        ? "lookbook-grid"
        : "default";
  return `${firstBody}|cmp:${hasComparison ? 1 : 0}|show:${showcaseMode}`;
}

/** 识别编译后分类页的首要买家交互模式。 */
function classifyCategoryPrimaryInteraction(page: CompiledPage): string {
  const types = page.blocks.map((b) => b.blockType);
  const first = types[0] ?? "none";
  const hasHero = types.includes("HeroMetricsBlock");
  const hasCases = types.includes("CaseStudiesBlock");
  const hasHighlights = types.includes("FeatureHighlightsBlock");
  const hasCmp = types.includes("ComparisonMatrixBlock");
  const showcase = page.blocks.find((b) => b.blockType === "ProductShowcaseGridBlock");
  const rawVariant = showcase?.presentation?.variant;
  const showcaseMode =
    rawVariant === "compact-list"
      ? "compact"
      : rawVariant === "lookbook-grid"
        ? "lookbook"
        : "grid";

  if (first === "ComparisonMatrixBlock") return "comparison-first";
  if (hasHero && hasCases && hasCmp) return "scenario-cases-comparison";
  if (hasHero && hasCases) return "scenario-cases";
  if (hasHero && hasCmp) return "hero-spec-comparison";
  if (hasHighlights && !hasHero && hasCmp) return "capabilities-spec-comparison";
  if (hasHighlights && !hasHero) return "capabilities-compact";
  if (!hasHero && !hasCmp && showcaseMode === "lookbook") return "lookbook-inquiry";
  if (!hasHero && !hasCmp && showcaseMode === "compact") return "compact-catalog-inquiry";
  if (!hasHero && !hasCmp) return "catalog-direct-inquiry";
  if (hasCmp && showcaseMode === "compact") return "compact-spec-comparison";
  return "catalog-comparison";
}

/** 提取首屏（首个区块）的构图结构签名，完全忽略配色、字体、文案和装饰性 SVG。 */
function classifyAboveFoldComposition(page: CompiledPage | undefined): string {
  const first = page?.blocks[0];
  if (!first) return "empty";
  if (first.blockType === "HeroMetricsBlock") {
    const props = first.props as {
      heroImage?: { src?: unknown };
      slides?: Array<{ image?: { src?: unknown } }>;
      metrics?: unknown[];
    };
    const hasRealHeroImage =
      isRealMediaSrc(props.heroImage?.src) ||
      Boolean(props.slides?.some((slide) => isRealMediaSrc(slide.image?.src)));
    const realSlideCount = (props.slides ?? []).filter((slide) =>
      isRealMediaSrc(slide.image?.src)
    ).length;
    const variant = first.presentation?.variant ?? "default";
    const hasMetrics = Array.isArray(props.metrics) && props.metrics.length > 0;
    return `HeroMetricsBlock|v:${variant}|media:${hasRealHeroImage ? 1 : 0}|slides:${realSlideCount >= 2 ? 1 : 0}|metrics:${hasMetrics ? 1 : 0}`;
  }
  const rawVariant = first.presentation?.variant;
  const structuralVariant =
    rawVariant === "compact-list" || rawVariant === "lookbook-grid"
      ? rawVariant
      : "default";
  return `${first.blockType}|v:${structuralVariant}`;
}

/** 判断区块是否实际承载了非 SVG 真实主视觉或产品实拍图片槽位。 */
function blockHasRealMediaSlot(block: CompiledBlock): boolean {
  const props = block.props as Record<string, unknown>;
  if (block.blockType === "HeroMetricsBlock") {
    const heroImage = props.heroImage as { src?: unknown } | undefined;
    const slides = props.slides as Array<{ image?: { src?: unknown } }> | undefined;
    return (
      isRealMediaSrc(heroImage?.src) ||
      Boolean(slides?.some((slide) => isRealMediaSrc(slide.image?.src)))
    );
  }
  if (block.blockType === "ProductShowcaseGridBlock") {
    const products = props.products as Array<{ image?: { src?: unknown } }> | undefined;
    return Boolean(products?.some((item) => isRealMediaSrc(item.image?.src)));
  }
  if (block.blockType === "CategoryMatrixBlock") {
    const categories = props.categories as Array<{ coverImage?: { src?: unknown } }> | undefined;
    return Boolean(categories?.some((item) => isRealMediaSrc(item.coverImage?.src)));
  }
  if (block.blockType === "FactoryProofGalleryBlock") {
    const gallery = props.gallery as Array<{ src?: unknown }> | undefined;
    return Boolean(gallery?.some((item) => isRealMediaSrc(item.src)));
  }
  if (block.blockType === "MediaStoryBlock") {
    const image = props.image as { src?: unknown } | undefined;
    return isRealMediaSrc(image?.src);
  }
  if (block.blockType === "CaseStudiesBlock") {
    const cases = props.cases as Array<{ image?: { src?: unknown } }> | undefined;
    return Boolean(cases?.some((item) => isRealMediaSrc(item.image?.src)));
  }
  if (block.slots) {
    return Object.values(block.slots).some((children) =>
      children.some((child) => blockHasRealMediaSlot(child))
    );
  }
  return false;
}

/** 计算默认语种首页与分类页中携带真实主图槽位的区块占比。 */
function computePrimaryMediaSlotRatio(pages: CompiledPage[]): number {
  const allBlocks = pages.flatMap((page) => page.blocks);
  if (allBlocks.length === 0) return 0;
  const mediaBlocks = allBlocks.filter((block) => blockHasRealMediaSlot(block)).length;
  return mediaBlocks / allBlocks.length;
}

/**
 * 计算两个已编译站点之间的真实结构距离（WP-07）：
 * - 基于默认语种 `home` 与 `category-index` 的区块序列编辑距离、首要交互类型差异、首屏构图差异与真实主体图片占比差异；
 * - 仅改配色、字体、文案或装饰性 SVG 时，所有维度均为 0（`total === 0`），视为同一结构。
 */
export function computeStructuralDistance(
  siteA: CompiledTenantSite,
  siteB: CompiledTenantSite
): StructuralDistanceBreakdown {
  const homeA = siteA.pages.find(
    (p) => p.locale === siteA.defaultLocale && p.pageType === "home"
  );
  const homeB = siteB.pages.find(
    (p) => p.locale === siteB.defaultLocale && p.pageType === "home"
  );
  const catsA = siteA.pages
    .filter((p) => p.locale === siteA.defaultLocale && p.pageType === "category-index")
    .sort((x, y) => x.route.localeCompare(y.route));
  const catsB = siteB.pages
    .filter((p) => p.locale === siteB.defaultLocale && p.pageType === "category-index")
    .sort((x, y) => x.route.localeCompare(y.route));

  const homeSeqA = homeA ? homeA.blocks.map(serializeBlockStructure) : [];
  const homeSeqB = homeB ? homeB.blocks.map(serializeBlockStructure) : [];
  const homeEdit = levenshteinSequence(homeSeqA, homeSeqB);

  const routesA = new Map(catsA.map((p) => [p.route, p]));
  const routesB = new Map(catsB.map((p) => [p.route, p]));
  const sharedRoutes = [...routesA.keys()].filter((route) => routesB.has(route));
  let categoryEdit = 0;
  if (sharedRoutes.length > 0 || (catsA.length === 0 && catsB.length === 0)) {
    const unionRoutes = [...new Set([...routesA.keys(), ...routesB.keys()])].sort();
    for (const route of unionRoutes) {
      const seqA = routesA.get(route)?.blocks.map(serializeBlockStructure) ?? [];
      const seqB = routesB.get(route)?.blocks.map(serializeBlockStructure) ?? [];
      categoryEdit += levenshteinSequence(seqA, seqB);
    }
  } else {
    const maxCats = Math.max(catsA.length, catsB.length);
    for (let i = 0; i < maxCats; i += 1) {
      const seqA = catsA[i]?.blocks.map(serializeBlockStructure) ?? [];
      const seqB = catsB[i]?.blocks.map(serializeBlockStructure) ?? [];
      categoryEdit += levenshteinSequence(seqA, seqB);
    }
  }
  const blockEditDistance = homeEdit + categoryEdit;

  const homeInteractionDiff =
    classifyHomePrimaryInteraction(homeA) !== classifyHomePrimaryInteraction(homeB) ? 1 : 0;
  const catInteractionA = catsA.map(classifyCategoryPrimaryInteraction).join(",");
  const catInteractionB = catsB.map(classifyCategoryPrimaryInteraction).join(",");
  const primaryInteractionDiff =
    homeInteractionDiff + (catInteractionA !== catInteractionB ? 1 : 0);

  const homeAboveFoldDiff =
    classifyAboveFoldComposition(homeA) !== classifyAboveFoldComposition(homeB) ? 1 : 0;
  const catAboveFoldA = catsA.map(classifyAboveFoldComposition).join(",");
  const catAboveFoldB = catsB.map(classifyAboveFoldComposition).join(",");
  const aboveFoldDiff = homeAboveFoldDiff + (catAboveFoldA !== catAboveFoldB ? 1 : 0);

  const pagesA = [...(homeA ? [homeA] : []), ...catsA];
  const pagesB = [...(homeB ? [homeB] : []), ...catsB];
  const ratioA = computePrimaryMediaSlotRatio(pagesA);
  const ratioB = computePrimaryMediaSlotRatio(pagesB);
  const mediaRatioDiff = Number(Math.abs(ratioA - ratioB).toFixed(4));

  const total = Number(
    (blockEditDistance + primaryInteractionDiff + aboveFoldDiff + mediaRatioDiff).toFixed(4)
  );

  return {
    total,
    blockEditDistance,
    primaryInteractionDiff,
    aboveFoldDiff,
    mediaRatioDiff,
  };
}

/** 将区块约束与排布同步回模板蓝图（同时写入 pageConstraints 与内页 sections，使 WP-06 编译器产生真实分化）。 */
function applyCandidateConstraintsToBlueprint(
  blueprint: TemplateBlueprint,
  constraints: ScopedPageConstraint[],
  options: {
    homeBlockVariants?: Record<string, BlockPresentation>;
    categoryBlockVariant?: BlockPresentation;
    heroVariant?: HeroVariant;
    heroCarousel?: boolean;
    catalogFinder?: boolean;
  }
): TemplateBlueprint {
  const next = structuredClone(blueprint);
  next.pageConstraints = structuredClone(constraints);

  if (options.heroVariant) next.designTokens.heroVariant = options.heroVariant;
  if (typeof options.heroCarousel === "boolean") {
    next.designTokens.heroCarousel = options.heroCarousel;
  }
  if (typeof options.catalogFinder === "boolean") {
    next.designTokens.catalogFinder = options.catalogFinder;
  }

  const nextVariants: Record<string, BlockPresentation> = { ...(next.blockVariants ?? {}) };
  if (options.homeBlockVariants) {
    for (const [k, v] of Object.entries(options.homeBlockVariants)) {
      nextVariants[k] = { ...(nextVariants[k] ?? {}), ...v };
    }
  }
  if (options.categoryBlockVariant) {
    nextVariants["category-index:ProductShowcaseGridBlock"] = {
      ...(nextVariants["category-index:ProductShowcaseGridBlock"] ?? {}),
      ...options.categoryBlockVariant,
    };
  }
  if (Object.keys(nextVariants).length > 0) {
    next.blockVariants = nextVariants;
  }

  const nextInner: Record<string, InnerPageLayout> = { ...(next.innerPageLayouts ?? {}) };
  const hiddenSet = new Set(next.hiddenBlocks ?? []);

  for (const scoped of constraints) {
    if (scoped.pageType === "home" && scoped.blockOrder?.length) {
      const homeLayout = next.pageLayouts.find((l) => l.pageType === "home");
      if (homeLayout) {
        homeLayout.sections = [...scoped.blockOrder];
      }
      for (const c of scoped.constraints) {
        if (c.rule === "forbidden") {
          hiddenSet.add(`home:${c.blockType}`);
        } else {
          hiddenSet.delete(`home:${c.blockType}`);
          hiddenSet.delete(c.blockType);
        }
      }
    } else if (scoped.pageType === "category-index" && scoped.blockOrder?.length) {
      nextInner["category-index"] = {
        ...(nextInner["category-index"] ?? {}),
        sections: [...scoped.blockOrder],
      };
      for (const c of scoped.constraints) {
        if (c.rule === "forbidden") {
          hiddenSet.add(`category-index:${c.blockType}`);
        } else {
          hiddenSet.delete(`category-index:${c.blockType}`);
        }
      }
    } else if (scoped.pageType === "product-detail" && scoped.blockOrder?.length) {
      nextInner["product-detail"] = {
        ...(nextInner["product-detail"] ?? {}),
        sections: [...scoped.blockOrder],
      };
      for (const c of scoped.constraints) {
        if (c.rule === "forbidden") {
          hiddenSet.add(`product-detail:${c.blockType}`);
        } else {
          hiddenSet.delete(`product-detail:${c.blockType}`);
        }
      }
    }
  }

  if (Object.keys(nextInner).length > 0) {
    next.innerPageLayouts = nextInner;
  }
  if (hiddenSet.size > 0) {
    next.hiddenBlocks = [...hiddenSet];
  } else {
    delete next.hiddenBlocks;
  }

  return next;
}

/** 针对不同买家采购画像，构造最多 3 个真正异构的结构候选（资料不足时不强凑）。 */
function generateBuyerTaskCandidates(
  dossier: EnterpriseDossier,
  baseBlueprint: TemplateBlueprint,
  ctx: BuyerTaskContext
): BuiltStructuralCandidate[] {
  const candidates: BuiltStructuralCandidate[] = [];
  const defaultLoc = dossier.defaultLocale;
  const firstCatSlug = dossier.categories[0]?.slug;
  const firstProdSlug = dossier.products[0]?.slug;

  const makeEntry = (
    pageType: string,
    audience: string,
    primaryAction: string,
    entryPoints: string[],
    constraints: PageBlockConstraint[],
    extra?: { route?: string; category?: string }
  ): PageDesignPlanEntry => ({
    pageType,
    ...(extra?.route ? { route: extra.route } : {}),
    ...(extra?.category ? { category: extra.category } : {}),
    audience,
    primaryAction,
    entryPoints,
    constraints,
  });

  if (ctx.workflow === "apparel-knitwear") {
    // 候选 1：系列画册 + 款式筛选 + 打样询盘（显式禁用 ComparisonMatrixBlock）
    const c1HomeConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "呈现季卡主题、面料质感与打样周期" },
      { blockType: "ProductShowcaseGridBlock", rule: "required", position: 1, reason: "以杂志画册网格优先展示核心成衣系列" },
      ...(ctx.hasStories ? [{ blockType: "MediaStoryBlock", rule: "optional" as const, reason: "叙述工坊纱线与织造工艺" }] : []),
      ...(ctx.hasProcessSteps ? [{ blockType: "ProcessTimelineBlock", rule: "optional" as const, reason: "说明选纱、打样到大货的交付节奏" }] : []),
      { blockType: "ComparisonMatrixBlock", rule: "forbidden", reason: "服装与针织品类以画册视觉和面料手感为主，禁用工业参数对照表" },
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "承接面料色卡与打样询盘" },
    ];
    const c1CatConstraints: PageBlockConstraint[] = [
      { blockType: "ProductShowcaseGridBlock", rule: "required", position: 0, reason: "分类页直接进入系列画册与款式筛选" },
      { blockType: "ComparisonMatrixBlock", rule: "forbidden", reason: "服装与针织分类页显式禁用工业规格对比矩阵" },
      { blockType: "HeroMetricsBlock", rule: "forbidden", reason: "避免工业指标首屏打断系列画册浏览体验" },
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "承接款号询样与定制 MOQ 报价" },
    ];
    const c1DetailConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "突出成衣主图组与上身细节画廊" },
      { blockType: "ProductSpecTableBlock", rule: "required", position: 1, reason: "展示面料成分、克重、尺码与起订量" },
      ...(ctx.hasProcessSteps ? [{ blockType: "ProcessTimelineBlock", rule: "optional" as const, reason: "交代打样周期与放码流程" }] : []),
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "承接单款打样与色卡索取" },
    ];
    const c1Scoped: ScopedPageConstraint[] = [
      {
        pageType: "home",
        buyerAction: "explore-collection-and-request-sample",
        blockOrder: [
          "HeroMetricsBlock",
          "ProductShowcaseGridBlock",
          ...(ctx.hasStories ? ["MediaStoryBlock"] : []),
          ...(ctx.hasProcessSteps ? ["ProcessTimelineBlock"] : []),
          ...(ctx.hasTestimonials ? ["TestimonialsBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1HomeConstraints,
      },
      {
        pageType: "category-index",
        buyerAction: "collection-lookbook-style-filter-sample-inquiry",
        allowHeroHoist: false,
        blockOrder: ["ProductShowcaseGridBlock", "RfqInquiryFormBlock"],
        constraints: c1CatConstraints,
      },
      {
        pageType: "product-detail",
        buyerAction: "gallery-fabric-details-sampling",
        blockOrder: [
          "HeroMetricsBlock",
          "ProductSpecTableBlock",
          ...(ctx.hasProcessSteps ? ["ProcessTimelineBlock"] : []),
          ...(ctx.hasFaqs ? ["BuyerFaqAccordionBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1DetailConstraints,
      },
    ];
    const lookbookRatio: BlockPresentation["mediaRatio"] =
      dossier.products.some((p) => p.mediaAssets.some((m) => m.height > m.width)) ? "3:4" : "4:3";
    candidates.push({
      id: "apparel-lookbook-atelier",
      label: "服装针织 · 系列画册与询样结构",
      targetArchetypeId: "kinfolk-textile-atelier",
      blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c1Scoped, {
        homeBlockVariants: {
          "home:ProductShowcaseGridBlock": { variant: "lookbook-grid", mediaRatio: lookbookRatio },
        },
        categoryBlockVariant: { variant: "lookbook-grid", mediaRatio: lookbookRatio },
        heroCarousel: false,
        catalogFinder: false,
      }),
      pages: [
        makeEntry("home", "海外独立品牌主理人与买手", "浏览季度系列主题、面料工艺并预约打样", ["系列画册陈列", "面料工坊故事", "打样询盘"], c1HomeConstraints, { route: `/${defaultLoc}` }),
        makeEntry("category-index", "按品类选款的服装买手", "浏览系列画册、按款式筛选并提交询样", ["系列画册网格", "款式筛选条", "打样询盘表单"], c1CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
        makeEntry("product-detail", "核对面料与打样条件的采购经理", "查看主图组、面料克重成分与打样交期", ["多角度主图画廊", "面料与起订规格表", "单款打样表单"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
      ],
      pageConstraints: c1Scoped,
      workflowPriorityBonus: 30,
      rationale: "服装针织类目最契合系列画册浏览与款式询样路径，并显式禁用工业对比矩阵。",
    });

    // 候选 2：仅在具备亮点或工艺故事时提供“工艺亮点 + 系列画册”结构
    if (ctx.hasHighlights || ctx.hasStories) {
      const c2CatConstraints: PageBlockConstraint[] = [
        { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "以系列主题视觉首屏引入本季风格" },
        { blockType: "ProductShowcaseGridBlock", rule: "required", position: 1, reason: "画册陈列本系列款式" },
        ...(ctx.hasHighlights ? [{ blockType: "FeatureHighlightsBlock", rule: "required" as const, position: 2, reason: "补充面料支数、起订量与环保认证优势" }] : []),
        { blockType: "ComparisonMatrixBlock", rule: "forbidden", reason: "服装品类禁用工业参数对比表" },
        { blockType: "RfqInquiryFormBlock", rule: "required", reason: "引导预约色卡与样衣开发" },
      ];
      const c2HomeOrder = [
        "HeroMetricsBlock",
        ...(ctx.hasStories ? ["MediaStoryBlock"] : []),
        ...(ctx.hasHighlights ? ["FeatureHighlightsBlock"] : []),
        "ProductShowcaseGridBlock",
        "RfqInquiryFormBlock",
      ];
      const c2Scoped: ScopedPageConstraint[] = [
        {
          pageType: "home",
          buyerAction: "craft-story-then-lookbook",
          blockOrder: c2HomeOrder,
          constraints: c1HomeConstraints,
        },
        {
          pageType: "category-index",
          buyerAction: "editorial-hero-lookbook-and-fabric-highlights",
          blockOrder: [
            "HeroMetricsBlock",
            "ProductShowcaseGridBlock",
            ...(ctx.hasHighlights ? ["FeatureHighlightsBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: c2CatConstraints,
        },
        c1Scoped[2],
      ];
      candidates.push({
        id: "apparel-editorial-craft-led",
        label: "服装针织 · 面料叙事与工艺亮点结构",
        targetArchetypeId: "atelier-monolith-showcase",
        blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c2Scoped, {
          homeBlockVariants: {
            "home:ProductShowcaseGridBlock": { variant: "lookbook-grid", mediaRatio: lookbookRatio },
          },
          categoryBlockVariant: { variant: "lookbook-grid", mediaRatio: lookbookRatio },
          heroCarousel: false,
        }),
        pages: [
          makeEntry("home", "重视面料溯源与可持续工艺的品牌买手", "先确认工坊面料实力再选款打样", ["工坊工艺叙事", "核心面料优势", "系列画册"], c1HomeConstraints, { route: `/${defaultLoc}` }),
          makeEntry("category-index", "对比面料工艺与款式的开发经理", "查看系列主题首屏、款式画册与工艺亮点后询样", ["系列主题首屏", "款式画册", "面料工艺亮点"], c2CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
          makeEntry("product-detail", "核对面料与打样条件的采购经理", "查看主图组、面料克重成分与打样交期", ["多角度主图画廊", "面料与起订规格表", "单款打样表单"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
        ],
        pageConstraints: c2Scoped,
        workflowPriorityBonus: 20,
        rationale: "以面料工艺叙事先行、分类页附加亮点说明，适合偏重源头工坊故事的服饰品牌。",
      });
    }

    // 候选 3：仅在多分类且多款时提供胶囊系列入口结构
    if (ctx.categoriesCount >= 2 && ctx.productsCount >= 2 && ctx.hasHighlights) {
      const c3CatConstraints: PageBlockConstraint[] = [
        { blockType: "FeatureHighlightsBlock", rule: "required", position: 0, reason: "先交代面料认证与小单起订政策" },
        { blockType: "ProductShowcaseGridBlock", rule: "required", position: 1, reason: "呈现胶囊系列款式画册" },
        { blockType: "ComparisonMatrixBlock", rule: "forbidden", reason: "服装品类禁用工业参数对比表" },
        { blockType: "HeroMetricsBlock", rule: "forbidden", reason: "减少首屏折叠，快速直达面料政策与款式" },
        { blockType: "RfqInquiryFormBlock", rule: "required", reason: "承接定制胶囊系列询样" },
      ];
      const c3Scoped: ScopedPageConstraint[] = [
        {
          pageType: "home",
          buyerAction: "capsule-collections-index",
          blockOrder: [
            "HeroMetricsBlock",
            "CategoryMatrixBlock",
            "ProductShowcaseGridBlock",
            ...(ctx.hasStories ? ["MediaStoryBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: [
            ...c1HomeConstraints,
            { blockType: "CategoryMatrixBlock", rule: "required", position: 1, reason: "多品类服饰提供胶囊系列分流入口" },
          ],
        },
        {
          pageType: "category-index",
          buyerAction: "fabric-policy-then-lookbook",
          allowHeroHoist: false,
          blockOrder: ["FeatureHighlightsBlock", "ProductShowcaseGridBlock", "RfqInquiryFormBlock"],
          constraints: c3CatConstraints,
        },
        c1Scoped[2],
      ];
      candidates.push({
        id: "apparel-capsule-collection",
        label: "服装针织 · 多系列胶囊索引结构",
        targetArchetypeId: "cleanroom-clinical-studio",
        blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c3Scoped, {
          homeBlockVariants: {
            "home:CategoryMatrixBlock": { variant: "editorial-tiles" },
            "home:ProductShowcaseGridBlock": { variant: "lookbook-grid", mediaRatio: lookbookRatio },
          },
          categoryBlockVariant: { variant: "lookbook-grid", mediaRatio: lookbookRatio },
          heroCarousel: false,
        }),
        pages: [
          makeEntry("home", "多线采购的服饰品牌买手", "按胶囊系列分流进入目标品类并询样", ["胶囊系列索引", "精选成衣画册", "打样询盘"], c3Scoped[0].constraints, { route: `/${defaultLoc}` }),
          makeEntry("category-index", "关注 MOQ 与交期的贴牌采购", "确认面料与起订亮点后选款询样", ["面料与起订亮点", "系列画册网格", "询样表单"], c3CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
          makeEntry("product-detail", "核对面料与打样条件的采购经理", "查看主图组、面料克重成分与打样交期", ["多角度主图画廊", "面料与起订规格表", "单款打样表单"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
        ],
        pageConstraints: c3Scoped,
        workflowPriorityBonus: 14,
        rationale: "通过胶囊系列矩阵承载多分类浏览，分类页突出起订与面料政策。",
      });
    }
  } else if (ctx.workflow === "photo-scarce-optics") {
    // 缺实拍光学/装备：禁止依赖实拍大图的纯视觉展示与臃肿首屏，突出能力与核验规格选型
    const c1HomeConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "以核心精度指标与选型服务承诺建立信任，不依赖照片墙" },
      ...(ctx.hasHighlights ? [{ blockType: "FeatureHighlightsBlock", rule: "required" as const, position: 1, reason: "优先展示可提供的光学加工/检测能力与选型服务" }] : []),
      { blockType: "ProductShowcaseGridBlock", rule: "required", reason: "以紧凑参数行目录呈现有出处的型号规格" },
      { blockType: "ComparisonMatrixBlock", rule: ctx.comparableSpecProducts >= 2 ? "optional" : "forbidden", reason: "仅在有可比规格数据时展示核验参数对照" },
      { blockType: "MediaStoryBlock", rule: "forbidden", reason: "实拍图稀缺时禁用依赖大图的视觉故事区" },
      ...(!ctx.hasRealFactoryPhoto ? [{ blockType: "FactoryProofGalleryBlock", rule: "forbidden" as const, reason: "无已核验车间实拍图时禁用纯图集展示区" }] : []),
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "引导工程师提交 FOV/工作距/接口选型需求" },
    ];
    const c1CatConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "forbidden", reason: "缺实拍产品分类页禁用臃肿大图首屏，直入选型能力与紧凑目录" },
      { blockType: "MediaStoryBlock", rule: "forbidden", reason: "缺实拍素材时禁用纯媒体展示区块" },
      { blockType: "FactoryProofGalleryBlock", rule: "forbidden", reason: "分类页聚焦规格筛选与选型提交，避免无图画廊" },
      ...(ctx.hasHighlights ? [{ blockType: "FeatureHighlightsBlock", rule: "required" as const, position: 0, reason: "明确该系列可提供的光学精度与定制能力边界" }] : []),
      { blockType: "ProductShowcaseGridBlock", rule: "required", reason: "紧凑参数目录支持按型号与关键光学参数筛选" },
      { blockType: "ComparisonMatrixBlock", rule: ctx.hasComparableCategory ? "optional" : "forbidden", reason: "仅在同系列具备可比字段时展示对照表" },
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "提交视野、工作距离与靶面选型需求" },
    ];
    const c1DetailConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "仅展示型号标识与核验核心参数指标" },
      { blockType: "ProductSpecTableBlock", rule: "required", position: 1, reason: "仅展示带 verifiedSource 的参数表与工程图纸信息" },
      { blockType: "MediaStoryBlock", rule: "forbidden", reason: "缺实拍时不展示装饰性图文故事" },
      ...(!ctx.hasRealFactoryPhoto ? [{ blockType: "FactoryProofGalleryBlock", rule: "forbidden" as const, reason: "无已核验实景图时不强行展示图集" }] : []),
      ...(ctx.hasResources ? [{ blockType: "ResourceDownloadsBlock", rule: "optional" as const, reason: "提供工程图纸与光学规格书下载" }] : []),
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "承接光学选型评估与定制打样询盘" },
    ];
    const c1Scoped: ScopedPageConstraint[] = [
      {
        pageType: "home",
        buyerAction: "capabilities-and-spec-selection-service",
        blockOrder: [
          "HeroMetricsBlock",
          ...(ctx.hasHighlights ? ["FeatureHighlightsBlock"] : []),
          "ProductShowcaseGridBlock",
          ...(ctx.comparableSpecProducts >= 2 ? ["ComparisonMatrixBlock"] : []),
          ...(ctx.hasProcessSteps ? ["ProcessTimelineBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1HomeConstraints,
      },
      {
        pageType: "category-index",
        buyerAction: "compact-catalog-spec-filter-inquiry",
        allowHeroHoist: false,
        blockOrder: [
          ...(ctx.hasHighlights ? ["FeatureHighlightsBlock"] : []),
          "ProductShowcaseGridBlock",
          ...(ctx.hasComparableCategory ? ["ComparisonMatrixBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1CatConstraints,
      },
      {
        pageType: "product-detail",
        buyerAction: "sourced-specs-and-drawings",
        blockOrder: [
          "HeroMetricsBlock",
          "ProductSpecTableBlock",
          ...(ctx.hasResources ? ["ResourceDownloadsBlock"] : []),
          ...(ctx.hasFaqs ? ["BuyerFaqAccordionBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1DetailConstraints,
      },
    ];
    candidates.push({
      id: "optics-compact-spec-service",
      label: "缺实拍光学装备 · 能力边界与紧凑选型结构",
      targetArchetypeId: "architectural-components-matrix",
      blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c1Scoped, {
        homeBlockVariants: {
          "home:ProductShowcaseGridBlock": { variant: "compact-list", mediaRatio: "auto" },
        },
        categoryBlockVariant: { variant: "compact-list", mediaRatio: "auto" },
        heroVariant: "centered",
        heroCarousel: false,
      }),
      pages: [
        makeEntry("home", "机器视觉与光学系统集成工程师", "先确认光学制造精度与选型服务，再检索核验型号", ["核心精度指标首屏", "制造与检测能力边界", "紧凑规格目录", "选型评估询盘"], c1HomeConstraints, { route: `/${defaultLoc}` }),
        makeEntry("category-index", "按焦距/视野/接口初筛的光学工程师", "在紧凑目录中筛选核验规格并提交选型需求", ["光学能力边界", "紧凑规格行目录", "选型需求表单"], c1CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
        makeEntry("product-detail", "复核单品参数与接口兼容性的研发工程师", "核对带出处的光学参数、接口与 FAQ 后发起询盘", ["型号关键指标", "可溯源规格参数表", "选型询盘"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
      ],
      pageConstraints: c1Scoped,
      workflowPriorityBonus: 32,
      rationale: "实拍图稀缺时禁用臃肿大图首屏与纯图展示，以光学能力边界、紧凑规格行目录与选型服务优先。",
    });

    // 候选 2：具备工艺或案例数据时，提供“案例实证 + 紧凑目录”结构
    if (ctx.hasCaseStudies || ctx.hasProcessSteps) {
      const c2CatConstraints: PageBlockConstraint[] = [
        { blockType: "HeroMetricsBlock", rule: "forbidden", reason: "缺实拍分类页不使用大图首屏" },
        { blockType: "MediaStoryBlock", rule: "forbidden", reason: "缺实拍素材时禁用纯媒体展示区块" },
        { blockType: "FactoryProofGalleryBlock", rule: "forbidden", reason: "无实景照片时禁用图集区块" },
        { blockType: "ProductShowcaseGridBlock", rule: "required", position: 0, reason: "紧凑目录直列型号与核心指标" },
        ...(ctx.hasCaseStudies ? [{ blockType: "CaseStudiesBlock", rule: "required" as const, position: 1, reason: "用实测量产案例验证光学精度" }] : []),
        { blockType: "ComparisonMatrixBlock", rule: "forbidden", reason: "以案例实证替代跨类目参数表" },
        { blockType: "RfqInquiryFormBlock", rule: "required", reason: "承接定制光学评估询盘" },
      ];
      const c2Scoped: ScopedPageConstraint[] = [
        {
          pageType: "home",
          buyerAction: "compact-catalog-and-metrology-cases",
          blockOrder: [
            "HeroMetricsBlock",
            "ProductShowcaseGridBlock",
            ...(ctx.hasCaseStudies ? ["CaseStudiesBlock"] : []),
            ...(ctx.hasProcessSteps ? ["ProcessTimelineBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: c1HomeConstraints,
        },
        {
          pageType: "category-index",
          buyerAction: "compact-catalog-with-case-proof",
          allowHeroHoist: false,
          blockOrder: [
            "ProductShowcaseGridBlock",
            ...(ctx.hasCaseStudies ? ["CaseStudiesBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: c2CatConstraints,
        },
        c1Scoped[2],
      ];
      candidates.push({
        id: "optics-case-backed-catalog",
        label: "缺实拍光学装备 · 紧凑目录与实证案例结构",
        targetArchetypeId: "cleanroom-clinical-studio",
        blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c2Scoped, {
          homeBlockVariants: {
            "home:ProductShowcaseGridBlock": { variant: "compact-list", mediaRatio: "auto" },
          },
          categoryBlockVariant: { variant: "compact-list", mediaRatio: "auto" },
          heroVariant: "split",
          heroCarousel: false,
        }),
        pages: [
          makeEntry("home", "关注量产检验结果的视觉设备商", "先浏览紧凑型号目录，再核查实测应用案例与检验流程", ["紧凑参数目录", "实测应用案例", "检测工艺轴"], c1HomeConstraints, { route: `/${defaultLoc}` }),
          makeEntry("category-index", "评估同场景精度表现的工程买家", "在紧凑目录筛选后对照实测案例提交询盘", ["紧凑规格目录", "光学检测案例", "选型询盘"], c2CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
          makeEntry("product-detail", "复核单品参数与接口兼容性的研发工程师", "核对带出处的光学参数、接口与 FAQ 后发起询盘", ["型号关键指标", "可溯源规格参数表", "选型询盘"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
        ],
        pageConstraints: c2Scoped,
        workflowPriorityBonus: 22,
        rationale: "以紧凑型号目录直开，并以实测案例弥补实拍照片不足的信任缺口。",
      });
    }
  } else if (ctx.workflow === "sensors-components") {
    // 传感器 / 零部件：型号搜索、量程/接口筛选 + 可比参数对照表 + 规格书下载
    const c1HomeConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "直呈量程精度与型号检索入口" },
      ...(ctx.comparableSpecProducts >= 2 ? [{ blockType: "ComparisonMatrixBlock", rule: "required" as const, position: 1, reason: "首屏下方直接给出型号规格对照选型表" }] : []),
      { blockType: "ProductShowcaseGridBlock", rule: "required", reason: "支持按型号、量程与接口快速检索的紧凑目录" },
      ...(ctx.hasResources ? [{ blockType: "ResourceDownloadsBlock", rule: "optional" as const, reason: "提供选型手册与安装尺寸 PDF 下载" }] : []),
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "核对选型代码与批量报价" },
    ];
    const c1CatConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "forbidden", reason: "传感器与零部件分类页直接呈现筛选与对照表，减少滚动层级" },
      ...(ctx.hasComparableCategory ? [{ blockType: "ComparisonMatrixBlock", rule: "optional" as const, position: 0, reason: "同系列存在至少 2 款可比型号时优先按量程、精度与接口横向对照" }] : []),
      { blockType: "ProductShowcaseGridBlock", rule: "required", reason: "按量程、信号与接口筛选适用型号" },
      ...(ctx.hasResources ? [{ blockType: "ResourceDownloadsBlock", rule: "optional" as const, reason: "分类页直达手册与选型表下载" }] : []),
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "提交选型代码核对与报价请求" },
    ];
    const c1DetailConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "突出型号代码与关键精度/量程指标" },
      { blockType: "ProductSpecTableBlock", rule: "required", position: 1, reason: "完整展示关键参数、过程接口与安装尺寸" },
      ...(ctx.hasResources ? [{ blockType: "ResourceDownloadsBlock", rule: "required" as const, position: 2, reason: "提供完整规格书与尺寸图纸下载" }] : []),
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "带型号与量程上下文发起技术询盘" },
    ];
    const c1Scoped: ScopedPageConstraint[] = [
      {
        pageType: "home",
        buyerAction: "model-search-and-spec-filtering",
        blockOrder: [
          "HeroMetricsBlock",
          ...(ctx.comparableSpecProducts >= 2 ? ["ComparisonMatrixBlock"] : []),
          "ProductShowcaseGridBlock",
          ...(ctx.hasResources ? ["ResourceDownloadsBlock"] : []),
          ...(ctx.hasRealFactoryPhoto ? ["FactoryProofGalleryBlock"] : []),
          ...(ctx.hasProcessSteps ? ["ProcessTimelineBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1HomeConstraints,
      },
      {
        pageType: "category-index",
        buyerAction: "range-interface-filtering-and-comparison",
        allowHeroHoist: false,
        blockOrder: [
          ...(ctx.hasComparableCategory ? ["ComparisonMatrixBlock"] : []),
          "ProductShowcaseGridBlock",
          ...(ctx.hasResources ? ["ResourceDownloadsBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1CatConstraints,
      },
      {
        pageType: "product-detail",
        buyerAction: "key-specs-mounting-dimensions-datasheet",
        blockOrder: [
          "HeroMetricsBlock",
          "ProductSpecTableBlock",
          ...(ctx.hasResources ? ["ResourceDownloadsBlock"] : []),
          ...(ctx.hasRealFactoryPhoto ? ["FactoryProofGalleryBlock"] : []),
          ...(ctx.hasFaqs ? ["BuyerFaqAccordionBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1DetailConstraints,
      },
    ];
    candidates.push({
      id: "components-spec-selector",
      label: "传感器与零部件 · 型号检索与参数对照结构",
      targetArchetypeId: "architectural-components-matrix",
      blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c1Scoped, {
        homeBlockVariants: {
          "home:ProductShowcaseGridBlock": { variant: "compact-list" },
        },
        categoryBlockVariant: { variant: "compact-list" },
        heroCarousel: false,
        catalogFinder: true,
      }),
      pages: [
        makeEntry("home", "自控仪表与硬件选型工程师", "检索型号、按量程/接口筛选并核对可比参数", ["型号参数对照矩阵", "紧凑型号目录", "规格书下载", "选型询盘"], c1HomeConstraints, { route: `/${defaultLoc}` }),
        makeEntry("category-index", "对比具体量程与输出信号的采购工程师", "按量程与接口筛选并横向对照同系列型号", ["可比型号参数表", "紧凑筛选目录", "选型手册下载"], c1CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
        makeEntry("product-detail", "确认安装尺寸与认证代码的研发/EPC 工程师", "核对关键参数、安装尺寸并下载规格书", ["型号指标首屏", "核验参数与安装尺寸表", "PDF 规格书下载", "带型号询盘"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
      ],
      pageConstraints: c1Scoped,
      workflowPriorityBonus: 30,
      rationale: "传感器与零部件采购以型号检索、量程接口对比与规格书下载为核心效率路径。",
    });

    // 候选 2：具备工况案例或优势亮点时，提供场景引导型结构
    if (ctx.hasCaseStudies || ctx.hasHighlights) {
      const c2CatConstraints: PageBlockConstraint[] = [
        { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "交代系列工况覆盖与选型边界" },
        { blockType: "ProductShowcaseGridBlock", rule: "required", position: 1, reason: "展示系列型号与接口标签" },
        ...(ctx.hasComparableCategory ? [{ blockType: "ComparisonMatrixBlock", rule: "optional" as const, reason: "对照关键量程与精度" }] : []),
        ...(ctx.hasCaseStudies ? [{ blockType: "CaseStudiesBlock", rule: "optional" as const, reason: "以行业现场工况佐证可靠性" }] : []),
        { blockType: "RfqInquiryFormBlock", rule: "required", reason: "提交工况参数获取选型建议" },
      ];
      const c2Scoped: ScopedPageConstraint[] = [
        {
          pageType: "home",
          buyerAction: "category-and-application-guided-selection",
          blockOrder: [
            "HeroMetricsBlock",
            "CategoryMatrixBlock",
            ...(ctx.hasCaseStudies ? ["CaseStudiesBlock"] : []),
            "ProductShowcaseGridBlock",
            ...(ctx.comparableSpecProducts >= 2 ? ["ComparisonMatrixBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: c1HomeConstraints,
        },
        {
          pageType: "category-index",
          buyerAction: "hero-catalog-cases-comparison",
          blockOrder: [
            "HeroMetricsBlock",
            "ProductShowcaseGridBlock",
            ...(ctx.hasComparableCategory ? ["ComparisonMatrixBlock"] : []),
            ...(ctx.hasCaseStudies ? ["CaseStudiesBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: c2CatConstraints,
        },
        c1Scoped[2],
      ];
      candidates.push({
        id: "components-application-guided",
        label: "传感器与零部件 · 分类工况引导结构",
        targetArchetypeId: "swiss-technical-monograph",
        blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c2Scoped, {
          categoryBlockVariant: { variant: "spec-cards" },
          catalogFinder: true,
        }),
        pages: [
          makeEntry("home", "跨行业采购与项目总包工程师", "按品类与现场工况切入并对比适用型号", ["系列入口矩阵", "行业工况案例", "规格对照表"], c1HomeConstraints, { route: `/${defaultLoc}` }),
          makeEntry("category-index", "评估工况适配性的系统工程师", "阅读系列工况概述后浏览型号并核对现场案例", ["系列工况首屏", "型号规格卡片", "应用实证案例"], c2CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
          makeEntry("product-detail", "确认安装尺寸与认证代码的研发/EPC 工程师", "核对关键参数、安装尺寸并下载规格书", ["型号指标首屏", "核验参数与安装尺寸表", "PDF 规格书下载", "带型号询盘"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
        ],
        pageConstraints: c2Scoped,
        workflowPriorityBonus: 20,
        rationale: "以品类与现场工况案例引导选型，适合产品跨多个终端行业的仪表与零部件企业。",
      });
    }
  } else {
    // 工业机器人 / 自动化与重工装备：应用入口首页 -> 选工况+看系列+对比核验参数分类页 -> 应用边界/工作范围/规格详情页
    const c1HomeConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "呈现典型自动化产线主视觉与核心精度/节拍指标" },
      ...(ctx.hasCaseStudies ? [{ blockType: "CaseStudiesBlock", rule: "required" as const, position: 1, reason: "按实际工业应用与产线工况引导买家进入解决方案" }] : []),
      { blockType: "ProductShowcaseGridBlock", rule: "required", reason: "展示核验装备系列及关键负载/臂展/工况标签" },
      ...(ctx.comparableSpecProducts >= 2 ? [{ blockType: "ComparisonMatrixBlock", rule: "optional" as const, reason: "横向对照核心机型负载、工作范围与重复精度" }] : []),
      ...(ctx.hasRealFactoryPhoto ? [{ blockType: "FactoryProofGalleryBlock", rule: "optional" as const, reason: "展示标定车间、烤机与检测能力" }] : []),
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "承接节拍仿真、臂展校核与工作站方案询盘" },
    ];
    const c1CatConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "明确当前系列的工况边界、负载与作业范围" },
      ...(ctx.hasCaseStudies ? [{ blockType: "CaseStudiesBlock", rule: "required" as const, position: 1, reason: "先按产线工况案例匹配适用解决方案" }] : []),
      { blockType: "ProductShowcaseGridBlock", rule: "required", reason: "展示该系列核验机型与核心参数速览" },
      ...(ctx.hasComparableCategory ? [{ blockType: "ComparisonMatrixBlock", rule: "optional" as const, reason: "同系列存在至少 2 款可比型号时对比核验负载、臂展与重复定位精度" }] : []),
      ...(ctx.hasResources ? [{ blockType: "ResourceDownloadsBlock", rule: "optional" as const, reason: "提供选型手册与安全集成文档下载" }] : []),
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "提交工件重量、节拍与产线布局需求" },
    ];
    const c1DetailConstraints: PageBlockConstraint[] = [
      { blockType: "HeroMetricsBlock", rule: "required", position: 0, reason: "突出负载、工作范围（Work Envelope）与重复定位精度" },
      { blockType: "ProductSpecTableBlock", rule: "required", position: 1, reason: "展示完整应用边界、核验参数表与关联型号" },
      ...(ctx.hasCaseStudies ? [{ blockType: "CaseStudiesBlock", rule: "optional" as const, reason: "佐证同系列在实际产线中的节拍与良率表现" }] : []),
      ...(ctx.hasRealFactoryPhoto ? [{ blockType: "FactoryProofGalleryBlock", rule: "optional" as const, reason: "展示出厂标定与 72 小时烤机实证" }] : []),
      { blockType: "RfqInquiryFormBlock", rule: "required", reason: "承接单机/工作站节拍校核与工程报价" },
    ];
    const c1Scoped: ScopedPageConstraint[] = [
      {
        pageType: "home",
        buyerAction: "application-led-solution-entry",
        blockOrder: [
          "HeroMetricsBlock",
          ...(ctx.hasCaseStudies ? ["CaseStudiesBlock"] : []),
          "ProductShowcaseGridBlock",
          ...(ctx.comparableSpecProducts >= 2 ? ["ComparisonMatrixBlock"] : []),
          ...(ctx.hasRealFactoryPhoto ? ["FactoryProofGalleryBlock"] : []),
          ...(ctx.hasProcessSteps ? ["ProcessTimelineBlock"] : []),
          ...(ctx.hasResources ? ["ResourceDownloadsBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1HomeConstraints,
      },
      {
        pageType: "category-index",
        buyerAction: "condition-selection-series-and-verified-spec-comparison",
        blockOrder: [
          "HeroMetricsBlock",
          ...(ctx.hasCaseStudies ? ["CaseStudiesBlock"] : []),
          "ProductShowcaseGridBlock",
          ...(ctx.hasComparableCategory ? ["ComparisonMatrixBlock"] : []),
          ...(ctx.hasResources ? ["ResourceDownloadsBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1CatConstraints,
      },
      {
        pageType: "product-detail",
        buyerAction: "application-boundaries-work-envelope-specs",
        blockOrder: [
          "HeroMetricsBlock",
          "ProductSpecTableBlock",
          ...(ctx.hasCaseStudies ? ["CaseStudiesBlock"] : []),
          ...(ctx.hasRealFactoryPhoto ? ["FactoryProofGalleryBlock"] : []),
          ...(ctx.hasFaqs ? ["BuyerFaqAccordionBlock"] : []),
          "RfqInquiryFormBlock",
        ],
        constraints: c1DetailConstraints,
      },
    ];
    candidates.push({
      id: "robotics-application-led",
      label: "工业机器人与装备 · 应用工况引导与参数对照结构",
      targetArchetypeId: "obsidian-hardware-showcase",
      blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c1Scoped, {
        homeBlockVariants: {
          "home:ProductShowcaseGridBlock": { variant: "spec-cards", mediaRatio: "4:3" },
        },
        categoryBlockVariant: { variant: "spec-cards", mediaRatio: "4:3" },
      }),
      pages: [
        makeEntry("home", "自动化集成商与制造工厂产线工程师", "按典型工业应用切入解决方案，再进入适用机型系列", ["应用工况首屏", "产线交付案例", "核心机型矩阵", "工程方案询盘"], c1HomeConstraints, { route: `/${defaultLoc}` }),
        makeEntry("category-index", "评估工况适配与参数边界的集成工程师", "先选定适用工况案例，再对比同系列核验负载与臂展参数", ["工况边界首屏", "标杆产线案例", "适用系列目录", "核验参数对照表"], c1CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
        makeEntry("product-detail", "复核工作范围与集成接口的自动化工程师", "核查应用边界、工作范围与核验技术规格后索取仿真报价", ["负载/臂展/精度指标首屏", "应用边界与规格参数表", "关联案例与标定实证", "工程报价表单"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
      ],
      pageConstraints: c1Scoped,
      workflowPriorityBonus: 30,
      rationale: "工业机器人与装备买家优先按产线工况进入解决方案，在分类页完成场景匹配与核验参数对照。",
    });

    // 候选 2：具备可比规格或多产品时，提供参数目录直达结构
    if (ctx.productsCount >= 2 || ctx.comparableSpecProducts >= 2) {
      const c2CatConstraints: PageBlockConstraint[] = [
        { blockType: "HeroMetricsBlock", rule: "forbidden", reason: "分类页跳过装饰首屏，直接进入紧凑型号清单与参数对照" },
        { blockType: "ProductShowcaseGridBlock", rule: "required", position: 0, reason: "紧凑展示全系机型与参数速览" },
        ...(ctx.hasComparableCategory ? [{ blockType: "ComparisonMatrixBlock", rule: "optional" as const, position: 1, reason: "同系列存在可比型号时立即进行多型号横向参数对比" }] : []),
        ...(ctx.hasHighlights ? [{ blockType: "FeatureHighlightsBlock", rule: "optional" as const, reason: "补充防护等级与安全架构优势" }] : []),
        { blockType: "RfqInquiryFormBlock", rule: "required", reason: "发起机型选型报价" },
      ];
      const c2Scoped: ScopedPageConstraint[] = [
        {
          pageType: "home",
          buyerAction: "spec-matrix-direct-catalog",
          blockOrder: [
            "HeroMetricsBlock",
            "ProductShowcaseGridBlock",
            ...(ctx.comparableSpecProducts >= 2 ? ["ComparisonMatrixBlock"] : []),
            ...(ctx.hasRealFactoryPhoto ? ["FactoryProofGalleryBlock"] : []),
            ...(ctx.hasCaseStudies ? ["CaseStudiesBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: c1HomeConstraints,
        },
        {
          pageType: "category-index",
          buyerAction: "compact-series-and-comparison-direct",
          allowHeroHoist: false,
          blockOrder: [
            "ProductShowcaseGridBlock",
            ...(ctx.hasComparableCategory ? ["ComparisonMatrixBlock"] : []),
            ...(ctx.hasHighlights ? ["FeatureHighlightsBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: c2CatConstraints,
        },
        c1Scoped[2],
      ];
      candidates.push({
        id: "robotics-catalog-matrix-direct",
        label: "工业装备 · 规格行目录与参数矩阵直达结构",
        targetArchetypeId: "swiss-technical-monograph",
        blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c2Scoped, {
          homeBlockVariants: {
            "home:ProductShowcaseGridBlock": { variant: "compact-list", mediaRatio: "4:3" },
          },
          categoryBlockVariant: { variant: "compact-list", mediaRatio: "4:3" },
        }),
        pages: [
          makeEntry("home", "已有明确选型参数目标的工业采购工程师", "直达型号规格行目录与参数对照表完成快速选型", ["工业参数首屏", "规格行目录", "型号对照矩阵"], c1HomeConstraints, { route: `/${defaultLoc}` }),
          makeEntry("category-index", "横向比对具体型号参数的工程师", "跳过首屏直接对比系列型号参数与安全特性", ["紧凑机型目录", "核验参数对照表", "技术亮点"], c2CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
          makeEntry("product-detail", "复核工作范围与集成接口的自动化工程师", "核查应用边界、工作范围与核验技术规格后索取仿真报价", ["负载/臂展/精度指标首屏", "应用边界与规格参数表", "工程报价表单"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
        ],
        pageConstraints: c2Scoped,
        workflowPriorityBonus: 22,
        rationale: "以紧凑规格行和对比矩阵缩短工程师查找路径，适合标准型录采购习惯。",
      });
    }

    // 候选 3：仅在具备多分类 + 亮点/文档/案例丰富资产时提供第 3 个混合结构（绝不强凑）
    if (ctx.categoriesCount >= 2 && ctx.productsCount >= 2 && (ctx.hasResources || ctx.hasHighlights) && ctx.hasCaseStudies) {
      const c3CatConstraints: PageBlockConstraint[] = [
        ...(ctx.hasHighlights ? [{ blockType: "FeatureHighlightsBlock", rule: "required" as const, position: 0, reason: "前置安全架构与防护能力亮点" }] : []),
        { blockType: "ProductShowcaseGridBlock", rule: "required", reason: "展示当前系列核验机型" },
        ...(ctx.hasResources ? [{ blockType: "ResourceDownloadsBlock", rule: "required" as const, reason: "直接提供工程手册与安全指南下载" }] : []),
        ...(ctx.hasComparableCategory ? [{ blockType: "ComparisonMatrixBlock", rule: "optional" as const, reason: "补充可比规格对照" }] : []),
        { blockType: "HeroMetricsBlock", rule: "forbidden", reason: "分类页由技术能力亮点开篇，突出工程查验效率" },
        { blockType: "RfqInquiryFormBlock", rule: "required", reason: "承接技术方案询盘" },
      ];
      const c3Scoped: ScopedPageConstraint[] = [
        {
          pageType: "home",
          buyerAction: "category-directory-and-engineering-downloads",
          blockOrder: [
            "HeroMetricsBlock",
            "CategoryMatrixBlock",
            ...(ctx.hasHighlights ? ["FeatureHighlightsBlock"] : []),
            "ProductShowcaseGridBlock",
            ...(ctx.hasResources ? ["ResourceDownloadsBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: c1HomeConstraints,
        },
        {
          pageType: "category-index",
          buyerAction: "highlights-catalog-and-downloads",
          allowHeroHoist: false,
          blockOrder: [
            ...(ctx.hasHighlights ? ["FeatureHighlightsBlock"] : []),
            "ProductShowcaseGridBlock",
            ...(ctx.hasResources ? ["ResourceDownloadsBlock"] : []),
            ...(ctx.hasComparableCategory ? ["ComparisonMatrixBlock"] : []),
            "RfqInquiryFormBlock",
          ],
          constraints: c3CatConstraints,
        },
        c1Scoped[2],
      ];
      candidates.push({
        id: "engineering-proof-hybrid",
        label: "工业装备 · 系列分流与工程文档查验结构",
        targetArchetypeId: "atelier-monolith-showcase",
        blueprint: applyCandidateConstraintsToBlueprint(baseBlueprint, c3Scoped, {
          categoryBlockVariant: { variant: "spec-cards", mediaRatio: "4:3" },
        }),
        pages: [
          makeEntry("home", "多产线集中采购的制造集团技术团队", "按产线系列分流并集中查验技术手册与资质", ["产品系列矩阵", "技术能力亮点", "文档下载中心"], c1HomeConstraints, { route: `/${defaultLoc}` }),
          makeEntry("category-index", "重视安全合规与工程文档的审厂团队", "先确认安全/防护亮点与手册下载再进入机型比对", ["技术能力亮点", "系列产品目录", "工程手册下载"], c3CatConstraints, { route: firstCatSlug ? `/${defaultLoc}/categories/${firstCatSlug}` : undefined, category: firstCatSlug }),
          makeEntry("product-detail", "复核工作范围与集成接口的自动化工程师", "核查应用边界、工作范围与核验技术规格后索取仿真报价", ["负载/臂展/精度指标首屏", "应用边界与规格参数表", "工程报价表单"], c1DetailConstraints, { route: firstProdSlug ? `/${defaultLoc}/products/${firstProdSlug}` : undefined }),
        ],
        pageConstraints: c3Scoped,
        workflowPriorityBonus: 16,
        rationale: "适合同时具备多品类、工程手册与技术亮点的工业装备站，强调合规与文档查验。",
      });
    }
  }

  return candidates.slice(0, 3);
}

/** 诊断两份不同结构蓝图试编译后结构距离为 0 时是由哪条编译或数据规则导致的收敛。 */
function diagnoseCompilerConvergence(
  candA: BuiltStructuralCandidate,
  candB: BuiltStructuralCandidate,
  siteA: CompiledTenantSite,
  ctx: BuyerTaskContext
): string {
  const reasons: string[] = [];
  const defaultLoc = siteA.defaultLocale;
  const cats = siteA.pages.filter(
    (p) => p.locale === defaultLoc && p.pageType === "category-index"
  );
  if (cats.length === 0) {
    reasons.push("档案缺少分类导致 category-index 未编译");
  }
  if (!ctx.hasComparableCategory) {
    reasons.push("compile/pages/category.ts 因同分类可比规格产品不足 2 款跳过 ComparisonMatrixBlock");
  }
  if (!ctx.hasCaseStudies && !ctx.hasResources && !ctx.hasHighlights) {
    reasons.push("档案缺少案例/文档/亮点资产，可选差异区块因无数据未渲染");
  }
  if (reasons.length === 0) {
    reasons.push("compile/layout.ts 页面区块排布或首屏硬规则将两套蓝图收敛为相同渲染序列");
  }
  return `候选「${candA.id}」与「${candB.id}」蓝图约束不同但试编译结构距离为 0：${reasons.join("；")}`;
}

/** 根据候选择优结果与改版标记计算确定性 variation_index（保留 rankArchetypes 的首推细分行业原型，避免误劫持）。 */
export function resolveDeterministicVariationIndex(
  dossier: EnterpriseDossier,
  options?: {
    mediaProfile?: MediaProfile;
    designBrief?: string;
    targetArchetypeId?: string;
    candidateRank?: number;
    redesign?: boolean;
    previousVariationIndex?: number;
  }
): number {
  const signals = extractSignals({
    dossier,
    mediaProfile: options?.mediaProfile,
    design_brief: options?.designBrief,
    variation_index: options?.previousVariationIndex ?? 0,
  });
  const rankedAll = rankArchetypes(signals, options?.designBrief);
  const briefExplicitlyEditorialTextile = /kinfolk|lookbook|textile|服饰|针织|时尚|画册/i.test(
    options?.designBrief ?? ""
  );
  const rotationPool =
    isHeavyIndustrialMachinery(signals) && !briefExplicitlyEditorialTextile
      ? rankedAll.filter((a) => a.id !== "kinfolk-textile-atelier")
      : rankedAll;
  const effectivePool = rotationPool.length > 0 ? rotationPool : rankedAll;
  const poolSize = Math.max(1, effectivePool.length);

  if (options?.redesign) {
    return ((options.previousVariationIndex ?? 0) + 1) % poolSize;
  }
  if (typeof options?.candidateRank === "number" && options.candidateRank > 0) {
    if (options.targetArchetypeId) {
      const idx = effectivePool.findIndex((a) => a.id === options.targetArchetypeId);
      if (idx >= 0) return idx;
    }
    return options.candidateRank % poolSize;
  }
  return 0;
}

/**
 * 采购路径结构候选生成器与内存试编译择优器（WP-07）：
 * - 按产品数量、可比字段、实拍素材质量与买家任务最多生成 3 个结构候选（资料不足时不强凑）；
 * - 通过 `SiteGeneratorEngine.compileSiteManifest` 内存试编译并计算两两 `computeStructuralDistance`；
 * - 若蓝图不同但试编译产物结构距离为 0，在 `compiler_convergence_notes` 记录收敛原因；
 * - 确定性选出最优候选并产出通过 `PageDesignPlanSchema` 校验的 `page-design-plan.json`，保证重建稳定复现。
 */
export function selectStructuralCandidate(
  dossier: EnterpriseDossier,
  baseBlueprint: TemplateBlueprint,
  options: SelectStructuralCandidateOptions = {}
): StructuralCandidateSelectionResult {
  const ctx = analyzeBuyerTaskContext(dossier, options.mediaProfile);
  const rawCandidates = generateBuyerTaskCandidates(dossier, baseBlueprint, ctx);
  const b2bRecipe = resolveB2bDesignSkillRecipe(dossier, { subVertical: dossier.subVertical });
  const homeProductCap = Math.max(
    3,
    Math.min(6, baseBlueprint.homepageProductLimit ?? resolveHomepageProductCap(b2bRecipe))
  );
  const generator = new SiteGeneratorEngine();

  const compiledEntries = rawCandidates.map((candidate) => {
    const bp = structuredClone(candidate.blueprint);
    bp.homepageProductLimit = homeProductCap;
    if (options.overrides?.primaryColor) {
      bp.designTokens.primaryColor = options.overrides.primaryColor;
    }
    if (options.overrides?.accentColor) {
      bp.designTokens.accentColor = options.overrides.accentColor;
    }
    const compiled = generator.compileSiteManifest(structuredClone(dossier), bp);
    capHomepageShowcaseProducts(compiled, homeProductCap);
    const structureIssues = siteStructureIssues(compiled);
    const defaultPages = compiled.pages.filter((p) => p.locale === compiled.defaultLocale);
    const diagnosticsCount = defaultPages.reduce(
      (sum, page) => sum + (page.planDiagnostics?.length ?? 0),
      0
    );
    const categoryPages = defaultPages.filter((p) => p.pageType === "category-index");
    const apparelNoComparisonBonus =
      ctx.workflow === "apparel-knitwear" &&
      categoryPages.every((p) => !p.blocks.some((b) => b.blockType === "ComparisonMatrixBlock"))
        ? 15
        : 0;
    const opticsCompactBonus =
      ctx.workflow === "photo-scarce-optics" &&
      categoryPages.every(
        (p) =>
          !p.blocks.some((b) => b.blockType === "HeroMetricsBlock" || b.blockType === "MediaStoryBlock")
      )
        ? 15
        : 0;
    const distinctBlockTypes = new Set(
      defaultPages
        .filter((p) => p.pageType === "home" || p.pageType === "category-index")
        .flatMap((p) => p.blocks.map((b) => b.blockType))
    ).size;

    const score =
      candidate.workflowPriorityBonus +
      apparelNoComparisonBonus +
      opticsCompactBonus +
      Math.min(12, distinctBlockTypes * 2) -
      structureIssues.length * 40 -
      diagnosticsCount * 4;

    return {
      candidate,
      blueprint: bp,
      compiled,
      score,
      structureIssuesCount: structureIssues.length,
    };
  });

  const pairwiseDistances: StructuralCandidateSelectionResult["pairwiseDistances"] = [];
  const distanceLookup = new Map<string, StructuralDistanceBreakdown>();
  const convergenceNotes: string[] = [];

  for (let i = 0; i < compiledEntries.length; i += 1) {
    for (let j = i + 1; j < compiledEntries.length; j += 1) {
      const a = compiledEntries[i];
      const b = compiledEntries[j];
      const dist = computeStructuralDistance(a.compiled, b.compiled);
      pairwiseDistances.push({ a: a.candidate.id, b: b.candidate.id, distance: dist });
      distanceLookup.set(`${a.candidate.id}::${b.candidate.id}`, dist);
      distanceLookup.set(`${b.candidate.id}::${a.candidate.id}`, dist);

      const blueprintDiffers =
        JSON.stringify(a.candidate.pageConstraints) !== JSON.stringify(b.candidate.pageConstraints);
      if (blueprintDiffers && dist.total === 0) {
        convergenceNotes.push(diagnoseCompilerConvergence(a.candidate, b.candidate, a.compiled, ctx));
      }
    }
  }

  // 按确定性规则选出最优候选：非改版重建时优先复现 previousCandidateId；改版时切换到结构距离 > 0 的次优候选
  const sortedByScore = [...compiledEntries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.candidate.id.localeCompare(b.candidate.id);
  });

  let selected = sortedByScore[0];
  let selectionReason = `${selected.candidate.rationale}（试编译契合度 ${selected.score} 分，结构硬规则冲突 ${selected.structureIssuesCount} 项）`;

  if (options.previousCandidateId) {
    const previousEntry = compiledEntries.find(
      (entry) => entry.candidate.id === options.previousCandidateId
    );
    if (previousEntry && !options.redesign) {
      selected = previousEntry;
      selectionReason = `沿用上次选定结构候选「${previousEntry.candidate.id}」以保持重建稳定复现（${previousEntry.candidate.rationale}）`;
    } else if (previousEntry && options.redesign) {
      const distinctAlternative = sortedByScore.find((entry) => {
        if (entry.candidate.id === previousEntry.candidate.id) return false;
        const d = distanceLookup.get(`${entry.candidate.id}::${previousEntry.candidate.id}`);
        return (d?.total ?? 0) > 0;
      });
      if (distinctAlternative) {
        selected = distinctAlternative;
        const d = distanceLookup.get(`${selected.candidate.id}::${previousEntry.candidate.id}`);
        selectionReason = `响应改版请求，从「${previousEntry.candidate.id}」切换至结构距离 ${d?.total ?? 0} 的候选「${selected.candidate.id}」`;
      }
    }
  }

  const rejectedCandidates: StructuralCandidateSummary[] = compiledEntries
    .filter((entry) => entry.candidate.id !== selected.candidate.id)
    .map((entry) => {
      const dist = distanceLookup.get(`${selected.candidate.id}::${entry.candidate.id}`);
      const distanceVal = dist?.total ?? 0;
      const reason =
        distanceVal === 0
          ? `与入选方案「${selected.candidate.id}」试编译结构距离为 0（等效结构），未予采用`
          : `买家任务契合度 ${entry.score} 分低于入选方案 ${selected.score} 分（${entry.candidate.rationale}）`;
      return {
        id: entry.candidate.id,
        label: entry.candidate.label,
        structural_distance: distanceVal,
        reason,
      };
    });

  const selectedRank = compiledEntries.findIndex(
    (entry) => entry.candidate.id === selected.candidate.id
  );
  const variationIndex = resolveDeterministicVariationIndex(dossier, {
    mediaProfile: options.mediaProfile,
    designBrief: options.designBrief,
    targetArchetypeId: selected.candidate.targetArchetypeId,
    candidateRank: selectedRank > 0 ? selectedRank : 0,
    redesign: options.redesign,
  });

  const pageDesignPlan = PageDesignPlanSchema.parse({
    schema_version: 1,
    tenant_id: dossier.tenantId,
    generated_at: new Date().toISOString(),
    selected_candidate_id: selected.candidate.id,
    selection_reason: selectionReason,
    rejected_candidates: rejectedCandidates,
    compiler_convergence_notes: convergenceNotes,
    pages: selected.candidate.pages,
  });

  return {
    blueprint: selected.blueprint,
    pageDesignPlan,
    selectedCandidateId: selected.candidate.id,
    variationIndex,
    buyerWorkflow: ctx.workflow,
    compiledSite: selected.compiled,
    pairwiseDistances,
  };
}

/** 构造可供独立调用方（无外部 baseBlueprint 时）试编译的最小基础蓝图。 */
function buildFallbackBaseBlueprint(architecture: WebDesignArchitecture): TemplateBlueprint {
  return {
    templateId: "b2b-industrial-payload-v2",
    stack: "nextjs-payload",
    designTokens: structuredClone(architecture.design_tokens),
    pageLayouts: [
      {
        pageType: "home",
        routePattern: "/[locale]",
        sections: [...architecture.home_architecture.sections],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
      {
        pageType: "category-index",
        routePattern: "/[locale]/categories/[category]",
        sections: ["ProductShowcaseGridBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["CollectionPage", "BreadcrumbList"],
      },
      {
        pageType: "product-detail",
        routePattern: "/[locale]/products/[slug]",
        sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "FactoryProofGalleryBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["Product", "BreadcrumbList"],
      },
      {
        pageType: "about",
        routePattern: "/[locale]/about",
        sections: ["HeroMetricsBlock", "FactoryProofGalleryBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
      {
        pageType: "contact",
        routePattern: "/[locale]/contact",
        sections: ["RfqInquiryFormBlock"],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
    ],
  };
}

/** 首席网页设计师构思结果及诚实遥测（包含实际 LLM 调用次数、runId 与 WP-07 页面采购路径计划）。 */
export interface WebDesignArchitectTelemetry {
  architecture: WebDesignArchitecture;
  pageDesignPlan?: PageDesignPlan;
  pageConstraints?: ScopedPageConstraint[];
  selectedCandidateId?: string;
  executionModeUsed: "llm" | "deterministic";
  llmCalls: number;
  engine?: string;
  runId?: string;
}

/** 将租户长期视觉与区块偏好覆写到 AGT-04 产出的整站架构方案中（仅消费 `long_term`，不触碰一次性修改）。 */
function applyLongTermPreferencesToArchitecture(
  arch: WebDesignArchitecture,
  lt: ExtendedLongTermPreferences
): WebDesignArchitecture {
  const next = structuredClone(arch);
  const tokens = next.design_tokens;
  if (lt.primaryColor) tokens.primaryColor = lt.primaryColor;
  if (lt.accentColor) tokens.accentColor = lt.accentColor;
  if (lt.headerLayout) tokens.headerLayout = lt.headerLayout;
  if (lt.footerLayout) tokens.footerLayout = lt.footerLayout;
  if (lt.heroVariant) tokens.heroVariant = lt.heroVariant;
  if (typeof lt.heroCarousel === "boolean") tokens.heroCarousel = lt.heroCarousel;
  if (lt.cardStyle) tokens.cardStyle = lt.cardStyle;
  if (lt.surfaceMood) tokens.surfaceMood = lt.surfaceMood;
  if (lt.density) tokens.density = lt.density;
  if (lt.sectionRhythm) tokens.sectionRhythm = lt.sectionRhythm;
  if (lt.buttonStyle) tokens.buttonStyle = lt.buttonStyle;
  if (lt.mediaFrame) tokens.mediaFrame = lt.mediaFrame;
  if (lt.typographyMood) tokens.typographyMood = lt.typographyMood;
  if (lt.headingFont) {
    tokens.headingFont = lt.headingFont;
    next.typography.heading_font = lt.headingFont;
  }
  if (lt.bodyFont) {
    tokens.bodyFont = lt.bodyFont;
    next.typography.body_font = lt.bodyFont;
  }
  if (lt.themeOverrides && Object.keys(lt.themeOverrides).length > 0) {
    tokens.themeOverrides = {
      ...(tokens.themeOverrides ?? {}),
      ...lt.themeOverrides,
    };
  }
  if (lt.blockVariants && Object.keys(lt.blockVariants).length > 0) {
    next.home_architecture.block_variants = {
      ...next.home_architecture.block_variants,
      ...lt.blockVariants,
    };
  }
  if (next.design_grammar) {
    next.design_grammar.header_layout = tokens.headerLayout ?? next.design_grammar.header_layout;
    next.design_grammar.footer_layout = tokens.footerLayout ?? next.design_grammar.footer_layout;
    next.design_grammar.hero_style = tokens.heroVariant;
  }
  return WebDesignArchitectureSchema.parse(next);
}

/**
 * 呼叫全站视觉与信息架构师（AGT-04）构思独一无二的整站可组合设计语法架构方案并返回诚实遥测。
 * - 接收 Stage 1.5 `MediaProfile` 以彻底消除盲选容器与裁切失真；
 * - 自动注入租户长期偏好记忆（`tenants/<id>/brief/preferences.json` 的 `long_term` 项）；
 * - 当传入 `dossier` 时同步运行 WP-07 结构候选试编译与择优，产出通过 `PageDesignPlanSchema` 校验的 `pageDesignPlan` 与 `pageConstraints`；
 * - 未显式指定 `variation_index` 时按企业档案与候选结果确定性推导，告别写死 `0`；
 * - 未配置模型或模型不可用时，运行内置可组合设计语法引擎毫秒级响应。
 */
export async function architectWebDesignWithTelemetry(
  input: Omit<WebDesignArchitectRequest, "variation_index"> & {
    variation_index?: number;
    dossier?: EnterpriseDossier;
    baseBlueprint?: TemplateBlueprint;
    mediaProfile?: MediaProfile;
    workspaceRoot?: string;
    redesign?: boolean;
    previousCandidateId?: string;
    signal?: AbortSignal;
    aiMode?: "private" | "off" | "source-refinement";
    beforeModel?: () => Promise<void>;
  }
): Promise<WebDesignArchitectTelemetry> {
  const tenantSlug = input.dossier?.tenantId ?? input.slug;
  const hasPrefs = Boolean(tenantSlug && hasLongTermPreferences(tenantSlug, input.workspaceRoot));
  const longTermPrefs = hasPrefs && tenantSlug ? getLongTermPreferences(tenantSlug, input.workspaceRoot) : undefined;
  const preferenceContext =
    hasPrefs && tenantSlug
      ? buildAgentPreferencePromptContext(tenantSlug, {
          workspaceRoot: input.workspaceRoot,
          agent: "architect",
        })
      : "";

  const derivedVariation =
    input.variation_index !== undefined
      ? input.variation_index
      : input.dossier
        ? resolveDeterministicVariationIndex(input.dossier, {
            mediaProfile: input.mediaProfile,
            designBrief: input.design_brief,
            redesign: input.redesign,
          })
        : 0;
  const variationIndex = Math.max(0, Math.min(20, derivedVariation));
  const signals = extractSignals({ ...input, variation_index: variationIndex });
  const rankedAll = rankArchetypes(signals, input.design_brief);
  const briefExplicitlyEditorialTextile = /kinfolk|lookbook|textile|服饰|针织|时尚|画册/i.test(input.design_brief ?? "");
  // 重工/机械类企业轮换方案时剔除纺织画册原型，避免 apex-roastery 类错配
  const rotationPool =
    isHeavyIndustrialMachinery(signals) && !briefExplicitlyEditorialTextile
      ? rankedAll.filter((a) => a.id !== "kinfolk-textile-atelier")
      : rankedAll;
  const effectivePool = rotationPool.length > 0 ? rotationPool : rankedAll;
  const pickedSpec = effectivePool[variationIndex % effectivePool.length] ?? WEB_DESIGN_ARCHETYPES[0];

  const rawBaseArch = materializeArchetype(pickedSpec, signals, variationIndex, {
    primaryColor: input.primary_color ?? longTermPrefs?.primaryColor,
    accentColor: input.accent_color ?? longTermPrefs?.accentColor,
    headerLayout: longTermPrefs?.headerLayout,
    footerLayout: longTermPrefs?.footerLayout,
    heroVariant: longTermPrefs?.heroVariant,
    surfaceMood: longTermPrefs?.surfaceMood,
    mediaFrame: longTermPrefs?.mediaFrame,
    headingFont: longTermPrefs?.headingFont,
    bodyFont: longTermPrefs?.bodyFont,
    brief: input.design_brief,
  });
  const baseArch = longTermPrefs ? applyLongTermPreferencesToArchitecture(rawBaseArch, longTermPrefs) : rawBaseArch;

  const synthesizePlan = (arch: WebDesignArchitecture) => {
    if (!input.dossier) return {};
    const seedBlueprint = structuredClone(
      input.baseBlueprint ?? buildFallbackBaseBlueprint(arch)
    );
    applyWebDesignArchitecture(seedBlueprint, arch, input.dossier, undefined, input.mediaProfile, {
      skipAutoPageConstraints: true,
      workspaceRoot: input.workspaceRoot,
    });
    const selected = selectStructuralCandidate(input.dossier, seedBlueprint, {
      mediaProfile: input.mediaProfile,
      designBrief: input.design_brief,
      redesign: input.redesign,
      previousCandidateId: input.previousCandidateId,
      overrides: {
        ...(input.primary_color ? { primaryColor: input.primary_color } : {}),
        ...(input.accent_color ? { accentColor: input.accent_color } : {}),
      },
    });
    return {
      pageDesignPlan: selected.pageDesignPlan,
      pageConstraints: selected.blueprint.pageConstraints,
      selectedCandidateId: selected.selectedCandidateId,
    };
  };

  const agentStatus = getAgentStatus();
  if (!agentStatus.configured || input.aiMode === "off") {
    return {
      architecture: baseArch,
      ...synthesizePlan(baseArch),
      executionModeUsed: "deterministic",
      llmCalls: 0,
    };
  }

  const priorCount = variationIndex % effectivePool.length;
  const forbiddenIds = priorCount > 0 ? effectivePool.slice(0, priorCount).map((a) => a.id) : [];

  await input.beforeModel?.();
  try {
    const homeProductCap = resolveHomepageProductCap(signals.b2bRecipe);
    const prompt = [
      "你是 SiteForge 全站视觉与信息架构师（AGT-04 Full-Site Visual & IA Architect）。",
      "请根据以下脱敏的企业结构信号、B2B 外贸设计技能配方（来自本地 .agents/skills/*/DESIGN.md）、Stage 1.5 媒体实测画像（MediaProfile）与创意简报，自由组合正交设计语法（基础骨架 + 60/30/10 单强调色 + 字体配对 + 页头/页脚/首屏变体 + 区块组合）。",
      "严禁编造任何企业事实，只输出符合 JSON Schema 的设计决策。",
      "",
      signals.b2bRecipe.promptSummary,
      "",
      `行业枚举: ${signals.industry}, 细分行业: ${signals.subVertical}`,
      `产品数: ${signals.productsCount}（首页精选收敛上限: ${signals.b2bRecipe.homepageProductLimit.min}-${homeProductCap} 款，全量归入分类页）, 分类数: ${signals.categoriesCount}, 含参数表: ${signals.hasSpecs}, 含认证: ${signals.hasCertifications}, 含工厂指标: ${signals.hasFactoryMetrics}, 含合作品牌: ${signals.hasPartnerBrands}, 含案例: ${signals.hasCaseStudies}, 含技术下载: ${signals.hasResources}, 含品牌故事: ${signals.hasStories}, 含客户证言: ${signals.hasTestimonials}`,
      ...(signals.mediaProfile
        ? [
            `Stage 1.5 媒体画像: uniqueRealPhotos=${signals.mediaProfile.uniqueRealPhotos}, hasHero=${signals.mediaProfile.hasHeroPhoto}, hasFactory=${signals.mediaProfile.hasFactoryPhoto}, orientation=${signals.mediaProfile.productOrientation}, ratio=${signals.mediaProfile.dominantProductRatio ?? "null"}, spread=${signals.mediaProfile.aspectRatioSpread ?? 0}, visualMetaphor=${signals.mediaProfile.visualMetaphorMode ?? "none"}, suggestedAccentHex=${signals.mediaProfile.suggestedAccentHex ?? "none"}`,
          ]
        : []),
      "硬性设计纪律：严守 60/30/10 单强调色（若 suggestedAccentHex 存在且未与用户长期偏好冲突，请优先采纳作为唯一强调色）；存在认证/指标/合作品牌/案例时保证 Trust 区块进入首页前 3 屏；存在技术下载时保留 ResourceDownloadsBlock；若 visualMetaphor=mixed-needs-framing 则统一产品卡柔和底盒。",
      `可用专题页: ${signals.availableIndustryPages.join(", ") || "无"}`,
      `方案轮换序号 variation_index: ${variationIndex}`,
      ...(forbiddenIds.length
        ? [`请避开已展示过的原型（必须选择新的视觉方向）: ${forbiddenIds.join(", ")}`]
        : []),
      `创意简报: ${input.design_brief || "无额外指定，请根据细分行业特性构思最具辨识度的独立站设计语法"}`,
      ...(preferenceContext ? ["", preferenceContext] : []),
      "",
      "可选骨架原型:",
      ...effectivePool.map(
        (a) => `- ${a.id}: ${a.conceptName}（${a.designTokens.headerLayout} / ${a.designTokens.heroVariant} / ${a.designTokens.surfaceMood}）`
      ),
      `可选色板族 palette_family: ${Object.keys(DESIGN_PALETTE_LIBRARY).join(", ")}`,
      `推荐字体基线: Heading=${signals.b2bRecipe.recommendedFonts.heading}, Body=${signals.b2bRecipe.recommendedFonts.body}, Mono=${signals.b2bRecipe.recommendedFonts.mono}`,
      `支持字体: ${SUPPORTED_GOOGLE_FONTS.join(", ")}`,
    ].join("\n");

    const res = await runAgentTask(prompt, input.signal, LLM_CREATIVE_JSON_SCHEMA);
    const parsed = LlmCreativeProposalSchema.safeParse(JSON.parse(res.text));
    if (!parsed.success) {
      return {
        architecture: baseArch,
        ...synthesizePlan(baseArch),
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

    const llmAccent =
      parsed.data.accent_color?.trim().toUpperCase() === DEFAULT_AI_CLICHE_ACCENT
        ? undefined
        : parsed.data.accent_color;
    const llmPrimary =
      parsed.data.primary_color?.trim().toUpperCase() === DEFAULT_AI_CLICHE_PRIMARY && !llmAccent
        ? undefined
        : parsed.data.primary_color;

    const llmArch = materializeArchetype(chosen, signals, variationIndex, {
      primaryColor: input.primary_color ?? llmPrimary,
      accentColor: input.accent_color ?? longTermPrefs?.accentColor ?? llmAccent,
      surfaceColor: parsed.data.surface_color,
      headingFont: parsed.data.heading_font,
      bodyFont: parsed.data.body_font,
      headerLayout: parsed.data.header_layout,
      footerLayout: parsed.data.footer_layout,
      heroVariant: parsed.data.hero_variant,
      surfaceMood: parsed.data.surface_mood,
      mediaFrame: longTermPrefs?.mediaFrame,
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

    const rawFinalArch = input.dossier
      ? reconcileArchitectureWithMediaProfile(llmArch, input.dossier, input.mediaProfile, {
          workspaceRoot: input.workspaceRoot,
          preserveAccentColor: Boolean(input.accent_color || parsed.data.accent_color),
        })
      : llmArch;
    const finalArch = longTermPrefs
      ? applyLongTermPreferencesToArchitecture(rawFinalArch, longTermPrefs)
      : rawFinalArch;

    const architecture = WebDesignArchitectureSchema.parse({
      ...finalArch,
      concept_name: parsed.data.concept_name,
      concept_tagline: parsed.data.concept_tagline,
      design_thesis: parsed.data.design_thesis,
      engine: "llm",
    });
    return {
      architecture,
      ...synthesizePlan(architecture),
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
      ...synthesizePlan(baseArch),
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
 * 包括色板/字体/页头/首屏/页脚令牌、页面作用域 blockVariants、可执行 innerPageLayouts、WP-06/07 `pageConstraints`、首页容器编排以及核验后的专题页。
 */
export function applyWebDesignArchitecture(
  blueprint: TemplateBlueprint,
  rawArchitecture: WebDesignArchitecture,
  dossier: EnterpriseDossier,
  overrides?: { primaryColor?: string; accentColor?: string },
  mediaProfile?: MediaProfile,
  options?: {
    pageConstraints?: ScopedPageConstraint[];
    skipAutoPageConstraints?: boolean;
    previousCandidateId?: string;
    redesign?: boolean;
    workspaceRoot?: string;
  }
): TemplateBlueprint {
  const overridesIsClicheDefault = isDefaultClicheColorPair(
    overrides?.primaryColor,
    overrides?.accentColor
  );
  const explicitPrimary = overrides?.primaryColor && !overridesIsClicheDefault ? overrides.primaryColor : undefined;
  const explicitAccent = overrides?.accentColor && !overridesIsClicheDefault ? overrides.accentColor : undefined;

  const architecture = reconcileArchitectureWithMediaProfile(rawArchitecture, dossier, mediaProfile, {
    workspaceRoot: options?.workspaceRoot,
    preserveAccentColor: Boolean(explicitAccent),
  });
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const b2bRecipe = resolveB2bDesignSkillRecipe(dossier, {
    workspaceRoot: options?.workspaceRoot,
    subVertical: dossier.subVertical,
  });
  blueprint.homepageProductLimit = resolveHomepageProductCap(b2bRecipe);
  const tokens: DesignTokens = {
    ...structuredClone(architecture.design_tokens),
    ...(explicitPrimary ? { primaryColor: explicitPrimary } : {}),
    ...(explicitAccent ? { accentColor: explicitAccent } : {}),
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

  // 注入 WP-06/07 页面约束语义（优先采用外部候选结果，否则按买家采购路径确定性推导；保留已选原型的首页可见区块不误删）
  const mergeConstraintsPreservingArchetypeHome = (constraints: ScopedPageConstraint[]) => {
    const normalized = constraints.map((scoped) => {
      if (scoped.pageType !== "home") return structuredClone(scoped);
      const archetypeHomeSections =
        blueprint.pageLayouts.find((l) => l.pageType === "home")?.sections ?? scoped.blockOrder;
      const forbiddenOnly = scoped.constraints.filter((c) => c.rule === "forbidden");
      const forbiddenSet = new Set(forbiddenOnly.map((c) => c.blockType));
      return {
        ...structuredClone(scoped),
        ...(archetypeHomeSections?.length
          ? { blockOrder: archetypeHomeSections.filter((s) => !forbiddenSet.has(s)) }
          : {}),
      };
    });
    blueprint.pageConstraints = normalized;

    const nextInner: Record<string, InnerPageLayout> = { ...(blueprint.innerPageLayouts ?? {}) };
    const hiddenSet = new Set(blueprint.hiddenBlocks ?? []);
    for (const scoped of normalized) {
      if (scoped.pageType === "home") {
        for (const c of scoped.constraints) {
          if (c.rule === "forbidden") {
            hiddenSet.add(`home:${c.blockType}`);
          }
        }
      } else if (scoped.pageType === "category-index" && scoped.blockOrder?.length) {
        nextInner["category-index"] = {
          ...(nextInner["category-index"] ?? {}),
          sections: [...scoped.blockOrder],
        };
        for (const c of scoped.constraints) {
          if (c.rule === "forbidden") hiddenSet.add(`category-index:${c.blockType}`);
          else hiddenSet.delete(`category-index:${c.blockType}`);
        }
      } else if (scoped.pageType === "product-detail" && scoped.blockOrder?.length) {
        nextInner["product-detail"] = {
          ...(nextInner["product-detail"] ?? {}),
          sections: [...scoped.blockOrder],
        };
        for (const c of scoped.constraints) {
          if (c.rule === "forbidden") hiddenSet.add(`product-detail:${c.blockType}`);
          else hiddenSet.delete(`product-detail:${c.blockType}`);
        }
      }
    }
    if (Object.keys(nextInner).length > 0) blueprint.innerPageLayouts = nextInner;
    if (hiddenSet.size > 0) blueprint.hiddenBlocks = [...hiddenSet];
    else delete blueprint.hiddenBlocks;
  };

  if (options?.pageConstraints && options.pageConstraints.length > 0) {
    mergeConstraintsPreservingArchetypeHome(options.pageConstraints);
  } else if (!options?.skipAutoPageConstraints) {
    const selected = selectStructuralCandidate(dossier, blueprint, {
      mediaProfile,
      previousCandidateId: options?.previousCandidateId,
      redesign: options?.redesign,
      overrides,
    });
    if (selected.blueprint.pageConstraints?.length) {
      mergeConstraintsPreservingArchetypeHome(selected.blueprint.pageConstraints);
      if (selected.blueprint.blockVariants?.["category-index:ProductShowcaseGridBlock"]) {
        blueprint.blockVariants = {
          ...(blueprint.blockVariants ?? {}),
          "category-index:ProductShowcaseGridBlock":
            selected.blueprint.blockVariants["category-index:ProductShowcaseGridBlock"],
        };
      }
    }
  }

  if (hasLongTermPreferences(dossier.tenantId, options?.workspaceRoot)) {
    applyLongTermPreferences(dossier.tenantId, blueprint.designTokens, blueprint, options?.workspaceRoot);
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

/** 读取已持久化的页面采购路径设计计划（page-design-plan.json）；缺失或损坏返回 undefined。 */
export function readPersistedPageDesignPlan(artifactsDir: string): PageDesignPlan | undefined {
  const file = join(artifactsDir, PAGE_DESIGN_PLAN_ARTIFACT_FILE);
  if (!existsSync(file)) return undefined;
  try {
    const parsed = PageDesignPlanSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** 将页面采购路径与结构候选决策落盘至指定目录的 page-design-plan.json。 */
export function persistPageDesignPlan(
  artifactsDir: string,
  plan: PageDesignPlan
): void {
  mkdirSync(artifactsDir, { recursive: true });
  writeFileSync(
    join(artifactsDir, PAGE_DESIGN_PLAN_ARTIFACT_FILE),
    JSON.stringify(PageDesignPlanSchema.parse(plan), null, 2),
    "utf8"
  );
}
