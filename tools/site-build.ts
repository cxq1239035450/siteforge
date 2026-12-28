/**
 * @file 一键建站、门禁核验、原子发布与交付报告编排 CLI（WP-14）
 * @description 复用后台同源就绪度评估、6-Agent 建站、页面清单与候选复验、原子发布及发布后线上自检能力，
 * 在 `builds/<runId>/delivery-report.json` 落盘经 DeliveryReportSchema 校验的结构化交付报告。
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  BuildReadinessSchema,
  BuildRoleIdEnum,
  BuildSubmitSchema,
  DeliveryReportSchema,
  ManifestReportSchema,
  VisualReviewReportSchema,
  type BuildInspection,
  type BuildReadiness,
  type DeliveryReport,
  type LiveReport,
  type ManifestReport,
  type SiteBuildRun,
  type VisualReviewReport,
} from "../packages/contracts/src/index";
import { resolveTenantWorkspacePaths } from "../packages/generator/src/index";
import { AdminHttpError, requireTaskAdmin, resolveWorkspaceRoot } from "../apps/platform/src/lib/admin-auth";
import { buildFiles, writeJson } from "../apps/platform/src/lib/build-files";
import { assessSiteReadiness } from "../apps/platform/src/lib/build-readiness";
import { enqueueBuild, readBuildTask } from "../apps/platform/src/lib/build-tasks";
import { decideVersion, inspectBuild, verifyCandidate } from "../apps/platform/src/lib/build-versions";
import { catalogOutdated } from "../apps/platform/src/lib/catalog-review";
import {
  assertLiveConfiguration,
  formatLiveCheckSummary,
  guardLiveRelease,
  type LiveCheckSummary,
  type LiveTransport,
} from "../apps/platform/src/lib/live-check";
import { deployment, promoteVersion } from "../apps/platform/src/lib/release-store";
import { SITE_SLUG_PATTERN, assertSiteSlug, withSiteJobLock } from "../apps/platform/src/lib/site-job-lock";
import { rebuildSiteFromProfile } from "../apps/platform/src/lib/site-profile";
import { queueStatus } from "../apps/platform/src/lib/task-queue";
import { closeStore } from "../apps/platform/src/lib/task-store";

/** 每次交付流水线落盘至 builds/<runId>/ 的交付报告文件名。 */
export const DELIVERY_REPORT_ARTIFACT_FILE = "delivery-report.json";

/** 原子发布与发布后线上自检钩子的结构化返回结果。 */
export interface PublishAndGuardResult {
  published: boolean;
  releaseId: string | null;
  liveReport: LiveReport | null;
  rolledBack: boolean;
  errorMessage?: string;
}

/** 可注入的测试或定制执行钩子，便于单测隔离验证完整交付与自动回滚链路。 */
export interface DeliverableCliFlowHooks {
  assessReadiness?: (slug: string) => BuildReadiness;
  runDirectBuild?: (slug: string, actor: string) => Promise<SiteBuildRun>;
  verifyCandidateInBrowser?: (slug: string, runId: string, actor: string) => Promise<void>;
  verifyCandidateStatic?: (slug: string, runId: string, actor: string) => Promise<SiteBuildRun> | SiteBuildRun;
  publishRelease?: (
    slug: string,
    runId: string,
    actor: string,
    liveTransport?: LiveTransport
  ) => Promise<PublishAndGuardResult>;
  liveTransport?: LiveTransport;
  log?: (line: string) => void;
}

/** 一键交付 CLI 编排函数的入参选项。 */
export interface DeliverableCliFlowOptions {
  slug: string;
  actor?: string;
  parentRunId?: string;
  fromRole?: string;
  taskId?: string;
  verifyRunId?: string;
  inspectRunId?: string;
  rescoreRunId?: string;
  noWait?: boolean;
  requireDeliverable?: boolean;
  checkReadiness?: boolean;
  autoVerify?: boolean;
  publish?: boolean;
  workspaceRoot?: string;
  directBuild?: boolean;
  skipBrowserLaunch?: boolean;
  hooks?: DeliverableCliFlowHooks;
}

