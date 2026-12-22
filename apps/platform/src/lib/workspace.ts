import { getCrawlerStatus } from "@siteforge/adapters";
import { getAgentStatus } from "@siteforge/adapters/src/agent";
import { getRakazoStatus } from "@siteforge/adapters/src/rakazo";
import { createHash } from "node:crypto";
import { WorkspaceSnapshotSchema, type WorkspaceSnapshot } from "@siteforge/contracts";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { getMaintenanceSnapshot, loadTenantDossier } from "./admin-service";
import { readAuditEvidence } from "./audit-evidence";
import { AdminHttpError } from "./admin-auth";
import { loadCompiledTenantSite } from "./tenant-store";

/** 对比企业档案、站点清单和巡检记录。仅提供汇总证据，不返回询盘或联系人。 */
export async function inspectWorkspace(slug: string): Promise<WorkspaceSnapshot> {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new AdminHttpError(400, "站点标识无效");
  const site = await loadCompiledTenantSite(slug);
  if (!site || site.tenantId !== slug) throw new AdminHttpError(404, "未找到站点");
  const dossier = loadTenantDossier(slug);
  const live = readAuditEvidence(site);
  const maintenance = await getMaintenanceSnapshot(slug);
  const auditor = new SeoGeoAuditor();
  const data = auditor.auditDossierReadiness(dossier);
  const manifest = auditor.auditCompiledSite(site);
  const blockers = manifest.confirmedBlockers.length + data.confirmedBlockers.length;
  const findings = manifest.recommendations.length;
  const pending = maintenance?.drafted_faq_count ?? 0;
  const missingSpecs = dossier.products.filter(p => !p.specs.length).length;
  const missingMedia = dossier.products.filter(p => !p.mediaAssets.some(m => /^https?:\/\//i.test(m.path))).length;
  const gaps = dossier.products.reduce((count, product) =>
    count + product.faqs.filter(faq => !faq.verifiedSource?.trim()).length, 0);
  const broken = (maintenance?.broken_links ?? 0) + (maintenance?.broken_hreflang_pairs ?? 0);
  const checks: WorkspaceSnapshot["checks"] = [
    { id: "build.catalog", area: "build", title: "产品资料", next: "products",
      status: !dossier.products.length || missingSpecs ? "blocked" : missingMedia ? "review" : "ok",
      evidence: !dossier.products.length ? "尚未录入产品" : missingSpecs ? missingSpecs + " 款产品缺少参数" :
        missingMedia ? missingMedia + " 款产品没有可展示的图片网址" : "所有产品均有参数和图片网址，内容需人工核对" },
    { id: "build.pages", area: "build", title: "页面与语言", next: "sites",
      status: site.pages.length && site.locales.every(l => site.pages.some(p => p.route === "/" + l)) ? "ok" : "blocked",
      evidence: site.pages.length + " 个页面 · " + site.locales.length + " 种语言 · 仅统计清单" },
    { id: "seo.manifest", area: "seo-geo", title: "站点清单", next: "seo-geo",
      status: blockers ? "blocked" : findings ? "review" : "ok", evidence: "档案与页面共 " + blockers + " 项阻断，页面有 " + findings + " 项建议" },
    { id: "geo.sources", area: "seo-geo", title: "GEO · 问答依据", next: "products",
      status: gaps ? "review" : dossier.products.some(p => p.faqs.length) ? "ok" : "unchecked",
      evidence: gaps ? gaps + " 条产品问答未注明来源" : dossier.products.some(p => p.faqs.length) ?
        "问答来源字段齐全，仍需核实原文" : "暂无产品问答" },
    { id: "seo.live", area: "seo-geo", title: "单页 HTML 抽检", next: "seo-geo",
      status: !live ? "unchecked" : live.blockers ? "blocked" : live.recommendations ? "review" : "ok",
      evidence: live ? live.collectedAt + " · " + live.provider + " · 仅抽检 1 页，" + live.blockers + " 项阻断，" +
        live.recommendations + " 项建议，未测收录与性能" : "当前清单暂无本站页面抽检，未测收录或性能" },
    { id: "maintain.links", area: "maintain", title: "链接与语言回链", next: "maintain",
      status: !maintenance?.executed_at ? "unchecked" : maintenance.snapshot_stale ? "review" : broken ? "blocked" : "ok",
      evidence: !maintenance?.executed_at ? "尚无后台巡检记录" : maintenance.snapshot_stale ? "资料或页面已变化，请重新巡检" :
        "上次扫描 " + maintenance.scanned_pages + " 页，发现 " + broken + " 处链接问题" },
    { id: "maintain.faq", area: "maintain", title: "内容审批", next: "maintain",
      status: pending ? "review" : "ok", evidence: pending ? pending + " 条 FAQ 等待人工审核" : "暂无待审 FAQ" },
  ];
  const revision = createHash("sha256").update(JSON.stringify([
    dossier, { ...site, generatedAt: undefined }, maintenance?.executed_at, live, checks,
  ])).digest("hex");
  const agent = getAgentStatus();
  return WorkspaceSnapshotSchema.parse({
    schema_version: 1, tenant_id: slug, revision, checks,
    checked_at: new Date().toISOString(), maintenance_at: maintenance?.executed_at ?? null,
    automation: {
      shared_bot: process.env.SITEFORGE_SHARED_REVIEWER === "1",
      mastra: agent.configured ? "configured" : "not_connected",
      engine: agent.engine, crawler: getCrawlerStatus(),
      bot: getRakazoStatus().configured ? "configured" : "not_connected", access: "read_only",
    },
  });
}
