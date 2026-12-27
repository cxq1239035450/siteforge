import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnterpriseDossierSchema, SiteBuildRunSchema, type EnterpriseDossier, type SkeletonSample } from "@siteforge/contracts";
import {
  IngestorEngine,
  enforceSkeletonRules,
  extractSkeletonSample,
  fuseSkeletonCandidates,
  type SkeletonFeatures,
} from "@siteforge/ingestor";
import { CrawlerBlockedError } from "@siteforge/adapters";

const agent = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agent);

import {
  collectSkeletonSamples,
  readSkeletonLibrary,
  refreshSkeletonLibrary,
  skeletonLibraryPath,
  writeSkeletonLibrary,
} from "../apps/platform/src/lib/skeleton-library";
import { syncSpecGapsToSupplement } from "../apps/platform/src/lib/site-supplement";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import { GET as getSkeletons, POST as postSkeletons } from "../apps/platform/src/app/api/admin/skeletons/route";

const HERO = "HeroMetricsBlock";
const RFQ = "RfqInquiryFormBlock";
const ALL = ["CategoryMatrixBlock", "ProductShowcaseGridBlock", "ComparisonMatrixBlock", "FeatureHighlightsBlock",
  "FactoryProofGalleryBlock", "ProcessTimelineBlock", "BrandLogoWallBlock", "BuyerFaqAccordionBlock"];

/** 构造骨架特征，默认工业多品类、参数齐全、无实拍图。 */
function features(extra: Partial<SkeletonFeatures> = {}): SkeletonFeatures {
  return { industry: "industrial", categories: 3, products: 12, photoRatio: 0, specRatio: 1, available: [HERO, ...ALL, RFQ], ...extra };
}

/** 构造一个可用的骨架样本。 */
function sample(id: string, blocks: string[], extra: Partial<SkeletonSample> = {}): SkeletonSample {
  return {
    id, url: `https://${id}.example/`, source: "catalog", archetype: "brand-catalogue", status: "ok",
    captured_at: new Date().toISOString(), blocks: [HERO, ...blocks, RFQ], patterns: [], nav_kinds: [],
    rhythm: "balanced", unmapped: [], ...extra,
  };
}

