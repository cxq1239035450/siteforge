/**
 * @file 持久复核队列端到端验收
 * @description 本机 PostgreSQL 临时 schema、独立 BullMQ 队列和临时站点，所有外部 HTTP 仅由内存替身处理。
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import {
  CreateSiteFromDossierInputSchema, type ReviewRequest, type ReviewWorkspace, type TaskCenter, type TaskItem,
} from "../packages/contracts/src/index";
import { GET as getReview, POST as postReview } from "../apps/platform/src/app/api/admin/sites/[slug]/review/route";
import { GET as getTasks, POST as postTasks } from "../apps/platform/src/app/api/admin/sites/[slug]/tasks/route";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import { verifyBuildQueue } from "./verify-build-queue";
import { createAndProvisionSite, loadTenantDossier } from "../apps/platform/src/lib/admin-service";
import {
  chargeTask,
  claimTask,
  closeStore,
  createTask,
  dbReady,
  getTask,
  pendingTasks,
  tryOperationsLock,
  updateTask,
} from "../apps/platform/src/lib/task-store";
import { startReviewWorker, queueStatus, workerPresence } from "../apps/platform/src/lib/task-queue";

const load = createRequire(new URL("../apps/platform/package.json", import.meta.url));
const { Client } = load("pg") as typeof import("../apps/platform/node_modules/@types/pg");
const { Queue } = load("bullmq") as typeof import("../apps/platform/node_modules/bullmq");
const slug = "demo-industrial";
const schema = "sf_queue_" + randomUUID().replaceAll("-", "");
const queueName = schema.replaceAll("_", "-");
const prices = { crawl: 0, mastra: 0.25, bot: 1.5 };
const mastra = "https://mastra.invalid";
const rakazo = "https://rakazo.invalid";
const mock = {
  plans: 0, reviews: 0, unexpected: 0, blockBot: false, botAborted: false,
  temporaryFailure: true, invalidToken: false, editDossier: false,
};

/** 仅提取本次任务的随机口令，返回结构固定的演示建议。 */
function advice(prompt: string) {
  const token = /"reviewToken":"([a-f0-9]{16})"/.exec(prompt)?.[1];
  assert.ok(token);
  return { reviewToken: token, summary: "测试建议", suggestions: [] };
}

/** 使用真实协议响应，所有未登记 URL 均直接失败。 */
function fakeFetch(): typeof fetch {
  const plans = new Map<string, string>();
  return async (input, init) => {
    const url = new URL(String(input));
    if (url.origin === mastra) {
      const id = url.searchParams.get("runId") ?? url.pathname.split("/").at(-1)!;
      if (url.pathname.endsWith("/create-run")) return Response.json({ runId: id });
      if (url.pathname.endsWith("/start")) {
        const { inputData } = JSON.parse(String(init?.body));
        assert.equal(inputData.mode, "plan");
        assert.equal(inputData.webSearch, false);
        plans.set(id, inputData.task);
        mock.plans++;
        return Response.json({});
      }
      if (init?.method === "GET") {
        const text = plans.get(id);
        if (!text) return Response.json({}, { status: 404 });
        if (mock.editDossier) {
          mock.editDossier = false;
          const dossier = loadTenantDossier(slug);
          dossier.products[0].specs[0].value = "42";
          writeFileSync(join(process.cwd(), "workspaces", slug, "dossier", "dossier.json"), JSON.stringify(dossier));
        }
        const output = JSON.stringify({ status: "SUCCESS", structured_output: advice(text) });
        return Response.json({ status: "success", result: { engine: "agy", output, durationMs: 1 } });
      }
    }
    if (url.origin === rakazo && url.pathname === "/api/v1/tasks" && init?.method === "POST") {
      mock.reviews++;
      if (mock.temporaryFailure) {
        mock.temporaryFailure = false;
        return Response.json({ error: "private-error" }, { status: 503 });
      }
      if (mock.blockBot) {
        try {
          await sleep(10_000, undefined, { signal: init.signal ?? undefined });
        } catch (error) {
          mock.botAborted = true;
          throw error;
        }
      }
      const data = advice(JSON.parse(String(init.body)).input);
      if (mock.invalidToken) data.reviewToken = "invalid-token";
      return Response.json({ status: "completed", id: "private-bot-id-" + mock.reviews,
        output: JSON.stringify({ ...data, verdict: "consistent" }) });
    }
    mock.unexpected++;
    throw new Error("测试拒绝未登记的 HTTP 调用");
  };
}

