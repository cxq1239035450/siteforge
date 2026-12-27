import type {
  CompiledBlock,
  CompiledPage,
  CustomBlockPlacement,
  EnterpriseDossier,
  ProductEntity,
  SiteArticle,
  TemplateBlueprint,
} from "@siteforge/contracts";
import { visibleMetrics } from "../factory-metrics";
import { resolveIndustryPages } from "../industry-pages";
import {
  resolveDossierUi,
  pickLocalized,
  pickStrictLocalized,
  resolveSectionCopyEntry,
  joinDistinct,
  toBlockImage,
  inferHighlightIcon,
  collectPartnerBrands,
  normalizeFaq,
  detectDossierIndustry,
  detectDossierSubVertical,
} from "./shared";

/** 站点级编译上下文：一次计算、各页面模块共用的事实派生值。 */
export function createSiteContext(
  dossier: EnterpriseDossier,
  blueprint: TemplateBlueprint,
  articles: SiteArticle[] = []
) {
  const publishedArticles = articles.filter((article) => article.status === "published");
  const baseDomain = dossier.domain.replace(/\/$/, "");
  const industry = detectDossierIndustry(dossier);
  const subVertical = detectDossierSubVertical(dossier, industry, blueprint.subVertical);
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

  return {
    dossier,
    blueprint,
    articles,
    publishedArticles,
    baseDomain,
    industry,
    subVertical,
    partnerBrands,
    processSteps,
    faqPageEnabled,
    highlights,
    industryPages,
    plainAbout,
    catalogHref,
    categoryCounts,
    buildAlternates,
  };
}

export type SiteCompileContext = ReturnType<typeof createSiteContext>;

