import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InquiryForm } from "../../../../components/InquiryForm";
import { SiteFooter } from "../../../../components/SiteFooter";
import { SiteHeader } from "../../../../components/SiteHeader";
import {
  buildAlternates,
  buildCanonical,
  buildProductJsonLd,
  dossier,
  getBrand,
  getLocales,
  getProductBySlug,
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
    dossier.products.map((product) => ({
      locale,
      slug: product.slug,
    }))
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, slug } = await params;
  const brand = getBrand(locale);
  const product = getProductBySlug(slug, locale);

  if (!product) {
    return {
      title: brand,
    };
  }

  return {
    title: `${product.name} (${product.sku}) — ${brand}`,
    description: product.summary || product.name,
    alternates: {
      canonical: buildCanonical(`/${locale}/products/${slug}`),
      languages: buildAlternates(`/products/${slug}`),
    },
  };
}

export default async function ProductDetailPage({ params }: PageProps) {
  const { locale, slug } = await params;
  const product = getProductBySlug(slug, locale);

  if (!product) {
    notFound();
  }

  const brand = getBrand(locale);
  const categoryHref = `/${locale}/categories/${product.categorySlug}`;
  const mediaAssets = product.mediaAssets.filter((item) => item.path.startsWith("/media/"));
  const primaryMedia = product.primaryImage ?? mediaAssets[0];
  const galleryMedia = mediaAssets.slice(1);
  const attributes = product.attributes ?? [];
  const relatedProducts = getProductsByCategory(product.categorySlug, locale)
    .filter((item) => item.slug !== product.slug)
    .slice(0, 3);

  const productJsonLd = buildProductJsonLd(product, locale);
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
        name: product.categoryName,
        item: buildCanonical(categoryHref),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: product.name,
        item: buildCanonical(`/${locale}/products/${slug}`),
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />

      <SiteHeader locale={locale} currentPath={`/${locale}/products/${slug}`} />

      <main id="main-content">
        <section
          className="sf-section sf-section--flush sf-hero"
          data-sf-section="product-detail-hero"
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
              <a href={categoryHref} className="sf-link-line" style={{ borderBottomColor: "transparent" }}>
                {product.categoryName}
              </a>
              <span aria-hidden="true">/</span>
              <span aria-current="page" style={{ color: "var(--sf-ink)" }}>
                {product.sku}
              </span>
            </nav>

            <div className="sf-editorial-grid" style={{ alignItems: "start" }}>
              <div>
                {primaryMedia && (
                  <div className="sf-editorial-media">
                    <img
                      src={primaryMedia.path}
                      alt={t(primaryMedia.alt, locale, product.name)}
                      width={primaryMedia.width}
                      height={primaryMedia.height}
                      className="sf-editorial-img"
                    />
                  </div>
                )}

                {galleryMedia.length > 0 && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                      gap: "0.75rem",
                      marginTop: "0.75rem",
                    }}
                  >
                    {galleryMedia.map((media, index) => (
                      <div
                        key={`${media.path}-${index}`}
                        style={{
                          padding: "0.75rem",
                          background: "var(--sf-surface)",
                          border: "1px solid var(--sf-hairline)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <img
                          src={media.path}
                          alt={t(media.alt, locale, `${product.name} ${index + 2}`)}
                          width={media.width}
                          height={media.height}
                          style={{
                            width: "auto",
                            maxWidth: "100%",
                            maxHeight: "180px",
                            objectFit: "contain",
                            objectPosition: "top center",
                          }}
                          loading="lazy"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="sf-hero-copy">
                <p className="sf-eyebrow">
                  {brand} · {product.categoryName}
                </p>

                <span className="sf-sku">{product.sku}</span>

                <h1 className="sf-h1">{product.name}</h1>

                <hr className="sf-hero-rule" />

                {product.summary && <p className="sf-lead">{product.summary}</p>}

                {attributes.length > 0 && (
                  <ul className="sf-product-specs">
                    {attributes.map((attr) => (
                      <li key={attr.key} className="sf-product-spec-row">
                        <span>{t(attr.label, locale, attr.key)}</span>
                        <span>{t(attr.value, locale)}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {product.verifiedSource && (
                  <p className="sf-eyebrow" style={{ margin: 0 }}>
                    {t({ zh: "档案来源", en: "Verified Source" }, locale)}:{" "}
                    {product.verifiedSource}
                  </p>
                )}

                <div className="sf-hero-actions">
                  <a href="#inquiry" className="sf-btn sf-btn--primary">
                    {t({ zh: "立即询样", en: "Request Sample" }, locale)}
                  </a>
                  <a href={categoryHref} className="sf-link-line">
                    {t(
                      {
                        zh: `返回 ${product.categoryName}`,
                        en: `Back to ${product.categoryName}`,
                      },
                      locale
                    )}
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {(product.specs.length > 0 || product.applications.length > 0) && (
          <section
            className="sf-section sf-section--surface"
            data-sf-section="spec-table"
          >
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "款式技术档案", en: "Technical Specifications" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "规格参数与适用场景",
                        en: "Garment Specs & Applications",
                      },
                      locale
                    )}
                  </h2>
                </div>
              </div>

              {product.specs.length > 0 && (
                <div
                  style={{
                    overflowX: "auto",
                    background: "var(--sf-surface-elevated)",
                    border: "1px solid var(--sf-hairline)",
                  }}
                >
                  <table
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      textAlign: "left",
                      fontSize: "0.9375rem",
                    }}
                  >
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--sf-hairline-strong)" }}>
                        <th
                          style={{
                            padding: "1rem 1.25rem",
                            fontSize: "0.75rem",
                            fontWeight: 500,
                            letterSpacing: "0.14em",
                            textTransform: "uppercase",
                            color: "var(--sf-ink-subtle)",
                          }}
                        >
                          {t({ zh: "参数项", en: "Parameter" }, locale)}
                        </th>
                        <th
                          style={{
                            padding: "1rem 1.25rem",
                            fontSize: "0.75rem",
                            fontWeight: 500,
                            letterSpacing: "0.14em",
                            textTransform: "uppercase",
                            color: "var(--sf-ink-subtle)",
                          }}
                        >
                          {t({ zh: "数值 / 规格", en: "Specification" }, locale)}
                        </th>
                        <th
                          style={{
                            padding: "1rem 1.25rem",
                            fontSize: "0.75rem",
                            fontWeight: 500,
                            letterSpacing: "0.14em",
                            textTransform: "uppercase",
                            color: "var(--sf-ink-subtle)",
                          }}
                        >
                          {t({ zh: "原件来源", en: "Verified Source" }, locale)}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {product.specs.map((spec) => (
                        <tr
                          key={spec.key}
                          style={{ borderBottom: "1px solid var(--sf-hairline)" }}
                        >
                          <td style={{ padding: "0.95rem 1.25rem", fontWeight: 500 }}>
                            {t(spec.label, locale, spec.key)}
                          </td>
                          <td style={{ padding: "0.95rem 1.25rem", color: "var(--sf-ink-muted)" }}>
                            {spec.value}
                            {spec.unit ? ` ${spec.unit}` : ""}
                          </td>
                          <td style={{ padding: "0.95rem 1.25rem" }}>
                            <span className="sf-sku">{spec.verifiedSource}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {product.applications.length > 0 && (
                <div style={{ marginTop: "2rem" }}>
                  <p className="sf-eyebrow">
                    {t({ zh: "适用场景", en: "Applications" }, locale)}
                  </p>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "0.65rem",
                    }}
                  >
                    {product.applications.map((app) => (
                      <span
                        key={app}
                        style={{
                          padding: "0.5rem 1rem",
                          background: "var(--sf-canvas)",
                          border: "1px solid var(--sf-hairline-strong)",
                          fontSize: "0.875rem",
                          color: "var(--sf-ink)",
                        }}
                      >
                        {app}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {product.faqs.length > 0 && (
          <section className="sf-section" data-sf-section="product-faq">
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "打样答疑", en: "Garment FAQ" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "该款式打样与生产说明",
                        en: "Sampling & Production Notes",
                      },
                      locale
                    )}
                  </h2>
                </div>
              </div>

              <div className="sf-faq-list">
                {product.faqs.map((faq, index) => (
                  <details key={`${product.slug}-faq-${index}`} className="sf-faq-item">
                    <summary className="sf-faq-summary">
                      <span>{t(faq.question, locale)}</span>
                      <span aria-hidden="true">+</span>
                    </summary>
                    <p className="sf-faq-answer">
                      {t(faq.answer, locale)}
                      {faq.verifiedSource ? ` (${faq.verifiedSource})` : ""}
                    </p>
                  </details>
                ))}
              </div>
            </div>
          </section>
        )}

        {relatedProducts.length > 0 && (
          <section
            className="sf-section sf-section--surface"
            data-sf-section="related-products"
          >
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "同系列推荐", en: "Related Silhouettes" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: `更多 ${product.categoryName}`,
                        en: `More in ${product.categoryName}`,
                      },
                      locale
                    )}
                  </h2>
                </div>

                <a href={categoryHref} className="sf-link-line">
                  {t({ zh: "查看全部系列", en: "View Collection" }, locale)}
                </a>
              </div>

              <div className="sf-product-grid">
                {relatedProducts.map((item) => (
                  <article key={item.slug} className="sf-product-card">
                    {item.primaryImage && (
                      <a href={item.href} className="sf-product-media">
                        <img
                          src={item.primaryImage.path}
                          alt={t(item.primaryImage.alt, locale, item.name)}
                          width={item.primaryImage.width}
                          height={item.primaryImage.height}
                          className="sf-product-img"
                          loading="lazy"
                        />
                      </a>
                    )}

                    <div className="sf-product-body">
                      <div className="sf-product-meta">
                        <span className="sf-sku">{item.sku}</span>
                        <span className="sf-product-cat">{item.categoryName}</span>
                      </div>
                      <h3 className="sf-product-title">
                        <a href={item.href}>{item.name}</a>
                      </h3>
                      {item.summary && <p className="sf-body">{item.summary}</p>}
                      <div style={{ marginTop: "auto", paddingTop: "0.75rem" }}>
                        <a href={item.href} className="sf-link-line">
                          {t({ zh: "查看款式细节", en: "View Look" }, locale)}
                        </a>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        <section id="inquiry" className="sf-section" data-sf-section="inquiry-band">
          <div className="sf-container sf-inquiry-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {t({ zh: "款式打样咨询", en: "Sample Inquiry" }, locale)}
              </p>
              <h2 className="sf-h2">
                {t(
                  {
                    zh: `预约 ${product.sku} 试样与报价`,
                    en: `Request a Sample for ${product.name}`,
                  },
                  locale
                )}
              </h2>
              <p className="sf-lead">
                {t(
                  {
                    zh: "提交您的面料偏好、尺码分配与目标起订量，我们的制版团队将在 1 个工作日内响应。",
                    en: "Share your swatch preference, size breakdown, and target batch quantity for this silhouette.",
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
                productName: product.name,
                sku: product.sku,
                sourcePage: `/${locale}/products/${slug}`,
              }}
            />
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </>
  );
}
