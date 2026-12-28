import { NextResponse, type NextRequest } from "next/server";
import { generateCompliantRobotsTxt } from "@siteforge/generator";
import {
  loadTenantMachinePayload,
  recordSiteCrawlerHit,
} from "../../../../lib/site-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 动态输出遵循 RULE-2026-001 与 RULE-2026-007 策略的单租户 robots.txt 并采集爬虫遥测。 */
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

  const body = generateCompliantRobotsTxt(
    payload.site.domain,
    payload.policy.botPolicy
  );

  if (req.headers.get("x-siteforge-telemetry-probe") !== "1") {
    recordSiteCrawlerHit(tenantId, {
      userAgent: req.headers.get("user-agent") ?? "",
      path: "/robots.txt",
      status: 200,
      ttfbMs: Math.max(1, Date.now() - startedAt),
      source: "live_traffic",
    });
  }

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}
