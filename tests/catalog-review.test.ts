/** 复核测试使用独立源档案，不在已有租户或候选上签署。 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CompiledTenantSiteSchema, EnterpriseDossierSchema, type BuildFinding, type CatalogReviewWorkspace } from "@siteforge/contracts";
import { checkDelivery, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { GET, POST, PUT } from "../apps/platform/src/app/api/admin/sites/[slug]/catalog-review/route";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import { writeJson, sourceRevision } from "../apps/platform/src/lib/build-files";
import { assessWorkspaceReadiness } from "../apps/platform/src/lib/build-readiness";
import { catalogWorkspace, catalogOutdated } from "../apps/platform/src/lib/catalog-review";
import { deployment } from "../apps/platform/src/lib/release-store";

const slug = "demo-industrial";
const ctx = { params: Promise.resolve({ slug }) };
let root: string, admin: string, tenant: string;
const paths = () => resolveTenantWorkspacePaths(root, slug);
const read = () => catalogWorkspace(slug);
const source = () => join(paths().rawDir, "materials", "采购手册.md");
const review = () => join(paths().dossierDir, "catalog-review.json");
const raw = () => JSON.parse(readFileSync(paths().dossierFile, "utf8"));
const sign = (data: CatalogReviewWorkspace) => ({ action: "sign", revision: data.revision, contact_checked: true, partners_checked: true });
const verify = (data: CatalogReviewWorkspace) => ({
  action: "verify", revision: data.revision, product: data.rows[0].product.slug, document: data.documents[0].id,
  location: "p3@AP-400", identity: "AP-400", facts_checked: true, images_checked: true,
});

/** 使用实际后台角色与接口校验。 */
function request(token: string, body?: object, query = "") {
  return new Request("http://localhost:3111/api/admin/sites/" + slug + "/catalog-review" + query, {
    method: body ? "POST" : "GET", headers: token ? { Authorization: "Bearer " + token } : {},
    body: body && JSON.stringify(body),
  }) as NextRequest;
}
const submit = (body: object, token = admin) => POST(request(token, body), ctx);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-catalog-unit-"));
  vi.stubEnv("SITEFORGE_ROOT", root);
  const pass = randomUUID();
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", pass);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", pass);
  admin = authenticateAccount("admin", pass).access_token;
  tenant = authenticateAccount("demo_operator", pass).access_token;
  const s = paths();
  cpSync(resolve("tests/fixtures/workspaces", slug), s.workspaceDir, { recursive: true });
  mkdirSync(join(s.rawDir, "materials"), { recursive: true });
  writeFileSync(source(), "原件中 AP-400 的规格与照片");
  writeJson(join(s.rawDir, "materials/.upload-manifest.json"), { internal: true });
  writeJson(join(s.rawDir, "materials/catalog-review.json"), { generated: true });
  const data = raw();
  data.proprietary = "preserve";
  const p = data.products[0];
  p.futureProperty = 7;
  delete p.verifiedSource;
  delete p.reviewNote;
  p.mediaAssets[0] = { ...p.mediaAssets[0], path: "/media/machine.png", verifiedSource: "采购手册.md#图1" };
  const image = Buffer.alloc(8096);
  image.set([137, 80, 78, 71]);
  image.writeUInt32BE(800, 16);
  image.writeUInt32BE(620, 20);
  for (const dir of [s.rawMediaDir, s.sitePublicMediaDir]) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "machine.png"), image);
  }
  writeJson(s.dossierFile, data);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it("管理员只能按当前原件标识读取，未授权和租户均不可读写", async () => {
  const data = read();
  expect(data.documents.map(doc => doc.name)).toEqual(["采购手册.md"]);
  for (const id of [data.documents[0].id, data.rows[0].images[0].file!.id]) {
    const file = (token: string) => GET(request(token, undefined, "?file=" + id), ctx);
    expect((await file("")).status).toBe(401);
    expect((await file(tenant)).status).toBe(403);
    const allowed = await file(admin);
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("cache-control")).toContain("no-store");
    expect(allowed.headers.get("content-disposition")).toContain("attachment");
  }
  expect((await GET(request(tenant), ctx)).status).toBe(403);
  expect((await GET(request(admin, undefined, "?file=..%2Fa"), ctx)).status).toBe(400);
  expect((await GET(request(admin, undefined, "?file=" + "0".repeat(64)), ctx)).status).toBe(404);
  expect((await submit(verify(data), tenant)).status).toBe(403);
  expect((await submit(verify(data), "")).status).toBe(401);
  expect((await submit({ ...verify(data), actor: "someone" })).status).toBe(400);
  expect((await submit({ ...verify(data), facts_checked: false })).status).toBe(400);
  expect((await submit({ ...verify(data), identity: "AP-401" })).status).toBe(409);
  expect((await submit({ ...verify(data), document: data.rows[0].images[0].file!.id })).status).toBe(409);
  expect((await submit(sign(data))).status).toBe(409);
  expect(existsSync(review())).toBe(false);
});