/** 语言级编译上下文：按语言与统一行业子画像准备文案与跨页面复用的区块构造器。 */
export function createLocaleContext(site: SiteCompileContext, locale: string) {
  const { dossier, blueprint, industry, highlights, processSteps, baseDomain } = site;
  const legacySubVerticalCopy =
    !blueprint.designTokens.headerLayout &&
    !blueprint.designTokens.surfaceMood &&
    !blueprint.designTokens.storefrontSkeleton &&
    !blueprint.innerPageLayouts &&
    !dossier.subVertical &&
    !blueprint.subVertical;
  const mergedSectionCopy = blueprint.sectionCopy
    ? { ...(dossier.sectionCopy ?? {}), ...blueprint.sectionCopy }
    : dossier.sectionCopy;
  const ui = resolveDossierUi(dossier, locale, industry, {
    legacySubVerticalCopy,
    subVerticalOverride: blueprint.subVertical,
    sectionCopy: blueprint.sectionCopy,
    rfqCopy: blueprint.rfqCopy,
  });
  const sectionSubtitle = (keys: readonly string[]) =>
    pickStrictLocalized(resolveSectionCopyEntry(mergedSectionCopy, keys)?.subtitle, locale);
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
      checklistTitle: ui.checklistTitle,
      checklistItems: ui.checklistItems,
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

  const makeProcessBlock = (idPrefix: string): CompiledBlock[] => {
    const processSubheading = sectionSubtitle(["ProcessTimelineBlock", "process"]);
    return processSteps.length > 0
      ? [
          {
            blockId: `${idPrefix}-process`,
            blockType: "ProcessTimelineBlock",
            props: {
              heading: ui.processHeading,
              ...(processSubheading ? { subheading: processSubheading } : {}),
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
  };

  const makeCaseStudiesBlock = (idPrefix: string): CompiledBlock[] => {
    const studies = dossier.caseStudies ?? [];
    if (studies.length === 0) return [];
    const items = studies
      .map((cs) => {
        const title = pickLocalized(cs.title, locale);
        const summary = pickLocalized(cs.summary, locale);
        const outcome = pickLocalized(cs.outcome, locale);
        if (!title || !summary || !outcome) return null;
        const img = toBlockImage(cs.image, locale, title);
        const relatedProd = cs.relatedProductSlug
          ? dossier.products.find((p) => p.slug === cs.relatedProductSlug)
          : undefined;
        return {
          id: cs.id,
          title,
          industry: pickLocalized(cs.industry, locale, dossier.industry ?? "Industrial"),
          summary,
          outcome,
          ...(cs.metrics?.length
            ? {
                metrics: cs.metrics.map((m) => ({
                  label: pickLocalized(m.label, locale),
                  value: m.value,
                })),
              }
            : {}),
          ...(img ? { image: img } : {}),
          ...(relatedProd ? { href: `/${locale}/products/${relatedProd.slug}` } : {}),
          verifiedSource: cs.verifiedSource,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (items.length === 0) return [];
    return [
      {
        blockId: `${idPrefix}-cases`,
        blockType: "CaseStudiesBlock",
        props: {
          heading: ui.caseStudiesHeading,
          subheading: ui.caseStudiesSubheading,
          items,
        },
        sourceFactRefs: ["caseStudies"],
      },
    ];
  };

  const makeResourceDownloadsBlock = (idPrefix: string, productSlug?: string): CompiledBlock[] => {
    const resources = dossier.resources ?? [];
    if (resources.length === 0) return [];
    const items = resources
      .map((r) => {
        const title = pickLocalized(r.title, locale);
        if (!title) return null;
        let href = r.href
          ? r.href.startsWith(`/${locale}/`) || r.href.startsWith("/media/") || r.href.startsWith("http")
            ? r.href
            : r.href.startsWith("/")
              ? `/${locale}${r.href}`
              : `/media/${r.href}`
          : `/${locale}/contact`;
        // 产品详情页上的“联系获取资料”链接自动附带当前产品上下文，保障询盘预填与浏览器闭环验收通过。
        if (
          productSlug &&
          href.startsWith(`/${locale}/contact`) &&
          !/[?&]product=/.test(href)
        ) {
          href += href.includes("?") ? `&product=${productSlug}` : `?product=${productSlug}`;
        }
        const desc = pickLocalized(r.description, locale);
        return {
          id: r.id,
          title,
          category: r.category,
          format: r.format,
          ...(r.sizeLabel ? { sizeLabel: r.sizeLabel } : {}),
          href,
          ...(desc ? { description: desc } : {}),
          verifiedSource: r.verifiedSource,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (items.length === 0) return [];
    return [
      {
        blockId: `${idPrefix}-resources`,
        blockType: "ResourceDownloadsBlock",
        props: {
          heading: ui.resourcesHeading,
          subheading: ui.resourcesSubheading,
          items,
        },
        sourceFactRefs: ["resources"],
      },
    ];
  };

  const makeTestimonialsBlock = (idPrefix: string): CompiledBlock[] => {
    const testimonials = dossier.testimonials ?? [];
    if (testimonials.length === 0) return [];
    const items = testimonials
      .map((t) => {
        const quote = pickLocalized(t.quote, locale);
        const role = pickLocalized(t.role, locale);
        if (!quote || !role) return null;
        return {
          id: t.id,
          quote,
          author: t.author,
          role,
          company: t.company,
          ...(t.region ? { region: t.region } : {}),
          verifiedSource: t.verifiedSource,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (items.length === 0) return [];
    return [
      {
        blockId: `${idPrefix}-testimonials`,
        blockType: "TestimonialsBlock",
        props: {
          heading: ui.testimonialsHeading,
          subheading: ui.testimonialsSubheading,
          items,
        },
        sourceFactRefs: ["testimonials"],
      },
    ];
  };

  const makeMediaStoryBlock = (idPrefix: string, index = 0): CompiledBlock[] => {
    const stories = dossier.stories ?? [];
    const story = stories[index];
    if (!story) return [];
    const heading = pickLocalized(story.title, locale, ui.mediaStoryHeading);
    const body = pickLocalized(story.body, locale);
    if (!heading || !body) return [];
    const eyebrow = pickLocalized(story.eyebrow, locale);
    const img = toBlockImage(story.image, locale, heading);
    const highlightsList = (story.highlights ?? [])
      .map((h) => pickLocalized(h, locale))
      .filter(Boolean);
    const ctaLabel = pickLocalized(story.ctaLabel, locale);
    const ctaHref = story.ctaHref
      ? story.ctaHref.startsWith(`/${locale}`)
        ? story.ctaHref
        : story.ctaHref.startsWith("/")
          ? `/${locale}${story.ctaHref}`
          : story.ctaHref
      : undefined;
    return [
      {
        blockId: `${idPrefix}-story-${story.id}`,
        blockType: "MediaStoryBlock",
        props: {
          ...(eyebrow ? { eyebrow } : {}),
          heading,
          body,
          ...(highlightsList.length > 0 ? { highlights: highlightsList } : {}),
          ...(img ? { image: img } : {}),
          ...(ctaLabel && ctaHref ? { ctaLabel, ctaHref } : {}),
          verifiedSource: story.verifiedSource,
        },
        sourceFactRefs: ["stories"],
      },
    ];
  };

  /** 从企业档案已核验的工厂指标、分类封面与核心亮点组合非对称 Bento 网格，不虚构任何数据。 */
  const makeBentoGridBlock = (
    blockId: string,
    propsOverride?: Record<string, unknown>
  ): CompiledBlock => {
    const items: Array<{
      id: string;
      badge?: string;
      title: string;
      value?: string;
      description?: string;
      href?: string;
      image?: {
        src: string;
        alt: string;
        width: number;
        height: number;
        mediaRole?: "cutout" | "scene" | "diagram" | "hero";
        focalPoint?: string;
      };
      span: "normal" | "wide" | "tall";
    }> = [];

    const topCats = dossier.categories.slice(0, 2);
    topCats.forEach((cat, idx) => {
      const catProducts = dossier.products.filter((p) => p.categorySlug === cat.slug);
      const catAsset = catProducts.flatMap((p) => p.mediaAssets)[0];
      const catName = pickLocalized(cat.names, locale, cat.slug);
      const img = toBlockImage(catAsset, locale, catName);
      items.push({
        id: `bento-cat-${cat.slug}`,
        badge: `${catProducts.length} ${ui.unitVerified}`,
        title: catName,
        description: pickLocalized(cat.descriptions, locale) || undefined,
        href: `/${locale}/categories/${cat.slug}`,
        ...(img ? { image: img } : {}),
        span: idx === 0 ? "wide" : "normal",
      });
    });

    factoryMetrics.slice(0, 2).forEach((m, idx) => {
      items.push({
        id: `bento-metric-${idx + 1}`,
        badge: ui.eyebrows.FactoryProofGalleryBlock,
        title: m.label,
        value: m.unit ? `${m.value} ${m.unit}` : m.value,
        span: "normal",
      });
    });

    localHighlights.slice(0, 2).forEach((h, idx) => {
      items.push({
        id: `bento-hl-${idx + 1}`,
        badge: String(idx + 1).padStart(2, "0"),
        title: pickLocalized(h.title, locale),
        description: pickLocalized(h.description, locale),
        span: "normal",
      });
    });

    // 控制 3 列 Bento 网格行总宽严格对齐（2+1 与 1+1+1 = 5 格满行，杜绝尾行悬空留白）
    const balanced = items.slice(0, 5);
    return {
      blockId,
      blockType: "BentoGridBlock",
      props: {
        heading: ui.bentoHeading,
        subheading: ui.bentoSubheading,
        items: balanced,
        ...(propsOverride ?? {}),
      },
      sourceFactRefs: ["categories", "trustSignals.factoryMetrics", "highlights"],
    };
  };

  /** 将蓝图 customBlocks 按目标页面物化为额外区块或双层受控布局容器（SplitLayout / BentoGrid）。 */
  const materializeCustomBlocks = (page: CompiledPage, customBlocks?: CustomBlockPlacement[]) => {
    if (!customBlocks?.length) return;
    const targetPlacements = customBlocks.filter((p) => p.pageType === page.pageType);
    if (targetPlacements.length === 0) return;

    const PROTECTED_FROM_SLOT = new Set([
      "HeroMetricsBlock",
      "RfqInquiryFormBlock",
      "ProductSpecTableBlock",
    ]);

    for (const placement of targetPlacements) {
      const scopedId = placement.id.includes(`-${locale}-`)
        ? placement.id
        : `${page.pageType}-${locale}-${placement.id}`;
      if (page.blocks.some((b) => b.blockId === scopedId)) continue;

      let created: CompiledBlock | null = null;
      const override = placement.config ?? {};
      switch (placement.blockType) {
        case "SplitLayoutBlock": {
          created = {
            blockId: scopedId,
            blockType: "SplitLayoutBlock",
            props: {
              ratio:
                override.ratio === "60-40" ||
                override.ratio === "40-60" ||
                override.ratio === "sticky-left"
                  ? override.ratio
                  : "50-50",
              ...(typeof override.eyebrow === "string" ? { eyebrow: override.eyebrow } : {}),
              ...(typeof override.heading === "string" ? { heading: override.heading } : {}),
              ...(typeof override.subheading === "string" ? { subheading: override.subheading } : {}),
            },
            sourceFactRefs: ["customBlocks"],
          };
          break;
        }
        case "BentoGridBlock": {
          created = makeBentoGridBlock(scopedId, override);
          break;
        }
        case "CaseStudiesBlock": {
          const base = makeCaseStudiesBlock(scopedId)[0];
          if (base) created = { ...base, blockId: scopedId, props: { ...base.props, ...override } };
          break;
        }
        case "ResourceDownloadsBlock": {
          const base = makeResourceDownloadsBlock(scopedId)[0];
          if (base) created = { ...base, blockId: scopedId, props: { ...base.props, ...override } };
          break;
        }
        case "TestimonialsBlock": {
          const base = makeTestimonialsBlock(scopedId)[0];
          if (base) created = { ...base, blockId: scopedId, props: { ...base.props, ...override } };
          break;
        }
        case "MediaStoryBlock": {
          const base = makeMediaStoryBlock(scopedId, 0)[0];
          if (base) created = { ...base, blockId: scopedId, props: { ...base.props, ...override } };
          break;
        }
        case "FeatureHighlightsBlock": {
          const base = makeHighlightsBlock(scopedId, 6)[0];
          if (base) created = { ...base, blockId: scopedId, props: { ...base.props, ...override } };
          break;
        }
        case "ProcessTimelineBlock": {
          const base = makeProcessBlock(scopedId)[0];
          if (base) created = { ...base, blockId: scopedId, props: { ...base.props, ...override } };
          break;
        }
        case "FactoryProofGalleryBlock": {
          const base = makeFactoryBlock(scopedId);
          created = { ...base, blockId: scopedId, props: { ...base.props, ...override } };
          break;
        }
        default:
          break;
      }

      if (!created) continue;
      if (placement.presentation) {
        created.presentation = placement.presentation;
      }

      // 将 slotBlocks 引用的子区块（支持按 blockId 或跨语种 blockType 匹配）归入容器槽位
      if (
        (created.blockType === "SplitLayoutBlock" || created.blockType === "BentoGridBlock") &&
        placement.slotBlocks
      ) {
        const slots: Record<string, CompiledBlock[]> = {};
        const movedIds = new Set<string>();
        for (const [slotName, refs] of Object.entries(placement.slotBlocks)) {
          const collected: CompiledBlock[] = [];
          for (const ref of refs) {
            const match = page.blocks.find(
              (b) =>
                !movedIds.has(b.blockId) &&
                !PROTECTED_FROM_SLOT.has(b.blockType) &&
                b.blockType !== "SplitLayoutBlock" &&
                b.blockType !== "BentoGridBlock" &&
                (b.blockId === ref || b.blockType === ref)
            );
            if (match) {
              movedIds.add(match.blockId);
              collected.push(match);
            }
          }
          if (collected.length > 0) slots[slotName] = collected;
        }
        if (Object.keys(slots).length > 0) {
          created.slots = slots;
          page.blocks = page.blocks.filter((b) => !movedIds.has(b.blockId));
        } else if (created.blockType === "SplitLayoutBlock") {
          // 空 SplitLayout 容器不产生空白占位
          continue;
        }
      }

      let insertIdx = -1;
      if (placement.insertAfter) {
        insertIdx = page.blocks.findIndex(
          (b) =>
            b.blockId === placement.insertAfter ||
            b.blockType === placement.insertAfter
        );
      }
      if (insertIdx >= 0) {
        page.blocks.splice(insertIdx + 1, 0, created);
      } else {
        const rfqIdx = page.blocks.findIndex((b) => b.blockType === "RfqInquiryFormBlock");
        if (rfqIdx >= 0) page.blocks.splice(rfqIdx, 0, created);
        else page.blocks.push(created);
      }
    }
  };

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
    subheading?: string,
    options?: {
      siblingCategories?: Array<{ name: string; href: string; count: number; active?: boolean }>;
      eyebrow?: string;
    }
  ): CompiledBlock[] => {
    if (sourceProducts.length === 0) return [];
    return [
      {
        blockId,
        blockType: "ProductShowcaseGridBlock",
        props: {
          ...(options?.eyebrow ? { eyebrow: options.eyebrow } : {}),
          heading,
          ...(subheading ? { subheading } : {}),
          ctaLabel: ui.showcaseCta,
          filterPlaceholder: ui.filterPlaceholder,
          ...(options?.siblingCategories?.length ? { siblingCategories: options.siblingCategories } : {}),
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
    sectionSubtitle,
    brand,
    registeredName,
    orgSchema,
    makeRfqBlock,
    methodologyText,
    profileSummary,
    factoryGallery,
    factoryMetrics,
    makeFactoryBlock,
    localHighlights,
    makeHighlightsBlock,
    makeProcessBlock,
    makeCaseStudiesBlock,
    makeResourceDownloadsBlock,
    makeTestimonialsBlock,
    makeMediaStoryBlock,
    makeBentoGridBlock,
    materializeCustomBlocks,
    describeProductSummary,
    buildShowcaseBlock,
    deduplicateFaqEntries,
  };
}

export type PageCompileContext = ReturnType<typeof createLocaleContext>;
