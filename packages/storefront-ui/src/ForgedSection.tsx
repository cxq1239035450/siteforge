import React from "react";

export type ForgedSurfaceToken = "none" | "bg" | "surface" | "accent-soft";
export type ForgedToneToken = "ink" | "muted" | "accent";
export type ForgedBorderToken = "none" | "subtle" | "accent-top" | "accent-left" | "accent";
export type ForgedRadiusToken = "none" | "sm" | "md" | "lg" | "pill";
export type ForgedSpaceToken = "none" | "xs" | "sm" | "md" | "lg" | "xl";
export type ForgedAlignToken = "left" | "center" | "right";
export type ForgedTextBinding =
  | "$data.title"
  | "$data.subtitle"
  | "$data.eyebrow"
  | "$item.name"
  | "$item.detail"
  | "$item.badge"
  | "$item.metricValue"
  | "$item.metricLabel"
  | "$item.stepNumber"
  | "$stat.value"
  | "$stat.label";
export type ForgedRepeatBinding = "$data.items" | "$data.stats";
export type ForgedSpecsBinding = "$item.specs" | "$data.stats";
export type ForgedLinkLabelKey =
  | "viewDetails"
  | "requestQuote"
  | "viewSpecs"
  | "exploreCase"
  | "contactTeam";

export interface ForgedSectionNode {
  type: "Section";
  surface?: ForgedSurfaceToken;
  paddingY?: ForgedSpaceToken;
  align?: ForgedAlignToken;
  border?: ForgedBorderToken;
  children: ForgedNode[];
}

export interface ForgedContainerNode {
  type: "Container";
  maxWidth?: "narrow" | "default" | "wide";
  paddingX?: ForgedSpaceToken;
  children: ForgedNode[];
}

export interface ForgedGridNode {
  type: "Grid";
  columns?: number;
  gap?: ForgedSpaceToken;
  repeat?: ForgedRepeatBinding;
  children: ForgedNode[];
}

export interface ForgedSplitNode {
  type: "Split";
  ratio?: "50-50" | "60-40" | "40-60";
  gap?: ForgedSpaceToken;
  alignY?: "start" | "center" | "stretch";
  children: ForgedNode[];
}

export interface ForgedStackNode {
  type: "Stack";
  direction?: "vertical" | "horizontal";
  gap?: ForgedSpaceToken;
  align?: "start" | "center" | "end" | "stretch";
  wrap?: boolean;
  repeat?: ForgedRepeatBinding;
  children: ForgedNode[];
}

export interface ForgedCardNode {
  type: "Card";
  as?: "article" | "figure" | "blockquote" | "div";
  surface?: ForgedSurfaceToken;
  padding?: ForgedSpaceToken;
  radius?: ForgedRadiusToken;
  border?: ForgedBorderToken;
  gap?: ForgedSpaceToken;
  children: ForgedNode[];
}

export interface ForgedHeadingNode {
  type: "Heading";
  level?: 2 | 3 | 4;
  size?: "sm" | "md" | "lg" | "xl";
  tone?: ForgedToneToken;
  align?: ForgedAlignToken;
  text: ForgedTextBinding;
}

export interface ForgedTextNode {
  type: "Text";
  size?: "sm" | "md" | "lg";
  tone?: ForgedToneToken;
  align?: ForgedAlignToken;
  text: ForgedTextBinding;
}

export interface ForgedStatItemNode {
  type: "StatItem";
  value: ForgedTextBinding;
  label: ForgedTextBinding;
  tone?: ForgedToneToken;
  surface?: ForgedSurfaceToken;
  radius?: ForgedRadiusToken;
  border?: ForgedBorderToken;
}

export interface ForgedBadgeNode {
  type: "Badge";
  text: ForgedTextBinding;
  tone?: ForgedToneToken;
  radius?: ForgedRadiusToken;
}

export interface ForgedMediaBoxNode {
  type: "MediaBox";
  src: "$item.image";
  alt?: "$item.name" | "$data.title";
  ratio?: "16:9" | "4:3" | "1:1" | "3:4";
  fit?: "cover" | "contain";
  radius?: ForgedRadiusToken;
}

export interface ForgedSpecPairsNode {
  type: "SpecPairs";
  source?: ForgedSpecsBinding;
  maxItems?: number;
  density?: "compact" | "normal";
  border?: ForgedBorderToken;
}

export interface ForgedTimelineStepNode {
  type: "TimelineStep";
  step?: "$item.stepNumber" | "$item.badge";
  title: ForgedTextBinding;
  description: ForgedTextBinding;
  accent?: ForgedToneToken;
}

