import React from "react";
import { dossier, getBrand, getDefaultLocale, getLocales } from "../lib/dossier";

export default function RootEntryPage() {
  const def = getDefaultLocale();
  const base = process.env.SITEFORGE_PREVIEW_BASE_PATH || "";
  const brand = getBrand(def);
  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "4rem 1.5rem", fontFamily: "system-ui, sans-serif" }}>
      <meta httpEquiv="refresh" content={`0; url=${base}/${def}/`} />
      <h1>{brand}</h1>
      <nav aria-label="Languages" style={{ display: "flex", gap: "0.75rem", marginTop: "1rem" }}>
        {getLocales().map((loc) => (
          <a key={loc} href={`${base}/${loc}/`} hrefLang={loc}>{loc.toUpperCase()}</a>
        ))}
      </nav>
      <p style={{ marginTop: "1rem", color: "#64748b" }}>{dossier.legalName}</p>
    </main>
  );
}
