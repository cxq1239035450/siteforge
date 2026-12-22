/**
 * @file 参考页静态层叠计算
 * @description 不执行页面脚本，按桌面视口（1440×900）把抓取到的 CSS 规则匹配到 DOM 元素，
 * 依据 !important、行内样式、优先级、源顺序与继承得出关键元素的计算样式。只读取样式值，不读取页面文案。
 */
import { compile, is } from "css-select";
import type { HTMLElement } from "node-html-parser";
import matcher from "node-html-parser/dist/matcher";

type CompiledSelector = ReturnType<typeof compile<HTMLElement, HTMLElement>>;
// 该模块是 CommonJS，不同加载器下默认导入可能多包一层 { default }。
const adapter = (typeof (matcher as { isTag?: unknown }).isTag === "function"
  ? matcher : (matcher as unknown as { default: typeof matcher }).default) as never;

const VIEWPORT_WIDTH = 1440;
const VIEWPORT_HEIGHT = 900;
const ROOT_FONT_PX = 16;
const MAX_PARTS = 60_000;
const MAX_CANDIDATES = 4_000;

/** 计算样式中参与建站判断的属性组。 */
export type CascadeGroup =
  | "color" | "font" | "bg" | "bgimg" | "radius" | "border" | "shadow"
  | "text-align" | "display" | "visibility" | "position" | "opacity";

const INHERITED = new Set<CascadeGroup>(["color", "font", "text-align", "visibility"]);

const PROP_GROUPS: Record<string, CascadeGroup[]> = {
  color: ["color"],
  font: ["font"],
  "font-family": ["font"],
  background: ["bg", "bgimg"],
  "background-color": ["bg"],
  "background-image": ["bgimg"],
  "border-radius": ["radius"],
  "border-top-left-radius": ["radius"],
  border: ["border"],
  "border-top": ["border"],
  "border-width": ["border"],
  "border-top-width": ["border"],
  "border-style": ["border"],
  "border-top-style": ["border"],
  "box-shadow": ["shadow"],
  "text-align": ["text-align"],
  display: ["display"],
  visibility: ["visibility"],
  position: ["position"],
  opacity: ["opacity"],
};

interface Decl { prop: string; value: string; important: boolean }
interface RulePart { selector: string; specificity: number; order: number; decls: Decl[] }
interface Winner { value: string; rank: [number, number, number, number] }

/** 单个元素的计算结果；未设置的组表示沿用浏览器默认值。 */
export interface ComputedStyle {
  values: Partial<Record<CascadeGroup, string>>;
  vars: Map<string, string>;
  /** 自身或祖先 display:none / visibility:hidden / opacity:0 / hidden 属性。 */
  hidden: boolean;
  /** 自身或祖先被 display:none、hidden 属性或透明度移除，子元素无法再显示。 */
  removed: boolean;
}

/** 去除 CSS 注释，线性扫描避免未闭合注释回溯。 */
function stripComments(css: string): string {
  let out = "";
  let pos = 0;
  for (;;) {
    const start = css.indexOf("/*", pos);
    if (start < 0) return out + css.slice(pos);
    out += css.slice(pos, start);
    const end = css.indexOf("*/", start + 2);
    if (end < 0) return out;
    pos = end + 2;
  }
}

/** 把长度换算为像素，em/rem 按 16px。 */
function lengthPx(value: string, unit: string | undefined): number {
  return parseFloat(value) * (unit === "em" || unit === "rem" ? ROOT_FONT_PX : 1);
}

/** 比较视口尺寸与断点。 */
function compare(actual: number, op: string, limit: number): boolean {
  return op === ">=" ? actual >= limit : op === ">" ? actual > limit : op === "<=" ? actual <= limit : actual < limit;
}

/** 反转比较方向，用于「400px < width」写法。 */
const FLIP: Record<string, string> = { "<": ">", "<=": ">=", ">": "<", ">=": "<=" };

