import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { z } from "zod";
import { getAgentStatus } from "@siteforge/adapters/src/agent";
import { CreateSiteFromMaterialsInputSchema, ForgeProviderSchema, type CreateSiteFromMaterialsInput, type TaskItem } from "@siteforge/contracts";
import type { ForgeRunReport, ForgeSourceCheckpoint } from "@siteforge/generator";
import { saveForgeSource } from "./forge-checkpoint";
import { forgeCustomSite, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { buildDossierFromMaterials } from "@siteforge/ingestor";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { buildFiles, digest, fileSetHash, writeJson } from "./build-files";
import type { BuildControl } from "./build-journal";
import { enrichDossierWithMaterialMedia } from "./material-media";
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
    const report = await forgeCustomSite({
      workspaceRoot: scratch, targetSlug: slug, candidateRunId: control.id, signal: control.signal, vision: true,
      onStage: control.progress, beforeModel: control.beforeModel,
      resumeSource, onCheckpoint: source => saveForgeSource(task, source),
      designBrief: [input.design_brief, JSON.stringify(input.design_overrides), JSON.stringify(input.design_architecture)].filter(Boolean).join("\n").slice(0, 6000),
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
