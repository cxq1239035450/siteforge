import type { NextRequest } from "next/server";
import { UpdateTenantAccountSitesInputSchema } from "@siteforge/contracts";
import {
  deleteTenantSubAccount,
  handleAdminApiError,
  okJson,
  requireAdminSession,
  updateTenantSubAccountSites,
} from "../../../../../lib/admin-auth";

/** 更新租户子账号的授权站点列表（仅管理员可调用）。 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminSession(req);
    const { id } = await params;
    const input = UpdateTenantAccountSitesInputSchema.parse(await req.json());
    const updated = updateTenantSubAccountSites(
      Number(id),
      input.assigned_sites
    );
    return okJson(updated);
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 删除租户子账号并立即撤销其活跃会话（仅管理员可调用）。 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminSession(req);
    const { id } = await params;
    deleteTenantSubAccount(Number(id));
    return okJson({ deleted: true });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
