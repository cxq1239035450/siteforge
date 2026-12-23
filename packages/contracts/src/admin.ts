import { z } from "zod";
import {
  BlockPresentationSchema,
  DesignTokensSchema,
  MaterialsDraftSchema,
  PageTypeEnum,
  ThemeOverridesSchema,
} from "./index";
import type {
  BlockPresentation,
  DesignTokens,
  MaterialsDraft,
  PageType,
  ProductEntity,
  ReferenceInsights,
  SeoGeoAuditReport,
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
  z.object({ action: z.enum(["cancel", "retry", "pause", "resume"]), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("probe") }).strict(),
  z.object({ action: z.literal("configure"), limit: z.number().int().min(0).max(1_000_000), prices: TaskPrices }).strict(),
]);
export type TaskAction = z.infer<typeof TaskActionSchema>;
export interface TaskEvent { at: string; actor: string; message: string }
export interface TaskItem {
  id: string;
  tenant: string;
  kind: "review" | "crawl" | "build";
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
  /** 建站时资料缺失、网站上暂显示「待补充」的条目说明。 */
  pending_facts?: string[];
  /** 建站 Skill 五维精修质量报告（满分 100 分）。 */
  skill_quality?: SiteSkillQualitySummary;
  /** 最近一次建站总控运行结论，旧站点没有记录时缺省。 */
  build_outcome?: "deliverable" | "blocked";
  candidate_id?: string;
  published?: boolean;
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

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** 基于已核对的公司资料草稿与模板站点建站；只缺品牌名称与公司全称时拒绝，其余缺失项生成待补充资料。 */
export const CreateSiteFromMaterialsInputSchema = z.object({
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
});

export type CreateSiteFromMaterialsInput = z.infer<
  typeof CreateSiteFromMaterialsInputSchema
>;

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

/** 资料上传解析结果：草稿仅暂存，建站时才写入企业工作区。 */
export interface MaterialsParseResult {
  upload_id: string;
  expires_at: string;
  draft: MaterialsDraft;
  files: MaterialFileReport[];
  skipped: MaterialSkippedFile[];
  ai: { configured: boolean; engine: string };
}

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
  insights: ReferenceInsights;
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
  related_view?: "sites" | "templates" | "products" | "seo-geo" | "maintain" | "review" | "tasks";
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

/** 建站流程中由总控调度的七类专业职责。 */
export const BuildRoleIdEnum = z.enum([
  "fact-dossier-agent",
  "reference-style-agent",
  "media-curator-agent",
  "industry-architect-agent",
  "ia-cro-planner-agent",
  "ui-forge-agent",
  "critic-qa-agent",
]);
export type BuildRoleId = z.infer<typeof BuildRoleIdEnum>;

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
  reused: z.boolean().optional(),
  digest: z.string().length(64).optional(),
  started_at: z.string().datetime(),
  duration_ms: z.number().int().min(0),
  summary: z.string().max(300),
  outputs: z.record(BuildOutputValueSchema),
  note: z.string().max(500).optional(),
});
export type BuildRoleStep = z.infer<typeof BuildRoleStepSchema>;

