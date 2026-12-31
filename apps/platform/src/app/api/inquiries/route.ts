import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import type { CompiledTenantSite, InquiryAttachmentMeta } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { resolvePageProductContext, type ShellPageData } from "@siteforge/storefront-ui";
import { resolveWorkspaceRoot } from "../../../lib/admin-auth";
import { handleInquiry, resolveInquiryAttribution } from "../../../lib/handle-inquiry";
import {
  canReceiveForgeInquiry,
  inquiryOrigin,
  inquiryPreflight,
} from "../../../lib/inquiry-access";
import {
  INQUIRY_ATTACHMENT_MAX_FILES,
  INQUIRY_ATTACHMENT_MAX_FILE_BYTES,
  INQUIRY_ATTACHMENT_MAX_TOTAL_BYTES,
  saveInquiryAttachments,
  validateInquiryAttachmentsBatch,
  type UploadedAttachmentInput,
} from "../../../lib/inquiry-attachments";
import { enqueueInquiryNotice } from "../../../lib/inquiry-mail";
import { probeHeader } from "../../../lib/inquiry-probe";
import { deployment } from "../../../lib/release-store";
import { loadCompiledTenantSite, loadPublishedSite } from "../../../lib/tenant-store";

const ALLOWED_FILE_FIELD_NAMES = new Set([
  "attachment",
  "attachments",
  "file",
  "files",
  "drawing",
  "drawings",
]);

interface ValidatedMultipartLineItem {
  slug?: string;
  productName: string;
  sku?: string;
  quantity: string;
  specifications?: string;
  sourcePage?: string;
}

/** 判断 FormData 值是否为上传文件对象（兼容 Node/Web File 与 Blob）。 */
function isUploadedFileValue(value: FormDataEntryValue): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as File).arrayBuffer === "function" &&
    typeof (value as File).name === "string"
  );
}

/** 校验 multipart 表单中的可选多型号 BOM 清单，拦截跨站路径伪造。 */
function validateMultipartLineItems(
  raw: string | undefined,
  site: CompiledTenantSite,
  locale: string
): ValidatedMultipartLineItem[] | null {
  if (!raw || !raw.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length > 25) return null;

  const items: ValidatedMultipartLineItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const obj = entry as Record<string, unknown>;
    const productName = typeof obj.productName === "string" ? obj.productName.trim() : "";
    if (!productName || productName.length > 160) return null;

    const sku = typeof obj.sku === "string" ? obj.sku.trim().slice(0, 80) : "";
    const slug = typeof obj.slug === "string" ? obj.slug.trim().slice(0, 120) : "";
    const quantity =
      typeof obj.quantity === "string" && obj.quantity.trim()
        ? obj.quantity.trim().slice(0, 40)
        : typeof obj.quantity === "number" && Number.isFinite(obj.quantity)
          ? String(obj.quantity).slice(0, 40)
          : "1";
    const specifications =
      typeof obj.specifications === "string" ? obj.specifications.trim().slice(0, 400) : "";
    const sourcePage = typeof obj.sourcePage === "string" ? obj.sourcePage.trim() : "";

    if (sourcePage) {
      if (
        sourcePage.length > 240 ||
        !sourcePage.startsWith(`/${locale}/products/`) ||
        !site.pages.some((p) => p.route === sourcePage && p.pageType === "product-detail")
      ) {
        return null;
      }
    }

    items.push({
      ...(slug ? { slug } : {}),
      productName,
      ...(sku ? { sku } : {}),
      quantity,
      ...(specifications ? { specifications } : {}),
      ...(sourcePage ? { sourcePage } : {}),
    });
  }
  return items;
}

