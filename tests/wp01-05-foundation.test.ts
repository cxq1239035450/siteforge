/**
 * @file Wave 1（阶段 0 地基 + 阶段 1 构建前把关：WP-01 ~ WP-05）独立回归与验收测试套件
 * @description 端到端验证：
 * - WP-01：复验继承全部未关闭问题、返工无变化/仅浏览器通过绝不清除视觉语义阻断、匹配证据关闭并写入 closed_by/closed_evidence
 * - WP-02：多行业自包含标准工作区与评审夹具 0 未分类（other/unstructured-gate）、0 历史 7-Agent 责任人、阻断集合与基线一致
 * - WP-03：标准工作区存量迁移实拍数与门禁不变、lumen-optics 加生成背景不增加实拍数与缺图保留、1 原图 + 3 派生尺寸去重为 1 且原件哈希不变
 * - WP-04：评审夹具全量缺项构建前暴露且含 page/slot、三类降级规则与仅零产品/零联系方式阻断、readiness.json 落盘纳入哈希、admin/tenant 403 边界
 * - WP-05：page-manifest 9 类页面全覆盖单元测试 + 全部自包含标准工作区 0 缺失页、0 sitemap 差集、双向 hreflang、0 死链、唯一 canonical 及 manifest-report.json
 */
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BuildReadinessSchema,
  CanonicalFindingOwnerEnum,
  CompiledTenantSiteSchema,
  EnterpriseDossierSchema,
  ManifestReportSchema,
  SupplementItemSchema,
  canCloseFindingWithChecks,
  getMediaOriginKey,
  isVerifiedRealPhoto,
  lookupFindingRule,
  resolveMediaProvenance,
  resolveMediaUsage,
  type BuildFinding,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type MediaAsset,
  type SiteBuildRun,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  buildSupplementItems,
  evaluateBuildReadiness,
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import {
  PAGE_MANIFEST,
  evaluateAndBuildManifestReport,
  evaluatePageManifest,
  manifestChecksToFindings,
} from "../packages/generator/src/compile/page-manifest";
import { PAGE_COMPILERS } from "../packages/generator/src/compile/registry";
import { IngestorEngine } from "@siteforge/ingestor";
import { GET as getReadinessRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/readiness/route";
import {
  authenticateAccount,
  createTenantSubAccount,
  deleteTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { buildFiles, candidateRevision, writeJson } from "../apps/platform/src/lib/build-files";
import { mediaGaps } from "../apps/platform/src/lib/build-gates";
import { assessDossierReadiness, writeReadinessArtifact } from "../apps/platform/src/lib/build-readiness";
import { verifyCandidate } from "../apps/platform/src/lib/build-versions";
import { countUniqueRealPhotos, isRealPhotoAsset } from "../apps/platform/src/lib/material-media";
import {
  buildFindings,
  classifyFindings,
  filterBlockingFindings,
  reconcileBuildFindings,
  runSiteBuild,
} from "../apps/platform/src/lib/site-build-orchestrator";
import { evaluateSiteQuality } from "../apps/platform/src/lib/site-designer-skill";
import { syncAllGapsToSupplement } from "../apps/platform/src/lib/site-supplement";
import { apparelFixture } from "./fixtures/apparel";
import { componentsFixture } from "./fixtures/components";
import {
  createWpWorkspaceFixtures,
  type WpStandardWorkspaceSlug,
  type WpWorkspaceFixtureSuite,
} from "./fixtures/wp-workspaces";

const LEGACY_OWNERS = new Set([
  "media-curator-agent",
  "ia-cro-planner-agent",
  "industry-architect-agent",
  "reference-style-agent",
]);
const generator = new SiteGeneratorEngine();

let fixtureSuite: WpWorkspaceFixtureSuite;

beforeAll(() => {
  fixtureSuite = createWpWorkspaceFixtures();
});

afterAll(() => {
  fixtureSuite?.cleanup();
});

/** 枚举全部自包含多行业标准工作区夹具标识。 */
function listStandardWorkspaceSlugs(): WpStandardWorkspaceSlug[] {
  return [...fixtureSuite.slugs];
}

/** 从隔离测试夹具根目录只读加载档案、蓝图、编译站点与路径。 */
function loadRealWorkspace(slug: WpStandardWorkspaceSlug) {
  return fixtureSuite.load(slug);
}

/** 构造通过位图尺寸与最小体积核验的测试 PNG 缓冲。 */
function makeFakePng(seed: number, width = 1200, height = 800): Buffer {
  const buf = Buffer.alloc(8192);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf.writeUInt32BE(seed, 32);
  return buf;
}

/** 计算缓冲区 SHA-256 十六进制摘要。 */
function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

/** 为隔离候选写入结构合法、通过双视口与全站 SSR 核验的 storefront.json 浏览器实测凭证。 */
function writePassingBrowserProof(rootDir: string, slug: string, run: SiteBuildRun) {
  const files = buildFiles(rootDir, slug, run.run_id);
  const rawSite = readFileSync(files.candidate.siteCompiledJsonFile);
  const compiled = CompiledTenantSiteSchema.parse(JSON.parse(rawSite.toString("utf8")));
  const productPages = compiled.pages.filter((p) => p.pageType === "product-detail").length;
  const proof = {
    run_id: run.run_id,
    tenantId: slug,
    siteHash: sha256(rawSite),
    passed: true,
    ssr: {
      expected: compiled.pages.length,
      checked: compiled.pages.length,
      products: productPages,
      anchors: compiled.pages.length * 3,
      forms: compiled.pages.length,
      images: Math.max(1, productPages),
      anonymous_checks: 2,
      passed: true,
      errors: [],
    },
    runs: [
      [375, 812],
      [1440, 900],
    ].flatMap(([width, height]) =>
      compiled.locales.map((locale) => ({
        width,
        height,
        locale,
        passed: true,
        inquiry: { prefilled: true, submitted: true },
        pages: ["home", "category", "detail", "contact"].map((kind) => ({
          kind,
          headerHeight: 64,
          overflow: 0,
          clippedCards: [],
          clippedFacts: [],
          brokenImages: [],
          cropped: [],
          wrappedCodes: [],
          contrastFailures: [],
          headerOverlaps: [],
          placeholder: false,
        })),
      }))
    ),
  };
  writeJson(join(files.candidate.artifactsDir, "storefront.json"), proof);
}

describe("WP-01：复验继承全部未关闭问题与关闭证据引擎", () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), "sf-wp01-"));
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

  it("browser-check 通过绝不能关闭视觉语义、行业冲突、内容守卫、事实或人工核验问题", () => {
    const browserOnly = new Set(["browser-check"]);
    expect(canCloseFindingWithChecks("browser-check", browserOnly)).toBe(true);
    expect(canCloseFindingWithChecks("visual-industry-mismatch", browserOnly)).toBe(false);
    expect(canCloseFindingWithChecks("industry-conflict", browserOnly)).toBe(false);
    expect(canCloseFindingWithChecks("content-ai-fluff", browserOnly)).toBe(false);
    expect(canCloseFindingWithChecks("facts", browserOnly)).toBe(false);
    expect(canCloseFindingWithChecks("photo-conflict", browserOnly)).toBe(false);

    expect(canCloseFindingWithChecks("visual-industry-mismatch", new Set(["visual-semantic"]))).toBe(true);
    expect(canCloseFindingWithChecks("industry-conflict", new Set(["industry-audit"]))).toBe(true);
  });

  it("llm-live-robotics 注入错误行业标题：返工无变化且仅跑浏览器复验时原语义阻断保留，仅匹配证据通过后关闭并记录证据", async () => {
    const slug = "llm-live-robotics";
    const srcWorkspace = join(fixtureSuite.root, "workspaces", slug);
    const dstWorkspace = join(tmpRoot, "workspaces", slug);
    cpSync(srcWorkspace, dstWorkspace, { recursive: true });

    const paths = resolveTenantWorkspacePaths(tmpRoot, slug);
    const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(paths.dossierFile, "utf8")));
    const blueprint = readWorkspaceBlueprint(paths);
    if (!blueprint) throw new Error("llm-live-robotics blueprint missing");

    // 1. 注入错误行业标题（机器人站混入机加工目录）
    dossier.valueProposition = {
      headline: {
        en: "Precision CNC Machining Catalog & Lathe Parts",
        zh: "精密机加工目录与车削零部件",
      },
      subheadline: dossier.valueProposition?.subheadline ?? {
        en: "Industrial robotics catalog",
        zh: "工业机器人目录",
      },
    };
    writeJson(paths.dossierFile, dossier);

    const built = await runSiteBuild({
      workspaceRoot: tmpRoot,
      slug,
      mode: "rebuild",
      source: "admin",
      dossier,
      collectReference: async () => ({ blueprint, summary: "测试隔离蓝图" }),
      control: { actor: "admin" },
    });

    // 2. 模拟返工无变化后，将视觉/行业语义阻断（非 photo-conflict）写入封存 run.json 的 open_findings
    const injectedVisualIndustry: BuildFinding = {
      code: "visual-industry-mismatch",
      owner: "brand-copywriter-agent",
      severity: "blocker",
      status: "blocked",
      resolution: "open",
      page: `/${dossier.defaultLocale}`,
      message: "首屏标题出现「精密机加工目录」，与机器人制造企业档案行业冲突",
      evidence: "visual-critic: 精密机加工目录 != industrial robotics",
      auto_fix: false,
      requires_human: true,
    };
    const injectedIndustryConflict: BuildFinding = {
      code: "industry-conflict",
      owner: "brand-copywriter-agent",
      severity: "blocker",
      status: "blocked",
      resolution: "open",
      page: `/${dossier.defaultLocale}`,
      message: "行业定位冲突：工业机器人站出现机加工目录术语",
      evidence: "headline contains CNC Machining Catalog",
      auto_fix: false,
      requires_human: true,
    };
    const injectedVisualCopy: BuildFinding = {
      code: "visual-copy-mismatch",
      owner: "brand-copywriter-agent",
      severity: "blocker",
      status: "blocked",
      resolution: "open",
      page: `/${dossier.defaultLocale}`,
      message: "视觉文案与首屏机器人实拍主体不符",
      evidence: "visual-critic: copy mismatch",
      auto_fix: false,
      requires_human: true,
    };

    // 直接验证 reconcileBuildFindings 在返工无变化时保留并升级人工复核
    const unchangedReconcile = reconcileBuildFindings({
      previousFindings: [injectedVisualIndustry, injectedIndustryConflict],
      freshFindings: [],
      passedChecks: new Set(["browser-check", "compile-gate"]),
      escalateOpenBlockersToHuman: true,
      escalationNote: "返工无变化，仅执行浏览器复验",
    });
    expect(unchangedReconcile.openFindings.map((f) => f.code)).toEqual(
      expect.arrayContaining(["visual-industry-mismatch", "industry-conflict"])
    );
    expect(unchangedReconcile.openFindings.every((f) => f.resolution === "open" && f.requires_human === true)).toBe(true);
    expect(unchangedReconcile.closedFindings).toHaveLength(0);

    // 写入封存 run.json + 有效浏览器实测 storefront.json，调用 build-versions.verifyCandidate
    const files = buildFiles(tmpRoot, slug, built.run.run_id);
    const sealedWithSemanticBlockers: SiteBuildRun = {
      ...built.run,
      open_findings: [
        ...built.run.open_findings,
        injectedVisualIndustry,
        injectedIndustryConflict,
        injectedVisualCopy,
      ],
    };
    writeJson(files.result, sealedWithSemanticBlockers);
    writePassingBrowserProof(tmpRoot, slug, built.run);

    // 3. 仅跑浏览器复验（无 visual-semantic / industry-audit）：verifyCandidate 必须继承全部未关闭问题（不止 photo-conflict！）
    const browserOnlyVerified = verifyCandidate(slug, built.run.run_id);
    const stillOpenCodes = browserOnlyVerified.open_findings.map((f) => f.code);
    expect(stillOpenCodes).toEqual(
      expect.arrayContaining([
        "visual-industry-mismatch",
        "industry-conflict",
        "visual-copy-mismatch",
      ])
    );
    expect(
      browserOnlyVerified.open_findings
        .filter((f) =>
          ["visual-industry-mismatch", "industry-conflict", "visual-copy-mismatch"].includes(f.code)
        )
        .every((f) => f.resolution === "open")
    ).toBe(true);
    expect(browserOnlyVerified.outcome).toBe("blocked");
    expect(browserOnlyVerified.quality.deliverable).toBe(false);
    // 浏览器检查自身已关闭并记录证据，但绝未关闭视觉/行业问题
    expect(
      (browserOnlyVerified.closed_findings ?? []).some(
        (f) => f.code === "visual-industry-mismatch" || f.code === "industry-conflict"
      )
    ).toBe(false);

    // 4. 未修复错行业标题前，WP-08 内容守卫仍会持续检出真实 industry-conflict，不会仅凭传参被错误放行；
    //    修复为干净的工业机器人标题并重编后，传入匹配的视觉语义与行业一致性通过证据即可完整关闭全部问题并写入 resolution/closed_by/closed_evidence
    const unrepairedVerify = verifyCandidate(slug, built.run.run_id, {
      extraPassedChecks: ["visual-semantic", "industry-audit"],
      checkEvidence: {
        "visual-semantic": "多模态复审确认首屏标题与机器人实拍画面一致（screenshot-1440.png）",
        "industry-audit": "行业词典复审尝试关闭未修复版本",
      },
    });
    expect(unrepairedVerify.open_findings.some((f) => f.code === "industry-conflict")).toBe(true);

    // 4b. 修复错误行业标题与原档案 sectionCopy 遗留的机加工术语并重新编译候选，随后继承原未关闭问题并用对应证据闭环关闭
    const cleanDossier: EnterpriseDossier = {
      ...structuredClone(dossier),
      subVertical: undefined,
      sectionCopy: undefined,
      valueProposition: {
        headline: {
          en: "6-Axis Industrial Cobot Cells for Precision Welding & Tending",
          zh: "六轴工业协作机器人焊接与上下料工作站",
        },
        subheadline: {
          en: "ISO 10218-1 calibrated robotic arms with traceable repeatability specs.",
          zh: "通过 ISO 10218-1 激光标定的工业协作机械臂与可溯源规格体系。",
        },
      },
    };
    const cleanBlueprint: TemplateBlueprint = structuredClone(blueprint);
    writeJson(paths.dossierFile, cleanDossier);
    const repairedBuild = await runSiteBuild({
      workspaceRoot: tmpRoot,
      slug,
      mode: "rebuild",
      source: "admin",
      dossier: cleanDossier,
      collectReference: async () => ({ blueprint: cleanBlueprint, summary: "修复后隔离蓝图" }),
      copywriter: async () => ({
        executionModeUsed: "deterministic",
        llmCalls: 0,
        fieldsUpdated: 2,
        fluffStripped: 0,
        orphanLocalesRemoved: 0,
        proofGuardRejections: 0,
        subVertical: "default",
        summary: "已按机器人行业事实修复标题与区块文案",
      }),
      control: { actor: "admin" },
    });
    const repairedFiles = buildFiles(tmpRoot, slug, repairedBuild.run.run_id);
    const repairedSealed: SiteBuildRun = {
      ...repairedBuild.run,
      open_findings: [
        ...repairedBuild.run.open_findings.filter((f) => f.code !== "industry-conflict"),
        injectedVisualIndustry,
        injectedIndustryConflict,
        injectedVisualCopy,
      ],
    };
    writeJson(repairedFiles.result, repairedSealed);
    writePassingBrowserProof(tmpRoot, slug, repairedSealed);

    const semanticVerified = verifyCandidate(slug, repairedBuild.run.run_id, {
      extraPassedChecks: ["visual-semantic", "industry-audit"],
      checkEvidence: {
        "visual-semantic": "多模态复审确认首屏标题与机器人实拍画面一致（screenshot-1440.png）",
        "industry-audit": "行业词典复审确认已移除机加工目录术语",
      },
    });
    expect(
      semanticVerified.open_findings.some((f) =>
        ["visual-industry-mismatch", "industry-conflict", "visual-copy-mismatch"].includes(f.code)
      )
    ).toBe(false);

    const closedVisual = (semanticVerified.closed_findings ?? []).find(
      (f) => f.code === "visual-industry-mismatch"
    );
    const closedIndustry = (semanticVerified.closed_findings ?? []).find(
      (f) => f.code === "industry-conflict"
    );
    expect(closedVisual).toMatchObject({
      resolution: "closed",
      closed_by: "visual-semantic",
      closed_evidence: "多模态复审确认首屏标题与机器人实拍画面一致（screenshot-1440.png）",
    });
    expect(closedIndustry).toMatchObject({
      resolution: "closed",
      closed_by: "industry-audit",
      closed_evidence: "行业词典复审确认已移除机加工目录术语",
    });
  }, 20_000);
});

