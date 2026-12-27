/**
 * @file PostgreSQL 任务库本地集成验证
 * @description 仅操作回环地址数据库的随机独立 schema，不发送外部任务、不操作现有租户。
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ReviewRun } from "../packages/contracts/src/index";
import { resolveTenantWorkspacePaths } from "../packages/generator/src/workspace-layout";
import { writeJson } from "../apps/platform/src/lib/build-files";
import { fieldReport, issueVitalTicket } from "../apps/platform/src/lib/field-vitals";
import { pinLiveVersion, promoteVersion } from "../apps/platform/src/lib/release-store";
import { defaultSchedule, runDueOperations } from "../apps/platform/src/lib/site-ops";
import { POST as recordMetric } from "../apps/platform/src/app/api/vitals/route";
import {
  cancelTask, chargeTask, claimTask, closeStore, createTask, dbReady, getTask, getUsage,
  latestReview, listConfigEvents, listTasks, pendingTasks, setUsage, updateTask,
  expireVitalSamples, vitalPercentiles,
} from "../apps/platform/src/lib/task-store";

const requirePlatform = createRequire(new URL("../apps/platform/package.json", import.meta.url));
const { Client } = requirePlatform("pg") as typeof import("../apps/platform/node_modules/@types/pg");
const schema = "sf_test_" + randomUUID().replaceAll("-", "");
const tenant = schema + "_a";
const other = schema + "_b";
const revision = "a".repeat(64);
const actor = "test-operator";

/** 构造与请求关联的全新复核版本。 */
function review(slug: string, key: string, version = revision) {
  const now = new Date().toISOString();
  const run: ReviewRun = {
    id: randomUUID(), tenant_id: slug, reviewer_version: "b".repeat(64), state: "queued",
    mode: "joint", area: "all", revision: version, started_at: now, updated_at: now,
  };
  return { tenant: slug, actor, kind: "review" as const, revision: version, key, run };
}

