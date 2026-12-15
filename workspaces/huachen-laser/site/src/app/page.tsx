import React from "react";
import siteData from "../data/site.json";

/** 渲染兼容静态导出与全栈容器的根路径多语种可抓取入口并自动引导默认语种。 */
export default function RootLocaleEntryPage() {
  const target = `/${siteData.defaultLocale}`;
  const brand =
    (siteData.brandName as Record<string, string>)[siteData.defaultLocale] ??
    siteData.tenantId;
  return (
    <main className="sf-container" style={{ paddingBlock: "4rem" }}>
      <meta httpEquiv="refresh" content={`0; url=${target}`} />
      <h1 className="sf-section-title">{brand}</h1>
      <p className="sf-section-subtitle">
        Select your preferred language edition:
      </p>
      <nav aria-label="Language editions" style={{ display: "flex", gap: "0.75rem", marginTop: "1.5rem" }}>
        {siteData.locales.map((loc) => (
          <a key={loc} className="sf-btn sf-btn-secondary" href={`/${loc}`} hrefLang={loc}>
            {loc.toUpperCase()}
          </a>
        ))}
      </nav>
    </main>
  );
}
