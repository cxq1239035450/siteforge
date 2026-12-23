/**
 * @file 异步资料工作区单文件流式直传接口
 * @description 直接将 HTTP 请求体二进制流写入工作区磁盘，避免 200 MB 压缩包经过 FormData 全量驻留内存。
 */
import type { NextRequest } from "next/server";
import {
  handleAdminApiError,
  okJson,
  requireAdminSession,
} from "../../../../../../../lib/admin-auth";
import { receiveStreamedIntakeFile } from "../../../../../../../lib/material-intake-workspace";

export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ intakeId: string }>;
}

/** 流式接收单个资料文件（支持 .zip 及各类文档/表格/图片）。 */
export async function PUT(req: NextRequest, context: RouteContext) {
  try {
    const session = requireAdminSession(req);
    const { intakeId } = await context.params;
    const fileName = req.nextUrl.searchParams.get("name") ?? "资料包.zip";
    const declaredHeader = req.headers.get("content-length");
    const declaredBytes =
      declaredHeader !== null && declaredHeader !== ""
        ? Number(declaredHeader)
        : undefined;

    const job = await receiveStreamedIntakeFile({
      intakeId,
      actor: session.username,
      fileName,
      bodyStream: req.body,
      declaredBytes,
    });
    return okJson(job);
  } catch (err) {
    return handleAdminApiError(err);
  }
}
