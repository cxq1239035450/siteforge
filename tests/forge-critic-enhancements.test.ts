/**
 * @file Agent 6 独立站评审官 Wave 2 增强测试：multipart 询盘拦截、Hero/抠图防裁切、375px 悬浮遮挡与顶栏裁切、VLM 审稿规则与多视口截图扩展
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EnterpriseDossierSchema, type EnterpriseDossier } from "@siteforge/contracts";
import {
  MAX_VLM_CAPTURE_IMAGES,
  MOBILE_HEADER_MAX_HEIGHT_PX,
  PRODUCT_COVER_CROP_DIVERGENCE_THRESHOLD,
  PRODUCT_CUTOUT_COVER_CROP_DIVERGENCE_THRESHOLD,
  buildForgeVisualReviewPrompt,
  evaluateFloatingWidgetObstruction,
  evaluateMobileHeaderLayout,
  evaluateProductImageCropping,
  inspectForgeExport,
  isInquiryEndpointPath,
  isValidQaInquiryPayload,
  parseInquiryRequestPayload,
  parseMultipartFormData,
  planViewportCaptureSlots,
  resolveProductCropSamples,
  type RawDomImageCandidate,
} from "../packages/generator/src/forge-critic";
import { buildForgeSeoFiles } from "../packages/generator/src/forge-scaffold";

const fixtureDossier = EnterpriseDossierSchema.parse(
  JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8"))
);

let workDir: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), "sf-critic-w2c-"));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

/** 构造模拟 multipart/form-data 二进制请求体（支持包含任意二进制附件分片）。 */
function buildMultipartBody(
  boundary: string,
  parts: Array<{ name: string; value: string | Buffer; filename?: string; contentType?: string }>
): Buffer {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, "utf8"));
    const filePart = part.filename !== undefined ? `; filename="${part.filename}"` : "";
    chunks.push(
      Buffer.from(`Content-Disposition: form-data; name="${part.name}"${filePart}\r\n`, "utf8")
    );
    if (part.contentType) {
      chunks.push(Buffer.from(`Content-Type: ${part.contentType}\r\n`, "utf8"));
    }
    chunks.push(Buffer.from("\r\n", "utf8"));
    chunks.push(Buffer.isBuffer(part.value) ? part.value : Buffer.from(part.value, "utf8"));
    chunks.push(Buffer.from("\r\n", "utf8"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return Buffer.concat(chunks);
}

/** 构造模拟 PNG 正方形设备抠图，供可选 Playwright 实测使用。 */
async function createSquareProductPng(destPath: string, size = 800): Promise<void> {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">`,
    `<rect x="180" y="180" width="${size - 360}" height="${size - 360}" rx="32" fill="#1979AB" />`,
    `<circle cx="${size / 2}" cy="${size / 2}" r="110" fill="#0F172A" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).png().toBuffer());
}

/** 构造模拟宽幅实景工厂横图 JPEG，供可选 Playwright 实测使用。 */
async function createWideFactoryJpeg(destPath: string): Promise<void> {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">`,
    `<rect width="1600" height="900" fill="#1E293B" />`,
    `<rect x="0" y="540" width="1600" height="360" fill="#334155" />`,
    `<rect x="160" y="240" width="420" height="340" fill="#0EA5E9" />`,
    `<rect x="680" y="220" width="520" height="360" fill="#F59E0B" />`,
    `</svg>`,
  ].join("");
  writeFileSync(destPath, await sharp(Buffer.from(svg)).jpeg({ quality: 86 }).toBuffer());
}

