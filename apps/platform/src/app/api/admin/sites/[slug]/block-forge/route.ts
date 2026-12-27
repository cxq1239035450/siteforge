import type { NextRequest } from "next/server";
import { BlockForgeActionSchema } from "@siteforge/contracts";
import { handleAdminApiError, okJson, requireAdminSession } from "../../../../../../lib/admin-auth";
import { blockEvidence, blockWorkspace, decideBlock, queueBlock } from "../../../../../../lib/block-forge";

type Context = { params: Promise<{ slug: string }> };

/** 仅管理员可查阅锻造提案、站点专属截图与通用布局。 */
export async function GET(req: NextRequest, { params }: Context) {
  try {
    requireAdminSession(req);
    const { slug } = await params;
    const id = new URL(req.url).searchParams.get("evidence");
    const result = okJson(id ? blockEvidence(slug, id) : await blockWorkspace(slug));
    result.headers.set("Cache-Control", "private, no-store");
    return result;
  } catch (error) { return handleAdminApiError(error); }
}

/** 生成进入任务中心，批准和提升必须由管理员独立确认。 */
export async function POST(req: NextRequest, { params }: Context) {
  try {
    const admin = requireAdminSession(req);
    const { slug } = await params;
    const action = BlockForgeActionSchema.parse(await req.json());
    if (action.action === "generate") return okJson({ task: await queueBlock(slug, admin.username, action) }, 202);
    await decideBlock(slug, admin.username, action);
    return okJson(await blockWorkspace(slug));
  } catch (error) { return handleAdminApiError(error); }
}
