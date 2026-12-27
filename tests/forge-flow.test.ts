/** 真实 Next.js 静态构建和双视口检查。模型固定返回两轮低分，验证定向返工与候选隔离。 */
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import type { NextRequest } from "next/server";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnterpriseDossierSchema, type BuildJobReceipt } from "@siteforge/contracts";
import { IngestorEngine, parseStructuredMaterial, MATERIALS_MARKDOWN_TEMPLATE } from "@siteforge/ingestor";
import { POST as submit, GET as sites } from "../apps/platform/src/app/api/admin/sites/route";
import { POST as edit } from "../apps/platform/src/app/api/admin/sites/[slug]/forge-edit/route";
import { GET as download } from "../apps/platform/src/app/api/admin/sites/[slug]/eject/download/route";
import { POST as inquiry } from "../apps/platform/src/app/api/inquiries/route";
import { startReviewWorker } from "../apps/platform/src/lib/task-queue";
import { closeStore, getTask } from "../apps/platform/src/lib/task-store";
import { loadPublishedSite } from "../apps/platform/src/lib/tenant-store";
import { forgeCustomSite, resolveTenantWorkspacePaths, SiteGeneratorEngine } from "@siteforge/generator";
import * as cli from "../packages/adapters/src/agy-cli";
import * as codex from "../packages/adapters/src/codex-cli";
import * as codexWriter from "../packages/adapters/src/codex-forge";
import * as writer from "../packages/adapters/src/agy-forge";
import * as agent from "../packages/adapters/src/agent";
import { forgeCandidate } from "../apps/platform/src/lib/forge-build";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import { forgeWorkspace, undoForgeEdit } from "../apps/platform/src/lib/forge-revisions";
import { buildFiles, fileSetHash, writeJson } from "../apps/platform/src/lib/build-files";
import { loadForgeSource, saveForgeSource } from "../apps/platform/src/lib/forge-checkpoint";
import { verifyForgeLocks } from "../packages/generator/src/forge-scaffold";

const slug = "demo-industrial";
const localized = { en: "Factory", zh: "工厂" };
const plan = {
  brandPositioning: localized, heroHeadline: localized, heroSubheadline: localized,
  designSystem: { aesthetic: "industrial", primaryHex: "#1269AA", accentHex: "#F59A20",
    surfaceHex: "#FFFFFF", canvasHex: "#F7F7F7", inkHex: "#142232", headingStyle: "sans" },
  navigation: ["", "about", "contact", "projects"].map((hrefSuffix, i) => ({ key: "nav-" + i, label: localized, hrefSuffix, children: [] })),
  customPages: [{ slug: "projects", title: localized, subtitle: localized, sections: ["intro", "gallery"] }],
  homeSections: ["header", "cta", "company", "products", "footer"],
};
const source = EnterpriseDossierSchema.parse(JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8")));
const dossier = { ...source, locales: ["en"], products: source.products.slice(0, 1), categories: source.categories.slice(0, 1) };
let root: string;
const paths = () => resolveTenantWorkspacePaths(root, slug);

beforeEach(() => {
  const temp = process.env.SITEFORGE_TEST_FORGE_BUILD === "1" && process.env.SITEFORGE_TEST_INSTALL !== "1"
    ? process.cwd() : tmpdir();
  root = mkdtempSync(join(temp, ".sf-flow-"));
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  writeJson(paths().dossierFile, dossier);
  vi.spyOn(cli, "runAgyCliTask").mockResolvedValue({ text: JSON.stringify(plan), engine: "agy", runId: randomUUID() });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  const deps = join(paths().siteDir, "node_modules");
  if (existsSync(deps) && process.env.SITEFORGE_TEST_FORGE_BUILD === "1" && process.env.SITEFORGE_TEST_INSTALL !== "1") unlinkSync(deps);
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});

/** 为集成测试生成最小的实际 Next.js 页面，只有模型端的输入输出由本地替身控制。 */
function writeTestSite(dir: string) {
  const facts = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(join(dir, "src/data/dossier.json"), "utf8")));
  writeFileSync(join(dir, "src/app/layout.tsx"),
    'export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}');
  const form = '"use client";export default function Page(){return <main><h1>Contact</h1><form onSubmit={e=>{e.preventDefault();' +
    'void fetch("/api/inquiries",{method:"POST",headers:{"Content-Type":"application/json"},' +
    'body:JSON.stringify({...Object.fromEntries(new FormData(e.currentTarget)),tenantId:"' + facts.tenantId + '"})})}}>' +
    '<input name="fullName"/><input type="email" name="email"/><textarea name="requirements"/><button type="submit">Submit</button></form></main>}';
  for (const path of ["en", "en/projects", "en/contact", "en/about", ...facts.products.map(p => "en/products/" + p.slug),
    ...facts.categories.map(c => "en/categories/" + c.slug)]) {
    const file = join(dir, "src/app", path, "page.tsx");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, path === "en/contact" ? form : 'export default function Page(){return <main><section data-sf-section="intro"><h1>Product details</h1></section></main>}');
  }
}

