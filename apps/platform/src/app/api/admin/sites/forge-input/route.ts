import type { NextRequest } from "next/server";
import { ForgeInputSourceSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../../lib/admin-auth";
import { prepareForgeInput } from "../../../../../lib/forge-input";

/** 为管理员准备原始资料副本，不在此接口提交任务或调用模型。 */
export async function POST(req: NextRequest) {
  try {
    const admin = requireAdminSession(req);
    const input = ForgeInputSourceSchema.safeParse(await req.json().catch(() => null));
    if (!input.success) throw new AdminHttpError(400, "请检查资料来源和当前站点版本");
    const response = okJson(await prepareForgeInput(input.data, admin.username));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