it("只允许管理员追加真实格式的原件，同名不覆盖，资料变化后旧确认失效", async () => {
  /** 浏览器通过 multipart 上传，模拟应用服务器接收的最终长度。 */
  async function upload(name: string, revision: string, token = admin, length?: number) {
    const body = new FormData();
    body.append("file", new File(["AP-400 追加文档"], name));
    body.append("revision", revision);
    const req = new Request("http://localhost:3111/api/admin/sites/" + slug + "/catalog-review", {
      method: "PUT", headers: { Authorization: "Bearer " + token }, body,
    });
    req.headers.set("content-length", String(length ?? (await req.clone().arrayBuffer()).byteLength));
    return PUT(req as NextRequest, ctx);
  }
  expect((await submit(verify(read()))).status).toBe(200);
  const prior = read();
  expect((await upload("附件.txt", prior.revision, tenant)).status).toBe(403);
  expect((await upload("附件.txt", prior.revision, admin, 16 * 1024 * 1024)).status).toBe(413);
  expect((await upload("附件.pdf", prior.revision)).status).toBe(400);
  expect((await upload("附件.xyz", prior.revision)).status).toBe(400);
  expect((await upload("采购手册.md", prior.revision)).status).toBe(409);
  expect(readFileSync(source(), "utf8")).toContain("原件中 AP-400");
  expect((await upload("附件.txt", prior.revision)).status).toBe(200);
  expect(read().documents).toHaveLength(2);
  expect(read().rows[0].confirmed).toBeUndefined();
  expect((await submit(sign(prior))).status).toBe(409);
  expect((await submit(verify(read()))).status).toBe(200);
  expect((await submit(sign(read()))).status).toBe(200);
  expect((await upload("验收.txt", read().revision)).status).toBe(409);
});

