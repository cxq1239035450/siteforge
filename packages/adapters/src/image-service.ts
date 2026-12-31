/**
 * @file 受控修图与生图服务适配器（WP-11）
 * @description 与文本/多模态审稿适配器严格隔离，仅提供两类受控能力：
 * 1) `edit`：锁定前景像素的抠图换中性底与本地合成（自动边缘/孔洞质检失败回退原图，严格遵守“先调布局再扩图”，禁止重绘产品/接口/铭牌/Logo/认证）；
 * 2) `generate`：仅允许抽象封面、氛围背景与概念插画，严禁编造真实产品/工厂/证书/案例（一律拒生成并输出补拍清单）。
 * 默认私有本地模式（需租户与服务端双授权才允许外发），具备跨租户路径隔离、外发载荷脱敏、幂等任务缓存（零重复扣费）、单站预算/超时护栏与过期构建版本拦截。
 */
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import * as nodeModule from "node:module";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import type sharp from "sharp";
import { z } from "zod";
import type { MediaDerivation, MediaProvenance, MediaUsage } from "@siteforge/contracts";

type SharpFactory = typeof sharp;
type RuntimeCreateRequire = (filename: string | URL) => NodeRequire;
const IMAGE_SERVICE_SHARP_CONCURRENCY = 2;
let cachedSharpFactory: SharpFactory | null | undefined;

/** 动态获取 Node 原生 createRequire，避免打包器静态解析跨包原生 sharp 依赖产生告警。 */
function getRuntimeCreateRequire(): RuntimeCreateRequire | null {
  const proc = process as unknown as {
    getBuiltinModule?: (id: string) => Record<string, unknown> | undefined;
  };
  const builtin =
    typeof proc.getBuiltinModule === "function" ? proc.getBuiltinModule("node:module") : undefined;
  const builtinFn = builtin?.["createRequire"];
  if (typeof builtinFn === "function") {
    return builtinFn as RuntimeCreateRequire;
  }
  const modRecord = nodeModule as unknown as Record<string, unknown>;
  const fn = modRecord["createRequire"];
  return typeof fn === "function" ? (fn as RuntimeCreateRequire) : null;
}

/** 进程内延迟加载 sharp 并施加 `sharp.concurrency(2)` 保护，防止本地展台合成挤占 SSR 线程。 */
function loadSharpInProcess(): SharpFactory | null {
  if (cachedSharpFactory !== undefined) return cachedSharpFactory;
  const makeRequire = getRuntimeCreateRequire();
  if (!makeRequire) {
    cachedSharpFactory = null;
    return null;
  }
  const anchors: string[] = [
    import.meta.url,
    join(process.cwd(), "apps", "platform", "package.json"),
    join(process.cwd(), "packages", "generator", "package.json"),
    join(process.cwd(), "package.json"),
  ];
  for (const anchor of anchors) {
    try {
      const runtimeReq = makeRequire(anchor);
      const mod = runtimeReq("sharp") as SharpFactory;
      if (typeof mod === "function") {
        if (typeof mod.concurrency === "function") {
          try {
            mod.concurrency(IMAGE_SERVICE_SHARP_CONCURRENCY);
          } catch {
            // 忽略不支持动态调节并发的受限运行时
          }
        }
        cachedSharpFactory = mod;
        return cachedSharpFactory;
      }
    } catch {
      // 尝试下一个解析锚点
    }
  }
  cachedSharpFactory = null;
  return null;
}

export const DEFAULT_IMAGE_SERVICE_MAX_CALLS_PER_SITE = 8;
export const DEFAULT_IMAGE_SERVICE_MAX_COST_USD_PER_SITE = 1.5;
export const DEFAULT_IMAGE_SERVICE_TIMEOUT_MS = 25_000;
export const DEFAULT_IMAGE_MODEL_VERSION = "siteforge-image-v1";
export const IMAGE_SERVICE_CACHE_FILENAME = "image-service-cache.json";

/** 绝对禁止被模型重绘或捏造的实证视觉元素。 */
export const FORBIDDEN_REDRAW_TARGETS = [
  "product",
  "ports",
  "nameplates",
  "logos",
  "certifications",
] as const;
export type ForbiddenRedrawTarget = (typeof FORBIDDEN_REDRAW_TARGETS)[number];

/** 确定性降级顺序：已核验旧图 -> 无图布局 -> 补拍清单。 */
export const FALLBACK_CHAIN_ORDER = [
  "verified-old-image",
  "no-image-layout",
  "reshoot-checklist",
] as const;
export type ImageFallbackStrategy = (typeof FALLBACK_CHAIN_ORDER)[number];

/** 生成示意图的标准双语标注。 */
export const ILLUSTRATION_LABELS = {
  zh: "示意图",
  en: "Illustration",
} as const;

export type ImagePrivacyMode = "private-local-only" | "external-opt-in";

export type ImageEvidenceKind =
  | "verified-product"
  | "verified-company"
  | "verified-case"
  | "decoration"
  | "illustration";

export type ImageSubjectKind =
  | "product"
  | "factory"
  | "certificate"
  | "case-study"
  | "abstract-cover"
  | "ambient-backdrop"
  | "conceptual-illustration"
  | "technical-diagram";

export type ImageEditKind = "cutout-neutral-background" | "outpaint";

export type ImageServiceErrorCode =
  | "CROSS_TENANT_ACCESS"
  | "INVALID_ASSET_PATH"
  | "STALE_BUILD_REVISION"
  | "PRIVACY_DENIED"
  | "INVALID_REQUEST";

/** 图片服务显式安全与契约异常（越权跨租户访问、路径穿越等必须显式拒绝）。 */
export class ImageServiceError extends Error {
  constructor(
    public readonly code: ImageServiceErrorCode,
    message: string
  ) {
    super(message);
    this.name = "ImageServiceError";
  }
}

export interface ReshootSpec {
  page: string;
  slot: string;
  sku?: string;
  angle: string;
  minWidth: number;
  minHeight: number;
  reason?: string;
}

export interface ImageTaskKeyInput {
  tenantId: string;
  sourceHash: string;
  purpose: string;
  aspectRatio: string;
  editRules: readonly string[];
  modelVersion: string;
}

export interface CutoutQualityMetrics {
  edgeConfidence?: number;
  transparentRatio?: number;
  foregroundCoverageRatio?: number;
  interiorHoleRatio?: number;
  hasFineCableRisk?: boolean;
  hasTransparentMaterialRisk?: boolean;
  edgeJagged?: boolean;
  maskLeakDetected?: boolean;
  /** 可选原始 Alpha 通道像素数据（0-255），供本地自动计算透明占比与内部孔洞。 */
  alphaChannel?: Uint8Array;
  width?: number;
  height?: number;
}

export interface CutoutValidationResult {
  passed: boolean;
  reasons: string[];
  metrics: {
    edgeConfidence: number;
    transparentRatio: number;
    foregroundCoverageRatio: number;
    interiorHoleRatio: number;
  };
}

export interface ImageServiceBudgetConfig {
  maxCallsPerSite: number;
  maxCostUsdPerSite: number;
  timeoutMs: number;
}

export interface SiteBudgetStatus {
  tenantId: string;
  callsUsed: number;
  maxCallsPerSite: number;
  costSpentUsd: number;
  maxCostUsdPerSite: number;
  remainingCalls: number;
  remainingCostUsd: number;
}

export interface ImageServicePrivacyConfig {
  privacyMode?: ImagePrivacyMode;
  tenantAllowExternalMedia?: boolean;
  serverExternalImageEnabled?: boolean;
}

/** 外发给外部生图/背景供应商的最小脱敏载荷（绝不包含完整 dossier、联系人、邮箱、电话或询盘）。 */
export interface SanitizedExternalEditPayload {
  taskKey: string;
  operation: "background-only";
  purpose: string;
  aspectRatio: string;
  neutralBackgroundColor: string;
  brandColors: string[];
  editRules: string[];
  forbiddenRedrawTargets: readonly ForbiddenRedrawTarget[];
  modelVersion: string;
  foregroundLocked: true;
  sourceHash: string;
  sourceImageBase64?: string;
}

/** 外发给外部装饰/概念图供应商的最小脱敏载荷。 */
export interface SanitizedExternalGeneratePayload {
  taskKey: string;
  operation: "generate-decorative";
  purpose: string;
  aspectRatio: string;
  brandColors: string[];
  compositionHint?: string;
  textSafeArea?: string;
  forbiddenElements: string[];
  modelVersion: string;
  usage: "decoration" | "illustration";
}

export interface ProviderBackgroundResponse {
  backgroundBuffer: Buffer;
  mimeType?: "image/png" | "image/webp" | "image/jpeg";
  costUsd: number;
  modelVersion?: string;
  buildRevision?: string;
  cutoutMetrics?: CutoutQualityMetrics;
}

export interface ProviderGenerateResponse {
  imageBuffer: Buffer;
  mimeType?: "image/png" | "image/webp" | "image/jpeg" | "image/svg+xml";
  costUsd: number;
  modelVersion?: string;
  buildRevision?: string;
}

/** 可插拔图片服务传输层：生产可接外部图片供应商，测试可注入超时、配额耗尽、边缘损坏等确定性桩件。 */
export interface ImageProviderTransport {
  readonly name: string;
  readonly modelVersion?: string;
  generateBackground?: (
    payload: SanitizedExternalEditPayload,
    signal: AbortSignal
  ) => Promise<ProviderBackgroundResponse>;
  generateImage?: (
    payload: SanitizedExternalGeneratePayload,
    signal: AbortSignal
  ) => Promise<ProviderGenerateResponse>;
}

export interface LocalCompositeInput {
  foregroundBuffer: Buffer;
  foregroundPath: string;
  backgroundBuffer: Buffer;
  outputPath: string;
  neutralBackgroundColor: string;
  cutoutMetrics?: CutoutQualityMetrics;
  /** 可选品牌色，用于微调中性展台的柔和环境光渐变。 */
  brandAccentColor?: string;
}

export interface LocalCompositeOutput {
  outputBuffer: Buffer;
  outputPath: string;
  cutoutMetrics?: CutoutQualityMetrics;
}

export type LocalForegroundCompositor = (
  input: LocalCompositeInput
) => Promise<LocalCompositeOutput> | LocalCompositeOutput;

export interface ImageServiceAdapterOptions {
  privacy?: ImageServicePrivacyConfig;
  budget?: Partial<ImageServiceBudgetConfig>;
  modelVersion?: string;
  transport?: ImageProviderTransport;
  localCompositor?: LocalForegroundCompositor;
  /** 可选覆盖估算单次调用费用，用于预算前置拦截。 */
  estimatedCallCostUsd?: number;
}

