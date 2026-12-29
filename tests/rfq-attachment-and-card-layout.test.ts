import { afterEach, describe, expect, it, vi } from "vitest";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import type { NextRequest } from "next/server";
import {
  SiteGeneratorEngine,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import { BlockRenderer, type StorefrontBlock } from "@siteforge/storefront-ui";
import {
  CaseStudyDossierClient,
  RFQ_ATTACHMENT_ACCEPT,
  RFQ_ATTACHMENT_MAX_BYTES,
  RfqFormClient,
  resolveIntentRequestType,
  resolveRfqSubmitLabel,
  validateClientAttachment,
} from "../packages/storefront-ui/src/RfqFormClient";
import {
  INQUIRY_ATTACHMENT_MAX_BYTES,
  handleInquiry,
  sanitizeAttachmentFileName,
  validateInquiryAttachment,
} from "../apps/platform/src/lib/handle-inquiry";
import { componentsFixture } from "./fixtures/components";
import { reviewedCatalogueFixture } from "./fixtures/apparel";

const root = process.cwd();
const platformRequire = createRequire(join(root, "apps/platform/package.json"));
const { renderToStaticMarkup } = platformRequire("react-dom/server") as {
  renderToStaticMarkup: (element: unknown) => string;
};
const { createElement } = platformRequire("react") as {
  createElement: (
    type: unknown,
    props?: Record<string, unknown> | null,
    ...children: unknown[]
  ) => unknown;
};

const tempDirs: string[] = [];

/** 创建带已发布站点数据的隔离临时工作区，验证 handleInquiry 落盘与租户边界。 */
function createIsolatedInquiryWorkspace() {
  const engine = new SiteGeneratorEngine();
  const sample = reviewedCatalogueFixture(componentsFixture());
  tempDirs.push(sample.root);
  const site = engine.compileSiteManifest(sample.dossier, sample.blueprint);

  const tempRoot = mkdtempSync(join(tmpdir(), "sf-rfq-attach-"));
  tempDirs.push(tempRoot);
  const paths = resolveTenantWorkspacePaths(tempRoot, site.tenantId);
  mkdirSync(paths.dossierDir, { recursive: true });
  mkdirSync(join(paths.siteDir, "src", "data"), { recursive: true });
  writeFileSync(paths.siteCompiledJsonFile, JSON.stringify(site), "utf-8");

  vi.spyOn(process, "cwd").mockReturnValue(tempRoot);
  vi.stubEnv("SITEFORGE_ROOT", tempRoot);

  return { tempRoot, paths, site };
}

/** 构造携带表单字段与可选附件的 multipart/form-data 请求。 */
function buildMultipartRequest(
  fields: Record<string, string>,
  attachment?: { name: string; type: string; content: Uint8Array | string }
): NextRequest {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.append(key, value);
  }
  if (attachment) {
    const file = new File([attachment.content], attachment.name, {
      type: attachment.type,
    });
    formData.append("attachment", file);
  }
  return new Request("http://localhost:3111/api/inquiries", {
    method: "POST",
    body: formData,
  }) as NextRequest;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("BlockRenderer 产品卡片 subgrid 修复与 Hero/资源/移动端合规", () => {
  it("产品卡片使用显式 .sf-card-media-box 包裹 <picture>，禁止 display:contents 破坏 subgrid", () => {
    const blocks: StorefrontBlock[] = [
      {
        blockId: "home-en-showcase",
        blockType: "ProductShowcaseGridBlock",
        presentation: { columns: "4", mediaRatio: "4:3" },
        props: {
          heading: "Core Transmitter Lineup",
          products: [
            {
              slug: "pt-601",
              sku: "PT-601",
              categoryName: "Pressure Transmitters",
              name: "PT-601 Monocrystalline Silicon Pressure Transmitter",
              summary:
                "0.075% F.S accuracy with 100:1 turndown ratio for petrochemical and steam lines.",
              href: "/en/products/pt-601",
              image: {
                src: "/media/pt-601.png",
                alt: "PT-601 Pressure Transmitter",
                width: 1538,
                height: 2072,
                mediaRole: "cutout",
                layoutFallback: "fit",
                isIllustration: true,
                responsive: {
                  desktop: {
                    src: "/media/derived/pt-601-desktop.webp",
                    width: 668,
                    height: 900,
                    format: "webp",
                  },
                  mobile: {
                    src: "/media/derived/pt-601-mobile.webp",
                    width: 720,
                    height: 720,
                    format: "webp",
                  },
                },
              },
              keyFacts: [
                { label: "Range", value: "6 kPa–10 MPa" },
                { label: "Accuracy", value: "±0.075% F.S" },
              ],
              tags: ["Chemical Pipelines"],
            },
            {
              slug: "pt-602",
              sku: "PT-602",
              categoryName: "Pressure Transmitters",
              name: "PT-602 Flush Diaphragm Transmitter",
              summary: "Anti-clogging flush diaphragm for viscous slurry media.",
              href: "/en/products/pt-602",
              keyFacts: [{ label: "Protection", value: "IP65 / ExdIICT6Gb" }],
              tags: ["Food & Beverage"],
            },
          ],
        },
      },
    ];

    const html = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks,
        locale: "en",
        tenantId: "huanyu-sensing",
      })
    );

    expect(html).toContain('class="sf-card-media-box"');
    expect(html).toContain('data-media-role="cutout"');
    expect(html).toContain('<picture class="sf-responsive-picture">');
    expect(html).not.toMatch(/display:\s*contents/i);
    expect(html).toContain('class="sf-product-head"');
    expect(html).toContain('class="sf-product-body"');
    expect(html).toContain('class="sf-product-foot"');
    expect(html).toContain("View Specifications");
    expect(html).toContain("+ Compare");
    expect(html).toContain("+ Add to RFQ");
  });

  it("资源下载区支持直达下载、资料分流与 Become a Reseller (?intent=reseller) 入口且前台零 antd 污染", () => {
    const blocks: StorefrontBlock[] = [
      {
        blockId: "home-en-resources",
        blockType: "ResourceDownloadsBlock",
        props: {
          heading: "Technical Downloads & Compliance",
          items: [
            {
              id: "iso-9001",
              title: "ISO 9001:2015 Certificate",
              category: "certificate",
              format: "PDF",
              sizeLabel: "1.2 MB",
              href: "/media/iso-9001.pdf",
              verifiedSource: "dossier:company",
            },
            {
              id: "cad-pack",
              title: "Full 3D STEP Package",
              category: "cad",
              format: "STEP",
              href: "/en/contact#rfq",
              verifiedSource: "dossier:cad",
            },
          ],
        },
      },
    ];

    const html = renderToStaticMarkup(
      createElement(BlockRenderer, { blocks, locale: "en", tenantId: "demo-co" })
    );

    expect(html).toContain('href="/media/iso-9001.pdf"');
    expect(html).toContain("download=");
    expect(html).toContain("/en/contact?intent=datasheet#rfq");
    expect(html).toContain("/en/contact?intent=reseller#rfq");
    expect(html).toContain("Become a Reseller");

    const blockSrc = readFileSync(
      join(root, "packages/storefront-ui/src/BlockRenderer.tsx"),
      "utf-8"
    );
    const rfqSrc = readFileSync(
      join(root, "packages/storefront-ui/src/RfqFormClient.tsx"),
      "utf-8"
    );
    expect(blockSrc).not.toMatch(/from\s+["']antd|@ant-design/);
    expect(rfqSrc).not.toMatch(/from\s+["']antd|@ant-design/);

    const css = readFileSync(
      join(root, "packages/storefront-ui/src/storefront.css"),
      "utf-8"
    );
    expect(css).toContain(".sf-card-media-box");
    expect(css).toContain(".sf-product-card > .sf-product-head");
    expect(css).toContain('.sf-hero[data-overlay="frosted-card"]');
    expect(css).toContain("@media (max-width: 768px)");
    expect(css).toContain("min-block-size: 44px");
    expect(css).toContain("min-inline-size: 44px");
  });

  it("首屏 Banner 极简 4 要素无分类芯片叠压，42%/58% 定向渐变与无框指标条齐全且分类入口完整保留在选型中心", () => {
    const blocks: StorefrontBlock[] = [
      {
        blockId: "home-en-hero",
        blockType: "HeroMetricsBlock",
        presentation: { variant: "industrial-spec" },
        props: {
          badge: "API 6D & ISO 9001 DIRECT FACTORY",
          headline: "Precision Industrial Valves for Severe Service",
          subheadline: "API 6D and ASME B16.34 forged & cast valves with 100% hydrostatic test traceability.",
          primaryCtaLabel: "Request Engineering Quote",
          primaryCtaHref: "/en/contact#rfq",
          secondaryCtaLabel: "Browse Product Series",
          secondaryCtaHref: "#catalog",
          collectionLinks: [
            { label: "Ball Valves", href: "/en/categories/ball-valves", count: 8 },
            { label: "Control Valves", href: "/en/categories/control-valves", count: 6 },
            { label: "Gate Valves", href: "/en/categories/gate-valves", count: 5 },
          ],
          slides: [
            {
              id: "slide-1",
              eyebrow: "API 6D DIRECT FACTORY",
              headline: "Precision Industrial Valves for Severe Service",
              subheadline: "Zero-leakage severe-service flow control engineered for oil, gas & petrochemical lines.",
              ctaLabel: "Explore Products",
              ctaHref: "#catalog",
              image: {
                src: "/media/hero-plant.jpg",
                alt: "Valve CNC machining workshop",
                width: 1600,
                height: 900,
              },
            },
            {
              id: "slide-2",
              eyebrow: "QUALITY TRACEABILITY",
              headline: "100% Hydrostatic & Fugitive Emission Tested",
              subheadline: "Every valve ships with EN 10204 3.1 mill test certificates.",
              ctaLabel: "Quality Standards",
              ctaHref: "/en/about",
              image: {
                src: "/media/hero-test.jpg",
                alt: "Hydrostatic test bench",
                width: 1600,
                height: 900,
              },
            },
          ],
          metrics: [
            { label: "Export Countries", value: "38+", unit: "Countries" },
            { label: "Hydrostatic Inspection", value: "100%", unit: "Batch Tested" },
            { label: "Pressure Rating", value: "Class 150–2500" },
            { label: "Standard Lead Time", value: "15–25", unit: "Days" },
          ],
        },
      },
      {
        blockId: "home-en-showcase",
        blockType: "ProductShowcaseGridBlock",
        presentation: { columns: "3", mediaRatio: "4:3" },
        props: {
          eyebrow: "PRODUCT SELECTION CENTER",
          heading: "Engineered Valve Lineup",
          products: [
            {
              slug: "vc-bv-100",
              sku: "VC-BV-100",
              categoryName: "Ball Valves",
              name: "Trunnion Mounted Forged Ball Valve",
              summary: "Double block and bleed API 6D forged trunnion ball valve for high-pressure pipelines.",
              href: "/en/products/vc-bv-100",
              image: {
                src: "/media/bv-100.jpg",
                alt: "Trunnion ball valve",
                width: 1200,
                height: 900,
                mediaRole: "cutout",
              },
              keyFacts: [
                { label: "Size Range", value: "DN50–DN600" },
                { label: "Pressure", value: "Class 150–1500" },
                { label: "Body", value: "A105 / F316" },
                { label: "Extra Spec", value: "Should be capped to 3 rows" },
              ],
              tags: ["API 6D"],
            },
            {
              slug: "vc-cv-200",
              sku: "VC-CV-200",
              categoryName: "Control Valves",
              name: "Single-Seat Pneumatic Control Valve",
              summary: "High-precision flow modulation with Class IV–VI shutoff for steam and chemical media.",
              href: "/en/products/vc-cv-200",
              image: {
                src: "/media/cv-200.jpg",
                alt: "Control valve",
                width: 1200,
                height: 900,
              },
              keyFacts: [
                { label: "Leakage", value: "ANSI Class VI" },
                { label: "Temp", value: "-46°C to 425°C" },
              ],
              tags: ["Control"],
            },
            {
              slug: "vc-gv-300",
              sku: "VC-GV-300",
              categoryName: "Gate Valves",
              name: "Bolted Bonnet Wedge Gate Valve",
              summary: "OS&Y bolted bonnet wedge gate valve compliant with API 600.",
              href: "/en/products/vc-gv-300",
              image: {
                src: "/media/gv-300.jpg",
                alt: "Gate valve",
                width: 1200,
                height: 900,
              },
              keyFacts: [
                { label: "Standard", value: "API 600" },
                { label: "Trim", value: "Stellite 6" },
              ],
              tags: ["API 600"],
            },
          ],
        },
      },
    ];

    const html = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks,
        locale: "en",
        tenantId: "valvcore-std",
        pageType: "home",
        heroVariant: "industrial-spec",
        heroCarousel: true,
      })
    );

    // Hero 内不再堆砌带框分类芯片，暂停按钮已移至右下角非干扰位，并输出无框 4 栏数字条
    expect(html).not.toContain("sf-carousel-quicklinks");
    expect(html).toContain("sf-carousel-pause is-corner");
    expect(html).toContain('class="sf-metrics-grid sf-metrics-strip"');
    expect(html).toContain('data-metric-count="4"');

    // 选型中心保留左标题 + 右内联搜索栏 + 全部 3 个分类直达入口（零断链）且规格行精简至最多 3 行
    expect(html).toContain('class="sf-showcase-top has-search"');
    expect(html).toContain("sf-range-toolbar--inline");
    expect(html).toContain('class="sf-sibling-categories"');
    expect(html).toContain('href="/en/categories/ball-valves"');
    expect(html).toContain('href="/en/categories/control-valves"');
    expect(html).toContain('href="/en/categories/gate-valves"');
    expect(html).toContain('class="sf-cat-count-badge"');
    expect(html).toContain("DN50–DN600");
    const firstFactsHtml = html.match(/<dl class="sf-product-facts">[\s\S]*?<\/dl>/)?.[0] ?? "";
    expect(firstFactsHtml).toContain("DN50–DN600");
    expect(firstFactsHtml).not.toContain("Should be capped to 3 rows");

    // 中文站点自动本地化共享英文指标单位且不改动数值事实
    const zhHeroHtml = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks: [blocks[0]],
        locale: "zh",
        tenantId: "valvcore-std",
        pageType: "home",
        heroVariant: "industrial-spec",
        heroCarousel: true,
      })
    );
    expect(zhHeroHtml).toContain("38+");
    expect(zhHeroHtml).toContain("个国家/地区");
    expect(zhHeroHtml).toContain("批次全检");
    expect(zhHeroHtml).toContain("15–25");
    expect(zhHeroHtml).toContain("天");
    expect(zhHeroHtml).not.toContain("Batch Tested");

    const css = readFileSync(
      join(root, "packages/storefront-ui/src/storefront.css"),
      "utf-8"
    );
    expect(css).toContain(
      "rgba(8, 27, 39, 0.92) 0%"
    );
    expect(css).toContain("rgba(8, 27, 39, 0.08) 100%");
    expect(css).toContain("@media (min-width: 641px)");
    expect(css).toContain("grid-template-columns: 108px minmax(0, 1fr)");
    expect(css).toMatch(
      /\.sf-carousel-arrow,\s*\.sf-carousel-pause\.is-corner\s*\{\s*inline-size:\s*44px;\s*block-size:\s*44px;/
    );
    expect(css).toContain(".sf-metrics-grid.sf-metrics-strip");
  });

  it("CaseStudiesBlock 渲染 Master-Detail 主从案例柜（保 SSR/SEO 全量内容）且 ProcessTimelineBlock 升级无框编号步骤", () => {
    const blocks: StorefrontBlock[] = [
      {
        blockId: "home-en-cases",
        blockType: "CaseStudiesBlock",
        props: {
          heading: "Proven Global Installations",
          items: [
            {
              id: "case-lng",
              title: "LNG Receiving Terminal Cryogenic Isolation",
              industry: "LNG & Cryogenic",
              summary: "Delivered 48 extended-bonnet cryogenic ball valves tested to BS 6364.",
              outcome: "Zero seat leakage across 18 months of continuous -196°C operation.",
              metrics: [
                { label: "Test Temp", value: "-196°C" },
                { label: "Delivered", value: "48 Sets" },
              ],
              image: {
                src: "/media/case-lng.jpg",
                alt: "LNG terminal pipeline",
                width: 1200,
                height: 750,
              },
              href: "/en/products/vc-bv-100",
              verifiedSource: "cases.md#L1",
            },
            {
              id: "case-refinery",
              title: "Hydrocracker High-Pressure Control Loop",
              industry: "Petrochemical",
              summary: "Supplied Class 1500 cage-guided control valves with anti-cavitation trim.",
              outcome: "Reduced valve noise by 14 dBA and doubled trim service interval.",
              metrics: [{ label: "Noise Drop", value: "-14 dBA" }],
              image: {
                src: "/media/case-refinery.jpg",
                alt: "Refinery unit",
                width: 1200,
                height: 750,
              },
              href: "/en/products/vc-cv-200",
              verifiedSource: "cases.md#L8",
            },
          ],
        },
      },
      {
        blockId: "home-en-process",
        blockType: "ProcessTimelineBlock",
        presentation: { variant: "connected-rail" },
        props: {
          heading: "OEM Engineering & Quality Workflow",
          steps: [
            {
              stepNumber: "1",
              title: "Application Sizing & Cv Review",
              description: "Verify pressure drop, cavitation margin, and NACE material specs.",
            },
            {
              stepNumber: "2",
              title: "5-Axis CNC & NDT Inspection",
              description: "Full PMI, UT/RT casting checks, and precision seat lapping.",
            },
            {
              stepNumber: "3",
              title: "API 598 Hydrostatic & 3.1 Certification",
              description: "100% shell and seat pressure testing with EN 10204 3.1 dossier.",
            },
          ],
        },
      },
    ];

    const html = renderToStaticMarkup(
      createElement(BlockRenderer, {
        blocks,
        locale: "en",
        tenantId: "valvcore-std",
        pageType: "home",
      })
    );

    // Master-Detail 主从案例柜结构：左主展示区首条可见 + 次条 hidden 保 SSR/SEO + 右深海蓝 01/02 切换栏
    expect(html).toContain("sf-cases-section--dossier");
    expect(html).toContain('class="sf-dossier-cabinet"');
    expect(html).toContain("PROJECT DOSSIERS");
    expect(html).toContain("01 / 02");
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain("LNG Receiving Terminal Cryogenic Isolation");
    expect(html).toContain("Hydrocracker High-Pressure Control Loop");
    expect(html).toMatch(/role="tabpanel"[^>]*hidden/);

    // 中文 Master-Detail 案例柜独立验证
    const zhDossierHtml = renderToStaticMarkup(
      createElement(CaseStudyDossierClient, {
        locale: "zh",
        outcomeLabel: "实测交付成效",
        detailCtaLabel: "查看关联型号",
        items: [
          {
            id: "zh-1",
            title: "煤化工高压切断阀组改造",
            industry: "煤化工",
            summary: "批量交付 36 台高压金属硬密封球阀。",
            outcome: "连续运行 24 个月零内漏。",
          },
          {
            id: "zh-2",
            title: "电厂主蒸汽调节系统",
            industry: "电力能源",
            summary: "配套高温高压套筒调节阀。",
            outcome: "调节精度提升 30%。",
          },
        ],
      })
    );
    expect(zhDossierHtml).toContain("核验工程档案");
    expect(zhDossierHtml).toContain("01 / 02");

    // ProcessTimelineBlock 无框顶线编号步骤与 01/02/03 补零序号
    expect(html).toContain("sf-process-section--frameless");
    expect(html).toContain(">01<");
    expect(html).toContain(">02<");
    expect(html).toContain(">03<");

    const css = readFileSync(
      join(root, "packages/storefront-ui/src/storefront.css"),
      "utf-8"
    );
    expect(css).toContain(".sf-dossier-cabinet");
    expect(css).toContain(".sf-dossier-rail-head");
    expect(css).toContain(".sf-process-section.sf-process-section--frameless .sf-process-step");
    expect(css).toContain(".sf-process-section.sf-process-section--frameless .sf-process-num");
  });
});

