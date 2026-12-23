import type { NextRequest } from "next/server";
import { PREVIEW_COOKIE, previewSite } from "../../../../../lib/build-preview";
import { handleInquiry } from "../../../../../lib/handle-inquiry";

/** 预览试填执行正式字段与产品校验，禁止写入真实询盘。 */
export async function POST(req: NextRequest, context: { params: Promise<{ tenantId: string; runId: string }> }) {
  const { tenantId, runId } = await context.params;
  const site = previewSite(tenantId, runId, req.cookies.get(PREVIEW_COOKIE)?.value);
  if (!site) return new Response(null, { status: 404 });
  return handleInquiry(req, site);
}
