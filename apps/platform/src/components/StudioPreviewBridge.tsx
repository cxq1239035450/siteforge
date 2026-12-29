"use client";

import { useEffect } from "react";
import type {
  StudioBridgeMessage,
  StudioBridgeQuickAction,
  StudioBridgeRect,
  StudioBridgeVisibleTarget,
  StudioTargetDescriptor,
  StudioTargetKind,
} from "@siteforge/contracts";

type StudioPreviewMode = "inspect" | "interact";
type ModularBridgeAction = "insert-after" | "cycle-variant";

const BRIDGE_CHANNEL: StudioBridgeMessage["channel"] = "sf-studio-v2";
const OVERLAY_HOST_ATTR = "data-sf-studio-overlay-host";
const RUNTIME_STYLE_ATTR = "data-sf-studio-runtime";
const TARGET_SELECTOR = "[data-sf-target], [data-sf-block-id]";
const INTERACTIVE_CONTROL_SELECTOR = '[data-sf-interactive-control="true"]';

const KIND_LABELS: Record<StudioTargetKind, string> = {
  chrome: "壳体",
  block: "区块",
  subitem: "单帧",
};

const SLOT_LABELS: Record<string, string> = {
  left: "左栏",
  right: "右栏",
  cells: "单元格",
};

const MEDIA_SWAP_BLOCK_TYPES = new Set([
  "HeroMetricsBlock",
  "hero-slide",
  "FactoryProofGalleryBlock",
  "MediaStoryBlock",
]);

interface StudioPreviewBridgeProps {
  pageRoute?: string;
  locale?: string;
}

interface LegacyInboundMessage {
  channel?: string;
  type?: string;
  blockId?: string | null;
  targetId?: string | null;
  mode?: StudioPreviewMode;
  paused?: boolean;
  scroll?: boolean;
  blockIdTarget?: string;
  slideId?: string;
  slideKey?: string;
  slideIndex?: number;
  previewUrl?: string;
  preserveTargetId?: string | null;
  preserveScroll?: boolean;
  includeScreenshot?: boolean;
  requestId?: string;
}

const OVERLAY_STYLES = `
:host {
  all: initial;
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483640;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #0f172a;
}

.sf-ov-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
}

.sf-ov-spot {
  position: fixed;
  box-sizing: border-box;
  pointer-events: none;
  display: none;
}

.sf-ov-spot.is-visible {
  display: block;
}

.sf-ov-hover {
  border: 1.5px dashed #3b82f6;
  background: rgba(59, 130, 246, 0.06);
  border-radius: 3px;
}

.sf-ov-hover-badge {
  position: fixed;
  display: none;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.92);
  color: #f8fafc;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.01em;
  white-space: nowrap;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.3);
  pointer-events: auto;
  z-index: 3;
}

.sf-ov-hover-badge.is-visible {
  display: inline-flex;
}

.sf-ov-hover-btn {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(255, 255, 255, 0.08);
  color: #e2e8f0;
  font: inherit;
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 4px;
  cursor: pointer;
}

.sf-ov-hover-btn:hover {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
}

.sf-ov-insert-bar {
  position: fixed;
  display: none;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  z-index: 4;
}

.sf-ov-insert-bar.is-visible {
  display: flex;
}

.sf-ov-insert-bar::before {
  content: "";
  position: absolute;
  inset-inline: 12px;
  block-size: 2px;
  background: rgba(37, 99, 235, 0.72);
  border-radius: 999px;
}

.sf-ov-insert-pill {
  position: relative;
  z-index: 1;
  appearance: none;
  pointer-events: auto;
  border: 1px solid #1d4ed8;
  background: #ffffff;
  color: #1d4ed8;
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  padding: 3px 11px;
  border-radius: 999px;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.18);
  cursor: pointer;
  white-space: nowrap;
}

.sf-ov-insert-pill:hover {
  background: #1d4ed8;
  color: #ffffff;
}

.sf-ov-insert-pill:focus-visible,
.sf-ov-hover-btn:focus-visible {
  outline: 2px solid #facc15;
  outline-offset: 2px;
}

.sf-ov-hover-kind {
  color: #93c5fd;
  font-weight: 700;
}

.sf-ov-selected {
  border: 2px solid #2563eb;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.85), inset 0 0 0 1px rgba(255, 255, 255, 0.55);
  border-radius: 3px;
}

.sf-ov-chrome-bar {
  position: fixed;
  display: none;
  align-items: center;
  gap: 6px;
  max-inline-size: calc(100vw - 16px);
  pointer-events: auto;
  z-index: 2;
}

.sf-ov-chrome-bar.is-visible {
  display: flex;
}

.sf-ov-breadcrumbs {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 2px;
  padding: 2px 4px;
  border-radius: 6px;
  background: #1d4ed8;
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.25;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.25);
  max-inline-size: min(460px, 60vw);
  overflow-x: auto;
  scrollbar-width: none;
}

.sf-ov-breadcrumbs::-webkit-scrollbar {
  display: none;
}

.sf-ov-crumb {
  appearance: none;
  border: 0;
  background: transparent;
  color: #dbeafe;
  font: inherit;
  padding: 3px 6px;
  min-block-size: 24px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.sf-ov-crumb:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #ffffff;
}

.sf-ov-crumb.is-current {
  background: rgba(255, 255, 255, 0.2);
  color: #ffffff;
}

.sf-ov-crumb:focus-visible,
.sf-ov-act:focus-visible,
.sf-ov-menu-item:focus-visible {
  outline: 2px solid #facc15;
  outline-offset: 2px;
}

.sf-ov-sep {
  color: rgba(219, 234, 254, 0.7);
  user-select: none;
  font-size: 11px;
}

.sf-ov-slot-tag {
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(15, 23, 42, 0.28);
  color: #bfdbfe;
  font-size: 10px;
}

.sf-ov-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 4px;
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.94);
  color: #f8fafc;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.32);
}

.sf-ov-act {
  appearance: none;
  border: 0;
  background: transparent;
  color: #f1f5f9;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  padding: 4px 7px;
  min-block-size: 24px;
  min-inline-size: 24px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.sf-ov-act:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #ffffff;
}

.sf-ov-act.is-primary {
  background: #2563eb;
  color: #ffffff;
}

.sf-ov-act.is-primary:hover {
  background: #1d4ed8;
}

.sf-ov-menu {
  position: fixed;
  display: none;
  flex-direction: column;
  min-inline-size: 210px;
  max-inline-size: 300px;
  padding: 4px;
  border-radius: 8px;
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid rgba(148, 163, 184, 0.35);
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.42);
  pointer-events: auto;
  z-index: 5;
}

.sf-ov-menu.is-visible {
  display: flex;
}

.sf-ov-menu-title {
  padding: 5px 8px 4px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #94a3b8;
}

.sf-ov-menu-sep {
  border: 0;
  border-top: 1px solid rgba(148, 163, 184, 0.2);
  margin: 4px 0;
}

.sf-ov-menu-item {
  appearance: none;
  border: 0;
  background: transparent;
  color: #f8fafc;
  font: inherit;
  font-size: 12px;
  text-align: start;
  padding: 6px 8px;
  min-block-size: 28px;
  border-radius: 5px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sf-ov-menu-item:hover {
  background: rgba(59, 130, 246, 0.25);
}

.sf-ov-menu-item.is-active {
  background: rgba(37, 99, 235, 0.36);
  font-weight: 600;
}

.sf-ov-menu-kind {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 3px;
  background: rgba(148, 163, 184, 0.22);
  color: #cbd5e1;
  flex: none;
}
`;

