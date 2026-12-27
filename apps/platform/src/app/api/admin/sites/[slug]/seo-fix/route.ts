import type { NextRequest } from "next/server";
import { SeoFixActionSchema } from "@siteforge/contracts";
import {
  handleAdminApiError,
  okJson,
  requireAdminSession,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import {
  applySeoFixProposals,
  dismissSeoFixProposals,
  generateSeoFixProposals,
  readSeoFixWorkspace,
} from "../../../../../../lib/seo-self-optimizer";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";

/** 读取指定站点的 SEO/GEO 实时得分与自主修复建议列表（租户仅可只读查看已授权站点）。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const response = okJson(await readSeoFixWorkspace(slug, session));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员执行 SEO/GEO 修复建议的重新诊断生成、批量一键应用或忽略操作。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireAdminSession(req);
    assertSiteSlug(slug);
    const body = SeoFixActionSchema.parse(await req.json());

    let result: unknown;
    switch (body.action) {
      case "generate":
        result = await generateSeoFixProposals(slug, session);
        break;
      case "apply":
        result = await applySeoFixProposals(
          slug,
          session,
          body.proposal_ids,
          body.overrides
        );
        break;
      case "dismiss":
        result = await dismissSeoFixProposals(slug, session, body.proposal_ids);
        break;
    }

    const response = okJson(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