describe("1. Multipart 询盘解析与预览 base 路径拦截", () => {
  it("isInquiryEndpointPath 同时兼容 /api/inquiries 与 ${base}/api/inquiries 并拒绝其他路径", () => {
    const base = "/forge-preview/huanyu-sensing/run-2026";
    expect(isInquiryEndpointPath("/api/inquiries", "")).toBe(true);
    expect(isInquiryEndpointPath("/api/inquiries/", "")).toBe(true);
    expect(isInquiryEndpointPath("/api/inquiries", base)).toBe(true);
    expect(isInquiryEndpointPath(`${base}/api/inquiries`, base)).toBe(true);
    expect(isInquiryEndpointPath(`${base}/api/inquiries/`, `${base}/`)).toBe(true);
    expect(isInquiryEndpointPath("/other-base/api/inquiries", base)).toBe(false);
    expect(isInquiryEndpointPath("/en/contact", base)).toBe(false);
  });

  it("parseMultipartFormData 与 parseInquiryRequestPayload 正确提取含二进制附件与中文的 multipart 表单字段", () => {
    const boundary = "----WebKitFormBoundary7MA4YWxkTrZu0gW";
    const binaryPdfBytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x00, 0xff, 0xfe, 0x89]);
    const body = buildMultipartBody(boundary, [
      { name: "tenantId", value: fixtureDossier.tenantId },
      { name: "fullName", value: "Test Buyer 张工" },
      { name: "email", value: "qa@example.invalid" },
      { name: "requirements", value: "Need quotation for 500 pcs PT-601 pressure transmitters." },
      { name: "company_website_fax", value: "" },
      {
        name: "attachment",
        filename: "drawing.pdf",
        contentType: "application/pdf",
        value: binaryPdfBytes,
      },
    ]);

    const rawFields = parseMultipartFormData(body, `multipart/form-data; boundary="${boundary}"`);
    expect(rawFields.email).toBe("qa@example.invalid");
    expect(rawFields.fullName).toBe("Test Buyer 张工");
    expect(rawFields.tenantId).toBe(fixtureDossier.tenantId);
    expect(rawFields.company_website_fax).toBe("");
    expect(rawFields.attachment).toBeUndefined();

    const parsed = parseInquiryRequestPayload(body, `multipart/form-data; boundary=${boundary}`);
    expect(isValidQaInquiryPayload(parsed, fixtureDossier)).toBe(true);
  });

  it("parseInquiryRequestPayload 同时支持 JSON 与 urlencoded，并拒绝蜜罐填写或租户不匹配", () => {
    const jsonPayload = parseInquiryRequestPayload(
      JSON.stringify({
        tenantId: fixtureDossier.tenantId,
        fullName: "Test Buyer",
        email: "qa@example.invalid",
        requirements: "Please quote.",
        company_website_fax: "",
      }),
      "application/json; charset=utf-8"
    );
    expect(isValidQaInquiryPayload(jsonPayload, fixtureDossier)).toBe(true);

    const urlencodedPayload = parseInquiryRequestPayload(
      `tenantId=${encodeURIComponent(fixtureDossier.tenantId)}&fullName=Test+Buyer&email=qa%40example.invalid&requirements=Quote+request`,
      "application/x-www-form-urlencoded"
    );
    expect(isValidQaInquiryPayload(urlencodedPayload, fixtureDossier)).toBe(true);

    // 蜜罐被填充时拒绝
    const honeypotPayload = parseInquiryRequestPayload(
      JSON.stringify({
        tenantId: fixtureDossier.tenantId,
        fullName: "Bot",
        email: "qa@example.invalid",
        requirements: "Spam",
        company_website_fax: "https://spam.invalid",
      }),
      "application/json"
    );
    expect(isValidQaInquiryPayload(honeypotPayload, fixtureDossier)).toBe(false);

    // 租户 ID 不一致时拒绝
    const wrongTenantPayload = parseInquiryRequestPayload(
      JSON.stringify({
        tenantId: "other-tenant",
        fullName: "Test Buyer",
        email: "qa@example.invalid",
        requirements: "Quote",
      }),
      "application/json"
    );
    expect(isValidQaInquiryPayload(wrongTenantPayload, fixtureDossier)).toBe(false);
  });
});

