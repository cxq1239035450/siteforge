/**
 * @file 独立站自主文章排版与热发布闭环测试套件（Wave 4A · A2）
 * @description 覆盖 SiteArticleSchema 安全校验、文章编译与零污染 SSR、
 * 后台 API 权限边界与 raw 预览 Cookie、选题与多语生成、已核验媒体白名单拦截、
 * 热发布血缘与设计台草稿隔离、独立站导出 PKZIP、编辑自动重编、下线/删除与多版本回滚。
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
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  SiteArticleSchema,
  type ApiResponse,
  type ArticleMutationResponse,
  type ArticleTopicSuggestion,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type SiteArticle,
  type SiteArticlesWorkspaceResponse,
  type SiteBuildRun,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  readWorkspaceArticles,
  resolveTenantWorkspacePaths,
  writeWorkspaceBlueprint,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import {
  BlockRenderer,
  StorefrontShell,
  type ShellPageData,
  type ShellSiteData,
  type StorefrontBlock,
} from "@siteforge/storefront-ui";

const REPO_ROOT = process.cwd();
const platformRequire = createRequire(
  join(REPO_ROOT, "apps/platform/package.json")
);
const { createElement } = platformRequire("react") as typeof import("react");
const { renderToStaticMarkup } = platformRequire(
  "react-dom/server"
) as typeof import("react-dom/server");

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
import { buildFiles, writeJson } from "../apps/platform/src/lib/build-files";
import { PREVIEW_COOKIE } from "../apps/platform/src/lib/build-preview";
import {
  decideVersion,
  exportApprovedSite,
} from "../apps/platform/src/lib/build-versions";
import {
  CONTENT_RELEASE_META_FILE,
  readContentReleaseMeta,
} from "../apps/platform/src/lib/content-release";
import { saveDesignStudioDraft } from "../apps/platform/src/lib/design-studio";
import {
  deployment,
  liveDirectory,
  rollbackVersion,
} from "../apps/platform/src/lib/release-store";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { loadPublishedSite } from "../apps/platform/src/lib/tenant-store";
import {
  GET as articlesGetRoute,
  POST as articlesPostRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/articles/route";
import {
  DELETE as articleDeleteRoute,
  GET as articleDetailGetRoute,
  PATCH as articlePatchRoute,
  PUT as articlePutRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/articles/[articleId]/route";
import { GET as ejectDownloadRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/eject/download/route";

const ADMIN_PW = "PillarArtAdmin#2026";
const TENANT_PW = "PillarArtTenant#2026";

const STUDIO_POLLUTION_RE =
  /data-sf-(?:target|block-id|block-type|variant|inspectable|slide|slot|canonical|interactive-control|source)|StudioPreviewBridge|sf-studio|antd/i;

type RouteRequest = Parameters<typeof articlesGetRoute>[0];

let root = "";

/** 计算缓冲区 SHA-256 十六进制摘要。 */
function sha256Hex(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

/** 构造带 Bearer 令牌与可选 JSON 请求体的 NextRequest 兼容请求。 */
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

/** 提取响应头中的全部 Set-Cookie 值，兼容 Node 与 NextResponse。 */
function readSetCookieHeaders(res: Response): string[] {
  const headersWithList = res.headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof headersWithList.getSetCookie === "function") {
    return headersWithList.getSetCookie();
  }
  const combined = res.headers.get("set-cookie");
  return combined ? [combined] : [];
}

/** 生成满足尺寸与指纹校验的最小合法 PNG 缓冲。 */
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

