/**
 * @file 建站质量与流程优化方案（P0–P5 + dqsvalve.com 工业标杆一次性建站）完整验收测试
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BuildReadinessSchema,
  EnterpriseDossierSchema,
  SiteBuildRunSchema,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  buildStandaloneSiteFiles,
  classifyProductTier,
  evaluateBuildReadiness,
  evaluatePageManifest,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { auditContentQuality } from "@siteforge/seo-geo";
import { GET as getReadiness } from "../apps/platform/src/app/api/admin/sites/[slug]/readiness/route";
import { authenticateAccount, createTenantSubAccount, deleteTenantSubAccount } from "../apps/platform/src/lib/admin-auth";
import { checkQualityRatchet, computeCalibrationGap, readQualityRatchet, updateQualityRatchet } from "../apps/platform/src/lib/quality-ratchet";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { selectBestThemePreset } from "../apps/platform/src/lib/site-designer-skill";
import { syncAllGapsToSupplement } from "../apps/platform/src/lib/site-supplement";
import { applyLongTermPreferences, readTenantPreferences, recordTenantPreference } from "../apps/platform/src/lib/tenant-preferences";
import { apparelFixture } from "./fixtures/apparel";

let root: string;
const generator = new SiteGeneratorEngine();

/** 构造合法的 PNG 头部占位字节（≥ 8 KiB 以通过光栅媒体最小尺寸核验）。 */
function fakePngBuffer(seed: number): Buffer {
  const buf = Buffer.alloc(8192);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  buf.writeUInt32BE(1200, 16);
  buf.writeUInt32BE(800, 20);
  buf.writeUInt32BE(seed, 32);
  return buf;
}

