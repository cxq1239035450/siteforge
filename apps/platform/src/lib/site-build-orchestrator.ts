/**
 * @file 建站总控（6-Agent 单写入者媒体感知并行 DAG）
 * @description 以确定性状态机调度 6 类单写入者专业职责：
 * - Stage 1（串行）：AGT-01 事实与证据解析（`fact-dossier-agent`，独占 `dossier.facts`）
 * - Stage 1.5（串行毫秒级媒体探测）：AGT-03 视觉素材与艺术指导（`media-art-director-agent`，独占 `dossier.media`，产出 `MediaProfile`）
 * - Stage 2（`Promise.all` 真并行，接收 Stage 1.5 `MediaProfile`）：
 *   - AGT-02 品牌文案与双语创译（`brand-copywriter-agent`，独占 `dossier.copy`）
 *   - AGT-04 全站视觉与信息架构师（`site-architect-agent`，独占 `design.json + structure.json`）
 * - Stage 3（串行 + 预览暂存）：AGT-05 双态编译与前端锻造（`ui-forge-agent`，独占 `site.json + site/`，落盘 `preview-ready.json` 解锁闭环内实测）
 * - Stage 4（`Promise.all` 真并行验证 + 定向返工闭环）：AGT-06 多模态视觉与质量审稿（`critic-qa-agent`），
 *   最多 2 轮定向返工 + 质量棘轮防退步 + 返工后回写 `web-designer-brief.json`，最终落盘 100% 诚实遥测的 `build-run.json`。
 */
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  BuildRoleStepSchema,
  CompiledTenantSiteSchema,
  EnterpriseDossierSchema,
  SiteBuildRunSchema,
  TemplateBlueprintSchema,
  normalizeBuildRoleId,
  type ActiveBuildRoleId,
  type AgentBuildStats,
  type BuildExecutionMode,
  type BuildFinding,
  type BuildReworkRound,
  type BuildRoleId,
  type BuildRoleStep,
  type BuildSkeletonRecord,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type MediaProfile,
  type SiteBuildRun,
  type SiteSkillQualitySummary,
  type SkeletonCandidate,
  type TemplateBlueprint,
  type WebDesignArchitecture,
} from "@siteforge/contracts";
import { HOME_SKELETON_BODY_BLOCKS, fuseSkeletonCandidates, skeletonFeatures } from "@siteforge/ingestor";
import {
  SiteGeneratorEngine,
  applyIndustryPlan,
  availableIndustryPages,
  detectDossierIndustry,
  ensureContrastOnWhite,
  evaluateBuildReadiness,
  resolveTenantWorkspacePaths,
  writeWorkspaceBlueprint,
  type BlueprintLayer,
  type ProvisionWorkspaceResult,
  type TenantWorkspacePaths,
} from "@siteforge/generator";
import { AdminHttpError } from "./admin-auth";
import {
  pruneUnusedLocaleKeys,
  runBrandCopywriter,
  stripAiFluffFromDossier,
  type BrandCopywriterResult,
} from "./brand-copywriter-agent";
import { candidateRevision, digest, sourceRevision, writeJson } from "./build-files";
import { describeFinding, factGaps, mediaGaps, reconcileProductPhotos } from "./build-gates";
import { BuildJournal, type BuildControl } from "./build-journal";
import {
  catalogFindings,
  highlightFindings,
  previewHighlights,
  repairCatalogCopy,
  repairCatalogHero,
} from "./catalog-repair";
import { planIndustryStructure, type IndustryDecision } from "./industry-planning";
import {
  artDirectDossierMedia,
  computeMediaProfile,
  countUniqueRealPhotos,
  reconcileCrossSlotMedia,
} from "./material-media";
import { checkQualityRatchet, readQualityRatchet, updateQualityRatchet } from "./quality-ratchet";
import { pinLiveVersion } from "./release-store";
import {
  SKILL_QUALITY_ARTIFACT_FILE,
  contrastWithWhite,
  evaluateSiteQuality,
  forgeStorefront,
  persistSkillArtifacts,
} from "./site-designer-skill";
import { lacksSourcedSpecs, syncSpecGapsToSupplement } from "./site-supplement";
import { collectSkeletonSamples, type SkeletonPageFetcher, type SkeletonSampleSet } from "./skeleton-library";
import { planReceiptSchema } from "./storefront-planning";
import {
  applySitePlan,
  applySkeletonCandidate,
  planSite,
  reviewSitePlan,
  storefrontBrief,
  type DesignPlan,
  type DesignPlanningOptions,
} from "./storefront-workflow";
import { applyLongTermPreferences } from "./tenant-preferences";
import { runVisualCritique, type VisualCritiqueResult } from "./visual-critic";
import {
  applyWebDesignArchitecture,
  persistWebDesignerBrief,
  reconcileArchitectureWithMediaProfile,
  syncArchitectureFromBlueprint,
  syncHeroVariantOverride,
} from "./web-designer-agent";

export const BUILD_RUN_ARTIFACT_FILE = "build-run.json";
export const MAX_REWORK_ROUNDS = 2;
export const STAGE_2_PARALLEL_GROUP = "stage-2-creative";
export const STAGE_4_PARALLEL_GROUP = "stage-4-verify";

/** 现役 6-Agent 媒体感知并行建站职责顺序与展示名称：Stage 1 (AGT-01) → Stage 1.5 (AGT-03) → Stage 2 (AGT-02 ∥ AGT-04) → Stage 3 (AGT-05) → Stage 4 (AGT-06)。 */
export const BUILD_ROLES: ReadonlyArray<{ role: ActiveBuildRoleId; code: string; name: string }> = [
  { role: "fact-dossier-agent", code: "AGT-01", name: "事实与证据解析" },
  { role: "media-art-director-agent", code: "AGT-03", name: "视觉素材与艺术指导" },
  { role: "brand-copywriter-agent", code: "AGT-02", name: "品牌文案与双语创译" },
  { role: "site-architect-agent", code: "AGT-04", name: "全站视觉与信息架构师" },
  { role: "ui-forge-agent", code: "AGT-05", name: "双态编译与前端锻造" },
  { role: "critic-qa-agent", code: "AGT-06", name: "多模态视觉与质量审稿" },
];

type StepOutputs = Record<string, string | number | boolean | undefined>;

/** 去掉未取值的字段，运行记录只保存已产生的标量产出。 */
function definedOutputs(outputs: StepOutputs = {}) {
  return Object.fromEntries(
    Object.entries(outputs).filter(([, v]) => v !== undefined)
  ) as Record<string, string | number | boolean>;
}

interface StepResult<T> {
  value: T;
  status?: BuildRoleStep["status"];
  contract?: BuildRoleStep["contract"];
  quality?: BuildRoleStep["quality_status"];
  executionModeUsed?: BuildExecutionMode;
  llmCalls?: number;
  parallelGroup?: string;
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
  rawMediaDir?: string;
}

/** 责任职责的返工函数，返回实际执行的动作；空数组表示无法自动处理。 */
export type ReworkFixer = (ctx: ReworkContext, findings: BuildFinding[]) => string[];

/** 设计师或参考站职责的产出：蓝图、设计师架构简报、LLM 遥测与可公开的摘要。 */
export interface ReferenceStepResult {
  blueprint: TemplateBlueprint;
  architecture?: WebDesignArchitecture;
  llmCalls?: number;
  llmEngine?: string;
  llmRunId?: string;
  summary: string;
  outputs?: StepOutputs;
  skipped?: boolean;
  record?: {
    unmatched_sections?: Array<{ suggestedBlockName: string }>;
    url: string;
    mode: string;
    collected_at: string;
    digest: string;
    stylesheets_count?: number;
    engine?: string;
    attempts?: Array<{ engine: string; ok: boolean; ms: number; error?: string }>;
  };
}

export interface SiteBuildRequest {
  workspaceRoot: string;
  slug: string;
  mode: SiteBuildRun["mode"];
  source: SiteBuildRun["source"];
  dossier: EnterpriseDossier;
  /** 资料解析阶段发现、需客户补齐的事实标签。 */
  pendingFacts?: string[];
  /** 全站架构师构思并经确认的独立整站架构方案（可选）。 */
  designArchitecture?: WebDesignArchitecture;
  /** 管理员输入的创意方向简报（可选）。 */
  designBrief?: string;
  /** 参考站/设计师职责：建站时抓取参考页或构思视觉架构（可接收 Stage 1.5 MediaProfile），重编时读取已存蓝图。 */
  collectReference: (ctx?: { mediaProfile?: MediaProfile; dossier?: EnterpriseDossier }) => Promise<ReferenceStepResult>;
  /** 参考站与素材阶段完成后的权限与占用核验。 */
  preflight?: () => void;
  /** 素材职责：把资料包内实拍图写入 raw-media 并绑定到档案。 */
  curateMedia?: (candidate: TenantWorkspacePaths) => void | Promise<void>;
  /** 可选覆盖 AGT-02 品牌文案 Agent 执行实现（接收 Stage 1.5 MediaProfile）。 */
  copywriter?: (dossier: EnterpriseDossier, mediaProfile?: MediaProfile) => Promise<BrandCopywriterResult>;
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
  /** 是否在建站闭环内启用 Playwright 浏览器验收与多模态视觉审稿，默认仅当配置或显式开启时执行。 */
  inLoopBrowserCheck?: boolean;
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
    return {
      text: "#FFFFFF",
      background: [tokens.primaryColor, tokens.accentColor],
      ratio: Math.min(contrastWithWhite(tokens.primaryColor), contrastWithWhite(tokens.accentColor)),
    };
  }
  if (tokens.heroVariant === "editorial-fullbleed") {
    return { text: "#FFFFFF", background: [tokens.primaryColor], ratio: contrastWithWhite(tokens.primaryColor) };
  }
  const background = tokens.surfaceMood === "warm-editorial" ? "#FBF9F5" : (tokens.surfaceColor ?? "#FFFFFF");
  const text = tokens.textColor ?? "#0F172A";
  return { text, background: [background], ratio: contrastBetween(text, background) };
}