/** 构造覆盖 5 种排版段落与中英双语的完整标准文章样本。 */
function buildRichSampleArticle(
  overrides: Partial<SiteArticle> = {}
): SiteArticle {
  return SiteArticleSchema.parse({
    id: "art-press-guide-01",
    slug: "benchtop-press-selection-guide",
    status: "published",
    layout: "editorial-guide",
    category: "Engineering Guide",
    tags: ["Presses", "Spec Matrix"],
    locales: ["en", "zh"],
    title: {
      en: "Benchtop Assembly Press Selection Guide: Bed Width and Motor Sizing",
      zh: "台式装配压机选型指南：工作台面宽度与电机功率核对",
    },
    summary: {
      en: "Compare verified 240 mm and 380 mm work beds, rated drive power, and fixture tolerance checklists.",
      zh: "基于核验档案对比 240 mm 与 380 mm 工作台面、额定驱动功率与治具装配核对清单。",
    },
    seoTitle: {
      en: "Benchtop Assembly Press Selection Guide",
      zh: "台式装配压机选型指南",
    },
    seoDescription: {
      en: "Verified engineering comparison of P4 and P8 industrial assembly presses.",
      zh: "P4 与 P8 工业装配压机核验参数对比与采购选型指南。",
    },
    coverImage: "/media/press.png",
    sections: [
      {
        id: "sec-overview",
        kind: "prose",
        heading: {
          en: "1. Matching Press Bed Dimensions to Workpiece Fixtures",
          zh: "一、按工件治具尺寸核对工作台面宽度",
        },
        body: {
          en: "Benchtop press P4 provides a 240 mm mounting bed driven by a 400 W motor, while hydraulic press P8 expands to a 380 mm bed rated at 1500 W.",
          zh: "P4 台式装配压机配备 240 mm 安装台面与 400 W 电机，而 P8 液压压机扩展至 380 mm 台面与 1500 W 额定功率。",
        },
      },
      {
        id: "sec-takeaways",
        kind: "key-takeaways",
        heading: {
          en: "2. Key Procurement Checkpoints",
          zh: "二、工程采购关键核验要点",
        },
        body: {
          en: "Confirm three physical parameters before releasing tooling drawings.",
          zh: "下发治具图纸前建议重点确认以下三项核验参数。",
        },
        bullets: {
          en: [
            "P4 benchtop unit: 240 mm bed width, 400 W drive, stainless housing.",
            "P8 hydraulic frame: 380 mm bed width, 1500 W drive, dual-column structure.",
            "All dimensional tolerances trace back to factory route sheet drawings.txt.",
          ],
          zh: [
            "P4 台式机型：240 mm 台面宽度、400 W 驱动功率、不锈钢外罩。",
            "P8 液压机型：380 mm 台面宽度、1500 W 驱动功率、双柱焊接机架。",
            "全部关键尺寸均溯源至工厂工艺单 drawings.txt。",
          ],
        },
      },
      {
        id: "sec-comparison",
        kind: "comparison-table",
        heading: {
          en: "3. P4 vs P8 Verified Specification Matrix",
          zh: "三、P4 与 P8 核验规格参数对照表",
        },
        body: {
          en: "Side-by-side verified parameters extracted from the product dossier.",
          zh: "以下参数直接摘自站点核验产品档案。",
        },
        tableHeaders: {
          en: ["Model", "Bed Width", "Rated Power", "Primary Application"],
          zh: ["型号", "工作台面", "额定功率", "典型应用场景"],
        },
        tableRows: {
          en: [
            ["Press P4 (P-4)", "240 mm", "400 W", "Compact Assembly"],
            ["Press P8 (P-8)", "380 mm", "1500 W", "Heavy Stamping"],
          ],
          zh: [
            ["装配压机 P4 (P-4)", "240 mm", "400 W", "精密装配"],
            ["液压压机 P8 (P-8)", "380 mm", "1500 W", "重载冲压"],
          ],
        },
      },
      {
        id: "sec-media",
        kind: "media-callout",
        heading: {
          en: "4. Dual-Column Frame Inspection Reference",
          zh: "四、双柱焊接机架结构实拍参考",
        },
        body: {
          en: "Inspect rail parallelism and frame clearances around the mounting bed before integrating automated feeders.",
          zh: "接入自动送料机构前，请重点检查硬化导轨平行度与台面安装净空。",
        },
        imagePath: "/media/press-p8.png",
        imageCaption: {
          en: "Verified P8 dual-column hydraulic press workstation",
          zh: "核验实拍：P8 双柱液压冲压机工作台",
        },
      },
      {
        id: "sec-cta",
        kind: "cta-banner",
        heading: {
          en: "5. Request Engineering Drawing Confirmation",
          zh: "五、获取工程安装图与治具确认",
        },
        body: {
          en: "Share your fixture dimensions and cycle targets to receive verified layout drawings.",
          zh: "提交工件尺寸与节拍要求，工程团队将提供对应机型的核验安装图纸。",
        },
        ctaLabel: {
          en: "Contact Engineering",
          zh: "联系工程团队",
        },
        ctaHref: "/contact",
      },
    ],
    faqs: [
      {
        question: {
          en: "Which press model supports a 380 mm fixture bed?",
          zh: "哪款压机型号支持 380 mm 治具安装台面？",
        },
        answer: {
          en: "Hydraulic press P8 features a 380 mm mounting bed with 1500 W rated drive power.",
          zh: "P8 液压压机配备 380 mm 硬化导轨安装台面与 1500 W 额定功率。",
        },
        sourceRef: "drawings.txt#P8",
      },
      {
        question: {
          en: "What motor rating is installed on benchtop press P4?",
          zh: "P4 台式装配压机配置多大功率电机？",
        },
        answer: {
          en: "Benchtop assembly press P4 is equipped with a 400 W motor inside a stainless housing.",
          zh: "P4 台式装配压机搭载 400 W 驱动电机并配有独立不锈钢防护外罩。",
        },
        sourceRef: "drawings.txt#P4",
      },
    ],
    relatedProductSlugs: ["press-p4", "press-p8"],
    sourceRefs: ["drawings.txt#P4", "drawings.txt#P8"],
    origin: "ai-topic",
    originRef: "topic:press-selection",
    readingMinutes: 5,
    authorName: "Apex Engineering Team",
    createdAt: "2026-06-01T08:00:00.000Z",
    updatedAt: "2026-06-01T09:00:00.000Z",
    publishedAt: "2026-06-01T09:00:00.000Z",
    ...overrides,
  });
}

