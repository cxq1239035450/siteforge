import { BLOCK_VARIANT_CATALOG } from "@siteforge/blocks";
import {
  deriveCanonicalBlockKey,
  type BlockPresentation,
  type BlockTone,
  type CompiledBlock,
  type CompiledPage,
  type DesignTokens,
  type IndustryKind,
  type InnerPageLayout,
  type PageType,
} from "@siteforge/contracts";
import { INDUSTRY_PAGE_SLUGS } from "../industry-pages";

const HOME_ONLY_HERO_VARIANTS = new Set([
  "bento-showcase",
  "industrial-spec",
  "industry-pathway",
  "inline-rfq",
  "asymmetric-proof",
  "catalog-search",
  "oem-dual-track",
  "video-factory-tour",
  "tabbed-category",
  "lookbook-editorial",
  "product-demo-split",
  "carousel-fullbleed",
  "carousel-thumbs",
  "carousel-split-product",
  "carousel-tradeshow-promo",
  "split-video-carousel",
]);
const VALID_BLOCK_TONES = new Set<BlockTone>(["default", "tinted", "dark", "brand"]);

const SLUG_TO_INDUSTRY_KIND = new Map<string, string>(
  Object.entries(INDUSTRY_PAGE_SLUGS).map(([kind, slug]) => [slug, kind])
);

function isBlockTone(value: string | undefined): value is BlockTone {
  return Boolean(value && VALID_BLOCK_TONES.has(value as BlockTone));
}

function isAllowedVariant(blockType: string, variant: string | undefined): variant is string {
  if (!variant) return false;
  const catalog = BLOCK_VARIANT_CATALOG[blockType];
  return !catalog || catalog.includes(variant);
}

/** 根据页面类型与路由提取内页键名（如 quality、fabrics-craft、about、product-detail）。 */
export function resolveInnerPageKey(page: Pick<CompiledPage, "pageType" | "route">): string {
  if (page.pageType === "industry-feature") {
    const routeSlug = page.route.split("/").filter(Boolean)[1];
    if (routeSlug) {
      return SLUG_TO_INDUSTRY_KIND.get(routeSlug) ?? routeSlug;
    }
  }
  return page.pageType;
}

/** 按页面类型、别名或行业专题种类解析蓝图中声明的内页版式配置。 */
export function resolveInnerPageLayout(
  page: Pick<CompiledPage, "pageType" | "route">,
  innerPageLayouts?: Record<string, InnerPageLayout>
): InnerPageLayout | undefined {
  if (!innerPageLayouts) return undefined;
  if (page.pageType === "industry-feature") {
    const routeSlug = page.route.split("/").filter(Boolean)[1];
    const kind = routeSlug ? SLUG_TO_INDUSTRY_KIND.get(routeSlug) : undefined;
    return (
      (kind ? innerPageLayouts[kind] : undefined) ??
      (routeSlug ? innerPageLayouts[routeSlug] : undefined) ??
      innerPageLayouts["industry-feature"]
    );
  }
  if (page.pageType === "product-detail") {
    return innerPageLayouts["product-detail"] ?? innerPageLayouts.product;
  }
  if (page.pageType === "category-index") {
    return innerPageLayouts["category-index"] ?? innerPageLayouts.category;
  }
  return innerPageLayouts[page.pageType];
}

/** 根据行业属性解析媒体容器默认画幅比例（服饰 3:4 竖版、元器件 1:1 方版、工业装备 4:3 横版）。 */
function defaultMediaRatioForIndustry(industry: IndustryKind): BlockPresentation["mediaRatio"] {
  if (industry === "apparel") return "3:4";
  if (industry === "components") return "1:1";
  return "4:3";
}

/** 按卡片条目数选择均衡网格列数，避免 1–2 项稀疏留白或 4 项折行失衡。 */
function balancedColumnsForCount(count: number, maxCols: 3 | 4 = 4): BlockPresentation["columns"] {
  if (count <= 2) return "2";
  if (count === 4) return maxCols === 4 ? "4" : "2";
  if (count >= 8 && maxCols === 4) return "4";
  return "3";
}

