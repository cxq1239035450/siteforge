/** 运行记录、浏览器复验与正式版本切换。候选内容始终从服务端工作区读取。 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import {
  BuildRoleStepSchema, BuildVerificationSchema, CompiledTenantSiteSchema, EnterpriseDossierSchema, SiteBuildRunSchema,
  type BuildDecision, type BuildHistoryItem, type BuildInspection, type BuildVersions, type SiteBuildRun, type TaskItem, type WorkspaceSyncResult,
} from "@siteforge/contracts";
import { browserVerified, readWorkspaceBlueprint, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError, requireTaskAdmin, resolveWorkspaceRoot } from "./admin-auth";
import { buildFiles, candidateRevision, sourceRevision, fileSetHash, writeJson } from "./build-files";
import { deployment, liveDirectory, promoteVersion, rollbackVersion } from "./release-store";
import { describeFinding } from "./build-gates";
import { buildFindings, BUILD_ROLES, BUILD_RUN_ARTIFACT_FILE, readSiteBuildRun } from "./site-build-orchestrator";
import { evaluateSiteQuality, readStoredSkillQuality, SKILL_QUALITY_ARTIFACT_FILE } from "./site-designer-skill";
import { assertSiteSlug, withSiteJobLock } from "./site-job-lock";
import { activeBuild, listTasks } from "./task-store";

type Files = ReturnType<typeof buildFiles>;
const Validation = z.object({ checked_at: z.string().datetime(), browser: z.boolean(), run: SiteBuildRunSchema,
  verification: BuildVerificationSchema.optional() });

/** 页面错误中只取站内相对路径，调试详情保存在候选私有目录。 */
function verificationSummary(report: unknown, id: string) {
  const count = z.number().int().nonnegative();
  const parsed = z.object({ run_id: z.literal(id),
    ssr: z.object({ expected: count, checked: count, products: count, anchors: count, forms: count, images: count,
      errors: z.array(z.string()) }), runs: BuildVerificationSchema.shape.views,
  }).safeParse(report);
  if (!parsed.success) return undefined;
  const { ssr, runs } = parsed.data;
  const routes = ssr.errors.map(e => e.split(" ")[0]).filter(r => /^\/[a-z0-9_./-]{1,159}$/i.test(r));
  return BuildVerificationSchema.parse({ ...ssr, errors: ssr.errors.length,
    affected: [...new Set(routes)].slice(0, 10), views: runs });
}

/** 仅读取服务端指定的文件，对外不泄露完整路径。 */
function read(file: string): unknown {
  if (!existsSync(file)) throw new AdminHttpError(404, "建站记录不存在");
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch { throw new AdminHttpError(409, "建站记录损坏"); }
}

/** 租户只需要阶段结果，执行人和外部服务的运行编号不下发。 */
export function visibleBuild(run: SiteBuildRun, admin: boolean) {
  return admin ? run : { ...run, actor: undefined, engines: undefined };
}

/** 版本、租户和文件内容必须同时匹配。 */
function sealedRun(files: Files, slug: string, id: string) {
  const run = SiteBuildRunSchema.parse(read(files.result));
  if (run.slug !== slug || run.run_id !== id || !run.input_hash || !run.candidate_hash)
    throw new AdminHttpError(409, "候选未封存或租户不匹配");
  return run;
}

/** 校验预览内容属于指定候选。快照过期时仍可回看，不能发布。 */
export function previewUrl(slug: string, runId: string) {
  const files = buildFiles(resolveWorkspaceRoot(), slug, runId);
  const run = sealedRun(files, slug, runId);
  if (candidateRevision(files.candidate) !== run.candidate_hash) throw new AdminHttpError(409, "候选文件已变化");
  const site = CompiledTenantSiteSchema.parse(read(files.candidate.siteCompiledJsonFile));
  if (site.tenantId !== slug) throw new AdminHttpError(409, "预览站点不匹配");
  return "/preview/" + slug + "/" + runId + "/" + site.defaultLocale;
}

