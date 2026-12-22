import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EnterpriseDossierSchema, TemplateBlueprintSchema } from "@siteforge/contracts";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { inspectStorefrontSkills, storefrontSkillGuidance } from "../apps/platform/src/lib/storefront-skills";

/** 用已有的双语目录测试编译行为，不向源工作区写入文件。 */
function fixture() {
  const dir = join(process.cwd(), "workspaces", "nuoxi-preview", "dossier");
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(join(dir, "dossier.json"), "utf8")));
  const blueprint = TemplateBlueprintSchema.parse(JSON.parse(readFileSync(join(dir, "blueprint.json"), "utf8")));
  dossier.heroMedia = dossier.products[0].mediaAssets[0];
  return { dossier, compile: () => new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint) };
}

describe("独立站生成规则", () => {
  it("七项规则均有本地来源，短提示不携带第三方执行命令", () => {
    const rules = storefrontSkillGuidance();
    const ids = [...rules.matchAll(/^\[([a-z-]+)\]/gm)].map(match => match[1]);
    expect(ids).toHaveLength(7);
    for (const id of ids) {
      expect(readFileSync(join(".agents", "skills", id, "SKILL.md"), "utf8")).toContain("name: " + id);
    }
    expect(rules.length).toBeLessThan(800);
    expect(rules).not.toMatch(/npx|https?:|cold-email/);
  });

  it("多系列首屏、单款主图和分类返回路径与同语言实体一致", () => {
    const { dossier, compile } = fixture();
    const site = compile();
    const first = dossier.products[0];
    for (const locale of site.locales) {
      const home = site.pages.find(page => page.route === "/" + locale)!;
      const hero = home.blocks.find(block => block.blockType === "HeroMetricsBlock")!.props;
      expect(hero.secondaryCtaHref).toBe("/" + locale + "#catalog");
      expect(hero.featuredLink).toMatchObject({ href: "/" + locale + "/products/" + first.slug });
      expect(hero.collectionLinks).toHaveLength(dossier.categories.length);
      expect(home.description).toBe(dossier.valueProposition?.subheadline[locale]);
      const page = site.pages.find(p => p.route === "/" + locale + "/products/" + first.slug)!;
      expect(page.blocks[0].props.secondaryCtaHref).toBe("/" + locale + "/categories/" + first.categorySlug);
    }
    const checks = inspectStorefrontSkills(dossier, site);
    expect(checks).toHaveLength(7);
    expect(checks.find(check => check.skill === "schema")?.failed).toBe(0);
    dossier.products[1].mediaAssets = first.mediaAssets;
    expect(compile().pages[0].blocks[0].props.featuredLink).toBeUndefined();
  });

  it("能定位错误的询盘跳转、结构化数据和首图，不篡改页面或加分", () => {
    const { dossier, compile } = fixture();
    const site = compile();
    const page = site.pages.find(p => p.pageType === "product-detail")!;
    page.blocks[0].props.primaryCtaHref = "/en/contact";
    page.blocks[0].props.heroImage = { src: "/bad.jpg", alt: "", width: 0, height: 1 };
    page.jsonLdGraph = [];
    const checks = inspectStorefrontSkills(dossier, site);
    for (const id of ["schema", "ai-seo", "cro", "modern-web-guidance"]) {
      expect(checks.find(check => check.skill === id)?.examples).toContain(page.route);
    }
    expect(page.jsonLdGraph).toEqual([]);
  });
});
