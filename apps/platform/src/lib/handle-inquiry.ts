import type { CompiledTenantSite } from "@siteforge/contracts";
import { loadCompiledTenantSite, loadPublishedSite } from "./tenant-store";
import { NextResponse, type NextRequest } from "next/server";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { resolveWorkspaceRoot } from "./admin-auth";
import { deployment } from "./release-store";

/** 接收公开工程询盘或外部独立站回流 Webhook，经防蜜罐校验后归档至对应工作区 dossier/inquiries/。 */
export async function handleInquiry(req: NextRequest, preview?: CompiledTenantSite) {
  const input: unknown = await req.json().catch(() => null);
  const invalid = () => NextResponse.json({ ok: false, error: "Invalid inquiry fields." }, { status: 400 });
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.values(input).some((v) => typeof v !== "string")) return invalid();
  const body = input as Record<string, string>;
  if (body.company_website_fax?.trim()) return NextResponse.json({ ok: true, filtered: true });
  const tenantId = body.tenantId;
  const fullName = body.fullName?.trim();
  const email = body.email?.trim();
  const requirements = body.requirements?.trim();
  if (!tenantId || !/^[a-z0-9-]{1,100}$/.test(tenantId) || !fullName || fullName.length > 120 ||
      !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !requirements || requirements.length < 10 || requirements.length > 2000 ||
      (body.phone?.length ?? 0) > 80) return invalid();
  const hasProduct = !!(body.sourcePage || body.productName || body.sku || body.specifications);
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, tenantId);
  // 仅未迁移的独立站兼容旧的通用回流。未批准的新建站点不能写正式询盘。
  const site = preview ?? loadPublishedSite(tenantId) ??
    (!hasProduct && !deployment(paths) ? await loadCompiledTenantSite(tenantId) : null);
  if (!site || site.tenantId !== tenantId) return invalid();
  const locale = body.locale || site.defaultLocale;
  if (!site.locales.includes(locale)) return invalid();
  let context: Record<string, string> = {};
  if (hasProduct) {
    const page = site.pages.find((p) => p.route === body.sourcePage && p.pageType === "product-detail" && p.route.startsWith("/" + locale + "/"));
    const props = page?.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props as Record<string, unknown> | undefined;
    const expected = props?.product as Record<string, string> | undefined;
    if (!expected || ["productName", "sku", "specifications", "sourcePage"].some((key) => body[key] !== expected[key])) return invalid();
    context = expected;
  }
  if (preview) return NextResponse.json({ ok: true, preview: true }, { headers: { "Cache-Control": "no-store" } });
  const targetFile = existsSync(paths.dossierDir)
    ? paths.inquiriesFile
    : join(root, "apps", "platform", "data", "inquiries", `${tenantId}.jsonl`);

  mkdirSync(
    existsSync(paths.dossierDir)
      ? paths.inquiriesDir
      : join(root, "apps", "platform", "data", "inquiries"),
    { recursive: true }
  );

  const record = {
    receivedAt: new Date().toISOString(),
    tenantId,
    locale,
    ...context,
    fullName,
    email,
    phone: body.phone || "",
    requirements,
  };
  appendFileSync(targetFile, JSON.stringify(record) + "\n", "utf-8");

  return NextResponse.json({ ok: true });
}
