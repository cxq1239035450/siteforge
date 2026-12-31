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

export interface LabelPoint {
  text: string;
  x: number;
  y: number;
}

export interface ImageRectEntry<T> {
  id: T;
  rect: Rect;
}

export type ProximityMatchZone = "inside" | "below" | "right" | "top-left" | "above";

export interface ProximityAssignOptions {
  /** 是否对矩形外部的标签启用方向性空间邻近匹配（默认 true）。 */
  enableProximity?: boolean;
  /** 多个候选竞争时，次优与最优加权得分的最小分离倍数，低于该值视为歧义不予分配（默认 1.18）。 */
  ambiguityRatio?: number;
}

export interface DetailedLabelAssignment<T> {
  imageId: T;
  label: string;
  zone: ProximityMatchZone;
  score: number;
}

interface NormalizedImageBox<T> {
  id: T;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  w: number;
  h: number;
  nearestBelowGap?: number;
  nearestRightGap?: number;
  nearestAboveGap?: number;
  nearestLeftGap?: number;
}

/** 归一化矩形坐标并计算网格内相邻图片的最小间距，用于自适应邻近匹配阈值。 */
function buildNormalizedBoxes<T>(images: Array<ImageRectEntry<T>>): Array<NormalizedImageBox<T>> {
  const boxes: Array<NormalizedImageBox<T>> = images.map((img) => {
    const x0 = Math.min(img.rect[0], img.rect[2]);
    const x1 = Math.max(img.rect[0], img.rect[2]);
    const y0 = Math.min(img.rect[1], img.rect[3]);
    const y1 = Math.max(img.rect[1], img.rect[3]);
    return {
      id: img.id,
      x0,
      y0,
      x1,
      y1,
      w: Math.max(1, x1 - x0),
      h: Math.max(1, y1 - y0),
    };
  });

  const minOverlapRatio = 0.25;
  for (let i = 0; i < boxes.length; i += 1) {
    const a = boxes[i];
    for (let j = 0; j < boxes.length; j += 1) {
      if (i === j) continue;
      const b = boxes[j];
      const overlapX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const overlapY = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      const minW = Math.min(a.w, b.w);
      const minH = Math.min(a.h, b.h);

      // PDF 坐标系 Y 向上递增：b 在 a 下方时 a.y0 > b.y1
      if (overlapX >= minW * minOverlapRatio) {
        const belowGap = a.y0 - b.y1;
        if (belowGap > 0 && (a.nearestBelowGap === undefined || belowGap < a.nearestBelowGap)) {
          a.nearestBelowGap = belowGap;
        }
        const aboveGap = b.y0 - a.y1;
        if (aboveGap > 0 && (a.nearestAboveGap === undefined || aboveGap < a.nearestAboveGap)) {
          a.nearestAboveGap = aboveGap;
        }
      }
      if (overlapY >= minH * minOverlapRatio) {
        const rightGap = b.x0 - a.x1;
        if (rightGap > 0 && (a.nearestRightGap === undefined || rightGap < a.nearestRightGap)) {
          a.nearestRightGap = rightGap;
        }
        const leftGap = a.x0 - b.x1;
        if (leftGap > 0 && (a.nearestLeftGap === undefined || leftGap < a.nearestLeftGap)) {
          a.nearestLeftGap = leftGap;
        }
      }
    }
  }
  return boxes;
}

/**
 * 计算外部标签相对单张图片的方向性空间邻近得分（越小越优）。
 * 优先级：正下方（标准画册图注）> 右侧（左图右表）> 左上角/正上方（角标/标题），超出自适应阈值返回 null。
 */
