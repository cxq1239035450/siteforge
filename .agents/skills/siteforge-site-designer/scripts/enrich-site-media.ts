/**
 * @file 站点视觉媒体提取与工作区重编脚本
 * @description 供 siteforge-site-designer Skill 调用：扫描指定站点 raw/materials（及可选外部目录）中的 PDF/DOCX/图片，
 * 提取内嵌实拍图配对写入 dossier.json，按需刷新双态独立站并输出 6 层 SEO/GEO 验收摘要。
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { EnterpriseDossierSchema, TemplateBlueprintSchema } from "../../../../packages/contracts/src/index";
import { IngestorEngine } from "../../../../packages/ingestor/src/index";
import {
  SiteGeneratorEngine,
  findSiteForgeRoot,
  resolveTenantWorkspacePaths,
} from "../../../../packages/generator/src/index";
import { SeoGeoAuditor } from "../../../../packages/seo-geo/src/index";
import { enrichDossierWithMaterialMedia } from "../../../../apps/platform/src/lib/material-media";

async function run() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith("--")));
  const positional = args.filter((a) => !a.startsWith("--"));
  const slug = positional[0];
  const extraDir = positional[1] ? resolve(positional[1]) : undefined;
  const force = flags.has("--force");

  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    console.error(
      "用法: node --import tsx .agents/skills/siteforge-site-designer/scripts/enrich-site-media.ts <slug> [extraMaterialsDir] [--force]"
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

  const sourceDirs = [
    resolve(paths.rawDir, "materials"),
    paths.rawDir,
    paths.rawMediaDir,
    ...(extraDir ? [extraDir] : []),
  ];

  const { extractedCount } = enrichDossierWithMaterialMedia({
    dossier,
    sourceDirs,
    rawMediaDir: paths.rawMediaDir,
  });

  const generator = new SiteGeneratorEngine();
  const provisioned = generator.provisionWorkspace({
    workspaceRoot: root,
    dossier,
    blueprint,
    forceTemplateSync: force,
  });

  const report = new SeoGeoAuditor().auditCompiledSite(provisioned.site);
  console.log(
    JSON.stringify(
      {
        tenantId: slug,
        extractedImages: extractedCount,
        heroMedia: dossier.heroMedia?.path ?? null,
        factoryMediaCount: dossier.factoryMedia?.length ?? 0,
        productsWithMedia: dossier.products.filter((p) => p.mediaAssets.length > 0).length,
        pagesCount: provisioned.site.pages.length,
        updatedFilesCount: provisioned.updatedFiles.length,
        protectedCustomFiles: provisioned.skippedCustomizedFiles,
        geoScore: report.overallScore,
        confirmedBlockers: report.confirmedBlockers.length,
      },
      null,
      2
    )
  );
  if (report.confirmedBlockers.length > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
