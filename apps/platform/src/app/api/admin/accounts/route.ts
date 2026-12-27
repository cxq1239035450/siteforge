import type { NextRequest } from "next/server";
import { CreateTenantAccountInputSchema } from "@siteforge/contracts";
import {
  createTenantSubAccount,
  handleAdminApiError,
  listTenantAccounts,
  okJson,
  requireAdminSession,
} from "../../../../lib/admin-auth";

/** 查询全部账号与租户站点分配关系（仅管理员可调用）。 */
export async function GET(req: NextRequest) {
  try {
    requireAdminSession(req);
    return okJson(listTenantAccounts());
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 创建租户子账号并绑定已注册的授权站点（仅管理员可调用）。 */
export async function POST(req: NextRequest) {
  try {
    requireAdminSession(req);
    const input = CreateTenantAccountInputSchema.parse(await req.json());
    const created = createTenantSubAccount(input, { validateSites: true });
    return okJson(created, 201);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
