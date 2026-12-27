import { NextResponse, type NextRequest } from "next/server";
import { appendFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import dossier from "../../../data/dossier.json";

export async function POST(req: NextRequest) {
  const input: unknown = await req.json().catch(() => null);
  const invalid = () => NextResponse.json({ ok: false, error: "Invalid inquiry fields." }, { status: 400 });
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.values(input).some((v) => typeof v !== "string")) return invalid();
  const body = input as Record<string, string>;
  if (body.company_website_fax?.trim()) return NextResponse.json({ ok: true, filtered: true });
  const fullName = body.fullName?.trim();
  const email = body.email?.trim();
  const requirements = body.requirements?.trim();
  const locale = body.locale || dossier.defaultLocale;
  if (!fullName || fullName.length > 120 || !email || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !requirements ||
      requirements.length < 10 || requirements.length > 2000 ||
      !dossier.locales.includes(locale)) return invalid();

  const outDir = resolve(process.cwd(), "data", "inquiries");
  mkdirSync(outDir, { recursive: true });
  const record = {
    receivedAt: new Date().toISOString(),
    tenantId: dossier.tenantId,
    locale,
    fullName,
    email,
    phone: body.phone || "",
    productName: body.productName || "",
    sku: body.sku || "",
    sourcePage: body.sourcePage || "",
    requirements,
  };
  appendFileSync(join(outDir, `${dossier.tenantId}.jsonl`), JSON.stringify(record) + "\n", "utf8");

  const webhook = process.env.SITEFORGE_WEBHOOK_URL?.trim();
  if (webhook) {
    void fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
    }).catch(() => undefined);
  }
  return NextResponse.json({ ok: true });
}
