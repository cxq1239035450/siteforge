import type { CompiledBlock, CompiledPage } from "@siteforge/contracts";
import { pickLocalized, toBlockImage } from "../shared";
import type { PageCompiler } from "../registry";

/** 产品详情页：每款产品一页，含核验参数、工厂证明、FAQ 与带型号的询盘。 */
export const productPage: PageCompiler = {
  pageType: "product-detail",
  compile(ctx) {
    const { dossier, baseDomain, industry, buildAlternates, locale, ui, brand, makeRfqBlock, makeFactoryBlock, describeProductSummary, deduplicateFaqEntries } = ctx;
    const pages: CompiledPage[] = [];
    for (const prod of dossier.products) {
      const prodName = pickLocalized(prod.names, locale, prod.slug);
      const prodSummary = describeProductSummary(prod);
      const suffix = `/products/${prod.slug}`;
      const parent = dossier.categories.find(cat => cat.slug === prod.categorySlug);
      const categoryLink = parent ? {
        label: pickLocalized(parent.names, locale, parent.slug),
        href: `/${locale}/categories/${parent.slug}`,
      } : undefined;
      const prodHero =
        prod.mediaAssets.find((m) => m.isHero) ?? prod.mediaAssets[0];
      const prodHeroImage = toBlockImage(prodHero, locale, prodName);
      const prodGallery = prod.mediaAssets
        .map((m) => toBlockImage(m, locale, prodName))
        .filter((img): img is NonNullable<typeof img> => Boolean(img));

      const localizedSpecs = prod.specs.map((s) => ({
        key: s.key,
        label: pickLocalized(s.label, locale, s.key),
        value: s.value,
        unit: s.unit,
        verifiedSource: s.verifiedSource,
      }));
      const localizedAttributes = (prod.attributes ?? []).map((a) => ({
        key: a.key,
        label: pickLocalized(a.label, locale, a.key),
        value: pickLocalized(a.value, locale),
        verifiedSource: a.verifiedSource,
      }));

      const localizedFaqs = deduplicateFaqEntries(prod.faqs.map((f, i) => ({
        id: `${prod.slug}-${locale}-faq-${i + 1}`,
        question: pickLocalized(f.question, locale),
        answer: pickLocalized(f.answer, locale),
      })), prod.faqs.length);

      // 无款号且没有规格或属性的服装条目只代表产品线，向买家说明询价所需信息。
      const apparelWithoutDetails = industry === "apparel" && !localizedSpecs.length && !localizedAttributes.length;
      // 服装款式缺参数时同样改为询价引导，避免公开页面出现内部待补资料提示。
      const seriesOnly = apparelWithoutDetails && (locale === "zh" || locale === "en");
      const detailsHeading = seriesOnly ? (locale === "zh" ? "询价前准备" : "What to include in your request")
        : industry === "apparel" && !localizedSpecs.length && localizedAttributes.length && (locale === "zh" || locale === "en")
          ? (locale === "zh" ? "款式与配色" : "Style and colours") : ui.specsHeading;
      const prodBlocks: CompiledBlock[] = [
        {
          blockId: `prod-${prod.slug}-${locale}-hero`,
          blockType: "HeroMetricsBlock",
          props: {
            badge: prod.sku ? `SKU: ${prod.sku}` : undefined,
            headline: prodName,
            subheadline: prodSummary,
            primaryCtaLabel: ui.requestQuote,
            primaryCtaHref: `/${locale}/contact?product=${prod.slug}`,
            ...(categoryLink ? {
              secondaryCtaLabel: categoryLink.label,
              secondaryCtaHref: categoryLink.href,
            } : {}),
            ...(prodHeroImage ? { heroImage: prodHeroImage } : {}),
            ...(prod.applications.length > 0
              ? {
                  spotlightTitle: ui.spotlightTitle,
                  highlights: prod.applications.slice(0, 4),
                }
              : {}),
            metrics: localizedSpecs.slice(0, 4),
          },
          sourceFactRefs: [
            `products.${prod.slug}.names`,
            `products.${prod.slug}.specs`,
          ],
        },
        {
          blockId: `prod-${prod.slug}-${locale}-spectable`,
          blockType: "ProductSpecTableBlock",
          props: {
            heading: detailsHeading,
            caption: `${prodName} — ${detailsHeading}`,
            productName: prodName,
            sku: prod.sku,
            summary: seriesOnly
              ? prod.sku
                ? locale === "zh" ? "请附上款号、尺码分布、配色和预计数量，向工厂确认面料、工艺与打样安排。"
                  : "Share the style number, size breakdown, colours and estimated quantities to confirm fabric, construction and sampling with the factory."
                : locale === "zh" ? "这是系列概览。请附上参考款式、尺码和预计数量，向工厂确认具体规格与样品。"
                  : "This is a collection overview. Share a reference style, sizing and estimated quantities to check sample options and specifications with the factory."
              : prodSummary,
            applications: prod.applications,
            ...(prodGallery.length > 1 ? { gallery: prodGallery } : {}),
            specs: localizedSpecs,
            ...(localizedAttributes.length > 0
              ? { attributes: localizedAttributes }
              : {}),
            columnLabels: {
              parameter: ui.specColParam,
              value: ui.specColValue,
              source: ui.specColSource,
            },
            ...(!apparelWithoutDetails && localizedSpecs.length === 0 && localizedAttributes.length === 0
              ? { pendingLabel: `${ui.specsHeading}: ${ui.pending}` }
              : {}),
          },
          sourceFactRefs: [`products.${prod.slug}.names`, `products.${prod.slug}.specs`, `products.${prod.slug}.attributes`],
        },
        makeFactoryBlock(`prod-${prod.slug}-${locale}`),
        ...(localizedFaqs.length > 0
          ? [
              {
                blockId: `prod-${prod.slug}-${locale}-faq`,
                blockType: "BuyerFaqAccordionBlock",
                props: {
                  heading: ui.faqHeading,
                  groupName: `prod-faq-${prod.slug}-${locale}`,
                  items: localizedFaqs,
                },
                sourceFactRefs: [`products.${prod.slug}.faqs`],
              },
            ]
          : []),
        makeRfqBlock(`prod-${prod.slug}-${locale}`, {
          productName: prodName,
          sku: prod.sku ?? "",
          sourcePage: `/${locale}${suffix}`,
          specifications: [
            ...localizedSpecs.map((s) => [s.label, s.value, s.unit].filter(Boolean).join(" ")),
            ...localizedAttributes.map((a) => [a.label, a.value].join(" ")),
          ].join(" · "),
        }),
      ];

      const prodSchemas: Array<Record<string, unknown>> = [
        {
          "@context": "https://schema.org",
          "@type": "Product",
          name: prodName,
          description: prodSummary,
          ...(prod.sku ? { sku: prod.sku } : {}),
          ...(prodHeroImage && prodHeroImage.src.startsWith("http")
            ? { image: prodHeroImage.src }
            : prodHeroImage
              ? { image: `${baseDomain}${prodHeroImage.src}` }
              : {}),
          brand: { "@type": "Brand", name: brand },
          additionalProperty: [
            ...localizedSpecs.map((s) => ({
              "@type": "PropertyValue",
              name: s.label,
              value: s.unit ? `${s.value} ${s.unit}` : s.value,
            })),
            ...localizedAttributes.map((a) => ({
              "@type": "PropertyValue",
              name: a.label,
              value: a.value,
            })),
          ],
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
            ...(categoryLink ? [{
              "@type": "ListItem",
              position: 2,
              name: categoryLink.label,
              item: baseDomain + categoryLink.href,
            }] : []),
            {
              "@type": "ListItem",
              position: categoryLink ? 3 : 2,
              name: prodName,
              item: `${baseDomain}/${locale}${suffix}`,
            },
          ],
        },
      ];

      if (localizedFaqs.length > 0) {
        prodSchemas.push({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: localizedFaqs.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: { "@type": "Answer", text: f.answer },
          })),
        });
      }

      pages.push({
        route: `/${locale}${suffix}`,
        locale,
        pageType: "product-detail",
        title: `${prodName} | ${brand}`,
        description: prodSummary,
        canonicalUrl: `${baseDomain}/${locale}${suffix}`,
        alternates: buildAlternates(suffix),
        blocks: prodBlocks,
        jsonLdGraph: prodSchemas,
      });
    }
    return pages;
  },
};