/** 一键交付 CLI 编排函数的结构化返回结果。 */
export interface DeliverableCliFlowResult {
  ok: boolean;
  exitCode: number;
  runId?: string;
  readiness?: BuildReadiness;
  supplementItems?: BuildReadiness["supplement_items"];
  run?: SiteBuildRun | null;
  status?: BuildInspection["status"];
  deliveryReport?: DeliveryReport;
  deliveryReportPath?: string;
  gatePassed: boolean;
  deliverable: boolean;
  published: boolean;
  rolledBack: boolean;
  liveCheck?: LiveCheckSummary | null;
  publishError?: string;
  notes: string[];
}

/** 解析命令行参数为强类型的 DeliverableCliFlowOptions（保持全部既有参数向后兼容）。 */
export function parseSiteBuildArgs(argv: string[] = process.argv.slice(2)): DeliverableCliFlowOptions {
  const { positionals: [slug = ""], values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      actor: { type: "string", default: "admin" },
      parent: { type: "string" },
      from: { type: "string" },
      task: { type: "string" },
      verify: { type: "string" },
      inspect: { type: "string" },
      rescore: { type: "string" },
      "no-wait": { type: "boolean" },
      "require-deliverable": { type: "boolean" },
      "check-readiness": { type: "boolean" },
      "auto-verify": { type: "boolean" },
      publish: { type: "boolean" },
    },
  });
  return {
    slug,
    actor: values.actor,
    parentRunId: values.parent,
    fromRole: values.from,
    taskId: values.task,
    verifyRunId: values.verify,
    inspectRunId: values.inspect,
    rescoreRunId: values.rescore,
    noWait: values["no-wait"],
    requireDeliverable: values["require-deliverable"],
    checkReadiness: values["check-readiness"],
    autoVerify: values["auto-verify"],
    publish: values.publish,
  };
}

