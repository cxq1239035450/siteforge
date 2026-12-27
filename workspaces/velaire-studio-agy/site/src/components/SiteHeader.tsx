"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { getBrand, getCategories, getLocales, t, type LocalizedMap } from "../lib/dossier";

export interface SiteHeaderProps {
  locale: string;
  currentPath?: string;
}

interface NavChild {
  label: LocalizedMap;
  hrefSuffix: string;
}

interface NavItem {
  key: string;
  label: LocalizedMap;
  hrefSuffix: string;
  children?: NavChild[];
}

const STATIC_NAV_ITEMS: NavItem[] = [
  {
    key: "home",
    label: { zh: "首页画册", en: "Lookbook" },
    hrefSuffix: "",
  },
  {
    key: "collections",
    label: { zh: "成衣系列", en: "Collections" },
    hrefSuffix: "/categories/dresses",
  },
  {
    key: "craftsmanship",
    label: { zh: "制版与试样", en: "Fit & Pattern" },
    hrefSuffix: "/craftsmanship",
  },
  {
    key: "small-batch",
    label: { zh: "小单研发", en: "Small-Batch" },
    hrefSuffix: "/small-batch",
  },
  {
    key: "about",
    label: { zh: "关于工作室", en: "Studio" },
    hrefSuffix: "/about",
  },
  {
    key: "contact",
    label: { zh: "预约打样", en: "Inquire" },
    hrefSuffix: "/contact",
  },
];

function extractSuffix(rawPath: string, locale: string): string {
  if (!rawPath) return "";
  let clean = rawPath.split("?")[0].split("#")[0];
  const prefix = `/${locale}`;
  if (clean === prefix || clean === `${prefix}/`) {
    return "";
  }
  if (clean.startsWith(`${prefix}/`)) {
    clean = clean.slice(prefix.length);
  }
  if (clean.length > 1 && clean.endsWith("/")) {
    clean = clean.slice(0, -1);
  }
  return clean === "/" ? "" : clean;
}

