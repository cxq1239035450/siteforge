/**
 * @file Benchmark 公共模块
 * @description 提供离线基准语料加载、路由采样（覆盖 product-detail / category / about / contact）、
 * 合成离线 PNG 媒体物化、OKLCH 色彩空间距离、跨站结构多样性门禁以及 WCAG 2.1 AA / axe-core 探针工具。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import {
  EnterpriseDossierSchema,
  type CompiledTenantSite,
  type DesignTokens,
  type EnterpriseDossier,
  type PageType,
  type TemplateBlueprint,
} from "../../packages/contracts/src/index";
import { resolveStorefrontTheme } from "../../packages/generator/src/index";
import { parseColor, type Rgba } from "./color.ts";

export interface BenchOracle {
  ok: boolean;
  title?: string;
  bodyColor: string;
  bodyFont: string;
  headings: string[];
  paras: string[];
  header: {
    bg: string;
    effectiveBg: string | null;
    color: string;
    linkColor: string | null;
    position: string;
  } | null;
  ctaBgs: [string, number][];
  linkColors: [string, number][];
  nav: string[];
  sections: { headline: string; h: number; top: number; img: boolean }[];
  buttonRadii: number[];
  cardStyles: { shadow: boolean; border: boolean; radius: number }[];
  hero: { wideMedia: boolean; sideMedia: boolean; centered: boolean; hasHeadline: boolean } | null;
}

export interface OfflineCorpusEntry {
  id: string;
  label: string;
  industry: string;
  subVertical?: string;
  url: string;
  dossierPath: string;
  designTokenOverrides?: Partial<DesignTokens>;
  referenceHtml: string;
  referenceCss: string;
  oracle: BenchOracle;
}

export interface OfflineCorpusManifest {
  version: number;
  description: string;
  sites: OfflineCorpusEntry[];
}

export interface LoadedBenchSource {
  id: string;
  label: string;
  url: string;
  sourceMode: "snapshots" | "offline-corpus";
  crawledOk: boolean;
  finalUrl: string;
  html: string;
  cssTexts: string[];
  oracle: BenchOracle | null;
  dossier: EnterpriseDossier;
  designTokenOverrides?: Partial<DesignTokens>;
}

export interface SelectedBenchRoute {
  route: string;
  pageType: PageType | "nav-extra";
}

export interface OklchColor {
  L: number;
  C: number;
  h: number;
  a: number;
  b: number;
}

export interface OklchDelta {
  distance: number;
  dL: number;
  dC: number;
  dH: number;
}

export interface RuntimeHomeVisualSignature {
  primaryColor: string | null;
  accentColor: string | null;
  headerBg: string | null;
  heroVariant: string | null;
  headerStyle: string | null;
  cardStyle: string | null;
  radius: string | null;
  sectionSignatures: string[];
}

export interface DiversitySiteInput {
  id: string;
  primaryColor: string;
  accentColor?: string;
  headerStyle: string;
  heroVariant: string;
  cardStyle: string;
  radius: string;
  homeSections: string[];
  source: "runtime-dom" | "compiled-manifest";
}

export interface DiversityThresholds {
  minOklchDistance: number;
  hardDuplicateOklchDistance: number;
  minSignatureDistance: number;
  hardDuplicateSignatureDistance: number;
  maxPenaltyPoints: number;
}

export interface DiversityPairResult {
  siteA: string;
  siteB: string;
  oklchDistance: number;
  sectionEditDistance: number;
  signatureDistance: number;
  similarColor: boolean;
  similarLayout: boolean;
  alert: boolean;
  reason?: string;
}

export interface CrossSiteDiversityReport {
  applicable: boolean;
  siteCount: number;
  pairCount: number;
  minOklchDistance: number;
  avgOklchDistance: number;
  minSectionEditDistance: number;
  avgSectionEditDistance: number;
  minSignatureDistance: number;
  avgSignatureDistance: number;
  uniquePrimaryClusters: number;
  uniqueHeroVariants: number;
  score: number;
  penaltyPoints: number;
  alerts: string[];
  pairs: DiversityPairResult[];
  sites: DiversitySiteInput[];
}

export interface AxeViolationSummary {
  id: string;
  impact: "critical" | "serious" | "moderate" | "minor" | "unknown";
  description: string;
  helpUrl: string;
  nodes: number;
  targets: string[];
}

export interface WcagAuditSummary {
  engine: "axe-core" | "dom-fallback";
  wcagLevel: "2.1-AA";
  passed: number;
  total: number;
  failed: string[];
  criticalCount: number;
  seriousCount: number;
  moderateCount: number;
  minorCount: number;
  violations: AxeViolationSummary[];
}

export const DEFAULT_DIVERSITY_THRESHOLDS: DiversityThresholds = {
  minOklchDistance: 0.08,
  hardDuplicateOklchDistance: 0.04,
  minSignatureDistance: 0.3,
  hardDuplicateSignatureDistance: 0.15,
  maxPenaltyPoints: 50,
};

/** 判断当前模块是否作为 CLI 主入口直接执行，避免在 Vitest 导入时触发副作用。 */
export function isMainModule(metaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return resolve(entry).toLowerCase() === resolve(fileURLToPath(metaUrl)).toLowerCase();
}