function scoreDirectionalProximity<T>(
  label: LabelPoint,
  box: NormalizedImageBox<T>,
): { zone: Exclude<ProximityMatchZone, "inside">; score: number } | null {
  const { x0, y0, x1, y1, w, h } = box;
  const maxBelowDist = Math.min(
    Math.max(h * 0.72, 64),
    box.nearestBelowGap !== undefined ? Math.max(box.nearestBelowGap * 0.78, 18) : Math.max(h * 0.9, 120),
  );
  const maxRightDist = Math.min(
    Math.max(w * 0.9, 96),
    box.nearestRightGap !== undefined ? Math.max(box.nearestRightGap * 0.78, 18) : Math.max(w * 1.15, 168),
  );
  const maxAboveDist = Math.min(
    Math.max(h * 0.55, 52),
    box.nearestAboveGap !== undefined ? Math.max(box.nearestAboveGap * 0.68, 16) : Math.max(h * 0.7, 90),
  );
  const maxLeftDist = Math.min(
    Math.max(w * 0.45, 52),
    box.nearestLeftGap !== undefined ? Math.max(box.nearestLeftGap * 0.65, 16) : Math.max(w * 0.55, 76),
  );

  // 1. 正下方（最高外部优先级，系数 1.0）
  if (label.y < y0) {
    const dy = y0 - label.y;
    const xPad = Math.max(w * 0.22, 24);
    if (dy <= maxBelowDist && label.x >= x0 - xPad && label.x <= x1 + xPad) {
      const dxOut = Math.max(0, x0 - label.x, label.x - x1);
      const centerOffset = Math.abs(label.x - (x0 + x1) / 2) / Math.max(w, 1);
      const score = (dy / Math.max(h, 40) + (dxOut / Math.max(w, 40)) * 1.6 + centerOffset * 0.14) * 1.0;
      return { zone: "below", score };
    }
  }

  // 2. 右侧（第二外部优先级，系数 1.15）
  if (label.x > x1) {
    const dx = label.x - x1;
    const yPad = Math.max(h * 0.2, 20);
    if (dx <= maxRightDist && label.y >= y0 - yPad && label.y <= y1 + yPad) {
      const dyOut = Math.max(0, y0 - label.y, label.y - y1);
      const verticalOffset = Math.abs(label.y - (y0 + y1) / 2) / Math.max(h, 1);
      const score = (dx / Math.max(w, 40) + (dyOut / Math.max(h, 40)) * 1.6 + verticalOffset * 0.14) * 1.15;
      return { zone: "right", score };
    }
  }

  // 3a. 正上方或左上角上方（第三外部优先级，左上偏置 1.30，普通正上方 1.40）
  if (label.y > y1) {
    const dy = label.y - y1;
    const leftPad = Math.max(w * 0.28, 28);
    const rightPad = Math.max(w * 0.18, 20);
    if (dy <= maxAboveDist && label.x >= x0 - leftPad && label.x <= x1 + rightPad) {
      const dxOut = Math.max(0, x0 - label.x, label.x - x1);
      const isTopLeft = label.x <= x0 + w * 0.55;
      const mult = isTopLeft ? 1.3 : 1.4;
      const leftBias = Math.max(0, label.x - x0) / Math.max(w, 1);
      const score = (dy / Math.max(h, 40) + (dxOut / Math.max(w, 40)) * 1.6 + leftBias * 0.12) * mult;
      return { zone: isTopLeft ? "top-left" : "above", score };
    }
  }

  // 3b. 紧邻左上角左侧（角标贴在图左上边缘外侧）
  if (label.x < x0) {
    const dx = x0 - label.x;
    const topBandMin = y0 + h * 0.45;
    const topBandMax = y1 + Math.max(h * 0.25, 28);
    if (dx <= maxLeftDist && label.y >= topBandMin && label.y <= topBandMax) {
      const dyCorner = Math.abs(label.y - y1) / Math.max(h, 40);
      const score = (dx / Math.max(w, 40) + dyCorner * 0.65) * 1.35;
      return { zone: "top-left", score };
    }
  }

  return null;
}

/**
 * 标注与图片空间定位匹配（含方向区域与置信得分）：
 * 第一阶段优先执行矩形内精确命中与重叠排除法，矩形内仍存在歧义的标签绝不降级误配；
 * 第二阶段对位于图片矩形外部的标注执行方向性空间邻近匹配（正下方 > 右侧 > 左上/上方），适配多款画册网格排版。
 */