const RUNTIME_PAUSE_CSS = `
html[data-sf-animations-paused="true"] *:not([${OVERLAY_HOST_ATTR}]),
html[data-sf-animations-paused="true"] *::before,
html[data-sf-animations-paused="true"] *::after {
  animation-play-state: paused !important;
  transition-duration: 0.01ms !important;
  scroll-behavior: auto !important;
}
`;

let sharedOverlaySheet: CSSStyleSheet | null = null;

/** 为 Shadow DOM 浮层构造或复用共享样式表，兼容不支持 adoptedStyleSheets 的浏览器。 */
function attachOverlayStyles(shadow: ShadowRoot): void {
  if (typeof CSSStyleSheet !== "undefined" && "adoptedStyleSheets" in shadow) {
    try {
      if (!sharedOverlaySheet) {
        sharedOverlaySheet = new CSSStyleSheet();
        sharedOverlaySheet.replaceSync(OVERLAY_STYLES);
      }
      shadow.adoptedStyleSheets = [sharedOverlaySheet];
      return;
    } catch {
      // 回退到内联 style 标签
    }
  }
  const styleEl = document.createElement("style");
  styleEl.textContent = OVERLAY_STYLES;
  shadow.appendChild(styleEl);
}

/** 从当前 URL 剥离预览或站点前缀，得到规范化的站内页面路径。 */
function resolveCurrentPageRoute(fallbackRoute?: string): string {
  if (fallbackRoute && fallbackRoute.startsWith("/")) {
    return fallbackRoute;
  }
  const pathname = window.location.pathname || "/";
  const previewMatch = pathname.match(/^\/preview\/[^/]+\/[^/]+(\/.*)?$/);
  if (previewMatch) {
    return previewMatch[1] || "/";
  }
  const sitesMatch = pathname.match(/^\/sites\/[^/]+(\/.*)?$/);
  if (sitesMatch) {
    return sitesMatch[1] || "/";
  }
  return pathname.startsWith("/") ? pathname : `/${pathname}`;
}

/** 从组件参数、文档属性或路由首段解析当前页面语种代码。 */
function resolveCurrentLocale(fallbackLocale?: string, pageRoute?: string): string {
  const candidate =
    fallbackLocale ||
    document.querySelector<HTMLElement>(".sf-storefront")?.getAttribute("lang") ||
    pageRoute?.split("/").filter(Boolean)[0] ||
    "en";
  return /^[a-z]{2}(?:-[A-Z]{2})?$/.test(candidate) ? candidate : "en";
}

/** 将 DOM 包围盒收敛为可序列化坐标对象。 */
function toBridgeRect(rect: DOMRect): StudioBridgeRect {
  return {
    top: Math.round(rect.top * 10) / 10,
    left: Math.round(rect.left * 10) / 10,
    width: Math.round(Math.max(0, rect.width) * 10) / 10,
    height: Math.round(Math.max(0, rect.height) * 10) / 10,
  };
}

/** 校验并归一化目标层级枚举。 */
function parseTargetKind(raw: string | undefined): StudioTargetKind {
  if (raw === "chrome" || raw === "block" || raw === "subitem") {
    return raw;
  }
  return "block";
}

/** 从带有 data-sf-target 标记的元素提取标准化目标描述符。 */
function extractTargetDescriptor(
  el: HTMLElement,
  pageRoute: string,
  locale: string
): StudioTargetDescriptor | null {
  const targetId = (el.dataset.sfTarget || el.dataset.sfBlockId || "").trim();
  if (!targetId) return null;
  const kind = parseTargetKind(el.dataset.sfTargetKind);
  const targetType = (el.dataset.sfTargetType || el.dataset.sfBlockType || "block").trim();
  const label = (el.dataset.sfTargetLabel || targetType).trim();
  const canonicalKey = (el.dataset.sfCanonicalKey || targetId).trim();
  const parentTargetId = el.dataset.sfTargetParent?.trim() || undefined;
  const slotName = el.dataset.sfSlot?.trim() || undefined;
  const slideId = el.dataset.sfSlideId?.trim() || undefined;
  const slideKey = el.dataset.sfSlideKey?.trim() || undefined;

  const descriptor: StudioTargetDescriptor = {
    kind,
    target_id: targetId,
    canonical_key: canonicalKey,
    target_type: targetType,
    label,
    page_route: pageRoute,
    locale,
  };
  if (parentTargetId) descriptor.parent_target_id = parentTargetId;
  if (slotName) descriptor.slot_name = slotName;
  if (slideId && /^[A-Za-z0-9-]+$/.test(slideId)) descriptor.slide_id = slideId;
  if (slideKey && /^[a-z0-9-]+$/.test(slideKey)) descriptor.slide_key = slideKey;
  return descriptor;
}

/** 查找页面中与给定目标 ID 匹配的 DOM 节点（兼容旧版 data-sf-block-id）。 */
function findTargetElement(targetId: string): HTMLElement | null {
  if (!targetId) return null;
  const escaped = CSS.escape(targetId);
  return (
    document.querySelector<HTMLElement>(`[data-sf-target="${escaped}"]`) ??
    document.querySelector<HTMLElement>(`[data-sf-block-id="${escaped}"]`)
  );
}

/** 从事件落点智能解析有效目标元素：若命中隐藏轮播帧则自动吸附至当前可见帧。 */
function resolveTargetElementFromNode(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  const match = node.closest<HTMLElement>(TARGET_SELECTOR);
  if (!match) return null;
  if (
    match.dataset.sfTargetType === "hero-slide" &&
    !match.classList.contains("is-active")
  ) {
    const activeSlide = match
      .closest(".sf-hero-carousel")
      ?.querySelector<HTMLElement>('[data-sf-target-type="hero-slide"].is-active');
    if (activeSlide) return activeSlide;
  }
  return match;
}

