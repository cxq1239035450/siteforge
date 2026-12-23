import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { NextRequest } from "next/server";
import { EnterpriseDossierSchema, TemplateBlueprintSchema } from "@siteforge/contracts";
import { SiteGeneratorEngine, browserVerified, checkDelivery, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { POST } from "../apps/platform/src/app/api/inquiries/route";
import { queryTenantInquiries } from "../apps/platform/src/lib/admin-service";
import { applyDeterministicSkillRefinement, evaluateSiteQuality } from "../apps/platform/src/lib/site-designer-skill";

import { reviewedApparelFixture } from "./fixtures/apparel";
const tempCatalogues: string[] = [];
const root = process.cwd();
const engine = new SiteGeneratorEngine();
/** xg 为本地客户资料，不随仓库提交；干净检出时跳过依赖它的用例。 */
const hasXg = existsSync(resolveTenantWorkspacePaths(root, "xg").dossierFile);

/** 在内存里重新编译送审目录，绝不修改工作区资料或真实询盘。 */
function fixture(slug: string) {
  if (slug === "nuoxi-preview" && !existsSync(resolveTenantWorkspacePaths(root, slug).dossierFile)) {
    const sample = reviewedApparelFixture();
    tempCatalogues.push(sample.root);
    return { ...sample, site: engine.compileSiteManifest(sample.dossier, sample.blueprint) };
  }
  const paths = resolveTenantWorkspacePaths(root, slug);
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(paths.dossierFile, "utf8")));
  const blueprint = TemplateBlueprintSchema.parse(JSON.parse(readFileSync(paths.blueprintFile, "utf8")));
  const site = engine.compileSiteManifest(dossier, blueprint);
  return { paths, dossier, blueprint, site };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempCatalogues.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("原件与交付阻断", () => {
  it("7 款足球服逐款对应，瑜伽类没有误配厂房；不凭 HY 或 31 前缀猜鞋类", () => {
    const { dossier, blueprint } = fixture("nuoxi-preview");
    expect(dossier.products).toHaveLength(37);
    for (const p of dossier.products.slice(0, 7)) {
      expect(p.categorySlug).not.toContain("footwear");
      expect(p.mediaAssets[0].verifiedSource).toContain("#p2@" + p.sku);
      expect(p.specs).toEqual([]);
      expect(p.reviewNote).toBeTruthy();
    }
    const yoga = dossier.products.filter((p) => p.categorySlug === "yoga-fitness-wear");
    expect(yoga).toHaveLength(6);
    expect(yoga.flatMap((p) => p.mediaAssets)).toEqual([]);
    dossier.products = dossier.products.slice(0, 7).map((p) => ({
      ...p, names: { en: p.sku!, zh: p.sku! }, summaries: {}, attributes: [], reviewNote: undefined,
    }));
    dossier.categories = [{ ...dossier.categories[0], slug: "core-equipment" }];
    applyDeterministicSkillRefinement({ dossier, blueprint });
    expect(dossier.products.every((p) => p.categorySlug === "catalog" && p.reviewNote)).toBe(true);
  });

  it("错类、错图、误写鞋底、参数被改均无法通过，重编同一份错误数据也无效", () => {
    const { dossier, blueprint, paths } = fixture("nuoxi-preview");
    const first = dossier.products[0];
    first.categorySlug = "athletic-footwear";
    first.mediaAssets = [dossier.factoryMedia![0]];
    first.summaries.en = "Cushioned lifestyle sneaker";
    first.attributes![0].value.zh = "鞋底定制";
    const site = engine.compileSiteManifest(dossier, blueprint);
    const result = evaluateSiteQuality({ dossier, blueprint, site, workspaceRoot: root });
    expect(result.deliverable).toBe(false);
    const reasons = checkDelivery(dossier, site, paths).join(" ");
    for (const reason of ["品类", "图片", "描述", "属性"]) expect(reasons).toContain(reason);
  });

  it.skipIf(!hasXg)("30 款规格与 8 个产品线分列，识别 030 材质和 001 卡片、询盘、表格退化", () => {
    const { dossier, site, paths } = fixture("xg");
    expect(dossier.products.filter((p) => p.sku && p.specs.length)).toHaveLength(30);
    expect(dossier.products.filter((p) => !p.sku)).toHaveLength(8);
    expect(dossier.partnerBrands).toEqual([]);
    const model = dossier.products.find((p) => p.sku === "030ISUN")!;
    expect(model.attributes![0].value.en).toBe("PS");
    expect(model.attributes![1].value.en).toContain("PVC");
    expect(checkDelivery(dossier, site, paths).filter((v) => /不符|错误|不一致/.test(v))).toEqual([]);
    model.attributes!.shift();
    const detail = site.pages.find((page) => page.route === "/en/products/001isun")!;
    detail.blocks[0].props.primaryCtaHref = "/en/contact";
    detail.blocks.find((b) => b.blockType === "ProductSpecTableBlock")!.props.specs = [];
    detail.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")!.props.product = {};
    const reasons = checkDelivery(dossier, site, paths).join(" ");
    expect(reasons).toContain("030ISUN 尺寸、材质");
    expect(reasons).toContain("关键参数");
    expect(reasons).toContain("询盘入口");
  });

  it.skipIf(!hasXg)("当前版本须有完整实测，满分或通过标记不能抵消裁切、漏传和过期证据", () => {
    const { site } = fixture("xg");
    const temp = mkdtempSync(join(tmpdir(), "sf-browser-"));
    const paths = resolveTenantWorkspacePaths(temp, "xg");
    try {
      mkdirSync(paths.artifactsDir, { recursive: true });
      mkdirSync(join(paths.siteDir, "src/data"), { recursive: true });
      const content = JSON.stringify(site);
      writeFileSync(paths.siteCompiledJsonFile, content);
      const runs = site.locales.flatMap(locale => [[375, 812], [1440, 900]].map(([width, height]) => ({
        locale, width, height, passed: true, inquiry: { prefilled: true, submitted: true },
        pages: ["home", "category", "detail", "contact"].map(kind => ({
          kind, headerHeight: 65, overflow: 0, clippedCards: [] as string[], clippedFacts: [],
          brokenImages: [], placeholder: false,
        })),
      })));
      const report = { tenantId: site.tenantId, total_score: 100, passed: true, runs,
        siteHash: createHash("sha256").update(content).digest("hex") };
      const verify = () => {
        writeFileSync(join(paths.artifactsDir, "storefront.json"), JSON.stringify(report));
        return browserVerified(site, paths);
      };
      expect(verify()).toBe(true);
      runs[0].pages[1].clippedCards.push("001isun");
      expect(verify()).toBe(false);
      runs[0].pages[1].clippedCards = [];
      runs[1].inquiry.submitted = false;
      expect(verify()).toBe(false);
      runs[1].inquiry.submitted = true;
      report.siteHash = "obsolete";
      expect(verify()).toBe(false);
      report.siteHash = createHash("sha256").update(content).digest("hex");
      runs.pop();
      expect(verify()).toBe(false);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it.skipIf(!hasXg)("英文问题去掉标点与空白后合并，相同答案和空泛话术不加分", () => {
    const { dossier, blueprint } = fixture("xg");
    const faq = dossier.products[0].faqs[0];
    for (const p of dossier.products) p.faqs = [];
    dossier.products[0].faqs = [faq, { ...faq, question: { zh: "另一个问题？", en: "  " + faq.question.en.toUpperCase() + "!" } },
      { ...faq, question: { en: "Can you help?", zh: "能否帮忙？" }, answer: { en: "Contact us for more information about orders.", zh: "请联系我们获取更多关于订单的资料。" } }];
    const site = engine.compileSiteManifest(dossier, blueprint);
    const quality = evaluateSiteQuality({ site, dossier, blueprint });
    expect(quality.dimensions[2].passes.join(" ")).toContain("en 有来源且问答去重后的有效 FAQ：1");
    expect(site.pages.find((p) => p.route === "/en/faq")?.blocks[0].props.items).toHaveLength(2);
  });
});

describe("隔离写入询盘", () => {
  it("平台与独立站在脚本就绪前禁止原生表单提交", async () => {
    const platformRequire = createRequire(join(root, "apps/platform/package.json"));
    const { renderToStaticMarkup } = platformRequire("react-dom/server");
    const { createElement } = platformRequire("react");
    const { RfqFormClient } = await import("../apps/platform/src/components/RfqFormClient");
    const html = renderToStaticMarkup(createElement(RfqFormClient, {
      locale: "zh", tenantId: "xg", headingId: "test", submitEndpoint: "/api/inquiries",
    }));
    expect(html).toMatch(/<button[^>]+type="submit"[^>]+disabled/);
    expect(html).toContain("请启用 JavaScript");
    const xgForm = join(root, "workspaces/xg/site/src/components/RfqFormClient.tsx");
    if (existsSync(xgForm)) expect(readFileSync(xgForm, "utf8")).toContain("disabled={!ready || submitting}");
  });

  for (const tenant of ["xg", "nuoxi-preview"]) for (const locale of ["en", "zh"]) {
    it.skipIf(tenant === "xg" && !hasXg)(tenant + " " + locale + " 保留商品与来源，拒绝跨站型号、伪造规格和蜜罐", async () => {
      const { site } = fixture(tenant);
      const temp = mkdtempSync(join(tmpdir(), "sf-inquiry-"));
      const paths = resolveTenantWorkspacePaths(temp, tenant);
      mkdirSync(paths.dossierDir, { recursive: true });
      mkdirSync(join(paths.siteDir, "src/data"), { recursive: true });
      writeFileSync(paths.siteCompiledJsonFile, JSON.stringify(site));
      vi.spyOn(process, "cwd").mockReturnValue(temp);
      vi.stubEnv("SITEFORGE_ROOT", temp);
      try {
        const page = site.pages.find((p) => p.locale === locale && p.pageType === "product-detail")!;
        const product = page.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")!.props.product as Record<string, string>;
        const send = (fields: Record<string, string>) => POST(new Request("http://localhost/api/inquiries", {
          method: "POST", body: JSON.stringify({ tenantId: tenant, locale, fullName: "Local QA", email: "qa@example.invalid",
            requirements: "Isolated sample request", ...product, ...fields }),
        }) as NextRequest);
        expect((await send({ specifications: "wrong" })).status).toBe(400);
        expect((await send({ sourcePage: "/en/products/another-tenant" })).status).toBe(400);
        expect((await send({ tenantId: "../other" })).status).toBe(400);
        expect((await send({ company_website_fax: "spam" })).status).toBe(200);
        expect(existsSync(paths.inquiriesFile)).toBe(false);
        expect((await send({})).status).toBe(200);
        expect(JSON.parse(readFileSync(paths.inquiriesFile, "utf8"))).toMatchObject(product);
        expect(queryTenantInquiries(tenant, { keyword: product.sku }).total).toBe(1);
      } finally {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        rmSync(temp, { recursive: true, force: true });
      }
    });
  }
});
