import { NextResponse, type NextRequest } from "next/server";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { resolveWorkspaceRoot } from "../../../lib/admin-auth";

/** 接收公开工程询盘或外部独立站回流 Webhook，经防蜜罐校验后归档至对应工作区 dossier/inquiries/。 */
export async function POST(req: NextRequest) {
  const body = (await req.json()) as Record<string, string>;

  if (body.company_website_fax && body.company_website_fax.trim() !== "") {
    return NextResponse.json({ ok: true, filtered: true });
  }

  const tenantId = (body.tenantId || "unknown").replace(/[^a-z0-9-]/gi, "");
  const fullName = (body.fullName || "").trim();
  const email = (body.email || "").trim();
  const requirements = (body.requirements || "").trim();

  if (!fullName || !email.includes("@") || requirements.length < 5) {
    return NextResponse.json(
      { ok: false, error: "Invalid inquiry fields." },
      { status: 400 }
    );
  }

  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, tenantId);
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
    receivedAt: body.receivedAt || new Date().toISOString(),
    tenantId,
    locale: body.locale || "en",
    fullName,
    email,
    phone: body.phone || "",
    requirements,
  };
  appendFileSync(targetFile, JSON.stringify(record) + "\n", "utf-8");

  return NextResponse.json({ ok: true });
}
