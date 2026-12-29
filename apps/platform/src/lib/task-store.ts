/**
 * @file 站点任务与用量持久层
 * @description PostgreSQL 保存任务历史、尝试次数和按 UTC 日结算的用量。队列只传任务标识。
 */
import { createHash, randomUUID } from "node:crypto";
import type { VitalName } from "@siteforge/contracts";
import { Pool, type PoolClient } from "pg";
import { BuildTaskInfoSchema, type BuildTaskInfo, ReviewRunSchema, type ReviewRun, type ServiceProbe, type TaskEvent, type TaskItem, type TaskUsage } from "@siteforge/contracts";
import { AdminHttpError } from "./admin-auth";

const MAX_ATTEMPTS = 3;
const LEASE_SECONDS = 120;
const MIGRATIONS = [
  `
  CREATE TABLE sf_tasks (
    id uuid PRIMARY KEY,
    tenant text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('review','crawl')),
    request_hash text NOT NULL,
    state text NOT NULL CHECK (state IN ('queued','running','complete','failed','cancelled','stale')),
    stage text NOT NULL,
    actor text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    attempts int NOT NULL CHECK (attempts BETWEEN 0 AND 3),
    revision text NOT NULL,
    error text,
    run jsonb,
    events jsonb NOT NULL DEFAULT '[]',
    units int NOT NULL DEFAULT 0,
    cost numeric(20,6) NOT NULL DEFAULT 0,
    provider_id text,
    CHECK (run IS NULL OR (run->>'tenant_id' = tenant AND run->>'id' = id::text AND run->>'revision' = revision))
  );
  CREATE UNIQUE INDEX sf_active_review ON sf_tasks(tenant)
    WHERE kind = 'review' AND state IN ('queued','running');
  CREATE UNIQUE INDEX sf_reusable_request ON sf_tasks(tenant,kind,request_hash)
    WHERE state IN ('queued','running','complete');
  CREATE INDEX sf_task_history ON sf_tasks(tenant, created_at DESC);
  CREATE INDEX sf_task_dispatch ON sf_tasks(state, updated_at) WHERE state IN ('queued','running');

  CREATE TABLE sf_task_settings (
    tenant text PRIMARY KEY,
    daily_limit int NOT NULL DEFAULT 100 CHECK (daily_limit BETWEEN 0 AND 1000000),
    crawl numeric(13,6) NOT NULL DEFAULT 0 CHECK (crawl BETWEEN 0 AND 1000000),
    mastra numeric(13,6) NOT NULL DEFAULT 0 CHECK (mastra BETWEEN 0 AND 1000000),
    bot numeric(13,6) NOT NULL DEFAULT 0 CHECK (bot BETWEEN 0 AND 1000000)
  );
  CREATE TABLE sf_task_config_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant text NOT NULL REFERENCES sf_task_settings(tenant),
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor text NOT NULL,
    message text NOT NULL
  );
  CREATE INDEX sf_config_history ON sf_task_config_events(tenant, id DESC);

  CREATE TABLE sf_task_usage (
    tenant text NOT NULL REFERENCES sf_task_settings(tenant),
    day date NOT NULL,
    used int NOT NULL DEFAULT 0 CHECK (used >= 0),
    cost numeric(20,6) NOT NULL DEFAULT 0 CHECK (cost >= 0),
    PRIMARY KEY (tenant, day)
  );
  `,
  `CREATE TABLE sf_service_checks (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor text NOT NULL,
    checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    probes jsonb NOT NULL
  );`,
  `ALTER TABLE sf_tasks DROP CONSTRAINT sf_tasks_kind_check,
      DROP CONSTRAINT sf_tasks_state_check, DROP CONSTRAINT sf_tasks_attempts_check,
      ADD COLUMN build jsonb,
      ADD CONSTRAINT sf_tasks_kind_check CHECK (kind IN ('review','crawl','build')),
      ADD CONSTRAINT sf_tasks_state_check CHECK (state IN ('queued','running','complete','failed','cancelled','stale') OR (state='paused' AND kind='build')),
      ADD CONSTRAINT sf_tasks_attempts_check CHECK (attempts >= 0 AND (kind='build' OR attempts <= 3)),
      ADD CONSTRAINT sf_build_input CHECK ((kind='build') = (build IS NOT NULL));
    CREATE UNIQUE INDEX sf_active_build ON sf_tasks(tenant) WHERE kind='build' AND state IN ('queued','running','paused');`,
  `CREATE TABLE sf_vital_histogram (
    tenant text NOT NULL, release uuid NOT NULL, day date NOT NULL,
    metric text NOT NULL CHECK (metric IN ('LCP','CLS','INP')),
    bucket int NOT NULL CHECK(bucket >= 0), samples bigint NOT NULL CHECK(samples > 0),
    PRIMARY KEY (tenant, release, day, metric, bucket)
  );
  CREATE INDEX sf_vital_days ON sf_vital_histogram(day);
  CREATE TABLE sf_vital_once (receipt char(64) PRIMARY KEY, expires_at timestamptz NOT NULL);
  CREATE INDEX sf_vital_expiry ON sf_vital_once(expires_at);`,
  `ALTER TABLE sf_tasks DROP CONSTRAINT sf_tasks_kind_check,
    ADD CONSTRAINT sf_tasks_kind_check CHECK (kind IN ('review','crawl','build','operate'));`,
];

