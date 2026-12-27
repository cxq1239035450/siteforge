/**
 * @file 公司资料上传与解析接口
 * @description 管理员上传资料压缩包（文件夹打包）或单个模板、PDF、Word 文档，服务端解压并解析为待核对草稿，暂存可解析的原件 24 小时。
 */
import type { NextRequest } from "next/server";
import type {
  MaterialFileReport,
  MaterialSkippedFile,
  MaterialSource,
  MaterialsDraft,
  MaterialsParseResult,
} from "@siteforge/contracts";
import { getAgentStatus } from "@siteforge/adapters/src/agent";
import { createEmptyMaterialsDraft, mergeMaterialDrafts, parseStructuredMaterial } from "@siteforge/ingestor";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../lib/admin-auth";
import { extractDocumentText, extractMaterialsWithAi } from "../../../../lib/material-extract";
import {
  MATERIAL_BATCH_BYTES, MATERIAL_BATCH_MIB, MATERIAL_FILES, MATERIAL_FILE_BYTES, materialUploadSizeError,
} from "../../../../lib/material-upload-limits";
import { isUsableRasterBuffer } from "../../../../lib/material-media";
import { sanitizeMaterialFileName, sha256Hex, stageMaterialUpload } from "../../../../lib/material-uploads";
import { listZipEntries, readZipEntry, ZipFormatError, type ZipEntry } from "../../../../lib/zip-archive";

export const runtime = "nodejs";

const MULTIPART_OVERHEAD = 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 2000;
const MAX_PARSED_FILES = 20;
const MAX_EXTRACTED_BYTES = 100 * 1024 * 1024;
const STRUCTURED = new Set([".md", ".markdown", ".txt", ".csv", ".json"]);
const DOCUMENTS = new Set([".pdf", ".docx"]);
const RASTER_IMAGES = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const MAX_MEDIA_FILES = 24;
const SUPPORTED_LIST = ".md .markdown .txt .csv .json .pdf .docx";
const NEED_AI = "需配置解析 Agent（本机 AGY CLI、Codex CLI 或 Mastra）才能从 PDF/Word 抽取事实，或改用资料模板";

interface UploadItem {
  name: string;
  buffer: Buffer;
  kind: MaterialSource["kind"];
  origin?: string;
}

interface UploadBatch {
  items: UploadItem[];
  media: Array<{ name: string; buffer: Buffer }>;
  skipped: MaterialSkippedFile[];
}

/** 取小写扩展名。 */
function extensionOf(name: string): string {
  return name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
}

/** 判断是否为可解析的资料格式。 */
function isSupported(ext: string): boolean {
  return STRUCTURED.has(ext) || DOCUMENTS.has(ext);
}

/** 系统或编辑器自动生成的文件（macOS 资源分支、隐藏文件、缩略图缓存、Office 锁文件）直接忽略，不列入跳过清单。 */
function isSystemEntry(path: string): boolean {
  const segments = path.split("/").filter(Boolean);
  const base = (segments.at(-1) ?? "").toLowerCase();
  return (
    segments.some((segment) => (segment.startsWith(".") && segment !== "." && segment !== "..") || segment === "__MACOSX") ||
    base === "thumbs.db" ||
    base === "desktop.ini" ||
    base.startsWith("~$")
  );
}

