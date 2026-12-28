import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths } from "@siteforge/generator";
import {
  authenticateAccount,
  createTenantSubAccount,
  listTenantAccounts,
} from "../apps/platform/src/lib/admin-auth";
import { DELETE } from "../apps/platform/src/app/api/admin/sites/[slug]/route";

let root: string;
const slug = "demo-industrial";

function makeDeleteRequest(targetSlug: string, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(`https://hub.example/api/admin/sites/${encodeURIComponent(targetSlug)}`, {
    method: "DELETE",
    headers,
  }) as NextRequest;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-delete-site-"));
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");

  const paths = resolveTenantWorkspacePaths(root, slug);
  cpSync(resolve("tests/fixtures/workspaces", slug), paths.workspaceDir, { recursive: true });

  const site = JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf8"));
  new SiteGeneratorEngine().registerSiteInFleetRegistry(
    site,
    join(root, "apps", "platform", "data")
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("DELETE /api/admin/sites/[slug]", () => {
  it("未登录或租户子账号均无法删除站点", async () => {
    const unauth = await DELETE(makeDeleteRequest(slug), {
      params: Promise.resolve({ slug }),
    });
    expect(unauth.status).toBe(401);

    const tenant = authenticateAccount("demo_operator", "Tenant@2026");
    const forbidden = await DELETE(makeDeleteRequest(slug, tenant.access_token), {
      params: Promise.resolve({ slug }),
    });
    expect(forbidden.status).toBe(403);
    expect(existsSync(resolveTenantWorkspacePaths(root, slug).workspaceDir)).toBe(true);
  });

  it("管理员删除站点时会同步清理工作区、域名注册、账号授权、导出目录和旧询盘文件", async () => {
    const admin = authenticateAccount("admin", "SiteForge@2026");
    createTenantSubAccount(
      {
        username: "site_ops_temp",
        display_name: "站点临时运营",
        password: "Password@2026",
        assigned_sites: [slug],
      },
      { validateSites: true }
    );

    const legacyInquiry = join(root, "apps", "platform", "data", "inquiries", `${slug}.jsonl`);
    mkdirSync(join(root, "apps", "platform", "data", "inquiries"), { recursive: true });
    writeFileSync(legacyInquiry, '{"id":"inq-1"}\n', "utf8");

    const exportDir = join(root, "output-sites", slug, "run-1");
    mkdirSync(exportDir, { recursive: true });
    writeFileSync(join(exportDir, "README.md"), "exported", "utf8");

    const res = await DELETE(makeDeleteRequest(slug, admin.access_token), {
      params: Promise.resolve({ slug }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      code: number;
      data: { slug: string; deleted: boolean; removed_from_accounts: number; removed_exports: boolean };
    };
    expect(body.code).toBe(0);
    expect(body.data).toEqual({
      slug,
      deleted: true,
      removed_from_accounts: 2,
      removed_exports: true,
    });

    expect(existsSync(resolveTenantWorkspacePaths(root, slug).workspaceDir)).toBe(false);
    expect(existsSync(legacyInquiry)).toBe(false);
    expect(existsSync(join(root, "output-sites", slug))).toBe(false);

    const registry = JSON.parse(
      readFileSync(join(root, "apps", "platform", "data", "registry.json"), "utf8")
    ) as { tenants: Record<string, unknown>; hostnameMap: Record<string, string> };
    expect(registry.tenants[slug]).toBeUndefined();
    expect(Object.values(registry.hostnameMap)).not.toContain(slug);

    const accounts = listTenantAccounts();
    for (const acc of accounts) {
      expect(acc.assigned_sites).not.toContain(slug);
    }
  });

  it("非法站点标识、不存在站点与正在执行任务的站点会被安全拦截", async () => {
    const admin = authenticateAccount("admin", "SiteForge@2026");

    const invalidRes = await DELETE(makeDeleteRequest("../outside", admin.access_token), {
      params: Promise.resolve({ slug: "../outside" }),
    });
    expect(invalidRes.status).toBe(400);

    const missingRes = await DELETE(makeDeleteRequest("nonexistent-site", admin.access_token), {
      params: Promise.resolve({ slug: "nonexistent-site" }),
    });
    expect(missingRes.status).toBe(404);

    const paths = resolveTenantWorkspacePaths(root, slug);
    mkdirSync(paths.artifactsDir, { recursive: true });
    writeFileSync(
      join(paths.artifactsDir, ".site-job.lock"),
      JSON.stringify({
        kind: "build",
        actor: "admin",
        token: "active-lock",
        pid: process.pid,
        since: new Date().toISOString(),
      }),
      "utf8"
    );
    const lockedRes = await DELETE(makeDeleteRequest(slug, admin.access_token), {
      params: Promise.resolve({ slug }),
    });
    expect(lockedRes.status).toBe(409);
    expect(existsSync(paths.workspaceDir)).toBe(true);
  });
});
