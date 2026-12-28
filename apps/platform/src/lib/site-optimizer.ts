import { pinLiveVersion } from "./release-store";
/**
 * @file 对话优化与选区级 AI 硬作用域改版：解读管理员指令为整站枚举/配色或严格受控的局部模块补丁，经服务端硬作用域锁、核验媒体白名单与隔离候选质量门禁后应用，保留单步撤销与逐站聊天记录。
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as agentAdapter from "@siteforge/adapters/src/agent";
import {
  BlockColumnsEnum,
  BlockMediaRatioEnum,
  BlockToneEnum,
  ButtonStyleEnum,
  DensityEnum,
  FooterLayoutEnum,
  HeaderLayoutEnum,
  MediaFrameEnum,
  SectionRhythmEnum,
  SiteBuildRunSchema,
  SiteOptimizeTurnSchema,
  StorefrontSelectionSchema,
  SurfaceMoodEnum,
  TemplateBlueprintSchema,
  TypographyMoodEnum,
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  type BlockContentOverride,
  type BlockLocalStyle,
  type BlockPresentation,
  type BuildFinding,
  type ChromeOverrides,
  type CompiledBlock,
  type CompiledPage,
  type CompiledTenantSite,
  type DesignTokens,
  type EnterpriseDossier,
  type HeroSlideOverride,
  type LocaleEditScope,
  type OptimizableField,
  type PageType,
  type ScopedModulePatch,
  type ScopedOptimizeDiffItem,
  type SiteBuildRun,
  type SiteOptimizeChange,
  type SiteOptimizeHistory,
  type SiteOptimizeResult,
  type SiteOptimizeTurn,
  type StorefrontSelectionChoice,
  type StudioTargetDescriptor,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { BLOCK_VARIANT_CATALOG } from "@siteforge/blocks";
import {
  SiteGeneratorEngine,
  checkDelivery,
  compiledStructureIssue,
  flattenPageBlocks,
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
  siteStructureIssues,
  structureEditIssue,
  writeWorkspaceBlueprint,
  type BlueprintLayer,
} from "@siteforge/generator";
import { auditContentQuality } from "@siteforge/seo-geo";
import {
  recordTenantPreference,
  restoreTenantPreferencesFiles,
  snapshotTenantPreferencesFiles,
  type PreferenceScope,
  type TenantPreferencesSnapshot,
} from "./tenant-preferences";
import { syncHeroVariantOverride } from "./web-designer-agent";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { loadTenantDossier, readPendingFacts } from "./admin-service";
import { BUILD_RUN_ARTIFACT_FILE, classifyFindings, contrastBetween, readSiteBuildRun, runSiteBuild } from "./site-build-orchestrator";
import { SKILL_QUALITY_ARTIFACT_FILE, contrastWithWhite, evaluateSiteQuality } from "./site-designer-skill";
import { withSiteJobLock } from "./site-job-lock";
import { buildFiles, candidateRevision, digest, sourceRevision } from "./build-files";
import { listVerifiedSiteMedia, listVerifiedSiteMediaPaths, verifyWebpBuffer } from "./site-media-pool";
import { STOREFRONT_PLAN_FILE, currentSelection, isLayoutEditable, readEditorDesign } from "./site-profile";
import { requestBlockAdjustment, requestScopedModulePatch, requestStorefrontAdjustment } from "./storefront-planning";
import { applySitePlan, storefrontBrief, type DesignPlan } from "./storefront-workflow";

const { getAgentStatus } = agentAdapter;

const HISTORY_FILE = "optimize-history.json";
const UNDO_FILE = "optimize-undo.json";
const DARK_TECH_CANVAS = "#0B1120";
const MAX_TURNS = 50;
const MAX_SCREENSHOT_BYTES = 400 * 1024;
const HEX = /^#[0-9a-f]{6}$/i;
/** 需结合暗夜画布复核的对比度硬性问题编码。 */
const CONTRAST_ISSUE_CODES = new Set(["contrast-primary", "contrast-accent", "contrast-hero"]);
/** 编译期补丁门禁忽略的非阻断或需外部实测的既有问题编码。 */
const NON_PATCH_GATE_CODES = new Set(["quality-score", "browser-check"]);
const LAYOUT_FIELDS = ["hero", "cards", "journey", "detail"] as const;
const CHROME_TARGET_IDS = new Set([
  "chrome:utility-banner",
  "chrome:header",
  "chrome:breadcrumb",
  "chrome:footer-cta",
  "chrome:footer",
]);

/** 选区局部改版的服务端作用域锁附加断言选项。 */
export interface TargetMutationGuardOptions {
  allowChrome?: boolean;
  allowedChromeParts?: ReadonlySet<"utilityBanner" | "footerCta">;
  allowedSlideKey?: string;
  beforeDossierDigest?: string;
  afterDossierDigest?: string;
}

/** 面向 `structure.json` / `design.json` 的结构化受控补丁载荷，用于门禁验证与确定性局部改版。 */
export interface OptimizeStructuredBlueprintPatch {
  design_tokens?: Partial<DesignTokens>;
  block_variants?: Record<string, BlockPresentation>;
  block_overrides?: Record<string, BlockContentOverride>;
  chrome_overrides?: ChromeOverrides;
  hidden_blocks?: string[];
  page_layouts?: Array<{ pageType: PageType; sections: string[] }>;
}

/** 候选补丁受影响门禁校验结果。 */
export interface PatchGateValidationResult {
  ok: boolean;
  newBlockingFindings: BuildFinding[];
  rejectionReasons: string[];
  baselineScore: number;
  trialScore: number;
  baselineFindingsCount: number;
  trialFindingsCount: number;
}

/** 选区局部改版的扩展请求选项。 */
export interface OptimizeSiteOptions {
  rememberPreference?: boolean;
  scope?: PreferenceScope;
  tone?: string;
  copyDirectives?: string[];
  iaPreferences?: string[];
  terminology?: Record<string, string>;
  target?: StudioTargetDescriptor;
  localeScope?: LocaleEditScope;
  elementScreenshotBase64?: string;
  structuredPatch?: OptimizeStructuredBlueprintPatch;
}

/** 安全探测当前解析 Agent 是否支持多模态读图，兼容仅模拟文本接口的测试替身。 */
function safeAgentSupportsImages(): boolean {
  try {
    return typeof agentAdapter.agentSupportsImages === "function"
      ? agentAdapter.agentSupportsImages()
      : false;
  } catch {
    return false;
  }
}

/** 生成键顺序稳定的 JSON 序列化字符串，用于纯函数作用域断言的深度比对。 */
function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`)
    .join(",")}}`;
}

/**
 * 服务端硬作用域锁：校验一次局部改版仅变更了目标白名单内的配置键，
 * 严禁改动企业事实档案 dossier.json、designTokens、pageLayouts、customBlocks 或任意非目标区块/壳体。
 */
export function assertOnlyTargetMutated(
  beforeBlueprint: TemplateBlueprint,
  afterBlueprint: TemplateBlueprint,
  targetKeySet: ReadonlySet<string> | readonly string[],
  options: TargetMutationGuardOptions = {}
): void {
  if (
    options.beforeDossierDigest !== undefined &&
    options.afterDossierDigest !== undefined &&
    options.beforeDossierDigest !== options.afterDossierDigest
  ) {
    throw new AdminHttpError(422, "作用域锁拦截：选区局部改版禁止修改企业事实档案 dossier.json");
  }

  const allowedKeys = targetKeySet instanceof Set ? targetKeySet : new Set(targetKeySet);

  // 1. 禁止改动整站骨架、自定义区块、全局设计令牌与参考站元信息
  const immutableFields: Array<[keyof TemplateBlueprint, string]> = [
    ["templateId", "templateId"],
    ["sourceUrl", "sourceUrl"],
    ["stack", "stack"],
    ["designTokens", "designTokens"],
    ["pageLayouts", "pageLayouts"],
    ["customBlocks", "customBlocks"],
    ["innerPageLayouts", "innerPageLayouts"],
    ["industryPlan", "industryPlan"],
    ["reference", "reference"],
  ];
  for (const [field, label] of immutableFields) {
    if (stableSerialize(beforeBlueprint[field]) !== stableSerialize(afterBlueprint[field])) {
      throw new AdminHttpError(422, `作用域锁拦截：选区局部改版禁止修改 ${label}`);
    }
  }

  // 2. 校验 chromeOverrides 仅在目标为 chrome 时按允许子区变更
  const chromeKeysInSet = [...allowedKeys].filter((k) => k.startsWith("chrome:"));
  const allowChrome = options.allowChrome ?? chromeKeysInSet.length > 0;
  const beforeChrome = beforeBlueprint.chromeOverrides ?? {};
  const afterChrome = afterBlueprint.chromeOverrides ?? {};
  if (!allowChrome) {
    if (stableSerialize(beforeChrome) !== stableSerialize(afterChrome)) {
      throw new AdminHttpError(422, "作用域锁拦截：非壳体目标禁止修改 chromeOverrides");
    }
  } else {
    let allowedParts = options.allowedChromeParts;
    if (!allowedParts) {
      const derived = new Set<"utilityBanner" | "footerCta">();
      if (
        chromeKeysInSet.includes("chrome:utility-banner") ||
        chromeKeysInSet.includes("chrome:header")
      ) {
        derived.add("utilityBanner");
      }
      if (
        chromeKeysInSet.includes("chrome:footer-cta") ||
        chromeKeysInSet.includes("chrome:footer")
      ) {
        derived.add("footerCta");
      }
      if (derived.size === 0) {
        derived.add("utilityBanner");
        derived.add("footerCta");
      }
      allowedParts = derived;
    }
    for (const part of ["utilityBanner", "footerCta"] as const) {
      if (
        !allowedParts.has(part) &&
        stableSerialize(beforeChrome[part]) !== stableSerialize(afterChrome[part])
      ) {
        throw new AdminHttpError(422, `作用域锁拦截：禁止跨壳体区域修改 chromeOverrides.${part}`);
      }
    }
  }

  // 3. 校验 blockVariants 仅允许修改目标白名单内的键
  const beforeVariants = beforeBlueprint.blockVariants ?? {};
  const afterVariants = afterBlueprint.blockVariants ?? {};
  for (const key of new Set([...Object.keys(beforeVariants), ...Object.keys(afterVariants)])) {
    if (
      stableSerialize(beforeVariants[key]) !== stableSerialize(afterVariants[key]) &&
      !allowedKeys.has(key)
    ) {
      throw new AdminHttpError(422, `作用域锁拦截：禁止修改目标外区块的变体配置（${key}）`);
    }
  }

  // 4. 校验 blockOverrides 仅允许修改目标白名单内的键（轮播单帧目标还锁定其他字段与其他帧）
  const beforeOverrides = beforeBlueprint.blockOverrides ?? {};
  const afterOverrides = afterBlueprint.blockOverrides ?? {};
  for (const key of new Set([...Object.keys(beforeOverrides), ...Object.keys(afterOverrides)])) {
    if (stableSerialize(beforeOverrides[key]) === stableSerialize(afterOverrides[key])) continue;
    if (!allowedKeys.has(key)) {
      throw new AdminHttpError(422, `作用域锁拦截：禁止修改目标外区块的内容覆写（${key}）`);
    }
    if (options.allowedSlideKey) {
      const beforeEntry = beforeOverrides[key] ?? {};
      const afterEntry = afterOverrides[key] ?? {};
      const { slides: beforeSlides, ...beforeRest } = beforeEntry;
      const { slides: afterSlides, ...afterRest } = afterEntry;
      if (stableSerialize(beforeRest) !== stableSerialize(afterRest)) {
        throw new AdminHttpError(422, `作用域锁拦截：单帧 Banner 改版禁止修改所属区块的非轮播字段（${key}）`);
      }
      const beforeMap = new Map((beforeSlides ?? []).map((s) => [s.slideKey, s]));
      const afterMap = new Map((afterSlides ?? []).map((s) => [s.slideKey, s]));
      for (const slideKey of new Set([...beforeMap.keys(), ...afterMap.keys()])) {
        if (
          slideKey !== options.allowedSlideKey &&
          stableSerialize(beforeMap.get(slideKey)) !== stableSerialize(afterMap.get(slideKey))
        ) {
          throw new AdminHttpError(422, `作用域锁拦截：禁止修改非目标轮播帧（${slideKey}）`);
        }
      }
    }
  }

  // 5. 校验 hiddenBlocks 增删仅限于目标白名单内的键
  const beforeHidden = new Set(beforeBlueprint.hiddenBlocks ?? []);
  const afterHidden = new Set(afterBlueprint.hiddenBlocks ?? []);
  for (const key of new Set([...beforeHidden, ...afterHidden])) {
    if (beforeHidden.has(key) !== afterHidden.has(key) && !allowedKeys.has(key)) {
      throw new AdminHttpError(422, `作用域锁拦截：禁止修改目标外区块的显隐状态（${key}）`);
    }
  }
}

