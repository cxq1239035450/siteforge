import {
  isVerifiedRealPhoto,
  type CompiledBlock,
  type CompiledPage,
  type IndustryKind,
  type ProductEntity,
} from "@siteforge/contracts";
import {
  FLUID_CONTROL_ATTRIBUTE_TEMPLATES,
  INDUSTRY_ATTRIBUTE_TEMPLATES,
  classifyProductTier,
  type IndustryAttributeTemplate,
} from "../../readiness";
import { resolveInnerPageLayout } from "../presentation";
import {
  normalizeSubVertical,
  pickLocalized,
  toBlockImage,
  type IndustrySubVertical,
} from "../shared";
import type { PageCompiler } from "../registry";

/** 解析当前行业与细分领域的必备核心规格模板，用于规格前置排序与就绪度一致。 */
export function resolveIndustryAttributeTemplates(
  industry: IndustryKind,
  subVertical?: IndustrySubVertical | string
): readonly IndustryAttributeTemplate[] {
  const normalizedSub = normalizeSubVertical(subVertical) ?? "default";
  if (industry === "industrial" && normalizedSub === "valve-fluid") {
    return FLUID_CONTROL_ATTRIBUTE_TEMPLATES;
  }
  return INDUSTRY_ATTRIBUTE_TEMPLATES[industry] ?? INDUSTRY_ATTRIBUTE_TEMPLATES.general;
}

/** 按行业属性模板将核心必备规格前置排序，完整保留全部档案参数且兼容旧版编译快照。 */
export function orderSpecsByIndustryTemplates<
  T extends { key: string; label: string; value: string; unit?: string; verifiedSource: string }
>(
  specs: T[],
  rawSpecs: ProductEntity["specs"],
  industry: IndustryKind,
  subVertical?: IndustrySubVertical | string
): T[] {
  if (specs.length <= 1) return specs;
  const templates = resolveIndustryAttributeTemplates(industry, subVertical);
  return specs
    .map((spec, idx) => {
      const raw = rawSpecs[idx];
      const searchText = [
        spec.key,
        spec.label,
        raw?.label.zh ?? "",
        raw?.label.en ?? "",
      ].join(" ");
      const templateRank = templates.findIndex((tpl) =>
        tpl.patterns.some((re) => re.test(searchText))
      );
      return {
        spec,
        idx,
        rank: templateRank === -1 ? templates.length : templateRank,
      };
    })
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
    .map((item) => item.spec);
}

/** 按三档产品就绪层级生成不含内部“待补充”字样的买家询价引导摘要，兼容中英越三语与全行业。 */
function buildInquiryGuidanceCopy(
  prod: ProductEntity,
  tier: ReturnType<typeof classifyProductTier>,
  industry: IndustryKind,
  locale: string
): { heading: string; summary: string } {
  const heading =
    locale === "zh"
      ? "询价前准备"
      : locale === "vi"
        ? "Thông tin nên gửi khi hỏi giá"
        : "What to include in your request";

  if (industry === "apparel") {
    const summary = prod.sku
      ? locale === "zh"
        ? "请附上款号、尺码分布、配色和预计数量，向工厂确认面料、工艺与打样安排。"
        : locale === "vi"
          ? "Vui lòng gửi mã mẫu, bảng size, phối màu và số lượng dự kiến để xác nhận vải, kỹ thuật may và làm mẫu."
          : "Share the style number, size breakdown, colours and estimated quantities to confirm fabric, construction and sampling with the factory."
      : locale === "zh"
        ? "这是系列概览。请附上参考款式、尺码和预计数量，向工厂确认具体规格与样品。"
        : locale === "vi"
          ? "Đây là tổng quan bộ sưu tập. Vui lòng gửi mẫu tham khảo, bảng size và số lượng dự kiến để nhận tư vấn."
          : "This is a collection overview. Share a reference style, sizing and estimated quantities to check sample options and specifications with the factory.";
    return { heading, summary };
  }

  if (tier === "series-only") {
    const summary =
      locale === "zh"
        ? "这是系列概览。请告知应用场景、关键尺寸或性能要求及预计采购量，工程师将为您匹配对应机型与规格书。"
        : locale === "vi"
          ? "Đây là tổng quan dòng sản phẩm. Vui lòng chia sẻ ứng dụng, kích thước hoặc yêu cầu kỹ thuật để kỹ sư đề xuất model phù hợp."
          : "This is a series overview. Share your application, target dimensions or performance criteria and estimated volume to receive matched datasheets.";
    return { heading, summary };
  }

  const summary =
    locale === "zh"
      ? "请在询盘中注明型号、应用场景、关键尺寸/材质偏好与预计采购数量，工厂工程师将提供对应规格确认与报价。"
      : locale === "vi"
        ? "Vui lòng nêu rõ model, ứng dụng, kích thước hoặc vật liệu mong muốn và số lượng dự kiến để nhận bảng thông số và báo giá."
        : "Share the model code, application, key dimension or material requirements and target quantity to receive verified specifications and a direct quote.";
  return { heading, summary };
}

