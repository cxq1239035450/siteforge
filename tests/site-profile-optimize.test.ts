import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readWorkspaceBlueprint, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { CreateSiteFromDossierInputSchema, SiteBuildRunSchema, type TemplateBlueprint } from "@siteforge/contracts";

const agent = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agent);

import { GET as getProfile } from "../apps/platform/src/app/api/admin/sites/[slug]/profile/route";
import { POST as postBuildRun } from "../apps/platform/src/app/api/admin/sites/[slug]/build-run/route";
import { GET as getOptimize, POST as postOptimize } from "../apps/platform/src/app/api/admin/sites/[slug]/optimize/route";
import { POST as postUndo } from "../apps/platform/src/app/api/admin/sites/[slug]/optimize/undo/route";
import { authenticateAccount, createTenantSubAccount, deleteTenantSubAccount } from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";
import { BUILD_ROLES, classifyFindings, heroTextContrast } from "../apps/platform/src/lib/site-build-orchestrator";
import { withSiteJobLock } from "../apps/platform/src/lib/site-job-lock";

let root: string;
const slug = "demo-industrial";
const input = CreateSiteFromDossierInputSchema.parse({
  slug, brand_en: "Demo", brand_zh: "测试企业", legal_name: "Demo Inc", domain: "https://profile.example",
  locales: ["en", "zh"], default_locale: "en", contact_email: "demo@example.org", contact_phone: "10000",
  address_en: "Sample", address_zh: "示例地址", initial_product_name_en: "Station", initial_product_name_zh: "工作站",
  initial_product_sku: "sku-01", initial_specs_markdown: "|Power|10|kW|\n|Weight|150|kg|",
});