/** 构造对标工业阀门标杆站（dqsvalve.com 级）的完整可溯源工业阀门企业档案。 */
function valveEnterpriseDossier(slug = "atlas-valve"): EnterpriseDossier {
  const src = "atlas-valve-catalogue-2026.pdf";
  return EnterpriseDossierSchema.parse({
    tenantId: slug,
    industry: "industrial",
    brandName: { en: "Atlas Flow Valve", zh: "阿特拉斯工业阀门" },
    legalName: "Atlas Flow Control Valve Technology Co., Ltd.",
    foundedYear: 2010,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: `https://${slug}.example.com`,
    customHostnames: [],
    valueProposition: {
      headline: {
        en: "Industrial Control, Severe Service & Shutoff Valve Manufacturer",
        zh: "工业调节阀、严苛工况耐磨阀与切断阀专业制造商",
      },
      subheadline: {
        en: "Precision CNC valve machining, hydrostatic pressure testing and project-matched engineering since 2010.",
        zh: "始于 2010 年，专注高精度数控阀门加工、压力试验与项目定制选型交付。",
      },
    },
    heroMedia: {
      path: "/media/valve-hero.png",
      alt: { en: "Industrial control valve manufacturing workshop", zh: "工业调节阀精密制造车间" },
      width: 1200,
      height: 800,
      isHero: true,
      verifiedSource: `${src}#p1`,
    },
    factoryMedia: [
      {
        path: "/media/valve-factory.png",
        alt: { en: "CNC machining and hydrostatic pressure testing bay", zh: "数控加工与水压试验车间" },
        width: 1200,
        height: 800,
        isHero: false,
        verifiedSource: `${src}#p3`,
      },
    ],
    contact: {
      verifiedSource: `${src}#p18`,
      email: "sales@atlas-valve.example.com",
      phone: "+86-29-8888-6100",
      whatsapp: "+8615659808680",
      addresses: [
        {
          label: "Manufacturing Base",
          countryCode: "CN",
          fullAddress: {
            en: "No. 68 High-Tech Valve Park, Xi'an, Shaanxi, China",
            zh: "中国陕西省西安市高新阀门产业园 68 号",
          },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "API 6D", "CE PED 2014/68/EU"],
      manufacturingMethodology: {
        en: "100% shell and seat hydrostatic testing per API 598 with heat-number material traceability before shipment.",
        zh: "全系阀门出厂执行 API 598 壳体与密封水压试验，提供炉号材质追溯报告。",
      },
      factoryMetrics: [
        {
          key: "plant_area",
          label: { en: "Manufacturing Floor", zh: "制造与试验基地" },
          value: "18,000",
          unit: "m²",
          verifiedSource: `${src}#p2`,
        },
        {
          key: "annual_valves",
          label: { en: "Annual Valve Output", zh: "年阀门交付产能" },
          value: "24,000",
          unit: "sets",
          verifiedSource: `${src}#p2`,
        },
      ],
      clientRegions: ["Europe", "Middle East", "Southeast Asia", "Central Asia"],
    },
    companyProfile: {
      summary: {
        en: "Atlas Flow Valve designs and manufactures control, slurry and isolation valves for oil & gas, chemical and power plants since 2010.",
        zh: "阿特拉斯工业阀门始创于 2010 年，专注石油化工、冶金矿山与电力行业工业调节阀及切断阀研发制造。",
      },
      verifiedSource: `${src}#p2`,
    },
    highlights: [
      {
        title: { en: "API 598 100% Pressure Testing", zh: "全检 API 598 水压与气密试验" },
        description: {
          en: "Every valve assembly passes hydrostatic shell and seat leakage inspection with traceable test certificates.",
          zh: "每台出厂阀门均完成壳体耐压与密封泄漏检测并出具可追溯检测报告。",
        },
        verifiedSource: `${src}#p4`,
      },
      {
        title: { en: "OEM / ODM Severe Service Engineering", zh: "严苛工况 OEM/ODM 定制工程" },
        description: {
          en: "Trim selection for cavitation, flashing, slurry wear and corrosive process media.",
          zh: "针对闪蒸气蚀、高磨蚀矿浆与强腐蚀介质提供阀内件硬化与定制流道方案。",
        },
        verifiedSource: `${src}#p5`,
      },
      {
        title: { en: "Full Heat-Number Material Traceability", zh: "全流程炉号与材质可追溯" },
        description: {
          en: "EN 10204 3.1 material reports supplied for WCB, CF8M and duplex stainless castings.",
          zh: "WCB、CF8M 与双相不锈钢铸件随货提供 EN 10204 3.1 材质证明。",
        },
        verifiedSource: `${src}#p6`,
      },
    ],
    processSteps: [
      {
        title: { en: "Process Condition Review", zh: "工况参数审核与选型" },
        description: {
          en: "Confirm media, DN size, PN/Class rating, temperature and Cv sizing requirements.",
          zh: "核对介质特性、公称通径 DN、压力等级 PN/Class、温度及流量系数 Cv。",
        },
        verifiedSource: `${src}#p7`,
      },
      {
        title: { en: "CNC Machining & Hardfacing", zh: "精密数控加工与堆焊硬化" },
        description: {
          en: "Multi-axis machining of valve bodies, cages and Stellite hardfaced trim components.",
          zh: "阀体、套筒与司太立合金堆焊阀芯多轴数控精加工。",
        },
        verifiedSource: `${src}#p7`,
      },
      {
        title: { en: "API 598 Testing & Export Packing", zh: "水压试验与出口木箱交付" },
        description: {
          en: "Hydrostatic shell test, actuator stroke calibration and fumigation-free plywood export crates.",
          zh: "完成壳体密封试压、执行机构行程标定及出口免熏蒸包装。",
        },
        verifiedSource: `${src}#p8`,
      },
    ],
    categories: [
      {
        slug: "control-valves",
        names: { en: "Control Valves", zh: "工业调节阀" },
        descriptions: {
          en: "Cage-guided and globe control valves for precision flow and pressure regulation.",
          zh: "适用于高精度流量与压力控制的套筒调节阀及单座调节阀系列。",
        },
      },
      {
        slug: "slurry-valves",
        names: { en: "Slurry & Severe Service Valves", zh: "耐磨矿浆与严苛工况阀" },
        descriptions: {
          en: "Abrasion-resistant eccentric hemisphere and ceramic-lined valves for mining slurry.",
          zh: "面向高固含矿浆与煤化工冲刷工况的偏心半球阀与耐磨阀系列。",
        },
      },
      {
        slug: "isolation-ball-valves",
        names: { en: "Ball & Isolation Valves", zh: "球阀与管线切断阀" },
        descriptions: {
          en: "Trunnion-mounted API 6D ball valves for high-pressure pipeline shutoff.",
          zh: "符合 API 6D 标准的高压管线固定球阀与紧急切断阀系列。",
        },
      },
    ],
    products: [
      {
        slug: "cgv-400-cage-control-valve",
        sku: "CGV-400",
        categorySlug: "control-valves",
        verifiedSource: `${src}#p9`,
        names: { en: "CGV-400 Cage-Guided Control Valve", zh: "CGV-400 笼式套筒调节阀" },
        summaries: {
          en: "Balanced cage-guided globe control valve engineered for high pressure drop steam and chemical lines.",
          zh: "面向高压差蒸汽与化工管线的平衡式笼式套筒调节阀，降噪抗气蚀。",
        },
        specs: [
          { key: "nominal_size", label: { en: "Nominal Size", zh: "公称通径" }, value: "DN50–DN400", unit: "mm", verifiedSource: `${src}#p9` },
          { key: "pressure_rating", label: { en: "Pressure Rating", zh: "压力等级" }, value: "PN16–PN63", unit: "bar", verifiedSource: `${src}#p9` },
          { key: "temp_range", label: { en: "Operating Temperature", zh: "适用温度" }, value: "-29 to 425", unit: "°C", verifiedSource: `${src}#p9` },
        ],
        attributes: [
          { key: "body_material", label: { en: "Body Material", zh: "阀体材质" }, value: { en: "WCB / CF8M / WC6", zh: "WCB / CF8M / WC6" }, verifiedSource: `${src}#p9` },
        ],
        applications: ["Steam pressure reduction", "Chemical process control"],
        mediaAssets: [
          {
            path: "/media/cgv-400.png",
            alt: { en: "CGV-400 cage-guided control valve", zh: "CGV-400 笼式套筒调节阀" },
            width: 1200,
            height: 800,
            isHero: true,
            verifiedSource: `${src}#p9@CGV-400`,
          },
        ],
        faqs: [
          {
            question: { en: "What pressure classes are available for CGV-400?", zh: "CGV-400 调节阀支持哪些压力等级？" },
            answer: { en: "CGV-400 is supplied in PN16 through PN63 with WCB, CF8M or WC6 bodies.", zh: "CGV-400 支持 PN16 至 PN63 压力等级，可选 WCB、CF8M 或 WC6 阀体。" },
            verifiedSource: `${src}#p9`,
          },
        ],
      },
      {
        slug: "esv-200-slurry-hemisphere-valve",
        sku: "ESV-200",
        categorySlug: "slurry-valves",
        verifiedSource: `${src}#p11`,
        names: { en: "ESV-200 Eccentric Hemisphere Slurry Valve", zh: "ESV-200 偏心半球耐磨矿浆阀" },
        summaries: {
          en: "Hard-seated eccentric hemisphere valve with tungsten-carbide trim for abrasive mining tailings.",
          zh: "采用碳化钨硬密封阀芯的偏心半球耐磨阀，专用于矿山尾矿与煤浆介质。",
        },
        specs: [
          { key: "nominal_size", label: { en: "Nominal Size", zh: "公称通径" }, value: "DN80–DN600", unit: "mm", verifiedSource: `${src}#p11` },
          { key: "pressure_rating", label: { en: "Pressure Rating", zh: "压力等级" }, value: "PN16–PN40", unit: "bar", verifiedSource: `${src}#p11` },
          { key: "seat_hardness", label: { en: "Trim Surface Hardness", zh: "密封面硬度" }, value: "62", unit: "HRC", verifiedSource: `${src}#p11` },
        ],
        attributes: [
          { key: "body_material", label: { en: "Body Material", zh: "阀体材质" }, value: { en: "WCB / Duplex 2205", zh: "WCB / 双相钢 2205" }, verifiedSource: `${src}#p11` },
        ],
        applications: ["Mining slurry lines", "Coal ash handling"],
        mediaAssets: [
          {
            path: "/media/esv-200.png",
            alt: { en: "ESV-200 eccentric hemisphere slurry valve", zh: "ESV-200 偏心半球耐磨矿浆阀" },
            width: 1200,
            height: 800,
            isHero: true,
            verifiedSource: `${src}#p11@ESV-200`,
          },
        ],
        faqs: [
          {
            question: { en: "How does ESV-200 prevent slurry scaling on the seat?", zh: "ESV-200 如何在矿浆工况下防止阀座结垢卡死？" },
            answer: { en: "Its eccentric shear action clears solid deposits with 62 HRC hardfaced seating surfaces.", zh: "采用偏心剪切结构配合 62 HRC 硬质合金密封面，在启闭瞬间自动清除结垢颗粒。" },
            verifiedSource: `${src}#p11`,
          },
        ],
      },
      {
        slug: "tbv-600-trunnion-ball-valve",
        sku: "TBV-600",
        categorySlug: "isolation-ball-valves",
        verifiedSource: `${src}#p13`,
        names: { en: "TBV-600 API 6D Trunnion Ball Valve", zh: "TBV-600 API 6D 固定式球阀" },
        summaries: {
          en: "Fire-safe double-block-and-bleed trunnion ball valve for oil & gas pipeline isolation.",
          zh: "符合 API 6D 防火与双截断排放要求的高压油气管线固定球阀。",
        },
        specs: [
          { key: "nominal_size", label: { en: "Nominal Size", zh: "公称通径" }, value: "DN100–DN900", unit: "mm", verifiedSource: `${src}#p13` },
          { key: "pressure_rating", label: { en: "Pressure Rating", zh: "压力等级" }, value: "Class 150–Class 600", unit: "ASME", verifiedSource: `${src}#p13` },
          { key: "leakage_class", label: { en: "Shutoff Leakage", zh: "密封泄漏等级" }, value: "API 598 Zero", unit: "Class VI", verifiedSource: `${src}#p13` },
        ],
        attributes: [
          { key: "body_material", label: { en: "Body Material", zh: "阀体材质" }, value: { en: "A105 / LF2 / F316", zh: "A105 / LF2 / F316" }, verifiedSource: `${src}#p13` },
        ],
        applications: ["Wellhead shutoff", "High-pressure transmission pipelines"],
        mediaAssets: [
          {
            path: "/media/tbv-600.png",
            alt: { en: "TBV-600 API 6D trunnion ball valve", zh: "TBV-600 API 6D 固定式球阀" },
            width: 1200,
            height: 800,
            isHero: true,
            verifiedSource: `${src}#p13@TBV-600`,
          },
        ],
        faqs: [],
      },
    ],
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-opt-plan-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("AGENT_PROVIDER", "");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "test-opt-admin");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", "test-opt-tenant");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("P0：建站前就绪度门禁、三档降级与全量客户补料清单", () => {
  it("缺联系方式或有人工待核验项时返回 not-ready 并生成结构化客户补料清单", () => {
    const dossier = valveEnterpriseDossier("missing-contact");
    dossier.contact.email = "";
    dossier.contact.phone = "";
    const readiness = BuildReadinessSchema.parse(evaluateBuildReadiness(dossier));
    expect(readiness.status).toBe("not-ready");
    expect(readiness.can_build_release).toBe(false);
    expect(readiness.gaps.some((g) => g.code === "contact-missing" && g.severity === "blocker")).toBe(true);
    expect(readiness.supplement_markdown).toContain("必须补齐项");
    expect(readiness.supplement_markdown).toContain("可接受的文件/提供格式");
  });

  it("三档产品降级：有款号+实拍图缺规格记为 inquiry-detail（降级可建而非阻断）", () => {
    const { dossier } = apparelFixture();
    // 清除人工 reviewNote 模拟已完成初核但仍缺数值规格的服装画册
    for (const p of dossier.products) p.reviewNote = undefined;
    expect(classifyProductTier(dossier.products[0], "apparel")).toBe("inquiry-detail");
    expect(classifyProductTier(dossier.products[15], "apparel")).toBe("series-only");
    const readiness = evaluateBuildReadiness(dossier);
    expect(readiness.status).toBe("ready-with-downgrade");
    expect(readiness.can_build_release).toBe(true);
    expect(readiness.product_tiers.inquiry_detail).toBe(7);
    expect(readiness.product_tiers.series_only).toBe(30);
    expect(readiness.downgrades.length).toBeGreaterThan(0);
  });

  it("完整工业阀门档案返回 ready，且就绪度接口严格执行管理员与租户权限边界", async () => {
    const dossier = valveEnterpriseDossier("demo-industrial");
    const paths = resolveTenantWorkspacePaths(root, "demo-industrial");
    mkdirSync(paths.rawMediaDir, { recursive: true });
    mkdirSync(paths.dossierDir, { recursive: true });
    ["valve-hero.png", "valve-factory.png", "cgv-400.png", "esv-200.png", "tbv-600.png"].forEach((name, i) => {
      writeFileSync(join(paths.rawMediaDir, name), fakePngBuffer(i + 1));
    });
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2));

    const readiness = evaluateBuildReadiness(dossier, { workspacePaths: paths, checkCatalogReview: false });
    expect(readiness.status).toBe("ready");
    expect(readiness.product_tiers).toEqual({ full_detail: 3, inquiry_detail: 0, series_only: 0 });

    const { readiness: synced } = syncAllGapsToSupplement(paths, dossier);
    expect(synced.gaps.some((g) => g.code === "catalog-review-missing")).toBe(true);

    const admin = authenticateAccount("admin", "test-opt-admin").access_token;
    const tenant = authenticateAccount("demo_operator", "test-opt-tenant").access_token;
    const outsider = createTenantSubAccount({
      username: `outsider_${randomUUID().slice(0, 6)}`,
      display_name: "外部租户",
      password: "Outsider#2026",
      assigned_sites: [],
    });
    try {
      const outsiderToken = authenticateAccount(outsider.username, "Outsider#2026").access_token;
      const req = (token?: string) =>
        new Request("http://localhost/api/admin/sites/demo-industrial/readiness", token ? { headers: { authorization: `Bearer ${token}` } } : {});
      const ctx = { params: Promise.resolve({ slug: "demo-industrial" }) };
      expect((await getReadiness(req() as never, ctx)).status).toBe(401);
      expect((await getReadiness(req(admin) as never, ctx)).status).toBe(200);
      expect((await getReadiness(req(tenant) as never, ctx)).status).toBe(200);
      expect((await getReadiness(req(outsiderToken) as never, ctx)).status).toBe(403);
    } finally {
      deleteTenantSubAccount(outsider.id);
    }
  });
});

