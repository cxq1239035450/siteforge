import { z } from "zod";
import type { ForgedLayout } from "./forged-layout";
import {
  ArticleFaqItemSchema,
  ArticleLayoutEnum,
  ArticleOriginEnum,
  ArticleSectionSchema,
  BlockContentOverrideSchema,
  BlockPresentationSchema,
  ChromeOverridesSchema,
  CustomBlockPlacementSchema,
  DensityEnum,
  DesignTokensSchema,
  FooterLayoutEnum,
  HeaderLayoutEnum,
  HeroSlideOverrideSchema,
  IndustryKindEnum,
  IndustryPageKindEnum,
  InnerPageLayoutSchema,
  LocalizedDisplayCopySchema,
  MaterialsDraftSchema,
  PageTypeEnum,
  SafeInternalHrefSchema,
  SiteArticleSchema,
  StorefrontSkeletonEnum,
  SurfaceMoodEnum,
  ThemeOverridesSchema,
  VerifiedMediaPathSchema,
} from "./index";
import type {
  ArticleLayout,
  ArticleOrigin,
  BlockColumns,
  BlockContentOverride,
  BlockLocalStyle,
  BlockMediaRatio,
  BlockPresentation,
  BlockTone,
  ChromeOverrides,
  CustomBlockPlacement,
  Density,
  DesignTokens,
  EnterpriseDossier,
  MaterialsDraft,
  PageType,
  ProductEntity,
  ReferenceInsights,
  SeoGeoAuditReport,
  SiteArticle,
  TemplateBlueprint,
  ThemeOverrides,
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
    next: z.enum(["products", "sites", "seo-geo", "maintain", "inquiries", "profile", "studio"]),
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
  db_warning?: string;
}
/** 智能复核工作台接口返回载荷别名。 */
export type ReviewWorkspaceResponse = ReviewWorkspace;

/** 任务中心共享契约。成本只表达按租户配置单价计算的估值。 */
const UnitPrice = z.number().finite().min(0).max(1_000_000);
const TaskPrices = z.object({ crawl: UnitPrice, mastra: UnitPrice, bot: UnitPrice }).strict();
export const TaskPricesSchema = TaskPrices;
export type TaskUnitPrices = z.infer<typeof TaskPrices>;
export const TaskActionSchema = z.union([
  z.object({ action: z.enum(["cancel", "retry", "pause", "resume"]), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("probe") }).strict(),
  z.object({ action: z.literal("configure"), limit: z.number().int().min(0).max(1_000_000), prices: TaskPrices }).strict(),
]);
export type TaskAction = z.infer<typeof TaskActionSchema>;
export interface TaskEvent { at: string; actor: string; message: string }
/** 任务中心任务类型枚举。 */
export const TaskKindEnum = z.enum(["review", "crawl", "build", "operate"]);
export type TaskKind = z.infer<typeof TaskKindEnum>;
export interface TaskItem {
  id: string;
  tenant: string;
  kind: TaskKind;
  build?: BuildTaskInfo;
  state: "queued" | "running" | "complete" | "failed" | "cancelled" | "stale" | "paused";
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
  prices: TaskUnitPrices;
}
/** 任务中心对外返回的用量摘要：面向非管理员租户时可省略内部单价配置。 */
export interface TaskUsageSummary {
  limit: number;
  used: number;
  cost: number;
  day: string;
  prices?: TaskUnitPrices;
}
export type UsageSummary = TaskUsageSummary;
export interface ServiceProbe {
  name: string;
  status: "ok" | "error" | "unchecked";
  detail: string;
  checked_at: string | null;
}
export interface TaskCenter {
  enabled: boolean;
  tasks: TaskItem[];
  usage: TaskUsageSummary | null;
  services: ServiceProbe[];
  config_events: TaskEvent[];
}
export type TaskCenterResponse = TaskCenter;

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

export interface SiteSkillDimensionSummary {
  dimension: string;
  score: number;
  max_score: 20;
  passes: string[];
  deductions: string[];
}

/** 建站时自动唤起 siteforge-site-designer Skill 精修后的五维 100 分制质量报告摘要。 */
export interface SiteSkillQualitySummary {
  scoring_version?: "v1" | "v2";
  delivery_blockers?: string[];
  deliverable?: boolean;
  skill_id: "siteforge-site-designer";
  skill_checks?: Array<{ skill: string; label: string; checked: number; failed: number; examples: string[] }>;
  total_score: number;
  max_score: 100;
  grade: string;
  applied_preset?: string;
  ai_refined: boolean;
  real_photos_count: number;
  generated_visuals_count: number;
  dimensions: SiteSkillDimensionSummary[];
  advisories: string[];
}

export interface TenantSiteItem {
  forge_candidate?: string;
  forge_provider?: ForgeProvider;
  forge_visual_score?: number;
  slug: string;
  name: string;
  legal_name: string;
  domain: string;
  preview_url: string;
  locales: string[];
  default_locale: string;
  status: "online" | "draft" | "compiled";
  delivery_mode: "fleet-hosted" | "ejected-ready" | "exported" | "dual-ready" | "forge-candidate";
  workspace_dir?: string;
  customized_files_count?: number;
  pages_count: number;
  products_count: number;
  inquiries_count: number;
  geo_score: number;
  updated_at: string;
  /** 建站时资料缺失、网站上暂显示「待补充」的条目说明。 */
  pending_facts?: string[];
  /** 建站 Skill 五维精修质量报告（满分 100 分）。 */
  skill_quality?: SiteSkillQualitySummary;
  /** 最近一次建站总控运行结论，旧站点没有记录时缺省。 */
  build_outcome?: "deliverable" | "blocked";
  candidate_id?: string;
  published?: boolean;
  new_inquiries_count?: number;
  pending_faq_drafts_count?: number;
  seo_blockers_count?: number;
  published_articles_count?: number;
  draft_articles_count?: number;
  inquiry_products_30d?: Array<{ name: string; count: number }>;
  wall_metrics?: OperationsWallMetrics;
  seo_fixable_count?: number;
  pending_ops_proposals_count?: number;
  degraded?: boolean;
  degraded_reason?: string;
}

/** 建站时生成的待补充资料，content 为资料模板格式的 Markdown。 */
export interface SiteSupplementPayload {
  slug: string;
  file_name: string;
  generated_at: string;
  pending_facts: string[];
  content: string;
}

export const WorkspaceOperationSchema = z.object({ action: z.enum(["sync", "export"]).default("export") }).strict();
export type WorkspaceOperation = z.infer<typeof WorkspaceOperationSchema>;
export interface WorkspaceSyncResult {
  output_dir: string;
  dossier_dir: string;
  files_count: number;
  updated_files: string[];
  skipped_customized_files: string[];
  download_url?: string;
}
/** 独立站交付导出接口返回结果别名。 */
export type SiteEjectResult = WorkspaceSyncResult;

/** 删除企业站点及关联注册数据后的响应结果。 */
export interface DeleteSiteResult {
  slug: string;
  deleted: boolean;
  removed_from_accounts: number;
  removed_exports: boolean;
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
  design_brief: z.string().trim().max(600).optional(),
  design_architecture: z.lazy(() => WebDesignArchitectureSchema).optional(),
});

export type CreateSiteFromDossierInput = z.infer<
  typeof CreateSiteFromDossierInputSchema
>;

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const ForgeProviderSchema = z.enum(["codex-cli", "agy-cli"]);
export type ForgeProvider = z.infer<typeof ForgeProviderSchema>;

/** 基于已核对的公司资料草稿与模板站点建站；只缺品牌名称与公司全称时拒绝，其余缺失项生成待补充资料。 */
export const CreateSiteFromMaterialsInputSchema = z.object({
  /** 仅支持 AI Agent 源码定制建站（已移除极速标准模板模式）。 */
  build_track: z.literal("forge").optional(),
  forge_provider: ForgeProviderSchema.optional(),
  slug: CreateSiteFromDossierInputSchema.shape.slug,
  domain: z.string().url(),
  locales: z.array(z.enum(["en", "zh", "vi"])).min(1),
  default_locale: z.enum(["en", "zh", "vi"]),
  reference_url: z.string().url().optional().or(z.literal("")),
  upload_id: z.string().uuid().optional(),
  intake_id: z.string().uuid().optional(),
  // index.ts 通过 export * 引入本文件，延迟读取避免模块循环初始化时取到未定义的 Schema。
  materials: z.lazy(() => MaterialsDraftSchema),
  design_overrides: z
    .object({ primaryColor: HexColor.optional(), accentColor: HexColor.optional() })
    .strict()
    .optional(),
  design_brief: z.string().trim().max(600).optional(),
  design_architecture: z.lazy(() => WebDesignArchitectureSchema).optional(),
});

export type CreateSiteFromMaterialsInput = z.infer<
  typeof CreateSiteFromMaterialsInputSchema
>;

/** 仅接受内置示例或当前已验证候选，绝不接受文件路径和任意历史任务号。 */
export const ForgeVersionRefSchema = z.object({
  slug: CreateSiteFromDossierInputSchema.shape.slug.max(150),
  run_id: z.string().uuid(),
}).strict();
export type ForgeVersionRef = z.infer<typeof ForgeVersionRefSchema>;

export const ForgeInputSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("velaire") }).strict(),
  ForgeVersionRefSchema.extend({ kind: z.literal("candidate") }).strict(),
]);
export type ForgeInputSource = z.infer<typeof ForgeInputSourceSchema>;

export interface ForgePreparedInput {
  input: CreateSiteFromMaterialsInput;
  provider?: ForgeProvider;
  suggested_slugs: Record<ForgeProvider, string>;
  media_count: number;
  expires_at?: string;
}

export const ForgeComparisonRequestSchema = z.object({ left: ForgeVersionRefSchema, right: ForgeVersionRefSchema }).strict();
export type ForgeComparisonRequest = z.infer<typeof ForgeComparisonRequestSchema>;

export interface ForgeComparisonSite extends ForgeVersionRef {
  provider?: ForgeProvider;
  locale: string;
  routes: string[];
  captured_routes: string[];
  visual_score?: number;
  visits?: number;
  submissions?: number;
  duration_ms?: number;
  repair_rounds?: number;
  recovered_calls?: number;
  response_time_checked: boolean;
  unsupported_response_time: boolean;
}

const CapturedPageSchema = ForgeVersionRefSchema.extend({ route: z.string().min(1).max(480) }).strict();
export const ForgeCaptureRequestSchema = z.object({
  left: CapturedPageSchema, right: CapturedPageSchema, device: z.enum(["desktop", "mobile"]),
}).strict();
export type ForgeCaptureRequest = z.infer<typeof ForgeCaptureRequestSchema>;

export interface ForgeCapturePair {
  left: string;
  right: string;
}

export interface ForgeComparison {
  left: ForgeComparisonSite;
  right: ForgeComparisonSite;
  same_dossier: boolean;
  same_media: boolean;
  same_brief: boolean | null;
  same_materials: boolean | null;
}

export interface MaterialFileReport {
  name: string;
  kind: "structured" | "ai-extracted" | "manual";
  status: "parsed" | "empty" | "failed";
  chars: number;
  pages?: number;
  message?: string;
  /** 来自压缩包时的原始位置，形如「资料.zip/产品/手册.pdf」。 */
  origin?: string;
}

/** 压缩包中未解析的文件及原因（格式不支持、超限、加密等）。 */
export interface MaterialSkippedFile {
  path: string;
  reason: string;
}

/** Agentic 摄入 Layer 3 确定性核验门禁摘要（严格可选，向后兼容旧版解析响应）。 */
export interface MaterialIntakeVerificationSummary {
  passed: boolean;
  mode: "agentic" | "deterministic-fallback";
  verified_products: number;
  verified_bindings: number;
  rejected_bindings: number;
  rejected_facts: number;
  dropped_skus: number;
  recovered_skus: number;
  unrecovered_skus: number;
  conflicts: number;
  hygiene_findings: number;
  warnings_count: number;
  disk_hash_verified: boolean;
  report_path?: string;
}

/** 资料上传解析结果：草稿仅暂存，建站时才写入企业工作区。 */
export interface MaterialsParseResult {
  upload_id: string;
  expires_at: string;
  draft: MaterialsDraft;
  files: MaterialFileReport[];
  skipped: MaterialSkippedFile[];
  ai: { configured: boolean; engine: string };
  verification?: MaterialIntakeVerificationSummary;
}

export interface AdminDashboardSummary {
  sites_total: number;
  pages_total: number;
  products_total: number;
  inquiries_total: number;
  average_geo_score: number;
  pending_faq_drafts: number;
  new_inquiries_total?: number;
  pending_faq_drafts_total?: number;
  seo_blockers_total?: number;
  published_articles_total?: number;
  seo_fixable_total?: number;
  pending_ops_proposals_total?: number;
  unpublished_candidates_total?: number;
  degraded_sites?: string[];
  sites: TenantSiteItem[];
}

