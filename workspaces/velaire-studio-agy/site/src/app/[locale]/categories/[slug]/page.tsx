import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InquiryForm } from "../../../../components/InquiryForm";
import { SiteFooter } from "../../../../components/SiteFooter";
import { SiteHeader } from "../../../../components/SiteHeader";
import {
  buildAlternates,
  buildCanonical,
  dossier,
  getBrand,
  getCategories,
  getLocales,
  getProductsByCategory,
  t,
} from "../../../../lib/dossier";

export const dynamicParams = false;

type PageProps = {
  params: Promise<{ locale: string; slug: string }>;
};

export function generateStaticParams() {
  const locales = getLocales();
  return locales.flatMap((locale) =>
    dossier.categories.map((category) => ({
      locale,
      slug: category.slug,
    }))
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, slug } = await params;
  const brand = getBrand(locale);
  const category = getCategories(locale).find((item) => item.slug === slug);

  if (!category) {
    return {
      title: brand,
    };
  }

  const description =
    category.description || t(dossier.companyProfile?.summary, locale, dossier.legalName);

  return {
    title: `${category.name} — ${brand}`,
    description,
    alternates: {
      canonical: buildCanonical(`/${locale}/categories/${slug}`),
      languages: buildAlternates(`/categories/${slug}`),
    },
  };
}

