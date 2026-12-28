import type { NextRequest } from "next/server";
import { z } from "zod";
import { BuildVersionActionSchema, HumanReviewSubmitRequestSchema } from "@siteforge/contracts";
import {
  AdminHttpError, handleAdminApiError, okJson, requireAdminSession, requireSiteAccess, signPreview,
} from "../../../../../../lib/admin-auth";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";
import { buildVersions, decideVersion, inspectBuild, previewUrl, recordHumanReview } from "../../../../../../lib/build-versions";
import { PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import { readBuildTask } from "../../../../../../lib/build-tasks";
import { forgeCandidate } from "../../../../../../lib/forge-build";

type Context = { params: Promise<{ slug: string }> };

/** 已授权站点可查历史。尚在创建的站点只有管理员可用任务编号查询。 */
export async function GET(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    const query = new URL(req.url).searchParams;
    if (query.has("task")) {
      requireAdminSession(req);
      const id = z.string().uuid().safeParse(query.get("task"));
      if (!id.success || !/^[a-z0-9-]+$/.test(slug)) throw new AdminHttpError(400, "任务标识无效");
      return okJson(await readBuildTask(slug, id.data));
    }
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const id = query.get("run");
    const admin = session.role === "admin";
    const response = okJson(id ? inspectBuild(slug, id, admin) : await buildVersions(slug, admin));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) { return handleAdminApiError(error); }
}

/** 预览授权只写入指定路径的短期 Cookie；复核、发布、回退与人工复核校准必须由管理员执行。 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    requireSiteAccess(req, slug);
    const parsed = BuildVersionActionSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AdminHttpError(400, "版本参数不正确");
    const decision = parsed.data;
    if (decision.action === "preview") {
      assertSiteSlug(slug);
      const forge = forgeCandidate(slug, decision.run_id);
      const prefix = (forge ? "/forge-preview/" : "/preview/") + slug + "/" + decision.run_id;
      const response = okJson({ url: forge ? prefix + "/" + forge.locale + "/" : previewUrl(slug, decision.run_id) });
      response.headers.set("Cache-Control", "private, no-store");
      response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, decision.run_id), {
        path: prefix, httpOnly: true, sameSite: "strict",
        secure: new URL(req.url).protocol === "https:", maxAge: 900,
      });
      return response;
    }
    const { username } = requireAdminSession(req);
    if (decision.action === "record_human_review") {
      assertSiteSlug(slug);
      const result = recordHumanReview(slug, decision.run_id, username, {
        score: decision.score,
        notes: decision.notes,
        issues: decision.issues,
        dimension_scores: decision.dimension_scores,
      });
      const response = okJson({
        run: result.run,
        human_review: result.run.human_review,
        calibration: result.calibration,
      });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    const response = okJson(
      await decideVersion(slug, username, {
        action: decision.action,
        run_id: decision.run_id,
        ...(decision.target_release_id ? { target_release_id: decision.target_release_id } : {}),
      })
    );
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) { return handleAdminApiError(error); }
}

/** 管理员通过 PATCH 提交人工复核评分并触发校准差距计算（严格校验站点边界与管理员角色）。 */
export async function PATCH(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    requireSiteAccess(req, slug);
    const { username } = requireAdminSession(req);
    assertSiteSlug(slug);
    const parsed = HumanReviewSubmitRequestSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AdminHttpError(400, "人工复核参数不正确");
    const result = recordHumanReview(slug, parsed.data.run_id, username, {
      score: parsed.data.score,
      notes: parsed.data.notes,
      issues: parsed.data.issues,
      dimension_scores: parsed.data.dimension_scores,
    });
    const response = okJson({
      run: result.run,
      human_review: result.run.human_review,
      calibration: result.calibration,
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) { return handleAdminApiError(error); }
}
