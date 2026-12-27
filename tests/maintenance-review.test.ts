import { existsSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { EnterpriseDossierSchema, type FaqDraftProposalItem } from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { MaintainerEngine } from "@siteforge/maintainer";
import * as auth from "../apps/platform/src/lib/admin-auth";
import * as service from "../apps/platform/src/lib/admin-service";
import { GET, POST, PUT } from "../apps/platform/src/app/api/admin/sites/[slug]/maintain/route";

/** 将测试产出的草稿隔离在新建的临时目录里。 */
async function createFixture() {
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(
    readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8")
  ));
  const blueprint = await new IngestorEngine().buildTemplateBlueprint({});
  const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  const tenantWorkspaceDir = mkdtempSync(join(tmpdir(), "sf-maintenance-"));
  const draftsDir = join(tenantWorkspaceDir, "drafts");
  const path = join(draftsDir, "flywheel-faq-proposals.json");
  onTestFinished(() => {
    rmSync(path, { force: true });
    if (existsSync(draftsDir)) rmdirSync(draftsDir);
    rmdirSync(tenantWorkspaceDir);
  });
  return {
    product: dossier.products[0],
    path,
    read: (): Omit<FaqDraftProposalItem, "id">[] =>
      JSON.parse(readFileSync(path, "utf8")).proposals,
    sweep: () => new MaintainerEngine().runAutonomousSweep({ site, dossier, tenantWorkspaceDir }),
  };
}

describe("巡检草稿及审批历史", () => {
  it("重复巡检不叠加草稿，参数来源去重，已审问答不会重回待审", async () => {
    const { product, path, read, sweep } = await createFixture();
    product.faqs = product.faqs.slice(0, 1);
    product.specs[1].verifiedSource = product.specs[0].verifiedSource;
    expect(sweep().draftedFaqCount).toBe(1);
    sweep();
    const drafts = read();
    expect(drafts).toHaveLength(1);
    const [entry] = drafts;
    expect(entry.groundedSourceRefs).toEqual([...new Set(product.specs.map((s) => s.verifiedSource))]);
    expect(entry.proposedFaq.answer.en).toContain(product.specs[0].value);
    expect(entry.proposedFaq.answer.en).not.toContain("ISO 9001");
    entry.status = "approved";
    product.faqs.push(entry.proposedFaq);
    writeFileSync(path, JSON.stringify({ proposals: drafts }));
    expect(sweep().draftedFaqCount).toBe(0);
    expect(read()).toEqual(drafts);
  });

  it("参数不足时清除过期待审项，同时保留历史审批", async () => {
    const { product, path, read, sweep } = await createFixture();
    product.faqs = [];
    sweep();
    const pending = read()[0];
    const approved = { ...pending, productSlug: "another-model", status: "approved" };
    writeFileSync(path, JSON.stringify({ proposals: [pending, approved] }));
    product.specs = [];
    expect(sweep().draftedFaqCount).toBe(0);
    expect(read()).toEqual([approved]);
  });

  it("已有同名问答时无需审批历史文件也不会重复起草", async () => {
    const { product, read, sweep } = await createFixture();
    product.faqs = [];
    sweep();
    product.faqs.push(read()[0].proposedFaq);
    expect(sweep().draftedFaqCount).toBe(0);
    expect(read()).toEqual([]);
  });
});

describe("维护工作台的读写边界", () => {
  const slug = "fixture";
  const context = { params: Promise.resolve({ slug }) };
  const path = `http://localhost/api/admin/sites/${slug}/maintain`;
  const profile = { id: 1, username: "ops", display_name: "Ops", role: "tenant" as const, assigned_sites: [slug] };
  afterEach(() => { vi.restoreAllMocks(); });

  it("读取、执行和审批都先校验站点权限", async () => {
    for (const handler of [GET, POST, PUT]) {
      const result = await handler(new Request(path) as Parameters<typeof GET>[0], context);
      expect(result.status).toBe(401);
    }
  });

  it("打开页面只读取已有快照，缺少记录时不隐式触发写入", async () => {
    const access = vi.spyOn(auth, "requireSiteAccess").mockReturnValue(profile);
    vi.spyOn(service, "getMaintenanceSnapshot").mockResolvedValue(null);
    const sweep = vi.spyOn(service, "executeSiteMaintenance").mockRejectedValue(new Error("意外触发巡检"));
    const request = new Request(path) as Parameters<typeof GET>[0];
    const result = await GET(request, context);
    expect(access).toHaveBeenCalledWith(request, slug);
    expect(await result.json()).toMatchObject({ code: 0, data: null });
    expect(sweep).not.toHaveBeenCalled();
  });

  it("拒绝旧版按数组下标审批，只将站点和草稿标识交给审批服务", async () => {
    vi.spyOn(auth, "requireSiteAccess").mockReturnValue(profile);
    const approve = vi.spyOn(service, "approveFaqProposal")
      .mockRejectedValue(new auth.AdminHttpError(409, "草稿已过期"));
    const stale = new Request(path, {
      method: "PUT", body: JSON.stringify({ proposal_index: 0 }),
    }) as Parameters<typeof PUT>[0];
    expect((await PUT(stale, context)).status).toBe(400);
    expect(approve).not.toHaveBeenCalled();
    const current = new Request(path, {
      method: "PUT", body: JSON.stringify({ draft_id: "draft-a" }),
    }) as Parameters<typeof PUT>[0];
    expect((await PUT(current, context)).status).toBe(409);
    expect(approve).toHaveBeenCalledWith(slug, "draft-a");
  });
});
