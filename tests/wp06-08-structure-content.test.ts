/**
 * @file Wave 2（Stage 2：WP-06、WP-07、WP-08）结构分化与内容守卫端到端验收测试
 * @description 覆盖 docs/SITE-BUILD-IMPLEMENTATION-PLAN.md 第二阶段全部验收条款：
 * - WP-06：四层页面约束优先级、verve-knitwear 系列画册 + 禁用对比表免扣分、必需区块缺数据显式诊断、旧蓝图零漂移兼容；
 * - WP-07：机器人/服装/缺图光学三站真实编译分类页结构分化（>= 2 种）、纯换皮结构距离为 0、page-design-plan.json 契约与可复现重建及哈希留存；
 * - WP-08：五类编造测试档案全面拦截（非首屏未核验数字与无出处引语、同质化摘要、无效 CTA、生成/合成图禁入 Product JSON-LD/og:image、跨行业语义冲突）以及品类属性模板规格前置排序。
 */
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CanonicalFindingOwnerEnum,
  FINDING_CODE_REGISTRY,
  PageDesignPlanSchema,
  TemplateBlueprintSchema,
  type CompiledPage,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type ScopedPageConstraint,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  checkDelivery,
} from "@siteforge/generator";
import {
  PAGE_PLAN_PRIORITY_ORDER,
  resolveFinalPagePlan,
} from "../packages/generator/src/compile/layout";
import {
  orderSpecsByIndustryTemplates,
} from "../packages/generator/src/compile/pages/product";
import {
  materializeForgeScaffold,
  scanForgeSecurityAndFacts,
} from "../packages/generator/src/forge-scaffold";
import { auditContentQuality } from "@siteforge/seo-geo";
import {
  resolveVerifiedPageOgImage,
  sanitizeStorefrontJsonLdGraph,
} from "../apps/platform/src/components/StorefrontPage";
import { buildFiles, candidateRevision } from "../apps/platform/src/lib/build-files";
import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";
import { evaluateSiteQuality } from "../apps/platform/src/lib/site-designer-skill";
import {
  architectWebDesignWithTelemetry,
  computeStructuralDistance,
  selectStructuralCandidate,
} from "../apps/platform/src/lib/web-designer-agent";
import {
  createWpWorkspaceFixtures,
  type WpStandardWorkspaceSlug,
  type WpWorkspaceFixtureSuite,
} from "./fixtures/wp-workspaces";

let fixtureSuite: WpWorkspaceFixtureSuite;

beforeAll(() => {
  fixtureSuite = createWpWorkspaceFixtures();
});

afterAll(() => {
  fixtureSuite?.cleanup();
});

/** 从自包含隔离测试夹具只读加载企业档案与蓝图。 */
function loadRealWorkspace(slug: WpStandardWorkspaceSlug): {
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
} {
  const { dossier, blueprint } = fixtureSuite.load(slug);
  return { dossier, blueprint };
}

