"use client";

import React, { type CSSProperties } from "react";
import { Card, Space, Tag, Tooltip } from "antd";
import type {
  BlueprintClonePreview,
  DesignTokens,
  NavKind,
  ReferenceInsights,
  SectionPattern,
} from "@siteforge/contracts";

const EMPTY_INSIGHTS: ReferenceInsights = {
  colorEvidence: [],
  fonts: [],
  navKinds: [],
  sectionOutline: [],
  stylesheets: { inline: 0, external: 0 },
  tokenSources: {},
};

export interface DesignOverrides {
  primaryColor?: string;
  accentColor?: string;
}

export const blockNames: Record<string, string> = {
  HeroMetricsBlock: "首屏与量化指标",
  CategoryMatrixBlock: "产品分类矩阵",
  ProductSpecTableBlock: "规格参数表",
  ComparisonMatrixBlock: "型号对比矩阵",
  FactoryProofGalleryBlock: "工厂实力与资质",
  BuyerFaqAccordionBlock: "买家常见问题",
  RfqInquiryFormBlock: "工程询盘表单",
};

const patternNames: Record<SectionPattern, string> = {
  hero: "首屏",
  stats: "数据指标",
  features: "核心优势",
  products: "产品展示",
  specs: "规格参数",
  comparison: "型号对比",
  process: "工艺流程",
  cases: "客户案例",
  testimonials: "客户评价",
  certifications: "资质认证",
  about: "公司介绍",
  faq: "常见问题",
  contact: "联系询盘",
  logos: "合作品牌",
  news: "新闻动态",
  video: "视频",
  other: "其他",
};

const navNames: Record<NavKind, string> = {
  home: "首页",
  products: "产品",
  solutions: "解决方案",
  services: "服务",
  cases: "案例",
  about: "关于我们",
  news: "新闻",
  faq: "常见问题",
  contact: "联系我们",
  download: "下载",
  other: "其他",
};

const radiusNames: Record<DesignTokens["radius"], string> = {
  sharp: "直角",
  soft: "小圆角",
  round: "大圆角",
};
const headerNames: Record<DesignTokens["headerStyle"], string> = {
  light: "浅色",
  dark: "深色",
  brand: "品牌色",
};
const heroNames: Record<DesignTokens["heroVariant"], string> = {
  split: "左右分栏",
  centered: "居中",
  banner: "通栏横幅",
  "editorial-fullbleed": "全幅画册深底",
  "bento-showcase": "拼盘网格",
  "industrial-spec": "工业规格总览",
};
const cardNames: Record<DesignTokens["cardStyle"], string> = {
  bordered: "描边",
  elevated: "投影",
  flat: "平铺",
};

const sourceNames: Record<string, string> = {
  "theme-color": "theme-color",
  "meta-theme-color": "theme-color",
  "css-frequency": "CSS 统计",
  "css-stats": "CSS 统计",
  "css-variable": "CSS 变量",
  "css-var": "CSS 变量",
  "font-face": "字体声明",
  "css-font": "CSS 字体",
  heuristic: "结构推断",
  default: "默认",
  override: "手动微调",
};

/** 把取值依据代码转换为后台可读的中文标签。 */
function sourceLabel(source: string | undefined): string {
  if (!source) return "默认";
  return sourceNames[source] ?? source;
}

/** 根据背景色亮度选择可读的前景色。 */
function readableOn(color: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return "#ffffff";
  const value = parseInt(match[1], 16);
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? "#0f172a" : "#ffffff";
}

/** 合并参考站识别结果与管理员微调后的最终设计参数。 */
export function effectiveTokens(
  tokens: DesignTokens,
  overrides?: DesignOverrides
): DesignTokens {
  return {
    ...tokens,
    primaryColor: overrides?.primaryColor ?? tokens.primaryColor,
    accentColor: overrides?.accentColor ?? tokens.accentColor,
  };
}

