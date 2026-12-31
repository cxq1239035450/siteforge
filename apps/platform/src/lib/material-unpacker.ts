/**
 * @file Layer 1 确定性资料拆包引擎（ExcelJS + PDF 混合页识别 + 无损媒体候选清单）
 * @description 负责将上传的 Excel (.xlsx)、CSV 与 PDF 等原始文件确定性地拆解为：
 * 1. 展开合并单元格后的结构化表格行与精确行数统计（tabularRowCounts）；
 * 2. 携带 1-based 单元格锚点、SHA-256 与确定性行绑定元数据的无损原图候选；
 * 3. PDF 扫描页/混合页检测与整页渲染 PNG；
 * 4. 供 Layer 2 多模态 Agent 与 Layer 3 校验门禁消费的 `_unpack-manifest.json` 稳定清单。
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import * as nodeModule from "node:module";
import { join, posix, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type ExcelJS from "exceljs";
import {
  inspectPngDimensions,
  loadSharpInProcess,
  normalizeRasterImageBuffer,
} from "./material-media";

const execFileAsync = promisify(execFile);

export const UNPACK_MANIFEST_FILENAME = "_unpack-manifest.json";

const DEFAULT_MAX_XLSX_SHEETS = 16;
const DEFAULT_MAX_XLSX_ROWS = 600;
const DEFAULT_MAX_XLSX_COLS = 40;
const DEFAULT_MIN_XLSX_IMAGE_WIDTH = 48;
const DEFAULT_MIN_XLSX_IMAGE_HEIGHT = 48;
const DEFAULT_MIN_XLSX_IMAGE_BYTES = 512;
const MAX_XLSX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_XLSX_IMAGES_PER_BOOK = 200;

const SKU_HEADER_RE =
  /^(?:sku|model|model\s*no\.?|part\s*no\.?|item\s*no\.?|style(?:\s*no\.?)?|code|product\s*code|型号|款号|货号|料号|编码|产品型号|产品编号)$/i;
const SKU_HEADER_LOOSE_RE = /型号|款号|货号|料号|sku|model|part.?no|item.?no|style.?no/i;
const NAME_HEADER_RE = /产品名称|品名|商品名称|中文名称|英文名称|名称|product\s*name|item\s*name|title|name/i;
const SKU_TOKEN_RE = /^[A-Z]{1,6}(?:[-_/][A-Z0-9]{1,8}){1,4}$|^[A-Z]{1,5}\d{2,6}[A-Z0-9-]{0,8}$/i;

export interface SpreadsheetCellAnchor {
  sheetName: string;
  /** 1-based 起始行号 */
  startRow: number;
  /** 1-based 起始列号 */
  startCol: number;
  /** 1-based 结束行号 */
  endRow: number;
  /** 1-based 结束列号 */
  endCol: number;
  /** Excel A1 区域表示，如 "E2" 或 "E2:F3" */
  a1Range: string;
}

export interface UnpackedXlsxRow {
  /** 1-based 原始工作表行号 */
  rowNumber: number;
  cells: string[];
  inferredSku?: string;
  inferredName?: string;
}

export interface UnpackedXlsxImage {
  /** 工作簿内部媒体索引标识 */
  imageId: string;
  sheetName: string;
  cellAnchor: SpreadsheetCellAnchor;
  /** 图像锚点覆盖的 1-based 行号集合 */
  anchoredRowNumbers: number[];
  /** 锚定行的结构化上下文（用于确定性行图绑定） */
  rowContext: {
    rowNumber: number;
    cells: string[];
    inferredSku?: string;
    inferredName?: string;
  } | null;
  sha256: string;
  ext: ".jpg" | ".png" | ".webp";
  mime: "image/jpeg" | "image/png" | "image/webp";
  width: number;
  height: number;
  bytes: number;
  buffer: Buffer;
  convertedFromCmyk?: boolean;
}

export interface UnpackedTabularRowSnapshot {
  rowNumber: number;
  cells: string[];
  inferredSku?: string;
  anchoredCandidateIds: string[];
}

export interface UnpackedTabularSheetSummary {
  sourceFile: string;
  sheetName: string;
  csvRelPath?: string;
  /** 含表头在内的非空总行数 */
  totalNonEmptyRows: number;
  /** 扣除表头后的数据行数 */
  dataRowCount: number;
  /** 原始表最大 1-based 行号 */
  maxRowNumber: number;
  headers: string[];
  /** 从数据行中确定性提取的候选 SKU/型号列表（去重保序） */
  candidateSkus: string[];
  mergedCellCount: number;
  embeddedImageCount: number;
  rows: UnpackedTabularRowSnapshot[];
}

export interface UnpackedXlsxSheet {
  name: string;
  rows: string[][];
  indexedRows: UnpackedXlsxRow[];
  mergedRanges: string[];
  mergedCellCount: number;
  images: UnpackedXlsxImage[];
  summary: UnpackedTabularSheetSummary;
}

export interface UnpackedXlsxWorkbook {
  sourceFile: string;
  sheets: UnpackedXlsxSheet[];
  images: UnpackedXlsxImage[];
  tabularRowCounts: UnpackedTabularSheetSummary[];
  totalNonEmptyRows: number;
  totalDataRows: number;
  totalMergedCellsExpanded: number;
}

export interface UnpackXlsxOptions {
  sourceFile?: string;
  maxSheets?: number;
  maxRowsPerSheet?: number;
  maxCols?: number;
  minImageWidth?: number;
  minImageHeight?: number;
  minImageBytes?: number;
}

export interface UnpackedMediaBindingHint {
  kind: "excel-row-anchor" | "pdf-layout-proximity" | "standalone-filename";
  sku?: string;
  label?: string;
  sheetName?: string;
  rowNumber?: number;
  rowCells?: string[];
  confidence: number;
}