export interface ForgedSafeLinkNode {
  type: "SafeLink";
  href: string;
  labelKey?: ForgedLinkLabelKey;
  text?: ForgedTextBinding;
  variant?: "link" | "outline" | "subtle";
  radius?: ForgedRadiusToken;
}

export type ForgedNode =
  | ForgedSectionNode
  | ForgedContainerNode
  | ForgedGridNode
  | ForgedSplitNode
  | ForgedStackNode
  | ForgedCardNode
  | ForgedHeadingNode
  | ForgedTextNode
  | ForgedStatItemNode
  | ForgedBadgeNode
  | ForgedMediaBoxNode
  | ForgedSpecPairsNode
  | ForgedTimelineStepNode
  | ForgedSafeLinkNode;

export interface LegacyForgedSectionLayout {
  binding?: "products" | "cases" | "testimonials";
  variant: "article" | "figure" | "blockquote";
  columns: number;
  radius: number;
  gap: number;
  padding: number;
  accent: string;
  align: "left" | "center" | "right";
  fields: Array<"name" | "detail" | "image" | "link">;
}

export interface ForgedNodeTreeLayout {
  kind: "node-tree";
  binding: "products" | "cases" | "testimonials";
  root: ForgedSectionNode;
}

export interface ForgedSectionSpecPair {
  label: string;
  value: string;
}

export interface ForgedSectionStat {
  label: string;
  value: string;
  unit?: string;
}

export interface ForgedSectionItem {
  id: string;
  name: string;
  detail: string;
  image?: string;
  href?: string;
  badge?: string;
  metricValue?: string;
  metricLabel?: string;
  stepNumber?: string;
  specs?: ForgedSectionSpecPair[];
}

export interface ForgedSectionData {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  ctaHref?: string;
  stats?: ForgedSectionStat[];
  items: ForgedSectionItem[];
}

export interface SectionContent {
  id: string;
  layout: LegacyForgedSectionLayout | ForgedNodeTreeLayout;
  data: ForgedSectionData;
}