/** 将内页版式的 introLayout 语义提示或精确变体名映射为当前区块的推荐变体。 */
function resolveIntroLayoutVariant(
  blockType: string,
  introLayout: string | undefined,
  blockIndex?: number
): string | undefined {
  if (!introLayout) return undefined;
  if (blockIndex === 1 && isAllowedVariant(blockType, introLayout)) {
    return introLayout;
  }
  if (introLayout === "story-first" || introLayout === "editorial") {
    if (blockType === "MediaStoryBlock") return "split-right";
    if (blockType === "FeatureHighlightsBlock") return "numbered-editorial";
    if (blockType === "FactoryProofGalleryBlock") return "editorial-dossier";
  } else if (introLayout === "spec-first" || introLayout === "technical") {
    if (blockType === "ProductShowcaseGridBlock") return "compact-list";
    if (blockType === "ProcessTimelineBlock") return "connected-rail";
    if (blockType === "FactoryProofGalleryBlock") return "split-showcase";
  } else if (introLayout === "visual-first" || introLayout === "gallery") {
    if (blockType === "ProductShowcaseGridBlock") return "lookbook-grid";
    if (blockType === "FactoryProofGalleryBlock") return "split-showcase";
    if (blockType === "MediaStoryBlock") return "cinema-band";
  }
  return undefined;
}

