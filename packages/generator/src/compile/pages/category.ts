import type { CompiledBlock, CompiledPage } from "@siteforge/contracts";
import { resolveInnerPageLayout } from "../presentation";
import { pickLocalized, joinDistinct, buildComparisonBlock, toBlockImage } from "../shared";
import type { PageCompiler } from "../registry";

/** 分类页：每个产品系列一页，含同级系列切换、系列产品筛选与规格对比。 */
export const categoryPage: PageCompiler = {
  pageType: "category-index",
  compile(ctx) {
    const { dossier, blueprint, baseDomain, categoryCounts, buildAlternates, locale, ui, brand, makeRfqBlock, makeHighlightsBlock, makeResourceDownloadsBlock, makeCaseStudiesBlock, buildShowcaseBlock } = ctx;
    const innerLayout = resolveInnerPageLayout(
      { pageType: "category-index", route: `/${locale}/categories` },
      blueprint.innerPageLayouts
    );
    const requestedSections = new Set(innerLayout?.sections ?? []);
    const pages: CompiledPage[] = [];
    for (const cat of dossier.categories) {
      const catName = pickLocalized(cat.names, locale, cat.slug);
      const catProducts = dossier.products.filter(
        (p) => p.categorySlug === cat.slug
      );
      const suffix = `/categories/${cat.slug}`;
      const siblingCategories =
        dossier.categories.length > 1
          ? dossier.categories.map((sibling) => ({
              name: pickLocalized(sibling.names, locale, sibling.slug),
              href: `/${locale}/categories/${sibling.slug}`,
              count: categoryCounts.get(sibling.slug) ?? 0,
              active: sibling.slug === cat.slug,
            }))
          : undefined;

      const catWithSpecs = catProducts.filter((p) => p.specs.length > 0);
      const catCoverAsset = catProducts.flatMap((p) => p.mediaAssets)[0];
      const catHeroImage = toBlockImage(catCoverAsset, locale, catName);
      const catHeroBlocks: CompiledBlock[] = requestedSections.has("HeroMetricsBlock")
        ? [
            {
              blockId: `cat-${cat.slug}-${locale}-hero`,
              blockType: "HeroMetricsBlock",
              props: {
                badge: ui.eyebrows.CategoryMatrixBlock,
                headline: catName,
                subheadline:
                  pickLocalized(cat.descriptions, locale) || ui.showcaseSubheading,
                primaryCtaLabel: ui.requestQuote,
                primaryCtaHref: `/${locale}/contact`,
                ...(catHeroImage ? { heroImage: catHeroImage } : {}),
                metrics: [
                  {
                    label: ui.unitVerified,
                    value: String(catProducts.length),
                    verifiedSource: "dossier.json#categories",
                  },
                ],
              },
              sourceFactRefs: ["categories", "products"],
            },
          ]
        : [];
      const catBlocks: CompiledBlock[] = [
        ...catHeroBlocks,
        ...buildShowcaseBlock(
          `cat-${cat.slug}-${locale}-showcase`,
          catProducts,
          catName,
          pickLocalized(cat.descriptions, locale) || ui.showcaseSubheading,
          {
            eyebrow: ui.eyebrows.CategoryMatrixBlock,
            ...(siblingCategories ? { siblingCategories } : {}),
          }
        ),
        ...(catWithSpecs.length > 0
          ? [
              buildComparisonBlock(
                `cat-${cat.slug}-${locale}-matrix`,
                catWithSpecs,
                locale,
                `${catName} — ${ui.comparisonHeading}`,
                dossier.categories
              ),
            ]
          : []),
        ...(requestedSections.has("FeatureHighlightsBlock")
          ? makeHighlightsBlock(`cat-${cat.slug}-${locale}`, 4)
          : []),
        ...(requestedSections.has("CaseStudiesBlock")
          ? makeCaseStudiesBlock(`cat-${cat.slug}-${locale}`)
          : []),
        ...(requestedSections.has("ResourceDownloadsBlock")
          ? makeResourceDownloadsBlock(`cat-${cat.slug}-${locale}`)
          : []),
        makeRfqBlock(`cat-${cat.slug}-${locale}`),
      ];

      pages.push({
        route: `/${locale}${suffix}`,
        locale,
        pageType: "category-index",
        title: `${catName} | ${brand}`,
        description: joinDistinct([catName, brand, pickLocalized(cat.descriptions, locale) ||
          catProducts.slice(0, 3).map(product => pickLocalized(product.names, locale)).join(" / ")], " · "),
        canonicalUrl: `${baseDomain}/${locale}${suffix}`,
        alternates: buildAlternates(suffix),
        blocks: catBlocks,
        jsonLdGraph: [
          {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: catName,
            url: `${baseDomain}/${locale}${suffix}`,
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              {
                "@type": "ListItem",
                position: 1,
                name: ui.home,
                item: `${baseDomain}/${locale}`,
              },
              {
                "@type": "ListItem",
                position: 2,
                name: catName,
                item: `${baseDomain}/${locale}${suffix}`,
              },
            ],
          },
        ],
      });
    }
    return pages;
  },
};
