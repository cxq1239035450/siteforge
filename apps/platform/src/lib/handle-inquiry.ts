import type { CompiledTenantSite } from "@siteforge/contracts";
import { resolvePageProductContext, type ShellPageData } from "@siteforge/storefront-ui";
import { loadCompiledTenantSite, loadPublishedSite } from "./tenant-store";
import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { resolveWorkspaceRoot } from "./admin-auth";
import { deployment } from "./release-store";
import { acceptInquiryProbe, probeHeader } from "./inquiry-probe";
import { enqueueInquiryNotice } from "./inquiry-mail";
import { canReceiveForgeInquiry, inquiryOrigin } from "./inquiry-access";

interface ValidatedLineItem {
  slug?: string;
  productName: string;
  sku?: string;
  quantity: string;
  specifications?: string;
  sourcePage?: string;
}

export interface InquiryAttachmentRecord {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  relativePath: string;
}

/** 公开询盘单个图纸/规格单附件最大体积上限（10 MB）。 */
export const INQUIRY_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

const ALLOWED_ATTACHMENT_MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".pdf": "application/pdf",
  ".step": "model/step",
  ".stp": "model/step",
  ".dxf": "image/vnd.dxf",
  ".dwg": "image/vnd.dwg",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

const FORBIDDEN_DECLARED_MIMES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "application/javascript",
  "text/javascript",
  "application/ecmascript",
  "application/x-msdownload",
  "application/x-dosexec",
  "application/x-executable",
  "application/x-sh",
  "application/x-httpd-php",
]);

const DANGEROUS_MARKUP_RE =
  /(?:<!doctype\s+html|<html\b|<svg\b|<script\b|<iframe\b|<object\b|<embed\b|javascript:|on(?:error|load|click|mouseover)\s*=)/i;

/** 剥离路径穿越片段与危险字符，仅保留白名单扩展名及安全文件名。 */
export function sanitizeAttachmentFileName(
  rawName: string
): { safeName: string; extension: string } | null {
  if (!rawName || rawName.includes("\0")) return null;
  const baseName = rawName.split(/[\\/]/).pop()?.trim() ?? "";
  if (!baseName) return null;
  const dotIdx = baseName.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const extension = baseName.slice(dotIdx).toLowerCase();
  if (!Object.hasOwn(ALLOWED_ATTACHMENT_MIME_BY_EXT, extension)) {
    return null;
  }
  const rawStem = baseName.slice(0, dotIdx);
  const cleanedStem = rawStem
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 80);
  const safeStem = cleanedStem || "attachment";
  return { safeName: `${safeStem}${extension}`, extension };
}

/** 检测常见可执行程序魔数头（PE/MZ、ELF、Mach-O、Shebang），防止危险载荷伪装。 */
function hasExecutableSignature(bytes: Buffer): boolean {
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return true; // MZ (Windows PE/EXE/DLL)
  if (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21) return true; // #! (script)
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return true; // ELF
  }
  if (bytes.length >= 4) {
    const b0 = bytes[0];
    const b1 = bytes[1];
    const b2 = bytes[2];
    const b3 = bytes[3];
    const isMachO =
      (b0 === 0xfe && b1 === 0xed && b2 === 0xfa && (b3 === 0xce || b3 === 0xcf)) ||
      ((b0 === 0xce || b0 === 0xcf) && b1 === 0xfa && b2 === 0xed && b3 === 0xfe) ||
      (b0 === 0xca && b1 === 0xfe && b2 === 0xba && b3 === 0xbe);
    if (isMachO) return true;
  }
  return false;
}

/** 读取文本文件头部并剔除 UTF-8 BOM，用于检测伪装 HTML/SVG/JS 载荷及校验文本型图纸。 */
function decodeHeadText(bytes: Buffer, maxBytes = 4096): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, maxBytes));
  return slice.toString("utf8").replace(/^\uFEFF/, "");
}