/** 解压资料压缩包：保留目录结构作为来源说明，仅取可解析的文件，其余列入跳过清单。 */
function expandArchive(
  archiveName: string,
  buffer: Buffer,
  used: Set<string>,
  batch: UploadBatch,
  budget: { extracted: number },
): void {
  let entries: ZipEntry[];
  try {
    entries = listZipEntries(buffer, MAX_ARCHIVE_ENTRIES);
  } catch (error) {
    const reason = error instanceof ZipFormatError ? error.message : "无法读取";
    throw new AdminHttpError(400, `压缩包「${archiveName}」${reason}`);
  }
  const files = entries
    .filter((entry) => !entry.isDirectory && !isSystemEntry(entry.path))
    .sort((a, b) => a.path.localeCompare(b.path, "zh-CN", { numeric: true }));
  for (const entry of files) {
    const origin = `${archiveName}/${entry.path}`;
    const skip = (reason: string) => batch.skipped.push({ path: origin, reason });
    const ext = extensionOf(entry.path);
    if (ext === ".zip") {
      skip("不解压嵌套的压缩包，请把其中的文件直接放进文件夹");
      continue;
    }
    if (
      RASTER_IMAGES.has(ext) &&
      !entry.encrypted &&
      entry.uncompressedSize >= 5 * 1024 &&
      entry.uncompressedSize <= MATERIAL_FILE_BYTES &&
      batch.media.length < MAX_MEDIA_FILES &&
      budget.extracted + entry.uncompressedSize <= MAX_EXTRACTED_BYTES
    ) {
      try {
        const imgData = readZipEntry(buffer, entry, MATERIAL_FILE_BYTES);
        if (isUsableRasterBuffer(ext, imgData)) {
          budget.extracted += imgData.length;
          batch.media.push({ name: sanitizeMaterialFileName(entry.path, used), buffer: imgData });
          continue;
        }
      } catch {
        // 损坏或过小的图片继续按原规则记入跳过清单
      }
    }
    if (!isSupported(ext)) {
      skip(`暂不支持${ext ? ` ${ext} ` : "无扩展名的"}文件，仅解析 ${SUPPORTED_LIST}`);
      continue;
    }
    if (entry.encrypted) {
      skip("文件已加密，请去掉压缩密码后重新打包");
      continue;
    }
    if (entry.uncompressedSize > MATERIAL_FILE_BYTES) {
      skip("解压后超过 15 MiB 单文件上限，请拆分后上传");
      continue;
    }
    if (batch.items.length >= MAX_PARSED_FILES) {
      skip(`超过单次解析 ${MAX_PARSED_FILES} 个文件上限，请分批上传`);
      continue;
    }
    if (budget.extracted + entry.uncompressedSize > MAX_EXTRACTED_BYTES) {
      skip("超过单次解压 100 MiB 总量上限，请分批上传");
      continue;
    }
    let data: Buffer;
    try {
      data = readZipEntry(buffer, entry, MATERIAL_FILE_BYTES);
    } catch (error) {
      skip(error instanceof ZipFormatError ? error.message : "无法解压");
      continue;
    }
    budget.extracted += data.length;
    batch.items.push({ name: sanitizeMaterialFileName(entry.path, used), buffer: data, kind: "structured", origin });
  }
}

/** 读取并校验表单中的文件、压缩包与粘贴文本；单文件超限或格式不符时拒绝，压缩包内的问题文件跳过并列出。 */
async function readUploads(req: NextRequest): Promise<UploadBatch> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MATERIAL_BATCH_BYTES + MULTIPART_OVERHEAD) {
    throw new AdminHttpError(413, `上传内容超过 ${MATERIAL_BATCH_MIB} MiB 总量上限`);
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AdminHttpError(400, "请使用 multipart/form-data 上传资料");
  }
  const files = form.getAll("files").filter((item): item is File => typeof item !== "string");
  if (files.length > MATERIAL_FILES) throw new AdminHttpError(400, `单次最多上传 ${MATERIAL_FILES} 个文件`);
  const used = new Set<string>(["manual-input.md"]);
  const batch: UploadBatch = { items: [], media: [], skipped: [] };
  const budget = { extracted: 0 };
  const manual = form.get("manual_text");
  const text = typeof manual === "string" && manual.trim() ? manual : "";
  const sizeError = materialUploadSizeError(files, Buffer.byteLength(text, "utf8"));
  if (sizeError) throw new AdminHttpError(413, sizeError);
  for (const file of files) {
    const original = (file.name.split(/[\\/]/).pop() ?? "").trim() || "资料.zip";
    const ext = extensionOf(original);
    if (ext !== ".zip" && !isSupported(ext)) {
      throw new AdminHttpError(400, `不支持的文件类型「${ext || "无扩展名"}」，请上传 .zip 压缩包或 ${SUPPORTED_LIST}`);
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (ext === ".zip") {
      expandArchive(original, buffer, used, batch, budget);
    } else if (batch.items.length >= MAX_PARSED_FILES) {
      batch.skipped.push({ path: original, reason: `超过单次解析 ${MAX_PARSED_FILES} 个文件上限，请分批上传` });
    } else {
      batch.items.push({ name: sanitizeMaterialFileName(file.name, used), buffer, kind: "structured" });
    }
  }
  if (text) {
    const buffer = Buffer.from(text, "utf8");
    batch.items.push({ name: "manual-input.md", buffer, kind: "manual" });
  }
  if (!batch.items.length) {
    if (batch.skipped.length) {
      const sample = batch.skipped.slice(0, 3).map((file) => file.path).join("、");
      throw new AdminHttpError(400, `压缩包里没有可解析的资料文件（仅解析 ${SUPPORTED_LIST}），已跳过 ${batch.skipped.length} 个：${sample}${batch.skipped.length > 3 ? " 等" : ""}`);
    }
    throw new AdminHttpError(400, "请上传资料压缩包、资料文件或粘贴资料文本");
  }
  return batch;
}