/** 收集目标元素的完整祖先链，返回由外到内排列的 DOM 元素数组（根级 → 当前目标）。 */
function collectAncestorElements(el: HTMLElement): HTMLElement[] {
  const chain: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();
  let cursor: HTMLElement | null = el;

  while (cursor) {
    if (!seen.has(cursor)) {
      seen.add(cursor);
      chain.push(cursor);
    }
    const parentEl: HTMLElement | null =
      cursor.parentElement?.closest<HTMLElement>(TARGET_SELECTOR) ?? null;
    if (parentEl) {
      cursor = parentEl;
      continue;
    }
    const declaredParent = cursor.dataset.sfTargetParent?.trim();
    if (declaredParent) {
      const linked = findTargetElement(declaredParent);
      if (linked && !seen.has(linked)) {
        cursor = linked;
        continue;
      }
    }
    break;
  }

  return chain.reverse();
}

/** 判断目标节点是否支持快捷「换图」入口。 */
function supportsMediaSwap(el: HTMLElement, descriptor: StudioTargetDescriptor): boolean {
  if (MEDIA_SWAP_BLOCK_TYPES.has(descriptor.target_type)) return true;
  if (descriptor.kind === "subitem" && descriptor.target_type === "hero-slide") return true;
  return Boolean(el.querySelector("img"));
}

/** 判断当前按键事件是否源自可输入控件，避免误劫持表单输入。 */
function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** 读取当前页面首个激活的 Hero 轮播单帧 ID。 */
function readActiveSlideId(): string | null {
  const active = document.querySelector<HTMLElement>(
    '[data-sf-target-type="hero-slide"].is-active'
  );
  return active?.dataset.sfSlideId ?? null;
}

