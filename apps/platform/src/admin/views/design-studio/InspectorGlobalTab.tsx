"use client";

import React from "react";
import { Button, Segmented, Select, Space, Tooltip, Typography } from "antd";
import type {
  DesignStudioState,
  DesignTokens,
  IndustryKind,
  StorefrontSkeleton,
  SurfaceMood,
} from "@siteforge/contracts";
import { INDUSTRY_LABELS, MOOD_LABELS } from "../ReferenceStylePreview";
import {
  AUTO_TOKEN_SENTINEL,
  CURATED_FONT_PAIRINGS,
  FOOTER_SHELL_CARDS,
  HEADER_SHELL_CARDS,
  SKELETON_OPTIONS,
  VARIANT_LABELS,
} from "./studio-constants";
import { presetShortTitle } from "./studio-helpers";

export interface InspectorGlobalTabProps {
  canManage: boolean;
  tokens: DesignTokens;
  presets: DesignStudioState["presets"];
  activeFontPairingId: string | undefined;
  headingFontOptions: Array<{ value: string; label: string }>;
  bodyFontOptions: Array<{ value: string; label: string }>;
  onApplyPreset: (presetId: string) => void;
  onPatchToken: <K extends keyof DesignTokens>(key: K, value: DesignTokens[K]) => void;
  onApplyFontPairing: (pairingId: string) => void;
}