export function SiteHeader({ locale, currentPath }: SiteHeaderProps) {
  const pathname = usePathname();
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  const brand = getBrand(locale);
  const locales = getLocales();
  const categories = getCategories(locale);

  const activeSuffix = extractSuffix(currentPath ?? pathname ?? "", locale);

  const navItems: NavItem[] = STATIC_NAV_ITEMS.map((item) => {
    if (item.key !== "collections") return item;
    return {
      ...item,
      hrefSuffix: categories[0] ? `/categories/${categories[0].slug}` : item.hrefSuffix,
      children: categories.map((cat) => ({
        label: { [locale]: cat.name, en: cat.name },
        hrefSuffix: `/categories/${cat.slug}`,
      })),
    };
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenDropdown(null);
        setMobileOpen(false);
      }
    }

    function handleClickOutside(event: MouseEvent) {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setOpenDropdown(null);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  function isActive(item: NavItem): boolean {
    if (item.hrefSuffix === "") {
      return activeSuffix === "";
    }
    if (item.children && item.children.length > 0) {
      return (
        activeSuffix === item.hrefSuffix ||
        activeSuffix.startsWith("/categories/") ||
        activeSuffix.startsWith("/products/")
      );
    }
    return activeSuffix === item.hrefSuffix || activeSuffix.startsWith(`${item.hrefSuffix}/`);
  }

  return (
    <header ref={headerRef} className="sf-header" data-sf-section="site-header">
      <a href="#main-content" className="sf-skip-link">
        {t({ zh: "跳至正文", en: "Skip to content" }, locale)}
      </a>

      <div className="sf-container sf-header-inner">
        <a href={`/${locale}`} className="sf-brand">
          <span className="sf-brand-name">{brand}</span>
          <span className="sf-brand-tag">
            {t({ zh: "女装打样与小批量工坊", en: "Womenswear Atelier" }, locale)}
          </span>
        </a>

        <nav className="sf-nav" aria-label={t({ zh: "主导航", en: "Primary navigation" }, locale)}>
          <ul className="sf-nav-list">
            {navItems.map((item) => {
              const hasChildren = Boolean(item.children && item.children.length > 0);
              const isOpen = openDropdown === item.key;
              const current = isActive(item);

              if (!hasChildren) {
                return (
                  <li key={item.key} className="sf-nav-item">
                    <a
                      href={`/${locale}${item.hrefSuffix}`}
                      className="sf-nav-link"
                      aria-current={current ? "page" : undefined}
                    >
                      {t(item.label, locale)}
                    </a>
                  </li>
                );
              }

              return (
                <li
                  key={item.key}
                  className="sf-nav-item"
                  onMouseEnter={() => setOpenDropdown(item.key)}
                  onMouseLeave={() => setOpenDropdown(null)}
                >
                  <button
                    type="button"
                    className="sf-nav-link"
                    aria-expanded={isOpen}
                    aria-haspopup="true"
                    aria-current={current ? "page" : undefined}
                    onClick={() => setOpenDropdown(isOpen ? null : item.key)}
                  >
                    <span>{t(item.label, locale)}</span>
                    <span aria-hidden="true">{isOpen ? "−" : "+"}</span>
                  </button>

                  {isOpen && item.children && (
                    <ul className="sf-dropdown-menu">
                      {item.children.map((child) => (
                        <li key={child.hrefSuffix}>
                          <a
                            href={`/${locale}${child.hrefSuffix}`}
                            className="sf-dropdown-link"
                            onClick={() => setOpenDropdown(null)}
                          >
                            {t(child.label, locale)}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sf-header-actions">
          {locales.length > 1 && (
            <div className="sf-lang-switch" aria-label={t({ zh: "语言切换", en: "Language" }, locale)}>
              {locales.map((loc) => (
                <a
                  key={loc}
                  href={`/${loc}${activeSuffix}`}
                  className={`sf-lang-link${loc === locale ? " sf-lang-link--active" : ""}`}
                  aria-current={loc === locale ? "true" : undefined}
                >
                  {loc.toUpperCase()}
                </a>
              ))}
            </div>
          )}

          <a href={`/${locale}/contact`} className="sf-btn sf-btn--primary sf-header-cta">
            {t({ zh: "预约打样", en: "Request Sample" }, locale)}
          </a>

          <button
            type="button"
            className="sf-mobile-toggle"
            aria-expanded={mobileOpen}
            aria-controls="sf-mobile-drawer"
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            {mobileOpen
              ? t({ zh: "关闭", en: "Close" }, locale)
              : t({ zh: "菜单", en: "Menu" }, locale)}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div id="sf-mobile-drawer" className="sf-mobile-drawer">
          <ul className="sf-mobile-list">
            {navItems.map((item) => (
              <li key={item.key}>
                <a
                  href={`/${locale}${item.hrefSuffix}`}
                  className="sf-mobile-link"
                  aria-current={isActive(item) ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                >
                  {t(item.label, locale)}
                </a>
                {item.children && item.children.length > 0 && (
                  <ul className="sf-mobile-sublist">
                    {item.children.map((child) => (
                      <li key={child.hrefSuffix}>
                        <a
                          href={`/${locale}${child.hrefSuffix}`}
                          className="sf-mobile-link"
                          onClick={() => setMobileOpen(false)}
                        >
                          {t(child.label, locale)}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>

          {locales.length > 1 && (
            <div className="sf-lang-switch" style={{ marginTop: "1rem" }}>
              {locales.map((loc) => (
                <a
                  key={loc}
                  href={`/${loc}${activeSuffix}`}
                  className={`sf-lang-link${loc === locale ? " sf-lang-link--active" : ""}`}
                  onClick={() => setMobileOpen(false)}
                >
                  {loc.toUpperCase()}
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
