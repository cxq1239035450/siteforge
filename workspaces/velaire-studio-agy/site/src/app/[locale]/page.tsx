import type { Metadata } from "next";
import { InquiryForm } from "../../components/InquiryForm";
import { ProductShowcaseTabs } from "../../components/ProductShowcaseTabs";
import { SiteFooter } from "../../components/SiteFooter";
import { SiteHeader } from "../../components/SiteHeader";
import {
  buildAlternates,
  buildCanonical,
  buildOrganizationJsonLd,
  dossier,
  getAllFaqs,
  getBrand,
  getCategories,
  getLocales,
  getProducts,
  t,
} from "../../lib/dossier";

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
  const summary = t(dossier.companyProfile?.summary, locale, dossier.legalName);
  const headline = t(
    {
      zh: "独立设计师女装打样与小批量精裁工坊",
      en: "Precision Patterning & Small-Batch Couture Development",
    },
    locale
  );

  return {
    title: `${brand} — ${headline}`,
    description: summary,
    alternates: {
      canonical: buildCanonical(`/${locale}`),
      languages: buildAlternates(""),
    },
  };
}

export default async function HomePage({ params }: PageProps) {
  const { locale } = await params;
  const brand = getBrand(locale);
  const categories = getCategories(locale);
  const products = getProducts(locale);
  const faqs = getAllFaqs(locale, 8);

  const runwayLooks = products
    .filter(
      (item): item is (typeof products)[number] & {
        primaryImage: NonNullable<(typeof products)[number]["primaryImage"]>;
      } => Boolean(item.primaryImage)
    )
    .slice(0, 3);

  const editorialLook =
    products.find((item, index) => index >= 3 && Boolean(item.primaryImage)) ??
    products.find((item) => Boolean(item.primaryImage));
  const editorialImage = editorialLook?.primaryImage ?? dossier.heroMedia;

  const metrics = dossier.trustSignals.factoryMetrics;
  const highlights = dossier.highlights ?? [];
  const processSteps = dossier.processSteps ?? [];
  const regions = dossier.trustSignals.clientRegions;
  const methodology = t(dossier.trustSignals.manufacturingMethodology, locale);
  const companySummary = t(dossier.companyProfile?.summary, locale, dossier.legalName);
  const primaryCategoryHref = categories[0]?.href ?? `/${locale}/categories/dresses`;

  const orgJsonLd = buildOrganizationJsonLd(locale);
  const faqJsonLd =
    faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: item.answer,
            },
          })),
        }
      : null;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      )}

      <SiteHeader locale={locale} currentPath={`/${locale}`} />

      <main id="main-content">
        <section className="sf-section sf-section--flush sf-hero" data-sf-section="hero-banner">
          <div className="sf-container sf-hero-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {brand}
                {dossier.foundedYear ? ` · Est. ${dossier.foundedYear}` : ""}
              </p>

              <h1 className="sf-display">
                {t(
                  {
                    zh: "独立设计师女装打样与小批量精裁工坊",
                    en: "Precision Patterning & Small-Batch Couture Development",
                  },
                  locale
                )}
              </h1>

              <hr className="sf-hero-rule" />

              <p className="sf-lead">{companySummary}</p>

              <div className="sf-hero-actions">
                <a href="#inquiry" className="sf-btn sf-btn--primary">
                  {t({ zh: "预约打样咨询", en: "Request a Sample" }, locale)}
                </a>
                <a href={primaryCategoryHref} className="sf-link-line">
                  {t({ zh: "浏览成衣系列", en: "Explore Collections" }, locale)}
                </a>
              </div>
            </div>

            {runwayLooks.length > 0 && (
              <div className="sf-hero-triptych" aria-label={t({ zh: "秀场廓形三联画", en: "Runway Lookbook Triptych" }, locale)}>
                {runwayLooks.map((look, index) => (
                  <a
                    key={look.slug}
                    href={look.href}
                    className={`sf-triptych-frame${index === 1 ? " sf-triptych-frame--offset" : ""}`}
                  >
                    <img
                      src={look.primaryImage.path}
                      alt={t(look.primaryImage.alt, locale, look.name)}
                      width={look.primaryImage.width}
                      height={look.primaryImage.height}
                      className="sf-triptych-img"
                    />
                    <span className="sf-triptych-caption">
                      <span className="sf-sku">{look.sku}</span>
                      <span>{look.categoryName}</span>
                    </span>
                  </a>
                ))}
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

        <section id="lookbook" className="sf-section" data-sf-section="product-showcase">
          <div className="sf-container">
            <div className="sf-section-head">
              <div className="sf-section-head__copy">
                <p className="sf-eyebrow">
                  {t({ zh: "系列画册", en: "Atelier Lookbook" }, locale)}
                </p>
                <h2 className="sf-h2">
                  {t(
                    {
                      zh: "精选成衣廓形与款号档案",
                      en: "Signature Silhouettes by SKU",
                    },
                    locale
                  )}
                </h2>
              </div>

              <a href={primaryCategoryHref} className="sf-link-line">
                {t({ zh: "进入成衣分类", en: "View All Categories" }, locale)}
              </a>
            </div>

            <ProductShowcaseTabs locale={locale} />
          </div>
        </section>

        <section className="sf-section sf-section--surface" data-sf-section="craft-story">
          <div className="sf-container sf-editorial-grid">
            {editorialImage && (
              <div className="sf-editorial-media">
                <img
                  src={editorialImage.path}
                  alt={t(editorialImage.alt, locale, brand)}
                  width={editorialImage.width}
                  height={editorialImage.height}
                  className="sf-editorial-img"
                  loading="lazy"
                />
              </div>
            )}

            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {t({ zh: "版型与工艺", en: "Pattern & Fit Atelier" }, locale)}
              </p>
              <h2 className="sf-h2">
                {t(
                  {
                    zh: "先定版型与垂坠，再进入小批量生产",
                    en: "Fit Before Volume, Refined on Every Sample",
                  },
                  locale
                )}
              </h2>
              <p className="sf-lead">{companySummary}</p>
              {methodology && <p className="sf-body">{methodology}</p>}
              <div>
                <a href={`/${locale}/craftsmanship`} className="sf-link-line">
                  {t({ zh: "了解制版与试样流程", en: "Explore Fit & Patterning" }, locale)}
                </a>
              </div>
            </div>
          </div>
        </section>

        {processSteps.length > 0 && (
          <section className="sf-section sf-section--dark" data-sf-section="process-steps">
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "打样与生产流程", en: "Development Workflow" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "四阶段小批量研发体系",
                        en: "Four-Stage Sampling & Production",
                      },
                      locale
                    )}
                  </h2>
                </div>

                <a href={`/${locale}/small-batch`} className="sf-btn sf-btn--outline">
                  {t({ zh: "查看小单标准", en: "Small-Batch Program" }, locale)}
                </a>
              </div>

              <div className="sf-process-grid">
                {processSteps.map((step, index) => (
                  <article key={t(step.title, locale, `step-${index}`)} className="sf-process-step">
                    <span className="sf-step-num">{String(index + 1).padStart(2, "0")}</span>
                    <h3 className="sf-h3">{t(step.title, locale)}</h3>
                    <p
                      className="sf-body"
                      style={{ color: "var(--sf-ink-on-dark-muted)" }}
                    >
                      {t(step.description, locale)}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {highlights.length > 0 && (
          <section className="sf-section" data-sf-section="atelier-standards">
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "工坊标准", en: "Studio Standards" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "选料、贴牌与品控细节",
                        en: "Material Selection & Private Labelling",
                      },
                      locale
                    )}
                  </h2>
                </div>

                <a href={`/${locale}/about`} className="sf-link-line">
                  {t({ zh: "关于工作室", en: "About the Studio" }, locale)}
                </a>
              </div>

              <div className="sf-bento-grid">
                {highlights.map((item, index) => (
                  <article key={t(item.title, locale, `highlight-${index}`)} className="sf-bento-card">
                    <span className="sf-card-index">{String(index + 1).padStart(2, "0")}</span>
                    <h3 className="sf-h3">{t(item.title, locale)}</h3>
                    <p className="sf-body">{t(item.description, locale)}</p>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {faqs.length > 0 && (
          <section className="sf-section sf-section--surface" data-sf-section="faq-section">
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  {regions.length > 0 && (
                    <p className="sf-eyebrow">{regions.join(" · ")}</p>
                  )}
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "独立品牌合作常见问题",
                        en: "Sampling & Production FAQ",
                      },
                      locale
                    )}
                  </h2>
                </div>
              </div>

              <div className="sf-faq-list">
                {faqs.map((faq) => (
                  <details key={faq.id} className="sf-faq-item">
                    <summary className="sf-faq-summary">
                      <span>{faq.question}</span>
                      <span aria-hidden="true">+</span>
                    </summary>
                    <p className="sf-faq-answer">{faq.answer}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>
        )}

        <section id="inquiry" className="sf-section" data-sf-section="inquiry-band">
          <div className="sf-container sf-inquiry-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {t({ zh: "预约打样", en: "Direct Studio Inquiry" }, locale)}
              </p>
              <h2 className="sf-h2">
                {t(
                  {
                    zh: "提交技术资料与打样需求",
                    en: "Begin a Sampling Consultation",
                  },
                  locale
                )}
              </h2>
              <p className="sf-lead">
                {t(
                  {
                    zh: "欢迎发送款式草图、参考样衣、面料偏好与预计起订量，我们的制版与打样团队将在 1 个工作日内回复。",
                    en: "Share your technical pack, reference silhouette, swatch preferences, or target batch size with our pattern studio.",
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

            <InquiryForm locale={locale} productContext={{ sourcePage: `/${locale}` }} />
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </>
  );
}
