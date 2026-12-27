/** @file 在 test-queue 的一次性数据库和工作区内实测锻造、双视口验收、审批与跨站复用。 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { EnterpriseDossierSchema } from "../packages/contracts/src/index";
import { resolveTenantWorkspacePaths, SiteGeneratorEngine } from "../packages/generator/src/index";
import { loadTenantDossier, readBlueprint } from "../apps/platform/src/lib/admin-service";
import { blockTemplate, styleTemplate } from "../apps/platform/src/lib/block-ast";
import { blockEvidence, blockWorkspace, decideBlock, queueBlock } from "../apps/platform/src/lib/block-forge";
import { writeJson } from "../apps/platform/src/lib/build-files";
import { startReviewWorker } from "../apps/platform/src/lib/task-queue";
import { getTask } from "../apps/platform/src/lib/task-store";

/** 只替换付费模型的网络端点，使用真实 PostgreSQL、Redis 和 Playwright。 */
export async function verifyBlockQueue(root: string) {
  const slug = "block-source";
  const other = "block-target";
  const src = EnterpriseDossierSchema.parse(JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8")));
  const paths = resolveTenantWorkspacePaths(root, slug);
  const destination = resolveTenantWorkspacePaths(root, other);
  writeJson(paths.dossierFile, { ...src, tenantId: slug });
  const clone = structuredClone(src);
  clone.products[0].names.en = "Different product";
  writeJson(destination.dossierFile, { ...clone, tenantId: other });
  const previous = globalThis.fetch;
  const vision = process.env.MASTRA_VISION;
  process.env.MASTRA_VISION = "1";
  let invalid = false;
  let generated = 0;
  let judged = 0;
  const outputs = new Map<string, object>();
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://mastra.invalid");
    const id = url.searchParams.get("runId") ?? url.pathname.split("/").at(-1)!;
    if (url.pathname.endsWith("/create-run")) return Response.json({ runId: id });
    if (url.pathname.endsWith("/start")) {
      const { inputData } = JSON.parse(String(init?.body));
      if (inputData.jsonSchema.properties.tsx) {
        generated++;
        outputs.set(id, { tsx: invalid || generated === 1 ? "unsupported" : blockTemplate("article", ["name", "detail", "link"]),
          css: styleTemplate });
      } else {
        assert.equal(inputData.images.length, 2);
        judged++;
        outputs.set(id, { score: judged === 1 ? 72 : 90, issues: [] });
      }
      return Response.json({});
    }
    if (!outputs.has(id)) return Response.json({}, { status: 404 });
    const output = JSON.stringify({ status: "SUCCESS", structured_output: outputs.get(id) });
    return Response.json({ status: "success", result: { engine: "agy", output, durationMs: 1 } });
  };
  /** 等待数据库记录进入终态，超时和意外失败均立即报告。 */
  async function complete(id: string) {
    const end = Date.now() + 120_000;
    while (Date.now() < end) {
      const task = await getTask(slug, id);
      if (task?.state === "complete") return task;
      if (!task || !["queued", "running"].includes(task.state)) assert.fail(task?.error || "未能执行区块任务");
      await delay(150);
    }
    return assert.fail("区块任务超时");
  }
  const stop = await startReviewWorker();
  try {
    const request = { action: "generate", page: "home", binding: "products", brief: "突出产品规格与参数" } as const;
    const task = await queueBlock(slug, "admin", request);
    assert.equal((await queueBlock(slug, "admin", request)).id, task.id);
    const done = await complete(task.id);
    const { id } = done;
    const entry = (await blockWorkspace(slug)).entries.find(row => row.id === id);
    assert.equal(entry?.state, "pending", entry?.issues.join("，") || "未生成可审阅区块");
    assert.equal(entry.rounds, 3);
    assert.equal(done.units, 5);
    assert.deepEqual([generated, judged], [3, 2]);
    assert.equal(blockEvidence(slug, id).screenshots.length, 2);
    const image = join(paths.dossierDir, "custom-blocks", id, "3", "0.jpg");
    const original = readFileSync(image);
    writeFileSync(image, "changed");
    await assert.rejects(decideBlock(slug, "admin", { action: "approve", id }), /证据已变化/);
    writeFileSync(image, original);
    const facts = readFileSync(paths.dossierFile);
    writeFileSync(paths.dossierFile, Buffer.concat([facts, Buffer.from("\n")]));
    await assert.rejects(decideBlock(slug, "admin", { action: "approve", id }), /资料已更新/);
    writeFileSync(paths.dossierFile, facts);
    await assert.rejects(decideBlock(slug, "admin", { action: "promote", id }), /已批准/);
    await decideBlock(slug, "admin", { action: "approve", id });
    assert.equal((await readBlueprint(slug)).forgedSections?.[0].id, id);
    await decideBlock(slug, "admin", { action: "promote", id });
    const shared = readFileSync(join(root, "apps/platform/data/admin/block-library", id, "receipt.json"), "utf8");
    assert.ok(!shared.includes(src.products[0].names.en) && !shared.includes("facts") && !shared.includes("evidence_hash"));
    assert.equal((await blockWorkspace(other)).entries[0].state, "standard");
    await decideBlock(other, "admin", { action: "adopt", id, page: "about" });
    const site = new SiteGeneratorEngine().compileSiteManifest(loadTenantDossier(other), await readBlueprint(other));
    assert.equal(site.pages.find(item => item.route === "/en/about")?.forgedSections?.[0].data.items[0].name, "Different product");
    assert.ok(!site.pages.find(item => item.route === "/en")?.forgedSections?.length);
    assert.throws(() => blockEvidence(other, id));
    await decideBlock(other, "admin", { action: "detach", id });
    assert.equal((await readBlueprint(other)).forgedSections?.length, 0);
    invalid = true;
    const failed = await queueBlock(slug, "admin", { ...request, brief: "无效模板上限测试" });
    const blocked = await complete(failed.id);
    assert.equal(blocked.build?.outcome, "blocked");
    assert.equal(blocked.units, 3);
    assert.equal((await blockWorkspace(slug)).entries.find(row => row.id === failed.id)?.state, "needs-human");
    await assert.rejects(decideBlock(slug, "admin", { action: "approve", id: failed.id }), /未通过/);
    console.log("通过 区块锻造真实双视口、两次返工、三轮上限、证据防篡改、审批与跨站资料隔离");
  } finally {
    await stop();
    globalThis.fetch = previous;
    if (vision === undefined) delete process.env.MASTRA_VISION;
    else process.env.MASTRA_VISION = vision;
  }
}
