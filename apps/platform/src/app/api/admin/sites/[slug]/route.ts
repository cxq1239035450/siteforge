import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireAdminSession,
} from "../../../../../lib/admin-auth";
import { deleteTenantSite } from "../../../../../lib/admin-service";

/** 管理员删除指定企业站点及其工作区、集群域名注册和租户账号授权引用。 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const admin = requireAdminSession(req);
    const { slug } = await params;
    const result = await deleteTenantSite(slug, admin.username);
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
