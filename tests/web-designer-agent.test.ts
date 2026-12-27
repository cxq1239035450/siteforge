import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  WebDesignArchitectureSchema,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import { buildGoogleFontsHref } from "@siteforge/storefront-ui";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import {
  WEB_DESIGN_ARCHETYPES,
  WEB_DESIGNER_ARTIFACT_FILE,
  applyWebDesignArchitecture,
  architectWebDesign,
} from "../apps/platform/src/lib/web-designer-agent";
import { contrastWithWhite } from "../apps/platform/src/lib/site-designer-skill";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import {
  authenticateAccount,
  createTenantSubAccount,
  deleteTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { POST as architectRoute } from "../apps/platform/src/app/api/admin/designer/architect/route";

const root = mkdtempSync(join(tmpdir(), "sf-web-designer-"));

beforeAll(() => {
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "DesignerAdmin@2026");
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** 构造用于验证不同行业架构差异度的测试企业档案。 */
function makeDossier(kind: "valve" | "laser" | "knitwear"): EnterpriseDossier {
  if (kind === "laser") {
    return EnterpriseDossierSchema.parse({
      tenantId: "demo-laser-arch",
      industry: "industrial",
      brandName: { en: "Lumina Photonics", zh: "光曜激光光电" },
      legalName: "Lumina Photonics Systems Ltd.",
      foundedYear: 2016,
      locales: ["en", "zh"],
      defaultLocale: "en",
      domain: "https://lumina-arch.example",
      contact: { email: "sales@lumina-arch.example", phone: "+86 755 8800 1122", addresses: [] },
      trustSignals: {
        certifications: ["ISO 9001", "CE"],
        factoryMetrics: [
          { key: "power", label: { en: "Max Power", zh: "最大功率" }, value: "30", unit: "kW", verifiedSource: "spec.md#L1" },
          { key: "accuracy", label: { en: "Repeatability", zh: "重复定位精度" }, value: "0.02", unit: "mm", verifiedSource: "spec.md#L2" },
        ],
        clientRegions: ["Germany", "Japan"],
      },
      partnerBrands: [{ name: "Nordic Auto", verifiedSource: "profile.md#L4" }],
      caseStudies: [
        {
          id: "ev-tray",
          title: { en: "EV Battery Tray Welding", zh: "电池托盘高速激光焊" },
          industry: { en: "EV Powertrain", zh: "新能源汽车" },
          summary: { en: "Zero-spatter ring beam welding line.", zh: "环形光斑无飞溅高速焊接产线。" },
          outcome: { en: "Cycle time reduced by 38%.", zh: "焊接节拍缩短 38%。" },
          verifiedSource: "cases.md#L2",
        },
      ],
      testimonials: [
        {
          id: "t1",
          quote: { en: "Consistent beam stability across 24/7 shifts.", zh: "全天候连续班次光束输出极其稳定。" },
          author: "Markus Weber",
          role: { en: "Head of Production", zh: "生产总监" },
          company: "Stuttgart E-Drive",
          verifiedSource: "reviews.md#L1",
        },
      ],
      categories: [{ slug: "fiber-lasers", names: { en: "Fiber Lasers", zh: "光纤激光装备" } }],
      products: [
        {
          slug: "lp-3000",
          sku: "LP-3000",
          categorySlug: "fiber-lasers",
          names: { en: "LP-3000 Fiber Laser Welder", zh: "LP-3000 光纤激光焊接系统" },
          summaries: { en: "High-speed precision fiber laser welding cell.", zh: "高速精密光纤激光焊接工作站。" },
          specs: [{ key: "power", label: { en: "Laser Power", zh: "激光功率" }, value: "6", unit: "kW", verifiedSource: "spec.md#L5" }],
          applications: ["EV Battery", "Aerospace", "Precision Sheet Metal"],
          mediaAssets: [],
          faqs: [
            {
              question: { en: "What is the standard commissioning time?", zh: "标准调试交付周期多久？" },
              answer: { en: "Factory FAT and on-site commissioning complete within 10 working days.", zh: "出厂验收与现场联调通常在 10 个工作日内完成。" },
              verifiedSource: "faq.md#L1",
            },
          ],
        },
      ],
    });
  }
  if (kind === "knitwear") {
    return EnterpriseDossierSchema.parse({
      tenantId: "demo-knit-arch",
      industry: "apparel",
      brandName: { en: "Verve Knitwear", zh: "维沃针织工坊" },
      legalName: "Verve Knitwear Atelier Co., Ltd.",
      foundedYear: 2012,
      locales: ["en", "zh"],
      defaultLocale: "en",
      domain: "https://verve-arch.example",
      contact: { email: "studio@verve-arch.example", phone: "+86 573 8800 3344", addresses: [] },
      trustSignals: {
        certifications: ["OEKO-TEX Standard 100", "GOTS"],
        factoryMetrics: [
          { key: "machines", label: { en: "Stoll Looms", zh: "德国斯托尔横机" }, value: "84", unit: "sets", verifiedSource: "atelier.md#L1" },
          { key: "gauge", label: { en: "Fine Gauge", zh: "精细针型" }, value: "16", unit: "GG", verifiedSource: "atelier.md#L2" },
        ],
        clientRegions: ["Denmark", "France"],
      },
      stories: [
        {
          id: "yarn-craft",
          title: { en: "Inner Mongolian Cashmere & Zero-Waste Whole-Garment Knitting", zh: "内蒙古羊绒与一线成型零浪费针织工艺" },
          body: { en: "Every silhouette is knitted on 12GG–16GG computerized flat-bed looms with full yarn traceability.", zh: "每款成衣均在 12–16 针电脑横机上一体织造，纱线全程可溯源。" },
          verifiedSource: "story.md#L1",
        },
      ],
      processSteps: [
        { title: { en: "Yarn & Tension Selection", zh: "选纱与密目测试" }, description: { en: "Match fiber count and hand-feel.", zh: "按品牌手感需求匹配支数与色纱。" }, verifiedSource: "proc.md#L1" },
        { title: { en: "First Prototype", zh: "首版样衣织造" }, description: { en: "7-day rapid prototype turn.", zh: "7 天快速完成首版样衣与版型核对。" }, verifiedSource: "proc.md#L2" },
        { title: { en: "Washing & Inspection", zh: "缩绒洗水与检验" }, description: { en: "Piece-by-piece light-table inspection.", zh: "逐件灯台检验确保针路匀整。" }, verifiedSource: "proc.md#L3" },
      ],
      testimonials: [
        {
          id: "t-knit",
          quote: { en: "Remarkable drape and color consistency across every seasonal drop.", zh: "每一季大货的垂坠质感与色牢度始终如一。" },
          author: "Freja Lind",
          role: { en: "Creative Director", zh: "创意总监" },
          company: "Atelier Nord",
          verifiedSource: "reviews.md#L2",
        },
      ],
      categories: [{ slug: "cashmere-knits", names: { en: "Cashmere Knitwear", zh: "羊绒针织系列" } }],
      products: [
        {
          slug: "ribbed-cashmere-crew",
          sku: "VK-101",
          categorySlug: "cashmere-knits",
          names: { en: "14GG Organic Cashmere Crewneck", zh: "14 针有机羊绒圆领毛衣" },
          summaries: { en: "Fine-gauge traceable Mongolian cashmere knit.", zh: "可溯源内蒙古细针羊绒圆领针织衫。" },
          specs: [{ key: "weight", label: { en: "Garment Weight", zh: "成衣克重" }, value: "320", unit: "g", verifiedSource: "spec.md#L1" }],
          attributes: [
            { key: "fabric", label: { en: "Fabric", zh: "面料成分" }, value: { en: "100% Grade-A Cashmere", zh: "100% A级山羊绒" }, verifiedSource: "spec.md#L2" },
            { key: "craft", label: { en: "Craft", zh: "织造工艺" }, value: { en: "14GG Seamless Whole-Garment", zh: "14针一线成型工艺" }, verifiedSource: "spec.md#L3" },
          ],
          applications: ["Luxury Resort", "Autumn/Winter Capsule"],
          mediaAssets: [],
          faqs: [],
        },
      ],
    });
  }
  return EnterpriseDossierSchema.parse({
    tenantId: "demo-valve-arch",
    industry: "industrial",
    brandName: { en: "Atlas Valve", zh: "阿特拉斯工业阀门" },
    legalName: "Atlas Flow Control Co., Ltd.",
    foundedYear: 2004,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: "https://valve-arch.example",
    contact: { email: "sales@valve-arch.example", phone: "+86 577 8800 5566", addresses: [] },
    trustSignals: {
      certifications: ["API 6D", "ISO 15848"],
      factoryMetrics: [
        { key: "pressure", label: { en: "Max Pressure", zh: "最高承压" }, value: "2500", unit: "LB", verifiedSource: "valve.md#L1" },
        { key: "capacity", label: { en: "Annual Output", zh: "年产能" }, value: "120000", unit: "sets", verifiedSource: "valve.md#L2" },
      ],
      clientRegions: ["Middle East", "Europe"],
    },
    resources: [
      {
        id: "api-catalog",
        title: { en: "API 6D Pipeline Valve Technical Catalog", zh: "API 6D 管线阀门工程选型手册" },
        category: "catalog",
        format: "PDF",
        sizeLabel: "8.4 MB",
        href: "/contact",
        verifiedSource: "docs.md#L1",
      },
    ],
    categories: [{ slug: "ball-valves", names: { en: "Trunnion Ball Valves", zh: "固定式球阀系列" } }],
    products: [
      {
        slug: "av-b600",
        sku: "AV-B600",
        categorySlug: "ball-valves",
        names: { en: "Class 600 Trunnion Ball Valve", zh: "600 磅固定式管线球阀" },
        summaries: { en: "Fire-safe API 6D pipeline ball valve.", zh: "符合 API 6D 防火标准的管线固定球阀。" },
        specs: [{ key: "pressure", label: { en: "Pressure Rating", zh: "压力等级" }, value: "600", unit: "LB", verifiedSource: "valve.md#L4" }],
        applications: ["LNG Terminal", "Offshore Platform", "Refinery Pipeline"],
        mediaAssets: [],
        faqs: [
          {
            question: { en: "Are EN 10204 3.1 mill test certificates supplied?", zh: "是否随货提供 EN 10204 3.1 材质证明书？" },
            answer: { en: "Every valve heat number ships with traceable EN 10204 3.1 MTC and hydrotest records.", zh: "每批次阀体均按炉号提供 EN 10204 3.1 材质报告与水压试压记录。" },
            verifiedSource: "valve.md#L9",
          },
        ],
      },
    ],
  });
}

describe("Web Designer Architect Agent", () => {
  it("provides 6 genuinely heterogeneous archetypes with WCAG AA contrast and real font pairings", () => {
    expect(WEB_DESIGN_ARCHETYPES).toHaveLength(6);
    const ids = new Set(WEB_DESIGN_ARCHETYPES.map((a) => a.id));
    const shells = new Set(
      WEB_DESIGN_ARCHETYPES.map(
        (a) => `${a.designTokens.headerLayout}|${a.designTokens.heroVariant}|${a.designTokens.footerLayout}`
      )
    );
    expect(ids.size).toBe(6);
    expect(shells.size).toBe(6);

    for (const spec of WEB_DESIGN_ARCHETYPES) {
      expect(contrastWithWhite(spec.designTokens.primaryColor)).toBeGreaterThanOrEqual(4.5);
      expect(contrastWithWhite(spec.designTokens.accentColor)).toBeGreaterThanOrEqual(4.5);
      expect(spec.typography.heading_font).not.toBe(spec.typography.body_font);
    }
  });

  it("architects completely distinct website skeletons for valve, laser, and knitwear enterprises", async () => {
    const valveArch = await architectWebDesign({ dossier: makeDossier("valve"), variation_index: 0 });
    const laserArch = await architectWebDesign({ dossier: makeDossier("laser"), variation_index: 0 });
    const knitArch = await architectWebDesign({ dossier: makeDossier("knitwear"), variation_index: 0 });

    expect(valveArch.archetype_id).toBe("swiss-technical-monograph");
    expect(laserArch.archetype_id).toBe("obsidian-hardware-showcase");
    expect(knitArch.archetype_id).toBe("kinfolk-textile-atelier");

    // 3 站拥有完全不同的页头、首屏、页脚、表面气质与字体
    expect(new Set([valveArch.design_tokens.headerLayout, laserArch.design_tokens.headerLayout, knitArch.design_tokens.headerLayout]).size).toBe(3);
    expect(new Set([valveArch.design_tokens.heroVariant, laserArch.design_tokens.heroVariant, knitArch.design_tokens.heroVariant]).size).toBe(3);
    expect(new Set([valveArch.design_tokens.footerLayout, laserArch.design_tokens.footerLayout, knitArch.design_tokens.footerLayout]).size).toBe(3);
    expect(new Set([valveArch.design_tokens.surfaceMood, laserArch.design_tokens.surfaceMood, knitArch.design_tokens.surfaceMood]).size).toBe(3);
    expect(new Set([valveArch.typography.heading_font, laserArch.typography.heading_font, knitArch.typography.heading_font]).size).toBe(3);

    // 轮播仅在重工瑞士风开启，暗夜 Bento 与暖调画册保持静帧建筑感
    expect(valveArch.design_tokens.heroCarousel).toBe(true);
    expect(laserArch.design_tokens.heroCarousel).toBe(false);
    expect(knitArch.design_tokens.heroCarousel).toBe(false);

    // 导航各具差异，不再千篇一律塞 7 项
    expect(valveArch.navigation_strategy.enable_faq_page).toBe(true);
    expect(laserArch.navigation_strategy.enable_faq_page).toBe(false);
    expect(knitArch.navigation_strategy.enable_faq_page).toBe(false);
    expect(laserArch.navigation_strategy.nav_preview.length).toBeLessThanOrEqual(4);
    expect(knitArch.navigation_strategy.nav_preview.length).toBeLessThanOrEqual(4);
  });

  it("responds to creative briefs and rotates through all 6 distinct architectures via variation_index", async () => {
    const briefSteered = await architectWebDesign({
      brand_en: "Generic Supply",
      design_brief: "暗夜科技感 Bento 硬件风格，不要轮播",
      variation_index: 0,
    });
    expect(briefSteered.archetype_id).toBe("obsidian-hardware-showcase");
    expect(briefSteered.design_tokens.heroCarousel).toBe(false);

    const rotated = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const proposal = await architectWebDesign({ brand_en: "Nova Works", variation_index: i });
      rotated.add(proposal.archetype_id);
    }
    expect(rotated.size).toBe(6);
  });

  it("preserves bespoke Web Designer architecture, pruned homepage, and rich inner pages through runSiteBuild", async () => {
    const dossier = makeDossier("knitwear");
    const arch = await architectWebDesign({ dossier, variation_index: 0 });
    const baseBlueprint = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });
    applyWebDesignArchitecture(baseBlueprint, arch, dossier);

    const { site } = await runSiteBuild({
      workspaceRoot: root,
      slug: dossier.tenantId,
      mode: "create",
      source: "admin",
      dossier,
      designArchitecture: arch,
      collectReference: async () => ({
        blueprint: baseBlueprint,
        architecture: arch,
        skipped: false,
        summary: arch.concept_name,
      }),
    });

    expect(site.designTokens.headerLayout).toBe("centered-editorial");
    expect(site.designTokens.heroVariant).toBe("editorial-fullbleed");
    expect(site.designTokens.footerLayout).toBe("minimal-editorial");
    expect(site.designTokens.headingFont).toBe("Cormorant Garamond");
    expect(site.designTokens.heroCarousel).toBe(false);

    // FAQ 独立页按设计师构思保持关闭，导航干净克制
    expect(site.pages.some((p) => p.pageType === "faq")).toBe(false);
    expect(site.navigation.en.length).toBe(5); // Home, Products, Fabrics & Craft, About, Contact

    // 首页已精准隐藏冗余区块，但内页（/about, /fabrics-and-craft）保持丰富且配有实景 Hero
    const homeEn = site.pages.find((p) => p.route === "/en");
    expect(homeEn?.blocks.some((b) => b.blockType === "ComparisonMatrixBlock")).toBe(false);
    const aboutEn = site.pages.find((p) => p.route === "/en/about");
    expect(aboutEn?.blocks[0]?.blockType).toBe("HeroMetricsBlock");
    expect(aboutEn?.blocks.some((b) => b.blockType === "FactoryProofGalleryBlock")).toBe(true);
    const craftEn = site.pages.find((p) => p.route === "/en/fabrics-and-craft");
    expect(craftEn?.blocks.some((b) => b.blockType === "MediaStoryBlock")).toBe(true);

    // 落盘设计师简报产物
    const briefFile = join(root, "workspaces", dossier.tenantId, "dossier", "artifacts", WEB_DESIGNER_ARTIFACT_FILE);
    expect(existsSync(briefFile)).toBe(true);
    expect(WebDesignArchitectureSchema.parse(JSON.parse(readFileSync(briefFile, "utf8"))).archetype_id).toBe(
      "kinfolk-textile-atelier"
    );
  });

  it("enforces admin-only session authentication on POST /api/admin/designer/architect", async () => {
    const unauth = await architectRoute(
      new Request("http://localhost:3111/api/admin/designer/architect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand_en: "Test" }),
      }) as never
    );
    expect(unauth.status).toBe(401);

    const tenant = createTenantSubAccount({
      username: `designer_tenant_${Date.now()}`,
      display_name: "普通租户",
      password: "TenantOnly#2026",
      assigned_sites: [],
    });
    try {
      const tenantToken = authenticateAccount(tenant.username, "TenantOnly#2026").access_token;
      const forbidden = await architectRoute(
        new Request("http://localhost:3111/api/admin/designer/architect", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${tenantToken}`,
          },
          body: JSON.stringify({ brand_en: "Test" }),
        }) as never
      );
      expect(forbidden.status).toBe(403);
    } finally {
      deleteTenantSubAccount(tenant.id);
    }

    const adminToken = authenticateAccount("admin", "DesignerAdmin@2026").access_token;
    const okRes = await architectRoute(
      new Request("http://localhost:3111/api/admin/designer/architect", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          brand_en: "Verve Atelier",
          industry: "apparel",
          design_brief: "静奢杂志画册风",
          variation_index: 0,
        }),
      }) as never
    );
    expect(okRes.status).toBe(200);
    const payload = (await okRes.json()) as { code: number; data: unknown };
    expect(payload.code).toBe(0);
    expect(WebDesignArchitectureSchema.parse(payload.data).archetype_id).toBe("kinfolk-textile-atelier");
  });

  it("builds real Google Fonts CSS2 URLs with Latin display, monospace, and CJK pairings", () => {
    const editorialZh = buildGoogleFontsHref(
      { headingFont: "Cormorant Garamond", bodyFont: "Source Sans 3", typographyMood: "editorial-serif" },
      "zh"
    );
    expect(editorialZh).toContain("Cormorant+Garamond");
    expect(editorialZh).toContain("Noto+Serif+SC");

    const darkTechEn = buildGoogleFontsHref(
      { headingFont: "Sora", bodyFont: "Inter", surfaceMood: "dark-tech" },
      "en"
    );
    expect(darkTechEn).toContain("Sora");
    expect(darkTechEn).toContain("JetBrains+Mono");

    const industrialZh = buildGoogleFontsHref(
      { headingFont: "Space Grotesk", bodyFont: "Inter", surfaceMood: "industrial-grid" },
      "zh"
    );
    expect(industrialZh).toContain("Space+Grotesk");
    expect(industrialZh).toContain("IBM+Plex+Mono");
    expect(industrialZh).toContain("Noto+Sans+SC");
  });
});
