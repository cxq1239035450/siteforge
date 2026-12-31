"use client";

import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type { TextAreaRef } from "antd/es/input/TextArea";
import {
  STUDIO_BRIDGE_CHANNEL,
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  type BlockContentOverride,
  type BlockPresentation,
  type ChromeOverrides,
  type DesignStudioBlockItem,
  type DesignStudioPageSummary,
  type DesignTokens,
  type HeroSlideOverride,
  type StudioBridgeMessage,
  type StudioBridgeQuickAction,
  type StudioTargetDescriptor,
  type ThemeOverrides,
} from "@siteforge/contracts";
import {
  PREVIEW_HOT_PATCH_CHANNEL,
  type PreviewHotPatchOutboundMessage,
} from "../../../components/PreviewHotPatchBridge";
import { previewStudioDraft } from "../studio-preview";
import type { ExtendedDesignStudioState, MediaPickerTarget } from "./studio-constants";
import {
  buildBlockDescriptor,
  buildChromeDescriptor,
  buildPreviewHotPatchFromDraft,
} from "./studio-helpers";

interface UseStudioPreviewSyncArgs {
  iframeRef: MutableRefObject<HTMLIFrameElement | null>;
  stageRef: MutableRefObject<HTMLDivElement | null>;
  aiInputRef: MutableRefObject<TextAreaRef | null>;
  studio: ExtendedDesignStudioState | null;
  activePage: DesignStudioPageSummary | null;
  activeLocale: string;
  viewport: "desktop" | "tablet" | "mobile";
  previewMode: "inspect" | "interact";
  animationsPaused: boolean;
  stageZoom: "fit" | "75" | "100";
  stageFullscreen: boolean;
  setStageFullscreen: Dispatch<SetStateAction<boolean>>;
  selectedTarget: StudioTargetDescriptor | null;
  setSelectedTarget: Dispatch<SetStateAction<StudioTargetDescriptor | null>>;
  setSelectedAncestors: Dispatch<SetStateAction<StudioTargetDescriptor[]>>;
  setInspectorTab: Dispatch<SetStateAction<string>>;
  setExpandedBlockIds: Dispatch<SetStateAction<Record<string, boolean>>>;
  setLastHotPatchMs: Dispatch<SetStateAction<number | null>>;
  tokens: DesignTokens | null;
  overrides: ThemeOverrides;
  orderedAllBlocks: DesignStudioBlockItem[];
  topLevelBlocks: DesignStudioBlockItem[];
  blockById: Map<string, DesignStudioBlockItem>;
  blockVariants: Record<string, BlockPresentation>;
  blockOverrides: Record<string, BlockContentOverride>;
  chromeOverrides: ChromeOverrides;
  hiddenBlocks: string[];
  dirty: boolean;
  postToPreview: (payload: StudioBridgeMessage) => void;
  buildAncestorsForTarget: (target: StudioTargetDescriptor) => StudioTargetDescriptor[];
  selectAndHighlightTarget: (
    target: StudioTargetDescriptor | null,
    options?: { ancestors?: StudioTargetDescriptor[]; slideIndex?: number; scroll?: boolean }
  ) => void;
  handleRouteChange: (nextRoute: string) => void;
  openMediaPicker: (target: MediaPickerTarget) => void;
  openModularPicker: (insertAfterBlockType?: string, insertHint?: string) => void;
  moveBlockOrder: (from: number, to: number) => void;
  handleCycleBlockVariant: (targetBlock: DesignStudioBlockItem) => void;
  toggleBlockHidden: (blockId: string, hide: boolean) => void;
  updateChromeOverride: (updater: (current: ChromeOverrides) => ChromeOverrides) => void;
  updateHeroSlideOverride: (
    heroBlockId: string,
    heroCanonicalKey: string,
    slideKey: string,
    updater: (current: HeroSlideOverride) => HeroSlideOverride
  ) => void;
  onNotify: (type: "success" | "warning" | "info" | "error", content: string) => void;
}

