/**
 * @file 站点 AI 运营指挥塔（Mission Control）后端聚合、多 Agent 派单、HITL 审批、回滚与 RBAC 边界测试
 * @description 覆盖 5 专家实时态势聚合、异常卡片严重度排序、自主度持久化、多意图对话派单、
 * 半托管拍板 vs 全自动执行、robots/发布版本撤销回滚，以及管理员与租户子账号服务端权限隔离。
 */
import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  type ApiResponse,
  type EnterpriseDossier,
  type MaintenanceCopilotCommandResponse,
  type MaintenanceCopilotStateResponse,
  type OperationsWallChatResponse,
  type OperationsWallOrder,
  type SiteInquiryItem,
} from "@siteforge/contracts";
import {
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
  SiteGeneratorEngine,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({
    configured: false,
    provider: "none",
    engine: "mastra",
  })),
  agentSupportsImages: vi.fn(() => false),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import {
  authenticateAccount,
  createTenantSubAccount,
  requireSiteAccess,
} from "../apps/platform/src/lib/admin-auth";
import { dismissSeoFixProposals } from "../apps/platform/src/lib/seo-self-optimizer";
import { transitionSiteArticleStatus } from "../apps/platform/src/lib/site-articles";
import { reserveWallOrders, updateWallOrders } from "../apps/platform/src/lib/maintenance-copilot";
import { pendingWallOrders } from "../apps/platform/src/lib/wall-tasks";
import { writeJson } from "../apps/platform/src/lib/build-files";
import { deployment, pinLiveVersion } from "../apps/platform/src/lib/release-store";
import {
  readSiteSeoPolicy,
  recordSiteCrawlerHit,
  updateSiteSeoPolicy,
} from "../apps/platform/src/lib/site-analytics";
import { runSelfOperateCycle } from "../apps/platform/src/lib/site-self-operate";
import {
  GET as getCopilotRoute,
  POST as postCopilotRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/maintenance-copilot/route";
import { POST as postWallChat } from "../apps/platform/src/app/api/admin/sites/[slug]/maintenance-copilot/chat/route";
import { GET as getWallProgress, PATCH as checkWallReport, POST as postWallOrder } from "../apps/platform/src/app/api/admin/sites/[slug]/maintenance-copilot/orders/route";
import { GET as getArticles } from "../apps/platform/src/app/api/admin/sites/[slug]/articles/route";
import { summarizeInquiredProducts, summarizeWallMetrics } from "../apps/platform/src/lib/admin-service";

const SLUG = "demo-industrial";
const ctx = { params: Promise.resolve({ slug: SLUG }) };

let root = "";
let adminToken = "";
let assignedTenantToken = "";
let unassignedTenantToken = "";

/** 定位当前临时测试工作区路径。 */
function paths(slug = SLUG) {
  return resolveTenantWorkspacePaths(root, slug);
}

/** 构造模拟 NextRequest 以便直测 App Router 接口与权限头。 */
function makeReq(url: string, token: string, body?: unknown): NextRequest {
  return new Request(url, {
    method: body !== undefined ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as NextRequest;
}

/** 往测试站点档案注入夸大模板腔与空产品 FAQ，稳定触发 L6/SEO 必改卡片与可自动修复方案。 */
async function seedActionableSeoIssues(slug = SLUG): Promise<void> {
  const p = paths(slug);
  const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse(
    JSON.parse(readFileSync(p.dossierFile, "utf-8"))
  );
  dossier.valueProposition = {
    headline: {
      en: "World-class revolutionary industrial automation systems",
      zh: "行业领先的顶尖工业自动化装备",
    },
    subheadline: {
      en: "Our industry-leading game-changer manufacturing platform serves global factories.",
      zh: "颠覆性的行业领先智能产线平台。",
    },
  };
  if (dossier.products[0]) {
    dossier.products[0].faqs = [];
  }
  writeFileSync(p.dossierFile, JSON.stringify(dossier, null, 2), "utf-8");

  const blueprint =
    readWorkspaceBlueprint(p) ??
    (await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    }));
  const compiled = new SiteGeneratorEngine().compileSiteManifest(
    dossier,
    blueprint
  );
  writeJson(p.siteCompiledJsonFile, compiled);
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "sf-copilot-"));
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("SITEFORGE_REDIS_URL", "");
  vi.stubEnv("SITEFORGE_LIVE_ORIGINS", "");
  vi.stubEnv("SITEFORGE_PROBE_SECRET", "");
  const password = randomUUID();
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", password);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", password);

  const s = paths(SLUG);
  cpSync(resolve("tests/fixtures/workspaces", SLUG), s.workspaceDir, {
    recursive: true,
  });
  await seedActionableSeoIssues(SLUG);
  pinLiveVersion(s);

  adminToken = authenticateAccount("admin", password).access_token;
  assignedTenantToken = authenticateAccount("demo_operator", password).access_token;

  createTenantSubAccount({
    username: "other_tenant",
    display_name: "未授权租户",
    password,
    assigned_sites: [],
  });
  unassignedTenantToken = authenticateAccount("other_tenant", password).access_token;
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("站点值守大屏只读问答", () => {
  const url = `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot/chat`;
  const ask = { source: "site", question: "最近的访问和抓取情况如何？" };

  it("近 30 天产品排行按询盘去重，只返回在册产品名称，剔除垃圾、过期和未匹配记录", () => {
    const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(paths().dossierFile, "utf8")));
    const product = dossier.products[0];
    product.sku = "V-100";
    product.names.zh = "测试阀门";
    const inquiry: SiteInquiryItem = {
      id: "one", tenant_id: SLUG, locale: "en", full_name: "", email: "", phone: "", requirements: "",
      received_at: "2026-12-01T00:00:00Z", product_context: { sku: "v-100" },
      line_items: [{ product_name: "客户填写的描述", slug: product.slug }, { product_name: "自填品名", sku: "V-100" }],
    };
    const received = summarizeInquiredProducts(dossier, [
      inquiry,
      { ...inquiry, id: "two", line_items: [], product_context: { source_page: "/en/products/" + product.slug + "?ref=test" } },
      { ...inquiry, id: "three", status: "spam" },
      { ...inquiry, id: "four", received_at: "2026-11-30T23:59:59Z" },
      { ...inquiry, id: "five", product_context: { product_name: "非在册名称" }, line_items: [] },
    ], new Date("2026-12-30T12:00:00Z"));
    expect(received).toEqual([{ name: "测试阀门", count: 2 }]);
    const metrics = summarizeWallMetrics(dossier, [
      { ...inquiry, received_at: "2026-12-29T12:00:00Z" },
      { ...inquiry, received_at: "2026-12-29T12:00:01Z" },
      { ...inquiry, received_at: new Date(0).toISOString() },
      { ...inquiry, received_at: "2026-12-30T12:00:01Z" },
      { ...inquiry, received_at: "无效时间" }, { ...inquiry, status: "spam" },
      { ...inquiry, status: "quoted" }, { ...inquiry, status: "contacted" }, { ...inquiry, status: "won" },
    ], [
      { status: "published", publishedAt: "2026-12-01T00:00:00Z", relatedProductSlugs: [product.slug, "unknown"] },
      { status: "published", publishedAt: "2026-11-30T23:59:59Z", relatedProductSlugs: [product.slug] },
      { status: "draft", publishedAt: "2026-12-22T00:00:00Z", relatedProductSlugs: [product.slug] },
    ], new Date("2026-12-30T12:00:00Z"));
    expect(metrics.leads).toEqual({ oldestHours: 24, waiting24h: 1, contacted: 1, quoted: 1, won: 1 });
    expect(metrics.content).toEqual({ published30d: 1, previous30d: 1, coveredProducts: 1, sinceLastDays: 29 });
    expect(JSON.stringify(metrics)).not.toContain("客户填写");
  });

  it("管理员与已授权租户可读，拒绝跨站、伪造数据和写入指令", async () => {
    expect((await postWallChat(makeReq(url, "", ask), ctx)).status).toBe(401);
    expect((await postWallChat(makeReq(url, unassignedTenantToken, ask), ctx)).status).toBe(403);
    for (const invalid of [
      { source: "sample" }, { action: "execute" }, { question: " " }, { question: "长".repeat(601) },
      { analytics: { score: 99 } }, { history: Array(5).fill({ question: "一", answer: "二" }) },
    ]) {
      expect((await postWallChat(makeReq(url, adminToken, { ...ask, ...invalid }), ctx)).status).toBe(400);
    }
    for (const token of [adminToken, assignedTenantToken]) {
      const res = await postWallChat(makeReq(url, token, ask), ctx);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      const { data } = (await res.json()) as ApiResponse<OperationsWallChatResponse>;
      expect(data.mode).toBe("unconfigured");
      expect(data.answer).toContain("暂无访问样本");
      const write = await postWallChat(makeReq(url, token, { ...ask, question: "直接发布并撤销" }), ctx);
      expect((await write.json()).data.answer).toContain("没有执行任何操作");
    }
    expect(existsSync(join(paths().artifactsDir, "operations", "copilot-state.json"))).toBe(false);
    expect((await postWallChat(makeReq(url, adminToken, { ...ask, issueId: "sample-1" }), ctx)).status).toBe(409);
  });

  it("只读模型收到脱敏历史和所选待办，校验请求标识，异常时保留本地摘要", async () => {
    const result = await getCopilotRoute(makeReq(url, assignedTenantToken), ctx);
    const { data: state } = (await result.json()) as ApiResponse<MaintenanceCopilotStateResponse>;
    expect(state.wallSite?.pending_ops_proposals_count).toBeUndefined();
    expect(state.wallSite?.products_count).toBeGreaterThan(0);
    expect(state.wallSite?.wall_metrics?.leads).toHaveProperty("waiting24h");
    expect(state.wallSite).not.toHaveProperty("workspace_dir");
    const probe = state.analytics.eightLayer.probes.find(item => item.status === "fail" || item.status === "warning")!;
    const question = {
      ...ask, issueId: "probe-" + probe.id, question: "这件事怎么办？",
      history: [{ question: "客户 a@example.test 的电话 13600001234", answer: "请核实" }],
    };
    const status = { configured: true, provider: "mastra", engine: "agy" };
    agentMock.getAgentStatus.mockReturnValue(status);
    agentMock.runAgentTask.mockImplementationOnce(async (prompt: string) => {
      const payload = JSON.parse(prompt.split("\n").at(-1)!);
      return { text: JSON.stringify({ requestId: payload.requestId, answer: "请先复核待办。" }), runId: "test" };
    });
    try {
      const response = await postWallChat(makeReq(url, assignedTenantToken, question), ctx);
      expect((await response.json()).data).toMatchObject({ answer: "请先复核待办。", mode: "ai" });
      const [prompt] = agentMock.runAgentTask.mock.calls.at(-1)!;
      expect(prompt).not.toMatch(/a@example|13600001234|workspace_dir|legal_name|preview_url|self-operate/);
      expect(prompt).toContain("请核实");
      const { snapshot } = JSON.parse(prompt.split("\n").at(-1)!);
      expect(snapshot.focus.title).toBeTruthy();
      expect(snapshot.facts.pages).toBe(state.totalPages);
      agentMock.runAgentTask.mockResolvedValueOnce({ text: '{"requestId":"other","answer":"不可使用"}' });
      const stale = await postWallChat(makeReq(url, adminToken, ask), ctx);
      expect((await stale.json()).data).toMatchObject({ mode: "unavailable", answer: expect.not.stringContaining("不可使用") });
    } finally {
      agentMock.getAgentStatus.mockReturnValue({ configured: false, provider: "none", engine: "mastra" });
    }
  });
});

