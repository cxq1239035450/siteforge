import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  AGENT_PIPELINE_STAGES,
  getAgentArchitectureSnapshot,
} from "../apps/platform/src/lib/agent-architecture";
import {
  authenticateAccount,
  createTenantSubAccount,
  deleteTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { GET as getAgentsRoute } from "../apps/platform/src/app/api/admin/agents/route";

const root = mkdtempSync(join(tmpdir(), "sf-agents-"));

beforeAll(() => {
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "AgentAdmin@2026");
  vi.stubEnv("MASTRA_API_KEY", "secret-must-never-leak-to-client");
  vi.stubEnv("RAKAZO_API_KEY", "rakazo-secret-never-leak");
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("Agent Architecture Snapshot & API Route", () => {
  it("describes 1 orchestrator + 6 specialized agents across 5 pipeline stages without leaking secrets", () => {
    const snapshot = getAgentArchitectureSnapshot();
    expect(snapshot.stages).toHaveLength(5);
    expect(AGENT_PIPELINE_STAGES.map((s) => s.order)).toEqual([0, 1, 2, 3, 4]);
    expect(AGENT_PIPELINE_STAGES.filter((s) => s.parallel).map((s) => s.key)).toEqual([
      "planning",
      "verification",
    ]);
    expect(snapshot.agents).toHaveLength(7);
    expect(snapshot.agents.map((a) => a.id)).toEqual([
      "orchestrator-control",
      "fact-dossier-agent",
      "brand-copywriter-agent",
      "media-art-director-agent",
      "site-architect-agent",
      "ui-forge-agent",
      "critic-qa-agent",
    ]);

    const ids = new Set<string>();
    const codes = new Set<string>();
    for (const agent of snapshot.agents) {
      expect(ids.has(agent.id)).toBe(false);
      expect(codes.has(agent.code)).toBe(false);
      ids.add(agent.id);
      codes.add(agent.code);
      expect(agent.responsibilities.length).toBeGreaterThanOrEqual(3);
      expect(agent.inputs.length).toBeGreaterThanOrEqual(1);
      expect(agent.outputs.length).toBeGreaterThanOrEqual(1);
      expect(agent.guardrails.length).toBeGreaterThanOrEqual(2);
      expect(agent.code_refs.length).toBeGreaterThanOrEqual(1);
    }

    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("secret-must-never-leak-to-client");
    expect(serialized).not.toContain("rakazo-secret-never-leak");
    expect(serialized).toContain("packages/adapters/src/agy-cli.ts");
    expect(serialized).not.toContain("codex-cli.ts");

    vi.stubEnv("AGENT_PROVIDER", "agy-cli");
    vi.stubEnv("AGY_CLI_BIN", process.execPath);
    const agySnapshot = getAgentArchitectureSnapshot();
    expect(agySnapshot.runtime.agent_provider).toBe("agy-cli");
    expect(agySnapshot.runtime.agent_configured).toBe(true);
    expect(agySnapshot.runtime.agent_engine).toContain("agy-cli");
    vi.stubEnv("AGENT_PROVIDER", "codex-cli");
    vi.stubEnv("CODEX_CLI_PATH", process.execPath);
    const codexSnapshot = getAgentArchitectureSnapshot();
    expect(codexSnapshot.runtime.agent_provider).toBe("codex-cli");
    expect(codexSnapshot.runtime.agent_configured).toBe(true);
    expect(JSON.stringify(codexSnapshot)).toContain("packages/adapters/src/codex-cli.ts");
    expect(JSON.stringify(codexSnapshot)).not.toContain(process.execPath);
    vi.stubEnv("AGENT_PROVIDER", "");
  });

  it("enforces session authentication on GET /api/admin/agents for admin and tenant accounts", async () => {
    const unauthRes = await getAgentsRoute(
      new Request("http://localhost:3111/api/admin/agents") as never
    );
    expect(unauthRes.status).toBe(401);

    const adminLogin = authenticateAccount("admin", "AgentAdmin@2026");
    const adminRes = await getAgentsRoute(
      new Request("http://localhost:3111/api/admin/agents", {
        headers: { Authorization: `Bearer ${adminLogin.access_token}` },
      }) as never
    );
    expect(adminRes.status).toBe(200);
    const adminBody = (await adminRes.json()) as {
      code: number;
      data: { agents: unknown[]; runtime: { max_rework_rounds: number } };
    };
    expect(adminBody.code).toBe(0);
    expect(adminBody.data.agents).toHaveLength(7);
    expect(adminBody.data.runtime.max_rework_rounds).toBe(2);

    const tenant = createTenantSubAccount({
      username: `agent_viewer_${Date.now()}`,
      display_name: "架构查看租户",
      password: "TenantView#2026",
      assigned_sites: [],
    });
    try {
      const tenantLogin = authenticateAccount(tenant.username, "TenantView#2026");
      const tenantRes = await getAgentsRoute(
        new Request("http://localhost:3111/api/admin/agents", {
          headers: { Authorization: `Bearer ${tenantLogin.access_token}` },
        }) as never
      );
      expect(tenantRes.status).toBe(200);
    } finally {
      deleteTenantSubAccount(tenant.id);
    }
  });
});
