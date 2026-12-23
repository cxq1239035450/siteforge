import type { CompiledBlock, ProductEntity, EnterpriseDossier, TemplateBlueprint } from "@siteforge/contracts";
import { visibleMetrics } from "../factory-metrics";
import { resolveIndustryPages } from "../industry-pages";
import { getUi, pickLocalized, joinDistinct, toBlockImage, inferHighlightIcon, collectPartnerBrands, normalizeFaq, detectDossierIndustry } from "./shared";

/** 站点级编译上下文：一次计算、各页面模块共用的事实派生值。 */
export function createSiteContext(dossier: EnterpriseDossier, blueprint: TemplateBlueprint) {
  const baseDomain = dossier.domain.replace(/\/$/, "");
  const industry = detectDossierIndustry(dossier);
  const partnerBrands = collectPartnerBrands(dossier);
  const processSteps = dossier.processSteps ?? [];
  const hasAnyProductFaq = dossier.products.some((p) => p.faqs.length > 0);
  const faqPageEnabled =
    hasAnyProductFaq &&
    blueprint.pageLayouts.some(
      (layout) => layout.pageType === "faq" && layout.sections.length > 0
    );
  const highlights = dossier.highlights ?? [];
  const industryPages = resolveIndustryPages(dossier, blueprint, industry);
  // 行业版“关于”标签写的是工厂/资质，已有对应专题页时改用中性标签，避免导航出现同名入口。
  const plainAbout = industryPages.some((kind) => kind === "capability" || kind === "quality");

  /** 多系列目录定位到首页完整矩阵，单系列仍直接进入产品列表。 */
  const catalogHref = (locale: string) => dossier.categories.length > 1
    ? `/${locale}#catalog`
    : dossier.categories.length ? `/${locale}/categories/${dossier.categories[0].slug}` : `/${locale}/about`;
  const categoryCounts = new Map<string, number>();
  for (const product of dossier.products) {
    categoryCounts.set(product.categorySlug, (categoryCounts.get(product.categorySlug) ?? 0) + 1);
  }

  const buildAlternates = (suffixPath: string): Record<string, string> => {
    const alts: Record<string, string> = {};
    for (const loc of dossier.locales) {
      alts[loc] = `${baseDomain}/${loc}${suffixPath}`;
    }
    alts["x-default"] = `${baseDomain}/${dossier.defaultLocale}${suffixPath}`;
    return alts;
  };

  return { dossier, blueprint, baseDomain, industry, partnerBrands, processSteps, faqPageEnabled, highlights, industryPages, plainAbout, catalogHref, categoryCounts, buildAlternates };
}

export type SiteCompileContext = ReturnType<typeof createSiteContext>;