export interface TenantAccountItem {
  id: number;
  username: string;
  display_name: string;
  role: AccountRole;
  assigned_sites: string[];
  created_at: string;
  /** 账号启停状态（服务端响应始终返回布尔值，兼容旧数据时缺省视为 true）。 */
  is_active?: boolean;
  last_login_at?: string;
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

/** 兼容旧版仅更新站点授权的请求契约别名。 */
export const UpdateAccountSitesRequestSchema = UpdateTenantAccountSitesInputSchema;
export type UpdateAccountSitesRequest = UpdateTenantAccountSitesInput;

/** 管理员更新账号资料、授权站点、启停状态或重置密码的请求契约。 */
export const UpdateAccountRequestSchema = z
  .object({
    display_name: z
      .string()
      .trim()
      .min(2, "显示名称至少 2 个字符")
      .max(60, "显示名称不超过 60 个字符")
      .optional(),
    assigned_sites: z.array(z.string()).optional(),
    is_active: z.boolean().optional(),
    new_password: z
      .string()
      .min(8, "新密码长度至少 8 位")
      .max(128, "新密码长度不超过 128 位")
      .optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.display_name !== undefined ||
      v.assigned_sites !== undefined ||
      v.is_active !== undefined ||
      v.new_password !== undefined,
    "请至少提供一项待更新字段"
  );

export type UpdateAccountRequest = z.infer<typeof UpdateAccountRequestSchema>;

/** 当前登录账号自助修改个人密码的请求契约。 */
export const ChangeOwnPasswordRequestSchema = z
  .object({
    current_password: z.string().min(1, "请输入当前密码").max(128),
    new_password: z
      .string()
      .min(8, "新密码长度至少 8 位")
      .max(128, "新密码长度不超过 128 位"),
  })
  .strict();

export type ChangeOwnPasswordRequest = z.infer<
  typeof ChangeOwnPasswordRequestSchema
>;

/** 询盘 CRM 跟进状态枚举。 */
export const InquiryStatusEnum = z.enum([
  "new",
  "contacted",
  "quoted",
  "won",
  "archived",
  "spam",
]);
export type InquiryStatus = z.infer<typeof InquiryStatusEnum>;

/** 多型号询价篮（BOM）单行产品明细。 */
export interface InquiryLineItem {
  slug?: string;
  sku?: string;
  product_name: string;
  quantity?: string;
  specifications?: string;
  source_page?: string;
}

/** 单条询盘关联的来源产品上下文信息。 */
export interface InquiryProductContext {
  product_name?: string;
  sku?: string;
  specifications?: string;
  source_page?: string;
}

/** 站点询盘按跟进状态分布的汇总计数。 */
export interface InquiryCrmCounts {
  total: number;
  new: number;
  contacted: number;
  quoted: number;
  won: number;
  archived: number;
  spam: number;
}

/** 公开询盘图纸/文档附件核验元数据（仅暴露非公开存储标识与安全属性，绝不包含绝对磁盘路径）。 */
export const InquiryAttachmentMetaSchema = z.object({
  id: z.string().uuid(),
  file_name: z.string().min(1).max(160),
  extension: z.string().regex(/^\.[a-z0-9]{1,10}$/),
  mime_type: z.string().min(1).max(120),
  size_bytes: z.number().int().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  uploaded_at: z.string().datetime().optional(),
});
export type InquiryAttachmentMeta = z.infer<typeof InquiryAttachmentMetaSchema>;

export interface SiteInquiryItem {
  id: string;
  tenant_id: string;
  locale: string;
  full_name: string;
  email: string;
  phone: string;
  requirements: string;
  received_at: string;
  status?: InquiryStatus;
  notes?: string;
  owner?: string;
  updated_at?: string;
  updated_by?: string;
  linked_faq_draft_id?: string;
  product_context?: InquiryProductContext;
  line_items?: InquiryLineItem[];
  attachments?: InquiryAttachmentMeta[];
  request_type?: string;
  quantity?: string;
  ai_source?: string;
}

/** 询盘记录条目兼容别名。 */
export type InquiryRecordItem = SiteInquiryItem;

/** 公开询盘提交共享校验契约（支持 AI 流量来源归因字段 aiSource / ai_source 及可选图纸附件元数据）。 */
export const InquirySubmissionSchema = z.object({
  tenantId: z.string().regex(/^[a-z0-9-]{1,100}$/),
  locale: z.string().min(2).max(16).optional(),
  fullName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().max(80).optional(),
  requirements: z.string().trim().min(10).max(2000),
  requestType: z.string().max(60).optional(),
  quantity: z.string().max(60).optional(),
  aiSource: z.string().trim().max(80).optional(),
  ai_source: z.string().trim().max(80).optional(),
  company_website_fax: z.string().optional(),
  productName: z.string().max(160).optional(),
  sku: z.string().max(80).optional(),
  specifications: z.string().max(400).optional(),
  sourcePage: z.string().max(240).optional(),
  lineItems: z.unknown().optional(),
  attachments: z.array(InquiryAttachmentMetaSchema).max(5).optional(),
});
export type InquirySubmission = z.infer<typeof InquirySubmissionSchema>;

export interface SiteInquiryCollection {
  list: SiteInquiryItem[];
  total: number;
  page: number;
  page_size: number;
  status_counts?: InquiryCrmCounts;
  locales?: string[];
}

/** 站点询盘列表与 CRM 状态汇总载荷别名。 */
export type SiteInquiriesPayload = SiteInquiryCollection;

/** 更新单条询盘跟进状态、备注或负责人的请求契约。 */
export const InquiryUpdateRequestSchema = z
  .object({
    id: z.string().trim().min(1, "缺少询盘标识").max(160),
    status: InquiryStatusEnum.optional(),
    notes: z.string().max(2000, "跟进备注不超过 2000 字").optional(),
    owner: z.string().trim().max(80, "负责人名称不超过 80 字").optional(),
  })
  .strict()
  .refine(
    (v) => v.status !== undefined || v.notes !== undefined || v.owner !== undefined,
    "请至少提供一项待更新字段"
  );

export type InquiryUpdateRequest = z.infer<typeof InquiryUpdateRequestSchema>;

/** 将买家询盘转化为维护飞轮待审 FAQ 草案的请求契约。 */
export const InquiryToFaqRequestSchema = z
  .object({
    action: z.literal("convert_to_faq").optional(),
    id: z.string().trim().min(1, "缺少询盘标识").max(160),
    product_slug: z.string().regex(/^[a-z0-9-]+$/, "产品标识格式无效").optional(),
    question: z.record(z.string(), z.string().trim().max(400)).optional(),
    answer: z.record(z.string(), z.string().trim().max(2000)).optional(),
  })
  .strict();

export type InquiryToFaqRequest = z.infer<typeof InquiryToFaqRequestSchema>;

/** FAQ 飞轮草案审批状态枚举。 */
export const FaqDraftProposalStatusEnum = z.enum([
  "draft_pending_review",
  "approved",
  "rejected",
]);
export type FaqDraftProposalStatus = z.infer<typeof FaqDraftProposalStatusEnum>;

/** FAQ 飞轮草案生成来源枚举。 */
export const FaqDraftProposalSourceEnum = z.enum(["sweep", "inquiry", "manual"]);
export type FaqDraftProposalSource = z.infer<typeof FaqDraftProposalSourceEnum>;

export interface FaqDraftProposalItem {
  id: string;
  productSlug: string;
  status: FaqDraftProposalStatus;
  groundedSourceRefs: string[];
  proposedFaq: {
    question: Record<string, string>;
    answer: Record<string, string>;
  };
  source?: FaqDraftProposalSource;
  inquiry_id?: string;
  edited?: boolean;
  rejected_at?: string;
  rejected_reason?: string;
}

/** FAQ 飞轮草案条目别名。 */
export type FaqProposalItem = FaqDraftProposalItem;
export type FaqProposal = FaqDraftProposalItem;

/** 整站巡检捕获的单条失效链接明细。 */
export interface MaintenanceBrokenLinkItem {
  source: string;
  target: string;
  status: number;
}

/** 整站巡检捕获的单条 Hreflang 互链异常明细。 */
export interface MaintenanceHreflangItem {
  route: string;
  detail: string;
  target?: string;
  locale?: string;
}

/** 整站巡检生成的 301 重定向建议条目。 */
export interface MaintenanceRedirectItem {
  from: string;
  to: string;
  code: number;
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
  broken_link_items?: MaintenanceBrokenLinkItem[];
  broken_hreflang_items?: MaintenanceHreflangItem[];
  missing_canonicals?: string[];
  redirect_suggestions?: MaintenanceRedirectItem[];
  live_updated?: boolean;
  published_release_id?: string;
}

const LocalizedFaqMapSchema = z.record(
  z.string(),
  z.string().trim().min(1, "问答内容不能为空").max(2000, "单语种问答不超过 2000 字")
);

/** 单条 FAQ 草案审批请求：支持审批前编辑问答及来源，并向下兼容 draft_id / proposal_id。 */
export const MaintenanceApproveSchema = z
  .object({
    action: z.literal("approve").optional(),
    proposal_id: z.string().trim().min(1).max(160).optional(),
    draft_id: z.string().trim().min(1).max(160).optional(),
    question: LocalizedFaqMapSchema.optional(),
    answer: LocalizedFaqMapSchema.optional(),
    source_ref: z.string().trim().min(1).max(240).optional(),
  })
  .strict()
  .refine(
    (v) => Boolean(v.proposal_id || v.draft_id),
    "缺少草稿标识，请刷新后重新审核"
  );
export type MaintenanceApproveInput = z.infer<typeof MaintenanceApproveSchema>;

/** 单条 FAQ 草案驳回请求。 */
export const MaintenanceRejectSchema = z
  .object({
    action: z.literal("reject"),
    proposal_id: z.string().trim().min(1).max(160).optional(),
    draft_id: z.string().trim().min(1).max(160).optional(),
    reason: z.string().trim().max(400, "驳回原因不超过 400 字").optional(),
  })
  .strict()
  .refine(
    (v) => Boolean(v.proposal_id || v.draft_id),
    "缺少草稿标识，请刷新后重试"
  );
export type MaintenanceRejectInput = z.infer<typeof MaintenanceRejectSchema>;

/** 批量审批或批量驳回 FAQ 草案请求。 */
export const MaintenanceBatchActionSchema = z
  .object({
    action: z.enum(["batch_approve", "batch_reject"]),
    proposal_ids: z
      .array(z.string().trim().min(1).max(160))
      .min(1, "请至少选择一条草稿")
      .max(50, "单次批量操作最多处理 50 条"),
    reason: z.string().trim().max(400, "驳回原因不超过 400 字").optional(),
  })
  .strict();
export type MaintenanceBatchActionInput = z.infer<
  typeof MaintenanceBatchActionSchema
>;

/** 维护飞轮 FAQ 草案变更联合请求契约：兼容单条审批、驳回及批量审批/驳回。 */
export const MaintenanceActionSchema = z.union([
  MaintenanceBatchActionSchema,
  MaintenanceRejectSchema,
  MaintenanceApproveSchema,
]);
export type MaintenanceAction = z.infer<typeof MaintenanceActionSchema>;

export interface BlueprintClonePreview {
  source_url: string;
  extraction_mode: string;
  collected_at: string;
  blueprint: TemplateBlueprint;
  insights: ReferenceInsights;
  matched_blocks: string[];
  unmatched_sections: Array<{
    route: string;
    heading: string;
    suggestedBlockName: string;
  }>;
}

/** 产品目录分类摘要，供产品档案筛选与多语种名称展示使用。 */
export interface SiteProductCategorySummary {
  slug: string;
  names: Record<string, string>;
}

export interface SiteProductsPayload {
  site_slug: string;
  locales: string[];
  default_locale?: string;
  certifications: string[];
  categories?: SiteProductCategorySummary[];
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
    name: "正式站探测与签名测试询盘",
    engine: "HTTPS / SiteForge Probe",
    cadence: "hourly",
    autoApplyPolicy: "alert-only",
    description:
      "核对 HTTPS 首页、发布版本、canonical、robots 与站点地图。签名询盘和测试邮箱按配置启用。",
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
    name: "正式首页 LCP、CLS 与无障碍预算",
    engine: "Lighthouse CLI",
    cadence: "weekly",
    autoApplyPolicy: "alert-only",
    description:
      "在已配置的浏览器中测量正式首页，按站点预算记录超限项目和缺失指标。",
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

/** 模板站榜单评估维度标识。 */
export type TemplateSiteDimensionKey =
  | "seo-leaders"
  | "design-leaders"
  | "geo-ai-leaders"
  | "industrial-b2b"
  | "cro-conversion"
  | "performance-cwv";

/** 单个模板站榜单维度的说明与排序元信息。 */
export interface TemplateSiteDimension {
  key: TemplateSiteDimensionKey;
  title: string;
  subtitle: string;
  badge: string;
  criteria: string;
  tone: "indigo" | "violet" | "emerald" | "sky" | "amber" | "rose";
}

/** 单个入库标杆模板站的数据结构，前后端共享。 */
export interface TemplateSiteItem {
  id: string;
  dimension: TemplateSiteDimensionKey;
  rank: 1 | 2 | 3;
  name: string;
  domain: string;
  url: string;
  industry: string;
  tagline: string;
  ranking_basis: string;
  metrics: Array<{ label: string; value: string }>;
  highlights: string[];
  reusable_patterns: string[];
  tags: string[];
  design_tokens: DesignTokens;
}

/** 模板站库接口返回载荷。 */
export interface TemplateSiteCatalog {
  updated_at: string;
  total_sites: number;
  dimensions: TemplateSiteDimension[];
  sites: TemplateSiteItem[];
}

/** 单个 Agent 或编排引擎的实时运行状态。 */
export type AgentRuntimeState =
  | "online"
  | "builtin"
  | "partial"
  | "needs_config"
  | "planned";

/** 建站多 Agent 协作流水线阶段标识。 */
export type AgentStageKey =
  | "orchestration"
  | "intake"
  | "planning"
  | "forge"
  | "verification";

/** 多 Agent 架构中单个 Agent 的职责、契约与实时接入定义。 */
export interface AgentRoleSpec {
  id: string;
  code: string;
  name: string;
  english_name: string;
  stage: AgentStageKey;
  stage_label: string;
  execution_mode: "llm-agent" | "hybrid" | "deterministic";
  runtime_state: AgentRuntimeState;
  runtime_label: string;
  engine_summary: string;
  mission: string;
  responsibilities: string[];
  inputs: string[];
  outputs: string[];
  guardrails: string[];
  current_capabilities: string[];
  next_upgrades: string[];
  code_refs: string[];
  related_view?: "sites" | "studio" | "products" | "seo-geo" | "maintain" | "review" | "tasks";
}

/** 流水线阶段分组信息。 */
export interface AgentPipelineStage {
  key: AgentStageKey;
  order: number;
  title: string;
  subtitle: string;
  parallel: boolean;
}

/** 当前服务端探测到的底层 AI / 采集 / 复核 / 队列配置摘要（不含任何密钥）。 */
export interface AgentRuntimeSummary {
  agent_provider: string;
  agent_engine: string;
  agent_configured: boolean;
  crawler_provider: string;
  crawler_configured: boolean;
  reviewer_bot_configured: boolean;
  shared_reviewer_bot: boolean;
  queue_configured: boolean;
  max_rework_rounds: number;
}

/** Agent 架构页面接口返回载荷。 */
export interface AgentArchitecturePayload {
  checked_at: string;
  runtime: AgentRuntimeSummary;
  stages: AgentPipelineStage[];
  agents: AgentRoleSpec[];
  /** 当前账号可见站点最近建站记录的真实统计，没有记录时为空。 */
  build_stats: AgentBuildStats;
}

/** v2 精简 6-Agent 单写入者并行流水线的现役职责标识。 */
export const ActiveBuildRoleIdEnum = z.enum([
  "fact-dossier-agent",
  "brand-copywriter-agent",
  "media-art-director-agent",
  "site-architect-agent",
  "ui-forge-agent",
  "critic-qa-agent",
]);
export type ActiveBuildRoleId = z.infer<typeof ActiveBuildRoleIdEnum>;

/** 建站流程职责标识：支持现役 6-Agent 并向下兼容历史 7-Agent 运行记录解析。 */
export const BuildRoleIdEnum = z.enum([
  "fact-dossier-agent",
  "brand-copywriter-agent",
  "media-art-director-agent",
  "site-architect-agent",
  "ui-forge-agent",
  "critic-qa-agent",
  "reference-style-agent",
  "media-curator-agent",
  "industry-architect-agent",
  "ia-cro-planner-agent",
]);
export type BuildRoleId = z.infer<typeof BuildRoleIdEnum>;
export type SiteBuildRoleId = BuildRoleId;

/** 将历史 7-Agent 角色标识归一化到现役 6-Agent 单写入者角色标识。 */
export function normalizeBuildRoleId(role: BuildRoleId): ActiveBuildRoleId {
  switch (role) {
    case "reference-style-agent":
    case "industry-architect-agent":
    case "ia-cro-planner-agent":
      return "site-architect-agent";
    case "media-curator-agent":
      return "media-art-director-agent";
    default:
      return role;
  }
}

/** 单个建站步骤在本次运行中实际采用的执行模式（真实上报，禁止虚报）。 */
export const BuildExecutionModeEnum = z.enum(["llm", "deterministic", "hybrid", "skipped"]);
export type BuildExecutionMode = z.infer<typeof BuildExecutionModeEnum>;

/** 一次职责执行的产出摘要只允许标量，避免企业原文进入运行记录。 */
const BuildOutputValueSchema = z.union([z.string().max(200), z.number(), z.boolean()]);

export const BuildRoleStepSchema = z.object({
  role: BuildRoleIdEnum,
  code: z.string(),
  name: z.string(),
  /** 0 为首轮执行，1–2 为返工轮次。 */
  round: z.number().int().min(0).max(2),
  status: z.enum(["passed", "skipped", "failed"]),
  contract: z.enum(["passed", "failed", "skipped"]),
  quality_status: z.enum(["passed", "review", "blocked", "unchecked"]).optional(),
  execution_mode_used: BuildExecutionModeEnum.optional(),
  llm_calls: z.number().int().min(0).optional(),
  parallel_group: z.string().max(60).optional(),
  reused: z.boolean().optional(),
  digest: z.string().length(64).optional(),
  started_at: z.string().datetime(),
  duration_ms: z.number().int().min(0),
  summary: z.string().max(300),
  outputs: z.record(BuildOutputValueSchema),
  note: z.string().max(500).optional(),
});
export type BuildRoleStep = z.infer<typeof BuildRoleStepSchema>;
export type SiteBuildStepRecord = BuildRoleStep;

export const BuildFindingSchema = z.object({
  code: z.string(),
  owner: BuildRoleIdEnum,
  id: z.string().optional(),
  severity: z.enum(["blocker", "warning"]).optional(),
  /** 三级门禁状态：blocked 阻断发布，review 待人工复核，unchecked 前提不满足跳过。 */
  status: z.enum(["blocked", "review", "unchecked"]).optional(),
  /** 问题生命周期状态：open 仍未关闭，closed 已凭对应检查通过证据关闭。 */
  resolution: z.enum(["open", "closed"]).optional(),
  /** 关闭该问题所依据的检查类型（对应 FindingCloseCheck）。 */
  closed_by: z.string().optional(),
  /** 关闭该问题时记录的通过证据摘要。 */
  closed_evidence: z.string().max(500).optional(),
  page: z.string().max(500).optional(),
  product: z.string().max(200).optional(),
  evidence: z.string().max(500).optional(),
  next_action: z.string().max(500).optional(),
  requires_human: z.boolean().optional(),
  message: z.string().max(500),
  /** true 表示总控可派回责任职责自动返工；false 表示需要人工补资料或实测。 */
  auto_fix: z.boolean(),
});
export type BuildFinding = z.infer<typeof BuildFindingSchema>;

/** 建站前就绪度状态：可发布建站、降级后可建站、不可正式建站。 */
export const BuildReadinessStatusEnum = z.enum(["ready", "ready-with-downgrade", "not-ready"]);
export type BuildReadinessStatus = z.infer<typeof BuildReadinessStatusEnum>;

/** 单品三档就绪分层：完整详情、降级询盘详情、仅系列展示。 */
export const ProductReadinessTierEnum = z.enum(["full-detail", "inquiry-detail", "series-only"]);
export type ProductReadinessTier = z.infer<typeof ProductReadinessTierEnum>;

/** 单条建站前资料缺口，运营可直接转发给客户按说明补齐。 */
export const ReadinessGapSchema = z.object({
  code: z.string(),
  severity: z.enum(["blocker", "downgrade", "advisory"]),
  owner: BuildRoleIdEnum,
  field: z.string(),
  item: z.string().max(240),
  why: z.string().max(320),
  accepted_formats: z.string().max(240),
  product: z.string().max(120).optional(),
  page: z.string().max(240).optional(),
  slot: z.string().max(160).optional(),
});
export type ReadinessGap = z.infer<typeof ReadinessGapSchema>;

/** 面向客户与后台展示的结构化补料清单项（含目标页面与位置）。 */
export const SupplementItemSchema = z.object({
  id: z.string().min(1).max(160),
  category: z.string().min(1).max(80),
  title: z.string().min(1).max(240),
  what_missing: z.string().min(1).max(320),
  why_needed: z.string().min(1).max(400),
  accepted_formats: z.string().min(1).max(320),
  page: z.string().max(240).optional(),
  slot: z.string().max(160).optional(),
  blocking: z.boolean(),
});
export type SupplementItem = z.infer<typeof SupplementItemSchema>;

/** 建站前就绪度评估结果（管理后台建站向导、企业画像与 CLI 共用）。 */
export const BuildReadinessSchema = z.object({
  slug: z.string(),
  industry: z.enum(["industrial", "apparel", "components", "general"]),
  status: BuildReadinessStatusEnum,
  can_build_release: z.boolean(),
  can_preview: z.boolean(),
  checked_at: z.string().datetime(),
  summary: z.string().max(400),
  product_tiers: z.object({
    full_detail: z.number().int().min(0),
    inquiry_detail: z.number().int().min(0),
    series_only: z.number().int().min(0),
  }),
  downgrades: z.array(z.string().max(300)),
  gaps: z.array(ReadinessGapSchema),
  supplement_items: z.array(SupplementItemSchema).optional(),
  supplement_markdown: z.string().optional(),
});
export type BuildReadiness = z.infer<typeof BuildReadinessSchema>;

/** 页面完整性清单单条检查结果（对应 FAIL/WARN/SKIP 三级状态）。 */
export const PageManifestCheckSchema = z.object({
  code: z.string(),
  page_type: z.enum([
    "home",
    "category-index",
    "product-detail",
    "about",
    "faq",
    "contact",
    "industry-feature",
    "articles",
    "article-detail",
    "site",
  ]),
  page: z.string().max(240).optional(),
  status: z.enum(["blocked", "review", "unchecked"]),
  owner: BuildRoleIdEnum,
  reason: z.string().max(400),
  next_action: z.string().max(400),
});
export type PageManifestCheck = z.infer<typeof PageManifestCheckSchema>;

/** 统一页面清单与产物级对账汇总。 */
export const PageManifestReportSchema = z.object({
  passed: z.boolean(),
  failed: z.number().int().min(0),
  warnings: z.number().int().min(0),
  skipped: z.number().int().min(0),
  sitemap_missing: z.array(z.string()),
  sitemap_extra: z.array(z.string()),
  checks: z.array(PageManifestCheckSchema),
});
export type PageManifestReport = z.infer<typeof PageManifestReportSchema>;

/** 落盘至 builds/<runId>/manifest-report.json 的页面完整性清单报告契约。 */
export const ManifestReportSchema = PageManifestReportSchema.extend({
  schema_version: z.literal(1).optional(),
  tenant_id: z.string().optional(),
  generated_at: z.string().datetime().optional(),
});
export type ManifestReport = z.infer<typeof ManifestReportSchema>;

/** 人工复核校准维度差距单条记录。 */
export const CalibrationDimensionGapSchema = z.object({
  dimension: z.string().min(1).max(80),
  auto_score: z.number().min(0).max(100),
  human_score: z.number().min(0).max(100),
  delta: z.number(),
  needs_hardening: z.boolean(),
  suggested_rule: z.string().max(300),
});
export type CalibrationDimensionGap = z.infer<typeof CalibrationDimensionGapSchema>;

/** 自动评分与人工复核分的校准差距及规则补强清单。 */
export const CalibrationGapReportSchema = z.object({
  auto_score: z.number().min(0).max(100),
  human_score: z.number().min(0).max(100),
  delta: z.number(),
  abs_gap: z.number().nonnegative(),
  within_tolerance: z.boolean(),
  dimension_gaps: z.array(CalibrationDimensionGapSchema).default([]),
  rule_hardening_items: z.array(z.string().max(300)).default([]),
  unmatched_human_issues: z.array(z.string().max(300)).default([]),
});
export type CalibrationGapReport = z.infer<typeof CalibrationGapReportSchema>;

/** 模板感维度细项拆解（分数越高表示定制感越强、模板感越低）。 */
export const TemplateFeelBreakdownSchema = z.object({
  score: z.number().min(0).max(100),
  repeated_consecutive_blocks: z.number().int().nonnegative(),
  homogeneous_card_summaries: z.number().int().nonnegative(),
  generic_hero_headlines: z.number().int().nonnegative(),
  stock_or_svg_heavy_ratio: z.number().min(0).max(1),
  deductions: z.array(z.string().max(240)).default([]),
});
export type TemplateFeelBreakdown = z.infer<typeof TemplateFeelBreakdownSchema>;

/** 人工复核校准记录，用于比对自动门禁/评分与人工评审差距。 */
export const HumanReviewRecordSchema = z.object({
  score: z.number().min(0).max(100),
  reviewer: z.string().min(1).max(80),
  reviewed_at: z.string().datetime(),
  notes: z.string().max(1000).optional(),
  issues: z.array(z.string().max(300)).default([]),
  dimension_scores: z.record(z.string().min(1).max(80), z.number().min(0).max(100)).optional(),
  calibration: CalibrationGapReportSchema.optional(),
});
export type HumanReviewRecord = z.infer<typeof HumanReviewRecordSchema>;

/** 提交单次构建人工复核评分与逐项问题的请求契约。 */
export const HumanReviewSubmitRequestSchema = z.object({
  action: z.literal("record_human_review"),
  run_id: z.string().uuid(),
  score: z.number().min(0).max(100),
  notes: z.string().max(1000).optional(),
  issues: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
  dimension_scores: z.record(z.string().min(1).max(80), z.number().min(0).max(100)).optional(),
}).strict();
export type HumanReviewSubmitRequest = z.infer<typeof HumanReviewSubmitRequestSchema>;

/** 视觉与浏览器实测问题条目（按责任 Agent 定向路由返工）。 */
export const VisualReviewIssueSchema = z.object({
  code: z.string().min(1).max(80),
  category: z.enum([
    "sku-provenance",
    "subject-crop",
    "layout-occlusion",
    "industry-mismatch",
    "forbidden-block",
    "runtime-error",
    "lighthouse-budget",
    "other",
  ]),
  severity: z.enum(["blocker", "warning"]),
  owner: BuildRoleIdEnum,
  secondary_owners: z.array(BuildRoleIdEnum).optional(),
  close_condition: z.string().max(300),
  route: z.string().max(240).optional(),
  locale: z.string().max(20).optional(),
  viewport: z.string().max(40).optional(),
  block_id: z.string().max(160).optional(),
  basis: z.string().max(300),
  message: z.string().max(500),
  auto_fix: z.boolean(),
});
export type VisualReviewIssue = z.infer<typeof VisualReviewIssueSchema>;

/** 浏览器实测单页截图与区块定位记录。 */
export const VisualReviewScreenshotSchema = z.object({
  route: z.string().max(240),
  locale: z.string().max(20),
  viewport: z.string().max(40),
  file: z.string().max(260),
  block_ids: z.array(z.string().max(160)).default([]),
  modified_media_route: z.boolean().optional(),
});
export type VisualReviewScreenshot = z.infer<typeof VisualReviewScreenshotSchema>;

/** 候选构建 Lighthouse / Unlighthouse 预算评估结果（CLI 缺失时优雅跳过）。 */
export const CandidateLighthouseBudgetSchema = z.object({
  status: z.enum(["passed", "failed", "skipped"]),
  checked_at: z.string().datetime(),
  target_url: z.string().max(300).optional(),
  lcp_ms: z.number().nullable(),
  cls: z.number().nullable(),
  accessibility: z.number().nullable(),
  budgets: z.object({
    max_lcp_ms: z.number(),
    max_cls: z.number(),
    min_accessibility: z.number(),
  }),
  failures: z.array(z.string().max(300)).default([]),
  reason: z.string().max(300).optional(),
});
export type CandidateLighthouseBudget = z.infer<typeof CandidateLighthouseBudgetSchema>;

/** 落盘至 builds/<runId>/visual-review.json 的生产构建浏览器实测与视觉审查报告。 */
export const VisualReviewReportSchema = z.object({
  schema_version: z.literal(1),
  tenant_id: z.string().min(1),
  build_run_id: z.string().min(1),
  build_mode: z.enum(["production", "preview"]),
  generated_at: z.string().datetime(),
  locales_checked: z.array(z.string().max(20)),
  viewports_checked: z.array(z.string().max(40)),
  pages_checked: z.array(z.string().max(240)),
  extra_media_routes: z.array(z.string().max(240)).optional(),
  screenshots: z.array(VisualReviewScreenshotSchema),
  lighthouse_budget: CandidateLighthouseBudgetSchema.optional(),
  visual_score_reference: z.number().min(0).max(100).nullable().optional(),
  issues: z.array(VisualReviewIssueSchema),
  passed: z.boolean(),
});
export type VisualReviewReport = z.infer<typeof VisualReviewReportSchema>;

/** 落盘至 builds/<runId>/delivery-report.json 的一键交付与发布后检查汇总报告。 */
export const DeliveryReportSchema = z.object({
  schema_version: z.literal(1),
  tenant_id: z.string().min(1),
  build_run_id: z.string().min(1),
  generated_at: z.string().datetime(),
  readiness: z.object({
    status: BuildReadinessStatusEnum,
    can_build_release: z.boolean(),
    summary: z.string().max(400),
    gaps_count: z.number().int().nonnegative(),
    downgrades: z.array(z.string().max(300)).default([]),
  }),
  manifest_summary: z.object({
    passed: z.boolean(),
    failed: z.number().int().nonnegative(),
    warnings: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    sitemap_missing: z.array(z.string()).default([]),
    sitemap_extra: z.array(z.string()).default([]),
  }).nullable(),
  visual_review_summary: z.object({
    passed: z.boolean(),
    build_mode: z.enum(["production", "preview", "skipped"]),
    pages_checked: z.number().int().nonnegative(),
    open_issues: z.number().int().nonnegative(),
    lighthouse_status: z.enum(["passed", "failed", "skipped"]).optional(),
  }).nullable(),
  score: z.object({
    total_score: z.number().min(0).max(100),
    grade: z.string().max(20),
    reference_only: z.boolean().default(true),
    dimension_scores: z.record(z.string(), z.number()).optional(),
  }),
  gate_passed: z.boolean(),
  deliverable: z.boolean(),
  open_blockers: z.array(z.string().max(400)).default([]),
  published: z.boolean(),
  release_id: z.string().max(120).nullable().optional(),
  live_check: z.object({
    checked_at: z.string(),
    release: z.string(),
    ok: z.boolean(),
    failures: z.array(z.string()),
    inquiry: z.enum(["skipped", "verified", "failed"]),
    mail: z.enum(["not-configured", "unconfirmed", "accepted", "confirmed", "failed"]),
    probe_id: z.string().optional(),
    rollback: z.enum(["none", "restored", "no-previous", "superseded", "failed"]),
    summary: z.string().max(500).optional(),
  }).nullable(),
  rolled_back: z.boolean(),
  notes: z.array(z.string().max(400)).default([]),
});
export type DeliveryReport = z.infer<typeof DeliveryReportSchema>;

/** 租户偏好记忆：区分长期重建保留偏好与一次性对话微调。 */
export const TenantPreferencesSchema = z.object({
  schema_version: z.literal(1).default(1),
  updated_at: z.string().datetime(),
  long_term: z.object({
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    headerLayout: z.lazy(() => HeaderLayoutEnum).optional(),
    footerLayout: z.lazy(() => FooterLayoutEnum).optional(),
    heroVariant: z.enum(["split", "centered", "banner", "editorial-fullbleed", "bento-showcase", "industrial-spec", "industry-pathway", "inline-rfq", "asymmetric-proof", "catalog-search", "oem-dual-track", "video-factory-tour", "tabbed-category", "lookbook-editorial", "product-demo-split", "carousel-fullbleed", "carousel-thumbs", "carousel-split-product", "carousel-tradeshow-promo", "split-video-carousel"]).optional(),
    heroCarousel: z.boolean().optional(),
    cardStyle: z.enum(["bordered", "elevated", "flat"]).optional(),
    surfaceMood: z.enum(["clean-white", "warm-editorial", "industrial-grid", "dark-tech"]).optional(),
    density: z.enum(["airy", "balanced", "compact"]).optional(),
    sectionRhythm: z.enum(["uniform", "alternating-tint", "high-contrast-bands"]).optional(),
    buttonStyle: z.enum(["solid", "pill", "outline-mono", "underline-editorial"]).optional(),
    mediaFrame: z.enum(["edge-to-edge", "framed-border", "studio-cutout"]).optional(),
    typographyMood: z.enum(["modern-sans", "editorial-serif", "technical-mono", "geometric-bold"]).optional(),
    motionProfile: z.enum(["none", "subtle", "editorial", "expressive"]).optional(),
    tone: z.string().max(240).optional(),
    copyDirectives: z.array(z.string().max(240)).max(20).optional(),
    iaPreferences: z.array(z.string().max(240)).max(20).optional(),
    blockVariants: z.record(z.string().min(1).max(160), z.lazy(() => BlockPresentationSchema)).optional(),
    lockedSlots: z.array(z.string().min(1).max(200)).max(100).optional(),
    notes: z.array(z.string().max(240)).max(20).default([]),
  }).default({ notes: [] }),
  one_off: z.array(z.object({
    id: z.string(),
    at: z.string().datetime(),
    note: z.string().max(240),
    fields: z.array(z.string()),
  })).max(30).default([]),
});
export type TenantPreferences = z.infer<typeof TenantPreferencesSchema>;

export const BuildReworkRoundSchema = z.object({
  round: z.number().int().min(1).max(2),
  dispatched: z.array(z.object({
    role: BuildRoleIdEnum,
    findings: z.array(z.string()),
    actions: z.array(z.string()),
  })),
  outcome: z.enum(["improved", "unchanged", "rolled-back"]),
  score_before: z.number(),
  score_after: z.number(),
  blockers_before: z.number().int().min(0),
  blockers_after: z.number().int().min(0),
});
export type BuildReworkRound = z.infer<typeof BuildReworkRoundSchema>;

/** 骨架融合使用的整站骨架原型，不含 standard（旧版通用排布）。 */
export const SkeletonArchetypeEnum = z.enum(["industrial-precision", "brand-catalogue", "conversion-landing", "editorial"]);
export type SkeletonArchetype = z.infer<typeof SkeletonArchetypeEnum>;

/** 骨架库单条样本：只存结构（区块顺序、首屏类型、节奏、导航），不存任何第三方文字或图片。 */
export const SkeletonSampleSchema = z.object({
  id: z.string().min(1).max(120),
  url: z.string().url(),
  /** catalog 为 18 个标杆站，admin 为管理员添加，reference 为建站参考页。 */
  source: z.enum(["catalog", "admin", "reference"]),
  dimension: z.string().max(40).optional(),
  archetype: SkeletonArchetypeEnum,
  /** blocked 表示目标站返回人机校验页，按规则跳过，不尝试绕过。 */
  status: z.enum(["ok", "blocked", "failed"]),
  reason: z.string().max(200).optional(),
  captured_at: z.string().datetime(),
  /** 映射到平台已有区块后的首页顺序。 */
  blocks: z.array(z.string().max(60)).max(30),
  /** 原始区块类别顺序。 */
  patterns: z.array(z.string().max(30)).max(40),
  hero_variant: z.enum([
    "split",
    "centered",
    "banner",
    "editorial-fullbleed",
    "bento-showcase",
    "industrial-spec",
    "industry-pathway",
    "inline-rfq",
    "asymmetric-proof",
    "catalog-search",
    "oem-dual-track",
    "video-factory-tour",
    "tabbed-category",
    "lookbook-editorial",
    "product-demo-split",
    "carousel-fullbleed",
    "carousel-thumbs",
    "carousel-split-product",
    "carousel-tradeshow-promo",
    "split-video-carousel",
  ]).optional(),
  card_style: z.enum(["bordered", "elevated", "flat"]).optional(),
  nav_kinds: z.array(z.string().max(30)).max(20),
  rhythm: z.enum(["dense", "balanced", "airy"]),
  /** 平台尚无对应区块的类别（如 testimonials），记作后续候选。 */
  unmapped: z.array(z.string().max(30)).max(20),
});
export type SkeletonSample = z.infer<typeof SkeletonSampleSchema>;

export const SkeletonLibrarySchema = z.object({
  schema_version: z.literal(1),
  refreshed_at: z.string().datetime().nullable(),
  admin_urls: z.array(z.string().url()).max(50),
  samples: z.array(SkeletonSampleSchema).max(200),
});
export type SkeletonLibrary = z.infer<typeof SkeletonLibrarySchema>;

/** 管理员维护骨架库：刷新全部样本、添加或移除自选站点。 */
export const SkeletonLibraryActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("refresh") }),
  z.object({ action: z.literal("add"), url: z.string().trim().url("请输入公开的 http(s) 网址").max(500) }),
  z.object({ action: z.literal("remove"), url: z.string().trim().url().max(500) }),
]);
export type SkeletonLibraryAction = z.infer<typeof SkeletonLibraryActionSchema>;