let pool: Pool | undefined;
let ready: Promise<void> | undefined;

/** 不把数据库连接信息和 PostgreSQL 错误详情带到 API 响应。 */
function storeError(error: unknown): AdminHttpError {
  if (error instanceof AdminHttpError) return error;
  if (typeof error === "object" && error && "code" in error && error.code === "23505") {
    return new AdminHttpError(409, "任务已存在或本站已有复核任务，请刷新后重试");
  }
  return new AdminHttpError(503, "任务数据库暂不可用，请检查配置和连接");
}

/** 延迟初始化连接，未配置时拒绝使用其他项目或系统的默认库。 */
function getPool(): Pool {
  if (pool) return pool;
  const url = process.env.SITEFORGE_DATABASE_URL?.trim();
  if (!url || !/^postgres(?:ql)?:\/\//i.test(url)) {
    throw new AdminHttpError(503, "未配置有效的 SITEFORGE_DATABASE_URL");
  }
  pool = new Pool({
    connectionString: url, max: 8, connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 15_000, statement_timeout: 15_000, allowExitOnIdle: true,
  });
  pool.on("error", () => console.error("站点任务数据库空闲连接中断"));
  return pool;
}

/** 每个事务使用同一个客户端，出错时先回滚再归还连接。 */
async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  let client: PoolClient | undefined;
  let discard = false;
  try {
    client = await getPool().connect();
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    if (client) {
      try { await client.query("ROLLBACK"); } catch { discard = true; }
    }
    throw storeError(error);
  } finally {
    client?.release(discard);
  }
}