/** 解析单个资料：模板直接解析，文档或未识别文本在配置解析 Agent 时交给 AI 抽取。 */
async function parseItem(
  item: UploadItem,
  aiConfigured: boolean,
  signal: AbortSignal,
): Promise<{ draft: MaterialsDraft | null; report: MaterialFileReport }> {
  const ext = extensionOf(item.name);
  const sha256 = sha256Hex(item.buffer);
  if (STRUCTURED.has(ext)) {
    const text = item.buffer.toString("utf8");
    const parsed = parseStructuredMaterial(item.name, text);
    const textual = ext === ".md" || ext === ".markdown" || ext === ".txt";
    if (parsed.recognized || !textual) {
      const draft = { ...parsed.draft, warnings: parsed.warnings };
      draft.sources = [{ name: item.name, kind: item.kind, sha256, chars: text.length }];
      return {
        draft: parsed.recognized ? draft : null,
        report: {
          name: item.name,
          kind: item.kind,
          status: parsed.recognized ? "parsed" : "failed",
          chars: text.length,
          message: parsed.recognized ? undefined : parsed.warnings.slice(0, 3).join("；") || "未识别为资料模板",
        },
      };
    }
  }
  let document: Awaited<ReturnType<typeof extractDocumentText>>;
  try {
    document = await extractDocumentText(item.name, item.buffer);
  } catch {
    return { draft: null, report: { name: item.name, kind: "ai-extracted", status: "failed", chars: 0, message: "无法读取文档正文，请确认文件未加密且未损坏" } };
  }
  const chars = document.text.length;
  const base = { name: item.name, chars, ...(document.pages ? { pages: document.pages } : {}) };
  if (!document.text.replace(/\[\[(?:p|L)\d+\]\]/g, "").trim()) {
    return { draft: null, report: { ...base, kind: "ai-extracted", status: "empty", message: "未读取到文本，扫描件需先进行文字识别" } };
  }
  if (!aiConfigured) {
    return { draft: null, report: { ...base, kind: item.kind === "manual" ? "manual" : "ai-extracted", status: "empty", message: NEED_AI } };
  }
  try {
    const draft = await extractMaterialsWithAi(item.name, document.text, signal);
    draft.warnings = [...document.warnings, ...draft.warnings];
    draft.sources = [{ name: item.name, kind: "ai-extracted", sha256, chars, ...(document.pages ? { pages: document.pages } : {}) }];
    return { draft, report: { ...base, kind: "ai-extracted", status: "parsed" } };
  } catch {
    if (signal.aborted) throw new AdminHttpError(409, "请求已中断");
    return { draft: null, report: { ...base, kind: "ai-extracted", status: "failed", message: "AI 抽取失败，请稍后重试或改用资料模板" } };
  }
}

/** 管理员上传公司资料并获得可核对的资料草稿。 */
export async function POST(req: NextRequest) {
  try {
    const session = requireAdminSession(req);
    const { items, media, skipped } = await readUploads(req);
    const ai = getAgentStatus();
    const drafts: MaterialsDraft[] = [];
    const files: MaterialFileReport[] = [];
    for (const item of items) {
      const { draft, report } = await parseItem(item, ai.configured, req.signal);
      files.push(item.origin ? { ...report, origin: item.origin } : report);
      if (draft) drafts.push(draft);
    }
    // 解析期间账号可能被降权，暂存前重新核验。
    requireAdminSession(req);
    const staged = stageMaterialUpload(
      session.username,
      items.map(({ name, buffer }) => ({ name, buffer })),
      media,
    );
    const draft = drafts.length ? mergeMaterialDrafts(drafts) : createEmptyMaterialsDraft();
    const result: MaterialsParseResult = {
      upload_id: staged.upload_id,
      expires_at: staged.expires_at,
      draft,
      files,
      skipped,
      ai: { configured: ai.configured, engine: ai.engine },
    };
    return okJson(result);
  } catch (error) {
    // 解析或暂存时的意外错误可能包含服务器路径，只返回固定提示。
    return handleAdminApiError(
      error instanceof AdminHttpError ? error : new AdminHttpError(500, "资料解析失败，请稍后重试")
    );
  }
}
