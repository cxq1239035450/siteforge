/**
 * @file 公开询盘图纸与文档附件安全核验、非公开落盘与受鉴权下载服务
 * @description 统一校验扩展名白名单、魔数文件头与纯 ASCII 图纸结构，拒绝伪装 HTML/SVG/JS/EXE 载荷、
 * 超限体积与路径穿越；仅将附件以 UUID 文件名持久化至非公开目录 `tenants/<slug>/inquiry-attachments/`。
 */
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { resolve, sep } from "node:path";
import type { InquiryAttachmentMeta } from "@siteforge/contracts";

/** 单份图纸/文档附件体积上限：10 MB。 */
export const INQUIRY_ATTACHMENT_MAX_FILE_BYTES = 10 * 1024 * 1024;
/** 单条询盘全部附件累计体积上限：25 MB。 */
export const INQUIRY_ATTACHMENT_MAX_TOTAL_BYTES = 25 * 1024 * 1024;
/** 单条询盘允许上传的最多附件数量：5 个。 */
export const INQUIRY_ATTACHMENT_MAX_FILES = 5;

/** 允许上传的图纸、BOM 规格单与图片扩展名白名单及规范 MIME 映射（兼容既有 .xlsx/.csv BOM 表单）。 */
export const ALLOWED_INQUIRY_ATTACHMENT_MIME_BY_EXT = {
  ".pdf": "application/pdf",
  ".step": "model/step",
  ".stp": "model/step",
  ".igs": "model/iges",
  ".dxf": "image/vnd.dxf",
  ".dwg": "image/vnd.dwg",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".zip": "application/zip",
} as const;

export type AllowedInquiryAttachmentExt = keyof typeof ALLOWED_INQUIRY_ATTACHMENT_MIME_BY_EXT;

const TENANT_SLUG_RE = /^[a-z0-9-]{1,100}$/;
const ATTACHMENT_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  "text/xml",
  "application/xml",
]);

const DANGEROUS_MARKUP_RE =
  /(?:<!doctype\s+html|<html\b|<head\b|<body\b|<svg\b|<script\b|<iframe\b|<object\b|<embed\b|javascript:|vbscript:|on(?:error|load|click|mouseover)\s*=)/i;

export interface UploadedAttachmentInput {
  fileName: string;
  declaredMime: string;
  bytes: Buffer;
}

export interface ValidatedInquiryAttachment {
  safeName: string;
  extension: AllowedInquiryAttachmentExt;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  bytes: Buffer;
}

interface StoredAttachmentSidecar extends InquiryAttachmentMeta {
  tenant_id: string;
  inquiry_id: string;
}

/** 剥离目录穿越片段与危险字符，仅放行白名单扩展名并返回安全文件名。 */
export function sanitizeInquiryAttachmentName(rawName: string): {
  safeName: string;
  extension: AllowedInquiryAttachmentExt;
  mimeType: string;
} | null {
  if (!rawName || rawName.includes("\0")) return null;
  const baseName = rawName.split(/[\\/]/).pop()?.trim() ?? "";
  if (!baseName || baseName === "." || baseName === "..") return null;
  const dotIdx = baseName.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const extRaw = baseName.slice(dotIdx).toLowerCase();
  if (!Object.hasOwn(ALLOWED_INQUIRY_ATTACHMENT_MIME_BY_EXT, extRaw)) {
    return null;
  }
  const extension = extRaw as AllowedInquiryAttachmentExt;
  const rawStem = baseName.slice(0, dotIdx);
  const cleanedStem = rawStem
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 80);
  const safeStem = cleanedStem || "drawing";
  return {
    safeName: `${safeStem}${extension}`,
    extension,
    mimeType: ALLOWED_INQUIRY_ATTACHMENT_MIME_BY_EXT[extension],
  };
}

/** 检测常见可执行程序魔数头（Windows PE/MZ、ELF、Mach-O、脚本 Shebang）。 */
function hasExecutableMagic(bytes: Buffer): boolean {
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return true;
  if (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21) return true;
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return true;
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

/** 判断字节缓冲是否为安全纯 ASCII 文本（允许可选 UTF-8 BOM、制表符、换行及可见 ASCII）。 */
function isSafeAsciiBuffer(bytes: Buffer): boolean {
  let start = 0;
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    start = 3;
  }
  for (let i = start; i < bytes.length; i += 1) {
    const byte = bytes[i];
    const allowed =
      byte === 0x09 || byte === 0x0a || byte === 0x0d || (byte >= 0x20 && byte <= 0x7e);
    if (!allowed) return false;
  }
  return true;
}

