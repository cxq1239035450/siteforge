import { z } from "zod";
import { ForgedPlacementSchema, ForgedSectionSchema } from "./forged-layout";
import {
  MediaProvenanceEnum,
  MediaSubjectBBoxSchema,
  MediaUsageEnum,
  type MediaProvenance,
  type MediaUsage,
} from "./media-plan";
export * from "./forged-layout";
export * from "./media-plan";

/**
 * 1. 企业资料单一事实源 (Enterprise Dossier — SSOT)
 * 所有生成的页面区块、多语言文案、规格对比表、JSON-LD 必须回溯到此档案中的 verifiedSource。
 */
export const QuantitativeSpecSchema = z.object({
  key: z.string(),
  label: z.record(z.string(), z.string()), // locale -> label
  value: z.string(),
  unit: z.string().optional(),
  verifiedSource: z.string().min(1, "必须提供真实资料来源锚点，严禁编造参数"),
});

/** 定性产品属性（材质、面料、工艺、颜色、尺码区间等非纯数值事实），同样必须绑定原文来源锚点。 */
export const ProductAttributeSchema = z.object({
  key: z.string(),
  label: z.record(z.string(), z.string()),
  value: z.record(z.string(), z.string()),
  verifiedSource: z.string().min(1, "必须提供真实资料来源锚点，严禁编造属性"),
});

/** 资料中明确列出的合作品牌或客户名录（须在原文逐字出现）。 */
export const PartnerBrandSchema = z.object({
  name: z.string().min(1),
  verifiedSource: z.string().min(1),
});

/** 资料中明确描述的制造工艺、打样或 OEM/ODM 合作流程步骤。 */
export const ProcessStepSchema = z.object({
  title: z.record(z.string(), z.string()),
  description: z.record(z.string(), z.string()),
  verifiedSource: z.string().min(1),
});

/** 核验的行业项目案例或工况应用实证，必须绑定原件锚点。 */
export const CaseStudySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.record(z.string(), z.string()),
  industry: z.record(z.string(), z.string()),
  summary: z.record(z.string(), z.string()),
  outcome: z.record(z.string(), z.string()),
  metrics: z
    .array(
      z.object({
        label: z.record(z.string(), z.string()),
        value: z.string().min(1),
      })
    )
    .max(4)
    .optional(),
  image: z.lazy(() => MediaAssetSchema).optional(),
  relatedProductSlug: z.string().regex(/^[a-z0-9-]+$/).optional(),
  verifiedSource: z.string().min(1),
});

/** 核验的技术文档、产品型录、CAD 图纸或资质证书下载项。 */
export const ResourceDownloadSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.record(z.string(), z.string()),
  category: z.enum(["catalog", "datasheet", "cad", "certificate", "manual"]),
  format: z.string().min(1).max(20),
  sizeLabel: z.string().max(30).optional(),
  href: z.string().min(1),
  description: z.record(z.string(), z.string()).optional(),
  verifiedSource: z.string().min(1),
});

/** 核验的海外买家或项目工程方评价，严禁无出处编造。 */
export const TestimonialSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  quote: z.record(z.string(), z.string()),
  author: z.string().min(1),
  role: z.record(z.string(), z.string()),
  company: z.string().min(1),
  region: z.string().optional(),
  verifiedSource: z.string().min(1),
});

/** 核验的品牌制造故事、产线实拍或视频海报叙述段。 */
export const MediaStorySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  eyebrow: z.record(z.string(), z.string()).optional(),
  title: z.record(z.string(), z.string()),
  body: z.record(z.string(), z.string()),
  highlights: z.array(z.record(z.string(), z.string())).max(5).optional(),
  image: z.lazy(() => MediaAssetSchema).optional(),
  ctaLabel: z.record(z.string(), z.string()).optional(),
  ctaHref: z.string().optional(),
  verifiedSource: z.string().min(1),
});

export const INDUSTRY_KIND_VALUES = [
  "industrial",
  "apparel",
  "components",
  "general",
] as const;

const IndustryKindBaseEnum = z.enum(INDUSTRY_KIND_VALUES);

/** 将外部输入（含 "machinery" 别名）归一化到标准主行业枚举。 */
export function normalizeIndustryKind(value: unknown): IndustryKind | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === "machinery") return "industrial";
  const parsed = IndustryKindBaseEnum.safeParse(normalized);
  return parsed.success ? parsed.data : undefined;
}

export const IndustryKindEnum = z.preprocess((value) => {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "machinery" ? "industrial" : normalized;
  }
  return value;
}, IndustryKindBaseEnum);

/** Stage 1.5 实拍媒体纵横比、视觉隐喻一致性与物理主色覆盖画像，供 Stage 2 架构师与文案师共享决策。 */
export const MediaProfileSchema = z.object({
  uniqueRealPhotos: z.number().int().nonnegative(),
  hasHeroPhoto: z.boolean(),
  hasFactoryPhoto: z.boolean(),
  dominantProductRatio: z.number().finite().positive().nullable(),
  productOrientation: z.enum(["portrait", "landscape", "square", "none"]),
  /** 从实拍产品/主图提取的物理品牌主强调色，已校准至白底 WCAG AA >= 4.5:1。 */
  suggestedAccentHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  /** 产品实拍图的视觉隐喻一致性模式，识别白底抠图与实景图混用。 */
  visualMetaphorMode: z
    .enum(["uniform-cutout", "uniform-scene", "mixed-needs-framing", "none"])
    .optional(),
  /** 产品实拍主图的纵横比离散度（max/min - 1，无图或单图时为 0）。 */
  aspectRatioSpread: z.number().nonnegative().optional(),
});
export type MediaProfile = z.infer<typeof MediaProfileSchema>;

/** 单区块站级多语种文案覆写（眉标、标题、副标题），由文案 Agent 生成并在编译期优先消费。 */
export const SectionCopyEntrySchema = z.object({
  eyebrow: z.record(z.string(), z.string()).optional(),
  heading: z.record(z.string(), z.string()).optional(),
  subtitle: z.record(z.string(), z.string()).optional(),
});
export type SectionCopyEntry = z.infer<typeof SectionCopyEntrySchema>;

/** 按区块类型或槽位键索引的站级定制文案映射。 */
export const SectionCopyMapSchema = z.record(z.string(), SectionCopyEntrySchema);
export type SectionCopyMap = z.infer<typeof SectionCopyMapSchema>;

/** 询盘表单站级多语种主副标题与行动导向提交按钮覆写。 */
export const RfqCopySchema = z.object({
  heading: z.record(z.string(), z.string()).optional(),
  subtitle: z.record(z.string(), z.string()).optional(),
  submitLabel: z.record(z.string(), z.string()).optional(),
});
export type RfqCopy = z.infer<typeof RfqCopySchema>;

export const FaqItemSchema = z.object({
  question: z.record(z.string(), z.string()),
  answer: z.record(z.string(), z.string()),
  verifiedSource: z.string().optional(),
});

/** 图片视觉角色：抠图/白底棚拍、实景场景、技术示意图或首屏主视觉。 */
export const MediaRoleEnum = z.enum(["cutout", "scene", "diagram", "hero"]);
export type MediaRole = z.infer<typeof MediaRoleEnum>;

/** 派生图片溯源元数据：回溯原始素材并记录处理步骤、输出哈希与版本，避免多尺寸重复计入实拍数。 */
export const MediaDerivationSchema = z.object({
  sourceAssetId: z.string().min(1),
  sourceHash: z.string().min(1),
  steps: z.array(z.string()),
  outputHash: z.string().min(1),
  version: z.string().min(1),
});
export type MediaDerivation = z.infer<typeof MediaDerivationSchema>;

export const MediaAssetSchema = z.object({
  id: z.string().min(1).optional(),
  verifiedSource: z.string().optional(),
  path: z.string(),
  alt: z.record(z.string(), z.string()),
  width: z.number().int().positive().default(1200),
  height: z.number().int().positive().default(800),
  isHero: z.boolean().default(false),
  mediaRole: MediaRoleEnum.optional(),
  focalPoint: z.string().trim().min(1).max(40).optional(),
  subjectBBox: MediaSubjectBBoxSchema.optional(),
  provenance: MediaProvenanceEnum.optional(),
  usage: MediaUsageEnum.optional(),
  derivation: MediaDerivationSchema.optional(),
  displayFit: z.enum(["contain", "cover"]).optional(),
  derivedWebpPath: z.string().optional(),
  derivedAvifPath: z.string().optional(),
});

