import { NextResponse, type NextRequest } from "next/server";
import { generateRssFeedXml } from "@siteforge/generator";
import {
  loadTenantMachinePayload,
  recordSiteCrawlerHit,
} from "../../../../lib/site-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 输出单租户产品与内容更新 RSS 2.0 订阅源并采集爬虫遥测。 */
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

  const xml = generateRssFeedXml(payload.site, payload.dossier);

  if (req.headers.get("x-siteforge-telemetry-probe") !== "1") {
    recordSiteCrawlerHit(tenantId, {
      userAgent: req.headers.get("user-agent") ?? "",
      path: "/rss.xml",
      status: 200,
      ttfbMs: Math.max(1, Date.now() - startedAt),
      source: "live_traffic",
    });
  }

  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}