describe("2. 产品防裁切守卫升级（Hero 独立产品展台、场景横幅豁免与抠图 1.22 阈值）", () => {
  it("resolveProductCropSamples 纳入 Hero 独立产品展台并排除全幅 Hero 背景与分类/详情页宽幅场景横幅", () => {
    const dossier: EnterpriseDossier = {
      ...structuredClone(fixtureDossier),
      heroMedia: {
        path: "/media/factory-hero-bg.jpg",
        alt: { en: "Factory line", zh: "工厂产线" },
        width: 1600,
        height: 900,
        isHero: true,
        provenance: "original",
        verifiedSource: "factory.jpg",
      },
      factoryMedia: [
        {
          path: "/media/workshop-banner.jpg",
          alt: { en: "Workshop", zh: "车间" },
          width: 1600,
          height: 900,
          isHero: false,
          provenance: "original",
          verifiedSource: "workshop.jpg",
        },
      ],
      products: [
        {
          ...structuredClone(fixtureDossier.products[0]),
          mediaAssets: [
            {
              path: "/media/pt-601.png",
              alt: { en: "PT-601 Transmitter", zh: "PT-601 变送器" },
              width: 800,
              height: 800,
              isHero: true,
              mediaRole: "cutout",
              displayFit: "contain",
              derivedWebpPath: "/media/derived/pt-601.webp",
              derivedAvifPath: "/media/derived/pt-601.avif",
              provenance: "original",
              verifiedSource: "pt-601.png",
            },
          ],
        },
      ],
    };

    const candidates: RawDomImageCandidate[] = [
      // 1. Hero 全幅背景工厂图 -> 必须排除
      {
        label: "Factory Hero BG",
        src: "/media/factory-hero-bg.jpg",
        naturalWidth: 1600,
        naturalHeight: 900,
        clientWidth: 1440,
        clientHeight: 680,
        objectFit: "cover",
        inHeroBanner: true,
        isHeroBackgroundImage: true,
        inHeroProductStage: false,
        inProductLink: false,
        inProductContainer: false,
        inNonProductSection: false,
      },
      // 2. Hero 内的独立产品展台 PNG 抠图（1:1 塞入 4:3 cover）-> 必须纳入并按 1.22 拦截
      {
        label: "PT-601 Hero Stage",
        src: "/media/pt-601.png",
        currentSrc: "/media/derived/pt-601.webp",
        naturalWidth: 800,
        naturalHeight: 800,
        clientWidth: 400,
        clientHeight: 300,
        objectFit: "cover",
        inHeroBanner: true,
        isHeroBackgroundImage: false,
        inHeroProductStage: true,
        inProductLink: false,
        inProductContainer: false,
        inNonProductSection: false,
      },
      // 2b. 直接以派生 WebP 路径渲染在 Hero 非背景列中的同款产品图（无特殊类名，依赖 dossier 路径匹配）-> 必须纳入
      {
        label: "PT-601 Derived WebP Hero",
        src: "/media/derived/pt-601.webp",
        naturalWidth: 800,
        naturalHeight: 800,
        clientWidth: 400,
        clientHeight: 300,
        objectFit: "cover",
        inHeroBanner: true,
        isHeroBackgroundImage: false,
        inHeroProductStage: false,
        inProductLink: false,
        inProductContainer: false,
        inNonProductSection: false,
      },
      // 3. 分类页/详情页 <main> 内的无 data-sf-section 宽幅工厂横幅 -> 必须排除，零误报
      {
        label: "Category Workshop Banner",
        src: "/media/workshop-banner.jpg",
        naturalWidth: 1600,
        naturalHeight: 900,
        clientWidth: 1200,
        clientHeight: 320,
        objectFit: "cover",
        inHeroBanner: false,
        isHeroBackgroundImage: false,
        inHeroProductStage: false,
        inProductLink: false,
        inProductContainer: false,
        inNonProductSection: false,
      },
      // 4. 分类页 <main> 内未登记到 dossier 的装饰性场景横幅（不在产品卡片/详情画廊中）-> 必须排除
      {
        label: "Generic Scene Banner",
        src: "/media/unlisted-scene-banner.jpg",
        naturalWidth: 1600,
        naturalHeight: 900,
        clientWidth: 1120,
        clientHeight: 280,
        objectFit: "cover",
        inHeroBanner: false,
        isHeroBackgroundImage: false,
        inHeroProductStage: false,
        inProductLink: false,
        inProductContainer: false,
        inNonProductSection: false,
      },
    ];

    const resolved = resolveProductCropSamples(candidates, {
      routePath: "/en/categories/valves",
      dossier,
    });
    expect(resolved).toHaveLength(2);
    expect(resolved.map((r) => r.label)).toEqual(["PT-601 Hero Stage", "PT-601 Derived WebP Hero"]);
    expect(resolved.every((r) => r.isCutoutOrStandalone && r.displayFit === "contain")).toBe(true);

    const cropIssues = evaluateProductImageCropping(resolved);
    expect(cropIssues).toHaveLength(2);
    expect(cropIssues[0]).toContain("PT-601 Hero Stage");
    expect(cropIssues[1]).toContain("PT-601 Derived WebP Hero");
    expect(cropIssues[0]).toContain("object-fit: cover 裁切");
  });

  it("evaluateProductImageCropping 对抠图/contain 资产启用 >= 1.22 阈值，同时对 object-fit: contain 零误报", () => {
    expect(PRODUCT_CUTOUT_COVER_CROP_DIVERGENCE_THRESHOLD).toBe(1.22);
    expect(PRODUCT_COVER_CROP_DIVERGENCE_THRESHOLD).toBe(1.38);

    const issues = evaluateProductImageCropping([
      // 1:1 PNG 抠图在 4:3 容器内使用 cover（偏差 1.33 >= 1.22）-> 必须报错
      {
        label: "PT-601 Square Cutout in 4:3",
        src: "/media/pt-601.png",
        isProductImage: true,
        naturalWidth: 800,
        naturalHeight: 800,
        clientWidth: 400,
        clientHeight: 300,
        objectFit: "cover",
      },
      // 4:3 data-display-fit="contain" 产品图在 100×100 移动端缩略图内使用 cover（偏差 1.33 >= 1.22）-> 必须报错
      {
        label: "Mobile Thumb 100x100",
        src: "/media/pt-602.jpg",
        isProductImage: true,
        displayFit: "contain",
        naturalWidth: 1200,
        naturalHeight: 900,
        clientWidth: 100,
        clientHeight: 100,
        objectFit: "cover",
      },
      // 使用 object-fit: contain 的同款抠图与缩略图 -> 零误报
      {
        label: "PT-601 Contain Safe",
        src: "/media/pt-601.png",
        isProductImage: true,
        displayFit: "contain",
        naturalWidth: 800,
        naturalHeight: 800,
        clientWidth: 400,
        clientHeight: 300,
        objectFit: "contain",
      },
      // 明确为实景 cover 的 JPG（4:3 在 100x100，偏差 1.33 < 1.38）-> 放行
      {
        label: "Workshop Scene Product Cover",
        src: "/media/install-scene.jpg",
        isProductImage: true,
        displayFit: "cover",
        naturalWidth: 1200,
        naturalHeight: 900,
        clientWidth: 100,
        clientHeight: 100,
        objectFit: "cover",
      },
    ]);

    expect(issues).toHaveLength(2);
    expect(issues.join("\n")).toContain("PT-601 Square Cutout in 4:3");
    expect(issues.join("\n")).toContain("Mobile Thumb 100x100");
    expect(issues.join("\n")).not.toContain("PT-601 Contain Safe");
    expect(issues.join("\n")).not.toContain("Workshop Scene Product Cover");
  });
});

