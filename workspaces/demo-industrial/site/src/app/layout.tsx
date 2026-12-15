import React from "react";
import type { Metadata } from "next";
import siteData from "../data/site.json";
import "./globals.css";

export const metadata: Metadata = {
  title: "Apex Precision Automation | Apex Precision Automation Co., Ltd.",
  description: "Apex Precision Automation verified technical specifications and engineering RFQ portal.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang={siteData.defaultLocale}>
      <body>{children}</body>
    </html>
  );
}
