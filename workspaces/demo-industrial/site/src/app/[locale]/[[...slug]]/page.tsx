import React from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import siteData from "../../../data/site.json";
import { BlockRenderer, type StandaloneBlock } from "../../../components/BlockRenderer";
import { resolveStorefrontTheme } from "../../../lib/storefront-theme";

export const dynamicParams = false;

interface RouteParams {
  locale: string;
  slug?: string[];
}

const FOOTER_LABELS: Record<string, { nav: string; contact: string; directDesc: string }> = {
  en: {
    nav: "Navigation",
    contact: "Engineering & Contact",
    directDesc: "Verified industrial equipment specifications, technical parameters, and direct factory RFQ support.",
  },
  zh: {
    nav: "站点导航",
    contact: "工程联络与工厂地址",
    directDesc: "提供经核验的工业自动化设备技术参数、选型对比矩阵与工厂直连工程报价服务。",
  },
  vi: {
    nav: "Điều hướng",
    contact: "Liên hệ kỹ thuật & Nhà máy",
    directDesc: "Thông số kỹ thuật thiết bị tự động hóa đã kiểm chứng và hỗ trợ báo giá trực tiếp từ nhà máy.",
  },
};

/** 在编译期枚举整站全部语种与业务路由，实现 100% 静态预编译与编译期错误阻断。 */
export function generateStaticParams(): RouteParams[] {
  return siteData.pages.map((p) => {
    const segments = p.route.split("/").filter(Boolean);
    const [locale, ...rest] = segments;
    return rest.length > 0 ? { locale, slug: rest } : { locale, slug: [] };
  });
}

function findCompiledPage(locale: string, slug?: string[]) {
  const route = "/" + [locale, ...(slug ?? [])].join("/");
  return siteData.pages.find((p) => p.route === route);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const page = findCompiledPage(locale, slug);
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

export default async function StandaloneStorefrontPage({
  params,
}: {
  params: Promise<RouteParams>;
}) {
  const { locale, slug } = await params;
  const page = findCompiledPage(locale, slug);
  if (!page) notFound();

  const route = "/" + [locale, ...(slug ?? [])].join("/");
  const brandMap = siteData.brandName as Record<string, string>;
  const brand = brandMap[locale] ?? brandMap.en ?? siteData.tenantId;
  const monogram = brand.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, "").slice(0, 2).toUpperCase() || "SF";
  const navMap = siteData.navigation as Record<string, Array<{ label: string; href: string }>>;
  const navItems = navMap[locale] ?? [];
  const suffixAfterLocale = slug && slug.length > 0 ? `/${slug.join("/")}` : "";
  const fl = FOOTER_LABELS[locale] ?? FOOTER_LABELS.en;
  const theme = resolveStorefrontTheme(
    siteData.designTokens as unknown as Record<string, unknown>
  );

  return (
    <div
      lang={locale}
      className="sf-storefront"
      {...theme.dataAttributes}
      style={theme.style as React.CSSProperties}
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
          <a href={`/${locale}`} className="sf-brand-link">
            <span className="sf-brand-mark" aria-hidden="true">{monogram}</span>
            <span>{brand}</span>
          </a>

          <nav aria-label="Primary" className="sf-nav-links">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="sf-nav-link"
                aria-current={item.href === route ? "page" : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <nav aria-label="Language switcher" className="sf-lang-switch">
            {siteData.locales.map((loc) => (
              <a
                key={loc}
                href={`/${loc}${suffixAfterLocale}`}
                hrefLang={loc}
                className="sf-lang-pill"
                aria-current={loc === locale ? "true" : undefined}
              >
                {loc}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <main>
        <BlockRenderer blocks={page.blocks as unknown as StandaloneBlock[]} />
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
                    <a href={item.href}>{item.label}</a>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="sf-footer-heading">{fl.contact}</p>
              <p className="sf-footer-meta">
                Email: {siteData.contact.email} · Tel: {siteData.contact.phone}
              </p>
              {siteData.contact.addresses.map((a) => (
                <p key={a.label} className="sf-footer-addr">
                  {a.label}: {(a.fullAddress as Record<string, string>)[locale] ?? a.fullAddress.en}
                </p>
              ))}
            </div>
          </div>
          <div className="sf-footer-bottom">
            <span>© {new Date().getFullYear()} {brand}. All technical parameters verified.</span>
            <span>{siteData.domain}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