/** 构造双语双产品企业事实档案（含 2 张已核验实拍图与量化参数）。 */
function buildBilingualPressDossier(slug: string): EnterpriseDossier {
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
      zh: "P4 台式装配压机工作台实拍图",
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
      zh: "P8 重载液压冲压机双柱机架实拍图",
    },
  };

  return EnterpriseDossierSchema.parse({
    tenantId: slug,
    brandName: { en: "Apex Press Works", zh: "精工压机制造" },
    legalName: "Apex Press Works Ltd",
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: `https://${slug}.example`,
    industry: "industrial",
    heroMedia: photoP4,
    contact: {
      email: `inquiry@${slug}.example`,
      phone: "+86-755-12345678",
      addresses: [
        {
          label: "Factory HQ",
          countryCode: "CN",
          fullAddress: {
            en: "No. 18 Industrial Road, Shenzhen, China",
            zh: "中国深圳市工业路 18 号",
          },
        },
      ],
    },
    valueProposition: {
      headline: {
        en: "Assembly presses built for repeatable precision work cells",
        zh: "面向精密工位的工业装配与液压压机制造",
      },
      subheadline: {
        en: "Verify mounting bed dimensions and rated drive power across 240 mm and 380 mm frames.",
        zh: "覆盖 240 mm 与 380 mm 核验台面规格，提供透明参数表与治具适配支持。",
      },
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "CE"],
      factoryMetrics: [
        {
          key: "inspection_bench",
          label: { en: "Inspection Bench", zh: "出厂检测工位" },
          value: "100%",
          verifiedSource: srcP4,
        },
      ],
      clientRegions: ["North America", "Europe", "Southeast Asia"],
    },
    processSteps: [
      {
        title: { en: "Review tooling dimensions", zh: "核对治具尺寸" },
        description: {
          en: "Confirm bed width and fixture clearance against drawings.txt.",
          zh: "对照工艺图纸核对台面宽度与安装净空。",
        },
        verifiedSource: srcP4,
      },
      {
        title: { en: "Verify power rating", zh: "核验驱动功率" },
        description: {
          en: "Match 400 W or 1500 W drive specs to peak assembly load.",
          zh: "根据峰值装配载荷选择 400 W 或 1500 W 驱动配置。",
        },
        verifiedSource: srcP8,
      },
      {
        title: { en: "Approve sample run", zh: "确认打样验收" },
        description: {
          en: "Inspect finished press samples prior to batch shipment.",
          zh: "批量发货前完成实机试压与尺寸复核。",
        },
        verifiedSource: srcP4,
      },
    ],
    categories: [
      {
        slug: "presses",
        names: { en: "Assembly Presses", zh: "装配压机系列" },
        descriptions: {
          en: "Benchtop and dual-column hydraulic presses with verified bed dimensions.",
          zh: "具备核验台面尺寸与功率参数的台式及双柱液压压机。",
        },
      },
    ],
    products: [
      {
        slug: "press-p4",
        sku: "P-4",
        names: {
          en: "Benchtop Assembly Press P4",
          zh: "台式装配压机 P4",
        },
        categorySlug: "presses",
        summaries: {
          en: "240 mm mounting bed and stainless drive housing for compact assembly cells.",
          zh: "配备 240 mm 安装台面与不锈钢防护外罩，适配紧凑型装配工位。",
        },
        attributes: [],
        applications: ["Precision Assembly", "Electronics Pressing"],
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
              en: "What is the P4 mounting bed width?",
              zh: "P4 压机的安装台面宽度是多少？",
            },
            answer: {
              en: "The P4 mounting bed measures 240 mm across the work surface.",
              zh: "P4 压机安装工作台面实测宽度为 240 mm。",
            },
            verifiedSource: srcP4,
          },
          {
            question: {
              en: "How is the P4 drive assembly enclosed?",
              zh: "P4 驱动机构如何防护？",
            },
            answer: {
              en: "A stainless housing encloses the 400 W drive separately from the work bed.",
              zh: "独立不锈钢防护外罩将 400 W 驱动机构与作业台面隔离保护。",
            },
            verifiedSource: srcP4,
          },
        ],
      },
      {
        slug: "press-p8",
        sku: "P-8",
        names: {
          en: "Heavy Hydraulic Press P8",
          zh: "重载液压压机 P8",
        },
        categorySlug: "presses",
        summaries: {
          en: "380 mm hardened-rail bed and 1500 W dual-column frame for stamping fixtures.",
          zh: "380 mm 硬化导轨台面与 1500 W 双柱机架，适合重载冲压治具。",
        },
        attributes: [],
        applications: ["Heavy Stamping", "Metal Forming"],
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
              en: "What frame construction does P8 use?",
              zh: "P8 机型采用什么机架结构？",
            },
            answer: {
              en: "P8 uses a dual-column welded frame rated for 1500 W hydraulic stamping.",
              zh: "P8 采用适配 1500 W 液压冲压的双柱焊接钢结构机架。",
            },
            verifiedSource: srcP8,
          },
          {
            question: {
              en: "What bed width is verified on P8?",
              zh: "P8 核验台面宽度是多少？",
            },
            answer: {
              en: "The P8 fixture mounting bed measures 380 mm across hardened rails.",
              zh: "P8 治具安装台面在硬化导轨间的核验宽度为 380 mm。",
            },
            verifiedSource: srcP8,
          },
        ],
      },
    ],
  });
}

/** 为双语可发布站点构建隔离候选并写入全语种匹配哈希的浏览器验收证据。 */
async function buildAndPublishDeliverableSite(slug: string): Promise<{
  run: SiteBuildRun;
  dossier: EnterpriseDossier;
}> {
  const s = resolveTenantWorkspacePaths(root, slug);
  const imgP4 = makeFakePng(640, 400, 0x11);
  const imgP8 = makeFakePng(640, 400, 0x22);
  const rawDoc = Buffer.from(
    "Press P4 (240 mm bed, 400 W) and Press P8 (380 mm bed, 1500 W) verified factory route sheet."
  );
  const dossier = buildBilingualPressDossier(slug);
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
    contact: dossier.contact,
    partnerBrands: [],
    products: dossier.products.map((prod, idx) => ({
      ...prod,
      source: idx === 0 ? "drawings.txt#P4" : "drawings.txt#P8",
      category: "presses",
      review: "",
      images: [
        {
          path: idx === 0 ? "/media/press.png" : "/media/press-p8.png",
          source: idx === 0 ? "drawings.txt#P4" : "drawings.txt#P8",
          sha256: sha256Hex(idx === 0 ? imgP4 : imgP8),
        },
      ],
    })),
  });
  writeJson(s.dossierFile, dossier);
  writeWorkspaceBlueprint(s, blueprint);

  const built = await runSiteBuild({
    workspaceRoot: root,
    slug,
    mode: "rebuild",
    source: "admin",
    dossier,
    collectReference: async () => ({ blueprint, summary: "文章闭环测试蓝图" }),
    control: { actor: "admin" },
  });

  const { candidate } = buildFiles(root, slug, built.run.run_id);
  const compiledBytes = readFileSync(candidate.siteCompiledJsonFile);
  const compiled = JSON.parse(compiledBytes.toString("utf8")) as CompiledTenantSite;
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

  return { run: built.run, dossier };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-pillar-articles-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("SITEFORGE_REDIS_URL", "");
  vi.stubEnv("SITEFORGE_AUTH_SECRET", "pillar-articles-test-secret-2026");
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

