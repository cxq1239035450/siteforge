/**
 * @file 租户长期偏好记忆（WP-15）
 * @description 将客户的对话微调与设计台定制显式区分为“长期偏好（long_term）”（重建时自动带入 AGT-02 文案与 AGT-04 架构）
 * 与“一次性微调（one_time）”（仅本次生效，不带入重建）。
 * 权威存储路径为 `tenants/<tenantId>/brief/preferences.json`，并同步镜像至历史路径 `workspaces/<slug>/dossier/preferences.json` 保持向后兼容。
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import {
  BlockContentOverrideSchema,
  BlockPresentationSchema,
  ChromeOverridesSchema,
  TenantPreferencesSchema,
  ThemeOverridesSchema,
  type BlockContentOverride,
  type BlockPresentation,
  type ChromeOverrides,
  type DesignTokens,
  type SiteOptimizeChange,
  type TemplateBlueprint,
  type TenantPreferences,
  type ThemeOverrides,
} from "@siteforge/contracts";
import { resolveWorkspaceRoot } from "./admin-auth";

const PREFERENCES_FILE = "preferences.json";
const SLUG_RE = /^[a-z0-9-]+$/;

/** 偏好生效作用域：长期重建沿用或仅本轮一次性微调。 */
export type PreferenceScope = "long_term" | "one_time";

/** 租户偏好文件双路径快照，供撤销操作原子还原权威路径与历史镜像。 */
export interface TenantPreferencesSnapshot {
  canonical: string | null;
  legacy: string | null;
}

const ExtendedLongTermSchema = TenantPreferencesSchema.shape.long_term.removeDefault().extend({
  blockVariants: z.record(z.string().min(1).max(160), BlockPresentationSchema).optional(),
  themeOverrides: ThemeOverridesSchema.optional(),
  journey: z.enum(["collections", "capabilities", "comparison"]).optional(),
  detail: z.enum(["evidence", "sampling"]).optional(),
  headingFont: z.string().trim().min(1).max(60).optional(),
  bodyFont: z.string().trim().min(1).max(60).optional(),
  terminology: z.record(z.string().trim().min(1).max(80), z.string().trim().min(1).max(160)).optional(),
  blockOverrides: z.record(z.string().min(1).max(160), BlockContentOverrideSchema).optional(),
  chromeOverrides: ChromeOverridesSchema.optional(),
  hiddenBlocks: z.array(z.string().trim().min(1).max(160)).max(40).optional(),
  sectionOrder: z.record(z.string().min(1).max(40), z.array(z.string().min(1).max(80)).max(20)).optional(),
});

const OneTimeEntrySchema = TenantPreferencesSchema.shape.one_off.removeDefault();

const ExtendedTenantPreferencesSchema = TenantPreferencesSchema.extend({
  long_term: ExtendedLongTermSchema.default({ notes: [] }),
  one_time: OneTimeEntrySchema.optional(),
});

export type ExtendedLongTermPreferences = z.infer<typeof ExtendedLongTermSchema>;
export type ExtendedTenantPreferences = z.infer<typeof ExtendedTenantPreferencesSchema>;

/** 解析租户偏好记忆的权威路径（`tenants/<tenantId>/brief/preferences.json`）。 */
export function resolveCanonicalPreferencesPath(workspaceRoot: string, tenantId: string): string {
  return join(workspaceRoot, "tenants", tenantId, "brief", PREFERENCES_FILE);
}

