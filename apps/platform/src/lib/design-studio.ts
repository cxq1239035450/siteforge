/**
 * @file 可视化设计台服务（方案二）：读取与编辑全局 Design Tokens、区块变体/内容与壳体覆写/顺序/显隐及白名单 CSS 变量覆写，保存始终生成隔离候选。
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { basename, extname, join, resolve, sep } from "node:path";
import * as agentAdapter from "@siteforge/adapters/src/agent";
import {
  BlockContentOverrideSchema,
  BlockPresentationSchema,
  ChromeOverridesSchema,
  CustomBlockPlacementSchema,
  DesignStudioSlotMediaItemSchema,
  DesignTokensSchema,
  MediaBindingsSchema,
  MediaInventorySchema,
  MediaPlanSchema,
  TemplateBlueprintSchema,
  ThemeOverridesSchema,
  buildMediaSlotKey,
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  type BlockContentOverride,
  type BlockLocalStyle,
  type BlockPresentation,
  type ChromeOverrides,
  type CompiledBlock,
  type CompiledBlockLeaf,
  type CompiledPage,
  type CompiledTenantSite,
  type CustomBlockPlacement,
  type Density,
  type DesignStudioAssemblyPreset,
  type DesignStudioAssemblyPresetId,
  type DesignStudioBlockItem,
  type DesignStudioBlockSubitem,
  type DesignStudioBlockVariantOption,
  type DesignStudioContrastReport,
  type DesignStudioDeleteBlockRequest,
  type DesignStudioLibraryBlock,
  type DesignStudioModularOperation,
  type DesignStudioPageSummary,
  type DesignStudioSaveRequest,
  type DesignStudioSlotMediaItem,
  type DesignStudioState,
  type DesignTokens,
  type EnterpriseDossier,
  type HeroSlideOverride,
  type MediaBindingEntry,
  type MediaBindings,
  type MediaInventory,
  type MediaPlan,
  type ModularBlockCopyOverride,
  type PageType,
  type SessionProfile,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { BLOCK_VARIANT_CATALOG } from "@siteforge/blocks";
import {
  applyMediaBindingsToCompiledSite,
  compiledStructureIssue,
  flattenPageBlocks,
  processImageLocally,
  resolveTargetDimensions,
  structureEditIssue,
  REQUIRED_BLOCK_TYPES,
  SiteGeneratorEngine,
  resolveTenantWorkspacePaths,
  type BlueprintLayer,
} from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { loadTenantDossier, readPendingFacts } from "./admin-service";
import { buildFiles, candidateRevision, digest, sourceRevision, writeJson } from "./build-files";
import { LIVE_PREVIEW_RUN_ID, PREVIEW_COOKIE, hasLiveRelease } from "./build-preview";
import { loadSharpInProcess } from "./material-media";
import {
  MEDIA_BINDINGS_ARTIFACT_FILE,
  MEDIA_INVENTORY_ARTIFACT_FILE,
  MEDIA_PLAN_ARTIFACT_FILE,
  buildMediaInventory,
  buildReadOnlyMediaPlan,
} from "./media-inventory";
import { BUILD_RUN_ARTIFACT_FILE, contrastBetween, heroTextContrast, readSiteBuildRun, runSiteBuild } from "./site-build-orchestrator";
import {
  THEME_PRESETS,
  contrastWithWhite,
  evaluateSiteQuality,
} from "./site-designer-skill";
import { withSiteJobLock } from "./site-job-lock";
import { listVerifiedSiteMediaPaths, verifyWebpBuffer } from "./site-media-pool";
import { currentSelection, isLayoutEditable, readEditorDesign } from "./site-profile";
import type { DesignPlan } from "./storefront-workflow";
import { storefrontBrief } from "./storefront-workflow";
import {
  getLongTermPreferences,
  recordTenantPreference,
  resolvePreferencesPaths,
  restoreTenantPreferencesFiles,
  snapshotTenantPreferencesFiles,
  updateLockedSlotsPreference,
  type TenantPreferencesSnapshot,
} from "./tenant-preferences";
import { syncHeroVariantOverride } from "./web-designer-agent";

const STUDIO_UNDO_FILE = "design-studio-undo.json";
const STUDIO_REVISIONS_FILE = "design-studio-revisions.json";
const MAX_STUDIO_REVISIONS = 50;
const DARK_TECH_CANVAS = "#0B1120";
const SAFE_BLOCK_ID_RE = /^[A-Za-z0-9_.:/-]{1,160}$/;
const SAFE_ROUTE_RE = /^\/[A-Za-z0-9/_-]{0,240}$/;
const RESETTABLE_PREF_KEYS = [
  "heroCarousel",
  "headerLayout",
  "footerLayout",
  "surfaceMood",
] as const;

interface StudioUndoSnapshot {
  blueprint: TemplateBlueprint;
  run_id: string;
  layers: BlueprintLayer[];
  preferences?: TenantPreferencesSnapshot | string | null;
}

/** 统一追加式多步版本栈中的单条设计台快照记录。 */
export interface StudioRevisionEntry {
  id: string;
  created_at: string;
  actor: string;
  action: "baseline" | "save" | "undo" | "redo" | "restore";
  summary: string;
  run_id: string | null;
  revision_hash: string;
  layers: BlueprintLayer[];
  blueprint: TemplateBlueprint;
  preferences?: TenantPreferencesSnapshot | string | null;
}

/** 持久化至 `design-studio-revisions.json` 的追加式版本历史与活跃撤销/重做指针。 */
export interface StudioRevisionStack {
  schema_version: 1;
  cursor: number;
  branch_ids: string[];
  entries: StudioRevisionEntry[];
}

/** 面向前端版本历史面板与 API 响应的轻量化版本摘要条目（不含大体积完整蓝图）。 */
export interface StudioRevisionSummaryItem {
  id: string;
  index: number;
  created_at: string;
  actor: string;
  action: StudioRevisionEntry["action"];
  summary: string;
  run_id: string | null;
  revision_hash: string;
  layers: BlueprintLayer[];
  is_current: boolean;
  on_active_branch: boolean;
}

/** 设计台多步撤销/重做状态与版本时间线汇总。 */
export interface StudioRevisionHistorySummary {
  cursor: number;
  total: number;
  can_undo: boolean;
  can_redo: boolean;
  entries: StudioRevisionSummaryItem[];
}

/** 附带多步撤销/重做元信息的完整设计台状态（100% 向下兼容 DesignStudioState）。 */
export interface DesignStudioStateWithRevisions extends DesignStudioState {
  can_redo: boolean;
  revision_history: StudioRevisionHistorySummary;
}

/** 服务端 Playwright 真实 DOM 区块截图结果（浏览器不可用时优雅指示客户端回退）。 */
export interface BlockScreenshotCaptureResult {
  ok: boolean;
  block_id: string;
  route: string;
  viewport: "desktop" | "tablet" | "mobile";
  mime_type?: "image/webp";
  width?: number;
  height?: number;
  bytes?: number;
  data_url?: string;
  fallback_required?: boolean;
  reason?: string;
}

/** 快照租户长期偏好文件（权威路径与历史镜像），用于撤销时完整还原。 */
function snapshotPreferences(dossierDir: string): TenantPreferencesSnapshot {
  return snapshotTenantPreferencesFiles(dossierDir);
}

/** 将租户长期偏好文件还原到撤销前状态（向下兼容纯字符串旧快照）。 */
function restorePreferences(
  dossierDir: string,
  raw: TenantPreferencesSnapshot | string | null | undefined
): void {
  restoreTenantPreferencesFiles(dossierDir, raw);
}

/** 当设计台将可选令牌显式置为 null（恢复自动策略）时，同步移除权威与镜像 preferences.json 中的对应长期覆盖。 */
function clearResetPreferences(
  dossierDir: string,
  tokensPatch: NonNullable<DesignStudioSaveRequest["design_tokens"]>
): void {
  const keysToClear = RESETTABLE_PREF_KEYS.filter(
    (key) => (tokensPatch as Record<string, unknown>)[key] === null
  );
  if (keysToClear.length === 0) return;
  const { canonicalFile, legacyFile } = resolvePreferencesPaths(dossierDir);
  for (const file of [canonicalFile, legacyFile]) {
    if (!file || !existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as {
        long_term?: Record<string, unknown>;
        updated_at?: string;
      };
      if (!parsed || typeof parsed !== "object" || !parsed.long_term || typeof parsed.long_term !== "object") {
        continue;
      }
      let mutated = false;
      for (const key of keysToClear) {
        if (key in parsed.long_term) {
          delete parsed.long_term[key];
          mutated = true;
        }
      }
      if (mutated) {
        parsed.updated_at = new Date().toISOString();
        writeFileSync(file, JSON.stringify(parsed, null, 2), "utf8");
      }
    } catch {
      // 偏好文件损坏时忽略清理，不阻断主保存流程
    }
  }
}

/** 计算当前配色的 WCAG 对比度实时诊断报告；dark-tech 模式与前端设计台一致按暗夜画布 (#0B1120) 与纯白双面取优。 */
export function computeContrastReport(tokens: DesignTokens): DesignStudioContrastReport {
  const isDarkMood = tokens.surfaceMood === "dark-tech";
  const primaryRaw = isDarkMood
    ? Math.max(contrastWithWhite(tokens.primaryColor), contrastBetween(tokens.primaryColor, DARK_TECH_CANVAS))
    : contrastWithWhite(tokens.primaryColor);
  const accentRaw = isDarkMood
    ? Math.max(contrastWithWhite(tokens.accentColor), contrastBetween(tokens.accentColor, DARK_TECH_CANVAS))
    : contrastWithWhite(tokens.accentColor);
  const primary = Math.round(primaryRaw * 100) / 100;
  const accent = Math.round(accentRaw * 100) / 100;
  const hero = heroTextContrast(tokens);
  const heroRatio = Math.round(hero.ratio * 100) / 100;
  const warnings: string[] = [];
  if (primary < 4.5) {
    warnings.push(
      isDarkMood
        ? `主色在暗夜画布 (${DARK_TECH_CANVAS}) 与白色下的最高对比度为 ${primary}:1，低于 4.5:1`
        : `主色与白色对比度为 ${primary}:1，低于 4.5:1`
    );
  }
  if (accent < 3.0) {
    warnings.push(
      isDarkMood
        ? `强调色在暗夜画布 (${DARK_TECH_CANVAS}) 与白色下的最高对比度为 ${accent}:1，低于 3.0:1`
        : `强调色与白色对比度为 ${accent}:1，低于 3.0:1`
    );
  }
  if (heroRatio < 4.5) warnings.push(`首屏文字对比度为 ${heroRatio}:1，低于 4.5:1`);
  return {
    primary_on_white: primary,
    accent_on_white: accent,
    hero_ratio: heroRatio,
    pass: warnings.length === 0,
    warnings,
  };
}

/** 结合 surfaceMood（含 dark-tech 暗底画布）生成与前端预览一致的硬性对比度阻断项列表。 */
function hardContrastFindings(tokens: DesignTokens): Array<{ code: string; message: string }> {
  const report = computeContrastReport(tokens);
  const isDarkMood = tokens.surfaceMood === "dark-tech";
  const issues: Array<{ code: string; message: string }> = [];
  if (report.primary_on_white < 4.5) {
    issues.push({
      code: "contrast-primary",
      message: isDarkMood
        ? `主色 ${tokens.primaryColor} 在暗夜画布 (${DARK_TECH_CANVAS}) 与白色下的最高对比度 ${report.primary_on_white}，低于 4.5`
        : `主色 ${tokens.primaryColor} 与白色对比度 ${report.primary_on_white}，低于 4.5`,
    });
  }
  if (report.accent_on_white < 3.0) {
    issues.push({
      code: "contrast-accent",
      message: isDarkMood
        ? `强调色 ${tokens.accentColor} 在暗夜画布 (${DARK_TECH_CANVAS}) 与白色下的最高对比度 ${report.accent_on_white}，低于 3.0`
        : `强调色 ${tokens.accentColor} 与白色对比度 ${report.accent_on_white}，低于 3.0`,
    });
  }
  if (report.hero_ratio < 4.5) {
    issues.push({
      code: "contrast-hero",
      message: `首屏文字对比度 ${report.hero_ratio}，低于 4.5`,
    });
  }
  return issues;
}

const CUSTOM_INSERTABLE_BLOCK_TYPES = new Set([
  "BentoGridBlock",
  "SplitLayoutBlock",
  "CaseStudiesBlock",
  "ResourceDownloadsBlock",
  "TestimonialsBlock",
  "MediaStoryBlock",
  "FeatureHighlightsBlock",
  "ProcessTimelineBlock",
  "FactoryProofGalleryBlock",
]);

/** 与 @siteforge/blocks BLOCK_VARIANT_CATALOG 对齐的中文版式变体名称映射。 */
const BLOCK_VARIANT_LABELS: Readonly<Record<string, string>> = {
  split: "左右分栏",
  centered: "居中构图",
  banner: "主色渐变通栏",
  "editorial-fullbleed": "全幅画册深底",
  "bento-showcase": "拼盘网格首屏",
  "industrial-spec": "工业规格总览",
  "industry-pathway": "行业场景分流首屏",
  "inline-rfq": "首屏嵌入式快速询价",
  "asymmetric-proof": "非对称主图与浮动背书",
  "catalog-search": "SKU 与参数直搜型",
  "oem-dual-track": "OEM/ODM 双轨分流型",
  "video-factory-tour": "云探厂视频沉浸型",
  "tabbed-category": "交互分类切屏型",
  "lookbook-editorial": "B2B 品牌画册热点型",
  "product-demo-split": "产品即演示交互型",
  "carousel-fullbleed": "全屏多图轮播 Banner",
  "carousel-thumbs": "缩略图导航轮播 Banner",
  "carousel-split-product": "左文右产品轮播 Banner",
  "carousel-tradeshow-promo": "外贸展会与新品双帧轮播",
  "split-video-carousel": "视频与实拍混合轮播",
  "spec-cards": "标准参数卡",
  "lookbook-grid": "3:4 画册网格",
  "asymmetric-feature": "首款主推不对称",
  "compact-list": "紧凑工程目录行",
  cards: "标准等宽卡",
  "bento-grid": "错落 Bento 网格",
  "numbered-editorial": "编号杂志横栏",
  "editorial-tiles": "大图叠层砖块",
  "compact-directory": "双栏紧凑索引",
  mosaic: "标准画廊双栏",
  "split-showcase": "左大右双拼贴",
  "editorial-dossier": "杂志左栏档案",
  grid: "等宽步骤卡",
  "connected-rail": "顶线贯穿轨道",
  "vertical-editorial": "左黏性右纵列",
  "editorial-split": "编辑双栏案例",
  "compact-strip": "紧凑案例横条",
  table: "工程资料清单",
  "card-grid": "下载卡片网格",
  "quotes-grid": "多列评价网格",
  "featured-quote": "大字领衔引语",
  "split-left": "左文右图叙事",
  "split-right": "左图右文叙事",
  "cinema-band": "宽银幕叙事横幅",
  "50-50": "50 / 50 等宽双栏",
  "60-40": "60 / 40 左宽右窄",
  "40-60": "40 / 60 左窄右宽",
  "sticky-left": "左侧吸顶双栏",
  asymmetric: "错落 Bento 网格",
  "metrics-first": "指标领衔网格",
  "magazine-grid": "杂志卡片网格",
  "editorial-list": "编辑纵列清单",
  "card-rows": "横向摘要行",
};

/** 三套 AI 智能拼接预设：高转化短节奏 / 采购参数优先 / B2B 旗舰标准。 */
const DESIGN_STUDIO_ASSEMBLY_PRESETS: readonly DesignStudioAssemblyPreset[] = [
  {
    id: "high-conversion-short",
    label: "高转化短节奏（5 屏）",
    description:
      "暗夜 Bento 首屏直出核心价值，紧接不对称主推产品、交付案例、买家问答与品牌色询盘，隐藏中段冗余模块。",
    target_pace: "4-5 屏短节奏",
    sections: [
      "HeroMetricsBlock",
      "ProductShowcaseGridBlock",
      "CaseStudiesBlock",
      "FactoryProofGalleryBlock",
      "BuyerFaqAccordionBlock",
      "RfqInquiryFormBlock",
    ],
    hidden_block_types: [
      "BrandLogoWallBlock",
      "FeatureHighlightsBlock",
      "CategoryMatrixBlock",
      "ComparisonMatrixBlock",
      "ProcessTimelineBlock",
      "TopicIndexBlock",
    ],
    block_variants: {
      "home:HeroMetricsBlock": { variant: "bento-showcase", tone: "dark" },
      "home:ProductShowcaseGridBlock": {
        variant: "asymmetric-feature",
        tone: "default",
        columns: "2",
        mediaRatio: "4:3",
      },
      "home:FactoryProofGalleryBlock": { variant: "split-showcase", tone: "tinted" },
      "home:RfqInquiryFormBlock": { tone: "brand" },
    },
    design_tokens_patch: {
      heroVariant: "bento-showcase",
      density: "airy",
      sectionRhythm: "high-contrast-bands",
    },
  },
  {
    id: "spec-first",
    label: "采购参数优先（6 屏）",
    description:
      "强化工业规格总览首屏、认证背书、紧凑目录行、横向参数对比表与贯穿工艺轨道，便于采购工程师快速选型。",
    target_pace: "6 屏参数选型",
    sections: [
      "HeroMetricsBlock",
      "BrandLogoWallBlock",
      "ProductShowcaseGridBlock",
      "ComparisonMatrixBlock",
      "ProcessTimelineBlock",
      "BuyerFaqAccordionBlock",
      "RfqInquiryFormBlock",
    ],
    hidden_block_types: [
      "FeatureHighlightsBlock",
      "CategoryMatrixBlock",
      "FactoryProofGalleryBlock",
      "TopicIndexBlock",
    ],
    block_variants: {
      "home:HeroMetricsBlock": { variant: "industrial-spec", tone: "default" },
      "home:BrandLogoWallBlock": { tone: "tinted" },
      "home:ProductShowcaseGridBlock": { variant: "compact-list", tone: "default" },
      "home:ComparisonMatrixBlock": { tone: "tinted" },
      "home:ProcessTimelineBlock": { variant: "connected-rail", tone: "default" },
      "home:BuyerFaqAccordionBlock": { tone: "tinted" },
      "home:RfqInquiryFormBlock": { tone: "brand" },
    },
    design_tokens_patch: {
      heroVariant: "industrial-spec",
      density: "compact",
      sectionRhythm: "alternating-tint",
    },
  },
  {
    id: "b2b-flagship",
    label: "B2B 旗舰标准（8 屏）",
    description:
      "完整呈现首屏定位、认证墙、核心优势、分类矩阵、产品目录、工厂实景、交付流程、买家问答与询盘。",
    target_pace: "7-8 屏旗舰标准",
    sections: [
      "HeroMetricsBlock",
      "BrandLogoWallBlock",
      "FeatureHighlightsBlock",
      "CategoryMatrixBlock",
      "ProductShowcaseGridBlock",
      "ComparisonMatrixBlock",
      "FactoryProofGalleryBlock",
      "ProcessTimelineBlock",
      "BuyerFaqAccordionBlock",
      "RfqInquiryFormBlock",
    ],
    hidden_block_types: [],
    block_variants: {
      "home:HeroMetricsBlock": { variant: "split", tone: "default" },
      "home:BrandLogoWallBlock": { tone: "tinted" },
      "home:FeatureHighlightsBlock": { variant: "bento-grid", tone: "default", columns: "3" },
      "home:CategoryMatrixBlock": { variant: "cards", tone: "tinted", columns: "3" },
      "home:ProductShowcaseGridBlock": {
        variant: "spec-cards",
        tone: "default",
        columns: "3",
        mediaRatio: "4:3",
      },
      "home:FactoryProofGalleryBlock": { variant: "split-showcase", tone: "tinted" },
      "home:ProcessTimelineBlock": { variant: "grid", tone: "default", columns: "4" },
      "home:BuyerFaqAccordionBlock": { tone: "tinted" },
      "home:RfqInquiryFormBlock": { tone: "brand" },
    },
    design_tokens_patch: {
      heroVariant: "split",
      density: "balanced",
      sectionRhythm: "alternating-tint",
    },
  },
];