/** 结合设计令牌、骨架、行业特征、内页版式与页面/跨语种覆写分配差异化区块表现，避免首页变体泄露至内页。 */
export function resolveDefaultBlockPresentation(
  block: CompiledBlock,
  tokens: DesignTokens,
  industry: IndustryKind,
  overrides?: Record<string, BlockPresentation>,
  blockIndex?: number,
  pageType?: PageType,
  innerPageLayout?: InnerPageLayout,
  innerPageKey?: string,
  locale?: string,
  slotContext?: { parentBlockId: string; slotName: string }
): BlockPresentation | undefined {
  const inferred: BlockPresentation = {};
  const mood = tokens.surfaceMood;
  const skeleton = tokens.storefrontSkeleton;
  const typo = tokens.typographyMood;
  const rhythm = tokens.sectionRhythm;
  const industryRatio = defaultMediaRatioForIndustry(industry);
  const isInnerPage = Boolean(pageType && pageType !== "home");

  switch (block.blockType) {
    case "HeroMetricsBlock": {
      if (isInnerPage) {
        if (isAllowedVariant("HeroMetricsBlock", innerPageLayout?.heroVariant)) {
          inferred.variant = innerPageLayout.heroVariant;
        } else if (HOME_ONLY_HERO_VARIANTS.has(tokens.heroVariant)) {
          // 阻止首页专用首屏变体（bento-showcase / industrial-spec）盲目泄露到内页。
          inferred.variant = "split";
        } else if (
          tokens.heroVariant === "editorial-fullbleed" &&
          pageType !== "product-detail"
        ) {
          inferred.variant = "editorial-fullbleed";
        }
      } else if (
        tokens.heroVariant === "editorial-fullbleed" ||
        tokens.heroVariant === "bento-showcase" ||
        tokens.heroVariant === "industrial-spec"
      ) {
        inferred.variant = tokens.heroVariant;
      }
      break;
    }
    case "ProductShowcaseGridBlock": {
      const products = (block.props as { products?: Array<{ image?: unknown }> }).products ?? [];
      const photoCount = products.filter((item) => Boolean(item.image)).length;
      if (skeleton === "brand-catalogue" || mood === "warm-editorial") {
        inferred.variant = industry === "apparel" ? "asymmetric-feature" : "lookbook-grid";
      } else if ((skeleton === "industrial-precision" && photoCount === 0) || (industry === "components" && tokens.density === "compact")) {
        inferred.variant = "compact-list";
      } else if (mood === "dark-tech" || (photoCount >= 4 && tokens.heroVariant === "bento-showcase")) {
        inferred.variant = "asymmetric-feature";
      }
      if (products.length > 0 && inferred.variant !== "compact-list") {
        inferred.columns = balancedColumnsForCount(products.length, 4);
      }
      if (photoCount > 0) {
        inferred.mediaRatio = industryRatio;
      }
      break;
    }
    case "FeatureHighlightsBlock": {
      const items = (block.props as { items?: unknown[] }).items ?? [];
      if (skeleton === "brand-catalogue" || mood === "warm-editorial" || typo === "editorial-serif") {
        inferred.variant = "numbered-editorial";
      } else if (mood === "dark-tech" || skeleton === "conversion-landing" || tokens.heroVariant === "bento-showcase") {
        inferred.variant = "bento-grid";
      }
      if (items.length > 0 && inferred.variant !== "bento-grid") {
        inferred.columns = balancedColumnsForCount(items.length, 3);
      }
      break;
    }
    case "CategoryMatrixBlock": {
      const cats = (block.props as { categories?: Array<{ coverImage?: unknown }> }).categories ?? [];
      const hasCovers = cats.some((c) => Boolean(c.coverImage));
      if ((skeleton === "brand-catalogue" || mood === "warm-editorial") && hasCovers) {
        inferred.variant = "editorial-tiles";
      } else if ((skeleton === "industrial-precision" || mood === "industrial-grid") && !hasCovers) {
        inferred.variant = "compact-directory";
      }
      if (cats.length > 0) {
        inferred.columns = balancedColumnsForCount(cats.length, 4);
      }
      if (hasCovers) {
        inferred.mediaRatio = industryRatio;
      }
      break;
    }
    case "FactoryProofGalleryBlock": {
      const gallery = (block.props as { gallery?: unknown[] }).gallery ?? [];
      if (mood === "warm-editorial" || typo === "editorial-serif") {
        inferred.variant = "editorial-dossier";
      } else if (mood === "industrial-grid" || mood === "dark-tech" || skeleton === "conversion-landing") {
        inferred.variant = "split-showcase";
      }
      if (gallery.length > 0) {
        inferred.mediaRatio = "4:3";
      }
      break;
    }
    case "ProcessTimelineBlock": {
      if (skeleton === "industrial-precision" || mood === "industrial-grid") {
        inferred.variant = "connected-rail";
      } else if (skeleton === "brand-catalogue" || mood === "warm-editorial") {
        inferred.variant = "vertical-editorial";
      }
      break;
    }
    case "CaseStudiesBlock": {
      if (mood === "warm-editorial" || typo === "editorial-serif") {
        inferred.variant = "editorial-split";
      } else if (tokens.density === "compact") {
        inferred.variant = "compact-strip";
      }
      break;
    }
    case "ResourceDownloadsBlock": {
      if (mood === "warm-editorial" || mood === "dark-tech") {
        inferred.variant = "card-grid";
      }
      break;
    }
    case "TestimonialsBlock": {
      if (mood === "warm-editorial" || typo === "editorial-serif") {
        inferred.variant = "featured-quote";
      }
      break;
    }
    case "MediaStoryBlock": {
      if (mood === "warm-editorial") {
        inferred.variant = "split-right";
      } else if (mood === "dark-tech") {
        inferred.variant = "cinema-band";
      }
      break;
    }
    default:
      break;
  }

  if (isInnerPage && innerPageLayout?.introLayout && block.blockType !== "HeroMetricsBlock") {
    const introVariant = resolveIntroLayoutVariant(
      block.blockType,
      innerPageLayout.introLayout,
      blockIndex
    );
    if (introVariant) inferred.variant = introVariant;
  }

  // 非首屏区块按内页 accentTone 或整站节律交替浅底，打破连续同底色堆叠；ProcessTimelineBlock 默认保持中性底。
  if (
    block.blockType !== "HeroMetricsBlock" &&
    block.blockType !== "ProcessTimelineBlock" &&
    typeof blockIndex === "number" &&
    blockIndex > 0
  ) {
    const innerTone = isInnerPage && isBlockTone(innerPageLayout?.accentTone)
      ? innerPageLayout.accentTone
      : undefined;
    if (innerTone) {
      if (innerTone === "tinted" && blockIndex % 2 === 1) {
        inferred.tone = "tinted";
      } else if (innerTone === "dark" || innerTone === "brand") {
        if (
          mood !== "dark-tech" &&
          (block.blockType === "FactoryProofGalleryBlock" ||
            block.blockType === "MediaStoryBlock" ||
            block.blockType === "CaseStudiesBlock")
        ) {
          inferred.tone = innerTone;
        } else if (blockIndex % 2 === 1) {
          inferred.tone = "tinted";
        }
      }
    } else if (rhythm !== "uniform") {
      if (
        rhythm === "high-contrast-bands" &&
        mood !== "dark-tech" &&
        block.blockType === "FactoryProofGalleryBlock"
      ) {
        inferred.tone = "dark";
      } else if (blockIndex % 2 === 1) {
        inferred.tone = "tinted";
      }
    }
  }

  const rawGlobalOverride = overrides?.[block.blockType];
  let effectiveGlobalOverride = rawGlobalOverride;
  if (
    isInnerPage &&
    block.blockType === "HeroMetricsBlock" &&
    rawGlobalOverride?.variant &&
    HOME_ONLY_HERO_VARIANTS.has(rawGlobalOverride.variant)
  ) {
    const { variant: _skippedHomeOnlyVariant, ...rest } = rawGlobalOverride;
    effectiveGlobalOverride = Object.keys(rest).length > 0 ? rest : undefined;
  }

  const pageScopeAlias =
    pageType === "product-detail"
      ? "product"
      : pageType === "category-index"
        ? "category"
        : undefined;
  const aliasScopedOverride = pageScopeAlias
    ? overrides?.[`${pageScopeAlias}:${block.blockType}`]
    : undefined;
  const pageScopedOverride = pageType
    ? overrides?.[`${pageType}:${block.blockType}`]
    : undefined;
  const innerKeyOverride =
    innerPageKey && innerPageKey !== pageType
      ? overrides?.[`${innerPageKey}:${block.blockType}`]
      : undefined;

  const canonicalKey =
    block.canonicalKey ?? deriveCanonicalBlockKey(block.blockId, locale);
  const canonicalOverride =
    canonicalKey && canonicalKey !== block.blockId
      ? overrides?.[canonicalKey]
      : undefined;
  const exactOverride = overrides?.[block.blockId];
  const scopedId = slotContext
    ? `${slotContext.parentBlockId}/slots.${slotContext.slotName}/${block.blockId}`
    : undefined;
  const scopedCanonicalKey = scopedId
    ? deriveCanonicalBlockKey(scopedId, locale)
    : undefined;
  const scopedCanonicalOverride =
    scopedCanonicalKey &&
    scopedCanonicalKey !== scopedId &&
    scopedCanonicalKey !== canonicalKey &&
    scopedCanonicalKey !== block.blockId
      ? overrides?.[scopedCanonicalKey]
      : undefined;
  const scopedExactOverride =
    scopedId && scopedId !== block.blockId ? overrides?.[scopedId] : undefined;

  const merged: BlockPresentation = {
    ...inferred,
    ...(block.presentation ?? {}),
    ...(effectiveGlobalOverride ?? {}),
    ...(aliasScopedOverride ?? {}),
    ...(pageScopedOverride ?? {}),
    ...(innerKeyOverride ?? {}),
    ...(canonicalOverride ?? {}),
    ...(exactOverride ?? {}),
    ...(scopedCanonicalOverride ?? {}),
    ...(scopedExactOverride ?? {}),
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

/** 结合页面明确 locale 与嵌套槽位上下文补齐跨语种 blockVariants 覆写，严格保持精确 blockId 优先于 canonicalKey。 */
export function applyLocaleBlockVariantOverrides(
  blocks: CompiledBlock[],
  locale: string,
  overrides?: Record<string, BlockPresentation>
): void {
  if (!overrides || Object.keys(overrides).length === 0) return;

  const applyOne = (
    block: CompiledBlock,
    slotContext?: { parentBlockId: string; slotName: string }
  ) => {
    const canonicalKey =
      block.canonicalKey ?? deriveCanonicalBlockKey(block.blockId, locale);
    const canonicalOverride =
      canonicalKey && canonicalKey !== block.blockId
        ? overrides[canonicalKey]
        : undefined;
    const exactOverride = overrides[block.blockId];
    const scopedId = slotContext
      ? `${slotContext.parentBlockId}/slots.${slotContext.slotName}/${block.blockId}`
      : undefined;
    const scopedCanonicalKey = scopedId
      ? deriveCanonicalBlockKey(scopedId, locale)
      : undefined;
    const scopedCanonicalOverride =
      scopedCanonicalKey &&
      scopedCanonicalKey !== scopedId &&
      scopedCanonicalKey !== canonicalKey &&
      scopedCanonicalKey !== block.blockId
        ? overrides[scopedCanonicalKey]
        : undefined;
    const scopedExactOverride =
      scopedId && scopedId !== block.blockId ? overrides[scopedId] : undefined;

    if (
      canonicalOverride ||
      scopedCanonicalOverride ||
      scopedExactOverride
    ) {
      const merged: BlockPresentation = {
        ...(block.presentation ?? {}),
        ...(canonicalOverride ?? {}),
        ...(exactOverride ?? {}),
        ...(scopedCanonicalOverride ?? {}),
        ...(scopedExactOverride ?? {}),
      };
      if (Object.keys(merged).length > 0) {
        block.presentation = merged;
      }
    }

    if (block.slots) {
      for (const [slotName, children] of Object.entries(block.slots)) {
        for (const child of children) {
          applyOne(child, { parentBlockId: block.blockId, slotName });
        }
      }
    }
  };

  for (const block of blocks) {
    applyOne(block);
  }
}
