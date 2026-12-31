/**
 * @file Agent 2 美工图片二次优化引擎与 Agent 6 独立站评审官防裁切/悬浮组件检测单元测试
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EnterpriseDossierSchema, type EnterpriseDossier } from "@siteforge/contracts";
import {
  classifyForgeDisplayFit,
  isLikelyDocumentPageImage,
  optimizeForgeMediaAssets,
} from "../packages/generator/src/forge-media-art-director";
import {
  FORGE_LOCKS_FILE,
  materializeForgeScaffold,
  scanForgeSecurityAndFacts,
  verifyForgeLocks,
  type ForgeLocksManifest,
} from "../packages/generator/src/forge-scaffold";
import {
  evaluateFloatingWidgetObstruction,
  evaluateProductImageCropping,
  inspectForgeExport,
} from "../packages/generator/src/forge-critic";
import { enrichDossierWithMaterialMedia } from "../apps/platform/src/lib/material-media";

const fixtureDossier = EnterpriseDossierSchema.parse(
  JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8"))
);

let workDir: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), "sf-media-critic-"));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

function sha256File(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

/** 构造模拟 PDF 画册白底文档整页 JPEG（A4 竖版，带白边与多行深色排版正文/规格表）。 */
async function createMockBrochurePageJpeg(destPath: string): Promise<void> {
  const width = 1240;
  const height = 1754;
  const lines: string[] = [];
  for (let i = 0; i < 18; i += 1) {
    const y = 260 + i * 72;
    lines.push(`<rect x="130" y="${y}" width="320" height="14" fill="#1E293B" />`);
    lines.push(`<rect x="490" y="${y}" width="260" height="14" fill="#334155" />`);
    lines.push(`<rect x="790" y="${y}" width="310" height="14" fill="#475569" />`);
    lines.push(`<line x1="120" y1="${y + 34}" x2="1120" y2="${y + 34}" stroke="#94A3B8" stroke-width="3" />`);
  }
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF" />`,
    `<rect x="120" y="130" width="980" height="64" fill="#0F172A" />`,
    ...lines,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
}