describe("P1：统一页面清单与 Sitemap 1:1 对账，彻底消灭 other 归因", () => {
  it("干净站点通过页面清单与 Sitemap 对账；篡改 sitemap 缺页或多页立即精准阻断", async () => {
    const dossier = valveEnterpriseDossier("valve-manifest");
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const site = generator.compileSiteManifest(dossier, blueprint);
    const sitemap = generator.generateSitemapXml(site);

    const clean = evaluatePageManifest(dossier, site, sitemap);
    expect(clean.passed).toBe(true);
    expect(clean.failed).toBe(0);
    expect(clean.sitemap_missing).toEqual([]);
    expect(clean.sitemap_extra).toEqual([]);
    // 未启用独立 FAQ 与行业专题页时记为 unchecked（跳过），不算失败
    expect(clean.skipped).toBeGreaterThanOrEqual(1);

    // 构造篡改 sitemap：删掉首页并塞入孤立页
    const tamperedSitemap = sitemap
      .replace(`<loc>${site.domain}/en</loc>`, `<loc>${site.domain}/en/ghost-orphan</loc>`);
    const diff = evaluatePageManifest(dossier, site, tamperedSitemap);
    expect(diff.passed).toBe(false);
    expect(diff.sitemap_missing).toContain(`${site.domain}/en`);
    expect(diff.sitemap_extra).toContain(`${site.domain}/en/ghost-orphan`);
    expect(diff.checks.every((c) => c.code.startsWith("manifest-"))).toBe(true);
  });
});

