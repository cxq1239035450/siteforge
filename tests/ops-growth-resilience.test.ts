/**
 * @file 增长引擎、诊断与韧性自动化测试套件（Wave 3A）
 * @description 覆盖 packages/seo-geo、packages/maintainer、workspace.ts、automation-review.ts、
 * task-center.ts、metered-crawl.ts 以及 /api/audit 的全部 Wave 2A / 2B-2 修复。
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CreateSiteFromDossierInputSchema,
  EnterpriseDossierSchema,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type ServiceProbe,
  type TaskCenter,
  type TaskUsage,
} from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { MaintainerEngine } from "@siteforge/maintainer";
import { SeoGeoAuditor, measureCatalogCoverage } from "@siteforge/seo-geo";

const taskStoreMock = vi.hoisted(() => ({
  latestReview: vi.fn(),
  listTasks: vi.fn(),
  getUsage: vi.fn(),
  lastProbes: vi.fn(),
  listConfigEvents: vi.fn(),
  saveProbes: vi.fn(),
  setUsage: vi.fn(),
  cancelTask: vi.fn(),
  switchBuildTask: vi.fn(),
  getTask: vi.fn(),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  chargeTask: vi.fn(),
  activeBuild: vi.fn(),
}));
vi.mock("../apps/platform/src/lib/task-store", () => taskStoreMock);

const taskQueueMock = vi.hoisted(() => ({
  queueStatus: vi.fn(),
  enqueueReview: vi.fn(),
}));
vi.mock("../apps/platform/src/lib/task-queue", () => taskQueueMock);

const serviceProbesMock = vi.hoisted(() => ({
  probeServices: vi.fn(),
}));
vi.mock("../apps/platform/src/lib/service-probes", () => serviceProbesMock);

import {
  AdminHttpError,
  authenticateAccount,
} from "../apps/platform/src/lib/admin-auth";
import {
  createAndProvisionSite,
  loadTenantDossier,
} from "../apps/platform/src/lib/admin-service";
import { readReviewWorkspace } from "../apps/platform/src/lib/automation-review";
import { meteredCrawl } from "../apps/platform/src/lib/metered-crawl";
import { readTaskCenter } from "../apps/platform/src/lib/task-center";
import { inspectWorkspace } from "../apps/platform/src/lib/workspace";
import { GET as reviewGetRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/review/route";
import {
  GET as tasksGetRoute,
  POST as tasksPostRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/tasks/route";
import { POST as legacyAuditPostRoute } from "../apps/platform/src/app/api/audit/route";

const ADMIN_PW = "GrowthAdmin#2026";
const TENANT_PW = "GrowthTenant#2026";

let root: string;

type RouteRequest = Parameters<typeof legacyAuditPostRoute>[0];

/** 构造携带可选 Bearer 令牌的 NextRequest 兼容请求。 */
function makeReq(
  url: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): RouteRequest {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return new Request(url, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  }) as unknown as RouteRequest;
}

