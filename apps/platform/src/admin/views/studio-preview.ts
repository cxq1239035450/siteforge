import type {
  BlockContentOverride,
  BlockLocalStyle,
  BlockPresentation,
  ChromeOverrides,
  DesignStudioBlockItem,
  DesignTokens,
  HeroSlideOverride,
  ThemeOverrides,
} from "@siteforge/contracts";
import { resolveShellLayouts, resolveStorefrontTheme } from "@siteforge/storefront-ui/theme";

const OPTIONAL_ROOT_ATTRS = [
  "data-skeleton",
  "data-layout",
  "data-header-layout",
  "data-footer-layout",
  "data-mood",
  "data-density",
  "data-rhythm",
  "data-button",
  "data-media-frame",
  "data-typography",
] as const;

const LOCAL_STYLE_CLASSES = [
  "sf-block--pad-compact",
  "sf-block--pad-spacious",
  "sf-block--width-narrow",
  "sf-block--width-wide",
  "sf-block--align-center",
] as const;

const UTILITY_TONE_CLASSES = [
  "sf-utility-bar--tone-deep",
  "sf-utility-bar--tone-primary",
  "sf-utility-bar--tone-surface",
] as const;

const FOOTER_CTA_TONE_CLASSES = [
  "sf-footer-cta-band--tone-brand",
  "sf-footer-cta-band--tone-dark",
  "sf-footer-cta-band--tone-tinted",
] as const;

/** 可视化设计台客户端乐观预演附加参数（支持模块文案/换图/局部样式与壳体通栏实时预览）。 */
export interface StudioPreviewPatchOptions {
  locale?: string;
  blockOverrides?: Record<string, BlockContentOverride>;
  chromeOverrides?: ChromeOverrides;
  mediaPrefix?: string;
  linkPrefix?: string;
}

/** 按当前语种从多语种展示文案字典中读取文本。 */
function pickLocaleCopy(
  map: Record<string, string> | undefined,
  locale: string
): string | undefined {
  if (!map) return undefined;
  const exact = map[locale]?.trim();
  if (exact) return exact;
  const fallback = map.en?.trim();
  return fallback || undefined;
}

/** 仅允许站内安全相对路径或页内锚点进行乐观链接预览。 */
function resolveSafePreviewHref(
  rawHref: string | undefined,
  linkPrefix: string
): string | undefined {
  if (!rawHref) return undefined;
  const trimmed = rawHref.trim();
  if (!trimmed || trimmed.startsWith("//")) return undefined;
  if (trimmed.startsWith("#")) return trimmed;
  if (trimmed.startsWith("/")) {
    return linkPrefix ? `${linkPrefix}${trimmed}` : trimmed;
  }
  return undefined;
}

/** 将已核验 `/media/*` 相对路径拼接当前预览前缀。 */
function resolvePreviewMediaSrc(
  mediaPath: string | undefined,
  mediaPrefix: string
): string | undefined {
  if (!mediaPath || !mediaPath.startsWith("/media/")) return undefined;
  return mediaPrefix ? `${mediaPrefix}${mediaPath}` : mediaPath;
}

/** 可逆地替换节点文本内容，清空覆写时自动还原编译初值。 */
function patchReversibleText(el: HTMLElement | null, nextText: string | undefined): void {
  if (!el) return;
  if (el.dataset.sfOrigText === undefined) {
    el.dataset.sfOrigText = el.textContent ?? "";
  }
  if (nextText !== undefined) {
    el.textContent = nextText;
  } else {
    el.textContent = el.dataset.sfOrigText;
  }
}

/** 可逆地替换锚点链接目标，清空覆写时自动还原编译初值。 */
function patchReversibleHref(
  el: HTMLAnchorElement | null,
  nextHref: string | undefined
): void {
  if (!el) return;
  if (el.dataset.sfOrigHref === undefined) {
    el.dataset.sfOrigHref = el.getAttribute("href") ?? "";
  }
  if (nextHref !== undefined) {
    el.setAttribute("href", nextHref);
  } else if (el.dataset.sfOrigHref) {
    el.setAttribute("href", el.dataset.sfOrigHref);
  }
}

/** 可逆地替换图片元素地址，清空覆写时自动还原编译初值。 */
function patchReversibleImgSrc(
  el: HTMLImageElement | null,
  nextSrc: string | undefined
): void {
  if (!el) return;
  if (el.dataset.sfOrigSrc === undefined) {
    el.dataset.sfOrigSrc = el.getAttribute("src") ?? "";
  }
  if (nextSrc !== undefined) {
    el.setAttribute("src", nextSrc);
  } else if (el.dataset.sfOrigSrc) {
    el.setAttribute("src", el.dataset.sfOrigSrc);
  }
}