/** 渲染右侧检查器“全局风格”面板：预设色卡、四原色、页头页脚线框、字体搭配与全站令牌。 */
export function InspectorGlobalTab({
  canManage,
  tokens,
  presets,
  activeFontPairingId,
  headingFontOptions,
  bodyFontOptions,
  onApplyPreset,
  onPatchToken,
  onApplyFontPairing,
}: InspectorGlobalTabProps) {
  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      <div>
        <div className="design-studio-field-label">一键行业视觉预设</div>
        <div className="design-studio-preset-grid" role="group" aria-label="行业美学预设色卡">
          {presets.map((preset) => {
            const isActive =
              tokens.primaryColor.toUpperCase() === preset.tokens.primaryColor.toUpperCase() &&
              tokens.accentColor.toUpperCase() === preset.tokens.accentColor.toUpperCase() &&
              (tokens.surfaceMood ?? "clean-white") ===
                (preset.tokens.surfaceMood ?? "clean-white");
            const moodKey = preset.tokens.surfaceMood ?? "clean-white";
            const industryLabel =
              INDUSTRY_LABELS[preset.industry as IndustryKind] ?? preset.industry;
            return (
              <Tooltip key={preset.id} title={preset.label} mouseEnterDelay={0.35}>
                <button
                  type="button"
                  disabled={!canManage}
                  aria-pressed={isActive}
                  className={`design-studio-preset-card ${isActive ? "is-active" : ""}`}
                  onClick={() => onApplyPreset(preset.id)}
                >
                  <div className="design-studio-preset-swatches" aria-hidden="true">
                    <span style={{ background: preset.tokens.primaryColor }} />
                    <span style={{ background: preset.tokens.accentColor }} />
                    <span style={{ background: preset.tokens.surfaceColor }} />
                  </div>
                  <div className="design-studio-preset-name">{presetShortTitle(preset.label)}</div>
                  <div className="design-studio-preset-tags">
                    <span>{industryLabel}</span>
                    <span>{MOOD_LABELS[moodKey]}</span>
                    <span>{VARIANT_LABELS[preset.tokens.heroVariant] ?? preset.tokens.heroVariant}</span>
                  </div>
                </button>
              </Tooltip>
            );
          })}
        </div>
      </div>

      <div className="design-studio-color-grid">
        {(
          [
            ["primaryColor", "主色"],
            ["accentColor", "强调色"],
            ["surfaceColor", "表面色"],
            ["textColor", "文字色"],
          ] as const
        ).map(([field, label]) => (
          <label key={field} className="design-studio-color-field">
            <span>{label}</span>
            <div className="design-studio-color-input">
              <input
                type="color"
                disabled={!canManage}
                value={/^#[0-9a-f]{6}$/i.test(tokens[field]) ? tokens[field] : "#0F172A"}
                onChange={(e) => onPatchToken(field, e.target.value.toUpperCase())}
              />
              <code>{tokens[field]}</code>
            </div>
          </label>
        ))}
      </div>

      <div>
        <div className="design-studio-inline-row" style={{ marginBottom: 6 }}>
          <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
            顶部导航结构
          </span>
          {canManage && tokens.headerLayout !== undefined ? (
            <Button
              type="link"
              size="small"
              style={{ padding: 0, height: "auto", fontSize: 11.5 }}
              onClick={() => onPatchToken("headerLayout", undefined)}
            >
              恢复自动
            </Button>
          ) : null}
        </div>
        <div className="design-studio-shell-grid" role="group" aria-label="顶部导航结构选择">
          {HEADER_SHELL_CARDS.map((item) => {
            const isActive = (tokens.headerLayout ?? "utility-industrial") === item.value;
            return (
              <button
                key={item.value}
                type="button"
                disabled={!canManage}
                aria-pressed={isActive}
                className={`design-studio-shell-card ${isActive ? "is-active" : ""}`}
                onClick={() => onPatchToken("headerLayout", item.value)}
              >
                <div className="design-studio-wireframe" aria-hidden="true">
                  {item.value === "utility-industrial" ? (
                    <>
                      <span className="design-studio-wf-bar is-dark" />
                      <div className="design-studio-wf-row">
                        <span className="design-studio-wf-bar" style={{ width: "24%" }} />
                        <span className="design-studio-wf-bar" style={{ width: "40%" }} />
                        <span className="design-studio-wf-bar is-accent" style={{ width: "20%" }} />
                      </div>
                    </>
                  ) : item.value === "clean-floating" ? (
                    <div className="design-studio-wf-row">
                      <span className="design-studio-wf-bar" style={{ width: "20%" }} />
                      <span className="design-studio-wf-bar" style={{ width: "44%", borderRadius: 99 }} />
                      <span className="design-studio-wf-bar is-accent" style={{ width: "18%", borderRadius: 99 }} />
                    </div>
                  ) : item.value === "centered-editorial" ? (
                    <div className="design-studio-wf-row">
                      <span className="design-studio-wf-bar" style={{ width: "26%" }} />
                      <span className="design-studio-wf-bar is-dark" style={{ width: "26%" }} />
                      <span className="design-studio-wf-bar" style={{ width: "26%" }} />
                    </div>
                  ) : (
                    <div className="design-studio-wf-row">
                      <span className="design-studio-wf-bar is-dark" style={{ width: "18%" }} />
                      <span className="design-studio-wf-bar" style={{ width: "42%" }} />
                      <span className="design-studio-wf-bar is-accent" style={{ width: "22%", marginInlineStart: "auto" }} />
                    </div>
                  )}
                </div>
                <span className="design-studio-shell-label">{item.label}</span>
                <span className="design-studio-shell-desc">{item.desc}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="design-studio-inline-row" style={{ marginBottom: 6 }}>
          <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
            页脚结构
          </span>
          {canManage && tokens.footerLayout !== undefined ? (
            <Button
              type="link"
              size="small"
              style={{ padding: 0, height: "auto", fontSize: 11.5 }}
              onClick={() => onPatchToken("footerLayout", undefined)}
            >
              恢复自动
            </Button>
          ) : null}
        </div>
        <div className="design-studio-shell-grid" role="group" aria-label="页脚结构选择">
          {FOOTER_SHELL_CARDS.map((item) => {
            const isActive = (tokens.footerLayout ?? "compact-3col") === item.value;
            return (
              <button
                key={item.value}
                type="button"
                disabled={!canManage}
                aria-pressed={isActive}
                className={`design-studio-shell-card ${isActive ? "is-active" : ""}`}
                onClick={() => onPatchToken("footerLayout", item.value)}
              >
                <div className="design-studio-wireframe" aria-hidden="true">
                  {item.value === "enterprise-4col" ? (
                    <div className="design-studio-wf-cols is-4">
                      <span /><span /><span /><span />
                    </div>
                  ) : item.value === "cta-banded" ? (
                    <>
                      <span className="design-studio-wf-bar is-accent" />
                      <div className="design-studio-wf-cols is-3">
                        <span /><span /><span />
                      </div>
                    </>
                  ) : item.value === "minimal-editorial" ? (
                    <>
                      <div className="design-studio-wf-row">
                        <span className="design-studio-wf-bar is-dark" style={{ width: "34%" }} />
                        <span className="design-studio-wf-bar" style={{ width: "52%" }} />
                      </div>
                      <span className="design-studio-wf-bar" style={{ width: "100%", blockSize: 2 }} />
                    </>
                  ) : (
                    <div className="design-studio-wf-cols is-3">
                      <span /><span /><span />
                    </div>
                  )}
                </div>
                <span className="design-studio-shell-label">{item.label}</span>
                <span className="design-studio-shell-desc">{item.desc}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="design-studio-field-label">首屏轮播</div>
        <Segmented
          block
          disabled={!canManage}
          value={
            tokens.heroCarousel === true ? "on" : tokens.heroCarousel === false ? "off" : "auto"
          }
          onChange={(val) =>
            onPatchToken("heroCarousel", val === "on" ? true : val === "off" ? false : undefined)
          }
          options={[
            { label: "按首屏自动", value: "auto" },
            { label: "强制轮播", value: "on" },
            { label: "固定结构首屏", value: "off" },
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">页面骨架</div>
        <Select
          style={{ width: "100%" }}
          disabled={!canManage}
          value={tokens.storefrontSkeleton ?? AUTO_TOKEN_SENTINEL}
          onChange={(val) =>
            onPatchToken(
              "storefrontSkeleton",
              val === AUTO_TOKEN_SENTINEL ? undefined : (val as StorefrontSkeleton)
            )
          }
          options={[
            { value: AUTO_TOKEN_SENTINEL, label: "按行业自动匹配" },
            ...SKELETON_OPTIONS,
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">整站排版风格</div>
        <Segmented
          block
          disabled={!canManage}
          value={tokens.storefrontLayout ?? "standard"}
          onChange={(val) =>
            onPatchToken("storefrontLayout", val as DesignTokens["storefrontLayout"])
          }
          options={[
            { label: "标准多区块", value: "standard" },
            { label: "杂志图册风", value: "editorial" },
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">字体搭配</div>
        <Space direction="vertical" size={8} style={{ width: "100%" }}>
          <Select
            style={{ width: "100%" }}
            disabled={!canManage}
            placeholder="快速应用精选字体搭配..."
            value={activeFontPairingId}
            onChange={onApplyFontPairing}
            options={CURATED_FONT_PAIRINGS.map((pair) => ({ value: pair.id, label: pair.label }))}
          />
          <div className="design-studio-font-row">
            <label className="design-studio-font-cell">
              <span>标题字体</span>
              <Select
                size="small"
                style={{ width: "100%" }}
                disabled={!canManage}
                value={tokens.headingFont}
                onChange={(val) => onPatchToken("headingFont", val)}
                options={headingFontOptions}
              />
            </label>
            <label className="design-studio-font-cell">
              <span>正文字体</span>
              <Select
                size="small"
                style={{ width: "100%" }}
                disabled={!canManage}
                value={tokens.bodyFont}
                onChange={(val) => onPatchToken("bodyFont", val)}
                options={bodyFontOptions}
              />
            </label>
          </div>
        </Space>
      </div>

      <div>
        <div className="design-studio-field-label">整体明暗风格</div>
        <Select
          style={{ width: "100%" }}
          disabled={!canManage}
          value={tokens.surfaceMood ?? AUTO_TOKEN_SENTINEL}
          onChange={(val) =>
            onPatchToken("surfaceMood", val === AUTO_TOKEN_SENTINEL ? undefined : (val as SurfaceMood))
          }
          options={[
            { value: AUTO_TOKEN_SENTINEL, label: "按预设自动" },
            { value: "clean-white", label: "纯白清爽" },
            { value: "warm-editorial", label: "暖调画册" },
            { value: "industrial-grid", label: "精密网格" },
            { value: "dark-tech", label: "深色科技" },
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">首屏版式</div>
        <Select
          style={{ width: "100%" }}
          disabled={!canManage}
          value={tokens.heroVariant}
          onChange={(val) => onPatchToken("heroVariant", val)}
          options={[
            { value: "split", label: "左右分栏" },
            { value: "centered", label: "居中构图" },
            { value: "banner", label: "渐变通栏" },
            { value: "editorial-fullbleed", label: "全幅画册深底" },
            { value: "bento-showcase", label: "拼盘网格" },
            { value: "industrial-spec", label: "工业规格总览" },
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">文字排版风格</div>
        <Select
          style={{ width: "100%" }}
          disabled={!canManage}
          value={tokens.typographyMood ?? "modern-sans"}
          onChange={(val) => onPatchToken("typographyMood", val)}
          options={[
            { value: "modern-sans", label: "现代无衬线" },
            { value: "editorial-serif", label: "优雅衬线编辑部" },
            { value: "technical-mono", label: "工程等宽数字" },
            { value: "geometric-bold", label: "几何粗黑大字" },
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">版面疏密程度</div>
        <Segmented
          block
          disabled={!canManage}
          value={tokens.density ?? "balanced"}
          onChange={(val) => onPatchToken("density", val as DesignTokens["density"])}
          options={[
            { label: "大留白", value: "airy" },
            { label: "标准", value: "balanced" },
            { label: "紧凑", value: "compact" },
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">区块明暗交替</div>
        <Select
          style={{ width: "100%" }}
          disabled={!canManage}
          value={tokens.sectionRhythm ?? "alternating-tint"}
          onChange={(val) => onPatchToken("sectionRhythm", val)}
          options={[
            { value: "uniform", label: "统一底色" },
            { value: "alternating-tint", label: "交替浅底" },
            { value: "high-contrast-bands", label: "高对比深色节奏带" },
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">按钮样式</div>
        <Select
          style={{ width: "100%" }}
          disabled={!canManage}
          value={tokens.buttonStyle ?? "solid"}
          onChange={(val) => onPatchToken("buttonStyle", val)}
          options={[
            { value: "solid", label: "实心标准" },
            { value: "pill", label: "全胶囊圆弧" },
            { value: "outline-mono", label: "等宽线框" },
            { value: "underline-editorial", label: "编辑部底线" },
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">图片边框样式</div>
        <Segmented
          block
          disabled={!canManage}
          value={tokens.mediaFrame ?? "edge-to-edge"}
          onChange={(val) => onPatchToken("mediaFrame", val as DesignTokens["mediaFrame"])}
          options={[
            { label: "满出血", value: "edge-to-edge" },
            { label: "画框", value: "framed-border" },
            { label: "棚拍", value: "studio-cutout" },
          ]}
        />
      </div>

      <div>
        <div className="design-studio-field-label">顶栏 / 卡片 / 圆角</div>
        <Space direction="vertical" size={8} style={{ width: "100%" }}>
          <Segmented
            block
            disabled={!canManage}
            value={tokens.headerStyle}
            onChange={(val) => onPatchToken("headerStyle", val as DesignTokens["headerStyle"])}
            options={[
              { label: "浅顶栏", value: "light" },
              { label: "深顶栏", value: "dark" },
              { label: "品牌顶栏", value: "brand" },
            ]}
          />
          <Segmented
            block
            disabled={!canManage}
            value={tokens.cardStyle}
            onChange={(val) => onPatchToken("cardStyle", val as DesignTokens["cardStyle"])}
            options={[
              { label: "描边卡", value: "bordered" },
              { label: "阴影浮起", value: "elevated" },
              { label: "平铺无框", value: "flat" },
            ]}
          />
          <Segmented
            block
            disabled={!canManage}
            value={tokens.radius}
            onChange={(val) => onPatchToken("radius", val as DesignTokens["radius"])}
            options={[
              { label: "直角", value: "sharp" },
              { label: "小圆角", value: "soft" },
              { label: "大圆角", value: "round" },
            ]}
          />
        </Space>
      </div>
    </Space>
  );
}
