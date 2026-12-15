import { TaskActionSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession, requireSiteAccess } from "../../../../../../lib/admin-auth";
import { changeTask, checkTaskScope, readTaskCenter } from "../../../../../../lib/task-center";

type Context = { params: Promise<{ slug: string }> };

/** 任务、用量和内部探测不可被中间缓存保存。 */
async function response(slug: string, admin: boolean) {
  const result = okJson(await readTaskCenter(slug, admin));
  result.headers.set("Cache-Control", "private, no-store");
  return result;
}

/** 逐请求核验站点授权，平台公共采集仅对管理员开放。 */
export async function GET(req: Request, { params }: Context) {
  try {
    const { slug } = await params;
    const session = slug === "@platform" ? requireAdminSession(req) : requireSiteAccess(req, slug);
    const admin = session.role === "admin";
    await checkTaskScope(slug, admin);
    return await response(slug, admin);
  } catch (error) {
    return handleAdminApiError(error instanceof AdminHttpError ? error : new AdminHttpError(503, "任务中心暂不可用"));
  }
}

/** 管理员可操作该站已有任务、执行只读探测或变更计价与配额。 */
export async function POST(req: Request, { params }: Context) {
  try {
    requireAdminSession(req);
    const { slug } = await params;
    await checkTaskScope(slug, true);
    const action = TaskActionSchema.safeParse(await req.json().catch(() => null));
    if (!action.success) throw new AdminHttpError(400, "任务操作或参数无效");
    await changeTask(slug, requireAdminSession(req).username, action.data);
    requireAdminSession(req);
    return await response(slug, true);
  } catch (error) {
    return handleAdminApiError(error instanceof AdminHttpError ? error : new AdminHttpError(503, "任务操作未完成"));
  }
}
