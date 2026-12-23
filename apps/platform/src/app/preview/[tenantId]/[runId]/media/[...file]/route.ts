import type { NextRequest } from "next/server";
import { previewPaths, PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import { serveStorefrontMedia } from "../../../../../../lib/storefront-media";

/** 候选素材仅在本次预览授权范围内可见。 */
export async function GET(req: NextRequest, context: { params: Promise<{ tenantId: string; runId: string; file: string[] }> }) {
  const { tenantId, runId, file } = await context.params;
  const paths = previewPaths(tenantId, runId, req.cookies.get(PREVIEW_COOKIE)?.value);
  return serveStorefrontMedia(paths?.siteDir ?? null, file, true);
}