describe("P2：内容质量与 Proof Guard 防编造守卫", () => {
  it("准确拦截编造数字、未登记认证、AI 腔、同质化摘要、无效 CTA 与虚假 Offer/Rating", async () => {
    const dossier = valveEnterpriseDossier("valve-guard");
    // 1. 构造编造数字（35年经验）+ 未登记认证（ISO 14001）+ AI 腔
    dossier.valueProposition!.headline.en = "World-class valve leader with 35 years experience and ISO 14001";
    // 2. 构造 4 款同质化摘要
    const baseProd = dossier.products[0];
    dossier.products = Array.from({ length: 4 }, (_, i) => ({
      ...structuredClone(baseProd),
      slug: `valve-m${i + 1}`,
      sku: `VM-${i + 1}`,
      names: { en: `Control Valve VM-${i + 1}`, zh: `调节阀 VM-${i + 1}` },
      summaries: {
        en: "High performance industrial valve solution for global buyers.",
        zh: "面向全球买家的通用工业阀门产品方案。",
      },
    }));

    const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const site = generator.compileSiteManifest(dossier, blueprint);
    // 3. 注入无效 CTA 与编造 Offer / AggregateRating
    site.pages[0].blocks[0].props.secondaryCtaHref = "/en/non-existent-route";
    site.pages[0].jsonLdGraph.push({
      "@type": "Product",
      name: "Test",
      offers: { "@type": "Offer", price: "999" },
      aggregateRating: { "@type": "AggregateRating", ratingValue: "4.9" },
    });

    const findings = auditContentQuality(dossier, site);
    const codes = new Set(findings.map((f) => f.code));
    expect(codes.has("content-ai-fluff")).toBe(true);
    expect(codes.has("content-unverified-claim")).toBe(true);
    expect(codes.has("content-homogeneity")).toBe(true);
    expect(codes.has("content-invalid-cta")).toBe(true);
    expect(codes.has("content-fabricated-offer")).toBe(true);
    expect(codes.has("content-fabricated-rating")).toBe(true);
    expect(findings.every((f) => f.code !== "other")).toBe(true);
  });
});

