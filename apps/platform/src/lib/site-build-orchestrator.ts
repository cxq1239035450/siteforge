/**
 * @file 建站总控：以确定性代码按固定顺序调度七类专业职责，逐步做契约校验、计时与记录，
 * 再把质量门禁发现的问题派回责任职责定向返工（最多 2 轮），最终落盘 build-run.json。
 */
import { BuildJournal, type BuildControl } from "./build-journal";
import { candidateRevision, sourceRevision, writeJson } from "./build-files";
import { catalogFindings, repairCatalogCopy, repairCatalogHero, highlightFindings, previewHighlights } from "./catalog-repair";
import { describeFinding, factGaps, mediaGaps, reconcileProductPhotos } from "./build-gates";
import { pinLiveVersion } from "./release-store";
import { AdminHttpError } from "./admin-auth";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CompiledTenantSiteSchema,
  EnterpriseDossierSchema,
  SiteBuildRunSchema,
  TemplateBlueprintSchema,
  type AgentBuildStats,
  type BuildFinding,
  type BuildReworkRound,
  type BuildRoleId,
  type BuildRoleStep,
  type BuildSkeletonRecord,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type SiteBuildRun,
  type SiteSkillQualitySummary,
  type SkeletonCandidate,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { HOME_SKELETON_BODY_BLOCKS, fuseSkeletonCandidates, skeletonFeatures } from "@siteforge/ingestor";
import {
  SiteGeneratorEngine,
  applyIndustryPlan,
  detectDossierIndustry,
  ensureContrastOnWhite,
  resolveTenantWorkspacePaths,
  writeWorkspaceBlueprint,
  type BlueprintLayer,
  type ProvisionWorkspaceResult,
  type TenantWorkspacePaths,
} from "@siteforge/generator";
import { planReceiptSchema } from "./storefront-planning";
import { planIndustryStructure, type IndustryDecision } from "./industry-planning";
import {
  applySitePlan, applySkeletonCandidate, planSite, reviewSitePlan, type DesignPlan, type DesignPlanningOptions,
} from "./storefront-workflow";
import { contrastWithWhite, evaluateSiteQuality, forgeStorefront, persistSkillArtifacts, SKILL_QUALITY_ARTIFACT_FILE } from "./site-designer-skill";
import { collectSkeletonSamples, type SkeletonPageFetcher, type SkeletonSampleSet } from "./skeleton-library";
import { lacksSourcedSpecs, syncSpecGapsToSupplement } from "./site-supplement";

export const BUILD_RUN_ARTIFACT_FILE = "build-run.json";
export const MAX_REWORK_ROUNDS = 2;

/** 七类职责的固定执行顺序与展示名称，编号与 Agent 架构页一致。 */
export const BUILD_ROLES: ReadonlyArray<{ role: BuildRoleId; code: string; name: string }> = [
  { role: "fact-dossier-agent", code: "AGT-01", name: "资料核验与事实解析" },
  { role: "reference-style-agent", code: "AGT-02", name: "参考站采集与视觉 DNA" },
  { role: "media-curator-agent", code: "AGT-03", name: "视觉素材与配图管理" },
  { role: "industry-architect-agent", code: "AGT-04", name: "行业结构设计" },
  { role: "ia-cro-planner-agent", code: "AGT-05", name: "信息架构与转化规划" },
  { role: "ui-forge-agent", code: "AGT-06", name: "前端精修与双态锻造" },
  { role: "critic-qa-agent", code: "AGT-07", name: "独立复核与质量审稿" },
];

type StepOutputs = Record<string, string | number | boolean | undefined>;

/** 去掉未取值的字段，运行记录只保存已产生的标量产出。 */
function definedOutputs(outputs: StepOutputs = {}) {
  return Object.fromEntries(Object.entries(outputs).filter(([, v]) => v !== undefined)) as Record<string, string | number | boolean>;
}

interface StepResult<T> {
  value: T;
  status?: BuildRoleStep["status"];
  contract?: BuildRoleStep["contract"];
  quality?: BuildRoleStep["quality_status"];
  summary: string;
  outputs?: StepOutputs;
  note?: string;
}

interface ForgeOutcome {
  draft: CompiledTenantSite;
  appliedPreset?: string;
  aiApplied: boolean;
  realPhotosCount: number;
  generatedVisualsCount: number;
}

/** 返工可切换的首页骨架：候选清单、已试过的编号、当前采用的编号与本轮试编译选出的编号。 */
export interface SkeletonReworkState {
  candidates: SkeletonCandidate[];
  tried: string[];
  current: string;
  next?: string;
}

/** 返工时责任职责可修改的建站中间态。 */
export interface ReworkContext {
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
  skeleton?: SkeletonReworkState;
}

/** 责任职责的返工函数，返回实际执行的动作；空数组表示无法自动处理。 */
export type ReworkFixer = (ctx: ReworkContext, findings: BuildFinding[]) => string[];

/** 参考站职责的产出：蓝图与可公开的采集摘要。 */
export interface ReferenceStepResult {
  blueprint: TemplateBlueprint;
  summary: string;
  outputs?: StepOutputs;
  skipped?: boolean;
  record?: { url: string; mode: string; collected_at: string; digest: string; stylesheets_count?: number;
    engine?: string; attempts?: Array<{ engine: string; ok: boolean; ms: number; error?: string }> };
}