/** 构造最小合法 JPEG 字节以通过本地实拍图存在性检查。 */
function makeSampleJpeg(): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x90, 0x02, 0x58]),
    Buffer.alloc(256, 0x55),
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** 生成隔离环境中的标准单站编译清单与档案，用于 seo-geo 与 maintainer 单元测试。 */
async function buildMinimalCompiledFixture(
  locales: string[] = ["en", "zh"],
  defaultLocale = "en"
): Promise<{ dossier: EnterpriseDossier; site: CompiledTenantSite }> {
  const dossier = EnterpriseDossierSchema.parse({
    tenantId: "fixture-ops",
    brandName: { en: "Fixture Machinery", zh: "测试机械" },
    legalName: "Fixture Machinery Co., Ltd.",
    locales,
    defaultLocale,
    domain: "https://fixture-ops.example",
    contact: {
      email: "sales@fixture-ops.example",
      phone: "+86-755-10002000",
      addresses: [],
    },
    trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
    categories: [
      {
        slug: "cutters",
        names: { en: "Cutters", zh: "切割机" },
        descriptions: { en: "Industrial laser cutters", zh: "工业激光切割设备" },
      },
    ],
    products: [
      {
        slug: "cutter-c100",
        sku: "C-100",
        names: { en: "Fiber Cutter C100", zh: "光纤切割机 C100" },
        categorySlug: "cutters",
        summaries: {
          en: "3000W fiber laser cutter with 1500x3000 mm working table.",
          zh: "3000W 光纤激光切割机，工作台面 1500x3000 mm。",
        },
        applications: ["Sheet metal cutting"],
        mediaAssets: [],
        specs: [
          {
            key: "power",
            label: { en: "Laser Power", zh: "激光功率" },
            value: "3000",
            unit: "W",
            verifiedSource: "datasheet.pdf#p2",
          },
          {
            key: "bed",
            label: { en: "Working Bed", zh: "工作台面" },
            value: "1500",
            unit: "mm",
            verifiedSource: "datasheet.pdf#p3",
          },
        ],
        faqs: [],
      },
    ],
  });
  const blueprint = await new IngestorEngine().buildTemplateBlueprint({
    baseTemplateId: "b2b-industrial-payload-v2",
  });
  const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  return { dossier, site };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-ops-growth-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("SITEFORGE_REDIS_URL", "");
  vi.stubEnv("SITEFORGE_AUTH_SECRET", "ops-growth-test-secret-2026");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", ADMIN_PW);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", TENANT_PW);
  vi.stubEnv("AGENT_PROVIDER", "");
  vi.stubEnv("MASTRA_API_URL", "");
  vi.stubEnv("CRAWLER_PROVIDER", "direct");

  taskStoreMock.latestReview.mockReset();
  taskStoreMock.listTasks.mockReset();
  taskStoreMock.getUsage.mockReset();
  taskStoreMock.lastProbes.mockReset();
  taskStoreMock.listConfigEvents.mockReset();
  taskStoreMock.saveProbes.mockReset();
  taskQueueMock.queueStatus.mockReset();
  taskQueueMock.enqueueReview.mockReset();
  serviceProbesMock.probeServices.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("1. packages/seo-geo 嵌套槽位度量、夸大宣传检测与 hreflang 预期语种校验", () => {
  it("measureCatalogCoverage 递归统计嵌套在 SplitLayoutBlock 槽位内的规格表与买家 FAQ", async () => {
    const { site } = await buildMinimalCompiledFixture(["en"], "en");
    const productPage = site.pages.find((p) => p.pageType === "product-detail")!;
    const specBlock = {
      blockId: "nested-spec",
      blockType: "ProductSpecTableBlock" as const,
      sourceFactRefs: ["products.cutter-c100.specs"],
      props: {
        productName: "Fiber Cutter C100",
        sku: "C-100",
        specs: [
          { key: "power", label: "Laser Power", value: "3000", unit: "W", verifiedSource: "datasheet.pdf#p2" },
          { key: "bed", label: "Working Bed", value: "1500", unit: "mm", verifiedSource: "datasheet.pdf#p3" },
        ],
      },
    };
    const faqBlock = {
      blockId: "nested-faq",
      blockType: "BuyerFaqAccordionBlock" as const,
      sourceFactRefs: ["products.cutter-c100.faqs"],
      props: {
        heading: "Buyer FAQ",
        items: [
          {
            question: "What sheet thickness can C-100 cut?",
            answer: "With 3000W fiber power it cuts carbon steel up to 20 mm cleanly.",
          },
          {
            question: "What power supply is required?",
            answer: "Standard 380V three-phase industrial supply with water chiller.",
          },
        ],
      },
    };

    // 将规格表和 FAQ 全部放入 SplitLayoutBlock 的嵌套 slots 中，顶层不再直接出现
    productPage.blocks = [
      {
        blockId: "split-product-body",
        blockType: "SplitLayoutBlock",
        sourceFactRefs: ["products.cutter-c100"],
        props: { ratio: "60-40" },
        slots: {
          left: [specBlock],
          right: [faqBlock],
        },
      },
    ];

    const coverage = measureCatalogCoverage(site);
    expect(coverage.tables).toBe(1);
    expect(coverage.faqSlots).toBe(2);
    expect(coverage.measuredModels).toBe(1);
    expect(coverage.quantitativeFactsCount).toBe(2);
    expect(coverage.pages.get(productPage.route)).toMatchObject({
      hasTable: true,
      measured: true,
      faq: 2,
    });

    const report = new SeoGeoAuditor().auditCompiledSite(site);
    expect(report.recommendations.some((r) => r.id === "PRODUCT_MISSING_SPECS")).toBe(false);
    expect(report.recommendations.some((r) => r.id === "FAQ_COVERAGE")).toBe(false);
  });

  it("auditCompiledSite 检测页面及嵌套槽位中的 AI 腔与夸大宣传用语", async () => {
    const { site } = await buildMinimalCompiledFixture(["en"], "en");
    const home = site.pages.find((p) => p.pageType === "home")!;
    home.blocks.push({
      blockId: "split-fluff",
      blockType: "SplitLayoutBlock",
      sourceFactRefs: [],
      props: { ratio: "50-50" },
      slots: {
        left: [
          {
            blockId: "story-fluff",
            blockType: "MediaStoryBlock",
            sourceFactRefs: [],
            props: {
              heading: "A world-class revolutionary machine",
              body: "Our industry-leading system is a true game-changer for metal workshops.",
            },
          },
        ],
      },
    });

    const report = new SeoGeoAuditor().auditCompiledSite(site);
    expect(report.metrics.promotionalFluffHits).toBeGreaterThanOrEqual(3);
    expect(report.recommendations).toContainEqual(
      expect.objectContaining({
        id: "PROMOTIONAL_FLUFF_DETECTED",
        layer: "eeat-geo-evidence",
        severity: "warning",
      })
    );
  });

  it("auditRawHtmlPage 未传 expectedLocales 时提示未核验，传入且匹配时通过，缺失目标语种时阻断", () => {
    const auditor = new SeoGeoAuditor();
    const htmlWithAlternates = `<!doctype html>
      <html lang="en">
        <head>
          <link rel="canonical" href="https://demo.example/en" />
          <link rel="alternate" hreflang="en" href="https://demo.example/en" />
          <link rel="alternate" hreflang="zh" href="https://demo.example/zh" />
          <link rel="alternate" hreflang="x-default" href="https://demo.example/en" />
        </head>
        <body><h1>Laser Cutter</h1></body>
      </html>`;

    const unspecified = auditor.auditRawHtmlPage({
      tenantId: "demo",
      url: "https://demo.example/en",
      html: htmlWithAlternates,
    });
    expect(unspecified.recommendations).toContainEqual(
      expect.objectContaining({
        id: "HREFLANG_EXPECTED_LOCALES_UNSPECIFIED",
        layer: "i18n-hreflang",
        severity: "opportunity",
      })
    );

    const matched = auditor.auditRawHtmlPage({
      tenantId: "demo",
      url: "https://demo.example/en",
      html: htmlWithAlternates,
      expectedLocales: ["en", "zh"],
    });
    expect(matched.scores.i18nHreflang).toBe(100);
    expect(
      [...matched.confirmedBlockers, ...matched.recommendations].filter(
        (f) => f.layer === "i18n-hreflang"
      )
    ).toEqual([]);

    const missingLocale = auditor.auditRawHtmlPage({
      tenantId: "demo",
      url: "https://demo.example/en",
      html: htmlWithAlternates,
      expectedLocales: ["en", "zh", "de"],
    });
    expect(missingLocale.confirmedBlockers).toContainEqual(
      expect.objectContaining({
        id: "MISSING_HREFLANG_DE",
        layer: "i18n-hreflang",
        severity: "blocker",
      })
    );
  });
});

