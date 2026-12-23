import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CreateSiteFromDossierInputSchema,
  EnterpriseDossierSchema,
  SiteBuildRunSchema,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";

const agent = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agent);

import { GET as getBuildRun } from "../apps/platform/src/app/api/admin/sites/[slug]/build-run/route";
import { GET as getAgents } from "../apps/platform/src/app/api/admin/agents/route";
import { authenticateAccount, createTenantSubAccount, deleteTenantSubAccount } from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite, listAuthorizedSites } from "../apps/platform/src/lib/admin-service";
import { BUILD_ROLES, MAX_REWORK_ROUNDS, runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { contrastWithWhite } from "../apps/platform/src/lib/site-designer-skill";

let root: string;
const slug = "demo-industrial";
const input = CreateSiteFromDossierInputSchema.parse({
  slug, brand_en: "Demo", brand_zh: "测试企业", legal_name: "Demo Inc", domain: "https://orchestrator.example",
  locales: ["en", "zh"], default_locale: "en", contact_email: "demo@example.org", contact_phone: "10000",
  address_en: "Sample", address_zh: "示例地址", initial_product_name_en: "Station", initial_product_name_zh: "工作站",
  initial_product_sku: "sku-01", initial_specs_markdown: "|Power|10|kW|\n|Weight|150|kg|",
});

/** 构造一份带数值参数出处的最小企业档案，每个站点使用独立域名。 */
function dossierFor(id: string): EnterpriseDossier {
  return EnterpriseDossierSchema.parse({
    tenantId: id, brandName: { en: "Orbit", zh: "轨道" }, legalName: "Orbit Machinery Co., Ltd.",
    locales: ["en", "zh"], defaultLocale: "en", domain: `https://${id}.example`,
    contact: { email: "sales@orbit.example", phone: "", addresses: [] },
    trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
    categories: [{ slug: "core", names: { en: "Core", zh: "核心" } }],
    products: [{
      slug: "m1", sku: "M-1", categorySlug: "core", names: { en: "Mill M1", zh: "铣床 M1" },
      summaries: { en: "Compact mill.", zh: "紧凑铣床。" },
      specs: [{ key: "power", label: { en: "Power", zh: "功率" }, value: "5", unit: "kW", verifiedSource: "spec.md#L2" }],
      applications: [], mediaAssets: [], faqs: [],
    }],
  });
}

/** 以低对比度主色在隔离工作区直接调用建站总控。 */
async function build(id: string, extra: Partial<Parameters<typeof runSiteBuild>[0]> = {}) {
  const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
  return runSiteBuild({
    workspaceRoot: root, slug: id, mode: "create", source: "admin", dossier: dossierFor(id),
    designOverrides: { primaryColor: "#F2F2F2" },
    collectReference: async () => ({ blueprint, skipped: true, summary: "未提供参考页" }),
    ...extra,
  });
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "sf-orchestrator-"));
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "test-local-admin");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", "test-local-tenant");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("建站总控调度七类职责", () => {
  it("后台建站按固定顺序执行七类职责、逐步通过契约并落盘运行记录", async () => {
    const created = await createAndProvisionSite(input);
    const file = join(root, "workspaces", slug, "dossier", "artifacts", "build-run.json");
    const run = SiteBuildRunSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    const first = run.steps.filter((s) => s.round === 0);
    expect(first.map((s) => s.role)).toEqual(BUILD_ROLES.map((r) => r.role));
    expect(first.every((s) => s.status !== "failed" && s.contract !== "failed")).toBe(true);
    expect(run.mode).toBe("create");
    expect(run.max_rework_rounds).toBe(MAX_REWORK_ROUNDS);
    expect(created.build_outcome).toBe(run.outcome);
    const [listed] = await listAuthorizedSites({ role: "admin", assigned_sites: [] } as never);
    expect(listed.build_outcome).toBe(run.outcome);
    expect(JSON.stringify(run)).not.toContain(input.contact_email);
  });

  it("低对比度主色派回前端锻造返工，一轮内解决并写入最终蓝图", async () => {
    const { run } = await build("contrast-fix");
    expect(run.rework).toHaveLength(1);
    expect(run.rework[0]).toMatchObject({ outcome: "improved", dispatched: [{ role: "ui-forge-agent", actions: ["darken-primary"] }] });
    expect(run.steps.some((s) => s.role === "ui-forge-agent" && s.round === 1)).toBe(true);
    expect(run.open_findings.some((f) => f.code.startsWith("contrast"))).toBe(false);
    const saved = JSON.parse(readFileSync(join(root, "workspaces", "contrast-fix", "dossier", "design.json"), "utf8"));
    expect(contrastWithWhite(saved.designTokens.primaryColor)).toBeGreaterThanOrEqual(4.5);
    expect(run.open_findings.every((f) => !f.auto_fix)).toBe(true);
  });

  it("返工无法解决时最多 2 轮后熔断，问题保留并标记未放行", async () => {
    let shade = 0xf0;
    const { run } = await build("never-fixed", {
      fixers: {
        "ui-forge-agent": ({ blueprint }) => {
          shade -= 1;
          blueprint.designTokens.primaryColor = "#" + shade.toString(16).toUpperCase().repeat(3);
          return ["nudge"];
        },
      },
    });
    expect(run.rework.map((r) => r.round)).toEqual([1, 2]);
    expect(run.rework.every((r) => r.outcome === "unchanged")).toBe(true);
    expect(run.steps.filter((s) => s.role === "critic-qa-agent").map((s) => s.round)).toEqual([0, 1, 2]);
    expect(run.outcome).toBe("blocked");
    expect(run.open_findings).toContainEqual(expect.objectContaining({ code: "contrast-primary", owner: "ui-forge-agent", auto_fix: true }));
  });

  it("返工产生无效契约时保留原档案，并将失败步骤写入审计记录", async () => {
    const { run } = await build("invalid-fix", { fixers: {
      "ui-forge-agent": ({ dossier }) => { dossier.tenantId = ""; return ["bad-edit"]; },
    } });
    expect(run.rework).toHaveLength(1);
    expect(run.rework[0].outcome).toBe("rolled-back");
    expect(run.steps.at(-1)).toMatchObject({ contract: "failed", round: 1 });
    expect(run.outcome).toBe("blocked");
    expect(JSON.parse(readFileSync(join(root, "workspaces", "invalid-fix", "dossier", "dossier.json"), "utf8")).tenantId).toBe("invalid-fix");
  });

  it("返工让问题变多时回滚到返工前状态并停止", async () => {
    const { run } = await build("rolled-back", {
      fixers: {
        "ui-forge-agent": ({ blueprint }) => {
          blueprint.designTokens.accentColor = "#FAFAFA";
          blueprint.designTokens.primaryColor = "#F0F0F0";
          return ["break-accent"];
        },
      },
    });
    expect(run.rework).toHaveLength(1);
    expect(run.rework[0].outcome).toBe("rolled-back");
    const saved = JSON.parse(readFileSync(join(root, "workspaces", "rolled-back", "dossier", "design.json"), "utf8"));
    expect(saved.designTokens.primaryColor).toBe("#F2F2F2");
    expect(saved.designTokens.accentColor).not.toBe("#FAFAFA");
  });

  it("命令行重编沿用已存版式，不重新规划、不自动返工", async () => {
    const stored = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    stored.designTokens.primaryColor = "#F2F2F2";
    const { run } = await build("rebuild-only", {
      mode: "rebuild", source: "cli",
      collectReference: async () => ({ blueprint: stored, skipped: true, summary: "沿用工作区已存蓝图" }),
    });
    expect(run.steps.find((s) => s.role === "ia-cro-planner-agent")?.status).toBe("skipped");
    expect(run.steps.find((s) => s.role === "industry-architect-agent")?.status).toBe("skipped");
    expect(run.rework).toEqual([]);
    expect(run.open_findings.some((f) => f.code === "contrast-primary")).toBe(true);
  });

  it("建站过程接口与架构统计按账号授权隔离", async () => {
    await createAndProvisionSite(input);
    const url = (s: string) => `http://localhost/api/admin/sites/${s}/build-run`;
    const ctx = (s: string) => ({ params: Promise.resolve({ slug: s }) });
    const req = (s: string, token?: string) => new Request(url(s), token ? { headers: { authorization: "Bearer " + token } } : {});
    const admin = authenticateAccount("admin", "test-local-admin").access_token;
    const operator = authenticateAccount("demo_operator", "test-local-tenant").access_token;

    expect((await getBuildRun(req(slug) as never, ctx(slug))).status).toBe(401);
    expect((await getBuildRun(req(slug, admin) as never, ctx(slug))).status).toBe(200);
    expect((await getBuildRun(req(slug, operator) as never, ctx(slug))).status).toBe(200);
    expect((await getBuildRun(req("other-site", operator) as never, ctx("other-site"))).status).toBe(403);
    expect((await getBuildRun(req("missing-site", admin) as never, ctx("missing-site"))).status).toBe(404);

    const agents = async (token: string) =>
      (await (await getAgents(new Request("http://localhost/api/admin/agents", { headers: { authorization: "Bearer " + token } }) as never)).json()).data;
    expect((await agents(admin)).build_stats.runs_total).toBe(1);
    expect((await agents(operator)).build_stats.recent.map((r: { slug: string }) => r.slug)).toEqual([slug]);

    const outsider = createTenantSubAccount({ username: `outsider_${Date.now()}`, display_name: "无站点租户", password: "Outsider#2026", assigned_sites: [] });
    try {
      const token = authenticateAccount(outsider.username, "Outsider#2026").access_token;
      expect((await getBuildRun(req(slug, token) as never, ctx(slug))).status).toBe(403);
      expect((await agents(token)).build_stats.runs_total).toBe(0);
    } finally {
      deleteTenantSubAccount(outsider.id);
    }
  });
});