/** 直接调用 Next.js 路由处理器，保留请求鉴权、DTO 校验和工作区数据读取。 */
async function call<T>(
  endpoint: "tasks" | "review", token: string, body?: unknown, expected = 200, tenant = slug,
): Promise<T> {
  const handler = endpoint === "tasks" ? (body ? postTasks : getTasks) : (body ? postReview : getReview);
  const req = new Request("http://localhost/api/admin/sites/" + tenant + "/" + endpoint, {
    method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined,
    headers: token ? { authorization: "Bearer " + token } : {},
  });
  const response = await handler(req, { params: Promise.resolve({ slug: tenant }) });
  assert.equal(response.status, expected, endpoint + " 预期 " + expected + "，实际 " + response.status);
  return (await response.json()).data;
}

/** 有限时间等待执行器真实状态变化，失败时不打印任务内容。 */
async function until(condition: () => Promise<boolean>, description: string): Promise<void> {
  const end = Date.now() + 16_000;
  while (Date.now() < end) {
    if (await condition()) return;
    await sleep(80);
  }
  throw new assert.AssertionError({ message: "未在期限内观察到" + description });
}

/** 读取 PostgreSQL 的最终状态，确认 API 与持久层看到同一条记录。 */
async function waitState(id: string, state: TaskItem["state"], attempt = 1): Promise<TaskItem> {
  await until(async () => {
    const task = await getTask(slug, id);
    return task?.state === state && task.attempts === attempt;
  }, state + "，尝试次数 " + attempt);
  return (await getTask(slug, id))!;
}