/** 运行回执保持原样，优先展示与其版本相符的最新复核结论。 */
export function inspectBuild(slug: string, id: string, admin: boolean, revision?: string, task?: TaskItem): BuildInspection {
  const files = buildFiles(resolveWorkspaceRoot(), slug, id);
  const input = revision ?? sourceRevision(files.source);
  if (existsSync(files.result)) {
    const original = sealedRun(files, slug, id);
    const validation = existsSync(files.validation) ? Validation.parse(read(files.validation)) : undefined;
    const run = validation?.run ?? original;
    if (run.run_id !== id || run.slug !== slug || original.candidate_hash !== run.candidate_hash ||
        original.input_hash !== run.input_hash) throw new AdminHttpError(409, "验收版本不匹配");
    const status: BuildHistoryItem = {
      run_id: id, state: run.outcome, completed: 6, started_at: run.started_at, score: run.quality.total_score,
      parent: run.parent_run_id, stale: input !== run.input_hash, verified: validation?.browser ?? false,
      verified_at: validation?.checked_at, blockers: run.open_findings.length, mode: run.mode,
    };
    return { run: visibleBuild(run, admin), steps: run.steps, status, verification: validation?.verification };
  }
  const journal = z.object({
    run_id: z.literal(id), slug: z.literal(slug), input_hash: z.string(), started_at: z.string(), parent: z.string().optional(),
    state: z.enum(["running", "cancelled", "failed", "stale", "paused"]), step: z.string().optional(), completed: z.number(),
    error: z.string().optional(), steps: z.array(BuildRoleStepSchema),
  }).parse(read(files.journal));
  const state = task?.state;
  return { run: null, steps: journal.steps, status: {
    run_id: id, state: state && state !== "complete" && state !== "queued" ? state : journal.state,
    started_at: journal.started_at, completed: journal.completed, step: journal.step, parent: journal.parent,
    error: journal.error, stale: input !== journal.input_hash,
  } };
}

/** 只展示本站的运行摘要。任务状态优先于被中断进程最后一次写入的阶段状态。 */
export async function buildVersions(slug: string, admin: boolean): Promise<BuildVersions> {
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  const state = deployment(paths);
  const dir = join(paths.artifactsDir, "builds");
  const tasks = process.env.SITEFORGE_DATABASE_URL ? await listTasks(slug, 100) : [];
  const active = admin ? tasks.find(t => t.build && ["queued", "running", "paused"].includes(t.state)) ?? null : null;
  const history: BuildHistoryItem[] = [];
  if (existsSync(dir)) {
    const revision = sourceRevision(paths);
    for (const id of readdirSync(dir)) {
      if (!z.string().uuid().safeParse(id).success || !existsSync(join(dir, id, "journal.json"))) continue;
      try { history.push(inspectBuild(slug, id, admin, revision, tasks.find(t => t.id === id)).status); }
      catch { history.push({ run_id: id, state: "failed", error: "运行记录异常，禁止发布", completed: 0, started_at: "" }); }
    }
  }
  history.sort((a, b) => b.started_at.localeCompare(a.started_at));
  return { history, active, can_manage: admin,
    live: state ? state.active?.id ?? null : existsSync(paths.siteCompiledJsonFile) ? "legacy" : null,
    previous: state?.previous?.id ?? null };
}

/** 当前七步流程，以及加入行业结构设计前封存的六步流程（旧候选仍可复核）。 */
function acceptedRoleSequences() {
  return [BUILD_ROLES, BUILD_ROLES.filter(role => role.role !== "industry-architect-agent")];
}