const MEDIA_SVG_PATH_RE = /\.svg(?:[?#]|$)/i;
const MEDIA_VALID_PATH_RE = /^(?:\/|https?:\/\/)/i;

/** 按存量迁移规则解析媒体来源：显式 provenance 优先，SVG 判为 generated，有出处非 SVG 判为 legacy-verified，无出处非 SVG 判为 unknown。 */
export function resolveMediaProvenance(
  asset: Pick<MediaAsset, "path" | "verifiedSource" | "provenance" | "mediaRole">
): MediaProvenance {
  if (asset.provenance) return asset.provenance;
  if (MEDIA_SVG_PATH_RE.test(asset.path)) return "generated";
  if (asset.verifiedSource?.trim()) return "legacy-verified";
  return "unknown";
}

/** 解析媒体业务用途：显式 usage 优先，SVG/generated 默认归为 decoration，其余按槽位或角色推断证据类别。 */
export function resolveMediaUsage(
  asset: Pick<MediaAsset, "path" | "verifiedSource" | "provenance" | "mediaRole" | "usage">,
  slot?: "hero" | "factory" | "product" | "case" | "story"
): MediaUsage {
  if (asset.usage) return asset.usage;
  const provenance = resolveMediaProvenance(asset);
  if (MEDIA_SVG_PATH_RE.test(asset.path) || provenance === "generated") return "decoration";
  if (provenance === "composite") return "illustration";
  if (slot === "product") return "product-evidence";
  if (slot === "factory" || slot === "hero") return "company-evidence";
  if (slot === "case" || slot === "story") return "case-evidence";
  if (asset.mediaRole === "diagram") return "illustration";
  if (asset.mediaRole === "cutout") return "product-evidence";
  if (asset.mediaRole === "hero") return "company-evidence";
  if (/(?:factory|workshop|cert|plant|facility|cleanroom|atelier|line)/i.test(asset.path)) {
    return "company-evidence";
  }
  if (/(?:case|project|install)/i.test(asset.path)) {
    return "case-evidence";
  }
  return "product-evidence";
}

/** 判定素材是否为已核验实拍图：仅 original / derived-faithful / legacy-verified 非 SVG 位图返回 true，generated / composite / unknown 返回 false。 */
export function isVerifiedRealPhoto(
  asset?: Pick<MediaAsset, "path" | "verifiedSource" | "provenance" | "mediaRole"> | null
): boolean {
  if (!asset || !MEDIA_VALID_PATH_RE.test(asset.path) || MEDIA_SVG_PATH_RE.test(asset.path)) {
    return false;
  }
  const provenance = resolveMediaProvenance(asset);
  return (
    provenance === "original" ||
    provenance === "derived-faithful" ||
    provenance === "legacy-verified"
  );
}

/** 回溯至原始素材标识键，使同一原件的桌面/手机/缩略图派生版本去重为 1 张实拍。 */
export function getMediaOriginKey(
  asset: Pick<MediaAsset, "id" | "path" | "derivation">
): string {
  return (
    asset.derivation?.sourceAssetId?.trim() ||
    asset.derivation?.sourceHash?.trim() ||
    asset.id?.trim() ||
    asset.path.trim()
  );
}

export const ProductEntitySchema = z.object({
  verifiedSource: z.string().optional(),
  reviewNote: z.string().optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  sku: z.string().optional(),
  categorySlug: z.string(),
  names: z.record(z.string(), z.string()),
  summaries: z.record(z.string(), z.string()),
  specs: z.array(QuantitativeSpecSchema),
  attributes: z.array(ProductAttributeSchema).optional(),
  applications: z.array(z.string()),
  mediaAssets: z.array(MediaAssetSchema),
  faqs: z.array(FaqItemSchema),
});

export const EnterpriseDossierSchema = z.object({
  tenantId: z.string().regex(/^[a-z0-9-]+$/),
  industry: IndustryKindEnum.optional(),
  subVertical: z.string().trim().min(1).max(60).optional(),
  sectionCopy: SectionCopyMapSchema.optional(),
  rfqCopy: RfqCopySchema.optional(),
  brandName: z.record(z.string(), z.string()),
  legalName: z.string(),
  foundedYear: z.number().int().optional(),
  taxId: z.string().trim().min(1).max(80).optional(),
  negativeScopeExclusions: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  locales: z.array(z.string()).min(1),
  defaultLocale: z.string(),
  domain: z.string().url(),
  customHostnames: z.array(z.string()).default([]),
  heroMedia: MediaAssetSchema.optional(),
  factoryMedia: z.array(MediaAssetSchema).optional(),
  partnerBrands: z.array(PartnerBrandSchema).optional(),
  processSteps: z.array(ProcessStepSchema).optional(),
  caseStudies: z.array(CaseStudySchema).optional(),
  resources: z.array(ResourceDownloadSchema).optional(),
  testimonials: z.array(TestimonialSchema).optional(),
  stories: z.array(MediaStorySchema).optional(),
  valueProposition: z
    .object({
      headline: z.record(z.string(), z.string()),
      subheadline: z.record(z.string(), z.string()),
    })
    .optional(),
  contact: z.object({
    verifiedSource: z.string().optional(),
    email: z.union([z.literal(""), z.string().email()]),
    phone: z.string(),
    whatsapp: z.string().optional(),
    socials: z
      .array(
        z.object({
          platform: z.enum(["linkedin", "youtube", "facebook", "tiktok", "instagram", "x"]),
          url: z.string().url(),
        })
      )
      .optional(),
    addresses: z.array(
      z.object({
        label: z.string(),
        countryCode: z.string().length(2),
        fullAddress: z.record(z.string(), z.string()),
      })
    ),
  }),
  trustSignals: z.object({
    certifications: z.array(z.string()),
    manufacturingMethodology: z.record(z.string(), z.string()).optional(),
    factoryMetrics: z.array(QuantitativeSpecSchema),
    clientRegions: z.array(z.string()),
  }),
  /** 公司简介正文，必须能回溯到上传资料中的段落。 */
  companyProfile: z
    .object({
      summary: z.record(z.string(), z.string()),
      verifiedSource: z.string().min(1),
    })
    .optional(),
  /** 核心优势条目，仅收录资料中明确写出的能力或承诺。 */
  highlights: z
    .array(
      z.object({
        title: z.record(z.string(), z.string()),
        description: z.record(z.string(), z.string()),
        verifiedSource: z.string().min(1),
      })
    )
    .optional(),
  categories: z.array(
    z.object({
      slug: z.string(),
      parentSlug: z.string().optional(),
      names: z.record(z.string(), z.string()),
      descriptions: z.record(z.string(), z.string()).optional(),
    })
  ),
  products: z.array(ProductEntitySchema),
});

/**
 * 1b. 公司资料导入草稿：与企业档案同构但字段宽松，人工核对补齐后才能编译为 Dossier。
 */
export const MaterialSourceSchema = z.object({
  name: z.string().min(1),
  kind: z.enum(["structured", "ai-extracted", "manual"]),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  chars: z.number().int().nonnegative(),
  pages: z.number().int().positive().optional(),
});

export const MaterialsDraftSchema = z.object({
  industry: IndustryKindEnum.optional(),
  subVertical: z.string().trim().min(1).max(60).optional(),
  brandName: z.record(z.string(), z.string()).default({}),
  legalName: z.string().default(""),
  foundedYear: z.number().int().optional(),
  heroMedia: MediaAssetSchema.optional(),
  factoryMedia: z.array(MediaAssetSchema).default([]),
  partnerBrands: z.array(PartnerBrandSchema).default([]),
  processSteps: z.array(ProcessStepSchema).default([]),
  caseStudies: z.array(CaseStudySchema).default([]),
  resources: z.array(ResourceDownloadSchema).default([]),
  testimonials: z.array(TestimonialSchema).default([]),
  stories: z.array(MediaStorySchema).default([]),
  valueProposition: EnterpriseDossierSchema.shape.valueProposition,
  companyProfile: EnterpriseDossierSchema.shape.companyProfile,
  contact: z
    .object({
      email: z.string().default(""),
      phone: z.string().default(""),
      whatsapp: z.string().optional(),
      socials: EnterpriseDossierSchema.shape.contact.shape.socials,
      addresses: EnterpriseDossierSchema.shape.contact.shape.addresses.default([]),
    })
    .default({}),
  trustSignals: z
    .object({
      certifications: z.array(z.string()).default([]),
      manufacturingMethodology: z.record(z.string(), z.string()).optional(),
      factoryMetrics: z.array(QuantitativeSpecSchema).default([]),
      clientRegions: z.array(z.string()).default([]),
    })
    .default({}),
  highlights: z
    .array(
      z.object({
        title: z.record(z.string(), z.string()),
        description: z.record(z.string(), z.string()),
        verifiedSource: z.string().min(1),
      })
    )
    .default([]),
  categories: EnterpriseDossierSchema.shape.categories.default([]),
  products: z.array(ProductEntitySchema).default([]),
  sources: z.array(MaterialSourceSchema).default([]),
  warnings: z.array(z.string()).default([]),
});

/**
 * 2. 模板网站蓝图 (Template Blueprint)
 */
export const PageTypeEnum = z.enum([
  "home",
  "category-index",
  "product-detail",
  "about",
  "faq",
  "contact",
  "industry-feature",
  "articles",
  "article-detail",
]);
export type PageType = z.infer<typeof PageTypeEnum>;

/** 行业专题页种类：只在资料具备对应事实时生成，不编造内容。 */
export const IndustryPageKindEnum = z.enum([
  "customization",
  "fabrics-craft",
  "sampling",
  "applications",
  "capability",
  "quality",
]);
export type IndustryPageKind = z.infer<typeof IndustryPageKindEnum>;

/** 行业设计职责从白名单中选定的专题页组合，顺序即导航顺序；写入蓝图供编译与重编复用。 */
export const IndustryPlanSchema = z.object({
  industry: IndustryKindEnum,
  pages: z.array(IndustryPageKindEnum).max(3),
  chosenBy: z.enum(["model", "fallback"]),
});
export type IndustryPlan = z.infer<typeof IndustryPlanSchema>;

export const SchemaTypeEnum = z.enum([
  "Organization",
  "Product",
  "FAQPage",
  "Article",
  "BreadcrumbList",
  "CollectionPage",
  "VideoObject",
]);

/** 参考站页面区块的结构类别，只记录类别，不保存第三方文案。 */
export const SectionPatternEnum = z.enum([
  "hero",
  "stats",
  "features",
  "products",
  "specs",
  "comparison",
  "process",
  "cases",
  "testimonials",
  "certifications",
  "about",
  "faq",
  "contact",
  "logos",
  "news",
  "video",
  "other",
]);

/** 参考站导航菜单的页面类别。 */
export const NavKindEnum = z.enum([
  "home",
  "products",
  "solutions",
  "services",
  "cases",
  "about",
  "news",
  "faq",
  "contact",
  "download",
  "other",
]);

/** 首页整站骨架：standard 为旧版通用排布，editorial 为图册目录，其余三套由骨架融合产出。 */
export const StorefrontSkeletonEnum = z.enum([
  "standard",
  "editorial",
  "industrial-precision",
  "brand-catalogue",
  "conversion-landing",
]);
export type StorefrontSkeleton = z.infer<typeof StorefrontSkeletonEnum>;

/** 已完成前台真实 JSX/CSS 实现并对外公开的 12 种首屏 Hero 变体白名单。 */
export const PUBLIC_HERO_VARIANTS = [
  "split",
  "centered",
  "banner",
  "editorial-fullbleed",
  "bento-showcase",
  "industrial-spec",
  "catalog-search",
  "inline-rfq",
  "tabbed-category",
  "carousel-fullbleed",
  "carousel-thumbs",
  "oem-dual-track",
] as const;

export type PublicHeroVariant = (typeof PUBLIC_HERO_VARIANTS)[number];

/** 尚未落地独立前台 JSX 的实验性首屏 Hero 变体（仅用于历史蓝图兼容，不进入公开变体目录）。 */
export const EXPERIMENTAL_HERO_VARIANTS = [
  "industry-pathway",
  "asymmetric-proof",
  "video-factory-tour",
  "lookbook-editorial",
  "product-demo-split",
  "carousel-split-product",
  "carousel-tradeshow-promo",
  "split-video-carousel",
] as const;

export type ExperimentalHeroVariant = (typeof EXPERIMENTAL_HERO_VARIANTS)[number];

/** 全量 Hero 变体元数据注册表，显式区分公开可用变体与实验性占位变体。 */
export const HERO_VARIANT_REGISTRY: ReadonlyArray<{
  id: PublicHeroVariant | ExperimentalHeroVariant;
  experimental: boolean;
}> = [
  ...PUBLIC_HERO_VARIANTS.map((id) => ({ id, experimental: false as const })),
  ...EXPERIMENTAL_HERO_VARIANTS.map((id) => ({ id, experimental: true as const })),
];

export const HeroVariantEnum = z.enum([
  ...PUBLIC_HERO_VARIANTS,
  ...EXPERIMENTAL_HERO_VARIANTS,
]);
export type HeroVariant = z.infer<typeof HeroVariantEnum>;

/** 判断给定标识是否为已完整实现并公开可用的 Hero 首屏变体。 */
export function isPublicHeroVariant(value: unknown): value is PublicHeroVariant {
  return typeof value === "string" && (PUBLIC_HERO_VARIANTS as readonly string[]).includes(value);
}

/** 整站页头结构原型：从几何布局层面区分工业双层、极简悬浮、居中画册与企业紧凑导航。 */
export const HeaderLayoutEnum = z.enum([
  "utility-industrial",
  "clean-floating",
  "centered-editorial",
  "split-enterprise",
]);
export type HeaderLayout = z.infer<typeof HeaderLayoutEnum>;

/** 整站页脚结构原型：区分 4 列企业全览、顶部 CTA 转化带、极简画册与经典 3 列。 */
export const FooterLayoutEnum = z.enum([
  "enterprise-4col",
  "cta-banded",
  "minimal-editorial",
  "compact-3col",
]);
export type FooterLayout = z.infer<typeof FooterLayoutEnum>;

/** 站点表面视觉气质：纯白克制、暖调画册、精密工业网格与深色科技画布。 */
export const SurfaceMoodEnum = z.enum([
  "clean-white",
  "warm-editorial",
  "industrial-grid",
  "dark-tech",
]);
export type SurfaceMood = z.infer<typeof SurfaceMoodEnum>;

/** 版面留白与信息密度。 */
export const DensityEnum = z.enum(["airy", "balanced", "compact"]);
export type Density = z.infer<typeof DensityEnum>;

/** 整页区块明暗节律。 */
export const SectionRhythmEnum = z.enum([
  "uniform",
  "alternating-tint",
  "high-contrast-bands",
]);
export type SectionRhythm = z.infer<typeof SectionRhythmEnum>;

/** 按钮视觉形态。 */
export const ButtonStyleEnum = z.enum([
  "solid",
  "pill",
  "outline-mono",
  "underline-editorial",
]);
export type ButtonStyle = z.infer<typeof ButtonStyleEnum>;

/** 产品图与场景图画框处理。 */
export const MediaFrameEnum = z.enum([
  "edge-to-edge",
  "framed-border",
  "studio-cutout",
]);
export type MediaFrame = z.infer<typeof MediaFrameEnum>;

/** 排版体系气质。 */
export const TypographyMoodEnum = z.enum([
  "modern-sans",
  "editorial-serif",
  "technical-mono",
  "geometric-bold",
]);
export type TypographyMood = z.infer<typeof TypographyMoodEnum>;

export const BlockToneEnum = z.enum(["default", "tinted", "dark", "brand"]);
export type BlockTone = z.infer<typeof BlockToneEnum>;

export const BlockColumnsEnum = z.enum(["2", "3", "4"]);
export type BlockColumns = z.infer<typeof BlockColumnsEnum>;

export const BlockMediaRatioEnum = z.enum(["auto", "16:9", "4:3", "1:1", "3:4"]);
export type BlockMediaRatio = z.infer<typeof BlockMediaRatioEnum>;

/** 站点级动效强度档位：按需控制动效激活范围，none/subtle 零 JS 动效依赖，editorial/expressive 按需懒加载 Motion。 */
export const MotionProfileEnum = z.enum([
  "none",
  "subtle",
  "editorial",
  "expressive",
]);
export type MotionProfile = z.infer<typeof MotionProfileEnum>;

/** 单区块滚动入场动效预设（仅应用于首屏以下区块，严格禁止对首屏 Hero 隐藏入场以保护 LCP）。 */
export const BlockMotionEnterEnum = z.enum([
  "none",
  "fade-up",
  "fade-in",
  "stagger-grid",
  "clip-reveal",
  "scale-in",
  "slide-left",
  "slide-right",
]);
export type BlockMotionEnter = z.infer<typeof BlockMotionEnterEnum>;

/** 单区块悬停微交互预设（100% 纯 CSS GPU 合成层驱动，0 KB JS 依赖）。 */
export const BlockMotionHoverEnum = z.enum([
  "none",
  "lift",
  "border-glow",
  "image-zoom",
  "cta-arrow",
]);
export type BlockMotionHover = z.infer<typeof BlockMotionHoverEnum>;

/** 单区块持续氛围动效预设（纯 CSS 驱动，默认支持悬停暂停与 prefers-reduced-motion 降级）。 */
export const BlockMotionLoopEnum = z.enum([
  "none",
  "marquee",
  "pulse",
  "shimmer",
]);
export type BlockMotionLoop = z.infer<typeof BlockMotionLoopEnum>;

/** 单区块受控动效声明协议：统一声明入场、悬停、循环、时长与延迟，供纯 CSS 与懒加载 Motion 按需消费。 */
export const BlockMotionConfigSchema = z
  .object({
    enter: BlockMotionEnterEnum.optional(),
    hover: BlockMotionHoverEnum.optional(),
    loop: BlockMotionLoopEnum.optional(),
    duration: z.enum(["fast", "base", "slow"]).optional(),
    delayMs: z.number().int().min(0).max(800).optional(),
  })
  .strict();
export type BlockMotionConfig = z.infer<typeof BlockMotionConfigSchema>;

/** 单区块受控视觉表现协议：只控制版式变体、色调、列数、画幅与动效声明，不修改事实内容。 */
export const BlockPresentationSchema = z.object({
  variant: z.string().trim().min(1).max(40).optional(),
  tone: BlockToneEnum.optional(),
  columns: BlockColumnsEnum.optional(),
  mediaRatio: BlockMediaRatioEnum.optional(),
  motion: BlockMotionConfigSchema.optional(),
});
export type BlockPresentation = z.infer<typeof BlockPresentationSchema>;

/** 站内已核验媒体相对路径白名单（禁止外部图床、目录穿越或 SVG 冒充实拍图）。 */
export const VerifiedMediaPathSchema = z
  .string()
  .regex(
    /^\/media\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i,
    "仅允许选择站内已核验的 /media/* 实拍图片"
  )
  .refine((value) => !value.includes(".."), "媒体路径不得包含上级目录引用");
export type VerifiedMediaPath = z.infer<typeof VerifiedMediaPathSchema>;

/** 站内安全跳转链接（仅允许站内相对路径或页内锚点）。 */
export const SafeInternalHrefSchema = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(
    /^(?:\/[A-Za-z0-9/_?#=&%-]*|#[A-Za-z0-9_-]+)$/,
    "仅允许填写站内相对路径或页内锚点"
  )
  .refine((value) => !value.startsWith("//"), "不允许使用协议相对外部链接");
export type SafeInternalHref = z.infer<typeof SafeInternalHrefSchema>;

/** 多语种营销展示文案映射（每个语种限短文本，不承载产品规格事实表）。 */
export const LocalizedDisplayCopySchema = z.record(
  z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),
  z.string().trim().min(1).max(260)
);
export type LocalizedDisplayCopy = z.infer<typeof LocalizedDisplayCopySchema>;

/** 单模块受控局部样式白名单（严禁透传任意 CSS 字符串）。 */
export const BlockLocalStyleSchema = z
  .object({
    paddingScale: z.enum(["compact", "normal", "spacious"]).optional(),
    maxWidth: z.enum(["narrow", "default", "wide"]).optional(),
    align: z.enum(["left", "center"]).optional(),
    overlayOpacity: z.number().min(0.25).max(0.85).optional(),
  })
  .strict();
export type BlockLocalStyle = z.infer<typeof BlockLocalStyleSchema>;

/** Hero 轮播单帧 Banner 覆写配置（slideKey 为语种无关稳定键，如 slide-hero / slide-factory / slide-<slug>）。 */
export const HeroSlideOverrideSchema = z
  .object({
    slideKey: z.string().regex(/^[a-z0-9-]+$/).max(80),
    hidden: z.boolean().optional(),
    order: z.number().int().min(0).max(10).optional(),
    eyebrow: LocalizedDisplayCopySchema.optional(),
    headline: LocalizedDisplayCopySchema.optional(),
    subheadline: LocalizedDisplayCopySchema.optional(),
    ctaLabel: LocalizedDisplayCopySchema.optional(),
    ctaHref: SafeInternalHrefSchema.optional(),
    secondaryCtaLabel: LocalizedDisplayCopySchema.optional(),
    secondaryCtaHref: SafeInternalHrefSchema.optional(),
    imagePath: VerifiedMediaPathSchema.optional(),
  })
  .strict();
export type HeroSlideOverride = z.infer<typeof HeroSlideOverrideSchema>;

/** 单区块/Banner 内容与视觉受控覆写（键可为精确 blockId 或去语种无碰撞实例键如 home-hero / prod-ap400-hero）。 */
export const BlockContentOverrideSchema = z
  .object({
    eyebrow: LocalizedDisplayCopySchema.optional(),
    badge: LocalizedDisplayCopySchema.optional(),
    headline: LocalizedDisplayCopySchema.optional(),
    subheadline: LocalizedDisplayCopySchema.optional(),
    primaryCtaLabel: LocalizedDisplayCopySchema.optional(),
    primaryCtaHref: SafeInternalHrefSchema.optional(),
    secondaryCtaLabel: LocalizedDisplayCopySchema.optional(),
    secondaryCtaHref: SafeInternalHrefSchema.optional(),
    heroImagePath: VerifiedMediaPathSchema.optional(),
    showMetrics: z.boolean().optional(),
    showSpotlight: z.boolean().optional(),
    carouselMode: z.enum(["auto", "on", "off"]).optional(),
    carouselIntervalMs: z.number().int().min(4000).max(12000).optional(),
    splitRatio: z.enum(["50-50", "60-40", "40-60", "sticky-left"]).optional(),
    localStyle: BlockLocalStyleSchema.optional(),
    slides: z.array(HeroSlideOverrideSchema).max(6).optional(),
  })
  .strict();
export type BlockContentOverride = z.infer<typeof BlockContentOverrideSchema>;

/** 页头顶部通栏 Banner 受控覆写配置。 */
export const UtilityBannerOverrideSchema = z
  .object({
    enabled: z.boolean().optional(),
    announcement: LocalizedDisplayCopySchema.optional(),
    showSocials: z.boolean().optional(),
    tone: z.enum(["deep", "primary", "surface"]).optional(),
  })
  .strict();
export type UtilityBannerOverride = z.infer<typeof UtilityBannerOverrideSchema>;

/** 页脚顶部转化 CTA Banner 受控覆写配置。 */
export const FooterCtaOverrideSchema = z
  .object({
    enabled: z.boolean().optional(),
    eyebrow: LocalizedDisplayCopySchema.optional(),
    heading: LocalizedDisplayCopySchema.optional(),
    subheading: LocalizedDisplayCopySchema.optional(),
    primaryCtaLabel: LocalizedDisplayCopySchema.optional(),
    primaryCtaHref: SafeInternalHrefSchema.optional(),
    tone: z.enum(["brand", "dark", "tinted"]).optional(),
  })
  .strict();
export type FooterCtaOverride = z.infer<typeof FooterCtaOverrideSchema>;

/** 页头顶部通栏与页脚 CTA Banner 的受控覆写。 */
export const ChromeOverridesSchema = z
  .object({
    utilityBanner: UtilityBannerOverrideSchema.optional(),
    footerCta: FooterCtaOverrideSchema.optional(),
  })
  .strict();
export type ChromeOverrides = z.infer<typeof ChromeOverridesSchema>;

/** 租户级受控 CSS 变量覆写白名单，严格限制数值范围与单位，防止破坏布局或样式注入。 */
export const ThemeOverridesSchema = z
  .object({
    containerMaxPx: z.number().int().min(960).max(1440).optional(),
    sectionPyPx: z.number().int().min(32).max(120).optional(),
    cardRadiusPx: z.number().int().min(0).max(32).optional(),
    headingScale: z.number().min(0.85).max(1.3).optional(),
    headingLetterSpacingEm: z.number().min(-0.06).max(0.12).optional(),
    borderWidthPx: z.number().int().min(0).max(3).optional(),
  })
  .strict();
export type ThemeOverrides = z.infer<typeof ThemeOverridesSchema>;

export const DesignTokensSchema = z.object({
  primaryColor: z.string(),
  accentColor: z.string(),
  surfaceColor: z.string().default("#F8FAFC"),
  neutralPalette: z.string().default("slate"),
  headingFont: z.string().default("Geist"),
  bodyFont: z.string().default("Inter"),
  monoFont: z.string().optional(),
  textColor: z.string().default("#0F172A"),
  radius: z.enum(["sharp", "soft", "round"]).default("soft"),
  headerStyle: z.enum(["light", "dark", "brand"]).default("light"),
  headerLayout: HeaderLayoutEnum.optional(),
  headerUtilityBar: z.boolean().optional(),
  footerLayout: FooterLayoutEnum.optional(),
  heroVariant: HeroVariantEnum.default("split"),
  heroCarousel: z.boolean().optional(),
  storefrontLayout: z.enum(["standard", "editorial"]).optional(),
  catalogFinder: z.boolean().optional(),
  storefrontSkeleton: StorefrontSkeletonEnum.optional(),
  brandImage: z.string().regex(/^\/media\/[a-z0-9_-]+\.(?:webp|png|jpe?g)$/i).optional(),
  cardStyle: z.enum(["bordered", "elevated", "flat"]).default("bordered"),
  surfaceMood: SurfaceMoodEnum.optional(),
  density: DensityEnum.optional(),
  sectionRhythm: SectionRhythmEnum.optional(),
  buttonStyle: ButtonStyleEnum.optional(),
  mediaFrame: MediaFrameEnum.optional(),
  typographyMood: TypographyMoodEnum.optional(),
  motionProfile: MotionProfileEnum.optional(),
  themeOverrides: ThemeOverridesSchema.optional(),
});

/** 设计师在可视化设计台自由添加的区块或布局容器实例，编译期严格校验资料可用性。 */
export const CustomBlockPlacementSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/).max(80),
  pageType: PageTypeEnum,
  blockType: z.string().min(1).max(60),
  insertAfter: z.string().max(80).optional(),
  slotBlocks: z.record(z.string(), z.array(z.string().min(1).max(60)).max(6)).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  presentation: BlockPresentationSchema.optional(),
});
export type CustomBlockPlacement = z.infer<typeof CustomBlockPlacementSchema>;