/** 兼容传入 slug、`workspaces/<slug>/dossier` 或 `tenants/<id>/brief`，返回权威路径与历史镜像路径。 */
export function resolvePreferencesPaths(
  dossierDirOrSlug: string,
  workspaceRoot?: string
): { canonicalFile: string; legacyFile?: string; tenantId?: string } {
  const trimmed = dossierDirOrSlug.trim();
  if (SLUG_RE.test(trimmed)) {
    const root = workspaceRoot ?? resolveWorkspaceRoot();
    return {
      canonicalFile: resolveCanonicalPreferencesPath(root, trimmed),
      legacyFile: join(root, "workspaces", trimmed, "dossier", PREFERENCES_FILE),
      tenantId: trimmed,
    };
  }

  const absDir = resolve(trimmed);
  const leaf = basename(absDir);
  const parent = dirname(absDir);
  const parentName = basename(parent);
  const grandParent = dirname(parent);
  const grandParentName = basename(grandParent);

  if (leaf === "dossier" && grandParentName === "workspaces" && SLUG_RE.test(parentName)) {
    const root = dirname(grandParent);
    return {
      canonicalFile: resolveCanonicalPreferencesPath(root, parentName),
      legacyFile: join(absDir, PREFERENCES_FILE),
      tenantId: parentName,
    };
  }
  if (leaf === "brief" && grandParentName === "tenants" && SLUG_RE.test(parentName)) {
    const root = dirname(grandParent);
    return {
      canonicalFile: join(absDir, PREFERENCES_FILE),
      legacyFile: join(root, "workspaces", parentName, "dossier", PREFERENCES_FILE),
      tenantId: parentName,
    };
  }
  return {
    canonicalFile: join(absDir, PREFERENCES_FILE),
  };
}

function emptyPreferences(): ExtendedTenantPreferences {
  return {
    schema_version: 1,
    updated_at: new Date().toISOString(),
    long_term: { notes: [] },
    one_off: [],
    one_time: [],
  };
}

function tryReadPreferencesFile(file: string): ExtendedTenantPreferences | null {
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      if (!Array.isArray(raw.one_off) && Array.isArray(raw.one_time)) {
        raw.one_off = raw.one_time;
      }
      if (!Array.isArray(raw.one_time) && Array.isArray(raw.one_off)) {
        raw.one_time = raw.one_off;
      }
    }
    const parsed = ExtendedTenantPreferencesSchema.safeParse(raw);
    if (!parsed.success) return null;
    const data = parsed.data;
    const oneTimeList = data.one_time?.length ? data.one_time : data.one_off;
    return {
      ...data,
      one_off: oneTimeList,
      one_time: oneTimeList,
    };
  } catch {
    return null;
  }
}

function writePreferencesMirror(
  dossierDirOrSlug: string,
  prefs: ExtendedTenantPreferences,
  workspaceRoot?: string
): void {
  const { canonicalFile, legacyFile } = resolvePreferencesPaths(dossierDirOrSlug, workspaceRoot);
  const serialized = JSON.stringify(prefs, null, 2);
  mkdirSync(dirname(canonicalFile), { recursive: true });
  writeFileSync(canonicalFile, serialized, "utf8");
  if (legacyFile && resolve(legacyFile) !== resolve(canonicalFile)) {
    mkdirSync(dirname(legacyFile), { recursive: true });
    writeFileSync(legacyFile, serialized, "utf8");
  }
}

/** 清理冗余的 HeroMetricsBlock.variant 覆写，避免遮蔽更新后的全局 designTokens.heroVariant。 */
function syncHeroVariantOverrideLocal(blueprint: TemplateBlueprint): void {
  if (!blueprint.blockVariants) return;
  for (const key of ["HeroMetricsBlock", "home:HeroMetricsBlock"] as const) {
    const entry = blueprint.blockVariants[key];
    if (!entry) continue;
    if ("variant" in entry) {
      Reflect.deleteProperty(entry, "variant");
    }
    if (Object.keys(entry).length === 0) {
      Reflect.deleteProperty(blueprint.blockVariants, key);
    }
  }
  if (Object.keys(blueprint.blockVariants).length === 0) {
    delete blueprint.blockVariants;
  }
}

/** 快照权威与历史镜像偏好文件原文，用于单步撤销原子还原。 */
export function snapshotTenantPreferencesFiles(
  dossierDirOrSlug: string,
  workspaceRoot?: string
): TenantPreferencesSnapshot {
  const { canonicalFile, legacyFile } = resolvePreferencesPaths(dossierDirOrSlug, workspaceRoot);
  return {
    canonical: existsSync(canonicalFile) ? readFileSync(canonicalFile, "utf8") : null,
    legacy:
      legacyFile && resolve(legacyFile) !== resolve(canonicalFile) && existsSync(legacyFile)
        ? readFileSync(legacyFile, "utf8")
        : null,
  };
}

