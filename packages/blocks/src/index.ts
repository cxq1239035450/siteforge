import { z } from "zod";
import {
  BlockLocalStyleSchema,
  EXPERIMENTAL_HERO_VARIANTS,
  PUBLIC_HERO_VARIANTS,
  type BlockLocalStyle,
} from "@siteforge/contracts";

export { BlockLocalStyleSchema, type BlockLocalStyle };

/**
 * @siteforge/blocks
 * 强类型 JSON 驱动可视化区块协议（融合 Payload Layout Builder 与 Puck JSON Schema）
 * - 常规建站 (90%)：直接将 EnterpriseDossier 编译为强校验 Block JSON 实例树
 * - 沙箱锻造 (10%)：仅对参考站中未命中的新颖区块生成新 Block 定义并注册入库
 */

/** 单一响应式断点或缩略图派生媒体条目协议。 */
export const ResponsiveMediaVariantSchema = z.object({
  src: z.string(),
  width: z.number(),
  height: z.number(),
  format: z.string().optional(),
});
export type ResponsiveMediaVariant = z.infer<typeof ResponsiveMediaVariantSchema>;

/** 区块多视口响应式派生资源集合（桌面、移动端与缩略图）。 */
export const BlockMediaResponsiveSchema = z.object({
  desktop: ResponsiveMediaVariantSchema.optional(),
  mobile: ResponsiveMediaVariantSchema.optional(),
  thumbnail: ResponsiveMediaVariantSchema.optional(),
});
export type BlockMediaResponsive = z.infer<typeof BlockMediaResponsiveSchema>;

export const BlockMediaImageSchema = z.object({
  src: z.string(),
  alt: z.string(),
  width: z.number(),
  height: z.number(),
  mediaRole: z.enum(["cutout", "scene", "diagram", "hero"]).optional(),
  focalPoint: z.string().trim().min(1).max(40).optional(),
  responsive: BlockMediaResponsiveSchema.optional(),
  layoutFallback: z.enum(["fit", "stack"]).optional(),
  isIllustration: z.boolean().optional(),
  caption: z.string().optional(),
});
export type BlockMediaImage = z.infer<typeof BlockMediaImageSchema>;

/** Hero 首屏轮播单帧 Banner 协议（支持语种无关稳定 slideKey）。 */
export const HeroCarouselSlideSchema = z.object({
  id: z.string(),
  slideKey: z.string().min(1).max(80).optional(),
  eyebrow: z.string().optional(),
  headline: z.string(),
  subheadline: z.string().optional(),
  ctaLabel: z.string(),
  ctaHref: z.string(),
  secondaryCtaLabel: z.string().optional(),
  secondaryCtaHref: z.string().optional(),
  image: BlockMediaImageSchema.optional(),
});

export const HeroMetricsBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  badge: z.string().optional(),
  headline: z.string(),
  subheadline: z.string(),
  primaryCtaLabel: z.string(),
  primaryCtaHref: z.string(),
  secondaryCtaLabel: z.string().optional(),
  secondaryCtaHref: z.string().optional(),
  featuredLink: z.object({
    label: z.string(),
    sku: z.string().optional(),
    href: z.string().regex(/^\/[^/]+\/products\/[a-z0-9-]+$/),
  }).optional(),
  collectionLinks: z.array(z.object({
    label: z.string(),
    href: z.string().startsWith("/"),
    count: z.number().int().positive(),
  })).max(4).optional(),
  heroImage: BlockMediaImageSchema.optional(),
  slides: z.array(HeroCarouselSlideSchema).max(6).optional(),
  galleryImages: z.array(BlockMediaImageSchema).optional(),
  spotlightTitle: z.string().optional(),
  highlights: z.array(z.string()).optional(),
  showMetrics: z.boolean().optional(),
  showSpotlight: z.boolean().optional(),
  carouselMode: z.enum(["auto", "on", "off"]).optional(),
  carouselIntervalMs: z.number().int().min(4000).max(12000).optional(),
  metrics: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      unit: z.string().optional(),
      verifiedSource: z.string(),
    })
  ),
});