describe("WP-02：多行业标准工作区与评审夹具问题编码化与规范 6-Agent 责任人校验", () => {
  it("全部自包含多行业标准工作区均产生 0 未分类（other/unstructured-gate）、0 历史 7-Agent 责任人且编码全部在册", () => {
    const slugs = listStandardWorkspaceSlugs();
    expect(slugs.length).toBeGreaterThanOrEqual(6);

    for (const slug of slugs) {
      const { paths, dossier, blueprint, site } = loadRealWorkspace(slug);
      const quality = evaluateSiteQuality({
        dossier,
        blueprint,
        site,
        workspaceRoot: fixtureSuite.root,
      });
      const classified = classifyFindings(quality.blockers, blueprint, quality.findings);
      const allFindings = buildFindings(quality, blueprint, dossier, paths);
      const blockers = filterBlockingFindings(allFindings, dossier);

      for (const finding of [...quality.findings, ...classified, ...allFindings, ...blockers]) {
        expect(finding.code, `${slug} 发现非法未分类编码 ${finding.code}`).not.toBe("other");
        expect(finding.code, `${slug} 发现 unstructured-gate 兜底`).not.toBe("unstructured-gate");
        expect(LEGACY_OWNERS.has(finding.owner), `${slug} 发现历史 7-Agent 责任人 ${finding.owner}`).toBe(false);
        expect(CanonicalFindingOwnerEnum.safeParse(finding.owner).success).toBe(true);
        const rule = lookupFindingRule(finding.code);
        expect(rule.code, `${slug} 编码 ${finding.code} 未命中已知规则`).not.toBe("unknown-finding");
      }

      // 校验：quality.findings 中的阻断项全部以结构化形式进入 buildFindings，且与基线阻断口径一致
      const expectedQualityBlockerCodes = new Set(
        quality.findings
          .filter((f) => f.severity !== "warning" && f.status !== "review" && f.code !== "manual-review-summary")
          .map((f) => f.code)
      );
      const actualBlockerCodes = new Set(blockers.map((f) => f.code));
      for (const code of expectedQualityBlockerCodes) {
        expect(actualBlockerCodes.has(code), `${slug} 缺失质量阻断编码 ${code}`).toBe(true);
      }
    }
  });

  it("两个评审夹具（诺希服装 & 弈昇零部件）同样 0 未分类且全部为规范 6-Agent 责任人", () => {
    const fixtures = [apparelFixture(), componentsFixture()];
    const tmpRoot = mkdtempSync(join(tmpdir(), "sf-wp02-fix-"));
    try {
      for (const { dossier, blueprint } of fixtures) {
        const site = generator.compileSiteManifest(dossier, blueprint);
        const paths = resolveTenantWorkspacePaths(tmpRoot, dossier.tenantId);
        mkdirSync(paths.rawMediaDir, { recursive: true });
        mkdirSync(paths.dossierDir, { recursive: true });
        const quality = evaluateSiteQuality({ dossier, blueprint, site });
        const allFindings = buildFindings(quality, blueprint, dossier, paths);
        expect(allFindings.length).toBeGreaterThan(0);
        for (const finding of allFindings) {
          expect(finding.code).not.toBe("other");
          expect(finding.code).not.toBe("unstructured-gate");
          expect(LEGACY_OWNERS.has(finding.owner)).toBe(false);
          expect(CanonicalFindingOwnerEnum.safeParse(finding.owner).success).toBe(true);
        }
      }
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe("WP-03：素材来源模型、存量迁移、lumen-optics 生成图隔离与多尺寸去重", () => {
  it("存量迁移规则：有出处非 SVG -> legacy-verified；无出处非 SVG -> unknown（仅警告不阻断）；SVG -> generated + decoration", () => {
    const legacyPhoto: MediaAsset = {
      path: "/media/p1.jpg",
      alt: { en: "Legacy" },
      width: 1200,
      height: 800,
      isHero: true,
      verifiedSource: "catalog.pdf#p1",
    };
    const sourcelessPhoto: MediaAsset = {
      path: "/media/unverified.jpg",
      alt: { en: "Unknown" },
      width: 1200,
      height: 800,
      isHero: false,
    };
    const svgPlate: MediaAsset = {
      path: "/media/brand-plate.svg",
      alt: { en: "Plate" },
      width: 1200,
      height: 800,
      isHero: false,
    };

    expect(resolveMediaProvenance(legacyPhoto)).toBe("legacy-verified");
    expect(isVerifiedRealPhoto(legacyPhoto)).toBe(true);

    expect(resolveMediaProvenance(sourcelessPhoto)).toBe("unknown");
    expect(isVerifiedRealPhoto(sourcelessPhoto)).toBe(false);

    expect(resolveMediaProvenance(svgPlate)).toBe("generated");
    expect(resolveMediaUsage(svgPlate)).toBe("decoration");
    expect(isVerifiedRealPhoto(svgPlate)).toBe(false);
  });

  it("全部标准工作区迁移前后实拍计数与门禁结果一致（unknown 仅发警告不新增阻断）", () => {
    const slugs = listStandardWorkspaceSlugs();
    expect(slugs.length).toBeGreaterThanOrEqual(6);

    let observedUnknownWarnings = 0;
    for (const slug of slugs) {
      const { paths, dossier } = loadRealWorkspace(slug);
      // 基线：历史已核验非 SVG 位图唯一路径数
      const legacyVerifiedPaths = new Set<string>();
      const collectLegacy = (asset?: MediaAsset) => {
        if (!asset) return;
        if (!/\.svg(?:[?#]|$)/i.test(asset.path) && /^(?:\/|https?:\/\/)/i.test(asset.path)) {
          const prov = resolveMediaProvenance(asset);
          if (prov === "original" || prov === "derived-faithful" || prov === "legacy-verified") {
            legacyVerifiedPaths.add(getMediaOriginKey(asset));
          }
        }
      };
      collectLegacy(dossier.heroMedia);
      for (const m of dossier.factoryMedia ?? []) collectLegacy(m);
      for (const p of dossier.products) {
        for (const m of p.mediaAssets) collectLegacy(m);
      }
      for (const c of dossier.caseStudies ?? []) collectLegacy(c.image);
      for (const s of dossier.stories ?? []) collectLegacy(s.image);

      expect(countUniqueRealPhotos(dossier), `${slug} 实拍计数应与迁移基线一致`).toBe(
        legacyVerifiedPaths.size
      );

      const gaps = mediaGaps(dossier, paths);
      const unknownWarnings = gaps.filter((g) => g.code === "photo-provenance-unknown");
      observedUnknownWarnings += unknownWarnings.length;
      for (const w of unknownWarnings) {
        expect(w.severity).toBe("warning");
        expect(w.status).toBe("review");
      }
    }
    expect(observedUnknownWarnings).toBeGreaterThan(0);
  });

  it("lumen-optics 增加生成背景（provenance: generated）后实拍数不变且原有缺图记录保留", () => {
    const { paths, dossier } = loadRealWorkspace("lumen-optics");
    const baselinePhotos = countUniqueRealPhotos(dossier);
    const baselineMissing = mediaGaps(dossier, paths).filter((g) => g.code === "photo-missing");
    expect(baselinePhotos).toBe(0);
    expect(baselineMissing.length).toBe(3);

    // 注入一张生成图（即使扩展名为 .jpg），仍不得计入实拍，也不得消除缺图记录
    const cloned = structuredClone(dossier);
    const generatedBg: MediaAsset = {
      id: "gen-bg-01",
      path: "/media/generated-optical-bg.jpg",
      alt: { en: "Abstract optical light refraction background (illustration)", zh: "抽象光学折射氛围背景（示意图）" },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "generated",
      usage: "decoration",
    };
    cloned.heroMedia = generatedBg;
    cloned.products[0].mediaAssets.push({
      ...generatedBg,
      id: "gen-bg-02",
      path: "/media/generated-product-bg.jpg",
      isHero: false,
    });

    expect(isRealPhotoAsset(generatedBg)).toBe(false);
    expect(countUniqueRealPhotos(cloned)).toBe(0);

    const afterGaps = mediaGaps(cloned, paths);
    const afterMissing = afterGaps.filter((g) => g.code === "photo-missing");
    expect(afterMissing.length).toBe(baselineMissing.length);

    // 若生成图冒充产品实拍证据（usage: product-evidence），必须触发阻断 photo-provenance-invalid
    cloned.products[1].mediaAssets.push({
      id: "gen-fake-evidence",
      path: "/media/fake-product.jpg",
      alt: { en: "Fake product" },
      width: 1200,
      height: 800,
      isHero: false,
      provenance: "generated",
      usage: "product-evidence",
    });
    const invalidEvidenceGap = mediaGaps(cloned, paths).find(
      (g) => g.code === "photo-provenance-invalid"
    );
    expect(invalidEvidenceGap).toBeDefined();
    expect(invalidEvidenceGap?.severity).toBe("blocker");
  });

  it("同一原图 + 3 个派生尺寸（desktop / mobile / thumb）去重为 1 张实拍且原件哈希完全不变", () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "sf-wp03-dedup-"));
    try {
      const origFile = join(tmpDir, "orig-product.png");
      const origBytes = makeFakePng(42, 1600, 1200);
      writeFileSync(origFile, origBytes);
      const origHashBefore = sha256(readFileSync(origFile));

      const desktopBytes = makeFakePng(43, 1200, 900);
      const mobileBytes = makeFakePng(44, 640, 800);
      const thumbBytes = makeFakePng(45, 320, 240);

      const originalAsset: MediaAsset = {
        id: "asset-orig-001",
        path: "/media/orig-product.png",
        alt: { en: "Original product photo" },
        width: 1600,
        height: 1200,
        isHero: true,
        provenance: "original",
        usage: "product-evidence",
        verifiedSource: "catalog.pdf#p1@SKU-1",
      };
      const variants: MediaAsset[] = [
        {
          id: "asset-orig-001-desktop",
          path: "/media/orig-product-desktop.webp",
          alt: { en: "Original product photo (desktop)" },
          width: 1200,
          height: 900,
          isHero: false,
          provenance: "derived-faithful",
          usage: "product-evidence",
          verifiedSource: "catalog.pdf#p1@SKU-1",
          derivation: {
            sourceAssetId: "asset-orig-001",
            sourceHash: origHashBefore,
            steps: ["orient", "resize:1200x900", "webp:q82"],
            outputHash: sha256(desktopBytes),
            version: "v1",
          },
        },
        {
          id: "asset-orig-001-mobile",
          path: "/media/orig-product-mobile.webp",
          alt: { en: "Original product photo (mobile)" },
          width: 640,
          height: 800,
          isHero: false,
          provenance: "derived-faithful",
          usage: "product-evidence",
          verifiedSource: "catalog.pdf#p1@SKU-1",
          derivation: {
            sourceAssetId: "asset-orig-001",
            sourceHash: origHashBefore,
            steps: ["orient", "crop:4x5", "webp:q80"],
            outputHash: sha256(mobileBytes),
            version: "v1",
          },
        },
        {
          id: "asset-orig-001-thumb",
          path: "/media/orig-product-thumb.webp",
          alt: { en: "Original product photo (thumb)" },
          width: 320,
          height: 240,
          isHero: false,
          provenance: "derived-faithful",
          usage: "product-evidence",
          verifiedSource: "catalog.pdf#p1@SKU-1",
          derivation: {
            sourceAssetId: "asset-orig-001",
            sourceHash: origHashBefore,
            steps: ["resize:320x240", "webp:q75"],
            outputHash: sha256(thumbBytes),
            version: "v1",
          },
        },
      ];

      expect(new Set([originalAsset, ...variants].map(getMediaOriginKey))).toEqual(
        new Set(["asset-orig-001"])
      );

      const { dossier } = loadRealWorkspace("lumen-optics");
      const dedupDossier = structuredClone(dossier);
      dedupDossier.heroMedia = originalAsset;
      dedupDossier.factoryMedia = [];
      dedupDossier.caseStudies = [];
      dedupDossier.stories = [];
      for (const p of dedupDossier.products) p.mediaAssets = [];
      dedupDossier.products[0].mediaAssets = [originalAsset, ...variants];

      expect(countUniqueRealPhotos(dedupDossier)).toBe(1);
      expect(sha256(readFileSync(origFile))).toBe(origHashBefore);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("WP-04：建站前就绪度门禁、降级规则、readiness.json 产物与 admin/tenant 403 权限边界", () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), "sf-wp04-"));
    mkdirSync(join(tmpRoot, "workspaces"), { recursive: true });
    vi.stubEnv("SITEFORGE_ROOT", tmpRoot);
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    vi.stubEnv("AGENT_PROVIDER", "");
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "wp04-admin-pass");
    vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", "wp04-tenant-pass");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("诺希（服装）与弈昇（零部件）在构建前即暴露全部资料类缺项并附带 page/slot 与结构化 SupplementItem", () => {
    const nuoxi = apparelFixture().dossier;
    const nuoxiPaths = resolveTenantWorkspacePaths(tmpRoot, nuoxi.tenantId);
    mkdirSync(nuoxiPaths.dossierDir, { recursive: true });
    mkdirSync(nuoxiPaths.rawMediaDir, { recursive: true });

    const nuoxiReadiness = BuildReadinessSchema.parse(
      evaluateBuildReadiness(nuoxi, { workspacePaths: nuoxiPaths, checkCatalogReview: true })
    );
    const nuoxiCodes = new Set(nuoxiReadiness.gaps.map((g) => g.code));
    // 诺希资料缺：规格、认证、案例、目录复核、人工待核验、工厂图缺出处
    expect(nuoxiCodes.has("spec-missing")).toBe(true);
    expect(nuoxiCodes.has("certifications-missing")).toBe(true);
    expect(nuoxiCodes.has("case-studies-missing")).toBe(true);
    expect(nuoxiCodes.has("catalog-review-missing")).toBe(true);
    expect(nuoxiCodes.has("manual-review")).toBe(true);
    // 全部缺项必须明确标注目标 page 和 slot
    for (const gap of nuoxiReadiness.gaps) {
      expect(gap.page, `gap ${gap.code} 缺少 page`).toBeTruthy();
      expect(gap.slot, `gap ${gap.code} 缺少 slot`).toBeTruthy();
    }
    const items = buildSupplementItems(nuoxiReadiness);
    expect(items.length).toBe(nuoxiReadiness.gaps.length);
    for (const item of items) {
      const parsed = SupplementItemSchema.parse(item);
      expect(parsed.page).toBeTruthy();
      expect(parsed.slot).toBeTruthy();
      expect(parsed.what_missing).toBeTruthy();
      expect(parsed.why_needed).toBeTruthy();
      expect(parsed.accepted_formats).toBeTruthy();
    }

    const yisheng = componentsFixture().dossier;
    const yishengReadiness = assessDossierReadiness(yisheng);
    expect(yishengReadiness.status).toBe("ready-with-downgrade");
    expect(yishengReadiness.can_build_release).toBe(true);
    expect(yishengReadiness.gaps.some((g) => g.code === "certifications-missing")).toBe(true);
    expect(yishengReadiness.gaps.some((g) => g.code === "case-studies-missing")).toBe(true);

    // 同步全量补料清单应写出 readiness-supplement.json 与 readiness-supplement.md 及结构化 supplement_items
    const synced = syncAllGapsToSupplement(nuoxiPaths, nuoxi);
    expect(synced.supplement_items.length).toBeGreaterThan(0);
    expect(existsSync(join(nuoxiPaths.artifactsDir, "readiness-supplement.json"))).toBe(true);
    expect(existsSync(join(nuoxiPaths.artifactsDir, "readiness-supplement.md"))).toBe(true);
  });

  it("显式降级规则：无证书/无案例/无出处规格仅降级放行；仅零产品或零联系方式才判 not-ready", () => {
    const base = componentsFixture().dossier;
    // 无证书、无案例、去掉全部规格 -> 仍为 ready-with-downgrade（可降级构建）
    const downgraded = structuredClone(base);
    downgraded.trustSignals.certifications = [];
    downgraded.caseStudies = [];
    for (const p of downgraded.products) p.specs = [];
    const rDowngrade = evaluateBuildReadiness(downgraded);
    expect(rDowngrade.status).toBe("ready-with-downgrade");
    expect(rDowngrade.can_build_release).toBe(true);
    expect(rDowngrade.downgrades.some((d) => d.includes("认证"))).toBe(true);
    expect(rDowngrade.downgrades.some((d) => d.includes("案例"))).toBe(true);
    expect(rDowngrade.downgrades.some((d) => d.includes("规格"))).toBe(true);

    // 零产品 -> not-ready
    const zeroProducts = structuredClone(base);
    zeroProducts.products = [];
    const rZeroProducts = evaluateBuildReadiness(zeroProducts);
    expect(rZeroProducts.status).toBe("not-ready");
    expect(rZeroProducts.can_build_release).toBe(false);
    expect(rZeroProducts.gaps.some((g) => g.code === "catalog-empty" && g.severity === "blocker")).toBe(true);

    // 零联系方式 -> not-ready
    const zeroContact = structuredClone(base);
    zeroContact.contact.email = "";
    zeroContact.contact.phone = "";
    const rZeroContact = evaluateBuildReadiness(zeroContact);
    expect(rZeroContact.status).toBe("not-ready");
    expect(rZeroContact.can_build_release).toBe(false);
    expect(rZeroContact.gaps.some((g) => g.code === "contact-missing" && g.severity === "blocker")).toBe(true);
  });

  it("runSiteBuild 将 readiness.json 写入 builds/<runId>/ 并纳入 candidateRevision 哈希，且 API 严格守卫 admin/tenant 403 边界", async () => {
    const slug = "demo-industrial";
    const { dossier, blueprint, paths: srcPaths } = loadRealWorkspace("atlas-valve");
    const clonedDossier = EnterpriseDossierSchema.parse({
      ...dossier,
      tenantId: slug,
      domain: `https://${slug}.example.com`,
    });
    const paths = resolveTenantWorkspacePaths(tmpRoot, slug);
    mkdirSync(paths.rawMediaDir, { recursive: true });
    mkdirSync(paths.dossierDir, { recursive: true });
    if (existsSync(srcPaths.rawMediaDir)) {
      cpSync(srcPaths.rawMediaDir, paths.rawMediaDir, { recursive: true });
    }
    writeJson(paths.dossierFile, clonedDossier);

    const built = await runSiteBuild({
      workspaceRoot: tmpRoot,
      slug,
      mode: "create",
      source: "admin",
      dossier: clonedDossier,
      collectReference: async () => ({ blueprint, summary: "测试蓝图" }),
      control: { actor: "admin" },
    });

    const files = buildFiles(tmpRoot, slug, built.run.run_id);
    expect(existsSync(files.readiness)).toBe(true);
    const storedReadiness = BuildReadinessSchema.parse(JSON.parse(readFileSync(files.readiness, "utf8")));
    expect(storedReadiness.slug).toBe(slug);

    // 校验 readiness.json 纳入 candidateRevision 哈希（篡改后哈希立即变化）
    const revBefore = candidateRevision(files.candidate);
    expect(revBefore).toBe(built.run.candidate_hash);
    writeReadinessArtifact(files.dir, {
      ...storedReadiness,
      downgrades: [...storedReadiness.downgrades, "tampered-probe"],
    });
    const revAfter = candidateRevision(files.candidate);
    expect(revAfter).not.toBe(revBefore);

    // 验证 /api/admin/sites/[slug]/readiness 权限边界（未登录 401 / 管理员 200 / 已授权租户 200 / 未授权租户 403）
    const adminToken = authenticateAccount("admin", "wp04-admin-pass").access_token;
    const assignedTenantToken = authenticateAccount("demo_operator", "wp04-tenant-pass").access_token;
    const outsider = createTenantSubAccount({
      username: `wp04_outsider_${randomUUID().slice(0, 6)}`,
      display_name: "越权租户",
      password: "OutsiderPass#2026",
      assigned_sites: ["other-site-only"],
    });
    try {
      const outsiderToken = authenticateAccount(outsider.username, "OutsiderPass#2026").access_token;
      const callRoute = (token?: string) =>
        getReadinessRoute(
          new Request(`http://localhost/api/admin/sites/${slug}/readiness`, {
            headers: token ? { authorization: `Bearer ${token}` } : {},
          }) as unknown as NextRequest,
          { params: Promise.resolve({ slug }) }
        );

      expect((await callRoute()).status).toBe(401);
      expect((await callRoute(adminToken)).status).toBe(200);
      expect((await callRoute(assignedTenantToken)).status).toBe(200);
      expect((await callRoute(outsiderToken)).status).toBe(403);
    } finally {
      deleteTenantSubAccount(outsider.id);
    }
  }, 20_000);
});

describe("WP-05：页面完整性清单单元测试与全部标准工作区产物零缺陷校验", () => {
  it("PAGE_MANIFEST 与 compile/registry.ts 全部 9 类页面一一对应，准确拦截缺页、sitemap 差集、hreflang 断链、站内/导航死链与重复 canonical", async () => {
    expect(PAGE_MANIFEST.map((m) => m.pageType)).toEqual(PAGE_COMPILERS.map((c) => c.pageType));

    const { dossier, blueprint, site } = loadRealWorkspace("atlas-valve");
    const sitemap = generator.generateSitemapXml(site);

    // 干净站点通过，且无文章时 articles / article-detail 显式标为 unchecked 跳过
    const cleanReport = evaluateAndBuildManifestReport(site, dossier, sitemap);
    expect(ManifestReportSchema.parse(cleanReport).passed).toBe(true);
    expect(cleanReport.failed).toBe(0);
    expect(cleanReport.sitemap_missing).toEqual([]);
    expect(cleanReport.sitemap_extra).toEqual([]);
    expect(cleanReport.checks.some((c) => c.code === "manifest-skip-articles" && c.status === "unchecked")).toBe(true);
    expect(cleanReport.checks.some((c) => c.code === "manifest-skip-article-detail" && c.status === "unchecked")).toBe(true);

    // 1. 前提满足但页面缺失 -> blocked（manifest-missing-page-contact）
    const missingContactSite: CompiledTenantSite = {
      ...structuredClone(site),
      pages: site.pages.filter((p) => p.pageType !== "contact"),
    };
    const missingContactReport = evaluatePageManifest(dossier, missingContactSite, sitemap);
    expect(missingContactReport.passed).toBe(false);
    expect(missingContactReport.checks.some((c) => c.code === "manifest-missing-page-contact" && c.status === "blocked")).toBe(true);

    // 2. Sitemap 缺页与多页 -> blocked
    const firstUrl = site.pages[0].canonicalUrl;
    const tamperedSitemap = sitemap.replace(
      `<loc>${firstUrl}</loc>`,
      `<loc>${site.domain}/en/ghost-page</loc>`
    );
    const sitemapReport = evaluatePageManifest(dossier, site, tamperedSitemap);
    expect(sitemapReport.sitemap_missing).toContain(firstUrl);
    expect(sitemapReport.sitemap_extra).toContain(`${site.domain}/en/ghost-page`);

    // 3. 双向 Hreflang 断裂与不对称 -> blocked
    const brokenHreflangSite = structuredClone(site);
    const enHome = brokenHreflangSite.pages.find((p) => p.route === `/${site.defaultLocale}`)!;
    const otherLocale = site.locales.find((l) => l !== site.defaultLocale);
    if (otherLocale) {
      enHome.alternates[otherLocale] = `${site.domain}/${otherLocale}/wrong`;
      const hreflangReport = evaluatePageManifest(dossier, brokenHreflangSite, sitemap);
      expect(
        hreflangReport.checks.some(
          (c) =>
            (c.code === "manifest-hreflang-broken" || c.code === "manifest-hreflang-asymmetric") &&
            c.status === "blocked"
        )
      ).toBe(true);
    }

    // 4. 导航死链 & 站内块链接死链 -> blocked
    const deadlinkSite = structuredClone(site);
    deadlinkSite.navigation[site.defaultLocale].push({
      label: "Dead Link",
      href: `/${site.defaultLocale}/non-existent-nav`,
    });
    const homeHero = deadlinkSite.pages.find((p) => p.route === `/${site.defaultLocale}`)!.blocks[0];
    (homeHero.props as Record<string, unknown>).secondaryCtaHref = `/${site.defaultLocale}/non-existent-cta`;
    const deadlinkReport = evaluatePageManifest(dossier, deadlinkSite, sitemap);
    expect(deadlinkReport.checks.some((c) => c.code === "manifest-nav-deadlink" && c.status === "blocked")).toBe(true);
    expect(deadlinkReport.checks.some((c) => c.code === "manifest-internal-deadlink" && c.status === "blocked")).toBe(true);

    // 5. Canonical 重复/不匹配 -> blocked
    const badCanonicalSite = structuredClone(site);
    badCanonicalSite.pages[1].canonicalUrl = badCanonicalSite.pages[0].canonicalUrl;
    const canonicalReport = evaluatePageManifest(dossier, badCanonicalSite, sitemap);
    expect(
      canonicalReport.checks.some(
        (c) =>
          (c.code === "manifest-canonical-mismatch" || c.code === "manifest-canonical-duplicate") &&
          c.status === "blocked"
      )
    ).toBe(true);

    // 6. 所有检查项及转换出的 BuildFinding 均使用规范 6-Agent 责任人（0 历史 7-Agent 字符串）
    const findings = manifestChecksToFindings(deadlinkReport);
    for (const f of findings) {
      expect(LEGACY_OWNERS.has(f.owner)).toBe(false);
      expect(CanonicalFindingOwnerEnum.safeParse(f.owner).success).toBe(true);
    }
    expect(blueprint).toBeDefined();
  });

  it("全部自包含标准工作区均通过 page-manifest 检查：0 缺失页、0 sitemap 差集、双向 hreflang、0 死链、唯一 canonical", () => {
    const slugs = listStandardWorkspaceSlugs();
    expect(slugs.length).toBeGreaterThanOrEqual(6);

    for (const slug of slugs) {
      const { paths, dossier, site } = loadRealWorkspace(slug);
      const sitemapFile = join(paths.siteDir, "public", "sitemap.xml");
      const sitemapXml = existsSync(sitemapFile)
        ? readFileSync(sitemapFile, "utf8")
        : generator.generateSitemapXml(site);

      const report = evaluateAndBuildManifestReport(site, dossier, sitemapXml);
      expect(ManifestReportSchema.safeParse(report).success, `${slug} manifest-report 契约校验失败`).toBe(true);

      const missingPageChecks = report.checks.filter((c) => c.code.startsWith("manifest-missing-page-"));
      expect(missingPageChecks, `${slug} 存在前提满足但页面缺失`).toHaveLength(0);
      expect(report.sitemap_missing, `${slug} sitemap 缺页`).toEqual([]);
      expect(report.sitemap_extra, `${slug} sitemap 多页`).toEqual([]);
      expect(
        report.checks.filter((c) => c.code.startsWith("manifest-hreflang-")),
        `${slug} hreflang 失败`
      ).toHaveLength(0);
      expect(
        report.checks.filter(
          (c) => c.code === "manifest-internal-deadlink" || c.code === "manifest-nav-deadlink"
        ),
        `${slug} 存在死链`
      ).toHaveLength(0);
      expect(
        report.checks.filter((c) => c.code.startsWith("manifest-canonical-")),
        `${slug} canonical 异常`
      ).toHaveLength(0);
      expect(report.failed, `${slug} 存在未通过页面清单检查`).toBe(0);
      expect(report.passed, `${slug} 页面清单未通过`).toBe(true);

      for (const check of report.checks) {
        expect(LEGACY_OWNERS.has(check.owner), `${slug} 发现历史 7-Agent 责任人 ${check.owner}`).toBe(false);
        expect(CanonicalFindingOwnerEnum.safeParse(check.owner).success).toBe(true);
      }
    }
  });

  it("runSiteBuild 将 manifest-report.json 写入 builds/<runId>/ 并纳入 candidateRevision 哈希", async () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), "sf-wp05-build-"));
    try {
      mkdirSync(join(tmpRoot, "workspaces"), { recursive: true });
      vi.stubEnv("SITEFORGE_ROOT", tmpRoot);
      vi.stubEnv("SITEFORGE_DATABASE_URL", "");
      vi.stubEnv("AGENT_PROVIDER", "");

      const slug = "manifest-build-check";
      const { dossier } = loadRealWorkspace("atlas-valve");
      const clonedDossier = EnterpriseDossierSchema.parse({
        ...dossier,
        tenantId: slug,
        domain: `https://${slug}.example.com`,
      });
      const blueprint = await new IngestorEngine().buildTemplateBlueprint({
        baseTemplateId: "b2b-industrial-payload-v2",
      });
      const built = await runSiteBuild({
        workspaceRoot: tmpRoot,
        slug,
        mode: "create",
        source: "admin",
        dossier: clonedDossier,
        collectReference: async () => ({ blueprint, summary: "测试蓝图" }),
        control: { actor: "admin" },
      });

      const files = buildFiles(tmpRoot, slug, built.run.run_id);
      expect(existsSync(files.manifestReport)).toBe(true);
      const report = ManifestReportSchema.parse(JSON.parse(readFileSync(files.manifestReport, "utf8")));
      expect(report.tenant_id).toBe(slug);
      expect(report.passed).toBe(true);
      expect(report.failed).toBe(0);
      expect(report.sitemap_missing).toEqual([]);
      expect(report.sitemap_extra).toEqual([]);

      const hashBefore = candidateRevision(files.candidate);
      expect(hashBefore).toBe(built.run.candidate_hash);
      writeJson(files.manifestReport, { ...report, generated_at: "2099-01-01T00:00:00.000Z" });
      expect(candidateRevision(files.candidate)).not.toBe(hashBefore);
    } finally {
      vi.unstubAllEnvs();
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  }, 20_000);
});
