/** @file 复用 KnowFrame 的 BullMQ 去重、指数退避和保留策略。数据库为任务状态来源。 */
import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { randomUUID } from "node:crypto";
import type { ReviewRequest, ReviewRun, ReviewWorkspace, TaskItem, WorkspaceSnapshot } from "@siteforge/contracts";
import { AdminHttpError, requireTaskAdmin } from "./admin-auth";
import { reviewerVersion, requestAdvice } from "./automation-review";
import { inspectWorkspace } from "./workspace";
import { AgentError } from "@siteforge/adapters/src/agent";
import { ReviewError } from "@siteforge/adapters/src/rakazo";
import { chargeTask, claimTask, createTask, dbReady, pendingTasks, updateTask } from "./task-store";

const day = 86_400;
const options = {
  attempts: 3, backoff: { type: "exponential", delay: 5000 },
  removeOnComplete: { age: 7 * day, count: 1000 }, removeOnFail: { age: 30 * day },
};
type JobData = { tenant: string; id: string };

/** 测试环境使用独立队列名，生产使用固定队列便于跨进程恢复。 */
function queueName() {
  const name = process.env.SITEFORGE_QUEUE_NAME || "siteforge-reviews-v1";
  if (!/^[A-Za-z0-9-]{1,100}$/.test(name)) throw new AdminHttpError(503, "队列名无效");
  return name;
}