export const CategoryMatrixBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  subheading: z.string().optional(),
  unitLabel: z.string().optional(),
  categories: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      description: z.string(),
      productCount: z.number(),
      href: z.string(),
      coverImage: BlockMediaImageSchema.optional(),
      sampleTags: z.array(z.string()).optional(),
    })
  ),
});

export const ProductShowcaseGridBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  subheading: z.string().optional(),
  ctaLabel: z.string().optional(),
  filterPlaceholder: z.string().optional(),
  siblingCategories: z
    .array(
      z.object({
        name: z.string(),
        href: z.string(),
        count: z.number().int().nonnegative(),
        active: z.boolean().optional(),
      })
    )
    .optional(),
  products: z.array(
    z.object({
      slug: z.string(),
      sku: z.string().optional(),
      categoryName: z.string().optional(),
      name: z.string(),
      summary: z.string(),
      href: z.string(),
      image: BlockMediaImageSchema.optional(),
      tags: z.array(z.string()).default([]),
      keyFacts: z
        .array(
          z.object({
            label: z.string(),
            value: z.string(),
          })
        )
        .default([]),
      specs: z
        .array(
          z.object({
            key: z.string().optional(),
            label: z.string(),
            value: z.string(),
            unit: z.string().optional(),
          })
        )
        .optional(),
      attributes: z
        .array(
          z.object({
            key: z.string().optional(),
            label: z.string(),
            value: z.string(),
          })
        )
        .optional(),
      certifications: z.array(z.string()).optional(),
    })
  ),
});

export const BrandLogoWallBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  subheading: z.string().optional(),
  brands: z.array(
    z.object({
      name: z.string(),
      verifiedSource: z.string().optional(),
    })
  ),
  certifications: z.array(z.string()).default([]),
  regions: z.array(z.string()).default([]),
});

export const ProcessTimelineBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  subheading: z.string().optional(),
  steps: z
    .array(
      z.object({
        stepNumber: z.string(),
        title: z.string(),
        description: z.string(),
        verifiedSource: z.string(),
      })
    )
    .min(1),
});

export const ProductSpecTableBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  caption: z.string(),
  productName: z.string(),
  sku: z.string().optional(),
  summary: z.string(),
  applications: z.array(z.string()),
  gallery: z.array(BlockMediaImageSchema).optional(),
  specs: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      value: z.string(),
      unit: z.string().optional(),
      verifiedSource: z.string(),
    })
  ),
  attributes: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        value: z.string(),
        verifiedSource: z.string(),
      })
    )
    .optional(),
  columnLabels: z
    .object({
      parameter: z.string(),
      value: z.string(),
      source: z.string(),
    })
    .optional(),
  relatedProducts: z
    .array(
      z.object({
        slug: z.string(),
        sku: z.string().optional(),
        name: z.string(),
        summary: z.string(),
        href: z.string(),
        image: BlockMediaImageSchema.optional(),
        keyFacts: z
          .array(
            z.object({
              label: z.string(),
              value: z.string(),
            })
          )
          .optional(),
      })
    )
    .optional(),
  /** 资料尚未提供参数时显示的「待补充」提示。 */
  pendingLabel: z.string().optional(),
});

export const FactoryProofGalleryBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  legalName: z.string(),
  foundedYear: z.number().optional(),
  methodology: z.string().optional(),
  certifications: z.array(z.string()),
  clientRegions: z.array(z.string()),
  regionHeading: z.string().optional(),
  gallery: z.array(BlockMediaImageSchema).optional(),
  metrics: z
    .array(
      z.object({
        label: z.string(),
        value: z.string(),
        unit: z.string().optional(),
        verifiedSource: z.string(),
      })
    )
    .optional(),
  addresses: z.array(
    z.object({
      label: z.string(),
      countryCode: z.string(),
      fullAddress: z.string(),
    })
  ),
  /** 公司全称或地址缺失时显示的「待补充」提示。 */
  pendingLabel: z.string().optional(),
});

export const ComparisonMatrixBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  caption: z.string(),
  specColumns: z.array(z.object({ key: z.string(), label: z.string() })),
  rows: z.array(
    z.object({
      productName: z.string(),
      sku: z.string(),
      href: z.string(),
      values: z.record(z.string(), z.string()),
    })
  ),
});

