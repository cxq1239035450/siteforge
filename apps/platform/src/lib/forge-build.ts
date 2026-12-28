import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { z } from "zod";
import { getAgentStatus } from "@siteforge/adapters/src/agent";
import {
  CreateSiteFromMaterialsInputSchema,
  ForgeProviderSchema,
  isVerifiedRealPhoto,
  type CreateSiteFromMaterialsInput,
  type EnterpriseDossier,
  type MediaPlan,
  type TaskItem,
} from "@siteforge/contracts";
import type { ForgeRunReport, ForgeSourceCheckpoint } from "@siteforge/generator";
import { saveForgeSource } from "./forge-checkpoint";
import { forgeCustomSite, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { buildDossierFromMaterials } from "@siteforge/ingestor";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { buildFiles, digest, fileSetHash, writeJson } from "./build-files";
import type { BuildControl } from "./build-journal";
import { enrichDossierWithMaterialMedia } from "./material-media";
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

  return {
    summary: summaryLines.join("\n"),
    verifiedRealPhotoPaths,
    reshootSlots,
    mediaPlan,
  };
}

/** 将用户核对后的资料投影到私有工作区，隔离生成、编译和浏览器验收。只提交候选，不发布。 */
export async function createForgeCandidate(
  input: CreateSiteFromMaterialsInput, task: TaskItem, control: BuildControl, resumeSource?: ForgeSourceCheckpoint,
) {
  const { actor } = task;
  requireForgeRuntime();
  if (!control.commit || !control.id || !input.locales.includes(input.default_locale)) throw new AdminHttpError(400, "缺少建站任务或默认语言");
  const { slug } = input;
  const files = buildFiles(resolveWorkspaceRoot(), slug, control.id);
  mkdirSync(files.dir, { recursive: true });
  const scratch = mkdtempSync(join(tmpdir(), "sf-forge-"));
  const staging = mkdtempSync(join(files.dir, "prepare-"));
  try {
    const paths = resolveTenantWorkspacePaths(scratch, slug);
    const { dossier } = buildDossierFromMaterials(input.materials, {
      tenantId: slug, domain: input.domain, locales: input.locales, defaultLocale: input.default_locale,
    });
    if (control.uploadSnapshot) {
      const upload = inspectQueuedUpload(control.uploadSnapshot, actor);
      const original = join(paths.rawDir, "materials");
      cpSync(join(upload.dir, "files"), original, { recursive: true });
      enrichDossierWithMaterialMedia({ dossier, sourceDirs: [original, join(upload.dir, "media")], rawMediaDir: paths.rawMediaDir });
    }
    writeJson(paths.dossierFile, dossier);
    writeJson(join(paths.rawDir, "materials-draft.json"), input.materials);
    const mediaBrief = await buildForgeMediaPlanBrief({ dossier, rawMediaDir: paths.rawMediaDir });
    writeMediaPlanArtifact(paths.artifactsDir, mediaBrief.mediaPlan);
    const report = await forgeCustomSite({
      workspaceRoot: scratch, targetSlug: slug, candidateRunId: control.id, signal: control.signal, vision: true,
      onStage: control.progress, beforeModel: control.beforeModel,
      resumeSource, onCheckpoint: source => saveForgeSource(task, source),
      designBrief: [mediaBrief.summary, input.design_brief, JSON.stringify(input.design_overrides), JSON.stringify(input.design_architecture)].filter(Boolean).join("\n").slice(0, 6000),
    });
    const last = report.inspections?.at(-1);
    const passed = report.buildPassed && report.gate.ok && (last?.verdict?.score ?? 0) >= 85;
    const result = { run_id: control.id, track: "forge", provider: getAgentStatus().provider, resumed_from: control.parent,
      passed, duration_ms: report.durationMs, response_time_checked: true, recovered_calls: report.recoveredCalls,
      blockers: report.gate.blockers, inspections: report.inspections };
    writeJson(join(files.dir, "forge-result.json"), result);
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
    writeJson(join(staging, "forge-plan.json"), report.plan);
    writeJson(join(staging, "media-plan.json"), mediaBrief.mediaPlan);
    const source_hash = fileSetHash([join(stagedSite, "src")]);
    if (fileSetHash([join(candidate, "out")]) !== hash || fileSetHash([join(candidate, "src")]) !== source_hash)
      throw new AdminHttpError(409, "源码候选副本校验失败");
    writeJson(join(staging, "forge-candidate.json"), { id: control.id, locale: dossier.defaultLocale, hash, source_hash,
      provider: result.provider, origin_id: control.id, input_hash: forgeInputHash(input, control.uploadSnapshot),
      evidence_hash: fileSetHash([join(files.dir, "forge-qa")]),
      pages: last?.pages, visual_score: last?.verdict?.score, base_hash: forgeBaseHash(stagedSite, join(staging, "dossier.json")) });
    // 先登记未发布状态，避免通用回流接口将新候选误认为未迁移的老站。
    const empty = resolveTenantWorkspacePaths(staging, slug);
    pinLiveVersion(empty);
    const moves = [[relative(staging, join(empty.artifactsDir, "deployment.json")), join(files.source.artifactsDir, "deployment.json")],
      ["candidate", join(files.dir, "candidate")], ["site", files.source.siteDir], ["raw", files.source.rawDir],
      ["forge-plan.json", join(files.source.artifactsDir, "forge-plan.json")],
      ["media-plan.json", join(files.source.artifactsDir, "media-plan.json")],
      ["forge-candidate.json", join(files.source.artifactsDir, "forge-candidate.json")], ["dossier.json", files.source.dossierFile]];
    await control.commit(() => {
      if (moves.some(([, dest]) => existsSync(dest)))
        throw new AdminHttpError(409, "目标工作区已有文件，不覆盖");
      if (existsSync(join(stagedSite, "src/data/site.json"))) throw new AdminHttpError(409, "源码候选不得包含托管清单");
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
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
    rmSync(staging, { recursive: true, force: true });
  }
}
