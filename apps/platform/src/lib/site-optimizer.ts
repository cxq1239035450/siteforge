import { pinLiveVersion } from "./release-store";
/**
 * @file 对话优化：把管理员的一句话交给模型解读为版式枚举与配色，本地预编译比对质量后应用，保留单步撤销与逐站聊天记录。
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  BlockColumnsEnum,
  BlockMediaRatioEnum,
  BlockToneEnum,
  ButtonStyleEnum,
  DensityEnum,
  MediaFrameEnum,
  SectionRhythmEnum,
  SiteOptimizeTurnSchema,
  StorefrontSelectionSchema,
  SurfaceMoodEnum,
  TemplateBlueprintSchema,
  TypographyMoodEnum,
  type BlockPresentation,
  type DesignTokens,
  type OptimizableField,
  type SiteOptimizeChange,
  type SiteOptimizeHistory,
  type SiteOptimizeTurn,
  type StorefrontSelectionChoice,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { BLOCK_VARIANT_CATALOG } from "@siteforge/blocks";
import { getAgentStatus } from "@siteforge/adapters/src/agent";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths, writeWorkspaceBlueprint } from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { loadTenantDossier, readBlueprint, readPendingFacts } from "./admin-service";
import { BUILD_RUN_ARTIFACT_FILE, classifyFindings, readSiteBuildRun, runSiteBuild } from "./site-build-orchestrator";
import { SKILL_QUALITY_ARTIFACT_FILE, evaluateSiteQuality } from "./site-designer-skill";
import { withSiteJobLock } from "./site-job-lock";
import { sourceRevision, writeJson } from "./build-files";
import { STOREFRONT_PLAN_FILE, currentSelection, isLayoutEditable, readEditorDesign } from "./site-profile";
import { requestBlockAdjustment, requestStorefrontAdjustment } from "./storefront-planning";
import { storefrontBrief, type DesignPlan } from "./storefront-workflow";

const HISTORY_FILE = "optimize-history.json";
const UNDO_FILE = "optimize-undo.json";
const MAX_TURNS = 50;
const HEX = /^#[0-9a-f]{6}$/i;
/** 新出现即拒绝应用的硬性问题，其余质量回落只提示并允许撤销。 */
const HARD_ISSUE_CODES = new Set(["contrast-primary", "contrast-accent", "contrast-hero"]);
const LAYOUT_FIELDS = ["hero", "cards", "journey", "detail"] as const;

