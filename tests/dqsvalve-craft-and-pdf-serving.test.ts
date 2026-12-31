/**
 * @file 路线 A 媒体 PDF 安全直出、封堵 #4F46E5 紫蓝穿透、首页 8 段黄金瘦身与中文指标单位本地化单测
 */
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  EnterpriseDossierSchema,
  type EnterpriseDossier,
  type MediaProfile,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths } from "@siteforge/generator";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import { authenticateAccount, signPreview } from "../apps/platform/src/lib/admin-auth";
import { buildFiles, writeJson } from "../apps/platform/src/lib/build-files";
import { PREVIEW_COOKIE } from "../apps/platform/src/lib/build-preview";
import {
  localizeCompiledSiteMetricUnits,
  localizeMetricUnit,
  localizeMetricValueWithUnit,
  runBrandCopywriter,
} from "../apps/platform/src/lib/brand-copywriter-agent";
import { RAW_PREVIEW_RUN_ID } from "../apps/platform/src/lib/site-media-pool";
import {
  applyDeterministicSkillRefinement,
  contrastWithWhite,
  forgeStorefront,
} from "../apps/platform/src/lib/site-designer-skill";
import { serveStorefrontMedia } from "../apps/platform/src/lib/storefront-media";
import { evaluateB2bExportQa } from "../apps/platform/src/lib/storefront-score";
import { inspectStorefrontSkills } from "../apps/platform/src/lib/storefront-skills";
import {
  applyWebDesignArchitecture,
  architectWebDesign,
  reconcileArchitectureWithMediaProfile,
  slimBloatedHomeBlueprint,
} from "../apps/platform/src/lib/web-designer-agent";
import { GET as previewMediaGet } from "../apps/platform/src/app/preview/[tenantId]/[runId]/media/[...file]/route";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-dqsvalve-craft-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  agentMock.getAgentStatus.mockReturnValue({ configured: false, provider: "none", engine: "none" });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** 构造模拟满配 14 类资产的阀门制造工厂档案（覆盖 4 分类、6 产品、案例、PDF、工艺、故事、证言、品牌墙与指标）。 */
function makeFullValveFactoryDossier(
  slug = "valvcore-test",
  options: { withResources?: boolean; locales?: string[] } = {}
): EnterpriseDossier {
  const locales = options.locales ?? ["en", "zh"];
  const withResources = options.withResources ?? true;
  const src = "valvcore-profile.md";
  const loc = (en: string, zh: string): Record<string, string> => ({
    ...(locales.includes("en") ? { en } : {}),
    ...(locales.includes("zh") ? { zh } : {}),
  });
  const photo = (file: string, enAlt: string, zhAlt: string, isHero = false) => ({
    path: `/media/${file}`,
    alt: loc(enAlt, zhAlt),
    width: 1200,
    height: 900,
    isHero,
    provenance: "original" as const,
    verifiedSource: `${src}#${file}`,
  });

  return EnterpriseDossierSchema.parse({
    tenantId: slug,
    industry: "industrial",
    subVertical: "valve-fluid",
    brandName: loc("ValvCore Precision", "阀科精密 ValvCore"),
    legalName: "Ningbo ValvCore Precision Flow Control Co., Ltd.",
    foundedYear: 2011,
    locales,
    defaultLocale: locales[0] ?? "en",
    domain: `https://${slug}.example.com`,
    valueProposition: {
      headline: loc(
        "API 6D Industrial Valves & 5-Axis CNC Valve Manifolds Direct from Ningbo Factory",
        "API 6D 工业阀门与五轴 CNC 精密阀组 · 宁波源头制造工厂"
      ),
      subheadline: loc(
        "ISO 9001:2015, API 6D & SIL 3 certified manufacturer with ±0.005 mm CNC precision, 100% API 598 testing, and 15–25 day global export delivery.",
        "通过 ISO 9001:2015、API 6D 与 SIL 3 认证，具备 ±0.005 mm 五轴精加工、100% API 598 水压验收与 15–25 天出口交付能力。"
      ),
    },
    heroMedia: photo("hero-plant.jpg", "ValvCore industrial valve plant", "阀科工业阀门制造基地", true),
    factoryMedia: [
      photo("fac-cnc.jpg", "5-axis CNC workshop", "五轴 CNC 加工车间"),
      photo("fac-test.jpg", "API 598 hydrostatic test bay", "API 598 高压试压区"),
    ],
    partnerBrands: [
      { name: "Nordic Petrochem EPC", verifiedSource: `${src}#epc1` },
      { name: "GulfStream Pipelines", verifiedSource: `${src}#epc2` },
    ],
    companyProfile: {
      summary: loc(
        "Ningbo ValvCore operates a 24,000 m² forging, 5-axis CNC machining, and API 598 testing plant serving EPC buyers in 38+ countries.",
        "宁波阀科建有 24,000 m² 锻造、五轴 CNC 与 API 598 试压基地，服务全球 38+ 个国家/地区的 EPC 总包客户。"
      ),
      verifiedSource: `${src}#overview`,
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "API 6D", "API 607 Fire-Safe", "CE PED 2014/68/EU", "SIL 3"],
      factoryMetrics: [
        { key: "tol", label: loc("CNC Seat Tolerance", "五轴阀座公差"), value: "±0.005", unit: "mm", verifiedSource: `${src}#m1` },
        { key: "area", label: loc("Integrated Plant", "制造基地面积"), value: "24,000", unit: "m²", verifiedSource: `${src}#m2` },
        { key: "export", label: loc("Global Export Coverage", "全球出口交付国家"), value: "38+", unit: "Countries", verifiedSource: `${src}#m3` },
        { key: "hydro", label: loc("API 598 Inspection", "API 598 出厂试压率"), value: "100%", unit: "Batch Tested", verifiedSource: `${src}#m4` },
        { key: "lead", label: loc("Standard Lead Time", "标准出口交付周期"), value: "15–25", unit: "Days", verifiedSource: `${src}#m5` },
        { key: "moq", label: loc("Pilot Batch MOQ", "柔性试单起订量"), value: "5", unit: "Sets", verifiedSource: `${src}#m6` },
      ],
      clientRegions: ["Germany", "United States", "United Arab Emirates", "Singapore"],
    },
    highlights: [
      {
        title: loc("100% API 598 Hydrostatic Testing", "100% API 598 水压试压"),
        description: loc("Every valve ships with serialized shell and seat test records.", "每台阀门出厂均附带编号壳体与密封水压曲线。"),
        verifiedSource: `${src}#h1`,
      },
      {
        title: loc("In-House 5-Axis CNC Machining", "自建五轴 CNC 精加工"),
        description: loc("Critical valve bores held to ±0.005 mm concentricity.", "关键阀座孔位同轴度公差控制在 ±0.005 mm。"),
        verifiedSource: `${src}#h2`,
      },
      {
        title: loc("EN 10204 3.1 MTC Traceability", "EN 10204 3.1 全炉号追溯"),
        description: loc("Full PMI alloy check and heat-lot stamping on every body.", "每批次阀体执行 PMI 光谱核验与钢印炉号追溯。"),
        verifiedSource: `${src}#h3`,
      },
    ],
    processSteps: [
      { title: loc("DFM & Alloy Review", "图纸 DFM 评审与选材"), description: loc("Verify ASME class and counter-sign NDA.", "核对 ASME 压力等级并签署双向 NDA。"), verifiedSource: `${src}#p1` },
      { title: loc("5-Axis CNC Machining", "五轴 CNC 精密加工"), description: loc("Machining to ±0.005 mm tolerance.", "按 ±0.005 mm 关键公差完成五轴加工。"), verifiedSource: `${src}#p2` },
      { title: loc("API 598 Hydrotest & Export", "API 598 试压与出口交付"), description: loc("100% hydrotest and ISPM-15 crating.", "100% 高压试压与 ISPM-15 出口木箱发运。"), verifiedSource: `${src}#p3` },
    ],
    caseStudies: [
      {
        id: "lng-isolation",
        title: loc("North Sea LNG Ball Valve Retrofit", "北海 LNG 接收站固定球阀改造项目"),
        industry: loc("Oil & Gas", "油气与 LNG"),
        summary: loc("Supplied 48 sets of DN300 Class 900 F316L trunnion ball valves.", "交付 48 套 DN300 Class 900 F316L 固定球阀。"),
        outcome: loc("Zero fugitive leakage across 18 months operation.", "连续运行 18 个月实现零微泄漏。"),
        metrics: [
          { label: loc("Batch Volume", "交付批次"), value: "48 Sets" },
          { label: loc("Delivery Time", "交付周期"), value: "22 Days" },
        ],
        image: photo("prod-vbc900.jpg", "VBC-900 ball valve case", "VBC-900 球阀项目图"),
        relatedProductSlug: "vbc-900",
        verifiedSource: `${src}#c1`,
      },
    ],
    resources: withResources
      ? [
          {
            id: "catalog-2026",
            title: loc("2026 Valve Master Catalog (PDF)", "2026 工业阀门选型总目录（PDF）"),
            category: "catalog",
            format: "PDF",
            sizeLabel: "240 KB",
            href: "/media/valvcore-2026-product-catalog.pdf",
            verifiedSource: `${src}#r1`,
          },
          {
            id: "iso-cert",
            title: loc("ISO 9001 & API 6D Certificate (PDF)", "ISO 9001 与 API 6D 认证文件（PDF）"),
            category: "certificate",
            format: "PDF",
            sizeLabel: "180 KB",
            href: "/media/valvcore-api6d-iso9001-certificate.pdf",
            verifiedSource: `${src}#r2`,
          },
        ]
      : [],
    testimonials: [
      {
        id: "t1",
        quote: loc("Delivered 48 Class 900 valves ahead of turnaround with complete 3.1 MTC.", "大修窗口期前提前交付 48 台 Class 900 阀门且 3.1 材质包完整。"),
        author: "M. Schneider",
        role: loc("Lead Piping Engineer", "资深管线工程师"),
        company: "RheinFlow Process GmbH",
        region: "Germany",
        verifiedSource: `${src}#t1`,
      },
    ],
    stories: [
      {
        id: "cladding-story",
        eyebrow: loc("METALLURGY", "材料工艺"),
        title: loc("In-House Stellite Laser Cladding", "自建司太立激光熔覆产线"),
        body: loc("Automated Stellite 6 hardfacing keeps severe-service seats within ±0.005 mm.", "自动化司太立 6 号硬面堆焊保障严苛工况阀座公差在 ±0.005 mm 内。"),
        image: photo("fac-cnc.jpg", "Laser cladding bay", "激光熔覆工位"),
        verifiedSource: `${src}#s1`,
      },
    ],
    contact: {
      email: "rfq@valvcore-test.example.com",
      phone: "+86-574-8890-4210",
      whatsapp: "+86-138-5740-4210",
      addresses: [
        {
          label: "Ningbo HQ",
          countryCode: "CN",
          fullAddress: loc("No. 168 Binhai Industrial Park, Ningbo, China", "中国浙江省宁波市北仑区滨海工业园 168 号"),
        },
      ],
    },
    categories: [
      { slug: "ball-valves", names: loc("Trunnion Ball Valves", "固定与浮动球阀"), descriptions: loc("API 6D trunnion ball valves.", "API 6D 高压固定球阀。") },
      { slug: "gate-valves", names: loc("Forged Gate Valves", "锻钢与高压闸阀"), descriptions: loc("API 602 forged gate valves.", "API 602 高压锻钢闸阀。") },
      { slug: "control-valves", names: loc("Cage Control Valves", "严苛工况调节阀"), descriptions: loc("Anti-cavitation cage control valves.", "防空化笼式调节阀。") },
      { slug: "manifolds", names: loc("CNC Valve Manifolds", "CNC 精密阀组"), descriptions: loc("690-bar monolithic DBB manifolds.", "690 bar 整体式 DBB 阀组。") },
    ],
    products: [
      {
        slug: "vbc-900",
        sku: "VBC-900",
        categorySlug: "ball-valves",
        names: loc("VBC-900 API 6D Trunnion Ball Valve", "VBC-900 API 6D 固定轴球阀"),
        summaries: loc("DN50–DN600 Class 150–2500 trunnion ball valve with API 607 fire-safe seats.", "DN50–DN600、Class 150–2500 固定球阀，通过 API 607 防火认证。"),
        specs: [
          { key: "size", label: loc("Nominal Size", "公称通径"), value: "DN50–DN600", unit: "mm", verifiedSource: `${src}#vbc` },
          { key: "leadTime", label: loc("Lead Time", "交期"), value: "15–25 Days / MOQ 5 Sets", verifiedSource: `${src}#vbc` },
        ],
        applications: ["Oil & Gas Pipelines", "Offshore Wellhead Instrumentation"],
        mediaAssets: [photo("prod-vbc900.jpg", "VBC-900 ball valve", "VBC-900 固定球阀", true)],
        faqs: [
          {
            question: loc("Are EN 10204 3.1 MTC certificates included?", "是否随附 EN 10204 3.1 材质证明？"),
            answer: loc("Yes, every valve ships with traceable EN 10204 3.1 MTC and API 598 test reports.", "是的，每台阀门均随附可追溯 EN 10204 3.1 材质证明与 API 598 试压报告。"),
            verifiedSource: `${src}#vbc`,
          },
        ],
        verifiedSource: `${src}#vbc`,
      },
      {
        slug: "vfg-800",
        sku: "VFG-800",
        categorySlug: "gate-valves",
        names: loc("VFG-800 Forged Steel Gate Valve", "VFG-800 锻钢高压闸阀"),
        summaries: loc("API 602 Class 800–2500 forged steel gate valve with Stellite-6 wedge.", "API 602 Class 800–2500 锻钢闸阀，标配司太立 6 号硬面闸板。"),
        specs: [{ key: "size", label: loc("Nominal Size", "公称通径"), value: "DN15–DN50", unit: "mm", verifiedSource: `${src}#vfg` }],
        applications: ["Refinery Steam Lines"],
        mediaAssets: [photo("prod-vfg800.jpg", "VFG-800 gate valve", "VFG-800 锻钢闸阀", true)],
        faqs: [],
        verifiedSource: `${src}#vfg`,
      },
      {
        slug: "vcg-600",
        sku: "VCG-600",
        categorySlug: "control-valves",
        names: loc("VCG-600 Anti-Cavitation Control Valve", "VCG-600 防空化笼式调节阀"),
        summaries: loc("Multi-stage anti-cavitation cage control valve rated SIL 3.", "多级防空化笼式调节阀，支持 SIL 3 安全仪表联锁。"),
        specs: [{ key: "cv", label: loc("Flow Coefficient", "流量系数"), value: "12–480", verifiedSource: `${src}#vcg` }],
        applications: ["High-Differential Boiler Control"],
        mediaAssets: [photo("prod-vcg600.jpg", "VCG-600 control valve", "VCG-600 笼式调节阀", true)],
        faqs: [],
        verifiedSource: `${src}#vcg`,
      },
      {
        slug: "vmf-400",
        sku: "VMF-400",
        categorySlug: "manifolds",
        names: loc("VMF-400 690-Bar DBB Valve Manifold", "VMF-400 690 bar 双关断泄放阀组"),
        summaries: loc("Monolithic 5-axis CNC Duplex F51 double-block-and-bleed manifold.", "F51 双相钢整体锻件五轴加工 DBB 高压阀组。"),
        specs: [{ key: "pressure", label: loc("Working Pressure", "工作压力"), value: "690", unit: "bar", verifiedSource: `${src}#vmf` }],
        applications: ["Offshore Instrumentation Skids"],
        mediaAssets: [photo("prod-vmf400.jpg", "VMF-400 DBB manifold", "VMF-400 DBB 阀组", true)],
        faqs: [],
        verifiedSource: `${src}#vmf`,
      },
    ],
  });
}