describe("3. 375px 移动端悬浮球遮挡正文/输入框与顶栏右缘裁切/臃肿检测", () => {
  it("evaluateFloatingWidgetObstruction 拦截悬浮球遮挡正文段落、表单输入框与主按钮，放行微弱边线接触", () => {
    const orb = {
      label: "FloatingConsultOrb",
      rect: { left: 303, top: 736, right: 359, bottom: 792, width: 56, height: 56 },
    };

    const issues = evaluateFloatingWidgetObstruction({
      viewportWidth: 375,
      widgets: [orb],
      targets: [
        // 遮挡正文段落（xOverlap=52, yOverlap=22 => 1144px² >= 120px²）
        {
          label: "IP68 stainless housing with HART protocol",
          role: "text",
          rect: { left: 16, top: 740, right: 355, bottom: 762, width: 339, height: 22 },
        },
        // 遮挡表单输入框（xOverlap=56, yOverlap=36 => 2016px² >= 120px²）
        {
          label: "Work Email",
          role: "input",
          rect: { left: 16, top: 756, right: 359, bottom: 800, width: 343, height: 44 },
        },
        // 遮挡主提交按钮
        {
          label: "Request Technical Quotation",
          role: "submit",
          rect: { left: 16, top: 744, right: 359, bottom: 792, width: 343, height: 48 },
        },
      ],
    });

    expect(issues).toHaveLength(3);
    expect(issues.some((i) => i.includes("遮挡正文内容"))).toBe(true);
    expect(issues.some((i) => i.includes("遮挡表单输入框"))).toBe(true);
    expect(issues.some((i) => i.includes("遮挡主按钮"))).toBe(true);

    // 仅 3px 边线擦边不得误报
    const hairline = evaluateFloatingWidgetObstruction({
      viewportWidth: 375,
      widgets: [orb],
      targets: [
        {
          label: "Short label",
          role: "text",
          rect: { left: 16, top: 740, right: 306, bottom: 762, width: 290, height: 22 },
        },
      ],
    });
    expect(hairline).toEqual([]);
  });

  it("evaluateMobileHeaderLayout 精准捕获 140px 臃肿顶栏与 375px 右缘裁切汉堡菜单，放行紧凑规范顶栏", () => {
    expect(MOBILE_HEADER_MAX_HEIGHT_PX).toBe(110);

    const brokenHeaderIssues = evaluateMobileHeaderLayout({
      headerHeight: 140,
      viewportWidth: 375,
      interactiveElements: [
        {
          label: "EN/ZH",
          tag: "button",
          rect: { left: 280, top: 82, right: 332, bottom: 126, width: 52, height: 44 },
        },
        {
          label: "Open Menu",
          tag: "button",
          rect: { left: 342, top: 82, right: 386, bottom: 126, width: 44, height: 44 },
        },
      ],
    });

    expect(brokenHeaderIssues).toHaveLength(2);
    expect(brokenHeaderIssues[0]).toContain("140px > 110px");
    expect(brokenHeaderIssues[1]).toContain("Open Menu");
    expect(brokenHeaderIssues[1]).toContain("右缘裁切");

    const cleanHeaderIssues = evaluateMobileHeaderLayout({
      headerHeight: 64,
      viewportWidth: 375,
      interactiveElements: [
        {
          label: "EN/ZH",
          tag: "button",
          rect: { left: 262, top: 10, right: 310, bottom: 54, width: 48, height: 44 },
        },
        {
          label: "Open Menu",
          tag: "button",
          rect: { left: 318, top: 10, right: 362, bottom: 54, width: 44, height: 44 },
        },
      ],
    });
    expect(cleanHeaderIssues).toEqual([]);
  });
});