export const SkeletonLibraryRefreshResultSchema = z.object({
  refreshed_at: z.string().datetime(),
  ok: z.number().int().min(0),
  blocked: z.number().int().min(0),
  failed: z.number().int().min(0),
  skipped: z.array(z.object({ url: z.string(), reason: z.string() })),
});
export type SkeletonLibraryRefreshResult = z.infer<typeof SkeletonLibraryRefreshResultSchema>;

/** 代码按投票与硬规则合成的首页骨架候选，模型只能从中挑选。 */
export const SkeletonCandidateSchema = z.object({
  id: z.string().max(40),
  archetype: SkeletonArchetypeEnum,
  home: z.array(z.string().max(60)).min(2).max(16),
  hero: z.enum([
    "split",
    "centered",
    "banner",
    "editorial-fullbleed",
    "bento-showcase",
    "industrial-spec",
    "industry-pathway",
    "inline-rfq",
    "asymmetric-proof",
    "catalog-search",
    "oem-dual-track",
    "video-factory-tour",
    "tabbed-category",
    "lookbook-editorial",
    "product-demo-split",
    "carousel-fullbleed",
    "carousel-thumbs",
    "carousel-split-product",
    "carousel-tradeshow-promo",
    "split-video-carousel",
  ]),
  cards: z.enum(["bordered", "elevated", "flat"]),
  fit: z.number(),
  /** 参与该候选位置投票的样本数。 */
  votes: z.number().int().min(0),
  rules: z.array(z.string().max(80)).max(20),
});
export type SkeletonCandidate = z.infer<typeof SkeletonCandidateSchema>;

/** build-run.json 中的骨架来源、规则、候选与切换记录。 */
export const BuildSkeletonRecordSchema = z.object({
  library_samples: z.number().int().min(0),
  live_samples: z.number().int().min(0),
  live_skipped: z.array(z.object({ url: z.string(), reason: z.string().max(200) })).max(10),
  sources: z.array(z.object({
    id: z.string(), url: z.string(), source: z.string(), archetype: SkeletonArchetypeEnum, captured_at: z.string(),
  })).max(10),
  candidates: z.array(SkeletonCandidateSchema).max(4),
  chosen: z.string(),
  chosen_by: z.enum(["model", "fallback", "rework"]),
  switches: z.array(z.object({
    round: z.number().int().min(1).max(2),
    from: z.string(),
    to: z.string(),
    outcome: z.enum(["improved", "unchanged", "rolled-back"]),
  })).max(2),
  /** 质量分不达标时对未试骨架的试编译结果，adopted 表示被返工采用。 */
  trials: z.array(z.object({
    id: z.string(), score: z.number(), findings: z.number().int().min(0), adopted: z.boolean(),
  })).max(4),
  future_patterns: z.array(z.string().max(30)).max(20),
});
export type BuildSkeletonRecord = z.infer<typeof BuildSkeletonRecordSchema>;

/** 单次建站由总控写入 dossier/artifacts/build-run.json 的完整记录。 */
export const SiteBuildRunSchema = z.object({
  schema_version: z.literal(1),
  run_id: z.string().uuid(),
  slug: z.string(),
  /** create 新建；rebuild 沿用版式重编；replan 按画像重新规划全流程；optimize 对话调整版式与配色。 */
  mode: z.enum(["create", "rebuild", "replan", "optimize"]),
  source: z.enum(["admin", "cli"]),
  input_hash: z.string().length(64).optional(),
  candidate_hash: z.string().length(64).optional(),
  parent_run_id: z.string().uuid().optional(),
  actor: z.string().optional(),
  engines: z.array(z.object({ stage: z.string(), engine: z.string(), run_id: z.string() })).optional(),
  started_at: z.string().datetime(),
  finished_at: z.string().datetime(),
  duration_ms: z.number().int().min(0),
  outcome: z.enum(["deliverable", "blocked"]),
  max_rework_rounds: z.literal(2),
  parallel_groups: z.array(z.string().max(60)).optional(),
  total_llm_calls: z.number().int().min(0).optional(),
  active_agent_count: z.number().int().min(0).optional(),
  skipped_agent_count: z.number().int().min(0).optional(),
  steps: z.array(BuildRoleStepSchema),
  rework: z.array(BuildReworkRoundSchema).max(2),
  open_findings: z.array(BuildFindingSchema),
  /** 已凭合法检查通过证据关闭的历史问题清单（含 closed_by 与 closed_evidence）。 */
  closed_findings: z.array(BuildFindingSchema).optional(),
  /** 首页骨架的来源、候选与返工切换；重编与对话优化没有该记录。 */
  skeleton: BuildSkeletonRecordSchema.optional(),
  /** 缺少带出处数值参数、已列入待补充清单的产品款号。 */
  spec_gaps: z.array(z.string()).max(500).optional(),
  /** 建站前就绪度结论。 */
  readiness_status: BuildReadinessStatusEnum.optional(),
  /** 与主观评分彻底解耦的硬门禁是否全部通过。 */
  gate_passed: z.boolean().optional(),
  /** 五维各自得分，用于质量棘轮（只升不降底线）与人工复核校准。 */
  dimension_scores: z.record(z.string(), z.number()).optional(),
  /** 页面清单与 sitemap 产物对账摘要。 */
  page_manifest: z.object({
    passed: z.boolean(),
    failed: z.number().int().min(0),
    warnings: z.number().int().min(0),
    skipped: z.number().int().min(0),
    sitemap_missing: z.array(z.string()),
    sitemap_extra: z.array(z.string()),
  }).optional(),
  /** 可选人工复核校准分与记录。 */
  human_review: HumanReviewRecordSchema.optional(),
  quality: z.object({
    total_score: z.number(),
    grade: z.string(),
    deliverable: z.boolean(),
  }),
});
export type SiteBuildRun = z.infer<typeof SiteBuildRunSchema>;
export type SiteBuildRunRecord = SiteBuildRun;

/** 建站提交、执行和候选发布共用的最小公开信息，原件与检查点留在站点目录。 */
export const BuildTaskInfoSchema = z.object({
  mode: z.enum(["create", "replan", "rebuild", "forge", "forge-edit", "block-forge"]),
  provider: ForgeProviderSchema.optional(),
  parent: z.string().uuid().optional(),
  from: BuildRoleIdEnum.optional(),
  outcome: z.enum(["deliverable", "blocked"]).optional(),
  progress: z.number().int().min(0).max(6),
  pauses: z.number().int().min(0).optional(),
}).strict();
export type BuildTaskInfo = z.infer<typeof BuildTaskInfoSchema>;
export const BuildSubmitSchema = z.object({
  from: BuildRoleIdEnum.optional(), parent: z.string().uuid().optional(),
  request_id: z.string().uuid().optional(),
}).strict().refine(v => Boolean(v.from) === Boolean(v.parent));
export type BuildSubmit = z.infer<typeof BuildSubmitSchema>;
export const BuildDecisionSchema = z.object({
  action: z.enum(["verify", "publish", "rollback", "preview"]),
  run_id: z.string().uuid(),
  target_release_id: z.string().uuid().optional(),
}).strict();
export type BuildDecision = z.infer<typeof BuildDecisionSchema>;
export const BuildVersionDecisionSchema = BuildDecisionSchema;
export type BuildVersionDecision = BuildDecision;

/** 构建版本管理接口接受的全部 POST/PATCH 动作（包含版本决策与人工复核校准提交）。 */
export const BuildVersionActionSchema = z.union([
  BuildDecisionSchema,
  HumanReviewSubmitRequestSchema,
]);
export type BuildVersionAction = z.infer<typeof BuildVersionActionSchema>;
export interface BuildPreview { url: string }
export interface BuildJobReceipt { task: TaskItem }
export interface BuildHistoryItem {
  run_id: string;
  started_at: string;
  state: "running" | "failed" | "cancelled" | "paused" | "stale" | "blocked" | "deliverable";
  step?: string;
  completed: number;
  score?: number;
  error?: string;
  parent?: string;
  preview_url?: string;
  stale?: boolean;
  verified?: boolean;
  verified_at?: string;
  blockers?: number;
  mode?: SiteBuildRun["mode"];
}
/** 近期已发布的不可变版本记录条目，供多版本安全回退使用。 */
export interface ReleasePointer {
  id: string;
  published_at: string;
  hash: string;
  legacy?: boolean;
}

/** 内容热发布血缘类型枚举（覆盖 FAQ 审批、文章发布与 SEO/GEO 修复发布）。 */
export const ContentReleaseKindEnum = z.enum([
  "faq",
  "article",
  "seo-fix",
  "content",
]);
export type ContentReleaseKind = z.infer<typeof ContentReleaseKindEnum>;