describe("1. 媒体路由 PDF 200 OK 安全直出、derived/*.webp 多层路径与防穿越/符号链接越界", () => {
  it("serveStorefrontMedia 安全直出 PDF（inline + nosniff + 禁脚本 CSP）与 derived/*.webp，拦截穿越与越界链接", async () => {
    const siteDir = join(root, "site-release");
    const mediaDir = join(siteDir, "public", "media");
    const derivedDir = join(mediaDir, "derived");
    const secretDir = join(root, "outside-secret");
    mkdirSync(derivedDir, { recursive: true });
    mkdirSync(secretDir, { recursive: true });

    const pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n", "ascii");
    const webpBytes = Buffer.from("RIFF\x14\x00\x00\x00WEBPVP8Ltest", "binary");
    writeFileSync(join(mediaDir, "valvcore-2026-product-catalog.pdf"), pdfBytes);
    writeFileSync(join(derivedDir, "hero-plant-desktop.webp"), webpBytes);
    writeFileSync(join(secretDir, "secret.pdf"), pdfBytes);

    // 1. 公开 PDF 直出 200 OK + 安全响应头与分级协商缓存头
    const pdfRes = await serveStorefrontMedia(siteDir, ["valvcore-2026-product-catalog.pdf"], false);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdfRes.headers.get("Content-Disposition")).toBe('inline; filename="valvcore-2026-product-catalog.pdf"');
    expect(pdfRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(pdfRes.headers.get("Content-Security-Policy")).toBe("default-src 'none'");
    expect(pdfRes.headers.get("Cache-Control")).toBe("public, max-age=300, stale-while-revalidate=86400");
    expect(pdfRes.headers.get("ETag")).toBeTruthy();
    expect(Buffer.from(await pdfRes.arrayBuffer()).toString("ascii")).toContain("%PDF-1.4");

    // 2. 多层 derived/*.webp 在预览态返回 200 OK + private, no-store
    const webpRes = await serveStorefrontMedia(siteDir, ["derived", "hero-plant-desktop.webp"], true);
    expect(webpRes.status).toBe(200);
    expect(webpRes.headers.get("Content-Type")).toBe("image/webp");
    expect(webpRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(webpRes.headers.get("X-Content-Type-Options")).toBe("nosniff");

    // 3. 路径穿越、非法后缀与越界访问全部返回 404
    expect((await serveStorefrontMedia(siteDir, ["..", "..", "outside-secret", "secret.pdf"])).status).toBe(404);
    expect((await serveStorefrontMedia(siteDir, ["derived", "..", "..", "secret.pdf"])).status).toBe(404);
    expect((await serveStorefrontMedia(siteDir, ["."])).status).toBe(404);
    expect((await serveStorefrontMedia(siteDir, ["derived/hero-plant-desktop.webp"])).status).toBe(404);
    expect((await serveStorefrontMedia(siteDir, ["evil.html"])).status).toBe(404);
    expect((await serveStorefrontMedia(siteDir, [])).status).toBe(404);

    // 4. 符号链接/目录联接越界拦截（Windows 使用 junction 无需提权即可验证越界拦截）
    const linkDir = join(mediaDir, "escaped-link");
    let linkCreated = false;
    try {
      symlinkSync(secretDir, linkDir, process.platform === "win32" ? "junction" : "dir");
      linkCreated = true;
    } catch {
      linkCreated = false;
    }
    if (linkCreated) {
      expect((await serveStorefrontMedia(siteDir, ["escaped-link", "secret.pdf"])).status).toBe(404);
    }
  });

  it("预览媒体路由 /preview/[tenantId]/[runId]/media/[...file] 鉴权后正常分发候选 PDF、derived/*.webp 与原始 PDF", async () => {
    const slug = "valvcore-preview";
    const runId = "11111111-2222-4333-8444-555555555555";
    const paths = resolveTenantWorkspacePaths(root, slug);
    const files = buildFiles(root, slug, runId);
    mkdirSync(paths.rawMediaDir, { recursive: true });
    mkdirSync(join(files.candidate.sitePublicMediaDir, "derived"), { recursive: true });

    const pdfBytes = Buffer.from("%PDF-1.4\n%%EOF\n", "ascii");
    const webpBytes = Buffer.from("RIFF\x14\x00\x00\x00WEBPVP8Ltest", "binary");
    writeFileSync(join(files.candidate.sitePublicMediaDir, "catalog.pdf"), pdfBytes);
    writeFileSync(join(files.candidate.sitePublicMediaDir, "derived", "hero-desktop.webp"), webpBytes);
    writeFileSync(join(paths.rawMediaDir, "raw-cert.pdf"), pdfBytes);
    writeJson(files.previewReady, { run_id: runId, slug });
    writeJson(files.candidate.siteCompiledJsonFile, { tenantId: slug });

    const adminPassword =
      process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD || "SiteForge@2026";
    const { access_token: adminToken } = authenticateAccount("admin", adminPassword);
    const adminAuthReq = new Request("http://127.0.0.1:3111/api/admin/preview", {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const candidateToken = signPreview(adminAuthReq, slug, runId);
    const makeReq = (urlPath: string, cookieValue?: string) =>
      new NextRequest(`http://127.0.0.1:3111${urlPath}`, {
        headers: cookieValue ? { cookie: `${PREVIEW_COOKIE}=${cookieValue}` } : {},
      });

    // 无凭证拒绝
    const unauthRes = await previewMediaGet(
      makeReq(`/preview/${slug}/${runId}/media/catalog.pdf`),
      { params: Promise.resolve({ tenantId: slug, runId, file: ["catalog.pdf"] }) }
    );
    expect(unauthRes.status).toBe(404);

    // 候选 PDF 200 OK
    const pdfRes = await previewMediaGet(
      makeReq(`/preview/${slug}/${runId}/media/catalog.pdf`, candidateToken),
      { params: Promise.resolve({ tenantId: slug, runId, file: ["catalog.pdf"] }) }
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdfRes.headers.get("Content-Disposition")).toContain("inline");
    expect(pdfRes.headers.get("Content-Security-Policy")).toBe("default-src 'none'");

    // 候选 derived/*.webp 200 OK
    const derivedRes = await previewMediaGet(
      makeReq(`/preview/${slug}/${runId}/media/derived/hero-desktop.webp`, candidateToken),
      { params: Promise.resolve({ tenantId: slug, runId, file: ["derived", "hero-desktop.webp"] }) }
    );
    expect(derivedRes.status).toBe(200);
    expect(derivedRes.headers.get("Content-Type")).toBe("image/webp");

    // 原始目录 PDF（RAW_PREVIEW_RUN_ID）200 OK
    const rawToken = signPreview(adminAuthReq, slug, RAW_PREVIEW_RUN_ID);
    const rawPdfRes = await previewMediaGet(
      makeReq(`/preview/${slug}/${RAW_PREVIEW_RUN_ID}/media/raw-cert.pdf`, rawToken),
      { params: Promise.resolve({ tenantId: slug, runId: RAW_PREVIEW_RUN_ID, file: ["raw-cert.pdf"] }) }
    );
    expect(rawPdfRes.status).toBe(200);
    expect(rawPdfRes.headers.get("Content-Type")).toBe("application/pdf");

    // 路径穿越拦截
    const traversalRes = await previewMediaGet(
      makeReq(`/preview/${slug}/${runId}/media/../catalog.pdf`, candidateToken),
      { params: Promise.resolve({ tenantId: slug, runId, file: ["..", "catalog.pdf"] }) }
    );
    expect(traversalRes.status).toBe(404);
  });
});

describe("2. 永久封堵 #0F172A + #4F46E5 默认紫蓝模板色穿透与冷底暖点工业旗舰色板", () => {
  it("即便 preserveDesignerArchitecture=true 或 rebuild 回传默认紫蓝对，仍强制升级为冷底暖点工业色板且满足 WCAG AA", async () => {
    const dossier = makeFullValveFactoryDossier("valvcore-color");
    const baseBlueprint = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });

    // 场景 A：preserveDesignerArchitecture = true 且蓝图带入默认 #0F172A + #4F46E5
    const bpPreserve: TemplateBlueprint = structuredClone(baseBlueprint);
    bpPreserve.designTokens.primaryColor = "#0F172A";
    bpPreserve.designTokens.accentColor = "#4F46E5";
    applyDeterministicSkillRefinement({
      dossier: structuredClone(dossier),
      blueprint: bpPreserve,
      preserveDesignerArchitecture: true,
      suggestedAccentHex: "#2A5476",
    });
    expect(bpPreserve.designTokens.accentColor.toUpperCase()).not.toBe("#4F46E5");
    expect(bpPreserve.designTokens.primaryColor).toBe("#102C3C");
    expect(bpPreserve.designTokens.accentColor).toBe("#C13922");
    expect(contrastWithWhite(bpPreserve.designTokens.primaryColor)).toBeGreaterThanOrEqual(4.5);
    expect(contrastWithWhite(bpPreserve.designTokens.accentColor)).toBeGreaterThanOrEqual(4.5);

    // 场景 B：rebuildSiteFromProfile 回传未定制的默认紫蓝覆盖对 { #0F172A, #4F46E5 } 时不得回退成紫蓝
    const bpRebuild: TemplateBlueprint = structuredClone(baseBlueprint);
    applyDeterministicSkillRefinement({
      dossier: structuredClone(dossier),
      blueprint: bpRebuild,
      preserveDesignerArchitecture: false,
      designOverrides: { primaryColor: "#0F172A", accentColor: "#4F46E5" },
    });
    expect(bpRebuild.designTokens.accentColor.toUpperCase()).not.toBe("#4F46E5");
    expect(bpRebuild.designTokens.primaryColor).toBe("#102C3C");
    expect(bpRebuild.designTokens.accentColor).toBe("#C13922");

    // 场景 C：管理员单独显式指定 accentColor: "#4F46E5"（非未定制双默认对）时尊重人工决策
    const bpAdminExplicit: TemplateBlueprint = structuredClone(baseBlueprint);
    bpAdminExplicit.designTokens.primaryColor = "#102C3C";
    applyDeterministicSkillRefinement({
      dossier: structuredClone(dossier),
      blueprint: bpAdminExplicit,
      preserveDesignerArchitecture: true,
      designOverrides: { accentColor: "#4F46E5" },
    });
    expect(bpAdminExplicit.designTokens.accentColor.toUpperCase()).toBe("#4F46E5");
  });

  it("web-designer-agent 对阀门/CNC 工业赛道保留冷底暖点张力（不被冷蓝 suggestedAccentHex 洗白，也封堵 #4F46E5）", async () => {
    const dossier = makeFullValveFactoryDossier("valvcore-arch-color");
    const coldMediaProfile: MediaProfile = {
      uniqueRealPhotos: 10,
      hasHeroPhoto: true,
      hasFactoryPhoto: true,
      dominantProductRatio: 1.333,
      productOrientation: "landscape",
      suggestedAccentHex: "#2A5476",
    };

    const arch = await architectWebDesign({ dossier, mediaProfile: coldMediaProfile, variation_index: 0 });
    expect(arch.design_tokens.primaryColor).toBe("#102C3C");
    expect(arch.design_tokens.accentColor).toBe("#C13922");
    expect(contrastWithWhite(arch.design_tokens.accentColor)).toBeGreaterThanOrEqual(4.5);

    // 模拟外部传入含 #4F46E5 的架构：reconcileArchitectureWithMediaProfile 同样拦截
    const polluted = structuredClone(arch);
    polluted.design_tokens.primaryColor = "#0F172A";
    polluted.design_tokens.accentColor = "#4F46E5";
    const reconciled = reconcileArchitectureWithMediaProfile(polluted, dossier, coldMediaProfile);
    expect(reconciled.design_tokens.accentColor.toUpperCase()).not.toBe("#4F46E5");
    expect(reconciled.design_tokens.accentColor).toBe("#C13922");
  });
});

describe("3. 满配工厂资料首页收敛至 8 段黄金异构结构且全部分类双向可达", () => {
  it("14 区块满配阀门站经 forgeStorefront / slimBloatedHomeBlueprint 收敛至 8 段，隐藏冗余 CategoryMatrixBlock 且全部门禁零失误", async () => {
    const dossier = makeFullValveFactoryDossier("valvcore-slim-14");
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });
    const homeLayout = blueprint.pageLayouts.find((l) => l.pageType === "home")!;
    homeLayout.sections = [
      "HeroMetricsBlock",
      "ProductShowcaseGridBlock",
      "CategoryMatrixBlock",
      "FactoryProofGalleryBlock",
      "FeatureHighlightsBlock",
      "ProcessTimelineBlock",
      "ComparisonMatrixBlock",
      "BrandLogoWallBlock",
      "CaseStudiesBlock",
      "ResourceDownloadsBlock",
      "TestimonialsBlock",
      "MediaStoryBlock",
      "BuyerFaqAccordionBlock",
      "RfqInquiryFormBlock",
    ];

    const paths = resolveTenantWorkspacePaths(root, dossier.tenantId);
    const { draft } = await forgeStorefront(
      {
        workspaceRoot: root,
        dossier,
        blueprint,
        rawMediaDir: paths.rawMediaDir,
        aiMode: "off",
      },
      {
        brief: {
          industry: "industrial",
          grouped: true,
          photography: true,
          facilities: true,
          specifications: true,
          scale: "few",
          photoCoverage: "full",
          specCoverage: "full",
          brands: true,
          process: true,
        },
        planning: "disabled",
        applied: [],
        layoutEditable: true,
        reviewStatus: "skipped",
      }
    );

    const homeEn = draft.pages.find((p) => p.route === "/en")!;
    const homeZh = draft.pages.find((p) => p.route === "/zh")!;
    const blockTypesEn = homeEn.blocks.map((b) => b.blockType);

    expect(blockTypesEn).toEqual([
      "HeroMetricsBlock",
      "ProductShowcaseGridBlock",
      "FeatureHighlightsBlock",
      "CaseStudiesBlock",
      "ProcessTimelineBlock",
      "FactoryProofGalleryBlock",
      "ResourceDownloadsBlock",
      "RfqInquiryFormBlock",
    ]);
    expect(homeEn.blocks.length).toBeLessThanOrEqual(8);
    expect(homeZh.blocks.length).toBeLessThanOrEqual(8);
    expect(blockTypesEn).not.toContain("CategoryMatrixBlock");
    expect(blockTypesEn).not.toContain("ComparisonMatrixBlock");

    // 次级区块优雅下沉至内页（/about 与分类页）而非丢失
    const aboutEn = draft.pages.find((p) => p.route === "/en/about")!;
    expect(aboutEn.blocks.some((b) => b.blockType === "MediaStoryBlock")).toBe(true);
    expect(aboutEn.blocks.some((b) => b.blockType === "TestimonialsBlock")).toBe(true);
    expect(aboutEn.blocks.some((b) => b.blockType === "BrandLogoWallBlock")).toBe(true);

    // 4 个分类通过 Hero collectionLinks + 页头导航 100% 双向可达，全部技能检查与 B2B QA 通过
    const skills = inspectStorefrontSkills(dossier, draft);
    for (const check of skills) {
      expect(check.failed, `${check.skill} failed: ${check.examples.join(", ")}`).toBe(0);
    }
    const b2bQa = evaluateB2bExportQa(dossier, draft);
    expect(b2bQa.checks.filter((c) => c.status === "fail")).toEqual([]);
    expect(b2bQa.score).toBeGreaterThanOrEqual(90);

    // 同步核验中文首页已由 forgeStorefront 完成指标单位本地化，且英文首页保持原样
    const zhHeroMetrics = homeZh.blocks[0].props.metrics as Array<{ value: string; unit?: string }>;
    const enHeroMetrics = homeEn.blocks[0].props.metrics as Array<{ value: string; unit?: string }>;
    expect(zhHeroMetrics.find((m) => m.value === "38+")?.unit).toBe("个国家/地区");
    expect(zhHeroMetrics.find((m) => m.value === "100%")?.unit).toBe("批次全检");
    expect(enHeroMetrics.find((m) => m.value === "38+")?.unit).toBe("Countries");
    expect(enHeroMetrics.find((m) => m.value === "100%")?.unit).toBe("Batch Tested");
  });

  it("经 architectWebDesign 编排的满配阀门站首页严格 <= 8 段，且无下载资源时由 BuyerFaqAccordionBlock 顶替", async () => {
    const richDossier = makeFullValveFactoryDossier("valvcore-arch-8");
    const arch = await architectWebDesign({ dossier: richDossier, variation_index: 0 });
    expect(arch.home_architecture.sections.length).toBeLessThanOrEqual(8);
    expect(arch.home_architecture.hidden_blocks).toContain("home:CategoryMatrixBlock");
    expect(arch.home_architecture.block_variants["home:CaseStudiesBlock"]?.variant).not.toBe("editorial-split");

    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    applyWebDesignArchitecture(bp, arch, richDossier);
    const compiled = new SiteGeneratorEngine().compileSiteManifest(richDossier, bp);
    const homeEn = compiled.pages.find((p) => p.route === "/en")!;
    expect(homeEn.blocks.length).toBeLessThanOrEqual(8);
    expect(inspectStorefrontSkills(richDossier, compiled).every((c) => c.failed === 0)).toBe(true);

    // 无 PDF 资源时由 BuyerFaqAccordionBlock 顶替第 7 段
    const noResDossier = makeFullValveFactoryDossier("valvcore-no-res", { withResources: false });
    const noResBp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    noResBp.pageLayouts.find((l) => l.pageType === "home")!.sections = [
      "HeroMetricsBlock",
      "ProductShowcaseGridBlock",
      "CategoryMatrixBlock",
      "FeatureHighlightsBlock",
      "CaseStudiesBlock",
      "ProcessTimelineBlock",
      "FactoryProofGalleryBlock",
      "BrandLogoWallBlock",
      "TestimonialsBlock",
      "MediaStoryBlock",
      "BuyerFaqAccordionBlock",
      "RfqInquiryFormBlock",
    ];
    const slimResult = slimBloatedHomeBlueprint(noResDossier, noResBp);
    expect(slimResult.slimmed).toBe(true);
    expect(slimResult.homeSections).toContain("BuyerFaqAccordionBlock");
    expect(slimResult.homeSections).not.toContain("ResourceDownloadsBlock");
    expect(slimResult.homeSections.length).toBeLessThanOrEqual(8);
  });
});

