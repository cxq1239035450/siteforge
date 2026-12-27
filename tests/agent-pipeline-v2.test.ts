/**
 * @file 6-Agent 单写入者真并行 DAG 升级综合验收测试（Phase A）
 * @description 严格证明：
 * 1. Stage 2 真并行执行（Promise.all 并发重叠时间戳与总耗时 < 串行之和）及检查点安全续跑；
 * 2. 零偷懒/零相同 digest 短路空转步骤（6/6 现役 Agent 各司其职）；
 * 3. P0/P1 全量冲突清零（replan 保真、heroVariant 不被遮蔽、site-architecture 零误杀、reference_url 隔离、
 *    page-scoped blockVariants 零泄露、内页叙事与 innerPageLayouts、零脏 .vi 键、跨槽位撞图统一消解、
 *    AI 腔返工与 architectFixer 解除 hiddenBlocks、SplitLayout/BentoGrid/heroCarousel/对比度/Editorial/激光询盘）；
 * 4. 100% 诚实遥测与双轨模式（离线确定性模式 + Mocked LLM 全链路调用含 variationIndex > 0 与多模态视觉审稿）。
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  SiteBuildRunSchema,
  type CompiledBlock,
  type EnterpriseDossier,
  type SiteBuildRun,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { auditContentQuality, findAiFluffMatches } from "@siteforge/seo-geo";
import { BlockRenderer, resolveStorefrontTheme } from "@siteforge/storefront-ui";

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

import { mastraSupportsVision } from "@siteforge/adapters/src/mastra";
import { editorialSections } from "../apps/platform/src/components/editorial/Editorial";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";
import { runBrandCopywriter } from "../apps/platform/src/lib/brand-copywriter-agent";
import { buildFiles, writeJson } from "../apps/platform/src/lib/build-files";
import { mediaGaps } from "../apps/platform/src/lib/build-gates";
import { verifyCandidate } from "../apps/platform/src/lib/build-versions";
import { saveDesignStudioDraft } from "../apps/platform/src/lib/design-studio";
import { extractMaterialsWithAi } from "../apps/platform/src/lib/material-extract";
import { countUniqueRealPhotos, reconcileCrossSlotMedia } from "../apps/platform/src/lib/material-media";
import { readQualityRatchet } from "../apps/platform/src/lib/quality-ratchet";
import {
  BUILD_ROLES,
  STAGE_2_PARALLEL_GROUP,
  STAGE_4_PARALLEL_GROUP,
  runSiteBuild,
} from "../apps/platform/src/lib/site-build-orchestrator";
import { evaluateSiteQuality } from "../apps/platform/src/lib/site-designer-skill";
import { rebuildSiteFromProfile } from "../apps/platform/src/lib/site-profile";
import { inspectStorefrontSkills } from "../apps/platform/src/lib/storefront-skills";
import { runVisualCritique } from "../apps/platform/src/lib/visual-critic";
import {
  WEB_DESIGNER_ARTIFACT_FILE,
  applyWebDesignArchitecture,
  architectWebDesign,
  architectWebDesignWithTelemetry,
  syncHeroVariantOverride,
} from "../apps/platform/src/lib/web-designer-agent";

let root: string;

/** 构造合法 PNG 测试位图（指定宽高和唯一内容指纹）。 */
function makePng(width: number, height: number, seed: number): Buffer {
  const buf = Buffer.alloc(8192, seed & 0xff);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 6;
  return buf;
}