export interface UnpackedMediaCandidate {
  /** 稳定递增编号，如 img_01、img_02 */
  candidateId: string;
  sha256: string;
  /** 相对于工作区根目录（intakeRoot）的安全 POSIX 路径 */
  relPath: string;
  sourceFile: string;
  sourcePage?: number;
  cellAnchor?: SpreadsheetCellAnchor;
  bindingHint?: UnpackedMediaBindingHint;
  width: number;
  height: number;
  bytes: number;
  mime: "image/jpeg" | "image/png" | "image/webp";
  hasAlphaMask?: boolean;
  convertedFromCmyk?: boolean;
}

export interface UnpackedPageRender {
  renderId: string;
  sourceFile: string;
  sourcePage: number;
  relPath: string;
  sha256: string;
  width: number;
  height: number;
  bytes: number;
  mime: "image/png";
  reason: "scanned" | "hybrid" | "catalog-grid";
  textChars: number;
  bodyTextChars: number;
  embeddedImageCount: number;
}

export interface PdfPageHybridAnalysis {
  page: number;
  needsVisionOcr: boolean;
  reason: "text-rich" | "scanned" | "hybrid";
  textChars: number;
  bodyTextChars: number;
  meaningfulLines: number;
  embeddedImageCount: number;
  maxImagePixels: number;
}

export interface UnpackedWorkspaceManifest {
  version: 1;
  generatedAt: string;
  title: string;
  candidates: UnpackedMediaCandidate[];
  pageRenders: UnpackedPageRender[];
  tabularRowCounts: UnpackedTabularSheetSummary[];
  hybridPagesDetected: Array<{
    sourceFile: string;
    page: number;
    reason: "scanned" | "hybrid";
    textChars: number;
    bodyTextChars: number;
    embeddedImageCount: number;
  }>;
  stats: {
    totalCandidates: number;
    totalPageRenders: number;
    totalTabularSheets: number;
    totalTabularDataRows: number;
    cmykConvertedCount: number;
    smaskCompositedCount: number;
  };
}

export interface ManifestCandidateSeed {
  relPath: string;
  sha256: string;
  sourceFile: string;
  sourcePage?: number;
  cellAnchor?: SpreadsheetCellAnchor;
  bindingHint?: UnpackedMediaBindingHint;
  width: number;
  height: number;
  bytes: number;
  mime: "image/jpeg" | "image/png" | "image/webp";
  hasAlphaMask?: boolean;
  convertedFromCmyk?: boolean;
}

export interface ManifestRecordLike {
  relPath: string;
  mediaDetails?: ManifestCandidateSeed[];
  pageRenders?: Array<Omit<UnpackedPageRender, "renderId">>;
  tabularSheets?: UnpackedTabularSheetSummary[];
  hybridPages?: Array<{
    page: number;
    reason: "scanned" | "hybrid";
    textChars: number;
    bodyTextChars: number;
    embeddedImageCount: number;
  }>;
}

type ExcelJsNamespace = typeof ExcelJS;
type RuntimeCreateRequire = (filename: string | URL) => NodeRequire;
let cachedExcelJs: ExcelJsNamespace | null = null;

/** 动态获取 Node 原生 createRequire，规避 Next.js webpack 静态解析运行时外部依赖告警。 */
function getRuntimeCreateRequire(): RuntimeCreateRequire | null {
  const proc = process as unknown as {
    getBuiltinModule?: (id: string) => Record<string, unknown> | undefined;
  };
  const builtin =
    typeof proc.getBuiltinModule === "function" ? proc.getBuiltinModule("node:module") : undefined;
  const builtinFn = builtin?.["createRequire"];
  if (typeof builtinFn === "function") {
    return builtinFn as RuntimeCreateRequire;
  }
  const modRecord = nodeModule as unknown as Record<string, unknown>;
  const fn = modRecord["createRequire"];
  return typeof fn === "function" ? (fn as RuntimeCreateRequire) : null;
}

/** 延迟加载已安装的 exceljs 模块，避免 Next.js webpack 静态打包期拉入可选流式依赖。 */
function loadExcelJs(): ExcelJsNamespace {
  if (cachedExcelJs) return cachedExcelJs;
  const makeRequire = getRuntimeCreateRequire();
  if (!makeRequire) {
    throw new Error("当前运行时不支持动态加载 exceljs 依赖");
  }
  const pkgName = "exceljs";
  const anchors: string[] = [
    import.meta.url,
    join(process.cwd(), "apps", "platform", "package.json"),
    join(process.cwd(), "package.json"),
  ];
  for (const anchor of anchors) {
    try {
      const runtimeReq = makeRequire(anchor);
      const mod = runtimeReq(pkgName) as ExcelJsNamespace & { default?: ExcelJsNamespace };
      const resolved = mod?.Workbook ? mod : mod?.default;
      if (resolved?.Workbook) {
        cachedExcelJs = resolved;
        return cachedExcelJs;
      }
    } catch {
      // 尝试下一个依赖解析路径
    }
  }
  throw new Error("未能加载 exceljs 依赖，请确认已在 apps/platform 安装 exceljs");
}

/** 将 1-based 列号转换为 Excel 列字母（1 -> A, 27 -> AA）。 */
export function excelColNumberToLetters(col: number): string {
  let n = Math.max(1, Math.floor(col));
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/** 将 Excel 列字母（如 "A"、"AA"）转换为 1-based 列号，非法输入返回 0。 */
export function excelColLettersToNumber(letters: string): number {
  const upper = letters.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(upper)) return 0;
  let col = 0;
  for (let i = 0; i < upper.length; i += 1) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return col;
}

/** 解析 Excel A1 单元格或区域字符串（如 "A2:C5"）为 1-based 边界坐标。 */
export function parseA1Range(
  rangeRef: string,
): { top: number; left: number; bottom: number; right: number } | null {
  const parts = rangeRef.trim().replace(/\$/g, "").split(":");
  const parsePoint = (pt: string): { row: number; col: number } | null => {
    const m = pt.match(/^([A-Za-z]+)(\d+)$/);
    if (!m) return null;
    const col = excelColLettersToNumber(m[1]);
    const row = Number.parseInt(m[2], 10);
    if (col <= 0 || !Number.isFinite(row) || row <= 0) return null;
    return { row, col };
  };
  const start = parsePoint(parts[0] ?? "");
  if (!start) return null;
  const end = parts[1] ? parsePoint(parts[1]) : start;
  if (!end) return null;
  return {
    top: Math.min(start.row, end.row),
    left: Math.min(start.col, end.col),
    bottom: Math.max(start.row, end.row),
    right: Math.max(start.col, end.col),
  };
}

