import { z } from "zod";
import type { NextRequest } from "next/server";
import { MaterialsDraftSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../../lib/admin-auth";
import { assessMaterialsDraftReadiness } from "../../../../../lib/build-readiness";

const DraftReadinessInputSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/).default("preview-draft"),
  domain: z.string().url().default("https://preview.example.com"),
  locales: z.array(z.enum(["en", "zh", "vi"])).min(1).default(["en", "zh"]),
  default_locale: z.enum(["en", "zh", "vi"]).default("en"),
  materials: MaterialsDraftSchema,
});

/** 管理员在正式提交新建站前，预检资料草稿的就绪度与缺口补料清单。 */
export async function POST(req: NextRequest) {
  try {
    requireAdminSession(req);
    const body = await req.json().catch(() => null);
    const parsed = DraftReadinessInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new AdminHttpError(400, "资料草稿格式不正确，无法评估就绪度");
    }
    return okJson(assessMaterialsDraftReadiness(parsed.data));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