/** 对上传附件执行扩展名白名单、体积上限、MIME 阻断与 Magic Bytes/内容结构安全核验。 */
export function validateInquiryAttachment(
  rawFileName: string,
  declaredMime: string,
  bytes: Buffer
):
  | { ok: true; safeName: string; mimeType: string; sizeBytes: number }
  | { ok: false; error: string } {
  const sanitized = sanitizeAttachmentFileName(rawFileName);
  if (!sanitized) {
    return { ok: false, error: "Unsupported attachment file type." };
  }
  const normalizedDeclared = declaredMime.split(";")[0].trim().toLowerCase();
  if (normalizedDeclared && FORBIDDEN_DECLARED_MIMES.has(normalizedDeclared)) {
    return { ok: false, error: "Forbidden attachment MIME type." };
  }
  if (bytes.length === 0) {
    return { ok: false, error: "Attachment file is empty." };
  }
  if (bytes.length > INQUIRY_ATTACHMENT_MAX_BYTES) {
    return { ok: false, error: "Attachment exceeds the 10 MB size limit." };
  }
  if (hasExecutableSignature(bytes)) {
    return { ok: false, error: "Executable payloads are not allowed." };
  }

  const { safeName, extension } = sanitized;
  const canonicalMime = ALLOWED_ATTACHMENT_MIME_BY_EXT[extension];

  switch (extension) {
    case ".pdf": {
      const hasPdfMagic =
        bytes.length >= 5 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d; // %PDF-
      if (!hasPdfMagic) {
        return { ok: false, error: "Invalid PDF signature." };
      }
      break;
    }
    case ".png": {
      const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      const ok =
        bytes.length >= pngSig.length && pngSig.every((v, idx) => bytes[idx] === v);
      if (!ok) return { ok: false, error: "Invalid PNG signature." };
      break;
    }
    case ".jpg":
    case ".jpeg": {
      const ok =
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff;
      if (!ok) return { ok: false, error: "Invalid JPEG signature." };
      break;
    }
    case ".xlsx": {
      const hasZipMagic =
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 0x03 &&
        bytes[3] === 0x04;
      const looksLikeOfficeZip =
        bytes.includes(Buffer.from("[Content_Types].xml", "ascii")) ||
        bytes.includes(Buffer.from("xl/", "ascii"));
      if (!hasZipMagic || !looksLikeOfficeZip) {
        return { ok: false, error: "Invalid XLSX workbook signature." };
      }
      break;
    }
    case ".dwg": {
      // AutoCAD DWG 文件头以 AC10xx / AC1.x 开头
      const ok =
        bytes.length >= 6 &&
        bytes[0] === 0x41 &&
        bytes[1] === 0x43 &&
        bytes[2] === 0x31 &&
        (bytes[3] === 0x30 || bytes[3] === 0x2e);
      if (!ok) return { ok: false, error: "Invalid DWG signature." };
      break;
    }
    case ".step":
    case ".stp": {
      if (bytes.includes(0x00)) {
        return { ok: false, error: "Invalid binary content in STEP file." };
      }
      const head = decodeHeadText(bytes, 4096);
      if (DANGEROUS_MARKUP_RE.test(head) || !/^\s*ISO-10303-21;/i.test(head)) {
        return { ok: false, error: "Invalid STEP file header." };
      }
      break;
    }
    case ".dxf": {
      const isBinaryDxf = bytes
        .subarray(0, 22)
        .equals(Buffer.from("AutoCAD Binary DXF\r\n\x1a\x00", "ascii"));
      if (!isBinaryDxf) {
        if (bytes.includes(0x00)) {
          return { ok: false, error: "Invalid binary content in DXF file." };
        }
        const head = decodeHeadText(bytes, 4096);
        if (
          DANGEROUS_MARKUP_RE.test(head) ||
          !/^\s*(?:0|999)\r?\n/.test(head)
        ) {
          return { ok: false, error: "Invalid DXF structure." };
        }
      }
      break;
    }
    case ".csv": {
      if (bytes.includes(0x00)) {
        return { ok: false, error: "Invalid binary content in CSV file." };
      }
      const head = decodeHeadText(bytes, 4096);
      if (DANGEROUS_MARKUP_RE.test(head) || /^\s*<\?xml\b/i.test(head)) {
        return { ok: false, error: "Disallowed markup detected in CSV file." };
      }
      break;
    }
    default:
      return { ok: false, error: "Unsupported attachment file type." };
  }

  return {
    ok: true,
    safeName,
    mimeType: canonicalMime,
    sizeBytes: bytes.length,
  };
}

/** 识别 multipart/form-data 中的文件条目（兼容 Node/Web File 与 Blob 实现）。 */
function isUploadedFileEntry(
  value: FormDataEntryValue
): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as File).arrayBuffer === "function" &&
    typeof (value as File).name === "string"
  );
}

/** 将请求体统一解析为纯对象字段与可选上传附件，同时兼容 application/json 与 multipart/form-data。 */
async function parseInquiryRequest(
  req: NextRequest
): Promise<
  | { ok: true; input: unknown; attachment: File | null }
  | { ok: false; error: string }
