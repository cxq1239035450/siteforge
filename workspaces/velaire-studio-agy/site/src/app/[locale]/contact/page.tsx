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
  const title = t({ zh: "预约打样与联系我们", en: "Inquire & Contact" }, locale);
  const description = t(
    {
      zh: "联系工作室预约打样、提交技术资料包或咨询小批量女装生产排期。",
      en: "Contact our studio to request a sample, submit a technical pack, or schedule small-batch womenswear production.",
    },
    locale
  );

  return {
    title: `${title} — ${brand}`,
    description,
    alternates: {
      canonical: buildCanonical(`/${locale}/contact`),
      languages: buildAlternates("/contact"),
    },
  };
}

export default async function ContactPage({ params }: PageProps) {
  const { locale } = await params;
  const brand = getBrand(locale);
  const categories = getCategories(locale);
  const primaryCategoryHref = categories[0]?.href ?? `/${locale}/categories/dresses`;
  const regions = dossier.trustSignals.clientRegions;
  const metrics = dossier.trustSignals.factoryMetrics;
  const orgJsonLd = buildOrganizationJsonLd(locale);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />

      <SiteHeader locale={locale} currentPath={`/${locale}/contact`} />

      <main id="main-content">
        <section
          className="sf-section sf-section--flush sf-hero"
          data-sf-section="contact-hero"
        >
          <div className="sf-container">
            <div className="sf-hero-copy" style={{ maxWidth: "48rem" }}>
              <p className="sf-eyebrow">
                {brand} · {t({ zh: "预约打样", en: "Studio Inquiry" }, locale)}
              </p>

              <h1 className="sf-h1">
                {t(
                  {
                    zh: "预约打样与合作咨询",
                    en: "Inquire & Book a Sample",
                  },
                  locale
                )}
              </h1>

              <hr className="sf-hero-rule" />

              <p className="sf-lead">
                {t(
                  {
                    zh: "欢迎独立设计师女装品牌提交技术资料包、参考样衣或面料偏好，我们的制版与打样团队将在 1 个工作日内回复。",
                    en: "Share your technical pack, reference garment, or fabric direction with our pattern studio. We respond within one working day.",
                  },
                  locale
                )}
              </p>

              <div className="sf-hero-actions">
                <a href={primaryCategoryHref} className="sf-link-line">
                  {t({ zh: "浏览成衣系列", en: "Explore Collections" }, locale)}
                </a>
                <a href={`/${locale}/small-batch`} className="sf-link-line">
                  {t({ zh: "查看小单研发标准", en: "Small-Batch Program" }, locale)}
                </a>
              </div>
            </div>
          </div>
        </section>

        <section
          id="inquiry"
          className="sf-section sf-section--surface"
          data-sf-section="contact-inquiry"
        >
          <div className="sf-container sf-inquiry-grid">
            <div className="sf-hero-copy">
              <div>
                <p className="sf-eyebrow">
                  {t({ zh: "直接联系方式", en: "Direct Contact" }, locale)}
                </p>
                <h2 className="sf-h2">
                  {t({ zh: "工作室联络信息", en: "Reach the Atelier" }, locale)}
                </h2>
              </div>

              <div style={{ display: "grid", gap: "0.75rem" }}>
                {dossier.contact.email && (
                  <p className="sf-body">
                    <span className="sf-label" style={{ display: "block", marginBottom: "0.2rem" }}>
                      {t({ zh: "电子邮箱", en: "Email" }, locale)}
                    </span>
                    <a href={`mailto:${dossier.contact.email}`} className="sf-link-line">
                      {dossier.contact.email}
                    </a>
                  </p>
                )}

                {dossier.contact.phone && (
                  <p className="sf-body">
                    <span className="sf-label" style={{ display: "block", marginBottom: "0.2rem" }}>
                      {t({ zh: "联系电话", en: "Telephone" }, locale)}
                    </span>
                    <a
                      href={`tel:${dossier.contact.phone.replace(/\s+/g, "")}`}
                      className="sf-link-line"
                    >
                      {dossier.contact.phone}
                    </a>
                  </p>
                )}

                {dossier.contact.whatsapp && (
                  <p className="sf-body">
                    <span className="sf-label" style={{ display: "block", marginBottom: "0.2rem" }}>
                      WhatsApp
                    </span>
                    <span>{dossier.contact.whatsapp}</span>
                  </p>
                )}
              </div>

              {dossier.contact.addresses.length > 0 && (
                <div style={{ display: "grid", gap: "0.9rem" }}>
                  <p className="sf-eyebrow" style={{ marginBottom: 0 }}>
                    {t({ zh: "办公与工坊地址", en: "Atelier Locations" }, locale)}
                  </p>
                  {dossier.contact.addresses.map((addr, index) => (
                    <div
                      key={`${addr.label}-${index}`}
                      className="sf-bento-card"
                      style={{ padding: "1.25rem", background: "var(--sf-canvas)" }}
                    >
                      <span className="sf-sku">
                        {addr.label || t({ zh: "工坊地址", en: "Studio" }, locale)}
                        {addr.countryCode ? ` · ${addr.countryCode}` : ""}
                      </span>
                      <p className="sf-body" style={{ color: "var(--sf-ink)" }}>
                        {t(addr.fullAddress, locale)}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <div
                className="sf-bento-card"
                style={{ padding: "1.5rem", background: "var(--sf-canvas)" }}
              >
                <span className="sf-sku">
                  {t({ zh: "合作须知", en: "Sampling Notes" }, locale)}
                </span>
                {metrics.length > 0 && (
                  <ul className="sf-product-specs" style={{ marginTop: "0.25rem" }}>
                    {metrics.map((metric) => (
                      <li key={metric.key} className="sf-product-spec-row">
                        <span>{t(metric.label, locale, metric.key)}</span>
                        <span>
                          {metric.value}
                          {metric.unit ? ` ${metric.unit}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {regions.length > 0 && (
                  <p className="sf-body" style={{ marginTop: "0.5rem" }}>
                    {t(
                      {
                        zh: `服务区域：${regions.join(" · ")}`,
                        en: `Client Regions: ${regions.join(" · ")}`,
                      },
                      locale
                    )}
                  </p>
                )}
              </div>
            </div>

            <InquiryForm
              locale={locale}
              productContext={{ sourcePage: `/${locale}/contact` }}
            />
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </>
  );
}