describe("源码站任务边界", () => {
  it("脚手架可独立生成，已有标准站、复制覆盖和越界标识必须拒绝", async () => {
    const result = await forgeCustomSite({ workspaceRoot: root, targetSlug: slug, scaffoldOnly: true });
    expect(verifyForgeLocks(result.siteDir).ok).toBe(true);
    expect(result.buildPassed).toBe(false);
    await expect(forgeCustomSite({ workspaceRoot: root, targetSlug: slug, sourceSlug: "test", scaffoldOnly: true })).rejects.toThrow("新站点");
    await expect(forgeCustomSite({ workspaceRoot: root, targetSlug: "../bad", scaffoldOnly: true })).rejects.toThrow();
    const another = resolveTenantWorkspacePaths(root, "other");
    writeJson(join(another.siteDir, "package.json"), {});
    await expect(forgeCustomSite({ workspaceRoot: root, targetSlug: "other", scaffoldOnly: true })).rejects.toThrow("不可覆盖");
  });
  it("CLI 在测试工作区创建脚手架并且只读预检无需 KnowFrame 或数据库", () => {
    const env = { ...process.env, AGENT_PROVIDER: "agy-cli", SITEFORGE_ROOT: root,
      SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD: randomUUID(), SITEFORGE_BOOTSTRAP_TENANT_PASSWORD: randomUUID(),
      SITEFORGE_AUTH_SECRET: randomUUID(), SITEFORGE_DATABASE_URL: "", SITEFORGE_REDIS_URL: "", SITEFORGE_KNOWFRAME_ENV: "" };
    const options = { env, windowsHide: true, timeout: 25_000, encoding: "utf8" as const };
    const before = fileSetHash([paths().dossierFile]);
    const output = execFileSync(process.execPath, ["--import", "tsx", "tools/forge-site.ts", "sample-standalone",
      "--from", slug, "--scaffold-only"], options);
    expect(output).toContain("scaffold-only");
    expect(existsSync(join(resolveTenantWorkspacePaths(root, "sample-standalone").siteDir, "forge-locks.json"))).toBe(true);
    const status = execFileSync(process.execPath, ["tools/knowframe.mjs", "build", slug, "--check-readiness"], options);
    expect(status).toContain("can_build_release");
    expect(fileSetHash([paths().dossierFile])).toBe(before);
  }, 60_000);
  it("标准站强制同步在改写源码档案或注册域名前被阻止", async () => {
    const site = paths();
    await forgeCustomSite({ workspaceRoot: root, targetSlug: slug, scaffoldOnly: true });
    const before = fileSetHash([site.dossierFile, site.siteDir]);
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    expect(() => new SiteGeneratorEngine().provisionWorkspace({ workspaceRoot: root, dossier, blueprint, forceTemplateSync: true }))
      .toThrow("源码定制工程");
    expect(fileSetHash([site.dossierFile, site.siteDir])).toBe(before);
    expect(existsSync(join(root, "apps/platform/data/registry.json"))).toBe(false);
  });
  it("生成器修改受保护文件时，在运行任何编译命令之前拒绝继续", async () => {
    vi.spyOn(writer, "runAgyWorkspaceForge").mockImplementation(async ({ workDir }) => {
      writeFileSync(join(workDir, "package.json"), "{}");
      return { runId: randomUUID(), engine: "agy", summaryText: "test", durationMs: 1 };
    });
    await expect(forgeCustomSite({ workspaceRoot: root, targetSlug: slug })).rejects.toThrow("不可变底座");
  });
  it("规划字段超长最多修正一次，未实际写入页面时不继续安装或消耗修复次数", async () => {
    vi.stubEnv("AGENT_PROVIDER", "codex-cli");
    const planner = vi.spyOn(codex, "runCodexCliTask")
      .mockResolvedValueOnce({ text: JSON.stringify({ ...plan, homeSections: ["private-" + "x".repeat(200)] }), engine: "codex-cli", runId: randomUUID() })
      .mockResolvedValue({ text: JSON.stringify(plan), engine: "codex-cli", runId: randomUUID() });
    const code = vi.spyOn(codexWriter, "runCodexWorkspaceForge").mockResolvedValue({
      runId: randomUUID(), engine: "codex-cli-forge", summaryText: "ok", durationMs: 1,
    });
    const beforeModel = vi.fn(async () => undefined);
    await expect(forgeCustomSite({ workspaceRoot: root, targetSlug: slug, beforeModel })).rejects.toThrow("未写入");
    expect(planner).toHaveBeenCalledTimes(2);
    expect(planner.mock.calls[1][0]).toContain("homeSections");
    expect(planner.mock.calls[1][0]).not.toContain("private-");
    expect(cli.runAgyCliTask).not.toHaveBeenCalled();
    expect(code).toHaveBeenCalledTimes(1);
    expect(beforeModel).toHaveBeenCalledTimes(3);
    expect(code.mock.calls[0][0].sourceScope?.editable).toContain("src/app/[locale]/projects/page.tsx");
    expect(code.mock.calls[0][0].sourceScope?.editable).not.toContain("src/lib/dossier.ts");
  });
  it("拒绝重复和保留路由，错误不输出规划原文", async () => {
    vi.stubEnv("AGENT_PROVIDER", "agy-cli");
    vi.mocked(cli.runAgyCliTask).mockResolvedValue({ text: JSON.stringify({ ...plan,
      customPages: [{ ...plan.customPages[0], slug: "contact" }] }), engine: "agy-cli", runId: randomUUID() });
    await expect(forgeCustomSite({ workspaceRoot: root, targetSlug: slug })).rejects.toThrow("customPages.slug");
    expect(cli.runAgyCliTask).toHaveBeenCalledTimes(2);
  });
  it("AGY 结构化分批只提交完整批次，恢复后按顺序生成剩余文件并逐次计量", async () => {
    vi.stubEnv("SITEFORGE_AUTH_SECRET", randomUUID());
    vi.stubEnv("AGENT_PROVIDER", "agy-cli");
    vi.stubEnv("AGY_FORGE_MODE", "structured");
    const task = { tenant: slug, id: randomUUID(), actor: "admin", revision: randomUUID() };
    const groups: string[][] = [];
    const code = vi.spyOn(writer, "runAgyWorkspaceForge").mockImplementation(async ({ workDir, sourceScope, prompt }) => {
      expect(sourceScope?.requireAll).toBe(true);
      const files = sourceScope?.editable ?? [];
      expect(files.length).toBeGreaterThan(0);
      expect(files.length).toBeLessThanOrEqual(2);
      expect(prompt).toContain("资料保持不变");
      expect(prompt).toContain(JSON.stringify(files));
      groups.push(files);
      for (const file of files) {
        mkdirSync(dirname(join(workDir, file)), { recursive: true });
        writeFileSync(join(workDir, file), file.endsWith(".css") ? "body{margin:0}" : "export default function Test(){return null}");
      }
      if (groups.length === 3) throw new Error("中断第三批");
      return { runId: randomUUID(), engine: "agy", summaryText: "ok", durationMs: 1 };
    });
    const beforeModel = vi.fn(async () => undefined);
    const options = { targetSlug: slug, designBrief: "资料保持不变", beforeModel };
    await expect(forgeCustomSite({ ...options, workspaceRoot: root,
      onCheckpoint: source => saveForgeSource(task, source),
    })).rejects.toThrow("中断第三批");
    const partial = loadForgeSource(task)!;
    expect(partial.agyBatches).toBe(2);
    expect(partial.files.map(file => file.path)).toEqual(groups.slice(0, 2).flat());
    expect(beforeModel).toHaveBeenCalledTimes(4);
    const retryRoot = join(root, "retry");
    writeJson(resolveTenantWorkspacePaths(retryRoot, slug).dossierFile, dossier);
    await expect(forgeCustomSite({ ...options, workspaceRoot: retryRoot, resumeSource: partial,
      onCheckpoint: source => {
        if (source.agyBatches === undefined) {
          expect(source.files).toHaveLength(12);
          expect(new Set(source.files.map(f => f.path)).size).toBe(12);
          throw new Error("仅在完整后编译");
        }
      },
    })).rejects.toThrow("仅在完整后编译");
    expect(groups[3]).toEqual(groups[2]);
    expect(groups.slice(3).flat().some(f => partial.files.some(saved => saved.path === f))).toBe(false);
    expect(cli.runAgyCliTask).toHaveBeenCalledTimes(1);
    expect(beforeModel).toHaveBeenCalledTimes(code.mock.calls.length + 1);
    const invalidRoot = join(root, "invalid-batch");
    writeJson(resolveTenantWorkspacePaths(invalidRoot, slug).dossierFile, dossier);
    await expect(forgeCustomSite({ ...options, workspaceRoot: invalidRoot, resumeSource: { ...partial, agyBatches: 3 } }))
      .rejects.toThrow("全部指定源文件");
    const otherRoot = join(root, "different-engine");
    writeJson(resolveTenantWorkspacePaths(otherRoot, slug).dossierFile, dossier);
    vi.stubEnv("AGENT_PROVIDER", "codex-cli");
    await expect(forgeCustomSite({ ...options, workspaceRoot: otherRoot, resumeSource: partial })).rejects.toThrow("不匹配");
  });
  it("只恢复同创建者同版本的私有源码，不重发规划和首轮编码，也不能沿用原验收结果", async () => {
    vi.stubEnv("SITEFORGE_AUTH_SECRET", randomUUID());
    vi.stubEnv("AGENT_PROVIDER", "agy-cli");
    const task = { tenant: slug, id: randomUUID(), actor: "admin", revision: randomUUID() };
    const code = vi.spyOn(writer, "runAgyWorkspaceForge").mockImplementation(async ({ workDir, sourceScope }) => {
      for (const file of sourceScope?.editable ?? []) {
        mkdirSync(dirname(join(workDir, file)), { recursive: true });
        writeFileSync(join(workDir, file), file.endsWith(".css") ? "h1{color:#111}" : "export default function Demo(){return <h1>Demo</h1>}");
      }
      return { runId: randomUUID(), engine: "agy", summaryText: "ok", durationMs: 1 };
    });
    const beforeModel = vi.fn(async () => undefined);
    await expect(forgeCustomSite({ workspaceRoot: root, targetSlug: slug, beforeModel,
      onCheckpoint: source => { saveForgeSource(task, source); throw new Error("中断在首次编译前"); },
    })).rejects.toThrow("中断在首次编译前");
    expect(beforeModel).toHaveBeenCalledTimes(3);
    const source = loadForgeSource(task);
    expect(source?.files).toHaveLength(12);
    expect(source?.files.some(file => file.path.includes("api/") || file.path.includes("dossier"))).toBe(false);
    expect(() => loadForgeSource({ ...task, actor: "other" })).toThrow("无法验证");
    expect(() => loadForgeSource({ ...task, revision: randomUUID() })).toThrow("无法验证");
    const retryRoot = join(root, "retry");
    const retry = resolveTenantWorkspacePaths(retryRoot, slug);
    writeJson(retry.dossierFile, dossier);
    await expect(forgeCustomSite({ workspaceRoot: retryRoot, targetSlug: slug, resumeSource: source, beforeModel,
      onCheckpoint: next => { expect(next).toEqual(source); throw new Error("需重新编译"); },
    })).rejects.toThrow("需重新编译");
    expect(code).toHaveBeenCalledTimes(2);
    expect(beforeModel).toHaveBeenCalledTimes(3);
    expect(verifyForgeLocks(retry.siteDir).ok).toBe(true);
    expect(existsSync(join(retry.siteDir, "out"))).toBe(false);
    const file = join(buildFiles(root, slug, task.id).dir, "forge-source.json");
    writeFileSync(file, readFileSync(file, "utf8").replace("Demo", "Unsafe"));
    expect(() => loadForgeSource(task)).toThrow("无法验证");
  });
  it("核对预览绑定的站点、候选编号与静态文件指纹", () => {
    const id = randomUUID();
    const out = join(buildFiles(root, slug, id).dir, "candidate/site/out");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "index.html"), "<h1>Test</h1>");
    writeJson(join(paths().artifactsDir, "forge-candidate.json"), { id, locale: "en", hash: fileSetHash([out]) });
    expect(forgeCandidate(slug, id)?.id).toBe(id);
    expect(forgeCandidate(slug, randomUUID())).toBeUndefined();
    writeFileSync(join(out, "index.html"), "<h1>Changed</h1>");
    expect(() => forgeCandidate(slug, id)).toThrow("已变化");
  });
  it("撤销仅允许上次已验收的版本，不覆盖手工修改和后续候选", async () => {
    const password = randomUUID();
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", password);
    authenticateAccount("admin", password);
    const snapshot = (title: string) => {
      const id = randomUUID();
      const candidate = join(buildFiles(root, slug, id).dir, "candidate/site");
      const src = join(candidate, "src");
      const out = join(candidate, "out");
      mkdirSync(src, { recursive: true });
      mkdirSync(out, { recursive: true });
      writeFileSync(join(src, "title.ts"), title);
      writeFileSync(join(out, "index.html"), title);
      return { id, source_hash: fileSetHash([src]), hash: fileSetHash([out]), locale: "en" };
    };
    const previous = snapshot("original");
    const current = snapshot("latest");
    const source = join(paths().siteDir, "src");
    const title = join(source, "title.ts");
    cpSync(join(buildFiles(root, slug, current.id).dir, "candidate/site/src"), source, { recursive: true });
    writeJson(join(paths().artifactsDir, "forge-candidate.json"), { ...current, previous });
    expect((await forgeWorkspace(slug)).can_undo).toBe(true);
    await expect(undoForgeEdit(slug, "admin", previous.id)).rejects.toThrow("已变化");
    writeFileSync(title, "hand-edited");
    await expect(undoForgeEdit(slug, "admin", current.id)).rejects.toThrow("手工修改");
    expect(readFileSync(title, "utf8")).toBe("hand-edited");
    writeFileSync(title, "latest");
    await undoForgeEdit(slug, "admin", current.id);
    expect(readFileSync(title, "utf8")).toBe("original");
    expect(await forgeWorkspace(slug)).toMatchObject({ can_undo: false, run_id: previous.id });
  });
  it.runIf(process.env.SITEFORGE_TEST_FORGE_BUILD === "1")("连续两轮低分后携截图返工，再次构建并通过", async () => {
    const id = randomUUID();
    const scores = [78, 84, 91];
    const visual = vi.spyOn(agent, "runAgentTask").mockImplementation(async (_prompt, _signal, _schema, images) => {
      expect(images).toHaveLength(6);
      return { text: JSON.stringify({ score: scores.shift(), issues: [] }), engine: "agy", runId: randomUUID() };
    });
    vi.spyOn(agent, "agentSupportsImages").mockReturnValue(true);
    const store = paths();
    const live = join(store.siteDir, "out", "index.html");
    mkdirSync(dirname(live), { recursive: true });
    writeFileSync(live, "keep-current");
    const code = vi.spyOn(writer, "runAgyWorkspaceForge").mockImplementation(async ({ workDir, images }) => {
      if (!existsSync(join(workDir, "src/app/layout.tsx"))) {
        writeTestSite(workDir);
        if (process.env.SITEFORGE_TEST_INSTALL !== "1")
          symlinkSync(resolve("apps/platform/node_modules"), join(workDir, "node_modules"), "junction");
      } else if (images?.length) expect(images).toHaveLength(6);
      return { runId: randomUUID(), engine: "agy", summaryText: "ok", durationMs: 1 };
    });
    const beforeModel = vi.fn(async () => undefined);
    const report = await forgeCustomSite({ workspaceRoot: root, targetSlug: slug, candidateRunId: id, maxHealRounds: 0,
      beforeModel, onProgress: stage => console.log("forge-test", stage) });
    expect(report.gate.blockers).toEqual([]);
    expect(report.gate.ok).toBe(true);
    expect(report.buildPassed).toBe(true);
    expect(report.inspections?.map(item => item.verdict?.score)).toEqual([78, 84, 91]);
    expect(visual).toHaveBeenCalledTimes(3);
    expect(code).toHaveBeenCalledTimes(4);
    expect(beforeModel).toHaveBeenCalledTimes(8);
    expect(readFileSync(live, "utf8")).toBe("keep-current");
    expect(existsSync(join(report.outDir, "en/contact/index.html"))).toBe(true);
  }, 480_000);
});