/** API 和 worker 同时启动时用事务级锁串行迁移，失败后允许下一次调用重试。 */
export async function dbReady(): Promise<void> {
  ready ??= transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('siteforge.task-store.migrations'))");
    await client.query(`CREATE TABLE IF NOT EXISTS sf_task_migrations (
      version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
    )`);
    const versions = await client.query<{ version: number }>("SELECT version FROM sf_task_migrations");
    const applied = new Set(versions.rows.map((row) => row.version));
    for (const [index, sql] of MIGRATIONS.entries()) {
      if (applied.has(index + 1)) continue;
      await client.query(sql);
      await client.query("INSERT INTO sf_task_migrations(version) VALUES ($1)", [index + 1]);
    }
  }).catch((error: unknown) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

/** 每浏览文档每项指标只记一次。去重摘要与每日指标分表，不存 IP、完整网址或任何用户标识。 */
export async function recordVital(tenant: string, release: string, metric: VitalName, bucket: number, receipt: string) {
  await dbReady();
  const result = await getPool().query(`WITH fresh AS (
    INSERT INTO sf_vital_once (receipt,expires_at) VALUES ($1, now()+interval '65 minutes')
      ON CONFLICT DO NOTHING RETURNING receipt
  ) INSERT INTO sf_vital_histogram (tenant,release,day,metric,bucket,samples)
    SELECT $2, $3::uuid, (now() AT TIME ZONE 'UTC')::date, $4, $5::int, 1 FROM fresh
    ON CONFLICT (tenant,release,day,metric,bucket) DO UPDATE SET samples=sf_vital_histogram.samples+1`,
  [receipt, tenant, release, metric, bucket]);
  return result.rowCount === 1;
}

/** 按发布版本汇总最近 28 个 UTC 日的直方图，按累计样本数取第 75 百分位。 */
export async function vitalPercentiles(tenant: string, release: string) {
  await dbReady();
  const result = await getPool().query<{ metric: VitalName; p75: number; samples: string }>(`
    WITH daily AS (
      SELECT metric, bucket, sum(samples) AS n FROM sf_vital_histogram
      WHERE tenant=$1 AND release=$2 AND day BETWEEN (now() AT TIME ZONE 'UTC')::date - 27 AND (now() AT TIME ZONE 'UTC')::date
      GROUP BY metric, bucket
    ), ordered AS (
      SELECT metric, bucket, sum(n) OVER (PARTITION BY metric ORDER BY bucket) AS cumulative,
        sum(n) OVER (PARTITION BY metric) AS total FROM daily
    ) SELECT metric, min(bucket) AS p75, max(total)::text AS samples
      FROM ordered WHERE cumulative*4 >= total*3 GROUP BY metric`, [tenant, release]);
  return result.rows.map(row => ({ name: row.metric, p75: row.p75, samples: Number(row.samples) }));
}

/** 清理过期去重票据和不再参与滚动统计的日期。 */
export async function expireVitalSamples() {
  await dbReady();
  await getPool().query("DELETE FROM sf_vital_once WHERE expires_at < now()");
  await getPool().query("DELETE FROM sf_vital_histogram WHERE day < (now() AT TIME ZONE 'UTC')::date - 27");
}

/** 同一数据库的多个执行器按租户竞争调度权。会话结束时数据库自动释放锁。 */
export async function tryOperationsLock(slug: string, run: () => Promise<void>): Promise<boolean> {
  await dbReady();
  const client = await getPool().connect();
  let discard = false;
  let locked = false;
  const key = ["siteforge.operations." + slug];
  try {
    const result = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked", key,
    );
    locked = result.rows[0]?.locked === true;
    if (locked) await run();
    return locked;
  } finally {
    if (locked) {
      try { await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", key); }
      catch { discard = true; }
    }
    client.release(discard);
  }
}

/** 停止 worker 或测试时回收连接。 */
export async function closeStore(): Promise<void> {
  const current = pool;
  pool = undefined;
  ready = undefined;
  await current?.end();
}

/** 所有业务查询先等待迁移完成。 */
async function withStore<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  await dbReady();
  return transaction(work);
}

type TaskRow = Omit<TaskItem, "created_at" | "updated_at" | "cost"> & {
  created_at: Date; updated_at: Date; cost: string; request_hash: string;
};

/** 显式挑选公开字段，不返回内部请求摘要。 */
function task(row: TaskRow): TaskItem {
  return {
    id: row.id, tenant: row.tenant, actor: row.actor, kind: row.kind, revision: row.revision,
    state: row.state, stage: row.stage, attempts: row.attempts,
    created_at: row.created_at.toISOString(), updated_at: row.updated_at.toISOString(),
    units: row.units, cost: Number(row.cost), events: row.events,
    ...(row.provider_id ? { provider_id: row.provider_id } : {}),
    ...(row.error ? { error: row.error } : {}),
    ...(row.build ? { build: BuildTaskInfoSchema.parse(row.build) } : {}),
    ...(row.run ? { run: ReviewRunSchema.parse(row.run) } : {}),
  };
}