/** 构造可复用的双语工业/激光/服饰测试档案并落盘真实测试图片。 */
function makeRichDossier(
  slug: string,
  kind: "valve" | "laser" | "knitwear",
  options: { withPhotoCollision?: boolean; withDirtyVi?: boolean; withAiFluff?: boolean } = {}
): { dossier: EnterpriseDossier; rawMediaDir: string } {
  const paths = resolveTenantWorkspacePaths(root, slug);
  mkdirSync(paths.rawMediaDir, { recursive: true });

  const heroFile = `${kind}-hero.png`;
  const factoryFile = `${kind}-factory.png`;
  const prod1File = `${kind}-prod-1.png`;
  const prod2File = `${kind}-prod-2.png`;
  writeFileSync(join(paths.rawMediaDir, heroFile), makePng(1280, 720, 11));
  writeFileSync(join(paths.rawMediaDir, factoryFile), makePng(1280, 720, 22));
  writeFileSync(join(paths.rawMediaDir, prod1File), makePng(kind === "knitwear" ? 864 : 1152, kind === "knitwear" ? 1152 : 864, 33));
  writeFileSync(join(paths.rawMediaDir, prod2File), makePng(kind === "knitwear" ? 864 : 1152, kind === "knitwear" ? 1152 : 864, 44));

  const src = `${kind}-spec-2026.pdf`;
  const vi = options.withDirtyVi ? { vi: "Dirty Vietnamese copy that should not exist" } : {};
  const fluffPrefix = options.withAiFluff ? "World-class revolutionary cutting-edge " : "";

  if (kind === "laser") {
    const dossier = EnterpriseDossierSchema.parse({
      tenantId: slug,
      industry: "industrial",
      brandName: { en: "Lumina Photonics", zh: "流明光电激光", ...vi },
      legalName: "Lumina Photonics Systems Ltd.",
      foundedYear: 2015,
      locales: ["en", "zh"],
      defaultLocale: "en",
      domain: `https://${slug}.example.com`,
      heroMedia: {
        verifiedSource: `${src}#p1`,
        path: `/media/${heroFile}`,
        alt: { en: "Cleanroom CNC fiber laser workstation", zh: "洁净车间光纤激光工作站" },
        width: 1280,
        height: 720,
        isHero: true,
      },
      factoryMedia: [
        {
          verifiedSource: `${src}#p3`,
          path: options.withPhotoCollision ? `/media/${prod2File}` : `/media/${factoryFile}`,
          alt: { en: "Optical laser calibration cleanroom", zh: "光电激光洁净标定车间" },
          width: 1152,
          height: 864,
          isHero: false,
        },
      ],
      partnerBrands: [{ name: "Rhein EV Battery", verifiedSource: `${src}#p12` }],
      processSteps: [
        {
          title: { en: "Coupon Cutting Trial", zh: "试样试切验证" },
          description: { en: "Verify weld depth on customer alloy coupons.", zh: "按客户材质试样验证熔深与粗糙度。" },
          verifiedSource: `${src}#p5`,
        },
      ],
      caseStudies: [
        {
          id: "case-ev-busbar",
          title: { en: "EV Busbar Welding Cell", zh: "电池汇流排激光焊接单元" },
          industry: { en: "EV Powertrain", zh: "新能源动力电池" },
          summary: {
            en: `${fluffPrefix}Integrated 12 LP-WELD3000 galvo heads with coaxial vision.`,
            zh: "产线集成 12 套 LP-WELD3000 振镜焊接头与同轴视觉寻位。",
          },
          outcome: {
            en: "Maintained 99.6% first-pass yield with ±0.8% optical stability.",
            zh: "保持 99.6% 一次良率与 ±0.8% 功率稳定性。",
          },
          metrics: [{ label: { en: "Yield", zh: "良率" }, value: "99.6%" }],
          verifiedSource: `${src}#p11`,
        },
      ],
      testimonials: [
        {
          id: "t-laser-1",
          quote: {
            en: `${fluffPrefix}Renishaw pitch reports stayed within ±0.8% across three shifts.`,
            zh: "三班连续焊接功率波动稳定控制在 ±0.8% 以内。",
          },
          author: "Markus Lindner",
          role: { en: "Head of Process Engineering", zh: "工艺工程总监" },
          company: "Rhein EV Battery",
          verifiedSource: `${src}#p13`,
        },
      ],
      valueProposition: {
        headline: {
          en: `${fluffPrefix}Fiber Laser & Precision Optical Machining Systems`,
          zh: "高功率光纤激光切割与精密振镜焊接系统制造商",
        },
        subheadline: {
          en: "Sub-micron optical repeatability and cleanroom beam calibration for EV and aerospace.",
          zh: "微米级光学定位精度与洁净室光束标定，服务新能源与航空制造。",
        },
      },
      contact: {
        email: "optics@lumina.example.com",
        phone: "+86-755-8290-3300",
        addresses: [{ label: "R&D Base", countryCode: "CN", fullAddress: { en: "Shenzhen, China", zh: "中国深圳光明" } }],
      },
      trustSignals: {
        certifications: ["ISO 9001:2015", "FDA Laser Class 1"],
        factoryMetrics: [
          { key: "power", label: { en: "Rated Power", zh: "额定功率" }, value: "6.0", unit: "kW", verifiedSource: `${src}#p2` },
          { key: "rep", label: { en: "Repeatability", zh: "重复定位精度" }, value: "±0.005", unit: "mm", verifiedSource: `${src}#p2` },
        ],
        clientRegions: ["Germany", "Japan"],
      },
      companyProfile: {
        summary: {
          en: `${fluffPrefix}Lumina Photonics develops enclosed CNC fiber laser cutters and optical galvo welding heads.`,
          zh: "流明光电研发全防护光纤激光切割机与高速振镜焊接头。",
          ...vi,
        },
        verifiedSource: `${src}#p2`,
      },
      highlights: [
        {
          title: { en: "Class 1 Enclosure Safety", zh: "Class 1 全封闭防护", ...vi },
          description: { en: "OD7+ viewing windows with fume extraction.", zh: "OD7+ 激光视窗配合负压净化。", ...vi },
          verifiedSource: `${src}#p4`,
        },
      ],
      categories: [
        {
          slug: "laser-cutters",
          names: { en: "Laser Cutters", zh: "光纤激光切割机", ...vi },
          descriptions: { en: "Enclosed 6 kW fiber laser workstations.", zh: "6 kW 全封闭光纤激光切割平台。" },
        },
        {
          slug: "laser-welders",
          names: { en: "Galvo Laser Welders", zh: "振镜激光焊接系统" },
          descriptions: { en: "3 kW water-cooled optical scanning heads.", zh: "3 kW 水冷高速振镜焊接头。" },
        },
      ],
      products: [
        {
          verifiedSource: `${src}#p8`,
          slug: "lp-cut-6000",
          sku: "LP-CUT6000",
          categorySlug: "laser-cutters",
          names: { en: "Enclosed Fiber Laser Cutter LP-CUT6000", zh: "全封闭光纤激光切割机 LP-CUT6000" },
          summaries: {
            en: "6,000 W enclosed fiber laser cutter with 3050 × 1525 mm bed and ±0.005 mm repeatability.",
            zh: "6,000 W 全防护光纤激光切割系统，3050 × 1525 mm 幅面与 ±0.005 mm 重复定位精度。",
            ...vi,
          },
          specs: [
            { key: "laser_power", label: { en: "Rated Power", zh: "额定功率" }, value: "6,000", unit: "W", verifiedSource: `${src}#p8` },
            { key: "repeatability", label: { en: "Repeatability", zh: "重复定位精度" }, value: "±0.005", unit: "mm", verifiedSource: `${src}#p8` },
          ],
          applications: ["Aerospace Brackets", "Sheet Metal"],
          mediaAssets: [
            {
              verifiedSource: `${src}#p8`,
              path: `/media/${prod1File}`,
              alt: { en: "LP-CUT6000 laser cutting machine", zh: "LP-CUT6000 光纤激光切割机" },
              width: 1152,
              height: 864,
              isHero: true,
            },
          ],
          faqs: [
            {
              question: { en: "What is the working bed size of LP-CUT6000?", zh: "LP-CUT6000 有效幅面是多少？" },
              answer: { en: "The bed covers 3050 × 1525 mm with ±0.005 mm repeatability.", zh: "有效幅面 3050 × 1525 mm，重复精度 ±0.005 mm。" },
              verifiedSource: `${src}#p9`,
            },
          ],
        },
        {
          verifiedSource: `${src}#p10`,
          slug: "lp-weld-3000",
          sku: "LP-WELD3000",
          categorySlug: "laser-welders",
          names: { en: "Galvo Laser Welding Head LP-WELD3000", zh: "工业振镜激光焊接头 LP-WELD3000" },
          summaries: {
            en: "3,000 W water-cooled galvo welding head with 180 × 180 mm scan field.",
            zh: "3,000 W 水冷高速振镜焊接头，覆盖 180 × 180 mm 扫描幅面。",
          },
          specs: [
            { key: "laser_power", label: { en: "Optical Power", zh: "承载功率" }, value: "3,000", unit: "W", verifiedSource: `${src}#p10` },
            { key: "scan_field", label: { en: "Scan Field", zh: "扫描幅面" }, value: "180 × 180", unit: "mm", verifiedSource: `${src}#p10` },
          ],
          applications: ["EV Battery Busbars"],
          mediaAssets: [
            {
              verifiedSource: `${src}#p10`,
              path: `/media/${prod2File}`,
              alt: { en: "LP-WELD3000 galvo laser welding head", zh: "LP-WELD3000 振镜激光焊接头" },
              width: 1152,
              height: 864,
              isHero: true,
            },
          ],
          faqs: [
            {
              question: { en: "Does LP-WELD3000 mount on 6-axis robots?", zh: "LP-WELD3000 支持机器人挂载吗？" },
              answer: { en: "Yes, the 6.2 kg chassis fits standard QBH/QD robot flanges.", zh: "支持，6.2 kg 机身适配标准机器人法兰与 QBH/QD 接口。" },
              verifiedSource: `${src}#p10`,
            },
          ],
        },
      ],
    });
    return { dossier, rawMediaDir: paths.rawMediaDir };
  }

  if (kind === "knitwear") {
    const dossier = EnterpriseDossierSchema.parse({
      tenantId: slug,
      industry: "apparel",
      brandName: { en: "Verve Knitwear Studio", zh: "维沃针织工坊" },
      legalName: "Verve Knitwear Atelier Ltd.",
      foundedYear: 2016,
      locales: ["en", "zh"],
      defaultLocale: "en",
      domain: `https://${slug}.example.com`,
      heroMedia: {
        verifiedSource: `${src}#p1`,
        path: `/media/${heroFile}`,
        alt: { en: "Seamless knitwear studio textiles", zh: "针织成衣工坊面料陈列" },
        width: 1280,
        height: 720,
        isHero: true,
      },
      factoryMedia: [
        {
          verifiedSource: `${src}#p3`,
          path: `/media/${factoryFile}`,
          alt: { en: "Knitwear color-fastness inspection table", zh: "针织面料色牢度质检台" },
          width: 1280,
          height: 720,
          isHero: false,
        },
      ],
      processSteps: [
        {
          title: { en: "Pantone Lab-Dips", zh: "潘通色号小样" },
          description: { en: "Match GSM weight and Pantone shade in 7 days.", zh: "7 天匹配克重与潘通色号。" },
          verifiedSource: `${src}#p5`,
        },
      ],
      stories: [
        {
          id: "santoni-atelier",
          eyebrow: { en: "Atelier Craft", zh: "工坊织造" },
          title: { en: "Seamless Santoni Circular Knitting", zh: "圣东尼无缝一次成型工艺" },
          body: { en: "Yarn lab-dipping, circular knitting and AQL 2.5 inspection under one roof.", zh: "同一屋檐下打通定染、无缝织造与 AQL 2.5 尾检。" },
          image: {
            verifiedSource: `${src}#p9`,
            path: `/media/${prod2File}`,
            alt: { en: "Folded organic cotton interlock knitwear", zh: "有机棉双面针织细节" },
            width: 864,
            height: 1152,
            isHero: false,
          },
          verifiedSource: `${src}#p9`,
        },
      ],
      testimonials: [
        {
          id: "verve-t1",
          quote: { en: "Matched our terracotta Pantone shade on the first lab-dip in 9 days.", zh: "首次小样 9 天即精准还原暖陶红潘通色号。" },
          author: "Clara Lindholm",
          role: { en: "Creative Director", zh: "创意总监" },
          company: "Nordic Studio Form",
          verifiedSource: `${src}#p10`,
        },
      ],
      valueProposition: {
        headline: { en: "OEM & ODM Seamless Knitwear & Organic Activewear", zh: "专业 OEM/ODM 无缝运动针织成衣工坊" },
        subheadline: { en: "300 pcs low-MOQ private-label sampling with OEKO-TEX Standard 100 yarns.", zh: "300 件柔性起订打样与 OEKO-TEX Standard 100 环保认证纱线。" },
      },
      contact: {
        email: "atelier@verve.example.com",
        phone: "+86-579-8560-4200",
        addresses: [{ label: "Studio", countryCode: "CN", fullAddress: { en: "Yiwu, Zhejiang, China", zh: "中国浙江义乌" } }],
      },
      trustSignals: {
        certifications: ["OEKO-TEX Standard 100", "GRS Recycled Yarn"],
        factoryMetrics: [
          { key: "moq", label: { en: "Flexible MOQ", zh: "单款起订量" }, value: "300", unit: "pcs", verifiedSource: `${src}#p2` },
        ],
        clientRegions: ["Sweden", "UK"],
      },
      companyProfile: {
        summary: {
          en: "Verve Knitwear Studio partners with activewear brands on seamless ribbed silhouettes.",
          zh: "维沃针织工坊专注无缝罗纹运动成衣与私标代工。",
          ...vi,
        },
        verifiedSource: `${src}#p2`,
      },
      categories: [
        { slug: "seamless-tops", names: { en: "Seamless Tops", zh: "无缝运动上衣" }, descriptions: { en: "Four-way stretch studio tops.", zh: "四面高弹无缝上衣。" } },
        { slug: "organic-knits", names: { en: "Organic Knits", zh: "有机棉针织系列" }, descriptions: { en: "Combed organic interlock pullovers.", zh: "精梳有机棉双面针织款。" } },
      ],
      products: [
        {
          verifiedSource: `${src}#p6`,
          slug: "vk-sr240",
          sku: "VK-SR240",
          categorySlug: "seamless-tops",
          names: { en: "Seamless Ribbed Studio Top VK-SR240", zh: "无缝罗纹运动上衣 VK-SR240" },
          summaries: { en: "240 GSM recycled-nylon seamless ribbed activewear top.", zh: "240 GSM 再生锦纶无缝罗纹运动上衣。" },
          specs: [{ key: "gsm", label: { en: "Fabric Weight", zh: "面料克重" }, value: "240", unit: "GSM", verifiedSource: `${src}#p6` }],
          attributes: [{ key: "fabric", label: { en: "Fabric", zh: "面料" }, value: { en: "78% Recycled Nylon", zh: "78% 再生锦纶" }, verifiedSource: `${src}#p6` }],
          applications: ["Studio Yoga"],
          mediaAssets: [
            {
              verifiedSource: `${src}#p6`,
              path: `/media/${prod1File}`,
              alt: { en: "VK-SR240 terracotta seamless top", zh: "VK-SR240 暖陶红无缝运动上衣" },
              width: 864,
              height: 1152,
              isHero: true,
            },
          ],
          faqs: [
            {
              question: { en: "What is the MOQ for VK-SR240?", zh: "VK-SR240 的起订量是多少？" },
              answer: { en: "300 pcs per colorway with 7-day sample turnaround.", zh: "单色 300 件起订，7 天交付首样。" },
              verifiedSource: `${src}#p6`,
            },
          ],
        },
        {
          verifiedSource: `${src}#p7`,
          slug: "vk-ok280",
          sku: "VK-OK280",
          categorySlug: "organic-knits",
          names: { en: "Organic Cotton Pullover VK-OK280", zh: "有机棉双面针织衫 VK-OK280" },
          summaries: { en: "280 GSM combed organic cotton interlock knit pullover.", zh: "280 GSM 精梳有机棉双面针织套头衫。" },
          specs: [{ key: "gsm", label: { en: "Fabric Weight", zh: "面料克重" }, value: "280", unit: "GSM", verifiedSource: `${src}#p7` }],
          attributes: [{ key: "fabric", label: { en: "Fabric", zh: "面料" }, value: { en: "95% Organic Cotton", zh: "95% 有机棉" }, verifiedSource: `${src}#p7` }],
          applications: ["Minimalist Loungewear"],
          mediaAssets: [
            {
              verifiedSource: `${src}#p7`,
              path: `/media/${prod2File}`,
              alt: { en: "VK-OK280 organic cotton pullover", zh: "VK-OK280 有机棉针织套头衫" },
              width: 864,
              height: 1152,
              isHero: true,
            },
          ],
          faqs: [
            {
              question: { en: "Are OEKO-TEX reports included?", zh: "大货是否附带 OEKO-TEX 报告？" },
              answer: { en: "Every bulk lot ships with OEKO-TEX Standard 100 test certificates.", zh: "每批大货均随附 OEKO-TEX Standard 100 检测报告。" },
              verifiedSource: `${src}#p7`,
            },
          ],
        },
      ],
    });
    return { dossier, rawMediaDir: paths.rawMediaDir };
  }

  // valve
  const dossier = EnterpriseDossierSchema.parse({
    tenantId: slug,
    industry: "industrial",
    brandName: { en: "Atlas Flow Valve", zh: "阿特拉斯工业阀门", ...vi },
    legalName: "Atlas Flow Control Valve Co., Ltd.",
    foundedYear: 2010,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: `https://${slug}.example.com`,
    heroMedia: {
      verifiedSource: `${src}#p1`,
      path: `/media/${heroFile}`,
      alt: { en: "Flanged control valves on hydro-test bench", zh: "法兰调节阀水压试验台检验" },
      width: 1280,
      height: 720,
      isHero: true,
    },
    factoryMedia: [
      {
        verifiedSource: `${src}#p3`,
        path: `/media/${factoryFile}`,
        alt: { en: "High-pressure pipeline valve manifold", zh: "高压油气管线固定球阀汇管" },
        width: 1280,
        height: 720,
        isHero: false,
      },
    ],
    partnerBrands: [{ name: "Caspian Energy", verifiedSource: `${src}#p15` }],
    processSteps: [
      {
        title: { en: "API 598 Hydrostatic Testing", zh: "API 598 水压密封试验" },
        description: { en: "100% shell and seat testing before shipment.", zh: "出厂前 100% 壳体与密封水压复验。" },
        verifiedSource: `${src}#p7`,
      },
    ],
    caseStudies: [
      {
        id: "caspian-lng",
        title: { en: "Caspian LNG Manifold Isolation", zh: "里海 LNG 接收站高压管汇项目" },
        industry: { en: "Oil & Gas", zh: "油气长输" },
        summary: { en: "Supplied 48 forged Class 900 AF-TB300 trunnion ball valves.", zh: "交付 48 台 900 磅锻钢 AF-TB300 固定球阀。" },
        outcome: { en: "Zero bubble leakage across 420 bar API 598 hydrostatic acceptance.", zh: "420 bar API 598 水压验收零气泡泄漏。" },
        metrics: [{ label: { en: "Test Pressure", zh: "试压" }, value: "420 bar" }],
        verifiedSource: `${src}#p14`,
      },
    ],
    resources: [
      {
        id: "atlas-catalog",
        title: { en: "2026 Industrial Valve Master Catalog", zh: "2026 工业阀门全系选型手册" },
        category: "catalog",
        format: "PDF",
        sizeLabel: "6.4 MB",
        href: "/contact",
        description: { en: "ASME B16.34 ratings and Cv sizing tables.", zh: "ASME B16.34 温压表与 Cv 选型参数。" },
        verifiedSource: `${src}#p16`,
      },
    ],
    stories: [
      {
        id: "valve-machining",
        title: { en: "5-Axis Hardfacing & Hydrostatic Testing", zh: "五轴精加工与高压试压体系" },
        body: { en: "Every casting is PMI-verified and pressure-tested to API 598.", zh: "每批阀体均执行光谱 PMI 与 API 598 压力测试。" },
        verifiedSource: `${src}#p6`,
      },
    ],
    valueProposition: {
      headline: { en: "Precision Control & Severe Service Industrial Valves", zh: "高精度工业调节阀与严苛工况切断球阀制造商" },
      subheadline: { en: "API 6D & ASME B16.34 engineered valves with 100% API 598 testing and EN 10204 3.1 MTC.", zh: "遵循 API 6D 与 ASME B16.34，全系 100% API 598 水压试验与 EN 10204 3.1 材质追溯。" },
    },
    contact: {
      email: "sales@atlas-valve.example.com",
      phone: "+86-29-8888-6100",
      addresses: [{ label: "Plant", countryCode: "CN", fullAddress: { en: "Xi'an, China", zh: "中国陕西西安" } }],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "API 6D", "CE PED"],
      factoryMetrics: [
        { key: "pressure", label: { en: "Max Hydro Test", zh: "最高水压测试" }, value: "420", unit: "bar", verifiedSource: `${src}#p2` },
        { key: "output", label: { en: "Annual Output", zh: "年产能" }, value: "24,000", unit: "sets", verifiedSource: `${src}#p2` },
      ],
      clientRegions: ["Europe", "Middle East"],
    },
    companyProfile: {
      summary: {
        en: "Atlas Flow Valve manufactures cage-guided control valves and forged trunnion ball valves since 2010.",
        zh: "阿特拉斯工业阀门专注笼式调节阀与锻钢固定球阀研发制造。",
        ...vi,
      },
      verifiedSource: `${src}#p2`,
    },
    highlights: [
      {
        title: { en: "100% API 598 Testing", zh: "100% API 598 压力试验", ...vi },
        description: { en: "Serialized shell and seat test charts for every valve.", zh: "每台阀门附带编号水压与密封测试曲线。", ...vi },
        verifiedSource: `${src}#p4`,
      },
    ],
    categories: [
      { slug: "control-valves", names: { en: "Control Valves", zh: "工业调节阀" }, descriptions: { en: "Cage-guided globe control valves.", zh: "笼式导向调节阀系列。" } },
      { slug: "ball-valves", names: { en: "Trunnion Ball Valves", zh: "固定式球阀" }, descriptions: { en: "API 6D fire-safe forged ball valves.", zh: "API 6D 锻钢固定球阀。" } },
    ],
    products: [
      {
        verifiedSource: `${src}#p10`,
        slug: "af-cv100",
        sku: "AF-CV100",
        categorySlug: "control-valves",
        names: { en: "Cage-Guided Control Valve AF-CV100", zh: "笼式导向调节阀 AF-CV100" },
        summaries: { en: "Balanced cage-guided globe control valve rated Class 150-900.", zh: "平衡式笼式导向调节阀，压力等级 Class 150-900。" },
        specs: [{ key: "size", label: { en: "Nominal Size", zh: "公称通径" }, value: "DN50 - DN300", unit: "mm", verifiedSource: `${src}#p10` }],
        applications: ["Chemical Process Control"],
        mediaAssets: [
          {
            verifiedSource: `${src}#p10`,
            path: `/media/${prod1File}`,
            alt: { en: "AF-CV100 cage-guided control valve", zh: "AF-CV100 笼式调节阀" },
            width: 1152,
            height: 864,
            isHero: true,
          },
        ],
        faqs: [
          {
            question: { en: "What seat leakage class does AF-CV100 meet?", zh: "AF-CV100 满足什么泄漏等级？" },
            answer: { en: "Meets ANSI FCI 70-2 Class IV standard and Class V optional.", zh: "标配 ANSI FCI 70-2 IV 级，可选 V 级密封。" },
            verifiedSource: `${src}#p10`,
          },
        ],
      },
      {
        verifiedSource: `${src}#p12`,
        slug: "af-tb300",
        sku: "AF-TB300",
        categorySlug: "ball-valves",
        names: { en: "Forged Trunnion Ball Valve AF-TB300", zh: "锻钢固定球阀 AF-TB300" },
        summaries: { en: "API 6D bolted-body forged trunnion ball valve with DBB seats.", zh: "API 6D 锻钢固定球阀，双阻断排放密封结构。" },
        specs: [{ key: "size", label: { en: "Nominal Size", zh: "公称通径" }, value: "DN50 - DN600", unit: "mm", verifiedSource: `${src}#p12` }],
        applications: ["Natural Gas Pipelines"],
        mediaAssets: [
          {
            verifiedSource: `${src}#p12`,
            path: `/media/${prod2File}`,
            alt: { en: "AF-TB300 forged trunnion ball valve", zh: "AF-TB300 锻钢固定球阀" },
            width: 1152,
            height: 864,
            isHero: true,
          },
        ],
        faqs: [
          {
            question: { en: "Does AF-TB300 include sealant injection ports?", zh: "AF-TB300 是否配紧急注脂口？" },
            answer: { en: "Yes, DN150 and above include dual stem and seat sealant fittings.", zh: "是的，DN150 及以上标配双路紧急注脂口。" },
            verifiedSource: `${src}#p12`,
          },
        ],
      },
    ],
  });
  return { dossier, rawMediaDir: paths.rawMediaDir };
}

