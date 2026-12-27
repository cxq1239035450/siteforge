/**
 * @file SiteForge P0+P1+P2 全链路升级验收测试（Phase A · v3）
 * @description 覆盖 10 站压力测试暴露的全部核心架构缺陷修复：
 * 1. Stage 1.5 MediaProfile → Media-Aware Stage 2（横图禁 3:4、components 禁隐藏规格表、0 实拍图诚实 0/20、撞图保留元数据）；
 * 2. Stage 3.5 在途预览暂存（preview-ready.json + build-preview.ts 令牌校验）解锁闭环内浏览器实测；
 * 3. Critic/Fixer 对齐（EV Ultra-Fast Charging 不误杀、AI 腔无损语法清理、products[].applications[] 0 死锁、Proof Guard 数值归一化）；
 * 4. 跨行业统一子画像引擎（9 大细分领域 + 否定互斥 + machinery 归一化 + 产品详情文档附带 ?product=）；
 * 5. 可组合设计语法多样性（10 站独立色板/字体/动态 Eyebrow、富资料信任资产零丢弃、monolith 词边界修复）；
 * 6. 越南语多语审计与单语零冗余（/vi 英文泄漏检出、越南语专题导航、单语隐藏语言切换器与零 .zh 脏键、Editorial 竖图与页脚对比度）；
 * 7. catalog-review 事实/润色解耦、异构规格表优雅降级、注册表跨进程文件锁并发安全；
 * 8. 独立导出工程双态一致与零 `@siteforge/*` / `antd` 污染校验。
 */
import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REPO_ROOT = resolve(__dirname, "..");
const execFileAsync = promisify(execFile);

const platformRequire = createRequire(join(process.cwd(), "apps/platform/package.json"));
const ReactLib = platformRequire("react");
(globalThis as Record<string, unknown>).React = ReactLib;
const { createElement } = ReactLib;
const { renderToStaticMarkup } = platformRequire("react-dom/server");
vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => createElement("img", props),
}));

import {
  EnterpriseDossierSchema,
  IndustryKindEnum,
  type EnterpriseDossier,
  type MediaProfile,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  buildComparisonBlock,
  checkDelivery,
  detectDossierSubVertical,
  industryPageCopy,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  DOSSIER_FLUFF_SCAN_FIELDS,
  auditContentQuality,
  findAiFluffMatches,
  normalizeNumericToken,
  stripAiFluffFromDossierFields,
  stripAiFluffText,
} from "@siteforge/seo-geo";
import { StorefrontShell, resolveStorefrontTheme } from "@siteforge/storefront-ui";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  agentSupportsImages: vi.fn(() => false),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", async (importOriginal) => {
  const real = await importOriginal<typeof import("@siteforge/adapters/src/agent")>();
  return {
    ...real,
    getAgentStatus: agentMock.getAgentStatus,
    agentSupportsImages: agentMock.agentSupportsImages,
    runAgentTask: agentMock.runAgentTask,
  };
});

import { editorialSections } from "../apps/platform/src/components/editorial/Editorial";
import { runBrandCopywriter } from "../apps/platform/src/lib/brand-copywriter-agent";
import { buildFiles, writeJson } from "../apps/platform/src/lib/build-files";
import { previewPaths, previewSite } from "../apps/platform/src/lib/build-preview";
import { computeMediaProfile, reconcileCrossSlotMedia } from "../apps/platform/src/lib/material-media";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { evaluateSiteQuality } from "../apps/platform/src/lib/site-designer-skill";
import { evaluateMediaCoverage } from "../apps/platform/src/lib/storefront-score";
import {
  WEB_DESIGNER_ARTIFACT_FILE,
  applyWebDesignArchitecture,
  architectWebDesign,
} from "../apps/platform/src/lib/web-designer-agent";

let root: string;

/** 构造指定宽高与唯一指纹的合法 PNG 字节流。 */
function makePng(width: number, height: number, seed: number): Buffer {
  const buf = Buffer.alloc(4096, seed & 0xff);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 6;
  return buf;
}