describe("P3 & P5：质量棘轮、校准差距与租户长期偏好记忆", () => {
  it("质量棘轮只升不降并准确检出单维度退步，校准差距计算准确", () => {
    const dir = join(root, "ratchet-test");
    const first = updateQualityRatchet(dir, { d1: 18, d2: 19, d3: 17 }, 90);
    expect(first.floors).toEqual({ d1: 18, d2: 19, d3: 17 });
    // 单维下降时检出退步
    const drops = checkQualityRatchet({ d1: 18, d2: 16, d3: 20 }, readQualityRatchet(dir)?.floors);
    expect(drops).toEqual(["d2: 16 < 底线 19"]);
    // 再次更新只升不降
    const second = updateQualityRatchet(dir, { d1: 15, d2: 20, d3: 17 }, 91);
    expect(second.floors).toEqual({ d1: 18, d2: 20, d3: 17 });

    const gap = computeCalibrationGap(92, {
      score: 88,
      reviewer: "qa-lead",
      reviewed_at: new Date().toISOString(),
      issues: ["卡片层次可再强化"],
    });
    expect(gap.delta).toBe(4);
    expect(gap.within_tolerance).toBe(true);
  });

  it("连续 5 次对话长期偏好修改全部落盘并在重建时自动沿用，一次性修改不覆盖长期偏好", async () => {
    const dossierDir = join(root, "workspaces", "pref-site", "dossier");
    mkdirSync(dossierDir, { recursive: true });
    const edits = [
      { field: "primary_color" as const, before: "#0F172A", after: "#102C3C", msg: "主色换深海蓝" },
      { field: "accent_color" as const, before: "#4F46E5", after: "#C13922", msg: "强调色换工业红" },
      { field: "hero" as const, before: "split", after: "industrial-spec", msg: "首屏换工业规格总览" },
      { field: "cards" as const, before: "bordered", after: "elevated", msg: "卡片改投影浮起" },
      { field: "surface_mood" as const, before: "clean-white", after: "industrial-grid", msg: "气质换精密网格" },
    ];
    for (const [idx, e] of edits.entries()) {
      recordTenantPreference(dossierDir, {
        id: `turn-${idx + 1}`,
        message: e.msg,
        changes: [{ field: e.field, before: e.before, after: e.after }],
        longTerm: true,
      });
    }
    recordTenantPreference(dossierDir, {
      id: "turn-oneoff",
      message: "临时改一下主色预览",
      changes: [{ field: "primary_color", before: "#102C3C", after: "#000000" }],
      longTerm: false,
    });

    const prefs = readTenantPreferences(dossierDir);
    expect(prefs.long_term.primaryColor).toBe("#102C3C");
    expect(prefs.one_off).toHaveLength(1);

    const freshBlueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const applied = applyLongTermPreferences(dossierDir, freshBlueprint.designTokens);
    expect(applied.length).toBe(5);
    expect(freshBlueprint.designTokens).toMatchObject({
      primaryColor: "#102C3C",
      accentColor: "#C13922",
      heroVariant: "industrial-spec",
      cardStyle: "elevated",
      surfaceMood: "industrial-grid",
    });
  });
});

