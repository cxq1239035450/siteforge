import { NextResponse, type NextRequest } from "next/server";
import { SiteGeneratorEngine } from "@siteforge/generator";
import {
  loadTenantMachinePayload,
  recordSiteCrawlerHit,
} from "../../../../lib/site-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 动态输出带 lastmod 与多语种双向 hreflang 声明的单租户 XML Sitemap 并采集爬虫遥测。 */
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

  const generator = new SiteGeneratorEngine();
  const xml = generator.generateSitemapXml(payload.site);

  if (req.headers.get("x-siteforge-telemetry-probe") !== "1") {
    recordSiteCrawlerHit(tenantId, {
      userAgent: req.headers.get("user-agent") ?? "",
      path: "/sitemap.xml",
      status: 200,
      ttfbMs: Math.max(1, Date.now() - startedAt),
      source: "live_traffic",
    });
  }

  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}
