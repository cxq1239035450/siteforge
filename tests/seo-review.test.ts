import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { EnterpriseDossierSchema } from "@siteforge/contracts";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { SeoGeoAuditor } from "@siteforge/seo-geo";

describe("SEO 与 GEO 检查范围", () => {
  const audit = new SeoGeoAuditor();
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8")));

  it("档案不虚报页面数，空站及默认语言错误均阻断", async () => {
    const before = audit.auditDossierReadiness(dossier);
    expect(before.metrics.pagesAudited).toBe(0);
    expect(before.checkedLayers).not.toContain("schema-parity");
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({});
    const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
    const empty = audit.auditCompiledSite({ ...site, pages: [] });
    expect(empty.overallScore).toBe(0);
    expect(empty.confirmedBlockers.map(f => f.id)).toContain("EMPTY_SITE");
    const invalid = audit.auditCompiledSite({ ...site, defaultLocale: "fr" });
    expect(invalid.confirmedBlockers.map(f => f.id)).toContain("I18N_DEFAULT_LOCALE_MISMATCH");
    expect(invalid.checkedLayers).not.toContain("cwv-performance");
    const broken = structuredClone(site);
    broken.pages[0].alternates["x-default"] = site.domain + "/fr";
    expect(audit.auditCompiledSite(broken).confirmedBlockers.length).toBeGreaterThan(0);
  });

  it("区分 robots 规则组并核对标注的答案和参数", () => {
    const report = audit.auditRawHtmlPage({
      tenantId: "example", url: "https://example.org/products/demo",
      robotsTxt: "User-agent: *\nAllow: /\nUser-agent: OtherBot\nDisallow: /",
      html: `<html lang="en"><head><link href="https://example.org/products/demo" rel="canonical"></head>
        <body><h1>Example</h1><details>Size?</details>
        <script type="application/ld+json">[
          {"@type":"FAQPage","mainEntity":[{"name":"Size?","acceptedAnswer":{"text":"10 cm"}}]},
          {"@type":"Product","name":"Example","additionalProperty":[{"name":"Power","value":"300 kW"}]}
        ]</script></body></html>`,
    });
    expect(report.confirmedBlockers.map(f => f.id)).toEqual(["SCHEMA_FAQ_PARITY_VIOLATION", "SCHEMA_PRODUCT_SPEC_MISMATCH"]);
  });
});