/**
 * 将质量评估源头产生的结构化发现与总控自有的 WCAG 对比度门禁合并为带责任归属的发现清单。
 * 所有阻断项在源头即带明确 code 与现役 6-Agent owner。
 */
export function classifyFindings(
  blockers: string[],
  blueprint: TemplateBlueprint,
  known: BuildFinding[] = []
): BuildFinding[] {
  const knownByMessage = new Map<string, BuildFinding>();
  for (const item of known) {
    if (!knownByMessage.has(item.message)) knownByMessage.set(item.message, item);
  }
  const findings: BuildFinding[] = blockers.map((message) => {
    const exact = knownByMessage.get(message);
    if (exact) return { ...exact, owner: normalizeBuildRoleId(exact.owner) };
    if (message === "质量分低于 85") {
      return {
        code: "quality-score",
        owner: "critic-qa-agent",
        severity: "blocker",
        status: "blocked",
        message,
        auto_fix: false,
      };
    }
    return {
      code: "unstructured-gate",
      owner: "critic-qa-agent",
      severity: "blocker",
      status: "blocked",
      message,
      auto_fix: false,
    };
  });
  const { primaryColor, accentColor } = blueprint.designTokens;
  const primary = contrastWithWhite(primaryColor);
  const accent = contrastWithWhite(accentColor);
  if (primary < PRIMARY_MIN_CONTRAST) {
    findings.push({
      code: "contrast-primary",
      owner: "ui-forge-agent",
      severity: "blocker",
      status: "blocked",
      auto_fix: true,
      message: `主色 ${primaryColor} 与白色对比度 ${primary.toFixed(2)}，低于 ${PRIMARY_MIN_CONTRAST}`,
    });
  }
  if (accent < ACCENT_MIN_CONTRAST) {
    findings.push({
      code: "contrast-accent",
      owner: "ui-forge-agent",
      severity: "blocker",
      status: "blocked",
      auto_fix: true,
      message: `强调色 ${accentColor} 与白色对比度 ${accent.toFixed(2)}，低于 ${ACCENT_MIN_CONTRAST}`,
    });
  }
  const hero = heroTextContrast(blueprint.designTokens);
  if (hero.ratio < HERO_TEXT_MIN_CONTRAST) {
    findings.push({
      code: "contrast-hero",
      owner: "ui-forge-agent",
      severity: "blocker",
      status: "blocked",
      auto_fix: true,
      message: `首屏文字 ${hero.text} 与背景 ${hero.background.join("→")} 对比度 ${hero.ratio.toFixed(2)}，低于 ${HERO_TEXT_MIN_CONTRAST}`,
    });
  }
  return findings.map(describeFinding);
}

/** 统一交付阻断过滤器（编排器与 verifyCandidate 共用）：排除 warning/review 建议项，但 0 实拍图产品目录显式将 photo-missing 视为阻断。 */
export function filterBlockingFindings(
  findings: ReadonlyArray<BuildFinding>,
  dossier?: EnterpriseDossier
): BuildFinding[] {
  const zeroPhotoCatalog = Boolean(
    dossier && dossier.products.length > 0 && countUniqueRealPhotos(dossier) === 0
  );
  return findings.filter((f) => {
    if (f.severity !== "warning" && f.status !== "review") return true;
    if (zeroPhotoCatalog && f.code === "photo-missing") return true;
    return false;
  });
}

/** 结合硬性业务门禁，已在角色阶段逐款展开的问题不再重复统计汇总项。 */
export function buildFindings(
  quality: ReturnType<typeof evaluateSiteQuality>,
  blueprint: TemplateBlueprint,
  dossier: EnterpriseDossier,
  paths: TenantWorkspacePaths,
  conflicts: BuildFinding[] = []
) {
  const findings = classifyFindings(quality.blockers, blueprint, quality.findings).filter(
    (item) => !/^(缺少数值规格：|待人工核验：)/.test(item.message)
  );
  const copy = catalogFindings(dossier, existsSync(join(paths.dossierDir, "catalog-review.json"))).map((f) => ({
    ...f,
    owner: normalizeBuildRoleId(f.owner),
  }));
  const all = [
    ...findings,
    ...factGaps(dossier),
    ...mediaGaps(dossier, paths),
    ...copy,
    ...highlightFindings(dossier, paths.dossierDir),
    ...conflicts.map((f) => ({ ...f, owner: normalizeBuildRoleId(f.owner) })),
  ].map(describeFinding);
  return [...new Map(all.map((item) => [item.id, item])).values()];
}

/** 按对比度目标逐步压暗前景色直到满足与指定浅背景的 WCAG 对比度。 */
function ensureContrastOnBackground(hex: string, backgroundHex: string, fallback = "#0F172A"): string {
  if (contrastBetween(hex, backgroundHex) >= HERO_TEXT_MIN_CONTRAST) return hex;
  const darkened = ensureContrastOnWhite(hex, fallback);
  if (contrastBetween(darkened, backgroundHex) >= HERO_TEXT_MIN_CONTRAST) return darkened;
  return contrastBetween(fallback, backgroundHex) >= HERO_TEXT_MIN_CONTRAST ? fallback : "#090D16";
}

/** AGT-02 品牌文案返工：使用全仓统一 `stripAiFluffFromDossier` 清理全字段 AI 腔，清除多余语种键并修复目录占位文案。 */
const copywriterFixer: ReworkFixer = ({ dossier }, findings) => {
  const actions: string[] = [];
  if (findings.some((f) => f.code === "content-ai-fluff" || f.code === "visual-placeholder-copy")) {
    const stripped = stripAiFluffFromDossier(dossier);
    if (stripped > 0) actions.push(`strip-ai-fluff:${stripped}`);
    const pruned = pruneUnusedLocaleKeys(dossier);
    if (pruned > 0) actions.push(`prune-orphan-locales:${pruned}`);
  }
  if (findings.some((f) => f.code === "catalog-copy" || f.code === "category-copy")) {
    actions.push(...repairCatalogCopy(dossier, findings));
  }
  if (findings.some((f) => f.code === "catalog-hero")) {
    actions.push(...repairCatalogHero(dossier));
  }
  return actions;
};

