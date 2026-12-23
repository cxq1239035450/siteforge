/**
 * @file 异步资料工作区提取图片受控预览接口
 * @description 按管理员会话鉴权读取工作区 readable/ 目录下的提取图片字节流，不在 URL 中暴露会话令牌。
 */
import { NextResponse, type NextRequest } from "next/server";
import {
  handleAdminApiError,
  requireAdminSession,
} from "../../../../../../../lib/admin-auth";
import { readMaterialIntakeMediaAsset } from "../../../../../../../lib/material-intake-workspace";

export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ intakeId: string }>;
}

/** 返回工作区内指定图片的二进制响应。 */
export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const session = requireAdminSession(req);
    const { intakeId } = await context.params;
    const mediaPath = req.nextUrl.searchParams.get("path") ?? "";
    const asset = readMaterialIntakeMediaAsset(intakeId, session.username, mediaPath);
    return new NextResponse(new Uint8Array(asset.buffer), {
      status: 200,
      headers: {
        "Content-Type": asset.contentType,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleAdminApiError(err);
  }
}