describe("一次性建站对标 dqsvalve.com：工业阀门标杆预设与双态产物验收", () => {
  it("工业阀门档案自动匹配 industrial-valve 标杆主题，一次性建站 0 内容/清单/对比度阻断且含多级分类下拉与实时筛选", async () => {
    const slug = "atlas-valve";
    const dossier = valveEnterpriseDossier(slug);
    expect(selectBestThemePreset(dossier).id).toBe("industrial-valve");

    const paths = resolveTenantWorkspacePaths(root, slug);
    mkdirSync(join(paths.rawDir, "materials"), { recursive: true });
    mkdirSync(paths.rawMediaDir, { recursive: true });
    const pdfBytes = Buffer.from("Atlas Valve Verified Catalogue 2026");
    writeFileSync(join(paths.rawDir, "materials", "atlas-valve-catalogue-2026.pdf"), pdfBytes);
    const pngMap: Record<string, Buffer> = {
      "valve-hero.png": fakePngBuffer(11),
      "valve-factory.png": fakePngBuffer(12),
      "cgv-400.png": fakePngBuffer(13),
      "esv-200.png": fakePngBuffer(14),
      "tbv-600.png": fakePngBuffer(15),
    };
    const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    for (const [file, buf] of Object.entries(pngMap)) {
      writeFileSync(join(paths.rawMediaDir, file), buf);
    }
    writeFileSync(
      join(paths.dossierDir, "catalog-review.json"),
      JSON.stringify({
        documents: { "atlas-valve-catalogue-2026.pdf": sha(pdfBytes) },
        contact: dossier.contact,
        partnerBrands: [],
        products: dossier.products.map((p) => ({
          slug: p.slug,
          names: p.names,
          summaries: p.summaries,
          sku: p.sku ?? "",
          specs: p.specs,
          category: p.categorySlug,
          attributes: p.attributes,
          review: "",
          source: p.verifiedSource,
          images: p.mediaAssets.map((m) => ({
            path: m.path,
            source: m.verifiedSource,
            sha256: sha(pngMap[m.path.slice(7)]),
          })),
        })),
      })
    );

    const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    const { site, run } = await runSiteBuild({
      workspaceRoot: root,
      slug,
      mode: "create",
      source: "admin",
      dossier,
      collectReference: async () => ({ blueprint, skipped: true, summary: "工业阀门标杆预设" }),
      curateMedia: (candidate) => {
        mkdirSync(candidate.rawMediaDir, { recursive: true });
        for (const [file, buf] of Object.entries(pngMap)) {
          writeFileSync(join(candidate.rawMediaDir, file), buf);
        }
      },
    });

    const parsedRun = SiteBuildRunSchema.parse(run);
    expect(parsedRun.readiness_status).toBe("ready");
    expect(parsedRun.page_manifest?.passed).toBe(true);
    expect(parsedRun.page_manifest?.sitemap_missing).toEqual([]);
    expect(parsedRun.page_manifest?.sitemap_extra).toEqual([]);
    // 除尚未启动本机浏览器实测的 browser-check 外，零事实/清单/内容/对比度/other 阻断
    const nonBrowserFindings = parsedRun.open_findings.filter((f) => f.code !== "browser-check");
    expect(nonBrowserFindings).toEqual([]);
    expect(parsedRun.open_findings.every((f) => f.code !== "other")).toBe(true);
    expect(site.designTokens.primaryColor).toBe("#102C3C");
    expect(site.designTokens.accentColor).toBe("#C13922");
    expect(site.designTokens.surfaceMood).toBe("industrial-grid");
    expect(site.designTokens.heroVariant).toBe("industrial-spec");

    // 校验双态独立站导出包含两层工具顶栏、分类下拉与产品范围实时筛选器（兼容共享 StorefrontShell）
    const standalone = buildStandaloneSiteFiles({
      dossier,
      site,
      robotsTxt: generator.generateRobotsTxt(site),
      sitemapXml: generator.generateSitemapXml(site),
    });
    const pageTsx = standalone.find((f) => f.relativePath === "src/app/[locale]/[[...slug]]/page.tsx")?.content ?? "";
    const shellTsx = standalone.find((f) => f.relativePath === "src/components/StorefrontShell.tsx")?.content;
    const shellSurface = shellTsx ?? pageTsx;
    const blockTsx = standalone.find((f) => f.relativePath === "src/components/BlockRenderer.tsx")?.content ?? "";
    const rfqTsx = standalone.find((f) => f.relativePath === "src/components/RfqFormClient.tsx")?.content ?? "";
    if (shellTsx) {
      expect(pageTsx).toContain("StorefrontShell");
    }
    expect(shellSurface).toContain("sf-utility-bar");
    expect(shellSurface).toContain("sf-nav-dropdown");
    expect(shellSurface).toContain("sf-header-cta");
    expect(blockTsx).toContain("HeroCarouselClient");
    expect(blockTsx).toContain("ProductShowcaseFilter");
    expect(rfqTsx).toContain("HeroCarouselClient");
    expect(rfqTsx).toContain("requestType");
    const homeEn = site.pages.find((p) => p.route === "/en")!;
    expect(homeEn.blocks[0].blockType).toBe("HeroMetricsBlock");
    expect(homeEn.blocks[1].blockType).toBe("ProductShowcaseGridBlock");
    expect(existsSync(join(paths.siteDir, "public", "sitemap.xml"))).toBe(true);
  });
});
