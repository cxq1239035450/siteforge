/** @file 复用 KnowFrame 的 BullMQ 去重、指数退避和保留策略。数据库为任务状态来源。 */
import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { randomUUID } from "node:crypto";
import type { ReviewRequest, ReviewRun, ReviewWorkspace, TaskItem, WorkspaceSnapshot } from "@siteforge/contracts";
import { AdminHttpError, requireTaskAdmin } from "./admin-auth";
import { reviewerVersion, requestAdvice } from "./automation-review";
import { inspectWorkspace } from "./workspace";
import { AgentError } from "@siteforge/adapters/src/agent";
import { ReviewError } from "@siteforge/adapters/src/rakazo";
import { chargeTask, claimTask, createTask, dbReady, expireVitalSamples, pendingTasks, updateTask } from "./task-store";

const day = 86_400;
const options = {
  attempts: 3, backoff: { type: "exponential", delay: 5000 },
  removeOnComplete: { age: 7 * day, count: 1000 }, removeOnFail: { age: 30 * day },
};
type JobData = { tenant: string; id: string };

/** 轻量进程内异步任务记录（无 Redis/Postgres 时的受控回退，不存原始密钥或客户正文）。 */
export interface LocalQueueJobRecord {
  id: string;
  tenant: string;
  kind: string;
  state: "queued" | "running" | "completed" | "failed";
  enqueued_at: string;
  started_at?: string;
  finished_at?: string;
  error?: string;
}

/** 队列运行时状态摘要（供后台架构页与健康观测区分分布式 BullMQ 与轻量本地队列）。 */
export interface QueueRuntimeSummary {
  mode: "bullmq-redis" | "local-inprocess";
  redis_configured: boolean;
  database_configured: boolean;
  concurrency: number;
  queued: number;
  running: number;
  completed: number;
  failed: number;
  recent: LocalQueueJobRecord[];
}

interface PendingLocalEntry {
  record: LocalQueueJobRecord;
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

const MAX_LOCAL_HISTORY = 50;

/** 并发受控的进程内 FIFO 异步任务队列，在未配置 Redis/PostgreSQL 时承接后台建站与批量任务。 */
export class LocalAsyncJobQueue {
  private readonly concurrency: number;
  private readonly pending: PendingLocalEntry[] = [];
  private readonly active = new Map<string, LocalQueueJobRecord>();
  private readonly history: LocalQueueJobRecord[] = [];
  private readonly activePromises = new Map<string, Promise<unknown>>();
  private completedCount = 0;
  private failedCount = 0;

  constructor(concurrency = 2) {
    this.concurrency = Math.max(1, Math.min(6, Math.floor(concurrency)));
  }

  /** 按 jobId 去重入队，超出并发上限的任务自动按 FIFO 顺序排队。 */
  enqueue<T>(params: { id?: string; tenant: string; kind: string; run: () => Promise<T> }): {
    record: LocalQueueJobRecord;
    promise: Promise<T>;
  } {
    const id = params.id ?? randomUUID();
    const existingPromise = this.activePromises.get(id);
    const existingRecord =
      this.active.get(id) ?? this.pending.find((entry) => entry.record.id === id)?.record;
    if (existingPromise && existingRecord) {
      return { record: { ...existingRecord }, promise: existingPromise as Promise<T> };
    }

    const record: LocalQueueJobRecord = {
      id,
      tenant: params.tenant,
      kind: params.kind,
      state: "queued",
      enqueued_at: new Date().toISOString(),
    };

    let resolveFn!: (value: unknown) => void;
    let rejectFn!: (error: unknown) => void;
    const promise = new Promise<T>((resolve, reject) => {
      resolveFn = resolve as (value: unknown) => void;
      rejectFn = reject;
    });

    this.activePromises.set(id, promise);
    this.pending.push({
      record,
      run: () => params.run(),
      resolve: resolveFn,
      reject: rejectFn,
    });
    this.pump();
    return { record: { ...record }, promise };
  }

