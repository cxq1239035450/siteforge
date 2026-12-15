import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireAdminSession,
} from "../../../../../../lib/admin-auth";
import { ejectTenantStandalone } from "../../../../../../lib/admin-service";

/** 按受管文件哈希安全同步或刷新工作区内的双态独立站工程（仅管理员可调用）。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    requireAdminSession(req);
    const { slug } = await params;
    let force = false;
    try {
      const body = (await req.json()) as { force?: boolean };
      force = Boolean(body?.force);
    } catch {
      force = false;
    }
    const result = await ejectTenantStandalone(slug, { force });
    return okJson(result);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