/** 构造带两款产品的档案，其中一款缺少带出处的数值参数。 */
function dossierFor(id: string): EnterpriseDossier {
  return EnterpriseDossierSchema.parse({
    tenantId: id, brandName: { en: "Orbit", zh: "轨道" }, legalName: "Orbit Machinery Co., Ltd.",
    locales: ["en", "zh"], defaultLocale: "en", domain: `https://${id}.example`,
    contact: { email: "sales@orbit.example", phone: "", addresses: [] },
    trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
    categories: [{ slug: "core", names: { en: "Core", zh: "核心" } }, { slug: "edge", names: { en: "Edge", zh: "边缘" } }],
    products: [{
      slug: "m1", sku: "M-1", categorySlug: "core", names: { en: "Mill M1", zh: "铣床 M1" },
      summaries: { en: "Compact mill.", zh: "紧凑铣床。" },
      specs: [{ key: "power", label: { en: "Power", zh: "功率" }, value: "5", unit: "kW", verifiedSource: "spec.md#L2" }],
      applications: [], mediaAssets: [], faqs: [],
    }, {
      slug: "l2", sku: "L-2", categorySlug: "edge", names: { en: "Lathe L2", zh: "车床 L2" },
      summaries: { en: "Bench lathe.", zh: "台式车床。" },
      specs: [],
      applications: [], mediaAssets: [], faqs: [],
    }],
  });
}

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-skeleton-"));
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("骨架抽取与融合", () => {
  it("只从参考页抽取区块结构，不保存页面文字", () => {
    const html = `<html><body>
      <section class="hero"><h1>Secret Brand Slogan</h1></section>
      <section class="products"><h2>Our product lines</h2><a href="/a">A</a></section>
      <section class="features"><h2>Why choose us</h2><p>Fast</p></section>
      <section class="faq"><h2>FAQ</h2><details><summary>Q</summary>A</details></section>
      <section class="testimonials"><h2>Reviews</h2></section>
      <section class="news"><h2>Company News</h2></section>
      <section class="contact"><h2>Contact</h2><form><textarea></textarea></form></section>
    </body></html>`;
    const s = extractSkeletonSample(html, [], { id: "ref", url: "https://ref.example/", source: "admin" }, "2026-01-01T00:00:00.000Z");
    expect(s.status).toBe("ok");
    expect(s.blocks[0]).toBe(HERO);
    expect(s.blocks).toEqual(expect.arrayContaining(["CategoryMatrixBlock", "FeatureHighlightsBlock", "BuyerFaqAccordionBlock", "TestimonialsBlock", RFQ]));
    expect(s.unmapped).toContain("news");
    expect(JSON.stringify(s)).not.toMatch(/Secret|Slogan|product lines/);
  });

  it("硬规则：主视觉第一、询盘最后、隐藏无内容区块、多品类时分类入口进前 3", () => {
    const { home, rules } = enforceSkeletonRules(
      [RFQ, "BrandLogoWallBlock", "FeatureHighlightsBlock", "ProcessTimelineBlock", "CategoryMatrixBlock", HERO],
      features({ available: [HERO, "FeatureHighlightsBlock", "ProcessTimelineBlock", "CategoryMatrixBlock", RFQ] }),
    );
    expect(home[0]).toBe(HERO);
    expect(home.at(-1)).toBe(RFQ);
    expect(home).not.toContain("BrandLogoWallBlock");
    expect(home.indexOf("CategoryMatrixBlock")).toBeLessThanOrEqual(2);
    expect(rules).toEqual(expect.arrayContaining(["hide-empty:BrandLogoWallBlock", "categories-top3:CategoryMatrixBlock"]));
  });

  it("按特征出 2–3 个候选：参数齐全的工业站首推工业精密，实拍不足时不出图册版式", () => {
    const { candidates, futurePatterns } = fuseSkeletonCandidates(
      [sample("a", ["ComparisonMatrixBlock", "CategoryMatrixBlock", "FeatureHighlightsBlock"], { archetype: "industrial-precision", unmapped: ["news"] })],
      features(),
    );
    expect(candidates.length).toBeGreaterThanOrEqual(2);
    expect(candidates.length).toBeLessThanOrEqual(3);
    expect(candidates[0].archetype).toBe("industrial-precision");
    expect(candidates.map((c) => c.archetype)).not.toContain("editorial");
    for (const c of candidates) {
      expect(c.home[0]).toBe(HERO);
      expect(c.home.at(-1)).toBe(RFQ);
      expect(c.home.indexOf("CategoryMatrixBlock")).toBeLessThanOrEqual(2);
    }
    expect(new Set(candidates.map((c) => c.home.join()))).toHaveProperty("size", candidates.length);
    expect(futurePatterns).toEqual(["news"]);
  });

  it("实拍充足的服装多品类站首推图册类骨架，样本投票改变区块位置", () => {
    const f = features({ industry: "apparel", photoRatio: 1, specRatio: 0 });
    const plain = fuseSkeletonCandidates([], f).candidates;
    expect(["brand-catalogue", "editorial"]).toContain(plain[0].archetype);
    const voted = fuseSkeletonCandidates(Array.from({ length: 6 }, (_, i) =>
      sample("v" + i, ["BuyerFaqAccordionBlock", "ProcessTimelineBlock", "ProductShowcaseGridBlock"], { archetype: plain[0].archetype })), f).candidates;
    const target = voted.find((c) => c.archetype === plain[0].archetype)!;
    const base = plain.find((c) => c.archetype === plain[0].archetype)!;
    expect(target.home.indexOf("BuyerFaqAccordionBlock")).toBeLessThan(base.home.indexOf("BuyerFaqAccordionBlock"));
    expect(target.votes).toBe(6);
  });
});