/** 将 1-based 锚点坐标格式化为 Excel A1 区域标签。 */
function formatA1Range(startRow: number, startCol: number, endRow: number, endCol: number): string {
  const tl = `${excelColNumberToLetters(startCol)}${startRow}`;
  const br = `${excelColNumberToLetters(endCol)}${endRow}`;
  return tl === br ? tl : `${tl}:${br}`;
}

/** 将 exceljs 的多样单元格值（基础类型、富文本、超链接、公式结果、日期）统一规范为字符串。 */
function formatExcelCellValue(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return "";
    const iso = value.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  if (typeof value === "object") {
    if ("error" in value) return "";
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("").trim();
    }
    if ("text" in value && "hyperlink" in value) {
      const linkText =
        typeof value.text === "string"
          ? value.text
          : formatExcelCellValue(value.text as ExcelJS.CellValue);
      return (linkText || value.hyperlink || "").trim();
    }
    if ("result" in value) {
      return formatExcelCellValue(value.result as ExcelJS.CellValue);
    }
  }
  return "";
}

/** 判断单元格文本是否像有效产品 SKU / 型号编码（过滤纯汉字描述与纯表头词）。 */
function looksLikeSkuValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 48) return false;
  if (/[\u4e00-\u9fff]/.test(trimmed)) return false;
  if (SKU_HEADER_RE.test(trimmed)) return false;
  if (SKU_TOKEN_RE.test(trimmed)) return true;
  return /[A-Za-z]/.test(trimmed) && /\d/.test(trimmed) && !/\s{2,}/.test(trimmed);
}

/** 在工作表表头中定位 SKU 列与产品名称列索引（未命中返回 -1）。 */
function detectTabularKeyColumns(headers: string[]): { skuCol: number; nameCol: number } {
  let skuCol = headers.findIndex((h) => SKU_HEADER_RE.test(h.trim()));
  if (skuCol < 0) {
    skuCol = headers.findIndex((h) => SKU_HEADER_LOOSE_RE.test(h.trim()));
  }
  const nameCol = headers.findIndex((h, idx) => idx !== skuCol && NAME_HEADER_RE.test(h.trim()));
  return { skuCol, nameCol };
}

/** 从单行单元格数组和列索引提示中提取候选 SKU 与产品名称。 */
function inferRowSkuAndName(
  cells: string[],
  skuCol: number,
  nameCol: number,
): { inferredSku?: string; inferredName?: string } {
  let inferredSku: string | undefined;
  if (skuCol >= 0) {
    const val = (cells[skuCol] ?? "").trim();
    if (val && val.length <= 64 && !SKU_HEADER_RE.test(val)) {
      inferredSku = val;
    }
  }
  if (!inferredSku) {
    for (const cell of cells.slice(0, 6)) {
      if (looksLikeSkuValue(cell)) {
        inferredSku = cell.trim();
        break;
      }
    }
  }
  let inferredName: string | undefined;
  if (nameCol >= 0) {
    const nameVal = (cells[nameCol] ?? "").trim();
    if (nameVal && nameVal !== inferredSku) inferredName = nameVal;
  }
  return {
    ...(inferredSku ? { inferredSku } : {}),
    ...(inferredName ? { inferredName } : {}),
  };
}

/** 按 RFC 4180 解析 CSV/TSV 文本为二维字符串数组（支持引号内逗号与换行）。 */
export function parseCsvRows(csvText: string, delimiter?: "," | "\t"): string[][] {
  const text = csvText.replace(/^\uFEFF/, "");
  if (!text.trim()) return [];
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const sepChar =
    delimiter ?? (firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",");

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sepChar) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

/** 基于结构化二维行构建确定性表格行数与候选 SKU 摘要（供 Excel 与 CSV 统一上报给 Layer 3 门禁）。 */
export function buildTabularSummaryFromRows(params: {
  sourceFile: string;
  sheetName: string;
  indexedRows: Array<{ rowNumber: number; cells: string[] }>;
  csvRelPath?: string;
  mergedCellCount?: number;
  embeddedImageCount?: number;
}): UnpackedTabularSheetSummary {
  const {
    sourceFile,
    sheetName,
    indexedRows,
    csvRelPath,
    mergedCellCount = 0,
    embeddedImageCount = 0,
  } = params;
  const nonEmpty = indexedRows.filter((r) => r.cells.some((c) => c.trim() !== ""));
  if (!nonEmpty.length) {
    return {
      sourceFile,
      sheetName,
      ...(csvRelPath ? { csvRelPath } : {}),
      totalNonEmptyRows: 0,
      dataRowCount: 0,
      maxRowNumber: 0,
      headers: [],
      candidateSkus: [],
      mergedCellCount,
      embeddedImageCount,
      rows: [],
    };
  }

  const headerRow = nonEmpty[0];
  const headers = headerRow.cells.map((c) => c.trim());
  const { skuCol, nameCol } = detectTabularKeyColumns(headers);
  const dataRows = nonEmpty.slice(1);
  const seenSkus = new Set<string>();
  const candidateSkus: string[] = [];
  const snapshots: UnpackedTabularRowSnapshot[] = [];

  for (const row of dataRows) {
    const inferred = inferRowSkuAndName(row.cells, skuCol, nameCol);
    if (inferred.inferredSku) {
      const key = inferred.inferredSku.toLowerCase();
      if (!seenSkus.has(key)) {
        seenSkus.add(key);
        candidateSkus.push(inferred.inferredSku);
      }
    }
    snapshots.push({
      rowNumber: row.rowNumber,
      cells: row.cells,
      ...(inferred.inferredSku ? { inferredSku: inferred.inferredSku } : {}),
      anchoredCandidateIds: [],
    });
  }

  return {
    sourceFile,
    sheetName,
    ...(csvRelPath ? { csvRelPath } : {}),
    totalNonEmptyRows: nonEmpty.length,
    dataRowCount: dataRows.length,
    maxRowNumber: nonEmpty.at(-1)?.rowNumber ?? 0,
    headers,
    candidateSkus,
    mergedCellCount,
    embeddedImageCount,
    rows: snapshots,
  };
}

