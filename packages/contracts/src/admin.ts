import { z } from "zod";
import { MaterialsDraftSchema } from "./index";
import type {
  DesignTokens,
  MaterialsDraft,
  ProductEntity,
  ReferenceInsights,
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
}

/** 建站时生成的待补充资料，content 为资料模板格式的 Markdown。 */
export interface SiteSupplementPayload {
  slug: string;
  file_name: string;
  generated_at: string;
  pending_facts: string[];
  content: string;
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

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** 基于已核对的公司资料草稿与模板站点建站；只缺品牌名称与公司全称时拒绝，其余缺失项生成待补充资料。 */
export const CreateSiteFromMaterialsInputSchema = z.object({
  slug: CreateSiteFromDossierInputSchema.shape.slug,
  domain: z.string().url(),
  locales: z.array(z.enum(["en", "zh", "vi"])).min(1),
  default_locale: z.enum(["en", "zh", "vi"]),
  reference_url: z.string().url().optional().or(z.literal("")),
  upload_id: z.string().uuid().optional(),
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

/** 建站流程中由总控调度的六类专业职责。 */
export const BuildRoleIdEnum = z.enum([
  "fact-dossier-agent",
  "reference-style-agent",
  "media-curator-agent",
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

/** 单次建站由总控写入 dossier/artifacts/build-run.json 的完整记录。 */
export const SiteBuildRunSchema = z.object({
  schema_version: z.literal(1),
  run_id: z.string().uuid(),
  slug: z.string(),
  mode: z.enum(["create", "rebuild"]),
  source: z.enum(["admin", "cli"]),
  started_at: z.string().datetime(),
  finished_at: z.string().datetime(),
  duration_ms: z.number().int().min(0),
  outcome: z.enum(["deliverable", "blocked"]),
  max_rework_rounds: z.literal(2),
  steps: z.array(BuildRoleStepSchema),
  rework: z.array(BuildReworkRoundSchema).max(2),
  open_findings: z.array(BuildFindingSchema),
  quality: z.object({
    total_score: z.number(),
    grade: z.string(),
    deliverable: z.boolean(),
  }),
});
export type SiteBuildRun = z.infer<typeof SiteBuildRunSchema>;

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
