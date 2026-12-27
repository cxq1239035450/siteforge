/**
 * @file SEO/GEO 自主诊断修复闭环测试套件（Wave 4A · A3）
 * @description 覆盖 /api/admin/sites/[slug]/seo-fix 的 RBAC 边界、首次 GET 只读无副作用、
 * 5 类结构化修复建议生成、dismiss 持久化防复活、加锁原子批量 apply（含手动覆写、design.json
 * 单层写入不触碰 structure.json、content-release.json 血缘、分数增量与层变化、导出 ZIP 与回滚）、
 * 后续 FAQ 审批保留已发布文章，以及总览与站点列表文章/待修复计数与损坏工作区故障隔离。
 */
import { createHash } from "node:crypto";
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
import { inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  type AdminDashboardSummary,
  type ApiResponse,
  type ArticleMutationResponse,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type MaintenanceExecutionSummary,
  type SeoFixApplyResult,
  type SeoFixProposalKind,
  type SeoFixWorkspaceResponse,
  type SiteBuildRun,
  type TenantSiteItem,
} from "@siteforge/contracts";
import {
  resolveTenantWorkspacePaths,
  writeWorkspaceBlueprint,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { MaintainerEngine } from "@siteforge/maintainer";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({
    configured: false,
    provider: "none",
    engine: "none",
  })),
  agentSupportsImages: vi.fn(() => false),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import {
  authenticateAccount,
  createTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { executeSiteMaintenance } from "../apps/platform/src/lib/admin-service";
import { buildFiles, writeJson } from "../apps/platform/src/lib/build-files";
import {
  decideVersion,
  exportApprovedSite,
} from "../apps/platform/src/lib/build-versions";
import {
  CONTENT_RELEASE_BLUEPRINT_FILE,
  CONTENT_RELEASE_META_FILE,
  readContentReleaseMeta,
  republishLiveContentRelease,
} from "../apps/platform/src/lib/content-release";
import {
  deployment,
  liveDirectory,
  rollbackVersion,
} from "../apps/platform/src/lib/release-store";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { withSiteJobLock } from "../apps/platform/src/lib/site-job-lock";
import { loadPublishedSite } from "../apps/platform/src/lib/tenant-store";
import { GET as dashboardRoute } from "../apps/platform/src/app/api/admin/dashboard/route";
import { GET as listSitesRoute } from "../apps/platform/src/app/api/admin/sites/route";
import { POST as articlesPostRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/articles/route";
import { PATCH as articlePatchRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/articles/[articleId]/route";
import { GET as ejectDownloadRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/eject/download/route";
import { PUT as maintainPutRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/maintain/route";
import {
  GET as seoFixGetRoute,
  POST as seoFixPostRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/seo-fix/route";

const ADMIN_PW = "PillarSeoAdmin#2026";
const TENANT_PW = "PillarSeoTenant#2026";

type RouteRequest = Parameters<typeof seoFixGetRoute>[0];

let root = "";

/** 计算缓冲区 SHA-256 十六进制摘要。 */
function sha256Hex(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

/** 构造携带 Bearer 令牌与可选 JSON 请求体的 NextRequest 兼容请求。 */
function makeReq(
  url: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): RouteRequest {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const req = new Request(url, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  return Object.assign(req, {
    cookies: {
      get: () => undefined,
    },
  }) as unknown as RouteRequest;
}

/** 生成满足尺寸校验的最小合法 PNG 二进制数据。 */
function makeFakePng(width = 640, height = 400, seed = 0x11): Buffer {
  const buf = Buffer.alloc(8192, seed);
  buf.set([137, 80, 78, 71, 13, 10, 26, 10]);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

/** 解析 PKZIP 二进制缓冲并使用 zlib.inflateRawSync 还原全部条目。 */
function parseAndInflateZip(zipBuf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let eocdOffset = -1;
  for (
    let i = zipBuf.length - 22;
    i >= Math.max(0, zipBuf.length - 65557);
    i -= 1
  ) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  expect(eocdOffset).toBeGreaterThanOrEqual(0);
  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  let pos = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    expect(zipBuf.readUInt32LE(pos)).toBe(0x02014b50);
    const method = zipBuf.readUInt16LE(pos + 10);
    const compressedSize = zipBuf.readUInt32LE(pos + 20);
    const uncompressedSize = zipBuf.readUInt32LE(pos + 24);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(pos + 42);
    const name = zipBuf
      .subarray(pos + 46, pos + 46 + nameLen)
      .toString("utf8");

    expect(zipBuf.readUInt32LE(localHeaderOffset)).toBe(0x04034b50);
    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = zipBuf.subarray(dataStart, dataStart + compressedSize);
    const inflated =
      method === 8 ? inflateRawSync(rawSlice) : Buffer.from(rawSlice);
    expect(inflated.length).toBe(uncompressedSize);
    files.set(name, inflated);

    pos += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

/** 构建可上线双语基线站点，并在线上版本中注入可复现的 5 类 SEO/GEO 待修问题。 */
async function setupPublishedSiteWithSeoGaps(slug: string): Promise<{
  baseRun: SiteBuildRun;
  preFixReleaseId: string;
}> {
  const s = resolveTenantWorkspacePaths(root, slug);
  const imgP4 = makeFakePng(640, 400, 0x31);
  const imgP8 = makeFakePng(640, 400, 0x42);
  const rawDoc = Buffer.from(
    "Press P4 (240 mm bed, 400 W) and Press P8 (380 mm bed, 1500 W) verified datasheet."
  );
  const srcP4 = "drawings.txt#P4";
  const srcP8 = "drawings.txt#P8";
  const photoP4 = {
    verifiedSource: srcP4,
    path: "/media/press.png",
    width: 640,
    height: 400,
    isHero: true,
    alt: {
      en: "Benchtop assembly press P4 workstation",
      zh: "P4 台式装配压机实拍图",
    },
  };
  const photoP8 = {
    verifiedSource: srcP8,
    path: "/media/press-p8.png",
    width: 640,
    height: 400,
    isHero: true,
    alt: {
      en: "Heavy hydraulic stamping press P8 frame",
      zh: "P8 双柱液压压机实拍图",
    },
  };

  const baselineDossier: EnterpriseDossier = EnterpriseDossierSchema.parse({
    tenantId: slug,
    brandName: { en: "Kestrel Press Works", zh: "隼工压机制造" },
    legalName: "Kestrel Press Works Ltd",
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: `https://${slug}.example`,
    industry: "industrial",
    heroMedia: photoP4,
    contact: {
      email: `sales@${slug}.example`,
      phone: "+86-755-66008800",
      addresses: [
        {
          label: "Factory HQ",
          countryCode: "CN",
          fullAddress: {
            en: "No. 22 Science Park, Shenzhen, China",
            zh: "中国深圳市科技园 22 号",
          },
        },
      ],
    },
    valueProposition: {
      headline: {
        en: "Assembly presses for precision production work cells",
        zh: "面向精密工位的工业装配压机制造",
      },
      subheadline: {
        en: "Confirm verified bed dimensions and rated drive power before requesting tooling.",
        zh: "基于核验台面尺寸与额定驱动功率，提供工程选型与治具适配支持。",
      },
    },
    trustSignals: {
      certifications: ["ISO 9001:2015"],
      factoryMetrics: [],
      clientRegions: ["Europe", "North America"],
    },
    processSteps: [
      {
        title: { en: "Verify bed dimensions", zh: "核对台面尺寸" },
        description: {
          en: "Check mounting points using drawings.txt.",
          zh: "对照图纸核验安装孔距。",
        },
        verifiedSource: srcP4,
      },
      {
        title: { en: "Confirm power supply", zh: "确认电源规格" },
        description: {
          en: "Match rated motor power to plant supply.",
          zh: "按产线供电匹配驱动电机功率。",
        },
        verifiedSource: srcP8,
      },
      {
        title: { en: "Inspect finished sample", zh: "验收打样实机" },
        description: {
          en: "Validate stroke repeatability prior to delivery.",
          zh: "发货前完成行程重复精度复核。",
        },
        verifiedSource: srcP4,
      },
    ],
    categories: [
      {
        slug: "presses",
        names: { en: "Assembly Presses", zh: "装配压机" },
        descriptions: {
          en: "Powered benchtop and hydraulic assembly presses.",
          zh: "电动台式及双柱液压工业装配压机。",
        },
      },
    ],
    products: [
      {
        slug: "press-p4",
        sku: "P-4",
        names: { en: "Benchtop Assembly Press P4", zh: "台式装配压机 P4" },
        categorySlug: "presses",
        summaries: {
          en: "240 mm mounting bed and 400 W motor inside a stainless housing.",
          zh: "配备 240 mm 安装台面与 400 W 电机，适合紧凑装配工位。",
        },
        attributes: [],
        applications: ["Precision Assembly"],
        mediaAssets: [photoP4],
        verifiedSource: srcP4,
        specs: [
          {
            key: "width",
            label: { en: "Bed width", zh: "台面宽度" },
            value: "240",
            unit: "mm",
            verifiedSource: srcP4,
          },
          {
            key: "power",
            label: { en: "Rated power", zh: "额定功率" },
            value: "400",
            unit: "W",
            verifiedSource: srcP4,
          },
        ],
        faqs: [
          {
            question: {
              en: "What is the P4 bed width?",
              zh: "P4 工作台面宽度是多少？",
            },
            answer: {
              en: "The mounting bed width on P4 is 240 mm.",
              zh: "P4 安装工作台面核验宽度为 240 mm。",
            },
            verifiedSource: srcP4,
          },
          {
            question: {
              en: "What motor rating powers P4?",
              zh: "P4 搭载多大功率电机？",
            },
            answer: {
              en: "P4 is driven by a 400 W motor enclosed in a stainless housing.",
              zh: "P4 配置 400 W 电机并带不锈钢防护外罩。",
            },
            verifiedSource: srcP4,
          },
        ],
      },
      {
        slug: "press-p8",
        sku: "P-8",
        names: { en: "Heavy Hydraulic Press P8", zh: "重载液压压机 P8" },
        categorySlug: "presses",
        summaries: {
          en: "380 mm bed and 1500 W dual-column frame built for stamping fixtures.",
          zh: "380 mm 硬化导轨台面与 1500 W 双柱机架，面向重载冲压。",
        },
        attributes: [],
        applications: ["Heavy Stamping"],
        mediaAssets: [photoP8],
        verifiedSource: srcP8,
        specs: [
          {
            key: "width",
            label: { en: "Bed width", zh: "台面宽度" },
            value: "380",
            unit: "mm",
            verifiedSource: srcP8,
          },
          {
            key: "power",
            label: { en: "Rated power", zh: "额定功率" },
            value: "1500",
            unit: "W",
            verifiedSource: srcP8,
          },
        ],
        faqs: [
          {
            question: {
              en: "What frame structure does P8 use?",
              zh: "P8 采用什么机架结构？",
            },
            answer: {
              en: "P8 uses a dual-column welded frame rated for 1500 W stamping.",
              zh: "P8 采用适配 1500 W 冲压作业的双柱焊接机架。",
            },
            verifiedSource: srcP8,
          },
          {
            question: {
              en: "What is the verified bed width on P8?",
              zh: "P8 核验台面宽度是多少？",
            },
            answer: {
              en: "The P8 fixture mounting bed measures 380 mm across hardened rails.",
              zh: "P8 治具安装台面核验宽度为 380 mm。",
            },
            verifiedSource: srcP8,
          },
        ],
      },
    ],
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

  mkdirSync(join(s.rawDir, "materials"), { recursive: true });
  mkdirSync(s.rawMediaDir, { recursive: true });
  writeFileSync(join(s.rawMediaDir, "press.png"), imgP4);
  writeFileSync(join(s.rawMediaDir, "press-p8.png"), imgP8);
  writeFileSync(join(s.rawDir, "materials", "drawings.txt"), rawDoc);

  writeJson(join(s.dossierDir, "catalog-review.json"), {
    documents: { "drawings.txt": sha256Hex(rawDoc) },
    contact: baselineDossier.contact,
    partnerBrands: [],
    products: baselineDossier.products.map((prod, idx) => ({
      ...prod,
      source: idx === 0 ? srcP4 : srcP8,
      category: "presses",
      review: "",
      images: [
        {
          path: idx === 0 ? "/media/press.png" : "/media/press-p8.png",
          source: idx === 0 ? srcP4 : srcP8,
          sha256: sha256Hex(idx === 0 ? imgP4 : imgP8),
        },
      ],
    })),
  });
  writeJson(s.dossierFile, baselineDossier);
  writeWorkspaceBlueprint(s, blueprint);

  const built = await runSiteBuild({
    workspaceRoot: root,
    slug,
    mode: "rebuild",
    source: "admin",
    dossier: baselineDossier,
    collectReference: async () => ({ blueprint, summary: "SEO 闭环测试蓝图" }),
    control: { actor: "admin" },
  });

  const { candidate } = buildFiles(root, slug, built.run.run_id);
  const compiledBytes = readFileSync(candidate.siteCompiledJsonFile);
  const compiled = JSON.parse(
    compiledBytes.toString("utf8")
  ) as CompiledTenantSite;
  const productPages = compiled.pages.filter(
    (p) => p.pageType === "product-detail"
  ).length;
  const proof = {
    run_id: built.run.run_id,
    tenantId: slug,
    siteHash: sha256Hex(compiledBytes),
    passed: true,
    ssr: {
      expected: compiled.pages.length,
      checked: compiled.pages.length,
      products: productPages,
      anchors: compiled.pages.length * 3,
      forms: compiled.pages.length,
      images: 2,
      anonymous_checks: 2,
      passed: true,
      errors: [],
    },
    runs: compiled.locales.flatMap((locale) =>
      [
        [375, 812],
        [1440, 900],
      ].map(([width, height]) => ({
        width,
        height,
        locale,
        passed: true,
        inquiry: { prefilled: true, submitted: true },
        pages: ["home", "category", "detail", "contact"].map((kind) => ({
          kind,
          headerHeight: 65,
          overflow: 0,
          clippedCards: [],
          clippedFacts: [],
          brokenImages: [],
          cropped: [],
          wrappedCodes: [],
          placeholder: false,
        })),
      }))
    ),
  };
  writeJson(join(candidate.artifactsDir, "storefront.json"), proof);
  await decideVersion(slug, "admin", {
    action: "publish",
    run_id: built.run.run_id,
  });

  // 在已有核验基线之上构造 5 类明确 SEO/GEO 缺口并发布为当前线上版本，保留完整 base_build_id 血缘：
  // 1) faq_coverage：清空两个产品的 FAQ，降低 snippabilityParsing 得分
  // 2) meta_and_copy：注入夸大宣传词（PROMOTIONAL_FLUFF_DETECTED），降低 eeatGeoEvidence 得分
  // 3) internal_link：首页英文 Hero 按钮指向失效路由 /en/legacy-brochure
  // 4) article_topic：0 篇已发布文章
  // 5) media_alt_hint：首页主图缺失 zh 语种 Alt
  const degradedDossier: EnterpriseDossier = EnterpriseDossierSchema.parse({
    ...baselineDossier,
    heroMedia: {
      ...photoP4,
      alt: { en: "Benchtop assembly press P4 workstation" },
    },
    valueProposition: {
      headline: {
        en: "World-class revolutionary assembly presses",
        zh: "行业领先的顶尖工业装配压机",
      },
      subheadline: {
        en: "Our industry-leading game-changer press platform transforms factory production.",
        zh: "颠覆性的行业领先装配压机平台，助力全球工厂升级。",
      },
    },
    products: baselineDossier.products.map((prod) => ({
      ...prod,
      faqs: [],
    })),
  });
  writeJson(s.dossierFile, degradedDossier);

  const preFix = await republishLiveContentRelease(root, slug, {
    kind: "content",
    actor: "admin",
    summary: "注入待优化 SEO/GEO 问题用于诊断闭环测试",
    blueprintMutator: (bp) => ({
      ...bp,
      blockOverrides: {
        ...(bp.blockOverrides ?? {}),
        "home-en-hero": {
          primaryCtaHref: "/en/legacy-brochure",
        },
      },
    }),
  });
  expect(preFix.live_updated).toBe(true);
  expect(preFix.published_release_id).toBeTruthy();

  return {
    baseRun: built.run,
    preFixReleaseId: preFix.published_release_id!,
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-pillar-seo-fix-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("SITEFORGE_REDIS_URL", "");
  vi.stubEnv("SITEFORGE_AUTH_SECRET", "pillar-seo-fix-test-secret-2026");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", ADMIN_PW);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", TENANT_PW);
  vi.stubEnv("AGENT_PROVIDER", "");
  vi.stubEnv("MASTRA_API_URL", "");
  agentMock.getAgentStatus.mockReturnValue({
    configured: false,
    provider: "none",
    engine: "none",
  });
  agentMock.agentSupportsImages.mockReturnValue(false);
  agentMock.runAgentTask.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("1. /api/admin/sites/[slug]/seo-fix 鉴权边界、只读首次 GET 与 5 类建议及忽略防复活", () => {
  it("严格执行 RBAC（401 / 租户 GET 200 / 租户 POST 403 / 管理员 POST 200），首次 GET 只读且输出全 5 类建议，dismiss 持久不复活", async () => {
    const slug = "seo-rbac-and-dismiss";
    await setupPublishedSiteWithSeoGaps(slug);
    const paths = resolveTenantWorkspacePaths(root, slug);
    const proposalsFile = join(paths.draftsDir, "seo-fix-proposals.json");

    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    createTenantSubAccount({
      username: "seo_tenant_reader",
      display_name: "SEO 租户只读运营",
      password: TENANT_PW,
      assigned_sites: [slug],
    });
    const tenantToken = authenticateAccount(
      "seo_tenant_reader",
      TENANT_PW
    ).access_token;

    createTenantSubAccount({
      username: "seo_tenant_other",
      display_name: "无权访问其他租户",
      password: TENANT_PW,
      assigned_sites: ["unrelated-site"],
    });
    const otherTenantToken = authenticateAccount(
      "seo_tenant_other",
      TENANT_PW
    ).access_token;

    const ctx = { params: Promise.resolve({ slug }) };

    // 1. 未鉴权 GET/POST -> 401
    expect(
      (
        await seoFixGetRoute(
          makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
            method: "GET",
          }),
          ctx
        )
      ).status
    ).toBe(401);
    expect(
      (
        await seoFixPostRoute(
          makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
            method: "POST",
            body: { action: "generate" },
          }),
          ctx
        )
      ).status
    ).toBe(401);

    // 2. 未授权租户 GET -> 403
    expect(
      (
        await seoFixGetRoute(
          makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
            method: "GET",
            token: otherTenantToken,
          }),
          ctx
        )
      ).status
    ).toBe(403);

    // 3. 授权租户 GET -> 200（只读无磁盘落盘），POST -> 403
    expect(existsSync(proposalsFile)).toBe(false);
    const dossierBeforeGet = readFileSync(paths.dossierFile, "utf8");
    const designBeforeGet = readFileSync(paths.designFile, "utf8");
    const structureBeforeGet = readFileSync(paths.structureFile, "utf8");

    const tenantGetRes = await seoFixGetRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
        method: "GET",
        token: tenantToken,
      }),
      ctx
    );
    expect(tenantGetRes.status).toBe(200);
    expect(tenantGetRes.headers.get("cache-control")).toBe("private, no-store");
    const tenantWs = (
      (await tenantGetRes.json()) as ApiResponse<SeoFixWorkspaceResponse>
    ).data;
    expect(tenantWs.can_manage).toBe(false);

    // 首次 GET 严禁产生任何磁盘写入副作用
    expect(existsSync(proposalsFile)).toBe(false);
    expect(readFileSync(paths.dossierFile, "utf8")).toBe(dossierBeforeGet);
    expect(readFileSync(paths.designFile, "utf8")).toBe(designBeforeGet);
    expect(readFileSync(paths.structureFile, "utf8")).toBe(structureBeforeGet);

    // 覆盖全部 5 类结构化修复建议
    const surfacedKinds = new Set<SeoFixProposalKind>(
      tenantWs.proposals.map((p) => p.kind)
    );
    expect(surfacedKinds).toEqual(
      new Set<SeoFixProposalKind>([
        "faq_coverage",
        "meta_and_copy",
        "internal_link",
        "article_topic",
        "media_alt_hint",
      ])
    );

    // 授权租户 POST -> 403
    expect(
      (
        await seoFixPostRoute(
          makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
            method: "POST",
            token: tenantToken,
            body: { action: "generate" },
          }),
          ctx
        )
      ).status
    ).toBe(403);

    // 4. 管理员 POST { action: "dismiss" } 持久化忽略项，再次 generate 绝不复活
    const targetToDismiss = tenantWs.proposals.find(
      (p) => p.kind === "article_topic"
    )!;
    expect(targetToDismiss).toBeDefined();

    const dismissRes = await seoFixPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
        method: "POST",
        token: adminToken,
        body: {
          action: "dismiss",
          proposal_ids: [targetToDismiss.id],
        },
      }),
      ctx
    );
    expect(dismissRes.status).toBe(200);
    expect(existsSync(proposalsFile)).toBe(true);
    const afterDismiss = (
      (await dismissRes.json()) as ApiResponse<SeoFixWorkspaceResponse>
    ).data;
    expect(afterDismiss.can_manage).toBe(true);
    expect(
      afterDismiss.proposals.find((p) => p.id === targetToDismiss.id)?.status
    ).toBe("dismissed");

    const regenRes = await seoFixPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
        method: "POST",
        token: adminToken,
        body: { action: "generate" },
      }),
      ctx
    );
    expect(regenRes.status).toBe(200);
    const afterRegen = (
      (await regenRes.json()) as ApiResponse<SeoFixWorkspaceResponse>
    ).data;
    const matchedAfterRegen = afterRegen.proposals.filter(
      (p) => p.id === targetToDismiss.id
    );
    expect(matchedAfterRegen).toHaveLength(1);
    expect(matchedAfterRegen[0].status).toBe("dismissed");
  });
});