describe("4. 中文指标单位本地化（brand-copywriter-agent）", () => {
  it("准确映射常见外贸单位且严守数值零改动、保留国际工程符号与英文原样", () => {
    expect(localizeMetricUnit("Countries", "zh")).toBe("个国家/地区");
    expect(localizeMetricUnit("Batch Tested", "zh")).toBe("批次全检");
    expect(localizeMetricUnit("Days", "zh")).toBe("天");
    expect(localizeMetricUnit("Sets", "zh")).toBe("套");
    expect(localizeMetricUnit("Working Days", "zh")).toBe("个工作日");
    expect(localizeMetricUnit("pcs/year", "zh")).toBe("件/年");

    // 国际工程符号保持原样
    expect(localizeMetricUnit("mm", "zh")).toBe("mm");
    expect(localizeMetricUnit("m²", "zh")).toBe("m²");
    expect(localizeMetricUnit("bar", "zh")).toBe("bar");
    expect(localizeMetricUnit("kW", "zh")).toBe("kW");

    // 英文语种不翻译
    expect(localizeMetricUnit("Countries", "en")).toBe("Countries");
    expect(localizeMetricUnit("Batch Tested", "en")).toBe("Batch Tested");

    // 复合数值+单位字符串本地化，数值 100% 零改动
    expect(localizeMetricValueWithUnit("38+ Countries", "zh")).toBe("38+ 个国家/地区");
    expect(localizeMetricValueWithUnit("100% Batch Tested", "zh")).toBe("100% 批次全检");
    expect(localizeMetricValueWithUnit("15–25 Days", "zh")).toBe("15–25 天");
    expect(localizeMetricValueWithUnit("5 Sets", "zh")).toBe("5 套");
    expect(localizeMetricValueWithUnit("15–25 Days / MOQ 5 Sets", "zh")).toBe("15–25 天 / 起订 5 套");
    expect(localizeMetricValueWithUnit("38+ Countries", "en")).toBe("38+ Countries");
  });

  it("localizeCompiledSiteMetricUnits 仅本地化中文页，且 runBrandCopywriter 正确处理纯中文站与双语站", async () => {
    // 1. 双语站编译清单局部本地化
    const biDossier = makeFullValveFactoryDossier("valvcore-bi-units");
    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const compiled = new SiteGeneratorEngine().compileSiteManifest(biDossier, bp);
    const changed = localizeCompiledSiteMetricUnits(compiled);
    expect(changed).toBeGreaterThanOrEqual(4);

    const zhHome = compiled.pages.find((p) => p.route === "/zh")!;
    const enHome = compiled.pages.find((p) => p.route === "/en")!;
    const zhFactory = zhHome.blocks.find((b) => b.blockType === "FactoryProofGalleryBlock")!;
    const zhMetrics = zhFactory.props.metrics as Array<{ value: string; unit?: string }>;
    expect(zhMetrics.find((m) => m.value === "15–25")?.unit).toBe("天");
    expect(zhMetrics.find((m) => m.value === "5")?.unit).toBe("套");

    const zhCases = zhHome.blocks.find((b) => b.blockType === "CaseStudiesBlock")!;
    const zhCaseItems = zhCases.props.items as Array<{ metrics?: Array<{ value: string }> }>;
    expect(zhCaseItems[0]?.metrics?.[0]?.value).toBe("48 套");
    expect(zhCaseItems[0]?.metrics?.[1]?.value).toBe("22 天");

    const enFactory = enHome.blocks.find((b) => b.blockType === "FactoryProofGalleryBlock")!;
    const enMetrics = enFactory.props.metrics as Array<{ value: string; unit?: string }>;
    expect(enMetrics.find((m) => m.value === "15–25")?.unit).toBe("Days");
    expect(enMetrics.find((m) => m.value === "5")?.unit).toBe("Sets");

    // 2. 纯中文站 runBrandCopywriter 直接本地化档案单位且保留原数字
    const zhOnlyDossier = makeFullValveFactoryDossier("valvcore-zh-only", { locales: ["zh"] });
    await runBrandCopywriter(zhOnlyDossier, { aiMode: "off" });
    expect(zhOnlyDossier.trustSignals.factoryMetrics.find((m) => m.key === "export")).toMatchObject({
      value: "38+",
      unit: "个国家/地区",
    });
    expect(zhOnlyDossier.trustSignals.factoryMetrics.find((m) => m.key === "hydro")).toMatchObject({
      value: "100%",
      unit: "批次全检",
    });
    expect(zhOnlyDossier.trustSignals.factoryMetrics.find((m) => m.key === "lead")).toMatchObject({
      value: "15–25",
      unit: "天",
    });
    expect(zhOnlyDossier.trustSignals.factoryMetrics.find((m) => m.key === "moq")).toMatchObject({
      value: "5",
      unit: "套",
    });
  });
});
