import type { CompiledBlock, CompiledPage, ProductEntity } from "@siteforge/contracts";
import { pickLocalized, joinDistinct, toBlockImage, isBareModelCode, selectHeroMetrics, buildComparisonBlock } from "../shared";
import type { PageCompiler } from "../registry";

/** 首页：首屏、品牌墙、优势、系列目录、精选、选型、工厂、流程、FAQ 与询盘。 */
export const homePage: PageCompiler = {
  pageType: "home",
  compile(ctx) {
    const { dossier, baseDomain, industry, partnerBrands, catalogHref, categoryCounts, buildAlternates, locale, ui, brand, registeredName, orgSchema, makeRfqBlock, profileSummary, makeFactoryBlock, localHighlights, makeHighlightsBlock, makeProcessBlock, describeProductSummary, buildShowcaseBlock, deduplicateFaqEntries } = ctx;
    const pages: CompiledPage[] = [];
    const featuredProduct =
      dossier.products.find(
        (p) =>
          !isBareModelCode(pickLocalized(p.names, locale, p.slug), p.sku) &&
          (p.mediaAssets.length > 0 || p.specs.length > 0)
      ) ??
      dossier.products.find(
        (p) => !isBareModelCode(pickLocalized(p.names, locale, p.slug), p.sku)
      ) ??
      dossier.products[0];

    const homeMetrics = selectHeroMetrics(dossier, industry === "components" ? undefined : featuredProduct, locale);

    const rawSiteFaqs = dossier.products.flatMap((p) =>
      p.faqs.map((f, idx) => ({
        id: `${p.slug}-faq-${idx + 1}`,
        question: pickLocalized(f.question, locale),
        answer: pickLocalized(f.answer, locale),
      }))
    );
    const homeFaqs = deduplicateFaqEntries(rawSiteFaqs, 8);

    const heroMediaAsset =
      dossier.heroMedia ??
      featuredProduct?.mediaAssets.find((m) => m.isHero) ??
      featuredProduct?.mediaAssets[0] ??
      dossier.products.flatMap((p) => p.mediaAssets)[0] ??
      dossier.factoryMedia?.[0];
    const heroImage = toBlockImage(heroMediaAsset, locale, brand);
    // 同一图片出现在多个款式时，不能据此将主图绑定到任意一款。
    const matches = heroImage ? dossier.products.filter(product =>
      product.mediaAssets.some(asset => asset.path === heroImage.src)) : [];
    const heroProduct = matches.length === 1 ? matches[0] : undefined;

    const featuredName = featuredProduct
      ? pickLocalized(featuredProduct.names, locale)
      : "";
    const categoryHeadlinePart = dossier.categories
      .slice(0, 3)
      .map((c) => pickLocalized(c.names, locale))
      .filter(Boolean)
      .join(" · ");
    const computedHeroHeadline =
      pickLocalized(dossier.valueProposition?.headline, locale) ||
      (categoryHeadlinePart && dossier.categories.length > 1
        ? joinDistinct([brand, categoryHeadlinePart], " — ")
        : featuredName && !isBareModelCode(featuredName, featuredProduct?.sku)
        ? joinDistinct([brand, featuredName], " — ")
        : categoryHeadlinePart
          ? joinDistinct([brand, categoryHeadlinePart], " — ")
          : joinDistinct([brand, registeredName || featuredName], " — "));

    const featuredRawSummary = featuredProduct
      ? pickLocalized(featuredProduct.summaries, locale)
      : "";
    const computedHeroSubheadline =
      pickLocalized(dossier.valueProposition?.subheadline, locale) ||
      profileSummary ||
      (dossier.products.length === 1 && featuredRawSummary &&
      !isBareModelCode(featuredRawSummary, featuredProduct?.sku) &&
      featuredRawSummary !== featuredName
        ? featuredRawSummary
        : "") ||
      categoryHeadlinePart ||
      (featuredProduct ? describeProductSummary(featuredProduct) : brand);

    const heroSpotlightItems = Array.from(
      new Set(
        [
          ...localHighlights.slice(0, 4).map((h) => pickLocalized(h.title, locale)),
          ...dossier.categories
            .slice(0, 3)
            .map((c) => pickLocalized(c.names, locale)),
          ...dossier.trustSignals.certifications.slice(0, 3),
        ].filter(Boolean)
      )
    ).slice(0, 4);

    // 首页产品精选：优先带图片、有明确名称或带规格参数的代表款（最多 8 款，保持版面紧凑有设计感）
    const homeFeaturedProducts = [...dossier.products]
      .sort((a, b) => {
        const score = (p: ProductEntity) =>
          (p.mediaAssets.length > 0 ? 4 : 0) +
          (p.specs.length + (p.attributes?.length ?? 0) > 0 ? 2 : 0) +
          (!isBareModelCode(pickLocalized(p.names, locale, p.slug), p.sku) ? 1 : 0);
        return score(b) - score(a);
      })
      .slice(0, 8);

    const hasQuantitativeSpecs = dossier.products.some(
      (p) => p.specs.length > 0
    );

    const homeBlocks: CompiledBlock[] = [
      {
        blockId: `home-${locale}-hero`,
        blockType: "HeroMetricsBlock",
        props: {
          badge:
            dossier.trustSignals.certifications.join(" · ") ||
            (dossier.foundedYear ? (locale === "zh" ? "创立于 " : "Est. ") + dossier.foundedYear : undefined),
          headline: computedHeroHeadline,
          subheadline: computedHeroSubheadline,
          primaryCtaLabel: ui.requestQuote,
          primaryCtaHref: `/${locale}/contact`,
          secondaryCtaLabel: dossier.categories.length ? ui.viewCatalog : ui.about,
          secondaryCtaHref: catalogHref(locale),
          ...(dossier.categories.length > 1 ? {
            collectionLinks: dossier.categories.filter(cat => categoryCounts.has(cat.slug)).slice(0, 4).map(cat => ({
              label: pickLocalized(cat.names, locale, cat.slug),
              href: `/${locale}/categories/${cat.slug}`,
              count: categoryCounts.get(cat.slug)!,
            })),
          } : {}),
          ...(heroImage ? { heroImage } : {}),
          ...(heroProduct ? { featuredLink: {
            label: pickLocalized(heroProduct.names, locale, heroProduct.slug),
            sku: heroProduct.sku,
            href: `/${locale}/products/${heroProduct.slug}`,
          } } : {}),
          ...(heroSpotlightItems.length > 0
            ? {
                spotlightTitle: ui.spotlightTitle,
                highlights: heroSpotlightItems,
              }
            : {}),
          // 型号总数已在导语展示时不再生成重复指标，保留其余有效参数。
          metrics: homeMetrics.filter((m) => !(industry === "components" &&
            m.unit === "SKUs" && computedHeroSubheadline.split(/[^0-9]+/).includes(m.value))),
        },
        sourceFactRefs: ["brandName", "trustSignals.factoryMetrics", "categories", "products"],
      },
      ...(partnerBrands.length > 0
        ? [
            {
              blockId: `home-${locale}-brands`,
              blockType: "BrandLogoWallBlock",
              props: {
                heading: ui.brandsHeading,
                brands: partnerBrands,
                certifications: dossier.trustSignals.certifications,
                regions: dossier.trustSignals.clientRegions,
              },
              sourceFactRefs: ["partnerBrands", "trustSignals.certifications"],
            },
          ]
        : []),
      ...makeHighlightsBlock(`home-${locale}`, 6),
      ...(dossier.categories.length > 0
        ? [
            {
              blockId: `home-${locale}-categories`,
              blockType: "CategoryMatrixBlock",
              props: {
                heading: ui.categoriesHeading,
                unitLabel: ui.unitVerified,
                categories: dossier.categories.map((cat) => {
                  const catProducts = dossier.products.filter(
                    (p) => p.categorySlug === cat.slug
                  );
                  const catHeroAsset = catProducts
                    .flatMap((p) => p.mediaAssets)
                    .find(
                      (m) => m.path.startsWith("/") || m.path.startsWith("http")
                    );
                  const catName = pickLocalized(cat.names, locale, cat.slug);
                  const coverImage = toBlockImage(catHeroAsset, locale, catName);
                  const sampleNames = catProducts
                    .filter(
                      (p) =>
                        !isBareModelCode(
                          pickLocalized(p.names, locale, p.slug),
                          p.sku
                        )
                    )
                    .slice(0, 4)
                    .map((p) => pickLocalized(p.names, locale));
                  return {
                    slug: cat.slug,
                    name: catName,
                    description:
                      pickLocalized(cat.descriptions, locale) ||
                      catProducts
                        .slice(0, 5)
                        .map((p) => pickLocalized(p.names, locale))
                        .join(" / "),
                    productCount: catProducts.length,
                    href: `/${locale}/categories/${cat.slug}`,
                    ...(coverImage ? { coverImage } : {}),
                    ...(sampleNames.length > 0
                      ? { sampleTags: sampleNames }
                      : {}),
                  };
                }),
              },
              sourceFactRefs: ["categories", "products"],
            },
          ]
        : []),
      ...(dossier.products.length > 1 ||
      dossier.products.some(
        (p) => p.mediaAssets.length > 0 || (p.attributes?.length ?? 0) > 0
      )
        ? buildShowcaseBlock(
            `home-${locale}-showcase`,
            homeFeaturedProducts,
            ui.showcaseHeading,
            ui.showcaseSubheading
          )
        : []),
      ...(hasQuantitativeSpecs
        ? [
            buildComparisonBlock(
              `home-${locale}-comparison`,
              dossier.products
                .filter((p) => p.specs.length > 0)
                .slice(0, industry === "components" ? undefined : 12),
              locale,
              ui.comparisonHeading
            ),
          ]
        : []),
      makeFactoryBlock(`home-${locale}`),
      ...makeProcessBlock(`home-${locale}`),
      ...(homeFaqs.length > 0
        ? [
            {
              blockId: `home-${locale}-faq`,
              blockType: "BuyerFaqAccordionBlock",
              props: {
                heading: ui.faqHeading,
                groupName: `home-faq-${locale}`,
                items: homeFaqs,
              },
              sourceFactRefs: ["products[].faqs"],
            },
          ]
        : []),
      makeRfqBlock(`home-${locale}`),
    ];

    const homeSchemas: Array<Record<string, unknown>> = [orgSchema];
    if (homeFaqs.length > 0) {
      homeSchemas.push({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: homeFaqs.map((f) => ({
          "@type": "Question",
          name: f.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: f.answer,
          },
        })),
      });
    }

    pages.push({
      route: `/${locale}`,
      locale,
      pageType: "home",
      title: joinDistinct([brand, registeredName || (locale === "en" &&
        !/\p{Script=Han}/u.test(computedHeroHeadline) && computedHeroHeadline.length <= 60 ? computedHeroHeadline : "")], " | "),
      description: computedHeroSubheadline,
      canonicalUrl: `${baseDomain}/${locale}`,
      alternates: buildAlternates(""),
      blocks: homeBlocks,
      jsonLdGraph: homeSchemas,
    });
    return pages;
  },
};
