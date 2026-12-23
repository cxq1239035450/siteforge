import type { CompiledBlock, IndustryKind, DesignTokens, BlockPresentation } from "@siteforge/contracts";

/** 结合设计令牌、骨架与行业特征为高频区块分配差异化版式变体，并优先应用蓝图显式覆写。 */
export function resolveDefaultBlockPresentation(
  block: CompiledBlock,
  tokens: DesignTokens,
  industry: IndustryKind,
  overrides?: Record<string, BlockPresentation>
): BlockPresentation | undefined {
  const inferred: BlockPresentation = {};
  const mood = tokens.surfaceMood;
  const skeleton = tokens.storefrontSkeleton;
  const typo = tokens.typographyMood;

  switch (block.blockType) {
    case "HeroMetricsBlock": {
      if (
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
      } else if (skeleton === "industrial-precision" || (industry === "components" && tokens.density === "compact")) {
        inferred.variant = "compact-list";
      } else if (mood === "dark-tech" || (photoCount >= 4 && tokens.heroVariant === "bento-showcase")) {
        inferred.variant = "asymmetric-feature";
      }
      break;
    }
    case "FeatureHighlightsBlock": {
      if (skeleton === "brand-catalogue" || mood === "warm-editorial" || typo === "editorial-serif") {
        inferred.variant = "numbered-editorial";
      } else if (mood === "dark-tech" || skeleton === "conversion-landing" || tokens.heroVariant === "bento-showcase") {
        inferred.variant = "bento-grid";
      }
      break;
    }
    case "CategoryMatrixBlock": {
      const cats = (block.props as { categories?: Array<{ coverImage?: unknown }> }).categories ?? [];
      const hasCovers = cats.some((c) => Boolean(c.coverImage));
      if ((skeleton === "brand-catalogue" || mood === "warm-editorial") && hasCovers) {
        inferred.variant = "editorial-tiles";
      } else if (skeleton === "industrial-precision" || mood === "industrial-grid") {
        inferred.variant = "compact-directory";
      }
      break;
    }
    case "FactoryProofGalleryBlock": {
      if (mood === "warm-editorial" || typo === "editorial-serif") {
        inferred.variant = "editorial-dossier";
      } else if (mood === "industrial-grid" || mood === "dark-tech" || skeleton === "conversion-landing") {
        inferred.variant = "split-showcase";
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
    default:
      break;
  }

  const merged: BlockPresentation = {
    ...inferred,
    ...(block.presentation ?? {}),
    ...(overrides?.[block.blockType] ?? {}),
    ...(overrides?.[block.blockId] ?? {}),
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}
