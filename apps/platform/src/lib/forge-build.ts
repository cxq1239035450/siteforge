import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { getAgentStatus } from "@siteforge/adapters/src/agent";
import {
  BuildRoleStepSchema,
  CreateSiteFromMaterialsInputSchema,
  ForgeProviderSchema,
  SiteBuildRunSchema,
  isVerifiedRealPhoto,
  type BuildFinding,
  type BuildReadiness,
  type BuildReworkRound,
  type BuildRoleStep,
  type CreateSiteFromMaterialsInput,
  type EnterpriseDossier,
  type MediaPlan,
  type MediaProfile,
  type SiteBuildRun,
  type TaskItem,
} from "@siteforge/contracts";
import {
  evaluateBuildReadiness,
  forgeCustomSite,
  optimizeForgeMediaAssets,
  resolveTenantWorkspacePaths,
  selectForgeB2bPatterns,
  type ForgeAgentTelemetryEvent,
  type ForgeB2bPatternSelection,
  type ForgeMediaOptimizationResult,
  type ForgeRunReport,
  type ForgeSourceCheckpoint,
} from "@siteforge/generator";
import { buildDossierFromMaterials } from "@siteforge/ingestor";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { runBrandCopywriter, type BrandCopywriterResult } from "./brand-copywriter-agent";
import { buildFiles, digest, fileSetHash, writeJson } from "./build-files";
import type { BuildControl } from "./build-journal";
import { saveForgeSource } from "./forge-checkpoint";
import {
  artDirectDossierMediaAsync,
  computeMediaProfileAsync,
  enrichDossierWithMaterialMedia,
} from "./material-media";
import { buildMediaInventory, writeMediaPlanArtifact } from "./media-inventory";
import { inspectQueuedUpload } from "./material-uploads";
import { pinLiveVersion } from "./release-store";

const Snapshot = z.object({
  provider: ForgeProviderSchema.optional(),
  origin_id: z.string().uuid().optional(),
  input_hash: z.string().length(64).optional(),
  evidence_hash: z.string().length(64).optional(),
  id: z.string().uuid(), locale: z.enum(["zh", "en", "vi"]), hash: z.string().length(64),
  source_hash: z.string().length(64).optional(),
  pages: z.number().int().positive().optional(),
  visual_score: z.number().int().min(0).max(100).optional(),
  base_hash: z.string().length(64).optional(),
});
const Receipt = Snapshot.extend({ previous: Snapshot.optional() });
export type ForgeSnapshot = z.infer<typeof Snapshot>;

/** 兼容历史候选，从服务端验收回执中还原实际生成引擎。 */
export function candidateProvider(slug: string, snapshot: ForgeSnapshot) {
  if (snapshot.provider) return snapshot.provider;
  const dir = buildFiles(resolveWorkspaceRoot(), slug, snapshot.id).dir;
  const file = join(dir, "forge-result.json");
  if (!existsSync(file)) return;
  try {
    const value = ForgeProviderSchema.safeParse(JSON.parse(readFileSync(file, "utf8")).provider);
    return value.success ? value.data : undefined;
  } catch { return undefined; }
}

/** 原始输入摘要不绑定服务器模型设置，供后续核对设计要求、资料和上传图片。 */
export function forgeInputHash(input: CreateSiteFromMaterialsInput, upload?: string) {
  return digest([CreateSiteFromMaterialsInputSchema.parse(input), upload ? fileSetHash([join(upload, "files"), join(upload, "media")]) : null]);
}

export const FORGE_SITE_FILES = ["src", "public", "scripts", "package.json", "tsconfig.json", "next.config.ts",
  "forge-locks.json", ".npmrc", "pnpm-lock.yaml"] as const;

/** 绑定不能随选区改版变化的工程底座、媒体、构建脚本和企业原始档案。 */
export function forgeBaseHash(siteDir: string, dossier: string) {
  return fileSetHash([dossier, ...FORGE_SITE_FILES.filter(name => name !== "src").map(name => join(siteDir, name))]);
}

/** 源码站需显式启用本机 CLI 与独立执行器，禁止降级为模板站。 */
export function requireForgeRuntime() {
  const status = getAgentStatus();
  if (!status.configured || !["agy-cli", "codex-cli"].includes(status.provider) || !process.env.SITEFORGE_DATABASE_URL?.trim() || !process.env.SITEFORGE_REDIS_URL?.trim())
    throw new AdminHttpError(503, "源码定制需要 AGY CLI 或 Codex CLI、PostgreSQL、Redis 和独立 Worker。请先检查系统设置中的服务状态。");
}

/** 仅在静态文件与验收摘要一致时重新签发此站的预览路径。 */
export function forgeCandidate(slug: string, expectedId?: string) {
  const root = resolveWorkspaceRoot();
  const path = join(resolveTenantWorkspacePaths(root, slug).artifactsDir, "forge-candidate.json");
  if (!existsSync(path)) return;
  const data = Receipt.parse(JSON.parse(readFileSync(path, "utf8")));
  if (expectedId && expectedId !== data.id) return;
  if (expectedId) {
    const dir = join(buildFiles(root, slug, expectedId).dir, "candidate", "site", "out");
    if (!existsSync(dir) || fileSetHash([dir]) !== data.hash) throw new AdminHttpError(409, "静态候选内容已变化，需重新验收");
  }
  return data;
}

/** 只返回可操作的固定失败原因，编译日志、模型输出、原件及本机路径保留在私有诊断中。 */
export function forgeFailure(report: ForgeRunReport) {
  if (!report.buildPassed) return "源码编译未通过，已尝试自动修复 " + report.healAttempts + " 次。请检查构建环境后重试";
  const last = report.inspections?.at(-1);
  if (!last) return "源码安全或文件完整性校验未通过，请检查工程底座后再生成";
  const causes = ["回复时限缺少档案依据", "邮箱与档案不符", "电话与档案不符", "SKU 与档案不符", "认证与档案不符"];
  const fact = causes.find(cause => last.issues.some(issue => issue.endsWith(cause)));
  if (fact) return "源码事实验收未通过，" + fact + "。请核实资料或重新生成";
  if (last.issues.some(issue => issue.includes("询盘"))) return "询盘模拟验收未通过，请核对表单交互和必填项";
  if (last.verdict && last.verdict.score < 85) return "视觉验收未通过，最后一次评分 " + last.verdict.score + " 分，最低要求为 85 分";
  return "页面或双视口验收未通过，请检查站点页面和媒体后重试";
}

/** 源码站只读用图计划与实拍白名单摘要载荷，传入规划与编码提示词严控外链图床与伪造素材。 */
export interface ForgeMediaPlanBrief {
  summary: string;
  verifiedRealPhotoPaths: string[];
  reshootSlots: number;
  mediaPlan: MediaPlan;
}

/**
 * 为源码定制（Code-Forge）生成只读 `media-plan.json` 摘要与显式已核验实拍图白名单：
 * 仅放行通过 `isVerifiedRealPhoto` 的站内 `/media/*` 实拍图，禁止模型引用任意外部图片 URL 或擅改锁定文件。
 */
