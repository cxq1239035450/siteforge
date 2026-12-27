import { NextResponse, type NextRequest } from "next/server";
import {
  InquiryToFaqRequestSchema,
  InquiryUpdateRequestSchema,
} from "@siteforge/contracts";
import {
  handleAdminApiError,
  okJson,
  requireSiteAccess,
} from "../../../../../../lib/admin-auth";
import {
  convertInquiryToFaqDraft,
  exportSiteInquiriesCsv,
  listSiteInquiries,
  updateSiteInquiryCrm,
} from "../../../../../../lib/admin-service";
import { assertSiteSlug } from "../../../../../../lib/site-job-lock";

/** 分页查询、多维筛选或导出（format=csv）已授权站点的精确询盘记录。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const { searchParams } = new URL(req.url);
    const keyword = searchParams.get("keyword") ?? "";
    const status = searchParams.get("status") ?? "";
    const locale = searchParams.get("locale") ?? "";
    const format = (searchParams.get("format") ?? "").trim().toLowerCase();

    if (format === "csv") {
      const csv = exportSiteInquiriesCsv(slug, { keyword, status, locale });
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${slug}-inquiries.csv"`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    const rawPage = searchParams.get("page");
    const rawPageSize = searchParams.get("page_size");
    const page = rawPage !== null ? Number(rawPage) : 1;
    const pageSize = rawPageSize !== null ? Number(rawPageSize) : 15;
    const response = okJson(
      listSiteInquiries(slug, {
        keyword,
        status,
        locale,
        page,
        page_size: pageSize,
      })
    );
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 更新指定询盘的 CRM 跟进状态、备注或负责人。 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const input = InquiryUpdateRequestSchema.parse(await req.json());
    const updated = updateSiteInquiryCrm(slug, session, input);
    return okJson(updated);
  } catch (error) {
    return handleAdminApiError(error);
  }
}

/** 将买家询盘转化为维护飞轮待审 FAQ 草案，并回写询盘侧栏关联标识。 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const session = requireSiteAccess(req, slug);
    assertSiteSlug(slug);
    const input = InquiryToFaqRequestSchema.parse(await req.json());
    const result = convertInquiryToFaqDraft(slug, session, input);
    return okJson(result, 201);
  } catch (error) {
    return handleAdminApiError(error);
  }
}
