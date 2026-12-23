import { join } from "node:path";
import { liveDirectory } from "./release-store";
import { existsSync, readFileSync } from "node:fs";
import {
  CompiledTenantSiteSchema,
  EnterpriseDossierSchema,
  type CompiledTenantSite,
} from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  SiteGeneratorEngine,
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";

/** 列出全部已注册的独立企业工作区标识。 */
export function listAllTenantIds(): string[] {
  const root = findSiteForgeRoot();
  return listWorkspaceTenantIds(root);
}

/** 托管 SSR 只读已发布清单，未批准的新站和损坏的正式版本均不回退到草稿。 */
export function loadPublishedSite(tenantId: string): CompiledTenantSite | null {
  const dir = liveDirectory(findSiteForgeRoot(), tenantId);
  if (!dir) return null;
  const file = join(dir, "src/data/site.json");
  if (!existsSync(file)) return null;
  const site = CompiledTenantSiteSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  return site.tenantId === tenantId ? site : null;
}

/** 管理端巡检与审计跟随正式站切换。尚未发布的工作区仅供已鉴权的编辑端查看。 */
export async function loadCompiledTenantSite(
  tenantId: string
): Promise<CompiledTenantSite | null> {
  if (!/^[a-z0-9-]+$/.test(tenantId)) return null;
  const root = findSiteForgeRoot();
  if (liveDirectory(root, tenantId)) return loadPublishedSite(tenantId);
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
  const blueprint = readWorkspaceBlueprint(paths) ?? await ingestor.buildTemplateBlueprint({
    baseTemplateId: "b2b-industrial-payload-v2",
  });
  return generator.compileSiteManifest(dossier, blueprint);
}
