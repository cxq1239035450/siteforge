/**
 * @file SiteForge 1000 分评测
 * @description 对照渲染真值给参考站分析（500）、生成站质量（300）与前台运行质量（200）打分，
 * 并执行跨站视觉与结构去同质化门禁（首屏主色 OKLCH 色差 + 首页区块结构签名编辑距离）。
 * 当 bench/sites.json 缺失时自动回退至 tools/bench/corpus/ 4 行业脱敏离线基准语料。
 * 用法：pnpm bench:score [--json] [--offline] [id...]；前台运行分读取 bench/reports/runtime.json。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type {
  CompiledTenantSite,
  EnterpriseDossier,
  ReferenceInsights,
  TemplateBlueprint,
} from "../../packages/contracts/src/index";
import { IngestorEngine } from "../../packages/ingestor/src/index";
import { SiteGeneratorEngine, resolveStorefrontTheme } from "../../packages/generator/src/index";
import { SeoGeoAuditor } from "../../packages/seo-geo/src/index";
import { contrast, deltaE, hsl, isChromatic, parseColor, type Rgba } from "./color.ts";
import {
  applyBenchBlueprintOverrides,
  evaluateCrossSiteDiversity,
  extractSiteLayoutSignature,
  isMainModule,
  loadBenchmarkSources,
  type BenchOracle,
  type CrossSiteDiversityReport,
  type DiversitySiteInput,
  type RuntimeHomeVisualSignature,
} from "./common.ts";

export interface ScoreItem {
  key: string;
  weight: number;
  score: number | null;
  note: string;
}

export interface SiteScoreRow {
  id: string;
  analysis: number;
  generated: number;
  items: ScoreItem[];
}

interface RuntimeReportSnapshot {
  score: number;
  items: ScoreItem[];
  productDetailCoverage?: number;
  axeSummary?: {
    engine: string;
    totalCritical: number;
    totalSerious: number;
  };
  sites?: Array<{
    id: string;
    homeVisual?: RuntimeHomeVisualSignature;
  }>;
}

const root = resolve(import.meta.dirname, "../..");
const reportDir = join(root, "bench", "reports");

const WEIGHT_SUFFIX = /(?:[-_ ]?(?:thin|hairline|extralight|ultralight|light|regular|book|normal|medium|semibold|demibold|bold|extrabold|ultrabold|black|heavy|italic|oblique|\d{3}))+$/;
const FONT_ALIASES = [
  ["arial", "helvetica", "helveticaneue", "liberationsans", "nimbussans"],
  ["applesystem", "systemui", "blinkmacsystemfont", "segoeui", "uisansserif"],
  ["microsoftyahei", "pingfangsc", "hiraginosansgb", "heiti", "simhei"],
];

/** 归一化字体族：取首个族名，去引号、字重后缀与分隔符。 */
function normFont(value: string | undefined | null): string {
  const first = (value ?? "").split(",")[0]!.trim().replace(/^['"]|['"]$/g, "").toLowerCase();
  return first.replace(/[\s_-]+/g, "").replace(WEIGHT_SUFFIX, "").replace(/^-/, "");
}

/** 两个字体名的匹配度：同名 1，同类系统字体 0.8。 */
function fontMatch(expected: string, actual: string): number {
  if (!expected || !actual) return 0;
  if (expected === actual || expected.startsWith(actual) || actual.startsWith(expected)) return 1;
  return FONT_ALIASES.some((g) => g.includes(expected) && g.includes(actual)) ? 0.8 : 0;
}

/** 出现次数最多的值。 */
function mode(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values.filter(Boolean)) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** 渲染真值中的品牌色候选：按钮面积优先，其次链接文字色与头部底色。 */
function brandCandidates(o: BenchOracle): Rgba[] {
  const out: Rgba[] = [];
  const push = (c: Rgba | null) => {
    if (isChromatic(c) && !out.some((x) => deltaE(x, c) < 8)) out.push(c);
  };
  for (const [c, area] of o.ctaBgs) if (area >= 2500) push(parseColor(c));
  for (const [c, n] of o.linkColors) if (n >= 3) push(parseColor(c));
  push(parseColor(o.header?.effectiveBg));
  return out.slice(0, 3);
}

/** 色差分级。 */
function colorGrade(d: number, full: number, half: number): number {
  return d <= full ? 1 : d <= half ? 0.6 : d <= half * 1.5 ? 0.25 : 0;
}

/** 最长公共子序列比例，衡量区块顺序是否沿用参考站。 */
function orderRatio(reference: string[], actual: string[]): number {
  if (!reference.length) return 0;
  const dp = Array.from({ length: reference.length + 1 }, () =>
    new Array<number>(actual.length + 1).fill(0)
  );
  for (let i = 1; i <= reference.length; i += 1) {
    for (let j = 1; j <= actual.length; j += 1) {
      dp[i]![j] =
        reference[i - 1] === actual[j - 1]
          ? dp[i - 1]![j - 1]! + 1
          : Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
    }
  }
  return dp[reference.length]![actual.length]! / reference.length;
}

/** 参考站分析得分（满分 500）。 */
export function scoreAnalysis(
  o: BenchOracle,
  blueprint: TemplateBlueprint,
  insights: ReferenceInsights,
  crawled: boolean
): ScoreItem[] {
  const t = blueprint.designTokens;
  const items: ScoreItem[] = [
    { key: "crawl", weight: 50, score: crawled ? 1 : 0, note: crawled ? "ok" : "抓取失败" },
  ];
  const primary = parseColor(t.primaryColor)!;
  const brands = brandCandidates(o);
  if (brands.length) {
    const grades = brands.map((b, i) => colorGrade(deltaE(b, primary), 10, 20) * (i === 0 ? 1 : 0.7));
    items.push({
      key: "primary",
      weight: 100,
      score: Math.max(...grades),
      note: `${t.primaryColor} vs ${brands.map((b) => `rgb(${b.r},${b.g},${b.b})`).join("/")}`,
    });
  } else {
    const { s, l } = hsl(primary);
    items.push({
      key: "primary",
      weight: 100,
      score: s < 0.25 || l < 0.2 ? 1 : 0,
      note: `${t.primaryColor} vs 无彩色品牌`,
    });
  }

  const body = parseColor(o.bodyColor);
  items.push({
    key: "text",
    weight: 30,
    score: body ? colorGrade(deltaE(body, parseColor(t.textColor)!), 8, 16) : null,
    note: `${t.textColor} vs ${o.bodyColor}`,
  });

  const expHead = normFont(mode(o.headings.map((f) => f.split(",")[0]!)) || o.bodyFont);
  const expBody = normFont(mode(o.paras.map((f) => f.split(",")[0]!)) || o.bodyFont);
  items.push({
    key: "headingFont",
    weight: 50,
    score: fontMatch(expHead, normFont(t.headingFont)),
    note: `${t.headingFont} vs ${expHead}`,
  });
  items.push({
    key: "bodyFont",
    weight: 50,
    score: fontMatch(expBody, normFont(t.bodyFont)),
    note: `${t.bodyFont} vs ${expBody}`,
  });

  let expHeader: string | null = null;
  if (o.header) {
    const bg = parseColor(o.header.effectiveBg);
    const overlay = !parseColor(o.header.bg)?.a && /absolute|fixed/.test(o.header.position);
    if (overlay || !bg) {
      const link = parseColor(o.header.linkColor ?? o.header.color);
      expHeader = link && hsl(link).l > 0.7 ? "dark" : "light";
    } else if (isChromatic(bg) && hsl(bg).l < 0.8) {
      expHeader = "brand";
    } else {
      expHeader = hsl(bg).l < 0.3 ? "dark" : "light";
    }
  }
  items.push({
    key: "header",
    weight: 40,
    score: expHeader ? (expHeader === t.headerStyle ? 1 : 0) : null,
    note: `${t.headerStyle} vs ${expHeader}`,
  });

  const radii = [...o.buttonRadii].sort((a, b) => a - b);
  const median = radii.length ? radii[Math.floor(radii.length / 2)]! : null;
  const expRadius = median == null ? null : median < 3 ? "sharp" : median < 12 ? "soft" : "round";
  items.push({
    key: "radius",
    weight: 30,
    score: expRadius ? (expRadius === t.radius ? 1 : 0) : null,
    note: `${t.radius} vs ${expRadius} (${median})`,
  });

  const expHero = o.hero
    ? o.hero.wideMedia
      ? "banner"
      : o.hero.centered
        ? "centered"
        : "split"
    : null;
  items.push({
    key: "hero",
    weight: 30,
    score: expHero ? (expHero === t.heroVariant ? 1 : 0) : null,
    note: `${t.heroVariant} vs ${expHero}`,
  });

  let expCard: string | null = null;
  if (o.cardStyles.length >= 3) {
    const shadow = o.cardStyles.filter((c) => c.shadow).length;
    const border = o.cardStyles.filter((c) => c.border).length;
    expCard =
      shadow >= o.cardStyles.length / 3
        ? "elevated"
        : border >= o.cardStyles.length / 3
          ? "bordered"
          : "flat";
  }
  items.push({
    key: "cards",
    weight: 20,
    score: expCard ? (expCard === t.cardStyle ? 1 : 0) : null,
    note: `${t.cardStyle} vs ${expCard}`,
  });

  const navLabels = [...new Set(o.nav.map((n) => n.toLowerCase()))];
  const kinds = insights.navKinds;
  const known = new Set(kinds.filter((k) => k !== "other"));
  const otherShare = kinds.length ? kinds.filter((k) => k === "other").length / kinds.length : 1;
  items.push({
    key: "nav",
    weight: 50,
    score: navLabels.length
      ? Math.min(1, known.size / Math.min(5, navLabels.length)) * (1 - 0.5 * otherShare)
      : null,
    note: `${kinds.join("/") || "-"} vs ${navLabels.length} 项`,
  });

  const nO = o.sections.length;
  const nA = insights.sectionOutline.length;
  items.push({
    key: "sections",
    weight: 50,
    score: nO ? Math.min(nO, nA) / Math.max(nO, nA) : null,
    note: `${nA} vs ${nO}`,
  });
  return items;
}

/** 生成站质量得分（满分 300）。 */
export function scoreGenerated(
  o: BenchOracle,
  dossier: EnterpriseDossier,
  blueprint: TemplateBlueprint,
  insights: ReferenceInsights,
  site: CompiledTenantSite,
  auditor: SeoGeoAuditor
): ScoreItem[] {
  const audit = auditor.auditCompiledSite(site);
  const items: ScoreItem[] = [];
  items.push({
    key: "seoGeo",
    weight: 100,
    score: Math.max(0, audit.overallScore / 100 - 0.25 * audit.confirmedBlockers.length),
    note: `${audit.overallScore} 分 / 阻断 ${audit.confirmedBlockers.length}`,
  });

  const json = JSON.stringify(site.pages) + JSON.stringify(site.navigation);
  const refStrings = [o.title ?? "", ...o.sections.map((s) => s.headline)]
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 3 && s.length >= 12);
  const leaked = refStrings.filter((s) => json.includes(s));
  items.push({
    key: "noLeak",
    weight: 30,
    score: refStrings.length ? 1 - leaked.length / refStrings.length : 1,
    note: leaked.length
      ? `泄漏: ${leaked.slice(0, 2).join(" | ")}`
      : `${refStrings.length} 条参考文案未出现`,
  });

  const facts = dossier.products.flatMap((p) => [
    ...(p.sku ? [p.sku] : []),
    ...p.specs.map((s) => s.value),
  ]);
  const present = facts.filter((f) => json.includes(f));
  items.push({
    key: "facts",
    weight: 30,
    score: facts.length ? present.length / facts.length : 1,
    note: `${present.length}/${facts.length}`,
  });

  const theme = resolveStorefrontTheme(
    blueprint.designTokens as unknown as Record<string, unknown>
  ).style;
  const white = { r: 255, g: 255, b: 255, a: 1 };
  const c = (k: string) => parseColor(theme[k])!;
  const cText = contrast(c("--sf-text"), white);
  const cPrim = contrast(c("--sf-primary"), white);
  const cAcc = contrast(c("--sf-accent"), white);
  const cSurf = contrast(c("--sf-text"), c("--sf-surface"));
  items.push({
    key: "contrast",
    weight: 60,
    score:
      (Number(cText >= 4.5) * 20 +
        Number(cPrim >= 4.5) * 20 +
        Number(cAcc >= 3) * 10 +
        Number(cSurf >= 4.5) * 10) /
      60,
    note: `text ${cText.toFixed(1)} prim ${cPrim.toFixed(1)} acc ${cAcc.toFixed(1)} surf ${cSurf.toFixed(1)}`,
  });

  const brands = brandCandidates(o);
  const shipped = c("--sf-primary");
  const fidelity = brands.length
    ? Math.max(...brands.map((b, i) => colorGrade(deltaE(b, shipped), 12, 20) * (i === 0 ? 1 : 0.7)))
    : hsl(shipped).s < 0.25 || hsl(shipped).l < 0.2
      ? 1
      : 0;
  items.push({
    key: "brandFidelity",
    weight: 40,
    score: fidelity,
    note: `${theme["--sf-primary"]}`,
  });

  const refBlocks = [
    ...new Set(insights.sectionOutline.map((s) => s.blockType).filter((b): b is string => !!b)),
  ];
  const home = site.pages.find((p) => p.pageType === "home" && p.locale === site.defaultLocale);
  const homeBlocks = home?.blocks.map((b) => b.blockType) ?? [];
  items.push({
    key: "structure",
    weight: 40,
    score: refBlocks.length ? orderRatio(refBlocks, homeBlocks) * Math.min(1, refBlocks.length / 3) : 0,
    note: `${refBlocks.join(">") || "无映射"} → ${homeBlocks.join(">")}`,
  });
  return items;
}

/** 按适用项加权折算为满分 full。 */
export function totalScore(items: readonly ScoreItem[], full: number): number {
  const applicable = items.filter((i) => i.score != null);
  const w = applicable.reduce((s, i) => s + i.weight, 0);
  return w ? (applicable.reduce((s, i) => s + i.weight * (i.score ?? 0), 0) / w) * full : 0;
}

/** 运行全链路 1000 分评测（含跨站 OKLCH 色差与结构签名多样性门禁）并输出 latest.json。 */
export function runScoreBench(argv: readonly string[] = process.argv.slice(2)): {
  mode: "snapshots" | "offline-corpus";
  summary: {
    analysis: number;
    generated: number;
    runtime: number;
    diversityScore: number;
    diversityPenalty: number;
  };
  diversity: CrossSiteDiversityReport;
  grand: number;
  rows: SiteScoreRow[];
} {
  const forceOffline = argv.includes("--offline") || argv.includes("--corpus");
  const jsonOutput = argv.includes("--json");
  const only = argv.filter((a) => !a.startsWith("--"));

  const { mode, sources } = loadBenchmarkSources(root, { only, forceOffline });
  const ingestor = new IngestorEngine();
  const generator = new SiteGeneratorEngine();
  const auditor = new SeoGeoAuditor();

  const runtimeFile = join(reportDir, "runtime.json");
  const runtime = existsSync(runtimeFile)
    ? (JSON.parse(readFileSync(runtimeFile, "utf8")) as RuntimeReportSnapshot)
    : null;
  const liveVisualBySiteId = new Map<string, RuntimeHomeVisualSignature>();
  for (const s of runtime?.sites ?? []) {
    if (s.homeVisual) liveVisualBySiteId.set(s.id, s.homeVisual);
  }

  const rows: SiteScoreRow[] = [];
  const diversityInputs: DiversitySiteInput[] = [];

  for (const source of sources) {
    if (!source.oracle?.ok) {
      if (!jsonOutput) console.log(`${source.id}: 缺少渲染真值，跳过`);
      continue;
    }
    if (!source.crawledOk) {
      rows.push({
        id: source.id,
        analysis: 0,
        generated: 0,
        items: [{ key: "crawl", weight: 50, score: 0, note: "抓取失败" }],
      });
      continue;
    }

    const started = performance.now();
    const analyzed = ingestor.analyzeHtmlToBlueprint(source.html, {
      sourceUrl: source.finalUrl,
      cssTexts: source.cssTexts,
    });
    const blueprint = applyBenchBlueprintOverrides(
      analyzed.blueprint,
      source.designTokenOverrides
    );
    const ms = performance.now() - started;

    const site = generator.compileSiteManifest(source.dossier, blueprint);
    const a = scoreAnalysis(source.oracle, blueprint, analyzed.insights, true);
    const g = scoreGenerated(
      source.oracle,
      source.dossier,
      blueprint,
      analyzed.insights,
      site,
      auditor
    );
    rows.push({
      id: source.id,
      analysis: totalScore(a, 500),
      generated: totalScore(g, 300),
      items: [...a, ...g, { key: "analyzeMs", weight: 0, score: null, note: ms.toFixed(0) }],
    });

    diversityInputs.push(
      extractSiteLayoutSignature(site, liveVisualBySiteId.get(source.id))
    );
  }

  const diversity = evaluateCrossSiteDiversity(diversityInputs);
  const avg = (k: "analysis" | "generated") =>
    rows.length ? rows.reduce((s, r) => s + r[k], 0) / rows.length : 0;
  const summary = {
    analysis: avg("analysis"),
    generated: avg("generated"),
    runtime: runtime?.score ?? 0,
    diversityScore: Number((diversity.score * 100).toFixed(1)),
    diversityPenalty: diversity.penaltyPoints,
  };
  const grand = Math.max(
    0,
    summary.analysis + summary.generated + summary.runtime - diversity.penaltyPoints
  );

  if (jsonOutput) {
    console.log(JSON.stringify({ mode, summary, diversity, grand, rows }, null, 2));
  } else {
    console.log(`[bench:score] 模式=${mode} 站点数=${rows.length}`);
    for (const r of rows) {
      console.log(
        `\n■ ${r.id}  分析 ${r.analysis.toFixed(0)}/500  生成 ${r.generated.toFixed(0)}/300`
      );
      for (const i of r.items) {
        if (i.score == null || i.score < 1) {
          console.log(
            `   ${i.key.padEnd(14)} ${
              i.score == null
                ? "  -  "
                : (i.score * i.weight).toFixed(1).padStart(5) + "/" + i.weight
            }  ${i.note}`
          );
        }
      }
    }
    const keys = [...new Set(rows.flatMap((r) => r.items.filter((i) => i.weight).map((i) => i.key)))];
    console.log("\n各项平均得分率：");
    for (const k of keys) {
      const vals = rows
        .map((r) => r.items.find((i) => i.key === k)?.score)
        .filter((v): v is number => v != null);
      console.log(
        `   ${k.padEnd(14)} ${((vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length)) * 100).toFixed(0).padStart(3)}%  (n=${vals.length})`
      );
    }

    if (diversity.applicable) {
      console.log(
        `\n跨站视觉与结构多样性：${summary.diversityScore.toFixed(1)}/100（主色簇 ${diversity.uniquePrimaryClusters}/${diversity.siteCount}，最小 OKLCH 色差 ${diversity.minOklchDistance.toFixed(3)}，最小结构签名距离 ${diversity.minSignatureDistance.toFixed(2)}，告警 ${diversity.alerts.length} 条，扣分 -${diversity.penaltyPoints.toFixed(1)}）`
      );
      for (const alert of diversity.alerts) {
        console.log(`   [同质化告警] ${alert}`);
      }
    }

    console.log(
      `\n参考站分析 ${summary.analysis.toFixed(1)}/500 · 生成站质量 ${summary.generated.toFixed(1)}/300 · 前台运行 ${summary.runtime.toFixed(1)}/200${runtime ? "" : "（未测）"} · 同质化扣分 -${diversity.penaltyPoints.toFixed(1)}`
    );
    console.log(`总分 ${grand.toFixed(1)} / 1000（站点数 ${rows.length}）`);
  }

  mkdirSync(reportDir, { recursive: true });
  writeFileSync(
    join(reportDir, "latest.json"),
    JSON.stringify({ at: new Date().toISOString(), mode, summary, diversity, grand, rows }, null, 2)
  );

  return { mode, summary, diversity, grand, rows };
}

if (isMainModule(import.meta.url)) {
  runScoreBench();
}
