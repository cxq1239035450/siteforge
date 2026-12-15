import { z } from "zod";

/**
 * @siteforge/blocks
 * 强类型 JSON 驱动可视化区块协议（融合 Payload Layout Builder 与 Puck JSON Schema）
 * - 常规建站 (90%)：直接将 EnterpriseDossier 编译为强校验 Block JSON 实例树
 * - 沙箱锻造 (10%)：仅对参考站中未命中的新颖区块生成新 Block 定义并注册入库
 */

export const HeroMetricsBlockPropsSchema = z.object({
  badge: z.string().optional(),
  headline: z.string(),
  subheadline: z.string(),
  primaryCtaLabel: z.string(),
  primaryCtaHref: z.string(),
  secondaryCtaLabel: z.string().optional(),
  secondaryCtaHref: z.string().optional(),
  heroImage: z
    .object({
      src: z.string(),
      alt: z.string(),
      width: z.number(),
      height: z.number(),
    })
    .optional(),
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
  heading: z.string(),
  subheading: z.string().optional(),
  categories: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      description: z.string(),
      productCount: z.number(),
      href: z.string(),
    })
  ),
});

export const ProductSpecTableBlockPropsSchema = z.object({
  heading: z.string(),
  caption: z.string(),
  productName: z.string(),
  sku: z.string().optional(),
  summary: z.string(),
  applications: z.array(z.string()),
  specs: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      value: z.string(),
      unit: z.string().optional(),
      verifiedSource: z.string(),
    })
  ),
});

export const FactoryProofGalleryBlockPropsSchema = z.object({
  heading: z.string(),
  legalName: z.string(),
  foundedYear: z.number().optional(),
  methodology: z.string().optional(),
  certifications: z.array(z.string()),
  clientRegions: z.array(z.string()),
  addresses: z.array(
    z.object({
      label: z.string(),
      countryCode: z.string(),
      fullAddress: z.string(),
    })
  ),
});

export const ComparisonMatrixBlockPropsSchema = z.object({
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
  heading: z.string(),
  subheading: z.string(),
  tenantId: z.string(),
  locale: z.string(),
  contactEmail: z.string(),
  contactPhone: z.string(),
  whatsapp: z.string().optional(),
  submitEndpoint: z.string().default("/api/inquiries"),
});

export const BLOCK_REGISTRY_SCHEMAS = {
  HeroMetricsBlock: HeroMetricsBlockPropsSchema,
  CategoryMatrixBlock: CategoryMatrixBlockPropsSchema,
  ProductSpecTableBlock: ProductSpecTableBlockPropsSchema,
  FactoryProofGalleryBlock: FactoryProofGalleryBlockPropsSchema,
  ComparisonMatrixBlock: ComparisonMatrixBlockPropsSchema,
  BuyerFaqAccordionBlock: BuyerFaqAccordionBlockPropsSchema,
  RfqInquiryFormBlock: RfqInquiryFormBlockPropsSchema,
} as const;

export type CoreBlockType = keyof typeof BLOCK_REGISTRY_SCHEMAS;

export const REGISTERED_CORE_BLOCKS = Object.keys(
  BLOCK_REGISTRY_SCHEMAS
) as CoreBlockType[];

export const BlockInstanceSchema = z.object({
  blockId: z.string(),
  blockType: z.string(),
  props: z.record(z.string(), z.unknown()),
  sourceFactRefs: z.array(z.string()),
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
    BLOCK_REGISTRY_SCHEMAS[instance.blockType as CoreBlockType];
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
  return { valid: true, errors: [] };
}
