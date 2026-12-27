import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateSiteFromDossierInputSchema, type ReviewRequest } from "@siteforge/contracts";
import { fakeAgySpawn, type FakeAgyRun } from "./fake-agy";

const cp = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", async (load) => {
  const real = await load<typeof import("node:child_process")>();
  cp.spawn.mockImplementation(real.spawn);
  return { ...real, spawn: cp.spawn };
});
import { POST as audit } from "../apps/platform/src/app/api/admin/sites/[slug]/audit/route";
import { GET, POST } from "../apps/platform/src/app/api/admin/sites/[slug]/review/route";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite, loadTenantDossier } from "../apps/platform/src/lib/admin-service";
import { inspectWorkspace } from "../apps/platform/src/lib/workspace";

let root: string;
const slug = "demo-industrial";
const input = CreateSiteFromDossierInputSchema.parse({
  slug, brand_en: "Demo", brand_zh: "测试企业", legal_name: "Demo Inc", domain: "https://test.example",
  locales: ["en", "zh"], default_locale: "en", contact_email: "demo@example.org", contact_phone: "13555551234",
  address_en: "Sample", address_zh: "示例地址", initial_product_name_en: "Station", initial_product_name_zh: "工作站",
  initial_product_sku: "sku-01", initial_specs_markdown: "|Power|10|kW|\n|Weight|150|kg|",
});
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "sf-workspace-"));
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "test-local-admin");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", "test-local-tenant");
  await createAndProvisionSite(input);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive:true, force:true });
});

const ctx = { params: Promise.resolve({ slug }) };
const url = "http://localhost/api/admin/sites/" + slug + "/review";
const http = vi.fn<typeof fetch>();
let admin: string;
let request: ReviewRequest;

/** 向真实路由提交受限参数，外部 HTTP 全部由测试替身接管。 */
function post(body: unknown, token = admin) {
  return POST(new Request(url, { method: "POST", headers: { authorization: "Bearer " + token },
    body: JSON.stringify(body) }), ctx);
}

/** 从最新一次请求提取校验口令，模拟远端结构化答复。 */
function answer(prompt: string, checkId = "build.catalog") {
  const reviewToken = /"reviewToken":"([a-f0-9]{16})"/.exec(prompt)?.[1];
  return { reviewToken, summary: "核对所给资料", suggestions: [{ checkId, action: "请核实参数" }] };
}

/** 模拟资料在远程执行期间被编辑。 */
function changeDossier() {
  const dossier = loadTenantDossier(slug);
  dossier.products[0].specs[0].value = "27";
  writeFileSync(join(root, "workspaces", slug, "dossier", "dossier.json"), JSON.stringify(dossier));
}

beforeEach(async () => {
  vi.stubGlobal("fetch", http);
  vi.stubEnv("AGENT_PROVIDER", "mastra");
  vi.stubEnv("MASTRA_API_URL", "https://mastra.test");
  vi.stubEnv("MASTRA_ASSISTANT_ENGINE", "agy");
  vi.stubEnv("MASTRA_POLL_INTERVAL_MS", "1");
  vi.stubEnv("REVIEWER_PROVIDER", "rakazo");
  vi.stubEnv("RAKAZO_URL", "https://bot.test");
  vi.stubEnv("RAKAZO_API_KEY", "fixture-api-key");
  vi.stubEnv("RAKAZO_SITEFORGE_BOT", "test-bot");
  admin = authenticateAccount("admin", "test-local-admin").access_token;
  request = { revision: (await inspectWorkspace(slug)).revision, area: "build", mode: "joint" };
});
afterEach(() => {
  vi.unstubAllGlobals();
  http.mockReset();
});

