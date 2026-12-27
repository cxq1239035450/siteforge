/**
 * @file 租户长期偏好记忆（P5）
 * @description 将客户的对话微调与设计台定制区分为“长期偏好”（重建时自动沿用，含区块变体与白名单 CSS 变量）
 * 与“一次性微调”（仅留作记录），存储在 workspaces/<slug>/dossier/preferences.json。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import {
  BlockPresentationSchema,
  TenantPreferencesSchema,
  ThemeOverridesSchema,
  type BlockPresentation,
  type DesignTokens,
  type SiteOptimizeChange,
  type TemplateBlueprint,
  type TenantPreferences,
  type ThemeOverrides,
} from "@siteforge/contracts";
import { syncHeroVariantOverride } from "./web-designer-agent";

const PREFERENCES_FILE = "preferences.json";

const ExtendedLongTermSchema = TenantPreferencesSchema.shape.long_term.removeDefault().extend({
  blockVariants: z.record(z.string().min(1).max(120), BlockPresentationSchema).optional(),
  themeOverrides: ThemeOverridesSchema.optional(),
});

const ExtendedTenantPreferencesSchema = TenantPreferencesSchema.extend({
  long_term: ExtendedLongTermSchema.default({ notes: [] }),
});

export type ExtendedTenantPreferences = z.infer<typeof ExtendedTenantPreferencesSchema>;

function emptyPreferences(): ExtendedTenantPreferences {
  return {
    schema_version: 1,
    updated_at: new Date().toISOString(),
    long_term: { notes: [] },
    one_off: [],
  };
}

/** 读取租户偏好记忆文件（含扩展的 blockVariants 与 themeOverrides）；不存在或损坏时返回空结构。 */
export function readTenantPreferences(dossierDir: string): ExtendedTenantPreferences {
  const file = join(dossierDir, PREFERENCES_FILE);
  if (!existsSync(file)) return emptyPreferences();
  try {
    const parsed = ExtendedTenantPreferencesSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : emptyPreferences();
  } catch {
    return emptyPreferences();
  }
}

/** 将本轮已应用的对话或设计台调整写入偏好记忆；longTerm=true 写入重建沿用项，否则记为一次性修改。 */
export function recordTenantPreference(
  dossierDir: string,
  input: {
    id: string;
    message: string;
    changes: SiteOptimizeChange[];
    longTerm: boolean;
    blockVariants?: Record<string, BlockPresentation>;
    themeOverrides?: ThemeOverrides;
  }
): ExtendedTenantPreferences {
  const current = readTenantPreferences(dossierDir);
  const now = new Date().toISOString();
  current.updated_at = now;

  if (input.longTerm) {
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
    const summary = input.message.trim().slice(0, 200);
    if (summary && !lt.notes.includes(summary)) {
      lt.notes = [...lt.notes, summary].slice(-20);
    }
  } else {
    current.one_off = [
      ...current.one_off,
      {
        id: input.id,
        at: now,
        note: input.message.trim().slice(0, 200),
        fields: input.changes.map((c) => c.field),
      },
    ].slice(-30);
  }

  const parsed = ExtendedTenantPreferencesSchema.parse(current);
  const file = join(dossierDir, PREFERENCES_FILE);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(parsed, null, 2), "utf8");
  return parsed;
}

/** 在新建或重建阶段将租户已确认的长期偏好（含 themeOverrides 与 blockVariants）注入设计令牌与蓝图。 */
export function applyLongTermPreferences(
  dossierDir: string,
  tokens: DesignTokens,
  blueprint?: TemplateBlueprint
): string[] {
  const prefs = readTenantPreferences(dossierDir);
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
  if (blueprint && applied.includes("heroVariant")) {
    syncHeroVariantOverride(blueprint);
  }
  return applied;
}
