/**
 * @file 路线 B 原生 TypeScript AST 秒级直改引擎（0 Token Fast-Path）
 * @description 基于仓库已安装的 `typescript@5.7.3` Compiler API 与预览态注入的 `data-sf-source="file:line:col"` 坐标，
 * 实现零大模型消耗的确定性内联编辑：JSX 文本替换、已核验 `/media/...` 图片 `src` 替换与 `className` 样式令牌更新；
 * 强制限制写边界在独立站 `src/` 目录内、禁止触碰 `forge-locks.json` 锁定底座、落盘前校验 0 TypeScript 语法诊断并保留 `.next` 增量缓存。
 */
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { extname, join, posix, resolve, sep } from "node:path";
import ts from "typescript";
import { z } from "zod";

const FORGE_LOCKS_FILE = "forge-locks.json";
const ALLOWED_JSX_EXTS = new Set([".tsx", ".jsx"]);
const ALLOWED_RASTER_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif"]);
const IMMUTABLE_SRC_PREFIXES = ["src/app/api/", "src/data/"];
const IMMUTABLE_SRC_FILES = new Set(["src/data/dossier.json", "src/lib/dossier.ts"]);
const SAFE_MEDIA_PATH_RE = /^\/media\/[A-Za-z0-9._/-]+$/;
const SAFE_LOCATOR_RE = /^([^:\r\n]+):(\d+)(?::(\d+))?$/;
const UNSAFE_CLASSNAME_CHAR_RE = /["'`<>{}\\\r\n\0]/;
const IMAGE_ALLOWED_TAGS = new Set(["img", "source"]);

/** AST 秒级直改业务与安全异常，携带精确 HTTP 状态码与机器错误码。 */
export class ForgeFastpathError extends Error {
  constructor(
    public readonly status: 400 | 403 | 404 | 409 | 422,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ForgeFastpathError";
  }
}

/** 解析后的 `data-sf-source` 源码定位坐标（1-indexed）。 */
export interface ForgeSourceLocator {
  filePath: string;
  line: number;
  column?: number;
}

/** 0-Token AST 秒级直改支持的三类确定性操作。 */
export type ForgeAstFastpathEditOperation =
  | {
      kind: "text";
      newText: string;
      expectedOldText?: string;
    }
  | {
      kind: "image-src";
      newSrc: string;
      newAlt?: string;
    }
  | {
      kind: "class-name";
      newClassName: string;
      mode?: "replace" | "append" | "remove";
    };

/** AST 秒级直改入口选项。 */
export interface ForgeAstFastpathOptions {
  siteDir: string;
  sourceLocator?: string;
  filePath?: string;
  line?: number;
  column?: number;
  operation: ForgeAstFastpathEditOperation;
  /** 可选显式已核验 `/media/...` 实拍白名单，不传时自动读取 `forge-locks.json` 或 `public/media/`。 */
  allowedMediaPaths?: readonly string[];
  /** 设为 true 时仅校验与计算修改前后对比，不落盘写入。 */
  dryRun?: boolean;
}

/** AST 秒级直改执行结果。 */
export interface ForgeAstFastpathResult {
  ok: true;
  filePath: string;
  line: number;
  column: number;
  tagName: string;
  operation: ForgeAstFastpathEditOperation["kind"];
  before: string;
  after: string;
  written: boolean;
  syntaxDiagnosticsCount: 0;
  nextCachePreserved: boolean;
  beforeContent: string;
  afterContent: string;
}

/** `POST /api/admin/sites/[slug]/forge-edit` 的 `mode: "fastpath"` 请求校验契约。 */
export const ForgeFastpathEditRequestSchema = z
  .object({
    mode: z.literal("fastpath"),
    base_run_id: z.string().uuid().optional(),
    source_locator: z.string().trim().min(3).max(240).optional(),
    file_path: z.string().trim().min(1).max(200).optional(),
    line: z.number().int().positive().optional(),
    column: z.number().int().positive().optional(),
    operation: z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("text"),
          newText: z.string().trim().min(1, "新文案内容不能为空").max(2000),
          expectedOldText: z.string().max(2000).optional(),
        })
        .strict(),
      z
        .object({
          kind: z.literal("image-src"),
          newSrc: z.string().trim().min(1, "新图片路径不能为空").max(300),
          newAlt: z.string().trim().max(300).optional(),
        })
        .strict(),
      z
        .object({
          kind: z.literal("class-name"),
          newClassName: z.string().trim().min(1, "样式类名不能为空").max(600),
          mode: z.enum(["replace", "append", "remove"]).optional(),
        })
        .strict(),
    ]),
    rebuild: z.boolean().optional(),
    dry_run: z.boolean().optional(),
  })
  .strict()
  .refine(
    (v) => Boolean(v.source_locator || (v.file_path && v.line)),
    "必须提供 source_locator（file:line:col）或 file_path + line 源码定位信息"
  );

