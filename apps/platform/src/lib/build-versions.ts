/** 运行记录、浏览器复验与正式版本切换。候选内容始终从服务端工作区读取。 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import {
  BuildRoleStepSchema, BuildVerificationSchema, CompiledTenantSiteSchema, EnterpriseDossierSchema, HumanReviewRecordSchema, SiteBuildRunSchema,
  type BuildDecision, type BuildFinding, type BuildHistoryItem, type BuildInspection, type BuildVersions, type CalibrationGapReport, type FindingCloseCheck, type HumanReviewSubmitRequest, type SiteBuildRun, type TaskItem, type WorkspaceSyncResult,
} from "@siteforge/contracts";
import { browserVerified, readWorkspaceBlueprint, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError, requireTaskAdmin, resolveWorkspaceRoot } from "./admin-auth";
import { catalogOutdated } from "./catalog-review";
import { buildFiles, candidateRevision, sourceRevision, fileSetHash, writeJson } from "./build-files";
import { deployment, listRecentReleases, liveDirectory, promoteVersion, rollbackVersion } from "./release-store";
import { assertLiveConfiguration, guardLiveRelease } from "./live-check";
import {
  CONTENT_RELEASE_META_FILE,
  LEGACY_FAQ_RELEASE_META_FILE,
  readContentReleaseMeta,
} from "./content-release";
import {
  BUILD_ROLES,
  BUILD_RUN_ARTIFACT_FILE,
  findingStructuredKey,
  readSiteBuildRun,
  verifyAndReconcileCandidateBuild,
} from "./site-build-orchestrator";
import { computeCalibrationGap, readQualityRatchet, updateQualityRatchet } from "./quality-ratchet";
import { evaluateSiteQuality, readStoredSkillQuality, SKILL_QUALITY_ARTIFACT_FILE } from "./site-designer-skill";
import { assertSiteSlug, withSiteJobLock } from "./site-job-lock";
import { activeBuild, listTasks } from "./task-store";

type Files = ReturnType<typeof buildFiles>;
const Validation = z.object({ checked_at: z.string().datetime(), browser: z.boolean(), run: SiteBuildRunSchema,
  verification: BuildVerificationSchema.optional() });
const ForgeResultRecordSchema = z.object({
  run_id: z.string().uuid().optional(),
  passed: z.boolean().optional(),
  provider: z.string().optional(),
  resumed_from: z.string().uuid().optional(),
  duration_ms: z.number().nonnegative().optional(),
  changed_files: z.array(z.string()).optional(),
  blockers: z.array(z.string()).optional(),
  inspections: z
    .array(
      z.object({
        verdict: z.object({ score: z.number() }).optional(),
      })
    )
    .optional(),
});

/** 读取文件修改时间作为缺失开始时间戳的历史记录回退值。 */
function readFileMtimeIso(file: string): string {
  try {
    return statSync(file).mtime.toISOString();
  } catch {
    return "";
  }
}

/** 读取站点最新建站记录；当顶层 `artifacts/build-run.json` 尚不存在（如源码建站失败）时回退读取最新 `builds/<id>/build-run.json`。 */
export function readLatestSiteBuildRun(workspaceRoot: string, slug: string): SiteBuildRun | undefined {
  const committed = readSiteBuildRun(workspaceRoot, slug);
  if (committed) return committed;
  const buildsDir = join(resolveTenantWorkspacePaths(workspaceRoot, slug).artifactsDir, "builds");
  if (!existsSync(buildsDir)) return undefined;
  let latest: SiteBuildRun | undefined;
  let latestStamp = "";
  for (const id of readdirSync(buildsDir)) {
    if (!z.string().uuid().safeParse(id).success) continue;
    const file = join(buildsDir, id, BUILD_RUN_ARTIFACT_FILE);
    if (!existsSync(file)) continue;
    try {
      const parsed = SiteBuildRunSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
      if (!parsed.success || parsed.data.slug !== slug || parsed.data.run_id !== id) continue;
      const stamp = parsed.data.finished_at || parsed.data.started_at;
      if (!latest || stamp.localeCompare(latestStamp) > 0) {
        latest = parsed.data;
        latestStamp = stamp;
      }
    } catch {
      continue;
    }
  }
  return latest;
}