/** 产品详情页：每款产品一页，含核验参数、画廊、关联推荐、工厂证明、FAQ 与带型号的询盘。 */
export const productPage: PageCompiler = {
  pageType: "product-detail",
  compile(ctx) {
    const { dossier, blueprint, baseDomain, industry, subVertical, buildAlternates, locale, ui, brand, makeRfqBlock, makeFactoryBlock, makeProcessBlock, makeCaseStudiesBlock, makeResourceDownloadsBlock, describeProductSummary, deduplicateFaqEntries } = ctx;
    const preserveLegacySpecOrder =
      !blueprint.designTokens.headerLayout &&
      !blueprint.designTokens.surfaceMood &&
      !blueprint.designTokens.storefrontSkeleton &&
      !blueprint.innerPageLayouts &&
      !dossier.subVertical &&
      !blueprint.subVertical;
    const innerLayout = resolveInnerPageLayout(
      { pageType: "product-detail", route: `/${locale}/products` },
      blueprint.innerPageLayouts
    );
    const requestedSections = new Set(innerLayout?.sections ?? []);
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
      // Product JSON-LD image 严格限定已核验实拍图，严禁生成图（generated）与合成图（composite）进入结构化数据。
      const verifiedSchemaPhoto =
        prod.mediaAssets.find((m) => m.isHero && isVerifiedRealPhoto(m)) ??
        prod.mediaAssets.find((m) => isVerifiedRealPhoto(m));
      const verifiedSchemaImage = toBlockImage(verifiedSchemaPhoto, locale, prodName);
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
      // 按行业核心属性模板优先排序首屏核心参数与 Product JSON-LD additionalProperty，
      // 同时保持 ProductSpecTableBlock.specs 与询盘预填参数按档案原序对齐交付门禁并维持旧快照零漂移。
      const templatePrioritizedSpecs = preserveLegacySpecOrder
        ? localizedSpecs
        : orderSpecsByIndustryTemplates(localizedSpecs, prod.specs, industry, subVertical);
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

      const tier = classifyProductTier(prod, industry);
      const withoutDetails = !localizedSpecs.length && !localizedAttributes.length;
      const guidance = withoutDetails ? buildInquiryGuidanceCopy(prod, tier, industry, locale) : undefined;
      const detailsHeading = guidance
        ? guidance.heading
        : industry === "apparel" && !localizedSpecs.length && localizedAttributes.length && (locale === "zh" || locale === "en")
          ? (locale === "zh" ? "款式与配色" : "Style and colours")
          : ui.specsHeading;

      // 关联同分类/同目录核验产品（最多 4 款），避免详情页成为浏览死胡同。
      const relatedCandidates = [
        ...dossier.products.filter((other) => other.slug !== prod.slug && other.categorySlug === prod.categorySlug),
        ...dossier.products.filter((other) => other.slug !== prod.slug && other.categorySlug !== prod.categorySlug),
      ].sort((a, b) => {
        const score = (item: ProductEntity) =>
          (item.categorySlug === prod.categorySlug ? 10 : 0) +
          (item.mediaAssets.length > 0 ? 4 : 0) +
          (item.specs.length + (item.attributes?.length ?? 0) > 0 ? 2 : 0);
        return score(b) - score(a);
      });
      const relatedProducts = relatedCandidates.slice(0, 4).map((rel) => {
        const relName = pickLocalized(rel.names, locale, rel.slug);
        const relHero = rel.mediaAssets.find((m) => m.isHero) ?? rel.mediaAssets[0];
        const relImg = toBlockImage(relHero, locale, relName);
        const relKeyFacts = [
          ...rel.specs.slice(0, 2).map((s) => ({
            label: pickLocalized(s.label, locale, s.key),
            value: `${s.value}${s.unit ? ` ${s.unit}` : ""}`,
          })),
          ...(rel.attributes ?? []).slice(0, 2).map((a) => ({
            label: pickLocalized(a.label, locale, a.key),
            value: pickLocalized(a.value, locale),
          })),
        ].slice(0, 2);
        return {
          slug: rel.slug,
          ...(rel.sku ? { sku: rel.sku } : {}),
          name: relName,
          summary: describeProductSummary(rel),
          href: `/${locale}/products/${rel.slug}`,
          ...(relImg ? { image: relImg } : {}),
          ...(relKeyFacts.length > 0 ? { keyFacts: relKeyFacts } : {}),
        };
      });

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
            ...(prodGallery.length >= 1 ? { galleryImages: prodGallery } : {}),
            ...(prod.applications.length > 0
              ? {
                  spotlightTitle: ui.spotlightTitle,
                  highlights: prod.applications.slice(0, 4),
                }
              : {}),
            metrics: templatePrioritizedSpecs.slice(0, 4),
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
            summary: guidance ? guidance.summary : prodSummary,
            applications: prod.applications,
            ...(prodGallery.length >= 1 ? { gallery: prodGallery } : {}),
            specs: localizedSpecs,
            ...(localizedAttributes.length > 0
              ? { attributes: localizedAttributes }
              : {}),
            columnLabels: {
              parameter: ui.specColParam,
              value: ui.specColValue,
              source: ui.specColSource,
            },
            ...(relatedProducts.length > 0 ? { relatedProducts } : {}),
          },
          sourceFactRefs: [`products.${prod.slug}.names`, `products.${prod.slug}.specs`, `products.${prod.slug}.attributes`],
        },
        makeFactoryBlock(`prod-${prod.slug}-${locale}`),
        ...(requestedSections.has("ProcessTimelineBlock")
          ? makeProcessBlock(`prod-${prod.slug}-${locale}`)
          : []),
        ...(requestedSections.has("CaseStudiesBlock")
          ? makeCaseStudiesBlock(`prod-${prod.slug}-${locale}`)
          : []),
        ...(requestedSections.has("ResourceDownloadsBlock")
          ? makeResourceDownloadsBlock(`prod-${prod.slug}-${locale}`, prod.slug)
          : []),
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

      // Product JSON-LD 强制输出已核验款号（非纯系列概览项回退 slug）且仅输出通过 isVerifiedRealPhoto 的实拍图；
      // 无真实标价不输出 Offer，无真实评价不输出 AggregateRating。
      const resolvedSchemaSku =
        prod.sku?.trim() || (tier !== "series-only" ? prod.slug : undefined);
      const prodSchemas: Array<Record<string, unknown>> = [
        {
          "@context": "https://schema.org",
          "@type": "Product",
          name: prodName,
          description: prodSummary,
          ...(resolvedSchemaSku ? { sku: resolvedSchemaSku } : {}),
          ...(verifiedSchemaImage && verifiedSchemaImage.src.startsWith("http")
            ? { image: verifiedSchemaImage.src }
            : verifiedSchemaImage
              ? { image: `${baseDomain}${verifiedSchemaImage.src}` }
              : {}),
          brand: { "@type": "Brand", name: brand },
          additionalProperty: [
            ...templatePrioritizedSpecs.map((s) => ({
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
