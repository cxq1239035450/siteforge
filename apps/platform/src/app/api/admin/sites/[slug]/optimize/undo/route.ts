import type { NextRequest } from "next/server";
import { handleAdminApiError, okJson, requireAdminSession } from "../../../../../../../lib/admin-auth";
import { assertSiteSlug } from "../../../../../../../lib/site-job-lock";
import { undoOptimize } from "../../../../../../../lib/site-optimizer";

/** 管理员撤销最近一次对话改动。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const admin = requireAdminSession(req);
    assertSiteSlug(slug);
    return okJson(await undoOptimize(slug, admin.username));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