describe("骨架库缓存与实时补充", () => {
  it("缓存样本充足时不实时抓取；不足时至多抓 3 个，人机校验直接跳过并登记", async () => {
    vi.stubEnv("SITEFORGE_SKELETON_LIVE_CRAWL", "on");
    const file = join(root, "lib.json");
    writeSkeletonLibrary({ schema_version: 1, refreshed_at: null, admin_urls: [],
      samples: Array.from({ length: 6 }, (_, i) => sample("s" + i, ALL.slice(i % 3, i % 3 + 4))) }, file);
    const fetchPage = vi.fn(async () => ({ html: "", css: [] }));
    const enough = await collectSkeletonSamples(features(), { fetchPage, file });
    expect(fetchPage).not.toHaveBeenCalled();
    expect(enough).toMatchObject({ librarySamples: 6, liveSamples: 0 });

    writeSkeletonLibrary({ schema_version: 1, refreshed_at: null, admin_urls: [], samples: [sample("one", ALL.slice(0, 4))] }, file);
    const blocked = vi.fn(async () => { throw new CrawlerBlockedError("目标站点启用了人机校验"); });
    const few = await collectSkeletonSamples(features(), { fetchPage: blocked, file });
    expect(blocked).toHaveBeenCalledTimes(3);
    expect(few.librarySamples).toBe(1);
    expect(few.liveSkipped).toHaveLength(3);
    expect(readSkeletonLibrary(file).samples.filter((s) => s.status === "blocked")).toHaveLength(3);
  });

  it("关闭实时补充开关后只用缓存库", async () => {
    vi.stubEnv("SITEFORGE_SKELETON_LIVE_CRAWL", "off");
    const fetchPage = vi.fn(async () => ({ html: "", css: [] }));
    const set = await collectSkeletonSamples(features(), { fetchPage, file: join(root, "empty.json") });
    expect(fetchPage).not.toHaveBeenCalled();
    expect(set.samples).toEqual([]);
  });

  it("刷新失败时保留上一次成功的结构，并记录来源与抓取时间", async () => {
    const file = join(root, "lib.json");
    const first = await refreshSkeletonLibrary(async () => ({
      html: `<section class="hero"><h1>x</h1></section><section class="products"><h2>Products</h2></section>
        <section class="features"><h2>Features</h2></section><section class="faq"><h2>FAQ</h2></section>`, css: [],
    }), { file });
    expect(first.ok).toBeGreaterThanOrEqual(18);
    const okBefore = readSkeletonLibrary(file).samples.filter((s) => s.status === "ok");
    expect(okBefore.every((s) => s.source === "catalog" && s.captured_at)).toBe(true);
    const second = await refreshSkeletonLibrary(async () => { throw new Error("网络错误"); }, { file });
    expect(second.failed).toBe(first.ok);
    expect(readSkeletonLibrary(file).samples.filter((s) => s.status === "ok")).toHaveLength(okBefore.length);
  });
});

describe("缺参数进入待补充清单", () => {
  it("缺带出处数值参数的产品写入清单，补齐后移出，其他缺口保留", () => {
    const paths = { artifactsDir: join(root, "artifacts"), rawDir: join(root, "raw") } as Parameters<typeof syncSpecGapsToSupplement>[0];
    mkdirSync(paths.rawDir, { recursive: true });
    writeFileSync(join(paths.rawDir, "supplement.json"), JSON.stringify({ gaps: [{ field: "contact.phone", label: "缺少电话" }] }));
    const dossier = dossierFor("gaps");
    expect(syncSpecGapsToSupplement(paths, dossier)).toEqual(["L-2"]);
    const saved = JSON.parse(readFileSync(join(paths.artifactsDir, "supplement.json"), "utf8"));
    expect(saved.gaps.map((g: { field: string }) => g.field)).toEqual(["contact.phone", "products.l2.specs"]);
    expect(existsSync(join(paths.artifactsDir, "supplement.md"))).toBe(true);
    dossier.products[1].specs.push({ key: "rpm", label: { en: "Speed", zh: "转速" }, value: "1200", unit: "rpm", verifiedSource: "spec.md#L9" });
    expect(syncSpecGapsToSupplement(paths, dossier)).toEqual([]);
    const after = JSON.parse(readFileSync(join(paths.artifactsDir, "supplement.json"), "utf8"));
    expect(after.gaps.map((g: { field: string }) => g.field)).toEqual(["contact.phone"]);
  });
});

