import type { NextRequest } from "next/server";
import { CreateSiteFromDossierInputSchema } from "@siteforge/contracts";
import {
  handleAdminApiError,
  okJson,
  AdminHttpError,
  requireSession,
} from "../../../../lib/admin-auth";
import { adminCrawlAccess } from "../../../../lib/metered-crawl";
import {
  createAndProvisionSite,
  listAuthorizedSites,
} from "../../../../lib/admin-service";

/** 返回当前登录账号有权访问的租户站点列表。 */
export async function GET(req: NextRequest) {
  try {
    const session = requireSession(req);
    const sites = await listAuthorizedSites(session);
    return okJson(sites);
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 核对管理员权限及企业资料后生成站点。 */
export async function POST(req: NextRequest) {
  try {
    const access = adminCrawlAccess(req);
    const input = CreateSiteFromDossierInputSchema.safeParse(await req.json().catch(() => null));
    if (!input.success) throw new AdminHttpError(400, "请检查企业资料与建站参数格式");
    const created = await createAndProvisionSite(input.data, access);
    return okJson(created, 201);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
