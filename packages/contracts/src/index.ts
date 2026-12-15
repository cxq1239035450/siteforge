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

export const FaqItemSchema = z.object({
  question: z.record(z.string(), z.string()),
  answer: z.record(z.string(), z.string()),
  verifiedSource: z.string().optional(),
});

export const MediaAssetSchema = z.object({
  path: z.string(),
  alt: z.record(z.string(), z.string()),
  width: z.number().int().positive().default(1200),
  height: z.number().int().positive().default(800),
  isHero: z.boolean().default(false),
});

export const ProductEntitySchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  sku: z.string().optional(),
  categorySlug: z.string(),
  names: z.record(z.string(), z.string()),
  summaries: z.record(z.string(), z.string()),
  specs: z.array(QuantitativeSpecSchema),
  applications: z.array(z.string()),
  mediaAssets: z.array(MediaAssetSchema),
  faqs: z.array(FaqItemSchema),
});

export const EnterpriseDossierSchema = z.object({
  tenantId: z.string().regex(/^[a-z0-9-]+$/),
  brandName: z.record(z.string(), z.string()),
  legalName: z.string(),
  foundedYear: z.number().int().optional(),
  locales: z.array(z.string()).min(1),
  defaultLocale: z.string(),
  domain: z.string().url(),
  customHostnames: z.array(z.string()).default([]),
  valueProposition: z
    .object({
      headline: z.record(z.string(), z.string()),
      subheadline: z.record(z.string(), z.string()),
    })
    .optional(),
  contact: z.object({
    email: z.string().email(),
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

export const TemplateBlueprintSchema = z.object({
  templateId: z.string(),
  sourceUrl: z.string().url().optional(),
  stack: z.enum(["nextjs-payload", "astro-static"]).default("nextjs-payload"),
  designTokens: z.object({
    primaryColor: z.string(),
    accentColor: z.string(),
    surfaceColor: z.string().default("#F8FAFC"),
    neutralPalette: z.string().default("slate"),
    headingFont: z.string().default("Geist"),
    bodyFont: z.string().default("Inter"),
  }),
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
  tenantId: z.string(),
  generatedAt: z.string(),
  domain: z.string(),
  hostnames: z.array(z.string()),
  locales: z.array(z.string()),
  defaultLocale: z.string(),
  brandName: z.record(z.string(), z.string()),
  contact: EnterpriseDossierSchema.shape.contact,
  designTokens: TemplateBlueprintSchema.shape.designTokens,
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

export type QuantitativeSpec = z.infer<typeof QuantitativeSpecSchema>;
export type ProductEntity = z.infer<typeof ProductEntitySchema>;
export type EnterpriseDossier = z.infer<typeof EnterpriseDossierSchema>;
export type TemplateBlueprint = z.infer<typeof TemplateBlueprintSchema>;
export type CompiledBlock = z.infer<typeof CompiledBlockSchema>;
export type CompiledPage = z.infer<typeof CompiledPageSchema>;
export type CompiledTenantSite = z.infer<typeof CompiledTenantSiteSchema>;
export type AuditFinding = z.infer<typeof AuditFindingSchema>;
export type SeoGeoAuditReport = z.infer<typeof SeoGeoAuditReportSchema>;

export * from "./admin";