/** 合并同区块去语种键与精确 ID 的两级内容覆写。 */
function mergeBlockOverride(
  canonicalOverride?: BlockContentOverride,
  exactOverride?: BlockContentOverride
): BlockContentOverride | undefined {
  if (!canonicalOverride && !exactOverride) return undefined;
  if (!canonicalOverride) return exactOverride;
  if (!exactOverride) return canonicalOverride;

  const mergedSlides = new Map<string, HeroSlideOverride>();
  for (const slide of canonicalOverride.slides ?? []) {
    mergedSlides.set(slide.slideKey, slide);
  }
  for (const slide of exactOverride.slides ?? []) {
    const prev = mergedSlides.get(slide.slideKey);
    mergedSlides.set(slide.slideKey, prev ? { ...prev, ...slide } : slide);
  }

  return {
    ...canonicalOverride,
    ...exactOverride,
    ...(canonicalOverride.localStyle || exactOverride.localStyle
      ? { localStyle: { ...canonicalOverride.localStyle, ...exactOverride.localStyle } }
      : {}),
    ...(mergedSlides.size > 0 ? { slides: [...mergedSlides.values()] } : {}),
  };
}

/** 将白名单 localStyle 实时应用到区块 DOM 类名与遮罩变量。 */
function applyLocalStyleToElement(
  el: HTMLElement,
  localStyle: BlockLocalStyle | undefined
): void {
  for (const cls of LOCAL_STYLE_CLASSES) {
    el.classList.remove(cls);
  }
  if (localStyle?.paddingScale === "compact") el.classList.add("sf-block--pad-compact");
  else if (localStyle?.paddingScale === "spacious") el.classList.add("sf-block--pad-spacious");

  if (localStyle?.maxWidth === "narrow") el.classList.add("sf-block--width-narrow");
  else if (localStyle?.maxWidth === "wide") el.classList.add("sf-block--width-wide");

  if (localStyle?.align === "center") el.classList.add("sf-block--align-center");

  if (
    typeof localStyle?.overlayOpacity === "number" &&
    Number.isFinite(localStyle.overlayOpacity)
  ) {
    const clamped = Math.min(0.85, Math.max(0.25, localStyle.overlayOpacity));
    el.style.setProperty("--sf-hero-overlay-opacity", String(clamped));
  } else {
    el.style.removeProperty("--sf-hero-overlay-opacity");
  }
}

/** 对壳体顶部联络通栏与页脚 CTA Banner 执行实时乐观预演。 */
function applyChromeOverridesPreview(
  root: HTMLElement,
  chromeOverrides: ChromeOverrides | undefined,
  locale: string,
  linkPrefix: string
): void {
  const utilityEl = root.querySelector<HTMLElement>(
    '[data-sf-target="chrome:utility-banner"], .sf-utility-bar'
  );
  if (utilityEl) {
    const cfg = chromeOverrides?.utilityBanner;
    utilityEl.style.display = cfg?.enabled === false ? "none" : "";
    for (const cls of UTILITY_TONE_CLASSES) {
      utilityEl.classList.remove(cls);
    }
    if (cfg?.tone) {
      utilityEl.classList.add(`sf-utility-bar--tone-${cfg.tone}`);
    }
    const socialsEl = utilityEl.querySelector<HTMLElement>(".sf-utility-socials");
    if (socialsEl) {
      socialsEl.style.display = cfg?.showSocials === false ? "none" : "";
    }
    const announcementText = pickLocaleCopy(cfg?.announcement, locale);
    let annEl = utilityEl.querySelector<HTMLElement>(".sf-utility-announcement");
    if (announcementText) {
      if (!annEl) {
        annEl = utilityEl.ownerDocument.createElement("span");
        annEl.className = "sf-utility-announcement";
        annEl.dataset.sfOptimisticInjected = "true";
        const inner = utilityEl.querySelector<HTMLElement>(".sf-utility-inner") ?? utilityEl;
        const contacts = inner.querySelector(".sf-utility-contacts");
        if (contacts && contacts.nextSibling) {
          inner.insertBefore(annEl, contacts.nextSibling);
        } else {
          inner.appendChild(annEl);
        }
      }
      patchReversibleText(annEl, announcementText);
    } else if (annEl) {
      if (annEl.dataset.sfOptimisticInjected === "true") {
        annEl.remove();
      } else {
        patchReversibleText(annEl, undefined);
      }
    }
  }

  const footerCtaEl = root.querySelector<HTMLElement>(
    '[data-sf-target="chrome:footer-cta"], .sf-footer-cta-band'
  );
  if (footerCtaEl) {
    const cfg = chromeOverrides?.footerCta;
    footerCtaEl.style.display = cfg?.enabled === false ? "none" : "";
    for (const cls of FOOTER_CTA_TONE_CLASSES) {
      footerCtaEl.classList.remove(cls);
    }
    if (cfg?.tone) {
      footerCtaEl.classList.add(`sf-footer-cta-band--tone-${cfg.tone}`);
    }
    patchReversibleText(
      footerCtaEl.querySelector<HTMLElement>(".sf-footer-cta-eyebrow"),
      pickLocaleCopy(cfg?.eyebrow, locale)
    );
    patchReversibleText(
      footerCtaEl.querySelector<HTMLElement>(".sf-footer-cta-title"),
      pickLocaleCopy(cfg?.heading, locale)
    );
    patchReversibleText(
      footerCtaEl.querySelector<HTMLElement>(".sf-footer-cta-sub"),
      pickLocaleCopy(cfg?.subheading, locale)
    );
    const ctaBtn = footerCtaEl.querySelector<HTMLAnchorElement>(".sf-footer-cta-btn");
    const ctaLabel = pickLocaleCopy(cfg?.primaryCtaLabel, locale);
    patchReversibleText(ctaBtn, ctaLabel ? `${ctaLabel} →` : undefined);
    patchReversibleHref(ctaBtn, resolveSafePreviewHref(cfg?.primaryCtaHref, linkPrefix));
  }
}