export async function buildForgeMediaPlanBrief(params: {
  dossier: EnterpriseDossier;
  rawMediaDir?: string;
  mediaPlan?: MediaPlan;
  extraDirectives?: readonly string[];
}): Promise<ForgeMediaPlanBrief> {
  const { dossier, rawMediaDir } = params;
  const verifiedSet = new Set<string>();
  const register = (asset?: EnterpriseDossier["heroMedia"]) => {
    if (asset && isVerifiedRealPhoto(asset) && asset.path.startsWith("/media/")) {
      verifiedSet.add(asset.path);
    }
  };
  register(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) register(m);
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) register(m);
  }
  for (const cs of dossier.caseStudies ?? []) register(cs.image);
  for (const st of dossier.stories ?? []) register(st.image);

  const inventory = await buildMediaInventory({
    dossier,
    rawMediaDir,
  });
  for (const item of inventory.items) {
    if (
      item.path.startsWith("/media/") &&
      (item.provenance === "original" ||
        item.provenance === "derived-faithful" ||
        item.provenance === "legacy-verified")
    ) {
      verifiedSet.add(item.path);
    }
  }
  const verifiedRealPhotoPaths = [...verifiedSet].sort();

  const mediaPlan: MediaPlan = params.mediaPlan ?? {
    schema_version: 1,
    tenant_id: dossier.tenantId,
    generated_at: new Date().toISOString(),
    slots: [
      {
        page: "home",
        route: `/${dossier.defaultLocale}`,
        blockId: `home-${dossier.defaultLocale}-hero`,
        slot: "heroImage",
        purpose: "首页主视觉实拍",
        evidence: "verified-company",
        required: true,
        ...(dossier.heroMedia && isVerifiedRealPhoto(dossier.heroMedia)
          ? { sourceAssetId: dossier.heroMedia.id ?? dossier.heroMedia.path }
          : {}),
        desktop: { ratio: "16:9", textSafeArea: "left" },
        mobile: { ratio: "4:5", textSafeArea: "bottom" },
        action: dossier.heroMedia && isVerifiedRealPhoto(dossier.heroMedia) ? "derive" : "request-reshoot",
        allowedEdits: ["crop", "resize", "compress"],
        fallback: "reshoot-checklist",
        reviewChecks: ["subject-not-cropped", "verified-real-photo"],
        reason:
          dossier.heroMedia && isVerifiedRealPhoto(dossier.heroMedia)
            ? "绑定已核验首页实拍主图"
            : "缺少已核验首页实拍主图，禁止使用外链或生成图冒充",
        ...(dossier.heroMedia && isVerifiedRealPhoto(dossier.heroMedia)
          ? {}
          : { reshootSpec: { angle: "brand-hero-wide", minWidth: 1600, minHeight: 900 } }),
      },
      ...dossier.products.map((p) => {
        const photo = p.mediaAssets.find((m) => isVerifiedRealPhoto(m));
        return {
          page: "product-detail",
          route: `/${dossier.defaultLocale}/products/${p.slug}`,
          blockId: `product-${p.slug}-hero`,
          itemKey: p.slug,
          slot: "productPhoto",
          purpose: `产品 ${p.sku ?? p.slug} 实拍证据`,
          evidence: "verified-product" as const,
          required: true,
          ...(photo ? { sourceAssetId: photo.id ?? photo.path } : {}),
          desktop: { ratio: "4:3", textSafeArea: "none" as const },
          mobile: { ratio: "4:5", textSafeArea: "none" as const },
          action: photo ? ("derive" as const) : ("request-reshoot" as const),
          allowedEdits: ["crop", "resize", "compress"],
          fallback: "reshoot-checklist" as const,
          reviewChecks: ["sku-matches-photo", "verified-real-photo"],
          reason: photo ? `绑定款号 ${p.sku ?? p.slug} 核验实拍图` : `款号 ${p.sku ?? p.slug} 缺少核验实拍图，列入补拍清单`,
          ...(photo
            ? {}
            : {
                reshootSpec: {
                  sku: p.sku ?? p.slug,
                  angle: "front-three-quarter",
                  minWidth: 1200,
                  minHeight: 900,
                },
              }),
        };
      }),
    ],
    summary: {
      totalSlots: 1 + dossier.products.length,
      decidedSlots: 1 + dossier.products.length,
      coverageRate: 1,
      byAction: {
        derive:
          (dossier.heroMedia && isVerifiedRealPhoto(dossier.heroMedia) ? 1 : 0) +
          dossier.products.filter((p) => p.mediaAssets.some((m) => isVerifiedRealPhoto(m))).length,
        "request-reshoot":
          (dossier.heroMedia && isVerifiedRealPhoto(dossier.heroMedia) ? 0 : 1) +
          dossier.products.filter((p) => !p.mediaAssets.some((m) => isVerifiedRealPhoto(m))).length,
      },
      reshootCount:
        (dossier.heroMedia && isVerifiedRealPhoto(dossier.heroMedia) ? 0 : 1) +
        dossier.products.filter((p) => !p.mediaAssets.some((m) => isVerifiedRealPhoto(m))).length,
    },
  };

  const reshootSlots = mediaPlan.slots.filter((s) => s.action === "request-reshoot").length;
  const summaryLines = [
    "【只读用图计划 media-plan.json 与实拍白名单（只读，禁止改写 forge-locks.json）】",
    `- 已核验实拍白名单（${verifiedRealPhotoPaths.length} 张）：${verifiedRealPhotoPaths.length > 0 ? verifiedRealPhotoPaths.slice(0, 24).join(", ") : "（无可用实拍图，采用纯排版/规格展示，严禁引用任何外部图床 URL）"}`,
    `- 槽位决策总计 ${mediaPlan.summary.totalSlots} 项，待补拍 ${reshootSlots} 项；所有组件与 HTML 严禁出现任意外部 http(s) 图片 URL，严禁将生成图/合成图放入产品、工厂或案例证据槽位。`,
  ];
  if (params.extraDirectives?.length) {
    summaryLines.push(
      "【美工图片二次优化与防裁切指令（AGT-03）】",
      ...params.extraDirectives.map((line) => `- ${line}`)
    );
  }

  return {
    summary: summaryLines.join("\n"),
    verifiedRealPhotoPaths,
    reshootSlots,
    mediaPlan,
  };
}

/** 1 确定性总控主管 + 6 协作 Agent 源码锻造运行记录构造参数。 */
export interface BuildForgeSixAgentRunParams {
  runId: string;
  slug: string;
  provider: string;
  source?: SiteBuildRun["source"];
  mode?: SiteBuildRun["mode"];
  actor?: string;
  parentRunId?: string;
  inputHash?: string;
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  dossier?: EnterpriseDossier;
  readiness?: BuildReadiness;
  stage1?: {
    startedAt: string;
    durationMs: number;
    status: "passed" | "failed";
    summary?: string;
  };
  media?: {
    startedAt: string;
    durationMs: number;
    status: "passed" | "failed";
    reconciledCollisions?: number;
    mediaProfile?: MediaProfile;
    optimization?: ForgeMediaOptimizationResult;
    productsWithPhotos?: number;
    summary?: string;
  };
  copywriter?: {
    startedAt: string;
    durationMs: number;
    status: "passed" | "failed";
    result?: BrandCopywriterResult;
    summary?: string;
  };
  architect?: {
    startedAt: string;
    durationMs: number;
    status?: "passed" | "failed";
    b2bPatterns?: ForgeB2bPatternSelection;
    telemetry?: ForgeAgentTelemetryEvent;
    summary?: string;
  };
  uiForge?: {
    startedAt?: string;
    telemetry?: ForgeAgentTelemetryEvent;
  };
  critic?: {
    startedAt?: string;
    telemetry?: ForgeAgentTelemetryEvent;
  };
  report?: ForgeRunReport;
  passed: boolean;
  failureMessage?: string;
}

const FORGE_STAGE_2_PARALLEL_GROUP = "stage-2-creative";