/** 解析源码锻造独立运行目录中的 `build-run.json` 或回退 `forge-result.json`，统一产出时间线可检视快照。 */
function inspectForgeBuild(
  slug: string,
  id: string,
  admin: boolean,
  files: Files,
  task?: TaskItem
): BuildInspection | null {
  const forgeBuildRunFile = join(files.dir, BUILD_RUN_ARTIFACT_FILE);
  if (existsSync(forgeBuildRunFile)) {
    const run = SiteBuildRunSchema.parse(read(forgeBuildRunFile));
    if (run.slug !== slug || run.run_id !== id) {
      throw new AdminHttpError(409, "源码构建记录与站点不匹配");
    }
    const completed = run.steps.filter((s) => s.round === 0 && s.status === "passed").length;
    const hasScore = run.quality.total_score > 0 || run.outcome === "deliverable";
    const status: BuildHistoryItem = {
      run_id: id,
      state: run.outcome,
      completed,
      started_at: run.started_at,
      ...(hasScore ? { score: run.quality.total_score } : {}),
      ...(run.parent_run_id ? { parent: run.parent_run_id } : {}),
      stale: false,
      verified: false,
      blockers: run.open_findings.length,
      ...(run.outcome === "blocked" && run.open_findings[0]?.message
        ? { error: run.open_findings[0].message.slice(0, 300) }
        : {}),
      mode: run.mode,
    };
    return { run: visibleBuild(run, admin), steps: run.steps, status };
  }

  const forgeResultFile = join(files.dir, "forge-result.json");
  if (existsSync(forgeResultFile)) {
    const record = ForgeResultRecordSchema.parse(read(forgeResultFile));
    if (record.run_id && record.run_id !== id) {
      throw new AdminHttpError(409, "源码构建回执与编号不匹配");
    }
    const passed = Boolean(record.passed);
    const visualScore = record.inspections?.at(-1)?.verdict?.score;
    const blockersCount = record.blockers?.length ?? 0;
    const status: BuildHistoryItem = {
      run_id: id,
      state: passed ? "deliverable" : "blocked",
      completed: passed ? BUILD_ROLES.length : 0,
      started_at: task?.created_at || readFileMtimeIso(forgeResultFile),
      ...(visualScore !== undefined ? { score: Math.round(visualScore) } : {}),
      ...(record.resumed_from ? { parent: record.resumed_from } : {}),
      stale: false,
      verified: false,
      blockers: blockersCount,
      ...(!passed && record.blockers?.[0] ? { error: record.blockers[0].slice(0, 300) } : {}),
      mode: record.changed_files ? "optimize" : "create",
    };
    return { run: null, steps: [], status };
  }

  return null;
}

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
      run_id: id, state: run.outcome, completed: run.steps.filter((s) => s.round === 0).length || BUILD_ROLES.length, started_at: run.started_at, score: run.quality.total_score,
      parent: run.parent_run_id, stale: input !== run.input_hash, verified: validation?.browser ?? false,
      verified_at: validation?.checked_at, blockers: run.open_findings.length, mode: run.mode,
    };
    return { run: visibleBuild(run, admin), steps: run.steps, status, verification: validation?.verification };
  }
  if (existsSync(files.journal)) {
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
  const forgeInspection = inspectForgeBuild(slug, id, admin, files, task);
  if (forgeInspection) return forgeInspection;
  throw new AdminHttpError(404, "建站记录不存在");
}

