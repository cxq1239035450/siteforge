/**
 * @file 异步资料工作区状态查询与阶段控制接口
 * @description 查询实时处理进度、可读文件目录树与增量事件流；触发启动预处理、取消任务或确认所选目录提取建站草稿。
 */
import type { NextRequest } from "next/server";
import { MaterialIntakeActionSchema } from "@siteforge/contracts";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
} from "../../../../../../lib/admin-auth";
import {
  cancelMaterialIntake,
  confirmMaterialIntakeSelection,
  getMaterialIntakeDetail,
  startMaterialIntakeNormalization,
} from "../../../../../../lib/material-intake-workspace";

export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ intakeId: string }>;
}

/** 读取指定资料工作区的进度、可读目录树与事件日志。 */
export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const session = requireAdminSession(req);
    const { intakeId } = await context.params;
    const afterRaw = Number(req.nextUrl.searchParams.get("after_seq") ?? "0");
    const afterSeq = Number.isFinite(afterRaw) && afterRaw > 0 ? Math.floor(afterRaw) : 0;
    return okJson(getMaterialIntakeDetail(intakeId, session.username, afterSeq));
  } catch (err) {
    return handleAdminApiError(err);
  }
}

/** 提交工作区阶段动作：start（启动解压与标准化）、confirm（确认可读目录并提取草稿）或 cancel（取消任务）。 */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const session = requireAdminSession(req);
    const { intakeId } = await context.params;
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new AdminHttpError(400, "请求体必须为有效 JSON");
    }
    const parsed = MaterialIntakeActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AdminHttpError(
        400,
        parsed.error.issues[0]?.message ?? "不支持的工作区操作参数"
      );
    }
    const action = parsed.data;
    if (action.action === "start") {
      return okJson(
        startMaterialIntakeNormalization(intakeId, session.username),
        202
      );
    }
    if (action.action === "cancel") {
      return okJson(cancelMaterialIntake(intakeId, session.username));
    }
    return okJson(
      confirmMaterialIntakeSelection(intakeId, session.username, action.selected_paths),
      202
    );
  } catch (err) {
    return handleAdminApiError(err);
  }
}