/** 按内页类型或行业专题种类声明的独立版式配置，驱动内页首屏、区块顺序与视觉节律。 */
export const InnerPageLayoutSchema = z.object({
  heroVariant: z.string().trim().min(1).max(40).optional(),
  sections: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  accentTone: z.string().trim().min(1).max(40).optional(),
  introLayout: z.string().trim().min(1).max(40).optional(),
});
export type InnerPageLayout = z.infer<typeof InnerPageLayoutSchema>;

/** 页面区块约束规则：必需、可选或禁用。 */
export const PageBlockConstraintRuleEnum = z.enum([
  "required",
  "optional",
  "forbidden",
]);
export type PageBlockConstraintRule = z.infer<typeof PageBlockConstraintRuleEnum>;

/** 单个区块实例的页面约束声明，含规则、可选目标位次与业务原因。 */
export const PageBlockConstraintSchema = z.object({
  blockType: z.string().min(1),
  rule: PageBlockConstraintRuleEnum,
  position: z.number().int().nonnegative().optional(),
  reason: z.string().optional(),
});
export type PageBlockConstraint = z.infer<typeof PageBlockConstraintSchema>;

/** 按页面类型、具体分类、具体产品或精确路由生效的页面区块约束与排布计划。 */
export const ScopedPageConstraintSchema = z.object({
  pageType: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  productSlug: z.string().min(1).optional(),
  route: z.string().min(1).optional(),
  blockOrder: z.array(z.string().min(1)).optional(),
  constraints: z.array(PageBlockConstraintSchema),
  buyerAction: z.string().optional(),
  allowHeroHoist: z.boolean().optional(),
});
export type ScopedPageConstraint = z.infer<typeof ScopedPageConstraintSchema>;