  /** 拉取待执行任务并保持活动数不超过 concurrency 上限。 */
  private pump(): void {
    while (this.active.size < this.concurrency && this.pending.length > 0) {
      const next = this.pending.shift()!;
      next.record.state = "running";
      next.record.started_at = new Date().toISOString();
      this.active.set(next.record.id, next.record);

      void Promise.resolve()
        .then(() => next.run())
        .then(
          (value) => {
            next.record.state = "completed";
            next.record.finished_at = new Date().toISOString();
            this.completedCount += 1;
            this.finish(next.record);
            next.resolve(value);
          },
          (error: unknown) => {
            next.record.state = "failed";
            next.record.finished_at = new Date().toISOString();
            next.record.error =
              error instanceof AdminHttpError
                ? error.message
                : error instanceof Error
                  ? error.message.slice(0, 200)
                  : "任务执行失败";
            this.failedCount += 1;
            this.finish(next.record);
            next.reject(error);
          }
        );
    }
  }

  private finish(record: LocalQueueJobRecord): void {
    this.active.delete(record.id);
    this.activePromises.delete(record.id);
    this.history.unshift({ ...record });
    if (this.history.length > MAX_LOCAL_HISTORY) this.history.length = MAX_LOCAL_HISTORY;
    this.pump();
  }

  /** 按任务编号查询当前或近期状态。 */
  getJob(id: string): LocalQueueJobRecord | undefined {
    const running = this.active.get(id);
    if (running) return { ...running };
    const queued = this.pending.find((entry) => entry.record.id === id)?.record;
    if (queued) return { ...queued };
    const past = this.history.find((item) => item.id === id);
    return past ? { ...past } : undefined;
  }

  /** 列出全部在途及近期完成任务（可选按租户过滤）。 */
  listJobs(tenant?: string): LocalQueueJobRecord[] {
    const all = [
      ...this.active.values(),
      ...this.pending.map((entry) => entry.record),
      ...this.history,
    ].map((item) => ({ ...item }));
    return tenant ? all.filter((item) => item.tenant === tenant) : all;
  }

  /** 等待所有已入队与运行中的本地任务排空。 */
  async waitForIdle(): Promise<void> {
    while (this.activePromises.size > 0) {
      await Promise.allSettled([...this.activePromises.values()]);
    }
  }

  /** 返回当前本地队列的并发与统计摘要。 */
  snapshot(): Omit<QueueRuntimeSummary, "mode" | "redis_configured" | "database_configured"> {
    return {
      concurrency: this.concurrency,
      queued: this.pending.length,
      running: this.active.size,
      completed: this.completedCount,
      failed: this.failedCount,
      recent: this.listJobs().slice(0, 12),
    };
  }
}

let defaultLocalQueue: LocalAsyncJobQueue | undefined;

/** 获取全局单例轻量本地队列，按 SITEFORGE_LOCAL_QUEUE_CONCURRENCY 限制并发度（默认 2）。 */
export function getLocalJobQueue(): LocalAsyncJobQueue {
  if (!defaultLocalQueue) {
    const parsed = Number(process.env.SITEFORGE_LOCAL_QUEUE_CONCURRENCY || 2);
    defaultLocalQueue = new LocalAsyncJobQueue(Number.isFinite(parsed) && parsed > 0 ? parsed : 2);
  }
  return defaultLocalQueue;
}

/** 判断外部 Redis + PostgreSQL 分布式队列是否同时配置就绪。 */
export function isExternalQueueConfigured(): boolean {
  return Boolean(process.env.SITEFORGE_REDIS_URL?.trim() && process.env.SITEFORGE_DATABASE_URL?.trim());
}

/** 在无外部 Redis/PG 环境下向进程内轻量并发队列提交异步建站或批处理任务。 */
export function enqueueLocalJob<T>(params: {
  id?: string;
  tenant: string;
  kind: string;
  run: () => Promise<T>;
}): { record: LocalQueueJobRecord; promise: Promise<T> } {
  return getLocalJobQueue().enqueue(params);
}

/** 获取当前队列模式（分布式 BullMQ 或轻量本地回退队列）与实时排队指标。 */
export function getQueueRuntimeSummary(): QueueRuntimeSummary {
  const redisConfigured = Boolean(process.env.SITEFORGE_REDIS_URL?.trim());
  const dbConfigured = Boolean(process.env.SITEFORGE_DATABASE_URL?.trim());
  const local = getLocalJobQueue().snapshot();
  return {
    mode: redisConfigured && dbConfigured ? "bullmq-redis" : "local-inprocess",
    redis_configured: redisConfigured,
    database_configured: dbConfigured,
    ...local,
  };
}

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

/** 确认队列可用性：外部 Redis 未配置时自动回退至进程内轻量异步队列并报告就绪。 */
export async function queueStatus() {
  if (!process.env.SITEFORGE_REDIS_URL?.trim()) {
    return true;
  }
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
  const timeoutMinutes = task.build?.mode === "forge" || task.build?.mode === "forge-edit" ? 90 : task.build?.mode === "block-forge" ? 45 : 20;
  const stop = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMinutes * 60_000)]);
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