/** 构造模拟真实工厂产线满幅横图 JPEG（暗蓝设备与橙色工业灯光，无白边）。 */
async function createMockFactorySceneJpeg(destPath: string): Promise<void> {
  const width = 1600;
  const height = 900;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0F2942"/><stop offset="100%" stop-color="#1E3A5F"/></linearGradient></defs>`,
    `<rect width="${width}" height="${height}" fill="url(#bg)" />`,
    `<rect x="0" y="560" width="${width}" height="340" fill="#243447" />`,
    `<rect x="120" y="240" width="480" height="360" rx="8" fill="#334E68" />`,
    `<rect x="660" y="200" width="520" height="400" rx="8" fill="#2C4969" />`,
    `<rect x="1220" y="260" width="320" height="340" rx="8" fill="#3E5C76" />`,
    `<rect x="200" y="300" width="120" height="80" fill="#F59E0B" />`,
    `<rect x="740" y="280" width="140" height="90" fill="#0EA5E9" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
}

/** 构造模拟工业长杆液位/雷达探杆竖版实拍 JPEG（509×1600，白底居中单体设备）。 */
async function createMockTallProbeJpeg(destPath: string): Promise<void> {
  const width = 509;
  const height = 1600;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF" />`,
    `<rect x="155" y="120" width="200" height="220" rx="20" fill="#1D4ED8" />`,
    `<rect x="180" y="340" width="150" height="80" fill="#64748B" />`,
    `<rect x="235" y="420" width="40" height="1060" fill="#94A3B8" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer());
}

/** 构造模拟透明背景工业阀门 PNG 抠图（800×800 RGBA）。 */
async function createMockSquareCutoutPng(destPath: string): Promise<void> {
  const size = 800;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">`,
    `<rect x="220" y="260" width="360" height="280" rx="28" fill="#475569" />`,
    `<circle cx="400" cy="400" r="95" fill="#DC2626" />`,
    `<rect x="340" y="140" width="120" height="130" fill="#334155" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).png().toBuffer());
}

/** 构造模拟全幅实景应用场景产品照 JPEG（1400×900，无白边）。 */
async function createMockSceneProductJpeg(destPath: string): Promise<void> {
  const width = 1400;
  const height = 900;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" fill="#1E293B" />`,
    `<rect x="0" y="600" width="${width}" height="300" fill="#334155" />`,
    `<rect x="360" y="220" width="680" height="420" rx="16" fill="#0F766E" />`,
    `<circle cx="700" cy="430" r="110" fill="#F97316" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
}

/** 构造模拟深色满幅封面画册/演示稿 JPEG（无白边，用于检验深色 PDF 封面与 16:9 幻灯片拦截）。 */
async function createMockDarkCoverPdfJpeg(
  destPath: string,
  width: number,
  height: number,
  accentHex = "#0EA5E9"
): Promise<void> {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" fill="#0B1F3A" />`,
    `<rect x="64" y="${Math.round(height * 0.25)}" width="${Math.round(width * 0.55)}" height="36" fill="#FFFFFF" />`,
    `<rect x="64" y="${Math.round(height * 0.34)}" width="${Math.round(width * 0.4)}" height="20" fill="${accentHex}" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
}

/** 构造模拟真实工厂 3:2 横幅实拍 JPEG（无白边、非文档比例）。 */
async function createMockPlantFloor3x2Jpeg(destPath: string): Promise<void> {
  const width = 1500;
  const height = 1000;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" fill="#172554" />`,
    `<rect x="0" y="650" width="${width}" height="350" fill="#334155" />`,
    `<rect x="180" y="280" width="420" height="370" fill="#475569" />`,
    `<rect x="760" y="240" width="520" height="410" fill="#0F766E" />`,
    `<circle cx="400" cy="440" r="70" fill="#F59E0B" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer());
}

/** 构造仅含 PNG IHDR 头的最小占位图（sharp 无法解码，用于验证降级容错）。 */
function createStubPngHeader(width: number, height: number): Buffer {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 6;
  return buf;
}

describe("Agent 2 美工图片二次优化引擎（forge-media-art-director）", () => {
  it("isLikelyDocumentPageImage 准确识别 PDF 画册整页与白底文档扫描，同时放行真实工厂图与白底产品抠图", () => {
    expect(
      isLikelyDocumentPageImage({
        path: "/media/asset-01.jpg",
        source: "valvcore-catalog.pdf#p1",
        width: 1240,
        height: 1754,
      })
    ).toBe(true);

    expect(
      isLikelyDocumentPageImage({
        path: "/media/asset-02.jpg",
        source: "company-brochure.pdf#p3",
        width: 1754,
        height: 1240,
      })
    ).toBe(true);

    expect(
      isLikelyDocumentPageImage({
        path: "/media/uploaded-sheet.png",
        source: "uploaded-sheet.png",
        width: 1200,
        height: 1650,
        whiteBorderRatio: 0.89,
        textDensityScore: 0.42,
      })
    ).toBe(true);

    // 真实工厂横幅实拍（即使出自 PDF）不得误判为文档整页
    expect(
      isLikelyDocumentPageImage({
        path: "/media/factory-smt-line.jpg",
        source: "company-brochure.pdf#p4",
        width: 1600,
        height: 900,
        whiteBorderRatio: 0.04,
        textDensityScore: 0.02,
      })
    ).toBe(false);

    // 纯白底单品抠图（高白边但正文密度极低）不得误判为文档整页
    expect(
      isLikelyDocumentPageImage({
        path: "/media/valve-cutout.png",
        source: "valve-cutout.png",
        width: 800,
        height: 800,
        whiteBorderRatio: 0.94,
        textDensityScore: 0.03,
      })
    ).toBe(false);

    // 竖长探杆工业单品照不得误判为文档整页
    expect(
      isLikelyDocumentPageImage({
        path: "/media/probe-tall.jpg",
        source: "catalog.pdf#p6",
        width: 509,
        height: 1600,
        whiteBorderRatio: 0.88,
        textDensityScore: 0.04,
      })
    ).toBe(false);
  });

  it("classifyForgeDisplayFit 严守产品图防裁切契约与首屏/工厂场景图 cover 规则", () => {
    expect(
      classifyForgeDisplayFit({
        slot: "product",
        path: "/media/probe-tall.jpg",
        width: 509,
        height: 1600,
        mediaRole: "scene",
        isCutoutLike: false,
      })
    ).toBe("contain");

    expect(
      classifyForgeDisplayFit({
        slot: "product",
        path: "/media/valve-cutout.png",
        width: 800,
        height: 800,
        mediaRole: "scene",
        isCutoutLike: false,
      })
    ).toBe("contain");

    expect(
      classifyForgeDisplayFit({
        slot: "product",
        path: "/media/transmitter.jpg",
        width: 1000,
        height: 800,
      })
    ).toBe("contain");

    expect(
      classifyForgeDisplayFit({
        slot: "product",
        path: "/media/product-in-workshop.jpg",
        width: 1400,
        height: 900,
        mediaRole: "scene",
        isCutoutLike: false,
      })
    ).toBe("cover");

    expect(
      classifyForgeDisplayFit({
        slot: "hero",
        path: "/media/factory-smt-line.jpg",
        width: 1600,
        height: 900,
      })
    ).toBe("cover");

    expect(
      classifyForgeDisplayFit({
        slot: "factory",
        path: "/media/workshop.jpg",
        width: 1600,
        height: 1000,
      })
    ).toBe("cover");
  });

  it("optimizeForgeMediaAssets 自动降级 PDF 画册首屏并提拔真实工厂照，正确分类产品 contain 并生成 WebP/AVIF 且不改写原图", async () => {
    const rawMediaDir = join(workDir, "raw-media");
    const outPublicMediaDir = join(workDir, "public", "media");
    mkdirSync(rawMediaDir, { recursive: true });

    const brochureFile = join(rawMediaDir, "brochure-p1.jpg");
    const factoryFile = join(rawMediaDir, "factory-smt-line.jpg");
    const probeFile = join(rawMediaDir, "probe-tall.jpg");
    const cutoutFile = join(rawMediaDir, "valve-cutout.png");
    const sceneProductFile = join(rawMediaDir, "lifestyle-install.jpg");

    await Promise.all([
      createMockBrochurePageJpeg(brochureFile),
      createMockFactorySceneJpeg(factoryFile),
      createMockTallProbeJpeg(probeFile),
      createMockSquareCutoutPng(cutoutFile),
      createMockSceneProductJpeg(sceneProductFile),
    ]);

    const originalHashes = new Map<string, string>([
      [brochureFile, sha256File(brochureFile)],
      [factoryFile, sha256File(factoryFile)],
      [probeFile, sha256File(probeFile)],
      [cutoutFile, sha256File(cutoutFile)],
      [sceneProductFile, sha256File(sceneProductFile)],
    ]);

    const baseProduct = fixtureDossier.products[0];
    const dossier: EnterpriseDossier = {
      ...structuredClone(fixtureDossier),
      heroMedia: {
        path: "/media/brochure-p1.jpg",
        alt: { en: "Catalog cover", zh: "画册封面" },
        width: 1240,
        height: 1754,
        isHero: true,
        provenance: "original",
        verifiedSource: "industrial-catalog.pdf#p1",
      },
      factoryMedia: [
        {
          path: "/media/factory-smt-line.jpg",
          alt: { en: "Automated SMT Production Line", zh: "自动化 SMT 产线" },
          width: 1200,
          height: 800,
          isHero: false,
          provenance: "original",
          verifiedSource: "factory-audit.pdf#p2",
        },
      ],
      products: [
        {
          ...structuredClone(baseProduct),
          slug: "radar-level-probe",
          sku: "RLP-509",
          mediaAssets: [
            {
              path: "/media/probe-tall.jpg",
              alt: { en: "Radar Level Probe", zh: "雷达液位探杆" },
              width: 509,
              height: 1600,
              isHero: true,
              provenance: "original",
              verifiedSource: "industrial-catalog.pdf#p3",
            },
          ],
        },
        {
          ...structuredClone(baseProduct),
          slug: "ball-valve-cutout",
          sku: "BV-800",
          mediaAssets: [
            {
              path: "/media/valve-cutout.png",
              alt: { en: "Forged Ball Valve", zh: "锻钢球阀" },
              width: 800,
              height: 800,
              isHero: true,
              provenance: "original",
              verifiedSource: "valve-cutout.png",
            },
          ],
        },
        {
          ...structuredClone(baseProduct),
          slug: "inline-control-station",
          sku: "ICS-1400",
          mediaAssets: [
            {
              path: "/media/lifestyle-install.jpg",
              alt: { en: "Inline Control Station Scene", zh: "产线实景安装" },
              width: 1400,
              height: 900,
              isHero: true,
              mediaRole: "scene",
              provenance: "original",
              verifiedSource: "lifestyle-install.jpg",
            },
          ],
        },
      ],
    };

    const result = await optimizeForgeMediaAssets({
      dossier,
      rawMediaDir,
      outPublicMediaDir,
      generateDerived: true,
    });

    // 1. Hero 文档页降级 & 工厂实景图提拔验证
    expect(result.heroDemotedFromDocument).toBe(true);
    expect(result.previousHeroPath).toBe("/media/brochure-p1.jpg");
    expect(result.selectedHeroPath).toBe("/media/factory-smt-line.jpg");
    expect(dossier.heroMedia?.path).toBe("/media/factory-smt-line.jpg");
    expect(dossier.heroMedia?.width).toBe(1600);
    expect(dossier.heroMedia?.height).toBe(900);
    expect(dossier.heroMedia?.mediaRole).toBe("hero");
    expect(dossier.heroMedia?.focalPoint).toBe("50% 45%");
    expect(dossier.heroMedia?.provenance).toBe("original");
    expect(dossier.heroMedia?.verifiedSource).toBe("factory-audit.pdf#p2");

    // 2. 产品图 displayFit 契约验证
    const probeDir = result.directives.find((d) => d.sku === "RLP-509");
    const cutoutDir = result.directives.find((d) => d.sku === "BV-800");
    const sceneDir = result.directives.find((d) => d.sku === "ICS-1400");
    expect(probeDir).toMatchObject({
      slot: "product",
      displayFit: "contain",
      isDocumentLike: false,
      width: 509,
      height: 1600,
    });
    expect(cutoutDir).toMatchObject({
      slot: "product",
      displayFit: "contain",
      isDocumentLike: false,
      width: 800,
      height: 800,
    });
    expect(sceneDir).toMatchObject({
      slot: "product",
      displayFit: "cover",
      isDocumentLike: false,
      width: 1400,
      height: 900,
    });
    expect(result.containProductCount).toBe(2);

    // 3. WebP / AVIF 派生文件真实落盘且可读，原图 SHA-256 零变动
    expect(result.derivedWebpCount).toBeGreaterThanOrEqual(4);
    expect(result.derivedAvifCount).toBeGreaterThanOrEqual(4);
    expect(probeDir?.derivedWebpPath).toMatch(/^\/media\/derived\/.+\.webp$/);
    expect(probeDir?.derivedAvifPath).toMatch(/^\/media\/derived\/.+\.avif$/);
    expect(cutoutDir?.derivedWebpPath).toMatch(/^\/media\/derived\/.+\.webp$/);

    const probeWebpDisk = join(outPublicMediaDir, probeDir!.derivedWebpPath!.replace(/^\/media\//, ""));
    const probeAvifDisk = join(outPublicMediaDir, probeDir!.derivedAvifPath!.replace(/^\/media\//, ""));
    expect(existsSync(probeWebpDisk)).toBe(true);
    expect(existsSync(probeAvifDisk)).toBe(true);
    const webpMeta = await sharp(readFileSync(probeWebpDisk)).metadata();
    const avifMeta = await sharp(readFileSync(probeAvifDisk)).metadata();
    expect(webpMeta.format).toBe("webp");
    expect(avifMeta.format).toBe("heif");

    for (const [filePath, beforeHash] of originalHashes.entries()) {
      expect(sha256File(filePath)).toBe(beforeHash);
    }

    // 4. summaryLines 输出清晰装帧契约供 Coding Agent 消费，并持久化到 dossier 资产
    expect(dossier.heroMedia?.displayFit).toBe("cover");
    expect(dossier.heroMedia?.derivedWebpPath).toMatch(/^\/media\/derived\/.+\.webp$/);
    expect(dossier.heroMedia?.derivedAvifPath).toMatch(/^\/media\/derived\/.+\.avif$/);
    expect(dossier.factoryMedia?.[0]?.displayFit).toBe("cover");
    expect(dossier.factoryMedia?.[0]?.derivedWebpPath).toMatch(/^\/media\/derived\/.+\.webp$/);
    expect(dossier.factoryMedia?.[0]?.derivedAvifPath).toMatch(/^\/media\/derived\/.+\.avif$/);
    expect(dossier.products[0].mediaAssets[0].displayFit).toBe("contain");
    expect(dossier.products[0].mediaAssets[0].derivedWebpPath).toBe(probeDir?.derivedWebpPath);
    expect(dossier.products[0].mediaAssets[0].derivedAvifPath).toBe(probeDir?.derivedAvifPath);
    expect(dossier.products[1].mediaAssets[0].displayFit).toBe("contain");
    expect(dossier.products[2].mediaAssets[0].displayFit).toBe("cover");
    expect(EnterpriseDossierSchema.safeParse(dossier).success).toBe(true);

    const summary = result.summaryLines.join("\n");
    expect(summary).toContain("/media/factory-smt-line.jpg");
    expect(summary).toContain("RLP-509");
    expect(summary).toContain("BV-800");
    expect(summary).toContain("displayFit: contain");
    expect(summary).toContain("displayFit: cover");
    expect(summary).toContain("getMediaRenderProps");
    expect(summary).toContain("AVIF");
    expect(summary).toContain("WebP");
    expect(summary.length).toBeLessThanOrEqual(1500);
  });

  it("optimizeForgeMediaAssets 持久化全槽位 displayFit/WebP/AVIF（含案例与故事）并在 25 款同质 SKU 下保持摘要 <= 1,500 字符", async () => {
    const rawMediaDir = join(workDir, "raw-bulk");
    const outPublicMediaDir = join(workDir, "public-bulk", "media");
    mkdirSync(rawMediaDir, { recursive: true });

    await Promise.all([
      createMockFactorySceneJpeg(join(rawMediaDir, "factory-smt-line.jpg")),
      createMockTallProbeJpeg(join(rawMediaDir, "probe-tall.jpg")),
      createMockSceneProductJpeg(join(rawMediaDir, "case-install.jpg")),
      createMockPlantFloor3x2Jpeg(join(rawMediaDir, "story-workshop.jpg")),
    ]);

    const baseProduct = fixtureDossier.products[0];
    const bulkProducts = Array.from({ length: 25 }, (_, i) => ({
      ...structuredClone(baseProduct),
      slug: `sensor-pt-${601 + i}`,
      sku: `PT-${601 + i}`,
      mediaAssets: [
        {
          path: "/media/probe-tall.jpg",
          alt: { en: `Transmitter PT-${601 + i}`, zh: `变送器 PT-${601 + i}` },
          width: 509,
          height: 1600,
          isHero: true,
          provenance: "original" as const,
          verifiedSource: "catalog.pdf#p3",
        },
      ],
    }));

    const dossier: EnterpriseDossier = {
      ...structuredClone(fixtureDossier),
      heroMedia: {
        path: "/media/factory-smt-line.jpg",
        alt: { en: "Factory Line", zh: "产线实景" },
        width: 1600,
        height: 900,
        isHero: true,
        provenance: "original",
        verifiedSource: "factory-smt-line.jpg",
      },
      factoryMedia: [
        {
          path: "/media/factory-smt-line.jpg",
          alt: { en: "Factory Line", zh: "产线实景" },
          width: 1600,
          height: 900,
          isHero: false,
          provenance: "original",
          verifiedSource: "factory-smt-line.jpg",
        },
      ],
      caseStudies: [
        {
          id: "case-chemical-plant",
          title: { en: "Chemical Plant Retrofit", zh: "化工厂改造案例" },
          industry: { en: "Chemical", zh: "化工" },
          summary: { en: "Deployed 120 transmitters.", zh: "部署 120 台变送器。" },
          outcome: { en: "Zero unplanned downtime.", zh: "零非计划停机。" },
          image: {
            path: "/media/case-install.jpg",
            alt: { en: "Case Photo", zh: "案例实拍" },
            width: 1400,
            height: 900,
            isHero: false,
            provenance: "original",
            verifiedSource: "case-install.jpg",
          },
          verifiedSource: "case-book.pdf#p1",
        },
      ],
      stories: [
        {
          id: "story-calibration-lab",
          title: { en: "Calibration Workshop", zh: "标定实验室" },
          body: { en: "Every unit passes 3-point calibration.", zh: "每台均通过三点标定。" },
          image: {
            path: "/media/story-workshop.jpg",
            alt: { en: "Calibration Lab", zh: "标定车间" },
            width: 1500,
            height: 1000,
            isHero: false,
            provenance: "original",
            verifiedSource: "story-workshop.jpg",
          },
          verifiedSource: "company-profile.pdf#p4",
        },
      ],
      products: bulkProducts,
    };

    const result = await optimizeForgeMediaAssets({
      dossier,
      rawMediaDir,
      outPublicMediaDir,
      generateDerived: true,
    });

    expect(dossier.caseStudies?.[0]?.image?.displayFit).toBe("cover");
    expect(dossier.caseStudies?.[0]?.image?.derivedWebpPath).toMatch(/^\/media\/derived\/.+\.webp$/);
    expect(dossier.caseStudies?.[0]?.image?.derivedAvifPath).toMatch(/^\/media\/derived\/.+\.avif$/);
    expect(dossier.stories?.[0]?.image?.displayFit).toBe("cover");
    expect(dossier.stories?.[0]?.image?.derivedWebpPath).toMatch(/^\/media\/derived\/.+\.webp$/);
    expect(dossier.stories?.[0]?.image?.derivedAvifPath).toMatch(/^\/media\/derived\/.+\.avif$/);
    expect(dossier.products.every((p) => p.mediaAssets[0].displayFit === "contain")).toBe(true);
    expect(dossier.products.every((p) => Boolean(p.mediaAssets[0].derivedWebpPath && p.mediaAssets[0].derivedAvifPath))).toBe(true);

    const summary = result.summaryLines.join("\n");
    expect(summary.length).toBeLessThanOrEqual(1500);
    expect(summary).toContain("getMediaRenderProps");
    expect(summary).toContain("WebP");
    expect(summary).toContain("AVIF");
    expect(summary).toContain("等共 25 款");
  });

  it("深色封面 PDF、16:9 PDF 演示页与双页跨页均被拦截，且 findBestHeroReplacement 扫描 rawMediaDir 时绝不丢失 PDF 溯源", async () => {
    // 1. 深色满幅封面（whiteBorder < 0.35）仍按 PDF 画册/演示稿/跨页拦截
    expect(
      isLikelyDocumentPageImage({
        path: "/media/asset-01-dark.jpg",
        source: "huanyu-brochure-12p.pdf#p1",
        width: 1240,
        height: 1754,
        whiteBorderRatio: 0.02,
        textDensityScore: 0.04,
      })
    ).toBe(true);

    expect(
      isLikelyDocumentPageImage({
        path: "/media/asset-02-dark-land.jpg",
        source: "huanyu-catalog-updated.pdf#p2",
        width: 1754,
        height: 1240,
        whiteBorderRatio: 0.03,
        textDensityScore: 0.05,
      })
    ).toBe(true);

    expect(
      isLikelyDocumentPageImage({
        path: "/media/asset-03-slide.jpg",
        source: "company-presentation.pdf#p1",
        width: 1920,
        height: 1080,
        whiteBorderRatio: 0.02,
        textDensityScore: 0.06,
      })
    ).toBe(true);

    expect(
      isLikelyDocumentPageImage({
        path: "/media/asset-04-spread.jpg",
        source: "product-brochure.pdf#p3",
        width: 2480,
        height: 877,
        whiteBorderRatio: 0.05,
        textDensityScore: 0.05,
      })
    ).toBe(true);

    // 2. findBestHeroReplacement 扫描 rawMediaDir 时绝不可丢失 PDF 溯源并把画册页回流提拔为 Hero
    const rawMediaDir = join(workDir, "raw-pdf-provenance");
    mkdirSync(rawMediaDir, { recursive: true });

    const darkHeroCover = join(rawMediaDir, "asset-01-1111aaaa.jpg");
    const darkSlideScan = join(rawMediaDir, "asset-02-2222bbbb.jpg");
    const duplicateSlideCopy = join(rawMediaDir, "renamed-slide-copy.jpg");
    const unreferencedA4Spread = join(rawMediaDir, "asset-03-3333cccc.jpg");
    const realPlantScene = join(rawMediaDir, "plant-floor-3x2.jpg");

    await Promise.all([
      createMockDarkCoverPdfJpeg(darkHeroCover, 1240, 1754, "#38BDF8"),
      createMockDarkCoverPdfJpeg(darkSlideScan, 1920, 1080, "#F59E0B"),
      createMockDarkCoverPdfJpeg(unreferencedA4Spread, 1754, 1240, "#10B981"),
      createMockPlantFloor3x2Jpeg(realPlantScene),
    ]);
    writeFileSync(duplicateSlideCopy, readFileSync(darkSlideScan));

    const dossier: EnterpriseDossier = {
      ...structuredClone(fixtureDossier),
      heroMedia: {
        path: "/media/asset-01-1111aaaa.jpg",
        alt: { en: "Dark Brochure Cover", zh: "深色画册封面" },
        width: 1240,
        height: 1754,
        isHero: true,
        provenance: "original",
        verifiedSource: "huanyu-brochure-12p.pdf#p1",
      },
      factoryMedia: [
        {
          path: "/media/asset-02-2222bbbb.jpg",
          alt: { en: "Brochure 16:9 Slide", zh: "画册演示页" },
          width: 1920,
          height: 1080,
          isHero: false,
          provenance: "original",
          verifiedSource: "huanyu-brochure-12p.pdf#p2",
        },
      ],
      products: [],
    };

    const promotedRes = await optimizeForgeMediaAssets({
      dossier,
      rawMediaDir,
      generateDerived: false,
    });
    expect(promotedRes.heroDemotedFromDocument).toBe(true);
    expect(promotedRes.previousHeroPath).toBe("/media/asset-01-1111aaaa.jpg");
    expect(promotedRes.selectedHeroPath).toBe("/media/plant-floor-3x2.jpg");
    expect(dossier.heroMedia?.path).toBe("/media/plant-floor-3x2.jpg");

    // 移除唯一真实工厂图后，仅剩 PDF 画册页/同名副本/未登记 A4 拆图，严禁将任何 PDF 扫描页提拔为 Hero
    rmSync(realPlantScene, { force: true });
    const pdfOnlyDossier: EnterpriseDossier = {
      ...structuredClone(fixtureDossier),
      heroMedia: {
        path: "/media/asset-01-1111aaaa.jpg",
        alt: { en: "Dark Brochure Cover", zh: "深色画册封面" },
        width: 1240,
        height: 1754,
        isHero: true,
        provenance: "original",
        verifiedSource: "huanyu-brochure-12p.pdf#p1",
      },
      factoryMedia: [
        {
          path: "/media/asset-02-2222bbbb.jpg",
          alt: { en: "Brochure 16:9 Slide", zh: "画册演示页" },
          width: 1920,
          height: 1080,
          isHero: false,
          provenance: "original",
          verifiedSource: "huanyu-brochure-12p.pdf#p2",
        },
      ],
      products: [],
    };
    const noPromoRes = await optimizeForgeMediaAssets({
      dossier: pdfOnlyDossier,
      rawMediaDir,
      generateDerived: false,
    });
    expect(noPromoRes.heroDemotedFromDocument).toBe(false);
    expect(pdfOnlyDossier.heroMedia?.path).toBe("/media/asset-01-1111aaaa.jpg");
  });

  it("enrichDossierWithMaterialMedia 与 materializeForgeScaffold 同步资料下载文件、暴露渲染与文案辅助器并白名单化 /media/derived/*", async () => {
    const workspaceRoot = join(workDir, "ws-root");
    const sharedDepsRoot = join(workDir, "shared-deps-root");
    const tenantRoot = join(workspaceRoot, "workspaces", "demo-industrial");
    const rawMaterialsDir = join(tenantRoot, "dossier", "raw", "materials");
    const rawMediaDir = join(tenantRoot, "dossier", "raw", "media");
    const siteDir = join(tenantRoot, "site");
    const outPublicMediaDir = join(siteDir, "public", "media");

    mkdirSync(rawMaterialsDir, { recursive: true });
    mkdirSync(rawMediaDir, { recursive: true });

    // 预热共享依赖池以验证 sharedDepsRoot 挂载路径优先生效
    const fakePoolNodeModules = join(sharedDepsRoot, ".cache", "forge-base-deps", "node_modules");
    mkdirSync(join(fakePoolNodeModules, "next"), { recursive: true });
    mkdirSync(join(fakePoolNodeModules, "react"), { recursive: true });
    mkdirSync(join(fakePoolNodeModules, "react-dom"), { recursive: true });

    const pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n", "ascii");
    const stepBytes = Buffer.from("ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n", "ascii");
    const siblingOnlyPdfBytes = Buffer.from("%PDF-1.4\n% sibling fallback catalog\n%%EOF\n", "ascii");
    writeFileSync(join(rawMaterialsDir, "huanyu-brochure-12p.pdf"), pdfBytes);
    writeFileSync(join(rawMaterialsDir, "valve-3d.step"), stepBytes);
    writeFileSync(join(rawMaterialsDir, "sibling-only-datasheet.pdf"), siblingOnlyPdfBytes);
    writeFileSync(join(rawMaterialsDir, ".secret.pdf"), pdfBytes);
    writeFileSync(join(tenantRoot, "dossier", "raw", "outside.pdf"), pdfBytes);

    const baseProduct = fixtureDossier.products[0];
    const dossier: EnterpriseDossier = {
      ...structuredClone(fixtureDossier),
      valueProposition: {
        headline: { en: "Precision Industrial Sensors", zh: "精密工业传感仪表" },
        subheadline: { en: "Direct OEM factory with 100% calibration.", zh: "源头工厂全检标定直供。" },
      },
      sectionCopy: {
        products: {
          eyebrow: { en: "CATALOG", zh: "核心产品" },
          heading: { en: "Field-Proven Instrumentation", zh: "工业现场验证仪表" },
          subtitle: { en: "Built for harsh process media.", zh: "面向严苛过程工况。" },
        },
      },
      rfqCopy: {
        heading: { en: "Request Engineering Quote", zh: "获取工程选型报价" },
        subtitle: { en: "Attach drawings or datasheets.", zh: "可附图纸或规格书。" },
        submitLabel: { en: "Send Technical RFQ", zh: "发送技术询盘" },
      },
      resources: [
        {
          id: "brochure-12p",
          title: { en: "Product Brochure", zh: "产品型录" },
          category: "catalog",
          format: "PDF",
          href: "/media/huanyu-brochure-12p.pdf",
          verifiedSource: "huanyu-brochure-12p.pdf",
        },
        {
          id: "cad-step",
          title: { en: "3D STEP Drawing", zh: "3D STEP 图纸" },
          category: "cad",
          format: "STEP",
          href: "/media/valve-3d.step?download=1",
          verifiedSource: "valve-3d.step",
        },
        {
          id: "traversal-attempt",
          title: { en: "Blocked Traversal", zh: "穿越拦截" },
          category: "datasheet",
          format: "PDF",
          href: "/media/../outside.pdf",
          verifiedSource: "outside.pdf",
        },
        {
          id: "hidden-attempt",
          title: { en: "Blocked Hidden", zh: "隐藏文件拦截" },
          category: "datasheet",
          format: "PDF",
          href: "/media/.secret.pdf",
          verifiedSource: ".secret.pdf",
        },
      ],
      heroMedia: {
        path: "/media/factory-smt-line.jpg",
        alt: { en: "SMT Workshop", zh: "SMT 车间" },
        width: 1600,
        height: 900,
        isHero: true,
        provenance: "original",
        verifiedSource: "factory-smt-line.jpg",
      },
      factoryMedia: [],
      products: [
        {
          ...structuredClone(baseProduct),
          slug: "radar-level-probe",
          sku: "RLP-509",
          mediaAssets: [
            {
              path: "/media/probe-tall.jpg",
              alt: { en: "Radar Probe", zh: "雷达探杆" },
              width: 509,
              height: 1600,
              isHero: true,
              provenance: "original",
              verifiedSource: "probe-tall.jpg",
            },
          ],
        },
      ],
    };

    // 1. 即使源目录无任何光栅图，enrichDossierWithMaterialMedia 仍需把合法 PDF/STEP 同步至 rawMediaDir 并拦截路径穿越
    enrichDossierWithMaterialMedia({
      dossier,
      sourceDirs: [rawMaterialsDir],
      rawMediaDir,
    });
    expect(readFileSync(join(rawMediaDir, "huanyu-brochure-12p.pdf")).equals(pdfBytes)).toBe(true);
    expect(readFileSync(join(rawMediaDir, "valve-3d.step")).equals(stepBytes)).toBe(true);
    expect(existsSync(join(rawMediaDir, "outside.pdf"))).toBe(false);
    expect(existsSync(join(rawMediaDir, ".secret.pdf"))).toBe(false);

    // 再新增仅存在于同级 raw/materials 的 PDF 资源，验证 materializeForgeScaffold 的兜底同步
    dossier.resources!.push({
      id: "sibling-pdf",
      title: { en: "Sibling Datasheet", zh: "同级资料表" },
      category: "datasheet",
      format: "PDF",
      href: "/media/sibling-only-datasheet.pdf",
      verifiedSource: "sibling-only-datasheet.pdf",
    });

    await Promise.all([
      createMockFactorySceneJpeg(join(rawMediaDir, "factory-smt-line.jpg")),
      createMockTallProbeJpeg(join(rawMediaDir, "probe-tall.jpg")),
    ]);

    const mediaOpt = await optimizeForgeMediaAssets({
      dossier,
      rawMediaDir,
      outPublicMediaDir,
      generateDerived: true,
    });
    expect(mediaOpt.derivedWebpCount).toBeGreaterThanOrEqual(2);
    expect(mediaOpt.derivedAvifCount).toBeGreaterThanOrEqual(2);

    const scaffold = materializeForgeScaffold({
      siteDir,
      dossier,
      rawMediaDir,
      workspaceRoot,
      sharedDepsRoot,
    });
    expect(verifyForgeLocks(siteDir).ok).toBe(true);
    expect(scaffold.dependencyPoolMount?.mounted).toBe(true);
    expect(scaffold.dependencyPoolMount?.poolDir).toBe(join(sharedDepsRoot, ".cache", "forge-base-deps"));

    // 2. 验证 public/media/ 已完整落盘所有合法下载资料（含 raw/materials 兜底复制）
    expect(readFileSync(join(outPublicMediaDir, "huanyu-brochure-12p.pdf")).equals(pdfBytes)).toBe(true);
    expect(readFileSync(join(outPublicMediaDir, "valve-3d.step")).equals(stepBytes)).toBe(true);
    expect(readFileSync(join(outPublicMediaDir, "sibling-only-datasheet.pdf")).equals(siblingOnlyPdfBytes)).toBe(true);
    expect(existsSync(join(outPublicMediaDir, "outside.pdf"))).toBe(false);
    expect(existsSync(join(outPublicMediaDir, ".secret.pdf"))).toBe(false);

    // 3. 验证 forge-locks.json 白名单已纳入 /media/derived/* 并通过 scanForgeSecurityAndFacts 扫描
    const locks = JSON.parse(readFileSync(join(siteDir, FORGE_LOCKS_FILE), "utf8")) as ForgeLocksManifest;
    const probeWebp = dossier.products[0].mediaAssets[0].derivedWebpPath!;
    const probeAvif = dossier.products[0].mediaAssets[0].derivedAvifPath!;
    expect(locks.verifiedMediaWhitelist).toContain(probeWebp);
    expect(locks.verifiedMediaWhitelist).toContain(probeAvif);
    expect(locks.verifiedMediaWhitelist).toContain("/media/factory-smt-line.jpg");

    const outDir = join(siteDir, "out");
    mkdirSync(join(outDir, "en"), { recursive: true });
    writeFileSync(
      join(outDir, "en", "index.html"),
      [
        "<!doctype html><html><head><title>Demo</title></head><body>",
        "<h1>Precision Industrial Sensors</h1>",
        `<picture><source type="image/avif" srcSet="${probeAvif}" /><source type="image/webp" srcSet="${dossier.domain.replace(/\/$/, "")}${probeWebp}" /><img src="/media/probe-tall.jpg" alt="Radar Probe" /></picture>`,
        "</body></html>",
      ].join(""),
      "utf8"
    );
    const gate = scanForgeSecurityAndFacts(siteDir, outDir, dossier);
    expect(gate.ok).toBe(true);
    expect(gate.blockers).toEqual([]);

    // 4. 动态加载生成的 src/lib/dossier.ts，实测 getMediaRenderProps 与 AGT-02 多语文案读取器
    const generatedHelperPath = join(siteDir, "src", "lib", "dossier.ts");
    const generatedHelperCode = readFileSync(generatedHelperPath, "utf8");
    expect(generatedHelperCode).toContain("displayFit?: MediaDisplayFit");
    expect(generatedHelperCode).toContain("derivedWebpPath?: string");
    expect(generatedHelperCode).toContain("derivedAvifPath?: string");
    expect(generatedHelperCode).toContain("export function getMediaRenderProps");
    expect(generatedHelperCode).toContain("export function getValueProposition");
    expect(generatedHelperCode).toContain("export function getSectionCopy");
    expect(generatedHelperCode).toContain("export function getRfqCopy");

    const helperMod = (await import(pathToFileURL(generatedHelperPath).href)) as {
      dossier: EnterpriseDossier;
      getMediaRenderProps: (
        asset?: EnterpriseDossier["heroMedia"] | null,
        fallbackSlot?: "hero" | "factory" | "product" | "case" | "story",
        locale?: string
      ) => {
        src: string;
        webpSrc?: string;
        avifSrc?: string;
        objectFit: "contain" | "cover";
        objectPosition: string;
        width: number;
        height: number;
        alt: string;
      };
      getValueProposition: (locale: string) => { headline: string; subheadline: string };
      getSectionCopy: (
        blockKey: string,
        locale: string
      ) => { eyebrow: string; heading: string; subtitle: string };
      getRfqCopy: (locale: string) => { heading: string; subtitle: string; submitLabel: string };
    };

    const heroRender = helperMod.getMediaRenderProps(helperMod.dossier.heroMedia, "hero", "en");
    expect(heroRender).toMatchObject({
      src: "/media/factory-smt-line.jpg",
      objectFit: "cover",
      objectPosition: "50% 45%",
      width: 1600,
      height: 900,
      alt: "SMT Workshop",
    });
    expect(heroRender.webpSrc).toMatch(/^\/media\/derived\/.+\.webp$/);
    expect(heroRender.avifSrc).toMatch(/^\/media\/derived\/.+\.avif$/);

    const productRender = helperMod.getMediaRenderProps(
      helperMod.dossier.products[0].mediaAssets[0],
      "product",
      "zh"
    );
    expect(productRender).toMatchObject({
      src: "/media/probe-tall.jpg",
      webpSrc: probeWebp,
      avifSrc: probeAvif,
      objectFit: "contain",
      objectPosition: "50% 50%",
      width: 509,
      height: 1600,
      alt: "雷达探杆",
    });

    expect(helperMod.getValueProposition("en")).toEqual({
      headline: "Precision Industrial Sensors",
      subheadline: "Direct OEM factory with 100% calibration.",
    });
    expect(helperMod.getValueProposition("zh")).toEqual({
      headline: "精密工业传感仪表",
      subheadline: "源头工厂全检标定直供。",
    });
    expect(helperMod.getSectionCopy("products", "en")).toEqual({
      eyebrow: "CATALOG",
      heading: "Field-Proven Instrumentation",
      subtitle: "Built for harsh process media.",
    });
    expect(helperMod.getSectionCopy("missing-block", "en")).toEqual({
      eyebrow: "",
      heading: "",
      subtitle: "",
    });
    expect(helperMod.getRfqCopy("zh")).toEqual({
      heading: "获取工程选型报价",
      subtitle: "可附图纸或规格书。",
      submitLabel: "发送技术询盘",
    });
  });

  it("Hero 降级守卫绝不抢占唯一产品主图，并能安全容错最小占位图缓冲", async () => {
    const rawMediaDir = join(workDir, "raw-protected");
    mkdirSync(rawMediaDir, { recursive: true });

    const brochureFile = join(rawMediaDir, "brochure-p1.jpg");
    const uniqueProductFile = join(rawMediaDir, "product-only-scene.jpg");
    const stubPngFile = join(rawMediaDir, "stub-header-only.png");

    await createMockBrochurePageJpeg(brochureFile);
    await createMockSceneProductJpeg(uniqueProductFile);
    writeFileSync(stubPngFile, createStubPngHeader(640, 640));

    const baseProduct = fixtureDossier.products[0];
    const dossier: EnterpriseDossier = {
      ...structuredClone(fixtureDossier),
      heroMedia: {
        path: "/media/brochure-p1.jpg",
        alt: { en: "Brochure", zh: "画册" },
        width: 1240,
        height: 1754,
        isHero: true,
        provenance: "original",
        verifiedSource: "catalog.pdf#p1",
      },
      factoryMedia: [],
      products: [
        {
          ...structuredClone(baseProduct),
          slug: "only-product",
          sku: "ONLY-01",
          mediaAssets: [
            {
              path: "/media/product-only-scene.jpg",
              alt: { en: "Only Product", zh: "唯一产品" },
              width: 1400,
              height: 900,
              isHero: true,
              provenance: "original",
              verifiedSource: "product-only-scene.jpg",
            },
            {
              path: "/media/stub-header-only.png",
              alt: { en: "Stub Cutout", zh: "占位图" },
              width: 640,
              height: 640,
              isHero: false,
              provenance: "original",
              verifiedSource: "stub-header-only.png",
            },
          ],
        },
      ],
    };

    const result = await optimizeForgeMediaAssets({
      dossier,
      rawMediaDir,
      outPublicMediaDir: join(workDir, "out-media"),
      generateDerived: true,
    });

    // 无独立工厂/场景图替代时，严禁盗用唯一产品主图
    expect(result.heroDemotedFromDocument).toBe(false);
    expect(dossier.heroMedia?.path).toBe("/media/brochure-p1.jpg");
    const stubDirective = result.directives.find((d) => d.path === "/media/stub-header-only.png");
    expect(stubDirective).toMatchObject({
      width: 640,
      height: 640,
      displayFit: "contain",
    });
    expect(stubDirective?.derivedWebpPath).toBeUndefined();
  });
});

describe("Agent 6 独立站点评审官防裁切与移动端悬浮组件检测（forge-critic）", () => {
  it("evaluateProductImageCropping 精准拦截 object-fit: cover 裁切竖长/宽幅产品图，并放行 contain 与首屏横幅", () => {
    const croppedIssues = evaluateProductImageCropping([
      {
        label: "Radar Level Probe RLP-509",
        src: "/media/probe-tall.jpg",
        isProductImage: true,
        naturalWidth: 509,
        naturalHeight: 1600,
        clientWidth: 300,
        clientHeight: 400, // 3:4 容器，原比例 0.32 vs 0.75，偏差 2.36 >= 1.38
        objectFit: "cover",
      },
      {
        label: "Radar Probe Card 4:3",
        src: "/media/probe-tall.jpg",
        isProductImage: true,
        naturalWidth: 509,
        naturalHeight: 1600,
        clientWidth: 400,
        clientHeight: 300, // 4:3 容器，偏差 4.19 >= 1.38
        objectFit: "cover",
      },
      {
        label: "Wide Manifold Bar",
        src: "/media/manifold.jpg",
        isProductImage: true,
        naturalWidth: 1600,
        naturalHeight: 600,
        clientWidth: 320,
        clientHeight: 320, // 1:1 容器，原比例 2.67 vs 1.00，偏差 2.67 >= 1.38
        objectFit: "cover",
      },
    ]);

    expect(croppedIssues).toHaveLength(3);
    expect(croppedIssues[0]).toContain("Radar Level Probe RLP-509");
    expect(croppedIssues[0]).toContain("产品图被 object-fit: cover 裁切");
    expect(croppedIssues[0]).toContain("原比例 0.32 vs 容器 0.75");
    expect(croppedIssues[0]).toContain("object-fit: contain");
    expect(croppedIssues[1]).toContain("原比例 0.32 vs 容器 1.33");
    expect(croppedIssues[2]).toContain("原比例 2.67 vs 容器 1.00");

    // 正确使用 object-fit: contain、近比例实景产品图、以及非产品 Hero 场景横幅均全部放行
    const passedIssues = evaluateProductImageCropping([
      {
        label: "Radar Level Probe Safe",
        src: "/media/probe-tall.jpg",
        isProductImage: true,
        naturalWidth: 509,
        naturalHeight: 1600,
        clientWidth: 400,
        clientHeight: 300,
        objectFit: "contain",
      },
      {
        label: "Scene Product Close Aspect",
        src: "/media/scene.jpg",
        isProductImage: true,
        naturalWidth: 1200,
        naturalHeight: 900,
        clientWidth: 400,
        clientHeight: 320,
        objectFit: "cover",
      },
      {
        label: "Hero Factory Banner",
        src: "/media/factory-smt-line.jpg",
        isProductImage: false,
        naturalWidth: 1600,
        naturalHeight: 900,
        clientWidth: 375,
        clientHeight: 620,
        objectFit: "cover",
      },
    ]);
    expect(passedIssues).toEqual([]);
  });

  it("evaluateFloatingWidgetObstruction 拦截 375px 移动端悬浮咨询球遮挡主按钮或导致横向溢出", () => {
    const obstructed = evaluateFloatingWidgetObstruction({
      viewportWidth: 375,
      widgets: [
        {
          label: "FloatingConsultOrb",
          rect: { left: 303, top: 736, right: 359, bottom: 792, width: 56, height: 56 },
        },
        {
          label: "OverflowWidget",
          rect: { left: 330, top: 640, right: 396, bottom: 696, width: 66, height: 56 },
        },
      ],
      targets: [
        {
          label: "Send Engineering RFQ",
          role: "submit",
          rect: { left: 16, top: 744, right: 359, bottom: 792, width: 343, height: 48 },
        },
      ],
    });

    expect(obstructed).toHaveLength(2);
    expect(obstructed.join(" ")).toContain("FloatingConsultOrb");
    expect(obstructed.join(" ")).toContain("遮挡主按钮");
    expect(obstructed.join(" ")).toContain("OverflowWidget");
    expect(obstructed.join(" ")).toContain("横向溢出");

    const cleared = evaluateFloatingWidgetObstruction({
      viewportWidth: 375,
      widgets: [
        {
          label: "FloatingConsultOrb",
          rect: { left: 303, top: 736, right: 359, bottom: 792, width: 56, height: 56 },
        },
      ],
      targets: [
        {
          label: "Request Quote",
          role: "cta",
          rect: { left: 16, top: 520, right: 240, bottom: 568, width: 224, height: 48 },
        },
      ],
    });
    expect(cleared).toEqual([]);
  });

  it.runIf(process.env.SITEFORGE_TEST_BROWSER === "1")(
    "inspectForgeExport 实机 Playwright 捕获产品图 cover 裁切与 375px 悬浮球遮挡",
    async () => {
      const siteRoot = join(workDir, "export-out");
      const mediaDir = join(siteRoot, "media");
      mkdirSync(join(siteRoot, "en/products/demo-probe"), { recursive: true });
      mkdirSync(mediaDir, { recursive: true });
      await createMockTallProbeJpeg(join(mediaDir, "probe-tall.jpg"));

      const html = [
        "<!doctype html><html><head><meta charset='utf-8'><link rel='icon' href='data:,'><style>",
        "body{margin:0;background:#fff;color:#0f172a;font-family:sans-serif}",
        ".card-img{width:320px;height:240px;object-fit:cover;display:block}",
        ".submit-btn{position:relative;margin:740px 16px 16px;width:343px;height:48px;background:#0f2942;color:#fff;border:0}",
        ".orb{position:fixed;right:16px;bottom:16px;width:56px;height:56px;background:#ea580c;color:#fff;border:0}",
        "</style></head><body><main>",
        "<section data-sf-section='product-detail-hero'><h1>Radar Probe</h1>",
        "<img class='card-img' src='/media/probe-tall.jpg' alt='Tall Probe' />",
        "</section>",
        "<form><button class='submit-btn' type='submit'>Get Engineering Quote</button></form>",
        "<button class='orb' aria-label='FloatingConsultOrb' type='button'>Chat</button>",
        "</main></body></html>",
      ].join("");
      writeFileSync(join(siteRoot, "en/products/demo-probe/index.html"), html, "utf8");

      const report = await inspectForgeExport({ dir: siteRoot });
      expect(report.issues.some((i) => i.includes("产品图被 object-fit: cover 裁切"))).toBe(true);
      expect(report.issues.some((i) => i.includes("遮挡主按钮"))).toBe(true);

      // 改为 object-fit: contain 且增加底部安全留白后，防裁切与悬浮球遮挡均应清零
      const fixedHtml = html
        .replace("object-fit:cover", "object-fit:contain")
        .replace("margin:740px 16px 16px", "margin:24px 16px 120px");
      writeFileSync(join(siteRoot, "en/products/demo-probe/index.html"), fixedHtml, "utf8");
      const cleanReport = await inspectForgeExport({ dir: siteRoot });
      expect(cleanReport.issues.some((i) => i.includes("产品图被 object-fit: cover 裁切"))).toBe(false);
      expect(cleanReport.issues.some((i) => i.includes("遮挡主按钮"))).toBe(false);
    },
    60_000
  );
});