describe("站点复核完整链路", () => {
  it("租户仅可读本站，匿名、越权、自由提示词、过期版本与缺失配置均不发任务", async () => {
    const tenant = authenticateAccount("demo_operator", "test-local-tenant").access_token;
    const read = () => new Request(url, { headers: { authorization: "Bearer " + tenant } });
    expect((await GET(new Request(url), ctx)).status).toBe(401);
    expect((await GET(read(), ctx)).status).toBe(200);
    expect((await GET(read(), { params: Promise.resolve({ slug: "other" }) })).status).toBe(403);
    expect((await post(request, tenant)).status).toBe(403);
    expect((await post({ ...request, prompt: "不能执行" })).status).toBe(400);
    expect((await post({ ...request, revision: "0".repeat(64) })).status).toBe(409);
    vi.stubEnv("RAKAZO_API_KEY", "");
    expect((await post(request)).status).toBe(503);
    expect(http).not.toHaveBeenCalled();
  });

  it("只有授权管理员抽检本站清单页面才更新复核版本，不保留外站或原始内容", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "crawler-hub");
    vi.stubEnv("CRAWLER_HUB_URL", "https://crawler.test");
    vi.stubEnv("CRAWLER_HUB_API_KEY", "fixture-key");
    const tenant = authenticateAccount("demo_operator", "test-local-tenant").access_token;
    const check = (target: string, token = admin) => audit(new Request(url.replace("review", "audit"), {
      method: "POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify({ target_url: target }),
    }), ctx);
    const target = input.domain + "/en";
    expect((await check(target, tenant)).status).toBe(403);
    expect(http).not.toHaveBeenCalled();
    for (const value of ["https://other.example/en", target + "?ref=private", target + "/unknown", target]) {
      http.mockResolvedValueOnce(Response.json({ batch_id: "b", done: true, tasks: [{
        status: "succeeded", url: value, result: { rawHtml: "<html><h1>private page</h1></html>" },
      }] }));
      const result = await (await check(value)).json();
      expect(result.data.workspaceEvidenceSaved).toBe(value === target);
      const snapshot = await inspectWorkspace(slug);
      expect(snapshot.revision === request.revision).toBe(value !== target);
      expect(JSON.stringify(snapshot)).not.toContain("private");
    }
    const row = readFileSync(join(root, "workspaces", slug, "dossier", "artifacts", "html-audit.json"), "utf8");
    expect(row).not.toContain(target);
    expect(row).not.toContain("private");
    expect((await post(request)).status).toBe(409);
    expect(http).toHaveBeenCalledTimes(4);
  });

  it("联合模式逐步核对口令，只发送所选证据，同一版本不重复调用，Bot 变化后结果过期", async () => {
    let plan = "";
    let bot = "";
    http.mockImplementation(async (target, init) => {
      if (String(target).startsWith("https://bot.test/")) {
        bot = JSON.parse(String(init?.body)).input;
        return Response.json({ status: "completed", id: "b1", output: JSON.stringify({ ...answer(bot), verdict: "revise" }) });
      }
      if (init?.method === "POST") {
        if (String(target).includes("/start?")) plan = JSON.parse(String(init.body)).inputData.task;
        return Response.json({});
      }
      if (!plan) return Response.json({}, { status: 404 });
      return Response.json({ status: "success", result: { engine: "agy", durationMs: 1,
        output: JSON.stringify({ status: "SUCCESS", structured_output: answer(plan), response: null }) } });
    });
    const result = await (await post(request)).json();
    expect(result.data.latest).toMatchObject({ state: "complete", review: { verdict: "revise" } });
    expect(bot).toContain("请核实参数");
    expect(answer(bot).reviewToken).not.toEqual(answer(plan).reviewToken);
    for (const prompt of [plan, bot]) {
      for (const field of [slug, input.contact_email, input.contact_phone, "geo.sources", "fixture-api-key", "siteforge-"]) {
        expect(prompt).not.toContain(field);
      }
    }
    const saved = readFileSync(join(root, "workspaces", slug, "dossier", "artifacts", "review.json"), "utf8");
    expect(saved).not.toContain("reviewToken");
    expect((await (await post(request)).json()).data.latest.id).toBe(result.data.latest.id);
    expect(http).toHaveBeenCalledTimes(5);
    vi.stubEnv("RAKAZO_SITEFORGE_BOT", "new-bot");
    const read = await GET(new Request(url, { headers: { authorization: "Bearer " + admin } }), ctx);
    const stale = (await read.json()).data.latest;
    expect(stale.state).toBe("stale");
    expect(stale.plan).toBeUndefined();
    expect(stale.review).toBeUndefined();
  });

  it("选用本机 AGY CLI 时分析阶段不调用 Mastra HTTP，口令、证据范围与版本校验不变", async () => {
    vi.stubEnv("AGENT_PROVIDER", "agy-cli");
    vi.stubEnv("AGY_CLI_BIN", process.execPath);
    const runs: FakeAgyRun[] = [];
    let schema = "";
    const real = cp.spawn.getMockImplementation();
    cp.spawn.mockImplementation(fakeAgySpawn((run) => {
      schema = readFileSync(run.schemaFile!, "utf8");
      return { structuredOutput: answer(run.resolvedPrompt), conversationId: "review-001" };
    }, runs));
    try {
      const result = await (await post({ ...request, mode: "mastra" })).json();
      expect(result.data.latest).toMatchObject({ state: "complete", mode: "mastra", plan: { runId: expect.stringMatching(/^siteforge-agy-/) } });
      expect(result.data.snapshot.automation).toMatchObject({ mastra: "configured", engine: "agy-cli (default)" });
      expect(http).not.toHaveBeenCalled();
      expect(runs).toHaveLength(1);
      expect(runs[0].args).toContain("--sandbox");
      expect(runs[0].args).toContain("--disable-slash-commands");
      expect(runs[0].args[runs[0].args.indexOf("--mode") + 1]).toBe("plan");
      expect(JSON.parse(schema).properties.reviewToken.enum).toEqual([answer(runs[0].resolvedPrompt).reviewToken]);
      for (const field of [slug, input.contact_email, input.contact_phone, "geo.sources", "fixture-api-key"]) {
        expect(runs[0].resolvedPrompt).not.toContain(field);
      }
      vi.stubEnv("AGY_CLI_MODEL", "other-model");
      const read = await GET(new Request(url, { headers: { authorization: "Bearer " + admin } }), ctx);
      expect((await read.json()).data.latest.state).toBe("stale");
    } finally {
      if (real) cp.spawn.mockImplementation(real);
    }
  });

  it.each(["token", "range", "duplicate", "verdict"])("拒收错误 Bot 回复 %s", async (variant) => {
    http.mockImplementationOnce(async (_, init) => {
      const output = answer(JSON.parse(String(init?.body)).input, variant === "range" ? "geo.sources" : "build.catalog");
      if (variant === "token") output.reviewToken = "0000000000000000";
      if (variant === "duplicate") output.suggestions.push(output.suggestions[0]);
      return Response.json({ id: "b1", status: "completed",
        output: JSON.stringify({ ...output, verdict: variant === "verdict" ? "pass" : "consistent" }) });
    });
    const result = await (await post({ ...request, mode: "bot" })).json();
    expect(result.data.latest.state).toBe("failed");
    expect(result.data.latest.error).toContain("拒收");
    expect(result.data.latest.review).toBeUndefined();
  });

  it("资料在分析期间变化时停止后续 Bot 复核", async () => {
    let prompt = "";
    http.mockResolvedValueOnce(Response.json({}, { status: 404 })).mockResolvedValueOnce(Response.json({}))
      .mockImplementationOnce(async (_, init) => {
        prompt = JSON.parse(String(init?.body)).inputData.task;
        changeDossier();
        return Response.json({});
      }).mockImplementationOnce(async () => Response.json({ status: "success", result: {
        engine: "agy", durationMs: 1, output: JSON.stringify({ structured_output: answer(prompt) }) } }));
    const result = await (await post(request)).json();
    expect(result.data.latest.state).toBe("stale");
    expect(result.data.latest.plan).toBeUndefined();
    expect(http).toHaveBeenCalledTimes(4);
  });

  it("同站并发只发一次任务，失败不记录上游正文，允许重试", async () => {
    const payload = { ...request, mode: "bot" };
    http.mockImplementationOnce(async () => {
      expect((await post(payload)).status).toBe(409);
      return new Response("private service message", { status: 401 });
    });
    const failed = await (await post(payload)).json();
    expect(failed.data.latest.error).toContain("401");
    expect(JSON.stringify(failed)).not.toContain("private service message");
    http.mockImplementationOnce(async (_, init) => Response.json({ id: "b2", status: "completed",
      output: JSON.stringify({ ...answer(JSON.parse(String(init?.body)).input), verdict: "insufficient" }) }));
    expect((await (await post(payload)).json()).data.latest.state).toBe("complete");
    expect(http).toHaveBeenCalledTimes(2);
  });
});
