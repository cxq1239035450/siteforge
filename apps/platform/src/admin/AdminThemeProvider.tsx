"use client";

import React from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { ConfigProvider } from "antd";
import type { ThemeConfig } from "antd";
import zhCN from "antd/locale/zh_CN";

const adminThemeConfig: ThemeConfig = {
  token: {
    colorPrimary: "#2563eb",
    colorPrimaryHover: "#1d4ed8",
    colorPrimaryActive: "#1e40af",
    colorInfo: "#0284c7",
    colorSuccess: "#059669",
    colorWarning: "#d97706",
    colorError: "#dc2626",
    colorLink: "#2563eb",
    colorLinkHover: "#1d4ed8",
    colorLinkActive: "#1e40af",
    borderRadius: 8,
    borderRadiusLG: 12,
    borderRadiusSM: 6,
    controlHeight: 34,
    controlHeightLG: 40,
    controlHeightSM: 26,
    colorText: "#0f172a",
    colorTextSecondary: "#334155",
    colorTextTertiary: "#64748b",
    colorTextQuaternary: "#94a3b8",
    colorBorder: "#cbd5e1",
    colorBorderSecondary: "#e2e8f0",
    colorBgLayout: "#f5f7fb",
    colorBgContainer: "#ffffff",
    colorBgElevated: "#ffffff",
    colorFillAlter: "#f8fafc",
    colorFillSecondary: "#eff6ff",
    colorFillTertiary: "#f1f5f9",
    controlOutline: "rgba(37, 99, 235, 0.16)",
    controlOutlineWidth: 2,
    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.05)",
    boxShadowSecondary:
      "0 4px 14px -2px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(15, 23, 42, 0.04)",
    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
    fontFamilyCode:
      "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
  components: {
    Menu: {
      itemBg: "transparent",
      subMenuItemBg: "transparent",
      itemColor: "#334155",
      itemHoverColor: "#0f172a",
      itemHoverBg: "#f1f5f9",
      itemSelectedColor: "#1d4ed8",
      itemSelectedBg: "#eff6ff",
      groupTitleColor: "#64748b",
      groupTitleFontSize: 11,
      itemBorderRadius: 8,
      itemMarginInline: 10,
      itemMarginBlock: 2,
      itemHeight: 38,
      iconSize: 15,
    },
    Card: {
      headerFontSize: 14.5,
      paddingLG: 20,
      borderRadiusLG: 12,
      colorBorderSecondary: "#e2e8f0",
    },
    Table: {
      headerBg: "#f8fafc",
      headerColor: "#475569",
      headerSplitColor: "transparent",
      rowHoverBg: "#f8fafc",
      borderColor: "#f1f5f9",
      cellPaddingBlock: 12,
      cellPaddingInline: 16,
      headerBorderRadius: 8,
    },
    Button: {
      fontWeight: 500,
      primaryShadow: "0 2px 6px rgba(37, 99, 235, 0.24)",
      defaultShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
      defaultBorderColor: "#cbd5e1",
      defaultHoverBorderColor: "#93c5fd",
      defaultHoverColor: "#1d4ed8",
      defaultHoverBg: "#f8fbff",
      borderRadius: 8,
    },
    Input: {
      activeBorderColor: "#2563eb",
      hoverBorderColor: "#93c5fd",
      activeShadow: "0 0 0 2px rgba(37, 99, 235, 0.14)",
      borderRadius: 8,
    },
    Select: {
      optionSelectedBg: "#eff6ff",
      optionSelectedFontWeight: 600,
      optionActiveBg: "#f8fafc",
      borderRadius: 8,
    },
    Tabs: {
      inkBarColor: "#2563eb",
      itemActiveColor: "#1d4ed8",
      itemSelectedColor: "#1d4ed8",
      itemHoverColor: "#2563eb",
      itemColor: "#64748b",
    },
    Tag: {
      defaultBg: "#f1f5f9",
      defaultColor: "#334155",
      borderRadiusSM: 6,
    },
    Breadcrumb: {
      itemColor: "#64748b",
      linkColor: "#64748b",
      separatorColor: "#cbd5e1",
      linkHoverColor: "#2563eb",
      lastItemColor: "#0f172a",
    },
    Segmented: {
      trackBg: "#f1f5f9",
      itemSelectedBg: "#ffffff",
      itemSelectedColor: "#1d4ed8",
      itemColor: "#475569",
      itemHoverColor: "#0f172a",
      borderRadius: 8,
      borderRadiusSM: 6,
    },
    Steps: {
      colorPrimary: "#2563eb",
    },
    Switch: {
      colorPrimary: "#2563eb",
      colorPrimaryHover: "#1d4ed8",
    },
    Modal: {
      titleFontSize: 16.5,
      borderRadiusLG: 12,
    },
    Drawer: {
      paddingLG: 20,
    },
  },
};

/** 提供后台管理端的 Ant Design 5 SSR 样式注入与 Sleek 清透海洋蓝企业 SaaS 主题配置。 */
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