/** 从固化候选独立重算全部门禁，禁止用缓存的总分、通过标志或过期截图批准上线。 */
export function verifyCandidate(slug: string, runId: string) {
  const root = resolveWorkspaceRoot();
  const files = buildFiles(root, slug, runId);
  const original = sealedRun(files, slug, runId);
  const { source, candidate } = files;
  if (sourceRevision(source) !== original.input_hash) throw new AdminHttpError(409, "资料已变化，请重新建站");
  if (candidateRevision(candidate) !== original.candidate_hash) throw new AdminHttpError(409, "候选文件已变化，请重新建站");
  const dossier = EnterpriseDossierSchema.parse(read(candidate.dossierFile));
  const blueprint = readWorkspaceBlueprint(candidate);
  if (!blueprint) throw new AdminHttpError(409, "候选缺少结构或表现文件");
  const site = CompiledTenantSiteSchema.parse(read(candidate.siteCompiledJsonFile));
  if (dossier.tenantId !== slug || site.tenantId !== slug ||
      !acceptedRoleSequences().some(roles => roles.every((role, i) => original.steps[i]?.role === role.role && original.steps[i].round === 0)) ||
      original.steps.some(s => s.status === "failed" || s.contract === "failed")) throw new AdminHttpError(409, "候选契约未通过");
  const metadata = readStoredSkillQuality(candidate.artifactsDir);
  const score = evaluateSiteQuality({ dossier, blueprint, site, workspaceRoot: files.dir,
    appliedPreset: metadata?.applied_preset, aiRefined: metadata?.ai_refined,
    realPhotosCount: metadata?.real_photos_count, generatedVisualsCount: metadata?.generated_visuals_count });
  const findings = buildFindings(score, blueprint, dossier, candidate, original.open_findings.filter(f => f.code === "photo-conflict"));
  const proof = join(candidate.artifactsDir, "storefront.json");
  const report = existsSync(proof) ? read(proof) : undefined;
  const verification = verificationSummary(report, runId);
  const browser = !!verification && browserVerified(site, candidate) && z.object({ run_id: z.literal(runId),
    runs: z.array(z.object({ passed: z.literal(true), pages: z.array(z.object({
      cropped: z.array(z.unknown()).length(0), wrappedCodes: z.array(z.unknown()).length(0),
    })) })),
    ssr: z.object({ expected: z.literal(site.pages.length), checked: z.literal(site.pages.length),
      products: z.literal(site.pages.filter(p => p.pageType === "product-detail").length),
      anonymous_checks: z.number().int().positive(), errors: z.array(z.string()).length(0), passed: z.literal(true) }),
  })
    .safeParse(report).success;
  if (!browser && !findings.some(f => f.code === "browser-check")) findings.push(describeFinding({
    code: "browser-check", owner: "critic-qa-agent", auto_fix: false, message: "缺少与本次候选对应的全站 SSR 和浏览器验收记录",
  }));
  const deliverable = browser && score.deliverable && !findings.length && score.totalScore >= 85;
  const grade = !deliverable && score.deliverable ? "未放行 · 需核验" : score.grade;
  const run = SiteBuildRunSchema.parse({ ...original, open_findings: findings, outcome: deliverable ? "deliverable" : "blocked",
    quality: { total_score: score.totalScore, grade, deliverable } });
  const quality = { ...score.contractSummary, grade, deliverable, delivery_blockers: findings.map(f => f.message) };
  writeJson(files.validation, { run, checked_at: new Date().toISOString(), browser, verification });
  writeJson(join(candidate.artifactsDir, SKILL_QUALITY_ARTIFACT_FILE), quality);
  if (readSiteBuildRun(root, slug)?.run_id === runId) {
    writeJson(join(source.artifactsDir, BUILD_RUN_ARTIFACT_FILE), run);
    writeJson(join(source.artifactsDir, SKILL_QUALITY_ARTIFACT_FILE), quality);
  }
  return run;
}

