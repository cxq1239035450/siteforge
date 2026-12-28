/**
 * @file Wave 3（Stage 3：WP-09、WP-10、WP-11）素材分析、本地响应式处理与受控图片服务端到端验收测试
 * @description 覆盖 docs/SITE-BUILD-IMPLEMENTATION-PLAN.md 第 4、5 节第三阶段全部验收条款：
 * - WP-09：三站（llm-live-robotics / verve-knitwear / lumen-optics）100% 槽位覆盖与原件只读保证、
 *   租户级视觉理解缓存（sha256:analysisVersion）跨多语种零重复分析、subjectBBox 扩展 focalPoint、
 *   生成/合成图多语种 Alt 强制附带“示意图”/“Illustration”、阶段产物纳入 candidateRevision；
 * - WP-10：真实带 EXIF 方向/元数据位图的 sharp 本地派生（16:9 / 4:5 / 1:1、EXIF 剥离、主体安全裁切与紧边界 fit/stack 降级、
 *   原件 SHA-256 100% 不变、countUniqueRealPhotos 将原件+3派生尺寸去重计为 1）、BlockRenderer `<picture>`/`<source>`/`srcSet` 渲染与无绑定透明回退、
 *   materializeStandaloneSite 独立站导出同步 `public/media/derived/` 且零 sharp/antd/@siteforge/* 运行时依赖；
 * - WP-11：模型超时确定性降级（verified-old-image -> no-image-layout -> reshoot-checklist）且整站仍可编译、
 *   单站预算/配额耗尽拦截、跨租户素材越权读取拒绝、过期构建版本回传拦截、重复相同任务持久化幂等缓存命中（costUsd === 0）、
 *   缺失真实实证（产品/厂房/证书/案例/无源技术图）拒生成仅输出补拍清单、lumen-optics 生成抽象背景不计实拍且保留缺图门禁、
 *   默认私有本地模式（双授权门禁 + 外发载荷脱敏）与编排器端到端 Stage 3 私有候选隔离。
 */
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  MediaBindingsSchema,
  MediaInventorySchema,
  MediaPlanSchema,
  MediaSubjectBBoxSchema,
  type CompiledBlock,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type MediaAsset,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  ImageServiceAdapter,
  ImageServiceError,
  createDefaultImageServiceAdapter,
  isStaleBuildResult,
  type ImageProviderTransport,
  type SanitizedExternalEditPayload,
  type SanitizedExternalGeneratePayload,
} from "@siteforge/adapters";
import {
  SiteGeneratorEngine,
  applyMediaBindingsToCompiledSite,
  evaluateBuildReadiness,
  materializeMediaBindings,
  processImageLocally,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import { BlockRenderer, type StorefrontBlock } from "@siteforge/storefront-ui";
import {
  buildFiles,
  candidateRevision,
} from "../apps/platform/src/lib/build-files";
import {
  artDirectDossierMedia,
  countUniqueRealPhotos,
} from "../apps/platform/src/lib/material-media";
import {
  MEDIA_VISION_CACHE_FILE,
  buildMediaInventory,
  buildReadOnlyMediaPlan,
  generateLocalizedAltTexts,
  writeMediaInventoryArtifact,
  writeMediaPlanArtifact,
  type MediaVisionAnalyzeInput,
} from "../apps/platform/src/lib/media-inventory";
import {
  buildFindings,
  runSiteBuild,
} from "../apps/platform/src/lib/site-build-orchestrator";
import { evaluateSiteQuality } from "../apps/platform/src/lib/site-designer-skill";
import {
  createWpWorkspaceFixtures,
  type WpStandardWorkspaceSlug,
  type WpWorkspaceFixtureSuite,
} from "./fixtures/wp-workspaces";

const REPO_ROOT = resolve(__dirname, "..");
const platformRequire = createRequire(
  resolve(REPO_ROOT, "apps/platform/package.json")
);
const generatorRequire = createRequire(
  resolve(REPO_ROOT, "packages/generator/package.json")
);
const { createElement } = platformRequire("react") as typeof import("react");
const { renderToStaticMarkup } = platformRequire(
  "react-dom/server"
) as typeof import("react-dom/server");
const sharp = generatorRequire("sharp") as typeof import("sharp");

let fixtureSuite: WpWorkspaceFixtureSuite;

beforeAll(() => {
  fixtureSuite = createWpWorkspaceFixtures();
});

afterAll(() => {
  fixtureSuite?.cleanup();
});

/** 计算单个磁盘文件的 SHA-256 摘要，用于验证严格只读与原件零改动。 */
function sha256File(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

/** 采集目录下全部普通文件的相对路径与 SHA-256 快照。 */
function snapshotDirectoryHashes(dir: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!existsSync(dir)) return result;
  const walk = (cur: string, prefix: string) => {
    for (const entry of readdirSync(cur, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const full = join(cur, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        result[rel] = sha256File(full);
      }
    }
  };
  walk(dir, "");
  return result;
}

/** 从自包含隔离测试夹具只读加载企业档案、蓝图与路径集合。 */
function loadRealWorkspace(slug: WpStandardWorkspaceSlug): {
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
  paths: ReturnType<typeof resolveTenantWorkspacePaths>;
} {
  const { dossier, blueprint, paths } = fixtureSuite.load(slug);
  return { dossier, blueprint, paths };
}

/** 使用 sharp 生成真实的带 EXIF 方向与相机元数据的 JPEG 测试图。 */
async function createRealExifJpeg(
  outputPath: string,
  options?: { width?: number; height?: number; orientation?: number }
): Promise<Buffer> {
  const width = options?.width ?? 1200;
  const height = options?.height ?? 1600;
  const orientation = options?.orientation ?? 6;
  mkdirSync(resolve(outputPath, ".."), { recursive: true });
  const buf = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 34, g: 82, b: 138 },
    },
  })
    .withMetadata({
      orientation,
      exif: {
        IFD0: {
          Make: "SiteForgeTestCam",
          Model: "SF-EXIF-9000",
          ImageDescription: "Confidential Factory Floor GPS Test",
        },
      },
    })
    .jpeg({ quality: 90 })
    .toBuffer();
  writeFileSync(outputPath, buf);
  return buf;
}

/** 使用 sharp 生成真实高分辨率横向 PNG 测试图（带前景实拍色块）。 */
async function createRealLandscapePng(
  outputPath: string,
  width = 1600,
  height = 900
): Promise<Buffer> {
  mkdirSync(resolve(outputPath, ".."), { recursive: true });
  const buf = await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 26, g: 54, b: 93, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  writeFileSync(outputPath, buf);
  return buf;
}

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), "sf-wp09-11-"));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(tempDir, { recursive: true, force: true });
});

