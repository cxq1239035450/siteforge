import type { NextRequest } from "next/server";
import { ProfileFactSaveRequestSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../../../../lib/admin-auth";
import { assertSiteSlug } from "../../../../../../../lib/site-job-lock";
import { saveProfileFacts } from "../../../../../../../lib/site-profile-facts";

/** 管理员确认或手工填写补充事实，写入本站档案并移除已补齐的待补项。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const admin = requireAdminSession(req);
    assertSiteSlug(slug);
    const parsed = ProfileFactSaveRequestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AdminHttpError(400, parsed.error.issues[0]?.message ?? "补充事实格式不正确");
    return okJson(await saveProfileFacts(slug, parsed.data, admin.username));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
