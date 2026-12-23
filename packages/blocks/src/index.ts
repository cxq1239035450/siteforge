import { z } from "zod";

/**
 * @siteforge/blocks
 * 强类型 JSON 驱动可视化区块协议（融合 Payload Layout Builder 与 Puck JSON Schema）
 * - 常规建站 (90%)：直接将 EnterpriseDossier 编译为强校验 Block JSON 实例树
 * - 沙箱锻造 (10%)：仅对参考站中未命中的新颖区块生成新 Block 定义并注册入库
 */

export const BlockMediaImageSchema = z.object({
  src: z.string(),
  alt: z.string(),
  width: z.number(),
  height: z.number(),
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
  galleryImages: z.array(BlockMediaImageSchema).optional(),
  spotlightTitle: z.string().optional(),
  highlights: z.array(z.string()).optional(),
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

export const CORE_LAYOUT_BLOCK_NAMES = [
  "HeroMetricsBlock",
  "FeatureHighlightsBlock",
  "CategoryMatrixBlock",
  "ProductSpecTableBlock",
  "FactoryProofGalleryBlock",
  "ComparisonMatrixBlock",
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
} as const;

export type CoreBlockType = (typeof CORE_LAYOUT_BLOCK_NAMES)[number];
export type RegisteredBlockType = keyof typeof BLOCK_REGISTRY_SCHEMAS;

export const REGISTERED_CORE_BLOCKS: CoreBlockType[] = [
  ...CORE_LAYOUT_BLOCK_NAMES,
];

/** 核心高频区块支持的视觉变体白名单，供规划器、主题编译与校验器共用。 */
export const BLOCK_VARIANT_CATALOG: Record<string, readonly string[]> = {
  HeroMetricsBlock: [
    "split",
    "centered",
    "banner",
    "editorial-fullbleed",
    "bento-showcase",
    "industrial-spec",
  ],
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
};

export const BlockPresentationSchema = z.object({
  variant: z.string().trim().min(1).max(40).optional(),
  tone: z.enum(["default", "tinted", "dark", "brand"]).optional(),
  columns: z.enum(["2", "3", "4"]).optional(),
  mediaRatio: z.enum(["auto", "16:9", "4:3", "1:1", "3:4"]).optional(),
});

export const BlockInstanceSchema = z.object({
  blockId: z.string(),
  blockType: z.string(),
  props: z.record(z.string(), z.unknown()),
  sourceFactRefs: z.array(z.string()),
  presentation: BlockPresentationSchema.optional(),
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
  if (
    instance.presentation?.variant &&
    allowedVariants &&
    !allowedVariants.includes(instance.presentation.variant)
  ) {
    return {
      valid: false,
      errors: [
        `[${instance.blockType}] presentation.variant: 不支持的变体 "${instance.presentation.variant}"`,
      ],
    };
  }
  return { valid: true, errors: [] };
}
