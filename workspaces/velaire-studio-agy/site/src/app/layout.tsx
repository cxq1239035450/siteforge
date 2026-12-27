import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { dossier, getBrand, getDefaultLocale, t } from "../lib/dossier";

const defaultLocale = getDefaultLocale();
const brandName = getBrand(defaultLocale);
const summary = t(dossier.companyProfile?.summary, defaultLocale, dossier.legalName);

export const metadata: Metadata = {
  metadataBase: new URL(dossier.domain),
  title: {
    default: brandName,
    template: `%s | ${brandName}`,
  },
  description: summary,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang={defaultLocale}>
      <body>{children}</body>
    </html>
  );
}