describe("2. packages/maintainer 语种约束、草案容错保留与嵌套/轮播断链巡检", () => {
  it("draftProductFaq 严格按 dossier.locales 输出且不泄漏未配置语种（如 vi）", async () => {
    const { dossier, site } = await buildMinimalCompiledFixture(["en", "zh"], "en");
    const wsDir = join(root, "maintainer-locale-check");
    mkdirSync(wsDir, { recursive: true });

    const sweep = new MaintainerEngine().runAutonomousSweep({
      site,
      dossier,
      tenantWorkspaceDir: wsDir,
    });
    expect(sweep.draftedFaqCount).toBe(1);
    const saved = JSON.parse(
      readFileSync(join(wsDir, "drafts", "flywheel-faq-proposals.json"), "utf8")
    ) as {
      proposals: Array<{
        source?: string;
        proposedFaq: { question: Record<string, string>; answer: Record<string, string> };
      }>;
    };
    expect(Object.keys(saved.proposals[0].proposedFaq.question).sort()).toEqual(["en", "zh"]);
    expect(Object.keys(saved.proposals[0].proposedFaq.answer).sort()).toEqual(["en", "zh"]);
    expect(saved.proposals[0].proposedFaq.question.vi).toBeUndefined();
    expect(saved.proposals[0].source).toBe("sweep");
  });

  it("saveProposals 从损坏 JSON 自愈并完整保留 approved/rejected/inquiry/edited 草案", async () => {
    const { dossier, site } = await buildMinimalCompiledFixture(["en", "zh"], "en");
    const wsDir = join(root, "maintainer-preserve-check");
    const draftsDir = join(wsDir, "drafts");
    const draftsFile = join(draftsDir, "flywheel-faq-proposals.json");
    mkdirSync(draftsDir, { recursive: true });

    // 1. 损坏 JSON 自愈
    writeFileSync(draftsFile, "{ broken proposals json!!!", "utf8");
    const recovered = new MaintainerEngine().runAutonomousSweep({
      site,
      dossier,
      tenantWorkspaceDir: wsDir,
    });
    expect(recovered.draftedFaqCount).toBe(1);
    expect(() => JSON.parse(readFileSync(draftsFile, "utf8"))).not.toThrow();

    // 2. 写入 approved、rejected、source="inquiry"、edited=true 四类需保留草案
    const preservedRecords = [
      {
        productSlug: "other-approved",
        status: "approved",
        source: "sweep",
        groundedSourceRefs: ["datasheet.pdf#p1"],
        proposedFaq: {
          question: { en: "Approved Q?", zh: "已审问题？" },
          answer: { en: "Approved A.", zh: "已审回答。" },
        },
      },
      {
        productSlug: "other-rejected",
        status: "rejected",
        source: "sweep",
        rejected_reason: "outdated",
        groundedSourceRefs: ["datasheet.pdf#p1"],
        proposedFaq: {
          question: { en: "Rejected Q?", zh: "已拒问题？" },
          answer: { en: "Rejected A.", zh: "已拒回答。" },
        },
      },
      {
        productSlug: "cutter-c100",
        status: "draft_pending_review",
        source: "inquiry",
        inquiry_id: "inq-preserve-01",
        groundedSourceRefs: ["inquiry:inq-preserve-01"],
        proposedFaq: {
          question: { en: "Inquiry Q?", zh: "询盘问题？" },
          answer: { en: "Inquiry A.", zh: "询盘回答。" },
        },
      },
      {
        productSlug: "cutter-c100",
        status: "draft_pending_review",
        source: "sweep",
        edited: true,
        groundedSourceRefs: ["datasheet.pdf#p2"],
        proposedFaq: {
          question: { en: "Edited Q?", zh: "人工修改过的问题？" },
          answer: { en: "Edited A.", zh: "人工修改过的回答。" },
        },
      },
    ];
    writeFileSync(draftsFile, JSON.stringify({ proposals: preservedRecords }, null, 2), "utf8");

    const afterSweep = new MaintainerEngine().runAutonomousSweep({
      site,
      dossier,
      tenantWorkspaceDir: wsDir,
    });
    // edited=true 的 sweep 草案阻止重复生成自动草稿，待审数量为 inquiry + edited 共 2 条
    expect(afterSweep.draftedFaqCount).toBe(2);
    const persisted = JSON.parse(readFileSync(draftsFile, "utf8")) as {
      proposals: Array<Record<string, unknown>>;
    };
    expect(persisted.proposals).toHaveLength(4);
    expect(persisted.proposals).toContainEqual(expect.objectContaining({ status: "approved" }));
    expect(persisted.proposals).toContainEqual(
      expect.objectContaining({ status: "rejected", rejected_reason: "outdated" })
    );
    expect(persisted.proposals).toContainEqual(
      expect.objectContaining({ source: "inquiry", inquiry_id: "inq-preserve-01" })
    );
    expect(persisted.proposals).toContainEqual(
      expect.objectContaining({ edited: true, productSlug: "cutter-c100" })
    );
  });

  it("runAutonomousSweep 检出嵌套槽位与 Hero 轮播断链、忽略 /media/* 静态资源并暴露顶层诊断字段", async () => {
    const { dossier, site } = await buildMinimalCompiledFixture(["en"], "en");
    const home = site.pages.find((p) => p.route === "/en")!;
    // 清除 home canonical 以验证顶层 missingCanonicals
    home.canonicalUrl = "";
    home.blocks.push(
      {
        blockId: "hero-slides-test",
        blockType: "HeroMetricsBlock",
        sourceFactRefs: [],
        props: {
          headline: "Cutters",
          primaryCtaLabel: "Contact",
          primaryCtaHref: "/en/contact",
          slides: [
            {
              id: "slide-1",
              headline: "Slide 1",
              ctaHref: "/en/ghost-slide-cta",
              secondaryCtaHref: "/media/brochure-2026.pdf",
            },
          ],
          metrics: [],
        },
      },
      {
        blockId: "split-links-test",
        blockType: "SplitLayoutBlock",
        sourceFactRefs: [],
        props: { ratio: "50-50" },
        slots: {
          right: [
            {
              blockId: "nested-story-link",
              blockType: "MediaStoryBlock",
              sourceFactRefs: [],
              props: {
                heading: "Line",
                ctaHref: "/en/missing-nested-slot-page",
                items: [{ href: "/media/factory-photo.jpg" }],
              },
            },
          ],
        },
      }
    );

    const sweep = new MaintainerEngine().runAutonomousSweep({ site, dossier });
    const targets = sweep.brokenLinks.map((item) => item.target);
    expect(targets).toContain("/en/ghost-slide-cta");
    expect(targets).toContain("/en/missing-nested-slot-page");
    expect(targets.some((t) => t.startsWith("/media/"))).toBe(false);

    expect(Array.isArray(sweep.brokenHreflangPairs)).toBe(true);
    expect(sweep.missingCanonicals).toContain("/en");
    expect(sweep.autoGeneratedRedirects).toEqual(
      expect.arrayContaining([
        { from: "/en/ghost-slide-cta", to: "/en", code: 301 },
        { from: "/en/missing-nested-slot-page", to: "/en", code: 301 },
      ])
    );
  });
});