describe("WP-09: 素材清单与只读用图清单（AGT-03 Pass 1 / Pass 2）", () => {
  it("三样本站（llm-live-robotics / verve-knitwear / lumen-optics）实现 100% 槽位决策覆盖且原件严格只读", async () => {
    const generator = new SiteGeneratorEngine();
    const samples = ["llm-live-robotics", "verve-knitwear", "lumen-optics"] as const;

    for (const slug of samples) {
      const { dossier, blueprint, paths } = loadRealWorkspace(slug);
      const rawBefore = snapshotDirectoryHashes(paths.rawMediaDir);
      const pubBefore = snapshotDirectoryHashes(paths.sitePublicMediaDir);
      const isolatedArtifacts = join(tempDir, slug, "artifacts");

      const inventory = MediaInventorySchema.parse(
        await buildMediaInventory({
          dossier,
          rawMediaDir: paths.rawMediaDir,
          publicMediaDir: paths.sitePublicMediaDir,
          artifactsDir: isolatedArtifacts,
        })
      );

      const compiled = generator.compileSiteManifest(dossier, blueprint);
      const plan = MediaPlanSchema.parse(
        buildReadOnlyMediaPlan(compiled, dossier, inventory)
      );

      // 100% 槽位决策覆盖率验收
      expect(plan.summary.totalSlots).toBeGreaterThan(0);
      expect(plan.summary.decidedSlots).toBe(plan.summary.totalSlots);
      expect(plan.summary.coverageRate).toBe(1);

      const inventoryIds = new Set(inventory.items.map((item) => item.assetId));
      for (const slot of plan.slots) {
        expect(slot.reason.trim().length).toBeGreaterThan(0);
        if (
          slot.action === "reuse" ||
          slot.action === "derive" ||
          slot.action === "adjust-layout"
        ) {
          expect(slot.sourceAssetId).toBeTruthy();
          expect(inventoryIds.has(slot.sourceAssetId!)).toBe(true);
        } else if (slot.action === "request-reshoot") {
          expect(slot.reshootSpec).toBeDefined();
          expect(slot.reshootSpec!.minWidth).toBeGreaterThan(0);
          expect(slot.reshootSpec!.minHeight).toBeGreaterThan(0);
        } else {
          expect(["no-image", "generate-illustration"]).toContain(slot.action);
        }
      }

      // lumen-optics 缺实拍工作区：必须输出补拍清单且不得把生成图当成已核验实拍复用
      if (slug === "lumen-optics") {
        expect(plan.summary.reshootCount).toBeGreaterThan(0);
        const evidenceDerived = plan.slots.filter(
          (s) =>
            (s.evidence === "verified-product" ||
              s.evidence === "verified-company" ||
              s.evidence === "verified-case") &&
            (s.action === "derive" || s.action === "reuse")
        );
        expect(evidenceDerived).toHaveLength(0);
      }

      // 严格只读验证：原始目录与发布媒体目录全部文件 SHA-256 零变动
      expect(snapshotDirectoryHashes(paths.rawMediaDir)).toEqual(rawBefore);
      expect(snapshotDirectoryHashes(paths.sitePublicMediaDir)).toEqual(pubBefore);
    }
  });

  it("租户级视觉理解缓存按 sha256:analysisVersion 复用，跨 en/zh/vi 多语种仅分析一次", async () => {
    const rawMediaDir = join(tempDir, "cache-tenant", "raw-media");
    const artifactsDir = join(tempDir, "cache-tenant", "artifacts");
    const imgPath = join(rawMediaDir, "robot-arm.png");
    await createRealLandscapePng(imgPath, 1600, 1000);

    const dossier = EnterpriseDossierSchema.parse({
      tenantId: "cache-tenant",
      industry: "industrial",
      brandName: { en: "Kinetix", zh: "动能智造", vi: "Kinetix VN" },
      legalName: "Kinetix Robotics Co., Ltd.",
      locales: ["en", "zh", "vi"],
      defaultLocale: "en",
      domain: "https://kinetix.example",
      contact: { email: "sales@kinetix.example", phone: "+86-755-88888888", addresses: [] },
      trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
      categories: [{ slug: "arms", names: { en: "Arms", zh: "机械臂", vi: "Cánh tay" } }],
      heroMedia: {
        id: "asset-robot-01",
        path: "/media/robot-arm.png",
        alt: {},
        width: 1600,
        height: 1000,
        isHero: true,
        provenance: "original",
        usage: "product-evidence",
        verifiedSource: "catalog.pdf#p1",
      },
      products: [
        {
          slug: "kr-60",
          sku: "KR-60",
          categorySlug: "arms",
          names: { en: "KR-60 Arm", zh: "KR-60 机械臂", vi: "KR-60" },
          summaries: { en: "6-axis arm.", zh: "六轴机械臂。", vi: "Robot 6 trục." },
          specs: [
            {
              key: "payload",
              label: { en: "Payload", zh: "负载", vi: "Tải trọng" },
              value: "60",
              unit: "kg",
              verifiedSource: "spec.pdf#p2",
            },
          ],
          applications: [],
          mediaAssets: [
            {
              id: "asset-robot-01",
              path: "/media/robot-arm.png",
              alt: {},
              width: 1600,
              height: 1000,
              isHero: true,
              provenance: "original",
              usage: "product-evidence",
              verifiedSource: "catalog.pdf#p1",
            },
          ],
          faqs: [],
        },
      ],
    });

    const analyzerCalls: MediaVisionAnalyzeInput[] = [];
    const visionAnalyzer = vi.fn(async (input: MediaVisionAnalyzeInput) => {
      analyzerCalls.push(input);
      return {
        subject: "6-axis industrial robot arm",
        background: "clean-neutral",
        readableText: false,
        whitespaceSide: "left" as const,
        suitableSlots: ["hero", "product-card"],
      };
    });

    // 首次运行（覆盖 en/zh/vi 三语种）：同一原图哈希仅调用 1 次视觉分析
    const inv1 = await buildMediaInventory({
      dossier,
      rawMediaDir,
      artifactsDir,
      analysisVersion: "v1",
      enableVisionAnalysis: true,
      visionAnalyzer,
    });
    expect(visionAnalyzer).toHaveBeenCalledTimes(1);
    expect(inv1.items).toHaveLength(1);
    expect(inv1.items[0]?.visualAnalysis?.analysisVersion).toBe("v1");
    expect(Object.keys(inv1.items[0]?.localizedAlt ?? {}).sort()).toEqual(["en", "vi", "zh"]);
    expect(existsSync(join(artifactsDir, MEDIA_VISION_CACHE_FILE))).toBe(true);

    // 二次运行相同 analysisVersion：直接命中持久化缓存，0 次新增调用
    const inv2 = await buildMediaInventory({
      dossier,
      rawMediaDir,
      artifactsDir,
      analysisVersion: "v1",
      enableVisionAnalysis: true,
      visionAnalyzer,
    });
    expect(visionAnalyzer).toHaveBeenCalledTimes(1);
    expect(inv2.items[0]?.visualAnalysis?.subject).toBe("6-axis industrial robot arm");

    // 升级 analysisVersion 至 v2：缓存键变化，触发 1 次重新分析
    const inv3 = await buildMediaInventory({
      dossier,
      rawMediaDir,
      artifactsDir,
      analysisVersion: "v2",
      enableVisionAnalysis: true,
      visionAnalyzer,
    });
    expect(visionAnalyzer).toHaveBeenCalledTimes(2);
    expect(inv3.items[0]?.visualAnalysis?.analysisVersion).toBe("v2");
  });

  it("subjectBBox 扩展现有 focalPoint，生成/合成图 Alt 始终带“示意图”/“Illustration”，且阶段产物纳入 candidateRevision", async () => {
    const dossier = EnterpriseDossierSchema.parse({
      tenantId: "bbox-alt-check",
      industry: "apparel",
      brandName: { en: "Atelier Loom", zh: "织造工坊" },
      legalName: "Atelier Loom Co.",
      locales: ["en", "zh"],
      defaultLocale: "en",
      domain: "https://loom.example",
      contact: { email: "info@loom.example", phone: "+86-571-88888888", addresses: [] },
      trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
      categories: [{ slug: "knit", names: { en: "Knitwear", zh: "针织" } }],
      heroMedia: {
        path: "/media/hero-portrait.jpg",
        alt: { en: "Studio knitwear look", zh: "针织系列展示" },
        width: 800,
        height: 1200,
        isHero: true,
        focalPoint: "50% 22%",
        provenance: "original",
        verifiedSource: "lookbook.pdf#p1",
      },
      products: [
        {
          slug: "tee-01",
          sku: "TEE-01",
          categorySlug: "knit",
          names: { en: "Merino Tee", zh: "美丽诺针织衫" },
          summaries: { en: "Fine gauge knit.", zh: "细针针织。" },
          specs: [],
          applications: [],
          mediaAssets: [
            {
              path: "/media/tee-cutout.png",
              alt: { en: "Merino Tee cutout", zh: "美丽诺针织衫白底图" },
              width: 1000,
              height: 1000,
              isHero: true,
              mediaRole: "cutout",
              provenance: "original",
              verifiedSource: "lookbook.pdf#p2",
            },
          ],
          faqs: [],
        },
      ],
    });

    artDirectDossierMedia(dossier);

    // 保留原有 focalPoint 且补齐合法 subjectBBox
    expect(dossier.heroMedia?.focalPoint).toBe("50% 22%");
    expect(MediaSubjectBBoxSchema.safeParse(dossier.heroMedia?.subjectBBox).success).toBe(true);
    expect(dossier.products[0]?.mediaAssets[0]?.focalPoint).toBe("50% 50%");
    expect(
      MediaSubjectBBoxSchema.safeParse(dossier.products[0]?.mediaAssets[0]?.subjectBBox).success
    ).toBe(true);

    // 生成图与合成图的多语种 Alt 强制附带“示意图”/“Illustration”
    const generatedAlt = generateLocalizedAltTexts(
      {
        path: "/media/abstract-cover.svg",
        alt: { en: "Abstract brand backdrop", zh: "品牌氛围背景" },
        provenance: "generated",
        usage: "decoration",
      },
      dossier,
      ["en", "zh"]
    );
    expect(generatedAlt.zh).toContain("示意图");
    expect(generatedAlt.en).toMatch(/Illustration/i);

    const compositeAlt = generateLocalizedAltTexts(
      {
        path: "/media/composite-tee.png",
        alt: { en: "Merino Tee on neutral backdrop", zh: "中性背景合成图" },
        provenance: "composite",
        usage: "illustration",
      },
      dossier,
      ["en", "zh"]
    );
    expect(compositeAlt.zh).toContain("示意图");
    expect(compositeAlt.en).toMatch(/Illustration/i);

    // 原始实拍图不应被错误加上“示意图”/“Illustration”
    const realAlt = generateLocalizedAltTexts(
      {
        path: "/media/tee-cutout.png",
        alt: { en: "Merino Tee product shot", zh: "美丽诺针织衫实拍" },
        provenance: "original",
        usage: "product-evidence",
        verifiedSource: "lookbook.pdf#p2",
      },
      dossier,
      ["en", "zh"]
    );
    expect(realAlt.zh).not.toContain("示意图");
    expect(realAlt.en).not.toMatch(/Illustration/i);

    // 验证 media-inventory.json / media-plan.json / media-bindings.json 变更会影响 candidateRevision
    const wsRoot = join(tempDir, "rev-check");
    const runId = "11111111-1111-4111-8111-111111111111";
    const files = buildFiles(wsRoot, "bbox-alt-check", runId);
    mkdirSync(files.candidate.dossierDir, { recursive: true });
    mkdirSync(files.candidate.siteDir, { recursive: true });
    mkdirSync(files.candidate.rawMediaDir, { recursive: true });
    writeFileSync(files.candidate.dossierFile, JSON.stringify(dossier), "utf8");

    const rev0 = candidateRevision(files.candidate, files.dir);
    writeMediaInventoryArtifact(files.dir, {
      schema_version: 1,
      tenant_id: "bbox-alt-check",
      generated_at: "2026-12-28T00:00:00.000Z",
      items: [],
    });
    const rev1 = candidateRevision(files.candidate, files.dir);
    expect(rev1).not.toBe(rev0);

    writeMediaPlanArtifact(files.dir, {
      schema_version: 1,
      tenant_id: "bbox-alt-check",
      generated_at: "2026-12-28T00:00:00.000Z",
      slots: [],
      summary: { totalSlots: 0, decidedSlots: 0, coverageRate: 1, byAction: {}, reshootCount: 0 },
    });
    const rev2 = candidateRevision(files.candidate, files.dir);
    expect(rev2).not.toBe(rev1);

    writeFileSync(
      files.mediaBindings,
      JSON.stringify({
        schema_version: 1,
        tenant_id: "bbox-alt-check",
        generated_at: "2026-12-28T00:00:00.000Z",
        total_cost_usd: 0,
        bindings: [],
      }),
      "utf8"
    );
    const rev3 = candidateRevision(files.candidate, files.dir);
    expect(rev3).not.toBe(rev2);
  });
});