> {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("multipart/form-data")) {
    const json: unknown = await req.json().catch(() => null);
    return { ok: true, input: json, attachment: null };
  }

  const formData = await req.formData().catch(() => null);
  if (!formData) {
    return { ok: false, error: "Invalid multipart inquiry payload." };
  }

  const fields: Record<string, unknown> = {};
  let attachment: File | null = null;
  for (const [key, value] of formData.entries()) {
    if (key === "attachment") {
      if (typeof value === "string") {
        if (value.trim().length > 0) {
          return { ok: false, error: "Invalid attachment field." };
        }
        continue;
      }
      if (!isUploadedFileEntry(value)) {
        return { ok: false, error: "Invalid attachment field." };
      }
      // 浏览器在未选文件时会提交空名空体积 File，静默视为无附件
      if (value.size === 0 && !value.name.trim()) {
        continue;
      }
      if (attachment !== null) {
        return { ok: false, error: "Only one attachment is allowed per inquiry." };
      }
      attachment = value;
      continue;
    }
    if (typeof value !== "string") {
      return { ok: false, error: "Unexpected file field in inquiry form." };
    }
    fields[key] = value;
  }

  return { ok: true, input: fields, attachment };
}

const ALLOWED_AI_SOURCES = [
  "chatgpt",
  "perplexity",
  "claude",
  "google",
  "bing",
  "yandex",
  "direct",
  "referral",
] as const;

export type InquiryAiSource = (typeof ALLOWED_AI_SOURCES)[number];

/** 从显式标记、UTM 参数或来源主机名识别询盘的搜索与 AI 归因渠道。 */
function matchAttributionKeyword(raw: string): InquiryAiSource | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if ((ALLOWED_AI_SOURCES as readonly string[]).includes(lower)) {
    return lower as InquiryAiSource;
  }
  if (lower.includes("chatgpt") || lower.includes("openai")) return "chatgpt";
  if (lower.includes("perplexity")) return "perplexity";
  if (lower.includes("claude") || lower.includes("anthropic")) return "claude";
  if (lower.includes("google")) return "google";
  if (lower.includes("bing") || lower.includes("copilot")) return "bing";
  if (lower.includes("yandex")) return "yandex";
  return null;
}

/** 归一化询盘来源渠道（aiSource / utmSource / referrer），同源站内跳转归为 direct。 */
export function resolveInquiryAttribution(params: {
  aiSource?: string;
  utmSource?: string;
  referrer?: string;
  headerReferer?: string | null;
  siteDomain?: string;
  requestHost?: string | null;
}): { aiSource: InquiryAiSource; referrer?: string; utmSource?: string } {
  const utmSource = params.utmSource?.trim().slice(0, 80) || undefined;
  const rawReferrer = (params.referrer?.trim() || params.headerReferer?.trim() || "").slice(0, 300);
  const referrer = rawReferrer || undefined;

  const fromExplicit = params.aiSource ? matchAttributionKeyword(params.aiSource) : null;
  if (fromExplicit) {
    return { aiSource: fromExplicit, ...(referrer ? { referrer } : {}), ...(utmSource ? { utmSource } : {}) };
  }

  const fromUtm = utmSource ? matchAttributionKeyword(utmSource) : null;
  if (fromUtm) {
    return { aiSource: fromUtm, ...(referrer ? { referrer } : {}), ...(utmSource ? { utmSource } : {}) };
  }

  if (referrer && URL.canParse(referrer)) {
    const parsed = new URL(referrer);
    const refHost = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const fromRef = matchAttributionKeyword(refHost);
    if (fromRef) {
      return { aiSource: fromRef, referrer, ...(utmSource ? { utmSource } : {}) };
    }
    const siteHost =
      params.siteDomain && URL.canParse(params.siteDomain)
        ? new URL(params.siteDomain).hostname.toLowerCase().replace(/^www\./, "")
        : "";
    const reqHost = (params.requestHost ?? "").split(":")[0].toLowerCase().replace(/^www\./, "");
    if (refHost && refHost !== siteHost && refHost !== reqHost && refHost !== "localhost" && refHost !== "127.0.0.1") {
      return { aiSource: "referral", referrer, ...(utmSource ? { utmSource } : {}) };
    }
  }

  return { aiSource: "direct", ...(referrer ? { referrer } : {}), ...(utmSource ? { utmSource } : {}) };
}

