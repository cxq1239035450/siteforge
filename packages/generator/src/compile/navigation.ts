import type { CompiledTenantSite } from "@siteforge/contracts";
import { INDUSTRY_PAGE_SLUGS, industryPageCopy } from "../industry-pages";
import { resolveDossierUi, orderNavigation, PLAIN_ABOUT_LABELS, type NavKey } from "./shared";
import type { SiteCompileContext } from "./context";

const ARTICLES_NAV_LABELS: Record<string, string> = {
  en: "Insights",
  zh: "行业洞察",
  vi: "Góc nhìn",
};

/** 返回文章与行业洞察导航入口的本地化文案。 */
export function getArticlesNavLabel(locale: string): string {
  return ARTICLES_NAV_LABELS[locale] ?? ARTICLES_NAV_LABELS.en;
}

/** 按页面清单生成各语言导航，参考站导航类别决定顺序；仅在存在已发布文章时条件注入行业洞察入口。 */
export function buildNavigation(site: SiteCompileContext): CompiledTenantSite["navigation"] {
  const { dossier, blueprint, industry, faqPageEnabled, industryPages, plainAbout, catalogHref, publishedArticles } = site;
  const legacySubVerticalCopy =
    !blueprint.designTokens.headerLayout &&
    !blueprint.designTokens.surfaceMood &&
    !blueprint.designTokens.storefrontSkeleton &&
    !blueprint.innerPageLayouts &&
    !dossier.subVertical &&
    !blueprint.subVertical;
  const navigation: CompiledTenantSite["navigation"] = {};
  for (const locale of dossier.locales) {
    const ui = resolveDossierUi(dossier, locale, industry, {
      legacySubVerticalCopy,
      subVerticalOverride: blueprint.subVertical,
      sectionCopy: blueprint.sectionCopy,
      rfqCopy: blueprint.rfqCopy,
    });
    const firstCat = dossier.categories[0];
    const navEntries: Array<{
      key: NavKey;
      item: { label: string; href: string };
    }> = [
      { key: "home", item: { label: ui.home, href: `/${locale}` } },
      ...(firstCat
        ? [
            {
              key: "products" as const,
              item: {
                label: ui.products,
                href: catalogHref(locale),
              },
            },
          ]
        : []),
      ...industryPages.map((kind) => ({
        key: "industry" as const,
        item: {
          label: industryPageCopy(kind, industry, locale).nav,
          href: `/${locale}/${INDUSTRY_PAGE_SLUGS[kind]}`,
        },
      })),
      { key: "about", item: { label: plainAbout ? PLAIN_ABOUT_LABELS[locale] ?? PLAIN_ABOUT_LABELS.en : ui.about, href: `/${locale}/about` } },
      ...(faqPageEnabled
        ? [
            {
              key: "faq" as const,
              item: { label: ui.faqNav, href: `/${locale}/faq` },
            },
          ]
        : []),
      {
        key: "contact",
        item: { label: ui.contact, href: `/${locale}/contact` },
      },
    ];
    const ordered = orderNavigation(
      navEntries,
      blueprint.reference?.navKinds
    );
    if (publishedArticles.length > 0) {
      const articleItem = {
        label: getArticlesNavLabel(locale),
        href: `/${locale}/articles`,
      };
      const contactIdx = ordered.findIndex(
        (entry) => entry.href === `/${locale}/contact`
      );
      if (contactIdx >= 0) {
        ordered.splice(contactIdx, 0, articleItem);
      } else {
        ordered.push(articleItem);
      }
    }
    navigation[locale] = ordered;
  }
  return navigation;
}
