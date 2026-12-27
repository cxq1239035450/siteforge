/**
 * @file 运维闭环自动化测试套件（Wave 3A）
 * @description 覆盖鉴权生命周期、询盘 CRM/BOM/CSV/转FAQ、总览故障隔离、FAQ 飞轮上线与批量审批、
 * 独立站导出与纯 Node ZIP 解压校验、多版本回滚、受鉴权原始媒体、画像事实完整性与设计台/优化撤销。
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
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  CreateSiteFromDossierInputSchema,
  EnterpriseDossierSchema,
  type AdminDashboardSummary,
  type ApiResponse,
  type BuildVersions,
  type EnterpriseDossier,
  type FaqDraftProposalItem,
  type MaintenanceExecutionSummary,
  type SiteBuildRun,
  type SiteInquiryCollection,
  type SiteInquiryItem,
  type TenantSiteItem,
  type WorkspaceSyncResult,
} from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { MaintainerEngine } from "@siteforge/maintainer";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  agentSupportsImages: vi.fn(() => false),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import {
  AdminHttpError,
  authenticateAccount,
  createTenantSubAccount,
  handleAdminApiError,
  requireSession,
  signPreview,
  updateAccount,
} from "../apps/platform/src/lib/admin-auth";
import {
  createAndProvisionSite,
  executeSiteMaintenance,
  listAuthorizedSites,
  listSiteInquiries,
  loadTenantDossier,
  readPendingGaps,
} from "../apps/platform/src/lib/admin-service";
import { buildFiles, writeJson } from "../apps/platform/src/lib/build-files";
import { PREVIEW_COOKIE } from "../apps/platform/src/lib/build-preview";
import {
  buildVersions,
  decideVersion,
  exportApprovedSite,
  verifyCandidate,
} from "../apps/platform/src/lib/build-versions";
import { saveDesignStudioDraft } from "../apps/platform/src/lib/design-studio";
import { handleInquiry } from "../apps/platform/src/lib/handle-inquiry";
import { deployment, liveDirectory, promoteVersion, rollbackVersion } from "../apps/platform/src/lib/release-store";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { optimizeSite, undoOptimize } from "../apps/platform/src/lib/site-optimizer";
import { saveProfileFacts } from "../apps/platform/src/lib/site-profile-facts";
import { loadPublishedSite } from "../apps/platform/src/lib/tenant-store";

import {
  DELETE as deleteAccountRoute,
  PATCH as patchAccountRoute,
  PUT as putAccountRoute,
} from "../apps/platform/src/app/api/admin/accounts/[id]/route";
import { POST as loginRoute } from "../apps/platform/src/app/api/admin/auth/login/route";
import { POST as changePasswordRoute } from "../apps/platform/src/app/api/admin/auth/password/route";
import { GET as dashboardRoute } from "../apps/platform/src/app/api/admin/dashboard/route";
import { GET as listSitesRoute } from "../apps/platform/src/app/api/admin/sites/route";
import { POST as buildVersionsPostRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/build-versions/route";
import { POST as ejectPostRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/eject/route";
import { GET as ejectDownloadRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/eject/download/route";
import {
  GET as inquiriesGetRoute,
  PATCH as inquiriesPatchRoute,
  POST as inquiriesPostRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/inquiries/route";
import {
  POST as maintainPostRoute,
  PUT as maintainPutRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/maintain/route";
import { GET as previewMediaGetRoute } from "../apps/platform/src/app/preview/[tenantId]/[runId]/media/[...file]/route";

const ADMIN_PW = "OpsAdmin#2026";
const TENANT_PW = "OpsTenant#2026";

let root: string;

/** 计算缓冲区 SHA-256 摘要，用于生成浏览器验收证据指纹。 */
function sha256Hex(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

type RouteRequest = Parameters<typeof loginRoute>[0];

/** 构造携带 Bearer 令牌、Cookie 与可选 JSON 正文的 NextRequest 兼容请求。 */
function makeReq(
  url: string,
  options: { method?: string; token?: string; body?: unknown; cookie?: string } = {}
): RouteRequest {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  const cookieMap = new Map<string, string>();
  if (options.cookie) {
    for (const part of options.cookie.split(";")) {
      const idx = part.indexOf("=");
      if (idx > 0) {
        cookieMap.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
      }
    }
  }
  const req = new Request(url, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  return Object.assign(req, {
    cookies: {
      get: (name: string) => {
        const value = cookieMap.get(name);
        return value !== undefined ? { name, value } : undefined;
      },
    },
  }) as unknown as RouteRequest;
}

/** 构造满足尺寸校验的最小合法 JPEG 二进制数据。 */
function makeFakeJpeg(width: number, height: number, fillByte: number): Buffer {
  const sof = Buffer.from([
    0xff, 0xc0, 0x00, 0x11, 0x08,
    height >> 8, height & 0xff,
    width >> 8, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    sof,
    Buffer.alloc(8 * 1024, fillByte),
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** 构造满足尺寸校验的最小合法 PNG 二进制数据（支持通过 seed 区分不同图片指纹）。 */
function makeFakePng(width = 640, height = 400, seed = 0x11): Buffer {
  const buf = Buffer.alloc(8192, seed);
  buf.set([137, 80, 78, 71, 13, 10, 26, 10]);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

/** 解析 PKZIP 二进制缓冲区并使用 zlib.inflateRawSync 还原每个文件条目。 */
function parseAndInflateZip(zipBuf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i -= 1) {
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
    const name = zipBuf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");

    expect(zipBuf.readUInt32LE(localHeaderOffset)).toBe(0x04034b50);
    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = zipBuf.subarray(dataStart, dataStart + compressedSize);
    const inflated = method === 8 ? inflateRawSync(rawSlice) : Buffer.from(rawSlice);
    expect(inflated.length).toBe(uncompressedSize);
    files.set(name, inflated);

    pos += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

/** 为可发布站点构建隔离候选并生成匹配指纹的浏览器验收证据。 */
async function buildDeliverableCandidate(
  slug: string,
  options: {
    brandEn?: string;
    domain?: string;
    includeTwoProducts?: boolean;
    productFaqCount?: number;
  } = {}
): Promise<SiteBuildRun> {
  const brandEn = options.brandEn ?? "Apex Press Works";
  const domain = options.domain ?? `https://${slug}.example`;
  const s = resolveTenantWorkspacePaths(root, slug);
  const image = makeFakePng(640, 400, 0x11);
  const secondImage = makeFakePng(640, 400, 0x22);
  const document = Buffer.from(
    "Press P4 and P8, stainless housing, 240 mm bed, 400W motor, tested per route sheet."
  );
  const verifiedSource = "drawings.txt#P4";
  const secondSource = "drawings.txt#P8";
  const photo = {
    verifiedSource,
    path: "/media/press.png",
    width: 640,
    height: 400,
    isHero: true,
    alt: { en: "Benchtop assembly press workstation" },
  };
  const secondPhoto = {
    verifiedSource: secondSource,
    path: "/media/press-p8.png",
    width: 640,
    height: 400,
    isHero: true,
    alt: { en: "Heavy hydraulic stamping press P8 frame" },
  };
  const baseFaqs = [
    {
      question: { en: "What is the bed width?" },
      answer: { en: "The bed is 240 mm wide, measured across the mounting surface." },
      verifiedSource,
    },
    {
      question: { en: "How is the housing protected?" },
      answer: { en: "The stainless housing surrounds the drive separately from the work bed." },
      verifiedSource,
    },
  ];
  const secondFaqs = [
    {
      question: { en: "What frame structure does P8 use?" },
      answer: { en: "P8 uses a dual-column welded frame rated for 1500 W hydraulic stamping." },
      verifiedSource: secondSource,
    },
    {
      question: { en: "What is the working bed width on P8?" },
      answer: { en: "The P8 fixture mounting bed measures 380 mm across hardened rails." },
      verifiedSource: secondSource,
    },
  ];
  const productFaqs = baseFaqs.slice(0, options.productFaqCount ?? 2);
  const primaryProduct = {
    slug: "press-p4",
    sku: "P-4",
    names: { en: "Benchtop assembly press P4" },
    categorySlug: "presses",
    summaries: {
      en: "A 240 mm bed and stainless housing support fixture changes at a compact workstation.",
    },
    attributes: [],
    applications: ["Assembly"],
    mediaAssets: [photo],
    verifiedSource,
    specs: [
      { key: "width", label: { en: "Bed width" }, value: "240", unit: "mm", verifiedSource },
      { key: "power", label: { en: "Rated power" }, value: "400", unit: "W", verifiedSource },
    ],
    faqs: productFaqs,
  };
  const products = [primaryProduct];
  if (options.includeTwoProducts) {
    products.push({
      slug: "press-p8",
      sku: "P-8",
      names: { en: "Heavy hydraulic press P8" },
      categorySlug: "presses",
      summaries: {
        en: "A 380 mm bed and dual-column frame built for higher-force stamping fixtures.",
      },
      attributes: [],
      applications: ["Stamping"],
      mediaAssets: [secondPhoto],
      verifiedSource: secondSource,
      specs: [
        { key: "width", label: { en: "Bed width" }, value: "380", unit: "mm", verifiedSource: secondSource },
        { key: "power", label: { en: "Rated power" }, value: "1500", unit: "W", verifiedSource: secondSource },
      ],
      faqs: secondFaqs.slice(0, options.productFaqCount ?? 2),
    });
  }

  const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse({
    tenantId: slug,
    brandName: { en: brandEn },
    legalName: `${brandEn} Ltd`,
    locales: ["en"],
    defaultLocale: "en",
    domain,
    industry: "industrial",
    heroMedia: photo,
    contact: { email: "inquiry@example.org", phone: "+86-755-12345678", addresses: [] },
    valueProposition: {
      headline: { en: "Assembly presses for precision work cells" },
      subheadline: {
        en: "Confirm bed dimensions and rated power before requesting tooling for a press.",
      },
    },
    trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
    processSteps: [
      "Review tooling requirements",
      "Confirm mounting points",
      "Check the finished sample",
    ].map((title) => ({
      title: { en: title },
      description: { en: `${title} using the verified route sheet.` },
      verifiedSource,
    })),
    categories: [
      {
        slug: "presses",
        names: { en: "Presses" },
        descriptions: { en: "Explore powered benchtop assembly presses." },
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

  if (!existsSync(s.dossierFile)) {
    mkdirSync(join(s.rawDir, "materials"), { recursive: true });
    mkdirSync(s.rawMediaDir, { recursive: true });
    writeFileSync(join(s.rawMediaDir, "press.png"), image);
    if (options.includeTwoProducts) {
      writeFileSync(join(s.rawMediaDir, "press-p8.png"), secondImage);
    }
    writeFileSync(join(s.rawDir, "materials", "drawings.txt"), document);
    writeJson(join(s.dossierDir, "catalog-review.json"), {
      documents: { "drawings.txt": sha256Hex(document) },
      contact: dossier.contact,
      partnerBrands: [],
      products: products.map((item, idx) => ({
        ...item,
        source: idx === 0 ? verifiedSource : secondSource,
        category: "presses",
        review: "",
        images: [
          {
            path: idx === 0 ? photo.path : secondPhoto.path,
            source: idx === 0 ? verifiedSource : secondSource,
            sha256: sha256Hex(idx === 0 ? image : secondImage),
          },
        ],
      })),
    });
    writeJson(s.dossierFile, dossier);
    writeJson(s.blueprintFile, blueprint);
  } else {
    writeJson(s.dossierFile, dossier);
  }

  const built = await runSiteBuild({
    workspaceRoot: root,
    slug,
    mode: "rebuild",
    source: "admin",
    dossier,
    collectReference: async () => ({ blueprint, summary: "测试隔离蓝图" }),
    control: { actor: "admin" },
  });
  return built.run;
}

/** 为指定候选写入与编译清单哈希一致的浏览器验收证明，供 verifyCandidate 与 publish 放行。 */
function seedBrowserProof(slug: string, run: SiteBuildRun): void {
  const { candidate } = buildFiles(root, slug, run.run_id);
  const content = readFileSync(candidate.siteCompiledJsonFile);
  const parsed = JSON.parse(content.toString("utf8")) as {
    pages: Array<{ pageType: string }>;
  };
  const productPages = parsed.pages.filter((p) => p.pageType === "product-detail").length;
  const proof = {
    run_id: run.run_id,
    tenantId: slug,
    siteHash: sha256Hex(content),
    passed: true,
    ssr: {
      expected: parsed.pages.length,
      checked: parsed.pages.length,
      products: productPages,
      anchors: parsed.pages.length * 3,
      forms: parsed.pages.length,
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
      locale: "en",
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
    })),
  };
  writeJson(join(candidate.artifactsDir, "storefront.json"), proof);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-ops-closed-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("SITEFORGE_REDIS_URL", "");
  vi.stubEnv("SITEFORGE_AUTH_SECRET", "ops-closed-loop-test-secret-2026");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", ADMIN_PW);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", TENANT_PW);
  vi.stubEnv("AGENT_PROVIDER", "");
  vi.stubEnv("MASTRA_API_URL", "");
  agentMock.getAgentStatus.mockReturnValue({ configured: false, provider: "none", engine: "none" });
  agentMock.agentSupportsImages.mockReturnValue(false);
  agentMock.runAgentTask.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("1. 鉴权生命周期、安全错误处理与密码修改闭环", () => {
  it("handleAdminApiError 对 ZodError/SyntaxError 返回中文 400，对未知异常脱敏返回中文 500", async () => {
    const schema = z.object({ count: z.number().min(1) });
    const parsed = schema.safeParse({ count: "not-a-number" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const zodRes = handleAdminApiError(parsed.error);
      expect(zodRes.status).toBe(400);
      const zodBody = (await zodRes.json()) as ApiResponse<null>;
      expect(zodBody.code).toBe(400);
      expect(zodBody.message).toMatch(/[\u4e00-\u9fa5]/);
    }

    const syntaxRes = handleAdminApiError(new SyntaxError("Unexpected token } in JSON"));
    expect(syntaxRes.status).toBe(400);
    const syntaxBody = (await syntaxRes.json()) as ApiResponse<null>;
    expect(syntaxBody.message).toContain("JSON");
    expect(syntaxBody.message).toMatch(/[\u4e00-\u9fa5]/);

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const unexpectedRes = handleAdminApiError(
      new Error("ECONNREFUSED postgres://admin:super_secret_pw@10.0.0.5:5432")
    );
    expect(unexpectedRes.status).toBe(500);
    const unexpectedBody = (await unexpectedRes.json()) as ApiResponse<null>;
    expect(unexpectedBody.message).toMatch(/[\u4e00-\u9fa5]/);
    expect(unexpectedBody.message).not.toContain("super_secret_pw");
    expect(unexpectedBody.message).not.toContain("ECONNREFUSED");
    errSpy.mockRestore();
  });

  it("/api/admin/accounts/[id] 拒绝非正整数 ID 并返回中文 400", async () => {
    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    for (const badId of ["abc", "1.5", "0", "-2", "12abc"]) {
      const ctx = { params: Promise.resolve({ id: badId }) };
      const patchRes = await patchAccountRoute(
        makeReq(`http://localhost/api/admin/accounts/${badId}`, {
          method: "PATCH",
          token: adminToken,
          body: { display_name: "Test" },
        }),
        ctx
      );
      expect(patchRes.status).toBe(400);
      const patchBody = (await patchRes.json()) as ApiResponse<null>;
      expect(patchBody.message).toContain("无效的账号 ID");

      const putRes = await putAccountRoute(
        makeReq(`http://localhost/api/admin/accounts/${badId}`, {
          method: "PUT",
          token: adminToken,
          body: { assigned_sites: [] },
        }),
        ctx
      );
      expect(putRes.status).toBe(400);

      const delRes = await deleteAccountRoute(
        makeReq(`http://localhost/api/admin/accounts/${badId}`, {
          method: "DELETE",
          token: adminToken,
        }),
        ctx
      );
      expect(delRes.status).toBe(400);
    }
  });

  it("停用账号后登录立返 403 且现有会话立返 401；自锁与最后管理员防护生效", async () => {
    const adminLogin = authenticateAccount("admin", ADMIN_PW);
    const adminToken = adminLogin.access_token;

    const created = createTenantSubAccount({
      username: "ops_disable_check",
      display_name: "待停用运营",
      password: "InitialUser#2026",
      assigned_sites: [],
    });
    const tenantLogin = authenticateAccount("ops_disable_check", "InitialUser#2026");
    expect(
      requireSession(makeReq("http://localhost/api/admin/sites", { token: tenantLogin.access_token })).username
    ).toBe("ops_disable_check");

    // 停用该租户账号
    const disableRes = await patchAccountRoute(
      makeReq(`http://localhost/api/admin/accounts/${created.id}`, {
        method: "PATCH",
        token: adminToken,
        body: { is_active: false },
      }),
      { params: Promise.resolve({ id: String(created.id) }) }
    );
    expect(disableRes.status).toBe(200);

    // 现有会话立即 401
    expect(() =>
      requireSession(makeReq("http://localhost/api/admin/sites", { token: tenantLogin.access_token }))
    ).toThrow(AdminHttpError);
    try {
      requireSession(makeReq("http://localhost/api/admin/sites", { token: tenantLogin.access_token }));
    } catch (error) {
      expect((error as AdminHttpError).status).toBe(401);
    }

    // 停用后重新登录立即 403
    const reloginRes = await loginRoute(
      makeReq("http://localhost/api/admin/auth/login", {
        method: "POST",
        body: { username: "ops_disable_check", password: "InitialUser#2026" },
      })
    );
    expect(reloginRes.status).toBe(403);

    // 自锁防护：管理员不能停用或删除自己
    const selfDisableRes = await patchAccountRoute(
      makeReq(`http://localhost/api/admin/accounts/${adminLogin.profile.id}`, {
        method: "PATCH",
        token: adminToken,
        body: { is_active: false },
      }),
      { params: Promise.resolve({ id: String(adminLogin.profile.id) }) }
    );
    expect(selfDisableRes.status).toBe(400);

    const selfDeleteRes = await deleteAccountRoute(
      makeReq(`http://localhost/api/admin/accounts/${adminLogin.profile.id}`, {
        method: "DELETE",
        token: adminToken,
      }),
      { params: Promise.resolve({ id: String(adminLogin.profile.id) }) }
    );
    expect(selfDeleteRes.status).toBe(400);

    // 最后一名启用状态的超级管理员不可被停用（即便是其他管理员发起）
    expect(() =>
      updateAccount(
        adminLogin.profile.id,
        { is_active: false },
        {
          id: 999,
          username: "other_admin",
          display_name: "Other Admin",
          role: "admin",
          assigned_sites: [],
        }
      )
    ).toThrow("至少需保留一个启用状态的超级管理员账号");
  });

  it("POST /api/admin/auth/password 校验原密码、保留当前会话并撤销本人其他设备会话", async () => {
    const sessionA = authenticateAccount("admin", ADMIN_PW);
    const sessionB = authenticateAccount("admin", ADMIN_PW);

    // 错误原密码被拒绝（400）
    const wrongRes = await changePasswordRoute(
      makeReq("http://localhost/api/admin/auth/password", {
        method: "POST",
        token: sessionA.access_token,
        body: { current_password: "WrongPassword#1", new_password: "NewStrongPass#2026" },
      })
    );
    expect(wrongRes.status).toBe(400);

    // 正确修改密码：保留 sessionA，撤销 sessionB
    const okRes = await changePasswordRoute(
      makeReq("http://localhost/api/admin/auth/password", {
        method: "POST",
        token: sessionA.access_token,
        body: { current_password: ADMIN_PW, new_password: "NewStrongPass#2026" },
      })
    );
    expect(okRes.status).toBe(200);
    const payload = (await okRes.json()) as ApiResponse<{
      updated: true;
      revoked_other_sessions: number;
    }>;
    expect(payload.data).toEqual({ updated: true, revoked_other_sessions: 1 });

    // 当前会话仍有效，其他设备会话立即 401
    expect(
      requireSession(makeReq("http://localhost/api/admin/sites", { token: sessionA.access_token })).username
    ).toBe("admin");
    expect(() =>
      requireSession(makeReq("http://localhost/api/admin/sites", { token: sessionB.access_token }))
    ).toThrow(AdminHttpError);

    // 新密码可登录，旧密码失效
    expect(authenticateAccount("admin", "NewStrongPass#2026").profile.username).toBe("admin");
    expect(() => authenticateAccount("admin", ADMIN_PW)).toThrow(AdminHttpError);
  });
});

describe("2. 询盘 CRM、多型号 BOM、CSV 防公式注入与询盘转 FAQ 闭环", () => {
  const slug = "crm-demo";

  it("写入稳定 ID、合并双路径与容错损坏 JSONL、NaN 分页兜底、CRM 更新、CSV BOM+公式中和及询盘转 FAQ 持久保留", async () => {
    await createAndProvisionSite(
      CreateSiteFromDossierInputSchema.parse({
        slug,
        brand_en: "CRM Industrial",
        brand_zh: "智联工业",
        legal_name: "CRM Industrial Ltd",
        domain: "https://crm-demo.example",
        locales: ["en", "zh"],
        default_locale: "en",
        contact_email: "sales@crm-demo.example",
        contact_phone: "+86-755-88001122",
        address_en: "Shenzhen Park",
        address_zh: "深圳市园区",
        initial_product_name_en: "Laser Welder LW-500",
        initial_product_name_zh: "激光焊机 LW-500",
        initial_product_sku: "LW-500",
        initial_specs_markdown: "| Laser Power | 500 | W |\n| Working Bed | 1200 | mm |",
      })
    );
    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    const paths = resolveTenantWorkspacePaths(root, slug);
    promoteVersion(paths, paths.siteDir, randomUUID(), "admin");
    const site = loadPublishedSite(slug);
    expect(site).not.toBeNull();
    const productPage = site!.pages.find(
      (p) => p.locale === "en" && p.pageType === "product-detail"
    )!;
    const rfqBlock = productPage.blocks.find((b) => b.blockType === "RfqInquiryFormBlock");
    const productMeta = (rfqBlock?.props as { product?: Record<string, string> })?.product;
    expect(productMeta).toBeDefined();

    // 1. 通过公开 handleInquiry 写入带 product_context、lineItems (BOM)、requestType、quantity 的询盘
    const submitRes = await handleInquiry(
      makeReq("http://localhost/api/inquiries", {
        method: "POST",
        body: {
          tenantId: slug,
          locale: "en",
          fullName: "=cmd() Buyer",
          email: "buyer@factory.example",
          phone: "+1-555-0100",
          requirements: "@SUM(A1:A2) Need quotation for 500W laser welding cells with rotary table.",
          requestType: "bom-quotation",
          quantity: "12 units",
          productName: productMeta!.productName,
          sku: productMeta!.sku,
          specifications: productMeta!.specifications,
          sourcePage: productMeta!.sourcePage,
          lineItems: [
            {
              slug: "lw-500",
              productName: "Laser Welder LW-500",
              sku: "LW-500",
              quantity: "12",
              specifications: "500 W",
              sourcePage: productMeta!.sourcePage,
            },
          ],
        },
      })
    );
    expect(submitRes.status).toBe(200);
    const submitted = (await submitRes.json()) as { ok: boolean; id: string };
    expect(submitted.ok).toBe(true);
    expect(submitted.id).toMatch(/^[0-9a-f-]{36}$/i);

    // 2. 在主 JSONL 注入损坏行，并在旧路径 apps/platform/data/inquiries/<slug>.jsonl 写入去重行与额外历史行
    const primaryContent = readFileSync(paths.inquiriesFile, "utf8");
    writeFileSync(
      paths.inquiriesFile,
      `${primaryContent}{corrupt-json-line\n"not-an-object"\n`,
      "utf8"
    );
    const legacyDir = join(root, "apps", "platform", "data", "inquiries");
    mkdirSync(legacyDir, { recursive: true });
    const legacyOnlyId = randomUUID();
    writeFileSync(
      join(legacyDir, `${slug}.jsonl`),
      [
        primaryContent.trim(),
        JSON.stringify({
          id: legacyOnlyId,
          receivedAt: "2026-01-01T00:00:00.000Z",
          tenantId: slug,
          locale: "zh",
          fullName: "+1 历史客户",
          email: "legacy@example.org",
          phone: "13800138000",
          requirements: "需要整线交钥匙报价与冷却系统选型方案。",
        }),
      ].join("\n") + "\n",
      "utf8"
    );

    // 3. 验证 readRawInquiries（经 GET /inquiries）合并双文件、跳损坏行、保结构字段及 NaN 分页防护
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const ctx = { params: Promise.resolve({ slug }) };
    const listRes = await inquiriesGetRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/inquiries?page=NaN&page_size=not-a-number`,
        { token: adminToken }
      ),
      ctx
    );
    warnSpy.mockRestore();
    expect(listRes.status).toBe(200);
    const collection = ((await listRes.json()) as ApiResponse<SiteInquiryCollection>).data;
    expect(collection.page).toBe(1);
    expect(collection.page_size).toBe(15);
    expect(collection.total).toBe(2);

    const primaryItem = collection.list.find((item) => item.id === submitted.id)!;
    expect(primaryItem).toBeDefined();
    expect(primaryItem.request_type).toBe("bom-quotation");
    expect(primaryItem.quantity).toBe("12 units");
    expect(primaryItem.product_context).toMatchObject({
      product_name: productMeta!.productName,
      sku: productMeta!.sku,
      source_page: productMeta!.sourcePage,
    });
    expect(primaryItem.line_items).toEqual([
      expect.objectContaining({
        slug: "lw-500",
        product_name: "Laser Welder LW-500",
        sku: "LW-500",
        quantity: "12",
      }),
    ]);

    // 4. PATCH 更新 CRM 状态、负责人与备注（含潜在公式字符）
    const patchRes = await inquiriesPatchRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/inquiries`, {
        method: "PATCH",
        token: adminToken,
        body: {
          id: submitted.id,
          status: "quoted",
          owner: "Alice",
          notes: "+12345 Sent preliminary BOM quotation",
        },
      }),
      ctx
    );
    expect(patchRes.status).toBe(200);
    const patched = ((await patchRes.json()) as ApiResponse<SiteInquiryItem>).data;
    expect(patched).toMatchObject({
      id: submitted.id,
      status: "quoted",
      owner: "Alice",
      notes: "+12345 Sent preliminary BOM quotation",
    });

    const afterPatch = listSiteInquiries(slug);
    expect(afterPatch.status_counts?.quoted).toBe(1);
    expect(afterPatch.status_counts?.new).toBe(1);

    // 5. GET ?format=csv 校验 UTF-8 BOM 与公式注入中和
    const csvRes = await inquiriesGetRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/inquiries?format=csv`, {
        token: adminToken,
      }),
      ctx
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    expect(csvBuf[0]).toBe(0xef);
    expect(csvBuf[1]).toBe(0xbb);
    expect(csvBuf[2]).toBe(0xbf);
    const csvText = csvBuf.subarray(3).toString("utf8");
    expect(csvText).toContain("'=cmd() Buyer");
    expect(csvText).toContain("'+1-555-0100");
    expect(csvText).toContain("'@SUM(A1:A2)");
    expect(csvText).toContain("'+12345 Sent preliminary BOM quotation");
    expect(csvText).toContain("'+1 历史客户");

    // 6. POST 转化询盘为 source="inquiry" 待审 FAQ 草案，并在 MaintainerEngine 巡检后完整存活
    const convertRes = await inquiriesPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/inquiries`, {
        method: "POST",
        token: adminToken,
        body: { action: "convert_to_faq", id: submitted.id },
      }),
      ctx
    );
    expect(convertRes.status).toBe(201);
    const converted = (
      (await convertRes.json()) as ApiResponse<{
        draft_id: string;
        inquiry: SiteInquiryItem;
        proposal: FaqDraftProposalItem;
      }>
    ).data;
    expect(converted.proposal.source).toBe("inquiry");
    expect(converted.proposal.inquiry_id).toBe(submitted.id);
    expect(converted.proposal.status).toBe("draft_pending_review");
    expect(converted.inquiry.linked_faq_draft_id).toBe(converted.draft_id);

    // 运行 MaintainerEngine.runAutonomousSweep：source="inquiry" 待审草案不得被冲掉
    const dossier = loadTenantDossier(slug);
    const compiled = loadPublishedSite(slug)!;
    new MaintainerEngine().runAutonomousSweep({
      site: compiled,
      dossier,
      tenantWorkspaceDir: paths.dossierDir,
    });
    const storedDrafts = JSON.parse(
      readFileSync(paths.draftProposalsFile, "utf8")
    ) as { proposals: Array<{ source?: string; inquiry_id?: string; status: string }> };
    expect(storedDrafts.proposals).toContainEqual(
      expect.objectContaining({
        source: "inquiry",
        inquiry_id: submitted.id,
        status: "draft_pending_review",
      })
    );
  });
});

describe("3. 管理总览与站点列表故障隔离", () => {
  it("单个损坏工作区平稳降级且不拖垮 /api/admin/dashboard 与 /api/admin/sites，同时聚合待办计数", async () => {
    const healthySlug = "healthy-plant";
    await createAndProvisionSite(
      CreateSiteFromDossierInputSchema.parse({
        slug: healthySlug,
        brand_en: "Healthy Plant",
        brand_zh: "正常站点",
        legal_name: "Healthy Plant Co., Ltd.",
        domain: "https://healthy-plant.example",
        locales: ["en", "zh"],
        default_locale: "en",
        contact_email: "hi@healthy-plant.example",
        contact_phone: "13900001111",
        address_en: "Suzhou Industrial Park",
        address_zh: "江苏省苏州市工业园区",
        initial_product_name_en: "Press H1",
        initial_product_name_zh: "压机 H1",
        initial_product_sku: "H-1",
        initial_specs_markdown: "| Force | 50 | kN |\n| Stroke | 120 | mm |",
      })
    );
    // 发布正常站点，使其产生 1 条待审 FAQ 草案 + 1 条正式新询盘
    const healthyPaths = resolveTenantWorkspacePaths(root, healthySlug);
    promoteVersion(healthyPaths, healthyPaths.siteDir, randomUUID(), "admin");
    await executeSiteMaintenance(healthySlug);
    const inqRes = await handleInquiry(
      makeReq("http://localhost/api/inquiries", {
        method: "POST",
        body: {
          tenantId: healthySlug,
          locale: "en",
          fullName: "Buyer One",
          email: "buyer1@example.org",
          requirements: "Please send price and delivery time for H-1 press.",
        },
      })
    );
    expect(inqRes.status).toBe(200);

    // 注入损坏工作区 broken-plant
    const brokenDir = join(root, "workspaces", "broken-plant", "dossier");
    mkdirSync(brokenDir, { recursive: true });
    writeFileSync(join(brokenDir, "dossier.json"), "{ corrupted json !!!", "utf8");

    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const dashRes = await dashboardRoute(
      makeReq("http://localhost/api/admin/dashboard", { token: adminToken })
    );
    const sitesRes = await listSitesRoute(
      makeReq("http://localhost/api/admin/sites", { token: adminToken })
    );
    errSpy.mockRestore();

    expect(dashRes.status).toBe(200);
    expect(sitesRes.status).toBe(200);

    const dash = ((await dashRes.json()) as ApiResponse<AdminDashboardSummary>).data;
    const sites = ((await sitesRes.json()) as ApiResponse<TenantSiteItem[]>).data;

    expect(dash.degraded_sites).toEqual(["broken-plant"]);
    expect(dash.new_inquiries_total).toBe(1);
    expect(dash.pending_faq_drafts_total).toBeGreaterThanOrEqual(1);
    expect(sites.find((s) => s.slug === "broken-plant")).toMatchObject({
      slug: "broken-plant",
      degraded: true,
    });
    expect(sites.find((s) => s.slug === healthySlug)?.degraded).toBeUndefined();
  });
});

describe("4. FAQ 飞轮线上热发布、编辑/驳回/批量审批与纯中文站去重修复", () => {
  it("已上线站点审批编辑后 FAQ 立即晋升新不可变版本并保留上一版回滚指针", async () => {
    const slug = "live-faq-site";
    const v1 = await buildDeliverableCandidate(slug, {
      includeTwoProducts: true,
      productFaqCount: 2,
    });
    seedBrowserProof(slug, v1);
    await decideVersion(slug, "admin", { action: "publish", run_id: v1.run_id });

    const paths = resolveTenantWorkspacePaths(root, slug);
    expect(deployment(paths)?.active?.id).toBe(v1.run_id);

    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    const ctx = { params: Promise.resolve({ slug }) };

    // 执行巡检生成 2 款产品的待审 FAQ 草案
    const sweepRes = await maintainPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/maintain`, {
        method: "POST",
        token: adminToken,
      }),
      ctx
    );
    expect(sweepRes.status).toBe(200);
    const sweep = ((await sweepRes.json()) as ApiResponse<MaintenanceExecutionSummary>).data;
    expect(sweep.proposals).toHaveLength(2);
    const [firstDraft, secondDraft] = sweep.proposals;

    // 1. 编辑后审批第一条 FAQ
    const editedQuestion = "What verified mounting bed size does P4 provide?";
    const editedAnswer = "Verified bed width is 240 mm with 400 W rated drive power.";
    const approveRes = await maintainPutRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/maintain`, {
        method: "PUT",
        token: adminToken,
        body: {
          action: "approve",
          proposal_id: firstDraft.id,
          question: { en: editedQuestion },
          answer: { en: editedAnswer },
          source_ref: "drawings.txt#P4-verified",
        },
      }),
      ctx
    );
    expect(approveRes.status).toBe(200);
    const approved = ((await approveRes.json()) as ApiResponse<MaintenanceExecutionSummary>).data;
    expect(approved.live_updated).toBe(true);
    expect(approved.published_release_id).toBeTruthy();
    expect(approved.published_release_id).not.toBe(v1.run_id);

    // 验证线上 loadPublishedSite 立即包含新 FAQ 且 previous 保留 v1
    const liveAfterApprove = loadPublishedSite(slug)!;
    const allLiveText = JSON.stringify(liveAfterApprove);
    expect(allLiveText).toContain(editedQuestion);
    expect(allLiveText).toContain(editedAnswer);
    const depState = deployment(paths)!;
    expect(depState.active?.id).toBe(approved.published_release_id);
    expect(depState.previous?.id).toBe(v1.run_id);

    // 2. 驳回第二条草案并确认再次巡检不会复活
    const remaining = approved.proposals.find(
      (p) => p.productSlug === secondDraft.productSlug && p.status === "draft_pending_review"
    )!;
    const rejectRes = await maintainPutRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/maintain`, {
        method: "PUT",
        token: adminToken,
        body: {
          action: "reject",
          proposal_id: remaining.id,
          reason: "该型号即将停产，无需补充问答",
        },
      }),
      ctx
    );
    expect(rejectRes.status).toBe(200);
    const rejectedSummary = (
      (await rejectRes.json()) as ApiResponse<MaintenanceExecutionSummary>
    ).data;
    expect(
      rejectedSummary.proposals.find((p) => p.productSlug === secondDraft.productSlug)
    ).toMatchObject({
      status: "rejected",
      rejected_reason: "该型号即将停产，无需补充问答",
    });

    const afterRejectSweep = await executeSiteMaintenance(slug, "admin");
    expect(afterRejectSweep.drafted_faq_count).toBe(0);
  });

  it("支持一次批量审批多条草案并同步重编上线", async () => {
    const slug = "batch-faq-site";
    const v1 = await buildDeliverableCandidate(slug, {
      includeTwoProducts: true,
      productFaqCount: 2,
    });
    seedBrowserProof(slug, v1);
    await decideVersion(slug, "admin", { action: "publish", run_id: v1.run_id });

    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    const ctx = { params: Promise.resolve({ slug }) };
    const swept = await executeSiteMaintenance(slug, "admin");
    const pendingIds = swept.proposals
      .filter((p) => p.status === "draft_pending_review")
      .map((p) => p.id);
    expect(pendingIds).toHaveLength(2);

    const batchRes = await maintainPutRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/maintain`, {
        method: "PUT",
        token: adminToken,
        body: { action: "batch_approve", proposal_ids: pendingIds },
      }),
      ctx
    );
    expect(batchRes.status).toBe(200);
    const result = ((await batchRes.json()) as ApiResponse<MaintenanceExecutionSummary>).data;
    expect(result.live_updated).toBe(true);
    expect(result.drafted_faq_count).toBe(0);
    expect(result.proposals.every((p) => p.status === "approved")).toBe(true);
    const dossier = loadTenantDossier(slug);
    expect(dossier.products[0].faqs.length).toBe(3);
    expect(dossier.products[1].faqs.length).toBe(3);
  });

  it("纯中文站点（无 en 键）审批 FAQ 不会触发 undefined === undefined 误判重复", async () => {
    const slug = "zh-only-site";
    await createAndProvisionSite(
      CreateSiteFromDossierInputSchema.parse({
        slug,
        brand_en: "ZhongHua CNC",
        brand_zh: "中华数控",
        legal_name: "中华数控装备有限公司",
        domain: "https://zh-only-site.example",
        locales: ["zh"],
        default_locale: "zh",
        contact_email: "info@zh-only-site.example",
        contact_phone: "400-800-1234",
        address_en: "Wuxi",
        address_zh: "无锡市高新区",
        initial_product_name_en: "CNC Lathe Z1",
        initial_product_name_zh: "数控车床 Z1",
        initial_product_sku: "Z-1",
        initial_specs_markdown: "| 功率 | 15 | kW |\n| 转速 | 4000 | rpm |",
      })
    );
    // 预置一条不含 en 键的纯中文既有 FAQ
    const paths = resolveTenantWorkspacePaths(root, slug);
    const dossier = loadTenantDossier(slug);
    dossier.products[0].faqs = [
      {
        question: { zh: "如何预约出厂验收？" },
        answer: { zh: "发货前七天可预约现场试切验收。" },
        verifiedSource: "manual.pdf#p8",
      },
    ];
    writeJson(paths.dossierFile, dossier);

    const swept = await executeSiteMaintenance(slug, "admin");
    expect(swept.proposals).toHaveLength(1);
    expect(swept.proposals[0].proposedFaq.question.en).toBeUndefined();
    expect(swept.proposals[0].proposedFaq.question.zh).toBeTruthy();

    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    const approveRes = await maintainPutRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/maintain`, {
        method: "PUT",
        token: adminToken,
        body: { action: "approve", proposal_id: swept.proposals[0].id },
      }),
      { params: Promise.resolve({ slug }) }
    );
    expect(approveRes.status).toBe(200);
    expect(loadTenantDossier(slug).products[0].faqs).toHaveLength(2);
  });
});

describe("5. 独立站导出、多版本回滚、纯 Node ZIP、原始媒体、画像事实与设计台/优化撤销", () => {
  it("发布后编辑画像事实与设计台草稿不阻断线上版导出，eject 脱敏相对路径且下载有效 PKZIP", async () => {
    const slug = "eject-zip-site";
    const v1 = await buildDeliverableCandidate(slug, { brandEn: "Eject Precision V1" });
    seedBrowserProof(slug, v1);
    await decideVersion(slug, "admin", { action: "publish", run_id: v1.run_id });
    const adminLogin = authenticateAccount("admin", ADMIN_PW);
    const adminToken = adminLogin.access_token;
    const tenantToken = authenticateAccount("demo_operator", TENANT_PW).access_token;
    const liveBefore = liveDirectory(root, slug)!;
    const expectedSiteJson = readFileSync(join(liveBefore, "src/data/site.json"));

    // 发布后修改企业画像事实（更新 dossier.json）
    await saveProfileFacts(
      slug,
      {
        company: {
          phone: { value: "+86-755-99990000", source: "updated-card.pdf#p1" },
        },
        products: [],
      },
      "admin"
    );

    // 发布后保存设计台草稿（更新 design.json）
    await saveDesignStudioDraft(
      slug,
      {
        design_tokens: { density: "compact" },
        theme_overrides: { cardRadiusPx: 14 },
      },
      adminLogin.profile
    );

    // 导出正式发布版不应被草稿/事实变更阻断
    const exported = exportApprovedSite(slug);
    expect(exported.download_url).toBe(`/api/admin/sites/${slug}/eject/download`);
    expect(readFileSync(join(exported.output_dir, "src/data/site.json"))).toEqual(
      expectedSiteJson
    );

    // POST /eject 返回脱敏相对路径，不泄露宿主机根目录
    const ctx = { params: Promise.resolve({ slug }) };
    const ejectRes = await ejectPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/eject`, {
        method: "POST",
        token: adminToken,
        body: { action: "export" },
      }),
      ctx
    );
    expect(ejectRes.status).toBe(200);
    const ejectBody = ((await ejectRes.json()) as ApiResponse<WorkspaceSyncResult>).data;
    expect(isAbsolute(ejectBody.output_dir)).toBe(false);
    expect(ejectBody.output_dir).not.toContain(root);
    expect(ejectBody.download_url).toBe(`/api/admin/sites/${slug}/eject/download`);

    // 租户下载返回 403；管理员下载返回标准 PKZIP 且可用 zlib.inflateRawSync 解压核对
    const tenantDownload = await ejectDownloadRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/eject/download`, {
        token: tenantToken,
      }),
      ctx
    );
    expect(tenantDownload.status).toBe(403);

    const zipRes = await ejectDownloadRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/eject/download`, {
        token: adminToken,
      }),
      ctx
    );
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get("content-type")).toBe("application/zip");
    expect(zipRes.headers.get("content-disposition")).toContain(`${slug}-standalone.zip`);

    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    const entries = parseAndInflateZip(zipBuf);
    expect(entries.size).toBeGreaterThan(5);
    expect(entries.get("src/data/site.json")).toEqual(expectedSiteJson);
  });

  it("多版本发布 v1 -> v2 -> v3 后可通过 recent_releases 回滚到 v1", async () => {
    const slug = "multi-rollback-site";
    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;

    const v1 = await buildDeliverableCandidate(slug, { brandEn: "Release Brand V1" });
    seedBrowserProof(slug, v1);
    await decideVersion(slug, "admin", { action: "publish", run_id: v1.run_id });

    const v2 = await buildDeliverableCandidate(slug, { brandEn: "Release Brand V2" });
    seedBrowserProof(slug, v2);
    await decideVersion(slug, "admin", { action: "publish", run_id: v2.run_id });

    const v3 = await buildDeliverableCandidate(slug, { brandEn: "Release Brand V3" });
    seedBrowserProof(slug, v3);
    await decideVersion(slug, "admin", { action: "publish", run_id: v3.run_id });

    const versionsBefore = await buildVersions(slug, true);
    expect(versionsBefore.live).toBe(v3.run_id);
    expect(versionsBefore.recent_releases?.map((r) => r.id)).toEqual([
      v3.run_id,
      v2.run_id,
      v1.run_id,
    ]);

    // 通过 API 指定 target_release_id 回滚至更早的 v1
    const rbRes = await buildVersionsPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/build-versions`, {
        method: "POST",
        token: adminToken,
        body: {
          action: "rollback",
          run_id: v1.run_id,
          target_release_id: v1.run_id,
        },
      }),
      { params: Promise.resolve({ slug }) }
    );
    expect(rbRes.status).toBe(200);
    const versionsAfter = ((await rbRes.json()) as ApiResponse<BuildVersions>).data;
    expect(versionsAfter.live).toBe(v1.run_id);
    expect(versionsAfter.previous).toBe(v3.run_id);
    expect(loadPublishedSite(slug)?.brandName.en).toBe("Release Brand V1");

    // 也直接验证底层 rollbackVersion 支持从 v1 跳回 v2
    const paths = resolveTenantWorkspacePaths(root, slug);
    rollbackVersion(paths, undefined, "admin", v2.run_id);
    expect(loadPublishedSite(slug)?.brandName.en).toBe("Release Brand V2");
  });

  it("/preview/[slug]/raw/media/[file] 校验 raw 作用域 Cookie，阻断越权遍历与 SVG", async () => {
    const slug = "raw-media-site";
    await createAndProvisionSite(
      CreateSiteFromDossierInputSchema.parse({
        slug,
        brand_en: "Raw Media Co",
        brand_zh: "原始媒体站",
        legal_name: "Raw Media Co Ltd",
        domain: "https://raw-media-site.example",
        locales: ["en"],
        default_locale: "en",
        contact_email: "media@raw-media-site.example",
        contact_phone: "12345678",
        address_en: "Shanghai Zhangjiang Park",
        address_zh: "上海市浦东新区张江园区",
        initial_product_name_en: "Cam M1",
        initial_product_name_zh: "相机 M1",
        initial_product_sku: "M-1",
        initial_specs_markdown: "| Resolution | 12 | MP |\n| Weight | 2 | kg |",
      })
    );

    const paths = resolveTenantWorkspacePaths(root, slug);
    mkdirSync(paths.rawMediaDir, { recursive: true });
    const realPhoto = makeFakeJpeg(800, 600, 0x42);
    writeFileSync(join(paths.rawMediaDir, "machine-front.jpg"), realPhoto);
    writeFileSync(
      join(paths.rawMediaDir, "vector-xss.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      "utf8"
    );

    const adminToken = authenticateAccount("admin", ADMIN_PW).access_token;
    const authedReq = makeReq(`http://localhost/api/admin/sites/${slug}/media`, {
      token: adminToken,
    });
    const rawCookie = signPreview(authedReq, slug, "raw");
    const liveCookie = signPreview(authedReq, slug, "live");

    // 无 Cookie 或错误作用域 Cookie 均返回 404
    expect(
      (
        await previewMediaGetRoute(
          makeReq(`http://localhost/preview/${slug}/raw/media/machine-front.jpg`),
          { params: Promise.resolve({ tenantId: slug, runId: "raw", file: ["machine-front.jpg"] }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await previewMediaGetRoute(
          makeReq(`http://localhost/preview/${slug}/raw/media/machine-front.jpg`, {
            cookie: `${PREVIEW_COOKIE}=${liveCookie}`,
          }),
          { params: Promise.resolve({ tenantId: slug, runId: "raw", file: ["machine-front.jpg"] }) }
        )
      ).status
    ).toBe(404);

    // 有效 raw Cookie 可读取白名单位图
    const okMedia = await previewMediaGetRoute(
      makeReq(`http://localhost/preview/${slug}/raw/media/machine-front.jpg`, {
        cookie: `${PREVIEW_COOKIE}=${rawCookie}`,
      }),
      { params: Promise.resolve({ tenantId: slug, runId: "raw", file: ["machine-front.jpg"] }) }
    );
    expect(okMedia.status).toBe(200);
    expect(okMedia.headers.get("content-type")).toBe("image/jpeg");
    expect(okMedia.headers.get("cache-control")).toBe("private, no-store");
    expect(Buffer.from(await okMedia.arrayBuffer())).toEqual(realPhoto);

    // 拦截 SVG 与路径遍历
    expect(
      (
        await previewMediaGetRoute(
          makeReq(`http://localhost/preview/${slug}/raw/media/vector-xss.svg`, {
            cookie: `${PREVIEW_COOKIE}=${rawCookie}`,
          }),
          { params: Promise.resolve({ tenantId: slug, runId: "raw", file: ["vector-xss.svg"] }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await previewMediaGetRoute(
          makeReq(`http://localhost/preview/${slug}/raw/media/..`, {
            cookie: `${PREVIEW_COOKIE}=${rawCookie}`,
          }),
          {
            params: Promise.resolve({
              tenantId: slug,
              runId: "raw",
              file: ["..", "dossier.json"],
            }),
          }
        )
      ).status
    ).toBe(404);
  });

  it("saveProfileFacts 消除 mediaAssets 缺口、保留次要相册图并对新增规格键去重", async () => {
    const slug = "facts-integrity-site";
    await createAndProvisionSite(
      CreateSiteFromDossierInputSchema.parse({
        slug,
        brand_en: "Facts Integrity",
        brand_zh: "事实完整性",
        legal_name: "Facts Integrity Ltd",
        domain: "https://facts-integrity.example",
        locales: ["en", "zh"],
        default_locale: "en",
        contact_email: "facts@facts-integrity.example",
        contact_phone: "10086",
        address_en: "Ningbo Beilun Zone",
        address_zh: "浙江省宁波市北仑开发区",
        initial_product_name_en: "Pump P1",
        initial_product_name_zh: "泵 P1",
        initial_product_sku: "P-1",
        initial_specs_markdown: "| Weight | 120 | kg |\n| Flow | 40 | L/min |",
      })
    );

    const paths = resolveTenantWorkspacePaths(root, slug);
    const dossier = loadTenantDossier(slug);
    const productSlug = dossier.products[0].slug;
    mkdirSync(paths.rawMediaDir, { recursive: true });
    writeFileSync(join(paths.rawMediaDir, "secondary-detail.jpg"), makeFakeJpeg(600, 400, 0x21));
    writeFileSync(join(paths.rawMediaDir, "new-hero.jpg"), makeFakeJpeg(900, 600, 0x77));

    // 为产品设置一张已有相册图，并登记 mediaAssets 待补缺口
    dossier.products[0].mediaAssets = [
      {
        path: "/media/secondary-detail.jpg",
        alt: { en: "Side view", zh: "侧面图" },
        width: 600,
        height: 400,
        isHero: true,
        verifiedSource: "catalog.pdf#p4",
      },
    ];
    writeJson(paths.dossierFile, dossier);
    writeJson(join(paths.rawDir, "supplement.json"), {
      generated_at: "2026-12-01T00:00:00.000Z",
      gaps: [
        { field: `products.${productSlug}.mediaAssets`, label: "产品实拍图" },
        { field: "contact.phone", label: "联系电话" },
      ],
    });
    writeFileSync(join(paths.rawDir, "supplement.md"), "# 待补充资料\n", "utf8");

    const saved = await saveProfileFacts(
      slug,
      {
        company: {},
        products: [
          {
            slug: productSlug,
            photo: { path: "/media/new-hero.jpg", source: "catalog.pdf#p2" },
            specs: [
              { label_zh: "净重", label_en: "Weight", value: "118", unit: "kg", source: "spec.pdf#p1" },
              { label_zh: "毛重", label_en: "Weight", value: "132", unit: "kg", source: "spec.pdf#p2" },
              { label_zh: "表面硬度", label_en: "硬度", value: "60", unit: "HRC", source: "spec.pdf#p3" },
            ],
          },
        ],
      },
      "admin"
    );

    expect(saved.removed_gaps).toBe(1);
    expect(readPendingGaps(slug).map((g) => g.field)).toEqual(["contact.phone"]);

    const updatedProduct = loadTenantDossier(slug).products[0];
    expect(updatedProduct.mediaAssets).toHaveLength(2);
    expect(updatedProduct.mediaAssets[0]).toMatchObject({
      path: "/media/new-hero.jpg",
      isHero: true,
      width: 900,
      height: 600,
    });
    expect(updatedProduct.mediaAssets[1]).toMatchObject({
      path: "/media/secondary-detail.jpg",
      isHero: false,
    });

    const specKeys = updatedProduct.specs.map((s) => s.key);
    expect(new Set(specKeys).size).toBe(specKeys.length);
    expect(specKeys).toEqual(expect.arrayContaining(["weight", "weight_2", "weight_3", "spec"]));
  });

  it("saveDesignStudioDraft 放行 dark-tech 暗底对比度与 heroCarousel: null 重置；undoOptimize 保护封存 validation.json 并恢复 preferences.json", async () => {
    const slug = "studio-undo-site";
    const initialRun = await buildDeliverableCandidate(slug, { brandEn: "Studio Undo Co" });
    seedBrowserProof(slug, initialRun);
    const verified = verifyCandidate(slug, initialRun.run_id);
    expect(verified.outcome).toBe("deliverable");

    const adminLogin = authenticateAccount("admin", ADMIN_PW);
    const paths = resolveTenantWorkspacePaths(root, slug);
    const prefFile = join(paths.dossierDir, "preferences.json");

    // 1. 先启用 heroCarousel: true（写入 design.json 与 preferences.json），再通过 null 重置回自动策略
    const enableRes = await saveDesignStudioDraft(
      slug,
      {
        design_tokens: {
          surfaceMood: "dark-tech",
          primaryColor: "#38BDF8",
          accentColor: "#FBBF24",
          heroCarousel: true,
        },
      },
      adminLogin.profile
    );
    expect(enableRes.state.design_tokens.surfaceMood).toBe("dark-tech");
    expect(enableRes.state.design_tokens.primaryColor).toBe("#38BDF8");
    expect(enableRes.state.design_tokens.heroCarousel).toBe(true);
    expect(existsSync(prefFile)).toBe(true);
    expect(JSON.parse(readFileSync(prefFile, "utf8")).long_term.heroCarousel).toBe(true);

    const resetRes = await saveDesignStudioDraft(
      slug,
      {
        design_tokens: { heroCarousel: null },
      },
      adminLogin.profile
    );
    expect(resetRes.state.design_tokens.heroCarousel).toBeUndefined();
    const designDisk = JSON.parse(readFileSync(paths.designFile, "utf8")) as {
      designTokens: Record<string, unknown>;
    };
    expect("heroCarousel" in designDisk.designTokens).toBe(false);
    expect(
      "heroCarousel" in
        (JSON.parse(readFileSync(prefFile, "utf8")) as { long_term: Record<string, unknown> })
          .long_term
    ).toBe(false);

    // 2. 验证 undoOptimize 既不篡改历史封存候选的 validation.json，又完整恢复 preferences.json
    const validationFile = buildFiles(root, slug, initialRun.run_id).validation;
    expect(existsSync(validationFile)).toBe(true);
    const sealedValidationBefore = readFileSync(validationFile, "utf8");
    const prefsBeforeOptimize = readFileSync(prefFile, "utf8");

    agentMock.getAgentStatus.mockReturnValue({
      configured: true,
      provider: "codex-cli",
      engine: "codex-cli",
    });
    agentMock.runAgentTask.mockResolvedValueOnce({
      engine: "codex-cli",
      runId: "opt-undo-run-1",
      text: JSON.stringify({
        hero: "keep",
        cards: "elevated",
        journey: "keep",
        detail: "keep",
        primary_color: "keep",
        accent_color: "keep",
        density: "compact",
        reply: "已切换为紧凑版面密度与投影卡片。",
      }),
    });

    const optimized = await optimizeSite(slug, "卡片加投影并调紧凑", "admin", undefined, {
      rememberPreference: true,
    });
    expect(optimized.turn.status).toBe("applied");
    expect(readFileSync(prefFile, "utf8")).not.toBe(prefsBeforeOptimize);

    const undone = await undoOptimize(slug, "admin");
    expect(undone.turn.status).toBe("undone");
    expect(readFileSync(validationFile, "utf8")).toBe(sealedValidationBefore);
    expect(readFileSync(prefFile, "utf8")).toBe(prefsBeforeOptimize);
  });

  it("FAQ 连续热发布（v1 -> faq1 -> faq2）保留来源血缘可导出 ZIP、不泄漏未发布设计台草稿、candidate_id 准确且支持回滚到 v1", async () => {
    const slug = "faq-lineage-eject-site";
    const v1 = await buildDeliverableCandidate(slug, {
      brandEn: "Lineage Press Works",
      includeTwoProducts: true,
      productFaqCount: 2,
    });
    seedBrowserProof(slug, v1);
    await decideVersion(slug, "admin", { action: "publish", run_id: v1.run_id });

    const adminLogin = authenticateAccount("admin", ADMIN_PW);
    const adminToken = adminLogin.access_token;
    const ctx = { params: Promise.resolve({ slug }) };

    // 1. 巡检生成 2 条待审 FAQ，审批 FAQ #1 晋升为 faq1
    const swept = await executeSiteMaintenance(slug, "admin");
    expect(swept.proposals).toHaveLength(2);
    const [draft1, draft2] = swept.proposals;

    const faq1Question = "What mounting fixture tolerance does P4 support?";
    const faq1Answer = "P4 holds a verified 240 mm bed width at 400 W rated drive output.";
    const approve1Res = await maintainPutRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/maintain`, {
        method: "PUT",
        token: adminToken,
        body: {
          action: "approve",
          proposal_id: draft1.id,
          question: { en: faq1Question },
          answer: { en: faq1Answer },
          source_ref: "drawings.txt#P4-faq1",
        },
      }),
      ctx
    );
    expect(approve1Res.status).toBe(200);
    const approve1 = ((await approve1Res.json()) as ApiResponse<MaintenanceExecutionSummary>).data;
    expect(approve1.live_updated).toBe(true);
    const faq1Id = approve1.published_release_id!;
    expect(faq1Id).toBeTruthy();
    expect(faq1Id).not.toBe(v1.run_id);

    // 2. FAQ 晋升后 listAuthorizedSites 不得误报已发布构建为 candidate_id
    const sitesAfterFaq1 = await listAuthorizedSites(adminLogin.profile);
    expect(sitesAfterFaq1.find((s) => s.slug === slug)?.candidate_id).toBeUndefined();

    // 3. FAQ #1 线上版支持 POST /eject 与 GET /eject/download，且解压后的 site.json 包含 FAQ #1
    const eject1Res = await ejectPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/eject`, {
        method: "POST",
        token: adminToken,
        body: { action: "export" },
      }),
      ctx
    );
    expect(eject1Res.status).toBe(200);

    const zip1Res = await ejectDownloadRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/eject/download`, { token: adminToken }),
      ctx
    );
    expect(zip1Res.status).toBe(200);
    const zip1Entries = parseAndInflateZip(Buffer.from(await zip1Res.arrayBuffer()));
    const zip1SiteJson = zip1Entries.get("src/data/site.json")!.toString("utf8");
    expect(zip1SiteJson).toContain(faq1Question);
    expect(zip1SiteJson).toContain(faq1Answer);

    // 4. 保存未发布的设计台草稿（修改 primaryColor），再审批 FAQ #2 -> 不泄漏未发布配色，同时准确报告 candidate_id
    const studioDraft = await saveDesignStudioDraft(
      slug,
      {
        design_tokens: { primaryColor: "#1E3A8A" },
      },
      adminLogin.profile
    );
    expect(studioDraft.candidate_run_id).toBeTruthy();

    const remainingDraft2 = approve1.proposals.find(
      (p) => p.productSlug === draft2.productSlug && p.status === "draft_pending_review"
    )!;
    const faq2Question = "What stamping bed capacity does P8 provide?";
    const faq2Answer = "P8 provides a verified 380 mm bed driven by a 1500 W hydraulic motor.";
    const approve2Res = await maintainPutRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/maintain`, {
        method: "PUT",
        token: adminToken,
        body: {
          action: "approve",
          proposal_id: remainingDraft2.id,
          question: { en: faq2Question },
          answer: { en: faq2Answer },
          source_ref: "drawings.txt#P8-faq2",
        },
      }),
      ctx
    );
    expect(approve2Res.status).toBe(200);
    const approve2 = ((await approve2Res.json()) as ApiResponse<MaintenanceExecutionSummary>).data;
    expect(approve2.live_updated).toBe(true);
    const faq2Id = approve2.published_release_id!;
    expect(faq2Id).toBeTruthy();
    expect(faq2Id).not.toBe(faq1Id);

    const liveAfterFaq2 = loadPublishedSite(slug)!;
    expect(JSON.stringify(liveAfterFaq2)).toContain(faq1Question);
    expect(JSON.stringify(liveAfterFaq2)).toContain(faq2Question);
    expect(liveAfterFaq2.designTokens.primaryColor).toBe("#102030");
    expect(liveAfterFaq2.designTokens.primaryColor).not.toBe("#1E3A8A");

    const zip2Res = await ejectDownloadRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/eject/download`, { token: adminToken }),
      ctx
    );
    expect(zip2Res.status).toBe(200);
    const zip2Entries = parseAndInflateZip(Buffer.from(await zip2Res.arrayBuffer()));
    const zip2Site = JSON.parse(
      zip2Entries.get("src/data/site.json")!.toString("utf8")
    ) as { designTokens: { primaryColor: string } };
    expect(zip2Entries.get("src/data/site.json")!.toString("utf8")).toContain(faq2Question);
    expect(zip2Site.designTokens.primaryColor).toBe("#102030");

    const sitesAfterStudioAndFaq2 = await listAuthorizedSites(adminLogin.profile);
    expect(sitesAfterStudioAndFaq2.find((s) => s.slug === slug)?.candidate_id).toBe(
      studioDraft.candidate_run_id
    );

    // 5. 回滚至初始版本 v1 并确认线上站点恢复为 v1
    await decideVersion(slug, "admin", {
      action: "rollback",
      run_id: v1.run_id,
      target_release_id: v1.run_id,
    });
    const restoredV1 = loadPublishedSite(slug)!;
    expect(deployment(resolveTenantWorkspacePaths(root, slug))?.active?.id).toBe(v1.run_id);
    expect(JSON.stringify(restoredV1)).not.toContain(faq1Question);
    expect(JSON.stringify(restoredV1)).not.toContain(faq2Question);
    expect(restoredV1.designTokens.primaryColor).toBe("#102030");
  });
});
