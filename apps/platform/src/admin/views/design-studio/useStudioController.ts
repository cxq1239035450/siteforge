"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, message } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import {
  STUDIO_BRIDGE_CHANNEL,
  type DesignStudioPageSummary,
  type DesignStudioState,
  type LocaleEditScope,
  type PageType,
  type StudioBridgeMessage,
  type StudioTargetDescriptor,
} from "@siteforge/contracts";
import { AdminRequestError, fetchDesignStudio } from "../../api";
import {
  type DesignStudioViewProps,
  type ExtendedDesignStudioState,
  type LastAiDiffState,
} from "./studio-constants";
import {
  buildBlockDescriptor,
  buildBlueprintExportPayload,
  deriveLocaleRouteOptions,
  deriveMergedLibraryItems,
  resolveMergedBlockOverride,
  resolveTargetAncestors,
} from "./studio-helpers";
import { useStudioDraftState } from "./useStudioDraftState";
import { useStudioMediaActions } from "./useStudioMediaActions";
import { useStudioPreviewSync } from "./useStudioPreviewSync";
import { useStudioReleaseActions } from "./useStudioReleaseActions";
import { useStudioServerActions } from "./useStudioServerActions";

/** 设计台主状态控制器：组合草稿编辑、服务端保存/多步撤销重做、媒体池、热预览同步与版本发布子 Hook。 */
export function useStudioController({
  slug,
  initialRoute,
  onSiteChanged,
}: Pick<DesignStudioViewProps, "slug" | "initialRoute" | "onSiteChanged">) {
  const [messageApi, contextHolder] = message.useMessage();
  const [modalApi, modalContextHolder] = Modal.useModal();

  const [studio, setStudio] = useState<ExtendedDesignStudioState | null>(null);
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [routeLoading, setRouteLoading] = useState(false);

  const [activeLocale, setActiveLocale] = useState("");
  const [activePageType, setActivePageType] = useState<PageType>("home");
  const [activeRoute, setActiveRoute] = useState("");
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [previewMode, setPreviewMode] = useState<"inspect" | "interact">("inspect");
  const [animationsPaused, setAnimationsPaused] = useState(false);
  const [stageZoom, setStageZoom] = useState<"fit" | "75" | "100">("fit");
  const [stageFullscreen, setStageFullscreen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState("block");
  const [leftPanelTab, setLeftPanelTab] = useState<"outline" | "library">("outline");
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [pickerInsertAfter, setPickerInsertAfter] = useState<string | undefined>(undefined);
  const [pickerInsertHint, setPickerInsertHint] = useState<string | undefined>(undefined);

  const [selectedTarget, setSelectedTarget] = useState<StudioTargetDescriptor | null>(null);
  const [selectedAncestors, setSelectedAncestors] = useState<StudioTargetDescriptor[]>([]);
  const [localeScope, setLocaleScope] = useState<LocaleEditScope>("current-locale");
  const [chromeSectionOpen, setChromeSectionOpen] = useState(true);
  const [expandedBlockIds, setExpandedBlockIds] = useState<Record<string, boolean>>({});
  const [iframeTick, setIframeTick] = useState(0);
  const [lastHotPatchMs, setLastHotPatchMs] = useState<number | null>(null);
  const [aiPrompt, setAiPrompt] = useState("");
  const [includeVisionRef, setIncludeVisionRef] = useState(false);
  const [lastAiDiff, setLastAiDiff] = useState<LastAiDiffState | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const aiInputRef = useRef<TextAreaRef | null>(null);
  const slugRef = useRef(slug);
  slugRef.current = slug;
  const studioFetchSeqRef = useRef(0);
  const routeFetchSeqRef = useRef(0);
  const lastAppliedInitialRouteRef = useRef<string | undefined>(undefined);
  const refreshReleaseContextRef = useRef<(canManage: boolean) => Promise<void>>(async () => {});

  const notify = useCallback(
    (type: "success" | "warning" | "info" | "error", content: string) => {
      messageApi[type](content);
    },
    [messageApi]
  );

  const pagesInLocale = useMemo(
    () => (studio?.pages ?? []).filter((p) => p.locale === activeLocale),
    [studio, activeLocale]
  );

  const activePage = useMemo(() => {
    if (activeRoute) {
      const exact = (studio?.pages ?? []).find((p) => p.route === activeRoute);
      if (exact) return exact;
    }
    return pagesInLocale.find((p) => p.page_type === activePageType) ?? pagesInLocale[0] ?? null;
  }, [studio, activeRoute, pagesInLocale, activePageType]);

  const postToPreview = useCallback((payload: StudioBridgeMessage) => {
    iframeRef.current?.contentWindow?.postMessage(payload, window.location.origin);
  }, []);

  const closeModularPicker = useCallback(() => {
    setLibraryOpen(false);
    setPickerInsertAfter(undefined);
    setPickerInsertHint(undefined);
  }, []);

  const openModularPicker = useCallback((insertAfterBlockType?: string, insertHint?: string) => {
    setPickerInsertAfter(insertAfterBlockType);
    setPickerInsertHint(insertHint);
    setLibraryOpen(true);
  }, []);

  const draft = useStudioDraftState({
    studio,
    activePage,
    activeLocale,
    localeScope,
    selectedTarget,
    onSelectTarget: (target) => {
      setSelectedTarget(target);
      if (!target) {
        setSelectedAncestors([]);
        postToPreview({ channel: STUDIO_BRIDGE_CHANNEL, type: "sf-studio:highlight", targetId: null });
      }
    },
    onNotify: notify,
    onPickerClosed: closeModularPicker,
    pickerInsertAfter,
  });

  /** 若存在未保存本地草稿，则弹窗确认是否放弃再继续。 */
  const confirmIfDirty = useCallback(
    (content: string, onProceed: () => void) => {
      if (!draft.dirtyRef.current) {
        onProceed();
        return;
      }
      modalApi.confirm({
        title: "有未保存更改，确认放弃并切换？",
        content,
        okText: "放弃修改并继续",
        okButtonProps: { danger: true },
        cancelText: "留在此页",
        onOk: onProceed,
      });
    },
    [modalApi, draft.dirtyRef]
  );

  useEffect(() => {
    if (!draft.dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [draft.dirty]);

  /** 使用服务端状态水合本地草稿并同步当前路由焦点。 */
  const hydrateFromState = useCallback(
    (data: ExtendedDesignStudioState, preferredRoute?: string) => {
      setStudio(data);
      draft.hydrateDraft(data);
      setLastHotPatchMs(null);

      const targetRoute = preferredRoute || data.active_route || "";
      const matchedPage = targetRoute ? data.pages.find((p) => p.route === targetRoute) : undefined;
      if (matchedPage) {
        setActiveLocale(matchedPage.locale);
        setActivePageType(matchedPage.page_type);
        setActiveRoute(matchedPage.route);
      } else {
        setActiveLocale((prev) => (prev && data.locales.includes(prev) ? prev : data.default_locale));
        if (targetRoute) setActiveRoute(targetRoute);
      }
    },
    [draft.hydrateDraft]
  );

  /** 拉取完整设计台状态并在成功后同步发布版本上下文。 */
  const loadStudio = useCallback(
    async (route?: string) => {
      const seq = ++studioFetchSeqRef.current;
      const targetSlug = slug;
      setLoading(true);
      try {
        const data = (await fetchDesignStudio(targetSlug, route)) as ExtendedDesignStudioState;
        if (seq !== studioFetchSeqRef.current || slugRef.current !== targetSlug) return;
        hydrateFromState(data, route);
        void refreshReleaseContextRef.current(data.can_manage);
      } catch (error) {
        if (seq !== studioFetchSeqRef.current || slugRef.current !== targetSlug) return;
        notify("error", error instanceof AdminRequestError ? error.message : "加载可视化设计台失败");
      } finally {
        if (seq === studioFetchSeqRef.current && slugRef.current === targetSlug) setLoading(false);
      }
    },
    [slug, hydrateFromState, notify]
  );

  /** 按需拉取目标路由的大纲区块列表并合并到本地页面缓存。 */
  const loadRouteOutline = useCallback(
    async (nextRoute: string) => {
      const seq = ++routeFetchSeqRef.current;
      const targetSlug = slug;
      setRouteLoading(true);
      try {
        const data = (await fetchDesignStudio(targetSlug, nextRoute)) as ExtendedDesignStudioState;
        if (seq !== routeFetchSeqRef.current || slugRef.current !== targetSlug) return;
        setStudio((prev) => {
          if (!prev || prev.slug !== data.slug) return prev;
          const byRoute = new Map<string, DesignStudioPageSummary>(prev.pages.map((p) => [p.route, p]));
          for (const page of data.pages) byRoute.set(page.route, page);
          return {
            ...prev,
            pages: [...byRoute.values()],
            available_routes: data.available_routes ?? prev.available_routes,
          };
        });
        const matched = data.pages.find((p) => p.route === nextRoute);
        if (matched) {
          setActiveLocale(matched.locale);
          setActivePageType(matched.page_type);
          setActiveRoute(matched.route);
        }
      } catch (error) {
        if (seq !== routeFetchSeqRef.current || slugRef.current !== targetSlug) return;
        notify("error", error instanceof AdminRequestError ? error.message : "加载目标页面大纲失败");
      } finally {
        if (seq === routeFetchSeqRef.current && slugRef.current === targetSlug) setRouteLoading(false);
      }
    },
    [slug, notify]
  );

  const bumpIframeTick = useCallback(() => setIframeTick((t) => t + 1), []);
  const currentRoute = activePage?.route || activeRoute;

  const release = useStudioReleaseActions({
    slug,
    slugRef,
    studio,
    dirtyRef: draft.dirtyRef,
    currentRoute,
    onReloadStudio: loadStudio,
    onRefreshCanvas: bumpIframeTick,
    onSiteChanged,
    onNotify: notify,
  });
  refreshReleaseContextRef.current = release.refreshReleaseContext;

  const media = useStudioMediaActions({
    slug,
    slugRef,
    studio,
    updateBlockOverride: draft.updateBlockOverride,
    updateHeroSlideOverride: draft.updateHeroSlideOverride,
    onNotify: notify,
  });

  const serverActions = useStudioServerActions({
    slug,
    studio,
    currentRoute,
    viewport,
    localeScope,
    selectedTarget,
    aiPrompt,
    setAiPrompt,
    includeVisionRef,
    setLastAiDiff,
    iframeRef,
    tokens: draft.tokens,
    clearedOptionalTokens: draft.clearedOptionalTokens,
    overrides: draft.overrides,
    blockVariants: draft.blockVariants,
    blockOverrides: draft.blockOverrides,
    chromeOverrides: draft.chromeOverrides,
    hiddenBlocks: draft.hiddenBlocks,
    customBlocks: draft.customBlocks,
    pageLayouts: draft.pageLayouts,
    hydrateFromState,
    loadStudio,
    bumpIframeTick,
    setSelectedReleaseCandidateId: release.setSelectedReleaseCandidateId,
    refreshReleaseContext: release.refreshReleaseContext,
    onSiteChanged,
    onNotify: notify,
  });

  useEffect(() => {
    const normalizedInitial = initialRoute?.trim() || undefined;
    lastAppliedInitialRouteRef.current = normalizedInitial;
    media.resetMediaState();
    setLastAiDiff(null);
    release.resetReleaseState();
    void loadStudio(normalizedInitial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, loadStudio]);

  const buildAncestorsForTarget = useCallback(
    (target: StudioTargetDescriptor): StudioTargetDescriptor[] =>
      resolveTargetAncestors(target, activePage, draft.blockById),
    [activePage, draft.blockById]
  );

  useEffect(() => {
    if (!activePage) return;
    setSelectedTarget((prev) => {
      if (prev && prev.kind === "chrome") {
        return { ...prev, page_route: activePage.route, locale: activePage.locale };
      }
      if (prev && prev.kind === "block" && draft.blockById.has(prev.target_id)) return prev;
      if (prev && prev.kind === "subitem") {
        if (activePage.blocks.some((b) => (b.subitems ?? []).some((s) => s.subitem_id === prev.target_id))) {
          return prev;
        }
      }
      const first = draft.topLevelBlocks[0];
      if (!first) return null;
      const desc = buildBlockDescriptor(first, activePage.route, activePage.locale);
      setSelectedAncestors([desc]);
      return desc;
    });
  }, [activePage, draft.blockById, draft.topLevelBlocks]);

  /** 选中目标并向预览画布下发高亮与滚动定位指令。 */
  const selectAndHighlightTarget = useCallback(
    (
      target: StudioTargetDescriptor | null,
      options?: { ancestors?: StudioTargetDescriptor[]; slideIndex?: number; scroll?: boolean }
    ) => {
      setSelectedTarget(target);
      if (!target) {
        setSelectedAncestors([]);
        postToPreview({ channel: STUDIO_BRIDGE_CHANNEL, type: "sf-studio:highlight", targetId: null });
        return;
      }
      setSelectedAncestors(options?.ancestors ?? buildAncestorsForTarget(target));
      if (target.kind === "subitem" && target.target_type === "hero-slide" && target.parent_target_id) {
        postToPreview({
          channel: STUDIO_BRIDGE_CHANNEL,
          type: "sf-studio:set-carousel-slide",
          blockId: target.parent_target_id,
          ...(target.slide_id ? { slideId: target.slide_id } : {}),
          ...(typeof options?.slideIndex === "number" ? { slideIndex: options.slideIndex } : {}),
        });
      }
      postToPreview({
        channel: STUDIO_BRIDGE_CHANNEL,
        type: "sf-studio:highlight",
        targetId: target.target_id,
        scroll: options?.scroll !== false,
      });
    },
    [buildAncestorsForTarget, postToPreview]
  );

  /** 切换当前编辑语种并跳转至该语种首页。 */
  const handleLocaleChange = useCallback(
    (nextLocale: string) => {
      setActiveLocale(nextLocale);
      const nextHome =
        (studio?.available_routes ?? []).find((r) => r.locale === nextLocale && r.page_type === "home")?.route ??
        (studio?.pages ?? []).find((p) => p.locale === nextLocale && p.page_type === "home")?.route ??
        `/${nextLocale}`;
      setActivePageType("home");
      setActiveRoute(nextHome);
      if (!studio?.pages.some((p) => p.route === nextHome)) void loadRouteOutline(nextHome);
    },
    [studio, loadRouteOutline]
  );

  /** 切换当前预览页面路由并在缺失时按需加载页面大纲。 */
  const handleRouteChange = useCallback(
    (nextRoute: string) => {
      setActiveRoute(nextRoute);
      const existing = studio?.pages.find((p) => p.route === nextRoute);
      if (existing) {
        setActiveLocale(existing.locale);
        setActivePageType(existing.page_type);
        return;
      }
      const routeMeta = studio?.available_routes?.find((r) => r.route === nextRoute);
      if (routeMeta) {
        setActiveLocale(routeMeta.locale);
        setActivePageType(routeMeta.page_type as PageType);
      }
      void loadRouteOutline(nextRoute);
    },
    [studio, loadRouteOutline]
  );

  useEffect(() => {
    const normalized = initialRoute?.trim() || undefined;
    if (!normalized || !studio || studio.slug !== slug) return;
    if (lastAppliedInitialRouteRef.current === normalized) return;
    lastAppliedInitialRouteRef.current = normalized;
    if (normalized !== activeRoute) handleRouteChange(normalized);
  }, [initialRoute, studio, slug, activeRoute, handleRouteChange]);

  /** 切换预览画布内的 CSS 动画与自动轮播暂停状态。 */
  const toggleAnimationsPaused = useCallback(() => {
    setAnimationsPaused((prev) => {
      const next = !prev;
      postToPreview({ channel: STUDIO_BRIDGE_CHANNEL, type: "sf-studio:set-animations-paused", paused: next });
      return next;
    });
  }, [postToPreview]);

  const previewSync = useStudioPreviewSync({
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
    tokens: draft.tokens,
    overrides: draft.overrides,
    orderedAllBlocks: draft.orderedAllBlocks,
    topLevelBlocks: draft.topLevelBlocks,
    blockById: draft.blockById,
    blockVariants: draft.blockVariants,
    blockOverrides: draft.blockOverrides,
    chromeOverrides: draft.chromeOverrides,
    hiddenBlocks: draft.hiddenBlocks,
    dirty: draft.dirty,
    postToPreview,
    buildAncestorsForTarget,
    selectAndHighlightTarget,
    handleRouteChange,
    openMediaPicker: media.openMediaPicker,
    openModularPicker,
    moveBlockOrder: draft.moveBlockOrder,
    handleCycleBlockVariant: draft.handleCycleBlockVariant,
    toggleBlockHidden: draft.toggleBlockHidden,
    updateChromeOverride: draft.updateChromeOverride,
    updateHeroSlideOverride: draft.updateHeroSlideOverride,
    onNotify: notify,
  });

  const localeRouteOptions = useMemo(
    () => deriveLocaleRouteOptions(studio, activeLocale, pagesInLocale),
    [studio, activeLocale, pagesInLocale]
  );

  const mergedLibraryItems = useMemo(
    () => deriveMergedLibraryItems(studio, draft.topLevelBlocks, activePage),
    [studio, draft.topLevelBlocks, activePage]
  );

  const selectedBlock = useMemo(() => {
    if (!selectedTarget) return null;
    if (selectedTarget.kind === "block") return draft.blockById.get(selectedTarget.target_id) ?? null;
    if (selectedTarget.kind === "subitem" && selectedTarget.parent_target_id) {
      return draft.blockById.get(selectedTarget.parent_target_id) ?? null;
    }
    return null;
  }, [selectedTarget, draft.blockById]);

  const selectedSubitem = useMemo(() => {
    if (!selectedTarget || selectedTarget.kind !== "subitem" || !selectedBlock) return null;
    return selectedBlock.subitems?.find((s) => s.subitem_id === selectedTarget.target_id) ?? null;
  }, [selectedTarget, selectedBlock]);

  const blueprintExportPayload = useMemo(
    () =>
      buildBlueprintExportPayload({
        slug,
        revision: studio?.revision ?? "",
        tokens: draft.tokens,
        overrides: draft.overrides,
        activePage,
        activeRoute,
        activeLocale,
        pageLayouts: draft.pageLayouts,
        hiddenBlocks: draft.hiddenBlocks,
        customBlocks: draft.customBlocks,
        blockVariants: draft.blockVariants,
        blockOverrides: draft.blockOverrides,
        chromeOverrides: draft.chromeOverrides,
        orderedAllBlocks: draft.orderedAllBlocks,
      }),
    [slug, studio?.revision, draft, activePage, activeRoute, activeLocale]
  );

  return {
    contextHolder,
    modalContextHolder,
    studio,
    setStudio: (next: DesignStudioState, refreshCanvas = false) => {
      setStudio(next as ExtendedDesignStudioState);
      if (refreshCanvas) setIframeTick((t) => t + 1);
    },
    draft,
    loading,
    routeLoading,
    toolsExpanded,
    setToolsExpanded,
    activeLocale,
    activePage,
    activeRoute,
    viewport,
    setViewport,
    previewMode,
    setPreviewMode,
    animationsPaused,
    stageZoom,
    setStageZoom,
    stageFullscreen,
    setStageFullscreen,
    inspectorTab,
    setInspectorTab,
    leftPanelTab,
    setLeftPanelTab,
    dragOverIdx,
    setDragOverIdx,
    exportModalOpen,
    setExportModalOpen,
    libraryOpen,
    pickerInsertHint,
    closeModularPicker,
    openModularPicker,
    selectedTarget,
    selectedAncestors,
    selectedBlock,
    selectedSubitem,
    localeScope,
    setLocaleScope,
    chromeSectionOpen,
    setChromeSectionOpen,
    expandedBlockIds,
    setExpandedBlockIds,
    iframeTick,
    setIframeTick,
    lastHotPatchMs,
    aiPrompt,
    setAiPrompt,
    includeVisionRef,
    setIncludeVisionRef,
    lastAiDiff,
    iframeRef,
    stageRef,
    aiInputRef,
    localeRouteOptions,
    mergedLibraryItems,
    blueprintExportPayload,
    notify,
    confirmIfDirty,
    selectAndHighlightTarget,
    handleLocaleChange,
    handleRouteChange,
    toggleAnimationsPaused,
    resolveMergedBlockOverride,
    ...serverActions,
    ...release,
    ...media,
    ...previewSync,
  };
}