/** 对单个页面区块（含 Hero 轮播单帧）应用文案、按钮、核验图片与显示开关的乐观预演。 */
function applyBlockOverridePreview(
  section: HTMLElement,
  blockType: string,
  override: BlockContentOverride | undefined,
  locale: string,
  mediaPrefix: string,
  linkPrefix: string
): void {
  const isCarouselHero = Boolean(section.querySelector(".sf-hero-carousel"));

  if (!isCarouselHero) {
    patchReversibleText(
      section.querySelector<HTMLElement>(".sf-badge, .sf-eyebrow"),
      pickLocaleCopy(override?.badge ?? override?.eyebrow, locale)
    );
    patchReversibleText(
      section.querySelector<HTMLElement>(".sf-hero-title, .sf-section-title"),
      pickLocaleCopy(override?.headline, locale)
    );
    patchReversibleText(
      section.querySelector<HTMLElement>(
        ".sf-hero-lead, .sf-section-subtitle, .sf-media-story-body"
      ),
      pickLocaleCopy(override?.subheadline, locale)
    );
    const primaryBtn = section.querySelector<HTMLAnchorElement>(
      ".sf-cta-row .sf-btn:not(.sf-btn-secondary)"
    );
    patchReversibleText(primaryBtn, pickLocaleCopy(override?.primaryCtaLabel, locale));
    patchReversibleHref(
      primaryBtn,
      resolveSafePreviewHref(override?.primaryCtaHref, linkPrefix)
    );

    const secondaryBtn = section.querySelector<HTMLAnchorElement>(
      ".sf-cta-row .sf-btn-secondary"
    );
    patchReversibleText(secondaryBtn, pickLocaleCopy(override?.secondaryCtaLabel, locale));
    patchReversibleHref(
      secondaryBtn,
      resolveSafePreviewHref(override?.secondaryCtaHref, linkPrefix)
    );

    const heroImg = section.querySelector<HTMLImageElement>(
      ".sf-hero-media img, .sf-media-story-visual img"
    );
    patchReversibleImgSrc(
      heroImg,
      resolvePreviewMediaSrc(override?.heroImagePath, mediaPrefix)
    );
  }

  if (blockType === "HeroMetricsBlock") {
    const metricsEl = section.querySelector<HTMLElement>(".sf-hero-kpi-wrap, .sf-metrics-grid");
    if (metricsEl) {
      metricsEl.style.display = override?.showMetrics === false ? "none" : "";
    }
    const spotlightEl = section.querySelector<HTMLElement>(".sf-hero-spotlight");
    if (spotlightEl) {
      spotlightEl.style.display = override?.showSpotlight === false ? "none" : "";
    }

    const slideOverridesByKey = new Map<string, HeroSlideOverride>();
    for (const s of override?.slides ?? []) {
      slideOverridesByKey.set(s.slideKey, s);
    }

    for (const slideEl of section.querySelectorAll<HTMLElement>(
      '[data-sf-target-type="hero-slide"]'
    )) {
      const slideKey = slideEl.dataset.sfSlideKey ?? "";
      const slideId = slideEl.dataset.sfSlideId ?? "";
      const slideCfg = slideOverridesByKey.get(slideKey) ?? slideOverridesByKey.get(slideId);

      patchReversibleText(
        slideEl.querySelector<HTMLElement>(".sf-carousel-eyebrow"),
        pickLocaleCopy(slideCfg?.eyebrow, locale)
      );
      patchReversibleText(
        slideEl.querySelector<HTMLElement>(".sf-carousel-title"),
        pickLocaleCopy(slideCfg?.headline, locale)
      );
      patchReversibleText(
        slideEl.querySelector<HTMLElement>(".sf-carousel-lead"),
        pickLocaleCopy(slideCfg?.subheadline, locale)
      );

      const ctaPrimaryLink = slideEl.querySelector<HTMLAnchorElement>(".sf-carousel-cta-primary");
      const ctaPrimaryText =
        ctaPrimaryLink?.querySelector<HTMLElement>("span:first-child") ?? ctaPrimaryLink;
      patchReversibleText(ctaPrimaryText, pickLocaleCopy(slideCfg?.ctaLabel, locale));
      patchReversibleHref(
        ctaPrimaryLink,
        resolveSafePreviewHref(slideCfg?.ctaHref, linkPrefix)
      );

      const ctaSecondaryLink = slideEl.querySelector<HTMLAnchorElement>(
        ".sf-carousel-cta-secondary"
      );
      patchReversibleText(
        ctaSecondaryLink,
        pickLocaleCopy(slideCfg?.secondaryCtaLabel, locale)
      );
      patchReversibleHref(
        ctaSecondaryLink,
        resolveSafePreviewHref(slideCfg?.secondaryCtaHref, linkPrefix)
      );

      const slideImg = slideEl.querySelector<HTMLImageElement>(
        ".sf-carousel-bg, .sf-carousel-stage-img"
      );
      patchReversibleImgSrc(
        slideImg,
        resolvePreviewMediaSrc(slideCfg?.imagePath, mediaPrefix)
      );

      if (slideCfg?.hidden === true) {
        slideEl.style.opacity = "0.35";
        slideEl.dataset.sfSlideHiddenPreview = "true";
      } else {
        slideEl.style.opacity = "";
        delete slideEl.dataset.sfSlideHiddenPreview;
      }
    }
  }

  if (blockType === "SplitLayoutBlock" && override?.splitRatio) {
    section.setAttribute("data-ratio", override.splitRatio);
  }
}