export interface SiteBuildRequest {
  workspaceRoot: string;
  slug: string;
  mode: SiteBuildRun["mode"];
  source: SiteBuildRun["source"];
  dossier: EnterpriseDossier;
  /** 资料解析阶段发现、需客户补齐的事实标签。 */
  pendingFacts?: string[];
  /** 参考站职责：建站时抓取并分析参考页，重编时读取已存蓝图。 */
  collectReference: () => Promise<ReferenceStepResult>;
  /** 参考站完成后、写入素材前的权限与占用核验。 */
  preflight?: () => void;
  /** 素材职责：把资料包内实拍图写入 raw-media 并绑定到档案。 */
  curateMedia?: (candidate: TenantWorkspacePaths) => void;
  control?: BuildControl;
  designOverrides?: { primaryColor?: string; accentColor?: string };
  editedLayers?: readonly BlueprintLayer[];
  planning?: DesignPlanningOptions;
  forceTemplateSync?: boolean;
  /** 工作区写入后执行，用于保存资料原件、参考记录等。 */
  afterWrite?: (paths: TenantWorkspacePaths, record?: ReferenceStepResult["record"]) => void;
  /** 默认新建与按画像重建会自动返工；重编与对话优化只记录发现。 */
  reworkEnabled?: boolean;
  /** 覆盖结构规划职责的决策来源，对话优化用它传入已解读的版式选择。 */
  planner?: () => Promise<{ plan: DesignPlan; summary?: string; outputs?: StepOutputs }>;
  /** layout-only 只应用版式与配色后编译，不做主题预设与文案精修。 */
  forgeMode?: "full" | "layout-only";
  /** 是否让复核职责调用模型做规划复审，默认开启。 */
  modelReview?: boolean;
  /** 覆盖默认返工函数，便于在隔离环境验证熔断。 */
  fixers?: Partial<Record<BuildRoleId, ReworkFixer>>;
  /** 骨架库样本不足时实时抓取标杆站结构；不提供时只用缓存库。 */
  crawlSkeletonSample?: SkeletonPageFetcher;
}

export interface SiteBuildResult {
  site: CompiledTenantSite;
  quality: SiteSkillQualitySummary;
  run: SiteBuildRun;
  workspace: ProvisionWorkspaceResult;
}

const PRIMARY_MIN_CONTRAST = 4.5;
const ACCENT_MIN_CONTRAST = 3;
const HERO_TEXT_MIN_CONTRAST = 4.5;

/** WCAG 相对亮度；无法解析的颜色按白色处理。 */
function luminance(hex: string) {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return 1;
  const ch = (i: number) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
}