/** 构造一套无 pageConstraints 的最小旧版基础蓝图，便于对比新旧编译行为。 */
function makeLegacyBlueprint(overrides?: Partial<TemplateBlueprint>): TemplateBlueprint {
  return TemplateBlueprintSchema.parse({
    templateId: "b2b-industrial-payload-v2",
    stack: "nextjs-payload",
    designTokens: {
      primaryColor: "#102C3C",
      accentColor: "#C13922",
      surfaceColor: "#F4F6F8",
      textColor: "#112D3E",
      headingFont: "Plus Jakarta Sans",
      bodyFont: "Inter",
      borderRadius: "6px",
      heroVariant: "split",
    },
    pageLayouts: [
      {
        pageType: "home",
        routePattern: "/[locale]",
        sections: [
          "HeroMetricsBlock",
          "FeatureHighlightsBlock",
          "CategoryMatrixBlock",
          "ProductSpecTableBlock",
          "FactoryProofGalleryBlock",
          "ComparisonMatrixBlock",
          "BuyerFaqAccordionBlock",
          "RfqInquiryFormBlock",
        ],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
      {
        pageType: "category-index",
        routePattern: "/[locale]/categories/[category]",
        sections: [
          "ProductShowcaseGridBlock",
          "ComparisonMatrixBlock",
          "RfqInquiryFormBlock",
        ],
        requiredSchemas: ["CollectionPage", "BreadcrumbList"],
      },
      {
        pageType: "product-detail",
        routePattern: "/[locale]/products/[slug]",
        sections: [
          "HeroMetricsBlock",
          "ProductSpecTableBlock",
          "FactoryProofGalleryBlock",
          "BuyerFaqAccordionBlock",
          "RfqInquiryFormBlock",
        ],
        requiredSchemas: ["Product", "BreadcrumbList"],
      },
      {
        pageType: "about",
        routePattern: "/[locale]/about",
        sections: ["HeroMetricsBlock", "FactoryProofGalleryBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
      {
        pageType: "contact",
        routePattern: "/[locale]/contact",
        sections: ["RfqInquiryFormBlock"],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
    ],
    ...overrides,
  });
}

/** 提取指定站点默认语种所有分类页的区块类型序列签名。 */
function categoryBlockSignatures(site: CompiledTenantSite): string[] {
  return site.pages
    .filter((p) => p.locale === site.defaultLocale && p.pageType === "category-index")
    .sort((a, b) => a.route.localeCompare(b.route))
    .map((p) => p.blocks.map((b) => b.blockType).join(" > "));
}

describe("WP-06：页面约束语义、四层优先级与禁用块免罚", () => {
  const engine = new SiteGeneratorEngine();

  it("严格执行四层优先级：结构硬规则 > 设计台人工锁定 > 页面计划 > 编译器默认补齐", () => {
    expect([...PAGE_PLAN_PRIORITY_ORDER]).toEqual([
      "structural-hard-rules",
      "design-studio-locks",
      "page-plan",
      "compiler-defaults",
    ]);

    const { dossier } = loadRealWorkspace("verve-knitwear");
    const firstCatSlug = dossier.categories[0].slug;

    // 构造同时触发四层冲突的蓝图：
    // - 页面计划试图禁用硬规则块（HeroMetricsBlock on home, RfqInquiryFormBlock, ProductSpecTableBlock on product-detail）
    // - 页面计划禁用 FactoryProofGalleryBlock，但设计台对 home-en-factory 施加了人工锁定（blockOverrides）
    // - 页面计划禁用 category-index 上的 ComparisonMatrixBlock，并显式指定 allowHeroHoist=false 且调整区块顺序
    const constraints: ScopedPageConstraint[] = [
      {
        pageType: "home",
        constraints: [
          { blockType: "HeroMetricsBlock", rule: "forbidden", reason: "测试硬规则拦截" },
          { blockType: "RfqInquiryFormBlock", rule: "forbidden", reason: "测试硬规则拦截" },
          { blockType: "FactoryProofGalleryBlock", rule: "forbidden", reason: "计划尝试禁用工厂块" },
          { blockType: "ComparisonMatrixBlock", rule: "forbidden", reason: "计划禁用对比表" },
        ],
      },
      {
        pageType: "category-index",
        category: firstCatSlug,
        allowHeroHoist: false,
        blockOrder: [
          "ProductShowcaseGridBlock",
          "HeroMetricsBlock",
          "RfqInquiryFormBlock",
        ],
        constraints: [
          { blockType: "ProductShowcaseGridBlock", rule: "required", position: 0 },
          { blockType: "HeroMetricsBlock", rule: "optional", position: 1 },
          { blockType: "ComparisonMatrixBlock", rule: "forbidden", reason: "画册类目禁用对比表" },
          { blockType: "RfqInquiryFormBlock", rule: "forbidden", reason: "测试硬规则拦截" },
        ],
      },
      {
        pageType: "product-detail",
        constraints: [
          { blockType: "ProductSpecTableBlock", rule: "forbidden", reason: "测试详情规格表硬规则拦截" },
          { blockType: "RfqInquiryFormBlock", rule: "forbidden", reason: "测试询盘硬规则拦截" },
        ],
      },
    ];

    const blueprint = makeLegacyBlueprint({
      pageConstraints: constraints,
      // 第 2 层：设计台人工锁定 home-en-factory（高于第 3 层 pageConstraints.forbidden）
      hiddenBlocks: ["HeroMetricsBlock", "RfqInquiryFormBlock"],
      blockOverrides: {
        "home-en-factory": {
          headline: { en: "Studio Locked Knitwear Atelier Proof" },
        },
      },
    });

    // 验证解析器直接裁决结果
    const homePlan = resolveFinalPagePlan(
      { pageType: "home", route: "/en", locale: "en" },
      blueprint
    );
    expect(homePlan.isBlockForbidden("HeroMetricsBlock")).toBe(false);
    expect(homePlan.isBlockForbidden("RfqInquiryFormBlock")).toBe(false);
    expect(
      homePlan.isBlockForbidden("FactoryProofGalleryBlock", {
        blockId: "home-en-factory",
        blockType: "FactoryProofGalleryBlock",
      })
    ).toBe(false);
    expect(homePlan.isBlockForbidden("ComparisonMatrixBlock")).toBe(true);

    const compiled = engine.compileSiteManifest(structuredClone(dossier), blueprint);

    // 1. 结构硬规则不可被禁用或隐藏：首页唯一 H1（Hero）+ 询盘，详情页规格表 + 询盘，分类页询盘全部存在
    const homeEn = compiled.pages.find((p) => p.route === "/en")!;
    expect(homeEn.blocks.some((b) => b.blockType === "HeroMetricsBlock")).toBe(true);
    expect(homeEn.blocks.some((b) => b.blockType === "RfqInquiryFormBlock")).toBe(true);

    // 2. 设计台锁定 > 页面计划：被 blockOverrides 锁定的 home-en-factory 保留渲染，而未被锁定的 ComparisonMatrixBlock 被禁除
    expect(homeEn.blocks.some((b) => b.blockId === "home-en-factory")).toBe(true);
    expect(homeEn.blocks.some((b) => b.blockType === "ComparisonMatrixBlock")).toBe(false);

    // 3. 页面计划 > 编译器默认补齐：category-index 不插入 ComparisonMatrixBlock，且 allowHeroHoist=false 时 Hero 不被强行提至首位
    const catEn = compiled.pages.find((p) => p.route === `/en/categories/${firstCatSlug}`)!;
    expect(catEn.blocks.some((b) => b.blockType === "ComparisonMatrixBlock")).toBe(false);
    expect(catEn.blocks.some((b) => b.blockType === "RfqInquiryFormBlock")).toBe(true);
    expect(catEn.blocks[0]?.blockType).toBe("ProductShowcaseGridBlock");
    expect(catEn.blocks[1]?.blockType).toBe("HeroMetricsBlock");
    expect(catEn.heroHoistDisabled).toBe(true);

    // 4. 产品详情页硬规则：ProductSpecTableBlock 与 RfqInquiryFormBlock 绝不被禁用
    const prodEn = compiled.pages.find((p) => p.locale === "en" && p.pageType === "product-detail")!;
    expect(prodEn.blocks.some((b) => b.blockType === "ProductSpecTableBlock")).toBe(true);
    expect(prodEn.blocks.some((b) => b.blockType === "RfqInquiryFormBlock")).toBe(true);
  });

  it("verve-knitwear 系列画册 + forbidden ComparisonMatrixBlock：分类页不插对比表、详情规格完整，且质量评估与交付门禁不误判扣分", () => {
    const { dossier, blueprint: baseBp } = loadRealWorkspace("verve-knitwear");
    const lookbookBlueprint: TemplateBlueprint = structuredClone(baseBp);
    lookbookBlueprint.pageConstraints = [
      {
        pageType: "category-index",
        buyerAction: "collection-lookbook-style-filter-sample-inquiry",
        allowHeroHoist: false,
        blockOrder: ["ProductShowcaseGridBlock", "RfqInquiryFormBlock"],
        constraints: [
          { blockType: "ProductShowcaseGridBlock", rule: "required", position: 0 },
          { blockType: "ComparisonMatrixBlock", rule: "forbidden", reason: "服装系列画册禁用工业对比矩阵" },
          { blockType: "RfqInquiryFormBlock", rule: "required" },
        ],
      },
      {
        pageType: "home",
        buyerAction: "explore-collection-and-request-sample",
        constraints: [
          { blockType: "ComparisonMatrixBlock", rule: "forbidden", reason: "服装画册首页禁用对比矩阵" },
        ],
      },
    ];

    const compiled = engine.compileSiteManifest(structuredClone(dossier), lookbookBlueprint);

    // 分类页绝不出现 ComparisonMatrixBlock
    const categoryPages = compiled.pages.filter((p) => p.pageType === "category-index");
    expect(categoryPages.length).toBeGreaterThan(0);
    for (const page of categoryPages) {
      expect(page.blocks.some((b) => b.blockType === "ComparisonMatrixBlock")).toBe(false);
      expect(page.blocks.some((b) => b.blockType === "ProductShowcaseGridBlock")).toBe(true);
      expect(page.blocks.some((b) => b.blockType === "RfqInquiryFormBlock")).toBe(true);
      expect(page.forbiddenBlocks).toContain("ComparisonMatrixBlock");
    }

    // 产品详情页规格与属性完整可查
    const productPages = compiled.pages.filter(
      (p) => p.locale === compiled.defaultLocale && p.pageType === "product-detail"
    );
    expect(productPages.length).toBe(dossier.products.length);
    for (const page of productPages) {
      const specBlock = page.blocks.find((b) => b.blockType === "ProductSpecTableBlock");
      expect(specBlock).toBeDefined();
      const specs = (specBlock?.props.specs as unknown[]) ?? [];
      const attrs = (specBlock?.props.attributes as unknown[]) ?? [];
      expect(specs.length + attrs.length).toBeGreaterThan(0);
    }

    // 质量审计与交付门禁均不得因省略被禁用的 ComparisonMatrixBlock 而发出阻断或扣分
    const quality = evaluateSiteQuality({
      dossier,
      blueprint: lookbookBlueprint,
      site: compiled,
      workspaceRoot: fixtureSuite.root,
    });
    const allQualityText = [
      ...quality.blockers,
      ...quality.findings.map((f) => `${f.code}:${f.message}`),
      ...quality.dimensions.flatMap((d) => d.deductions),
    ].join("\n");
    expect(allQualityText).not.toMatch(/ComparisonMatrixBlock|对比表|对比矩阵|参数选型入口/);

    const deliveryFindings: Parameters<typeof checkDelivery>[3] = [];
    const deliveryBlockers = checkDelivery(
      dossier,
      compiled,
      undefined,
      deliveryFindings,
      lookbookBlueprint
    );
    expect(
      deliveryFindings.some(
        (f) => f.code === "home-featured" || /ComparisonMatrixBlock|对比|参数选型入口/.test(f.message)
      )
    ).toBe(false);
    expect(deliveryBlockers.some((b) => /ComparisonMatrixBlock|对比|参数选型入口/.test(b))).toBe(false);
  });

  it("必需区块（required）因档案缺数据无法渲染时，记录显式 planDiagnostics 而非静默吞掉", () => {
    const { dossier } = loadRealWorkspace("lumen-optics");
    const strippedDossier: EnterpriseDossier = structuredClone(dossier);
    strippedDossier.testimonials = [];
    strippedDossier.caseStudies = [];

    const blueprint = makeLegacyBlueprint({
      pageConstraints: [
        {
          pageType: "category-index",
          constraints: [
            {
              blockType: "TestimonialsBlock",
              rule: "required",
              reason: "分类页计划展示买手证言",
            },
            {
              blockType: "CaseStudiesBlock",
              rule: "required",
              reason: "分类页计划展示标杆案例",
            },
          ],
        },
      ],
    });

    const compiled = engine.compileSiteManifest(strippedDossier, blueprint);
    const catPage = compiled.pages.find(
      (p) => p.locale === compiled.defaultLocale && p.pageType === "category-index"
    )!;
    expect(catPage.planDiagnostics).toBeDefined();
    expect(catPage.planDiagnostics!.length).toBeGreaterThanOrEqual(2);
    expect(catPage.planDiagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          blockType: "TestimonialsBlock",
          rule: "required",
          status: "degraded",
        }),
        expect.objectContaining({
          blockType: "CaseStudiesBlock",
          rule: "required",
          status: "degraded",
        }),
      ])
    );
  });

  it("未配置 pageConstraints 的旧蓝图保持 100% 向后兼容，不注入多余计划诊断字段且沿用旧分类编译结果", () => {
    const { dossier } = loadRealWorkspace("verve-knitwear");
    const legacyBp = makeLegacyBlueprint();
    expect(legacyBp.pageConstraints).toBeUndefined();

    const compiled = engine.compileSiteManifest(structuredClone(dossier), legacyBp);
    for (const page of compiled.pages) {
      expect(page.planDiagnostics).toBeUndefined();
      expect(page.forbiddenBlocks).toBeUndefined();
      expect(page.heroHoistDisabled).toBeUndefined();
    }
    const catEn = compiled.pages.find(
      (p) => p.locale === "en" && p.pageType === "category-index"
    )!;
    // 旧蓝图在产品具备 specs 时维持原有 ComparisonMatrixBlock 行为（保障 4/4 快照零漂移）
    expect(catEn.blocks.map((b) => b.blockType)).toEqual([
      "ProductShowcaseGridBlock",
      "ComparisonMatrixBlock",
      "RfqInquiryFormBlock",
    ]);
  });
});