/** 非阻塞命令快速失败，Worker 阻塞连接允许 Redis 恢复后重新连接。 */
function connection(worker = false): ConnectionOptions {
  const url = URL.parse(process.env.SITEFORGE_REDIS_URL || "");
  if (!url || !["redis:", "rediss:"].includes(url.protocol) || !/^\/?\d*$/.test(url.pathname)) {
    throw new AdminHttpError(503, "请配置 SiteForge Redis 队列");
  }
  return {
    host: url.hostname, port: Number(url.port || 6379), db: Number(url.pathname.slice(1) || 0),
    username: decodeURIComponent(url.username) || undefined, password: decodeURIComponent(url.password) || undefined,
    maxRetriesPerRequest: worker ? null : 1, connectTimeout: 3000,
    ...(worker ? {} : { commandTimeout: 5000 }),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
}

/** 仅确认工作进程最近是否成功完成数据库补投扫描。 */
export async function queueStatus() {
  const name = queueName();
  const queue = new Queue(name, { connection: connection(), skipWaitingForReady: true });
  queue.on("error", () => undefined);
  try {
    // 本地 Redis 断连时也要在探测时限内返回。
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        queue.client.then(async client => Boolean(await client.get(name + ":worker-ready"))),
        new Promise<boolean>((_, reject) => { timer = setTimeout(() => reject(new Error("队列连接超时")), 5000); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  } finally {
    await queue.disconnect();
  }
}

/** 先持久化再由执行器投递，避免数据库提交和入队之间的中断造成任务丢失。 */
export async function enqueueReview(
  tenant: string, input: ReviewRequest, actor: string,
): Promise<ReviewWorkspace> {
  connection();
  const snapshot = await inspectWorkspace(tenant);
  if (snapshot.revision !== input.revision) throw new AdminHttpError(409, "资料已变化，请刷新后复核");
  if (input.mode !== "bot" && snapshot.automation.mastra !== "configured") throw new AdminHttpError(503, "Mastra 未配置");
  if (input.mode !== "mastra" && snapshot.automation.bot !== "configured") throw new AdminHttpError(503, "Rakazo 未配置");
  requireTaskAdmin(actor);
  const version = reviewerVersion(input.mode);
  const now = new Date().toISOString();
  const run: ReviewRun = {
    area: input.area, mode: input.mode, revision: input.revision, id: randomUUID(),
    tenant_id: tenant, reviewer_version: version, state: "queued", started_at: now, updated_at: now,
    evidence: snapshot.checks.filter(check => input.area === "all" || check.area === input.area),
  };
  const task = await createTask({
    tenant, actor, kind: "review", revision: input.revision, key: [version, input.area, input.mode].join("/"), run,
  });
  return { snapshot, latest: task.run ?? null };
}

/** 仅对明确的临时上游失败自动重试。调用结果不确定、权限和格式错误需要人工复查。 */
function retryable(error: unknown) {
  return (error instanceof AgentError || error instanceof ReviewError) &&
    /HTTP (?:429|502|503|504)|无法连接 Rakazo/.test(error.message);
}

/** 发送前和展示前都检查站点版本、执行权限和服务配置。 */
async function currentEvidence(run: ReviewRun, actor: string): Promise<WorkspaceSnapshot | null> {
  requireTaskAdmin(actor);
  const snapshot = await inspectWorkspace(run.tenant_id);
  return snapshot.revision === run.revision && run.reviewer_version === reviewerVersion(run.mode) ? snapshot : null;
}

/** 使用尝试号阻止过期进程提交结果，在每个外部阶段前记账并保留已验证的前一步。 */
async function executeJob(data: JobData) {
  const { tenant, id } = data;
  const task = await claimTask(tenant, id);
  if (!task) return;
  const run = task.run;
  const attempt = task.attempts;
  const controller = new AbortController();
  const stop = AbortSignal.any([controller.signal, AbortSignal.timeout(20 * 60_000)]);
  const heartbeat = setInterval(() => {
    void updateTask(tenant, id, attempt, {}).then(valid => { if (!valid) controller.abort(); })
      .catch(() => controller.abort());
  }, 3000);
  const stale = () => updateTask(tenant, id, attempt, {
    state: "stale", stage: "资料或复核配置已变化", error: "请按最新资料重新复核",
  });
  try {
    if (task.build) {
      const { executeBuildTask } = await import("./build-tasks");
      await executeBuildTask(task, stop);
      return;
    }
    if (!run) throw new AdminHttpError(400, "复核任务缺少参数");
    for (const stage of ["mastra", "bot"] as const) {
      if (stage === "mastra" ? run.mode === "bot" || run.plan : run.mode === "mastra" || run.review) continue;
      const snapshot = await currentEvidence(run, task.actor);
      if (!snapshot) { await stale(); return; }
      const checks = snapshot.checks.filter(item => run.area === "all" || run.area === item.area);
      if (!checks.length) throw new AdminHttpError(400, "当前范围无可用证据");
      run.state = stage === "mastra" ? "planning" : "reviewing";
      const label = stage === "mastra" ? "AI 分析" : "Rakazo 复核";
      if (!await updateTask(tenant, id, attempt, { stage: label, run })) return;
      stop.throwIfAborted();
      await chargeTask(tenant, id, attempt, stage);
      const result = await requestAdvice(stage, checks, stop, run.plan);
      if (!await currentEvidence(run, task.actor)) { await stale(); return; }
      if (stage === "mastra") run.plan = result;
      else run.review = result;
      if (!await updateTask(tenant, id, attempt, { stage: label + "已校验", run })) return;
    }
    stop.throwIfAborted();
    if (!await currentEvidence(run, task.actor)) { await stale(); return; }
    await updateTask(tenant, id, attempt, { state: "complete", stage: "复核完成，待人工核对", run });
  } catch (error) {
    const transient = retryable(error) || (task.build && error instanceof AdminHttpError &&
      (error.status === 503 || (error.status === 409 && error.message.includes("正在执行"))));
    const retry = attempt - (task.build?.pauses ?? 0) < options.attempts && transient && !stop.aborted;
    const reason = stop.aborted ? "任务中断或超时" : error instanceof AdminHttpError ||
      error instanceof AgentError || error instanceof ReviewError ? error.message : "任务处理失败，请核对服务状态";
    const staleInput = task.build && error instanceof AdminHttpError && error.status === 409 && /变更|已变化/.test(error.message);
    const persisted = await updateTask(tenant, id, attempt, {
      state: retry ? "queued" : staleInput ? "stale" : "failed", stage: retry ? "临时失败，等待重试" : task.build ? "建站终止" : "复核终止", error: reason,
    });
    if (persisted && retry) throw new Error("临时服务异常，等待重试");
  } finally {
    clearInterval(heartbeat);
  }
}

/** 仅把租户和任务号写入 Redis，已完成的 Redis 记录不得阻止 PostgreSQL 恢复中断任务。 */
async function deliver(queue: Queue<JobData>, task: TaskItem) {
  const prior = await queue.getJob(task.id);
  if (prior) {
    const state = await prior.getState();
    if (state !== "failed" && state !== "completed") return;
    await prior.remove();
  }
  await queue.add(task.kind, { tenant: task.tenant, id: task.id }, { jobId: task.id });
}

/** 启动独立 Worker，周期扫描数据库中未投递的任务，进程关闭时等待在途任务。 */
export async function startReviewWorker() {
  await dbReady();
  const name = queueName();
  const queue = new Queue<JobData>(name, { connection: connection(), defaultJobOptions: options });
  const worker = new Worker<JobData>(name, job => executeJob(job.data), { connection: connection(true), concurrency: 3 });
  const warn = () => console.error("任务队列暂不可用，等待重新连接");
  queue.on("error", warn);
  worker.on("error", warn);
  let inFlight: Promise<void> | undefined;
  /** 无重叠地补投未执行的持久任务。 */
  const scan = async () => {
    const pending = await pendingTasks();
    for (const task of pending) await deliver(queue, task);
    await (await queue.client).set(name + ":worker-ready", "1", { EX: 15 });
  };
  const tick = () => {
    inFlight ??= scan().catch(warn).finally(() => { inFlight = undefined; });
    return inFlight;
  };
  await tick();
  const timer = setInterval(tick, 2000);
  return async () => {
    clearInterval(timer);
    await inFlight;
    await worker.close();
    await queue.close();
  };
}
