import { dossier, getBrand, getCategories, t } from "../lib/dossier";

export interface SiteFooterProps {
  locale: string;
}

export function SiteFooter({ locale }: SiteFooterProps) {
  const brand = getBrand(locale);
  const categories = getCategories(locale);
  const summary = t(dossier.companyProfile?.summary, locale, dossier.legalName);
  const regions = dossier.trustSignals.clientRegions;

  const studioLinks = [
    { label: t({ zh: "首页画册", en: "Lookbook" }, locale), href: `/${locale}` },
    { label: t({ zh: "制版与试样", en: "Fit & Pattern" }, locale), href: `/${locale}/craftsmanship` },
    { label: t({ zh: "小单研发", en: "Small-Batch" }, locale), href: `/${locale}/small-batch` },
    { label: t({ zh: "关于工作室", en: "Studio" }, locale), href: `/${locale}/about` },
    { label: t({ zh: "预约打样", en: "Inquire" }, locale), href: `/${locale}/contact` },
  ];

  return (
    <footer className="sf-footer" data-sf-section="site-footer">
      <div className="sf-container">
        <div className="sf-footer-grid">
          <div>
            <p className="sf-brand-name" style={{ color: "var(--sf-ink-on-dark)", margin: "0 0 0.85rem" }}>
              {brand}
            </p>
            <p className="sf-body" style={{ color: "var(--sf-ink-on-dark-muted)", maxWidth: "34ch" }}>
              {summary}
            </p>
            {regions.length > 0 && (
              <p
                className="sf-eyebrow"
                style={{ color: "var(--sf-ink-on-dark-muted)", marginTop: "1.25rem", marginBottom: 0 }}
              >
                {regions.join(" · ")}
              </p>
            )}
          </div>

          <div>
            <h2 className="sf-footer-heading">
              {t({ zh: "成衣系列", en: "Collections" }, locale)}
            </h2>
            <ul className="sf-footer-list">
              {categories.map((cat) => (
                <li key={cat.slug}>
                  <a href={cat.href} className="sf-footer-link">
                    {cat.name}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="sf-footer-heading">
              {t({ zh: "工作室频道", en: "Studio" }, locale)}
            </h2>
            <ul className="sf-footer-list">
              {studioLinks.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="sf-footer-link">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="sf-footer-heading">
              {t({ zh: "联系我们", en: "Contact" }, locale)}
            </h2>
            <ul className="sf-footer-list">
              {dossier.contact.email && (
                <li>
                  <a href={`mailto:${dossier.contact.email}`} className="sf-footer-link">
                    {dossier.contact.email}
                  </a>
                </li>
              )}
              {dossier.contact.phone && (
                <li>
                  <a
                    href={`tel:${dossier.contact.phone.replace(/\s+/g, "")}`}
                    className="sf-footer-link"
                  >
                    {dossier.contact.phone}
                  </a>
                </li>
              )}
              {dossier.contact.whatsapp && (
                <li>
                  <span>WhatsApp: {dossier.contact.whatsapp}</span>
                </li>
              )}
              {dossier.contact.addresses.map((addr, idx) => (
                <li key={`${addr.label}-${idx}`}>
                  <span>
                    {addr.label ? `${addr.label}: ` : ""}
                    {t(addr.fullAddress, locale)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="sf-footer-bottom">
          <span>
            © {dossier.legalName}
            {dossier.foundedYear ? ` · Est. ${dossier.foundedYear}` : ""}
          </span>
          <span>
            {t(
              {
                zh: "独立设计师女装打样与小批量生产",
                en: "Womenswear Patterning & Small-Batch Production",
              },
              locale
            )}
          </span>
        </div>
      </div>
    </footer>
  );
}
