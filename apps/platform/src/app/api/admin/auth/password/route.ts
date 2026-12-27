import type { NextRequest } from "next/server";
import { ChangeOwnPasswordRequestSchema } from "@siteforge/contracts";
import {
  changeOwnPassword,
  getSessionTokenIdFromRequest,
  handleAdminApiError,
  okJson,
  requireSession,
} from "../../../../../lib/admin-auth";

/** 当前登录账号自助修改个人密码，保留当前会话并注销其他设备会话。 */
export async function POST(req: NextRequest) {
  try {
    const session = requireSession(req);
    const input = ChangeOwnPasswordRequestSchema.parse(await req.json());
    const tokenId = getSessionTokenIdFromRequest(req);
    const result = changeOwnPassword(
      session,
      input.current_password,
      input.new_password,
      tokenId
    );
    return okJson(result);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