const ctx = (s: string) => ({ params: Promise.resolve({ slug: s }) });
/** 构造带会话令牌的接口请求。 */
function req(path: string, token?: string, body?: unknown) {
  return new Request("http://localhost/api/admin/sites/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never;
}
const json = async (res: Response) => (await res.json()).data;
const blueprintOf = (): TemplateBlueprint =>
  readWorkspaceBlueprint(resolveTenantWorkspacePaths(root, slug))!;
const buildRunOf = () =>
  SiteBuildRunSchema.parse(JSON.parse(readFileSync(join(root, "workspaces", slug, "dossier", "artifacts", "build-run.json"), "utf8")));

/** 模拟已配置的 Codex：文案、规划、复审、对话调整按提示词分流。 */
function configureAgent(adjustment: Record<string, string>) {
  agent.getAgentStatus.mockReturnValue({ configured: true, provider: "codex-cli", engine: "codex-cli" });
  agent.runAgentTask.mockImplementation(async (prompt: string) => {
    const text = prompt.includes("一句话调整") ? JSON.stringify(adjustment)
      : prompt.includes("品牌文案与双语创译总监")
        ? JSON.stringify({ headline: {}, subheadline: {}, company_summary: {}, products: [], categories: [] })
      : prompt.includes("根据本地预编译检查结果")
        ? JSON.stringify({ navigation: "keep", productFaq: "keep", missingDescriptions: "keep", duplicateSummaries: "keep" })
        : JSON.stringify({ journey: "capabilities", layout: "standard", hero: "banner", cards: "elevated", detail: "sampling", question: "specifications", proof: "process" });
    return { text, engine: "codex-cli", runId: "run-" + agent.runAgentTask.mock.calls.length };
  });
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "sf-profile-"));
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "test-local-admin");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", "test-local-tenant");
  agent.getAgentStatus.mockReturnValue({ configured: false, provider: "none", engine: "none" });
  agent.runAgentTask.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("首屏文字对比度门禁", () => {
  const tokens = (over: Partial<TemplateBlueprint["designTokens"]>) => ({
    primaryColor: "#18181B", accentColor: "#C2410C", surfaceColor: "#FAF7F4", neutralPalette: "stone", headingFont: "Inter",
    bodyFont: "Inter", textColor: "#1C1917", radius: "round", headerStyle: "dark", heroVariant: "banner", cardStyle: "flat", ...over,
  }) as TemplateBlueprint["designTokens"];
  const blueprint = (over: Partial<TemplateBlueprint["designTokens"]>) => ({ designTokens: tokens(over), pageLayouts: [] }) as unknown as TemplateBlueprint;

  it("banner 白字压在主色到强调色渐变上，两端任一过浅都派给前端锻造自动返工", () => {
    expect(heroTextContrast(tokens({})).ratio).toBeGreaterThanOrEqual(4.5);
    const found = classifyFindings([], blueprint({ accentColor: "#F59E0B" }));
    expect(found).toContainEqual(expect.objectContaining({ code: "contrast-hero", owner: "ui-forge-agent", auto_fix: true }));
  });

  it("非 banner 首屏比对正文色与表面色，同样派给前端锻造自动返工修复", () => {
    const found = classifyFindings([], blueprint({ heroVariant: "split", textColor: "#D4D4D8", surfaceColor: "#FFFFFF" }));
    expect(found).toContainEqual(expect.objectContaining({ code: "contrast-hero", owner: "ui-forge-agent", auto_fix: true }));
    expect(classifyFindings([], blueprint({ heroVariant: "split" })).some((f) => f.code === "contrast-hero")).toBe(false);
  });

  it("行业样式不再覆盖 banner 首屏背景（共享单一事实源样式）", () => {
    const sharedCss = readFileSync(join(__dirname, "../packages/storefront-ui/src/storefront.css"), "utf8");
    const platformLayout = readFileSync(join(__dirname, "../apps/platform/src/app/layout.tsx"), "utf8");
    expect(platformLayout).toContain("@siteforge/storefront-ui/storefront.css");
    const rules = sharedCss.match(/[^{}\n]*\[data-industry="[a-z]+"\][^{}\n]*\.sf-hero(?:::before)?\s*\{[^}]*\}/g) ?? [];
    const overriding = rules.filter((r) => /background|display:\s*none/.test(r.split("{")[1]) && !r.includes(':not([data-hero="banner"])'));
    expect(overriding).toEqual([]);
    // 服饰行业把指标卡做成透明底，banner 渐变上的指标文字必须改成白色。
    expect(sharedCss).toContain(`.sf-storefront[data-industry="apparel"][data-hero="banner"] .sf-hero .sf-metric-card :is(dt, dd, .sf-metric-unit) { color: #ffffff; }`);
  });
});