describe("4. QA 截图规划上限（<= 8）与升级版 VLM 视觉审稿提示词", () => {
  it("planViewportCaptureSlots 为桌面端规划首屏下方产品网格与首个分类页，双端总截图数 <= 8", () => {
    const dossier = structuredClone(fixtureDossier);
    const defaultLocale = dossier.defaultLocale;
    const routes = [
      `/${defaultLocale}/`,
      `/${defaultLocale}/categories/${dossier.categories[0].slug}/`,
      `/${defaultLocale}/products/${dossier.products[0].slug}/`,
      `/${defaultLocale}/contact/`,
      `/${defaultLocale}/about/`,
    ];

    const desktopSlots = routes.flatMap((routePath) =>
      planViewportCaptureSlots({
        routePath,
        viewportWidth: 1440,
        dossier,
        hasBelowFoldHome: true,
      })
    );
    const mobileSlots = routes.flatMap((routePath) =>
      planViewportCaptureSlots({
        routePath,
        viewportWidth: 375,
        dossier,
        hasBelowFoldHome: false,
      })
    );

    expect(desktopSlots).toEqual(["home", "home-below", "category", "product", "contact"]);
    expect(mobileSlots).toEqual(["home", "product", "contact"]);
    expect(desktopSlots.length + mobileSlots.length).toBeLessThanOrEqual(MAX_VLM_CAPTURE_IMAGES);
    expect(MAX_VLM_CAPTURE_IMAGES).toBe(8);
  });

  it("buildForgeVisualReviewPrompt 包含 PDF 首屏拒稿、产品裁切、B2B Banner/悬浮球遮挡、选择文件泄露及移动端顶栏规则", () => {
    const prompt = buildForgeVisualReviewPrompt(
      "B2B Banner: inline-rfq; Widgets: widget-consult-orb, widget-cert-badge-strip"
    );

    // 保留既有 8 项 QA 红线锚点
    expect(prompt).toContain("7 秒清晰度");
    expect(prompt).toContain("60/30/10");
    expect(prompt).toContain("压暗蒙层");
    expect(prompt).toContain("前 3 屏");
    expect(prompt).toContain("视觉隐喻");
    expect(prompt).toContain("44px");
    expect(prompt).toContain("Learn More");

    // Wave 2 新增硬拒稿项
    expect(prompt).toContain("PDF 画册/目录");
    expect(prompt).toContain("顶部/底部/左右边缘明显裁切");
    expect(prompt).toContain("inline-rfq");
    expect(prompt).toContain("FloatingConsultOrb");
    expect(prompt).toContain("选择文件");
    expect(prompt).toContain("/en/");
    expect(prompt).toContain("110px");
    expect(prompt).toContain("右边缘被裁切");
    expect(prompt).toContain("widget-cert-badge-strip");
  });
});

