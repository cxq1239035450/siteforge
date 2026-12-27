import type { NextRequest } from "next/server";
import { WebDesignArchitectRequestSchema } from "@siteforge/contracts";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
} from "../../../../../lib/admin-auth";
import { architectWebDesign } from "../../../../../lib/web-designer-agent";

/** 管理员呼叫首席网页设计师 Agent 实时构思整站视觉与信息架构方案。 */
export async function POST(req: NextRequest) {
  try {
    requireAdminSession(req);
    const body: unknown = await req.json().catch(() => null);
    const parsed = WebDesignArchitectRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new AdminHttpError(400, "设计构思请求参数格式有误");
    }
    const architecture = await architectWebDesign({
      ...parsed.data,
      signal: req.signal,
    });
    return okJson(architecture);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
