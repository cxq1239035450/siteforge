/**
 * @file 企业独立站五维质量评分与一键自动精修 CLI (100-Point Auditor & Auto-Refiner)
 * @description 与 Web 后台新建站管线共用 `apps/platform/src/lib/site-designer-skill.ts` 核心引擎：
 * - 默认模式：审计 `workspaces/<slug>` 当前五维得分（满分 100 分）；
 * - `--refine` 模式：自动提取资料内嵌图片、执行 AI/确定性精修、重新编译站点并独立评估交付阻断项。
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  CompiledTenantSiteSchema,
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
} from "../../../../packages/contracts/src/index";
import { IngestorEngine } from "../../../../packages/ingestor/src/index";
import {
  SiteGeneratorEngine,
  findSiteForgeRoot,
  inspectCustomizedSiteFiles,
  resolveTenantWorkspacePaths,
} from "../../../../packages/generator/src/index";
import { enrichDossierWithMaterialMedia } from "../../../../apps/platform/src/lib/material-media";
import {
  evaluateSiteQuality,
  invokeSiteDesignerSkill,
  type DimensionScore,
} from "../../../../apps/platform/src/lib/site-designer-skill";

export { evaluateSiteQuality, invokeSiteDesignerSkill, type DimensionScore };

async function main() {
  const args = process.argv.slice(2);
  const jsonOnly = args.includes("--json");
  const shouldRefine = args.includes("--refine");
  const slug = args.find((a) => !a.startsWith("--"));

  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    console.error(
      "用法: node --import tsx .agents/skills/siteforge-site-designer/scripts/audit-site-quality.ts <slug> [--refine] [--json]"
    );
    process.exit(1);
  }

  const root = findSiteForgeRoot(process.cwd());
  const paths = resolveTenantWorkspacePaths(root, slug);
  if (!existsSync(paths.dossierFile)) {
    console.error(`未找到站点档案: ${paths.dossierFile}`);
    process.exit(1);
  }

  const dossier = EnterpriseDossierSchema.parse(
    JSON.parse(readFileSync(paths.dossierFile, "utf8"))
  );
  const ingestor = new IngestorEngine();
  const blueprint = existsSync(paths.blueprintFile)
    ? TemplateBlueprintSchema.parse(
        JSON.parse(readFileSync(paths.blueprintFile, "utf8"))
      )
    : await ingestor.buildTemplateBlueprint({});

  const generator = new SiteGeneratorEngine();
  let appliedPreset: string | undefined;
  let aiRefined = false;
  let realPhotosCount = 0;
  let generatedVisualsCount = 0;

  if (shouldRefine) {
    enrichDossierWithMaterialMedia({
      dossier,
      sourceDirs: [
        join(paths.rawDir, "materials"),
        paths.rawDir,
        paths.rawMediaDir,
      ],
      rawMediaDir: paths.rawMediaDir,
    });
    const refined = await invokeSiteDesignerSkill({
      workspaceRoot: root,
      dossier,
      blueprint,
      rawMediaDir: paths.rawMediaDir,
      artifactsDir: paths.artifactsDir,
    });
    appliedPreset = refined.quality.applied_preset;
    aiRefined = refined.quality.ai_refined;
    realPhotosCount = refined.quality.real_photos_count;
    generatedVisualsCount = refined.quality.generated_visuals_count;
    generator.provisionWorkspace({
      workspaceRoot: root,
      dossier,
      blueprint,
    });
  }

  const site =
    !shouldRefine && existsSync(paths.siteCompiledJsonFile)
      ? CompiledTenantSiteSchema.parse(
          JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf8"))
        )
      : generator.compileSiteManifest(dossier, blueprint);

  const customizedFiles = existsSync(paths.siteDir)
    ? inspectCustomizedSiteFiles(paths.siteDir)
    : [];

  const summary = evaluateSiteQuality({
    workspaceRoot: root,
    dossier,
    blueprint,
    site,
    customizedFiles,
    appliedPreset,
    aiRefined,
    realPhotosCount,
    generatedVisualsCount,
  });

  if (args.includes("--save")) {
    mkdirSync(paths.artifactsDir, { recursive: true });
    writeFileSync(join(paths.artifactsDir, "skill-quality.json"), JSON.stringify(summary.contractSummary, null, 2));
  }
  if (!summary.deliverable) process.exitCode = 1;
  if (jsonOnly) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  console.log(
    `\n======================================================================`
  );
  console.log(
    ` SiteForge 五维建站质量审计 — ${slug}  |  总分: ${summary.totalScore}/100  [${summary.grade}]`
  );
  console.log(
    ` 行业: ${summary.industry} | 路由: ${summary.pagesCount} 页 | 分类: ${summary.categoriesCount} | 产品: ${summary.productsCount} | 定制保护: ${customizedFiles.length} 文件`
  );
  console.log(
    `======================================================================`
  );
  for (const dim of summary.dimensions) {
    console.log(`\n▶ ${dim.dimension}: ${dim.score}/${dim.maxScore}`);
    for (const p of dim.passes) console.log(`   ✓ ${p}`);
    for (const d of dim.deductions) console.log(`   ✗ ${d}`);
  }
  for (const issue of summary.blockers) console.log("交付阻断 · " + issue);
  if (summary.advisories.length > 0) {
    console.log(`\nℹ 原件完整度提示（不扣建站精修分）:`);
    for (const adv of summary.advisories) console.log(`   • ${adv}`);
  }
  console.log("");
}

const isDirectCli =
  typeof process.argv[1] === "string" &&
  process.argv[1].replace(/\\/g, "/").endsWith("/audit-site-quality.ts");

if (isDirectCli) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
