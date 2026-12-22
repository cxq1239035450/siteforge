/**
 * @file 行业视觉主题预设注入器 (Design System Applier)
 * @description 与 Web 后台共用 `THEME_PRESETS` 行业视觉预设库，支持为现有站点切换主题并重新编译。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
} from "../../../../packages/contracts/src/index";
import { IngestorEngine } from "../../../../packages/ingestor/src/index";
import {
  SiteGeneratorEngine,
  findSiteForgeRoot,
  resolveTenantWorkspacePaths,
} from "../../../../packages/generator/src/index";
import {
  THEME_PRESETS,
  type ThemePresetDefinition,
} from "../../../../apps/platform/src/lib/site-designer-skill";

export { THEME_PRESETS, type ThemePresetDefinition };

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--list") || args.length === 0) {
    console.log("可用行业视觉主题预设 (THEME_PRESETS):");
    for (const preset of Object.values(THEME_PRESETS)) {
      console.log(
        `  - ${preset.id.padEnd(18)} [${preset.industry.padEnd(10)}] ${preset.label}`
      );
    }
    return;
  }

  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const positional = args.filter((a) => !a.startsWith("--"));
  const slug = positional[0];
  const presetId = positional[1];

  if (!slug || !presetId || !THEME_PRESETS[presetId]) {
    console.error(
      `用法: node --import tsx .agents/skills/siteforge-site-designer/scripts/apply-theme-preset.ts <slug> <presetId> [--enable-faq-page] [--no-build]\n使用 --list 查看全部预设 ID。`
    );
    process.exit(1);
  }

  const preset = THEME_PRESETS[presetId];
  const root = findSiteForgeRoot(process.cwd());
  const paths = resolveTenantWorkspacePaths(root, slug);
  if (!existsSync(paths.dossierFile)) {
    console.error(`未找到站点档案: ${paths.dossierFile}`);
    process.exit(1);
  }

  const dossier = EnterpriseDossierSchema.parse(
    JSON.parse(readFileSync(paths.dossierFile, "utf8"))
  );
  if (!dossier.industry) {
    dossier.industry = preset.industry;
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf8");
  }

  const ingestor = new IngestorEngine();
  const blueprint = existsSync(paths.blueprintFile)
    ? TemplateBlueprintSchema.parse(
        JSON.parse(readFileSync(paths.blueprintFile, "utf8"))
      )
    : await ingestor.buildTemplateBlueprint({});

  blueprint.designTokens = { ...preset.tokens };
  if (
    flags.has("--enable-faq-page") &&
    !blueprint.pageLayouts.some((l) => l.pageType === "faq")
  ) {
    blueprint.pageLayouts.push({
      pageType: "faq",
      routePattern: "/[locale]/faq",
      sections: ["BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
      requiredSchemas: ["FAQPage", "BreadcrumbList"],
    });
  }

  writeFileSync(
    paths.blueprintFile,
    JSON.stringify(blueprint, null, 2),
    "utf8"
  );

  if (!flags.has("--no-build")) {
    const res = new SiteGeneratorEngine().provisionWorkspace({
      workspaceRoot: root,
      dossier,
      blueprint,
    });
    console.log(
      JSON.stringify(
        {
          tenantId: slug,
          appliedPreset: preset.id,
          industry: dossier.industry,
          designTokens: blueprint.designTokens,
          pagesCompiled: res.site.pages.length,
          protectedCustomFiles: res.skippedCustomizedFiles,
        },
        null,
        2
      )
    );
  } else {
    console.log(`已写入主题预设 ${preset.id} 至 ${paths.blueprintFile}`);
  }
}

const isDirectCli =
  typeof process.argv[1] === "string" &&
  process.argv[1].replace(/\\/g, "/").endsWith("/apply-theme-preset.ts");

if (isDirectCli) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
