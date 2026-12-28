import { BLOCK_REGISTRY_SCHEMAS, type BlockInstance } from "@siteforge/blocks";
import {
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  type BlockContentOverride,
  type BlockLocalStyle,
  type ChromeOverrides,
  type CompiledBlock,
  type CompiledPage,
  type EnterpriseDossier,
  type FooterCtaOverride,
  type HeroSlideOverride,
  type LocalizedDisplayCopy,
  type MediaAsset,
  type TemplateBlueprint,
  type UtilityBannerOverride,
} from "@siteforge/contracts";
import { pickLocalized } from "./shared";

export interface BlockMediaImage {
  src: string;
  alt: string;
  width: number;
  height: number;
  mediaRole?: MediaAsset["mediaRole"];
  focalPoint?: string;
}

export interface BlockSlotContext {
  parentBlockId: string;
  slotName: string;
}

interface CompiledHeroSlide {
  id: string;
  slideKey?: string;
  eyebrow?: string;
  headline: string;
  subheadline?: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  image?: BlockMediaImage;
}

const SUBHEADING_BLOCK_TYPES = new Set([
  "CategoryMatrixBlock",
  "ProductShowcaseGridBlock",
  "BrandLogoWallBlock",
  "ProcessTimelineBlock",
  "RfqInquiryFormBlock",
  "CaseStudiesBlock",
  "ResourceDownloadsBlock",
  "TestimonialsBlock",
  "SplitLayoutBlock",
  "BentoGridBlock",
]);

const INTRO_BLOCK_TYPES = new Set([
  "FeatureHighlightsBlock",
  "TopicIndexBlock",
]);

/** 仅按当前页面语种提取覆写文案，避免单语局部修改误跨语种串字。 */
function pickOverrideCopy(
  map: LocalizedDisplayCopy | undefined,
  locale: string
): string | undefined {
  if (!map) return undefined;
  const direct = map[locale]?.trim();
  if (direct) return direct;
  const baseLocale = locale.split("-")[0];
  if (baseLocale && baseLocale !== locale) {
    const base = map[baseLocale]?.trim();
    if (base) return base;
  }
  return undefined;
}