/** 递归统计任意 JSON 对象中残留的 `.vi` 键数量。 */
function countKeyOccurrences(node: unknown, targetKey: string): number {
  if (!node || typeof node !== "object") return 0;
  if (Array.isArray(node)) return node.reduce((sum, item) => sum + countKeyOccurrences(item, targetKey), 0);
  let count = 0;
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === targetKey) count += 1;
    count += countKeyOccurrences(v, targetKey);
  }
  return count;
}

/** 为隔离候选写入匹配的模拟浏览器实测报告，验证 verifyCandidate 遥测同步。 */
function writeValidBrowserProof(slug: string, run: SiteBuildRun) {
  const { candidate } = buildFiles(root, slug, run.run_id);
  const content = readFileSync(candidate.siteCompiledJsonFile);
  const site = JSON.parse(content.toString()) as { pages: Array<{ pageType: string }>; locales: string[] };
  const proof = {
    run_id: run.run_id,
    tenantId: slug,
    siteHash: createHash("sha256").update(content).digest("hex"),
    passed: true,
    ssr: {
      expected: site.pages.length,
      checked: site.pages.length,
      products: site.pages.filter((p) => p.pageType === "product-detail").length,
      anchors: site.pages.length * 3,
      forms: site.pages.length,
      images: 4,
      anonymous_checks: 2,
      passed: true,
      errors: [],
    },
    runs: site.locales.flatMap((locale) =>
      [[375, 812], [1440, 900]].map(([width, height]) => ({
        width,
        height,
        locale,
        passed: true,
        inquiry: { prefilled: true, submitted: true },
        pages: ["home", "category", "detail", "contact"].map((kind) => ({
          kind,
          headerHeight: 68,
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
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-pipeline-v2-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("AGENT_PROVIDER", "");
  vi.stubEnv("MASTRA_API_URL", "");
  vi.stubEnv("MASTRA_VISION", "");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "PipelineV2#2026");
  agentMock.getAgentStatus.mockReturnValue({ configured: false, provider: "none", engine: "none" });
  agentMock.agentSupportsImages.mockReturnValue(false);
  agentMock.runAgentTask.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("6-Agent Single-Owner Parallel DAG Pipeline (v2)", () => {
  it("1. 媒体感知真并行 DAG 执行：Stage 1.5 (AGT-03) 先产出 MediaProfile，Stage 2 (AGT-02 ∥ AGT-04) 真并行重叠并支持检查点续跑", async () => {
    const slug = "parallel-dag-site";
    const { dossier } = makeRichDossier(slug, "valve");
    const arch = await architectWebDesign({ dossier, variation_index: 0 });
    const baseBlueprint = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });

    const DELAY_MS = 140;
    const windows: Record<string, { start: number; end: number }> = {};
    const observedMediaProfiles: Array<string | undefined> = [];

    const stageWallStart = performance.now();
    const { run } = await runSiteBuild({
      workspaceRoot: root,
      slug,
      mode: "create",
      source: "admin",
      dossier,
      designArchitecture: arch,
      curateMedia: async () => {
        const start = performance.now();
        await sleep(DELAY_MS);
        windows.media = { start, end: performance.now() };
      },
      copywriter: async (draft, mediaProfile) => {
        const start = performance.now();
        observedMediaProfiles.push(mediaProfile?.productOrientation);
        await sleep(DELAY_MS);
        const res = await runBrandCopywriter(draft, { aiMode: "off", mediaProfile });
        windows.copy = { start, end: performance.now() };
        return res;
      },
      collectReference: async (ctx) => {
        const start = performance.now();
        observedMediaProfiles.push(ctx?.mediaProfile?.productOrientation);
        await sleep(DELAY_MS);
        windows.architect = { start, end: performance.now() };
        return {
          blueprint: structuredClone(baseBlueprint),
          architecture: arch,
          summary: arch.concept_name,
        };
      },
    });

    // Stage 1.5 (AGT-03) 必须在 Stage 2 并行创作开始前完成，并向两条分支透传真实 MediaProfile
    const stage2MinStart = Math.min(windows.copy.start, windows.architect.start);
    expect(windows.media.end).toBeLessThanOrEqual(stage2MinStart + 2);
    expect(observedMediaProfiles).toEqual(["landscape", "landscape"]);

    // Stage 2 两条分支（AGT-02 ∥ AGT-04）的真实时间窗口必须重叠，且并行耗时显著小于 2 * DELAY_MS
    const stage2MaxStart = Math.max(windows.copy.start, windows.architect.start);
    const stage2MinEnd = Math.min(windows.copy.end, windows.architect.end);
    const stage2WallMs = Math.max(windows.copy.end, windows.architect.end) - stage2MinStart;
    expect(stage2MaxStart).toBeLessThan(stage2MinEnd);
    expect(stage2WallMs).toBeLessThan(DELAY_MS * 1.85);
    expect(performance.now() - stageWallStart).toBeGreaterThanOrEqual(DELAY_MS * 2 - 20);

    // 遥测正确记录 Stage 1.5（串行）与 Stage 2 / Stage 4（parallel_group）
    expect(run.parallel_groups).toEqual(expect.arrayContaining([STAGE_2_PARALLEL_GROUP, STAGE_4_PARALLEL_GROUP]));
    expect(run.steps.find((s) => s.role === "media-art-director-agent" && s.round === 0)?.parallel_group).toBeUndefined();
    for (const role of ["brand-copywriter-agent", "site-architect-agent"] as const) {
      const step = run.steps.find((s) => s.role === role && s.round === 0);
      expect(step?.parallel_group).toBe(STAGE_2_PARALLEL_GROUP);
    }
    expect(run.steps.find((s) => s.role === "critic-qa-agent" && s.round === 0)?.parallel_group).toBe(
      STAGE_4_PARALLEL_GROUP
    );

    // 验证检查点续跑（--from site-architect-agent 复用 AGT-01/03/02，重跑 AGT-04/05/06）
    const resumed = await runSiteBuild({
      workspaceRoot: root,
      slug,
      mode: "create",
      source: "admin",
      dossier: structuredClone(dossier),
      designArchitecture: arch,
      control: { actor: "admin", parent: run.run_id, from: "site-architect-agent" },
      collectReference: async () => ({
        blueprint: structuredClone(baseBlueprint),
        architecture: arch,
        summary: arch.concept_name,
      }),
    });
    const resumedR0 = resumed.run.steps.filter((s) => s.round === 0);
    expect(resumedR0.slice(0, 3).every((s) => s.reused === true)).toBe(true);
    expect(resumedR0.slice(3).every((s) => !s.reused)).toBe(true);
  });

  it("2. 零偷懒/零短路空转：默认新建 6/6 Agent 全量有效执行且 0 相同 digest 空转步骤", async () => {
    const slug = "zero-slacking-valve";
    const { dossier } = makeRichDossier(slug, "valve");
    const arch = await architectWebDesign({ dossier, variation_index: 0 });
    const baseBlueprint = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });

    const { run } = await runSiteBuild({
      workspaceRoot: root,
      slug,
      mode: "create",
      source: "admin",
      dossier,
      designArchitecture: arch,
      collectReference: async () => ({ blueprint: baseBlueprint, architecture: arch, summary: arch.concept_name }),
    });

    const r0 = run.steps.filter((s) => s.round === 0);
    expect(r0.map((s) => s.role)).toEqual(BUILD_ROLES.map((r) => r.role));
    expect(r0).toHaveLength(6);
    expect(run.active_agent_count).toBe(6);
    expect(run.skipped_agent_count).toBe(0);
    expect(r0.every((s) => s.status === "passed" && s.execution_mode_used !== "skipped")).toBe(true);
    // 6 个步骤 digest 必须互不相同，证明 0 个 identical-digest pass-through 空转步骤
    expect(new Set(r0.map((s) => s.digest)).size).toBe(6);
  });

  it("3a. P0-1 & P0-2 & P0-3 & P0-4：replan 保真、heroVariant 不被遮蔽、site-architecture 零误杀、reference_url 零污染", async () => {
    // (1) P0-1: replan 保留设计师架构（headerLayout / heroVariant / customBlocks / innerPageLayouts）
    const slug = "p0-valve-preserve";
    const { dossier } = makeRichDossier(slug, "valve");
    const arch = await architectWebDesign({ dossier, variation_index: 0 });
    const baseBp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const built = await runSiteBuild({
      workspaceRoot: root,
      slug,
      mode: "create",
      source: "admin",
      dossier,
      designArchitecture: arch,
      collectReference: async () => ({ blueprint: structuredClone(baseBp), architecture: arch, summary: arch.concept_name }),
    });
    expect(built.site.designTokens.headerLayout).toBe("utility-industrial");
    expect(built.site.designTokens.heroVariant).toBe("industrial-spec");
    expect(built.site.designTokens.accentColor).toBe("#C13922");

    // 确认 P0-3：隐藏 home:CategoryMatrixBlock 但首屏含 collectionLinks 时 site-architecture 100% PASS（0 误杀）
    const skills = inspectStorefrontSkills(dossier, built.site);
    expect(skills.find((s) => s.skill === "site-architecture")).toMatchObject({ failed: 0 });
    expect(skills.find((s) => s.skill === "site-architecture")!.checked).toBe(4);

    // 确认若显式渲染空的 CategoryMatrixBlock 仍会被 site-architecture 检出失败（未弱化门禁）
    const brokenSite = structuredClone(built.site);
    const homeEn = brokenSite.pages.find((p) => p.route === "/en")!;
    homeEn.blocks.push({
      blockId: "broken-cat-matrix",
      blockType: "CategoryMatrixBlock",
      props: { heading: "Broken", categories: [] },
      sourceFactRefs: ["categories"],
    });
    expect(inspectStorefrontSkills(dossier, brokenSite).find((s) => s.skill === "site-architecture")!.failed).toBeGreaterThan(0);

    // 执行 replan（按画像重建）：必须保真保留设计师架构、无僵尸 hiddenBlocks 破坏
    const replanned = await rebuildSiteFromProfile(slug, "admin");
    const replanCand = buildFiles(root, slug, replanned.run_id).candidate;
    const replanDesign = JSON.parse(readFileSync(join(replanCand.dossierDir, "design.json"), "utf8"));
    const replanStructure = JSON.parse(readFileSync(join(replanCand.dossierDir, "structure.json"), "utf8"));
    expect(replanDesign.designTokens.headerLayout).toBe("utility-industrial");
    expect(replanDesign.designTokens.heroVariant).toBe("industrial-spec");
    expect(replanDesign.designTokens.footerLayout).toBe("enterprise-4col");
    expect(replanStructure.customBlocks?.length).toBeGreaterThanOrEqual(1);
    expect(replanStructure.innerPageLayouts?.quality?.sections?.[1]).toBe("BrandLogoWallBlock");

    // (2) P0-2: applyWebDesignArchitecture 不写冗余 HeroMetricsBlock.variant；修改 heroVariant 不被遮蔽
    const bpShadow = structuredClone(baseBp);
    applyWebDesignArchitecture(bpShadow, arch, dossier);
    expect(bpShadow.blockVariants?.HeroMetricsBlock?.variant).toBeUndefined();
    expect(bpShadow.blockVariants?.["home:HeroMetricsBlock"]?.variant).toBeUndefined();

    // 模拟历史蓝图遗留冗余 HeroMetricsBlock.variant，经设计台改首屏后必须彻底生效
    const adminSession = authenticateAccount("admin", "PipelineV2#2026").profile;
    const studioRes = await saveDesignStudioDraft(
      slug,
      {
        design_tokens: { heroVariant: "centered" },
        block_variants: { HeroMetricsBlock: { variant: "industrial-spec" } },
      },
      adminSession
    );
    expect(studioRes.state.design_tokens.heroVariant).toBe("centered");
    expect(studioRes.state.block_variants.HeroMetricsBlock?.variant).toBeUndefined();
    const studioCandSite = JSON.parse(
      readFileSync(buildFiles(root, slug, studioRes.candidate_run_id).candidate.siteCompiledJsonFile, "utf8")
    );
    const studioHomeEn = studioCandSite.pages.find((p: { route: string }) => p.route === "/en");
    const themeAfterEdit = resolveStorefrontTheme(studioCandSite.designTokens, studioHomeEn.blocks);
    expect(themeAfterEdit.dataAttributes["data-hero"]).toBe("centered");

    // 单独验证 syncHeroVariantOverride 清理工具
    const legacyBp = structuredClone(baseBp);
    legacyBp.blockVariants = { HeroMetricsBlock: { variant: "bento-showcase" }, "home:HeroMetricsBlock": { variant: "bento-showcase" } };
    syncHeroVariantOverride(legacyBp);
    expect(legacyBp.blockVariants).toBeUndefined();

    // (3) P0-4: reference_url（含 record）+ designArchitecture 不污染 activeArchitecture
    const refSlug = "p0-ref-isolation";
    const { dossier: refDossier } = makeRichDossier(refSlug, "valve");
    const refBp = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
      referenceSiteUrl: "https://reference.example.com/",
    });
    refBp.designTokens.primaryColor = "#123456";
    refBp.designTokens.accentColor = "#234567";
    refBp.designTokens.heroVariant = "split";
    const refBuild = await runSiteBuild({
      workspaceRoot: root,
      slug: refSlug,
      mode: "create",
      source: "admin",
      dossier: refDossier,
      designArchitecture: arch, // 传入了设计师架构，但 reference.record 生效时严禁污染
      collectReference: async () => ({
        blueprint: refBp,
        record: {
          url: "https://reference.example.com/",
          mode: "http",
          collected_at: new Date().toISOString(),
          digest: "abc123",
        },
        summary: "参考站采集",
      }),
    });
    expect(refBuild.site.designTokens.primaryColor).toBe("#123456");
    expect(refBuild.site.designTokens.heroVariant).not.toBe("industrial-spec");
    expect(existsSync(join(resolveTenantWorkspacePaths(root, refSlug).artifactsDir, WEB_DESIGNER_ARTIFACT_FILE))).toBe(false);
  });

  it("3b. P1-1/P1-3/P1-5/P2-1：页面级 blockVariants 零泄露、内页叙事保真、零脏 .vi 键、#C13922 原样保留、激光询盘文案与渲染变体", async () => {
    const gen = new SiteGeneratorEngine();

    // (1) Atlas Valve（瑞士工程专论）：检查 page-scoped blockVariants 不泄露、内页叙事与 quality 顺序、#C13922 保留
    const valveSlug = "p1-valve-check";
    const { dossier: valveDossier } = makeRichDossier(valveSlug, "valve", { withDirtyVi: true });
    const valveArch = await architectWebDesign({ dossier: valveDossier, variation_index: 0 });
    const valveBp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const valveBuilt = await runSiteBuild({
      workspaceRoot: root,
      slug: valveSlug,
      mode: "create",
      source: "admin",
      dossier: valveDossier,
      designArchitecture: valveArch,
      collectReference: async () => ({ blueprint: valveBp, architecture: valveArch, summary: valveArch.concept_name }),
    });

    // 零脏 .vi 键（初始故意注入了 7+ 处 .vi 键，落盘 dossier.json 必须为 0）
    const savedValveDossier = JSON.parse(readFileSync(resolveTenantWorkspacePaths(root, valveSlug).dossierFile, "utf8"));
    expect(countKeyOccurrences(savedValveDossier, "vi")).toBe(0);

    // home:RfqInquiryFormBlock 的 tone:"tinted" 仅生效于首页，不泄露至产品详情页；详情页零连续 tinted 区块
    const valveHomeEn = valveBuilt.site.pages.find((p) => p.route === "/en")!;
    const valveHomeRfq = valveHomeEn.blocks.find((b) => b.blockType === "RfqInquiryFormBlock");
    expect(valveHomeRfq?.presentation?.tone).toBe("tinted");
    const valveProdEn = valveBuilt.site.pages.find((p) => p.pageType === "product-detail" && p.locale === "en")!;
    expect(valveProdEn.blocks[0]?.presentation?.variant).not.toBe("industrial-spec");
    for (let i = 1; i < valveProdEn.blocks.length; i += 1) {
      const prevTone = valveProdEn.blocks[i - 1].presentation?.tone ?? "default";
      const curTone = valveProdEn.blocks[i].presentation?.tone ?? "default";
      expect(prevTone === "tinted" && curTone === "tinted").toBe(false);
    }

    // /en/quality 保持 Hero -> BrandLogoWallBlock 在顶层前二位（不被 layout.ts 乱序）
    const qualityEn = valveBuilt.site.pages.find((p) => p.route === "/en/quality")!;
    expect(qualityEn.blocks[0].blockType).toBe("HeroMetricsBlock");
    expect(qualityEn.blocks[1].blockType).toBe("BrandLogoWallBlock");

    // P1-3：#C13922（5.4:1）不再被 resolveStorefrontTheme 静默压暗
    const valveTheme = resolveStorefrontTheme(valveBuilt.site.designTokens, valveHomeEn.blocks);
    expect(valveTheme.style["--sf-accent"]).toBe("#C13922");

    // (2) Verve Knitwear（静奢画册）：内页 /en/about 保留 Hero -> MediaStory -> FactoryProof 叙事顺序，零 preset 撞车，heroCarousel:false 无冗余 slides
    const knitSlug = "p1-knit-check";
    const { dossier: knitDossier } = makeRichDossier(knitSlug, "knitwear", { withDirtyVi: true });
    const knitArch = await architectWebDesign({ dossier: knitDossier, variation_index: 0 });
    const knitBp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const knitBuilt = await runSiteBuild({
      workspaceRoot: root,
      slug: knitSlug,
      mode: "create",
      source: "admin",
      dossier: knitDossier,
      designArchitecture: knitArch,
      collectReference: async () => ({ blueprint: knitBp, architecture: knitArch, summary: knitArch.concept_name }),
    });
    expect(knitBuilt.quality.applied_preset).toBe("kinfolk-textile-atelier");
    expect(knitBuilt.quality.applied_preset).not.toBe("athletic-craft");
    const savedKnitDossier = JSON.parse(readFileSync(resolveTenantWorkspacePaths(root, knitSlug).dossierFile, "utf8"));
    expect(countKeyOccurrences(savedKnitDossier, "vi")).toBe(0);
    // 竖幅服饰图 focalPoint 自动上移至 50% 22% 防裁头
    expect(savedKnitDossier.products[0].mediaAssets[0].focalPoint).toBe("50% 22%");
    const knitHomeEn = knitBuilt.site.pages.find((p) => p.route === "/en")!;
    expect(knitHomeEn.blocks[0].props.slides).toBeUndefined();
    const knitAboutEn = knitBuilt.site.pages.find((p) => p.route === "/en/about")!;
    const aboutOrder = knitAboutEn.blocks.map((b) => b.blockType);
    expect(aboutOrder[0]).toBe("HeroMetricsBlock");
    expect(aboutOrder.indexOf("MediaStoryBlock")).toBeGreaterThan(0);
    expect(aboutOrder.indexOf("MediaStoryBlock")).toBeLessThan(aboutOrder.indexOf("FactoryProofGalleryBlock"));

    // (3) Lumina Photonics（激光光电）：激光细分行业 RFQ 标题准确、跨槽位撞图自动消解、Dim 1 = 20/20、real_photos 三方一致、heroCarousel:false 无冗余 slides
    const laserSlug = "p1-laser-collision";
    const { dossier: laserDossier, rawMediaDir: laserRawDir } = makeRichDossier(laserSlug, "laser", {
      withPhotoCollision: true,
      withDirtyVi: true,
    });
    // 构建前确认 mediaGaps 确实检出 photo-slot-collision (auto_fix: true)
    const preGaps = mediaGaps(laserDossier, resolveTenantWorkspacePaths(root, laserSlug));
    expect(preGaps).toContainEqual(expect.objectContaining({ code: "photo-slot-collision", auto_fix: true }));

    const laserArch = await architectWebDesign({ dossier: laserDossier, variation_index: 0 });
    const laserBp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const laserBuilt = await runSiteBuild({
      workspaceRoot: root,
      slug: laserSlug,
      mode: "create",
      source: "admin",
      dossier: laserDossier,
      designArchitecture: laserArch,
      collectReference: async () => ({ blueprint: laserBp, architecture: laserArch, summary: laserArch.concept_name }),
    });
    const laserHomeEn = laserBuilt.site.pages.find((p) => p.route === "/en")!;
    const laserHomeZh = laserBuilt.site.pages.find((p) => p.route === "/zh")!;
    expect(laserHomeEn.blocks[0].props.slides).toBeUndefined();
    expect(laserHomeEn.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props.heading).toBe(
      "Request a Laser Processing Evaluation & Quote"
    );
    expect(laserHomeZh.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props.heading).toBe(
      "预约激光打样评估与方案报价"
    );
    // 撞图已由 AGT-03 消解，Dim 1 满分 20/20，且 AGT-03 / AGT-05 / AGT-06 real_photos 口径完全一致
    expect(laserBuilt.run.dimension_scores?.["1. 主图、产品与生产资料覆盖"]).toBe(20);
    const agt3Photos = laserBuilt.run.steps.find((s) => s.role === "media-art-director-agent")?.outputs.unique_real_photos;
    const agt5Photos = laserBuilt.run.steps.find((s) => s.role === "ui-forge-agent")?.outputs.real_photos;
    const agt6Photos = laserBuilt.quality.real_photos_count;
    expect(agt3Photos).toBe(agt5Photos);
    expect(agt5Photos).toBe(agt6Photos);
    expect(agt6Photos).toBe(countUniqueRealPhotos(laserDossier));
    expect(reconcileCrossSlotMedia(laserDossier, laserRawDir).remainingCollisions).toEqual([]);

    // (4) P2-1 & P1-5：SplitLayoutBlock variant->ratio、BentoGridBlock CSS 差异化规则、Editorial.tsx 透传 data-* 属性
    const splitBlock: CompiledBlock = {
      blockId: "test-split",
      blockType: "SplitLayoutBlock",
      props: { ratio: "50-50" },
      presentation: { variant: "60-40", tone: "tinted" },
      sourceFactRefs: [],
      slots: {
        left: [{ blockId: "l1", blockType: "BuyerFaqAccordionBlock", props: { heading: "L", items: [{ id: "1", question: "Q?", answer: "A." }] }, sourceFactRefs: [] }],
        right: [{ blockId: "r1", blockType: "BuyerFaqAccordionBlock", props: { heading: "R", items: [{ id: "2", question: "Q2?", answer: "A2." }] }, sourceFactRefs: [] }],
      },
    };
    const bentoBlock: CompiledBlock = {
      blockId: "test-bento",
      blockType: "BentoGridBlock",
      props: { heading: "Bento", items: [{ id: "b1", title: "Item 1", description: "Desc", span: "wide" }] },
      presentation: { variant: "metrics-first" },
      sourceFactRefs: [],
    };
    const renderedHtml = renderToStaticMarkup(createElement(BlockRenderer, { blocks: [splitBlock, bentoBlock] }));
    expect(renderedHtml).toContain('data-ratio="60-40"');
    expect(renderedHtml).toContain('data-variant="metrics-first"');
    const sharedCss = readFileSync(resolve(__dirname, "../packages/storefront-ui/src/storefront.css"), "utf8");
    expect(sharedCss).toContain('.sf-bento-grid-section[data-variant="asymmetric"]');
    expect(sharedCss).toContain('.sf-bento-grid-section[data-variant="metrics-first"]');

    // Editorial.tsx 透传 data-variant / data-tone / data-columns / data-media-ratio
    const edSections = editorialSections({
      blocks: [
        {
          blockId: "ed-hero",
          blockType: "HeroMetricsBlock",
          presentation: { variant: "editorial-fullbleed", tone: "tinted", columns: "3", mediaRatio: "3:4" },
          props: {
            headline: "Atelier",
            subheadline: "Knitwear",
            primaryCtaLabel: "Quote",
            primaryCtaHref: "/en/contact",
            heroImage: { src: "/media/h.jpg", alt: "Hero", width: 1200, height: 800, focalPoint: "50% 22%" },
            metrics: [],
          },
        },
      ],
      pages: [],
      brand: "Verve",
      locale: "en",
      pageType: "home",
    });
    const edHtml = renderToStaticMarkup(createElement("div", null, edSections["ed-hero"]));
    expect(edHtml).toContain('data-variant="editorial-fullbleed"');
    expect(edHtml).toContain('data-tone="tinted"');
    expect(edHtml).toContain('data-columns="3"');
    expect(edHtml).toContain('data-media-ratio="3:4"');
    expect(edHtml).toContain("object-position:50% 22%");

    // 额外校验 compileSiteManifest 自身在 heroCarousel:false 时也不输出 slides
    const rawSiteNoCarousel = gen.compileSiteManifest(knitDossier, {
      ...knitBp,
      designTokens: { ...knitBp.designTokens, heroCarousel: false },
    });
    expect(rawSiteNoCarousel.pages.find((p) => p.route === "/en")?.blocks[0].props.slides).toBeUndefined();
  });

  it("3c. P1-2：content-ai-fluff 具备 auto_fix:true 可触发自动清理，且 architectFixer 同步移出 hiddenBlocks 杜绝返工死锁", async () => {
    const fluffSlug = "p1-fluff-rework";
    const { dossier } = makeRichDossier(fluffSlug, "laser", { withAiFluff: true });
    const bp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const gen = new SiteGeneratorEngine();
    const rawSite = gen.compileSiteManifest(dossier, bp);

    // 确认 auditContentQuality 检出 content-ai-fluff 且 auto_fix === true
    const contentFindings = auditContentQuality(dossier, rawSite);
    const fluffFinding = contentFindings.find((f) => f.code === "content-ai-fluff");
    expect(fluffFinding).toBeDefined();
    expect(fluffFinding?.auto_fix).toBe(true);

    // 经过 6-Agent 流水线后，AGT-02 与返工链路彻底清除全档案 AI 腔（含 caseStudies / testimonials）
    const built = await runSiteBuild({
      workspaceRoot: root,
      slug: fluffSlug,
      mode: "create",
      source: "admin",
      dossier,
      collectReference: async () => ({ blueprint: bp, summary: "测试蓝图" }),
    });
    expect(findAiFluffMatches(built.site.pages.find((p) => p.route === "/en")!.blocks[0].props.headline as string)).toEqual([]);
    expect(findAiFluffMatches(dossier.caseStudies?.[0].summary.en ?? "")).toEqual([]);
    expect(findAiFluffMatches(dossier.testimonials?.[0].quote.en ?? "")).toEqual([]);

    // 验证 architectFixer 在返工恢复行业必备区块（apparel -> ProductShowcaseGridBlock）时同步移出 hiddenBlocks 解除死锁
    const deadlockSlug = "p1-hidden-deadlock";
    const { dossier: knitDossier } = makeRichDossier(deadlockSlug, "knitwear");
    const lockedBp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    lockedBp.hiddenBlocks = ["home:ProductShowcaseGridBlock"];
    const homeLayout = lockedBp.pageLayouts.find((l) => l.pageType === "home")!;
    homeLayout.sections = ["HeroMetricsBlock", "FactoryProofGalleryBlock", "RfqInquiryFormBlock"];

    const deadlockBuild = await runSiteBuild({
      workspaceRoot: root,
      slug: deadlockSlug,
      mode: "create",
      source: "admin",
      dossier: knitDossier,
      reworkEnabled: true,
      collectReference: async () => ({ blueprint: lockedBp, summary: "隐藏必备区块测试蓝图" }),
      // 模拟规划阶段保留 hiddenBlocks 与后置顺序，迫使 critic-qa 发出 home-featured 返工单给 site-architect-agent
      planner: async () => ({
        plan: {
          brief: {
            industry: "apparel",
            locales: ["en", "zh"],
            categories: 2,
            products: 2,
            scale: "few",
            facts: ["specs"],
            photos: ["hero"],
            proofs: ["certifications"],
            highlights: 0,
            faqs: 2,
            processSteps: 1,
          },
          planning: "reused",
          layoutEditable: false,
          applied: [],
          reviewStatus: "skipped",
        },
        summary: "保留受测结构",
      }),
    });
    const dispatched = deadlockBuild.run.rework.flatMap((r) => r.dispatched);
    expect(dispatched).toContainEqual(
      expect.objectContaining({
        role: "site-architect-agent",
        actions: expect.arrayContaining(["unhide:ProductShowcaseGridBlock"]),
      })
    );
    const savedStructure = JSON.parse(
      readFileSync(join(resolveTenantWorkspacePaths(root, deadlockSlug).dossierDir, "structure.json"), "utf8")
    );
    expect(savedStructure.hiddenBlocks ?? []).not.toContain("home:ProductShowcaseGridBlock");
    expect(deadlockBuild.site.pages.find((p) => p.route === "/en")?.blocks.some((b) => b.blockType === "ProductShowcaseGridBlock")).toBe(true);
  });

  it("4a. 诚实遥测（离线确定性模式）：total_llm_calls=0、ai_refined=false，且 verifyCandidate 同步三份产物 100% 一致", async () => {
    const slug = "honest-offline-site";
    const { dossier } = makeRichDossier(slug, "valve");
    const paths = resolveTenantWorkspacePaths(root, slug);
    const docBuf = Buffer.from(
      "Atlas Flow Valve AF-CV100 DN50 - DN300 AF-TB300 DN50 - DN600 API 6D API 598 420 bar 24,000 sets"
    );
    mkdirSync(join(paths.rawDir, "materials"), { recursive: true });
    writeFileSync(join(paths.rawDir, "materials", "valve-spec-2026.pdf"), docBuf);
    writeJson(join(paths.dossierDir, "catalog-review.json"), {
      documents: { "valve-spec-2026.pdf": createHash("sha256").update(docBuf).digest("hex") },
      contact: dossier.contact,
      partnerBrands: dossier.partnerBrands ?? [],
      products: dossier.products.map((p) => ({
        ...p,
        source: p.verifiedSource ?? "valve-spec-2026.pdf#p10",
        category: p.categorySlug,
        review: "",
        images: p.mediaAssets.map((m) => ({
          path: m.path,
          source: m.verifiedSource ?? "valve-spec-2026.pdf#p10",
          sha256: createHash("sha256")
            .update(readFileSync(join(paths.rawMediaDir, m.path.slice("/media/".length))))
            .digest("hex"),
        })),
      })),
    });
    const arch = await architectWebDesign({ dossier, variation_index: 0 });
    const baseBp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });

    const { run } = await runSiteBuild({
      workspaceRoot: root,
      slug,
      mode: "create",
      source: "admin",
      dossier,
      designArchitecture: arch,
      collectReference: async () => ({ blueprint: baseBp, architecture: arch, summary: arch.concept_name }),
    });

    expect(run.total_llm_calls).toBe(0);
    expect(run.engines).toEqual([]);
    expect(run.steps.find((s) => s.role === "ui-forge-agent")?.outputs.ai_refined).toBe(false);
    const preSkill = JSON.parse(
      readFileSync(join(resolveTenantWorkspacePaths(root, slug).artifactsDir, "skill-quality.json"), "utf8")
    );
    expect(preSkill.ai_refined).toBe(false);

    // 写入匹配候选的浏览器验收报告并运行 verifyCandidate，验证 build-run.json / skill-quality.json / quality-ratchet.json 100% 一致
    writeValidBrowserProof(slug, run);
    const verified = verifyCandidate(slug, run.run_id);
    expect(verified.open_findings).toEqual([]);
    expect(verified.outcome).toBe("deliverable");
    expect(verified.quality.deliverable).toBe(true);
    expect(verified.steps.at(-1)?.role).toBe("critic-qa-agent");
    expect(verified.steps.at(-1)?.quality_status).toBe("passed");
    expect(verified.steps.at(-1)?.outputs.score).toBe(verified.quality.total_score);

    const artifactsDir = resolveTenantWorkspacePaths(root, slug).artifactsDir;
    const diskRun = SiteBuildRunSchema.parse(JSON.parse(readFileSync(join(artifactsDir, "build-run.json"), "utf8")));
    const diskSkill = JSON.parse(readFileSync(join(artifactsDir, "skill-quality.json"), "utf8"));
    const diskRatchet = readQualityRatchet(artifactsDir);

    expect(diskRun.outcome).toBe("deliverable");
    expect(diskRun.steps.at(-1)?.quality_status).toBe("passed");
    expect(diskRun.quality.total_score).toBe(diskSkill.total_score);
    expect(diskSkill.deliverable).toBe(true);
    expect(diskSkill.applied_preset).toBe("swiss-technical-monograph");
    expect(diskRatchet?.best_total).toBe(diskSkill.total_score);
    expect(diskRatchet?.floors["2. 配色、排版结构与浏览器证据"]).toBe(20);
  });

  it("4b. Mocked LLM 双轨证明：AGT-01 叙事抽取、AGT-02 Proof Guard、AGT-04 (含 variationIndex>0)、AGT-06 多模态视觉审稿全部真实触发并诚实记账", async () => {
    // 1. 验证 Mastra 多模态视觉开关（MASTRA_VISION=1）
    vi.stubEnv("AGENT_PROVIDER", "mastra");
    vi.stubEnv("MASTRA_API_URL", "https://mastra.example.com");
    vi.stubEnv("MASTRA_VISION", "1");
    expect(mastraSupportsVision()).toBe(true);
    vi.stubEnv("MASTRA_VISION", "0");
    expect(mastraSupportsVision()).toBe(false);

    // 2. 配置 Mocked LLM（支持多模态读图）
    agentMock.getAgentStatus.mockReturnValue({ configured: true, provider: "mastra", engine: "agy" });
    agentMock.agentSupportsImages.mockReturnValue(true);

    const seenStages: string[] = [];
    agentMock.runAgentTask.mockImplementation(async (prompt: string, _signal?: AbortSignal, _schema?: unknown, images?: unknown[]) => {
      const idx = seenStages.length + 1;
      if (prompt.includes("从企业资料")) {
        seenStages.push("material-extract");
        return {
          engine: "agy",
          runId: `run-extract-${idx}`,
          text: JSON.stringify({
            industry: "industrial",
            brand_en: "Lumina Photonics",
            brand_zh: "流明光电",
            legal_name: "Lumina Photonics Co., Ltd.",
            founded_year: 2015,
            email: "optics@lumina.example.com",
            phone: null,
            address_en: null,
            address_zh: null,
            country_code: "CN",
            certifications: ["ISO 9001:2015"],
            regions: ["Germany"],
            value_proposition: null,
            profile: null,
            metrics: [],
            partner_brands: [],
            process_steps: [],
            highlights: [],
            products: [],
            case_studies: [
              {
                title_zh: "新能源电池汇流排焊接线",
                title_en: "EV Battery Busbar Welding Line",
                industry_zh: "新能源动力电池",
                industry_en: "EV Powertrain",
                summary_zh: "集成 12 套振镜焊接头实现连续多班次焊接。",
                summary_en: "Integrated 12 galvo welding heads for multi-shift assembly.",
                outcome_zh: "焊缝首检良率保持 99.6%。",
                outcome_en: "Maintained 99.6% first-pass weld yield.",
                metrics: [{ label_zh: "良率", label_en: "Yield", value: "99.6%" }],
                related_sku: null,
                source: "catalog.pdf#p1",
              },
            ],
            resources: [
              {
                title_zh: "2026 光纤激光选型手册",
                title_en: "2026 Fiber Laser Catalog",
                category: "catalog",
                format: "PDF",
                size_label: "4.2 MB",
                href: "/contact",
                description_zh: "含幅面与精度规格表。",
                description_en: "Includes working area and repeatability tables.",
                source: "catalog.pdf#p2",
              },
            ],
            testimonials: [
              {
                quote_zh: "三班运行功率波动控制在 ±0.8% 以内。",
                quote_en: "Power stability stayed within ±0.8% across three shifts.",
                author: "Markus Lindner",
                role_zh: "工艺工程总监",
                role_en: "Head of Process Engineering",
                company: "Rhein EV Battery",
                region: "Germany",
                source: "catalog.pdf#p2",
              },
              {
                quote_zh: "编造的评价人应被原文落地校验拦截。",
                quote_en: "Hallucinated reviewer must be rejected.",
                author: "Fake Person",
                role_zh: "总监",
                role_en: "Director",
                company: "Ghost Corp",
                region: "Nowhere",
                source: "catalog.pdf#p2",
              },
            ],
            stories: [
              {
                eyebrow_zh: "洁净光路",
                eyebrow_en: "Cleanroom Optics",
                title_zh: "千级洁净室光束标定工艺",
                title_en: "Class 1000 Cleanroom Beam Calibration",
                body_zh: "每台激光器均经雷尼绍干涉仪全行程校准。",
                body_en: "Every gantry passes Renishaw interferometer calibration.",
                highlights: [{ zh: "全行程精度补偿", en: "Full-axis pitch compensation" }],
                source: "catalog.pdf#p2",
              },
            ],
          }),
        };
      }
      if (prompt.includes("品牌文案与双语创译总监")) {
        seenStages.push("brand-copywriter");
        return {
          engine: "agy",
          runId: `run-copy-${idx}`,
          text: JSON.stringify({
            headline: {
              en: "Precision Fiber Laser Cutting & Optical Welding Systems",
              zh: "高功率光纤激光切割与精密光学焊接系统",
            },
            subheadline: {
              // 故意混入未核验的虚构认证 IATF 16949，验证 Proof Guard 拦截！
              en: "Certified to IATF 16949 with 99.99% uptime guarantee.",
              zh: "遵循 ISO 9001:2015 与 FDA Laser Class 1，提供 6.0 kW 与 ±0.005 mm 精密激光装备。",
            },
            company_summary: {
              en: "Lumina Photonics builds 6.0 kW enclosed CNC fiber laser beds and 3,000 W galvo welding heads.",
              zh: "流明光电专注 6.0 kW 全防护光纤激光切割机与 3,000 W 振镜焊接头研发制造。",
            },
            products: [],
            categories: [],
          }),
        };
      }
      if (prompt.includes("全站视觉与信息架构师")) {
        seenStages.push("site-architect");
        expect(prompt).toContain("variation_index");
        const isRotated = prompt.includes("variation_index: 1");
        if (isRotated) {
          expect(prompt).toContain("请避开已展示过的原型");
        }
        return {
          engine: "agy",
          runId: `run-arch-${idx}`,
          text: JSON.stringify({
            archetype_id: isRotated ? "swiss-technical-monograph" : "obsidian-hardware-showcase",
            concept_name: isRotated ? "精密工程方案二" : "暗夜光电旗舰展厅",
            concept_tagline: "高对比精密装备视觉架构",
            design_thesis: "以精密光学仪表与暗夜画布突出 6.0 kW 与微米级定位精度优势，克制留白并聚焦技术选型。",
            hero_carousel: false,
            enable_faq_page: false,
          }),
        };
      }
      if (prompt.includes("多模态视觉与质量审稿官")) {
        seenStages.push("visual-critic");
        expect(Array.isArray(images) && images.length > 0).toBe(true);
        return {
          engine: "agy",
          runId: `run-visual-${idx}`,
          text: JSON.stringify({
            overall_visual_score: 94,
            summary: "首屏层级清晰，暗底对比度与 375px 移动端排版表现良好。",
            findings: [
              {
                owner: "site-architect-agent",
                code: "visual-rhythm-tip",
                severity: "warning",
                page: "/en",
                message: "建议中段案例卡片顶部增加微弱视觉呼吸留白",
                next_action: "微调案例区块内边距",
                auto_fix: false,
              },
            ],
          }),
        };
      }
      // 其余兜底（如 forge / review）
      return { engine: "agy", runId: `run-other-${idx}`, text: JSON.stringify({}) };
    });

    // (A) 验证 AGT-01 抽取并落地 caseStudies / resources / testimonials / stories，同时丢弃编造评价人
    const docText = [
      "[[p1]]",
      "Lumina Photonics optics@lumina.example.com EV Battery Busbar Welding Line 99.6% first-pass yield",
      "[[p2]]",
      "2026 Fiber Laser Catalog PDF 4.2 MB Markus Lindner Rhein EV Battery ±0.8% Class 1000 Cleanroom Beam Calibration",
    ].join("\n");
    const extracted = await extractMaterialsWithAi("catalog.pdf", docText);
    expect(extracted.caseStudies).toHaveLength(1);
    expect(extracted.resources).toHaveLength(1);
    expect(extracted.testimonials).toHaveLength(1); // Fake Person 被原文落地校验丢弃！
    expect(extracted.testimonials[0].author).toBe("Markus Lindner");
    expect(extracted.stories).toHaveLength(1);

    // (B) 验证 AGT-04 在 variation_index > 0 时依然调用 LLM（不再被旧 kill-switch 跳过！）
    const slug = "mocked-llm-full-dag";
    const { dossier } = makeRichDossier(slug, "laser");
    const rotatedArch = await architectWebDesignWithTelemetry({
      dossier,
      variation_index: 1,
    });
    expect(rotatedArch.executionModeUsed).toBe("llm");
    expect(rotatedArch.llmCalls).toBe(1);
    expect(rotatedArch.architecture.engine).toBe("llm");
    expect(rotatedArch.architecture.archetype_id).toBe("swiss-technical-monograph");

    // (C) 验证全链路 6-Agent 并行 DAG 在 Mocked LLM 下诚实记录所有 LLM 调用（含 AGT-02 Proof Guard + AGT-04 + AGT-06 视觉审稿）
    const runId = randomUUID();
    const browserDir = join(buildFiles(root, slug, runId).dir, "browser");
    mkdirSync(browserDir, { recursive: true });
    writeFileSync(join(browserDir, `${slug}-en-1440-home.png`), makePng(1440, 900, 77));
    writeFileSync(join(browserDir, `${slug}-en-375-home.png`), makePng(375, 812, 88));

    const baseBp = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const { run } = await runSiteBuild({
      workspaceRoot: root,
      slug,
      mode: "create",
      source: "admin",
      dossier,
      control: { id: runId, actor: "admin" },
      collectReference: async () => {
        const res = await architectWebDesignWithTelemetry({ dossier, variation_index: 0 });
        return {
          blueprint: baseBp,
          architecture: res.architecture,
          llmCalls: res.llmCalls,
          llmEngine: res.engine,
          llmRunId: res.runId,
          summary: res.architecture.concept_name,
        };
      },
    });

    // 验证 AGT-02 Proof Guard 拦截了未核验的 IATF 16949，而接受了合规文案
    const agt2 = run.steps.find((s) => s.role === "brand-copywriter-agent" && s.round === 0)!;
    expect(agt2.execution_mode_used).toBe("llm");
    expect(agt2.llm_calls).toBe(1);
    expect(agt2.outputs.proof_guard_rejections).toBeGreaterThanOrEqual(1);
    expect(dossier.valueProposition?.subheadline.en).not.toContain("IATF 16949");
    expect(dossier.valueProposition?.headline.en).toBe("Precision Fiber Laser Cutting & Optical Welding Systems");

    // 验证 AGT-04 与 AGT-06（多模态读图）均诚实记入 steps 与 engines
    const agt4 = run.steps.find((s) => s.role === "site-architect-agent" && s.round === 0)!;
    expect(agt4.execution_mode_used).toBe("llm");
    expect(agt4.llm_calls).toBe(1);

    const agt6 = run.steps.find((s) => s.role === "critic-qa-agent" && s.round === 0)!;
    expect(agt6.execution_mode_used).toBe("llm");
    expect(agt6.llm_calls).toBe(1);
    expect(agt6.outputs.screenshots_inspected).toBe(2);
    expect(agt6.outputs.visual_score).toBe(94);

    // 验证 total_llm_calls 与 engines 账目 100% 吻合
    const sumStepLlm = run.steps.reduce((acc, s) => acc + (s.llm_calls ?? 0), 0);
    expect(run.total_llm_calls).toBe(sumStepLlm);
    expect(run.total_llm_calls).toBeGreaterThanOrEqual(3);
    expect(run.engines.map((e) => e.stage)).toEqual(
      expect.arrayContaining(["copywriting", "architecture", "visual-critic"])
    );
    expect(seenStages).toEqual(
      expect.arrayContaining(["material-extract", "brand-copywriter", "site-architect", "visual-critic"])
    );

    // 独立验证 runVisualCritique 在无 LLM 时也能将 Playwright DOM 异常确定性转为带责任 Agent 的返工发现
    agentMock.agentSupportsImages.mockReturnValue(false);
    const critDir = mkdtempSync(join(tmpdir(), "sf-vc-dom-"));
    try {
      const candPaths = resolveTenantWorkspacePaths(critDir, "dom-err");
      mkdirSync(candPaths.artifactsDir, { recursive: true });
      writeJson(join(candPaths.artifactsDir, "storefront.json"), {
        passed: false,
        errors: ["en 375 溢出"],
        runs: [
          {
            locale: "en",
            width: 375,
            passed: false,
            pages: [
              {
                kind: "detail",
                path: "/en/products/p1",
                headerHeight: 112,
                overflow: 18,
                cropped: ["/media/p1.jpg"],
                placeholder: true,
              },
            ],
          },
        ],
      });
      const domCrit = await runVisualCritique({
        root: critDir,
        slug: "dom-err",
        runId: randomUUID(),
        candidatePaths: candPaths,
        browserDir: join(critDir, "empty-shots"),
      });
      expect(domCrit.executionModeUsed).toBe("deterministic");
      expect(domCrit.llmCalls).toBe(0);
      expect(domCrit.findings.map((f) => `${f.code}@${f.owner}`)).toEqual(
        expect.arrayContaining([
          "visual-image-crop@media-art-director-agent",
          "visual-placeholder-copy@brand-copywriter-agent",
          "visual-layout-overflow@ui-forge-agent",
          "visual-header-height@site-architect-agent",
        ])
      );
    } finally {
      rmSync(critDir, { recursive: true, force: true });
    }
  });
});