/** 判断单个媒体特性在 1440×900 桌面、浅色、精确指针环境下是否成立。 */
function featureMatches(feature: string): boolean {
  const f = feature.trim();
  const minmax = /^(min|max)-(?:device-)?(width|height)\s*:\s*([\d.]+)(px|em|rem)?$/.exec(f);
  if (minmax) {
    const actual = minmax[2] === "width" ? VIEWPORT_WIDTH : VIEWPORT_HEIGHT;
    const limit = lengthPx(minmax[3], minmax[4]);
    return minmax[1] === "min" ? actual >= limit : actual <= limit;
  }
  if (/\b(?:width|height)\b/.test(f) && /[<>]/.test(f)) {
    const actual = /\bheight\b/.test(f) ? VIEWPORT_HEIGHT : VIEWPORT_WIDTH;
    let ok = true;
    for (const m of f.matchAll(/(?:width|height)\s*(<=|>=|<|>)\s*([\d.]+)(px|em|rem)?/g)) ok &&= compare(actual, m[1], lengthPx(m[2], m[3]));
    for (const m of f.matchAll(/([\d.]+)(px|em|rem)?\s*(<=|>=|<|>)\s*(?:width|height)/g)) ok &&= compare(actual, FLIP[m[3]], lengthPx(m[1], m[2]));
    return ok;
  }
  if (/^prefers-color-scheme\s*:\s*dark/.test(f)) return false;
  if (/^prefers-reduced-motion\s*:\s*reduce/.test(f)) return false;
  if (/^prefers-contrast\s*:\s*(?:more|less|custom)/.test(f) || /^forced-colors\s*:\s*active/.test(f)) return false;
  if (/^orientation\s*:\s*portrait/.test(f)) return false;
  if (/^(?:any-)?hover\s*:\s*none/.test(f) || /^(?:any-)?pointer\s*:\s*(?:coarse|none)/.test(f)) return false;
  const dpr = /^(?:-webkit-)?min-(?:-moz-)?(?:device-pixel-ratio|resolution)\s*:\s*([\d.]+)(dppx|x|dpi)?/.exec(f);
  if (dpr) return (dpr[2] === "dpi" ? parseFloat(dpr[1]) / 96 : parseFloat(dpr[1])) <= 1;
  return true;
}

/** 评估 @media 条件；逗号表示「或」。 */
export function mediaMatches(query: string): boolean {
  return query.toLowerCase().split(",").some((raw) => {
    let q = raw.trim();
    const negate = q.startsWith("not ");
    q = q.replace(/^(?:not|only)\s+/, "");
    const type = /^([a-z-]+)/.exec(q)?.[1];
    let ok = !type || type === "and" || type === "screen" || type === "all";
    if (ok) for (const m of q.matchAll(/\(([^()]*)\)/g)) if (!featureMatches(m[1])) { ok = false; break; }
    return negate ? !ok : ok;
  });
}

/** 判断 at 规则块是否在桌面渲染时生效。 */
function atRuleActive(prelude: string): boolean {
  const name = /^@(?:-[a-z]+-)?([\w-]+)/.exec(prelude)?.[1] ?? "";
  if (name === "media") return mediaMatches(prelude.replace(/^@media\s*/i, ""));
  return ["supports", "layer", "container", "scope", "document"].includes(name);
}

/** 在顶层逗号处拆分选择器列表。 */
function splitList(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === "\\") i++;
    else if (c === "," && depth === 0) {
      out.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(selector.slice(start).trim());
  return out.filter(Boolean);
}

const STATEFUL = /::|:(?:hover|focus|focus-within|focus-visible|active|visited|target|checked|before|after|first-line|first-letter|placeholder|selection|autofill|-webkit-|-moz-|-ms-)/i;

/** 取复合选择器最右段，用于按 id、类、标签建立规则索引。 */
function rightmostCompound(part: string): string {
  let depth = 0;
  for (let i = part.length - 1; i >= 0; i--) {
    const c = part[i];
    if (c === ")" || c === "]") depth++;
    else if (c === "(" || c === "[") depth--;
    else if (depth === 0 && /[\s>+~]/.test(c) && part[i - 1] !== "\\") return part.slice(i + 1);
  }
  return part;
}

/** 去掉括号与属性选择器内部内容，便于统计简单选择器。 */
function flatten(compound: string): string {
  let out = "";
  let depth = 0;
  for (let i = 0; i < compound.length; i++) {
    const c = compound[i];
    if (c === "\\") {
      if (depth === 0) out += c + (compound[i + 1] ?? "");
      i++;
    } else if (c === "(" || c === "[") {
      if (depth === 0) out += c;
      depth++;
    } else if (c === ")" || c === "]") {
      depth--;
      if (depth === 0) out += c;
    } else if (depth === 0) out += c;
  }
  return out;
}