describe("3. workspace.ts 本地媒体核验与检查项路由修复", () => {
  it("认可真实存在的本地 /media/*.jpg，拒绝 .svg 与缺失图片，并将检查项路由至可编辑页面", async () => {
    const slug = "workspace-media-site";
    await createAndProvisionSite(
      CreateSiteFromDossierInputSchema.parse({
        slug,
        brand_en: "Media Check Co",
        brand_zh: "媒体体检站",
        legal_name: "Media Check Co Ltd",
        domain: "https://workspace-media-site.example",
        locales: ["en"],
        default_locale: "en",
        contact_email: "ops@workspace-media-site.example",
        contact_phone: "10010",
        address_en: "Hangzhou High-Tech Park",
        address_zh: "浙江省杭州市滨江高新区",
        initial_product_name_en: "Pump X1",
        initial_product_name_zh: "工业泵 X1",
        initial_product_sku: "X-1",
        initial_specs_markdown: "| Flow | 25 | m3/h |\n| Head | 40 | m |",
      })
    );

    const paths = resolveTenantWorkspacePaths(root, slug);
    mkdirSync(paths.rawMediaDir, { recursive: true });
    writeFileSync(join(paths.rawMediaDir, "pump-x1.jpg"), makeSampleJpeg());
    writeFileSync(
      join(paths.rawMediaDir, "placeholder.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      "utf8"
    );

    // 1. 真实本地 /media/pump-x1.jpg -> build.catalog = "ok"
    const dossier = loadTenantDossier(slug);
    dossier.products[0].mediaAssets = [
      {
        path: "/media/pump-x1.jpg",
        alt: { en: "Pump X1" },
        width: 600,
        height: 400,
        isHero: true,
        verifiedSource: "brochure.pdf#p1",
      },
    ];
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf8");

    const okSnap = await inspectWorkspace(slug);
    const byId = (snap: typeof okSnap, id: string) => snap.checks.find((c) => c.id === id)!;
    expect(byId(okSnap, "build.catalog")).toMatchObject({ status: "ok", next: "profile" });
    expect(byId(okSnap, "build.pages").next).toBe("studio");
    expect(byId(okSnap, "geo.sources").next).toBe("maintain");
    expect(byId(okSnap, "maintain.links").next).toBe("maintain");

    // 2. .svg 占位图（即便磁盘存在） -> build.catalog = "review"
    dossier.products[0].mediaAssets[0].path = "/media/placeholder.svg";
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf8");
    const svgSnap = await inspectWorkspace(slug);
    expect(byId(svgSnap, "build.catalog").status).toBe("review");

    // 3. 磁盘不存在的 .jpg -> build.catalog = "review"
    dossier.products[0].mediaAssets[0].path = "/media/does-not-exist.jpg";
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf8");
    const missingSnap = await inspectWorkspace(slug);
    expect(byId(missingSnap, "build.catalog").status).toBe("review");
  });
});

describe("4. automation-review.ts 与 task-center.ts 离线降级、租户单价脱敏与离线探针", () => {
  const slug = "demo-industrial";

  async function seedSite() {
    await createAndProvisionSite(
      CreateSiteFromDossierInputSchema.parse({
        slug,
        brand_en: "Demo Ops",
        brand_zh: "运维演示",
        legal_name: "Demo Ops Ltd",
        domain: "https://demo-ops.example",
        locales: ["en", "zh"],
        default_locale: "en",
        contact_email: "ops@demo-ops.example",
        contact_phone: "10086",
        address_en: "Beijing Yizhuang Park",
        address_zh: "北京市大兴区亦庄开发区",
        initial_product_name_en: "Valve V1",
        initial_product_name_zh: "阀门 V1",
        initial_product_sku: "V-1",
        initial_specs_markdown: "| Pressure | 16 | bar |\n| Size | 50 | mm |",
      })
    );
  }

  it("PostgreSQL 离线时 readReviewWorkspace 与 GET /review 优雅降级为 200 并附带 db_warning", async () => {
    await seedSite();
    vi.stubEnv("SITEFORGE_DATABASE_URL", "postgresql://offline.invalid:5432/siteforge");
    taskStoreMock.latestReview.mockRejectedValueOnce(new Error("connect ECONNREFUSED 127.0.0.1:5432"));

    const degraded = await readReviewWorkspace(slug);
    expect(degraded.latest).toBeNull();
    expect(degraded.snapshot.tenant_id).toBe(slug);
    expect(degraded.db_warning).toContain("数据库");

    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    taskStoreMock.latestReview.mockRejectedValueOnce(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
    const routeRes = await reviewGetRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/review`, { token: adminToken }),
      { params: Promise.resolve({ slug }) }
    );
    expect(routeRes.status).toBe(200);
    const body = (await routeRes.json()) as {
      code: number;
      data: { latest: unknown; db_warning?: string };
    };
    expect(body.data.latest).toBeNull();
    expect(body.data.db_warning).toContain("数据库");
  });

  it("readTaskCenter 对租户脱敏 usage.prices，对管理员保留完整单价", async () => {
    await seedSite();
    vi.stubEnv("SITEFORGE_DATABASE_URL", "postgresql://mock.local/siteforge");
    const mockUsage: TaskUsage = {
      limit: 200,
      used: 18,
      cost: 12.6,
      day: "2026-12-26",
      prices: { crawl: 0.2, mastra: 0.5, bot: 0.3 },
    };
    taskStoreMock.listTasks.mockResolvedValue([]);
    taskStoreMock.getUsage.mockResolvedValue(mockUsage);
    taskStoreMock.lastProbes.mockResolvedValue([]);
    taskStoreMock.listConfigEvents.mockResolvedValue([]);

    const tenantCenter = await readTaskCenter(slug, false);
    expect(tenantCenter.enabled).toBe(true);
    expect(tenantCenter.usage).toEqual({
      limit: 200,
      used: 18,
      cost: 12.6,
      day: "2026-12-26",
    });
    expect("prices" in (tenantCenter.usage ?? {})).toBe(false);

    const adminCenter = await readTaskCenter(slug, true);
    expect(adminCenter.usage?.prices).toEqual({ crawl: 0.2, mastra: 0.5, bot: 0.3 });

    // 同时通过真实路由验证租户 GET 脱敏与管理员 GET 保留单价
    const tenantToken = authenticateAccount("demo_operator", TENANT_PW).access_token;
    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    const ctx = { params: Promise.resolve({ slug }) };

    const tenantRes = await tasksGetRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/tasks`, { token: tenantToken }),
      ctx
    );
    expect(tenantRes.status).toBe(200);
    const tenantData = ((await tenantRes.json()) as { data: TaskCenter }).data;
    expect("prices" in (tenantData.usage ?? {})).toBe(false);

    const adminRes = await tasksGetRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/tasks`, { token: adminToken }),
      ctx
    );
    expect(adminRes.status).toBe(200);
    const adminData = ((await adminRes.json()) as { data: TaskCenter }).data;
    expect(adminData.usage?.prices).toEqual(mockUsage.prices);
  });

  it("未配置 SITEFORGE_DATABASE_URL 时管理员 POST /tasks { action: 'probe' } 仍成功返回实时探测", async () => {
    await seedSite();
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    vi.stubEnv("SITEFORGE_REDIS_URL", "");
    const mockExternalProbes: ServiceProbe[] = [
      {
        name: "Crawler",
        status: "ok",
        detail: "直连模式可用",
        checked_at: "2026-12-26T18:00:00.000Z",
      },
    ];
    serviceProbesMock.probeServices.mockResolvedValueOnce(mockExternalProbes);

    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    const tenantToken = authenticateAccount("demo_operator", TENANT_PW).access_token;
    const ctx = { params: Promise.resolve({ slug }) };

    // 租户不可执行 probe（403）
    const forbidden = await tasksPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/tasks`, {
        method: "POST",
        token: tenantToken,
        body: { action: "probe" },
      }),
      ctx
    );
    expect(forbidden.status).toBe(403);

    // 管理员离线探针返回 200 及完整探针列表
    const res = await tasksPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/tasks`, {
        method: "POST",
        token: adminToken,
        body: { action: "probe" },
      }),
      ctx
    );
    expect(res.status).toBe(200);
    const data = ((await res.json()) as { data: TaskCenter }).data;
    expect(data.enabled).toBe(false);
    expect(data.services.map((s) => s.name)).toEqual(
      expect.arrayContaining(["PostgreSQL", "Redis / BullMQ", "Crawler"])
    );
    expect(data.services.find((s) => s.name === "PostgreSQL")?.status).toBe("unchecked");
  });
});

describe("5. metered-crawl.ts 安全中文错误保留与旧版 /api/audit 参数校验", () => {
  it("meteredCrawl 透传适配器受控中文 CrawlerError（SSRF 400、超时 504、目标 404 -> 502）", async () => {
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    vi.stubEnv("CRAWLER_PROVIDER", "crawler-hub");
    vi.stubEnv("CRAWLER_HUB_URL", "https://crawler-hub.test");
    vi.stubEnv("CRAWLER_HUB_API_KEY", "fixture-hub-key");
    const authorize = vi.fn();

    // 1. SSRF 本机/内网拦截 -> 400 中文提示
    await expect(
      meteredCrawl({
        tenant: "@platform",
        actor: "admin",
        url: "http://127.0.0.1:8080/internal",
        authorize,
      })
    ).rejects.toMatchObject({
      status: 400,
      message: "仅支持公开网页，不能读取本机或内网地址。",
    });

    // 2. 抓取超时 -> 504 中文提示
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockRejectedValueOnce(
      Object.assign(new Error("The operation was aborted due to timeout"), {
        name: "TimeoutError",
      })
    );
    await expect(
      meteredCrawl({
        tenant: "@platform",
        actor: "admin",
        url: "https://example.org/slow-page",
        authorize,
      })
    ).rejects.toMatchObject({
      status: 504,
      message: expect.stringContaining("超时"),
    });

    // 3. 目标站返回 HTTP 404 -> 502 保留中文 404 语义
    fetchMock.mockResolvedValueOnce(
      Response.json({
        batch_id: "batch-404",
        done: true,
        tasks: [
          {
            url: "https://example.org/missing-page",
            status: "failed",
            error: "HTTP 404 Not Found",
          },
        ],
      })
    );
    await expect(
      meteredCrawl({
        tenant: "@platform",
        actor: "admin",
        url: "https://example.org/missing-page",
        authorize,
      })
    ).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("404"),
    });

    // 确认错误均为 AdminHttpError 实例
    try {
      await meteredCrawl({
        tenant: "@platform",
        actor: "admin",
        url: "http://192.168.1.1/admin",
        authorize,
      });
    } catch (error) {
      expect(error).toBeInstanceOf(AdminHttpError);
      expect((error as AdminHttpError).status).toBe(400);
    }
  });

  it("旧版 POST /api/audit 对缺失 html、非法 mode 返回中文 400，对不存在租户返回中文 404", async () => {
    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;

    // 1. raw-html 模式缺少 html -> 中文 400
    const missingHtmlRes = await legacyAuditPostRoute(
      makeReq("http://localhost/api/audit", {
        method: "POST",
        token: adminToken,
        body: { mode: "raw-html" },
      })
    );
    expect(missingHtmlRes.status).toBe(400);
    const missingHtmlBody = (await missingHtmlRes.json()) as {
      ok: boolean;
      message: string;
    };
    expect(missingHtmlBody.ok).toBe(false);
    expect(missingHtmlBody.message).toMatch(/[\u4e00-\u9fa5]/);
    expect(missingHtmlBody.message).toContain("HTML");

    // 2. 非法 mode -> 中文 400
    const invalidModeRes = await legacyAuditPostRoute(
      makeReq("http://localhost/api/audit", {
        method: "POST",
        token: adminToken,
        body: { mode: "unsupported-mode" },
      })
    );
    expect(invalidModeRes.status).toBe(400);
    const invalidModeBody = (await invalidModeRes.json()) as {
      message: string;
    };
    expect(invalidModeBody.message).toMatch(/[\u4e00-\u9fa5]/);
    expect(invalidModeBody.message).toContain("不支持的审计模式");

    // 3. 不存在的 tenantId -> 中文 404（非英文 "Tenant ... not found."）
    const missingTenantRes = await legacyAuditPostRoute(
      makeReq("http://localhost/api/audit", {
        method: "POST",
        token: adminToken,
        body: { mode: "tenant", tenantId: "nonexistent-site" },
      })
    );
    expect(missingTenantRes.status).toBe(404);
    const missingTenantBody = (await missingTenantRes.json()) as {
      ok: boolean;
      message: string;
    };
    expect(missingTenantBody.ok).toBe(false);
    expect(missingTenantBody.message).toMatch(/[\u4e00-\u9fa5]/);
    expect(missingTenantBody.message).not.toContain("not found");
  });
});
