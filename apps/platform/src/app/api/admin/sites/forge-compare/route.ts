import type { NextRequest } from "next/server";
import { ForgeComparisonRequestSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../../lib/admin-auth";
import { compareForgeVersions } from "../../../../../lib/forge-compare";

/** 核对两个已验收的源码站，预览授权仍须按站点和版本单独签发。 */
export async function POST(req: NextRequest) {
  try {
    const admin = requireAdminSession(req);
    const input = ForgeComparisonRequestSchema.safeParse(await req.json().catch(() => null));
    if (!input.success) throw new AdminHttpError(400, "请检查资料来源和当前站点版本");
    const response = okJson(await compareForgeVersions(input.data, admin.username));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