export type ForgeFastpathEditRequest = z.infer<typeof ForgeFastpathEditRequestSchema>;

/** `mode: "fastpath"` 接口返回载荷。 */
export interface ForgeFastpathEditResponse {
  mode: "fastpath";
  tokens_used: 0;
  file_path: string;
  line: number;
  column: number;
  tag_name: string;
  operation: ForgeAstFastpathEditOperation["kind"];
  before: string;
  after: string;
  written: boolean;
  syntax_diagnostics: 0;
  next_cache_preserved: boolean;
  rebuilt: boolean;
  duration_ms: number;
  preview_url?: string;
}

interface ForgeLocksSnippet {
  lockedFiles?: Record<string, string>;
  verifiedMediaWhitelist?: string[];
}

interface LocatedJsxNode {
  node: ts.JsxElement | ts.JsxSelfClosingElement;
  opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement;
  tagName: string;
  line: number;
  column: number;
}

interface TextSplice {
  start: number;
  end: number;
  replacement: string;
}

/** 解析 `data-sf-source="src/components/Hero.tsx:12:5"` 坐标串为结构化定位。 */
export function parseForgeSourceLocator(raw: string): ForgeSourceLocator | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("\0")) return null;
  const match = SAFE_LOCATOR_RE.exec(trimmed);
  if (!match) return null;
  const filePath = match[1].trim().replace(/\\/g, "/");
  const line = Number.parseInt(match[2], 10);
  const column = match[3] ? Number.parseInt(match[3], 10) : undefined;
  if (!filePath || !Number.isInteger(line) || line < 1) return null;
  if (column !== undefined && (!Number.isInteger(column) || column < 1)) return null;
  return { filePath, line, ...(column !== undefined ? { column } : {}) };
}