export const OPTIMIZE_FIELD_LABELS: Record<OptimizableField, string> = {
  hero: "首屏版式",
  header_layout: "页头结构",
  footer_layout: "页脚结构",
  hero_carousel: "首屏轮播",
  cards: "卡片样式",
  journey: "首页路径",
  detail: "详情页顺序",
  primary_color: "主色",
  accent_color: "强调色",
  surface_mood: "视觉气质",
  density: "版面密度",
  section_rhythm: "区块节奏",
  button_style: "按钮形态",
  media_frame: "图片画框",
  typography_mood: "排版气质",
  block_variant: "区块变体",
  block_tone: "区块色调",
  block_columns: "区块列数",
  block_media_ratio: "区块画幅",
};

const VISUAL_TOKEN_FIELDS = [
  ["header_layout", "headerLayout", HeaderLayoutEnum],
  ["footer_layout", "footerLayout", FooterLayoutEnum],
  ["surface_mood", "surfaceMood", SurfaceMoodEnum],
  ["density", "density", DensityEnum],
  ["section_rhythm", "sectionRhythm", SectionRhythmEnum],
  ["button_style", "buttonStyle", ButtonStyleEnum],
  ["media_frame", "mediaFrame", MediaFrameEnum],
  ["typography_mood", "typographyMood", TypographyMoodEnum],
] as const;

interface UndoSnapshot {
  turn_id: string;
  blueprint: TemplateBlueprint;
  layers?: BlueprintLayer[];
  artifacts: Record<string, string | null>;
  preferences?: TenantPreferencesSnapshot | string | null;
}

/** 快照租户长期偏好文件（含权威 `tenants/<id>/brief/preferences.json` 与历史镜像），撤销时原子还原。 */
function snapshotPreferences(dossierDir: string): TenantPreferencesSnapshot {
  return snapshotTenantPreferencesFiles(dossierDir);
}

/** 还原租户长期偏好文件至撤销前状态（兼容旧纯字符串快照）。 */
function restorePreferences(
  dossierDir: string,
  raw: TenantPreferencesSnapshot | string | null | undefined
): void {
  restoreTenantPreferencesFiles(dossierDir, raw);
}

/** 安全解析 JSON 文本，格式损坏时返回 null 而不抛出未捕获异常。 */
function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 结合暗夜模式 dark-tech 画布校验硬性对比度阻断项，避免误杀在 #0B1120 底上可读的高亮配色。 */
function isHardIssueForTokens(code: string, tokens: DesignTokens): boolean {
  if (!CONTRAST_ISSUE_CODES.has(code)) return false;
  if (tokens.surfaceMood === "dark-tech") {
    if (code === "contrast-primary") {
      return Math.max(contrastWithWhite(tokens.primaryColor), contrastBetween(tokens.primaryColor, DARK_TECH_CANVAS)) < 4.5;
    }
    if (code === "contrast-accent") {
      return Math.max(contrastWithWhite(tokens.accentColor), contrastBetween(tokens.accentColor, DARK_TECH_CANVAS)) < 3.0;
    }
  }
  return true;
}

/** 检测对话指令是否试图删除或隐藏必选询盘入口（RfqInquiryFormBlock），命中时直接返回清晰拒因。 */
function detectForbiddenInquiryRemovalIntent(
  message: string,
  targetType?: string
): string | null {
  const normalized = message.trim();
  if (!normalized) return null;
  const mentionsRemoval =
    /(?:删除|删掉|移除|隐藏|去掉|关闭|取消|不要|剔除|清除|\bremove\b|\bdelete\b|\bhide\b|\bdrop\b|\bdisable\b)/i.test(
      normalized
    );
  if (!mentionsRemoval) return null;
  const mentionsInquiry =
    /(?:rfqinquiryformblock|rfq|询盘表单|询盘入口|询盘区|询盘模块|联系表单|inquiry\s*(?:form|entry|section|block))/i.test(
      normalized
    );
  if (mentionsInquiry || targetType === "RfqInquiryFormBlock") {
    return "不可移除或隐藏必选询盘入口（RfqInquiryFormBlock）：所有 B2B 页面必须保留有效询盘表单";
  }
  return null;
}

function gateFindingKey(finding: Pick<BuildFinding, "code" | "page" | "product" | "message">): string {
  return `${finding.code}::${finding.page ?? ""}::${finding.product ?? ""}::${finding.message}`;
}

function isBlockingGateFinding(finding: BuildFinding, tokens: DesignTokens): boolean {
  if (NON_PATCH_GATE_CODES.has(finding.code)) return false;
  if (finding.resolution === "closed") return false;
  if (CONTRAST_ISSUE_CODES.has(finding.code)) {
    return isHardIssueForTokens(finding.code, tokens);
  }
  return finding.severity !== "warning" && finding.status !== "review";
}

/**
 * 针对对话微调候选补丁执行受影响全量门禁复核（`compiledStructureIssue`、`siteStructureIssues`、唯一 H1、
 * `checkDelivery`、对比度与 `auditContentQuality`）：只要引入任意新增阻断问题即拒绝应用并列出原因。
 */
export function validateOptimizePatchGates(params: {
  slug: string;
  workspaceRoot: string;
  dossier: EnterpriseDossier;
  baselineBlueprint: TemplateBlueprint;
  candidateBlueprint: TemplateBlueprint;
}): PatchGateValidationResult {
  const { slug, workspaceRoot, dossier, baselineBlueprint, candidateBlueprint } = params;
  const paths = resolveTenantWorkspacePaths(workspaceRoot, slug);
  const engine = new SiteGeneratorEngine();
  const baselineSite = engine.compileSiteManifest(dossier, baselineBlueprint);
  const trialSite = engine.compileSiteManifest(dossier, candidateBlueprint);

  const baselineQuality = evaluateSiteQuality({
    dossier,
    blueprint: baselineBlueprint,
    site: baselineSite,
    workspaceRoot,
  });
  const trialQuality = evaluateSiteQuality({
    dossier,
    blueprint: candidateBlueprint,
    site: trialSite,
    workspaceRoot,
  });

  const baselineQualityFindings = classifyFindings(
    baselineQuality.blockers,
    baselineBlueprint,
    baselineQuality.findings
  );
  const trialQualityFindings = classifyFindings(
    trialQuality.blockers,
    candidateBlueprint,
    trialQuality.findings
  );

  const baselineDelivery: BuildFinding[] = [];
  checkDelivery(dossier, baselineSite, paths, baselineDelivery, baselineBlueprint);
  const trialDelivery: BuildFinding[] = [];
  checkDelivery(dossier, trialSite, paths, trialDelivery, candidateBlueprint);

  const baselineContent = auditContentQuality(dossier, baselineSite);
  const trialContent = auditContentQuality(dossier, trialSite);

  const baselineKeys = new Set<string>();
  const baselineCodes = new Set<string>();
  for (const item of [...baselineQualityFindings, ...baselineDelivery, ...baselineContent]) {
    if (!isBlockingGateFinding(item, baselineBlueprint.designTokens)) continue;
    baselineKeys.add(gateFindingKey(item));
    if (CONTRAST_ISSUE_CODES.has(item.code)) baselineCodes.add(item.code);
  }

  const newBlockingMap = new Map<string, BuildFinding>();
  const addBlocker = (finding: BuildFinding) => {
    const key = gateFindingKey(finding);
    if (!newBlockingMap.has(key)) newBlockingMap.set(key, finding);
  };

  // 1. 强结构不变量（含必选 RfqInquiryFormBlock、首屏顺序、规格表与导航重复）
  const structureErr = compiledStructureIssue(baselineSite, trialSite);
  if (structureErr) {
    addBlocker({
      code: "structure-invariant",
      owner: "site-architect-agent",
      severity: "blocker",
      status: "blocked",
      resolution: "open",
      message: structureErr,
      auto_fix: false,
    });
  }

  const baselineStructKeys = new Set(
    siteStructureIssues(baselineSite).map((item) => `${item.code}::${item.page ?? ""}::${item.message}`)
  );
  for (const issue of siteStructureIssues(trialSite)) {
    const key = `${issue.code}::${issue.page ?? ""}::${issue.message}`;
    if (baselineStructKeys.has(key)) continue;
    addBlocker({
      code: `structure-${issue.code}`,
      owner: "site-architect-agent",
      severity: "blocker",
      status: "blocked",
      resolution: "open",
      page: issue.page,
      message: issue.message,
      auto_fix: false,
    });
  }

  // 2. 唯一 H1 与首屏非空主标题不变量
  const baselinePages = new Map(baselineSite.pages.map((p) => [p.route, p]));
  for (const page of trialSite.pages) {
    const prevPage = baselinePages.get(page.route);
    const trialHeroes = flattenPageBlocks(page.blocks).filter((b) => b.blockType === "HeroMetricsBlock");
    const prevHeroes = prevPage
      ? flattenPageBlocks(prevPage.blocks).filter((b) => b.blockType === "HeroMetricsBlock")
      : [];
    if (trialHeroes.length > 1 && prevHeroes.length <= 1) {
      addBlocker({
        code: "structure-duplicate-h1",
        owner: "site-architect-agent",
        severity: "blocker",
        status: "blocked",
        resolution: "open",
        page: page.route,
        message: `${page.route} 存在多个 HeroMetricsBlock，破坏唯一 H1 语义结构`,
        auto_fix: false,
      });
    }
    const prevHeadline =
      typeof prevHeroes[0]?.props.headline === "string" ? prevHeroes[0].props.headline.trim() : "";
    const trialHeadline =
      typeof trialHeroes[0]?.props.headline === "string" ? trialHeroes[0].props.headline.trim() : "";
    if (prevHeadline && trialHeroes.length > 0 && !trialHeadline) {
      addBlocker({
        code: "structure-missing-h1",
        owner: "site-architect-agent",
        severity: "blocker",
        status: "blocked",
        resolution: "open",
        page: page.route,
        message: `${page.route} 首屏主标题（H1）为空，破坏页面核心语义`,
        auto_fix: false,
      });
    }
  }

  // 3. 交付门禁、对比度门禁与内容质量/防编造门禁新增阻断项
  for (const item of [...trialQualityFindings, ...trialDelivery, ...trialContent]) {
    if (!isBlockingGateFinding(item, candidateBlueprint.designTokens)) continue;
    if (CONTRAST_ISSUE_CODES.has(item.code) && baselineCodes.has(item.code)) continue;
    if (baselineKeys.has(gateFindingKey(item))) continue;
    addBlocker(item);
  }

  const newBlockingFindings = [...newBlockingMap.values()];
  const rejectionReasons = [...new Set(newBlockingFindings.map((f) => f.message))];

  return {
    ok: newBlockingFindings.length === 0,
    newBlockingFindings,
    rejectionReasons,
    baselineScore: baselineQuality.totalScore,
    trialScore: trialQuality.totalScore,
    baselineFindingsCount: baselineQualityFindings.length,
    trialFindingsCount: trialQualityFindings.length,
  };
}

function artifactsDirOf(slug: string) {
  return resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug).artifactsDir;
}

/** 读取逐站聊天记录与可撤销的轮次。 */
export function readOptimizeHistory(slug: string): SiteOptimizeHistory {
  const file = join(artifactsDirOf(slug), HISTORY_FILE);
  if (!existsSync(file)) return { slug, turns: [], undo_turn_id: null };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { turns?: unknown[]; undo_turn_id?: string | null };
    const turns = (raw.turns ?? []).flatMap((t) => {
      const parsed = SiteOptimizeTurnSchema.safeParse(t);
      return parsed.success ? [parsed.data] : [];
    });
    const undoId = raw.undo_turn_id && existsSync(join(artifactsDirOf(slug), UNDO_FILE)) ? raw.undo_turn_id : null;
    return { slug, turns, undo_turn_id: undoId };
  } catch {
    return { slug, turns: [], undo_turn_id: null };
  }
}

