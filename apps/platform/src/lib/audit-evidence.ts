import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import type { CompiledTenantSite, SeoGeoAuditReport } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";

const Evidence = z.object({
  tenant: z.string(), manifest: z.string().length(64), page: z.string().length(64),
  collectedAt: z.string().datetime(), provider: z.enum(["crawler-hub", "firecrawl-api", "direct"]),
  blockers: z.number().int().nonnegative(), recommendations: z.number().int().nonnegative(),
});

/** 绑定编译内容，忽略没有内容差异的重新生成。 */
function manifestId(site: CompiledTenantSite) {
  return createHash("sha256").update(JSON.stringify({ ...site, generatedAt: undefined })).digest("hex");
}

/** 每个租户的单页摘要独立保存在工作区企业资料区的 artifacts 目录。 */
function auditFile(slug: string) {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new AdminHttpError(400, "站点标识无效");
  return resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug).htmlAuditEvidenceFile;
}

/** 仅本站登记过的规范页面可进入复核，不保存外站、带参数的网址或页面正文。 */
export function recordAuditEvidence(site: CompiledTenantSite, requested: string, report: SeoGeoAuditReport) {
  const target = new URL(report.target);
  if (report.scope !== "html" || site.tenantId !== report.tenantId || target.search || target.hash ||
      target.href !== new URL(requested).href || target.origin !== new URL(site.domain).origin ||
      !site.pages.some(page => page.canonicalUrl === target.href)) return false;
  const row = Evidence.parse({
    tenant: site.tenantId, manifest: manifestId(site),
    page: createHash("sha256").update(target.href).digest("hex"),
    collectedAt: report.auditedAt, provider: report.extractionMode,
    blockers: report.confirmedBlockers.length, recommendations: report.recommendations.length,
  });
  const file = auditFile(report.tenantId);
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(temporary, JSON.stringify(row), "utf8");
    renameSync(temporary, file);
    return true;
  } catch {
    throw new AdminHttpError(500, "单页审计已完成，保存复核摘要失败");
  }
}

/** 提供与本次站点清单一致的最近一页抽检，失效或损坏时保持未检查。 */
export function readAuditEvidence(site: CompiledTenantSite) {
  const file = auditFile(site.tenantId);
  if (!existsSync(file)) return null;
  try {
    const row = Evidence.parse(JSON.parse(readFileSync(file, "utf8")));
    return row.tenant === site.tenantId && row.manifest === manifestId(site) ? row : null;
  } catch {
    return null;
  }
}
