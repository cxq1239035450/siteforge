import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, vi, describe, expect, it } from "vitest";
import {
  AdminHttpError,
  authenticateAccount,
  createTenantSubAccount,
  deleteTenantSubAccount,
  requireAdminSession,
  requireSiteAccess,
  updateTenantSubAccountSites,
} from "../apps/platform/src/lib/admin-auth";

const root = mkdtempSync(join(tmpdir(), "sf-auth-"));
beforeAll(() => {
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "temporary-test-only");
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, {recursive:true, force:true});
});

/** 在测试环境构造带会话的请求。 */
function buildAuthedRequest(token: string, url = "http://localhost:3111/api/admin/sites") {
  return new Request(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

describe("Admin Auth & Live Tenant Boundary Specification", () => {
  it("authenticates bootstrap admin and grants full access", () => {
    const login = authenticateAccount("admin", "temporary-test-only");
    expect(login.profile.role).toBe("admin");

    const req = buildAuthedRequest(login.access_token);
    const verified = requireAdminSession(req);
    expect(verified.username).toBe("admin");
    expect(requireSiteAccess(req, "demo-industrial").role).toBe("admin");
    expect(requireSiteAccess(req, "any-other-site").role).toBe("admin");
  });

  it("enforces strict tenant isolation and live site-assignment updates", () => {
    const uniqueUsername = `qa_tenant_${Date.now()}`;
    const created = createTenantSubAccount({
      username: uniqueUsername,
      display_name: "QA 租户测试员",
      password: "SafePassword#2026",
      assigned_sites: ["demo-industrial"],
    });

    try {
      const login = authenticateAccount(uniqueUsername, "SafePassword#2026");
      const req = buildAuthedRequest(login.access_token);

      expect(() => requireAdminSession(req)).toThrow(AdminHttpError);
      expect(requireSiteAccess(req, "demo-industrial").username).toBe(
        uniqueUsername
      );
      expect(() => requireSiteAccess(req, "unauthorized-site")).toThrow(
        AdminHttpError
      );

      updateTenantSubAccountSites(created.id, []);
      expect(() => requireSiteAccess(req, "demo-industrial")).toThrow(
        AdminHttpError
      );
    } finally {
      deleteTenantSubAccount(created.id);
    }
  });
});
