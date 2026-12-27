import type { NextRequest } from "next/server";
import { OpsActionSchema } from "@siteforge/contracts";
import { handleAdminApiError, okJson, requireAdminSession } from "../../../../../../lib/admin-auth";
import { applyOperations, siteOperations } from "../../../../../../lib/site-ops";

type Context = { params: Promise<{ slug: string }> };

/** 查询站点运维配置与巡检结果，禁止租户查看集群信息。 */
export async function GET(req: NextRequest, { params }: Context) {
  try {
    requireAdminSession(req);
    const { slug } = await params;
    const response = okJson(await siteOperations(slug));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) { return handleAdminApiError(error); }
}

/** 配置周期与预算，或立即对已授权的正式站点发起检查。 */
export async function POST(req: NextRequest, { params }: Context) {
  try {
    const admin = requireAdminSession(req);
    const { slug } = await params;
    await applyOperations(slug, admin.username, OpsActionSchema.parse(await req.json()));
    return okJson(await siteOperations(slug));
  } catch (error) { return handleAdminApiError(error); }
}