const MAX_RENDER_DEPTH = 6;
const MAX_RENDER_NODES = 80;
const SAFE_INTERNAL_ROUTE_RE =
  /^(?:\/[a-z]{2}(?:-[a-zA-Z]{2})?(?:\/[a-z0-9-]+){0,4}(?:#[a-z0-9-]+)?|#[a-z][a-z0-9-]{0,48})$/;
const SAFE_MEDIA_PATH_RE = /^\/media\/[a-z0-9_./-]+\.(?:webp|png|jpg|jpeg|avif)$/i;
const SAFE_HEX_COLOR_RE = /^#[a-f0-9]{6}$/i;
const SAFE_LOCALE_RE = /^[a-z]{2}(?:-[a-zA-Z]{2})?$/;

const SURFACE_VAR: Record<ForgedSurfaceToken, string> = {
  none: "transparent",
  bg: "var(--sf-bg, var(--sf-canvas, #ffffff))",
  surface: "var(--sf-surface, var(--sf-card-bg, #f8fafc))",
  "accent-soft": "var(--sf-accent-soft, var(--sf-surface, #f1f5f9))",
};

const TONE_VAR: Record<ForgedToneToken, string> = {
  ink: "var(--sf-ink, var(--sf-text, #0f172a))",
  muted: "var(--sf-muted, var(--sf-text-secondary, #475569))",
  accent: "var(--sf-accent, #1d4ed8)",
};

const RADIUS_VAR: Record<ForgedRadiusToken, string> = {
  none: "0px",
  sm: "calc(var(--sf-radius, var(--sf-card-radius-override, 12px)) * 0.5)",
  md: "var(--sf-radius, var(--sf-card-radius-override, 12px))",
  lg: "calc(var(--sf-radius, var(--sf-card-radius-override, 12px)) * 1.5)",
  pill: "9999px",
};

const SPACE_CSS: Record<ForgedSpaceToken, string> = {
  none: "0px",
  xs: "8px",
  sm: "12px",
  md: "20px",
  lg: "32px",
  xl: "clamp(32px, 5vw, 64px)",
};

const SPACE_PX: Record<ForgedSpaceToken, number> = {
  none: 0,
  xs: 8,
  sm: 12,
  md: 20,
  lg: 32,
  xl: 48,
};

const HEADING_SIZE_CSS: Record<"sm" | "md" | "lg" | "xl", string> = {
  sm: "17px",
  md: "20px",
  lg: "clamp(22px, 2.4vw, 32px)",
  xl: "clamp(28px, 3.2vw, 42px)",
};

const TEXT_SIZE_CSS: Record<"sm" | "md" | "lg", string> = {
  sm: "14px",
  md: "16px",
  lg: "18px",
};

const RATIO_CSS: Record<"16:9" | "4:3" | "1:1" | "3:4", string> = {
  "16:9": "16 / 9",
  "4:3": "4 / 3",
  "1:1": "1 / 1",
  "3:4": "3 / 4",
};

const LINK_LABELS: Record<"en" | "zh" | "vi", Record<ForgedLinkLabelKey, string>> = {
  en: {
    viewDetails: "View details",
    requestQuote: "Request quote",
    viewSpecs: "View specifications",
    exploreCase: "Explore case",
    contactTeam: "Contact engineering",
  },
  zh: {
    viewDetails: "查看详情",
    requestQuote: "获取报价",
    viewSpecs: "查看规格参数",
    exploreCase: "查看工程案例",
    contactTeam: "联系工程团队",
  },
  vi: {
    viewDetails: "Chi tiết",
    requestQuote: "Yêu cầu báo giá",
    viewSpecs: "Xem thông số",
    exploreCase: "Xem dự án",
    contactTeam: "Liên hệ kỹ thuật",
  },
};

interface RenderContext {
  sectionId: string;
  data: ForgedSectionData;
  item?: ForgedSectionItem;
  itemIndex?: number;
  stat?: ForgedSectionStat;
  locale: string;
  linkPrefix: string;
  mediaPrefix: string;
  inRepeat: boolean;
}

/** 根据受控边框语义令牌映射为使用 --sf-* 变量的边框样式。 */
function borderStyle(token?: ForgedBorderToken): React.CSSProperties {
  switch (token) {
    case "subtle":
      return { border: "1px solid var(--sf-border, #cbd5e1)" };
    case "accent-top":
      return {
        border: "1px solid var(--sf-border, #cbd5e1)",
        borderTop: "4px solid var(--sf-accent, #1d4ed8)",
      };
    case "accent-left":
      return {
        border: "1px solid var(--sf-border, #cbd5e1)",
        borderLeft: "4px solid var(--sf-accent, #1d4ed8)",
      };
    case "accent":
      return { border: "1.5px solid var(--sf-accent, #1d4ed8)" };
    default:
      return {};
  }
}

/** 按受控只读路径解析已核验文本，绝不执行表达式或编造未核验字面量。 */
function resolveTextBinding(
  binding: ForgedTextBinding,
  ctx: RenderContext
): string | undefined {
  const activeItem = ctx.item ?? ctx.data.items[0];
  const activeStat = ctx.stat ?? ctx.data.stats?.[0];
  switch (binding) {
    case "$data.title":
      return ctx.data.title;
    case "$data.subtitle":
      return ctx.data.subtitle;
    case "$data.eyebrow":
      return ctx.data.eyebrow;
    case "$item.name":
      return activeItem?.name;
    case "$item.detail":
      return activeItem?.detail;
    case "$item.badge":
      return activeItem?.badge;
    case "$item.metricValue":
      return activeItem?.metricValue;
    case "$item.metricLabel":
      return activeItem?.metricLabel;
    case "$item.stepNumber":
      if (activeItem?.stepNumber) return activeItem.stepNumber;
      if (typeof ctx.itemIndex === "number") {
        return String(ctx.itemIndex + 1).padStart(2, "0");
      }
      return undefined;
    case "$stat.value":
      return activeStat
        ? [activeStat.value, activeStat.unit].filter(Boolean).join(" ")
        : undefined;
    case "$stat.label":
      return activeStat?.label;
    default:
      return undefined;
  }
}

/** 仅解析站内安全路由或页内锚点，渲染期二次核验防止不安全链接注入。 */
function resolveSafeHref(rawHref: string, ctx: RenderContext): string | undefined {
  const activeItem = ctx.item ?? ctx.data.items[0];
  const safeLocale = SAFE_LOCALE_RE.test(ctx.locale) ? ctx.locale : "en";
  let candidate: string | undefined;

  if (rawHref === "$item.href") {
    candidate = activeItem?.href;
  } else if (rawHref === "$data.ctaHref") {
    candidate = ctx.data.ctaHref;
  } else if (rawHref === "$route.contact") {
    candidate = `/${safeLocale}/contact`;
  } else if (rawHref === "$route.about") {
    candidate = `/${safeLocale}/about`;
  } else {
    candidate = rawHref;
  }

  if (
    !candidate ||
    candidate.includes("..") ||
    candidate.startsWith("//") ||
    !SAFE_INTERNAL_ROUTE_RE.test(candidate)
  ) {
    return undefined;
  }
  if (candidate.startsWith("#")) return candidate;
  const safePrefix =
    ctx.linkPrefix && ctx.linkPrefix.startsWith("/") && !ctx.linkPrefix.startsWith("//")
      ? ctx.linkPrefix
      : "";
  return safePrefix + candidate;
}

/** 解析已核验本地图片路径，渲染期再次拦截目录穿越与外部图床。 */
function resolveSafeMediaSrc(ctx: RenderContext): string | undefined {
  const activeItem = ctx.item ?? ctx.data.items[0];
  const raw = activeItem?.image;
  if (!raw || raw.includes("..") || !SAFE_MEDIA_PATH_RE.test(raw)) return undefined;
  const safePrefix =
    ctx.mediaPrefix && ctx.mediaPrefix.startsWith("/") && !ctx.mediaPrefix.startsWith("//")
      ? ctx.mediaPrefix
      : "";
  return safePrefix + raw;
}

/** 将受控链接文案键按当前页面语种本地化。 */
function localizedLinkLabel(locale: string, key: ForgedLinkLabelKey): string {
  const lang = locale === "zh" ? "zh" : locale === "vi" ? "vi" : "en";
  return LINK_LABELS[lang][key];
}

/** 将 flex 对齐令牌映射为标准 alignItems 值。 */
function resolveAlignItems(align?: "start" | "center" | "end" | "stretch"): string {
  if (align === "start") return "flex-start";
  if (align === "end") return "flex-end";
  if (align === "center") return "center";
  return "stretch";
}

/** 渲染单个声明式原子节点，并在渲染期强制执行深度与总节点数防护。 */
function renderForgedNode(
  node: ForgedNode,
  ctx: RenderContext,
  depth: number,
  budget: { remaining: number },
  key: string,
  isRoot = false
): React.ReactNode {
  if (depth > MAX_RENDER_DEPTH || budget.remaining <= 0) return null;
  budget.remaining -= 1;

  const renderRepeatedOrChildren = (
    children: ForgedNode[],
    repeat?: ForgedRepeatBinding
  ): React.ReactNode => {
    if (repeat === "$data.items" && !ctx.inRepeat) {
      return ctx.data.items.slice(0, 12).map((item, idx) => (
        <React.Fragment key={`${key}-item-${item.id}-${idx}`}>
          {children.map((child, childIdx) =>
            renderForgedNode(
              child,
              { ...ctx, item, itemIndex: idx, inRepeat: true },
              depth + 1,
              { remaining: budget.remaining },
              `${key}-i${idx}-c${childIdx}`
            )
          )}
        </React.Fragment>
      ));
    }
    if (repeat === "$data.stats" && !ctx.inRepeat) {
      const stats = ctx.data.stats ?? [];
      return stats.slice(0, 8).map((stat, idx) => (
        <React.Fragment key={`${key}-stat-${idx}`}>
          {children.map((child, childIdx) =>
            renderForgedNode(
              child,
              { ...ctx, stat, itemIndex: idx, inRepeat: true },
              depth + 1,
              { remaining: budget.remaining },
              `${key}-s${idx}-c${childIdx}`
            )
          )}
        </React.Fragment>
      ));
    }
    return children.map((child, childIdx) =>
      renderForgedNode(child, ctx, depth + 1, budget, `${key}-c${childIdx}`)
    );
  };

  switch (node.type) {
    case "Section": {
      const sectionStyle: React.CSSProperties = {
        backgroundColor: SURFACE_VAR[node.surface ?? "bg"],
        color: TONE_VAR.ink,
        paddingBlock: SPACE_CSS[node.paddingY ?? "lg"],
        textAlign: node.align ?? "left",
        boxSizing: "border-box",
        overflowWrap: "anywhere",
        ...borderStyle(node.border),
      };
      const inner = renderRepeatedOrChildren(node.children);
      if (isRoot) {
        return (
          <section
            key={key}
            data-sf-forged={ctx.sectionId}
            data-sf-forged-mode="node-tree"
            data-sf-node="Section"
            style={sectionStyle}
          >
            {inner}
          </section>
        );
      }
      return (
        <div key={key} data-sf-node="Section" style={sectionStyle}>
          {inner}
        </div>
      );
    }

    case "Container": {
      const maxWidth =
        node.maxWidth === "narrow" ? 760 : node.maxWidth === "wide" ? 1360 : 1200;
      return (
        <div
          key={key}
          data-sf-node="Container"
          style={{
            maxWidth,
            marginInline: "auto",
            paddingInline: SPACE_CSS[node.paddingX ?? "md"],
            boxSizing: "border-box",
          }}
        >
          {renderRepeatedOrChildren(node.children)}
        </div>
      );
    }

    case "Grid": {
      const columns = Math.max(1, Math.min(4, Math.round(node.columns ?? 3)));
      const gapToken = node.gap ?? "md";
      const gapPx = SPACE_PX[gapToken];
      const gridTemplateColumns =
        columns === 1
          ? "minmax(0, 1fr)"
          : `repeat(auto-fit, minmax(min(100%, max(220px, calc((100% - ${(columns - 1) * gapPx}px) / ${columns}))), 1fr))`;
      return (
        <div
          key={key}
          data-sf-node="Grid"
          style={{
            display: "grid",
            gap: SPACE_CSS[gapToken],
            gridTemplateColumns,
            minWidth: 0,
          }}
        >
          {renderRepeatedOrChildren(node.children, node.repeat)}
        </div>
      );
    }

    case "Split": {
      const ratio = node.ratio ?? "50-50";
      const alignItems =
        node.alignY === "start"
          ? "flex-start"
          : node.alignY === "stretch"
            ? "stretch"
            : "center";
      const leftFlex =
        ratio === "60-40" ? "3 1 300px" : ratio === "40-60" ? "2 1 240px" : "1 1 280px";
      const rightFlex =
        ratio === "60-40" ? "2 1 240px" : ratio === "40-60" ? "3 1 300px" : "1 1 280px";
      const first = node.children[0];
      const second = node.children[1];
      return (
        <div
          key={key}
          data-sf-node="Split"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: SPACE_CSS[node.gap ?? "lg"],
            alignItems,
            minWidth: 0,
          }}
        >
          {first ? (
            <div style={{ flex: leftFlex, minWidth: 0 }}>
              {renderForgedNode(first, ctx, depth + 1, budget, `${key}-left`)}
            </div>
          ) : null}
          {second ? (
            <div style={{ flex: rightFlex, minWidth: 0 }}>
              {renderForgedNode(second, ctx, depth + 1, budget, `${key}-right`)}
            </div>
          ) : null}
        </div>
      );
    }

    case "Stack": {
      const isHorizontal = node.direction === "horizontal";
      return (
        <div
          key={key}
          data-sf-node="Stack"
          style={{
            display: "flex",
            flexDirection: isHorizontal ? "row" : "column",
            flexWrap: node.wrap || isHorizontal ? "wrap" : "nowrap",
            gap: SPACE_CSS[node.gap ?? "sm"],
            alignItems: resolveAlignItems(node.align),
            minWidth: 0,
          }}
        >
          {renderRepeatedOrChildren(node.children, node.repeat)}
        </div>
      );
    }

    case "Card": {
      const Tag =
        node.as === "figure"
          ? "figure"
          : node.as === "blockquote"
            ? "blockquote"
            : node.as === "div"
              ? "div"
              : "article";
      return (
        <Tag
          key={key}
          data-sf-node="Card"
          style={{
            margin: 0,
            minWidth: 0,
            boxSizing: "border-box",
            backgroundColor: SURFACE_VAR[node.surface ?? "surface"],
            color: TONE_VAR.ink,
            padding: SPACE_CSS[node.padding ?? "md"],
            borderRadius: RADIUS_VAR[node.radius ?? "md"],
            display: "flex",
            flexDirection: "column",
            gap: SPACE_CSS[node.gap ?? "sm"],
            ...borderStyle(node.border ?? "subtle"),
          }}
        >
          {renderRepeatedOrChildren(node.children)}
        </Tag>
      );
    }

    case "Heading": {
      const text = resolveTextBinding(node.text, ctx);
      if (!text) return null;
      const Tag = node.level === 4 ? "h4" : node.level === 3 ? "h3" : "h2";
      return (
        <Tag
          key={key}
          data-sf-node="Heading"
          style={{
            margin: 0,
            fontSize: HEADING_SIZE_CSS[node.size ?? (node.level === 3 ? "md" : "lg")],
            lineHeight: 1.25,
            fontWeight: 700,
            color: TONE_VAR[node.tone ?? "ink"],
            ...(node.align ? { textAlign: node.align } : {}),
          }}
        >
          {text}
        </Tag>
      );
    }

    case "Text": {
      const text = resolveTextBinding(node.text, ctx);
      if (!text) return null;
      return (
        <p
          key={key}
          data-sf-node="Text"
          style={{
            margin: 0,
            fontSize: TEXT_SIZE_CSS[node.size ?? "md"],
            lineHeight: 1.6,
            color: TONE_VAR[node.tone ?? "muted"],
            ...(node.align ? { textAlign: node.align } : {}),
          }}
        >
          {text}
        </p>
      );
    }

    case "StatItem": {
      const value = resolveTextBinding(node.value, ctx);
      const label = resolveTextBinding(node.label, ctx);
      if (!value && !label) return null;
      return (
        <div
          key={key}
          data-sf-node="StatItem"
          style={{
            backgroundColor: SURFACE_VAR[node.surface ?? "surface"],
            color: TONE_VAR.ink,
            borderRadius: RADIUS_VAR[node.radius ?? "md"],
            padding: "16px 20px",
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            minWidth: 0,
            ...borderStyle(node.border ?? "subtle"),
          }}
        >
          {value ? (
            <strong
              style={{
                fontSize: "clamp(22px, 2.2vw, 30px)",
                lineHeight: 1.2,
                fontWeight: 700,
                color: TONE_VAR[node.tone ?? "ink"],
              }}
            >
              {value}
            </strong>
          ) : null}
          {label ? (
            <span
              style={{
                fontSize: "14px",
                lineHeight: 1.45,
                color: TONE_VAR.muted,
              }}
            >
              {label}
            </span>
          ) : null}
        </div>
      );
    }

    case "Badge": {
      const text = resolveTextBinding(node.text, ctx);
      if (!text) return null;
      const tone = node.tone ?? "ink";
      return (
        <span
          key={key}
          data-sf-node="Badge"
          style={{
            display: "inline-flex",
            alignItems: "center",
            width: "fit-content",
            padding: "4px 12px",
            fontSize: "13px",
            fontWeight: 600,
            lineHeight: 1.4,
            borderRadius: RADIUS_VAR[node.radius ?? "pill"],
            backgroundColor: SURFACE_VAR.surface,
            color: TONE_VAR[tone],
            border:
              tone === "muted"
                ? "1px solid var(--sf-border, #cbd5e1)"
                : "1px solid var(--sf-accent, #1d4ed8)",
          }}
        >
          {text}
        </span>
      );
    }

    case "MediaBox": {
      const src = resolveSafeMediaSrc(ctx);
      if (!src) return null;
      const alt = resolveTextBinding(node.alt ?? "$item.name", ctx) ?? ctx.data.title;
      return (
        <div
          key={key}
          data-sf-node="MediaBox"
          style={{
            width: "100%",
            aspectRatio: RATIO_CSS[node.ratio ?? "4:3"],
            overflow: "hidden",
            borderRadius: RADIUS_VAR[node.radius ?? "sm"],
            backgroundColor: SURFACE_VAR.surface,
            border: "1px solid var(--sf-border, #cbd5e1)",
          }}
        >
          <img
            src={src}
            alt={alt}
            loading="lazy"
            style={{
              width: "100%",
              height: "100%",
              display: "block",
              objectFit: node.fit ?? "cover",
            }}
          />
        </div>
      );
    }

    case "SpecPairs": {
      const maxItems = Math.max(1, Math.min(8, Math.round(node.maxItems ?? 4)));
      const activeItem = ctx.item ?? ctx.data.items[0];
      const pairs: ForgedSectionSpecPair[] =
        node.source === "$data.stats"
          ? (ctx.data.stats ?? []).slice(0, maxItems).map((s) => ({
              label: s.label,
              value: [s.value, s.unit].filter(Boolean).join(" "),
            }))
          : (activeItem?.specs ?? []).slice(0, maxItems);
      if (pairs.length === 0) return null;
      const rowPadding = node.density === "normal" ? "10px 0" : "6px 0";
      return (
        <dl
          key={key}
          data-sf-node="SpecPairs"
          style={{
            margin: 0,
            padding: node.border && node.border !== "none" ? "8px 14px" : 0,
            borderRadius: RADIUS_VAR.sm,
            ...borderStyle(node.border ?? "none"),
          }}
        >
          {pairs.map((pair, idx) => (
            <div
              key={`${key}-pair-${idx}`}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "baseline",
                gap: "12px",
                padding: rowPadding,
                borderBottom:
                  idx < pairs.length - 1 ? "1px solid var(--sf-border, #cbd5e1)" : "none",
              }}
            >
              <dt style={{ margin: 0, fontSize: "14px", color: TONE_VAR.muted }}>
                {pair.label}
              </dt>
              <dd
                style={{
                  margin: 0,
                  fontSize: "14px",
                  fontWeight: 600,
                  color: TONE_VAR.ink,
                  textAlign: "right",
                }}
              >
                {pair.value}
              </dd>
            </div>
          ))}
        </dl>
      );
    }

    case "TimelineStep": {
      const stepText = resolveTextBinding(node.step ?? "$item.stepNumber", ctx);
      const title = resolveTextBinding(node.title, ctx);
      const description = resolveTextBinding(node.description, ctx);
      if (!title && !description) return null;
      return (
        <div
          key={key}
          data-sf-node="TimelineStep"
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: "16px",
            paddingBottom: "16px",
            borderBottom: "1px solid var(--sf-border, #cbd5e1)",
            minWidth: 0,
          }}
        >
          {stepText ? (
            <span
              style={{
                flexShrink: 0,
                minWidth: "36px",
                height: "36px",
                paddingInline: "10px",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "13px",
                fontWeight: 700,
                borderRadius: RADIUS_VAR.pill,
                backgroundColor: SURFACE_VAR.surface,
                color: TONE_VAR[node.accent === "muted" ? "muted" : "ink"],
                border: "1.5px solid var(--sf-accent, #1d4ed8)",
              }}
            >
              {stepText}
            </span>
          ) : null}
          <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0 }}>
            {title ? (
              <h3
                style={{
                  margin: 0,
                  fontSize: "18px",
                  lineHeight: 1.35,
                  fontWeight: 700,
                  color: TONE_VAR.ink,
                }}
              >
                {title}
              </h3>
            ) : null}
            {description ? (
              <p
                style={{
                  margin: 0,
                  fontSize: "15px",
                  lineHeight: 1.6,
                  color: TONE_VAR.muted,
                }}
              >
                {description}
              </p>
            ) : null}
          </div>
        </div>
      );
    }

    case "SafeLink": {
      const href = resolveSafeHref(node.href, ctx);
      if (!href) return null;
      const text =
        (node.text ? resolveTextBinding(node.text, ctx) : undefined) ??
        localizedLinkLabel(ctx.locale, node.labelKey ?? "viewDetails");
      const variant = node.variant ?? "link";
      const baseStyle: React.CSSProperties = {
        display: "inline-flex",
        alignItems: "center",
        width: "fit-content",
        minHeight: "44px",
        fontSize: "15px",
        fontWeight: 600,
        color: TONE_VAR.ink,
        marginTop: "auto",
      };
      const variantStyle: React.CSSProperties =
        variant === "outline"
          ? {
              padding: "10px 18px",
              borderRadius: RADIUS_VAR[node.radius ?? "sm"],
              border: "1.5px solid var(--sf-accent, #1d4ed8)",
              backgroundColor: "transparent",
              textDecoration: "none",
            }
          : variant === "subtle"
            ? {
                padding: "10px 18px",
                borderRadius: RADIUS_VAR[node.radius ?? "sm"],
                border: "1px solid var(--sf-border, #cbd5e1)",
                backgroundColor: SURFACE_VAR.surface,
                textDecoration: "none",
              }
            : {
                textDecoration: "underline",
                textDecorationColor: "var(--sf-accent, #1d4ed8)",
                textDecorationThickness: "2px",
                textUnderlineOffset: "0.22em",
              };
      return (
        <a
          key={key}
          data-sf-node="SafeLink"
          href={href}
          style={{ ...baseStyle, ...variantStyle }}
        >
          {text}
        </a>
      );
    }

    default:
      return null;
  }
}