/** 校验并清洗多型号询价清单（支持 FormData JSON 字符串或原生数组格式），拦截跨租户路径伪造。 */
function parseAndValidateLineItems(
  raw: unknown,
  site: CompiledTenantSite,
  locale: string
): ValidatedLineItem[] | null {
  if (raw === undefined || raw === "") return [];
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list) || list.length > 25) return null;

  const validated: ValidatedLineItem[] = [];
  for (const entry of list) {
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

    validated.push({
      ...(slug ? { slug } : {}),
      productName,
      ...(sku ? { sku } : {}),
      quantity,
      ...(specifications ? { specifications } : {}),
      ...(sourcePage ? { sourcePage } : {}),
    });
  }
  return validated;
}

/** 接收公开工程询盘、多型号 BOM 询价单、带图纸附件的 multipart 表单或外部独立站回流 Webhook，经防蜜罐校验后归档至对应工作区 dossier/inquiries/。 */
export async function handleInquiry(req: NextRequest, preview?: CompiledTenantSite) {
  const parsed = await parseInquiryRequest(req);
  const input = parsed.ok ? parsed.input : null;
  const origin = inquiryOrigin(req, (input as Record<string, unknown> | null)?.tenantId);
  if (origin === false || (origin && (preview || req.headers.has(probeHeader))))
    return NextResponse.json({ ok: false }, { status: 403, headers: { Vary: "Origin" } });
  if (!parsed.ok) {
    const badRes = NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
    badRes.headers.append("Vary", "Origin");
    if (origin) badRes.headers.set("Access-Control-Allow-Origin", origin);
    return badRes;
  }
  const response = await receiveInquiry(req, parsed.input, parsed.attachment, preview);
  response.headers.append("Vary", "Origin");
  if (origin) response.headers.set("Access-Control-Allow-Origin", origin);
  return response;
}

