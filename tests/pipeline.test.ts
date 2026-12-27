import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { EnterpriseDossierSchema } from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { MaintainerEngine } from "@siteforge/maintainer";

describe("SiteForge v2 End-to-End Pipeline", () => {
  const dossierRaw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "tests", "fixtures", "workspaces", "demo-industrial", "dossier", "dossier.json"),
      "utf-8"
    )
  );
  const dossier = EnterpriseDossierSchema.parse(dossierRaw);
  const ingestor = new IngestorEngine();
  const generator = new SiteGeneratorEngine();
  const auditor = new SeoGeoAuditor();
  const maintainer = new MaintainerEngine();

  it("extracts matched core blocks and queues novel sections for Open-Lovable Block Forge", () => {
    const sampleRefHtml = `
      <html>
        <head><meta name="theme-color" content="#1e293b" /></head>
        <body>
          <section class="hero-banner"><h1>Industrial Robotics Capacity</h1></section>
          <section id="technical-specs"><h2>Technical Parameter Table</h2></section>
          <section class="interactive-kinematics-simulator"><h2>3D Kinematics Workspace Simulator</h2></section>
        </body>
      </html>
    `;
    const result = ingestor.analyzeHtmlToBlueprint(sampleRefHtml, {
      sourceUrl: "https://ref-robotics.example.com",
    });

    expect(result.blueprint.designTokens.primaryColor).toBe("#1e293b");
    expect(result.matchedBlocks).toContain("HeroMetricsBlock");
    expect(result.matchedBlocks).toContain("ProductSpecTableBlock");
    expect(result.unmatchedSectionsForForge.length).toBeGreaterThan(0);
    expect(result.unmatchedSectionsForForge[0]?.suggestedBlockName).toContain("Block");
  });

  it("compiles multi-locale pages with reciprocal hreflang + x-default and zero broken links", async () => {
    const blueprint = await ingestor.buildTemplateBlueprint({});
    // 此用例验证首次草拟，不受演示站运营人员已经批准的参数问答影响。
    const initialDossier = structuredClone(dossier);
    initialDossier.products[0].faqs = [];
    const site = generator.compileSiteManifest(initialDossier, blueprint);

    // 3 locales * (1 home + 1 category + 1 product + 1 about + 1 contact) = 15 pages
    expect(site.pages.length).toBe(15);

    const sweep = maintainer.runAutonomousSweep({ site, dossier: initialDossier });
    expect(sweep.crawlSummary.brokenLinks).toHaveLength(0);
    expect(sweep.crawlSummary.brokenHreflangPairs).toHaveLength(0);
    expect(sweep.geoAudit.confirmedBlockers).toHaveLength(0);
    expect(sweep.draftedFaqCount).toBeGreaterThan(0);
  });

  it("catches nosnippet, hidden aggregateRating Schema mismatch, and promotional fluff in raw HTML", () => {
    const badHtml = `
      <!doctype html>
      <html>
        <head>
          <meta name="robots" content="index, nosnippet" />
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Product",
              "name": "Phantom Model X999",
              "aggregateRating": { "@type": "AggregateRating", "ratingValue": "5.0", "reviewCount": "999" }
            }
          </script>
        </head>
        <body>
          <h1>World-Class Unmatched Super High Precision Polisher</h1>
          <p>Revolutionary cutting-edge machine!</p>
        </body>
      </html>
    `;

    const report = auditor.auditRawHtmlPage({
      tenantId: "bad-sample",
      url: "https://bad.example.com/products/polisher?lang=en",
      html: badHtml,
      expectedLocales: ["en", "zh"],
    });

    const blockerIds = report.confirmedBlockers.map((b) => b.id);
    expect(blockerIds).toContain("META_NOSNIPPET_BLOCKS_AI_OVERVIEWS");
    expect(blockerIds).toContain("MISSING_CANONICAL_TAG");
    expect(blockerIds).toContain("QUERY_PARAM_LOCALE_URL");
    expect(blockerIds).toContain("SCHEMA_HIDDEN_AGGREGATE_RATING");
    expect(blockerIds).toContain("SCHEMA_PRODUCT_NAME_MISMATCH");

    const recIds = report.recommendations.map((r) => r.id);
    expect(recIds).toContain("PROMOTIONAL_FLUFF_DETECTED");
    expect(recIds).toContain("PRODUCT_PAGE_MISSING_HTML_SPEC_TABLE");
  });

  it("passes compliant SSR product HTML with quantitative specs table and 100% JSON-LD parity", () => {
    const cleanHtml = `
      <!doctype html>
      <html lang="en">
        <head>
          <link rel="canonical" href="https://example-automation.com/en/products/ap-400" />
          <link rel="alternate" hreflang="en" href="https://example-automation.com/en/products/ap-400" />
          <link rel="alternate" hreflang="zh" href="https://example-automation.com/zh/products/ap-400" />
          <link rel="alternate" hreflang="x-default" href="https://example-automation.com/en/products/ap-400" />
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Product",
                  "name": "AP-400 4-Station CNC Polishing Machine"
                },
                {
                  "@type": "FAQPage",
                  "mainEntity": [
                    {
                      "@type": "Question",
                      "name": "What workpiece dimensions does the AP-400 support?",
                      "acceptedAnswer": { "@type": "Answer", "text": "350 x 280 x 150 mm" }
                    }
                  ]
                }
              ]
            }
          </script>
        </head>
        <body>
          <h1>AP-400 4-Station CNC Polishing Machine</h1>
          <img src="/hero.webp" alt="AP-400 enclosure" fetchpriority="high" width="1200" height="800" />
          <table>
            <thead><tr><th>Spec</th><th>Value</th></tr></thead>
            <tbody>
              <tr><th>Repeatability</th><td>±0.02 mm</td></tr>
              <tr><th>Spindle Power</th><td>3.7 kW</td></tr>
              <tr><th>Plant Floor</th><td>12,000 m² (ISO 9001:2015)</td></tr>
            </tbody>
          </table>
          <details>
            <summary>What workpiece dimensions does the AP-400 support?</summary>
            <p>350 x 280 x 150 mm</p>
          </details>
        </body>
      </html>
    `;

    const report = auditor.auditRawHtmlPage({
      tenantId: "clean-sample",
      url: "https://example-automation.com/en/products/ap-400",
      html: cleanHtml,
      expectedLocales: ["en", "zh"],
    });

    expect(report.confirmedBlockers).toHaveLength(0);
    expect(report.overallScore).toBeGreaterThanOrEqual(95);
  });
});
