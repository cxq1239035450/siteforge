/**
 * @file EXEC-06 媒体分级缓存流式分发、sharp 感知去重/拉普拉斯清晰度质检、透明底展台合成与异步抠图槽位单测
 */
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { EnterpriseDossierSchema } from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  SiteGeneratorEngine,
  processImageLocally,
} from "@siteforge/generator";
import { MEDIA_PROCESSOR_SHARP_CONCURRENCY } from "../packages/generator/src/media-processor";
import { defaultLocalCompositor } from "../packages/adapters/src/image-service";
import {
  BLURRY_SHARPNESS_SCORE_THRESHOLD,
  buildMediaInventory,
  buildReadOnlyMediaPlan,
  computeLaplacianSharpness,
  computePerceptualDHash,
  foldPerceptualDuplicates,
  hammingDistance64,
} from "../apps/platform/src/lib/media-inventory";
import {
  CACHE_CONTROL_IMMUTABLE_DERIVED,
  CACHE_CONTROL_ORIGINAL_MEDIA,
  CACHE_CONTROL_PREVIEW,
  serveStorefrontMedia,
} from "../apps/platform/src/lib/storefront-media";
import { GET as liveMediaGet } from "../apps/platform/src/app/sites/[tenantId]/media/[...file]/route";
import {
  CUTOUT_TOP_PRODUCTS_TASK,
  OPTIONAL_WORKER_TASK_HANDLERS,
  dispatchOptionalWorkerTask,
  handleCutoutTopProductsTask,
  resolveCutoutProviderConfig,
} from "../tools/local-worker.mjs";

const REPO_ROOT = resolve(__dirname, "..");
const generatorRequire = createRequire(resolve(REPO_ROOT, "packages/generator/package.json"));
const sharp = generatorRequire("sharp") as typeof import("sharp");

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), "sf-exec06-"));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(tempDir, { recursive: true, force: true });
});

/** 生成带丰富几何纹理的工业风测试位图，用于验证 dHash 感知哈希与拉普拉斯清晰度判别。 */
async function createTexturedIndustrialPng(
  width: number,
  height: number,
  variant: "valve-a" | "sensor-b"
): Promise<Buffer> {
  const svg =
    variant === "valve-a"
      ? [
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
          `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0F172A"/><stop offset="100%" stop-color="#1E3A5F"/></linearGradient></defs>`,
          `<rect width="${width}" height="${height}" fill="url(#bg)"/>`,
          `<rect x="${Math.round(width * 0.08)}" y="${Math.round(height * 0.14)}" width="${Math.round(width * 0.42)}" height="${Math.round(height * 0.72)}" fill="#E2E8F0"/>`,
          `<circle cx="${Math.round(width * 0.72)}" cy="${Math.round(height * 0.48)}" r="${Math.round(height * 0.28)}" fill="#DC2626" stroke="#FFFFFF" stroke-width="10"/>`,
          `<rect x="${Math.round(width * 0.14)}" y="${Math.round(height * 0.24)}" width="${Math.round(width * 0.12)}" height="${Math.round(height * 0.52)}" fill="#0F172A"/>`,
          `<rect x="${Math.round(width * 0.32)}" y="${Math.round(height * 0.30)}" width="${Math.round(width * 0.10)}" height="${Math.round(height * 0.40)}" fill="#2563EB"/>`,
          `<line x1="0" y1="${Math.round(height * 0.86)}" x2="${width}" y2="${Math.round(height * 0.86)}" stroke="#F8FAFC" stroke-width="8"/>`,
          `</svg>`,
        ].join("")
      : [
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
          `<rect width="${width}" height="${height}" fill="#F8FAFC"/>`,
          `<polygon points="${Math.round(width * 0.5)},${Math.round(height * 0.08)} ${Math.round(width * 0.92)},${Math.round(height * 0.88)} ${Math.round(width * 0.08)},${Math.round(height * 0.88)}" fill="#0D9488"/>`,
          `<rect x="${Math.round(width * 0.62)}" y="${Math.round(height * 0.12)}" width="${Math.round(width * 0.3)}" height="${Math.round(height * 0.26)}" fill="#1E293B"/>`,
          `<circle cx="${Math.round(width * 0.22)}" cy="${Math.round(height * 0.25)}" r="${Math.round(height * 0.16)}" fill="#F59E0B"/>`,
          `</svg>`,
        ].join("");
  return sharp(Buffer.from(svg, "utf8")).png().toBuffer();
}

