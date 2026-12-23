import type { NextRequest } from "next/server";
import { resolveWorkspaceRoot } from "../../../../../lib/admin-auth";
import { liveDirectory } from "../../../../../lib/release-store";
import { serveStorefrontMedia } from "../../../../../lib/storefront-media";

export const runtime = "nodejs";

/** 公开路由只分发正式版本媒体。 */
export async function GET(_req: NextRequest, context: { params: Promise<{ tenantId: string; file: string[] }> }) {
  const { tenantId, file } = await context.params;
  return serveStorefrontMedia(liveDirectory(resolveWorkspaceRoot(), tenantId), file);
}