interface RawAnchorPoint {
  nativeRow?: number;
  nativeCol?: number;
  nativeRowOff?: number;
  nativeColOff?: number;
  row?: number;
  col?: number;
}

/** 将 exceljs 的 0-based 图像锚点（支持 twoCellAnchor 与 oneCellAnchor）精确换算为 1-based Excel 单元格区域。 */
function resolveExcelImageAnchor(
  sheetName: string,
  range: { tl?: RawAnchorPoint; br?: RawAnchorPoint } | undefined,
): SpreadsheetCellAnchor {
  const tl = range?.tl;
  const br = range?.br;

  const rawStartRow = tl?.nativeRow ?? tl?.row ?? 0;
  const rawStartCol = tl?.nativeCol ?? tl?.col ?? 0;
  const startRow = Math.max(1, Math.floor(rawStartRow) + 1);
  const startCol = Math.max(1, Math.floor(rawStartCol) + 1);

  let endRow = startRow;
  let endCol = startCol;
  if (br) {
    if (typeof br.nativeRow === "number") {
      const rowOff = br.nativeRowOff ?? 0;
      endRow = Math.max(startRow, rowOff > 0 ? Math.floor(br.nativeRow) + 1 : Math.floor(br.nativeRow));
    } else if (typeof br.row === "number") {
      endRow = Math.max(
        startRow,
        Number.isInteger(br.row) ? br.row : Math.floor(br.row) + 1,
      );
    }

    if (typeof br.nativeCol === "number") {
      const colOff = br.nativeColOff ?? 0;
      endCol = Math.max(startCol, colOff > 0 ? Math.floor(br.nativeCol) + 1 : Math.floor(br.nativeCol));
    } else if (typeof br.col === "number") {
      endCol = Math.max(
        startCol,
        Number.isInteger(br.col) ? br.col : Math.floor(br.col) + 1,
      );
    }
  }

  return {
    sheetName,
    startRow,
    startCol,
    endRow,
    endCol,
    a1Range: formatA1Range(startRow, startCol, endRow, endCol),
  };
}

interface ExcelMediaEntryLike {
  type?: string;
  extension?: string;
  buffer?: Buffer | Uint8Array;
  index?: number | string;
}

/** 从 exceljs 工作簿模型安全解析指定 imageId 对应的媒体缓冲与扩展名。 */
function lookupWorkbookMedia(
  workbook: ExcelJS.Workbook,
  imageId: string | number,
): { buffer: Buffer; extension: string } | null {
  const numericId = typeof imageId === "number" ? imageId : Number.parseInt(String(imageId), 10);
  if (Number.isFinite(numericId)) {
    try {
      const direct = workbook.getImage(numericId);
      if (direct?.buffer) {
        const raw = direct.buffer as unknown as Uint8Array | Buffer;
        const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        return { buffer: buf, extension: direct.extension || "png" };
      }
    } catch {
      // 回退至 workbook.model.media
    }
  }

  const model = workbook.model as unknown as { media?: ExcelMediaEntryLike[] } | undefined;
  const mediaList = Array.isArray(model?.media) ? model.media : [];
  const hit =
    mediaList.find((m) => String(m.index) === String(imageId)) ??
    (Number.isFinite(numericId) ? mediaList[numericId] : undefined);
  if (!hit?.buffer) return null;
  const buf = Buffer.isBuffer(hit.buffer) ? hit.buffer : Buffer.from(hit.buffer);
  return { buffer: buf, extension: hit.extension || "png" };
}

