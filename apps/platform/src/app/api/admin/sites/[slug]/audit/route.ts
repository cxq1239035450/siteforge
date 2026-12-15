import { recordAuditEvidence } from "../../../../../../lib/audit-evidence";
import { adminCrawlAccess, meteredCrawl } from "../../../../../../lib/metered-crawl";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import { loadCompiledTenantSite } from "../../../../../../lib/tenant-store";

/** 对已授权站点或指定页面 URL 分别执行清单或 HTML 检查。 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    if (!/^[a-z0-9-]+$/.test(slug)) throw new AdminHttpError(400, "站点标识无效");
    const body = (await req.json().catch(() => ({}))) as {
      target_url?: string;
    };
    const auditor = new SeoGeoAuditor();

    if (body.target_url !== undefined) {
      if (session.role !== "admin") {
        throw new AdminHttpError(
          403,
          "外部任意 URL 抓取审计仅开放给系统管理员"
        );
      }
      if (typeof body.target_url !== "string" || !/^https?:\/\//i.test(body.target_url.trim()) || !URL.canParse(body.target_url)) {
        throw new AdminHttpError(400, "请输入完整的 HTTP 或 HTTPS 页面网址。");
      }
      const site = await loadCompiledTenantSite(slug);
      if (!site || site.tenantId !== slug) throw new AdminHttpError(404, "站点不存在");
      const page = await meteredCrawl({
        ...adminCrawlAccess(req), tenant: slug, url: body.target_url.trim(), purpose: "audit",
      });
      const report = auditor.auditRawHtmlPage({ tenantId: slug, url: page.url, html: page.rawHtml });
      const checked = { ...report, extractionMode: page.mode };
      if (requireSiteAccess(req, slug).role !== "admin") throw new AdminHttpError(403, "无权保存外部审计");
      return okJson({ ...checked, workspaceEvidenceSaved: recordAuditEvidence(site, body.target_url.trim(), checked) });
    }

    const site = await loadCompiledTenantSite(slug);
    if (!site) {
      throw new AdminHttpError(404, `站点 "${slug}" 尚未编译生成`);
    }
    return okJson(auditor.auditCompiledSite(site));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