/** 只展示本站的运行摘要。任务状态优先于被中断进程最后一次写入的阶段状态。 */
export async function buildVersions(slug: string, admin: boolean): Promise<BuildVersions> {
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  const state = deployment(paths);
  const recentReleases = listRecentReleases(paths);
  const dir = join(paths.artifactsDir, "builds");
  const tasks = process.env.SITEFORGE_DATABASE_URL ? await listTasks(slug, 100) : [];
  const active = admin ? tasks.find(t => t.build && ["queued", "running", "paused"].includes(t.state)) ?? null : null;
  const history: BuildHistoryItem[] = [];
  if (existsSync(dir)) {
    const revision = sourceRevision(paths);
    for (const id of readdirSync(dir)) {
      if (!z.string().uuid().safeParse(id).success) continue;
      const runDir = join(dir, id);
      const hasKnownRecord =
        existsSync(join(runDir, "journal.json")) ||
        existsSync(join(runDir, BUILD_RUN_ARTIFACT_FILE)) ||
        existsSync(join(runDir, "forge-result.json"));
      if (!hasKnownRecord) continue;
      try { history.push(inspectBuild(slug, id, admin, revision, tasks.find(t => t.id === id)).status); }
      catch { history.push({ run_id: id, state: "failed", error: "运行记录异常，禁止发布", completed: 0, started_at: "" }); }
    }
  }
  // 迁移老站产生的 legacy 发布指针没有对应 builds/<id> 目录，补充只读历史行确保后台可识别与回退。
  const seenIds = new Set(history.map((item) => item.run_id));
  const legacyPointers = [
    state?.active?.legacy ? state.active : null,
    state?.previous?.legacy ? state.previous : null,
    ...recentReleases.filter((r) => r.legacy),
  ];
  for (const pointer of legacyPointers) {
    if (!pointer || seenIds.has(pointer.id)) continue;
    seenIds.add(pointer.id);
    const publishedAt =
      recentReleases.find((r) => r.id === pointer.id)?.published_at ??
      state?.events.find((e) => e.id === pointer.id)?.at ??
      "";
    history.push({
      run_id: pointer.id,
      started_at: publishedAt,
      state: "deliverable",
      completed: BUILD_ROLES.length,
      verified: true,
      ...(publishedAt ? { verified_at: publishedAt } : {}),
      blockers: 0,
    });
  }
  history.sort((a, b) => b.started_at.localeCompare(a.started_at));
  return {
    history,
    active,
    can_manage: admin,
    live: state ? state.active?.id ?? null : existsSync(paths.siteCompiledJsonFile) ? "legacy" : null,
    previous: state?.previous?.id ?? null,
    recent_releases: recentReleases,
  };
}

/** 接受现役 Stage 1.5 媒体感知 6-Agent 流水线，以及向下兼容 v2 6-Agent / 历史 7-Agent / 旧 6-Agent 封存候选。 */
function acceptedRoleSequences(): ReadonlyArray<ReadonlyArray<string>> {
  return [
    BUILD_ROLES.map((r) => r.role),
    [
      "fact-dossier-agent",
      "brand-copywriter-agent",
      "media-art-director-agent",
      "site-architect-agent",
      "ui-forge-agent",
      "critic-qa-agent",
    ],
    [
      "fact-dossier-agent",
      "reference-style-agent",
      "media-curator-agent",
      "industry-architect-agent",
      "ia-cro-planner-agent",
      "ui-forge-agent",
      "critic-qa-agent",
    ],
    [
      "fact-dossier-agent",
      "reference-style-agent",
      "media-curator-agent",
      "ia-cro-planner-agent",
      "ui-forge-agent",
      "critic-qa-agent",
    ],
  ];
}

/** 发布前候选复验可选参数：允许传入本次明确通过的额外检查（如多模态视觉语义审稿或人工复核）及对应证据。 */
export interface VerifyCandidateOptions {
  extraPassedChecks?: ReadonlyArray<FindingCloseCheck>;
  checkEvidence?: Partial<Record<FindingCloseCheck, string>>;
}