/** 定位离线基准语料目录（tools/bench/corpus）。 */
export function resolveOfflineCorpusDir(root: string): string {
  return join(root, "tools", "bench", "corpus");
}

/** 读取并校验离线基准语料清单 tools/bench/corpus/sites.json。 */
export function loadOfflineCorpusManifest(root: string): OfflineCorpusManifest {
  const manifestPath = join(resolveOfflineCorpusDir(root), "sites.json");
  if (!existsSync(manifestPath)) {
    throw new Error(`缺少离线基准语料清单：${manifestPath}`);
  }
  const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as OfflineCorpusManifest;
  if (!Array.isArray(parsed.sites) || parsed.sites.length === 0) {
    throw new Error(`离线基准语料清单为空：${manifestPath}`);
  }
  return parsed;
}

/** 读取单个离线基准语料档案并严格通过 EnterpriseDossierSchema 校验。 */
export function loadCorpusDossier(root: string, entry: OfflineCorpusEntry): EnterpriseDossier {
  const dossierFile = join(resolveOfflineCorpusDir(root), entry.dossierPath);
  if (!existsSync(dossierFile)) {
    throw new Error(`缺少离线语料档案：${dossierFile}`);
  }
  const raw = JSON.parse(readFileSync(dossierFile, "utf8")) as unknown;
  return EnterpriseDossierSchema.parse(raw);
}

/** 按优先级回退解析默认示例档案（兼容工作区、测试夹具与离线语料）。 */
export function resolveFallbackDossier(root: string): EnterpriseDossier {
  const candidates = [
    join(root, "workspaces", "demo-industrial", "dossier", "dossier.json"),
    join(root, "tests", "fixtures", "workspaces", "demo-industrial", "dossier", "dossier.json"),
    join(resolveOfflineCorpusDir(root), "industrial-valve", "dossier.json"),
  ];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    return EnterpriseDossierSchema.parse(JSON.parse(readFileSync(candidate, "utf8")) as unknown);
  }
  throw new Error("未找到可用的默认基准企业档案。");
}

/**
 * 加载评测站源列表：若 bench/sites.json 存在且至少有一个已采集快照则优先走快照模式，
 * 否则自动无报错降级至 tools/bench/corpus/ 4 行业脱敏离线基准语料。
 */
