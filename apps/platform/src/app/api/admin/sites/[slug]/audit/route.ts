import type { CompiledTenantSite } from "@siteforge/contracts";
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

/** 判断被抽检 URL 是否归属当前站点域名或托管预览路径，以启用多语种 hreflang 核验。 */
function matchesCompiledSiteTarget(site: CompiledTenantSite, candidateUrls: string[]): boolean {
  const siteUrl = URL.canParse(site.domain) ? new URL(site.domain) : null;
  const normalizeHost = (host: string) => host.toLowerCase().replace(/^www\./, "");
  const sitePrefix = `/sites/${site.tenantId}`;
  const previewPrefix = `/preview/${site.tenantId}/`;
  for (const raw of candidateUrls) {
    if (!URL.canParse(raw)) continue;
    const parsed = new URL(raw);
    if (
      siteUrl &&
      (parsed.origin === siteUrl.origin || normalizeHost(parsed.hostname) === normalizeHost(siteUrl.hostname))
    ) {
      return true;
    }
    if (
      parsed.pathname === sitePrefix ||
      parsed.pathname.startsWith(sitePrefix + "/") ||
      parsed.pathname.startsWith(previewPrefix)
    ) {
      return true;
    }
  }
  return false;
}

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
      const trimmedUrl = body.target_url.trim();
      const site = await loadCompiledTenantSite(slug);
      if (!site || site.tenantId !== slug) throw new AdminHttpError(404, "站点不存在");
      const page = await meteredCrawl({
        ...adminCrawlAccess(req), tenant: slug, url: trimmedUrl, purpose: "audit",
      });
      const expectedLocales =
        matchesCompiledSiteTarget(site, [trimmedUrl, page.url]) && Array.isArray(site.locales) && site.locales.length > 0
          ? site.locales
          : undefined;
      const report = auditor.auditRawHtmlPage({
        tenantId: slug,
        url: page.url,
        html: page.rawHtml,
        ...(expectedLocales ? { expectedLocales } : {}),
      });
      const checked = { ...report, extractionMode: page.mode };
      if (requireSiteAccess(req, slug).role !== "admin") throw new AdminHttpError(403, "无权保存外部审计");
      const response = okJson({ ...checked, workspaceEvidenceSaved: recordAuditEvidence(site, trimmedUrl, checked) });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }

    const site = await loadCompiledTenantSite(slug);
    if (!site) {
      throw new AdminHttpError(404, `站点 "${slug}" 尚未编译生成`);
    }
    const response = okJson(auditor.auditCompiledSite(site));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