/** 统一内容热发布版本血缘元数据契约（同时兼容历史 faq-release.json 与新版 content-release.json）。 */
export const ContentReleaseMetaSchema = z
  .object({
    schema_version: z.literal(1),
    release_id: z.string().uuid(),
    base_build_id: z.string().uuid(),
    hash: z.string().length(64).optional(),
    promoted_at: z.string().min(1).optional(),
    actor: z.string().max(120).optional(),
    kind: ContentReleaseKindEnum.optional(),
    previous_release_id: z.string().uuid().optional(),
    summary: z.string().trim().min(1).max(240).optional(),
    entity_ids: z.array(z.string().trim().min(1).max(160)).max(50).optional(),
  })
  .strict();
export type ContentReleaseMeta = z.infer<typeof ContentReleaseMetaSchema>;
export interface BuildVersions {
  history: BuildHistoryItem[];
  live: string | null;
  previous: string | null;
  recent_releases?: ReleasePointer[];
  active: TaskItem | null;
  can_manage: boolean;
}
export type BuildVersionsResponse = BuildVersions;
/** 候选复验只返回覆盖数量、视口结论和已清洗的站内路径，不公开运行环境或完整浏览器日志。 */
export const BuildVerificationSchema = z.object({
  checked: z.number().int().nonnegative(), expected: z.number().int().nonnegative(),
  products: z.number().int().nonnegative(), anchors: z.number().int().nonnegative(),
  forms: z.number().int().nonnegative(), images: z.number().int().nonnegative(),
  errors: z.number().int().nonnegative(), affected: z.array(z.string().max(160)).max(10),
  views: z.array(z.object({ locale: z.string().max(20), width: z.number().int().positive(), passed: z.boolean() })),
});
export type BuildVerification = z.infer<typeof BuildVerificationSchema>;
export interface BuildInspection {
  verification?: BuildVerification;
  run: SiteBuildRun | null;
  steps: BuildRoleStep[];
  status: BuildHistoryItem;
}


/** 结构规划职责只能在这些枚举中选择；自动建站与对话优化共用同一份白名单。 */
export const StorefrontSelectionSchema = z.object({
  journey: z.enum(["collections", "capabilities", "comparison"]),
  layout: z.enum(["editorial", "standard"]),
  hero: z.enum([
    "split",
    "banner",
    "centered",
    "editorial-fullbleed",
    "bento-showcase",
    "industrial-spec",
    "industry-pathway",
    "inline-rfq",
    "asymmetric-proof",
    "catalog-search",
    "oem-dual-track",
    "video-factory-tour",
    "tabbed-category",
    "lookbook-editorial",
    "product-demo-split",
    "carousel-fullbleed",
    "carousel-thumbs",
    "carousel-split-product",
    "carousel-tradeshow-promo",
    "split-video-carousel",
  ]),
  cards: z.enum(["flat", "bordered", "elevated"]),
  detail: z.enum(["evidence", "sampling"]),
  question: z.enum(["features", "specifications"]),
  proof: z.enum(["facilities", "process"]),
});
export type StorefrontSelectionChoice = z.infer<typeof StorefrontSelectionSchema>;

/** 对话优化允许修改的版式字段与配色，事实内容只能走补资料流程。 */
export const OptimizableFieldEnum = z.enum([
  "hero",
  "header_layout",
  "footer_layout",
  "hero_carousel",
  "cards",
  "journey",
  "detail",
  "primary_color",
  "accent_color",
  "surface_mood",
  "density",
  "section_rhythm",
  "button_style",
  "media_frame",
  "typography_mood",
  "block_variant",
  "block_tone",
  "block_columns",
  "block_media_ratio",
]);
export type OptimizableField = z.infer<typeof OptimizableFieldEnum>;

/** 可视化选区三层目标粒度：整站壳体、页面区块（含递归槽位子区块）与高价值子单元。 */
export const StudioTargetKindEnum = z.enum(["chrome", "block", "subitem"]);
export type StudioTargetKind = z.infer<typeof StudioTargetKindEnum>;

/** 多语种修改生效范围：仅当前语言或同步应用至全语言对应模块。 */
export const LocaleEditScopeEnum = z.enum(["current-locale", "all-locales"]);
export type LocaleEditScope = z.infer<typeof LocaleEditScopeEnum>;

/** Track B 源码模式下携带的组件源文件定位。 */
export const StudioSourceLocationSchema = z
  .object({
    file_path: z.string().min(1).max(200),
    start_line: z.number().int().positive(),
    end_line: z.number().int().positive().optional(),
    component_name: z.string().min(1).max(80).optional(),
  })
  .strict();
export type StudioSourceLocation = z.infer<typeof StudioSourceLocationSchema>;

/** 统一选区目标描述符（由 iframe 桥接器回传，并作为设计台保存与 AI 局部改版的硬作用域锚点）。 */
export const StudioTargetDescriptorSchema = z
  .object({
    kind: StudioTargetKindEnum,
    target_id: z.string().trim().min(1).max(160),
    canonical_key: z.string().trim().min(1).max(160),
    target_type: z.string().trim().min(1).max(60),
    label: z.string().trim().min(1).max(120),
    page_route: z.string().startsWith("/").max(200),
    locale: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),
    parent_target_id: z.string().trim().min(1).max(160).optional(),
    slot_name: z.string().trim().min(1).max(40).optional(),
    slide_id: z.string().regex(/^[A-Za-z0-9-]+$/).max(80).optional(),
    slide_key: z.string().regex(/^[a-z0-9-]+$/).max(80).optional(),
    source_loc: StudioSourceLocationSchema.optional(),
  })
  .strict();
export type StudioTargetDescriptor = z.infer<typeof StudioTargetDescriptorSchema>;

/** 选区级局部改版的单字段前后对比条目契约。 */
export const ScopedOptimizeDiffItemSchema = z
  .object({
    target_id: z.string().min(1).max(160),
    field: z.string().min(1).max(80),
    label: z.string().min(1).max(80),
    locale: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).optional(),
    before: z.string().max(400),
    after: z.string().max(400),
  })
  .strict();

/** 选区级局部改版的单字段前后对比条目。 */
export interface ScopedOptimizeDiffItem {
  target_id: string;
  field: string;
  label: string;
  locale?: string;
  before: string;
  after: string;
}

/** AI 选区局部改版的结构化补丁输出契约（服务端按目标作用域硬锁合并）。 */
export const ScopedModulePatchSchema = z
  .object({
    presentation: z.lazy(() => BlockPresentationSchema.strict()).optional(),
    blockOverride: z.lazy(() => BlockContentOverrideSchema).optional(),
    slideOverride: z.lazy(() => HeroSlideOverrideSchema).optional(),
    chromeOverride: z.lazy(() => ChromeOverridesSchema).optional(),
    reply: z.string().trim().min(1).max(300),
    rejectedReason: z.string().trim().min(1).max(240).optional(),
  })
  .strict();
export type ScopedModulePatch = z.infer<typeof ScopedModulePatchSchema>;

/** 租户已核验媒体资产清单项（供 Banner/模块换图选择器使用）。 */
export interface SiteMediaAssetItem {
  path: string;
  preview_url: string;
  width: number;
  height: number;
  aspect_ratio: number;
  source_role: "hero" | "factory" | "product" | "raw";
  label: string;
  related_sku?: string;
}

/** 租户已核验媒体池只读接口返回载荷。 */
export interface SiteMediaPoolResponse {
  site_slug: string;
  items: SiteMediaAssetItem[];
  total: number;
}

/** 可视化设计台与预览 iframe 通信通道标识。 */
export const STUDIO_BRIDGE_CHANNEL = "sf-studio-v2" as const;

/** 预览桥接器上报的视口包围盒坐标。 */
export const StudioBridgeRectSchema = z
  .object({
    top: z.number().finite(),
    left: z.number().finite(),
    width: z.number().finite().nonnegative(),
    height: z.number().finite().nonnegative(),
  })
  .strict();
export type StudioBridgeRect = z.infer<typeof StudioBridgeRectSchema>;

/** 悬浮快捷操作条支持的动作枚举。 */
export const StudioBridgeQuickActionEnum = z.enum([
  "ai-edit",
  "swap-media",
  "move-up",
  "move-down",
  "toggle-hide",
  "select-parent",
]);
export type StudioBridgeQuickAction = z.infer<typeof StudioBridgeQuickActionEnum>;

/** 预览桥接器在 ready 事件中上报的当前页面可选目标摘要。 */
export const StudioBridgeVisibleTargetSchema = z
  .object({
    targetId: z.string().min(1).max(160),
    canonicalKey: z.string().min(1).max(160),
    kind: StudioTargetKindEnum,
    targetType: z.string().min(1).max(60),
    label: z.string().min(1).max(120),
    parentTargetId: z.string().min(1).max(160).optional(),
    slotName: z.string().min(1).max(40).optional(),
    slideId: z.string().min(1).max(80).optional(),
    slideKey: z.string().min(1).max(80).optional(),
  })
  .strict();
export type StudioBridgeVisibleTarget = z.infer<typeof StudioBridgeVisibleTargetSchema>;

const StudioBridgeEnvelopeBase = {
  channel: z.literal(STUDIO_BRIDGE_CHANNEL),
  requestId: z.string().min(1).max(80).optional(),
};

/** 可视化设计台与预览 iframe 之间的强类型双向 postMessage 协议（sf-studio-v2）。 */
export const StudioBridgeMessageSchema = z.discriminatedUnion("type", [
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:ready"),
      capabilities: z.array(z.string().min(1).max(40)).max(20).optional(),
      targetsCount: z.number().int().nonnegative().optional(),
      route: z.string().startsWith("/").max(200).optional(),
      locale: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).optional(),
      activeSlideId: z.string().max(80).nullable().optional(),
      visibleTargets: z.array(StudioBridgeVisibleTargetSchema).max(200).optional(),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:select"),
      target: StudioTargetDescriptorSchema.nullable(),
      ancestors: z.array(StudioTargetDescriptorSchema).max(12).optional(),
      rect: StudioBridgeRectSchema.optional(),
      activeSlideId: z.string().max(80).nullable().optional(),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:quick-action"),
      action: StudioBridgeQuickActionEnum,
      target: StudioTargetDescriptorSchema,
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:route-changed"),
      route: z.string().startsWith("/").max(200),
      locale: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).optional(),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:capture-result"),
      targetId: z.string().min(1).max(160),
      rect: StudioBridgeRectSchema.optional(),
      computedTokens: z.record(z.string().max(60), z.string().max(240)).optional(),
      domSnippet: z.string().max(4000).optional(),
      screenshotBase64: z.string().max(560_000).optional(),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:set-mode"),
      mode: z.enum(["inspect", "interact"]),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:set-animations-paused"),
      paused: z.boolean(),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:highlight"),
      targetId: z.string().min(1).max(160).nullable(),
      scroll: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:set-carousel-slide"),
      blockId: z.string().min(1).max(160),
      slideId: z.string().min(1).max(80).optional(),
      slideIndex: z.number().int().nonnegative().max(10).optional(),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:optimistic-patch"),
      targetId: z.string().min(1).max(160).optional(),
      designTokens: z.lazy(() => DesignTokensSchema.partial()).optional(),
      themeOverrides: z.lazy(() => ThemeOverridesSchema).optional(),
      blockVariants: z
        .record(z.string().min(1).max(160), z.lazy(() => BlockPresentationSchema))
        .optional(),
      blockOverrides: z
        .record(z.string().min(1).max(160), z.lazy(() => BlockContentOverrideSchema))
        .optional(),
      chromeOverrides: z.lazy(() => ChromeOverridesSchema).optional(),
      hiddenBlocks: z.array(z.string().min(1).max(160)).max(40).optional(),
      sectionOrder: z.array(z.string().min(1).max(160)).max(40).optional(),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:request-capture"),
      targetId: z.string().min(1).max(160),
      includeScreenshot: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      ...StudioBridgeEnvelopeBase,
      type: z.literal("sf-studio:refresh"),
      previewUrl: z.string().startsWith("/").max(300).optional(),
      preserveTargetId: z.string().min(1).max(160).nullable().optional(),
      preserveScroll: z.boolean().optional(),
    })
    .strict(),
]);
export type StudioBridgeMessage = z.infer<typeof StudioBridgeMessageSchema>;

const SafeWorkspaceRelPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine(
    (value) => !value.includes("..") && !value.startsWith("/") && !value.startsWith("\\"),
    "仅允许工作区内相对源码路径"
  );

/** Track B 自由代码站选区源码定位作用域（供 P2 文件白名单硬锁与局部改码使用）。 */
export const ForgeTargetScopeSchema = z
  .object({
    sectionId: z.string().trim().min(1).max(120),
    filePath: SafeWorkspaceRelPathSchema,
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive().optional(),
    componentName: z.string().trim().min(1).max(80).optional(),
    ancestors: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
    domSnippet: z.string().max(4000).optional(),
    allowedFiles: z.array(SafeWorkspaceRelPathSchema).max(5).optional(),
    optionalScreenshot: z.string().max(560_000).optional(),
  })
  .strict();
export type ForgeTargetScope = z.infer<typeof ForgeTargetScopeSchema>;

/** Track B 自由代码站选区局部改码请求契约（P2 启用）。 */
export const ForgeEditRequestSchema = z
  .object({
    base_run_id: z.string().uuid().optional(),
    instruction: z.string().trim().min(2, "请描述需要修改的模块视觉或交互需求").max(800),
    target_scope: ForgeTargetScopeSchema,
    allow_page_scope: z.boolean().optional(),
    element_screenshot_base64: z.string().max(560_000).optional(),
  })
  .strict();
export type ForgeEditRequest = z.infer<typeof ForgeEditRequestSchema>;
export const ForgeUndoSchema = z.object({ action: z.literal("undo"), base_run_id: z.string().uuid() }).strict();
export const ForgeDeliverySchema = z.object({
  action: z.enum(["approve-export", "revoke-export"]), base_run_id: z.string().uuid(),
}).strict();
export type ForgeDelivery = z.infer<typeof ForgeDeliverySchema>;
export const QueueForgeEditSchema = z.object({
  action: z.literal("queue"), request: ForgeEditRequestSchema.extend({ base_run_id: z.string().uuid() }),
}).strict();
export interface ForgeEditResponse {
  run_id: string;
  preview_url: string;
  changed_files: string[];
  target_scope: ForgeTargetScope;
  warnings: string[];
}
export interface ForgeWorkspace {
  run_id: string;
  provider?: ForgeProvider;
  approved_export?: string;
  can_undo: boolean;
  active: TaskItem | null;
  changed_files: string[];
}

export interface ForgeRuntimeStatus {
  agy: boolean;
  codex: boolean;
  default_provider?: ForgeProvider;
  providers?: ForgeProvider[];
  logins?: Partial<Record<ForgeProvider, "ok" | "error" | "unchecked">>;
  database: boolean;
  redis: boolean;
  workers: number | null;
}

export const BlockForgeRequestSchema = z.object({
  action: z.literal("generate"),
  brief: z.string().trim().min(3).max(600),
  binding: z.enum(["products", "cases", "testimonials"]),
  page: z.enum(["home", "about", "contact"]),
  reference_webp: z.string().max(560000).optional(),
}).strict();
export type BlockForgeRequest = z.infer<typeof BlockForgeRequestSchema>;
export const BlockForgeActionSchema = z.union([BlockForgeRequestSchema, z.object({
  action: z.enum(["approve", "promote", "detach", "adopt"]),
  id: z.string().uuid(),
  page: z.enum(["home", "about", "contact"]).optional(),
}).strict()]);
export type BlockForgeAction = z.infer<typeof BlockForgeActionSchema>;
export interface BlockForgeEntry {
  id: string;
  shared?: boolean;
  state: "needs-human" | "pending" | "approved" | "standard";
  binding: BlockForgeRequest["binding"];
  page: BlockForgeRequest["page"];
  score?: number;
  rounds: number;
  issues: string[];
  layout?: ForgedLayout;
}
export interface BlockForgeWorkspace {
  entries: BlockForgeEntry[];
  patterns: string[];
  active: TaskItem | null;
  enabled: boolean;
}
export interface BlockForgeEvidence { screenshots: string[] }

export const OpsScheduleSchema = z.object({
  interval_hours: z.number().int().min(1).max(720),
  maintenance: z.boolean(), live: z.boolean(), lighthouse: z.boolean(),
  field_vitals: z.boolean().default(false),
  self_operate: z.boolean().default(false),
  self_operate_interval_days: z.number().int().min(1).max(90).default(7),
  max_lcp_ms: z.number().int().min(500).max(30000),
  max_inp_ms: z.number().int().min(50).max(5000).default(200),
  max_cls: z.number().min(0).max(1),
  min_accessibility: z.number().int().min(0).max(100),
}).strict();
export type OpsSchedule = z.infer<typeof OpsScheduleSchema>;
export const OpsActionSchema = z.union([
  z.object({ action: z.literal("confirm-mail"), code: z.string().trim().uuid() }).strict(),
  z.object({ action: z.literal("configure"), schedule: OpsScheduleSchema }).strict(),
  z.object({ action: z.enum(["live", "lighthouse"]) }).strict(),
]);
export type OpsAction = z.infer<typeof OpsActionSchema>;
export interface LiveReport {
  checked_at: string; release: string; ok: boolean;
  failures: string[]; inquiry: "skipped" | "verified" | "failed";
  mail: "not-configured" | "unconfirmed" | "accepted" | "confirmed" | "failed";
  probe_id?: string;
  rollback: "none" | "restored" | "no-previous" | "superseded" | "failed";
}
export interface BudgetReport {
  checked_at: string; release: string; ok: boolean;
  lcp_ms: number | null; cls: number | null; accessibility: number | null;
  failures: string[];
}
export const VitalNameSchema = z.enum(["LCP", "CLS", "INP"]);
export type VitalName = z.infer<typeof VitalNameSchema>;
export const VitalTicketSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{1,100}$/), release: z.string().uuid(),
  at: z.number().int().nonnegative(), nonce: z.string().uuid(), signature: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export type VitalTicket = z.infer<typeof VitalTicketSchema>;
export const VitalSampleSchema = z.object({
  ticket: VitalTicketSchema, name: VitalNameSchema, value: z.number().finite().nonnegative().max(3_600_000),
}).strict().refine(v => v.name === "CLS" ? v.value <= 1000 : v.value > 0);
export type VitalSample = z.infer<typeof VitalSampleSchema>;
export interface FieldVitalReading {
  name: VitalName; samples: number; p75: number | null; budget: number;
  state: "insufficient" | "within" | "over";
}
export interface FieldVitalsReport {
  release: string; days: number; minimum: number; readings: FieldVitalReading[]; checked_at: string;
}
export interface SiteOperationsSelfOperateSummary {
  last_cycle_at?: string;
  pending_count: number;
  last_error?: string;
}
export interface SiteOperations {
  schedule: OpsSchedule;
  live?: LiveReport;
  budget?: BudgetReport;
  field?: FieldVitalsReport;
  self_operate?: SiteOperationsSelfOperateSummary;
  last_run?: string;
  last_errors: string[];
  configured: { live: boolean; mail: boolean; lighthouse: boolean; field: boolean; scheduler: boolean; probe: boolean; test_mail: boolean; rollback: boolean };
  outbox: { pending: number; failed: number };
  workers: number | null;
}

/** 运营提案来源：对应现有三套建议存储。 */
export const OpsProposalSourceEnum = z.enum(["seo_fix", "article_topic", "faq_draft"]);
export type OpsProposalSource = z.infer<typeof OpsProposalSourceEnum>;

/** 风险档位：可自动执行、需管理员批准、只能人工处理。 */
export const OpsRiskTierEnum = z.enum(["auto_safe", "needs_approval", "manual_only"]);
export type OpsRiskTier = z.infer<typeof OpsRiskTierEnum>;

/** 运营提案生命周期状态。 */
export const OpsProposalStateEnum = z.enum(["pending", "applied", "dismissed", "expired"]);
export type OpsProposalState = z.infer<typeof OpsProposalStateEnum>;

/** 提案依据的信号类型；search 与 trend 为阶段 2、3 预留。 */
export const OpsSignalKindEnum = z.enum(["audit", "inquiry", "crawler", "link_check", "search", "trend"]);
export type OpsSignalKind = z.infer<typeof OpsSignalKindEnum>;