/** 结构候选评估摘要（用于记录被淘汰候选的结构距离与未入选理由，支持确定性复现）。 */
export const StructuralCandidateSummarySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  structural_distance: z.number().nonnegative(),
  reason: z.string().min(1),
});
export type StructuralCandidateSummary = z.infer<
  typeof StructuralCandidateSummarySchema
>;

/** 单页采购路径设计计划条目（描述访问者、首要动作、入口及区块约束）。 */
export const PageDesignPlanEntrySchema = z.object({
  pageType: z.string().min(1),
  route: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  audience: z.string().min(1),
  primaryAction: z.string().min(1),
  entryPoints: z.array(z.string().min(1)),
  constraints: z.array(PageBlockConstraintSchema),
});
export type PageDesignPlanEntry = z.infer<typeof PageDesignPlanEntrySchema>;

/** AGT-04 产出的整站页面采购路径与结构候选决策产物契约（page-design-plan.json）。 */
export const PageDesignPlanSchema = z.object({
  schema_version: z.number().int().positive(),
  tenant_id: z.string().min(1),
  generated_at: z.string().min(1),
  selected_candidate_id: z.string().min(1),
  selection_reason: z.string().min(1),
  rejected_candidates: z.array(StructuralCandidateSummarySchema),
  compiler_convergence_notes: z.array(z.string()),
  pages: z.array(PageDesignPlanEntrySchema),
});
export type PageDesignPlan = z.infer<typeof PageDesignPlanSchema>;

