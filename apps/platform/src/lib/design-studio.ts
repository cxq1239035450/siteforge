/**
 * @file 可视化设计台服务（方案二）：读取与编辑全局 Design Tokens、区块变体/顺序/显隐及白名单 CSS 变量覆写，保存始终生成隔离候选。
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  BlockPresentationSchema,
  DesignTokensSchema,
  TemplateBlueprintSchema,
  ThemeOverridesSchema,
  type BlockPresentation,
  type CompiledBlock,
  type DesignStudioBlockItem,
  type DesignStudioContrastReport,
  type DesignStudioPageSummary,
  type DesignStudioSaveRequest,
  type DesignStudioState,
  type DesignTokens,
  type SessionProfile,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { BLOCK_VARIANT_CATALOG } from "@siteforge/blocks";
import {
  compiledStructureIssue, structureEditIssue, REQUIRED_BLOCK_TYPES, SiteGeneratorEngine,
  resolveTenantWorkspacePaths, type BlueprintLayer,
} from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { loadTenantDossier, readBlueprint, readPendingFacts } from "./admin-service";
import { buildFiles, candidateRevision, digest, sourceRevision, writeJson } from "./build-files";
import { classifyFindings, heroTextContrast, readSiteBuildRun, runSiteBuild } from "./site-build-orchestrator";
import {
  THEME_PRESETS,
  contrastWithWhite,
  evaluateSiteQuality,
} from "./site-designer-skill";
import { withSiteJobLock } from "./site-job-lock";
import { currentSelection, isLayoutEditable, readEditorDesign } from "./site-profile";
import type { DesignPlan } from "./storefront-workflow";
import { storefrontBrief } from "./storefront-workflow";

const STUDIO_UNDO_FILE = "design-studio-undo.json";
const HARD_CONTRAST_CODES = new Set(["contrast-primary", "contrast-accent", "contrast-hero"]);

interface StudioUndoSnapshot {
  blueprint: TemplateBlueprint;
  run_id: string;
  layers: BlueprintLayer[];
}

/** 计算当前配色的 WCAG 对比度实时诊断报告。 */
export function computeContrastReport(tokens: DesignTokens): DesignStudioContrastReport {
  const primary = Math.round(contrastWithWhite(tokens.primaryColor) * 100) / 100;
  const accent = Math.round(contrastWithWhite(tokens.accentColor) * 100) / 100;
  const hero = heroTextContrast(tokens);
  const heroRatio = Math.round(hero.ratio * 100) / 100;
  const warnings: string[] = [];
  if (primary < 4.5) warnings.push(`主色与白色对比度为 ${primary}:1，低于 4.5:1`);
  if (accent < 3.0) warnings.push(`强调色与白色对比度为 ${accent}:1，低于 3.0:1`);
  if (heroRatio < 4.5) warnings.push(`首屏文字对比度为 ${heroRatio}:1，低于 4.5:1`);
  return {
    primary_on_white: primary,
    accent_on_white: accent,
    hero_ratio: heroRatio,
    pass: warnings.length === 0,
    warnings,
  };
}

/** 从编译区块提取可读标题供设计台大纲显示。 */
function extractBlockHeading(block: CompiledBlock): string {
  const props = block.props as Record<string, unknown>;
  const raw = props.heading ?? props.headline ?? props.title ?? block.blockType;
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 60) : block.blockType;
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