export const BuildFindingSchema = z.object({
  code: z.string(),
  owner: BuildRoleIdEnum,
  id: z.string().optional(),
  severity: z.enum(["blocker", "warning"]).optional(),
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
  home: z.array(z.string().max(60)).min(2).max(12),
  hero: z.enum([
    "split",
    "centered",
    "banner",
    "editorial-fullbleed",
    "bento-showcase",
    "industrial-spec",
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
  steps: z.array(BuildRoleStepSchema),
  rework: z.array(BuildReworkRoundSchema).max(2),
  open_findings: z.array(BuildFindingSchema),
  /** 首页骨架的来源、候选与返工切换；重编与对话优化没有该记录。 */
  skeleton: BuildSkeletonRecordSchema.optional(),
  /** 缺少带出处数值参数、已列入待补充清单的产品款号。 */
  spec_gaps: z.array(z.string()).max(500).optional(),
  quality: z.object({
    total_score: z.number(),
    grade: z.string(),
    deliverable: z.boolean(),
  }),
});
export type SiteBuildRun = z.infer<typeof SiteBuildRunSchema>;

/** 建站提交、执行和候选发布共用的最小公开信息，原件与检查点留在站点目录。 */
export const BuildTaskInfoSchema = z.object({
  mode: z.enum(["create", "replan", "rebuild"]),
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
}).strict();
export type BuildDecision = z.infer<typeof BuildDecisionSchema>;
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
export interface BuildVersions {
  history: BuildHistoryItem[];
  live: string | null;
  previous: string | null;
  active: TaskItem | null;
  can_manage: boolean;
}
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

export const SiteOptimizeRequestSchema = z.object({
  message: z.string().trim().min(2, "请描述想调整的版式或配色").max(500, "单条消息不超过 500 字"),
  /** 指定目标区块时仅对该区块执行局部 presentation Patch，不影响其余区块。 */
  target_block_id: z.string().trim().min(1).max(120).optional(),
  target_block_type: z.string().trim().min(1).max(60).optional(),
});
export type SiteOptimizeRequest = z.infer<typeof SiteOptimizeRequestSchema>;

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
});
export type SiteOptimizeTurn = z.infer<typeof SiteOptimizeTurnSchema>;

export interface SiteOptimizeHistory {
  slug: string;
  turns: SiteOptimizeTurn[];
  /** 最近一次已应用的改动可以撤销恢复到改动前。 */
  undo_turn_id: string | null;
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
  kind?: "build" | "optimize" | "undo" | "extract" | "facts";
  actor?: string;
  since?: string;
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
}

/** Agent 架构页展示的近期真实建站统计。 */
export interface AgentBuildStats {
  runs_total: number;
  deliverable: number;
  blocked: number;
  rework_rounds_total: number;
  roles: AgentRoleBuildStat[];
  recent: Array<{
    slug: string;
    outcome: SiteBuildRun["outcome"];
    finished_at: string;
    rework_rounds: number;
    open_findings: number;
  }>;
}

/** 可视化设计台单区块大纲项。 */
export interface DesignStudioBlockItem {
  block_id: string;
  block_type: string;
  heading: string;
  presentation: BlockPresentation;
  hidden: boolean;
  locked: boolean;
  allowed_variants: string[];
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

/** 可视化设计台完整只读/编辑状态。 */
export interface DesignStudioState {
  revision: string;
  slug: string;
  can_manage: boolean;
  layout_editable: boolean;
  candidate_run_id: string | null;
  preview_base_url: string;
  locales: string[];
  default_locale: string;
  design_tokens: DesignTokens;
  theme_overrides: ThemeOverrides;
  block_variants: Record<string, BlockPresentation>;
  hidden_blocks: string[];
  page_layouts: Array<{ pageType: PageType; sections: string[] }>;
  pages: DesignStudioPageSummary[];
  block_variant_catalog: Record<string, string[]>;
  presets: Array<{ id: string; label: string; industry: string; tokens: DesignTokens }>;
  contrast: DesignStudioContrastReport;
  can_undo: boolean;
  score: number | null;
}

/** 管理员在可视化设计台保存草稿并生成隔离候选的请求契约。 */
export const DesignStudioSaveRequestSchema = z.object({
  base_revision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  design_tokens: z.lazy(() => DesignTokensSchema.partial().strict()).optional(),
  theme_overrides: z.lazy(() => ThemeOverridesSchema).optional(),
  block_variants: z.record(z.string().min(1).max(120), z.lazy(() => BlockPresentationSchema.strict())).optional(),
  hidden_blocks: z.array(z.string().trim().min(1).max(80)).max(40).optional(),
  page_layouts: z
    .array(
      z.object({
        pageType: z.lazy(() => PageTypeEnum),
        sections: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
      })
    )
    .max(12)
    .optional(),
}).strict();
export type DesignStudioSaveRequest = z.infer<typeof DesignStudioSaveRequestSchema>;

/** 可视化设计台控制动作：撤销上一次设计台修改或刷新预览授权 Cookie。 */
export const DesignStudioActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("undo") }).strict(),
  z.object({ action: z.literal("issue-preview"), run_id: z.string().uuid().optional() }).strict(),
]);
export type DesignStudioAction = z.infer<typeof DesignStudioActionSchema>;

export * from "./intake";