export const BuyerFaqAccordionBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  groupName: z.string().default("buyer-faq"),
  items: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      answer: z.string(),
    })
  ),
});

export const RfqInquiryFormBlockPropsSchema = z.object({
  product: z.object({
    productName: z.string(),
    sku: z.string(),
    specifications: z.string(),
    sourcePage: z.string(),
  }).optional(),
  eyebrow: z.string().optional(),
  heading: z.string(),
  subheading: z.string(),
  tenantId: z.string(),
  locale: z.string(),
  contactEmail: z.string(),
  contactPhone: z.string(),
  whatsapp: z.string().optional(),
  emailLabel: z.string().optional(),
  phoneLabel: z.string().optional(),
  checklistTitle: z.string().optional(),
  checklistItems: z.array(z.string()).optional(),
  formLabels: z
    .object({
      requirementsLabel: z.string().optional(),
      requirementsHint: z.string().optional(),
      submitLabel: z.string().optional(),
    })
    .optional(),
  submitEndpoint: z.string().default("/api/inquiries"),
  /** 邮箱或电话缺失时显示的「待补充」提示。 */
  pendingLabel: z.string().optional(),
});

export const FeatureHighlightsBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  intro: z.string().optional(),
  items: z
    .array(
      z.object({
        title: z.string(),
        description: z.string(),
        verifiedSource: z.string(),
        icon: z.string().optional(),
        badge: z.string().optional(),
      })
    )
    .min(1),
});

/** 行业专题索引：按应用场景或面料等维度归集在册产品，每项都链接到产品详情页。 */
export const TopicIndexBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  intro: z.string().optional(),
  countLabel: z.string().optional(),
  items: z
    .array(
      z.object({
        name: z.string(),
        note: z.string().optional(),
        productCount: z.number().int().positive(),
        products: z.array(z.object({ name: z.string(), href: z.string().startsWith("/") })).min(1).max(6),
        verifiedSource: z.string().optional(),
      })
    )
    .min(1),
});

/** 行业工程案例展示区块：只渲染带 verifiedSource 的真实客户项目与量化结果。 */
export const CaseStudiesBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  subheading: z.string().optional(),
  items: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        industry: z.string(),
        summary: z.string(),
        outcome: z.string(),
        metrics: z.array(z.object({ label: z.string(), value: z.string() })).optional(),
        image: BlockMediaImageSchema.optional(),
        href: z.string().optional(),
        verifiedSource: z.string(),
      })
    )
    .min(1),
});

/** 技术型录、CAD 图纸与资质证书下载中心区块。 */
export const ResourceDownloadsBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  subheading: z.string().optional(),
  downloadLabel: z.string().optional(),
  items: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        category: z.enum(["catalog", "datasheet", "cad", "certificate", "manual"]),
        format: z.string(),
        sizeLabel: z.string().optional(),
        href: z.string(),
        description: z.string().optional(),
        verifiedSource: z.string(),
      })
    )
    .min(1),
});

/** 核验客户评价与采购背书区块。 */
export const TestimonialsBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  subheading: z.string().optional(),
  items: z
    .array(
      z.object({
        id: z.string(),
        quote: z.string(),
        author: z.string(),
        role: z.string(),
        company: z.string(),
        region: z.string().optional(),
        verifiedSource: z.string(),
      })
    )
    .min(1),
});

/** 图文故事 / 产线叙事展示区块。 */
export const MediaStoryBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  body: z.string(),
  highlights: z.array(z.string()).optional(),
  image: BlockMediaImageSchema.optional(),
  ctaLabel: z.string().optional(),
  ctaHref: z.string().optional(),
  verifiedSource: z.string().optional(),
});

/** 受控双栏槽位容器：支持 50/50、60/40、40/60 与左吸顶分栏，子区块通过 slots.left / slots.right 组合。 */
export const SplitLayoutBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string().optional(),
  subheading: z.string().optional(),
  ratio: z.enum(["50-50", "60-40", "40-60", "sticky-left"]).default("50-50"),
});

