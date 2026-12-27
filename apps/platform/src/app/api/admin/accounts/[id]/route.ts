import type { NextRequest } from "next/server";
import { UpdateAccountRequestSchema } from "@siteforge/contracts";
import {
  AdminHttpError,
  deleteTenantSubAccount,
  handleAdminApiError,
  okJson,
  requireAdminSession,
  updateAccount,
} from "../../../../../lib/admin-auth";

/** 严格解析并校验路由参数中的正整数账号 ID。 */
function parseAccountId(rawId: string): number {
  const trimmed = rawId.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new AdminHttpError(400, "无效的账号 ID");
  }
  const id = Number(trimmed);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AdminHttpError(400, "无效的账号 ID");
  }
  return id;
}

/** 统一处理账号资料、站点授权、启停状态及密码重置更新请求。 */
async function handleUpdateAccount(
  req: NextRequest,
  params: Promise<{ id: string }>
) {
  try {
    const actor = requireAdminSession(req);
    const { id } = await params;
    const accountId = parseAccountId(id);
    const input = UpdateAccountRequestSchema.parse(await req.json());
    const updated = updateAccount(accountId, input, actor);
    return okJson(updated);
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 更新账号资料、授权站点、启停状态或重置密码（兼容旧版仅更新 assigned_sites）。 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return handleUpdateAccount(req, params);
}

/** 局部更新账号资料、授权站点、启停状态或重置密码（仅管理员可调用）。 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return handleUpdateAccount(req, params);
}

/** 删除租户子账号并立即撤销其活跃会话，内置自锁防护（仅管理员可调用）。 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const actor = requireAdminSession(req);
    const { id } = await params;
    const accountId = parseAccountId(id);
    deleteTenantSubAccount(accountId, actor);
    return okJson({ deleted: true });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
