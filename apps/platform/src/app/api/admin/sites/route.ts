import type { NextRequest } from "next/server";
import {
  CreateSiteFromDossierInputSchema,
  CreateSiteFromMaterialsInputSchema,
} from "@siteforge/contracts";
import {
  handleAdminApiError,
  okJson,
  AdminHttpError,
  requireSession, requireAdminSession,
} from "../../../../lib/admin-auth";
import { enqueueBuild } from "../../../../lib/build-tasks";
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

/** 核对管理员权限及企业资料后提交 AI Agent 源码建站任务；已移除极速标准模式。 */
export async function POST(req: NextRequest) {
  try {
    const admin = requireAdminSession(req);
    const access = adminCrawlAccess(req);
    const body: unknown = await req.json().catch(() => null);
    if (body && typeof body === "object" && "materials" in body) {
      const input = CreateSiteFromMaterialsInputSchema.safeParse(body);
      if (!input.success) throw new AdminHttpError(400, "请检查公司资料草稿与建站参数格式（仅支持 AI Agent 源码建站模式）");
      const forgeInput = { ...input.data, build_track: "forge" as const };
      return okJson({ task: await enqueueBuild(forgeInput.slug, admin.username, {}, forgeInput) }, 202);
    }
    const input = CreateSiteFromDossierInputSchema.safeParse(body);
    if (!input.success) throw new AdminHttpError(400, "请检查企业资料与建站参数格式");
    if (process.env.SITEFORGE_DATABASE_URL) return okJson({ task: await enqueueBuild(input.data.slug, admin.username, {}, input.data) }, 202);
    const created = await createAndProvisionSite(input.data, access);
    return okJson(created, 201);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