/** 单条运营提案依据信号。 */
export const OpsProposalSignalSchema = z.object({
  kind: OpsSignalKindEnum,
  detail: z.string().min(1).max(300),
}).strict();
export type OpsProposalSignal = z.infer<typeof OpsProposalSignalSchema>;

/** 运营提案批准时的观测基线指标。 */
export const OpsProposalBaselineSchema = z.object({
  seo_score: z.number(),
  crawler_hits_30d: z.number().int().nonnegative(),
  inquiries_30d: z.number().int().nonnegative(),
}).strict();
export type OpsProposalBaseline = z.infer<typeof OpsProposalBaselineSchema>;

/** 运营提案观察期复盘结论枚举。 */
export const OpsProposalOutcomeVerdictEnum = z.enum(["improved", "flat", "regressed", "insufficient_data"]);
export type OpsProposalOutcomeVerdict = z.infer<typeof OpsProposalOutcomeVerdictEnum>;

/** 运营提案观察期结束后的复盘结论。 */
export const OpsProposalOutcomeSchema = z.object({
  measured_at: z.string(),
  verdict: OpsProposalOutcomeVerdictEnum,
  detail: z.string().max(400),
}).strict();
export type OpsProposalOutcome = z.infer<typeof OpsProposalOutcomeSchema>;

/** 运营提案台账条目：只记录引用与运营元数据，建议内容留在原存储。 */
export const OpsProposalSchema = z.object({
  id: z.string().min(1).max(200),
  source: OpsProposalSourceEnum,
  source_id: z.string().min(1).max(160),
  dedupe_key: z.string().min(1).max(200),
  title: z.string().min(1).max(240),
  summary: z.string().min(1).max(800),
  signals: z.array(OpsProposalSignalSchema).max(8),
  risk_tier: OpsRiskTierEnum,
  target_route: z.string().max(240).optional(),
  state: OpsProposalStateEnum,
  first_seen_at: z.string().min(1),
  last_seen_cycle: z.string().min(1),
  decided_at: z.string().optional(),
  decided_by: z.string().optional(),
  dismiss_reason: z.string().max(300).optional(),
  effective_at: z.string().optional(),
  baseline: OpsProposalBaselineSchema.optional(),
  observe_days: z.number().int().min(7).max(90).default(28),
  outcome: OpsProposalOutcomeSchema.optional(),
}).strict();
export type OpsProposal = z.infer<typeof OpsProposalSchema>;

/** 站点自运营状态文件（self-operate/state.json）契约。 */
export const SelfOperateStateSchema = z.object({
  last_cycle_at: z.string().min(1).optional(),
  last_cycle_id: z.string().min(1).max(120).optional(),
  last_snapshot_date: z.string().min(1).max(32).optional(),
  last_error: z.string().max(500).optional(),
}).strict();
export type SelfOperateState = z.infer<typeof SelfOperateStateSchema>;

/** 单次自运营周期采集到的站点信号摘要。 */
export const SelfOperateSignalsSummarySchema = z.object({
  seo_score: z.number().min(0).max(100).optional(),
  zero_crawl_pages: z.number().int().nonnegative(),
  inquiries_30d: z.number().int().nonnegative(),
  crawler_hits_30d: z.number().int().nonnegative(),
}).strict();
export type SelfOperateSignalsSummary = z.infer<typeof SelfOperateSignalsSummarySchema>;

/** 单次自运营周期报告（self-operate/cycles/<cycle_id>.json）契约。 */
export const SelfOperateCycleReportSchema = z.object({
  cycle_id: z.string().min(1).max(120),
  started_at: z.string().min(1),
  finished_at: z.string().min(1),
  actor: z.string().min(1).max(120),
  signals_summary: SelfOperateSignalsSummarySchema,
  added: z.number().int().nonnegative(),
  continued: z.number().int().nonnegative(),
  expired: z.number().int().nonnegative(),
  total_pending: z.number().int().nonnegative(),
  model_calls: z.number().int().nonnegative(),
  quota_exhausted: z.boolean().optional(),
  errors: z.array(z.string().max(500)).max(50),
}).strict();
export type SelfOperateCycleReport = z.infer<typeof SelfOperateCycleReportSchema>;

/** 自运营管理接口可执行动作契约（立即运行、批量批准与批量否决）。 */
export const SelfOperateActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("run"),
    use_model: z.boolean().optional(),
  }).strict(),
  z.object({
    action: z.literal("approve"),
    ids: z.array(z.string().min(1).max(200)).min(1).max(100),
  }).strict(),
  z.object({
    action: z.literal("dismiss"),
    ids: z.array(z.string().min(1).max(200)).min(1).max(100),
    reason: z.string().trim().max(300).optional(),
  }).strict(),
]);
export type SelfOperateAction = z.infer<typeof SelfOperateActionSchema>;

/** 运营提案按状态汇总的计数契约。 */
export const OpsProposalCountsSchema = z.object({
  pending: z.number().int().nonnegative(),
  applied: z.number().int().nonnegative(),
  dismissed: z.number().int().nonnegative(),
  expired: z.number().int().nonnegative(),
}).strict();
export type OpsProposalCounts = z.infer<typeof OpsProposalCountsSchema>;

/** 站点自运营工作台接口响应契约。 */
export const SelfOperateWorkspaceSchema = z.object({
  slug: z.string().min(1).max(120),
  enabled: z.boolean(),
  interval_days: z.number().int().min(1).max(90),
  state: SelfOperateStateSchema,
  proposals: z.array(OpsProposalSchema),
  latest_cycle: SelfOperateCycleReportSchema.optional(),
  counts: OpsProposalCountsSchema,
}).strict();
export type SelfOperateWorkspace = z.infer<typeof SelfOperateWorkspaceSchema>;

/** 站点对话优化与选区局部改版请求契约（兼容旧 target_block_id，推荐传入结构化 target）。 */
export const SiteOptimizeRequestSchema = z.object({
  message: z.string().trim().min(2, "请描述想调整的版式或配色").max(500, "单条消息不超过 500 字"),
  /** 指定目标区块时仅对该区块执行局部 presentation Patch，不影响其余区块。 */
  target_block_id: z.string().trim().min(1).max(120).optional(),
  target_block_type: z.string().trim().min(1).max(60).optional(),
  /** 统一三层选区目标描述符（支持 chrome / 递归 block / subitem）。 */
  target: StudioTargetDescriptorSchema.optional(),
  /** 多语种修改生效范围：仅当前语言或同步全语言。 */
  locale_scope: LocaleEditScopeEnum.optional(),
  /** 是否记入租户长期偏好（重建时自动沿用），默认 true；设为 false 记作一次性微调。 */
  remember_preference: z.boolean().optional(),
  /** 可选：选中区域裁剪视觉参考图（仅在 vision_supported 为真时启用；服务端校验 WebP 魔数且解码体积 <= 400KB）。 */
  element_screenshot_base64: z.string().max(560_000).optional(),
});
export type SiteOptimizeRequest = z.infer<typeof SiteOptimizeRequestSchema>;

/** 选区局部改版请求别名（与 SiteOptimizeRequestSchema 同构）。 */
export const ScopedSiteOptimizeRequestSchema = SiteOptimizeRequestSchema;
export type ScopedSiteOptimizeRequest = SiteOptimizeRequest;

export const SiteOptimizeChangeSchema = z.object({
  field: OptimizableFieldEnum,
  before: z.string(),
  after: z.string(),
});
export type SiteOptimizeChange = z.infer<typeof SiteOptimizeChangeSchema>;

/** 单轮对话优化的落盘记录：模型解读、实际改动、质量分与问题数前后对比。 */
export const SiteOptimizeTurnSchema = z.object({
  id: z.string().uuid(),
  at: z.string().datetime(),
  actor: z.string(),
  message: z.string().max(500),
  status: z.enum(["applied", "rejected", "no-change", "undone", "failed"]),
  reply: z.string().max(300),
  changes: z.array(SiteOptimizeChangeSchema),
  ignored: z.array(z.string()),
  score_before: z.number().nullable(),
  score_after: z.number().nullable(),
  findings_before: z.number().int().min(0).nullable(),
  findings_after: z.number().int().min(0).nullable(),
  new_hard_issues: z.array(z.string()),
  warning: z.string().max(300).optional(),
  engine: z.string().optional(),
  run_id: z.string().optional(),
  build_run_id: z.string().uuid().optional(),
  /** 撤销记录指向被撤销的那一轮。 */
  undo_of: z.string().uuid().optional(),
  /** 选区局部改版的结构化字段级前后对比。 */
  diff: z.array(ScopedOptimizeDiffItemSchema).optional(),
  /** 本轮局部改版锁定的选区目标。 */
  target: StudioTargetDescriptorSchema.optional(),
  /** 本轮局部改版的多语种生效范围。 */
  locale_scope: LocaleEditScopeEnum.optional(),
});
export type SiteOptimizeTurn = z.infer<typeof SiteOptimizeTurnSchema>;

export interface SiteOptimizeHistory {
  slug: string;
  turns: SiteOptimizeTurn[];
  /** 最近一次已应用的改动可以撤销恢复到改动前。 */
  undo_turn_id: string | null;
}

/** 单次对话/选区局部优化接口的完整返回载荷。 */
export interface SiteOptimizeResult {
  turn: SiteOptimizeTurn;
  history: SiteOptimizeHistory;
  diff?: ScopedOptimizeDiffItem[];
  target?: StudioTargetDescriptor;
}

/** 画像补充事实的来源锚点：原件文件名加页码，例如「公司简介.pdf#p29」。 */
const ProfileFactSourceSchema = z.string().trim().min(3, "请填写来源（文件名#页码）").max(200);

export const ProfileTextFactSchema = z.object({
  value: z.string().trim().min(1).max(200),
  source: ProfileFactSourceSchema,
});
export type ProfileTextFact = z.infer<typeof ProfileTextFactSchema>;

export const ProfileProductNameSchema = z.object({
  zh: z.string().trim().min(1).max(120),
  en: z.string().trim().min(1).max(160),
  source: ProfileFactSourceSchema,
});
export type ProfileProductName = z.infer<typeof ProfileProductNameSchema>;

/** 读图只能确认外观类属性，面料、克重等需原件文字或人工核实的内容不在此列。 */
export const ProfileAttributeKeyEnum = z.enum(["garment", "color", "design", "collar", "sleeve"]);
export type ProfileAttributeKey = z.infer<typeof ProfileAttributeKeyEnum>;

export const ProfileProductAttributeSchema = z.object({
  key: ProfileAttributeKeyEnum,
  zh: z.string().trim().min(1).max(120),
  en: z.string().trim().min(1).max(160),
  source: ProfileFactSourceSchema,
});
export type ProfileProductAttribute = z.infer<typeof ProfileProductAttributeSchema>;

export const ProfileProductPhotoSchema = z.object({
  path: z.string().regex(/^\/media\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i, "图片路径无效"),
  source: ProfileFactSourceSchema,
});
export type ProfileProductPhoto = z.infer<typeof ProfileProductPhotoSchema>;

export const ProfileProductSpecSchema = z.object({
  label_zh: z.string().trim().min(1).max(60),
  label_en: z.string().trim().min(1).max(80),
  value: z.string().trim().min(1).max(60).regex(/\d/, "参数数值必须含数字"),
  unit: z.string().trim().max(20).optional(),
  source: ProfileFactSourceSchema,
});
export type ProfileProductSpec = z.infer<typeof ProfileProductSpecSchema>;

export const ProfileProductFactSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: ProfileProductNameSchema.optional(),
  attributes: z.array(ProfileProductAttributeSchema).max(8).optional(),
  photo: ProfileProductPhotoSchema.optional(),
  specs: z.array(ProfileProductSpecSchema).max(10).optional(),
});
export type ProfileProductFact = z.infer<typeof ProfileProductFactSchema>;

/** 管理员确认或手工填写后保存到站点档案的事实。 */
export const ProfileFactSaveRequestSchema = z.object({
  company: z.object({
    legal_name: ProfileTextFactSchema.optional(),
    email: ProfileTextFactSchema.extend({ value: z.string().trim().email("邮箱格式不正确").max(200) }).optional(),
    phone: ProfileTextFactSchema.extend({ value: z.string().trim().regex(/^\+?[\d\s()-]{6,30}$/, "电话格式不正确") }).optional(),
  }).default({}),
  products: z.array(ProfileProductFactSchema).max(200).default([]),
}).refine(
  (body) => Object.values(body.company).some(Boolean) || body.products.some((p) => p.name || p.attributes?.length || p.photo || p.specs?.length),
  "没有需要保存的事实",
);
export type ProfileFactSaveRequest = z.infer<typeof ProfileFactSaveRequestSchema>;

export interface ProfileFactSaveResult {
  saved_fields: number;
  removed_gaps: number;
  backup_file: string;
}

/** 读图范围：全部，或只重读公司信息页、产品页之一（各约 1 次模型调用）。 */
export const ProfileExtractScopeEnum = z.enum(["all", "company", "products"]);
export type ProfileExtractScope = z.infer<typeof ProfileExtractScopeEnum>;

export const ProfileExtractRequestSchema = z.object({
  scope: ProfileExtractScopeEnum.default("all"),
});
export type ProfileExtractRequest = z.infer<typeof ProfileExtractRequestSchema>;

/** AI 读图给出的待确认建议，管理员确认前不会写入档案。 */
export interface ProfileFactSuggestions {
  slug: string;
  generated_at: string;
  actor: string;
  engine: string;
  run_ids: string[];
  calls: number;
  /** 本次读图范围；只读一类时另一类沿用上次结果。 */
  scope?: ProfileExtractScope;
  company: {
    legal_name?: ProfileTextFact;
    email?: ProfileTextFact;
    phone?: ProfileTextFact;
  };
  products: Array<{
    slug: string;
    sku: string;
    name?: ProfileProductName;
    attributes: ProfileProductAttribute[];
    photo?: ProfileProductPhoto & { width: number; height: number };
  }>;
  warnings: string[];
}

export type ProfileCompletenessKey =
  | "company" | "product_names" | "product_attributes" | "product_photos" | "product_specs" | "factory_photos";

/** 资料完整度单项：完成数、目标数与在总分中的权重。 */
export interface ProfileCompletenessItem {
  key: ProfileCompletenessKey;
  label: string;
  done: number;
  total: number;
  weight: number;
}

/** 画像页产品清单：用于完整度核对与补充事实表单。 */
export interface ProfileProductRow {
  slug: string;
  sku: string;
  name_zh: string;
  name_en: string;
  name_pending: boolean;
  attributes: number;
  photo?: string;
  specs: number;
}
/** 站点建站、对话优化、读图提取或保存事实的占用状态，同一站点同一时间只允许一个任务。 */
export interface SiteJobLock {
  busy: boolean;
  kind?: "build" | "optimize" | "undo" | "extract" | "facts" | "operations" | "catalog";
  actor?: string;
  since?: string;
}