describe("WP-07：三行业真实结构分化、纯换皮距离为 0 与 page-design-plan.json 持久化", () => {
  const engine = new SiteGeneratorEngine();
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), "sf-wp07-"));
    mkdirSync(join(tmpRoot, "workspaces"), { recursive: true });
    vi.stubEnv("SITEFORGE_ROOT", tmpRoot);
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    vi.stubEnv("AGENT_PROVIDER", "");
    vi.stubEnv("MASTRA_API_URL", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("机器人、服装与缺图光学三站经 AGT-04 与编译器后，实际编译出的 category-index 产出 >= 2 种真正不同的区块结构", async () => {
    const slugs = ["llm-live-robotics", "verve-knitwear", "lumen-optics"] as const;
    const compiledBySlug: Record<string, CompiledTenantSite> = {};
    const plansBySlug: Record<string, ReturnType<typeof selectStructuralCandidate>> = {};

    for (const slug of slugs) {
      const { dossier, blueprint } = loadRealWorkspace(slug);
      const archRes = await architectWebDesignWithTelemetry({
        dossier,
        baseBlueprint: blueprint,
        slug,
        aiMode: "off",
      });
      expect(archRes.pageDesignPlan).toBeDefined();
      expect(PageDesignPlanSchema.safeParse(archRes.pageDesignPlan).success).toBe(true);
      expect(archRes.pageConstraints?.length).toBeGreaterThan(0);

      const selection = selectStructuralCandidate(dossier, blueprint);
      plansBySlug[slug] = selection;
      compiledBySlug[slug] = engine.compileSiteManifest(
        structuredClone(dossier),
        selection.blueprint
      );
    }

    const roboticsCatSigs = categoryBlockSignatures(compiledBySlug["llm-live-robotics"]);
    const apparelCatSigs = categoryBlockSignatures(compiledBySlug["verve-knitwear"]);
    const opticsCatSigs = categoryBlockSignatures(compiledBySlug["lumen-optics"]);

    // 1. 服装分类页无对比表（画册 + 询样）
    expect(apparelCatSigs.every((sig) => !sig.includes("ComparisonMatrixBlock"))).toBe(true);
    // 2. 缺图光学分类页无臃肿首屏与纯媒体叙事块
    expect(
      opticsCatSigs.every(
        (sig) => !sig.includes("HeroMetricsBlock") && !sig.includes("MediaStoryBlock")
      )
    ).toBe(true);
    // 3. 机器人分类页以工况/首屏/案例/参数对比引导选型
    expect(roboticsCatSigs[0]).toMatch(/HeroMetricsBlock|CaseStudiesBlock/);

    // 4. 三站编译后的 category-index 至少产出 >= 2 种真正不同的实际区块序列（且两两结构距离 > 0）
    const uniqueCategoryStructures = new Set([
      roboticsCatSigs[0],
      apparelCatSigs[0],
      opticsCatSigs[0],
    ]);
    expect(uniqueCategoryStructures.size).toBeGreaterThanOrEqual(2);

    const distRoboticsVsApparel = computeStructuralDistance(
      compiledBySlug["llm-live-robotics"],
      compiledBySlug["verve-knitwear"]
    );
    const distRoboticsVsOptics = computeStructuralDistance(
      compiledBySlug["llm-live-robotics"],
      compiledBySlug["lumen-optics"]
    );
    expect(distRoboticsVsApparel.total).toBeGreaterThan(0);
    expect(distRoboticsVsOptics.total).toBeGreaterThan(0);
  });

  it("仅修改色板、字体、文案或装饰性 SVG 的纯换皮变体，computeStructuralDistance(...).total 严格为 0", () => {
    const { dossier, blueprint } = loadRealWorkspace("verve-knitwear");
    const selected = selectStructuralCandidate(dossier, blueprint);
    const siteA = engine.compileSiteManifest(structuredClone(dossier), selected.blueprint);

    // 构造纯换皮变体：改主色/强调色/底色/字体/文案，并把首页纯装饰图换为另一装饰 SVG，区块结构完全不变
    const styledBlueprint: TemplateBlueprint = structuredClone(selected.blueprint);
    styledBlueprint.designTokens.primaryColor = "#172554";
    styledBlueprint.designTokens.accentColor = "#9F1239";
    styledBlueprint.designTokens.surfaceColor = "#F8FAFC";
    styledBlueprint.designTokens.headingFont = "Merriweather";
    styledBlueprint.designTokens.bodyFont = "DM Sans";

    const rewordedDossier: EnterpriseDossier = structuredClone(dossier);
    rewordedDossier.valueProposition = {
      headline: {
        en: "Restyled Headline Copy Only For Style Variance Check",
        zh: "仅修改标题文案用于验证纯换皮结构距离为零",
      },
      subheadline: {
        en: "Different palette, typography and wording with identical structural layout.",
        zh: "不同配色、字体与措辞但保持完全相同的页面区块结构。",
      },
    };

    const siteB = engine.compileSiteManifest(rewordedDossier, styledBlueprint);
    const distance = computeStructuralDistance(siteA, siteB);
    expect(distance).toEqual({
      total: 0,
      blockEditDistance: 0,
      primaryInteractionDiff: 0,
      aboveFoldDiff: 0,
      mediaRatioDiff: 0,
    });
  });

  it("page-design-plan.json 满足 Schema、记录选定/拒绝候选、重建确定性复现并纳入 candidateRevision 哈希", async () => {
    const slug = "llm-live-robotics";
    const { dossier, blueprint } = loadRealWorkspace(slug);

    // 1. 同一档案重复选择必须确定性复现同一 selected_candidate_id；显式 redesign=true 时切换至异构候选
    const firstPick = selectStructuralCandidate(dossier, blueprint);
    const secondPick = selectStructuralCandidate(dossier, blueprint, {
      previousCandidateId: firstPick.selectedCandidateId,
    });
    expect(PageDesignPlanSchema.safeParse(firstPick.pageDesignPlan).success).toBe(true);
    expect(firstPick.pageDesignPlan.selected_candidate_id).toBeTruthy();
    expect(firstPick.pageDesignPlan.selection_reason.length).toBeGreaterThan(5);
    expect(firstPick.pageDesignPlan.rejected_candidates.length).toBeGreaterThanOrEqual(1);
    expect(secondPick.selectedCandidateId).toBe(firstPick.selectedCandidateId);

    const redesignedPick = selectStructuralCandidate(dossier, blueprint, {
      previousCandidateId: firstPick.selectedCandidateId,
      redesign: true,
    });
    expect(redesignedPick.selectedCandidateId).not.toBe(firstPick.selectedCandidateId);

    // 2. 通过 runSiteBuild 落地 builds/<runId>/page-design-plan.json 并验证纳入 candidateRevision 哈希
    cpSync(join(fixtureSuite.root, "workspaces", slug), join(tmpRoot, "workspaces", slug), {
      recursive: true,
    });
    const built = await runSiteBuild({
      workspaceRoot: tmpRoot,
      slug,
      mode: "rebuild",
      source: "admin",
      dossier,
      collectReference: async () => ({
        blueprint: firstPick.blueprint,
        pageDesignPlan: firstPick.pageDesignPlan,
        pageConstraints: firstPick.blueprint.pageConstraints,
        summary: "WP-07 候选计划落盘测试",
      }),
      control: { actor: "admin" },
    });

    const files = buildFiles(tmpRoot, slug, built.run.run_id);
    expect(existsSync(files.pageDesignPlan)).toBe(true);
    const persistedPlan = PageDesignPlanSchema.parse(
      JSON.parse(readFileSync(files.pageDesignPlan, "utf8"))
    );
    expect(persistedPlan.tenant_id).toBe(slug);
    expect(persistedPlan.selected_candidate_id).toBe(firstPick.selectedCandidateId);
    expect(persistedPlan.selection_reason.length).toBeGreaterThan(5);
    expect(persistedPlan.rejected_candidates.length).toBeGreaterThanOrEqual(1);

    const revBefore = candidateRevision(files.candidate, files.dir);
    expect(revBefore).toBe(built.run.candidate_hash);

    // 修改 page-design-plan.json 后 candidateRevision 必须变化，证明该产物被强哈希保护
    writeFileSync(
      files.pageDesignPlan,
      JSON.stringify(
        {
          ...persistedPlan,
          selection_reason: `${persistedPlan.selection_reason} [mutated-for-hash-check]`,
        },
        null,
        2
      ),
      "utf8"
    );
    const revAfter = candidateRevision(files.candidate, files.dir);
    expect(revAfter).not.toBe(revBefore);
  }, 20_000);
});

