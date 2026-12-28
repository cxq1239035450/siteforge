/**
 * @file Wave 4（Stage 4 + Stage 5：WP-12、WP-13、WP-14、WP-15）端到端独立验收测试
 * @description 覆盖 docs/SITE-BUILD-IMPLEMENTATION-PLAN.md 第 4、5 节第四、五阶段全部验收条款：
 * - WP-12：visual-review.json 通过 VisualReviewReportSchema 校验并纳入 candidateRevision、
 *   生产构建浏览器实测配置与改图额外路由提取、routeVisualIssueToOwner 与 DEFAULT_FIXERS 覆盖全部 5 类返工路由、
 *   evaluateCandidateLighthouseBudget 校验 LCP/CLS/无障碍预算并在缺失外部 CLI 时优雅降级 skipped；
 * - WP-13：门禁与评分严格解耦（gate_passed: true 且 totalScore < 85 仍 deliverable: true；任意未关闭阻断项绝不可交付）、
 *   evaluateTemplateFeel 模板感维度惩罚连续重复区块/雷同摘要/空泛首屏标题/高 SVG 图库占比、
 *   POST/PATCH /api/admin/sites/[slug]/build-versions 人工复核权限隔离（租户 403）与 |gap| > 5 规则补强清单、
 *   租户级持久化 quality-ratchet.json 底线在返工导致单维度跌破时强制回滚（即使问题数下降）；
 * - WP-14：executeDeliverableCliFlow 串联 readiness -> build -> manifest -> verify -> delivery-report.json
 *   且 not-ready 快速失败、发布后 guardLiveRelease 核验 HTTPS/canonical/robots/sitemap/询盘 E2E、
 *   未确认邮件一律标为 unconfirmed（绝不标 delivered）、模拟询盘 HTTP 500 默认自动原子回滚至上一版本（无需 SITEFORGE_AUTO_ROLLBACK=1）；
 * - WP-15：5 次连续 long_term 对话微调写入 tenants/<id>/brief/preferences.json 且在 AGT-02 & AGT-04 重建后 100% 保留（one_time 不泄漏）、
 *   企图删除 RfqInquiryFormBlock 的对话/结构补丁被显式拒因拦截且不污染已保存站点、
 *   Design Studio 单槽位重做/锁定解锁/原图与派生对比/补拍清单导出/其余页面零改动及租户 403 边界、
 *   forge-build.ts / forge-scaffold.ts 消费只读 media-plan.json 并拒绝任意外部图片 URL 与 forge-locks.json 篡改。
 */
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CreateSiteFromDossierInputSchema,
  DeliveryReportSchema,
  EnterpriseDossierSchema,
  MediaPlanSchema,
  VisualReviewReportSchema,
  buildMediaSlotKey,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type SiteBuildRun,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import {
  materializeForgeScaffold,
  scanForgeSecurityAndFacts,
  validateForgeDiffAgainstLocks,
  verifyForgeLocks,
} from "../packages/generator/src/forge-scaffold";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  GET as getBuildVersions,
  PATCH as patchBuildVersions,
  POST as postBuildVersions,
} from "../apps/platform/src/app/api/admin/sites/[slug]/build-versions/route";
import {
  GET as getDesignStudio,
  POST as postDesignStudio,
  PUT as putDesignStudio,
} from "../apps/platform/src/app/api/admin/sites/[slug]/design-studio/route";
import {
  authenticateAccount,
  createTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";
import { runBrandCopywriter } from "../apps/platform/src/lib/brand-copywriter-agent";
import {
  BUILD_STAGE_ARTIFACT_FILES,
  buildFiles,
  candidateRevision,
  writeJson,
} from "../apps/platform/src/lib/build-files";
import { verifyCandidate } from "../apps/platform/src/lib/build-versions";
import { buildForgeMediaPlanBrief } from "../apps/platform/src/lib/forge-build";
import { evaluateCandidateLighthouseBudget } from "../apps/platform/src/lib/lighthouse-budget";
import {
  autoRollbackEnabled,
  formatLiveCheckSummary,
  formatLiveMailLabel,
  guardLiveRelease,
  inspectLive,
  liveTarget,
  type LiveTransport,
} from "../apps/platform/src/lib/live-check";
import {
  checkQualityRatchet,
  computeCalibrationGap,
  readQualityRatchet,
  updateQualityRatchet,
} from "../apps/platform/src/lib/quality-ratchet";
import { deployment } from "../apps/platform/src/lib/release-store";
import {
  DEFAULT_FIXERS,
  runSiteBuild,
} from "../apps/platform/src/lib/site-build-orchestrator";
import { evaluateSiteQuality } from "../apps/platform/src/lib/site-designer-skill";
import { optimizeSite } from "../apps/platform/src/lib/site-optimizer";
import { evaluateTemplateFeel } from "../apps/platform/src/lib/storefront-score";
import {
  applyLongTermPreferences,
  buildAgentPreferencePromptContext,
  getLongTermPreferences,
  readTenantPreferences,
  resolveCanonicalPreferencesPath,
} from "../apps/platform/src/lib/tenant-preferences";
import { loadPublishedSite } from "../apps/platform/src/lib/tenant-store";
import {
  VISUAL_REVIEW_ARTIFACT_FILE,
  buildVisualReviewArtifact,
  parseBrowserReportToFindings,
  resolveExtraMediaRoutes,
  resolveInLoopBrowserConfig,
  routeVisualIssueToOwner,
} from "../apps/platform/src/lib/visual-critic";
import { executeDeliverableCliFlow } from "../tools/site-build";

const REPO_ROOT = resolve(__dirname, "..");
const generatorRequire = createRequire(
  resolve(REPO_ROOT, "packages/generator/package.json")
);
const sharp = generatorRequire("sharp") as typeof import("sharp");

/** 计算缓冲区 SHA-256 摘要，用于校验媒体与复核记录指纹。 */
function sha256Buf(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex");
}

/** 使用 sharp 生成真实的高分辨率 PNG 位图用于实拍池与派生测试。 */
async function createRealPng(
  outputPath: string,
  width = 1200,
  height = 800,
  color: { r: number; g: number; b: number } = { r: 24, g: 64, b: 112 }
): Promise<Buffer> {
  mkdirSync(resolve(outputPath, ".."), { recursive: true });
  const buf = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: color,
    },
  })
    .png()
    .toBuffer();
  writeFileSync(outputPath, buf);
  return buf;
}

