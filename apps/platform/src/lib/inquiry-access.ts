/** 独立站必须显式绑定站点与来源。预检只允许公开 JSON 询盘，内部探针与后台鉴权不参与跨域。 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { validateCrawlTarget } from "@siteforge/adapters";
import type { TenantWorkspacePaths } from "@siteforge/generator";
import { fileSetHash } from "./build-files";

const Receipt = z.object({
  id: z.string().uuid(), approved: z.boolean(), dossier_hash: z.string().length(64), domain: z.string().url(),
  actor: z.string(), at: z.string().datetime(),
});

/** 只接受精确的 HTTPS 公网源。禁止通配符、路径、端口和凭据。 */
function allowedOrigin(origin: string, slug?: string) {
  try {
    const url = validateCrawlTarget(origin);
    if (url.protocol !== "https:" || url.port || url.origin !== origin) return false;
    const map = z.record(z.string()).parse(JSON.parse(process.env.SITEFORGE_INQUIRY_ORIGINS || "{}"));
    return slug ? Object.hasOwn(map, slug) && map[slug] === origin : Object.values(map).includes(origin);
  } catch { return false; }
}

/** 浏览器预检不返回凭据许可，实际提交还要核验租户与来源的对应关系。 */
export function inquiryPreflight(req: Request) {
  const origin = req.headers.get("origin");
  const fields = req.headers.get("access-control-request-headers")?.toLowerCase().split(",") ?? [];
  const valid = origin && allowedOrigin(origin) && req.headers.get("access-control-request-method") === "POST" &&
    fields.every(field => field.trim() === "content-type");
  return new NextResponse(null, { status: valid ? 204 : 403, headers: {
    Vary: "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
    ...(valid ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "300" } : {}),
  } });
}

/** 同源 HTML 和服务端回流延续现有校验。仅向绑定的独立站开放跨域 POST。 */
export function inquiryOrigin(req: Request, tenant?: unknown): string | false | undefined {
  const origin = req.headers.get("origin");
  if (!origin) return;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) return false;
    const host = req.headers.get("host") || new URL(req.url).host;
    if (url.host === host) return;
    if (typeof tenant !== "string" || !/^[a-z0-9-]{1,100}$/.test(tenant) || !allowedOrigin(origin, tenant) ||
        req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return false;
    return origin;
  } catch { return false; }
}

/** 查询独立交付批准记录。撤销后保留审计凭据，停止站外回流。 */
export function approvedForgeExport(paths: TenantWorkspacePaths) {
  const file = join(paths.artifactsDir, "forge-export.json");
  if (!existsSync(file)) return;
  const receipt = Receipt.parse(JSON.parse(readFileSync(file, "utf8")));
  return receipt.approved ? receipt : undefined;
}

/** 独立部署只有在工程审批、企业档案、租户域名和实际来源同时匹配时才能回流通用询盘。 */
export function canReceiveForgeInquiry(req: Request, paths: TenantWorkspacePaths, tenant: string) {
  const origin = req.headers.get("origin");
  if (!origin || !allowedOrigin(origin, tenant)) return false;
  const receipt = approvedForgeExport(paths);
  return !!receipt && receipt.domain === origin && receipt.dossier_hash === fileSetHash([paths.dossierFile]);
}
