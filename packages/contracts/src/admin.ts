import { z } from "zod";
import type {
  ProductEntity,
  SeoGeoAuditReport,
  TemplateBlueprint,
} from "./index";

/** 站点工作台和未来自动化客户端共用的只读交接格式。 */
export const WorkspaceSnapshotSchema = z.object({
  schema_version: z.literal(1),
  tenant_id: z.string(),
  revision: z.string().length(64),
  checked_at: z.string().datetime(),
  maintenance_at: z.string().datetime().nullable(),
  checks: z.array(z.object({
    id: z.string(),
    area: z.enum(["build", "seo-geo", "maintain"]),
    status: z.enum(["ok", "review", "blocked", "unchecked"]),
    title: z.string(),
    evidence: z.string(),
    next: z.enum(["products", "sites", "seo-geo", "maintain", "inquiries"]),
  })),
  automation: z.object({
    mastra: z.enum(["not_connected", "configured"]),
    bot: z.enum(["not_connected", "configured"]),
    engine: z.string().optional(),
    shared_bot: z.boolean().optional(),
    crawler: z.object({ provider: z.string(), configured: z.boolean() }).optional(),
    access: z.literal("read_only"),
  }),
});

export type WorkspaceSnapshot = z.infer<typeof WorkspaceSnapshotSchema>;

/** 联合复核只允许选择服务端已有的检查组，不能提交自由提示词或任意文件。 */
export const ReviewRequestSchema = z.object({
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  area: z.enum(["all", "build", "seo-geo", "maintain"]),
  mode: z.enum(["mastra", "bot", "joint"]),
}).strict();
export type ReviewRequest = z.infer<typeof ReviewRequestSchema>;

const AdviceSchema = z.object({
  checkId: z.string().max(64),
  action: z.string().trim().min(1).max(280),
}).strict();
export const ReviewOutputSchema = z.object({
  reviewToken: z.string().length(16),
  summary: z.string().trim().min(1).max(420),
  suggestions: z.array(AdviceSchema).max(7),
}).strict();
export const ReviewerOutputSchema = ReviewOutputSchema.extend({
  verdict: z.enum(["consistent", "revise", "insufficient"]),
});
const ResultSchema = ReviewOutputSchema.omit({reviewToken:true}).extend({
  verdict: ReviewerOutputSchema.shape.verdict.optional(),
  runId: z.string().min(1).max(200),
});
export const ReviewRunSchema = ReviewRequestSchema.extend({
  id: z.string().uuid(),
  reviewer_version: z.string().length(64),
  tenant_id: z.string(),
  started_at: z.string().datetime(),
  updated_at: z.string().datetime(),
  state: z.enum(["queued","planning","reviewing","complete","failed","cancelled","stale"]),
  evidence: WorkspaceSnapshotSchema.shape.checks.optional(),
  plan: ResultSchema.optional(),
  review: ResultSchema.optional(),
  error: z.string().optional(),
});
export type ReviewRun = z.infer<typeof ReviewRunSchema>;
export interface ReviewWorkspace {
  snapshot: WorkspaceSnapshot;
  latest: ReviewRun | null;
}

/** 任务中心共享契约。成本只表达按租户配置单价计算的估值。 */
const UnitPrice = z.number().finite().min(0).max(1_000_000);
const TaskPrices = z.object({ crawl: UnitPrice, mastra: UnitPrice, bot: UnitPrice }).strict();
export const TaskActionSchema = z.union([
  z.object({ action: z.enum(["cancel", "retry"]), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("probe") }).strict(),
  z.object({ action: z.literal("configure"), limit: z.number().int().min(0).max(1_000_000), prices: TaskPrices }).strict(),
]);
export type TaskAction = z.infer<typeof TaskActionSchema>;
export interface TaskEvent { at: string; actor: string; message: string }
export interface TaskItem {
  id: string;
  tenant: string;
  kind: "review" | "crawl";
  state: "queued" | "running" | "complete" | "failed" | "cancelled" | "stale";
  stage: string;
  actor: string;
  created_at: string;
  updated_at: string;
  attempts: number;
  revision: string;
  error?: string;
  run?: ReviewRun;
  events: TaskEvent[];
  units: number;
  cost: number;
  provider_id?: string;
}
export interface TaskUsage {
  limit: number;
  used: number;
  cost: number;
  day: string;
  prices: z.infer<typeof TaskPrices>;
}
export interface ServiceProbe {
  name: string;
  status: "ok" | "error" | "unchecked";
  detail: string;
  checked_at: string | null;
}
export interface TaskCenter {
  enabled: boolean;
  tasks: TaskItem[];
  usage: TaskUsage | null;
  services: ServiceProbe[];
  config_events: TaskEvent[];
}