export function assignLabelsToImagesDetailed<T>(
  labels: Array<LabelPoint>,
  images: Array<ImageRectEntry<T>>,
  options?: ProximityAssignOptions,
): Array<DetailedLabelAssignment<T>> {
  if (!labels.length || !images.length) return [];
  const enableProximity = options?.enableProximity ?? true;
  const ambiguityRatio = Math.max(1.01, options?.ambiguityRatio ?? 1.18);
  const boxes = buildNormalizedBoxes(images);

  const inside = (b: NormalizedImageBox<T>, x: number, y: number) =>
    x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;

  // Pass 1：矩形内部严格命中 + 重叠图片迭代排除
  const insideCandidates = labels.map((label) =>
    boxes.filter((box) => inside(box, label.x, label.y)).map((box) => box.id),
  );
  const assignedImageToLabel = new Map<T, { labelIdx: number; zone: ProximityMatchZone; score: number }>();
  const usedLabelIndices = new Set<number>();

  let progress = true;
  while (progress) {
    progress = false;
    insideCandidates.forEach((list, index) => {
      if (usedLabelIndices.has(index)) return;
      const open = list.filter((id) => !assignedImageToLabel.has(id));
      if (open.length === 1) {
        assignedImageToLabel.set(open[0], { labelIdx: index, zone: "inside", score: 0 });
        usedLabelIndices.add(index);
        progress = true;
      }
    });
  }

  // Pass 2：仅针对完全落在所有图片矩形外部的未分配标注，执行自适应方向性空间邻近匹配
  if (enableProximity) {
    const externalLabelIndices = labels
      .map((_, idx) => idx)
      .filter((idx) => !usedLabelIndices.has(idx) && insideCandidates[idx].length === 0);

    interface ProximityEdge {
      labelIdx: number;
      imageId: T;
      zone: Exclude<ProximityMatchZone, "inside">;
      score: number;
    }

    const allEdges: ProximityEdge[] = [];
    for (const labelIdx of externalLabelIndices) {
      const label = labels[labelIdx];
      for (const box of boxes) {
        if (assignedImageToLabel.has(box.id)) continue;
        const scored = scoreDirectionalProximity(label, box);
        if (scored) {
          allEdges.push({
            labelIdx,
            imageId: box.id,
            zone: scored.zone,
            score: scored.score,
          });
        }
      }
    }

    let proxProgress = true;
    while (proxProgress) {
      proxProgress = false;
      const activeEdges = allEdges.filter(
        (e) => !usedLabelIndices.has(e.labelIdx) && !assignedImageToLabel.has(e.imageId),
      );
      if (!activeEdges.length) break;

      const byLabel = new Map<number, ProximityEdge[]>();
      const byImage = new Map<T, ProximityEdge[]>();
      for (const edge of activeEdges) {
        const lList = byLabel.get(edge.labelIdx);
        if (lList) lList.push(edge);
        else byLabel.set(edge.labelIdx, [edge]);

        const iList = byImage.get(edge.imageId);
        if (iList) iList.push(edge);
        else byImage.set(edge.imageId, [edge]);
      }

      for (const list of byLabel.values()) list.sort((a, b) => a.score - b.score);
      for (const list of byImage.values()) list.sort((a, b) => a.score - b.score);

      let chosen: ProximityEdge | null = null;
      for (const list of byLabel.values()) {
        const best = list[0];
        const secondForLabel = list[1];
        if (secondForLabel && secondForLabel.score < Math.max(best.score, 1e-4) * ambiguityRatio) {
          continue;
        }
        const competingForImage = byImage.get(best.imageId) ?? [];
        const bestForImage = competingForImage[0];
        if (!bestForImage || bestForImage.labelIdx !== best.labelIdx) {
          continue;
        }
        const secondForImage = competingForImage[1];
        if (secondForImage && secondForImage.score < Math.max(best.score, 1e-4) * ambiguityRatio) {
          continue;
        }
        if (!chosen || best.score < chosen.score) {
          chosen = best;
        }
      }

      if (chosen) {
        assignedImageToLabel.set(chosen.imageId, {
          labelIdx: chosen.labelIdx,
          zone: chosen.zone,
          score: Math.round(chosen.score * 1000) / 1000,
        });
        usedLabelIndices.add(chosen.labelIdx);
        proxProgress = true;
      }
    }
  }

  // 同一标注文本若落到多张不同图片上，一律放弃以保持 1:1 唯一性
  const byText = new Map<string, Set<T>>();
  for (const [id, entry] of assignedImageToLabel) {
    const text = labels[entry.labelIdx].text;
    const set = byText.get(text) ?? new Set<T>();
    set.add(id);
    byText.set(text, set);
  }

  const out: Array<DetailedLabelAssignment<T>> = [];
  for (const [id, entry] of assignedImageToLabel) {
    const text = labels[entry.labelIdx].text;
    if (byText.get(text)?.size === 1) {
      out.push({
        imageId: id,
        label: text,
        zone: entry.zone,
        score: entry.score,
      });
    }
  }
  return out;
}

/** 标注与图片一一对应：优先矩形内命中与排除法，矩形外部采用方向性空间邻近匹配（正下方 > 右侧 > 左上/上方），歧义或一对多一律放弃。 */
export function assignLabelsToImages<T>(
  labels: Array<LabelPoint>,
  images: Array<ImageRectEntry<T>>,
  options?: ProximityAssignOptions,
): Map<T, string> {
  const detailed = assignLabelsToImagesDetailed(labels, images, options);
  const result = new Map<T, string>();
  for (const item of detailed) {
    result.set(item.imageId, item.label);
  }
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
