import type { NextRequest } from "next/server";
import { z } from "zod";
import { UpdateBotPolicyRequestSchema } from "@siteforge/contracts";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import {
  getSiteAnalyticsDashboard,
  redactAnalyticsForRole,
  rollbackSiteRobotsPolicy,
  runLiveBotProbe,
  updateSiteSeoPolicy,
} from "../../../../../../lib/site-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_DAYS = new Set([7, 14, 30, 90]);

const AnalyticsPostBodySchema = z
  .object({
    action: z.enum(["probe", "refresh_l8", "rollback_robots"]).default("probe"),
    days: z.number().int().min(1).max(90).optional(),
  })
  .strict();

/** 解析查询参数中的统计窗口天数，默认 30 天并兼容 7/14/30/90。 */
function parseDaysParam(req: NextRequest, fallback = 30): number {
  const raw = new URL(req.url).searchParams.get("days");
  if (!raw) return fallback;
  const num = Number(raw);
  if (!Number.isInteger(num)) return fallback;
  if (ALLOWED_DAYS.has(num)) return num;
  return Math.min(90, Math.max(1, num));
}

/** 校验路由站点标识格式，防止路径遍历。 */
function validateSlug(slug: string): void {
  if (!/^[a-z0-9-]+$/.test(slug)) {
    throw new AdminHttpError(400, "站点标识无效");
  }
}

/** 查询已授权站点的每日爬虫遥测、L1–L8 八层评测趋势、站点结构与询盘 AI 归因看板。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    validateSlug(slug);
    const days = parseDaysParam(req, 30);
    const response = okJson(
      redactAnalyticsForRole(await getSiteAnalyticsDashboard(slug, days), session.role)
    );
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 执行今日多爬虫 HTTP 探针拨测、刷新 L1–L8 八层体检快照或一键回滚 robots.txt 策略。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    validateSlug(slug);
    const rawBody: unknown = await req.json().catch(() => ({}));
    const body = AnalyticsPostBodySchema.parse(
      rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
        ? rawBody
        : {}
    );
    if (body.action === "rollback_robots" && session.role !== "admin") {
      throw new AdminHttpError(403, "抓取策略只能由管理员修改");
    }
    const days = body.days ?? parseDaysParam(req, 30);

    let data;
    if (body.action === "refresh_l8") {
      data = await getSiteAnalyticsDashboard(slug, days, {
        forceRefreshSnapshot: true,
      });
    } else if (body.action === "rollback_robots") {
      data = await rollbackSiteRobotsPolicy(slug, session.username, days);
    } else {
      const origin = new URL(req.url).origin;
      data = await runLiveBotProbe(slug, origin, days);
    }

    const response = okJson(redactAnalyticsForRole(data, session.role));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员更新站点的 RULE-2026-001/007 爬虫分流策略、生命周期覆盖与负面业务边界声明。 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireAdminSession(req);
    validateSlug(slug);
    const input = UpdateBotPolicyRequestSchema.parse(await req.json());
    const days = parseDaysParam(req, 30);
    const data = await updateSiteSeoPolicy(slug, session.username, input, days);
    const response = okJson(redactAnalyticsForRole(data, session.role));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