export type AccountRole = "admin" | "tenant";

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export const LoginParamsSchema = z.object({
  username: z.string().min(2),
  password: z.string().min(6),
});

export type LoginParams = z.infer<typeof LoginParamsSchema>;

export interface SessionProfile {
  id: number;
  username: string;
  display_name: string;
  role: AccountRole;
  assigned_sites: string[];
}

export interface LoginResult {
  access_token: string;
  profile: SessionProfile;
}

export interface TenantSiteItem {
  slug: string;
  name: string;
  legal_name: string;
  domain: string;
  preview_url: string;
  locales: string[];
  default_locale: string;
  status: "online" | "draft" | "compiled";
  delivery_mode: "fleet-hosted" | "ejected-ready" | "exported" | "dual-ready";
  workspace_dir?: string;
  customized_files_count?: number;
  pages_count: number;
  products_count: number;
  inquiries_count: number;
  geo_score: number;
  updated_at: string;
}

export interface WorkspaceSyncResult {
  output_dir: string;
  dossier_dir: string;
  files_count: number;
  updated_files: string[];
  skipped_customized_files: string[];
}

export const CreateSiteFromDossierInputSchema = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9-]+$/, "站点标识仅允许小写字母、数字和连字符"),
  brand_en: z.string().min(2),
  brand_zh: z.string().min(2),
  legal_name: z.string().min(2),
  domain: z.string().url(),
  locales: z.array(z.string()).min(1),
  default_locale: z.string().min(2),
  contact_email: z.string().email(),
  contact_phone: z.string().min(5),
  address_en: z.string().min(4),
  address_zh: z.string().min(4),
  certifications: z.array(z.string().trim().min(1)).default([]),
  reference_url: z.string().url().optional().or(z.literal("")),
  initial_product_name_en: z.string().min(2),
  initial_product_name_zh: z.string().min(2),
  initial_product_sku: z.string().min(2),
  initial_specs_markdown: z.string().min(5),
});

export type CreateSiteFromDossierInput = z.infer<
  typeof CreateSiteFromDossierInputSchema
>;

export interface AdminDashboardSummary {
  sites_total: number;
  pages_total: number;
  products_total: number;
  inquiries_total: number;
  average_geo_score: number;
  pending_faq_drafts: number;
  sites: TenantSiteItem[];
}

export interface TenantAccountItem {
  id: number;
  username: string;
  display_name: string;
  role: AccountRole;
  assigned_sites: string[];
  created_at: string;
}

export const CreateTenantAccountInputSchema = z.object({
  username: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{3,32}$/, "账号需为 3-32 位字母、数字、下划线或连字符"),
  display_name: z.string().min(2),
  password: z.string().min(8, "密码长度至少 8 位"),
  assigned_sites: z.array(z.string()).default([]),
});

export type CreateTenantAccountInput = z.infer<
  typeof CreateTenantAccountInputSchema
>;

export const UpdateTenantAccountSitesInputSchema = z.object({
  assigned_sites: z.array(z.string()),
});

export type UpdateTenantAccountSitesInput = z.infer<
  typeof UpdateTenantAccountSitesInputSchema
>;

