/**
 * @file 区块内容覆写与壳体覆写的清洗校验、差量合并与多语种合并工具函数。
 */
import type {
  BlockContentOverride,
  BlockLocalStyle,
  ChromeOverrides,
  HeroSlideOverride,
} from "@siteforge/contracts";
import {
  BLOCK_LOCALIZED_FIELDS,
  BLOCK_SCALAR_FIELDS,
  LOCAL_STYLE_FIELDS,
  SAFE_INTERNAL_HREF_RE,
  SLIDE_LOCALIZED_FIELDS,
  SLIDE_SCALAR_FIELDS,
  VERIFIED_MEDIA_PATH_RE,
} from "./studio-constants";

/** 校验站内安全跳转路径格式（仅允许以 / 或 # 开头的站内路径）。 */
export function isValidInternalHref(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return !trimmed.startsWith("//") && SAFE_INTERNAL_HREF_RE.test(trimmed);
}

/** 清理多语种文案字典中的空白条目，全部为空时返回 undefined。 */
function cleanLocalizedMap(
  map: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!map) return undefined;
  const next: Record<string, string> = {};
  for (const [loc, raw] of Object.entries(map)) {
    const val = raw.trim();
    if (val) next[loc] = val;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 清理受控局部样式，全部为默认值或空时返回 undefined。 */
function cleanLocalStyle(style: BlockLocalStyle | undefined): BlockLocalStyle | undefined {
  if (!style) return undefined;
  const next: BlockLocalStyle = {};
  if (style.paddingScale) next.paddingScale = style.paddingScale;
  if (style.maxWidth) next.maxWidth = style.maxWidth;
  if (style.align) next.align = style.align;
  if (typeof style.overlayOpacity === "number" && Number.isFinite(style.overlayOpacity)) {
    next.overlayOpacity = Math.min(0.85, Math.max(0.25, style.overlayOpacity));
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 清理提交前的单区块覆写映射，移除空字符串与空对象并校验站内链接与媒体白名单。 */
export function sanitizeBlockOverridesForSave(
  overrides: Record<string, BlockContentOverride>
): { data: Record<string, BlockContentOverride>; error?: string } {
  const result: Record<string, BlockContentOverride> = {};

  for (const [key, raw] of Object.entries(overrides)) {
    if (!key.trim() || !raw) continue;
    const next: BlockContentOverride = {};

    for (const field of BLOCK_LOCALIZED_FIELDS) {
      const cleaned = cleanLocalizedMap(raw[field]);
      if (cleaned) next[field] = cleaned;
    }

    for (const field of ["primaryCtaHref", "secondaryCtaHref"] as const) {
      const val = raw[field]?.trim();
      if (val) {
        if (!isValidInternalHref(val)) {
          return {
            data: {},
            error: `区块 ${key} 的站内链接「${val}」无效，仅允许以 / 或 # 开头`,
          };
        }
        next[field] = val;
      }
    }

    if (raw.heroImagePath?.trim()) {
      const imgPath = raw.heroImagePath.trim();
      if (!VERIFIED_MEDIA_PATH_RE.test(imgPath)) {
        return { data: {}, error: `区块 ${key} 的图片路径必须来自已核验 /media/* 资产池` };
      }
      next.heroImagePath = imgPath;
    }

    if (typeof raw.showMetrics === "boolean") next.showMetrics = raw.showMetrics;
    if (typeof raw.showSpotlight === "boolean") next.showSpotlight = raw.showSpotlight;
    if (raw.carouselMode) next.carouselMode = raw.carouselMode;
    if (
      typeof raw.carouselIntervalMs === "number" &&
      Number.isFinite(raw.carouselIntervalMs)
    ) {
      next.carouselIntervalMs = Math.min(
        12000,
        Math.max(4000, Math.round(raw.carouselIntervalMs))
      );
    }
    if (raw.splitRatio) next.splitRatio = raw.splitRatio;

    const cleanedLocal = cleanLocalStyle(raw.localStyle);
    if (cleanedLocal) next.localStyle = cleanedLocal;

    if (raw.slides && raw.slides.length > 0) {
      const cleanedSlides: HeroSlideOverride[] = [];
      for (const slide of raw.slides) {
        if (!slide.slideKey || !/^[a-z0-9-]+$/.test(slide.slideKey)) continue;
        const entry: HeroSlideOverride = { slideKey: slide.slideKey };
        let hasMutation = false;

        if (typeof slide.hidden === "boolean") {
          entry.hidden = slide.hidden;
          hasMutation = true;
        }
        if (typeof slide.order === "number" && Number.isFinite(slide.order)) {
          entry.order = Math.min(10, Math.max(0, Math.round(slide.order)));
          hasMutation = true;
        }
        for (const field of SLIDE_LOCALIZED_FIELDS) {
          const cleaned = cleanLocalizedMap(slide[field]);
          if (cleaned) {
            entry[field] = cleaned;
            hasMutation = true;
          }
        }
        for (const field of ["ctaHref", "secondaryCtaHref"] as const) {
          const val = slide[field]?.trim();
          if (val) {
            if (!isValidInternalHref(val)) {
              return {
                data: {},
                error: `轮播单帧 ${slide.slideKey} 的站内链接「${val}」无效，仅允许以 / 或 # 开头`,
              };
            }
            entry[field] = val;
            hasMutation = true;
          }
        }
        if (slide.imagePath?.trim()) {
          const imgPath = slide.imagePath.trim();
          if (!VERIFIED_MEDIA_PATH_RE.test(imgPath)) {
            return {
              data: {},
              error: `轮播单帧 ${slide.slideKey} 的图片路径必须来自已核验 /media/* 资产池`,
            };
          }
          entry.imagePath = imgPath;
          hasMutation = true;
        }
        if (hasMutation) cleanedSlides.push(entry);
      }
      if (cleanedSlides.length > 0) next.slides = cleanedSlides.slice(0, 6);
    }

    if (Object.keys(next).length > 0) result[key] = next;
  }

  return { data: result };
}

/** 清理提交前的壳体覆写配置，移除空白字段并校验页脚按钮站内链接。 */
export function sanitizeChromeOverridesForSave(
  chrome: ChromeOverrides
): { data: ChromeOverrides; error?: string } {
  const result: ChromeOverrides = {};

  if (chrome.utilityBanner) {
    const src = chrome.utilityBanner;
    const next: NonNullable<ChromeOverrides["utilityBanner"]> = {};
    if (typeof src.enabled === "boolean") next.enabled = src.enabled;
    if (typeof src.showSocials === "boolean") next.showSocials = src.showSocials;
    if (src.tone) next.tone = src.tone;
    const ann = cleanLocalizedMap(src.announcement);
    if (ann) next.announcement = ann;
    if (Object.keys(next).length > 0) result.utilityBanner = next;
  }

  if (chrome.footerCta) {
    const src = chrome.footerCta;
    const next: NonNullable<ChromeOverrides["footerCta"]> = {};
    if (typeof src.enabled === "boolean") next.enabled = src.enabled;
    if (src.tone) next.tone = src.tone;
    for (const field of ["eyebrow", "heading", "subheading", "primaryCtaLabel"] as const) {
      const cleaned = cleanLocalizedMap(src[field]);
      if (cleaned) next[field] = cleaned;
    }
    const href = src.primaryCtaHref?.trim();
    if (href) {
      if (!isValidInternalHref(href)) {
        return { data: {}, error: `页脚 CTA 链接「${href}」无效，仅允许以 / 或 # 开头` };
      }
      next.primaryCtaHref = href;
    }
    if (Object.keys(next).length > 0) result.footerCta = next;
  }

  return { data: result };
}

function mergeLocalizedRecord(
  base?: Record<string, string>,
  extra?: Record<string, string>
): Record<string, string> | undefined {
  if (!base && !extra) return undefined;
  if (!base) return { ...extra };
  if (!extra) return { ...base };
  return { ...base, ...extra };
}

function mergeHeroSlideOverride(
  base: HeroSlideOverride,
  extra: HeroSlideOverride
): HeroSlideOverride {
  const merged: HeroSlideOverride = {
    ...base,
    ...extra,
    slideKey: extra.slideKey || base.slideKey,
  };
  for (const field of SLIDE_LOCALIZED_FIELDS) {
    const combined = mergeLocalizedRecord(base[field], extra[field]);
    if (combined) merged[field] = combined;
    else delete merged[field];
  }
  return merged;
}

function mergeTwoBlockOverrides(
  base: BlockContentOverride | undefined,
  extra: BlockContentOverride | undefined
): BlockContentOverride {
  if (!base) return extra ? structuredClone(extra) : {};
  if (!extra) return structuredClone(base);

  const merged: BlockContentOverride = { ...base, ...extra };
  for (const field of BLOCK_LOCALIZED_FIELDS) {
    const combined = mergeLocalizedRecord(base[field], extra[field]);
    if (combined) merged[field] = combined;
    else delete merged[field];
  }
  if (base.localStyle || extra.localStyle) {
    merged.localStyle = { ...base.localStyle, ...extra.localStyle };
  }
  if (base.slides?.length || extra.slides?.length) {
    const slideMap = new Map<string, HeroSlideOverride>();
    for (const slide of base.slides ?? []) slideMap.set(slide.slideKey, structuredClone(slide));
    for (const slide of extra.slides ?? []) {
      const prev = slideMap.get(slide.slideKey);
      slideMap.set(
        slide.slideKey,
        prev ? mergeHeroSlideOverride(prev, slide) : structuredClone(slide)
      );
    }
    merged.slides = [...slideMap.values()];
  }
  return merged;
}

function isHeroSlideEmpty(slide: HeroSlideOverride): boolean {
  for (const field of SLIDE_SCALAR_FIELDS) {
    if (slide[field] !== undefined) return false;
  }
  for (const field of SLIDE_LOCALIZED_FIELDS) {
    const map = slide[field];
    if (map && Object.keys(map).length > 0) return false;
  }
  return true;
}

function isBlockOverrideEmpty(entry: BlockContentOverride): boolean {
  for (const field of BLOCK_SCALAR_FIELDS) {
    if (entry[field] !== undefined) return false;
  }
  for (const field of BLOCK_LOCALIZED_FIELDS) {
    const map = entry[field];
    if (map && Object.keys(map).length > 0) return false;
  }
  if (entry.localStyle && Object.keys(entry.localStyle).length > 0) return false;
  if (entry.slides && entry.slides.some((s) => !isHeroSlideEmpty(s))) return false;
  return true;
}

/** 按精确变更差量写入目标覆写键，并仅从单语种精确键中移除发生冲突的子字段。 */
export function applyBlockOverrideDelta(
  prev: Record<string, BlockContentOverride>,
  writeKey: string,
  exactKeys: readonly string[],
  mergedBase: BlockContentOverride,
  nextMerged: BlockContentOverride
): Record<string, BlockContentOverride> {
  const updated: Record<string, BlockContentOverride> = { ...prev };
  const targetEntry: BlockContentOverride = prev[writeKey] ? structuredClone(prev[writeKey]) : {};
  const shadowKeys = exactKeys.filter((k) => k !== writeKey && Boolean(prev[k]));
  const shadowCopies: Record<string, BlockContentOverride> = {};
  for (const sk of shadowKeys) shadowCopies[sk] = structuredClone(prev[sk]);

  for (const field of BLOCK_SCALAR_FIELDS) {
    if (mergedBase[field] !== nextMerged[field]) {
      const nextVal = nextMerged[field];
      if (nextVal !== undefined) (targetEntry as Record<string, unknown>)[field] = nextVal;
      else delete (targetEntry as Record<string, unknown>)[field];
      for (const sk of shadowKeys) delete (shadowCopies[sk] as Record<string, unknown>)[field];
    }
  }

  for (const field of BLOCK_LOCALIZED_FIELDS) {
    const oldMap = mergedBase[field];
    const newMap = nextMerged[field];
    for (const loc of new Set([...Object.keys(oldMap ?? {}), ...Object.keys(newMap ?? {})])) {
      if (oldMap?.[loc] !== newMap?.[loc]) {
        const nextVal = newMap?.[loc];
        if (nextVal !== undefined) {
          targetEntry[field] = { ...(targetEntry[field] ?? {}), [loc]: nextVal };
        } else if (targetEntry[field]) {
          delete targetEntry[field][loc];
          if (Object.keys(targetEntry[field]).length === 0) delete targetEntry[field];
        }
        for (const sk of shadowKeys) {
          const shadowMap = shadowCopies[sk][field];
          if (shadowMap && Object.hasOwn(shadowMap, loc)) {
            delete shadowMap[loc];
            if (Object.keys(shadowMap).length === 0) delete shadowCopies[sk][field];
          }
        }
      }
    }
  }

  for (const sf of LOCAL_STYLE_FIELDS) {
    const oldVal = mergedBase.localStyle?.[sf];
    const newVal = nextMerged.localStyle?.[sf];
    if (oldVal !== newVal) {
      if (newVal !== undefined) {
        targetEntry.localStyle = { ...(targetEntry.localStyle ?? {}), [sf]: newVal };
      } else if (targetEntry.localStyle) {
        delete (targetEntry.localStyle as Record<string, unknown>)[sf];
        if (Object.keys(targetEntry.localStyle).length === 0) delete targetEntry.localStyle;
      }
      for (const sk of shadowKeys) {
        const shadowStyle = shadowCopies[sk].localStyle;
        if (shadowStyle && Object.hasOwn(shadowStyle, sf)) {
          delete (shadowStyle as Record<string, unknown>)[sf];
          if (Object.keys(shadowStyle).length === 0) delete shadowCopies[sk].localStyle;
        }
      }
    }
  }

  const oldSlideMap = new Map((mergedBase.slides ?? []).map((s) => [s.slideKey, s]));
  const newSlideMap = new Map((nextMerged.slides ?? []).map((s) => [s.slideKey, s]));
  const ensureTargetSlide = (slideKey: string): HeroSlideOverride => {
    const list = targetEntry.slides ?? [];
    let found = list.find((s) => s.slideKey === slideKey);
    if (!found) {
      found = { slideKey };
      targetEntry.slides = [...list, found];
    }
    return found;
  };

  for (const slideKey of new Set([...oldSlideMap.keys(), ...newSlideMap.keys()])) {
    const oldSlide = oldSlideMap.get(slideKey);
    const newSlide = newSlideMap.get(slideKey);
    for (const sf of SLIDE_SCALAR_FIELDS) {
      if (oldSlide?.[sf] !== newSlide?.[sf]) {
        const nextVal = newSlide?.[sf];
        if (nextVal !== undefined) {
          (ensureTargetSlide(slideKey) as Record<string, unknown>)[sf] = nextVal;
        } else {
          const ts = targetEntry.slides?.find((s) => s.slideKey === slideKey);
          if (ts) delete (ts as Record<string, unknown>)[sf];
        }
        for (const sk of shadowKeys) {
          const ss = shadowCopies[sk].slides?.find((s) => s.slideKey === slideKey);
          if (ss) delete (ss as Record<string, unknown>)[sf];
        }
      }
    }
    for (const lf of SLIDE_LOCALIZED_FIELDS) {
      const oldMap = oldSlide?.[lf];
      const newMap = newSlide?.[lf];
      for (const loc of new Set([...Object.keys(oldMap ?? {}), ...Object.keys(newMap ?? {})])) {
        if (oldMap?.[loc] !== newMap?.[loc]) {
          const nextVal = newMap?.[loc];
          if (nextVal !== undefined) {
            const ts = ensureTargetSlide(slideKey);
            ts[lf] = { ...(ts[lf] ?? {}), [loc]: nextVal };
          } else {
            const ts = targetEntry.slides?.find((s) => s.slideKey === slideKey);
            if (ts?.[lf]) {
              delete ts[lf][loc];
              if (Object.keys(ts[lf]).length === 0) delete ts[lf];
            }
          }
          for (const sk of shadowKeys) {
            const ss = shadowCopies[sk].slides?.find((s) => s.slideKey === slideKey);
            if (ss?.[lf] && Object.hasOwn(ss[lf], loc)) {
              delete ss[lf][loc];
              if (Object.keys(ss[lf]).length === 0) delete ss[lf];
            }
          }
        }
      }
    }
  }

  if (targetEntry.slides) {
    targetEntry.slides = targetEntry.slides.filter((s) => !isHeroSlideEmpty(s));
    if (targetEntry.slides.length === 0) delete targetEntry.slides;
  }
  for (const sk of shadowKeys) {
    const shadow = shadowCopies[sk];
    if (shadow.slides) {
      shadow.slides = shadow.slides.filter((s) => !isHeroSlideEmpty(s));
      if (shadow.slides.length === 0) delete shadow.slides;
    }
    if (isBlockOverrideEmpty(shadow)) delete updated[sk];
    else updated[sk] = shadow;
  }
  if (isBlockOverrideEmpty(targetEntry)) delete updated[writeKey];
  else updated[writeKey] = targetEntry;
  return updated;
}

/** 合并同区块去语种键与精确块 ID 的内容覆写，便于检查器展示当前生效值。 */
export function resolveMergedBlockOverride(
  blockOverrides: Record<string, BlockContentOverride>,
  blockId: string,
  canonicalKey: string,
  legacyBlockId?: string
): BlockContentOverride {
  const byCanonical = canonicalKey !== blockId ? blockOverrides[canonicalKey] : undefined;
  const byLegacy =
    legacyBlockId && legacyBlockId !== blockId && legacyBlockId !== canonicalKey
      ? blockOverrides[legacyBlockId]
      : undefined;
  const byExact = blockOverrides[blockId];
  return mergeTwoBlockOverrides(mergeTwoBlockOverrides(byCanonical, byLegacy), byExact);
}