export interface ImageEditRequest {
  tenantId: string;
  workspaceRoot: string;
  /** 可选显式指定当前租户工作区根目录（候选构建目录或 workspaces/<slug>）。 */
  tenantWorkspaceDir?: string;
  /** 可选指定私有缓存与输出归属的租户持久化根目录，默认与 workspaces/<slug> 一致。 */
  cacheWorkspaceDir?: string;
  /** 仅允许写入当前租户私有构建候选目录，绝不写入公开站点或覆盖原件。 */
  outputDir: string;
  page: string;
  slot: string;
  sku?: string;
  purpose: string;
  aspectRatio: string;
  evidence: ImageEvidenceKind;
  required?: boolean;
  editKind?: ImageEditKind;
  sourceAssetId: string;
  sourceAssetPath: string;
  /** 当素材附带归属租户标识时，与请求租户不一致将被显式拒绝。 */
  sourceAssetTenantId?: string;
  sourceProvenance?: MediaProvenance;
  verifiedFallbackAssetPath?: string;
  verifiedFallbackTenantId?: string;
  neutralBackgroundColor?: string;
  brandColors?: string[];
  editRules?: string[];
  modelVersion?: string;
  /** 若标题压住主体，优先推荐移动标题或改分栏，不直接扩图或重绘主体。 */
  titleCollidesWithSubject?: boolean;
  /** 是否显式尝试重绘主体/接口/铭牌/Logo/认证（将被硬规则拒绝）。 */
  redrawRequested?: boolean;
  /** 仅当证据为 decoration 且布局调整已不可行时才允许装饰扩图。 */
  allowDecorativeOutpaint?: boolean;
  /** 本地预检或遮罩估计提供的抠图质量指标。 */
  cutoutMetrics?: CutoutQualityMetrics;
  /** 当前构建候选版本标识，用于校验异步任务结果是否已过期。 */
  expectedBuildRevision?: string;
  /** 动态读取最新构建版本的回调，用于在异步任务返回后拦截过期结果。 */
  getCurrentBuildRevision?: () => string;
  /** 补拍建议提示（当降级至 reshoot-checklist 时使用）。 */
  reshootHint?: Partial<ReshootSpec>;
  /** 额外上下文（外发前会经严格脱敏，移除任何 dossier/联系方式/询盘）。 */
  extraContext?: Record<string, unknown>;
}

export interface ImageEditResult {
  status: "completed" | "fallback" | "layout-recommended" | "stale-rejected";
  taskKey: string;
  cacheHit: boolean;
  costUsd: number;
  assetPath?: string;
  provenance?: MediaProvenance;
  usage?: MediaUsage;
  derivation?: MediaDerivation;
  foregroundLocked: boolean;
  usedOriginalPhoto: boolean;
  layoutBeforeOutpaintApplied: boolean;
  recommendedLayout?: "move-title" | "split-layout";
  cutoutCheck?: CutoutValidationResult;
  fallback?: ImageFallbackStrategy;
  fallbackReason?: string;
  reshootSpec?: ReshootSpec;
  budgetExceeded?: boolean;
  externalCallPermitted: boolean;
  externalCallAttempted: boolean;
  staleRejected?: boolean;
  buildRevision?: string;
  forbiddenRedrawTargets: readonly ForbiddenRedrawTarget[];
}

export interface ImageGenerateRequest {
  tenantId: string;
  workspaceRoot: string;
  tenantWorkspaceDir?: string;
  cacheWorkspaceDir?: string;
  outputDir: string;
  page: string;
  slot: string;
  sku?: string;
  purpose: string;
  aspectRatio: string;
  evidence: ImageEvidenceKind;
  subjectKind?: ImageSubjectKind;
  usage?: "decoration" | "illustration";
  required?: boolean;
  brandColors?: string[];
  compositionHint?: string;
  textSafeArea?: string;
  forbiddenElements?: string[];
  modelVersion?: string;
  /** 技术图必须提供已核验工程资料来源锚点，否则拒生成并输出补拍/补料要求。 */
  verifiedEngineeringSource?: string;
  verifiedFallbackAssetPath?: string;
  verifiedFallbackTenantId?: string;
  /** 私有本地模式下是否允许生成纯本地抽象装饰 SVG（默认 false，走确定性降级）。 */
  allowLocalSyntheticBackdrop?: boolean;
  expectedBuildRevision?: string;
  getCurrentBuildRevision?: () => string;
  reshootHint?: Partial<ReshootSpec>;
  /** 额外上下文（外发前会经严格脱敏，移除任何 dossier/联系方式/询盘）。 */
  extraContext?: Record<string, unknown>;
}

export interface ImageGenerateResult {
  status: "completed" | "refused" | "fallback" | "stale-rejected";
  taskKey: string;
  cacheHit: boolean;
  costUsd: number;
  refused: boolean;
  refusalReason?: string;
  assetPath?: string;
  provenance?: "generated" | MediaProvenance;
  usage?: MediaUsage;
  isIllustration: boolean;
  illustrationLabel?: { zh: string; en: string };
  derivation?: MediaDerivation;
  fallback?: ImageFallbackStrategy;
  fallbackReason?: string;
  reshootSpec?: ReshootSpec;
  budgetExceeded?: boolean;
  externalCallPermitted: boolean;
  externalCallAttempted: boolean;
  staleRejected?: boolean;
  buildRevision?: string;
  providerUsed?: string;
}

export interface FallbackChainOptions {
  verifiedOldImagePath?: string;
  required?: boolean;
  forceReshoot?: boolean;
  fallbackReason: string;
  reshootSpec: ReshootSpec;
}

export interface FallbackDecision {
  fallback: ImageFallbackStrategy;
  fallbackReason: string;
  assetPath?: string;
  reshootSpec?: ReshootSpec;
}

const TENANT_ID_RE = /^[a-z0-9-]+$/;

const REAL_EVIDENCE_KINDS = new Set<ImageEvidenceKind>([
  "verified-product",
  "verified-company",
  "verified-case",
]);

const REAL_SUBJECT_KINDS = new Set<ImageSubjectKind>([
  "product",
  "factory",
  "certificate",
  "case-study",
]);

const SENSITIVE_PAYLOAD_KEY_RE =
  /(?:^|_|-)(?:dossier|enterprisedossier|contact|contacts|inquiry|inquiries|email|emails|phone|phones|mobile|tel|whatsapp|wechat|address|addresses|legalname|taxid|customer|customers|client|clients|secret|token|password|apikey|authorization|cookie)(?:$|_|-)/i;

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?<!\d)(?:\+?\d[\d\s\-().]{7,}\d)(?!\d)/g;
const ABS_PATH_RE = /(?:[A-Za-z]:\\[^\s"'`,;]+|\/(?:Users|home|var|etc|tmp|workspaces)\/[^\s"'`,;]+)/g;

const CachedEntrySchema = z.object({
  taskKey: z.string().min(1),
  operation: z.enum(["edit", "generate"]),
  createdAt: z.string().min(1),
  modelVersion: z.string().min(1),
  assetPath: z.string().min(1),
  outputHash: z.string().min(1),
  provenance: z.enum(["composite", "generated"]),
  usage: z.enum([
    "product-evidence",
    "company-evidence",
    "case-evidence",
    "illustration",
    "decoration",
  ]),
  isIllustration: z.boolean(),
  originalCostUsd: z.number().nonnegative(),
  derivation: z
    .object({
      sourceAssetId: z.string().min(1),
      sourceHash: z.string().min(1),
      steps: z.array(z.string()),
      outputHash: z.string().min(1),
      version: z.string().min(1),
    })
    .optional(),
});

const ImageServiceCacheFileSchema = z.object({
  schema_version: z.literal(1),
  tenant_id: z.string().min(1),
  updated_at: z.string().min(1),
  entries: z.record(z.string(), CachedEntrySchema),
});

type CachedEntry = z.infer<typeof CachedEntrySchema>;
type ImageServiceCacheFile = z.infer<typeof ImageServiceCacheFileSchema>;

/** 计算二进制或字符串的 SHA-256 十六进制摘要。 */
export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** 计算确定性图片任务幂等键（租户 + 原图哈希 + 用途 + 画幅 + 编辑规则 + 模型版本）。 */
export function computeImageTaskKey(input: ImageTaskKeyInput): string {
  const normalizedRules = [...new Set(input.editRules.map((r) => r.trim()).filter(Boolean))].sort();
  const canonical = JSON.stringify({
    tenantId: input.tenantId.trim(),
    sourceHash: input.sourceHash.trim(),
    purpose: input.purpose.trim(),
    aspectRatio: input.aspectRatio.trim(),
    editRules: normalizedRules,
    modelVersion: input.modelVersion.trim(),
  });
  return sha256Hex(canonical);
}

/** 校验异步图片任务结果是否已过期：与当前期望构建版本不一致时返回 true，禁止覆盖新版候选。 */
export function isStaleBuildResult(expectedRevision: string, resultRevision: string): boolean {
  const expected = expectedRevision.trim();
  const actual = resultRevision.trim();
  if (!expected || !actual) return true;
  return expected !== actual;
}

/** 判断是否满足外部图片服务双授权门槛：默认私有本地模式，仅租户与服务端同时开启且未强制本地时允许外发。 */
export function isExternalImageCallPermitted(privacy?: ImageServicePrivacyConfig): boolean {
  if (!privacy) return false;
  if (privacy.privacyMode === "private-local-only") return false;
  return privacy.tenantAllowExternalMedia === true && privacy.serverExternalImageEnabled === true;
}

/** 解析租户工作区根目录（优先使用显式传入目录，否则定位 workspaceRoot/workspaces/<tenantId>）。 */
function resolveTenantRoot(tenantId: string, workspaceRoot: string, tenantWorkspaceDir?: string): string {
  if (!TENANT_ID_RE.test(tenantId)) {
    throw new ImageServiceError("INVALID_REQUEST", `非法租户标识：${tenantId}`);
  }
  const root = resolve(workspaceRoot);
  if (tenantWorkspaceDir) {
    const resolvedExplicit = resolve(tenantWorkspaceDir);
    const normalized = resolvedExplicit.replace(/\\/g, "/");
    const wsMatch = normalized.match(/\/workspaces\/([a-z0-9-]+)(?:\/|$)/i);
    if (wsMatch && wsMatch[1] !== tenantId) {
      throw new ImageServiceError(
        "CROSS_TENANT_ACCESS",
        `拒绝跨租户工作区访问：请求租户 ${tenantId}，目标工作区属于 ${wsMatch[1]}`
      );
    }
    return resolvedExplicit;
  }
  return resolve(root, "workspaces", tenantId);
}

/**
 * 校验并解析租户内资源路径：严禁路径穿越、符号链接逃逸或访问其他租户的 workspaces/<other-slug> 目录。
 */
export function assertTenantAssetPath(options: {
  tenantId: string;
  workspaceRoot: string;
  assetPath: string;
  tenantWorkspaceDir?: string;
  assetTenantId?: string;
  label?: string;
}): string {
  const label = options.label ?? "素材路径";
  if (!TENANT_ID_RE.test(options.tenantId)) {
    throw new ImageServiceError("INVALID_REQUEST", `非法租户标识：${options.tenantId}`);
  }
  if (options.assetTenantId && options.assetTenantId.trim() !== options.tenantId) {
    throw new ImageServiceError(
      "CROSS_TENANT_ACCESS",
      `拒绝跨租户读取${label}：请求租户 ${options.tenantId}，素材归属 ${options.assetTenantId}`
    );
  }
  const rawPath = options.assetPath.trim();
  if (!rawPath || rawPath.includes("\0")) {
    throw new ImageServiceError("INVALID_ASSET_PATH", `${label}为空或包含非法字符`);
  }

  const tenantRoot = resolveTenantRoot(
    options.tenantId,
    options.workspaceRoot,
    options.tenantWorkspaceDir
  );
  const candidatePath = isAbsolute(rawPath) ? resolve(rawPath) : resolve(tenantRoot, rawPath);

  const normalizedCandidate = candidatePath.replace(/\\/g, "/");
  const wsMatches = [...normalizedCandidate.matchAll(/\/workspaces\/([a-z0-9-]+)(?:\/|$)/gi)];
  const foreignTenant = wsMatches.find((m) => m[1] !== options.tenantId);
  if (foreignTenant) {
    throw new ImageServiceError(
      "CROSS_TENANT_ACCESS",
      `拒绝跨租户读取${label}：路径指向租户 ${foreignTenant[1]}，当前租户为 ${options.tenantId}`
    );
  }

  const rel = relative(tenantRoot, candidatePath);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new ImageServiceError(
      "CROSS_TENANT_ACCESS",
      `拒绝越界访问${label}：路径位于租户 ${options.tenantId} 工作区之外`
    );
  }

  if (existsSync(candidatePath)) {
    const stat = lstatSync(candidatePath);
    if (stat.isSymbolicLink()) {
      throw new ImageServiceError(
        "CROSS_TENANT_ACCESS",
        `拒绝通过符号链接访问${label}`
      );
    }
    if (existsSync(tenantRoot)) {
      const realRoot = realpathSync(tenantRoot);
      const realTarget = realpathSync(candidatePath);
      const realRel = relative(realRoot, realTarget);
      if (realRel.startsWith("..") || isAbsolute(realRel)) {
        throw new ImageServiceError(
          "CROSS_TENANT_ACCESS",
          `拒绝越界真实路径访问${label}`
        );
      }
    }
  }

  return candidatePath;
}

/** 校验素材 ID 不包含路径穿越或其他租户前缀。 */
export function assertTenantAssetId(tenantId: string, assetId: string): void {
  const trimmed = assetId.trim();
  if (!trimmed || trimmed.includes("..") || trimmed.includes("/") || trimmed.includes("\\")) {
    throw new ImageServiceError("INVALID_ASSET_PATH", `非法素材标识：${assetId}`);
  }
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx > 0) {
    const prefix = trimmed.slice(0, colonIdx);
    if (TENANT_ID_RE.test(prefix) && prefix !== tenantId) {
      throw new ImageServiceError(
        "CROSS_TENANT_ACCESS",
        `拒绝跨租户素材 ID：${assetId}（当前租户 ${tenantId}）`
      );
    }
  }
}