export const OPTIMIZE_FIELD_LABELS: Record<OptimizableField, string> = {
  hero: "首屏版式",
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
  artifacts: Record<string, string | null>;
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

/** 预编译并评估一份蓝图，得到与建站记录同口径的分数与带归属的问题。 */
function assess(slug: string, blueprint: TemplateBlueprint) {
  const dossier = loadTenantDossier(slug);
  const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  const quality = evaluateSiteQuality({ dossier, blueprint, site, workspaceRoot: resolveWorkspaceRoot() });
  return { score: quality.totalScore, findings: classifyFindings(quality.blockers, blueprint) };
}

function baseTurn(actor: string, message: string): Omit<SiteOptimizeTurn, "status" | "reply"> {
  return {
    id: randomUUID(), at: new Date().toISOString(), actor, message: message.slice(0, 500),
    changes: [], ignored: [], score_before: null, score_after: null,
    findings_before: null, findings_after: null, new_hard_issues: [],
  };
}

/** 按一句话调整站点版式与配色；当指定 target.blockId 时仅对目标区块执行局部 presentation Patch。 */
export async function optimizeSite(
  slug: string,
  message: string,
  actor: string,
  target?: { blockId?: string; blockType?: string }
) {
  if (!getAgentStatus().configured) throw new AdminHttpError(503, "未配置规划引擎，暂时无法解读对话");
  return withSiteJobLock(slug, "optimize", actor, async () => {
    const root = resolveWorkspaceRoot();
    const dir = artifactsDirOf(slug);
    const dossier = loadTenantDossier(slug);
    const original = await readBlueprint(slug);
    const { blueprint, stored } = await readEditorDesign(slug);
    const current = currentSelection(blueprint, stored);
    const tokens = blueprint.designTokens;
    const brief = storefrontBrief(dossier);
    const turn = baseTurn(actor, message);

    if (target?.blockId) {
      const compiled = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
      const matched = compiled.pages
        .flatMap((p) => p.blocks)
        .find((b) => b.blockId === target.blockId);
      if (!matched || (target.blockType && target.blockType !== matched.blockType)) {
        throw new AdminHttpError(404, `未找到指定区块：${target.blockId}`);
      }
      const blockType = matched.blockType;
      const allowedVariants = [...(BLOCK_VARIANT_CATALOG[blockType] ?? [])];
      const currentPres: BlockPresentation = {
        ...(matched?.presentation ?? {}),
        ...(blueprint.blockVariants?.[blockType] ?? {}),
        ...(blueprint.blockVariants?.[target.blockId] ?? {}),
      };

      let blockReceipt: Awaited<ReturnType<typeof requestBlockAdjustment>>;
      try {
        blockReceipt = await requestBlockAdjustment({
          brief,
          blockId: target.blockId,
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
      const nextPres: BlockPresentation = { ...blueprint.blockVariants?.[target.blockId] };
      const changes: SiteOptimizeChange[] = [];

      if (adjustment.variant !== "keep" && allowedVariants.includes(adjustment.variant) && adjustment.variant !== currentPres.variant) {
        changes.push({ field: "block_variant", before: currentPres.variant ?? "default", after: adjustment.variant });
        nextPres.variant = adjustment.variant;
      }
      if (adjustment.tone !== "keep") {
        const parsedTone = BlockToneEnum.safeParse(adjustment.tone);
        if (parsedTone.success && parsedTone.data !== (currentPres.tone ?? "default")) {
          changes.push({ field: "block_tone", before: currentPres.tone ?? "default", after: parsedTone.data });
          if (parsedTone.data === "default") delete nextPres.tone;
          else nextPres.tone = parsedTone.data;
        }
      }
      if (adjustment.columns !== "keep") {
        const parsedCols = BlockColumnsEnum.safeParse(adjustment.columns);
        if (parsedCols.success && parsedCols.data !== currentPres.columns) {
          changes.push({ field: "block_columns", before: currentPres.columns ?? "auto", after: parsedCols.data });
          nextPres.columns = parsedCols.data;
        }
      }
      if (adjustment.media_ratio !== "keep") {
        const parsedRatio = BlockMediaRatioEnum.safeParse(adjustment.media_ratio);
        if (parsedRatio.success && parsedRatio.data !== (currentPres.mediaRatio ?? "auto")) {
          changes.push({ field: "block_media_ratio", before: currentPres.mediaRatio ?? "auto", after: parsedRatio.data });
          if (parsedRatio.data === "auto") delete nextPres.mediaRatio;
          else nextPres.mediaRatio = parsedRatio.data;
        }
      }
      if (!changes.length) {
        return appendTurn(slug, { ...turn, ...engineInfo, status: "no-change", reply, ignored: [] });
      }

      const baseline = assess(slug, blueprint);
      const nextBlueprint = structuredClone(blueprint);
      nextBlueprint.blockVariants = {
        ...(nextBlueprint.blockVariants ?? {}),
        [target.blockId]: nextPres,
      };
      const trial = assess(slug, nextBlueprint);
      const known = new Set(baseline.findings.map((f) => f.code));
      const hard = trial.findings.filter((f) => HARD_ISSUE_CODES.has(f.code) && !known.has(f.code)).map((f) => f.message);
      const scored = {
        score_before: baseline.score,
        findings_before: baseline.findings.length,
        changes,
        ignored: [],
        ...engineInfo,
      };
      if (hard.length) {
        return appendTurn(slug, {
          ...turn, ...scored, status: "rejected", reply,
          score_after: trial.score, findings_after: trial.findings.length, new_hard_issues: hard,
          warning: "改动会引入新的硬性问题，未应用：" + hard.join("；").slice(0, 260),
        });
      }

      const snapshot: UndoSnapshot = { turn_id: turn.id, blueprint: original, artifacts: snapshotArtifacts(dir) };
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
          collectReference: async () => ({ blueprint: nextBlueprint, skipped: true, summary: `选区局部改版（${target.blockId}）` }),
          planner: async () => ({ plan, summary: (`区块局部调整（${target.blockId}）：` + summary).slice(0, 300), outputs: { changes: changes.length, target_block_id: target.blockId } }),
        }));
      } catch (error) {
        rmSync(join(dir, UNDO_FILE), { force: true });
        throw error;
      }
      const dropped = run.quality.total_score < baseline.score;
      return appendTurn(slug, {
        ...turn, ...scored, status: "applied", reply,
        score_after: run.quality.total_score, findings_after: run.open_findings.length,
        build_run_id: run.run_id,
        ...(dropped ? { warning: `质量分从 ${baseline.score} 降到 ${run.quality.total_score}，如不满意可一键撤销` } : {}),
      }, turn.id);
    }

    let receipt: Awaited<ReturnType<typeof requestStorefrontAdjustment>>;
    try {
      receipt = await requestStorefrontAdjustment({
        brief,
        current: { hero: current.hero, cards: current.cards, journey: current.journey, detail: current.detail },
        colors: { primary_color: tokens.primaryColor, accent_color: tokens.accentColor },
        visual: {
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
    for (const field of LAYOUT_FIELDS) {
      const value = adjustment[field];
      if (value === "keep" || value === current[field]) continue;
      if (field === "journey" || field === "detail") {
        ignored.push(OPTIMIZE_FIELD_LABELS[field] + "属于页面结构，请在设计台大纲中调整");
        continue;
      }
      const parsed = StorefrontSelectionSchema.shape[field].safeParse(value);
      if (!parsed.success) continue;
      if (!editable) { ignored.push(`${OPTIMIZE_FIELD_LABELS[field]}：参考站蓝图的版式不可修改`); continue; }
      Object.assign(next, { [field]: parsed.data });
      changes.push({ field, before: current[field], after: parsed.data });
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
      layoutEditable: false, applied: ["visual"], reviewStatus: "skipped",
    };
    const baseline = assess(slug, blueprint);
    const candidate = structuredClone(blueprint);
    Object.assign(candidate.designTokens, colors, visualOverrides);
    candidate.designTokens.heroVariant = next.hero;
    candidate.designTokens.cardStyle = next.cards;
    const trial = assess(slug, candidate);
    const known = new Set(baseline.findings.map((f) => f.code));
    const hard = trial.findings.filter((f) => HARD_ISSUE_CODES.has(f.code) && !known.has(f.code)).map((f) => f.message);
    const scored = {
      score_before: baseline.score, findings_before: baseline.findings.length, changes, ignored, ...engineInfo,
    };
    if (hard.length) {
      return appendTurn(slug, {
        ...turn, ...scored, status: "rejected", reply,
        score_after: trial.score, findings_after: trial.findings.length, new_hard_issues: hard,
        warning: "改动会引入新的硬性问题，未应用：" + hard.join("；").slice(0, 260),
      });
    }

    const snapshot: UndoSnapshot = { turn_id: turn.id, blueprint: original, artifacts: snapshotArtifacts(dir) };
    writeFileSync(join(dir, UNDO_FILE), JSON.stringify(snapshot, null, 2), "utf8");
    const summary = changes.map((c) => `${OPTIMIZE_FIELD_LABELS[c.field]} ${c.before}→${c.after}`).join("，");
    let run;
    try {
      ({ run } = await runSiteBuild({
        workspaceRoot: root, slug, mode: "optimize", source: "admin", dossier, editedLayers: ["design"],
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
    const dropped = run.quality.total_score < baseline.score;
    return appendTurn(slug, {
      ...turn, ...scored, status: "applied", reply,
      score_after: run.quality.total_score, findings_after: run.open_findings.length,
      build_run_id: run.run_id,
      ...(dropped ? { warning: `质量分从 ${baseline.score} 降到 ${run.quality.total_score}，如不满意可一键撤销` } : {}),
    }, turn.id);
  });
}

/** 撤销最近一次已应用的对话改动：恢复蓝图、规划回执、质量报告与建站记录并重写站点。 */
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
    const paths = resolveTenantWorkspacePaths(root, slug);
    if (!before || before.run_id !== target.build_run_id || before.input_hash !== sourceRevision(paths)) {
      throw new AdminHttpError(409, "站点已变化，不能撤销并覆盖后续编辑");
    }
    pinLiveVersion(paths);
    writeWorkspaceBlueprint(paths, blueprint, ["design"]);
    for (const [name, content] of Object.entries(snapshot.artifacts)) {
      if (content === null) rmSync(join(dir, name), { force: true });
      else writeFileSync(join(dir, name), content, "utf8");
    }
    rmSync(file, { force: true });
    const after = readSiteBuildRun(root, slug);
    return appendTurn(slug, {
      ...baseTurn(actor, "撤销上一次改动"),
      status: "undone",
      reply: "已恢复到改动前的版式与配色",
      undo_of: target.id,
      changes: target.changes.map((c) => ({ field: c.field, before: c.after, after: c.before })),
      score_before: before?.quality.total_score ?? null,
      score_after: after?.quality.total_score ?? null,
      findings_before: before?.open_findings.length ?? null,
      findings_after: after?.open_findings.length ?? null,
    }, null);
  });
}
