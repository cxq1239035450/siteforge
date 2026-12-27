import { NextResponse, type NextRequest } from "next/server";
import type { CompiledTenantSite } from "@siteforge/contracts";
import { listWorkspaceTenantIds } from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { adminCrawlAccess, meteredCrawl } from "../../../lib/metered-crawl";
import { loadCompiledTenantSite } from "../../../lib/tenant-store";
import {
  AdminHttpError,
  handleAdminApiError,
  requireAdminSession,
  requireSession,
  requireSiteAccess,
  resolveWorkspaceRoot,
} from "../../../lib/admin-auth";

type AuditMode = "tenant" | "url" | "raw-html";

/** 判断指定网页是否属于当前站点的域名或预览路径。 */
function matchesSiteOrigin(site: CompiledTenantSite, candidateUrls: string[]): boolean {
  const siteUrl = URL.canParse(site.domain) ? new URL(site.domain) : null;
  const normalizeHost = (host: string) => host.toLowerCase().replace(/^www\./, "");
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
      parsed.pathname === `/sites/${site.tenantId}` ||
      parsed.pathname.startsWith(`/sites/${site.tenantId}/`) ||
      parsed.pathname.startsWith(`/preview/${site.tenantId}/`)
    ) {
      return true;
    }
  }
  return false;
}

/** 构造统一的无缓存兼容错误响应。 */
function errorResponse(status: number, message: string) {
  const res = NextResponse.json({ ok: false, code: status, message, error: message }, { status });
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}

/** 兼容旧检查入口，沿用站点授权及管理员外部页面权限。 */
export async function POST(req: NextRequest) {
  const raw = await req.json().catch(() => null);
  let mode: AuditMode;
  let tenantId: string | undefined;
  let url: string | undefined;
  let html: string | undefined;

  try {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new AdminHttpError(400, "请提供有效审计参数");
    }
    const body = raw as {
      mode?: unknown;
      tenantId?: unknown;
      url?: unknown;
      html?: unknown;
    };
    const requestedMode = body.mode === undefined ? "tenant" : body.mode;
    if (requestedMode !== "tenant" && requestedMode !== "url" && requestedMode !== "raw-html") {
      throw new AdminHttpError(400, "不支持的审计模式，仅支持 tenant、url 或 raw-html");
    }
    mode = requestedMode;

    if (body.tenantId !== undefined) {
      if (typeof body.tenantId !== "string" || !/^[a-z0-9-]+$/.test(body.tenantId)) {
        throw new AdminHttpError(400, "站点标识无效");
      }
      tenantId = body.tenantId;
    }

    if (mode === "url" || mode === "raw-html") {
      requireAdminSession(req);
    } else if (tenantId) {
      requireSiteAccess(req, tenantId);
    } else {
      const session = requireSession(req);
      const available = listWorkspaceTenantIds(resolveWorkspaceRoot()).sort();
      const firstAuthorized =
        session.role === "admin"
          ? available[0]
          : session.assigned_sites.find((slug) => available.includes(slug)) ?? session.assigned_sites[0];
      if (!firstAuthorized) {
        return errorResponse(404, "当前无可审计站点，请先创建站点或指定有效站点标识");
      }
      requireSiteAccess(req, firstAuthorized);
      tenantId = firstAuthorized;
    }

    if (body.url !== undefined) {
      if (typeof body.url !== "string" || !body.url.trim()) {
        throw new AdminHttpError(400, "请提供有效网页地址");
      }
      url = body.url.trim();
    }
    if (body.html !== undefined) {
      if (typeof body.html !== "string") {
        throw new AdminHttpError(400, "请提供字符串格式的 HTML 内容");
      }
      html = body.html;
    }
  } catch (error) {
    return handleAdminApiError(error);
  }

  const auditor = new SeoGeoAuditor();

  if (mode === "raw-html") {
    if (!html || !html.trim()) {
      return errorResponse(400, "raw-html 模式必须提供非空 HTML 内容");
    }
    const report = auditor.auditRawHtmlPage({
      tenantId: tenantId || "adhoc-html",
      url: url || "https://inline-preview.local/page",
      html,
    });
    const res = NextResponse.json({ ok: true, report });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  }

  if (mode === "url") {
    try {
      if (!url) throw new AdminHttpError(400, "请提供有效网页地址");
      let site: CompiledTenantSite | null = null;
      if (tenantId) {
        site = await loadCompiledTenantSite(tenantId);
        if (!site || site.tenantId !== tenantId) throw new AdminHttpError(404, "未找到对应站点");
      }
      const page = await meteredCrawl({
        ...adminCrawlAccess(req), tenant: tenantId ?? "@platform", url, purpose: "audit",
      });
      const expectedLocales =
        site && matchesSiteOrigin(site, [url, page.url]) && Array.isArray(site.locales) && site.locales.length > 0
          ? site.locales
          : undefined;
      const report = auditor.auditRawHtmlPage({
        tenantId: tenantId || new URL(page.url).hostname,
        url: page.url,
        html: page.rawHtml,
        ...(expectedLocales ? { expectedLocales } : {}),
      });
      const res = NextResponse.json({ ok: true, report: { ...report, extractionMode: page.mode } });
      res.headers.set("Cache-Control", "private, no-store");
      return res;
    } catch (error) {
      const safe = error instanceof AdminHttpError ? error : new AdminHttpError(502, "网页采集失败，未生成审计结论");
      return errorResponse(safe.status, safe.message);
    }
  }

  if (!tenantId) {
    return errorResponse(400, "请提供要审计的站点标识");
  }
  const site = await loadCompiledTenantSite(tenantId);
  if (!site || site.tenantId !== tenantId) {
    return errorResponse(404, `未找到站点 "${tenantId}" 或该站点尚未编译生成`);
  }
  const report = auditor.auditCompiledSite(site);
  const res = NextResponse.json({ ok: true, report });
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