/** 清理字符串中可能泄露的邮箱、电话和本机绝对路径。 */
function sanitizeStringValue(value: string): string {
  return value
    .replace(EMAIL_RE, "[REDACTED_EMAIL]")
    .replace(PHONE_RE, "[REDACTED_PHONE]")
    .replace(ABS_PATH_RE, "[REDACTED_PATH]")
    .trim();
}

/** 递归剔除完整档案、联系人、询盘、凭证与隐私文本，确保绝不泄露给外部图片服务。 */
export function sanitizeExternalImagePayload<T>(payload: T): T {
  const visit = (node: unknown, depth: number): unknown => {
    if (depth > 8 || node === null || node === undefined) return node;
    if (typeof node === "string") return sanitizeStringValue(node);
    if (typeof node === "number" || typeof node === "boolean") return node;
    if (Array.isArray(node)) return node.map((item) => visit(item, depth + 1));
    if (typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
        if (SENSITIVE_PAYLOAD_KEY_RE.test(key)) continue;
        if (key === "sourceImageBase64" && typeof val === "string") {
          out[key] = val;
          continue;
        }
        out[key] = visit(val, depth + 1);
      }
      return out;
    }
    return undefined;
  };
  return visit(payload, 0) as T;
}

/**
 * 自动化抠图边缘、透明通道与内部孔洞质检：
 * 检测边缘锯齿/低置信度、全透明或未抠出背景、内部穿孔、细线缆及玻璃透明件伪影。
 */
export function validateCutoutQuality(
  input?: CutoutQualityMetrics,
  thresholds?: { minEdgeConfidence?: number; maxInteriorHoleRatio?: number }
): CutoutValidationResult {
  const minEdge = thresholds?.minEdgeConfidence ?? 0.75;
  const maxHole = thresholds?.maxInteriorHoleRatio ?? 0.15;
  const reasons: string[] = [];

  let transparentRatio = input?.transparentRatio;
  let foregroundCoverageRatio = input?.foregroundCoverageRatio;
  let interiorHoleRatio = input?.interiorHoleRatio;

  if (input?.alphaChannel && input.alphaChannel.length > 0) {
    const total = input.alphaChannel.length;
    let transparent = 0;
    let opaque = 0;
    for (let i = 0; i < total; i += 1) {
      const alpha = input.alphaChannel[i] ?? 0;
      if (alpha <= 16) transparent += 1;
      else if (alpha >= 235) opaque += 1;
    }
    transparentRatio = transparentRatio ?? transparent / total;
    foregroundCoverageRatio = foregroundCoverageRatio ?? opaque / total;

    if (
      interiorHoleRatio === undefined &&
      input.width &&
      input.height &&
      input.width * input.height === total
    ) {
      let minX = input.width;
      let maxX = -1;
      let minY = input.height;
      let maxY = -1;
      for (let y = 0; y < input.height; y += 1) {
        for (let x = 0; x < input.width; x += 1) {
          if ((input.alphaChannel[y * input.width + x] ?? 0) >= 200) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX > minX && maxY > minY) {
        let boxPixels = 0;
        let boxHoles = 0;
        for (let y = minY + 1; y < maxY; y += 1) {
          for (let x = minX + 1; x < maxX; x += 1) {
            boxPixels += 1;
            const alpha = input.alphaChannel[y * input.width + x] ?? 0;
            const left = input.alphaChannel[y * input.width + (x - 1)] ?? 0;
            const right = input.alphaChannel[y * input.width + (x + 1)] ?? 0;
            const top = input.alphaChannel[(y - 1) * input.width + x] ?? 0;
            const bottom = input.alphaChannel[(y + 1) * input.width + x] ?? 0;
            if (alpha <= 16 && left >= 200 && right >= 200 && top >= 200 && bottom >= 200) {
              boxHoles += 1;
            }
          }
        }
        interiorHoleRatio = boxPixels > 0 ? boxHoles / boxPixels : 0;
      }
    }
  }

  const edgeConfidence = input?.edgeConfidence ?? 0.9;
  const resolvedTransparent = transparentRatio ?? 0.4;
  const resolvedForeground = foregroundCoverageRatio ?? 0.55;
  const resolvedHole = interiorHoleRatio ?? 0;

  if (edgeConfidence < minEdge) {
    reasons.push(`edge-confidence-low:${edgeConfidence.toFixed(2)}<${minEdge}`);
  }
  if (resolvedTransparent > 0.96) {
    reasons.push(`transparent-ratio-too-high:${resolvedTransparent.toFixed(2)}`);
  }
  if (resolvedTransparent < 0.02) {
    reasons.push(`background-not-removed:${resolvedTransparent.toFixed(2)}`);
  }
  if (resolvedForeground < 0.04) {
    reasons.push(`foreground-missing:${resolvedForeground.toFixed(2)}`);
  }
  if (resolvedForeground > 0.98) {
    reasons.push(`foreground-unmasked:${resolvedForeground.toFixed(2)}`);
  }
  if (resolvedHole > maxHole) {
    reasons.push(`interior-holes-detected:${resolvedHole.toFixed(2)}>${maxHole}`);
  }
  if (input?.hasFineCableRisk) reasons.push("fine-cable-artifact-risk");
  if (input?.hasTransparentMaterialRisk) reasons.push("transparent-material-artifact-risk");
  if (input?.edgeJagged) reasons.push("jagged-cutout-edge");
  if (input?.maskLeakDetected) reasons.push("mask-leak-detected");

  return {
    passed: reasons.length === 0,
    reasons,
    metrics: {
      edgeConfidence,
      transparentRatio: resolvedTransparent,
      foregroundCoverageRatio: resolvedForeground,
      interiorHoleRatio: resolvedHole,
    },
  };
}

/** 按固定优先级执行降级决策：已核验旧图 -> 无图布局 -> 补拍清单，并始终记录降级原因。 */
export function resolveMediaFallback(options: FallbackChainOptions): FallbackDecision {
  if (options.forceReshoot) {
    return {
      fallback: "reshoot-checklist",
      fallbackReason: options.fallbackReason,
      reshootSpec: options.reshootSpec,
    };
  }
  if (options.verifiedOldImagePath && existsSync(options.verifiedOldImagePath)) {
    return {
      fallback: "verified-old-image",
      fallbackReason: options.fallbackReason,
      assetPath: options.verifiedOldImagePath,
    };
  }
  if (!options.required) {
    return {
      fallback: "no-image-layout",
      fallbackReason: options.fallbackReason,
    };
  }
  return {
    fallback: "reshoot-checklist",
    fallbackReason: options.fallbackReason,
    reshootSpec: options.reshootSpec,
  };
}

/** 构造标准补拍清单规格，确保任何缺失实证图片均输出可执行补拍要求。 */
export function buildReshootSpec(input: {
  page: string;
  slot: string;
  sku?: string;
  reason: string;
  hint?: Partial<ReshootSpec>;
}): ReshootSpec {
  return {
    page: input.hint?.page ?? input.page,
    slot: input.hint?.slot ?? input.slot,
    ...(input.hint?.sku ?? input.sku ? { sku: input.hint?.sku ?? input.sku } : {}),
    angle: input.hint?.angle ?? (input.sku ? "front-three-quarter" : "wide-environment"),
    minWidth: input.hint?.minWidth ?? 1600,
    minHeight: input.hint?.minHeight ?? 1000,
    reason: input.hint?.reason ?? input.reason,
  };
}

/** 原子写入二进制或 JSON 文件，避免并发读写产生半截文件。 */
function atomicWriteFile(filePath: string, data: Buffer | string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(tempPath, data, { flag: "wx" });
  renameSync(tempPath, filePath);
}

/** 读取租户持久化图片任务缓存；损坏或缺失时安全返回空缓存。 */
function readTenantCache(cacheFilePath: string, tenantId: string): ImageServiceCacheFile {
  if (!existsSync(cacheFilePath)) {
    return {
      schema_version: 1,
      tenant_id: tenantId,
      updated_at: new Date().toISOString(),
      entries: {},
    };
  }
  try {
    const raw = JSON.parse(readFileSync(cacheFilePath, "utf8")) as unknown;
    const parsed = ImageServiceCacheFileSchema.safeParse(raw);
    if (parsed.success && parsed.data.tenant_id === tenantId) {
      return parsed.data;
    }
  } catch {
    // 损坏缓存忽略重建，绝不阻断建站
  }
  return {
    schema_version: 1,
    tenant_id: tenantId,
    updated_at: new Date().toISOString(),
    entries: {},
  };
}

/** 写入租户持久化图片任务缓存。 */
function writeTenantCache(cacheFilePath: string, cache: ImageServiceCacheFile): void {
  const next: ImageServiceCacheFile = {
    ...cache,
    updated_at: new Date().toISOString(),
  };
  atomicWriteFile(cacheFilePath, JSON.stringify(next, null, 2));
}

/** 解析 MIME 类型对应的扩展名。 */
function extensionForMime(mime?: string, fallbackExt = ".png"): string {
  if (mime === "image/webp") return ".webp";
  if (mime === "image/jpeg") return ".jpg";
  if (mime === "image/svg+xml") return ".svg";
  if (mime === "image/png") return ".png";
  return fallbackExt;
}

/** 纯本地抽象装饰背景 SVG 生成器（零外部请求、仅用于装饰/氛围背景并明确标为示意图）。 */
function renderLocalAbstractBackdropSvg(
  brandColors: readonly string[],
  aspectRatio: string
): Buffer {
  const primary = brandColors[0] && /^#[0-9a-f]{3,8}$/i.test(brandColors[0]) ? brandColors[0] : "#0F172A";
  const accent = brandColors[1] && /^#[0-9a-f]{3,8}$/i.test(brandColors[1]) ? brandColors[1] : "#2563EB";
  const [wPart, hPart] = aspectRatio.split(":").map((n) => Number(n));
  const width = 1600;
  const height =
    Number.isFinite(wPart) && Number.isFinite(hPart) && wPart > 0 && hPart > 0
      ? Math.max(600, Math.round((width * hPart) / wPart))
      : 900;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Abstract decorative illustration">`,
    "<defs>",
    `<linearGradient id="sf-bg" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0%" stop-color="${primary}" stop-opacity="0.96"/>`,
    `<stop offset="100%" stop-color="${accent}" stop-opacity="0.72"/>`,
    "</linearGradient>",
    "</defs>",
    `<rect width="${width}" height="${height}" fill="url(#sf-bg)"/>`,
    `<circle cx="${Math.round(width * 0.78)}" cy="${Math.round(height * 0.28)}" r="${Math.round(height * 0.42)}" fill="#FFFFFF" fill-opacity="0.06"/>`,
    `<circle cx="${Math.round(width * 0.18)}" cy="${Math.round(height * 0.82)}" r="${Math.round(height * 0.34)}" fill="${accent}" fill-opacity="0.16"/>`,
    "</svg>",
  ].join("");
  return Buffer.from(svg, "utf8");
}

