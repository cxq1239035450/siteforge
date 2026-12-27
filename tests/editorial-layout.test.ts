import { readFileSync } from "node:fs";
import { join } from "node:path";
import { apparelFixture } from "./fixtures/apparel";
import { describe, it, expect } from "vitest";
import { EnterpriseDossierSchema, DesignTokensSchema } from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import { buildStandaloneSiteFiles, SiteGeneratorEngine } from "@siteforge/generator";

describe("选款目录版式", () => {
  it("平台与独立工程共用组件，旧站不强制加载新模板", async () => {
    const dossier = EnterpriseDossierSchema.parse(JSON.parse(
      readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8")
    ));
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({});
    const generator = new SiteGeneratorEngine();
    for (const mode of ["standard", "editorial"] as const) {
      blueprint.designTokens.storefrontLayout = mode;
      const site = generator.compileSiteManifest(dossier, blueprint);
      const files = buildStandaloneSiteFiles({site, dossier, robotsTxt:"", sitemapXml:""});
      const editorial = files.filter(f => f.relativePath.startsWith("src/components/editorial/"));
      expect(editorial.length).toBe(mode === "editorial" ? 3 : 0);
      for (const file of editorial) {
        expect(file.content).toBe(readFileSync(join("apps/platform", file.relativePath),"utf8"));
        expect(file.content).not.toMatch(/@siteforge|from "antd"/);
      }
      const page = files.find(f=>f.relativePath.endsWith("[[...slug]]/page.tsx"))!;
      expect(page.content.includes("editorialSections(")).toBe(mode==="editorial");
    }
  });
  it("服装站标准版保留选款能力并支持显式关闭，导出与平台共用源码", () => {
    const { dossier, blueprint } = apparelFixture();
    blueprint.designTokens.storefrontLayout = "standard";
    const generator = new SiteGeneratorEngine();
    for (const enable of [undefined, false]) {
      blueprint.designTokens.catalogFinder = enable;
      const site = generator.compileSiteManifest(dossier, blueprint);
      const files = buildStandaloneSiteFiles({ site, dossier, robotsTxt: "", sitemapXml: "" });
      expect(site.designTokens.catalogFinder).toBe(enable ?? true);
      const finder = files.find(f => f.relativePath.endsWith("editorial/Finder.tsx"));
      const page = files.find(f => f.relativePath.endsWith("[[...slug]]/page.tsx"))!;
      if (enable === false) {
        expect(finder).toBeUndefined();
        expect(page.content).not.toContain("editorialSections(");
      } else {
        expect(finder?.content).toBe(readFileSync("apps/platform/src/components/editorial/Finder.tsx", "utf8"));
        expect(page.content).toContain("catalogOnly: true");
      }
    }
  });

  it("品牌图片仅限经过约束的站内媒体", () => {
    const schema = DesignTokensSchema.shape.brandImage;
    expect(schema.safeParse("/media/wordmark.webp").success).toBe(true);
    for (const value of ["https://example.org/logo.png", "/media/../admin.png", "/media/x.svg", "//media/logo.jpg"]) {
      expect(schema.safeParse(value).success).toBe(false);
    }
  });
});
