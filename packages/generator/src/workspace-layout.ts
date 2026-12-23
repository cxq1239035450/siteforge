import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

export interface TenantWorkspacePaths {
  workspaceDir: string;
  dossierDir: string;
  rawDir: string;
  rawMediaDir: string;
  intakeFile: string;
  dossierFile: string;
  blueprintFile: string;
  structureFile: string;
  designFile: string;
  legacyOverridesFile: string;
  referenceFile: string;
  draftsDir: string;
  draftProposalsFile: string;
  inquiriesDir: string;
  inquiriesFile: string;
  artifactsDir: string;
  maintenanceSnapshotFile: string;
  htmlAuditEvidenceFile: string;
  reviewResultFile: string;
  siteDir: string;
  siteManifestLockFile: string;
  siteCompiledJsonFile: string;
  sitePublicMediaDir: string;
  siteRobotsFile: string;
  siteSitemapFile: string;
}

/**
 * 定位 SiteForge 工程根目录，兼容从根目录、apps/platform 子包或临时测试目录启动。
 * 未显式传入起点时，可用 SITEFORGE_ROOT 指定独立的数据根目录（如评测用的临时工作区）。
 */
export function findSiteForgeRoot(start?: string): string {
  const override = process.env.SITEFORGE_ROOT?.trim();
  if (start === undefined && override && existsSync(override)) return resolve(override);
  const startDir = start ?? process.cwd();
  const markers = ["workspaces", "pnpm-workspace.yaml", "tenants"];
  if (markers.some((m) => existsSync(join(startDir, m)))) {
    return startDir;
  }
  const parent = resolve(startDir, "..", "..");
  if (markers.some((m) => existsSync(join(parent, m)))) {
    return parent;
  }
  return startDir;
}

/** 解析单个企业工作区的统一双分区（dossier 企业资料 + site 企业独立站）物理路径。 */
export function resolveTenantWorkspacePaths(
  workspaceRoot: string,
  slug: string
): TenantWorkspacePaths {
  const workspaceDir = join(workspaceRoot, "workspaces", slug);
  const dossierDir = join(workspaceDir, "dossier");
  const rawDir = join(dossierDir, "raw");
  const draftsDir = join(dossierDir, "drafts");
  const inquiriesDir = join(dossierDir, "inquiries");
  const artifactsDir = join(dossierDir, "artifacts");
  const siteDir = join(workspaceDir, "site");

  return {
    workspaceDir,
    dossierDir,
    rawDir,
    rawMediaDir: join(rawDir, "media"),
    intakeFile: join(rawDir, "admin-dossier-intake.md"),
    dossierFile: join(dossierDir, "dossier.json"),
    blueprintFile: join(dossierDir, "blueprint.json"),
    structureFile: join(dossierDir, "structure.json"),
    designFile: join(dossierDir, "design.json"),
    legacyOverridesFile: join(dossierDir, "theme-overrides.json"),
    referenceFile: join(dossierDir, "reference.json"),
    draftsDir,
    draftProposalsFile: join(draftsDir, "flywheel-faq-proposals.json"),
    inquiriesDir,
    inquiriesFile: join(inquiriesDir, "inquiries.jsonl"),
    artifactsDir,
    maintenanceSnapshotFile: join(artifactsDir, "maintenance.json"),
    htmlAuditEvidenceFile: join(artifactsDir, "html-audit.json"),
    reviewResultFile: join(artifactsDir, "review.json"),
    siteDir,
    siteManifestLockFile: join(siteDir, "siteforge.manifest.json"),
    siteCompiledJsonFile: join(siteDir, "src", "data", "site.json"),
    sitePublicMediaDir: join(siteDir, "public", "media"),
    siteRobotsFile: join(siteDir, "public", "robots.txt"),
    siteSitemapFile: join(siteDir, "public", "sitemap.xml"),
  };
}

/** 扫描 workspaces 目录下全部已创建的有效企业工作区标识。 */
export function listWorkspaceTenantIds(workspaceRoot: string): string[] {
  const workspacesDir = join(workspaceRoot, "workspaces");
  const ids = new Set<string>();
  if (existsSync(workspacesDir)) {
    for (const entry of readdirSync(workspacesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const paths = resolveTenantWorkspacePaths(workspaceRoot, entry.name);
      if (
        existsSync(paths.dossierFile) ||
        existsSync(paths.siteCompiledJsonFile)
      ) {
        ids.add(entry.name);
      }
    }
  }
  return Array.from(ids);
}
