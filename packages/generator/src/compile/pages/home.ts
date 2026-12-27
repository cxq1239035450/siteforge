import type { CompiledBlock, CompiledPage, ProductEntity } from "@siteforge/contracts";
import { resolveBlockOverride } from "../overrides";
import { pickLocalized, joinDistinct, toBlockImage, isBareModelCode, selectHeroMetrics, buildComparisonBlock } from "../shared";
import type { PageCompiler } from "../registry";

/** 首页：首屏、品牌墙、优势、系列目录、精选、选型、工厂、流程、FAQ 与询盘。 */
export const homePage: PageCompiler = {
  pageType: "home",
  compile(ctx) {
    const { dossier, blueprint, baseDomain, industry, partnerBrands, catalogHref, categoryCounts, buildAlternates, locale, ui, sectionSubtitle, brand, registeredName, orgSchema, makeRfqBlock, methodologyText, profileSummary, factoryGallery, makeFactoryBlock, localHighlights, makeHighlightsBlock, makeProcessBlock, makeCaseStudiesBlock, makeResourceDownloadsBlock, makeTestimonialsBlock, makeMediaStoryBlock, describeProductSummary, buildShowcaseBlock, deduplicateFaqEntries } = ctx;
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

    const isVerifiedRasterImage = <T extends { src: string; alt: string; width: number; height: number }>(
      img: T | undefined
    ): img is T =>
      Boolean(img && !/\.svg(?:[?#]|$)/i.test(img.src));

    const badgeText =
      dossier.trustSignals.certifications.join(" · ") ||
      (dossier.foundedYear
        ? (locale === "zh" ? "创立于 " : locale === "vi" ? "Thành lập " : "Est. ") +
          dossier.foundedYear
        : undefined);

    // 当设计令牌显式关闭首屏轮播（heroCarousel === false）时不编译冗余 slides，保持 site.json 精简且避免守卫扫描幽灵轮播；
    // 若 blockOverrides 显式启用轮播或提供单帧覆写，则开放基础帧构建供覆写引擎合并。
    const heroBlockId = `home-${locale}-hero`;
    const homeHeroOverride = resolveBlockOverride(
      { blockId: heroBlockId },
      locale,
      blueprint.blockOverrides
    );
    const hasBlockOverrides = Boolean(
      blueprint.blockOverrides && Object.keys(blueprint.blockOverrides).length > 0
    );
    const emitSlideKeys = Boolean(
      homeHeroOverride ||
        hasBlockOverrides ||
        blueprint.designTokens.headerLayout ||
        blueprint.designTokens.surfaceMood ||
        blueprint.designTokens.storefrontSkeleton ||
        blueprint.innerPageLayouts
    );
    const hasSlideOverrides = Boolean(homeHeroOverride?.slides?.length);
    const allowSlides =
      blueprint.designTokens?.heroCarousel !== false ||
      homeHeroOverride?.carouselMode === "on" ||
      hasSlideOverrides;
    const candidateSlides: Array<{
      id: string;
      slideKey?: string;
      eyebrow?: string;
      headline: string;
      subheadline?: string;
      ctaLabel: string;
      ctaHref: string;
      secondaryCtaLabel?: string;
      secondaryCtaHref?: string;
      image: NonNullable<typeof heroImage>;
    }> = [];
    const usedSlideImages = new Set<string>();
    const pushSlide = (slide: (typeof candidateSlides)[number]) => {
      if (candidateSlides.length >= 4 || usedSlideImages.has(slide.image.src)) return;
      usedSlideImages.add(slide.image.src);
      candidateSlides.push(slide);
    };

    if (allowSlides) {
      if (isVerifiedRasterImage(heroImage)) {
        pushSlide({
          id: `home-${locale}-slide-hero`,
          ...(emitSlideKeys ? { slideKey: "slide-hero" } : {}),
          ...(badgeText ? { eyebrow: badgeText } : {}),
          headline: computedHeroHeadline,
          subheadline: computedHeroSubheadline,
          ctaLabel: ui.requestQuote,
          ctaHref: `/${locale}/contact`,
          secondaryCtaLabel: dossier.categories.length ? ui.viewCatalog : ui.about,
          secondaryCtaHref: catalogHref(locale),
          image: heroImage,
        });
      }

      const factorySlidePhoto = factoryGallery.find(
        (img) => isVerifiedRasterImage(img) && !usedSlideImages.has(img.src)
      );
      if (factorySlidePhoto) {
        pushSlide({
          id: `home-${locale}-slide-factory`,
          ...(emitSlideKeys ? { slideKey: "slide-factory" } : {}),
          eyebrow: ui.eyebrows.FactoryProofGalleryBlock,
          headline: ui.factoryProofHeading,
          subheadline:
            methodologyText ||
            profileSummary ||
            dossier.trustSignals.certifications.join(" · ") ||
            computedHeroSubheadline,
          ctaLabel: ui.about,
          ctaHref: `/${locale}/about`,
          secondaryCtaLabel: ui.requestQuote,
          secondaryCtaHref: `/${locale}/contact`,
          image: factorySlidePhoto,
        });
      }

      // 优先覆盖不同产品分类的实拍主图，再补充代表产品实拍图。
      const seenSlideCategories = new Set<string>();
      const orderedSlideProducts = [
        ...homeFeaturedProducts.filter((p) => {
          if (seenSlideCategories.has(p.categorySlug)) return false;
          seenSlideCategories.add(p.categorySlug);
          return true;
        }),
        ...homeFeaturedProducts,
      ];
      for (const prod of orderedSlideProducts) {
        if (candidateSlides.length >= 4) break;
        const prodName = pickLocalized(prod.names, locale, prod.slug);
        const asset = prod.mediaAssets.find((m) => m.isHero) ?? prod.mediaAssets[0];
        const img = toBlockImage(asset, locale, prodName);
        if (!isVerifiedRasterImage(img) || usedSlideImages.has(img.src)) continue;
        const cat = dossier.categories.find((c) => c.slug === prod.categorySlug);
        const catLabel = cat ? pickLocalized(cat.names, locale, cat.slug) : "";
        const productSlideKey = `slide-${prod.slug}`.slice(0, 80).replace(/-+$/, "");
        pushSlide({
          id: `home-${locale}-slide-${prod.slug}`,
          ...(emitSlideKeys ? { slideKey: productSlideKey } : {}),
          eyebrow:
            joinDistinct([catLabel, prod.sku], " · ") ||
            ui.eyebrows.ProductShowcaseGridBlock,
          headline: prodName,
          subheadline: describeProductSummary(prod),
          ctaLabel: ui.showcaseCta,
          ctaHref: `/${locale}/products/${prod.slug}`,
          secondaryCtaLabel: ui.requestQuote,
          secondaryCtaHref: `/${locale}/contact?product=${prod.slug}`,
          image: img,
        });
      }
    }

    const compiledSlides =
      allowSlides &&
      (candidateSlides.length >= 2 || (hasSlideOverrides && candidateSlides.length >= 1))
        ? candidateSlides
        : undefined;

    const brandsSubheading = sectionSubtitle(["BrandLogoWallBlock", "brands"]);
    const categoriesSubheading = sectionSubtitle(["CategoryMatrixBlock", "categories"]);
    const comparisonCaption = sectionSubtitle(["ComparisonMatrixBlock", "comparison"]);

    const homeBlocks: CompiledBlock[] = [
      {
        blockId: `home-${locale}-hero`,
        blockType: "HeroMetricsBlock",
        props: {
          badge: badgeText,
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
          ...(compiledSlides ? { slides: compiledSlides } : {}),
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
                ...(brandsSubheading ? { subheading: brandsSubheading } : {}),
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
                ...(categoriesSubheading ? { subheading: categoriesSubheading } : {}),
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
              ui.comparisonHeading,
              dossier.categories,
              comparisonCaption
            ),
          ]
        : []),
      makeFactoryBlock(`home-${locale}`),
      ...makeProcessBlock(`home-${locale}`),
      ...makeCaseStudiesBlock(`home-${locale}`),
      ...makeMediaStoryBlock(`home-${locale}`),
      ...makeResourceDownloadsBlock(`home-${locale}`),
      ...makeTestimonialsBlock(`home-${locale}`),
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