/** 安全读取并解析 JSON 文件，文件缺失或损坏时返回 undefined。 */
function readJsonSafe(file: string): unknown {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/** 读取站点最近一次发布后线上检查报告，仅返回与当前构建版本匹配的记录。 */
function readLiveReportForRelease(artifactsDir: string, releaseId: string): LiveReport | null {
  const raw = readJsonSafe(join(artifactsDir, "operations", "live.json"));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Partial<LiveReport>;
  if (
    record.release !== releaseId ||
    typeof record.checked_at !== "string" ||
    typeof record.ok !== "boolean" ||
    !Array.isArray(record.failures)
  ) {
    return null;
  }
  return record as LiveReport;
}

/** 探测本机候选验收端口是否可达，用于无预览服务环境下优雅回退为静态核验。 */
async function isVerifyServerReachable(port: string): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/healthz`, {
      signal: AbortSignal.timeout(1200),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** 组装并校验结构化交付报告，明确区分硬门禁结论与参考评分。 */
export function buildDeliveryReport(params: {
  slug: string;
  runId: string;
  readiness: BuildReadiness;
  manifestReport?: ManifestReport | null;
  visualReviewReport?: VisualReviewReport | null;
  inspection: BuildInspection;
  published: boolean;
  releaseId: string | null;
  liveReport?: LiveReport | null;
  rolledBack: boolean;
  notes?: string[];
}): DeliveryReport {
  const {
    slug,
    runId,
    readiness,
    manifestReport,
    visualReviewReport,
    inspection,
    published,
    releaseId,
    liveReport,
    rolledBack,
    notes = [],
  } = params;
  const run = inspection.run;
  const status = inspection.status;

  const openBlockers = (run?.open_findings ?? [])
    .filter(
      (item) =>
        (item.severity === "blocker" || item.status === "blocked") &&
        item.resolution !== "closed"
    )
    .map((item) => item.message.slice(0, 400));

  const manifestSummary = manifestReport
    ? {
        passed: manifestReport.passed,
        failed: manifestReport.failed,
        warnings: manifestReport.warnings,
        skipped: manifestReport.skipped,
        sitemap_missing: manifestReport.sitemap_missing,
        sitemap_extra: manifestReport.sitemap_extra,
      }
    : run?.page_manifest
      ? {
          passed: run.page_manifest.passed,
          failed: run.page_manifest.failed,
          warnings: run.page_manifest.warnings,
          skipped: run.page_manifest.skipped,
          sitemap_missing: run.page_manifest.sitemap_missing,
          sitemap_extra: run.page_manifest.sitemap_extra,
        }
      : null;

  const visualReviewSummary = visualReviewReport
    ? {
        passed: visualReviewReport.passed,
        build_mode: visualReviewReport.build_mode,
        pages_checked: visualReviewReport.pages_checked.length,
        open_issues: visualReviewReport.issues.filter((item) => item.severity === "blocker").length,
        ...(visualReviewReport.lighthouse_budget
          ? { lighthouse_status: visualReviewReport.lighthouse_budget.status }
          : {}),
      }
    : inspection.verification
      ? {
          passed: Boolean(status.verified),
          build_mode: "preview" as const,
          pages_checked: inspection.verification.checked,
          open_issues: inspection.verification.errors,
        }
      : {
          passed: false,
          build_mode: "skipped" as const,
          pages_checked: 0,
          open_issues: 0,
          lighthouse_status: "skipped" as const,
        };

  const gatePassed =
    typeof run?.gate_passed === "boolean"
      ? run.gate_passed
      : openBlockers.length === 0 && (manifestSummary ? manifestSummary.passed : true);

  const deliverable = Boolean(
    status.verified && !status.stale && run?.quality.deliverable && gatePassed
  );

  const liveSummary = liveReport ? formatLiveCheckSummary(liveReport) : null;

  return DeliveryReportSchema.parse({
    schema_version: 1,
    tenant_id: slug,
    build_run_id: runId,
    generated_at: new Date().toISOString(),
    readiness: {
      status: readiness.status,
      can_build_release: readiness.can_build_release,
      summary: readiness.summary.slice(0, 400),
      gaps_count: readiness.gaps.length,
      downgrades: readiness.downgrades.map((item) => item.slice(0, 300)),
    },
    manifest_summary: manifestSummary,
    visual_review_summary: visualReviewSummary,
    score: {
      total_score: run?.quality.total_score ?? 0,
      grade: (run?.quality.grade ?? "未评估").slice(0, 20),
      reference_only: true,
      ...(run?.dimension_scores ? { dimension_scores: run.dimension_scores } : {}),
    },
    gate_passed: gatePassed,
    deliverable,
    open_blockers: openBlockers,
    published,
    release_id: releaseId,
    live_check: liveSummary
      ? {
          checked_at: liveSummary.checked_at,
          release: liveSummary.release,
          ok: liveSummary.ok,
          failures: liveSummary.failures,
          inquiry: liveSummary.inquiry,
          mail: liveSummary.mail,
          ...(liveSummary.probe_id ? { probe_id: liveSummary.probe_id } : {}),
          rollback: liveSummary.rollback,
          summary: liveSummary.summary,
        }
      : null,
    rolled_back: rolledBack,
    notes: notes.map((item) => item.slice(0, 400)),
  });
}

/** 校验并原子落盘 builds/<runId>/delivery-report.json，返回完整落盘路径。 */
export function writeDeliveryReportArtifact(buildDir: string, report: DeliveryReport): string {
  const validated = DeliveryReportSchema.parse(report);
  const file = join(buildDir, DELIVERY_REPORT_ARTIFACT_FILE);
  writeJson(file, validated);
  return file;
}

/** 在站点写锁内执行原子发布与发布后线上自检，支持注入自定义 transport 模拟 500 与默认自动回滚。 */
async function executeAtomicPublishWithGuard(params: {
  root: string;
  slug: string;
  runId: string;
  actor: string;
  liveTransport?: LiveTransport;
}): Promise<PublishAndGuardResult> {
  const { root, slug, runId, actor, liveTransport } = params;
  const paths = resolveTenantWorkspacePaths(root, slug);
  const previousBeforePublish = deployment(paths)?.active?.id ?? null;

  try {
    let liveReport: LiveReport | null = null;
    if (liveTransport) {
      liveReport = await withSiteJobLock(slug, "build", actor, async () => {
        requireTaskAdmin(actor);
        const files = buildFiles(root, slug, runId);
        const verified = verifyCandidate(slug, runId);
        if (catalogOutdated(slug)) {
          throw new AdminHttpError(409, "商品复核记录已失效，请重新签署并建站");
        }
        if (!verified.quality.deliverable) {
          throw new AdminHttpError(409, "候选未通过全部门禁，不能发布");
        }
        assertLiveConfiguration(slug, files.candidate.siteDir);
        const previous = deployment(files.source)?.active?.id ?? null;
        promoteVersion(files.source, files.candidate.siteDir, runId, actor);
        return (await guardLiveRelease(root, slug, runId, previous, liveTransport)) ?? null;
      });
    } else {
      await decideVersion(slug, actor, { action: "publish", run_id: runId });
      liveReport = readLiveReportForRelease(paths.artifactsDir, runId);
    }

    const activeId = deployment(paths)?.active?.id ?? null;
    return {
      published: activeId === runId,
      releaseId: activeId,
      liveReport,
      rolledBack: liveReport?.rollback === "restored",
    };
  } catch (error) {
    const liveReport = readLiveReportForRelease(paths.artifactsDir, runId);
    const activeId = deployment(paths)?.active?.id ?? null;
    const rolledBack =
      liveReport?.rollback === "restored" ||
      (Boolean(previousBeforePublish) && activeId === previousBeforePublish && activeId !== runId);
    return {
      published: false,
      releaseId: activeId,
      liveReport,
      rolledBack,
      errorMessage: error instanceof Error ? error.message : "发布或发布后线上检查失败",
    };
  }
}

/**
 * 执行完整的一键交付流水线：
 * 就绪度预检 -> 完整建站 -> 清单与候选复验 -> 门禁与参考评分分离判定 -> 可选原子发布与发布后自检（失败默认自动回滚） -> 落盘 delivery-report.json。
 */
export async function executeDeliverableCliFlow(
  options: DeliverableCliFlowOptions
): Promise<DeliverableCliFlowResult> {
  const actor = options.actor || "admin";
  const log = options.hooks?.log ?? ((line: string) => console.log(line));
  const notes: string[] = [];

  if (
    options.publish &&
    (!options.requireDeliverable ||
      options.noWait ||
      options.checkReadiness ||
      options.inspectRunId ||
      options.rescoreRunId)
  ) {
    throw new AdminHttpError(
      400,
      "发布需显式传入 --publish --require-deliverable，且不可与只读、重评分或异步返回选项混用"
    );
  }
  if (
    !options.slug ||
    (options.noWait && options.requireDeliverable) ||
    [options.taskId, options.verifyRunId, options.inspectRunId, options.rescoreRunId, options.parentRunId].filter(
      Boolean
    ).length > 1
  ) {
    throw new AdminHttpError(
      400,
      "用法 pnpm site:build <slug> [--task id | --verify id | --inspect id | --rescore id | --parent id --from role]"
    );
  }

  const previousRootEnv = process.env.SITEFORGE_ROOT;
  const shouldOverrideRoot = Boolean(options.workspaceRoot && options.workspaceRoot !== previousRootEnv);
  if (shouldOverrideRoot && options.workspaceRoot) {
    process.env.SITEFORGE_ROOT = options.workspaceRoot;
  }

  try {
    requireTaskAdmin(actor);
    if (options.taskId) {
      if (!SITE_SLUG_PATTERN.test(options.slug)) {
        throw new AdminHttpError(400, `站点标识 "${options.slug}" 格式不正确`);
      }
    } else {
      assertSiteSlug(options.slug);
    }

    const root = options.workspaceRoot ?? resolveWorkspaceRoot();
    const runAssessReadiness = options.hooks?.assessReadiness ?? assessSiteReadiness;

    // 1. 仅执行建站前就绪度检查（--check-readiness）
    if (options.checkReadiness) {
      const readiness = runAssessReadiness(options.slug);
      log(
        JSON.stringify(
          {
            slug: readiness.slug,
            status: readiness.status,
            can_build_release: readiness.can_build_release,
            product_tiers: readiness.product_tiers,
            summary: readiness.summary,
            downgrades: readiness.downgrades,
            blockers: readiness.gaps
              .filter((g) => g.severity === "blocker")
              .map((g) => ({ code: g.code, item: g.item })),
            supplement_items: readiness.supplement_items,
          },
          null,
          2
        )
      );
      const ok = readiness.status !== "not-ready";
      return {
        ok,
        exitCode: ok ? 0 : 2,
        readiness,
        supplementItems: readiness.supplement_items,
        gatePassed: ok,
        deliverable: false,
        published: false,
        rolledBack: false,
        notes,
      };
    }

    let readiness: BuildReadiness | undefined;
    let runId = options.verifyRunId || options.inspectRunId || options.rescoreRunId;

    if (options.verifyRunId) {
      if (options.hooks?.verifyCandidateInBrowser) {
        await options.hooks.verifyCandidateInBrowser(options.slug, options.verifyRunId, actor);
        if (options.hooks.verifyCandidateStatic) {
          await options.hooks.verifyCandidateStatic(options.slug, options.verifyRunId, actor);
        } else {
          await withSiteJobLock(options.slug, "build", actor, async () => {
            requireTaskAdmin(actor);
            verifyCandidate(options.slug, options.verifyRunId!);
          });
        }
      } else {
        await decideVersion(options.slug, actor, { action: "verify", run_id: options.verifyRunId });
      }
    }

    if (options.rescoreRunId) {
      const target = options.rescoreRunId;
      if (options.hooks?.verifyCandidateStatic) {
        await options.hooks.verifyCandidateStatic(options.slug, target, actor);
      } else {
        await withSiteJobLock(options.slug, "build", actor, async () => {
          requireTaskAdmin(actor);
          verifyCandidate(options.slug, target);
        });
      }
    }

    // 2. 新建或跟踪建站任务（执行前先跑就绪度预检，not-ready 立即以退出码 1 阻断并列出补料清单）
    if (!runId) {
      if (!options.taskId) {
        readiness = runAssessReadiness(options.slug);
        log(`就绪度预检 ${readiness.status} ${readiness.summary}`);
        if (options.requireDeliverable && readiness.status === "not-ready") {
          const blockers = readiness.gaps.filter((g) => g.severity === "blocker");
          log(
            JSON.stringify(
              {
                readiness: readiness.status,
                summary: readiness.summary,
                blockers,
                supplement_items: readiness.supplement_items,
              },
              null,
              2
            )
          );
          return {
            ok: false,
            exitCode: 1,
            readiness,
            supplementItems: readiness.supplement_items,
            gatePassed: false,
            deliverable: false,
            published: false,
            rolledBack: false,
            notes: [`建站就绪度未通过（not-ready）：${readiness.summary}`],
          };
        }
      }

      const input = BuildSubmitSchema.safeParse({
        parent: options.parentRunId,
        from: options.fromRole,
      });
      if (!input.success) {
        throw new AdminHttpError(400, "重跑必须同时指定正确的父版本与角色");
      }

      const useDirectBuild =
        !options.taskId &&
        (Boolean(options.hooks?.runDirectBuild) ||
          Boolean(options.directBuild) ||
          !process.env.SITEFORGE_REDIS_URL);

      if (useDirectBuild) {
        const directRunner = options.hooks?.runDirectBuild ?? rebuildSiteFromProfile;
        const builtRun = await directRunner(options.slug, actor);
        runId = builtRun.run_id;
        log(`建站任务 ${options.slug} ${runId}（进程内直连）`);
      } else {
        if (!options.taskId && !(await queueStatus())) {
          throw new AdminHttpError(503, "未收到建站执行器心跳，请检查 worker");
        }
        const task = options.taskId
          ? await readBuildTask(options.slug, options.taskId)
          : await enqueueBuild(options.slug, actor, input.data);
        runId = task.id;
        log(`建站任务 ${options.slug} ${runId}`);
        if (options.noWait) {
          return {
            ok: true,
            exitCode: 0,
            runId,
            readiness,
            gatePassed: false,
            deliverable: false,
            published: false,
            rolledBack: false,
            notes,
          };
        }
        let last = "";
        const deadline = Date.now() + 25 * 60_000;
        while (true) {
          const current = await readBuildTask(options.slug, runId);
          if (current.stage !== last) {
            log(`${current.state} ${current.build?.progress}/${BuildRoleIdEnum.options.length} ${current.stage}`);
          }
          last = current.stage;
          if (current.state === "complete") {
            log(`尝试次数 ${current.attempts} 计量单元 ${current.units}`);
            break;
          }
          if (["failed", "cancelled", "stale", "paused"].includes(current.state) || Date.now() >= deadline) {
            throw new AdminHttpError(409, current.error || "任务尚未完成，请通过任务中心查看本次记录");
          }
          await delay(1000);
        }
      }
    }

    if (!runId) {
      throw new AdminHttpError(409, "未获取到有效的建站运行编号");
    }

    // 3. 页面清单与候选/生产构建浏览器复验
    let browserSkipped = false;
    const shouldVerify =
      (options.autoVerify || (options.requireDeliverable && !options.inspectRunId && !options.rescoreRunId)) &&
      !options.verifyRunId;

    if (shouldVerify) {
      if (options.hooks?.verifyCandidateInBrowser) {
        await options.hooks.verifyCandidateInBrowser(options.slug, runId, actor);
        if (options.hooks.verifyCandidateStatic) {
          await options.hooks.verifyCandidateStatic(options.slug, runId, actor);
        } else {
          await withSiteJobLock(options.slug, "build", actor, async () => {
            requireTaskAdmin(actor);
            verifyCandidate(options.slug, runId);
          });
        }
      } else if (options.skipBrowserLaunch) {
        browserSkipped = true;
        notes.push("已按选项跳过浏览器实测，仅执行静态门禁与页面清单复验");
        if (options.hooks?.verifyCandidateStatic) {
          await options.hooks.verifyCandidateStatic(options.slug, runId, actor);
        } else {
          await withSiteJobLock(options.slug, "build", actor, async () => {
            requireTaskAdmin(actor);
            verifyCandidate(options.slug, runId);
          });
        }
      } else if (options.autoVerify) {
        await decideVersion(options.slug, actor, { action: "verify", run_id: runId });
      } else {
        const port = process.env.SITEFORGE_VERIFY_PORT || process.env.PORT || "3111";
        if (await isVerifyServerReachable(port)) {
          await decideVersion(options.slug, actor, { action: "verify", run_id: runId });
        } else {
          browserSkipped = true;
          notes.push(`未检测到本机候选预览/生产服务端口（${port}），已执行静态门禁与页面清单复验`);
          if (options.hooks?.verifyCandidateStatic) {
            await options.hooks.verifyCandidateStatic(options.slug, runId, actor);
          } else {
            await withSiteJobLock(options.slug, "build", actor, async () => {
              requireTaskAdmin(actor);
              verifyCandidate(options.slug, runId);
            });
          }
        }
      }
    } else if (options.requireDeliverable && !options.verifyRunId && !options.rescoreRunId) {
      if (options.hooks?.verifyCandidateStatic) {
        await options.hooks.verifyCandidateStatic(options.slug, runId, actor);
      } else {
        await withSiteJobLock(options.slug, "build", actor, async () => {
          requireTaskAdmin(actor);
          verifyCandidate(options.slug, runId);
        });
      }
    }

    // 4. 汇总运行状态、阶段产物与分离的门禁/评分结论
    const inspection = inspectBuild(options.slug, runId, true);
    const { run, status } = inspection;
    const files = buildFiles(root, options.slug, runId);

    if (!readiness) {
      const storedReadiness = BuildReadinessSchema.safeParse(readJsonSafe(files.readiness));
      readiness = storedReadiness.success ? storedReadiness.data : runAssessReadiness(options.slug);
    }

    const parsedManifest = ManifestReportSchema.safeParse(readJsonSafe(files.manifestReport));
    const manifestReport = parsedManifest.success ? parsedManifest.data : null;

    const parsedVisual = VisualReviewReportSchema.safeParse(readJsonSafe(files.visualReview));
    const visualReviewReport = parsedVisual.success ? parsedVisual.data : null;

    const gatePassed =
      typeof run?.gate_passed === "boolean"
        ? run.gate_passed
        : (run?.open_findings ?? []).every(
            (item) =>
              (item.severity !== "blocker" && item.status !== "blocked") ||
              item.resolution === "closed"
          );
    const ready = Boolean(status.verified && !status.stale && run?.quality.deliverable && gatePassed);

    // 5. 可选原子发布 + 发布后线上自检（失败时默认自动回滚至上一版本）
    let published = false;
    let rolledBack = false;
    let releaseId: string | null = deployment(files.source)?.active?.id ?? null;
    let liveReport: LiveReport | null = null;
    let publishError: string | undefined;

    if (options.publish) {
      if (!ready) {
        publishError = "候选未通过全部交付门禁与浏览器实测，已阻止发布";
        notes.push(publishError);
      } else {
        const publishResult = options.hooks?.publishRelease
          ? await options.hooks.publishRelease(options.slug, runId, actor, options.hooks.liveTransport)
          : await executeAtomicPublishWithGuard({
              root,
              slug: options.slug,
              runId,
              actor,
              liveTransport: options.hooks?.liveTransport,
            });
        published = publishResult.published;
        rolledBack = publishResult.rolledBack;
        releaseId = publishResult.releaseId;
        liveReport = publishResult.liveReport;
        if (publishResult.errorMessage) {
          publishError = publishResult.errorMessage;
          notes.push(publishResult.errorMessage);
        }
      }
    }

    // 6. 落盘 builds/<runId>/delivery-report.json（不进入 candidateRevision，不影响已封存候选哈希）
    const deliveryReport = buildDeliveryReport({
      slug: options.slug,
      runId,
      readiness,
      manifestReport,
      visualReviewReport,
      inspection,
      published,
      releaseId,
      liveReport,
      rolledBack,
      notes,
    });
    const deliveryReportPath = existsSync(files.dir)
      ? writeDeliveryReportArtifact(files.dir, deliveryReport)
      : undefined;

    const liveCheck = liveReport ? formatLiveCheckSummary(liveReport) : null;

    log(
      JSON.stringify({
        ...status,
        gate_passed: deliveryReport.gate_passed,
        reference_score: deliveryReport.score.total_score,
        deliverable: deliveryReport.deliverable,
        delivery_report: deliveryReportPath,
        engines: run?.engines?.map((item) => `${item.stage}/${item.engine}`),
        roles: run?.steps.map((step) => [step.code, step.status, step.contract, step.quality_status, step.duration_ms]),
        rework: run?.rework.map((round) => round.outcome),
        approve: published,
        rolled_back: rolledBack,
        ...(liveCheck ? { live_check: liveCheck.summary } : {}),
      })
    );

    let ok: boolean;
    let exitCode: number;
    if (options.publish) {
      ok = published && !rolledBack && !publishError;
      exitCode = ok ? 0 : 1;
    } else if (options.requireDeliverable) {
      if (browserSkipped) {
        ok = deliveryReport.gate_passed && !status.stale;
        exitCode = ok ? 0 : 2;
      } else {
        ok = deliveryReport.deliverable;
        exitCode = ok ? 0 : 2;
      }
    } else {
      ok = true;
      exitCode = 0;
    }

    return {
      ok,
      exitCode,
      runId,
      readiness,
      supplementItems: readiness.supplement_items,
      run,
      status,
      deliveryReport,
      deliveryReportPath,
      gatePassed: deliveryReport.gate_passed,
      deliverable: deliveryReport.deliverable,
      published,
      rolledBack,
      liveCheck,
      publishError,
      notes,
    };
  } finally {
    if (shouldOverrideRoot) {
      if (previousRootEnv === undefined) {
        delete process.env.SITEFORGE_ROOT;
      } else {
        process.env.SITEFORGE_ROOT = previousRootEnv;
      }
    }
  }
}

/** 仅当作为 CLI 脚本直接启动时自动执行 main()，在模块导入时不产生副作用（兼容 Vitest 子进程调用 CLI）。 */
function isDirectCliInvocation(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const resolvedEntry = resolve(entry);
    const resolvedSelf = resolve(fileURLToPath(import.meta.url));
    return process.platform === "win32"
      ? resolvedEntry.toLowerCase() === resolvedSelf.toLowerCase()
      : resolvedEntry === resolvedSelf;
  } catch {
    return false;
  }
}

/** CLI 入口：解析参数并执行完整交付流水线，确保退出前关闭任务存储连接。 */
async function main() {
  const options = parseSiteBuildArgs(process.argv.slice(2));
  const result = await executeDeliverableCliFlow(options);
  if (result.publishError) {
    console.error(result.publishError);
  }
  if (result.exitCode !== 0) {
    process.exitCode = result.exitCode;
  }
}

if (isDirectCliInvocation()) {
  main()
    .catch((error) => {
      console.error(
        error instanceof AdminHttpError
          ? error.message
          : "建站命令未完成，请检查配置、任务记录及执行器状态"
      );
      process.exitCode = 1;
    })
    .finally(closeStore);
}