describe("WP-08：五类编造测试档案全拦截、媒体证据门禁与品类属性模板规格排序", () => {
  const engine = new SiteGeneratorEngine();
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "sf-wp08-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("五类编造测试档案全部被精准拦截且全部错误码均在注册表中并使用规范 6-Agent 责任人", () => {
    const { dossier: roboticsBase, blueprint: roboticsBp } = loadRealWorkspace("llm-live-robotics");

    // 类别 1：非首屏编造数字（产品卡片 / 品牌故事 / FAQ）与无 verifiedSource 出处的编造买家引语
    const fabricatedClaimsDossier: EnterpriseDossier = structuredClone(roboticsBase);
    fabricatedClaimsDossier.products[0].summaries.en =
      "Engineered across 19,500 sqm smart factories serving 840 clients with 99.98% uptime.";
    fabricatedClaimsDossier.products[0].faqs.push({
      question: { en: "What is your warranty coverage?" },
      answer: {
        en: "Over 27 years of manufacturing experience with 145 patents worldwide.",
      },
      verifiedSource: "",
    });
    fabricatedClaimsDossier.stories = [
      {
        id: "fabricated-story",
        eyebrow: { en: "Customer Voice" },
        title: { en: "Unverified Endorsement" },
        body: {
          en: 'Our European buyer noted: "We cut assembly line downtime dramatically and recommend this robotics supplier for every plant." — Director of Procurement',
        },
        verifiedSource: "",
      },
    ];
    fabricatedClaimsDossier.testimonials = [
      {
        id: "t-fabricated-1",
        quote: {
          en: "Their cobot welding cells delivered flawless performance across all shifts and exceeded every expectation.",
        },
        author: "Alex Mercer",
        company: "Phantom Motors GmbH",
        role: { en: "VP Operations" },
        verifiedSource: "",
      },
    ];

    const compiledClaims = engine.compileSiteManifest(fabricatedClaimsDossier, roboticsBp);
    const claimsFindings = auditContentQuality(fabricatedClaimsDossier, compiledClaims);
    const unverifiedFindings = claimsFindings.filter((f) => f.code === "content-unverified-claim");
    expect(unverifiedFindings.length).toBeGreaterThanOrEqual(3);
    // 非首屏数字（product card / FAQ）被拦截
    expect(unverifiedFindings.some((f) => /19,500 sqm|840 clients|99\.98%|27 years|145 patents/i.test(f.message))).toBe(true);
    // 无 verifiedSource 引语（story 内嵌引语或 TestimonialsBlock）被拦截
    expect(unverifiedFindings.some((f) => /引语|客户评价/.test(f.message))).toBe(true);

    // 类别 2：模板化同质产品摘要（>= 4 款产品换汤不换药）
    const homogeneousDossier: EnterpriseDossier = structuredClone(roboticsBase);
    while (homogeneousDossier.products.length < 4) {
      const idx = homogeneousDossier.products.length + 1;
      const clone = structuredClone(homogeneousDossier.products[0]);
      clone.slug = `cobot-clone-${idx}`;
      clone.sku = `KR-CLONE-${idx}`;
      clone.names = { en: `Kova Clone Robot ${idx}`, zh: `科瓦测试机器人 ${idx}` };
      homogeneousDossier.products.push(clone);
    }
    for (const prod of homogeneousDossier.products) {
      prod.summaries = {
        en: `${prod.names.en} is a reliable industrial manufacturing solution built for modern factories.`,
        zh: `${prod.names.zh}是面向现代工厂打造的可靠工业制造解决方案。`,
      };
    }
    const compiledHomo = engine.compileSiteManifest(homogeneousDossier, roboticsBp);
    const homoFindings = auditContentQuality(homogeneousDossier, compiledHomo);
    expect(homoFindings.some((f) => f.code === "content-homogeneity" && f.severity === "blocker")).toBe(true);

    // 类别 3：无效 CTA（指向不存在的站内动作/路由）
    const compiledInvalidCta: CompiledTenantSite = structuredClone(
      engine.compileSiteManifest(structuredClone(roboticsBase), roboticsBp)
    );
    const homeEn = compiledInvalidCta.pages.find((p) => p.route === "/en")!;
    const heroBlock = homeEn.blocks.find((b) => b.blockType === "HeroMetricsBlock")!;
    heroBlock.props.primaryCtaHref = "/en/nonexistent-action-target";
    const ctaFindings = auditContentQuality(roboticsBase, compiledInvalidCta);
    expect(ctaFindings.some((f) => f.code === "content-invalid-cta" && f.severity === "blocker")).toBe(true);

    // 类别 4：生成图（generated）或合成图（composite）试图进入 Product JSON-LD image / og:image 或冒充产品证据
    const mediaDossier: EnterpriseDossier = structuredClone(roboticsBase);
    mediaDossier.heroMedia = {
      path: "/media/generated-hero-bg.jpg",
      alt: { en: "Abstract generated industrial backdrop", zh: "生成背景图" },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "generated",
      usage: "product-evidence",
    };
    mediaDossier.factoryMedia = [];
    mediaDossier.products[0].mediaAssets = [
      {
        path: "/media/composite-cobot-render.jpg",
        alt: { en: "Composite cobot marketing render", zh: "合成渲染图" },
        width: 1200,
        height: 900,
        isHero: true,
        provenance: "composite",
        usage: "product-evidence",
      },
    ];

    const compiledMedia = engine.compileSiteManifest(mediaDossier, roboticsBp);
    const prodPage = compiledMedia.pages.find(
      (p) => p.route === `/en/products/${mediaDossier.products[0].slug}`
    )!;
    const productJsonLd = prodPage.jsonLdGraph.find((e) => e["@type"] === "Product")!;
    expect(productJsonLd.sku).toBeTruthy();
    // 编译器绝不把 composite / generated 写入 Product JSON-LD image，也不输出无依据 Offer / AggregateRating
    expect(productJsonLd.image).toBeUndefined();
    expect(productJsonLd.offers).toBeUndefined();
    expect(productJsonLd.aggregateRating).toBeUndefined();

    // StorefrontPage 托管 SSR 净化器与 og:image 解析器同样拒绝 generated / composite
    expect(resolveVerifiedPageOgImage(compiledMedia, prodPage, mediaDossier)).toBeUndefined();
    const pollutedPage: CompiledPage = {
      ...prodPage,
      jsonLdGraph: [
        {
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Test Cobot",
          image: `${mediaDossier.domain}/media/composite-cobot-render.jpg`,
          offers: { "@type": "Offer", price: "9999" },
          aggregateRating: { "@type": "AggregateRating", ratingValue: "5.0" },
        },
      ],
    };
    const sanitizedGraph = sanitizeStorefrontJsonLdGraph(
      pollutedPage,
      mediaDossier.domain,
      mediaDossier
    );
    expect(sanitizedGraph[0].image).toBeUndefined();
    expect(sanitizedGraph[0].offers).toBeUndefined();
    expect(sanitizedGraph[0].aggregateRating).toBeUndefined();

    // 内容守卫对声称 product-evidence 的 generated/composite 发出 photo-provenance-invalid 阻断
    const mediaFindings = auditContentQuality(mediaDossier, compiledMedia);
    expect(
      mediaFindings.some((f) => f.code === "photo-provenance-invalid" && f.severity === "blocker")
    ).toBe(true);

    // Forge 独立站静态导出 HTML 扫描器同样拦截生成图/合成图进入 og:image 或 Product JSON-LD
    const forgeSiteDir = join(tmpDir, "forge-site");
    const forgeOutDir = join(tmpDir, "forge-out");
    materializeForgeScaffold({ siteDir: forgeSiteDir, dossier: mediaDossier });
    mkdirSync(join(forgeOutDir, "en"), { recursive: true });
    writeFileSync(
      join(forgeOutDir, "en", "index.html"),
      `<!doctype html><html><head>
        <meta property="og:image" content="${mediaDossier.domain}/media/generated-hero-bg.jpg" />
        <script type="application/ld+json">${JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Product",
          name: "Composite Cobot",
          image: `${mediaDossier.domain}/media/composite-cobot-render.jpg`,
        })}</script>
      </head><body><h1>Test</h1></body></html>`,
      "utf8"
    );
    const forgeScan = scanForgeSecurityAndFacts(forgeSiteDir, forgeOutDir, mediaDossier);
    expect(forgeScan.ok).toBe(false);
    expect(forgeScan.blockers.some((b) => b.includes("og:image"))).toBe(true);
    expect(forgeScan.blockers.some((b) => b.includes("Product JSON-LD image"))).toBe(true);

    // 类别 5：跨行业语义冲突（机器人档案出现「机加工目录」/ CNC Machining Catalog）
    const conflictDossier: EnterpriseDossier = structuredClone(roboticsBase);
    conflictDossier.valueProposition = {
      headline: {
        en: "5-Axis CNC Machining Catalog & Lathe Parts",
        zh: "精密机加工目录与车削零部件",
      },
      subheadline: {
        en: "Robotic cell automation",
        zh: "工业机器人自动化",
      },
    };
    const compiledConflict = engine.compileSiteManifest(conflictDossier, roboticsBp);
    const conflictFindings = auditContentQuality(conflictDossier, compiledConflict);
    expect(
      conflictFindings.some((f) => f.code === "industry-conflict" && f.severity === "blocker")
    ).toBe(true);

    // 全量校验：五类测试产出的每条 finding 编码均在注册表中，且 owner 均为规范 6-Agent
    const allEmitted = [
      ...claimsFindings,
      ...homoFindings,
      ...ctaFindings,
      ...mediaFindings,
      ...conflictFindings,
    ];
    for (const finding of allEmitted) {
      expect(
        FINDING_CODE_REGISTRY[finding.code as keyof typeof FINDING_CODE_REGISTRY],
        `未注册错误码：${finding.code}`
      ).toBeDefined();
      expect(CanonicalFindingOwnerEnum.safeParse(finding.owner).success).toBe(true);
    }
  });

  it("品类属性模板规格排序在编译后的产品详情页生效（核心必选参数优先排在首屏 KPI 与 Product JSON-LD）", () => {
    const { dossier: baseDossier, blueprint: baseBp } = loadRealWorkspace("llm-live-robotics");
    const valveDossier: EnterpriseDossier = structuredClone(baseDossier);
    valveDossier.industry = "industrial";
    valveDossier.subVertical = "valve-fluid";
    valveDossier.products[0].specs = [
      {
        key: "surface_finish",
        label: { en: "Surface Finish", zh: "表面处理" },
        value: "Epoxy Coated",
        verifiedSource: "valve-spec.pdf#p2",
      },
      {
        key: "weight",
        label: { en: "Net Weight", zh: "净重" },
        value: "42",
        unit: "kg",
        verifiedSource: "valve-spec.pdf#p2",
      },
      {
        key: "body_material",
        label: { en: "Body Material", zh: "阀体材质" },
        value: "ASTM A216 WCB",
        verifiedSource: "valve-spec.pdf#p3",
      },
      {
        key: "pressure_rating",
        label: { en: "Pressure Rating", zh: "压力等级" },
        value: "Class 600",
        verifiedSource: "valve-spec.pdf#p3",
      },
      {
        key: "nominal_diameter",
        label: { en: "Nominal Diameter", zh: "公称通径" },
        value: "DN150",
        verifiedSource: "valve-spec.pdf#p3",
      },
    ];

    // 直接校验排序函数将流体阀门核心属性（通径/压力/材质）排到表面处理与净重之前
    const ordered = orderSpecsByIndustryTemplates(
      valveDossier.products[0].specs.map((s) => ({
        key: s.key,
        label: s.label.en ?? s.key,
        value: s.value,
        unit: s.unit,
        verifiedSource: s.verifiedSource,
      })),
      valveDossier.products[0].specs,
      "industrial",
      "valve-fluid"
    );
    const coreKeys = ordered.slice(0, 3).map((s) => s.key);
    expect(coreKeys).toEqual(
      expect.arrayContaining(["nominal_diameter", "pressure_rating", "body_material"])
    );
    expect(ordered.slice(3).map((s) => s.key)).toEqual(["surface_finish", "weight"]);

    // 端到端校验编译后的产品详情页首屏 metrics 与 Product JSON-LD additionalProperty 均优先前置核心规格
    const compiled = engine.compileSiteManifest(valveDossier, baseBp);
    const prodPage = compiled.pages.find(
      (p) => p.route === `/en/products/${valveDossier.products[0].slug}`
    )!;
    const heroBlock = prodPage.blocks.find((b) => b.blockType === "HeroMetricsBlock")!;
    const heroMetrics = (heroBlock.props.metrics as Array<{ key: string }>) ?? [];
    expect(heroMetrics.slice(0, 3).map((m) => m.key)).toEqual(
      expect.arrayContaining(["nominal_diameter", "pressure_rating", "body_material"])
    );

    const productLd = prodPage.jsonLdGraph.find((e) => e["@type"] === "Product")!;
    const propsLd = (productLd.additionalProperty as Array<{ name: string }>) ?? [];
    expect(propsLd.slice(0, 3).map((p) => p.name)).toEqual(
      expect.arrayContaining(["Nominal Diameter", "Pressure Rating", "Body Material"])
    );

    // 规格详表仍完整保留档案全部 5 项参数，不丢失任何一条
    const specTable = prodPage.blocks.find((b) => b.blockType === "ProductSpecTableBlock")!;
    const tableSpecs = (specTable.props.specs as Array<{ key: string }>) ?? [];
    expect(tableSpecs.map((s) => s.key)).toHaveLength(5);
  });
});