/** 按 BLOCK_VARIANT_CATALOG 白名单生成某区块类型的版式变体选项列表。 */
function resolveBlockVariantOptions(blockType: string): DesignStudioBlockVariantOption[] {
  const allowed = BLOCK_VARIANT_CATALOG[blockType] ?? [];
  return allowed.map((id) => ({
    id,
    label: BLOCK_VARIANT_LABELS[id] ?? id,
  }));
}

/** 将设计台留白密度枚举映射为单区块受控样式 paddingScale。 */
function densityToPaddingScale(density: Density): NonNullable<BlockLocalStyle["paddingScale"]> {
  if (density === "compact") return "compact";
  if (density === "airy") return "spacious";
  return "normal";
}

/** 将单区块受控样式 paddingScale 反向映射为设计台留白密度枚举。 */
function paddingScaleToDensity(
  scale?: BlockLocalStyle["paddingScale"]
): Density | undefined {
  if (scale === "compact") return "compact";
  if (scale === "spacious") return "airy";
  if (scale === "normal") return "balanced";
  return undefined;
}

/** 按标识查找对应的 AI 智能拼接预设配置。 */
function resolveAssemblyPreset(
  presetId: DesignStudioAssemblyPresetId
): DesignStudioAssemblyPreset {
  const preset = DESIGN_STUDIO_ASSEMBLY_PRESETS.find((item) => item.id === presetId);
  if (!preset) {
    throw new AdminHttpError(400, `未知的 AI 智能拼接预设：${presetId}`);
  }
  return preset;
}

/** 返回可视化设计台可用的三套 AI 智能拼接预设清单。 */
export function listDesignStudioAssemblyPresets(): DesignStudioAssemblyPreset[] {
  return DESIGN_STUDIO_ASSEMBLY_PRESETS.map((preset) => structuredClone(preset));
}