/** 必需区块缺少档案数据时的显式降级/阻断诊断记录，防止编译器静默吞掉缺失项。 */
export const PagePlanDiagnosticSchema = z.object({
  blockType: z.string().min(1),
  rule: PageBlockConstraintRuleEnum,
  status: z.enum(["degraded", "blocked"]),
  reason: z.string().min(1),
  sourceScope: z.string().optional(),
});
export type PagePlanDiagnostic = z.infer<typeof PagePlanDiagnosticSchema>;

/** 规范化路由路径（去除尾随斜杠与查询串），供跨包页面约束匹配复用。 */
function normalizeConstraintRoute(route: string): string {
  const clean = route.split(/[?#]/)[0].trim();
  if (!clean || clean === "/") return "/";
  return clean.endsWith("/") ? clean.slice(0, -1) : clean;
}

/**
 * 按作用域优先级（route > productSlug > category > pageType）筛选并排序命中目标页面的 ScopedPageConstraint，
 * 供编译器、交付门禁与质量评分共享同一套约束解析口径。
 */
export function matchScopedPageConstraints(
  pageConstraints: readonly ScopedPageConstraint[] | undefined,
  target: {
    pageType: string;
    route: string;
    locale?: string;
    innerKey?: string;
    category?: string;
    productSlug?: string;
  }
): Array<{ constraint: ScopedPageConstraint; specificity: number; scopeLabel: string }> {
  if (!pageConstraints?.length) return [];
  const normalizedRoute = normalizeConstraintRoute(target.route);
  const segments = normalizedRoute.split("/").filter(Boolean);
  const locale = target.locale ?? segments[0];
  const category =
    target.category ??
    (segments.length >= 3 && segments[1] === "categories" ? segments[2] : undefined);
  const productSlug =
    target.productSlug ??
    (segments.length >= 3 && segments[1] === "products" ? segments[2] : undefined);
  const innerKey = target.innerKey ?? target.pageType;

  const matched: Array<{
    constraint: ScopedPageConstraint;
    specificity: number;
    scopeLabel: string;
    order: number;
  }> = [];

  pageConstraints.forEach((constraint, order) => {
    let specificity = 0;
    const scopeParts: string[] = [];

    if (constraint.pageType !== undefined) {
      const normalizedType = constraint.pageType.trim();
      const matchesPageType =
        normalizedType === target.pageType ||
        normalizedType === innerKey ||
        (normalizedType === "category" && target.pageType === "category-index") ||
        (normalizedType === "product" && target.pageType === "product-detail");
      if (!matchesPageType) return;
      specificity += 1;
      scopeParts.push(`pageType:${normalizedType}`);
    }

    if (constraint.category !== undefined) {
      if (!category || constraint.category.trim() !== category) return;
      specificity += 2;
      scopeParts.push(`category:${constraint.category.trim()}`);
    }

    if (constraint.productSlug !== undefined) {
      if (!productSlug || constraint.productSlug.trim() !== productSlug) return;
      specificity += 4;
      scopeParts.push(`productSlug:${constraint.productSlug.trim()}`);
    }

    if (constraint.route !== undefined) {
      const wantedRoute = normalizeConstraintRoute(constraint.route);
      const localizedWanted =
        locale &&
        !wantedRoute.startsWith(`/${locale}/`) &&
        wantedRoute !== `/${locale}`
          ? normalizeConstraintRoute(
              wantedRoute === "/" ? `/${locale}` : `/${locale}${wantedRoute}`
            )
          : undefined;
      if (wantedRoute !== normalizedRoute && localizedWanted !== normalizedRoute) return;
      specificity += 8;
      scopeParts.push(`route:${wantedRoute}`);
    }

    matched.push({
      constraint,
      specificity,
      scopeLabel: scopeParts.length > 0 ? scopeParts.join("+") : "global",
      order,
    });
  });

  matched.sort((a, b) =>
    a.specificity !== b.specificity ? a.specificity - b.specificity : a.order - b.order
  );

  return matched.map(({ constraint, specificity, scopeLabel }) => ({
    constraint,
    specificity,
    scopeLabel,
  }));
}

/** 判断指定区块在目标页面的 pageConstraints 计划中是否被显式声明为 forbidden（尊重结构硬规则与 customBlocks 锁定）。 */
export function isBlockForbiddenByPageConstraints(
  blueprint: Pick<TemplateBlueprint, "pageConstraints" | "customBlocks">,
  target: {
    pageType: string;
    route: string;
    locale?: string;
    innerKey?: string;
    category?: string;
    productSlug?: string;
  },
  blockType: string
): boolean {
  if (blockType === "RfqInquiryFormBlock") return false;
  if (blockType === "ProductSpecTableBlock" && target.pageType === "product-detail") return false;
  if (blockType === "HeroMetricsBlock" && target.pageType !== "category-index") return false;
  if (
    blueprint.customBlocks?.some(
      (placement) =>
        placement.pageType === target.pageType && placement.blockType === blockType
    )
  ) {
    return false;
  }
  const matched = matchScopedPageConstraints(blueprint.pageConstraints, target);
  if (!matched.length) return false;
  let effectiveRule: PageBlockConstraintRule | undefined;
  for (const { constraint } of matched) {
    for (const item of constraint.constraints) {
      if (item.blockType === blockType) effectiveRule = item.rule;
    }
  }
  return effectiveRule === "forbidden";
}

/** 判断目标页面是否由 pageConstraints 显式接管 HeroMetricsBlock 位置（禁用默认强制置顶）。 */
export function isHeroHoistDisabledByPageConstraints(
  blueprint: Pick<TemplateBlueprint, "pageConstraints">,
  target: {
    pageType: string;
    route: string;
    locale?: string;
    innerKey?: string;
    category?: string;
    productSlug?: string;
  }
): boolean {
  const matched = matchScopedPageConstraints(blueprint.pageConstraints, target);
  if (!matched.length) return false;
  let explicitAllowHeroHoist: boolean | undefined;
  let explicitBlockOrder: string[] | undefined;
  let heroPosition: number | undefined;
  for (const { constraint } of matched) {
    if (constraint.allowHeroHoist !== undefined) {
      explicitAllowHeroHoist = constraint.allowHeroHoist;
    }
    if (constraint.blockOrder?.length) {
      explicitBlockOrder = constraint.blockOrder;
    }
    for (const item of constraint.constraints) {
      if (item.blockType === "HeroMetricsBlock" && item.position !== undefined) {
        heroPosition = item.position;
      }
    }
  }
  if (explicitAllowHeroHoist !== undefined) return !explicitAllowHeroHoist;
  if (heroPosition !== undefined && heroPosition > 0) return true;
  if (explicitBlockOrder?.length) {
    const heroIdx = explicitBlockOrder.indexOf("HeroMetricsBlock");
    return !(heroIdx === 0 || (heroIdx === -1 && explicitBlockOrder[0] === "HeroMetricsBlock"));
  }
  return false;
}

export const TemplateBlueprintSchema = z.object({
  templateId: z.string(),
  sourceUrl: z.string().url().optional(),
  stack: z.enum(["nextjs-payload", "astro-static"]).default("nextjs-payload"),
  designTokens: DesignTokensSchema,
  /** 按区块类型或 blockId 声明的默认视觉表现覆写，编译期自动下发到对应区块。 */
  blockVariants: z.record(z.string(), BlockPresentationSchema).optional(),
  /** 按精确 blockId 或去语种无碰撞 canonicalKey 声明的区块/Banner 内容与局部样式覆写。 */
  blockOverrides: z.record(z.string().min(1).max(160), BlockContentOverrideSchema).optional(),
  /** 页头顶部通栏与页脚 CTA Banner 的整站级受控覆写。 */
  chromeOverrides: ChromeOverridesSchema.optional(),
  /** 设计师在可视化设计台中隐藏的非核心区块类型、blockId 或槽位限定 canonicalKey。 */
  hiddenBlocks: z.array(z.string().trim().min(1).max(160)).max(40).optional(),
  /** 设计师在可视化设计台中自由添加的内容区块或可嵌套容器实例。 */
  customBlocks: z.array(CustomBlockPlacementSchema).max(20).optional(),
  forgedSections: z.array(ForgedPlacementSchema).max(8).optional(),
  /** 兼容已有站点的文案复核约束，保留原值供后续重建使用。 */
  copyGuard: z.object({
    neutralClaims: z.array(z.enum(["tooling", "oem", "automation", "apparel", "sampling", "certification", "customization"])).max(7).optional(),
    splitBilingual: z.boolean().optional(),
  }).strict().optional(),
  /** 按内页类型（如 about / product-detail / category-index / contact / quality 等）声明的独立版式规则。 */
  innerPageLayouts: z.record(z.string().min(1), InnerPageLayoutSchema).optional(),
  /** 按页面类型、具体分类、具体产品或精确路由声明的页面区块约束与排布计划（可选，旧蓝图无此字段保持原行为）。 */
  pageConstraints: z.array(ScopedPageConstraintSchema).optional(),
  /** 参考站结构线索：只含类别枚举，不含第三方文字。 */
  reference: z
    .object({
      navKinds: z.array(NavKindEnum).default([]),
      sectionPatterns: z.array(SectionPatternEnum).default([]),
    })
    .optional(),
  industryPlan: IndustryPlanSchema.optional(),
  subVertical: z.string().trim().min(1).max(60).optional(),
  sectionCopy: SectionCopyMapSchema.optional(),
  rfqCopy: RfqCopySchema.optional(),
  /** 首页核心产品矩阵展示上限（3–6 款精选，不删减分类页全量产品）。 */
  homepageProductLimit: z.number().int().min(3).max(8).optional(),
  pageLayouts: z.array(
    z.object({
      pageType: PageTypeEnum,
      routePattern: z.string(),
      sections: z.array(z.string()),
      requiredSchemas: z.array(SchemaTypeEnum),
    })
  ),
});

/** 表现文件只允许主题、区块表现与壳体/模块覆写，局部 CSS 变量沿用令牌白名单。 */
export const SiteDesignSchema = TemplateBlueprintSchema.pick({
  designTokens: true,
  blockVariants: true,
  blockOverrides: true,
  chromeOverrides: true,
}).extend({
  designTokens: DesignTokensSchema.strict(),
  blockVariants: z.record(z.string().min(1), BlockPresentationSchema.strict()).optional(),
  blockOverrides: z.record(z.string().min(1).max(160), BlockContentOverrideSchema).optional(),
  chromeOverrides: ChromeOverridesSchema.optional(),
}).strict();
export type SiteDesign = z.infer<typeof SiteDesignSchema>;

/** 区块显隐和顺序随页面结构保存，不随视觉预设切换。 */
export const SiteStructureSchema = TemplateBlueprintSchema.omit({
  designTokens: true,
  blockVariants: true,
  blockOverrides: true,
  chromeOverrides: true,
}).strict();
export type SiteStructure = z.infer<typeof SiteStructureSchema>;

/** 编译前按原蓝图契约组装，保持旧站默认值与序列化顺序。 */
export function composeBlueprint(structure: SiteStructure, design: SiteDesign): TemplateBlueprint {
  return TemplateBlueprintSchema.parse({ ...SiteStructureSchema.parse(structure), ...SiteDesignSchema.parse(design) });
}

/** 将原蓝图无损拆分为两份独立校验的工作区文件。 */
export function splitBlueprint(blueprint: TemplateBlueprint) {
  const { designTokens, blockVariants, blockOverrides, chromeOverrides, ...structure } =
    TemplateBlueprintSchema.parse(blueprint);
  return {
    structure: SiteStructureSchema.parse(structure),
    design: SiteDesignSchema.parse({
      designTokens,
      ...(blockVariants ? { blockVariants } : {}),
      ...(blockOverrides ? { blockOverrides } : {}),
      ...(chromeOverrides ? { chromeOverrides } : {}),
    }),
  };
}

const KNOWN_BLOCK_LOCALES = new Set([
  "en", "zh", "vi", "de", "fr", "es", "ja", "ko", "ru", "ar",
  "pt", "it", "nl", "pl", "tr", "th", "ms", "hi", "sv", "da",
  "fi", "nb", "cs", "hu", "ro", "el", "he", "uk", "bg", "sk",
  "hr", "sl", "sr", "fa", "bn", "ta", "tl", "id",
]);

const UNAMBIGUOUS_FALLBACK_LOCALES = new Set([
  "en", "zh", "vi", "de", "fr", "es", "ja", "ko", "ru", "ar",
  "pt", "nl", "pl", "tr", "th", "sv", "da", "fi", "cs", "hu",
  "ro", "el", "he", "uk", "bg", "sk", "hr", "sl", "sr", "fa",
]);

const FIXED_PAGE_PREFIXES = [
  "category-index",
  "product-detail",
  "industry-feature",
  "article-detail",
  "articles",
  "home",
  "about",
  "contact",
  "faq",
] as const;

const KNOWN_BLOCK_TAIL_RE =
  /^(?:hero|brands|categories|products|showcase|comparison|spectable|factory|highlights|process|cases|resources|testimonials|topics|certifications|faq|rfq|bento|split|accordion|article-list|article-detail|story-[a-z0-9-]+|slide-[a-z0-9-]+|custom-[a-z0-9-]+)$/;

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripLocaleFromBlockSegment(segment: string, locale?: string): string {
  const trimmed = segment.trim();
  if (
    !trimmed ||
    trimmed.startsWith("chrome:") ||
    trimmed.startsWith("slots.") ||
    trimmed === "slides" ||
    trimmed === "items"
  ) {
    return trimmed;
  }

  if (locale) {
    const normalizedLocale = locale.trim();
    if (normalizedLocale) {
      const escaped = escapeRegExp(normalizedLocale);
      for (const prefix of FIXED_PAGE_PREFIXES) {
        const prefixed = new RegExp(`^(${prefix})-${escaped}(?=-|$)`);
        if (prefixed.test(trimmed)) {
          return trimmed.replace(prefixed, "$1");
        }
      }
      const middleMatches = [...trimmed.matchAll(new RegExp(`-${escaped}(?=-)`, "g"))];
      if (middleMatches.length > 0) {
        const last = middleMatches[middleMatches.length - 1];
        const idx = last.index ?? -1;
        if (idx > 0) {
          return trimmed.slice(0, idx) + trimmed.slice(idx + normalizedLocale.length + 1);
        }
      }
      const suffixRe = new RegExp(`-${escaped}$`);
      if (suffixRe.test(trimmed)) {
        return trimmed.replace(suffixRe, "");
      }
      return trimmed;
    }
  }

  for (const prefix of FIXED_PAGE_PREFIXES) {
    const match = trimmed.match(new RegExp(`^(${prefix})-([a-z]{2}(?:-[A-Z]{2})?)(?=-|$)`));
    if (match) {
      const candidate = match[2];
      if (candidate.includes("-") || KNOWN_BLOCK_LOCALES.has(candidate)) {
        return match[1] + trimmed.slice(match[0].length);
      }
    }
  }

  const tokenMatches = [...trimmed.matchAll(/-([a-z]{2}(?:-[A-Z]{2})?)(?=-)/g)];
  for (let i = tokenMatches.length - 1; i >= 0; i -= 1) {
    const match = tokenMatches[i];
    const candidate = match[1];
    const idx = match.index ?? -1;
    if (idx <= 0) continue;
    const tail = trimmed.slice(idx + candidate.length + 2);
    if (
      (candidate.includes("-") || KNOWN_BLOCK_LOCALES.has(candidate)) &&
      KNOWN_BLOCK_TAIL_RE.test(tail)
    ) {
      return trimmed.slice(0, idx) + trimmed.slice(idx + candidate.length + 1);
    }
  }

  for (let i = tokenMatches.length - 1; i >= 0; i -= 1) {
    const match = tokenMatches[i];
    const candidate = match[1];
    const idx = match.index ?? -1;
    if (idx > 0 && (candidate.includes("-") || UNAMBIGUOUS_FALLBACK_LOCALES.has(candidate))) {
      return trimmed.slice(0, idx) + trimmed.slice(idx + candidate.length + 1);
    }
  }

  return trimmed;
}

/** 确定性剥离区块 ID 或嵌套槽位路径中的语种段，生成跨语种无碰撞 canonicalKey。 */
export function deriveCanonicalBlockKey(blockId: string, locale?: string): string {
  const trimmed = blockId.trim();
  if (!trimmed || trimmed.startsWith("chrome:")) {
    return trimmed;
  }
  if (!trimmed.includes("/")) {
    return stripLocaleFromBlockSegment(trimmed, locale);
  }
  return trimmed
    .split("/")
    .map((segment) => stripLocaleFromBlockSegment(segment, locale))
    .join("/");
}

/** 确定性剥离 Hero 轮播单帧 ID 中的页面与语种前缀，生成语种无关稳定 slideKey。 */
export function deriveCanonicalSlideKey(slideId: string, locale?: string): string {
  const canonical = deriveCanonicalBlockKey(slideId, locale);
  const slideMatch = canonical.match(/^(?:home|about|contact|faq|prod-[a-z0-9-]+|cat-[a-z0-9-]+|industry-[a-z0-9-]+)-(slide-[a-z0-9-]+)$/);
  return slideMatch ? slideMatch[1] : canonical;
}

/**
 * 3. 编译后多租户站点清单 (Compiled Tenant Site Manifest)
 */
export const CompiledBlockLeafSchema = z.object({
  blockId: z.string(),
  canonicalKey: z.string().min(1).max(160).optional(),
  blockType: z.string(),
  props: z.record(z.string(), z.unknown()),
  sourceFactRefs: z.array(z.string()),
  presentation: BlockPresentationSchema.optional(),
  localStyle: BlockLocalStyleSchema.optional(),
});
export type CompiledBlockLeaf = z.infer<typeof CompiledBlockLeafSchema>;

/** 编译后页面区块：支持最多 2 层受控容器槽位（slots）嵌套。 */
export const CompiledBlockSchema = CompiledBlockLeafSchema.extend({
  slots: z.record(z.string(), z.array(CompiledBlockLeafSchema)).optional(),
});

export const CompiledPageSchema = z.object({
  forgedSections: z.array(ForgedSectionSchema).max(8).optional(),
  route: z.string(), // e.g. "/en", "/en/products/4-station-cnc-polisher-ap400"
  locale: z.string(),
  pageType: PageTypeEnum,
  title: z.string(),
  description: z.string(),
  canonicalUrl: z.string(),
  alternates: z.record(z.string(), z.string()), // locale or "x-default" -> full URL
  blocks: z.array(CompiledBlockSchema),
  jsonLdGraph: z.array(z.record(z.string(), z.unknown())),
  planDiagnostics: z.array(PagePlanDiagnosticSchema).optional(),
  forbiddenBlocks: z.array(z.string().min(1)).optional(),
  heroHoistDisabled: z.boolean().optional(),
});

export const CompiledTenantSiteSchema = z.object({
  industry: IndustryKindEnum.optional(),
  tenantId: z.string(),
  generatedAt: z.string(),
  domain: z.string(),
  hostnames: z.array(z.string()),
  locales: z.array(z.string()),
  defaultLocale: z.string(),
  brandName: z.record(z.string(), z.string()),
  contact: EnterpriseDossierSchema.shape.contact,
  designTokens: DesignTokensSchema,
  chromeOverrides: ChromeOverridesSchema.optional(),
  navigation: z.record(
    z.string(),
    z.array(z.object({ label: z.string(), href: z.string() }))
  ),
  pages: z.array(CompiledPageSchema),
});

/**
 * 3b. 独立站自主文章与排版契约 (Autonomous Site Articles)
 * 所有正文、要点与问答须绑定站点核验事实或已核验媒体路径，支持多语种独立发布与下线。
 */
const ArticleLocaleCodeSchema = z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/);

/** 独立站文章自主排版模式枚举。 */
export const ArticleLayoutEnum = z.enum([
  "editorial-guide",
  "case-deep-dive",
  "comparison-brief",
  "product-spotlight",
]);
export type ArticleLayout = z.infer<typeof ArticleLayoutEnum>;

/** 独立站文章发布状态枚举。 */
export const ArticleStatusEnum = z.enum(["draft", "published", "archived"]);
export type ArticleStatus = z.infer<typeof ArticleStatusEnum>;

/** 独立站文章选题来源枚举。 */
export const ArticleOriginEnum = z.enum([
  "ai-topic",
  "inquiry",
  "seo-gap",
  "manual",
]);
export type ArticleOrigin = z.infer<typeof ArticleOriginEnum>;

/** 文章正文受控排版模块类型枚举。 */
export const ArticleSectionKindEnum = z.enum([
  "prose",
  "key-takeaways",
  "comparison-table",
  "media-callout",
  "cta-banner",
]);
export type ArticleSectionKind = z.infer<typeof ArticleSectionKindEnum>;

/** 单篇文章内部结构化排版段落契约（严禁自由 HTML 或外链媒体）。 */
export const ArticleSectionSchema = z
  .object({
    id: z.string().min(1).max(60),
    kind: ArticleSectionKindEnum,
    heading: LocalizedDisplayCopySchema,
    body: z.record(ArticleLocaleCodeSchema, z.string().trim().min(1).max(4000)),
    bullets: z
      .record(
        ArticleLocaleCodeSchema,
        z.array(z.string().trim().min(1).max(300)).max(8)
      )
      .optional(),
    tableHeaders: z
      .record(
        ArticleLocaleCodeSchema,
        z.array(z.string().trim().min(1).max(100)).max(6)
      )
      .optional(),
    tableRows: z
      .record(
        ArticleLocaleCodeSchema,
        z.array(z.array(z.string().trim().max(200)).max(6)).max(12)
      )
      .optional(),
    imagePath: VerifiedMediaPathSchema.optional(),
    imageCaption: LocalizedDisplayCopySchema.optional(),
    ctaLabel: LocalizedDisplayCopySchema.optional(),
    ctaHref: SafeInternalHrefSchema.optional(),
  })
  .strict();
export type ArticleSection = z.infer<typeof ArticleSectionSchema>;

/** 文章底部关联的结构化买家 FAQ 条目（须附事实来源锚点）。 */
export const ArticleFaqItemSchema = z
  .object({
    question: LocalizedDisplayCopySchema,
    answer: z.record(ArticleLocaleCodeSchema, z.string().trim().min(1).max(1200)),
    sourceRef: z.string().trim().min(1).max(200),
  })
  .strict();
export type ArticleFaqItem = z.infer<typeof ArticleFaqItemSchema>;

/** 租户独立站多语种自主文章实体契约。 */
export const SiteArticleSchema = z
  .object({
    id: z.string().min(1).max(80),
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120),
    status: ArticleStatusEnum,
    layout: ArticleLayoutEnum,
    category: z.string().trim().min(1).max(60),
    tags: z.array(z.string().trim().min(1).max(40)).max(8),
    locales: z.array(ArticleLocaleCodeSchema).min(1),
    title: LocalizedDisplayCopySchema,
    summary: z.record(ArticleLocaleCodeSchema, z.string().trim().min(1).max(500)),
    seoTitle: LocalizedDisplayCopySchema.optional(),
    seoDescription: z
      .record(ArticleLocaleCodeSchema, z.string().trim().min(1).max(320))
      .optional(),
    coverImage: VerifiedMediaPathSchema.optional(),
    sections: z.array(ArticleSectionSchema).min(1).max(10),
    faqs: z.array(ArticleFaqItemSchema).max(8).optional(),
    relatedProductSlugs: z.array(z.string().min(1).max(120)).max(6),
    sourceRefs: z.array(z.string().trim().min(1).max(200)).max(20),
    origin: ArticleOriginEnum,
    originRef: z.string().trim().max(200).optional(),
    readingMinutes: z.number().int().min(1).max(60),
    authorName: z.string().trim().min(1).max(80),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    publishedAt: z.string().min(1).optional(),
  })
  .strict();
