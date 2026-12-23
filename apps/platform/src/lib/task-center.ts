/** @file 后台任务列表、服务探测、限额与受控重试。 */
import type { ServiceProbe, TaskAction, TaskCenter, TaskItem } from "@siteforge/contracts";
import { AdminHttpError } from "./admin-auth";
import { loadCompiledTenantSite } from "./tenant-store";
import { enqueueReview, queueStatus } from "./task-queue";
import { reviewerVersion } from "./automation-review";
import { probeServices } from "./service-probes";
import {
  cancelTask, switchBuildTask, getTask, getUsage, lastProbes, listConfigEvents, listTasks, saveProbes, setUsage,
} from "./task-store";

/** 保留平台级采集账本，禁止租户通过自造 slug 查询未授权任务。 */
export async function checkTaskScope(slug: string, admin: boolean) {
  if (slug === "@platform" && admin) return;
  if (!/^[a-z0-9-]+$/.test(slug)) throw new AdminHttpError(400, "站点标识无效");
  const site = await loadCompiledTenantSite(slug);
  if (admin && !site && process.env.SITEFORGE_DATABASE_URL &&
      (await listTasks(slug, 20)).some(task => task.build?.mode === "create")) return;
  if (!site || site.tenantId !== slug) throw new AdminHttpError(404, "未找到对应站点");
}

/** 租户可查本站历史，不披露平台人员账号或上游运行号。 */
function forMember(task: TaskItem): TaskItem {
  const actor = (name: string) => name === "worker" || name === "system" ? "系统" : "管理员";
  const item = { ...task, actor: actor(task.actor), provider_id: undefined,
    events: task.events.map(e => ({ ...e, actor: actor(e.actor) })) };
  if (item.run?.plan) item.run.plan.runId = "已隐藏";
  if (item.run?.review) item.run.review.runId = "已隐藏";
  return item;
}

/** 区分未配置、执行器离线和服务探测未完成。 */
export async function readTaskCenter(slug: string, admin: boolean): Promise<TaskCenter> {
  if (!process.env.SITEFORGE_DATABASE_URL) {
    return { enabled: false, tasks: [], usage: null, services: [], config_events: [] };
  }
  const [tasks, usage, services, config_events] = await Promise.all([
    listTasks(slug), getUsage(slug), admin ? lastProbes() : [], admin ? listConfigEvents(slug) : [],
  ]);
  return { enabled: true, tasks: admin ? tasks : tasks.map(forMember), usage, services, config_events };
}

/** 只读连通性检查与业务任务分离。 */
export async function probeTaskSystem(actor: string, slug: string) {
  const history = await listTasks(slug);
  const verified = history.find(t => t.state === "complete" && t.run?.review &&
    t.run.reviewer_version === reviewerVersion(t.run.mode));
  const [external, ready] = await Promise.all([
    probeServices(verified?.run?.review?.runId), queueStatus().catch(() => null),
  ]);
  const checked_at = new Date().toISOString();
  const checks: ServiceProbe[] = [
    { name: "PostgreSQL", status: "ok", detail: "任务库可读写", checked_at },
    { name: "Redis / BullMQ", status: ready ? "ok" : "error", checked_at,
      detail: ready ? "队列可用，执行器心跳正常" : ready === false ? "队列可用，未收到执行器心跳" : "队列连接失败" },
    ...external,
  ];
  await saveProbes(actor, checks);
}

/** 重试从原任务读取范围和模式，不能通过二次提交换站点或绕过过期校验。 */
export async function changeTask(slug: string, actor: string, input: TaskAction) {
  if (!process.env.SITEFORGE_DATABASE_URL) throw new AdminHttpError(503, "请先启用任务中心");
  switch (input.action) {
    case "probe": return probeTaskSystem(actor, slug);
    case "configure": return setUsage(slug, actor, input.limit, input.prices);
    case "pause":
    case "resume": return switchBuildTask(slug, input.id, actor, input.action);
    case "cancel": return cancelTask(slug, input.id, actor);
    case "retry": {
      const task = await getTask(slug, input.id);
      if (!task) throw new AdminHttpError(404, "未找到任务");
      if (task.build) return (await import("./build-tasks")).retryBuild(task, actor);
      if (!task.run || task.kind !== "review" || !["failed", "cancelled"].includes(task.state)) {
        throw new AdminHttpError(409, "只能重试失败或已取消的复核");
      }
      const { area, mode, revision, reviewer_version } = task.run;
      if (reviewer_version !== reviewerVersion(mode)) throw new AdminHttpError(409, "复核配置已变化，请发起新任务");
      return enqueueReview(slug, { area, mode, revision }, actor);
    }
  }
}
