/**
 * @file 可视化设计台服务（方案二）：读取与编辑全局 Design Tokens、区块变体/内容与壳体覆写/顺序/显隐及白名单 CSS 变量覆写，保存始终生成隔离候选。
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as agentAdapter from "@siteforge/adapters/src/agent";
import {
  BlockContentOverrideSchema,
  BlockPresentationSchema,
  ChromeOverridesSchema,
  CustomBlockPlacementSchema,
  DesignTokensSchema,
  TemplateBlueprintSchema,
  ThemeOverridesSchema,
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  type BlockContentOverride,
  type BlockPresentation,
  type ChromeOverrides,
  type CompiledBlock,
  type CompiledBlockLeaf,
  type CompiledPage,
  type CustomBlockPlacement,
  type DesignStudioBlockItem,
  type DesignStudioBlockSubitem,
  type DesignStudioContrastReport,
  type DesignStudioLibraryBlock,
  type DesignStudioPageSummary,
  type DesignStudioSaveRequest,
  type DesignStudioState,
  type DesignTokens,
  type EnterpriseDossier,
  type HeroSlideOverride,
  type SessionProfile,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { BLOCK_VARIANT_CATALOG } from "@siteforge/blocks";
import {
  compiledStructureIssue,
  flattenPageBlocks,
  structureEditIssue,
  REQUIRED_BLOCK_TYPES,
  SiteGeneratorEngine,
  resolveTenantWorkspacePaths,
  type BlueprintLayer,
} from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { loadTenantDossier, readPendingFacts } from "./admin-service";
import { buildFiles, candidateRevision, digest, sourceRevision, writeJson } from "./build-files";
import { LIVE_PREVIEW_RUN_ID, hasLiveRelease } from "./build-preview";
import { contrastBetween, heroTextContrast, readSiteBuildRun, runSiteBuild } from "./site-build-orchestrator";
import {
  THEME_PRESETS,
  contrastWithWhite,
  evaluateSiteQuality,
} from "./site-designer-skill";
import { withSiteJobLock } from "./site-job-lock";
import { listVerifiedSiteMediaPaths } from "./site-media-pool";
import { currentSelection, isLayoutEditable, readEditorDesign } from "./site-profile";
import type { DesignPlan } from "./storefront-workflow";
import { storefrontBrief } from "./storefront-workflow";
import { recordTenantPreference } from "./tenant-preferences";
import { syncHeroVariantOverride } from "./web-designer-agent";

const STUDIO_UNDO_FILE = "design-studio-undo.json";
const PREFERENCES_FILE = "preferences.json";
const DARK_TECH_CANVAS = "#0B1120";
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
  preferences?: string | null;
}

/** 快照租户长期偏好文件原文（不存在时记为 null），用于撤销时完整还原。 */
function snapshotPreferences(dossierDir: string): string | null {
  const file = join(dossierDir, PREFERENCES_FILE);
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

/** 将租户长期偏好文件还原到撤销前状态（未记录字段的旧快照不修改）。 */
function restorePreferences(dossierDir: string, raw: string | null | undefined): void {
  if (raw === undefined) return;
  const file = join(dossierDir, PREFERENCES_FILE);
  if (raw === null) {
    rmSync(file, { force: true });
    return;
  }
  mkdirSync(dossierDir, { recursive: true });
  writeFileSync(file, raw, "utf8");
}

/** 当设计台将可选令牌显式置为 null（恢复自动策略）时，同步移除 preferences.json 中的对应长期覆盖。 */
function clearResetPreferences(
  dossierDir: string,
  tokensPatch: NonNullable<DesignStudioSaveRequest["design_tokens"]>
): void {
  const keysToClear = RESETTABLE_PREF_KEYS.filter(
    (key) => (tokensPatch as Record<string, unknown>)[key] === null
  );
  if (keysToClear.length === 0) return;
  const file = join(dossierDir, PREFERENCES_FILE);
  if (!existsSync(file)) return;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as {
      long_term?: Record<string, unknown>;
      updated_at?: string;
    };
    if (!parsed || typeof parsed !== "object" || !parsed.long_term || typeof parsed.long_term !== "object") {
      return;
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

/** 根据租户核验档案动态生成设计台「+ 添加区块」组件库清单，保证所有插入区块有据可依。 */
function buildAvailableLibraryBlocks(dossier: EnterpriseDossier): DesignStudioLibraryBlock[] {
  const hasCases = (dossier.caseStudies?.length ?? 0) > 0;
  const hasResources = (dossier.resources?.length ?? 0) > 0;
  const hasTestimonials = (dossier.testimonials?.length ?? 0) > 0;
  const hasStories = (dossier.stories?.length ?? 0) > 0;
  const hasHighlights = (dossier.highlights?.length ?? 0) > 0;
  const hasProcess = (dossier.processSteps?.length ?? 0) > 0;
  const hasBentoData =
    dossier.categories.length > 0 ||
    dossier.trustSignals.factoryMetrics.length > 0 ||
    hasHighlights;

  return [
    {
      block_type: "BentoGridBlock",
      label: "非对称 Bento 亮点网格",
      category: "layout",
      description: "自动聚合核验分类、核心指标与工厂亮点组成错落 Bento 网格，不虚构任何数据。",
      available: hasBentoData,
      ...(hasBentoData ? {} : { reason: "请先补充产品分类、工厂指标或核心优势" }),
    },
    {
      block_type: "SplitLayoutBlock",
      label: "双栏槽位分栏容器",
      category: "layout",
      description: "将两个现有业务区块并排组合为 50/50、60/40 或左吸顶双栏，打破单列垂直堆叠。",
      available: true,
    },
    {
      block_type: "CaseStudiesBlock",
      label: "工程交付案例展示",
      category: "content",
      description: "展示客户工况、交付成效与核验指标，支持关联产品型号直达。",
      available: hasCases,
      ...(hasCases ? {} : { reason: "请在企业档案补充 caseStudies 核验案例" }),
    },
    {
      block_type: "ResourceDownloadsBlock",
      label: "技术型录与资料下载中心",
      category: "conversion",
      description: "集中呈现 PDF 型录、规格书、CAD 图纸与认证证书下载入口。",
      available: hasResources,
      ...(hasResources ? {} : { reason: "请在企业档案补充 resources 技术文档" }),
    },
    {
      block_type: "TestimonialsBlock",
      label: "核验采购方评价",
      category: "conversion",
      description: "展示来自真实合作采购与工程负责人的实名背书评价。",
      available: hasTestimonials,
      ...(hasTestimonials ? {} : { reason: "请在企业档案补充 testimonials 客户评价" }),
    },
    {
      block_type: "MediaStoryBlock",
      label: "产线与制造叙事区",
      category: "content",
      description: "图文叙事与核验要点列表结合，立体呈现制造实力与品牌故事。",
      available: hasStories,
      ...(hasStories ? {} : { reason: "请在企业档案补充 stories 图文故事" }),
    },
    {
      block_type: "FeatureHighlightsBlock",
      label: "核心优势（可多实例）",
      category: "content",
      description: "复用核验制造优势卡片，可配合不同色调与 Bento/编号杂志变体穿插页面。",
      available: hasHighlights,
      ...(hasHighlights ? {} : { reason: "请在企业档案补充 highlights 优势条" }),
    },
    {
      block_type: "ProcessTimelineBlock",
      label: "制造与交付流程",
      category: "content",
      description: "展示标准打样、量产与质检交付步骤。",
      available: hasProcess,
      ...(hasProcess ? {} : { reason: "请在企业档案补充 processSteps 工艺步骤" }),
    },
    {
      block_type: "FactoryProofGalleryBlock",
      label: "工厂与资质实景",
      category: "content",
      description: "呈现制造方法论、国际认证与工厂实拍图库。",
      available: true,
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

    items.push({
      block_id: block.blockId,
      canonical_key: canonicalKey,
      block_type: block.blockType,
      heading: extractBlockHeading(block),
      presentation: block.presentation ?? {},
      ...(block.localStyle ? { local_style: block.localStyle } : {}),
      hidden,
      locked: REQUIRED_BLOCK_TYPES.has(block.blockType),
      allowed_variants: [...(BLOCK_VARIANT_CATALOG[block.blockType] ?? [])],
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

/** 汇总所有页面递归区块的精确 ID、去语种 canonical_key 及槽位限定键到区块类型的映射表。 */
function collectKnownBlockTypesByKey(pages: CompiledPage[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const page of pages) {
    for (const b of flattenPageBlocks(page.blocks)) {
      map.set(b.blockId, b.blockType);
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

/** 只为当前候选提供可用的撤销入口，避免恢复过期或旧格式的快照。 */
function matchingUndo(path: string, runId: string | null): StudioUndoSnapshot | undefined {
  if (!runId || !existsSync(path)) return;
  try {
    const snapshot = JSON.parse(readFileSync(path, "utf8")) as StudioUndoSnapshot;
    if (snapshot.run_id === runId && Array.isArray(snapshot.layers) &&
        snapshot.layers.every(layer => layer === "design" || layer === "structure")) return snapshot;
  } catch {
    return;
  }
}

/** 读取可视化设计台完整状态：支持任意路由按需检查、递归槽位与轮播单帧大纲及常驻 live/候选预览引用。 */
export async function readDesignStudioState(
  slug: string,
  session: SessionProfile,
  options?: { route?: string }
): Promise<DesignStudioState> {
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
    available_library_blocks: buildAvailableLibraryBlocks(dossier),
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
    can_undo: session.role === "admin" && Boolean(matchingUndo(join(paths.artifactsDir, STUDIO_UNDO_FILE), candidateRunId)),
    score: quality.totalScore,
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
    const layers: BlueprintLayer[] = [];
    if (
      input.design_tokens ||
      input.theme_overrides !== undefined ||
      input.block_variants !== undefined ||
      input.block_overrides !== undefined ||
      input.chrome_overrides !== undefined
    ) {
      layers.push("design");
    }
    if (
      input.hidden_blocks !== undefined ||
      input.page_layouts !== undefined ||
      input.custom_blocks !== undefined
    ) {
      layers.push("structure");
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

    // 3. 校验并更新区块变体、区块内容覆写与壳体通栏覆写（归属 design.json 层）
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
    const issue = structureEditIssue(currentBlueprint, previewCompiled, {
      pageLayouts: input.page_layouts, hiddenBlocks: input.hidden_blocks,
    });
    if (issue) throw new AdminHttpError(422, issue);
    if (input.hidden_blocks) {
      if (input.hidden_blocks.length) nextBlueprint.hiddenBlocks = [...new Set(input.hidden_blocks)];
      else delete nextBlueprint.hiddenBlocks;
    }
    for (const incoming of input.page_layouts ?? []) {
      const target = nextBlueprint.pageLayouts.find(l => l.pageType === incoming.pageType);
      if (target) target.sections = incoming.sections;
    }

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
    if (input.theme_overrides !== undefined || input.block_variants !== undefined || prefChanges.length > 0) {
      recordTenantPreference(paths.dossierDir, {
        id: run.run_id,
        message: "可视化设计台样式与壳体骨架定制",
        changes: prefChanges,
        longTerm: true,
        ...(input.block_variants !== undefined ? { blockVariants: nextBlueprint.blockVariants ?? {} } : {}),
        ...(input.theme_overrides !== undefined ? { themeOverrides: nextBlueprint.designTokens.themeOverrides ?? {} } : {}),
      });
    }
    if (input.design_tokens) {
      clearResetPreferences(paths.dossierDir, input.design_tokens);
    }

    // 候选封存成功后再更新撤销点（保存编辑前实际生效的 currentBlueprint 与 preferences.json），失败时保留原有记录。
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

/** 撤销最近一次可视化设计台保存并重新生成隔离候选。 */
export async function undoDesignStudioChange(slug: string, session: SessionProfile) {
  return withSiteJobLock(slug, "undo", session.username, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const undoPath = join(paths.artifactsDir, STUDIO_UNDO_FILE);
    if (!existsSync(undoPath)) {
      throw new AdminHttpError(409, "没有可撤销的设计台改动");
    }
    const snapshot = matchingUndo(undoPath, resolveActiveCandidateRunId(slug));
    if (!snapshot) throw new AdminHttpError(409, "站点已变化，不能覆盖后续编辑");
    const blueprint = TemplateBlueprintSchema.parse(snapshot.blueprint);
    const layers = snapshot.layers;
    const dossier = loadTenantDossier(slug);

    const plan: DesignPlan = {
      brief: storefrontBrief(dossier),
      planning: "reused",
      selection: currentSelection(blueprint),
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
        blueprint,
        skipped: true,
        summary: "可视化设计台撤销恢复上一份蓝图与变量配置",
      }),
      planner: async () => ({
        plan,
        summary: "可视化设计台撤销恢复",
        outputs: { source: "design-studio-undo" },
      }),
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
