/**
 * @file 建站总控：以确定性代码按固定顺序调度六类专业职责，逐步做契约校验、计时与记录，
 * 再把质量门禁发现的问题派回责任职责定向返工（最多 2 轮），最终落盘 build-run.json。
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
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
  type CompiledTenantSite,
  type EnterpriseDossier,
  type SiteBuildRun,
  type SiteSkillQualitySummary,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  ensureContrastOnWhite,
  resolveTenantWorkspacePaths,
  type ProvisionWorkspaceResult,
  type TenantWorkspacePaths,
} from "@siteforge/generator";
import { planReceiptSchema } from "./storefront-planning";
import { planSite, reviewSitePlan, type DesignPlan, type DesignPlanningOptions } from "./storefront-workflow";
import { contrastWithWhite, evaluateSiteQuality, forgeStorefront, persistSkillArtifacts } from "./site-designer-skill";

export const BUILD_RUN_ARTIFACT_FILE = "build-run.json";
export const MAX_REWORK_ROUNDS = 2;

/** 六类职责的固定执行顺序与展示名称，编号与 Agent 架构页一致。 */
export const BUILD_ROLES: ReadonlyArray<{ role: BuildRoleId; code: string; name: string }> = [
  { role: "fact-dossier-agent", code: "AGT-01", name: "资料核验与事实解析" },
  { role: "reference-style-agent", code: "AGT-02", name: "参考站采集与视觉 DNA" },
  { role: "media-curator-agent", code: "AGT-03", name: "视觉素材与配图管理" },
  { role: "ia-cro-planner-agent", code: "AGT-04", name: "信息架构与转化规划" },
  { role: "ui-forge-agent", code: "AGT-05", name: "前端精修与双态锻造" },
  { role: "critic-qa-agent", code: "AGT-06", name: "独立复核与质量审稿" },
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

/** 返工时责任职责可修改的建站中间态。 */
export interface ReworkContext {
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
}

/** 责任职责的返工函数，返回实际执行的动作；空数组表示无法自动处理。 */
export type ReworkFixer = (ctx: ReworkContext, findings: BuildFinding[]) => string[];

/** 参考站职责的产出：蓝图与可公开的采集摘要。 */
export interface ReferenceStepResult {
  blueprint: TemplateBlueprint;
  summary: string;
  outputs?: StepOutputs;
  skipped?: boolean;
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
  curateMedia?: () => void;
  designOverrides?: { primaryColor?: string; accentColor?: string };
  planning?: DesignPlanningOptions;
  forceTemplateSync?: boolean;
  /** 工作区写入后执行，用于保存资料原件、参考记录等。 */
  afterWrite?: (paths: TenantWorkspacePaths) => void;
  /** 默认仅新建站点自动返工；重编沿用已存档案，只记录发现。 */
  reworkEnabled?: boolean;
  /** 覆盖默认返工函数，便于在隔离环境验证熔断。 */
  fixers?: Partial<Record<BuildRoleId, ReworkFixer>>;
}

export interface SiteBuildResult {
  site: CompiledTenantSite;
  quality: SiteSkillQualitySummary;
  run: SiteBuildRun;
  workspace: ProvisionWorkspaceResult;
}

const PRIMARY_MIN_CONTRAST = 4.5;
const ACCENT_MIN_CONTRAST = 3;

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
export function classifyFindings(blockers: string[], blueprint: TemplateBlueprint): BuildFinding[] {
  const findings: BuildFinding[] = blockers.map((message) => {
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
  return findings;
}

/** 前端锻造返工：保持色相逐步压暗主色与强调色，直到满足对比度门禁。 */
const forgeFixer: ReworkFixer = ({ blueprint }, findings) => {
  const actions: string[] = [];
  const tokens = blueprint.designTokens;
  if (findings.some((f) => f.code === "contrast-primary")) {
    const next = ensureContrastOnWhite(tokens.primaryColor, tokens.primaryColor);
    if (next !== tokens.primaryColor) { tokens.primaryColor = next; actions.push("darken-primary"); }
  }
  if (findings.some((f) => f.code === "contrast-accent")) {
    const next = ensureContrastOnWhite(tokens.accentColor, tokens.accentColor);
    if (next !== tokens.accentColor) { tokens.accentColor = next; actions.push("darken-accent"); }
  }
  return actions;
};

/** 结构规划返工：把行业要求的首页入口区块移到主视觉之后。 */
const plannerFixer: ReworkFixer = ({ dossier, blueprint }, findings) => {
  if (!findings.some((f) => f.code === "home-featured")) return [];
  const wanted = dossier.industry === "apparel" ? "ProductShowcaseGridBlock"
    : dossier.industry === "components" ? "ComparisonMatrixBlock" : undefined;
  const home = blueprint.pageLayouts.find((l) => l.pageType === "home");
  if (!wanted || !home) return [];
  const rest = home.sections.filter((id) => id !== wanted);
  const heroIndex = rest.indexOf("HeroMetricsBlock");
  rest.splice(heroIndex + 1, 0, wanted);
  if (rest.join() === home.sections.join()) return [];
  home.sections = rest;
  return ["feature:" + wanted];
};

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

/** 按固定顺序调度六类职责完成建站，派发返工并写入工作区与运行记录。 */
export async function runSiteBuild(request: SiteBuildRequest): Promise<SiteBuildResult> {
  const { workspaceRoot, slug, mode, dossier } = request;
  const paths = resolveTenantWorkspacePaths(workspaceRoot, slug);
  const generator = new SiteGeneratorEngine();
  const started = Date.now();
  const steps: BuildRoleStep[] = [];
  const signal = request.planning?.signal;

  /** 计时执行单个职责并记录状态；出错时原样抛出，保留调用方的错误码。 */
  async function step<T>(role: BuildRoleId, round: number, run: () => Promise<StepResult<T>> | StepResult<T>): Promise<T> {
    const meta = BUILD_ROLES.find((r) => r.role === role)!;
    const at = Date.now();
    const base = { role, code: meta.code, name: meta.name, round, started_at: new Date(at).toISOString() };
    try {
      const result = await run();
      steps.push({
        ...base,
        status: result.status ?? "passed",
        contract: result.contract ?? "passed",
        duration_ms: Date.now() - at,
        summary: result.summary.slice(0, 300),
        outputs: definedOutputs(result.outputs),
        ...(result.note ? { note: result.note.slice(0, 500) } : {}),
      });
      return result.value;
    } catch (error) {
      steps.push({
        ...base, status: "failed", contract: "skipped", duration_ms: Date.now() - at,
        summary: "执行中断", outputs: {},
        note: (error instanceof Error ? error.message : String(error)).slice(0, 500),
      });
      throw error;
    }
  }

  // AGT-01 事实：档案必须通过契约，量化参数逐条带出处。
  await step("fact-dossier-agent", 0, () => {
    const parsed = EnterpriseDossierSchema.safeParse(dossier);
    if (!parsed.success) throw new Error("企业档案未通过契约校验");
    const specs = dossier.products.flatMap((p) => p.specs);
    const sourced = specs.filter((s) => s.verifiedSource?.trim()).length;
    return {
      value: undefined,
      summary: `${dossier.products.length} 款产品、${dossier.categories.length} 个分类，${sourced}/${specs.length} 条参数带出处`,
      outputs: {
        products: dossier.products.length,
        categories: dossier.categories.length,
        locales: dossier.locales.length,
        sourced_specs: sourced,
        specs_total: specs.length,
        pending_facts: request.pendingFacts?.length ?? 0,
      },
      ...(request.pendingFacts?.length ? { note: "待补充：" + request.pendingFacts.join("、") } : {}),
    };
  });

  // AGT-02 参考站：只输出设计令牌与区块结构，蓝图须通过契约。
  const blueprint = await step("reference-style-agent", 0, async () => {
    const reference = await request.collectReference();
    if (!TemplateBlueprintSchema.safeParse(reference.blueprint).success) throw new Error("设计蓝图未通过契约校验");
    return {
      value: reference.blueprint,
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

  request.preflight?.();

  // AGT-03 素材：资料包实拍图入库并绑定，档案仍须通过契约。
  await step("media-curator-agent", 0, () => {
    request.curateMedia?.();
    if (!EnterpriseDossierSchema.safeParse(dossier).success) throw new Error("素材绑定后企业档案未通过契约校验");
    const outputs = mediaOutputs(dossier);
    return {
      value: undefined,
      status: request.curateMedia ? "passed" : "skipped",
      summary: `${outputs.products_with_photos}/${outputs.products_total} 款产品有实拍图，工厂实景 ${outputs.factory_photos} 张`,
      outputs,
      ...(request.curateMedia ? {} : { note: "本次没有资料包，仅统计档案现有素材" }),
    };
  });

  const rebuild = mode === "rebuild";
  let plan: DesignPlan | undefined;
  // AGT-04 规划：只接受白名单枚举回执，未配置模型时回退本地确定性规则。
  await step("ia-cro-planner-agent", 0, async () => {
    if (rebuild) {
      return { value: undefined, status: "skipped", contract: "skipped", summary: "重编沿用已存版式，不重新规划" };
    }
    plan = await planSite(dossier, blueprint, request.planning ?? {});
    const valid = !plan.selection || planReceiptSchema.shape.selection.safeParse(plan.selection).success;
    if (!valid) throw new Error("规划回执未通过契约校验");
    const fallback = plan.planning !== "fresh" && plan.planning !== "reused";
    return {
      value: undefined,
      status: fallback ? "skipped" : "passed",
      contract: plan.selection ? "passed" : "skipped",
      summary: plan.selection
        ? `路径 ${plan.selection.journey}，版式 ${plan.selection.layout}，首屏 ${plan.selection.hero}`
        : "未采用模型规划，按本地确定性规则排版",
      outputs: { planning: plan.planning, layout_editable: plan.layoutEditable, ...(plan.engine ? { engine: plan.engine } : {}) },
      ...(fallback ? { note: `规划状态：${plan.planning}` } : {}),
    };
  });

  // AGT-05 锻造：精修主题与文案、应用规划并预编译，编译清单须通过契约。
  const forged = await step<ForgeOutcome>("ui-forge-agent", 0, async () => {
    if (rebuild || !plan) {
      const draft = generator.compileSiteManifest(dossier, blueprint);
      if (!CompiledTenantSiteSchema.safeParse(draft).success) throw new Error("编译清单未通过契约校验");
      return {
        value: { draft, appliedPreset: undefined, aiApplied: false, realPhotosCount: 0, generatedVisualsCount: 0 },
        summary: `按已存档案编译 ${draft.pages.length} 个页面`,
        outputs: { pages: draft.pages.length, locales: draft.locales.length },
      };
    }
    const result = await forgeStorefront({
      ...(request.planning ?? {}),
      workspaceRoot, dossier, blueprint, rawMediaDir: paths.rawMediaDir, designOverrides: request.designOverrides,
    }, plan);
    if (!CompiledTenantSiteSchema.safeParse(result.draft).success) throw new Error("编译清单未通过契约校验");
    return {
      value: result,
      summary: `编译 ${result.draft.pages.length} 个页面，主题 ${result.appliedPreset}，合成图版 ${result.generatedVisualsCount} 幅`,
      outputs: {
        pages: result.draft.pages.length,
        preset: result.appliedPreset,
        generated_visuals: result.generatedVisualsCount,
        ai_refined: result.aiApplied,
      },
    };
  });

  /** 以当前档案与蓝图运行五维质量评估。 */
  const evaluate = (site: CompiledTenantSite) => evaluateSiteQuality({
    dossier, blueprint, site, workspaceRoot,
    appliedPreset: forged.appliedPreset,
    aiRefined: forged.aiApplied || (plan?.applied.length ?? 0) > 0,
    realPhotosCount: forged.realPhotosCount,
    generatedVisualsCount: forged.generatedVisualsCount,
  });

  // AGT-06 复核：规划复审、五维质量评估与对比度门禁，产出带归属的发现。
  let { site, evaluated, findings } = await step("critic-qa-agent", 0, async () => {
    const reviewed = plan ? await reviewSitePlan(plan, dossier, blueprint, forged.draft, signal) : forged.draft;
    signal?.throwIfAborted();
    const quality = evaluate(reviewed);
    const found = classifyFindings(quality.blockers, blueprint);
    return {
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
  const reworkEnabled = request.reworkEnabled ?? mode === "create";
  for (let round = 1; reworkEnabled && round <= MAX_REWORK_ROUNDS; round++) {
    const fixable = findings.filter((f) => f.auto_fix && fixers[f.owner]);
    if (!fixable.length) break;
    const snapshot = { dossier: structuredClone(dossier), blueprint: structuredClone(blueprint) };
    const before = JSON.stringify(snapshot);
    const owners = [...new Set(fixable.map((f) => f.owner))];
    const dispatched: BuildReworkRound["dispatched"] = [];
    for (const owner of owners) {
      const assigned = fixable.filter((f) => f.owner === owner);
      const actions = await step(owner, round, () => {
        const done = fixers[owner]!({ dossier, blueprint }, assigned);
        return {
          value: done,
          status: done.length ? "passed" : "skipped",
          contract: "skipped",
          summary: done.length ? `返工 ${done.join("、")}` : "无可执行的自动返工",
          outputs: { findings: assigned.length, actions: done.length },
        };
      });
      dispatched.push({ role: owner, findings: assigned.map((f) => f.code), actions });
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
      const found = classifyFindings(quality.blockers, blueprint);
      return {
        value: { site: compiled, evaluated: quality, findings: found },
        summary: `返工后质量分 ${quality.totalScore}，剩余 ${found.length} 项`,
        outputs: { score: quality.totalScore, findings: found.length },
      };
    });
    const worse = next.findings.length > findings.length || next.evaluated.totalScore < evaluated.totalScore;
    rework.push({
      round, dispatched,
      outcome: worse ? "rolled-back" : next.findings.length < findings.length ? "improved" : "unchanged",
      score_before: evaluated.totalScore, score_after: next.evaluated.totalScore,
      blockers_before: findings.length, blockers_after: next.findings.length,
    });
    if (worse) {
      restoreInPlace(dossier, snapshot.dossier);
      restoreInPlace(blueprint, snapshot.blueprint);
      break;
    }
    ({ site, evaluated, findings } = next);
  }

  if (!rebuild && plan) persistSkillArtifacts(paths.artifactsDir, plan, evaluated.contractSummary);
  const written = generator.provisionWorkspace({
    workspaceRoot, dossier, blueprint, forceTemplateSync: request.forceTemplateSync,
  });
  request.afterWrite?.(written.paths);

  const finished = Date.now();
  const run = SiteBuildRunSchema.parse({
    schema_version: 1,
    run_id: randomUUID(),
    slug,
    mode,
    source: request.source,
    started_at: new Date(started).toISOString(),
    finished_at: new Date(finished).toISOString(),
    duration_ms: finished - started,
    outcome: findings.length === 0 && evaluated.deliverable ? "deliverable" : "blocked",
    max_rework_rounds: MAX_REWORK_ROUNDS,
    steps,
    rework,
    open_findings: findings,
    quality: { total_score: evaluated.totalScore, grade: evaluated.grade, deliverable: evaluated.deliverable },
  } satisfies SiteBuildRun);
  mkdirSync(paths.artifactsDir, { recursive: true });
  writeFileSync(join(paths.artifactsDir, BUILD_RUN_ARTIFACT_FILE), JSON.stringify(run, null, 2), "utf8");
  return { site: written.site, quality: evaluated.contractSummary, run, workspace: written };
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
