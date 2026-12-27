import type { NextRequest } from "next/server";
import { MaintenanceActionSchema } from "@siteforge/contracts";
import {
  handleAdminApiError,
  okJson,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import {
  approveFaqProposal,
  executeSiteMaintenance,
  getMaintenanceSnapshot,
  handleMaintenanceAction,
  runWithMaintenanceActor,
} from "../../../../../../lib/admin-service";

/** 仅返回上次结果，查看工作台不触发巡检或改写草稿。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    const response = okJson(await getMaintenanceSnapshot(slug));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 手动巡检已授权站点，生成待审问答与可操作链接诊断列表。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    const summary = await runWithMaintenanceActor(session.username, () =>
      executeSiteMaintenance(slug)
    );
    return okJson(summary);
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 审核通过（支持编辑后发布）、驳回或批量处理 FAQ 草案并同步上线至已发布站点。 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    const action = MaintenanceActionSchema.parse(await req.json());

    if ("proposal_ids" in action) {
      const summary = await handleMaintenanceAction(
        slug,
        action,
        session.username
      );
      return okJson(summary);
    }
    if (action.action === "reject") {
      const summary = await handleMaintenanceAction(
        slug,
        action,
        session.username
      );
      return okJson(summary);
    }

    const draftId = (action.proposal_id ?? action.draft_id)!.trim();
    const hasEdits =
      action.question !== undefined ||
      action.answer !== undefined ||
      action.source_ref !== undefined;
    const summary = await runWithMaintenanceActor(session.username, () =>
      hasEdits
        ? approveFaqProposal(slug, draftId, {
            question: action.question,
            answer: action.answer,
            source_ref: action.source_ref,
            actor: session.username,
          })
        : approveFaqProposal(slug, draftId)
    );
    return okJson(summary);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
