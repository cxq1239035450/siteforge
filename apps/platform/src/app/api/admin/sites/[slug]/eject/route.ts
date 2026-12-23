import type { NextRequest } from "next/server";
import {
  AdminHttpError, handleAdminApiError,
  okJson,
  requireAdminSession,
} from "../../../../../../lib/admin-auth";
import { WorkspaceOperationSchema } from "@siteforge/contracts";
import { withSiteJobLock } from "../../../../../../lib/site-job-lock";
import { ejectTenantStandalone, syncTenantWorkspace } from "../../../../../../lib/admin-service";

/** 管理员可同步编辑工程，交付只能导出当前审核通过的正式版本。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const admin = requireAdminSession(req);
    const { slug } = await params;
    const input = WorkspaceOperationSchema.safeParse(req.body === null ? {} : await req.json().catch(() => null));
    if (!input.success) throw new AdminHttpError(400, "工程操作参数无效");
    const result = await withSiteJobLock(slug, "build", admin.username, async () => {
      requireAdminSession(req);
      return input.data.action === "sync" ? syncTenantWorkspace(slug) : ejectTenantStandalone(slug);
    });
    return okJson(result);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
