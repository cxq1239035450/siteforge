/**
 * @file PDF 版面定位：按文字层坐标与页面内容流中的图片摆放位置，判断款号等标注属于哪张图。
 * 只处理页面内容流直接绘制的图片（q/Q、cm、Do），表单 XObject 内的嵌套图片与压缩对象流中的页面不参与定位。
 */
import { inflateSync } from "node:zlib";

type Matrix = [number, number, number, number, number, number];
export type Rect = [number, number, number, number];

export interface ImagePlacement {
  name: string;
  rect: Rect;
}

export interface PdfImageLabel {
  page: number;
  objectId: number;
  label: string;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

/** 把单位正方形经当前变换矩阵映射为页面坐标下的外接矩形。 */
function unitRect(m: Matrix): Rect {
  const xs = [0, 1].flatMap((u) => [0, 1].map((v) => u * m[0] + v * m[2] + m[4]));
  const ys = [0, 1].flatMap((u) => [0, 1].map((v) => u * m[1] + v * m[3] + m[5]));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** 解析页面内容流，返回每次 Do 绘制的 XObject 名称与所在矩形；字符串与内嵌图片数据会被跳过。 */
export function parseImagePlacements(content: string): ImagePlacement[] {
  const out: ImagePlacement[] = [];
  const stack: Matrix[] = [];
  let ctm: Matrix = IDENTITY;
  const operands: string[] = [];
  let i = 0;
  const n = content.length;
  while (i < n) {
    const ch = content[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "%") { while (i < n && content[i] !== "\n" && content[i] !== "\r") i++; continue; }
    if (ch === "(") {
      let depth = 0;
      for (; i < n; i++) {
        if (content[i] === "\\") { i++; continue; }
        if (content[i] === "(") depth++;
        else if (content[i] === ")" && --depth === 0) { i++; break; }
      }
      operands.length = 0;
      continue;
    }
    if (ch === "<" && content[i + 1] !== "<") { i = content.indexOf(">", i) + 1 || n; operands.length = 0; continue; }
    if (ch === "[" || ch === "]" || ch === "{" || ch === "}" || (ch === "<" || ch === ">")) { i += ch === "<" || ch === ">" ? 2 : 1; continue; }
    const match = /^\/?[^\s()<>[\]{}/%]+|^\//.exec(content.slice(i, i + 256));
    const token = match ? match[0] : ch;
    i += token.length;
    if (token === "BI") {
      const id = content.indexOf("ID", i);
      const end = id < 0 ? -1 : content.slice(id + 2).search(/\sEI(?=\s|$)/);
      i = id < 0 || end < 0 ? n : id + 2 + end + 3;
      operands.length = 0;
      continue;
    }
    if (token.startsWith("/") || /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) { operands.push(token); continue; }
    if (token === "q") stack.push(ctm);
    else if (token === "Q") ctm = stack.pop() ?? IDENTITY;
    else if (token === "cm" && operands.length >= 6) {
      const m = operands.slice(-6).map(Number) as Matrix;
      if (m.every(Number.isFinite)) ctm = multiply(m, ctm);
    } else if (token === "Do" && operands.length && operands.at(-1)!.startsWith("/")) {
      out.push({ name: operands.at(-1)!.slice(1), rect: unitRect(ctm) });
    }
    operands.length = 0;
  }
  return out;
}

/** 标注与图片一一对应：标注中心只落在一张图内即确定，再逐轮排除已占用的图；仍有歧义或同一标注落到多张图的一律放弃。 */
export function assignLabelsToImages<T>(
  labels: Array<{ text: string; x: number; y: number }>,
  images: Array<{ id: T; rect: Rect }>,
): Map<T, string> {
  const inside = (r: Rect, x: number, y: number) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
  const candidates = labels.map((label) => images.filter((img) => inside(img.rect, label.x, label.y)).map((img) => img.id));
  const assigned = new Map<T, number>();
  let progress = true;
  while (progress) {
    progress = false;
    candidates.forEach((list, index) => {
      if ([...assigned.values()].includes(index)) return;
      const open = list.filter((id) => !assigned.has(id));
      if (open.length === 1) {
        assigned.set(open[0], index);
        progress = true;
      }
    });
  }
  const byText = new Map<string, Set<T>>();
  for (const [id, index] of assigned) byText.set(labels[index].text, (byText.get(labels[index].text) ?? new Set()).add(id));
  const result = new Map<T, string>();
  for (const [id, index] of assigned) if (byText.get(labels[index].text)!.size === 1) result.set(id, labels[index].text);
  return result;
}

/** 取对象号对应的字典与流数据；有增量更新时以最后一次定义为准。 */
function readObject(buf: Buffer, latin1: string, id: number): { dict: string; stream?: Buffer } | null {
  const re = new RegExp(`(?<![0-9])${id}\\s+0\\s+obj\\b`, "g");
  let at = -1;
  for (const m of latin1.matchAll(re)) at = m.index!;
  if (at < 0) return null;
  const end = latin1.indexOf("endobj", at);
  const body = latin1.slice(at, end < 0 ? undefined : end);
  const streamAt = body.search(/\bstream\r?\n/);
  if (streamAt < 0) return { dict: body };
  let start = at + streamAt + 6;
  if (buf[start] === 0x0d) start++;
  if (buf[start] === 0x0a) start++;
  const stop = latin1.indexOf("endstream", start);
  if (stop < 0) return { dict: body.slice(0, streamAt) };
  return { dict: body.slice(0, streamAt), stream: buf.subarray(start, stop) };
}

/** 取出字典中某个键的值：内联 << >> 字典，或解析间接引用后的字典。 */
function resolveDict(buf: Buffer, latin1: string, dict: string, key: string): string {
  const at = dict.search(new RegExp(`/${key}(?![A-Za-z0-9])`));
  if (at < 0) return "";
  const rest = dict.slice(at + key.length + 1).trimStart();
  const ref = /^(\d+)\s+0\s+R/.exec(rest);
  if (ref) return readObject(buf, latin1, Number(ref[1]))?.dict ?? "";
  if (!rest.startsWith("<<")) return "";
  let depth = 0;
  for (let i = 0; i < rest.length - 1; i++) {
    if (rest.startsWith("<<", i)) { depth++; i++; } else if (rest.startsWith(">>", i)) {
      depth--;
      i++;
      if (depth === 0) return rest.slice(0, i + 1);
    }
  }
  return "";
}

/** 页面内容流（单个或数组），仅支持未压缩或 FlateDecode。 */
function pageContent(buf: Buffer, latin1: string, pageDict: string): string {
  const m = /\/Contents\s*(\[[^\]]*\]|\d+\s+0\s+R)/.exec(pageDict);
  if (!m) return "";
  const ids = [...m[1].matchAll(/(\d+)\s+0\s+R/g)].map((r) => Number(r[1]));
  return ids.map((id) => {
    const obj = readObject(buf, latin1, id);
    if (!obj?.stream) return "";
    if (!/\/Filter/.test(obj.dict)) return obj.stream.toString("latin1");
    if (!/\/Filter\s*(?:\[\s*)?\/FlateDecode\s*\]?/.test(obj.dict)) return "";
    try {
      return inflateSync(obj.stream).toString("latin1");
    } catch {
      return "";
    }
  }).join("\n");
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 在 PDF 中定位每个标注（如款号）所属的图片对象；无法唯一确定的标注不返回。 */
export async function labelPdfImages(buffer: Buffer, labels: string[]): Promise<PdfImageLabel[]> {
  const wanted = [...new Set(labels.map((l) => l.trim()).filter(Boolean))];
  if (!wanted.length) return [];
  const { getDocumentProxy } = await import("unpdf");
  const doc = await getDocumentProxy(new Uint8Array(buffer));
  const latin1 = buffer.toString("latin1");
  const patterns = wanted.map((label) => ({ label, re: new RegExp(`(?<![A-Za-z0-9])${escapeRe(label)}(?![A-Za-z0-9])`, "i") }));
  const out: PdfImageLabel[] = [];
  for (let page = 1; page <= doc.numPages; page++) {
    const proxy = await doc.getPage(page);
    const text = await proxy.getTextContent();
    const hits: Array<{ text: string; x: number; y: number }> = [];
    for (const item of text.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const hit = patterns.find((p) => p.re.test(item.str));
      if (hit) hits.push({ text: hit.label, x: item.transform[4] + item.width / 2, y: item.transform[5] + item.height / 2 });
    }
    if (!hits.length) continue;
    const pageObj = readObject(buffer, latin1, proxy.ref?.num ?? -1);
    if (!pageObj) continue;
    const xobjects = resolveDict(buffer, latin1, resolveDict(buffer, latin1, pageObj.dict, "Resources"), "XObject");
    const refs = new Map([...xobjects.matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+0\s+R/g)].map((m) => [m[1], Number(m[2])]));
    const images = parseImagePlacements(pageContent(buffer, latin1, pageObj.dict))
      .filter((p) => refs.has(p.name))
      .map((p) => ({ id: refs.get(p.name)!, rect: p.rect }));
    for (const [objectId, label] of assignLabelsToImages(hits, images)) out.push({ page, objectId, label });
  }
  return out;
}
