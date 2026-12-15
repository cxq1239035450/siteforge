import { NextResponse, type NextRequest } from "next/server";
import { adminCrawlAccess, meteredCrawl } from "../../../lib/metered-crawl";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { loadCompiledTenantSite } from "../../../lib/tenant-store";

import { AdminHttpError, requireAdminSession, requireSiteAccess, handleAdminApiError } from "../../../lib/admin-auth";

/** 兼容旧检查入口，沿用站点授权及管理员外部页面权限。 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    mode?: "tenant" | "url" | "raw-html";
    tenantId?: string;
    url?: string;
    html?: string;
  };

  try {
    if (!body || typeof body !== "object") throw new AdminHttpError(400, "请提供有效审计参数");
    if (body.mode === "url" || body.mode === "raw-html") requireAdminSession(req);
    else requireSiteAccess(req, body.tenantId || "demo-industrial");
    if (body.tenantId !== undefined && (typeof body.tenantId !== "string" || !/^[a-z0-9-]+$/.test(body.tenantId))) {
      throw new AdminHttpError(400, "站点标识无效");
    }
  } catch (error) {
    return handleAdminApiError(error);
  }
  const auditor = new SeoGeoAuditor();

  if (body.mode === "raw-html" && body.html) {
    const report = auditor.auditRawHtmlPage({
      tenantId: body.tenantId || "adhoc-html",
      url: body.url || "https://inline-preview.local/page",
      html: body.html,
    });
    return NextResponse.json({ ok: true, report });
  }

  if (body.mode === "url") {
    try {
      if (typeof body.url !== "string") throw new AdminHttpError(400, "请提供有效网页地址");
      if (body.tenantId) {
        const site = await loadCompiledTenantSite(body.tenantId);
        if (!site || site.tenantId !== body.tenantId) throw new AdminHttpError(404, "站点不存在");
      }
      const page = await meteredCrawl({
        ...adminCrawlAccess(req), tenant: body.tenantId ?? "@platform", url: body.url, purpose: "audit",
      });
      const report = auditor.auditRawHtmlPage({
        tenantId: body.tenantId || new URL(page.url).hostname, url: page.url, html: page.rawHtml,
      });
      return NextResponse.json({ ok: true, report: { ...report, extractionMode: page.mode } });
    } catch (error) {
      const safe = error instanceof AdminHttpError ? error : new AdminHttpError(502, "网页采集失败，未生成审计结论");
      return NextResponse.json({ ok: false, error: safe.message }, { status: safe.status });
    }
  }

  const tenantId = body.tenantId || "demo-industrial";
  const site = await loadCompiledTenantSite(tenantId);
  if (!site) {
    return NextResponse.json(
      { ok: false, error: `Tenant "${tenantId}" not found.` },
      { status: 404 }
    );
  }
  const report = auditor.auditCompiledSite(site);
  return NextResponse.json({ ok: true, report });
}