describe("RfqFormClient 轻量分流、图纸附件字段与行动导向 CTA", () => {
  it("SSR 输出 reseller-distributor 分流项、图纸附件输入域与行动导向提交文案（三语）", () => {
    const enHtml = renderToStaticMarkup(
      createElement(RfqFormClient, {
        headingId: "rfq-en",
        tenantId: "demo-co",
        locale: "en",
        submitEndpoint: "/api/inquiries",
      })
    );
    expect(enHtml).toContain('value="reseller-distributor"');
    expect(enHtml).toContain("Become a Reseller / Distributor");
    expect(enHtml).toContain('name="attachment"');
    expect(enHtml).toContain(`accept="${RFQ_ATTACHMENT_ACCEPT}"`);
    expect(enHtml).toContain("Get Engineering Quote");
    expect(enHtml).not.toContain(">Submit Inquiry<");

    const zhHtml = renderToStaticMarkup(
      createElement(RfqFormClient, {
        headingId: "rfq-zh",
        tenantId: "demo-co",
        locale: "zh",
        submitEndpoint: "/api/inquiries",
      })
    );
    expect(zhHtml).toContain("成为代理商 / 区域经销合作");
    expect(zhHtml).toContain("获取工程报价单");
    expect(zhHtml).not.toContain(">提交在线询盘<");

    const viHtml = renderToStaticMarkup(
      createElement(RfqFormClient, {
        headingId: "rfq-vi",
        tenantId: "demo-co",
        locale: "vi",
        submitEndpoint: "/api/inquiries",
      })
    );
    expect(viHtml).toContain("Trở thành Đại lý / Nhà phân phối");
    expect(viHtml).toContain("Nhận báo giá kỹ thuật");
  });

  it("支持 ?intent= 查询参数映射、行动导向 CTA 动态切换与客户端附件前置校验", () => {
    expect(resolveIntentRequestType("reseller")).toBe("reseller-distributor");
    expect(resolveIntentRequestType("sample")).toBe("parts-support");
    expect(resolveIntentRequestType("quote")).toBe("selection-quotation");
    expect(resolveIntentRequestType("datasheet")).toBe("documents-datasheets");
    expect(resolveIntentRequestType("oem")).toBe("oem-odm-project");
    expect(resolveIntentRequestType("unknown")).toBeNull();

    expect(resolveRfqSubmitLabel("en", "selection-quotation", "Submit Inquiry")).toBe(
      "Get Engineering Quote"
    );
    expect(resolveRfqSubmitLabel("en", "selection-quotation", "Send Engineering RFQ")).toBe(
      "Send Engineering RFQ"
    );
    expect(resolveRfqSubmitLabel("en", "reseller-distributor", "Send Engineering RFQ")).toBe(
      "Apply as Distributor"
    );
    expect(resolveRfqSubmitLabel("en", "parts-support")).toBe("Request Sample & Quote");
    expect(resolveRfqSubmitLabel("en", "documents-datasheets")).toBe(
      "Request Technical Package"
    );
    expect(resolveRfqSubmitLabel("zh", "reseller-distributor")).toBe(
      "提交区域代理商合作申请"
    );
    expect(resolveRfqSubmitLabel("vi", "reseller-distributor")).toBe(
      "Đăng ký làm Đại lý phân phối"
    );

    expect(validateClientAttachment({ name: "housing.step", size: 2048 })).toBeNull();
    expect(validateClientAttachment({ name: "bom.pdf", size: RFQ_ATTACHMENT_MAX_BYTES })).toBeNull();
    expect(
      validateClientAttachment({ name: "too-big.pdf", size: RFQ_ATTACHMENT_MAX_BYTES + 1 })
    ).toBe("too-large");
    expect(validateClientAttachment({ name: "payload.svg", size: 256 })).toBe("invalid-type");
    expect(validateClientAttachment({ name: "empty.pdf", size: 0 })).toBe("empty");
  });
});