/** 读取可视化设计台完整状态：支持管理员与授权租户只读查看，管理员具备编辑与保存权限。 */
export async function readDesignStudioState(
  slug: string,
  session: SessionProfile
): Promise<DesignStudioState> {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const dossier = loadTenantDossier(slug);
  const { blueprint: effectiveBlueprint, candidateId } = await readEditorDesign(slug);
  const themeOverrides = effectiveBlueprint.designTokens.themeOverrides ?? {};

  // 编译完整大纲视图（不隐藏区块，以便在左栏显示隐藏状态并允许重新开启）。
  const outlineBlueprint: TemplateBlueprint = { ...effectiveBlueprint, hiddenBlocks: [], blockVariants: undefined };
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
  const pages: DesignStudioPageSummary[] = [];
  const seenKey = new Set<string>();
  for (const page of fullCompiled.pages) {
    // 每种语种下的每种页面类型保留一条代表页，避免 40+ 产品详情页塞爆选择器。
    const dedupeKey = `${page.locale}:${page.pageType}`;
    if (seenKey.has(dedupeKey)) continue;
    seenKey.add(dedupeKey);
    const blocks: DesignStudioBlockItem[] = page.blocks.map((block) => ({
      block_id: block.blockId,
      block_type: block.blockType,
      heading: extractBlockHeading(block),
      presentation: block.presentation ?? {},
      hidden: !REQUIRED_BLOCK_TYPES.has(block.blockType) && (hiddenSet.has(block.blockId) || hiddenSet.has(block.blockType)),
      locked: REQUIRED_BLOCK_TYPES.has(block.blockType),
      allowed_variants: [...(BLOCK_VARIANT_CATALOG[block.blockType] ?? [])],
    }));
    pages.push({
      page_type: page.pageType,
      route: page.route,
      locale: page.locale,
      title: page.title,
      blocks,
    });
  }

  const candidateRunId = candidateId ?? resolveActiveCandidateRunId(slug);
  const previewBaseUrl = candidateRunId
    ? `/preview/${slug}/${candidateRunId}`
    : `/sites/${slug}`;

  return {
    slug,
    revision: digest(effectiveBlueprint),
    can_manage: session.role === "admin",
    layout_editable: isLayoutEditable(effectiveBlueprint),
    candidate_run_id: candidateRunId,
    preview_base_url: previewBaseUrl,
    locales: dossier.locales,
    default_locale: dossier.defaultLocale,
    design_tokens: effectiveBlueprint.designTokens,
    theme_overrides: themeOverrides,
    block_variants: effectiveBlueprint.blockVariants ?? {},
    hidden_blocks: effectiveBlueprint.hiddenBlocks ?? [],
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

/** 校验 blockVariants 中所有变体名称都在区块协议白名单内。 */
function validateBlockVariantsMap(
  map: Record<string, BlockPresentation>,
  knownBlockTypesById: Map<string, string>
): Record<string, BlockPresentation> {
  const cleaned: Record<string, BlockPresentation> = {};
  for (const [key, raw] of Object.entries(map)) {
    const parsed = BlockPresentationSchema.safeParse(raw);
    if (!parsed.success) {
      throw new AdminHttpError(400, `区块 ${key} 样式参数无效`);
    }
    const blockType = Object.hasOwn(BLOCK_VARIANT_CATALOG, key) ? key : knownBlockTypesById.get(key);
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

/** 在可视化设计台保存样式与区块调整，经对比度门禁校验后生成隔离候选（不覆写线上正式站）。 */
export async function saveDesignStudioDraft(
  slug: string,
  input: DesignStudioSaveRequest,
  session: SessionProfile
) {
  return withSiteJobLock(slug, "optimize", session.username, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const dossier = loadTenantDossier(slug);
    const original = await readBlueprint(slug);
    const { blueprint: currentBlueprint, stored } = await readEditorDesign(slug);
    if (input.base_revision && input.base_revision !== digest(currentBlueprint)) {
      throw new AdminHttpError(409, "页面结构或样式已变化，请刷新设计台后重试");
    }
    const layers: BlueprintLayer[] = [];
    if (input.design_tokens || input.theme_overrides || input.block_variants) layers.push("design");
    if (input.hidden_blocks || input.page_layouts) layers.push("structure");

    const nextBlueprint = structuredClone(currentBlueprint);

    // 1. 合并并校验全局 Design Tokens
    if (input.design_tokens) {
      const mergedTokens = {
        ...nextBlueprint.designTokens,
        ...input.design_tokens,
      };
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

    // 3. 校验并更新区块变体覆写
    const previewCompiled = new SiteGeneratorEngine().compileSiteManifest(dossier, {
      ...nextBlueprint,
      hiddenBlocks: [],
    });
    const knownBlockTypesById = new Map<string, string>();
    for (const page of previewCompiled.pages) {
      for (const b of page.blocks) knownBlockTypesById.set(b.blockId, b.blockType);
    }
    if (input.block_variants !== undefined) {
      const validated = validateBlockVariantsMap(input.block_variants, knownBlockTypesById);
      if (Object.keys(validated).length > 0) nextBlueprint.blockVariants = validated;
      else delete nextBlueprint.blockVariants;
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

    // 若引入新的硬性对比度阻断项则拒绝保存。
    const engine = new SiteGeneratorEngine();
    const baselineSite = engine.compileSiteManifest(dossier, currentBlueprint);
    const baselineQuality = evaluateSiteQuality({ dossier, blueprint: currentBlueprint, site: baselineSite, workspaceRoot: root });
    const baselineHard = new Set(
      classifyFindings(baselineQuality.blockers, currentBlueprint)
        .filter((f) => HARD_CONTRAST_CODES.has(f.code))
        .map((f) => f.code)
    );

    const candidateSite = engine.compileSiteManifest(dossier, nextBlueprint);
    const structureIssue = compiledStructureIssue(baselineSite, candidateSite);
    if (structureIssue) throw new AdminHttpError(422, structureIssue);
    const candidateQuality = evaluateSiteQuality({ dossier, blueprint: nextBlueprint, site: candidateSite, workspaceRoot: root });
    const newHardContrast = classifyFindings(candidateQuality.blockers, nextBlueprint)
      .filter((f) => HARD_CONTRAST_CODES.has(f.code) && !baselineHard.has(f.code));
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
        summary: "可视化设计台保存全局样式、区块变体与白名单 CSS 变量覆写",
      }),
      planner: async () => ({
        plan,
        summary: "可视化设计台显式样式与区块编排",
        outputs: { source: "design-studio" },
      }),
    });

    // 候选封存成功后再更新撤销点，失败时保留原有记录。
    writeJson(join(paths.artifactsDir, STUDIO_UNDO_FILE), {
      blueprint: original, layers, run_id: run.run_id,
    } satisfies StudioUndoSnapshot);
    const state = await readDesignStudioState(slug, session);
    return {
      state,
      candidate_run_id: run.run_id,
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

    rmSync(undoPath, { force: true });
    const state = await readDesignStudioState(slug, session);
    return {
      state,
      candidate_run_id: run.run_id,
    };
  });
}
