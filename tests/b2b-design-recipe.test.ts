/**
 * @file B2B 外贸设计技能配方引擎、路线 B Forge 升级与外贸信任就绪度单元测试
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  BuildReadinessSchema,
  EnterpriseDossierSchema,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import {
  ForgeSitePlanSchema,
  PLAN_JSON_SCHEMA,
  buildPlanPrompt,
  buildRound1Prompt,
  buildRound2Prompt,
  evaluateBuildReadiness,
  findSiteForgeRoot,
  resolveB2bDesignSkillRecipe,
  summarizeDossierForPrompt,
  type ForgeSitePlan,
} from "@siteforge/generator";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

/** 构造用于多赛道与信任资产验证的标准企业档案夹具。 */
function makeDossier(overrides: Partial<EnterpriseDossier> = {}): EnterpriseDossier {
  return EnterpriseDossierSchema.parse({
    tenantId: "demo-export-mfg",
    industry: "industrial",
    brandName: { zh: "远景精密制造", en: "Horizon Precision Mfg" },
    legalName: "Horizon Precision Manufacturing Co., Ltd.",
    foundedYear: 2012,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: "https://horizon-mfg.example.com",
    customHostnames: [],
    heroMedia: {
      path: "/media/hero-plant.jpg",
      alt: { en: "Factory floor", zh: "工厂实景" },
      width: 1600,
      height: 900,
      isHero: true,
      verifiedSource: "brochure.pdf#p1",
    },
    factoryMedia: [
      {
        path: "/media/workshop-01.jpg",
        alt: { en: "CNC workshop", zh: "加工车间" },
        width: 1600,
        height: 1067,
        isHero: false,
        verifiedSource: "brochure.pdf#p2",
      },
    ],
    companyProfile: {
      summary: {
        en: "Precision industrial manufacturer serving global OEM buyers.",
        zh: "服务全球外贸买家的精密工业制造源头工厂。",
      },
      verifiedSource: "profile.pdf#p1",
    },
    contact: {
      email: "sales@horizon-mfg.example.com",
      phone: "+86-592-5550100",
      addresses: [
        {
          label: "Factory HQ",
          countryCode: "CN",
          fullAddress: { en: "No. 88 Industrial Park, Xiamen, China", zh: "中国厦门工业园88号" },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "CE"],
      clientRegions: ["Germany", "United States", "Japan"],
      factoryMetrics: [
        {
          key: "plant-area",
          label: { en: "Plant Area", zh: "厂房面积" },
          value: "18,000",
          unit: "m²",
          verifiedSource: "profile.pdf#p2",
        },
      ],
    },
    partnerBrands: [
      { name: "Bosch Rexroth", verifiedSource: "deck.pdf#p4" },
      { name: "Siemens Mobility", verifiedSource: "deck.pdf#p4" },
    ],
    resources: [
      {
        id: "main-catalog-2026",
        title: { en: "2026 Master Product Catalog", zh: "2026 主产品电子目录" },
        category: "catalog",
        format: "PDF",
        sizeLabel: "6.4 MB",
        href: "/media/horizon-catalog-2026.pdf",
        description: { en: "Complete dimensional drawings and selection tables.", zh: "完整尺寸图与选型表。" },
        verifiedSource: "catalog.pdf#p1",
      },
      {
        id: "iso-9001-cert",
        title: { en: "ISO 9001:2015 Quality Certificate", zh: "ISO 9001:2015 质量体系证书" },
        category: "certificate",
        format: "PDF",
        href: "/media/iso-9001-certificate.pdf",
        verifiedSource: "iso.pdf#p1",
      },
    ],
    caseStudies: [
      {
        id: "eu-grid-substation",
        title: { en: "European Substation Retrofit", zh: "欧洲变电站改造项目" },
        industry: { en: "Power & Energy", zh: "电力能源" },
        summary: { en: "Delivered 420 custom units within 6 weeks.", zh: "6周内交付420台定制机组。" },
        outcome: { en: "Reduced installation commissioning time by 28%.", zh: "现场调试工期缩短28%。" },
        metrics: [{ label: { en: "On-time Delivery", zh: "准时交付率" }, value: "99.6%" }],
        verifiedSource: "cases.pdf#p3",
      },
    ],
    testimonials: [
      {
        id: "buyer-de-01",
        quote: { en: "Consistent dimensional repeatability across five repeat orders.", zh: "连续五批复购尺寸一致性稳定。" },
        author: "Markus Weber",
        role: { en: "VP of Procurement", zh: "采购副总裁" },
        company: "Nordic Flow GmbH",
        region: "Germany",
        verifiedSource: "reviews.pdf#p1",
      },
    ],
    stories: [
      {
        id: "in-house-cmm-lab",
        eyebrow: { en: "QUALITY LAB", zh: "计量实验室" },
        title: { en: "100% CMM Dimensional Inspection", zh: "全检三坐标尺寸计量" },
        body: { en: "Every production lot undergoes automated coordinate metrology.", zh: "每批次产品出厂前执行自动化三坐标检测。" },
        verifiedSource: "quality.pdf#p2",
      },
    ],
    categories: [
      { slug: "core-series", names: { en: "Core Series", zh: "核心系列" } },
    ],
    products: [
      {
        slug: "hx-100",
        sku: "HX-100",
        categorySlug: "core-series",
        names: { en: "HX-100 Industrial Transmitter", zh: "HX-100 工业变送器" },
        summaries: { en: "High-stability pressure module.", zh: "高稳定性工业压力测量模块。" },
        specs: [
          {
            key: "accuracy",
            label: { en: "Accuracy", zh: "精度" },
            value: "0.075",
            unit: "%FS",
            verifiedSource: "datasheet.pdf#p2",
          },
        ],
        applications: ["Oil & Gas", "Water Treatment"],
        mediaAssets: [
          {
            path: "/media/hx-100.jpg",
            alt: { en: "HX-100 photo", zh: "HX-100 实拍" },
            width: 1200,
            height: 900,
            isHero: false,
            verifiedSource: "datasheet.pdf#p1",
          },
        ],
        faqs: [],
      },
    ],
    ...overrides,
  });
}

/** 构造存量旧版 forge-plan.json（不含本次新增字段）用于向后兼容验证。 */
function makeLegacyPlan() {
  const localized = { zh: "精密制造方案", en: "Precision Manufacturing" };
  return {
    brandPositioning: localized,
    heroHeadline: { zh: "高精度工业传感与流体控制", en: "Precision Industrial Transmitters & Controls" },
    heroSubheadline: { zh: "源头工厂直供全球工程项目", en: "Direct factory supply for global projects" },
    designSystem: {
      aesthetic: "clean industrial precision",
      primaryHex: "#0F3D6E",
      accentHex: "#D97706",
      surfaceHex: "#FFFFFF",
      canvasHex: "#F5F7FA",
      inkHex: "#111827",
      headingStyle: "geometric sans",
    },
    navigation: [
      { key: "home", label: { zh: "首页", en: "Home" }, hrefSuffix: "", children: [] },
      {
        key: "products",
        label: { zh: "产品系列", en: "Products" },
        hrefSuffix: "/categories/core-series",
        children: [{ label: { zh: "核心系列", en: "Core Series" }, hrefSuffix: "/categories/core-series" }],
      },
      { key: "about", label: { zh: "制造实力", en: "Factory" }, hrefSuffix: "/about", children: [] },
      { key: "contact", label: { zh: "获取报价", en: "Contact" }, hrefSuffix: "/contact", children: [] },
    ],
    customPages: [
      {
        slug: "solutions",
        title: { zh: "行业方案", en: "Solutions" },
        subtitle: { zh: "覆盖严苛工业工况", en: "Built for harsh field environments" },
        sections: ["scenarios", "specs"],
      },
    ],
    homeSections: ["hero", "trust", "products", "scenarios", "factory", "inquiry"],
  };
}

describe("B2B 设计技能配方引擎（resolveB2bDesignSkillRecipe）", () => {
  const repoRoot = findSiteForgeRoot();

  it("4 大外贸赛道准确匹配原型、转化语气、技能组合与首屏防遮挡策略", () => {
    const oem = resolveB2bDesignSkillRecipe(makeDossier({ subVertical: "cnc-machining" }), {
      workspaceRoot: repoRoot,
    });
    expect(oem.archetype).toBe("oem-factory");
    expect(oem.conversionTone).toBe("direct-quote");
    expect(oem.skills).toEqual(["corporate", "clean", "bento"]);
    expect(oem.benchmarkRef).toContain("Fictiv");
    expect(oem.heroOverlayStrategy).toBe("dark-scrim");
    expect(oem.homepageProductLimit).toEqual({ min: 3, max: 6 });

    const equip = resolveB2bDesignSkillRecipe(makeDossier({ subVertical: "new-energy-bess" }), {
      workspaceRoot: repoRoot,
    });
    expect(equip.archetype).toBe("industrial-equipment");
    expect(equip.conversionTone).toBe("consultative-authority");
    expect(equip.skills).toEqual(["premium", "spacious", "impeccable"]);
    expect(equip.benchmarkRef).toContain("Formlabs");
    expect(equip.benchmarkRef).toContain("Kempower");
    expect(equip.heroOverlayStrategy).toBe("frosted-card");

    const arch = resolveB2bDesignSkillRecipe(makeDossier({ subVertical: "architectural-materials" }), {
      workspaceRoot: repoRoot,
    });
    expect(arch.archetype).toBe("architectural-editorial");
    expect(arch.conversionTone).toBe("consultative-authority");
    expect(arch.skills).toEqual(["editorial", "refined", "glassmorphism"]);
    expect(arch.benchmarkRef).toContain("Deltalight");
    expect(arch.heroOverlayStrategy).toBe("dark-scrim");

    const light = resolveB2bDesignSkillRecipe(makeDossier({ subVertical: "packaging-oem" }), {
      workspaceRoot: repoRoot,
    });
    expect(light.archetype).toBe("light-custom-b2b");
    expect(light.conversionTone).toBe("dual-funnel");
    expect(light.skills).toEqual(["contemporary", "clean", "bento"]);
    expect(light.benchmarkRef).toContain("Packhelp");
    expect(light.heroOverlayStrategy).toBe("split-clean");

    // options.subVertical 优先覆盖 dossier.subVertical，且支持 CopySubVertical 特有标识
    const override = resolveB2bDesignSkillRecipe(makeDossier({ subVertical: "cnc-machining" }), {
      workspaceRoot: repoRoot,
      subVertical: "knitwear-atelier",
    });
    expect(override.archetype).toBe("architectural-editorial");
  });

  it("真实读取本地 .agents/skills/*/DESIGN.md 与 SKILL.md 并输出精简规则摘要", () => {
    const oem = resolveB2bDesignSkillRecipe(makeDossier({ subVertical: "valve-fluid" }), {
      workspaceRoot: repoRoot,
    });
    expect(oem.skillExcerpts).toHaveLength(3);
    const corporate = oem.skillExcerpts.find((e) => e.skill === "corporate");
    expect(corporate).toBeDefined();
    expect(corporate?.colorRule).toContain("#3B82F6");
    expect(corporate?.spacingRule).toContain("8pt baseline grid");
    expect(corporate?.doRules).toContain("prefer semantic tokens over raw values");
    expect(corporate?.dontRules).toContain("avoid mixing multiple visual metaphors");

    const equip = resolveB2bDesignSkillRecipe(makeDossier({ subVertical: "laser-photonics" }), {
      workspaceRoot: repoRoot,
    });
    const impeccable = equip.skillExcerpts.find((e) => e.skill === "impeccable");
    expect(impeccable?.colorRule).toContain("#CC8800");
    expect(impeccable?.spacingRule).toContain("4/8/12/16/24/32");

    // promptSummary 覆盖 5 大分水岭、冷底暖点工业色板与一屏一形态（Anti-Card-Wall）5 类异构容器，并严控上下文长度
    expect(oem.paletteGuidance).toBeDefined();
    expect(oem.paletteGuidance?.darkChassisHexes).toContain("#102C3C");
    expect(oem.paletteGuidance?.darkChassisHexes).toContain("#0D2533");
    expect(oem.paletteGuidance?.neutralSurfaceHexes).toEqual(["#FFFFFF", "#F1F4F5", "#F3F7F9"]);
    expect(oem.paletteGuidance?.primaryAccentHexes).toContain("#D94932");
    expect(oem.paletteGuidance?.primaryAccentHexes).toContain("#EA580C");
    expect(oem.paletteGuidance?.subtleSupportHex).toBe("#17668B");
    expect(oem.paletteGuidance?.antiPattern).toContain("深蓝+亮蓝+浅蓝底+浅蓝标签");

    expect(oem.promptSummary).toContain("60/30/10");
    expect(oem.promptSummary).toContain("冷底盘 × 暖/高反差焦点色");
    expect(oem.promptSummary).toContain("#102C3C/#0D2533");
    expect(oem.promptSummary).toContain("#D94932");
    expect(oem.promptSummary).toContain("#17668B");
    expect(oem.promptSummary).toContain("深蓝+亮蓝+浅蓝底+浅蓝标签");
    expect(oem.promptSummary).toContain("一屏一形态（Anti-Card-Wall）");
    expect(oem.promptSummary).toContain("5 类异构容器");
    expect(oem.promptSummary).toContain("Master-Detail");
    expect(oem.promptSummary).toContain("8pt");
    expect(oem.promptSummary).toContain("WCAG AA");
    expect(oem.promptSummary).toContain("#C13922");
    expect(oem.promptSummary).toContain("Learn More");
    expect(oem.promptSummary.length).toBeGreaterThanOrEqual(450);
    expect(oem.promptSummary.length).toBeLessThanOrEqual(1250);
  });

  it("技能目录不存在时优雅降级为内置规范且不抛出异常", () => {
    const emptyDir = mkdtempSync(join(tmpdir(), "sf-no-skills-"));
    tempDirs.push(emptyDir);

    const recipe = resolveB2bDesignSkillRecipe(makeDossier({ subVertical: "activewear-odm" }), {
      workspaceRoot: emptyDir,
    });
    expect(recipe.archetype).toBe("light-custom-b2b");
    expect(recipe.skillExcerpts).toHaveLength(3);
    for (const excerpt of recipe.skillExcerpts) {
      expect(excerpt.colorRule.length).toBeGreaterThan(5);
      expect(excerpt.spacingRule.length).toBeGreaterThan(5);
      expect(excerpt.doRules.length).toBeGreaterThan(0);
      expect(excerpt.dontRules.length).toBeGreaterThan(0);
    }
    expect(recipe.promptSummary).toContain("Packhelp");
  });
});

describe("路线 B Code-Forge 档案摘要、Plan 契约兼容与 8 段式 Prompt 升级", () => {
  const repoRoot = findSiteForgeRoot();

  it("summarizeDossierForPrompt 完整保留 resources / caseStudies / partnerBrands / testimonials / stories", () => {
    const dossier = makeDossier();
    const summary = summarizeDossierForPrompt(dossier);

    expect(summary.resources).toHaveLength(2);
    expect(summary.resources[0]).toMatchObject({
      id: "main-catalog-2026",
      category: "catalog",
      format: "PDF",
      href: "/media/horizon-catalog-2026.pdf",
      title: { en: "2026 Master Product Catalog", zh: "2026 主产品电子目录" },
    });
    expect(summary.caseStudies).toHaveLength(1);
    expect(summary.caseStudies[0]).toMatchObject({
      id: "eu-grid-substation",
      industry: { en: "Power & Energy", zh: "电力能源" },
      outcome: { en: "Reduced installation commissioning time by 28%.", zh: "现场调试工期缩短28%。" },
    });
    expect(summary.caseStudies[0].metrics?.[0]?.value).toBe("99.6%");
    expect(summary.partnerBrands.map((b) => b.name)).toEqual(["Bosch Rexroth", "Siemens Mobility"]);
    expect(summary.testimonials).toHaveLength(1);
    expect(summary.testimonials[0].company).toBe("Nordic Flow GmbH");
    expect(summary.stories).toHaveLength(1);
    expect(summary.stories[0].id).toBe("in-house-cmm-lab");
    expect(summary.certifications).toEqual(["ISO 9001:2015", "CE"]);
    expect(summary.clientRegions).toEqual(["Germany", "United States", "Japan"]);
  });

  it("ForgeSitePlanSchema 100% 向后兼容存量 forge-plan.json，并严格校验新增 B2B 规划字段", () => {
    const legacy = makeLegacyPlan();
    const parsedLegacy = ForgeSitePlanSchema.safeParse(legacy);
    expect(parsedLegacy.success).toBe(true);

    const upgraded: ForgeSitePlan = ForgeSitePlanSchema.parse({
      ...legacy,
      archetype: "industrial-equipment",
      conversionTone: "consultative-authority",
      designSkills: ["premium", "spacious", "impeccable"],
      heroOverlayStrategy: "frosted-card",
      featuredProductSlugs: ["hx-100", "hx-200", "hx-300"],
      designSystem: {
        ...legacy.designSystem,
        singleAccentHex: "#D97706",
      },
    });
    expect(upgraded.archetype).toBe("industrial-equipment");
    expect(upgraded.featuredProductSlugs).toEqual(["hx-100", "hx-200", "hx-300"]);
    expect(upgraded.designSystem.singleAccentHex).toBe("#D97706");

    // 少于 3 款产品时结构化输出可返回 null，自动归一化为 undefined
    const parsedNullable = ForgeSitePlanSchema.parse({
      ...legacy,
      featuredProductSlugs: null,
    });
    expect(parsedNullable.featuredProductSlugs).toBeUndefined();

    // featuredProductSlugs 必须限定 3-6 项，越界拒绝
    expect(
      ForgeSitePlanSchema.safeParse({ ...legacy, featuredProductSlugs: ["hx-100", "hx-200"] }).success
    ).toBe(false);
    expect(
      ForgeSitePlanSchema.safeParse({
        ...legacy,
        featuredProductSlugs: ["p-1", "p-2", "p-3", "p-4", "p-5", "p-6", "p-7"],
      }).success
    ).toBe(false);
    expect(
      ForgeSitePlanSchema.safeParse({
        ...legacy,
        designSystem: { ...legacy.designSystem, singleAccentHex: "not-a-hex" },
      }).success
    ).toBe(false);

    // PLAN_JSON_SCHEMA 同步暴露新增规划属性
    expect(PLAN_JSON_SCHEMA.properties).toHaveProperty("archetype");
    expect(PLAN_JSON_SCHEMA.properties).toHaveProperty("conversionTone");
    expect(PLAN_JSON_SCHEMA.properties).toHaveProperty("designSkills");
    expect(PLAN_JSON_SCHEMA.properties).toHaveProperty("heroOverlayStrategy");
    expect(PLAN_JSON_SCHEMA.properties).toHaveProperty("featuredProductSlugs");
    expect(PLAN_JSON_SCHEMA.properties.designSystem.properties).toHaveProperty("singleAccentHex");
  });

  it("buildPlanPrompt / buildRound1Prompt / buildRound2Prompt 按行业分流：valve-fluid 保留重工深海蓝，new-energy-bess 切换森林绿配方", () => {
    const valveDossier = makeDossier({ subVertical: "valve-fluid" });
    const valvePlan = ForgeSitePlanSchema.parse({
      ...makeLegacyPlan(),
      archetype: "oem-factory",
      conversionTone: "direct-quote",
      designSkills: ["corporate", "clean", "bento"],
      heroOverlayStrategy: "dark-scrim",
      featuredProductSlugs: ["hx-100", "hx-200", "hx-300"],
      designSystem: {
        ...makeLegacyPlan().designSystem,
        primaryHex: "#102C3C",
        accentHex: "#C13922",
        singleAccentHex: "#C13922",
      },
    });

    const valvePlanPrompt = buildPlanPrompt(valveDossier, { workspaceRoot: repoRoot });
    expect(valvePlanPrompt).toContain("B2B外贸设计技能配方");
    expect(valvePlanPrompt).toContain("industrial-heavy");
    expect(valvePlanPrompt).toContain("horizon-catalog-2026.pdf");
    expect(valvePlanPrompt).toContain("Bosch Rexroth");
    expect(valvePlanPrompt).toContain("Become a Reseller");
    expect(valvePlanPrompt).toContain("双层外贸工业权威页头");
    expect(valvePlanPrompt).toContain("42%/58%");
    expect(valvePlanPrompt).toContain("一屏一形态 Anti-Card-Wall");
    expect(valvePlanPrompt).toContain("6,200–7,400px");
    expect(valvePlanPrompt).toContain("Master-Detail Dossier");

    const valveRound1 = buildRound1Prompt(valveDossier, valvePlan, { workspaceRoot: repoRoot });
    expect(valveRound1).toContain("B2B外贸设计技能配方");
    expect(valveRound1).toContain("DESIGN.md");
    expect(valveRound1).toContain("3–6");
    expect(valveRound1).toContain("requestType");
    expect(valveRound1).toContain("reseller-distributor");
    expect(valveRound1).toContain("Become a Reseller");
    expect(valveRound1).toContain("Learn More");
    expect(valveRound1).toContain("eu-grid-substation");
    expect(valveRound1).toContain("112–128px");
    expect(valveRound1).toContain("#0D2533");
    expect(valveRound1).toContain("BRAND | SUB");
    expect(valveRound1).toContain("未安装 Tailwind CSS");
    expect(valveRound1).toContain("严禁在 `src/app/globals.css` 写入 `@tailwind` 指令");
    expect(valveRound1).toContain("min-width: 44px; min-height: 44px;");
    expect(valveRound1).toContain("white-space: nowrap; overflow: hidden;");
    expect(valveRound1).toContain("grid-template-columns: 1fr 2fr;");
    expect(valveRound1).toContain("个国家/地区");
    expect(valveRound1).toContain("严禁生成悬浮底栏胶囊导航");
    expect(valveRound1).toContain("rgba(8,27,39,0.92)");
    expect(valveRound1).toContain("rgba(8,27,39,0.12)");
    expect(valveRound1).toContain("无框 4 列细竖线分隔大数字条");
    expect(valveRound1).toContain("border-radius: 0");
    expect(valveRound1).toContain("#F7F9FA");
    expect(valveRound1).toContain("左小图右规格紧凑横排");
    expect(valveRound1).toContain("width: 100px; height: 100px; flex-shrink: 0; align-self: start; overflow: hidden;");
    expect(valveRound1).toContain("align-items: stretch");
    expect(valveRound1).toContain("CaseStudyDossier");
    expect(valveRound1).toContain("background: #183C52;");
    expect(valveRound1).toContain("src/components/ProductShowcaseTabs.tsx");
    expect(valveRound1).toContain("1.1fr : 1fr");
    expect(valveRound1).toContain("严禁包白框卡片");
    expect(valveRound1).toContain("50/50 非对称分栏");
    expect(valveRound1).toContain("border-radius: 8px");
    expect(valveRound1).toContain("#102C3C");
    expect(valveRound1).toContain("#0C2330");
    expect(valveRound1).toContain("2fr : 1fr");
    // 严防在无 Tailwind 底座中回流 Tailwind 任意值工具类诱导误写 @tailwind
    expect(valveRound1).not.toMatch(/\b(?:min-w-\[|w-\[100px\]|bg-\[#|lg:grid-cols-\[|aspect-\[)/);

    const valveRound2 = buildRound2Prompt(valveDossier, valvePlan, { workspaceRoot: repoRoot });
    expect(valveRound2).toContain("B2B外贸设计技能配方");
    expect(valveRound2).toContain("未安装 Tailwind CSS");
    expect(valveRound2).toContain("严禁写 `@tailwind` 指令");
    expect(valveRound2).toContain("dossier.resources");
    expect(valveRound2).toContain("intent=reseller");
    expect(valveRound2).toContain("工程工作台");
    expect(valveRound2).toContain("仅 2 个最关键规格锚点");
    expect(valveRound2).toContain("2fr : 1fr");
    expect(valveRound2).toContain("position: sticky");
    expect(valveRound2).toContain("#F3F7F9");
    expect(valveRound2).toContain("严禁将 `verifiedSource` 原始内部文件名");
    expect(valveRound2).toContain("max-height: 220px;");
    expect(valveRound2).toContain("width: 100px; height: 100px; flex-shrink: 0; align-self: start; overflow: hidden;");
    expect(valveRound2).toContain("grid-template-columns: 1.25fr 1fr;");
    expect(valveRound2).toContain("min-height: 44px;");
    expect(valveRound2).toContain("严禁混入额外亮蓝");
    expect(valveRound2).not.toMatch(/\b(?:min-h-\[|w-\[100px\]|max-h-\[|lg:grid-cols-\[|aspect-\[)/);

    // 新能源赛道（new-energy-bess）切换至 green-energy-tech 森林绿配方，严禁泄露重工阀门 #102C3C
    const energyDossier = makeDossier({ subVertical: "new-energy-bess" });
    const energyPlan = ForgeSitePlanSchema.parse({
      ...makeLegacyPlan(),
      archetype: "industrial-equipment",
      conversionTone: "consultative-authority",
      designSkills: ["premium", "spacious", "impeccable"],
      heroOverlayStrategy: "frosted-card",
      featuredProductSlugs: ["hx-100", "hx-200", "hx-300"],
      designSystem: {
        ...makeLegacyPlan().designSystem,
        primaryHex: "#063729",
        accentHex: "#B45309",
        singleAccentHex: "#B45309",
        canvasHex: "#F2F8F5",
        inkHex: "#0A241C",
      },
    });
    const energyPlanPrompt = buildPlanPrompt(energyDossier, { workspaceRoot: repoRoot });
    const energyRound1 = buildRound1Prompt(energyDossier, energyPlan, { workspaceRoot: repoRoot });
    const energyRound2 = buildRound2Prompt(energyDossier, energyPlan, { workspaceRoot: repoRoot });

    expect(energyPlanPrompt).toContain("green-energy-tech");
    expect(energyPlanPrompt).toContain("premium + spacious + impeccable");
    expect(energyPlanPrompt).toContain("#063729");
    expect(energyPlanPrompt).toContain("#B45309");
    expect(energyPlanPrompt).not.toContain("#102C3C");
    expect(energyRound1).toContain("#063729");
    expect(energyRound1).toContain("#F2F8F5");
    expect(energyRound1).not.toContain("#102C3C");
    expect(energyRound1).not.toContain("#0D2533");
    expect(energyRound2).toContain("#063729");
    expect(energyRound2).not.toContain("#102C3C");
  });
});

describe("B2B 外贸信任弹药非阻塞就绪度检查（readiness.ts）", () => {
  it("缺失外贸资源、认证/案例与出口区域/合作品牌时仅输出 advisory 建议，不改变阻断与可发布判定", () => {
    const bareDossier = makeDossier({
      resources: [],
      caseStudies: [],
      partnerBrands: [],
      trustSignals: {
        certifications: [],
        clientRegions: [],
        factoryMetrics: [
          {
            key: "plant-area",
            label: { en: "Plant Area", zh: "厂房面积" },
            value: "18,000",
            unit: "m²",
            verifiedSource: "profile.pdf#p2",
          },
        ],
      },
    });

    const readiness = BuildReadinessSchema.parse(evaluateBuildReadiness(bareDossier));
    expect(readiness.can_build_release).toBe(true);
    const byCode = new Map(readiness.gaps.map((g) => [g.code, g]));

    for (const code of [
      "export_resources_downloadable",
      "export_certs_or_cases",
      "export_regions_or_brands",
    ]) {
      const gap = byCode.get(code);
      expect(gap, `缺少检查项 ${code}`).toBeDefined();
      expect(gap?.severity).toBe("advisory");
      expect(gap?.page).toBeTruthy();
      expect(gap?.slot).toBeTruthy();
    }

    // 仅缺 resources 时（核心产品/联系方式/认证/指标齐全），状态仍保持 ready 不被降级
    const onlyMissingResources = makeDossier({ resources: [] });
    const readyResult = BuildReadinessSchema.parse(evaluateBuildReadiness(onlyMissingResources));
    expect(readyResult.status).toBe("ready");
    expect(readyResult.can_build_release).toBe(true);
    expect(readyResult.gaps.some((g) => g.code === "export_resources_downloadable")).toBe(true);
    expect(readyResult.gaps.some((g) => g.code === "export_certs_or_cases")).toBe(false);
    expect(readyResult.gaps.some((g) => g.code === "export_regions_or_brands")).toBe(false);
  });

  it("外贸信任弹药齐全时不产生误报，且保留零产品/零联系方式硬阻断", () => {
    const full = makeDossier();
    const readiness = BuildReadinessSchema.parse(evaluateBuildReadiness(full));
    expect(readiness.status).toBe("ready");
    expect(readiness.gaps.some((g) => g.code.startsWith("export_"))).toBe(false);

    const noContact = makeDossier({
      contact: { email: "", phone: "", addresses: [] },
    });
    const blocked = BuildReadinessSchema.parse(evaluateBuildReadiness(noContact));
    expect(blocked.status).toBe("not-ready");
    expect(blocked.can_build_release).toBe(false);
    expect(blocked.gaps.some((g) => g.code === "contact-missing" && g.severity === "blocker")).toBe(
      true
    );
  });
});
