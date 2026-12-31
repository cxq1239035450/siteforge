/**
 * @file 1 确定性总控主管 + 6 协作 Agent 源码锻造全链路集成测试
 * @description 验证 Stage 1 (AGT-01) → Stage 1.5 (AGT-03) → Stage 2 (AGT-02 ∥ AGT-04) →
 * Stage 3 & 4 (AGT-05 + AGT-06) 端到端编排、PDF 首图降级、产品防裁切 WebP/AVIF 派生、
 * AI 腔剥离、B2B 组件模板选型传递及 `build-run.json` / `readiness.json` 落盘与后台时间线信号解析。
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ActiveBuildRoleIdEnum,
  BuildReadinessSchema,
  EnterpriseDossierSchema,
  ForgeEditRequestSchema,
  SiteBuildRunSchema,
  type CreateSiteFromMaterialsInput,
  type EnterpriseDossier,
  type SessionProfile,
  type TaskItem,
} from "@siteforge/contracts";
import * as generatorModule from "@siteforge/generator";
import type { ForgeRunReport, ForgeSiteOptions, ForgeSitePlan } from "@siteforge/generator";
import { MATERIALS_MARKDOWN_TEMPLATE, parseStructuredMaterial } from "@siteforge/ingestor";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { BUILD_ROLE_COUNT } from "../apps/platform/src/admin/views/BuildControls";
import { extractForgePipelineSignals } from "../apps/platform/src/admin/views/BuildRunTimeline";
import { GET as forgePreviewGet } from "../apps/platform/src/app/forge-preview/[tenantId]/[runId]/[[...path]]/route";
import { authenticateAccount, signPreview } from "../apps/platform/src/lib/admin-auth";
import { listAuthorizedSites } from "../apps/platform/src/lib/admin-service";
import { buildFiles, fileSetHash, writeJson } from "../apps/platform/src/lib/build-files";
import { PREVIEW_COOKIE } from "../apps/platform/src/lib/build-preview";
import { buildVersions, inspectBuild, readLatestSiteBuildRun } from "../apps/platform/src/lib/build-versions";
import {
  buildForgeSixAgentBuildRun,
  createForgeCandidate,
  forgeBaseHash,
  syncDossierLocalResourcesToRawMedia,
} from "../apps/platform/src/lib/forge-build";
import { executeForgeEdit } from "../apps/platform/src/lib/forge-revisions";
import { inspectMaterialUpload, stageMaterialUploadFromPaths } from "../apps/platform/src/lib/material-uploads";

const forgeCustomSiteMock = vi.hoisted(() =>
  vi.fn<(options: ForgeSiteOptions) => Promise<ForgeRunReport>>()
);

vi.mock("@siteforge/generator", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@siteforge/generator")>();
  return {
    ...actual,
    forgeCustomSite: (options: ForgeSiteOptions) => forgeCustomSiteMock(options),
  };
});

/** 生成模拟 A4 横版白底文档画册整页 JPEG（带白边与多行深色正文/规格表），验证 PDF 首图降级守卫。 */
async function createMockBrochurePageJpeg(destPath: string): Promise<void> {
  const width = 1754;
  const height = 1240;
  const lines: string[] = [];
  for (let i = 0; i < 14; i += 1) {
    const y = 220 + i * 62;
    lines.push(`<rect x="160" y="${y}" width="420" height="14" fill="#1E293B" />`);
    lines.push(`<rect x="640" y="${y}" width="380" height="14" fill="#334155" />`);
    lines.push(`<rect x="1080" y="${y}" width="460" height="14" fill="#475569" />`);
    lines.push(`<line x1="150" y1="${y + 30}" x2="1600" y2="${y + 30}" stroke="#94A3B8" stroke-width="3" />`);
  }
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF" />`,
    `<rect x="150" y="110" width="1450" height="58" fill="#0F172A" />`,
    ...lines,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
}

