import { z } from "zod";

/** 媒体素材来源分类（与 usage 相互独立，决定是否计入核验实拍证据）。 */
export const MediaProvenanceEnum = z.enum([
  "original",
  "derived-faithful",
  "generated",
  "composite",
  "legacy-verified",
  "unknown",
]);
export type MediaProvenance = z.infer<typeof MediaProvenanceEnum>;

/** 媒体素材业务用途分类（与 provenance 相互独立）。 */
export const MediaUsageEnum = z.enum([
  "product-evidence",
  "company-evidence",
  "case-evidence",
  "illustration",
  "decoration",
]);
export type MediaUsage = z.infer<typeof MediaUsageEnum>;

/** 媒体主体归一化边界框（0..1 区间），用于扩展 MediaAsset.focalPoint 以支持主体安全裁切。 */
export const MediaSubjectBBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().gt(0).max(1),
  height: z.number().gt(0).max(1),
});
export type MediaSubjectBBox = z.infer<typeof MediaSubjectBBoxSchema>;

/** 媒体像素画幅朝向枚举。 */
export const MediaOrientationEnum = z.enum(["landscape", "portrait", "square"]);
export type MediaOrientation = z.infer<typeof MediaOrientationEnum>;

/** 媒体资产使用权限分类枚举。 */
export const MediaRightsEnum = z.enum([
  "verified-client",
  "generated",
  "restricted",
  "unknown",
]);
export type MediaRights = z.infer<typeof MediaRightsEnum>;

/** 图片可用留白方向枚举，用于文字叠加避让判定。 */
export const MediaWhitespaceSideEnum = z.enum([
  "left",
  "right",
  "top",
  "bottom",
  "none",
]);
export type MediaWhitespaceSide = z.infer<typeof MediaWhitespaceSideEnum>;

/** 单张素材的结构化视觉理解缓存记录（按原图哈希 + 分析版本复用）。 */
export const MediaVisualAnalysisSchema = z.object({
  subject: z.string().min(1),
  background: z.string().min(1),
  readableText: z.boolean(),
  whitespaceSide: MediaWhitespaceSideEnum.optional(),
  suitableSlots: z.array(z.string().min(1)),
  analysisVersion: z.string().min(1),
});
export type MediaVisualAnalysis = z.infer<typeof MediaVisualAnalysisSchema>;

/** 素材清单（media-inventory.json）中的单条只读素材盘点记录。 */
export const MediaInventoryItemSchema = z.object({
  assetId: z.string().min(1),
  path: z.string().min(1),
  sha256: z.string().min(1),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  hasAlpha: z.boolean(),
  sharpnessScore: z.number().min(0).max(1),
  orientation: MediaOrientationEnum,
  duplicateGroupId: z.string().min(1),
  provenance: MediaProvenanceEnum,
  usage: MediaUsageEnum,
  sku: z.string().min(1).optional(),
  sourcePage: z.string().min(1).optional(),
  rights: MediaRightsEnum,
  focalPoint: z.string().trim().min(1).max(40).optional(),
  subjectBBox: MediaSubjectBBoxSchema.optional(),
  visualAnalysis: MediaVisualAnalysisSchema.optional(),
  localizedAlt: z.record(z.string(), z.string()),
});
export type MediaInventoryItem = z.infer<typeof MediaInventoryItemSchema>;

/** AGT-03 Pass 1 产出的只读素材盘点清单契约（media-inventory.json）。 */
export const MediaInventorySchema = z.object({
  schema_version: z.literal(1),
  tenant_id: z.string().min(1),
  generated_at: z.string().min(1),
  items: z.array(MediaInventoryItemSchema),
});
export type MediaInventory = z.infer<typeof MediaInventorySchema>;

/** 页面图片槽位的六类只读处置动作枚举。 */
export const MediaSlotActionEnum = z.enum([
  "reuse",
  "derive",
  "generate-illustration",
  "adjust-layout",
  "request-reshoot",
  "no-image",
]);
export type MediaSlotAction = z.infer<typeof MediaSlotActionEnum>;

/** 图片槽位所要求的证据等级枚举。 */
export const MediaSlotEvidenceEnum = z.enum([
  "verified-product",
  "verified-company",
  "verified-case",
  "illustration",
  "decoration",
  "none",
]);
export type MediaSlotEvidence = z.infer<typeof MediaSlotEvidenceEnum>;

/** 图片槽位无法直接满幅裁切或素材缺失时的受控降级策略枚举。 */
export const MediaSlotFallbackEnum = z.enum([
  "split-layout",
  "fit-contain",
  "no-image",
  "reshoot-checklist",
]);
export type MediaSlotFallback = z.infer<typeof MediaSlotFallbackEnum>;

/** 槽位视口文字安全区位置枚举。 */
export const MediaSlotTextSafeAreaEnum = z.enum([
  "left",
  "right",
  "top",
  "bottom",
  "outside",
  "none",
]);
export type MediaSlotTextSafeArea = z.infer<typeof MediaSlotTextSafeAreaEnum>;