describe("企业画像、按画像自动建站与对话优化", () => {
  it("画像数量与建站记录一致；租户只读，建站与对话接口对租户返回 403", async () => {
    await createAndProvisionSite(input);
    const admin = authenticateAccount("admin", "test-local-admin").access_token;
    const operator = authenticateAccount("demo_operator", "test-local-tenant").access_token;

    const profile = await json(await getProfile(req(slug + "/profile", admin), ctx(slug)));
    const run = buildRunOf();
    const facts = run.steps.find((s) => s.role === "fact-dossier-agent" && s.round === 0)!.outputs;
    const media = run.steps.find((s) => s.role === "media-art-director-agent")!.outputs;
    expect(profile.counts.products).toBe(facts.products);
    const forged = run.steps.find((s) => s.role === "ui-forge-agent" && s.round === 0)!.outputs;
    expect(profile.counts.categories).toBe(forged.categories ?? facts.categories);
    expect(profile.counts.sourced_specs).toBe(facts.sourced_specs);
    expect(profile.counts.specs_total).toBe(facts.specs_total);
    expect(profile.counts.products_with_photos).toBe(media.products_with_photos);
    expect(profile.build_run.run_id).toBe(run.run_id);
    expect(profile.can_manage).toBe(true);

    const tenantView = await getProfile(req(slug + "/profile", operator), ctx(slug));
    expect(tenantView.status).toBe(200);
    expect((await json(tenantView)).can_manage).toBe(false);
    expect((await postBuildRun(req(slug + "/build-run", operator, {}), ctx(slug))).status).toBe(403);
    expect((await postOptimize(req(slug + "/optimize", operator, { message: "首屏改成居中" }), ctx(slug))).status).toBe(403);
    expect((await getOptimize(req(slug + "/optimize", operator), ctx(slug))).status).toBe(403);
    expect((await postUndo(req(slug + "/optimize/undo", operator, {}), ctx(slug))).status).toBe(403);
    expect((await getProfile(req(slug + "/profile"), ctx(slug))).status).toBe(401);
    expect((await getProfile(req("../x/profile", admin), ctx("../x"))).status).toBe(404);

    const outsider = createTenantSubAccount({ username: `outsider_${Date.now()}`, display_name: "无站点租户", password: "Outsider#2026", assigned_sites: [] });
    try {
      const token = authenticateAccount(outsider.username, "Outsider#2026").access_token;
      expect((await getProfile(req(slug + "/profile", token), ctx(slug))).status).toBe(403);
    } finally {
      deleteTenantSubAccount(outsider.id);
    }
  });

  it("按画像自动建站重新调用模型规划与复审，写入 replan 记录；同站点任务占用时返回 409", async () => {
    await createAndProvisionSite(input);
    const first = buildRunOf();
    const original = blueprintOf();
    configureAgent({});
    const admin = authenticateAccount("admin", "test-local-admin").access_token;

    let release!: () => void;
    const held = withSiteJobLock(slug, "optimize", "other-admin", () => new Promise<void>((r) => { release = r; }));
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    const busy = await postBuildRun(req(slug + "/build-run", admin, {}), ctx(slug));
    expect(busy.status).toBe(409);
    const busyProfile = await json(await getProfile(req(slug + "/profile", admin), ctx(slug)));
    expect(busyProfile.lock).toMatchObject({ busy: true, kind: "optimize", actor: "other-admin" });
    release();
    await held;

    const res = await postBuildRun(req(slug + "/build-run", admin, {}), ctx(slug));
    expect(res.status).toBe(200);
    const run = SiteBuildRunSchema.parse(await json(res));
    expect(run.mode).toBe("replan");
    expect(run.run_id).not.toBe(first.run_id);
    expect(run.steps.filter((s) => s.round === 0).map((s) => s.role)).toEqual(BUILD_ROLES.map((r) => r.role));
    const architect = run.steps.find((s) => s.role === "site-architect-agent")!;
    expect(architect).toMatchObject({ status: "passed", contract: "passed" });
    // P0-1：已落盘设计师架构的站点在 replan 时保真沿用设计师架构，不被旧规划器拆毁
    expect(blueprintOf()).toEqual(original);
    const preservedCandidate = join(root, "workspaces", slug, "dossier", "artifacts", "builds", run.run_id, "workspaces", slug, "dossier");
    expect(JSON.parse(readFileSync(join(preservedCandidate, "design.json"), "utf8")).designTokens.heroVariant)
      .toBe(original.designTokens.heroVariant);
    expect(run.steps.find((s) => s.role === "brand-copywriter-agent")?.llm_calls).toBe(1);

    // 移除设计师简报模拟传统模板站：replan 应重新调用模型规划与复审，写入 storefront-plan 与候选 design.json
    agent.runAgentTask.mockClear();
    rmSync(join(root, "workspaces", slug, "dossier", "artifacts", "web-designer-brief.json"), { force: true });
    const legacyRes = await postBuildRun(req(slug + "/build-run", admin, {}), ctx(slug));
    expect(legacyRes.status).toBe(200);
    const legacyRun = SiteBuildRunSchema.parse(await json(legacyRes));
    expect(legacyRun.mode).toBe("replan");
    expect(legacyRun.steps.find((s) => s.role === "site-architect-agent")).toMatchObject({
      status: "passed",
      contract: "passed",
      execution_mode_used: "llm",
    });
    expect(legacyRun.engines.map((e) => e.stage)).toEqual(expect.arrayContaining(["copywriting", "planning", "review"]));
    expect(agent.runAgentTask.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(blueprintOf()).toEqual(original);
    const candidate = join(root, "workspaces", slug, "dossier", "artifacts", "builds", legacyRun.run_id, "workspaces", slug, "dossier");
    expect(JSON.parse(readFileSync(join(candidate, "design.json"), "utf8")).designTokens)
      .toMatchObject({ heroVariant: "banner", cardStyle: "elevated" });

    const profile = await json(await getProfile(req(slug + "/profile", admin), ctx(slug)));
    expect(profile.build_run.run_id).toBe(legacyRun.run_id);
    expect(profile.design.candidate_run_id).toBe(legacyRun.run_id);
    expect(profile.design.selection).toMatchObject({ journey: "capabilities", hero: "banner", detail: "sampling" });
    expect(profile.lock.busy).toBe(false);
  });

  it("对话调整版式与配色后可撤销恢复，记录逐站保存", async () => {
    await createAndProvisionSite(input);
    const before = buildRunOf();
    const original = blueprintOf().designTokens;
    configureAgent({ hero: "centered", cards: "elevated", journey: "keep", detail: "keep", primary_color: "#1E3A8A", accent_color: "keep", reply: "首屏改为居中，卡片加投影，主色换深蓝" });
    const admin = authenticateAccount("admin", "test-local-admin").access_token;

    const sent = await json(await postOptimize(req(slug + "/optimize", admin, { message: "首屏居中，卡片加投影，主色深蓝" }), ctx(slug)));
    expect(sent.turn.status).toBe("applied");
    expect(sent.turn.changes.map((c: { field: string }) => c.field)).toEqual(expect.arrayContaining(["hero", "cards", "primary_color"]));
    expect(sent.turn.score_before).toBeTypeOf("number");
    expect(sent.turn.score_after).toBe(buildRunOf().quality.total_score);
    expect(agent.runAgentTask).toHaveBeenCalledTimes(1);
    expect(agent.runAgentTask.mock.calls[0][0]).not.toContain("demo@example.org");
    expect(blueprintOf().designTokens).toMatchObject({ heroVariant: "centered", cardStyle: "elevated", primaryColor: "#1E3A8A" });
    expect(buildRunOf().mode).toBe("optimize");
    expect(sent.history.undo_turn_id).toBe(sent.turn.id);

    const undone = await json(await postUndo(req(slug + "/optimize/undo", admin, {}), ctx(slug)));
    expect(undone.turn).toMatchObject({ status: "undone", undo_of: sent.turn.id });
    expect(blueprintOf().designTokens).toEqual(original);
    expect(buildRunOf().run_id).toBe(before.run_id);
    expect(undone.history.undo_turn_id).toBeNull();
    expect((await postUndo(req(slug + "/optimize/undo", admin, {}), ctx(slug))).status).toBe(409);

    const history = await json(await getOptimize(req(slug + "/optimize", admin), ctx(slug)));
    expect(history.turns.map((t: { status: string }) => t.status)).toEqual(["applied", "undone"]);
  });

  it("改动会引入新的对比度硬性问题时拒绝应用，站点保持不变", async () => {
    await createAndProvisionSite(input);
    const original = blueprintOf().designTokens;
    const before = buildRunOf();
    configureAgent({ hero: "keep", cards: "keep", journey: "keep", detail: "keep", primary_color: "#FDE68A", accent_color: "keep", reply: "主色改为浅黄" });
    const admin = authenticateAccount("admin", "test-local-admin").access_token;

    const sent = await json(await postOptimize(req(slug + "/optimize", admin, { message: "主色换成浅黄色" }), ctx(slug)));
    expect(sent.turn.status).toBe("rejected");
    expect(sent.turn.new_hard_issues.join()).toContain("主色");
    expect(blueprintOf().designTokens).toEqual(original);
    expect(buildRunOf().run_id).toBe(before.run_id);
    expect(sent.history.undo_turn_id).toBeNull();
  });
});
