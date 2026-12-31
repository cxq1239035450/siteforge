"use client";

import React from "react";
import { Button, Input, Segmented, Select, Space, Switch, Typography } from "antd";
import type {
  ChromeOverrides,
  DesignStudioPageSummary,
  DesignTokens,
  FooterLayout,
  HeaderLayout,
  StudioTargetDescriptor,
} from "@siteforge/contracts";
import {
  AUTO_TOKEN_SENTINEL,
  FOOTER_SHELL_CARDS,
  HEADER_SHELL_CARDS,
} from "./studio-constants";
import { buildChromeDescriptor, isValidInternalHref } from "./studio-helpers";

export interface InspectorChromeSectionProps {
  canManage: boolean;
  effectiveLocale: string;
  activePage: DesignStudioPageSummary | null;
  tokens: DesignTokens;
  selectedTarget: StudioTargetDescriptor;
  chromeOverrides: ChromeOverrides;
  allLocalesCopyHint: React.ReactNode;
  onPatchToken: <K extends keyof DesignTokens>(key: K, value: DesignTokens[K]) => void;
  onUpdateChromeOverride: (updater: (current: ChromeOverrides) => ChromeOverrides) => void;
  onSelectTarget: (target: StudioTargetDescriptor) => void;
}

/** 渲染页头导航、顶部联络通栏与页脚询盘转化横幅专属检查器。 */
export function InspectorChromeSection({
  canManage,
  effectiveLocale,
  activePage,
  tokens,
  selectedTarget,
  chromeOverrides,
  allLocalesCopyHint,
  onPatchToken,
  onUpdateChromeOverride,
  onSelectTarget,
}: InspectorChromeSectionProps) {
  if (selectedTarget.target_id === "chrome:utility-banner") {
    const cfg = chromeOverrides.utilityBanner ?? {};
    return (
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <div className="design-studio-inline-row">
          <span>显示顶部联络通栏</span>
          <Switch
            disabled={!canManage}
            checked={cfg.enabled !== false}
            onChange={(checked) =>
              onUpdateChromeOverride((cur) => ({
                ...cur,
                utilityBanner: { ...cur.utilityBanner, enabled: checked },
              }))
            }
          />
        </div>
        <div className="design-studio-inline-row">
          <span>显示社媒快捷图标</span>
          <Switch
            disabled={!canManage}
            checked={cfg.showSocials !== false}
            onChange={(checked) =>
              onUpdateChromeOverride((cur) => ({
                ...cur,
                utilityBanner: { ...cur.utilityBanner, showSocials: checked },
              }))
            }
          />
        </div>
        <div>
          <div className="design-studio-field-label">横幅背景色调</div>
          <Segmented
            block
            disabled={!canManage}
            value={cfg.tone ?? "deep"}
            onChange={(val) =>
              onUpdateChromeOverride((cur) => ({
                ...cur,
                utilityBanner: {
                  ...cur.utilityBanner,
                  tone: val as "deep" | "primary" | "surface",
                },
              }))
            }
            options={[
              { label: "深墨色", value: "deep" },
              { label: "品牌主色", value: "primary" },
              { label: "浅灰底", value: "surface" },
            ]}
          />
        </div>
        {allLocalesCopyHint}
        <div>
          <div className="design-studio-field-label">
            顶部公告短文案 ({effectiveLocale.toUpperCase()})
          </div>
          <Input
            disabled={!canManage}
            maxLength={260}
            placeholder="例如：ISO 9001 核验工厂 · 支持 OEM / ODM 定制打样"
            value={cfg.announcement?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              onUpdateChromeOverride((cur) => ({
                ...cur,
                utilityBanner: {
                  ...cur.utilityBanner,
                  announcement: {
                    ...(cur.utilityBanner?.announcement ?? {}),
                    [effectiveLocale]: value,
                  },
                },
              }));
            }}
          />
        </div>
      </Space>
    );
  }

  if (selectedTarget.target_id === "chrome:footer-cta") {
    const cfg = chromeOverrides.footerCta ?? {};
    const hrefValid = isValidInternalHref(cfg.primaryCtaHref ?? "");
    return (
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <div className="design-studio-inline-row">
          <span>显示页脚询盘转化横幅</span>
          <Switch
            disabled={!canManage}
            checked={cfg.enabled !== false}
            onChange={(checked) =>
              onUpdateChromeOverride((cur) => ({
                ...cur,
                footerCta: { ...cur.footerCta, enabled: checked },
              }))
            }
          />
        </div>
        <div>
          <div className="design-studio-field-label">转化横幅色调</div>
          <Segmented
            block
            disabled={!canManage}
            value={cfg.tone ?? "brand"}
            onChange={(val) =>
              onUpdateChromeOverride((cur) => ({
                ...cur,
                footerCta: {
                  ...cur.footerCta,
                  tone: val as "brand" | "dark" | "tinted",
                },
              }))
            }
            options={[
              { label: "品牌色", value: "brand" },
              { label: "深主色", value: "dark" },
              { label: "浅底色", value: "tinted" },
            ]}
          />
        </div>
        {allLocalesCopyHint}
        <div>
          <div className="design-studio-field-label">
            眉标文案 ({effectiveLocale.toUpperCase()})
          </div>
          <Input
            disabled={!canManage}
            maxLength={120}
            placeholder="留空则沿用默认工程直联眉标"
            value={cfg.eyebrow?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              onUpdateChromeOverride((cur) => ({
                ...cur,
                footerCta: {
                  ...cur.footerCta,
                  eyebrow: { ...(cur.footerCta?.eyebrow ?? {}), [effectiveLocale]: value },
                },
              }));
            }}
          />
        </div>
        <div>
          <div className="design-studio-field-label">
            主标题 ({effectiveLocale.toUpperCase()})
          </div>
          <Input
            disabled={!canManage}
            maxLength={200}
            placeholder="例如：需要选型确认或项目正式报价？"
            value={cfg.heading?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              onUpdateChromeOverride((cur) => ({
                ...cur,
                footerCta: {
                  ...cur.footerCta,
                  heading: { ...(cur.footerCta?.heading ?? {}), [effectiveLocale]: value },
                },
              }));
            }}
          />
        </div>
        <div>
          <div className="design-studio-field-label">
            副标题说明 ({effectiveLocale.toUpperCase()})
          </div>
          <Input.TextArea
            rows={2}
            disabled={!canManage}
            maxLength={260}
            placeholder="留空则沿用默认说明"
            value={cfg.subheading?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              onUpdateChromeOverride((cur) => ({
                ...cur,
                footerCta: {
                  ...cur.footerCta,
                  subheading: { ...(cur.footerCta?.subheading ?? {}), [effectiveLocale]: value },
                },
              }));
            }}
          />
        </div>
        <div>
          <div className="design-studio-field-label">
            按钮文案 ({effectiveLocale.toUpperCase()})
          </div>
          <Input
            disabled={!canManage}
            maxLength={80}
            placeholder="例如：获取工程报价"
            value={cfg.primaryCtaLabel?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              onUpdateChromeOverride((cur) => ({
                ...cur,
                footerCta: {
                  ...cur.footerCta,
                  primaryCtaLabel: {
                    ...(cur.footerCta?.primaryCtaLabel ?? {}),
                    [effectiveLocale]: value,
                  },
                },
              }));
            }}
          />
        </div>
        <div>
          <div className="design-studio-field-label">按钮站内跳转路径</div>
          <Input
            disabled={!canManage}
            status={hrefValid ? undefined : "error"}
            maxLength={240}
            placeholder={`例如：/${effectiveLocale}/contact`}
            value={cfg.primaryCtaHref ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              onUpdateChromeOverride((cur) => ({
                ...cur,
                footerCta: { ...cur.footerCta, primaryCtaHref: value },
              }));
            }}
          />
          {!hrefValid ? (
            <Typography.Text type="danger" style={{ fontSize: 11 }}>
              仅允许填写站内相对路径（以 / 或 # 开头）
            </Typography.Text>
          ) : null}
        </div>
      </Space>
    );
  }

  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      {selectedTarget.target_id === "chrome:header" ? (
        <>
          <div>
            <div className="design-studio-field-label">顶部导航结构</div>
            <Select
              style={{ width: "100%" }}
              disabled={!canManage}
              value={tokens.headerLayout ?? AUTO_TOKEN_SENTINEL}
              onChange={(val) =>
                onPatchToken(
                  "headerLayout",
                  val === AUTO_TOKEN_SENTINEL ? undefined : (val as HeaderLayout)
                )
              }
              options={[
                { value: AUTO_TOKEN_SENTINEL, label: "按整站默认自动" },
                ...HEADER_SHELL_CARDS.map((c) => ({ value: c.value, label: c.label })),
              ]}
            />
          </div>
          <Button
            block
            size="small"
            onClick={() => {
              if (!activePage) return;
              onSelectTarget(
                buildChromeDescriptor("chrome:utility-banner", activePage.route, activePage.locale)
              );
            }}
          >
            编辑顶部联络通栏
          </Button>
        </>
      ) : selectedTarget.target_id === "chrome:footer" ? (
        <>
          <div>
            <div className="design-studio-field-label">页脚结构</div>
            <Select
              style={{ width: "100%" }}
              disabled={!canManage}
              value={tokens.footerLayout ?? AUTO_TOKEN_SENTINEL}
              onChange={(val) =>
                onPatchToken(
                  "footerLayout",
                  val === AUTO_TOKEN_SENTINEL ? undefined : (val as FooterLayout)
                )
              }
              options={[
                { value: AUTO_TOKEN_SENTINEL, label: "按整站默认自动" },
                ...FOOTER_SHELL_CARDS.map((c) => ({ value: c.value, label: c.label })),
              ]}
            />
          </div>
          <Button
            block
            size="small"
            onClick={() => {
              if (!activePage) return;
              onSelectTarget(
                buildChromeDescriptor("chrome:footer-cta", activePage.route, activePage.locale)
              );
            }}
          >
            编辑页脚询盘转化横幅
          </Button>
        </>
      ) : (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          面包屑路径由页面层级与结构化数据自动同步生成，确保搜索收录结构一致。
        </Typography.Text>
      )}
    </Space>
  );
}
