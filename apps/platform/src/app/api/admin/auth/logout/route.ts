import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  revokeSessionFromRequest,
} from "../../../../../lib/admin-auth";

/** 撤销当前登录会话令牌。 */
export async function POST(req: NextRequest) {
  try {
    revokeSessionFromRequest(req);
    return okJson({ revoked: true });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
