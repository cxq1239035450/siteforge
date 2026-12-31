import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  DesignStudioControlActionSchema,
  DesignStudioDeleteBlockRequestSchema,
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
import { LIVE_PREVIEW_RUN_ID, PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import {
  applyDesignStudioAssemblyPreset,
  captureDesignStudioBlockScreenshot,
  deleteDesignStudioBlock,
  exportDesignStudioReshootChecklist,
  isReadableStudioPreviewRef,
  readDesignStudioRevisionHistory,
  readDesignStudioState,
  redoDesignStudioChange,
  restoreDesignStudioRevision,
  reworkDesignStudioSlotMedia,
  saveDesignStudioDraft,
  toggleDesignStudioSlotLock,
  undoDesignStudioChange,
} from "../../../../../../lib/design-studio";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";

type Context = { params: Promise<{ slug: string }> };

const ExtraStudioActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("redo") }).strict(),
  z
    .object({
      action: z.literal("restore-revision"),
      revision_id: z.string().trim().min(1).max(120),
    })
    .strict(),
  z.object({ action: z.literal("list-revisions") }).strict(),
  z
    .object({
      action: z.literal("capture-block-screenshot"),
      block_id: z.string().trim().min(1).max(160),
      route: z.string().trim().max(240).optional(),
      viewport: z.enum(["desktop", "tablet", "mobile"]).optional(),
    })
    .strict(),
]);

const StudioRouteActionSchema = z.union([
  DesignStudioControlActionSchema,
  ExtraStudioActionSchema,
]);

/** 按有效的预览引用标识（候选 UUID 或 "live"）签发受路径与站点范围约束的短期 HttpOnly 预览 Cookie。 */
function attachPreviewCookie(
  req: NextRequest,
  response: ReturnType<typeof okJson>,
  slug: string,
  previewRef: string | null
) {
  if (!previewRef) return;
  response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, previewRef), {
    path: "/preview/" + slug + "/" + previewRef,
    httpOnly: true,
    sameSite: "strict",
    secure: new URL(req.url).protocol === "https:",
    maxAge: 900,
  });
}