describe("2. SEO/GEO 原子批量应用、design.json 单层写入、血缘导出回滚与 FAQ 审批保留已发布文章", () => {
  it("批量应用 FAQ/文案/断链修复含手动覆写，不触碰 structure.json，提升得分、保留导出/ZIP 与回滚，且后续 FAQ 审批保留已发布文章", async () => {
    const slug = "seo-apply-closed-loop";
    const { baseRun, preFixReleaseId } = await setupPublishedSiteWithSeoGaps(
      slug
    );
    const paths = resolveTenantWorkspacePaths(root, slug);
    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    const ctx = { params: Promise.resolve({ slug }) };

    // 1. 生成建议并挑选 faq_coverage + meta_and_copy + internal_link
    const genRes = await seoFixPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
        method: "POST",
        token: adminToken,
        body: { action: "generate" },
      }),
      ctx
    );
    expect(genRes.status).toBe(200);
    const generatedWs = (
      (await genRes.json()) as ApiResponse<SeoFixWorkspaceResponse>
    ).data;

    const faqProposals = generatedWs.proposals.filter(
      (p) => p.kind === "faq_coverage" && p.auto_applicable
    );
    const copyProposal = generatedWs.proposals.find(
      (p) => p.kind === "meta_and_copy" && p.auto_applicable
    )!;
    const linkProposal = generatedWs.proposals.find(
      (p) => p.kind === "internal_link" && p.auto_applicable
    )!;
    expect(faqProposals.length).toBeGreaterThanOrEqual(1);
    expect(copyProposal).toBeDefined();
    expect(linkProposal).toBeDefined();

    const structureBeforeApply = readFileSync(paths.structureFile, "utf8");
    const designBeforeApply = readFileSync(paths.designFile, "utf8");

    const customQuestionEn =
      "What verified bed width is specified for P4 assembly work?";
    const customQuestionZh = "P4 装配压机的核验工作台面宽度是多少？";
    const customAnswerEn =
      "P4 provides a verified 240 mm mounting bed and 400 W motor drive.";
    const customAnswerZh =
      "P4 配备经核验的 240 mm 安装台面与 400 W 驱动电机。";
    const customHeadlineEn = "Precision Industrial Assembly Presses";
    const customHeadlineZh = "精密工业装配压机源头工厂";

    // 2. 验证 withSiteJobLock 互斥锁：站点写锁被占用时 apply 返回 409 且不破坏磁盘状态
    const lockedStatus = await withSiteJobLock(
      slug,
      "optimize",
      "other-admin",
      async () => {
        const res = await seoFixPostRoute(
          makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
            method: "POST",
            token: adminToken,
            body: { action: "apply", proposal_ids: [faqProposals[0].id] },
          }),
          ctx
        );
        return res.status;
      }
    );
    expect(lockedStatus).toBe(409);
    expect(readFileSync(paths.structureFile, "utf8")).toBe(
      structureBeforeApply
    );
    expect(readFileSync(paths.designFile, "utf8")).toBe(designBeforeApply);

    // 3. 执行 POST { action: "apply", proposal_ids, overrides }
    const applyIds = [
      ...faqProposals.map((p) => p.id),
      copyProposal.id,
      linkProposal.id,
    ];
    const applyRes = await seoFixPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/seo-fix`, {
        method: "POST",
        token: adminToken,
        body: {
          action: "apply",
          proposal_ids: applyIds,
          overrides: {
            [faqProposals[0].id]: {
              question: { en: customQuestionEn, zh: customQuestionZh },
              answer: { en: customAnswerEn, zh: customAnswerZh },
            },
            [copyProposal.id]: {
              headline: { en: customHeadlineEn, zh: customHeadlineZh },
            },
            [linkProposal.id]: {
              ctaHref: "/en/contact",
            },
          },
        },
      }),
      ctx
    );
    expect(applyRes.status).toBe(200);
    const applied = (
      (await applyRes.json()) as ApiResponse<SeoFixApplyResult>
    ).data;

    expect(applied.applied_ids).toEqual(applyIds);
    expect(applied.skipped_ids).toEqual([]);
    expect(applied.live_updated).toBe(true);
    expect(applied.published_release_id).toBeTruthy();
    expect(applied.published_release_id).not.toBe(preFixReleaseId);
    expect(applied.after_score).toBeGreaterThanOrEqual(applied.before_score);
    expect(applied.after_score).toBeGreaterThan(applied.before_score);
    expect(Object.keys(applied.layer_deltas)).toEqual(
      expect.arrayContaining([
        "gatekeeperIndexing",
        "i18nHreflang",
        "snippabilityParsing",
        "eeatGeoEvidence",
        "schemaParity",
        "cwvPerformance",
      ])
    );
    expect(applied.layer_deltas.snippabilityParsing).toBeGreaterThan(0);

    // structure.json 字节级零改动，仅 design.json 落盘 blockOverrides
    expect(readFileSync(paths.structureFile, "utf8")).toBe(
      structureBeforeApply
    );
    const designAfterApply = readFileSync(paths.designFile, "utf8");
    expect(designAfterApply).not.toBe(designBeforeApply);
    expect(designAfterApply).toContain(customHeadlineEn);
    expect(designAfterApply).toContain("/en/contact");

    // content-release.json 记录 kind: "seo-fix" 且完整保留 base_build_id 血缘
    const liveAfterApplyDir = liveDirectory(root, slug)!;
    const seoReleaseMetaPath = join(
      paths.artifactsDir,
      "releases",
      applied.published_release_id!,
      CONTENT_RELEASE_META_FILE
    );
    expect(existsSync(seoReleaseMetaPath)).toBe(true);
    expect(
      existsSync(
        join(
          paths.artifactsDir,
          "releases",
          applied.published_release_id!,
          CONTENT_RELEASE_BLUEPRINT_FILE
        )
      )
    ).toBe(true);
    expect(readContentReleaseMeta(liveAfterApplyDir)).toMatchObject({
      schema_version: 1,
      kind: "seo-fix",
      release_id: applied.published_release_id,
      base_build_id: baseRun.run_id,
      previous_release_id: preFixReleaseId,
    });

    // 线上站点立即包含手动覆写的 FAQ/标题且已清零断链
    const liveAfterApply = loadPublishedSite(slug)!;
    const liveJsonText = JSON.stringify(liveAfterApply);
    expect(liveJsonText).toContain(customQuestionEn);
    expect(liveJsonText).toContain(customHeadlineEn);
    expect(liveJsonText).not.toContain("/en/legacy-brochure");
    const postSweep = new MaintainerEngine().runAutonomousSweep({
      site: liveAfterApply,
      dossier: EnterpriseDossierSchema.parse(
        JSON.parse(readFileSync(paths.dossierFile, "utf8"))
      ),
    });
    expect(postSweep.brokenLinks).toEqual([]);

    // 3. 保留 exportApprovedSite 与 PKZIP 下载，且 rollbackVersion 可回滚至修复前并恢复
    const exported = exportApprovedSite(slug);
    expect(exported.download_url).toBe(`/api/admin/sites/${slug}/eject/download`);
    const zipRes = await ejectDownloadRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/eject/download`, {
        method: "GET",
        token: adminToken,
      }),
      ctx
    );
    expect(zipRes.status).toBe(200);
    const zipEntries = parseAndInflateZip(Buffer.from(await zipRes.arrayBuffer()));
    const exportedSiteText = zipEntries.get("src/data/site.json")!.toString("utf8");
    expect(exportedSiteText).toContain(customQuestionEn);
    expect(exportedSiteText).toContain(customHeadlineEn);

    const seoFixReleaseId = applied.published_release_id!;
    rollbackVersion(paths, undefined, "admin", preFixReleaseId);
    expect(deployment(paths)?.active?.id).toBe(preFixReleaseId);
    expect(JSON.stringify(loadPublishedSite(slug))).toContain(
      "/en/legacy-brochure"
    );

    // 恢复至已修复版本继续验证“后续 FAQ 审批保留已发布文章”
    rollbackVersion(paths, undefined, "admin", seoFixReleaseId);
    expect(deployment(paths)?.active?.id).toBe(seoFixReleaseId);

    // 4. 发布 1 篇文章后再通过维护飞轮审批 FAQ -> 线上必须同时保留已发布文章与新审批 FAQ
    const genArticleRes = await articlesPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/articles`, {
        method: "POST",
        token: adminToken,
        body: {
          action: "generate",
          topic: "Verified Bed Width Engineering Note",
          related_product_slugs: ["press-p4"],
        },
      }),
      ctx
    );
    expect(genArticleRes.status).toBe(200);
    const article = (
      (await genArticleRes.json()) as ApiResponse<ArticleMutationResponse>
    ).data.article;

    const pubArticleRes = await articlePatchRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        {
          method: "PATCH",
          token: adminToken,
          body: { action: "publish" },
        }
      ),
      { params: Promise.resolve({ slug, articleId: article.id }) }
    );
    expect(pubArticleRes.status).toBe(200);

    // 回归校验（#114）：文章热发布必须完整保留前序 SEO/GEO blockOverrides（自定义标题与修复链接），严禁回退至 B1
    const liveAfterArticlePublish = loadPublishedSite(slug)!;
    const liveAfterArticleText = JSON.stringify(liveAfterArticlePublish);
    expect(liveAfterArticleText).toContain(customHeadlineEn);
    expect(liveAfterArticleText).toContain(customHeadlineZh);
    expect(liveAfterArticleText).not.toContain("/en/legacy-brochure");
    const postArticleSweep = new MaintainerEngine().runAutonomousSweep({
      site: liveAfterArticlePublish,
      dossier: EnterpriseDossierSchema.parse(
        JSON.parse(readFileSync(paths.dossierFile, "utf8"))
      ),
    });
    expect(postArticleSweep.brokenLinks).toEqual([]);

    // 执行维护巡检并审批一条新 FAQ 草案
    const sweepSummary = await executeSiteMaintenance(slug, "admin");
    const pendingFaq = sweepSummary.proposals.find(
      (p) => p.status === "draft_pending_review"
    );
    expect(pendingFaq).toBeDefined();

    const approvedFaqQuestionEn =
      "Does Kestrel verify hydraulic frame tolerance before shipment?";
    const approvedFaqQuestionZh = "出厂前是否核验液压机架公差？";
    const approveRes = await maintainPutRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/maintain`, {
        method: "PUT",
        token: adminToken,
        body: {
          action: "approve",
          proposal_id: pendingFaq!.id,
          question: { en: approvedFaqQuestionEn, zh: approvedFaqQuestionZh },
          answer: {
            en: "Yes, every press frame passes drawings.txt dimensional verification before shipping.",
            zh: "是的，每台压机出厂前均依据 drawings.txt 完成尺寸公差核验。",
          },
          source_ref: "drawings.txt#QA",
        },
      }),
      ctx
    );
    expect(approveRes.status).toBe(200);
    const approveBody = (
      (await approveRes.json()) as ApiResponse<MaintenanceExecutionSummary>
    ).data;
    expect(approveBody.live_updated).toBe(true);

    const liveAfterFaqApprove = loadPublishedSite(slug)!;
    const liveAfterFaqText = JSON.stringify(liveAfterFaqApprove);
    expect(liveAfterFaqText).toContain(approvedFaqQuestionEn);
    // 回归校验（#114）：连续经历 seo-fix -> article -> faq 热发布后，SEO 覆写标题与零断链必须持续保留
    expect(liveAfterFaqText).toContain(customHeadlineEn);
    expect(liveAfterFaqText).toContain(customHeadlineZh);
    expect(liveAfterFaqText).toContain(customQuestionEn);
    expect(liveAfterFaqText).not.toContain("/en/legacy-brochure");
    const postFaqSweep = new MaintainerEngine().runAutonomousSweep({
      site: liveAfterFaqApprove,
      dossier: EnterpriseDossierSchema.parse(
        JSON.parse(readFileSync(paths.dossierFile, "utf8"))
      ),
    });
    expect(postFaqSweep.brokenLinks).toEqual([]);
    expect(
      liveAfterFaqApprove.pages.some(
        (p) => p.route === `/en/articles/${article.slug}`
      )
    ).toBe(true);
    expect(
      liveAfterFaqApprove.pages.some(
        (p) => p.route === `/zh/articles/${article.slug}`
      )
    ).toBe(true);
    expect(
      liveAfterFaqApprove.navigation.en.some((n) => n.href === "/en/articles")
    ).toBe(true);
    const liveAfterFaqDir = liveDirectory(root, slug)!;
    expect(
      readFileSync(join(liveAfterFaqDir, "public", "sitemap.xml"), "utf8")
    ).toContain(`/en/articles/${article.slug}`);
    expect(
      existsSync(join(liveAfterFaqDir, CONTENT_RELEASE_BLUEPRINT_FILE))
    ).toBe(true);
    expect(readContentReleaseMeta(liveAfterFaqDir)).toMatchObject({
      kind: "faq",
      base_build_id: baseRun.run_id,
    });
    expect(exportApprovedSite(slug).download_url).toBe(
      `/api/admin/sites/${slug}/eject/download`
    );
  });
});