/** 从固化候选独立重算全部门禁并继承原运行全部未关闭问题，禁止用缓存总分、单类浏览器通过标志或过期截图消除语义/事实阻断。 */
export function verifyCandidate(slug: string, runId: string, options?: VerifyCandidateOptions) {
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
      !acceptedRoleSequences().some(roles => roles.every((role, i) => original.steps[i]?.role === role && original.steps[i].round === 0)) ||
      original.steps.some(s => s.status === "failed" || s.contract === "failed")) throw new AdminHttpError(409, "候选契约未通过");
  const metadata = readStoredSkillQuality(candidate.artifactsDir);
  const forgeStep = original.steps.find((s) => s.role === "ui-forge-agent" && s.round === 0);
  const preservedPreset =
    metadata?.applied_preset ??
    (typeof forgeStep?.outputs?.archetype === "string"
      ? forgeStep.outputs.archetype
      : typeof forgeStep?.outputs?.preset === "string"
        ? forgeStep.outputs.preset
        : undefined);
  const score = evaluateSiteQuality({ dossier, blueprint, site, workspaceRoot: files.dir,
    appliedPreset: preservedPreset, aiRefined: metadata?.ai_refined,
    realPhotosCount: metadata?.real_photos_count, generatedVisualsCount: metadata?.generated_visuals_count });
  const proof = join(candidate.artifactsDir, "storefront.json");
  const report = existsSync(proof) ? read(proof) : undefined;
  const verification = verificationSummary(report, runId);
  const browser = !!verification && browserVerified(site, candidate) && z.object({ run_id: z.literal(runId),
    runs: z.array(z.object({ passed: z.literal(true), pages: z.array(z.object({
      cropped: z.array(z.unknown()).length(0),
      wrappedCodes: z.array(z.unknown()).length(0),
      contrastFailures: z.array(z.unknown()).length(0).optional(),
      headerOverlaps: z.array(z.unknown()).length(0).optional(),
    })) })),
    ssr: z.object({ expected: z.literal(site.pages.length), checked: z.literal(site.pages.length),
      products: z.literal(site.pages.filter(p => p.pageType === "product-detail").length),
      anonymous_checks: z.number().int().positive(), errors: z.array(z.string()).length(0), passed: z.literal(true) }),
  })
    .safeParse(report).success;

  // WP-01 统一复验口径：继承 original.open_findings 全部未关闭问题，仅在对应 close_check 本次明确通过时才关闭
  const reconciled = verifyAndReconcileCandidateBuild({
    dossier,
    blueprint,
    site,
    candidatePaths: candidate,
    quality: score,
    previousFindings: original.open_findings,
    browserPassed: browser,
    visualSemanticRan: false,
    extraPassedChecks: options?.extraPassedChecks,
    checkEvidence: {
      ...(browser
        ? { "browser-check": `Playwright 全语言双视口与全站 SSR 验收通过（run_id=${runId}）` }
        : {}),
      ...options?.checkEvidence,
    },
  });
  const findings = reconciled.openFindings;
  const blockingFindings = reconciled.blockingFindings;
  const closedFindingsMap = new Map<string, BuildFinding>();
  for (const item of [...(original.closed_findings ?? []), ...reconciled.closedFindings]) {
    closedFindingsMap.set(findingStructuredKey(item), item);
  }
  const closedFindings = [...closedFindingsMap.values()];
  // WP-13 门禁与评分严格解耦：仅由硬门禁（浏览器实测通过且零未关闭阻断项）决定 deliverable，评分仅作参考
  const hardGatePassed = reconciled.hardGatePassed;
  const deliverable = browser && hardGatePassed && blockingFindings.length === 0;
  const grade = !deliverable ? (score.totalScore < 70 ? "C · 未放行" : "未放行 · 需核验") : score.grade;

  const browserDir = join(files.dir, "browser");
  const screenshotsInspected = existsSync(browserDir)
    ? readdirSync(browserDir).filter((name) => /\.png$/i.test(name)).length
    : 0;
  const browserChecked = Boolean(verification);

  // 同步更新末尾 critic-qa-agent 验收结论，确保 steps[last] 始终准确反映最终 QA 裁决（绝不遗留过期的 skipped 返工步）
  const syncedSteps = structuredClone(original.steps);
  const qaOutputs = {
    score: score.totalScore,
    findings: findings.length,
    blocking_findings: blockingFindings.length,
    auto_fixable: findings.filter((f) => f.auto_fix).length,
    browser_checked: browserChecked,
    browser_passed: browser,
    browser_verified: browser,
    screenshots_inspected: screenshotsInspected,
  };
  const qaSummary = `复验质量分 ${score.totalScore}，发现 ${findings.length} 项（阻断 ${blockingFindings.length} 项，浏览器实测：${browser ? "通过" : "未通过"}）`;

  if (syncedSteps.at(-1)?.role === "critic-qa-agent") {
    const last = syncedSteps[syncedSteps.length - 1];
    syncedSteps[syncedSteps.length - 1] = {
      ...last,
      status: "passed",
      contract: "passed",
      quality_status: deliverable ? "passed" : "blocked",
      summary: qaSummary,
      outputs: {
        ...last.outputs,
        ...qaOutputs,
      },
    };
  } else {
    const maxRound = Math.min(2, Math.max(1, ...syncedSteps.map((s) => s.round)));
    syncedSteps.push(
      BuildRoleStepSchema.parse({
        role: "critic-qa-agent",
        code: "AGT-06",
        name: "多模态视觉与质量审稿",
        round: maxRound,
        status: "passed",
        contract: "passed",
        quality_status: deliverable ? "passed" : "blocked",
        execution_mode_used: "deterministic",
        llm_calls: 0,
        started_at: new Date().toISOString(),
        duration_ms: 0,
        summary: qaSummary,
        outputs: qaOutputs,
      })
    );
  }

  const existingValidation = existsSync(files.validation) ? Validation.safeParse(read(files.validation)) : undefined;
  const preservedHumanReview =
    existingValidation?.success && existingValidation.data.run.human_review
      ? existingValidation.data.run.human_review
      : original.human_review;

  const run = SiteBuildRunSchema.parse({
    ...original,
    steps: syncedSteps,
    open_findings: findings,
    ...(closedFindings.length ? { closed_findings: closedFindings } : {}),
    ...(preservedHumanReview ? { human_review: preservedHumanReview } : {}),
    outcome: deliverable ? "deliverable" : "blocked",
    gate_passed: hardGatePassed,
    ...(score.dimensionScores ? { dimension_scores: score.dimensionScores } : {}),
    ...(score.pageManifest
      ? {
          page_manifest: {
            passed: score.pageManifest.passed,
            failed: score.pageManifest.failed,
            warnings: score.pageManifest.warnings,
            skipped: score.pageManifest.skipped,
            sitemap_missing: score.pageManifest.sitemap_missing,
            sitemap_extra: score.pageManifest.sitemap_extra,
          },
        }
      : {}),
    quality: { total_score: score.totalScore, grade, deliverable },
  });
  const quality = { ...score.contractSummary, grade, deliverable, delivery_blockers: blockingFindings.map(f => f.message) };
  writeJson(files.validation, { run, checked_at: new Date().toISOString(), browser, verification });
  writeJson(join(candidate.artifactsDir, SKILL_QUALITY_ARTIFACT_FILE), quality);
  if (readSiteBuildRun(root, slug)?.run_id === runId) {
    writeJson(join(source.artifactsDir, BUILD_RUN_ARTIFACT_FILE), run);
    writeJson(join(source.artifactsDir, SKILL_QUALITY_ARTIFACT_FILE), quality);
    if (score.dimensionScores && deliverable) {
      updateQualityRatchet(source.artifactsDir, score.dimensionScores, score.totalScore);
    }
  }
  return run;
}

