/** 可视化选区三层目标粒度：壳体、区块与高价值子单元。 */
export type StudioTargetKind = "chrome" | "block" | "subitem";

export interface StudioTargetInput {
  kind: StudioTargetKind;
  targetId: string;
  blockId?: string;
  canonicalKey?: string;
  targetType: string;
  label: string;
  parentTargetId?: string;
  slotName?: string;
  slideId?: string;
  slideKey?: string;
  variant?: string;
}

/** 公开站与独立导出站共用的冻结空属性表，确保非预览态零 DOM 污染。 */
export const EMPTY_TARGET_ATTRS: Readonly<Record<string, string>> = Object.freeze({});

const FALLBACK_LOCALE_CODES = [
  "zh-CN",
  "zh-TW",
  "pt-BR",
  "en",
  "zh",
  "vi",
  "ja",
  "ko",
  "de",
  "fr",
  "es",
  "pt",
  "ru",
  "ar",
  "th",
] as const;

/** 从单个路径段中确定性剥离语种段，避免跨语种覆写出现键碰撞。 */
function stripLocaleFromSegment(segment: string, locale?: string): string {
  if (
    !segment ||
    segment.startsWith("chrome:") ||
    segment.startsWith("slots.") ||
    segment === "slides" ||
    segment === "items"
  ) {
    return segment;
  }

  const normalizedLocale = locale?.trim();
  if (normalizedLocale) {
    const innerMarker = `-${normalizedLocale}-`;
    const innerIndex = segment.lastIndexOf(innerMarker);
    if (innerIndex !== -1) {
      return `${segment.slice(0, innerIndex)}-${segment.slice(innerIndex + innerMarker.length)}`;
    }
    const suffixMarker = `-${normalizedLocale}`;
    if (segment.endsWith(suffixMarker) && segment.length > suffixMarker.length) {
      return segment.slice(0, -suffixMarker.length);
    }
    const prefixMarker = `${normalizedLocale}-`;
    if (segment.startsWith(prefixMarker) && segment.length > prefixMarker.length) {
      return segment.slice(prefixMarker.length);
    }
    return segment;
  }

  let bestIndex = -1;
  let bestLength = 0;
  for (const code of FALLBACK_LOCALE_CODES) {
    const marker = `-${code}-`;
    const idx = segment.lastIndexOf(marker);
    if (idx > bestIndex || (idx === bestIndex && idx !== -1 && code.length > bestLength)) {
      bestIndex = idx;
      bestLength = code.length;
    }
  }
  if (bestIndex !== -1) {
    return `${segment.slice(0, bestIndex)}-${segment.slice(bestIndex + bestLength + 2)}`;
  }

  for (const code of FALLBACK_LOCALE_CODES) {
    const suffix = `-${code}`;
    if (segment.endsWith(suffix) && segment.length > suffix.length) {
      return segment.slice(0, -suffix.length);
    }
  }

  return segment;
}

/** 根据区块或复合路径 ID 派生语种无关的稳定实例键，支持多语种同步覆写与无碰撞定位。 */
export function deriveCanonicalBlockKey(blockId: string, locale?: string): string {
  const trimmed = blockId.trim();
  if (!trimmed || trimmed.startsWith("chrome:")) return trimmed;
  if (!trimmed.includes("/")) {
    return stripLocaleFromSegment(trimmed, locale);
  }
  return trimmed
    .split("/")
    .map((segment) => stripLocaleFromSegment(segment, locale))
    .join("/");
}

/** 根据轮播帧 ID 派生语种无关的稳定 slideKey（如 home-en-slide-factory -> slide-factory）。 */
export function deriveCanonicalSlideKey(slideId: string, locale?: string): string {
  const trimmed = slideId.trim();
  if (!trimmed) return trimmed;
  const slideIdx = trimmed.lastIndexOf("slide-");
  if (slideIdx !== -1 && (slideIdx === 0 || trimmed[slideIdx - 1] === "-")) {
    return trimmed.slice(slideIdx);
  }
  return deriveCanonicalBlockKey(trimmed, locale);
}

/** 仅在鉴权预览设计台模式输出三层选区标记属性；公开站与独立导出站恒定返回冻结空对象。 */
export function sfTarget(
  enabled: boolean,
  input: StudioTargetInput
): Record<string, string> {
  if (!enabled) {
    return EMPTY_TARGET_ATTRS as Record<string, string>;
  }

  const canonicalKey = input.canonicalKey?.trim() || deriveCanonicalBlockKey(input.targetId);
  const attrs: Record<string, string> = {
    "data-sf-target": input.targetId,
    "data-sf-canonical-key": canonicalKey,
    "data-sf-target-kind": input.kind,
    "data-sf-target-type": input.targetType,
    "data-sf-target-label": input.label,
  };

  if (input.parentTargetId) {
    attrs["data-sf-target-parent"] = input.parentTargetId;
  }
  if (input.slotName) {
    attrs["data-sf-slot"] = input.slotName;
  }
  if (input.slideId) {
    attrs["data-sf-slide-id"] = input.slideId;
  }
  if (input.slideKey) {
    attrs["data-sf-slide-key"] = input.slideKey;
  }
  if (input.kind === "block") {
    attrs["data-sf-block-id"] = input.blockId ?? input.targetId;
    attrs["data-sf-block-type"] = input.targetType;
    if (input.variant) {
      attrs["data-sf-variant"] = input.variant;
    }
  }

  return attrs;
}

/** 仅在预览设计台模式标注可穿透选区浮层的交互控件，非预览态返回冻结空对象。 */
export function sfInteractiveControl(enabled: boolean): Record<string, string> {
  if (!enabled) {
    return EMPTY_TARGET_ATTRS as Record<string, string>;
  }
  return { "data-sf-interactive-control": "true" };
}