function writeHistory(slug: string, history: SiteOptimizeHistory) {
  const dir = artifactsDirOf(slug);
  mkdirSync(dir, { recursive: true });
  const turns = history.turns.slice(-MAX_TURNS);
  writeFileSync(join(dir, HISTORY_FILE), JSON.stringify({ turns, undo_turn_id: history.undo_turn_id }, null, 2), "utf8");
}

/** 追加一轮记录并落盘，返回更新后的完整记录。 */
function appendTurn(slug: string, turn: SiteOptimizeTurn, undoTurnId?: string | null) {
  const history = readOptimizeHistory(slug);
  history.turns.push(SiteOptimizeTurnSchema.parse(turn));
  if (undoTurnId !== undefined) history.undo_turn_id = undoTurnId;
  writeHistory(slug, history);
  return { turn, history: readOptimizeHistory(slug) };
}

/** 读取会被优化覆盖的产物原文，撤销时原样写回。 */
function snapshotArtifacts(dir: string) {
  return Object.fromEntries([STOREFRONT_PLAN_FILE, SKILL_QUALITY_ARTIFACT_FILE, BUILD_RUN_ARTIFACT_FILE].map((name) => {
    const file = join(dir, name);
    return [name, existsSync(file) ? readFileSync(file, "utf8") : null];
  }));
}

/** 预编译并评估一份蓝图，得到与建站记录同口径的分数、页面结构与带归属的问题。 */
function assess(slug: string, blueprint: TemplateBlueprint) {
  const dossier = loadTenantDossier(slug);
  const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  const quality = evaluateSiteQuality({ dossier, blueprint, site, workspaceRoot: resolveWorkspaceRoot() });
  return { site, score: quality.totalScore, findings: classifyFindings(quality.blockers, blueprint, quality.findings) };
}

function baseTurn(actor: string, message: string): Omit<SiteOptimizeTurn, "status" | "reply"> {
  return {
    id: randomUUID(), at: new Date().toISOString(), actor, message: message.slice(0, 500),
    changes: [], ignored: [], score_before: null, score_after: null,
    findings_before: null, findings_after: null, new_hard_issues: [],
  };
}