export type SiteArticle = z.infer<typeof SiteArticleSchema>;

/**
 * 4. 6 层 SEO & GEO 联合审计报告契约
 */
export const AuditLayerEnum = z.enum([
  "gatekeeper-indexing",
  "i18n-hreflang",
  "snippability-parsing",
  "eeat-geo-evidence",
  "schema-parity",
  "cwv-performance",
]);

export const AuditFindingSchema = z.object({
  id: z.string(),
  layer: AuditLayerEnum,
  severity: z.enum(["blocker", "warning", "opportunity"]),
  urlOrFile: z.string(),
  message: z.string(),
  evidence: z.string().optional(),
  remediation: z.string(),
  autoFixable: z.boolean().default(false),
});

export const SeoGeoAuditReportSchema = z.object({
  scoringVersion: z.enum(["v1", "v2"]).optional(),
  extractionMode: z.string().optional(),
  workspaceEvidenceSaved: z.boolean().optional(),
  scope: z.enum(["dossier", "manifest", "html"]).optional(),
  checkedLayers: z.array(AuditLayerEnum).optional(),
  tenantId: z.string(),
  target: z.string(),
  auditedAt: z.string(),
  overallScore: z.number().min(0).max(100),
  scores: z.object({
    gatekeeperIndexing: z.number().min(0).max(100),
    i18nHreflang: z.number().min(0).max(100),
    snippabilityParsing: z.number().min(0).max(100),
    eeatGeoEvidence: z.number().min(0).max(100),
    schemaParity: z.number().min(0).max(100),
    cwvPerformance: z.number().min(0).max(100),
  }),
  metrics: z.object({
    pagesAudited: z.number(),
    quantitativeFactsCount: z.number(),
    tablesCount: z.number(),
    faqItemsCount: z.number(),
    jsonLdEntitiesValidated: z.number(),
    promotionalFluffHits: z.number(),
  }),
  confirmedBlockers: z.array(AuditFindingSchema),
  recommendations: z.array(AuditFindingSchema),
});