/** 构造最小但事实完备、可完整通过门禁的工业 B2B 租户档案与蓝图。 */
async function createCleanIndustrialFixture(
  root: string,
  slug: string,
  options: {
    brandEn?: string;
    domain?: string;
    sparseForLowScore?: boolean;
    extraProductMissingPhoto?: boolean;
  } = {}
): Promise<{
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
  imageBuf: Buffer;
}> {
  const paths = resolveTenantWorkspacePaths(root, slug);
  const imgPath = join(paths.rawMediaDir, "press.png");
  const img2Path = join(paths.rawMediaDir, "spindle.png");
  const imageBuf = await createRealPng(imgPath, 1200, 800, { r: 20, g: 58, b: 96 });
  const image2Buf = await createRealPng(img2Path, 1200, 800, { r: 44, g: 82, b: 110 });
  mkdirSync(paths.sitePublicMediaDir, { recursive: true });
  writeFileSync(join(paths.sitePublicMediaDir, "press.png"), imageBuf);
  writeFileSync(join(paths.sitePublicMediaDir, "spindle.png"), image2Buf);

  const document = Buffer.from(
    "Press P4, stainless housing, 240 mm bed, 400W, spindle S9 18000 rpm, tooling according to route sheet."
  );
  mkdirSync(join(paths.rawDir, "materials"), { recursive: true });
  writeFileSync(join(paths.rawDir, "materials", "drawings.txt"), document);

  const verifiedSource = "drawings.txt#P4";
  const photo = {
    verifiedSource,
    path: "/media/press.png",
    width: 1200,
    height: 800,
    isHero: true,
    provenance: "original" as const,
    alt: { en: "Benchtop assembly press table and tooling mounts" },
  };
  const photo2 = {
    verifiedSource,
    path: "/media/spindle.png",
    width: 1200,
    height: 800,
    isHero: true,
    provenance: "original" as const,
    alt: { en: "High-speed precision spindle housing S9" },
  };

  const product1 = {
    slug: "press-p4",
    sku: "P-4",
    names: { en: "Benchtop Assembly Press P-4" },
    categorySlug: "presses",
    summaries: {
      en: "A 240 mm stainless mounting bed and 400W drive engineered for compact fixture work cells.",
    },
    attributes: [],
    applications: ["Fixture Assembly"],
    mediaAssets: [photo],
    verifiedSource,
    specs: [
      { key: "width", label: { en: "Bed width" }, value: "240", unit: "mm", verifiedSource },
      { key: "power", label: { en: "Rated power" }, value: "400", unit: "W", verifiedSource },
    ],
    faqs: [
      {
        question: { en: "What is the bed width of P-4?" },
        answer: { en: "The mounting surface measures 240 mm across the stainless bed." },
        verifiedSource,
      },
      {
        question: { en: "What power rating does the drive provide?" },
        answer: { en: "The benchtop drive operates at a rated 400W output." },
        verifiedSource,
      },
    ],
  };

  const products: EnterpriseDossier["products"] = [product1];
  if (options.extraProductMissingPhoto) {
    products.push({
      slug: "spindle-s9",
      sku: "S-9",
      names: { en: "Precision Spindle Module S-9" },
      categorySlug: "presses",
      summaries: {
        en: "High-rigidity 18000 rpm spindle assembly built for repeatable CNC bore finishing.",
      },
      attributes: [],
      applications: ["CNC Finishing"],
      mediaAssets: [],
      verifiedSource,
      specs: [
        { key: "speed", label: { en: "Max speed" }, value: "18000", unit: "rpm", verifiedSource },
      ],
      faqs: [
        {
          question: { en: "What is the maximum speed of S-9?" },
          answer: { en: "S-9 runs up to 18000 rpm under route-sheet testing." },
          verifiedSource,
        },
      ],
    });
  }

  const dossier = EnterpriseDossierSchema.parse({
    tenantId: slug,
    brandName: { en: options.brandEn ?? "Line Precision Tools" },
    legalName: "Line Precision Tools Ltd.",
    locales: ["en"],
    defaultLocale: "en",
    domain: options.domain ?? "https://press.example",
    industry: "industrial",
    ...(options.sparseForLowScore ? {} : { heroMedia: photo }),
    ...(options.sparseForLowScore ? {} : { factoryMedia: [photo2] }),
    contact: {
      email: "inquiry@press.example",
      phone: "+86-755-82100001",
      addresses: [
        {
          label: "HQ",
          countryCode: "CN",
          fullAddress: { en: "No. 12 Precision Avenue, Shenzhen" },
        },
      ],
    },
    valueProposition: {
      headline: { en: "Benchtop Assembly Presses for Compact Work Cells" },
      subheadline: {
        en: "Verify 240 mm bed geometry and 400W output directly against route-sheet specs.",
      },
    },
    trustSignals: options.sparseForLowScore
      ? { certifications: [], factoryMetrics: [], clientRegions: [] }
      : {
          certifications: ["ISO 9001:2015"],
          factoryMetrics: [
            {
              key: "bed",
              label: { en: "Bed Width" },
              value: "240",
              unit: "mm",
              verifiedSource,
            },
          ],
          clientRegions: ["DE", "US"],
        },
    ...(options.sparseForLowScore
      ? {}
      : {
          processSteps: [
            "Confirm mounting geometry",
            "Inspect stainless housing",
            "Run 400W load test",
          ].map((title) => ({
            title: { en: title },
            description: { en: `${title} using the verified route sheet.` },
            verifiedSource,
          })),
        }),
    categories: [
      {
        slug: "presses",
        names: { en: "Assembly Presses" },
        descriptions: { en: "Powered benchtop presses with traceable tooling data." },
      },
    ],
    products,
  });

  const blueprint = await new IngestorEngine().buildTemplateBlueprint({
    baseTemplateId: "b2b-industrial-payload-v2",
  });
  Object.assign(blueprint.designTokens, {
    primaryColor: "#102030",
    accentColor: "#172554",
    textColor: "#111827",
    surfaceColor: "#FFFFFF",
  });

  writeJson(join(paths.dossierDir, "catalog-review.json"), {
    documents: { "drawings.txt": sha256Buf(document) },
    contact: dossier.contact,
    partnerBrands: [],
    products: products.map((p) => ({
      ...p,
      source: verifiedSource,
      category: "presses",
      review: "",
      images: p.mediaAssets.map((m) => ({
        path: m.path,
        source: verifiedSource,
        sha256: sha256Buf(imageBuf),
      })),
    })),
  });
  writeJson(paths.dossierFile, dossier);
  writeJson(paths.blueprintFile, blueprint);

  return { dossier, blueprint, imageBuf };
}

/** 构造与候选真实 site.json 指纹精确匹配的模拟 Playwright 验收报告。 */
function writePassingBrowserProof(root: string, slug: string, runId: string) {
  const files = buildFiles(root, slug, runId);
  const content = readFileSync(files.candidate.siteCompiledJsonFile);
  const site = JSON.parse(content.toString("utf8")) as CompiledTenantSite;
  const productPages = site.pages.filter((p) => p.pageType === "product-detail").length;
  const proof = {
    run_id: runId,
    tenantId: slug,
    siteHash: sha256Buf(content),
    passed: true,
    buildMode: "production",
    ssr: {
      expected: site.pages.length,
      checked: site.pages.length,
      products: productPages,
      anchors: site.pages.length * 3,
      forms: site.pages.length,
      images: 1,
      anonymous_checks: 2,
      passed: true,
      errors: [],
    },
    runs: [
      [375, 812],
      [1440, 900],
    ].map(([width, height]) => ({
      width,
      height,
      locale: site.defaultLocale,
      passed: true,
      inquiry: { prefilled: true, submitted: true },
      pages: ["home", "category", "detail", "contact"].map((kind) => ({
        kind,
        headerHeight: 64,
        overflow: 0,
        clippedCards: [],
        clippedFacts: [],
        brokenImages: [],
        cropped: [],
        wrappedCodes: [],
        contrastFailures: [],
        headerOverlaps: [],
        placeholder: false,
      })),
    })),
  };
  const file = join(files.candidate.artifactsDir, "storefront.json");
  writeJson(file, proof);
  return { file, proof };
}

