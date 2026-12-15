import { NextResponse, type NextRequest } from "next/server";
import { appendFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import siteData from "../../../data/site.json";

/** 独立站自带防垃圾蜜罐询盘接收接口，支持本地持久化与可选总控台 Webhook 回流。 */
export async function POST(req: NextRequest) {
  const body = (await req.json()) as Record<string, string>;

  if (body.company_website_fax && body.company_website_fax.trim() !== "") {
    return NextResponse.json({ ok: true, filtered: true });
  }

  const fullName = (body.fullName || "").trim();
  const email = (body.email || "").trim();
  const requirements = (body.requirements || "").trim();

  if (!fullName || !email.includes("@") || requirements.length < 5) {
    return NextResponse.json(
      { ok: false, error: "Invalid inquiry fields." },
      { status: 400 }
    );
  }

  const outDir = resolve(process.cwd(), "data", "inquiries");
  mkdirSync(outDir, { recursive: true });
  const record = {
    receivedAt: new Date().toISOString(),
    tenantId: siteData.tenantId,
    locale: body.locale || siteData.defaultLocale || "en",
    fullName,
    email,
    phone: body.phone || "",
    requirements,
  };
  appendFileSync(
    join(outDir, `${siteData.tenantId}.jsonl`),
    JSON.stringify(record) + "\n",
    "utf-8"
  );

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