/** 仅在可视化设计台鉴权预览 iframe 内挂载的无裁切 Shadow DOM 选区覆盖层与同源通信桥接器。 */
export function StudioPreviewBridge({ pageRoute, locale }: StudioPreviewBridgeProps = {}) {
  useEffect(() => {
    const origin = window.location.origin;
    const resolvedRoute = resolveCurrentPageRoute(pageRoute);
    const resolvedLocale = resolveCurrentLocale(locale, resolvedRoute);

    let mode: StudioPreviewMode = "inspect";
    let animationsPaused = false;
    let hoveredEl: HTMLElement | null = null;
    let selectedEl: HTMLElement | null = null;
    let drillStack: HTMLElement[] = [];
    let rafId: number | null = null;
    let menuOpen = false;
    let menuItems: HTMLButtonElement[] = [];

    const visibleElements = new Set<HTMLElement>();
    const observedByIntersection = new WeakSet<HTMLElement>();

    // 1) 创建独立的 Shadow DOM 浮层宿主（挂载在 document.body 末尾，彻底免受 overflow:hidden 裁切）
    const overlayHost = document.createElement("div");
    overlayHost.setAttribute(OVERLAY_HOST_ATTR, "true");
    document.body.appendChild(overlayHost);

    const shadow = overlayHost.attachShadow({ mode: "open" });
    attachOverlayStyles(shadow);

    const ovRoot = document.createElement("div");
    ovRoot.className = "sf-ov-root";

    const hoverBox = document.createElement("div");
    hoverBox.className = "sf-ov-spot sf-ov-hover";

    const hoverBadge = document.createElement("div");
    hoverBadge.className = "sf-ov-hover-badge";

    const selectedBox = document.createElement("div");
    selectedBox.className = "sf-ov-spot sf-ov-selected";

    const chromeBar = document.createElement("div");
    chromeBar.className = "sf-ov-chrome-bar";

    const breadcrumbsEl = document.createElement("div");
    breadcrumbsEl.className = "sf-ov-breadcrumbs";
    breadcrumbsEl.setAttribute("role", "navigation");
    breadcrumbsEl.setAttribute("aria-label", "选区层级面包屑");

    const actionsEl = document.createElement("div");
    actionsEl.className = "sf-ov-actions";
    actionsEl.setAttribute("role", "toolbar");
    actionsEl.setAttribute("aria-label", "选区快捷操作");

    chromeBar.append(breadcrumbsEl, actionsEl);

    const contextMenuEl = document.createElement("div");
    contextMenuEl.className = "sf-ov-menu";
    contextMenuEl.setAttribute("role", "menu");
    contextMenuEl.setAttribute("aria-label", "祖先模块选择器");

    const insertBelowBar = document.createElement("div");
    insertBelowBar.className = "sf-ov-insert-bar";
    const insertBelowBtn = document.createElement("button");
    insertBelowBtn.type = "button";
    insertBelowBtn.className = "sf-ov-insert-pill";
    insertBelowBtn.textContent = "+ 下方插入模块";
    insertBelowBtn.setAttribute("aria-label", "在当前模块下方插入新模块");
    let insertAnchorDesc: StudioTargetDescriptor | null = null;
    insertBelowBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (insertAnchorDesc) {
        postModularAction("insert-after", insertAnchorDesc);
      }
    });
    insertBelowBar.appendChild(insertBelowBtn);

    ovRoot.append(hoverBox, hoverBadge, selectedBox, chromeBar, insertBelowBar, contextMenuEl);
    shadow.appendChild(ovRoot);

    // 2) 注入动画暂停样式表（按需激活）
    let runtimeStyleEl = document.head.querySelector<HTMLStyleElement>(
      `style[${RUNTIME_STYLE_ATTR}="true"]`
    );
    if (!runtimeStyleEl) {
      runtimeStyleEl = document.createElement("style");
      runtimeStyleEl.setAttribute(RUNTIME_STYLE_ATTR, "true");
      runtimeStyleEl.textContent = RUNTIME_PAUSE_CSS;
      document.head.appendChild(runtimeStyleEl);
    }

    /** 向同源父窗口发送强类型 sf-studio-v2 桥接消息。 */
    const postV2 = (payload: StudioBridgeMessage) => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, origin);
      }
    };

    /** 向同源父窗口发送模块拼接快捷动作（下方插入模块 / 循环切换版式）。 */
    const postModularAction = (
      action: ModularBridgeAction,
      target: StudioTargetDescriptor
    ) => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(
          {
            channel: BRIDGE_CHANNEL,
            type: "sf-studio:modular-action",
            action,
            target,
          },
          origin
        );
      }
    };

    /** 向同源父窗口发送兼容旧版监听器的轻量消息。 */
    const postLegacy = (payload: Record<string, unknown>) => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, origin);
      }
    };

    const getStorefrontRoot = () =>
      document.querySelector<HTMLElement>("[data-sf-inspectable]");

    /** 关闭右键祖先选择菜单。 */
    const closeContextMenu = () => {
      if (!menuOpen) return;
      menuOpen = false;
      menuItems = [];
      contextMenuEl.classList.remove("is-visible");
      contextMenuEl.replaceChildren();
    };

    /** 切换选区动画暂停状态并广播自定义事件通知轮播组件冻结。 */
    const setAnimationsPaused = (paused: boolean) => {
      animationsPaused = paused;
      if (paused) {
        document.documentElement.dataset.sfAnimationsPaused = "true";
      } else {
        delete document.documentElement.dataset.sfAnimationsPaused;
      }
      window.dispatchEvent(
        new CustomEvent("sf-studio:animations-paused", {
          detail: { paused },
        })
      );
      scheduleRender();
    };

    /** 派发 Hero 轮播切帧事件，同时兼容 slideIndex 与 index 字段并在下一帧重同步选框坐标。 */
    const dispatchCarouselSlide = (params: {
      blockId: string;
      canonicalKey?: string;
      slideId?: string;
      slideKey?: string;
      slideIndex?: number;
    }) => {
      window.dispatchEvent(
        new CustomEvent("sf-studio:set-carousel-slide", {
          detail: {
            blockId: params.blockId,
            canonicalKey: params.canonicalKey,
            slideId: params.slideId,
            slideKey: params.slideKey,
            slideIndex: params.slideIndex,
            index: params.slideIndex,
          },
        })
      );
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          scheduleRender();
        });
      });
    };

    /** 将 DOM 节点的选中标记同步到属性上并更新浮层显示。 */
    const syncDomSelectedAttr = (targetId: string | null) => {
      for (const el of document.querySelectorAll<HTMLElement>("[data-sf-selected]")) {
        el.removeAttribute("data-sf-selected");
      }
      if (mode === "inspect" && targetId && selectedEl && selectedEl.isConnected) {
        selectedEl.setAttribute("data-sf-selected", "true");
      }
    };

    /** 重建选中目标的面包屑条与快捷操作按钮。 */
    const rebuildSelectedChrome = () => {
      breadcrumbsEl.replaceChildren();
      actionsEl.replaceChildren();

      if (mode !== "inspect" || !selectedEl || !selectedEl.isConnected) {
        return;
      }

      const currentDesc = extractTargetDescriptor(selectedEl, resolvedRoute, resolvedLocale);
      if (!currentDesc) return;

      const chain = collectAncestorElements(selectedEl);
      chain.forEach((ancestorEl, idx) => {
        const desc = extractTargetDescriptor(ancestorEl, resolvedRoute, resolvedLocale);
        if (!desc) return;
        if (idx > 0) {
          const sep = document.createElement("span");
          sep.className = "sf-ov-sep";
          sep.setAttribute("aria-hidden", "true");
          sep.textContent = "›";
          breadcrumbsEl.appendChild(sep);
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `sf-ov-crumb${ancestorEl === selectedEl ? " is-current" : ""}`;
        btn.title = `${KIND_LABELS[desc.kind]} · ${desc.canonical_key}`;
        if (desc.slot_name) {
          const slotSpan = document.createElement("span");
          slotSpan.className = "sf-ov-slot-tag";
          slotSpan.textContent = SLOT_LABELS[desc.slot_name] ?? desc.slot_name;
          btn.appendChild(slotSpan);
        }
        const labelSpan = document.createElement("span");
        labelSpan.textContent = desc.label;
        btn.appendChild(labelSpan);
        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          selectElement(ancestorEl, true);
        });
        breadcrumbsEl.appendChild(btn);
      });

      const addAction = (
        action: StudioBridgeQuickAction,
        text: string,
        ariaLabel: string,
        primary = false
      ) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `sf-ov-act${primary ? " is-primary" : ""}`;
        btn.textContent = text;
        btn.setAttribute("aria-label", ariaLabel);
        btn.title = ariaLabel;
        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (action === "select-parent") {
            if (chain.length > 1) {
              const parentEl = chain[chain.length - 2];
              if (parentEl && selectedEl) {
                drillStack.push(selectedEl);
                selectElement(parentEl, true);
              }
            }
            return;
          }
          postV2({
            channel: BRIDGE_CHANNEL,
            type: "sf-studio:quick-action",
            action,
            target: currentDesc,
          });
        });
        actionsEl.appendChild(btn);
      };

      addAction("ai-edit", "AI 改版", "AI 局部改版当前选区", true);

      if (currentDesc.kind === "block" && !currentDesc.parent_target_id) {
        const cycleBtn = document.createElement("button");
        cycleBtn.type = "button";
        cycleBtn.className = "sf-ov-act";
        cycleBtn.textContent = "换版式";
        cycleBtn.setAttribute("aria-label", "循环切换当前模块版式变体");
        cycleBtn.title = "循环切换当前模块版式变体";
        cycleBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          postModularAction("cycle-variant", currentDesc);
        });
        actionsEl.appendChild(cycleBtn);

        const insertBtn = document.createElement("button");
        insertBtn.type = "button";
        insertBtn.className = "sf-ov-act";
        insertBtn.textContent = "+ 下方插入";
        insertBtn.setAttribute("aria-label", "在此模块下方插入新模块");
        insertBtn.title = "在此模块下方插入新模块";
        insertBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          postModularAction("insert-after", currentDesc);
        });
        actionsEl.appendChild(insertBtn);
      }

      if (supportsMediaSwap(selectedEl, currentDesc)) {
        addAction("swap-media", "换图", "从已核验图库更换图片");
      }

      if (
        (currentDesc.kind === "block" && !currentDesc.parent_target_id) ||
        (currentDesc.kind === "subitem" && currentDesc.target_type === "hero-slide")
      ) {
        addAction("move-up", "↑", "上移");
        addAction("move-down", "↓", "下移");
      }

      if (
        currentDesc.kind === "block" ||
        (currentDesc.kind === "subitem" && currentDesc.target_type === "hero-slide") ||
        currentDesc.target_id === "chrome:utility-banner" ||
        currentDesc.target_id === "chrome:footer-cta"
      ) {
        addAction("toggle-hide", "隐藏", "切换显隐状态");
      }

      if (chain.length > 1) {
        addAction("select-parent", "选父级", "向上选中父级容器 (↑)");
      }
    };

    /** 更新 ResizeObserver 仅关注当前文档与悬停/选中元素，减少重排开销。 */
    const syncResizeTargets = () => {
      resizeObserver.disconnect();
      resizeObserver.observe(document.documentElement);
      if (selectedEl && selectedEl.isConnected) {
        resizeObserver.observe(selectedEl);
      }
      if (hoveredEl && hoveredEl.isConnected && hoveredEl !== selectedEl) {
        resizeObserver.observe(hoveredEl);
      }
    };

    /** 绘制单帧浮层几何坐标（经 rAF 合帧，零布局抖动）。 */
    const renderOverlay = () => {
      rafId = null;

      if (mode !== "inspect") {
        hoverBox.classList.remove("is-visible");
        hoverBadge.classList.remove("is-visible");
        selectedBox.classList.remove("is-visible");
        chromeBar.classList.remove("is-visible");
        insertBelowBar.classList.remove("is-visible");
        insertAnchorDesc = null;
        closeContextMenu();
        return;
      }

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let bottomAnchorEl: HTMLElement | null = null;
      let bottomAnchorDesc: StudioTargetDescriptor | null = null;

      // Hover Spot
      if (
        hoveredEl &&
        hoveredEl.isConnected &&
        hoveredEl !== selectedEl
      ) {
        const rect = hoveredEl.getBoundingClientRect();
        const visible =
          rect.width > 0 &&
          rect.height > 0 &&
          rect.bottom > 0 &&
          rect.top < vh &&
          rect.right > 0 &&
          rect.left < vw;
        if (visible) {
          hoverBox.style.top = `${rect.top}px`;
          hoverBox.style.left = `${rect.left}px`;
          hoverBox.style.width = `${rect.width}px`;
          hoverBox.style.height = `${rect.height}px`;
          hoverBox.classList.add("is-visible");

          const desc = extractTargetDescriptor(hoveredEl, resolvedRoute, resolvedLocale);
          if (desc) {
            hoverBadge.replaceChildren();
            const kindSpan = document.createElement("span");
            kindSpan.className = "sf-ov-hover-kind";
            kindSpan.textContent = KIND_LABELS[desc.kind];
            const textSpan = document.createElement("span");
            textSpan.textContent = `· ${desc.label}`;
            hoverBadge.append(kindSpan, textSpan);

            if (desc.kind === "block" && !desc.parent_target_id) {
              bottomAnchorEl = hoveredEl;
              bottomAnchorDesc = desc;

              const hoverCycleBtn = document.createElement("button");
              hoverCycleBtn.type = "button";
              hoverCycleBtn.className = "sf-ov-hover-btn";
              hoverCycleBtn.textContent = "换版式";
              hoverCycleBtn.title = "一键切换版式变体";
              hoverCycleBtn.addEventListener("click", (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (hoveredEl) selectElement(hoveredEl, true);
                postModularAction("cycle-variant", desc);
              });

              const hoverInsertBtn = document.createElement("button");
              hoverInsertBtn.type = "button";
              hoverInsertBtn.className = "sf-ov-hover-btn";
              hoverInsertBtn.textContent = "+ 插入";
              hoverInsertBtn.title = "在此模块下方插入新模块";
              hoverInsertBtn.addEventListener("click", (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                if (hoveredEl) selectElement(hoveredEl, true);
                postModularAction("insert-after", desc);
              });

              hoverBadge.append(hoverCycleBtn, hoverInsertBtn);
            }

            const badgeTop = rect.top < 32 ? Math.min(vh - 28, Math.max(4, rect.top + 6)) : rect.top - 28;
            const badgeLeft = Math.max(8, Math.min(vw - 260, rect.left));
            hoverBadge.style.top = `${badgeTop}px`;
            hoverBadge.style.left = `${badgeLeft}px`;
            hoverBadge.classList.add("is-visible");
          } else {
            hoverBadge.classList.remove("is-visible");
          }
        } else {
          hoverBox.classList.remove("is-visible");
          hoverBadge.classList.remove("is-visible");
        }
      } else {
        hoverBox.classList.remove("is-visible");
        hoverBadge.classList.remove("is-visible");
      }

      // Selected Spot
      if (selectedEl && selectedEl.isConnected) {
        const rect = selectedEl.getBoundingClientRect();
        const visible =
          rect.width > 0 &&
          rect.height > 0 &&
          rect.bottom > 0 &&
          rect.top < vh &&
          rect.right > 0 &&
          rect.left < vw;
        if (visible) {
          selectedBox.style.top = `${rect.top}px`;
          selectedBox.style.left = `${rect.left}px`;
          selectedBox.style.width = `${rect.width}px`;
          selectedBox.style.height = `${rect.height}px`;
          selectedBox.classList.add("is-visible");

          const selectedDesc = extractTargetDescriptor(selectedEl, resolvedRoute, resolvedLocale);
          if (!bottomAnchorEl && selectedDesc?.kind === "block" && !selectedDesc.parent_target_id) {
            bottomAnchorEl = selectedEl;
            bottomAnchorDesc = selectedDesc;
          }

          chromeBar.classList.add("is-visible");
          const barRect = chromeBar.getBoundingClientRect();
          const barHeight = Math.max(30, barRect.height || 30);
          const barWidth = Math.max(120, barRect.width || 240);

          // 当 rect.top < 40 时自动翻转至选框内部顶部或选框下方，避免被视口顶边裁切
          let topPos: number;
          if (rect.top >= 40) {
            topPos = rect.top - barHeight - 6;
          } else if (rect.height >= barHeight + 24) {
            topPos = Math.max(6, rect.top + 6);
          } else {
            topPos = Math.min(vh - barHeight - 6, rect.bottom + 6);
          }
          const clampedLeft = Math.max(8, Math.min(vw - barWidth - 8, rect.left));
          chromeBar.style.top = `${Math.max(4, topPos)}px`;
          chromeBar.style.left = `${clampedLeft}px`;
        } else {
          selectedBox.classList.remove("is-visible");
          chromeBar.classList.remove("is-visible");
        }
      } else {
        selectedBox.classList.remove("is-visible");
        chromeBar.classList.remove("is-visible");
      }

      // Bottom "+ 下方插入模块" trigger bar for hovered or selected top-level block
      if (bottomAnchorEl && bottomAnchorDesc) {
        const anchorRect = bottomAnchorEl.getBoundingClientRect();
        const bottomInView = anchorRect.bottom > 24 && anchorRect.bottom <= vh + 12 && anchorRect.width > 120;
        if (bottomInView) {
          insertAnchorDesc = bottomAnchorDesc;
          insertBelowBar.style.left = `${Math.max(4, anchorRect.left)}px`;
          insertBelowBar.style.width = `${Math.min(vw - 8, anchorRect.width)}px`;
          insertBelowBar.style.top = `${Math.min(vh - 28, Math.max(8, anchorRect.bottom - 12))}px`;
          insertBelowBar.classList.add("is-visible");
        } else {
          insertAnchorDesc = null;
          insertBelowBar.classList.remove("is-visible");
        }
      } else {
        insertAnchorDesc = null;
        insertBelowBar.classList.remove("is-visible");
      }
    };

    /** 合并同一帧内多次几何刷新请求。 */
    const scheduleRender = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(renderOverlay);
    };

    /** 选中指定元素并向父窗口同步选区描述符与祖先链。 */
    const selectElement = (el: HTMLElement | null, notifyParent: boolean) => {
      selectedEl = el;
      closeContextMenu();
      const desc = el ? extractTargetDescriptor(el, resolvedRoute, resolvedLocale) : null;
      syncDomSelectedAttr(desc?.target_id ?? null);
      rebuildSelectedChrome();
      syncResizeTargets();
      scheduleRender();

      if (!notifyParent) return;

      const ancestors = el
        ? collectAncestorElements(el)
            .map((node) => extractTargetDescriptor(node, resolvedRoute, resolvedLocale))
            .filter((item): item is StudioTargetDescriptor => item !== null)
        : [];
      const rect = el ? toBridgeRect(el.getBoundingClientRect()) : undefined;

      postV2({
        channel: BRIDGE_CHANNEL,
        type: "sf-studio:select",
        target: desc,
        ancestors,
        rect,
        activeSlideId: readActiveSlideId(),
      });
      postLegacy({
        type: "sf-studio-select",
        blockId: desc?.kind === "block" ? desc.target_id : desc?.parent_target_id ?? desc?.target_id ?? "",
        blockType: desc?.target_type ?? "",
      });
    };

    /** 打开 Shadow DOM 极简右键祖先树上下文菜单。 */
    const openContextMenu = (clientX: number, clientY: number, hitEl: HTMLElement) => {
      closeContextMenu();
      const chain = collectAncestorElements(hitEl).reverse(); // 由内到外，最内层最靠前
      if (chain.length === 0) return;

      const title = document.createElement("div");
      title.className = "sf-ov-menu-title";
      title.textContent = "选择模块层级";
      contextMenuEl.appendChild(title);

      const items: HTMLButtonElement[] = [];

      for (const ancestorEl of chain) {
        const desc = extractTargetDescriptor(ancestorEl, resolvedRoute, resolvedLocale);
        if (!desc) continue;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("role", "menuitem");
        btn.className = `sf-ov-menu-item${ancestorEl === selectedEl ? " is-active" : ""}`;

        const labelSpan = document.createElement("span");
        labelSpan.textContent =
          (ancestorEl === selectedEl ? "✓ " : "") +
          (desc.slot_name ? `[${SLOT_LABELS[desc.slot_name] ?? desc.slot_name}] ` : "") +
          desc.label;
        const kindSpan = document.createElement("span");
        kindSpan.className = "sf-ov-menu-kind";
        kindSpan.textContent = KIND_LABELS[desc.kind];
        btn.append(labelSpan, kindSpan);

        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          drillStack = [];
          selectElement(ancestorEl, true);
        });
        contextMenuEl.appendChild(btn);
        items.push(btn);
      }

      const hitDesc = extractTargetDescriptor(hitEl, resolvedRoute, resolvedLocale);
      if (hitDesc) {
        const sep = document.createElement("hr");
        sep.className = "sf-ov-menu-sep";
        sep.setAttribute("aria-hidden", "true");
        contextMenuEl.appendChild(sep);

        const aiBtn = document.createElement("button");
        aiBtn.type = "button";
        aiBtn.setAttribute("role", "menuitem");
        aiBtn.className = "sf-ov-menu-item";
        aiBtn.textContent = "AI 局部改版该模块";
        aiBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          selectElement(hitEl, true);
          postV2({
            channel: BRIDGE_CHANNEL,
            type: "sf-studio:quick-action",
            action: "ai-edit",
            target: hitDesc,
          });
        });
        contextMenuEl.appendChild(aiBtn);
        items.push(aiBtn);

        if (hitDesc.kind === "block" && !hitDesc.parent_target_id) {
          const cycleVariantItem = document.createElement("button");
          cycleVariantItem.type = "button";
          cycleVariantItem.setAttribute("role", "menuitem");
          cycleVariantItem.className = "sf-ov-menu-item";
          cycleVariantItem.textContent = "循环切换版式变体";
          cycleVariantItem.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            selectElement(hitEl, true);
            postModularAction("cycle-variant", hitDesc);
          });
          contextMenuEl.appendChild(cycleVariantItem);
          items.push(cycleVariantItem);

          const insertBelowItem = document.createElement("button");
          insertBelowItem.type = "button";
          insertBelowItem.setAttribute("role", "menuitem");
          insertBelowItem.className = "sf-ov-menu-item";
          insertBelowItem.textContent = "+ 在下方插入模块";
          insertBelowItem.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            selectElement(hitEl, true);
            postModularAction("insert-after", hitDesc);
          });
          contextMenuEl.appendChild(insertBelowItem);
          items.push(insertBelowItem);
        }

        if (selectedEl) {
          const clearBtn = document.createElement("button");
          clearBtn.type = "button";
          clearBtn.setAttribute("role", "menuitem");
          clearBtn.className = "sf-ov-menu-item";
          clearBtn.textContent = "取消当前选区 (Esc)";
          clearBtn.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            drillStack = [];
            selectElement(null, true);
          });
          contextMenuEl.appendChild(clearBtn);
          items.push(clearBtn);
        }
      }

      contextMenuEl.classList.add("is-visible");
      const menuRect = contextMenuEl.getBoundingClientRect();
      const left = Math.max(8, Math.min(window.innerWidth - menuRect.width - 8, clientX));
      const top = Math.max(8, Math.min(window.innerHeight - menuRect.height - 8, clientY));
      contextMenuEl.style.left = `${left}px`;
      contextMenuEl.style.top = `${top}px`;

      menuOpen = true;
      menuItems = items;
      items[0]?.focus({ preventScroll: true });
    };

    /** 切换选区编辑与真实交互模式。 */
    const applyMode = (nextMode: StudioPreviewMode) => {
      mode = nextMode;
      const root = getStorefrontRoot();
      if (root) {
        root.setAttribute("data-sf-inspectable", nextMode === "inspect" ? "true" : "false");
        root.setAttribute("data-sf-studio-mode", nextMode);
      }
      if (nextMode !== "inspect") {
        hoveredEl = null;
        closeContextMenu();
      }
      syncDomSelectedAttr(
        nextMode === "inspect" && selectedEl
          ? selectedEl.dataset.sfTarget ?? selectedEl.dataset.sfBlockId ?? null
          : null
      );
      rebuildSelectedChrome();
      scheduleRender();
    };

    /** 扫描并让 IntersectionObserver 追踪页面内全部可选目标。 */
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          if (entry.isIntersecting) visibleElements.add(el);
          else visibleElements.delete(el);
        }
        scheduleRender();
      },
      { rootMargin: "120px 0px" }
    );

    const resizeObserver = new ResizeObserver(() => {
      scheduleRender();
    });

    const observeAllTargets = () => {
      for (const el of document.querySelectorAll<HTMLElement>(TARGET_SELECTOR)) {
        if (!observedByIntersection.has(el)) {
          observedByIntersection.add(el);
          intersectionObserver.observe(el);
        }
      }
    };

    const mutationObserver = new MutationObserver((mutations) => {
      let relevant = false;
      for (const m of mutations) {
        if (m.target === overlayHost || overlayHost.contains(m.target)) continue;
        relevant = true;
        break;
      }
      if (!relevant) return;
      observeAllTargets();

      // 若当前选中的 Hero 单帧被切走且同轮播已激活新帧，保持选框聚焦到可见激活帧
      if (
        mode === "inspect" &&
        selectedEl &&
        selectedEl.dataset.sfTargetType === "hero-slide" &&
        !selectedEl.classList.contains("is-active")
      ) {
        const activeSlide = selectedEl
          .closest(".sf-hero-carousel")
          ?.querySelector<HTMLElement>('[data-sf-target-type="hero-slide"].is-active');
        if (activeSlide && activeSlide !== selectedEl) {
          selectElement(activeSlide, true);
          return;
        }
      }

      if (selectedEl && !selectedEl.isConnected) {
        selectedEl = null;
        rebuildSelectedChrome();
      }
      scheduleRender();
    });

    /** 收集当前页面全部可选目标摘要，供设计台 ready 握手校验。 */
    const collectVisibleTargets = (): StudioBridgeVisibleTarget[] => {
      const list: StudioBridgeVisibleTarget[] = [];
      for (const el of document.querySelectorAll<HTMLElement>(TARGET_SELECTOR)) {
        const desc = extractTargetDescriptor(el, resolvedRoute, resolvedLocale);
        if (!desc) continue;
        list.push({
          targetId: desc.target_id,
          canonicalKey: desc.canonical_key,
          kind: desc.kind,
          targetType: desc.target_type,
          label: desc.label,
          ...(desc.parent_target_id ? { parentTargetId: desc.parent_target_id } : {}),
          ...(desc.slot_name ? { slotName: desc.slot_name } : {}),
          ...(desc.slide_id ? { slideId: desc.slide_id } : {}),
          ...(desc.slide_key ? { slideKey: desc.slide_key } : {}),
        });
        if (list.length >= 200) break;
      }
      return list;
    };

    /** 处理鼠标移动更新悬停选框（放行交互控件与浮层自身）。 */
    const handlePointerMove = (event: PointerEvent) => {
      if (mode !== "inspect" || menuOpen) return;
      const target = event.target as Element | null;
      if (!target || overlayHost.contains(target)) return;
      if (target.closest(INTERACTIVE_CONTROL_SELECTOR)) {
        if (hoveredEl !== null) {
          hoveredEl = null;
          syncResizeTargets();
          scheduleRender();
        }
        return;
      }
      const next = resolveTargetElementFromNode(target);
      if (next !== hoveredEl) {
        hoveredEl = next;
        syncResizeTargets();
        scheduleRender();
      }
    };

    const handlePointerLeave = () => {
      if (hoveredEl !== null) {
        hoveredEl = null;
        syncResizeTargets();
        scheduleRender();
      }
    };

    /** 处理页面点击选区：对标注 data-sf-interactive-control="true" 的轮播箭头/圆点放行真实交互。 */
    const handleClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (target && overlayHost.contains(target)) {
        return;
      }
      if (menuOpen) {
        closeContextMenu();
      }
      if (mode !== "inspect") return;
      if (target?.closest(INTERACTIVE_CONTROL_SELECTOR)) {
        return;
      }
      const hit = resolveTargetElementFromNode(target);
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      drillStack = [];
      selectElement(hit, true);
    };

    /** 处理 inspect 模式下的右键上下文祖先选择菜单。 */
    const handleContextMenu = (event: MouseEvent) => {
      if (mode !== "inspect") return;
      const target = event.target as Element | null;
      if (!target || overlayHost.contains(target)) return;
      if (target.closest(INTERACTIVE_CONTROL_SELECTOR)) return;
      const hit = resolveTargetElementFromNode(target);
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      openContextMenu(event.clientX, event.clientY, hit);
    };

    /** 处理键盘快捷键：ArrowUp/Alt+Up 选父级，ArrowDown/Alt+Down 下钻子级，Escape 取消选区或关菜单。 */
    const handleKeyDown = (event: KeyboardEvent) => {
      if (mode !== "inspect") return;

      if (menuOpen) {
        if (event.key === "Escape") {
          event.preventDefault();
          closeContextMenu();
          return;
        }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && menuItems.length > 0) {
          event.preventDefault();
          const active = shadow.activeElement as HTMLButtonElement | null;
          const idx = active ? menuItems.indexOf(active) : -1;
          let nextIdx = 0;
          if (event.key === "Home") nextIdx = 0;
          else if (event.key === "End") nextIdx = menuItems.length - 1;
          else if (event.key === "ArrowDown") nextIdx = (idx + 1) % menuItems.length;
          else nextIdx = (idx - 1 + menuItems.length) % menuItems.length;
          menuItems[nextIdx]?.focus({ preventScroll: true });
        }
        return;
      }

      if (isEditableEventTarget(event.target)) return;

      if (event.key === "Escape" && selectedEl) {
        event.preventDefault();
        drillStack = [];
        selectElement(null, true);
        return;
      }

      if (event.key === "ArrowUp" && selectedEl) {
        const chain = collectAncestorElements(selectedEl);
        if (chain.length > 1) {
          event.preventDefault();
          drillStack.push(selectedEl);
          selectElement(chain[chain.length - 2], true);
        }
        return;
      }

      if (event.key === "ArrowDown" && selectedEl) {
        while (drillStack.length > 0) {
          const popped = drillStack.pop();
          if (popped && popped.isConnected && popped !== selectedEl) {
            event.preventDefault();
            selectElement(popped, true);
            return;
          }
        }
        // 未记录下钻栈时自动探查当前容器内的首个子目标（优先当前激活轮播帧）
        const activeSlide = selectedEl.querySelector<HTMLElement>(
          '[data-sf-target-type="hero-slide"].is-active'
        );
        const firstChild =
          activeSlide ??
          Array.from(selectedEl.querySelectorAll<HTMLElement>(TARGET_SELECTOR)).find(
            (node) => node !== selectedEl
          ) ??
          null;
        if (firstChild) {
          event.preventDefault();
          selectElement(firstChild, true);
        }
      }
    };

    const handleScrollOrResize = () => {
      if (menuOpen) closeContextMenu();
      scheduleRender();
    };

    /** 响应父窗口传入的 sf-studio-v2 与兼容旧版控制指令。 */
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== window.parent) return;
      const data = event.data as LegacyInboundMessage | null;
      if (!data || typeof data.type !== "string") return;

      // 1) 模式切换（v2 + legacy）
      if (
        (data.type === "sf-studio:set-mode" || data.type === "sf-studio:mode") &&
        (data.mode === "inspect" || data.mode === "interact")
      ) {
        applyMode(data.mode);
        return;
      }

      // 2) 暂停/恢复动画（同步通知 HeroCarouselClient）
      if (data.type === "sf-studio:set-animations-paused" && typeof data.paused === "boolean") {
        setAnimationsPaused(data.paused);
        return;
      }

      // 3) 切换轮播单帧
      if (data.type === "sf-studio:set-carousel-slide" && typeof data.blockId === "string") {
        const blockEl = findTargetElement(data.blockId);
        dispatchCarouselSlide({
          blockId: data.blockId,
          canonicalKey: blockEl?.dataset.sfCanonicalKey,
          slideId: typeof data.slideId === "string" ? data.slideId : undefined,
          slideKey: typeof data.slideKey === "string" ? data.slideKey : undefined,
          slideIndex: typeof data.slideIndex === "number" ? data.slideIndex : undefined,
        });
        return;
      }

      // 4) 高亮目标（v2 + legacy）
      if (data.type === "sf-studio:highlight" || data.type === "sf-studio-highlight") {
        const rawId =
          data.type === "sf-studio:highlight"
            ? data.targetId
            : data.blockId;
        const targetId = typeof rawId === "string" && rawId.trim() ? rawId.trim() : null;
        if (!targetId) {
          drillStack = [];
          selectElement(null, false);
          return;
        }
        const el = findTargetElement(targetId);
        if (!el) return;

        // 若高亮的是非当前激活 Hero 轮播帧，先自动切帧使该帧进入可见态
        if (el.dataset.sfTargetType === "hero-slide" && !el.classList.contains("is-active")) {
          const parentBlockId = el.dataset.sfTargetParent ?? "";
          const slideIdxRaw = el.dataset.sfSlideIndex;
          const slideIndex =
            slideIdxRaw !== undefined && Number.isFinite(Number(slideIdxRaw))
              ? Number(slideIdxRaw)
              : undefined;
          dispatchCarouselSlide({
            blockId: parentBlockId,
            slideId: el.dataset.sfSlideId,
            slideKey: el.dataset.sfSlideKey,
            slideIndex,
          });
        }

        drillStack = [];
        selectElement(el, false);
        if (data.scroll !== false) {
          el.scrollIntoView({
            behavior: animationsPaused ? "auto" : "smooth",
            block: "center",
          });
          requestAnimationFrame(() => scheduleRender());
        }
        return;
      }

      // 5) 采集目标区计算令牌与精简 DOM 摘要
      if (data.type === "sf-studio:request-capture" && typeof data.targetId === "string") {
        const el = findTargetElement(data.targetId);
        if (!el) return;
        const cs = window.getComputedStyle(el);
        const computedTokens: Record<string, string> = {
          color: cs.color.slice(0, 240),
          backgroundColor: cs.backgroundColor.slice(0, 240),
          fontFamily: cs.fontFamily.slice(0, 240),
          fontSize: cs.fontSize.slice(0, 240),
          paddingTop: cs.paddingTop.slice(0, 240),
          paddingBottom: cs.paddingBottom.slice(0, 240),
        };
        const domSnippet = el.outerHTML.slice(0, 3500);
        postV2({
          channel: BRIDGE_CHANNEL,
          requestId: data.requestId,
          type: "sf-studio:capture-result",
          targetId: data.targetId,
          rect: toBridgeRect(el.getBoundingClientRect()),
          computedTokens,
          domSnippet,
        });
        return;
      }

      // 6) 刷新预览页
      if (data.type === "sf-studio:refresh") {
        if (typeof data.previewUrl === "string" && data.previewUrl.startsWith("/")) {
          window.location.assign(data.previewUrl);
        } else {
          window.location.reload();
        }
      }
    };

    const handlePopState = () => {
      const nextRoute = resolveCurrentPageRoute();
      const nextLocale = resolveCurrentLocale(undefined, nextRoute);
      postV2({
        channel: BRIDGE_CHANNEL,
        type: "sf-studio:route-changed",
        route: nextRoute,
        locale: nextLocale,
      });
    };

    applyMode("inspect");
    observeAllTargets();
    resizeObserver.observe(document.documentElement);
    mutationObserver.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "style", "data-sf-target", "aria-hidden", "data-variant", "data-tone"],
    });

    document.addEventListener("pointermove", handlePointerMove, true);
    document.addEventListener("pointerleave", handlePointerLeave, true);
    document.addEventListener("click", handleClick, true);
    document.addEventListener("contextmenu", handleContextMenu, true);
    document.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("scroll", handleScrollOrResize, { passive: true, capture: true });
    window.addEventListener("resize", handleScrollOrResize, { passive: true });
    window.addEventListener("message", handleMessage);
    window.addEventListener("popstate", handlePopState);

    const visibleTargets = collectVisibleTargets();
    postV2({
      channel: BRIDGE_CHANNEL,
      type: "sf-studio:ready",
      capabilities: [
        "shadow-overlay",
        "pause-animations",
        "carousel-slide",
        "quick-actions",
        "modular-actions",
        "context-menu",
        "capture",
      ],
      targetsCount: visibleTargets.length,
      route: resolvedRoute,
      locale: resolvedLocale,
      activeSlideId: readActiveSlideId(),
      visibleTargets,
    });
    postLegacy({ type: "sf-studio-ready" });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      intersectionObserver.disconnect();
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      document.removeEventListener("pointermove", handlePointerMove, true);
      document.removeEventListener("pointerleave", handlePointerLeave, true);
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("contextmenu", handleContextMenu, true);
      document.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
      window.removeEventListener("message", handleMessage);
      window.removeEventListener("popstate", handlePopState);
      delete document.documentElement.dataset.sfAnimationsPaused;
      overlayHost.remove();
      if (runtimeStyleEl?.isConnected) {
        runtimeStyleEl.remove();
      }
    };
  }, [pageRoute, locale]);

  return null;
}