/** 解码全量文本内容（剔除 UTF-8 BOM），防止超 64 KB 填充绕过恶意 HTML/SVG/JS 扫描。 */
function decodeFullText(bytes: Buffer): string {
  return bytes.toString("utf8").replace(/^\uFEFF/, "");
}

/** 对单个上传附件执行扩展名白名单、体积、MIME、魔数头与安全文本结构核验。 */
export function validateSingleInquiryAttachment(
  input: UploadedAttachmentInput
): { ok: true; item: ValidatedInquiryAttachment } | { ok: false; error: string } {
  const sanitized = sanitizeInquiryAttachmentName(input.fileName);
  if (!sanitized) {
    return { ok: false, error: "Unsupported attachment file type." };
  }

  const normalizedMime = input.declaredMime.split(";")[0].trim().toLowerCase();
  if (normalizedMime && FORBIDDEN_DECLARED_MIMES.has(normalizedMime)) {
    return { ok: false, error: "Forbidden attachment MIME type." };
  }

  const { bytes } = input;
  if (bytes.length === 0) {
    return { ok: false, error: "Attachment file is empty." };
  }
  if (bytes.length > INQUIRY_ATTACHMENT_MAX_FILE_BYTES) {
    return { ok: false, error: "Attachment exceeds the 10 MB per-file limit." };
  }
  if (hasExecutableMagic(bytes)) {
    return { ok: false, error: "Executable payloads are not allowed." };
  }

  const { safeName, extension, mimeType } = sanitized;

  switch (extension) {
    case ".pdf": {
      const ok =
        bytes.length >= 5 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d; // %PDF-
      if (!ok) return { ok: false, error: "Invalid PDF magic header." };
      break;
    }
    case ".png": {
      const pngMagic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      const ok =
        bytes.length >= pngMagic.length &&
        pngMagic.every((expected, idx) => bytes[idx] === expected);
      if (!ok) return { ok: false, error: "Invalid PNG magic header." };
      break;
    }
    case ".jpg":
    case ".jpeg": {
      const ok =
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff;
      if (!ok) return { ok: false, error: "Invalid JPEG magic header." };
      break;
    }
    case ".webp": {
      const ok =
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 && // RIFF
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50; // WEBP
      if (!ok) return { ok: false, error: "Invalid WebP magic header." };
      break;
    }
    case ".zip": {
      const ok =
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
          (bytes[2] === 0x05 && bytes[3] === 0x06) ||
          (bytes[2] === 0x07 && bytes[3] === 0x08));
      if (!ok) return { ok: false, error: "Invalid ZIP magic header." };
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
    case ".csv": {
      if (bytes.includes(0x00)) {
        return { ok: false, error: "Invalid binary content in CSV file." };
      }
      const text = decodeFullText(bytes);
      if (DANGEROUS_MARKUP_RE.test(text) || /^\s*<\?xml\b/i.test(text)) {
        return { ok: false, error: "Disallowed markup detected in CSV file." };
      }
      break;
    }
    case ".dwg": {
      const ok =
        bytes.length >= 6 &&
        bytes[0] === 0x41 &&
        bytes[1] === 0x43 &&
        bytes[2] === 0x31 &&
        (bytes[3] === 0x30 || bytes[3] === 0x2e); // AC10xx / AC1.x
      if (!ok) return { ok: false, error: "Invalid DWG magic header." };
      break;
    }
    case ".step":
    case ".stp": {
      if (!isSafeAsciiBuffer(bytes)) {
        return { ok: false, error: "STEP file must contain safe ASCII text." };
      }
      const text = decodeFullText(bytes);
      if (DANGEROUS_MARKUP_RE.test(text) || /^\s*<\?xml\b/i.test(text) || /^\s*</.test(text)) {
        return { ok: false, error: "Disallowed markup detected in STEP file." };
      }
      if (!/^\s*ISO-10303-21;/i.test(text)) {
        return { ok: false, error: "Invalid STEP header (missing ISO-10303-21;)." };
      }
      break;
    }
    case ".igs": {
      if (!isSafeAsciiBuffer(bytes)) {
        return { ok: false, error: "IGES file must contain safe ASCII text." };
      }
      const text = decodeFullText(bytes);
      if (DANGEROUS_MARKUP_RE.test(text) || /^\s*<\?xml\b/i.test(text) || /^\s*</.test(text)) {
        return { ok: false, error: "Disallowed markup detected in IGES file." };
      }
      const looksLikeIges =
        /^.{72}[SGDPT]/m.test(text) ||
        /\bS\s*1\s*$/m.test(text) ||
        /1H[,;]/.test(text);
      if (!looksLikeIges) {
        return { ok: false, error: "Invalid IGES structure." };
      }
      break;
    }
    case ".dxf": {
      const isBinaryDxf = bytes
        .subarray(0, 22)
        .equals(Buffer.from("AutoCAD Binary DXF\r\n\x1a\x00", "ascii"));
      if (!isBinaryDxf) {
        if (!isSafeAsciiBuffer(bytes)) {
          return { ok: false, error: "ASCII DXF file contains unsafe binary bytes." };
        }
        const text = decodeFullText(bytes);
        if (DANGEROUS_MARKUP_RE.test(text) || /^\s*<\?xml\b/i.test(text) || /^\s*</.test(text)) {
          return { ok: false, error: "Disallowed markup detected in DXF file." };
        }
        if (!/^\s*(?:0|999)\r?\n/.test(text)) {
          return { ok: false, error: "Invalid DXF structure." };
        }
      }
      break;
    }
  }

  return {
    ok: true,
    item: {
      safeName,
      extension,
      mimeType,
      sizeBytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes,
    },
  };
}

