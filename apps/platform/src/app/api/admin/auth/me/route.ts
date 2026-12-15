import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireSession,
} from "../../../../../lib/admin-auth";

/** 返回当前令牌对应的实时账号身份与授权站点列表。 */
export async function GET(req: NextRequest) {
  try {
    const profile = requireSession(req);
    return okJson(profile);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