/** 导出当前正式版对应的完整工程。拒绝草稿、旧证据及已修改的目标，保留交付后的手工改动。 */
export function exportApprovedSite(slug: string): WorkspaceSyncResult {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const active = deployment(paths)?.active;
  const live = liveDirectory(root, slug);
  const blocked = (reason: string) => new AdminHttpError(409, "交付被阻止，" + reason);
  if (!active || active.legacy || !live) throw blocked("请先通过验收并批准发布");
  const run = verifyCandidate(slug, active.id);
  if (!run.quality.deliverable) throw blocked("正式版本未通过复验");
  const { candidate } = buildFiles(root, slug, active.id);
  const publicHash = (dir: string) => fileSetHash([join(dir, "src/data/site.json"), join(dir, "public")]);
  if (publicHash(live) !== active.hash || publicHash(candidate.siteDir) !== active.hash) throw blocked("正式版本文件不匹配");
  const dir = join(root, "output-sites", slug, active.id, "site");
  const hash = fileSetHash([candidate.siteDir]);
  const exported = existsSync(dir);
  if (!exported) {
    const pending = join(dirname(dir), randomUUID(), basename(dir));
    mkdirSync(dirname(pending), { recursive: true });
    cpSync(candidate.siteDir, pending, { recursive: true, force: false, errorOnExist: true });
    if (fileSetHash([pending]) !== hash) throw blocked("导出校验失败");
    renameSync(pending, dir);
    rmdirSync(dirname(pending));
  }
  if (fileSetHash([dir]) !== hash) throw blocked("导出目录已有其他改动，已保留原文件");
  const names = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
    .map(f => join(f.parentPath, f.name).slice(dir.length + 1));
  return { output_dir: dir, dossier_dir: paths.dossierDir, files_count: names.length,
    updated_files: exported ? [] : names, skipped_customized_files: [] };
}

/** 在本机启动项目自带的浏览器验收，只接受配置的端口，绝不透传请求中的主机和脚本参数。 */
export async function verifyInBrowser(slug: string, id: string) {
  const root = resolveWorkspaceRoot();
  const files = buildFiles(root, slug, id);
  previewUrl(slug, id);
  const port = process.env.SITEFORGE_VERIFY_PORT || process.env.PORT || "3111";
  const report = join(files.candidate.artifactsDir, "storefront.json");
  const started = Date.now();
  try {
    await promisify(execFile)(process.execPath, ["tools/verify-storefront.mjs", "--port", port, "--tenant", slug,
      "--run", id, "--save", "--out", join(files.dir, "browser")], {
      cwd: root, windowsHide: true, timeout: 240000, maxBuffer: 1024 * 1024,
      env: { NODE_ENV: process.env.NODE_ENV, ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        /^(?:PATH|PATHEXT|SystemRoot|TEMP|TMP|USERPROFILE|LOCALAPPDATA|ProgramFiles(?:\(x86\))?|BROWSER_CHANNEL|PLAYWRIGHT_BROWSERS_PATH)$/i.test(key))) },
    });
  } catch {
    const proof = existsSync(report) && z.object({ checkedAt: z.string() }).safeParse(read(report));
    if (!proof || !proof.success || !(Date.parse(proof.data.checkedAt) >= started))
      throw new AdminHttpError(503, "浏览器验收未完成，请检查本机端口及 Chromium 配置");
  }
}

/** 管理员审批与回退均在本站写锁内重新鉴权。阻断、资料变更或旧版本损坏一律停止切换。 */
export async function decideVersion(slug: string, actor: string, decision: BuildDecision) {
  assertSiteSlug(slug);
  return withSiteJobLock(slug, "build", actor, async () => {
    requireTaskAdmin(actor);
    if (process.env.SITEFORGE_DATABASE_URL && await activeBuild(slug))
      throw new AdminHttpError(409, "本站仍有建站任务，请先完成或取消");
    const { action, run_id: id } = decision;
    const files = buildFiles(resolveWorkspaceRoot(), slug, id);
    if (action === "rollback") rollbackVersion(files.source, id, actor);
    else if (action === "verify" || action === "publish") {
      if (action === "verify") await verifyInBrowser(slug, id);
      requireTaskAdmin(actor);
      const run = verifyCandidate(slug, id);
      if (action === "publish") {
        if (!run.quality.deliverable) throw new AdminHttpError(409, "候选未通过全部门禁，不能发布");
        promoteVersion(files.source, files.candidate.siteDir, id, actor);
      }
    } else throw new AdminHttpError(400, "未知版本操作");
    return buildVersions(slug, true);
  });
}