export default async function CategoryPage({ params }: PageProps) {
  const { locale, slug } = await params;
  const brand = getBrand(locale);
  const allCategories = getCategories(locale);
  const category = allCategories.find((item) => item.slug === slug);

  if (!category) {
    notFound();
  }

  const products = getProductsByCategory(slug, locale);
  const heroImage =
    category.cover ??
    products.find((item) => Boolean(item.primaryImage))?.primaryImage ??
    dossier.heroMedia;

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: t({ zh: "首页画册", en: "Lookbook" }, locale),
        item: buildCanonical(`/${locale}`),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: category.name,
        item: buildCanonical(`/${locale}/categories/${slug}`),
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />

      <SiteHeader locale={locale} currentPath={`/${locale}/categories/${slug}`} />

      <main id="main-content">
        <section
          className="sf-section sf-section--flush sf-hero"
          data-sf-section="category-hero"
        >
          <div className="sf-container">
            <nav
              aria-label={t({ zh: "面包屑导航", en: "Breadcrumb" }, locale)}
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "0.5rem",
                marginBottom: "1.75rem",
                fontSize: "0.75rem",
                letterSpacing: "0.14em",
                textTransform: "uppercase",
                color: "var(--sf-ink-subtle)",
              }}
            >
              <a href={`/${locale}`} className="sf-link-line" style={{ borderBottomColor: "transparent" }}>
                {t({ zh: "首页画册", en: "Lookbook" }, locale)}
              </a>
              <span aria-hidden="true">/</span>
              <span aria-current="page" style={{ color: "var(--sf-ink)" }}>
                {category.name}
              </span>
            </nav>

            <div className="sf-hero-grid">
              <div className="sf-hero-copy">
                <p className="sf-eyebrow">
                  {brand} · {t({ zh: "成衣系列", en: "Collection" }, locale)}
                </p>

                <h1 className="sf-h1">{category.name}</h1>

                <hr className="sf-hero-rule" />

                {category.description && <p className="sf-lead">{category.description}</p>}

                <p className="sf-body">
                  {t(
                    {
                      zh: `本系列共收录 ${products.length} 款档案廓形，支持打样与小批量生产。`,
                      en: `${products.length} archived silhouettes available for sampling and small-batch production.`,
                    },
                    locale
                  )}
                </p>

                <div className="sf-hero-actions">
                  <a href="#inquiry" className="sf-btn sf-btn--primary">
                    {t({ zh: "预约打样咨询", en: "Request a Sample" }, locale)}
                  </a>
                  <a href={`/${locale}/small-batch`} className="sf-link-line">
                    {t({ zh: "查看小单研发标准", en: "Small-Batch Program" }, locale)}
                  </a>
                </div>
              </div>

              {heroImage && (
                <div className="sf-editorial-media">
                  <img
                    src={heroImage.path}
                    alt={t(heroImage.alt, locale, category.name)}
                    width={heroImage.width}
                    height={heroImage.height}
                    className="sf-editorial-img"
                  />
                </div>
              )}
            </div>
          </div>
        </section>

        <section
          className="sf-section sf-section--surface"
          data-sf-section="category-catalog"
        >
          <div className="sf-container">
            <div className="sf-showcase-controls">
              <div
                className="sf-tabs"
                role="navigation"
                aria-label={t({ zh: "切换成衣系列", en: "Switch collection" }, locale)}
              >
                {allCategories.map((cat) => {
                  const isCurrent = cat.slug === slug;
                  return (
                    <a
                      key={cat.slug}
                      href={cat.href}
                      className="sf-tab"
                      aria-current={isCurrent ? "page" : undefined}
                      style={
                        isCurrent
                          ? {
                              background: "var(--sf-primary)",
                              borderColor: "var(--sf-primary)",
                              color: "var(--sf-ink-on-dark)",
                            }
                          : undefined
                      }
                    >
                      {cat.name} ({cat.count})
                    </a>
                  );
                })}
              </div>

              <a href={`/${locale}#lookbook`} className="sf-link-line">
                {t({ zh: "查看全部款号", en: "View Full Lookbook" }, locale)}
              </a>
            </div>

            {products.length === 0 ? (
              <div
                style={{
                  padding: "3rem 1.5rem",
                  border: "1px solid var(--sf-hairline)",
                  background: "var(--sf-surface-elevated)",
                  textAlign: "center",
                }}
              >
                <p className="sf-body">
                  {t(
                    {
                      zh: "该分类暂无公开款号档案。",
                      en: "No silhouettes are currently listed in this collection.",
                    },
                    locale
                  )}
                </p>
              </div>
            ) : (
              <div className="sf-product-grid">
                {products.map((product) => {
                  const previewSpecs = product.specs.slice(0, 2);
                  const previewAttrs = (product.attributes ?? []).slice(
                    0,
                    Math.max(0, 2 - previewSpecs.length)
                  );

                  return (
                    <article key={product.slug} className="sf-product-card">
                      {product.primaryImage && (
                        <a href={product.href} className="sf-product-media">
                          <img
                            src={product.primaryImage.path}
                            alt={t(product.primaryImage.alt, locale, product.name)}
                            width={product.primaryImage.width}
                            height={product.primaryImage.height}
                            className="sf-product-img"
                            loading="lazy"
                          />
                        </a>
                      )}

                      <div className="sf-product-body">
                        <div className="sf-product-meta">
                          <span className="sf-sku">{product.sku}</span>
                          <span className="sf-product-cat">{product.categoryName}</span>
                        </div>

                        <h2 className="sf-product-title">
                          <a href={product.href}>{product.name}</a>
                        </h2>

                        {product.summary && <p className="sf-body">{product.summary}</p>}

                        {(previewSpecs.length > 0 || previewAttrs.length > 0) && (
                          <ul className="sf-product-specs">
                            {previewSpecs.map((spec) => (
                              <li key={spec.key} className="sf-product-spec-row">
                                <span>{t(spec.label, locale, spec.key)}</span>
                                <span>
                                  {spec.value}
                                  {spec.unit ? ` ${spec.unit}` : ""}
                                </span>
                              </li>
                            ))}
                            {previewAttrs.map((attr) => (
                              <li key={attr.key} className="sf-product-spec-row">
                                <span>{t(attr.label, locale, attr.key)}</span>
                                <span>{t(attr.value, locale)}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div style={{ marginTop: "auto", paddingTop: "0.75rem" }}>
                          <a href={product.href} className="sf-link-line">
                            {t({ zh: "查看款式细节", en: "View Look" }, locale)}
                          </a>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section id="inquiry" className="sf-section" data-sf-section="inquiry-band">
          <div className="sf-container sf-inquiry-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {t({ zh: "系列打样咨询", en: "Collection Inquiry" }, locale)}
              </p>
              <h2 className="sf-h2">
                {t(
                  {
                    zh: `咨询 ${category.name} 打样与起订`,
                    en: `Request Sampling for ${category.name}`,
                  },
                  locale
                )}
              </h2>
              <p className="sf-lead">
                {t(
                  {
                    zh: "欢迎说明参考款号、面料偏好、尺码范围与目标数量，我们的制版与打样团队将在 1 个工作日内回复。",
                    en: "Share your reference SKU, fabric direction, size range, and target quantities with our pattern studio.",
                  },
                  locale
                )}
              </p>

              <hr className="sf-hero-rule" />

              <div style={{ display: "grid", gap: "0.5rem" }}>
                {dossier.contact.email && (
                  <p className="sf-body">
                    <a href={`mailto:${dossier.contact.email}`} className="sf-link-line">
                      {dossier.contact.email}
                    </a>
                  </p>
                )}
                {dossier.contact.phone && (
                  <p className="sf-body">
                    <a
                      href={`tel:${dossier.contact.phone.replace(/\s+/g, "")}`}
                      className="sf-link-line"
                    >
                      {dossier.contact.phone}
                    </a>
                  </p>
                )}
                {dossier.contact.addresses.map((addr, index) => (
                  <p key={`${addr.label}-${index}`} className="sf-body">
                    {addr.label ? `${addr.label}: ` : ""}
                    {t(addr.fullAddress, locale)}
                  </p>
                ))}
              </div>
            </div>

            <InquiryForm
              locale={locale}
              productContext={{
                productName: category.name,
                sourcePage: `/${locale}/categories/${slug}`,
              }}
            />
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </>
  );
}