/** 持久化单次构建的人工复核评分与问题清单，并计算自动分与人工分的校准差距及规则补强项（WP-13）。 */
export function recordHumanReview(
  slug: string,
  runId: string,
  reviewer: string,
  input: Omit<HumanReviewSubmitRequest, "action" | "run_id">
): { run: SiteBuildRun; calibration: CalibrationGapReport } {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const files = buildFiles(root, slug, runId);
  const original = sealedRun(files, slug, runId);
  const existingValidation = existsSync(files.validation) ? Validation.parse(read(files.validation)) : undefined;
  const activeRun = existingValidation?.run ?? original;
  if (activeRun.run_id !== runId || activeRun.slug !== slug) {
    throw new AdminHttpError(409, "构建记录与租户不匹配");
  }

  const baseReview = HumanReviewRecordSchema.parse({
    score: input.score,
    reviewer,
    reviewed_at: new Date().toISOString(),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    issues: input.issues ?? [],
    ...(input.dimension_scores ? { dimension_scores: input.dimension_scores } : {}),
  });
  const calibration = computeCalibrationGap(
    activeRun.quality.total_score,
    baseReview,
    activeRun.dimension_scores
  );
  const humanReview = HumanReviewRecordSchema.parse({
    ...baseReview,
    calibration,
  });

  const updatedOriginal = SiteBuildRunSchema.parse({
    ...original,
    human_review: humanReview,
  });
  writeJson(files.result, updatedOriginal);

  let updatedRun = updatedOriginal;
  if (existingValidation) {
    updatedRun = SiteBuildRunSchema.parse({
      ...existingValidation.run,
      human_review: humanReview,
    });
    writeJson(files.validation, { ...existingValidation, run: updatedRun });
  }
  if (readSiteBuildRun(root, slug)?.run_id === runId) {
    writeJson(join(files.source.artifactsDir, BUILD_RUN_ARTIFACT_FILE), updatedRun);
  }
  return { run: updatedRun, calibration };
}

