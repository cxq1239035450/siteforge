/** 隔离工作区内验证候选、会话、回退和导出，测试证据不进入业务站点。 */
import { randomUUID, createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { EnterpriseDossierSchema, type SiteBuildRun, type BuildInspection } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { GET, POST } from "../apps/platform/src/app/api/admin/sites/[slug]/build-versions/route";
import { authenticateAccount, revokeSessionFromRequest } from "../apps/platform/src/lib/admin-auth";
import { buildFiles, writeJson } from "../apps/platform/src/lib/build-files";
import { previewPaths, previewSite } from "../apps/platform/src/lib/build-preview";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { buildVersions, exportApprovedSite, verifyCandidate } from "../apps/platform/src/lib/build-versions";
import { deployment, liveDirectory } from "../apps/platform/src/lib/release-store";
import { loadCompiledTenantSite, loadPublishedSite } from "../apps/platform/src/lib/tenant-store";
import { serveStorefrontMedia } from "../apps/platform/src/lib/storefront-media";
import { handleInquiry } from "../apps/platform/src/lib/handle-inquiry";

const slug = "demo-industrial";
const digest = (content: Buffer) => createHash("sha256").update(content).digest("hex");
let root: string;
let admin: string;
let tenant: string;
const paths = () => resolveTenantWorkspacePaths(root, slug);
const files = (id: string) => buildFiles(root, slug, id);
const context = (s = slug) => ({ params: Promise.resolve({ slug: s }) });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-versions-"));
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("AGENT_PROVIDER", "");
  vi.stubEnv("MASTRA_API_URL", "");
  const password = randomUUID();
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", password);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", password);
  admin = authenticateAccount("admin", password).access_token;
  tenant = authenticateAccount("demo_operator", password).access_token;
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** 单元测试用同一套样本原件、图像及对照数据，实际建站仍须人工提供复核稿。 */
async function build(options: { parent?: string; from?: "critic-qa-agent"; id?: string } = {}, brand = "Line Tools") {
  const s = paths();
  const image = Buffer.alloc(8192);
  image.set([137, 80, 78, 71]);
  image.writeUInt32BE(640, 16);
  image.writeUInt32BE(400, 20);
  const document = Buffer.from("Press P4, stainless housing, 240 mm bed, 400W, tooling according to route sheet.");
  const verifiedSource = "drawings.txt#P4";
  const photo = { verifiedSource, path: "/media/press.png", width: 640, height: 400,
    isHero: true, alt: { en: "Press table and tool mounting points" } };
  const product = {
    slug: "press-p4", sku: "P-4", names: { en: "Benchtop assembly press" }, categorySlug: "presses",
    summaries: { en: "A 240 mm bed and stainless housing support fixture changes at a compact workstation." },
    attributes: [], applications: ["Assembly"], mediaAssets: [photo], verifiedSource,
    specs: [{ key: "width", label: { en: "Bed width" }, value: "240", unit: "mm", verifiedSource },
      { key: "power", label: { en: "Rated power" }, value: "400", unit: "W", verifiedSource }],
    faqs: [
      { question: { en: "What is the bed width?" }, answer: { en: "The bed is 240 mm wide, measured across the mounting surface." }, verifiedSource },
      { question: { en: "How is the housing protected?" }, answer: { en: "The stainless housing surrounds the drive and is separate from the working bed." }, verifiedSource },
    ],
  };
  const dossier = EnterpriseDossierSchema.parse({
    tenantId: slug, brandName: { en: brand }, legalName: "Example Tools Ltd", locales: ["en"], defaultLocale: "en",
    domain: "https://press.example", industry: "industrial", heroMedia: photo,
    contact: { email: "inquiry@example.org", phone: "12345678", addresses: [] },
    valueProposition: { headline: { en: "Assembly presses for small work cells" },
      subheadline: { en: "Check the bed dimensions and rated power before requesting tooling for a press." } },
    trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
    processSteps: ["Review tooling requirements", "Confirm mounting points", "Check the finished sample"].map(title =>
      ({ title: { en: title }, description: { en: title + " using the route sheet." }, verifiedSource })),
    categories: [{ slug: "presses", names: { en: "Presses" }, descriptions: { en: "Explore powered benchtop presses." } }],
    products: [product],
  });
  const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
  Object.assign(blueprint.designTokens, { primaryColor: "#102030", accentColor: "#172554", textColor: "#111827", surfaceColor: "#FFFFFF" });
  if (!existsSync(s.dossierFile)) {
    mkdirSync(join(s.rawDir, "materials"), { recursive: true });
    mkdirSync(s.rawMediaDir, { recursive: true });
    writeFileSync(join(s.rawMediaDir, "press.png"), image);
    writeFileSync(join(s.rawDir, "materials/drawings.txt"), document);
    writeJson(join(s.dossierDir, "catalog-review.json"), {
      documents: { "drawings.txt": digest(document) }, contact: dossier.contact, partnerBrands: [],
      products: [{ ...product, source: verifiedSource, category: "presses", review: "",
        images: [{ path: photo.path, source: verifiedSource, sha256: digest(image) }] }],
    });
    writeJson(s.dossierFile, dossier);
    writeJson(s.blueprintFile, blueprint);
  } else if (brand !== "Line Tools") writeJson(s.dossierFile, dossier);
  return (await runSiteBuild({ workspaceRoot: root, slug, mode: "rebuild", source: "admin",
    dossier, collectReference: async () => ({ blueprint, summary: "本地测试蓝图" }), control: { actor: "admin", ...options } })).run;
}