/** 所有来源共用字段、附件安全、租户、产品上下文和防垃圾核验，预览与探针不写客户记录与附件。 */
async function receiveInquiry(
  req: NextRequest,
  input: unknown,
  attachmentFile: File | null,
  preview?: CompiledTenantSite
) {
  const invalid = (error = "Invalid inquiry fields.") =>
    NextResponse.json({ ok: false, error }, { status: 400 });
  if (!input || typeof input !== "object" || Array.isArray(input)) return invalid();

  const rawEntries = Object.entries(input as Record<string, unknown>);
  if (rawEntries.some(([k, v]) => k !== "lineItems" && typeof v !== "string")) return invalid();

  const body: Record<string, string> = {};
  for (const [k, v] of rawEntries) {
    if (typeof v === "string") body[k] = v;
  }

  if (body.company_website_fax?.trim()) return NextResponse.json({ ok: true, filtered: true });
  const tenantId = body.tenantId;
  const fullName = body.fullName?.trim();
  const email = body.email?.trim();
  const requirements = body.requirements?.trim();
  if (!tenantId || !/^[a-z0-9-]{1,100}$/.test(tenantId) || !fullName || fullName.length > 120 ||
      !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !requirements || requirements.length < 10 || requirements.length > 2000 ||
      (body.phone?.length ?? 0) > 80) return invalid();
  const hasProduct = !!(body.sourcePage || body.productName || body.sku || body.specifications);
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, tenantId);
  // 已批准的独立源码工程可通过绑定域名回流通用询盘，防止使用模板清单冒充该站的产品上下文。
  const published = preview ?? loadPublishedSite(tenantId);
  const standalone = !published && !hasProduct && (!deployment(paths) || (
    !(input as Record<string, unknown>).lineItems && canReceiveForgeInquiry(req, paths, tenantId)
  ));
  const site = published ?? (standalone ? await loadCompiledTenantSite(tenantId) : null);
  if (!site || site.tenantId !== tenantId) return invalid();
  const locale = body.locale || site.defaultLocale;
  if (!site.locales.includes(locale)) return invalid();

  let context: Record<string, string> = {};
  if (hasProduct) {
    const page = site.pages.find(
      (p) => p.route === body.sourcePage && p.pageType === "product-detail" && p.route.startsWith("/" + locale + "/")
    );
    const props = page?.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props as Record<string, unknown> | undefined;
    const explicitExpected = props?.product as Record<string, string> | undefined;
    const expected = explicitExpected ?? (resolvePageProductContext(page as unknown as ShellPageData) as unknown as Record<string, string> | undefined);
    if (!expected || ["productName", "sku", "specifications", "sourcePage"].some((key) => body[key] !== expected[key])) return invalid();
    context = expected;
  }

  const lineItems = parseAndValidateLineItems(
    (input as Record<string, unknown>).lineItems,
    site,
    locale
  );
  if (lineItems === null) return invalid();

  let validatedAttachment:
    | { safeName: string; mimeType: string; sizeBytes: number; bytes: Buffer }
    | null = null;
  if (attachmentFile) {
    if (attachmentFile.size > INQUIRY_ATTACHMENT_MAX_BYTES) {
      return invalid("Attachment exceeds the 10 MB size limit.");
    }
    const bytes = Buffer.from(await attachmentFile.arrayBuffer());
    const checked = validateInquiryAttachment(
      attachmentFile.name,
      attachmentFile.type || "",
      bytes
    );
    if (!checked.ok) {
      return invalid(checked.error);
    }
    validatedAttachment = {
      safeName: checked.safeName,
      mimeType: checked.mimeType,
      sizeBytes: checked.sizeBytes,
      bytes,
    };
  }

  if (req.headers.has(probeHeader) || rawEntries.some(([key]) => key.startsWith("probe_"))) {
    if (preview || hasProduct || lineItems.length || validatedAttachment) return invalid();
    const probe = await acceptInquiryProbe(paths, body, req.headers.get(probeHeader));
    return probe ? NextResponse.json(probe, { headers: { "Cache-Control": "no-store" } }) : invalid();
  }
  if (preview) return NextResponse.json({ ok: true, preview: true }, { headers: { "Cache-Control": "no-store" } });
  const hasDossierDir = existsSync(paths.dossierDir);
  const inquiriesBaseDir = hasDossierDir
    ? paths.inquiriesDir
    : join(root, "apps", "platform", "data", "inquiries");
  const targetFile = hasDossierDir
    ? paths.inquiriesFile
    : join(inquiriesBaseDir, `${tenantId}.jsonl`);

  mkdirSync(inquiriesBaseDir, { recursive: true });

  const attribution = resolveInquiryAttribution({
    aiSource: body.aiSource || body.ai_source,
    utmSource: body.utmSource || body.utm_source,
    referrer: body.referrer,
    headerReferer: req.headers.get("referer"),
    siteDomain: site.domain,
    requestHost: req.headers.get("host"),
  });

  const id = randomUUID();
  let attachmentRecord: InquiryAttachmentRecord | undefined;
  if (validatedAttachment) {
    const attachmentDir = hasDossierDir
      ? join(paths.inquiriesDir, "attachments", id)
      : join(inquiriesBaseDir, "attachments", tenantId, id);
    const resolvedDir = resolve(attachmentDir);
    const resolvedFile = resolve(attachmentDir, validatedAttachment.safeName);
    if (!resolvedFile.startsWith(resolvedDir + sep)) {
      return invalid("Invalid attachment path.");
    }
    mkdirSync(resolvedDir, { recursive: true });
    writeFileSync(resolvedFile, validatedAttachment.bytes);
    attachmentRecord = {
      fileName: validatedAttachment.safeName,
      mimeType: validatedAttachment.mimeType,
      sizeBytes: validatedAttachment.sizeBytes,
      relativePath: relative(root, resolvedFile).replace(/\\/g, "/"),
    };
  }

  const record = {
    id,
    receivedAt: new Date().toISOString(),
    tenantId,
    locale,
    ...context,
    ...(lineItems.length > 0 ? { lineItems } : {}),
    ...(body.requestType?.trim() ? { requestType: body.requestType.trim().slice(0, 60) } : {}),
    ...(body.quantity?.trim() ? { quantity: body.quantity.trim().slice(0, 60) } : {}),
    ...(attachmentRecord ? { attachment: attachmentRecord } : {}),
    aiSource: attribution.aiSource,
    ...(attribution.referrer ? { referrer: attribution.referrer } : {}),
    ...(attribution.utmSource ? { utmSource: attribution.utmSource } : {}),
    fullName,
    email,
    phone: body.phone || "",
    requirements,
  };
  appendFileSync(targetFile, JSON.stringify(record) + "\n", "utf-8");
  if (hasDossierDir) {
    try { enqueueInquiryNotice(paths, tenantId, id); }
    catch { console.error("询盘已归档，通知入队失败", tenantId, id); }
  }

  return NextResponse.json({
    ok: true,
    id,
    ...(attachmentRecord
      ? {
          attachment: {
            fileName: attachmentRecord.fileName,
            mimeType: attachmentRecord.mimeType,
            sizeBytes: attachmentRecord.sizeBytes,
          },
        }
      : {}),
  });
}