/** 将 6 位十六进制颜色解析为 RGB 分量，非法输入回退中性浅灰 `#F4F6F9`。 */
function parseHexRgb(hex: string | undefined, fallback = "#F4F6F9"): [number, number, number] {
  const candidate = hex && /^#[0-9a-f]{6}$/i.test(hex.trim()) ? hex.trim() : fallback;
  const normalized = /^#[0-9a-f]{6}$/i.test(candidate) ? candidate : "#F4F6F9";
  return [
    Number.parseInt(normalized.slice(1, 3), 16),
    Number.parseInt(normalized.slice(3, 5), 16),
    Number.parseInt(normalized.slice(5, 7), 16),
  ];
}

/** 按比例混合两个 RGB 十六进制颜色并输出标准 6 位十六进制字符串。 */
function mixHexColors(hexA: string, hexB: string, ratioB: number): string {
  const t = Math.min(1, Math.max(0, ratioB));
  const [r1, g1, b1] = parseHexRgb(hexA);
  const [r2, g2, b2] = parseHexRgb(hexB);
  const toHex = (n: number): string =>
    Math.min(255, Math.max(0, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r1 * (1 - t) + r2 * t)}${toHex(g1 * (1 - t) + g2 * t)}${toHex(b1 * (1 - t) + b2 * t)}`;
}

/** 构造中性/品牌工业展台渐变背景与底部柔和椭圆接触阴影 SVG（支持纯底板或透明叠层阴影）。 */
function buildStudioPedestalSvg(params: {
  width: number;
  height: number;
  neutralBackgroundColor: string;
  brandAccentColor?: string;
  shadowCx: number;
  shadowCy: number;
  shadowRx: number;
  shadowRy: number;
  horizonY: number;
  shadowOnly?: boolean;
}): string {
  const baseHex = /^#[0-9a-f]{6}$/i.test(params.neutralBackgroundColor.trim())
    ? params.neutralBackgroundColor.trim()
    : "#F4F6F9";
  const tintedBase =
    params.brandAccentColor && /^#[0-9a-f]{6}$/i.test(params.brandAccentColor.trim())
      ? mixHexColors(baseHex, params.brandAccentColor.trim(), 0.06)
      : baseHex;
  const topWall = mixHexColors(tintedBase, "#FFFFFF", 0.42);
  const midWall = tintedBase;
  const floorStart = mixHexColors(tintedBase, "#CBD5E1", 0.24);
  const floorEnd = mixHexColors(tintedBase, "#94A3B8", 0.36);
  const horizonPct = Math.round((params.horizonY / Math.max(1, params.height)) * 100);

  const backdropLayers = params.shadowOnly
    ? ""
    : [
        `<rect width="${params.width}" height="${params.height}" fill="url(#sf-studio-wall)"/>`,
        `<rect y="${params.horizonY}" width="${params.width}" height="${Math.max(1, params.height - params.horizonY)}" fill="url(#sf-studio-floor)"/>`,
        `<line x1="0" y1="${params.horizonY}" x2="${params.width}" y2="${params.horizonY}" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="1"/>`,
      ].join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${params.width}" height="${params.height}" viewBox="0 0 ${params.width} ${params.height}">`,
    "<defs>",
    `<linearGradient id="sf-studio-wall" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="${topWall}"/>`,
    `<stop offset="${Math.max(20, Math.min(85, horizonPct))}%" stop-color="${midWall}"/>`,
    `<stop offset="100%" stop-color="${floorStart}"/>`,
    "</linearGradient>",
    `<linearGradient id="sf-studio-floor" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="${floorStart}"/>`,
    `<stop offset="100%" stop-color="${floorEnd}"/>`,
    "</linearGradient>",
    `<radialGradient id="sf-contact-shadow" cx="50%" cy="50%" r="50%">`,
    `<stop offset="0%" stop-color="#0F172A" stop-opacity="0.28"/>`,
    `<stop offset="55%" stop-color="#0F172A" stop-opacity="0.12"/>`,
    `<stop offset="100%" stop-color="#0F172A" stop-opacity="0"/>`,
    "</radialGradient>",
    "</defs>",
    backdropLayers,
    `<ellipse cx="${params.shadowCx.toFixed(1)}" cy="${params.shadowCy.toFixed(1)}" rx="${params.shadowRx.toFixed(1)}" ry="${params.shadowRy.toFixed(1)}" fill="url(#sf-contact-shadow)"/>`,
    "</svg>",
  ].join("");
}

/**
 * 默认本地前景锁定展台合成器（异步 sharp）：
 * - 对含透明通道的 PNG/WebP 前景（如 PDF `/SMask` 提取或抠图透明件），在中性/品牌工业展台渐变底板与柔和椭圆接触阴影上完成本地合成；
 * - 对全部不透明前景像素（`alpha === 255`）执行严格逐像素锁定拷贝，100% 保证零重绘、零色偏；
 * - 对无透明通道的不透明原图或不可解码输入直接原样写入输出路径，绝不修改原始素材文件。
 */