describe.runIf(process.env.SITEFORGE_TEST_BROWSER === "1")(
  "5. Playwright 实机浏览器集成验收（multipart + Hero 裁切 + 375px 遮挡/顶栏 + 扩展截图）",
  () => {
    it("inspectForgeExport 验证 multipart 表单、Hero 独立产品裁切、375px 文本/输入框遮挡与顶栏裁切以及 8 张截图上限", async () => {
      const miniDossier: EnterpriseDossier = {
        ...structuredClone(fixtureDossier),
        locales: ["en"],
        defaultLocale: "en",
        resources: [],
        products: [
          {
            ...structuredClone(fixtureDossier.products[0]),
            mediaAssets: [
              {
                path: "/media/pt-601.png",
                alt: { en: "PT-601 Transmitter" },
                width: 800,
                height: 800,
                isHero: true,
                mediaRole: "cutout",
                provenance: "original",
                verifiedSource: "pt-601.png",
              },
            ],
          },
        ],
        categories: fixtureDossier.categories.slice(0, 1),
        heroMedia: {
          path: "/media/factory-bg.jpg",
          alt: { en: "Factory Workshop" },
          width: 1600,
          height: 900,
          isHero: true,
          provenance: "original",
          verifiedSource: "factory-bg.jpg",
        },
        factoryMedia: [
          {
            path: "/media/factory-bg.jpg",
            alt: { en: "Factory Workshop" },
            width: 1600,
            height: 900,
            isHero: false,
            provenance: "original",
            verifiedSource: "factory-bg.jpg",
          },
        ],
      };

      const siteRoot = join(workDir, "site-out");
      const mediaDir = join(siteRoot, "media");
      mkdirSync(mediaDir, { recursive: true });
      await Promise.all([
        createSquareProductPng(join(mediaDir, "pt-601.png"), 800),
        createWideFactoryJpeg(join(mediaDir, "factory-bg.jpg")),
      ]);

      const base = "/forge-preview/demo-w2c/run-01";
      const productSlug = miniDossier.products[0].slug;
      const categorySlug = miniDossier.categories[0].slug;

      const commonHead =
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,"><style>' +
        "*{box-sizing:border-box}body{margin:0;background:#fff;color:#0f172a;font-family:sans-serif}" +
        "header{height:140px;background:#0f2942;color:#fff;position:relative;overflow:hidden}" +
        ".menu-btn{position:absolute;left:342px;top:84px;width:44px;height:44px;background:#ea580c;color:#fff;border:0}" +
        "main{padding:16px}" +
        ".hero{position:relative;min-height:420px;background:#0f2942;color:#fff;padding:24px}" +
        ".hero-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.35}" +
        ".hero-product-stage{position:relative;z-index:2;width:320px;height:240px;background:#fff}" +
        ".hero-product-stage img{width:320px;height:240px;object-fit:cover;display:block}" +
        ".cta{display:inline-flex;align-items:center;min-height:44px;min-width:160px;padding:10px 18px;background:#ea580c;color:#fff;text-decoration:none}" +
        ".showcase{margin-top:920px;padding:24px;background:#f8fafc}" +
        ".overlap-copy{margin-top:46px;font-size:16px;line-height:24px;color:#0f172a}" +
        ".orb{position:fixed;right:16px;bottom:16px;width:56px;height:56px;background:#ea580c;color:#fff;border:0;z-index:50}" +
        ".rfq-input{display:block;width:100%;height:44px;margin:8px 0;padding:8px;border:1px solid #475569}" +
        ".rfq-btn{width:100%;height:48px;background:#0f2942;color:#fff;border:0}" +
        "</style></head>";

      const homeHtml =
        commonHead +
        "<body>" +
        '<header><button class="menu-btn" aria-label="Open Menu" type="button">Menu</button></header>' +
        "<main>" +
        '<section data-sf-section="hero-banner" class="hero">' +
        '<div style="position:absolute;inset:0"><img style="width:100%;height:100%;object-fit:cover;opacity:0.35" src="' +
        base +
        '/media/factory-bg.jpg" alt="Factory" /></div>' +
        '<div style="position:relative;z-index:2;background:rgba(15,41,66,0.88);padding:16px">' +
        "<h1>Precision Industrial Transmitters</h1>" +
        "<p>ISO 9001 factory direct pressure and level sensors for OEM buyers.</p>" +
        '<a class="cta" data-sf-cta href="' + base + '/en/contact/">Request Technical Quote</a>' +
        "</div>" +
        '<div class="hero-product-stage"><img src="' + base + '/media/pt-601.png" alt="PT-601 Hero Cutout" /></div>' +
        "</section>" +
        '<p class="overlap-copy">Engineered for corrosive petrochemical pipelines with full calibration certification across global industrial facilities and OEM process skids worldwide.</p>' +
        '<section data-sf-section="product-showcase" class="showcase"><h2>Featured Products</h2>' +
        '<a href="' + base + "/en/products/" + productSlug + '/">View PT-601</a></section>' +
        "</main>" +
        '<button class="orb" aria-label="FloatingConsultOrb" type="button">Chat</button>' +
        "</body></html>";

      const categoryHtml =
        commonHead +
        "<body><main>" +
        "<h1>Transmitters</h1>" +
        // 分类页宽幅实景横幅，不在产品卡片内，不得误报裁切
        '<section><img style="width:100%;height:260px;object-fit:cover;display:block" src="' +
        base +
        '/media/factory-bg.jpg" alt="Category Workshop Scene" /></section>' +
        '<section class="product-grid"><a href="' +
        base +
        "/en/products/" +
        productSlug +
        '/"><img style="width:240px;height:240px;object-fit:contain" src="' +
        base +
        '/media/pt-601.png" alt="PT-601" /></a></section>' +
        "</main></body></html>";

      const productHtml =
        commonHead +
        "<body><main>" +
        '<section data-sf-section="product-detail-hero"><h1>PT-601</h1>' +
        '<img style="width:320px;height:240px;object-fit:contain" src="' +
        base +
        '/media/pt-601.png" alt="PT-601 Detail" />' +
        "</section></main></body></html>";

      const contactHtml =
        commonHead +
        "<body><main><h1>Request Engineering Quote</h1>" +
        '<form id="rfq" enctype="multipart/form-data" style="margin-top:560px">' +
        '<input class="rfq-input" name="fullName" placeholder="Full Name" />' +
        '<input class="rfq-input" type="email" name="email" placeholder="Work Email" />' +
        '<textarea class="rfq-input" name="requirements" placeholder="Project Requirements"></textarea>' +
        '<input type="file" name="attachment" />' +
        '<input type="hidden" name="tenantId" value="' +
        miniDossier.tenantId +
        '" />' +
        '<button class="rfq-btn" type="submit">Send Technical RFQ</button>' +
        "</form>" +
        '<button class="orb" aria-label="FloatingConsultOrb" type="button">Chat</button>' +
        "<script>" +
        'document.getElementById("rfq").addEventListener("submit", async (e) => {' +
        "  e.preventDefault();" +
        "  const fd = new FormData(e.currentTarget);" +
        '  await fetch("' +
        base +
        '/api/inquiries", { method: "POST", body: fd });' +
        "});" +
        "</script></main></body></html>";

      const aboutHtml =
        commonHead +
        "<body><main><h1>About Factory</h1>" +
        '<p class="about-overlap" style="margin-top:660px;font-size:16px;line-height:24px;color:#0f172a">' +
        "Direct industrial instrumentation manufacturer supplying calibrated transmitters, flowmeters, and OEM stainless sensor assemblies to petrochemical and cleanroom integrators worldwide." +
        "</p></main>" +
        '<button class="orb" aria-label="FloatingConsultOrb" type="button">Chat</button>' +
        "</body></html>";

      const pages: Record<string, string> = {
        en: homeHtml,
        "en/about": aboutHtml,
        "en/contact": contactHtml,
        [`en/categories/${categorySlug}`]: categoryHtml,
        [`en/products/${productSlug}`]: productHtml,
      };
      for (const [rel, content] of Object.entries(pages)) {
        mkdirSync(join(siteRoot, rel), { recursive: true });
        writeFileSync(join(siteRoot, rel, "index.html"), content, "utf8");
      }
      writeFileSync(join(siteRoot, "sitemap.xml"), buildForgeSeoFiles(miniDossier).sitemapXml, "utf8");

      const report = await inspectForgeExport({ dir: siteRoot, dossier: miniDossier, base });

      // 1. multipart/form-data 发往 ${base}/api/inquiries 必须成功提交，零误报 400
      expect(report.submissions).toBe(2);
      expect(report.issues.some((i) => i.includes("询盘模拟提交失败"))).toBe(false);

      // 2. Hero 独立产品展台 1:1 PNG 在 4:3 cover 裁切必须被检出；工厂背景与分类页场景横幅零误报
      expect(report.issues.some((i) => i.includes("PT-601 Hero Cutout") && i.includes("object-fit: cover 裁切"))).toBe(
        true
      );
      expect(report.issues.some((i) => i.includes("Category Workshop Scene"))).toBe(false);
      expect(report.issues.some((i) => i.includes("Factory"))).toBe(false);

      // 3. 375px 移动端顶栏过高、右缘汉堡裁切以及悬浮球遮挡正文与输入框均被检出
      expect(report.issues.some((i) => i.includes("移动端顶部导航栏过高"))).toBe(true);
      expect(report.issues.some((i) => i.includes("移动端顶部导航栏交互元素右缘裁切"))).toBe(true);
      expect(report.issues.some((i) => i.includes("遮挡正文内容"))).toBe(true);
      expect(report.issues.some((i) => i.includes("遮挡表单输入框"))).toBe(true);

      // 4. 桌面端捕获首屏下方产品网格 + 首个分类页，总截图数 <= 8
      expect(report.images.length).toBe(8);
      expect(report.captures.some((c) => c.width === 1440 && c.route.endsWith("#below-fold"))).toBe(true);
      expect(
        report.captures.some((c) => c.width === 1440 && c.route.includes(`/categories/${categorySlug}`))
      ).toBe(true);

      // 5. 修复顶栏高度、汉堡位置、产品 contain 与安全留白后，四类缺陷全部清零
      const fixedHead = commonHead
        .replace("header{height:140px", "header{height:64px")
        .replace("left:342px;top:84px", "left:315px;top:10px")
        .replace(".hero-product-stage img{width:320px;height:240px;object-fit:cover", ".hero-product-stage img{width:320px;height:240px;object-fit:contain");
      const fixedHome = homeHtml
        .replace(commonHead, fixedHead)
        .replace('class="overlap-copy"', 'style="margin-top:16px;padding-right:84px;max-width:260px"');
      const fixedContact = contactHtml
        .replace(commonHead, fixedHead)
        .replace('style="margin-top:560px"', 'style="margin-top:16px;padding-bottom:120px"');
      const fixedAbout = aboutHtml
        .replace(commonHead, fixedHead)
        .replace('style="margin-top:660px;', 'style="margin-top:16px;');
      writeFileSync(join(siteRoot, "en/index.html"), fixedHome, "utf8");
      writeFileSync(join(siteRoot, "en/about/index.html"), fixedAbout, "utf8");
      writeFileSync(join(siteRoot, "en/contact/index.html"), fixedContact, "utf8");
      writeFileSync(join(siteRoot, `en/categories/${categorySlug}/index.html`), categoryHtml.replace(commonHead, fixedHead), "utf8");
      writeFileSync(join(siteRoot, `en/products/${productSlug}/index.html`), productHtml.replace(commonHead, fixedHead), "utf8");

      const cleanReport = await inspectForgeExport({ dir: siteRoot, dossier: miniDossier, base });
      expect(cleanReport.submissions).toBe(2);
      expect(cleanReport.issues.some((i) => i.includes("object-fit: cover 裁切"))).toBe(false);
      expect(cleanReport.issues.some((i) => i.includes("移动端顶部导航栏"))).toBe(false);
      expect(cleanReport.issues.some((i) => i.includes("移动端悬浮组件"))).toBe(false);
      expect(cleanReport.issues.some((i) => i.includes("询盘模拟提交失败"))).toBe(false);
    }, 90_000);
  }
);