const catalogDigest = z.string().regex(/^[a-f0-9]{64}$/);
const catalogSlug = z.string().regex(/^[a-z0-9-]{1,200}$/);
const catalogLocation = z.string().trim().min(1).max(160).regex(/^[^#\u0000-\u001f\u007f]+$/);
export const CatalogUploadSchema = z.object({
  revision: catalogDigest,
  name: z.string().max(120).regex(/^(?![.\s])(?!.*[\\/:*?"<>|#\u0000-\u001f\u007f]).+\.(?:pdf|txt|csv|md|docx|xlsx|png|jpe?g|webp)$/i),
  size: z.number().int().positive().max(15 * 1024 * 1024),
}).strict();
export type CatalogUpload = z.infer<typeof CatalogUploadSchema>;
export const CatalogActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("verify"), revision: catalogDigest, product: catalogSlug, document: catalogDigest,
    location: catalogLocation, identity: z.string().trim().min(1).max(256),
    facts_checked: z.literal(true), images_checked: z.literal(true),
  }).strict(),
  z.object({ action: z.literal("withdraw"), revision: catalogDigest, product: catalogSlug }).strict(),
  z.object({ action: z.literal("reopen"), revision: catalogDigest }).strict(),
  z.object({ action: z.literal("sign"), revision: catalogDigest,
    contact_checked: z.literal(true), partners_checked: z.literal(true) }).strict(),
]);
export type CatalogAction = z.infer<typeof CatalogActionSchema>;
export const CatalogConfirmationSchema = z.object({
  product: catalogSlug, document: catalogDigest, location: catalogLocation,
  actor: z.string().min(1), checked_at: z.string().datetime(),
}).strict();
export type CatalogConfirmation = z.infer<typeof CatalogConfirmationSchema>;
export interface CatalogEvidenceFile {
  id: string;
  name: string;
  bytes: number;
  kind: "image" | "text" | "download";
}
export interface CatalogProductReview {
  product: Pick<ProductEntity, "slug" | "sku" | "categorySlug" | "names" | "summaries" | "verifiedSource" | "specs" | "attributes">;
  images: { path: string; source: string; file?: CatalogEvidenceFile }[];
  blockers: string[];
  confirmed?: CatalogConfirmation;
}
export interface CatalogReviewWorkspace {
  slug: string;
  revision: string;
  status: "unsigned" | "legacy" | "outdated" | "signed";
  documents: CatalogEvidenceFile[];
  rows: CatalogProductReview[];
  blockers: string[];
  contact: EnterpriseDossier["contact"];
  partners: NonNullable<EnterpriseDossier["partnerBrands"]>;
  signed_by?: string;
  signed_at?: string;
}

/** 企业画像页：公司信息、规模、证据覆盖、待补事实、当前版式配色与最近一次建站过程。 */
export interface EnterpriseProfile {
  slug: string;
  company: {
    legal_name: string;
    brand_name: string;
    domain: string;
    industry: string;
    locales: string[];
    default_locale: string;
    email: string;
    phone: string;
    addresses: number;
  };
  counts: {
    products: number;
    categories: number;
    specs_total: number;
    sourced_specs: number;
    products_with_photos: number;
    factory_photos: number;
    hero_photo: boolean;
    certifications: number;
    faqs: number;
  };
  /** 参数出处的原件文件名与对应条数，只给出处文件名不给原文。 */
  spec_sources: Array<{ source: string; count: number }>;
  pending_facts: string[];
  /** 资料完整度：按权重汇总的 0–100 分与各项缺口。 */
  completeness: { score: number; items: ProfileCompletenessItem[] };
  products: ProfileProductRow[];
  design: {
    candidate_run_id?: string;
    selection: StorefrontSelectionChoice | null;
    primary_color: string;
    accent_color: string;
    hero_variant: string;
    card_style: string;
    surface_mood?: string;
    density?: string;
    section_rhythm?: string;
    button_style?: string;
    media_frame?: string;
    typography_mood?: string;
    planning?: string;
    engine?: string;
    layout_editable: boolean;
  };
  build_run: SiteBuildRun | null;
  lock: SiteJobLock;
  can_manage: boolean;
}

/** 单个职责在近期建站记录中的执行统计。 */
export interface AgentRoleBuildStat {
  role: BuildRoleId;
  runs: number;
  passed: number;
  skipped: number;
  failed: number;
  rework_dispatches: number;
  open_findings: number;
  average_ms: number;
  llm_calls?: number;
}

/** Agent 架构页展示的近期真实建站统计。 */
export interface AgentBuildStats {
  runs_total: number;
  deliverable: number;
  blocked: number;
  rework_rounds_total: number;
  total_llm_calls?: number;
  active_agent_avg?: number;
  roles: AgentRoleBuildStat[];
  recent: Array<{
    slug: string;
    outcome: SiteBuildRun["outcome"];
    finished_at: string;
    rework_rounds: number;
    open_findings: number;
    total_llm_calls?: number;
    active_agent_count?: number;
    skipped_agent_count?: number;
    parallel_groups?: string[];
  }>;
}

/** 可视化设计台区块内部可选高价值子单元（如 Hero 轮播单帧 Banner 或 Bento 网格单元格）。 */
export interface DesignStudioBlockSubitem {
  subitem_id: string;
  canonical_key: string;
  subitem_type: "hero-slide" | "bento-item";
  label: string;
  slide_id?: string;
  slide_key?: string;
  order: number;
  hidden?: boolean;
  headline?: string;
  subheadline?: string;
  image_path?: string;
  cta_label?: string;
  cta_href?: string;
}

/** 可视化设计台单区块大纲项（支持递归槽位层级、留白密度与内部子单元）。 */
export interface DesignStudioBlockItem {
  block_id: string;
  canonical_key?: string;
  block_type: string;
  heading: string;
  presentation: BlockPresentation;
  density?: Density;
  local_style?: BlockLocalStyle;
  hidden: boolean;
  locked: boolean;
  allowed_variants: string[];
  custom_block_id?: string;
  parent_block_id?: string;
  slot_name?: string;
  depth?: number;
  subitems?: DesignStudioBlockSubitem[];
}

/** 可视化设计台单页大纲摘要。 */
export interface DesignStudioPageSummary {
  page_type: PageType;
  route: string;
  locale: string;
  title: string;
  blocks: DesignStudioBlockItem[];
}

/** 可视化设计台实时对比度评估结果。 */
export interface DesignStudioContrastReport {
  primary_on_white: number;
  accent_on_white: number;
  hero_ratio: number;
  pass: boolean;
  warnings: string[];
}

/** 模块积木库中文展示分类枚举（对齐可视化模块拼接工坊分组）。 */
export const ModularBlockCategoryEnum = z.enum([
  "首屏与引导",
  "信任与背书",
  "产品与转化",
  "内容与 GEO",
  "布局容器",
]);
export type ModularBlockCategory = z.infer<typeof ModularBlockCategoryEnum>;

/** 兼容旧版逻辑分类与新版模块拼接中文分类的联合类型。 */
export type DesignStudioLibraryCategory =
  | ModularBlockCategory
  | "layout"
  | "content"
  | "conversion";

/** 区块积木库微型线框缩略图标识枚举（与前端 BlockWireframeThumb 严格对齐）。 */
export const ModularBlockWireframeKindEnum = z.enum([
  "hero-split",
  "brand-logos",
  "feature-highlights",
  "category-matrix",
  "product-grid",
  "spec-table",
  "comparison-matrix",
  "factory-proof",
  "process-timeline",
  "case-studies",
  "resource-downloads",
  "testimonials",
  "media-story",
  "split-layout",
  "bento-grid",
  "topic-index",
  "article-list",
  "faq-accordion",
  "rfq-form",
]);
export type ModularBlockWireframeKind = z.infer<typeof ModularBlockWireframeKindEnum>;

/** 区块积木库支持的版式变体选项（id 与 @siteforge/blocks 的 BLOCK_VARIANT_CATALOG 严格对齐）。 */
export interface DesignStudioBlockVariantOption {
  id: string;
  label: string;
}

/** 区块积木库默认视觉表现参数（含版式变体、色调、密度、网格列数与图片画幅）。 */
export interface DesignStudioLibraryDefaultPresentation {
  variant?: string;
  tone: BlockTone;
  density: Density;
  columns?: BlockColumns;
  mediaRatio?: BlockMediaRatio;
}

/** 设计台区块库可添加项描述：仅开放当前站点有真实资料支撑的区块与受控布局容器，附完整线框与变体元数据。 */
export interface DesignStudioLibraryBlock {
  block_type: string;
  label: string;
  category: DesignStudioLibraryCategory;
  description: string;
  available: boolean;
  reason?: string;
  default_config?: Record<string, unknown>;
  wireframe_kind: ModularBlockWireframeKind;
  variants: DesignStudioBlockVariantOption[];
  default_presentation: DesignStudioLibraryDefaultPresentation;
  required?: boolean;
  can_insert_custom?: boolean;
}

/** AI 智能拼接预设标识枚举：高转化短节奏 / 采购参数优先 / B2B 旗舰标准。 */
export const DesignStudioAssemblyPresetIdEnum = z.enum([
  "high-conversion-short",
  "spec-first",
  "b2b-flagship",
]);
export type DesignStudioAssemblyPresetId = z.infer<typeof DesignStudioAssemblyPresetIdEnum>;

/** AI 智能拼接预设元数据（用于设计台与新建站点向导一键套用推荐模块组合）。 */
export interface DesignStudioAssemblyPreset {
  id: DesignStudioAssemblyPresetId;
  label: string;
  description: string;
  target_pace: string;
  sections: string[];
  hidden_block_types: string[];
  block_variants: Record<string, BlockPresentation>;
  design_tokens_patch: Partial<Pick<DesignTokens, "heroVariant" | "density" | "sectionRhythm">>;
}

/** 设计台单槽位派生图片变体元数据。 */
export const DesignStudioSlotMediaVariantSchema = z.object({
  src: z.string().min(1).max(300),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  format: z.string().max(20).optional(),
  hash: z.string().max(128).optional(),
});
export type DesignStudioSlotMediaVariant = z.infer<typeof DesignStudioSlotMediaVariantSchema>;

/** 设计台单槽位素材对照条目（原图 vs 派生图、锁定状态与补拍要求）。 */
export const DesignStudioSlotMediaItemSchema = z.object({
  slot_key: z.string().min(1).max(200),
  page: z.string().min(1).max(80),
  route: z.string().min(1).max(240),
  block_id: z.string().min(1).max(160),
  item_key: z.string().max(120).optional(),
  slot: z.string().min(1).max(80),
  action: z.enum([
    "reuse",
    "derive",
    "generate-illustration",
    "adjust-layout",
    "request-reshoot",
    "no-image",
  ]),
  provenance: z.string().max(60),
  usage: z.string().max(60),
  is_illustration: z.boolean(),
  locked: z.boolean(),
  original_asset_id: z.string().max(160).optional(),
  original_src: z.string().max(300).optional(),
  original_width: z.number().int().nonnegative().optional(),
  original_height: z.number().int().nonnegative().optional(),
  desktop: DesignStudioSlotMediaVariantSchema.optional(),
  mobile: DesignStudioSlotMediaVariantSchema.optional(),
  thumbnail: DesignStudioSlotMediaVariantSchema.optional(),
  layout_fallback: z.enum(["fit", "stack"]).optional(),
  fallback_reason: z.string().max(300).optional(),
  reshoot_spec: z.object({
    sku: z.string().max(120).optional(),
    angle: z.string().max(120),
    min_width: z.number().int().positive(),
    min_height: z.number().int().positive(),
  }).optional(),
});
export type DesignStudioSlotMediaItem = z.infer<typeof DesignStudioSlotMediaItemSchema>;

/** 设计台单槽位素材控制动作：锁定/解锁槽位、单槽位局部重做或导出补拍清单。 */
export const SlotMediaControlActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("lock-slot"),
    slot_key: z.string().min(1).max(200),
    locked: z.boolean(),
  }).strict(),
  z.object({
    action: z.literal("rework-slot"),
    slot_key: z.string().min(1).max(200),
    source_asset_path: z.string().min(1).max(300).optional(),
    focal_point: z.string().max(60).optional(),
    layout_fallback: z.enum(["fit", "stack"]).optional(),
  }).strict(),
  z.object({
    action: z.literal("export-reshoot-checklist"),
    format: z.enum(["markdown", "json"]).default("markdown"),
  }).strict(),
]);
export type SlotMediaControlAction = z.infer<typeof SlotMediaControlActionSchema>;

/** 可视化设计台完整只读/编辑状态。 */
export interface DesignStudioState {
  revision: string;
  slug: string;
  can_manage: boolean;
  layout_editable: boolean;
  candidate_run_id: string | null;
  preview_ref: string | null;
  preview_base_url: string | null;
  vision_supported: boolean;
  active_route?: string;
  available_routes?: Array<{ route: string; label: string; locale: string; page_type: string }>;
  locales: string[];
  default_locale: string;
  design_tokens: DesignTokens;
  theme_overrides: ThemeOverrides;
  block_variants: Record<string, BlockPresentation>;
  block_overrides?: Record<string, BlockContentOverride>;
  chrome_overrides?: ChromeOverrides;
  hidden_blocks: string[];
  custom_blocks: CustomBlockPlacement[];
  available_library_blocks: DesignStudioLibraryBlock[];
  library_blocks?: DesignStudioLibraryBlock[];
  assembly_presets?: DesignStudioAssemblyPreset[];
  page_layouts: Array<{ pageType: PageType; sections: string[] }>;
  pages: DesignStudioPageSummary[];
  block_variant_catalog: Record<string, string[]>;
  presets: Array<{ id: string; label: string; industry: string; tokens: DesignTokens }>;
  contrast: DesignStudioContrastReport;
  can_undo: boolean;
  score: number | null;
  slot_media?: DesignStudioSlotMediaItem[];
  locked_slots?: string[];
}

/** 单模块受控展示文案覆写（仅写入 design.json，严禁修改 dossier.json 核验事实）。 */
export const ModularBlockCopyOverrideSchema = z
  .object({
    eyebrow: z.lazy(() => LocalizedDisplayCopySchema).optional(),
    badge: z.lazy(() => LocalizedDisplayCopySchema).optional(),
    headline: z.lazy(() => LocalizedDisplayCopySchema).optional(),
    subheadline: z.lazy(() => LocalizedDisplayCopySchema).optional(),
    primaryCtaLabel: z.lazy(() => LocalizedDisplayCopySchema).optional(),
    primaryCtaHref: z.lazy(() => SafeInternalHrefSchema).optional(),
    secondaryCtaLabel: z.lazy(() => LocalizedDisplayCopySchema).optional(),
    secondaryCtaHref: z.lazy(() => SafeInternalHrefSchema).optional(),
  })
  .strict();
export type ModularBlockCopyOverride = z.infer<typeof ModularBlockCopyOverrideSchema>;

/** 模块拼接工坊结构化原子操作联合契约（插入、拖拽重排、复制、显隐、删除、样式与文案微调）。 */
export const DesignStudioModularOperationSchema = z
  .discriminatedUnion("op", [
    z
      .object({
        op: z.literal("insert"),
        page_type: z.lazy(() => PageTypeEnum).default("home"),
        block_type: z.string().trim().min(1).max(60),
        insert_index: z.number().int().min(0).max(40).optional(),
        insert_after: z.string().trim().min(1).max(160).optional(),
        placement_id: z.string().regex(/^[a-z0-9-]+$/).max(80).optional(),
        presentation: z.lazy(() => BlockPresentationSchema.strict()).optional(),
        density: z.lazy(() => DensityEnum).optional(),
        copy_override: ModularBlockCopyOverrideSchema.optional(),
        slot_blocks: z.record(z.string(), z.array(z.string().min(1).max(60)).max(6)).optional(),
        config: z.record(z.string(), z.unknown()).optional(),
      })
      .strict(),
    z
      .object({
        op: z.literal("reorder"),
        page_type: z.lazy(() => PageTypeEnum).default("home"),
        ordered_block_ids: z.array(z.string().trim().min(1).max(160)).min(1).max(40).optional(),
        from_index: z.number().int().min(0).max(40).optional(),
        to_index: z.number().int().min(0).max(40).optional(),
      })
      .strict(),
    z
      .object({
        op: z.literal("duplicate"),
        page_type: z.lazy(() => PageTypeEnum).default("home"),
        block_id: z.string().trim().min(1).max(160),
        insert_index: z.number().int().min(0).max(40).optional(),
      })
      .strict(),
    z
      .object({
        op: z.literal("toggle-visibility"),
        page_type: z.lazy(() => PageTypeEnum).default("home"),
        block_id: z.string().trim().min(1).max(160),
        hidden: z.boolean().optional(),
      })
      .strict(),
    z
      .object({
        op: z.literal("delete"),
        page_type: z.lazy(() => PageTypeEnum).default("home"),
        block_id: z.string().trim().min(1).max(160),
      })
      .strict(),
    z
      .object({
        op: z.literal("update-style"),
        page_type: z.lazy(() => PageTypeEnum).optional(),
        block_id: z.string().trim().min(1).max(160),
        presentation: z.lazy(() => BlockPresentationSchema.strict()).optional(),
        density: z.lazy(() => DensityEnum).optional(),
        copy_override: ModularBlockCopyOverrideSchema.optional(),
      })
      .strict(),
  ])
  .refine(
    (v) =>
      v.op !== "reorder" ||
      (v.ordered_block_ids !== undefined && v.ordered_block_ids.length > 0) ||
      (v.from_index !== undefined && v.to_index !== undefined),
    "重排操作需提供 ordered_block_ids 或成对的 from_index / to_index"
  );
export type DesignStudioModularOperation = z.infer<typeof DesignStudioModularOperationSchema>;

/** 管理员删除设计台非必选模块的请求契约（支持 DELETE JSON 体或查询参数）。 */
export const DesignStudioDeleteBlockRequestSchema = z
  .object({
    page_type: z.lazy(() => PageTypeEnum).default("home"),
    block_id: z.string().trim().min(1, "缺少待删除模块标识").max(160),
    base_revision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  })
  .strict();
export type DesignStudioDeleteBlockRequest = z.infer<
  typeof DesignStudioDeleteBlockRequestSchema
>;

/** 可视化设计台保存草稿时的全局令牌补丁：允许部分可选令牌传 null 以恢复自动/默认策略。 */
export const DesignStudioTokensPatchSchema = z.lazy(() =>
  DesignTokensSchema.partial()
    .extend({
      heroCarousel: z.boolean().nullable().optional(),
      headerLayout: HeaderLayoutEnum.nullable().optional(),
      footerLayout: FooterLayoutEnum.nullable().optional(),
      storefrontSkeleton: StorefrontSkeletonEnum.nullable().optional(),
      surfaceMood: SurfaceMoodEnum.nullable().optional(),
      motionProfile: z.enum(["none", "subtle", "editorial", "expressive"]).nullable().optional(),
    })
    .strict()
);
export type DesignStudioTokensPatch = z.infer<typeof DesignStudioTokensPatchSchema>;

/** 管理员在可视化设计台保存草稿并生成隔离候选的请求契约。 */
export const DesignStudioSaveRequestSchema = z.object({
  base_revision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  design_tokens: DesignStudioTokensPatchSchema.optional(),
  theme_overrides: z.lazy(() => ThemeOverridesSchema).optional(),
  block_variants: z.record(z.string().min(1).max(160), z.lazy(() => BlockPresentationSchema.strict())).optional(),
  block_densities: z.record(z.string().min(1).max(160), z.lazy(() => DensityEnum)).optional(),
  block_overrides: z.record(z.string().min(1).max(160), z.lazy(() => BlockContentOverrideSchema)).optional(),
  chrome_overrides: z.lazy(() => ChromeOverridesSchema).optional(),
  locale_scope: LocaleEditScopeEnum.optional(),
  hidden_blocks: z.array(z.string().trim().min(1).max(160)).max(40).optional(),
  custom_blocks: z.array(z.lazy(() => CustomBlockPlacementSchema)).max(20).optional(),
  page_layouts: z
    .array(
      z.object({
        pageType: z.lazy(() => PageTypeEnum),
        sections: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
      })
    )
    .max(12)
    .optional(),
  assembly_preset: DesignStudioAssemblyPresetIdEnum.optional(),
  modular_operations: z.array(DesignStudioModularOperationSchema).max(20).optional(),
}).strict();
export type DesignStudioSaveRequest = z.infer<typeof DesignStudioSaveRequestSchema>;

/** 预览凭证允许的目标标识：正式线上只读预览（"live"）或隔离候选 UUID。 */
export const StudioPreviewRunIdSchema = z.union([z.literal("live"), z.string().uuid()]);
export type StudioPreviewRunId = z.infer<typeof StudioPreviewRunIdSchema>;

/** 可视化设计台控制动作：撤销上一次设计台修改、套用 AI 智能拼接预设、刷新预览授权 Cookie 或执行单槽位素材控制。 */
export const DesignStudioActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("undo") }).strict(),
  z.object({ action: z.literal("issue-preview"), run_id: StudioPreviewRunIdSchema.optional() }).strict(),
  z
    .object({
      action: z.literal("apply-assembly-preset"),
      preset_id: DesignStudioAssemblyPresetIdEnum,
      page_type: z.lazy(() => PageTypeEnum).default("home"),
      base_revision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    })
    .strict(),
]);
export type DesignStudioAction = z.infer<typeof DesignStudioActionSchema>;

/** 设计台路由接受的全部控制动作联合契约（兼容基础动作与单槽位素材动作）。 */
export const DesignStudioControlActionSchema = z.union([
  DesignStudioActionSchema,
  SlotMediaControlActionSchema,
]);
export type DesignStudioControlAction = z.infer<typeof DesignStudioControlActionSchema>;

/** 可组合设计语法元数据：持久化色板家族、字体配对、壳层与内容驱动区块选择至 web-designer-brief.json。 */
export const DesignGrammarSchema = z.object({
  palette_family: z.string().trim().min(1).max(80).optional(),
  typography_pair: z.string().trim().min(1).max(80).optional(),
  header_layout: z.string().trim().min(1).max(60).optional(),
  footer_layout: z.string().trim().min(1).max(60).optional(),
  hero_style: z.string().trim().min(1).max(60).optional(),
  content_driven_sections: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
});
export type DesignGrammar = z.infer<typeof DesignGrammarSchema>;

/** 首席网页设计师 Agent 产出的独立整站视觉与信息架构方案。 */
export const WebDesignArchitectureSchema = z.object({
  archetype_id: z.string().min(1).max(60),
  concept_name: z.string().min(2).max(120),
  concept_tagline: z.string().min(2).max(200),
  design_thesis: z.string().min(10).max(600),
  layout_rationale: z.string().min(6).max(400),
  color_rationale: z.string().min(6).max(400),
  typography: z.object({
    heading_font: z.string().min(1).max(60),
    body_font: z.string().min(1).max(60),
    cjk_font: z.string().min(1).max(60),
    mono_font: z.string().max(60).optional(),
  }),
  design_tokens: z.lazy(() => DesignTokensSchema),
  navigation_strategy: z.object({
    industry_pages: z.array(z.lazy(() => IndustryPageKindEnum)).max(3),
    enable_faq_page: z.boolean(),
    nav_preview: z.array(z.string().min(1).max(40)).min(3).max(8),
    rationale: z.string().min(6).max(320),
  }),
  home_architecture: z.object({
    sections: z.array(z.string().min(1).max(80)).min(4).max(12),
    hidden_blocks: z.array(z.string().min(1).max(80)).max(20),
    custom_blocks: z.array(z.lazy(() => CustomBlockPlacementSchema)).max(8),
    block_variants: z.record(z.string(), z.lazy(() => BlockPresentationSchema)),
    narrative_steps: z.array(
      z.object({
        title: z.string().min(1).max(80),
        block_type: z.string().min(1).max(80),
        note: z.string().min(1).max(240),
      })
    ).min(3).max(12),
  }),
  inner_page_notes: z.object({
    about: z.string().min(4).max(260),
    topic: z.string().min(4).max(260),
    product_detail: z.string().min(4).max(260),
  }),
  inner_page_layouts: z.record(z.string().min(1), z.lazy(() => InnerPageLayoutSchema)).optional(),
  design_grammar: DesignGrammarSchema.optional(),
  engine: z.enum(["llm", "creative-director"]),
  variation_index: z.number().int().min(0).max(20),
  brief_used: z.string().max(600).optional(),
});
export type WebDesignArchitecture = z.infer<typeof WebDesignArchitectureSchema>;

/** 触发首席网页设计师 Agent 实时构思整站架构的请求契约。 */
export const WebDesignArchitectRequestSchema = z.object({
  slug: z.string().max(80).optional(),
  brand_en: z.string().max(160).optional(),
  brand_zh: z.string().max(160).optional(),
  industry: z.lazy(() => IndustryKindEnum).optional(),
  locales: z.array(z.enum(["en", "zh", "vi"])).optional(),
  design_brief: z.string().trim().max(600).optional(),
  variation_index: z.number().int().min(0).max(20).default(0),
  primary_color: HexColor.optional(),
  accent_color: HexColor.optional(),
  materials: z.lazy(() => MaterialsDraftSchema).optional(),
}).strict();
export type WebDesignArchitectRequest = z.infer<typeof WebDesignArchitectRequestSchema>;