describe("大屏模块派单", () => {
  const url = "http://127.0.0.1/api/admin/sites/" + SLUG + "/maintenance-copilot/orders";
  const request = (task: OperationsWallOrder["task"]) => ({
    task, requestId: randomUUID(), source: "site" as const, instruction: "执行本模块检查",
  });
  const progress = (id: string, token: string) => getWallProgress(makeReq(url + "?id=" + id, token), ctx);
  const acknowledge = (id: string, token: string) => checkWallReport(makeReq(url, token, { action: "acknowledge", requestId: id }), ctx);
  const stateOrders = async () => ((await (await getCopilotRoute(makeReq(url, adminToken), ctx)).json()) as
    ApiResponse<MaintenanceCopilotStateResponse>).data.wallOrders!;
  const send = (token: string, payload: Record<string, unknown>) => postWallOrder(makeReq(url, token, {
    source: "site", requestId: randomUUID(), task: "report", instruction: "分析近 7 天访问和询盘", ...payload,
  }), ctx);

  it("拒绝伪造权限、模拟数据、跨站操作、过期待办和发布指令", async () => {
    expect((await send("", {})).status).toBe(401);
    expect((await send(unassignedTenantToken, {})).status).toBe(403);
    for (const task of ["seo_plan", "link_plan", "article_draft", "design_draft", "bot_policy", "ops_cycle"]) {
      expect((await send(assignedTenantToken, { task })).status, task).toBe(403);
    }
    for (const bad of [{ task: "publish" }, { source: "sample" }, { confirm: true }, { admin: true },
      { instruction: "" }, { requestId: "fake" }, { instruction: "长".repeat(601) }, { slug: "other" }]) {
      expect((await send(adminToken, bad)).status).toBe(400);
    }
    expect((await send(adminToken, { issueId: "sample-2" })).status).toBe(409);
    expect(existsSync(join(paths().artifactsDir, "operations", "copilot-state.json"))).toBe(false);
  });

  it("整批校验权限和模块唯一性，越权任务不会先执行合法部分", async () => {
    const first = request("report");
    const batch = (orders: ReturnType<typeof request>[]) => postWallOrder(makeReq(url, assignedTenantToken, { orders }), ctx);
    expect((await batch([first, request("design_draft")])).status).toBe(403);
    expect((await batch([first, request("report")])).status).toBe(400);
    expect((await batch([{ ...first, task: "articles" }, first])).status).toBe(400);
    expect((await batch([first])).status).toBe(400);
    expect((await progress(first.requestId, "")).status).toBe(401);
    expect((await progress(first.requestId, unassignedTenantToken)).status).toBe(403);
    expect((await progress("invalid", adminToken)).status).toBe(400);
    expect(existsSync(join(paths().artifactsDir, "operations", "copilot-state.json"))).toBe(false);
  });

  it("刷新后可找回在途批次，前一项完成与下一项启动同时可见，其他账号无法查询", async () => {
    const orders = [request("report"), request("audit"), request("structure")];
    const queued = pendingWallOrders(orders);
    const admin = requireSiteAccess(makeReq(url, adminToken), SLUG);
    await reserveWallOrders(SLUG, admin, queued);
    const get = async (token: string) => {
      const result = await progress(orders[0].requestId, token);
      expect(result.headers.get("cache-control")).toBe("private, no-store");
      return ((await result.json()) as ApiResponse<OperationsWallOrder[]>).data.sort((a, b) => a.batch!.index - b.batch!.index);
    };
    expect((await get(adminToken)).map(order => order.status)).toEqual(["running", "queued", "queued"]);
    expect(await get(assignedTenantToken)).toEqual([]);
    expect((await send(adminToken, {})).status).toBe(409);
    await updateWallOrders(SLUG, admin, [{ ...queued[0], status: "done" }, { ...queued[1], status: "running" }]);
    expect((await get(adminToken)).map(order => order.status)).toEqual(["done", "running", "queued"]);
    expect((await stateOrders()).filter(order => order.status === "running")[0].task).toBe("audit");
    await updateWallOrders(SLUG, admin, queued.map(order => ({ ...order, at: "2025-01-01T00:00:00.000Z" })));
    expect((await get(adminToken)).every(order => order.status === "failed")).toBe(true);
    expect((await send(adminToken, {})).status).toBe(200);
  });

  it("租户一次派发六项检查，批次结束可回读，重复提交不产生新单", async () => {
    const orders = [request("report"), request("design_review"), request("audit"), request("structure"),
      request("articles"), request("maintenance")];
    const post = () => postWallOrder(makeReq(url, assignedTenantToken, { orders }), ctx);
    const response = await post();
    expect(response.status).toBe(200);
    const { data } = (await response.json()) as ApiResponse<OperationsWallOrder[]>;
    expect(data.map(r => r.id)).toEqual(orders.map(r => r.requestId));
    expect(data.map(r => r.batch?.index)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(data.every(r => r.batch?.total === 6 && ["done", "review", "manual"].includes(r.status))).toBe(true);
    expect((await (await post()).json()).data).toEqual(data);
    expect((await (await progress(orders[0].requestId, assignedTenantToken)).json()).data).toHaveLength(6);
    expect((await (await progress(orders[0].requestId, adminToken)).json()).data).toEqual([]);
    const report = data.find(r => r.task === "audit")!;
    expect(report.status).toBe("manual");
    expect((await acknowledge(report.id, "")).status).toBe(401);
    expect((await acknowledge(report.id, unassignedTenantToken)).status).toBe(403);
    expect((await acknowledge(report.id, adminToken)).status).toBe(404);
    const checked = (await (await acknowledge(report.id, assignedTenantToken)).json()).data;
    expect(checked).toMatchObject({ status: "done", checkedAt: expect.any(String), summary: report.summary });
    expect((await (await acknowledge(report.id, assignedTenantToken)).json()).data).toEqual(checked);
    const current = (await (await getCopilotRoute(makeReq(url, assignedTenantToken), ctx)).json()).data;
    expect(current.wallOrders).toContainEqual(checked);
    expect(current.exceptions.some((item: { severity: string }) => item.severity === "critical")).toBe(true);
  }, 25000);

  it("授权租户可依次派单给六个模块，回执只对本人可见，禁止复用他人编号", async () => {
    const results: OperationsWallOrder[] = [];
    for (const task of ["report", "design_review", "audit", "structure", "articles", "maintenance"]) {
      const response = await send(assignedTenantToken, { task });
      expect(response.status, task).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const { data } = (await response.json()) as ApiResponse<OperationsWallOrder>;
      expect(data.status, task + " · " + data.summary).not.toBe("failed");
      results.push(data);
    }
    expect(results.map(r => r.module)).toEqual(["analytics", "studio", "seo-geo", "structure", "articles", "flywheel"]);
    expect(results[0].summary).toContain("近 7 天");
    expect(results[5].summary).toContain("已巡检");
    const get = async (token: string) => ((await (await getCopilotRoute(makeReq(url, token), ctx)).json()) as
      ApiResponse<MaintenanceCopilotStateResponse>).data.wallOrders;
    expect((await get(assignedTenantToken))?.map(r => r.id)).toEqual(results.map(r => r.id).reverse());
    expect(await get(adminToken)).toEqual([]);
    expect((await send(adminToken, { requestId: results[0].id })).status).toBe(409);
  }, 25000);

  it("按关联待办生成真实草稿，重复提交只返回原单，不自动发布或替换线上版本", async () => {
    const before = deployment(paths())?.active?.id;
    const order = { task: "article_draft", requestId: randomUUID(), issueId: "todo-first-article",
      instruction: "写一篇《工业自动化产品选型指南》" };
    const result = await send(adminToken, order);
    const { data } = (await result.json()) as ApiResponse<OperationsWallOrder>;
    expect(result.status).toBe(200);
    expect(data.status, data.summary).toBe("review");
    expect(data.review?.kind).toBe("articles");
    expect((await acknowledge(data.id, adminToken)).status).toBe(409);
    const second = await send(adminToken, order);
    expect((await second.json()).data).toEqual(data);
    expect((await send(adminToken, { ...order, task: "audit" })).status).toBe(409);
    const articles = (await (await getArticles(makeReq(url, adminToken), ctx)).json()).data;
    expect(articles.draft_count).toBe(1);
    expect(articles.articles[0]).toMatchObject({ status: "draft", id: data.review?.id });
    expect(articles.articles[0].title.zh).toBe("工业自动化产品选型指南");
    expect(articles.articles[0].summary.zh).not.toContain("写一篇");
    expect(deployment(paths())?.active?.id).toBe(before);
    const admin = requireSiteAccess(makeReq(url, adminToken), SLUG);
    await transitionSiteArticleStatus(SLUG, articles.articles[0].id, "archive", admin);
    const [closed] = await stateOrders();
    expect(closed.status).toBe("done");
    expect(closed.review).toBeUndefined();
    expect(closed.details[0]).toBe(data.summary);
  }, 20000);

  it("SEO 任务生成修复建议供复核，不直接应用，训练爬虫任务只核对策略", async () => {
    await updateSiteSeoPolicy(SLUG, "admin", { allow_gpt_bot: true });
    const before = deployment(paths())?.active?.id;
    const policy = readSiteSeoPolicy(SLUG);
    const seo = (await (await send(adminToken, { task: "seo_plan" })).json()).data;
    expect(seo.status, seo.summary).toBe("review");
    expect(seo.review.kind).toBe("seo");
    const bots = (await (await send(adminToken, { task: "bot_policy" })).json()).data;
    expect(bots.status).toBe("review");
    expect(bots.review.kind).toBe("bots");
    expect(readSiteSeoPolicy(SLUG)).toEqual(policy);
    expect(deployment(paths())?.active?.id).toBe(before);
    const admin = requireSiteAccess(makeReq(url, adminToken), SLUG);
    const ids: string[] = seo.review.ids;
    expect(ids.length).toBeGreaterThan(0);
    await dismissSeoFixProposals(SLUG, admin, [ids[0]]);
    if (ids.length > 1) {
      expect((await stateOrders()).find(order => order.id === seo.id)?.review?.ids).toEqual(ids.slice(1));
      await dismissSeoFixProposals(SLUG, admin, ids.slice(1));
    }
    await updateSiteSeoPolicy(SLUG, "admin", {
      allow_gpt_bot: false, allow_claude_bot: false, allow_cc_bot: false, allow_bytespider: false,
    });
    expect((await stateOrders()).every(order => order.status === "done" && !order.review)).toBe(true);
  });
});

describe("AI 运营指挥塔状态聚合与自主度持久化", () => {
  it("还未采集时不把整站页面当作零抓取告警，不展示默认在线率", async () => {
    const result = await getCopilotRoute(
      makeReq(`http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`, adminToken), ctx
    );
    const { data } = (await result.json()) as ApiResponse<MaintenanceCopilotStateResponse>;
    expect(data.analytics.dataSources.telemetry.collected).toBe(false);
    expect(data.exceptions.some(card => card.id === "exc-struct-zero-crawl")).toBe(false);
    expect(data.specialists.find(agent => agent.id === "struct")?.metricText).toContain("尚未采集");
    expect(data.specialists.find(agent => agent.id === "bot")?.evidence.join("")).not.toContain("在线率 100%");
  });

  it("聚合 5 名中文 AI 专员、按严重度排序异常卡片并设置 private no-store 响应头", async () => {
    // 有一条真实访问样本后，才可确认其余页面尚未触达。
    recordSiteCrawlerHit(SLUG, {
      userAgent: "Googlebot", path: `/sites/${SLUG}/en`, status: 200, ttfbMs: 65, source: "live_traffic",
    });
    await updateSiteSeoPolicy(SLUG, "admin", { allow_gpt_bot: true });
    await runSelfOperateCycle(SLUG, "admin", { useModel: false });

    const res = await getCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot?days=30`,
        adminToken
      ),
      ctx
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    const payload = (await res.json()) as ApiResponse<MaintenanceCopilotStateResponse>;
    expect(payload.code).toBe(0);
    const state = payload.data;

    expect(state.slug).toBe(SLUG);
    expect(state.autonomyMode).toBe("copilot");
    expect(state.canExecuteAdminActions).toBe(true);
    expect(state.hasUndoSnapshot).toBe(true);
    expect(state.totalPages).toBeGreaterThan(0);
    expect(state.activeAgentsCount).toBe(5);
    expect(state.uptimeRatio).toBeGreaterThanOrEqual(0);
    expect(state.uptimeRatio).toBeLessThanOrEqual(1);

    // 验证 5 名 AI 专员完整且为清晰中文命名
    expect(state.specialists.map((s) => s.id)).toEqual([
      "seo",
      "design",
      "struct",
      "writer",
      "bot",
    ]);
    expect(state.specialists.map((s) => s.name)).toEqual([
      "SEO/GEO 巡检员",
      "网页视觉设计师",
      "站内结构架构师",
      "内容与 FAQ 主笔",
      "流量与爬虫守门员",
    ]);
    for (const sp of state.specialists) {
      expect(sp.headline.length).toBeGreaterThan(4);
      expect(sp.evidence.length).toBeGreaterThan(0);
    }

    // 验证异常卡片按 critical -> warning -> info 严格排序
    const severityOrder = { critical: 0, warning: 1, info: 2 };
    for (let i = 1; i < state.exceptions.length; i += 1) {
      expect(severityOrder[state.exceptions[i - 1].severity]).toBeLessThanOrEqual(
        severityOrder[state.exceptions[i].severity]
      );
    }

    // 必须包含 critical SEO 修复卡、自运营提案卡、zeroCrawl 警告卡和 AI 训练爬虫防护建议卡
    expect(
      state.exceptions.some(
        (c) => c.actionKind === "apply_seo_fix" && c.severity === "critical" && c.diffLines.length >= 2
      )
    ).toBe(true);
    expect(
      state.exceptions.some(
        (c) => c.actionKind === "approve_proposal" && Boolean(c.proposalId)
      )
    ).toBe(true);
    expect(
      state.exceptions.some(
        (c) =>
          c.specialistId === "struct" &&
          c.actionKind === "open_module" &&
          c.targetModule === "structure"
      )
    ).toBe(true);
    expect(
      state.exceptions.some(
        (c) =>
          c.specialistId === "bot" &&
          c.actionKind === "toggle_bot_policy" &&
          c.botPolicyPatch?.allow_gpt_bot === false
      )
    ).toBe(true);
    expect(state.activities.length).toBeGreaterThan(0);
  });

  it("管理员切换自主度模式持久化至 copilot-state.json 并在刷新后保持生效", async () => {
    const postRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "set_autonomy", autonomyMode: "autopilot" }
      ),
      ctx
    );
    expect(postRes.status).toBe(200);
    const body = (await postRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>;
    expect(body.data.ok).toBe(true);
    expect(body.data.executed).toBe(true);
    expect(body.data.state.autonomyMode).toBe("autopilot");

    const stateFile = join(
      paths().artifactsDir,
      "operations",
      "copilot-state.json"
    );
    expect(existsSync(stateFile)).toBe(true);
    const rawDisk = JSON.parse(readFileSync(stateFile, "utf-8")) as {
      autonomyMode: string;
    };
    expect(rawDisk.autonomyMode).toBe("autopilot");

    const getRes = await getCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken
      ),
      ctx
    );
    const refreshed = (await getRes.json()) as ApiResponse<MaintenanceCopilotStateResponse>;
    expect(refreshed.data.autonomyMode).toBe("autopilot");
  });
});

describe("多 Agent 对话派单、HITL 拍板 vs 全自动执行与安全回滚", () => {
  it("复合指令点亮全部匹配专员并在半托管模式下返回最高优 HITL 拍板卡，不擅自变更线上状态", async () => {
    await updateSiteSeoPolicy(SLUG, "admin", { allow_gpt_bot: true });
    const releaseBefore = deployment(paths())?.active?.id;

    const res = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        {
          action: "dispatch",
          prompt: "修完 L6 后拦截训练爬虫并写文章",
        }
      ),
      ctx
    );
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as ApiResponse<MaintenanceCopilotCommandResponse>;

    expect(data.dispatchedSpecialists).toEqual(
      expect.arrayContaining(["seo", "bot", "writer"])
    );
    expect(data.reasoningSteps.length).toBeGreaterThanOrEqual(3);
    expect(data.needsApproval).toBe(true);
    expect(data.executed).toBe(false);
    expect(data.pendingAction?.actionKind).toBe("apply_seo_fix");

    // 半托管模式未经确认不得修改线上发布或爬虫策略
    expect(deployment(paths())?.active?.id).toBe(releaseBefore);
    expect(readSiteSeoPolicy(SLUG).botPolicy.allowGptBot).toBe(true);
  });

  it("在全自动模式下执行复合指令会直接落地 SEO 修复与训练爬虫拦截，并支持一键撤销回滚", async () => {
    await updateSiteSeoPolicy(SLUG, "admin", { allow_gpt_bot: true });
    const releaseBefore = deployment(paths())?.active?.id;

    // 切至全自动模式
    await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "set_autonomy", autonomyMode: "autopilot" }
      ),
      ctx
    );

    // 复合执行：自动修 L6 + 自动拦截训练爬虫
    const res = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        {
          action: "dispatch",
          prompt: "修完 L6 后拦截训练爬虫并写文章",
        }
      ),
      ctx
    );
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as ApiResponse<MaintenanceCopilotCommandResponse>;
    expect(data.executed).toBe(true);
    expect(data.needsApproval).toBe(false);
    expect(data.openDrawerModule).toBe("articles");

    // 验证真实落盘生效：新版本已上线 + GPTBot 已被拦截
    expect(deployment(paths())?.active?.id).not.toBe(releaseBefore);
    expect(readSiteSeoPolicy(SLUG).botPolicy.allowGptBot).toBe(false);
    expect(data.state.hasUndoSnapshot).toBe(true);

    // 第一次撤销：优先回滚最近一次爬虫策略变更（GPTBot 恢复为 true）
    const undoBotRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "dispatch", prompt: "回滚 robots.txt 策略" }
      ),
      ctx
    );
    expect(undoBotRes.status).toBe(200);
    const undoBotBody = (await undoBotRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>;
    expect(undoBotBody.data.executed).toBe(true);
    expect(readSiteSeoPolicy(SLUG).botPolicy.allowGptBot).toBe(true);
  });

  it("支持画布/结构/文章/FAQ 意图展开对应专项模块、执行探针以及审批/忽略自运营提案", async () => {
    // 1. 视觉改版 -> studio
    const designRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "dispatch", prompt: "打开画布改首页首图和排版" }
      ),
      ctx
    );
    const designData = ((await designRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(designData.dispatchedSpecialists).toEqual(["design"]);
    expect(designData.openDrawerModule).toBe("studio");

    // 2. 结构补链 -> structure
    const structRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "dispatch", prompt: "查看未收录页和 0 抓取页面结构" }
      ),
      ctx
    );
    const structData = ((await structRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(structData.dispatchedSpecialists).toEqual(["struct"]);
    expect(structData.openDrawerModule).toBe("structure");

    // 3. FAQ 问答 -> flywheel
    const faqRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "dispatch", prompt: "审核待发买家 FAQ 问答" }
      ),
      ctx
    );
    const faqData = ((await faqRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(faqData.dispatchedSpecialists).toEqual(["writer"]);
    expect(faqData.openDrawerModule).toBe("flywheel");

    // 4. 全面巡检探针 -> 采集真实探针事件
    const probeRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "execute", actionKind: "run_probe" }
      ),
      ctx
    );
    const probeData = ((await probeRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(probeData.executed).toBe(true);
    expect(probeData.state.analytics.recentBotEvents.length).toBeGreaterThan(0);

    // 5. 自运营提案生成 + 忽略提案
    const runOpsRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "execute", actionKind: "run_self_operate" }
      ),
      ctx
    );
    const runOpsData = ((await runOpsRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    const proposalCard = runOpsData.state.exceptions.find(
      (c) => c.actionKind === "approve_proposal" && c.proposalId
    );
    expect(proposalCard?.proposalId).toBeTruthy();

    const dismissRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        {
          action: "execute",
          actionKind: "dismiss_proposal",
          proposalId: proposalCard!.proposalId,
        }
      ),
      ctx
    );
    expect(dismissRes.status).toBe(200);
    const dismissData = ((await dismissRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(dismissData.executed).toBe(true);
    expect(
      dismissData.state.exceptions.some(
        (c) => c.proposalId === proposalCard!.proposalId
      )
    ).toBe(false);
  });

  it("执行 SEO 修复后可通过 action=undo 回滚已发布线上版本", async () => {
    const releaseBefore = deployment(paths())?.active?.id;
    const fixRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "execute", actionKind: "apply_seo_fix" }
      ),
      ctx
    );
    expect(fixRes.status).toBe(200);
    const releaseAfterFix = deployment(paths())?.active?.id;
    expect(releaseAfterFix).toBeTruthy();
    expect(releaseAfterFix).not.toBe(releaseBefore);

    const undoRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "undo" }
      ),
      ctx
    );
    expect(undoRes.status).toBe(200);
    const undoData = ((await undoRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(undoData.executed).toBe(true);
    expect(deployment(paths())?.active?.id).toBe(releaseBefore);
  });
});

describe("服务端鉴权与管理员/租户 RBAC 边界", () => {
  it("未登录请求返回 401，未授权租户返回 403", async () => {
    const unauthGet = await getCopilotRoute(
      makeReq(`http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`, ""),
      ctx
    );
    expect(unauthGet.status).toBe(401);

    const unauthPost = await postCopilotRoute(
      makeReq(`http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`, "", {
        action: "dispatch",
        prompt: "查看状态",
      }),
      ctx
    );
    expect(unauthPost.status).toBe(401);

    const forbiddenGet = await getCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        unassignedTenantToken
      ),
      ctx
    );
    expect(forbiddenGet.status).toBe(403);

    const forbiddenPost = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        unassignedTenantToken,
        { action: "dispatch", prompt: "查看状态" }
      ),
      ctx
    );
    expect(forbiddenPost.status).toBe(403);
  });

  it("已授权租户可只读查询与运行探针，管理员变更操作均强制 403，对话变更请求返回只读说明", async () => {
    // 已授权租户可读状态，且 canExecuteAdminActions 为 false
    const getRes = await getCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        assignedTenantToken
      ),
      ctx
    );
    expect(getRes.status).toBe(200);
    const state = ((await getRes.json()) as ApiResponse<MaintenanceCopilotStateResponse>).data;
    expect(state.canExecuteAdminActions).toBe(false);
    expect(state.exceptions.some((e) => e.actionKind === "approve_proposal")).toBe(false);

    // 只读对话查询允许
    const statusRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        assignedTenantToken,
        { action: "dispatch", prompt: "查看网站健康状况" }
      ),
      ctx
    );
    expect(statusRes.status).toBe(200);
    const statusData = ((await statusRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(statusData.executed).toBe(true);
    expect(statusData.needsApproval).toBe(false);

    // 探针拨测允许
    const probeRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        assignedTenantToken,
        { action: "execute", actionKind: "run_probe" }
      ),
      ctx
    );
    expect(probeRes.status).toBe(200);

    // 租户通过对话要求执行变更 -> 200 礼貌只读说明，不执行也不拉起审批
    const chatMutateRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        assignedTenantToken,
        { action: "dispatch", prompt: "帮我修掉 L6 必改问题并拦截训练爬虫" }
      ),
      ctx
    );
    expect(chatMutateRes.status).toBe(200);
    const chatMutateData = ((await chatMutateRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(chatMutateData.executed).toBe(false);
    expect(chatMutateData.needsApproval).toBe(false);
    expect(chatMutateData.reply).toContain("管理员");

    // 所有管理员独占动作均返回 403（包括仅传 exceptionId 试图绕过 actionKind 的情形）
    const forbiddenBodies: unknown[] = [
      { action: "set_autonomy", autonomyMode: "autopilot" },
      { action: "undo" },
      { action: "execute", actionKind: "apply_seo_fix" },
      { action: "execute", actionKind: "toggle_bot_policy" },
      { action: "execute", actionKind: "run_self_operate" },
      { action: "execute", actionKind: "approve_proposal", proposalId: "seo_fix:x" },
      { action: "execute", actionKind: "dismiss_proposal", proposalId: "seo_fix:x" },
      { action: "execute", actionKind: "undo_last" },
      { action: "execute", exceptionId: "exc-seo-blockers" },
    ];
    for (const body of forbiddenBodies) {
      const res = await postCopilotRoute(
        makeReq(
          `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
          assignedTenantToken,
          body
        ),
        ctx
      );
      expect(res.status).toBe(403);
    }
  });
});