/** 专用于测试验收契约的模拟测量，按候选真实编译文件生成指纹。 */
function browserFixture(run: SiteBuildRun) {
  const { candidate: c } = files(run.run_id);
  const content = readFileSync(c.siteCompiledJsonFile);
  const count = JSON.parse(content.toString()).pages.length;
  const proof = { run_id: run.run_id, tenantId: slug, siteHash: digest(content), passed: true,
    ssr: { expected: count, checked: count, products: 1, anchors: count * 3, forms: count, images: 1, anonymous_checks: 2, passed: true, errors: [] },
    runs: [[375,812],[1440,900]].map(([width, height]) => ({ width, height, locale: "en", passed: true,
      inquiry: { prefilled: true, submitted: true }, pages: ["home", "category", "detail", "contact"].map(kind =>
        ({ kind, headerHeight: 65, overflow: 0, clippedCards: [], clippedFacts: [], brokenImages: [],
          cropped: [], wrappedCodes: [], placeholder: false })) })) };
  const file = join(c.artifactsDir, "storefront.json");
  writeJson(file, proof);
  return { file, proof };
}

/** 用带或不带会话的 Next 请求检查服务端权限。 */
function request(token: string, body?: unknown, query = "") {
  return new Request("http://localhost/api/admin/sites/" + slug + "/build-versions" + query, {
    headers: token ? { authorization: "Bearer " + token } : {}, method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  }) as NextRequest;
}