/** 验证正式版本签名、并发去重、滚动 P75、样本门槛和版本隔离。 */
async function verifyVitals(admin: InstanceType<typeof Client>) {
  const root = mkdtempSync(join(tmpdir(), "sf-field-test-"));
  const slug = "demo-industrial";
  const domain = "https://example-automation.com";
  const names = ["SITEFORGE_ROOT", "SITEFORGE_VITALS_SECRET", "SITEFORGE_LIVE_ORIGINS", "SITEFORGE_SMTP_HOST"];
  const saved = names.map(key => process.env[key]);
  try {
    Object.assign(process.env, { SITEFORGE_ROOT: root, SITEFORGE_VITALS_SECRET: randomUUID(),
      SITEFORGE_LIVE_ORIGINS: JSON.stringify({ [slug]: domain }), SITEFORGE_SMTP_HOST: "" });
    const paths = resolveTenantWorkspacePaths(root, slug);
    cpSync(resolve("tests/fixtures/workspaces", slug), paths.workspaceDir, { recursive: true });
    const release = pinLiveVersion(paths).active!.id;
    const headers = new Headers({ host: "example-automation.com", origin: domain, "content-type": "application/json",
      "x-siteforge-public-host": "example-automation.com" });
    const schedule = { ...defaultSchedule, field_vitals: true };
    const ticket = () => issueVitalTicket(slug, headers, domain);
    assert.equal(ticket(), undefined);
    writeJson(join(paths.artifactsDir, "operations/schedule.json"), schedule);
    for (const key of ["dnt", "sec-gpc", "x-siteforge-live-check", "next-router-prefetch"]) {
      headers.set(key, "1");
      assert.equal(ticket(), undefined);
      headers.delete(key);
    }
    const sample = ticket()!;
    assert.ok(sample);
    const post = async (name: string, value: number, proof = ticket()!, origin = domain, extra = {}) => {
      const body = JSON.stringify({ name, value, ticket: proof, ...extra });
      const result = await recordMetric(new Request(domain + "/api/vitals", {
        method: "POST", body, headers: { ...Object.fromEntries(headers), origin, "content-length": String(Buffer.byteLength(body)) },
      }));
      return result.status;
    };
    assert.equal(await post("INP", -1, sample), 400);
    assert.equal(await post("LCP", 80, sample, domain, { url: "/" }), 400);
    assert.equal(await post("CLS", 0, sample, "https://wrong.example"), 403);
    assert.equal(await post("INP", 33, { ...sample, slug: "different-site" }), 403);
    assert.equal(await post("INP", 33, { ...sample, at: Date.now() - 4_000_000 }), 403);
    assert.deepEqual((await Promise.all([post("LCP", 2000, sample), post("LCP", 2000, sample)])).sort(), [204, 403]);
    assert.equal(await post("CLS", 0.05, sample), 204);
    assert.deepEqual((await fieldReport(slug, release, schedule)).readings[0].state, "insufficient");
    for (let i = 0; i < 39; i++) {
      const proof = ticket()!;
      assert.equal(await post("INP", i < 25 ? 150 : 300, proof), 204);
      assert.equal(await post("LCP", i < 29 ? 2000 : 3700, proof), 204);
      assert.equal(await post("CLS", 0.05, proof), 204);
    }
    const report = await fieldReport(slug, release, schedule);
    assert.deepEqual(report.readings.map(item => [item.name, item.p75, item.samples, item.state]),
      [["LCP", 2000, 40, "within"], ["CLS", 0.05, 40, "within"], ["INP", 300, 39, "over"]]);
    await runDueOperations(slug, true);
    const next = randomUUID();
    promoteVersion(paths, paths.siteDir, next, "smoke");
    assert.equal(await post("INP", 55, sample), 403);
    assert.equal((await vitalPercentiles(slug, next)).length, 0);
    assert.equal((await vitalPercentiles("unrelated", release)).length, 0);
    await admin.query("UPDATE sf_vital_once SET expires_at=now()-interval '2 hours'");
    await admin.query("UPDATE sf_vital_histogram SET day=current_date-30");
    assert.equal((await vitalPercentiles(slug, release)).length, 0);
    await expireVitalSamples();
    for (const table of ["sf_vital_histogram", "sf_vital_once"]) {
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM " + table)).rows[0].n, 0);
    }
    console.log("真实数据库验证通过，体验指标按租户与版本隔离，重复请求、预算、过期清理正常");
  } finally {
    for (const [i, key] of names.entries()) {
      if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i];
    }
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** 在隔离的数据库命名空间中检查真实并发和中断恢复。 */
async function verify(): Promise<void> {
  const url = new URL(process.env.SITEFORGE_DATABASE_URL ?? "");
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && !url.search);
  const admin = new Client({ connectionString: url.href });
  await admin.connect();
  await admin.query("CREATE SCHEMA " + schema);
  try {
    await admin.query("SET search_path TO " + schema);
    url.searchParams.set("options", "-c search_path=" + schema);
    process.env.SITEFORGE_DATABASE_URL = url.href;
    await Promise.all([dbReady(), dbReady()]);
    await verifyVitals(admin);
    assert.ok((await admin.query("SELECT COUNT(*)::int AS count FROM sf_task_migrations")).rows[0].count >= 1);
    const defaults = await getUsage(tenant);
    assert.deepEqual(defaults, {
      limit: 100, day: new Date().toISOString().slice(0, 10), used: 0,
      cost: 0, prices: { crawl: 0, bot: 0, mastra: 0 },
    });

    const prices = { crawl: 0.000001, bot: 3.5, mastra: 0.1 };
    await setUsage(tenant, actor, 3, prices);
    await assert.rejects(setUsage(tenant, actor, 3, { ...prices, crawl: 0.0000001 }), { status: 400 });
    const duplicates = await Promise.all(Array.from({ length: 8 }, () => createTask(review(tenant, "same"))));
    const id = duplicates[0].id;
    assert.ok(duplicates.every((item) => item.id === id && item.attempts === 0));
    assert.equal((await getUsage(tenant)).used, 0);
    await assert.rejects(createTask(review(tenant, "another")), { status: 409 });
    assert.equal(await getTask(other, id), null);
    assert.equal(await claimTask(other, id), null);
    await assert.rejects(cancelTask(other, id, actor), { status: 404 });
    const parallel = await createTask(review(other, "same"));
    assert.notEqual(parallel.id, id);
    const claims = await Promise.all(Array.from({ length: 8 }, () => claimTask(tenant, id)));
    assert.equal(claims.filter(Boolean).length, 1);
    assert.equal(await updateTask(tenant, id, 1, { stage: "处理", provider_id: "provider-demo" }), true);
    await chargeTask(tenant, id, 1, "mastra");
    assert.equal(await updateTask(tenant, id, 1, { state: "queued", stage: "重试" }), true);
    assert.equal((await claimTask(tenant, id))?.attempts, 2);
    assert.equal(await updateTask(tenant, id, 1, { state: "complete" }), false);
    await assert.rejects(chargeTask(tenant, id, 1, "mastra"), { status: 409 });
    await chargeTask(tenant, id, 2, "bot");
    assert.equal(await updateTask(tenant, id, 2, {}), true);
    assert.equal(await updateTask(tenant, id, 2, { state: "complete", stage: "完成" }), true);
    assert.equal((await createTask(review(tenant, "same"))).id, id);
    assert.equal((await latestReview(tenant))?.cost, 3.6);

    const crawls = await Promise.all(Array.from({ length: 8 }, () =>
      createTask({ tenant, actor, revision, key: randomUUID(), kind: "crawl" })));
    const receipts = await Promise.allSettled(crawls.map((item) => chargeTask(tenant, item.id, item.attempts, "crawl")));
    assert.equal(receipts.filter((item) => item.status === "fulfilled").length, 1);
    assert.ok(receipts.every((item) => item.status === "fulfilled" || item.reason.status === 429));
    assert.deepEqual(await getUsage(tenant), { ...defaults, limit: 3, prices, used: 3, cost: 3.600001 });
    await assert.rejects(createTask(review(tenant, "quota")), { status: 429 });
    assert.equal((await createTask(review(tenant, "same"))).id, id);
    assert.equal((await latestReview(tenant))?.id, id);
    await assert.rejects(cancelTask(tenant, crawls[0].id, actor), { status: 409 });
    await setUsage(tenant, actor, 100, { ...prices, crawl: 1 });
    assert.equal((await getUsage(tenant)).cost, 3.600001);

    for (let n = 0; n < 11; n++) await setUsage(other, "operator-" + n, 4, prices);
    assert.equal((await listConfigEvents(tenant)).length, 2);
    const history = await listConfigEvents(other);
    assert.equal(history.length, 10);
    assert.equal(history[0].actor, "operator-10");
    assert.equal((await getUsage(other)).used, 0);
    const cancelled = await cancelTask(other, parallel.id, actor);
    assert.equal(cancelled.state, "cancelled");
    assert.equal(await claimTask(other, parallel.id), null);
    const retry = await createTask(review(other, "same"));
    assert.notEqual(retry.id, parallel.id);
    for (let attempt = 1; attempt <= 3; attempt++) {
      assert.equal((await claimTask(other, retry.id))?.attempts, attempt);
      await admin.query("UPDATE sf_tasks SET updated_at = now() - interval '5 minutes' WHERE state='running'");
      const recovered = await pendingTasks();
      assert.equal(recovered.some((item) => item.id === retry.id), attempt < 3);
      assert.equal(await updateTask(other, retry.id, attempt, {}), false);
    }
    assert.equal((await getTask(other, retry.id))?.state, "failed");
    assert.equal((await getTask(tenant, crawls[0].id))?.state, "failed");
    const next = await createTask(review(other, "same"));
    await claimTask(other, next.id);
    await cancelTask(other, next.id, actor);
    assert.equal(await updateTask(other, next.id, 1, { state: "complete" }), false);
    const changed = await createTask(review(tenant, "same", "c".repeat(64)));
    assert.notEqual(changed.id, id);
    await closeStore();
    await dbReady();
    assert.equal((await listTasks(tenant, 1))[0].id, changed.id);
    const previous = await getTask(tenant, id);
    assert.equal(previous?.state, "complete");
    assert.equal(previous?.run?.state, "complete");
    assert.equal(previous?.units, 2);
    assert.equal(previous?.provider_id, "provider-demo");
    assert.ok(previous?.events.some((item) => item.message === "重试"));
    await admin.query("UPDATE sf_task_usage SET day = day - 1");
    assert.equal((await getUsage(tenant)).used, 0);
    assert.equal((await getUsage(tenant)).cost, 0);
    await setUsage(tenant, actor, 0, prices);
    assert.equal((await claimTask(tenant, changed.id))?.attempts, 1);
    await assert.rejects(chargeTask(tenant, changed.id, 1, "mastra"), { status: 429 });
    assert.equal((await getTask(tenant, changed.id))?.units, 0);
    console.log("通过：迁移、并发提交与领取、取消、租户隔离、日限额、计费精度、配置审计、超时恢复和历史版本。");
  } finally {
    await closeStore();
    await admin.query("DROP SCHEMA " + schema + " CASCADE");
    await admin.end();
  }
}

verify().catch((error: unknown) => {
  if (error instanceof assert.AssertionError) console.error(error.message);
  else console.error("任务库测试失败，请检查本地数据库连接及临时 schema 权限", error instanceof Error ? error.name : "");
  process.exitCode = 1;
});