describe("1. SiteArticleSchema 契约与安全校验", () => {
  it("接受已核验 /media/*.jpg|png|webp 路径与站内安全链接", () => {
    for (const imgPath of [
      "/media/cover-01.jpg",
      "/media/cover_02.jpeg",
      "/media/spec-diagram.png",
      "/media/workshop.webp",
    ]) {
      const valid = SiteArticleSchema.safeParse(
        buildRichSampleArticle({
          coverImage: imgPath,
          sections: [
            {
              id: "s1",
              kind: "media-callout",
              heading: { en: "Media", zh: "实拍" },
              body: { en: "Verified photo", zh: "核验实拍" },
              imagePath: imgPath,
              ctaLabel: { en: "Explore", zh: "查看" },
              ctaHref: "/en/products/press-p4?source=article#specs",
            },
            {
              id: "s2",
              kind: "cta-banner",
              heading: { en: "Anchor CTA", zh: "锚点跳转" },
              body: { en: "Jump to RFQ", zh: "直达询盘" },
              ctaLabel: { en: "Request Quote", zh: "获取报价" },
              ctaHref: "#rfq-form",
            },
          ],
        })
      );
      expect(valid.success).toBe(true);
    }
  });

  it("拒绝外链图片、SVG、路径遍历、非法 slug 以及 javascript: 链接", () => {
    const base = buildRichSampleArticle();

    // 拒绝外链图片与 SVG、路径遍历
    for (const badImage of [
      "https://evil.example/photo.jpg",
      "http://cdn.example/photo.png",
      "//cdn.example/photo.webp",
      "/media/vector-xss.svg",
      "/media/../secret.png",
      "/media/nested/photo.jpg",
      "javascript:alert(1)",
    ]) {
      expect(
        SiteArticleSchema.safeParse({ ...base, coverImage: badImage }).success
      ).toBe(false);
      expect(
        SiteArticleSchema.safeParse({
          ...base,
          sections: [{ ...base.sections[3], imagePath: badImage }],
        }).success
      ).toBe(false);
    }

    // 拒绝非法 slug
    for (const badSlug of [
      "Upper-Case",
      "under_score",
      "-leading-dash",
      "trailing-dash-",
      "double--dash",
      "../escape",
      "has space",
    ]) {
      expect(
        SiteArticleSchema.safeParse({ ...base, slug: badSlug }).success
      ).toBe(false);
    }

    // 拒绝危险或站外 ctaHref
    for (const badHref of [
      "javascript:alert(1)",
      "JAVASCRIPT:void(0)",
      "data:text/html,<script>alert(1)</script>",
      "https://phishing.example/quote",
      "//evil.example/steal",
    ]) {
      expect(
        SiteArticleSchema.safeParse({
          ...base,
          sections: [{ ...base.sections[4], ctaHref: badHref }],
        }).success
      ).toBe(false);
    }
  });
});