/** 按契约上限裁剪文本，避免超长摘要或输出字段触发 Schema 拒绝。 */
function clampForgeText(value: string, maxLength: number): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned.length <= maxLength ? cleaned : `${cleaned.slice(0, Math.max(0, maxLength - 1))}…`;
}

/** 清洗单步 outputs 标量映射，过滤 undefined/NaN 并将字符串安全截断至 200 字符内。 */
function sanitizeForgeStepOutputs(
  raw: Record<string, string | number | boolean | undefined>
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (typeof value === "number") {
      if (Number.isFinite(value)) out[key] = value;
      continue;
    }
    if (typeof value === "boolean") {
      out[key] = value;
      continue;
    }
    const trimmed = value.trim();
    if (trimmed) out[key] = clampForgeText(trimmed, 200);
  }
  return out;
}

/** 根据源码评审阻断文案归属责任 Agent，便于时间线分组排查。 */
function resolveForgeBlockerOwner(message: string): BuildFinding["owner"] {
  if (/产品图被.*裁切|object-fit:\s*cover|悬浮组件|询盘|源码|构建|编译|锁定|链接|横屏|溢出/.test(message)) {
    return "ui-forge-agent";
  }
  if (/档案|SKU|邮箱|电话|认证|回复时限/.test(message)) {
    return "fact-dossier-agent";
  }
  if (/图片|实拍|素材|外链图/.test(message)) {
    return "media-art-director-agent";
  }
  return "critic-qa-agent";
}