/** 受控非对称 Bento 网格容器：支持独立卡片项或通过 slots.cells 组合子区块。 */
export const BentoGridBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  subheading: z.string().optional(),
  items: z
    .array(
      z.object({
        id: z.string(),
        badge: z.string().optional(),
        title: z.string(),
        value: z.string().optional(),
        description: z.string().optional(),
        href: z.string().optional(),
        image: BlockMediaImageSchema.optional(),
        span: z.enum(["normal", "wide", "tall"]).default("normal"),
      })
    )
    .optional(),
});

/** 独立站文章与行业洞察列表区块 Props 契约。 */
export const ArticleListBlockPropsSchema = z.object({
  eyebrow: z.string().optional(),
  heading: z.string(),
  intro: z.string().optional(),
  categories: z.array(z.string()).default([]),
  articles: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      summary: z.string(),
      category: z.string(),
      layout: z.string(),
      coverImage: z.string().optional(),
      readingMinutes: z.number().int().min(1),
      publishedAt: z.string().optional(),
      href: z.string(),
      tags: z.array(z.string()).optional(),
    })
  ),
  ctaLabel: z.string().optional(),
  ctaHref: z.string().optional(),
});
export type ArticleListBlockProps = z.infer<typeof ArticleListBlockPropsSchema>;

/** 独立站单篇文章正文与自主排版区块 Props 契约。 */
export const ArticleDetailBlockPropsSchema = z.object({
  articleId: z.string(),
  slug: z.string(),
  layout: z.enum([
    "editorial-guide",
    "case-deep-dive",
    "comparison-brief",
    "product-spotlight",
  ]),
  category: z.string(),
  title: z.string(),
  summary: z.string(),
  authorName: z.string(),
  readingMinutes: z.number().int().min(1),
  publishedAt: z.string().optional(),
  updatedAt: z.string().optional(),
  tags: z.array(z.string()).default([]),
  coverImage: z.string().optional(),
  backHref: z.string(),
  backLabel: z.string(),
  sections: z.array(
    z.object({
      id: z.string(),
      kind: z.enum([
        "prose",
        "key-takeaways",
        "comparison-table",
        "media-callout",
        "cta-banner",
      ]),
      heading: z.string(),
      body: z.string(),
      bullets: z.array(z.string()).optional(),
      tableHeaders: z.array(z.string()).optional(),
      tableRows: z.array(z.array(z.string())).optional(),
      imagePath: z.string().optional(),
      imageCaption: z.string().optional(),
      ctaLabel: z.string().optional(),
      ctaHref: z.string().optional(),
    })
  ),
  faqs: z
    .array(
      z.object({
        question: z.string(),
        answer: z.string(),
        sourceRef: z.string().optional(),
      })
    )
    .optional(),
  relatedProducts: z
    .array(
      z.object({
        slug: z.string(),
        name: z.string(),
        sku: z.string().default(""),
        summary: z.string(),
        href: z.string(),
        imagePath: z.string().optional(),
      })
    )
    .optional(),
  sourceRefs: z.array(z.string()).optional(),
});
export type ArticleDetailBlockProps = z.infer<typeof ArticleDetailBlockPropsSchema>;

export const CORE_LAYOUT_BLOCK_NAMES = [
  "HeroMetricsBlock",
  "BrandLogoWallBlock",
  "FeatureHighlightsBlock",
  "CategoryMatrixBlock",
  "ProductShowcaseGridBlock",
  "ProductSpecTableBlock",
  "ComparisonMatrixBlock",
  "FactoryProofGalleryBlock",
  "ProcessTimelineBlock",
  "TopicIndexBlock",
  "CaseStudiesBlock",
  "ResourceDownloadsBlock",
  "TestimonialsBlock",
  "MediaStoryBlock",
  "SplitLayoutBlock",
  "BentoGridBlock",
  "ArticleListBlock",
  "ArticleDetailBlock",
  "BuyerFaqAccordionBlock",
  "RfqInquiryFormBlock",
] as const;

