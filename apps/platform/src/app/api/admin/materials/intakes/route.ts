/**
 * @file 异步建站资料工作区列表与会话创建接口
 * @description 管理员查询近期资料预处理任务，或初始化大体积（~200 MB）资料包流式上传工作区。
 */
import type { NextRequest } from "next/server";
import { CreateMaterialIntakeInputSchema } from "@siteforge/contracts";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
} from "../../../../../lib/admin-auth";
import {
  createMaterialIntakeSession,
  listMaterialIntakes,
} from "../../../../../lib/material-intake-workspace";

export const runtime = "nodejs";

/** 获取当前管理员最近的资料导入工作区列表。 */
export async function GET(req: NextRequest) {
  try {
    const session = requireAdminSession(req);
    return okJson(listMaterialIntakes(session.username));
  } catch (err) {
    return handleAdminApiError(err);
  }
}

/** 创建新的异步资料预处理工作区会话。 */
export async function POST(req: NextRequest) {
  try {
    const session = requireAdminSession(req);
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      throw new AdminHttpError(400, "请求体必须为有效 JSON");
    }
    const parsed = CreateMaterialIntakeInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AdminHttpError(
        400,
        parsed.error.issues[0]?.message ?? "资料会话创建参数不合法"
      );
    }
    const job = createMaterialIntakeSession(session.username, parsed.data);
    return okJson(job, 201);
  } catch (err) {
    return handleAdminApiError(err);
  }
}