const AdminLocaleKeySchema = z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/);

/** AI 自主策划的文章选题建议校验契约。 */
export const ArticleTopicSuggestionSchema = z
  .object({
    id: z.string().min(1).max(80),
    topic: z.string().trim().min(1).max(240),
    angle: z.string().trim().min(1).max(400),
    target_keyword: z.string().trim().min(1).max(160),
    recommended_layout: z.lazy(() => ArticleLayoutEnum),
    category: z.string().trim().min(1).max(60),
    related_product_slugs: z.array(z.string().min(1).max(120)).max(6),
    origin: z.lazy(() => ArticleOriginEnum),
    origin_ref: z.string().trim().max(200).optional(),
    reason: z.string().trim().min(1).max(400),
  })
  .strict();

/** AI 自主策划的文章选题建议条目。 */
export interface ArticleTopicSuggestion {
  id: string;
  topic: string;
  angle: string;
  target_keyword: string;
  recommended_layout: ArticleLayout;
  category: string;
  related_product_slugs: string[];
  origin: ArticleOrigin;
  origin_ref?: string;
  reason: string;
}

/** 站点自主文章工作台只读与管理响应载荷。 */
export interface SiteArticlesWorkspaceResponse {
  site_slug: string;
  locales: string[];
  default_locale: string;
  articles: SiteArticle[];
  published_count: number;
  draft_count: number;
  topics: ArticleTopicSuggestion[];
  can_manage: boolean;
}

/** 触发 AI 按站点核验事实自主生成并排版多语种文章的请求契约。 */
export const ArticleGenerateRequestSchema = z
  .object({
    action: z.literal("generate"),
    topic: z.string().trim().min(2).max(240),
    angle: z.string().trim().max(400).optional(),
    category: z.string().trim().max(60).optional(),
    layout: z.lazy(() => ArticleLayoutEnum).optional(),
    related_product_slugs: z.array(z.string().min(1).max(120)).max(6).optional(),
    origin: z.lazy(() => ArticleOriginEnum).optional(),
    origin_ref: z.string().trim().max(200).optional(),
  })
  .strict();
export type ArticleGenerateRequest = z.infer<typeof ArticleGenerateRequestSchema>;

/** 请求 AI 结合产品目录、询盘热点与 SEO 缺口推荐文章选题的请求契约。 */
export const ArticleSuggestTopicsRequestSchema = z
  .object({
    action: z.literal("suggest_topics"),
    focus: z.string().trim().max(200).optional(),
  })
  .strict();
export type ArticleSuggestTopicsRequest = z.infer<
  typeof ArticleSuggestTopicsRequestSchema
>;

/** 手工创建文章草稿（支持完整 SiteArticle 或由服务端补齐标识与时间戳的草稿输入）。 */
export const ArticleCreateRequestSchema = z
  .object({
    action: z.literal("create"),
    article: z.lazy(() =>
      SiteArticleSchema.partial({
        id: true,
        status: true,
        tags: true,
        locales: true,
        relatedProductSlugs: true,
        sourceRefs: true,
        origin: true,
        readingMinutes: true,
        authorName: true,
        createdAt: true,
        updatedAt: true,
      }).strict()
    ),
  })
  .strict();
export type ArticleCreateRequest = z.infer<typeof ArticleCreateRequestSchema>;

/** 文章集合接口联合动作契约（AI 生成、选题推荐或手工创建）。 */
export const ArticleCollectionActionSchema = z.discriminatedUnion("action", [
  ArticleGenerateRequestSchema,
  ArticleSuggestTopicsRequestSchema,
  ArticleCreateRequestSchema,
]);
export type ArticleCollectionAction = z.infer<typeof ArticleCollectionActionSchema>;

/** 编辑单篇文章内容、元数据与自主排版的请求契约。 */
export const ArticleUpdateRequestSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120).optional(),
    layout: z.lazy(() => ArticleLayoutEnum).optional(),
    category: z.string().trim().min(1).max(60).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
    locales: z.array(AdminLocaleKeySchema).min(1).optional(),
    title: z.lazy(() => LocalizedDisplayCopySchema).optional(),
    summary: z
      .record(AdminLocaleKeySchema, z.string().trim().min(1).max(500))
      .optional(),
    seoTitle: z.lazy(() => LocalizedDisplayCopySchema).optional(),
    seoDescription: z
      .record(AdminLocaleKeySchema, z.string().trim().min(1).max(320))
      .optional(),
    coverImage: z.lazy(() => VerifiedMediaPathSchema).optional(),
    sections: z.array(z.lazy(() => ArticleSectionSchema)).min(1).max(10).optional(),
    faqs: z.array(z.lazy(() => ArticleFaqItemSchema)).max(8).optional(),
    relatedProductSlugs: z.array(z.string().min(1).max(120)).max(6).optional(),
    sourceRefs: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    origin: z.lazy(() => ArticleOriginEnum).optional(),
    originRef: z.string().trim().max(200).optional(),
    readingMinutes: z.number().int().min(1).max(60).optional(),
    authorName: z.string().trim().min(1).max(80).optional(),
  })
  .strict()
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    "请至少提供一项待更新的文章字段"
  );
export type ArticleUpdateRequest = z.infer<typeof ArticleUpdateRequestSchema>;

/** 文章发布、下线或归档动作契约。 */
export const ArticlePublishActionSchema = z
  .object({
    action: z.enum(["publish", "unpublish", "archive"]),
  })
  .strict();
export type ArticlePublishAction = z.infer<typeof ArticlePublishActionSchema>;

/** 文章创建、更新、发布或下线后的响应载荷。 */
export interface ArticleMutationResponse {
  article: SiteArticle;
  live_updated?: boolean;
  published_release_id?: string;
  articles_url?: string;
  article_url?: string;
}

/** SEO/GEO 自主修复建议类别枚举。 */
export const SeoFixProposalKindEnum = z.enum([
  "faq_coverage",
  "meta_and_copy",
  "internal_link",
  "article_topic",
  "media_alt_hint",
]);
export type SeoFixProposalKind = z.infer<typeof SeoFixProposalKindEnum>;

/** SEO/GEO 自主修复建议处理状态枚举。 */
export const SeoFixProposalStatusEnum = z.enum([
  "pending",
  "applied",
  "dismissed",
]);
export type SeoFixProposalStatus = z.infer<typeof SeoFixProposalStatusEnum>;

/** SEO/GEO 修复建议严重等级枚举。 */
export const SeoFixProposalSeverityEnum = z.enum([
  "blocker",
  "warning",
  "opportunity",
]);
export type SeoFixProposalSeverity = z.infer<typeof SeoFixProposalSeverityEnum>;

/** 按修复类别判别的可执行 SEO/GEO 修复载荷联合契约。 */
export const SeoFixPayloadSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("faq_coverage"),
      product_slug: z.string().min(1).max(120),
      question: z.record(z.string(), z.string()),
      answer: z.record(z.string(), z.string()),
      source_ref: z.string().min(1).max(200),
    })
    .strict(),
  z
    .object({
      kind: z.literal("meta_and_copy"),
      target_scope: z
        .enum(["value_proposition", "block_override", "section_copy"])
        .optional(),
      canonical_key: z.string().min(1).max(160).optional(),
      headline: z.record(z.string(), z.string()).optional(),
      subheadline: z.record(z.string(), z.string()).optional(),
      eyebrow: z.record(z.string(), z.string()).optional(),
      fluff_terms: z.array(z.string().min(1).max(80)).max(20).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("internal_link"),
      canonical_key: z.string().min(1).max(160),
      cta_slot: z.enum(["primary", "secondary", "footer"]).optional(),
      current_href: z.string().max(240).optional(),
      suggested_href: z.lazy(() => SafeInternalHrefSchema),
      suggested_label: z.record(z.string(), z.string()).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("article_topic"),
      topic: z.string().min(1).max(240),
      angle: z.string().min(1).max(400),
      target_keyword: z.string().min(1).max(160),
      recommended_layout: z.lazy(() => ArticleLayoutEnum),
      category: z.string().min(1).max(60),
      related_product_slugs: z.array(z.string().min(1).max(120)).max(6),
      origin_ref: z.string().max(200).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("media_alt_hint"),
      asset_path: z.string().min(1).max(240),
      media_owner: z.enum(["hero", "factory", "product"]),
      product_slug: z.string().min(1).max(120).optional(),
      current_alt: z.record(z.string(), z.string()).optional(),
      suggested_alt: z.record(z.string(), z.string()),
    })
    .strict(),
]);
export type SeoFixPayload = z.infer<typeof SeoFixPayloadSchema>;

/** 单条可执行 SEO/GEO 诊断修复建议校验契约。 */
export const SeoFixProposalItemSchema = z
  .object({
    id: z.string().min(1).max(120),
    kind: SeoFixProposalKindEnum,
    status: SeoFixProposalStatusEnum,
    severity: SeoFixProposalSeverityEnum,
    layer: z.string().min(1).max(80),
    title: z.string().min(1).max(240),
    description: z.string().min(1).max(800),
    expected_impact: z.string().min(1).max(300),
    target_label: z.string().min(1).max(200),
    target_route: z.string().max(240).optional(),
    before_preview: z.string().max(600).optional(),
    after_preview: z.string().max(600).optional(),
    auto_applicable: z.boolean(),
    payload: SeoFixPayloadSchema,
    created_at: z.string().min(1),
    applied_at: z.string().min(1).optional(),
    dismissed_at: z.string().min(1).optional(),
  })
  .strict();

/** 单条可执行 SEO/GEO 诊断修复建议条目。 */
export interface SeoFixProposalItem {
  id: string;
  kind: SeoFixProposalKind;
  status: SeoFixProposalStatus;
  severity: SeoFixProposalSeverity;
  layer: string;
  title: string;
  description: string;
  expected_impact: string;
  target_label: string;
  target_route?: string;
  before_preview?: string;
  after_preview?: string;
  auto_applicable: boolean;
  payload: SeoFixPayload;
  created_at: string;
  applied_at?: string;
  dismissed_at?: string;
}

/** SEO/GEO 自主修复建议工作台响应载荷。 */
export interface SeoFixWorkspaceResponse {
  site_slug: string;
  overall_score: number;
  layer_scores: Record<string, number>;
  blockers_count: number;
  warnings_count: number;
  proposals: SeoFixProposalItem[];
  last_generated_at?: string;
  can_manage: boolean;
}

/** 应用单条 SEO/GEO 修复建议前允许的人工微调覆写契约。 */
export const SeoFixOverrideSchema = z
  .object({
    headline: z.record(z.string(), z.string()).optional(),
    subheadline: z.record(z.string(), z.string()).optional(),
    ctaHref: z.string().optional(),
    question: z.record(z.string(), z.string()).optional(),
    answer: z.record(z.string(), z.string()).optional(),
  })
  .strict();
export type SeoFixOverride = z.infer<typeof SeoFixOverrideSchema>;

/** SEO/GEO 自主诊断修复动作契约（生成建议、批量应用与忽略）。 */
export const SeoFixActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate") }).strict(),
  z
    .object({
      action: z.literal("apply"),
      proposal_ids: z.array(z.string().min(1)).min(1).max(30),
      overrides: z.record(z.string(), SeoFixOverrideSchema).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("dismiss"),
      proposal_ids: z.array(z.string().min(1)).min(1).max(30),
    })
    .strict(),
]);
export type SeoFixAction = z.infer<typeof SeoFixActionSchema>;

/** 批量应用 SEO/GEO 修复建议后的得分变化与热发布回执。 */
export interface SeoFixApplyResult {
  applied_ids: string[];
  skipped_ids: string[];
  before_score: number;
  after_score: number;
  layer_deltas: Record<string, number>;
  live_updated: boolean;
  published_release_id?: string;
  workspace: SeoFixWorkspaceResponse;
}

/**
 * 8 层 GEO & SEO 评测体系、5 阶段站点生命周期、爬虫分流策略与站点数据看板共享契约
 */

/** GEO & SEO 八层评测层级编号枚举。 */
export const SeoLayerIdEnum = z.enum([
  "L1",
  "L2",
  "L3",
  "L4",
  "L5",
  "L6",
  "L7",
  "L8",
]);
export type SeoLayerId = z.infer<typeof SeoLayerIdEnum>;

/** 站点 5 阶段增长生命周期状态枚举。 */
export const SiteLifecycleStageEnum = z.enum([
  "L1_COLD_START",
  "L2_CLIMB",
  "L3_AUTHORITY",
  "L4_MATURE",
  "L5_RECOVERY",
]);
export type SiteLifecycleStage = z.infer<typeof SiteLifecycleStageEnum>;

/** 站点生命周期阶段画像、禁区红线、晋级标准与 IndexNow 推送配额。 */
export const SiteLifecycleStateSchema = z.object({
  stage: SiteLifecycleStageEnum,
  label: z.string(),
  domainAgeDays: z.number().int().nonnegative(),
  indexedPagesEstimate: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
  seoFocus: z.string(),
  geoFocus: z.string(),
  forbiddenRedlines: z.array(z.string()),
  graduationCriteria: z.array(z.string()),
  indexNowQuota: z.object({
    initialMax: z.number().int().nonnegative(),
    dailyMax: z.number().int().nonnegative(),
    pushedToday: z.number().int().nonnegative(),
  }),
});
export type SiteLifecycleState = z.infer<typeof SiteLifecycleStateSchema>;

/** 单个 GEO/SEO 评测层级（L1–L8）的得分、门禁与权重汇总。 */
export const SeoLayerSummarySchema = z.object({
  id: SeoLayerIdEnum,
  name: z.string(),
  weight: z.number().min(0).max(100),
  score: z.number().min(0).max(100),
  passedCount: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  blockerCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  gateSummary: z.string(),
  gatePassed: z.boolean(),
  activeRules: z.array(z.string()).optional(),
});
export type SeoLayerSummary = z.infer<typeof SeoLayerSummarySchema>;

/** 单个 L1–L8 自动化探针的检测结果与修复建议。 */
export const SeoProbeResultSchema = z.object({
  id: z.string(),
  layer: SeoLayerIdEnum,
  impact: z.enum(["high", "medium", "low"]),
  weightPoints: z.number().nonnegative(),
  priority: z.string(),
  owner: z.string(),
  title: z.string(),
  status: z.enum(["pass", "warning", "fail", "not_applicable"]),
  evidence: z.string().optional(),
  coverage: z.object({
    checked: z.number().int().nonnegative(),
    passed: z.number().int().nonnegative(),
    unit: z.enum(["page", "cta", "form"]),
  }).optional(),
  remediation: z.string(),
  urlOrFile: z.string().optional(),
  ruleRef: z.string().optional(),
});
export type SeoProbeResult = z.infer<typeof SeoProbeResultSchema>;

/** 核心合规条款（RULE-2026-001 / RULE-2026-007）的核验状态。 */
export const SeoActiveRuleCheckSchema = z.object({
  id: z.enum(["RULE-2026-001", "RULE-2026-007"]),
  layer: z.literal("L2"),
  status: z.enum(["compliant", "warning", "violation"]),
  summary: z.string(),
});
export type SeoActiveRuleCheck = z.infer<typeof SeoActiveRuleCheckSchema>;

/** 完整的 L1–L8 八层加权 GEO & SEO 综合体检报告。 */
export const SeoEightLayerReportSchema = z.object({
  auditedAt: z.string(),
  tenantId: z.string(),
  weightedScore: z.number().min(0).max(100),
  grade: z.enum(["S", "A", "B", "C", "D"]),
  layers: z.array(SeoLayerSummarySchema),
  probes: z.array(SeoProbeResultSchema),
  activeRules: z.array(SeoActiveRuleCheckSchema),
  lifecycle: SiteLifecycleStateSchema,
});
export type SeoEightLayerReport = z.infer<typeof SeoEightLayerReportSchema>;

/** 站点爬虫分流与 AI 训练准入策略配置（保护检索/引用与 OpenAI 实时/广告通道常开）。 */
export const BotCrawlPolicySchema = z.object({
  allowGoogleExtended: z.boolean(),
  allowGptBot: z.boolean(),
  allowClaudeBot: z.boolean(),
  allowApplebotExtended: z.boolean(),
  allowCcBot: z.boolean(),
  allowBytespider: z.boolean(),
  oaiSearchBotAllowed: z.literal(true),
  oaiAdsBotAllowed: z.literal(true),
  updatedAt: z.string(),
  updatedBy: z.string().optional(),
  lastRobotsSnapshot: z.string().optional(),
});
export type BotCrawlPolicy = z.infer<typeof BotCrawlPolicySchema>;

/** 更新站点爬虫分流策略、生命周期阶段覆盖及负面边界声明的请求契约。 */
export const UpdateBotPolicyRequestSchema = z
  .object({
    allow_google_extended: z.boolean().optional(),
    allow_gpt_bot: z.boolean().optional(),
    allow_claude_bot: z.boolean().optional(),
    allow_applebot_extended: z.boolean().optional(),
    allow_cc_bot: z.boolean().optional(),
    allow_bytespider: z.boolean().optional(),
    lifecycle_stage_override: z
      .union([SiteLifecycleStageEnum, z.literal("auto")])
      .optional(),
    negative_scope_exclusions: z
      .array(z.string().trim().min(1).max(200))
      .max(20)
      .optional(),
    tax_id: z.string().trim().max(80).optional(),
  })
  .strict();
export type UpdateBotPolicyRequest = z.infer<typeof UpdateBotPolicyRequestSchema>;

/** 站点拓扑图中单个页面节点的深度、内链与技术健康指标。 */
export const SiteStructureNodeSchema = z.object({
  path: z.string(),
  locale: z.string(),
  pageType: z.string(),
  title: z.string(),
  depth: z.number().int(),
  inboundLinks: z.number().int().nonnegative(),
  outboundLinks: z.number().int().nonnegative(),
  wordCount: z.number().int().nonnegative(),
  hasH1: z.boolean(),
  canonicalSelfRef: z.boolean(),
  hreflangCount: z.number().int().nonnegative(),
  isOrphan: z.boolean(),
});
export type SiteStructureNode = z.infer<typeof SiteStructureNodeSchema>;

/** 整站信息架构、点击深度（BFS）、孤岛页、内链与商业骨架诊断报告。 */
export const SiteStructureReportSchema = z.object({
  tenantId: z.string(),
  auditedAt: z.string(),
  totalPages: z.number().int().nonnegative(),
  maxDepth: z.number().int().nonnegative(),
  orphanPages: z.array(z.string()),
  deepPages: z.array(z.string()),
  avgInboundLinks: z.number().nonnegative(),
  mainBodyLinkDensity: z.number().nonnegative(),
  weakAnchorRatio: z.number().min(0).max(1),
  hreflangReciprocalRate: z.number().min(0).max(1),
  canonicalSelfRefRate: z.number().min(0).max(1),
  commercialPageTypes: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      count: z.number().int().nonnegative(),
      healthy: z.boolean(),
    })
  ),
  facetedGuardActive: z.boolean(),
  discontinuedRedirects: z.array(
    z.object({
      oldPath: z.string(),
      replacementPath: z.string(),
      status: z.enum(["200-notice", "301"]),
    })
  ),
  nodes: z.array(SiteStructureNodeSchema),
  recommendations: z.array(
    z.object({
      id: z.string(),
      severity: z.enum(["blocker", "warning", "opportunity"]),
      title: z.string(),
      detail: z.string(),
      actionTab: z.string().optional(),
    })
  ),
});
export type SiteStructureReport = z.infer<typeof SiteStructureReportSchema>;

