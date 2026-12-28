/**
 * @file 质量棘轮（Quality Ratchet）与人工复核校准工具（P3）
 * @description 为每个租户持久化各质量维度的“只升不降底线”（quality-ratchet.json），
 * 防止返工或后续优化在提升某一维度时悄悄拉低另一维度；同时计算自动分与人工复核分的校准差距。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CalibrationGapReportSchema,
  type CalibrationDimensionGap,
  type CalibrationGapReport,
  type HumanReviewRecord,
} from "@siteforge/contracts";

const RATCHET_FILE = "quality-ratchet.json";
const CALIBRATION_TOLERANCE = 5;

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

/** 计算自动质量分与人工复核分的校准差距，并为任何 |auto - human| > 5 的维度输出规则补强清单。 */
export function computeCalibrationGap(
  autoScore: number,
  human: HumanReviewRecord,
  autoDimensions?: Record<string, number>
): CalibrationGapReport {
  const delta = Number((autoScore - human.score).toFixed(1));
  const absGap = Number(Math.abs(delta).toFixed(1));
  const dimensionGaps: CalibrationDimensionGap[] = [];
  const ruleHardeningItems: string[] = [];

  if (human.dimension_scores && autoDimensions) {
    for (const [dim, humanDimScore] of Object.entries(human.dimension_scores)) {
      const rawAuto = autoDimensions[dim];
      if (typeof rawAuto !== "number") continue;
      // 兼容 20 分制分维与 100 分制人工打分：仅当自动分为 0..20 且人工分 > 20 时按 5 倍对齐至 100 分制
      const comparableAuto =
        dim !== "templateFeel" && rawAuto <= 20 && humanDimScore > 20
          ? Number((rawAuto * 5).toFixed(1))
          : Number(rawAuto.toFixed(1));
      const dimDelta = Number((comparableAuto - humanDimScore).toFixed(1));
      const needsHardening = Math.abs(dimDelta) > CALIBRATION_TOLERANCE;
      const direction = dimDelta > 0 ? "自动偏高" : "自动偏低";
      const suggestedRule = needsHardening
        ? `维度「${dim}」${direction} ${Math.abs(dimDelta)} 分（自动 ${comparableAuto} vs 人工 ${humanDimScore}），需补强对应扣分规则与门禁校验`
        : `维度「${dim}」差距 ${Math.abs(dimDelta)} 分，处于 ±${CALIBRATION_TOLERANCE} 分校准容差内`;
      dimensionGaps.push({
        dimension: dim,
        auto_score: comparableAuto,
        human_score: humanDimScore,
        delta: dimDelta,
        needs_hardening: needsHardening,
        suggested_rule: suggestedRule,
      });
      if (needsHardening) {
        ruleHardeningItems.push(suggestedRule);
      }
    }
  }

  if (absGap > CALIBRATION_TOLERANCE && ruleHardeningItems.length === 0) {
    const direction = delta > 0 ? "自动总分虚高" : "自动总分偏低";
    ruleHardeningItems.push(
      `${direction} ${absGap} 分（自动 ${autoScore} vs 人工 ${human.score}），需对照人工问题清单补强评分扣分项`
    );
  }

  return CalibrationGapReportSchema.parse({
    auto_score: autoScore,
    human_score: human.score,
    delta,
    abs_gap: absGap,
    within_tolerance: absGap <= CALIBRATION_TOLERANCE,
    dimension_gaps: dimensionGaps,
    rule_hardening_items: ruleHardeningItems,
    unmatched_human_issues: human.issues,
  });
}