/** 在单独授权的本机测试库和独立 schema 内执行实际 API、异步 Worker 和候选切换。 */
it.runIf(process.env.SITEFORGE_TEST_FORGE_QUEUE === "1")("源码队列新建、选区改版、撤销与计量", async () => {
  const db = new URL(process.env.SITEFORGE_TEST_DATABASE_URL || "");
  const redis = new URL(process.env.SITEFORGE_TEST_REDIS_URL || "");
  for (const url of [db, redis]) expect(url.hostname).toBe("127.0.0.1");
  const schema = "sf_forge_" + randomUUID().replaceAll("-", "");
  const load = createRequire(resolve("apps/platform/package.json"));
  const { Client } = load("pg") as typeof import("../apps/platform/node_modules/@types/pg");
  const sql = new Client({ connectionString: db.href });
  await sql.connect();
  await sql.query("CREATE SCHEMA " + schema);
  db.searchParams.set("options", "-c search_path=" + schema);
  const password = randomUUID();
  vi.stubEnv("SITEFORGE_DATABASE_URL", db.href);
  vi.stubEnv("SITEFORGE_REDIS_URL", redis.href);
  vi.stubEnv("SITEFORGE_QUEUE_NAME", schema.replaceAll("_", "-"));
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", password);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", password);
  vi.stubEnv("SITEFORGE_SCHEDULER", "0");
  vi.stubEnv("SITEFORGE_SMTP_HOST", "");
  vi.stubEnv("AGENT_PROVIDER", "");
  vi.spyOn(agent, "getAgentStatus").mockReturnValue({ provider: "agy-cli", configured: true, engine: "agy" });
  vi.spyOn(agent, "agentSupportsImages").mockReturnValue(true);
  vi.spyOn(agent, "runAgentTask").mockResolvedValue({ text: JSON.stringify({ score: 93, issues: [] }), engine: "agy", runId: randomUUID() });
  vi.spyOn(writer, "runAgyWorkspaceForge").mockImplementation(async ({ workDir }) => {
    const file = join(workDir, "src/app/en/page.tsx");
    if (!existsSync(file)) writeTestSite(workDir);
    else if (readFileSync(file, "utf8").includes("Product details") && existsSync(join(workDir, "pnpm-lock.yaml")))
      writeFileSync(file, readFileSync(file, "utf8").replace("Product details", "Updated products"));
    return { runId: randomUUID(), engine: "agy", summaryText: "test", durationMs: 1 };
  });
  const actor = authenticateAccount("admin", password).access_token;
  const member = authenticateAccount("demo_operator", password).access_token;
  const tenant = "queued-forge";
  const ctx = { params: Promise.resolve({ slug: tenant }) };
  const req = (data?: object, token = actor) => new Request("http://localhost:3111/api/admin/sites", {
    headers: { Authorization: "Bearer " + token }, method: data ? "POST" : "GET", body: data && JSON.stringify(data),
  }) as NextRequest;
  const request = {
    build_track: "forge", slug: tenant, domain: "https://test.example", locales: ["en"], default_locale: "en",
    materials: parseStructuredMaterial("source.md", MATERIALS_MARKDOWN_TEMPLATE).draft,
  };
  /** 验证持久任务成功终态，失败回报只使用后台可见错误。 */
  async function finished(res: Response) {
    const result = await res.json() as { data: BuildJobReceipt; message: string };
    expect(res.status, result.message).toBe(202);
    const { id } = result.data.task;
    const end = Date.now() + 240_000;
    while (Date.now() < end) {
      const task = await getTask(tenant, id);
      if (task?.state === "complete") return task;
      if (!task || !["running", "queued"].includes(task.state)) throw new Error(task?.error || "任务未执行");
      await delay(250);
    }
    throw new Error("任务超时");
  }
  let stop: (() => Promise<void>) | undefined;
  try {
    expect((await submit(req(request, member))).status).toBe(403);
    stop = await startReviewWorker();
    const created = await finished(await submit(req(request)));
    expect(created.build).toMatchObject({ mode: "forge", outcome: "deliverable", progress: 6 });
    expect(created.units).toBe(4);
    expect(loadPublishedSite(tenant)).toBeNull();
    const list = (await (await sites(req())).json()).data;
    expect(list).toContainEqual(expect.objectContaining({ slug: tenant, published: false, forge_candidate: created.id,
      forge_visual_score: 93, delivery_mode: "forge-candidate", geo_score: 0, pages_count: expect.any(Number) }));
    expect(forgeCandidate(tenant, created.id)?.id).toBe(created.id);
    vi.stubEnv("SITEFORGE_INQUIRY_ORIGINS", JSON.stringify({ [tenant]: request.domain }));
    const incoming = () => inquiry(new Request("https://hub.example/api/inquiries", { method: "POST",
      headers: { origin: request.domain, "content-type": "application/json" },
      body: JSON.stringify({ tenantId: tenant, locale: "en", fullName: "Demo", email: "buyer@example.invalid", requirements: "Please quote my order." }),
    }) as NextRequest);
    const zip = (token = actor) => download(new Request("https://hub.example/eject/download?forge_run_id=" + created.id, {
      headers: { Authorization: "Bearer " + token },
    }) as NextRequest, ctx);
    const approve = { action: "approve-export", base_run_id: created.id };
    expect((await incoming()).status).toBe(400);
    expect((await zip()).status).toBe(409);
    expect((await zip(member)).status).toBe(403);
    expect((await edit(req(approve, member), ctx)).status).toBe(403);
    expect((await edit(req(approve), ctx)).status).toBe(200);
    const archive = await zip();
    expect(archive.status).toBe(200);
    const bytes = Buffer.from(await archive.arrayBuffer());
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    expect(bytes.includes(Buffer.from("src/app/en/page.tsx"))).toBe(true);
    expect(bytes.includes(Buffer.from("forge-candidate.json"))).toBe(false);
    expect((await incoming()).status).toBe(200);
    expect((await edit(req({ ...approve, action: "revoke-export" }), ctx)).status).toBe(200);
    expect((await incoming()).status).toBe(400);
    expect((await zip()).status).toBe(409);
    const change = { action: "queue", request: { base_run_id: created.id, instruction: "调整介绍模块标题", target_scope: {
      filePath: "src/app/en/page.tsx", sectionId: "intro", startLine: 1,
    } } };
    expect((await edit(req(change, member), ctx)).status).toBe(403);
    const changed = await finished(await edit(req(change), ctx));
    expect(changed.build).toMatchObject({ mode: "forge-edit", outcome: "deliverable" });
    expect(changed.units).toBe(2);
    expect(await forgeWorkspace(tenant)).toMatchObject({ run_id: changed.id, can_undo: true, changed_files: ["src/app/en/page.tsx"] });
    expect((await edit(req(change), ctx)).status).toBe(409);
    const undo = await edit(req({ action: "undo", base_run_id: changed.id }), ctx);
    expect(undo.status).toBe(200);
    expect((await forgeWorkspace(tenant)).run_id).toBe(created.id);
    expect(loadPublishedSite(tenant)).toBeNull();
  } finally {
    await stop?.();
    await closeStore();
    await sql.query("DROP SCHEMA " + schema + " CASCADE");
    await sql.end();
  }
}, 540_000);
