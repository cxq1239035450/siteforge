/** 建站使用真实 PostgreSQL、Redis、后台鉴权和执行器，只有模型请求使用内存替身。 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { NextRequest } from "next/server";
import type { BuildJobReceipt, CreateSiteFromDossierInput, TaskCenter, TaskItem } from "../packages/contracts/src/index";
import { POST as submit } from "../apps/platform/src/app/api/admin/sites/[slug]/build-run/route";
import { POST as create } from "../apps/platform/src/app/api/admin/sites/route";
import { POST as action } from "../apps/platform/src/app/api/admin/sites/[slug]/tasks/route";
import { GET as inspect } from "../apps/platform/src/app/api/admin/sites/[slug]/build-versions/route";
import { startReviewWorker } from "../apps/platform/src/lib/task-queue";
import { getTask, updateTask } from "../apps/platform/src/lib/task-store";
import { buildFiles } from "../apps/platform/src/lib/build-files";
import { readSiteJobLock } from "../apps/platform/src/lib/site-job-lock";
import { stageMaterialUpload, inspectMaterialUpload, pruneExpiredMaterialUploads } from "../apps/platform/src/lib/material-uploads";
import { parseStructuredMaterial, MATERIALS_MARKDOWN_TEMPLATE } from "../packages/ingestor/src/index";
import { loadPublishedSite } from "../apps/platform/src/lib/tenant-store";

type Input = {
  root: string; seed: CreateSiteFromDossierInput; admin: string; member: string;
  until: (check: () => Promise<boolean>, label: string) => Promise<void>;
};

/** 暂停发生在第六阶段（复核），重启 worker 后验证前五个检查点与计量严格一致。 */
export async function verifyBuildQueue({ root, seed, admin, member, until }: Input) {
  const { slug } = seed;
  let hold = true;
  let interrupted = false;
  const calls = { plan: 0, review: 0 };
  const outputs = new Map<string, Record<string, unknown>>();
  const additionalCalls: string[] = [];
  const previous = globalThis.fetch;
  let stop: Awaited<ReturnType<typeof startReviewWorker>> | undefined;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://mastra.invalid");
    const id = url.searchParams.get("runId") ?? url.pathname.split("/").at(-1)!;
    if (url.pathname.endsWith("/create-run")) return Response.json({ runId: id });
    if (url.pathname.endsWith("/cancel")) return Response.json({});
    if (url.pathname.endsWith("/start")) {
      const { inputData } = JSON.parse(String(init?.body));
      const choices = inputData.jsonSchema.properties;
      if (choices.headline) {
        additionalCalls.push("copy");
        outputs.set(id, { headline: {}, subheadline: {}, company_summary: {}, products: [], categories: [] });
      } else if (choices.archetype_id) {
        additionalCalls.push("architecture");
        outputs.set(id, { archetype_id: choices.archetype_id.enum[0], concept_name: "工业设计", concept_tagline: "设备选型",
          design_thesis: "优先展示结构化工程参数和可核验的制造能力，简化选型和询盘路径。" });
      } else if (choices.pages) {
        additionalCalls.push("industry");
        outputs.set(id, { pages: choices.pages.items.enum.slice(0, 1) });
      } else if (choices.journey) {
        calls.plan++;
        outputs.set(id, { journey: "collections", cards: "flat", hero: "banner", detail: "sampling",
          question: "features", proof: "facilities", ...(choices.skeleton ? { skeleton: choices.skeleton.enum[0] } : { layout: "standard" }) });
      } else if (choices.navigation) {
        calls.review++;
        outputs.set(id, { navigation: "keep", productFaq: "keep", duplicateSummaries: "keep", missingDescriptions: "keep" });
      } else {
        console.error("未覆盖的模型契约", Object.keys(choices));
        assert.fail("建站回执缺少测试替身");
      }
      return Response.json({});
    }
    const answer = outputs.get(id);
    if (!answer) return Response.json({}, { status: 404 });
    if (hold && answer.navigation) {
      try { await delay(10000, undefined, { signal: init?.signal ?? undefined }); }
      catch (err) { interrupted = true; throw err; }
    }
    const output = JSON.stringify({ status: "SUCCESS", structured_output: answer });
    return Response.json({ status: "success", result: { engine: "agy", output, durationMs: 1 } });
  };

  /** 直接调用路由，验证与前端请求一致的返回码及工作区隔离。 */
  async function api<T>(route: "submit" | "create" | "action" | "inspect", data: unknown, code = 200,
    token = admin, tenant = slug): Promise<T> {
    const req = new Request("http://localhost/api/admin/sites/" + tenant + (route === "inspect" ? "?task=" + data : ""), {
      method: route === "inspect" ? "GET" : "POST", body: route === "inspect" ? undefined : JSON.stringify(data),
      headers: { authorization: "Bearer " + token, "Content-Type": "application/json" },
    }) as NextRequest;
    const context = { params: Promise.resolve({ slug: tenant }) };
    const response = route === "submit" ? await submit(req, context) : route === "create" ? await create(req)
      : route === "action" ? await action(req, context) : await inspect(req, context);
    const payload = await response.json();
    assert.equal(response.status, code, route + " 响应状态错误 " + response.status + " " + payload.message);
    return payload.data;
  }

  /** 发现意外终态立即报错，避免把实际原因隐藏为等待超时。 */
  async function expected(id: string, state: TaskItem["state"], tenant = slug) {
    await until(async () => {
      const task = await getTask(tenant, id);
      if (task && task.state !== state && ["failed", "stale", "cancelled"].includes(task.state))
        assert.fail("建站异常 " + task.state + " " + task.stage + " " + task.error);
      return task?.state === state;
    }, "建站 " + state);
    return (await getTask(tenant, id))!;
  }

  try {
    // 临时样本站先沿用已确认的设计方案，再模拟尚未保存设计方案的旧站。
    const brief = join(buildFiles(root, slug, randomUUID()).source.artifactsDir, "web-designer-brief.json");
    if (existsSync(brief)) {
      const saved = (await api<BuildJobReceipt>("submit", { request_id: randomUUID() }, 202)).task;
      stop = await startReviewWorker();
      const complete = await expected(saved.id, "complete");
      await stop(); stop = undefined;
      assert.deepEqual(calls, { plan: 0, review: 0 });
      assert.deepEqual(additionalCalls, ["copy"]);
      assert.equal(complete.units, 1);
      additionalCalls.length = 0;
      renameSync(brief, brief + ".fixture");
      console.log("通过 已确认设计方案复用与模型计量");
    }
    await api("submit", {}, 403, member);
    await api("submit", { parent: randomUUID(), from: "critic-qa-agent" }, 409);
    await api("submit", { parent: randomUUID() }, 400);
    const ticket = { request_id: randomUUID() };
    const first = (await api<BuildJobReceipt>("submit", ticket, 202)).task;
    const { id } = first;
    const files = buildFiles(root, slug, id);
    const before = readFileSync(files.source.siteCompiledJsonFile);
    const beforeTemplate = [files.source.structureFile, files.source.designFile].map(file => readFileSync(file));
    assert.equal((await api<BuildJobReceipt>("submit", ticket, 202)).task.id, id);
    await api("inspect", id, 403, member);
    await api("inspect", id, 404, admin, "unrelated");
    await api("action", { action: "pause", id }, 403, member);
    await api("action", { action: "pause", id });
    assert.equal((await api<TaskItem>("inspect", id)).state, "paused");
    await api("submit", { parent: randomUUID(), from: "critic-qa-agent" }, 409);
    await api("action", { action: "resume", id });
    stop = await startReviewWorker();
    await until(async () => {
      const item = await getTask(slug, id);
      if (item && !["running", "queued"].includes(item.state)) {
        assert.fail("复核前意外终止 " + [item.state, item.stage, item.error, item.units, JSON.stringify(calls)].join(" "));
      }
      return calls.review === 1;
    }, "第六阶段");
    assert.equal((await getTask(slug, id))?.build?.progress, 5);
    const firstExtra = additionalCalls.length;
    await api("action", { action: "pause", id });
    await until(async () => interrupted && !readSiteJobLock(slug).busy, "中止复核并释放锁");
    assert.equal((await getTask(slug, id))?.state, "paused");
    assert.equal(existsSync(files.result), false);
    assert.ok(existsSync(files.checkpoint(5)) && !existsSync(files.checkpoint(6)));
    await stop(); stop = undefined;
    hold = false;
    await api("action", { action: "resume", id });
    stop = await startReviewWorker();
    const finished = await expected(id, "complete");
    assert.deepEqual(calls, { plan: 1, review: 2 });
    assert.equal(additionalCalls.length, firstExtra, "恢复复核时不应重跑上游模型");
    assert.equal(finished.units, 3 + firstExtra);
    assert.equal(finished.attempts, 2);
    assert.equal(finished.build?.outcome, "blocked");
    assert.equal(await updateTask(slug, id, 1, { state: "failed" }), false);
    const run = JSON.parse(readFileSync(files.result, "utf8"));
    assert.deepEqual(run.steps.slice(0, 6).map((s: { reused?: boolean }) => !!s.reused), [true, true, true, true, true, false]);
    assert.deepEqual(before, readFileSync(files.source.siteCompiledJsonFile));
    assert.deepEqual(beforeTemplate, [files.source.structureFile, files.source.designFile].map(file => readFileSync(file)));
    console.log("通过 建站 202、重复提交、暂停、执行器重启续跑、五阶段复用、计量与旧尝试隔离");

    const next = (await api<BuildJobReceipt>("submit", { parent: id, from: "critic-qa-agent" }, 202)).task;
    const rerun = await expected(next.id, "complete");
    assert.equal(rerun.units, 1);
    assert.deepEqual(calls, { plan: 1, review: 3 });
    await stop(); stop = undefined;
    const stale = (await api<BuildJobReceipt>("submit", {}, 202)).task;
    const original = readFileSync(files.source.dossierFile);
    writeFileSync(files.source.dossierFile, Buffer.concat([original, Buffer.from("\n")]));
    await api("submit", { parent: id, from: "critic-qa-agent" }, 409);
    stop = await startReviewWorker();
    assert.equal((await expected(stale.id, "stale")).units, 0);
    await stop(); stop = undefined;
    writeFileSync(files.source.dossierFile, original);
    assert.deepEqual(before, readFileSync(files.source.siteCompiledJsonFile));
    console.log("通过 只重跑指定角色与下游、资料变化拒绝执行、正式文件不变");

    const fresh = "queue-new-site";
    const body = { ...seed, slug: fresh, domain: "https://queue-site.example" };
    const creating = (await api<BuildJobReceipt>("create", body, 202)).task;
    await api("action", { action: "cancel", id: creating.id }, 200, admin, fresh);
    const retried = await api<TaskCenter>("action", { action: "retry", id: creating.id }, 200, admin, fresh);
    const attempt = retried.tasks[0];
    assert.notEqual(attempt.id, creating.id);
    stop = await startReviewWorker();
    const done = await expected(attempt.id, "complete", fresh);
    assert.deepEqual(additionalCalls.slice(firstExtra).sort(), ["architecture", "copy"]);
    assert.equal(done.units, 2);
    assert.equal(loadPublishedSite(fresh), null);
    assert.ok(existsSync(buildFiles(root, fresh, done.id).result));
    assert.equal((await getTask(fresh, creating.id))?.units, 0);
    console.log("通过 未注册新站取消、手工重试、独立候选生成、未审批不对外展示");
    await stop();
    stop = undefined;

    const slugMaterials = "queue-uploaded";
    const file = { name: "source.md", buffer: Buffer.from(MATERIALS_MARKDOWN_TEMPLATE) };
    const staged = stageMaterialUpload("admin", [file]);
    const upload = inspectMaterialUpload(staged.upload_id, "admin");
    const input = { slug: slugMaterials, domain: "https://queued-materials.example", locales: ["zh", "en"], default_locale: "zh",
      materials: parseStructuredMaterial(file.name, file.buffer.toString()).draft, upload_id: staged.upload_id };
    const uploaded = (await api<BuildJobReceipt>("create", input, 202)).task;
    writeFileSync(join(upload.dir, "meta.json"), JSON.stringify({ ...upload.meta, created_at: "2000-01-01T00:00:00.000Z" }));
    assert.ok(pruneExpiredMaterialUploads() > 0);
    await api("action", { action: "cancel", id: uploaded.id }, 200, admin, slugMaterials);
    const nextUpload = (await api<TaskCenter>("action", { action: "retry", id: uploaded.id }, 200, admin, slugMaterials)).tasks[0];
    stop = await startReviewWorker();
    await expected(nextUpload.id, "complete", slugMaterials);
    const queued = buildFiles(root, slugMaterials, nextUpload.id);
    for (const paths of [queued.candidate, queued.source])
      assert.deepEqual(readFileSync(join(paths.rawDir, "materials", file.name)), file.buffer);
    assert.equal(loadPublishedSite(slugMaterials), null);
    console.log("通过 上传建站原件过期清理后独立重试，候选与归档原件逐字节一致");
  } finally {
    hold = false;
    await stop?.();
    globalThis.fetch = previous;
  }
}
