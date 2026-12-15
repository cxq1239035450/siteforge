/** @file 真实联调。固定公开参考网址和虚构档案，隔离数据库、队列和站点文件。 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { CreateSiteFromDossierInputSchema } from "../packages/contracts/src/index";
import { authenticateAccount, requireTaskAdmin, AdminHttpError } from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";
import { dbReady, getTask, getUsage, listTasks, closeStore } from "../apps/platform/src/lib/task-store";
import { startReviewWorker, queueStatus, enqueueReview } from "../apps/platform/src/lib/task-queue";
import { readReviewWorkspace } from "../apps/platform/src/lib/automation-review";

const load = createRequire(new URL("../apps/platform/package.json", import.meta.url));
const { Client } = load("pg") as typeof import("../apps/platform/node_modules/@types/pg");
const { Queue } = load("bullmq") as typeof import("../apps/platform/node_modules/bullmq");
const schema = "sf_smoke_" + randomUUID().replaceAll("-", "");
const slug = "sf-integration";
const actor = "admin";
const base = process.cwd();

/** 建站采集、联合复核和费用记录用同一条隔离数据验证。 */
async function verify() {
  const db = new URL(process.env.SITEFORGE_DATABASE_URL || "");
  const redis = new URL(process.env.SITEFORGE_REDIS_URL || "");
  for (const service of [db, redis]) assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(service.hostname) && !service.search);
  assert.equal(process.env.RAKAZO_SITEFORGE_BOT, "SiteForge 站点复核");
  assert.equal(process.env.CRAWLER_PROVIDER, "crawler-hub");
  const sql = new Client({ connectionString: db.href });
  await sql.connect();
  await sql.query("CREATE SCHEMA " + schema);
  const root = mkdtempSync(join(tmpdir(), "sf-integration-"));
  const queueName = schema.replaceAll("_", "-");
  let stop: (() => Promise<void>) | undefined;
  try {
    db.searchParams.set("options", "-c search_path=" + schema);
    process.env.SITEFORGE_DATABASE_URL = db.href;
    process.env.SITEFORGE_QUEUE_NAME = queueName;
    process.env.SITEFORGE_AUTH_SECRET = randomUUID();
    process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD = randomUUID();
    process.env.SITEFORGE_BOOTSTRAP_TENANT_PASSWORD = randomUUID();
    mkdirSync(join(root, "tenants"));
    process.chdir(root);
    authenticateAccount(actor, process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD);
    await dbReady();
    stop = await startReviewWorker();
    assert.ok(await queueStatus(), "执行器未就绪");
    console.log("PostgreSQL、Redis、BullMQ 执行器已就绪");
    const site = await createAndProvisionSite(CreateSiteFromDossierInputSchema.parse({
      slug, brand_en: "Sample", brand_zh: "演示工厂", legal_name: "Sample Inc", domain: "https://sample.example",
      locales: ["en","zh"], default_locale: "en", contact_email: "test@example.org", contact_phone: "10000000000",
      address_en: "Sample", address_zh: "示例地址", initial_product_name_en: "Station", initial_product_name_zh: "工作站",
      initial_product_sku: "test-01", initial_specs_markdown: "|Power|10|kW|\n|Weight|150|kg|",
      reference_url: "https://example.org/",
    }), { actor, authorize: () => requireTaskAdmin(actor) });
    const crawl = (await listTasks(slug)).find(row => row.kind === "crawl");
    assert.ok(crawl?.state === "complete" && crawl.provider_id);
    console.log("Crawler Hub", crawl.provider_id, "托管页面数", site.pages_count);
    const { snapshot } = await readReviewWorkspace(slug);
    const input = { area: "all", mode: "joint", revision: snapshot.revision } as const;
    const { latest } = await enqueueReview(slug, input, actor);
    assert.ok(latest);
    console.log("联合任务", latest.id, "检查数", snapshot.checks.length);
    const end = Date.now() + 21 * 60_000;
    let prior = "";
    while (Date.now() < end) {
      const row = await getTask(slug, latest.id);
      assert.ok(row);
      if (row.stage !== prior) {
        prior = row.stage;
        console.log(new Date().toISOString(), row.stage, row.run?.plan?.runId || "", row.run?.review?.runId || "");
      }
      if (!["running", "queued"].includes(row.state)) {
        if (row.state !== "complete") throw new AdminHttpError(502, row.error || row.stage);
        const result = (await readReviewWorkspace(slug)).latest;
        assert.ok(result?.plan && result.review?.verdict);
        assert.equal((await enqueueReview(slug, input, actor)).latest?.id, latest.id);
        assert.equal((await listTasks(slug)).length, 2);
        console.log("Mastra 建议数",result.plan.suggestions.length,"Bot 判定",result.review.verdict,
          "Bot 建议数", result.review.suggestions.length, "调用计数", (await getUsage(slug)).used, "同版本去重通过");
        return;
      }
      await sleep(1500);
    }
    throw new AdminHttpError(504, "联调超时");
  } finally {
    await stop?.();
    await closeStore();
    process.chdir(base);
    assert.ok(dirname(root) === tmpdir() && root.startsWith(join(tmpdir(), "sf-integration-")));
    rmSync(root, { recursive: true, force: true });
    await sql.query("DROP SCHEMA " + schema + " CASCADE");
    await sql.end();
    if (stop) {
      const queue = new Queue(queueName, { connection: {
        host: redis.hostname, port: Number(redis.port || 6379), db: Number(redis.pathname.slice(1) || 0),
        username: decodeURIComponent(redis.username) || undefined, password: decodeURIComponent(redis.password) || undefined,
        maxRetriesPerRequest: 1, connectTimeout: 3000,
      } });
      queue.on("error", () => undefined);
      try {
        assert.ok(queue.name === queueName && /^sf-smoke-[a-f0-9]{32}$/.test(queue.name));
        await queue.obliterate({ force: true });
        await (await queue.client).del(queueName + ":worker-ready");
      } finally {
        await queue.close();
      }
    }
  }
}

verify().catch((error: unknown) => {
  console.error("联调未完成", error instanceof AdminHttpError ? error.message :
    error instanceof Error ? error.name + " " + error.stack?.split("\n").find(line => line.includes("smoke-knowframe.ts")) : "");
  process.exitCode = 1;
});
