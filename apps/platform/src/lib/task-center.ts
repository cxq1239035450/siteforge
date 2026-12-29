/** @file 后台任务列表、服务探测、限额与受控重试。 */
import type {
  ServiceProbe,
  TaskAction,
  TaskCenter,
  TaskItem,
  TaskUsage,
  TaskUsageSummary,
} from "@siteforge/contracts";
import { AdminHttpError } from "./admin-auth";
import { loadCompiledTenantSite } from "./tenant-store";
import { enqueueReview, queueStatus } from "./task-queue";
import { reviewerVersion } from "./automation-review";
import { probeServices } from "./service-probes";
import {
  cancelTask, switchBuildTask, getTask, getUsage, lastProbes, listConfigEvents, listTasks, saveProbes, setUsage,
} from "./task-store";

let inMemoryProbes: ServiceProbe[] = [];

/** 保留平台级采集账本，禁止租户通过自造 slug 查询未授权任务。 */
export async function checkTaskScope(slug: string, admin: boolean) {
  if (slug === "@platform" && admin) return;
  if (!/^[a-z0-9-]+$/.test(slug)) throw new AdminHttpError(400, "站点标识无效");
  const site = await loadCompiledTenantSite(slug);
  if (admin && !site && process.env.SITEFORGE_DATABASE_URL?.trim()) {
    const recent = await listTasks(slug, 20).catch(() => [] as TaskItem[]);
    if (recent.some(task => task.build?.mode === "create" || task.build?.mode === "forge")) return;
  }
  if (!site || site.tenantId !== slug) throw new AdminHttpError(404, "未找到对应站点");
}

/** 租户可查本站历史，不披露平台人员账号或上游运行号。 */
function forMember(task: TaskItem): TaskItem {
  const actor = (name: string) =>
    name === "worker" || name === "system" || name.startsWith("system:") ? "系统" : "管理员";
  const item = { ...task, actor: actor(task.actor), provider_id: undefined,
    events: task.events.map(e => ({ ...e, actor: actor(e.actor) })) };
  if (item.run?.plan) item.run.plan.runId = "已隐藏";
  if (item.run?.review) item.run.review.runId = "已隐藏";
  return item;
}

/** 非管理员仅可查看用量计数与预估费用，严禁下发内部单价配置。 */
function redactUsageForRole(usage: TaskUsage, admin: boolean): TaskUsageSummary {
  if (admin) return usage;
  return {
    limit: usage.limit,
    used: usage.used,
    cost: usage.cost,
    day: usage.day,
  };
}

/** 若存在排队中的任务但执行器无心跳或队列断开，在响应中给出明确告警提示。 */
async function enrichQueueHealth(
  tasks: TaskItem[],
  services: ServiceProbe[],
  admin: boolean,
): Promise<{ tasks: TaskItem[]; services: ServiceProbe[] }> {
  if (!tasks.some(task => task.state === "queued")) {
    return { tasks, services };
  }
  const ready = await queueStatus().catch(() => null);
  if (ready === true) {
    return { tasks, services };
  }
  const taskWarning = ready === false
    ? admin
      ? "未检测到后台执行器心跳，排队中的任务暂不会自动执行；请启动执行器（worker）或取消该任务。"
      : "后台执行器暂未在线，任务已排队等待；如长时间未开始，请联系管理员检查服务。"
    : admin
      ? "任务队列（Redis）暂未连接，排队中的任务暂无法执行；请检查队列服务或取消该任务。"
      : "后台任务队列暂不可用，任务暂无法自动执行，请联系管理员检查服务。";

  const nextTasks = tasks.map(task =>
    task.state === "queued" && !task.error ? { ...task, error: taskWarning } : task
  );

  if (!admin) {
    return { tasks: nextTasks, services };
  }

  const liveProbe: ServiceProbe = {
    name: "Redis / BullMQ",
    status: "error",
    checked_at: new Date().toISOString(),
    detail: ready === false
      ? "队列可用，但未收到后台执行器心跳，排队中的任务暂无法自动执行。"
      : "队列连接失败，排队中的任务暂无法执行。",
  };
  const nextServices = services.some(item => item.name === liveProbe.name)
    ? services.map(item => (item.name === liveProbe.name ? liveProbe : item))
    : [liveProbe, ...services];
  return { tasks: nextTasks, services: nextServices };
}

