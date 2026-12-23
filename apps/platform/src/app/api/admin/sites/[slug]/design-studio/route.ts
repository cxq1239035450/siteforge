import type { NextRequest } from "next/server";
import {
  DesignStudioActionSchema,
  DesignStudioSaveRequestSchema,
} from "@siteforge/contracts";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
  requireSiteAccess,
  signPreview,
} from "../../../../../../lib/admin-auth";
import { PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import {
  readDesignStudioState,
  saveDesignStudioDraft,
  undoDesignStudioChange,
} from "../../../../../../lib/design-studio";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";

type Context = { params: Promise<{ slug: string }> };

function attachPreviewCookie(
  req: NextRequest,
  response: ReturnType<typeof okJson>,
  slug: string,
  runId: string | null
) {
  if (!runId) return;
  response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, runId), {
    path: "/preview/" + slug + "/" + runId,
    httpOnly: true,
    sameSite: "strict",
    secure: new URL(req.url).protocol === "https:",
    maxAge: 900,
  });
}

/** 读取可视化设计台状态；管理员与授权租户只读可见，并自动续签当前候选预览凭证。 */
export async function GET(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const state = await readDesignStudioState(slug, session);
    const response = okJson(state);
    response.headers.set("Cache-Control", "private, no-store");
    attachPreviewCookie(req, response, slug, state.candidate_run_id);
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员保存可视化设计台草稿并生成隔离候选，同步签发该候选的短期预览 Cookie。 */
export async function PUT(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    const session = requireAdminSession(req);
    assertSiteSlug(slug);
    const parsed = DesignStudioSaveRequestSchema.safeParse(
      await req.json().catch(() => null)
    );
    if (!parsed.success) {
      throw new AdminHttpError(400, parsed.error.issues[0]?.message ?? "设计台参数无效");
    }
    const result = await saveDesignStudioDraft(slug, parsed.data, session);
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    attachPreviewCookie(req, response, slug, result.candidate_run_id);
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 支持设计台撤销上一次修改（仅管理员）以及刷新预览授权凭证（已授权站点成员）。 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const parsed = DesignStudioActionSchema.safeParse(
      await req.json().catch(() => null)
    );
    if (!parsed.success) {
      throw new AdminHttpError(400, "设计台动作参数无效");
    }
    if (parsed.data.action === "issue-preview") {
      const state = await readDesignStudioState(slug, session);
      const runId = parsed.data.run_id ?? state.candidate_run_id;
      const response = okJson({ candidate_run_id: runId, preview_base_url: runId ? `/preview/${slug}/${runId}` : `/sites/${slug}` });
      response.headers.set("Cache-Control", "private, no-store");
      attachPreviewCookie(req, response, slug, runId);
      return response;
    }
    const admin = requireAdminSession(req);
    const result = await undoDesignStudioChange(slug, admin);
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    attachPreviewCookie(req, response, slug, result.candidate_run_id);
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
