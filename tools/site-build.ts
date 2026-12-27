/** 在已授权的本地管理环境中，复用后台相同的建站任务和验收服务。命令行不提供发布开关。 */
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { BuildRoleIdEnum, BuildSubmitSchema } from "../packages/contracts/src/index";
import { AdminHttpError, requireTaskAdmin } from "../apps/platform/src/lib/admin-auth";
import { enqueueBuild, readBuildTask } from "../apps/platform/src/lib/build-tasks";
import { assessWorkspaceReadiness } from "../apps/platform/src/lib/build-readiness";
import { decideVersion, inspectBuild, verifyCandidate } from "../apps/platform/src/lib/build-versions";
import { queueStatus } from "../apps/platform/src/lib/task-queue";
import { closeStore } from "../apps/platform/src/lib/task-store";
import { SITE_SLUG_PATTERN, assertSiteSlug, withSiteJobLock } from "../apps/platform/src/lib/site-job-lock";

const { positionals: [slug], values } = parseArgs({ allowPositionals: true, options: {
  actor: { type: "string", default: "admin" }, parent: { type: "string" }, from: { type: "string" },
  task: { type: "string" }, verify: { type: "string" }, inspect: { type: "string" },
  rescore: { type: "string" }, "no-wait": { type: "boolean" }, "require-deliverable": { type: "boolean" },
  "check-readiness": { type: "boolean" }, "auto-verify": { type: "boolean" }, publish: { type: "boolean" },
} });

/** 输出运行号、阶段、用量和实际交付结论。日志不包含用户资料与远端凭据。 */
async function main() {
  if (values.publish && (!values["require-deliverable"] || values["no-wait"] || values["check-readiness"] || values.inspect || values.rescore))
    throw new AdminHttpError(400, "发布需显式传入 --publish --require-deliverable，且不可与只读、重评分或异步返回选项混用");
  if (!slug || (values["no-wait"] && values["require-deliverable"]) || [values.task, values.verify, values.inspect, values.rescore, values.parent].filter(Boolean).length > 1)
    throw new AdminHttpError(400, "用法 pnpm site:build <slug> [--task id | --verify id | --inspect id | --rescore id | --parent id --from role]");
  const actor = values.actor;
  requireTaskAdmin(actor);
  // 首次建站完成前还没有站点档案，只读跟踪任务时仅校验标识格式。
  if (values.task) {
    if (!SITE_SLUG_PATTERN.test(slug)) throw new AdminHttpError(400, `站点标识 "${slug}" 格式不正确`);
  } else assertSiteSlug(slug);
  if (values["check-readiness"]) {
    const readiness = assessWorkspaceReadiness(slug);
    console.log(JSON.stringify({
      slug: readiness.slug,
      status: readiness.status,
      can_build_release: readiness.can_build_release,
      product_tiers: readiness.product_tiers,
      summary: readiness.summary,
      downgrades: readiness.downgrades,
      blockers: readiness.gaps.filter((g) => g.severity === "blocker").map((g) => ({ code: g.code, item: g.item })),
    }, null, 2));
    if (readiness.status === "not-ready") process.exitCode = 2;
    return;
  }
  let id = values.verify || values.inspect || values.rescore;
  if (values.verify) await decideVersion(slug, actor, { action: "verify", run_id: values.verify });
  if (values.rescore) {
    const target = values.rescore;
    await withSiteJobLock(slug, "build", actor, async () => verifyCandidate(slug, target));
  }
  if (!id) {
    if (!values.task) {
      const readiness = assessWorkspaceReadiness(slug);
      console.log("就绪度预检", readiness.status, readiness.summary);
      if (values["require-deliverable"] && readiness.status === "not-ready") {
        console.log(JSON.stringify({ readiness: readiness.status, blockers: readiness.gaps.filter((g) => g.severity === "blocker") }));
        process.exitCode = 2;
        return;
      }
    }
    const input = BuildSubmitSchema.safeParse({ parent: values.parent, from: values.from });
    if (!input.success) throw new AdminHttpError(400, "重跑必须同时指定正确的父版本与角色");
    if (!values.task && !await queueStatus()) throw new AdminHttpError(503, "未收到建站执行器心跳，请检查 worker");
    const task = values.task ? await readBuildTask(slug, values.task) : await enqueueBuild(slug, actor, input.data);
    id = task.id;
    console.log("建站任务", slug, id);
    if (values["no-wait"]) return;
    let last = "";
    const deadline = Date.now() + 25 * 60_000;
    while (true) {
      const current = await readBuildTask(slug, id);
      if (current.stage !== last) console.log(current.state, current.build?.progress + "/" + BuildRoleIdEnum.options.length, current.stage);
      last = current.stage;
      if (current.state === "complete") {
        console.log("尝试次数", current.attempts, "计量单元", current.units);
        break;
      }
      if (["failed", "cancelled", "stale", "paused"].includes(current.state) || Date.now() >= deadline)
        throw new AdminHttpError(409, current.error || "任务尚未完成，请通过任务中心查看本次记录");
      await delay(1000);
    }
  }
  if ((values["auto-verify"] || (values["require-deliverable"] && !values.inspect && !values.rescore)) && !values.verify && id) {
    await decideVersion(slug, actor, { action: "verify", run_id: id });
  } else if (values["require-deliverable"] && !values.verify && !values.rescore) {
    const target = id;
    await withSiteJobLock(slug, "build", actor, async () => {
      requireTaskAdmin(actor);
      verifyCandidate(slug, target);
    });
  }
  const { run, status } = inspectBuild(slug, id, true);
  const ready = status.verified && !status.stale && !!run?.quality.deliverable;
  if (values.publish && ready) {
    requireTaskAdmin(actor);
    await decideVersion(slug, actor, { action: "publish", run_id: id });
  }
  console.log(JSON.stringify({ ...status, engines: run?.engines?.map(item => item.stage + "/" + item.engine),
    roles: run?.steps.map(step => [step.code, step.status, step.contract, step.quality_status, step.duration_ms]),
    rework: run?.rework.map(round => round.outcome), approve: Boolean(values.publish && ready) }));
  if (values["require-deliverable"] && !ready) process.exitCode = 2;
}

main().catch(error => {
  console.error(error instanceof AdminHttpError ? error.message : "建站命令未完成，请检查配置、任务记录及执行器状态");
  process.exitCode = 1;
}).finally(closeStore);