/** 根据租户核验档案动态生成设计台模块积木库清单，补充分类、线框标识、合法变体与默认视觉表现。 */
function buildAvailableLibraryBlocks(dossier: EnterpriseDossier): DesignStudioLibraryBlock[] {
  const hasCases = (dossier.caseStudies?.length ?? 0) > 0;
  const hasResources = (dossier.resources?.length ?? 0) > 0;
  const hasTestimonials = (dossier.testimonials?.length ?? 0) > 0;
  const hasStories = (dossier.stories?.length ?? 0) > 0;
  const hasHighlights = (dossier.highlights?.length ?? 0) > 0;
  const hasProcess = (dossier.processSteps?.length ?? 0) > 0;
  const hasCategories = dossier.categories.length > 0;
  const hasProducts = dossier.products.length > 0;
  const hasTrustLogos =
    (dossier.partnerBrands?.length ?? 0) > 0 ||
    dossier.trustSignals.certifications.length > 0 ||
    dossier.trustSignals.clientRegions.length > 0;
  const hasApplications = dossier.products.some((product) => product.applications.length > 0);
  const hasFaqs = dossier.products.some((product) => product.faqs.length > 0);
  const hasBentoData =
    hasCategories ||
    dossier.trustSignals.factoryMetrics.length > 0 ||
    hasHighlights;

  return [
    {
      block_type: "HeroMetricsBlock",
      label: "首屏价值主张 (Hero)",
      category: "首屏与引导",
      wireframe_kind: "hero-split",
      description: "品牌核心定位、行动按钮、轮播主图与关键产能指标位。",
      available: true,
      required: true,
      can_insert_custom: false,
      variants: resolveBlockVariantOptions("HeroMetricsBlock"),
      default_presentation: {
        variant: "split",
        tone: "default",
        density: "balanced",
        columns: "2",
        mediaRatio: "4:3",
      },
    },
    {
      block_type: "BrandLogoWallBlock",
      label: "品牌与认证背书墙",
      category: "信任与背书",
      wireframe_kind: "brand-logos",
      description: "集中展示核验国际认证徽章、服务区域与合作客户背书。",
      available: hasTrustLogos,
      ...(hasTrustLogos ? {} : { reason: "请在企业档案补充认证资质、服务区域或合作品牌" }),
      can_insert_custom: false,
      variants: resolveBlockVariantOptions("BrandLogoWallBlock"),
      default_presentation: {
        tone: "tinted",
        density: "compact",
        columns: "4",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "FeatureHighlightsBlock",
      label: "核心制造优势",
      category: "信任与背书",
      wireframe_kind: "feature-highlights",
      description: "复用核验制造优势卡片，可配合不同色调与 Bento/编号杂志变体穿插页面。",
      available: hasHighlights,
      ...(hasHighlights ? {} : { reason: "请在企业档案补充 highlights 优势条" }),
      can_insert_custom: true,
      variants: resolveBlockVariantOptions("FeatureHighlightsBlock"),
      default_presentation: {
        variant: "cards",
        tone: "default",
        density: "balanced",
        columns: "3",
        mediaRatio: "4:3",
      },
    },
    {
      block_type: "FactoryProofGalleryBlock",
      label: "工厂与资质实景",
      category: "信任与背书",
      wireframe_kind: "factory-proof",
      description: "呈现制造方法论、国际认证与工厂实拍图库。",
      available: true,
      can_insert_custom: true,
      variants: resolveBlockVariantOptions("FactoryProofGalleryBlock"),
      default_presentation: {
        variant: "mosaic",
        tone: "tinted",
        density: "balanced",
        columns: "2",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "ProcessTimelineBlock",
      label: "生产与品控流程",
      category: "信任与背书",
      wireframe_kind: "process-timeline",
      description: "展示标准打样、量产与质检交付步骤。",
      available: hasProcess,
      ...(hasProcess ? {} : { reason: "请在企业档案补充 processSteps 工艺步骤" }),
      can_insert_custom: true,
      variants: resolveBlockVariantOptions("ProcessTimelineBlock"),
      default_presentation: {
        variant: "grid",
        tone: "default",
        density: "balanced",
        columns: "4",
        mediaRatio: "4:3",
      },
    },
    {
      block_type: "CaseStudiesBlock",
      label: "工程交付案例展示",
      category: "信任与背书",
      wireframe_kind: "case-studies",
      description: "展示客户工况、交付成效与核验指标，支持关联产品型号直达。",
      available: hasCases,
      ...(hasCases ? {} : { reason: "请在企业档案补充 caseStudies 核验案例" }),
      can_insert_custom: true,
      variants: resolveBlockVariantOptions("CaseStudiesBlock"),
      default_presentation: {
        variant: "cards",
        tone: "tinted",
        density: "balanced",
        columns: "2",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "TestimonialsBlock",
      label: "核验采购方评价",
      category: "信任与背书",
      wireframe_kind: "testimonials",
      description: "展示来自真实合作采购与工程负责人的实名背书评价。",
      available: hasTestimonials,
      ...(hasTestimonials ? {} : { reason: "请在企业档案补充 testimonials 客户评价" }),
      can_insert_custom: true,
      variants: resolveBlockVariantOptions("TestimonialsBlock"),
      default_presentation: {
        variant: "quotes-grid",
        tone: "default",
        density: "balanced",
        columns: "3",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "CategoryMatrixBlock",
      label: "产品分类导航矩阵",
      category: "产品与转化",
      wireframe_kind: "category-matrix",
      description: "按产品大类引导买家快速进入细分目录与技术选型页。",
      available: hasCategories,
      ...(hasCategories ? {} : { reason: "请在企业档案补充产品分类 categories" }),
      can_insert_custom: false,
      variants: resolveBlockVariantOptions("CategoryMatrixBlock"),
      default_presentation: {
        variant: "cards",
        tone: "tinted",
        density: "balanced",
        columns: "3",
        mediaRatio: "4:3",
      },
    },
    {
      block_type: "ProductShowcaseGridBlock",
      label: "核心产品矩阵",
      category: "产品与转化",
      wireframe_kind: "product-grid",
      description: "自动绑定已核验 SKU、实拍图、产品摘要与关键技术参数。",
      available: hasProducts,
      ...(hasProducts ? {} : { reason: "请在企业档案补充核验产品列表" }),
      can_insert_custom: false,
      variants: resolveBlockVariantOptions("ProductShowcaseGridBlock"),
      default_presentation: {
        variant: "spec-cards",
        tone: "default",
        density: "balanced",
        columns: "3",
        mediaRatio: "4:3",
      },
    },
    {
      block_type: "ComparisonMatrixBlock",
      label: "型号参数对比表",
      category: "产品与转化",
      wireframe_kind: "comparison-matrix",
      description: "便于采购工程师与 AI 搜索直接提取对比的结构化规格矩阵。",
      available: hasProducts,
      ...(hasProducts ? {} : { reason: "请在企业档案补充核验产品规格" }),
      can_insert_custom: false,
      variants: resolveBlockVariantOptions("ComparisonMatrixBlock"),
      default_presentation: {
        tone: "tinted",
        density: "balanced",
        columns: "3",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "ProductSpecTableBlock",
      label: "单品规格参数表",
      category: "产品与转化",
      wireframe_kind: "spec-table",
      description: "展示带原件溯源标注的完整工程规格参数与应用场景。",
      available: hasProducts,
      ...(hasProducts ? {} : { reason: "请在企业档案补充核验产品规格" }),
      required: true,
      can_insert_custom: false,
      variants: resolveBlockVariantOptions("ProductSpecTableBlock"),
      default_presentation: {
        tone: "default",
        density: "balanced",
        columns: "2",
        mediaRatio: "4:3",
      },
    },
    {
      block_type: "ResourceDownloadsBlock",
      label: "技术型录与资料下载中心",
      category: "产品与转化",
      wireframe_kind: "resource-downloads",
      description: "集中呈现 PDF 型录、规格书、CAD 图纸与认证证书下载入口。",
      available: hasResources,
      ...(hasResources ? {} : { reason: "请在企业档案补充 resources 技术文档" }),
      can_insert_custom: true,
      variants: resolveBlockVariantOptions("ResourceDownloadsBlock"),
      default_presentation: {
        variant: "table",
        tone: "tinted",
        density: "compact",
        columns: "2",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "RfqInquiryFormBlock",
      label: "工程询盘表单 (RFQ)",
      category: "产品与转化",
      wireframe_kind: "rfq-form",
      description: "绑定核验联络方式与防垃圾蜜罐校验的 B2B 询价转化入口。",
      available: true,
      required: true,
      can_insert_custom: false,
      variants: resolveBlockVariantOptions("RfqInquiryFormBlock"),
      default_presentation: {
        tone: "brand",
        density: "balanced",
        columns: "2",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "MediaStoryBlock",
      label: "产线与制造叙事区",
      category: "内容与 GEO",
      wireframe_kind: "media-story",
      description: "图文叙事与核验要点列表结合，立体呈现制造实力与品牌故事。",
      available: hasStories,
      ...(hasStories ? {} : { reason: "请在企业档案补充 stories 图文故事" }),
      can_insert_custom: true,
      variants: resolveBlockVariantOptions("MediaStoryBlock"),
      default_presentation: {
        variant: "split-left",
        tone: "default",
        density: "balanced",
        columns: "2",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "TopicIndexBlock",
      label: "行业应用专题索引",
      category: "内容与 GEO",
      wireframe_kind: "topic-index",
      description: "按行业工况或材质维度归集在册产品并串联详情内链。",
      available: hasApplications,
      ...(hasApplications ? {} : { reason: "请在企业档案产品中补充 applications 应用场景" }),
      can_insert_custom: false,
      variants: resolveBlockVariantOptions("TopicIndexBlock"),
      default_presentation: {
        tone: "tinted",
        density: "balanced",
        columns: "3",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "BuyerFaqAccordionBlock",
      label: "买家高频问答 (FAQ)",
      category: "内容与 GEO",
      wireframe_kind: "faq-accordion",
      description: "直接回答起订量、打样周期、认证与交期，兼顾 GEO/AEO 问答提取。",
      available: hasFaqs,
      ...(hasFaqs ? {} : { reason: "请在企业档案产品中补充核验问答 faqs" }),
      can_insert_custom: false,
      variants: resolveBlockVariantOptions("BuyerFaqAccordionBlock"),
      default_presentation: {
        tone: "default",
        density: "balanced",
        columns: "2",
        mediaRatio: "16:9",
      },
    },
    {
      block_type: "BentoGridBlock",
      label: "非对称 Bento 亮点网格",
      category: "布局容器",
      wireframe_kind: "bento-grid",
      description: "自动聚合核验分类、核心指标与工厂亮点组成错落 Bento 网格，不虚构任何数据。",
      available: hasBentoData,
      ...(hasBentoData ? {} : { reason: "请先补充产品分类、工厂指标或核心优势" }),
      can_insert_custom: true,
      variants: resolveBlockVariantOptions("BentoGridBlock"),
      default_presentation: {
        variant: "asymmetric",
        tone: "tinted",
        density: "balanced",
        columns: "3",
        mediaRatio: "4:3",
      },
    },
    {
      block_type: "SplitLayoutBlock",
      label: "双栏槽位分栏容器",
      category: "布局容器",
      wireframe_kind: "split-layout",
      description: "将两个现有业务区块并排组合为 50/50、60/40 或左吸顶双栏，打破单列垂直堆叠。",
      available: true,
      can_insert_custom: true,
      variants: resolveBlockVariantOptions("SplitLayoutBlock"),
      default_presentation: {
        variant: "50-50",
        tone: "default",
        density: "balanced",
        columns: "2",
        mediaRatio: "16:9",
      },
    },
  ];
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

/** 规范化路由查询参数（剔除查询串、锚点与多余尾部斜杠）。 */
function normalizeRequestedRoute(route?: string): string | undefined {
  if (!route) return undefined;
  const cleaned = route.trim().split(/[?#]/)[0]?.trim() ?? "";
  if (!cleaned) return undefined;
  const withSlash = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, "") : withSlash;
}

/** 从编译区块提取可读标题供设计台大纲显示。 */
function extractBlockHeading(block: CompiledBlockLeaf): string {
  const props = block.props as Record<string, unknown>;
  const raw = props.heading ?? props.headline ?? props.title ?? block.blockType;
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 60) : block.blockType;
}

/** 提取非空修剪字符串。 */
function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** 从多语种展示文案字典中按当前语种优先提取可读文本。 */
function pickOverrideLocaleCopy(
  copy: Record<string, string> | undefined,
  locale: string
): string | undefined {
  if (!copy) return undefined;
  return (
    nonEmptyString(copy[locale]) ??
    nonEmptyString(copy.en) ??
    nonEmptyString(copy.zh) ??
    Object.values(copy).map(nonEmptyString).find(Boolean)
  );
}

/** 从 HeroMetricsBlock 或 BentoGridBlock 中提取可选子单元（轮播单帧 Banner / Bento 单元格）。 */
function extractBlockSubitems(
  block: CompiledBlockLeaf,
  locale: string,
  canonicalKey: string,
  blueprint: TemplateBlueprint
): DesignStudioBlockSubitem[] {
  const props = block.props as Record<string, unknown>;

  if (block.blockType === "HeroMetricsBlock") {
    const overrideSlides = new Map<string, HeroSlideOverride>();
    const canonicalSlides = blueprint.blockOverrides?.[canonicalKey]?.slides ?? [];
    const exactSlides = blueprint.blockOverrides?.[block.blockId]?.slides ?? [];
    for (const ov of [...canonicalSlides, ...exactSlides]) {
      overrideSlides.set(ov.slideKey, ov);
    }

    const compiledSlides = Array.isArray(props.slides) ? props.slides : [];
    const subitems: DesignStudioBlockSubitem[] = [];
    const seenSlideKeys = new Set<string>();

    compiledSlides.forEach((rawSlide, idx) => {
      if (!rawSlide || typeof rawSlide !== "object") return;
      const slide = rawSlide as Record<string, unknown>;
      const slideId = nonEmptyString(slide.id) ?? `${block.blockId}-slide-${idx + 1}`;
      const slideKey =
        nonEmptyString(slide.slideKey) ?? deriveCanonicalSlideKey(slideId, locale);
      seenSlideKeys.add(slideKey);
      const ov = overrideSlides.get(slideKey);
      const imageObj =
        slide.image && typeof slide.image === "object"
          ? (slide.image as Record<string, unknown>)
          : undefined;
      const headline =
        nonEmptyString(slide.headline) ?? pickOverrideLocaleCopy(ov?.headline, locale);
      const subheadline =
        nonEmptyString(slide.subheadline) ?? pickOverrideLocaleCopy(ov?.subheadline, locale);
      const imagePath = nonEmptyString(imageObj?.src) ?? ov?.imagePath;
      const ctaLabel =
        nonEmptyString(slide.ctaLabel) ?? pickOverrideLocaleCopy(ov?.ctaLabel, locale);
      const ctaHref = nonEmptyString(slide.ctaHref) ?? ov?.ctaHref;

      subitems.push({
        subitem_id: `${block.blockId}/slides/${slideId}`,
        canonical_key: `${canonicalKey}/slides/${slideKey}`,
        subitem_type: "hero-slide",
        label: (headline ?? `Slide ${idx + 1}`).slice(0, 60),
        slide_id: slideId,
        slide_key: slideKey,
        order: ov?.order ?? idx,
        hidden: ov?.hidden ?? false,
        ...(headline ? { headline } : {}),
        ...(subheadline ? { subheadline } : {}),
        ...(imagePath ? { image_path: imagePath } : {}),
        ...(ctaLabel ? { cta_label: ctaLabel } : {}),
        ...(ctaHref ? { cta_href: ctaHref } : {}),
      });
    });

    // 保留已在 blockOverrides 中隐藏或自定义的轮播帧，确保后台仍可重新启用或编辑。
    for (const ov of overrideSlides.values()) {
      if (seenSlideKeys.has(ov.slideKey)) continue;
      const slidePrefix = block.blockId.replace(/-hero$/, "");
      const syntheticSlideId = `${slidePrefix}-${ov.slideKey}`;
      const headline = pickOverrideLocaleCopy(ov.headline, locale);
      const subheadline = pickOverrideLocaleCopy(ov.subheadline, locale);
      const ctaLabel = pickOverrideLocaleCopy(ov.ctaLabel, locale);
      subitems.push({
        subitem_id: `${block.blockId}/slides/${syntheticSlideId}`,
        canonical_key: `${canonicalKey}/slides/${ov.slideKey}`,
        subitem_type: "hero-slide",
        label: (headline ?? ov.slideKey).slice(0, 60),
        slide_id: syntheticSlideId,
        slide_key: ov.slideKey,
        order: ov.order ?? subitems.length,
        hidden: ov.hidden ?? false,
        ...(headline ? { headline } : {}),
        ...(subheadline ? { subheadline } : {}),
        ...(ov.imagePath ? { image_path: ov.imagePath } : {}),
        ...(ctaLabel ? { cta_label: ctaLabel } : {}),
        ...(ov.ctaHref ? { cta_href: ov.ctaHref } : {}),
      });
    }

    subitems.sort((a, b) => a.order - b.order);
    return subitems;
  }

  if (block.blockType === "BentoGridBlock" && Array.isArray(props.items)) {
    const subitems: DesignStudioBlockSubitem[] = [];
    props.items.forEach((rawItem, idx) => {
      if (!rawItem || typeof rawItem !== "object") return;
      const item = rawItem as Record<string, unknown>;
      const itemId = nonEmptyString(item.id) ?? `cell-${idx + 1}`;
      const title = nonEmptyString(item.title) ?? itemId;
      const imageObj =
        item.image && typeof item.image === "object"
          ? (item.image as Record<string, unknown>)
          : undefined;
      const imagePath = nonEmptyString(imageObj?.src);
      const href = nonEmptyString(item.href);
      subitems.push({
        subitem_id: `${block.blockId}/items/${itemId}`,
        canonical_key: `${canonicalKey}/items/${itemId}`,
        subitem_type: "bento-item",
        label: title.slice(0, 60),
        order: idx,
        headline: title,
        ...(imagePath ? { image_path: imagePath } : {}),
        ...(href ? { cta_href: href } : {}),
      });
    });
    return subitems;
  }

  return [];
}

/** 递归遍历页面顶层区块与容器槽位子区块，构建含 canonical_key、local_style 与轮播单帧 subitems 的大纲列表。 */
function buildPageOutlineBlocks(
  page: CompiledPage,
  blueprint: TemplateBlueprint,
  hiddenSet: Set<string>
): DesignStudioBlockItem[] {
  const items: DesignStudioBlockItem[] = [];

  const visit = (
    block: CompiledBlock,
    depth: number,
    parentBlockId?: string,
    slotName?: string,
    parentCanonicalKey?: string
  ) => {
    const canonicalKey =
      block.canonicalKey?.trim() || deriveCanonicalBlockKey(block.blockId, page.locale);
    const scopedExactKey =
      parentBlockId && slotName
        ? `${parentBlockId}/slots.${slotName}/${block.blockId}`
        : undefined;
    const scopedCanonicalKey =
      parentCanonicalKey && slotName
        ? `${parentCanonicalKey}/slots.${slotName}/${canonicalKey}`
        : undefined;
    const subitems = extractBlockSubitems(block, page.locale, canonicalKey, blueprint);
    const hidden =
      !REQUIRED_BLOCK_TYPES.has(block.blockType) &&
      (hiddenSet.has(block.blockId) ||
        hiddenSet.has(canonicalKey) ||
        Boolean(scopedExactKey && hiddenSet.has(scopedExactKey)) ||
        Boolean(scopedCanonicalKey && hiddenSet.has(scopedCanonicalKey)) ||
        hiddenSet.has(block.blockType) ||
        hiddenSet.has(`${page.pageType}:${block.blockType}`));

    const matchedCustom = (blueprint.customBlocks ?? []).find(
      (placement) =>
        placement.pageType === page.pageType &&
        (placement.id === block.blockId ||
          `${page.pageType}-${page.locale}-${placement.id}` === block.blockId ||
          `${page.pageType}-${placement.id}` === canonicalKey)
    );
    const derivedDensity = paddingScaleToDensity(block.localStyle?.paddingScale);

    items.push({
      block_id: block.blockId,
      canonical_key: canonicalKey,
      block_type: block.blockType,
      heading: extractBlockHeading(block),
      presentation: block.presentation ?? {},
      ...(derivedDensity ? { density: derivedDensity } : {}),
      ...(block.localStyle ? { local_style: block.localStyle } : {}),
      hidden,
      locked: REQUIRED_BLOCK_TYPES.has(block.blockType),
      allowed_variants: [...(BLOCK_VARIANT_CATALOG[block.blockType] ?? [])],
      ...(matchedCustom ? { custom_block_id: matchedCustom.id } : {}),
      ...(parentBlockId ? { parent_block_id: parentBlockId } : {}),
      ...(slotName ? { slot_name: slotName } : {}),
      depth,
      ...(subitems.length > 0 ? { subitems } : {}),
    });

    if (block.slots) {
      for (const [childSlotName, children] of Object.entries(block.slots)) {
        for (const child of children) {
          visit(
            child as CompiledBlock,
            depth + 1,
            block.blockId,
            childSlotName,
            canonicalKey
          );
        }
      }
    }
  };

  for (const block of page.blocks) {
    visit(block, 0);
  }
  return items;
}

/** 汇总所有页面递归区块的精确 ID、去语种 canonical_key、页面作用域类型键及槽位限定键到区块类型的映射表。 */
function collectKnownBlockTypesByKey(pages: CompiledPage[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const page of pages) {
    for (const b of flattenPageBlocks(page.blocks)) {
      map.set(b.blockId, b.blockType);
      map.set(b.blockType, b.blockType);
      map.set(`${page.pageType}:${b.blockType}`, b.blockType);
      const canonical = b.canonicalKey?.trim() || deriveCanonicalBlockKey(b.blockId, page.locale);
      if (canonical) map.set(canonical, b.blockType);
    }
    for (const block of page.blocks) {
      if (!block.slots) continue;
      const parentCanonical =
        block.canonicalKey?.trim() || deriveCanonicalBlockKey(block.blockId, page.locale);
      for (const [slotName, children] of Object.entries(block.slots)) {
        for (const child of children) {
          const childCanonical =
            child.canonicalKey?.trim() || deriveCanonicalBlockKey(child.blockId, page.locale);
          map.set(`${block.blockId}/slots.${slotName}/${child.blockId}`, child.blockType);
          map.set(`${parentCanonical}/slots.${slotName}/${childCanonical}`, child.blockType);
        }
      }
    }
  }
  return map;
}

/** 解析当前站点可用的有效候选运行编号（优先返回最近一次有效隔离候选）。 */
function resolveActiveCandidateRunId(slug: string): string | null {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const run = readSiteBuildRun(root, slug);
  if (!run || run.slug !== slug) return null;
  try {
    const files = buildFiles(root, slug, run.run_id);
    if (!existsSync(files.result) || !existsSync(files.candidate.siteCompiledJsonFile)) {
      return null;
    }
    if (run.input_hash === sourceRevision(paths) && run.candidate_hash === candidateRevision(files.candidate)) {
      return run.run_id;
    }
    return null;
  } catch {
    return null;
  }
}

/** 校验指定预览引用（"live" 或候选 UUID）是否对应真实可读的正式发布或已完成构建产物。 */
export function isReadableStudioPreviewRef(slug: string, runId: string): boolean {
  const root = resolveWorkspaceRoot();
  if (runId === LIVE_PREVIEW_RUN_ID) {
    return hasLiveRelease(root, slug);
  }
  try {
    const files = buildFiles(root, slug, runId);
    return existsSync(files.result) && existsSync(files.candidate.siteCompiledJsonFile);
  } catch {
    return false;
  }
}

/** 只为当前候选提供可用的旧版单步撤销读取，供迁移至统一追加式版本栈时兼容使用。 */
function matchingUndo(path: string, runId: string | null): StudioUndoSnapshot | undefined {
  if (!runId || !existsSync(path)) return;
  try {
    const snapshot = JSON.parse(readFileSync(path, "utf8")) as StudioUndoSnapshot;
    if (
      snapshot.run_id === runId &&
      Array.isArray(snapshot.layers) &&
      snapshot.layers.every((layer) => layer === "design" || layer === "structure")
    ) {
      return snapshot;
    }
  } catch {
    return;
  }
}

/** 安全读取统一的追加式设计台版本栈；文件不存在或格式损坏时返回 null。 */
function readRevisionStack(artifactsDir: string): StudioRevisionStack | null {
  const file = join(artifactsDir, STUDIO_REVISIONS_FILE);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<StudioRevisionStack>;
    if (
      raw?.schema_version !== 1 ||
      typeof raw.cursor !== "number" ||
      !Array.isArray(raw.branch_ids) ||
      !Array.isArray(raw.entries) ||
      raw.branch_ids.length === 0 ||
      raw.entries.length === 0
    ) {
      return null;
    }
    const clampedCursor = Math.min(Math.max(0, raw.cursor), raw.branch_ids.length - 1);
    return {
      schema_version: 1,
      cursor: clampedCursor,
      branch_ids: raw.branch_ids,
      entries: raw.entries,
    };
  } catch {
    return null;
  }
}

/** 持久化统一的追加式版本栈（保留完整追加历史与当前活跃分支指针，超上限时裁剪最旧非活跃条目）。 */
function writeRevisionStack(artifactsDir: string, stack: StudioRevisionStack): void {
  const trimmed: StudioRevisionStack = structuredClone(stack);
  if (trimmed.branch_ids.length > MAX_STUDIO_REVISIONS) {
    const dropCount = trimmed.branch_ids.length - MAX_STUDIO_REVISIONS;
    trimmed.branch_ids = trimmed.branch_ids.slice(dropCount);
    trimmed.cursor = Math.max(0, trimmed.cursor - dropCount);
  }
  const activeSet = new Set(trimmed.branch_ids);
  if (trimmed.entries.length > MAX_STUDIO_REVISIONS * 2) {
    const keepEntries: StudioRevisionEntry[] = [];
    for (const entry of trimmed.entries) {
      if (activeSet.has(entry.id)) {
        keepEntries.push(entry);
      }
    }
    const nonActive = trimmed.entries.filter((entry) => !activeSet.has(entry.id));
    const budget = Math.max(0, MAX_STUDIO_REVISIONS * 2 - keepEntries.length);
    const preserved = [...keepEntries, ...nonActive.slice(-budget)];
    preserved.sort((a, b) => a.created_at.localeCompare(b.created_at));
    trimmed.entries = preserved;
  }
  writeJson(join(artifactsDir, STUDIO_REVISIONS_FILE), trimmed);
}

/** 根据追加式版本栈构造不含完整蓝图体量的轻量化版本历史摘要。 */
function summarizeRevisionStack(
  stack: StudioRevisionStack | null,
  legacyUndoAvailable: boolean
): StudioRevisionHistorySummary {
  if (!stack || stack.branch_ids.length === 0) {
    return {
      cursor: -1,
      total: 0,
      can_undo: legacyUndoAvailable,
      can_redo: false,
      entries: [],
    };
  }
  const byId = new Map(stack.entries.map((entry) => [entry.id, entry]));
  const activeBranchSet = new Set(stack.branch_ids);
  const currentId = stack.branch_ids[stack.cursor] ?? "";
  const summaryEntries: StudioRevisionSummaryItem[] = stack.entries
    .map((entry, idx) => ({
      id: entry.id,
      index: idx,
      created_at: entry.created_at,
      actor: entry.actor,
      action: entry.action,
      summary: entry.summary,
      run_id: entry.run_id,
      revision_hash: entry.revision_hash,
      layers: entry.layers,
      is_current: entry.id === currentId,
      on_active_branch: activeBranchSet.has(entry.id),
    }))
    .filter((item) => byId.has(item.id));

  return {
    cursor: stack.cursor,
    total: stack.branch_ids.length,
    can_undo: stack.cursor > 0,
    can_redo: stack.cursor < stack.branch_ids.length - 1,
    entries: summaryEntries,
  };
}

/** 向追加式版本栈记录一次设计台保存快照，若先前存在撤销回退则在追加保留旧分支的前提下推进新分支。 */
function appendSaveToRevisionStack(params: {
  artifactsDir: string;
  actor: string;
  summary: string;
  previousBlueprint: TemplateBlueprint;
  previousRunId: string | null;
  previousPreferences: TenantPreferencesSnapshot;
  nextBlueprint: TemplateBlueprint;
  nextRunId: string;
  nextPreferences: TenantPreferencesSnapshot;
  layers: BlueprintLayer[];
}): StudioRevisionStack {
  const now = new Date().toISOString();
  const prevHash = digest(params.previousBlueprint);
  const nextHash = digest(params.nextBlueprint);
  let stack = readRevisionStack(params.artifactsDir);

  if (!stack) {
    const baselineEntry: StudioRevisionEntry = {
      id: randomUUID(),
      created_at: now,
      actor: params.actor,
      action: "baseline",
      summary: "编辑前基线快照",
      run_id: params.previousRunId,
      revision_hash: prevHash,
      layers: [],
      blueprint: structuredClone(params.previousBlueprint),
      preferences: params.previousPreferences,
    };
    const saveEntry: StudioRevisionEntry = {
      id: randomUUID(),
      created_at: now,
      actor: params.actor,
      action: "save",
      summary: params.summary,
      run_id: params.nextRunId,
      revision_hash: nextHash,
      layers: [...params.layers],
      blueprint: structuredClone(params.nextBlueprint),
      preferences: params.nextPreferences,
    };
    stack = {
      schema_version: 1,
      cursor: 1,
      branch_ids: [baselineEntry.id, saveEntry.id],
      entries: [baselineEntry, saveEntry],
    };
    writeRevisionStack(params.artifactsDir, stack);
    return stack;
  }

  const byId = new Map(stack.entries.map((entry) => [entry.id, entry]));
  const activeHeadId = stack.branch_ids[stack.cursor];
  const activeHead = activeHeadId ? byId.get(activeHeadId) : undefined;
  const activePrefix = stack.branch_ids.slice(0, stack.cursor + 1);

  // 若栈外改动导致当前磁盘蓝图与指针基线不一致，先追加外部同步点，消除单步撤销 409 冲突
  if (!activeHead || activeHead.revision_hash !== prevHash) {
    const syncEntry: StudioRevisionEntry = {
      id: randomUUID(),
      created_at: now,
      actor: params.actor,
      action: "baseline",
      summary: "外部变更同步快照",
      run_id: params.previousRunId,
      revision_hash: prevHash,
      layers: ["design", "structure"],
      blueprint: structuredClone(params.previousBlueprint),
      preferences: params.previousPreferences,
    };
    stack.entries.push(syncEntry);
    activePrefix.push(syncEntry.id);
  }

  const saveEntry: StudioRevisionEntry = {
    id: randomUUID(),
    created_at: now,
    actor: params.actor,
    action: "save",
    summary: params.summary,
    run_id: params.nextRunId,
    revision_hash: nextHash,
    layers: [...params.layers],
    blueprint: structuredClone(params.nextBlueprint),
    preferences: params.nextPreferences,
  };
  stack.entries.push(saveEntry);
  stack.branch_ids = [...activePrefix, saveEntry.id];
  stack.cursor = stack.branch_ids.length - 1;
  writeRevisionStack(params.artifactsDir, stack);
  return stack;
}

/** 根据修改的图层与预设摘要生成可读的版本历史说明。 */
function describeStudioSaveSummary(input: DesignStudioSaveRequest, layers: BlueprintLayer[]): string {
  if (input.assembly_preset) return `套用智能拼接预设 (${input.assembly_preset})`;
  if (input.modular_operations?.length) {
    const ops = [...new Set(input.modular_operations.map((o) => o.op))].join("/");
    return `模块拼接操作 (${ops})`;
  }
  const parts: string[] = [];
  if (layers.includes("design")) parts.push("样式与覆写");
  if (layers.includes("structure")) parts.push("页面结构");
  return parts.length > 0 ? `保存${parts.join("与")}` : "保存设计台草稿";
}

/** 读取指定站点的统一多步版本历史摘要（支持管理员与授权租户只读查看）。 */
export function readDesignStudioRevisionHistory(
  slug: string,
  session: SessionProfile
): StudioRevisionHistorySummary {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const stack = readRevisionStack(paths.artifactsDir);
  const candidateRunId = resolveActiveCandidateRunId(slug);
  const legacyAvailable =
    session.role === "admin" &&
    Boolean(matchingUndo(join(paths.artifactsDir, STUDIO_UNDO_FILE), candidateRunId));
  const summary = summarizeRevisionStack(stack, legacyAvailable);
  if (session.role !== "admin") {
    return { ...summary, can_undo: false, can_redo: false };
  }
  return summary;
}

/** 安全读取指定路径列表中的首个有效 JSON 产物。 */
function readFirstValidJson<T>(
  pathsToTry: string[],
  parse: (raw: unknown) => { success: true; data: T } | { success: false }
): { data: T; file: string } | undefined {
  for (const file of pathsToTry) {
    if (!existsSync(file)) continue;
    try {
      const parsed = parse(JSON.parse(readFileSync(file, "utf8")));
      if (parsed.success) return { data: parsed.data, file };
    } catch {
      // 忽略损坏文件继续回退
    }
  }
  return undefined;
}

/** 结合 media-inventory / media-plan / media-bindings 组装设计台单槽位原图与派生图对照清单。 */
async function loadDesignStudioSlotMediaContext(params: {
  root: string;
  slug: string;
  dossier: EnterpriseDossier;
  compiledSite: CompiledTenantSite;
  candidateRunId: string | null;
}): Promise<{
  inventory: MediaInventory;
  mediaPlan: MediaPlan;
  bindings: MediaBindings | undefined;
  artifactDir: string;
  slotMedia: DesignStudioSlotMediaItem[];
  lockedSlots: string[];
}> {
  const { root, slug, dossier, compiledSite, candidateRunId } = params;
  const paths = resolveTenantWorkspacePaths(root, slug);
  const candidateFiles = candidateRunId ? buildFiles(root, slug, candidateRunId) : undefined;
  const candidateDirs = candidateFiles ? [candidateFiles.dir, paths.artifactsDir] : [paths.artifactsDir];
  const artifactDir = candidateFiles ? candidateFiles.dir : paths.artifactsDir;

  const invHit = readFirstValidJson(
    candidateDirs.map((d) => join(d, MEDIA_INVENTORY_ARTIFACT_FILE)),
    (raw) => MediaInventorySchema.safeParse(raw)
  );
  const inventory =
    invHit?.data ??
    (await buildMediaInventory({
      dossier,
      rawMediaDir: paths.rawMediaDir,
      publicMediaDir: paths.sitePublicMediaDir,
      artifactsDir: paths.artifactsDir,
    }));

  const planHit = readFirstValidJson(
    candidateDirs.map((d) => join(d, MEDIA_PLAN_ARTIFACT_FILE)),
    (raw) => MediaPlanSchema.safeParse(raw)
  );
  const mediaPlan = planHit?.data ?? buildReadOnlyMediaPlan(compiledSite, dossier, inventory);

  const bindingsHit = readFirstValidJson(
    candidateDirs.map((d) => join(d, MEDIA_BINDINGS_ARTIFACT_FILE)),
    (raw) => MediaBindingsSchema.safeParse(raw)
  );
  const bindings = bindingsHit?.data;

  const lockedSlots = [...(getLongTermPreferences(paths.dossierDir, root).lockedSlots ?? [])].sort();
  const lockedSet = new Set(lockedSlots);
  const inventoryById = new Map(inventory.items.map((item) => [item.assetId, item]));
  const bindingByKey = new Map((bindings?.bindings ?? []).map((entry) => [entry.slotKey, entry]));

  const slotMedia: DesignStudioSlotMediaItem[] = mediaPlan.slots.map((slot) => {
    const slotKey = buildMediaSlotKey({
      route: slot.route,
      blockId: slot.blockId,
      itemKey: slot.itemKey,
      slot: slot.slot,
    });
    const binding = bindingByKey.get(slotKey);
    const sourceAssetId = binding?.sourceAssetId ?? slot.sourceAssetId;
    const invItem = sourceAssetId ? inventoryById.get(sourceAssetId) : undefined;

    return DesignStudioSlotMediaItemSchema.parse({
      slot_key: slotKey,
      page: slot.page,
      route: slot.route,
      block_id: slot.blockId,
      ...(slot.itemKey ? { item_key: slot.itemKey } : {}),
      slot: slot.slot,
      action: binding?.action ?? slot.action,
      provenance: binding?.provenance ?? invItem?.provenance ?? "unknown",
      usage:
        binding?.usage ??
        invItem?.usage ??
        (slot.evidence === "verified-product"
          ? "product-evidence"
          : slot.evidence === "verified-company"
            ? "company-evidence"
            : slot.evidence === "verified-case"
              ? "case-evidence"
              : slot.evidence === "illustration"
                ? "illustration"
                : "decoration"),
      is_illustration:
        binding?.isIllustration ??
        (slot.action === "generate-illustration" || invItem?.provenance === "generated"),
      locked: lockedSet.has(slotKey),
      ...(sourceAssetId ? { original_asset_id: sourceAssetId } : {}),
      ...(invItem?.path ? { original_src: invItem.path } : {}),
      ...(invItem ? { original_width: invItem.width, original_height: invItem.height } : {}),
      ...(binding?.desktop ? { desktop: binding.desktop } : {}),
      ...(binding?.mobile ? { mobile: binding.mobile } : {}),
      ...(binding?.thumbnail ? { thumbnail: binding.thumbnail } : {}),
      ...(binding?.layoutFallback ? { layout_fallback: binding.layoutFallback } : {}),
      ...(binding?.fallbackReason ? { fallback_reason: binding.fallbackReason } : {}),
      ...(slot.reshootSpec
        ? {
            reshoot_spec: {
              ...(slot.reshootSpec.sku ? { sku: slot.reshootSpec.sku } : {}),
              angle: slot.reshootSpec.angle,
              min_width: slot.reshootSpec.minWidth,
              min_height: slot.reshootSpec.minHeight,
            },
          }
        : {}),
    });
  });

  return { inventory, mediaPlan, bindings, artifactDir, slotMedia, lockedSlots };
}

/** 读取可视化设计台完整状态：支持任意路由按需检查、递归槽位与轮播单帧大纲、单槽位素材对照及常驻 live/候选预览引用。 */
export async function readDesignStudioState(
  slug: string,
  session: SessionProfile,
  options?: { route?: string }
): Promise<DesignStudioStateWithRevisions> {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const dossier = loadTenantDossier(slug);
  const { blueprint: effectiveBlueprint, candidateId } = await readEditorDesign(slug);
  const themeOverrides = effectiveBlueprint.designTokens.themeOverrides ?? {};

  // 编译完整大纲视图（不隐藏区块，同时保留 blockVariants/blockOverrides 覆写，使左栏与检查器准确展示合并后的区块表现）。
  const outlineBlueprint: TemplateBlueprint = { ...effectiveBlueprint, hiddenBlocks: [] };
  const engine = new SiteGeneratorEngine();
  const fullCompiled = engine.compileSiteManifest(dossier, outlineBlueprint);
  const actualCompiled = engine.compileSiteManifest(dossier, effectiveBlueprint);
  const quality = evaluateSiteQuality({
    dossier,
    blueprint: effectiveBlueprint,
    site: actualCompiled,
    workspaceRoot: root,
  });

  const hiddenSet = new Set(effectiveBlueprint.hiddenBlocks ?? []);
  const availableRoutes = fullCompiled.pages.map((page) => ({
    route: page.route,
    label: page.title || page.route,
    locale: page.locale,
    page_type: page.pageType,
  }));

  const requestedRoute = normalizeRequestedRoute(options?.route);
  const pages: DesignStudioPageSummary[] = [];
  const includedRoutes = new Set<string>();
  const seenKey = new Set<string>();
  for (const page of fullCompiled.pages) {
    // 默认按语种+页面类型保留代表页避免接口膨胀；若显式请求具体路由将在下方补充该精确页面。
    const dedupeKey = `${page.locale}:${page.pageType}`;
    if (seenKey.has(dedupeKey)) continue;
    seenKey.add(dedupeKey);
    includedRoutes.add(page.route);
    pages.push({
      page_type: page.pageType,
      route: page.route,
      locale: page.locale,
      title: page.title,
      blocks: buildPageOutlineBlocks(page, effectiveBlueprint, hiddenSet),
    });
  }

  let activeRoute: string | undefined;
  if (requestedRoute) {
    const exactPage = fullCompiled.pages.find((page) => page.route === requestedRoute);
    if (exactPage) {
      activeRoute = exactPage.route;
      if (!includedRoutes.has(exactPage.route)) {
        pages.push({
          page_type: exactPage.pageType,
          route: exactPage.route,
          locale: exactPage.locale,
          title: exactPage.title,
          blocks: buildPageOutlineBlocks(exactPage, effectiveBlueprint, hiddenSet),
        });
      }
    }
  }
  if (!activeRoute) {
    activeRoute =
      pages.find((p) => p.locale === dossier.defaultLocale && p.page_type === "home")?.route ??
      pages[0]?.route;
  }

  const candidateRunId = candidateId ?? resolveActiveCandidateRunId(slug);
  const previewRef =
    candidateRunId ?? (hasLiveRelease(root, slug) ? LIVE_PREVIEW_RUN_ID : null);
  const previewBaseUrl = previewRef ? `/preview/${slug}/${previewRef}` : null;
  const slotMediaCtx = await loadDesignStudioSlotMediaContext({
    root,
    slug,
    dossier,
    compiledSite: actualCompiled,
    candidateRunId,
  });

  const libraryBlocks = buildAvailableLibraryBlocks(dossier);
  const revisionStack = readRevisionStack(paths.artifactsDir);
  const legacyUndoAvailable =
    session.role === "admin" &&
    Boolean(matchingUndo(join(paths.artifactsDir, STUDIO_UNDO_FILE), candidateRunId));
  const rawRevisionSummary = summarizeRevisionStack(revisionStack, legacyUndoAvailable);
  const revisionHistory: StudioRevisionHistorySummary =
    session.role === "admin"
      ? rawRevisionSummary
      : { ...rawRevisionSummary, can_undo: false, can_redo: false };

  return {
    slug,
    revision: digest(effectiveBlueprint),
    can_manage: session.role === "admin",
    layout_editable: isLayoutEditable(effectiveBlueprint),
    candidate_run_id: candidateRunId,
    preview_ref: previewRef,
    preview_base_url: previewBaseUrl,
    vision_supported: safeAgentSupportsImages(),
    active_route: activeRoute,
    available_routes: availableRoutes,
    locales: dossier.locales,
    default_locale: dossier.defaultLocale,
    design_tokens: effectiveBlueprint.designTokens,
    theme_overrides: themeOverrides,
    block_variants: effectiveBlueprint.blockVariants ?? {},
    block_overrides: effectiveBlueprint.blockOverrides ?? {},
    chrome_overrides: effectiveBlueprint.chromeOverrides ?? {},
    hidden_blocks: effectiveBlueprint.hiddenBlocks ?? [],
    custom_blocks: effectiveBlueprint.customBlocks ?? [],
    available_library_blocks: libraryBlocks,
    library_blocks: libraryBlocks,
    assembly_presets: listDesignStudioAssemblyPresets(),
    page_layouts: effectiveBlueprint.pageLayouts.map((l) => ({
      pageType: l.pageType,
      sections: [...l.sections],
    })),
    pages,
    block_variant_catalog: Object.fromEntries(
      Object.entries(BLOCK_VARIANT_CATALOG).map(([k, v]) => [k, [...v]])
    ),
    presets: Object.values(THEME_PRESETS).map((p) => ({
      id: p.id,
      label: p.label,
      industry: p.industry,
      tokens: p.tokens,
    })),
    contrast: computeContrastReport(effectiveBlueprint.designTokens),
    can_undo: revisionHistory.can_undo,
    can_redo: revisionHistory.can_redo,
    revision_history: revisionHistory,
    score: quality.totalScore,
    slot_media: slotMediaCtx.slotMedia,
    locked_slots: slotMediaCtx.lockedSlots,
  };
}

/** 解析变体或内容覆写键对应的区块类型，同时放行区块类型、页面作用域键、精确 blockId 与去语种 canonical_key。 */
function resolveKnownBlockTypeForKey(
  key: string,
  knownBlockTypesByKey: Map<string, string>
): string | undefined {
  if (Object.hasOwn(BLOCK_VARIANT_CATALOG, key)) return key;
  if (key.includes(":")) {
    const tail = key.slice(key.indexOf(":") + 1);
    if (Object.hasOwn(BLOCK_VARIANT_CATALOG, tail)) return tail;
  }
  return knownBlockTypesByKey.get(key);
}

/** 校验 blockVariants 中所有变体名称都在区块协议白名单内，支持精确 blockId 与跨语种 canonical_key。 */
function validateBlockVariantsMap(
  map: Record<string, BlockPresentation>,
  knownBlockTypesByKey: Map<string, string>
): Record<string, BlockPresentation> {
  const cleaned: Record<string, BlockPresentation> = {};
  for (const [key, raw] of Object.entries(map)) {
    const parsed = BlockPresentationSchema.safeParse(raw);
    if (!parsed.success) {
      throw new AdminHttpError(400, `区块 ${key} 样式参数无效`);
    }
    const blockType = resolveKnownBlockTypeForKey(key, knownBlockTypesByKey);
    if (!blockType) throw new AdminHttpError(400, "区块不存在，请刷新设计台");
    if (parsed.data.variant) {
      const allowed = BLOCK_VARIANT_CATALOG[blockType];
      if (!allowed?.includes(parsed.data.variant)) {
        throw new AdminHttpError(400, `区块 ${blockType} 不支持变体 "${parsed.data.variant}"`);
      }
    }
    const next: BlockPresentation = {
      ...(parsed.data.variant ? { variant: parsed.data.variant } : {}),
      ...(parsed.data.tone && parsed.data.tone !== "default" ? { tone: parsed.data.tone } : {}),
      ...(parsed.data.columns ? { columns: parsed.data.columns } : {}),
      ...(parsed.data.mediaRatio && parsed.data.mediaRatio !== "auto" ? { mediaRatio: parsed.data.mediaRatio } : {}),
    };
    if (Object.keys(next).length > 0) cleaned[key] = next;
  }
  return cleaned;
}

/** 校验 blockOverrides 键归属、受控字段契约及所有引用的 /media/* 实拍图必须存在于租户核验池。 */
function validateBlockOverridesMap(
  map: Record<string, BlockContentOverride>,
  knownBlockTypesByKey: Map<string, string>,
  verifiedMediaPaths: Set<string>
): Record<string, BlockContentOverride> {
  const cleaned: Record<string, BlockContentOverride> = {};
  for (const [key, raw] of Object.entries(map)) {
    const blockType = resolveKnownBlockTypeForKey(key, knownBlockTypesByKey);
    if (!blockType) {
      throw new AdminHttpError(400, `内容覆写目标区块 "${key}" 不存在，请刷新设计台`);
    }
    const parsed = BlockContentOverrideSchema.safeParse(raw);
    if (!parsed.success) {
      throw new AdminHttpError(
        400,
        parsed.error.issues[0]?.message ?? `区块 ${key} 内容覆写参数无效`
      );
    }
    const data = parsed.data;
    if (data.heroImagePath && !verifiedMediaPaths.has(data.heroImagePath)) {
      throw new AdminHttpError(
        400,
        `图片 "${data.heroImagePath}" 不在租户已核验媒体池中，已拒绝保存`
      );
    }
    for (const slide of data.slides ?? []) {
      if (slide.imagePath && !verifiedMediaPaths.has(slide.imagePath)) {
        throw new AdminHttpError(
          400,
          `轮播图 "${slide.imagePath}" 不在租户已核验媒体池中，已拒绝保存`
        );
      }
    }
    if (Object.keys(data).length > 0) {
      cleaned[key] = data;
    }
  }
  return cleaned;
}

/** 校验并裁剪壳体顶部通栏与页脚 CTA Banner 的受控覆写配置。 */
function validateChromeOverrides(raw: ChromeOverrides): ChromeOverrides | undefined {
  const parsed = ChromeOverridesSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AdminHttpError(
      400,
      parsed.error.issues[0]?.message ?? "壳体通栏覆写参数无效"
    );
  }
  const next: ChromeOverrides = {};
  if (parsed.data.utilityBanner && Object.keys(parsed.data.utilityBanner).length > 0) {
    next.utilityBanner = parsed.data.utilityBanner;
  }
  if (parsed.data.footerCta && Object.keys(parsed.data.footerCta).length > 0) {
    next.footerCta = parsed.data.footerCta;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 将区块类型名转换为符合 placement_id 规范的短标识前缀。 */
function slugifyBlockType(blockType: string): string {
  return blockType
    .replace(/Block$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "block";
}

/** 为指定页面生成唯一且合法的自定义模块 placementId。 */
function allocateCustomPlacementId(
  blueprint: TemplateBlueprint,
  pageType: PageType,
  blockType: string,
  preferredId?: string
): string {
  const existingIds = new Set(
    (blueprint.customBlocks ?? [])
      .filter((item) => item.pageType === pageType)
      .map((item) => item.id)
  );
  if (preferredId) {
    if (existingIds.has(preferredId)) {
      throw new AdminHttpError(409, `自定义模块标识 "${preferredId}" 已存在`);
    }
    return preferredId;
  }
  const base = `mod-${slugifyBlockType(blockType)}`;
  for (let index = 1; index <= 99; index += 1) {
    const candidate = `${base}-${index}`;
    if (!existingIds.has(candidate)) return candidate;
  }
  throw new AdminHttpError(400, "单页自定义模块数量已达上限");
}

/** 在指定页面上查找区块实例对应的自定义放置定义（非自定义核心区块返回 undefined）。 */
function findCustomPlacementForBlock(
  blueprint: TemplateBlueprint,
  pageType: PageType,
  locale: string,
  block: CompiledBlock
): CustomBlockPlacement | undefined {
  const canonicalKey =
    block.canonicalKey?.trim() || deriveCanonicalBlockKey(block.blockId, locale);
  return (blueprint.customBlocks ?? []).find(
    (placement) =>
      placement.pageType === pageType &&
      (placement.id === block.blockId ||
        `${pageType}-${locale}-${placement.id}` === block.blockId ||
        `${pageType}-${placement.id}` === canonicalKey)
  );
}

/** 按 blockId、canonicalKey、自定义 placementId 或区块类型在页面大纲中定位目标区块。 */
function findOutlineBlockByQuery(
  page: CompiledPage,
  blueprint: TemplateBlueprint,
  query: string
): CompiledBlock | undefined {
  const trimmed = query.trim();
  const scopedPrefix = `${page.pageType}:`;
  const strippedType = trimmed.startsWith(scopedPrefix)
    ? trimmed.slice(scopedPrefix.length)
    : undefined;
  return page.blocks.find((block) => {
    const canonical =
      block.canonicalKey?.trim() || deriveCanonicalBlockKey(block.blockId, page.locale);
    const placement = findCustomPlacementForBlock(blueprint, page.pageType, page.locale, block);
    return (
      block.blockId === trimmed ||
      canonical === trimmed ||
      placement?.id === trimmed ||
      `${page.pageType}-${placement?.id ?? ""}` === trimmed ||
      (strippedType !== undefined && block.blockType === strippedType) ||
      block.blockType === trimmed
    );
  });
}

/** 校验并归一化单区块表现参数，确保 variant 严格命中 BLOCK_VARIANT_CATALOG 白名单。 */
function sanitizeBlockPresentationForType(
  blockType: string,
  raw?: BlockPresentation
): BlockPresentation | undefined {
  if (!raw) return undefined;
  const parsed = BlockPresentationSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AdminHttpError(400, `区块 ${blockType} 样式参数无效`);
  }
  if (parsed.data.variant) {
    const allowed = BLOCK_VARIANT_CATALOG[blockType];
    if (!allowed?.includes(parsed.data.variant)) {
      throw new AdminHttpError(400, `区块 ${blockType} 不支持变体 "${parsed.data.variant}"`);
    }
  }
  const next: BlockPresentation = {
    ...(parsed.data.variant ? { variant: parsed.data.variant } : {}),
    ...(parsed.data.tone && parsed.data.tone !== "default" ? { tone: parsed.data.tone } : {}),
    ...(parsed.data.columns ? { columns: parsed.data.columns } : {}),
    ...(parsed.data.mediaRatio && parsed.data.mediaRatio !== "auto"
      ? { mediaRatio: parsed.data.mediaRatio }
      : {}),
  };
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 将受控文案覆写与留白密度合并写入蓝图 blockOverrides（不修改 dossier.json 核验事实）。 */
function mergeModularOverrideEntry(
  blueprint: TemplateBlueprint,
  writeKey: string,
  options: {
    density?: Density;
    copyOverride?: ModularBlockCopyOverride;
  }
): void {
  const { density, copyOverride } = options;
  if (!density && !copyOverride) return;
  const overrides = (blueprint.blockOverrides ??= {});
  const existing: BlockContentOverride = overrides[writeKey]
    ? structuredClone(overrides[writeKey])
    : {};
  const merged: BlockContentOverride = {
    ...existing,
    ...(copyOverride ?? {}),
    ...(density
      ? {
          localStyle: {
            ...(existing.localStyle ?? {}),
            paddingScale: densityToPaddingScale(density),
          },
        }
      : {}),
  };
  const parsed = BlockContentOverrideSchema.safeParse(merged);
  if (!parsed.success) {
    throw new AdminHttpError(
      400,
      parsed.error.issues[0]?.message ?? `区块 ${writeKey} 内容或密度覆写无效`
    );
  }
  overrides[writeKey] = parsed.data;
}

/** 计算给定页面在当前蓝图下的默认语种完整大纲页（包含隐藏区块以维持索引一致性）。 */
function compileOutlinePageForType(
  engine: SiteGeneratorEngine,
  dossier: EnterpriseDossier,
  blueprint: TemplateBlueprint,
  pageType: PageType
): CompiledPage {
  const compiled = engine.compileSiteManifest(dossier, {
    ...blueprint,
    hiddenBlocks: [],
  });
  const page =
    compiled.pages.find((p) => p.pageType === pageType && p.locale === dossier.defaultLocale) ??
    compiled.pages.find((p) => p.pageType === pageType);
  if (!page) {
    throw new AdminHttpError(404, `当前站点不存在页面类型：${pageType}`);
  }
  return page;
}

/** 为自定义模块计算跨语种稳定的 insertAfter 锚点（优先使用页面唯一区块类型）。 */
function resolveInsertAfterAnchor(
  blocks: readonly CompiledBlock[],
  prevIndex: number
): string | undefined {
  if (prevIndex < 0 || prevIndex >= blocks.length) return undefined;
  const prev = blocks[prevIndex];
  const sameTypeCount = blocks.filter((b) => b.blockType === prev.blockType).length;
  return sameTypeCount === 1 ? prev.blockType : prev.blockId;
}

/** 将选定的 AI 智能拼接预设结构化应用到目标页面蓝图（保持必选区块与原 pageLayouts 完整）。 */
function applyAssemblyPresetToBlueprint(
  nextBlueprint: TemplateBlueprint,
  currentBlueprint: TemplateBlueprint,
  dossier: EnterpriseDossier,
  presetId: DesignStudioAssemblyPresetId,
  pageType: PageType
): { touchedDesign: boolean; touchedStructure: boolean } {
  if (!isLayoutEditable(currentBlueprint)) {
    throw new AdminHttpError(409, "参考站蓝图受授权约束，禁止套用结构拼接预设");
  }
  const preset = resolveAssemblyPreset(presetId);
  const engine = new SiteGeneratorEngine();
  const outlinePage = compileOutlinePageForType(engine, dossier, nextBlueprint, pageType);
  const targetLayout = nextBlueprint.pageLayouts.find((layout) => layout.pageType === pageType);
  if (!targetLayout) {
    throw new AdminHttpError(404, `蓝图缺少页面布局配置：${pageType}`);
  }

  // 1. 按预设推荐顺序重排 pageLayouts，同时保留全部原有区块并保证首屏置顶
  const allowedSet = new Set<string>(targetLayout.sections);
  for (const block of outlinePage.blocks) {
    allowedSet.add(block.blockType);
  }
  const ordered: string[] = [];
  const pushUnique = (blockType: string) => {
    if (allowedSet.has(blockType) && !ordered.includes(blockType)) {
      ordered.push(blockType);
    }
  };
  if (pageType === "home" || targetLayout.sections[0] === "HeroMetricsBlock") {
    pushUnique("HeroMetricsBlock");
  }
  for (const blockType of preset.sections) {
    pushUnique(blockType);
  }
  for (const blockType of targetLayout.sections) {
    pushUnique(blockType);
  }
  targetLayout.sections = ordered;

  // 2. 按预设更新目标页面的非必选显隐配置（严禁隐藏必选区块或不存在于当前页的区块）
  const pageBlockTypes = new Set(outlinePage.blocks.map((block) => block.blockType));
  const presetHiddenSet = new Set(
    preset.hidden_block_types.filter(
      (blockType) => !REQUIRED_BLOCK_TYPES.has(blockType) && pageBlockTypes.has(blockType)
    )
  );
  const existingHidden = new Set(nextBlueprint.hiddenBlocks ?? []);
  for (const block of outlinePage.blocks) {
    if (REQUIRED_BLOCK_TYPES.has(block.blockType)) continue;
    const canonical =
      block.canonicalKey?.trim() || deriveCanonicalBlockKey(block.blockId, outlinePage.locale);
    const shouldHide = presetHiddenSet.has(block.blockType);
    if (shouldHide) {
      existingHidden.add(`${pageType}:${block.blockType}`);
    } else {
      existingHidden.delete(block.blockId);
      existingHidden.delete(canonical);
      existingHidden.delete(block.blockType);
      existingHidden.delete(`${pageType}:${block.blockType}`);
    }
  }
  if (existingHidden.size > 0) {
    nextBlueprint.hiddenBlocks = [...existingHidden];
  } else {
    delete nextBlueprint.hiddenBlocks;
  }

  // 3. 应用预设的设计令牌与各区块推荐版式变体
  const prevHero = nextBlueprint.designTokens.heroVariant;
  nextBlueprint.designTokens = DesignTokensSchema.parse({
    ...nextBlueprint.designTokens,
    ...preset.design_tokens_patch,
  });
  if (
    preset.design_tokens_patch.heroVariant &&
    preset.design_tokens_patch.heroVariant !== prevHero
  ) {
    syncHeroVariantOverride(nextBlueprint);
  }

  const mergedVariants: Record<string, BlockPresentation> = {
    ...(nextBlueprint.blockVariants ?? {}),
  };
  for (const [rawKey, rawPresentation] of Object.entries(preset.block_variants)) {
    const colonIdx = rawKey.indexOf(":");
    const blockType = colonIdx >= 0 ? rawKey.slice(colonIdx + 1) : rawKey;
    if (!pageBlockTypes.has(blockType) && !allowedSet.has(blockType)) continue;
    const sanitized = sanitizeBlockPresentationForType(blockType, rawPresentation);
    const scopedKey = `${pageType}:${blockType}`;
    if (sanitized) {
      mergedVariants[scopedKey] = sanitized;
    }
  }
  if (Object.keys(mergedVariants).length > 0) {
    nextBlueprint.blockVariants = mergedVariants;
  }

  return { touchedDesign: true, touchedStructure: true };
}

/** 按顺序在工作蓝图上执行模块拼接原子操作（插入、拖拽重排、复制、显隐、删除与样式文案微调）。 */
function applyModularOperationsToBlueprint(
  nextBlueprint: TemplateBlueprint,
  currentBlueprint: TemplateBlueprint,
  dossier: EnterpriseDossier,
  operations: readonly DesignStudioModularOperation[],
  localeScope?: "current-locale" | "all-locales"
): { touchedDesign: boolean; touchedStructure: boolean } {
  const engine = new SiteGeneratorEngine();
  const libraryByType = new Map(
    buildAvailableLibraryBlocks(dossier).map((item) => [item.block_type, item])
  );
  let touchedDesign = false;
  let touchedStructure = false;

  for (const op of operations) {
    if (op.op === "insert") {
      const libItem = libraryByType.get(op.block_type);
      if (!libItem) {
        throw new AdminHttpError(400, `未知的模块类型：${op.block_type}`);
      }
      if (!libItem.available) {
        throw new AdminHttpError(
          422,
          libItem.reason ?? `企业档案缺少 ${op.block_type} 所需的核验资料`
        );
      }
      if (REQUIRED_BLOCK_TYPES.has(op.block_type)) {
        throw new AdminHttpError(422, "首屏、规格表和询盘等必选区块不可重复插入");
      }

      const outlinePage = compileOutlinePageForType(engine, dossier, nextBlueprint, op.page_type);
      const isHeroFirstPage =
        op.page_type === "home" || outlinePage.blocks[0]?.blockType === "HeroMetricsBlock";
      if (op.insert_index === 0 && isHeroFirstPage) {
        throw new AdminHttpError(422, "首屏必须排在第一位，不能在首屏之前插入模块");
      }

      if (CUSTOM_INSERTABLE_BLOCK_TYPES.has(op.block_type)) {
        const placementId = allocateCustomPlacementId(
          nextBlueprint,
          op.page_type,
          op.block_type,
          op.placement_id
        );
        let insertAfter: string | undefined;
        if (op.insert_after) {
          const anchor = findOutlineBlockByQuery(outlinePage, nextBlueprint, op.insert_after);
          if (!anchor) {
            throw new AdminHttpError(404, `未找到插入锚点模块：${op.insert_after}`);
          }
          const anchorIdx = outlinePage.blocks.findIndex((b) => b.blockId === anchor.blockId);
          insertAfter = resolveInsertAfterAnchor(outlinePage.blocks, anchorIdx);
        } else if (op.insert_index !== undefined) {
          const clampedPrev = Math.min(
            Math.max(0, op.insert_index - 1),
            Math.max(0, outlinePage.blocks.length - 1)
          );
          insertAfter = resolveInsertAfterAnchor(outlinePage.blocks, clampedPrev);
        }

        const defaultPres: BlockPresentation = {
          ...(libItem.default_presentation.variant
            ? { variant: libItem.default_presentation.variant }
            : {}),
          ...(libItem.default_presentation.tone !== "default"
            ? { tone: libItem.default_presentation.tone }
            : {}),
          ...(libItem.default_presentation.columns
            ? { columns: libItem.default_presentation.columns }
            : {}),
          ...(libItem.default_presentation.mediaRatio &&
          libItem.default_presentation.mediaRatio !== "auto"
            ? { mediaRatio: libItem.default_presentation.mediaRatio }
            : {}),
        };
        const mergedPresentation = sanitizeBlockPresentationForType(op.block_type, {
          ...defaultPres,
          ...(op.presentation ?? {}),
        });

        let slotBlocks = op.slot_blocks;
        if (op.block_type === "SplitLayoutBlock" && !slotBlocks) {
          const movable = outlinePage.blocks.filter(
            (b) =>
              !REQUIRED_BLOCK_TYPES.has(b.blockType) &&
              b.blockType !== "SplitLayoutBlock" &&
              b.blockType !== "BentoGridBlock"
          );
          if (movable.length >= 2) {
            slotBlocks = { left: [movable[0].blockType], right: [movable[1].blockType] };
          } else if (movable.length === 1) {
            slotBlocks = { left: [movable[0].blockType] };
          }
        }

        const placement: CustomBlockPlacement = CustomBlockPlacementSchema.parse({
          id: placementId,
          pageType: op.page_type,
          blockType: op.block_type,
          ...(insertAfter ? { insertAfter } : {}),
          ...(slotBlocks ? { slotBlocks } : {}),
          ...(op.config ? { config: op.config } : {}),
          ...(mergedPresentation ? { presentation: mergedPresentation } : {}),
        });

        nextBlueprint.customBlocks = [...(nextBlueprint.customBlocks ?? []), placement];
        touchedStructure = true;

        const canonicalKey = `${op.page_type}-${placementId}`;
        if (op.presentation && mergedPresentation) {
          nextBlueprint.blockVariants = {
            ...(nextBlueprint.blockVariants ?? {}),
            [canonicalKey]: mergedPresentation,
          };
          touchedDesign = true;
        }
        if (op.density || op.copy_override) {
          mergeModularOverrideEntry(nextBlueprint, canonicalKey, {
            density: op.density,
            copyOverride: op.copy_override,
          });
          touchedDesign = true;
        }
        if (mergedPresentation) {
          touchedDesign = true;
        }
      } else {
        // 核心内置区块：取消隐藏，并在允许重排时移动到目标索引位置
        const targetLayout = nextBlueprint.pageLayouts.find((l) => l.pageType === op.page_type);
        const existingBlock = outlinePage.blocks.find((b) => b.blockType === op.block_type);
        if (!existingBlock && !targetLayout?.sections.includes(op.block_type)) {
          throw new AdminHttpError(422, `当前页面暂不支持直接插入核心模块 ${op.block_type}`);
        }
        const canonical = existingBlock
          ? existingBlock.canonicalKey?.trim() ||
            deriveCanonicalBlockKey(existingBlock.blockId, outlinePage.locale)
          : undefined;
        if (nextBlueprint.hiddenBlocks?.length) {
          const filtered = nextBlueprint.hiddenBlocks.filter(
            (key) =>
              key !== op.block_type &&
              key !== `${op.page_type}:${op.block_type}` &&
              key !== existingBlock?.blockId &&
              key !== canonical
          );
          if (filtered.length > 0) nextBlueprint.hiddenBlocks = filtered;
          else delete nextBlueprint.hiddenBlocks;
        }
        if (
          op.insert_index !== undefined &&
          targetLayout &&
          targetLayout.sections.includes(op.block_type)
        ) {
          if (!isLayoutEditable(currentBlueprint)) {
            throw new AdminHttpError(409, "参考站蓝图受授权约束，禁止重排区块顺序");
          }
          const nextSections = targetLayout.sections.filter((s) => s !== op.block_type);
          const minIdx = isHeroFirstPage ? 1 : 0;
          const clampedIdx = Math.min(Math.max(minIdx, op.insert_index), nextSections.length);
          nextSections.splice(clampedIdx, 0, op.block_type);
          targetLayout.sections = nextSections;
        }
        touchedStructure = true;

        if (op.presentation) {
          const sanitized = sanitizeBlockPresentationForType(op.block_type, op.presentation);
          if (sanitized) {
            nextBlueprint.blockVariants = {
              ...(nextBlueprint.blockVariants ?? {}),
              [`${op.page_type}:${op.block_type}`]: sanitized,
            };
            touchedDesign = true;
          }
        }
        if ((op.density || op.copy_override) && canonical) {
          mergeModularOverrideEntry(nextBlueprint, canonical, {
            density: op.density,
            copyOverride: op.copy_override,
          });
          touchedDesign = true;
        }
      }
      continue;
    }

    if (op.op === "reorder") {
      if (!isLayoutEditable(currentBlueprint)) {
        throw new AdminHttpError(409, "参考站蓝图受授权约束，禁止重排区块顺序");
      }
      const outlinePage = compileOutlinePageForType(engine, dossier, nextBlueprint, op.page_type);
      const blocks = [...outlinePage.blocks];
      let reordered: CompiledBlock[];

      if (op.ordered_block_ids) {
        const picked: CompiledBlock[] = [];
        const pickedIds = new Set<string>();
        for (const query of op.ordered_block_ids) {
          const matched = findOutlineBlockByQuery(outlinePage, nextBlueprint, query);
          if (!matched) {
            throw new AdminHttpError(422, `重排包含不存在的模块标识：${query}`);
          }
          if (pickedIds.has(matched.blockId)) {
            throw new AdminHttpError(422, `重排包含重复的模块标识：${query}`);
          }
          pickedIds.add(matched.blockId);
          picked.push(matched);
        }
        for (const block of blocks) {
          if (!pickedIds.has(block.blockId)) picked.push(block);
        }
        reordered = picked;
      } else {
        const fromIdx = op.from_index!;
        const toIdx = op.to_index!;
        if (
          fromIdx < 0 ||
          fromIdx >= blocks.length ||
          toIdx < 0 ||
          toIdx >= blocks.length
        ) {
          throw new AdminHttpError(400, "拖拽重排索引超出当前页面模块数量范围");
        }
        reordered = [...blocks];
        const [moved] = reordered.splice(fromIdx, 1);
        reordered.splice(toIdx, 0, moved);
      }

      const isHeroFirstPage =
        op.page_type === "home" || blocks[0]?.blockType === "HeroMetricsBlock";
      if (isHeroFirstPage && reordered[0]?.blockType !== "HeroMetricsBlock") {
        throw new AdminHttpError(422, "首屏必须排在第一位");
      }

      // 分离基础区块与自定义区块：基础区块写入 pageLayouts，自定义区块更新 insertAfter 与声明顺序
      const targetLayout = nextBlueprint.pageLayouts.find((l) => l.pageType === op.page_type);
      const orderedBaseTypes: string[] = [];
      const reorderedCustomPlacements: CustomBlockPlacement[] = [];

      reordered.forEach((block, index) => {
        const placement = findCustomPlacementForBlock(
          nextBlueprint,
          op.page_type,
          outlinePage.locale,
          block
        );
        if (placement) {
          const prevAnchor = resolveInsertAfterAnchor(reordered, index - 1);
          const cloned = structuredClone(placement);
          if (prevAnchor) cloned.insertAfter = prevAnchor;
          else delete cloned.insertAfter;
          reorderedCustomPlacements.push(cloned);
        } else if (!orderedBaseTypes.includes(block.blockType)) {
          orderedBaseTypes.push(block.blockType);
        }
      });

      if (targetLayout) {
        const nextSections = [...orderedBaseTypes];
        for (const existingSection of targetLayout.sections) {
          if (!nextSections.includes(existingSection)) {
            nextSections.push(existingSection);
          }
        }
        targetLayout.sections = nextSections;
      }

      if (reorderedCustomPlacements.length > 0 && nextBlueprint.customBlocks) {
        const otherPagesCustom = nextBlueprint.customBlocks.filter(
          (item) => item.pageType !== op.page_type
        );
        nextBlueprint.customBlocks = [...otherPagesCustom, ...reorderedCustomPlacements];
      }
      touchedStructure = true;
      continue;
    }

    if (op.op === "duplicate") {
      const outlinePage = compileOutlinePageForType(engine, dossier, nextBlueprint, op.page_type);
      const target = findOutlineBlockByQuery(outlinePage, nextBlueprint, op.block_id);
      if (!target) {
        throw new AdminHttpError(404, `未找到要复制的模块：${op.block_id}`);
      }
      if (REQUIRED_BLOCK_TYPES.has(target.blockType)) {
        throw new AdminHttpError(422, "首屏、规格表和询盘等必选区块不可复制");
      }
      if (!CUSTOM_INSERTABLE_BLOCK_TYPES.has(target.blockType)) {
        throw new AdminHttpError(
          422,
          `区块 ${target.blockType} 为核心单实例模块，暂不支持复制多实例`
        );
      }

      const sourceIdx = outlinePage.blocks.findIndex((b) => b.blockId === target.blockId);
      const isHeroFirstPage =
        op.page_type === "home" || outlinePage.blocks[0]?.blockType === "HeroMetricsBlock";
      if (op.insert_index === 0 && isHeroFirstPage) {
        throw new AdminHttpError(422, "首屏必须排在第一位，不能在首屏之前复制模块");
      }

      const newId = allocateCustomPlacementId(nextBlueprint, op.page_type, target.blockType);
      const anchorIdx =
        op.insert_index !== undefined
          ? Math.min(Math.max(0, op.insert_index - 1), outlinePage.blocks.length - 1)
          : sourceIdx;
      const insertAfter = resolveInsertAfterAnchor(outlinePage.blocks, anchorIdx);
      const sourcePlacement = findCustomPlacementForBlock(
        nextBlueprint,
        op.page_type,
        outlinePage.locale,
        target
      );
      const clonedPresentation = sanitizeBlockPresentationForType(
        target.blockType,
        sourcePlacement?.presentation ?? target.presentation
      );

      const createdPlacement: CustomBlockPlacement = CustomBlockPlacementSchema.parse({
        id: newId,
        pageType: op.page_type,
        blockType: target.blockType,
        ...(insertAfter ? { insertAfter } : {}),
        ...(sourcePlacement?.config ? { config: structuredClone(sourcePlacement.config) } : {}),
        ...(clonedPresentation ? { presentation: clonedPresentation } : {}),
      });
      nextBlueprint.customBlocks = [...(nextBlueprint.customBlocks ?? []), createdPlacement];
      touchedStructure = true;

      const sourceCanonical =
        target.canonicalKey?.trim() || deriveCanonicalBlockKey(target.blockId, outlinePage.locale);
      const sourceOverride =
        nextBlueprint.blockOverrides?.[target.blockId] ??
        nextBlueprint.blockOverrides?.[sourceCanonical];
      if (sourceOverride) {
        nextBlueprint.blockOverrides = {
          ...(nextBlueprint.blockOverrides ?? {}),
          [`${op.page_type}-${newId}`]: structuredClone(sourceOverride),
        };
        touchedDesign = true;
      }
      continue;
    }

    if (op.op === "toggle-visibility") {
      const outlinePage = compileOutlinePageForType(engine, dossier, nextBlueprint, op.page_type);
      const target = findOutlineBlockByQuery(outlinePage, nextBlueprint, op.block_id);
      if (!target) {
        throw new AdminHttpError(404, `未找到目标模块：${op.block_id}`);
      }
      if (REQUIRED_BLOCK_TYPES.has(target.blockType)) {
        throw new AdminHttpError(422, "首屏、规格表和询盘区块不可隐藏");
      }
      const canonical =
        target.canonicalKey?.trim() || deriveCanonicalBlockKey(target.blockId, outlinePage.locale);
      const currentHidden = new Set(nextBlueprint.hiddenBlocks ?? []);
      const wasHidden =
        currentHidden.has(target.blockId) ||
        currentHidden.has(canonical) ||
        currentHidden.has(target.blockType) ||
        currentHidden.has(`${op.page_type}:${target.blockType}`);
      const nextHidden = op.hidden ?? !wasHidden;

      if (nextHidden) {
        currentHidden.add(canonical);
      } else {
        currentHidden.delete(target.blockId);
        currentHidden.delete(canonical);
        currentHidden.delete(target.blockType);
        currentHidden.delete(`${op.page_type}:${target.blockType}`);
      }

      if (currentHidden.size > 0) nextBlueprint.hiddenBlocks = [...currentHidden];
      else delete nextBlueprint.hiddenBlocks;
      touchedStructure = true;
      continue;
    }

    if (op.op === "delete") {
      const outlinePage = compileOutlinePageForType(engine, dossier, nextBlueprint, op.page_type);
      const target = findOutlineBlockByQuery(outlinePage, nextBlueprint, op.block_id);
      if (!target) {
        throw new AdminHttpError(404, `未找到要删除的模块：${op.block_id}`);
      }
      if (REQUIRED_BLOCK_TYPES.has(target.blockType)) {
        throw new AdminHttpError(422, "首屏、规格表和询盘等必选区块不可删除");
      }
      const canonical =
        target.canonicalKey?.trim() || deriveCanonicalBlockKey(target.blockId, outlinePage.locale);
      const placement = findCustomPlacementForBlock(
        nextBlueprint,
        op.page_type,
        outlinePage.locale,
        target
      );
      if (placement) {
        const remaining = (nextBlueprint.customBlocks ?? []).filter(
          (item) => !(item.pageType === op.page_type && item.id === placement.id)
        );
        if (remaining.length > 0) nextBlueprint.customBlocks = remaining;
        else delete nextBlueprint.customBlocks;

        const keysToClean = new Set([
          target.blockId,
          canonical,
          placement.id,
          `${op.page_type}-${placement.id}`,
        ]);
        if (nextBlueprint.blockVariants) {
          for (const key of keysToClean) delete nextBlueprint.blockVariants[key];
          if (Object.keys(nextBlueprint.blockVariants).length === 0) {
            delete nextBlueprint.blockVariants;
          }
          touchedDesign = true;
        }
        if (nextBlueprint.blockOverrides) {
          for (const key of keysToClean) delete nextBlueprint.blockOverrides[key];
          if (Object.keys(nextBlueprint.blockOverrides).length === 0) {
            delete nextBlueprint.blockOverrides;
          }
          touchedDesign = true;
        }
        if (nextBlueprint.hiddenBlocks) {
          const filteredHidden = nextBlueprint.hiddenBlocks.filter((key) => !keysToClean.has(key));
          if (filteredHidden.length > 0) nextBlueprint.hiddenBlocks = filteredHidden;
          else delete nextBlueprint.hiddenBlocks;
        }
      } else {
        const currentHidden = new Set(nextBlueprint.hiddenBlocks ?? []);
        currentHidden.add(canonical);
        nextBlueprint.hiddenBlocks = [...currentHidden];
      }
      touchedStructure = true;
      continue;
    }

    if (op.op === "update-style") {
      const targetPageType: PageType = op.page_type ?? "home";
      const outlinePage = compileOutlinePageForType(engine, dossier, nextBlueprint, targetPageType);
      const target = findOutlineBlockByQuery(outlinePage, nextBlueprint, op.block_id);
      if (!target) {
        throw new AdminHttpError(404, `未找到目标模块：${op.block_id}`);
      }
      const canonical =
        target.canonicalKey?.trim() || deriveCanonicalBlockKey(target.blockId, outlinePage.locale);
      const writeKey = localeScope === "current-locale" ? target.blockId : canonical;

      if (op.presentation) {
        const existingPres =
          nextBlueprint.blockVariants?.[writeKey] ??
          nextBlueprint.blockVariants?.[target.blockId] ??
          nextBlueprint.blockVariants?.[canonical] ??
          {};
        const mergedPres = sanitizeBlockPresentationForType(target.blockType, {
          ...existingPres,
          ...op.presentation,
        });
        const variants = { ...(nextBlueprint.blockVariants ?? {}) };
        if (mergedPres) variants[writeKey] = mergedPres;
        else delete variants[writeKey];
        if (Object.keys(variants).length > 0) nextBlueprint.blockVariants = variants;
        else delete nextBlueprint.blockVariants;

        const placement = findCustomPlacementForBlock(
          nextBlueprint,
          targetPageType,
          outlinePage.locale,
          target
        );
        if (placement) {
          if (mergedPres) placement.presentation = mergedPres;
          else delete placement.presentation;
          touchedStructure = true;
        }
        touchedDesign = true;
      }

      if (op.density || op.copy_override) {
        mergeModularOverrideEntry(nextBlueprint, writeKey, {
          density: op.density,
          copyOverride: op.copy_override,
        });
        touchedDesign = true;
      }
    }
  }

  return { touchedDesign, touchedStructure };
}

/** 在可视化设计台保存样式、内容/壳体覆写与区块调整，经对比度门禁校验后生成隔离候选（不覆写线上正式站）。 */
export async function saveDesignStudioDraft(
  slug: string,
  input: DesignStudioSaveRequest,
  session: SessionProfile
) {
  return withSiteJobLock(slug, "optimize", session.username, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const dossier = loadTenantDossier(slug);
    const { blueprint: currentBlueprint, stored } = await readEditorDesign(slug);
    const preferencesBefore = snapshotPreferences(paths.dossierDir);
    if (input.base_revision && input.base_revision !== digest(currentBlueprint)) {
      throw new AdminHttpError(409, "页面结构或样式已变化，请刷新设计台后重试");
    }
    const layerSet = new Set<BlueprintLayer>();
    if (
      input.design_tokens ||
      input.theme_overrides !== undefined ||
      input.block_variants !== undefined ||
      input.block_densities !== undefined ||
      input.block_overrides !== undefined ||
      input.chrome_overrides !== undefined ||
      input.assembly_preset !== undefined
    ) {
      layerSet.add("design");
    }
    if (
      input.hidden_blocks !== undefined ||
      input.page_layouts !== undefined ||
      input.custom_blocks !== undefined ||
      input.assembly_preset !== undefined
    ) {
      layerSet.add("structure");
    }

    const nextBlueprint = structuredClone(currentBlueprint);

    // 0. 校验并应用自定义区块与双层容器配置
    if (input.custom_blocks !== undefined) {
      const validatedCustom: CustomBlockPlacement[] = [];
      for (const item of input.custom_blocks) {
        const parsed = CustomBlockPlacementSchema.safeParse(item);
        if (!parsed.success) {
          throw new AdminHttpError(400, parsed.error.issues[0]?.message ?? "自定义区块参数无效");
        }
        validatedCustom.push(parsed.data);
      }
      if (validatedCustom.length > 0) nextBlueprint.customBlocks = validatedCustom;
      else delete nextBlueprint.customBlocks;
    }

    // 0b. 若指定 AI 智能拼接预设，结构化更新首页模块顺序、显隐与变体
    let presetTouchedStructure = false;
    if (input.assembly_preset !== undefined) {
      const res = applyAssemblyPresetToBlueprint(
        nextBlueprint,
        currentBlueprint,
        dossier,
        input.assembly_preset,
        "home"
      );
      if (res.touchedDesign) layerSet.add("design");
      if (res.touchedStructure) {
        layerSet.add("structure");
        presetTouchedStructure = true;
      }
    }

    // 0c. 若指定结构化模块拼接操作（插入/重排/复制/显隐/删除/样式与受控文案覆写），按序原子应用
    let modularTouchedStructure = false;
    if (input.modular_operations?.length) {
      const res = applyModularOperationsToBlueprint(
        nextBlueprint,
        currentBlueprint,
        dossier,
        input.modular_operations,
        input.locale_scope
      );
      if (res.touchedDesign) layerSet.add("design");
      if (res.touchedStructure) {
        layerSet.add("structure");
        modularTouchedStructure = true;
      }
    }

    // 1. 合并并校验全局 Design Tokens（显式传 null 的可选令牌删除键以恢复自动/默认策略）
    if (input.design_tokens) {
      const mergedTokens: Record<string, unknown> = {
        ...nextBlueprint.designTokens,
      };
      for (const [key, value] of Object.entries(input.design_tokens)) {
        if (value === undefined) continue;
        if (value === null) delete mergedTokens[key];
        else mergedTokens[key] = value;
      }
      const parsedTokens = DesignTokensSchema.safeParse(mergedTokens);
      if (!parsedTokens.success) {
        throw new AdminHttpError(400, parsedTokens.error.issues[0]?.message ?? "设计令牌格式无效");
      }
      nextBlueprint.designTokens = parsedTokens.data;
    }

    // 2. 合并并校验白名单 CSS 变量覆写
    if (input.theme_overrides !== undefined) {
      const parsedOverrides = ThemeOverridesSchema.safeParse(input.theme_overrides);
      if (!parsedOverrides.success) {
        throw new AdminHttpError(400, parsedOverrides.error.issues[0]?.message ?? "CSS 变量覆写超出安全范围");
      }
      const nextOverrides = parsedOverrides.data;
      if (Object.keys(nextOverrides).length > 0) {
        nextBlueprint.designTokens.themeOverrides = nextOverrides;
      } else {
        delete nextBlueprint.designTokens.themeOverrides;
      }
    }

    // 3. 校验并更新区块变体、区块留白密度、区块内容覆写与壳体通栏覆写（归属 design.json 层）
    const previewCompiled = new SiteGeneratorEngine().compileSiteManifest(dossier, {
      ...nextBlueprint,
      hiddenBlocks: [],
    });
    const knownBlockTypesByKey = collectKnownBlockTypesByKey(previewCompiled.pages);
    if (input.block_variants !== undefined) {
      const validated = validateBlockVariantsMap(input.block_variants, knownBlockTypesByKey);
      if (Object.keys(validated).length > 0) nextBlueprint.blockVariants = validated;
      else delete nextBlueprint.blockVariants;
    }
    if (input.block_overrides !== undefined) {
      const verifiedMediaPaths = await listVerifiedSiteMediaPaths(root, slug);
      const validatedOverrides = validateBlockOverridesMap(
        input.block_overrides,
        knownBlockTypesByKey,
        verifiedMediaPaths
      );
      if (Object.keys(validatedOverrides).length > 0) {
        nextBlueprint.blockOverrides = validatedOverrides;
      } else {
        delete nextBlueprint.blockOverrides;
      }
    }
    if (input.block_densities !== undefined) {
      for (const [key, density] of Object.entries(input.block_densities)) {
        const blockType = resolveKnownBlockTypeForKey(key, knownBlockTypesByKey);
        if (!blockType) {
          throw new AdminHttpError(400, `留白密度目标区块 "${key}" 不存在，请刷新设计台`);
        }
        mergeModularOverrideEntry(nextBlueprint, key, { density });
      }
    }
    if (input.chrome_overrides !== undefined) {
      const validatedChrome = validateChromeOverrides(input.chrome_overrides);
      if (validatedChrome) nextBlueprint.chromeOverrides = validatedChrome;
      else delete nextBlueprint.chromeOverrides;
    }
    // 当设计台修改了全局 heroVariant 时，清理可能遮蔽它的冗余 HeroMetricsBlock.variant 覆写（P0-2）
    if (input.design_tokens?.heroVariant && input.design_tokens.heroVariant !== currentBlueprint.designTokens.heroVariant) {
      syncHeroVariantOverride(nextBlueprint);
    }

    if (input.page_layouts && !isLayoutEditable(currentBlueprint)) {
      throw new AdminHttpError(409, "参考站蓝图受授权约束，禁止重排区块顺序");
    }
    if (input.hidden_blocks) {
      if (input.hidden_blocks.length) nextBlueprint.hiddenBlocks = [...new Set(input.hidden_blocks)];
      else delete nextBlueprint.hiddenBlocks;
    }
    for (const incoming of input.page_layouts ?? []) {
      const target = nextBlueprint.pageLayouts.find(l => l.pageType === incoming.pageType);
      if (target) target.sections = incoming.sections;
    }
    const prevHiddenSet = new Set(currentBlueprint.hiddenBlocks ?? []);
    const newlyAddedHidden = (nextBlueprint.hiddenBlocks ?? []).filter(
      (key) => !prevHiddenSet.has(key)
    );
    const changedLayouts = nextBlueprint.pageLayouts
      .filter((layout) => {
        const prev = currentBlueprint.pageLayouts.find((p) => p.pageType === layout.pageType);
        return !prev || prev.sections.join(",") !== layout.sections.join(",");
      })
      .map((l) => ({ pageType: l.pageType, sections: l.sections }));
    const effectiveLayoutsForCheck =
      input.page_layouts ??
      ((presetTouchedStructure || modularTouchedStructure) && changedLayouts.length > 0
        ? changedLayouts
        : undefined);
    const effectiveHiddenForCheck =
      input.hidden_blocks ??
      ((presetTouchedStructure || modularTouchedStructure) && newlyAddedHidden.length > 0
        ? newlyAddedHidden
        : undefined);
    const issue = structureEditIssue(currentBlueprint, previewCompiled, {
      pageLayouts: effectiveLayoutsForCheck,
      hiddenBlocks: effectiveHiddenForCheck,
    });
    if (issue) throw new AdminHttpError(422, issue);

    const layers: BlueprintLayer[] = [...layerSet];

    // 若引入新的硬性对比度阻断项则拒绝保存（与前端暗夜模式 dark-tech 判定规则完全对齐）。
    const engine = new SiteGeneratorEngine();
    const baselineSite = engine.compileSiteManifest(dossier, currentBlueprint);
    const baselineQuality = evaluateSiteQuality({ dossier, blueprint: currentBlueprint, site: baselineSite, workspaceRoot: root });
    const baselineHard = new Set(
      hardContrastFindings(currentBlueprint.designTokens).map((f) => f.code)
    );

    const candidateSite = engine.compileSiteManifest(dossier, nextBlueprint);
    const structureIssue = compiledStructureIssue(baselineSite, candidateSite);
    if (structureIssue) throw new AdminHttpError(422, structureIssue);
    const newHardContrast = hardContrastFindings(nextBlueprint.designTokens)
      .filter((f) => !baselineHard.has(f.code));
    if (newHardContrast.length > 0) {
      throw new AdminHttpError(422, `对比度未达标，已阻断保存：${newHardContrast.map((f) => f.message).join("；")}`);
    }

    const plan: DesignPlan = {
      brief: storefrontBrief(dossier),
      planning: "reused",
      selection: currentSelection(nextBlueprint, stored),
      layoutEditable: false,
      applied: ["visual"],
      reviewStatus: "skipped",
    };

    const { run } = await runSiteBuild({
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
        blueprint: nextBlueprint,
        skipped: true,
        summary: "可视化设计台保存全局样式、区块变体、受控内容/壳体覆写与白名单 CSS 变量",
      }),
      planner: async () => ({
        plan,
        summary: "可视化设计台显式样式与区块编排",
        outputs: {
          source: "design-studio",
          ...(input.locale_scope ? { locale_scope: input.locale_scope } : {}),
          ...(input.assembly_preset ? { assembly_preset: input.assembly_preset } : {}),
        },
      }),
    });

    // 同步设计台的区块变体、壳体选择与 CSS 变量覆写至租户长期偏好，确保按画像重建时不丢失设计精修。
    const prefChanges: Array<{ field: "header_layout" | "footer_layout" | "hero_carousel" | "hero"; before: string; after: string }> = [];
    if (input.design_tokens?.headerLayout && input.design_tokens.headerLayout !== currentBlueprint.designTokens.headerLayout) {
      prefChanges.push({ field: "header_layout", before: String(currentBlueprint.designTokens.headerLayout ?? "auto"), after: input.design_tokens.headerLayout });
    }
    if (input.design_tokens?.footerLayout && input.design_tokens.footerLayout !== currentBlueprint.designTokens.footerLayout) {
      prefChanges.push({ field: "footer_layout", before: String(currentBlueprint.designTokens.footerLayout ?? "auto"), after: input.design_tokens.footerLayout });
    }
    if (typeof input.design_tokens?.heroCarousel === "boolean" && input.design_tokens.heroCarousel !== currentBlueprint.designTokens.heroCarousel) {
      prefChanges.push({ field: "hero_carousel", before: String(currentBlueprint.designTokens.heroCarousel ?? "auto"), after: String(input.design_tokens.heroCarousel) });
    }
    const variantsUpdated =
      input.block_variants !== undefined ||
      input.assembly_preset !== undefined ||
      Boolean(input.modular_operations?.some((op) => op.op === "update-style" && op.presentation));
    if (input.theme_overrides !== undefined || variantsUpdated || prefChanges.length > 0) {
      recordTenantPreference(paths.dossierDir, {
        id: run.run_id,
        message: "可视化设计台样式与壳体骨架定制",
        changes: prefChanges,
        longTerm: true,
        ...(variantsUpdated ? { blockVariants: nextBlueprint.blockVariants ?? {} } : {}),
        ...(input.theme_overrides !== undefined ? { themeOverrides: nextBlueprint.designTokens.themeOverrides ?? {} } : {}),
      });
    }
    if (input.design_tokens) {
      clearResetPreferences(paths.dossierDir, input.design_tokens);
    }

    // 候选封存成功后再追加统一版本快照栈（以落盘后的规范蓝图为基准，确保相邻保存哈希严格对齐）。
    const previousRunId = resolveActiveCandidateRunId(slug);
    const { blueprint: persistedBlueprint } = await readEditorDesign(slug);
    const preferencesAfter = snapshotPreferences(paths.dossierDir);
    appendSaveToRevisionStack({
      artifactsDir: paths.artifactsDir,
      actor: session.username,
      summary: describeStudioSaveSummary(input, layers),
      previousBlueprint: currentBlueprint,
      previousRunId: previousRunId === run.run_id ? null : previousRunId,
      previousPreferences: preferencesBefore,
      nextBlueprint: persistedBlueprint,
      nextRunId: run.run_id,
      nextPreferences: preferencesAfter,
      layers,
    });
    // 同步维护旧版单步文件镜像以便旧工具检查（待全部卸载后自然淘汰）
    writeJson(join(paths.artifactsDir, STUDIO_UNDO_FILE), {
      blueprint: currentBlueprint,
      layers,
      run_id: run.run_id,
      preferences: preferencesBefore,
    } satisfies StudioUndoSnapshot);
    const state = await readDesignStudioState(slug, session);
    return {
      state,
      candidate_run_id: run.run_id,
      preview_ref: state.preview_ref,
      score_before: baselineQuality.totalScore,
      score_after: run.quality.total_score,
    };
  });
}

/** 一键套用 AI 智能拼接预设（高转化短节奏 / 采购参数优先 / B2B 旗舰标准）并生成隔离候选与撤销点。 */
export async function applyDesignStudioAssemblyPreset(
  slug: string,
  input: {
    preset_id: DesignStudioAssemblyPresetId;
    page_type?: PageType;
    base_revision?: string;
  },
  session: SessionProfile
) {
  if (input.page_type && input.page_type !== "home") {
    const preset = resolveAssemblyPreset(input.preset_id);
    const root = resolveWorkspaceRoot();
    const dossier = loadTenantDossier(slug);
    const { blueprint } = await readEditorDesign(slug);
    const engine = new SiteGeneratorEngine();
    const outlinePage = compileOutlinePageForType(engine, dossier, blueprint, input.page_type);
    const hiddenSet = new Set(preset.hidden_block_types);
    const operations: DesignStudioModularOperation[] = outlinePage.blocks
      .filter((block) => !REQUIRED_BLOCK_TYPES.has(block.blockType))
      .map((block) => ({
        op: "toggle-visibility",
        page_type: input.page_type!,
        block_id: block.blockId,
        hidden: hiddenSet.has(block.blockType),
      }));
    return saveDesignStudioDraft(
      slug,
      {
        ...(input.base_revision ? { base_revision: input.base_revision } : {}),
        design_tokens: preset.design_tokens_patch,
        modular_operations: operations,
      },
      session
    );
  }
  return saveDesignStudioDraft(
    slug,
    {
      ...(input.base_revision ? { base_revision: input.base_revision } : {}),
      assembly_preset: input.preset_id,
    },
    session
  );
}

/** 删除设计台指定非必选模块（自定义模块物理移除，内置非核心模块转为跨语种隐藏；必选模块拒绝删除）。 */
export async function deleteDesignStudioBlock(
  slug: string,
  input: DesignStudioDeleteBlockRequest,
  session: SessionProfile
) {
  return saveDesignStudioDraft(
    slug,
    {
      ...(input.base_revision ? { base_revision: input.base_revision } : {}),
      modular_operations: [
        {
          op: "delete",
          page_type: input.page_type,
          block_id: input.block_id,
        },
      ],
    },
    session
  );
}

/** 按目标蓝图与指定受影响图层执行隔离候选重建，供多步撤销、重做与历史版本恢复共用。 */
async function materializeRevisionBlueprint(params: {
  root: string;
  slug: string;
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
  layers: BlueprintLayer[];
  summary: string;
  outputSource: string;
}) {
  const effectiveLayers: BlueprintLayer[] =
    params.layers.length > 0 ? params.layers : ["design", "structure"];
  const plan: DesignPlan = {
    brief: storefrontBrief(params.dossier),
    planning: "reused",
    selection: currentSelection(params.blueprint),
    layoutEditable: false,
    applied: ["visual"],
    reviewStatus: "skipped",
  };
  return runSiteBuild({
    workspaceRoot: params.root,
    slug: params.slug,
    mode: "optimize",
    editedLayers: effectiveLayers,
    source: "admin",
    dossier: params.dossier,
    pendingFacts: readPendingFacts(params.slug),
    forgeMode: "layout-only",
    modelReview: false,
    reworkEnabled: false,
    collectReference: async () => ({
      blueprint: params.blueprint,
      skipped: true,
      summary: params.summary,
    }),
    planner: async () => ({
      plan,
      summary: params.summary,
      outputs: { source: params.outputSource },
    }),
  });
}

/** 撤销设计台多步版本栈中的当前步骤（向前回退 1 步并保留重做指针，避免单步 409 冲突）。 */
export async function undoDesignStudioChange(slug: string, session: SessionProfile) {
  return withSiteJobLock(slug, "undo", session.username, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const undoPath = join(paths.artifactsDir, STUDIO_UNDO_FILE);
    const stack = readRevisionStack(paths.artifactsDir);

    if (stack && stack.cursor > 0) {
      const byId = new Map(stack.entries.map((entry) => [entry.id, entry]));
      const currentEntry = byId.get(stack.branch_ids[stack.cursor]);
      const targetEntry = byId.get(stack.branch_ids[stack.cursor - 1]);
      if (!targetEntry) {
        throw new AdminHttpError(409, "版本快照条目缺失，无法回退");
      }
      const blueprint = TemplateBlueprintSchema.parse(targetEntry.blueprint);
      const layers: BlueprintLayer[] =
        currentEntry && currentEntry.layers.length > 0
          ? currentEntry.layers
          : ["design", "structure"];
      const dossier = loadTenantDossier(slug);

      const { run } = await materializeRevisionBlueprint({
        root,
        slug,
        dossier,
        blueprint,
        layers,
        summary: "可视化设计台多步撤销恢复上一版本",
        outputSource: "design-studio-undo",
      });

      restorePreferences(paths.dossierDir, targetEntry.preferences);
      const { blueprint: persistedBlueprint } = await readEditorDesign(slug);
      stack.cursor -= 1;
      targetEntry.run_id = run.run_id;
      targetEntry.blueprint = structuredClone(persistedBlueprint);
      targetEntry.revision_hash = digest(persistedBlueprint);
      writeRevisionStack(paths.artifactsDir, stack);
      if (stack.cursor === 0) {
        rmSync(undoPath, { force: true });
      }
      const state = await readDesignStudioState(slug, session);
      return {
        state,
        candidate_run_id: run.run_id,
        preview_ref: state.preview_ref,
        revision_id: targetEntry.id,
      };
    }

    // 向下兼容旧版单步 design-studio-undo.json（尚未建立多步版本栈的旧站点）
    if (!existsSync(undoPath)) {
      throw new AdminHttpError(409, "没有可撤销的设计台改动");
    }
    const snapshot = matchingUndo(undoPath, resolveActiveCandidateRunId(slug));
    if (!snapshot) throw new AdminHttpError(409, "没有可撤销的设计台改动");
    const blueprint = TemplateBlueprintSchema.parse(snapshot.blueprint);
    const dossier = loadTenantDossier(slug);

    const { run } = await materializeRevisionBlueprint({
      root,
      slug,
      dossier,
      blueprint,
      layers: snapshot.layers,
      summary: "可视化设计台撤销恢复上一份蓝图与变量配置",
      outputSource: "design-studio-undo",
    });

    restorePreferences(paths.dossierDir, snapshot.preferences);
    rmSync(undoPath, { force: true });
    const state = await readDesignStudioState(slug, session);
    return {
      state,
      candidate_run_id: run.run_id,
      preview_ref: state.preview_ref,
    };
  });
}

/** 重做设计台多步版本栈中已撤销的下一步，并重新编译生成隔离候选。 */
export async function redoDesignStudioChange(slug: string, session: SessionProfile) {
  return withSiteJobLock(slug, "undo", session.username, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const stack = readRevisionStack(paths.artifactsDir);
    if (!stack || stack.cursor >= stack.branch_ids.length - 1) {
      throw new AdminHttpError(409, "没有可重做的设计台改动");
    }

    const byId = new Map(stack.entries.map((entry) => [entry.id, entry]));
    const targetEntry = byId.get(stack.branch_ids[stack.cursor + 1]);
    if (!targetEntry) {
      throw new AdminHttpError(409, "重做目标快照条目缺失");
    }

    const blueprint = TemplateBlueprintSchema.parse(targetEntry.blueprint);
    const layers: BlueprintLayer[] =
      targetEntry.layers.length > 0 ? targetEntry.layers : ["design", "structure"];
    const dossier = loadTenantDossier(slug);

    const { run } = await materializeRevisionBlueprint({
      root,
      slug,
      dossier,
      blueprint,
      layers,
      summary: "可视化设计台多步重做恢复下一版本",
      outputSource: "design-studio-redo",
    });

    restorePreferences(paths.dossierDir, targetEntry.preferences);
    const { blueprint: persistedBlueprint } = await readEditorDesign(slug);
    stack.cursor += 1;
    targetEntry.run_id = run.run_id;
    targetEntry.blueprint = structuredClone(persistedBlueprint);
    targetEntry.revision_hash = digest(persistedBlueprint);
    writeRevisionStack(paths.artifactsDir, stack);
    const state = await readDesignStudioState(slug, session);
    return {
      state,
      candidate_run_id: run.run_id,
      preview_ref: state.preview_ref,
      revision_id: targetEntry.id,
    };
  });
}

/** 将设计台恢复至追加式版本栈中的任意历史快照，并以追加记录方式写入栈顶确保可继续撤销。 */
export async function restoreDesignStudioRevision(
  slug: string,
  revisionId: string,
  session: SessionProfile
) {
  return withSiteJobLock(slug, "undo", session.username, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const stack = readRevisionStack(paths.artifactsDir);
    if (!stack) {
      throw new AdminHttpError(404, "当前站点尚无设计台历史版本记录");
    }
    const targetEntry = stack.entries.find((entry) => entry.id === revisionId.trim());
    if (!targetEntry) {
      throw new AdminHttpError(404, "未找到指定的设计台历史版本");
    }

    const blueprint = TemplateBlueprintSchema.parse(targetEntry.blueprint);
    const dossier = loadTenantDossier(slug);
    const { run } = await materializeRevisionBlueprint({
      root,
      slug,
      dossier,
      blueprint,
      layers: ["design", "structure"],
      summary: `恢复至设计台历史快照 (${targetEntry.summary})`,
      outputSource: "design-studio-restore",
    });

    restorePreferences(paths.dossierDir, targetEntry.preferences);
    const { blueprint: persistedBlueprint } = await readEditorDesign(slug);
    const restoredEntry: StudioRevisionEntry = {
      id: randomUUID(),
      created_at: new Date().toISOString(),
      actor: session.username,
      action: "restore",
      summary: `恢复至：${targetEntry.summary}`,
      run_id: run.run_id,
      revision_hash: digest(persistedBlueprint),
      layers: ["design", "structure"],
      blueprint: structuredClone(persistedBlueprint),
      preferences: targetEntry.preferences,
    };
    stack.entries.push(restoredEntry);
    stack.branch_ids = [...stack.branch_ids.slice(0, stack.cursor + 1), restoredEntry.id];
    stack.cursor = stack.branch_ids.length - 1;
    writeRevisionStack(paths.artifactsDir, stack);

    const state = await readDesignStudioState(slug, session);
    return {
      state,
      candidate_run_id: run.run_id,
      preview_ref: state.preview_ref,
      revision_id: restoredEntry.id,
    };
  });
}

interface PlaywrightChromiumLike {
  launch(options?: { headless?: boolean; channel?: string }): Promise<{
    newContext(options?: { viewport?: { width: number; height: number } }): Promise<{
      addCookies(
        cookies: Array<{
          name: string;
          value: string;
          url: string;
          httpOnly?: boolean;
          sameSite?: "Strict" | "Lax" | "None";
        }>
      ): Promise<void>;
      newPage(): Promise<{
        goto(url: string, options?: { waitUntil?: string; timeout?: number }): Promise<unknown>;
        locator(selector: string): {
          first(): {
            count(): Promise<number>;
            scrollIntoViewIfNeeded(options?: { timeout?: number }): Promise<void>;
            screenshot(options?: {
              type?: "png" | "jpeg";
              animations?: "disabled" | "allow";
              timeout?: number;
            }): Promise<Buffer>;
          };
        };
      }>;
    }>;
    close(): Promise<void>;
  }>;
}

/** 动态按需加载 playwright-core，避免 Next.js 静态打包原生浏览器驱动并在缺失时优雅降级。 */
function loadPlaywrightChromium(): PlaywrightChromiumLike | null {
  const proc = process as unknown as {
    getBuiltinModule?: (id: string) => Record<string, unknown> | undefined;
  };
  const builtin =
    typeof proc.getBuiltinModule === "function" ? proc.getBuiltinModule("node:module") : undefined;
  const makeRequire =
    (builtin?.["createRequire"] as ((filename: string | URL) => NodeRequire) | undefined) ??
    ((nodeModule as unknown as Record<string, unknown>)["createRequire"] as
      | ((filename: string | URL) => NodeRequire)
      | undefined);
  if (typeof makeRequire !== "function") return null;

  const pkgName = "playwright-core";
  const anchors = [
    import.meta.url,
    join(process.cwd(), "package.json"),
    join(process.cwd(), "apps", "platform", "package.json"),
    join(process.cwd(), "packages", "generator", "package.json"),
  ];
  for (const anchor of anchors) {
    try {
      const mod = makeRequire(anchor)(pkgName) as { chromium?: PlaywrightChromiumLike };
      if (mod?.chromium && typeof mod.chromium.launch === "function") {
        return mod.chromium;
      }
    } catch {
      // 尝试下一解析路径
    }
  }
  return null;
}

/** 校验预览来源地址仅限本机回环源，杜绝服务器端截图接口被用于 SSRF 探测外网。 */
function resolveSafeLoopbackPreviewOrigin(rawOrigin?: string): string | null {
  if (!rawOrigin) return null;
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1" && host !== "[::1]") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * 服务端使用 playwright-core 对目标 `[data-sf-block-id="<id>"]` 执行真实 DOM 区块截图并经 sharp 编码为 WebP；
 * 若运行环境缺少浏览器内核或本地预览服务不可达，返回 `fallback_required: true` 指示前端优雅降级。
 */
export async function captureDesignStudioBlockScreenshot(
  slug: string,
  input: {
    block_id: string;
    route?: string;
    viewport?: "desktop" | "tablet" | "mobile";
    preview_origin?: string;
    preview_cookie?: string;
  },
  session: SessionProfile
): Promise<BlockScreenshotCaptureResult> {
  const blockId = input.block_id.trim();
  if (!SAFE_BLOCK_ID_RE.test(blockId)) {
    throw new AdminHttpError(400, "无效的目标区块标识");
  }
  const viewport = input.viewport ?? "desktop";
  const state = await readDesignStudioState(slug, session, { route: input.route });
  const targetRoute = normalizeRequestedRoute(input.route) ?? state.active_route ?? `/${state.default_locale}`;
  if (!SAFE_ROUTE_RE.test(targetRoute)) {
    throw new AdminHttpError(400, "无效的目标预览路由");
  }
  if (!state.preview_ref || !state.preview_base_url) {
    return {
      ok: false,
      block_id: blockId,
      route: targetRoute,
      viewport,
      fallback_required: true,
      reason: "当前站点暂无可读预览版本",
    };
  }

  const loopbackOrigin = resolveSafeLoopbackPreviewOrigin(input.preview_origin);
  if (!loopbackOrigin) {
    return {
      ok: false,
      block_id: blockId,
      route: targetRoute,
      viewport,
      fallback_required: true,
      reason: "非本机回环预览地址，已切换至客户端截图回退",
    };
  }

  const chromium = loadPlaywrightChromium();
  if (!chromium) {
    return {
      ok: false,
      block_id: blockId,
      route: targetRoute,
      viewport,
      fallback_required: true,
      reason: "当前环境未加载 playwright-core，已切换至客户端截图回退",
    };
  }

  const viewportSize =
    viewport === "mobile"
      ? { width: 390, height: 844 }
      : viewport === "tablet"
        ? { width: 768, height: 1024 }
        : { width: 1440, height: 900 };
  const targetUrl = `${loopbackOrigin}${state.preview_base_url}${targetRoute}?studio=1`;

  let browser: Awaited<ReturnType<PlaywrightChromiumLike["launch"]>> | null = null;
  try {
    const channel = process.env.BROWSER_CHANNEL?.trim() || undefined;
    try {
      browser = await chromium.launch({ headless: true, ...(channel ? { channel } : {}) });
    } catch {
      browser = await chromium.launch({ headless: true });
    }

    const context = await browser.newContext({ viewport: viewportSize });
    if (input.preview_cookie) {
      await context.addCookies([
        {
          name: PREVIEW_COOKIE,
          value: input.preview_cookie,
          url: `${loopbackOrigin}${state.preview_base_url}/`,
          httpOnly: true,
          sameSite: "Strict",
        },
      ]);
    }

    const page = await context.newPage();
    await page.goto(targetUrl, { waitUntil: "networkidle", timeout: 12_000 });

    const byBlockId = page.locator(`[data-sf-block-id="${blockId}"]`).first();
    const byTarget = page.locator(`[data-sf-target="${blockId}"]`).first();
    const locator = (await byBlockId.count()) > 0 ? byBlockId : (await byTarget.count()) > 0 ? byTarget : null;
    if (!locator) {
      return {
        ok: false,
        block_id: blockId,
        route: targetRoute,
        viewport,
        fallback_required: true,
        reason: `页面中未找到区块节点：${blockId}`,
      };
    }

    await locator.scrollIntoViewIfNeeded({ timeout: 4_000 }).catch(() => undefined);
    const pngBuffer = await locator.screenshot({
      type: "png",
      animations: "disabled",
      timeout: 12_000,
    });

    const sharpFactory = loadSharpInProcess();
    if (!sharpFactory) {
      return {
        ok: false,
        block_id: blockId,
        route: targetRoute,
        viewport,
        fallback_required: true,
        reason: "当前环境缺少 sharp WebP 编码器，已切换至客户端截图回退",
      };
    }

    const webpPipeline = sharpFactory(pngBuffer)
      .resize({ width: 960, height: 960, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 });
    const { data: webpBuffer, info } = await webpPipeline.toBuffer({ resolveWithObject: true });
    const dataUrl = `data:image/webp;base64,${webpBuffer.toString("base64")}`;
    const verified = verifyWebpBuffer(dataUrl, 400 * 1024);
    if (!verified.ok) {
      // 超出 400KB 上限时进一步压低质量至 62%
      const compact = await sharpFactory(pngBuffer)
        .resize({ width: 760, height: 760, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 62 })
        .toBuffer({ resolveWithObject: true });
      const compactUrl = `data:image/webp;base64,${compact.data.toString("base64")}`;
      const rechecked = verifyWebpBuffer(compactUrl, 400 * 1024);
      if (!rechecked.ok) {
        return {
          ok: false,
          block_id: blockId,
          route: targetRoute,
          viewport,
          fallback_required: true,
          reason: rechecked.error,
        };
      }
      return {
        ok: true,
        block_id: blockId,
        route: targetRoute,
        viewport,
        mime_type: "image/webp",
        width: compact.info.width,
        height: compact.info.height,
        bytes: compact.data.length,
        data_url: compactUrl,
      };
    }

    return {
      ok: true,
      block_id: blockId,
      route: targetRoute,
      viewport,
      mime_type: "image/webp",
      width: info.width,
      height: info.height,
      bytes: webpBuffer.length,
      data_url: dataUrl,
    };
  } catch (error) {
    return {
      ok: false,
      block_id: blockId,
      route: targetRoute,
      viewport,
      fallback_required: true,
      reason: error instanceof Error ? error.message.slice(0, 200) : "Playwright 截图执行失败",
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }
}

/** 补拍清单单条导出项（供运营直接发给客户按尺寸与角度补拍）。 */
export interface DesignStudioReshootChecklistItem {
  slot_key: string;
  page: string;
  route: string;
  block_id: string;
  slot: string;
  sku?: string;
  angle: string;
  min_width: number;
  min_height: number;
  reason: string;
}

/** 补拍清单导出响应载荷（支持 Markdown 与 JSON）。 */
export interface DesignStudioReshootChecklistExport {
  slug: string;
  format: "markdown" | "json";
  filename: string;
  total: number;
  items: DesignStudioReshootChecklistItem[];
  content: string;
}

/** 在指定租户媒体目录内安全定位原始位图文件（严禁越权路径穿越）。 */
function resolveVerifiedAssetDiskPath(assetPath: string, dirs: string[]): string | null {
  const rel = assetPath.trim().replace(/^\/+/, "").replace(/^media\//i, "");
  if (!rel || rel.includes("..")) return null;
  for (const dir of dirs) {
    const absDir = resolve(dir);
    for (const cand of [resolve(absDir, rel), resolve(absDir, basename(rel))]) {
      if ((cand === absDir || cand.startsWith(absDir + sep)) && existsSync(cand)) {
        return cand;
      }
    }
  }
  return null;
}

/** 锁定或解锁单个素材槽位并持久化至租户长期偏好，确保重建与局部重做绝不覆盖已锁定槽位。 */
export async function toggleDesignStudioSlotLock(
  slug: string,
  slotKey: string,
  locked: boolean,
  session: SessionProfile
) {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const cleanedKey = slotKey.trim();
  if (!cleanedKey) {
    throw new AdminHttpError(400, "缺少有效的素材槽位标识");
  }
  const lockedSlots = updateLockedSlotsPreference(paths.dossierDir, cleanedKey, locked, root);
  const state = await readDesignStudioState(slug, session);
  return {
    slot_key: cleanedKey,
    locked,
    locked_slots: lockedSlots,
    state,
  };
}

/**
 * 单个素材槽位局部重做：仅重新派生或替换目标槽位的已核验素材并更新该槽位所属页面与 `media-bindings.json`，
 * 严禁重生成或改动站点中的任何其他页面，且已锁定槽位拒绝覆盖。
 */
export async function reworkDesignStudioSlotMedia(
  slug: string,
  input: {
    slot_key: string;
    source_asset_path?: string;
    focal_point?: string;
    layout_fallback?: "fit" | "stack";
  },
  session: SessionProfile
) {
  return withSiteJobLock(slug, "optimize", session.username, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const dossier = loadTenantDossier(slug);
    const { blueprint, candidateId } = await readEditorDesign(slug);
    const candidateRunId = candidateId ?? resolveActiveCandidateRunId(slug);
    const candidateFiles = candidateRunId ? buildFiles(root, slug, candidateRunId) : undefined;

    const lockedSlots = getLongTermPreferences(paths.dossierDir, root).lockedSlots ?? [];
    if (lockedSlots.includes(input.slot_key)) {
      throw new AdminHttpError(409, "该素材槽位已锁定，请先解锁后再执行局部重做");
    }

    const activeSiteFile =
      candidateFiles && existsSync(candidateFiles.candidate.siteCompiledJsonFile)
        ? candidateFiles.candidate.siteCompiledJsonFile
        : paths.siteCompiledJsonFile;
    const baseCompiled: CompiledTenantSite = existsSync(activeSiteFile)
      ? (JSON.parse(readFileSync(activeSiteFile, "utf8")) as CompiledTenantSite)
      : new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);

    const ctx = await loadDesignStudioSlotMediaContext({
      root,
      slug,
      dossier,
      compiledSite: baseCompiled,
      candidateRunId,
    });

    const targetSlot = ctx.mediaPlan.slots.find(
      (s) =>
        buildMediaSlotKey({
          route: s.route,
          blockId: s.blockId,
          itemKey: s.itemKey,
          slot: s.slot,
        }) === input.slot_key
    );
    if (!targetSlot) {
      throw new AdminHttpError(404, `未找到指定素材槽位：${input.slot_key}`);
    }

    const existingBindings: MediaBindingEntry[] = ctx.bindings?.bindings
      ? structuredClone(ctx.bindings.bindings)
      : [];
    const existingIdx = existingBindings.findIndex((b) => b.slotKey === input.slot_key);
    const prevBinding = existingIdx >= 0 ? existingBindings[existingIdx] : undefined;

    let selectedAssetPath = input.source_asset_path?.trim();
    if (selectedAssetPath) {
      const verifiedPaths = await listVerifiedSiteMediaPaths(root, slug);
      if (!verifiedPaths.has(selectedAssetPath)) {
        throw new AdminHttpError(
          400,
          `图片 "${selectedAssetPath}" 不在租户已核验 /media/* 实拍池中，已拒绝局部重做`
        );
      }
    }

    const invByPath = new Map(ctx.inventory.items.map((item) => [item.path, item]));
    const invById = new Map(ctx.inventory.items.map((item) => [item.assetId, item]));
    const matchedInv =
      (selectedAssetPath ? invByPath.get(selectedAssetPath) : undefined) ??
      (prevBinding?.sourceAssetId ? invById.get(prevBinding.sourceAssetId) : undefined) ??
      (targetSlot.sourceAssetId ? invById.get(targetSlot.sourceAssetId) : undefined);

    if (!selectedAssetPath) {
      selectedAssetPath = matchedInv?.path;
    }

    const mediaSearchDirs = [
      ...(candidateFiles ? [candidateFiles.candidate.rawMediaDir, candidateFiles.candidate.sitePublicMediaDir] : []),
      paths.rawMediaDir,
      paths.sitePublicMediaDir,
    ];
    const derivedOutputDir = candidateFiles
      ? join(candidateFiles.candidate.sitePublicMediaDir, "derived")
      : join(paths.sitePublicMediaDir, "derived");
    mkdirSync(derivedOutputDir, { recursive: true });

    let nextBinding: MediaBindingEntry;
    const diskPath = selectedAssetPath
      ? resolveVerifiedAssetDiskPath(selectedAssetPath, mediaSearchDirs)
      : null;
    const isRaster = Boolean(
      diskPath && [".jpg", ".jpeg", ".png", ".webp"].includes(extname(diskPath).toLowerCase())
    );

    if (diskPath && isRaster && selectedAssetPath) {
      const desktopTarget = resolveTargetDimensions(targetSlot.desktop.ratio, "desktop");
      const mobileTarget = resolveTargetDimensions(targetSlot.mobile.ratio, "mobile");
      const thumbnailTarget = resolveTargetDimensions("1:1", "thumbnail");
      const processed = await processImageLocally({
        inputPath: diskPath,
        outputDir: derivedOutputDir,
        publicUrlPrefix: "/media/derived",
        sourceAssetId: matchedInv?.assetId ?? basename(selectedAssetPath),
        subjectBBox: input.focal_point ? undefined : matchedInv?.subjectBBox,
        focalPoint: input.focal_point ?? matchedInv?.focalPoint,
        desktopTarget,
        mobileTarget,
        thumbnailTarget,
        isTextOverlayHero:
          targetSlot.desktop.textSafeArea !== "none" &&
          targetSlot.desktop.textSafeArea !== "outside",
      });
      const effectiveFallback = input.layout_fallback ?? processed.layoutFallback;
      nextBinding = {
        slotKey: input.slot_key,
        page: targetSlot.page,
        route: targetSlot.route,
        blockId: targetSlot.blockId,
        ...(targetSlot.itemKey ? { itemKey: targetSlot.itemKey } : {}),
        slot: targetSlot.slot,
        action: "derive",
        sourceAssetId: matchedInv?.assetId ?? processed.sourceAssetId,
        sourceHash: processed.sourceHash,
        provenance: "derived-faithful",
        usage:
          matchedInv?.usage ??
          prevBinding?.usage ??
          (targetSlot.evidence === "verified-product" ? "product-evidence" : "company-evidence"),
        isIllustration: false,
        altByLocale: matchedInv?.localizedAlt ?? prevBinding?.altByLocale ?? {},
        desktop: processed.desktop,
        mobile: processed.mobile,
        thumbnail: processed.thumbnail,
        ...(effectiveFallback ? { layoutFallback: effectiveFallback } : {}),
        steps: [...processed.steps, "studio-single-slot-rework"],
        costUsd: prevBinding?.costUsd ?? 0,
      };
    } else if (selectedAssetPath) {
      nextBinding = {
        slotKey: input.slot_key,
        page: targetSlot.page,
        route: targetSlot.route,
        blockId: targetSlot.blockId,
        ...(targetSlot.itemKey ? { itemKey: targetSlot.itemKey } : {}),
        slot: targetSlot.slot,
        action: "reuse",
        sourceAssetId: matchedInv?.assetId ?? basename(selectedAssetPath),
        ...(matchedInv?.sha256 ? { sourceHash: matchedInv.sha256 } : {}),
        provenance: matchedInv?.provenance ?? "legacy-verified",
        usage: matchedInv?.usage ?? prevBinding?.usage ?? "product-evidence",
        isIllustration: false,
        altByLocale: matchedInv?.localizedAlt ?? prevBinding?.altByLocale ?? {},
        desktop: {
          src: selectedAssetPath,
          width: matchedInv?.width && matchedInv.width > 0 ? matchedInv.width : 1200,
          height: matchedInv?.height && matchedInv.height > 0 ? matchedInv.height : 800,
          format: extname(selectedAssetPath).replace(/^\./, "").toLowerCase() || "image",
          hash: matchedInv?.sha256 ?? digest(selectedAssetPath),
        },
        ...(input.layout_fallback ? { layoutFallback: input.layout_fallback } : {}),
        steps: ["studio-single-slot-rework", "reuse-verified-asset"],
        costUsd: prevBinding?.costUsd ?? 0,
      };
    } else {
      throw new AdminHttpError(400, "该槽位尚无可用实拍素材，请指定已核验的 /media/* 资产路径后重做");
    }

    if (existingIdx >= 0) existingBindings[existingIdx] = nextBinding;
    else existingBindings.push(nextBinding);

    const updatedBindingsDoc: MediaBindings = MediaBindingsSchema.parse({
      schema_version: 1,
      tenant_id: slug,
      ...(candidateRunId ? { build_run_id: candidateRunId } : {}),
      generated_at: new Date().toISOString(),
      total_cost_usd: ctx.bindings?.total_cost_usd ?? 0,
      bindings: existingBindings,
    });

    // 确保盘点、用图计划与绑定文件落盘到当前活跃产物目录
    const invFile = join(ctx.artifactDir, MEDIA_INVENTORY_ARTIFACT_FILE);
    const planFile = join(ctx.artifactDir, MEDIA_PLAN_ARTIFACT_FILE);
    const bindingsFile = join(ctx.artifactDir, MEDIA_BINDINGS_ARTIFACT_FILE);
    if (!existsSync(invFile)) writeJson(invFile, ctx.inventory);
    if (!existsSync(planFile)) writeJson(planFile, ctx.mediaPlan);
    writeJson(bindingsFile, updatedBindingsDoc);

    // 仅对目标槽位所属的单个页面执行绑定更新，确保站点所有其他页面 100% 原样不变
    const singleSlotBindings: MediaBindings = {
      ...updatedBindingsDoc,
      bindings: [nextBinding],
    };
    const nextSite: CompiledTenantSite = {
      ...baseCompiled,
      pages: baseCompiled.pages.map((page) => {
        if (page.route !== nextBinding.route) return page;
        const patchedSingle = applyMediaBindingsToCompiledSite(
          { ...baseCompiled, pages: [structuredClone(page)] },
          singleSlotBindings
        );
        return patchedSingle.pages[0] ?? page;
      }),
    };
    writeJson(activeSiteFile, nextSite);

    // 若本次修改了活跃隔离候选，刷新其 candidate_hash 以保持预览/复验校验一致
    if (candidateFiles && existsSync(candidateFiles.result)) {
      try {
        const nextHash = candidateRevision(candidateFiles.candidate, candidateFiles.dir);
        const runDoc = JSON.parse(readFileSync(candidateFiles.result, "utf8")) as Record<string, unknown>;
        runDoc.candidate_hash = nextHash;
        writeJson(candidateFiles.result, runDoc);
        const latestRunFile = join(paths.artifactsDir, BUILD_RUN_ARTIFACT_FILE);
        if (existsSync(latestRunFile)) {
          const latestDoc = JSON.parse(readFileSync(latestRunFile, "utf8")) as Record<string, unknown>;
          if (latestDoc.run_id === candidateRunId) {
            latestDoc.candidate_hash = nextHash;
            writeJson(latestRunFile, latestDoc);
          }
        }
      } catch {
        // 忽略历史非标准运行记录的哈希刷新
      }
    }

    const untouchedPagesCount = baseCompiled.pages.filter(
      (page) => page.route !== nextBinding.route
    ).length;
    const state = await readDesignStudioState(slug, session);
    const updatedSlot = state.slot_media?.find((item) => item.slot_key === input.slot_key);
    return {
      slot_key: input.slot_key,
      touched_route: nextBinding.route,
      untouched_pages_count: untouchedPagesCount,
      updated_slot: updatedSlot,
      candidate_run_id: candidateRunId,
      state,
    };
  });
}

/** 导出当前站点所有 `request-reshoot` 槽位的客户补拍清单（Markdown 表格或 JSON）。 */
export async function exportDesignStudioReshootChecklist(
  slug: string,
  format: "markdown" | "json",
  _session: SessionProfile
): Promise<DesignStudioReshootChecklistExport> {
  const root = resolveWorkspaceRoot();
  const dossier = loadTenantDossier(slug);
  const { blueprint, candidateId } = await readEditorDesign(slug);
  const candidateRunId = candidateId ?? resolveActiveCandidateRunId(slug);
  const compiledSite = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  const ctx = await loadDesignStudioSlotMediaContext({
    root,
    slug,
    dossier,
    compiledSite,
    candidateRunId,
  });

  const items: DesignStudioReshootChecklistItem[] = ctx.mediaPlan.slots
    .filter((slot) => slot.action === "request-reshoot")
    .map((slot) => ({
      slot_key: buildMediaSlotKey({
        route: slot.route,
        blockId: slot.blockId,
        itemKey: slot.itemKey,
        slot: slot.slot,
      }),
      page: slot.page,
      route: slot.route,
      block_id: slot.blockId,
      slot: slot.slot,
      ...(slot.reshootSpec?.sku ? { sku: slot.reshootSpec.sku } : {}),
      angle: slot.reshootSpec?.angle ?? "front-three-quarter",
      min_width: slot.reshootSpec?.minWidth ?? 1200,
      min_height: slot.reshootSpec?.minHeight ?? 900,
      reason: slot.reason,
    }));

  if (format === "json") {
    return {
      slug,
      format: "json",
      filename: `${slug}-reshoot-checklist.json`,
      total: items.length,
      items,
      content: JSON.stringify(
        {
          schema_version: 1,
          tenant_id: slug,
          generated_at: new Date().toISOString(),
          total: items.length,
          items,
        },
        null,
        2
      ),
    };
  }

  const lines = [
    `# ${slug} 实拍补拍清单（Reshoot Checklist）`,
    "",
    `> 共 ${items.length} 个槽位需要客户补充真实实拍素材。严禁使用外链图床或 AI 生成图冒充产品/工厂/案例实拍。`,
    "",
  ];
  if (items.length === 0) {
    lines.push("当前站点所有必选图片槽位均已满足实拍要求，无需补拍。");
  } else {
    lines.push("| 页面 | 路由 | 槽位 | SKU | 建议拍摄角度 | 最低分辨率 | 说明 |");
    lines.push("|---|---|---|---|---|---|---|");
    for (const item of items) {
      lines.push(
        `| ${item.page} | \`${item.route}\` | \`${item.slot}\` | ${item.sku ?? "—"} | ${item.angle} | ${item.min_width}×${item.min_height} | ${item.reason.replace(/\|/g, "/")} |`
      );
    }
  }
  lines.push("");

  return {
    slug,
    format: "markdown",
    filename: `${slug}-reshoot-checklist.md`,
    total: items.length,
    items,
    content: lines.join("\n"),
  };
}
