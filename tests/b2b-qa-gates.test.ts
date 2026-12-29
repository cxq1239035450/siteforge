/**
 * @file 双轨 B2B 外贸 8 项上线前 QA 硬门禁单元测试
 * @description 验证 evaluateB2bExportQa、evaluateTemplateFeel、routeVisualIssueToOwner、
 * buildVisualCritiquePrompt 以及 forge-critic 导出的对比度/叠图蒙层/移动端触控/7 秒清晰度/
 * 前 3 屏信任证据/资料可达/空泛 CTA/60-30-10 色相克制检查逻辑。
 */
import { describe, expect, it } from "vitest";
import {
  EnterpriseDossierSchema,
  TemplateFeelBreakdownSchema,
  VisualReviewReportSchema,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  BREADCRUMB_CONTAINER_SELECTOR,
  analyzeAccentHueDiscipline,
  buildForgeVisualReviewPrompt,
  computeContrastRatio,
  evaluateContrastSamples,
  evaluateHeroClaritySnapshot,
  evaluateMobileTapTargets,
  evaluateResourceReachability,
  findWeakB2bCtas,
  hasHorizontalOverflow,
  hasTrustEvidenceInSections,
  isWeakB2bCta,
  meetsWcagAaContrast,
  shouldExcludeMobileTapTarget,
  verifyRenderedFacts,
} from "../packages/generator/src/forge-critic";
import {
  evaluateB2bExportQa,
  evaluateTemplateFeel,
} from "../apps/platform/src/lib/storefront-score";
import {
  buildVisualCritiquePrompt,
  buildVisualReviewArtifact,
  routeVisualIssueToOwner,
} from "../apps/platform/src/lib/visual-critic";