/**
 * 5. 参考站分析证据：只保留颜色、字体、结构类别等设计线索，供后台核对。
 */
export const ReferenceInsightsSchema = z.object({
  colorEvidence: z
    .array(
      z.object({
        color: z.string(),
        role: z.enum(["primary", "accent", "surface", "text", "other"]),
        score: z.number(),
      })
    )
    .max(12),
  fonts: z.array(z.string()).max(6),
  navKinds: z.array(NavKindEnum),
  sectionOutline: z
    .array(
      z.object({
        pattern: SectionPatternEnum,
        blockType: z.string().nullable(),
      })
    )
    .max(30),
  stylesheets: z.object({ inline: z.number().int(), external: z.number().int() }),
  /** 每个设计参数的取值依据，例如 theme-color、css-frequency、default。 */
  tokenSources: z.record(z.string(), z.string()),
});

export type MaterialSource = z.infer<typeof MaterialSourceSchema>;
export type MaterialsDraft = z.infer<typeof MaterialsDraftSchema>;
export type QuantitativeSpec = z.infer<typeof QuantitativeSpecSchema>;
export type ProductAttribute = z.infer<typeof ProductAttributeSchema>;
export type PartnerBrand = z.infer<typeof PartnerBrandSchema>;
export type ProcessStep = z.infer<typeof ProcessStepSchema>;
export type CaseStudy = z.infer<typeof CaseStudySchema>;
export type ResourceDownload = z.infer<typeof ResourceDownloadSchema>;
export type Testimonial = z.infer<typeof TestimonialSchema>;
export type MediaStory = z.infer<typeof MediaStorySchema>;
export type IndustryKind = z.infer<typeof IndustryKindEnum>;
export type MediaAsset = z.infer<typeof MediaAssetSchema>;
export type DesignTokens = z.infer<typeof DesignTokensSchema>;
export type SectionPattern = z.infer<typeof SectionPatternEnum>;
export type NavKind = z.infer<typeof NavKindEnum>;
export type ReferenceInsights = z.infer<typeof ReferenceInsightsSchema>;
export type ProductEntity = z.infer<typeof ProductEntitySchema>;
export type EnterpriseDossier = z.infer<typeof EnterpriseDossierSchema>;
export type TemplateBlueprint = z.infer<typeof TemplateBlueprintSchema>;
export type CompiledBlock = z.infer<typeof CompiledBlockSchema>;
export type CompiledPage = z.infer<typeof CompiledPageSchema>;
export type CompiledTenantSite = z.infer<typeof CompiledTenantSiteSchema>;
export type AuditFinding = z.infer<typeof AuditFindingSchema>;
export type SeoGeoAuditReport = z.infer<typeof SeoGeoAuditReportSchema>;

export * from "./admin";
export * from "./finding-codes";
export * from "./intake";