/** 单个视口（桌面端/移动端）的画幅比例与文字安全区要求。 */
export const MediaSlotViewportSpecSchema = z.object({
  ratio: z.string().min(1),
  textSafeArea: MediaSlotTextSafeAreaEnum,
});
export type MediaSlotViewportSpec = z.infer<typeof MediaSlotViewportSpecSchema>;

/** 缺失必要真实实拍证据时输出的客户补拍规格要求。 */
export const MediaReshootSpecSchema = z.object({
  sku: z.string().min(1).optional(),
  angle: z.string().min(1),
  minWidth: z.number().int().positive(),
  minHeight: z.number().int().positive(),
});
export type MediaReshootSpec = z.infer<typeof MediaReshootSpecSchema>;

/** 单个编译后图片槽位的只读用图决策条目。 */
export const MediaPlanSlotSchema = z.object({
  page: z.string().min(1),
  route: z.string().min(1),
  blockId: z.string().min(1),
  itemKey: z.string().min(1).optional(),
  slot: z.string().min(1),
  purpose: z.string().min(1),
  evidence: MediaSlotEvidenceEnum,
  required: z.boolean(),
  sourceAssetId: z.string().min(1).optional(),
  desktop: MediaSlotViewportSpecSchema,
  mobile: MediaSlotViewportSpecSchema,
  action: MediaSlotActionEnum,
  allowedEdits: z.array(z.string().min(1)),
  fallback: MediaSlotFallbackEnum,
  reviewChecks: z.array(z.string().min(1)),
  reason: z.string().min(1),
  reshootSpec: MediaReshootSpecSchema.optional(),
});
export type MediaPlanSlot = z.infer<typeof MediaPlanSlotSchema>;

/** 用图清单汇总统计（含 100% 覆盖率与动作分布）。 */
export const MediaPlanSummarySchema = z.object({
  totalSlots: z.number().int().nonnegative(),
  decidedSlots: z.number().int().nonnegative(),
  coverageRate: z.number().min(0).max(1),
  byAction: z.record(z.string(), z.number().int().nonnegative()),
  reshootCount: z.number().int().nonnegative(),
});
export type MediaPlanSummary = z.infer<typeof MediaPlanSummarySchema>;

/** AGT-03 Pass 2 产出的只读用图清单契约（media-plan.json）。 */
export const MediaPlanSchema = z.object({
  schema_version: z.literal(1),
  tenant_id: z.string().min(1),
  generated_at: z.string().min(1),
  slots: z.array(MediaPlanSlotSchema),
  summary: MediaPlanSummarySchema,
});
export type MediaPlan = z.infer<typeof MediaPlanSchema>;

/** 本地处理或受控服务产出的单尺寸派生图变体元数据。 */
export const MediaBindingVariantSchema = z.object({
  src: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.string().min(1),
  hash: z.string().min(1),
});
export type MediaBindingVariant = z.infer<typeof MediaBindingVariantSchema>;

/** 前台图片无法满幅裁切时的布局降级方式（完整适配或图文上下排布）。 */
export const MediaBindingLayoutFallbackEnum = z.enum(["fit", "stack"]);
export type MediaBindingLayoutFallback = z.infer<
  typeof MediaBindingLayoutFallbackEnum
>;

/** 单个图片槽位的最终实际绑定记录（media-bindings.json 条目）。 */
export const MediaBindingEntrySchema = z.object({
  slotKey: z.string().min(1),
  page: z.string().min(1),
  route: z.string().min(1),
  blockId: z.string().min(1),
  itemKey: z.string().min(1).optional(),
  slot: z.string().min(1),
  action: MediaSlotActionEnum,
  sourceAssetId: z.string().min(1).optional(),
  sourceHash: z.string().min(1).optional(),
  provenance: MediaProvenanceEnum,
  usage: MediaUsageEnum,
  isIllustration: z.boolean(),
  altByLocale: z.record(z.string(), z.string()),
  desktop: MediaBindingVariantSchema.optional(),
  mobile: MediaBindingVariantSchema.optional(),
  thumbnail: MediaBindingVariantSchema.optional(),
  layoutFallback: MediaBindingLayoutFallbackEnum.optional(),
  steps: z.array(z.string()),
  costUsd: z.number().nonnegative(),
  fallbackReason: z.string().min(1).optional(),
});
export type MediaBindingEntry = z.infer<typeof MediaBindingEntrySchema>;

/** AGT-03 执行后落盘的图片绑定结果契约（media-bindings.json）。 */
export const MediaBindingsSchema = z.object({
  schema_version: z.literal(1),
  tenant_id: z.string().min(1),
  build_run_id: z.string().min(1).optional(),
  generated_at: z.string().min(1),
  total_cost_usd: z.number().nonnegative(),
  bindings: z.array(MediaBindingEntrySchema),
});
export type MediaBindings = z.infer<typeof MediaBindingsSchema>;

/** 生成稳定的图片槽位唯一键（route::blockId[::itemKey]::slot），供 WP-09/10/11 跨阶段精确绑定。 */
export function buildMediaSlotKey(input: {
  route: string;
  blockId: string;
  itemKey?: string;
  slot: string;
}): string {
  return input.itemKey
    ? `${input.route}::${input.blockId}::${input.itemKey}::${input.slot}`
    : `${input.route}::${input.blockId}::${input.slot}`;
}
