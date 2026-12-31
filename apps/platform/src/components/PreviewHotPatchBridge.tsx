"use client";

import { useEffect } from "react";

/** 预览态毫秒级乐观热补丁 postMessage 通信通道标识。 */
export const PREVIEW_HOT_PATCH_CHANNEL = "sf-preview-hot-patch-v1" as const;

const SAFE_CSS_VAR_RE = /^--sf-[a-z0-9-]+$/i;
const UNSAFE_CSS_VALUE_RE = /[;{}<>]|url\s*\(|expression\s*\(|@import|javascript:/i;

const ALLOWED_ROOT_ATTRIBUTES = new Set<string>([
  "data-skeleton",
  "data-layout",
  "data-header-layout",
  "data-footer-layout",
  "data-mood",
  "data-density",
  "data-rhythm",
  "data-button",
  "data-media-frame",
  "data-typography",
  "data-hero",
  "data-card",
  "data-header",
  "data-radius",
]);

const LOCKED_REQUIRED_BLOCK_TYPES = new Set<string>([
  "HeroMetricsBlock",
  "RfqInquiryFormBlock",
  "ProductSpecTableBlock",
]);

const LOCAL_STYLE_CLASSES = [
  "sf-block--pad-compact",
  "sf-block--pad-spacious",
  "sf-block--width-narrow",
  "sf-block--width-wide",
  "sf-block--align-center",
] as const;

/** 受控文字覆写字段到前台语义节点的固定选择器白名单（严禁透传任意 CSS 选择器）。 */
const TEXT_FIELD_SELECTORS = {
  eyebrow: ".sf-eyebrow, .sf-badge",
  badge: ".sf-badge, .sf-eyebrow",
  headline: ".sf-hero-title, .sf-section-title",
  subheadline: ".sf-hero-lead, .sf-section-subtitle, .sf-media-story-body",
  primaryCtaLabel: ".sf-cta-row .sf-btn:not(.sf-btn-secondary)",
  secondaryCtaLabel: ".sf-cta-row .sf-btn-secondary",
} as const;

export type PreviewHotPatchTextField = keyof typeof TEXT_FIELD_SELECTORS;

export interface PreviewHotPatchSpacing {
  paddingScale?: "compact" | "normal" | "spacious";
  maxWidth?: "narrow" | "default" | "wide";
  align?: "left" | "center";
  overlayOpacity?: number;
}

export interface PreviewHotPatchPresentation {
  variant?: string;
  tone?: string;
  columns?: string;
  mediaRatio?: string;
}

export interface PreviewHotPatchTextOverride {
  targetId: string;
  field: PreviewHotPatchTextField;
  text: string | null;
}

/** 单次 postMessage 乐观热补丁载荷，仅修改预览 DOM 与白名单 `--sf-*` 变量。 */
export interface PreviewHotPatchPayload {
  cssTokens?: Record<string, string | null>;
  rootAttributes?: Record<string, string | null>;
  blockVisibility?: Record<string, boolean>;
  blockSpacing?: Record<string, PreviewHotPatchSpacing>;
  blockPresentations?: Record<string, PreviewHotPatchPresentation>;
  textOverrides?: PreviewHotPatchTextOverride[];
  blockOrder?: string[];
  reset?: boolean;
}

export type PreviewHotPatchInboundMessage =
  | {
      channel: typeof PREVIEW_HOT_PATCH_CHANNEL;
      type: "sf-hot-patch:apply";
      requestId?: string;
      patch: PreviewHotPatchPayload;
    }
  | {
      channel: typeof PREVIEW_HOT_PATCH_CHANNEL;
      type: "sf-hot-patch:reset";
      requestId?: string;
    }
  | {
      channel: typeof PREVIEW_HOT_PATCH_CHANNEL;
      type: "sf-hot-patch:ping";
      requestId?: string;
    };

export interface PreviewHotPatchApplyStats {
  cssTokensApplied: number;
  attributesApplied: number;
  visibilityApplied: number;
  spacingApplied: number;
  presentationsApplied: number;
  textsApplied: number;
  reordered: boolean;
  durationMs: number;
}

export type PreviewHotPatchOutboundMessage =
  | {
      channel: typeof PREVIEW_HOT_PATCH_CHANNEL;
      type: "sf-hot-patch:ready";
      route: string;
      locale: string;
    }
  | {
      channel: typeof PREVIEW_HOT_PATCH_CHANNEL;
      type: "sf-hot-patch:applied";
      requestId?: string;
      stats: PreviewHotPatchApplyStats;
    };

interface PreviewHotPatchBridgeProps {
  pageRoute?: string;
  locale?: string;
}

interface OriginLike {
  isSameOrigin(other: OriginLike): boolean;
  opaque?: boolean;
}

interface OriginConstructorLike {
  from(value: unknown): OriginLike;
}

/** 判断当前路由是否处于受鉴权预览态；正式公开站 `/sites/...` 的 runId 为空，严禁挂载热补丁桥。 */
export function shouldMountPreviewHotPatchBridge(runId?: string | null): boolean {
  return Boolean(typeof runId === "string" && runId.trim().length > 0);
}

/** 校验自定义 CSS 变量名与值是否严格落在 `--sf-*` 安全白名单内。 */
export function isSafeHotPatchCssProperty(name: string, value: string): boolean {
  if (!SAFE_CSS_VAR_RE.test(name)) return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200) return false;
  return !UNSAFE_CSS_VALUE_RE.test(trimmed);
}

/**
 * 严格执行同源消息校验：拒绝 `"null"` 不透明源、跨子域与跨协议消息；
 * 优先采用浏览器原生 `Origin.from().isSameOrigin()`，不支持的环境安全降级为 `new URL()` 严格元组比对。
 */
export function isTrustedPreviewOrigin(
  eventOrigin: string,
  currentOrigin: string,
  eventSource?: MessageEventSource | null,
  expectedParent?: Window | null
): boolean {
  if (!eventOrigin || !currentOrigin) return false;
  if (eventOrigin === "null" || currentOrigin === "null") return false;
  if (eventOrigin !== currentOrigin) return false;
  if (expectedParent && eventSource !== expectedParent) return false;

  try {
    const maybeOrigin = (globalThis as unknown as { Origin?: OriginConstructorLike }).Origin;
    if (maybeOrigin && typeof maybeOrigin.from === "function") {
      const candidate = maybeOrigin.from(eventOrigin);
      const trusted = maybeOrigin.from(currentOrigin);
      if (candidate.opaque || trusted.opaque) return false;
      return candidate.isSameOrigin(trusted);
    }
    const candidateUrl = new URL(eventOrigin);
    const trustedUrl = new URL(currentOrigin);
    return (
      candidateUrl.origin !== "null" &&
      trustedUrl.origin !== "null" &&
      candidateUrl.origin === trustedUrl.origin
    );
  } catch {
    return false;
  }
}

/** 在文档中安全定位指定区块或选区节点，避免特殊字符引发选择器异常。 */
function findHotPatchBlockElement(doc: Document, targetId: string): HTMLElement | null {
  const trimmed = targetId.trim();
  if (!trimmed || trimmed.length > 200) return null;
  const nodes = doc.querySelectorAll<HTMLElement>("[data-sf-block-id], [data-sf-target]");
  for (const el of nodes) {
    if (el.dataset.sfTarget === trimmed || el.dataset.sfBlockId === trimmed) {
      return el;
    }
  }
  return null;
}

/** 对文档中的单个节点执行可逆纯文本替换（严禁使用 innerHTML）。 */
function patchTextNodeReversible(el: HTMLElement | null, nextText: string | null): boolean {
  if (!el) return false;
  if (el.dataset.sfOrigText === undefined) {
    el.dataset.sfOrigText = el.textContent ?? "";
  }
  if (nextText === null) {
    el.textContent = el.dataset.sfOrigText;
    return true;
  }
  const normalized = nextText.slice(0, 600);
  if (el.textContent !== normalized) {
    el.textContent = normalized;
  }
  return true;
}

/** 还原文档内所有由热补丁桥记录的可逆纯文本覆写与区块显隐。 */
function resetAppliedHotPatches(root: HTMLElement): void {
  const patchedTextNodes = root.querySelectorAll<HTMLElement>("[data-sf-orig-text]");
  for (const node of patchedTextNodes) {
    if (node.dataset.sfOrigText !== undefined) {
      node.textContent = node.dataset.sfOrigText;
    }
  }
  const blocks = root.querySelectorAll<HTMLElement>("[data-sf-block-id], [data-sf-target]");
  for (const el of blocks) {
    if (el.dataset.sfHotPatched === "true") {
      el.style.display = "";
      el.style.removeProperty("--sf-hero-overlay-opacity");
      for (const cls of LOCAL_STYLE_CLASSES) {
        el.classList.remove(cls);
      }
      delete el.dataset.sfHotPatched;
    }
  }
}

/** 在同源预览文档中毫秒级应用 CSS 变量、区块显隐、间距、版式表现与已核验文案覆写补丁。 */
export function applyPreviewHotPatch(
  doc: Document,
  patch: PreviewHotPatchPayload
): PreviewHotPatchApplyStats {
  const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  const root =
    doc.querySelector<HTMLElement>("[data-sf-inspectable]") ??
    doc.querySelector<HTMLElement>(".sf-storefront") ??
    doc.documentElement;

  const stats: PreviewHotPatchApplyStats = {
    cssTokensApplied: 0,
    attributesApplied: 0,
    visibilityApplied: 0,
    spacingApplied: 0,
    presentationsApplied: 0,
    textsApplied: 0,
    reordered: false,
    durationMs: 0,
  };

  if (patch.reset) {
    resetAppliedHotPatches(root);
  }

  // 1. 白名单 CSS 自定义属性（--sf-*）热更新
  if (patch.cssTokens) {
    for (const [key, rawValue] of Object.entries(patch.cssTokens)) {
      if (!SAFE_CSS_VAR_RE.test(key)) continue;
      if (rawValue === null) {
        root.style.removeProperty(key);
        stats.cssTokensApplied += 1;
        continue;
      }
      if (typeof rawValue === "string" && isSafeHotPatchCssProperty(key, rawValue)) {
        root.style.setProperty(key, rawValue.trim());
        stats.cssTokensApplied += 1;
      }
    }
  }

  // 2. 根节点主题与壳体数据属性热更新
  if (patch.rootAttributes) {
    for (const [attr, value] of Object.entries(patch.rootAttributes)) {
      if (!ALLOWED_ROOT_ATTRIBUTES.has(attr)) continue;
      if (value === null || value === "") {
        root.removeAttribute(attr);
      } else if (typeof value === "string" && /^[a-z0-9-]+$/i.test(value)) {
        root.setAttribute(attr, value);
        if (attr === "data-header-layout") {
          const headerEl = root.querySelector<HTMLElement>("header.sf-site-header");
          if (headerEl) headerEl.setAttribute("data-header-layout", value);
        } else if (attr === "data-footer-layout") {
          const footerEl = root.querySelector<HTMLElement>("footer.sf-site-footer");
          if (footerEl) footerEl.setAttribute("data-footer-layout", value);
        }
      }
      stats.attributesApplied += 1;
    }
  }

  // 3. 区块显隐热更新（强制保护必选首屏/规格表/询盘不被隐藏）
  if (patch.blockVisibility) {
    for (const [targetId, visible] of Object.entries(patch.blockVisibility)) {
      if (typeof visible !== "boolean") continue;
      const el = findHotPatchBlockElement(doc, targetId);
      if (!el) continue;
      const blockType = el.dataset.sfBlockType ?? el.dataset.sfTargetType ?? "";
      if (!visible && LOCKED_REQUIRED_BLOCK_TYPES.has(blockType)) continue;
      el.style.display = visible ? "" : "none";
      el.dataset.sfHotPatched = "true";
      stats.visibilityApplied += 1;
    }
  }

  // 4. 区块间距、宽幅、对齐与遮罩透明度热更新
  if (patch.blockSpacing) {
    for (const [targetId, spacing] of Object.entries(patch.blockSpacing)) {
      const el = findHotPatchBlockElement(doc, targetId);
      if (!el || !spacing) continue;
      for (const cls of LOCAL_STYLE_CLASSES) {
        el.classList.remove(cls);
      }
      if (spacing.paddingScale === "compact") el.classList.add("sf-block--pad-compact");
      else if (spacing.paddingScale === "spacious") el.classList.add("sf-block--pad-spacious");

      if (spacing.maxWidth === "narrow") el.classList.add("sf-block--width-narrow");
      else if (spacing.maxWidth === "wide") el.classList.add("sf-block--width-wide");

      if (spacing.align === "center") el.classList.add("sf-block--align-center");

      if (
        typeof spacing.overlayOpacity === "number" &&
        Number.isFinite(spacing.overlayOpacity)
      ) {
        const clamped = Math.min(0.85, Math.max(0.25, spacing.overlayOpacity));
        el.style.setProperty("--sf-hero-overlay-opacity", String(clamped));
      } else {
        el.style.removeProperty("--sf-hero-overlay-opacity");
      }
      el.dataset.sfHotPatched = "true";
      stats.spacingApplied += 1;
    }
  }

  // 5. 区块变体、色调、列数与画幅热更新
  if (patch.blockPresentations) {
    for (const [targetId, pres] of Object.entries(patch.blockPresentations)) {
      const el = findHotPatchBlockElement(doc, targetId);
      if (!el || !pres) continue;
      if (pres.variant !== undefined) {
        el.dataset.sfVariant = pres.variant || "default";
      }
      const attrPairs: Array<[string, string | undefined]> = [
        ["data-variant", pres.variant],
        ["data-tone", pres.tone],
        ["data-columns", pres.columns],
        ["data-media-ratio", pres.mediaRatio],
      ];
      for (const [attr, val] of attrPairs) {
        if (val && val !== "default" && val !== "auto" && /^[a-z0-9:-]+$/i.test(val)) {
          el.setAttribute(attr, val);
        } else {
          el.removeAttribute(attr);
        }
      }
      el.dataset.sfHotPatched = "true";
      stats.presentationsApplied += 1;
    }
  }

  // 6. 受控白名单纯文本覆写热更新
  if (Array.isArray(patch.textOverrides)) {
    for (const entry of patch.textOverrides) {
      if (!entry || !Object.hasOwn(TEXT_FIELD_SELECTORS, entry.field)) continue;
      const section = findHotPatchBlockElement(doc, entry.targetId);
      if (!section) continue;
      const selector = TEXT_FIELD_SELECTORS[entry.field];
      const targetNode = section.querySelector<HTMLElement>(selector);
      if (patchTextNodeReversible(targetNode, entry.text)) {
        section.dataset.sfHotPatched = "true";
        stats.textsApplied += 1;
      }
    }
  }

  // 7. 顶层区块顺序乐观重排
  if (Array.isArray(patch.blockOrder) && patch.blockOrder.length > 1) {
    const mainEl = root.querySelector<HTMLElement>("main");
    if (mainEl) {
      let prevEl: HTMLElement | null = null;
      for (const blockId of patch.blockOrder) {
        const el = findHotPatchBlockElement(doc, blockId);
        if (!el || el.parentElement !== mainEl) continue;
        if (prevEl && prevEl.nextElementSibling !== el) {
          prevEl.after(el);
          stats.reordered = true;
        }
        prevEl = el;
      }
    }
  }

  const finishedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  stats.durationMs = Math.round(Math.max(0, finishedAt - startedAt) * 100) / 100;
  return stats;
}

/** 仅在受鉴权预览路由内挂载的轻量 postMessage 乐观热补丁桥（正式公开站零注入、零 antd 依赖）。 */
export function PreviewHotPatchBridge({
  pageRoute = "/",
  locale = "en",
}: PreviewHotPatchBridgeProps = {}) {
  useEffect(() => {
    const origin = window.location.origin;
    const expectedParent = window.parent && window.parent !== window ? window.parent : null;

    const postReply = (payload: PreviewHotPatchOutboundMessage) => {
      if (expectedParent) {
        expectedParent.postMessage(payload, origin);
      }
    };

    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedPreviewOrigin(event.origin, origin, event.source, expectedParent)) {
        return;
      }
      const data = event.data as Partial<PreviewHotPatchInboundMessage> | null;
      if (!data || data.channel !== PREVIEW_HOT_PATCH_CHANNEL || typeof data.type !== "string") {
        return;
      }

      if (data.type === "sf-hot-patch:ping") {
        postReply({
          channel: PREVIEW_HOT_PATCH_CHANNEL,
          type: "sf-hot-patch:ready",
          route: pageRoute,
          locale,
        });
        return;
      }

      if (data.type === "sf-hot-patch:reset") {
        const stats = applyPreviewHotPatch(document, { reset: true });
        postReply({
          channel: PREVIEW_HOT_PATCH_CHANNEL,
          type: "sf-hot-patch:applied",
          ...(data.requestId ? { requestId: data.requestId } : {}),
          stats,
        });
        return;
      }

      if (data.type === "sf-hot-patch:apply" && data.patch && typeof data.patch === "object") {
        const stats = applyPreviewHotPatch(document, data.patch);
        postReply({
          channel: PREVIEW_HOT_PATCH_CHANNEL,
          type: "sf-hot-patch:applied",
          ...(data.requestId ? { requestId: data.requestId } : {}),
          stats,
        });
      }
    };

    window.addEventListener("message", handleMessage);
    postReply({
      channel: PREVIEW_HOT_PATCH_CHANNEL,
      type: "sf-hot-patch:ready",
      route: pageRoute,
      locale,
    });

    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, [pageRoute, locale]);

  return null;
}