/** 扩展名映射到标准图片 MIME 类型。 */
export function imageExtToMime(ext: ".jpg" | ".png" | ".webp"): "image/jpeg" | "image/png" | "image/webp" {
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

/**
 * 使用 exceljs 确定性拆包 .xlsx 工作簿：
 * - 自动展开所有合并单元格（master 值回填至合并区域每一格，避免 B2B 分类与多行规格丢失）；
 * - 提取全部嵌入与浮动图片（含 1-based 单元格锚点、SHA-256、尺寸、CMYK->sRGB 自动转换与同行 SKU 上下文）；
 * - 输出精确工作表行数统计（tabularRowCounts），供 Layer 3 门禁与抽取结果对账。
 */
export async function unpackXlsxWorkbook(
  buffer: Buffer,
  options?: UnpackXlsxOptions,
): Promise<UnpackedXlsxWorkbook> {
  const ExcelJs = loadExcelJs();
  const workbook = new ExcelJs.Workbook();
  const arrayBuf = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
  await workbook.xlsx.load(arrayBuf);

  const sourceFile = options?.sourceFile ?? "workbook.xlsx";
  const maxSheets = options?.maxSheets ?? DEFAULT_MAX_XLSX_SHEETS;
  const maxRowsPerSheet = options?.maxRowsPerSheet ?? DEFAULT_MAX_XLSX_ROWS;
  const maxCols = options?.maxCols ?? DEFAULT_MAX_XLSX_COLS;
  const minImageWidth = options?.minImageWidth ?? DEFAULT_MIN_XLSX_IMAGE_WIDTH;
  const minImageHeight = options?.minImageHeight ?? DEFAULT_MIN_XLSX_IMAGE_HEIGHT;
  const minImageBytes = options?.minImageBytes ?? DEFAULT_MIN_XLSX_IMAGE_BYTES;

  const sheets: UnpackedXlsxSheet[] = [];
  const allImages: UnpackedXlsxImage[] = [];
  const tabularRowCounts: UnpackedTabularSheetSummary[] = [];
  let totalNonEmptyRows = 0;
  let totalDataRows = 0;
  let totalMergedCellsExpanded = 0;

  for (const worksheet of workbook.worksheets.slice(0, maxSheets)) {
    const wsModel = worksheet.model as unknown as { merges?: string[] } | undefined;
    const mergedRanges = Array.isArray(wsModel?.merges) ? [...wsModel.merges] : [];
    const parsedMerges = mergedRanges
      .map((ref) => parseA1Range(ref))
      .filter((r): r is NonNullable<typeof r> => r !== null);

    let maxRow = Math.min(maxRowsPerSheet, Math.max(worksheet.rowCount, worksheet.actualRowCount));
    let maxCol = Math.min(maxCols, Math.max(worksheet.columnCount, worksheet.actualColumnCount));
    for (const m of parsedMerges) {
      maxRow = Math.min(maxRowsPerSheet, Math.max(maxRow, m.bottom));
      maxCol = Math.min(maxCols, Math.max(maxCol, m.right));
    }

    // 预构建合并单元格覆盖表：确保合并区域内每个从单元格都继承主单元格文本
    const mergeMasterGrid = new Map<string, string>();
    let sheetMergedCellCount = 0;
    for (const m of parsedMerges) {
      const masterCell = worksheet.getCell(m.top, m.left);
      const masterVal = formatExcelCellValue(masterCell.value);
      for (let r = m.top; r <= Math.min(m.bottom, maxRowsPerSheet); r += 1) {
        for (let c = m.left; c <= Math.min(m.right, maxCols); c += 1) {
          if (r === m.top && c === m.left) continue;
          sheetMergedCellCount += 1;
          if (masterVal) {
            mergeMasterGrid.set(`${r}:${c}`, masterVal);
          }
        }
      }
    }
    totalMergedCellsExpanded += sheetMergedCellCount;

    const rawIndexedRows: Array<{ rowNumber: number; cells: string[] }> = [];
    for (let r = 1; r <= maxRow; r += 1) {
      const row = worksheet.getRow(r);
      const cells: string[] = [];
      let lastNonEmptyCol = -1;

      for (let c = 1; c <= maxCol; c += 1) {
        const cell = row.getCell(c);
        let value: string;
        if (cell.isMerged && cell.master) {
          value = formatExcelCellValue(cell.master.value);
        } else {
          value = formatExcelCellValue(cell.value);
        }
        if (!value) {
          value = mergeMasterGrid.get(`${r}:${c}`) ?? "";
        }
        cells.push(value);
        if (value !== "") lastNonEmptyCol = c - 1;
      }

      if (lastNonEmptyCol >= 0) {
        rawIndexedRows.push({
          rowNumber: r,
          cells: cells.slice(0, lastNonEmptyCol + 1),
        });
      }
    }

    const headers = rawIndexedRows[0]?.cells.map((c) => c.trim()) ?? [];
    const { skuCol, nameCol } = detectTabularKeyColumns(headers);
    const headerRowNumber = rawIndexedRows[0]?.rowNumber ?? 0;

    const indexedRows: UnpackedXlsxRow[] = rawIndexedRows.map((entry) => {
      const isHeader = entry.rowNumber === headerRowNumber;
      const inferred = isHeader ? {} : inferRowSkuAndName(entry.cells, skuCol, nameCol);
      return {
        rowNumber: entry.rowNumber,
        cells: entry.cells,
        ...inferred,
      };
    });
    const rowByNumber = new Map(indexedRows.map((r) => [r.rowNumber, r]));

    // 提取工作表全部内嵌与浮动图片，记录 1-based 单元格锚点与同行上下文
    const sheetImages: UnpackedXlsxImage[] = [];
    const wsImages = worksheet.getImages();
    for (const imgEntry of wsImages) {
      if (allImages.length >= MAX_XLSX_IMAGES_PER_BOOK) break;
      const media = lookupWorkbookMedia(workbook, imgEntry.imageId);
      if (!media || media.buffer.length < minImageBytes || media.buffer.length > MAX_XLSX_IMAGE_BYTES) {
        continue;
      }
      const rawExt = media.extension.startsWith(".") ? media.extension : `.${media.extension}`;
      const normalized = await normalizeRasterImageBuffer(media.buffer, rawExt);
      if (
        !normalized ||
        normalized.width < minImageWidth ||
        normalized.height < minImageHeight ||
        normalized.buffer.length < minImageBytes
      ) {
        continue;
      }

      const cellAnchor = resolveExcelImageAnchor(
        worksheet.name,
        imgEntry.range as unknown as { tl?: RawAnchorPoint; br?: RawAnchorPoint },
      );
      const anchoredRowNumbers: number[] = [];
      for (let rowNo = cellAnchor.startRow; rowNo <= Math.min(cellAnchor.endRow, cellAnchor.startRow + 24); rowNo += 1) {
        anchoredRowNumbers.push(rowNo);
      }

      // 优先绑定锚点内第一条非表头数据行，否则回退为锚点内首个非空行
      const matchedDataRow =
        anchoredRowNumbers
          .map((n) => rowByNumber.get(n))
          .find((r): r is UnpackedXlsxRow => Boolean(r && r.rowNumber !== headerRowNumber)) ??
        anchoredRowNumbers
          .map((n) => rowByNumber.get(n))
          .find((r): r is UnpackedXlsxRow => Boolean(r)) ??
        null;

      const unpackedImg: UnpackedXlsxImage = {
        imageId: String(imgEntry.imageId),
        sheetName: worksheet.name,
        cellAnchor,
        anchoredRowNumbers,
        rowContext: matchedDataRow
          ? {
              rowNumber: matchedDataRow.rowNumber,
              cells: matchedDataRow.cells,
              ...(matchedDataRow.inferredSku ? { inferredSku: matchedDataRow.inferredSku } : {}),
              ...(matchedDataRow.inferredName ? { inferredName: matchedDataRow.inferredName } : {}),
            }
          : null,
        sha256: createHash("sha256").update(normalized.buffer).digest("hex"),
        ext: normalized.ext,
        mime: imageExtToMime(normalized.ext),
        width: normalized.width,
        height: normalized.height,
        bytes: normalized.buffer.length,
        buffer: normalized.buffer,
        ...(normalized.convertedFromCmyk ? { convertedFromCmyk: true } : {}),
      };
      sheetImages.push(unpackedImg);
      allImages.push(unpackedImg);
    }

    if (!indexedRows.length && !sheetImages.length) continue;

    const summary = buildTabularSummaryFromRows({
      sourceFile,
      sheetName: worksheet.name,
      indexedRows: rawIndexedRows,
      mergedCellCount: sheetMergedCellCount,
      embeddedImageCount: sheetImages.length,
    });

    totalNonEmptyRows += summary.totalNonEmptyRows;
    totalDataRows += summary.dataRowCount;
    tabularRowCounts.push(summary);
    sheets.push({
      name: worksheet.name,
      rows: indexedRows.map((r) => r.cells),
      indexedRows,
      mergedRanges,
      mergedCellCount: sheetMergedCellCount,
      images: sheetImages,
      summary,
    });
  }

  return {
    sourceFile,
    sheets,
    images: allImages,
    tabularRowCounts,
    totalNonEmptyRows,
    totalDataRows,
    totalMergedCellsExpanded,
  };
}

/** 归一化 PDF 页眉/页脚文本行中的页码数字，便于跨页识别重复样板文本。 */
function normalizeBoilerplateLine(line: string): string {
  return line.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * 识别多页 PDF 中高频重复出现的页眉、页脚样板行（如公司抬头、页码栏、网址声明），
 * 避免这些样板字数误导混合页检测而跳过图像内嵌规格表的视觉识别。
 */
export function detectRepeatedPdfBoilerplateLines(pageTexts: string[]): Set<string> {
  if (pageTexts.length < 3) return new Set();
  const counts = new Map<string, number>();

  for (const raw of pageTexts) {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) continue;
    const edgeLines = [...lines.slice(0, 2), ...lines.slice(-2)];
    const uniqueOnPage = new Set<string>();
    for (const line of edgeLines) {
      if (line.length > 96) continue;
      const key = normalizeBoilerplateLine(line);
      if (key.length >= 3) uniqueOnPage.add(key);
    }
    for (const key of uniqueOnPage) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  const threshold = Math.max(2, Math.ceil(pageTexts.length * 0.5));
  const repeated = new Set<string>();
  for (const [key, count] of counts.entries()) {
    if (count >= threshold) repeated.add(key);
  }
  return repeated;
}

const STANDALONE_BOILERPLATE_LINE_RE =
  /^(?:page\s*\d+(?:\s*(?:of|\/)\s*\d+)?|第\s*\d+\s*页(?:\s*共\s*\d+\s*页)?|[-—–•|]*\s*\d+(?:\s*\/\s*\d+)?\s*[-—–•|]*|(?:https?:\/\/|www\.)\S+|©.*|copyright\b.*|confidential|all rights reserved\.?)$/i;

/** 剔除跨页重复页眉/页脚与孤立页码行，估算页面真实正文内容。 */
function stripPdfBoilerplateLines(rawText: string, repeatedBoilerplateLines?: Set<string>): string {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const kept: string[] = [];
  for (const line of lines) {
    if (STANDALONE_BOILERPLATE_LINE_RE.test(line)) continue;
    if (repeatedBoilerplateLines?.has(normalizeBoilerplateLine(line))) continue;
    kept.push(line);
  }
  return kept.join("\n");
}

/**
 * 判断 PDF 单页是否为纯扫描页或“页眉页脚 + 图片内嵌规格表”的混合页：
 * 修复原先仅靠 `rawText.length >= 30` 一刀切导致混合画册页漏掉 VLM OCR 的盲区。
 */
export function detectPdfHybridOrScannedPage(params: {
  pageNumber: number;
  rawText: string;
  repeatedBoilerplateLines?: Set<string>;
  pageImages: Array<{ width: number; height: number; bytes?: number }>;
}): PdfPageHybridAnalysis {
  const { pageNumber, rawText, repeatedBoilerplateLines, pageImages } = params;
  const trimmed = rawText.trim();
  const textChars = trimmed.length;
  const bodyText = stripPdfBoilerplateLines(trimmed, repeatedBoilerplateLines);
  const bodyTextChars = bodyText.replace(/\s+/g, "").length;
  const meaningfulLines = bodyText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length >= 4).length;

  const embeddedImageCount = pageImages.length;
  const maxImagePixels = pageImages.reduce(
    (max, img) => Math.max(max, img.width * img.height),
    0,
  );
  const hasLargeRaster = pageImages.some(
    (img) => (img.width >= 480 && img.height >= 320) || img.width * img.height >= 220_000,
  );
  const hasFullPageGraphic = pageImages.some(
    (img) => (img.width >= 800 && img.height >= 560) || img.width * img.height >= 480_000,
  );

  // 1. 纯扫描页或去除重复页眉页脚后几乎无正文
  if (textChars < 30 || (embeddedImageCount > 0 && bodyTextChars < 24)) {
    return {
      page: pageNumber,
      needsVisionOcr: true,
      reason: "scanned",
      textChars,
      bodyTextChars,
      meaningfulLines,
      embeddedImageCount,
      maxImagePixels,
    };
  }

  // 2. 混合页：存在较大光栅图像且正文文字稀疏（典型：页眉/页脚/简短标题 + 图片化参数表或画册图卡）
  if (
    (hasLargeRaster && bodyTextChars < 180) ||
    (hasFullPageGraphic && bodyTextChars < 320) ||
    (hasLargeRaster && bodyTextChars < 260 && meaningfulLines <= 4)
  ) {
    return {
      page: pageNumber,
      needsVisionOcr: true,
      reason: "hybrid",
      textChars,
      bodyTextChars,
      meaningfulLines,
      embeddedImageCount,
      maxImagePixels,
    };
  }

  return {
    page: pageNumber,
    needsVisionOcr: false,
    reason: "text-rich",
    textChars,
    bodyTextChars,
    meaningfulLines,
    embeddedImageCount,
    maxImagePixels,
  };
}

/**
 * 将 PDF 扫描页或混合页渲染为标准 PNG（优先使用 pdftoppm 整页渲染以保留矢量文字与表格，
 * 缺少 Poppler 时降级为 sharp 位图转 PNG 或纯内存位图编码，保证零外部硬依赖）。
 */
export async function renderPdfPageAsPng(params: {
  pdfPath?: string;
  pageNumber: number;
  fallbackImageBuffer?: Buffer;
  fallbackRawBitmap?: {
    data: Uint8ClampedArray | Uint8Array;
    width: number;
    height: number;
    channels: 1 | 3 | 4;
  };
  encodeRawFallback?: (
    raw: { data: Uint8ClampedArray | Uint8Array; width: number; height: number; channels: 1 | 3 | 4 },
    maxSide: number,
  ) => { buffer: Buffer; width: number; height: number };
  maxSide?: number;
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; width: number; height: number; method: "pdftoppm" | "sharp-raster" | "raw-bitmap" } | null> {
  const {
    pdfPath,
    pageNumber,
    fallbackImageBuffer,
    fallbackRawBitmap,
    encodeRawFallback,
    maxSide = 1560,
    signal,
  } = params;

  if (pdfPath && Number.isInteger(pageNumber) && pageNumber >= 1) {
    try {
      if (existsSync(pdfPath) && lstatSync(pdfPath).isFile()) {
        const { stdout } = await execFileAsync(
          "pdftoppm",
          [
            "-q",
            "-singlefile",
            "-f",
            String(pageNumber),
            "-l",
            String(pageNumber),
            "-scale-to",
            String(maxSide),
            "-png",
            pdfPath,
          ],
          {
            encoding: "buffer",
            timeout: 12_000,
            maxBuffer: 12 * 1024 * 1024,
            windowsHide: true,
            signal,
          },
        );
        const dim = inspectPngDimensions(stdout);
        if (dim && dim.width > 0 && dim.height > 0) {
          return { buffer: stdout, width: dim.width, height: dim.height, method: "pdftoppm" };
        }
      }
    } catch {
      signal?.throwIfAborted();
      // 未安装 Poppler 或单页渲染超时时自动回退至内嵌光栅渲染
    }
  }

  if (fallbackImageBuffer) {
    const sharpFn = loadSharpInProcess();
    if (sharpFn) {
      try {
        const { data, info } = await sharpFn(fallbackImageBuffer)
          .resize(maxSide, maxSide, { fit: "inside", withoutEnlargement: true })
          .png({ compressionLevel: 6 })
          .toBuffer({ resolveWithObject: true });
        if (info.width > 0 && info.height > 0) {
          return { buffer: data, width: info.width, height: info.height, method: "sharp-raster" };
        }
      } catch {
        // 占位或损坏图像流无法由 sharp 解码时继续尝试纯内存 PNG 检查/回退
      }
    }
    const pngDim = inspectPngDimensions(fallbackImageBuffer);
    if (pngDim && pngDim.width > 0 && pngDim.height > 0) {
      return {
        buffer: fallbackImageBuffer,
        width: pngDim.width,
        height: pngDim.height,
        method: "sharp-raster",
      };
    }
  }

  if (fallbackRawBitmap && encodeRawFallback) {
    const encoded = encodeRawFallback(fallbackRawBitmap, maxSide);
    return { ...encoded, method: "raw-bitmap" };
  }

  return null;
}

/** 校验工作区清单中记录的相对路径安全合法（禁止目录穿越、盘符或绝对路径）。 */
function isSafeManifestRelPath(relPath: string): boolean {
  if (!relPath || relPath.includes("\0") || relPath.includes("\\")) return false;
  if (relPath.startsWith("/") || /^[A-Za-z]:/.test(relPath)) return false;
  const segments = relPath.split("/");
  if (segments.some((seg) => !seg || seg === "." || seg === "..")) return false;
  const normalized = posix.normalize(relPath);
  return normalized === relPath && !normalized.startsWith("..");
}

/** 按稳定编号规则格式化候选图或页面渲染 ID（如 img_01、page_01）。 */
function formatSequentialId(prefix: "img" | "page", oneBasedIndex: number): string {
  return `${prefix}_${String(oneBasedIndex).padStart(2, "0")}`;
}

/**
 * 汇总全部标准化文件记录，构建确定性、可审计的 Layer 1 工作区拆包清单（`_unpack-manifest.json`）：
 * 为每张无损原图分配稳定 `candidateId`（`img_01`...），关联表格行锚点与 `tabularRowCounts`，并过滤非法越界路径。
 */
export function buildUnpackedWorkspaceManifest(params: {
  title: string;
  records: ManifestRecordLike[];
  generatedAt?: string;
}): UnpackedWorkspaceManifest {
  const { title, records, generatedAt = new Date().toISOString() } = params;

  const rawSeeds: ManifestCandidateSeed[] = [];
  const seenRelPaths = new Set<string>();
  const rawRenders: Array<Omit<UnpackedPageRender, "renderId">> = [];
  const seenRenderPaths = new Set<string>();
  const tabularRowCounts: UnpackedTabularSheetSummary[] = [];
  const hybridPagesDetected: UnpackedWorkspaceManifest["hybridPagesDetected"] = [];

  for (const rec of records) {
    if (rec.mediaDetails?.length) {
      for (const detail of rec.mediaDetails) {
        if (!isSafeManifestRelPath(detail.relPath) || seenRelPaths.has(detail.relPath)) continue;
        seenRelPaths.add(detail.relPath);
        rawSeeds.push(detail);
      }
    }
    if (rec.pageRenders?.length) {
      for (const render of rec.pageRenders) {
        if (!isSafeManifestRelPath(render.relPath) || seenRenderPaths.has(render.relPath)) continue;
        seenRenderPaths.add(render.relPath);
        rawRenders.push(render);
      }
    }
    if (rec.tabularSheets?.length) {
      for (const sheet of rec.tabularSheets) {
        tabularRowCounts.push({
          ...sheet,
          rows: sheet.rows.map((r) => ({ ...r, anchoredCandidateIds: [...r.anchoredCandidateIds] })),
        });
      }
    }
    if (rec.hybridPages?.length) {
      for (const hp of rec.hybridPages) {
        hybridPagesDetected.push({
          sourceFile: rec.relPath,
          page: hp.page,
          reason: hp.reason,
          textChars: hp.textChars,
          bodyTextChars: hp.bodyTextChars,
          embeddedImageCount: hp.embeddedImageCount,
        });
      }
    }
  }

  rawSeeds.sort((a, b) => {
    const fileCmp = a.sourceFile.localeCompare(b.sourceFile, "en", { numeric: true });
    if (fileCmp !== 0) return fileCmp;
    const pageCmp = (a.sourcePage ?? 0) - (b.sourcePage ?? 0);
    if (pageCmp !== 0) return pageCmp;
    const rowCmp = (a.cellAnchor?.startRow ?? 0) - (b.cellAnchor?.startRow ?? 0);
    if (rowCmp !== 0) return rowCmp;
    const colCmp = (a.cellAnchor?.startCol ?? 0) - (b.cellAnchor?.startCol ?? 0);
    if (colCmp !== 0) return colCmp;
    return a.relPath.localeCompare(b.relPath, "en", { numeric: true });
  });

  const candidates: UnpackedMediaCandidate[] = rawSeeds.map((seed, index) => ({
    candidateId: formatSequentialId("img", index + 1),
    sha256: seed.sha256,
    relPath: seed.relPath,
    sourceFile: seed.sourceFile,
    ...(seed.sourcePage !== undefined ? { sourcePage: seed.sourcePage } : {}),
    ...(seed.cellAnchor ? { cellAnchor: seed.cellAnchor } : {}),
    ...(seed.bindingHint ? { bindingHint: seed.bindingHint } : {}),
    width: seed.width,
    height: seed.height,
    bytes: seed.bytes,
    mime: seed.mime,
    ...(seed.hasAlphaMask ? { hasAlphaMask: true } : {}),
    ...(seed.convertedFromCmyk ? { convertedFromCmyk: true } : {}),
  }));

  // 将带单元格锚点的 Excel 候选图编号回填至对应表格行快照，形成确定性行图映射
  for (const candidate of candidates) {
    if (!candidate.cellAnchor) continue;
    const anchor = candidate.cellAnchor;
    const matchingSheet = tabularRowCounts.find(
      (s) => s.sourceFile === candidate.sourceFile && s.sheetName === anchor.sheetName,
    );
    if (!matchingSheet) continue;
    for (const row of matchingSheet.rows) {
      if (row.rowNumber >= anchor.startRow && row.rowNumber <= anchor.endRow) {
        if (!row.anchoredCandidateIds.includes(candidate.candidateId)) {
          row.anchoredCandidateIds.push(candidate.candidateId);
        }
      }
    }
  }

  rawRenders.sort((a, b) => {
    const fileCmp = a.sourceFile.localeCompare(b.sourceFile, "en", { numeric: true });
    if (fileCmp !== 0) return fileCmp;
    return a.sourcePage - b.sourcePage;
  });

  const pageRenders: UnpackedPageRender[] = rawRenders.map((render, index) => ({
    renderId: formatSequentialId("page", index + 1),
    ...render,
  }));

  const totalTabularDataRows = tabularRowCounts.reduce((sum, s) => sum + s.dataRowCount, 0);
  const cmykConvertedCount = candidates.filter((c) => c.convertedFromCmyk).length;
  const smaskCompositedCount = candidates.filter((c) => c.hasAlphaMask).length;

  return {
    version: 1,
    generatedAt,
    title,
    candidates,
    pageRenders,
    tabularRowCounts,
    hybridPagesDetected,
    stats: {
      totalCandidates: candidates.length,
      totalPageRenders: pageRenders.length,
      totalTabularSheets: tabularRowCounts.length,
      totalTabularDataRows,
      cmykConvertedCount,
      smaskCompositedCount,
    },
  };
}

/** 原子写入 `_unpack-manifest.json` 至指定工作区根目录内，防止越界与半截读取。 */
export async function writeUnpackedWorkspaceManifest(
  intakeRoot: string,
  manifest: UnpackedWorkspaceManifest,
): Promise<string> {
  const rootResolved = resolve(intakeRoot);
  const dest = resolve(rootResolved, UNPACK_MANIFEST_FILENAME);
  if (!dest.startsWith(rootResolved + sep)) {
    throw new Error("拆包清单目标路径越界");
  }
  const tmp = `${dest}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  await writeFile(tmp, JSON.stringify(manifest, null, 2), "utf8");
  await rename(tmp, dest);
  return dest;
}

/** 安全读取工作区中的 `_unpack-manifest.json`，文件不存在或结构异常时返回 null。 */
export async function readUnpackedWorkspaceManifest(
  intakeRoot: string,
): Promise<UnpackedWorkspaceManifest | null> {
  const rootResolved = resolve(intakeRoot);
  const target = resolve(rootResolved, UNPACK_MANIFEST_FILENAME);
  if (!target.startsWith(rootResolved + sep) || !existsSync(target)) return null;
  try {
    const raw = JSON.parse(await readFile(target, "utf8")) as Partial<UnpackedWorkspaceManifest>;
    if (raw.version !== 1 || !Array.isArray(raw.candidates) || !Array.isArray(raw.tabularRowCounts)) {
      return null;
    }
    return raw as UnpackedWorkspaceManifest;
  } catch {
    return null;
  }
}
