import type {
  ArticleDetailBlockProps,
  ArticleListBlockProps,
} from "@siteforge/blocks";
import type { CompiledBlock, CompiledPage, SiteArticle } from "@siteforge/contracts";
import { INDUSTRY_PAGE_SLUGS } from "../../industry-pages";
import type { PageCompileContext } from "../context";
import { getArticlesNavLabel } from "../navigation";
import type { PageCompiler } from "../registry";
import { joinDistinct, normalizeFaq, pickLocalized } from "../shared";

interface ArticlePageCopy {
  eyebrow: string;
  listHeading: string;
  listIntro: string;
  listCtaLabel: string;
  backLabel: string;
}

const ARTICLE_PAGE_COPY: Record<string, ArticlePageCopy> = {
  en: {
    eyebrow: "TECHNICAL INSIGHTS",
    listHeading: "Engineering Guides & Industry Insights",
    listIntro:
      "Verified technical briefings, specification comparisons, and sourcing guides grounded in factory documentation.",
    listCtaLabel: "Talk to Engineering",
    backLabel: "All Insights",
  },
  zh: {
    eyebrow: "行业洞察与选型指南",
    listHeading: "行业洞察与工程技术专栏",
    listIntro:
      "基于在册实测参数与工厂工艺档案整理的选型指南、工况解析与技术对比文章。",
    listCtaLabel: "咨询工程团队",
    backLabel: "返回全部文章",
  },
  vi: {
    eyebrow: "GÓC NHÌN KỸ THUẬT",
    listHeading: "Hướng dẫn kỹ thuật & Góc nhìn ngành",
    listIntro:
      "Tài liệu kỹ thuật, so sánh thông số và hướng dẫn lựa chọn thiết bị dựa trên hồ sơ nhà máy đã xác minh.",
    listCtaLabel: "Trao đổi với kỹ sư",
    backLabel: "Tất cả bài viết",
  },
};

const VERIFIED_MEDIA_PATH_RE = /^\/media\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i;
const ORG_AUTHOR_RE =
  /\b(?:team|editorial|desk|group|studio|lab|corp|ltd|inc|co\.?|engineering|factory)\b|团队|编辑部|工程部|研究院|有限公司|工厂/i;

/** 按语种提取文章模块文案，缺失时回退英文默认文案。 */
function getArticleCopy(locale: string): ArticlePageCopy {
  return ARTICLE_PAGE_COPY[locale] ?? ARTICLE_PAGE_COPY.en;
}

/** 按目标语种提取多语种文本，依次回退到站点默认语种、英文及首个非空语种。 */
function pickArticleText(
  map: Record<string, string> | undefined,
  locale: string,
  defaultLocale: string,
  fallback = ""
): string {
  if (!map) return fallback;
  const direct = map[locale]?.trim();
  if (direct) return direct;
  const def = map[defaultLocale]?.trim();
  if (def) return def;
  const en = map.en?.trim();
  if (en) return en;
  for (const value of Object.values(map)) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return fallback;
}

