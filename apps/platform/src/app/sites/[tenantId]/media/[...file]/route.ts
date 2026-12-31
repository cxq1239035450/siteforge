import type { NextRequest } from "next/server";
import { resolveWorkspaceRoot } from "../../../../../lib/admin-auth";
import { liveDirectory } from "../../../../../lib/release-store";
import { serveStorefrontMedia } from "../../../../../lib/storefront-media";

export const runtime = "nodejs";

/** 公开路由只分发正式版本媒体，透传 If-None-Match 支持 304 协商缓存。 */
export async function GET(req: NextRequest, context: { params: Promise<{ tenantId: string; file: string[] }> }) {
  const { tenantId, file } = await context.params;
  return serveStorefrontMedia(liveDirectory(resolveWorkspaceRoot(), tenantId), file, {
    preview: false,
    request: req,
  });
}