/** 读取站点 `forge-locks.json`（缺失或损坏时返回空对象）。 */
function readForgeLocksSnippet(siteDir: string): ForgeLocksSnippet {
  const lockPath = join(siteDir, FORGE_LOCKS_FILE);
  if (!existsSync(lockPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf8")) as ForgeLocksSnippet;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

/** 构建禁止 AST 直改触碰的不可变文件集合（合并内置底座与 `forge-locks.json`）。 */
function readLockedFilesSet(siteDir: string): Set<string> {
  const locked = new Set<string>(IMMUTABLE_SRC_FILES);
  const snippet = readForgeLocksSnippet(siteDir);
  if (snippet.lockedFiles && typeof snippet.lockedFiles === "object") {
    for (const rel of Object.keys(snippet.lockedFiles)) {
      locked.add(rel.replace(/\\/g, "/").replace(/^\.\//, ""));
    }
  }
  return locked;
}

/**
 * 严格校验目标文件必须位于独立站 `src/` 目录内、为 `.tsx`/`.jsx` 源码、
 * 非符号链接逃逸，且不在 `forge-locks.json` 或 API/数据底座锁定清单中。
 */
export function validateSafeFastpathTargetFile(
  siteDir: string,
  rawFilePath: string
): { relPath: string; absPath: string } {
  const trimmed = rawFilePath.trim().replace(/\\/g, "/");
  if (
    !trimmed ||
    trimmed.includes("\0") ||
    trimmed.startsWith("/") ||
    /^[A-Za-z]:/.test(trimmed) ||
    trimmed.includes("..")
  ) {
    throw new ForgeFastpathError(400, "INVALID_PATH", `非法源码路径：${rawFilePath}`);
  }

  const normalized = posix.normalize(trimmed).replace(/^\.\//, "");
  if (normalized === FORGE_LOCKS_FILE || normalized.endsWith(`/${FORGE_LOCKS_FILE}`)) {
    throw new ForgeFastpathError(403, "LOCKED_FILE", `禁止修改锁定清单文件：${normalized}`);
  }

  const lockedSet = readLockedFilesSet(siteDir);
  if (
    lockedSet.has(normalized) ||
    IMMUTABLE_SRC_PREFIXES.some((prefix) => normalized.startsWith(prefix))
  ) {
    throw new ForgeFastpathError(403, "LOCKED_FILE", `目标文件受底座锁保护，禁止直改：${normalized}`);
  }

  if (!normalized.startsWith("src/") || normalized === "src") {
    throw new ForgeFastpathError(403, "OUTSIDE_SRC", `AST 直改仅允许操作 src/ 下的前台组件：${normalized}`);
  }

  const ext = extname(normalized).toLowerCase();
  if (!ALLOWED_JSX_EXTS.has(ext)) {
    throw new ForgeFastpathError(400, "UNSUPPORTED_FILE_TYPE", `AST 直改仅支持 .tsx / .jsx 文件：${normalized}`);
  }

  const srcRoot = resolve(siteDir, "src");
  if (!existsSync(srcRoot)) {
    throw new ForgeFastpathError(404, "SRC_DIR_MISSING", "独立站 src/ 源码目录不存在");
  }
  const absPath = resolve(siteDir, ...normalized.split("/"));
  if (!absPath.startsWith(srcRoot + sep)) {
    throw new ForgeFastpathError(403, "OUTSIDE_SRC", `路径越界：${rawFilePath}`);
  }
  if (!existsSync(absPath)) {
    throw new ForgeFastpathError(404, "FILE_NOT_FOUND", `目标源码文件不存在：${normalized}`);
  }

  const stat = lstatSync(absPath);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new ForgeFastpathError(403, "SYMLINK_FORBIDDEN", `拒绝通过符号链接或非普通文件直改：${normalized}`);
  }
  const realSrcRoot = realpathSync(srcRoot);
  const realTarget = realpathSync(absPath);
  if (!realTarget.startsWith(realSrcRoot + sep)) {
    throw new ForgeFastpathError(403, "SYMLINK_ESCAPE", `目标文件真实路径超出 src/ 边界：${normalized}`);
  }

  return { relPath: normalized, absPath };
}

/**
 * 校验图片 `src` 必须为已核验的站内 `/media/...` 位图路径，
 * 严格拒绝 `http(s)://` 外链图床、`data:`、`javascript:`、路径穿越及 `.svg` 矢量脚本载体。
 */
export function validateVerifiedMediaSrc(
  siteDir: string,
  rawSrc: string,
  allowedMediaPaths?: readonly string[]
): string {
  const trimmed = rawSrc.trim();
  if (!trimmed || trimmed.includes("\0") || trimmed.includes("\\")) {
    throw new ForgeFastpathError(400, "INVALID_MEDIA_SRC", "图片路径不能为空或包含非法字符");
  }
  if (/^(?:https?:|\/\/|data:|javascript:|vbscript:)/i.test(trimmed)) {
    throw new ForgeFastpathError(
      400,
      "EXTERNAL_MEDIA_FORBIDDEN",
      `禁止引用外部或非站内图片地址（仅允许已核验的 /media/... 实拍图）：${trimmed}`
    );
  }
  if (!SAFE_MEDIA_PATH_RE.test(trimmed) || trimmed.includes("..")) {
    throw new ForgeFastpathError(
      400,
      "INVALID_MEDIA_SRC",
      `图片路径必须符合 /media/<filename> 站内实拍规范：${trimmed}`
    );
  }
  const ext = extname(trimmed).toLowerCase();
  if (!ALLOWED_RASTER_EXTS.has(ext)) {
    throw new ForgeFastpathError(
      400,
      "UNSUPPORTED_MEDIA_FORMAT",
      `仅允许已核验位图格式（jpg/png/webp/avif/gif），拒绝：${trimmed}`
    );
  }

  if (allowedMediaPaths) {
    if (!allowedMediaPaths.includes(trimmed)) {
      throw new ForgeFastpathError(
        400,
        "UNVERIFIED_MEDIA",
        `图片不在已核验实拍白名单中：${trimmed}`
      );
    }
    return trimmed;
  }

  const snippet = readForgeLocksSnippet(siteDir);
  const whitelist = Array.isArray(snippet.verifiedMediaWhitelist)
    ? snippet.verifiedMediaWhitelist.filter((item): item is string => typeof item === "string")
    : [];

  if (whitelist.length > 0) {
    if (!whitelist.includes(trimmed)) {
      throw new ForgeFastpathError(
        400,
        "UNVERIFIED_MEDIA",
        `图片未在 forge-locks.json 实拍白名单中登记：${trimmed}`
      );
    }
    return trimmed;
  }

  const publicMediaRoot = resolve(siteDir, "public", "media");
  const diskTarget = resolve(siteDir, "public", ...trimmed.slice(1).split("/"));
  if (!diskTarget.startsWith(publicMediaRoot + sep) || !existsSync(diskTarget)) {
    throw new ForgeFastpathError(
      400,
      "UNVERIFIED_MEDIA",
      `未在站点 public/media/ 中找到已核验图片文件：${trimmed}`
    );
  }
  const diskStat = lstatSync(diskTarget);
  if (diskStat.isSymbolicLink() || !diskStat.isFile()) {
    throw new ForgeFastpathError(400, "UNVERIFIED_MEDIA", `图片资产不可为符号链接：${trimmed}`);
  }
  return trimmed;
}

/** 获取 JSX 标签名字符串。 */
function getJsxTagName(opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement, sf: ts.SourceFile): string {
  return ts.isIdentifier(opening.tagName) ? opening.tagName.text : opening.tagName.getText(sf);
}

/** 遍历 AST 收集全部 JSX 元素及其 1-indexed 起始行列号。 */
function collectLocatedJsxNodes(sourceFile: ts.SourceFile): LocatedJsxNode[] {
  const nodes: LocatedJsxNode[] = [];
  function visit(node: ts.Node): void {
    if (ts.isJsxElement(node)) {
      const opening = node.openingElement;
      const pos = sourceFile.getLineAndCharacterOfPosition(opening.getStart(sourceFile));
      nodes.push({
        node,
        opening,
        tagName: getJsxTagName(opening, sourceFile),
        line: pos.line + 1,
        column: pos.character + 1,
      });
    } else if (ts.isJsxSelfClosingElement(node)) {
      const pos = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      nodes.push({
        node,
        opening: node,
        tagName: getJsxTagName(node, sourceFile),
        line: pos.line + 1,
        column: pos.character + 1,
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return nodes;
}

/** 查找 JSX 元素上指定名称的属性节点。 */
function findJsxAttribute(
  opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  attrName: string
): ts.JsxAttribute | undefined {
  for (const prop of opening.attributes.properties) {
    if (ts.isJsxAttribute(prop) && ts.isIdentifier(prop.name) && prop.name.text === attrName) {
      return prop;
    }
  }
  return undefined;
}

/** 从 JSX 属性初始化器中读取静态字面量文本；若为动态表达式则返回 null。 */
function readStaticAttrString(
  attr: ts.JsxAttribute,
  sourceFile: ts.SourceFile
): { value: string; start: number; end: number } | null {
  const init = attr.initializer;
  if (!init) return null;
  if (ts.isStringLiteral(init)) {
    return { value: init.text, start: init.getStart(sourceFile), end: init.getEnd() };
  }
  if (ts.isJsxExpression(init) && init.expression) {
    if (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression)) {
      return { value: init.expression.text, start: init.getStart(sourceFile), end: init.getEnd() };
    }
  }
  return null;
}

/** 在指定 JSX 元素中定位可直接安全替换的文本子节点。 */
function findDirectTextTarget(
  element: ts.JsxElement,
  sourceFile: ts.SourceFile
): { start: number; end: number; currentText: string; isExpression: boolean } | null {
  const meaningfulChildren = element.children.filter((child) => {
    if (ts.isJsxText(child)) {
      return child.getText(sourceFile).trim().length > 0;
    }
    return true;
  });

  if (meaningfulChildren.length === 1) {
    const only = meaningfulChildren[0];
    if (ts.isJsxText(only)) {
      const raw = only.getText(sourceFile);
      const leadingWs = raw.match(/^\s*/)?.[0].length ?? 0;
      const trailingWs = raw.match(/\s*$/)?.[0].length ?? 0;
      const start = only.getStart(sourceFile) + leadingWs;
      const end = only.getEnd() - trailingWs;
      return { start, end, currentText: raw.trim(), isExpression: false };
    }
    if (
      ts.isJsxExpression(only) &&
      only.expression &&
      (ts.isStringLiteral(only.expression) || ts.isNoSubstitutionTemplateLiteral(only.expression))
    ) {
      return {
        start: only.getStart(sourceFile),
        end: only.getEnd(),
        currentText: only.expression.text,
        isExpression: true,
      };
    }
  }

  const directTextNodes = element.children.filter(
    (child): child is ts.JsxText => ts.isJsxText(child) && child.getText(sourceFile).trim().length > 0
  );
  if (directTextNodes.length === 1) {
    const only = directTextNodes[0];
    const raw = only.getText(sourceFile);
    const leadingWs = raw.match(/^\s*/)?.[0].length ?? 0;
    const trailingWs = raw.match(/\s*$/)?.[0].length ?? 0;
    return {
      start: only.getStart(sourceFile) + leadingWs,
      end: only.getEnd() - trailingWs,
      currentText: raw.trim(),
      isExpression: false,
    };
  }

  return null;
}

/** 收集 JSX 容器子树内全部可直接替换文本的后代元素。 */
function collectDescendantTextElements(
  root: ts.JsxElement,
  sourceFile: ts.SourceFile
): Array<{
  element: ts.JsxElement;
  target: { start: number; end: number; currentText: string; isExpression: boolean };
}> {
  const hits: Array<{
    element: ts.JsxElement;
    target: { start: number; end: number; currentText: string; isExpression: boolean };
  }> = [];
  function walk(node: ts.Node): void {
    if (node !== root && ts.isJsxElement(node)) {
      const target = findDirectTextTarget(node, sourceFile);
      if (target) {
        hits.push({ element: node, target });
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(root);
  return hits;
}

/** 收集 JSX 容器子树内全部 `<img>` / `<source>` 后代元素。 */
function collectDescendantImageElements(
  root: ts.JsxElement,
  sourceFile: ts.SourceFile
): Array<{ opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement; tagName: string }> {
  const hits: Array<{ opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement; tagName: string }> = [];
  function walk(node: ts.Node): void {
    if (node !== root) {
      if (ts.isJsxElement(node)) {
        const tag = getJsxTagName(node.openingElement, sourceFile).toLowerCase();
        if (IMAGE_ALLOWED_TAGS.has(tag)) {
          hits.push({ opening: node.openingElement, tagName: tag });
        }
      } else if (ts.isJsxSelfClosingElement(node)) {
        const tag = getJsxTagName(node, sourceFile).toLowerCase();
        if (IMAGE_ALLOWED_TAGS.has(tag)) {
          hits.push({ opening: node, tagName: tag });
        }
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(root);
  return hits;
}

/** 按行列号在 AST 中匹配目标 JSX 元素（缺少列号时按操作类型做确定性消歧）。 */
function matchLocatedJsxNode(
  nodes: readonly LocatedJsxNode[],
  line: number,
  column: number | undefined,
  operation: ForgeAstFastpathEditOperation,
  sourceFile: ts.SourceFile
): LocatedJsxNode {
  if (column !== undefined) {
    const exact = nodes.find((item) => item.line === line && item.column === column);
    if (exact) return exact;
  }

  const sameLine = nodes.filter((item) => item.line === line);
  if (sameLine.length === 0) {
    throw new ForgeFastpathError(
      404,
      "NODE_NOT_FOUND",
      `未在源码第 ${line} 行${column ? `第 ${column} 列` : ""}定位到可编辑的 JSX 元素`
    );
  }
  if (sameLine.length === 1) return sameLine[0];

  if (operation.kind === "image-src") {
    const directImg = sameLine.find((item) => IMAGE_ALLOWED_TAGS.has(item.tagName.toLowerCase()));
    if (directImg) return directImg;
    const containerWithImg = sameLine.find(
      (item) => ts.isJsxElement(item.node) && collectDescendantImageElements(item.node, sourceFile).length > 0
    );
    if (containerWithImg) return containerWithImg;
  }

  if (operation.kind === "text") {
    if (operation.expectedOldText?.trim()) {
      const expected = operation.expectedOldText.trim();
      const matchedExpected = sameLine.find((item) => {
        if (!ts.isJsxElement(item.node)) return false;
        const direct = findDirectTextTarget(item.node, sourceFile);
        return direct?.currentText === expected;
      });
      if (matchedExpected) return matchedExpected;
    }
    const directTextOwner = sameLine.find(
      (item) => ts.isJsxElement(item.node) && findDirectTextTarget(item.node, sourceFile) !== null
    );
    if (directTextOwner) return directTextOwner;
  }

  return sameLine[0];
}

/** 将替换后的文本安全编码为 JSX 文本片段，防止 `{`、`}`、`<`、`>` 破坏 TSX 语法或注入标签。 */
function formatSafeJsxTextReplacement(text: string, preferExpression: boolean): string {
  if (preferExpression || /[{<>}]/.test(text)) {
    return `{${JSON.stringify(text)}}`;
  }
  return text;
}

/** 将属性文本安全序列化为 JSX 属性值，含引号或换行时使用表达式字面量避免 JSX 语法错误。 */
function formatSafeJsxAttrValue(value: string): string {
  if (/["\\\r\n]/.test(value)) {
    return `{${JSON.stringify(value)}}`;
  }
  return JSON.stringify(value);
}

/** 按逆序偏移应用多个互不重叠的字符串替换，保证偏移精准无漂移。 */
function applyTextSplices(source: string, splices: readonly TextSplice[]): string {
  const ordered = [...splices].sort((a, b) => b.start - a.start);
  let output = source;
  for (const item of ordered) {
    output = output.slice(0, item.start) + item.replacement + output.slice(item.end);
  }
  return output;
}

/** 调用 TypeScript 官方编译器 API 校验修改后的 TSX 必须满足 0 语法诊断错误。 */
function verifyZeroTsxSyntaxDiagnostics(absPath: string, content: string): void {
  const transpiled = ts.transpileModule(content, {
    fileName: absPath,
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  });
  const errors = (transpiled.diagnostics ?? []).filter(
    (diag) => diag.category === ts.DiagnosticCategory.Error
  );
  if (errors.length > 0) {
    const firstMsg = ts.flattenDiagnosticMessageText(errors[0].messageText, " ");
    throw new ForgeFastpathError(
      422,
      "TSX_SYNTAX_ERROR",
      `修改后的 TSX 存在语法错误，已取消写入：${firstMsg}`
    );
  }
}

/** 使用临时同目录文件原子替换写入源码，绝不破坏 `.next` 缓存或留下半截文件。 */
function atomicWriteUtf8(absPath: string, content: string): void {
  const tmpPath = `${absPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tmpPath, content, "utf8");
    renameSync(tmpPath, absPath);
  } catch (error) {
    rmSync(tmpPath, { force: true });
    throw error;
  }
}

/**
 * 执行原生 TypeScript AST 0-Token 秒级直改：
 * 1. 严格校验路径边界与底座锁；
 * 2. 按 `data-sf-source="file:line:col"` 精确定位 JSX AST 节点；
 * 3. 完成文案 / 已核验 `/media/...` 图片 / `className` 确定性偏移替换；
 * 4. 校验 0 TypeScript 语法诊断后原子落盘，并完整保留 `.next` 增量缓存。
 */
export function applyForgeAstFastpathEdit(
  options: ForgeAstFastpathOptions
): ForgeAstFastpathResult {
  let filePath = options.filePath;
  let line = options.line;
  let column = options.column;

  if (options.sourceLocator) {
    const parsed = parseForgeSourceLocator(options.sourceLocator);
    if (!parsed) {
      throw new ForgeFastpathError(
        400,
        "INVALID_SOURCE_LOCATOR",
        `源码坐标格式无效（期望 file:line[:col]）：${options.sourceLocator}`
      );
    }
    filePath = parsed.filePath;
    line = parsed.line;
    column = parsed.column;
  }

  if (!filePath || !line || !Number.isInteger(line) || line < 1) {
    throw new ForgeFastpathError(400, "MISSING_SOURCE_LOCATOR", "缺少有效的源码文件路径与行号定位");
  }

  const { relPath, absPath } = validateSafeFastpathTargetFile(options.siteDir, filePath);
  const originalContent = readFileSync(absPath, "utf8");
  const scriptKind = relPath.endsWith(".jsx") ? ts.ScriptKind.JSX : ts.ScriptKind.TSX;
  const sourceFile = ts.createSourceFile(absPath, originalContent, ts.ScriptTarget.Latest, true, scriptKind);

  // 先确保原始文件本身语法可解析
  verifyZeroTsxSyntaxDiagnostics(absPath, originalContent);

  const locatedNodes = collectLocatedJsxNodes(sourceFile);
  const matched = matchLocatedJsxNode(locatedNodes, line, column, options.operation, sourceFile);

  let before = "";
  let after = "";
  const splices: TextSplice[] = [];
  let effectiveTagName = matched.tagName;

  if (options.operation.kind === "text") {
    const newText = options.operation.newText.trim();
    if (!newText || newText.length > 2000) {
      throw new ForgeFastpathError(400, "INVALID_TEXT", "新文案长度须在 1–2000 字符之间");
    }
    if (!ts.isJsxElement(matched.node)) {
      throw new ForgeFastpathError(
        422,
        "SELF_CLOSING_NO_TEXT",
        `自闭合标签 <${matched.tagName} /> 不支持文案替换，请点选具体标题或段落元素`
      );
    }

    let textTarget = findDirectTextTarget(matched.node, sourceFile);
    if (textTarget && options.operation.expectedOldText?.trim()) {
      const expected = options.operation.expectedOldText.trim();
      if (textTarget.currentText !== expected) {
        throw new ForgeFastpathError(
          409,
          "TEXT_MISMATCH",
          `目标文案已变更（当前为「${textTarget.currentText.slice(0, 40)}」），请刷新预览后重试`
        );
      }
    }

    if (!textTarget) {
      const descendants = collectDescendantTextElements(matched.node, sourceFile);
      if (options.operation.expectedOldText?.trim()) {
        const expected = options.operation.expectedOldText.trim();
        const matchedDesc = descendants.filter((item) => item.target.currentText === expected);
        if (matchedDesc.length === 1) {
          textTarget = matchedDesc[0].target;
          effectiveTagName = getJsxTagName(matchedDesc[0].element.openingElement, sourceFile);
        } else if (matchedDesc.length > 1) {
          throw new ForgeFastpathError(
            422,
            "AMBIGUOUS_TEXT_TARGET",
            "该区块内存在多处相同文案，请按住 Alt 点击具体文本节点以精准定位"
          );
        } else {
          throw new ForgeFastpathError(
            409,
            "TEXT_MISMATCH",
            "未在该选区内找到与原文匹配的静态文本节点（动态数据绑定文案请改用 AI 改版或编辑企业档案）"
          );
        }
      } else if (descendants.length === 1) {
        textTarget = descendants[0].target;
        effectiveTagName = getJsxTagName(descendants[0].element.openingElement, sourceFile);
      } else {
        throw new ForgeFastpathError(
          422,
          "AMBIGUOUS_TEXT_TARGET",
          descendants.length === 0
            ? "该元素没有可直接替换的静态 JSX 文案（可能来自 dossier 动态数据）"
            : "该区块包含多个文本节点，请按住 Alt 点击具体文本元素或填写待替换原文"
        );
      }
    }

    before = textTarget.currentText;
    after = newText;
    splices.push({
      start: textTarget.start,
      end: textTarget.end,
      replacement: formatSafeJsxTextReplacement(newText, textTarget.isExpression),
    });
  } else if (options.operation.kind === "image-src") {
    const verifiedSrc = validateVerifiedMediaSrc(
      options.siteDir,
      options.operation.newSrc,
      options.allowedMediaPaths
    );
    let targetOpening: ts.JsxOpeningElement | ts.JsxSelfClosingElement;
    const matchedTagLower = matched.tagName.toLowerCase();

    if (IMAGE_ALLOWED_TAGS.has(matchedTagLower)) {
      targetOpening = matched.opening;
      effectiveTagName = matchedTagLower;
    } else if (ts.isJsxElement(matched.node)) {
      const imgs = collectDescendantImageElements(matched.node, sourceFile);
      if (imgs.length !== 1) {
        throw new ForgeFastpathError(
          422,
          "AMBIGUOUS_IMAGE_TARGET",
          imgs.length === 0
            ? `选区 <${matched.tagName}> 内未找到 <img> 元素`
            : `选区 <${matched.tagName}> 内存在 ${imgs.length} 张图片，请按住 Alt 点击目标图片`
        );
      }
      targetOpening = imgs[0].opening;
      effectiveTagName = imgs[0].tagName;
    } else {
      throw new ForgeFastpathError(
        422,
        "INVALID_IMAGE_TARGET",
        `元素 <${matched.tagName} /> 不支持替换图片 src`
      );
    }

    const srcAttr = findJsxAttribute(targetOpening, "src");
    if (srcAttr) {
      const staticSrc = readStaticAttrString(srcAttr, sourceFile);
      if (!staticSrc) {
        throw new ForgeFastpathError(
          422,
          "DYNAMIC_IMAGE_SRC",
          "目标图片的 src 为动态表达式，请编辑企业档案或使用 AI 改版"
        );
      }
      before = staticSrc.value;
      after = verifiedSrc;
      splices.push({
        start: staticSrc.start,
        end: staticSrc.end,
        replacement: JSON.stringify(verifiedSrc),
      });
    } else {
      before = "";
      after = verifiedSrc;
      splices.push({
        start: targetOpening.tagName.getEnd(),
        end: targetOpening.tagName.getEnd(),
        replacement: ` src=${JSON.stringify(verifiedSrc)}`,
      });
    }

    if (options.operation.newAlt !== undefined && options.operation.newAlt.trim().length > 0) {
      const cleanAlt = options.operation.newAlt.trim();
      const altAttr = findJsxAttribute(targetOpening, "alt");
      const safeAlt = formatSafeJsxAttrValue(cleanAlt);
      if (altAttr) {
        const staticAlt = readStaticAttrString(altAttr, sourceFile);
        if (staticAlt) {
          splices.push({
            start: staticAlt.start,
            end: staticAlt.end,
            replacement: safeAlt,
          });
        }
      } else {
        splices.push({
          start: targetOpening.tagName.getEnd(),
          end: targetOpening.tagName.getEnd(),
          replacement: ` alt=${safeAlt}`,
        });
      }
    }
  } else {
    const rawClass = options.operation.newClassName.trim();
    if (!rawClass || UNSAFE_CLASSNAME_CHAR_RE.test(rawClass)) {
      throw new ForgeFastpathError(400, "INVALID_CLASSNAME", "className 包含非法字符或引号，已拒绝");
    }
    const mode = options.operation.mode ?? "replace";
    const classAttr = findJsxAttribute(matched.opening, "className");

    if (!classAttr) {
      if (mode === "remove") {
        throw new ForgeFastpathError(400, "CLASSNAME_MISSING", "目标元素当前没有 className 可移除");
      }
      const nextTokens = Array.from(new Set(rawClass.split(/\s+/).filter(Boolean))).join(" ");
      before = "";
      after = nextTokens;
      splices.push({
        start: matched.opening.tagName.getEnd(),
        end: matched.opening.tagName.getEnd(),
        replacement: ` className=${JSON.stringify(nextTokens)}`,
      });
    } else {
      const staticCls = readStaticAttrString(classAttr, sourceFile);
      if (!staticCls) {
        throw new ForgeFastpathError(
          422,
          "DYNAMIC_CLASSNAME",
          "目标元素的 className 为动态表达式，请使用 AI 局部改版"
        );
      }
      const existingTokens = staticCls.value.split(/\s+/).filter(Boolean);
      const incomingTokens = rawClass.split(/\s+/).filter(Boolean);
      let nextList: string[];
      if (mode === "append") {
        nextList = Array.from(new Set([...existingTokens, ...incomingTokens]));
      } else if (mode === "remove") {
        const dropSet = new Set(incomingTokens);
        nextList = existingTokens.filter((token) => !dropSet.has(token));
      } else {
        nextList = Array.from(new Set(incomingTokens));
      }
      before = staticCls.value;
      after = nextList.join(" ");
      splices.push({
        start: staticCls.start,
        end: staticCls.end,
        replacement: JSON.stringify(after),
      });
    }
  }

  const afterContent = applyTextSplices(originalContent, splices);
  verifyZeroTsxSyntaxDiagnostics(absPath, afterContent);

  const written = !options.dryRun && afterContent !== originalContent;
  if (written) {
    atomicWriteUtf8(absPath, afterContent);
  }

  return {
    ok: true,
    filePath: relPath,
    line: matched.line,
    column: matched.column,
    tagName: effectiveTagName,
    operation: options.operation.kind,
    before,
    after,
    written,
    syntaxDiagnosticsCount: 0,
    nextCachePreserved: true,
    beforeContent: originalContent,
    afterContent,
  };
}