/** AGT-03 媒体艺术指导返工：自动消解跨槽位撞图，并为裁切异常的产品图调整焦点坐标与抠图呈现模式。 */
const mediaFixer: ReworkFixer = ({ dossier, rawMediaDir }, findings) => {
  const actions: string[] = [];
  if (findings.some((f) => f.code === "photo-slot-collision")) {
    const res = reconcileCrossSlotMedia(dossier, rawMediaDir);
    if (res.reconciled > 0) actions.push(`reconcile-slot-collision:${res.reconciled}`);
  }
  if (findings.some((f) => f.code === "visual-image-crop")) {
    let adjusted = 0;
    for (const p of dossier.products) {
      for (const m of p.mediaAssets) {
        if (!/\.svg(?:[?#]|$)/i.test(m.path)) {
          const ratio = m.height > 0 ? m.width / m.height : 1;
          m.focalPoint = ratio < 0.95 ? "50% 22%" : "50% 50%";
          m.mediaRole = "cutout";
          adjusted += 1;
        }
      }
    }
    if (adjusted > 0) actions.push(`adjust-crop-framing:${adjusted}`);
  }
  return actions;
};

/** AGT-04 全站架构师返工：换用试编译后更优骨架（同步清理残留隐藏/自定义区块）、把行业必备区块提前并自动移出 hiddenBlocks 杜绝返工死锁。 */
const architectFixer: ReworkFixer = ({ dossier, blueprint, skeleton }, findings) => {
  const actions = findings.some((f) => f.code === "catalog-hero") ? repairCatalogHero(dossier) : [];
  const next = skeleton?.next ? skeleton.candidates.find((c) => c.id === skeleton.next) : undefined;
  if (skeleton && next && findings.some((f) => f.code === "quality-score")) {
    skeleton.current = next.id;
    applySkeletonCandidate(blueprint, next);
    syncHeroVariantOverride(blueprint);
    // 切换新骨架时清理旧原型的僵尸 hiddenBlocks 与 customBlocks，避免新旧规则打架
    delete blueprint.hiddenBlocks;
    delete blueprint.customBlocks;
    actions.push("skeleton:" + next.id);
  }
  if (!findings.some((f) => f.code === "home-featured")) return actions;
  const wanted =
    dossier.industry === "apparel"
      ? "ProductShowcaseGridBlock"
      : dossier.industry === "components"
        ? "ComparisonMatrixBlock"
        : undefined;
  const home = blueprint.pageLayouts.find((l) => l.pageType === "home");
  if (!wanted || !home) return actions;

  // P1-2 修复：同步从 hiddenBlocks 解除隐藏（含 "home:<BlockType>" 作用域键），彻底消除返工死锁
  let unhidden = false;
  if (blueprint.hiddenBlocks?.length) {
    const beforeLen = blueprint.hiddenBlocks.length;
    blueprint.hiddenBlocks = blueprint.hiddenBlocks.filter(
      (entry) => entry !== wanted && entry !== `home:${wanted}`
    );
    if (blueprint.hiddenBlocks.length < beforeLen) {
      unhidden = true;
      if (blueprint.hiddenBlocks.length === 0) delete blueprint.hiddenBlocks;
    }
  }
  const rest = home.sections.filter((id) => id !== wanted);
  const heroIndex = rest.indexOf("HeroMetricsBlock");
  rest.splice(heroIndex + 1, 0, wanted);
  const reordered = rest.join() !== home.sections.join();
  if (reordered) home.sections = rest;
  if (!reordered && !unhidden) return actions;
  return [...actions, ...(unhidden ? ["unhide:" + wanted] : []), ...(reordered ? ["feature:" + wanted] : [])];
};

/** AGT-05 前端锻造返工：跨全部首屏变体自动修复对比度，并用共享 `stripAiFluffFromDossier` 清理全档案 AI 腔与目录占位文案。 */
const forgeFixer: ReworkFixer = ({ dossier, blueprint }, findings) => {
  const actions = findings.some((f) => f.code === "catalog-copy" || f.code === "category-copy")
    ? repairCatalogCopy(dossier, findings)
    : [];
  const tokens = blueprint.designTokens;
  if (findings.some((f) => f.code === "contrast-primary")) {
    const next = ensureContrastOnWhite(tokens.primaryColor, tokens.primaryColor);
    if (next !== tokens.primaryColor) {
      tokens.primaryColor = next;
      actions.push("darken-primary");
    }
  }
  if (findings.some((f) => f.code === "contrast-accent")) {
    const next = ensureContrastOnWhite(tokens.accentColor, tokens.accentColor);
    if (next !== tokens.accentColor) {
      tokens.accentColor = next;
      actions.push("darken-accent");
    }
  }
  if (findings.some((f) => f.code === "contrast-hero")) {
    if (tokens.heroVariant === "banner") {
      for (const key of ["primaryColor", "accentColor"] as const) {
        const next = ensureContrastOnWhite(tokens[key], tokens[key]);
        if (next !== tokens[key]) {
          tokens[key] = next;
          actions.push("darken-hero-" + (key === "primaryColor" ? "primary" : "accent"));
        }
      }
    } else if (tokens.heroVariant === "editorial-fullbleed") {
      const next = ensureContrastOnWhite(tokens.primaryColor, tokens.primaryColor);
      if (next !== tokens.primaryColor) {
        tokens.primaryColor = next;
        actions.push("darken-hero-primary");
      }
    } else if (tokens.surfaceMood !== "dark-tech") {
      const bg = tokens.surfaceMood === "warm-editorial" ? "#FBF9F5" : (tokens.surfaceColor ?? "#FFFFFF");
      const curText = tokens.textColor ?? "#0F172A";
      const nextText = ensureContrastOnBackground(curText, bg, "#0F172A");
      if (nextText !== curText) {
        tokens.textColor = nextText;
        actions.push("darken-hero-text");
      }
    }
  }
  if (findings.some((f) => f.code === "content-ai-fluff") && stripAiFluffFromDossier(dossier) > 0) {
    actions.push("strip-ai-fluff");
  }
  return actions;
};

const DEFAULT_FIXERS: Partial<Record<BuildRoleId, ReworkFixer>> = {
  "brand-copywriter-agent": copywriterFixer,
  "media-art-director-agent": mediaFixer,
  "site-architect-agent": architectFixer,
  "ui-forge-agent": forgeFixer,
};

type SkeletonPrep = Omit<BuildSkeletonRecord, "chosen" | "chosen_by" | "switches" | "trials">;

/** 预编译出有内容的首页区块，检索骨架样本（缓存为主、不足时实时补充）并融合出 2–3 个候选。 */
async function prepareSkeletons(
  dossier: EnterpriseDossier,
  blueprint: TemplateBlueprint,
  generator: SiteGeneratorEngine,
  fetchPage?: SkeletonPageFetcher,
  signal?: AbortSignal
): Promise<SkeletonPrep> {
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
  const features = skeletonFeatures(
    { ...dossier, industry: dossier.industry ?? detectDossierIndustry(dossier) },
    available
  );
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
    sources: set.samples
      .slice(0, 10)
      .map(({ id, url, source, archetype, captured_at }) => ({ id, url, source, archetype, captured_at })),
    candidates,
    future_patterns: futurePatterns,
  };
}

/** 原地恢复对象内容，保留调用方持有的引用。 */
function restoreInPlace<T extends object>(target: T, snapshot: T) {
  for (const key of Object.keys(target)) Reflect.deleteProperty(target, key);
  Object.assign(target, structuredClone(snapshot));
}

/** 将 AGT-02 独占产出的文案切片（含 sectionCopy / rfqCopy / subVertical 与清洗后的 applications）无冲突合并回主 dossier，绝不触碰媒体字段。 */
function mergeCopySlice(target: EnterpriseDossier, copyDraft: EnterpriseDossier): void {
  target.brandName = structuredClone(copyDraft.brandName);
  if (copyDraft.subVertical && !target.subVertical) {
    target.subVertical = copyDraft.subVertical;
  }
  if (copyDraft.sectionCopy) {
    target.sectionCopy = structuredClone(copyDraft.sectionCopy);
  }
  if (copyDraft.rfqCopy) {
    target.rfqCopy = structuredClone(copyDraft.rfqCopy);
  }
  if (copyDraft.valueProposition) {
    target.valueProposition = structuredClone(copyDraft.valueProposition);
  }
  if (copyDraft.companyProfile && target.companyProfile) {
    target.companyProfile.summary = structuredClone(copyDraft.companyProfile.summary);
  }
  if (copyDraft.highlights && target.highlights) {
    for (let i = 0; i < Math.min(target.highlights.length, copyDraft.highlights.length); i += 1) {
      target.highlights[i].title = structuredClone(copyDraft.highlights[i].title);
      target.highlights[i].description = structuredClone(copyDraft.highlights[i].description);
    }
  }
  for (const srcCat of copyDraft.categories) {
    const dstCat = target.categories.find((c) => c.slug === srcCat.slug);
    if (!dstCat) continue;
    dstCat.names = structuredClone(srcCat.names);
    if (srcCat.descriptions) dstCat.descriptions = structuredClone(srcCat.descriptions);
  }
  for (const srcProd of copyDraft.products) {
    const dstProd = target.products.find((p) => p.slug === srcProd.slug);
    if (!dstProd) continue;
    dstProd.names = structuredClone(srcProd.names);
    dstProd.summaries = structuredClone(srcProd.summaries);
    dstProd.applications = structuredClone(srcProd.applications);
    for (let i = 0; i < Math.min(dstProd.specs.length, srcProd.specs.length); i += 1) {
      dstProd.specs[i].label = structuredClone(srcProd.specs[i].label);
    }
    if (dstProd.attributes && srcProd.attributes) {
      for (let i = 0; i < Math.min(dstProd.attributes.length, srcProd.attributes.length); i += 1) {
        dstProd.attributes[i].label = structuredClone(srcProd.attributes[i].label);
        dstProd.attributes[i].value = structuredClone(srcProd.attributes[i].value);
      }
    }
    for (let i = 0; i < Math.min(dstProd.faqs.length, srcProd.faqs.length); i += 1) {
      dstProd.faqs[i].question = structuredClone(srcProd.faqs[i].question);
      dstProd.faqs[i].answer = structuredClone(srcProd.faqs[i].answer);
    }
  }
  if (copyDraft.caseStudies && target.caseStudies) {
    for (let i = 0; i < Math.min(target.caseStudies.length, copyDraft.caseStudies.length); i += 1) {
      target.caseStudies[i].title = structuredClone(copyDraft.caseStudies[i].title);
      target.caseStudies[i].summary = structuredClone(copyDraft.caseStudies[i].summary);
      target.caseStudies[i].outcome = structuredClone(copyDraft.caseStudies[i].outcome);
    }
  }
  if (copyDraft.resources && target.resources) {
    for (let i = 0; i < Math.min(target.resources.length, copyDraft.resources.length); i += 1) {
      target.resources[i].title = structuredClone(copyDraft.resources[i].title);
      if (copyDraft.resources[i].description) {
        target.resources[i].description = structuredClone(copyDraft.resources[i].description);
      }
    }
  }
  if (copyDraft.testimonials && target.testimonials) {
    for (let i = 0; i < Math.min(target.testimonials.length, copyDraft.testimonials.length); i += 1) {
      target.testimonials[i].quote = structuredClone(copyDraft.testimonials[i].quote);
      target.testimonials[i].role = structuredClone(copyDraft.testimonials[i].role);
    }
  }
  if (copyDraft.stories && target.stories) {
    for (let i = 0; i < Math.min(target.stories.length, copyDraft.stories.length); i += 1) {
      if (copyDraft.stories[i].eyebrow) target.stories[i].eyebrow = structuredClone(copyDraft.stories[i].eyebrow);
      target.stories[i].title = structuredClone(copyDraft.stories[i].title);
      target.stories[i].body = structuredClone(copyDraft.stories[i].body);
      if (copyDraft.stories[i].highlights) {
        target.stories[i].highlights = structuredClone(copyDraft.stories[i].highlights);
      }
    }
  }
  pruneUnusedLocaleKeys(target);
}

/** 统计档案中真实实拍图数量（与 AGT-05 / AGT-06 共用唯一去重口径）。 */
function mediaOutputs(dossier: EnterpriseDossier): StepOutputs {
  const real = (path?: string) => Boolean(path && !/\.svg(?:[?#]|$)/i.test(path));
  return {
    hero_photo: real(dossier.heroMedia?.path),
    factory_photos: (dossier.factoryMedia ?? []).filter((m) => real(m.path)).length,
    products_with_photos: dossier.products.filter((p) => p.mediaAssets.some((m) => real(m.path))).length,
    products_total: dossier.products.length,
    unique_real_photos: countUniqueRealPhotos(dossier),
  };
}

/** 按 6-Agent 单写入者并行 DAG 调度建站、定向返工并落盘运行记录。 */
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
  let blueprint!: TemplateBlueprint;
  let skeletonPrep: SkeletonPrep | undefined;
  let skeletonState: SkeletonReworkState | undefined;
  let conflicts: BuildFinding[] = [];
  let activeArchitecture: WebDesignArchitecture | undefined;
  let referenceRecord: ReferenceStepResult["record"] | undefined;
  let mediaProfile: MediaProfile | undefined;
  const engines: Array<{ stage: string; engine: string; run_id: string }> = [];
  const parallelGroups = new Set<string>();

  type CheckpointState<T> = {
    dossier: EnterpriseDossier;
    blueprint?: TemplateBlueprint;
    plan?: DesignPlan;
    skeletonPrep?: SkeletonPrep;
    skeletonState?: SkeletonReworkState;
    activeArchitecture?: WebDesignArchitecture;
    referenceRecord?: ReferenceStepResult["record"];
    mediaProfile?: MediaProfile;
    conflicts: BuildFinding[];
    value: T;
  };

  /** 在串行职责边界落盘工作状态。复用已确认的步骤，失败阶段从上一个检查点继续。 */
  async function step<T>(
    role: ActiveBuildRoleId,
    round: number,
    run: () => Promise<StepResult<T>> | StepResult<T>
  ): Promise<T> {
    const index = BUILD_ROLES.findIndex((r) => r.role === role);
    const meta = BUILD_ROLES[index];
    const at = Date.now();
    const base = { role, code: meta.code, name: meta.name, round, started_at: new Date(at).toISOString() };
    const label = (round ? "返工 " + round + " · " : "") + meta.name;
    await journal.progress(label);
    signal?.throwIfAborted();
    try {
      const saved = round ? undefined : journal.restore<CheckpointState<T>>(index + 1, role);
      if (saved) {
        restoreInPlace(dossier, EnterpriseDossierSchema.parse(saved.dossier));
        if (saved.blueprint) blueprint = TemplateBlueprintSchema.parse(saved.blueprint);
        plan = saved.plan;
        skeletonPrep = saved.skeletonPrep;
        skeletonState = saved.skeletonState;
        activeArchitecture = saved.activeArchitecture;
        referenceRecord = saved.referenceRecord;
        mediaProfile = saved.mediaProfile;
        conflicts = saved.conflicts;
        await journal.progress(label + " · 复用检查点");
        return saved.value;
      }
      const result = await run();
      signal?.throwIfAborted();
      const status = result.status ?? "passed";
      const executionModeUsed: BuildExecutionMode =
        result.executionModeUsed ?? (status === "skipped" ? "skipped" : "deterministic");
      if (result.parallelGroup) parallelGroups.add(result.parallelGroup);
      journal.record(
        {
          ...base,
          status,
          contract: result.contract ?? "passed",
          quality_status: result.quality ?? (status === "skipped" ? "unchecked" : "passed"),
          execution_mode_used: executionModeUsed,
          llm_calls: result.llmCalls ?? 0,
          ...(result.parallelGroup ? { parallel_group: result.parallelGroup } : {}),
          duration_ms: Date.now() - at,
          summary: result.summary.slice(0, 300),
          outputs: definedOutputs(result.outputs),
          ...(result.note ? { note: result.note.slice(0, 500) } : {}),
        },
        {
          dossier,
          blueprint,
          plan,
          skeletonPrep,
          skeletonState,
          activeArchitecture,
          referenceRecord,
          mediaProfile,
          conflicts,
          value: result.value,
        }
      );
      await journal.progress(label + " · 完成");
      return result.value;
    } catch (error) {
      steps.push({
        ...base,
        status: "failed",
        contract: error instanceof Error && error.message.includes("契约") ? "failed" : "skipped",
        quality_status: "unchecked",
        execution_mode_used: "deterministic",
        llm_calls: 0,
        duration_ms: Date.now() - at,
        summary: "执行中断",
        outputs: {},
      });
      throw error;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // STAGE 1 (Serial): AGT-01 事实与证据解析（独占 dossier.facts）
  // ═══════════════════════════════════════════════════════════════════════════
  const readiness = await step("fact-dossier-agent", 0, () => {
    const parsed = EnterpriseDossierSchema.safeParse(dossier);
    if (!parsed.success) throw new Error("企业档案未通过契约校验");
    const precheck = evaluateBuildReadiness(dossier, { workspacePaths: paths, checkCatalogReview: false });
    const gaps = factGaps(dossier);
    const hardGaps = gaps.filter((g) => g.severity !== "warning" && g.status !== "review");
    const skus = dossier.products.filter((p) => p.sku).length;
    const specs = dossier.products.flatMap((p) => p.specs);
    const sourced = specs.filter((s) => s.verifiedSource?.trim()).length;
    return {
      value: precheck.status,
      executionModeUsed: "deterministic",
      llmCalls: 0,
      quality: hardGaps.length ? "blocked" : gaps.length || request.pendingFacts?.length ? "review" : "passed",
      summary: `${skus} 个款号、${dossier.products.length - skus} 个系列、${dossier.categories.length} 个分类，${specs.length ? sourced + "/" + specs.length + " 条参数带出处" : "缺少带出处的数值参数"}（就绪度：${precheck.status}）`,
      outputs: {
        products: dossier.products.length,
        skus,
        product_lines: dossier.products.length - skus,
        categories: dossier.categories.length,
        locales: dossier.locales.length,
        sourced_specs: sourced,
        specs_total: specs.length,
        case_studies: dossier.caseStudies?.length ?? 0,
        resources: dossier.resources?.length ?? 0,
        testimonials: dossier.testimonials?.length ?? 0,
        stories: dossier.stories?.length ?? 0,
        pending_facts: request.pendingFacts?.length ?? 0,
        fact_blockers: hardGaps.length,
        readiness: precheck.status,
      },
      ...(request.pendingFacts?.length ? { note: "待补充：" + request.pendingFacts.join("、") } : {}),
    };
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // STAGE 1.5 (Serial ~5-25ms Media Probe): AGT-03 视觉素材与艺术指导（独占 dossier.media）
  // 在 Stage 2 并行创作前完成实拍图尺寸校准、跨槽位消撞并产出 MediaProfile，彻底打破盲交接。
  // ═══════════════════════════════════════════════════════════════════════════
  const rebuild = mode === "rebuild";
  const layoutOnlyOptimize = mode === "optimize" && request.forgeMode === "layout-only";

  mediaProfile = await step<MediaProfile>("media-art-director-agent", 0, async () => {
    if (layoutOnlyOptimize) {
      const profile = computeMediaProfile(dossier, paths.rawMediaDir);
      return {
        value: profile,
        status: "skipped",
        contract: "skipped",
        quality: "unchecked",
        executionModeUsed: "skipped",
        llmCalls: 0,
        summary: "仅局部样式优化，沿用现有媒体资产",
        outputs: {
          ...mediaOutputs(dossier),
          media_orientation: profile.productOrientation,
          dominant_product_ratio: profile.dominantProductRatio ?? 0,
        },
      };
    }
    await request.curateMedia?.(paths);
    const matched = await reconcileProductPhotos(dossier, paths);
    const artDirected = artDirectDossierMedia(dossier, paths.rawMediaDir);
    conflicts = matched.conflicts;
    if (!EnterpriseDossierSchema.safeParse(dossier).success) {
      throw new Error("素材艺术指导后企业档案未通过契约校验");
    }
    const gaps = mediaGaps(dossier, paths);
    const hardMediaGaps = filterBlockingFindings(gaps, dossier);
    const outputs = mediaOutputs(dossier);
    const skus = dossier.products.filter((p) => p.sku);
    const withPhotos = skus.filter((p) => p.mediaAssets.some((m) => !/\.svg$/i.test(m.path))).length;
    outputs.skus_with_photos = withPhotos;
    outputs.skus_total = skus.length;
    outputs.layout_verified = matched.confirmed;
    outputs.layout_bound = matched.bound;
    outputs.assets_inspected = artDirected.inspectedAssets;
    outputs.assets_framed = artDirected.updatedAssets;
    outputs.collisions_reconciled = artDirected.reconciledCollisions;
    outputs.media_blockers = hardMediaGaps.length + conflicts.length;
    outputs.media_orientation = artDirected.mediaProfile.productOrientation;
    outputs.dominant_product_ratio = artDirected.mediaProfile.dominantProductRatio ?? 0;
    outputs.has_hero_photo = artDirected.mediaProfile.hasHeroPhoto;
    outputs.has_factory_photo = artDirected.mediaProfile.hasFactoryPhoto;
    return {
      value: artDirected.mediaProfile,
      status: "passed",
      contract: "passed",
      quality:
        hardMediaGaps.length || conflicts.length
          ? "blocked"
          : gaps.length || withPhotos < skus.length || (!skus.length && !outputs.products_with_photos)
            ? "review"
            : "passed",
      executionModeUsed: "deterministic",
      llmCalls: 0,
      summary: `${skus.length ? withPhotos + "/" + skus.length + " 个款号有实拍图" : outputs.products_with_photos + " 个系列有实拍图"}，去重实拍 ${artDirected.uniqueRealPhotos} 张（画幅：${artDirected.mediaProfile.productOrientation}${artDirected.mediaProfile.dominantProductRatio ? ` ${artDirected.mediaProfile.dominantProductRatio}` : ""}），焦距校准 ${artDirected.inspectedAssets} 项${artDirected.reconciledCollisions ? `，消解撞图 ${artDirected.reconciledCollisions} 处` : ""}`,
      outputs,
    };
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // STAGE 2 (TRUE PARALLEL via Promise.all, MediaProfile-Aware):
  //   Branch A: AGT-02 品牌文案与双语创译 (owns dossier.copy)
  //   Branch B: AGT-04 全站视觉与信息架构师 (owns design.json + structure.json)
  // ═══════════════════════════════════════════════════════════════════════════
  const restoredAgt2 = journal.restore<CheckpointState<BrandCopywriterResult | undefined>>(
    3,
    "brand-copywriter-agent"
  );
  const restoredAgt4 = restoredAgt2
    ? journal.restore<CheckpointState<{ blueprint: TemplateBlueprint; architecture?: WebDesignArchitecture }>>(
        4,
        "site-architect-agent"
      )
    : undefined;

  if (restoredAgt4) {
    restoreInPlace(dossier, EnterpriseDossierSchema.parse(restoredAgt4.dossier));
    if (restoredAgt4.blueprint) blueprint = TemplateBlueprintSchema.parse(restoredAgt4.blueprint);
    plan = restoredAgt4.plan;
    skeletonPrep = restoredAgt4.skeletonPrep;
    skeletonState = restoredAgt4.skeletonState;
    activeArchitecture = restoredAgt4.activeArchitecture;
    referenceRecord = restoredAgt4.referenceRecord;
    mediaProfile = restoredAgt4.mediaProfile ?? mediaProfile;
    conflicts = restoredAgt4.conflicts;
    parallelGroups.add(STAGE_2_PARALLEL_GROUP);
  } else {
    if (restoredAgt2) {
      restoreInPlace(dossier, EnterpriseDossierSchema.parse(restoredAgt2.dossier));
      mediaProfile = restoredAgt2.mediaProfile ?? mediaProfile;
      conflicts = restoredAgt2.conflicts;
    }
    await journal.progress("阶段 2 媒体感知并行协同 · 品牌文案 ∥ 全站架构");
    signal?.throwIfAborted();
    parallelGroups.add(STAGE_2_PARALLEL_GROUP);

    const activeMediaProfile = mediaProfile ?? computeMediaProfile(dossier, paths.rawMediaDir);
    const copyDraft = structuredClone(dossier);
    const archDossier = structuredClone(dossier);

    const runCopyBranch = async () => {
      const at = Date.now();
      if (layoutOnlyOptimize) {
        return {
          at,
          duration: Date.now() - at,
          stepResult: {
            value: undefined as BrandCopywriterResult | undefined,
            status: "skipped" as const,
            contract: "skipped" as const,
            quality: "unchecked" as const,
            executionModeUsed: "skipped" as const,
            llmCalls: 0,
            parallelGroup: STAGE_2_PARALLEL_GROUP,
            summary: "仅局部样式优化，保留现有文案不变",
            outputs: { fields_updated: 0, fluff_stripped: 0, orphan_locales_removed: 0 },
          },
          copyDraft: undefined as EnterpriseDossier | undefined,
        };
      }
      const copyRes = request.copywriter
        ? await request.copywriter(copyDraft, activeMediaProfile)
        : await runBrandCopywriter(copyDraft, {
            aiMode: rebuild ? "off" : request.planning?.aiMode,
            mediaProfile: activeMediaProfile,
            signal,
            beforeModel: journal.control.beforeModel,
          });
      if (!EnterpriseDossierSchema.safeParse(copyDraft).success) {
        throw new Error("文案精修后企业档案未通过契约校验");
      }
      return {
        at,
        duration: Date.now() - at,
        stepResult: {
          value: copyRes,
          status: "passed" as const,
          contract: "passed" as const,
          quality: "passed" as const,
          executionModeUsed: copyRes.executionModeUsed,
          llmCalls: copyRes.llmCalls,
          parallelGroup: STAGE_2_PARALLEL_GROUP,
          summary: copyRes.summary,
          outputs: {
            fields_updated: copyRes.fieldsUpdated,
            fluff_stripped: copyRes.fluffStripped,
            orphan_locales_removed: copyRes.orphanLocalesRemoved,
            proof_guard_rejections: copyRes.proofGuardRejections,
            ...(copyRes.subVertical ? { sub_vertical: copyRes.subVertical } : {}),
            ...(copyRes.engine ? { engine: copyRes.engine } : {}),
          },
        },
        copyDraft,
      };
    };

    const runArchitectBranch = async () => {
      const at = Date.now();
      const reference = await request.collectReference({
        mediaProfile: activeMediaProfile,
        dossier: archDossier,
      });
      const bp = reference.blueprint;
      const refRecord = reference.record;
      // 当 reference.record 生效时，严禁设置或应用 activeArchitecture，避免半应用状态污染
      const rawArch = refRecord ? undefined : (request.designArchitecture ?? reference.architecture);
      const arch = rawArch
        ? reconcileArchitectureWithMediaProfile(rawArch, archDossier, activeMediaProfile)
        : undefined;
      let branchPlan: DesignPlan | undefined;
      let branchIndustry: IndustryDecision | undefined;
      let branchSkeletonPrep: SkeletonPrep | undefined;
      let branchSkeletonState: SkeletonReworkState | undefined;
      let llmCalls = !refRecord && reference.llmCalls ? reference.llmCalls : 0;
      const branchEngines: Array<{ stage: string; engine: string; run_id: string }> = [];
      if (!refRecord && reference.llmEngine && reference.llmRunId) {
        branchEngines.push({ stage: "architecture", engine: reference.llmEngine, run_id: reference.llmRunId });
      }

      let summary = reference.summary;
      let status: BuildRoleStep["status"] = "passed";
      let contract: BuildRoleStep["contract"] = "passed";
      const outputs: StepOutputs = {
        ...reference.outputs,
        media_aware: true,
        media_orientation: activeMediaProfile.productOrientation,
      };

      if (arch) {
        applyWebDesignArchitecture(bp, arch, archDossier, request.designOverrides, activeMediaProfile);
        const keptPages = bp.industryPlan?.pages ?? [];
        const faqInHome = !arch.home_architecture.hidden_blocks.includes("home:BuyerFaqAccordionBlock");
        const faqDesc = arch.navigation_strategy.enable_faq_page
          ? "独立页开启"
          : faqInHome
            ? "收敛至首页"
            : "按架构隐去";
        summary = `全站架构「${arch.concept_name}」（${arch.design_tokens.headerLayout ?? "default"} / ${arch.design_tokens.heroVariant}），专题页 ${keptPages.join("、") || "精简无冗余"}，内页版式 ${Object.keys(bp.innerPageLayouts ?? {}).length} 类（FAQ：${faqDesc}）`;
        Object.assign(outputs, {
          archetype: arch.archetype_id,
          ...(arch.design_grammar?.palette_family ? { palette_family: arch.design_grammar.palette_family } : {}),
          ...(arch.design_grammar?.typography_pair ? { typography_pair: arch.design_grammar.typography_pair } : {}),
          header_layout: arch.design_tokens.headerLayout,
          hero_variant: arch.design_tokens.heroVariant,
          footer_layout: arch.design_tokens.footerLayout,
          designer_engine: arch.engine,
          industry: bp.industryPlan?.industry ?? (archDossier.industry ?? detectDossierIndustry(archDossier)),
          industry_pages: keptPages.length,
          home_sections: arch.home_architecture.sections.length,
          inner_page_layouts: Object.keys(bp.innerPageLayouts ?? {}).length,
          custom_containers: arch.home_architecture.custom_blocks.length,
          pruned_blocks: arch.home_architecture.hidden_blocks.length,
        });
      } else if (request.planner) {
        const decided = await request.planner();
        branchPlan = decided.plan;
        if (branchPlan.selection && !planReceiptSchema.shape.selection.safeParse(branchPlan.selection).success) {
          throw new Error("规划回执未通过契约校验");
        }
        if (branchPlan.engine && branchPlan.runId && branchPlan.planning === "fresh") {
          llmCalls += 1;
          branchEngines.push({ stage: "planning", engine: branchPlan.engine, run_id: branchPlan.runId });
        }
        summary = decided.summary ?? "按对话决定调整版式与配色";
        Object.assign(outputs, {
          planning: branchPlan.planning,
          layout_editable: branchPlan.layoutEditable,
          ...(branchPlan.engine ? { engine: branchPlan.engine } : {}),
          ...decided.outputs,
        });
      } else if (rebuild) {
        status = reference.skipped ? "skipped" : "passed";
        contract = reference.skipped ? "skipped" : "passed";
        summary = reference.summary || "重编沿用已存视觉令牌与页面结构";
      } else {
        branchIndustry = await planIndustryStructure(archDossier, {
          aiMode: request.planning?.aiMode,
          signal,
          beforeModel: journal.control.beforeModel,
        });
        applyIndustryPlan(bp, branchIndustry.plan);
        if (branchIndustry.status === "fresh" && branchIndustry.engine && branchIndustry.runId) {
          llmCalls += 1;
          branchEngines.push({ stage: "industry", engine: branchIndustry.engine, run_id: branchIndustry.runId });
        }
        if (!bp.sourceUrl && !bp.reference) {
          branchSkeletonPrep = await prepareSkeletons(
            archDossier,
            bp,
            generator,
            request.crawlSkeletonSample,
            signal
          );
          delete bp.hiddenBlocks;
          delete bp.customBlocks;
        }
        branchPlan = await planSite(archDossier, bp, {
          ...(request.planning ?? {}),
          skeletonCandidates: branchSkeletonPrep?.candidates,
          signal,
          beforeModel: journal.control.beforeModel,
        });
        if (branchPlan.selection && !planReceiptSchema.shape.selection.safeParse(branchPlan.selection).success) {
          throw new Error("规划回执未通过契约校验");
        }
        if (branchPlan.planning === "fresh" && branchPlan.engine && branchPlan.runId) {
          llmCalls += 1;
          branchEngines.push({ stage: "planning", engine: branchPlan.engine, run_id: branchPlan.runId });
        }
        if (branchPlan.skeleton) {
          branchSkeletonState = {
            candidates: branchPlan.skeleton.candidates,
            tried: [branchPlan.skeleton.chosen],
            current: branchPlan.skeleton.chosen,
          };
        }
        const pages = branchIndustry.plan.pages;
        summary = [
          refRecord ? `参考站 ${refRecord.url}` : `行业 ${branchIndustry.plan.industry}`,
          pages.length ? `专题页 ${pages.join("、")}` : "无冗余专题页",
          branchPlan.skeleton ? `骨架 ${branchPlan.skeleton.chosen}` : "",
        ]
          .filter(Boolean)
          .join("；");
        Object.assign(outputs, {
          industry: branchIndustry.plan.industry,
          industry_pages: pages.length,
          planning: branchPlan.planning,
          layout_editable: branchPlan.layoutEditable,
          ...(branchPlan.skeleton ? { skeleton: branchPlan.skeleton.chosen, skeleton_by: branchPlan.skeleton.chosenBy } : {}),
          ...(branchSkeletonPrep ? { skeleton_samples: branchSkeletonPrep.library_samples, skeleton_live: branchSkeletonPrep.live_samples } : {}),
        });
      }

      if (!TemplateBlueprintSchema.safeParse(bp).success) {
        throw new Error("设计蓝图未通过契约校验");
      }
      outputs.primary_color = bp.designTokens.primaryColor;
      outputs.accent_color = bp.designTokens.accentColor;
      outputs.page_layouts = bp.pageLayouts.length;

      return {
        at,
        duration: Date.now() - at,
        blueprint: bp,
        architecture: arch,
        record: refRecord,
        plan: branchPlan,
        skeletonPrep: branchSkeletonPrep,
        skeletonState: branchSkeletonState,
        branchEngines,
        stepResult: {
          value: { blueprint: bp, architecture: arch },
          status,
          contract,
          quality: (status === "skipped" ? "unchecked" : "passed") as BuildRoleStep["quality_status"],
          executionModeUsed: (status === "skipped" ? "skipped" : llmCalls > 0 ? "llm" : "deterministic") as BuildExecutionMode,
          llmCalls,
          parallelGroup: STAGE_2_PARALLEL_GROUP,
          summary,
          outputs,
        },
      };
    };

    // 真正通过 Promise.all 并发执行 Stage 2 两个媒体感知单写入者职责（AGT-02 ∥ AGT-04）
    const [copyBranch, archBranch] = await Promise.all([
      restoredAgt2 ? Promise.resolve(undefined) : runCopyBranch(),
      runArchitectBranch(),
    ]);
    signal?.throwIfAborted();

    if (copyBranch?.copyDraft) {
      mergeCopySlice(dossier, copyBranch.copyDraft);
    }
    blueprint = archBranch.blueprint;
    activeArchitecture = archBranch.architecture;
    referenceRecord = archBranch.record;
    plan = archBranch.plan;
    skeletonPrep = archBranch.skeletonPrep;
    skeletonState = archBranch.skeletonState;

    if (copyBranch?.stepResult.value?.engine && copyBranch.stepResult.value.runId) {
      engines.push({
        stage: "copywriting",
        engine: copyBranch.stepResult.value.engine,
        run_id: copyBranch.stepResult.value.runId,
      });
    }
    engines.push(...archBranch.branchEngines);

    const recordParallelStep = (
      role: ActiveBuildRoleId,
      at: number,
      duration: number,
      res: StepResult<unknown>
    ) => {
      const meta = BUILD_ROLES.find((r) => r.role === role)!;
      const status = res.status ?? "passed";
      journal.record(
        {
          role,
          code: meta.code,
          name: meta.name,
          round: 0,
          status,
          contract: res.contract ?? "passed",
          quality_status: res.quality ?? (status === "skipped" ? "unchecked" : "passed"),
          execution_mode_used: res.executionModeUsed ?? (status === "skipped" ? "skipped" : "deterministic"),
          llm_calls: res.llmCalls ?? 0,
          parallel_group: STAGE_2_PARALLEL_GROUP,
          started_at: new Date(at).toISOString(),
          duration_ms: duration,
          summary: res.summary.slice(0, 300),
          outputs: definedOutputs(res.outputs),
          ...(res.note ? { note: res.note.slice(0, 500) } : {}),
        },
        {
          dossier,
          blueprint,
          plan,
          skeletonPrep,
          skeletonState,
          activeArchitecture,
          referenceRecord,
          mediaProfile,
          conflicts,
          value: res.value,
        }
      );
    };

    if (copyBranch) recordParallelStep("brand-copywriter-agent", copyBranch.at, copyBranch.duration, copyBranch.stepResult);
    recordParallelStep("site-architect-agent", archBranch.at, archBranch.duration, archBranch.stepResult);
    await journal.progress("阶段 2 媒体感知并行协同 · 完成");
  }

  request.preflight?.();

  // ═══════════════════════════════════════════════════════════════════════════
  // STAGE 3 (Forge): AGT-05 双态编译与前端锻造（独占 site.json + site/）
  // ═══════════════════════════════════════════════════════════════════════════
  const forged = await step<ForgeOutcome>("ui-forge-agent", 0, async () => {
    const previewed = mode === "replan" ? previewHighlights(dossier, paths.dossierDir) : 0;
    if (plan && request.forgeMode === "layout-only") {
      const { primaryColor, accentColor } = request.designOverrides ?? {};
      if (primaryColor) blueprint.designTokens.primaryColor = primaryColor;
      if (accentColor) blueprint.designTokens.accentColor = accentColor;
      applySitePlan(plan, blueprint);
      syncHeroVariantOverride(blueprint);
      const draft = generator.compileSiteManifest(dossier, blueprint);
      if (!CompiledTenantSiteSchema.safeParse(draft).success) throw new Error("编译清单未通过契约校验");
      return {
        value: {
          draft,
          appliedPreset: undefined,
          aiApplied: false,
          realPhotosCount: countUniqueRealPhotos(dossier),
          generatedVisualsCount: 0,
        },
        executionModeUsed: "deterministic",
        llmCalls: 0,
        summary: `仅应用版式与配色，编译 ${draft.pages.length} 个页面`,
        outputs: {
          pages: draft.pages.length,
          hero: blueprint.designTokens.heroVariant,
          cards: blueprint.designTokens.cardStyle,
          primary_color: blueprint.designTokens.primaryColor,
          accent_color: blueprint.designTokens.accentColor,
          ai_refined: false,
        },
      };
    }
    if (rebuild || (!plan && !activeArchitecture)) {
      const draft = generator.compileSiteManifest(dossier, blueprint);
      if (!CompiledTenantSiteSchema.safeParse(draft).success) throw new Error("编译清单未通过契约校验");
      return {
        value: {
          draft,
          appliedPreset: undefined,
          aiApplied: false,
          realPhotosCount: countUniqueRealPhotos(dossier),
          generatedVisualsCount: 0,
        },
        executionModeUsed: "deterministic",
        llmCalls: 0,
        summary: `按已存档案编译 ${draft.pages.length} 个页面`,
        outputs: {
          pages: draft.pages.length,
          locales: draft.locales.length,
          draft_highlights: previewed,
          real_photos: countUniqueRealPhotos(dossier),
          ai_refined: false,
        },
      };
    }
    const effectivePlan: DesignPlan = plan ?? {
      brief: storefrontBrief(dossier),
      planning: "disabled",
      applied: [],
      layoutEditable: true,
      reviewStatus: "skipped",
    };
    const result = await forgeStorefront(
      {
        ...(request.planning ?? {}),
        signal,
        workspaceRoot,
        dossier,
        blueprint,
        rawMediaDir: paths.rawMediaDir,
        designOverrides: request.designOverrides,
        preserveDesignerArchitecture: Boolean(activeArchitecture),
        designerArchetypeId: activeArchitecture?.archetype_id,
      },
      effectivePlan
    );
    // 重建时自动重新套用租户长期偏好记忆，并清理可能遮蔽 heroVariant 的冗余覆写
    if (mode === "replan") {
      const remembered = applyLongTermPreferences(source.dossierDir, blueprint.designTokens, blueprint);
      if (remembered.length) {
        result.draft = generator.compileSiteManifest(dossier, blueprint);
      }
    }
    if (!CompiledTenantSiteSchema.safeParse(result.draft).success) throw new Error("编译清单未通过契约校验");
    return {
      value: result,
      executionModeUsed: result.aiApplied ? "llm" : "deterministic",
      llmCalls: result.aiApplied ? 1 : 0,
      summary: `编译 ${result.draft.pages.length} 个页面，方案 ${result.appliedPreset}，合成图版 ${result.generatedVisualsCount} 幅`,
      outputs: {
        pages: result.draft.pages.length,
        draft_highlights: previewed,
        categories: dossier.categories.length,
        preset: result.appliedPreset,
        ...(activeArchitecture ? { archetype: activeArchitecture.archetype_id } : {}),
        generated_visuals: result.generatedVisualsCount,
        real_photos: result.realPhotosCount,
        // 100% 诚实上报：绝不把 activeArchitecture 伪报为 ai_refined: true
        ai_refined: result.aiApplied,
      },
    };
  });

  if (existsSync(paths.rawMediaDir)) cpSync(paths.rawMediaDir, paths.sitePublicMediaDir, { recursive: true });

  // ═══════════════════════════════════════════════════════════════════════════
  // STAGE 3.5 (Preview Staging): 在 Stage 4 前将隔离候选落盘并写入 preview-ready.json，
  // 彻底打破「先看图审稿、后写 site.json」的鸡生蛋死锁，解锁闭环内 Playwright 与多模态视觉审稿。
  // ═══════════════════════════════════════════════════════════════════════════
  const stagedWritten = generator.provisionWorkspace({
    workspaceRoot: journal.files.dir,
    dossier,
    blueprint,
    forceTemplateSync: request.forceTemplateSync,
  });
  forged.draft = stagedWritten.site;
  writeJson(journal.files.previewReady, {
    run_id: journal.data.run_id,
    slug,
    staged_at: new Date().toISOString(),
    generated_at: stagedWritten.site.generatedAt,
    site_hash: digest(stagedWritten.site),
  });
  const stage3Snapshot = JSON.stringify({ dossier, blueprint });
  const inLoopBrowserEnabled = request.inLoopBrowserCheck ?? process.env.SITEFORGE_IN_LOOP_BROWSER === "1";

  const review = (
    quality: ReturnType<typeof evaluateSiteQuality>,
    bp = blueprint,
    extraFindings: BuildFinding[] = []
  ) => {
    const merged = [...buildFindings(quality, bp, dossier, paths, conflicts), ...extraFindings];
    return [...new Map(merged.map((item) => [item.id, item])).values()];
  };

  const evaluate = (site: CompiledTenantSite, bp: TemplateBlueprint = blueprint) =>
    evaluateSiteQuality({
      dossier,
      blueprint: bp,
      site,
      workspaceRoot: journal.files.dir,
      appliedPreset: forged.appliedPreset,
      aiRefined: forged.aiApplied,
      realPhotosCount: forged.realPhotosCount,
      generatedVisualsCount: forged.generatedVisualsCount,
    });

  // ═══════════════════════════════════════════════════════════════════════════
  // STAGE 4 (TRUE PARALLEL Verification + Targeted Rework): AGT-06 多模态视觉与质量审稿
  // ═══════════════════════════════════════════════════════════════════════════
  let visualCritique: VisualCritiqueResult | undefined;
  let { site, evaluated, findings } = await step("critic-qa-agent", 0, async () => {
    const [staticReviewed, visualResult] = await Promise.all([
      (async () => {
        const reviewed =
          plan && request.modelReview !== false
            ? await reviewSitePlan(plan, dossier, blueprint, forged.draft, signal, journal.control.beforeModel)
            : forged.draft;
        signal?.throwIfAborted();
        const quality = evaluate(reviewed);
        return { reviewed, quality };
      })(),
      runVisualCritique({
        root: workspaceRoot,
        slug,
        runId: journal.data.run_id,
        candidatePaths: paths,
        browserDir: join(journal.files.dir, "browser"),
        inLoopBrowserCheck: inLoopBrowserEnabled,
        aiMode: request.planning?.aiMode,
        signal,
        beforeModel: journal.control.beforeModel,
      }),
    ]);

    visualCritique = visualResult;
    if (plan?.review) {
      engines.push({ stage: "review", engine: plan.review.engine, run_id: plan.review.runId });
    }
    if (visualResult.engine && visualResult.runId) {
      engines.push({ stage: "visual-critic", engine: visualResult.engine, run_id: visualResult.runId });
    }
    const found = review(staticReviewed.quality, blueprint, visualResult.findings);
    const llmCalls = (plan?.review ? 1 : 0) + visualResult.llmCalls;
    return {
      quality: found.length ? "blocked" : "passed",
      executionModeUsed: llmCalls > 0 ? "llm" : "deterministic",
      llmCalls,
      parallelGroup: STAGE_4_PARALLEL_GROUP,
      value: { site: staticReviewed.reviewed, evaluated: staticReviewed.quality, findings: found },
      summary: `质量分 ${staticReviewed.quality.totalScore}，发现 ${found.length} 项（可自动返工 ${found.filter((f) => f.auto_fix).length} 项${visualResult.browserChecked ? `，浏览器实测${visualResult.browserPassed ? "通过" : "未通过"}` : ""}）`,
      outputs: {
        score: staticReviewed.quality.totalScore,
        findings: found.length,
        auto_fixable: found.filter((f) => f.auto_fix).length,
        browser_checked: visualResult.browserChecked,
        browser_passed: visualResult.browserPassed,
        screenshots_inspected: visualResult.screenshotsInspected,
        ...(visualResult.visualScore !== undefined ? { visual_score: visualResult.visualScore } : {}),
        ...(plan ? { review_status: plan.reviewStatus } : {}),
      },
    };
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // 定向返工闭环（最多 2 轮 + 质量棘轮防退步）
  // ═══════════════════════════════════════════════════════════════════════════
  const rework: BuildReworkRound[] = [];
  const mergedFixers: Partial<Record<BuildRoleId, ReworkFixer>> = { ...DEFAULT_FIXERS, ...request.fixers };
  const resolveFixer = (role: BuildRoleId): { canonicalRole: ActiveBuildRoleId; fixer: ReworkFixer } | undefined => {
    const canonical = normalizeBuildRoleId(role);
    const direct = mergedFixers[role] ?? mergedFixers[canonical];
    if (direct) return { canonicalRole: canonical, fixer: direct };
    if (canonical === "site-architect-agent" && mergedFixers["ia-cro-planner-agent"]) {
      return { canonicalRole: canonical, fixer: mergedFixers["ia-cro-planner-agent"] };
    }
    if (canonical === "media-art-director-agent" && mergedFixers["media-curator-agent"]) {
      return { canonicalRole: canonical, fixer: mergedFixers["media-curator-agent"] };
    }
    return undefined;
  };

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
      syncHeroVariantOverride(bp);
      try {
        const quality = evaluate(generator.compileSiteManifest(dossier, bp), bp);
        const count = review(quality, bp).length;
        trials.push({ id: candidate.id, score: quality.totalScore, findings: count, adopted: false });
        const better = count <= findings.length && (quality.totalScore > evaluated.totalScore || count < findings.length);
        if (
          better &&
          (!best || quality.totalScore > best.score || (quality.totalScore === best.score && count < best.findings))
        ) {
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
    let fixable = findings.filter((f) => f.auto_fix && Boolean(resolveFixer(f.owner)));
    // 定向返工优先；没有可直接修复的问题而质量分仍不达标时，才换用试编译后更好的骨架候选。
    if (
      !fixable.length &&
      skeletonState &&
      resolveFixer("site-architect-agent") &&
      findings.some((f) => f.code === "quality-score")
    ) {
      const best = trialSkeletons(skeletonState);
      if (best) {
        skeletonState.next = best.id;
        fixable = findings
          .filter((f) => f.code === "quality-score")
          .map((f) => ({ ...f, owner: "site-architect-agent" as const, auto_fix: true }));
      }
    }
    if (!fixable.length) break;

    const snapshot = { dossier: structuredClone(dossier), blueprint: structuredClone(blueprint) };
    const before = JSON.stringify(snapshot);
    const previousSkeleton = skeletonState?.current;
    const owners = [...new Set(fixable.map((f) => normalizeBuildRoleId(f.owner)))];
    const dispatched: BuildReworkRound["dispatched"] = [];
    for (const owner of owners) {
      const assigned = fixable.filter((f) => normalizeBuildRoleId(f.owner) === owner);
      const resolved = resolveFixer(owner)!;
      const actions = await step(resolved.canonicalRole, round, () => {
        const done = resolved.fixer(
          { dossier, blueprint, skeleton: skeletonState, rawMediaDir: paths.rawMediaDir },
          assigned
        );
        return {
          value: done,
          status: done.length ? "passed" : "skipped",
          contract:
            EnterpriseDossierSchema.safeParse(dossier).success && TemplateBlueprintSchema.safeParse(blueprint).success
              ? "passed"
              : "failed",
          quality: "unchecked",
          executionModeUsed: done.length ? "deterministic" : "skipped",
          llmCalls: 0,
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
      rework.push({
        round,
        dispatched,
        outcome: "rolled-back",
        score_before: evaluated.totalScore,
        score_after: evaluated.totalScore,
        blockers_before: findings.length,
        blockers_after: findings.length,
      });
      break;
    }
    if (JSON.stringify({ dossier, blueprint }) === before) {
      rework.push({
        round,
        dispatched,
        outcome: "unchanged",
        score_before: evaluated.totalScore,
        score_after: evaluated.totalScore,
        blockers_before: findings.length,
        blockers_after: findings.length,
      });
      break;
    }
    const next = await step("critic-qa-agent", round, () => {
      const compiled = generator.compileSiteManifest(dossier, blueprint);
      if (!CompiledTenantSiteSchema.safeParse(compiled).success) throw new Error("返工后编译清单未通过契约校验");
      const quality = evaluate(compiled);
      const found = review(quality);
      return {
        quality: found.length ? "blocked" : "passed",
        executionModeUsed: "deterministic",
        llmCalls: 0,
        value: { site: compiled, evaluated: quality, findings: found },
        summary: `返工后质量分 ${quality.totalScore}，剩余 ${found.length} 项`,
        outputs: { score: quality.totalScore, findings: found.length },
      };
    });
    const newRisk = next.findings.some(
      (f) =>
        !findings.some(
          (prev) =>
            prev.id === f.id || ((f.code === "quality-score" || f.code.startsWith("contrast-")) && prev.code === f.code)
        )
    );
    const ratchetDrops =
      next.findings.length >= findings.length
        ? checkQualityRatchet(next.evaluated.dimensionScores ?? {}, evaluated.dimensionScores)
        : [];
    const worse =
      newRisk ||
      next.findings.length > findings.length ||
      next.evaluated.totalScore < evaluated.totalScore ||
      ratchetDrops.length > 0;
    const outcome = worse
      ? "rolled-back"
      : next.findings.length < findings.length || next.evaluated.totalScore > evaluated.totalScore
        ? "improved"
        : "unchanged";
    rework.push({
      round,
      dispatched,
      outcome,
      score_before: evaluated.totalScore,
      score_after: next.evaluated.totalScore,
      blockers_before: findings.length,
      blockers_after: next.findings.length,
    });
    if (skeletonState && previousSkeleton && previousSkeleton !== skeletonState.current) {
      switches.push({
        round,
        from: previousSkeleton,
        to: skeletonState.current,
        outcome: worse
          ? "rolled-back"
          : next.evaluated.totalScore > evaluated.totalScore || next.findings.length < findings.length
            ? "improved"
            : "unchanged",
      });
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
  const mutatedAfterStage3 =
    JSON.stringify({ dossier, blueprint }) !== stage3Snapshot ||
    site.generatedAt !== stagedWritten.site.generatedAt;
  const written = mutatedAfterStage3
    ? generator.provisionWorkspace({
        workspaceRoot: journal.files.dir,
        dossier,
        blueprint,
        forceTemplateSync: request.forceTemplateSync,
      })
    : stagedWritten;
  if (mutatedAfterStage3) {
    writeJson(journal.files.previewReady, {
      run_id: journal.data.run_id,
      slug,
      staged_at: new Date().toISOString(),
      generated_at: written.site.generatedAt,
      site_hash: digest(written.site),
    });
    const staleProof = join(paths.artifactsDir, "storefront.json");
    if (existsSync(staleProof)) rmSync(staleProof, { force: true });
    if (inLoopBrowserEnabled) {
      visualCritique = await runVisualCritique({
        root: workspaceRoot,
        slug,
        runId: journal.data.run_id,
        candidatePaths: paths,
        browserDir: join(journal.files.dir, "browser"),
        inLoopBrowserCheck: true,
        aiMode: request.planning?.aiMode,
        signal,
        beforeModel: journal.control.beforeModel,
      });
    } else if (visualCritique?.findings.length) {
      // 返工已改动站点但未启用闭环重抓图时，清空过期 DOM 视觉发现，等待正式浏览器复验
      visualCritique = { ...visualCritique, browserChecked: false, browserPassed: false, findings: [] };
    }
  }
  evaluated = evaluate(written.site);
  findings = review(evaluated, blueprint, visualCritique?.findings ?? []);
  const blockingFindings = filterBlockingFindings(findings, dossier);
  const specGaps = dossier.products.filter(lacksSourcedSpecs).map((p) => p.sku || p.slug);
  const outcome = blockingFindings.length === 0 && evaluated.deliverable ? "deliverable" : "blocked";
  const grade = outcome === "blocked" && evaluated.deliverable ? "未放行 · 需核验" : evaluated.grade;
  const quality = {
    ...evaluated.contractSummary,
    grade,
    deliverable: outcome === "deliverable",
    delivery_blockers: blockingFindings.map((f) => f.message),
  };

  // 同步末尾 QA 步骤遥测，保障顶层 outcome 与 steps[last] 始终一致（保留契约失败审计步不覆盖）
  const lastStep = steps.at(-1);
  if (lastStep && lastStep.contract !== "failed") {
    const finalQaOutputs = definedOutputs({
      score: evaluated.totalScore,
      findings: findings.length,
      blocking_findings: blockingFindings.length,
      auto_fixable: findings.filter((f) => f.auto_fix).length,
      browser_checked: visualCritique?.browserChecked ?? false,
      browser_passed: visualCritique?.browserPassed ?? false,
      screenshots_inspected: visualCritique?.screenshotsInspected ?? 0,
      ...(visualCritique?.visualScore !== undefined ? { visual_score: visualCritique.visualScore } : {}),
    });
    const finalQaSummary = `质量分 ${evaluated.totalScore}，发现 ${findings.length} 项（阻断 ${blockingFindings.length} 项${visualCritique?.browserChecked ? `，浏览器实测${visualCritique.browserPassed ? "通过" : "未通过"}` : ""}）`;
    if (lastStep.role === "critic-qa-agent") {
      steps[steps.length - 1] = {
        ...lastStep,
        quality_status: outcome === "deliverable" ? "passed" : "blocked",
        summary: finalQaSummary,
        outputs: { ...lastStep.outputs, ...finalQaOutputs },
      };
    } else if (lastStep.status === "skipped") {
      steps.push(
        BuildRoleStepSchema.parse({
          role: "critic-qa-agent",
          code: "AGT-06",
          name: "多模态视觉与质量审稿",
          round: Math.min(MAX_REWORK_ROUNDS, Math.max(1, lastStep.round)),
          status: "passed",
          contract: "passed",
          quality_status: outcome === "deliverable" ? "passed" : "blocked",
          execution_mode_used: "deterministic",
          llm_calls: 0,
          started_at: new Date().toISOString(),
          duration_ms: 0,
          summary: finalQaSummary,
          outputs: finalQaOutputs,
        })
      );
    }
  }
  if (plan) persistSkillArtifacts(paths.artifactsDir, plan, quality);
  else writeJson(join(paths.artifactsDir, SKILL_QUALITY_ARTIFACT_FILE), quality);
  const skeletonRecord: BuildSkeletonRecord | undefined =
    skeletonPrep && plan?.skeleton
      ? {
          ...skeletonPrep,
          chosen: plan.skeleton.chosen,
          chosen_by: plan.skeleton.chosenBy,
          switches,
          trials,
        }
      : undefined;

  const roundZeroSteps = steps.filter((s) => s.round === 0);
  const totalLlmCalls = steps.reduce((sum, s) => sum + (s.llm_calls ?? 0), 0);
  const activeAgentCount = roundZeroSteps.filter(
    (s) => s.status === "passed" && s.execution_mode_used !== "skipped"
  ).length;
  const skippedAgentCount = roundZeroSteps.filter(
    (s) => s.status === "skipped" || s.execution_mode_used === "skipped"
  ).length;

  const finished = Date.now();
  let result: SiteBuildRun | undefined;
  const finalize = () => {
    signal?.throwIfAborted();
    if (sourceRevision(source) !== journal.input) throw new AdminHttpError(409, "建站期间资料已变化，请重新提交");
    request.preflight?.();
    pinLiveVersion(source);
    if (mode === "create" || !existsSync(source.dossierFile)) {
      generator.provisionWorkspace({
        workspaceRoot,
        dossier,
        blueprint,
        forceTemplateSync: request.forceTemplateSync,
      });
      if (existsSync(paths.rawMediaDir)) {
        cpSync(paths.rawMediaDir, source.rawMediaDir, { recursive: true });
        cpSync(paths.rawMediaDir, source.sitePublicMediaDir, { recursive: true });
      }
      request.afterWrite?.(source, referenceRecord);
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
    const priorRatchet = readQualityRatchet(source.artifactsDir);
    if (evaluated.dimensionScores && (!priorRatchet || evaluated.totalScore >= priorRatchet.best_total)) {
      updateQualityRatchet(source.artifactsDir, evaluated.dimensionScores, evaluated.totalScore);
    }
    const hardGatePassed = blockingFindings.filter((f) => f.code !== "quality-score").length === 0;
    const run = SiteBuildRunSchema.parse({
      schema_version: 1,
      run_id: journal.data.run_id,
      actor: journal.control.actor,
      input_hash: sourceRevision(source),
      candidate_hash: candidateRevision(paths),
      parent_run_id: journal.control.parent,
      engines,
      slug,
      mode,
      source: request.source,
      started_at: new Date(started).toISOString(),
      finished_at: new Date(finished).toISOString(),
      duration_ms: finished - started,
      outcome,
      max_rework_rounds: MAX_REWORK_ROUNDS,
      parallel_groups: [...parallelGroups],
      total_llm_calls: totalLlmCalls,
      active_agent_count: activeAgentCount,
      skipped_agent_count: skippedAgentCount,
      steps,
      rework,
      open_findings: findings,
      ...(skeletonRecord ? { skeleton: skeletonRecord } : {}),
      ...(specGaps ? { spec_gaps: specGaps.slice(0, 500) } : {}),
      readiness_status: readiness,
      gate_passed: hardGatePassed,
      ...(evaluated.dimensionScores ? { dimension_scores: evaluated.dimensionScores } : {}),
      ...(evaluated.pageManifest
        ? {
            page_manifest: {
              passed: evaluated.pageManifest.passed,
              failed: evaluated.pageManifest.failed,
              warnings: evaluated.pageManifest.warnings,
              skipped: evaluated.pageManifest.skipped,
              sitemap_missing: evaluated.pageManifest.sitemap_missing,
              sitemap_extra: evaluated.pageManifest.sitemap_extra,
            },
          }
        : {}),
      quality: { total_score: evaluated.totalScore, grade, deliverable: outcome === "deliverable" },
    } satisfies SiteBuildRun);
    if (plan && mode !== "replan") persistSkillArtifacts(source.artifactsDir, plan, quality);
    else writeJson(join(source.artifactsDir, SKILL_QUALITY_ARTIFACT_FILE), quality);
    if (activeArchitecture) {
      // 将返工与最终蓝图改动同步回架构简报，防止后续 replan 回退到返工前的旧 hidden_blocks/配色
      const syncedArchitecture = syncArchitectureFromBlueprint(activeArchitecture, blueprint);
      persistWebDesignerBrief(paths.artifactsDir, syncedArchitecture);
      persistWebDesignerBrief(source.artifactsDir, syncedArchitecture);
    }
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

/** 汇总多站建站记录（兼容历史 7-Agent 与现役 6-Agent），得到各职责的执行、LLM 调用、返工与遗留问题统计。 */
export function summarizeBuildRuns(runs: SiteBuildRun[]): AgentBuildStats {
  const sorted = [...runs].sort((a, b) => b.finished_at.localeCompare(a.finished_at));
  const totalLlmCalls = runs.reduce(
    (sum, r) => sum + (r.total_llm_calls ?? r.steps.reduce((acc, s) => acc + (s.llm_calls ?? 0), 0)),
    0
  );
  const activeAgentAvg = runs.length
    ? Number(
        (
          runs.reduce(
            (sum, r) =>
              sum +
              (r.active_agent_count ??
                r.steps.filter((s) => s.round === 0 && s.status === "passed" && s.execution_mode_used !== "skipped")
                  .length),
            0
          ) / runs.length
        ).toFixed(1)
      )
    : 0;

  return {
    runs_total: runs.length,
    deliverable: runs.filter((r) => r.outcome === "deliverable").length,
    blocked: runs.filter((r) => r.outcome === "blocked").length,
    rework_rounds_total: runs.reduce((sum, r) => sum + r.rework.length, 0),
    total_llm_calls: totalLlmCalls,
    active_agent_avg: activeAgentAvg,
    roles: BUILD_ROLES.map(({ role }) => {
      const own = runs.flatMap((r) => r.steps.filter((s) => normalizeBuildRoleId(s.role) === role));
      return {
        role,
        runs: own.filter((s) => s.round === 0).length,
        passed: own.filter((s) => s.status === "passed").length,
        skipped: own.filter((s) => s.status === "skipped").length,
        failed: own.filter((s) => s.status === "failed").length,
        rework_dispatches: runs.reduce(
          (sum, r) => sum + r.rework.filter((w) => w.dispatched.some((d) => normalizeBuildRoleId(d.role) === role)).length,
          0
        ),
        open_findings: runs.reduce(
          (sum, r) => sum + r.open_findings.filter((f) => normalizeBuildRoleId(f.owner) === role).length,
          0
        ),
        average_ms: own.length ? Math.round(own.reduce((sum, s) => sum + s.duration_ms, 0) / own.length) : 0,
        llm_calls: own.reduce((sum, s) => sum + (s.llm_calls ?? 0), 0),
      };
    }),
    recent: sorted.slice(0, 8).map((r) => ({
      slug: r.slug,
      outcome: r.outcome,
      finished_at: r.finished_at,
      rework_rounds: r.rework.length,
      open_findings: r.open_findings.length,
      total_llm_calls: r.total_llm_calls ?? r.steps.reduce((acc, s) => acc + (s.llm_calls ?? 0), 0),
      active_agent_count:
        r.active_agent_count ??
        r.steps.filter((s) => s.round === 0 && s.status === "passed" && s.execution_mode_used !== "skipped").length,
      skipped_agent_count:
        r.skipped_agent_count ??
        r.steps.filter((s) => s.round === 0 && (s.status === "skipped" || s.execution_mode_used === "skipped")).length,
      ...(r.parallel_groups?.length ? { parallel_groups: r.parallel_groups } : {}),
    })),
  };
}