/** 只在独立数据库命名空间、Redis 队列与一次性文件目录中运行。 */
async function verify(): Promise<void> {
  const db = new URL(process.env.SITEFORGE_DATABASE_URL || "");
  const redis = new URL(process.env.SITEFORGE_REDIS_URL || "");
  for (const url of [db, redis]) assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !url.search);
  assert.ok(["postgresql:", "postgres:"].includes(db.protocol) && redis.protocol === "redis:");
  const sql = new Client({ connectionString: db.href });
  await sql.connect();
  await sql.query("CREATE SCHEMA " + schema);
  const root = mkdtempSync(join(tmpdir(), "sf-queue-test-"));
  const base = process.cwd();
  const previous = globalThis.fetch;
  let stop: (() => Promise<void>) | undefined;
  const queue = new Queue(queueName, { connection: {
    host: redis.hostname, port: Number(redis.port || 6379), db: Number(redis.pathname.slice(1) || 0),
    username: decodeURIComponent(redis.username) || undefined, password: decodeURIComponent(redis.password) || undefined,
    maxRetriesPerRequest: 1, connectTimeout: 3000,
  } });
  queue.on("error", () => undefined);
  try {
    await sql.query("SET search_path TO " + schema);
    db.searchParams.set("options", "-c search_path=" + schema);
    const adminPassword = randomUUID();
    const tenantPassword = randomUUID();
    Object.assign(process.env, {
      SITEFORGE_DATABASE_URL: db.href, SITEFORGE_QUEUE_NAME: queueName, SITEFORGE_AUTH_SECRET: randomUUID(),
      SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD: adminPassword, SITEFORGE_BOOTSTRAP_TENANT_PASSWORD: tenantPassword,
      SITEFORGE_SKELETON_LIVE_CRAWL: "off",
      SITEFORGE_ROOT: root, SITEFORGE_SMTP_HOST: "", SITEFORGE_SCHEDULER: "1", SITEFORGE_LIVE_ORIGINS: "",
      AGENT_PROVIDER: "mastra", MASTRA_API_URL: "", MASTRA_ASSISTANT_ENGINE: "agy", MASTRA_API_KEY: "test-key",
      MASTRA_POLL_INTERVAL_MS: "2", MASTRA_AGY_WORKFLOW_ID: "agy-task", MASTRA_REQUEST_TIMEOUT_MS: "12000",
      REVIEWER_PROVIDER: "rakazo", RAKAZO_URL: rakazo, RAKAZO_API_KEY: "test-key", RAKAZO_SITEFORGE_BOT: "fake-review",
      RAKAZO_REQUEST_TIMEOUT_MS: "12000", RAKAZO_REVIEW_TIMEOUT_MS: "15000",
    });
    globalThis.fetch = fakeFetch();
    mkdirSync(join(root, "tenants"));
    process.chdir(root);
    await dbReady();
    await tryOperationsLock(slug, async () => {
      assert.equal(await tryOperationsLock(slug, async () => assert.fail("同一租户重复调度")), false);
      assert.equal(await tryOperationsLock(slug + "-other", async () => undefined), true);
    });
    assert.equal(await tryOperationsLock(slug, async () => undefined), true);
    stop = await startReviewWorker();
    process.env.SITEFORGE_SCHEDULER = "0";
    const stopSecond = await startReviewWorker();
    try {
      assert.deepEqual(await workerPresence(), { workers: 2, scheduler: true });
      await stop();
      stop = undefined;
      assert.deepEqual(await workerPresence(), { workers: 1, scheduler: false });
    } finally { await stopSecond(); }
    assert.deepEqual(await workerPresence(), { workers: 0, scheduler: false });
    console.log("通过 双 Worker 独立心跳、优雅离线和跨节点租户调度锁");
    const admin = authenticateAccount("admin", adminPassword).access_token;
    const member = authenticateAccount("demo_operator", tenantPassword).access_token;
    const seed = CreateSiteFromDossierInputSchema.parse({
      slug, domain: "https://site.example", locales: ["en", "zh"], default_locale: "en",
      brand_en: "Sample", brand_zh: "测试工厂", legal_name: "Sample Inc", address_en: "Sample", address_zh: "示例地址",
      contact_email: "test@example.org", contact_phone: "10000000", initial_product_name_en: "Station",
      initial_product_name_zh: "工作站", initial_product_sku: "st-01", initial_specs_markdown: "| Power | 10 | kW |",
    });
    await createAndProvisionSite(seed);
    // 测试夹具不执行模型，复核队列开始时才启用替身。
    process.env.MASTRA_API_URL = mastra;
    const review = (body?: ReviewRequest, token = admin) => call<ReviewWorkspace>("review", token, body);
    const tasks = (body?: unknown, token = admin) => call<TaskCenter>("tasks", token, body);
    const { snapshot } = await review(undefined, member);
    const input: ReviewRequest = { area: "all", mode: "joint", revision: snapshot.revision };
    for (const endpoint of ["tasks", "review"] as const) {
      await call(endpoint, "", undefined, 401);
      await call(endpoint, member, undefined, 403, "other");
    }
    await call("tasks", member, undefined, 403, "@platform");
    await call("review", member, input, 403);
    await call("tasks", member, { action: "configure", prices, limit: 20 }, 403);
    assert.equal((await tasks({ action: "configure", prices, limit: 20 })).config_events.length, 1);
    const queued = (await review(input)).latest!;
    assert.equal(queued.state, "queued");
    assert.equal((await review(input)).latest?.id, queued.id);
    await call("review", admin, { ...input, mode: "bot" }, 409);
    await call("tasks", member, { action: "cancel", id: queued.id }, 403);
    const cancelled = (await tasks({ action: "cancel", id: queued.id })).tasks[0];
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.units, 0);
    assert.equal(mock.plans + mock.reviews, 0);
    const retry = (await tasks({ action: "retry", id: queued.id })).tasks[0];
    assert.notEqual(retry.id, queued.id);
    console.log("通过 管理员和租户权限、隔离、重复提交、排队取消与手动重试");

    stop = await startReviewWorker();
    assert.equal(await queueStatus(), true);
    const paused = await waitState(retry.id, "queued");
    assert.ok(paused.run?.plan && !paused.run.review);
    assert.equal(paused.units, 2);
    assert.equal(mock.plans, 1);
    assert.equal(mock.reviews, 1);
    await stop();
    stop = await startReviewWorker();
    const complete = await waitState(retry.id, "complete", 2);
    assert.equal(mock.plans, 1);
    assert.equal(mock.reviews, 2);
    assert.equal(complete.units, 3);
    assert.equal(complete.cost, 3.25);
    assert.equal(complete.run?.review?.verdict, "consistent");
    assert.equal(complete.run?.plan?.runId, paused.run.plan.runId);
    assert.equal((await review(input)).latest?.id, retry.id);
    const visible = await tasks(undefined, member);
    const summary = await review(undefined, member);
    assert.equal(visible.usage?.used, 3);
    assert.equal(visible.config_events.length, 0);
    assert.equal(visible.services.length, 0);
    assert.equal(visible.tasks[0].actor, "管理员");
    for (const payload of [visible, summary]) {
      assert.ok(!JSON.stringify(payload).includes(complete.run.plan.runId), "租户不应收到 Mastra 运行号");
      assert.ok(!JSON.stringify(payload).includes("private-bot-id-"), "租户不应收到 Bot 运行号");
      assert.ok(!JSON.stringify(payload).includes("private-error"), "租户不应收到上游错误正文");
    }
    console.log("通过 HTTP 503 后跨执行器重启仅重试 Bot、三次计量、结论复用与运行号脱敏");

    mock.blockBot = true;
    const running = (await review({ ...input, area: "build", mode: "bot" })).latest!;
    await until(async () => mock.reviews === 3, "Bot 已收到任务");
    assert.equal((await tasks({ action: "cancel", id: running.id })).tasks[0].state, "cancelled");
    await until(async () => mock.botAborted, "运行取消后 worker 停止等待");
    mock.blockBot = false;
    await stop();
    stop = undefined;
    assert.equal((await review()).latest?.state, "cancelled");
    assert.equal((await getTask(slug, running.id))?.units, 1);
    console.log("通过 运行中取消、执行器停止等待、费用与终态保留");

    const unclaimed = (await review({ ...input, area: "maintain", mode: "mastra" })).latest!;
    assert.equal((await claimTask(slug, unclaimed.id))?.attempts, 1);
    await sql.query("UPDATE sf_tasks SET updated_at=now()-interval '5 minutes' WHERE id=$1", [unclaimed.id]);
    await closeStore();
    stop = await startReviewWorker();
    const recovered = await waitState(unclaimed.id, "complete", 2);
    assert.equal(recovered.units, 1);
    assert.equal(await updateTask(slug, unclaimed.id, 1, { state: "failed" }), false);
    console.log("通过 模拟领取后中断、数据库恢复补投与旧尝试回写拦截");

    mock.invalidToken = true;
    const failed = (await review({ ...input, area: "seo-geo", mode: "bot" })).latest!;
    await waitState(failed.id, "failed");
    mock.invalidToken = false;
    const manual = (await tasks({ action: "retry", id: failed.id })).tasks[0];
    assert.notEqual(manual.id, failed.id);
    await waitState(manual.id, "complete");
    await call("tasks", admin, { action: "retry", id: manual.id }, 409);

    mock.editDossier = true;
    const reviewsBefore = mock.reviews;
    const stale = (await review({ ...input, area: "seo-geo" })).latest!;
    await waitState(stale.id, "stale");
    assert.equal(mock.reviews, reviewsBefore);
    assert.equal((await review()).latest?.plan, undefined);
    await call("review", admin, input, 409);
    await call("tasks", admin, { action: "retry", id: failed.id }, 409);
    console.log("通过 口令错误不自动重试、人工重试、资料变化后拒收与阻断后续调用");

    await stop();
    stop = undefined;
    const latest = (await review()).snapshot;
    const requested = (await review({ ...input, revision: latest.revision })).latest!;
    const file = join(root, "apps", "platform", "data", "admin", "accounts.json");
    const original = readFileSync(file, "utf8");
    const accounts = JSON.parse(original) as Array<{ role: string; username: string }>;
    const before = mock.plans + mock.reviews;
    try {
      accounts.find((account) => account.username === "admin")!.role = "tenant";
      writeFileSync(file, JSON.stringify(accounts), "utf8");
      stop = await startReviewWorker();
      assert.equal((await waitState(requested.id, "failed")).units, 0);
      assert.equal(mock.plans + mock.reviews, before);
    } finally {
      writeFileSync(file, original, "utf8");
    }
    await tasks({ action: "configure", prices, limit: 0 });
    await call("review", admin, { ...input, revision: latest.revision }, 429);
    assert.equal(mock.unexpected, 0);
    console.log("通过 管理员权限撤回、执行前拦截与站点配额限制");
    await stop();
    stop = undefined;
    await tasks({ action: "configure", prices, limit: 60 });
    stop = await startReviewWorker();
    const operate = await createTask({
      tenant: slug,
      actor: "system:scheduler",
      kind: "operate",
      revision: latest.revision,
      key: "operate-cycle-queue-test",
    });
    assert.equal(operate.state, "running");
    assert.equal(operate.attempts, 1);
    assert.equal(operate.stage, "开始自运营周期");
    assert.equal(
      (await createTask({
        tenant: slug,
        actor: "system:scheduler",
        kind: "operate",
        revision: latest.revision,
        key: "operate-cycle-queue-test",
      })).id,
      operate.id,
    );
    assert.equal((await pendingTasks()).some((item) => item.id === operate.id), false);
    await chargeTask(slug, operate.id, 1, "mastra");
    assert.equal(await updateTask(slug, operate.id, 1, {}), true);
    await sleep(2_300);
    const activeOperate = await getTask(slug, operate.id);
    assert.equal(activeOperate?.state, "running");
    assert.equal(activeOperate?.units, 1);
    await call("tasks", admin, { action: "cancel", id: operate.id }, 409);
    const memberOperate = (await tasks(undefined, member)).tasks.find((item) => item.id === operate.id);
    assert.equal(memberOperate?.actor, "系统");
    assert.equal(await updateTask(slug, operate.id, 1, { state: "complete", stage: "自运营周期完成" }), true);

    const expiredOperate = await createTask({
      tenant: slug,
      actor: "system:scheduler",
      kind: "operate",
      revision: latest.revision,
      key: "operate-cycle-timeout-test",
    });
    await sql.query("UPDATE sf_tasks SET updated_at = now() - interval '5 minutes' WHERE id = $1", [expiredOperate.id]);
    const timedOutOperate = await waitState(expiredOperate.id, "failed", 1);
    assert.equal(timedOutOperate.stage, "自运营超时");
    await call("tasks", admin, { action: "retry", id: expiredOperate.id }, 409);
    assert.equal(mock.unexpected, 0);
    await stop();
    stop = undefined;
    console.log("通过 自运营任务直入运行、心跳计量、租户脱敏与超时不入队验证");

    await verifyBuildQueue({ root, admin, member, seed, until });
    if (process.env.SITEFORGE_TEST_BROWSER === "1") {
      process.chdir(base);
      const { verifyBlockQueue } = await import("./verify-block-queue");
      await verifyBlockQueue(root);
    }
  } finally {
    mock.blockBot = false;
    await stop?.();
    await closeStore();
    process.chdir(base);
    globalThis.fetch = previous;
    try {
      assert.equal(queue.name, queueName);
      await queue.obliterate({ force: true });
      await (await queue.client).del(queueName + ":worker-ready", queueName + ":workers");
    } finally {
      await queue.close();
      await sql.query("DROP SCHEMA " + schema + " CASCADE");
      await sql.end();
      assert.ok(dirname(root) === tmpdir() && root.startsWith(join(tmpdir(), "sf-queue-test-")));
      rmSync(root, { recursive: true, force: true });
    }
  }
}

verify().catch((error: unknown) => {
  const where = error instanceof Error ? error.stack?.split("\n").find((line) => line.includes("test-queue.ts")) : "";
  console.error("队列验收失败", error instanceof assert.AssertionError ? error.message : "请检查本地服务和测试环境", where);
  process.exitCode = 1;
});