/** 提取嵌套槽位路径末端的实际区块 ID，兼容顶层 blockId 与 `parent/slots.left/child` 两种格式。 */
function extractLeafBlockId(targetId: string): string {
  const withoutSubitem = targetId.split(/\/(?:slides|items)\//)[0] ?? targetId;
  return withoutSubitem.includes("/slots.")
    ? withoutSubitem.slice(withoutSubitem.lastIndexOf("/") + 1)
    : withoutSubitem;
}

/** 使用递归 flattenPageBlocks 在编译产物中精准定位目标区块及其所属页面。 */
function findCompiledTargetBlock(
  compiled: CompiledTenantSite,
  target: StudioTargetDescriptor
): { page: CompiledPage; block: CompiledBlock } | null {
  const rawOwningId =
    target.kind === "subitem"
      ? (target.parent_target_id ?? target.target_id.split(/\/(?:slides|items)\//)[0] ?? target.target_id)
      : target.target_id;
  const leafId = extractLeafBlockId(rawOwningId);
  const canonicalLeaf = extractLeafBlockId(target.canonical_key);

  const orderedPages = [
    ...compiled.pages.filter((p) => p.route === target.page_route),
    ...compiled.pages.filter((p) => p.route !== target.page_route),
  ];

  for (const page of orderedPages) {
    const blocks = flattenPageBlocks(page.blocks);
    const exact = blocks.find((b) => b.blockId === leafId);
    if (exact) return { page, block: exact };
  }
  for (const page of orderedPages) {
    if (page.locale !== target.locale) continue;
    const blocks = flattenPageBlocks(page.blocks);
    const byCanonical = blocks.find(
      (b) =>
        (b.canonicalKey?.trim() || deriveCanonicalBlockKey(b.blockId, page.locale)) === canonicalLeaf
    );
    if (byCanonical) return { page, block: byCanonical };
  }
  return null;
}

/** 构造与目标区块 sourceFactRefs 及语种范围绑定的最小企业事实切片，避免发送整份档案或无关敏感字段。 */
function buildDossierFactSlice(
  dossier: EnterpriseDossier,
  locale: string,
  localeScope: LocaleEditScope,
  sourceFactRefs: string[]
): Record<string, unknown> {
  const activeLocales =
    localeScope === "all-locales" ? dossier.locales : [locale];
  const pickMap = (dict?: Record<string, string>) => {
    if (!dict) return undefined;
    const out: Record<string, string> = {};
    for (const loc of activeLocales) {
      if (dict[loc]?.trim()) out[loc] = dict[loc].trim();
    }
    return Object.keys(out).length > 0 ? out : undefined;
  };

  const slice: Record<string, unknown> = {
    brandName: pickMap(dossier.brandName),
    ...(dossier.valueProposition
      ? {
          valueProposition: {
            headline: pickMap(dossier.valueProposition.headline),
            subheadline: pickMap(dossier.valueProposition.subheadline),
          },
        }
      : {}),
    industry: dossier.industry ?? "general",
    certifications: dossier.trustSignals.certifications.slice(0, 8),
  };
  if (dossier.foundedYear) slice.foundedYear = dossier.foundedYear;
  if (sourceFactRefs.some((ref) => ref.includes("factoryMetrics") || ref.includes("trustSignals"))) {
    slice.factoryMetrics = dossier.trustSignals.factoryMetrics.slice(0, 6).map((m) => ({
      label: m.label,
      value: m.value,
      ...(m.unit ? { unit: m.unit } : {}),
    }));
  }
  if (sourceFactRefs.some((ref) => ref.includes("categories"))) {
    slice.categories = dossier.categories.slice(0, 6).map((c) => ({
      slug: c.slug,
      names: pickMap(c.names),
    }));
  }
  if (sourceFactRefs.some((ref) => ref.includes("products"))) {
    slice.products = dossier.products.slice(0, 6).map((p) => ({
      slug: p.slug,
      sku: p.sku,
      names: pickMap(p.names),
    }));
  }
  return slice;
}

/** 提炼目标区块当前编译后的高信噪比关键属性摘要，供 AI 精准感知现有文案与图片配置。 */
function summarizeBlockProps(block: CompiledBlock): Record<string, unknown> {
  const props = block.props as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  for (const key of [
    "eyebrow",
    "badge",
    "heading",
    "subheading",
    "headline",
    "subheadline",
    "primaryCtaLabel",
    "primaryCtaHref",
    "secondaryCtaLabel",
    "secondaryCtaHref",
    "ratio",
    "showMetrics",
    "showSpotlight",
    "carouselMode",
    "carouselIntervalMs",
  ]) {
    if (props[key] !== undefined) summary[key] = props[key];
  }
  if (props.heroImage && typeof props.heroImage === "object") {
    const img = props.heroImage as Record<string, unknown>;
    if (typeof img.src === "string") summary.heroImagePath = img.src;
  }
  if (Array.isArray(props.slides)) {
    summary.slides = props.slides.slice(0, 6).map((raw, idx) => {
      const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const img = s.image && typeof s.image === "object" ? (s.image as Record<string, unknown>) : undefined;
      return {
        index: idx,
        id: s.id,
        slideKey: s.slideKey,
        headline: s.headline,
        imagePath: img?.src,
      };
    });
  }
  return summary;
}

/** 收集 AI 补丁中所有涉及的图片路径，供租户已核验 /media/* 白名单统一拦截。 */
function collectPatchImagePaths(patch: ScopedModulePatch): string[] {
  const paths: string[] = [];
  if (patch.blockOverride?.heroImagePath) paths.push(patch.blockOverride.heroImagePath);
  for (const slide of patch.blockOverride?.slides ?? []) {
    if (slide.imagePath) paths.push(slide.imagePath);
  }
  if (patch.slideOverride?.imagePath) paths.push(patch.slideOverride.imagePath);
  return paths;
}

/** 安全裁剪单条字段对比值，确保符合 ScopedOptimizeDiffItemSchema 长度契约。 */
function clipDiffValue(value: unknown): string {
  if (value === undefined || value === null || value === "") return "（未设置）";
  return String(value).slice(0, 400);
}

/** 按多语种作用域合并受控展示文案字典并记录逐语种结构化 Diff。 */
function mergeLocalizedCopyOverride(input: {
  targetId: string;
  field: string;
  label: string;
  current?: Record<string, string>;
  effectiveCurrent?: Record<string, string>;
  incoming?: Record<string, string>;
  allowedLocales: Set<string>;
  diff: ScopedOptimizeDiffItem[];
}): Record<string, string> | undefined {
  if (!input.incoming) return input.current;
  const next: Record<string, string> = { ...(input.current ?? {}) };
  let changed = false;
  for (const [loc, rawVal] of Object.entries(input.incoming)) {
    if (!input.allowedLocales.has(loc)) continue;
    const trimmed = rawVal.trim();
    if (!trimmed) continue;
    const prev = next[loc] ?? input.effectiveCurrent?.[loc];
    if (prev !== trimmed) {
      input.diff.push({
        target_id: input.targetId,
        field: input.field,
        label: input.label.slice(0, 80),
        locale: loc,
        before: clipDiffValue(prev),
        after: clipDiffValue(trimmed),
      });
      next[loc] = trimmed;
      changed = true;
    }
  }
  return changed ? next : input.current;
}

/** 合并单帧 Hero 轮播 Banner 覆写并记录字段级前后对比。 */
function mergeSingleHeroSlideOverride(input: {
  targetId: string;
  current?: HeroSlideOverride;
  incoming: HeroSlideOverride;
  allowedLocales: Set<string>;
  diff: ScopedOptimizeDiffItem[];
}): HeroSlideOverride {
  const next: HeroSlideOverride = {
    ...(input.current ?? {}),
    slideKey: input.incoming.slideKey,
  };
  const pushScalar = <K extends "hidden" | "order" | "imagePath" | "ctaHref" | "secondaryCtaHref">(
    key: K,
    label: string
  ) => {
    const val = input.incoming[key];
    if (val === undefined || val === next[key]) return;
    input.diff.push({
      target_id: input.targetId,
      field: `slide.${key}`,
      label,
      before: clipDiffValue(next[key]),
      after: clipDiffValue(val),
    });
    next[key] = val;
  };
  pushScalar("hidden", "轮播帧显隐");
  pushScalar("order", "轮播帧顺序");
  pushScalar("imagePath", "轮播图路径");
  pushScalar("ctaHref", "主按钮链接");
  pushScalar("secondaryCtaHref", "次按钮链接");

  const localizedFields: Array<
    ["eyebrow" | "headline" | "subheadline" | "ctaLabel" | "secondaryCtaLabel", string]
  > = [
    ["eyebrow", "轮播帧眉标"],
    ["headline", "轮播帧主标题"],
    ["subheadline", "轮播帧副标题"],
    ["ctaLabel", "轮播帧主按钮文案"],
    ["secondaryCtaLabel", "轮播帧次按钮文案"],
  ];
  for (const [key, label] of localizedFields) {
    const merged = mergeLocalizedCopyOverride({
      targetId: input.targetId,
      field: `slide.${key}`,
      label,
      current: next[key],
      incoming: input.incoming[key],
      allowedLocales: input.allowedLocales,
      diff: input.diff,
    });
    if (merged) next[key] = merged;
  }
  return next;
}

/** 按编译优先级（ownCanonical -> blockId -> scopedCanonical -> scopedExact）合并区块内容覆写层。 */
function mergeBlockContentOverrideLayers(
  ...layers: Array<BlockContentOverride | undefined>
): BlockContentOverride {
  const merged: BlockContentOverride = {};
  const slidesByKey = new Map<string, HeroSlideOverride>();
  const copyKeys = [
    "eyebrow",
    "badge",
    "headline",
    "subheadline",
    "primaryCtaLabel",
    "secondaryCtaLabel",
  ] as const;
  const scalarKeys = [
    "primaryCtaHref",
    "secondaryCtaHref",
    "heroImagePath",
    "showMetrics",
    "showSpotlight",
    "carouselMode",
    "carouselIntervalMs",
    "splitRatio",
  ] as const;

  for (const layer of layers) {
    if (!layer) continue;
    for (const key of copyKeys) {
      if (layer[key]) {
        merged[key] = { ...(merged[key] ?? {}), ...layer[key] };
      }
    }
    for (const key of scalarKeys) {
      if (layer[key] !== undefined) {
        Reflect.set(merged, key, layer[key]);
      }
    }
    if (layer.localStyle) {
      merged.localStyle = { ...(merged.localStyle ?? {}), ...layer.localStyle };
    }
    if (layer.slides) {
      for (const slide of layer.slides) {
        const prev = slidesByKey.get(slide.slideKey);
        slidesByKey.set(slide.slideKey, {
          ...(prev ?? {}),
          ...slide,
          ...(prev?.eyebrow || slide.eyebrow
            ? { eyebrow: { ...(prev?.eyebrow ?? {}), ...(slide.eyebrow ?? {}) } }
            : {}),
          ...(prev?.headline || slide.headline
            ? { headline: { ...(prev?.headline ?? {}), ...(slide.headline ?? {}) } }
            : {}),
          ...(prev?.subheadline || slide.subheadline
            ? { subheadline: { ...(prev?.subheadline ?? {}), ...(slide.subheadline ?? {}) } }
            : {}),
          ...(prev?.ctaLabel || slide.ctaLabel
            ? { ctaLabel: { ...(prev?.ctaLabel ?? {}), ...(slide.ctaLabel ?? {}) } }
            : {}),
          ...(prev?.secondaryCtaLabel || slide.secondaryCtaLabel
            ? {
                secondaryCtaLabel: {
                  ...(prev?.secondaryCtaLabel ?? {}),
                  ...(slide.secondaryCtaLabel ?? {}),
                },
              }
            : {}),
        });
      }
    }
  }
  if (slidesByKey.size > 0) {
    merged.slides = [...slidesByKey.values()];
  }
  return merged;
}

/** 合并单区块局部样式白名单并记录字段级前后对比。 */
function mergeLocalStyleOverride(input: {
  targetId: string;
  current?: BlockLocalStyle;
  effectiveCurrent?: BlockLocalStyle;
  incoming?: BlockLocalStyle;
  diff: ScopedOptimizeDiffItem[];
}): BlockLocalStyle | undefined {
  if (!input.incoming) return input.current;
  const next: BlockLocalStyle = { ...(input.current ?? {}) };
  const fields: Array<[keyof BlockLocalStyle, string]> = [
    ["paddingScale", "区块留白尺度"],
    ["maxWidth", "内容容器宽度"],
    ["align", "标题对齐方式"],
    ["overlayOpacity", "背景遮罩透明度"],
  ];
  let changed = false;
  for (const [key, label] of fields) {
    const val = input.incoming[key];
    const prev = next[key] ?? input.effectiveCurrent?.[key];
    if (val === undefined || val === prev) continue;
    input.diff.push({
      target_id: input.targetId,
      field: `localStyle.${key}`,
      label,
      before: clipDiffValue(prev),
      after: clipDiffValue(val),
    });
    Reflect.set(next, key, val);
    changed = true;
  }
  return changed ? next : input.current;
}

/** 按一句话调整站点版式与配色；支持结构化三层 target（chrome/block/subitem）、受控结构化补丁及旧版 target_block_id 局部改版。 */
export async function optimizeSite(
  slug: string,
  message: string,
  actor: string,
  target?: { blockId?: string; blockType?: string },
  options: OptimizeSiteOptions = {}
): Promise<SiteOptimizeResult> {
  if (!options.structuredPatch && !getAgentStatus().configured) {
    throw new AdminHttpError(503, "未配置规划引擎，暂时无法解读对话");
  }
  const preferenceScope: PreferenceScope =
    options.scope ?? (options.rememberPreference === false ? "one_time" : "long_term");
  const isLongTermPreference = preferenceScope === "long_term";

  return withSiteJobLock(slug, "optimize", actor, async () => {
    const root = resolveWorkspaceRoot();
    const dir = artifactsDirOf(slug);
    const paths = resolveTenantWorkspacePaths(root, slug);
    const dossier = loadTenantDossier(slug);
    const beforeDossierDigest = digest(dossier);
    const { blueprint, stored } = await readEditorDesign(slug);
    const preferencesBefore = snapshotPreferences(paths.dossierDir);
    const current = currentSelection(blueprint, stored);
    const tokens = blueprint.designTokens;
    const brief = storefrontBrief(dossier);
    const turn = baseTurn(actor, message);

    // ═══════════════════════════════════════════════════════════════════════════
    // 分支 0：显式结构化蓝图补丁（structure.json / design.json），经全量受影响门禁校验后应用或拒绝
    // ═══════════════════════════════════════════════════════════════════════════
    if (options.structuredPatch) {
      const sp = options.structuredPatch;
      const nextBlueprint = structuredClone(blueprint);
      const changes: SiteOptimizeChange[] = [];
      const editedLayers: BlueprintLayer[] = [];

      if (sp.design_tokens) {
        const fieldMap: Partial<Record<keyof DesignTokens, OptimizableField>> = {
          primaryColor: "primary_color",
          accentColor: "accent_color",
          heroVariant: "hero",
          headerLayout: "header_layout",
          footerLayout: "footer_layout",
          heroCarousel: "hero_carousel",
          cardStyle: "cards",
          surfaceMood: "surface_mood",
          density: "density",
          sectionRhythm: "section_rhythm",
          buttonStyle: "button_style",
          mediaFrame: "media_frame",
          typographyMood: "typography_mood",
        };
        for (const [k, v] of Object.entries(sp.design_tokens)) {
          if (v === undefined) continue;
          const prev = Reflect.get(nextBlueprint.designTokens, k);
          Reflect.set(nextBlueprint.designTokens, k, v);
          const mapped = fieldMap[k as keyof DesignTokens];
          if (mapped) {
            changes.push({ field: mapped, before: String(prev ?? "auto"), after: String(v) });
          }
        }
        if (sp.design_tokens.heroVariant && sp.design_tokens.heroVariant !== blueprint.designTokens.heroVariant) {
          syncHeroVariantOverride(nextBlueprint);
        }
        editedLayers.push("design");
      }
      if (sp.block_variants) {
        nextBlueprint.blockVariants = {
          ...(nextBlueprint.blockVariants ?? {}),
          ...sp.block_variants,
        };
        if (!editedLayers.includes("design")) editedLayers.push("design");
      }
      if (sp.block_overrides) {
        nextBlueprint.blockOverrides = {
          ...(nextBlueprint.blockOverrides ?? {}),
          ...sp.block_overrides,
        };
        if (!editedLayers.includes("design")) editedLayers.push("design");
      }
      if (sp.chrome_overrides) {
        nextBlueprint.chromeOverrides = {
          ...(nextBlueprint.chromeOverrides ?? {}),
          ...sp.chrome_overrides,
        };
        if (!editedLayers.includes("design")) editedLayers.push("design");
      }
      if (sp.hidden_blocks !== undefined) {
        if (sp.hidden_blocks.length > 0) nextBlueprint.hiddenBlocks = [...new Set(sp.hidden_blocks)];
        else delete nextBlueprint.hiddenBlocks;
        if (!editedLayers.includes("structure")) editedLayers.push("structure");
      }
      if (sp.page_layouts !== undefined) {
        for (const incoming of sp.page_layouts) {
          const layoutTarget = nextBlueprint.pageLayouts.find((l) => l.pageType === incoming.pageType);
          if (layoutTarget) layoutTarget.sections = [...incoming.sections];
        }
        if (!editedLayers.includes("structure")) editedLayers.push("structure");
      }

      const outlineCompiled = new SiteGeneratorEngine().compileSiteManifest(dossier, {
        ...blueprint,
        hiddenBlocks: [],
      });
      const structEditErr = structureEditIssue(blueprint, outlineCompiled, {
        pageLayouts: sp.page_layouts,
        hiddenBlocks: sp.hidden_blocks,
      });
      const gateResult = validateOptimizePatchGates({
        slug,
        workspaceRoot: root,
        dossier,
        baselineBlueprint: blueprint,
        candidateBlueprint: nextBlueprint,
      });
      const allRejections = [
        ...(structEditErr ? [structEditErr] : []),
        ...gateResult.rejectionReasons.filter((r) => r !== structEditErr),
      ];
      if (allRejections.length > 0) {
        return appendTurn(slug, {
          ...turn,
          changes,
          score_before: gateResult.baselineScore,
          score_after: gateResult.trialScore,
          findings_before: gateResult.baselineFindingsCount,
          findings_after: gateResult.trialFindingsCount,
          new_hard_issues: allRejections,
          status: "rejected",
          reply: `改动触发门禁阻断，未应用：${allRejections.join("；")}`.slice(0, 300),
          warning: ("改动会引入新的阻断问题，未应用：" + allRejections.join("；")).slice(0, 300),
        });
      }

      const finalLayers: BlueprintLayer[] = editedLayers.length > 0 ? editedLayers : ["design"];
      const snapshot: UndoSnapshot = {
        turn_id: turn.id,
        blueprint,
        layers: finalLayers,
        artifacts: snapshotArtifacts(dir),
        preferences: preferencesBefore,
      };
      writeFileSync(join(dir, UNDO_FILE), JSON.stringify(snapshot, null, 2), "utf8");
      const plan: DesignPlan = {
        brief,
        planning: "reused",
        selection: {
          ...current,
          hero: nextBlueprint.designTokens.heroVariant,
          cards: nextBlueprint.designTokens.cardStyle,
        },
        layoutEditable: finalLayers.includes("structure"),
        applied: ["visual"],
        reviewStatus: "skipped",
      };
      let run;
      try {
        ({ run } = await runSiteBuild({
          workspaceRoot: root,
          slug,
          mode: "optimize",
          source: "admin",
          dossier,
          editedLayers: finalLayers,
          pendingFacts: readPendingFacts(slug),
          forgeMode: "layout-only",
          modelReview: false,
          reworkEnabled: false,
          collectReference: async () => ({
            blueprint: nextBlueprint,
            skipped: true,
            summary: "受门禁保护的结构化蓝图补丁",
          }),
          planner: async () => ({
            plan,
            summary: (`结构化补丁：${message}`).slice(0, 300),
            outputs: { changes: changes.length },
          }),
        }));
      } catch (error) {
        rmSync(join(dir, UNDO_FILE), { force: true });
        throw error;
      }
      recordTenantPreference(paths.dossierDir, {
        id: turn.id,
        message,
        changes,
        longTerm: isLongTermPreference,
        scope: preferenceScope,
        ...(sp.block_variants ? { blockVariants: sp.block_variants } : {}),
        ...(sp.block_overrides ? { blockOverrides: sp.block_overrides } : {}),
        ...(sp.chrome_overrides ? { chromeOverrides: sp.chrome_overrides } : {}),
        ...(sp.design_tokens?.headingFont ? { headingFont: sp.design_tokens.headingFont } : {}),
        ...(sp.design_tokens?.bodyFont ? { bodyFont: sp.design_tokens.bodyFont } : {}),
        ...(options.tone ? { tone: options.tone } : {}),
        ...(options.copyDirectives ? { copyDirectives: options.copyDirectives } : {}),
        ...(options.iaPreferences ? { iaPreferences: options.iaPreferences } : {}),
        ...(options.terminology ? { terminology: options.terminology } : {}),
      });
      return appendTurn(
        slug,
        {
          ...turn,
          changes,
          score_before: gateResult.baselineScore,
          score_after: run.quality.total_score,
          findings_before: gateResult.baselineFindingsCount,
          findings_after: run.open_findings.length,
          status: "applied",
          reply: `已通过受影响门禁校验并应用改动：${message}`.slice(0, 300),
          build_run_id: run.run_id,
        },
        turn.id
      );
    }

    // 破坏性询盘移除拦截（在调用模型或改动蓝图前即刻拒绝，绝不保存变更）
    const forbiddenInquiryReason = detectForbiddenInquiryRemovalIntent(
      message,
      options.target?.target_type ?? target?.blockType
    );
    if (forbiddenInquiryReason) {
      const baseline = assess(slug, blueprint);
      const appended = appendTurn(slug, {
        ...turn,
        ...(options.target ? { target: options.target } : {}),
        ...(options.localeScope ? { locale_scope: options.localeScope } : {}),
        score_before: baseline.score,
        score_after: baseline.score,
        findings_before: baseline.findings.length,
        findings_after: baseline.findings.length,
        new_hard_issues: [forbiddenInquiryReason],
        status: "rejected",
        reply: forbiddenInquiryReason.slice(0, 300),
        warning: ("改动违反必选结构门禁，未应用：" + forbiddenInquiryReason).slice(0, 300),
      });
      return {
        ...appended,
        ...(options.target ? { diff: [], target: options.target } : {}),
      };
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // 分支 A：统一三层选区硬作用域局部改版（支持 chrome / 递归 block / Hero subitem）
    // ═══════════════════════════════════════════════════════════════════════════
    if (options.target) {
      const studioTarget = options.target;
      const localeScope: LocaleEditScope = options.localeScope ?? "current-locale";
      const allowedLocales = new Set(
        localeScope === "all-locales" ? dossier.locales : [studioTarget.locale]
      );

      // 视觉参考图守卫：当前引擎不支持读图时自动降级忽略；支持时严格校验 WebP 二进制魔数与 <=400KB 上限。
      let screenshotWebp: Buffer | undefined;
      if (options.elementScreenshotBase64) {
        if (safeAgentSupportsImages()) {
          const verifiedShot = verifyWebpBuffer(
            options.elementScreenshotBase64,
            MAX_SCREENSHOT_BYTES
          );
          if (!verifiedShot.ok) {
            throw new AdminHttpError(400, verifiedShot.error);
          }
          screenshotWebp = verifiedShot.buffer;
        }
      }

      const compiled = new SiteGeneratorEngine().compileSiteManifest(dossier, {
        ...blueprint,
        hiddenBlocks: [],
      });
      const verifiedMediaItems = await listVerifiedSiteMedia(root, slug);
      const verifiedMediaPaths = await listVerifiedSiteMediaPaths(root, slug);
      const verifiedMediaBrief = verifiedMediaItems.map(
        ({ path, aspect_ratio, source_role, label, related_sku }) => ({
          path,
          aspect_ratio,
          source_role,
          label,
          ...(related_sku ? { related_sku } : {}),
        })
      );

      let targetKey = studioTarget.target_id;
      let targetKeySet = new Set<string>([studioTarget.target_id]);
      let allowedVariants: string[] = [];
      let targetSnapshot: Record<string, unknown> = {};
      let dossierFactSlice: Record<string, unknown> = {};
      let expectedSlideKey: string | undefined;
      let allowedChromeParts: Set<"utilityBanner" | "footerCta"> | undefined;
      let currentBlockPresentation: BlockPresentation = {};
      let effectiveCurrentOverride: BlockContentOverride = {};

      if (studioTarget.kind === "chrome") {
        if (!CHROME_TARGET_IDS.has(studioTarget.target_id)) {
          throw new AdminHttpError(404, `未找到指定壳体目标：${studioTarget.target_id}`);
        }
        allowedChromeParts = new Set<"utilityBanner" | "footerCta">();
        if (
          studioTarget.target_id === "chrome:utility-banner" ||
          studioTarget.target_id === "chrome:header"
        ) {
          allowedChromeParts.add("utilityBanner");
        }
        if (
          studioTarget.target_id === "chrome:footer-cta" ||
          studioTarget.target_id === "chrome:footer"
        ) {
          allowedChromeParts.add("footerCta");
        }
        targetSnapshot = {
          chromeTarget: studioTarget.target_id,
          currentChromeOverrides: blueprint.chromeOverrides ?? {},
          headerLayout: blueprint.designTokens.headerLayout ?? "utility-industrial",
          footerLayout: blueprint.designTokens.footerLayout ?? "compact-3col",
        };
        dossierFactSlice = buildDossierFactSlice(dossier, studioTarget.locale, localeScope, [
          "brandName",
          "companyProfile",
        ]);
      } else {
        const located = findCompiledTargetBlock(compiled, studioTarget);
        if (!located) {
          throw new AdminHttpError(404, `未找到指定选区目标：${studioTarget.target_id}`);
        }
        const { page: matchedPage, block: matchedBlock } = located;
        const ownCanonicalKey =
          matchedBlock.canonicalKey?.trim() ||
          deriveCanonicalBlockKey(matchedBlock.blockId, matchedPage.locale);
        const isNestedSlotBlock =
          studioTarget.kind === "block" &&
          Boolean(studioTarget.slot_name && studioTarget.parent_target_id);
        let scopedExactKey: string | undefined;
        let scopedCanonicalKey: string | undefined;
        if (isNestedSlotBlock && studioTarget.parent_target_id && studioTarget.slot_name) {
          const parentBlockId = extractLeafBlockId(studioTarget.parent_target_id);
          const parentCanonical = deriveCanonicalBlockKey(parentBlockId, matchedPage.locale);
          scopedExactKey = `${parentBlockId}/slots.${studioTarget.slot_name}/${matchedBlock.blockId}`;
          scopedCanonicalKey = `${parentCanonical}/slots.${studioTarget.slot_name}/${ownCanonicalKey}`;
        }
        targetKey =
          isNestedSlotBlock && scopedExactKey && scopedCanonicalKey
            ? localeScope === "all-locales"
              ? scopedCanonicalKey
              : scopedExactKey
            : localeScope === "all-locales"
              ? ownCanonicalKey
              : matchedBlock.blockId;
        targetKeySet = new Set<string>([targetKey]);
        dossierFactSlice = buildDossierFactSlice(
          dossier,
          matchedPage.locale,
          localeScope,
          matchedBlock.sourceFactRefs
        );

        if (
          studioTarget.kind === "subitem" &&
          (studioTarget.target_type === "hero-slide" ||
            matchedBlock.blockType === "HeroMetricsBlock")
        ) {
          const rawSlideTail = studioTarget.target_id.split("/slides/")[1] ?? "";
          expectedSlideKey =
            studioTarget.slide_key ??
            (studioTarget.slide_id
              ? deriveCanonicalSlideKey(studioTarget.slide_id, matchedPage.locale)
              : rawSlideTail
                ? deriveCanonicalSlideKey(rawSlideTail, matchedPage.locale)
                : undefined);
          if (!expectedSlideKey) {
            throw new AdminHttpError(400, "缺少有效的轮播帧标识（slide_key）");
          }
          const slidesProp = Array.isArray((matchedBlock.props as Record<string, unknown>).slides)
            ? ((matchedBlock.props as Record<string, unknown>).slides as Array<Record<string, unknown>>)
            : [];
          const currentCompiledSlide = slidesProp.find((s) => {
            const sid = typeof s.id === "string" ? s.id : "";
            const skey =
              typeof s.slideKey === "string"
                ? s.slideKey
                : sid
                  ? deriveCanonicalSlideKey(sid, matchedPage.locale)
                  : "";
            return skey === expectedSlideKey || (studioTarget.slide_id && sid === studioTarget.slide_id);
          });
          const existingOverrideSlide =
            blueprint.blockOverrides?.[targetKey]?.slides?.find(
              (s) => s.slideKey === expectedSlideKey
            ) ??
            blueprint.blockOverrides?.[ownCanonicalKey]?.slides?.find(
              (s) => s.slideKey === expectedSlideKey
            );
          targetSnapshot = {
            blockId: matchedBlock.blockId,
            canonicalKey: ownCanonicalKey,
            slideId: studioTarget.slide_id,
            slideKey: expectedSlideKey,
            currentSlide: currentCompiledSlide ?? existingOverrideSlide ?? { slideKey: expectedSlideKey },
            totalSlides: slidesProp.length,
          };
        } else {
          allowedVariants = [...(BLOCK_VARIANT_CATALOG[matchedBlock.blockType] ?? [])];
          currentBlockPresentation = {
            ...(matchedBlock.presentation ?? {}),
            ...(blueprint.blockVariants?.[matchedBlock.blockType] ?? {}),
            ...(blueprint.blockVariants?.[ownCanonicalKey] ?? {}),
            ...(blueprint.blockVariants?.[matchedBlock.blockId] ?? {}),
            ...(scopedCanonicalKey ? (blueprint.blockVariants?.[scopedCanonicalKey] ?? {}) : {}),
            ...(scopedExactKey ? (blueprint.blockVariants?.[scopedExactKey] ?? {}) : {}),
          };
          effectiveCurrentOverride = mergeBlockContentOverrideLayers(
            blueprint.blockOverrides?.[ownCanonicalKey],
            blueprint.blockOverrides?.[matchedBlock.blockId],
            scopedCanonicalKey ? blueprint.blockOverrides?.[scopedCanonicalKey] : undefined,
            scopedExactKey ? blueprint.blockOverrides?.[scopedExactKey] : undefined
          );
          targetSnapshot = {
            blockId: matchedBlock.blockId,
            canonicalKey: ownCanonicalKey,
            ...(scopedExactKey ? { scopedTargetKey: scopedExactKey } : {}),
            ...(scopedCanonicalKey ? { scopedCanonicalKey } : {}),
            blockType: matchedBlock.blockType,
            presentation: currentBlockPresentation,
            currentOverride: effectiveCurrentOverride,
            localStyle: matchedBlock.localStyle ?? effectiveCurrentOverride.localStyle ?? {},
            propsSummary: summarizeBlockProps(matchedBlock),
          };
        }
      }

      let patchReceipt: Awaited<ReturnType<typeof requestScopedModulePatch>>;
      try {
        patchReceipt = await requestScopedModulePatch({
          brief,
          target: studioTarget,
          localeScope,
          siteLocales: dossier.locales,
          allowedVariants,
          targetSnapshot,
          verifiedMedia: verifiedMediaBrief,
          dossierFactSlice,
          message,
          screenshotWebp,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const appended = appendTurn(slug, {
          ...turn,
          target: studioTarget,
          locale_scope: localeScope,
          diff: [],
          status: "failed",
          reply: ("模型未能解读该选区指令：" + reason).slice(0, 300),
        });
        return { ...appended, diff: [], target: studioTarget };
      }

      const { patch } = patchReceipt;
      const engineInfo = { engine: patchReceipt.engine, run_id: patchReceipt.runId };
      const reply = patch.reply.slice(0, 300) || "已解读选区局部调整";

      // 校验 AI 建议的所有图片路径必须真实存在于租户已核验 /media/* 池
      const unverifiedImages = collectPatchImagePaths(patch).filter(
        (imgPath) => !verifiedMediaPaths.has(imgPath)
      );
      if (unverifiedImages.length > 0) {
        const hardMsg = `未通过租户媒体白名单核验的图片路径：${unverifiedImages.join("、")}`;
        const appended = appendTurn(slug, {
          ...turn,
          ...engineInfo,
          target: studioTarget,
          locale_scope: localeScope,
          diff: [],
          status: "rejected",
          reply,
          new_hard_issues: [hardMsg],
          warning: hardMsg.slice(0, 300),
        });
        return { ...appended, diff: [], target: studioTarget };
      }

      // 校验单帧轮播目标禁止越权修改其他 slideKey
      if (
        expectedSlideKey &&
        patch.slideOverride &&
        patch.slideOverride.slideKey !== expectedSlideKey
      ) {
        const hardMsg = `作用域锁拦截：当前锁定轮播帧为 ${expectedSlideKey}，禁止修改 ${patch.slideOverride.slideKey}`;
        const appended = appendTurn(slug, {
          ...turn,
          ...engineInfo,
          target: studioTarget,
          locale_scope: localeScope,
          diff: [],
          status: "rejected",
          reply,
          new_hard_issues: [hardMsg],
          warning: hardMsg.slice(0, 300),
        });
        return { ...appended, diff: [], target: studioTarget };
      }

      const nextBlueprint = structuredClone(blueprint);
      const changes: SiteOptimizeChange[] = [];
      const diff: ScopedOptimizeDiffItem[] = [];
      let updatedPresentationForPref: BlockPresentation | undefined;

      if (studioTarget.kind === "chrome") {
        if (patch.chromeOverride) {
          const nextChrome: ChromeOverrides = structuredClone(
            nextBlueprint.chromeOverrides ?? {}
          );
          if (
            patch.chromeOverride.utilityBanner &&
            allowedChromeParts?.has("utilityBanner")
          ) {
            const incoming = patch.chromeOverride.utilityBanner;
            const cur = nextChrome.utilityBanner ?? {};
            const merged = { ...cur };
            if (incoming.enabled !== undefined && incoming.enabled !== cur.enabled) {
              diff.push({
                target_id: studioTarget.target_id,
                field: "utilityBanner.enabled",
                label: "顶部通栏开关",
                before: clipDiffValue(cur.enabled ?? true),
                after: clipDiffValue(incoming.enabled),
              });
              merged.enabled = incoming.enabled;
            }
            if (incoming.showSocials !== undefined && incoming.showSocials !== cur.showSocials) {
              diff.push({
                target_id: studioTarget.target_id,
                field: "utilityBanner.showSocials",
                label: "社交图标显示",
                before: clipDiffValue(cur.showSocials ?? true),
                after: clipDiffValue(incoming.showSocials),
              });
              merged.showSocials = incoming.showSocials;
            }
            if (incoming.tone !== undefined && incoming.tone !== cur.tone) {
              diff.push({
                target_id: studioTarget.target_id,
                field: "utilityBanner.tone",
                label: "顶部通栏色调",
                before: clipDiffValue(cur.tone ?? "deep"),
                after: clipDiffValue(incoming.tone),
              });
              merged.tone = incoming.tone;
            }
            const announcement = mergeLocalizedCopyOverride({
              targetId: studioTarget.target_id,
              field: "utilityBanner.announcement",
              label: "顶部通栏公告文案",
              current: cur.announcement,
              incoming: incoming.announcement,
              allowedLocales,
              diff,
            });
            if (announcement) merged.announcement = announcement;
            if (Object.keys(merged).length > 0) nextChrome.utilityBanner = merged;
          }

          if (patch.chromeOverride.footerCta && allowedChromeParts?.has("footerCta")) {
            const incoming = patch.chromeOverride.footerCta;
            const cur = nextChrome.footerCta ?? {};
            const merged = { ...cur };
            if (incoming.enabled !== undefined && incoming.enabled !== cur.enabled) {
              diff.push({
                target_id: studioTarget.target_id,
                field: "footerCta.enabled",
                label: "页脚转化带开关",
                before: clipDiffValue(cur.enabled ?? true),
                after: clipDiffValue(incoming.enabled),
              });
              merged.enabled = incoming.enabled;
            }
            if (incoming.tone !== undefined && incoming.tone !== cur.tone) {
              diff.push({
                target_id: studioTarget.target_id,
                field: "footerCta.tone",
                label: "页脚转化带色调",
                before: clipDiffValue(cur.tone ?? "brand"),
                after: clipDiffValue(incoming.tone),
              });
              merged.tone = incoming.tone;
            }
            if (
              incoming.primaryCtaHref !== undefined &&
              incoming.primaryCtaHref !== cur.primaryCtaHref
            ) {
              diff.push({
                target_id: studioTarget.target_id,
                field: "footerCta.primaryCtaHref",
                label: "页脚主按钮链接",
                before: clipDiffValue(cur.primaryCtaHref),
                after: clipDiffValue(incoming.primaryCtaHref),
              });
              merged.primaryCtaHref = incoming.primaryCtaHref;
            }
            const copyFields: Array<
              ["eyebrow" | "heading" | "subheading" | "primaryCtaLabel", string]
            > = [
              ["eyebrow", "页脚转化带眉标"],
              ["heading", "页脚转化带主标题"],
              ["subheading", "页脚转化带副标题"],
              ["primaryCtaLabel", "页脚转化带按钮文案"],
            ];
            for (const [key, label] of copyFields) {
              const updatedCopy = mergeLocalizedCopyOverride({
                targetId: studioTarget.target_id,
                field: `footerCta.${key}`,
                label,
                current: cur[key],
                incoming: incoming[key],
                allowedLocales,
                diff,
              });
              if (updatedCopy) merged[key] = updatedCopy;
            }
            if (Object.keys(merged).length > 0) nextChrome.footerCta = merged;
          }

          if (Object.keys(nextChrome).length > 0) {
            nextBlueprint.chromeOverrides = nextChrome;
          }
        }
      } else if (expectedSlideKey) {
        if (patch.slideOverride) {
          const existingBlockOverride: BlockContentOverride = structuredClone(
            nextBlueprint.blockOverrides?.[targetKey] ?? {}
          );
          const slides = [...(existingBlockOverride.slides ?? [])];
          const existingIdx = slides.findIndex((s) => s.slideKey === expectedSlideKey);
          const mergedSlide = mergeSingleHeroSlideOverride({
            targetId: studioTarget.target_id,
            current: existingIdx >= 0 ? slides[existingIdx] : undefined,
            incoming: { ...patch.slideOverride, slideKey: expectedSlideKey },
            allowedLocales,
            diff,
          });
          if (existingIdx >= 0) slides[existingIdx] = mergedSlide;
          else slides.push(mergedSlide);
          existingBlockOverride.slides = slides.slice(0, 6);
          nextBlueprint.blockOverrides = {
            ...(nextBlueprint.blockOverrides ?? {}),
            [targetKey]: existingBlockOverride,
          };
        }
      } else {
        // 常规顶层/嵌套区块（或非 Hero 子单元）：应用 presentation + blockOverride
        if (patch.presentation) {
          const nextPres: BlockPresentation = { ...(nextBlueprint.blockVariants?.[targetKey] ?? {}) };
          if (
            patch.presentation.variant &&
            allowedVariants.includes(patch.presentation.variant) &&
            patch.presentation.variant !== currentBlockPresentation.variant
          ) {
            changes.push({
              field: "block_variant",
              before: currentBlockPresentation.variant ?? "default",
              after: patch.presentation.variant,
            });
            diff.push({
              target_id: studioTarget.target_id,
              field: "presentation.variant",
              label: "区块版式变体",
              before: clipDiffValue(currentBlockPresentation.variant ?? "default"),
              after: clipDiffValue(patch.presentation.variant),
            });
            nextPres.variant = patch.presentation.variant;
          }
          if (
            patch.presentation.tone &&
            patch.presentation.tone !== (currentBlockPresentation.tone ?? "default")
          ) {
            changes.push({
              field: "block_tone",
              before: currentBlockPresentation.tone ?? "default",
              after: patch.presentation.tone,
            });
            diff.push({
              target_id: studioTarget.target_id,
              field: "presentation.tone",
              label: "区块色调",
              before: clipDiffValue(currentBlockPresentation.tone ?? "default"),
              after: clipDiffValue(patch.presentation.tone),
            });
            if (patch.presentation.tone === "default") delete nextPres.tone;
            else nextPres.tone = patch.presentation.tone;
          }
          if (
            patch.presentation.columns &&
            patch.presentation.columns !== currentBlockPresentation.columns
          ) {
            changes.push({
              field: "block_columns",
              before: currentBlockPresentation.columns ?? "auto",
              after: patch.presentation.columns,
            });
            diff.push({
              target_id: studioTarget.target_id,
              field: "presentation.columns",
              label: "区块列数",
              before: clipDiffValue(currentBlockPresentation.columns ?? "auto"),
              after: clipDiffValue(patch.presentation.columns),
            });
            nextPres.columns = patch.presentation.columns;
          }
          if (
            patch.presentation.mediaRatio &&
            patch.presentation.mediaRatio !== (currentBlockPresentation.mediaRatio ?? "auto")
          ) {
            changes.push({
              field: "block_media_ratio",
              before: currentBlockPresentation.mediaRatio ?? "auto",
              after: patch.presentation.mediaRatio,
            });
            diff.push({
              target_id: studioTarget.target_id,
              field: "presentation.mediaRatio",
              label: "图片裁切画幅",
              before: clipDiffValue(currentBlockPresentation.mediaRatio ?? "auto"),
              after: clipDiffValue(patch.presentation.mediaRatio),
            });
            if (patch.presentation.mediaRatio === "auto") delete nextPres.mediaRatio;
            else nextPres.mediaRatio = patch.presentation.mediaRatio;
          }
          if (changes.length > 0) {
            nextBlueprint.blockVariants = {
              ...(nextBlueprint.blockVariants ?? {}),
              [targetKey]: nextPres,
            };
            updatedPresentationForPref = nextPres;
          }
        }

        if (patch.blockOverride) {
          const incoming = patch.blockOverride;
          const nextOverride: BlockContentOverride = structuredClone(
            nextBlueprint.blockOverrides?.[targetKey] ?? {}
          );
          const localizedFields: Array<
            [
              | "eyebrow"
              | "badge"
              | "headline"
              | "subheadline"
              | "primaryCtaLabel"
              | "secondaryCtaLabel",
              string,
            ]
          > = [
            ["eyebrow", "区块眉标"],
            ["badge", "区块角标"],
            ["headline", "区块主标题"],
            ["subheadline", "区块副标题"],
            ["primaryCtaLabel", "主按钮文案"],
            ["secondaryCtaLabel", "次按钮文案"],
          ];
          for (const [key, label] of localizedFields) {
            const merged = mergeLocalizedCopyOverride({
              targetId: studioTarget.target_id,
              field: `blockOverride.${key}`,
              label,
              current: nextOverride[key],
              effectiveCurrent: effectiveCurrentOverride[key],
              incoming: incoming[key],
              allowedLocales,
              diff,
            });
            if (merged) nextOverride[key] = merged;
          }

          const scalarFields: Array<
            [
              | "primaryCtaHref"
              | "secondaryCtaHref"
              | "heroImagePath"
              | "showMetrics"
              | "showSpotlight"
              | "carouselMode"
              | "carouselIntervalMs"
              | "splitRatio",
              string,
            ]
          > = [
            ["primaryCtaHref", "主按钮链接"],
            ["secondaryCtaHref", "次按钮链接"],
            ["heroImagePath", "主视觉图片"],
            ["showMetrics", "指标条显示"],
            ["showSpotlight", "精选亮点卡显示"],
            ["carouselMode", "轮播模式"],
            ["carouselIntervalMs", "轮播切换间隔"],
            ["splitRatio", "双栏比例"],
          ];
          for (const [key, label] of scalarFields) {
            const val = incoming[key];
            const prev = nextOverride[key] ?? effectiveCurrentOverride[key];
            if (val === undefined || val === prev) continue;
            diff.push({
              target_id: studioTarget.target_id,
              field: `blockOverride.${key}`,
              label,
              before: clipDiffValue(prev),
              after: clipDiffValue(val),
            });
            Reflect.set(nextOverride, key, val);
          }

          const mergedLocalStyle = mergeLocalStyleOverride({
            targetId: studioTarget.target_id,
            current: nextOverride.localStyle,
            effectiveCurrent: effectiveCurrentOverride.localStyle,
            incoming: incoming.localStyle,
            diff,
          });
          if (mergedLocalStyle) nextOverride.localStyle = mergedLocalStyle;

          if (incoming.slides && incoming.slides.length > 0) {
            const slides = [...(nextOverride.slides ?? [])];
            for (const incomingSlide of incoming.slides) {
              const existingIdx = slides.findIndex((s) => s.slideKey === incomingSlide.slideKey);
              const mergedSlide = mergeSingleHeroSlideOverride({
                targetId: `${studioTarget.target_id}/slides/${incomingSlide.slideKey}`,
                current: existingIdx >= 0 ? slides[existingIdx] : undefined,
                incoming: incomingSlide,
                allowedLocales,
                diff,
              });
              if (existingIdx >= 0) slides[existingIdx] = mergedSlide;
              else slides.push(mergedSlide);
            }
            nextOverride.slides = slides.slice(0, 6);
          }

          if (Object.keys(nextOverride).length > 0) {
            nextBlueprint.blockOverrides = {
              ...(nextBlueprint.blockOverrides ?? {}),
              [targetKey]: nextOverride,
            };
          }
        }
      }

      if (diff.length === 0 && changes.length === 0) {
        const appended = appendTurn(slug, {
          ...turn,
          ...engineInfo,
          target: studioTarget,
          locale_scope: localeScope,
          diff: [],
          status: "no-change",
          reply: (patch.rejectedReason ? `${reply}（${patch.rejectedReason}）` : reply).slice(0, 300),
          ignored: [],
        });
        return { ...appended, diff: [], target: studioTarget };
      }

      // 服务端硬作用域断言：编译候选前强制校验非目标区块、骨架、令牌与事实档案零变动。
      assertOnlyTargetMutated(blueprint, nextBlueprint, targetKeySet, {
        allowChrome: studioTarget.kind === "chrome",
        allowedChromeParts,
        allowedSlideKey: expectedSlideKey,
        beforeDossierDigest,
        afterDossierDigest: digest(dossier),
      });

      const gateResult = validateOptimizePatchGates({
        slug,
        workspaceRoot: root,
        dossier,
        baselineBlueprint: blueprint,
        candidateBlueprint: nextBlueprint,
      });
      const scored = {
        score_before: gateResult.baselineScore,
        findings_before: gateResult.baselineFindingsCount,
        changes,
        ignored: [],
        ...engineInfo,
      };
      if (!gateResult.ok) {
        const hard = gateResult.rejectionReasons;
        const appended = appendTurn(slug, {
          ...turn,
          ...scored,
          target: studioTarget,
          locale_scope: localeScope,
          diff,
          status: "rejected",
          reply,
          score_after: gateResult.trialScore,
          findings_after: gateResult.trialFindingsCount,
          new_hard_issues: hard,
          warning: "改动会引入新的阻断问题，未应用：" + hard.join("；").slice(0, 260),
        });
        return { ...appended, diff, target: studioTarget };
      }

      const snapshot: UndoSnapshot = {
        turn_id: turn.id,
        blueprint,
        layers: ["design"],
        artifacts: snapshotArtifacts(dir),
        preferences: preferencesBefore,
      };
      writeFileSync(join(dir, UNDO_FILE), JSON.stringify(snapshot, null, 2), "utf8");
      const diffSummary = diff
        .slice(0, 4)
        .map((item) => `${item.label}${item.locale ? `[${item.locale}]` : ""} ${item.before}→${item.after}`)
        .join("；");
      const plan: DesignPlan = {
        brief,
        planning: "reused",
        engine: patchReceipt.engine,
        runId: patchReceipt.runId,
        selection: current,
        layoutEditable: false,
        applied: ["visual"],
        reviewStatus: "skipped",
      };
      let run;
      try {
        ({ run } = await runSiteBuild({
          workspaceRoot: root,
          slug,
          mode: "optimize",
          source: "admin",
          dossier,
          editedLayers: ["design"],
          pendingFacts: readPendingFacts(slug),
          forgeMode: "layout-only",
          modelReview: false,
          reworkEnabled: false,
          collectReference: async () => ({
            blueprint: nextBlueprint,
            skipped: true,
            summary: `选区硬作用域局部改版（${studioTarget.target_id}）`,
          }),
          planner: async () => ({
            plan,
            summary: (`选区局部改版（${studioTarget.label}）：` + diffSummary).slice(0, 300),
            outputs: {
              changes: diff.length,
              target_id: studioTarget.target_id,
              target_kind: studioTarget.kind,
              locale_scope: localeScope,
            },
          }),
        }));
      } catch (error) {
        rmSync(join(dir, UNDO_FILE), { force: true });
        throw error;
      }
      const dropped = run.quality.total_score < gateResult.baselineScore;
      const updatedBlockOverrideForPref = nextBlueprint.blockOverrides?.[targetKey];
      recordTenantPreference(paths.dossierDir, {
        id: turn.id,
        message,
        changes,
        longTerm: isLongTermPreference,
        scope: preferenceScope,
        ...(updatedPresentationForPref && targetKey.length <= 160
          ? { blockVariants: { [targetKey]: updatedPresentationForPref } }
          : {}),
        ...(updatedBlockOverrideForPref && targetKey.length <= 160
          ? { blockOverrides: { [targetKey]: updatedBlockOverrideForPref } }
          : {}),
        ...(studioTarget.kind === "chrome" && nextBlueprint.chromeOverrides
          ? { chromeOverrides: nextBlueprint.chromeOverrides }
          : {}),
        ...(options.tone ? { tone: options.tone } : {}),
        ...(options.copyDirectives ? { copyDirectives: options.copyDirectives } : {}),
        ...(options.iaPreferences ? { iaPreferences: options.iaPreferences } : {}),
        ...(options.terminology ? { terminology: options.terminology } : {}),
      });
      const appended = appendTurn(
        slug,
        {
          ...turn,
          ...scored,
          target: studioTarget,
          locale_scope: localeScope,
          diff,
          status: "applied",
          reply,
          score_after: run.quality.total_score,
          findings_after: run.open_findings.length,
          build_run_id: run.run_id,
          ...(dropped
            ? {
                warning: `质量分从 ${gateResult.baselineScore} 降到 ${run.quality.total_score}，如不满意可一键撤销`,
              }
            : {}),
        },
        turn.id
      );
      return {
        ...appended,
        diff,
        target: studioTarget,
      };
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // 分支 B：向后兼容旧版 target_block_id 局部 presentation 调整（已修复递归槽位查找）
    // ═══════════════════════════════════════════════════════════════════════════
    if (target?.blockId) {
      const compiled = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
      const leafBlockId = extractLeafBlockId(target.blockId);
      const matched = compiled.pages
        .flatMap((p) => flattenPageBlocks(p.blocks))
        .find((b) => b.blockId === leafBlockId);
      if (!matched || (target.blockType && target.blockType !== matched.blockType)) {
        throw new AdminHttpError(404, `未找到指定区块：${target.blockId}`);
      }
      const resolvedBlockId = matched.blockId;
      const blockType = matched.blockType;
      const allowedVariants = [...(BLOCK_VARIANT_CATALOG[blockType] ?? [])];
      const currentPres: BlockPresentation = {
        ...(matched?.presentation ?? {}),
        ...(blueprint.blockVariants?.[blockType] ?? {}),
        ...(blueprint.blockVariants?.[resolvedBlockId] ?? {}),
      };

      let blockReceipt: Awaited<ReturnType<typeof requestBlockAdjustment>>;
      try {
        blockReceipt = await requestBlockAdjustment({
          brief,
          blockId: resolvedBlockId,
          blockType,
          allowedVariants,
          current: currentPres,
          message,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return appendTurn(slug, { ...turn, status: "failed", reply: ("模型未能解读该区块指令：" + reason).slice(0, 300) });
      }
      const { adjustment } = blockReceipt;
      const engineInfo = { engine: blockReceipt.engine, run_id: blockReceipt.runId };
      const reply = adjustment.reply.slice(0, 300) || "已解读该区块的局部调整";
      const nextPres: BlockPresentation = { ...blueprint.blockVariants?.[resolvedBlockId] };
      const changes: SiteOptimizeChange[] = [];
      const diff: ScopedOptimizeDiffItem[] = [];

      if (adjustment.variant !== "keep" && allowedVariants.includes(adjustment.variant) && adjustment.variant !== currentPres.variant) {
        changes.push({ field: "block_variant", before: currentPres.variant ?? "default", after: adjustment.variant });
        diff.push({
          target_id: resolvedBlockId,
          field: "presentation.variant",
          label: OPTIMIZE_FIELD_LABELS.block_variant,
          before: currentPres.variant ?? "default",
          after: adjustment.variant,
        });
        nextPres.variant = adjustment.variant;
      }
      if (adjustment.tone !== "keep") {
        const parsedTone = BlockToneEnum.safeParse(adjustment.tone);
        if (parsedTone.success && parsedTone.data !== (currentPres.tone ?? "default")) {
          changes.push({ field: "block_tone", before: currentPres.tone ?? "default", after: parsedTone.data });
          diff.push({
            target_id: resolvedBlockId,
            field: "presentation.tone",
            label: OPTIMIZE_FIELD_LABELS.block_tone,
            before: currentPres.tone ?? "default",
            after: parsedTone.data,
          });
          if (parsedTone.data === "default") delete nextPres.tone;
          else nextPres.tone = parsedTone.data;
        }
      }
      if (adjustment.columns !== "keep") {
        const parsedCols = BlockColumnsEnum.safeParse(adjustment.columns);
        if (parsedCols.success && parsedCols.data !== currentPres.columns) {
          changes.push({ field: "block_columns", before: currentPres.columns ?? "auto", after: parsedCols.data });
          diff.push({
            target_id: resolvedBlockId,
            field: "presentation.columns",
            label: OPTIMIZE_FIELD_LABELS.block_columns,
            before: currentPres.columns ?? "auto",
            after: parsedCols.data,
          });
          nextPres.columns = parsedCols.data;
        }
      }
      if (adjustment.media_ratio !== "keep") {
        const parsedRatio = BlockMediaRatioEnum.safeParse(adjustment.media_ratio);
        if (parsedRatio.success && parsedRatio.data !== (currentPres.mediaRatio ?? "auto")) {
          changes.push({ field: "block_media_ratio", before: currentPres.mediaRatio ?? "auto", after: parsedRatio.data });
          diff.push({
            target_id: resolvedBlockId,
            field: "presentation.mediaRatio",
            label: OPTIMIZE_FIELD_LABELS.block_media_ratio,
            before: currentPres.mediaRatio ?? "auto",
            after: parsedRatio.data,
          });
          if (parsedRatio.data === "auto") delete nextPres.mediaRatio;
          else nextPres.mediaRatio = parsedRatio.data;
        }
      }
      if (!changes.length) {
        const appended = appendTurn(slug, { ...turn, ...engineInfo, diff: [], status: "no-change", reply, ignored: [] });
        return { ...appended, diff: [] };
      }

      const nextBlueprint = structuredClone(blueprint);
      nextBlueprint.blockVariants = {
        ...(nextBlueprint.blockVariants ?? {}),
        [resolvedBlockId]: nextPres,
      };
      assertOnlyTargetMutated(blueprint, nextBlueprint, new Set([resolvedBlockId]), {
        beforeDossierDigest,
        afterDossierDigest: digest(dossier),
      });
      const gateResult = validateOptimizePatchGates({
        slug,
        workspaceRoot: root,
        dossier,
        baselineBlueprint: blueprint,
        candidateBlueprint: nextBlueprint,
      });
      const scored = {
        score_before: gateResult.baselineScore,
        findings_before: gateResult.baselineFindingsCount,
        changes,
        ignored: [],
        ...engineInfo,
      };
      if (!gateResult.ok) {
        const hard = gateResult.rejectionReasons;
        const appended = appendTurn(slug, {
          ...turn, ...scored, diff, status: "rejected", reply,
          score_after: gateResult.trialScore, findings_after: gateResult.trialFindingsCount, new_hard_issues: hard,
          warning: "改动会引入新的阻断问题，未应用：" + hard.join("；").slice(0, 260),
        });
        return { ...appended, diff };
      }

      const snapshot: UndoSnapshot = {
        turn_id: turn.id,
        blueprint,
        layers: ["design"],
        artifacts: snapshotArtifacts(dir),
        preferences: preferencesBefore,
      };
      writeFileSync(join(dir, UNDO_FILE), JSON.stringify(snapshot, null, 2), "utf8");
      const summary = changes.map((c) => `${OPTIMIZE_FIELD_LABELS[c.field]} ${c.before}→${c.after}`).join("，");
      const plan: DesignPlan = {
        brief, planning: "reused", engine: blockReceipt.engine, runId: blockReceipt.runId, selection: current,
        layoutEditable: false, applied: ["visual"], reviewStatus: "skipped",
      };
      let run;
      try {
        ({ run } = await runSiteBuild({
          workspaceRoot: root, slug, mode: "optimize", source: "admin", dossier, editedLayers: ["design"],
          pendingFacts: readPendingFacts(slug),
          forgeMode: "layout-only",
          modelReview: false,
          reworkEnabled: false,
          collectReference: async () => ({ blueprint: nextBlueprint, skipped: true, summary: `选区局部改版（${resolvedBlockId}）` }),
          planner: async () => ({ plan, summary: (`区块局部调整（${resolvedBlockId}）：` + summary).slice(0, 300), outputs: { changes: changes.length, target_block_id: resolvedBlockId } }),
        }));
      } catch (error) {
        rmSync(join(dir, UNDO_FILE), { force: true });
        throw error;
      }
      const dropped = run.quality.total_score < gateResult.baselineScore;
      recordTenantPreference(paths.dossierDir, {
        id: turn.id,
        message,
        changes,
        longTerm: isLongTermPreference,
        scope: preferenceScope,
        blockVariants: { [resolvedBlockId]: nextPres },
        ...(options.tone ? { tone: options.tone } : {}),
        ...(options.copyDirectives ? { copyDirectives: options.copyDirectives } : {}),
        ...(options.iaPreferences ? { iaPreferences: options.iaPreferences } : {}),
        ...(options.terminology ? { terminology: options.terminology } : {}),
      });
      const appended = appendTurn(slug, {
        ...turn, ...scored, diff, status: "applied", reply,
        score_after: run.quality.total_score, findings_after: run.open_findings.length,
        build_run_id: run.run_id,
        ...(dropped ? { warning: `质量分从 ${gateResult.baselineScore} 降到 ${run.quality.total_score}，如不满意可一键撤销` } : {}),
      }, turn.id);
      return { ...appended, diff };
    }

    let receipt: Awaited<ReturnType<typeof requestStorefrontAdjustment>>;
    try {
      receipt = await requestStorefrontAdjustment({
        brief,
        current: { hero: current.hero, cards: current.cards, journey: current.journey, detail: current.detail },
        colors: { primary_color: tokens.primaryColor, accent_color: tokens.accentColor },
        visual: {
          header_layout: tokens.headerLayout ?? "utility-industrial",
          footer_layout: tokens.footerLayout ?? "compact-3col",
          surface_mood: tokens.surfaceMood ?? "clean-white",
          density: tokens.density ?? "balanced",
          section_rhythm: tokens.sectionRhythm ?? "alternating-tint",
          button_style: tokens.buttonStyle ?? "solid",
          media_frame: tokens.mediaFrame ?? "edge-to-edge",
          typography_mood: tokens.typographyMood ?? "modern-sans",
        },
        message,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return appendTurn(slug, { ...turn, status: "failed", reply: ("模型未能解读这条消息：" + reason).slice(0, 300) });
    }
    const { adjustment } = receipt;
    const engineInfo = { engine: receipt.engine, run_id: receipt.runId };
    const reply = adjustment.reply.slice(0, 300) || "已解读本条消息";

    const next: StorefrontSelectionChoice = { ...current };
    const changes: SiteOptimizeChange[] = [];
    const ignored: string[] = [];
    const editable = isLayoutEditable(blueprint);
    let structureTouched = false;
    for (const field of LAYOUT_FIELDS) {
      const value = adjustment[field];
      if (value === "keep" || value === current[field]) continue;
      const parsed = StorefrontSelectionSchema.shape[field].safeParse(value);
      if (!parsed.success) continue;
      if (!editable) { ignored.push(`${OPTIMIZE_FIELD_LABELS[field]}：参考站蓝图的版式不可修改`); continue; }
      Object.assign(next, { [field]: parsed.data });
      changes.push({ field, before: current[field], after: parsed.data });
      if (field === "journey" || field === "detail") structureTouched = true;
    }
    const visualOverrides: Partial<DesignTokens> = {};
    for (const [field, key, schema] of VISUAL_TOKEN_FIELDS) {
      const value = adjustment[field];
      if (!value || value === "keep") continue;
      const parsed = schema.safeParse(value);
      if (!parsed.success) continue;
      const prev = tokens[key] ?? "default";
      if (parsed.data === prev) continue;
      Object.assign(visualOverrides, { [key]: parsed.data });
      changes.push({ field, before: String(prev), after: parsed.data });
    }
    const colors: { primaryColor?: string; accentColor?: string } = {};
    for (const [field, key] of [["primary_color", "primaryColor"], ["accent_color", "accentColor"]] as const) {
      const value = adjustment[field].trim();
      if (value === "keep" || !value) continue;
      if (!HEX.test(value)) { ignored.push(`${OPTIMIZE_FIELD_LABELS[field]}：${value} 不是 #RRGGBB 颜色`); continue; }
      const upper = value.toUpperCase();
      if (upper === tokens[key].toUpperCase()) continue;
      colors[key] = upper;
      changes.push({ field, before: tokens[key], after: upper });
    }
    if (!changes.length) {
      return appendTurn(slug, { ...turn, ...engineInfo, status: "no-change", reply, ignored });
    }

    const plan: DesignPlan = {
      brief, planning: "fresh", engine: receipt.engine, runId: receipt.runId, selection: next,
      layoutEditable: structureTouched && editable, applied: ["visual"], reviewStatus: "skipped",
    };
    const candidate = structuredClone(blueprint);
    Object.assign(candidate.designTokens, colors, visualOverrides);
    candidate.designTokens.heroVariant = next.hero;
    candidate.designTokens.cardStyle = next.cards;
    if (next.hero !== current.hero) {
      syncHeroVariantOverride(candidate);
    }
    if (structureTouched && editable) {
      applySitePlan(plan, candidate);
    }
    const editedLayers: BlueprintLayer[] = structureTouched ? ["design", "structure"] : ["design"];
    const gateResult = validateOptimizePatchGates({
      slug,
      workspaceRoot: root,
      dossier,
      baselineBlueprint: blueprint,
      candidateBlueprint: candidate,
    });
    const scored = {
      score_before: gateResult.baselineScore, findings_before: gateResult.baselineFindingsCount, changes, ignored, ...engineInfo,
    };
    if (!gateResult.ok) {
      const hard = gateResult.rejectionReasons;
      return appendTurn(slug, {
        ...turn, ...scored, status: "rejected", reply,
        score_after: gateResult.trialScore, findings_after: gateResult.trialFindingsCount, new_hard_issues: hard,
        warning: "改动会引入新的阻断问题，未应用：" + hard.join("；").slice(0, 260),
      });
    }

    const snapshot: UndoSnapshot = {
      turn_id: turn.id,
      blueprint,
      layers: editedLayers,
      artifacts: snapshotArtifacts(dir),
      preferences: preferencesBefore,
    };
    writeFileSync(join(dir, UNDO_FILE), JSON.stringify(snapshot, null, 2), "utf8");
    const summary = changes.map((c) => `${OPTIMIZE_FIELD_LABELS[c.field]} ${c.before}→${c.after}`).join("，");
    let run;
    try {
      ({ run } = await runSiteBuild({
        workspaceRoot: root, slug, mode: "optimize", source: "admin", dossier, editedLayers,
        pendingFacts: readPendingFacts(slug),
        forgeMode: "layout-only",
        modelReview: false,
        reworkEnabled: false,
        collectReference: async () => ({ blueprint: candidate, skipped: true, summary: "沿用已存蓝图，仅按对话调整版式与配色" }),
        planner: async () => ({ plan, summary: ("对话调整：" + summary).slice(0, 300), outputs: { changes: changes.length } }),
      }));
    } catch (error) {
      rmSync(join(dir, UNDO_FILE), { force: true });
      throw error;
    }
    const dropped = run.quality.total_score < gateResult.baselineScore;
    recordTenantPreference(paths.dossierDir, {
      id: turn.id,
      message,
      changes,
      longTerm: isLongTermPreference,
      scope: preferenceScope,
      ...(options.tone ? { tone: options.tone } : {}),
      ...(options.copyDirectives ? { copyDirectives: options.copyDirectives } : {}),
      ...(options.iaPreferences ? { iaPreferences: options.iaPreferences } : {}),
      ...(options.terminology ? { terminology: options.terminology } : {}),
    });
    return appendTurn(slug, {
      ...turn, ...scored, status: "applied", reply,
      score_after: run.quality.total_score, findings_after: run.open_findings.length,
      build_run_id: run.run_id,
      ...(dropped ? { warning: `质量分从 ${gateResult.baselineScore} 降到 ${run.quality.total_score}，如不满意可一键撤销` } : {}),
    }, turn.id);
  });
}

/** 撤销最近一次已应用的对话改动：保护历史封存候选与验收记录不被篡改，必要时通过 runSiteBuild 重建干净撤销候选并恢复偏好记忆。 */
export async function undoOptimize(slug: string, actor: string) {
  return withSiteJobLock(slug, "undo", actor, async () => {
    const root = resolveWorkspaceRoot();
    const dir = artifactsDirOf(slug);
    const history = readOptimizeHistory(slug);
    const file = join(dir, UNDO_FILE);
    if (!history.undo_turn_id || !existsSync(file)) throw new AdminHttpError(409, "没有可撤销的改动");
    const snapshot = JSON.parse(readFileSync(file, "utf8")) as UndoSnapshot;
    const target = history.turns.find((t) => t.id === snapshot.turn_id);
    if (snapshot.turn_id !== history.undo_turn_id || !target) throw new AdminHttpError(409, "撤销快照与最近一次改动不一致");
    const before = readSiteBuildRun(root, slug);
    const blueprint = TemplateBlueprintSchema.parse(snapshot.blueprint);
    const layers: BlueprintLayer[] = snapshot.layers?.length ? snapshot.layers : ["design"];
    const paths = resolveTenantWorkspacePaths(root, slug);
    if (!before || before.run_id !== target.build_run_id || before.input_hash !== sourceRevision(paths)) {
      throw new AdminHttpError(409, "站点已变化，不能撤销并覆盖后续编辑");
    }

    const dossier = loadTenantDossier(slug);
    pinLiveVersion(paths);

    // 优先检查撤销前的历史封存候选是否完全完好且与恢复后的 sourceRevision 一致；
    // 若一致则零篡改切回历史回执，否则绝不修改任何历史候选目录或 validation.json，通过 runSiteBuild 生成全新隔离撤销候选。
    const priorRunRaw = snapshot.artifacts?.[BUILD_RUN_ARTIFACT_FILE];
    const parsedPrior = priorRunRaw ? SiteBuildRunSchema.safeParse(safeJsonParse(priorRunRaw)) : null;
    const priorRun = parsedPrior?.success ? parsedPrior.data : null;

    let restoredIntactPrior = false;
    let afterRun: SiteBuildRun | null = null;

    if (priorRun && priorRun.slug === slug && priorRun.input_hash && priorRun.candidate_hash) {
      try {
        const priorFiles = buildFiles(root, slug, priorRun.run_id);
        const priorBlueprint = existsSync(priorFiles.candidate.dossierDir)
          ? readWorkspaceBlueprint(priorFiles.candidate)
          : undefined;
        const candidateIntact =
          existsSync(priorFiles.result) &&
          existsSync(priorFiles.candidate.siteCompiledJsonFile) &&
          candidateRevision(priorFiles.candidate) === priorRun.candidate_hash &&
          Boolean(priorBlueprint) &&
          stableSerialize(priorBlueprint) === stableSerialize(blueprint);

        if (candidateIntact) {
          const currentBlueprintOnDisk = readWorkspaceBlueprint(paths);
          writeWorkspaceBlueprint(paths, blueprint, layers);
          if (sourceRevision(paths) === priorRun.input_hash) {
            for (const [name, content] of Object.entries(snapshot.artifacts)) {
              if (content === null) rmSync(join(dir, name), { force: true });
              else writeFileSync(join(dir, name), content, "utf8");
            }
            restoredIntactPrior = true;
            afterRun = priorRun;
          } else if (currentBlueprintOnDisk) {
            writeWorkspaceBlueprint(paths, currentBlueprintOnDisk, layers);
          }
        }
      } catch {
        // 历史候选不可复用时回退走新建隔离撤销候选路径，绝不篡改历史目录
      }
    }

    if (!restoredIntactPrior) {
      const plan: DesignPlan = {
        brief: storefrontBrief(dossier),
        planning: "reused",
        selection: currentSelection(blueprint),
        layoutEditable: false,
        applied: ["visual"],
        reviewStatus: "skipped",
      };
      const { run: undoRun } = await runSiteBuild({
        workspaceRoot: root,
        slug,
        mode: "optimize",
        editedLayers: layers,
        source: "admin",
        dossier,
        pendingFacts: readPendingFacts(slug),
        forgeMode: "layout-only",
        modelReview: false,
        reworkEnabled: false,
        collectReference: async () => ({
          blueprint,
          skipped: true,
          summary: "对话优化撤销恢复上一份蓝图与偏好配置",
        }),
        planner: async () => ({
          plan,
          summary: "对话优化撤销恢复",
          outputs: { source: "optimize-undo" },
        }),
      });
      afterRun = undoRun;
    }

    restorePreferences(paths.dossierDir, snapshot.preferences);
    rmSync(file, { force: true });
    return appendTurn(slug, {
      ...baseTurn(actor, "撤销上一次改动"),
      status: "undone",
      reply: "已恢复到改动前的版式与配色",
      undo_of: target.id,
      changes: target.changes.map((c) => ({ field: c.field, before: c.after, after: c.before })),
      score_before: before.quality.total_score,
      score_after: afterRun?.quality.total_score ?? null,
      findings_before: before.open_findings.length,
      findings_after: afterRun?.open_findings.length ?? null,
      ...(afterRun && !restoredIntactPrior ? { build_run_id: afterRun.run_id } : {}),
    }, null);
  });
}
