import type { NextRequest } from "next/server";
import { SelfOperateActionSchema } from "@siteforge/contracts";
import {
  handleAdminApiError,
  okJson,
  requireAdminSession,
} from "../../../../../../lib/admin-auth";
import {
  assertSelfOperateSiteExists,
  decideOpsProposals,
  readSelfOperate,
  runSelfOperateCycle,
} from "../../../../../../lib/site-self-operate";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";

type Context = { params: Promise<{ slug: string }> };

/** 查询指定站点的自运营状态、最近周期报告与实时对账后的运营提案队列（仅管理员可访问）。 */
export async function GET(req: NextRequest, { params }: Context) {
  try {
    requireAdminSession(req);
    const { slug } = await params;
    assertSiteSlug(slug);
    assertSelfOperateSiteExists(slug);
    const response = okJson(await readSelfOperate(slug));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 管理员手动触发自运营周期，或批量批准与否决待审运营提案。 */
export async function POST(req: NextRequest, { params }: Context) {
  try {
    const session = requireAdminSession(req);
    const { slug } = await params;
    assertSiteSlug(slug);
    assertSelfOperateSiteExists(slug);
    const body = SelfOperateActionSchema.parse(await req.json());

    let workspace;
    if (body.action === "run") {
      await runSelfOperateCycle(slug, session.username, {
        useModel: body.use_model,
      });
      workspace = await readSelfOperate(slug);
    } else {
      workspace = await decideOpsProposals(slug, session, body);
    }

    const response = okJson(workspace);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
