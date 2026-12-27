/**
 * @file 单篇独立站文章管理接口：查询、编辑、发布/下线/归档与删除。
 */
import type { NextRequest } from "next/server";
import {
  ArticlePublishActionSchema,
  ArticleUpdateRequestSchema,
} from "@siteforge/contracts";
import {
  handleAdminApiError,
  okJson,
  requireAdminSession,
  requireSiteAccess,
  signPreview,
} from "../../../../../../../lib/admin-auth";
import { PREVIEW_COOKIE } from "../../../../../../../lib/build-preview";
import {
  deleteSiteArticle,
  getSiteArticle,
  transitionSiteArticleStatus,
  updateSiteArticle,
} from "../../../../../../../lib/site-articles";
import { assertSiteSlug } from "../../../../../../../lib/site-job-lock";
import { RAW_PREVIEW_RUN_ID } from "../../../../../../../lib/site-media-pool";

type Context = { params: Promise<{ slug: string; articleId: string }> };

/** 查询指定文章详情，管理员与授权租户均可只读查看。 */
export async function GET(req: NextRequest, context: Context) {
  try {
    const { slug, articleId } = await context.params;
    requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const article = getSiteArticle(slug, articleId);
    const response = okJson({ article });
    response.headers.set("Cache-Control", "private, no-store");
    response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, RAW_PREVIEW_RUN_ID), {
      path: `/preview/${slug}/${RAW_PREVIEW_RUN_ID}`,
      httpOnly: true,
      sameSite: "strict",
      secure: new URL(req.url).protocol === "https:",
      maxAge: 900,
    });
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员编辑单篇文章内容与自主排版配置，已发布文章将自动热发布更新线上站点。 */
export async function PUT(req: NextRequest, context: Context) {
  try {
    const { slug, articleId } = await context.params;
    const session = requireAdminSession(req);
    assertSiteSlug(slug);
    const patch = ArticleUpdateRequestSchema.parse(await req.json());
    const result = await updateSiteArticle(slug, articleId, patch, session);
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员执行文章状态流转（publish / unpublish / archive），发布或下线自动重编上线。 */
export async function PATCH(req: NextRequest, context: Context) {
  try {
    const { slug, articleId } = await context.params;
    const session = requireAdminSession(req);
    assertSiteSlug(slug);
    const { action } = ArticlePublishActionSchema.parse(await req.json());
    const result = await transitionSiteArticleStatus(
      slug,
      articleId,
      action,
      session
    );
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员删除指定文章，若删除已发布文章则自动重编更新线上版本。 */
export async function DELETE(req: NextRequest, context: Context) {
  try {
    const { slug, articleId } = await context.params;
    const session = requireAdminSession(req);
    assertSiteSlug(slug);
    const result = await deleteSiteArticle(slug, articleId, session);
    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