export function loadBenchmarkSources(
  root: string,
  options: { only?: readonly string[]; forceOffline?: boolean } = {}
): { mode: "snapshots" | "offline-corpus"; sources: LoadedBenchSource[] } {
  const only = options.only ?? [];
  const sitesFile = join(root, "bench", "sites.json");
  const snapDir = join(root, "bench", "snapshots");

  if (!options.forceOffline && existsSync(sitesFile)) {
    const rawSites = (JSON.parse(readFileSync(sitesFile, "utf8")) as {
      sites: Array<{ id: string; url: string; label?: string }>;
    }).sites.filter((s) => !only.length || only.includes(s.id));

    const hasAnySnapshot = rawSites.some((s) =>
      existsSync(join(snapDir, s.id, "meta.json"))
    );

    if (hasAnySnapshot) {
      const fallbackDossier = resolveFallbackDossier(root);
      const sources: LoadedBenchSource[] = rawSites.map((s) => {
        const dir = join(snapDir, s.id);
        const metaPath = join(dir, "meta.json");
        const meta = existsSync(metaPath)
          ? (JSON.parse(readFileSync(metaPath, "utf8")) as { ok: boolean; finalUrl?: string })
          : { ok: false };
        const oraclePath = join(dir, "oracle.json");
        const oracle = existsSync(oraclePath)
          ? (JSON.parse(readFileSync(oraclePath, "utf8")) as BenchOracle)
          : null;
        const html = meta.ok && existsSync(join(dir, "page.html"))
          ? readFileSync(join(dir, "page.html"), "utf8")
          : "";
        const cssTexts = meta.ok && existsSync(join(dir, "styles.json"))
          ? (JSON.parse(readFileSync(join(dir, "styles.json"), "utf8")) as { texts?: string[] }).texts ?? []
          : [];
        return {
          id: s.id,
          label: s.label ?? s.id,
          url: s.url,
          sourceMode: "snapshots",
          crawledOk: Boolean(meta.ok),
          finalUrl: meta.finalUrl ?? s.url,
          html,
          cssTexts,
          oracle,
          dossier: fallbackDossier,
        };
      });
      return { mode: "snapshots", sources };
    }
  }

  const manifest = loadOfflineCorpusManifest(root);
  const filtered = manifest.sites.filter((s) => !only.length || only.includes(s.id));
  const sources: LoadedBenchSource[] = filtered.map((entry) => ({
    id: entry.id,
    label: entry.label,
    url: entry.url,
    sourceMode: "offline-corpus",
    crawledOk: true,
    finalUrl: entry.url,
    html: entry.referenceHtml,
    cssTexts: [entry.referenceCss],
    oracle: entry.oracle,
    dossier: loadCorpusDossier(root, entry),
    designTokenOverrides: entry.designTokenOverrides,
  }));
  return { mode: "offline-corpus", sources };
}

/** 合并离线语料条目自带的受控视觉骨架覆写，保留分析器产出的色板、字体与圆角。 */
export function applyBenchBlueprintOverrides(
  blueprint: TemplateBlueprint,
  overrides?: Partial<DesignTokens>
): TemplateBlueprint {
  if (!overrides) return blueprint;
  return {
    ...blueprint,
    designTokens: {
      ...blueprint.designTokens,
      ...overrides,
    },
  };
}

/**
 * 选取每站参与运行期评测的核心路由集合：
 * 固定以首页作为首项（用于移动端节流性能测试），并显式抽检 category-index、product-detail、about、contact，
 * 随后补齐其余导航页面，彻底修复旧版把 "product-detail" 误写为 "product" 导致详情页零覆盖的缺陷。
 */
