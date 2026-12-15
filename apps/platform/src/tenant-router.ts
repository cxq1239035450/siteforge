/**
 * Multi-Tenant Hostname Resolver (借鉴 github.com/vercel/platforms)
 * - 支持独立客户域名 (如 example-automation.com)
 * - 支持本地多租户子域名 (如 demo-industrial.localhost:3111)
 * - 严禁基于访客 IP 或 Accept-Language 强制 302 跳转（保障 Googlebot 与 AI 爬虫跨语种完整收录）
 */
export interface TenantRegistryEntry {
  tenantId: string;
  domain: string;
  locales: string[];
  defaultLocale: string;
  hostnames: string[];
}

export interface TenantRoutingMatch {
  hostname: string;
  tenantId: string;
  locale: string;
  internalRewritePath: string;
}

const CONTROL_PLANE_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "localhost:3111",
  "127.0.0.1:3111",
  "admin.siteforge.local",
]);

export function resolveMultiTenantRequest(
  hostname: string,
  pathname: string,
  registryTenants: Record<string, TenantRegistryEntry>,
  hostnameMap: Record<string, string>
): TenantRoutingMatch | null {
  const cleanHost = hostname.toLowerCase();
  if (
    CONTROL_PLANE_HOSTS.has(cleanHost) ||
    /^(?:localhost|127\.0\.0\.1):\d+$/.test(cleanHost)
  ) {
    return null; // 进入 SiteForge 总控台与 GEO Checker 界面
  }

  // 1. 精确匹配域名表
  let tenantId = hostnameMap[cleanHost];

  // 2. 支持 <tenantId>.localhost:3111 通配开发子域名
  if (!tenantId) {
    const localSubMatch = cleanHost.match(/^([a-z0-9-]+)\.localhost(?::\d+)?$/);
    if (localSubMatch && registryTenants[localSubMatch[1]]) {
      tenantId = localSubMatch[1];
    }
  }

  if (!tenantId) return null;
  const tenant = registryTenants[tenantId];
  if (!tenant) return null;

  const segments = pathname.split("/").filter(Boolean);
  const firstSegment = segments[0];
  const hasExplicitLocale =
    firstSegment !== undefined && tenant.locales.includes(firstSegment);

  const locale = hasExplicitLocale ? firstSegment : tenant.defaultLocale;
  const restPath = hasExplicitLocale
    ? segments.slice(1).join("/")
    : segments.join("/");

  return {
    hostname: cleanHost,
    tenantId: tenant.tenantId,
    locale,
    internalRewritePath: `/sites/${tenant.tenantId}/${locale}${restPath ? `/${restPath}` : ""}`,
  };
}