export async function defaultLocalCompositor(
  input: LocalCompositeInput
): Promise<LocalCompositeOutput> {
  const sharpFactory = loadSharpInProcess();
  if (!sharpFactory) {
    atomicWriteFile(input.outputPath, input.foregroundBuffer);
    return {
      outputBuffer: input.foregroundBuffer,
      outputPath: input.outputPath,
      cutoutMetrics: input.cutoutMetrics,
    };
  }

  let fgRaw: { data: Buffer; info: { width: number; height: number; channels: number } };
  try {
    fgRaw = await sharpFactory(input.foregroundBuffer, { failOn: "none" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch {
    atomicWriteFile(input.outputPath, input.foregroundBuffer);
    return {
      outputBuffer: input.foregroundBuffer,
      outputPath: input.outputPath,
      cutoutMetrics: input.cutoutMetrics,
    };
  }

  const { width, height } = fgRaw.info;
  const fgData = fgRaw.data;
  const pixelCount = width * height;
  if (width <= 0 || height <= 0 || fgData.length < pixelCount * 4) {
    atomicWriteFile(input.outputPath, input.foregroundBuffer);
    return {
      outputBuffer: input.foregroundBuffer,
      outputPath: input.outputPath,
      cutoutMetrics: input.cutoutMetrics,
    };
  }

  let transparentPixels = 0;
  let opaquePixels = 0;
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = fgData[(y * width + x) * 4 + 3] ?? 255;
      if (alpha <= 16) {
        transparentPixels += 1;
      } else {
        if (alpha === 255) opaquePixels += 1;
        if (alpha >= 32) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  // 非透明前景图无需叠加展台底板，直接无损输出原前景像素
  if (transparentPixels === 0 || maxX < minX || maxY < minY) {
    atomicWriteFile(input.outputPath, input.foregroundBuffer);
    return {
      outputBuffer: input.foregroundBuffer,
      outputPath: input.outputPath,
      cutoutMetrics: input.cutoutMetrics,
    };
  }

  const fgW = maxX - minX + 1;
  const fgH = maxY - minY + 1;
  const shadowCx = minX + fgW / 2;
  const shadowCy = Math.min(height - 2, maxY + Math.max(1, Math.round(fgH * 0.025)));
  const shadowRx = Math.max(6, Math.round(fgW * 0.44));
  const shadowRy = Math.max(3, Math.round(Math.min(fgH * 0.08, height * 0.065)));
  const horizonY = Math.min(
    height - 1,
    Math.max(Math.round(height * 0.56), Math.round(maxY - fgH * 0.1))
  );

  let useExternalBackdrop = false;
  if (input.backgroundBuffer.length > 0) {
    try {
      const bgMeta = await sharpFactory(input.backgroundBuffer, { failOn: "none" }).metadata();
      if ((bgMeta.width ?? 0) > 16 && (bgMeta.height ?? 0) > 16) {
        useExternalBackdrop = true;
      }
    } catch {
      useExternalBackdrop = false;
    }
  }

  let bgData: Buffer;
  if (useExternalBackdrop) {
    const shadowOverlaySvg = buildStudioPedestalSvg({
      width,
      height,
      neutralBackgroundColor: input.neutralBackgroundColor,
      brandAccentColor: input.brandAccentColor,
      shadowCx,
      shadowCy,
      shadowRx,
      shadowRy,
      horizonY,
      shadowOnly: true,
    });
    const renderedBg = await sharpFactory(input.backgroundBuffer, { failOn: "none" })
      .resize(width, height, { fit: "cover" })
      .composite([{ input: Buffer.from(shadowOverlaySvg, "utf8"), top: 0, left: 0 }])
      .ensureAlpha()
      .raw()
      .toBuffer();
    bgData = renderedBg;
  } else {
    const pedestalSvg = buildStudioPedestalSvg({
      width,
      height,
      neutralBackgroundColor: input.neutralBackgroundColor,
      brandAccentColor: input.brandAccentColor,
      shadowCx,
      shadowCy,
      shadowRx,
      shadowRy,
      horizonY,
      shadowOnly: false,
    });
    bgData = await sharpFactory(Buffer.from(pedestalSvg, "utf8"))
      .resize(width, height, { fit: "fill" })
      .ensureAlpha()
      .raw()
      .toBuffer();
  }

  // 逐像素前景锁定合成：alpha === 255 的不透明前景像素 100% 原样保留，仅在透明与半透明边缘混合展台底板与接触阴影。
  const composedRaw = Buffer.allocUnsafe(pixelCount * 4);
  for (let i = 0; i < pixelCount; i += 1) {
    const idx = i * 4;
    const fgA = fgData[idx + 3] ?? 0;
    if (fgA === 255) {
      composedRaw[idx] = fgData[idx] ?? 0;
      composedRaw[idx + 1] = fgData[idx + 1] ?? 0;
      composedRaw[idx + 2] = fgData[idx + 2] ?? 0;
      composedRaw[idx + 3] = 255;
    } else if (fgA === 0) {
      composedRaw[idx] = bgData[idx] ?? 244;
      composedRaw[idx + 1] = bgData[idx + 1] ?? 246;
      composedRaw[idx + 2] = bgData[idx + 2] ?? 249;
      composedRaw[idx + 3] = 255;
    } else {
      const a = fgA / 255;
      const inv = 1 - a;
      composedRaw[idx] = Math.round((fgData[idx] ?? 0) * a + (bgData[idx] ?? 244) * inv);
      composedRaw[idx + 1] = Math.round(
        (fgData[idx + 1] ?? 0) * a + (bgData[idx + 1] ?? 246) * inv
      );
      composedRaw[idx + 2] = Math.round(
        (fgData[idx + 2] ?? 0) * a + (bgData[idx + 2] ?? 249) * inv
      );
      composedRaw[idx + 3] = 255;
    }
  }

  const outExt = extname(input.outputPath).toLowerCase();
  const encoder = sharpFactory(composedRaw, {
    raw: { width, height, channels: 4 },
  });
  let outputBuffer: Buffer;
  if (outExt === ".webp") {
    outputBuffer = await encoder.webp({ lossless: true, effort: 2 }).toBuffer();
  } else if (outExt === ".avif") {
    outputBuffer = await encoder.avif({ quality: 82, effort: 1 }).toBuffer();
  } else if (outExt === ".jpg" || outExt === ".jpeg") {
    outputBuffer = await encoder.jpeg({ quality: 92 }).toBuffer();
  } else {
    outputBuffer = await encoder.png({ compressionLevel: 6 }).toBuffer();
  }

  atomicWriteFile(input.outputPath, outputBuffer);
  const resolvedMetrics: CutoutQualityMetrics = {
    transparentRatio: Number((transparentPixels / pixelCount).toFixed(4)),
    foregroundCoverageRatio: Number((opaquePixels / pixelCount).toFixed(4)),
    ...(input.cutoutMetrics ?? {}),
  };
  return {
    outputBuffer,
    outputPath: input.outputPath,
    cutoutMetrics: resolvedMetrics,
  };
}

/** 带超时的 Promise 包装器，超时后触发 AbortController 并抛出明确超时错误。 */
async function runWithTimeout<T>(
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`image-provider-timeout:${timeoutMs}ms`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([run(controller.signal), timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** 识别传输层异常类型以便记录精确降级原因。 */
function classifyProviderError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  if (lower.includes("timeout") || lower.includes("abort")) return "provider-timeout";
  if (lower.includes("quota") || lower.includes("429") || lower.includes("rate limit") || lower.includes("exhaust")) {
    return "provider-quota-exceeded";
  }
  return `provider-error:${message.slice(0, 120)}`;
}

/**
 * 受控修图与生图服务适配器（WP-11）：
 * - `edit`：锁定前景像素，仅生成中性背景并本地合成，边缘质检失败自动回退原图；
 * - `generate`：仅允许装饰与概念插画，实证图片一律拒生成并输出补拍清单；
 * - 全流程受租户边界校验、隐私双授权、外发脱敏、持久化幂等缓存、单站预算与过期构建拦截保护。
 */
export class ImageServiceAdapter {
  private readonly privacy: Required<ImageServicePrivacyConfig>;
  private readonly budget: ImageServiceBudgetConfig;
  private readonly modelVersion: string;
  private readonly transport?: ImageProviderTransport;
  private readonly localCompositor: LocalForegroundCompositor;
  private readonly estimatedCallCostUsd: number;
  private readonly siteUsage = new Map<string, { calls: number; costUsd: number }>();

  constructor(options: ImageServiceAdapterOptions = {}) {
    const dualOptIn =
      options.privacy?.tenantAllowExternalMedia === true &&
      options.privacy?.serverExternalImageEnabled === true;
    const privacyMode: ImagePrivacyMode =
      options.privacy?.privacyMode ?? (dualOptIn ? "external-opt-in" : "private-local-only");

    this.privacy = {
      privacyMode,
      tenantAllowExternalMedia: options.privacy?.tenantAllowExternalMedia === true,
      serverExternalImageEnabled: options.privacy?.serverExternalImageEnabled === true,
    };
    this.budget = {
      maxCallsPerSite: options.budget?.maxCallsPerSite ?? DEFAULT_IMAGE_SERVICE_MAX_CALLS_PER_SITE,
      maxCostUsdPerSite:
        options.budget?.maxCostUsdPerSite ?? DEFAULT_IMAGE_SERVICE_MAX_COST_USD_PER_SITE,
      timeoutMs: options.budget?.timeoutMs ?? DEFAULT_IMAGE_SERVICE_TIMEOUT_MS,
    };
    this.modelVersion =
      options.modelVersion ?? options.transport?.modelVersion ?? DEFAULT_IMAGE_MODEL_VERSION;
    this.transport = options.transport;
    this.localCompositor = options.localCompositor ?? defaultLocalCompositor;
    this.estimatedCallCostUsd = Math.max(0, options.estimatedCallCostUsd ?? 0.05);
  }

  /** 返回当前生效的隐私模式。 */
  getPrivacyMode(): ImagePrivacyMode {
    return this.privacy.privacyMode;
  }

  /** 返回当前是否允许调用外部图片供应商。 */
  canCallExternalProvider(): boolean {
    return isExternalImageCallPermitted(this.privacy) && Boolean(this.transport);
  }

  /** 查询指定租户当前站级预算消耗状态。 */
  getSiteBudgetStatus(tenantId: string): SiteBudgetStatus {
    const usage = this.siteUsage.get(tenantId) ?? { calls: 0, costUsd: 0 };
    return {
      tenantId,
      callsUsed: usage.calls,
      maxCallsPerSite: this.budget.maxCallsPerSite,
      costSpentUsd: Number(usage.costUsd.toFixed(4)),
      maxCostUsdPerSite: this.budget.maxCostUsdPerSite,
      remainingCalls: Math.max(0, this.budget.maxCallsPerSite - usage.calls),
      remainingCostUsd: Number(Math.max(0, this.budget.maxCostUsdPerSite - usage.costUsd).toFixed(4)),
    };
  }

  /** 检查并预校验租户预算，超限时返回具体降级原因。 */
  private checkBudgetExceeded(tenantId: string): string | undefined {
    const usage = this.siteUsage.get(tenantId) ?? { calls: 0, costUsd: 0 };
    if (usage.calls >= this.budget.maxCallsPerSite) {
      return `budget-calls-exceeded:${usage.calls}/${this.budget.maxCallsPerSite}`;
    }
    if (
      usage.costUsd >= this.budget.maxCostUsdPerSite ||
      usage.costUsd + this.estimatedCallCostUsd > this.budget.maxCostUsdPerSite + 1e-9
    ) {
      return `budget-cost-exceeded:$${usage.costUsd.toFixed(2)}/$${this.budget.maxCostUsdPerSite.toFixed(2)}`;
    }
    return undefined;
  }

  /** 记录已发生的单次外部调用与费用。 */
  private recordBudgetCharge(tenantId: string, costUsd: number): void {
    const safeCost = Number.isFinite(costUsd) && costUsd > 0 ? costUsd : 0;
    const prev = this.siteUsage.get(tenantId) ?? { calls: 0, costUsd: 0 };
    this.siteUsage.set(tenantId, {
      calls: prev.calls + 1,
      costUsd: Number((prev.costUsd + safeCost).toFixed(6)),
    });
  }

  /** 解析当前租户的持久化缓存路径并校验租户边界。 */
  private resolveCachePath(
    tenantId: string,
    workspaceRoot: string,
    cacheWorkspaceDir?: string,
    tenantWorkspaceDir?: string
  ): string {
    const cacheBase = resolveTenantRoot(tenantId, workspaceRoot, cacheWorkspaceDir ?? tenantWorkspaceDir);
    const cacheFile = join(cacheBase, "dossier", "artifacts", IMAGE_SERVICE_CACHE_FILENAME);
    return assertTenantAssetPath({
      tenantId,
      workspaceRoot,
      tenantWorkspaceDir: cacheBase,
      assetPath: cacheFile,
      label: "图片服务缓存路径",
    });
  }

  /** 检查异步结果是否存在构建版本过期冲突。 */
  private isResultStale(
    expectedBuildRevision?: string,
    resultBuildRevision?: string,
    getCurrentBuildRevision?: () => string
  ): boolean {
    if (expectedBuildRevision && getCurrentBuildRevision) {
      const latest = getCurrentBuildRevision();
      if (isStaleBuildResult(latest, expectedBuildRevision)) return true;
    }
    if (expectedBuildRevision && resultBuildRevision) {
      if (isStaleBuildResult(expectedBuildRevision, resultBuildRevision)) return true;
    }
    return false;
  }

  /**
   * 受控修图入口（抠图换中性背景 / 前景锁定本地合成）：
   * - 严禁跨租户读取或写入；
   * - 标题压住主体时先推荐布局调整（Layout-before-outpaint），绝不重绘产品/接口/铭牌/Logo/认证；
   * - 命中持久化任务缓存直接复用且 `costUsd: 0`；
   * - 边缘/透明/孔洞质检失败自动回退原图；
   * - 隐私关闭、预算超限、超时或过期构建均安全降级。
   */
  async edit(request: ImageEditRequest): Promise<ImageEditResult> {
    assertTenantAssetId(request.tenantId, request.sourceAssetId);
    const sourcePath = assertTenantAssetPath({
      tenantId: request.tenantId,
      workspaceRoot: request.workspaceRoot,
      tenantWorkspaceDir: request.tenantWorkspaceDir,
      assetPath: request.sourceAssetPath,
      assetTenantId: request.sourceAssetTenantId,
      label: "源素材路径",
    });
    const outputDir = assertTenantAssetPath({
      tenantId: request.tenantId,
      workspaceRoot: request.workspaceRoot,
      tenantWorkspaceDir: request.tenantWorkspaceDir,
      assetPath: request.outputDir,
      label: "修图输出目录",
    });
    const fallbackPath = request.verifiedFallbackAssetPath
      ? assertTenantAssetPath({
          tenantId: request.tenantId,
          workspaceRoot: request.workspaceRoot,
          tenantWorkspaceDir: request.tenantWorkspaceDir,
          assetPath: request.verifiedFallbackAssetPath,
          assetTenantId: request.verifiedFallbackTenantId,
          label: "降级旧图路径",
        })
      : existsSync(sourcePath)
        ? sourcePath
        : undefined;

    const editKind: ImageEditKind = request.editKind ?? "cutout-neutral-background";
    const modelVersion = request.modelVersion ?? this.modelVersion;
    const externalPermitted = isExternalImageCallPermitted(this.privacy);
    const hasSourceFile = existsSync(sourcePath);
    const sourceBuffer = hasSourceFile ? readFileSync(sourcePath) : undefined;
    const sourceHash = sourceBuffer ? sha256Hex(sourceBuffer) : sha256Hex(`missing:${sourcePath}`);
    const editRules = [
      editKind,
      "foreground-locked",
      "no-redraw-product-ports-nameplates-logos-certs",
      ...(request.neutralBackgroundColor ? [`bg:${request.neutralBackgroundColor}`] : []),
      ...(request.editRules ?? []),
    ];
    const taskKey = computeImageTaskKey({
      tenantId: request.tenantId,
      sourceHash,
      purpose: request.purpose,
      aspectRatio: request.aspectRatio,
      editRules,
      modelVersion,
    });
    const reshootSpec = buildReshootSpec({
      page: request.page,
      slot: request.slot,
      sku: request.sku,
      reason: "原图缺失或无法安全抠图合成，需补拍清晰实拍图",
      hint: request.reshootHint,
    });

    // 1. 禁止重绘真实产品/接口/铭牌/Logo/认证；标题压图时遵守 Layout-before-outpaint
    if (request.redrawRequested) {
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: "forbid-redraw-product-ports-nameplates-logos-certifications",
        reshootSpec,
      });
      return {
        status: "layout-recommended",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        assetPath: fb.assetPath,
        provenance: fb.assetPath ? (request.sourceProvenance ?? "original") : undefined,
        foregroundLocked: true,
        usedOriginalPhoto: Boolean(fb.assetPath && fb.assetPath === sourcePath),
        layoutBeforeOutpaintApplied: true,
        recommendedLayout: "split-layout",
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        externalCallPermitted: externalPermitted,
        externalCallAttempted: false,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    if (
      request.titleCollidesWithSubject ||
      (editKind === "outpaint" &&
        (REAL_EVIDENCE_KINDS.has(request.evidence) || !request.allowDecorativeOutpaint))
    ) {
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: "layout-before-outpaint",
        reshootSpec,
      });
      return {
        status: "layout-recommended",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        assetPath: fb.assetPath,
        provenance: fb.assetPath ? (request.sourceProvenance ?? "original") : undefined,
        foregroundLocked: true,
        usedOriginalPhoto: Boolean(fb.assetPath && fb.assetPath === sourcePath),
        layoutBeforeOutpaintApplied: true,
        recommendedLayout: request.titleCollidesWithSubject ? "split-layout" : "move-title",
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        externalCallPermitted: externalPermitted,
        externalCallAttempted: false,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    // 2. 源文件缺失时走确定性降级链
    if (!sourceBuffer) {
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: "source-asset-missing",
        reshootSpec,
      });
      return {
        status: "fallback",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        assetPath: fb.assetPath,
        provenance: fb.assetPath ? (request.sourceProvenance ?? "legacy-verified") : undefined,
        foregroundLocked: true,
        usedOriginalPhoto: false,
        layoutBeforeOutpaintApplied: false,
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        externalCallPermitted: externalPermitted,
        externalCallAttempted: false,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    // 3. 本地预检抠图边缘/透明/孔洞质量，不达标直接回退原图，不浪费外部调用
    if (request.cutoutMetrics) {
      const preCheck = validateCutoutQuality(request.cutoutMetrics);
      if (!preCheck.passed) {
        return {
          status: "fallback",
          taskKey,
          cacheHit: false,
          costUsd: 0,
          assetPath: sourcePath,
          provenance: request.sourceProvenance ?? "original",
          foregroundLocked: true,
          usedOriginalPhoto: true,
          layoutBeforeOutpaintApplied: false,
          cutoutCheck: preCheck,
          fallback: "verified-old-image",
          fallbackReason: `cutout-edge-check-failed:${preCheck.reasons.join(",")}`,
          externalCallPermitted: externalPermitted,
          externalCallAttempted: false,
          forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
        };
      }
    }

    // 4. 命中持久幂等缓存 -> 直接复用且零重复计费
    const cacheFilePath = this.resolveCachePath(
      request.tenantId,
      request.workspaceRoot,
      request.cacheWorkspaceDir,
      request.tenantWorkspaceDir
    );
    const cache = readTenantCache(cacheFilePath, request.tenantId);
    const cached = cache.entries[taskKey];
    if (cached && cached.operation === "edit" && existsSync(cached.assetPath)) {
      if (this.isResultStale(request.expectedBuildRevision, undefined, request.getCurrentBuildRevision)) {
        const fb = resolveMediaFallback({
          verifiedOldImagePath: fallbackPath,
          required: request.required,
          fallbackReason: "stale-build-revision",
          reshootSpec,
        });
        return {
          status: "stale-rejected",
          taskKey,
          cacheHit: false,
          costUsd: 0,
          assetPath: fb.assetPath,
          foregroundLocked: true,
          usedOriginalPhoto: Boolean(fb.assetPath === sourcePath),
          layoutBeforeOutpaintApplied: false,
          fallback: fb.fallback,
          fallbackReason: fb.fallbackReason,
          reshootSpec: fb.reshootSpec,
          externalCallPermitted: externalPermitted,
          externalCallAttempted: false,
          staleRejected: true,
          buildRevision: request.expectedBuildRevision,
          forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
        };
      }
      return {
        status: "completed",
        taskKey,
        cacheHit: true,
        costUsd: 0,
        assetPath: cached.assetPath,
        provenance: "composite",
        usage: cached.usage,
        derivation: cached.derivation,
        foregroundLocked: true,
        usedOriginalPhoto: false,
        layoutBeforeOutpaintApplied: false,
        externalCallPermitted: externalPermitted,
        externalCallAttempted: false,
        buildRevision: request.expectedBuildRevision,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    // 5. 默认私有本地门禁：未获双授权或未配置外部供应商时，绝不发起外部调用，回退原图
    if (!externalPermitted || !this.transport?.generateBackground) {
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: externalPermitted ? "image-provider-unconfigured" : "privacy-local-only",
        reshootSpec,
      });
      return {
        status: "fallback",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        assetPath: fb.assetPath,
        provenance: fb.assetPath ? (request.sourceProvenance ?? "original") : undefined,
        foregroundLocked: true,
        usedOriginalPhoto: Boolean(fb.assetPath === sourcePath),
        layoutBeforeOutpaintApplied: false,
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        externalCallPermitted: externalPermitted,
        externalCallAttempted: false,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    // 6. 单站预算护栏
    const budgetReason = this.checkBudgetExceeded(request.tenantId);
    if (budgetReason) {
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: budgetReason,
        reshootSpec,
      });
      return {
        status: "fallback",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        assetPath: fb.assetPath,
        provenance: fb.assetPath ? (request.sourceProvenance ?? "original") : undefined,
        foregroundLocked: true,
        usedOriginalPhoto: Boolean(fb.assetPath === sourcePath),
        layoutBeforeOutpaintApplied: false,
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        budgetExceeded: true,
        externalCallPermitted: true,
        externalCallAttempted: false,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    // 7. 构造脱敏外部载荷（仅允许生成中性背景，前景锁定）并受超时控制调用
    const rawPayload: SanitizedExternalEditPayload & Record<string, unknown> = {
      ...(request.extraContext ?? {}),
      taskKey,
      operation: "background-only",
      purpose: request.purpose,
      aspectRatio: request.aspectRatio,
      neutralBackgroundColor: request.neutralBackgroundColor ?? "#F8FAFC",
      brandColors: (request.brandColors ?? []).slice(0, 4),
      editRules,
      forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      modelVersion,
      foregroundLocked: true,
      sourceHash,
      sourceImageBase64: sourceBuffer.toString("base64"),
    };
    const sanitizedPayload = sanitizeExternalImagePayload<SanitizedExternalEditPayload>(rawPayload);

    let providerResp: ProviderBackgroundResponse;
    try {
      providerResp = await runWithTimeout(this.budget.timeoutMs, (signal) =>
        this.transport!.generateBackground!(sanitizedPayload, signal)
      );
    } catch (error) {
      const reason = classifyProviderError(error);
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: reason,
        reshootSpec,
      });
      return {
        status: "fallback",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        assetPath: fb.assetPath,
        provenance: fb.assetPath ? (request.sourceProvenance ?? "original") : undefined,
        foregroundLocked: true,
        usedOriginalPhoto: Boolean(fb.assetPath === sourcePath),
        layoutBeforeOutpaintApplied: false,
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        externalCallPermitted: true,
        externalCallAttempted: true,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    this.recordBudgetCharge(request.tenantId, providerResp.costUsd);

    // 8. 过期构建版本拦截：异步结果返回时若候选已更新，严禁落盘覆盖新版
    if (
      this.isResultStale(
        request.expectedBuildRevision,
        providerResp.buildRevision,
        request.getCurrentBuildRevision
      )
    ) {
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: "stale-build-revision",
        reshootSpec,
      });
      return {
        status: "stale-rejected",
        taskKey,
        cacheHit: false,
        costUsd: providerResp.costUsd,
        assetPath: fb.assetPath,
        foregroundLocked: true,
        usedOriginalPhoto: Boolean(fb.assetPath === sourcePath),
        layoutBeforeOutpaintApplied: false,
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        externalCallPermitted: true,
        externalCallAttempted: true,
        staleRejected: true,
        buildRevision: providerResp.buildRevision ?? request.expectedBuildRevision,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    // 9. 供应商返回遮罩质检：若边缘/孔洞不合格，自动回退原图
    const cutoutCheck = validateCutoutQuality(providerResp.cutoutMetrics ?? request.cutoutMetrics);
    if (!cutoutCheck.passed) {
      return {
        status: "fallback",
        taskKey,
        cacheHit: false,
        costUsd: providerResp.costUsd,
        assetPath: sourcePath,
        provenance: request.sourceProvenance ?? "original",
        foregroundLocked: true,
        usedOriginalPhoto: true,
        layoutBeforeOutpaintApplied: false,
        cutoutCheck,
        fallback: "verified-old-image",
        fallbackReason: `cutout-edge-check-failed:${cutoutCheck.reasons.join(",")}`,
        externalCallPermitted: true,
        externalCallAttempted: true,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    // 10. 本地合成器合并前景与中性背景，绝不修改原件，产出标记为 composite
    const ext = extensionForMime(providerResp.mimeType, extname(sourcePath) || ".png");
    const outPath = assertTenantAssetPath({
      tenantId: request.tenantId,
      workspaceRoot: request.workspaceRoot,
      tenantWorkspaceDir: request.tenantWorkspaceDir,
      assetPath: join(outputDir, `composite-${taskKey.slice(0, 16)}${ext}`),
      label: "合成图输出路径",
    });
    const composed = await this.localCompositor({
      foregroundBuffer: sourceBuffer,
      foregroundPath: sourcePath,
      backgroundBuffer: providerResp.backgroundBuffer,
      outputPath: outPath,
      neutralBackgroundColor: request.neutralBackgroundColor ?? "#F8FAFC",
      brandAccentColor: request.brandColors?.[0],
      cutoutMetrics: providerResp.cutoutMetrics,
    });
    const postCheck = composed.cutoutMetrics
      ? validateCutoutQuality(composed.cutoutMetrics)
      : cutoutCheck;
    if (!postCheck.passed) {
      return {
        status: "fallback",
        taskKey,
        cacheHit: false,
        costUsd: providerResp.costUsd,
        assetPath: sourcePath,
        provenance: request.sourceProvenance ?? "original",
        foregroundLocked: true,
        usedOriginalPhoto: true,
        layoutBeforeOutpaintApplied: false,
        cutoutCheck: postCheck,
        fallback: "verified-old-image",
        fallbackReason: `cutout-edge-check-failed:${postCheck.reasons.join(",")}`,
        externalCallPermitted: true,
        externalCallAttempted: true,
        forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
      };
    }

    const outputHash = sha256Hex(composed.outputBuffer);
    const resolvedModel = providerResp.modelVersion ?? modelVersion;
    const derivation: MediaDerivation = {
      sourceAssetId: request.sourceAssetId,
      sourceHash,
      steps: ["foreground-lock", "neutral-bg-generate", "cutout-edge-validate", "local-composite"],
      outputHash,
      version: resolvedModel,
    };
    const usage: MediaUsage = "illustration";

    const entry: CachedEntry = {
      taskKey,
      operation: "edit",
      createdAt: new Date().toISOString(),
      modelVersion: resolvedModel,
      assetPath: composed.outputPath,
      outputHash,
      provenance: "composite",
      usage,
      isIllustration: true,
      originalCostUsd: providerResp.costUsd,
      derivation,
    };
    cache.entries[taskKey] = entry;
    writeTenantCache(cacheFilePath, cache);

    return {
      status: "completed",
      taskKey,
      cacheHit: false,
      costUsd: providerResp.costUsd,
      assetPath: composed.outputPath,
      provenance: "composite",
      usage,
      derivation,
      foregroundLocked: true,
      usedOriginalPhoto: false,
      layoutBeforeOutpaintApplied: false,
      cutoutCheck: postCheck,
      externalCallPermitted: true,
      externalCallAttempted: true,
      buildRevision: providerResp.buildRevision ?? request.expectedBuildRevision,
      forbiddenRedrawTargets: FORBIDDEN_REDRAW_TARGETS,
    };
  }

  /**
   * 受控生图入口（仅允许抽象封面 / 氛围背景 / 概念插画）：
   * - 实证图片（真实产品、厂房、证书、客户案例）严格拒绝生成，仅返回结构化补拍清单（`fallback: "reshoot-checklist"`）；
   * - 技术图缺少已核验工程来源时同样拒绝生成；
   * - 合法生成图统一盖戳 `provenance: "generated"`、`usage: "decoration" | "illustration"`、`isIllustration: true`（“示意图”）；
   * - 遵守默认私有模式、脱敏外发、持久化幂等缓存（`costUsd: 0`）、单站预算与过期构建版本拦截。
   */
  async generate(request: ImageGenerateRequest): Promise<ImageGenerateResult> {
    const outputDir = assertTenantAssetPath({
      tenantId: request.tenantId,
      workspaceRoot: request.workspaceRoot,
      tenantWorkspaceDir: request.tenantWorkspaceDir,
      assetPath: request.outputDir,
      label: "生图输出目录",
    });
    const fallbackPath = request.verifiedFallbackAssetPath
      ? assertTenantAssetPath({
          tenantId: request.tenantId,
          workspaceRoot: request.workspaceRoot,
          tenantWorkspaceDir: request.tenantWorkspaceDir,
          assetPath: request.verifiedFallbackAssetPath,
          assetTenantId: request.verifiedFallbackTenantId,
          label: "降级旧图路径",
        })
      : undefined;

    const modelVersion = request.modelVersion ?? this.modelVersion;
    const externalPermitted = isExternalImageCallPermitted(this.privacy);
    const usage: "decoration" | "illustration" =
      request.usage ?? (request.evidence === "illustration" ? "illustration" : "decoration");
    const editRules = [
      `usage:${usage}`,
      ...(request.subjectKind ? [`subject:${request.subjectKind}`] : []),
      ...(request.compositionHint ? [`comp:${request.compositionHint}`] : []),
      ...(request.textSafeArea ? [`safe:${request.textSafeArea}`] : []),
      ...(request.brandColors ?? []).map((c) => `color:${c}`),
    ];
    const taskKey = computeImageTaskKey({
      tenantId: request.tenantId,
      sourceHash: sha256Hex(`generate:${request.page}:${request.slot}:${request.purpose}`),
      purpose: request.purpose,
      aspectRatio: request.aspectRatio,
      editRules,
      modelVersion,
    });

    // 1. 严格反编造拦截：真实产品 / 厂房 / 证书 / 案例严禁生成
    if (
      REAL_EVIDENCE_KINDS.has(request.evidence) ||
      (request.subjectKind && REAL_SUBJECT_KINDS.has(request.subjectKind))
    ) {
      const reshootSpec = buildReshootSpec({
        page: request.page,
        slot: request.slot,
        sku: request.sku,
        reason: `实证素材（${request.evidence}）禁止 AI 生成，请提供真实核验照片`,
        hint: request.reshootHint,
      });
      return {
        status: "refused",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        refused: true,
        refusalReason: `anti-fabrication-refused:${request.evidence}`,
        isIllustration: false,
        fallback: "reshoot-checklist",
        fallbackReason: "missing-verified-evidence",
        reshootSpec,
        externalCallPermitted: externalPermitted,
        externalCallAttempted: false,
      };
    }

    // 2. 技术图必须绑定已核验工程资料来源
    if (request.subjectKind === "technical-diagram" && !request.verifiedEngineeringSource?.trim()) {
      const reshootSpec = buildReshootSpec({
        page: request.page,
        slot: request.slot,
        sku: request.sku,
        reason: "技术图缺少已核验工程资料（CAD/接线图/规格书），禁止凭空生成",
        hint: { angle: "engineering-drawing", ...request.reshootHint },
      });
      return {
        status: "refused",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        refused: true,
        refusalReason: "anti-fabrication-refused:technical-diagram-missing-engineering-source",
        isIllustration: false,
        fallback: "reshoot-checklist",
        fallbackReason: "missing-verified-engineering-source",
        reshootSpec,
        externalCallPermitted: externalPermitted,
        externalCallAttempted: false,
      };
    }

    const reshootSpec = buildReshootSpec({
      page: request.page,
      slot: request.slot,
      sku: request.sku,
      reason: "装饰视觉不可用，建议改用无图布局或补充现场实拍",
      hint: request.reshootHint,
    });

    // 3. 持久化幂等缓存命中 -> 零重复计费
    const cacheFilePath = this.resolveCachePath(
      request.tenantId,
      request.workspaceRoot,
      request.cacheWorkspaceDir,
      request.tenantWorkspaceDir
    );
    const cache = readTenantCache(cacheFilePath, request.tenantId);
    const cached = cache.entries[taskKey];
    if (cached && cached.operation === "generate" && existsSync(cached.assetPath)) {
      if (this.isResultStale(request.expectedBuildRevision, undefined, request.getCurrentBuildRevision)) {
        const fb = resolveMediaFallback({
          verifiedOldImagePath: fallbackPath,
          required: request.required,
          fallbackReason: "stale-build-revision",
          reshootSpec,
        });
        return {
          status: "stale-rejected",
          taskKey,
          cacheHit: false,
          costUsd: 0,
          refused: false,
          assetPath: fb.assetPath,
          isIllustration: false,
          fallback: fb.fallback,
          fallbackReason: fb.fallbackReason,
          reshootSpec: fb.reshootSpec,
          externalCallPermitted: externalPermitted,
          externalCallAttempted: false,
          staleRejected: true,
          buildRevision: request.expectedBuildRevision,
        };
      }
      return {
        status: "completed",
        taskKey,
        cacheHit: true,
        costUsd: 0,
        refused: false,
        assetPath: cached.assetPath,
        provenance: "generated",
        usage: cached.usage,
        isIllustration: true,
        illustrationLabel: ILLUSTRATION_LABELS,
        derivation: cached.derivation,
        externalCallPermitted: externalPermitted,
        externalCallAttempted: false,
        buildRevision: request.expectedBuildRevision,
        providerUsed: "cache",
      };
    }

    // 4. 默认私有本地模式：未获双授权时严禁调用外部供应商
    if (!externalPermitted || !this.transport?.generateImage) {
      if (request.allowLocalSyntheticBackdrop) {
        if (this.isResultStale(request.expectedBuildRevision, undefined, request.getCurrentBuildRevision)) {
          const fb = resolveMediaFallback({
            verifiedOldImagePath: fallbackPath,
            required: request.required,
            fallbackReason: "stale-build-revision",
            reshootSpec,
          });
          return {
            status: "stale-rejected",
            taskKey,
            cacheHit: false,
            costUsd: 0,
            refused: false,
            assetPath: fb.assetPath,
            isIllustration: false,
            fallback: fb.fallback,
            fallbackReason: fb.fallbackReason,
            reshootSpec: fb.reshootSpec,
            externalCallPermitted: externalPermitted,
            externalCallAttempted: false,
            staleRejected: true,
            buildRevision: request.expectedBuildRevision,
          };
        }
        const svgBuffer = renderLocalAbstractBackdropSvg(
          request.brandColors ?? [],
          request.aspectRatio
        );
        const localPath = assertTenantAssetPath({
          tenantId: request.tenantId,
          workspaceRoot: request.workspaceRoot,
          tenantWorkspaceDir: request.tenantWorkspaceDir,
          assetPath: join(outputDir, `generated-${taskKey.slice(0, 16)}.svg`),
          label: "本地生成装饰图路径",
        });
        atomicWriteFile(localPath, svgBuffer);
        const outputHash = sha256Hex(svgBuffer);
        const derivation: MediaDerivation = {
          sourceAssetId: `synthetic:${taskKey.slice(0, 12)}`,
          sourceHash: taskKey,
          steps: ["local-abstract-backdrop", "stamp-generated-illustration"],
          outputHash,
          version: "local-svg-v1",
        };
        cache.entries[taskKey] = {
          taskKey,
          operation: "generate",
          createdAt: new Date().toISOString(),
          modelVersion: "local-svg-v1",
          assetPath: localPath,
          outputHash,
          provenance: "generated",
          usage,
          isIllustration: true,
          originalCostUsd: 0,
          derivation,
        };
        writeTenantCache(cacheFilePath, cache);
        return {
          status: "completed",
          taskKey,
          cacheHit: false,
          costUsd: 0,
          refused: false,
          assetPath: localPath,
          provenance: "generated",
          usage,
          isIllustration: true,
          illustrationLabel: ILLUSTRATION_LABELS,
          derivation,
          externalCallPermitted: externalPermitted,
          externalCallAttempted: false,
          buildRevision: request.expectedBuildRevision,
          providerUsed: "local-only",
        };
      }

      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: externalPermitted ? "image-provider-unconfigured" : "privacy-local-only",
        reshootSpec,
      });
      return {
        status: "fallback",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        refused: false,
        assetPath: fb.assetPath,
        provenance: fb.assetPath ? "legacy-verified" : undefined,
        isIllustration: false,
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        externalCallPermitted: externalPermitted,
        externalCallAttempted: false,
      };
    }

    // 5. 单站预算护栏
    const budgetReason = this.checkBudgetExceeded(request.tenantId);
    if (budgetReason) {
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: budgetReason,
        reshootSpec,
      });
      return {
        status: "fallback",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        refused: false,
        assetPath: fb.assetPath,
        provenance: fb.assetPath ? "legacy-verified" : undefined,
        isIllustration: false,
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        budgetExceeded: true,
        externalCallPermitted: true,
        externalCallAttempted: false,
      };
    }

    // 6. 脱敏外部生图载荷并受超时控制执行
    const rawPayload: SanitizedExternalGeneratePayload & Record<string, unknown> = {
      ...(request.extraContext ?? {}),
      taskKey,
      operation: "generate-decorative",
      purpose: request.purpose,
      aspectRatio: request.aspectRatio,
      brandColors: (request.brandColors ?? []).slice(0, 4),
      ...(request.compositionHint ? { compositionHint: request.compositionHint } : {}),
      ...(request.textSafeArea ? { textSafeArea: request.textSafeArea } : {}),
      forbiddenElements: [
        ...FORBIDDEN_REDRAW_TARGETS,
        ...(request.forbiddenElements ?? []),
      ],
      modelVersion,
      usage,
    };
    const sanitizedPayload =
      sanitizeExternalImagePayload<SanitizedExternalGeneratePayload>(rawPayload);

    let providerResp: ProviderGenerateResponse;
    try {
      providerResp = await runWithTimeout(this.budget.timeoutMs, (signal) =>
        this.transport!.generateImage!(sanitizedPayload, signal)
      );
    } catch (error) {
      const reason = classifyProviderError(error);
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: reason,
        reshootSpec,
      });
      return {
        status: "fallback",
        taskKey,
        cacheHit: false,
        costUsd: 0,
        refused: false,
        assetPath: fb.assetPath,
        provenance: fb.assetPath ? "legacy-verified" : undefined,
        isIllustration: false,
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        externalCallPermitted: true,
        externalCallAttempted: true,
      };
    }

    this.recordBudgetCharge(request.tenantId, providerResp.costUsd);

    // 7. 过期构建版本拦截
    if (
      this.isResultStale(
        request.expectedBuildRevision,
        providerResp.buildRevision,
        request.getCurrentBuildRevision
      )
    ) {
      const fb = resolveMediaFallback({
        verifiedOldImagePath: fallbackPath,
        required: request.required,
        fallbackReason: "stale-build-revision",
        reshootSpec,
      });
      return {
        status: "stale-rejected",
        taskKey,
        cacheHit: false,
        costUsd: providerResp.costUsd,
        refused: false,
        assetPath: fb.assetPath,
        isIllustration: false,
        fallback: fb.fallback,
        fallbackReason: fb.fallbackReason,
        reshootSpec: fb.reshootSpec,
        externalCallPermitted: true,
        externalCallAttempted: true,
        staleRejected: true,
        buildRevision: providerResp.buildRevision ?? request.expectedBuildRevision,
      };
    }

    const ext = extensionForMime(providerResp.mimeType, ".png");
    const outPath = assertTenantAssetPath({
      tenantId: request.tenantId,
      workspaceRoot: request.workspaceRoot,
      tenantWorkspaceDir: request.tenantWorkspaceDir,
      assetPath: join(outputDir, `generated-${taskKey.slice(0, 16)}${ext}`),
      label: "生成装饰图输出路径",
    });
    atomicWriteFile(outPath, providerResp.imageBuffer);
    const outputHash = sha256Hex(providerResp.imageBuffer);
    const resolvedModel = providerResp.modelVersion ?? modelVersion;
    const derivation: MediaDerivation = {
      sourceAssetId: `generated:${taskKey.slice(0, 12)}`,
      sourceHash: taskKey,
      steps: ["external-decorative-generate", "stamp-generated-illustration"],
      outputHash,
      version: resolvedModel,
    };

    cache.entries[taskKey] = {
      taskKey,
      operation: "generate",
      createdAt: new Date().toISOString(),
      modelVersion: resolvedModel,
      assetPath: outPath,
      outputHash,
      provenance: "generated",
      usage,
      isIllustration: true,
      originalCostUsd: providerResp.costUsd,
      derivation,
    };
    writeTenantCache(cacheFilePath, cache);

    return {
      status: "completed",
      taskKey,
      cacheHit: false,
      costUsd: providerResp.costUsd,
      refused: false,
      assetPath: outPath,
      provenance: "generated",
      usage,
      isIllustration: true,
      illustrationLabel: ILLUSTRATION_LABELS,
      derivation,
      externalCallPermitted: true,
      externalCallAttempted: true,
      buildRevision: providerResp.buildRevision ?? request.expectedBuildRevision,
      providerUsed: this.transport.name,
    };
  }
}

/** 按环境变量创建默认私有模式的受控图片服务适配器（仅当租户与服务端均显式开启时才允许外发）。 */
export function createDefaultImageServiceAdapter(
  options: ImageServiceAdapterOptions = {}
): ImageServiceAdapter {
  const serverExternalEnabled =
    options.privacy?.serverExternalImageEnabled ??
    process.env.SITEFORGE_EXTERNAL_IMAGE_ENABLED === "1";
  const tenantAllowExternal = options.privacy?.tenantAllowExternalMedia === true;
  const privacyMode: ImagePrivacyMode =
    options.privacy?.privacyMode ??
    (serverExternalEnabled && tenantAllowExternal ? "external-opt-in" : "private-local-only");

  return new ImageServiceAdapter({
    ...options,
    privacy: {
      privacyMode,
      tenantAllowExternalMedia: tenantAllowExternal,
      serverExternalImageEnabled: serverExternalEnabled,
    },
  });
}