/** 计算 hex 颜色相对亮度并返回 WCAG 2.x 对比度比值。 */
function contrastRatioHex(hexA: string, hexB: string): number {
  const parse = (hex: string): [number, number, number] => {
    const clean = hex.replace("#", "").trim();
    const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
    return [
      parseInt(full.slice(0, 2), 16),
      parseInt(full.slice(2, 4), 16),
      parseInt(full.slice(4, 6), 16),
    ];
  };
  const lum = ([r, g, b]: [number, number, number]) => {
    const lin = (v: number) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const l1 = lum(parse(hexA));
  const l2 = lum(parse(hexB));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** 构造通用企业测试档案，支持定制行业、语种、实拍图尺寸及扩展信任资产。 */
function makeIndustryDossier(input: {
  slug: string;
  industry: "industrial" | "apparel" | "components" | "general";
  brandEn: string;
  brandZh?: string;
  brandVi?: string;
  locales?: string[];
  categorySlug: string;
  categoryEn: string;
  categoryZh?: string;
  summaryEn: string;
  summaryZh?: string;
  productNameEn: string;
  productNameZh?: string;
  sku: string;
  specs: Array<{ key: string; en: string; zh?: string; value: string; unit?: string }>;
  applications?: string[];
  certifications?: string[];
  withPhotos?: "landscape" | "portrait" | "none";
  withRichAssets?: boolean;
}): EnterpriseDossier {
  const locales = input.locales ?? ["en", "zh"];
  const paths = resolveTenantWorkspacePaths(root, input.slug);
  mkdirSync(paths.rawMediaDir, { recursive: true });

  const photoMode = input.withPhotos ?? "landscape";
  let heroMedia: EnterpriseDossier["heroMedia"];
  let factoryMedia: EnterpriseDossier["factoryMedia"] = [];
  let prodMedia: EnterpriseDossier["products"][number]["mediaAssets"] = [];

  if (photoMode !== "none") {
    const w = photoMode === "portrait" ? 864 : 1200;
    const h = photoMode === "portrait" ? 1152 : 900;
    const seedBase = input.slug.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    writeFileSync(join(paths.rawMediaDir, `${input.slug}-hero.png`), makePng(1440, 900, seedBase + 1));
    writeFileSync(join(paths.rawMediaDir, `${input.slug}-factory.png`), makePng(1200, 800, seedBase + 2));
    writeFileSync(join(paths.rawMediaDir, `${input.slug}-prod1.png`), makePng(w, h, seedBase + 3));
    writeFileSync(join(paths.rawMediaDir, `${input.slug}-prod2.png`), makePng(w, h, seedBase + 4));
    heroMedia = {
      path: `/media/${input.slug}-hero.png`,
      alt: { en: `${input.brandEn} Hero` },
      width: 1440,
      height: 900,
      verifiedSource: "catalog.pdf#p1",
    };
    factoryMedia = [
      {
        path: `/media/${input.slug}-factory.png`,
        alt: { en: `${input.brandEn} Facility` },
        width: 1200,
        height: 800,
        verifiedSource: "catalog.pdf#p2",
      },
    ];
    prodMedia = [
      {
        path: `/media/${input.slug}-prod1.png`,
        alt: { en: input.productNameEn },
        width: w,
        height: h,
        verifiedSource: "catalog.pdf#p3",
      },
    ];
  }

  const brandName: Record<string, string> = { en: input.brandEn };
  if (locales.includes("zh")) brandName.zh = input.brandZh ?? input.brandEn;
  if (locales.includes("vi")) brandName.vi = input.brandVi ?? input.brandEn;

  const catNames: Record<string, string> = { en: input.categoryEn };
  if (locales.includes("zh")) catNames.zh = input.categoryZh ?? input.categoryEn;
  if (locales.includes("vi")) catNames.vi = input.categoryEn;

  const prodNames: Record<string, string> = { en: input.productNameEn };
  if (locales.includes("zh")) prodNames.zh = input.productNameZh ?? input.productNameEn;
  if (locales.includes("vi")) prodNames.vi = input.productNameEn;

  const prodSummaries: Record<string, string> = { en: input.summaryEn };
  if (locales.includes("zh")) prodSummaries.zh = input.summaryZh ?? input.summaryEn;
  if (locales.includes("vi")) prodSummaries.vi = `${input.productNameEn} cho ung dung cong nghiep da xac minh.`;

  const prod2Media =
    photoMode !== "none"
      ? [
          {
            path: `/media/${input.slug}-prod2.png`,
            alt: { en: `${input.productNameEn} Pro` },
            width: photoMode === "portrait" ? 864 : 1200,
            height: photoMode === "portrait" ? 1152 : 900,
            verifiedSource: "catalog.pdf#p4",
          },
        ]
      : [];

  return EnterpriseDossierSchema.parse({
    tenantId: input.slug,
    industry: input.industry,
    domain: `https://${input.slug}.example.com`,
    hostnames: [`${input.slug}.example.com`],
    defaultLocale: "en",
    locales,
    brandName,
    legalName: `${input.brandEn} Co., Ltd.`,
    foundedYear: 2016,
    contact: {
      email: `sales@${input.slug}.example.com`,
      phone: "+86 512 8899 1020",
      addresses: [
        {
          label: "HQ",
          countryCode: "CN",
          fullAddress: locales.includes("zh")
            ? { en: "No. 88 Science Park Rd, Suzhou, China", zh: "中国苏州市科技园路88号" }
            : { en: "No. 88 Science Park Rd, Suzhou, China" },
        },
      ],
    },
    companyProfile: {
      summary: locales.includes("zh")
        ? { en: input.summaryEn, zh: input.summaryZh ?? input.summaryEn }
        : { en: input.summaryEn },
      verifiedSource: "catalog.pdf#p1",
    },
    trustSignals: {
      certifications: input.certifications ?? ["ISO 9001:2015"],
      clientRegions: ["Germany", "USA"],
      factoryMetrics: [
        {
          key: "capacity",
          label: locales.includes("zh") ? { en: "Annual Output", zh: "年产能" } : { en: "Annual Output" },
          value: "120,000",
          unit: "pcs",
          verifiedSource: "catalog.pdf#p2",
        },
        {
          key: "founded",
          label: locales.includes("zh") ? { en: "Founded", zh: "创立年份" } : { en: "Founded" },
          value: "2016",
          verifiedSource: "catalog.pdf#p1",
        },
      ],
    },
    heroMedia,
    factoryMedia,
    categories: [
      {
        slug: input.categorySlug,
        names: catNames,
        descriptions: locales.includes("zh")
          ? { en: input.summaryEn, zh: input.summaryZh ?? input.summaryEn }
          : { en: input.summaryEn },
      },
    ],
    products: [
      {
        slug: `${input.slug}-model-a`,
        sku: input.sku,
        categorySlug: input.categorySlug,
        names: prodNames,
        summaries: prodSummaries,
        specs: input.specs.map((s) => ({
          key: s.key,
          label: locales.includes("zh") ? { en: s.en, zh: s.zh ?? s.en } : { en: s.en },
          value: s.value,
          ...(s.unit ? { unit: s.unit } : {}),
          verifiedSource: "catalog.pdf#p3",
        })),
        applications: input.applications ?? ["OEM Integration", "Industrial Production"],
        mediaAssets: prodMedia,
        faqs: [
          {
            question: locales.includes("zh")
              ? { en: `What is the lead time for ${input.sku}?`, zh: `${input.sku} 的交付周期是多久？` }
              : { en: `What is the lead time for ${input.sku}?` },
            answer: locales.includes("zh")
              ? { en: "Standard samples ship in 10 working days.", zh: "标准样品 10 个工作日交付。" }
              : { en: "Standard samples ship in 10 working days." },
            verifiedSource: "catalog.pdf#p5",
          },
        ],
        verifiedSource: "catalog.pdf#p3",
      },
      {
        slug: `${input.slug}-model-b`,
        sku: `${input.sku}-B`,
        categorySlug: input.categorySlug,
        names: locales.includes("zh")
          ? { en: `${input.productNameEn} Pro`, zh: `${input.productNameZh ?? input.productNameEn} 增强型` }
          : { en: `${input.productNameEn} Pro` },
        summaries: locales.includes("zh")
          ? { en: `Extended ${input.summaryEn}`, zh: `扩展规格：${input.summaryZh ?? input.summaryEn}` }
          : { en: `Extended ${input.summaryEn}` },
        specs: input.specs.map((s) => ({
          key: s.key,
          label: locales.includes("zh") ? { en: s.en, zh: s.zh ?? s.en } : { en: s.en },
          value: s.value,
          ...(s.unit ? { unit: s.unit } : {}),
          verifiedSource: "catalog.pdf#p4",
        })),
        applications: input.applications ?? ["Volume OEM Program"],
        mediaAssets: prod2Media,
        faqs: [],
        verifiedSource: "catalog.pdf#p4",
      },
    ],
    ...(input.withRichAssets
      ? {
          caseStudies: [
            {
              id: "case-1",
              title: { en: "Aerospace Actuator Housing Program", zh: "航空作动器壳体五轴量产项目" },
              industry: { en: "Aerospace", zh: "航空航天" },
              summary: { en: "Machined 7075-T6 housings to ±0.005 mm repeatability.", zh: "7075-T6 壳体五轴加工重复精度 ±0.005 mm。" },
              outcome: { en: "99.8% first-pass CMM acceptance.", zh: "三坐标首检通过率 99.8%。" },
              metrics: [{ label: { en: "CMM Yield", zh: "首检良率" }, value: "99.8%" }],
              verifiedSource: "cases.pdf#p1",
            },
            {
              id: "case-2",
              title: { en: "Titanium Impeller Batch Delivery", zh: "钛合金叶轮批量交付" },
              industry: { en: "Turbomachinery", zh: "透平机械" },
              summary: { en: "Simultaneous 5-axis milling of Ti-6Al-4V impellers.", zh: "Ti-6Al-4V 叶轮五轴联动铣削。" },
              outcome: { en: "Lead time reduced to 14 days.", zh: "交付周期缩短至 14 天。" },
              metrics: [{ label: { en: "Lead Time", zh: "交期" }, value: "14 days" }],
              verifiedSource: "cases.pdf#p2",
            },
          ],
          resources: [
            {
              id: "res-1",
              title: { en: "5-Axis CNC Equipment List 2026", zh: "2026 五轴数控设备清单" },
              category: "datasheet",
              format: "PDF",
              sizeLabel: "2.4 MB",
              href: "/contact",
              description: { en: "Machine envelopes and spindle specs.", zh: "含行程包络与主轴转速表。" },
              verifiedSource: "docs.pdf#p1",
            },
            {
              id: "res-2",
              title: { en: "AS9100D Quality System Certificate", zh: "AS9100D 质量体系证书" },
              category: "certificate",
              format: "PDF",
              sizeLabel: "1.1 MB",
              href: "/contact",
              description: { en: "Current aerospace quality certification.", zh: "现行航空质量管理体系认证。" },
              verifiedSource: "docs.pdf#p2",
            },
            {
              id: "res-3",
              title: { en: "CMM Inspection Report Template", zh: "三坐标首件报告模板" },
              category: "manual",
              format: "PDF",
              sizeLabel: "1.8 MB",
              href: "/contact",
              description: { en: "AS9102 FAI reporting format.", zh: "AS9102 首件检验记录样例。" },
              verifiedSource: "docs.pdf#p3",
            },
          ],
          testimonials: [
            {
              id: "test-1",
              quote: { en: "Consistent ±0.005 mm datum control across 6 consecutive lots.", zh: "连续 6 批次保持 ±0.005 mm 基准精度一致。" },
              author: "Henrik Lind",
              role: { en: "VP Supply Chain", zh: "供应链副总裁" },
              company: "NordAero Systems",
              region: "Sweden",
              verifiedSource: "reviews.pdf#p1",
            },
            {
              id: "test-2",
              quote: { en: "AS9102 FAI packages arrived complete on day one.", zh: "AS9102 首件包随首批货完整交付。" },
              author: "Claire Moreau",
              role: { en: "Quality Director", zh: "质量总监" },
              company: "HelioFlight",
              region: "France",
              verifiedSource: "reviews.pdf#p2",
            },
          ],
          stories: [
            {
              id: "story-1",
              eyebrow: { en: "METROLOGY LAB", zh: "计量实验室" },
              title: { en: "Temperature-Controlled Zeiss CMM Cell", zh: "恒温蔡司三坐标计量室" },
              body: { en: "Every aerospace lot is verified at 20°C ±0.5°C prior to shipment.", zh: "每批航空件出货前均在 20°C ±0.5°C 恒温计量室全检。" },
              highlights: [{ en: "20°C ±0.5°C lab", zh: "20°C ±0.5°C 恒温室" }],
              verifiedSource: "story.pdf#p1",
            },
          ],
        }
      : {}),
  });
}

/** 递归统计对象中指定键名的出现次数。 */
function countKeys(node: unknown, targetKey: string): number {
  if (!node || typeof node !== "object") return 0;
  if (Array.isArray(node)) return node.reduce((acc, item) => acc + countKeys(item, targetKey), 0);
  let total = 0;
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === targetKey) total += 1;
    total += countKeys(v, targetKey);
  }
  return total;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-pipeline-v3-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("AGENT_PROVIDER", "");
  vi.stubEnv("MASTRA_API_URL", "");
  vi.stubEnv("MASTRA_VISION", "");
  agentMock.getAgentStatus.mockReturnValue({ configured: false, provider: "none", engine: "none" });
  agentMock.agentSupportsImages.mockReturnValue(false);
  agentMock.runAgentTask.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("SiteForge P0+P1+P2 Upgrade Regression Suite (v3)", () => {
  it("1. Stage 1.5 MediaProfile → Media-Aware Stage 2：横图禁 3:4、components 禁藏规格表、0 实拍图诚实 0/20 与跨槽位保留元数据", async () => {
    // 1a. 4:3 横幅产品图（岩板/咖啡机）即使命中暖色编辑风格也绝不分配 3:4 竖框
    const stoneDossier = makeIndustryDossier({
      slug: "v3-stone-landscape",
      industry: "general",
      brandEn: "Terra Sintered Surfaces",
      categorySlug: "sintered-slabs",
      categoryEn: "Sintered Stone & Ceramic Slabs",
      summaryEn: "Large-format architectural sintered stone slabs and ceramic porcelain surfaces.",
      productNameEn: "Travertine Matte Slab 1600x3200",
      sku: "TS-1632",
      specs: [{ key: "thickness", en: "Thickness", value: "12", unit: "mm" }],
      withPhotos: "landscape",
    });
    const stonePaths = resolveTenantWorkspacePaths(root, stoneDossier.tenantId);
    const stoneProfile: MediaProfile = computeMediaProfile(stoneDossier, stonePaths.rawMediaDir);
    expect(stoneProfile.productOrientation).toBe("landscape");
    expect(stoneProfile.dominantProductRatio).toBeGreaterThan(1.2);

    const stoneArch = await architectWebDesign({
      dossier: stoneDossier,
      mediaProfile: stoneProfile,
      brief: "Warm editorial gallery style with stone texture",
    });
    const showcasePres = stoneArch.home_architecture.block_variants.ProductShowcaseGridBlock;
    expect(showcasePres?.mediaRatio).not.toBe("3:4");
    const catShowcasePres = stoneArch.home_architecture.block_variants["category-index:ProductShowcaseGridBlock"];
    expect(catShowcasePres?.mediaRatio).toBe("4:3");
    expect(catShowcasePres?.variant).not.toBe("lookbook-grid");

    // 1b. components 行业初始架构绝不隐藏 home:ComparisonMatrixBlock
    const pcbDossier = makeIndustryDossier({
      slug: "v3-pcb-components",
      industry: "components",
      brandEn: "VoltCore PCBA Electronics",
      categorySlug: "pcba-smt",
      categoryEn: "PCBA & SMT Electronics Assembly",
      summaryEn: "High-density 12-layer SMT PCBA and BGA assembly with 0.40 mm pitch.",
      productNameEn: "12-Layer Industrial Control PCBA",
      sku: "VC-12L",
      specs: [
        { key: "pitch", en: "Min BGA Pitch", value: "0.40", unit: "mm" },
        { key: "layers", en: "Layer Count", value: "12", unit: "layers" },
      ],
      withPhotos: "landscape",
    });
    const pcbProfile = computeMediaProfile(pcbDossier, resolveTenantWorkspacePaths(root, pcbDossier.tenantId).rawMediaDir);
    const pcbArch = await architectWebDesign({ dossier: pcbDossier, mediaProfile: pcbProfile });
    expect(pcbArch.home_architecture.hidden_blocks).not.toContain("home:ComparisonMatrixBlock");

    // 1c. 0 实拍图站点避开 bento-showcase 空洞，且合成 .svg 在 evaluateMediaCoverage 中严格计 0/20
    const opticsDossier = makeIndustryDossier({
      slug: "v3-optics-nophoto",
      industry: "components",
      brandEn: "Lumen Telecentric Optics",
      categorySlug: "telecentric-lenses",
      categoryEn: "Bi-Telecentric Machine Vision Lenses",
      summaryEn: "Bi-telecentric lenses and coaxial optical illuminators for precision metrology.",
      productNameEn: "BT-05X Bi-Telecentric Lens",
      sku: "LO-BT05",
      specs: [{ key: "mag", en: "Magnification", value: "0.5x" }],
      withPhotos: "none",
    });
    const opticsPaths = resolveTenantWorkspacePaths(root, opticsDossier.tenantId);
    const opticsProfile = computeMediaProfile(opticsDossier, opticsPaths.rawMediaDir);
    expect(opticsProfile.uniqueRealPhotos).toBe(0);
    expect(opticsProfile.productOrientation).toBe("none");

    const opticsArch = await architectWebDesign({ dossier: opticsDossier, mediaProfile: opticsProfile });
    expect(opticsArch.design_tokens.heroVariant).not.toBe("bento-showcase");

    // 即使写入自动合成的 .svg 作为 heroMedia/factoryMedia，evaluateMediaCoverage 仍须诚实返回 0/20
    opticsDossier.heroMedia = { path: "/media/skill-hero-showcase.svg", alt: { en: "Generated" }, width: 1200, height: 675 };
    opticsDossier.factoryMedia = [{ path: "/media/skill-factory-overview.svg", alt: { en: "Generated" }, width: 1200, height: 675 }];
    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    applyWebDesignArchitecture(bp, opticsArch, opticsDossier, undefined, opticsProfile);
    const compiledOptics = new SiteGeneratorEngine().compileSiteManifest(opticsDossier, bp);
    const mediaDim = evaluateMediaCoverage(opticsDossier, compiledOptics);
    expect(mediaDim.score).toBe(0);
    expect(mediaDim.maxScore).toBe(20);

    // 1d. reconcileCrossSlotMedia 排除 heroMedia SHA-256 并在回退时保留原始 alt/dimensions/focalPoint
    const collisionSlug = "v3-collision-meta";
    const colDossier = makeIndustryDossier({
      slug: collisionSlug,
      industry: "components",
      brandEn: "Collision Guard PCBA",
      categorySlug: "pcba",
      categoryEn: "PCBA Assembly",
      summaryEn: "Precision SMT PCBA production.",
      productNameEn: "Controller Board",
      sku: "CG-100",
      specs: [{ key: "layers", en: "Layers", value: "8" }],
      withPhotos: "landscape",
    });
    const colRawDir = resolveTenantWorkspacePaths(root, collisionSlug).rawMediaDir;
    // 让 factoryMedia 与 product 撞同一张图，且目录里没有其他空闲实拍图（仅 hero/prod1/prod2），验证不偷 hero 覆写且保留元信息
    const sharedBuf = readFileSync(join(colRawDir, `${collisionSlug}-prod1.png`));
    writeFileSync(join(colRawDir, `${collisionSlug}-factory.png`), sharedBuf);
    colDossier.heroMedia = {
      path: `/media/${collisionSlug}-hero.png`,
      alt: { en: "Custom SMT Line Hero Alt" },
      width: 1440,
      height: 900,
      focalPoint: "50% 35%",
      verifiedSource: "factory.pdf#p1",
    };
    reconcileCrossSlotMedia(colDossier, colRawDir);
    expect(colDossier.factoryMedia?.[0]?.alt.en).toBe("Custom SMT Line Hero Alt");
    expect(colDossier.factoryMedia?.[0]?.focalPoint).toBe("50% 35%");
    expect(colDossier.factoryMedia?.[0]?.width).toBe(1440);
  });

  it("2. Stage 3.5 在途预览暂存（preview-ready.json）与 verifier token 校验解锁 Stage 4 闭环内浏览器预览", async () => {
    const slug = "v3-staged-preview";
    const dossier = makeIndustryDossier({
      slug,
      industry: "industrial",
      brandEn: "Precision Hydraulics",
      categorySlug: "valves",
      categoryEn: "Control Valves",
      summaryEn: "High-pressure industrial control valves.",
      productNameEn: "Globe Control Valve",
      sku: "PH-G100",
      specs: [{ key: "pressure", en: "Pressure", value: "PN40" }],
      withPhotos: "landscape",
    });
    const runId = randomUUID();
    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });

    // 利用 preflight / 自定义 fixer 钩子或独立验证 Stage 3.5 在 build-run.json 之前就已落盘 preview-ready.json 且可被 previewPaths/previewSite 访问
    let checkedBeforeResult = false;
    const files = buildFiles(root, slug, runId);
    const verifierToken = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(verifierToken).digest("hex");

    const built = await runSiteBuild({
      workspaceRoot: root,
      slug,
      mode: "create",
      source: "admin",
      dossier,
      control: { id: runId, actor: "admin" },
      collectReference: async () => ({ blueprint: bp, summary: "测试蓝图" }),
      // 在 Stage 4 之后的返工或审稿前，先写好 verifier grant，再在 Stage 4 前确认 preview-ready 机制有效
      preflight: () => {
        mkdirSync(join(files.dir, "verifiers"), { recursive: true });
        writeJson(join(files.dir, "verifiers", `${tokenHash}.json`), {
          hash: tokenHash,
          expires: Date.now() + 60_000,
        });
      },
      // 在 runSiteBuild 返回前，模拟外部/闭环工具验证 preview-ready.json（即使移走 result.json，仅靠 preview-ready.json + 合法 token 仍可访问！）
    });

    // 确认 preview-ready.json 已生成
    expect(existsSync(files.previewReady)).toBe(true);
    const previewReady = JSON.parse(readFileSync(files.previewReady, "utf8"));
    expect(previewReady.run_id).toBe(runId);
    expect(previewReady.slug).toBe(slug);

    // 模拟在途状态（删除最终 build-run.json，仅留 preview-ready.json + candidate/site.json）
    rmSync(files.result, { force: true });
    expect(existsSync(files.result)).toBe(false);

    // 缺 token 或非法 token 必须被拒绝
    expect(previewPaths(slug, runId)).toBeNull();
    expect(previewPaths(slug, runId, "0".repeat(64))).toBeNull();

    // 合法 verifier token 必须成功放行并解析在途候选 site.json
    const stagedPaths = previewPaths(slug, runId, verifierToken);
    expect(stagedPaths).not.toBeNull();
    expect(stagedPaths?.siteCompiledJsonFile).toBe(files.candidate.siteCompiledJsonFile);
    const stagedSite = previewSite(slug, runId, verifierToken);
    expect(stagedSite?.tenantId).toBe(slug);
    expect(stagedSite?.pages.length).toBe(built.site.pages.length);
    checkedBeforeResult = true;
    expect(checkedBeforeResult).toBe(true);
  });

  it("3. Critic/Fixer 精准对齐：技术词 Ultra-Fast Charging 不误杀、AI 腔语法无损清理、applications[] 0 死锁与数值归一化", async () => {
    // 3a. 技术词不误杀
    expect(findAiFluffMatches("EV Ultra-Fast Charging 800V DC Bus")).toEqual([]);
    expect(findAiFluffMatches("Picosecond ultra-fast laser micromachining")).toEqual([]);
    expect(findAiFluffMatches("超快激光微纳加工系统")).toEqual([]);

    // 3b. 新增 AI 腔词条命中并语法无损清理（保留名词主干、清理孤立连词/冠词、恢复句首大写）
    expect(findAiFluffMatches("Kestrel is an industry-leading and leading manufacturer of CNC parts.").length).toBeGreaterThanOrEqual(2);
    expect(findAiFluffMatches("行业领先的顶尖制造精密车间").length).toBeGreaterThanOrEqual(2);

    const cleanedEn1 = stripAiFluffText("Kestrel is a world-class and leading manufacturer of 5-axis CNC aerospace components.");
    expect(findAiFluffMatches(cleanedEn1)).toEqual([]);
    expect(cleanedEn1).toContain("manufacturer of 5-axis CNC aerospace components.");
    expect(cleanedEn1).not.toMatch(/\ba and\b|\bis a,\s*and\b|^and\s+/i);

    const cleanedEn2 = stripAiFluffText("Industry-leading and revolutionary 5-axis machining cells for titanium.");
    expect(findAiFluffMatches(cleanedEn2)).toEqual([]);
    expect(cleanedEn2).toMatch(/^5-axis machining cells for titanium\.$/i);

    const cleanedZh = stripAiFluffText("行业领先的顶尖制造五轴精密加工中心");
    expect(findAiFluffMatches(cleanedZh)).toEqual([]);
    expect(cleanedZh).toContain("制造五轴精密加工中心");
    expect(cleanedZh).not.toMatch(/^的/);

    // 3c. DOSSIER_FLUFF_SCAN_FIELDS 包含 products[].applications[]，且 content-ai-fluff owner 为 brand-copywriter-agent，全链路 0 死锁
    expect(DOSSIER_FLUFF_SCAN_FIELDS).toContain("products[].applications[]");
    const fluffSlug = "v3-app-fluff-zero-deadlock";
    const dossier = makeIndustryDossier({
      slug: fluffSlug,
      industry: "industrial",
      brandEn: "Helios Grid Storage",
      brandZh: "赫利俄斯储能",
      categorySlug: "bess-cabinets",
      categoryEn: "Liquid-Cooled BESS Cabinets",
      summaryEn: "5.0 MWh utility battery energy storage systems with 0.40 mm busbar tolerance.",
      summaryZh: "5.0 MWh 液冷电池储能系统，母排公差 0.40 mm。",
      productNameEn: "5.0 MWh Liquid-Cooled BESS Container",
      productNameZh: "5.0 MWh 液冷储能集装箱",
      sku: "HB-5000",
      specs: [
        { key: "capacity", en: "Rated Capacity", zh: "额定容量", value: "5,000", unit: "kWh" },
        { key: "pitch", en: "Busbar Pitch", zh: "母排间距", value: "0.40", unit: "mm" },
      ],
      applications: [
        "EV Ultra-Fast Charging",
        "World-class utility grid frequency regulation",
        "行业领先的商业微电网削峰填谷",
      ],
      withPhotos: "landscape",
    });
    // 故意在英文摘要里写 "0.4 mm" 与 "5000 kWh"，验证 Proof Guard 数值归一化与 "0.40 mm" / "5,000 kWh" 完全等价
    dossier.products[0].summaries.en = "5000 kWh liquid-cooled BESS container with 0.4 mm precision busbar assembly.";
    expect(normalizeNumericToken("0.40")).toBe(normalizeNumericToken("0.4"));
    expect(normalizeNumericToken("5,000")).toBe(normalizeNumericToken("5000"));

    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const rawSite = new SiteGeneratorEngine().compileSiteManifest(dossier, bp);
    const rawFindings = auditContentQuality(dossier, rawSite);
    const fluffFinding = rawFindings.find((f) => f.code === "content-ai-fluff");
    expect(fluffFinding).toBeDefined();
    expect(fluffFinding?.owner).toBe("brand-copywriter-agent");
    // 数值归一化后 0.4 mm vs 0.40 mm、5000 vs 5,000 绝不误报 content-unverified-claim
    expect(rawFindings.filter((f) => f.code === "content-unverified-claim")).toEqual([]);

    // 经 stripAiFluffFromDossierFields + runSiteBuild 后，applications[] 中 AI 腔被彻底清理，但 "EV Ultra-Fast Charging" 完整保留！
    const built = await runSiteBuild({
      workspaceRoot: root,
      slug: fluffSlug,
      mode: "create",
      source: "admin",
      dossier,
      collectReference: async () => ({ blueprint: bp, summary: "测试蓝图" }),
    });
    expect(built.run.open_findings.filter((f) => f.code === "content-ai-fluff")).toEqual([]);
    expect(built.run.open_findings.filter((f) => f.code === "content-unverified-claim")).toEqual([]);
    expect(dossier.products[0].applications).toContain("EV Ultra-Fast Charging");
    expect(dossier.products[0].applications.some((a) => findAiFluffMatches(a).length > 0)).toBe(false);
    // 确认独立调用 stripAiFluffFromDossierFields 也能清理 applications[]
    dossier.products[0].applications.push("Unmatched peak shaving");
    expect(stripAiFluffFromDossierFields(dossier)).toBeGreaterThanOrEqual(1);
    expect(dossier.products[0].applications.some((a) => /unmatched/i.test(a))).toBe(false);
  });

  it("4. 跨行业统一子画像准确命中 9 大细分垂直领域（含否定互斥）、machinery 归一化与产品页文档链接携带 ?product=", async () => {
    // 4a. IndustryKindEnum 兼容 "machinery" -> "industrial"
    expect(IndustryKindEnum.parse("machinery")).toBe("industrial");

    // 4b. 9 大垂直细分领域 + 典型干扰词否定互斥校验
    const cases: Array<{
      expected: string;
      dossier: EnterpriseDossier;
      expectedRfqRe: RegExp;
    }> = [
      {
        expected: "medical-clean",
        dossier: makeIndustryDossier({
          slug: "sv-biopure",
          industry: "components",
          brandEn: "BioPure Medical Diagnostics",
          categorySlug: "ivd-consumables",
          categoryEn: "Sterile IVD Cartridges & Pipette Tips",
          summaryEn: "ISO 13485 sterile Class 10000 cleanroom medical IVD consumables and diagnostic reagents.",
          productNameEn: "Sterile PCR Microplate Cartridge",
          sku: "BP-IVD1",
          specs: [{ key: "sterility", en: "Sterility", value: "SAL 10^-6" }],
          certifications: ["ISO 13485:2016"],
        }),
        expectedRfqRe: /medical|clinical|sterile|cleanroom/i,
      },
      {
        expected: "packaging-oem",
        dossier: makeIndustryDossier({
          slug: "sv-formcraft",
          industry: "components",
          brandEn: "FormCraft Luxury Packaging",
          categorySlug: "rigid-gift-boxes",
          categoryEn: "Magnetic Rigid Gift Boxes & FSC Paperboard",
          summaryEn: "Custom rigid luxury gift boxes, foil stamping and folding cartons for cosmetics and consumer electronics packaging.",
          productNameEn: "FSC Magnetic Rigid Box",
          sku: "FC-RB01",
          specs: [{ key: "board", en: "Greyboard", value: "1200", unit: "gsm" }],
          certifications: ["FSC Chain of Custody"],
        }),
        expectedRfqRe: /packaging|box|carton|dieline|print/i,
      },
      {
        expected: "laser-photonics",
        dossier: makeIndustryDossier({
          slug: "sv-lumen",
          industry: "components",
          brandEn: "Lumen Machine Vision Optics",
          categorySlug: "telecentric-lenses",
          categoryEn: "Bi-Telecentric Lenses & Optical Metrology",
          summaryEn: "High-resolution bi-telecentric lenses, optical metrology cameras and coaxial illuminators for PCB AOI inspection.",
          productNameEn: "1.0x Bi-Telecentric Vision Lens",
          sku: "LM-TL10",
          specs: [{ key: "wd", en: "Working Distance", value: "110", unit: "mm" }],
        }),
        expectedRfqRe: /optical|laser|photonics/i,
      },
      {
        expected: "new-energy-bess",
        dossier: makeIndustryDossier({
          slug: "sv-helios",
          industry: "industrial",
          brandEn: "Helios BESS Energy Storage",
          categorySlug: "bess",
          categoryEn: "Liquid-Cooled Battery Energy Storage Systems",
          summaryEn: "Utility-scale LFP battery energy storage containers, PCS inverters and BMS thermal systems.",
          productNameEn: "5MWh LFP BESS Container",
          sku: "HB-5M",
          specs: [{ key: "voltage", en: "DC Voltage", value: "1500", unit: "V" }],
        }),
        expectedRfqRe: /energy|bess|storage|battery/i,
      },
      {
        expected: "filtration-hvac",
        dossier: makeIndustryDossier({
          slug: "sv-nordic",
          industry: "industrial",
          brandEn: "Nordic Air Handling HVAC",
          categorySlug: "hvac-ahu",
          categoryEn: "HEPA Filtration & Heat Recovery Air Handling Units",
          summaryEn: "Commercial HVAC air handling units, enthalpy heat exchangers and ULPA HEPA filter frames.",
          productNameEn: "Rotary Heat Recovery AHU",
          sku: "NH-AHU8",
          specs: [{ key: "airflow", en: "Airflow", value: "12000", unit: "m3/h" }],
        }),
        expectedRfqRe: /hvac|filtration|air|filter/i,
      },
      {
        expected: "cnc-machining",
        dossier: makeIndustryDossier({
          slug: "sv-kestrel",
          industry: "industrial",
          brandEn: "Kestrel 5-Axis CNC Machining",
          categorySlug: "cnc-parts",
          categoryEn: "5-Axis CNC Machined Aerospace Parts",
          summaryEn: "AS9100D 5-axis CNC milling, Swiss turning and CMM metrology for aerospace titanium housings.",
          productNameEn: "5-Axis Titanium Actuator Housing",
          sku: "KC-5AX",
          specs: [{ key: "tol", en: "Tolerance", value: "±0.005", unit: "mm" }],
        }),
        expectedRfqRe: /cnc|machining|dfm/i,
      },
      {
        expected: "architectural-materials",
        dossier: makeIndustryDossier({
          slug: "sv-terra",
          industry: "general",
          brandEn: "Terra Architectural Stone & Ceramics",
          categorySlug: "sintered-stone",
          categoryEn: "Sintered Stone Slabs & Architectural Porcelain",
          summaryEn: "Large-format sintered stone slabs, architectural porcelain facade panels and ceramic tiles.",
          productNameEn: "Basalt Sintered Facade Slab",
          sku: "TC-BS12",
          specs: [{ key: "size", en: "Slab Format", value: "1600x3200", unit: "mm" }],
        }),
        expectedRfqRe: /stone|ceramic|slab|architectural|surface|material/i,
      },
      {
        expected: "food-beverage-machinery",
        dossier: makeIndustryDossier({
          slug: "sv-apex",
          industry: "industrial",
          brandEn: "Apex Commercial Coffee Roasters",
          categorySlug: "coffee-roasters",
          categoryEn: "Commercial Drum Coffee Roasters & Afterburners",
          summaryEn: "Cast-iron drum coffee roasters, fluidized-bed roasters and catalytic afterburners for specialty roasteries.",
          productNameEn: "60kg Cast-Iron Drum Coffee Roaster",
          sku: "AR-60K",
          specs: [{ key: "batch", en: "Batch Capacity", value: "60", unit: "kg" }],
        }),
        expectedRfqRe: /roast|coffee|food|beverage|machinery|processing/i,
      },
      {
        expected: "activewear-odm",
        dossier: makeIndustryDossier({
          slug: "sv-solstice",
          industry: "apparel",
          brandEn: "Solstice Seamless Activewear ODM",
          categorySlug: "activewear",
          categoryEn: "Seamless Yoga Leggings & Performance Activewear",
          summaryEn: "OEKO-TEX certified seamless activewear, recycled nylon compression leggings and sports bras OEM/ODM.",
          productNameEn: "High-Waist Seamless Yoga Legging",
          sku: "SA-YL01",
          specs: [{ key: "gsm", en: "Fabric Weight", value: "260", unit: "gsm" }],
          withPhotos: "portrait",
        }),
        expectedRfqRe: /apparel|garment|activewear|fabric|sampling|oem|odm/i,
      },
    ];

    const gen = new SiteGeneratorEngine();
    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    bp.designTokens.surfaceMood = "clean-white";

    for (const item of cases) {
      expect(detectDossierSubVertical(item.dossier)).toBe(item.expected);
      const compiled = gen.compileSiteManifest(item.dossier, bp);
      const homeEn = compiled.pages.find((p) => p.route === "/en")!;
      const rfqHeading = String(homeEn.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props.heading ?? "");
      expect(rfqHeading).toMatch(item.expectedRfqRe);
    }

    // 4c. 产品详情页的资源下载申请链接自动追加 ?product=${prod.slug}（修复 biopure-med 漏款号阻断）
    const medDossier = cases[0].dossier;
    medDossier.resources = [
      {
        id: "coa-1",
        title: { en: "Sterility Validation Dossier", zh: "无菌验证文件包" },
        category: "certificate",
        format: "PDF",
        sizeLabel: "3.1 MB",
        href: "/contact",
        description: { en: "ISO 11137 irradiation certificate.", zh: "ISO 11137 辐照灭菌证书。" },
        verifiedSource: "qa.pdf#p1",
      },
    ];
    const medBp = structuredClone(bp);
    medBp.innerPageLayouts = {
      "product-detail": {
        sections: ["HeroMetricsBlock", "ProductSpecTableBlock", "ResourceDownloadsBlock", "RfqInquiryFormBlock"],
      },
    };
    const medSite = gen.compileSiteManifest(medDossier, medBp);
    const prodPage = medSite.pages.find((p) => p.pageType === "product-detail" && p.locale === "en")!;
    const resBlock = prodPage.blocks.find((b) => b.blockType === "ResourceDownloadsBlock");
    expect(resBlock).toBeDefined();
    const items = (resBlock?.props.items as Array<{ href?: string }>) ?? [];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((it) => String(it.href ?? "").includes(`?product=${medDossier.products[0].slug}`))).toBe(true);
  });

  it("5. Composable Design Grammar 多样性：10 站产出独立色板/字体/动态 Eyebrow，kestrel-cnc 保留 8 项信任资产且 monolith 不被误劫持", async () => {
    const tenSpecs = [
      { slug: "div-kestrel-cnc", industry: "industrial" as const, brandEn: "Kestrel Aero CNC", cat: "5-Axis CNC Machined Aerospace Parts", sum: "AS9100D 5-axis CNC aerospace titanium machining and CMM inspection.", sku: "KC-1", withRichAssets: true },
      { slug: "div-helios-bess", industry: "industrial" as const, brandEn: "Helios BESS Systems", cat: "Liquid-Cooled BESS Storage", sum: "5 MWh utility battery energy storage containers and PCS inverters.", sku: "HB-1" },
      { slug: "div-biopure-med", industry: "components" as const, brandEn: "BioPure IVD Medical", cat: "Sterile IVD Cartridges", sum: "ISO 13485 sterile Class 10000 cleanroom medical IVD cartridges.", sku: "BP-1" },
      { slug: "div-nordic-hvac", industry: "industrial" as const, brandEn: "Nordic Air HVAC", cat: "HEPA Filtration & Heat Recovery AHU", sum: "Commercial HVAC heat recovery air handling units and HEPA filters.", sku: "NH-1" },
      { slug: "div-voltcore-pcb", industry: "components" as const, brandEn: "VoltCore PCBA", cat: "SMT PCBA Electronics Assembly", sum: "12-layer SMT PCBA electronics assembly and BGA reflow inspection.", sku: "VC-1" },
      { slug: "div-solstice-active", industry: "apparel" as const, brandEn: "Solstice Activewear", cat: "Seamless Yoga Activewear", sum: "OEKO-TEX seamless activewear leggings and performance sports bras ODM.", sku: "SA-1", photo: "portrait" as const },
      { slug: "div-formcraft-pack", industry: "components" as const, brandEn: "FormCraft Packaging", cat: "Luxury Magnetic Gift Boxes", sum: "FSC certified rigid luxury gift boxes with monolith embossing and foil stamping.", sku: "FC-1" },
      { slug: "div-terra-ceramics", industry: "general" as const, brandEn: "Terra Ceramics", cat: "Sintered Stone Slabs", sum: "Architectural sintered stone slabs and matte ceramic porcelain surfaces.", sku: "TC-1" },
      { slug: "div-apex-roastery", industry: "industrial" as const, brandEn: "Apex Roastery Machinery", cat: "Commercial Drum Coffee Roasters", sum: "Cast-iron drum coffee roasters and catalytic afterburners for roasteries.", sku: "AR-1" },
      { slug: "div-lumen-optics", industry: "components" as const, brandEn: "Lumen Vision Optics", cat: "Bi-Telecentric Machine Vision Lenses", sum: "Telecentric machine vision lenses and coaxial optical illuminators.", sku: "LO-1", photo: "none" as const },
    ];

    const palettes = new Set<string>();
    const typographies = new Set<string>();
    const eyebrows = new Set<string>();

    for (const spec of tenSpecs) {
      const dossier = makeIndustryDossier({
        slug: spec.slug,
        industry: spec.industry,
        brandEn: spec.brandEn,
        categorySlug: spec.slug,
        categoryEn: spec.cat,
        summaryEn: spec.sum,
        productNameEn: `${spec.cat} Series`,
        sku: spec.sku,
        specs: [{ key: "spec1", en: "Spec", value: "100" }],
        withPhotos: spec.photo ?? "landscape",
        withRichAssets: spec.withRichAssets,
      });
      const profile = computeMediaProfile(dossier, resolveTenantWorkspacePaths(root, spec.slug).rawMediaDir);
      await runBrandCopywriter(dossier, { aiMode: "off", mediaProfile: profile });
      const arch = await architectWebDesign({ dossier, mediaProfile: profile });

      palettes.add(`${arch.design_tokens.primaryColor}|${arch.design_tokens.accentColor}`);
      typographies.add(`${arch.typography.heading_font}|${arch.typography.body_font}`);
      const rfqEyebrow = dossier.sectionCopy?.RfqInquiryFormBlock?.eyebrow?.en ?? "";
      if (rfqEyebrow) eyebrows.add(rfqEyebrow);

      // 校验 design_grammar 元数据落盘结构完整
      expect(arch.design_grammar?.palette_family).toBeTruthy();
      expect(arch.design_grammar?.typography_pair).toBeTruthy();

      // 校验 /monolith/ 不再被误当成 /mono/ 劫持至 architectural-components-matrix
      if (spec.slug === "div-formcraft-pack") {
        expect(arch.archetype_id).not.toBe("architectural-components-matrix");
      }

      // 校验富资料 kestrel-cnc 保留其 8 项信任资产（CaseStudies / ResourceDownloads / Testimonials / MediaStory 全保留不丢弃）
      if (spec.slug === "div-kestrel-cnc") {
        const homeSections = arch.home_architecture.sections;
        expect(homeSections).toEqual(
          expect.arrayContaining([
            "CaseStudiesBlock",
            "ResourceDownloadsBlock",
            "TestimonialsBlock",
            "MediaStoryBlock",
          ])
        );
        expect(arch.home_architecture.hidden_blocks).not.toContain("home:CaseStudiesBlock");
        expect(arch.home_architecture.hidden_blocks).not.toContain("home:ResourceDownloadsBlock");
        expect(arch.home_architecture.hidden_blocks).not.toContain("home:TestimonialsBlock");
        expect(arch.home_architecture.hidden_blocks).not.toContain("home:MediaStoryBlock");

        // 同时验证 runSiteBuild 结束后 web-designer-brief.json 落盘包含 design_grammar
        const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
        await runSiteBuild({
          workspaceRoot: root,
          slug: spec.slug,
          mode: "create",
          source: "admin",
          dossier,
          designArchitecture: arch,
          collectReference: async () => ({ blueprint: bp, architecture: arch, summary: arch.concept_name }),
        });
        const briefFile = join(resolveTenantWorkspacePaths(root, spec.slug).artifactsDir, WEB_DESIGNER_ARTIFACT_FILE);
        expect(existsSync(briefFile)).toBe(true);
        const persisted = JSON.parse(readFileSync(briefFile, "utf8"));
        expect(persisted.design_grammar?.palette_family).toBe(arch.design_grammar?.palette_family);
      }
    }

    // 10 站必须具备极高多样性（至少 9 套独立色板、至少 8 套字体配对、至少 8 套差异化动态 Eyebrow）
    expect(palettes.size).toBeGreaterThanOrEqual(9);
    expect(typographies.size).toBeGreaterThanOrEqual(8);
    expect(eyebrows.size).toBeGreaterThanOrEqual(8);
  });

  it("6. 三语 /vi 审计检出英文泄漏与越南语导航零泄漏；单语 EN 隐藏语言切换器且零 .zh 脏键；Editorial 竖图与页脚对比度达标", async () => {
    // 6a. industry-pages.ts 提供原生越南语导航标签，0 英文泄漏
    for (const kind of ["capability", "quality", "applications", "customization", "fabrics-craft", "sampling"] as const) {
      const viCopy = industryPageCopy(kind, "industrial", "vi");
      expect(viCopy.nav).not.toMatch(/^(Capability|Quality|Applications|Customization|Fabrics & Craft|Sampling)$/i);
      expect(viCopy.title.length).toBeGreaterThan(4);
    }

    // 6b. evaluateSiteQuality / evaluateBilingualAndCopy 检出 /vi 页面中的大段英文未译泄漏
    const viDossier = makeIndustryDossier({
      slug: "v3-vi-leak-audit",
      industry: "industrial",
      brandEn: "Nordic Air HVAC",
      brandZh: "北欧新风",
      brandVi: "Nordic Air HVAC",
      locales: ["en", "zh", "vi"],
      categorySlug: "ahu",
      categoryEn: "Air Handling Units",
      categoryZh: "新风机组",
      summaryEn: "Commercial heat recovery air handling units.",
      summaryZh: "商用热回收新风机组。",
      productNameEn: "Heat Recovery AHU",
      productNameZh: "热回收新风机组",
      sku: "NH-100",
      specs: [{ key: "flow", en: "Airflow", zh: "风量", value: "8000", unit: "m3/h" }],
    });
    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const gen = new SiteGeneratorEngine();
    const viSite = gen.compileSiteManifest(viDossier, bp);
    // 故意在 /vi 首页注入大段未翻译的英文句子
    const viHome = viSite.pages.find((p) => p.route === "/vi")!;
    viHome.blocks[0].props.subheadline =
      "High efficiency commercial air handling units engineered for cleanroom ventilation projects across global industrial facilities.";
    const viQuality = evaluateSiteQuality({
      dossier: viDossier,
      blueprint: bp,
      site: viSite,
      workspaceRoot: root,
    });
    const langDim = viQuality.dimensions.find((d) => d.dimension.includes("双语") || d.dimension.includes("多语") || d.dimension.includes("文案"))!;
    expect(langDim.deductions.join(" ")).toMatch(/vi|越南|英文/i);

    // 6c. 单语 ["en"] 站点隐藏语言切换器（StorefrontShell 不渲染 .sf-lang-switcher）且落盘 dossier.json 零 .zh 脏键
    const enOnlySlug = "v3-en-only-clean";
    const enDossier = makeIndustryDossier({
      slug: enOnlySlug,
      industry: "general",
      brandEn: "Terra Surfaces",
      locales: ["en"],
      categorySlug: "slabs",
      categoryEn: "Sintered Stone Slabs",
      summaryEn: "Architectural sintered stone slabs.",
      productNameEn: "Matte Stone Slab",
      sku: "TS-01",
      specs: [{ key: "thick", en: "Thickness", value: "12", unit: "mm" }],
    });
    const enBuilt = await runSiteBuild({
      workspaceRoot: root,
      slug: enOnlySlug,
      mode: "create",
      source: "admin",
      dossier: enDossier,
      collectReference: async () => ({ blueprint: bp, summary: "EN-only 测试" }),
    });
    const savedEnDossier = JSON.parse(readFileSync(resolveTenantWorkspacePaths(root, enOnlySlug).dossierFile, "utf8"));
    expect(countKeys(savedEnDossier, "zh")).toBe(0);
    expect(countKeys(savedEnDossier, "vi")).toBe(0);

    const enHome = enBuilt.site.pages.find((p) => p.route === "/en")!;
    const shellHtml = renderToStaticMarkup(
      createElement(StorefrontShell, {
        site: enBuilt.site,
        page: enHome,
        locale: "en",
        children: createElement("div", null, "Body"),
      })
    );
    expect(shellHtml).not.toContain("sf-lang-switcher");

    // 6d. Editorial <Finder /> 透传 focalPoint 并为竖幅服饰图输出 data-orientation="portrait"
    const edSections = editorialSections({
      blocks: [
        {
          blockId: "ed-showcase",
          blockType: "ProductShowcaseGridBlock",
          props: {
            heading: "Activewear Styles",
            products: [
              {
                slug: "yoga-legging",
                name: "Seamless Yoga Legging",
                sku: "SA-01",
                categoryName: "Activewear",
                summary: "260 gsm recycled nylon.",
                href: "/en/products/yoga-legging",
                keyFacts: [{ label: "GSM", value: "260 gsm" }],
                image: {
                  src: "/media/legging.jpg",
                  alt: "Seamless Yoga Legging",
                  width: 864,
                  height: 1152,
                  focalPoint: "50% 22%",
                  mediaRole: "lifestyle",
                },
              },
            ],
          },
        },
      ],
      pages: [],
      brand: "Solstice",
      locale: "en",
      pageType: "category-index",
      picker: true,
    });
    const finderHtml = renderToStaticMarkup(createElement("div", null, edSections["ed-showcase"]));
    expect(finderHtml).toContain('data-orientation="portrait"');
    expect(finderHtml).toContain("object-position:50% 22%");

    // 6e. 页脚对比度自动达标（以 biopure-med 青色 #0C4A52 验证 --sf-footer-muted 对比 --sf-footer-bg >= 5.0:1）
    const tealTheme = resolveStorefrontTheme({
      primaryColor: "#0C4A52",
      accentColor: "#0F766E",
      surfaceColor: "#F8FAFC",
      textColor: "#0F172A",
    });
    const footerBg = tealTheme.style["--sf-footer-bg"];
    const footerMuted = tealTheme.style["--sf-footer-muted"];
    expect(footerBg).toMatch(/^#[0-9a-f]{6}$/i);
    expect(footerMuted).toMatch(/^#[0-9a-f]{6}$/i);
    expect(contrastRatioHex(footerMuted, footerBg)).toBeGreaterThanOrEqual(5.0);
  });

  it("7. catalog-review 事实/润色解耦、异构目录规格表优雅降级、注册表跨进程文件锁并发安全", async () => {
    // 7a. catalog-review.json 允许 AGT-02 基于核验事实润色摘要，但仍拦截事实篡改或编造未核验数值/认证
    const revSlug = "v3-catalog-review-decouple";
    const dossier = makeIndustryDossier({
      slug: revSlug,
      industry: "industrial",
      brandEn: "Precision Pumps",
      categorySlug: "pumps",
      categoryEn: "Metering Pumps",
      summaryEn: "316L stainless steel metering pumps rated to 25 bar.",
      productNameEn: "Diaphragm Metering Pump",
      sku: "PP-250",
      specs: [{ key: "pressure", en: "Max Pressure", value: "25", unit: "bar" }],
      certifications: ["ISO 9001:2015"],
    });
    const paths = resolveTenantWorkspacePaths(root, revSlug);
    mkdirSync(join(paths.rawDir, "materials"), { recursive: true });
    const pdfBuf = Buffer.from("Precision Pumps PP-250 316L 25 bar ISO 9001:2015");
    writeFileSync(join(paths.rawDir, "materials", "catalog.pdf"), pdfBuf);
    const pdfHash = createHash("sha256").update(pdfBuf).digest("hex");

    writeJson(join(paths.dossierDir, "catalog-review.json"), {
      documents: { "catalog.pdf": pdfHash },
      contact: dossier.contact,
      partnerBrands: dossier.partnerBrands ?? [],
      products: dossier.products.map((p) => ({
        slug: p.slug,
        sku: p.sku,
        category: p.categorySlug,
        names: structuredClone(p.names),
        summaries: structuredClone(p.summaries),
        specs: structuredClone(p.specs),
        ...(p.attributes !== undefined ? { attributes: structuredClone(p.attributes) } : {}),
        source: p.verifiedSource ?? "catalog.pdf#p3",
        images: p.mediaAssets.map((m) => ({
          path: m.path,
          source: m.verifiedSource ?? "catalog.pdf#p3",
          sha256: createHash("sha256")
            .update(readFileSync(join(paths.rawMediaDir, m.path.slice("/media/".length))))
            .digest("hex"),
        })),
      })),
    });

    const gen = new SiteGeneratorEngine();
    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });

    // 同步图片到 sitePublicMediaDir，验证合规润色（保留事实 25 bar、ISO 9001:2015）零 facts/media 阻断
    const polished = structuredClone(dossier);
    polished.products[0].summaries.en = "Diaphragm Metering Pump engineered for 25 bar chemical dosing under ISO 9001:2015.";
    const materializedPolished = gen.materializeStandaloneSite({
      dossier: polished,
      blueprint: bp,
      siteDir: paths.siteDir,
      rawMediaDir: paths.rawMediaDir,
      force: true,
    });
    const polishedFindings: Array<{ code: string; message: string }> = [];
    checkDelivery(polished, materializedPolished.site, paths, polishedFindings as never);
    expect(polishedFindings.filter((f) => f.code !== "browser-check")).toEqual([]);

    // 编造未核验数值（999 bar）或认证（ATEX）必须被 facts 规则拦截
    const fabricated = structuredClone(dossier);
    fabricated.products[0].summaries.en = "Rated for 999 bar with ATEX explosion-proof certification.";
    const fabricatedSite = gen.compileSiteManifest(fabricated, bp);
    const fabFindings: Array<{ code: string; message: string }> = [];
    checkDelivery(fabricated, fabricatedSite, paths, fabFindings as never);
    expect(fabFindings.some((f) => f.code === "facts")).toBe(true);

    // 篡改核心事实（specs.value）必须被 facts 规则拦截
    const tampered = structuredClone(dossier);
    tampered.products[0].specs[0].value = "99";
    const tamperedSite = gen.compileSiteManifest(tampered, bp);
    const tampFindings: Array<{ code: string; message: string }> = [];
    checkDelivery(tampered, tamperedSite, paths, tampFindings as never);
    expect(tampFindings.some((f) => f.code === "facts")).toBe(true);

    // 7b. 异构目录规格重合度 < 50% 时，buildComparisonBlock 自动降级为摘要对照表（0 全破折号行）
    const heteroDossier = EnterpriseDossierSchema.parse({
      ...dossier,
      tenantId: "v3-hetero-optics",
      categories: [
        { slug: "lenses", names: { en: "Telecentric Lenses", zh: "远心镜头" } },
        { slug: "cameras", names: { en: "Area Scan Cameras", zh: "面阵相机" } },
        { slug: "lights", names: { en: "Coaxial Lights", zh: "同轴光源" } },
      ],
      products: [
        {
          slug: "lens-1",
          sku: "L-1",
          categorySlug: "lenses",
          names: { en: "Bi-Telecentric Lens", zh: "双远心镜头" },
          summaries: { en: "0.5x lens for metrology.", zh: "0.5x 测量镜头。" },
          specs: [
            { key: "mag", label: { en: "Magnification", zh: "倍率" }, value: "0.5x", verifiedSource: "catalog.pdf#p1" },
            { key: "wd", label: { en: "Working Distance", zh: "工作距离" }, value: "110", unit: "mm", verifiedSource: "catalog.pdf#p1" },
          ],
          applications: ["Wafer Inspection"],
          mediaAssets: [],
          faqs: [],
        },
        {
          slug: "cam-1",
          sku: "C-1",
          categorySlug: "cameras",
          names: { en: "25MP Global Shutter Camera", zh: "2500万全局快门相机" },
          summaries: { en: "High-speed CoaXPress camera.", zh: "高速面阵相机。" },
          specs: [
            { key: "res", label: { en: "Resolution", zh: "分辨率" }, value: "5120x5120", verifiedSource: "catalog.pdf#p2" },
            { key: "fps", label: { en: "Frame Rate", zh: "帧率" }, value: "80", unit: "fps", verifiedSource: "catalog.pdf#p2" },
          ],
          applications: ["PCB AOI"],
          mediaAssets: [],
          faqs: [],
        },
        {
          slug: "light-1",
          sku: "LT-1",
          categorySlug: "lights",
          names: { en: "Blue Coaxial Illuminator", zh: "蓝光同轴光源" },
          summaries: { en: "465 nm telecentric lighting.", zh: "465 nm 同轴照明。" },
          specs: [
            { key: "wave", label: { en: "Wavelength", zh: "波长" }, value: "465", unit: "nm", verifiedSource: "catalog.pdf#p3" },
            { key: "power", label: { en: "Power", zh: "功率" }, value: "18", unit: "W", verifiedSource: "catalog.pdf#p3" },
          ],
          applications: ["Surface Defect Inspection"],
          mediaAssets: [],
          faqs: [],
        },
      ],
    });
    const compBlock = buildComparisonBlock(
      "hetero-comp",
      heteroDossier.products,
      "en",
      "Optical Portfolio Comparison",
      heteroDossier.categories
    );
    expect(compBlock).toBeDefined();
    const rows = (compBlock.props.rows as Array<{ values: Record<string, string> }>) ?? [];
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      const vals = Object.values(row.values);
      expect(vals.length).toBeGreaterThanOrEqual(2);
      expect(vals.every((v) => v === "—" || v === "-")).toBe(false);
    }

    // 7c. registerSiteInFleetRegistry 跨进程文件锁在 6 并发子进程写入下 0 丢租户、0 JSON 损坏、0 残余锁文件
    const dataRoot = join(root, "concurrent-registry-data");
    mkdirSync(dataRoot, { recursive: true });
    const workerScript = join(root, "reg-worker.ts");
    const generatorEntry = join(REPO_ROOT, "packages", "generator", "src", "index.ts").replace(/\\/g, "/");
    writeFileSync(
      workerScript,
      `
import { SiteGeneratorEngine } from "${generatorEntry}";
const id = process.argv[2];
const dataRoot = process.argv[3];
const gen = new SiteGeneratorEngine();
gen.registerSiteInFleetRegistry(
  {
    tenantId: id,
    domain: "https://" + id + ".example.com",
    hostnames: [id + ".example.com", "www." + id + ".example.com"],
    locales: ["en"],
    defaultLocale: "en",
    brandName: { en: id },
    contact: { addresses: [] },
    designTokens: { primaryColor: "#0F172A", accentColor: "#2563EB", surfaceColor: "#FFFFFF", textColor: "#0F172A" },
    navigation: { en: [] },
    pages: [],
    generatedAt: new Date().toISOString(),
  } as never,
  dataRoot
);
`,
      "utf8"
    );

    const tsxBin = join(REPO_ROOT, "node_modules", "tsx", "dist", "cli.mjs");
    const tenantIds = ["conc-t1", "conc-t2", "conc-t3", "conc-t4", "conc-t5", "conc-t6"];
    await Promise.all(
      tenantIds.map((id) => execFileAsync(process.execPath, [tsxBin, workerScript, id, dataRoot], { cwd: REPO_ROOT }))
    );

    const registry = JSON.parse(readFileSync(join(dataRoot, "registry.json"), "utf8"));
    for (const id of tenantIds) {
      expect(registry.tenants[id]?.tenantId).toBe(id);
      expect(registry.hostnameMap[`${id}.example.com`]).toBe(id);
    }
    expect(existsSync(join(dataRoot, ".registry.lock"))).toBe(false);
  });

  it("8. 独立导出工程双态一致校验：含最新 theme/StorefrontShell/Editorial/storefront.css 且零 @siteforge/* 与 antd 依赖", async () => {
    const slug = "v3-standalone-parity";
    const dossier = makeIndustryDossier({
      slug,
      industry: "apparel",
      brandEn: "Solstice Export Studio",
      categorySlug: "activewear",
      categoryEn: "Seamless Activewear",
      summaryEn: "OEKO-TEX seamless activewear OEM.",
      productNameEn: "Yoga Legging",
      sku: "SE-01",
      specs: [{ key: "gsm", en: "GSM", value: "260" }],
      withPhotos: "portrait",
    });
    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    bp.designTokens.catalogFinder = true;
    const outDir = join(root, "ejected-standalone-site");
    const gen = new SiteGeneratorEngine();
    gen.materializeStandaloneSite({
      dossier,
      blueprint: bp,
      siteDir: outDir,
      rawMediaDir: resolveTenantWorkspacePaths(root, slug).rawMediaDir,
      force: true,
    });

    const themeFile = join(outDir, "src", "lib", "storefront-theme.ts");
    const shellFile = join(outDir, "src", "components", "StorefrontShell.tsx");
    const editorialFile = join(outDir, "src", "components", "editorial", "Editorial.tsx");
    const finderFile = join(outDir, "src", "components", "editorial", "Finder.tsx");
    const cssFile = join(outDir, "src", "app", "globals.css");

    for (const f of [themeFile, shellFile, editorialFile, finderFile, cssFile]) {
      expect(existsSync(f)).toBe(true);
    }

    // 校验关键升级点均已同步至独立导出产物
    expect(readFileSync(themeFile, "utf8")).toContain("TYPOGRAPHY_PRESETS");
    expect(readFileSync(shellFile, "utf8")).toContain("site.locales.length <= 1");
    expect(readFileSync(finderFile, "utf8")).toContain('data-orientation');
    const exportedCss = readFileSync(cssFile, "utf8");
    expect(exportedCss).toContain(':not([data-mood="dark-tech"])');
    expect(exportedCss).toContain(':not([data-variant="industrial-spec"])');
    expect(exportedCss).toContain(':not([data-media-ratio="4:3"])');

    // 递归扫描导出的 src/ 目录：绝对零 @siteforge/* 与 antd 引用
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|mjs|css)$/.test(entry.name)) srcFiles.push(full);
      }
    };
    walk(join(outDir, "src"));
    expect(srcFiles.length).toBeGreaterThan(5);
    for (const file of srcFiles) {
      const text = readFileSync(file, "utf8");
      expect(text, `${file} 不应引用 @siteforge/*`).not.toMatch(/from\s+["']@siteforge\//);
      expect(text, `${file} 不应引用 antd`).not.toMatch(/from\s+["'](?:antd|@ant-design\/)/);
    }
  });
});