/** 构建事实齐全、包含信任证据与可下载资源的工业外贸站测试样本。 */
async function createRichB2bFixture(): Promise<{
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
  site: CompiledTenantSite;
}> {
  const verifiedSource = "catalog-2026.pdf#p1";
  const heroPhoto = {
    verifiedSource,
    path: "/media/cnc-line.png",
    width: 1200,
    height: 800,
    isHero: true,
    mediaRole: "scene" as const,
    provenance: "original" as const,
    alt: { en: "Multi-axis CNC machining cell" },
  };
  const productPhoto = {
    verifiedSource,
    path: "/media/press-p4.png",
    width: 1200,
    height: 800,
    isHero: false,
    mediaRole: "cutout" as const,
    provenance: "original" as const,
    alt: { en: "Precision benchtop assembly press P-4" },
  };

  const dossier = EnterpriseDossierSchema.parse({
    tenantId: "apex-qa-demo",
    industry: "industrial",
    brandName: { en: "Apex Precision Tools" },
    legalName: "Apex Precision Tools Co., Ltd.",
    foundedYear: 2014,
    locales: ["en"],
    defaultLocale: "en",
    domain: "https://apex-tools.example",
    heroMedia: heroPhoto,
    factoryMedia: [heroPhoto],
    partnerBrands: [{ name: "Nordic Robotics GmbH", verifiedSource }],
    resources: [
      {
        id: "iso-9001-cert",
        title: { en: "ISO 9001:2015 Certificate" },
        category: "certificate",
        format: "PDF",
        href: "/media/iso-9001-certificate.pdf",
        verifiedSource,
      },
      {
        id: "p4-datasheet",
        title: { en: "P-4 Technical Datasheet" },
        category: "datasheet",
        format: "PDF",
        href: "/media/p4-datasheet.pdf",
        verifiedSource,
      },
    ],
    caseStudies: [
      {
        id: "eu-fixture-cell",
        title: { en: "Automated Stator Assembly Cell in Stuttgart" },
        industry: { en: "Automotive Powertrain" },
        summary: { en: "Deployed 14 benchtop presses with closed-loop force monitoring." },
        outcome: { en: "Cut cycle time by 22% across 24/7 operation." },
        metrics: [{ label: { en: "Cycle Reduction" }, value: "22%" }],
        verifiedSource,
      },
    ],
    valueProposition: {
      headline: { en: "Precision Benchtop Assembly Presses for OEM Work Cells" },
      subheadline: {
        en: "ISO 9001 certified 400W servo presses with ±0.02 mm repeatability and 14-day export lead time.",
      },
    },
    contact: {
      email: "sales@apex-tools.example",
      phone: "+86-755-82100088",
      addresses: [
        {
          label: "HQ",
          countryCode: "CN",
          fullAddress: { en: "No. 18 Precision Road, Shenzhen, China" },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "CE Machinery Directive 2006/42/EC"],
      factoryMetrics: [
        {
          key: "plant_area",
          label: { en: "Plant Floor Area" },
          value: "12,000",
          unit: "m²",
          verifiedSource,
        },
      ],
      clientRegions: ["Germany", "United States", "Japan"],
    },
    categories: [
      {
        slug: "assembly-presses",
        names: { en: "Benchtop Assembly Presses" },
        descriptions: { en: "Servo and pneumatic benchtop presses for repeatable OEM tooling." },
      },
    ],
    products: [
      {
        slug: "servo-press-p4",
        sku: "P-400",
        categorySlug: "assembly-presses",
        names: { en: "P-400 Benchtop Servo Press" },
        summaries: {
          en: "240 mm stainless mounting bed with 400W closed-loop servo drive and 0.02 mm repeatability.",
        },
        specs: [
          { key: "bed", label: { en: "Bed Width" }, value: "240", unit: "mm", verifiedSource },
          { key: "power", label: { en: "Rated Power" }, value: "400", unit: "W", verifiedSource },
        ],
        applications: ["Automotive Stator Assembly", "Precision Fixture Cells"],
        mediaAssets: [productPhoto],
        faqs: [
          {
            question: { en: "What repeatability does P-400 achieve?" },
            answer: { en: "P-400 holds ±0.02 mm repeatability on the 240 mm bed." },
            verifiedSource,
          },
        ],
        verifiedSource,
      },
    ],
  });

  const blueprint = await new IngestorEngine().buildTemplateBlueprint({
    baseTemplateId: "b2b-industrial-payload-v2",
  });
  Object.assign(blueprint.designTokens, {
    primaryColor: "#102C3C",
    accentColor: "#B45309",
    surfaceColor: "#FFFFFF",
    textColor: "#0F172A",
    mediaFrame: "framed-border",
  });

  const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  return { dossier, blueprint, site };
}

describe("evaluateB2bExportQa — 8 项 B2B 外贸上线前 QA 客观评分", () => {
  it("满配工业 B2B 站点 8 项 QA 全部通过并获得满分", async () => {
    const { dossier, site } = await createRichB2bFixture();
    const report = evaluateB2bExportQa(dossier, site);

    expect(report.maxScore).toBe(100);
    expect(report.checks).toHaveLength(8);
    expect(report.checks.map((c) => c.id)).toEqual([
      "seven-second-clarity",
      "color-restraint",
      "overlay-contrast",
      "trust-front-loaded",
      "resources-reachable",
      "lightweight-rfq",
      "visual-metaphor-unity",
      "mobile-exhibition-readiness",
    ]);
    for (const check of report.checks) {
      expect(check.status, `${check.id}: ${check.detail}`).toBe("pass");
    }
    expect(report.score).toBe(100);
  });

  it("无下载资源的站点将 resources-reachable 记为 na 且不误扣分", async () => {
    const { dossier, blueprint } = await createRichB2bFixture();
    const noResourcesDossier: EnterpriseDossier = {
      ...structuredClone(dossier),
      resources: [],
    };
    const site = new SiteGeneratorEngine().compileSiteManifest(noResourcesDossier, blueprint);
    const report = evaluateB2bExportQa(noResourcesDossier, site);

    const resourceCheck = report.checks.find((c) => c.id === "resources-reachable");
    expect(resourceCheck?.status).toBe("na");
    expect(report.score).toBe(100);
  });

  it("缺失前 3 屏信任证据与空泛主 CTA 时准确判 fail 并显著扣分", async () => {
    const { dossier, site } = await createRichB2bFixture();
    const degraded: CompiledTenantSite = structuredClone(site);
    const home = degraded.pages.find((p) => p.pageType === "home")!;

    // 1. 清空 Hero 的 metrics，并将主 CTA 改为空泛 Learn More
    const hero = home.blocks.find((b) => b.blockType === "HeroMetricsBlock")!;
    hero.props = {
      ...hero.props,
      metrics: [],
      primaryCtaLabel: "Learn More",
    };

    // 2. 将所有信任类区块推迟到第 4 屏（index >= 3）之后
    const trustTypes = new Set([
      "BrandLogoWallBlock",
      "FactoryProofGalleryBlock",
      "CaseStudiesBlock",
      "TestimonialsBlock",
    ]);
    const nonTrustBlocks = home.blocks.filter(
      (b) => b.blockType !== "HeroMetricsBlock" && !trustTypes.has(b.blockType)
    );
    const trustBlocks = home.blocks.filter((b) => trustTypes.has(b.blockType));
    // 保证前 3 个区块都是非信任区块（Hero + 2 个产品/分类区块）
    while (nonTrustBlocks.length < 2) {
      nonTrustBlocks.push({
        blockId: `filler-${nonTrustBlocks.length}`,
        blockType: "CategoryMatrixBlock",
        props: { heading: "Categories", categories: [] },
        sourceFactRefs: [],
      });
    }
    home.blocks = [hero, nonTrustBlocks[0], nonTrustBlocks[1], ...trustBlocks, ...nonTrustBlocks.slice(2)];

    // 3. 将询盘提交按钮改为空泛 Submit
    for (const page of degraded.pages) {
      for (const block of page.blocks) {
        if (block.blockType === "RfqInquiryFormBlock") {
          block.props = {
            ...block.props,
            formLabels: { submitLabel: "Submit" },
          };
        }
      }
    }

    const report = evaluateB2bExportQa(dossier, degraded);
    expect(report.checks.find((c) => c.id === "trust-front-loaded")?.status).toBe("fail");
    expect(report.checks.find((c) => c.id === "seven-second-clarity")?.status).toBe("fail");
    expect(report.checks.find((c) => c.id === "lightweight-rfq")?.status).toBe("fail");
    expect(report.score).toBeLessThanOrEqual(65);
  });

  it("色彩失控、低对比度与 SVG 混入实拍体系时准确判 fail", async () => {
    const { dossier, site } = await createRichB2bFixture();
    const brokenDossier: EnterpriseDossier = structuredClone(dossier);
    brokenDossier.products[0].mediaAssets = [
      {
        path: "/media/mock-icon.svg",
        width: 800,
        height: 600,
        isHero: false,
        provenance: "generated",
        alt: { en: "Diagram" },
      },
    ];
    const brokenSite: CompiledTenantSite = structuredClone(site);
    brokenSite.designTokens.surfaceColor = "#FF6400";
    brokenSite.designTokens.textColor = "#FF8833";
    brokenSite.designTokens.primaryColor = "#2563EB";
    brokenSite.designTokens.accentColor = "#16BC9C";

    const report = evaluateB2bExportQa(brokenDossier, brokenSite);
    expect(report.checks.find((c) => c.id === "color-restraint")?.status).toBe("fail");
    expect(report.checks.find((c) => c.id === "overlay-contrast")?.status).toBe("fail");
    expect(report.checks.find((c) => c.id === "visual-metaphor-unity")?.status).toBe("fail");
  });
});

describe("routeVisualIssueToOwner & buildVisualCritiquePrompt — B2B QA 精准路由", () => {
  it("准确路由 5 个新增 B2B QA 问题码且符合 VisualReviewReportSchema", () => {
    const colorDrift = routeVisualIssueToOwner("visual-color-drift");
    expect(colorDrift.owner).toBe("site-architect-agent");
    expect(colorDrift.secondaryOwners).toContain("ui-forge-agent");
    expect(colorDrift.owners).toEqual(["site-architect-agent", "ui-forge-agent"]);
    expect(colorDrift.autoFix).toBe(true);
    expect(colorDrift.category).not.toBe("other");

    const tapTarget = routeVisualIssueToOwner("visual-mobile-tap-target");
    expect(tapTarget.owner).toBe("ui-forge-agent");
    expect(tapTarget.autoFix).toBe(true);
    expect(tapTarget.category).not.toBe("other");

    const trustBuried = routeVisualIssueToOwner("visual-trust-buried");
    expect(trustBuried.owner).toBe("site-architect-agent");
    expect(trustBuried.autoFix).toBe(true);
    expect(trustBuried.category).not.toBe("other");

    const metaphorMixed = routeVisualIssueToOwner("visual-metaphor-mixed");
    expect(metaphorMixed.owner).toBe("media-art-director-agent");
    expect(metaphorMixed.autoFix).toBe(true);
    expect(metaphorMixed.category).not.toBe("other");

    const weakCta = routeVisualIssueToOwner("visual-weak-cta");
    expect(weakCta.owner).toBe("brand-copywriter-agent");
    expect(weakCta.autoFix).toBe(true);
    expect(weakCta.category).not.toBe("other");

    // 确认 5 个新问题码产出的 visual-review.json 严格通过契约校验
    const artifact = buildVisualReviewArtifact({
      tenantId: "apex-qa-demo",
      buildRunId: "run-qa-001",
      buildMode: "production",
      localesChecked: ["en"],
      pagesChecked: ["/en"],
      screenshots: [],
      browserChecked: true,
      browserPassed: false,
      findings: [
        "visual-color-drift",
        "visual-mobile-tap-target",
        "visual-trust-buried",
        "visual-metaphor-mixed",
        "visual-weak-cta",
      ].map((code, idx) => ({
        id: `f-${idx}`,
        code,
        owner: routeVisualIssueToOwner(code).owner,
        severity: "warning" as const,
        status: "review" as const,
        message: `检测命中 ${code}`,
        next_action: "按 B2B QA 门禁修复",
        auto_fix: true,
      })),
    });
    const parsed = VisualReviewReportSchema.parse(artifact);
    expect(parsed.issues).toHaveLength(5);
  });

  it("runVisualCritique 提示词覆盖 7 秒清晰度、60/30/10、视觉隐喻、前 3 屏信任、44px 触控与行动导向 CTA", () => {
    const prompt = buildVisualCritiquePrompt(["en-1440-home.png", "en-375-home.png"]);
    expect(prompt).toContain("7 秒清晰度");
    expect(prompt).toContain("60/30/10");
    expect(prompt).toContain("visual-color-drift");
    expect(prompt).toContain("visual-metaphor-mixed");
    expect(prompt).toContain("visual-trust-buried");
    expect(prompt).toContain("44px");
    expect(prompt).toContain("visual-mobile-tap-target");
    expect(prompt).toContain("visual-weak-cta");
    expect(prompt).toContain("Learn More");
  });
});

describe("evaluateTemplateFeel — 空洞 CTA 与套话检测", () => {
  it("干净站点零误报，空泛 CTA（Learn More / Submit / Best Quality）准确扣分且保持字段结构", async () => {
    const { dossier, site } = await createRichB2bFixture();
    const clean = evaluateTemplateFeel(dossier, site);
    expect(TemplateFeelBreakdownSchema.safeParse(clean).success).toBe(true);
    expect(clean.score).toBe(100);
    expect(clean.deductions).toEqual([]);

    const weakSite: CompiledTenantSite = structuredClone(site);
    const home = weakSite.pages.find((p) => p.pageType === "home")!;
    const hero = home.blocks.find((b) => b.blockType === "HeroMetricsBlock")!;
    hero.props = {
      ...hero.props,
      primaryCtaLabel: "Learn More",
      secondaryCtaLabel: "Best Quality",
    };
    const rfq = home.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")!;
    rfq.props = {
      ...rfq.props,
      formLabels: { submitLabel: "Submit" },
    };

    const penalized = evaluateTemplateFeel(dossier, weakSite);
    expect(TemplateFeelBreakdownSchema.safeParse(penalized).success).toBe(true);
    expect(penalized.score).toBeLessThan(clean.score);
    expect(penalized.deductions.join(" ")).toContain("空洞 CTA");
    expect(penalized.deductions.join(" ")).toContain("Learn More");
  });
});

describe("forge-critic 导出 QA 辅助逻辑", () => {
  it("全站对比度与叠图压暗蒙层检测区分正文/大标题及有/无蒙层场景", () => {
    // 1. 基础对比度（正文 >= 4.5:1，大标题 >= 3.0:1）
    expect(computeContrastRatio("#0F172A", "#FFFFFF")).toBeGreaterThan(15);
    expect(meetsWcagAaContrast("#767676", "#FFFFFF", 16).pass).toBe(true);
    expect(meetsWcagAaContrast("#8A8A8A", "#FFFFFF", 16).pass).toBe(false);
    expect(meetsWcagAaContrast("#8A8A8A", "#FFFFFF", 28).pass).toBe(true);

    // 2. 叠图文字无压暗蒙层/底卡必须拦截
    const bareOverlay = evaluateContrastSamples([
      {
        tag: "h1",
        color: "rgb(255, 255, 255)",
        backgroundStack: [],
        fontSize: 44,
        fontWeight: 700,
        overImage: true,
        hasScrimOrCardBackdrop: false,
      },
    ]);
    expect(bareOverlay.join(" ")).toContain("压暗蒙层");

    // 3. 叠图有深色压暗蒙层配白字通过，白字配半透明白底卡拦截
    const protectedOverlay = evaluateContrastSamples([
      {
        tag: "h1",
        color: "rgb(255, 255, 255)",
        backgroundStack: [],
        fontSize: 44,
        fontWeight: 700,
        overImage: true,
        hasScrimOrCardBackdrop: true,
        scrimColor: "rgba(10, 15, 24, 0.82)",
      },
      {
        tag: "p",
        color: "rgb(15, 23, 42)",
        backgroundStack: [],
        fontSize: 16,
        fontWeight: 400,
        overImage: true,
        hasScrimOrCardBackdrop: true,
        scrimColor: "rgba(255, 255, 255, 0.92)",
      },
    ]);
    expect(protectedOverlay).toEqual([]);

    const whiteOnLightCard = evaluateContrastSamples([
      {
        tag: "p",
        color: "rgb(255, 255, 255)",
        backgroundStack: [],
        fontSize: 16,
        fontWeight: 400,
        overImage: true,
        hasScrimOrCardBackdrop: true,
        scrimColor: "rgba(255, 255, 255, 0.92)",
      },
    ]);
    expect(whiteOnLightCard.join(" ")).toContain("对比度不足");
  });

  it("移动端 44px 触控门禁与桌面 7 秒清晰度快照校验准确", () => {
    expect(
      evaluateMobileTapTargets([
        { label: "Request Quote", tag: "a", width: 180, height: 48, role: "cta" },
        { label: "Menu", tag: "button", width: 44, height: 44, role: "nav" },
      ])
    ).toEqual([]);

    const smallTapIssues = evaluateMobileTapTargets([
      { label: "Send RFQ", tag: "button", width: 120, height: 36, role: "submit" },
      { label: "Menu", tag: "button", width: 32, height: 44, role: "nav" },
    ]);
    expect(smallTapIssues).toHaveLength(1);
    expect(smallTapIssues[0]).toContain("44px");

    expect(
      evaluateHeroClaritySnapshot({
        h1Text: "Precision CNC Polishing Systems for OEM Factories",
        h1VisibleInFold: true,
        hasSubcopyInFold: true,
        primaryCtaLabelsInFold: ["Get Engineering Quote"],
      })
    ).toEqual([]);

    const unclear = evaluateHeroClaritySnapshot({
      h1Text: "Hi",
      h1VisibleInFold: false,
      hasSubcopyInFold: false,
      primaryCtaLabelsInFold: [],
    });
    expect(unclear).toHaveLength(3);
  });

  it("前 3 屏信任证据、1–2 次点击资料可达、空泛 CTA 与 60/30/10 色相克制检查准确且零误杀", async () => {
    const { dossier } = await createRichB2bFixture();

    // 1. 信任证据前 3 屏核验（支持逗号数字归一化与词边界防误匹配）
    expect(
      hasTrustEvidenceInSections(["Hero Headline", "ISO 9001:2015 Certified · 12000 m² Plant", "Products"], dossier).matched
    ).toBe(true);
    expect(
      hasTrustEvidenceInSections(["Hero Headline", "Customer service overview", "Product list", "ISO 9001:2015"], dossier).matched
    ).toBe(false);
    const noTrustDossier: EnterpriseDossier = {
      ...structuredClone(dossier),
      partnerBrands: [],
      caseStudies: [],
      trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
    };
    expect(hasTrustEvidenceInSections(["Only hero copy"], noTrustDossier)).toEqual({
      required: false,
      matched: true,
      matchedTokens: [],
    });

    // 2. 资料可达检查（空 resources 不误报，非空精确匹配 base 路径）
    expect(
      evaluateResourceReachability([], { ...structuredClone(dossier), resources: [] })
    ).toEqual({ required: false, total: 0, reachable: 0, missingHrefs: [] });

    const reachable = evaluateResourceReachability(
      [
        "https://forge-preview.invalid/preview/demo/media/iso-9001-certificate.pdf",
        "https://forge-preview.invalid/preview/demo/media/p4-datasheet.pdf",
      ],
      dossier,
      "/preview/demo"
    );
    expect(reachable).toEqual({ required: true, total: 2, reachable: 2, missingHrefs: [] });

    const missing = evaluateResourceReachability(
      ["https://forge-preview.invalid/media/iso-9001-certificate.pdf"],
      dossier
    );
    expect(missing.missingHrefs).toEqual(["/media/p4-datasheet.pdf"]);

    // 3. 空泛 CTA 拦截
    expect(isWeakB2bCta("Learn More")).toBe(true);
    expect(isWeakB2bCta("Submit")).toBe(true);
    expect(isWeakB2bCta("Click Here")).toBe(true);
    expect(isWeakB2bCta("Read More →")).toBe(true);
    expect(isWeakB2bCta("Get Engineering Quote")).toBe(false);
    expect(isWeakB2bCta("Send")).toBe(false);
    expect(findWeakB2bCtas(["Learn More", "Get Engineering Quote", "Submit"])).toEqual([
      "Learn More",
      "Submit",
    ]);

    // 4. 60/30/10 色彩克制色相簇分析（排除中性色、深海蓝低彩度底色及语义状态色）
    const restrained = analyzeAccentHueDiscipline([
      "#FFFFFF",
      "#F4F6F8",
      "#0F2942",
      "#FF6400",
      "#EA580C",
      { color: "#16A34A", semantic: true },
      { color: "#DC2626", semantic: true },
    ]);
    expect(restrained.clusterCount).toBe(1);
    expect(restrained.drifting).toBe(false);

    const drifting = analyzeAccentHueDiscipline([
      "#FF6400", // 橙
      "#2563EB", // 蓝
      "#10B981", // 翠绿
      "#9333EA", // 紫
    ]);
    expect(drifting.clusterCount).toBe(4);
    expect(drifting.drifting).toBe(true);

    // 5. judgeForgeImages 多模态审稿 Prompt 包含 8 项 QA 红线
    const forgePrompt = buildForgeVisualReviewPrompt("首页与详情页验收");
    expect(forgePrompt).toContain("7 秒清晰度");
    expect(forgePrompt).toContain("60/30/10");
    expect(forgePrompt).toContain("压暗蒙层");
    expect(forgePrompt).toContain("前 3 屏");
    expect(forgePrompt).toContain("视觉隐喻");
    expect(forgePrompt).toContain("44px");
    expect(forgePrompt).toContain("Learn More");
  });

  it("forge-critic 3 处实测误报回归：档案产品 ISO 标准号放行、SKU 表单标签放行与 375px 面包屑排除", async () => {
    const { dossier } = await createRichB2bFixture();
    const verifiedSource = "valvcore-catalog-2026.pdf#p4";
    const valveDossier: EnterpriseDossier = EnterpriseDossierSchema.parse({
      ...structuredClone(dossier),
      companyProfile: {
        summary: {
          en: "Integrated plant with ISO/IEC 17025 metrology lab and full heat-lot traceability.",
        },
        verifiedSource,
      },
      caseStudies: [
        {
          ...dossier.caseStudies![0],
          summary: {
            en: "Machined F51 duplex manifolds meeting NACE MR0175 / ISO 15156 sour gas corrosion standards.",
          },
        },
      ],
      products: [
        {
          ...dossier.products[0],
          sku: "VBC-900",
          summaries: {
            en: "Fire-safe industrial ball valve qualified to ISO 10497 and cryogenic duty.",
          },
          specs: [
            { key: "test", label: { en: "Cryogenic Test" }, value: "BS 6364 / ISO 28921-1", verifiedSource },
            { key: "mount", label: { en: "Mounting Standard" }, value: "ISO 5211 F05-F25", verifiedSource },
          ],
          attributes: [
            {
              key: "packing",
              label: { en: "Emission Packing" },
              value: { en: "ISO 15848-1 / TA-Luft Flexible Graphite" },
              verifiedSource,
            },
          ],
          faqs: [
            {
              question: { en: "What shell testing standard applies?" },
              answer: { en: "Each valve is pressure tested to ISO 5208 Rate A prior to dispatch." },
              verifiedSource,
            },
          ],
        },
      ],
    });

    // 1. 档案 certifications + specs/attributes/summaries/faqs/caseStudies/companyProfile 真实 ISO 标准均放行
    const validStandardsText = [
      "ISO 9001:2015 certified facility with ISO/IEC 17025 lab.",
      "Stem packing qualified to ISO 15848-1 and sour service per ISO 15156.",
      "Cryogenic test per ISO 28921-1, mounting pad ISO 5211, fire-safe ISO 10497, shell test ISO 5208.",
    ].join("\n");
    expect(verifyRenderedFacts(validStandardsText, valveDossier)).toEqual([]);

    // 档案全文未出现的编造 ISO/认证仍须严格拦截（含错误段号与数字前缀防绕过）
    for (const fabricated of [
      "Certified to ISO 14001:2015",
      "Compliant with ISO 45001",
      "Tested to ISO 15848-2",
      "Qualified under ISO 1584",
      "BSCI audited plant",
      "UL listed assembly",
    ]) {
      expect(verifyRenderedFacts(fabricated, valveDossier), fabricated).toContain("认证与档案不符");
    }

    // 2. 通用表单标签短语（SKU & Quantity / SKU / Model / SKU or Part / SKU context）不再误报虚假 SKU
    const validFormLabels = [
      "Technical Specifications, SKU & Quantity *",
      "SKU / Model",
      "SKU or Part",
      "SKU or Part Number",
      "SKU / Model / Quantity",
      "Pre-linked with the current SKU context.",
      "SKU: VBC-900.",
    ].join("\n");
    expect(verifyRenderedFacts(validFormLabels, valveDossier)).toEqual([]);

    // 真实编造款号（含跟在通用表单标签后面的虚假 SKU）仍严格拦截
    for (const fakeSku of [
      "SKU: FAKE-999",
      "SKU MISSING-A",
      "SKU: OF",
      "款号: INVALID-01",
      "Technical Specifications, SKU & Quantity *\nSKU: FAKE-999",
    ]) {
      expect(verifyRenderedFacts(fakeSku, valveDossier), fakeSku).toContain("SKU 与档案不符");
    }

    // 3. 375px 移动端触控收集：role === "cta" 与 role === "nav" 均排除中英文面包屑，非面包屑主 CTA 仍严格拦截
    expect(BREADCRUMB_CONTAINER_SELECTOR).toContain('nav[aria-label*="breadcrumb" i]');
    expect(BREADCRUMB_CONTAINER_SELECTOR).toContain('nav[aria-label*="面包屑"]');
    expect(shouldExcludeMobileTapTarget("cta", { inFooter: false, inBreadcrumb: true })).toBe(true);
    expect(shouldExcludeMobileTapTarget("nav", { inFooter: false, inBreadcrumb: true })).toBe(true);
    expect(shouldExcludeMobileTapTarget("nav", { inFooter: true, inBreadcrumb: false })).toBe(true);
    expect(shouldExcludeMobileTapTarget("cta", { inFooter: false, inBreadcrumb: false })).toBe(false);
    expect(shouldExcludeMobileTapTarget("submit", { inFooter: false, inBreadcrumb: false })).toBe(false);

    // 4. 大写英文眉标/文案中的普通词组 REACH（如 EXPORT REACH / GLOBAL REACH / REACH US）不误报，欧盟 REACH 认证声明仍严格拦截
    const nonCertReachText = [
      "CERTIFICATIONS & EXPORT REACH",
      "GLOBAL REACH ACROSS 38 COUNTRIES",
      "WORLDWIDE REACH & REGIONAL DELIVERY",
      "REACH US FOR ENGINEERING QUOTES",
      "REACH OUT TO OUR TECHNICAL TEAM",
      "DIRECT FACTORY SUPPORT WITHIN REACH",
    ].join("\n");
    expect(verifyRenderedFacts(nonCertReachText, valveDossier)).toEqual([]);

    for (const fakeReach of [
      "REACH compliant materials",
      "EU REACH certified",
      "RoHS / REACH",
      "符合 REACH 标准",
      "CERTIFICATIONS & EXPORT REACH\nREACH compliant",
      "REACH",
    ]) {
      expect(verifyRenderedFacts(fakeReach, valveDossier), fakeReach).toContain("认证与档案不符");
    }

    const reachApprovedDossier: EnterpriseDossier = {
      ...structuredClone(valveDossier),
      trustSignals: {
        ...valveDossier.trustSignals,
        certifications: [...valveDossier.trustSignals.certifications, "REACH"],
      },
    };
    expect(verifyRenderedFacts("EU REACH compliant", reachApprovedDossier)).toEqual([]);

    // 5. 横向溢出联合检测：当 html { overflow-x: clip } 把 documentElement.scrollWidth 压回 375 时，仍能捕获 document.body.scrollWidth = 398 的真实溢出
    expect(hasHorizontalOverflow(375, 375, 375)).toBe(false);
    expect(hasHorizontalOverflow(376, 375, 375)).toBe(false);
    expect(hasHorizontalOverflow(375, 398, 375)).toBe(true);
    expect(hasHorizontalOverflow(404, 375, 375)).toBe(true);
  });
});