/** 将各阶段遥测与源码锻造报告汇总为严格通过 `SiteBuildRunSchema` 校验的 6-Agent 全链路运行记录。 */
export function buildForgeSixAgentBuildRun(params: BuildForgeSixAgentRunParams): SiteBuildRun {
  const finishedAt = params.finishedAt ?? new Date().toISOString();
  const safeDuration = Math.max(0, Math.round(params.durationMs));
  const dossier = params.dossier;
  const readiness = params.readiness;
  const report = params.report;
  const provider = params.provider || "agy-cli";

  const factBlockers = readiness
    ? readiness.gaps.filter((gap) => gap.severity === "blocker").length
    : 0;
  const productsCount = dossier?.products.length ?? 0;
  const skusCount = dossier ? dossier.products.filter((p) => Boolean(p.sku?.trim())).length : 0;
  const categoriesCount = dossier?.categories.length ?? 0;
  const localesText = dossier ? dossier.locales.join(",") : "";

  const stage1Status: BuildRoleStep["status"] = params.stage1
    ? params.stage1.status
    : dossier
      ? "passed"
      : "failed";
  const stage1Step = BuildRoleStepSchema.parse({
    role: "fact-dossier-agent",
    code: "AGT-01",
    name: "知识库与事实解析",
    round: 0,
    status: stage1Status,
    contract: stage1Status,
    quality_status:
      stage1Status === "failed"
        ? "blocked"
        : factBlockers > 0
          ? "blocked"
          : readiness?.status === "ready-with-downgrade"
            ? "review"
            : "passed",
    execution_mode_used: "deterministic",
    llm_calls: 0,
    started_at: params.stage1?.startedAt ?? params.startedAt,
    duration_ms: Math.max(0, Math.round(params.stage1?.durationMs ?? 0)),
    summary: clampForgeText(
      params.stage1?.summary ??
        (stage1Status === "passed"
          ? `完成资料拆解与就绪度校验：${productsCount} 款产品（${skusCount} SKU）、${categoriesCount} 个分类，就绪度 ${readiness?.status ?? "ready"}`
          : params.failureMessage || "事实档案解析失败"),
      300
    ),
    outputs: sanitizeForgeStepOutputs({
      products: productsCount,
      skus: skusCount,
      categories: categoriesCount,
      locales: localesText,
      readiness: readiness?.status ?? "not-ready",
      fact_blockers: factBlockers,
    }),
  });

  const mediaProfile = params.media?.mediaProfile;
  const mediaOpt = params.media?.optimization;
  const productsWithPhotos =
    params.media?.productsWithPhotos ??
    (dossier ? dossier.products.filter((p) => p.mediaAssets.some((m) => isVerifiedRealPhoto(m))).length : 0);
  const mediaStatus: BuildRoleStep["status"] = params.media
    ? params.media.status
    : stage1Status === "failed"
      ? "skipped"
      : "passed";
  const mediaUniquePhotos = mediaProfile?.uniqueRealPhotos ?? 0;
  const mediaStep = BuildRoleStepSchema.parse({
    role: "media-art-director-agent",
    code: "AGT-03",
    name: "美工图片二次优化",
    round: 0,
    status: mediaStatus,
    contract: mediaStatus,
    quality_status:
      mediaStatus === "skipped"
        ? "unchecked"
        : mediaStatus === "failed"
          ? "blocked"
          : mediaUniquePhotos > 0
            ? "passed"
            : "review",
    execution_mode_used: mediaStatus === "skipped" ? "skipped" : "deterministic",
    llm_calls: 0,
    started_at: params.media?.startedAt ?? finishedAt,
    duration_ms: Math.max(0, Math.round(params.media?.durationMs ?? 0)),
    summary: clampForgeText(
      params.media?.summary ??
        (mediaStatus === "skipped"
          ? "因前置阶段未通过而跳过美工图片二次优化"
          : mediaStatus === "failed"
            ? params.failureMessage || "美工图片二次优化失败"
            : `审校 ${mediaUniquePhotos} 张实拍图（${productsWithPhotos} 款有图），产品防裁切 contain ${mediaOpt?.containProductCount ?? 0} 款，派生 WebP ${mediaOpt?.derivedWebpCount ?? 0} / AVIF ${mediaOpt?.derivedAvifCount ?? 0}${mediaOpt?.heroDemotedFromDocument ? "，已降级 PDF 首图并提拔实景主图" : ""}`),
      300
    ),
    outputs: sanitizeForgeStepOutputs({
      unique_real_photos: mediaUniquePhotos,
      products_with_photos: productsWithPhotos,
      hero_demoted_from_document: Boolean(mediaOpt?.heroDemotedFromDocument),
      contain_product_count: mediaOpt?.containProductCount ?? 0,
      derived_webp_count: mediaOpt?.derivedWebpCount ?? 0,
      derived_avif_count: mediaOpt?.derivedAvifCount ?? 0,
      suggested_accent_hex: mediaProfile?.suggestedAccentHex,
      reconciled_collisions: params.media?.reconciledCollisions,
    }),
  });

  const copyResult = params.copywriter?.result;
  const copyStatus: BuildRoleStep["status"] = params.copywriter
    ? params.copywriter.status
    : mediaStatus !== "passed"
      ? "skipped"
      : "passed";
  const copyLlmCalls = copyResult?.llmCalls ?? 0;
  const copyStep = BuildRoleStepSchema.parse({
    role: "brand-copywriter-agent",
    code: "AGT-02",
    name: "品牌多语文案",
    round: 0,
    status: copyStatus,
    contract: copyStatus,
    quality_status:
      copyStatus === "skipped" ? "unchecked" : copyStatus === "failed" ? "blocked" : "passed",
    parallel_group: FORGE_STAGE_2_PARALLEL_GROUP,
    execution_mode_used:
      copyStatus === "skipped" ? "skipped" : copyResult?.executionModeUsed ?? "deterministic",
    llm_calls: copyLlmCalls,
    started_at: params.copywriter?.startedAt ?? finishedAt,
    duration_ms: Math.max(0, Math.round(params.copywriter?.durationMs ?? 0)),
    summary: clampForgeText(
      params.copywriter?.summary ??
        copyResult?.summary ??
        (copyStatus === "skipped"
          ? "因前置阶段未通过而跳过品牌文案精修"
          : copyStatus === "failed"
            ? params.failureMessage || "品牌多语文案精修失败"
            : "完成多语品牌文案与 Proof Guard 清洗"),
      300
    ),
    outputs: sanitizeForgeStepOutputs({
      locales: localesText,
      fields_updated: copyResult?.fieldsUpdated ?? 0,
      fluff_stripped: copyResult?.fluffStripped ?? 0,
      orphan_locales_removed: copyResult?.orphanLocalesRemoved ?? 0,
      proof_guard_rejections: copyResult?.proofGuardRejections ?? 0,
      sub_vertical: copyResult?.subVertical,
    }),
  });

  const archTelemetry = params.architect?.telemetry;
  const b2bPatterns = params.architect?.b2bPatterns;
  const archLlmCalls = archTelemetry?.llmCalls ?? 0;
  const archStatus: BuildRoleStep["status"] =
    archTelemetry?.status ??
    params.architect?.status ??
    (mediaStatus !== "passed" ? "skipped" : "passed");

  const telemetryBanner =
    typeof archTelemetry?.outputs.bannerPattern === "string"
      ? archTelemetry.outputs.bannerPattern.trim()
      : "";
  const selectedBanner =
    telemetryBanner ||
    report?.plan?.selectedBannerPattern?.trim() ||
    b2bPatterns?.banner.id ||
    "";

  const telemetryNav =
    typeof archTelemetry?.outputs.navPattern === "string"
      ? archTelemetry.outputs.navPattern.trim()
      : "";
  const selectedNav =
    telemetryNav ||
    report?.plan?.selectedNavPattern?.trim() ||
    b2bPatterns?.nav.id ||
    "";

  const telemetryWidgetsRaw =
    typeof archTelemetry?.outputs.widgets === "string" ? archTelemetry.outputs.widgets : "";
  const widgetIds = telemetryWidgetsRaw
    ? telemetryWidgetsRaw
        .split(/[,，|]/)
        .map((item) => item.trim())
        .filter(Boolean)
    : report?.plan?.selectedWidgets?.length
      ? report.plan.selectedWidgets
      : (b2bPatterns?.widgets.map((w) => w.id) ?? []);
  const selectedWidgetsText = Array.from(new Set(widgetIds)).join(", ");

  const telemetryMotion =
    typeof archTelemetry?.outputs.motionStrategy === "string"
      ? archTelemetry.outputs.motionStrategy.trim()
      : "";
  const selectedMotion =
    telemetryMotion ||
    report?.plan?.selectedMotionStrategy?.trim() ||
    b2bPatterns?.motion.id ||
    "";

  const customPagesCount =
    report?.plan?.customPages.length ??
    (typeof archTelemetry?.outputs.customPagesCount === "number"
      ? archTelemetry.outputs.customPagesCount
      : 0);

  const archStep = BuildRoleStepSchema.parse({
    role: "site-architect-agent",
    code: "AGT-04",
    name: "UI 架构与 B2B 模板选型",
    round: 0,
    status: archStatus,
    contract: archStatus,
    quality_status:
      archStatus === "skipped" ? "unchecked" : archStatus === "failed" ? "blocked" : "passed",
    parallel_group: FORGE_STAGE_2_PARALLEL_GROUP,
    execution_mode_used:
      archStatus === "skipped" ? "skipped" : archLlmCalls > 0 ? "hybrid" : "deterministic",
    llm_calls: archLlmCalls,
    started_at: params.architect?.startedAt ?? finishedAt,
    duration_ms: Math.max(
      0,
      Math.round((params.architect?.durationMs ?? 0) + (archTelemetry?.durationMs ?? 0))
    ),
    summary: clampForgeText(
      archTelemetry?.summary ??
        params.architect?.summary ??
        (archStatus === "skipped"
          ? "因前置阶段未通过而跳过 UI 架构与 B2B 模板选型"
          : archStatus === "failed"
            ? params.failureMessage || "UI 架构规划失败"
            : `完成 B2B 模板选型与页面规划：Banner=${selectedBanner || "auto"}，Widgets=${selectedWidgetsText || "default"}`),
      300
    ),
    outputs: sanitizeForgeStepOutputs({
      selected_banner_pattern: selectedBanner || undefined,
      selected_nav_pattern: selectedNav || undefined,
      selected_widgets: selectedWidgetsText || undefined,
      selected_motion_strategy: selectedMotion || undefined,
      custom_pages: customPagesCount,
      forge_provider: provider,
      recipe_id:
        typeof archTelemetry?.outputs.recipeId === "string"
          ? archTelemetry.outputs.recipeId
          : undefined,
    }),
  });

  const forgeTelemetry = params.uiForge?.telemetry;
  const forgeStatus: BuildRoleStep["status"] = forgeTelemetry
    ? forgeTelemetry.status
    : report
      ? report.buildPassed
        ? "passed"
        : "failed"
      : archStatus !== "passed" || copyStatus !== "passed"
        ? "skipped"
        : "failed";
  const forgeLlmCalls = forgeTelemetry?.llmCalls ?? report?.codingRounds.length ?? 0;
  const codingRoundsCount =
    report?.codingRounds.length ??
    (typeof forgeTelemetry?.outputs.codingRounds === "number"
      ? forgeTelemetry.outputs.codingRounds
      : 0);
  const healAttemptsCount =
    report?.healAttempts ??
    (typeof forgeTelemetry?.outputs.healAttempts === "number"
      ? forgeTelemetry.outputs.healAttempts
      : 0);
  const buildPassed = Boolean(report?.buildPassed ?? forgeTelemetry?.outputs.buildPassed ?? false);
  const forgeStep = BuildRoleStepSchema.parse({
    role: "ui-forge-agent",
    code: "AGT-05",
    name: "Coding Agent 源码锻造",
    round: 0,
    status: forgeStatus,
    contract: forgeStatus,
    quality_status:
      forgeStatus === "skipped" ? "unchecked" : forgeStatus === "failed" ? "blocked" : "passed",
    execution_mode_used:
      forgeStatus === "skipped" ? "skipped" : forgeLlmCalls > 0 ? "llm" : "deterministic",
    llm_calls: forgeLlmCalls,
    started_at: params.uiForge?.startedAt ?? finishedAt,
    duration_ms: Math.max(0, Math.round(forgeTelemetry?.durationMs ?? report?.durationMs ?? 0)),
    summary: clampForgeText(
      forgeTelemetry?.summary ??
        (forgeStatus === "skipped"
          ? "因前置阶段未通过而跳过源码锻造"
          : buildPassed
            ? `Coding Agent 完成 ${codingRoundsCount} 轮源码锻造并通过静态构建（自愈 ${healAttemptsCount} 次）`
            : params.failureMessage || "Coding Agent 源码锻造或静态构建未通过"),
      300
    ),
    outputs: sanitizeForgeStepOutputs({
      build_track: "forge",
      forge_provider: provider,
      selected_banner_pattern: selectedBanner || undefined,
      selected_widgets: selectedWidgetsText || undefined,
      coding_rounds: codingRoundsCount,
      heal_attempts: healAttemptsCount,
      build_passed: buildPassed,
      tailwind_v4:
        typeof forgeTelemetry?.outputs.tailwindV4 === "boolean"
          ? forgeTelemetry.outputs.tailwindV4
          : undefined,
    }),
  });

  const criticTelemetry = params.critic?.telemetry;
  const inspections = report?.inspections ?? [];
  const lastInspection = inspections.at(-1);
  const lastIssues = lastInspection?.issues ?? [];
  const productCropIssues = lastIssues.filter((issue) =>
    /object-fit:\s*cover\s*裁切|产品图被.*裁切/i.test(issue)
  ).length;
  const floatingWidgetIssues = lastIssues.filter((issue) => /悬浮组件/.test(issue)).length;
  const vlmScore =
    lastInspection?.verdict?.score ??
    (typeof criticTelemetry?.outputs.visualScore === "number"
      ? criticTelemetry.outputs.visualScore
      : undefined);
  const criticLlmCalls =
    criticTelemetry?.llmCalls ?? inspections.filter((item) => Boolean(item.verdict)).length;
  const criticRan = Boolean(criticTelemetry || report);
  const criticStatus: BuildRoleStep["status"] = !criticRan
    ? "skipped"
    : params.passed
      ? "passed"
      : "failed";
  const criticStep = BuildRoleStepSchema.parse({
    role: "critic-qa-agent",
    code: "AGT-06",
    name: "独立站点评审与视觉返工",
    round: 0,
    status: criticStatus,
    contract: criticStatus,
    quality_status:
      criticStatus === "skipped" ? "unchecked" : params.passed ? "passed" : "blocked",
    execution_mode_used:
      criticStatus === "skipped" ? "skipped" : criticLlmCalls > 0 ? "hybrid" : "deterministic",
    llm_calls: criticLlmCalls,
    started_at: params.critic?.startedAt ?? finishedAt,
    duration_ms: Math.max(0, Math.round(criticTelemetry?.durationMs ?? 0)),
    summary: clampForgeText(
      criticTelemetry?.summary ??
        (criticStatus === "skipped"
          ? "因前置阶段未通过而跳过双视口评审"
          : params.passed
            ? `双视口与反幻觉评审通过${vlmScore !== undefined ? `，VLM 视觉评分 ${vlmScore}/100` : ""}，产品防裁切无异常`
            : params.failureMessage || `独立站评审未通过（${report?.gate.blockers.length ?? 0} 项阻断）`),
      300
    ),
    outputs: sanitizeForgeStepOutputs({
      vlm_score: vlmScore,
      visual_score: vlmScore,
      anti_crop_passed: lastInspection ? productCropIssues === 0 : undefined,
      product_crop_issues: lastInspection ? productCropIssues : undefined,
      floating_widget_issues: lastInspection ? floatingWidgetIssues : undefined,
      pages_checked: lastInspection?.pages,
      inspections_count: inspections.length,
      blockers_count: report?.gate.blockers.length ?? 0,
      gate_ok: Boolean(report?.gate.ok),
    }),
  });

  const steps: BuildRoleStep[] = [
    stage1Step,
    mediaStep,
    copyStep,
    archStep,
    forgeStep,
    criticStep,
  ];

  const rework: BuildReworkRound[] = [];
  for (let i = 1; i < Math.min(inspections.length, 3); i += 1) {
    const prev = inspections[i - 1];
    const curr = inspections[i];
    const scoreBefore = prev.verdict?.score ?? 0;
    const scoreAfter = curr.verdict?.score ?? 0;
    const blockersBefore = prev.issues.length;
    const blockersAfter = curr.issues.length;
    rework.push({
      round: i,
      dispatched: [
        {
          role: "ui-forge-agent",
          findings: prev.issues.slice(0, 6).map((issue) => clampForgeText(issue, 160)),
          actions: ["按评审问题定点修复源码并重跑双视口与视觉审稿"],
        },
      ],
      outcome: blockersAfter < blockersBefore || scoreAfter > scoreBefore ? "improved" : "unchanged",
      score_before: scoreBefore,
      score_after: scoreAfter,
      blockers_before: blockersBefore,
      blockers_after: blockersAfter,
    });
  }

  const openFindings: BuildFinding[] = [];
  if (!params.passed) {
    const rawBlockers = report?.gate.blockers ?? [];
    for (let i = 0; i < rawBlockers.length; i += 1) {
      const msg = clampForgeText(rawBlockers[i], 500);
      if (!msg) continue;
      const owner = resolveForgeBlockerOwner(msg);
      openFindings.push({
        code: `forge-blocker-${i + 1}`,
        owner,
        severity: "blocker",
        status: "blocked",
        resolution: "open",
        message: msg,
        auto_fix: owner === "ui-forge-agent",
      });
    }
    if (openFindings.length === 0) {
      openFindings.push({
        code: "forge-pipeline-failed",
        owner:
          stage1Status === "failed"
            ? "fact-dossier-agent"
            : mediaStatus === "failed"
              ? "media-art-director-agent"
              : copyStatus === "failed"
                ? "brand-copywriter-agent"
                : archStatus === "failed"
                  ? "site-architect-agent"
                  : forgeStatus === "failed"
                    ? "ui-forge-agent"
                    : "critic-qa-agent",
        severity: "blocker",
        status: "blocked",
        resolution: "open",
        message: clampForgeText(
          params.failureMessage || (report ? forgeFailure(report) : "源码锻造未通过验收"),
          500
        ),
        auto_fix: false,
      });
    }
  }

  const totalLlmCalls = steps.reduce((sum, step) => sum + (step.llm_calls ?? 0), 0);
  const skippedAgentCount = steps.filter((step) => step.status === "skipped").length;
  const activeAgentCount = steps.length - skippedAgentCount;
  const totalScore = vlmScore ?? (params.passed ? 85 : 0);
  const grade = params.passed
    ? totalScore >= 90
      ? "A · 可交付"
      : "B · 可交付"
    : "未放行 · 需核验";

  const engines: NonNullable<SiteBuildRun["engines"]> = [
    { stage: "forge", engine: provider, run_id: params.runId },
  ];
  if (copyResult?.engine && copyResult.runId) {
    engines.push({ stage: "brand-copywriter", engine: copyResult.engine, run_id: copyResult.runId });
  }

  return SiteBuildRunSchema.parse({
    schema_version: 1,
    run_id: params.runId,
    slug: params.slug,
    mode: params.mode ?? "create",
    source: params.source ?? "admin",
    ...(params.inputHash ? { input_hash: params.inputHash } : {}),
    ...(params.parentRunId && z.string().uuid().safeParse(params.parentRunId).success
      ? { parent_run_id: params.parentRunId }
      : {}),
    ...(params.actor ? { actor: params.actor } : {}),
    engines,
    started_at: params.startedAt,
    finished_at: finishedAt,
    duration_ms: safeDuration,
    outcome: params.passed ? "deliverable" : "blocked",
    max_rework_rounds: 2,
    parallel_groups: [FORGE_STAGE_2_PARALLEL_GROUP],
    total_llm_calls: totalLlmCalls,
    active_agent_count: activeAgentCount,
    skipped_agent_count: skippedAgentCount,
    steps,
    rework,
    open_findings: openFindings,
    ...(readiness ? { readiness_status: readiness.status } : {}),
    gate_passed: Boolean(params.passed && report?.gate.ok),
    quality: {
      total_score: totalScore,
      grade,
      deliverable: params.passed,
    },
  });
}