export const BLOCK_REGISTRY_SCHEMAS = {
  HeroMetricsBlock: HeroMetricsBlockPropsSchema,
  FeatureHighlightsBlock: FeatureHighlightsBlockPropsSchema,
  CategoryMatrixBlock: CategoryMatrixBlockPropsSchema,
  ProductShowcaseGridBlock: ProductShowcaseGridBlockPropsSchema,
  BrandLogoWallBlock: BrandLogoWallBlockPropsSchema,
  ProcessTimelineBlock: ProcessTimelineBlockPropsSchema,
  ProductSpecTableBlock: ProductSpecTableBlockPropsSchema,
  FactoryProofGalleryBlock: FactoryProofGalleryBlockPropsSchema,
  ComparisonMatrixBlock: ComparisonMatrixBlockPropsSchema,
  BuyerFaqAccordionBlock: BuyerFaqAccordionBlockPropsSchema,
  RfqInquiryFormBlock: RfqInquiryFormBlockPropsSchema,
  TopicIndexBlock: TopicIndexBlockPropsSchema,
  CaseStudiesBlock: CaseStudiesBlockPropsSchema,
  ResourceDownloadsBlock: ResourceDownloadsBlockPropsSchema,
  TestimonialsBlock: TestimonialsBlockPropsSchema,
  MediaStoryBlock: MediaStoryBlockPropsSchema,
  SplitLayoutBlock: SplitLayoutBlockPropsSchema,
  BentoGridBlock: BentoGridBlockPropsSchema,
  ArticleListBlock: ArticleListBlockPropsSchema,
  ArticleDetailBlock: ArticleDetailBlockPropsSchema,
} as const;

export type CoreBlockType = (typeof CORE_LAYOUT_BLOCK_NAMES)[number];
export type RegisteredBlockType = keyof typeof BLOCK_REGISTRY_SCHEMAS;

export const DEFAULT_HOME_TEMPLATE_BLOCKS = [
  "HeroMetricsBlock",
  "BrandLogoWallBlock",
  "FeatureHighlightsBlock",
  "CategoryMatrixBlock",
  "ProductShowcaseGridBlock",
  "ProductSpecTableBlock",
  "ComparisonMatrixBlock",
  "FactoryProofGalleryBlock",
  "ProcessTimelineBlock",
  "TopicIndexBlock",
  "BuyerFaqAccordionBlock",
  "RfqInquiryFormBlock",
] as const;

export const REGISTERED_CORE_BLOCKS: CoreBlockType[] = [
  ...CORE_LAYOUT_BLOCK_NAMES,
];

/** 核心高频区块公开可用视觉变体白名单（零幽灵选项），供规划器、设计台与校验器共用。 */
export const BLOCK_VARIANT_CATALOG: Record<string, readonly string[]> = {
  HeroMetricsBlock: [...PUBLIC_HERO_VARIANTS],
  ProductShowcaseGridBlock: [
    "spec-cards",
    "lookbook-grid",
    "asymmetric-feature",
    "compact-list",
  ],
  FeatureHighlightsBlock: ["cards", "bento-grid", "numbered-editorial"],
  CategoryMatrixBlock: ["cards", "editorial-tiles", "compact-directory"],
  FactoryProofGalleryBlock: ["mosaic", "split-showcase", "editorial-dossier"],
  ProcessTimelineBlock: ["grid", "connected-rail", "vertical-editorial"],
  CaseStudiesBlock: ["cards", "editorial-split", "compact-strip"],
  ResourceDownloadsBlock: ["table", "card-grid"],
  TestimonialsBlock: ["quotes-grid", "featured-quote"],
  MediaStoryBlock: ["split-left", "split-right", "cinema-band"],
  SplitLayoutBlock: ["50-50", "60-40", "40-60", "sticky-left"],
  BentoGridBlock: ["asymmetric", "metrics-first"],
  ArticleListBlock: ["magazine-grid", "editorial-list", "card-rows"],
  ArticleDetailBlock: [
    "editorial-guide",
    "case-deep-dive",
    "comparison-brief",
    "product-spotlight",
  ],
};

/** 尚未落地独立前台 JSX 的实验性变体清单（显式与公开目录隔离，仅用于旧蓝图向后兼容校验）。 */
export const EXPERIMENTAL_BLOCK_VARIANT_CATALOG: Record<string, readonly string[]> = {
  HeroMetricsBlock: [...EXPERIMENTAL_HERO_VARIANTS],
};

/** 区块变体元数据条目，显式标记实验性状态以便治理与审计。 */
export interface BlockVariantCatalogEntry {
  id: string;
  experimental: boolean;
}