describe("3. 管理总览与站点列表文章/待修复计数聚合与损坏工作区故障隔离", () => {
  it("正常汇总 published_articles_count/total 与 seo_fixable_count/total，单个损坏工作区降级为 0 且不拖垮接口", async () => {
    const healthySlug = "seo-dashboard-healthy";
    await setupPublishedSiteWithSeoGaps(healthySlug);
    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;

    // 为健康站点发布 1 篇文章（保持其余待自动修复的 SEO 建议 > 0）
    const genRes = await articlesPostRoute(
      makeReq(`http://localhost/api/admin/sites/${healthySlug}/articles`, {
        method: "POST",
        token: adminToken,
        body: {
          action: "generate",
          topic: "Press P4 Factory Inspection Brief",
          related_product_slugs: ["press-p4"],
        },
      }),
      { params: Promise.resolve({ slug: healthySlug }) }
    );
    expect(genRes.status).toBe(200);
    const art = (
      (await genRes.json()) as ApiResponse<ArticleMutationResponse>
    ).data.article;

    const pubRes = await articlePatchRoute(
      makeReq(
        `http://localhost/api/admin/sites/${healthySlug}/articles/${art.id}`,
        {
          method: "PATCH",
          token: adminToken,
          body: { action: "publish" },
        }
      ),
      { params: Promise.resolve({ slug: healthySlug, articleId: art.id }) }
    );
    expect(pubRes.status).toBe(200);

    // 注入损坏工作区 corrupt-seo-workspace
    const brokenSlug = "corrupt-seo-workspace";
    const brokenDossierDir = join(root, "workspaces", brokenSlug, "dossier");
    mkdirSync(brokenDossierDir, { recursive: true });
    writeFileSync(
      join(brokenDossierDir, "dossier.json"),
      "{ broken json !!!",
      "utf8"
    );

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const [sitesRes, dashRes] = await Promise.all([
      listSitesRoute(
        makeReq("http://localhost/api/admin/sites", {
          method: "GET",
          token: adminToken,
        })
      ),
      dashboardRoute(
        makeReq("http://localhost/api/admin/dashboard", {
          method: "GET",
          token: adminToken,
        })
      ),
    ]);
    errSpy.mockRestore();

    expect(sitesRes.status).toBe(200);
    expect(dashRes.status).toBe(200);

    const sites = ((await sitesRes.json()) as ApiResponse<TenantSiteItem[]>).data;
    const dash = (
      (await dashRes.json()) as ApiResponse<AdminDashboardSummary>
    ).data;

    const healthyItem = sites.find((s) => s.slug === healthySlug)!;
    const brokenItem = sites.find((s) => s.slug === brokenSlug)!;

    expect(healthyItem).toBeDefined();
    expect(healthyItem.degraded).toBeUndefined();
    expect(healthyItem.published_articles_count).toBe(1);
    expect(healthyItem.seo_fixable_count).toBeGreaterThanOrEqual(3);

    expect(brokenItem).toMatchObject({
      slug: brokenSlug,
      degraded: true,
      published_articles_count: 0,
      seo_fixable_count: 0,
    });

    expect(dash.degraded_sites).toEqual([brokenSlug]);
    expect(dash.published_articles_total).toBe(1);
    expect(dash.seo_fixable_total).toBe(healthyItem.seo_fixable_count);
  });
});
