/**
 * @file 质量棘轮（Quality Ratchet）与人工复核校准工具（P3）
 * @description 为每个租户持久化各质量维度的“只升不降底线”（quality-ratchet.json），
 * 防止返工或后续优化在提升某一维度时悄悄拉低另一维度；同时计算自动分与人工复核分的校准差距。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HumanReviewRecord } from "@siteforge/contracts";

const RATCHET_FILE = "quality-ratchet.json";

export interface QualityRatchetState {
  schema_version: 1;
  updated_at: string;
  floors: Record<string, number>;
  best_total: number;
}

/** 读取租户已记录的各维度质量底线；新站点尚无底线时返回 null。 */
export function readQualityRatchet(artifactsDir: string): QualityRatchetState | null {
  const file = join(artifactsDir, RATCHET_FILE);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<QualityRatchetState>;
    if (!raw.floors || typeof raw.floors !== "object") return null;
    return {
      schema_version: 1,
      updated_at: String(raw.updated_at ?? ""),
      floors: raw.floors,
      best_total: typeof raw.best_total === "number" ? raw.best_total : 0,
    };
  } catch {
    return null;
  }
}

/**
 * 检验新候选维度分是否触碰棘轮底线（任何维度不得跌破既有底线）。
 * 返回所有退步的维度说明；空数组表示满足质量棘轮要求。
 */
export function checkQualityRatchet(
  candidateDimensions: Record<string, number>,
  baseline: Record<string, number> | null | undefined
): string[] {
  if (!baseline) return [];
  const regressions: string[] = [];
  for (const [dim, floor] of Object.entries(baseline)) {
    const actual = candidateDimensions[dim];
    if (typeof actual === "number" && actual < floor) {
      regressions.push(`${dim}: ${actual} < 底线 ${floor}`);
    }
  }
  return regressions;
}

/** 更新租户质量棘轮底线：各维度取历史最高分，只升不降。 */
export function updateQualityRatchet(
  artifactsDir: string,
  dimensionScores: Record<string, number>,
  totalScore: number
): QualityRatchetState {
  const previous = readQualityRatchet(artifactsDir);
  const floors: Record<string, number> = { ...(previous?.floors ?? {}) };
  for (const [dim, score] of Object.entries(dimensionScores)) {
    floors[dim] = Math.max(floors[dim] ?? 0, score);
  }
  const next: QualityRatchetState = {
    schema_version: 1,
    updated_at: new Date().toISOString(),
    floors,
    best_total: Math.max(previous?.best_total ?? 0, totalScore),
  };
  mkdirSync(artifactsDir, { recursive: true });
  writeFileSync(join(artifactsDir, RATCHET_FILE), JSON.stringify(next, null, 2), "utf8");
  return next;
}

/** 计算自动质量分与人工复核分的校准差距，用于追踪评分规则失真。 */
export function computeCalibrationGap(autoScore: number, human: HumanReviewRecord) {
  const delta = Number((autoScore - human.score).toFixed(1));
  return {
    auto_score: autoScore,
    human_score: human.score,
    delta,
    within_tolerance: Math.abs(delta) <= 5,
    unmatched_human_issues: human.issues,
  };
}
