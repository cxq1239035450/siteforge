import { NextResponse, type NextRequest } from "next/server";
import { generateLlmsTxt } from "@siteforge/generator";
import {
  loadTenantMachinePayload,
  recordSiteCrawlerHit,
} from "../../../../lib/site-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 输出面向 AI 检索的 Markdown SSOT 目录 llms.txt，并附带 X-Robots-Tag: noindex 防索引污染。 */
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

  const markdown = generateLlmsTxt(payload.site, payload.dossier);

  if (req.headers.get("x-siteforge-telemetry-probe") !== "1") {
    recordSiteCrawlerHit(tenantId, {
      userAgent: req.headers.get("user-agent") ?? "",
      path: "/llms.txt",
      status: 200,
      ttfbMs: Math.max(1, Date.now() - startedAt),
      source: "live_traffic",
    });
  }

  return new NextResponse(markdown, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "X-Robots-Tag": "noindex",
      "Cache-Control": "no-cache",
    },
  });
}