/** 严格校验指定封存候选工程及其验收记录（不检查可变工作区 sourceRevision），确保交付源可追溯且未篡改。 */
function verifySealedDeliverableCandidate(
  root: string,
  slug: string,
  buildId: string,
  blocked: (reason: string) => AdminHttpError
) {
  const files = buildFiles(root, slug, buildId);
  const { candidate } = files;
  if (!existsSync(files.result) || !existsSync(candidate.siteDir) || !existsSync(candidate.siteCompiledJsonFile)) {
    throw blocked("正式版本对应候选工程缺失");
  }
  const original = sealedRun(files, slug, buildId);
  if (candidateRevision(candidate) !== original.candidate_hash) throw blocked("正式版本候选文件已变化");
  const compiledSite = CompiledTenantSiteSchema.parse(read(candidate.siteCompiledJsonFile));
  if (compiledSite.tenantId !== slug) throw blocked("正式版本站点不匹配");

  if (!existsSync(files.validation)) throw blocked("正式版本缺少验收记录");
  let validation: z.infer<typeof Validation>;
  try {
    validation = Validation.parse(read(files.validation));
  } catch {
    throw blocked("正式版本验收记录损坏");
  }
  if (
    validation.run.slug !== slug ||
    validation.run.run_id !== buildId ||
    validation.run.candidate_hash !== original.candidate_hash ||
    validation.run.input_hash !== original.input_hash
  ) {
    throw blocked("正式版本验收记录与封存候选不匹配");
  }
  if (!validation.browser || !validation.run.quality.deliverable || validation.run.outcome !== "deliverable") {
    throw blocked("正式版本未通过复验");
  }
  return { files, candidate, original };
}