/** 生成带全透明背景与中心不透明彩色产品矩形的 PNG（模拟 PDF /SMask 透明前景）。 */
async function createTransparentProductPng(width = 240, height = 240): Promise<{
  buffer: Buffer;
  rawRgba: Buffer;
  box: { minX: number; maxX: number; minY: number; maxY: number };
}> {
  const rawRgba = Buffer.alloc(width * height * 4, 0);
  const box = { minX: 60, maxX: 179, minY: 45, maxY: 164 };

  for (let y = box.minY; y <= box.maxY; y += 1) {
    for (let x = box.minX; x <= box.maxX; x += 1) {
      const idx = (y * width + x) * 4;
      // 带有精密纹理与金属高光的非均匀不透明像素，便于逐像素核验零改动
      rawRgba[idx] = (40 + ((x - box.minX) * 2)) % 256;
      rawRgba[idx + 1] = (90 + ((y - box.minY) * 1)) % 256;
      rawRgba[idx + 2] = 165;
      rawRgba[idx + 3] = 255;
    }
  }

  const buffer = await sharp(rawRgba, {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();

  return { buffer, rawRgba, box };
}

describe("EXEC-06 Task 1: 异步流式媒体分发、分级缓存与 ETag/304 协商", () => {
  it("内容哈希 derived/* 返回 immutable，原始媒体返回 ETag + If-None-Match 304，预览态返回 no-store，穿越/越界返回 404", async () => {
    const siteDir = join(tempDir, "site-live");
    const mediaDir = join(siteDir, "public", "media");
    const derivedDir = join(mediaDir, "derived");
    const outsideDir = join(tempDir, "outside-secret");
    mkdirSync(derivedDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });

    // 构造超过 64KB 的二进制负载验证异步分块 Web ReadableStream 完整性
    const largeJpgPayload = Buffer.alloc(140 * 1024);
    largeJpgPayload[0] = 0xff;
    largeJpgPayload[1] = 0xd8;
    for (let i = 2; i < largeJpgPayload.length; i += 1) {
      largeJpgPayload[i] = (i * 31) & 0xff;
    }
    const derivedWebp = Buffer.from("RIFF\x18\x00\x00\x00WEBPVP8Lexec06test", "binary");
    const derivedAvif = Buffer.from("\x00\x00\x00\x1cftypavifexec06", "binary");
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"></svg>', "utf8");
    const pdfBytes = Buffer.from("%PDF-1.7\n%%EOF\n", "ascii");

    writeFileSync(join(mediaDir, "valve-hero.jpg"), largeJpgPayload);
    writeFileSync(join(mediaDir, "diagram.svg"), svgBytes);
    writeFileSync(join(mediaDir, "datasheet.pdf"), pdfBytes);
    writeFileSync(join(derivedDir, "valve-hero-a1b2c3d4e5f6-desktop.webp"), derivedWebp);
    writeFileSync(join(derivedDir, "valve-hero-a1b2c3d4e5f6-desktop.avif"), derivedAvif);
    writeFileSync(join(outsideDir, "secret.jpg"), largeJpgPayload);

    // 1. 内容哈希 derived/*（WebP 与 AVIF）返回 public, max-age=31536000, immutable
    const derivedRes = await serveStorefrontMedia(
      siteDir,
      ["derived", "valve-hero-a1b2c3d4e5f6-desktop.webp"],
      false
    );
    expect(derivedRes.status).toBe(200);
    expect(derivedRes.headers.get("Content-Type")).toBe("image/webp");
    expect(derivedRes.headers.get("Cache-Control")).toBe(CACHE_CONTROL_IMMUTABLE_DERIVED);
    expect(derivedRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(derivedRes.headers.get("ETag")).toBeTruthy();
    expect(Buffer.from(await derivedRes.arrayBuffer())).toEqual(derivedWebp);

    const avifRes = await serveStorefrontMedia(
      siteDir,
      ["derived", "valve-hero-a1b2c3d4e5f6-desktop.avif"],
      false
    );
    expect(avifRes.status).toBe(200);
    expect(avifRes.headers.get("Content-Type")).toBe("image/avif");
    expect(avifRes.headers.get("Cache-Control")).toBe(CACHE_CONTROL_IMMUTABLE_DERIVED);

    // 2. 原始媒体返回 ETag + public, max-age=300, stale-while-revalidate=86400 + 完整流式字节
    const origRes = await serveStorefrontMedia(siteDir, ["valve-hero.jpg"], false);
    expect(origRes.status).toBe(200);
    expect(origRes.headers.get("Content-Type")).toBe("image/jpeg");
    expect(origRes.headers.get("Cache-Control")).toBe(CACHE_CONTROL_ORIGINAL_MEDIA);
    expect(origRes.headers.get("Content-Length")).toBe(String(largeJpgPayload.length));
    const etag = origRes.headers.get("ETag");
    expect(etag).toMatch(/^W\/"[a-f0-9]+-[a-f0-9]+"$/);
    const streamedBytes = Buffer.from(await origRes.arrayBuffer());
    expect(streamedBytes.equals(largeJpgPayload)).toBe(true);

    // 3. 携带匹配 If-None-Match 返回 304 Not Modified（含弱匹配与多值列表）
    const notModRes = await serveStorefrontMedia(siteDir, ["valve-hero.jpg"], {
      preview: false,
      ifNoneMatch: etag,
    });
    expect(notModRes.status).toBe(304);
    expect(notModRes.headers.get("ETag")).toBe(etag);
    expect(notModRes.headers.get("Cache-Control")).toBe(CACHE_CONTROL_ORIGINAL_MEDIA);
    expect((await notModRes.arrayBuffer()).byteLength).toBe(0);

    const multiTagRes = await serveStorefrontMedia(siteDir, ["valve-hero.jpg"], {
      preview: false,
      ifNoneMatch: `W/"old-tag", ${etag!.replace(/^W\//, "")}`,
    });
    expect(multiTagRes.status).toBe(304);

    // 不匹配的 If-None-Match 返回 200
    const mismatchRes = await serveStorefrontMedia(siteDir, ["valve-hero.jpg"], {
      preview: false,
      ifNoneMatch: 'W/"different-etag"',
    });
    expect(mismatchRes.status).toBe(200);
    await mismatchRes.body?.cancel();

    // 4. 预览态强制 private, no-store 且忽略 If-None-Match 不返回 304
    const previewRes = await serveStorefrontMedia(
      siteDir,
      ["derived", "valve-hero-a1b2c3d4e5f6-desktop.webp"],
      { preview: true, ifNoneMatch: etag }
    );
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get("Cache-Control")).toBe(CACHE_CONTROL_PREVIEW);
    expect(previewRes.headers.get("ETag")).toBeNull();
    await previewRes.body?.cancel();

    // 5. 保留 SVG CSP 与 PDF inline + CSP 安全头
    const svgRes = await serveStorefrontMedia(siteDir, ["diagram.svg"], false);
    expect(svgRes.status).toBe(200);
    expect(svgRes.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'"
    );
    await svgRes.body?.cancel();

    const pdfRes = await serveStorefrontMedia(siteDir, ["datasheet.pdf"], false);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Disposition")).toBe('inline; filename="datasheet.pdf"');
    expect(pdfRes.headers.get("Content-Security-Policy")).toBe("default-src 'none'");
    await pdfRes.body?.cancel();

    // 6. 路径穿越与符号链接越界返回 404
    expect((await serveStorefrontMedia(siteDir, ["..", "..", "outside-secret", "secret.jpg"])).status).toBe(404);
    expect((await serveStorefrontMedia(siteDir, ["derived", "..", "..", "outside-secret", "secret.jpg"])).status).toBe(404);
    expect((await serveStorefrontMedia(siteDir, ["valve-hero.exe"])).status).toBe(404);
    expect((await serveStorefrontMedia(siteDir, ["derived/valve-hero-a1b2c3d4e5f6-desktop.webp"])).status).toBe(404);

    const escapedLink = join(mediaDir, "symlink-escape");
    let linkCreated = false;
    try {
      symlinkSync(outsideDir, escapedLink, process.platform === "win32" ? "junction" : "dir");
      linkCreated = true;
    } catch {
      linkCreated = false;
    }
    if (linkCreated) {
      expect((await serveStorefrontMedia(siteDir, ["symlink-escape", "secret.jpg"])).status).toBe(404);
    }
  });

  it("Next.js 公开媒体路由 /sites/[tenantId]/media/[...file] 透传 If-None-Match 返回 304", async () => {
    const slug = "exec06-live-route";
    const siteDir = join(tempDir, "workspaces", slug, "site");
    const mediaDir = join(siteDir, "public", "media");
    mkdirSync(mediaDir, { recursive: true });
    mkdirSync(join(siteDir, "src", "data"), { recursive: true });
    writeFileSync(join(siteDir, "src", "data", "site.json"), JSON.stringify({ tenantId: slug }), "utf8");
    writeFileSync(join(mediaDir, "pump.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]));
    vi.stubEnv("SITEFORGE_ROOT", tempDir);
    vi.spyOn(process, "cwd").mockReturnValue(tempDir);

    const firstReq = new NextRequest(`http://127.0.0.1:3111/sites/${slug}/media/pump.png`);
    const firstRes = await liveMediaGet(firstReq, {
      params: Promise.resolve({ tenantId: slug, file: ["pump.png"] }),
    });
    expect(firstRes.status).toBe(200);
    const etag = firstRes.headers.get("ETag");
    expect(etag).toBeTruthy();
    await firstRes.body?.cancel();

    const secondReq = new NextRequest(`http://127.0.0.1:3111/sites/${slug}/media/pump.png`, {
      headers: { "if-none-match": etag! },
    });
    const secondRes = await liveMediaGet(secondReq, {
      params: Promise.resolve({ tenantId: slug, file: ["pump.png"] }),
    });
    expect(secondRes.status).toBe(304);
  });
});

describe("EXEC-06 Task 2: 64-bit dHash 感知去重与拉普拉斯清晰度质检", () => {
  it("computePerceptualDHash 折叠同图缩放/重压缩副本，同时区分不同图片", async () => {
    const origValve = await createTexturedIndustrialPng(960, 640, "valve-a");
    const resizedValveJpg = await sharp(origValve)
      .resize(480, 320)
      .jpeg({ quality: 72 })
      .toBuffer();
    const distinctSensor = await createTexturedIndustrialPng(960, 640, "sensor-b");

    const hashOrig = await computePerceptualDHash(origValve);
    const hashResized = await computePerceptualDHash(resizedValveJpg);
    const hashDistinct = await computePerceptualDHash(distinctSensor);

    expect(hashOrig).toMatch(/^[0-9a-f]{16}$/);
    expect(hashResized).toMatch(/^[0-9a-f]{16}$/);
    expect(hashDistinct).toMatch(/^[0-9a-f]{16}$/);

    const sameDist = hammingDistance64(hashOrig!, hashResized!);
    const diffDist = hammingDistance64(hashOrig!, hashDistinct!);
    expect(sameDist).toBeLessThanOrEqual(8);
    expect(diffDist).toBeGreaterThan(12);

    const groups = foldPerceptualDuplicates([
      {
        id: "valve-orig",
        sha256: createHash("sha256").update(origValve).digest("hex"),
        dHash: hashOrig,
        width: 960,
        height: 640,
      },
      {
        id: "valve-small-jpg",
        sha256: createHash("sha256").update(resizedValveJpg).digest("hex"),
        dHash: hashResized,
        width: 480,
        height: 320,
      },
      {
        id: "sensor-distinct",
        sha256: createHash("sha256").update(distinctSensor).digest("hex"),
        dHash: hashDistinct,
        width: 960,
        height: 640,
      },
    ]);

    expect(groups.get("valve-orig")).toBe(groups.get("valve-small-jpg"));
    expect(groups.get("sensor-distinct")).not.toBe(groups.get("valve-orig"));
  });

  it("computeLaplacianSharpness 给出清晰图显著高于模糊图的评分，并在 buildMediaInventory/MediaPlan 中折叠重复与告警模糊主图", async () => {
    const sharpImg = await createTexturedIndustrialPng(800, 600, "valve-a");
    const blurryImg = await sharp(sharpImg).blur(12).resize(300, 225).png().toBuffer();

    const sharpResult = await computeLaplacianSharpness(sharpImg);
    const blurryResult = await computeLaplacianSharpness(blurryImg);

    expect(sharpResult).not.toBeNull();
    expect(blurryResult).not.toBeNull();
    expect(sharpResult!.variance).toBeGreaterThan(blurryResult!.variance * 5);
    expect(sharpResult!.score).toBeGreaterThan(blurryResult!.score);
    expect(sharpResult!.isBlurry).toBe(false);
    expect(blurryResult!.isBlurry).toBe(true);
    expect(blurryResult!.score).toBeLessThan(BLURRY_SHARPNESS_SCORE_THRESHOLD);

    // 端到端验证 buildMediaInventory 折叠同图副本并计算拉普拉斯清晰度，且原件 SHA-256 零修改
    const rawMediaDir = join(tempDir, "inv-raw-media");
    mkdirSync(rawMediaDir, { recursive: true });
    const resizedCopy = await sharp(sharpImg).resize(480, 360).jpeg({ quality: 75 }).toBuffer();

    writeFileSync(join(rawMediaDir, "valve-hd.png"), sharpImg);
    writeFileSync(join(rawMediaDir, "valve-copy.jpg"), resizedCopy);
    writeFileSync(join(rawMediaDir, "hero-blurry.png"), blurryImg);

    const dossier = EnterpriseDossierSchema.parse({
      tenantId: "exec06-qc",
      industry: "industrial",
      brandName: { en: "PrecisionFlow" },
      legalName: "PrecisionFlow Ltd.",
      locales: ["en"],
      defaultLocale: "en",
      domain: "https://precisionflow.example",
      contact: { email: "rfq@precisionflow.example", phone: "+1-555-0199", addresses: [] },
      trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
      categories: [{ slug: "valves", names: { en: "Valves" } }],
      heroMedia: {
        id: "hero-blurry",
        path: "/media/hero-blurry.png",
        alt: { en: "Blurry workshop" },
        width: 300,
        height: 225,
        isHero: true,
        provenance: "original",
        usage: "company-evidence",
        verifiedSource: "brochure.pdf#p1",
      },
      products: [
        {
          slug: "vf-100",
          sku: "VF-100",
          categorySlug: "valves",
          names: { en: "VF-100 Valve" },
          summaries: { en: "Industrial ball valve" },
          specs: [],
          applications: [],
          mediaAssets: [
            {
              id: "valve-hd",
              path: "/media/valve-hd.png",
              alt: { en: "VF-100 HD" },
              width: 800,
              height: 600,
              isHero: true,
              provenance: "original",
              verifiedSource: "brochure.pdf#p2",
            },
            {
              id: "valve-copy",
              path: "/media/valve-copy.jpg",
              alt: { en: "VF-100 copy" },
              width: 480,
              height: 360,
              isHero: false,
              provenance: "original",
              verifiedSource: "brochure.pdf#p2",
            },
          ],
          faqs: [],
        },
      ],
    });

    const inventory = await buildMediaInventory({ dossier, rawMediaDir });
    const hdItem = inventory.items.find((item) => item.assetId === "valve-hd");
    const copyItem = inventory.items.find((item) => item.assetId === "valve-copy");
    const blurryItem = inventory.items.find((item) => item.assetId === "hero-blurry");

    expect(hdItem).toBeDefined();
    expect(copyItem).toBeDefined();
    expect(blurryItem).toBeDefined();
    // 感知去重折叠：不同 SHA-256 的缩放副本共享同一 duplicateGroupId
    expect(hdItem!.sha256).not.toBe(copyItem!.sha256);
    expect(hdItem!.duplicateGroupId).toBe(copyItem!.duplicateGroupId);
    expect(hdItem!.sharpnessScore).toBeGreaterThan(blurryItem!.sharpnessScore);

    // 验证 buildReadOnlyMediaPlan 对低清晰度首屏主图输出 blurry-thumbnail-warning 告警
    const bp = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });
    const site = new SiteGeneratorEngine().compileSiteManifest(dossier, bp);
    const plan = buildReadOnlyMediaPlan(site, dossier, inventory);
    const heroPrimary = plan.slots.find(
      (slot) =>
        slot.page === "home" &&
        (slot.slot === "primary" || slot.slot === "slide") &&
        slot.sourceAssetId === "hero-blurry"
    );
    expect(heroPrimary).toBeDefined();
    expect(heroPrimary!.reviewChecks).toContain("blurry-thumbnail-warning");
  });
});

describe("EXEC-06 Task 3: 透明底展台本地合成器（前景像素零改动）与 WebP + AVIF 双派生", () => {
  it("defaultLocalCompositor 将透明底 PNG 前景合成至工业展台渐变底板+柔和接触阴影，且不透明前景像素 100% 零改动", async () => {
    const { buffer: fgPng, rawRgba: fgRaw, box } = await createTransparentProductPng(240, 240);
    const fgPath = join(tempDir, "cutout-valve.png");
    const outPath = join(tempDir, "studio-valve.png");
    writeFileSync(fgPath, fgPng);
    const origSha = createHash("sha256").update(fgPng).digest("hex");

    const composed = await defaultLocalCompositor({
      foregroundBuffer: fgPng,
      foregroundPath: fgPath,
      backgroundBuffer: Buffer.alloc(0),
      outputPath: outPath,
      neutralBackgroundColor: "#F2F5F9",
      brandAccentColor: "#102C3C",
    });

    expect(existsSync(outPath)).toBe(true);
    // 原始文件 100% 未修改
    expect(createHash("sha256").update(readFileSync(fgPath)).digest("hex")).toBe(origSha);

    const decoded = await sharp(composed.outputBuffer)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(decoded.info.width).toBe(240);
    expect(decoded.info.height).toBe(240);

    // 1. 逐像素核验：每一个不透明前景像素 (alpha === 255) 必须 100% 字节级一致（零重绘/零漂移）
    let checkedOpaquePixels = 0;
    for (let y = box.minY; y <= box.maxY; y += 1) {
      for (let x = box.minX; x <= box.maxX; x += 1) {
        const idx = (y * 240 + x) * 4;
        expect(decoded.data[idx]).toBe(fgRaw[idx]);
        expect(decoded.data[idx + 1]).toBe(fgRaw[idx + 1]);
        expect(decoded.data[idx + 2]).toBe(fgRaw[idx + 2]);
        expect(decoded.data[idx + 3]).toBe(255);
        checkedOpaquePixels += 1;
      }
    }
    expect(checkedOpaquePixels).toBe((box.maxX - box.minX + 1) * (box.maxY - box.minY + 1));

    // 2. 原透明背景区域已被替换为不透明展台渐变底板（顶部高光与底部台面存在渐变亮度差）
    const topLeftIdx = (8 * 240 + 8) * 4;
    const bottomLeftIdx = (230 * 240 + 8) * 4;
    expect(decoded.data[topLeftIdx + 3]).toBe(255);
    expect(decoded.data[bottomLeftIdx + 3]).toBe(255);
    const topLuma = decoded.data[topLeftIdx] + decoded.data[topLeftIdx + 1] + decoded.data[topLeftIdx + 2];
    const bottomLuma =
      decoded.data[bottomLeftIdx] + decoded.data[bottomLeftIdx + 1] + decoded.data[bottomLeftIdx + 2];
    expect(topLuma).toBeGreaterThan(bottomLuma);

    // 3. 产品底部正下方存在柔和椭圆接触阴影（同一水平行中，产品正下方比外侧边缘更暗）
    const shadowRow = box.maxY + 4;
    const underProductIdx = (shadowRow * 240 + 120) * 4;
    const outerFloorIdx = (shadowRow * 240 + 8) * 4;
    const underLuma =
      decoded.data[underProductIdx] + decoded.data[underProductIdx + 1] + decoded.data[underProductIdx + 2];
    const outerLuma =
      decoded.data[outerFloorIdx] + decoded.data[outerFloorIdx + 1] + decoded.data[outerFloorIdx + 2];
    expect(underLuma).toBeLessThan(outerLuma);
  });

  it("processImageLocally 遵循 sharp.concurrency(2) 并同步产出 WebP + AVIF 双现代格式派生图", async () => {
    expect(MEDIA_PROCESSOR_SHARP_CONCURRENCY).toBe(2);
    expect(sharp.concurrency()).toBeLessThanOrEqual(2);

    const srcPng = await createTexturedIndustrialPng(1200, 800, "valve-a");
    const srcPath = join(tempDir, "orig-valve.png");
    const derivedDir = join(tempDir, "derived-out");
    writeFileSync(srcPath, srcPng);

    const result = await processImageLocally({
      inputPath: srcPath,
      outputDir: derivedDir,
      sourceAssetId: "valve-dual",
    });

    expect(result.desktop.format).toBe("webp");
    expect(result.artifacts.desktop.avifVariant).toBeDefined();
    expect(result.artifacts.mobile.avifVariant).toBeDefined();
    expect(result.artifacts.thumbnail.avifVariant).toBeDefined();
    expect(result.artifacts.desktop.avifPath && existsSync(result.artifacts.desktop.avifPath)).toBe(true);
    expect(result.artifacts.mobile.avifPath && existsSync(result.artifacts.mobile.avifPath)).toBe(true);
    expect(result.artifacts.thumbnail.avifPath && existsSync(result.artifacts.thumbnail.avifPath)).toBe(true);
    expect(result.steps).toContain("encode:webp");
    expect(result.steps).toContain("encode:avif");

    const avifMeta = await sharp(result.artifacts.desktop.avifPath!).metadata();
    expect(avifMeta.format).toBe("heif");
    expect(avifMeta.width).toBe(result.desktop.width);
    expect(avifMeta.height).toBe(result.desktop.height);
  });
});

describe("EXEC-06 Task 4: local-worker 可选非阻塞 cutout_top_products 抠图槽位", () => {
  it("未配置外部抠图服务时优雅回报 unavailable 并 100% 回退原图，不阻塞且不抛出异常", async () => {
    expect(OPTIONAL_WORKER_TASK_HANDLERS[CUTOUT_TOP_PRODUCTS_TASK]).toBe(handleCutoutTopProductsTask);
    const config = resolveCutoutProviderConfig({});
    expect(config.configured).toBe(false);
    expect(config.providerKind).toBe("none");

    const res = await dispatchOptionalWorkerTask(
      CUTOUT_TOP_PRODUCTS_TASK,
      {
        tenantId: "valvcore-demo",
        products: [
          { sku: "VBC-900", sourcePath: "/media/vbc-900.jpg" },
          { sku: "VFG-800", sourcePath: "/media/vfg-800.jpg" },
        ],
      },
      { env: {} }
    );

    expect(res.task).toBe("cutout_top_products");
    expect(res.status).toBe("unavailable");
    expect(res.available).toBe(false);
    expect(res.reason).toBe("cutout-provider-not-configured");
    expect(res.fallbackToOriginal).toBe(true);
    expect(res.processed).toEqual([]);
    expect(res.skipped).toHaveLength(2);
  });

  it("注入可选异步抠图插件时最多处理 Top N 产品，单条失败不影响其余结果且回退原图", async () => {
    const res = await handleCutoutTopProductsTask(
      {
        tenantId: "valvcore-demo",
        maxProducts: 2,
        products: [
          { sku: "SKU-1", sourcePath: "/media/1.jpg" },
          { sku: "SKU-2", sourcePath: "/media/2.jpg" },
          { sku: "SKU-3", sourcePath: "/media/3.jpg" },
        ],
      },
      {
        provider: async (item: { sku: string }) => {
          if (item.sku === "SKU-1") {
            return { ok: true, outputPath: "/media/derived/cutout-1.png" };
          }
          throw new Error("simulated-sidecar-failure");
        },
      }
    );

    expect(res.status).toBe("partial");
    expect(res.available).toBe(true);
    expect(res.fallbackToOriginal).toBe(true);
    expect(res.processed).toEqual([
      { sku: "SKU-1", sourcePath: "/media/1.jpg", outputPath: "/media/derived/cutout-1.png" },
    ]);
    expect(res.skipped).toEqual([
      { sku: "SKU-2", sourcePath: "/media/2.jpg", reason: "cutout-provider-error" },
    ]);
  });
});
