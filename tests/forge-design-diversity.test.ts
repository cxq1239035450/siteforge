/**
 * @file 路线 B 跨行业视觉分化（DESIGN.md 驱动）与 AGY 上下文预算提升单测
 * @description 验证 6 大行业视觉配方产出完全分化的色板/圆角/首屏/版式，无 `#102C3C` 跨行业泄露，
 * 验证 Stage 1 写出工作区 `DESIGN.md` 且 Round 1/2 动态读取，并验证 AGY 精修提示词不再在 3,800 字符截断多产品目录。
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import {
  FORGE_DESIGN_DOC_FILE,
  FORGE_DESIGN_RECIPES,
  readForgeDesignMarkdown,
  renderForgeDesignMarkdown,
  resolveForgeDesignRecipe,
  writeForgeDesignMarkdown,
  type ForgeDesignRecipeId,
} from "../packages/generator/src/forge-design-recipes";
import {
  ForgeSitePlanSchema,
  buildPlanPrompt,
  buildRound1Prompt,
  buildRound2Prompt,
  forgeCustomSite,
} from "../packages/generator/src/code-forge";
import { resolveTenantWorkspacePaths } from "../packages/generator/src/workspace-layout";
import * as agyCli from "../packages/adapters/src/agy-cli";
import * as agyForge from "../packages/adapters/src/agy-forge";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@siteforge/adapters/src/agent")>();
  return {
    ...actual,
    getAgentStatus: agentMock.getAgentStatus,
    runAgentTask: agentMock.runAgentTask,
  };
});

import {
  SKILL_BUNDLE_CHAR_LIMITS,
  SKILL_SNAPSHOT_CHAR_LIMITS,
  forgeStorefront,
} from "../apps/platform/src/lib/site-designer-skill";
import { IngestorEngine } from "@siteforge/ingestor";

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

/** 构造可按行业/细分赛道与产品数量定制的测试企业档案。 */
function makeIndustryDossier(params: {
  tenantId: string;
  industry: "industrial" | "apparel" | "components" | "general";
  subVertical?: string;
  brandEn: string;
  brandZh: string;
  summaryEn: string;
  categorySlug: string;
  categoryEn: string;
  productNameEn: string;
  productSummaryEn: string;
  productCount?: number;
}): EnterpriseDossier {
  const count = params.productCount ?? 3;
  const products = Array.from({ length: count }, (_, idx) => {
    const n = idx + 1;
    const sku = `SKU-${String(n).padStart(3, "0")}`;
    return {
      slug: `${params.categorySlug}-item-${n}`,
      sku,
      categorySlug: params.categorySlug,
      names: {
        en: `${params.productNameEn} ${sku}`,
        zh: `${params.brandZh} ${sku}`,
      },
      summaries: {
        en: `${params.productSummaryEn} — engineered batch model ${sku} for global B2B sourcing and technical qualification.`,
        zh: `${params.brandZh} 面向外贸采购的核验型号 ${sku}。`,
      },
      specs: [
        {
          key: "spec-1",
          label: { en: "Core Spec", zh: "核心参数" },
          value: `${100 + n}`,
          unit: "mm",
          verifiedSource: `catalog.pdf#p${n}`,
        },
        {
          key: "spec-2",
          label: { en: "Tolerance", zh: "公差等级" },
          value: `±0.0${n}`,
          unit: "mm",
          verifiedSource: `catalog.pdf#p${n}`,
        },
      ],
      applications: [`Application ${n}`],
      mediaAssets: [
        {
          path: `/media/item-${n}.jpg`,
          alt: { en: `${params.productNameEn} ${n}`, zh: `${params.brandZh} ${n}` },
          width: 1200,
          height: 900,
          isHero: n === 1,
          provenance: "original" as const,
          verifiedSource: `catalog.pdf#img${n}`,
        },
      ],
      faqs: [],
    };
  });

  return EnterpriseDossierSchema.parse({
    tenantId: params.tenantId,
    industry: params.industry,
    ...(params.subVertical ? { subVertical: params.subVertical } : {}),
    brandName: { en: params.brandEn, zh: params.brandZh },
    legalName: `${params.brandEn} Co., Ltd.`,
    foundedYear: 2014,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: `https://${params.tenantId}.example.com`,
    customHostnames: [],
    heroMedia: {
      path: "/media/hero.jpg",
      alt: { en: `${params.brandEn} hero`, zh: `${params.brandZh} 主图` },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "original",
      verifiedSource: "brochure.pdf#p1",
    },
    companyProfile: {
      summary: { en: params.summaryEn, zh: `${params.brandZh} 源头制造工厂。` },
      verifiedSource: "profile.pdf#p1",
    },
    contact: {
      email: `rfq@${params.tenantId}.example.com`,
      phone: "+86-574-8800-1000",
      addresses: [
        {
          label: "HQ",
          countryCode: "CN",
          fullAddress: { en: "No. 18 Industrial Road, Ningbo, China", zh: "中国宁波工业路18号" },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015"],
      clientRegions: ["Germany", "United States"],
      factoryMetrics: [
        {
          key: "area",
          label: { en: "Facility Area", zh: "厂房面积" },
          value: "18,000",
          unit: "m²",
          verifiedSource: "profile.pdf#p2",
        },
      ],
    },
    categories: [
      {
        slug: params.categorySlug,
        names: { en: params.categoryEn, zh: params.brandZh },
      },
    ],
    products,
  });
}

/** 构造与指定配方主强调色一致的最小合法 ForgeSitePlan。 */
function makePlanForRecipe(recipeId: ForgeDesignRecipeId) {
  const recipe = FORGE_DESIGN_RECIPES[recipeId];
  return ForgeSitePlanSchema.parse({
    brandPositioning: { en: recipe.label, zh: recipe.label },
    heroHeadline: { en: "Precision B2B Manufacturing", zh: "精密 B2B 源头制造" },
    heroSubheadline: { en: "Direct factory supply.", zh: "源头工厂直供。" },
    archetype: recipe.archetype,
    conversionTone: recipe.conversionTone,
    designSkills: ["clean", "bento"],
    heroOverlayStrategy: recipe.heroOverlayStrategy,
    featuredProductSlugs: null,
    designSystem: {
      aesthetic: recipe.label,
      primaryHex: recipe.palette.primaryHex,
      accentHex: recipe.palette.accentHex,
      singleAccentHex: recipe.palette.accentHex,
      surfaceHex: recipe.palette.surfaceHex,
      canvasHex: recipe.palette.canvasHex,
      inkHex: recipe.palette.inkHex,
      headingStyle: recipe.typography.headingStyle,
    },
    navigation: [
      { key: "home", label: { en: "Home", zh: "首页" }, hrefSuffix: "", children: [] },
      { key: "catalog", label: { en: "Products", zh: "产品" }, hrefSuffix: "/categories/core", children: [] },
      { key: "about", label: { en: "About", zh: "关于" }, hrefSuffix: "/about", children: [] },
      { key: "contact", label: { en: "Contact", zh: "联系" }, hrefSuffix: "/contact", children: [] },
    ],
    customPages: [
      {
        slug: "capabilities",
        title: { en: "Capabilities", zh: "制造能力" },
        subtitle: { en: "Quality and production.", zh: "品质与产线。" },
        sections: ["process", "quality"],
      },
    ],
    homeSections: ["hero", "products", "scenarios", "factory", "inquiry"],
  });
}

describe("路线 B 跨行业视觉配方与 DESIGN.md 分化", () => {
  it("6 大行业配方全部具备互不相同的主底盘色板，且仅 industrial-heavy 使用 #102C3C", () => {
    const ids = Object.keys(FORGE_DESIGN_RECIPES) as ForgeDesignRecipeId[];
    expect(ids.sort()).toEqual([
      "apparel-editorial",
      "general-industrial",
      "green-energy-tech",
      "industrial-heavy",
      "medical-cleanroom",
      "optics-semiconductor",
    ]);

    const primaries = new Set(ids.map((id) => FORGE_DESIGN_RECIPES[id].palette.primaryHex.toUpperCase()));
    expect(primaries.size).toBe(6);

    for (const id of ids) {
      const recipe = FORGE_DESIGN_RECIPES[id];
      const serialized = JSON.stringify(recipe);
      if (id === "industrial-heavy") {
        expect(recipe.palette.primaryHex).toBe("#102C3C");
        expect(recipe.palette.topBarHex).toBe("#0D2533");
      } else {
        expect(serialized, `配方 ${id} 不得泄露 #102C3C`).not.toContain("#102C3C");
        expect(serialized, `配方 ${id} 不得泄露 #0D2533`).not.toContain("#0D2533");
        expect(serialized, `配方 ${id} 不得泄露 #0C2330`).not.toContain("#0C2330");
      }
    }
  });

  it("服装、光学半导体与工业阀门档案产出完全分化的 DESIGN.md 色板/圆角/字体/版式，无 #102C3C 跨行业泄露", () => {
    const apparelDossier = makeIndustryDossier({
      tenantId: "velaire-knitwear",
      industry: "apparel",
      subVertical: "apparel-odm",
      brandEn: "Velaire Knitwear Atelier",
      brandZh: "维莱尔针织工坊",
      summaryEn: "Small-batch knitwear and activewear ODM atelier serving European fashion labels.",
      categorySlug: "knitwear",
      categoryEn: "Merino Knitwear",
      productNameEn: "Seamless Ribbed Sweater",
      productSummaryEn: "12GG fine merino wool knitwear with custom private-label trims.",
    });

    const opticsDossier = makeIndustryDossier({
      tenantId: "photon-lab",
      industry: "industrial",
      subVertical: "optics-vision",
      brandEn: "PhotonLab Metrology",
      brandZh: "光子实验室",
      summaryEn: "Precision optical sensors, laser interferometers, and semiconductor wafer metrology modules.",
      categorySlug: "optical-sensors",
      categoryEn: "Laser Displacement Sensors",
      productNameEn: "Confocal Optical Sensor",
      productSummaryEn: "Sub-micron optical displacement sensor for semiconductor wafer inspection.",
    });

    const valveDossier = makeIndustryDossier({
      tenantId: "valvcore-heavy",
      industry: "industrial",
      subVertical: "valve-fluid",
      brandEn: "ValvCore Fluid Systems",
      brandZh: "阀科重工",
      summaryEn: "API 6D forged trunnion ball valves and severe-service industrial control valves.",
      categorySlug: "ball-valves",
      categoryEn: "API 6D Ball Valves",
      productNameEn: "Forged Trunnion Ball Valve",
      productSummaryEn: "Class 1500 fire-safe API 6D ball valve for petrochemical pipelines.",
    });

    const medicalDossier = makeIndustryDossier({
      tenantId: "steriflow-med",
      industry: "general",
      subVertical: "medical-clean",
      brandEn: "SteriFlow Medical",
      brandZh: "洁流医疗",
      summaryEn: "ISO 13485 cleanroom laminar flow modules and sterile surgical consumables.",
      categorySlug: "cleanroom-units",
      categoryEn: "Cleanroom Sterile Systems",
      productNameEn: "HEPA Cleanroom Filtration Unit",
      productSummaryEn: "ISO Class 5 medical cleanroom fan filter unit with validated sterility.",
    });

    const apparelRecipe = resolveForgeDesignRecipe(apparelDossier);
    const opticsRecipe = resolveForgeDesignRecipe(opticsDossier);
    const valveRecipe = resolveForgeDesignRecipe(valveDossier);
    const medicalRecipe = resolveForgeDesignRecipe(medicalDossier);

    expect(apparelRecipe.id).toBe("apparel-editorial");
    expect(opticsRecipe.id).toBe("optics-semiconductor");
    expect(valveRecipe.id).toBe("industrial-heavy");
    expect(medicalRecipe.id).toBe("medical-cleanroom");

    const apparelDesignMd = renderForgeDesignMarkdown(
      apparelDossier,
      apparelRecipe,
      makePlanForRecipe("apparel-editorial")
    );
    const opticsDesignMd = renderForgeDesignMarkdown(
      opticsDossier,
      opticsRecipe,
      makePlanForRecipe("optics-semiconductor")
    );
    const valveDesignMd = renderForgeDesignMarkdown(
      valveDossier,
      valveRecipe,
      makePlanForRecipe("industrial-heavy")
    );

    // 服装画报：暖石纸面 + 衬线 + 12px 柔角，零深海蓝泄露
    expect(apparelDesignMd).toContain("`apparel-editorial`");
    expect(apparelDesignMd).toContain("#FAF7F2");
    expect(apparelDesignMd).toContain("#9A3412");
    expect(apparelDesignMd).toContain("Playfair Display");
    expect(apparelDesignMd).toContain("border-radius: 12px");
    expect(apparelDesignMd).not.toContain("#102C3C");
    expect(apparelDesignMd).not.toContain("#0D2533");

    // 光学半导体：曜石暗夜 + 钴蓝 + 6px 仪器框，零深海蓝泄露
    expect(opticsDesignMd).toContain("`optics-semiconductor`");
    expect(opticsDesignMd).toContain("#0B1120");
    expect(opticsDesignMd).toContain("#1D4ED8");
    expect(opticsDesignMd).toContain("Sora");
    expect(opticsDesignMd).toContain("border-radius: 6px");
    expect(opticsDesignMd).not.toContain("#102C3C");
    expect(opticsDesignMd).not.toContain("#0D2533");

    // 工业阀门：保留原工业重工深海蓝 + 0px 直角工艺
    expect(valveDesignMd).toContain("`industrial-heavy`");
    expect(valveDesignMd).toContain("#102C3C");
    expect(valveDesignMd).toContain("#C13922");
    expect(valveDesignMd).toContain("border-radius: 0");

    // Plan / Round 1 / Round 2 提示词对非阀门行业均零 #102C3C 泄露
    for (const [dossier, recipe] of [
      [apparelDossier, apparelRecipe],
      [opticsDossier, opticsRecipe],
      [medicalDossier, medicalRecipe],
    ] as const) {
      const plan = makePlanForRecipe(recipe.id);
      const p0 = buildPlanPrompt(dossier);
      const p1 = buildRound1Prompt(dossier, plan);
      const p2 = buildRound2Prompt(dossier, plan);
      expect(p0).toContain(recipe.palette.primaryHex);
      expect(p0).not.toContain("#102C3C");
      expect(p1).toContain(recipe.palette.primaryHex);
      expect(p1).not.toContain("#102C3C");
      expect(p2).toContain(recipe.palette.primaryHex);
      expect(p2).not.toContain("#102C3C");
    }
  });

  it("Stage 1 向独立站工作区根目录写入 DESIGN.md，且 Round 1/2 提示词动态读取磁盘 DESIGN.md", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "sf-forge-design-md-"));
    tempDirs.push(tempRoot);

    const opticsDossier = makeIndustryDossier({
      tenantId: "lumen-optics",
      industry: "industrial",
      subVertical: "laser-photonics",
      brandEn: "Lumen Photonics",
      brandZh: "流明光电",
      summaryEn: "High-precision industrial laser optics and optical metrology sensors.",
      categorySlug: "laser-optics",
      categoryEn: "Laser Optics",
      productNameEn: "F-Theta Scan Lens",
      productSummaryEn: "Fused silica F-Theta lens for 1064 nm fiber laser marking.",
    });
    const opticsPlan = makePlanForRecipe("optics-semiconductor");
    const paths = resolveTenantWorkspacePaths(tempRoot, opticsDossier.tenantId);
    mkdirSync(paths.dossierDir, { recursive: true });
    writeFileSync(paths.dossierFile, JSON.stringify(opticsDossier, null, 2), "utf8");

    vi.stubEnv("AGENT_PROVIDER", "agy-cli");
    vi.spyOn(agyCli, "runAgyCliTask").mockResolvedValue({
      text: JSON.stringify(opticsPlan),
      engine: "agy",
      runId: randomUUID(),
    });
    let capturedRound1Prompt = "";
    vi.spyOn(agyForge, "runAgyWorkspaceForge").mockImplementation(async ({ prompt }) => {
      capturedRound1Prompt = prompt;
      throw new Error("stop-after-stage1-and-round1-prompt");
    });

    await expect(
      forgeCustomSite({ workspaceRoot: tempRoot, targetSlug: opticsDossier.tenantId })
    ).rejects.toThrow("stop-after-stage1-and-round1-prompt");

    const designFile = join(paths.siteDir, FORGE_DESIGN_DOC_FILE);
    expect(existsSync(designFile)).toBe(true);
    const writtenDesign = readFileSync(designFile, "utf8");
    expect(writtenDesign).toContain("`optics-semiconductor`");
    expect(writtenDesign).toContain("#0B1120");
    expect(writtenDesign).toContain("#1D4ED8");
    expect(writtenDesign).not.toContain("#102C3C");
    expect(capturedRound1Prompt).toContain("#0B1120");
    expect(capturedRound1Prompt).not.toContain("#102C3C");

    // 验证当磁盘 DESIGN.md 含自定义修订时，Round 1 与 Round 2 均从磁盘动态读取而非硬编码覆盖
    const customMarker = "CUSTOM-CALIBRATION-TOKEN-9941";
    writeFileSync(designFile, `${writtenDesign}\n- **Custom Marker**: ${customMarker}\n`, "utf8");
    expect(readForgeDesignMarkdown(paths.siteDir)).toContain(customMarker);

    const r1 = buildRound1Prompt(opticsDossier, opticsPlan, { siteDir: paths.siteDir });
    const r2 = buildRound2Prompt(opticsDossier, opticsPlan, { siteDir: paths.siteDir });
    expect(r1).toContain(customMarker);
    expect(r2).toContain(customMarker);
    expect(r1).not.toContain("#102C3C");
    expect(r2).not.toContain("#102C3C");

    // 验证 writeForgeDesignMarkdown 助手可直接物化自定义目录
    const standaloneDir = join(tempRoot, "standalone-write");
    const apparelRecipe = FORGE_DESIGN_RECIPES["apparel-editorial"];
    const written = writeForgeDesignMarkdown(standaloneDir, opticsDossier, apparelRecipe);
    expect(existsSync(written.filePath)).toBe(true);
    expect(written.content).toContain("#FAF7F2");
  });
});