/** 协调预览画布通信：处理同源 iframe 选区/快捷工具消息、`<50ms` postMessage 热更新、视口缩放与横向溢出监测。 */
export function useStudioPreviewSync({
  iframeRef,
  stageRef,
  aiInputRef,
  studio,
  activePage,
  activeLocale,
  viewport,
  previewMode,
  animationsPaused,
  stageZoom,
  stageFullscreen,
  setStageFullscreen,
  selectedTarget,
  setSelectedTarget,
  setSelectedAncestors,
  setInspectorTab,
  setExpandedBlockIds,
  setLastHotPatchMs,
  tokens,
  overrides,
  orderedAllBlocks,
  topLevelBlocks,
  blockById,
  blockVariants,
  blockOverrides,
  chromeOverrides,
  hiddenBlocks,
  dirty,
  postToPreview,
  buildAncestorsForTarget,
  selectAndHighlightTarget,
  handleRouteChange,
  openMediaPicker,
  openModularPicker,
  moveBlockOrder,
  handleCycleBlockVariant,
  toggleBlockHidden,
  updateChromeOverride,
  updateHeroSlideOverride,
  onNotify,
}: UseStudioPreviewSyncArgs) {
  const [stageSize, setStageSize] = useState({ width: 820, height: 640 });
  const [frameReady, setFrameReady] = useState(0);
  const [overflow, setOverflow] = useState(0);

  /** 响应预览画布悬浮工具条发回的快捷编辑操作（AI 改版、换图、上移下移、隐藏/显示、选父级）。 */
  const handleQuickAction = useCallback(
    (action: StudioBridgeQuickAction, target: StudioTargetDescriptor) => {
      selectAndHighlightTarget(target, { scroll: false });
      if (action === "ai-edit") {
        setInspectorTab("block");
        if (studio?.can_manage) window.setTimeout(() => aiInputRef.current?.focus(), 60);
        else onNotify("info", "当前为只读预览账号，无法发起 AI 局部改版");
        return;
      }
      if (action === "swap-media") {
        setInspectorTab("block");
        if (
          target.kind === "subitem" &&
          target.target_type === "hero-slide" &&
          target.parent_target_id
        ) {
          const parentBlock = blockById.get(target.parent_target_id);
          const parentCanonical =
            parentBlock?.canonical_key ??
            deriveCanonicalBlockKey(target.parent_target_id, activeLocale);
          const slideKey =
            target.slide_key ??
            (target.slide_id ? deriveCanonicalSlideKey(target.slide_id, activeLocale) : undefined);
          if (slideKey) {
            openMediaPicker({
              kind: "slide",
              blockId: target.parent_target_id,
              canonicalKey: parentCanonical,
              slideKey,
              label: `${parentBlock?.heading || "首屏轮播"} · ${target.label}`,
            });
          }
          return;
        }
        if (target.kind === "block") {
          openMediaPicker({
            kind: "block",
            blockId: target.target_id,
            canonicalKey: target.canonical_key,
            label: target.label,
          });
        }
        return;
      }
      if (action === "select-parent") {
        if (target.parent_target_id && activePage) {
          const parentBlock = blockById.get(target.parent_target_id);
          if (parentBlock) {
            selectAndHighlightTarget(
              buildBlockDescriptor(parentBlock, activePage.route, activePage.locale)
            );
          } else if (target.parent_target_id.startsWith("chrome:")) {
            selectAndHighlightTarget(
              buildChromeDescriptor(target.parent_target_id, activePage.route, activePage.locale)
            );
          }
        }
        return;
      }
      if (!studio?.can_manage) {
        onNotify("info", "当前为只读预览账号，不可修改页面配置");
        return;
      }
      if (action === "move-up" || action === "move-down") {
        if (target.kind === "block") {
          const idx = topLevelBlocks.findIndex((b) => b.block_id === target.target_id);
          if (idx >= 0) moveBlockOrder(idx, action === "move-up" ? idx - 1 : idx + 1);
        } else if (
          target.kind === "subitem" &&
          target.target_type === "hero-slide" &&
          target.parent_target_id
        ) {
          const parentBlock = blockById.get(target.parent_target_id);
          const subitem = parentBlock?.subitems?.find((s) => s.subitem_id === target.target_id);
          const slideKey = target.slide_key ?? subitem?.slide_key;
          if (parentBlock && slideKey) {
            const parentCanonical =
              parentBlock.canonical_key ??
              deriveCanonicalBlockKey(parentBlock.block_id, activeLocale);
            const curOrder = subitem?.order ?? 0;
            updateHeroSlideOverride(parentBlock.block_id, parentCanonical, slideKey, (cur) => ({
              ...cur,
              order: Math.max(0, Math.min(10, action === "move-up" ? curOrder - 1 : curOrder + 1)),
            }));
          }
        }
        return;
      }
      if (action === "toggle-hide") {
        if (target.kind === "block") {
          const block = blockById.get(target.target_id);
          if (block?.locked) {
            onNotify("warning", "该核心事实/转化区块已锁定，禁止隐藏");
            return;
          }
          const scopedTypeKey = activePage ? `${activePage.page_type}:${target.target_type}` : "";
          const currentlyHidden =
            hiddenBlocks.includes(target.target_id) ||
            hiddenBlocks.includes(target.canonical_key) ||
            (scopedTypeKey ? hiddenBlocks.includes(scopedTypeKey) : false) ||
            hiddenBlocks.includes(target.target_type);
          toggleBlockHidden(target.target_id, !currentlyHidden);
        } else if (target.target_id === "chrome:utility-banner") {
          updateChromeOverride((cur) => ({
            ...cur,
            utilityBanner: { ...cur.utilityBanner, enabled: cur.utilityBanner?.enabled === false },
          }));
        } else if (target.target_id === "chrome:footer-cta") {
          updateChromeOverride((cur) => ({
            ...cur,
            footerCta: { ...cur.footerCta, enabled: cur.footerCta?.enabled === false },
          }));
        } else if (
          target.kind === "subitem" &&
          target.target_type === "hero-slide" &&
          target.parent_target_id
        ) {
          const parentBlock = blockById.get(target.parent_target_id);
          const slideKey =
            target.slide_key ??
            (target.slide_id ? deriveCanonicalSlideKey(target.slide_id, activeLocale) : undefined);
          if (parentBlock && slideKey) {
            const parentCanonical =
              parentBlock.canonical_key ??
              deriveCanonicalBlockKey(parentBlock.block_id, activeLocale);
            updateHeroSlideOverride(parentBlock.block_id, parentCanonical, slideKey, (cur) => ({
              ...cur,
              hidden: !(cur.hidden === true),
            }));
          }
        }
      }
    },
    [
      selectAndHighlightTarget,
      setInspectorTab,
      studio?.can_manage,
      aiInputRef,
      onNotify,
      blockById,
      activeLocale,
      openMediaPicker,
      activePage,
      topLevelBlocks,
      moveBlockOrder,
      updateHeroSlideOverride,
      hiddenBlocks,
      toggleBlockHidden,
      updateChromeOverride,
    ]
  );

  // 监听预览 iframe 的 sf-studio-v2 与 sf-preview-hot-patch-v1 同源回执消息
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== iframeRef.current?.contentWindow
      ) {
        return;
      }
      const raw = event.data as Record<string, unknown> | null;
      if (!raw || typeof raw.type !== "string") return;

      if (raw.channel === PREVIEW_HOT_PATCH_CHANNEL) {
        const msg = raw as unknown as PreviewHotPatchOutboundMessage;
        if (msg.type === "sf-hot-patch:applied") {
          setLastHotPatchMs(msg.stats.durationMs);
        }
        return;
      }

      if (raw.channel === STUDIO_BRIDGE_CHANNEL) {
        const msg = raw as unknown as StudioBridgeMessage;
        if (msg.type === "sf-studio:ready") {
          postToPreview({
            channel: STUDIO_BRIDGE_CHANNEL,
            type: "sf-studio:set-mode",
            mode: previewMode,
          });
          postToPreview({
            channel: STUDIO_BRIDGE_CHANNEL,
            type: "sf-studio:set-animations-paused",
            paused: animationsPaused,
          });
          if (previewMode === "inspect" && selectedTarget) {
            postToPreview({
              channel: STUDIO_BRIDGE_CHANNEL,
              type: "sf-studio:highlight",
              targetId: selectedTarget.target_id,
              scroll: false,
            });
          }
          return;
        }
        if (msg.type === "sf-studio:select" && previewMode === "inspect") {
          setSelectedTarget(msg.target);
          setSelectedAncestors(
            msg.target
              ? msg.ancestors?.length
                ? msg.ancestors
                : buildAncestorsForTarget(msg.target)
              : []
          );
          if (msg.target) {
            setInspectorTab("block");
            if (msg.target.parent_target_id) {
              setExpandedBlockIds((prev) => ({
                ...prev,
                [msg.target!.parent_target_id!]: true,
              }));
            }
          }
          return;
        }
        if (msg.type === "sf-studio:quick-action") {
          handleQuickAction(msg.action, msg.target);
          return;
        }
        if (raw.type === "sf-studio:modular-action") {
          const modAction = raw.action;
          const modTarget = raw.target as StudioTargetDescriptor | undefined;
          if (!modTarget || typeof modAction !== "string") return;
          selectAndHighlightTarget(modTarget, { scroll: false });
          if (modAction === "insert-after") {
            if (!studio?.can_manage) {
              onNotify("info", "当前为只读预览账号，不可插入模块");
              return;
            }
            openModularPicker(modTarget.target_type, `插入到「${modTarget.label}」下方`);
          } else if (modAction === "cycle-variant") {
            const targetBlock = blockById.get(modTarget.target_id);
            if (targetBlock) handleCycleBlockVariant(targetBlock);
          }
          return;
        }
        if (msg.type === "sf-studio:route-changed" && msg.route && msg.route !== activePage?.route) {
          handleRouteChange(msg.route);
        }
        return;
      }

      if (
        raw.type === "sf-studio-select" &&
        typeof raw.blockId === "string" &&
        previewMode === "inspect"
      ) {
        const block = blockById.get(raw.blockId);
        if (block && activePage) {
          const desc = buildBlockDescriptor(block, activePage.route, activePage.locale);
          setSelectedTarget(desc);
          setSelectedAncestors(buildAncestorsForTarget(desc));
          setInspectorTab("block");
        }
      } else if (raw.type === "sf-studio-ready") {
        iframeRef.current?.contentWindow?.postMessage(
          { type: "sf-studio:mode", mode: previewMode },
          window.location.origin
        );
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [
    iframeRef,
    previewMode,
    animationsPaused,
    selectedTarget,
    postToPreview,
    buildAncestorsForTarget,
    handleQuickAction,
    activePage,
    handleRouteChange,
    blockById,
    handleCycleBlockVariant,
    selectAndHighlightTarget,
    studio?.can_manage,
    openModularPicker,
    setLastHotPatchMs,
    setSelectedTarget,
    setSelectedAncestors,
    setInspectorTab,
    setExpandedBlockIds,
    onNotify,
  ]);

  useEffect(() => {
    postToPreview({ channel: STUDIO_BRIDGE_CHANNEL, type: "sf-studio:set-mode", mode: previewMode });
    iframeRef.current?.contentWindow?.postMessage(
      { type: "sf-studio:mode", mode: previewMode },
      window.location.origin
    );
  }, [previewMode, frameReady, postToPreview, iframeRef]);

  useEffect(() => {
    postToPreview({
      channel: STUDIO_BRIDGE_CHANNEL,
      type: "sf-studio:set-animations-paused",
      paused: animationsPaused,
    });
  }, [animationsPaused, frameReady, postToPreview]);

  useEffect(() => {
    if (!stageFullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStageFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stageFullscreen, setStageFullscreen]);

  const frameWidth = viewport === "desktop" ? 1440 : viewport === "tablet" ? 768 : 390;

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measureStage = () => setStageSize({ width: stage.clientWidth, height: stage.clientHeight });
    measureStage();
    const observer = new ResizeObserver(measureStage);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stageRef, frameWidth, frameReady, activePage, stageFullscreen]);

  // `<50ms` postMessage 热预览 + 同源壳体/轮播同步预演 + 横向溢出检测
  useEffect(() => {
    const frame = iframeRef.current;
    const doc = frame?.contentDocument;
    if (!frame || !tokens || !studio?.preview_ref) {
      setOverflow(0);
      return;
    }
    if (dirty) {
      const started = performance.now();
      const hotPatch = buildPreviewHotPatchFromDraft({
        tokens,
        overrides,
        blocks: orderedAllBlocks,
        blockVariants,
        blockOverrides,
        hiddenBlocks,
        locale: activePage?.locale || activeLocale,
        pageType: activePage?.page_type,
      });
      frame.contentWindow?.postMessage(
        { channel: PREVIEW_HOT_PATCH_CHANNEL, type: "sf-hot-patch:apply", patch: hotPatch },
        window.location.origin
      );
      if (doc?.documentElement) {
        const pageType = activePage?.page_type;
        const previewVariants: Record<string, BlockPresentation> = { ...blockVariants };
        const previewHiddenSet = new Set<string>(hiddenBlocks);
        if (pageType) {
          for (const block of orderedAllBlocks) {
            const scopedTypeKey = `${pageType}:${block.block_type}`;
            if (blockVariants[scopedTypeKey]) {
              previewVariants[block.block_id] = {
                ...blockVariants[scopedTypeKey],
                ...(blockVariants[block.block_id] ?? {}),
              };
            }
            if (!block.locked && hiddenBlocks.includes(scopedTypeKey)) {
              previewHiddenSet.add(block.block_id);
            }
          }
        }
        previewStudioDraft(
          frame,
          tokens,
          overrides,
          orderedAllBlocks,
          previewVariants,
          [...previewHiddenSet],
          {
            locale: activePage?.locale || activeLocale,
            blockOverrides,
            chromeOverrides,
            mediaPrefix: studio.preview_base_url ?? "",
            linkPrefix: studio.preview_base_url ?? "",
          }
        );
      }
      setLastHotPatchMs(Math.round((performance.now() - started) * 100) / 100);
    }
    if (!doc?.documentElement) return;
    const measure = () =>
      setOverflow(Math.max(0, doc.documentElement.scrollWidth - doc.documentElement.clientWidth));
    const observer = new ResizeObserver(measure);
    observer.observe(doc.documentElement);
    const id = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(id);
      observer.disconnect();
    };
  }, [
    iframeRef,
    studio,
    tokens,
    overrides,
    orderedAllBlocks,
    blockVariants,
    blockOverrides,
    chromeOverrides,
    hiddenBlocks,
    activePage?.locale,
    activePage?.page_type,
    activeLocale,
    frameReady,
    frameWidth,
    dirty,
    setLastHotPatchMs,
  ]);

  const fitScale = Math.min(1, Math.max(200, stageSize.width - 24) / frameWidth);
  const effectiveScale = stageZoom === "fit" ? fitScale : stageZoom === "75" ? 0.75 : 1;
  const frameHeight = Math.max(
    560,
    Math.ceil(Math.max(480, stageSize.height - 24) / effectiveScale)
  );

  return {
    frameWidth,
    frameHeight,
    effectiveScale,
    scaledWidth: Math.ceil(frameWidth * effectiveScale),
    scaledHeight: Math.ceil(frameHeight * effectiveScale),
    zoomPercent: Math.round(effectiveScale * 100),
    overflow,
    setFrameReady,
  };
}