/** 反转 CSS 转义，得到 DOM 中真实的类名或 id。 */
function unescape(value: string): string {
  return value.replace(/\\([0-9a-fA-F]{1,6}\s?|.)/g, (_m, ch: string) =>
    /^[0-9a-fA-F]{1,6}\s?$/.test(ch) ? String.fromCodePoint(parseInt(ch, 16)) : ch);
}

/** 规则索引键：优先 id，其次第一个类名，再次标签，否则为通配。 */
function indexKey(part: string): string {
  const compound = flatten(rightmostCompound(part));
  const id = /#((?:\\.|[\w-])+)/.exec(compound);
  if (id) return "#" + unescape(id[1]);
  const cls = /\.((?:\\.|[\w-])+)/.exec(compound);
  if (cls) return "." + unescape(cls[1]);
  const tag = /^([a-zA-Z][\w-]*)/.exec(compound);
  return tag ? tag[1].toLowerCase() : "*";
}

/** 近似计算优先级：id×10000 + 类/属性/伪类×100 + 标签；:where() 内部不计。 */
function specificity(part: string): number {
  const flat = flatten(part.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, ""));
  const ids = (flat.match(/#(?:\\.|[\w-])+/g) ?? []).length;
  const classes = (flat.match(/\.(?:\\.|[\w-])+|\[|:(?!:)[\w-]+/g) ?? []).length;
  const tags = (flat.replace(/[#.:](?:\\.|[\w-])+|\[\]|\(\)/g, " ").match(/(?:^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length;
  return ids * 10_000 + classes * 100 + tags;
}

/** 解析一条声明，只保留建站判断需要的属性与自定义属性。 */
function parseDecl(text: string): Decl | null {
  const colon = text.indexOf(":");
  if (colon <= 0) return null;
  const prop = text.slice(0, colon).trim().toLowerCase();
  if (!prop.startsWith("--") && !PROP_GROUPS[prop]) return null;
  if (prop.startsWith("--") && !/^--[\w-]+$/.test(prop)) return null;
  let value = text.slice(colon + 1).trim();
  const important = /!\s*important\s*$/i.test(value);
  if (important) value = value.replace(/!\s*important\s*$/i, "").trim();
  return value ? { prop, value, important } : null;
}

/** 解析样式表，只保留桌面视口下生效的普通规则。 */
function parseStylesheet(source: string, out: RulePart[], order: { next: number }): void {
  const css = stripComments(source);
  type Frame = { kind: "at" | "rule" | "skip"; active: boolean; selector?: string; decls?: Decl[] };
  const stack: Frame[] = [];
  let segment = 0;
  const addDecl = (end: number) => {
    const top = stack[stack.length - 1];
    if (top?.kind !== "rule" || !top.active) return;
    const decl = parseDecl(css.slice(segment, end));
    if (decl) top.decls!.push(decl);
  };
  for (let i = 0; i < css.length && out.length < MAX_PARTS; i++) {
    const c = css[i];
    if (c === '"' || c === "'") {
      const j = css.indexOf(c, i + 1);
      i = j < 0 ? css.length : j;
    } else if (c === "(") {
      let depth = 1;
      let j = i + 1;
      for (; j < css.length && depth > 0; j++) {
        if (css[j] === "(") depth++;
        else if (css[j] === ")") depth--;
        else if (css[j] === "{" || css[j] === "}") break;
      }
      i = depth === 0 ? j - 1 : i;
    } else if (c === "{") {
      const prelude = css.slice(segment, i).trim();
      const parent = stack[stack.length - 1];
      const parentActive = parent ? parent.active : true;
      if (parent && parent.kind !== "at") stack.push({ kind: "skip", active: false });
      else if (prelude.startsWith("@")) stack.push({ kind: "at", active: parentActive && atRuleActive(prelude) });
      else stack.push({ kind: "rule", active: parentActive, selector: prelude, decls: [] });
      segment = i + 1;
    } else if (c === ";") {
      addDecl(i);
      segment = i + 1;
    } else if (c === "}") {
      addDecl(i);
      const top = stack.pop();
      if (top?.kind === "rule" && top.active && top.decls!.length) {
        const ruleOrder = order.next++;
        for (const part of splitList(top.selector!)) {
          if (part.length > 400 || STATEFUL.test(part)) continue;
          out.push({ selector: part, specificity: specificity(part), order: ruleOrder, decls: top.decls! });
        }
      }
      segment = i + 1;
    }
  }
}

/** 展开 var() 引用，最多四层，未定义时使用回退值。 */
function resolveVars(value: string, vars: Map<string, string>): string {
  let out = value;
  for (let depth = 0; depth < 4 && out.includes("var("); depth++) {
    out = out.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g, (_m, name: string, fallback?: string) =>
      vars.get(name) ?? fallback?.trim() ?? "");
  }
  return out;
}

/** 从 font 简写中取出字体族部分。 */
function fontFamilyFromShorthand(value: string): string | null {
  const m = /(?:^|\s)[\d.]+(?:px|em|rem|%|pt|vw|vh)(?:\s*\/\s*[\d.]+(?:px|em|rem|%)?)?\s+(.+)$/.exec(value);
  return m ? m[1].trim() : null;
}

/**
 * 参考页静态层叠器：为指定元素计算颜色、字体、背景、圆角、边框、阴影、对齐与可见性。
 * 规则按最右复合选择器建立索引，只对候选规则做精确匹配，单页耗时可控。
 */
export class StyleCascade {
  private readonly buckets = new Map<string, RulePart[]>();
  private readonly cache = new Map<HTMLElement, ComputedStyle>();
  private readonly compiled = new Map<string, CompiledSelector | null>();
  readonly ruleCount: number;

  constructor(cssTexts: string[]) {
    const parts: RulePart[] = [];
    const order = { next: 0 };
    for (const css of cssTexts) {
      if (parts.length >= MAX_PARTS) break;
      parseStylesheet(css, parts, order);
    }
    this.ruleCount = parts.length;
    for (const part of parts) {
      const key = indexKey(part.selector);
      const list = this.buckets.get(key);
      if (list) list.push(part);
      else this.buckets.set(key, [part]);
    }
  }

  /** 选择器是否命中元素；选择器只编译一次，不支持的选择器记为无效后跳过。 */
  private matches(el: HTMLElement, selector: string): boolean {
    let query = this.compiled.get(selector);
    if (query === undefined) {
      try {
        query = compile<HTMLElement, HTMLElement>(selector, { xmlMode: true, adapter });
      } catch {
        query = null;
      }
      this.compiled.set(selector, query);
    }
    if (!query) return false;
    try {
      return is(el, query, { xmlMode: true, adapter });
    } catch {
      this.compiled.set(selector, null);
      return false;
    }
  }

  /** 收集元素自身声明的胜出值（未展开 var）。 */
  private declared(el: HTMLElement): Map<string, Winner> {
    const winners = new Map<string, Winner>();
    const offer = (key: string, value: string, rank: Winner["rank"]) => {
      const current = winners.get(key);
      if (!current || greater(rank, current.rank)) winners.set(key, { value, rank });
    };
    const apply = (decl: Decl, inline: number, spec: number, order: number) => {
      const rank: Winner["rank"] = [decl.important ? 1 : 0, inline, spec, order];
      if (decl.prop.startsWith("--")) return offer(decl.prop, decl.value, rank);
      for (const group of PROP_GROUPS[decl.prop] ?? []) offer(`${group}|${decl.prop}`, decl.value, rank);
    };
    const keys = ["*", (el.rawTagName ?? "").toLowerCase()];
    if (el.id) keys.push("#" + el.id);
    for (const cls of el.classList.value) keys.push("." + cls);
    let checked = 0;
    for (const key of keys) {
      for (const part of this.buckets.get(key) ?? []) {
        if (++checked > MAX_CANDIDATES) break;
        if (!this.matches(el, part.selector)) continue;
        for (const decl of part.decls) apply(decl, 0, part.specificity, part.order);
      }
    }
    const style = el.rawAttrs.includes("style") ? el.getAttribute("style") : undefined;
    if (style) {
      for (const piece of style.split(";")) {
        const decl = parseDecl(piece);
        if (decl) apply(decl, 1, 0, Number.MAX_SAFE_INTEGER);
      }
    }
    return winners;
  }

  /** 计算元素样式，结果按元素缓存，祖先递归提供继承值与自定义属性。 */
  style(el: HTMLElement): ComputedStyle {
    const cached = this.cache.get(el);
    if (cached) return cached;
    const parentNode = el.parentNode as HTMLElement | null;
    const parent = parentNode && parentNode.rawTagName !== undefined && parentNode !== el ? this.style(parentNode) : null;
    const winners = this.declared(el);
    let vars = parent?.vars ?? new Map<string, string>();
    for (const [key, winner] of winners) {
      if (!key.startsWith("--")) continue;
      if (vars === parent?.vars) vars = new Map(vars);
      vars.set(key, winner.value.includes("var(") ? resolveVars(winner.value, vars) : winner.value);
    }
    const values: ComputedStyle["values"] = {};
    const groupWinners = new Map<CascadeGroup, { prop: string; winner: Winner }>();
    for (const [key, winner] of winners) {
      if (key.startsWith("--")) continue;
      const [group, prop] = key.split("|") as [CascadeGroup, string];
      const current = groupWinners.get(group);
      if (!current || greater(winner.rank, current.winner.rank)) groupWinners.set(group, { prop, winner });
    }
    for (const [group, { prop, winner }] of groupWinners) {
      let value = winner.value.includes("var(") ? resolveVars(winner.value, vars) : winner.value;
      if (group === "font" && prop === "font") value = fontFamilyFromShorthand(value) ?? "";
      if (group === "bgimg" && prop === "background") value = /url\(|gradient\(/i.test(value) ? value : "none";
      if (group === "border") value = `${prop}:${value}`;
      value = value.trim();
      if (!value || /^(?:inherit|unset)$/i.test(value)) continue;
      if (/^(?:initial|revert|revert-layer)$/i.test(value)) {
        if (!INHERITED.has(group)) continue;
        values[group] = "";
        continue;
      }
      values[group] = value;
    }
    // 自定义元素（Web Components）常在脚本升级前用 visibility/opacity 防闪烁，浏览器中升级后即可见。
    if (el.rawTagName?.includes("-")) {
      if (values.visibility === "hidden") delete values.visibility;
      delete values.opacity;
    }
    if (parent) for (const group of INHERITED) if (values[group] === undefined && parent.values[group]) values[group] = parent.values[group];
    // display:none、hidden 属性与透明度会遮住整棵子树；visibility 可被子元素重新设为 visible，按继承值判断。
    const removed = (parent?.removed ?? false) || el.hasAttribute("hidden") || values.display === "none" ||
      (values.opacity !== undefined && parseFloat(values.opacity) <= 0.05);
    const hidden = removed || values.visibility === "hidden" || values.visibility === "collapse";
    const result: ComputedStyle = { values, vars, hidden, removed };
    this.cache.set(el, result);
    return result;
  }
}

/** 按 [important, inline, 优先级, 顺序] 逐位比较。 */
function greater(a: Winner["rank"], b: Winner["rank"]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** 解析边框组的胜出声明，判断顶部边框是否可见。 */
export function borderVisible(value: string | undefined): boolean {
  if (!value) return false;
  const [prop, raw = ""] = value.split(/:(.*)/s);
  const v = raw.trim().toLowerCase();
  if (/(?:^|\s)(?:none|hidden)(?:\s|$)/.test(v) && !/(?:solid|dashed|dotted|double)/.test(v)) return false;
  if (prop === "border-style" || prop === "border-top-style") return /solid|dashed|dotted|double|groove|ridge|inset|outset/.test(v);
  if (/transparent|rgba\([^)]*,\s*0\)/.test(v)) return false;
  const width = /(\d*\.?\d+)(px|em|rem)?/.exec(v.replace(/#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)/g, ""));
  if (/thin|medium|thick/.test(v)) return prop !== "border-width" && prop !== "border-top-width" ? /solid|dashed|dotted|double/.test(v) : true;
  if (!width || parseFloat(width[1]) <= 0) return false;
  return prop === "border-width" || prop === "border-top-width" || /solid|dashed|dotted|double|groove|ridge|inset|outset/.test(v);
}
