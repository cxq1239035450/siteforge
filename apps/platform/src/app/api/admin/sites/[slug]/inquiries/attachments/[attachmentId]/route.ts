import { NextResponse, type NextRequest } from "next/server";
import {
  handleAdminApiError,
  requireSiteAccess,
  resolveWorkspaceRoot,
} from "../../../../../../../../lib/admin-auth";
import {
  buildAttachmentDownloadHeaders,
  readInquiryAttachmentForDownload,
} from "../../../../../../../../lib/inquiry-attachments";

/** 受租户站点边界保护的询盘图纸/文档附件安全下载接口（强制 attachment + nosniff + 禁脚本 CSP）。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; attachmentId: string }> }
) {
  try {
    const { slug, attachmentId } = await params;
    requireSiteAccess(req, slug);

    const result = readInquiryAttachmentForDownload({
      workspaceRoot: resolveWorkspaceRoot(),
      slug,
      attachmentId,
    });
    if (!result.ok) {
      return NextResponse.json(
        { code: result.status, message: result.error, data: null },
        { status: result.status, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    return new NextResponse(new Uint8Array(result.bytes), {
      status: 200,
      headers: buildAttachmentDownloadHeaders(result.meta),
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