describe("AGY Skill 语义精修提示词预算提升（解除 3,800 字符截断）", () => {
  it("AGY 模式下档案快照上限提升至 24,000 字符、Skill 规范上限提升至 6,000 字符，多产品目录后半段不再被静默截断", async () => {
    expect(SKILL_SNAPSHOT_CHAR_LIMITS.agy).toBe(24000);
    expect(SKILL_BUNDLE_CHAR_LIMITS.agy).toBe(6000);

    const tempRoot = mkdtempSync(join(tmpdir(), "sf-agy-cap-"));
    tempDirs.push(tempRoot);

    const largeDossier = makeIndustryDossier({
      tenantId: "large-catalog-agy",
      industry: "industrial",
      subVertical: "optics-vision",
      brandEn: "Precision Catalog Corp",
      brandZh: "精密目录制造",
      summaryEn: "Large multi-product industrial optical catalog for AGY budget verification.",
      categorySlug: "optical-series",
      categoryEn: "Optical Series",
      productNameEn: "High-Precision Optical Module",
      productSummaryEn: "Industrial optical metrology unit with detailed technical summary for multi-SKU catalog testing",
      productCount: 24,
    });
    // 故意制造需要 AI 精修的条件（缺失 valueProposition + 单分类多款）
    delete largeDossier.valueProposition;

    let capturedPrompt = "";
    agentMock.getAgentStatus.mockReturnValue({
      configured: true,
      provider: "agy-cli",
      engine: "agy",
    });
    agentMock.runAgentTask.mockImplementation(async (prompt: string) => {
      capturedPrompt = prompt;
      return null;
    });

    const blueprint = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });
    const rawMediaDir = join(tempRoot, "raw-media");
    mkdirSync(rawMediaDir, { recursive: true });
    await forgeStorefront(
      {
        workspaceRoot: tempRoot,
        dossier: largeDossier,
        blueprint,
        rawMediaDir,
        aiMode: "source-refinement",
      },
      {
        brief: {
          industry: "industrial",
          grouped: false,
          photography: true,
          facilities: false,
          specifications: true,
          scale: "many",
          photoCoverage: "full",
          specCoverage: "full",
          brands: false,
          process: false,
        },
        planning: "disabled",
        applied: [],
        layoutEditable: true,
        reviewStatus: "skipped",
      }
    );

    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(1);
    const jsonStart = capturedPrompt.indexOf("<<<档案JSON>>>");
    const jsonEnd = capturedPrompt.indexOf("<<<档案结束>>>");
    expect(jsonStart).toBeGreaterThan(-1);
    expect(jsonEnd).toBeGreaterThan(jsonStart);
    const snapshotSection = capturedPrompt.slice(jsonStart + "<<<档案JSON>>>".length, jsonEnd).trim();

    // 旧 3,800 字符上限会在第 ~8 款产品处截断；提升至 24,000 后可完整容纳 24 款产品直至 SKU-024
    expect(snapshotSection.length).toBeGreaterThan(6000);
    expect(snapshotSection.length).toBeLessThanOrEqual(24000);
    expect(snapshotSection).toContain("SKU-001");
    expect(snapshotSection).toContain("SKU-018");
    expect(snapshotSection).toContain("SKU-024");
  });
});