export function selectBenchmarkRoutes(
  site: CompiledTenantSite,
  maxExtraNav = 2
): SelectedBenchRoute[] {
  const locale = site.defaultLocale;
  const localePages = site.pages.filter((p) => p.locale === locale);
  const homePage = localePages.find((p) => p.pageType === "home");
  const homeRoute = homePage?.route ?? `/${locale}`;

  const selected: SelectedBenchRoute[] = [];
  const seen = new Set<string>();
  const push = (route: string | undefined, pageType: SelectedBenchRoute["pageType"]) => {
    if (!route || seen.has(route)) return;
    seen.add(route);
    selected.push({ route, pageType });
  };

  push(homeRoute, "home");

  const corePageTypes: readonly PageType[] = [
    "category-index",
    "product-detail",
    "about",
    "contact",
  ];
  for (const pageType of corePageTypes) {
    const match = localePages.find((p) => p.pageType === pageType);
    push(match?.route, pageType);
  }

  let extraAdded = 0;
  for (const navItem of site.navigation[locale] ?? []) {
    if (extraAdded >= maxExtraNav) break;
    const cleanHref = navItem.href?.split("#")[0]?.trim();
    if (!cleanHref || seen.has(cleanHref)) continue;
    const matchedPage = localePages.find((p) => p.route === cleanHref);
    push(cleanHref, matchedPage?.pageType ?? "nav-extra");
    extraAdded += 1;
  }

  return selected;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c = CRC32_TABLE[(c ^ buffer[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBytes, data, crcBuf]);
}

/** 生成指定尺寸与主色调的合法离线 PNG 位图缓冲区，供断网运行评测避免 404 与尺寸畸变。 */
export function buildSyntheticPngBuffer(
  width: number,
  height: number,
  rgb: readonly [number, number, number]
): Buffer {
  const safeW = Math.max(16, Math.min(1600, Math.round(width)));
  const safeH = Math.max(16, Math.min(1200, Math.round(height)));
  const [r, g, b] = rgb;
  const r2 = Math.min(255, r + 28);
  const g2 = Math.min(255, g + 28);
  const b2 = Math.min(255, b + 28);

  const rowStride = 1 + safeW * 3;
  const raw = Buffer.alloc(rowStride * safeH);
  for (let y = 0; y < safeH; y += 1) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0;
    const band = y < safeH * 0.62;
    const rr = band ? r : r2;
    const gg = band ? g : g2;
    const bb = band ? b : b2;
    for (let x = 0; x < safeW; x += 1) {
      const px = rowStart + 1 + x * 3;
      raw[px] = rr;
      raw[px + 1] = gg;
      raw[px + 2] = bb;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(safeW, 0);
  ihdr.writeUInt32BE(safeH, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** 将离线基准档案引用的 /media/*.png 资产物化为真实尺寸的离线 PNG 文件，保障运行期零破图。 */
export function materializeSyntheticDossierMedia(
  dossier: EnterpriseDossier,
  publicMediaDir: string,
  primaryHex: string
): number {
  const parsed = parseColor(primaryHex) ?? { r: 30, g: 58, b: 95, a: 1 };
  const baseRgb: [number, number, number] = [parsed.r, parsed.g, parsed.b];
  const assets = [
    ...(dossier.heroMedia ? [dossier.heroMedia] : []),
    ...(dossier.factoryMedia ?? []),
    ...dossier.products.flatMap((p) => p.mediaAssets),
    ...(dossier.caseStudies ?? []).flatMap((c) => (c.image ? [c.image] : [])),
    ...(dossier.stories ?? []).flatMap((s) => (s.image ? [s.image] : [])),
  ];

  const written = new Set<string>();
  mkdirSync(publicMediaDir, { recursive: true });
  for (const asset of assets) {
    if (!asset.path.startsWith("/media/") || !/\.png$/i.test(asset.path)) continue;
    const fileName = basename(asset.path);
    if (!fileName || written.has(fileName)) continue;
    written.add(fileName);
    const outPath = join(publicMediaDir, fileName);
    const png = buildSyntheticPngBuffer(asset.width || 900, asset.height || 600, baseRgb);
    writeFileSync(outPath, png);
  }
  return written.size;
}

function srgbChannelToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** 将 sRGB 颜色精确转换为 OKLab / OKLCH 感知均匀色彩坐标（Björn Ottosson 标准矩阵）。 */
export function rgbToOklch(color: Rgba): OklchColor {
  const r = srgbChannelToLinear(color.r);
  const g = srgbChannelToLinear(color.g);
  const b = srgbChannelToLinear(color.b);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const C = Math.hypot(a, okB);
  const h = C < 1e-6 ? 0 : ((Math.atan2(okB, a) * 180) / Math.PI + 360) % 360;
  return { L, C, h, a, b: okB };
}

/** 计算两个颜色在 OKLCH / OKLab 空间的感知欧氏色差及 L/C/H 分量差。 */
export function oklchDistance(colorA: Rgba, colorB: Rgba): OklchDelta {
  const c1 = rgbToOklch(colorA);
  const c2 = rgbToOklch(colorB);
  const dL = c2.L - c1.L;
  const da = c2.a - c1.a;
  const db = c2.b - c1.b;
  const dC = c2.C - c1.C;
  let dH = Math.abs(c2.h - c1.h);
  if (dH > 180) dH = 360 - dH;
  const distance = Math.hypot(dL, da, db);
  return { distance, dL, dC, dH };
}

/** 计算两个字符串序列（区块顺序或结构签名）的 Levenshtein 编辑距离。 */
export function levenshteinDistance(a: readonly string[], b: readonly string[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n]!;
}

/** 计算归一化编辑距离（0 表示完全雷同，1 表示完全不同）。 */
export function normalizedEditDistance(a: readonly string[], b: readonly string[]): number {
  const denom = Math.max(a.length, b.length);
  if (denom === 0) return 0;
  return levenshteinDistance(a, b) / denom;
}

/** 从编译站点（及可选运行期真实 DOM 采样）提取跨站视觉与结构多样性输入特征。 */
export function extractSiteLayoutSignature(
  site: CompiledTenantSite,
  liveVisual?: RuntimeHomeVisualSignature
): DiversitySiteInput {
  const theme = resolveStorefrontTheme(
    site.designTokens as unknown as Record<string, unknown>
  );
  const home = site.pages.find(
    (p) => p.pageType === "home" && p.locale === site.defaultLocale
  );
  const compiledBlocks = home?.blocks.map((b) => b.blockType) ?? [];
  const hasLiveDom = Boolean(liveVisual?.primaryColor && liveVisual.sectionSignatures.length > 0);
  return {
    id: site.tenantId,
    primaryColor: liveVisual?.primaryColor || theme.style["--sf-primary"] || site.designTokens.primaryColor,
    accentColor: liveVisual?.accentColor || theme.style["--sf-accent"] || site.designTokens.accentColor,
    headerStyle: liveVisual?.headerStyle || theme.dataAttributes["data-header"],
    heroVariant: liveVisual?.heroVariant || theme.dataAttributes["data-hero"],
    cardStyle: liveVisual?.cardStyle || theme.dataAttributes["data-cards"],
    radius: liveVisual?.radius || theme.dataAttributes["data-radius"],
    homeSections: hasLiveDom ? liveVisual!.sectionSignatures : compiledBlocks,
    source: hasLiveDom ? "runtime-dom" : "compiled-manifest",
  };
}

function buildCompositeSignatureTokens(site: DiversitySiteInput): string[] {
  return [
    `hero:${site.heroVariant}`,
    `header:${site.headerStyle}`,
    `cards:${site.cardStyle}`,
    `radius:${site.radius}`,
    ...site.homeSections,
  ];
}

/**
 * 评估多套基准站的跨站视觉与结构去同质化水平：
 * 对比两两站点的首屏主色 OKLCH 感知色差与首页区块结构签名归一化编辑距离，
 * 当两站颜色或版式高度雷同时输出明确告警并计算扣分，防止多行业模板塌缩为同一套视觉。
 */
export function evaluateCrossSiteDiversity(
  sites: readonly DiversitySiteInput[],
  customThresholds: Partial<DiversityThresholds> = {}
): CrossSiteDiversityReport {
  const thresholds: DiversityThresholds = {
    ...DEFAULT_DIVERSITY_THRESHOLDS,
    ...customThresholds,
  };

  if (sites.length < 2) {
    return {
      applicable: false,
      siteCount: sites.length,
      pairCount: 0,
      minOklchDistance: 0,
      avgOklchDistance: 0,
      minSectionEditDistance: 0,
      avgSectionEditDistance: 0,
      minSignatureDistance: 0,
      avgSignatureDistance: 0,
      uniquePrimaryClusters: sites.length,
      uniqueHeroVariants: new Set(sites.map((s) => s.heroVariant)).size,
      score: 1,
      penaltyPoints: 0,
      alerts: [],
      pairs: [],
      sites: [...sites],
    };
  }

  const pairs: DiversityPairResult[] = [];
  const alerts: string[] = [];

  for (let i = 0; i < sites.length; i += 1) {
    for (let j = i + 1; j < sites.length; j += 1) {
      const a = sites[i]!;
      const b = sites[j]!;
      const colorA = parseColor(a.primaryColor) ?? { r: 15, g: 23, b: 42, a: 1 };
      const colorB = parseColor(b.primaryColor) ?? { r: 15, g: 23, b: 42, a: 1 };
      const colorDist = oklchDistance(colorA, colorB).distance;
      const sectionDist = normalizedEditDistance(a.homeSections, b.homeSections);
      const signatureDist = normalizedEditDistance(
        buildCompositeSignatureTokens(a),
        buildCompositeSignatureTokens(b)
      );

      const similarColor = colorDist < thresholds.minOklchDistance;
      const similarLayout = signatureDist < thresholds.minSignatureDistance;
      const hardColorClone = colorDist < thresholds.hardDuplicateOklchDistance;
      const hardLayoutClone = signatureDist < thresholds.hardDuplicateSignatureDistance;
      const alert = (similarColor && similarLayout) || hardColorClone || hardLayoutClone;

      let reason: string | undefined;
      if (alert) {
        const parts: string[] = [];
        if (hardColorClone || similarColor) {
          parts.push(`主色 OKLCH 色差过近 (${colorDist.toFixed(3)} < ${thresholds.minOklchDistance})`);
        }
        if (hardLayoutClone || similarLayout) {
          parts.push(`首页结构签名编辑距离过近 (${signatureDist.toFixed(2)} < ${thresholds.minSignatureDistance})`);
        }
        reason = `${a.id} 与 ${b.id} 高度雷同：${parts.join("，")}`;
        alerts.push(reason);
      }

      pairs.push({
        siteA: a.id,
        siteB: b.id,
        oklchDistance: Number(colorDist.toFixed(4)),
        sectionEditDistance: Number(sectionDist.toFixed(4)),
        signatureDistance: Number(signatureDist.toFixed(4)),
        similarColor,
        similarLayout,
        alert,
        ...(reason ? { reason } : {}),
      });
    }
  }

  const avg = (values: number[]) =>
    values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;

  const oklchValues = pairs.map((p) => p.oklchDistance);
  const sectionValues = pairs.map((p) => p.sectionEditDistance);
  const sigValues = pairs.map((p) => p.signatureDistance);

  const minOklchDistance = Math.min(...oklchValues);
  const avgOklchDistance = avg(oklchValues);
  const minSectionEditDistance = Math.min(...sectionValues);
  const avgSectionEditDistance = avg(sectionValues);
  const minSignatureDistance = Math.min(...sigValues);
  const avgSignatureDistance = avg(sigValues);

  // 统计 OKLCH 空间可区分的主色簇数量
  const colorClusters: Rgba[] = [];
  for (const s of sites) {
    const parsed = parseColor(s.primaryColor);
    if (!parsed) continue;
    if (!colorClusters.some((c) => oklchDistance(c, parsed).distance < thresholds.minOklchDistance)) {
      colorClusters.push(parsed);
    }
  }

  const colorRatio = Math.min(1, avgOklchDistance / 0.14) * 0.5 + Math.min(1, minOklchDistance / thresholds.minOklchDistance) * 0.5;
  const layoutRatio = Math.min(1, avgSignatureDistance / 0.45) * 0.5 + Math.min(1, minSignatureDistance / thresholds.minSignatureDistance) * 0.5;
  const alertRate = pairs.length ? alerts.length / pairs.length : 0;
  const rawScore = (colorRatio * 0.5 + layoutRatio * 0.5) * Math.max(0, 1 - 0.65 * alertRate);
  const score = Number(Math.max(0, Math.min(1, rawScore)).toFixed(4));
  const penaltyPoints = alerts.length > 0
    ? Number(Math.min(thresholds.maxPenaltyPoints, Math.max(8, (1 - score) * thresholds.maxPenaltyPoints)).toFixed(1))
    : 0;

  return {
    applicable: true,
    siteCount: sites.length,
    pairCount: pairs.length,
    minOklchDistance: Number(minOklchDistance.toFixed(4)),
    avgOklchDistance: Number(avgOklchDistance.toFixed(4)),
    minSectionEditDistance: Number(minSectionEditDistance.toFixed(4)),
    avgSectionEditDistance: Number(avgSectionEditDistance.toFixed(4)),
    minSignatureDistance: Number(minSignatureDistance.toFixed(4)),
    avgSignatureDistance: Number(avgSignatureDistance.toFixed(4)),
    uniquePrimaryClusters: colorClusters.length,
    uniqueHeroVariants: new Set(sites.map((s) => s.heroVariant)).size,
    score,
    penaltyPoints,
    alerts,
    pairs,
    sites: [...sites],
  };
}

let cachedAxeSource: string | null | undefined;

/** 加载本地已安装的 axe-core 浏览器注入脚本源码；未安装时返回 null 以便回退 DOM 探针。 */
export function loadAxeCoreSource(): string | null {
  if (cachedAxeSource !== undefined) return cachedAxeSource;
  try {
    const req = createRequire(import.meta.url);
    const axe = req("axe-core") as { source?: string };
    cachedAxeSource = typeof axe.source === "string" && axe.source.length > 1000 ? axe.source : null;
  } catch {
    cachedAxeSource = null;
  }
  return cachedAxeSource;
}

/** 构造在浏览器中执行 axe-core WCAG 2.1 AA 扫描的异步表达式。 */
export function buildAxeRunExpression(): string {
  return `(async () => {
    if (typeof window.axe === "undefined" || typeof window.axe.run !== "function") {
      return null;
    }
    const result = await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      resultTypes: ["violations", "passes"],
    });
    const violations = (result.violations || []).map((v) => ({
      id: String(v.id || "unknown"),
      impact: v.impact === "critical" || v.impact === "serious" || v.impact === "moderate" || v.impact === "minor"
        ? v.impact
        : "unknown",
      description: String(v.help || v.description || v.id || ""),
      helpUrl: String(v.helpUrl || ""),
      nodes: Array.isArray(v.nodes) ? v.nodes.length : 0,
      targets: Array.isArray(v.nodes)
        ? v.nodes.slice(0, 3).map((n) => Array.isArray(n.target) ? n.target.join(" ") : String(n.target || ""))
        : [],
    }));
    const countBy = (level) => violations.filter((v) => v.impact === level).length;
    return {
      passes: Array.isArray(result.passes) ? result.passes.length : 0,
      criticalCount: countBy("critical"),
      seriousCount: countBy("serious"),
      moderateCount: countBy("moderate"),
      minorCount: countBy("minor"),
      violations,
    };
  })()`;
}

/** 构造页面运行期综合 DOM + WCAG 2.1 AA 回退检测 + 移动端 + 首屏视觉签名探针脚本。 */
export function buildPageProbeExpression(): string {
  return `(() => {
    const perf = window.__sfPerf || { lcp: null, cls: 0 };
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    const a11y = [];
    const mobile = [];
    const check = (list, name, ok) => list.push([name, !!ok]);

    check(a11y, "html[lang]", Boolean((document.documentElement.lang || "").trim() || document.querySelector("[lang]")));
    check(a11y, "非空标题 title", Boolean((document.title || "").trim()));
    check(a11y, "单个 h1", document.querySelectorAll("h1").length === 1);
    check(a11y, "图片 alt", [...document.images].every((img) => img.hasAttribute("alt")));
    check(
      a11y,
      "表单标签",
      [...document.querySelectorAll("input:not([type=hidden]):not([tabindex='-1']), select, textarea")]
        .filter((el) => el.offsetParent !== null)
        .every((el) => Boolean(el.labels?.length || el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")))
    );
    check(
      a11y,
      "链接与按钮可读名称",
      [...document.querySelectorAll("a[href], button")].every((el) =>
        Boolean((el.innerText || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim())
      )
    );
    check(a11y, "main 地标", Boolean(document.querySelector("main")));
    check(
      a11y,
      "标题层级不跳级",
      (() => {
        let prev = 0;
        for (const h of document.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
          const n = Number(h.tagName[1]);
          if (prev && n > prev + 1) return false;
          prev = n;
        }
        return true;
      })()
    );
    check(
      a11y,
      "无重复元素 ID",
      (() => {
        const ids = new Set();
        for (const el of document.querySelectorAll("[id]")) {
          const id = (el.id || "").trim();
          if (!id) continue;
          if (ids.has(id)) return false;
          ids.add(id);
        }
        return true;
      })()
    );
    check(
      a11y,
      "无正数 tabindex",
      [...document.querySelectorAll("[tabindex]")].every((el) => Number(el.getAttribute("tabindex")) <= 0)
    );

    const vp = document.querySelector("meta[name=viewport]")?.getAttribute("content") || "";
    check(mobile, "viewport meta", /width=device-width/.test(vp));
    check(mobile, "无横向溢出", document.documentElement.scrollWidth <= window.innerWidth + 1);
    check(
      mobile,
      "正文字号≥12px",
      [...document.querySelectorAll("p, li")].slice(0, 200).every((el) => parseFloat(getComputedStyle(el).fontSize) >= 12)
    );

    const summary = (list) => ({
      passed: list.filter((c) => c[1]).length,
      total: list.length,
      failed: list.filter((c) => !c[1]).map((c) => c[0]),
    });

    const links = [...new Set(
      [...document.querySelectorAll("a[href]")]
        .map((a) => a.href)
        .filter((h) => h.startsWith(location.origin))
    )];

    const storefront = document.querySelector(".sf-storefront");
    const rootStyle = storefront ? getComputedStyle(storefront) : getComputedStyle(document.documentElement);
    const header = document.querySelector(".sf-site-header, header");
    const sectionEls = [...document.querySelectorAll("main > section")];
    const sectionSignatures = sectionEls
      .map((el) => {
        const bt = el.getAttribute("data-sf-block-type");
        if (bt) return bt;
        const classes = String(el.className || "")
          .trim()
          .split(/\\s+/)
          .filter((c) => c && c !== "sf-section" && !c.startsWith("is-"));
        const variant = el.getAttribute("data-sf-variant") || "";
        const baseCls = classes[0] || el.tagName.toLowerCase();
        return variant ? baseCls + ":" + variant : baseCls;
      })
      .filter(Boolean)
      .slice(0, 20);

    const homeVisual = {
      primaryColor: (rootStyle.getPropertyValue("--sf-primary") || "").trim() || null,
      accentColor: (rootStyle.getPropertyValue("--sf-accent") || "").trim() || null,
      headerBg: header ? getComputedStyle(header).backgroundColor : null,
      heroVariant: storefront?.getAttribute("data-hero") || null,
      headerStyle: storefront?.getAttribute("data-header") || null,
      cardStyle: storefront?.getAttribute("data-cards") || null,
      radius: storefront?.getAttribute("data-radius") || null,
      sectionSignatures,
    };

    return {
      lcp: perf.lcp,
      cls: perf.cls,
      fcp: fcp ? fcp.startTime : null,
      a11y: summary(a11y),
      mobile: summary(mobile),
      links,
      homeVisual,
    };
  })()`;
}

/** 计算单页 WCAG 2.1 AA 可访问性综合得分（0–1），对 critical / serious 违规施加严格惩罚。 */
export function scoreWcagAudit(summary: WcagAuditSummary): number {
  const domRate = summary.total > 0 ? summary.passed / summary.total : 0;
  if (summary.engine === "dom-fallback") {
    return Number(Math.max(0, Math.min(1, domRate)).toFixed(4));
  }
  const axePenalty =
    summary.criticalCount * 0.5 +
    summary.seriousCount * 0.2 +
    summary.moderateCount * 0.05 +
    summary.minorCount * 0.01;
  const axeScore = Math.max(0, 1 - axePenalty);
  return Number(Math.max(0, Math.min(1, domRate * 0.35 + axeScore * 0.65)).toFixed(4));
}