/** 清理多语种展示文案字典中的空白条目，无有效文案时返回 undefined。 */
function cleanLocalizedCopy(
  map: LocalizedDisplayCopy | undefined
): LocalizedDisplayCopy | undefined {
  if (!map) return undefined;
  const cleaned: LocalizedDisplayCopy = {};
  for (const [lang, text] of Object.entries(map)) {
    const trimmed = text.trim();
    if (trimmed) cleaned[lang] = trimmed;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

/** 合并两份多语种展示文案，高优先级条目覆盖同语种文案。 */
function mergeLocalizedCopy(
  base: LocalizedDisplayCopy | undefined,
  top: LocalizedDisplayCopy | undefined
): LocalizedDisplayCopy | undefined {
  if (!base && !top) return undefined;
  const merged = cleanLocalizedCopy({ ...(base ?? {}), ...(top ?? {}) });
  return merged;
}

/** 清洗受控局部样式对象，仅保留已定义的白名单属性。 */
function cleanLocalStyle(
  style: BlockLocalStyle | undefined
): BlockLocalStyle | undefined {
  if (!style) return undefined;
  const next: BlockLocalStyle = {};
  if (style.paddingScale !== undefined) next.paddingScale = style.paddingScale;
  if (style.maxWidth !== undefined) next.maxWidth = style.maxWidth;
  if (style.align !== undefined) next.align = style.align;
  if (style.overlayOpacity !== undefined) next.overlayOpacity = style.overlayOpacity;
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 合并两份单帧轮播覆写，精确区块覆写优先于跨语种 canonical 覆写。 */
function mergeSlideOverride(
  base: HeroSlideOverride,
  top: HeroSlideOverride
): HeroSlideOverride {
  const eyebrow = mergeLocalizedCopy(base.eyebrow, top.eyebrow);
  const headline = mergeLocalizedCopy(base.headline, top.headline);
  const subheadline = mergeLocalizedCopy(base.subheadline, top.subheadline);
  const ctaLabel = mergeLocalizedCopy(base.ctaLabel, top.ctaLabel);
  const secondaryCtaLabel = mergeLocalizedCopy(
    base.secondaryCtaLabel,
    top.secondaryCtaLabel
  );
  return {
    slideKey: top.slideKey || base.slideKey,
    ...(top.hidden !== undefined
      ? { hidden: top.hidden }
      : base.hidden !== undefined
        ? { hidden: base.hidden }
        : {}),
    ...(top.order !== undefined
      ? { order: top.order }
      : base.order !== undefined
        ? { order: base.order }
        : {}),
    ...(eyebrow ? { eyebrow } : {}),
    ...(headline ? { headline } : {}),
    ...(subheadline ? { subheadline } : {}),
    ...(ctaLabel ? { ctaLabel } : {}),
    ...(top.ctaHref !== undefined
      ? { ctaHref: top.ctaHref }
      : base.ctaHref !== undefined
        ? { ctaHref: base.ctaHref }
        : {}),
    ...(secondaryCtaLabel ? { secondaryCtaLabel } : {}),
    ...(top.secondaryCtaHref !== undefined
      ? { secondaryCtaHref: top.secondaryCtaHref }
      : base.secondaryCtaHref !== undefined
        ? { secondaryCtaHref: base.secondaryCtaHref }
        : {}),
    ...(top.imagePath !== undefined
      ? { imagePath: top.imagePath }
      : base.imagePath !== undefined
        ? { imagePath: base.imagePath }
        : {}),
  };
}

/** 按语种无关 slideKey 合并两份轮播单帧覆写数组。 */
function mergeSlideOverrideLists(
  baseSlides: HeroSlideOverride[] | undefined,
  topSlides: HeroSlideOverride[] | undefined,
  locale: string
): HeroSlideOverride[] | undefined {
  if (!baseSlides?.length && !topSlides?.length) return undefined;
  const result: HeroSlideOverride[] = [];
  const indexByKey = new Map<string, number>();

  const upsert = (item: HeroSlideOverride) => {
    const normalizedKey = deriveCanonicalSlideKey(item.slideKey, locale);
    const existingIdx =
      indexByKey.get(item.slideKey) ?? indexByKey.get(normalizedKey);
    if (existingIdx !== undefined) {
      result[existingIdx] = mergeSlideOverride(result[existingIdx], item);
    } else {
      const idx = result.length;
      result.push({ ...item });
      indexByKey.set(item.slideKey, idx);
      indexByKey.set(normalizedKey, idx);
    }
  };

  for (const item of baseSlides ?? []) upsert(item);
  for (const item of topSlides ?? []) upsert(item);
  return result.length > 0 ? result : undefined;
}

/** 将低优先级覆写与高优先级覆写合并为单一生效覆写，高优先级字段覆盖低优先级。 */
function mergeBlockContentOverrides(
  base: BlockContentOverride,
  top: BlockContentOverride,
  locale: string
): BlockContentOverride {
  const eyebrow = mergeLocalizedCopy(base.eyebrow, top.eyebrow);
  const badge = mergeLocalizedCopy(base.badge, top.badge);
  const headline = mergeLocalizedCopy(base.headline, top.headline);
  const subheadline = mergeLocalizedCopy(base.subheadline, top.subheadline);
  const primaryCtaLabel = mergeLocalizedCopy(
    base.primaryCtaLabel,
    top.primaryCtaLabel
  );
  const secondaryCtaLabel = mergeLocalizedCopy(
    base.secondaryCtaLabel,
    top.secondaryCtaLabel
  );
  const localStyle = cleanLocalStyle({
    ...(base.localStyle ?? {}),
    ...(top.localStyle ?? {}),
  });
  const slides = mergeSlideOverrideLists(base.slides, top.slides, locale);

  return {
    ...(eyebrow ? { eyebrow } : {}),
    ...(badge ? { badge } : {}),
    ...(headline ? { headline } : {}),
    ...(subheadline ? { subheadline } : {}),
    ...(primaryCtaLabel ? { primaryCtaLabel } : {}),
    ...(top.primaryCtaHref !== undefined
      ? { primaryCtaHref: top.primaryCtaHref }
      : base.primaryCtaHref !== undefined
        ? { primaryCtaHref: base.primaryCtaHref }
        : {}),
    ...(secondaryCtaLabel ? { secondaryCtaLabel } : {}),
    ...(top.secondaryCtaHref !== undefined
      ? { secondaryCtaHref: top.secondaryCtaHref }
      : base.secondaryCtaHref !== undefined
        ? { secondaryCtaHref: base.secondaryCtaHref }
        : {}),
    ...(top.heroImagePath !== undefined
      ? { heroImagePath: top.heroImagePath }
      : base.heroImagePath !== undefined
        ? { heroImagePath: base.heroImagePath }
        : {}),
    ...(top.showMetrics !== undefined
      ? { showMetrics: top.showMetrics }
      : base.showMetrics !== undefined
        ? { showMetrics: base.showMetrics }
        : {}),
    ...(top.showSpotlight !== undefined
      ? { showSpotlight: top.showSpotlight }
      : base.showSpotlight !== undefined
        ? { showSpotlight: base.showSpotlight }
        : {}),
    ...(top.carouselMode !== undefined
      ? { carouselMode: top.carouselMode }
      : base.carouselMode !== undefined
        ? { carouselMode: base.carouselMode }
        : {}),
    ...(top.carouselIntervalMs !== undefined
      ? { carouselIntervalMs: top.carouselIntervalMs }
      : base.carouselIntervalMs !== undefined
        ? { carouselIntervalMs: base.carouselIntervalMs }
        : {}),
    ...(top.splitRatio !== undefined
      ? { splitRatio: top.splitRatio }
      : base.splitRatio !== undefined
        ? { splitRatio: base.splitRatio }
        : {}),
    ...(localStyle ? { localStyle } : {}),
    ...(slides ? { slides } : {}),
  };
}

/** 按精确 blockId 优先于去语种 canonicalKey（以及嵌套槽位路径）合并解析单区块覆写。 */
export function resolveBlockOverride(
  block: Pick<BlockInstance, "blockId" | "canonicalKey">,
  locale: string,
  overrides?: Record<string, BlockContentOverride>,
  slotContext?: BlockSlotContext
): BlockContentOverride | undefined {
  if (!overrides) return undefined;

  const ownCanonicalKey =
    block.canonicalKey ?? deriveCanonicalBlockKey(block.blockId, locale);
  const candidateKeys: string[] = [];
  const addKey = (key: string | undefined) => {
    if (key && !candidateKeys.includes(key)) {
      candidateKeys.push(key);
    }
  };

  // 低优先级到高优先级依次收集：ownCanonical -> exact blockId -> scopedCanonical -> scopedExact
  addKey(ownCanonicalKey);
  addKey(block.blockId);
  if (slotContext) {
    const scopedId = `${slotContext.parentBlockId}/slots.${slotContext.slotName}/${block.blockId}`;
    const scopedCanonical = deriveCanonicalBlockKey(scopedId, locale);
    addKey(scopedCanonical);
    addKey(scopedId);
  }

  let merged: BlockContentOverride | undefined;
  for (const key of candidateKeys) {
    const hit = overrides[key];
    if (!hit) continue;
    merged = merged ? mergeBlockContentOverrides(merged, hit, locale) : hit;
  }
  return merged;
}

/** 从企业档案汇总已核验媒体元数据索引，供换图覆写复用真实宽高与多语种 alt。 */
export function buildDossierMediaLookup(
  dossier: EnterpriseDossier,
  locale: string,
  fallbackAlt: string
): Map<string, BlockMediaImage> {
  const lookup = new Map<string, BlockMediaImage>();
  const register = (asset: MediaAsset | undefined, altFallback: string) => {
    if (!asset || !asset.path.startsWith("/")) return;
    if (lookup.has(asset.path)) return;
    lookup.set(asset.path, {
      src: asset.path,
      alt: pickLocalized(asset.alt, locale, altFallback),
      width: asset.width,
      height: asset.height,
      ...(asset.mediaRole ? { mediaRole: asset.mediaRole } : {}),
      ...(asset.focalPoint ? { focalPoint: asset.focalPoint } : {}),
    });
  };

  register(dossier.heroMedia, fallbackAlt);
  for (const media of dossier.factoryMedia ?? []) {
    register(media, fallbackAlt);
  }
  for (const product of dossier.products) {
    const productAlt = pickLocalized(product.names, locale, product.slug);
    for (const media of product.mediaAssets) {
      register(media, productAlt);
    }
  }
  for (const study of dossier.caseStudies ?? []) {
    register(study.image, pickLocalized(study.title, locale, fallbackAlt));
  }
  for (const story of dossier.stories ?? []) {
    register(story.image, pickLocalized(story.title, locale, fallbackAlt));
  }

  return lookup;
}

/** 校验并构造通过 BlockMediaImageSchema 契约的替换图片对象。 */
function resolveOverrideImage(
  imagePath: string,
  existing: BlockMediaImage | undefined,
  fallbackAlt: string,
  mediaByPath?: ReadonlyMap<string, BlockMediaImage>
): BlockMediaImage {
  const catalogHit = mediaByPath?.get(imagePath);
  if (catalogHit) {
    return { ...catalogHit };
  }
  const sameSrc = existing?.src === imagePath;
  return {
    src: imagePath,
    alt: (sameSrc ? existing?.alt : undefined) || fallbackAlt || existing?.alt || "Site media",
    width: sameSrc && existing?.width ? existing.width : 1200,
    height: sameSrc && existing?.height ? existing.height : 800,
    ...(sameSrc && existing?.mediaRole ? { mediaRole: existing.mediaRole } : {}),
    ...(sameSrc && existing?.focalPoint ? { focalPoint: existing.focalPoint } : {}),
  };
}

/** 安全读取区块已有图片属性，确保返回完整结构或 undefined。 */
function readBlockMediaImage(value: unknown): BlockMediaImage | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (
    typeof record.src !== "string" ||
    typeof record.alt !== "string" ||
    typeof record.width !== "number" ||
    typeof record.height !== "number"
  ) {
    return undefined;
  }
  return {
    src: record.src,
    alt: record.alt,
    width: record.width,
    height: record.height,
    ...(typeof record.mediaRole === "string"
      ? { mediaRole: record.mediaRole as BlockMediaImage["mediaRole"] }
      : {}),
    ...(typeof record.focalPoint === "string"
      ? { focalPoint: record.focalPoint }
      : {}),
  };
}

/** 安全读取 HeroMetricsBlock 现有轮播帧数组并转为浅拷贝列表。 */
function readCompiledSlides(value: unknown): CompiledHeroSlide[] {
  if (!Array.isArray(value)) return [];
  const slides: CompiledHeroSlide[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (
      typeof item.id !== "string" ||
      typeof item.headline !== "string" ||
      typeof item.ctaLabel !== "string" ||
      typeof item.ctaHref !== "string"
    ) {
      continue;
    }
    const image = readBlockMediaImage(item.image);
    slides.push({
      id: item.id,
      ...(typeof item.slideKey === "string" ? { slideKey: item.slideKey } : {}),
      ...(typeof item.eyebrow === "string" ? { eyebrow: item.eyebrow } : {}),
      headline: item.headline,
      ...(typeof item.subheadline === "string"
        ? { subheadline: item.subheadline }
        : {}),
      ctaLabel: item.ctaLabel,
      ctaHref: item.ctaHref,
      ...(typeof item.secondaryCtaLabel === "string"
        ? { secondaryCtaLabel: item.secondaryCtaLabel }
        : {}),
      ...(typeof item.secondaryCtaHref === "string"
        ? { secondaryCtaHref: item.secondaryCtaHref }
        : {}),
      ...(image ? { image } : {}),
    });
  }
  return slides;
}

/** 按稳定 slideKey（及精确 slide.id 兜底）合并 Hero 首屏轮播帧，支持隐藏、排序、文案/换图与新增至最多 6 帧。 */
function applyHeroSlideOverrides(
  block: BlockInstance,
  nextProps: Record<string, unknown>,
  locale: string,
  override: BlockContentOverride,
  mediaByPath?: ReadonlyMap<string, BlockMediaImage>
): void {
  const existingSlides = readCompiledSlides(nextProps.slides);
  const slideOverrides = override.slides;
  const heroTopLevelCopyTouched = Boolean(
    override.eyebrow ||
      override.badge ||
      override.headline ||
      override.subheadline ||
      override.primaryCtaLabel ||
      override.primaryCtaHref ||
      override.secondaryCtaLabel ||
      override.secondaryCtaHref ||
      override.heroImagePath
  );

  if (!slideOverrides?.length) {
    // 仅在存在首屏主帧且修改了顶层 Hero 展示字段时，同步首帧保持轮播与单屏一致。
    if (existingSlides.length > 0 && heroTopLevelCopyTouched) {
      const updatedSlides = existingSlides.map((slide) => {
        const key = slide.slideKey || deriveCanonicalSlideKey(slide.id, locale);
        if (key !== "slide-hero") return slide;
        const eyebrowText =
          pickOverrideCopy(override.eyebrow, locale) ??
          pickOverrideCopy(override.badge, locale);
        const headlineText = pickOverrideCopy(override.headline, locale);
        const subheadlineText = pickOverrideCopy(override.subheadline, locale);
        const ctaLabelText = pickOverrideCopy(override.primaryCtaLabel, locale);
        const secondaryCtaLabelText = pickOverrideCopy(
          override.secondaryCtaLabel,
          locale
        );
        const heroImage = readBlockMediaImage(nextProps.heroImage);
        return {
          ...slide,
          slideKey: key,
          ...(eyebrowText ? { eyebrow: eyebrowText } : {}),
          ...(headlineText ? { headline: headlineText } : {}),
          ...(subheadlineText ? { subheadline: subheadlineText } : {}),
          ...(ctaLabelText ? { ctaLabel: ctaLabelText } : {}),
          ...(override.primaryCtaHref ? { ctaHref: override.primaryCtaHref } : {}),
          ...(secondaryCtaLabelText
            ? { secondaryCtaLabel: secondaryCtaLabelText }
            : {}),
          ...(override.secondaryCtaHref
            ? { secondaryCtaHref: override.secondaryCtaHref }
            : {}),
          ...(override.heroImagePath && heroImage ? { image: heroImage } : {}),
        };
      });
      nextProps.slides = updatedSlides;
    }
    return;
  }

  interface SlideEntry {
    slide: CompiledHeroSlide;
    slideKey: string;
    baseIndex: number;
    order?: number;
    hidden: boolean;
  }

  const entries: SlideEntry[] = existingSlides.map((slide, idx) => {
    const slideKey = slide.slideKey || deriveCanonicalSlideKey(slide.id, locale);
    return {
      slide: { ...slide, slideKey },
      slideKey,
      baseIndex: idx,
      hidden: false,
    };
  });

  // 先将顶层 Hero 覆写同步至现有 slide-hero（随后单帧 slides 覆写拥有更高优先级）。
  if (heroTopLevelCopyTouched) {
    const heroEntry = entries.find((entry) => entry.slideKey === "slide-hero");
    if (heroEntry) {
      const eyebrowText =
        pickOverrideCopy(override.eyebrow, locale) ??
        pickOverrideCopy(override.badge, locale);
      const headlineText = pickOverrideCopy(override.headline, locale);
      const subheadlineText = pickOverrideCopy(override.subheadline, locale);
      const ctaLabelText = pickOverrideCopy(override.primaryCtaLabel, locale);
      const secondaryCtaLabelText = pickOverrideCopy(
        override.secondaryCtaLabel,
        locale
      );
      const heroImage = readBlockMediaImage(nextProps.heroImage);
      if (eyebrowText) heroEntry.slide.eyebrow = eyebrowText;
      if (headlineText) heroEntry.slide.headline = headlineText;
      if (subheadlineText) heroEntry.slide.subheadline = subheadlineText;
      if (ctaLabelText) heroEntry.slide.ctaLabel = ctaLabelText;
      if (override.primaryCtaHref) heroEntry.slide.ctaHref = override.primaryCtaHref;
      if (secondaryCtaLabelText) {
        heroEntry.slide.secondaryCtaLabel = secondaryCtaLabelText;
      }
      if (override.secondaryCtaHref) {
        heroEntry.slide.secondaryCtaHref = override.secondaryCtaHref;
      }
      if (override.heroImagePath && heroImage) {
        heroEntry.slide.image = heroImage;
      }
    }
  }

  const blockIdPrefix = block.blockId.replace(/-hero$/, "");
  const defaultHeadline = String(nextProps.headline ?? "");
  const defaultSubheadline =
    typeof nextProps.subheadline === "string" ? nextProps.subheadline : undefined;
  const defaultCtaLabel = String(nextProps.primaryCtaLabel ?? "");
  const defaultCtaHref = String(nextProps.primaryCtaHref ?? `/${locale}/contact`);
  const defaultHeroImage = readBlockMediaImage(nextProps.heroImage);

  for (const slideOv of slideOverrides) {
    const normalizedKey = deriveCanonicalSlideKey(slideOv.slideKey, locale);
    const matched = entries.find(
      (entry) =>
        entry.slideKey === slideOv.slideKey ||
        entry.slide.id === slideOv.slideKey ||
        entry.slideKey === normalizedKey
    );

    if (matched) {
      if (slideOv.hidden !== undefined) matched.hidden = slideOv.hidden;
      if (slideOv.order !== undefined) matched.order = slideOv.order;
      const eyebrowText = pickOverrideCopy(slideOv.eyebrow, locale);
      const headlineText = pickOverrideCopy(slideOv.headline, locale);
      const subheadlineText = pickOverrideCopy(slideOv.subheadline, locale);
      const ctaLabelText = pickOverrideCopy(slideOv.ctaLabel, locale);
      const secondaryCtaLabelText = pickOverrideCopy(
        slideOv.secondaryCtaLabel,
        locale
      );
      if (eyebrowText) matched.slide.eyebrow = eyebrowText;
      if (headlineText) matched.slide.headline = headlineText;
      if (subheadlineText) matched.slide.subheadline = subheadlineText;
      if (ctaLabelText) matched.slide.ctaLabel = ctaLabelText;
      if (slideOv.ctaHref !== undefined) matched.slide.ctaHref = slideOv.ctaHref;
      if (secondaryCtaLabelText) {
        matched.slide.secondaryCtaLabel = secondaryCtaLabelText;
      }
      if (slideOv.secondaryCtaHref !== undefined) {
        matched.slide.secondaryCtaHref = slideOv.secondaryCtaHref;
      }
      if (slideOv.imagePath !== undefined) {
        matched.slide.image = resolveOverrideImage(
          slideOv.imagePath,
          matched.slide.image,
          matched.slide.headline,
          mediaByPath
        );
      }
      continue;
    }

    if (slideOv.hidden === true) continue;

    const eyebrowText = pickOverrideCopy(slideOv.eyebrow, locale);
    const headlineText =
      pickOverrideCopy(slideOv.headline, locale) ?? defaultHeadline;
    const subheadlineText =
      pickOverrideCopy(slideOv.subheadline, locale) ??
      (slideOv.slideKey === "slide-hero" ? defaultSubheadline : undefined);
    const ctaLabelText =
      pickOverrideCopy(slideOv.ctaLabel, locale) ?? defaultCtaLabel;
    const ctaHref = slideOv.ctaHref ?? defaultCtaHref;
    const secondaryCtaLabelText = pickOverrideCopy(
      slideOv.secondaryCtaLabel,
      locale
    );
    const newImage = slideOv.imagePath
      ? resolveOverrideImage(slideOv.imagePath, undefined, headlineText, mediaByPath)
      : slideOv.slideKey === "slide-hero"
        ? defaultHeroImage
        : undefined;

    const newSlideId =
      slideOv.slideKey.startsWith(`${blockIdPrefix}-`)
        ? slideOv.slideKey
        : `${blockIdPrefix}-${slideOv.slideKey}`;

    entries.push({
      slide: {
        id: newSlideId,
        slideKey: slideOv.slideKey,
        ...(eyebrowText ? { eyebrow: eyebrowText } : {}),
        headline: headlineText,
        ...(subheadlineText ? { subheadline: subheadlineText } : {}),
        ctaLabel: ctaLabelText,
        ctaHref,
        ...(secondaryCtaLabelText
          ? { secondaryCtaLabel: secondaryCtaLabelText }
          : {}),
        ...(slideOv.secondaryCtaHref
          ? { secondaryCtaHref: slideOv.secondaryCtaHref }
          : {}),
        ...(newImage ? { image: newImage } : {}),
      },
      slideKey: slideOv.slideKey,
      baseIndex: entries.length,
      ...(slideOv.order !== undefined ? { order: slideOv.order } : {}),
      hidden: false,
    });
  }

  const visibleSlides = entries
    .filter((entry) => !entry.hidden)
    .sort((a, b) => {
      const keyA = a.order ?? a.baseIndex;
      const keyB = b.order ?? b.baseIndex;
      if (keyA !== keyB) return keyA - keyB;
      const explicitA = a.order !== undefined ? 0 : 1;
      const explicitB = b.order !== undefined ? 0 : 1;
      if (explicitA !== explicitB) return explicitA - explicitB;
      return a.baseIndex - b.baseIndex;
    })
    .slice(0, 6)
    .map((entry) => entry.slide);

  if (visibleSlides.length > 0) {
    nextProps.slides = visibleSlides;
  } else {
    delete nextProps.slides;
  }
}

/** 将已解析的单区块受控覆写安全应用到区块 Props 与 localStyle，确保结果通过区块契约校验。 */
function applyOverrideToBlock(
  block: BlockInstance,
  locale: string,
  override: BlockContentOverride,
  mediaByPath?: ReadonlyMap<string, BlockMediaImage>
): BlockInstance {
  const nextProps: Record<string, unknown> = { ...block.props };
  const isRegisteredCore = Object.hasOwn(BLOCK_REGISTRY_SCHEMAS, block.blockType);

  const eyebrowText = pickOverrideCopy(override.eyebrow, locale);
  if (eyebrowText) {
    nextProps.eyebrow = eyebrowText;
  }

  const badgeText = pickOverrideCopy(override.badge, locale);
  if (badgeText && (block.blockType === "HeroMetricsBlock" || !isRegisteredCore)) {
    nextProps.badge = badgeText;
  }

  const headlineText = pickOverrideCopy(override.headline, locale);
  if (headlineText) {
    if (block.blockType === "HeroMetricsBlock") {
      nextProps.headline = headlineText;
    } else if (isRegisteredCore) {
      nextProps.heading = headlineText;
    } else if ("headline" in nextProps && !("heading" in nextProps)) {
      nextProps.headline = headlineText;
    } else {
      nextProps.heading = headlineText;
    }
  }

  const subheadlineText = pickOverrideCopy(override.subheadline, locale);
  if (subheadlineText) {
    if (block.blockType === "HeroMetricsBlock") {
      nextProps.subheadline = subheadlineText;
    } else if (SUBHEADING_BLOCK_TYPES.has(block.blockType)) {
      nextProps.subheading = subheadlineText;
    } else if (INTRO_BLOCK_TYPES.has(block.blockType)) {
      nextProps.intro = subheadlineText;
    } else if (block.blockType === "MediaStoryBlock") {
      nextProps.body = subheadlineText;
    } else if (block.blockType === "ProductSpecTableBlock") {
      nextProps.summary = subheadlineText;
    } else if (block.blockType === "ComparisonMatrixBlock") {
      nextProps.caption = subheadlineText;
    } else if (!isRegisteredCore) {
      if ("subheading" in nextProps && !("subheadline" in nextProps)) {
        nextProps.subheading = subheadlineText;
      } else {
        nextProps.subheadline = subheadlineText;
      }
    }
  }

  const primaryCtaLabelText = pickOverrideCopy(override.primaryCtaLabel, locale);
  const secondaryCtaLabelText = pickOverrideCopy(
    override.secondaryCtaLabel,
    locale
  );

  if (block.blockType === "HeroMetricsBlock") {
    if (primaryCtaLabelText) nextProps.primaryCtaLabel = primaryCtaLabelText;
    if (override.primaryCtaHref !== undefined) {
      nextProps.primaryCtaHref = override.primaryCtaHref;
    }
    if (secondaryCtaLabelText) {
      nextProps.secondaryCtaLabel = secondaryCtaLabelText;
    }
    if (override.secondaryCtaHref !== undefined) {
      nextProps.secondaryCtaHref = override.secondaryCtaHref;
    }
    if (override.heroImagePath !== undefined) {
      const existingHeroImg = readBlockMediaImage(nextProps.heroImage);
      const fallbackAlt = String(nextProps.headline ?? block.blockId);
      nextProps.heroImage = resolveOverrideImage(
        override.heroImagePath,
        existingHeroImg,
        fallbackAlt,
        mediaByPath
      );
    }
    if (override.showMetrics !== undefined) {
      nextProps.showMetrics = override.showMetrics;
    }
    if (override.showSpotlight !== undefined) {
      nextProps.showSpotlight = override.showSpotlight;
    }
    if (override.carouselMode !== undefined) {
      nextProps.carouselMode = override.carouselMode;
    }
    if (override.carouselIntervalMs !== undefined) {
      nextProps.carouselIntervalMs = override.carouselIntervalMs;
    }
    applyHeroSlideOverrides(block, nextProps, locale, override, mediaByPath);
  } else if (block.blockType === "MediaStoryBlock") {
    if (primaryCtaLabelText) nextProps.ctaLabel = primaryCtaLabelText;
    if (override.primaryCtaHref !== undefined) {
      nextProps.ctaHref = override.primaryCtaHref;
    }
    if (override.heroImagePath !== undefined) {
      const existingImg = readBlockMediaImage(nextProps.image);
      const fallbackAlt = String(nextProps.heading ?? block.blockId);
      nextProps.image = resolveOverrideImage(
        override.heroImagePath,
        existingImg,
        fallbackAlt,
        mediaByPath
      );
    }
  } else if (block.blockType === "ProductShowcaseGridBlock") {
    if (primaryCtaLabelText) nextProps.ctaLabel = primaryCtaLabelText;
  } else if (block.blockType === "ResourceDownloadsBlock") {
    if (primaryCtaLabelText) nextProps.downloadLabel = primaryCtaLabelText;
  } else if (block.blockType === "RfqInquiryFormBlock") {
    if (primaryCtaLabelText) {
      const existingLabels =
        nextProps.formLabels && typeof nextProps.formLabels === "object"
          ? (nextProps.formLabels as Record<string, unknown>)
          : {};
      nextProps.formLabels = {
        ...existingLabels,
        submitLabel: primaryCtaLabelText,
      };
    }
  } else if (block.blockType === "SplitLayoutBlock") {
    if (override.splitRatio !== undefined) {
      nextProps.ratio = override.splitRatio;
    }
  } else if (!isRegisteredCore) {
    if (primaryCtaLabelText) nextProps.primaryCtaLabel = primaryCtaLabelText;
    if (override.primaryCtaHref !== undefined) {
      nextProps.primaryCtaHref = override.primaryCtaHref;
    }
    if (secondaryCtaLabelText) {
      nextProps.secondaryCtaLabel = secondaryCtaLabelText;
    }
    if (override.secondaryCtaHref !== undefined) {
      nextProps.secondaryCtaHref = override.secondaryCtaHref;
    }
  }

  const mergedLocalStyle = cleanLocalStyle({
    ...(block.localStyle ?? {}),
    ...(override.localStyle ?? {}),
  });

  const nextBlock: BlockInstance = {
    ...block,
    props: nextProps,
  };
  if (mergedLocalStyle) {
    nextBlock.localStyle = mergedLocalStyle;
  }
  return nextBlock;
}

/** 递归遍历页面顶层区块与嵌套 slots 子区块，按语种与优先级套用受控内容及局部样式覆写。 */
export function applyPageBlockOverrides(
  blocks: BlockInstance[],
  locale: string,
  overrides?: Record<string, BlockContentOverride>,
  options?: { mediaByPath?: ReadonlyMap<string, BlockMediaImage> }
): BlockInstance[] {
  if (!overrides || Object.keys(overrides).length === 0) {
    return blocks;
  }

  const visit = (
    block: BlockInstance,
    slotContext?: BlockSlotContext
  ): BlockInstance => {
    const resolved = resolveBlockOverride(block, locale, overrides, slotContext);
    let next = resolved
      ? applyOverrideToBlock(block, locale, resolved, options?.mediaByPath)
      : block;

    if (next.slots) {
      let slotsChanged = false;
      const nextSlots: NonNullable<BlockInstance["slots"]> = {};
      for (const [slotName, children] of Object.entries(next.slots)) {
        const mappedChildren = children.map((child) => {
          const updatedChild = visit(child, {
            parentBlockId: next.blockId,
            slotName,
          });
          if (updatedChild !== child) slotsChanged = true;
          return updatedChild;
        });
        nextSlots[slotName] = mappedChildren;
      }
      if (slotsChanged) {
        next = { ...next, slots: nextSlots };
      }
    }

    return next;
  };

  return blocks.map((block) => visit(block));
}

/** 清洗并规范化站点壳体（顶部通栏与页脚 CTA）覆写；无有效覆写时返回 undefined 以保持快照稳定。 */
export function resolveChromeOverrides(
  chromeOverrides?: ChromeOverrides
): ChromeOverrides | undefined {
  if (!chromeOverrides) return undefined;

  let utilityBanner: UtilityBannerOverride | undefined;
  if (chromeOverrides.utilityBanner) {
    const raw = chromeOverrides.utilityBanner;
    const announcement = cleanLocalizedCopy(raw.announcement);
    const cleaned: UtilityBannerOverride = {
      ...(raw.enabled !== undefined ? { enabled: raw.enabled } : {}),
      ...(announcement ? { announcement } : {}),
      ...(raw.showSocials !== undefined ? { showSocials: raw.showSocials } : {}),
      ...(raw.tone !== undefined ? { tone: raw.tone } : {}),
    };
    if (Object.keys(cleaned).length > 0) {
      utilityBanner = cleaned;
    }
  }

  let footerCta: FooterCtaOverride | undefined;
  if (chromeOverrides.footerCta) {
    const raw = chromeOverrides.footerCta;
    const eyebrow = cleanLocalizedCopy(raw.eyebrow);
    const heading = cleanLocalizedCopy(raw.heading);
    const subheading = cleanLocalizedCopy(raw.subheading);
    const primaryCtaLabel = cleanLocalizedCopy(raw.primaryCtaLabel);
    const cleaned: FooterCtaOverride = {
      ...(raw.enabled !== undefined ? { enabled: raw.enabled } : {}),
      ...(eyebrow ? { eyebrow } : {}),
      ...(heading ? { heading } : {}),
      ...(subheading ? { subheading } : {}),
      ...(primaryCtaLabel ? { primaryCtaLabel } : {}),
      ...(raw.primaryCtaHref !== undefined
        ? { primaryCtaHref: raw.primaryCtaHref }
        : {}),
      ...(raw.tone !== undefined ? { tone: raw.tone } : {}),
    };
    if (Object.keys(cleaned).length > 0) {
      footerCta = cleaned;
    }
  }

  if (!utilityBanner && !footerCta) {
    return undefined;
  }

  return {
    ...(utilityBanner ? { utilityBanner } : {}),
    ...(footerCta ? { footerCta } : {}),
  };
}

/**
 * 设计台人工锁定集合（优先级第 2 层）：
 * 结构硬规则（唯一 H1 + 可达询盘入口）> 设计台人工锁定（blockOverrides / customBlocks / hiddenBlocks）> 页面计划 > 编译器默认补齐。
 */
export interface StudioBlockLocks {
  hiddenKeys: ReadonlySet<string>;
  overrideKeys: ReadonlySet<string>;
  customBlockTypes: ReadonlySet<string>;
  customBlockIds: ReadonlySet<string>;
}

/** 从蓝图提取当前页面类型的设计台人工锁定信息，供最终页面计划解析器统一消费。 */
export function collectStudioLockedBlocks(
  blueprint: Pick<TemplateBlueprint, "blockOverrides" | "customBlocks" | "hiddenBlocks">,
  pageType: CompiledPage["pageType"]
): StudioBlockLocks {
  const hiddenKeys = new Set(blueprint.hiddenBlocks ?? []);
  const overrideKeys = new Set(Object.keys(blueprint.blockOverrides ?? {}));
  const customBlockTypes = new Set<string>();
  const customBlockIds = new Set<string>();

  for (const placement of blueprint.customBlocks ?? []) {
    if (placement.pageType !== pageType) continue;
    customBlockTypes.add(placement.blockType);
    customBlockIds.add(placement.id);
  }

  return {
    hiddenKeys,
    overrideKeys,
    customBlockTypes,
    customBlockIds,
  };
}

/** 判断指定区块实例是否已被设计台人工覆写或自由添加锁定，锁定后页面计划不得将其禁用移除。 */
export function isBlockLockedByStudio(
  block: Pick<CompiledBlock, "blockId" | "canonicalKey" | "blockType">,
  locale: string | undefined,
  blueprint: Pick<TemplateBlueprint, "blockOverrides" | "customBlocks">,
  locks: StudioBlockLocks,
  slotContext?: BlockSlotContext
): boolean {
  if (locks.customBlockTypes.has(block.blockType)) {
    return true;
  }
  if (locks.customBlockIds.has(block.blockId)) {
    return true;
  }
  if (!blueprint.blockOverrides || locks.overrideKeys.size === 0) {
    return false;
  }
  const effectiveLocale = locale ?? "";
  const resolved = resolveBlockOverride(
    block,
    effectiveLocale,
    blueprint.blockOverrides,
    slotContext
  );
  return Boolean(resolved && Object.keys(resolved).length > 0);
}
