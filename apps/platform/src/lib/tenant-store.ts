import { existsSync, readFileSync } from "node:fs";
import {
  CompiledTenantSiteSchema,
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
  type CompiledTenantSite,
} from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  SiteGeneratorEngine,
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";

/** 列出全部已注册的独立企业工作区标识。 */
export function listAllTenantIds(): string[] {
  const root = findSiteForgeRoot();
  return listWorkspaceTenantIds(root);
}

/** 从企业工作区的 site/src/data/site.json 读取已编译整站清单，缺失时从 dossier/ 即时编译兜底。 */
export async function loadCompiledTenantSite(
  tenantId: string
): Promise<CompiledTenantSite | null> {
  const root = findSiteForgeRoot();
  const paths = resolveTenantWorkspacePaths(root, tenantId);

  if (existsSync(paths.siteCompiledJsonFile)) {
    const raw = JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf-8"));
    return CompiledTenantSiteSchema.parse(raw);
  }

  if (!existsSync(paths.dossierFile)) return null;

  const dossier = EnterpriseDossierSchema.parse(
    JSON.parse(readFileSync(paths.dossierFile, "utf-8"))
  );
  const ingestor = new IngestorEngine();
  const generator = new SiteGeneratorEngine();
  const blueprint = existsSync(paths.blueprintFile)
    ? TemplateBlueprintSchema.parse(
        JSON.parse(readFileSync(paths.blueprintFile, "utf-8"))
      )
    : await ingestor.buildTemplateBlueprint({
        baseTemplateId: "b2b-industrial-payload-v2",
      });
  return generator.compileSiteManifest(dossier, blueprint);
}
