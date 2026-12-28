import { describe, expect, it } from "vitest";
import type { BuildFinding, CompiledTenantSite } from "@siteforge/contracts";
import {
  SiteGeneratorEngine, applyIndustryPlan, checkDelivery, compiledStructureIssue, defaultIndustryPlan, siteStructureIssues,
} from "@siteforge/generator";
import { apparelFixture } from "./fixtures/apparel";

const engine = new SiteGeneratorEngine();

/** 带行业专题页的服装样本，覆盖全部页面类型。 */
function compiled() {
  const { dossier, blueprint } = apparelFixture();
  applyIndustryPlan(blueprint, defaultIndustryPlan(dossier, "apparel"));
  return { dossier, blueprint, site: engine.compileSiteManifest(dossier, blueprint) };
}

const pageOf = (site: CompiledTenantSite, pageType: string) => site.pages.find((page) => page.pageType === pageType)!;
const codes = (site: CompiledTenantSite) => siteStructureIssues(site).map((issue) => issue.code);

describe("整站结构硬规则", () => {
  it("正常编译结果没有结构问题，且包含专题页", () => {
    const { site } = compiled();
    expect(site.pages.some((page) => page.pageType === "industry-feature")).toBe(true);
    expect(siteStructureIssues(site)).toEqual([]);
  });

  it("询盘区缺失、首屏错位、规格表缺失分别报出", () => {
    const { site } = compiled();
    const category = pageOf(site, "category-index");
    category.blocks = category.blocks.filter((block) => block.blockType !== "RfqInquiryFormBlock");
    const product = pageOf(site, "product-detail");
    product.blocks.push(product.blocks.shift()!);
    product.blocks = product.blocks.filter((block) => block.blockType !== "ProductSpecTableBlock");
    const issues = siteStructureIssues(site);
    expect(issues).toContainEqual(expect.objectContaining({ code: "rfq-missing", page: category.route }));
    expect(issues).toContainEqual(expect.objectContaining({ code: "hero-order", page: product.route }));
    expect(issues).toContainEqual(expect.objectContaining({ code: "spec-missing", page: product.route }));
  });

  it("专题页只剩首屏和询盘时视为空页", () => {
    const { site } = compiled();
    const topic = pageOf(site, "industry-feature");
    topic.blocks = topic.blocks.filter((block) => ["HeroMetricsBlock", "RfqInquiryFormBlock"].includes(block.blockType));
    expect(siteStructureIssues(site)).toContainEqual(expect.objectContaining({ code: "topic-empty", page: topic.route }));
  });

  it("导航同名与指向不存在页面被拦截，首页锚点不算断链", () => {
    const { site } = compiled();
    const locale = site.defaultLocale;
    expect(site.navigation[locale].some((link) => link.href.includes("#"))).toBe(true);
    site.navigation[locale].push({ ...site.navigation[locale][0] }, { label: "Ghost", href: `/${locale}/ghost` });
    expect(codes(site)).toEqual(expect.arrayContaining(["nav-duplicate", "nav-broken"]));
  });

  it("非标准骨架不静默删除漏列区块；若编译产物缺失询盘区则交付检查判为结构阻断并交给信息架构角色", () => {
    const { dossier, blueprint } = compiled();
    blueprint.designTokens.storefrontSkeleton = "brand-catalogue";
    const home = blueprint.pageLayouts.find((layout) => layout.pageType === "home")!;
    home.sections = home.sections.filter((type) => type !== "RfqInquiryFormBlock" && type !== "ProductShowcaseGridBlock");
    const site = engine.compileSiteManifest(dossier, blueprint);
    const defaultHome = site.pages.find((p) => p.route === `/${site.defaultLocale}`)!;
    expect(defaultHome.blocks.some((b) => b.blockType === "RfqInquiryFormBlock")).toBe(true);
    expect(defaultHome.blocks.some((b) => b.blockType === "ProductShowcaseGridBlock")).toBe(true);

    // 模拟编译后产物确实缺失询盘区时，交付门禁准确阻断并归因规范 6-Agent 架构角色 site-architect-agent
    defaultHome.blocks = defaultHome.blocks.filter((b) => b.blockType !== "RfqInquiryFormBlock");
    const findings: BuildFinding[] = [];
    checkDelivery(dossier, site, undefined, findings);
    const finding = findings.find((item) => item.code === "structure-rfq-missing");
    expect(finding).toMatchObject({ owner: "site-architect-agent", page: `/${site.defaultLocale}` });
  });

  it("设计台只拦截编辑新增的结构问题", () => {
    const { site: before } = compiled();
    const after = structuredClone(before);
    const contact = pageOf(after, "contact");
    contact.blocks = contact.blocks.filter((block) => block.blockType !== "RfqInquiryFormBlock");
    expect(compiledStructureIssue(before, structuredClone(before))).toBeUndefined();
    expect(compiledStructureIssue(after, structuredClone(after))).toBeUndefined();
    const worse = structuredClone(after);
    worse.navigation[worse.defaultLocale].push({ label: "Ghost", href: `/${worse.defaultLocale}/ghost` });
    expect(compiledStructureIssue(after, worse)).toContain("导航指向不存在的页面");
  });
});