/** 用设计参数绘制缩略版页面，便于直观核对配色与版式。 */
export function MiniSitePreview({ tokens }: { tokens: DesignTokens }) {
  const style = {
    "--mp-primary": tokens.primaryColor,
    "--mp-accent": tokens.accentColor,
    "--mp-surface": tokens.surfaceColor,
    "--mp-text": tokens.textColor,
    "--mp-on-primary": readableOn(tokens.primaryColor),
    "--mp-on-accent": readableOn(tokens.accentColor),
    "--mp-heading-font": `"${tokens.headingFont}"`,
    "--mp-body-font": `"${tokens.bodyFont}"`,
  } as CSSProperties;
  return (
    <div
      className="sf-mini-site"
      style={style}
      data-radius={tokens.radius}
      data-header={tokens.headerStyle}
      data-hero={tokens.heroVariant}
      data-card={tokens.cardStyle}
      aria-label="站点外观示意"
    >
      <div className="sf-mini-header">
        <span className="sf-mini-logo">Brand</span>
        <span className="sf-mini-nav">
          <span>产品</span>
          <span>关于</span>
          <span>联系</span>
        </span>
      </div>
      <div className="sf-mini-hero">
        <div className="sf-mini-hero-copy">
          <p className="sf-mini-title">公司资料中的标语</p>
          <span className="sf-mini-line" style={{ inlineSize: "90%" }} />
          <span className="sf-mini-line" style={{ inlineSize: "64%" }} />
          <span className="sf-mini-button">获取报价</span>
        </div>
        <div className="sf-mini-hero-media" />
      </div>
      <div className="sf-mini-cards">
        {["产品 A", "产品 B"].map((name) => (
          <div className="sf-mini-card" key={name}>
            <strong>{name}</strong>
            <span className="sf-mini-line" style={{ inlineSize: "80%" }} />
            <span className="sf-mini-line" style={{ inlineSize: "55%" }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** 展示参考站的配色、字体、版式风格与区块顺序，并附缩略预览。 */
export function ReferenceStylePreview({
  preview,
  overrides,
}: {
  preview: BlueprintClonePreview;
  overrides?: DesignOverrides;
}) {
  const tokens = effectiveTokens(preview.blueprint.designTokens, overrides);
  // 旧版接口返回的预览不含 insights，按空证据展示而不是让抽屉报错。
  const insights: ReferenceInsights = preview.insights ?? EMPTY_INSIGHTS;
  const swatches: { key: "primaryColor" | "accentColor" | "surfaceColor" | "textColor"; label: string }[] = [
    { key: "primaryColor", label: "主色" },
    { key: "accentColor", label: "强调色" },
    { key: "surfaceColor", label: "背景色" },
    { key: "textColor", label: "文字色" },
  ];
  const overridden = (key: string) =>
    (key === "primaryColor" && !!overrides?.primaryColor) ||
    (key === "accentColor" && !!overrides?.accentColor);

  return (
    <Card size="small" title="模板站点设计分析" className="sf-intake-subcard">
      <p className="muted-text sf-ref-meta">
        来源 {preview.source_url} · {preview.extraction_mode} ·{" "}
        {new Date(preview.collected_at).toLocaleString("zh-CN")}
      </p>
      <div className="sf-style-grid">
        <div className="sf-style-facts">
          <div className="sf-token-swatches">
            {swatches.map(({ key, label }) => (
              <div className="sf-token-swatch" key={key}>
                <span className="sf-token-color" style={{ background: tokens[key] }} />
                <span className="sf-token-text">
                  <span>{label}</span>
                  <code>{tokens[key]}</code>
                </span>
                <Tag className="sf-token-source">
                  {overridden(key) ? "手动微调" : sourceLabel(insights.tokenSources[key])}
                </Tag>
              </div>
            ))}
          </div>

          <dl className="sf-style-list">
            <dt>字体</dt>
            <dd>
              标题 <code>{tokens.headingFont}</code> · 正文 <code>{tokens.bodyFont}</code>
            </dd>
            <dt>风格</dt>
            <dd>
              <Space wrap size={[4, 4]}>
                <Tag>圆角：{radiusNames[tokens.radius]}</Tag>
                <Tag>头部：{headerNames[tokens.headerStyle]}</Tag>
                <Tag>首屏：{heroNames[tokens.heroVariant]}</Tag>
                <Tag>卡片：{cardNames[tokens.cardStyle]}</Tag>
              </Space>
            </dd>
            {insights.colorEvidence.length > 0 && (
              <>
                <dt>候选色</dt>
                <dd className="sf-evidence-dots">
                  {insights.colorEvidence.map((item, index) => (
                    <Tooltip key={`${item.color}-${index}`} title={`${item.color} · ${item.role} · ${item.score}`}>
                      <span className="sf-swatch-dot" style={{ background: item.color }} />
                    </Tooltip>
                  ))}
                </dd>
              </>
            )}
            {insights.fonts.length > 0 && (
              <>
                <dt>页面字体</dt>
                <dd>{insights.fonts.join("、")}</dd>
              </>
            )}
            <dt>导航</dt>
            <dd>
              {insights.navKinds.length
                ? insights.navKinds.map((kind) => navNames[kind] ?? kind).join(" / ")
                : "未识别"}
            </dd>
            <dt>样式表</dt>
            <dd>
              内联 {insights.stylesheets.inline} · 外链 {insights.stylesheets.external}
            </dd>
          </dl>
        </div>
        <MiniSitePreview tokens={tokens} />
      </div>

      <div className="sf-intake-section-title" style={{ marginTop: 14 }}>
        页面区块顺序
      </div>
      {insights.sectionOutline.length === 0 ? (
        <Tag>未识别到区块，将使用内置工业站布局</Tag>
      ) : (
        <ol className="sf-outline">
          {insights.sectionOutline.map((section, index) => (
            <li key={`${section.pattern}-${index}`}>
              {section.blockType ? (
                <Tooltip title={blockNames[section.blockType] ?? section.blockType}>
                  <Tag color="blue">{patternNames[section.pattern] ?? section.pattern}</Tag>
                </Tooltip>
              ) : (
                <Tooltip title="平台暂无对应区块，已记入研发待办">
                  <Tag>{patternNames[section.pattern] ?? section.pattern}</Tag>
                </Tooltip>
              )}
            </li>
          ))}
        </ol>
      )}
      <p className="muted-text sf-ref-note">
        只借用颜色、字体和区块结构；网站文字、产品与参数全部来自上传的公司资料。
      </p>
    </Card>
  );
}
