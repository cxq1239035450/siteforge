import { isAbsolute, relative } from "node:path";
import type { NextRequest } from "next/server";
import { WorkspaceOperationSchema, type WorkspaceSyncResult } from "@siteforge/contracts";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
  resolveWorkspaceRoot,
} from "../../../../../../lib/admin-auth";
import { assertSiteSlug, withSiteJobLock } from "../../../../../../lib/site-job-lock";
import { ejectTenantStandalone, syncTenantWorkspace } from "../../../../../../lib/admin-service";

/** 将服务端文件系统路径清洗为工作区相对路径，禁止向浏览器泄露宿主机绝对目录结构。 */
function toWorkspaceRelativePath(root: string, targetPath: string, fallback: string): string {
  const rel = relative(root, targetPath).replace(/\\/g, "/");
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return fallback;
  return rel;
}

/** 管理员可同步编辑工程，交付只能导出当前审核通过的正式版本并返回脱敏路径与下载入口。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const admin = requireAdminSession(req);
    const { slug } = await params;
    assertSiteSlug(slug);
    const input = WorkspaceOperationSchema.safeParse(req.body === null ? {} : await req.json().catch(() => null));
    if (!input.success) throw new AdminHttpError(400, "工程操作参数无效");
    const result = await withSiteJobLock(slug, "build", admin.username, async () => {
      requireAdminSession(req);
      return input.data.action === "sync" ? syncTenantWorkspace(slug) : ejectTenantStandalone(slug);
    });
    const root = resolveWorkspaceRoot();
    const sanitized: WorkspaceSyncResult = {
      ...result,
      output_dir: toWorkspaceRelativePath(root, result.output_dir, `output-sites/${slug}`),
      dossier_dir: toWorkspaceRelativePath(root, result.dossier_dir, `workspaces/${slug}/dossier`),
      ...(input.data.action === "sync"
        ? {}
        : { download_url: result.download_url ?? `/api/admin/sites/${slug}/eject/download` }),
    };
    const response = okJson(sanitized);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