/**
 * 仅修改受保护的同源预览画布，正式公开页无任何定位属性；
 * 支持全深度 [data-sf-target] 区块、嵌套槽位、Chrome 通栏、局部样式与 Hero 轮播单帧乐观预演。
 */
export function previewStudioDraft(
  frame: HTMLIFrameElement,
  tokens: DesignTokens,
  overrides: ThemeOverrides,
  blocks: DesignStudioBlockItem[],
  variants: Record<string, BlockPresentation>,
  hidden: string[],
  options?: StudioPreviewPatchOptions
): void {
  const root = frame.contentDocument?.querySelector<HTMLElement>("[data-sf-inspectable]");
  if (!root) return;

  const locale = options?.locale || root.getAttribute("lang") || "en";
  const mediaPrefix = options?.mediaPrefix ?? "";
  const linkPrefix = options?.linkPrefix ?? "";
  const blockOverrides = options?.blockOverrides ?? {};

  // 全深度收集 [data-sf-target] 与兼容旧版 [data-sf-block-id]
  const blockElements = new Map<string, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>("[data-sf-target], [data-sf-block-id]")) {
    const kind = el.dataset.sfTargetKind;
    if (kind === "chrome" || kind === "subitem") continue;
    const targetId = el.dataset.sfTarget;
    const blockId = el.dataset.sfBlockId;
    if (targetId) blockElements.set(targetId, el);
    if (blockId) blockElements.set(blockId, el);
  }

  const blockById = new Map(blocks.map((b) => [b.block_id, b]));
  const items = blocks.map((block) => {
    const parent = block.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
    const scopedTargetId =
      block.parent_block_id && block.slot_name
        ? `${block.parent_block_id}/slots.${block.slot_name}/${block.block_id}`
        : block.block_id;
    const ownCanonical = block.canonical_key;
    const scopedCanonical =
      parent?.canonical_key && block.slot_name && ownCanonical
        ? `${parent.canonical_key}/slots.${block.slot_name}/${ownCanonical}`
        : ownCanonical;
    return {
      block,
      blockType: block.block_type,
      blockId: block.block_id,
      scopedTargetId,
      ownCanonical,
      scopedCanonical,
      presentation: {
        ...block.presentation,
        ...(block.block_type === "HeroMetricsBlock" ? { variant: tokens.heroVariant } : {}),
        ...variants[block.block_type],
        ...(ownCanonical ? variants[ownCanonical] : undefined),
        ...variants[block.block_id],
        ...(scopedCanonical ? variants[scopedCanonical] : undefined),
        ...variants[scopedTargetId],
      },
    };
  });

  const theme = resolveStorefrontTheme({ ...tokens, themeOverrides: overrides }, items);
  for (const name of OPTIONAL_ROOT_ATTRS) {
    root.removeAttribute(name);
  }
  for (const [key, value] of Object.entries(theme.dataAttributes)) {
    if (value) root.setAttribute(key, value);
  }
  if (tokens.storefrontLayout) {
    root.setAttribute("data-layout", tokens.storefrontLayout);
  }

  const { headerLayout, footerLayout } = resolveShellLayouts(
    tokens as unknown as Record<string, unknown>
  );
  const headerEl = root.querySelector<HTMLElement>("header.sf-site-header");
  if (headerEl) headerEl.setAttribute("data-header-layout", headerLayout);
  const footerEl = root.querySelector<HTMLElement>("footer.sf-site-footer");
  if (footerEl) footerEl.setAttribute("data-footer-layout", footerLayout);

  const existingCustomProps = Array.from(root.style).filter((key) => key.startsWith("--sf-"));
  for (const key of existingCustomProps) {
    root.style.removeProperty(key);
  }
  for (const [key, value] of Object.entries(theme.style)) {
    root.style.setProperty(key, value);
  }

  // 壳体通栏乐观预演
  applyChromeOverridesPreview(root, options?.chromeOverrides, locale, linkPrefix);

  // 全深度区块表现、显隐、局部样式与内容覆演（仅对顶层同父节点执行重排，不破坏嵌套槽位结构）
  const mainEl = root.querySelector<HTMLElement>("main");
  let previousTopLevel: HTMLElement | undefined;

  for (const {
    block,
    blockType,
    blockId,
    scopedTargetId,
    ownCanonical,
    scopedCanonical,
    presentation,
  } of items) {
    const section = blockElements.get(scopedTargetId) ?? blockElements.get(blockId);
    if (!section) continue;

    const isHidden =
      !block.locked &&
      (hidden.includes(blockId) ||
        hidden.includes(scopedTargetId) ||
        (ownCanonical ? hidden.includes(ownCanonical) : false) ||
        (scopedCanonical ? hidden.includes(scopedCanonical) : false) ||
        hidden.includes(blockType));
    section.style.display = isHidden ? "none" : "";

    const { variant, tone, columns, mediaRatio } = presentation;
    section.dataset.sfVariant = variant || "default";
    for (const [attr, value] of Object.entries({
      "data-variant": variant,
      "data-tone": tone,
      "data-columns": columns,
      "data-media-ratio": mediaRatio,
    })) {
      if (value && value !== "default" && value !== "auto") section.setAttribute(attr, value);
      else section.removeAttribute(attr);
    }

    const baseOverride = mergeBlockOverride(
      ownCanonical ? blockOverrides[ownCanonical] : undefined,
      blockOverrides[blockId]
    );
    const scopedOverride = mergeBlockOverride(
      scopedCanonical && scopedCanonical !== ownCanonical
        ? blockOverrides[scopedCanonical]
        : undefined,
      scopedTargetId !== blockId ? blockOverrides[scopedTargetId] : undefined
    );
    const mergedOverride = mergeBlockOverride(baseOverride, scopedOverride);
    const resolvedLocalStyle = mergedOverride?.localStyle ?? block.local_style;
    applyLocalStyleToElement(section, resolvedLocalStyle);
    applyBlockOverridePreview(section, blockType, mergedOverride, locale, mediaPrefix, linkPrefix);

    const isTopLevel = !block.parent_block_id && (block.depth ?? 0) === 0;
    if (isTopLevel && mainEl && section.parentElement === mainEl) {
      if (previousTopLevel && previousTopLevel.nextElementSibling !== section) {
        previousTopLevel.after(section);
      }
      previousTopLevel = section;
    }
  }
}
