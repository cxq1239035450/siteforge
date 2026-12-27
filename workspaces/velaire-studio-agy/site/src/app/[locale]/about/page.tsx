import type { Metadata } from "next";
import { InquiryForm } from "../../../components/InquiryForm";
import { SiteFooter } from "../../../components/SiteFooter";
import { SiteHeader } from "../../../components/SiteHeader";
import {
  buildAlternates,
  buildCanonical,
  buildOrganizationJsonLd,
  dossier,
  getBrand,
  getCategories,
  getLocales,
  getProducts,
  t,
} from "../../../lib/dossier";

export const dynamicParams = false;

type PageProps = {
  params: Promise<{ locale: string }>;
};

export function generateStaticParams() {
  return getLocales().map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const brand = getBrand(locale);
  const title = t({ zh: "关于工作室", en: "About the Studio" }, locale);
  const description = t(dossier.companyProfile?.summary, locale, dossier.legalName);

  return {
    title: `${title} — ${brand}`,
    description,
    alternates: {
      canonical: buildCanonical(`/${locale}/about`),
      languages: buildAlternates("/about"),
    },
  };
}

export default async function AboutPage({ params }: PageProps) {
  const { locale } = await params;
  const brand = getBrand(locale);
  const categories = getCategories(locale);
  const products = getProducts(locale);

  const primaryCategoryHref = categories[0]?.href ?? `/${locale}/categories/dresses`;
  const companySummary = t(dossier.companyProfile?.summary, locale, dossier.legalName);
  const methodology = t(dossier.trustSignals.manufacturingMethodology, locale);
  const metrics = dossier.trustSignals.factoryMetrics;
  const certifications = dossier.trustSignals.certifications;
  const regions = dossier.trustSignals.clientRegions;
  const highlights = dossier.highlights ?? [];
  const partnerBrands = dossier.partnerBrands ?? [];
  const factoryMedia = (dossier.factoryMedia ?? []).filter((m) =>
    m.path.startsWith("/media/")
  );

  const fallbackProductImage = products.find((item) =>
    Boolean(item.primaryImage)
  )?.primaryImage;
  const heroImage = factoryMedia[0] ?? dossier.heroMedia ?? fallbackProductImage;

  const orgJsonLd = buildOrganizationJsonLd(locale);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />

      <SiteHeader locale={locale} currentPath={`/${locale}/about`} />

      <main id="main-content">
        <section
          className="sf-section sf-section--flush sf-hero"
          data-sf-section="about-hero"
        >
          <div className="sf-container sf-hero-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {brand}
                {dossier.foundedYear ? ` · Est. ${dossier.foundedYear}` : ""}
              </p>

              <h1 className="sf-h1">
                {t({ zh: "关于工作室", en: "About the Studio" }, locale)}
              </h1>

              <hr className="sf-hero-rule" />

              <p className="sf-lead">{companySummary}</p>

              <p className="sf-body">
                {dossier.legalName}
                {dossier.foundedYear
                  ? ` · ${t({ zh: "创立于", en: "Founded" }, locale)} ${dossier.foundedYear}`
                  : ""}
              </p>

              <div className="sf-hero-actions">
                <a href="#inquiry" className="sf-btn sf-btn--primary">
                  {t({ zh: "预约打样咨询", en: "Request a Sample" }, locale)}
                </a>
                <a href={`/${locale}/craftsmanship`} className="sf-link-line">
                  {t({ zh: "查看制版与试样工艺", en: "Fit & Pattern Atelier" }, locale)}
                </a>
              </div>
            </div>

            {heroImage && (
              <div className="sf-editorial-media">
                <img
                  src={heroImage.path}
                  alt={t(heroImage.alt, locale, brand)}
                  width={heroImage.width}
                  height={heroImage.height}
                  className="sf-editorial-img"
                />
              </div>
            )}
          </div>
        </section>

        {metrics.length > 0 && (
          <section className="sf-metrics-strip" data-sf-section="metrics-strip">
            <div className="sf-container sf-metrics-grid">
              {metrics.map((metric) => (
                <div key={metric.key} className="sf-metric-item">
                  <div className="sf-metric-value">{metric.value}</div>
                  {metric.unit && <div className="sf-metric-unit">{metric.unit}</div>}
                  <div className="sf-metric-label">{t(metric.label, locale, metric.key)}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section
          className="sf-section sf-section--surface"
          data-sf-section="factory-overview"
        >
          <div className="sf-container">
            <div className="sf-section-head">
              <div className="sf-section-head__copy">
                <p className="sf-eyebrow">
                  {t({ zh: "制造实力与交付", en: "Atelier & Delivery" }, locale)}
                </p>
                <h2 className="sf-h2">
                  {t(
                    {
                      zh: "专注独立女装品牌的版型开发与小批量精裁",
                      en: "Dedicated Patterning & Small-Batch Production",
                    },
                    locale
                  )}
                </h2>
              </div>

              <a href={primaryCategoryHref} className="sf-link-line">
                {t({ zh: "浏览成衣系列", en: "Explore Collections" }, locale)}
              </a>
            </div>

            <div className="sf-editorial-grid" style={{ alignItems: "start" }}>
              <div className="sf-hero-copy">
                {methodology && <p className="sf-lead">{methodology}</p>}

                {regions.length > 0 && (
                  <div>
                    <p className="sf-eyebrow">
                      {t({ zh: "全球交付区域", en: "Client Regions" }, locale)}
                    </p>
                    <p className="sf-body">{regions.join(" · ")}</p>
                  </div>
                )}

                {certifications.length > 0 && (
                  <div>
                    <p className="sf-eyebrow">
                      {t({ zh: "质量体系与认证", en: "Quality & Certifications" }, locale)}
                    </p>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem" }}>
                      {certifications.map((cert) => (
                        <span
                          key={cert}
                          style={{
                            padding: "0.45rem 0.9rem",
                            background: "var(--sf-canvas)",
                            border: "1px solid var(--sf-hairline-strong)",
                            fontSize: "0.8125rem",
                            color: "var(--sf-ink)",
                          }}
                        >
                          {cert}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {partnerBrands.length > 0 && (
                  <div>
                    <p className="sf-eyebrow">
                      {t({ zh: "合作品牌", en: "Partner Labels" }, locale)}
                    </p>
                    <p className="sf-body">
                      {partnerBrands.map((partner) => partner.name).join(" · ")}
                    </p>
                  </div>
                )}
              </div>

              <div style={{ display: "grid", gap: "1.25rem" }}>
                {dossier.contact.addresses.map((addr, index) => (
                  <div
                    key={`${addr.label}-${index}`}
                    className="sf-bento-card"
                    style={{ background: "var(--sf-canvas)" }}
                  >
                    <span className="sf-sku">
                      {addr.label || t({ zh: "工作室地址", en: "Studio Address" }, locale)}
                      {addr.countryCode ? ` · ${addr.countryCode}` : ""}
                    </span>
                    <p className="sf-body" style={{ color: "var(--sf-ink)" }}>
                      {t(addr.fullAddress, locale)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {factoryMedia.length > 0 && (
              <div
                className="sf-product-grid"
                style={{ marginTop: "2.5rem" }}
              >
                {factoryMedia.map((media, index) => (
                  <figure
                    key={`${media.path}-${index}`}
                    className="sf-product-card"
                    style={{ margin: 0 }}
                  >
                    <div className="sf-product-media">
                      <img
                        src={media.path}
                        alt={t(media.alt, locale, `${brand} ${index + 1}`)}
                        width={media.width}
                        height={media.height}
                        className="sf-product-img"
                        loading="lazy"
                      />
                    </div>
                  </figure>
                ))}
              </div>
            )}
          </div>
        </section>

        {highlights.length > 0 && (
          <section className="sf-section" data-sf-section="atelier-standards">
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "工坊准则", en: "Studio Standards" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "从选料、制版到成品出货的细节把控",
                        en: "Craft, Material Selection & Inspection",
                      },
                      locale
                    )}
                  </h2>
                </div>

                <a href={`/${locale}/small-batch`} className="sf-link-line">
                  {t({ zh: "查看小单研发标准", en: "Small-Batch Program" }, locale)}
                </a>
              </div>

              <div className="sf-bento-grid">
                {highlights.map((item, index) => (
                  <article
                    key={t(item.title, locale, `highlight-${index}`)}
                    className="sf-bento-card"
                  >
                    <span className="sf-sku">{String(index + 1).padStart(2, "0")}</span>
                    <h3 className="sf-h3">{t(item.title, locale)}</h3>
                    <p className="sf-body">{t(item.description, locale)}</p>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        <section
          id="inquiry"
          className="sf-section sf-section--surface"
          data-sf-section="inquiry-band"
        >
          <div className="sf-container sf-inquiry-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {t({ zh: "工作室对接", en: "Direct Studio Inquiry" }, locale)}
              </p>
              <h2 className="sf-h2">
                {t(
                  {
                    zh: "预约参观工坊或开启首轮打样",
                    en: "Schedule a Sampling Consultation",
                  },
                  locale
                )}
              </h2>
              <p className="sf-lead">
                {t(
                  {
                    zh: "欢迎发送您的品牌介绍、款式草图与预计起订规模，我们的团队将在 1 个工作日内回复。",
                    en: "Share your label profile, garment sketches, and target batch size with our studio team.",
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
                {dossier.contact.whatsapp && (
                  <p className="sf-body">WhatsApp: {dossier.contact.whatsapp}</p>
                )}
              </div>
            </div>

            <InquiryForm
              locale={locale}
              productContext={{ sourcePage: `/${locale}/about` }}
            />
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </>
  );
}
