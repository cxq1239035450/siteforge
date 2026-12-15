import React from "react";
import type { Metadata } from "next";
import siteData from "../data/site.json";
import "./globals.css";

export const metadata: Metadata = {
  title: "华辰激光智能 | 深圳华辰激光智能装备有限公司",
  description: "华辰激光智能 verified technical specifications and engineering RFQ portal.",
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