it("复核进度可以续接和撤回，整份签署只更新原件位置，交付检查仍独立核验正式候选", async () => {
  const s = paths();
  const initial = sourceRevision(s);
  const old = read();
  expect((await submit(verify(old))).status).toBe(200);
  expect((await submit(verify(old))).status).toBe(409);
  const pending = read();
  expect(pending.rows[0].confirmed?.actor).toBe("admin");
  expect((await submit({ action: "withdraw", revision: pending.revision, product: pending.rows[0].product.slug })).status).toBe(200);
  expect(read().rows[0].confirmed).toBeUndefined();
  expect(sourceRevision(s)).toBe(initial);
  expect((await submit(verify(read()))).status).toBe(200);
  const next = read();
  expect((await submit({ ...sign(next), contact_checked: false })).status).toBe(400);
  expect((await submit(sign(next))).status).toBe(200);
  expect(read()).toMatchObject({ status: "signed", signed_by: "admin" });
  expect((await submit(sign(next))).status).toBe(409);
  expect(raw().proprietary).toBe("preserve");
  expect(raw().products[0]).toMatchObject({ futureProperty: 7, verifiedSource: "采购手册.md#p3@AP-400" });
  expect(sourceRevision(s)).not.toBe(initial);
  expect(catalogOutdated(slug)).toBe(false);
  expect(deployment(s)?.active).toBeFalsy();
  expect(JSON.parse(readFileSync(review(), "utf8")).confirmations[0].actor).toBe("admin");
  const findings: BuildFinding[] = [];
  const site = CompiledTenantSiteSchema.parse(JSON.parse(readFileSync(s.siteCompiledJsonFile, "utf8")));
  checkDelivery(EnterpriseDossierSchema.parse(raw()), site, s, findings);
  expect(findings.filter(f => ["facts", "media-source"].includes(f.code))).toEqual([]);
  expect(findings.some(f => f.code === "browser-check")).toBe(true);
  const history = join(s.artifactsDir, "catalog-review/history");
  expect(readdirSync(history)).toHaveLength(1);
  expect(JSON.parse(readFileSync(join(history, readdirSync(history)[0], "dossier.json"), "utf8")).products[0].verifiedSource).toBeUndefined();
  const reopen = { action: "reopen", revision: read().revision };
  expect((await submit(reopen, tenant)).status).toBe(403);
  expect((await submit(reopen)).status).toBe(200);
  expect(read().status).toBe("unsigned");
  expect(read().rows[0].confirmed).toBeUndefined();
  expect(existsSync(review())).toBe(false);
  expect(readdirSync(history)).toHaveLength(2);
});

it("原件、图片、档案与复核文件发生变化后，旧进度、下载和审批均不能继续使用", async () => {
  const first = read();
  expect((await submit(verify(first))).status).toBe(200);
  const previous = read();
  writeFileSync(source(), "新版本 AP-400");
  expect((await GET(request(admin, undefined, "?file=" + first.documents[0].id), ctx)).status).toBe(409);
  expect((await submit(sign(previous))).status).toBe(409);
  expect(read().rows[0].confirmed).toBeUndefined();
  for (const path of [paths().dossierFile, join(paths().rawMediaDir, "machine.png"), source(), review()]) {
    expect((await submit(verify(read()))).status).toBe(200);
    expect((await submit(sign(read()))).status).toBe(200);
    expect(read().status).toBe("signed");
    if (path === paths().dossierFile) writeJson(path, { ...raw(), legalName: "Updated company" });
    else if (path === review()) writeJson(path, { ...JSON.parse(readFileSync(path, "utf8")), signed_by: "other" });
    else writeFileSync(path, Buffer.concat([readFileSync(path), Buffer.from("a")]));
    expect(catalogOutdated(slug)).toBe(true);
    expect(read().rows[0].confirmed).toBeUndefined();
    expect(assessWorkspaceReadiness(slug).gaps.some(g => g.item.includes("重新逐款核对"))).toBe(true);
  }
});

it("原件不足、文件链接、重复产品或仍待核验的商品保持阻断", async () => {
  const data = raw();
  data.products[0].reviewNote = "待核实";
  data.products.push(data.products[0]);
  writeJson(paths().dossierFile, data);
  expect(read().blockers.join(" ")).toContain("重复");
  expect(read().rows[0].blockers.join(" ")).toContain("待核实");
  expect((await submit(verify(read()))).status).toBe(409);
  rmSync(source());
  expect(read().blockers.join(" ")).toContain("缺少企业原件");
  const attachments = join(paths().rawDir, "materials");
  const moved = join(root, "unrelated");
  mkdirSync(moved);
  rmSync(attachments, { recursive: true });
  symlinkSync(moved, attachments, process.platform === "win32" ? "junction" : "dir");
  expect((await GET(request(admin), ctx)).status).toBe(409);
});