describe("2. 文章编译器、Sitemap/SEO 审计与 React SSR 零污染", () => {
  it("0 篇已发布文章（空数组或仅草稿/归档）与基线编译零差异且不输出 /articles 导航与页面", async () => {
    const dossier = buildBilingualPressDossier("zero-articles-site");
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });
    const engine = new SiteGeneratorEngine();

    const baseline = engine.compileSiteManifest(dossier, blueprint);
    const withEmpty = engine.compileSiteManifest(dossier, blueprint, []);
    const draftOnly = buildRichSampleArticle({
      id: "art-draft-only",
      slug: "unpublished-draft-guide",
      status: "draft",
      publishedAt: undefined,
    });
    const archivedOnly = buildRichSampleArticle({
      id: "art-archived-only",
      slug: "archived-old-guide",
      status: "archived",
    });
    const withNonPublished = engine.compileSiteManifest(dossier, blueprint, [
      draftOnly,
      archivedOnly,
    ]);

    const stripTimestamp = (site: CompiledTenantSite) => ({
      ...site,
      generatedAt: "FIXED",
    });

    expect(stripTimestamp(withEmpty)).toEqual(stripTimestamp(baseline));
    expect(stripTimestamp(withNonPublished)).toEqual(stripTimestamp(baseline));

    for (const locale of dossier.locales) {
      expect(
        withNonPublished.navigation[locale].some((n) =>
          n.href.includes("/articles")
        )
      ).toBe(false);
    }
    expect(
      withNonPublished.pages.some(
        (p) => p.pageType === "articles" || p.pageType === "article-detail"
      )
    ).toBe(false);
  });

  it("已发布文章正确编译列表页/详情页、JSON-LD、5 类段落、hreflang、导航、Sitemap 且 6 层 SEO 审计 0 阻断", async () => {
    const dossier = buildBilingualPressDossier("compiled-articles-site");
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });
    const engine = new SiteGeneratorEngine();

    const publishedArticle = buildRichSampleArticle();
    const hiddenDraft = buildRichSampleArticle({
      id: "art-hidden-draft",
      slug: "secret-draft-article",
      status: "draft",
      publishedAt: undefined,
    });

    const site = engine.compileSiteManifest(dossier, blueprint, [
      publishedArticle,
      hiddenDraft,
    ]);

    // 导航在每个语种均注入 /articles 且不暴露草稿文章
    for (const locale of ["en", "zh"]) {
      const navHrefs = site.navigation[locale].map((item) => item.href);
      expect(navHrefs).toContain(`/${locale}/articles`);
      expect(navHrefs.indexOf(`/${locale}/articles`)).toBeLessThan(
        navHrefs.indexOf(`/${locale}/contact`)
      );

      // 列表页校验
      const listPage = site.pages.find((p) => p.route === `/${locale}/articles`);
      expect(listPage).toBeDefined();
      expect(listPage?.pageType).toBe("articles");
      expect(
        listPage?.blocks.some((b) => b.blockType === "ArticleListBlock")
      ).toBe(true);
      const listSchemas = (listPage?.jsonLdGraph ?? []).map(
        (node) => node["@type"]
      );
      expect(listSchemas).toContain("CollectionPage");
      expect(listSchemas).toContain("BreadcrumbList");
      expect(listPage?.alternates).toMatchObject({
        en: `${dossier.domain}/en/articles`,
        zh: `${dossier.domain}/zh/articles`,
        "x-default": `${dossier.domain}/en/articles`,
      });

      // 详情页校验
      const detailPage = site.pages.find(
        (p) => p.route === `/${locale}/articles/${publishedArticle.slug}`
      );
      expect(detailPage).toBeDefined();
      expect(detailPage?.pageType).toBe("article-detail");
      const detailBlock = detailPage?.blocks.find(
        (b) => b.blockType === "ArticleDetailBlock"
      );
      expect(detailBlock).toBeDefined();
      expect(detailBlock?.presentation?.variant).toBe("editorial-guide");
      const detailProps = detailBlock?.props as {
        sections: Array<{ kind: string }>;
        relatedProducts?: Array<{ slug: string; href: string; imagePath?: string }>;
        faqs?: Array<{ question: string; answer: string }>;
      };
      expect(detailProps.sections.map((s) => s.kind)).toEqual([
        "prose",
        "key-takeaways",
        "comparison-table",
        "media-callout",
        "cta-banner",
      ]);
      expect(detailProps.relatedProducts).toHaveLength(2);
      expect(detailProps.relatedProducts?.[0]).toMatchObject({
        slug: "press-p4",
        href: `/${locale}/products/press-p4`,
        imagePath: "/media/press.png",
      });
      expect(detailProps.faqs).toHaveLength(2);

      const detailSchemas = (detailPage?.jsonLdGraph ?? []).map(
        (node) => node["@type"]
      );
      expect(detailSchemas).toContain("Article");
      expect(detailSchemas).toContain("FAQPage");
      expect(detailSchemas).toContain("BreadcrumbList");
      expect(detailPage?.alternates).toMatchObject({
        en: `${dossier.domain}/en/articles/${publishedArticle.slug}`,
        zh: `${dossier.domain}/zh/articles/${publishedArticle.slug}`,
        "x-default": `${dossier.domain}/en/articles/${publishedArticle.slug}`,
      });
    }

    // 草稿文章绝不进入编译页面
    expect(
      site.pages.some((p) => p.route.includes(hiddenDraft.slug))
    ).toBe(false);

    // Sitemap 包含双语文章列表页与详情页
    const sitemapXml = engine.generateSitemapXml(site);
    expect(sitemapXml).toContain(`${dossier.domain}/en/articles`);
    expect(sitemapXml).toContain(`${dossier.domain}/zh/articles`);
    expect(sitemapXml).toContain(
      `${dossier.domain}/en/articles/${publishedArticle.slug}`
    );
    expect(sitemapXml).toContain(
      `${dossier.domain}/zh/articles/${publishedArticle.slug}`
    );
    expect(sitemapXml).not.toContain(hiddenDraft.slug);

    // 6 层 SEO/GEO 审计 0 阻断
    const audit = new SeoGeoAuditor().auditCompiledSite(site);
    expect(audit.confirmedBlockers).toEqual([]);
    expect(audit.overallScore).toBeGreaterThanOrEqual(90);

    // React SSR（studioInspectable = false）零 data-sf-* 泄漏且零 antd
    const enListPage = site.pages.find((p) => p.route === "/en/articles")!;
    const enDetailPage = site.pages.find(
      (p) => p.route === `/en/articles/${publishedArticle.slug}`
    )!;
    const listOnlyBlock = enListPage.blocks.find(
      (b) => b.blockType === "ArticleListBlock"
    )! as StorefrontBlock;
    const detailOnlyBlock = enDetailPage.blocks.find(
      (b) => b.blockType === "ArticleDetailBlock"
    )! as StorefrontBlock;

    const listBlockHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: [listOnlyBlock],
        locale: "en",
        pageType: "articles",
        inspectable: false,
      })
    );
    expect(listBlockHtml).not.toMatch(/data-sf-/i);
    expect(listBlockHtml).not.toMatch(/antd/i);
    expect(listBlockHtml).toContain("Benchtop Assembly Press Selection Guide");
    expect(listBlockHtml).toContain("/en/articles/benchtop-press-selection-guide");

    for (const listVariant of ["magazine-grid", "editorial-list", "card-rows"] as const) {
      const variantHtml = renderToStaticMarkup(
        createElement(BlockRenderer, {
          blocks: [
            {
              ...listOnlyBlock,
              presentation: { ...listOnlyBlock.presentation, variant: listVariant },
            },
          ],
          locale: "en",
          pageType: "articles",
          inspectable: false,
        })
      );
      expect(variantHtml).not.toMatch(/data-sf-/i);
      expect(variantHtml).not.toMatch(/antd/i);
    }

    const detailBlockHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: [detailOnlyBlock],
        locale: "en",
        pageType: "article-detail",
        inspectable: false,
      })
    );
    expect(detailBlockHtml).not.toMatch(/data-sf-/i);
    expect(detailBlockHtml).not.toMatch(/antd/i);
    expect(detailBlockHtml).toContain("<table");
    expect(detailBlockHtml).toContain("<details");
    expect(detailBlockHtml).toContain("/media/press.png");
    expect(detailBlockHtml).toContain("/media/press-p8.png");
    expect(detailBlockHtml).toContain("/en/products/press-p4");

    for (const layoutPreset of [
      "editorial-guide",
      "case-deep-dive",
      "comparison-brief",
      "product-spotlight",
    ] as const) {
      const presetHtml = renderToStaticMarkup(
        createElement(BlockRenderer, {
          blocks: [
            {
              ...detailOnlyBlock,
              props: { ...detailOnlyBlock.props, layout: layoutPreset },
              presentation: { ...detailOnlyBlock.presentation, variant: layoutPreset },
            },
          ],
          locale: "en",
          pageType: "article-detail",
          inspectable: false,
        })
      );
      expect(presetHtml).not.toMatch(/data-sf-/i);
      expect(presetHtml).not.toMatch(/antd/i);
      expect(presetHtml).toContain(`sf-article-detail--${layoutPreset}`);
    }

    const shellSite: ShellSiteData = {
      tenantId: site.tenantId,
      industry: site.industry,
      domain: site.domain,
      locales: site.locales,
      defaultLocale: site.defaultLocale,
      brandName: site.brandName,
      contact: site.contact,
      designTokens: site.designTokens as unknown as Record<string, unknown>,
      chromeOverrides: site.chromeOverrides,
      navigation: site.navigation,
      pages: site.pages as unknown as ShellPageData[],
    };
    const fullDetailHtml = renderToStaticMarkup(
      createElement(StorefrontShell, {
        site: shellSite,
        page: enDetailPage as unknown as ShellPageData,
        locale: "en",
        slug: ["articles", publishedArticle.slug],
        studioInspectable: false,
        children: createElement(BlockRenderer, {
          blocks: enDetailPage.blocks as unknown as StorefrontBlock[],
          locale: "en",
          pageType: "article-detail",
          inspectable: false,
        }),
      })
    );
    expect(fullDetailHtml).not.toMatch(/data-sf-/i);
    expect(fullDetailHtml).not.toMatch(STUDIO_POLLUTION_RE);
    expect(fullDetailHtml).toContain('"@type":"Article"');
    expect(fullDetailHtml).toContain('"@type":"FAQPage"');
  });
});