/** 区分未配置、数据库离线、执行器离线和服务探测结果，按角色脱敏。 */
export async function readTaskCenter(
  slug: string,
  admin: boolean,
  overrideProbes?: ServiceProbe[],
): Promise<TaskCenter> {
  if (!process.env.SITEFORGE_DATABASE_URL?.trim()) {
    return {
      enabled: false,
      tasks: [],
      usage: null,
      services: admin ? (overrideProbes ?? inMemoryProbes) : [],
      config_events: [],
    };
  }
  try {
    const [tasks, usage, storedServices, config_events] = await Promise.all([
      listTasks(slug),
      getUsage(slug),
      admin ? lastProbes() : Promise.resolve<ServiceProbe[]>([]),
      admin ? listConfigEvents(slug) : Promise.resolve([]),
    ]);
    const visibleTasks = admin ? tasks : tasks.map(forMember);
    const baseServices = admin
      ? (overrideProbes ?? (storedServices.length ? storedServices : inMemoryProbes))
      : [];
    const enriched = await enrichQueueHealth(visibleTasks, baseServices, admin);
    return {
      enabled: true,
      tasks: enriched.tasks,
      usage: redactUsageForRole(usage, admin),
      services: enriched.services,
      config_events,
    };
  } catch {
    const fallbackServices: ServiceProbe[] = admin
      ? (overrideProbes ?? (inMemoryProbes.length
        ? inMemoryProbes
        : [{
            name: "PostgreSQL",
            status: "error",
            detail: "任务数据库连接失败，以下仅展示连通性自检状态。",
            checked_at: new Date().toISOString(),
          }]))
      : [];
    return {
      enabled: false,
      tasks: [],
      usage: null,
      services: fallbackServices,
      config_events: [],
    };
  }
}

/** 只读连通性检查与业务任务分离，无 PostgreSQL 或数据库离线时仍在内存中执行探测。 */
export async function probeTaskSystem(actor: string, slug: string): Promise<ServiceProbe[]> {
  const checked_at = new Date().toISOString();
  const dbConfigured = Boolean(process.env.SITEFORGE_DATABASE_URL?.trim());
  const redisConfigured = Boolean(process.env.SITEFORGE_REDIS_URL?.trim());
  let pgOnline = false;
  let verifiedRunId: string | undefined;
  let pgProbe: ServiceProbe;

  if (!dbConfigured) {
    pgProbe = { name: "PostgreSQL", status: "unchecked", detail: "未配置任务数据库，当前为本地模式。", checked_at };
  } else {
    try {
      const history = await listTasks(slug);
      const verified = history.find(t => t.state === "complete" && t.run?.review &&
        t.run.reviewer_version === reviewerVersion(t.run.mode));
      verifiedRunId = verified?.run?.review?.runId;
      pgOnline = true;
      pgProbe = { name: "PostgreSQL", status: "ok", detail: "任务库可读写", checked_at };
    } catch {
      pgProbe = { name: "PostgreSQL", status: "error", detail: "任务数据库连接失败，请检查数据库服务与配置。", checked_at };
    }
  }

  const [external, ready] = await Promise.all([
    probeServices(verifiedRunId),
    redisConfigured ? queueStatus().catch(() => null) : Promise.resolve<boolean | null | undefined>(undefined),
  ]);
  const redisProbe: ServiceProbe = !redisConfigured
    ? { name: "Redis / BullMQ", status: "unchecked", detail: "未配置 Redis 队列。", checked_at }
    : {
        name: "Redis / BullMQ",
        status: ready ? "ok" : "error",
        checked_at,
        detail: ready ? "队列可用，执行器心跳正常" : ready === false ? "队列可用，未收到执行器心跳" : "队列连接失败",
      };

  const checks: ServiceProbe[] = [pgProbe, redisProbe, ...external];
  inMemoryProbes = checks;
  if (pgOnline) {
    await saveProbes(actor, checks).catch(() => undefined);
  }
  return checks;
}

/** 重试从原任务读取范围和模式，不能通过二次提交换站点或绕过过期校验。 */
export async function changeTask(slug: string, actor: string, input: TaskAction) {
  if (input.action === "probe") return probeTaskSystem(actor, slug);
  if (!process.env.SITEFORGE_DATABASE_URL?.trim()) throw new AdminHttpError(503, "请先启用任务中心");
  switch (input.action) {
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