/** 记录操作当时的身份，异步阶段标为 worker。 */
function event(actor: string, message: string): TaskEvent {
  return { at: new Date().toISOString(), actor, message };
}

/** 站点配置行也是结算锁。所有需要两种锁的写入均先锁配置，再锁任务。 */
async function lockSettings(client: PoolClient, tenant: string): Promise<void> {
  await client.query("INSERT INTO sf_task_settings(tenant) VALUES ($1) ON CONFLICT DO NOTHING", [tenant]);
  await client.query("SELECT tenant FROM sf_task_settings WHERE tenant=$1 FOR UPDATE", [tenant]);
}

/** 统一按数据库的 UTC 日期查用量，已发生的金额不会按新单价重算。 */
async function readUsage(client: PoolClient, tenant: string): Promise<TaskUsage> {
  const result = await client.query<{
    day: string; daily_limit: number; used: number; cost: string; crawl: string; mastra: string; bot: string;
  }>(`SELECT to_char(d.day, 'YYYY-MM-DD') AS day, COALESCE(s.daily_limit,100) AS daily_limit,
        COALESCE(u.used,0) AS used, COALESCE(u.cost,0) AS cost,
        COALESCE(s.crawl,0) AS crawl, COALESCE(s.mastra,0) AS mastra, COALESCE(s.bot,0) AS bot
      FROM (SELECT (statement_timestamp() AT TIME ZONE 'UTC')::date AS day) d
      LEFT JOIN sf_task_settings s ON s.tenant=$1
      LEFT JOIN sf_task_usage u ON u.tenant=$1 AND u.day=d.day`, [tenant]);
  const row = result.rows[0];
  return {
    limit: row.daily_limit, used: row.used, day: row.day, cost: Number(row.cost),
    prices: { crawl: Number(row.crawl), mastra: Number(row.mastra), bot: Number(row.bot) },
  };
}

/** 返回本站 UTC 当日调用次数、限额、当前单价和已计入费用。 */
export async function getUsage(tenant: string): Promise<TaskUsage> {
  return withStore((client) => readUsage(client, tenant));
}

/** 保留配置调整前后的限额和三项单价。 */
export async function setUsage(
  tenant: string, actor: string, limit: number, prices: TaskUsage["prices"],
): Promise<void> {
  if (!Number.isInteger(limit) || limit < 0 || limit > 1_000_000 ||
      [prices.crawl, prices.mastra, prices.bot].some((n) =>
        !Number.isFinite(n) || n < 0 || n > 1_000_000 || Number(n.toFixed(6)) !== n)) {
    throw new AdminHttpError(400, "限额或单价无效，请使用整数限额和至多六位小数的单价");
  }
  await withStore(async (client) => {
    await lockSettings(client, tenant);
    const previous = await readUsage(client, tenant);
    await client.query(
      "UPDATE sf_task_settings SET daily_limit=$2, crawl=$3, mastra=$4, bot=$5 WHERE tenant=$1",
      [tenant, limit, prices.crawl, prices.mastra, prices.bot],
    );
    const message = `日限额 ${previous.limit} → ${limit}。单价（元/次）抓取 ${previous.prices.crawl} → ${prices.crawl}，Mastra ${previous.prices.mastra} → ${prices.mastra}，Bot ${previous.prices.bot} → ${prices.bot}`;
    await client.query("INSERT INTO sf_task_config_events(tenant,actor,message) VALUES ($1,$2,$3)", [tenant, actor, message]);
  });
}