/** 允许从上传资料目录同步至 `rawMediaDir` / `public/media/` 的安全可下载文档扩展名白名单。 */
const SAFE_RESOURCE_DOWNLOAD_EXTS = new Set([
  ".pdf",
  ".dwg",
  ".step",
  ".stp",
  ".dxf",
  ".xlsx",
  ".zip",
]);

/**
 * 纵深防御资源同步：若 `dossier.resources` 引用了站内 `/media/<file>` 技术资料（如 PDF/CAD），
 * 而目标文件尚未进入 `rawMediaDir`，则经单段安全文件名、冒号阻断与白名单扩展名校验后从候选目录复制落盘，
 * 防止脚手架与预览 404，同时阻断非白名单脚本/HTML/SVG 绕过。
 */
export function syncDossierLocalResourcesToRawMedia(
  dossier: EnterpriseDossier,
  sourceDirs: readonly string[],
  rawMediaDir: string
): number {
  const resources = dossier.resources ?? [];
  if (resources.length === 0) return 0;

  const existingDirs = sourceDirs
    .filter((dir) => Boolean(dir) && existsSync(dir))
    .map((dir) => resolve(dir));
  if (existingDirs.length === 0) return 0;

  const resolvedDestRoot = resolve(rawMediaDir);
  let copied = 0;

  for (const resource of resources) {
    const rawHref = resource.href?.trim();
    if (!rawHref) continue;
    const cleanHref = rawHref.split(/[?#]/, 1)[0];
    if (!cleanHref.startsWith("/media/")) continue;

    const rawFileName = cleanHref.slice("/media/".length);
    let fileName = rawFileName;
    try {
      fileName = decodeURIComponent(rawFileName);
    } catch {
      continue;
    }

    if (
      !fileName ||
      fileName === "." ||
      fileName === ".." ||
      fileName.startsWith(".") ||
      fileName.includes("/") ||
      fileName.includes("\\") ||
      fileName.includes(":") ||
      fileName.includes("\0") ||
      fileName.includes("..") ||
      basename(fileName) !== fileName ||
      !SAFE_RESOURCE_DOWNLOAD_EXTS.has(extname(fileName).toLowerCase())
    ) {
      continue;
    }

    const destPath = resolve(resolvedDestRoot, fileName);
    if (!destPath.startsWith(resolvedDestRoot + sep) || existsSync(destPath)) {
      continue;
    }

    let matchedSource: string | undefined;
    for (const dir of existingDirs) {
      const direct = resolve(dir, fileName);
      if (direct.startsWith(dir + sep) && existsSync(direct)) {
        try {
          const stat = lstatSync(direct);
          if (stat.isFile() && !stat.isSymbolicLink()) {
            matchedSource = direct;
            break;
          }
        } catch {
          // 忽略异常条目继续检索
        }
      }
      try {
        const targetLower = fileName.toLowerCase();
        const entries = readdirSync(dir, { withFileTypes: true });
        const hit = entries.find(
          (entry) =>
            entry.isFile() &&
            !entry.isSymbolicLink() &&
            entry.name.toLowerCase() === targetLower
        );
        if (hit) {
          const candidate = resolve(dir, hit.name);
          if (candidate.startsWith(dir + sep)) {
            matchedSource = candidate;
            break;
          }
        }
      } catch {
        // 忽略目录读取失败
      }
    }

    if (!matchedSource) continue;
    mkdirSync(resolvedDestRoot, { recursive: true });
    copyFileSync(matchedSource, destPath);
    copied += 1;
  }

  return copied;
}

/**
 * 失败诊断快照留存：在清理临时沙箱目录前，将关键规划、就绪度与设计规范文档复制至 `builds/<runId>/diagnostics/`，
 * 确保被阻断或异常中断的源码建站过程 100% 可审计排障。
 */
function persistFailedForgeDiagnostics(
  scratchPaths: ReturnType<typeof resolveTenantWorkspacePaths>,
  runDir: string,
  plan?: ForgeRunReport["plan"]
): void {
  const diagnosticsDir = join(runDir, "diagnostics");
  const candidates: Array<{ src: string; name: string }> = [
    { src: join(scratchPaths.siteDir, "DESIGN.md"), name: "DESIGN.md" },
    { src: join(scratchPaths.artifactsDir, "forge-plan.json"), name: "forge-plan.json" },
    { src: join(scratchPaths.artifactsDir, "media-plan.json"), name: "media-plan.json" },
    { src: join(scratchPaths.artifactsDir, "readiness.json"), name: "readiness.json" },
  ];

  let dirCreated = false;
  const ensureDiagnosticsDir = () => {
    if (!dirCreated) {
      mkdirSync(diagnosticsDir, { recursive: true });
      dirCreated = true;
    }
  };

  let savedPlan = false;
  for (const item of candidates) {
    if (!existsSync(item.src)) continue;
    try {
      const stat = lstatSync(item.src);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      ensureDiagnosticsDir();
      copyFileSync(item.src, join(diagnosticsDir, item.name));
      if (item.name === "forge-plan.json") savedPlan = true;
    } catch {
      // 单文件留存失败不影响其余诊断文件保存
    }
  }

  if (!savedPlan && plan) {
    try {
      ensureDiagnosticsDir();
      writeJson(join(diagnosticsDir, "forge-plan.json"), plan);
    } catch {
      // 忽略兜底规划诊断写入失败
    }
  }
}

/**
 * 1 确定性总控主管 + 6 协作 Agent 源码锻造编排入口：
 * Stage 1 (AGT-01 知识库与就绪度) → Stage 1.5 (AGT-03 美工图片二次优化与防裁切) →
 * Stage 2 (AGT-02 品牌多语文案 ∥ AGT-04 B2B 模板选型) →
 * Stage 3 & 4 (AGT-05 Coding Agent 源码锻造 + AGT-06 双视口与 VLM 评审返工)，
 * 全程隔离生成并落盘强校验 `build-run.json` 与 `readiness.json`，只提交候选，不直接发布。
 */
export async function createForgeCandidate(
  input: CreateSiteFromMaterialsInput, task: TaskItem, control: BuildControl, resumeSource?: ForgeSourceCheckpoint,
) {
  const { actor } = task;
  requireForgeRuntime();
  if (!control.commit || !control.id || !input.locales.includes(input.default_locale)) {
    throw new AdminHttpError(400, "缺少建站任务或默认语言");
  }
  const { slug } = input;
  const runId = control.id;
  const provider = getAgentStatus().provider;
  const pipelineStartMs = Date.now();
  const pipelineStartIso = new Date(pipelineStartMs).toISOString();
  const inputHash = forgeInputHash(input, control.uploadSnapshot);
  const repoRoot = resolveWorkspaceRoot();
  const files = buildFiles(repoRoot, slug, runId);
  mkdirSync(files.dir, { recursive: true });
  const scratch = mkdtempSync(join(tmpdir(), "sf-forge-"));
  const staging = mkdtempSync(join(files.dir, "prepare-"));
  const paths = resolveTenantWorkspacePaths(scratch, slug);

  let dossier: EnterpriseDossier | undefined;
  let readiness: BuildReadiness | undefined;
  let stage1Telemetry: BuildForgeSixAgentRunParams["stage1"];
  let mediaTelemetry: BuildForgeSixAgentRunParams["media"];
  let copyTelemetry: BuildForgeSixAgentRunParams["copywriter"];
  let archPreTelemetry: BuildForgeSixAgentRunParams["architect"];
  const forgeTelemetry = new Map<ForgeAgentTelemetryEvent["role"], ForgeAgentTelemetryEvent>();
  const forgeTelemetryStartedAt = new Map<ForgeAgentTelemetryEvent["role"], string>();
  let report: ForgeRunReport | undefined;
  let buildRunPersisted = false;

  try {

    // Stage 1 · AGT-01（fact-dossier-agent）：资料事实解析 + 建站前就绪度评估
    await control.progress?.("AGT-01 知识库与事实解析", 0);
    const stage1StartMs = Date.now();
    const stage1StartIso = new Date(stage1StartMs).toISOString();
    try {
      const built = buildDossierFromMaterials(input.materials, {
        tenantId: slug,
        domain: input.domain,
        locales: input.locales,
        defaultLocale: input.default_locale,
      });
      dossier = built.dossier;
      readiness = evaluateBuildReadiness(dossier, { workspacePaths: paths });
      writeJson(join(paths.artifactsDir, "readiness.json"), readiness);
      stage1Telemetry = {
        startedAt: stage1StartIso,
        durationMs: Math.max(0, Date.now() - stage1StartMs),
        status: "passed",
      };
    } catch (error) {
      stage1Telemetry = {
        startedAt: stage1StartIso,
        durationMs: Math.max(0, Date.now() - stage1StartMs),
        status: "failed",
        summary: error instanceof Error ? error.message : "事实解析失败",
      };
      throw error;
    }

    // Stage 1.5 · AGT-03（media-art-director-agent）：素材解包、像素画像、PDF 首图降级与 WebP/AVIF 防裁切二次优化
    await control.progress?.("AGT-03 美工图片二次优化与防裁切", 0);
    const stage15StartMs = Date.now();
    const stage15StartIso = new Date(stage15StartMs).toISOString();
    let mediaProfile: MediaProfile;
    let mediaOpt: ForgeMediaOptimizationResult;
    let mediaBrief: ForgeMediaPlanBrief;
    try {
      const resourceSourceDirs: string[] = [join(paths.rawDir, "materials")];
      if (control.uploadSnapshot) {
        const upload = inspectQueuedUpload(control.uploadSnapshot, actor);
        const original = join(paths.rawDir, "materials");
        cpSync(join(upload.dir, "files"), original, { recursive: true });
        resourceSourceDirs.push(join(upload.dir, "files"), join(upload.dir, "media"));
        enrichDossierWithMaterialMedia({
          dossier,
          sourceDirs: [original, join(upload.dir, "media")],
          rawMediaDir: paths.rawMediaDir,
        });
      }
      syncDossierLocalResourcesToRawMedia(dossier, resourceSourceDirs, paths.rawMediaDir);
      const artDir = await artDirectDossierMediaAsync(dossier, paths.rawMediaDir);
      mediaOpt = await optimizeForgeMediaAssets({
        dossier,
        rawMediaDir: paths.rawMediaDir,
        outPublicMediaDir: join(paths.siteDir, "public", "media"),
        mediaProfile: artDir.mediaProfile,
        generateDerived: true,
      });
      mediaProfile = mediaOpt.heroDemotedFromDocument
        ? await computeMediaProfileAsync(dossier, paths.rawMediaDir)
        : artDir.mediaProfile;
      mediaBrief = await buildForgeMediaPlanBrief({
        dossier,
        rawMediaDir: paths.rawMediaDir,
      });
      writeMediaPlanArtifact(paths.artifactsDir, mediaBrief.mediaPlan);
      mediaTelemetry = {
        startedAt: stage15StartIso,
        durationMs: Math.max(0, Date.now() - stage15StartMs),
        status: "passed",
        reconciledCollisions: artDir.reconciledCollisions,
        mediaProfile,
        optimization: mediaOpt,
        productsWithPhotos: dossier.products.filter((p) =>
          p.mediaAssets.some((m) => isVerifiedRealPhoto(m))
        ).length,
      };
    } catch (error) {
      mediaTelemetry = {
        startedAt: stage15StartIso,
        durationMs: Math.max(0, Date.now() - stage15StartMs),
        status: "failed",
        summary: error instanceof Error ? error.message : "美工图片二次优化失败",
      };
      throw error;
    }

    // Stage 2 (Parallel Promise.all) · AGT-02（品牌多语文案） ∥ AGT-04（B2B 组件模板预选）
    await control.progress?.("AGT-02 品牌文案 ∥ AGT-04 B2B 模板选型", 0);
    const copyAiEnabled = process.env.SITEFORGE_FORGE_COPY_AI === "1";
    const [copySettled, archSettled] = await Promise.allSettled([
      (async () => {
        const startedAt = new Date().toISOString();
        const t0 = Date.now();
        const result = await runBrandCopywriter(dossier, {
          aiMode: copyAiEnabled ? "private" : "off",
          mediaProfile,
          workspaceRoot: scratch,
          signal: control.signal,
          beforeModel: copyAiEnabled ? control.beforeModel : undefined,
        });
        return { startedAt, durationMs: Math.max(0, Date.now() - t0), result };
      })(),
      (async () => {
        const startedAt = new Date().toISOString();
        const t0 = Date.now();
        const patterns = selectForgeB2bPatterns(dossier, {
          mediaProfile,
          designBrief: input.design_brief,
        });
        return { startedAt, durationMs: Math.max(0, Date.now() - t0), patterns };
      })(),
    ]);

    if (copySettled.status === "fulfilled") {
      copyTelemetry = {
        startedAt: copySettled.value.startedAt,
        durationMs: copySettled.value.durationMs,
        status: "passed",
        result: copySettled.value.result,
      };
    } else {
      copyTelemetry = {
        startedAt: new Date().toISOString(),
        durationMs: 0,
        status: "failed",
        summary:
          copySettled.reason instanceof Error ? copySettled.reason.message : "品牌文案精修失败",
      };
    }

    if (archSettled.status === "fulfilled") {
      archPreTelemetry = {
        startedAt: archSettled.value.startedAt,
        durationMs: archSettled.value.durationMs,
        status: "passed",
        b2bPatterns: archSettled.value.patterns,
      };
    } else {
      archPreTelemetry = {
        startedAt: new Date().toISOString(),
        durationMs: 0,
        status: "failed",
        summary:
          archSettled.reason instanceof Error ? archSettled.reason.message : "B2B 模板预选失败",
      };
    }

    if (copySettled.status === "rejected") throw copySettled.reason;
    if (archSettled.status === "rejected") throw archSettled.reason;

    const b2bPatterns = archSettled.value.patterns;

    // 必须在 forgeCustomSite 初始化底座前写入经 AGT-03/AGT-02 清洗后的 dossier.json
    writeJson(paths.dossierFile, dossier);
    writeJson(join(paths.rawDir, "materials-draft.json"), input.materials);

    // Stage 3 & 4 · AGT-04（规划）→ AGT-05（Coding Agent 源码锻造 + 自愈）→ AGT-06（双视口 + 防裁切 + VLM 评审返工）
    const composedDesignBrief = [
      input.design_brief,
      mediaBrief.summary,
      input.design_overrides ? JSON.stringify(input.design_overrides) : "",
      input.design_architecture ? JSON.stringify(input.design_architecture) : "",
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 6000);

    report = await forgeCustomSite({
      workspaceRoot: scratch,
      sharedDepsRoot: repoRoot,
      skillsRoot: repoRoot,
      targetSlug: slug,
      candidateRunId: runId,
      signal: control.signal,
      vision: true,
      mediaProfile,
      mediaDirectivesSummary: mediaOpt.summaryLines.join("\n"),
      b2bPatterns,
      onAgentTelemetry: (event) => {
        forgeTelemetry.set(event.role, event);
        forgeTelemetryStartedAt.set(
          event.role,
          new Date(Math.max(pipelineStartMs, Date.now() - event.durationMs)).toISOString()
        );
      },
      onStage: control.progress,
      beforeModel: control.beforeModel,
      resumeSource,
      onCheckpoint: (source) => saveForgeSource(task, source),
      designBrief: composedDesignBrief,
    });

    const last = report.inspections?.at(-1);
    const passed = report.buildPassed && report.gate.ok && (last?.verdict?.score ?? 0) >= 85;
    const result = {
      run_id: runId,
      track: "forge",
      provider,
      resumed_from: control.parent,
      passed,
      duration_ms: report.durationMs,
      response_time_checked: true,
      recovered_calls: report.recoveredCalls,
      blockers: report.gate.blockers,
      inspections: report.inspections,
    };
    writeJson(join(files.dir, "forge-result.json"), result);

    const buildRun = buildForgeSixAgentBuildRun({
      runId,
      slug,
      provider,
      source: "admin",
      mode: "create",
      actor,
      parentRunId: control.parent,
      inputHash,
      startedAt: pipelineStartIso,
      finishedAt: new Date().toISOString(),
      durationMs: Math.max(0, Date.now() - pipelineStartMs),
      dossier,
      readiness,
      stage1: stage1Telemetry,
      media: mediaTelemetry,
      copywriter: copyTelemetry,
      architect: {
        startedAt: archPreTelemetry.startedAt,
        durationMs: archPreTelemetry.durationMs,
        status: archPreTelemetry.status,
        b2bPatterns,
        telemetry: forgeTelemetry.get("site-architect-agent"),
      },
      uiForge: {
        startedAt: forgeTelemetryStartedAt.get("ui-forge-agent"),
        telemetry: forgeTelemetry.get("ui-forge-agent"),
      },
      critic: {
        startedAt: forgeTelemetryStartedAt.get("critic-qa-agent"),
        telemetry: forgeTelemetry.get("critic-qa-agent"),
      },
      report,
      passed,
      failureMessage: passed ? undefined : forgeFailure(report),
    });
    writeJson(join(files.dir, "build-run.json"), buildRun);
    buildRunPersisted = true;

    const evidence = join(report.outDir, "../../forge-qa");
    if (existsSync(evidence)) cpSync(evidence, join(files.dir, "forge-qa"), { recursive: true });
    if (!passed) throw new AdminHttpError(422, forgeFailure(report));

    const stagedSite = join(staging, "site");
    const candidate = join(staging, "candidate", "site");
    for (const name of FORGE_SITE_FILES) {
      const src = join(paths.siteDir, name);
      if (!existsSync(src)) continue;
      fileSetHash([src]);
      cpSync(src, join(stagedSite, name), { recursive: true });
    }
    const hash = fileSetHash([report.outDir]);
    cpSync(report.outDir, join(candidate, "out"), { recursive: true });
    cpSync(join(stagedSite, "src"), join(candidate, "src"), { recursive: true });
    cpSync(paths.rawDir, join(staging, "raw"), { recursive: true });
    writeJson(join(staging, "dossier.json"), dossier);
    writeJson(join(staging, "readiness.json"), readiness);
    writeJson(join(staging, "forge-plan.json"), report.plan);
    writeJson(join(staging, "media-plan.json"), mediaBrief.mediaPlan);
    writeJson(join(staging, "build-run.json"), buildRun);
    const source_hash = fileSetHash([join(stagedSite, "src")]);
    if (fileSetHash([join(candidate, "out")]) !== hash || fileSetHash([join(candidate, "src")]) !== source_hash) {
      throw new AdminHttpError(409, "源码候选副本校验失败");
    }
    writeJson(join(staging, "forge-candidate.json"), {
      id: runId,
      locale: dossier.defaultLocale,
      hash,
      source_hash,
      provider: result.provider,
      origin_id: runId,
      input_hash: inputHash,
      evidence_hash: fileSetHash([join(files.dir, "forge-qa")]),
      pages: last?.pages,
      visual_score: last?.verdict?.score,
      base_hash: forgeBaseHash(stagedSite, join(staging, "dossier.json")),
    });
    // 先登记未发布状态，避免通用回流接口将新候选误认为未迁移的老站。
    const empty = resolveTenantWorkspacePaths(staging, slug);
    pinLiveVersion(empty);
    const moves = [
      [relative(staging, join(empty.artifactsDir, "deployment.json")), join(files.source.artifactsDir, "deployment.json")],
      ["candidate", join(files.dir, "candidate")],
      ["site", files.source.siteDir],
      ["raw", files.source.rawDir],
      ["readiness.json", join(files.source.artifactsDir, "readiness.json")],
      ["forge-plan.json", join(files.source.artifactsDir, "forge-plan.json")],
      ["media-plan.json", join(files.source.artifactsDir, "media-plan.json")],
      ["build-run.json", join(files.source.artifactsDir, "build-run.json")],
      ["forge-candidate.json", join(files.source.artifactsDir, "forge-candidate.json")],
      ["dossier.json", files.source.dossierFile],
    ];
    await control.commit(() => {
      if (moves.some(([, dest]) => existsSync(dest))) {
        throw new AdminHttpError(409, "目标工作区已有文件，不覆盖");
      }
      if (existsSync(join(stagedSite, "src/data/site.json"))) {
        throw new AdminHttpError(409, "源码候选不得包含托管清单");
      }
      const moved: string[][] = [];
      try {
        for (const [name, dest] of moves) {
          const from = join(staging, name);
          renameSync(from, dest);
          moved.push([from, dest]);
        }
      } catch (error) {
        for (const [from, dest] of moved.reverse()) renameSync(dest, from);
        throw error;
      }
    }, "deliverable");
  } catch (error) {
    try {
      persistFailedForgeDiagnostics(paths, files.dir, report?.plan);
    } catch {
      // 失败诊断快照异常不掩盖原始主流程错误
    }
    if (!buildRunPersisted) {
      try {
        const failedRun = buildForgeSixAgentBuildRun({
          runId,
          slug,
          provider,
          source: "admin",
          mode: "create",
          actor,
          parentRunId: control.parent,
          inputHash,
          startedAt: pipelineStartIso,
          finishedAt: new Date().toISOString(),
          durationMs: Math.max(0, Date.now() - pipelineStartMs),
          dossier,
          readiness,
          stage1: stage1Telemetry,
          media: mediaTelemetry,
          copywriter: copyTelemetry,
          architect: archPreTelemetry
            ? {
                ...archPreTelemetry,
                telemetry: forgeTelemetry.get("site-architect-agent"),
              }
            : forgeTelemetry.get("site-architect-agent")
              ? {
                  startedAt: forgeTelemetryStartedAt.get("site-architect-agent") ?? pipelineStartIso,
                  durationMs: 0,
                  telemetry: forgeTelemetry.get("site-architect-agent"),
                }
              : undefined,
          uiForge: {
            startedAt: forgeTelemetryStartedAt.get("ui-forge-agent"),
            telemetry: forgeTelemetry.get("ui-forge-agent"),
          },
          critic: {
            startedAt: forgeTelemetryStartedAt.get("critic-qa-agent"),
            telemetry: forgeTelemetry.get("critic-qa-agent"),
          },
          report,
          passed: false,
          failureMessage: error instanceof Error ? error.message : "源码锻造异常中断",
        });
        writeJson(join(files.dir, "build-run.json"), failedRun);
      } catch {
        // 失败记录落盘异常不掩盖原始主流程错误
      }
    }
    throw error;
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
    rmSync(staging, { recursive: true, force: true });
  }
}
