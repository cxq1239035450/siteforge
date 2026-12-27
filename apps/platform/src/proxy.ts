import { deployment, liveDirectory } from "./lib/release-store";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { resolveWorkspaceRoot } from "./lib/admin-auth";
import { NextResponse, type NextRequest } from "next/server";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  resolveMultiTenantRequest,
  type TenantRegistryEntry,
} from "./tenant-router";

const FALLBACK_TENANTS: Record<string, TenantRegistryEntry> = {
  "demo-industrial": {
    tenantId: "demo-industrial",
    domain: "https://example-automation.com",
    locales: ["en", "zh", "vi"],
    defaultLocale: "en",
    hostnames: [
      "example-automation.com",
      "demo-industrial.localhost:3111",
      "demo-industrial.siteforge.local",
    ],
  },
};

const FALLBACK_HOST_MAP: Record<string, string> = {
  "example-automation.com": "demo-industrial",
  "demo-industrial.localhost:3111": "demo-industrial",
  "demo-industrial.siteforge.local": "demo-industrial",
};

/** 与正式发布指针共享同一个工作区根路径，允许把数据挂载在独立卷。 */
function loadFleetRegistry(): {
  tenants: Record<string, TenantRegistryEntry>;
  hostnameMap: Record<string, string>;
} {
  const candidates = [join(resolveWorkspaceRoot(), "apps", "platform", "data", "registry.json")];
  for (const regPath of candidates) {
    if (existsSync(regPath)) {
      try {
        const parsed = JSON.parse(readFileSync(regPath, "utf-8"));
        return {
          tenants: parsed.tenants ?? FALLBACK_TENANTS,
          hostnameMap: parsed.hostnameMap ?? FALLBACK_HOST_MAP,
        };
      } catch {
        // fallback below
      }
    }
  }
  return { tenants: FALLBACK_TENANTS, hostnameMap: FALLBACK_HOST_MAP };
}

/** 按域名分发站点，并向布局传递从路由解析的文档语言。 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const requestHeaders = new Headers(req.headers);
  // 只有命中租户路由时才写入正式域名，直达内部路径的访客不能自行指定。
  requestHeaders.delete("x-siteforge-public-host");
  requestHeaders.set("x-siteforge-locale", "zh-CN");
  if (pathname.startsWith("/preview/")) {
    requestHeaders.set("x-siteforge-locale", pathname.split("/")[4] || "zh-CN");
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    res.headers.set("Cache-Control", "private, no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  }
  if (pathname.startsWith("/sites/")) {
    requestHeaders.set("x-siteforge-locale", pathname.split("/")[3] || "zh-CN");
    return NextResponse.next({request: {headers: requestHeaders}});
  }

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/") ||
    pathname === "/healthz" ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  const host = req.headers.get("host") ?? "localhost:3111";
  const registry = loadFleetRegistry();
  const match = resolveMultiTenantRequest(
    host,
    pathname,
    registry.tenants,
    registry.hostnameMap
  );

  if (!match) {
    return NextResponse.next();
  }

  if (pathname === "/robots.txt" || pathname === "/sitemap.xml") {
    const type = pathname === "/robots.txt" ? "text/plain" : "application/xml";
    const file = pathname.slice(1);
    const active = liveDirectory(resolveWorkspaceRoot(), match.tenantId);
    const path = active && join(active, "public", file);
    if (path && existsSync(path)) {
      return new NextResponse(readFileSync(path, "utf8"), {
        headers: { "Content-Type": type + "; charset=utf-8", "Cache-Control": "no-cache" },
      });
    }
    return new NextResponse(null, { status: 404 });
  }
  requestHeaders.set("x-siteforge-locale", match.locale);
  requestHeaders.set("x-siteforge-public-host", match.hostname);
  const url = new URL(req.url);
  url.pathname = match.internalRewritePath;
  const response = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
  if (req.headers.get("x-siteforge-live-check") === "1") {
    const active = deployment(resolveTenantWorkspacePaths(resolveWorkspaceRoot(), match.tenantId))?.active;
    if (active) response.headers.set("x-siteforge-release", active.id);
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export const config = {
  // 接口不经过 proxy：Next.js 会为经过 proxy 的请求缓存请求体并默认截断到 10 MB，资料压缩包上传会因此失败。
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/).*)"],
};