/** 只读取本站最近十次限额和单价变更。 */
export async function listConfigEvents(tenant: string): Promise<TaskEvent[]> {
  return withStore(async (client) => {
    const result = await client.query<{ actor: string; at: Date; message: string }>(
      "SELECT actor,at,message FROM sf_task_config_events WHERE tenant=$1 ORDER BY id DESC LIMIT 10", [tenant],
    );
    return result.rows.map((row) => ({ ...row, at: row.at.toISOString() }));
  });
}

/** 排队时预检，实际调用前在结算锁内再次核对。 */
function requireQuota(usage: TaskUsage): void {
  if (usage.used >= usage.limit) throw new AdminHttpError(429, "本站今日调用次数已达到限额");
}

/** 幂等键包含租户、用途和资料版本。只有未完成或成功的任务可以复用。 */
export async function createTask(input: {
  tenant: string; actor: string; kind: TaskItem["kind"]; needsQuota?: boolean; build?: BuildTaskInfo; id?: string; revision: string; key: string; run?: ReviewRun;
}): Promise<TaskItem> {
  const { tenant, actor, kind, revision, key, run } = input;
  if (!tenant || !actor || !key || (run && (kind !== "review" || run.tenant_id !== tenant ||
      run.revision !== revision || !ReviewRunSchema.safeParse(run).success))) {
    throw new AdminHttpError(400, "请检查任务所用的站点、版本及请求标识");
  }
  if ((kind === "build") !== !!input.build || (input.build && !BuildTaskInfoSchema.safeParse(input.build).success))
    throw new AdminHttpError(400, "建站任务信息无效");
  const hash = createHash("sha256").update(JSON.stringify([tenant, kind, revision, key])).digest("hex");
  return withStore(async (client) => {
    await lockSettings(client, tenant);
    const existing = await client.query<TaskRow>(`SELECT * FROM sf_tasks
      WHERE tenant=$1 AND kind=$2 AND request_hash=$3 AND state IN ('queued','running','complete','paused')`,
    [tenant, kind, hash]);
    if (existing.rows[0]) return task(existing.rows[0]);
    if (kind === "review") {
      const active = await client.query(
        "SELECT 1 FROM sf_tasks WHERE tenant=$1 AND kind='review' AND state IN ('queued','running')", [tenant],
      );
      if (active.rowCount) throw new AdminHttpError(409, "本站已有复核任务，请稍后刷新");
    }
    if (kind === "build") {
      const active = await client.query("SELECT 1 FROM sf_tasks WHERE tenant=$1 AND kind='build' AND state IN ('queued','running','paused')", [tenant]);
      if (active.rowCount) throw new AdminHttpError(409, "本站已有建站任务，请查看任务中心");
    }
    if (kind !== "build" || input.needsQuota) requireQuota(await readUsage(client, tenant));
    const inline = kind === "crawl" || kind === "operate";
    const stage =
      kind === "crawl"
        ? "开始抓取"
        : kind === "operate"
          ? "开始自运营周期"
          : kind === "build"
            ? "等待建站"
            : "等待复核";
    const result = await client.query<TaskRow>(
      `INSERT INTO sf_tasks(id,tenant,kind,request_hash,state,stage,actor,attempts,revision,run,events,build)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12) RETURNING *`,
      [run?.id ?? input.id ?? randomUUID(), tenant, kind, hash, inline ? "running" : "queued", stage, actor,
        inline ? 1 : 0, revision, run ?? null, JSON.stringify([event(actor, stage)]), input.build ?? null],
    );
    return task(result.rows[0]);
  });
}

/** 定位任务始终同时校验站点与 UUID。 */
async function findTask(client: PoolClient, tenant: string, id: string, lock = false): Promise<TaskItem | null> {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return null;
  const result = await client.query<TaskRow>(
    "SELECT * FROM sf_tasks WHERE tenant=$1 AND id=$2" + (lock ? " FOR UPDATE" : ""), [tenant, id],
  );
  return result.rows[0] ? task(result.rows[0]) : null;
}