/** 按目标语种提取多语种字符串列表（要点、表头等），依次回退到默认语种与首个非空列表。 */
function pickArticleStringList(
  map: Record<string, string[]> | undefined,
  locale: string,
  defaultLocale: string
): string[] | undefined {
  if (!map) return undefined;
  const candidates = [
    map[locale],
    map[defaultLocale],
    map.en,
    ...Object.values(map),
  ];
  for (const list of candidates) {
    if (!Array.isArray(list)) continue;
    const cleaned = list.map((item) => item.trim()).filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  return undefined;
}

/** 按目标语种提取多语种对比表格行矩阵，依次回退到默认语种与首个非空表格。 */
function pickArticleTableRows(
  map: Record<string, string[][]> | undefined,
  locale: string,
  defaultLocale: string
): string[][] | undefined {
  if (!map) return undefined;
  const candidates = [
    map[locale],
    map[defaultLocale],
    map.en,
    ...Object.values(map),
  ];
  for (const rows of candidates) {
    if (!Array.isArray(rows) || rows.length === 0) continue;
    const cleaned = rows
      .filter((row) => Array.isArray(row) && row.length > 0)
      .map((row) => row.map((cell) => cell.trim()));
    if (cleaned.length > 0) return cleaned;
  }
  return undefined;
}

/** 仅保留符合站内白名单规则的已核验 /media/* 实拍图路径。 */
function sanitizeVerifiedMediaPath(path: string | undefined): string | undefined {
  if (!path) return undefined;
  const trimmed = path.trim();
  if (!trimmed || trimmed.includes("..") || !VERIFIED_MEDIA_PATH_RE.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

/** 筛选已发布文章，按发布时间倒序排列并按 slug 去重，确保编译输出确定且 canonical 唯一。 */
function selectPublishedArticles(articles: readonly SiteArticle[]): SiteArticle[] {
  const sorted = articles
    .filter((article) => article.status === "published")
    .slice()
    .sort((a, b) => {
      const timeA = a.publishedAt ?? a.updatedAt ?? a.createdAt;
      const timeB = b.publishedAt ?? b.updatedAt ?? b.createdAt;
      if (timeA !== timeB) return timeB.localeCompare(timeA);
      return a.slug.localeCompare(b.slug);
    });

  const unique: SiteArticle[] = [];
  const seenSlugs = new Set<string>();
  for (const article of sorted) {
    if (seenSlugs.has(article.slug)) continue;
    seenSlugs.add(article.slug);
    unique.push(article);
  }
  return unique;
}

/** 将文章段落中的站内 CTA 链接规范化为当前语种的有效路由，杜绝跨语种跳转或死链。 */
function resolveSafeArticleHref(
  rawHref: string | undefined,
  ctx: PageCompileContext,
  publishedSlugs: ReadonlySet<string>
): string | undefined {
  const trimmed = rawHref?.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("#")) return trimmed;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return undefined;

  const splitIdx = trimmed.search(/[?#]/);
  const rawPath = splitIdx >= 0 ? trimmed.slice(0, splitIdx) : trimmed;
  const tail = splitIdx >= 0 ? trimmed.slice(splitIdx) : "";
  const segments = rawPath.split("/").filter(Boolean);

  const localeSet = new Set(ctx.dossier.locales);
  let restSegments = segments;
  if (
    segments.length > 0 &&
    (localeSet.has(segments[0]) || /^[a-z]{2}(?:-[A-Z]{2})?$/.test(segments[0]))
  ) {
    restSegments = segments.slice(1);
  }

  const suffix = restSegments.length > 0 ? `/${restSegments.join("/")}` : "";
  const validIndustrySlugs = new Set(
    ctx.industryPages.map((kind) => INDUSTRY_PAGE_SLUGS[kind])
  );
  const validCategorySlugs = new Set(ctx.dossier.categories.map((cat) => cat.slug));
  const validProductSlugs = new Set(ctx.dossier.products.map((prod) => prod.slug));

  let isValidRoute = false;
  if (
    suffix === "" ||
    suffix === "/about" ||
    suffix === "/contact" ||
    suffix === "/articles"
  ) {
    isValidRoute = true;
  } else if (suffix === "/faq") {
    isValidRoute = ctx.faqPageEnabled;
  } else if (restSegments.length === 1 && validIndustrySlugs.has(restSegments[0])) {
    isValidRoute = true;
  } else if (
    restSegments.length === 2 &&
    restSegments[0] === "categories" &&
    validCategorySlugs.has(restSegments[1])
  ) {
    isValidRoute = true;
  } else if (
    restSegments.length === 2 &&
    restSegments[0] === "products" &&
    validProductSlugs.has(restSegments[1])
  ) {
    isValidRoute = true;
  } else if (
    restSegments.length === 2 &&
    restSegments[0] === "articles" &&
    publishedSlugs.has(restSegments[1])
  ) {
    isValidRoute = true;
  }

  if (isValidRoute) {
    return `/${ctx.locale}${suffix}${tail}`;
  }
  return `/${ctx.locale}/contact`;
}

/** 独立站文章列表页编译器（/${locale}/articles）：无已发布文章时直接返回空数组，保持零额外页面。 */
export function compileArticlesListPages(ctx: PageCompileContext): CompiledPage[] {
  const publishedArticles = selectPublishedArticles(ctx.articles);
  if (publishedArticles.length === 0) return [];

  const { dossier, baseDomain, buildAlternates, locale, ui, brand, makeRfqBlock } = ctx;
  const defaultLocale = dossier.defaultLocale;
  const copy = getArticleCopy(locale);
  const navLabel = getArticlesNavLabel(locale);

  const categories: string[] = [];
  const seenCategories = new Set<string>();
  const articleItems: ArticleListBlockProps["articles"] = publishedArticles.map((article) => {
    const category = article.category.trim();
    if (category && !seenCategories.has(category)) {
      seenCategories.add(category);
      categories.push(category);
    }
    const coverImage = sanitizeVerifiedMediaPath(article.coverImage);
    return {
      id: article.id,
      slug: article.slug,
      title: pickArticleText(article.title, locale, defaultLocale, article.slug),
      summary: pickArticleText(article.summary, locale, defaultLocale),
      category: article.category,
      layout: article.layout,
      ...(coverImage ? { coverImage } : {}),
      readingMinutes: article.readingMinutes,
      ...(article.publishedAt ? { publishedAt: article.publishedAt } : {}),
      href: `/${locale}/articles/${article.slug}`,
      ...(article.tags.length > 0 ? { tags: article.tags } : {}),
    };
  });

  const listProps: ArticleListBlockProps = {
    eyebrow: copy.eyebrow,
    heading: copy.listHeading,
    intro: copy.listIntro,
    categories,
    articles: articleItems,
    ctaLabel: copy.listCtaLabel,
    ctaHref: `/${locale}/contact`,
  };

  const blocks: CompiledBlock[] = [
    {
      blockId: `articles-${locale}-list`,
      blockType: "ArticleListBlock",
      props: listProps as unknown as Record<string, unknown>,
      sourceFactRefs: ["articles"],
      presentation: {
        variant: "magazine-grid",
      },
    },
    makeRfqBlock(`articles-${locale}`),
  ];

  const pageUrl = `${baseDomain}/${locale}/articles`;
  const description = joinDistinct([copy.listIntro, brand], " — ");

  return [
    {
      route: `/${locale}/articles`,
      locale,
      pageType: "articles",
      title: `${copy.listHeading} | ${brand}`,
      description,
      canonicalUrl: pageUrl,
      alternates: buildAlternates("/articles"),
      blocks,
      jsonLdGraph: [
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: copy.listHeading,
          description,
          url: pageUrl,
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
              name: navLabel,
              item: pageUrl,
            },
          ],
        },
      ],
    },
  ];
}

/** 独立站单篇文章详情页编译器（/${locale}/articles/${slug}）：输出正文排版区块及 Article / BreadcrumbList / FAQPage JSON-LD。 */
export function compileArticleDetailPages(ctx: PageCompileContext): CompiledPage[] {
  const publishedArticles = selectPublishedArticles(ctx.articles);
  if (publishedArticles.length === 0) return [];

  const {
    dossier,
    baseDomain,
    buildAlternates,
    locale,
    ui,
    brand,
    makeRfqBlock,
    describeProductSummary,
  } = ctx;
  const defaultLocale = dossier.defaultLocale;
  const copy = getArticleCopy(locale);
  const navLabel = getArticlesNavLabel(locale);
  const publishedSlugs = new Set(publishedArticles.map((article) => article.slug));
  const productBySlug = new Map(dossier.products.map((prod) => [prod.slug, prod]));
  const pages: CompiledPage[] = [];

  for (const article of publishedArticles) {
    const suffix = `/articles/${article.slug}`;
    const pageUrl = `${baseDomain}/${locale}${suffix}`;
    const localizedTitle = pickArticleText(
      article.title,
      locale,
      defaultLocale,
      article.slug
    );
    const localizedSummary = pickArticleText(
      article.summary,
      locale,
      defaultLocale
    );
    const localizedSeoTitle = pickArticleText(
      article.seoTitle,
      locale,
      defaultLocale
    );
    const localizedSeoDescription =
      pickArticleText(article.seoDescription, locale, defaultLocale) ||
      localizedSummary;
    const coverImage = sanitizeVerifiedMediaPath(article.coverImage);

    const sections: ArticleDetailBlockProps["sections"] = article.sections.map(
      (section) => {
        const heading = pickArticleText(
          section.heading,
          locale,
          defaultLocale,
          section.id
        );
        const body = pickArticleText(section.body, locale, defaultLocale);
        const bullets = pickArticleStringList(section.bullets, locale, defaultLocale);
        const tableHeaders = pickArticleStringList(
          section.tableHeaders,
          locale,
          defaultLocale
        );
        const tableRows = pickArticleTableRows(
          section.tableRows,
          locale,
          defaultLocale
        );
        const imagePath = sanitizeVerifiedMediaPath(section.imagePath);
        const imageCaption = pickArticleText(
          section.imageCaption,
          locale,
          defaultLocale
        );
        const ctaLabel = pickArticleText(section.ctaLabel, locale, defaultLocale);
        const resolvedHref =
          resolveSafeArticleHref(section.ctaHref, ctx, publishedSlugs) ??
          (ctaLabel && section.kind === "cta-banner"
            ? `/${locale}/contact`
            : undefined);

        return {
          id: section.id,
          kind: section.kind,
          heading,
          body,
          ...(bullets ? { bullets } : {}),
          ...(tableHeaders ? { tableHeaders } : {}),
          ...(tableRows ? { tableRows } : {}),
          ...(imagePath ? { imagePath } : {}),
          ...(imageCaption ? { imageCaption } : {}),
          ...(ctaLabel ? { ctaLabel } : {}),
          ...(resolvedHref ? { ctaHref: resolvedHref } : {}),
        };
      }
    );

    const seenFaqQuestions = new Set<string>();
    const localizedFaqs: NonNullable<ArticleDetailBlockProps["faqs"]> = [];
    for (const faq of article.faqs ?? []) {
      const question = pickArticleText(faq.question, locale, defaultLocale);
      const answer = pickArticleText(faq.answer, locale, defaultLocale);
      const normalizedKey = normalizeFaq(question);
      if (!question || !answer || !normalizedKey || seenFaqQuestions.has(normalizedKey)) {
        continue;
      }
      seenFaqQuestions.add(normalizedKey);
      const sourceRef = faq.sourceRef?.trim();
      localizedFaqs.push({
        question,
        answer,
        ...(sourceRef ? { sourceRef } : {}),
      });
    }

    const seenRelatedSlugs = new Set<string>();
    const relatedProducts: NonNullable<ArticleDetailBlockProps["relatedProducts"]> =
      [];
    for (const slug of article.relatedProductSlugs) {
      if (seenRelatedSlugs.has(slug)) continue;
      const prod = productBySlug.get(slug);
      if (!prod) continue;
      seenRelatedSlugs.add(slug);
      const prodHero = prod.mediaAssets.find((m) => m.isHero) ?? prod.mediaAssets[0];
      const imagePath = sanitizeVerifiedMediaPath(prodHero?.path);
      relatedProducts.push({
        slug: prod.slug,
        name: pickLocalized(prod.names, locale, prod.slug),
        sku: prod.sku ?? "",
        summary: describeProductSummary(prod),
        href: `/${locale}/products/${prod.slug}`,
        ...(imagePath ? { imagePath } : {}),
      });
    }

    const sourceRefs = article.sourceRefs
      .map((ref) => ref.trim())
      .filter(Boolean);

    const detailProps: ArticleDetailBlockProps = {
      articleId: article.id,
      slug: article.slug,
      layout: article.layout,
      category: article.category,
      title: localizedTitle,
      summary: localizedSummary,
      authorName: article.authorName,
      readingMinutes: article.readingMinutes,
      ...(article.publishedAt ? { publishedAt: article.publishedAt } : {}),
      updatedAt: article.updatedAt,
      tags: article.tags,
      ...(coverImage ? { coverImage } : {}),
      backHref: `/${locale}/articles`,
      backLabel: copy.backLabel,
      sections,
      ...(localizedFaqs.length > 0 ? { faqs: localizedFaqs } : {}),
      ...(relatedProducts.length > 0 ? { relatedProducts } : {}),
      ...(sourceRefs.length > 0 ? { sourceRefs } : {}),
    };

    const blocks: CompiledBlock[] = [
      {
        blockId: `article-${article.slug}-${locale}-detail`,
        blockType: "ArticleDetailBlock",
        props: detailProps as unknown as Record<string, unknown>,
        sourceFactRefs: sourceRefs.length > 0 ? sourceRefs : ["articles"],
        presentation: {
          variant: article.layout,
        },
      },
      makeRfqBlock(`article-${article.slug}-${locale}`),
    ];

    const authorType =
      article.authorName === brand || ORG_AUTHOR_RE.test(article.authorName)
        ? "Organization"
        : "Person";
    const coverImageAbsUrl = coverImage ? `${baseDomain}${coverImage}` : undefined;
    const datePublished = article.publishedAt ?? article.createdAt;

    const jsonLdGraph: Array<Record<string, unknown>> = [
      {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: localizedTitle,
        description: localizedSeoDescription,
        datePublished,
        dateModified: article.updatedAt,
        author: {
          "@type": authorType,
          name: article.authorName,
        },
        publisher: {
          "@type": "Organization",
          name: brand,
          url: `${baseDomain}/${locale}`,
        },
        ...(coverImageAbsUrl ? { image: coverImageAbsUrl } : {}),
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": pageUrl,
        },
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
            name: navLabel,
            item: `${baseDomain}/${locale}/articles`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: localizedTitle,
            item: pageUrl,
          },
        ],
      },
    ];

    if (localizedFaqs.length > 0) {
      jsonLdGraph.push({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: localizedFaqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      });
    }

    const pageTitle = localizedSeoTitle
      ? localizedSeoTitle.includes(brand)
        ? localizedSeoTitle
        : `${localizedSeoTitle} | ${brand}`
      : `${localizedTitle} | ${brand}`;

    pages.push({
      route: `/${locale}${suffix}`,
      locale,
      pageType: "article-detail",
      title: pageTitle,
      description: localizedSeoDescription,
      canonicalUrl: pageUrl,
      alternates: buildAlternates(suffix),
      blocks,
      jsonLdGraph,
    });
  }

  return pages;
}

/** 文章列表页编译模块：存在已发布文章时按语种输出 /articles 专栏页。 */
export const articlesListPage: PageCompiler = {
  pageType: "articles",
  compile: compileArticlesListPages,
};

/** 文章详情页编译模块：为每篇已发布文章按语种输出 /articles/[slug] 正文页。 */
export const articleDetailPage: PageCompiler = {
  pageType: "article-detail",
  compile: compileArticleDetailPages,
};