/** 渲染历史 9 字段布局存档，并将硬编码浅底升级为 --sf-* 主题变量以适配深/暖/浅主题。 */
function renderLegacySection(
  sectionId: string,
  layout: LegacyForgedSectionLayout,
  data: ForgedSectionData,
  linkPrefix: string,
  mediaPrefix: string,
  locale: string
): React.ReactElement {
  const Card =
    layout.variant === "blockquote"
      ? "blockquote"
      : layout.variant === "figure"
        ? "figure"
        : "article";
  const label = localizedLinkLabel(locale, "viewDetails");
  const safeAccent = SAFE_HEX_COLOR_RE.test(layout.accent)
    ? layout.accent
    : "var(--sf-accent, #245776)";
  const columns = Math.max(1, Math.min(4, Math.round(layout.columns)));
  const safeLinkPrefix =
    linkPrefix && linkPrefix.startsWith("/") && !linkPrefix.startsWith("//") ? linkPrefix : "";
  const safeMediaPrefix =
    mediaPrefix && mediaPrefix.startsWith("/") && !mediaPrefix.startsWith("//")
      ? mediaPrefix
      : "";

  return (
    <section
      data-sf-forged={sectionId}
      data-sf-forged-mode="legacy"
      style={{
        maxWidth: 1280,
        margin: "0 auto",
        padding: "clamp(24px,5vw,72px) 5%",
        color: TONE_VAR.ink,
        boxSizing: "border-box",
        textAlign: layout.align,
        overflowWrap: "anywhere",
        backgroundColor: SURFACE_VAR.bg,
      }}
    >
      <h2 style={{ fontSize: "clamp(26px,3vw,44px)", margin: "0 0 1em", color: "inherit" }}>
        {data.title}
      </h2>
      <div
        style={{
          display: "grid",
          gap: layout.gap,
          gridTemplateColumns:
            "repeat(auto-fit,minmax(min(100%, max(220px,calc((100% - " +
            (columns - 1) * layout.gap +
            "px) / " +
            columns +
            "))),1fr))",
        }}
      >
        {data.items.map((item) => (
          <Card
            key={item.id}
            style={{
              margin: 0,
              minWidth: 0,
              borderRadius: layout.radius,
              padding: layout.padding,
              backgroundColor: SURFACE_VAR.surface,
              color: TONE_VAR.ink,
              border: "1px solid var(--sf-border, #e2e8f0)",
              borderTop: "4px solid " + safeAccent,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              alignItems: "stretch",
            }}
          >
            {layout.fields.map((field) => {
              if (
                field === "image" &&
                item.image &&
                SAFE_MEDIA_PATH_RE.test(item.image) &&
                !item.image.includes("..")
              ) {
                return (
                  <img
                    key={field}
                    src={safeMediaPrefix + item.image}
                    alt={item.name}
                    loading="lazy"
                    style={{
                      width: "100%",
                      aspectRatio: "4/3",
                      objectFit: "cover",
                      borderRadius: layout.radius / 2,
                    }}
                  />
                );
              }
              if (field === "name") {
                return (
                  <h3 key={field} style={{ fontSize: 20, color: "inherit", margin: 0 }}>
                    {item.name}
                  </h3>
                );
              }
              if (field === "detail") {
                return (
                  <p
                    key={field}
                    style={{ fontSize: 16, color: TONE_VAR.muted, lineHeight: 1.6, margin: 0 }}
                  >
                    {item.detail}
                  </p>
                );
              }
              if (
                field === "link" &&
                item.href &&
                !item.href.includes("..") &&
                !item.href.startsWith("//") &&
                SAFE_INTERNAL_ROUTE_RE.test(item.href)
              ) {
                return (
                  <a
                    key={field}
                    href={
                      item.href.startsWith("#") ? item.href : safeLinkPrefix + item.href
                    }
                    style={{
                      color: TONE_VAR.ink,
                      textDecoration: "underline",
                      textDecorationColor: "var(--sf-accent, #134974)",
                      textDecorationThickness: "2px",
                      textUnderlineOffset: "0.2em",
                      marginTop: "auto",
                      minHeight: 44,
                      display: "inline-flex",
                      alignItems: "center",
                    }}
                  >
                    {label}
                  </a>
                );
              }
              return null;
            })}
          </Card>
        ))}
      </div>
    </section>
  );
}

/** 判断布局对象是否为新版声明式原子组件树。 */
function isNodeTreeLayout(
  layout: LegacyForgedSectionLayout | ForgedNodeTreeLayout
): layout is ForgedNodeTreeLayout {
  return "kind" in layout && layout.kind === "node-tree";
}

/** 预览、托管 SSR 与 Eject 独立导出共用的安全区块解释器，同时兼容历史 9 字段存档与新版 14 原语原子树。 */
export function ForgedSection({
  section,
  linkPrefix = "",
  mediaPrefix = "",
  locale,
}: {
  section: SectionContent;
  linkPrefix?: string;
  mediaPrefix?: string;
  locale: string;
}) {
  const { data, layout } = section;
  if (isNodeTreeLayout(layout)) {
    const ctx: RenderContext = {
      sectionId: section.id,
      data,
      locale,
      linkPrefix,
      mediaPrefix,
      inRepeat: false,
    };
    const rendered = renderForgedNode(
      layout.root,
      ctx,
      1,
      { remaining: MAX_RENDER_NODES },
      section.id,
      true
    );
    return <>{rendered}</>;
  }
  return renderLegacySection(section.id, layout, data, linkPrefix, mediaPrefix, locale);
}