/** 将权威与历史镜像偏好文件还原至撤销前状态（向下兼容历史纯字符串快照）。 */
export function restoreTenantPreferencesFiles(
  dossierDirOrSlug: string,
  snapshot: TenantPreferencesSnapshot | string | null | undefined,
  workspaceRoot?: string
): void {
  if (snapshot === undefined) return;
  const { canonicalFile, legacyFile } = resolvePreferencesPaths(dossierDirOrSlug, workspaceRoot);
  const applyOne = (file: string | undefined, content: string | null) => {
    if (!file) return;
    if (content === null) {
      rmSync(file, { force: true });
      return;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, "utf8");
  };

  if (snapshot === null || typeof snapshot === "string") {
    applyOne(canonicalFile, snapshot);
    if (legacyFile && resolve(legacyFile) !== resolve(canonicalFile)) {
      applyOne(legacyFile, snapshot);
    }
    return;
  }

  applyOne(canonicalFile, snapshot.canonical);
  if (legacyFile && resolve(legacyFile) !== resolve(canonicalFile)) {
    applyOne(legacyFile, snapshot.legacy);
  }
}

/** 读取租户偏好记忆（优先读取 `tenants/<tenantId>/brief/preferences.json`，兼容回退历史路径）。 */
export function readTenantPreferences(
  dossierDirOrSlug: string,
  workspaceRoot?: string
): ExtendedTenantPreferences {
  const { canonicalFile, legacyFile } = resolvePreferencesPaths(dossierDirOrSlug, workspaceRoot);
  const canonical = tryReadPreferencesFile(canonicalFile);
  const legacy =
    legacyFile && resolve(legacyFile) !== resolve(canonicalFile)
      ? tryReadPreferencesFile(legacyFile)
      : null;

  if (canonical && legacy) {
    const cTime = Date.parse(canonical.updated_at);
    const lTime = Date.parse(legacy.updated_at);
    if (Number.isFinite(lTime) && (!Number.isFinite(cTime) || lTime > cTime)) {
      return legacy;
    }
    return canonical;
  }
  return canonical ?? legacy ?? emptyPreferences();
}

/** 仅读取租户的长期偏好记忆（`long_term`），严格隔离一次性微调（`one_time` / `one_off`）。 */
export function getLongTermPreferences(
  slugOrDir: string,
  workspaceRoot?: string
): ExtendedLongTermPreferences {
  return readTenantPreferences(slugOrDir, workspaceRoot).long_term;
}

/** 判断租户是否存在任何已记录的长期偏好。 */
export function hasLongTermPreferences(
  slugOrDir: string,
  workspaceRoot?: string
): boolean {
  const lt = getLongTermPreferences(slugOrDir, workspaceRoot);
  const scalarKeys: Array<keyof ExtendedLongTermPreferences> = [
    "primaryColor",
    "accentColor",
    "headerLayout",
    "footerLayout",
    "heroVariant",
    "heroCarousel",
    "cardStyle",
    "surfaceMood",
    "density",
    "sectionRhythm",
    "buttonStyle",
    "mediaFrame",
    "typographyMood",
    "tone",
    "journey",
    "detail",
    "headingFont",
    "bodyFont",
  ];
  if (scalarKeys.some((key) => lt[key] !== undefined)) return true;
  if (lt.notes.length > 0) return true;
  if ((lt.copyDirectives?.length ?? 0) > 0) return true;
  if ((lt.iaPreferences?.length ?? 0) > 0) return true;
  if ((lt.lockedSlots?.length ?? 0) > 0) return true;
  if ((lt.hiddenBlocks?.length ?? 0) > 0) return true;
  if (lt.blockVariants && Object.keys(lt.blockVariants).length > 0) return true;
  if (lt.blockOverrides && Object.keys(lt.blockOverrides).length > 0) return true;
  if (lt.themeOverrides && Object.keys(lt.themeOverrides).length > 0) return true;
  if (lt.chromeOverrides && Object.keys(lt.chromeOverrides).length > 0) return true;
  if (lt.terminology && Object.keys(lt.terminology).length > 0) return true;
  if (lt.sectionOrder && Object.keys(lt.sectionOrder).length > 0) return true;
  return false;
}