/** 批量核验最多 5 份附件、单文件 <= 10 MB、总计 <= 25 MB 与全量魔数/结构安全规则。 */
export function validateInquiryAttachmentsBatch(
  inputs: ReadonlyArray<UploadedAttachmentInput>
): { ok: true; items: ValidatedInquiryAttachment[] } | { ok: false; error: string } {
  if (inputs.length > INQUIRY_ATTACHMENT_MAX_FILES) {
    return {
      ok: false,
      error: `At most ${INQUIRY_ATTACHMENT_MAX_FILES} attachments are allowed per inquiry.`,
    };
  }

  let totalBytes = 0;
  const validated: ValidatedInquiryAttachment[] = [];
  for (const input of inputs) {
    totalBytes += input.bytes.length;
    if (totalBytes > INQUIRY_ATTACHMENT_MAX_TOTAL_BYTES) {
      return { ok: false, error: "Total attachment size exceeds the 25 MB limit." };
    }
    const checked = validateSingleInquiryAttachment(input);
    if (!checked.ok) return checked;
    validated.push(checked.item);
  }

  return { ok: true, items: validated };
}

/** 解析租户非公开询盘附件存储目录 `tenants/<slug>/inquiry-attachments`（严禁落入 `public/`）。 */
export function resolveTenantInquiryAttachmentsDir(
  workspaceRoot: string,
  slug: string
): string | null {
  if (!TENANT_SLUG_RE.test(slug)) return null;
  const tenantsRoot = resolve(workspaceRoot, "tenants");
  const targetDir = resolve(tenantsRoot, slug, "inquiry-attachments");
  if (!targetDir.startsWith(tenantsRoot + sep)) return null;
  return targetDir;
}

/** 将通过安全核验的图纸附件以 UUID 文件名持久化至非公开目录并返回无绝对路径泄露的元数据列表。 */
export function saveInquiryAttachments(params: {
  workspaceRoot: string;
  slug: string;
  inquiryId: string;
  attachments: ReadonlyArray<ValidatedInquiryAttachment>;
}): InquiryAttachmentMeta[] {
  const { workspaceRoot, slug, inquiryId, attachments } = params;
  if (attachments.length === 0) return [];
  const baseDir = resolveTenantInquiryAttachmentsDir(workspaceRoot, slug);
  if (!baseDir) {
    throw new Error(`Invalid tenant slug for inquiry attachments: ${slug}`);
  }

  mkdirSync(baseDir, { recursive: true });
  const uploadedAt = new Date().toISOString();
  const saved: InquiryAttachmentMeta[] = [];

  for (const item of attachments) {
    const id = randomUUID();
    const binaryPath = resolve(baseDir, `${id}${item.extension}`);
    const sidecarPath = resolve(baseDir, `${id}.meta.json`);
    if (
      !binaryPath.startsWith(baseDir + sep) ||
      !sidecarPath.startsWith(baseDir + sep)
    ) {
      throw new Error("Resolved attachment path escaped tenant attachment directory.");
    }

    const meta: InquiryAttachmentMeta = {
      id,
      file_name: item.safeName,
      extension: item.extension,
      mime_type: item.mimeType,
      size_bytes: item.sizeBytes,
      sha256: item.sha256,
      uploaded_at: uploadedAt,
    };
    const sidecar: StoredAttachmentSidecar = {
      ...meta,
      tenant_id: slug,
      inquiry_id: inquiryId,
    };

    writeFileSync(binaryPath, item.bytes);
    writeFileSync(sidecarPath, JSON.stringify(sidecar, null, 2) + "\n", "utf8");
    saved.push(meta);
  }

  return saved;
}

