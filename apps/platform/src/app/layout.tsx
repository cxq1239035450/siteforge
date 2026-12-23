import React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import "@siteforge/storefront-ui/storefront.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "SiteForge · 站点工作台",
  description: "管理企业站点、检查 SEO 与 GEO、跟进长期维护任务。",
};

/** 站点语言由域名和路径共同决定，后台使用简体中文。 */
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = (await headers()).get("x-siteforge-locale") ?? "zh-CN";
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