/** 按租户查询单次任务。 */
export async function getTask(tenant: string, id: string): Promise<TaskItem | null> {
  return withStore((client) => findTask(client, tenant, id));
}

/** 最近复核按提交时间选取，抓取和旧任务心跳不会抢占位置。 */
export async function latestReview(tenant: string): Promise<TaskItem | null> {
  return withStore(async (client) => {
    const result = await client.query<TaskRow>(
      "SELECT * FROM sf_tasks WHERE tenant=$1 AND kind='review' ORDER BY created_at DESC,id DESC LIMIT 1", [tenant],
    );
    return result.rows[0] ? task(result.rows[0]) : null;
  });
}

/** 每个请求版本单独存档，保留历史失败和取消记录。 */
export async function listTasks(tenant: string, limit = 50): Promise<TaskItem[]> {
  const size = Number.isSafeInteger(limit) ? Math.min(Math.max(limit, 0), 500) : 50;
  return withStore(async (client) => {
    const result = await client.query<TaskRow>(
      "SELECT * FROM sf_tasks WHERE tenant=$1 ORDER BY (state IN ('queued','running','paused')) DESC,created_at DESC,id DESC LIMIT $2", [tenant, size],
    );
    return result.rows.map(task);
  });
}

interface Progress {
  build?: BuildTaskInfo;
  state?: TaskItem["state"];
  stage?: string;
  run?: ReviewRun;
  error?: string;
  provider_id?: string;
}

/** 在已持有任务行锁的事务内保存状态及审计事件，跨尝试回报由条件更新拒绝。 */
async function transition(
  client: PoolClient, current: TaskItem, patch: Progress, actor = "worker",
): Promise<TaskItem> {
  const state = patch.state ?? current.state;
  const attempts = current.attempts + Number(current.state === "queued" && state === "running");
  const stage = patch.stage || current.stage;
  const error = patch.error ?? (state === current.state ? current.error : undefined);
  const entries = patch.stage ? [event(actor, stage)] : [];
  const record = patch.run ?? current.run;
  let run: ReviewRun | undefined;
  if (state === "paused" && current.kind !== "build") throw new AdminHttpError(409, "仅建站支持暂停");
  if (record && state !== "paused") {
    if (current.kind !== "review" || record.tenant_id !== current.tenant ||
        record.id !== current.id || record.revision !== current.revision) {
      throw new AdminHttpError(409, "复核记录与任务不一致");
    }
    const runState = state === "running"
      ? (record.mode === "bot" || record.state === "reviewing" ? "reviewing" : "planning") : state;
    run = ReviewRunSchema.parse({ ...record, state: runState, updated_at: new Date().toISOString(), error });
  }
  const result = await client.query<TaskRow>(
    `UPDATE sf_tasks SET state=$5,stage=$6,attempts=$7,run=$8,error=$9,build=$12,
        provider_id=COALESCE($10,provider_id), events=events || $11::jsonb, updated_at=clock_timestamp()
      WHERE tenant=$1 AND id=$2 AND state=$3 AND attempts=$4 RETURNING *`,
    [current.tenant, current.id, current.state, current.attempts, state, stage, attempts,
      run ?? null, error ?? null, patch.provider_id ?? null, JSON.stringify(entries), patch.build ?? current.build ?? null],
  );
  if (!result.rows[0]) throw new AdminHttpError(409, "任务已更新，请重新读取");
  return task(result.rows[0]);
}

/** 取消只影响未结束的复核或建站，已计入的调用保留在历史用量中。 */
export async function cancelTask(tenant: string, id: string, actor: string): Promise<TaskItem> {
  return withStore(async (client) => {
    const current = await findTask(client, tenant, id, true);
    if (!current) throw new AdminHttpError(404, "未找到任务");
    if (current.kind === "crawl") throw new AdminHttpError(409, "不能取消同步抓取任务");
    if (current.kind === "operate") throw new AdminHttpError(409, "不能取消正在执行的自运营周期任务");
    if (current.state === "cancelled") return current;
    if (current.state !== "queued" && current.state !== "running" && current.state !== "paused") {
      throw new AdminHttpError(409, "已结束的任务无法取消");
    }
    return transition(client, current, { state: "cancelled", stage: current.build ? "已取消建站" : "已取消复核" }, actor);
  });
}

