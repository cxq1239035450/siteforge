"use client";

import React from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { ConfigProvider } from "antd";
import type { ThemeConfig } from "antd";
import zhCN from "antd/locale/zh_CN";

const adminThemeConfig: ThemeConfig = {
  token: {
    colorPrimary: "#4f46e5",
    colorInfo: "#4f46e5",
    colorSuccess: "#059669",
    colorWarning: "#d97706",
    colorError: "#dc2626",
    colorLink: "#4f46e5",
    colorLinkHover: "#4338ca",
    borderRadius: 8,
    borderRadiusLG: 12,
    borderRadiusSM: 6,
    colorText: "#0f172a",
    colorTextSecondary: "#475569",
    colorTextTertiary: "#64748b",
    colorBorder: "#cbd5e1",
    colorBorderSecondary: "#e2e8f0",
    colorBgLayout: "#f8fafc",
    colorBgContainer: "#ffffff",
    colorFillAlter: "#f8fafc",
    boxShadowSecondary:
      "0 4px 6px -1px rgba(15, 23, 42, 0.06), 0 12px 24px -4px rgba(15, 23, 42, 0.08)",
    fontFamily:
      "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
  },
  components: {
    Menu: {
      itemBg: "transparent",
      subMenuItemBg: "transparent",
      itemColor: "#334155",
      itemHoverColor: "#0f172a",
      itemHoverBg: "#f1f5f9",
      itemSelectedColor: "#4338ca",
      itemSelectedBg: "#eef2ff",
      groupTitleColor: "#64748b",
      groupTitleFontSize: 11,
      itemBorderRadius: 8,
      itemMarginInline: 10,
      itemMarginBlock: 3,
      itemHeight: 38,
      iconSize: 16,
    },
    Card: {
      headerFontSize: 15,
      paddingLG: 20,
    },
    Table: {
      headerBg: "#f8fafc",
      headerColor: "#475569",
      headerSplitColor: "transparent",
      rowHoverBg: "#f8fafc",
      borderColor: "#f1f5f9",
      cellPaddingBlock: 13,
      cellPaddingInline: 16,
    },
    Button: {
      fontWeight: 500,
      primaryShadow: "0 1px 2px rgba(79, 70, 229, 0.24)",
      defaultBorderColor: "#cbd5e1",
    },
    Breadcrumb: {
      itemColor: "#64748b",
      linkColor: "#64748b",
      separatorColor: "#cbd5e1",
      linkHoverColor: "#4f46e5",
      lastItemColor: "#0f172a",
    },
    Segmented: {
      trackBg: "#f1f5f9",
      itemSelectedBg: "#ffffff",
      itemSelectedColor: "#0f172a",
      itemColor: "#475569",
    },
    Modal: {
      titleFontSize: 17,
    },
  },
};

/** 提供后台管理端的 Ant Design 5 SSR 样式注入与统一通透浅色企业 SaaS 主题配置。 */
export function AdminThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AntdRegistry>
      <ConfigProvider theme={adminThemeConfig} locale={zhCN}>
        {children}
      </ConfigProvider>
    </AntdRegistry>
  );
}