/** 全量区块变体元数据表：公开变体标记 `experimental: false`，实验性未实现变体标记 `experimental: true`。 */
export const BLOCK_VARIANT_CATALOG_META: Record<string, readonly BlockVariantCatalogEntry[]> =
  Object.fromEntries(
    Object.entries(BLOCK_VARIANT_CATALOG).map(([blockType, publicIds]) => {
      const experimentalIds = EXPERIMENTAL_BLOCK_VARIANT_CATALOG[blockType] ?? [];
      return [
        blockType,
        [
          ...publicIds.map((id) => ({ id, experimental: false })),
          ...experimentalIds.map((id) => ({ id, experimental: true })),
        ],
      ];
    })
  );

export const BlockPresentationSchema = z.object({
  variant: z.string().trim().min(1).max(40).optional(),
  tone: z.enum(["default", "tinted", "dark", "brand"]).optional(),
  columns: z.enum(["2", "3", "4"]).optional(),
  mediaRatio: z.enum(["auto", "16:9", "4:3", "1:1", "3:4"]).optional(),
});

/** 单层页面区块实例契约（支持跨语种 canonicalKey 与受控局部样式 localStyle）。 */
export const BlockLeafInstanceSchema = z.object({
  blockId: z.string(),
  canonicalKey: z.string().min(1).max(160).optional(),
  blockType: z.string(),
  props: z.record(z.string(), z.unknown()),
  sourceFactRefs: z.array(z.string()),
  presentation: BlockPresentationSchema.optional(),
  localStyle: BlockLocalStyleSchema.optional(),
});

export type BlockLeafInstance = z.infer<typeof BlockLeafInstanceSchema>;

export const BlockInstanceSchema = BlockLeafInstanceSchema.extend({
  slots: z.record(z.string(), z.array(BlockLeafInstanceSchema)).optional(),
});

export type BlockInstance = z.infer<typeof BlockInstanceSchema>;

/**
 * 校验单个区块实例的 Props 是否满足强类型契约
 */
export function validateBlockInstance(instance: BlockInstance): {
  valid: boolean;
  errors: string[];
} {
  const parsed = BlockInstanceSchema.safeParse(instance);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  const schema =
    BLOCK_REGISTRY_SCHEMAS[instance.blockType as RegisteredBlockType];
  if (!schema) {
    return {
      valid: true, // 允许经沙箱锻造的扩展区块通过基础契约，同时可由动态注册器校验
      errors: [],
    };
  }
  const propsCheck = schema.safeParse(instance.props);
  if (!propsCheck.success) {
    return {
      valid: false,
      errors: propsCheck.error.issues.map(
        (i) => `[${instance.blockType}] ${i.path.join(".")}: ${i.message}`
      ),
    };
  }
  const allowedVariants = BLOCK_VARIANT_CATALOG[instance.blockType];
  const experimentalVariants = EXPERIMENTAL_BLOCK_VARIANT_CATALOG[instance.blockType] ?? [];
  if (
    instance.presentation?.variant &&
    allowedVariants &&
    !allowedVariants.includes(instance.presentation.variant) &&
    !experimentalVariants.includes(instance.presentation.variant)
  ) {
    return {
      valid: false,
      errors: [
        `[${instance.blockType}] presentation.variant: 不支持的变体 "${instance.presentation.variant}"`,
      ],
    };
  }
  if (instance.slots) {
    const slotErrors: string[] = [];
    for (const [slotName, children] of Object.entries(instance.slots)) {
      for (const child of children) {
        if (child.blockType === "SplitLayoutBlock" || child.blockType === "BentoGridBlock") {
          slotErrors.push(`[${instance.blockType}] slots.${slotName}: 不允许超过两层的容器嵌套 (${child.blockType})`);
          continue;
        }
        const childRes = validateBlockInstance(child);
        if (!childRes.valid) {
          slotErrors.push(...childRes.errors.map((e) => `[${instance.blockType}.slots.${slotName}] ${e}`));
        }
      }
    }
    if (slotErrors.length > 0) {
      return { valid: false, errors: slotErrors };
    }
  }
  return { valid: true, errors: [] };
}