/** 生成模拟暗蓝工业工厂产线实景横幅 JPEG（无白边，含橙/青高饱和视觉点缀）。 */
async function createMockFactorySceneJpeg(destPath: string): Promise<void> {
  const width = 1600;
  const height = 900;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0F2942"/><stop offset="100%" stop-color="#1E3A5F"/></linearGradient></defs>`,
    `<rect width="${width}" height="${height}" fill="url(#bg)" />`,
    `<rect x="0" y="560" width="${width}" height="340" fill="#243447" />`,
    `<rect x="120" y="230" width="460" height="360" rx="8" fill="#334E68" />`,
    `<rect x="650" y="200" width="520" height="400" rx="8" fill="#2C4969" />`,
    `<rect x="1220" y="260" width="320" height="340" rx="8" fill="#3E5C76" />`,
    `<rect x="200" y="290" width="140" height="90" fill="#D97706" />`,
    `<rect x="740" y="280" width="160" height="90" fill="#0284C7" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
}

/** 生成模拟工业竖版探杆仪表实拍 JPEG（509×1600 白底居中单体设备，必须采用 contain 防裁切）。 */
async function createMockTallProbeJpeg(destPath: string): Promise<void> {
  const width = 509;
  const height = 1600;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF" />`,
    `<rect x="150" y="120" width="210" height="220" rx="18" fill="#1D4ED8" />`,
    `<rect x="180" y="340" width="150" height="80" fill="#64748B" />`,
    `<rect x="235" y="420" width="40" height="1060" fill="#94A3B8" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer());
}

const samplePlan: ForgeSitePlan = {
  brandPositioning: { en: "Industrial process instrumentation OEM", zh: "工业过程仪表源头工厂" },
  heroHeadline: { en: "Precision Radar Level Transmitters", zh: "精密雷达液位变送器" },
  heroSubheadline: {
    en: "Built for chemical and refinery tanks with traceable calibration records.",
    zh: "面向化工与炼化储罐，提供可追溯出厂标定记录。",
  },
  selectedBannerPattern: "inline-rfq",
  selectedNavPattern: "utility-industrial",
  selectedWidgets: ["widget-consult-orb", "widget-cert-badge-strip"],
  selectedMotionStrategy: "l1-industrial-crisp",
  designSystem: {
    aesthetic: "precision-industrial",
    primaryHex: "#1E293B",
    accentHex: "#B45309",
    surfaceHex: "#FFFFFF",
    canvasHex: "#F4F5F7",
    inkHex: "#111827",
    headingStyle: "sans",
  },
  navigation: [
    { key: "home", label: { en: "Home", zh: "首页" }, hrefSuffix: "", children: [] },
    { key: "products", label: { en: "Products", zh: "产品" }, hrefSuffix: "/categories/level-meters", children: [] },
    { key: "about", label: { en: "Factory", zh: "工厂" }, hrefSuffix: "/about", children: [] },
    { key: "contact", label: { en: "Quote", zh: "询盘" }, hrefSuffix: "/contact", children: [] },
  ],
  customPages: [
    {
      slug: "calibration-lab",
      title: { en: "Calibration Lab", zh: "标定实验室" },
      subtitle: { en: "Traceable pressure and level testing", zh: "可追溯压力与液位标定" },
      sections: ["overview", "workflow"],
    },
  ],
  homeSections: ["header", "hero", "products", "factory", "footer"],
};

let rootDir: string;
let mediaSrcDir: string;

beforeEach(() => {
  forgeCustomSiteMock.mockReset();
  rootDir = mkdtempSync(join(tmpdir(), "sf-sup6-"));
  mediaSrcDir = mkdtempSync(join(tmpdir(), "sf-sup6-media-"));
  vi.stubEnv("SITEFORGE_ROOT", rootDir);
  vi.stubEnv("AGENT_PROVIDER", "codex-cli");
  vi.stubEnv("CODEX_CLI_PATH", process.execPath);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "postgres://127.0.0.1:5432/siteforge_test");
  vi.stubEnv("SITEFORGE_REDIS_URL", "redis://127.0.0.1:6379");
  vi.stubEnv("SITEFORGE_FORGE_COPY_AI", "0");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(rootDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
  rmSync(mediaSrcDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
});

describe("1-Supervisor + 6-Agent Forge Pipeline", () => {
  it("re-exports forge-media-art-director helpers cleanly from @siteforge/generator", () => {
    expect(typeof generatorModule.optimizeForgeMediaAssets).toBe("function");
    expect(typeof generatorModule.isLikelyDocumentPageImage).toBe("function");
    expect(typeof generatorModule.classifyForgeDisplayFit).toBe("function");
  });

  it("constructs a SiteBuildRunSchema-valid 6-agent record that lights up all BuildRunTimeline badges", () => {
    const runId = randomUUID();
    const now = "2026-12-30T14:00:00.000Z";
    const dossier = EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8"))
    );
    const readiness = generatorModule.evaluateBuildReadiness(dossier);
    const b2bPatterns = generatorModule.selectForgeB2bPatterns(dossier, {
      designBrief: "Precision light industrial layout [B2B Banner: inline-rfq] [B2B Widgets: widget-consult-orb, widget-rfq-basket]",
    });

    const report: ForgeRunReport = {
      tenantId: dossier.tenantId,
      mode: "full",
      startedAt: now,
      finishedAt: now,
      durationMs: 18500,
      siteDir: join(rootDir, "site"),
      outDir: join(rootDir, "out"),
      plan: samplePlan,
      codingRounds: [
        { name: "round-1", runId: randomUUID(), durationMs: 6000, summary: "home" },
        { name: "round-2", runId: randomUUID(), durationMs: 5500, summary: "catalog" },
        { name: "vision-rework-1", runId: randomUUID(), durationMs: 3200, summary: "anti-crop fix" },
      ],
      healAttempts: 1,
      buildPassed: true,
      inspections: [
        {
          pages: 8,
          visits: 16,
          submissions: 2,
          issues: ["SKU-1 产品图被 object-fit: cover 裁切（原比例 0.32 vs 容器 1.33），请改为 object-fit: contain 完整展示"],
          captures: [],
          verdict: { score: 78, issues: ["产品卡片存在裁切"] },
        },
        {
          pages: 8,
          visits: 16,
          submissions: 2,
          issues: [],
          captures: [],
          verdict: { score: 94, issues: [] },
        },
      ],
      gate: {
        ok: true,
        blockers: [],
        warnings: [],
        stats: { htmlPages: 8, pagesWithH1: 8, pagesWithJsonLd: 8, sourceFilesChecked: 12 },
      },
    };

    const built = buildForgeSixAgentBuildRun({
      runId,
      slug: dossier.tenantId,
      provider: "codex-cli",
      actor: "admin",
      startedAt: now,
      finishedAt: now,
      durationMs: 22400,
      dossier,
      readiness,
      stage1: { startedAt: now, durationMs: 120, status: "passed" },
      media: {
        startedAt: now,
        durationMs: 420,
        status: "passed",
        reconciledCollisions: 1,
        mediaProfile: {
          uniqueRealPhotos: 6,
          hasHeroPhoto: true,
          hasFactoryPhoto: true,
          dominantProductRatio: 0.75,
          productOrientation: "portrait",
          suggestedAccentHex: "#1D4ED8",
          visualMetaphorMode: "uniform-cutout",
          aspectRatioSpread: 0.12,
        },
        optimization: {
          heroDemotedFromDocument: true,
          previousHeroPath: "/media/brochure.jpg",
          selectedHeroPath: "/media/factory.jpg",
          directives: [],
          derivedWebpCount: 6,
          derivedAvifCount: 6,
          containProductCount: 4,
          summaryLines: ["Hero 守卫已降级文档整页 /media/brochure.jpg"],
        },
        productsWithPhotos: 4,
      },
      copywriter: {
        startedAt: now,
        durationMs: 85,
        status: "passed",
        result: {
          executionModeUsed: "deterministic",
          llmCalls: 0,
          fieldsUpdated: 5,
          fluffStripped: 3,
          orphanLocalesRemoved: 0,
          proofGuardRejections: 0,
          subVertical: "valve-fluid",
          summary: "确定性多语精修 5 处，清 AI 腔 3 处",
        },
      },
      architect: {
        startedAt: now,
        durationMs: 15,
        status: "passed",
        b2bPatterns,
        telemetry: {
          role: "site-architect-agent",
          status: "passed",
          durationMs: 1800,
          summary: "完成页面规划与 B2B 模板选型",
          llmCalls: 1,
          outputs: {
            recipeId: "industrial-precision",
            bannerPattern: "inline-rfq",
            navPattern: "utility-industrial",
            widgets: "widget-consult-orb,widget-rfq-basket",
            motionStrategy: "l1-industrial-crisp",
            customPagesCount: 1,
          },
        },
      },
      uiForge: {
        startedAt: now,
        telemetry: {
          role: "ui-forge-agent",
          status: "passed",
          durationMs: 15000,
          summary: "完成 3 轮编码并通过构建",
          llmCalls: 3,
          outputs: {
            codingRounds: 3,
            healAttempts: 1,
            buildPassed: true,
            tailwindV4: true,
          },
        },
      },
      critic: {
        startedAt: now,
        telemetry: {
          role: "critic-qa-agent",
          status: "passed",
          durationMs: 4200,
          summary: "双视口与 VLM 视觉评分 94/100 通过",
          llmCalls: 2,
          outputs: {
            buildPassed: true,
            gateOk: true,
            inspectionsCount: 2,
            blockersCount: 0,
            warningsCount: 0,
            visualScore: 94,
          },
        },
      },
      report,
      passed: true,
    });

    const parsed = SiteBuildRunSchema.parse(built);
    expect(parsed.steps.map((step) => step.role)).toEqual([
      "fact-dossier-agent",
      "media-art-director-agent",
      "brand-copywriter-agent",
      "site-architect-agent",
      "ui-forge-agent",
      "critic-qa-agent",
    ]);
    expect(parsed.parallel_groups).toEqual(["stage-2-creative"]);
    expect(parsed.total_llm_calls).toBe(6);
    expect(parsed.active_agent_count).toBe(6);
    expect(parsed.skipped_agent_count).toBe(0);
    expect(parsed.rework).toHaveLength(1);
    expect(parsed.rework[0]).toMatchObject({
      round: 1,
      outcome: "improved",
      score_before: 78,
      score_after: 94,
      blockers_before: 1,
      blockers_after: 0,
    });

    const signals = extractForgePipelineSignals(parsed);
    expect(signals.isForgePipeline).toBe(true);
    expect(signals.provider).toBe("Codex CLI");
    expect(signals.selectedBanner).toBe("inline-rfq");
    expect(signals.selectedWidgets).toEqual(["widget-consult-orb", "widget-rfq-basket"]);
    expect(signals.derivedWebpCount).toBe(6);
    expect(signals.derivedAvifCount).toBe(6);
    expect(signals.containProductCount).toBe(4);
    expect(signals.heroDemotedFromDocument).toBe(true);
    expect(signals.antiCropStatus).toBe("passed");
    expect(signals.vlmScore).toBe(94);
  });

  it("orchestrates all 6 agents end-to-end in createForgeCandidate: demotes PDF hero, strips AI fluff, selects B2B patterns, preserves derived WebP/AVIF, and persists valid build-run.json & readiness.json", async () => {
    const slug = "apex-radar-6agent";
    const runId = randomUUID();

    // 构造真实上传素材：A4 白底画册页（将被 Hero 守卫降级）、真实工业厂景图（提拔为 Hero）、竖版探杆产品图（含防裁切 contain + WebP/AVIF 派生）
    const brochureFile = join(mediaSrcDir, "brochure-page-1.jpg");
    const factoryFile = join(mediaSrcDir, "factory-workshop.jpg");
    const probeFile = join(mediaSrcDir, "SF-PROBE-900.jpg");
    const notesFile = join(mediaSrcDir, "company-brief.md");
    const catalogPdfFile = join(mediaSrcDir, "apex-catalog.pdf");
    await Promise.all([
      createMockBrochurePageJpeg(brochureFile),
      createMockFactorySceneJpeg(factoryFile),
      createMockTallProbeJpeg(probeFile),
    ]);
    writeFileSync(notesFile, "# Company Brief\nApex Radar Sensor Manufacturing\n", "utf8");
    writeFileSync(catalogPdfFile, "%PDF-1.4\n%Apex Radar Catalog\n%%EOF\n", "utf8");

    const stagedUpload = await stageMaterialUploadFromPaths(
      "admin",
      [
        { name: "company-brief.md", sourcePath: notesFile },
        { name: "apex-catalog.pdf", sourcePath: catalogPdfFile },
      ],
      [
        { name: "brochure-page-1.jpg", sourcePath: brochureFile },
        { name: "factory-workshop.jpg", sourcePath: factoryFile },
        { name: "SF-PROBE-900.jpg", sourcePath: probeFile },
      ]
    );
    const uploadDir = inspectMaterialUpload(stagedUpload.upload_id, "admin").dir;

    const draft = parseStructuredMaterial("source.md", MATERIALS_MARKDOWN_TEMPLATE).draft;
    draft.brand_en = "Apex Radar Instruments";
    draft.brand_zh = "艾派克斯雷达仪表";
    draft.legal_name = "Apex Radar Instruments Co., Ltd.";
    draft.company_summary_en =
      "World-class industry-leading revolutionary manufacturer of precision radar level transmitters for chemical tanks.";
    draft.company_summary_zh = "全球领先行业领先的精密雷达液位变送器制造工厂，服务化工储罐工况。";
    draft.resources = [
      {
        id: "apex-catalog",
        title: { en: "Apex Radar Product Catalog", zh: "艾派克斯产品样本" },
        category: "catalog",
        format: "PDF",
        href: "/media/apex-catalog.pdf",
        verifiedSource: "apex-catalog.pdf",
      },
    ];
    draft.products = [
      {
        ...draft.products[0],
        sku: "SF-PROBE-900",
        name_en: "SF-PROBE-900 Guided Wave Radar Probe",
        name_zh: "SF-PROBE-900 导波雷达液位探杆",
        summary_en: "Revolutionary world-class guided wave radar probe for corrosive liquid tanks.",
        summary_zh: "革命性世界一流导波雷达液位探杆，适用于腐蚀性液体储罐测量。",
      },
    ];

    const input: CreateSiteFromMaterialsInput = {
      build_track: "forge",
      forge_provider: "codex-cli",
      slug,
      domain: "https://apex-radar.example.com",
      locales: ["en", "zh"],
      default_locale: "en",
      upload_id: stagedUpload.upload_id,
      materials: draft,
      design_brief:
        "Precision light industrial layout with crisp typography. [B2B Banner: inline-rfq] [B2B Widgets: widget-consult-orb]",
    };

    const task: TaskItem = {
      id: runId,
      tenant: slug,
      kind: "build",
      build: { mode: "forge", provider: "codex-cli", progress: 0 },
      state: "running",
      stage: "init",
      actor: "admin",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      attempts: 1,
      revision: "a".repeat(64),
      events: [],
      units: 0,
      cost: 0,
    };

    let capturedForgeOptions: ForgeSiteOptions | undefined;
    let dossierSeenByForge: EnterpriseDossier | undefined;
    let derivedFilesBeforeScaffold: string[] = [];
    let catalogPdfSyncedToRawMedia = false;

    forgeCustomSiteMock.mockImplementation(async (options) => {
      capturedForgeOptions = options;
      const paths = generatorModule.resolveTenantWorkspacePaths(options.workspaceRoot, options.targetSlug);
      dossierSeenByForge = EnterpriseDossierSchema.parse(
        JSON.parse(readFileSync(paths.dossierFile, "utf8"))
      );
      catalogPdfSyncedToRawMedia = existsSync(join(paths.rawMediaDir, "apex-catalog.pdf"));
      const derivedDir = join(paths.siteDir, "public", "media", "derived");
      derivedFilesBeforeScaffold = existsSync(derivedDir) ? readdirSync(derivedDir).sort() : [];

      // 模拟 forgeCustomSite 写出底座与页面产物，并保留 public/media/derived/
      mkdirSync(join(paths.siteDir, "src", "app", "en"), { recursive: true });
      writeFileSync(join(paths.siteDir, "src", "app", "en", "page.tsx"), "export default function Page(){return <main><h1>Apex</h1></main>}");
      writeFileSync(join(paths.siteDir, "package.json"), JSON.stringify({ name: slug }));
      writeFileSync(join(paths.siteDir, "forge-locks.json"), JSON.stringify({ schemaVersion: 1, tenantId: slug, lockedFiles: {} }));

      const outDir = join(paths.artifactsDir, "builds", options.candidateRunId!, "candidate", "site", "out");
      const qaDir = join(paths.artifactsDir, "builds", options.candidateRunId!, "forge-qa", "0");
      mkdirSync(outDir, { recursive: true });
      mkdirSync(qaDir, { recursive: true });
      writeFileSync(join(outDir, "index.html"), "<html><body><h1>Apex Radar Instruments</h1></body></html>");
      writeFileSync(join(qaDir, "result.json"), JSON.stringify({ score: 92 }));

      options.onAgentTelemetry?.({
        role: "site-architect-agent",
        status: "passed",
        durationMs: 320,
        summary: "完成规划与 B2B 模板选型：inline-rfq + widget-consult-orb",
        llmCalls: 1,
        outputs: {
          recipeId: "industrial-precision",
          bannerPattern: options.b2bPatterns?.banner.id ?? "inline-rfq",
          navPattern: options.b2bPatterns?.nav.id ?? "utility-industrial",
          widgets: (options.b2bPatterns?.widgets.map((w) => w.id) ?? []).join(","),
          motionStrategy: options.b2bPatterns?.motion.id ?? "l1-industrial-crisp",
          customPagesCount: samplePlan.customPages.length,
        },
      });
      options.onAgentTelemetry?.({
        role: "ui-forge-agent",
        status: "passed",
        durationMs: 1200,
        summary: "Coding Agent 完成 2 轮源码锻造并通过静态构建",
        llmCalls: 2,
        outputs: {
          codingRounds: 2,
          healAttempts: 0,
          buildPassed: true,
          tailwindV4: false,
        },
      });
      options.onAgentTelemetry?.({
        role: "critic-qa-agent",
        status: "passed",
        durationMs: 450,
        summary: "双视口与反裁切评审通过（VLM 92/100）",
        llmCalls: 1,
        outputs: {
          buildPassed: true,
          gateOk: true,
          inspectionsCount: 1,
          blockersCount: 0,
          warningsCount: 0,
          visualScore: 92,
        },
      });

      const now = new Date().toISOString();
      return {
        tenantId: options.targetSlug,
        mode: "full",
        startedAt: now,
        finishedAt: now,
        durationMs: 2100,
        siteDir: paths.siteDir,
        outDir,
        plan: samplePlan,
        codingRounds: [
          { name: "round-1", runId: randomUUID(), durationMs: 600, summary: "home" },
          { name: "round-2", runId: randomUUID(), durationMs: 600, summary: "catalog" },
        ],
        healAttempts: 0,
        buildPassed: true,
        inspections: [
          {
            pages: 6,
            visits: 12,
            submissions: 2,
            issues: [],
            captures: [],
            verdict: { score: 92, issues: [] },
          },
        ],
        gate: {
          ok: true,
          blockers: [],
          warnings: [],
          stats: { htmlPages: 6, pagesWithH1: 6, pagesWithJsonLd: 6, sourceFilesChecked: 12 },
        },
      };
    });

    const beforeModel = vi.fn(async () => undefined);
    const progressEvents: Array<{ stage: string; completed: number }> = [];
    let committedOutcome: string | undefined;

    await createForgeCandidate(input, task, {
      id: runId,
      actor: "admin",
      uploadSnapshot: uploadDir,
      beforeModel,
      progress: async (stage, completed) => {
        progressEvents.push({ stage, completed });
      },
      commit: async (work, outcome) => {
        work();
        committedOutcome = outcome;
      },
    });

    // 1. 确认 Stage 1/1.5/2 未消耗额外计费单位（保持 forge-flow.test.ts 精确 units 计数）
    expect(beforeModel).not.toHaveBeenCalled();
    expect(committedOutcome).toBe("deliverable");
    expect(progressEvents.map((e) => e.stage)).toEqual([
      "AGT-01 知识库与事实解析",
      "AGT-03 美工图片二次优化与防裁切",
      "AGT-02 品牌文案 ∥ AGT-04 B2B 模板选型",
    ]);

    // 2. 确认传给 forgeCustomSite 的真实仓库根路径、去重后的设计简报、PDF 资源纵深同步、B2B 模板选型与防裁切指令
    expect(capturedForgeOptions).toBeDefined();
    expect(capturedForgeOptions?.workspaceRoot).not.toBe(rootDir);
    expect(capturedForgeOptions?.sharedDepsRoot).toBe(rootDir);
    expect(capturedForgeOptions?.skillsRoot).toBe(rootDir);
    expect(catalogPdfSyncedToRawMedia).toBe(true);
    expect(capturedForgeOptions?.mediaProfile?.uniqueRealPhotos).toBeGreaterThanOrEqual(2);
    expect(capturedForgeOptions?.mediaProfile?.hasHeroPhoto).toBe(true);
    expect(capturedForgeOptions?.b2bPatterns?.banner.isCarousel).toBe(true);
    expect(["carousel-fullbleed", "carousel-thumbs"]).toContain(capturedForgeOptions?.b2bPatterns?.banner.id);
    expect(capturedForgeOptions?.b2bPatterns?.widgets.map((w) => w.id)).toContain("widget-consult-orb");
    expect(capturedForgeOptions?.mediaDirectivesSummary).toContain("Hero 守卫已降级文档整页");
    expect(capturedForgeOptions?.mediaDirectivesSummary).toContain("displayFit: contain");
    expect(capturedForgeOptions?.designBrief).toContain("只读用图计划 media-plan.json");
    expect(capturedForgeOptions?.designBrief).not.toContain("displayFit: contain");
    expect(capturedForgeOptions?.designBrief).not.toContain("美工图片二次优化与防裁切指令");

    // 3. 确认 AGT-03 已将 PDF 首图降级并提拔真实工厂实拍图，且 AGT-02 在写入 dossier.json 前剥离 AI 腔
    expect(dossierSeenByForge).toBeDefined();
    expect(dossierSeenByForge?.heroMedia?.verifiedSource).toContain("factory-workshop");
    expect(dossierSeenByForge?.heroMedia?.mediaRole).toBe("hero");
    const serializedDossier = JSON.stringify(dossierSeenByForge).toLowerCase();
    expect(serializedDossier).not.toContain("world-class");
    expect(serializedDossier).not.toContain("industry-leading");
    expect(serializedDossier).not.toContain("revolutionary");
    expect(serializedDossier).not.toContain("全球领先");
    expect(serializedDossier).not.toContain("行业领先");

    // 4. 确认 derived WebP/AVIF 已生成并完整保留至原子提交后的站点 public/media/derived/，且 base_hash 校验一致
    expect(derivedFilesBeforeScaffold.some((f) => f.endsWith(".webp"))).toBe(true);
    expect(derivedFilesBeforeScaffold.some((f) => f.endsWith(".avif"))).toBe(true);

    const workspacePaths = generatorModule.resolveTenantWorkspacePaths(rootDir, slug);
    const committedDerivedDir = join(workspacePaths.siteDir, "public", "media", "derived");
    expect(existsSync(committedDerivedDir)).toBe(true);
    const committedDerived = readdirSync(committedDerivedDir);
    expect(committedDerived.some((f) => f.endsWith(".webp"))).toBe(true);
    expect(committedDerived.some((f) => f.endsWith(".avif"))).toBe(true);

    const candidateReceipt = JSON.parse(
      readFileSync(join(workspacePaths.artifactsDir, "forge-candidate.json"), "utf8")
    ) as { base_hash: string };
    expect(candidateReceipt.base_hash).toBe(
      forgeBaseHash(workspacePaths.siteDir, workspacePaths.dossierFile)
    );

    // 5. 确认 readiness.json 与 build-run.json 均已原子提交，且 BuildRunTimeline 全部徽章亮起
    const committedReadiness = BuildReadinessSchema.parse(
      JSON.parse(readFileSync(join(workspacePaths.artifactsDir, "readiness.json"), "utf8"))
    );
    expect(committedReadiness.slug).toBe(slug);

    const runDir = buildFiles(rootDir, slug, runId).dir;
    const perRunBuildRun = SiteBuildRunSchema.parse(
      JSON.parse(readFileSync(join(runDir, "build-run.json"), "utf8"))
    );
    const committedBuildRun = SiteBuildRunSchema.parse(
      JSON.parse(readFileSync(join(workspacePaths.artifactsDir, "build-run.json"), "utf8"))
    );
    expect(committedBuildRun).toEqual(perRunBuildRun);
    expect(committedBuildRun.steps.map((s) => s.role)).toEqual([
      "fact-dossier-agent",
      "media-art-director-agent",
      "brand-copywriter-agent",
      "site-architect-agent",
      "ui-forge-agent",
      "critic-qa-agent",
    ]);
    expect(committedBuildRun.parallel_groups).toEqual(["stage-2-creative"]);
    expect(committedBuildRun.active_agent_count).toBe(6);
    expect(committedBuildRun.skipped_agent_count).toBe(0);
    expect(committedBuildRun.total_llm_calls).toBe(4);

    const signals = extractForgePipelineSignals(committedBuildRun);
    expect(signals.isForgePipeline).toBe(true);
    expect(signals.provider).toBe("Codex CLI");
    expect(["carousel-fullbleed", "carousel-thumbs"]).toContain(signals.selectedBanner);
    expect(signals.selectedWidgets).toContain("widget-consult-orb");
    expect(signals.heroDemotedFromDocument).toBe(true);
    expect(signals.containProductCount).toBeGreaterThanOrEqual(1);
    expect(signals.derivedWebpCount).toBeGreaterThanOrEqual(2);
    expect(signals.derivedAvifCount).toBeGreaterThanOrEqual(2);
    expect(signals.antiCropStatus).toBe("passed");
    expect(signals.vlmScore).toBe(92);
  });

  it("persists an auditable blocked build-run.json into builds/<runId>/ even when QA fails", async () => {
    const slug = "blocked-crop-site";
    const runId = randomUUID();
    const draft = parseStructuredMaterial("source.md", MATERIALS_MARKDOWN_TEMPLATE).draft;
    const input: CreateSiteFromMaterialsInput = {
      build_track: "forge",
      forge_provider: "codex-cli",
      slug,
      domain: "https://blocked-crop.example.com",
      locales: ["en"],
      default_locale: "en",
      materials: draft,
      design_brief: "[B2B Banner: industrial-spec] [B2B Widgets: widget-consult-orb]",
    };
    const task: TaskItem = {
      id: runId,
      tenant: slug,
      kind: "build",
      build: { mode: "forge", provider: "codex-cli", progress: 0 },
      state: "running",
      stage: "init",
      actor: "admin",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      attempts: 1,
      revision: "b".repeat(64),
      events: [],
      units: 0,
      cost: 0,
    };

    forgeCustomSiteMock.mockImplementation(async (options) => {
      const paths = generatorModule.resolveTenantWorkspacePaths(options.workspaceRoot, options.targetSlug);
      const outDir = join(paths.artifactsDir, "builds", options.candidateRunId!, "candidate", "site", "out");
      mkdirSync(outDir, { recursive: true });
      mkdirSync(paths.siteDir, { recursive: true });
      writeFileSync(join(paths.siteDir, "DESIGN.md"), "# Design Contract\n- Banner: industrial-spec\n", "utf8");
      writeJson(join(paths.artifactsDir, "forge-plan.json"), samplePlan);
      const now = new Date().toISOString();
      const cropIssue =
        "SKU-100 产品图被 object-fit: cover 裁切（原比例 0.32 vs 容器 1.33），请改为 object-fit: contain 完整展示";
      options.onAgentTelemetry?.({
        role: "site-architect-agent",
        status: "passed",
        durationMs: 200,
        summary: "完成规划",
        llmCalls: 1,
        outputs: {
          bannerPattern: "industrial-spec",
          widgets: "widget-consult-orb",
        },
      });
      options.onAgentTelemetry?.({
        role: "ui-forge-agent",
        status: "passed",
        durationMs: 900,
        summary: "完成构建",
        llmCalls: 2,
        outputs: { codingRounds: 2, healAttempts: 0, buildPassed: true },
      });
      options.onAgentTelemetry?.({
        role: "critic-qa-agent",
        status: "failed",
        durationMs: 350,
        summary: "检出产品图裁切",
        llmCalls: 1,
        outputs: { buildPassed: true, gateOk: false, visualScore: 72 },
      });
      return {
        tenantId: options.targetSlug,
        mode: "full",
        startedAt: now,
        finishedAt: now,
        durationMs: 1500,
        siteDir: paths.siteDir,
        outDir,
        plan: samplePlan,
        codingRounds: [{ name: "round-1", runId: randomUUID(), durationMs: 900, summary: "code" }],
        healAttempts: 0,
        buildPassed: true,
        inspections: [
          {
            pages: 4,
            visits: 8,
            submissions: 2,
            issues: [cropIssue],
            captures: [],
            verdict: { score: 72, issues: ["产品图裁切"] },
          },
        ],
        gate: {
          ok: false,
          blockers: [cropIssue],
          warnings: [],
          stats: { htmlPages: 4, pagesWithH1: 4, pagesWithJsonLd: 4, sourceFilesChecked: 8 },
        },
      };
    });

    const commitSpy = vi.fn(async () => undefined);
    await expect(
      createForgeCandidate(input, task, {
        id: runId,
        actor: "admin",
        commit: commitSpy,
      })
    ).rejects.toThrow("视觉验收未通过");

    expect(commitSpy).not.toHaveBeenCalled();
    const workspacePaths = generatorModule.resolveTenantWorkspacePaths(rootDir, slug);
    expect(existsSync(workspacePaths.dossierFile)).toBe(false);

    const runDir = buildFiles(rootDir, slug, runId).dir;
    const failedRunPath = join(runDir, "build-run.json");
    expect(existsSync(failedRunPath)).toBe(true);
    const failedRun = SiteBuildRunSchema.parse(JSON.parse(readFileSync(failedRunPath, "utf8")));
    expect(failedRun.outcome).toBe("blocked");
    expect(failedRun.open_findings.length).toBeGreaterThan(0);
    expect(failedRun.open_findings[0]?.owner).toBe("ui-forge-agent");

    const signals = extractForgePipelineSignals(failedRun);
    expect(signals.isForgePipeline).toBe(true);
    expect(signals.antiCropStatus).toBe("failed");
    expect(signals.vlmScore).toBe(72);

    // 验证失败运行在清理 scratch 前完整留存 diagnostics 快照，且回退查询可定位失败 build-run.json
    const diagnosticsDir = join(runDir, "diagnostics");
    expect(existsSync(join(diagnosticsDir, "DESIGN.md"))).toBe(true);
    expect(readFileSync(join(diagnosticsDir, "DESIGN.md"), "utf8")).toContain("industrial-spec");
    expect(existsSync(join(diagnosticsDir, "forge-plan.json"))).toBe(true);
    expect(existsSync(join(diagnosticsDir, "media-plan.json"))).toBe(true);
    expect(existsSync(join(diagnosticsDir, "readiness.json"))).toBe(true);
    expect(BuildReadinessSchema.parse(JSON.parse(readFileSync(join(diagnosticsDir, "readiness.json"), "utf8"))).slug).toBe(slug);
    expect(readLatestSiteBuildRun(rootDir, slug)?.run_id).toBe(runId);
  });

  it("serves .pdf inline via /forge-preview without appending ?studio=1 to /media/ or .pdf links", async () => {
    const slug = "preview-pdf-site";
    const runId = randomUUID();
    const password = randomUUID();
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", password);
    vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", password);
    const adminToken = authenticateAccount("admin", password).access_token;
    const authReq = new Request("http://127.0.0.1:3111/api/admin/sites", {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const previewToken = signPreview(authReq, slug, runId);

    const outDir = join(buildFiles(rootDir, slug, runId).dir, "candidate", "site", "out");
    mkdirSync(join(outDir, "media"), { recursive: true });
    mkdirSync(join(outDir, "en"), { recursive: true });
    const pdfPayload = "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n";
    writeFileSync(join(outDir, "media", "brochure.pdf"), pdfPayload, "utf8");
    const prefix = `/forge-preview/${slug}/${runId}`;
    writeFileSync(
      join(outDir, "en", "index.html"),
      [
        "<!doctype html><html><body>",
        `<a id="pdf-rel" href="/media/brochure.pdf">Brochure</a>`,
        `<a id="pdf-prefixed" href="${prefix}/media/datasheet.pdf">Datasheet</a>`,
        `<a id="media-img" href="/media/drawing.png">Drawing</a>`,
        `<a id="pdf-other" href="/docs/manual.pdf">Manual</a>`,
        `<a id="page-contact" href="/en/contact">Contact</a>`,
        `<a id="page-prefixed" href="${prefix}/en/about">About</a>`,
        "</body></html>",
      ].join(""),
      "utf8"
    );

    const pdfReq = new NextRequest(`http://127.0.0.1:3111${prefix}/media/brochure.pdf`, {
      headers: { cookie: `${PREVIEW_COOKIE}=${previewToken}` },
    });
    const pdfRes = await forgePreviewGet(pdfReq, {
      params: Promise.resolve({ tenantId: slug, runId, path: ["media", "brochure.pdf"] }),
    });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("content-type")).toBe("application/pdf");
    expect(pdfRes.headers.get("content-disposition")).toBe("inline");
    expect(pdfRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await pdfRes.text()).toBe(pdfPayload);

    const htmlReq = new NextRequest(`http://127.0.0.1:3111${prefix}/en/index.html?studio=1`, {
      headers: { cookie: `${PREVIEW_COOKIE}=${previewToken}` },
    });
    const htmlRes = await forgePreviewGet(htmlReq, {
      params: Promise.resolve({ tenantId: slug, runId, path: ["en", "index.html"] }),
    });
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain(`href="${prefix}/media/brochure.pdf"`);
    expect(html).toContain(`href="${prefix}/media/datasheet.pdf"`);
    expect(html).toContain(`href="${prefix}/media/drawing.png"`);
    expect(html).toContain(`href="${prefix}/docs/manual.pdf"`);
    expect(html).not.toContain("brochure.pdf?studio=1");
    expect(html).not.toContain("datasheet.pdf?studio=1");
    expect(html).not.toContain("drawing.png?studio=1");
    expect(html).not.toContain("manual.pdf?studio=1");
    expect(html).toContain(`href="${prefix}/en/contact?studio=1"`);
    expect(html).toContain(`href="${prefix}/en/about?studio=1"`);
  });

  it("indexes multi-version Forge build-run.json and forge-result.json runs in buildVersions and inspectBuild", async () => {
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    const slug = "forge-history-site";
    const sourceDossier = EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8"))
    );
    const dossier: EnterpriseDossier = { ...sourceDossier, tenantId: slug };
    writeJson(generatorModule.resolveTenantWorkspacePaths(rootDir, slug).dossierFile, dossier);
    const runOlder = randomUUID();
    const runNewer = randomUUID();
    const runEditOnly = randomUUID();

    const blockedBuildRun = buildForgeSixAgentBuildRun({
      runId: runOlder,
      slug,
      provider: "agy-cli",
      actor: "admin",
      startedAt: "2026-12-30T10:00:00.000Z",
      finishedAt: "2026-12-30T10:05:00.000Z",
      durationMs: 300_000,
      dossier,
      passed: false,
      failureMessage: "视觉验收未通过，最后一次评分 74 分",
    });
    const passedBuildRun = buildForgeSixAgentBuildRun({
      runId: runNewer,
      slug,
      provider: "codex-cli",
      actor: "admin",
      parentRunId: runOlder,
      startedAt: "2026-12-30T11:00:00.000Z",
      finishedAt: "2026-12-30T11:06:00.000Z",
      durationMs: 360_000,
      dossier,
      uiForge: {
        startedAt: "2026-12-30T11:02:00.000Z",
        telemetry: {
          role: "ui-forge-agent",
          status: "passed",
          durationMs: 120_000,
          summary: "源码锻造与静态构建通过",
          llmCalls: 2,
          outputs: { codingRounds: 2, healAttempts: 0, buildPassed: true },
        },
      },
      critic: {
        startedAt: "2026-12-30T11:05:00.000Z",
        telemetry: {
          role: "critic-qa-agent",
          status: "passed",
          durationMs: 5000,
          summary: "双视口通过",
          llmCalls: 1,
          outputs: { visualScore: 93, antiCropPassed: true },
        },
      },
      passed: true,
    });

    writeJson(join(buildFiles(rootDir, slug, runOlder).dir, "build-run.json"), blockedBuildRun);
    writeJson(join(buildFiles(rootDir, slug, runNewer).dir, "build-run.json"), passedBuildRun);
    writeJson(join(buildFiles(rootDir, slug, runEditOnly).dir, "forge-result.json"), {
      run_id: runEditOnly,
      passed: true,
      provider: "codex-cli",
      changed_files: ["src/app/[locale]/page.tsx"],
      blockers: [],
      inspections: [{ verdict: { score: 91 } }],
    });

    const versions = await buildVersions(slug, true);
    expect(versions.history.map((item) => item.run_id)).toEqual(
      expect.arrayContaining([runOlder, runNewer, runEditOnly])
    );
    expect(versions.history).toHaveLength(3);

    const newerEntry = versions.history.find((item) => item.run_id === runNewer);
    expect(newerEntry).toMatchObject({
      state: "deliverable",
      score: 93,
      completed: 6,
      parent: runOlder,
      stale: false,
      verified: false,
    });

    const olderEntry = versions.history.find((item) => item.run_id === runOlder);
    expect(olderEntry).toMatchObject({
      state: "blocked",
      stale: false,
      verified: false,
      blockers: 1,
    });

    const editEntry = versions.history.find((item) => item.run_id === runEditOnly);
    expect(editEntry).toMatchObject({
      state: "deliverable",
      score: 91,
      mode: "optimize",
      stale: false,
      verified: false,
    });

    const adminInspection = inspectBuild(slug, runNewer, true);
    expect(adminInspection.run?.actor).toBe("admin");
    expect(adminInspection.run?.engines?.length).toBeGreaterThan(0);
    expect(adminInspection.steps).toHaveLength(6);

    const tenantInspection = inspectBuild(slug, runNewer, false);
    expect(tenantInspection.run?.actor).toBeUndefined();
    expect(tenantInspection.run?.engines).toBeUndefined();
    expect(tenantInspection.steps).toHaveLength(6);

    expect(readLatestSiteBuildRun(rootDir, slug)?.run_id).toBe(runNewer);
  });

  it("uses ActiveBuildRoleIdEnum length (6) for BUILD_ROLE_COUNT and skips in-memory template compile for Forge candidates in listAuthorizedSites", async () => {
    expect(BUILD_ROLE_COUNT).toBe(6);
    expect(BUILD_ROLE_COUNT).toBe(ActiveBuildRoleIdEnum.options.length);

    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    const slug = "forge-fast-list-site";
    const runId = randomUUID();
    const sourceDossier = EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8"))
    );
    const dossier: EnterpriseDossier = { ...sourceDossier, tenantId: slug };
    const ws = generatorModule.resolveTenantWorkspacePaths(rootDir, slug);
    writeJson(ws.dossierFile, dossier);
    mkdirSync(ws.siteDir, { recursive: true });
    writeJson(join(ws.siteDir, "package.json"), { name: slug });
    const outDir = join(buildFiles(rootDir, slug, runId).dir, "candidate", "site", "out");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "index.html"), "<html><body><h1>Fast</h1></body></html>", "utf8");
    writeJson(join(ws.artifactsDir, "forge-candidate.json"), {
      id: runId,
      locale: dossier.defaultLocale,
      hash: fileSetHash([outDir]),
      provider: "codex-cli",
      pages: 14,
      visual_score: 91,
    });

    const compileSpy = vi.spyOn(generatorModule.SiteGeneratorEngine.prototype, "compileSiteManifest");
    const auditSpy = vi.spyOn(SeoGeoAuditor.prototype, "auditCompiledSite");

    const adminSession: SessionProfile = {
      id: 1,
      username: "admin",
      display_name: "Admin",
      role: "admin",
      assigned_sites: [],
    };
    const adminSites = await listAuthorizedSites(adminSession);
    expect(compileSpy).not.toHaveBeenCalled();
    expect(auditSpy).not.toHaveBeenCalled();
    expect(adminSites).toHaveLength(1);
    expect(adminSites[0]).toMatchObject({
      slug,
      delivery_mode: "forge-candidate",
      forge_candidate: runId,
      forge_provider: "codex-cli",
      forge_visual_score: 91,
      pages_count: 14,
      products_count: dossier.products.length,
      geo_score: 0,
      seo_blockers_count: 0,
      seo_fixable_count: 0,
      published: false,
      status: "draft",
    });

    const tenantAssigned: SessionProfile = {
      id: 2,
      username: "operator",
      display_name: "Operator",
      role: "tenant",
      assigned_sites: [slug],
    };
    const tenantSites = await listAuthorizedSites(tenantAssigned);
    expect(tenantSites).toHaveLength(1);
    expect(tenantSites[0].forge_provider).toBeUndefined();
    expect(tenantSites[0].pages_count).toBe(14);

    const tenantDenied: SessionProfile = {
      id: 3,
      username: "other",
      display_name: "Other",
      role: "tenant",
      assigned_sites: ["unrelated-site"],
    };
    expect(await listAuthorizedSites(tenantDenied)).toEqual([]);
  });

  it("passes real repo root as sharedDepsRoot and skillsRoot during executeForgeEdit scoped edits", async () => {
    const slug = "forge-edit-root-site";
    const baseRunId = randomUUID();
    const editRunId = randomUUID();
    const password = randomUUID();
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", password);
    vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", password);
    authenticateAccount("admin", password);

    const sourceDossier = EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8"))
    );
    const dossier: EnterpriseDossier = { ...sourceDossier, tenantId: slug };
    const ws = generatorModule.resolveTenantWorkspacePaths(rootDir, slug);
    writeJson(ws.dossierFile, dossier);
    mkdirSync(join(ws.siteDir, "src", "app", "en"), { recursive: true });
    writeFileSync(join(ws.siteDir, "src", "app", "en", "page.tsx"), "export default function Page(){return <main/>}", "utf8");
    writeJson(join(ws.siteDir, "package.json"), { name: slug });

    const baseCandidateDir = join(buildFiles(rootDir, slug, baseRunId).dir, "candidate", "site");
    mkdirSync(join(baseCandidateDir, "src", "app", "en"), { recursive: true });
    mkdirSync(join(baseCandidateDir, "out"), { recursive: true });
    writeFileSync(join(baseCandidateDir, "src", "app", "en", "page.tsx"), "export default function Page(){return <main/>}", "utf8");
    writeFileSync(join(baseCandidateDir, "out", "index.html"), "<html><body><h1>Base</h1></body></html>", "utf8");

    const sourceHash = fileSetHash([join(ws.siteDir, "src")]);
    const outHash = fileSetHash([join(baseCandidateDir, "out")]);
    const baseHash = forgeBaseHash(ws.siteDir, ws.dossierFile);
    writeJson(join(ws.artifactsDir, "forge-candidate.json"), {
      id: baseRunId,
      locale: dossier.defaultLocale,
      hash: outHash,
      source_hash: sourceHash,
      base_hash: baseHash,
      provider: "codex-cli",
      pages: 4,
      visual_score: 90,
    });

    const editRequest = ForgeEditRequestSchema.parse({
      base_run_id: baseRunId,
      instruction: "调整首屏标题对比度",
      target_scope: {
        filePath: "src/app/en/page.tsx",
        sectionId: "hero-banner",
        startLine: 1,
      },
    });
    writeJson(join(buildFiles(rootDir, slug, editRunId).dir, "forge-edit.json"), editRequest);

    const { agentRevisionSettings } = await import("@siteforge/adapters/src/agent");
    const { digest } = await import("../apps/platform/src/lib/build-files");
    const { FORGE_SITE_FILES } = await import("../apps/platform/src/lib/forge-build");
    const expectedRevision = digest([
      "forge-edit-v2",
      slug,
      editRequest,
      ...agentRevisionSettings(true),
      fileSetHash([
        ws.dossierFile,
        ws.rawMediaDir,
        join(ws.artifactsDir, "forge-plan.json"),
        ...FORGE_SITE_FILES.map((name) => join(ws.siteDir, name)),
      ]),
    ]);

    let capturedEditOptions: ForgeSiteOptions | undefined;
    forgeCustomSiteMock.mockImplementationOnce(async (options) => {
      capturedEditOptions = options;
      throw new Error("captured-edit-options");
    });

    const task: TaskItem = {
      id: editRunId,
      tenant: slug,
      kind: "build",
      build: { mode: "forge-edit", provider: "codex-cli", progress: 0 },
      state: "running",
      stage: "init",
      actor: "admin",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      attempts: 1,
      revision: expectedRevision,
      events: [],
      units: 0,
      cost: 0,
    };

    await expect(executeForgeEdit(task, new AbortController().signal)).rejects.toThrow("captured-edit-options");
    expect(capturedEditOptions).toBeDefined();
    expect(capturedEditOptions?.workspaceRoot).not.toBe(rootDir);
    expect(capturedEditOptions?.sharedDepsRoot).toBe(rootDir);
    expect(capturedEditOptions?.skillsRoot).toBe(rootDir);
  });

  it("enforces extension whitelist, colon blocking, and traversal guards in syncDossierLocalResourcesToRawMedia", () => {
    const srcRoot = join(rootDir, "res-src");
    const materialsDir = join(srcRoot, "materials");
    const rawMediaDir = join(rootDir, "res-raw-media");
    mkdirSync(materialsDir, { recursive: true });
    mkdirSync(rawMediaDir, { recursive: true });

    // 在源目录与父目录放置合法文档与各类高危/越界文件
    writeFileSync(join(materialsDir, "datasheet.pdf"), "%PDF-1.4\n%%EOF\n", "utf8");
    writeFileSync(join(materialsDir, "model.STEP"), "ISO-10303-21;", "utf8");
    writeFileSync(join(materialsDir, "xss.html"), "<script>alert(1)</script>", "utf8");
    writeFileSync(join(materialsDir, "payload.js"), "console.log(1)", "utf8");
    writeFileSync(join(materialsDir, "vector.svg"), "<svg></svg>", "utf8");
    writeFileSync(join(materialsDir, ".hidden.pdf"), "%PDF-1.4\n", "utf8");
    writeFileSync(join(srcRoot, "escaped.pdf"), "%PDF-1.4\n", "utf8");

    const sourceDossier = EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8"))
    );
    const dossier: EnterpriseDossier = {
      ...sourceDossier,
      resources: [
        {
          id: "valid-pdf",
          title: { en: "Datasheet" },
          category: "datasheet",
          format: "PDF",
          href: "/media/datasheet.pdf",
          verifiedSource: "datasheet.pdf",
        },
        {
          id: "valid-step",
          title: { en: "3D STEP" },
          category: "cad",
          format: "STEP",
          href: "/media/model.step",
          verifiedSource: "model.STEP",
        },
        {
          id: "bad-html",
          title: { en: "HTML" },
          category: "manual",
          format: "HTML",
          href: "/media/xss.html",
          verifiedSource: "xss.html",
        },
        {
          id: "bad-js",
          title: { en: "JS" },
          category: "manual",
          format: "JS",
          href: "/media/payload.js",
          verifiedSource: "payload.js",
        },
        {
          id: "bad-svg",
          title: { en: "SVG" },
          category: "manual",
          format: "SVG",
          href: "/media/vector.svg",
          verifiedSource: "vector.svg",
        },
        {
          id: "bad-colon-ads",
          title: { en: "ADS" },
          category: "catalog",
          format: "PDF",
          href: "/media/datasheet.pdf:stream.pdf",
          verifiedSource: "datasheet.pdf",
        },
        {
          id: "bad-colon-drive",
          title: { en: "Drive" },
          category: "catalog",
          format: "PDF",
          href: "/media/C:datasheet.pdf",
          verifiedSource: "datasheet.pdf",
        },
        {
          id: "bad-traversal-raw",
          title: { en: "Traversal" },
          category: "catalog",
          format: "PDF",
          href: "/media/../escaped.pdf",
          verifiedSource: "escaped.pdf",
        },
        {
          id: "bad-traversal-encoded",
          title: { en: "Encoded Traversal" },
          category: "catalog",
          format: "PDF",
          href: "/media/%2e%2e%2fescaped.pdf",
          verifiedSource: "escaped.pdf",
        },
        {
          id: "bad-hidden",
          title: { en: "Hidden" },
          category: "catalog",
          format: "PDF",
          href: "/media/.hidden.pdf",
          verifiedSource: ".hidden.pdf",
        },
      ],
    };

    const copied = syncDossierLocalResourcesToRawMedia(dossier, [materialsDir], rawMediaDir);
    expect(copied).toBe(2);
    expect(readdirSync(rawMediaDir).sort()).toEqual(["datasheet.pdf", "model.step"]);
    expect(existsSync(join(rawMediaDir, "xss.html"))).toBe(false);
    expect(existsSync(join(rawMediaDir, "payload.js"))).toBe(false);
    expect(existsSync(join(rawMediaDir, "vector.svg"))).toBe(false);
    expect(existsSync(join(rawMediaDir, "escaped.pdf"))).toBe(false);
    expect(existsSync(join(rawMediaDir, ".hidden.pdf"))).toBe(false);
  });
});