/** 处理携带图纸/文档附件的 multipart/form-data 公开询盘，执行蜜罐、魔数头、体积与非公开落盘核验。 */
async function handleMultipartInquiry(req: NextRequest): Promise<NextResponse> {
  const formData = await req.formData().catch(() => null);
  const badRequest = (error: string, origin?: string) => {
    const res = NextResponse.json({ ok: false, error }, { status: 400 });
    res.headers.append("Vary", "Origin");
    if (origin) res.headers.set("Access-Control-Allow-Origin", origin);
    return res;
  };

  if (!formData) {
    return badRequest("Invalid multipart inquiry payload.");
  }

  const fields: Record<string, string> = {};
  const rawFiles: File[] = [];

  for (const [key, value] of formData.entries()) {
    if (ALLOWED_FILE_FIELD_NAMES.has(key)) {
      if (typeof value === "string") {
        if (value.trim().length > 0) {
          return badRequest("Invalid attachment field.");
        }
        continue;
      }
      if (!isUploadedFileValue(value)) {
        return badRequest("Invalid attachment field.");
      }
      if (value.size === 0 && !value.name.trim()) {
        continue;
      }
      rawFiles.push(value);
      continue;
    }

    if (typeof value !== "string") {
      return badRequest("Unexpected file field in inquiry form.");
    }
    fields[key] = value;
  }

  const origin = inquiryOrigin(req, fields.tenantId);
  if (origin === false || (origin && req.headers.has(probeHeader))) {
    return NextResponse.json({ ok: false }, { status: 403, headers: { Vary: "Origin" } });
  }
  const allowedOrigin = typeof origin === "string" ? origin : undefined;

  // 防垃圾蜜罐优先拦截：命中时直接静默返回成功，绝不写入任何附件或询盘记录
  if (fields.company_website_fax?.trim()) {
    const res = NextResponse.json({ ok: true, filtered: true });
    res.headers.append("Vary", "Origin");
    if (allowedOrigin) res.headers.set("Access-Control-Allow-Origin", allowedOrigin);
    return res;
  }

  if (req.headers.has(probeHeader) || Object.keys(fields).some((key) => key.startsWith("probe_"))) {
    return badRequest("Probe requests cannot include multipart payloads.", allowedOrigin);
  }

  const tenantId = fields.tenantId?.trim() ?? "";
  const fullName = fields.fullName?.trim() ?? "";
  const email = fields.email?.trim() ?? "";
  const requirements = fields.requirements?.trim() ?? "";
  const phone = fields.phone ?? "";
  if (
    !tenantId ||
    !/^[a-z0-9-]{1,100}$/.test(tenantId) ||
    !fullName ||
    fullName.length > 120 ||
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !requirements ||
    requirements.length < 10 ||
    requirements.length > 2000 ||
    phone.length > 80
  ) {
    return badRequest("Invalid inquiry fields.", allowedOrigin);
  }

  if (rawFiles.length > INQUIRY_ATTACHMENT_MAX_FILES) {
    return badRequest(
      `At most ${INQUIRY_ATTACHMENT_MAX_FILES} attachments are allowed per inquiry.`,
      allowedOrigin
    );
  }
  let declaredTotal = 0;
  for (const file of rawFiles) {
    if (file.size > INQUIRY_ATTACHMENT_MAX_FILE_BYTES) {
      return badRequest("Attachment exceeds the 10 MB per-file limit.", allowedOrigin);
    }
    declaredTotal += file.size;
    if (declaredTotal > INQUIRY_ATTACHMENT_MAX_TOTAL_BYTES) {
      return badRequest("Total attachment size exceeds the 25 MB limit.", allowedOrigin);
    }
  }

  const hasProduct = Boolean(
    fields.sourcePage || fields.productName || fields.sku || fields.specifications
  );
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, tenantId);
  const published = loadPublishedSite(tenantId);
  const standalone =
    !published &&
    !hasProduct &&
    (!deployment(paths) || (!fields.lineItems && canReceiveForgeInquiry(req, paths, tenantId)));
  const site = published ?? (standalone ? await loadCompiledTenantSite(tenantId) : null);
  if (!site || site.tenantId !== tenantId) {
    return badRequest("Invalid inquiry site.", allowedOrigin);
  }

  const locale = fields.locale?.trim() || site.defaultLocale;
  if (!site.locales.includes(locale)) {
    return badRequest("Invalid inquiry locale.", allowedOrigin);
  }

  let context: Record<string, string> = {};
  if (hasProduct) {
    const page = site.pages.find(
      (p) =>
        p.route === fields.sourcePage &&
        p.pageType === "product-detail" &&
        p.route.startsWith(`/${locale}/`)
    );
    const props = page?.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")
      ?.props as Record<string, unknown> | undefined;
    const explicitExpected = props?.product as Record<string, string> | undefined;
    const expected =
      explicitExpected ??
      (resolvePageProductContext(page as unknown as ShellPageData) as unknown as
        | Record<string, string>
        | undefined);
    if (
      !expected ||
      ["productName", "sku", "specifications", "sourcePage"].some(
        (key) => fields[key] !== expected[key]
      )
    ) {
      return badRequest("Invalid inquiry product context.", allowedOrigin);
    }
    context = expected;
  }

  const lineItems = validateMultipartLineItems(fields.lineItems, site, locale);
  if (lineItems === null) {
    return badRequest("Invalid inquiry line items.", allowedOrigin);
  }

  const attachmentInputs: UploadedAttachmentInput[] = [];
  for (const file of rawFiles) {
    const bytes = Buffer.from(await file.arrayBuffer());
    attachmentInputs.push({
      fileName: file.name,
      declaredMime: file.type || "",
      bytes,
    });
  }

  const attachmentCheck = validateInquiryAttachmentsBatch(attachmentInputs);
  if (!attachmentCheck.ok) {
    return badRequest(attachmentCheck.error, allowedOrigin);
  }

  const hasDossierDir = existsSync(paths.dossierDir);
  const inquiriesBaseDir = hasDossierDir
    ? paths.inquiriesDir
    : join(root, "apps", "platform", "data", "inquiries");
  const targetFile = hasDossierDir
    ? paths.inquiriesFile
    : join(inquiriesBaseDir, `${tenantId}.jsonl`);
  mkdirSync(inquiriesBaseDir, { recursive: true });

  const id = randomUUID();
  const savedAttachments: InquiryAttachmentMeta[] = saveInquiryAttachments({
    workspaceRoot: root,
    slug: tenantId,
    inquiryId: id,
    attachments: attachmentCheck.items,
  });

  const attribution = resolveInquiryAttribution({
    aiSource: fields.aiSource || fields.ai_source,
    utmSource: fields.utmSource || fields.utm_source,
    referrer: fields.referrer,
    headerReferer: req.headers.get("referer"),
    siteDomain: site.domain,
    requestHost: req.headers.get("host"),
  });

  const record = {
    id,
    receivedAt: new Date().toISOString(),
    tenantId,
    locale,
    ...context,
    ...(lineItems.length > 0 ? { lineItems } : {}),
    ...(fields.requestType?.trim() ? { requestType: fields.requestType.trim().slice(0, 60) } : {}),
    ...(fields.quantity?.trim() ? { quantity: fields.quantity.trim().slice(0, 60) } : {}),
    ...(savedAttachments.length > 0 ? { attachments: savedAttachments } : {}),
    aiSource: attribution.aiSource,
    ...(attribution.referrer ? { referrer: attribution.referrer } : {}),
    ...(attribution.utmSource ? { utmSource: attribution.utmSource } : {}),
    fullName,
    email,
    phone,
    requirements,
  };

  appendFileSync(targetFile, JSON.stringify(record) + "\n", "utf8");
  if (hasDossierDir) {
    try {
      enqueueInquiryNotice(paths, tenantId, id);
    } catch {
      console.error("询盘已归档，通知入队失败", tenantId, id);
    }
  }

  const response = NextResponse.json({
    ok: true,
    id,
    ...(savedAttachments.length > 0 ? { attachments: savedAttachments } : {}),
  });
  response.headers.append("Vary", "Origin");
  if (allowedOrigin) response.headers.set("Access-Control-Allow-Origin", allowedOrigin);
  return response;
}

/** 仅对管理员已绑定的外部独立站开放 JSON 提交预检。 */
export function OPTIONS(req: NextRequest) {
  return inquiryPreflight(req);
}

/** 公开询盘与独立站回流接口：同时兼容既有 application/json 与多图纸附件 multipart/form-data。 */
export async function POST(req: NextRequest) {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("multipart/form-data")) {
    return handleMultipartInquiry(req);
  }
  return handleInquiry(req);
}
