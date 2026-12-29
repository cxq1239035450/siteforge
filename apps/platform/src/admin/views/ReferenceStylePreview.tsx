"use client";

import React, { type CSSProperties } from "react";
import { Card, Space, Tag, Tooltip } from "antd";
import type {
  BlueprintClonePreview,
  DesignTokens,
  IndustryKind,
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

export interface BuiltInStylePreset {
  id: string;
  name: string;
  subtitle: string;
  industry: IndustryKind;
  tokens: DesignTokens;
}

export const INDUSTRY_LABELS: Record<IndustryKind, string> = {
  industrial: "重工装备",
  apparel: "鞋服纺织",
  components: "精密部件",
  general: "综合工贸",
};

export const HEADER_LAYOUT_LABELS: Record<NonNullable<DesignTokens["headerLayout"]>, string> = {
  "utility-industrial": "双层工业联络条",
  "clean-floating": "悬浮胶囊单层",
  "centered-editorial": "居中品牌画册",
  "split-enterprise": "左置导航企业栏",
};

export const FOOTER_LAYOUT_LABELS: Record<NonNullable<DesignTokens["footerLayout"]>, string> = {
  "enterprise-4col": "四栏企业全览",
  "cta-banded": "顶部询盘转化带",
  "minimal-editorial": "极简画册单行",
  "compact-3col": "经典紧凑三栏",
};

export const MOOD_LABELS: Record<NonNullable<DesignTokens["surfaceMood"]>, string> = {
  "clean-white": "纯白清爽",
  "warm-editorial": "暖调画册",
  "industrial-grid": "精密网格",
  "dark-tech": "深色科技",
};

export const DENSITY_LABELS: Record<NonNullable<DesignTokens["density"]>, string> = {
  airy: "大留白",
  balanced: "标准密度",
  compact: "紧凑工程",
};

export const BUTTON_STYLE_LABELS: Record<NonNullable<DesignTokens["buttonStyle"]>, string> = {
  solid: "实心按钮",
  pill: "胶囊圆弧",
  "outline-mono": "等宽线框",
  "underline-editorial": "编辑部底线",
};

export const TYPOGRAPHY_LABELS: Record<NonNullable<DesignTokens["typographyMood"]>, string> = {
  "modern-sans": "现代无衬线",
  "editorial-serif": "衬线编辑部",
  "technical-mono": "工程等宽",
  "geometric-bold": "几何粗黑",
};

export const RHYTHM_LABELS: Record<NonNullable<DesignTokens["sectionRhythm"]>, string> = {
  uniform: "统一底色",
  "alternating-tint": "交替浅底",
  "high-contrast-bands": "高对比节奏带",
};

/** 面向建站向导与设计台的内置行业视觉预设，与服务端 THEME_PRESETS 保持一致的 WCAG 校核色板。 */
export const BUILT_IN_STYLE_PRESETS: readonly BuiltInStylePreset[] = [
  {
    id: "industrial-valve",
    name: "阀门流体与流程重工",
    subtitle: "深海蓝 + 工业赤红 · 冷静规格风",
    industry: "industrial",
    tokens: {
      primaryColor: "#102C3C",
      accentColor: "#C13922",
      surfaceColor: "#F1F4F5",
      neutralPalette: "slate",
      headingFont: "Space Grotesk",
      bodyFont: "Inter",
      textColor: "#112D3E",
      radius: "sharp",
      headerStyle: "light",
      headerLayout: "utility-industrial",
      footerLayout: "enterprise-4col",
      heroVariant: "industrial-spec",
      heroCarousel: true,
      cardStyle: "bordered",
      surfaceMood: "industrial-grid",
      density: "balanced",
      sectionRhythm: "alternating-tint",
      buttonStyle: "solid",
      mediaFrame: "framed-border",
      typographyMood: "geometric-bold",
    },
  },
  {
    id: "precision-cnc",
    name: "重工机械与自动化产线",
    subtitle: "钢蓝灰 + 锻造橙 · 硬朗直角工程",
    industry: "industrial",
    tokens: {
      primaryColor: "#162B44",
      accentColor: "#C2410C",
      surfaceColor: "#F3F6F9",
      neutralPalette: "slate",
      headingFont: "Space Grotesk",
      bodyFont: "IBM Plex Sans",
      textColor: "#0F172A",
      radius: "sharp",
      headerStyle: "dark",
      heroVariant: "industrial-spec",
      cardStyle: "bordered",
      surfaceMood: "industrial-grid",
      density: "compact",
      sectionRhythm: "high-contrast-bands",
      buttonStyle: "solid",
      mediaFrame: "framed-border",
      typographyMood: "technical-mono",
    },
  },
  {
    id: "laser-photonics",
    name: "激光光电与精密仪器",
    subtitle: "深曜石暗夜 + 钴蓝 · Bento 科技",
    industry: "industrial",
    tokens: {
      primaryColor: "#0B132B",
      accentColor: "#1D4ED8",
      surfaceColor: "#F4F7FB",
      neutralPalette: "slate",
      headingFont: "Sora",
      bodyFont: "Inter",
      textColor: "#0F172A",
      radius: "soft",
      headerStyle: "brand",
      headerLayout: "split-enterprise",
      footerLayout: "cta-banded",
      heroVariant: "bento-showcase",
      cardStyle: "elevated",
      surfaceMood: "dark-tech",
      density: "balanced",
      sectionRhythm: "uniform",
      buttonStyle: "solid",
      mediaFrame: "framed-border",
      typographyMood: "geometric-bold",
    },
  },
  {
    id: "cleanroom-hvac",
    name: "洁净过滤与流体环境",
    subtitle: "深海蓝 + 洁净青蓝 · 精密网格",
    industry: "components",
    tokens: {
      primaryColor: "#0F2942",
      accentColor: "#0369A1",
      surfaceColor: "#F3F8FC",
      neutralPalette: "slate",
      headingFont: "Space Grotesk",
      bodyFont: "Inter",
      textColor: "#0F172A",
      radius: "soft",
      headerStyle: "dark",
      heroVariant: "industrial-spec",
      cardStyle: "bordered",
      surfaceMood: "industrial-grid",
      density: "compact",
      sectionRhythm: "alternating-tint",
      buttonStyle: "solid",
      mediaFrame: "framed-border",
      typographyMood: "technical-mono",
    },
  },
  {
    id: "mould-plastics",
    name: "精密模具与注塑五金",
    subtitle: "石墨灰蓝 + 工业翠绿 · 等宽线框",
    industry: "components",
    tokens: {
      primaryColor: "#1E293B",
      accentColor: "#047857",
      surfaceColor: "#F4F7F6",
      neutralPalette: "slate",
      headingFont: "DM Sans",
      bodyFont: "Inter",
      textColor: "#1E293B",
      radius: "soft",
      headerStyle: "dark",
      heroVariant: "industrial-spec",
      cardStyle: "bordered",
      surfaceMood: "industrial-grid",
      density: "compact",
      sectionRhythm: "high-contrast-bands",
      buttonStyle: "outline-mono",
      mediaFrame: "framed-border",
      typographyMood: "technical-mono",
    },
  },
  {
    id: "athletic-craft",
    name: "现代运动鞋服供应链",
    subtitle: "炭黑 + 赤陶活力橙 · 暖调画册",
    industry: "apparel",
    tokens: {
      primaryColor: "#18181B",
      accentColor: "#C2410C",
      surfaceColor: "#FAF7F4",
      neutralPalette: "stone",
      headingFont: "Plus Jakarta Sans",
      bodyFont: "Inter",
      textColor: "#1C1917",
      radius: "round",
      headerStyle: "light",
      headerLayout: "centered-editorial",
      footerLayout: "minimal-editorial",
      heroVariant: "editorial-fullbleed",
      cardStyle: "elevated",
      surfaceMood: "warm-editorial",
      density: "airy",
      sectionRhythm: "alternating-tint",
      buttonStyle: "pill",
      mediaFrame: "studio-cutout",
      typographyMood: "geometric-bold",
    },
  },
  {
    id: "editorial-apparel",
    name: "质感时装与纺织工坊",
    subtitle: "深墨绿 + 古铜棕 · 衬线编辑部",
    industry: "apparel",
    tokens: {
      primaryColor: "#1C2A24",
      accentColor: "#854D0E",
      surfaceColor: "#FBF9F5",
      neutralPalette: "stone",
      headingFont: "Playfair Display",
      bodyFont: "Source Sans 3",
      textColor: "#1F2421",
      radius: "soft",
      headerStyle: "light",
      headerLayout: "centered-editorial",
      footerLayout: "minimal-editorial",
      heroVariant: "editorial-fullbleed",
      cardStyle: "bordered",
      surfaceMood: "warm-editorial",
      density: "airy",
      sectionRhythm: "uniform",
      buttonStyle: "underline-editorial",
      mediaFrame: "studio-cutout",
      typographyMood: "editorial-serif",
    },
  },
  {
    id: "green-energy",
    name: "新能源与环保新材",
    subtitle: "森林深绿 + 青碧胶囊 · Bento 展示",
    industry: "general",
    tokens: {
      primaryColor: "#063729",
      accentColor: "#0F766E",
      surfaceColor: "#F2F9F7",
      neutralPalette: "slate",
      headingFont: "Plus Jakarta Sans",
      bodyFont: "Inter",
      textColor: "#0F2922",
      radius: "round",
      headerStyle: "light",
      headerLayout: "clean-floating",
      footerLayout: "cta-banded",
      heroVariant: "bento-showcase",
      cardStyle: "elevated",
      surfaceMood: "clean-white",
      density: "airy",
      sectionRhythm: "alternating-tint",
      buttonStyle: "pill",
      mediaFrame: "edge-to-edge",
      typographyMood: "modern-sans",
    },
  },
  {
    id: "global-supply",
    name: "国际工贸与综合制造",
    subtitle: "海军深蓝 + 勃艮第红 · 衬线权威风",
    industry: "general",
    tokens: {
      primaryColor: "#172554",
      accentColor: "#9F1239",
      surfaceColor: "#F8F9FC",
      neutralPalette: "slate",
      headingFont: "Merriweather",
      bodyFont: "Inter",
      textColor: "#1E293B",
      radius: "soft",
      headerStyle: "dark",
      heroVariant: "split",
      cardStyle: "elevated",
      surfaceMood: "clean-white",
      density: "balanced",
      sectionRhythm: "high-contrast-bands",
      buttonStyle: "solid",
      mediaFrame: "edge-to-edge",
      typographyMood: "editorial-serif",
    },
  },
];

export const blockNames: Record<string, string> = {
  HeroMetricsBlock: "首屏与量化指标",
  BrandLogoWallBlock: "合作品牌与认证墙",
  FeatureHighlightsBlock: "核心制造优势",
  CategoryMatrixBlock: "产品分类矩阵",
  ProductShowcaseGridBlock: "产品目录展示",
  ProductSpecTableBlock: "规格参数表",
  ComparisonMatrixBlock: "型号对比矩阵",
  FactoryProofGalleryBlock: "工厂实力与资质",
  ProcessTimelineBlock: "生产工艺流程",
  CaseStudiesBlock: "工程交付案例",
  ResourceDownloadsBlock: "技术资料下载中心",
  TestimonialsBlock: "核验采购方评价",
  MediaStoryBlock: "制造与产线叙事",
  SplitLayoutBlock: "双栏槽位容器",
  BentoGridBlock: "非对称 Bento 网格",
  BuyerFaqAccordionBlock: "买家常见问题",
  TopicIndexBlock: "行业专题索引",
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
  "industry-pathway": "行业场景分流首屏",
  "inline-rfq": "首屏嵌入式快速询价",
  "asymmetric-proof": "非对称主图与浮动背书",
  "catalog-search": "SKU 与参数直搜型",
  "oem-dual-track": "OEM/ODM 双轨分流型",
  "video-factory-tour": "云探厂视频沉浸型",
  "tabbed-category": "交互分类切屏型",
  "lookbook-editorial": "B2B 品牌画册热点型",
  "product-demo-split": "产品即演示交互型",
  "carousel-fullbleed": "全屏多图轮播 Banner",
  "carousel-thumbs": "缩略图导航轮播 Banner",
  "carousel-split-product": "左文右产品轮播 Banner",
  "carousel-tradeshow-promo": "外贸展会与新品双帧轮播",
  "split-video-carousel": "视频与实拍混合轮播",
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

/** 按排版气质构建缩略预览字体回退栈，确保离线环境也能直观区分衬线、等宽与几何无衬线。 */
function previewFontStack(fontName: string, mood?: DesignTokens["typographyMood"]): string {
  const safe = fontName.replace(/["'\\;]/g, "").trim();
  const base = safe ? `"${safe}", ` : "";
  if (mood === "editorial-serif") {
    return `${base}Georgia, "Noto Serif SC", "Songti SC", serif`;
  }
  if (mood === "technical-mono") {
    return `${base}ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  }
  return `${base}system-ui, -apple-system, "PingFang SC", sans-serif`;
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

/** 用设计参数绘制缩略版页面，直观呈现配色、视觉气质、排版、密度、按钮与明暗节奏。 */
export function MiniSitePreview({ tokens }: { tokens: DesignTokens }) {
  const surfaceMood = tokens.surfaceMood ?? "clean-white";
  const density = tokens.density ?? "balanced";
  const buttonStyle = tokens.buttonStyle ?? "solid";
  const typographyMood = tokens.typographyMood ?? "modern-sans";
  const sectionRhythm = tokens.sectionRhythm ?? "alternating-tint";
  const mediaFrame = tokens.mediaFrame ?? "edge-to-edge";

  const style = {
    "--mp-primary": tokens.primaryColor,
    "--mp-accent": tokens.accentColor,
    "--mp-surface": tokens.surfaceColor,
    "--mp-text": tokens.textColor,
    "--mp-on-primary": readableOn(tokens.primaryColor),
    "--mp-on-accent": readableOn(tokens.accentColor),
    "--mp-heading-font": previewFontStack(tokens.headingFont, typographyMood),
    "--mp-body-font": previewFontStack(tokens.bodyFont),
  } as CSSProperties;

  return (
    <div
      className="sf-mini-site"
      style={style}
      data-radius={tokens.radius}
      data-header={tokens.headerStyle}
      data-hero={tokens.heroVariant}
      data-card={tokens.cardStyle}
      data-mood={surfaceMood}
      data-density={density}
      data-button={buttonStyle}
      data-typography={typographyMood}
      data-rhythm={sectionRhythm}
      data-media-frame={mediaFrame}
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
          <span className="sf-mini-eyebrow">{MOOD_LABELS[surfaceMood]}</span>
          <p className="sf-mini-title">公司资料中的标语</p>
          <span className="sf-mini-line" style={{ inlineSize: "90%" }} />
          <span className="sf-mini-line" style={{ inlineSize: "64%" }} />
          <span className="sf-mini-button">获取报价</span>
        </div>
        <div className="sf-mini-hero-media">
          <span className="sf-mini-media-badge" />
        </div>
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
                {tokens.headerLayout ? <Tag>页头骨架：{HEADER_LAYOUT_LABELS[tokens.headerLayout]}</Tag> : null}
                {tokens.footerLayout ? <Tag>页脚骨架：{FOOTER_LAYOUT_LABELS[tokens.footerLayout]}</Tag> : null}
                <Tag>首屏：{heroNames[tokens.heroVariant]}</Tag>
                <Tag>卡片：{cardNames[tokens.cardStyle]}</Tag>
                {tokens.surfaceMood ? <Tag>气质：{MOOD_LABELS[tokens.surfaceMood]}</Tag> : null}
                {tokens.density ? <Tag>密度：{DENSITY_LABELS[tokens.density]}</Tag> : null}
                {tokens.buttonStyle ? <Tag>按钮：{BUTTON_STYLE_LABELS[tokens.buttonStyle]}</Tag> : null}
                {tokens.typographyMood ? <Tag>排版：{TYPOGRAPHY_LABELS[tokens.typographyMood]}</Tag> : null}
                {tokens.sectionRhythm ? <Tag>节奏：{RHYTHM_LABELS[tokens.sectionRhythm]}</Tag> : null}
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