/** 校验租户标识、UUID 附件标识及真实路径边界后读取附件内容，拦截任何路径穿越或符号链接逃逸。 */
export function readInquiryAttachmentForDownload(params: {
  workspaceRoot: string;
  slug: string;
  attachmentId: string;
}):
  | { ok: true; meta: InquiryAttachmentMeta; bytes: Buffer }
  | { ok: false; status: 400 | 404; error: string } {
  const { workspaceRoot, slug, attachmentId } = params;
  if (!TENANT_SLUG_RE.test(slug)) {
    return { ok: false, status: 400, error: "Invalid site slug." };
  }
  if (!ATTACHMENT_UUID_RE.test(attachmentId)) {
    return { ok: false, status: 400, error: "Invalid attachment identifier." };
  }

  const baseDir = resolveTenantInquiryAttachmentsDir(workspaceRoot, slug);
  if (!baseDir || !existsSync(baseDir)) {
    return { ok: false, status: 404, error: "Attachment not found." };
  }

  const sidecarPath = resolve(baseDir, `${attachmentId}.meta.json`);
  if (!sidecarPath.startsWith(baseDir + sep) || !existsSync(sidecarPath)) {
    return { ok: false, status: 404, error: "Attachment not found." };
  }

  let sidecar: Partial<StoredAttachmentSidecar>;
  try {
    const sidecarStat = lstatSync(sidecarPath);
    if (sidecarStat.isSymbolicLink() || !sidecarStat.isFile()) {
      return { ok: false, status: 404, error: "Attachment not found." };
    }
    sidecar = JSON.parse(readFileSync(sidecarPath, "utf8")) as Partial<StoredAttachmentSidecar>;
  } catch {
    return { ok: false, status: 404, error: "Attachment metadata unavailable." };
  }

  if (
    sidecar.id !== attachmentId ||
    sidecar.tenant_id !== slug ||
    typeof sidecar.extension !== "string" ||
    !Object.hasOwn(ALLOWED_INQUIRY_ATTACHMENT_MIME_BY_EXT, sidecar.extension) ||
    typeof sidecar.file_name !== "string" ||
    typeof sidecar.mime_type !== "string" ||
    typeof sidecar.size_bytes !== "number"
  ) {
    return { ok: false, status: 404, error: "Attachment metadata mismatch." };
  }

  const binaryPath = resolve(baseDir, `${attachmentId}${sidecar.extension}`);
  if (!binaryPath.startsWith(baseDir + sep) || !existsSync(binaryPath)) {
    return { ok: false, status: 404, error: "Attachment file not found." };
  }

  try {
    const stat = lstatSync(binaryPath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return { ok: false, status: 404, error: "Attachment file not found." };
    }
    const realBase = realpathSync(baseDir);
    const realFile = realpathSync(binaryPath);
    if (!realFile.startsWith(realBase + sep)) {
      return { ok: false, status: 404, error: "Attachment path boundary violation." };
    }
    const bytes = readFileSync(binaryPath);
    return {
      ok: true,
      meta: {
        id: sidecar.id,
        file_name: sidecar.file_name,
        extension: sidecar.extension,
        mime_type: sidecar.mime_type,
        size_bytes: bytes.length,
        ...(typeof sidecar.sha256 === "string" ? { sha256: sidecar.sha256 } : {}),
        ...(typeof sidecar.uploaded_at === "string" ? { uploaded_at: sidecar.uploaded_at } : {}),
      },
      bytes,
    };
  } catch {
    return { ok: false, status: 404, error: "Failed to read attachment." };
  }
}

/** 构造安全的附件下载响应头：强制下载、禁止 MIME 嗅探、禁止脚本执行与代理缓存。 */
export function buildAttachmentDownloadHeaders(
  meta: InquiryAttachmentMeta
): Record<string, string> {
  const safeAsciiName = meta.file_name
    .replace(/[\r\n"\\]/g, "_")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120) || `attachment${meta.extension}`;
  const encodedName = encodeURIComponent(safeAsciiName);
  return {
    "Content-Type": meta.mime_type || "application/octet-stream",
    "Content-Disposition": `attachment; filename="${safeAsciiName}"; filename*=UTF-8''${encodedName}`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
    "Cache-Control": "private, no-store",
    "X-Frame-Options": "DENY",
  };
}