describe("建站候选与发布", () => {
  it("新版本默认私有，预览凭证随注销失效，试填不写询盘，管理操作拒绝租户和跨站请求", async () => {
    const run = await build();
    expect(loadPublishedSite(slug)).toBeNull();
    expect(liveDirectory(root, slug)).toBeNull();
    expect((await GET(request(""), context())).status).toBe(401);
    expect((await GET(request(tenant), context("other"))).status).toBe(403);
    const detail = (await (await GET(request(tenant, undefined, "?run=" + run.run_id), context())).json()).data as BuildInspection;
    expect(detail.run?.actor).toBeUndefined();
    expect(detail.run?.engines).toBeUndefined();
    expect(detail.steps).toHaveLength(6);
    for (const action of ["publish", "rollback", "verify"]) {
      expect((await POST(request(tenant, { action, run_id: run.run_id }), context())).status).toBe(403);
    }
    expect((await POST(request(admin, { action: "publish", run_id: run.run_id, force: true }), context())).status).toBe(400);
    expect((await POST(request(admin, { action: "publish", run_id: run.run_id }), context())).status).toBe(409);
    expect(() => exportApprovedSite(slug)).toThrow("交付被阻止");
    const response = await POST(request(tenant, { action: "preview", run_id: run.run_id }), context());
    const cookie = response.headers.get("set-cookie")!;
    expect(response.status).toBe(200);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).not.toContain(tenant);
    const token = cookie.split(";")[0].split("=")[1];
    expect(previewPaths(slug, randomUUID(), token)).toBeNull();
    expect(previewPaths("other", run.run_id, token)).toBeNull();
    const site = previewSite(slug, run.run_id, token)!;
    expect(site.tenantId).toBe(slug);
    const req = request("", { tenantId: slug, email: "qa@example.invalid", fullName: "QA", requirements: "A sample request." });
    expect((await handleInquiry(req.clone() as NextRequest)).status).toBe(400);
    expect(await (await handleInquiry(req, site)).json()).toMatchObject({ preview: true });
    expect(existsSync(paths().inquiriesFile)).toBe(false);
    revokeSessionFromRequest(request(tenant));
    expect(previewPaths(slug, run.run_id, token)).toBeNull();
  });

  it("模型变更、阶段链断裂或历史媒体被替换时，拒绝复用前缀", async () => {
    const { run_id: id } = await build();
    const candidate = files(id);
    const retry = () => build({ parent: id, from: "critic-qa-agent" });
    const model = process.env.AGY_CLI_MODEL;
    vi.stubEnv("AGY_CLI_MODEL", randomUUID());
    await expect(retry()).rejects.toThrow("检查点校验失败");
    vi.stubEnv("AGY_CLI_MODEL", model);
    const step = JSON.parse(readFileSync(candidate.checkpoint(2), "utf8"));
    writeJson(candidate.checkpoint(2), { ...step, previous: randomUUID() });
    await expect(retry()).rejects.toThrow("检查点校验失败");
    writeJson(candidate.checkpoint(2), step);
    writeFileSync(join(candidate.candidate.rawMediaDir, "press.png"), "changed");
    await expect(retry()).rejects.toThrow("历史候选已变化");
  });

  it("历史旧流程封存的六步候选仍可复核，但不能作为续跑父版本", async () => {
    const run = await build();
    const { result } = files(run.run_id);
    const legacyRoles = [
      "fact-dossier-agent",
      "reference-style-agent",
      "media-curator-agent",
      "ia-cro-planner-agent",
      "ui-forge-agent",
      "critic-qa-agent",
    ] as const;
    const legacySteps = run.steps.map((step, i) => ({
      ...step,
      role: legacyRoles[i] ?? step.role,
    }));
    writeJson(result, { ...run, steps: legacySteps });
    browserFixture(run);
    expect(() => verifyCandidate(slug, run.run_id)).not.toThrow();
    await expect(build({ parent: run.run_id, from: "critic-qa-agent" })).rejects.toThrow("旧建站流程");
  });

  it("伪造通过、文件改动、损坏检查点和资料变化均不能跳过真实检查", async () => {
    const run = await build();
    const id = run.run_id;
    const candidate = files(id);
    const { file, proof } = browserFixture(run);
    writeJson(file, { ...proof, run_id: randomUUID() });
    expect(verifyCandidate(slug, id).outcome).toBe("blocked");
    writeJson(file, { ...proof, ssr: { ...proof.ssr, checked: 1 } });
    expect(verifyCandidate(slug, id).outcome).toBe("blocked");
    writeJson(file, { ...proof, runs: proof.runs.map(r => ({ ...r,
      pages: r.pages.map(p => ({ ...p, cropped: ["press.png"] })) })) });
    expect(verifyCandidate(slug, id).outcome).toBe("blocked");
    writeJson(file, proof);
    const checkpoint = JSON.parse(readFileSync(candidate.checkpoint(4), "utf8"));
    checkpoint.payload.extra = "modified";
    writeJson(candidate.checkpoint(4), checkpoint);
    await expect(build({ parent: id, from: "critic-qa-agent" })).rejects.toThrow("检查点校验失败");
    writeFileSync(join(candidate.candidate.sitePublicMediaDir, "press.png"), "changed");
    expect(() => verifyCandidate(slug, id)).toThrow("候选文件已变化");
    writeFileSync(paths().dossierFile, "{}");
    expect(() => verifyCandidate(slug, id)).toThrow("资料已变化");
    expect((await buildVersions(slug, true)).history.find(h => h.run_id === id)?.stale).toBe(true);
    expect(liveDirectory(root, slug)).toBeNull();
  });

  it("审批只切到封存版本，支持上一版回退、文件校验与只读导出", async () => {
    const first = await build();
    browserFixture(first);
    const verified = verifyCandidate(slug, first.run_id);
    expect(verified.open_findings.map(f => f.message)).toEqual([]);
    expect(verified.outcome).toBe("deliverable");
    expect(loadPublishedSite(slug)).toBeNull();
    const decide = (action: string, id: string) => POST(request(admin, { action, run_id: id }), context());
    expect((await decide("publish", first.run_id)).status).toBe(200);
    const live = liveDirectory(root, slug)!;
    expect(loadPublishedSite(slug)?.brandName.en).toBe("Line Tools");
    for (const name of ["robots.txt", "sitemap.xml"]) expect(existsSync(join(live, "public", name))).toBe(true);
    expect((await serveStorefrontMedia(live, ["press.png"])).status).toBe(200);
    expect((await serveStorefrontMedia(live, ["..", "press.png"])).status).toBe(404);
    const exported = exportApprovedSite(slug);
    expect(readFileSync(join(exported.output_dir, "src/data/site.json"))).toEqual(readFileSync(join(live, "src/data/site.json")));
    writeFileSync(join(exported.output_dir, "README.md"), "custom");
    expect(() => exportApprovedSite(slug)).toThrow("已保留原文件");
    const second = await build({}, "Line Tools Next");
    expect(loadPublishedSite(slug)?.brandName.en).toBe("Line Tools");
    browserFixture(second);
    expect((await decide("publish", second.run_id)).status).toBe(200);
    expect((await decide("rollback", randomUUID())).status).toBe(409);
    expect(loadPublishedSite(slug)?.brandName.en).toBe("Line Tools Next");
    expect((await loadCompiledTenantSite(slug))?.generatedAt).toEqual(loadPublishedSite(slug)?.generatedAt);
    expect((await decide("rollback", first.run_id)).status).toBe(200);
    expect((await loadCompiledTenantSite(slug))?.brandName.en).toBe("Line Tools");
    expect(loadPublishedSite(slug)?.brandName.en).toBe("Line Tools");
    expect(deployment(paths())?.events.map(x => x.action)).toEqual(["snapshot", "publish", "publish", "rollback"]);
    const previous = join(paths().artifactsDir, "releases", second.run_id);
    writeFileSync(join(previous, "public/robots.txt"), "changed");
    expect((await decide("rollback", second.run_id)).status).toBe(409);
    expect(loadPublishedSite(slug)?.brandName.en).toBe("Line Tools");
    expect(JSON.parse(readFileSync(files(first.run_id).result, "utf8")).outcome).toBe("blocked");
  });
});
