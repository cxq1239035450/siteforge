import { ReviewRequestSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession, requireSiteAccess } from "../../../../../../lib/admin-auth";
import { enqueueReview } from "../../../../../../lib/task-queue";
import { readReviewWorkspace, runReview } from "../../../../../../lib/automation-review";

type Context = { params: Promise<{ slug: string }> };

/** 读取本站的检查证据与最近复核，不调用外部服务。 */
export async function GET(req: Request, { params }: Context) {
  try {
    const { slug } = await params;
    const actor = requireSiteAccess(req, slug);
    const data = await readReviewWorkspace(slug);
    if (actor.role !== "admin") {
      if (data.latest?.plan) data.latest.plan.runId = "已隐藏";
      if (data.latest?.review) data.latest.review.runId = "已隐藏";
    }
    const response = okJson(data);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error instanceof AdminHttpError ? error : new AdminHttpError(500, "无法读取本站复核记录"));
  }
}

/** 仅允许管理员向已配置的服务发送指定版本的汇总证据。 */
export async function POST(req: Request, { params }: Context) {
  try {
    requireAdminSession(req);
    const { slug } = await params;
    const input = ReviewRequestSchema.safeParse(await req.json().catch(() => null));
    if (!input.success) throw new AdminHttpError(400, "请指定复核范围、模式及站点版本");
    const result = process.env.SITEFORGE_DATABASE_URL
      ? await enqueueReview(slug, input.data, requireAdminSession(req).username)
      : await runReview(slug, input.data, req.signal, () => requireAdminSession(req));
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error instanceof AdminHttpError ? error : new AdminHttpError(500, "无法执行本站复核"));
  }
}