/** 构造带鉴权头的模拟 NextRequest。 */
function makeAdminRequest(
  url: string,
  token: string | undefined,
  method: "GET" | "POST" | "PUT" | "PATCH" = "GET",
  body?: unknown
): NextRequest {
  return new Request(url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as unknown as NextRequest;
}

describe("Wave 4 (WP-12 ~ WP-15) 独立验收测试", () => {
  let root: string;
  let adminToken: string;
  let tenantToken: string;
  const slug = "demo-industrial";

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "sf-wp12-15-"));
    mkdirSync(join(root, "workspaces"), { recursive: true });
    vi.stubEnv("SITEFORGE_ROOT", root);
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    vi.stubEnv("SITEFORGE_REDIS_URL", "");
    vi.stubEnv("AGENT_PROVIDER", "");
    vi.stubEnv("MASTRA_API_URL", "");
    vi.stubEnv("SITEFORGE_LIGHTHOUSE_CLI", "");
    vi.stubEnv("SITEFORGE_AUTH_SECRET", "wp12-15-test-secret-2026");
    const password = randomUUID();
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", password);
    vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", password);
    adminToken = authenticateAccount("admin", password).access_token;
    tenantToken = authenticateAccount("demo_operator", password).access_token;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // WP-12: 自动浏览器实测、Lighthouse 预算与 5 类定向返工
  // ═══════════════════════════════════════════════════════════════════════════
  describe("WP-12：自动浏览器实测、视觉报告落盘、5 类定向返工与 Lighthouse 预算", () => {
    it("visual-review.json 严格符合 VisualReviewReportSchema 并纳入 candidateRevision（而 delivery-report.json 不破坏哈希）", async () => {
      expect(BUILD_STAGE_ARTIFACT_FILES).toContain(VISUAL_REVIEW_ARTIFACT_FILE);
      expect(BUILD_STAGE_ARTIFACT_FILES).not.toContain("delivery-report.json");

      const { dossier, blueprint } = await createCleanIndustrialFixture(root, slug);
      const res = await runSiteBuild({
        workspaceRoot: root,
        slug,
        mode: "rebuild",
        source: "admin",
        dossier,
        collectReference: async () => ({ blueprint, summary: "WP-12 测试蓝图" }),
        control: { actor: "admin" },
      });

      const files = buildFiles(root, slug, res.run.run_id);
      expect(existsSync(files.visualReview)).toBe(true);
      const parsedReview = VisualReviewReportSchema.parse(
        JSON.parse(readFileSync(files.visualReview, "utf8"))
      );
      expect(parsedReview.tenant_id).toBe(slug);
      expect(parsedReview.build_run_id).toBe(res.run.run_id);
      expect(parsedReview.viewports_checked).toEqual(expect.arrayContaining(["1440x900", "375x812"]));

      const baseHash = candidateRevision(files.candidate);
      expect(baseHash).toBe(res.run.candidate_hash);

      // 落盘 post-build delivery-report.json 不得改变 candidateRevision
      writeJson(files.deliveryReport, { probe: "post-build" });
      expect(candidateRevision(files.candidate)).toBe(baseHash);

      // 篡改 visual-review.json 必须改变 candidateRevision 并在 verifyCandidate 中被拦截
      writeJson(files.visualReview, { ...parsedReview, passed: !parsedReview.passed });
      expect(candidateRevision(files.candidate)).not.toBe(baseHash);
      expect(() => verifyCandidate(slug, res.run.run_id)).toThrow("候选文件已变化");
    });

    it("生产构建 browser-check 配置、改图 extra-routes 自动提取与 DOM 报告解析", () => {
      // 1. 生产构建地址优先触发 buildMode: "production"
      const prodCfg = resolveInLoopBrowserConfig({
        productionBuildUrl: "http://127.0.0.1:4123",
      });
      expect(prodCfg.enabled).toBe(true);
      expect(prodCfg.buildMode).toBe("production");
      expect(prodCfg.port).toBe("4123");

      // 2. 显式禁用开关生效
      vi.stubEnv("SITEFORGE_IN_LOOP_BROWSER", "0");
      expect(resolveInLoopBrowserConfig({ productionBuildUrl: "http://127.0.0.1:4123" }).enabled).toBe(false);
      vi.stubEnv("SITEFORGE_IN_LOOP_BROWSER", "1");
      vi.stubEnv("SITEFORGE_VERIFY_MODE", "production");
      const envCfg = resolveInLoopBrowserConfig({ port: "4200" });
      expect(envCfg.enabled).toBe(true);
      expect(envCfg.buildMode).toBe("production");

      // 3. resolveExtraMediaRoutes 仅收集改图/派生路由并过滤非法路径穿越
      const buildDir = join(root, "mock-build-dir");
      mkdirSync(buildDir, { recursive: true });
      writeJson(join(buildDir, "media-bindings.json"), {
        bindings: [
          { route: "/en", action: "derive", desktop: { src: "/media/derived/hero.webp" } },
          { route: "/en/products/press-p4", action: "generate-illustration" },
          { route: "/en/about", action: "reuse" },
          { route: "/en/../secret", action: "derive" },
        ],
      });
      const extraRoutes = resolveExtraMediaRoutes(buildDir);
      expect(extraRoutes).toEqual(["/en", "/en/products/press-p4"]);

      // 4. parseBrowserReportToFindings 完整解析 buildMode、screenshots 与路由化 findings
      const parsed = parseBrowserReportToFindings({
        passed: false,
        buildMode: "production",
        extraMediaRoutes: ["/en/products/press-p4"],
        runs: [
          {
            locale: "en",
            width: 375,
            height: 812,
            passed: false,
            pages: [
              {
                kind: "detail",
                path: "/en/products/press-p4",
                screenshotFile: "en-375-detail.png",
                blockIds: ["hero-1", "rfq-1"],
                modifiedMediaRoute: true,
                cropped: ["/media/press.png"],
                headerOverlaps: [{ a: "nav", b: "lang", overlapPx: 14 }],
              },
            ],
          },
        ],
      });
      expect(parsed.valid).toBe(true);
      expect(parsed.buildMode).toBe("production");
      expect(parsed.screenshots).toHaveLength(1);
      expect(parsed.screenshots[0].block_ids).toEqual(["hero-1", "rfq-1"]);
      expect(parsed.screenshots[0].modified_media_route).toBe(true);
      expect(parsed.findings.map((f) => f.code)).toEqual(
        expect.arrayContaining(["visual-image-crop", "visual-header-overlap"])
      );
      expect(parsed.findings.find((f) => f.code === "visual-image-crop")?.owner).toBe(
        "media-art-director-agent"
      );
      expect(parsed.findings.find((f) => f.code === "visual-header-overlap")?.owner).toBe(
        "site-architect-agent"
      );
    });

    it("routeVisualIssueToOwner 与 DEFAULT_FIXERS 完整覆盖 WP-12 全部 5 类视觉/门禁返工路由", async () => {
      // 1. SKU / 实拍出处不符
      const r1 = routeVisualIssueToOwner("visual-sku-mismatch");
      expect(r1.category).toBe("sku-provenance");
      expect(r1.owners).toEqual(expect.arrayContaining(["fact-dossier-agent", "media-art-director-agent"]));
      expect(r1.autoFix).toBe(true);

      // 2. 主体裁切 / 变形
      const r2 = routeVisualIssueToOwner("visual-image-crop");
      expect(r2.category).toBe("subject-crop");
      expect(r2.owners).toEqual(expect.arrayContaining(["media-art-director-agent", "ui-forge-agent"]));
      expect(r2.autoFix).toBe(true);

      // 3. 标题压图 / 按钮遮挡 / 手机首屏不可用
      const r3 = routeVisualIssueToOwner("visual-mobile-hero-broken");
      expect(r3.category).toBe("layout-occlusion");
      expect(r3.owners).toEqual(expect.arrayContaining(["site-architect-agent", "ui-forge-agent"]));
      expect(r3.autoFix).toBe(true);

      // 4. 行业判断错误
      const r4 = routeVisualIssueToOwner("visual-industry-mismatch");
      expect(r4.category).toBe("industry-mismatch");
      expect(r4.owners).toEqual(
        expect.arrayContaining(["fact-dossier-agent", "brand-copywriter-agent", "site-architect-agent"])
      );
      expect(r4.autoFix).toBe(true);

      // 5. 已禁用区块被重新加入
      const r5 = routeVisualIssueToOwner("visual-forbidden-block");
      expect(r5.category).toBe("forbidden-block");
      expect(r5.owner).toBe("ui-forge-agent");
      expect(r5.autoFix).toBe(true);

      // 验证 DEFAULT_FIXERS 对 5 类问题执行真实定向返工（不盲目强制 cutout，准确剔除禁用区块并调整布局）
      const { dossier, blueprint } = await createCleanIndustrialFixture(root, slug);
      blueprint.designTokens.heroVariant = "banner";
      blueprint.designTokens.mediaFrame = "edge-to-edge";
      blueprint.designTokens.density = "compact";
      blueprint.pageLayouts[0].sections.push("BrandLogoWallBlock");
      blueprint.customBlocks = [
        {
          id: "forbidden-custom-1",
          pageType: "home",
          blockType: "BrandLogoWallBlock",
          insertAfter: "HeroMetricsBlock",
        },
      ];
      const ctx = {
        dossier,
        blueprint,
        paths: resolveTenantWorkspacePaths(root, slug),
        site: new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint),
      };

      const cropActions = await DEFAULT_FIXERS["ui-forge-agent"]!(ctx, [
        {
          id: "f-crop",
          code: "visual-image-crop",
          owner: "ui-forge-agent",
          severity: "blocker",
          status: "blocked",
          resolution: "open",
          message: "产品图裁切异常",
          auto_fix: true,
        },
      ]);
      expect(cropActions).toContain("rework-media-frame");
      expect(blueprint.designTokens.mediaFrame).toBe("framed-border");

      const occlusionActions = await DEFAULT_FIXERS["ui-forge-agent"]!(ctx, [
        {
          id: "f-occ",
          code: "visual-mobile-hero-broken",
          owner: "ui-forge-agent",
          severity: "blocker",
          status: "blocked",
          resolution: "open",
          message: "手机首屏标题压图与按钮遮挡",
          auto_fix: true,
        },
      ]);
      expect(occlusionActions).toContain("rework-layout-occlusion");
      expect(blueprint.designTokens.heroVariant).toBe("split");
      expect(blueprint.designTokens.density).toBe("balanced");

      const forbiddenActions = await DEFAULT_FIXERS["ui-forge-agent"]!(ctx, [
        {
          id: "f-forbid",
          code: "visual-forbidden-block",
          owner: "ui-forge-agent",
          severity: "blocker",
          status: "blocked",
          resolution: "open",
          evidence: "BrandLogoWallBlock",
          message: "已禁用区块 BrandLogoWallBlock 被重新加入首页",
          auto_fix: true,
        },
      ]);
      expect(forbiddenActions.some((a) => a.startsWith("prune-forbidden-blocks:"))).toBe(true);
      expect(blueprint.pageLayouts[0].sections).not.toContain("BrandLogoWallBlock");
      expect(blueprint.customBlocks).toHaveLength(0);
      expect(blueprint.hiddenBlocks).toContain("BrandLogoWallBlock");

      // 验证 visual-review 产物构建对 5 类问题准确落盘 category 与 close_condition
      const reviewArtifact = buildVisualReviewArtifact({
        tenantId: slug,
        buildRunId: randomUUID(),
        buildMode: "production",
        localesChecked: ["en"],
        pagesChecked: ["/en"],
        screenshots: [],
        findings: [
          {
            id: "i1",
            code: "visual-sku-mismatch",
            owner: "media-art-director-agent",
            severity: "blocker",
            status: "blocked",
            resolution: "open",
            message: "SKU 与图片出处不符",
            auto_fix: true,
          },
          {
            id: "i4",
            code: "visual-industry-mismatch",
            owner: "brand-copywriter-agent",
            severity: "blocker",
            status: "blocked",
            resolution: "open",
            message: "行业错位",
            auto_fix: true,
          },
        ],
        browserChecked: true,
        browserPassed: false,
      });
      expect(reviewArtifact.passed).toBe(false);
      expect(reviewArtifact.issues.map((i) => i.category)).toEqual([
        "sku-provenance",
        "industry-mismatch",
      ]);
    });

    it("evaluateCandidateLighthouseBudget 校验 LCP/CLS/无障碍预算，并在无外部 CLI 时优雅降级为 skipped", async () => {
      const passing = await evaluateCandidateLighthouseBudget({
        targetUrl: "http://127.0.0.1:4100/preview/demo/run/en",
        rawLhr: {
          finalUrl: "http://127.0.0.1:4100/preview/demo/run/en",
          audits: {
            "largest-contentful-paint": { numericValue: 1850 },
            "cumulative-layout-shift": { numericValue: 0.03 },
          },
          categories: { accessibility: { score: 0.96 } },
        },
      });
      expect(passing.status).toBe("passed");
      expect(passing.failures).toEqual([]);
      expect(passing.lcp_ms).toBe(1850);
      expect(passing.cls).toBe(0.03);
      expect(passing.accessibility).toBe(96);

      const failing = await evaluateCandidateLighthouseBudget({
        targetUrl: "http://127.0.0.1:4100/preview/demo/run/en",
        rawLhr: {
          finalUrl: "http://127.0.0.1:4100/preview/demo/run/en",
          audits: {
            "largest-contentful-paint": { numericValue: 3400 },
            "cumulative-layout-shift": { numericValue: 0.24 },
          },
          categories: { accessibility: { score: 0.72 } },
        },
      });
      expect(failing.status).toBe("failed");
      expect(failing.failures).toHaveLength(3);

      // 未配置 SITEFORGE_LIGHTHOUSE_CLI 时必须优雅返回 skipped，不抛错
      vi.stubEnv("SITEFORGE_LIGHTHOUSE_CLI", "");
      const skipped = await evaluateCandidateLighthouseBudget({
        targetUrl: "http://127.0.0.1:4100/preview/demo/run/en",
      });
      expect(skipped.status).toBe("skipped");
      expect(skipped.failures).toEqual([]);
      expect(skipped.reason).toBeTruthy();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // WP-13: 门禁与评分严格分离、模板感维度、人工复核校准 API 与质量棘轮
  // ═══════════════════════════════════════════════════════════════════════════
  describe("WP-13：门禁/评分严格分离、模板感维度、人工校准 API 与质量棘轮", () => {
    it("严格分离硬门禁与评分：gate_passed=true 且 totalScore<85 仍 deliverable=true；存在任意阻断项绝不可交付", async () => {
      // 稀疏无首页/工厂图 + 第2款产品缺图（保留产品1实拍满足非零实拍硬门禁）-> 评分 < 85 但零硬阻断项
      const { dossier, blueprint } = await createCleanIndustrialFixture(root, slug, {
        sparseForLowScore: true,
        extraProductMissingPhoto: true,
      });
      const compiled = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
      const q = evaluateSiteQuality({ dossier, blueprint, site: compiled, workspaceRoot: root });
      expect(q.totalScore).toBeLessThan(85);
      const scoreFinding = q.findings.find((f) => f.code === "quality-score");
      expect(scoreFinding).toBeDefined();
      expect(scoreFinding?.severity).toBe("warning");
      expect(scoreFinding?.status).toBe("review");

      const built = await runSiteBuild({
        workspaceRoot: root,
        slug,
        mode: "rebuild",
        source: "admin",
        dossier,
        collectReference: async () => ({ blueprint, summary: "低分零阻断测试蓝图" }),
        control: { actor: "admin" },
      });
      expect(built.run.quality.total_score).toBeLessThan(85);

      // 写入通过的浏览器实测证明后，verifyCandidate 必须以硬门禁为准判为 deliverable: true
      writePassingBrowserProof(root, slug, built.run.run_id);
      const verified = verifyCandidate(slug, built.run.run_id);
      expect(verified.quality.total_score).toBeLessThan(85);
      expect(verified.gate_passed).toBe(true);
      expect(verified.outcome).toBe("deliverable");
      expect(verified.quality.deliverable).toBe(true);

      // 反向验证：即使高分站点存在任意未关闭阻断项（例如未通过浏览器检查），也绝不可交付
      const richSlug = "rich-blocked-site";
      const rich = await createCleanIndustrialFixture(root, richSlug);
      const richBuilt = await runSiteBuild({
        workspaceRoot: root,
        slug: richSlug,
        mode: "rebuild",
        source: "admin",
        dossier: rich.dossier,
        collectReference: async () => ({ blueprint: rich.blueprint, summary: "高分阻断测试蓝图" }),
        control: { actor: "admin" },
      });
      // 不写通过浏览器证明，并验证未通过硬门禁时绝不放行
      const blockedVerified = verifyCandidate(richSlug, richBuilt.run.run_id);
      expect(blockedVerified.gate_passed).toBe(false);
      expect(blockedVerified.outcome).toBe("blocked");
      expect(blockedVerified.quality.deliverable).toBe(false);
    });

    it("evaluateTemplateFeel 模板感维度准确惩罚连续重复区块、雷同卡片摘要、空泛首屏标题与高 SVG/图库占比", async () => {
      const { dossier, blueprint } = await createCleanIndustrialFixture(root, slug);
      const cleanSite = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
      const cleanFeel = evaluateTemplateFeel(dossier, cleanSite);
      expect(cleanFeel.score).toBe(100);
      expect(cleanFeel.repeated_consecutive_blocks).toBe(0);
      expect(cleanFeel.homogeneous_card_summaries).toBe(0);
      expect(cleanFeel.generic_hero_headlines).toBe(0);
      expect(cleanFeel.deductions).toEqual([]);

      // 注入 4 类模板感缺陷
      const templatedDossier: EnterpriseDossier = structuredClone(dossier);
      templatedDossier.products.push({
        ...structuredClone(dossier.products[0]),
        slug: "press-p5",
        sku: "P-5",
        names: { en: "Benchtop Assembly Press P-5" },
        // 去除款号和商品名后与 P-4 完全撞文
        summaries: {
          en: "A 240 mm stainless mounting bed and 400W drive engineered for compact fixture work cells.",
        },
        mediaAssets: [
          {
            path: "/media/diagram.svg",
            provenance: "generated",
            alt: { en: "Illustration diagram" },
          },
        ],
      });
      templatedDossier.heroMedia = {
        path: "https://images.unsplash.com/photo-stock-sample",
        provenance: "unknown",
        alt: { en: "Stock hero" },
      };

      const templatedSite: CompiledTenantSite = structuredClone(cleanSite);
      const home = templatedSite.pages.find((p) => p.pageType === "home")!;
      const hero = home.blocks.find((b) => b.blockType === "HeroMetricsBlock")!;
      hero.props = { ...hero.props, headline: "Welcome to our company" };
      // 插入连续重复区块
      home.blocks.splice(1, 0, structuredClone(home.blocks[1]));

      const badFeel = evaluateTemplateFeel(templatedDossier, templatedSite);
      expect(badFeel.score).toBeLessThan(60);
      expect(badFeel.repeated_consecutive_blocks).toBeGreaterThanOrEqual(1);
      expect(badFeel.homogeneous_card_summaries).toBeGreaterThanOrEqual(1);
      expect(badFeel.generic_hero_headlines).toBeGreaterThanOrEqual(1);
      expect(badFeel.stock_or_svg_heavy_ratio).toBeGreaterThan(0.25);
      expect(badFeel.deductions.length).toBeGreaterThanOrEqual(4);

      const quality = evaluateSiteQuality({
        dossier: templatedDossier,
        blueprint,
        site: templatedSite,
        workspaceRoot: root,
      });
      expect(quality.dimensionScores?.templateFeel).toBe(badFeel.score);
      expect(quality.templateFeel?.score).toBe(badFeel.score);
    });

    it("POST/PATCH /api/admin/sites/[slug]/build-versions (record_human_review) 强制租户 403、落盘人工复核并输出 |gap|>5 补强清单", async () => {
      const { dossier, blueprint } = await createCleanIndustrialFixture(root, slug);
      const built = await runSiteBuild({
        workspaceRoot: root,
        slug,
        mode: "rebuild",
        source: "admin",
        dossier,
        collectReference: async () => ({ blueprint, summary: "人工复核校准测试蓝图" }),
        control: { actor: "admin" },
      });
      const runId = built.run.run_id;
      const autoScore = built.run.quality.total_score;
      const ctx = { params: Promise.resolve({ slug }) };
      const endpoint = `http://127.0.0.1:3111/api/admin/sites/${slug}/build-versions`;

      // 1. 租户角色提交 POST / PATCH 必须返回 403
      const tenantPost = await postBuildVersions(
        makeAdminRequest(endpoint, tenantToken, "POST", {
          action: "record_human_review",
          run_id: runId,
          score: 70,
          notes: "Tenant should not review",
        }),
        ctx
      );
      expect(tenantPost.status).toBe(403);

      const tenantPatch = await patchBuildVersions(
        makeAdminRequest(endpoint, tenantToken, "PATCH", {
          run_id: runId,
          score: 70,
        }),
        ctx
      );
      expect(tenantPatch.status).toBe(403);

      // 2. 管理员通过 POST 提交与自动分差距 > 5 的人工复核，返回规则补强清单并持久化
      const offScore = Math.max(0, Math.min(100, autoScore >= 20 ? autoScore - 18 : autoScore + 18));
      const adminPost = await postBuildVersions(
        makeAdminRequest(endpoint, adminToken, "POST", {
          action: "record_human_review",
          run_id: runId,
          score: offScore,
          notes: "首屏与模板感存在差距",
          issues: ["首屏信息层级偏弱"],
          dimension_scores: {
            templateFeel: Math.max(0, (built.run.dimension_scores?.templateFeel ?? 100) - 20),
          },
        }),
        ctx
      );
      expect(adminPost.status).toBe(200);
      const postPayload = (await adminPost.json()).data;
      expect(postPayload.human_review.score).toBe(offScore);
      expect(postPayload.calibration.within_tolerance).toBe(false);
      expect(postPayload.calibration.abs_gap).toBeGreaterThan(5);
      expect(postPayload.calibration.rule_hardening_items.length).toBeGreaterThan(0);
      expect(
        postPayload.calibration.dimension_gaps.some(
          (g: { dimension: string; needs_hardening: boolean }) =>
            g.dimension === "templateFeel" && g.needs_hardening
        )
      ).toBe(true);

      // 验证 GET ?run=<id> 持久化可读
      const inspectRes = await getBuildVersions(
        makeAdminRequest(`${endpoint}?run=${runId}`, adminToken, "GET"),
        ctx
      );
      expect(inspectRes.status).toBe(200);
      const inspectData = (await inspectRes.json()).data;
      expect(inspectData.run.human_review.score).toBe(offScore);

      // 3. 管理员通过 PATCH 提交已校准评分（|gap| <= 5），确认 within_tolerance === true
      const calibratedScore = Math.max(0, Math.min(100, autoScore - 2));
      const adminPatch = await patchBuildVersions(
        makeAdminRequest(endpoint, adminToken, "PATCH", {
          action: "record_human_review",
          run_id: runId,
          score: calibratedScore,
          notes: "校准后与人工判断一致",
          issues: [],
          dimension_scores: {
            templateFeel: built.run.dimension_scores?.templateFeel ?? 100,
          },
        }),
        ctx
      );
      expect(adminPatch.status).toBe(200);
      const patchPayload = (await adminPatch.json()).data;
      expect(patchPayload.calibration.abs_gap).toBeLessThanOrEqual(5);
      expect(patchPayload.calibration.within_tolerance).toBe(true);
      expect(patchPayload.calibration.rule_hardening_items).toEqual([]);

      // 直接验证 computeCalibrationGap 对纯分维差距的判定
      const gapReport = computeCalibrationGap(
        88,
        {
          score: 86,
          reviewer: "admin",
          reviewed_at: new Date().toISOString(),
          issues: [],
          dimension_scores: { templateFeel: 70 },
        },
        { templateFeel: 92 }
      );
      expect(gapReport.within_tolerance).toBe(true);
      expect(gapReport.rule_hardening_items.length).toBeGreaterThan(0);
    });

    it("租户级持久化 quality-ratchet.json 底线：返工即便减少问题数，任一维度跌破底线即强制回滚", async () => {
      const { dossier, blueprint } = await createCleanIndustrialFixture(root, slug);
      const paths = resolveTenantWorkspacePaths(root, slug);

      // 1. 先检查纯函数断言
      const baselineFloors = { media: 18, layout: 18, conversion: 17, templateFeel: 95 };
      expect(checkQualityRatchet({ media: 18, layout: 18, conversion: 17, templateFeel: 95 }, baselineFloors)).toEqual(
        []
      );
      const drops = checkQualityRatchet(
        { media: 18, layout: 18, conversion: 17, templateFeel: 80 },
        baselineFloors
      );
      expect(drops).toEqual(["templateFeel: 80 < 底线 95"]);

      // 2. 在租户目录持久化 quality-ratchet.json（设定 templateFeel 底线为 100）
      updateQualityRatchet(paths.artifactsDir, { templateFeel: 100 }, 88);
      expect(readQualityRatchet(paths.artifactsDir)?.floors.templateFeel).toBe(100);

      // 3. 构造一个带可自动修复对比度阻断的蓝图；注入自定义 fixer：它修好了对比度（问题数下降！），但偷偷把首页标题改为空泛套话导致 templateFeel 跌破 100
      const lowContrastBp = structuredClone(blueprint);
      lowContrastBp.designTokens.primaryColor = "#CCCCCC"; // 触发 contrast-primary 自动返工

      const built = await runSiteBuild({
        workspaceRoot: root,
        slug,
        mode: "rebuild",
        source: "admin",
        dossier,
        reworkEnabled: true,
        collectReference: async () => ({ blueprint: lowContrastBp, summary: "质量棘轮拦截测试" }),
        fixers: {
          "ui-forge-agent": ({ dossier: d, blueprint: bp }) => {
            bp.designTokens.primaryColor = "#102030"; // 消除 contrast-primary（问题数下降）
            if (d.valueProposition?.headline) {
              d.valueProposition.headline.en = "Welcome to our company"; // 拉低 templateFeel 跌破底线 100
            }
            return ["fix-contrast-but-hurt-template-feel"];
          },
        },
        control: { actor: "admin" },
      });

      // 返工轮必须因为触碰 quality-ratchet.json 底线而被拒绝并回滚！
      expect(built.run.rework.length).toBeGreaterThanOrEqual(1);
      expect(built.run.rework[0].outcome).toBe("rolled-back");
      // 质量棘轮底线仍保持只升不降（100）
      expect(readQualityRatchet(paths.artifactsDir)?.floors.templateFeel).toBe(100);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // WP-14: 一键交付 CLI 流水线、delivery-report.json 与默认开启的发布后自动原子回滚
  // ═══════════════════════════════════════════════════════════════════════════
  describe("WP-14：一键交付 CLI 流水线与发布后默认自动原子回滚", () => {
    it("executeDeliverableCliFlow 在租户 not-ready 时快速失败返回 exitCode=1 且列出补料清单", async () => {
      const notReadySlug = "unready-tenant";
      const p = resolveTenantWorkspacePaths(root, notReadySlug);
      mkdirSync(p.dossierDir, { recursive: true });
      const minimalDossier = EnterpriseDossierSchema.parse({
        tenantId: notReadySlug,
        brandName: { en: "Unready Co" },
        legalName: "Unready Co Ltd",
        locales: ["en"],
        defaultLocale: "en",
        domain: "https://unready.example",
        contact: { email: "", phone: "", addresses: [] },
        trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
        categories: [],
        products: [],
      });
      writeJson(p.dossierFile, minimalDossier);

      const logs: string[] = [];
      const res = await executeDeliverableCliFlow({
        slug: notReadySlug,
        requireDeliverable: true,
        directBuild: true,
        skipBrowserLaunch: true,
        workspaceRoot: root,
        hooks: { log: (l) => logs.push(l) },
      });
      expect(res.ok).toBe(false);
      expect(res.exitCode).toBe(1);
      expect(res.readiness?.status).toBe("not-ready");
      expect((res.supplementItems?.length ?? 0)).toBeGreaterThan(0);
      expect(res.published).toBe(false);
    });

    it("executeDeliverableCliFlow 完整串联 readiness->build->manifest->verify->publish->delivery-report.json，且未确认邮件绝不标 delivered", async () => {
      const { dossier, blueprint } = await createCleanIndustrialFixture(root, slug, {
        domain: "https://press.example",
      });
      vi.stubEnv("SITEFORGE_LIVE_ORIGINS", JSON.stringify({ [slug]: "https://press.example" }));
      vi.stubEnv("SITEFORGE_PROBE_SECRET", "probe-secret-wp14-test-0123456789abcdef");
      delete process.env.SITEFORGE_AUTO_ROLLBACK;
      expect(autoRollbackEnabled()).toBe(true);

      // 校验所有非 confirmed 邮件状态一律标为 unconfirmed，绝不含 delivered / 已送达
      for (const state of ["accepted", "unconfirmed", "not-configured", "failed"] as const) {
        const labeled = formatLiveMailLabel(state);
        expect(labeled.status).toBe("unconfirmed");
        expect(labeled.label.toLowerCase()).toContain("unconfirmed");
        expect(labeled.label.toLowerCase()).not.toContain("delivered");
        expect(labeled.label).not.toContain("已送达");
      }
      expect(formatLiveMailLabel("confirmed").status).toBe("confirmed");

      const okTransport: LiveTransport = async (url, probe) => {
        const paths = resolveTenantWorkspacePaths(root, slug);
        const activeId = deployment(paths)?.active?.id ?? "";
        const liveSite = loadPublishedSite(slug)!;
        if (probe) {
          return {
            status: 200,
            text: JSON.stringify({
              ok: true,
              release: activeId,
              probe: probe.body.probe_id,
              mail: "accepted",
            }),
          };
        }
        if (url.endsWith("/robots.txt")) {
          return {
            status: 200,
            text: [
              "User-agent: *",
              "Allow: /",
              "User-agent: GPTBot",
              "Disallow: /",
              "Sitemap: https://press.example/sitemap.xml",
            ].join("\n"),
          };
        }
        if (url.endsWith("/sitemap.xml")) {
          const locs = liveSite.pages.map((p) => `<url><loc>${p.canonicalUrl}</loc></url>`).join("");
          return { status: 200, text: `<urlset>${locs}</urlset>` };
        }
        return {
          status: 200,
          release: activeId,
          text: `<!doctype html><html><head><link rel="canonical" href="https://press.example/en"></head><body><h1>OK</h1></body></html>`,
        };
      };

      const resV1 = await executeDeliverableCliFlow({
        slug,
        requireDeliverable: true,
        publish: true,
        directBuild: true,
        skipBrowserLaunch: true,
        workspaceRoot: root,
        hooks: {
          log: () => {},
          runDirectBuild: async (s, actor) =>
            (
              await runSiteBuild({
                workspaceRoot: root,
                slug: s,
                mode: "rebuild",
                source: "admin",
                dossier,
                collectReference: async () => ({ blueprint, summary: "WP-14 v1 构建" }),
                control: { actor },
              })
            ).run,
          verifyCandidateInBrowser: async (s, runId) => {
            writePassingBrowserProof(root, s, runId);
          },
          liveTransport: okTransport,
        },
      });

      expect(resV1.ok).toBe(true);
      expect(resV1.exitCode).toBe(0);
      expect(resV1.gatePassed).toBe(true);
      expect(resV1.deliverable).toBe(true);
      expect(resV1.published).toBe(true);
      expect(resV1.rolledBack).toBe(false);
      expect(resV1.deliveryReportPath && existsSync(resV1.deliveryReportPath)).toBe(true);

      const reportV1 = DeliveryReportSchema.parse(
        JSON.parse(readFileSync(resV1.deliveryReportPath!, "utf8"))
      );
      expect(reportV1.score.reference_only).toBe(true);
      expect(reportV1.gate_passed).toBe(true);
      expect(reportV1.deliverable).toBe(true);
      expect(reportV1.published).toBe(true);
      expect(reportV1.live_check?.ok).toBe(true);
      expect(reportV1.live_check?.inquiry).toBe("verified");
      expect(resV1.liveCheck?.mail_delivery_status).toBe("unconfirmed");
      expect(resV1.liveCheck?.mail_label.toLowerCase()).not.toContain("delivered");
      expect(resV1.liveCheck?.mail_label).not.toContain("已送达");

      // 校验 robots.txt 阻断 OAI-SearchBot 或 Googlebot 时 inspectLive 判定失败
      const badRobotsReport = await inspectLive(liveTarget(root, slug), async (url, probe) => {
        if (url.endsWith("/robots.txt")) {
          return {
            status: 200,
            text: "User-agent: *\nAllow: /\nUser-agent: OAI-SearchBot\nDisallow: /\nSitemap: https://press.example/sitemap.xml",
          };
        }
        return okTransport(url, probe);
      });
      expect(badRobotsReport.ok).toBe(false);
      expect(badRobotsReport.failures.some((f) => f.includes("robots"))).toBe(true);

      // ══ 发布 v2 时模拟询盘 HTTP 500：未设置 SITEFORGE_AUTO_ROLLBACK=1 也默认触发自动原子回滚至 v1 ══
      const v1RunId = resV1.runId!;
      const dossierV2 = structuredClone(dossier);
      dossierV2.brandName.en = "Line Precision Tools V2";
      writeJson(resolveTenantWorkspacePaths(root, slug).dossierFile, dossierV2);

      const failingInquiryTransport: LiveTransport = async (url, probe) => {
        if (probe) {
          return { status: 500, text: JSON.stringify({ ok: false, error: "Internal Server Error" }) };
        }
        return okTransport(url);
      };

      const resV2 = await executeDeliverableCliFlow({
        slug,
        requireDeliverable: true,
        publish: true,
        directBuild: true,
        skipBrowserLaunch: true,
        workspaceRoot: root,
        hooks: {
          log: () => {},
          runDirectBuild: async (s, actor) =>
            (
              await runSiteBuild({
                workspaceRoot: root,
                slug: s,
                mode: "rebuild",
                source: "admin",
                dossier: dossierV2,
                collectReference: async () => ({ blueprint, summary: "WP-14 v2 构建" }),
                control: { actor },
              })
            ).run,
          verifyCandidateInBrowser: async (s, runId) => {
            writePassingBrowserProof(root, s, runId);
          },
          liveTransport: failingInquiryTransport,
        },
      });

      expect(resV2.ok).toBe(false);
      expect(resV2.exitCode).toBe(1);
      expect(resV2.published).toBe(false);
      expect(resV2.rolledBack).toBe(true);
      expect(resV2.liveCheck?.inquiry).toBe("failed");
      expect(resV2.liveCheck?.rollback).toBe("restored");

      // 验证线上发布指针已原子恢复到 v1，对外仍服务 v1 内容
      const paths = resolveTenantWorkspacePaths(root, slug);
      expect(deployment(paths)?.active?.id).toBe(v1RunId);
      expect(loadPublishedSite(slug)?.brandName.en).toBe("Line Precision Tools");

      // 回滚后依然完整落盘符合 DeliveryReportSchema 的 delivery-report.json
      expect(resV2.deliveryReportPath && existsSync(resV2.deliveryReportPath)).toBe(true);
      const reportV2 = DeliveryReportSchema.parse(
        JSON.parse(readFileSync(resV2.deliveryReportPath!, "utf8"))
      );
      expect(reportV2.published).toBe(false);
      expect(reportV2.rolled_back).toBe(true);
      expect(reportV2.live_check?.rollback).toBe("restored");

      // 直接验证 formatLiveCheckSummary 对未确认邮件的诚实表述
      const summary = formatLiveCheckSummary({
        release: v1RunId,
        checked_at: new Date().toISOString(),
        ok: true,
        failures: [],
        inquiry: "verified",
        mail: "accepted",
        rollback: "none",
      });
      expect(summary.mail_delivery_status).toBe("unconfirmed");
      expect(summary.summary).toContain("未确认");
      expect(summary.summary).not.toContain("已送达");

      // 确认 guardLiveRelease 在 SITEFORGE_AUTO_ROLLBACK 未设置时默认启用回滚
      expect(process.env.SITEFORGE_AUTO_ROLLBACK).toBeUndefined();
      expect(autoRollbackEnabled()).toBe(true);
      expect(typeof guardLiveRelease).toBe("function");
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // WP-15: 对话偏好跨重建保留、必选询盘防删、Design Studio 单槽位控制与 Code-Forge 白名单
  // ═══════════════════════════════════════════════════════════════════════════
  describe("WP-15：5 次长期偏好跨重建保留、必选询盘防删除、Design Studio 单槽位重做与 Code-Forge 实拍白名单", () => {
    it("5 次连续 long_term 对话微调写入 tenants/<id>/brief/preferences.json 并在 AGT-02 & AGT-04 重建中 100% 保留，one_time 不泄漏", async () => {
      vi.spyOn(process, "cwd").mockReturnValue(root);
      await createCleanIndustrialFixture(root, slug);

      // 5 次连续 long_term 微调
      const edit1 = await optimizeSite(slug, "第1次微调：主色改深海蓝、强调色改钢蓝", "admin", undefined, {
        scope: "long_term",
        structuredPatch: {
          design_tokens: { primaryColor: "#0F2942", accentColor: "#1D4ED8" },
        },
      });
      expect(edit1.turn.status).toBe("applied");

      const edit2 = await optimizeSite(slug, "第2次微调：首屏改 split、页头改 centered-editorial", "admin", undefined, {
        scope: "long_term",
        structuredPatch: {
          design_tokens: { heroVariant: "split", headerLayout: "centered-editorial" },
        },
      });
      expect(edit2.turn.status).toBe("applied");

      const edit3 = await optimizeSite(slug, "第3次微调：视觉气质改 industrial-grid、密度改 airy", "admin", undefined, {
        scope: "long_term",
        structuredPatch: {
          design_tokens: { surfaceMood: "industrial-grid", density: "airy" },
        },
      });
      expect(edit3.turn.status).toBe("applied");

      const edit4 = await optimizeSite(slug, "第4次微调：品牌语调改工程严谨并统一术语", "admin", undefined, {
        scope: "long_term",
        tone: "严谨工业工程语调，突出可追溯公差",
        copyDirectives: ["避免空泛营销形容词，所有标题直奔参数"],
        terminology: { "fixture work cells": "precision assembly cells" },
        structuredPatch: {
          design_tokens: { typographyMood: "technical-mono" },
        },
      });
      expect(edit4.turn.status).toBe("applied");

      const edit5 = await optimizeSite(slug, "第5次微调：页脚改 minimal-editorial 并记录 IA 偏好与区块变体", "admin", undefined, {
        scope: "long_term",
        iaPreferences: ["首页优先展示规格对照矩阵"],
        structuredPatch: {
          design_tokens: { footerLayout: "minimal-editorial" },
          block_variants: {
            "home:ProductShowcaseGridBlock": { variant: "spec-cards", columns: "3" },
          },
        },
      });
      expect(edit5.turn.status).toBe("applied");

      // 第 6 次：one_time 一次性微调，严禁污染 long_term 或带入重建
      const editOneTime = await optimizeSite(
        slug,
        "一次性测试微调：仅本轮按钮改 pill 与画框改 framed-border",
        "admin",
        undefined,
        {
          scope: "one_time",
          structuredPatch: {
            design_tokens: { buttonStyle: "pill", mediaFrame: "framed-border" },
          },
        }
      );
      expect(editOneTime.turn.status).toBe("applied");

      // 验证权威文件 tenants/<id>/brief/preferences.json 落盘且 long_term vs one_time 隔离
      const canonicalPrefsFile = resolveCanonicalPreferencesPath(root, slug);
      expect(existsSync(canonicalPrefsFile)).toBe(true);
      const storedPrefs = readTenantPreferences(slug, root);
      const lt = getLongTermPreferences(slug, root);
      expect(lt.primaryColor).toBe("#0F2942");
      expect(lt.accentColor).toBe("#1D4ED8");
      expect(lt.heroVariant).toBe("split");
      expect(lt.headerLayout).toBe("centered-editorial");
      expect(lt.surfaceMood).toBe("industrial-grid");
      expect(lt.density).toBe("airy");
      expect(lt.typographyMood).toBe("technical-mono");
      expect(lt.footerLayout).toBe("minimal-editorial");
      expect(lt.tone).toContain("严谨工业工程语调");
      expect(lt.copyDirectives).toContain("避免空泛营销形容词，所有标题直奔参数");
      expect(lt.terminology).toEqual({ "fixture work cells": "precision assembly cells" });
      expect(lt.iaPreferences).toContain("首页优先展示规格对照矩阵");
      expect(lt.blockVariants?.["home:ProductShowcaseGridBlock"]).toMatchObject({
        variant: "spec-cards",
        columns: "3",
      });
      // one_time 字段绝不可写入 long_term
      expect(lt.buttonStyle).toBeUndefined();
      expect(lt.mediaFrame).toBeUndefined();
      expect(storedPrefs.one_off.length).toBeGreaterThanOrEqual(1);

      // 验证 AGT-02 & AGT-04 提示词上下文包含长期偏好且不包含 one_time 备注
      const copyCtx = buildAgentPreferencePromptContext(slug, { workspaceRoot: root, agent: "copywriter" });
      expect(copyCtx).toContain("严谨工业工程语调");
      expect(copyCtx).toContain("precision assembly cells");
      expect(copyCtx).not.toContain("一次性测试微调");

      const archCtx = buildAgentPreferencePromptContext(slug, { workspaceRoot: root, agent: "architect" });
      expect(archCtx).toContain("primaryColor=#0F2942");
      expect(archCtx).toContain("footerLayout=minimal-editorial");
      expect(archCtx).toContain("首页优先展示规格对照矩阵");
      expect(archCtx).not.toContain("一次性测试微调");

      // 执行完整重建模拟：AGT-02 (runBrandCopywriter) + AGT-04 (applyLongTermPreferences)
      const paths = resolveTenantWorkspacePaths(root, slug);
      const freshDossier = EnterpriseDossierSchema.parse(
        JSON.parse(readFileSync(paths.dossierFile, "utf8"))
      );
      const copyRes = await runBrandCopywriter(freshDossier, {
        aiMode: "off",
        workspaceRoot: root,
      });
      expect(copyRes.preferencesApplied).toBeGreaterThanOrEqual(1);
      expect(freshDossier.products[0].summaries.en).toContain("precision assembly cells");

      const freshBlueprint = await new IngestorEngine().buildTemplateBlueprint({
        baseTemplateId: "b2b-industrial-payload-v2",
      });
      freshBlueprint.designTokens.buttonStyle = "solid";
      freshBlueprint.designTokens.mediaFrame = "edge-to-edge";
      const appliedKeys = applyLongTermPreferences(slug, freshBlueprint.designTokens, freshBlueprint, root);
      expect(appliedKeys.length).toBeGreaterThanOrEqual(6);
      expect(freshBlueprint.designTokens.primaryColor).toBe("#0F2942");
      expect(freshBlueprint.designTokens.accentColor).toBe("#1D4ED8");
      expect(freshBlueprint.designTokens.heroVariant).toBe("split");
      expect(freshBlueprint.designTokens.headerLayout).toBe("centered-editorial");
      expect(freshBlueprint.designTokens.surfaceMood).toBe("industrial-grid");
      expect(freshBlueprint.designTokens.density).toBe("airy");
      expect(freshBlueprint.designTokens.typographyMood).toBe("technical-mono");
      expect(freshBlueprint.designTokens.footerLayout).toBe("minimal-editorial");
      expect(freshBlueprint.blockVariants?.["home:ProductShowcaseGridBlock"]).toMatchObject({
        variant: "spec-cards",
        columns: "3",
      });
      // one_time 绝不泄漏进重建结果
      expect(freshBlueprint.designTokens.buttonStyle).toBe("solid");
      expect(freshBlueprint.designTokens.mediaFrame).toBe("edge-to-edge");
    });

    it("企图删除或隐藏必选询盘入口（RfqInquiryFormBlock）的对话/结构补丁被明确拒绝且零污染站点", async () => {
      vi.spyOn(process, "cwd").mockReturnValue(root);
      await createCleanIndustrialFixture(root, slug);
      const paths = resolveTenantWorkspacePaths(root, slug);
      const beforeBlueprintRaw = JSON.stringify(readWorkspaceBlueprint(paths));
      const beforeSiteExists = existsSync(paths.siteCompiledJsonFile);
      const beforeSiteRaw = beforeSiteExists ? readFileSync(paths.siteCompiledJsonFile, "utf8") : null;

      // 1. 通过 structuredPatch 移除 page_layouts 中的 RfqInquiryFormBlock
      const homeLayout = readWorkspaceBlueprint(paths)!.pageLayouts.find((l) => l.pageType === "home")!;
      const rejectLayout = await optimizeSite(
        slug,
        "移除首页询盘表单",
        "admin",
        undefined,
        {
          structuredPatch: {
            page_layouts: [
              {
                pageType: "home",
                sections: homeLayout.sections.filter((s) => s !== "RfqInquiryFormBlock"),
              },
            ],
          },
        }
      );
      expect(rejectLayout.turn.status).toBe("rejected");
      expect(rejectLayout.turn.reply).toMatch(/门禁|阻断|必选|询盘|RfqInquiryFormBlock/);
      expect((rejectLayout.turn.new_hard_issues?.length ?? 0)).toBeGreaterThan(0);

      // 2. 通过 structuredPatch 将 RfqInquiryFormBlock 加入 hidden_blocks
      const rejectHidden = await optimizeSite(
        slug,
        "隐藏询盘入口",
        "admin",
        undefined,
        {
          structuredPatch: {
            hidden_blocks: ["RfqInquiryFormBlock"],
          },
        }
      );
      expect(rejectHidden.turn.status).toBe("rejected");
      expect((rejectHidden.turn.new_hard_issues?.length ?? 0)).toBeGreaterThan(0);

      // 确认蓝图与站点文件 100% 未被污染
      expect(JSON.stringify(readWorkspaceBlueprint(paths))).toBe(beforeBlueprintRaw);
      if (beforeSiteRaw !== null) {
        expect(readFileSync(paths.siteCompiledJsonFile, "utf8")).toBe(beforeSiteRaw);
      }
    });

    it("Design Studio 单槽位重做、锁定/解锁(409)、原图与派生对比、补拍清单导出、其余页面零改动及租户 403 边界", async () => {
      vi.spyOn(process, "cwd").mockReturnValue(root);
      const studioSlug = "studio-wp15";
      const input = CreateSiteFromDossierInputSchema.parse({
        slug: studioSlug,
        brand_en: "Studio WP15 Precision",
        brand_zh: "工坊十五精密",
        legal_name: "Studio WP15 Precision Co., Ltd.",
        domain: "https://studio-wp15.example.com",
        locales: ["en", "zh"],
        default_locale: "en",
        contact_email: "sales@studio-wp15.example.com",
        contact_phone: "+86-755-88885555",
        address_en: "No. 15 Innovation Park, Shenzhen",
        address_zh: "中国深圳市创新园 15 号",
        certifications: ["ISO 9001:2015"],
        initial_product_name_en: "WP15 CNC Grinder",
        initial_product_name_zh: "WP15 数控磨床",
        initial_product_sku: "WP-15",
        initial_specs_markdown: "| Accuracy | 0.005 | mm | spec.pdf#p1 |",
      });
      await createAndProvisionSite(input);

      // 写入两张真实 sharp 实拍图并更新 dossier（1 个产品带实拍，1 个新增产品缺图用于补拍清单导出）
      const paths = resolveTenantWorkspacePaths(root, studioSlug);
      await createRealPng(join(paths.rawMediaDir, "hero-real.png"), 1600, 900, { r: 22, g: 48, b: 84 });
      await createRealPng(join(paths.rawMediaDir, "alt-real.png"), 1600, 900, { r: 30, g: 76, b: 108 });
      writeFileSync(
        join(paths.sitePublicMediaDir, "hero-real.png"),
        readFileSync(join(paths.rawMediaDir, "hero-real.png"))
      );
      writeFileSync(
        join(paths.sitePublicMediaDir, "alt-real.png"),
        readFileSync(join(paths.rawMediaDir, "alt-real.png"))
      );

      const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(paths.dossierFile, "utf8")));
      dossier.heroMedia = {
        path: "/media/hero-real.png",
        width: 1600,
        height: 900,
        isHero: true,
        provenance: "original",
        alt: { en: "Studio WP15 hero machine", zh: "工坊十五主设备实拍" },
      };
      dossier.factoryMedia = [
        {
          path: "/media/alt-real.png",
          width: 1600,
          height: 900,
          provenance: "original",
          alt: { en: "Studio WP15 alternate verified workshop photo", zh: "工坊十五车间备用实拍" },
        },
      ];
      dossier.products[0].mediaAssets = [
        {
          path: "/media/hero-real.png",
          width: 1600,
          height: 900,
          isHero: true,
          provenance: "original",
          alt: { en: "WP15 CNC Grinder photo", zh: "WP15 磨床实拍" },
        },
      ];
      dossier.products.push({
        slug: "wp15-loader",
        sku: "WP-15L",
        names: { en: "WP15 Auto Loader", zh: "WP15 自动上料机" },
        categorySlug: dossier.products[0].categorySlug,
        summaries: {
          en: "Automated robotic part loader for WP15 grinding cells.",
          zh: "适配 WP15 磨床单元的自动上料机构。",
        },
        applications: ["Automation"],
        mediaAssets: [],
        specs: [
          {
            key: "cycle",
            label: { en: "Cycle time", zh: "节拍" },
            value: "4.5",
            unit: "s",
            verifiedSource: "spec.pdf#p4",
          },
        ],
        faqs: [],
      });
      writeJson(paths.dossierFile, dossier);
      const bp = readWorkspaceBlueprint(paths)!;
      const recompiled = new SiteGeneratorEngine().compileSiteManifest(dossier, bp);
      writeJson(paths.siteCompiledJsonFile, recompiled);

      // 创建授权租户账号与跨站账号
      createTenantSubAccount({
        username: "wp15_tenant",
        password: "TenantWp15@2026",
        display_name: "WP15 Tenant",
        assigned_sites: [studioSlug],
      });
      const wp15TenantToken = authenticateAccount("wp15_tenant", "TenantWp15@2026").access_token;
      const endpoint = `http://127.0.0.1:3111/api/admin/sites/${studioSlug}/design-studio`;
      const ctx = { params: Promise.resolve({ slug: studioSlug }) };

      // 1. 读取设计台状态并核对 slot_media 与权限边界
      const adminGet = await getDesignStudio(makeAdminRequest(endpoint, adminToken, "GET"), ctx);
      expect(adminGet.status).toBe(200);
      const studioState = (await adminGet.json()).data;
      expect(Array.isArray(studioState.slot_media)).toBe(true);
      expect(studioState.slot_media.length).toBeGreaterThan(0);

      const heroSlot = studioState.slot_media.find(
        (s: { route: string; slot: string }) => s.route === "/en" && (s.slot === "primary" || s.slot === "heroImage")
      );
      expect(heroSlot).toBeDefined();
      const targetSlotKey: string = heroSlot.slot_key;

      // 租户只读可查 GET，跨站 403，写操作 PUT / lock-slot / rework-slot / undo 全部 403
      expect((await getDesignStudio(makeAdminRequest(endpoint, wp15TenantToken, "GET"), ctx)).status).toBe(200);
      expect((await getDesignStudio(makeAdminRequest(endpoint, tenantToken, "GET"), ctx)).status).toBe(403);
      expect(
        (
          await putDesignStudio(
            makeAdminRequest(endpoint, wp15TenantToken, "PUT", {
              design_tokens: { density: "spacious" },
            }),
            ctx
          )
        ).status
      ).toBe(403);
      expect(
        (
          await postDesignStudio(
            makeAdminRequest(endpoint, wp15TenantToken, "POST", {
              action: "lock-slot",
              slot_key: targetSlotKey,
              locked: true,
            }),
            ctx
          )
        ).status
      ).toBe(403);
      expect(
        (
          await postDesignStudio(
            makeAdminRequest(endpoint, wp15TenantToken, "POST", {
              action: "rework-slot",
              slot_key: targetSlotKey,
              source_asset_path: "/media/alt-real.png",
            }),
            ctx
          )
        ).status
      ).toBe(403);
      expect(
        (
          await postDesignStudio(
            makeAdminRequest(endpoint, wp15TenantToken, "POST", { action: "undo" }),
            ctx
          )
        ).status
      ).toBe(403);

      // 2. 锁定槽位 -> 重做必须返回 409 -> 解锁后允许重做
      const lockRes = await postDesignStudio(
        makeAdminRequest(endpoint, adminToken, "POST", {
          action: "lock-slot",
          slot_key: targetSlotKey,
          locked: true,
        }),
        ctx
      );
      expect(lockRes.status).toBe(200);
      expect((await lockRes.json()).data.locked_slots).toContain(targetSlotKey);

      const lockedRework = await postDesignStudio(
        makeAdminRequest(endpoint, adminToken, "POST", {
          action: "rework-slot",
          slot_key: targetSlotKey,
          source_asset_path: "/media/alt-real.png",
        }),
        ctx
      );
      expect(lockedRework.status).toBe(409);

      const unlockRes = await postDesignStudio(
        makeAdminRequest(endpoint, adminToken, "POST", {
          action: "lock-slot",
          slot_key: targetSlotKey,
          locked: false,
        }),
        ctx
      );
      expect(unlockRes.status).toBe(200);
      expect((await unlockRes.json()).data.locked_slots).not.toContain(targetSlotKey);

      // 拒绝不在已核验 /media/* 白名单的外部 URL
      const badRework = await postDesignStudio(
        makeAdminRequest(endpoint, adminToken, "POST", {
          action: "rework-slot",
          slot_key: targetSlotKey,
          source_asset_path: "https://external.example.net/fake.jpg",
        }),
        ctx
      );
      expect(badRework.status).toBe(400);

      // 3. 记录站点所有页面快照 -> 执行单槽位重做 -> 验证原图 vs 派生对比 & 其余所有页面 100% 原样不变
      const beforeSite = JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf8")) as CompiledTenantSite;
      const beforeOtherPages = new Map(
        beforeSite.pages
          .filter((p) => p.route !== heroSlot.route)
          .map((p) => [p.route, JSON.stringify(p)])
      );
      expect(beforeOtherPages.size).toBeGreaterThan(0);

      const reworkRes = await postDesignStudio(
        makeAdminRequest(endpoint, adminToken, "POST", {
          action: "rework-slot",
          slot_key: targetSlotKey,
          source_asset_path: "/media/alt-real.png",
          focal_point: "45% 35%",
        }),
        ctx
      );
      expect(reworkRes.status).toBe(200);
      const reworkData = (await reworkRes.json()).data;
      expect(reworkData.touched_route).toBe(heroSlot.route);
      expect(reworkData.untouched_pages_count).toBe(beforeOtherPages.size);
      expect(reworkData.updated_slot.original_src).toBe("/media/alt-real.png");
      expect(reworkData.updated_slot.desktop?.src).toMatch(/^\/media\/derived\//);
      expect(reworkData.updated_slot.mobile?.src).toMatch(/^\/media\/derived\//);
      expect(reworkData.updated_slot.thumbnail?.src).toMatch(/^\/media\/derived\//);

      const afterSite = JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf8")) as CompiledTenantSite;
      for (const [route, prevJson] of beforeOtherPages.entries()) {
        const afterPage = afterSite.pages.find((p) => p.route === route);
        expect(JSON.stringify(afterPage)).toBe(prevJson);
      }

      // 4. 补拍清单导出（Markdown & JSON）
      const mdExport = await postDesignStudio(
        makeAdminRequest(endpoint, adminToken, "POST", {
          action: "export-reshoot-checklist",
          format: "markdown",
        }),
        ctx
      );
      expect(mdExport.status).toBe(200);
      const mdData = (await mdExport.json()).data;
      expect(mdData.total).toBeGreaterThanOrEqual(1);
      expect(mdData.content).toContain("WP-15L");
      expect(mdData.content).toContain("| 页面 |");

      const jsonExport = await postDesignStudio(
        makeAdminRequest(endpoint, adminToken, "POST", {
          action: "export-reshoot-checklist",
          format: "json",
        }),
        ctx
      );
      expect(jsonExport.status).toBe(200);
      const jsonData = (await jsonExport.json()).data;
      expect(jsonData.total).toBeGreaterThanOrEqual(1);
      expect(JSON.parse(jsonData.content).items.some((i: { sku?: string }) => i.sku === "WP-15L")).toBe(
        true
      );
    });

    it("forge-build.ts / forge-scaffold.ts 消费只读 media-plan.json 并拒绝任意外部图片 URL 与 forge-locks.json 篡改", async () => {
      const { dossier } = await createCleanIndustrialFixture(root, slug, {
        extraProductMissingPhoto: true,
      });
      const paths = resolveTenantWorkspacePaths(root, slug);

      // 1. buildForgeMediaPlanBrief 产出合法 MediaPlanSchema 与只读实拍白名单
      const brief = await buildForgeMediaPlanBrief({
        dossier,
        rawMediaDir: paths.rawMediaDir,
      });
      expect(MediaPlanSchema.safeParse(brief.mediaPlan).success).toBe(true);
      expect(brief.verifiedRealPhotoPaths).toContain("/media/press.png");
      expect(brief.reshootSlots).toBeGreaterThanOrEqual(1);
      expect(brief.summary).toContain("media-plan.json");
      expect(brief.summary).toContain("forge-locks.json");

      // 2. materializeForgeScaffold + verifyForgeLocks + validateForgeDiffAgainstLocks
      const forgeSiteDir = join(root, "forge-site");
      const outDir = join(forgeSiteDir, "out");
      materializeForgeScaffold({
        siteDir: forgeSiteDir,
        dossier,
        rawMediaDir: paths.rawMediaDir,
      });
      expect(verifyForgeLocks(forgeSiteDir).ok).toBe(true);

      mkdirSync(join(outDir, "en"), { recursive: true });
      writeFileSync(
        join(outDir, "en", "index.html"),
        `<!doctype html><html><head><script type="application/ld+json">${JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: dossier.brandName.en,
        })}</script></head><body><h1>${dossier.brandName.en}</h1><img src="/media/press.png" alt="Press" /></body></html>`,
        "utf8"
      );
      expect(scanForgeSecurityAndFacts(forgeSiteDir, outDir, dossier).ok).toBe(true);

      // 3. 拒绝修改 forge-locks.json 或不可变底座的 diff
      const diffCheck = validateForgeDiffAgainstLocks(
        ["forge-locks.json", "src/data/dossier.json"],
        "diff --git a/forge-locks.json b/forge-locks.json\n+++ b/forge-locks.json"
      );
      expect(diffCheck.ok).toBe(false);
      expect(diffCheck.blockers.some((b) => b.includes("forge-locks.json"))).toBe(true);
      expect(diffCheck.blockers.some((b) => b.includes("src/data/dossier.json"))).toBe(true);

      // 4. 注入任意外部图片 URL 到生成组件 -> scanForgeSecurityAndFacts 阻断
      mkdirSync(join(forgeSiteDir, "src", "components"), { recursive: true });
      const heroComp = join(forgeSiteDir, "src", "components", "Hero.tsx");
      writeFileSync(
        heroComp,
        `export function Hero() { return <img src="https://cdn.arbitrary-thirdparty.net/hero-photo.jpg" alt="fake" />; }\n`,
        "utf8"
      );
      const extSrcScan = scanForgeSecurityAndFacts(forgeSiteDir, outDir, dossier);
      expect(extSrcScan.ok).toBe(false);
      expect(extSrcScan.blockers.some((b) => b.includes("cdn.arbitrary-thirdparty.net"))).toBe(true);
      rmSync(heroComp, { force: true });

      // 5. 注入任意外部图片 URL 到导出 HTML -> scanForgeSecurityAndFacts 阻断
      writeFileSync(
        join(outDir, "en", "index.html"),
        `<!doctype html><html><body><h1>Test</h1><img src="https://random-cdn.example.org/stolen.webp" alt="x" /></body></html>`,
        "utf8"
      );
      const extHtmlScan = scanForgeSecurityAndFacts(forgeSiteDir, outDir, dossier);
      expect(extHtmlScan.ok).toBe(false);
      expect(extHtmlScan.blockers.some((b) => b.includes("random-cdn.example.org"))).toBe(true);

      // 6. 篡改 forge-locks.json 或底座锁定文件 -> verifyForgeLocks 与 scanForgeSecurityAndFacts 阻断
      writeFileSync(join(forgeSiteDir, "forge-locks.json"), '{"schemaVersion":1,"lockedFiles":{}}', "utf8");
      const lockCheck = verifyForgeLocks(forgeSiteDir);
      expect(lockCheck.ok).toBe(false);
      expect(lockCheck.tampered).toContain("forge-locks.json");
    });
  });
});

// 保留类型导入使用（确保 buildMediaSlotKey 与 SiteBuildRun 无未使用告警）
void (buildMediaSlotKey as unknown);
void (null as SiteBuildRun | null);
