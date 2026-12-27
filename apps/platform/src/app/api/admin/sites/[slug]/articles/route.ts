/**
 * @file 站点自主文章集合接口：列表查询（含原始素材预览 Cookie）、AI 选题策划、AI 自主排版生成与手工建稿。
 */
import type { NextRequest } from "next/server";
import {
  ArticleCollectionActionSchema,
  type ArticleMutationResponse,
} from "@siteforge/contracts";
import {
  handleAdminApiError,
  okJson,
  requireAdminSession,
  requireSiteAccess,
  signPreview,
} from "../../../../../../lib/admin-auth";
import { PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import {
  createSiteArticle,
  generateSiteArticle,
  listSiteArticlesWorkspace,
  suggestArticleTopics,
} from "../../../../../../lib/site-articles";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";
import { RAW_PREVIEW_RUN_ID } from "../../../../../../lib/site-media-pool";

type Context = { params: Promise<{ slug: string }> };

/** 签发受站点与 raw 路径约束的短期预览 Cookie，保障未发布站点的文章封面与段落配图缩略图可正常加载。 */
function attachRawPreviewCookie(
  req: NextRequest,
  response: ReturnType<typeof okJson>,
  slug: string
): void {
  response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, RAW_PREVIEW_RUN_ID), {
    path: `/preview/${slug}/${RAW_PREVIEW_RUN_ID}`,
    httpOnly: true,
    sameSite: "strict",
    secure: new URL(req.url).protocol === "https:",
    maxAge: 900,
  });
}

/** 查询指定站点的文章工作台数据，管理员与授权租户只读可见。 */
export async function GET(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const workspace = await listSiteArticlesWorkspace(slug, session);
    const response = okJson(workspace);
    response.headers.set("Cache-Control", "private, no-store");
    attachRawPreviewCookie(req, response, slug);
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 执行管理员文章集合动作：AI 选题策划（suggest_topics）、AI 自主排版生成（generate）或手工建稿（create）。 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    const session = requireAdminSession(req);
    assertSiteSlug(slug);
    const payload = ArticleCollectionActionSchema.parse(await req.json());

    if (payload.action === "suggest_topics") {
      const topics = await suggestArticleTopics(slug, session, payload.focus);
      const response = okJson({ topics });
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }

    if (payload.action === "generate") {
      const article = await generateSiteArticle(slug, session, payload);
      const result: ArticleMutationResponse = {
        article,
        live_updated: false,
      };
      const response = okJson(result);
      response.headers.set("Cache-Control", "private, no-store");
      attachRawPreviewCookie(req, response, slug);
      return response;
    }

    const created = await createSiteArticle(slug, session, payload.article);
    const response = okJson(created);
    response.headers.set("Cache-Control", "private, no-store");
    attachRawPreviewCookie(req, response, slug);
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
