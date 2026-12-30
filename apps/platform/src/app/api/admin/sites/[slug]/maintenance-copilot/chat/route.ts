import type { NextRequest } from "next/server";
import { OperationsWallChatRequestSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireSiteAccess } from "../../../../../../../lib/admin-auth";
import { answerWallQuestion } from "../../../../../../../lib/operations-wall";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 值守大屏专用只读通道。推理结束后复核当前账号的站点授权再返回结果。 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    if (!/^[a-z0-9-]+$/.test(slug)) throw new AdminHttpError(400, "站点标识无效");
    const input = OperationsWallChatRequestSchema.parse(await req.json());
    const result = await answerWallQuestion(slug, session, input, req.signal);
    const current = requireSiteAccess(req, slug);
    if (current.id !== session.id || current.role !== session.role) {
      throw new AdminHttpError(403, "账号权限已变化，请刷新后重试");
    }
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    return handleAdminApiError(error);
  }
}