export interface SiteInquiryItem {
  id: string;
  tenant_id: string;
  locale: string;
  full_name: string;
  email: string;
  phone: string;
  requirements: string;
  received_at: string;
}

export interface SiteInquiryCollection {
  list: SiteInquiryItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface FaqDraftProposalItem {
  id: string;
  productSlug: string;
  status: "draft_pending_review" | "approved";
  groundedSourceRefs: string[];
  proposedFaq: {
    question: Record<string, string>;
    answer: Record<string, string>;
  };
}

export interface MaintenanceExecutionSummary {
  tenant_id: string;
  executed_at: string | null;
  locales?: string[];
  snapshot_stale?: boolean;
  scanned_pages: number;
  broken_links: number;
  broken_hreflang_pairs: number;
  geo_score: number;
  blockers_count: number;
  drafted_faq_count: number;
  proposals: FaqDraftProposalItem[];
}

export interface BlueprintClonePreview {
  source_url: string;
  extraction_mode: string;
  collected_at: string;
  blueprint: TemplateBlueprint;
  matched_blocks: string[];
  unmatched_sections: Array<{
    route: string;
    heading: string;
    suggestedBlockName: string;
  }>;
}

export interface SiteProductsPayload {
  site_slug: string;
  locales: string[];
  certifications: string[];
  products: ProductEntity[];
}

export type SiteAuditPayload = SeoGeoAuditReport;

export type MaintenanceCadence = "hourly" | "daily" | "weekly" | "monthly";

export interface MaintenanceTaskSpec {
  id: string;
  name: string;
  engine: string;
  cadence: MaintenanceCadence;
  autoApplyPolicy: "auto-apply-safe" | "draft-pr-review" | "alert-only";
  description: string;
}

export const DEFAULT_MAINTENANCE_PIPELINES: MaintenanceTaskSpec[] = [
  {
    id: "uptime-ssl-form-probe",
    name: "生命线拨测（HTTP / TLS 证书 / 询盘表单投递）",
    engine: "Playwright Synthetic Probe",
    cadence: "hourly",
    autoApplyPolicy: "alert-only",
    description:
      "定时检测各租户域名 HTTP 200、TLS 证书剩余天数、询盘表单与 SMTP 端到端连通性。",
  },
  {
    id: "siteone-deadlink-hreflang-healer",
    name: "全站死链、重定向链与 Hreflang 闭环扫描",
    engine: "SiteOne Crawler (Rust CLI / Built-in Inspector)",
    cadence: "daily",
    autoApplyPolicy: "auto-apply-safe",
    description:
      "并发扫描全站链接图谱，捕获 404 断链与缺失的 hreflang 回链并自动生成 301 重定向补丁。",
  },
  {
    id: "unlighthouse-cwv-regression",
    name: "全站 Core Web Vitals 与性能退化扫描",
    engine: "Unlighthouse (@unlighthouse/cli)",
    cadence: "weekly",
    autoApplyPolicy: "auto-apply-safe",
    description:
      "基于 sitemap.xml 并发扫描整站 LCP / CLS / A11y，拦截后台新上传未压缩大图导致的性能退化。",
  },
  {
    id: "geo-schema-drift-audit",
    name: "6 层 SEO/GEO 服务端直出 HTML 与 JSON-LD 对齐防漂移",
    engine: "@siteforge/seo-geo (6-Layer Auditor)",
    cadence: "weekly",
    autoApplyPolicy: "draft-pr-review",
    description:
      "以无 JS 爬虫视角校验技术参数表可见性、量化指标密度及 JSON-LD 100% 文本一致性。",
  },
  {
    id: "search-ai-prompt-flywheel",
    name: "GSC / Bing / AI 买家问题差距内容飞轮",
    engine: "Search Query Gap + EnterpriseDossier Draft Generator",
    cadence: "monthly",
    autoApplyPolicy: "draft-pr-review",
    description:
      "识别买家高频长尾问题空白，严格基于 EnterpriseDossier 事实库起草补充 FAQ 与选型对比草案存入待审目录。",
  },
];