describe("3. 后台文章 API 权限边界、多语生成、媒体校验、热发布隔离、导出 ZIP 与回滚闭环", () => {
  it("完整覆盖 RBAC + raw 预览 Cookie、选题与生成、未核验图 400 拦截、设计台隔离热发布、导出 ZIP、编辑重编、下线/删除与回滚", async () => {
    const slug = "pillar-articles-live";
    const { run: v1 } = await buildAndPublishDeliverableSite(slug);
    const paths = resolveTenantWorkspacePaths(root, slug);

    const adminLogin = authenticateAccount("admin", ADMIN_PW);
    const adminToken = adminLogin.access_token;
    createTenantSubAccount({
      username: "pillar_art_tenant",
      display_name: "文章租户只读账号",
      password: TENANT_PW,
      assigned_sites: [slug],
    });
    const tenantToken = authenticateAccount(
      "pillar_art_tenant",
      TENANT_PW
    ).access_token;
    createTenantSubAccount({
      username: "pillar_art_other_tenant",
      display_name: "无权访问其他租户",
      password: TENANT_PW,
      assigned_sites: ["unrelated-site"],
    });
    const otherTenantToken = authenticateAccount(
      "pillar_art_other_tenant",
      TENANT_PW
    ).access_token;

    const colCtx = { params: Promise.resolve({ slug }) };

    // 1. RBAC：未鉴权 -> 401；未授权租户 -> 403
    expect(
      (
        await articlesGetRoute(
          makeReq(`http://localhost/api/admin/sites/${slug}/articles`, {
            method: "GET",
          }),
          colCtx
        )
      ).status
    ).toBe(401);
    expect(
      (
        await articlesGetRoute(
          makeReq(`http://localhost/api/admin/sites/${slug}/articles`, {
            method: "GET",
            token: otherTenantToken,
          }),
          colCtx
        )
      ).status
    ).toBe(403);
    expect(
      (
        await articlesPostRoute(
          makeReq(`http://localhost/api/admin/sites/${slug}/articles`, {
            method: "POST",
            body: { action: "suggest_topics" },
          }),
          colCtx
        )
      ).status
    ).toBe(401);

    // 2. RBAC：授权租户 GET -> 200 且签发作用域限定在 /preview/<slug>/raw 的 HttpOnly Cookie；写操作 -> 403
    const tenantGetRes = await articlesGetRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/articles`, {
        method: "GET",
        token: tenantToken,
      }),
      colCtx
    );
    expect(tenantGetRes.status).toBe(200);
    expect(tenantGetRes.headers.get("cache-control")).toBe("private, no-store");
    const tenantCookies = readSetCookieHeaders(tenantGetRes).join("; ");
    expect(tenantCookies).toContain(`${PREVIEW_COOKIE}=`);
    expect(tenantCookies).toContain(`Path=/preview/${slug}/raw`);
    expect(tenantCookies.toLowerCase()).toContain("httponly");
    const tenantWs = (
      (await tenantGetRes.json()) as ApiResponse<SiteArticlesWorkspaceResponse>
    ).data;
    expect(tenantWs.can_manage).toBe(false);
    expect(tenantWs.articles).toEqual([]);

    expect(
      (
        await articlesPostRoute(
          makeReq(`http://localhost/api/admin/sites/${slug}/articles`, {
            method: "POST",
            token: tenantToken,
            body: { action: "suggest_topics" },
          }),
          colCtx
        )
      ).status
    ).toBe(403);

    // 3. 管理员 suggest_topics & generate：确定性离线多语成稿 + 已核验 /media/* 封面与段落配图
    const topicsRes = await articlesPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/articles`, {
        method: "POST",
        token: adminToken,
        body: { action: "suggest_topics", focus: "press bed" },
      }),
      colCtx
    );
    expect(topicsRes.status).toBe(200);
    const topicsBody = (
      (await topicsRes.json()) as ApiResponse<{ topics: ArticleTopicSuggestion[] }>
    ).data;
    expect(topicsBody.topics.length).toBeGreaterThanOrEqual(5);
    expect(topicsBody.topics.length).toBeLessThanOrEqual(8);

    const genRes = await articlesPostRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/articles`, {
        method: "POST",
        token: adminToken,
        body: {
          action: "generate",
          topic: "P4 vs P8 Assembly Press Comparison Guide",
          angle: "Compare verified bed width and motor ratings for buyers",
          layout: "comparison-brief",
          related_product_slugs: ["press-p4", "press-p8"],
          origin: "ai-topic",
        },
      }),
      colCtx
    );
    expect(genRes.status).toBe(200);
    const generated = (
      (await genRes.json()) as ApiResponse<ArticleMutationResponse>
    ).data;
    const article = generated.article;
    expect(generated.live_updated).toBe(false);
    expect(article.status).toBe("draft");
    expect(article.locales).toEqual(["en", "zh"]);
    expect(article.title.en).toBeTruthy();
    expect(article.title.zh).toBeTruthy();
    expect(article.coverImage).toMatch(/^\/media\/(?:press|press-p8)\.png$/);
    const sectionImages = article.sections
      .map((sec) => sec.imagePath)
      .filter((p): p is string => Boolean(p));
    expect(sectionImages.length).toBeGreaterThanOrEqual(1);
    for (const img of sectionImages) {
      expect(["/media/press.png", "/media/press-p8.png"]).toContain(img);
    }
    expect(article.sections.map((s) => s.kind)).toEqual(
      expect.arrayContaining([
        "prose",
        "key-takeaways",
        "comparison-table",
        "media-callout",
        "cta-banner",
      ])
    );

    const itemCtx = {
      params: Promise.resolve({ slug, articleId: article.id }),
    };

    // 单篇接口 RBAC：未鉴权 401，租户 GET 200（带 raw Cookie），租户 PUT/PATCH/DELETE 403
    expect(
      (
        await articleDetailGetRoute(
          makeReq(
            `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
            { method: "GET" }
          ),
          itemCtx
        )
      ).status
    ).toBe(401);

    const tenantDetailRes = await articleDetailGetRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        { method: "GET", token: tenantToken }
      ),
      itemCtx
    );
    expect(tenantDetailRes.status).toBe(200);
    expect(readSetCookieHeaders(tenantDetailRes).join("; ")).toContain(
      `Path=/preview/${slug}/raw`
    );

    expect(
      (
        await articlePutRoute(
          makeReq(
            `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
            {
              method: "PUT",
              token: tenantToken,
              body: { category: "Blocked Edit" },
            }
          ),
          itemCtx
        )
      ).status
    ).toBe(403);
    expect(
      (
        await articlePatchRoute(
          makeReq(
            `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
            {
              method: "PATCH",
              token: tenantToken,
              body: { action: "publish" },
            }
          ),
          itemCtx
        )
      ).status
    ).toBe(403);
    expect(
      (
        await articleDeleteRoute(
          makeReq(
            `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
            { method: "DELETE", token: tenantToken }
          ),
          itemCtx
        )
      ).status
    ).toBe(403);

    // 4. PUT 拒绝不在站内核验媒体池中的图片 URL（返回 400）
    const unverifiedCoverRes = await articlePutRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        {
          method: "PUT",
          token: adminToken,
          body: { coverImage: "/media/not-verified-in-pool.png" },
        }
      ),
      itemCtx
    );
    expect(unverifiedCoverRes.status).toBe(400);

    const externalCoverRes = await articlePutRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        {
          method: "PUT",
          token: adminToken,
          body: { coverImage: "https://evil.example/fake.jpg" },
        }
      ),
      itemCtx
    );
    expect(externalCoverRes.status).toBe(400);

    const unverifiedSectionImgRes = await articlePutRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        {
          method: "PUT",
          token: adminToken,
          body: {
            sections: [
              {
                ...article.sections[0],
                imagePath: "/media/not-in-verified-pool.jpg",
              },
            ],
          },
        }
      ),
      itemCtx
    );
    expect(unverifiedSectionImgRes.status).toBe(400);

    // 5. 先保存未发布的设计台草稿，验证文章热发布既不泄漏草稿到线上也不覆盖 design.json
    await saveDesignStudioDraft(
      slug,
      {
        design_tokens: { density: "compact" },
        theme_overrides: { cardRadiusPx: 18 },
      },
      adminLogin.profile
    );
    const designJsonBeforePublish = readFileSync(paths.designFile, "utf8");
    expect(designJsonBeforePublish).toContain('"cardRadiusPx": 18');

    // 6. PATCH { action: "publish" } 热发布上线
    const pubRes = await articlePatchRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        {
          method: "PATCH",
          token: adminToken,
          body: { action: "publish" },
        }
      ),
      itemCtx
    );
    expect(pubRes.status).toBe(200);
    const pubData = (
      (await pubRes.json()) as ApiResponse<ArticleMutationResponse>
    ).data;
    expect(pubData.live_updated).toBe(true);
    expect(pubData.article.status).toBe("published");
    expect(pubData.published_release_id).toBeTruthy();
    expect(pubData.published_release_id).not.toBe(v1.run_id);

    const liveAfterPub = liveDirectory(root, slug)!;
    const releaseMetaPath = join(
      paths.artifactsDir,
      "releases",
      pubData.published_release_id!,
      CONTENT_RELEASE_META_FILE
    );
    expect(existsSync(releaseMetaPath)).toBe(true);
    const releaseMeta = readContentReleaseMeta(liveAfterPub);
    expect(releaseMeta).toMatchObject({
      schema_version: 1,
      kind: "article",
      release_id: pubData.published_release_id,
      base_build_id: v1.run_id,
    });

    // 设计台草稿既未泄漏至线上，也未被热发布覆盖
    const liveSiteAfterPub = loadPublishedSite(slug)!;
    expect(liveSiteAfterPub.designTokens.density).not.toBe("compact");
    expect(liveSiteAfterPub.designTokens.themeOverrides?.cardRadiusPx).not.toBe(
      18
    );
    expect(readFileSync(paths.designFile, "utf8")).toBe(
      designJsonBeforePublish
    );

    // 线上清单与 sitemap.xml 包含双语文章页，且独立站导出 + ZIP 下载校验通过
    expect(
      liveSiteAfterPub.pages.some(
        (p) => p.route === `/en/articles/${article.slug}`
      )
    ).toBe(true);
    expect(
      liveSiteAfterPub.pages.some(
        (p) => p.route === `/zh/articles/${article.slug}`
      )
    ).toBe(true);
    const liveSitemapAfterPub = readFileSync(
      join(liveAfterPub, "public", "sitemap.xml"),
      "utf8"
    );
    expect(liveSitemapAfterPub).toContain(`/en/articles/${article.slug}`);
    expect(liveSitemapAfterPub).toContain(`/zh/articles/${article.slug}`);

    const exported = exportApprovedSite(slug);
    expect(exported.download_url).toBe(`/api/admin/sites/${slug}/eject/download`);
    const zipRes = await ejectDownloadRoute(
      makeReq(`http://localhost/api/admin/sites/${slug}/eject/download`, {
        method: "GET",
        token: adminToken,
      }),
      colCtx
    );
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get("content-type")).toBe("application/zip");
    const zipEntries = parseAndInflateZip(Buffer.from(await zipRes.arrayBuffer()));
    const exportedSiteText = zipEntries.get("src/data/site.json")!.toString("utf8");
    expect(exportedSiteText).toContain(`/en/articles/${article.slug}`);
    expect(
      zipEntries.get("public/sitemap.xml")!.toString("utf8")
    ).toContain(`/en/articles/${article.slug}`);

    // 7. 对已发布文章执行 PUT 编辑 -> 自动热发布同步线上版本
    const editedRes = await articlePutRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        {
          method: "PUT",
          token: adminToken,
          body: {
            title: {
              en: "Revised P4 vs P8 Engineering Selection Guide",
              zh: "修订版 P4 与 P8 装配压机选型指南",
            },
          },
        }
      ),
      itemCtx
    );
    expect(editedRes.status).toBe(200);
    const editedData = (
      (await editedRes.json()) as ApiResponse<ArticleMutationResponse>
    ).data;
    expect(editedData.live_updated).toBe(true);
    expect(editedData.published_release_id).toBeTruthy();
    expect(editedData.published_release_id).not.toBe(
      pubData.published_release_id
    );
    const liveAfterEdit = loadPublishedSite(slug)!;
    const editedDetailPage = liveAfterEdit.pages.find(
      (p) => p.route === `/en/articles/${article.slug}`
    )!;
    expect(editedDetailPage.title).toContain(
      "Revised P4 vs P8 Engineering Selection Guide"
    );
    expect(readContentReleaseMeta(liveDirectory(root, slug)!)?.base_build_id).toBe(
      v1.run_id
    );

    const releaseWithPublishedArticle = editedData.published_release_id!;

    // 7b. rollbackVersion 可从链式文章热发布无损回滚至 v1 基线，再切回文章发布版继续后续生命周期校验
    rollbackVersion(paths, undefined, "admin", v1.run_id);
    expect(deployment(paths)?.active?.id).toBe(v1.run_id);
    expect(
      loadPublishedSite(slug)!.pages.some((p) => p.route.includes("/articles"))
    ).toBe(false);
    rollbackVersion(paths, undefined, "admin", releaseWithPublishedArticle);
    expect(deployment(paths)?.active?.id).toBe(releaseWithPublishedArticle);
    expect(
      loadPublishedSite(slug)!.pages.find(
        (p) => p.route === `/en/articles/${article.slug}`
      )?.title
    ).toContain("Revised P4 vs P8 Engineering Selection Guide");

    // 8. PATCH { action: "unpublish" } 将文章从线上与 Sitemap 移除
    const unpubRes = await articlePatchRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        {
          method: "PATCH",
          token: adminToken,
          body: { action: "unpublish" },
        }
      ),
      itemCtx
    );
    expect(unpubRes.status).toBe(200);
    const unpubData = (
      (await unpubRes.json()) as ApiResponse<ArticleMutationResponse>
    ).data;
    expect(unpubData.live_updated).toBe(true);
    expect(unpubData.article.status).toBe("draft");
    expect(
      loadPublishedSite(slug)!.pages.some((p) => p.route.includes("/articles"))
    ).toBe(false);
    expect(
      readFileSync(
        join(liveDirectory(root, slug)!, "public", "sitemap.xml"),
        "utf8"
      )
    ).not.toContain("/articles");

    // 9. 重新发布后执行 DELETE -> 删除存储并从线上彻底移除
    const repubRes = await articlePatchRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        {
          method: "PATCH",
          token: adminToken,
          body: { action: "publish" },
        }
      ),
      itemCtx
    );
    expect(repubRes.status).toBe(200);
    const repubData = (
      (await repubRes.json()) as ApiResponse<ArticleMutationResponse>
    ).data;
    expect(
      loadPublishedSite(slug)!.pages.some(
        (p) => p.route === `/en/articles/${article.slug}`
      )
    ).toBe(true);

    const delRes = await articleDeleteRoute(
      makeReq(
        `http://localhost/api/admin/sites/${slug}/articles/${article.id}`,
        { method: "DELETE", token: adminToken }
      ),
      itemCtx
    );
    expect(delRes.status).toBe(200);
    const delData = (
      (await delRes.json()) as ApiResponse<{
        deleted: true;
        id: string;
        live_updated: boolean;
        published_release_id?: string;
      }>
    ).data;
    expect(delData.deleted).toBe(true);
    expect(delData.live_updated).toBe(true);
    expect(readWorkspaceArticles(root, slug)).toEqual([]);
    expect(
      loadPublishedSite(slug)!.pages.some((p) => p.route.includes("/articles"))
    ).toBe(false);

    // 10. DELETE 后 rollbackVersion 可一键回滚到上一发布版并恢复线上文章
    rollbackVersion(paths, undefined, "admin");
    expect(deployment(paths)?.active?.id).toBe(repubData.published_release_id);
    expect(
      loadPublishedSite(slug)!.pages.find(
        (p) => p.route === `/en/articles/${article.slug}`
      )?.title
    ).toContain("Revised P4 vs P8 Engineering Selection Guide");
    rollbackVersion(paths, undefined, "admin", unpubData.published_release_id);
    expect(deployment(paths)?.active?.id).toBe(unpubData.published_release_id);
    expect(
      loadPublishedSite(slug)!.pages.some((p) => p.route.includes("/articles"))
    ).toBe(false);
  });
});