/** 导出当前正式版对应的完整工程：仅校验不可变正式发布快照及其封存候选（含统一内容/FAQ 增量发布溯源）与验收记录，不受后续草稿或资料编辑阻断。 */
export function exportApprovedSite(slug: string): WorkspaceSyncResult {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const active = deployment(paths)?.active;
  const live = liveDirectory(root, slug);
  const blocked = (reason: string) => new AdminHttpError(409, "交付被阻止，" + reason);
  if (!active || active.legacy || !live) throw blocked("请先通过验收并批准发布");
  const publicHash = (dir: string) => fileSetHash([join(dir, "src/data/site.json"), join(dir, "public")]);
  if (publicHash(live) !== active.hash) throw blocked("正式版本文件校验失败");

  const dir = join(root, "output-sites", slug, active.id, "site");
  const activeFiles = buildFiles(root, slug, active.id);
  const hasContentReleaseMeta =
    existsSync(join(live, CONTENT_RELEASE_META_FILE)) ||
    existsSync(join(live, LEGACY_FAQ_RELEASE_META_FILE));

  if (!existsSync(activeFiles.result) && hasContentReleaseMeta) {
    const releaseMeta = readContentReleaseMeta(live);
    if (
      !releaseMeta ||
      releaseMeta.release_id !== active.id ||
      releaseMeta.hash !== active.hash
    ) {
      throw blocked("正式版本来源记录损坏");
    }
    const { candidate: baseCandidate } = verifySealedDeliverableCandidate(
      root,
      slug,
      releaseMeta.base_build_id,
      blocked
    );
    let liveSite: z.infer<typeof CompiledTenantSiteSchema>;
    try {
      liveSite = CompiledTenantSiteSchema.parse(read(join(live, "src/data/site.json")));
    } catch {
      throw blocked("正式版本站点数据损坏");
    }
    if (liveSite.tenantId !== slug) throw blocked("正式版本站点不匹配");

    const exported = existsSync(dir);
    if (!exported) {
      const pendingRoot = join(dirname(dir), randomUUID());
      const pending = join(pendingRoot, basename(dir));
      try {
        mkdirSync(pendingRoot, { recursive: true });
        cpSync(baseCandidate.siteDir, pending, { recursive: true, force: false, errorOnExist: true });
        mkdirSync(join(pending, "src/data"), { recursive: true });
        cpSync(join(live, "src/data/site.json"), join(pending, "src/data/site.json"), { force: true });
        rmSync(join(pending, "public"), { recursive: true, force: true });
        if (existsSync(join(live, "public"))) {
          cpSync(join(live, "public"), join(pending, "public"), { recursive: true });
        }
        if (publicHash(pending) !== active.hash) throw blocked("导出校验失败");
        renameSync(pending, dir);
        rmdirSync(pendingRoot);
      } catch (error) {
        rmSync(pendingRoot, { recursive: true, force: true });
        throw error;
      }
    } else {
      if (publicHash(dir) !== active.hash) throw blocked("导出目录已有其他改动，已保留原文件");
      let exportedSite: z.infer<typeof CompiledTenantSiteSchema>;
      try {
        exportedSite = CompiledTenantSiteSchema.parse(read(join(dir, "src/data/site.json")));
      } catch {
        throw blocked("导出目录已有其他改动，已保留原文件");
      }
      if (exportedSite.tenantId !== slug) throw blocked("导出目录已有其他改动，已保留原文件");
    }

    const names = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
      .map(f => join(f.parentPath, f.name).slice(dir.length + 1));
    return {
      output_dir: dir,
      dossier_dir: paths.dossierDir,
      files_count: names.length,
      updated_files: exported ? [] : names,
      skipped_customized_files: [],
      download_url: `/api/admin/sites/${slug}/eject/download`,
    };
  }

  const { candidate } = verifySealedDeliverableCandidate(root, slug, active.id, blocked);
  if (publicHash(candidate.siteDir) !== active.hash) throw blocked("正式版本文件不匹配");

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
  return {
    output_dir: dir,
    dossier_dir: paths.dossierDir,
    files_count: names.length,
    updated_files: exported ? [] : names,
    skipped_customized_files: [],
    download_url: `/api/admin/sites/${slug}/eject/download`,
  };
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
    const { action, run_id: id, target_release_id: targetReleaseId } = decision;
    const root = resolveWorkspaceRoot();
    if (action === "rollback") {
      const targetId = targetReleaseId ?? id;
      const targetFiles = buildFiles(root, slug, targetId);
      rollbackVersion(targetFiles.source, targetId, actor, targetReleaseId);
    } else if (action === "verify" || action === "publish") {
      const files = buildFiles(root, slug, id);
      if (action === "verify") await verifyInBrowser(slug, id);
      requireTaskAdmin(actor);
      const run = verifyCandidate(slug, id);
      if (action === "publish") {
        if (catalogOutdated(slug)) throw new AdminHttpError(409, "商品复核记录已失效，请重新签署并建站");
        if (!run.quality.deliverable) throw new AdminHttpError(409, "候选未通过全部门禁，不能发布");
        assertLiveConfiguration(slug, files.candidate.siteDir);
        const previous = deployment(files.source)?.active?.id ?? null;
        promoteVersion(files.source, files.candidate.siteDir, id, actor);
        await guardLiveRelease(root, slug, id, previous);
      }
    } else throw new AdminHttpError(400, "未知版本操作");
    return buildVersions(slug, true);
  });
}