/**
 * 为 AGT-02（品牌文案）或 AGT-04（全站架构）构造精炼的长期偏好提示词上下文，
 * 严禁混入 `one_time` / `one_off` 一次性调整，无长期偏好时返回空字符串。
 */
export function buildAgentPreferencePromptContext(
  slugOrDir: string,
  options?: { workspaceRoot?: string; agent?: "copywriter" | "architect" | "all" }
): string {
  const lt = getLongTermPreferences(slugOrDir, options?.workspaceRoot);
  const agent = options?.agent ?? "all";
  const lines: string[] = [];

  if (agent === "copywriter" || agent === "all") {
    if (lt.tone?.trim()) {
      lines.push(`- 品牌语调偏好（tone）：${lt.tone.trim()}`);
    }
    if (lt.copyDirectives?.length) {
      lines.push(`- 长期文案指令：${lt.copyDirectives.join("；")}`);
    }
    if (lt.terminology && Object.keys(lt.terminology).length > 0) {
      const pairs = Object.entries(lt.terminology)
        .slice(0, 12)
        .map(([from, to]) => `"${from}" -> "${to}"`);
      lines.push(`- 核验术语偏好：${pairs.join("；")}`);
    }
  }

  if (agent === "architect" || agent === "all") {
    const tokenPairs: string[] = [];
    if (lt.primaryColor) tokenPairs.push(`primaryColor=${lt.primaryColor}`);
    if (lt.accentColor) tokenPairs.push(`accentColor=${lt.accentColor}`);
    if (lt.headerLayout) tokenPairs.push(`headerLayout=${lt.headerLayout}`);
    if (lt.footerLayout) tokenPairs.push(`footerLayout=${lt.footerLayout}`);
    if (lt.heroVariant) tokenPairs.push(`heroVariant=${lt.heroVariant}`);
    if (typeof lt.heroCarousel === "boolean") tokenPairs.push(`heroCarousel=${String(lt.heroCarousel)}`);
    if (lt.cardStyle) tokenPairs.push(`cardStyle=${lt.cardStyle}`);
    if (lt.surfaceMood) tokenPairs.push(`surfaceMood=${lt.surfaceMood}`);
    if (lt.density) tokenPairs.push(`density=${lt.density}`);
    if (lt.sectionRhythm) tokenPairs.push(`sectionRhythm=${lt.sectionRhythm}`);
    if (lt.buttonStyle) tokenPairs.push(`buttonStyle=${lt.buttonStyle}`);
    if (lt.mediaFrame) tokenPairs.push(`mediaFrame=${lt.mediaFrame}`);
    if (lt.typographyMood) tokenPairs.push(`typographyMood=${lt.typographyMood}`);
    if (lt.headingFont) tokenPairs.push(`headingFont=${lt.headingFont}`);
    if (lt.bodyFont) tokenPairs.push(`bodyFont=${lt.bodyFont}`);
    if (tokenPairs.length > 0) {
      lines.push(`- 长期视觉令牌：${tokenPairs.join(", ")}`);
    }
    if (lt.journey) {
      lines.push(`- 首页浏览路径偏好（journey）：${lt.journey}`);
    }
    if (lt.detail) {
      lines.push(`- 详情页证据顺序偏好（detail）：${lt.detail}`);
    }
    if (lt.iaPreferences?.length) {
      lines.push(`- 长期信息架构与布局偏好：${lt.iaPreferences.join("；")}`);
    }
    if (lt.blockVariants && Object.keys(lt.blockVariants).length > 0) {
      const variants = Object.entries(lt.blockVariants)
        .slice(0, 10)
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`);
      lines.push(`- 区块变体偏好：${variants.join("；")}`);
    }
    if (lt.lockedSlots?.length) {
      lines.push(`- 已锁定不可覆盖素材槽位（${lt.lockedSlots.length} 项）：${lt.lockedSlots.slice(0, 8).join(", ")}`);
    }
  }

  if (lt.notes.length > 0) {
    lines.push(`- 客户长期确认说明：${lt.notes.slice(-10).join("；")}`);
  }

  if (lines.length === 0) return "";
  return [
    "【租户长期偏好记忆（重建必须沿用，且不得违背事实护栏与门禁约束）】",
    ...lines,
  ].join("\n");
}

function mergeUniqueStrings(prev: string[] | undefined, next: string[] | undefined, limit: number): string[] | undefined {
  if (!next?.length) return prev;
  const merged = [...(prev ?? [])];
  for (const raw of next) {
    const cleaned = raw.trim().slice(0, 240);
    if (cleaned && !merged.includes(cleaned)) {
      merged.push(cleaned);
    }
  }
  return merged.length > 0 ? merged.slice(-limit) : prev;
}

/** 写入租户偏好记忆到 `tenants/<tenantId>/brief/preferences.json`（同步镜像历史路径）；区分 `long_term` 与 `one_time`。 */
export function recordTenantPreference(
  dossierDirOrSlug: string,
  input: {
    id: string;
    message: string;
    changes: SiteOptimizeChange[];
    longTerm?: boolean;
    scope?: PreferenceScope;
    blockVariants?: Record<string, BlockPresentation>;
    blockOverrides?: Record<string, BlockContentOverride>;
    chromeOverrides?: ChromeOverrides;
    themeOverrides?: ThemeOverrides;
    tone?: string;
    copyDirectives?: string[];
    iaPreferences?: string[];
    terminology?: Record<string, string>;
    lockedSlots?: string[];
    headingFont?: string;
    bodyFont?: string;
    hiddenBlocks?: string[];
    sectionOrder?: Record<string, string[]>;
  },
  workspaceRoot?: string
): ExtendedTenantPreferences {
  const current = readTenantPreferences(dossierDirOrSlug, workspaceRoot);
  const now = new Date().toISOString();
  current.updated_at = now;
  const isLongTerm = input.scope ? input.scope === "long_term" : Boolean(input.longTerm);

  if (isLongTerm) {
    const lt = current.long_term;
    for (const change of input.changes) {
      switch (change.field) {
        case "primary_color":
          lt.primaryColor = change.after;
          break;
        case "accent_color":
          lt.accentColor = change.after;
          break;
        case "hero":
          lt.heroVariant = change.after as typeof lt.heroVariant;
          break;
        case "header_layout":
          lt.headerLayout = change.after as typeof lt.headerLayout;
          break;
        case "footer_layout":
          lt.footerLayout = change.after as typeof lt.footerLayout;
          break;
        case "hero_carousel":
          lt.heroCarousel = change.after === "true";
          break;
        case "cards":
          lt.cardStyle = change.after as typeof lt.cardStyle;
          break;
        case "journey":
          if (change.after === "collections" || change.after === "capabilities" || change.after === "comparison") {
            lt.journey = change.after;
            lt.iaPreferences = mergeUniqueStrings(lt.iaPreferences, [`journey:${change.after}`], 20);
          }
          break;
        case "detail":
          if (change.after === "evidence" || change.after === "sampling") {
            lt.detail = change.after;
            lt.iaPreferences = mergeUniqueStrings(lt.iaPreferences, [`detail:${change.after}`], 20);
          }
          break;
        case "surface_mood":
          lt.surfaceMood = change.after as typeof lt.surfaceMood;
          break;
        case "density":
          lt.density = change.after as typeof lt.density;
          break;
        case "section_rhythm":
          lt.sectionRhythm = change.after as typeof lt.sectionRhythm;
          break;
        case "button_style":
          lt.buttonStyle = change.after as typeof lt.buttonStyle;
          break;
        case "media_frame":
          lt.mediaFrame = change.after as typeof lt.mediaFrame;
          break;
        case "typography_mood":
          lt.typographyMood = change.after as typeof lt.typographyMood;
          break;
        default:
          break;
      }
    }
    if (input.blockVariants && Object.keys(input.blockVariants).length > 0) {
      lt.blockVariants = {
        ...(lt.blockVariants ?? {}),
        ...input.blockVariants,
      };
    }
    if (input.blockOverrides && Object.keys(input.blockOverrides).length > 0) {
      lt.blockOverrides = {
        ...(lt.blockOverrides ?? {}),
        ...input.blockOverrides,
      };
    }
    if (input.chromeOverrides && Object.keys(input.chromeOverrides).length > 0) {
      lt.chromeOverrides = {
        ...(lt.chromeOverrides ?? {}),
        ...input.chromeOverrides,
      };
    }
    if (input.themeOverrides !== undefined) {
      if (Object.keys(input.themeOverrides).length > 0) {
        lt.themeOverrides = {
          ...(lt.themeOverrides ?? {}),
          ...input.themeOverrides,
        };
      } else {
        delete lt.themeOverrides;
      }
    }
    if (input.tone?.trim()) {
      lt.tone = input.tone.trim().slice(0, 240);
    }
    if (input.copyDirectives?.length) {
      lt.copyDirectives = mergeUniqueStrings(lt.copyDirectives, input.copyDirectives, 20);
    }
    if (input.iaPreferences?.length) {
      lt.iaPreferences = mergeUniqueStrings(lt.iaPreferences, input.iaPreferences, 20);
    }
    if (input.terminology && Object.keys(input.terminology).length > 0) {
      lt.terminology = {
        ...(lt.terminology ?? {}),
        ...input.terminology,
      };
    }
    if (input.lockedSlots) {
      const cleanedLocked = [...new Set(input.lockedSlots.map((s) => s.trim()).filter(Boolean))].slice(0, 100);
      if (cleanedLocked.length > 0) lt.lockedSlots = cleanedLocked;
      else delete lt.lockedSlots;
    }
    if (input.headingFont?.trim()) {
      lt.headingFont = input.headingFont.trim().slice(0, 60);
    }
    if (input.bodyFont?.trim()) {
      lt.bodyFont = input.bodyFont.trim().slice(0, 60);
    }
    if (input.hiddenBlocks) {
      lt.hiddenBlocks = [...new Set(input.hiddenBlocks)].slice(0, 40);
    }
    if (input.sectionOrder && Object.keys(input.sectionOrder).length > 0) {
      lt.sectionOrder = {
        ...(lt.sectionOrder ?? {}),
        ...input.sectionOrder,
      };
    }
    const summary = input.message.trim().slice(0, 200);
    if (summary && !lt.notes.includes(summary)) {
      lt.notes = [...lt.notes, summary].slice(-20);
    }
  } else {
    const nextOneTime = [
      ...current.one_off,
      {
        id: input.id,
        at: now,
        note: input.message.trim().slice(0, 200),
        fields: input.changes.map((c) => c.field),
      },
    ].slice(-30);
    current.one_off = nextOneTime;
    current.one_time = nextOneTime;
  }

  const parsed = ExtendedTenantPreferencesSchema.parse(current);
  writePreferencesMirror(dossierDirOrSlug, parsed, workspaceRoot);
  return parsed;
}

/** 更新单个素材槽位的锁定/解锁状态并同步落盘至长期偏好记忆，确保重建与重做不会覆盖已锁定槽位。 */
export function updateLockedSlotsPreference(
  dossierDirOrSlug: string,
  slotKey: string,
  locked: boolean,
  workspaceRoot?: string
): string[] {
  const current = readTenantPreferences(dossierDirOrSlug, workspaceRoot);
  const nextSet = new Set(current.long_term.lockedSlots ?? []);
  const cleanedKey = slotKey.trim();
  if (locked && cleanedKey) nextSet.add(cleanedKey);
  else nextSet.delete(cleanedKey);

  const nextLocked = [...nextSet].sort().slice(0, 100);
  if (nextLocked.length > 0) {
    current.long_term.lockedSlots = nextLocked;
  } else {
    delete current.long_term.lockedSlots;
  }
  current.updated_at = new Date().toISOString();
  const parsed = ExtendedTenantPreferencesSchema.parse(current);
  writePreferencesMirror(dossierDirOrSlug, parsed, workspaceRoot);
  return nextLocked;
}

/** 在新建或重建阶段将租户已确认的长期偏好（仅 `long_term`，不含 `one_time`）注入设计令牌与蓝图。 */
export function applyLongTermPreferences(
  dossierDirOrSlug: string,
  tokens: DesignTokens,
  blueprint?: TemplateBlueprint,
  workspaceRoot?: string
): string[] {
  const prefs = readTenantPreferences(dossierDirOrSlug, workspaceRoot);
  const lt = prefs.long_term;
  const applied: string[] = [];
  const entries: Array<[keyof TenantPreferences["long_term"], keyof DesignTokens]> = [
    ["primaryColor", "primaryColor"],
    ["accentColor", "accentColor"],
    ["headerLayout", "headerLayout"],
    ["footerLayout", "footerLayout"],
    ["heroVariant", "heroVariant"],
    ["cardStyle", "cardStyle"],
    ["surfaceMood", "surfaceMood"],
    ["density", "density"],
    ["sectionRhythm", "sectionRhythm"],
    ["buttonStyle", "buttonStyle"],
    ["mediaFrame", "mediaFrame"],
    ["typographyMood", "typographyMood"],
  ];
  for (const [src, dst] of entries) {
    const val = lt[src];
    if (typeof val === "string" && val.length > 0 && tokens[dst] !== val) {
      Reflect.set(tokens, dst, val);
      applied.push(dst);
    }
  }
  if (typeof lt.heroCarousel === "boolean" && tokens.heroCarousel !== lt.heroCarousel) {
    tokens.heroCarousel = lt.heroCarousel;
    applied.push("heroCarousel");
  }
  if (lt.headingFont && tokens.headingFont !== lt.headingFont) {
    tokens.headingFont = lt.headingFont;
    applied.push("headingFont");
  }
  if (lt.bodyFont && tokens.bodyFont !== lt.bodyFont) {
    tokens.bodyFont = lt.bodyFont;
    applied.push("bodyFont");
  }
  if (lt.themeOverrides && Object.keys(lt.themeOverrides).length > 0) {
    tokens.themeOverrides = {
      ...(tokens.themeOverrides ?? {}),
      ...lt.themeOverrides,
    };
    applied.push("themeOverrides");
  }
  if (blueprint && lt.blockVariants && Object.keys(lt.blockVariants).length > 0) {
    blueprint.blockVariants = {
      ...(blueprint.blockVariants ?? {}),
      ...lt.blockVariants,
    };
    applied.push("blockVariants");
  }
  if (blueprint && lt.blockOverrides && Object.keys(lt.blockOverrides).length > 0) {
    blueprint.blockOverrides = {
      ...(blueprint.blockOverrides ?? {}),
      ...lt.blockOverrides,
    };
    applied.push("blockOverrides");
  }
  if (blueprint && lt.chromeOverrides && Object.keys(lt.chromeOverrides).length > 0) {
    blueprint.chromeOverrides = {
      ...(blueprint.chromeOverrides ?? {}),
      ...lt.chromeOverrides,
    };
    applied.push("chromeOverrides");
  }
  if (blueprint && lt.sectionOrder) {
    for (const [pageType, desiredOrder] of Object.entries(lt.sectionOrder)) {
      const targetLayout = blueprint.pageLayouts.find((l) => l.pageType === pageType);
      if (!targetLayout || desiredOrder.length === 0) continue;
      const existing = new Set(targetLayout.sections);
      const validNext = desiredOrder.filter((s) => existing.has(s));
      const remaining = targetLayout.sections.filter((s) => !validNext.includes(s));
      const merged = [...validNext, ...remaining];
      if (merged.join() !== targetLayout.sections.join()) {
        targetLayout.sections = merged;
        applied.push(`sectionOrder:${pageType}`);
      }
    }
  }
  if (blueprint && applied.includes("heroVariant")) {
    syncHeroVariantOverrideLocal(blueprint);
  }
  return applied;
}