/** 按执行器实例心跳统计存活节点，后台只得到数量与调度能力。 */
export async function workerPresence(): Promise<{ workers: number | null; scheduler: boolean }> {
  const missing = { workers: null, scheduler: false };
  if (!isExternalQueueConfigured()) return missing;
  const name = queueName();
  const queue = new Queue(name, { connection: connection(), skipWaitingForReady: true });
  queue.on("error", () => undefined);
  let timer: NodeJS.Timeout | undefined;
  try {
    const records = await Promise.race([
      queue.client.then(client => client.hgetall(name + ":workers")),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error()), 4000); }),
    ]);
    const online = Object.keys(records).filter(key => Number(records[key]) >= Date.now() - 15_000);
    return { workers: online.length, scheduler: online.some(key => key.startsWith("scheduler.")) };
  } catch { return missing; }
  finally { clearTimeout(timer); await queue.disconnect().catch(() => undefined); }
}

/** 启动独立 Worker，周期扫描数据库中未投递的任务，进程关闭时等待在途任务。 */
export async function startReviewWorker() {
  await dbReady();
  const name = queueName();
  const queue = new Queue<JobData>(name, { connection: connection(), defaultJobOptions: options });
  const concurrency = Math.min(12, Math.max(1, Math.floor(Number(process.env.SITEFORGE_WORKER_CONCURRENCY) || 3)));
  const scheduler = process.env.SITEFORGE_SCHEDULER === "1";
  const workerId = (scheduler ? "scheduler." : "worker.") + randomUUID();
  const worker = new Worker<JobData>(name, job => executeJob(job.data), { connection: connection(true), concurrency });
  const warn = () => console.error("任务队列暂不可用，等待重新连接");
  queue.on("error", warn);
  worker.on("error", warn);
  let inFlight: Promise<void> | undefined;
  /** 无重叠地补投未执行的持久任务。 */
  const scan = async () => {
    const client = await queue.client;
    await client.hset(name + ":workers", { [workerId]: Date.now() });
    await client.set(name + ":worker-ready", "1", { EX: 15 });
    const pending = await pendingTasks();
    for (const task of pending) await deliver(queue, task);
  };
  const tick = () => {
    inFlight ??= scan().catch(warn).finally(() => { inFlight = undefined; });
    return inFlight;
  };
  await tick();
  const timer = setInterval(tick, 2000);
  let operations: Promise<void> | undefined;
  /** 将巡检、邮件与耗时的浏览器测量放在独立周期中，避免占用任务补投循环。 */
  const maintain = async () => {
    await expireVitalSamples();
    const client = await queue.client;
    const entries = await client.hgetall(name + ":workers");
    const expired = Object.keys(entries).filter(key => Number(entries[key]) < Date.now() - 86_400_000);
    if (expired.length) await client.hdel(name + ":workers", ...expired);
    if (scheduler || process.env.SITEFORGE_SMTP_HOST) {
      const { scanOperations } = await import("./site-ops");
      await scanOperations(scheduler);
    }
  };
  const dispatch = () => {
    operations ??= maintain().catch(() => console.error("运维调度暂不可用，将在下一周期重试"))
      .finally(() => { operations = undefined; });
  };
  const opsTimer = setInterval(dispatch, 60_000);
  dispatch();
  return async () => {
    clearInterval(timer);
    clearInterval(opsTimer);
    await Promise.all([inFlight, operations]);
    await worker.close();
    await (await queue.client).hdel(name + ":workers", workerId).catch(warn);
    await queue.close();
  };
}
