import type { NextRequest } from "next/server";
import { LoginParamsSchema } from "@siteforge/contracts";
import {
  authenticateAccount,
  handleAdminApiError,
  okJson,
} from "../../../../../lib/admin-auth";

/** 处理后台账号登录并签发服务端受控会话令牌。 */
export async function POST(req: NextRequest) {
  try {
    const body = LoginParamsSchema.parse(await req.json());
    const result = authenticateAccount(body.username, body.password);
    return okJson(result);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