describe("WP-10: 本地图片处理（sharp）、响应式前台（<picture>）与独立站导出", () => {
  it("对带 EXIF 方向/元数据的真实位图派生 16:9 / 4:5 / 1:1 变体、剥离 EXIF、紧边界切换 fit/stack、原件 SHA-256 零变动、实拍去重计为 1", async () => {
    const origPath = join(tempDir, "exif-input", "machine-photo.jpg");
    // 写入 1200×1600 且 EXIF Orientation=6（顺时针旋转 90° 后真实朝向为 1600×1200 横图）
    await createRealExifJpeg(origPath, { width: 1200, height: 1600, orientation: 6 });
    const originalShaBefore = sha256File(origPath);

    // 确认输入确实带 EXIF 与 orientation=6
    const inputMeta = await sharp(origPath).metadata();
    expect(inputMeta.exif).toBeDefined();
    expect(inputMeta.orientation).toBe(6);

    const outDirNormal = join(tempDir, "derived-normal");
    const processed = await processImageLocally({
      inputPath: origPath,
      outputDir: outDirNormal,
      sourceAssetId: "photo-cnc-01",
      subjectBBox: { x: 0.3, y: 0.25, width: 0.4, height: 0.5 },
    });

    // 原件哈希 100% 不变
    expect(sha256File(origPath)).toBe(originalShaBefore);
    expect(processed.sourceHash).toBe(originalShaBefore);
    // 自动旋转校正后真实尺寸应为 1600×1200
    expect(processed.originalWidth).toBe(1600);
    expect(processed.originalHeight).toBe(1200);
    expect(processed.autoRotated).toBe(true);
    expect(processed.exifStripped).toBe(true);
    expect(processed.provenance).toBe("derived-faithful");

    // 桌面 16:9、移动 4:5、缩略图 1:1 派生尺寸校验
    expect(processed.desktop.width / processed.desktop.height).toBeCloseTo(16 / 9, 1);
    expect(processed.mobile.width / processed.mobile.height).toBeCloseTo(4 / 5, 1);
    expect(processed.thumbnail.width).toBe(processed.thumbnail.height);
    expect(existsSync(processed.artifacts.desktop.outputPath)).toBe(true);
    expect(existsSync(processed.artifacts.mobile.outputPath)).toBe(true);
    expect(existsSync(processed.artifacts.thumbnail.outputPath)).toBe(true);

    // 验证派生文件 EXIF 已剥离且无旋转标签残留
    for (const artifact of [
      processed.artifacts.desktop,
      processed.artifacts.mobile,
      processed.artifacts.thumbnail,
    ]) {
      const meta = await sharp(artifact.outputPath).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.orientation === undefined || meta.orientation === 1).toBe(true);
    }

    // 紧主体边界框（覆盖全宽 96%）在 4:5 移动端无法不裁切主体 -> 自动降级 fit，文字叠加首屏降级 stack
    const outDirTightFit = join(tempDir, "derived-tight-fit");
    const tightFit = await processImageLocally({
      inputPath: origPath,
      outputDir: outDirTightFit,
      sourceAssetId: "photo-cnc-wide",
      subjectBBox: { x: 0.02, y: 0.05, width: 0.96, height: 0.9 },
      isTextOverlayHero: false,
    });
    expect(tightFit.artifacts.mobile.mode).toBe("fit");
    expect(tightFit.layoutFallback).toBe("fit");

    const outDirTightStack = join(tempDir, "derived-tight-stack");
    const tightStack = await processImageLocally({
      inputPath: origPath,
      outputDir: outDirTightStack,
      sourceAssetId: "photo-cnc-wide-hero",
      subjectBBox: { x: 0.02, y: 0.05, width: 0.96, height: 0.9 },
      isTextOverlayHero: true,
    });
    expect(tightStack.layoutFallback).toBe("stack");
    expect(sha256File(origPath)).toBe(originalShaBefore);

    // countUniqueRealPhotos 将 1 张原件 + 3 个派生尺寸（桌面/手机/缩略图）去重计为 1
    const baseAsset: MediaAsset = {
      id: "photo-cnc-01",
      path: "/media/machine-photo.jpg",
      alt: { en: "CNC original" },
      width: 1600,
      height: 1200,
      isHero: true,
      provenance: "original",
      usage: "product-evidence",
      verifiedSource: "catalog.pdf#p1",
    };
    const derivedAssets: MediaAsset[] = [
      {
        path: processed.desktop.src,
        alt: { en: "CNC desktop" },
        width: processed.desktop.width,
        height: processed.desktop.height,
        isHero: false,
        provenance: "derived-faithful",
        usage: "product-evidence",
        derivation: processed.artifacts.desktop.derivation,
      },
      {
        path: processed.mobile.src,
        alt: { en: "CNC mobile" },
        width: processed.mobile.width,
        height: processed.mobile.height,
        isHero: false,
        provenance: "derived-faithful",
        usage: "product-evidence",
        derivation: processed.artifacts.mobile.derivation,
      },
      {
        path: processed.thumbnail.src,
        alt: { en: "CNC thumb" },
        width: processed.thumbnail.width,
        height: processed.thumbnail.height,
        isHero: false,
        provenance: "derived-faithful",
        usage: "product-evidence",
        derivation: processed.artifacts.thumbnail.derivation,
      },
    ];
    const dossier = EnterpriseDossierSchema.parse({
      tenantId: "dedup-check",
      brandName: { en: "Dedup Co" },
      legalName: "Dedup Co",
      locales: ["en"],
      defaultLocale: "en",
      domain: "https://dedup.example",
      contact: { email: "info@dedup.example", phone: "+1-555-0100", addresses: [] },
      trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
      categories: [{ slug: "cnc", names: { en: "CNC" } }],
      heroMedia: baseAsset,
      factoryMedia: [derivedAssets[0]],
      products: [
        {
          slug: "cnc-1",
          sku: "CNC-1",
          categorySlug: "cnc",
          names: { en: "CNC 1" },
          summaries: { en: "5-axis CNC" },
          specs: [],
          applications: [],
          mediaAssets: [baseAsset, ...derivedAssets],
          faqs: [],
        },
      ],
    });
    expect(countUniqueRealPhotos(dossier)).toBe(1);
  });

  it("BlockRenderer 绑定 responsive 时渲染 <picture>/<source>/srcSet/fit/示意图徽章，未绑定时透明回退原 <img>", () => {
    const boundBlocks: StorefrontBlock[] = [
      {
        blockId: "hero-zh-responsive",
        blockType: "HeroMetricsBlock",
        props: {
          headline: "工业精密加工系统",
          subheadline: "桌面与移动端自适应主体裁切",
          primaryCtaLabel: "获取报价",
          primaryCtaHref: "/zh/rfq",
          metrics: [],
          heroImage: {
            src: "/media/orig-hero.jpg",
            alt: "工业精密加工系统（示意图）",
            width: 1600,
            height: 900,
            responsive: {
              desktop: {
                src: "/media/derived/hero-desktop.webp",
                width: 1280,
                height: 720,
                format: "webp",
              },
              mobile: {
                src: "/media/derived/hero-mobile.webp",
                width: 720,
                height: 900,
                format: "webp",
              },
              thumbnail: {
                src: "/media/derived/hero-thumb.webp",
                width: 400,
                height: 400,
                format: "webp",
              },
            },
            layoutFallback: "fit",
            isIllustration: true,
          },
        },
      },
    ];

    const boundHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: boundBlocks,
        locale: "zh",
      })
    );
    expect(boundHtml).toContain("<picture");
    expect(boundHtml).toContain('media="(max-width: 767px)"');
    expect(boundHtml).toContain('media="(min-width: 768px)"');
    expect(boundHtml).toContain("/media/derived/hero-mobile.webp");
    expect(boundHtml).toContain("/media/derived/hero-desktop.webp");
    expect(boundHtml).toContain("srcSet=");
    expect(boundHtml).toContain("<img");
    expect(boundHtml).toContain("object-contain");
    expect(boundHtml).toContain('data-layout-fallback="fit"');
    expect(boundHtml).toContain("示意图");

    // 英文语境下 isIllustration 渲染 "Illustration"
    const boundEnHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: boundBlocks,
        locale: "en",
      })
    );
    expect(boundEnHtml).toContain("Illustration");

    // 未绑定 responsive 时透明回退为纯 <img>，不输出 <picture>
    const legacyBlocks: StorefrontBlock[] = [
      {
        blockId: "hero-en-legacy",
        blockType: "HeroMetricsBlock",
        props: {
          headline: "Legacy Precision Line",
          primaryCtaLabel: "Contact",
          primaryCtaHref: "/en/rfq",
          metrics: [],
          heroImage: {
            src: "/media/legacy-hero.jpg",
            alt: "Legacy CNC Machine",
            width: 1600,
            height: 900,
          },
        },
      },
    ];
    const legacyHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: legacyBlocks,
        locale: "en",
      })
    );
    expect(legacyHtml).not.toContain("<picture");
    expect(legacyHtml).toContain("<img");
    expect(legacyHtml).toContain("/media/legacy-hero.jpg");
  });

  it("materializeStandaloneSite 将派生图拷贝至 public/media/derived/，且导出工程零 sharp/antd/@siteforge/* 依赖", async () => {
    const { dossier, blueprint, paths } = loadRealWorkspace("llm-live-robotics");
    const generator = new SiteGeneratorEngine();
    const compiled = generator.compileSiteManifest(dossier, blueprint);

    const inventory = await buildMediaInventory({
      dossier,
      rawMediaDir: paths.rawMediaDir,
      publicMediaDir: paths.sitePublicMediaDir,
      artifactsDir: join(tempDir, "export-artifacts"),
    });
    const plan = buildReadOnlyMediaPlan(compiled, dossier, inventory);
    const derivedDir = join(tempDir, "derived-stage");
    const bindings = await materializeMediaBindings({
      mediaPlan: plan,
      mediaInventory: inventory,
      mediaRootDir: paths.rawMediaDir,
      fallbackMediaDirs: [paths.sitePublicMediaDir],
      outputDir: derivedDir,
      publicUrlPrefix: "/media/derived",
    });

    const boundSite = applyMediaBindingsToCompiledSite(compiled, bindings);
    const exportedSiteDir = join(tempDir, "standalone-exported");
    generator.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: exportedSiteDir,
      rawMediaDir: paths.rawMediaDir,
      derivedMediaDir: derivedDir,
      compiledSite: boundSite,
      force: true,
    });

    const exportedDerivedDir = join(exportedSiteDir, "public", "media", "derived");
    expect(existsSync(exportedDerivedDir)).toBe(true);
    const exportedDerivedFiles = readdirSync(exportedDerivedDir);
    expect(exportedDerivedFiles.length).toBeGreaterThan(0);
    expect(exportedDerivedFiles.some((f) => f.endsWith(".webp"))).toBe(true);

    // 导出工程 package.json 严禁包含 sharp / antd / @siteforge/*
    const pkgJson = JSON.parse(
      readFileSync(join(exportedSiteDir, "package.json"), "utf8")
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = {
      ...(pkgJson.dependencies ?? {}),
      ...(pkgJson.devDependencies ?? {}),
    };
    expect(allDeps.sharp).toBeUndefined();
    expect(allDeps.antd).toBeUndefined();
    expect(Object.keys(allDeps).some((k) => k.startsWith("@siteforge/"))).toBe(false);

    // 导出的 site.json 保留已绑定的 responsive 派生路径
    const exportedSiteJson = JSON.parse(
      readFileSync(join(exportedSiteDir, "src", "data", "site.json"), "utf8")
    ) as CompiledTenantSite;
    const heroBlock = exportedSiteJson.pages
      .find((p) => p.pageType === "home")
      ?.blocks.find((b) => b.blockType === "HeroMetricsBlock") as CompiledBlock | undefined;
    const heroImg = heroBlock?.props?.heroImage as
      | { responsive?: { desktop?: { src: string }; mobile?: { src: string } } }
      | undefined;
    expect(heroImg?.responsive?.desktop?.src).toMatch(/^\/media\/derived\//);
    expect(heroImg?.responsive?.mobile?.src).toMatch(/^\/media\/derived\//);
  });
});

