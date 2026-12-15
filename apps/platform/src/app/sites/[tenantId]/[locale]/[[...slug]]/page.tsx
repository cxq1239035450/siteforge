import React from "react";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { loadCompiledTenantSite } from "../../../../../lib/tenant-store";
import { BlockRenderer } from "../../../../../components/BlockRenderer";

interface RouteParams {
  tenantId: string;
  locale: string;
  slug?: string[];
}

const FOOTER_LABELS: Record<
  string,
  { nav: string; contact: string; directDesc: string }
> = {
  en: {
    nav: "Navigation",
    contact: "Engineering & Contact",
    directDesc:
      "Verified industrial equipment specifications, technical parameters, and direct factory RFQ support.",
  },
  zh: {
    nav: "站点导航",
    contact: "工程联络与工厂地址",
    directDesc:
      "提供经核验的工业自动化设备技术参数、选型对比矩阵与工厂直连工程报价服务。",
  },
  vi: {
    nav: "Điều hướng",
    contact: "Liên hệ kỹ thuật & Nhà máy",
    directDesc:
      "Thông số kỹ thuật thiết bị tự động hóa đã kiểm chứng và hỗ trợ báo giá trực tiếp từ nhà máy.",
  },
};

/** 生成客户独立站页面的 Canonical 与多语种双向 Hreflang 元数据。 */
export async function generateMetadata({
  params,
}: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const { tenantId, locale, slug } = await params;
  const site = await loadCompiledTenantSite(tenantId);
  if (!site) return {};

  const route = "/" + [locale, ...(slug ?? [])].join("/");
  const page = site.pages.find((p) => p.route === route);
  if (!page) return {};

  return {
    title: page.title,
    description: page.description,
    alternates: {
      canonical: page.canonicalUrl,
      languages: page.alternates,
    },
  };
}

/** 渲染零后台 UI 库污染的多租户企业独立站纯净语义 SSR 页面。 */
export default async function TenantStorefrontPage({
  params,
}: {
  params: Promise<RouteParams>;
}) {
  const { tenantId, locale, slug } = await params;
  const site = await loadCompiledTenantSite(tenantId);
  if (!site) notFound();

  const route = "/" + [locale, ...(slug ?? [])].join("/");
  const page = site.pages.find((p) => p.route === route);
  if (!page) notFound();

  const hdrs = await headers();
  const host = (hdrs.get("host") ?? "localhost:3111").toLowerCase();
  const isDirectPreview =
    host === "localhost:3111" ||
    host === "127.0.0.1:3111" ||
    /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(host);
  const linkPrefix = isDirectPreview ? `/sites/${tenantId}` : "";

  const brand = site.brandName[locale] ?? site.brandName.en ?? site.tenantId;
  const monogram = brand.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, "").slice(0, 2).toUpperCase() || "SF";
  const navItems = site.navigation[locale] ?? [];
  const suffixAfterLocale =
    slug && slug.length > 0 ? `/${slug.join("/")}` : "";
  const fl = FOOTER_LABELS[locale] ?? FOOTER_LABELS.en;

  return (
    <div
      lang={locale}
      className="sf-storefront"
      style={
        {
          "--sf-primary": site.designTokens.primaryColor,
          "--sf-accent": site.designTokens.accentColor,
          "--sf-surface": site.designTokens.surfaceColor,
        } as React.CSSProperties
      }
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": page.jsonLdGraph,
          }).replace(/</g, "\\u003c"),
        }}
      />

      <header className="sf-site-header">
        <div className="sf-container sf-header-inner">
          <a href={`${linkPrefix}/${locale}`} className="sf-brand-link">
            <span className="sf-brand-mark" aria-hidden="true">
              {monogram}
            </span>
            <span>{brand}</span>
          </a>

          <nav aria-label="Primary" className="sf-nav-links">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={`${linkPrefix}${item.href}`}
                className="sf-nav-link"
                aria-current={item.href === route ? "page" : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="sf-header-actions">
            <nav aria-label="Language switcher" className="sf-lang-switch">
              {site.locales.map((loc) => (
                <a
                  key={loc}
                  href={`${linkPrefix}/${loc}${suffixAfterLocale}`}
                  hrefLang={loc}
                  className="sf-lang-pill"
                  aria-current={loc === locale ? "true" : undefined}
                >
                  {loc}
                </a>
              ))}
            </nav>
          </div>
        </div>
      </header>

      <main>
        <BlockRenderer blocks={page.blocks} linkPrefix={linkPrefix} />
      </main>

      <footer className="sf-site-footer">
        <div className="sf-container">
          <div className="sf-footer-grid">
            <div>
              <p className="sf-footer-brand">{brand}</p>
              <p className="sf-footer-addr">{fl.directDesc}</p>
            </div>

            <div>
              <p className="sf-footer-heading">{fl.nav}</p>
              <ul className="sf-footer-links">
                {navItems.map((item) => (
                  <li key={item.href}>
                    <a href={`${linkPrefix}${item.href}`}>{item.label}</a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="sf-footer-heading">{fl.contact}</p>
              <p className="sf-footer-meta">
                Email: {site.contact.email} · Tel: {site.contact.phone}
              </p>
              {site.contact.addresses.map((a) => (
                <p key={a.label} className="sf-footer-addr">
                  {a.label}: {a.fullAddress[locale] ?? a.fullAddress.en}
                </p>
              ))}
            </div>
          </div>

          <div className="sf-footer-bottom">
            <span>
              © {new Date().getFullYear()} {brand}. All technical parameters verified against enterprise dossier.
            </span>
            <span>{site.domain}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
