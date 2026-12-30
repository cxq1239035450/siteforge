import type { NextRequest } from "next/server";
import { MaintenanceCopilotCommandRequestSchema } from "@siteforge/contracts";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import { handleMaintenanceCopilotCommand } from "../../../../../../lib/maintenance-copilot";
import { getOperationsWallState } from "../../../../../../lib/operations-wall";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_DAYS = new Set([7, 14, 30, 90]);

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

/** 查询已授权站点的 AI 运营指挥塔全量聚合态势（5 名 AI 专员、拍板台卡片与运行脉搏）。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    validateSlug(slug);
    const days = parseDaysParam(req, 30);
    const state = await getOperationsWallState(slug, session, days);
    const response = okJson(state);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 执行站点 AI 运营指挥塔的多 Agent 对话派单、拍板执行、自主度切换与一键撤销操作。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    validateSlug(slug);
    const rawBody: unknown = await req.json();
    const input = MaintenanceCopilotCommandRequestSchema.parse(rawBody);
    const baseOrigin = new URL(req.url).origin;
    const result = await handleMaintenanceCopilotCommand(slug, session, input, {
      baseOrigin,
    });
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
