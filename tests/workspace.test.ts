import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateSiteFromDossierInputSchema, WorkspaceSnapshotSchema } from "@siteforge/contracts";
import { GET } from "../apps/platform/src/app/api/admin/sites/[slug]/workspace/route";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import {
  createAndProvisionSite, loadTenantDossier, executeSiteMaintenance, getMaintenanceSnapshot, approveFaqProposal,
} from "../apps/platform/src/lib/admin-service";

let root: string;
const slug = "demo-industrial";
const input = CreateSiteFromDossierInputSchema.parse({
  slug, brand_en: "Demo", brand_zh: "测试企业", legal_name: "Demo Inc", domain: "https://test.example",
  locales: ["en", "zh"], default_locale: "en", contact_email: "demo@example.org", contact_phone: "10000",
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

describe("工作台跨模块流程", () => {
  it("拒绝重复域名，不编造认证，保留规格原文", async () => {
    expect(loadTenantDossier(slug).trustSignals.certifications).toEqual([]);
    expect(readFileSync(join(root,"workspaces",slug,"dossier","raw","admin-dossier-intake.md"),"utf8")).toBe(input.initial_specs_markdown);
    await expect(createAndProvisionSite({...input,slug:"another"})).rejects.toThrow("域名已分配");
    expect(JSON.parse(readFileSync(join(root,"apps/platform/data/registry.json"),"utf8")).hostnameMap["test.example"]).toBe(slug);
  });

  it("工作台按用户授权返回脱敏可复核的只读快照", async () => {
    const ctx = {params: Promise.resolve({slug})};
    const url = "http://localhost/api/admin/sites/demo-industrial/workspace";
    expect((await GET(new Request(url), ctx)).status).toBe(401);
    const user = authenticateAccount("demo_operator", "test-local-tenant");
    const admin = authenticateAccount("admin", "test-local-admin");
    const req = (token:string) => new Request(url,{headers:{authorization:"Bearer "+token}});
    expect((await GET(req(user.access_token), {params:Promise.resolve({slug:"other"})})).status).toBe(403);
    const first = await (await GET(req(user.access_token),ctx)).json();
    const second = await (await GET(req(admin.access_token),ctx)).json();
    expect(WorkspaceSnapshotSchema.parse(first.data).revision).toBe(second.data.revision);
    expect(JSON.stringify(first)).not.toContain(input.contact_email);
    expect(await getMaintenanceSnapshot(slug)).toBeNull();
  });

  it("资料变更后旧草稿不可审批，复查后审批不会重复待审", async () => {
    const old = await executeSiteMaintenance(slug);
    const dossier = loadTenantDossier(slug);
    dossier.products[0].specs[0].value = "15";
    writeFileSync(join(root,"workspaces",slug,"dossier","dossier.json"),JSON.stringify(dossier));
    expect((await getMaintenanceSnapshot(slug))?.snapshot_stale).toBe(true);
    await expect(approveFaqProposal(slug,old.proposals[0].id)).rejects.toThrow("重新巡检");
    const current = await executeSiteMaintenance(slug);
    const done = await approveFaqProposal(slug, current.proposals[0].id);
    expect(done.drafted_faq_count).toBe(0);
    expect(done.proposals[0].status).toBe("approved");
    expect((await getMaintenanceSnapshot(slug))?.snapshot_stale).toBe(false);
  });
});