/** 恢复缺少心跳的运行。同步抓取与站点自运营没有可重放的队列请求体，不自动重发。 */
export async function pendingTasks(): Promise<TaskItem[]> {
  return withStore(async (client) => {
    const expired = await client.query<TaskRow>(
      `SELECT * FROM sf_tasks WHERE state='running'
        AND updated_at < statement_timestamp() - make_interval(secs => $1) FOR UPDATE SKIP LOCKED`,
      [LEASE_SECONDS],
    );
    for (const row of expired.rows) {
      const current = task(row);
      const retry =
        current.kind !== "crawl" &&
        current.kind !== "operate" &&
        current.attempts - (current.build?.pauses ?? 0) < MAX_ATTEMPTS;
      const stage = retry
        ? "执行超时，重新排队"
        : current.kind === "crawl"
          ? "抓取超时"
          : current.kind === "operate"
            ? "自运营超时"
            : "执行超时，已达到最大尝试次数";
      await transition(client, current, {
        state: retry ? "queued" : "failed", stage, error: retry ? undefined : stage,
      }, "system");
    }
    const queued = await client.query<TaskRow>(
      "SELECT * FROM sf_tasks WHERE state='queued' AND kind IN ('review','build') ORDER BY created_at",
    );
    return queued.rows.map(task);
  });
}

/** 只有一个 worker 能领取同一排队任务，尝试号同时充当旧 worker 的写入屏障。 */
export async function claimTask(tenant: string, id: string): Promise<TaskItem | null> {
  return withStore(async (client) => {
    const current = await findTask(client, tenant, id, true);
    if (current?.state !== "queued" || current.attempts - (current.build?.pauses ?? 0) >= MAX_ATTEMPTS) return null;
    const stage =
      current.kind === "operate"
        ? "执行自运营周期"
        : `开始第 ${current.attempts + 1} 次${current.build ? "建站" : "复核"}`;
    return transition(client, current, { state: "running", stage });
  });
}

/** 仅接受当前运行尝试的结果或心跳，禁止终态复活。 */
export async function updateTask(
  tenant: string, id: string, attempt: number, patch: Progress,
): Promise<boolean> {
  return withStore(async (client) => {
    if (Object.keys(patch).length === 0) {
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return false;
      const heartbeat = await client.query(
        "UPDATE sf_tasks SET updated_at=clock_timestamp() WHERE tenant=$1 AND id=$2 AND attempts=$3 AND state='running'",
        [tenant, id, attempt],
      );
      return heartbeat.rowCount === 1;
    }
    const current = await findTask(client, tenant, id, true);
    if (current?.state !== "running" || current.attempts !== attempt) return false;
    const inline = current.kind === "crawl" || current.kind === "operate";
    if (patch.state === "queued" && (inline || attempt - (current.build?.pauses ?? 0) >= MAX_ATTEMPTS)) {
      const stage =
        current.kind === "crawl"
          ? "同步抓取失败"
          : current.kind === "operate"
            ? "自运营失败"
            : "已达到最大尝试次数";
      await transition(client, current, { ...patch, state: "failed", stage, error: patch.error || stage });
    } else {
      await transition(client, current, patch);
    }
    return true;
  });
}

