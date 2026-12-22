import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { EnterpriseDossierSchema, DesignTokensSchema } from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import { buildStandaloneSiteFiles, SiteGeneratorEngine } from "@siteforge/generator";

describe("选款目录版式", () => {
  it("平台与独立工程共用组件，旧站不强制加载新模板", async () => {
    const dossier = EnterpriseDossierSchema.parse(JSON.parse(
      readFileSync("workspaces/demo-industrial/dossier/dossier.json", "utf8")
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
  it("品牌图片仅限经过约束的站内媒体", () => {
    const schema = DesignTokensSchema.shape.brandImage;
    expect(schema.safeParse("/media/wordmark.webp").success).toBe(true);
    for (const value of ["https://example.org/logo.png", "/media/../admin.png", "/media/x.svg", "//media/logo.jpg"]) {
      expect(schema.safeParse(value).success).toBe(false);
    }
  });
});