/** 语言级编译上下文：按语言准备文案与跨页面复用的区块构造器。 */
export function createLocaleContext(site: SiteCompileContext, locale: string) {
  const { dossier, industry, highlights, processSteps, baseDomain } = site;
  const ui = getUi(locale, industry);
  const brand = pickLocalized(dossier.brandName, locale, dossier.legalName);

  // 机构实体保留原始注册名，页面标题与摘要使用对应语言的品牌和主营业务。
  const registeredName = locale !== "zh" && /\p{Script=Han}/u.test(dossier.legalName) ? "" : dossier.legalName;
  const orgSchema: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: brand,
    ...(dossier.legalName ? { legalName: dossier.legalName } : {}),
    url: `${baseDomain}/${locale}`,
    ...(dossier.contact.email ? { email: dossier.contact.email } : {}),
    ...(dossier.contact.phone ? { telephone: dossier.contact.phone } : {}),
    ...(dossier.foundedYear
      ? { foundingDate: String(dossier.foundedYear) }
      : {}),
    address: dossier.contact.addresses.map((a) => ({
      "@type": "PostalAddress",
      addressCountry: a.countryCode,
      streetAddress: pickLocalized(a.fullAddress, locale),
    })),
  };

  const makeRfqBlock = (idPrefix: string, product?: { productName: string; sku: string; specifications: string; sourcePage: string }): CompiledBlock => ({
    blockId: `${idPrefix}-rfq`,
    blockType: "RfqInquiryFormBlock",
    props: {
      ...(product ? { product } : {}),
      heading: ui.inquiryHeading,
      subheading: ui.inquirySubheading,
      tenantId: dossier.tenantId,
      locale,
      contactEmail: dossier.contact.email,
      contactPhone: dossier.contact.phone,
      whatsapp: dossier.contact.whatsapp,
      emailLabel: ui.emailLabel,
      phoneLabel: ui.phoneLabel,
      formLabels: {
        requirementsLabel: ui.formReqLabel,
        requirementsHint: ui.formReqHint,
        submitLabel: ui.formSubmitLabel,
      },
      submitEndpoint: "/api/inquiries",
    },
    sourceFactRefs: ["contact.email", "contact.phone"],
  });

  const methodologyText = pickLocalized(
    dossier.trustSignals.manufacturingMethodology,
    locale
  );
  const profileSummary = pickLocalized(
    dossier.companyProfile?.summary,
    locale
  );
  const methodologyFromProfile = !methodologyText && Boolean(profileSummary);
  const factoryGallery = (dossier.factoryMedia ?? [])
    .map((m) => toBlockImage(m, locale, brand))
    .filter((img): img is NonNullable<typeof img> => Boolean(img));
  const factoryMetrics = visibleMetrics(dossier, locale)
    .slice(0, 8)
    .map((m) => ({
      label: pickLocalized(m.label, locale, m.key),
      value: m.value,
      unit: m.unit,
      verifiedSource: m.verifiedSource,
    }));

  const makeFactoryBlock = (idPrefix: string): CompiledBlock => ({
    blockId: `${idPrefix}-factory`,
    blockType: "FactoryProofGalleryBlock",
    props: {
      heading: ui.factoryProofHeading,
      legalName: dossier.legalName,
      foundedYear: dossier.foundedYear,
      methodology: methodologyText || profileSummary,
      certifications: dossier.trustSignals.certifications,
      clientRegions: dossier.trustSignals.clientRegions,
      regionHeading: ui.regionHeading,
      ...(factoryGallery.length > 0 ? { gallery: factoryGallery } : {}),
      ...(factoryMetrics.length > 0 ? { metrics: factoryMetrics } : {}),
      addresses: dossier.contact.addresses.map((a) => ({
        label: a.label,
        countryCode: a.countryCode,
        fullAddress: pickLocalized(a.fullAddress, locale),
      })),
    },
    sourceFactRefs: [
      "legalName",
      "trustSignals.certifications",
      "contact.addresses",
      ...(methodologyFromProfile ? ["companyProfile"] : []),
    ],
  });

  const localHighlights = highlights.filter(h => !/^Verified Manufacturing Strength \d+$/i.test(h.title[locale] ?? "") &&
      !/^Backed by .+ verified operational capability \(Source:/i.test(h.description[locale] ?? ""));

  const makeHighlightsBlock = (
    idPrefix: string,
    limit?: number
  ): CompiledBlock[] => {
    const subset = limit ? localHighlights.slice(0, limit) : localHighlights;
    return subset.length > 0
      ? [
          {
            blockId: `${idPrefix}-highlights`,
            blockType: "FeatureHighlightsBlock",
            props: {
              heading: ui.highlightsHeading,
              ...(profileSummary ? { intro: profileSummary } : {}),
              items: subset.map((h, idx) => {
                const title = pickLocalized(h.title, locale);
                const description = pickLocalized(h.description, locale);
                return {
                  title,
                  description,
                  verifiedSource: h.verifiedSource,
                  icon: inferHighlightIcon(title, description),
                  badge: String(idx + 1).padStart(2, "0"),
                };
              }),
            },
            sourceFactRefs: [
              "highlights",
              ...(profileSummary ? ["companyProfile"] : []),
            ],
          },
        ]
      : [];
  };

  const makeProcessBlock = (idPrefix: string): CompiledBlock[] =>
    processSteps.length > 0
      ? [
          {
            blockId: `${idPrefix}-process`,
            blockType: "ProcessTimelineBlock",
            props: {
              heading: ui.processHeading,
              steps: processSteps.map((s, idx) => ({
                stepNumber: String(idx + 1).padStart(2, "0"),
                title: pickLocalized(s.title, locale),
                description: pickLocalized(s.description, locale),
                verifiedSource: s.verifiedSource,
              })),
            },
            sourceFactRefs: ["processSteps"],
          },
        ]
      : [];

  const describeProductSummary = (prod: ProductEntity): string => {
    const prodName = pickLocalized(prod.names, locale, prod.slug);
    const rawSummary = pickLocalized(prod.summaries, locale).trim();
    if (
      rawSummary &&
      rawSummary.toLowerCase() !== prodName.toLowerCase() &&
      rawSummary.toLowerCase() !== (prod.sku ?? "").toLowerCase()
    ) {
      return rawSummary;
    }
    const cat = dossier.categories.find((c) => c.slug === prod.categorySlug);
    const catLabel = cat ? pickLocalized(cat.names, locale) : "";
    const specSnippets = [
      ...prod.specs.slice(0, 2).map(
        (s) =>
          `${pickLocalized(s.label, locale, s.key)}: ${s.value}${s.unit ? ` ${s.unit}` : ""}`
      ),
      ...(prod.attributes ?? []).slice(0, 2).map(
        (a) =>
          `${pickLocalized(a.label, locale, a.key)}: ${pickLocalized(a.value, locale)}`
      ),
    ].slice(0, 2);
    const appSnippet = prod.applications.slice(0, 3).join(" / ");
    return (
      joinDistinct([catLabel, ...specSnippets, appSnippet], " · ") ||
      joinDistinct([prodName, brand], " · ")
    );
  };

  const buildShowcaseBlock = (
    blockId: string,
    sourceProducts: ProductEntity[],
    heading: string,
    subheading?: string
  ): CompiledBlock[] => {
    if (sourceProducts.length === 0) return [];
    return [
      {
        blockId,
        blockType: "ProductShowcaseGridBlock",
        props: {
          heading,
          ...(subheading ? { subheading } : {}),
          ctaLabel: ui.showcaseCta,
          products: sourceProducts.map((prod) => {
            const prodName = pickLocalized(prod.names, locale, prod.slug);
            const cat = dossier.categories.find(
              (c) => c.slug === prod.categorySlug
            );
            const hero =
              prod.mediaAssets.find((m) => m.isHero) ?? prod.mediaAssets[0];
            const keyFacts = [
              ...prod.specs.slice(0, 3).map((s) => ({
                label: pickLocalized(s.label, locale, s.key),
                value: `${s.value}${s.unit ? ` ${s.unit}` : ""}`,
              })),
              ...(prod.attributes ?? []).slice(0, 3).map((a) => ({
                label: pickLocalized(a.label, locale, a.key),
                value: pickLocalized(a.value, locale),
              })),
            ].slice(0, 3);
            const img = toBlockImage(hero, locale, prodName);
            return {
              slug: prod.slug,
              ...(prod.sku ? { sku: prod.sku } : {}),
              ...(cat
                ? { categoryName: pickLocalized(cat.names, locale, cat.slug) }
                : {}),
              name: prodName,
              summary: describeProductSummary(prod),
              href: `/${locale}/products/${prod.slug}`,
              ...(img ? { image: img } : {}),
              tags: prod.applications.slice(0, 3),
              keyFacts,
            };
          }),
        },
        sourceFactRefs: ["products"],
      },
    ];
  };


  const deduplicateFaqEntries = (
    items: Array<{ id: string; question: string; answer: string }>,
    limit: number
  ) => {
    const seen = new Set<string>();
    const unique: Array<{ id: string; question: string; answer: string }> = [];
    for (const item of items) {
      const norm = normalizeFaq(item.question);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      unique.push(item);
      if (unique.length >= limit) break;
    }
    return unique;
  };

  return {
    ...site,
    locale,
    ui,
    brand,
    registeredName,
    orgSchema,
    makeRfqBlock,
    profileSummary,
    factoryGallery,
    factoryMetrics,
    makeFactoryBlock,
    localHighlights,
    makeHighlightsBlock,
    makeProcessBlock,
    describeProductSummary,
    buildShowcaseBlock,
    deduplicateFaqEntries,
  };
}

export type PageCompileContext = ReturnType<typeof createLocaleContext>;