/** 读取可视化设计台状态；支持可选 ?route= 指定任意页面大纲，并按 preview_ref 签发常驻鉴权预览凭证。 */
export async function GET(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const route = new URL(req.url).searchParams.get("route")?.trim() || undefined;
    const state = await readDesignStudioState(slug, session, { route });
    const response = okJson(state);
    response.headers.set("Cache-Control", "private, no-store");
    attachPreviewCookie(req, response, slug, state.preview_ref);
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员保存可视化设计台草稿并生成隔离候选，同步签发该候选的短期预览 Cookie。 */
export async function PUT(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    requireSiteAccess(req, slug);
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
    attachPreviewCookie(req, response, slug, result.state.preview_ref);
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 支持设计台多步撤销/重做/历史恢复、真实 DOM 截图、预览凭证刷新与单槽位素材控制，全量强制校验站点与角色边界。 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const parsed = StudioRouteActionSchema.safeParse(
      await req.json().catch(() => null)
    );
    if (!parsed.success) {
      throw new AdminHttpError(400, "设计台动作参数无效");
    }
    if (parsed.data.action === "issue-preview") {
      let previewRef: string | null;
      if (parsed.data.run_id) {
        if (!isReadableStudioPreviewRef(slug, parsed.data.run_id)) {
          throw new AdminHttpError(
            404,
            parsed.data.run_id === LIVE_PREVIEW_RUN_ID
              ? "当前站点尚未发布正式版本，无法开启 live 预览"
              : "指定的隔离候选版本不存在或尚未完成构建"
          );
        }
        previewRef = parsed.data.run_id;
      } else {
        const state = await readDesignStudioState(slug, session);
        previewRef = state.preview_ref;
      }
      const response = okJson({
        candidate_run_id:
          previewRef && previewRef !== LIVE_PREVIEW_RUN_ID ? previewRef : null,
        preview_ref: previewRef,
        preview_base_url: previewRef ? `/preview/${slug}/${previewRef}` : null,
      });
      response.headers.set("Cache-Control", "private, no-store");
      attachPreviewCookie(req, response, slug, previewRef);
      return response;
    }
    if (parsed.data.action === "list-revisions") {
      const history = readDesignStudioRevisionHistory(slug, session);
      const response = okJson(history);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    if (parsed.data.action === "export-reshoot-checklist") {
      const checklist = await exportDesignStudioReshootChecklist(
        slug,
        parsed.data.format,
        session
      );
      const response = okJson(checklist);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }

    const admin = requireAdminSession(req);
    if (parsed.data.action === "capture-block-screenshot") {
      const state = await readDesignStudioState(slug, admin, {
        route: parsed.data.route,
      });
      const previewCookie = state.preview_ref
        ? signPreview(req, slug, state.preview_ref)
        : undefined;
      const capture = await captureDesignStudioBlockScreenshot(
        slug,
        {
          block_id: parsed.data.block_id,
          route: parsed.data.route,
          viewport: parsed.data.viewport,
          preview_origin: new URL(req.url).origin,
          preview_cookie: previewCookie,
        },
        admin
      );
      const response = okJson(capture);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    if (parsed.data.action === "apply-assembly-preset") {
      const result = await applyDesignStudioAssemblyPreset(slug, parsed.data, admin);
      const response = okJson(result);
      response.headers.set("Cache-Control", "private, no-store");
      attachPreviewCookie(req, response, slug, result.state.preview_ref);
      return response;
    }
    if (parsed.data.action === "lock-slot") {
      const result = await toggleDesignStudioSlotLock(
        slug,
        parsed.data.slot_key,
        parsed.data.locked,
        admin
      );
      const response = okJson(result);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    if (parsed.data.action === "rework-slot") {
      const result = await reworkDesignStudioSlotMedia(slug, parsed.data, admin);
      const response = okJson(result);
      response.headers.set("Cache-Control", "private, no-store");
      attachPreviewCookie(req, response, slug, result.state.preview_ref);
      return response;
    }
    if (parsed.data.action === "redo") {
      const result = await redoDesignStudioChange(slug, admin);
      const response = okJson(result);
      response.headers.set("Cache-Control", "private, no-store");
      attachPreviewCookie(req, response, slug, result.state.preview_ref);
      return response;
    }
    if (parsed.data.action === "restore-revision") {
      const result = await restoreDesignStudioRevision(slug, parsed.data.revision_id, admin);
      const response = okJson(result);
      response.headers.set("Cache-Control", "private, no-store");
      attachPreviewCookie(req, response, slug, result.state.preview_ref);
      return response;
    }

    const result = await undoDesignStudioChange(slug, admin);
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    attachPreviewCookie(req, response, slug, result.state.preview_ref);
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员删除设计台指定非必选模块，强制校验管理员角色与必选区块防护，保存生成隔离候选与撤销点。 */
export async function DELETE(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    requireSiteAccess(req, slug);
    const admin = requireAdminSession(req);
    assertSiteSlug(slug);

    const url = new URL(req.url);
    const rawBody = await req.json().catch(() => null);
    const rawInput =
      rawBody && typeof rawBody === "object"
        ? rawBody
        : {
            block_id: url.searchParams.get("block_id") ?? "",
            page_type: url.searchParams.get("page_type") ?? "home",
            ...(url.searchParams.get("base_revision")
              ? { base_revision: url.searchParams.get("base_revision") }
              : {}),
          };

    const parsed = DesignStudioDeleteBlockRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new AdminHttpError(400, parsed.error.issues[0]?.message ?? "删除模块参数无效");
    }
    const result = await deleteDesignStudioBlock(slug, parsed.data, admin);
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    attachPreviewCookie(req, response, slug, result.state.preview_ref);
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