describe("总控按骨架候选建站", () => {
  it("从骨架库检索样本、按候选排版首页，并在运行记录中留存来源、候选与缺参数产品", async () => {
    writeSkeletonLibrary({ schema_version: 1, refreshed_at: null, admin_urls: [],
      samples: Array.from({ length: 5 }, (_, i) => sample("lib" + i, ALL.slice(i % 3, i % 3 + 4), { archetype: "industrial-precision" })) },
      skeletonLibraryPath(root));
    const crawl = vi.fn(async () => ({ html: "", css: [] }));
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const { run, site } = await runSiteBuild({
      workspaceRoot: root, slug: "skeleton-build", mode: "create", source: "admin", dossier: dossierFor("skeleton-build"),
      collectReference: async () => ({ blueprint, skipped: true, summary: "未提供参考页" }),
      crawlSkeletonSample: crawl,
    });
    expect(crawl).not.toHaveBeenCalled();
    const saved = SiteBuildRunSchema.parse(JSON.parse(readFileSync(
      join(root, "workspaces", "skeleton-build", "dossier", "artifacts", "build-run.json"), "utf8")));
    expect(saved.skeleton).toMatchObject({ library_samples: 5, live_samples: 0 });
    expect(saved.skeleton!.sources).toHaveLength(5);
    expect(saved.skeleton!.sources[0]).toMatchObject({ source: "catalog", url: expect.stringMatching(/^https:/), captured_at: expect.any(String) });
    expect(saved.skeleton!.candidates.length).toBeGreaterThanOrEqual(2);
    expect(["fallback", "rework"]).toContain(saved.skeleton!.chosen_by);
    expect(saved.spec_gaps).toEqual(["L-2"]);
    expect(run.skeleton?.chosen).toBe(saved.skeleton!.chosen);
    const home = site.pages.find((p) => p.route === "/en")!;
    expect(home.blocks[0].blockType).toBe(HERO);
    expect(home.blocks.at(-1)!.blockType).toBe(RFQ);
    const saveBlueprint = JSON.parse(readFileSync(join(root, "workspaces", "skeleton-build", "dossier", "design.json"), "utf8"));
    expect(saveBlueprint.designTokens.storefrontSkeleton).toBe(saved.skeleton!.chosen);
  });
});

describe("骨架库管理接口", () => {
  it("只允许管理员查看与维护骨架库，租户与匿名请求被拒绝", async () => {
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "test-local-admin");
    vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", "test-local-tenant");
    const admin = authenticateAccount("admin", "test-local-admin").access_token;
    const operator = authenticateAccount("demo_operator", "test-local-tenant").access_token;
    const url = "http://localhost/api/admin/skeletons";
    const get = (token?: string) => getSkeletons(new Request(url, token ? { headers: { authorization: "Bearer " + token } } : {}) as never);
    const post = (token: string, body: unknown) => postSkeletons(new Request(url, {
      method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: JSON.stringify(body),
    }) as never);

    expect((await get()).status).toBe(401);
    expect((await get(operator)).status).toBe(403);
    expect((await post(operator, { action: "add", url: "https://brand.example/" })).status).toBe(403);
    expect((await post(operator, { action: "refresh" })).status).toBe(403);

    const listed = await get(admin);
    expect(listed.status).toBe(200);
    expect((await listed.json()).data).toMatchObject({ samples: [], stale_days: 7 });
    expect((await post(admin, { action: "add", url: "https://user:pw@brand.example/" })).status).toBe(400);
    const added = await post(admin, { action: "add", url: "https://brand.example/" });
    expect((await added.json()).data.admin_urls).toEqual(["https://brand.example/"]);
    const removed = await post(admin, { action: "remove", url: "https://brand.example/" });
    expect((await removed.json()).data.admin_urls).toEqual([]);
  });
});