/** 两种颜色的 WCAG 对比度。 */
export function contrastBetween(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** 首屏文字与实际背景的对比度：dark-tech 为浅字压暗夜底，banner/editorial-fullbleed 为白字压主色，其余为正文色压表面色。 */
export function heroTextContrast(tokens: TemplateBlueprint["designTokens"]) {
  if (tokens.surfaceMood === "dark-tech") {
    return { text: "#F8FAFC", background: ["#090E1A"], ratio: contrastBetween("#F8FAFC", "#090E1A") };
  }
  if (tokens.heroVariant === "banner") {
    return { text: "#FFFFFF", background: [tokens.primaryColor, tokens.accentColor],
      ratio: Math.min(contrastWithWhite(tokens.primaryColor), contrastWithWhite(tokens.accentColor)) };
  }
  if (tokens.heroVariant === "editorial-fullbleed") {
    return { text: "#FFFFFF", background: [tokens.primaryColor], ratio: contrastWithWhite(tokens.primaryColor) };
  }
  const background = tokens.surfaceColor ?? "#FFFFFF";
  const text = tokens.textColor ?? "#0F172A";
  return { text, background: [background], ratio: contrastBetween(text, background) };
}

/** 把交付门禁的阻断文字归到责任职责，并标明能否由总控自动返工。 */
const BLOCKER_RULES: Array<{ match: RegExp; code: string; owner: BuildRoleId; auto: boolean }> = [
  { match: /首页未突出服装系列|首页缺少参数选型入口/, code: "home-featured", owner: "ia-cro-planner-agent", auto: true },
  { match: /商品图片或图片来源不符/, code: "media-source", owner: "media-curator-agent", auto: false },
  { match: /复核记录|原件|联络信息或客户背书|产品清单缺项|逐款复核|款号、品类|品名或描述偏离|尺寸、材质或属性|缺少数值规格|待人工核验/, code: "facts", owner: "fact-dossier-agent", auto: false },
  { match: /实测/, code: "browser-check", owner: "critic-qa-agent", auto: false },
  { match: /质量分低于/, code: "quality-score", owner: "critic-qa-agent", auto: false },
  { match: /图文或分类卡片|关键参数缺失|询盘|SEO\/GEO|断链|语言回链/, code: "render", owner: "ui-forge-agent", auto: false },
];

/** 将质量评估结果与总控自有的对比度门禁合并为带责任归属的发现清单。 */
export function classifyFindings(blockers: string[], blueprint: TemplateBlueprint, known: BuildFinding[] = []): BuildFinding[] {
  const findings: BuildFinding[] = blockers.map((message) => {
    const exact = known.find(f => f.message === message);
    if (exact) return exact;
    const rule = BLOCKER_RULES.find((r) => r.match.test(message));
    return rule
      ? { code: rule.code, owner: rule.owner, message, auto_fix: rule.auto }
      : { code: "other", owner: "critic-qa-agent", message, auto_fix: false };
  });
  const { primaryColor, accentColor } = blueprint.designTokens;
  const primary = contrastWithWhite(primaryColor);
  const accent = contrastWithWhite(accentColor);
  if (primary < PRIMARY_MIN_CONTRAST) {
    findings.push({ code: "contrast-primary", owner: "ui-forge-agent", auto_fix: true,
      message: `主色 ${primaryColor} 与白色对比度 ${primary.toFixed(2)}，低于 ${PRIMARY_MIN_CONTRAST}` });
  }
  if (accent < ACCENT_MIN_CONTRAST) {
    findings.push({ code: "contrast-accent", owner: "ui-forge-agent", auto_fix: true,
      message: `强调色 ${accentColor} 与白色对比度 ${accent.toFixed(2)}，低于 ${ACCENT_MIN_CONTRAST}` });
  }
  const hero = heroTextContrast(blueprint.designTokens);
  if (hero.ratio < HERO_TEXT_MIN_CONTRAST) {
    const banner = blueprint.designTokens.heroVariant === "banner";
    findings.push({ code: "contrast-hero", owner: "ui-forge-agent", auto_fix: banner,
      message: `首屏文字 ${hero.text} 与背景 ${hero.background.join("→")} 对比度 ${hero.ratio.toFixed(2)}，低于 ${HERO_TEXT_MIN_CONTRAST}` });
  }
  return findings.map(describeFinding);
}

/** 结合硬性业务门禁，已在角色阶段逐款展开的问题不再重复统计汇总项。 */
export function buildFindings(quality: ReturnType<typeof evaluateSiteQuality>, blueprint: TemplateBlueprint,
  dossier: EnterpriseDossier, paths: TenantWorkspacePaths, conflicts: BuildFinding[] = []) {
  const findings = classifyFindings(quality.blockers, blueprint, quality.findings)
    .filter(item => !/^(缺少数值规格：|待人工核验：)/.test(item.message));
  const copy = catalogFindings(dossier, existsSync(join(paths.dossierDir, "catalog-review.json")));
  const all = [...findings, ...factGaps(dossier), ...mediaGaps(dossier, paths), ...copy, ...highlightFindings(dossier, paths.dossierDir), ...conflicts].map(describeFinding);
  return [...new Map(all.map(item => [item.id, item])).values()];
}

/** 前端锻造返工：保持色相逐步压暗主色与强调色，直到满足对比度门禁。 */
const forgeFixer: ReworkFixer = ({ dossier, blueprint }, findings) => {
  const actions = findings.some(f => f.code === "catalog-copy" || f.code === "category-copy") ? repairCatalogCopy(dossier, findings) : [];
  const tokens = blueprint.designTokens;
  if (findings.some((f) => f.code === "contrast-primary")) {
    const next = ensureContrastOnWhite(tokens.primaryColor, tokens.primaryColor);
    if (next !== tokens.primaryColor) { tokens.primaryColor = next; actions.push("darken-primary"); }
  }
  if (findings.some((f) => f.code === "contrast-accent")) {
    const next = ensureContrastOnWhite(tokens.accentColor, tokens.accentColor);
    if (next !== tokens.accentColor) { tokens.accentColor = next; actions.push("darken-accent"); }
  }
  // banner 首屏白字落在渐变两端，两端都要达到正文对比度。
  if (findings.some((f) => f.code === "contrast-hero") && tokens.heroVariant === "banner") {
    for (const key of ["primaryColor", "accentColor"] as const) {
      const next = ensureContrastOnWhite(tokens[key], tokens[key]);
      if (next !== tokens[key]) { tokens[key] = next; actions.push("darken-hero-" + (key === "primaryColor" ? "primary" : "accent")); }
    }
  }
  return actions;
};

/** 结构规划返工：质量分不达标时换用总控试编译选出的更好骨架；把行业要求的首页入口区块移到主视觉之后。 */
const plannerFixer: ReworkFixer = ({ dossier, blueprint, skeleton }, findings) => {
  const actions = findings.some(f => f.code === "catalog-hero") ? repairCatalogHero(dossier) : [];
  const next = skeleton?.next ? skeleton.candidates.find((c) => c.id === skeleton.next) : undefined;
  if (skeleton && next && findings.some((f) => f.code === "quality-score")) {
    skeleton.current = next.id;
    applySkeletonCandidate(blueprint, next);
    actions.push("skeleton:" + next.id);
  }
  if (!findings.some((f) => f.code === "home-featured")) return actions;
  const wanted = dossier.industry === "apparel" ? "ProductShowcaseGridBlock"
    : dossier.industry === "components" ? "ComparisonMatrixBlock" : undefined;
  const home = blueprint.pageLayouts.find((l) => l.pageType === "home");
  if (!wanted || !home) return actions;
  const rest = home.sections.filter((id) => id !== wanted);
  const heroIndex = rest.indexOf("HeroMetricsBlock");
  rest.splice(heroIndex + 1, 0, wanted);
  if (rest.join() === home.sections.join()) return actions;
  home.sections = rest;
  return [...actions, "feature:" + wanted];
};

type SkeletonPrep = Omit<BuildSkeletonRecord, "chosen" | "chosen_by" | "switches" | "trials">;

/** 预编译出有内容的首页区块，检索骨架样本（缓存为主、不足时实时补充）并融合出 2–3 个候选。 */
async function prepareSkeletons(dossier: EnterpriseDossier, blueprint: TemplateBlueprint, generator: SiteGeneratorEngine,
  fetchPage?: SkeletonPageFetcher, signal?: AbortSignal): Promise<SkeletonPrep> {
  const probe = structuredClone(blueprint);
  Reflect.deleteProperty(probe.designTokens, "storefrontSkeleton");
  let available: string[] = [...HOME_SKELETON_BODY_BLOCKS];
  try {
    const preview = generator.compileSiteManifest(structuredClone(dossier), probe);
    const home = preview.pages.find((p) => p.route === "/" + preview.defaultLocale);
    if (home) available = home.blocks.map((b) => b.blockType);
  } catch {
    // 预编译失败时按全部区块可用处理，锻造职责会再次编译校验。
  }
  const features = skeletonFeatures({ ...dossier, industry: dossier.industry ?? detectDossierIndustry(dossier) }, available);
  let set: SkeletonSampleSet = { samples: [], librarySamples: 0, liveSamples: 0, liveSkipped: [] };
  try {
    set = await collectSkeletonSamples(features, { fetchPage, signal });
  } catch {
    signal?.throwIfAborted();
  }
  const { candidates, futurePatterns } = fuseSkeletonCandidates(set.samples, features);
  return {
    library_samples: set.librarySamples,
    live_samples: set.liveSamples,
    live_skipped: set.liveSkipped.slice(0, 10),
    sources: set.samples.slice(0, 10).map(({ id, url, source, archetype, captured_at }) => ({ id, url, source, archetype, captured_at })),
    candidates,
    future_patterns: futurePatterns,
  };
}

const DEFAULT_FIXERS: Partial<Record<BuildRoleId, ReworkFixer>> = {
  "ui-forge-agent": forgeFixer,
  "ia-cro-planner-agent": plannerFixer,
};

/** 原地恢复对象内容，保留调用方持有的引用。 */
function restoreInPlace<T extends object>(target: T, snapshot: T) {
  for (const key of Object.keys(target)) Reflect.deleteProperty(target, key);
  Object.assign(target, structuredClone(snapshot));
}

/** 统计档案中带出处与实拍图的数量，作为事实与素材职责的公开产出摘要。 */
function mediaOutputs(dossier: EnterpriseDossier): StepOutputs {
  const real = (path?: string) => Boolean(path && !path.endsWith(".svg"));
  return {
    hero_photo: real(dossier.heroMedia?.path),
    factory_photos: (dossier.factoryMedia ?? []).filter((m) => real(m.path)).length,
    products_with_photos: dossier.products.filter((p) => p.mediaAssets.some((m) => real(m.path))).length,
    products_total: dossier.products.length,
  };
}

/** 按固定顺序调度七类职责完成建站，派发返工并写入工作区与运行记录。 */
export async function runSiteBuild(request: SiteBuildRequest): Promise<SiteBuildResult> {
  const journal = new BuildJournal(request, BUILD_ROLES);
  try {
    journal.start();
    return await executeBuild(request, journal);
  } catch (error) {
    journal.fail(error);
    throw error;
  }
}

/** 总控只处理受信任的结构化输入。候选工程与每个阶段的输出都在运行私有目录。 */
async function executeBuild(request: SiteBuildRequest, journal: BuildJournal): Promise<SiteBuildResult> {
  const { workspaceRoot, slug, mode, dossier } = request;
  const { candidate: paths, source } = journal.files;
  const generator = new SiteGeneratorEngine();
  const started = Date.parse(journal.data.started_at);
  const steps = journal.steps;
  const signal = journal.control.signal ?? request.planning?.signal;
  let plan: DesignPlan | undefined;
  let blueprint: TemplateBlueprint;
  let skeletonPrep: SkeletonPrep | undefined;
  let skeletonState: SkeletonReworkState | undefined;
  let conflicts: BuildFinding[] = [];

  /** 在每个职责边界落盘工作状态。复用已确认的步骤，失败阶段从上一个检查点继续。 */
  async function step<T>(role: BuildRoleId, round: number, run: () => Promise<StepResult<T>> | StepResult<T>): Promise<T> {
    const index = BUILD_ROLES.findIndex(r => r.role === role);
    const meta = BUILD_ROLES[index];
    const at = Date.now();
    const base = { role, code: meta.code, name: meta.name, round, started_at: new Date(at).toISOString() };
    const label = (round ? "返工 " + round + " · " : "") + meta.name;
    await journal.progress(label);
    signal?.throwIfAborted();
    try {
      const saved = round ? undefined : journal.restore<{
        dossier: EnterpriseDossier; blueprint?: TemplateBlueprint; plan?: DesignPlan; skeletonPrep?: SkeletonPrep;
        skeletonState?: SkeletonReworkState; conflicts: BuildFinding[]; value: T;
      }>(index + 1, role);
      if (saved) {
        restoreInPlace(dossier, EnterpriseDossierSchema.parse(saved.dossier));
        if (saved.blueprint) blueprint = TemplateBlueprintSchema.parse(saved.blueprint);
        plan = saved.plan;
        skeletonPrep = saved.skeletonPrep;
        skeletonState = saved.skeletonState;
        conflicts = saved.conflicts;
        await journal.progress(label + " · 复用检查点");
        return saved.value;
      }
      const result = await run();
      signal?.throwIfAborted();
      journal.record({
        ...base, status: result.status ?? "passed", contract: result.contract ?? "passed",
        quality_status: result.quality ?? (result.status === "skipped" ? "unchecked" : "passed"),
        duration_ms: Date.now() - at, summary: result.summary.slice(0, 300), outputs: definedOutputs(result.outputs),
        ...(result.note ? { note: result.note.slice(0, 500) } : {}),
      }, { dossier, blueprint, plan, skeletonPrep, skeletonState, conflicts, value: result.value });
      await journal.progress(label + " · 完成");
      return result.value;
    } catch (error) {
      steps.push({ ...base, status: "failed", contract: error instanceof Error && error.message.includes("契约") ? "failed" : "skipped",
        quality_status: "unchecked", duration_ms: Date.now() - at, summary: "执行中断", outputs: {} });
      throw error;
    }
  }

  // AGT-01 事实：档案必须通过契约，量化参数逐条带出处。
  await step("fact-dossier-agent", 0, () => {
    const parsed = EnterpriseDossierSchema.safeParse(dossier);
    if (!parsed.success) throw new Error("企业档案未通过契约校验");
    const gaps = factGaps(dossier);
    const skus = dossier.products.filter(p => p.sku).length;
    const specs = dossier.products.flatMap((p) => p.specs);
    const sourced = specs.filter((s) => s.verifiedSource?.trim()).length;
    return {
      value: undefined,
      quality: gaps.length ? "blocked" : request.pendingFacts?.length ? "review" : "passed",
      summary: `${skus} 个款号、${dossier.products.length - skus} 个系列、${dossier.categories.length} 个分类，${specs.length ? sourced + "/" + specs.length + " 条参数带出处" : "缺少带出处的数值参数"}`,
      outputs: {
        products: dossier.products.length, skus, product_lines: dossier.products.length - skus,
        categories: dossier.categories.length,
        locales: dossier.locales.length,
        sourced_specs: sourced,
        specs_total: specs.length,
        pending_facts: request.pendingFacts?.length ?? 0,
        fact_blockers: gaps.length,
      },
      ...(request.pendingFacts?.length ? { note: "待补充：" + request.pendingFacts.join("、") } : {}),
    };
  });

  // AGT-02 参考站：只输出设计令牌与区块结构，蓝图须通过契约。
  const referenceStep = await step("reference-style-agent", 0, async () => {
    const reference = await request.collectReference();
    if (!TemplateBlueprintSchema.safeParse(reference.blueprint).success) throw new Error("设计蓝图未通过契约校验");
    return {
      value: { blueprint: reference.blueprint, record: reference.record },
      status: reference.skipped ? "skipped" : "passed",
      summary: reference.summary,
      outputs: {
        primary_color: reference.blueprint.designTokens.primaryColor,
        accent_color: reference.blueprint.designTokens.accentColor,
        page_layouts: reference.blueprint.pageLayouts.length,
        ...reference.outputs,
      },
    };
  });

  blueprint = referenceStep.blueprint;
  request.preflight?.();

  // AGT-03 素材：资料包实拍图入库并绑定，档案仍须通过契约。
  await step("media-curator-agent", 0, async () => {
    request.curateMedia?.(paths);
    const matched = await reconcileProductPhotos(dossier, paths);
    conflicts = matched.conflicts;
    if (!EnterpriseDossierSchema.safeParse(dossier).success) throw new Error("素材绑定后企业档案未通过契约校验");
    const gaps = mediaGaps(dossier, paths);
    const outputs = mediaOutputs(dossier);
    const skus = dossier.products.filter(p => p.sku);
    const withPhotos = skus.filter(p => p.mediaAssets.some(m => !/\.svg$/i.test(m.path))).length;
    outputs.skus_with_photos = withPhotos;
    outputs.skus_total = skus.length;
    outputs.layout_verified = matched.confirmed;
    outputs.layout_bound = matched.bound;
    outputs.media_blockers = gaps.length + conflicts.length;
    return {
      value: undefined,
      quality: gaps.length || conflicts.length ? "blocked" : withPhotos < skus.length || (!skus.length && !outputs.products_with_photos) ? "review" : "passed",
      status: request.curateMedia || matched.bound || matched.confirmed ? "passed" : "skipped",
      summary: `${skus.length ? withPhotos + "/" + skus.length + " 个款号有实拍图" : outputs.products_with_photos + " 个系列有实拍图"}，原件匹配 ${matched.confirmed + matched.bound}，工厂实景 ${outputs.factory_photos} 张`,
      outputs,
      ...(request.curateMedia || matched.confirmed || matched.bound ? {} : { note: "核对档案现有素材" }),
    };
  });

  const rebuild = mode === "rebuild";
  // AGT-04 行业结构：按行业白名单与资料事实挑选专题页，模型只能在可用页中排序，结果写入蓝图。
  const industry = await step<IndustryDecision | undefined>("industry-architect-agent", 0, async () => {
    if (rebuild || request.planner) {
      const kept = blueprint.industryPlan;
      return {
        value: undefined, status: "skipped", contract: "skipped",
        summary: kept ? `沿用已存行业结构：${kept.pages.join("、") || "无专题页"}` : "沿用已存结构，不新增专题页",
      };
    }
    const decided = await planIndustryStructure(dossier, {
      aiMode: request.planning?.aiMode, signal, beforeModel: journal.control.beforeModel,
    });
    applyIndustryPlan(blueprint, decided.plan);
    if (!TemplateBlueprintSchema.safeParse(blueprint).success) throw new Error("行业结构写入后设计蓝图未通过契约校验");
    const fallback = decided.status !== "fresh";
    const pages = decided.plan.pages;
    return {
      value: decided,
      status: fallback ? "skipped" : "passed",
      contract: fallback ? "skipped" : "passed",
      summary: `行业 ${decided.plan.industry}，${pages.length ? "专题页 " + pages.join("、") : "资料不足以支撑专题页"}（${fallback ? "按行业默认优先级" : "模型从 " + decided.brief.available.length + " 个可用页中挑选"}）`,
      outputs: {
        industry: decided.plan.industry, industry_pages: pages.length, available_pages: decided.brief.available.length,
        chosen_by: decided.plan.chosenBy, ...(decided.engine ? { engine: decided.engine } : {}),
      },
      ...(fallback ? { note: `行业结构状态：${decided.status}` } : {}),
    };
  });

  // AGT-05 规划：只接受白名单枚举回执，未配置模型时回退本地确定性规则。
  await step("ia-cro-planner-agent", 0, async () => {
    if (rebuild) {
      return { value: undefined, status: "skipped", contract: "skipped", summary: "重编沿用已存版式，不重新规划" };
    }
    if (request.planner) {
      const decided = await request.planner();
      plan = decided.plan;
      if (plan.selection && !planReceiptSchema.shape.selection.safeParse(plan.selection).success) throw new Error("规划回执未通过契约校验");
      return {
        value: undefined,
        contract: plan.selection ? "passed" : "skipped",
        summary: decided.summary ?? "按对话决定调整版式",
        outputs: { planning: plan.planning, layout_editable: plan.layoutEditable, ...(plan.engine ? { engine: plan.engine } : {}), ...decided.outputs },
      };
    }
    if (!blueprint.sourceUrl && !blueprint.reference) {
      skeletonPrep = await prepareSkeletons(dossier, blueprint, generator, request.crawlSkeletonSample, signal);
    }
    plan = await planSite(dossier, blueprint, { ...(request.planning ?? {}), skeletonCandidates: skeletonPrep?.candidates, signal, beforeModel: journal.control.beforeModel });
    const valid = !plan.selection || planReceiptSchema.shape.selection.safeParse(plan.selection).success;
    if (!valid) throw new Error("规划回执未通过契约校验");
    if (plan.skeleton) skeletonState = { candidates: plan.skeleton.candidates, tried: [plan.skeleton.chosen], current: plan.skeleton.chosen };
    const fallback = plan.planning !== "fresh" && plan.planning !== "reused";
    const skeletonText = plan.skeleton
      ? `骨架 ${plan.skeleton.chosen}（${plan.skeleton.chosenBy === "model" ? "模型从 " + plan.skeleton.candidates.length + " 个候选中挑选" : "按本地匹配分"}）`
      : "";
    return {
      value: undefined,
      status: fallback ? "skipped" : "passed",
      contract: plan.selection ? "passed" : "skipped",
      summary: [skeletonText, plan.selection
        ? `路径 ${plan.selection.journey}，版式 ${plan.selection.layout}，首屏 ${plan.selection.hero}`
        : skeletonText ? "" : "未采用模型规划，按本地确定性规则排版"].filter(Boolean).join("；"),
      outputs: {
        planning: plan.planning, layout_editable: plan.layoutEditable, ...(plan.engine ? { engine: plan.engine } : {}),
        ...(plan.skeleton ? { skeleton: plan.skeleton.chosen, skeleton_by: plan.skeleton.chosenBy } : {}),
        ...(skeletonPrep ? { skeleton_samples: skeletonPrep.library_samples, skeleton_live: skeletonPrep.live_samples } : {}),
      },
      ...(fallback ? { note: `规划状态：${plan.planning}` } : {}),
    };
  });

  // AGT-06 锻造：精修主题与文案、应用规划并预编译，编译清单须通过契约。
  const forged = await step<ForgeOutcome>("ui-forge-agent", 0, async () => {
    const previewed = mode === "replan" ? previewHighlights(dossier, paths.dossierDir) : 0;
    if (plan && request.forgeMode === "layout-only") {
      const { primaryColor, accentColor } = request.designOverrides ?? {};
      if (primaryColor) blueprint.designTokens.primaryColor = primaryColor;
      if (accentColor) blueprint.designTokens.accentColor = accentColor;
      applySitePlan(plan, blueprint);
      const draft = generator.compileSiteManifest(dossier, blueprint);
      if (!CompiledTenantSiteSchema.safeParse(draft).success) throw new Error("编译清单未通过契约校验");
      return {
        value: { draft, appliedPreset: undefined, aiApplied: false, realPhotosCount: 0, generatedVisualsCount: 0 },
        summary: `仅应用版式与配色，编译 ${draft.pages.length} 个页面`,
        outputs: { pages: draft.pages.length, hero: blueprint.designTokens.heroVariant, cards: blueprint.designTokens.cardStyle,
          primary_color: blueprint.designTokens.primaryColor, accent_color: blueprint.designTokens.accentColor },
      };
    }
    if (rebuild || !plan) {
      const draft = generator.compileSiteManifest(dossier, blueprint);
      if (!CompiledTenantSiteSchema.safeParse(draft).success) throw new Error("编译清单未通过契约校验");
      return {
        value: { draft, appliedPreset: undefined, aiApplied: false, realPhotosCount: 0, generatedVisualsCount: 0 },
        summary: `按已存档案编译 ${draft.pages.length} 个页面`,
        outputs: { pages: draft.pages.length, locales: draft.locales.length, draft_highlights: previewed },
      };
    }
    const result = await forgeStorefront({
      ...(request.planning ?? {}), signal,
      workspaceRoot, dossier, blueprint, rawMediaDir: paths.rawMediaDir, designOverrides: request.designOverrides,
    }, plan);
    if (!CompiledTenantSiteSchema.safeParse(result.draft).success) throw new Error("编译清单未通过契约校验");
    return {
      value: result,
      summary: `编译 ${result.draft.pages.length} 个页面，主题 ${result.appliedPreset}，合成图版 ${result.generatedVisualsCount} 幅`,
      outputs: {
        pages: result.draft.pages.length,
        draft_highlights: previewed,
        categories: dossier.categories.length,
        preset: result.appliedPreset,
        generated_visuals: result.generatedVisualsCount,
        real_photos: result.realPhotosCount,
        ai_refined: result.aiApplied,
      },
    };
  });

  /** 以当前档案与指定蓝图运行五维质量评估，默认使用正式蓝图。 */
  if (existsSync(paths.rawMediaDir)) cpSync(paths.rawMediaDir, paths.sitePublicMediaDir, { recursive: true });
  const review = (quality: ReturnType<typeof evaluateSiteQuality>, bp = blueprint) =>
    buildFindings(quality, bp, dossier, paths, conflicts);
  const evaluate = (site: CompiledTenantSite, bp: TemplateBlueprint = blueprint) => evaluateSiteQuality({
    dossier, blueprint: bp, site, workspaceRoot: journal.files.dir,
    appliedPreset: forged.appliedPreset,
    aiRefined: forged.aiApplied || (plan?.applied.length ?? 0) > 0,
    realPhotosCount: forged.realPhotosCount,
    generatedVisualsCount: forged.generatedVisualsCount,
  });

  // AGT-07 复核：规划复审、五维质量评估与对比度门禁，产出带归属的发现。
  let { site, evaluated, findings } = await step("critic-qa-agent", 0, async () => {
    const reviewed = plan && request.modelReview !== false
      ? await reviewSitePlan(plan, dossier, blueprint, forged.draft, signal, journal.control.beforeModel) : forged.draft;
    signal?.throwIfAborted();
    const quality = evaluate(reviewed);
    const found = review(quality);
    return {
      quality: found.length ? "blocked" : "passed",
      value: { site: reviewed, evaluated: quality, findings: found },
      summary: `质量分 ${quality.totalScore}，发现 ${found.length} 项（可自动返工 ${found.filter((f) => f.auto_fix).length} 项）`,
      outputs: {
        score: quality.totalScore,
        findings: found.length,
        auto_fixable: found.filter((f) => f.auto_fix).length,
        ...(plan ? { review_status: plan.reviewStatus } : {}),
      },
    };
  });

  const rework: BuildReworkRound[] = [];
  const fixers = { ...DEFAULT_FIXERS, ...request.fixers };
  const reworkEnabled = request.reworkEnabled ?? (mode === "create" || mode === "replan");
  const switches: BuildSkeletonRecord["switches"] = [];
  const trials: BuildSkeletonRecord["trials"] = [];

  /** 质量分不达标时逐个试编译未试过的骨架候选，返回分数更高且问题不增加的最佳候选；都不更好时返回 undefined。 */
  const trialSkeletons = (state: SkeletonReworkState) => {
    let best: { id: string; score: number; findings: number } | undefined;
    for (const candidate of state.candidates.filter((c) => !state.tried.includes(c.id))) {
      state.tried.push(candidate.id);
      const bp = structuredClone(blueprint);
      applySkeletonCandidate(bp, candidate);
      try {
        const quality = evaluate(generator.compileSiteManifest(dossier, bp), bp);
        const count = review(quality, bp).length;
        trials.push({ id: candidate.id, score: quality.totalScore, findings: count, adopted: false });
        const better = count <= findings.length && (quality.totalScore > evaluated.totalScore || count < findings.length);
        if (better && (!best || quality.totalScore > best.score || (quality.totalScore === best.score && count < best.findings))) {
          best = { id: candidate.id, score: quality.totalScore, findings: count };
        }
      } catch {
        trials.push({ id: candidate.id, score: 0, findings: 0, adopted: false });
      }
    }
    if (best) trials.find((t) => t.id === best!.id)!.adopted = true;
    return best;
  };

  for (let round = 1; reworkEnabled && round <= MAX_REWORK_ROUNDS; round++) {
    let fixable = findings.filter((f) => f.auto_fix && fixers[f.owner]);
    // 定向返工优先；没有可直接修复的问题而质量分仍不达标时，才换用试编译后更好的骨架候选。
    if (!fixable.length && skeletonState && fixers["ia-cro-planner-agent"] && findings.some((f) => f.code === "quality-score")) {
      const best = trialSkeletons(skeletonState);
      if (best) {
        skeletonState.next = best.id;
        fixable = findings.filter((f) => f.code === "quality-score")
          .map((f) => ({ ...f, owner: "ia-cro-planner-agent" as const, auto_fix: true }));
      }
    }
    if (!fixable.length) break;
    const snapshot = { dossier: structuredClone(dossier), blueprint: structuredClone(blueprint) };
    const before = JSON.stringify(snapshot);
    const previousSkeleton = skeletonState?.current;
    const owners = [...new Set(fixable.map((f) => f.owner))];
    const dispatched: BuildReworkRound["dispatched"] = [];
    for (const owner of owners) {
      const assigned = fixable.filter((f) => f.owner === owner);
      const actions = await step(owner, round, () => {
        const done = fixers[owner]!({ dossier, blueprint, skeleton: skeletonState }, assigned);
        return {
          value: done,
          status: done.length ? "passed" : "skipped",
          contract: EnterpriseDossierSchema.safeParse(dossier).success && TemplateBlueprintSchema.safeParse(blueprint).success ? "passed" : "failed",
          quality: "unchecked",
          summary: done.length ? `返工 ${done.join("、")}` : "无可执行的自动返工",
          outputs: { findings: assigned.length, actions: done.length },
        };
      });
      dispatched.push({ role: owner, findings: assigned.map((f) => f.code), actions });
      if (steps.at(-1)?.contract === "failed") break;
    }
    if (skeletonState) delete skeletonState.next;
    if (steps.at(-1)?.contract === "failed") {
      restoreInPlace(dossier, snapshot.dossier);
      restoreInPlace(blueprint, snapshot.blueprint);
      if (skeletonState && previousSkeleton) skeletonState.current = previousSkeleton;
      rework.push({ round, dispatched, outcome: "rolled-back", score_before: evaluated.totalScore,
        score_after: evaluated.totalScore, blockers_before: findings.length, blockers_after: findings.length });
      break;
    }
    if (JSON.stringify({ dossier, blueprint }) === before) {
      rework.push({ round, dispatched, outcome: "unchanged", score_before: evaluated.totalScore,
        score_after: evaluated.totalScore, blockers_before: findings.length, blockers_after: findings.length });
      break;
    }
    const next = await step("critic-qa-agent", round, () => {
      const compiled = generator.compileSiteManifest(dossier, blueprint);
      if (!CompiledTenantSiteSchema.safeParse(compiled).success) throw new Error("返工后编译清单未通过契约校验");
      const quality = evaluate(compiled);
      const found = review(quality);
      return {
        quality: found.length ? "blocked" : "passed",
        value: { site: compiled, evaluated: quality, findings: found },
        summary: `返工后质量分 ${quality.totalScore}，剩余 ${found.length} 项`,
        outputs: { score: quality.totalScore, findings: found.length },
      };
    });
    // 分数与对比度会随修正而改变，其余问题按证据标识比较，避免同数量的新风险漏判。
    const newRisk = next.findings.some(f => !findings.some(prev => prev.id === f.id ||
      ((f.code === "quality-score" || f.code.startsWith("contrast-")) && prev.code === f.code)));
    const worse = newRisk || next.findings.length > findings.length || next.evaluated.totalScore < evaluated.totalScore;
    const outcome = worse ? "rolled-back" :
      next.findings.length < findings.length || next.evaluated.totalScore > evaluated.totalScore ? "improved" : "unchanged";
    rework.push({
      round, dispatched, outcome,
      score_before: evaluated.totalScore, score_after: next.evaluated.totalScore,
      blockers_before: findings.length, blockers_after: next.findings.length,
    });
    if (skeletonState && previousSkeleton && previousSkeleton !== skeletonState.current) {
      switches.push({ round, from: previousSkeleton, to: skeletonState.current, outcome: worse ? "rolled-back" :
        next.evaluated.totalScore > evaluated.totalScore || next.findings.length < findings.length ? "improved" : "unchanged" });
    }
    if (worse) {
      restoreInPlace(dossier, snapshot.dossier);
      restoreInPlace(blueprint, snapshot.blueprint);
      if (skeletonState && previousSkeleton) skeletonState.current = previousSkeleton;
      break;
    }
    ({ site, evaluated, findings } = next);
  }
  if (plan?.skeleton && skeletonState && skeletonState.current !== plan.skeleton.chosen) {
    plan.skeleton = { ...plan.skeleton, chosen: skeletonState.current, chosenBy: "rework" };
  }
  await journal.progress("构建隔离候选并复验");
  const written = generator.provisionWorkspace({
    workspaceRoot: journal.files.dir, dossier, blueprint, forceTemplateSync: request.forceTemplateSync,
  });
  evaluated = evaluate(written.site);
  findings = review(evaluated);
  const specGaps = dossier.products.filter(lacksSourcedSpecs).map(p => p.sku || p.slug);
  const outcome = findings.length === 0 && evaluated.deliverable ? "deliverable" : "blocked";
  const grade = outcome === "blocked" && evaluated.deliverable ? "未放行 · 需核验" : evaluated.grade;
  const quality = { ...evaluated.contractSummary, grade, deliverable: outcome === "deliverable", delivery_blockers: findings.map(f => f.message) };
  if (plan) persistSkillArtifacts(paths.artifactsDir, plan, quality);
  const skeletonRecord: BuildSkeletonRecord | undefined = skeletonPrep && plan?.skeleton ? {
    ...skeletonPrep, chosen: plan.skeleton.chosen, chosen_by: plan.skeleton.chosenBy, switches, trials,
  } : undefined;

  const finished = Date.now();
  let result: SiteBuildRun | undefined;
  const finalize = () => {
    signal?.throwIfAborted();
    if (sourceRevision(source) !== journal.input) throw new AdminHttpError(409, "建站期间资料已变化，请重新提交");
    request.preflight?.();
    pinLiveVersion(source);
    // 首次开通只预留域名并创建编辑工程；有正式版本的重建不触碰其工程和企业事实。
    if (mode === "create" || !existsSync(source.dossierFile)) {
      generator.provisionWorkspace({ workspaceRoot, dossier, blueprint, forceTemplateSync: request.forceTemplateSync });
      if (existsSync(paths.rawMediaDir)) {
        cpSync(paths.rawMediaDir, source.rawMediaDir, { recursive: true });
        cpSync(paths.rawMediaDir, source.sitePublicMediaDir, { recursive: true });
      }
      request.afterWrite?.(source, referenceStep.record);
      for (const rel of ["raw/materials", "catalog-review.json"]) {
        const original = join(source.dossierDir, rel);
        if (existsSync(original)) cpSync(original, join(paths.dossierDir, rel), { recursive: true });
      }
      writeJson(paths.dossierFile, dossier);
      writeWorkspaceBlueprint(paths, blueprint);
    } else if (mode === "optimize") {
      writeWorkspaceBlueprint(source, blueprint, request.editedLayers);
    }
    if (mode !== "optimize") syncSpecGapsToSupplement(source, dossier);
    const run = SiteBuildRunSchema.parse({
    schema_version: 1,
    run_id: journal.data.run_id,
    actor: journal.control.actor,
    input_hash: sourceRevision(source),
    candidate_hash: candidateRevision(paths),
    parent_run_id: journal.control.parent,
    engines: [
      ...(industry?.engine && industry.runId ? [{ stage: "industry", engine: industry.engine, run_id: industry.runId }] : []),
      ...(plan?.engine && plan.runId ? [{ stage: "planning", engine: plan.engine, run_id: plan.runId }] : []),
      ...(plan?.review ? [{ stage: "review", engine: plan.review.engine, run_id: plan.review.runId }] : []),
    ],
    slug,
    mode,
    source: request.source,
    started_at: new Date(started).toISOString(),
    finished_at: new Date(finished).toISOString(),
    duration_ms: finished - started,
    outcome,
    max_rework_rounds: MAX_REWORK_ROUNDS,
    steps,
    rework,
    open_findings: findings,
    ...(skeletonRecord ? { skeleton: skeletonRecord } : {}),
    ...(specGaps ? { spec_gaps: specGaps.slice(0, 500) } : {}),
    quality: { total_score: evaluated.totalScore, grade, deliverable: outcome === "deliverable" },
  } satisfies SiteBuildRun);
    if (plan && mode !== "replan") persistSkillArtifacts(source.artifactsDir, plan, quality);
    else if (plan) writeJson(join(source.artifactsDir, SKILL_QUALITY_ARTIFACT_FILE), quality);
    writeJson(join(source.artifactsDir, BUILD_RUN_ARTIFACT_FILE), run);
    journal.finish(run);
    result = run;
  };
  if (journal.control.commit) await journal.control.commit(finalize, outcome);
  else finalize();
  if (!result) throw new AdminHttpError(409, "任务已停止，未保存候选");
  return { site: written.site, quality, run: result, workspace: written };
}

/** 读取站点最近一次建站记录；旧站点没有记录或文件损坏时返回 undefined。 */
export function readSiteBuildRun(workspaceRoot: string, slug: string): SiteBuildRun | undefined {
  const file = join(resolveTenantWorkspacePaths(workspaceRoot, slug).artifactsDir, BUILD_RUN_ARTIFACT_FILE);
  if (!existsSync(file)) return undefined;
  try {
    const parsed = SiteBuildRunSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** 汇总多站建站记录，得到各职责的执行、返工与遗留问题统计。 */
export function summarizeBuildRuns(runs: SiteBuildRun[]): AgentBuildStats {
  const sorted = [...runs].sort((a, b) => b.finished_at.localeCompare(a.finished_at));
  return {
    runs_total: runs.length,
    deliverable: runs.filter((r) => r.outcome === "deliverable").length,
    blocked: runs.filter((r) => r.outcome === "blocked").length,
    rework_rounds_total: runs.reduce((sum, r) => sum + r.rework.length, 0),
    roles: BUILD_ROLES.map(({ role }) => {
      const own = runs.flatMap((r) => r.steps.filter((s) => s.role === role));
      return {
        role,
        runs: own.filter((s) => s.round === 0).length,
        passed: own.filter((s) => s.status === "passed").length,
        skipped: own.filter((s) => s.status === "skipped").length,
        failed: own.filter((s) => s.status === "failed").length,
        rework_dispatches: runs.reduce((sum, r) => sum + r.rework.filter((w) => w.dispatched.some((d) => d.role === role)).length, 0),
        open_findings: runs.reduce((sum, r) => sum + r.open_findings.filter((f) => f.owner === role).length, 0),
        average_ms: own.length ? Math.round(own.reduce((sum, s) => sum + s.duration_ms, 0) / own.length) : 0,
      };
    }),
    recent: sorted.slice(0, 8).map((r) => ({
      slug: r.slug,
      outcome: r.outcome,
      finished_at: r.finished_at,
      rework_rounds: r.rework.length,
      open_findings: r.open_findings.length,
    })),
  };
}
