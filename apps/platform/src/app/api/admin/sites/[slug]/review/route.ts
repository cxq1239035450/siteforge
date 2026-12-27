import { z } from "zod";
import { ReviewRequestSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession, requireSiteAccess } from "../../../../../../lib/admin-auth";
import { enqueueReview, queueStatus } from "../../../../../../lib/task-queue";
import { cancelTask, latestReview } from "../../../../../../lib/task-store";
import { readReviewWorkspace, reviewerVersion, runReview } from "../../../../../../lib/automation-review";
import { inspectWorkspace } from "../../../../../../lib/workspace";

type Context = { params: Promise<{ slug: string }> };

const PostReviewSchema = ReviewRequestSchema.extend({
  force_restart: z.boolean().optional(),
}).strict();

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
    const actor = requireAdminSession(req);
    const { slug } = await params;
    if (!/^[a-z0-9-]+$/.test(slug)) throw new AdminHttpError(400, "站点标识无效");
    const parsed = PostReviewSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AdminHttpError(400, "请指定复核范围、模式及站点版本");
    const { force_restart: forceRestart, ...reviewInput } = parsed.data;

    let result;
    if (process.env.SITEFORGE_DATABASE_URL?.trim()) {
      let workerReady: boolean;
      try {
        workerReady = await queueStatus();
      } catch (error) {
        if (error instanceof AdminHttpError) throw error;
        throw new AdminHttpError(
          503,
          "任务队列（Redis）暂未连接，无法发起异步复核；请先启动队列服务与执行器，或前往任务中心检查服务连接。"
        );
      }

      const snapshot = await inspectWorkspace(slug);
      if (snapshot.revision !== reviewInput.revision) {
        throw new AdminHttpError(409, "资料已变化，请刷新后复核");
      }

      const existing = await latestReview(slug);
      if (existing && (existing.state === "queued" || existing.state === "running")) {
        const existingOutdated =
          existing.revision !== snapshot.revision ||
          (!!existing.run && existing.run.reviewer_version !== reviewerVersion(existing.run.mode));
        if (existingOutdated) {
          if (existing.state === "queued" || forceRestart) {
            requireAdminSession(req);
            try {
              await cancelTask(slug, existing.id, actor.username);
            } catch (cancelError) {
              if (!(cancelError instanceof AdminHttpError && cancelError.status === 409)) {
                throw cancelError;
              }
            }
          } else {
            throw new AdminHttpError(
              409,
              "本站仍有旧版本复核任务正在执行，请前往任务中心取消旧任务，或开启强制重启后再发起复核"
            );
          }
        }
      }

      result = await enqueueReview(slug, reviewInput, requireAdminSession(req).username);
      if (!workerReady) {
        result = {
          ...result,
          db_warning: "复核任务已入队，但暂未检测到后台执行器在线；请确认执行器（worker）已启动，或前往任务中心取消任务。",
        };
      }
    } else {
      result = await runReview(slug, reviewInput, req.signal, () => requireAdminSession(req));
    }

    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error instanceof AdminHttpError ? error : new AdminHttpError(500, "无法执行本站复核"));
  }
}
