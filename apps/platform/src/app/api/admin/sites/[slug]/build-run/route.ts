import { visibleBuild } from "../../../../../../lib/build-versions";
import { BuildSubmitSchema } from "@siteforge/contracts";
import { enqueueBuild } from "../../../../../../lib/build-tasks";
import type { NextRequest } from "next/server";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
  requireSiteAccess,
  resolveWorkspaceRoot,
} from "../../../../../../lib/admin-auth";
import { readSiteBuildRun } from "../../../../../../lib/site-build-orchestrator";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";
import { rebuildSiteFromProfile } from "../../../../../../lib/site-profile";

/** 返回已授权站点最近一次建站总控记录（七类职责执行、返工与遗留问题）。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const run = readSiteBuildRun(resolveWorkspaceRoot(), slug);
    if (!run) throw new AdminHttpError(404, "该站点还没有建站总控记录");
    return okJson(visibleBuild(run, session.role === "admin"));
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员按企业画像重新跑完整七类职责，同一站点同时只允许一个任务。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const admin = requireAdminSession(req);
    assertSiteSlug(slug);
    const input = BuildSubmitSchema.safeParse(req.body === null ? {} : await req.json().catch(() => null));
    if (!input.success) throw new AdminHttpError(400, "建站参数不正确");
    if (process.env.SITEFORGE_DATABASE_URL) return okJson({ task: await enqueueBuild(slug, admin.username, input.data) }, 202);
    return okJson(await rebuildSiteFromProfile(slug, admin.username, { parent: input.data.parent, from: input.data.from, signal: req.signal }));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
