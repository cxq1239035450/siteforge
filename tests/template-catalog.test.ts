import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DesignTokensSchema } from "@siteforge/contracts";
import {
  CURATED_TEMPLATE_SITES,
  TEMPLATE_SITE_DIMENSIONS,
  getTemplateSiteCatalog,
} from "../apps/platform/src/lib/template-catalog";
import {
  authenticateAccount,
  createTenantSubAccount,
  deleteTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { GET as getTemplatesRoute } from "../apps/platform/src/app/api/admin/templates/route";

const root = mkdtempSync(join(tmpdir(), "sf-tpl-"));

beforeAll(() => {
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "TplAdmin@2026");
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("Template Sites Catalog & API Route", () => {
  it("provides 6 benchmark dimensions with exactly 3 unique top-ranked sites each", () => {
    expect(TEMPLATE_SITE_DIMENSIONS.length).toBe(6);
    expect(CURATED_TEMPLATE_SITES.length).toBe(18);

    const ids = new Set<string>();
    const urls = new Set<string>();

    for (const dimension of TEMPLATE_SITE_DIMENSIONS) {
      const items = CURATED_TEMPLATE_SITES.filter(
        (site) => site.dimension === dimension.key
      );
      expect(items.map((item) => item.rank).sort()).toEqual([1, 2, 3]);

      for (const site of items) {
        expect(ids.has(site.id)).toBe(false);
        expect(urls.has(site.url)).toBe(false);
        ids.add(site.id);
        urls.add(site.url);
        expect(site.url.startsWith("https://")).toBe(true);
        expect(() => DesignTokensSchema.parse(site.design_tokens)).not.toThrow();
        expect(site.highlights.length).toBeGreaterThanOrEqual(3);
        expect(site.reusable_patterns.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("filters template sites by dimension and keyword", () => {
    const seoOnly = getTemplateSiteCatalog({ dimension: "seo-leaders" });
    expect(seoOnly.sites.length).toBe(3);
    expect(seoOnly.sites.every((site) => site.dimension === "seo-leaders")).toBe(
      true
    );

    const byKeyword = getTemplateSiteCatalog({ keyword: "keyence" });
    expect(byKeyword.sites.map((site) => site.id)).toEqual(["industrial-keyence"]);
  });

  it("enforces session auth on GET /api/admin/templates for admin and tenant roles", async () => {
    const unauthRes = await getTemplatesRoute(
      new Request("http://localhost:3111/api/admin/templates") as never
    );
    expect(unauthRes.status).toBe(401);

    const adminLogin = authenticateAccount("admin", "TplAdmin@2026");
    const adminRes = await getTemplatesRoute(
      new Request(
        "http://localhost:3111/api/admin/templates?dimension=design-leaders",
        { headers: { Authorization: `Bearer ${adminLogin.access_token}` } }
      ) as never
    );
    expect(adminRes.status).toBe(200);
    const adminPayload = (await adminRes.json()) as {
      code: number;
      data: { total_sites: number; sites: Array<{ dimension: string }> };
    };
    expect(adminPayload.code).toBe(0);
    expect(adminPayload.data.total_sites).toBe(18);
    expect(adminPayload.data.sites).toHaveLength(3);

    const tenant = createTenantSubAccount({
      username: `tpl_tenant_${Date.now()}`,
      display_name: "模板浏览租户",
      password: "TenantPass#2026",
      assigned_sites: [],
    });
    try {
      const tenantLogin = authenticateAccount(tenant.username, "TenantPass#2026");
      const tenantRes = await getTemplatesRoute(
        new Request("http://localhost:3111/api/admin/templates", {
          headers: { Authorization: `Bearer ${tenantLogin.access_token}` },
        }) as never
      );
      expect(tenantRes.status).toBe(200);
      const tenantPayload = (await tenantRes.json()) as {
        code: number;
        data: { sites: unknown[] };
      };
      expect(tenantPayload.code).toBe(0);
      expect(tenantPayload.data.sites).toHaveLength(18);
    } finally {
      deleteTenantSubAccount(tenant.id);
    }
  });
});