/** 按实际外部请求结算，租户用量、任务合计与按次计费记录同事务提交。 */
export async function chargeTask(
  tenant: string, id: string, attempt: number, service: "mastra" | "bot" | "crawl",
): Promise<void> {
  await withStore(async (client) => {
    await lockSettings(client, tenant);
    const current = await findTask(client, tenant, id, true);
    if (current?.state !== "running" || current.attempts !== attempt) {
      throw new AdminHttpError(409, "当前任务已结束或尝试号已过期");
    }
    if ((service === "crawl") !== (current.kind === "crawl")) {
      throw new AdminHttpError(400, "计费项目与任务类型不一致");
    }
    const usage = await readUsage(client, tenant);
    requireQuota(usage);
    const price = usage.prices[service];
    await client.query(
      `INSERT INTO sf_task_usage(tenant,day,used,cost) VALUES ($1,$2,1,$3)
        ON CONFLICT (tenant,day) DO UPDATE SET used=sf_task_usage.used+1, cost=sf_task_usage.cost+excluded.cost`,
      [tenant, usage.day, price],
    );
    const entry = event("worker", `第 ${attempt} 次执行 · ${service} 调用 1 次 · 预估 ${price} 元`);
    await client.query(
      `UPDATE sf_tasks SET units=units+1,cost=cost+$3,updated_at=clock_timestamp(),events=events || $4::jsonb
        WHERE tenant=$1 AND id=$2`, [tenant, id, price, JSON.stringify([entry])],
    );
  });
}

/** 存储最近的只读探测与操作者，禁止写入服务地址或请求体。 */
export async function saveProbes(actor: string, results: ServiceProbe[]) {
  await withStore(async client => {
    await client.query("INSERT INTO sf_service_checks(actor,probes) VALUES($1,$2)", [actor, JSON.stringify(results)]);
  });
}

/** 快照查询不启动外部服务调用，同时确认数据库连接有效。 */
export async function lastProbes(): Promise<ServiceProbe[]> {
  return withStore(async client => {
    const { rows } = await client.query<{ probes: ServiceProbe[] }>("SELECT probes FROM sf_service_checks ORDER BY id DESC LIMIT 1");
    return rows[0]?.probes ?? [];
  });
}

/** 只锁定选中租户的建站任务。暂停的任务保留互斥权，但不占用执行器。 */
export async function switchBuildTask(tenant: string, id: string, actor: string, action: "pause" | "resume") {
  return withStore(async client => {
    const current = await findTask(client, tenant, id, true);
    if (!current?.build) throw new AdminHttpError(404, "找不到对应的建站任务");
    const pause = action === "pause";
    if (pause ? !["running", "queued"].includes(current.state) : current.state !== "paused")
      throw new AdminHttpError(409, "当前状态无法执行此操作");
    const pauses = (current.build.pauses ?? 0) + Number(pause && current.state === "running");
    return transition(client, current, { state: pause ? "paused" : "queued", build: { ...current.build, pauses },
      stage: pause ? "已暂停，保留完成的阶段" : "从已确认阶段继续" }, actor);
  });
}

/** 最后一次租约判定与任务完成共用同一把行锁，取消和提交按取得行锁的次序生效。 */
export async function commitBuildTask(tenant: string, id: string, attempt: number,
  outcome: "blocked" | "deliverable", save: () => void) {
  return withStore(async client => {
    const current = await findTask(client, tenant, id, true);
    if (current?.state !== "running" || current.attempts !== attempt || !current.build)
      throw new AdminHttpError(409, "建站尝试已失效");
    save();
    return transition(client, current, {
        state: "complete", stage: current.build.mode === "block-forge"
          ? outcome === "blocked" ? "三轮验收未通过，需要人工处理" : "双视口验收通过，等待批准区块"
          : outcome === "blocked" ? "候选已生成，交付受阻" : "候选通过检查，等待审批",
      build: { ...current.build, progress: 6, outcome },
    });
  });
}

/** 不受任务中心历史分页影响，按站点读取唯一活动建站任务。 */
export async function activeBuild(tenant: string) {
  return withStore(async client => {
    const result = await client.query<TaskRow>("SELECT * FROM sf_tasks WHERE tenant=$1 AND kind='build' AND state IN ('queued','running','paused')", [tenant]);
    return result.rows[0] ? task(result.rows[0]) : null;
  });
}
