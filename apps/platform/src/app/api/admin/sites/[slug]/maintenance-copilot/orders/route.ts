import type { NextRequest } from "next/server";
import { OperationsWallAcknowledgeSchema, OperationsWallBatchRequestSchema, OperationsWallOrderRequestSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireSiteAccess } from "../../../../../../../lib/admin-auth";
import { dispatchWallOrders } from "../../../../../../../lib/operations-wall-orders";
import { acknowledgeWallReport, readWallOrderProgress } from "../../../../../../../lib/maintenance-copilot";
import { assertSiteSlug } from "../../../../../../../lib/site-job-lock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 只回传本人指定批次的执行进度，轮询不触发站点诊断或写入。 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    const id = OperationsWallOrderRequestSchema.shape.requestId.parse(new URL(req.url).searchParams.get("id"));
    const orders = readWallOrderProgress(slug, session).filter(order => (order.batch?.id ?? order.id) === id);
    const response = okJson(orders);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 仅签收当前账号的诊断报告，保留真实告警和待审批产物。 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    const { requestId } = OperationsWallAcknowledgeSchema.parse(await req.json().catch(() => null));
    const response = okJson(await acknowledgeWallReport(slug, session, requestId));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 站点值守大屏只接受实名账号的模块派单，模拟演示和自由问答不能进入此执行通道。 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const input = OperationsWallOrderRequestSchema.or(OperationsWallBatchRequestSchema).parse(await req.json().catch(() => null));
    /** 每个模块启动前重新核验，避免已收回授权的后续任务继续执行。 */
    function checkAccess() {
      const current = requireSiteAccess(req, slug);
      if (session.id !== current.id || session.role !== current.role) {
        throw new AdminHttpError(403, "账号权限已变化，请刷新后重试");
      }
    }
    const orders = await dispatchWallOrders(slug, session, "orders" in input ? input.orders : [input], new URL(req.url).origin, checkAccess);
    checkAccess();
    const response = okJson("orders" in input ? orders : orders[0]);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
