import type { NextRequest } from "next/server";
import { ForgeCaptureRequestSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../../../lib/admin-auth";
import { forgeCapturePair } from "../../../../../../lib/forge-compare";

/** 当前管理员可读取两个已验证候选的同一设备截图，页面请求不接受任何磁盘位置。 */
export async function POST(req: NextRequest) {
  try {
    const admin = requireAdminSession(req);
    const input = ForgeCaptureRequestSchema.safeParse(await req.json().catch(() => null));
    if (!input.success) throw new AdminHttpError(400, "请检查站点版本和截图类型");
    const response = okJson(await forgeCapturePair(input.data, admin.username));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
