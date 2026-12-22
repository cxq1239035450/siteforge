import { z } from "zod";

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

export const IndustryKindEnum = z.enum([
  "industrial",
  "apparel",
  "components",
  "general",
]);

export const FaqItemSchema = z.object({
  question: z.record(z.string(), z.string()),
  answer: z.record(z.string(), z.string()),
  verifiedSource: z.string().optional(),
});

export const MediaAssetSchema = z.object({
  verifiedSource: z.string().optional(),
  path: z.string(),
  alt: z.record(z.string(), z.string()),
  width: z.number().int().positive().default(1200),
  height: z.number().int().positive().default(800),
  isHero: z.boolean().default(false),
});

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
  brandName: z.record(z.string(), z.string()),
  legalName: z.string(),
  foundedYear: z.number().int().optional(),
  locales: z.array(z.string()).min(1),
  defaultLocale: z.string(),
  domain: z.string().url(),
  customHostnames: z.array(z.string()).default([]),
  heroMedia: MediaAssetSchema.optional(),
  factoryMedia: z.array(MediaAssetSchema).optional(),
  partnerBrands: z.array(PartnerBrandSchema).optional(),
  processSteps: z.array(ProcessStepSchema).optional(),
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
  brandName: z.record(z.string(), z.string()).default({}),
  legalName: z.string().default(""),
  foundedYear: z.number().int().optional(),
  heroMedia: MediaAssetSchema.optional(),
  factoryMedia: z.array(MediaAssetSchema).default([]),
  partnerBrands: z.array(PartnerBrandSchema).default([]),
  processSteps: z.array(ProcessStepSchema).default([]),
  valueProposition: EnterpriseDossierSchema.shape.valueProposition,
  companyProfile: EnterpriseDossierSchema.shape.companyProfile,
  contact: z
    .object({
      email: z.string().default(""),
      phone: z.string().default(""),
      whatsapp: z.string().optional(),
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
]);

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

export const DesignTokensSchema = z.object({
  primaryColor: z.string(),
  accentColor: z.string(),
  surfaceColor: z.string().default("#F8FAFC"),
  neutralPalette: z.string().default("slate"),
  headingFont: z.string().default("Geist"),
  bodyFont: z.string().default("Inter"),
  textColor: z.string().default("#0F172A"),
  radius: z.enum(["sharp", "soft", "round"]).default("soft"),
  headerStyle: z.enum(["light", "dark", "brand"]).default("light"),
  heroVariant: z.enum(["split", "centered", "banner"]).default("split"),
  storefrontLayout: z.enum(["standard", "editorial"]).optional(),
  brandImage: z.string().regex(/^\/media\/[a-z0-9_-]+\.(?:webp|png|jpe?g)$/i).optional(),
  cardStyle: z.enum(["bordered", "elevated", "flat"]).default("bordered"),
});

export const TemplateBlueprintSchema = z.object({
  templateId: z.string(),
  sourceUrl: z.string().url().optional(),
  stack: z.enum(["nextjs-payload", "astro-static"]).default("nextjs-payload"),
  designTokens: DesignTokensSchema,
  /** 参考站结构线索：只含类别枚举，不含第三方文字。 */
  reference: z
    .object({
      navKinds: z.array(NavKindEnum).default([]),
      sectionPatterns: z.array(SectionPatternEnum).default([]),
    })
    .optional(),
  pageLayouts: z.array(
    z.object({
      pageType: PageTypeEnum,
      routePattern: z.string(),
      sections: z.array(z.string()),
      requiredSchemas: z.array(SchemaTypeEnum),
    })
  ),
});

/**
 * 3. 编译后多租户站点清单 (Compiled Tenant Site Manifest)
 */
export const CompiledBlockSchema = z.object({
  blockId: z.string(),
  blockType: z.string(),
  props: z.record(z.string(), z.unknown()),
  sourceFactRefs: z.array(z.string()),
});

export const CompiledPageSchema = z.object({
  route: z.string(), // e.g. "/en", "/en/products/4-station-cnc-polisher-ap400"
  locale: z.string(),
  pageType: PageTypeEnum,
  title: z.string(),
  description: z.string(),
  canonicalUrl: z.string(),
  alternates: z.record(z.string(), z.string()), // locale or "x-default" -> full URL
  blocks: z.array(CompiledBlockSchema),
  jsonLdGraph: z.array(z.record(z.string(), z.unknown())),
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
  navigation: z.record(
    z.string(),
    z.array(z.object({ label: z.string(), href: z.string() }))
  ),
  pages: z.array(CompiledPageSchema),
});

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