describe("WP-11: 受控修图/生图服务、反编造、隐私隔离与编排器集成", () => {
  /** 创建包含指定租户工作区与真实源图的临时沙箱。 */
  async function setupTenantSandbox(slug: string) {
    const wsRoot = join(tempDir, "sandbox");
    const tenantDir = join(wsRoot, "workspaces", slug);
    const rawMediaDir = join(tenantDir, "dossier", "raw", "media");
    const outputDir = join(tenantDir, "dossier", "artifacts", "builds", "candidate", "media");
    mkdirSync(rawMediaDir, { recursive: true });
    mkdirSync(outputDir, { recursive: true });
    const srcImage = join(rawMediaDir, "product-01.png");
    await createRealLandscapePng(srcImage, 1200, 900);
    return { wsRoot, tenantDir, rawMediaDir, outputDir, srcImage };
  }

  it("模型超时触发确定性降级链（verified-old-image -> no-image-layout -> reshoot-checklist）且不阻断整站编译", async () => {
    const { wsRoot, outputDir, srcImage } = await setupTenantSandbox("timeout-tenant");
    const slowTransport: ImageProviderTransport = {
      name: "slow-mock-provider",
      generateImage: async (_payload, signal) =>
        new Promise((_resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("should-have-timed-out")), 5000);
          signal.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new Error("aborted-timeout"));
          });
        }),
    };

    const adapter = new ImageServiceAdapter({
      privacy: {
        privacyMode: "external-opt-in",
        tenantAllowExternalMedia: true,
        serverExternalImageEnabled: true,
      },
      budget: { timeoutMs: 40 },
      transport: slowTransport,
    });

    // 1) 有已核验旧图 -> 降级 verified-old-image
    const resOld = await adapter.generate({
      tenantId: "timeout-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "home",
      slot: "ambient-bg-1",
      purpose: "Hero ambient backdrop",
      aspectRatio: "16:9",
      evidence: "decoration",
      subjectKind: "ambient-backdrop",
      verifiedFallbackAssetPath: srcImage,
      required: true,
    });
    expect(resOld.status).toBe("fallback");
    expect(resOld.fallback).toBe("verified-old-image");
    expect(resOld.fallbackReason).toBe("provider-timeout");
    expect(resOld.assetPath).toBe(srcImage);

    // 2) 无旧图且非必需 -> 降级 no-image-layout
    const resNoImg = await adapter.generate({
      tenantId: "timeout-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "home",
      slot: "ambient-bg-2",
      purpose: "Optional section backdrop",
      aspectRatio: "16:9",
      evidence: "decoration",
      subjectKind: "ambient-backdrop",
      required: false,
    });
    expect(resNoImg.status).toBe("fallback");
    expect(resNoImg.fallback).toBe("no-image-layout");
    expect(resNoImg.fallbackReason).toBe("provider-timeout");

    // 3) 无旧图且必需 -> 降级 reshoot-checklist
    const resReshoot = await adapter.generate({
      tenantId: "timeout-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "home",
      slot: "ambient-bg-3",
      purpose: "Required visual slot",
      aspectRatio: "16:9",
      evidence: "decoration",
      subjectKind: "ambient-backdrop",
      required: true,
    });
    expect(resReshoot.status).toBe("fallback");
    expect(resReshoot.fallback).toBe("reshoot-checklist");
    expect(resReshoot.fallbackReason).toBe("provider-timeout");
    expect(resReshoot.reshootSpec).toBeDefined();

    // 4) 注入超时 adapter 运行真实编排器 -> 整站仍可成功编译出完整页面与产物
    const { dossier, blueprint, paths } = loadRealWorkspace("llm-live-robotics");
    const buildWsRoot = join(tempDir, "timeout-build-root");
    const clonedPaths = resolveTenantWorkspacePaths(buildWsRoot, "llm-live-robotics");
    mkdirSync(clonedPaths.dossierDir, { recursive: true });
    if (existsSync(paths.rawMediaDir)) {
      cpSync(paths.rawMediaDir, clonedPaths.rawMediaDir, { recursive: true });
    }
    const buildResult = await runSiteBuild({
      workspaceRoot: buildWsRoot,
      slug: "llm-live-robotics",
      mode: "create",
      source: "admin",
      dossier: structuredClone(dossier),
      reworkEnabled: false,
      modelReview: false,
      planning: { aiMode: "off" },
      imageService: adapter,
      collectReference: async () => ({
        blueprint: structuredClone(blueprint),
        skipped: true,
        summary: "复用仓内样本蓝图",
      }),
    });
    expect(buildResult.site.pages.length).toBeGreaterThan(0);
    const runFiles = buildFiles(buildWsRoot, "llm-live-robotics", buildResult.run.run_id);
    expect(existsSync(runFiles.mediaInventory)).toBe(true);
    expect(existsSync(runFiles.mediaPlan)).toBe(true);
    expect(existsSync(runFiles.mediaBindings)).toBe(true);
  }, 15_000);

  it("单站预算/配额耗尽后拒绝超额付费调用并优雅降级", async () => {
    const { wsRoot, outputDir } = await setupTenantSandbox("budget-tenant");
    const fakePng = await sharp({
      create: { width: 32, height: 32, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const generateImageSpy = vi.fn(async () => ({
      imageBuffer: fakePng,
      mimeType: "image/png" as const,
      costUsd: 0.35,
    }));

    const adapter = new ImageServiceAdapter({
      privacy: {
        privacyMode: "external-opt-in",
        tenantAllowExternalMedia: true,
        serverExternalImageEnabled: true,
      },
      budget: { maxCallsPerSite: 1, maxCostUsdPerSite: 0.5, timeoutMs: 5000 },
      transport: { name: "metered-provider", generateImage: generateImageSpy },
    });

    const first = await adapter.generate({
      tenantId: "budget-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "home",
      slot: "bg-1",
      purpose: "First abstract backdrop",
      aspectRatio: "16:9",
      evidence: "decoration",
      subjectKind: "abstract-cover",
    });
    expect(first.status).toBe("completed");
    expect(first.costUsd).toBe(0.35);
    expect(adapter.getSiteBudgetStatus("budget-tenant").callsUsed).toBe(1);

    const second = await adapter.generate({
      tenantId: "budget-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "home",
      slot: "bg-2",
      purpose: "Second abstract backdrop exceeding budget",
      aspectRatio: "16:9",
      evidence: "decoration",
      subjectKind: "abstract-cover",
      required: false,
    });
    expect(second.status).toBe("fallback");
    expect(second.budgetExceeded).toBe(true);
    expect(second.externalCallAttempted).toBe(false);
    expect(second.costUsd).toBe(0);
    expect(second.fallback).toBe("no-image-layout");
    expect(generateImageSpy).toHaveBeenCalledTimes(1);

    // 上游返回 429 配额耗尽同样安全降级
    const quotaTransport: ImageProviderTransport = {
      name: "quota-429-provider",
      generateImage: async () => {
        throw new Error("HTTP 429 quota exhausted");
      },
    };
    const quotaAdapter = new ImageServiceAdapter({
      privacy: {
        privacyMode: "external-opt-in",
        tenantAllowExternalMedia: true,
        serverExternalImageEnabled: true,
      },
      transport: quotaTransport,
    });
    const quotaRes = await quotaAdapter.generate({
      tenantId: "budget-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "home",
      slot: "bg-quota",
      purpose: "Quota test backdrop",
      aspectRatio: "16:9",
      evidence: "decoration",
      subjectKind: "abstract-cover",
      required: false,
    });
    expect(quotaRes.status).toBe("fallback");
    expect(quotaRes.fallbackReason).toBe("provider-quota-exceeded");
  });

  it("跨租户素材路径、路径穿越与租户归属不匹配一律显式拒绝（CROSS_TENANT_ACCESS）", async () => {
    const tenantA = await setupTenantSandbox("tenant-alpha");
    const tenantB = await setupTenantSandbox("tenant-beta");

    const adapter = createDefaultImageServiceAdapter();

    // 1) 直接读取另一个租户工作区文件
    await expect(
      adapter.edit({
        tenantId: "tenant-alpha",
        workspaceRoot: tenantA.wsRoot,
        outputDir: tenantA.outputDir,
        page: "home",
        slot: "primary",
        purpose: "Cross-tenant direct read",
        aspectRatio: "16:9",
        evidence: "verified-product",
        sourceAssetId: "asset-01",
        sourceAssetPath: tenantB.srcImage,
      })
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ImageServiceError && err.code === "CROSS_TENANT_ACCESS"
    );

    // 2) 相对路径穿越至另一租户目录
    await expect(
      adapter.edit({
        tenantId: "tenant-alpha",
        workspaceRoot: tenantA.wsRoot,
        outputDir: tenantA.outputDir,
        page: "home",
        slot: "primary",
        purpose: "Cross-tenant traversal",
        aspectRatio: "16:9",
        evidence: "verified-product",
        sourceAssetId: "asset-02",
        sourceAssetPath: "../../workspaces/tenant-beta/dossier/raw/media/product-01.png",
      })
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ImageServiceError && err.code === "CROSS_TENANT_ACCESS"
    );

    // 3) sourceAssetTenantId 与请求租户不一致
    await expect(
      adapter.edit({
        tenantId: "tenant-alpha",
        workspaceRoot: tenantA.wsRoot,
        outputDir: tenantA.outputDir,
        page: "home",
        slot: "primary",
        purpose: "Cross-tenant metadata mismatch",
        aspectRatio: "16:9",
        evidence: "verified-product",
        sourceAssetId: "asset-03",
        sourceAssetPath: tenantA.srcImage,
        sourceAssetTenantId: "tenant-beta",
      })
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ImageServiceError && err.code === "CROSS_TENANT_ACCESS"
    );

    // 4) sourceAssetId 携带其他租户前缀
    await expect(
      adapter.edit({
        tenantId: "tenant-alpha",
        workspaceRoot: tenantA.wsRoot,
        outputDir: tenantA.outputDir,
        page: "home",
        slot: "primary",
        purpose: "Cross-tenant asset id prefix",
        aspectRatio: "16:9",
        evidence: "verified-product",
        sourceAssetId: "tenant-beta:asset-99",
        sourceAssetPath: tenantA.srcImage,
      })
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ImageServiceError && err.code === "CROSS_TENANT_ACCESS"
    );
  });

  it("过期构建版本回传被拦截（stale-rejected），绝不落盘覆盖新版构建候选", async () => {
    expect(isStaleBuildResult("rev-2", "rev-1")).toBe(true);
    expect(isStaleBuildResult("rev-2", "rev-2")).toBe(false);

    const { wsRoot, outputDir, srcImage } = await setupTenantSandbox("stale-tenant");
    const fakePng = await sharp({
      create: { width: 32, height: 32, channels: 4, background: { r: 200, g: 200, b: 200, alpha: 1 } },
    })
      .png()
      .toBuffer();

    let latestRevision = "rev-001";
    const adapter = new ImageServiceAdapter({
      privacy: {
        privacyMode: "external-opt-in",
        tenantAllowExternalMedia: true,
        serverExternalImageEnabled: true,
      },
      transport: {
        name: "stale-test-provider",
        generateBackground: async () => {
          // 模拟异步任务进行期间，编排器已推进到新版 rev-002
          latestRevision = "rev-002";
          return {
            backgroundBuffer: fakePng,
            mimeType: "image/png",
            costUsd: 0.12,
            buildRevision: "rev-001",
          };
        },
        generateImage: async () => {
          return {
            imageBuffer: fakePng,
            mimeType: "image/png",
            costUsd: 0.15,
            buildRevision: "rev-outdated",
          };
        },
      },
    });

    const beforeFiles = readdirSync(outputDir);
    const editRes = await adapter.edit({
      tenantId: "stale-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "product-detail",
      slot: "primary",
      purpose: "Neutral studio bg",
      aspectRatio: "4:3",
      evidence: "verified-product",
      sourceAssetId: "prod-01",
      sourceAssetPath: srcImage,
      expectedBuildRevision: "rev-001",
      getCurrentBuildRevision: () => latestRevision,
    });
    expect(editRes.status).toBe("stale-rejected");
    expect(editRes.staleRejected).toBe(true);
    // 绝不向候选输出目录写入过期合成图
    expect(readdirSync(outputDir)).toEqual(beforeFiles);

    const genRes = await adapter.generate({
      tenantId: "stale-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "home",
      slot: "bg",
      purpose: "Abstract cover",
      aspectRatio: "16:9",
      evidence: "decoration",
      subjectKind: "abstract-cover",
      expectedBuildRevision: "rev-002",
    });
    expect(genRes.status).toBe("stale-rejected");
    expect(genRes.staleRejected).toBe(true);
    expect(readdirSync(outputDir)).toEqual(beforeFiles);
  });

  it("重复相同任务命中持久化幂等缓存且 costUsd === 0（零重复计费），边缘失败回退原图，标题压图遵循先改布局", async () => {
    const { wsRoot, outputDir, srcImage } = await setupTenantSandbox("idem-tenant");
    const origSha = sha256File(srcImage);
    const bgPng = await sharp({
      create: { width: 40, height: 40, channels: 4, background: { r: 245, g: 247, b: 250, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const bgSpy = vi.fn(async () => ({
      backgroundBuffer: bgPng,
      mimeType: "image/png" as const,
      costUsd: 0.18,
      cutoutMetrics: {
        edgeConfidence: 0.94,
        transparentRatio: 0.42,
        foregroundCoverageRatio: 0.52,
        interiorHoleRatio: 0.01,
      },
    }));

    const adapter1 = new ImageServiceAdapter({
      privacy: {
        privacyMode: "external-opt-in",
        tenantAllowExternalMedia: true,
        serverExternalImageEnabled: true,
      },
      transport: { name: "idem-provider", generateBackground: bgSpy },
    });

    const editReq = {
      tenantId: "idem-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "product-detail",
      slot: "primary",
      purpose: "Clean neutral studio backdrop",
      aspectRatio: "4:3",
      evidence: "verified-product" as const,
      sourceAssetId: "prod-01",
      sourceAssetPath: srcImage,
      neutralBackgroundColor: "#F8FAFC",
    };

    // 首次提交：真实调用供应商，产出 provenance: "composite"，原图零修改
    const first = await adapter1.edit(editReq);
    expect(first.status).toBe("completed");
    expect(first.cacheHit).toBe(false);
    expect(first.costUsd).toBe(0.18);
    expect(first.provenance).toBe("composite");
    expect(first.foregroundLocked).toBe(true);
    expect(sha256File(srcImage)).toBe(origSha);
    expect(bgSpy).toHaveBeenCalledTimes(1);

    // 跨新实例重复提交相同任务：命中磁盘持久化幂等缓存，costUsd === 0，绝不二次计费
    const adapter2 = new ImageServiceAdapter({
      privacy: {
        privacyMode: "external-opt-in",
        tenantAllowExternalMedia: true,
        serverExternalImageEnabled: true,
      },
      transport: { name: "idem-provider", generateBackground: bgSpy },
    });
    const second = await adapter2.edit(editReq);
    expect(second.status).toBe("completed");
    expect(second.cacheHit).toBe(true);
    expect(second.costUsd).toBe(0);
    expect(second.taskKey).toBe(first.taskKey);
    expect(second.assetPath).toBe(first.assetPath);
    expect(bgSpy).toHaveBeenCalledTimes(1);

    // 抠图边缘/细线缆质检失败 -> 自动回退原图，绝不调用供应商
    const badCutout = await adapter2.edit({
      ...editReq,
      purpose: "Cable product cutout",
      cutoutMetrics: {
        edgeConfidence: 0.45,
        interiorHoleRatio: 0.3,
        hasFineCableRisk: true,
      },
    });
    expect(badCutout.status).toBe("fallback");
    expect(badCutout.usedOriginalPhoto).toBe(true);
    expect(badCutout.assetPath).toBe(srcImage);
    expect(badCutout.fallback).toBe("verified-old-image");
    expect(badCutout.externalCallAttempted).toBe(false);

    // 标题压住主体 -> 先调布局再扩图（layout-before-outpaint），绝不重绘产品
    const collisionRes = await adapter2.edit({
      ...editReq,
      purpose: "Hero title collision",
      titleCollidesWithSubject: true,
    });
    expect(collisionRes.status).toBe("layout-recommended");
    expect(collisionRes.layoutBeforeOutpaintApplied).toBe(true);
    expect(collisionRes.recommendedLayout).toBe("split-layout");
    expect(collisionRes.externalCallAttempted).toBe(false);
    expect(collisionRes.costUsd).toBe(0);
  });

  it("缺失真实证据（产品/厂房/证书/案例/无源技术图）一律拒绝生成并仅输出补拍清单", async () => {
    const { wsRoot, outputDir } = await setupTenantSandbox("no-fake-tenant");
    const genSpy = vi.fn();
    const adapter = new ImageServiceAdapter({
      privacy: {
        privacyMode: "external-opt-in",
        tenantAllowExternalMedia: true,
        serverExternalImageEnabled: true,
      },
      transport: { name: "strict-provider", generateImage: genSpy },
    });

    const cases = [
      { evidence: "verified-product" as const, subjectKind: "product" as const, sku: "OPT-100" },
      { evidence: "verified-company" as const, subjectKind: "factory" as const },
      { evidence: "verified-company" as const, subjectKind: "certificate" as const },
      { evidence: "verified-case" as const, subjectKind: "case-study" as const },
      { evidence: "illustration" as const, subjectKind: "technical-diagram" as const },
    ];

    for (const c of cases) {
      const res = await adapter.generate({
        tenantId: "no-fake-tenant",
        workspaceRoot: wsRoot,
        outputDir,
        page: "product-detail",
        slot: `slot-${c.subjectKind}`,
        sku: c.sku,
        purpose: `Missing real ${c.subjectKind}`,
        aspectRatio: "4:3",
        evidence: c.evidence,
        subjectKind: c.subjectKind,
      });
      expect(res.status).toBe("refused");
      expect(res.refused).toBe(true);
      expect(res.costUsd).toBe(0);
      expect(res.externalCallAttempted).toBe(false);
      expect(res.fallback).toBe("reshoot-checklist");
      expect(res.reshootSpec).toBeDefined();
      expect(res.reshootSpec!.page).toBe("product-detail");
      expect(res.reshootSpec!.slot).toBe(`slot-${c.subjectKind}`);
      expect(res.reshootSpec!.minWidth).toBeGreaterThan(0);
      expect(res.reshootSpec!.minHeight).toBeGreaterThan(0);
      if (c.sku) {
        expect(res.reshootSpec!.sku).toBe(c.sku);
      }
    }
    expect(genSpy).not.toHaveBeenCalled();
  });

  it("lumen-optics（3 款缺实拍）仅生成 1 张抽象背景：盖戳 generated/isIllustration，实拍数仍为 0，缺图门禁保留", async () => {
    const { dossier: origDossier, blueprint, paths } = loadRealWorkspace("lumen-optics");
    const dossier = structuredClone(origDossier);
    expect(countUniqueRealPhotos(dossier)).toBe(0);

    const wsRoot = join(tempDir, "lumen-ws");
    const tenantDir = join(wsRoot, "workspaces", "lumen-optics");
    const outDir = join(tenantDir, "dossier", "artifacts", "builds", "candidate", "media");
    mkdirSync(outDir, { recursive: true });

    const adapter = createDefaultImageServiceAdapter();
    const genBackdrop = await adapter.generate({
      tenantId: "lumen-optics",
      workspaceRoot: wsRoot,
      outputDir: outDir,
      page: "home",
      slot: "hero-backdrop",
      purpose: "Optical brand abstract ambient cover",
      aspectRatio: "16:9",
      evidence: "decoration",
      subjectKind: "abstract-cover",
      brandColors: [blueprint.designTokens.primaryColor, blueprint.designTokens.accentColor],
      allowLocalSyntheticBackdrop: true,
    });

    expect(genBackdrop.status).toBe("completed");
    expect(genBackdrop.provenance).toBe("generated");
    expect(genBackdrop.usage).toBe("decoration");
    expect(genBackdrop.isIllustration).toBe(true);
    expect(genBackdrop.illustrationLabel).toEqual({ zh: "示意图", en: "Illustration" });
    expect(genBackdrop.assetPath && existsSync(genBackdrop.assetPath)).toBe(true);

    // 将该生成抽象背景挂入 lumen-optics 首屏（标明 provenance: "generated"）
    dossier.heroMedia = {
      id: "gen-lumen-bg",
      path: "/media/generated-lumen-bg.svg",
      alt: {
        en: "Lumen Optics abstract cover (Illustration)",
        zh: "流明光电抽象封面（示意图）",
      },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "generated",
      usage: "decoration",
    };

    // 实拍计数必须严格保持为 0
    expect(countUniqueRealPhotos(dossier)).toBe(0);

    // 就绪度门禁与构建发现必须完整保留缺图记录与阻断门禁
    const readiness = evaluateBuildReadiness(dossier, { workspacePaths: paths });
    expect(
      readiness.gaps.some((g) => g.code.includes("photo") || g.code.includes("media"))
    ).toBe(true);

    const generator = new SiteGeneratorEngine();
    const compiled = generator.compileSiteManifest(dossier, blueprint);
    const quality = evaluateSiteQuality({
      dossier,
      blueprint,
      site: compiled,
      workspaceRoot: fixtureSuite.root,
      realPhotosCount: countUniqueRealPhotos(dossier),
      generatedVisualsCount: 1,
    });
    const findings = buildFindings(quality, blueprint, dossier, paths);
    expect(findings.some((f) => f.code === "photo-missing")).toBe(true);

    // 用图计划仍为所有必需产品槽位输出 request-reshoot
    const inventory = await buildMediaInventory({
      dossier,
      rawMediaDir: paths.rawMediaDir,
      publicMediaDir: paths.sitePublicMediaDir,
      artifactsDir: join(tempDir, "lumen-artifacts"),
    });
    const plan = buildReadOnlyMediaPlan(compiled, dossier, inventory);
    expect(plan.summary.coverageRate).toBe(1);
    expect(plan.summary.reshootCount).toBeGreaterThan(0);
  });

  it("默认私有模式无双授权绝不外发；双授权开启时外发载荷严格脱敏（零 dossier/联系人/邮箱/电话/询盘泄露）", async () => {
    const { wsRoot, outputDir, srcImage } = await setupTenantSandbox("privacy-tenant");
    const capturedEditPayloads: SanitizedExternalEditPayload[] = [];
    const capturedGenPayloads: SanitizedExternalGeneratePayload[] = [];
    const tinyPng = await sharp({
      create: { width: 24, height: 24, channels: 4, background: { r: 240, g: 240, b: 240, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const spyTransport: ImageProviderTransport = {
      name: "audit-transport",
      generateBackground: async (payload) => {
        capturedEditPayloads.push(payload);
        return { backgroundBuffer: tinyPng, mimeType: "image/png", costUsd: 0.1 };
      },
      generateImage: async (payload) => {
        capturedGenPayloads.push(payload);
        return { imageBuffer: tinyPng, mimeType: "image/png", costUsd: 0.1 };
      },
    };

    // 1) 默认模式 / 仅租户开启 / 仅服务端开启：均严禁外发
    const blockedAdapters = [
      createDefaultImageServiceAdapter({ transport: spyTransport }),
      new ImageServiceAdapter({
        privacy: { tenantAllowExternalMedia: true, serverExternalImageEnabled: false },
        transport: spyTransport,
      }),
      new ImageServiceAdapter({
        privacy: { tenantAllowExternalMedia: false, serverExternalImageEnabled: true },
        transport: spyTransport,
      }),
    ];

    for (const adapter of blockedAdapters) {
      expect(adapter.canCallExternalProvider()).toBe(false);
      const res = await adapter.generate({
        tenantId: "privacy-tenant",
        workspaceRoot: wsRoot,
        outputDir,
        page: "home",
        slot: "bg",
        purpose: "Private mode check",
        aspectRatio: "16:9",
        evidence: "decoration",
        subjectKind: "abstract-cover",
        required: false,
      });
      expect(res.externalCallPermitted).toBe(false);
      expect(res.externalCallAttempted).toBe(false);
      expect(res.fallbackReason).toBe("privacy-local-only");
    }
    expect(capturedEditPayloads).toHaveLength(0);
    expect(capturedGenPayloads).toHaveLength(0);

    // 2) 双授权开启：携带敏感字段的 extraContext 在外发前必须被彻底剥离/脱敏
    const optInAdapter = new ImageServiceAdapter({
      privacy: {
        privacyMode: "external-opt-in",
        tenantAllowExternalMedia: true,
        serverExternalImageEnabled: true,
      },
      transport: spyTransport,
    });

    const sensitiveExtra = {
      dossier: { legalName: "Secret Factory Ltd", taxId: "91440300SECRET" },
      contact: { email: "ceo@secret-factory.com", phone: "+86-138-0013-8000" },
      inquiries: [{ buyerEmail: "buyer@client.io", message: "Order 500 units" }],
      safeNote: "Contact boss@secret-factory.com or +86-138-0013-8000 at C:\\Users\\Admin\\secret.json",
    };

    await optInAdapter.edit({
      tenantId: "privacy-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "product-detail",
      slot: "primary",
      purpose: "Neutral background for ceo@secret-factory.com",
      aspectRatio: "4:3",
      evidence: "verified-product",
      sourceAssetId: "priv-01",
      sourceAssetPath: srcImage,
      extraContext: sensitiveExtra,
    });

    await optInAdapter.generate({
      tenantId: "privacy-tenant",
      workspaceRoot: wsRoot,
      outputDir,
      page: "home",
      slot: "ambient",
      purpose: "Abstract backdrop for +86-138-0013-8000",
      aspectRatio: "16:9",
      evidence: "decoration",
      subjectKind: "abstract-cover",
      extraContext: sensitiveExtra,
    });

    expect(capturedEditPayloads).toHaveLength(1);
    expect(capturedGenPayloads).toHaveLength(1);

    const serialized = JSON.stringify({
      edit: capturedEditPayloads[0],
      gen: capturedGenPayloads[0],
    });
    expect(serialized).not.toContain("Secret Factory Ltd");
    expect(serialized).not.toContain("91440300SECRET");
    expect(serialized).not.toContain("ceo@secret-factory.com");
    expect(serialized).not.toContain("boss@secret-factory.com");
    expect(serialized).not.toContain("buyer@client.io");
    expect(serialized).not.toContain("138-0013-8000");
    expect(serialized).not.toContain("Order 500 units");
    expect(serialized).not.toContain("C:\\\\Users\\\\Admin");
  });

  it("编排器端到端 Stage 3 落盘 media-inventory / media-plan / media-bindings，派生产物严格隔离在私有构建候选内", async () => {
    const { dossier, blueprint, paths } = loadRealWorkspace("llm-live-robotics");
    const wsRoot = join(tempDir, "orch-e2e");
    const sourcePaths = resolveTenantWorkspacePaths(wsRoot, "llm-live-robotics");
    mkdirSync(sourcePaths.dossierDir, { recursive: true });
    cpSync(paths.rawMediaDir, sourcePaths.rawMediaDir, { recursive: true });

    const { run, site } = await runSiteBuild({
      workspaceRoot: wsRoot,
      slug: "llm-live-robotics",
      mode: "create",
      source: "admin",
      dossier: structuredClone(dossier),
      reworkEnabled: false,
      modelReview: false,
      planning: { aiMode: "off" },
      collectReference: async () => ({
        blueprint: structuredClone(blueprint),
        skipped: true,
        summary: "复用仓内样本蓝图",
      }),
    });

    const files = buildFiles(wsRoot, "llm-live-robotics", run.run_id);
    const inventory = MediaInventorySchema.parse(
      JSON.parse(readFileSync(files.mediaInventory, "utf8"))
    );
    const plan = MediaPlanSchema.parse(JSON.parse(readFileSync(files.mediaPlan, "utf8")));
    const bindings = MediaBindingsSchema.parse(
      JSON.parse(readFileSync(files.mediaBindings, "utf8"))
    );

    expect(inventory.items.length).toBeGreaterThan(0);
    expect(plan.summary.totalSlots).toBeGreaterThan(0);
    expect(plan.summary.coverageRate).toBe(1);
    expect(bindings.bindings.length).toBe(plan.slots.length);
    expect(bindings.total_cost_usd).toBe(0);

    // 派生文件仅落盘在 builds/<runId>/workspaces/<slug>/site/public/media/derived/，绝不自动写入公开站点目录
    const candidateDerivedDir = join(files.candidate.sitePublicMediaDir, "derived");
    expect(existsSync(candidateDerivedDir)).toBe(true);
    expect(readdirSync(candidateDerivedDir).length).toBeGreaterThan(0);
    expect(existsSync(join(sourcePaths.sitePublicMediaDir, "derived"))).toBe(false);

    // 编译后的候选站点已成功绑定响应式多尺寸图片
    const heroBlock = site.pages
      .find((p) => p.pageType === "home")
      ?.blocks.find((b) => b.blockType === "HeroMetricsBlock");
    const heroImg = heroBlock?.props?.heroImage as
      | { responsive?: { desktop?: { src: string }; mobile?: { src: string } } }
      | undefined;
    expect(heroImg?.responsive?.desktop?.src).toMatch(/^\/media\/derived\//);
    expect(heroImg?.responsive?.mobile?.src).toMatch(/^\/media\/derived\//);
  }, 15_000);
});
