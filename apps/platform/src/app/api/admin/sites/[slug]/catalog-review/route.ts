import type { NextRequest } from "next/server";
import { CatalogActionSchema, CatalogUploadSchema } from "@siteforge/contracts";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../../../lib/admin-auth";
import { addCatalogDocument, applyCatalogReview, catalogFile, catalogWorkspace } from "../../../../../../lib/catalog-review";
import { MATERIAL_FILE_BYTES } from "../../../../../../lib/material-upload-limits";

type Context = { params: Promise<{ slug: string }> };

/** 仅管理员可读取企业原件、图片和逐款复核进度。 */
export async function GET(req: NextRequest, { params }: Context) {
  try {
    requireAdminSession(req);
    const { slug } = await params;
    const query = new URL(req.url).searchParams;
    if (query.size) {
      const id = query.get("file");
      if (!id || query.size !== 1 || !/^[a-f0-9]{64}$/.test(id)) throw new AdminHttpError(400, "原件标识无效");
      return catalogFile(slug, id);
    }
    const res = okJson(catalogWorkspace(slug));
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (error) { return handleAdminApiError(error); }
}

/** 签署人与核对人取自当前有效管理员会话，不从请求正文接受。 */
export async function POST(req: NextRequest, { params }: Context) {
  try {
    const admin = requireAdminSession(req);
    const { slug } = await params;
    const input = CatalogActionSchema.parse(await req.json().catch(() => null));
    const res = okJson(await applyCatalogReview(slug, admin.username, input));
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (error) { return handleAdminApiError(error); }
}

/** 追加单份补料文件。读取请求体之前先核对会话、请求格式和长度。 */
export async function PUT(req: NextRequest, { params }: Context) {
  try {
    const admin = requireAdminSession(req);
    const { slug } = await params;
    const size = Number(req.headers.get("content-length"));
    if (!Number.isSafeInteger(size) || size <= 0 || size > MATERIAL_FILE_BYTES + 65536)
      throw new AdminHttpError(413, "补传单份原件最大 15 MiB，请核对文件大小");
    if (!/^multipart\/form-data;/i.test(req.headers.get("content-type") || "") || req.headers.has("content-encoding"))
      throw new AdminHttpError(400, "请使用原件上传表单");
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!form || [...form.keys()].length !== 2 || !file || typeof file === "string") throw new AdminHttpError(400, "请一次提交一份原件");
    const input = CatalogUploadSchema.safeParse({ name: file.name, size: file.size, revision: form.get("revision") });
    if (!input.success) throw new AdminHttpError(400, "文件名、格式、大小或资料版本不正确");
    const res = okJson(await addCatalogDocument(slug, admin.username, input.data, Buffer.from(await file.arrayBuffer())));
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (error) { return handleAdminApiError(error); }
}
