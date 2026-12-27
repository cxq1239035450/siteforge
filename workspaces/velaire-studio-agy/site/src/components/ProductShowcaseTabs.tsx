"use client";

import { useMemo, useState } from "react";
import { getCategories, getProducts, t } from "../lib/dossier";

export interface ProductShowcaseTabsProps {
  locale: string;
}

export function ProductShowcaseTabs({ locale }: ProductShowcaseTabsProps) {
  const categories = useMemo(() => getCategories(locale), [locale]);
  const products = useMemo(() => getProducts(locale), [locale]);

  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [query, setQuery] = useState<string>("");

  const filteredProducts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory =
        activeCategory === "all" || product.categorySlug === activeCategory;
      if (!matchesCategory) return false;
      if (!normalizedQuery) return true;

      const haystack = [
        product.name,
        product.sku,
        product.categoryName,
        product.summary,
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(normalizedQuery);
    });
  }, [products, activeCategory, query]);

  return (
    <div>
      <div className="sf-showcase-controls">
        <div
          className="sf-tabs"
          role="tablist"
          aria-label={t({ zh: "成衣品类筛选", en: "Filter looks by category" }, locale)}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === "all"}
            className="sf-tab"
            onClick={() => setActiveCategory("all")}
          >
            {t({ zh: "全部", en: "All" }, locale)} ({products.length})
          </button>

          {categories.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              role="tab"
              aria-selected={activeCategory === cat.slug}
              className="sf-tab"
              onClick={() => setActiveCategory(cat.slug)}
            >
              {cat.name} ({cat.count})
            </button>
          ))}
        </div>

        <input
          type="search"
          className="sf-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t({ zh: "搜索款号或名称…", en: "Search by SKU or look..." }, locale)}
          aria-label={t({ zh: "搜索款号或名称", en: "Search looks by SKU or name" }, locale)}
        />
      </div>

      {filteredProducts.length === 0 ? (
        <div
          style={{
            padding: "3rem 1.5rem",
            border: "1px solid var(--sf-hairline)",
            background: "var(--sf-surface-elevated)",
            textAlign: "center",
          }}
        >
          <p className="sf-body" style={{ marginBottom: "1rem" }}>
            {t(
              {
                zh: "未找到匹配的成衣款式，请尝试清除筛选条件。",
                en: "No looks match your current filter.",
              },
              locale
            )}
          </p>
          <button
            type="button"
            className="sf-btn sf-btn--outline"
            onClick={() => {
              setActiveCategory("all");
              setQuery("");
            }}
          >
            {t({ zh: "重置筛选", en: "Reset Filter" }, locale)}
          </button>
        </div>
      ) : (
        <div className="sf-product-grid">
          {filteredProducts.map((product) => {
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

                  <h3 className="sf-product-title">
                    <a href={product.href}>{product.name}</a>
                  </h3>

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
  );
}
