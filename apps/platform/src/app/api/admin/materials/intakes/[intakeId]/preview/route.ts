/**
 * @file 异步资料工作区可读文件与表格即时预览接口
 * @description 返回指定相对路径转译后的可读 Markdown、Excel/CSV 表格抽样数据及提取出的图片引用列表。
 */
import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireAdminSession,
} from "../../../../../../../lib/admin-auth";
import { readMaterialIntakePreview } from "../../../../../../../lib/material-intake-workspace";

export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ intakeId: string }>;
}

/** 读取目录树节点对应的标准化可读文件内容。 */
export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const session = requireAdminSession(req);
    const { intakeId } = await context.params;
    const targetPath = req.nextUrl.searchParams.get("path") ?? "INDEX.md";
    return okJson(readMaterialIntakePreview(intakeId, session.username, targetPath));
  } catch (err) {
    return handleAdminApiError(err);
  }
}
