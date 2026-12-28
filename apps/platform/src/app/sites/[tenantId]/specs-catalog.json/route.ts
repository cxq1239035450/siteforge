import { NextResponse, type NextRequest } from "next/server";
import { generateSpecsCatalogJson } from "@siteforge/generator";
import {
  loadTenantMachinePayload,
  recordSiteCrawlerHit,
} from "../../../../lib/site-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 输出结构化 SKU 规格 JSON 端点 specs-catalog.json，并附带 X-Robots-Tag: noindex 防索引污染。 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ tenantId: string }> }
) {
  const startedAt = Date.now();
  const { tenantId } = await context.params;
  const payload = loadTenantMachinePayload(tenantId);
  if (!payload) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const json = generateSpecsCatalogJson(payload.site, payload.dossier);

  if (req.headers.get("x-siteforge-telemetry-probe") !== "1") {
    recordSiteCrawlerHit(tenantId, {
      userAgent: req.headers.get("user-agent") ?? "",
      path: "/specs-catalog.json",
      status: 200,
      ttfbMs: Math.max(1, Date.now() - startedAt),
      source: "live_traffic",
    });
  }

  return new NextResponse(json, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Robots-Tag": "noindex",
      "Cache-Control": "no-cache",
    },
  });
}