/** 访问客户端分层：搜索引用爬虫、OpenAI 实时/广告爬虫、AI 训练爬虫或普通人类访客。 */
export const BotTierEnum = z.enum([
  "search_citation",
  "openai_live_ads",
  "ai_training",
  "human",
]);
export type BotTier = z.infer<typeof BotTierEnum>;

/** 按自然日汇总的站点爬虫与人工抓取桶。 */
export const DailyCrawlerBucketSchema = z.object({
  date: z.string(),
  totalHits: z.number().int().nonnegative(),
  botHits: z.number().int().nonnegative(),
  searchCitationHits: z.number().int().nonnegative(),
  openaiLiveAdsHits: z.number().int().nonnegative(),
  aiTrainingHits: z.number().int().nonnegative(),
  humanHits: z.number().int().nonnegative(),
  status2xx: z.number().int().nonnegative(),
  status3xx: z.number().int().nonnegative(),
  status4xx: z.number().int().nonnegative(),
  status5xx: z.number().int().nonnegative(),
  avgTtfbMs: z.number().nonnegative(),
  byBot: z.record(z.string(), z.number().int().nonnegative()),
});
export type DailyCrawlerBucket = z.infer<typeof DailyCrawlerBucketSchema>;

/** 按自然日留存的八层 SEO/GEO 趋势快照。 */
export const DailySeoSnapshotSchema = z.object({
  date: z.string(),
  overallScore: z.number().min(0).max(100),
  layerScores: z.record(SeoLayerIdEnum, z.number().min(0).max(100)),
  blockerCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  pagesCount: z.number().int().nonnegative(),
  avgTtfbMs: z.number().nonnegative().optional(),
  inquiriesCount: z.number().int().nonnegative(),
  aiAttributedInquiries: z.number().int().nonnegative(),
});
export type DailySeoSnapshot = z.infer<typeof DailySeoSnapshotSchema>;

/** 单条实时爬虫访问或探针拨测事件记录。 */
export const CrawlerEventRecordSchema = z.object({
  at: z.string(),
  bot: z.string(),
  tier: BotTierEnum,
  path: z.string(),
  status: z.number().int(),
  ttfbMs: z.number().nonnegative(),
  source: z.enum(["live_traffic", "probe"]),
});
export type CrawlerEventRecord = z.infer<typeof CrawlerEventRecordSchema>;

/** 站点数据看板各数据源的接入与采集状态，用于区分「未接入 / 未采集」与真实的 0。 */
export interface SiteAnalyticsDataSources {
  timezone: "UTC";
  telemetry: {
    collected: boolean;
    firstDate?: string;
    lastRecordedAt?: string;
    probeEventsLast48h: number;
  };
  searchConsole: {
    connected: boolean;
  };
  inquiries: {
    storeExists: boolean;
    lastReceivedAt?: string;
  };
  liveCheck: {
    configured: boolean;
    scheduled: boolean;
    intervalHours?: number;
    windowTotal: number;
    windowPassed: number;
    last?: {
      checkedAt: string;
      ok: boolean;
      failures: string[];
    };
  };
  fieldVitals: {
    state: "not_configured" | "insufficient" | "ok";
    samples: number;
    minimum: number;
    overBudget: VitalName[];
  };
}

/** 按自然月聚合的站点爬虫与个人访问趋势桶。 */
export const MonthlyCrawlerBucketSchema = z.object({
  month: z.string(),
  totalHits: z.number().int().nonnegative(),
  botHits: z.number().int().nonnegative(),
  searchCitationHits: z.number().int().nonnegative(),
  openaiLiveAdsHits: z.number().int().nonnegative(),
  aiTrainingHits: z.number().int().nonnegative(),
  humanHits: z.number().int().nonnegative(),
  avgTtfbMs: z.number().nonnegative(),
  collectedDays: z.number().int().nonnegative(),
});
export type MonthlyCrawlerBucket = z.infer<typeof MonthlyCrawlerBucketSchema>;

/** 站点全生命周期历史进程分类枚举。 */
export const SiteHistoryCategoryEnum = z.enum([
  "release",
  "seo",
  "content",
  "traffic",
  "ops",
]);
export type SiteHistoryCategory = z.infer<typeof SiteHistoryCategoryEnum>;

/** 站点历史进程底层真实数据来源枚举。 */
export const SiteHistorySourceEnum = z.enum([
  "deployment",
  "build",
  "seo",
  "article",
  "faq",
  "crawler",
  "live_check",
  "policy",
  "maintenance",
  "inquiry",
]);
export type SiteHistorySource = z.infer<typeof SiteHistorySourceEnum>;

/** 历史进程节点附带的前后量化对比胶囊。 */
export interface SiteHistoryDiffItem {
  label: string;
  tone: "good" | "warn" | "neutral";
}

/** 站点从首次发布至今的单条真实历史进程记录。 */
export interface SiteHistoryEvent {
  id: string;
  at: string;
  date: string;
  category: SiteHistoryCategory;
  source: SiteHistorySource;
  version?: string;
  title: string;
  summary: string;
  actor: string;
  diffs: SiteHistoryDiffItem[];
  routes?: string[];
  evidence?: string;
  releaseId?: string;
  isCurrentRelease?: boolean;
}

/** 站点从发布到现在的全生命周期历史汇总。 */
export interface SiteHistorySummary {
  publishedAt: string | null;
  firstEventAt: string | null;
  runningDays: number;
  currentReleaseId?: string;
  currentVersionLabel?: string;
  releasesCount: number;
  rollbacksCount: number;
  scoreFrom?: number;
  scoreNow: number;
  pagesFrom?: number;
  pagesNow: number;
  totalEvents: number;
  events: SiteHistoryEvent[];
}

/** 站点全生命周期单自然日综合指标点（融合爬虫、服务运行与当日事件索引）。 */
export const SiteLifecycleDayPointSchema = z.object({
  date: z.string(),
  trafficCollected: z.boolean(),
  totalHits: z.number().int().nonnegative(),
  botHits: z.number().int().nonnegative(),
  searchCitationHits: z.number().int().nonnegative(),
  openaiLiveAdsHits: z.number().int().nonnegative(),
  aiTrainingHits: z.number().int().nonnegative(),
  humanHits: z.number().int().nonnegative(),
  avgTtfbMs: z.number().nonnegative().nullable(),
  status2xx: z.number().int().nonnegative(),
  status3xx: z.number().int().nonnegative(),
  status4xx: z.number().int().nonnegative(),
  status5xx: z.number().int().nonnegative(),
  httpSuccessRate: z.number().min(0).max(100).nullable(),
  liveCheckTotal: z.number().int().nonnegative(),
  liveCheckPassed: z.number().int().nonnegative(),
  liveCheckFailed: z.number().int().nonnegative(),
  seoScore: z.number().min(0).max(100).nullable(),
  seoBlockers: z.number().int().nonnegative().nullable(),
  pagesCount: z.number().int().nonnegative().nullable(),
  inquiriesCount: z.number().int().nonnegative(),
  aiInquiriesCount: z.number().int().nonnegative(),
  eventIds: z.array(z.string()),
});
export type SiteLifecycleDayPoint = z.infer<typeof SiteLifecycleDayPointSchema>;

/** 站点从发布/建站起点至今的全生命周期综合折线载荷。 */
export interface SiteLifecycleTimeline {
  originDate: string;
  endDate: string;
  totalDays: number;
  defaultGranularity: "day" | "week" | "month";
  daily: SiteLifecycleDayPoint[];
}

/** 站点维护中心「站点数据看板」统一响应载荷。 */
export interface SiteAnalyticsDashboardResponse {
  slug: string;
  days: number;
  generatedAt: string;
  lifecycle: SiteLifecycleState;
  botPolicy: BotCrawlPolicy;
  eightLayer: SeoEightLayerReport;
  structure: SiteStructureReport;
  dailyCrawlers: DailyCrawlerBucket[];
  monthlyCrawlers: MonthlyCrawlerBucket[];
  dailySeo: DailySeoSnapshot[];
  topCrawledPaths: Array<{
    path: string;
    hits: number;
    lastCrawledAt: string;
    bots: string[];
  }>;
  zeroCrawlPages: string[];
  zeroCrawlPageTotal: number;
  recentBotEvents: CrawlerEventRecord[];
  inquiryAttribution: {
    total: number;
    last30d: number;
    bySource: Array<{
      source: string;
      label: string;
      count: number;
      count30d?: number;
      share: number;
    }>;
  };
  fieldVitals?: {
    lcpP75Ms?: number;
    inpP75Ms?: number;
    clsP75?: number;
    sampleCount: number;
  };
  history: SiteHistorySummary;
  lifecycleTimeline: SiteLifecycleTimeline;
  dataSources: SiteAnalyticsDataSources;
}

/**
 * AI 站点运营指挥塔（Mission Control）共享契约：5 专家多 Agent 协同、自主度模式、证据优先 HITL 拍板与对话派单
 */

/** 站点 AI 运营自主度模式：仅提议、半托管（人工拍板）与全自动。 */
export const MaintenanceAutonomyModeEnum = z.enum([
  "suggest",
  "copilot",
  "autopilot",
]);
export type MaintenanceAutonomyMode = z.infer<
  typeof MaintenanceAutonomyModeEnum
>;

/** 站点运营指挥塔 5 位 AI 专员标识枚举。 */
export const MaintenanceSpecialistIdEnum = z.enum([
  "seo",
  "design",
  "struct",
  "writer",
  "bot",
]);
export type MaintenanceSpecialistId = z.infer<
  typeof MaintenanceSpecialistIdEnum
>;

/** 指挥塔内可一键展开的 7 大专项工作区模块枚举。 */
export const MaintenanceDrawerModuleEnum = z.enum([
  "analytics",
  "studio",
  "seo-geo",
  "structure",
  "articles",
  "flywheel",
  "self-operate",
]);
export type MaintenanceDrawerModule = z.infer<
  typeof MaintenanceDrawerModuleEnum
>;

/** 指挥塔拍板台与派单可执行动作类型枚举。 */
export const CopilotActionKindEnum = z.enum([
  "run_probe",
  "apply_seo_fix",
  "approve_proposal",
  "dismiss_proposal",
  "toggle_bot_policy",
  "run_self_operate",
  "open_module",
  "undo_last",
]);
export type CopilotActionKind = z.infer<typeof CopilotActionKindEnum>;

/** 单个 AI 运维专员的实时工作状态、指标摘要与证据清单。 */
export const SpecialistAgentStateSchema = z.object({
  id: MaintenanceSpecialistIdEnum,
  name: z.string(),
  roleTitle: z.string(),
  status: z.enum(["active", "working", "attention", "idle"]),
  statusLabel: z.string(),
  headline: z.string(),
  metricText: z.string(),
  pendingCount: z.number().int().nonnegative(),
  targetModule: MaintenanceDrawerModuleEnum,
  evidence: z.array(z.string()),
  recommendedActionLabel: z.string().optional(),
});
export type SpecialistAgentState = z.infer<typeof SpecialistAgentStateSchema>;

/** 人工拍板台改动对比预览的单行差异项。 */
export const CopilotDiffLineSchema = z.object({
  kind: z.enum(["remove", "add", "context"]),
  text: z.string(),
});
export type CopilotDiffLine = z.infer<typeof CopilotDiffLineSchema>;

/** 证据优先的人工拍板（HITL）异常与建议卡片。 */
export const CopilotExceptionCardSchema = z.object({
  id: z.string(),
  specialistId: MaintenanceSpecialistIdEnum,
  severity: z.enum(["critical", "warning", "info"]),
  badge: z.string(),
  title: z.string(),
  evidenceSummary: z.string(),
  proposedSummary: z.string(),
  diffLines: z.array(CopilotDiffLineSchema),
  riskTier: z.enum(["L0", "L1", "L2"]),
  canUndo: z.boolean(),
  actionKind: CopilotActionKindEnum,
  actionLabel: z.string(),
  proposalId: z.string().optional(),
  relatedProbeId: z.string().optional(),
  targetModule: MaintenanceDrawerModuleEnum.optional(),
  botPolicyPatch: UpdateBotPolicyRequestSchema.optional(),
});
export type CopilotExceptionCard = z.infer<typeof CopilotExceptionCardSchema>;

/** 指挥塔实时运行脉搏中的单条事件日志。 */
export const CopilotActivityItemSchema = z.object({
  id: z.string(),
  at: z.string(),
  specialistId: MaintenanceSpecialistIdEnum,
  specialistName: z.string(),
  tone: z.enum(["ok", "info", "warn", "error"]),
  text: z.string(),
});
export type CopilotActivityItem = z.infer<typeof CopilotActivityItemSchema>;

/** 多 Agent 对话派单时的分步推理与协同状态条目。 */
export const CopilotReasoningStepSchema = z.object({
  step: z.string(),
  specialistId: MaintenanceSpecialistIdEnum,
  status: z.enum(["done", "pending_approval", "ready"]),
});
export type CopilotReasoningStep = z.infer<typeof CopilotReasoningStepSchema>;

/** 单站运营抽屉的跟进时效、文章覆盖和改版验收数据，不下发原始客户、文章或构建记录。 */
export interface OperationsWallMetrics {
  leads: { waiting24h: number; oldestHours?: number; contacted: number; quoted: number; won: number };
  content: { published30d: number; previous30d: number; sinceLastDays?: number; coveredProducts: number };
  review?: { score: number; open: number; blocking: number; finishedAt: string };
}

/** 大屏定时刷新所需的站点概要，不携带询盘内容或完整档案。 */
export type OperationsWallSite = Pick<TenantSiteItem,
  "status" | "published" | "candidate_id" | "forge_candidate" | "locales" | "products_count"
  | "new_inquiries_count" | "pending_faq_drafts_count" | "published_articles_count"
  | "pending_ops_proposals_count" | "pending_facts" | "degraded" | "draft_articles_count" | "inquiry_products_30d"
  | "wall_metrics"
>;

/** AI 站点运营指挥塔全量聚合状态响应载荷（uptimeRatio 为 0–1 比例值）。 */
export interface MaintenanceCopilotStateResponse {
  slug: string;
  wallSite?: OperationsWallSite;
  wallOrders?: OperationsWallOrder[];
  siteName: string;
  generatedAt: string;
  autonomyMode: MaintenanceAutonomyMode;
  overallScore: number;
  grade: "S" | "A" | "B" | "C" | "D";
  totalPages: number;
  activeAgentsCount: number;
  uptimeRatio: number;
  avgTtfbMs: number;
  specialists: SpecialistAgentState[];
  exceptions: CopilotExceptionCard[];
  activities: CopilotActivityItem[];
  analytics: SiteAnalyticsDashboardResponse;
  canExecuteAdminActions: boolean;
  hasUndoSnapshot: boolean;
}

/** 派单只允许诊断、生成候选和整理待审内容。上线、审批仍由各模块独立鉴权。 */
export const OperationsWallTaskEnum = z.enum([
  "report", "design_review", "design_draft", "materials", "audit", "seo_plan", "structure", "link_plan",
  "articles", "article_draft", "maintenance", "faq", "probe", "bot_policy", "ops_cycle",
]);
export type OperationsWallTask = z.infer<typeof OperationsWallTaskEnum>;
export const OperationsWallModuleEnum = MaintenanceDrawerModuleEnum.exclude(["self-operate"]);
export type OperationsWallModule = z.infer<typeof OperationsWallModuleEnum>;
export const OperationsWallOrderRequestSchema = z.object({
  source: z.literal("site"),
  requestId: z.string().uuid(),
  task: OperationsWallTaskEnum,
  instruction: z.string().trim().min(1).max(600),
  issueId: z.string().trim().min(1).max(200).optional(),
}).strict();
export type OperationsWallOrderRequest = z.infer<typeof OperationsWallOrderRequestSchema>;

/** 同一批次最多覆盖六个板块，服务端还会逐项检查板块、站点和角色。 */
export const OperationsWallBatchRequestSchema = z.object({
  orders: z.array(OperationsWallOrderRequestSchema.omit({ issueId: true })).min(2).max(6),
}).strict();
export type OperationsWallBatchRequest = z.infer<typeof OperationsWallBatchRequestSchema>;

/** 复核只能签收诊断报告，不替代业务对象自己的审核接口。 */
export const OperationsWallAcknowledgeSchema = z.object({
  action: z.literal("acknowledge"),
  requestId: z.string().uuid(),
}).strict();
export type OperationsWallAcknowledge = z.infer<typeof OperationsWallAcknowledgeSchema>;

/** 回执保留处理结果与复核入口，不向其他站点或账号返回派单原文。 */
export const OperationsWallReviewSchema = z.object({
  kind: z.enum(["leads", "candidate", "seo", "links", "articles", "faq", "bots", "proposals"]),
  id: z.string().trim().min(1).max(200).optional(),
  ids: z.array(z.string().min(1).max(200)).optional(),
}).strict();
export type OperationsWallReview = z.infer<typeof OperationsWallReviewSchema>;
export const OperationsWallOrderSchema = z.object({
  id: z.string().uuid(),
  at: z.string(),
  task: OperationsWallTaskEnum,
  module: OperationsWallModuleEnum,
  status: z.enum(["queued", "running", "done", "review", "manual", "failed"]),
  batch: z.object({
    id: z.string().uuid(),
    index: z.number().int().min(1).max(6),
    total: z.number().int().min(2).max(6),
  }).strict().optional(),
  summary: z.string().max(400),
  cardSummary: z.string().max(240).optional(),
  checkedAt: z.string().datetime().optional(),
  details: z.array(z.string().max(480)).max(10),
  review: OperationsWallReviewSchema.optional(),
  issueId: z.string().max(200).optional(),
}).strict();
export type OperationsWallOrder = z.infer<typeof OperationsWallOrderSchema>;

/** 大屏问答由服务端重取站点数据，与需要执行的派单请求分开校验。 */
export const OperationsWallChatRequestSchema = z.object({
  source: z.enum(["site", "sample"]),
  question: z.string().trim().min(1).max(600),
  issueId: z.string().trim().min(1).max(180).optional(),
  history: z.array(z.object({
    question: z.string().trim().min(1).max(600),
    answer: z.string().trim().min(1).max(1200),
  }).strict()).max(4).default([]),
}).strict();
export type OperationsWallChatRequest = z.infer<typeof OperationsWallChatRequestSchema>;

/** 明示本次回答是否由模型生成，离线摘要不冒充 AI。 */
export interface OperationsWallChatResponse {
  answer: string;
  mode: "ai" | "unconfigured" | "unavailable";
  generatedAt: string;
}

/** AI 站点运营指挥塔指令派发、动作执行、自主度切换与一键撤销请求契约。 */
export const MaintenanceCopilotCommandRequestSchema = z
  .object({
    action: z.enum(["dispatch", "execute", "set_autonomy", "undo"]),
    prompt: z.string().trim().max(1000, "指令内容不超过 1000 字").optional(),
    specialistId: MaintenanceSpecialistIdEnum.optional(),
    autonomyMode: MaintenanceAutonomyModeEnum.optional(),
    exceptionId: z.string().trim().max(200).optional(),
    actionKind: CopilotActionKindEnum.optional(),
    proposalId: z.string().trim().max(200).optional(),
    targetModule: MaintenanceDrawerModuleEnum.optional(),
    botPolicyPatch: UpdateBotPolicyRequestSchema.optional(),
    confirm: z.boolean().optional(),
    days: z.number().int().min(1).max(90).optional(),
  })
  .strict();
export type MaintenanceCopilotCommandRequest = z.infer<
  typeof MaintenanceCopilotCommandRequestSchema
>;

/** AI 站点运营指挥塔指令执行与对话派单统一响应载荷。 */
export interface MaintenanceCopilotCommandResponse {
  ok: true;
  reply: string;
  dispatchedSpecialists: MaintenanceSpecialistId[];
  reasoningSteps: CopilotReasoningStep[];
  executed: boolean;
  needsApproval: boolean;
  pendingAction?: CopilotExceptionCard;
  openDrawerModule?: MaintenanceDrawerModule;
  state: MaintenanceCopilotStateResponse;
}

export * from "./intake";