describe("handleInquiry 服务端 JSON 兼容、multipart 图纸附件安全校验与分流记录", () => {
  it("向后兼容 application/json 并正确记录 reseller-distributor 分流类型", async () => {
    const { paths, site } = createIsolatedInquiryWorkspace();
    const req = new Request("http://localhost:3111/api/inquiries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: site.tenantId,
        locale: "en",
        requestType: "reseller-distributor",
        fullName: "Elena Vance · Nordics Industrial AB",
        email: "elena@nordics-industrial.example",
        quantity: "Annual stocking agreement",
        requirements:
          "Interested in exclusive regional distribution across Sweden and Norway with annual stocking commitment.",
      }),
    }) as NextRequest;

    const res = await handleInquiry(req);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { ok: boolean; id: string };
    expect(data.ok).toBe(true);
    expect(data.id).toBeTruthy();

    const saved = JSON.parse(readFileSync(paths.inquiriesFile, "utf-8").trim()) as Record<
      string,
      unknown
    >;
    expect(saved.requestType).toBe("reseller-distributor");
    expect(saved.attachment).toBeUndefined();
  });

  it("支持 multipart/form-data 合法 PDF 附件安全落盘并去路径穿越，且绝不泄露绝对服务器路径", async () => {
    const { tempRoot, paths, site } = createIsolatedInquiryWorkspace();
    const pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n", "utf-8");

    const req = buildMultipartRequest(
      {
        tenantId: site.tenantId,
        locale: "en",
        requestType: "reseller-distributor",
        fullName: "Marcus Weber · Alpine Controls GmbH",
        email: "marcus@alpine-controls.example",
        requirements:
          "Attaching distributor profile and engineering specification sheet for Q3 regional launch.",
      },
      {
        name: "../../etc/Valve Drawing (Rev 2).PDF",
        type: "application/pdf",
        content: pdfBytes,
      }
    );

    const res = await handleInquiry(req);
    expect(res.status).toBe(200);
    const rawResponseText = await res.text();
    expect(rawResponseText).not.toContain(tempRoot);
    expect(rawResponseText).not.toContain("relativePath");

    const data = JSON.parse(rawResponseText) as {
      ok: boolean;
      id: string;
      attachment: { fileName: string; mimeType: string; sizeBytes: number };
    };
    expect(data.ok).toBe(true);
    expect(data.attachment).toEqual({
      fileName: "Valve_Drawing_Rev_2.pdf",
      mimeType: "application/pdf",
      sizeBytes: pdfBytes.length,
    });

    const saved = JSON.parse(readFileSync(paths.inquiriesFile, "utf-8").trim()) as {
      id: string;
      requestType: string;
      attachment: {
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        relativePath: string;
      };
    };
    expect(saved.requestType).toBe("reseller-distributor");
    expect(saved.attachment.fileName).toBe("Valve_Drawing_Rev_2.pdf");
    expect(saved.attachment.mimeType).toBe("application/pdf");
    expect(saved.attachment.sizeBytes).toBe(pdfBytes.length);
    expect(isAbsolute(saved.attachment.relativePath)).toBe(false);
    expect(saved.attachment.relativePath).toContain(`attachments/${saved.id}/Valve_Drawing_Rev_2.pdf`);
    expect(saved.attachment.relativePath).not.toContain("..");

    const diskFile = join(tempRoot, saved.attachment.relativePath);
    expect(existsSync(diskFile)).toBe(true);
    expect(readFileSync(diskFile).equals(pdfBytes)).toBe(true);
  });

  it("拦截非法扩展名（.svg/.html/.exe/.js）、伪装 Magic Bytes 与超 10MB 附件，不落盘不写 JSONL", async () => {
    const { paths, site } = createIsolatedInquiryWorkspace();
    const baseFields = {
      tenantId: site.tenantId,
      locale: "en",
      fullName: "Security QA",
      email: "sec@buyer.example",
      requirements: "Testing strict attachment validation for malicious uploads.",
    };

    const maliciousCases: Array<{
      label: string;
      name: string;
      type: string;
      content: Uint8Array | string;
    }> = [
      {
        label: "SVG XSS",
        name: "diagram.svg",
        type: "image/svg+xml",
        content: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
      },
      {
        label: "HTML file",
        name: "spec.html",
        type: "text/html",
        content: "<!doctype html><html><body><script>alert(1)</script></body></html>",
      },
      {
        label: "Windows EXE",
        name: "viewer.exe",
        type: "application/octet-stream",
        content: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]),
      },
      {
        label: "JavaScript file",
        name: "script.js",
        type: "application/javascript",
        content: "console.log('evil');",
      },
      {
        label: "SVG disguised as PDF",
        name: "fake.pdf",
        type: "application/pdf",
        content: "<svg><script>alert(1)</script></svg>",
      },
      {
        label: "EXE disguised as CSV",
        name: "bom.csv",
        type: "text/csv",
        content: Buffer.from([0x4d, 0x5a, 0x50, 0x00, 0x02, 0x00]),
      },
      {
        label: "Oversized PDF (> 10MB)",
        name: "huge.pdf",
        type: "application/pdf",
        content: Buffer.concat([
          Buffer.from("%PDF-1.4\n", "ascii"),
          Buffer.alloc(INQUIRY_ATTACHMENT_MAX_BYTES + 16, 0x20),
        ]),
      },
    ];

    for (const tc of maliciousCases) {
      const res = await handleInquiry(
        buildMultipartRequest(baseFields, {
          name: tc.name,
          type: tc.type,
          content: tc.content,
        })
      );
      expect(res.status, `Expected 400 for ${tc.label}`).toBe(400);
    }

    expect(existsSync(paths.inquiriesFile)).toBe(false);
    expect(existsSync(join(paths.inquiriesDir, "attachments"))).toBe(false);

    // 校验合法 STEP 与文件名路径穿越清洗辅助函数
    expect(sanitizeAttachmentFileName("..\\..\\foo\\bar/part-01.step")).toEqual({
      safeName: "part-01.step",
      extension: ".step",
    });
    expect(sanitizeAttachmentFileName("evil.svg")).toBeNull();
    expect(
      validateInquiryAttachment(
        "bracket.step",
        "model/step",
        Buffer.from("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n")
      ).ok
    ).toBe(true);
  });

  it("蜜罐 company_website_fax 命中时直接过滤，既不写 JSONL 也不落盘附件", async () => {
    const { paths, site } = createIsolatedInquiryWorkspace();
    const pdfBytes = Buffer.from("%PDF-1.4\n%%EOF\n", "utf-8");

    const req = buildMultipartRequest(
      {
        tenantId: site.tenantId,
        locale: "en",
        company_website_fax: "spam-bot-trap",
        fullName: "Spam Bot",
        email: "bot@spam.example",
        requirements: "Automated spam inquiry carrying an attachment.",
      },
      {
        name: "spam.pdf",
        type: "application/pdf",
        content: pdfBytes,
      }
    );

    const res = await handleInquiry(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, filtered: true });
    expect(existsSync(paths.inquiriesFile)).toBe(false);
    expect(existsSync(join(paths.inquiriesDir, "attachments"))).toBe(false);
  });
});
