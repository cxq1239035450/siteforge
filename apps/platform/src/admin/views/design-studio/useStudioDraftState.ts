"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  deriveCanonicalBlockKey,
  type BlockContentOverride,
  type BlockPresentation,
  type ChromeOverrides,
  type CustomBlockPlacement,
  type DesignStudioBlockItem,
  type DesignStudioPageSummary,
  type DesignTokens,
  type HeroSlideOverride,
  type LocaleEditScope,
  type PageType,
  type StudioTargetDescriptor,
  type ThemeOverrides,
} from "@siteforge/contracts";
import {
  CURATED_BODY_FONTS,
  CURATED_FONT_PAIRINGS,
  CURATED_HEADING_FONTS,
  DARK_TECH_CANVAS,
  LIGHT_CANVAS,
  NULLABLE_OPTIONAL_TOKEN_KEYS,
  type ExtendedDesignStudioState,
  type LocalDraftSnapshot,
  type NullableOptionalTokenKey,
} from "./studio-constants";
import {
  applyBlockOverrideDelta,
  estimateContrastRatio,
  presetShortTitle,
  resolveBlockCanonicalKey,
  resolveBlockTargetId,
  resolveMergedBlockOverride,
} from "./studio-helpers";
import { useStudioLayoutActions } from "./useStudioLayoutActions";

interface UseStudioDraftStateArgs {
  studio: ExtendedDesignStudioState | null;
  activePage: DesignStudioPageSummary | null;
  activeLocale: string;
  localeScope: LocaleEditScope;
  selectedTarget: StudioTargetDescriptor | null;
  onSelectTarget: (target: StudioTargetDescriptor | null) => void;
  onNotify: (type: "success" | "warning" | "info" | "error", content: string) => void;
  onPickerClosed: () => void;
  pickerInsertAfter: string | undefined;
}

/** 管理可视化设计台本地草稿编辑态、本地多步撤销/重做栈、令牌/覆写变更与实时对比度计算。 */
export function useStudioDraftState({
  studio,
  activePage,
  activeLocale,
  localeScope,
  selectedTarget,
  onSelectTarget,
  onNotify,
  onPickerClosed,
  pickerInsertAfter,
}: UseStudioDraftStateArgs) {
  const [tokens, setTokens] = useState<DesignTokens | null>(null);
  const [clearedOptionalTokens, setClearedOptionalTokens] = useState<
    Partial<Record<NullableOptionalTokenKey, true>>
  >({});
  const [overrides, setOverrides] = useState<ThemeOverrides>({});
  const [blockVariants, setBlockVariants] = useState<Record<string, BlockPresentation>>({});
  const [blockOverrides, setBlockOverrides] = useState<Record<string, BlockContentOverride>>({});
  const [chromeOverrides, setChromeOverrides] = useState<ChromeOverrides>({});
  const [hiddenBlocks, setHiddenBlocks] = useState<string[]>([]);
  const [customBlocks, setCustomBlocks] = useState<CustomBlockPlacement[]>([]);
  const [pageLayouts, setPageLayouts] = useState<
    Array<{ pageType: PageType; sections: string[] }>
  >([]);
  const [localUndoStack, setLocalUndoStack] = useState<LocalDraftSnapshot[]>([]);
  const [localRedoStack, setLocalRedoStack] = useState<LocalDraftSnapshot[]>([]);
  const [dirty, setDirty] = useState(false);

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const draftStateRef = useRef<LocalDraftSnapshot | null>(null);
  draftStateRef.current = tokens
    ? {
        tokens,
        clearedOptionalTokens,
        overrides,
        blockVariants,
        blockOverrides,
        chromeOverrides,
        hiddenBlocks,
        customBlocks,
        pageLayouts,
      }
    : null;

  /** 用服务端下发的状态重置本地草稿表单与本地撤销栈。 */
  const hydrateDraft = useCallback((data: ExtendedDesignStudioState) => {
    setTokens(data.design_tokens);
    setClearedOptionalTokens({});
    setOverrides(data.theme_overrides ?? {});
    setBlockVariants(data.block_variants ?? {});
    setBlockOverrides(data.block_overrides ?? {});
    setChromeOverrides(data.chrome_overrides ?? {});
    setHiddenBlocks(data.hidden_blocks ?? []);
    setCustomBlocks(data.custom_blocks ?? []);
    setPageLayouts(data.page_layouts ?? []);
    setLocalUndoStack([]);
    setLocalRedoStack([]);
    setDirty(false);
  }, []);

  /** 记录当前本地草稿快照以便执行本地撤销/重做。 */
  const pushLocalUndo = useCallback(() => {
    const current = draftStateRef.current;
    if (!current) return;
    const snap = structuredClone(current);
    setLocalUndoStack((prev) => [...prev.slice(-39), snap]);
    setLocalRedoStack([]);
  }, []);

  /** 将指定本地草稿快照还原到当前编辑态。 */
  const applyLocalSnapshot = useCallback((snap: LocalDraftSnapshot) => {
    setTokens(snap.tokens);
    setClearedOptionalTokens(snap.clearedOptionalTokens);
    setOverrides(snap.overrides);
    setBlockVariants(snap.blockVariants);
    setBlockOverrides(snap.blockOverrides);
    setChromeOverrides(snap.chromeOverrides);
    setHiddenBlocks(snap.hiddenBlocks);
    setCustomBlocks(snap.customBlocks);
    setPageLayouts(snap.pageLayouts);
    setDirty(true);
  }, []);

  /** 撤销上一步本地草稿调整（未保存前实时生效）。 */
  const handleLocalUndo = useCallback(() => {
    const current = draftStateRef.current;
    if (!current || localUndoStack.length === 0) return;
    const previous = localUndoStack[localUndoStack.length - 1];
    const currentClone = structuredClone(current);
    setLocalUndoStack((prev) => prev.slice(0, -1));
    setLocalRedoStack((prev) => [...prev.slice(-39), currentClone]);
    applyLocalSnapshot(previous);
    onNotify("info", "已撤销上一步本地编辑");
  }, [localUndoStack, applyLocalSnapshot, onNotify]);

  /** 重做已撤销的本地草稿调整。 */
  const handleLocalRedo = useCallback(() => {
    const current = draftStateRef.current;
    if (!current || localRedoStack.length === 0) return;
    const next = localRedoStack[localRedoStack.length - 1];
    const currentClone = structuredClone(current);
    setLocalRedoStack((prev) => prev.slice(0, -1));
    setLocalUndoStack((prev) => [...prev.slice(-39), currentClone]);
    applyLocalSnapshot(next);
    onNotify("info", "已重做本地编辑");
  }, [localRedoStack, applyLocalSnapshot, onNotify]);

  const { orderedAllBlocks, topLevelBlocks, childrenByParent, blockById } = useMemo(() => {
    if (!activePage) {
      return {
        orderedAllBlocks: [] as DesignStudioBlockItem[],
        topLevelBlocks: [] as DesignStudioBlockItem[],
        childrenByParent: new Map<string, DesignStudioBlockItem[]>(),
        blockById: new Map<string, DesignStudioBlockItem>(),
      };
    }

    const byId = new Map<string, DesignStudioBlockItem>();
    const topRaw: DesignStudioBlockItem[] = [];
    const childrenMap = new Map<string, DesignStudioBlockItem[]>();

    for (const block of activePage.blocks) {
      byId.set(block.block_id, block);
      const scopedTargetId = resolveBlockTargetId(block);
      if (scopedTargetId !== block.block_id) {
        byId.set(scopedTargetId, block);
      }
      if (block.parent_block_id) {
        const list = childrenMap.get(block.parent_block_id) ?? [];
        list.push(block);
        childrenMap.set(block.parent_block_id, list);
      } else {
        topRaw.push(block);
      }
    }

    const layout = pageLayouts.find((l) => l.pageType === activePage.page_type);
    const original = studio?.page_layouts.find((l) => l.pageType === activePage.page_type);
    let orderedTop = topRaw;
    if (layout && layout !== original) {
      const rank = new Map(layout.sections.map((s, idx) => [s, idx]));
      orderedTop = [...topRaw].sort(
        (a, b) => (rank.get(a.block_type) ?? 99) - (rank.get(b.block_type) ?? 99)
      );
    }

    const flattened: DesignStudioBlockItem[] = [];
    const visit = (item: DesignStudioBlockItem) => {
      flattened.push(item);
      for (const kid of childrenMap.get(item.block_id) ?? []) visit(kid);
    };
    for (const rootItem of orderedTop) visit(rootItem);
    for (const block of activePage.blocks) {
      if (!flattened.includes(block)) flattened.push(block);
    }

    return {
      orderedAllBlocks: flattened,
      topLevelBlocks: orderedTop,
      childrenByParent: childrenMap,
      blockById: byId,
    };
  }, [activePage, pageLayouts, studio]);

  const heroFirst = topLevelBlocks[0]?.block_type === "HeroMetricsBlock";

  /** 计算当前作用域下（仅当前语言 vs 同步全语言）应写入的区块覆写键。 */
  const resolveWriteKey = useCallback(
    (blockId: string, canonicalKey?: string): string => {
      if (localeScope === "all-locales") {
        return canonicalKey?.trim() || deriveCanonicalBlockKey(blockId, activeLocale);
      }
      return blockId;
    },
    [localeScope, activeLocale]
  );

  /** 更新全局设计令牌的单个字段，显式清空可选令牌时记录以便保存时发送 null 删除键。 */
  const patchToken = useCallback(
    <K extends keyof DesignTokens>(key: K, value: DesignTokens[K]) => {
      pushLocalUndo();
      setTokens((prev) => {
        if (!prev) return prev;
        if (value === undefined) {
          const copy = { ...prev };
          delete copy[key];
          return copy;
        }
        return { ...prev, [key]: value };
      });
      if ((NULLABLE_OPTIONAL_TOKEN_KEYS as readonly string[]).includes(key)) {
        const optKey = key as NullableOptionalTokenKey;
        setClearedOptionalTokens((prev) => {
          if (value === undefined) return { ...prev, [optKey]: true };
          if (!prev[optKey]) return prev;
          const next = { ...prev };
          delete next[optKey];
          return next;
        });
      }
      setDirty(true);
    },
    [pushLocalUndo]
  );

  /** 更新单个或多个白名单 CSS 变量数值覆写。 */
  const patchThemeOverride = useCallback((patch: Partial<ThemeOverrides>) => {
    setOverrides((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  }, []);

  /** 清空全部白名单 CSS 变量数值覆写。 */
  const clearThemeOverrides = useCallback(() => {
    setOverrides({});
    setDirty(true);
  }, []);

  /** 应用整套策划字体组合。 */
  const applyFontPairing = useCallback((pairingId: string) => {
    const pairing = CURATED_FONT_PAIRINGS.find((item) => item.id === pairingId);
    if (!pairing) return;
    setTokens((prev) =>
      prev ? { ...prev, headingFont: pairing.headingFont, bodyFont: pairing.bodyFont } : prev
    );
    setDirty(true);
  }, []);

  /** 应用整套行业视觉预设到草稿令牌并即时热预演。 */
  const applyPreset = useCallback(
    (presetId: string) => {
      const preset = studio?.presets.find((p) => p.id === presetId);
      if (!preset) return;
      pushLocalUndo();
      setTokens((prev) => ({
        ...prev,
        ...preset.tokens,
        ...(prev?.storefrontLayout ? { storefrontLayout: prev.storefrontLayout } : {}),
        ...(prev?.storefrontSkeleton ? { storefrontSkeleton: prev.storefrontSkeleton } : {}),
        ...(prev?.brandImage ? { brandImage: prev.brandImage } : {}),
      }));
      setClearedOptionalTokens((prev) => {
        const next = { ...prev };
        for (const optKey of NULLABLE_OPTIONAL_TOKEN_KEYS) {
          if (preset.tokens[optKey] !== undefined) delete next[optKey];
        }
        return next;
      });
      setDirty(true);
      onNotify(
        "info",
        `已载入预设「${presetShortTitle(preset.label)}」，画布已实时更新，点击“保存为预览草稿”生效`
      );
    },
    [studio?.presets, pushLocalUndo, onNotify]
  );

  /** 更新选中区块的受控 presentation 字段。 */
  const patchBlockPresentation = useCallback(
    (block: DesignStudioBlockItem, patch: Partial<BlockPresentation>) => {
      pushLocalUndo();
      const parentBlock = block.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
      const targetId = resolveBlockTargetId(block);
      const canonical = resolveBlockCanonicalKey(block, activeLocale, parentBlock);
      const writeKey = resolveWriteKey(targetId, canonical);
      setBlockVariants((prev) => {
        const current = prev[writeKey] ?? {};
        const next: BlockPresentation = { ...current, ...patch };
        if (!next.variant) delete next.variant;
        if (!next.tone || next.tone === "default") delete next.tone;
        if (!next.columns) delete next.columns;
        if (!next.mediaRatio || next.mediaRatio === "auto") delete next.mediaRatio;
        const updated = { ...prev, [writeKey]: next };
        const scopedTypeKey = activePage ? `${activePage.page_type}:${block.block_type}` : "";
        const clearTargets = new Set([
          targetId,
          block.block_id,
          ...(scopedTypeKey ? [scopedTypeKey] : []),
          block.block_type,
        ]);
        for (const keyToPrune of clearTargets) {
          if (writeKey !== keyToPrune && updated[keyToPrune]) {
            const copy: BlockPresentation = { ...updated[keyToPrune] };
            for (const field of Object.keys(patch) as Array<keyof BlockPresentation>) {
              delete copy[field];
            }
            if (Object.keys(copy).length === 0) delete updated[keyToPrune];
            else updated[keyToPrune] = copy;
          }
        }
        return updated;
      });
      setDirty(true);
    },
    [pushLocalUndo, blockById, activeLocale, activePage, resolveWriteKey]
  );

  /** 更新单区块内容、横幅开关、局部样式或 Hero 轮播单帧覆写。 */
  const updateBlockOverride = useCallback(
    (
      blockId: string,
      canonicalKey: string,
      updater: (current: BlockContentOverride) => BlockContentOverride
    ) => {
      const block = blockById.get(blockId);
      const parentBlock = block?.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
      const exactKey = block ? resolveBlockTargetId(block) : blockId;
      const resolvedCanonical = block
        ? resolveBlockCanonicalKey(block, activeLocale, parentBlock)
        : canonicalKey;
      const writeKey = resolveWriteKey(exactKey, resolvedCanonical);
      const exactKeys = [...new Set([exactKey, ...(block ? [block.block_id] : [])])];
      setBlockOverrides((prev) => {
        const mergedBase = resolveMergedBlockOverride(
          prev,
          exactKey,
          resolvedCanonical,
          block?.block_id
        );
        const nextMerged = updater(mergedBase);
        return applyBlockOverrideDelta(prev, writeKey, exactKeys, mergedBase, nextMerged);
      });
      setDirty(true);
    },
    [blockById, activeLocale, resolveWriteKey]
  );

  /** 更新 Hero 轮播指定单帧（slideKey）的覆写配置。 */
  const updateHeroSlideOverride = useCallback(
    (
      heroBlockId: string,
      heroCanonicalKey: string,
      slideKey: string,
      updater: (current: HeroSlideOverride) => HeroSlideOverride
    ) => {
      updateBlockOverride(heroBlockId, heroCanonicalKey, (current) => {
        const list = [...(current.slides ?? [])];
        const idx = list.findIndex((s) => s.slideKey === slideKey);
        const existing: HeroSlideOverride = idx >= 0 ? list[idx] : { slideKey };
        const nextSlide = updater(existing);
        if (idx >= 0) list[idx] = nextSlide;
        else list.push(nextSlide);
        return { ...current, slides: list };
      });
    },
    [updateBlockOverride]
  );

  /** 更新壳体通栏（utilityBanner / footerCta）覆写配置。 */
  const updateChromeOverride = useCallback(
    (updater: (current: ChromeOverrides) => ChromeOverrides) => {
      setChromeOverrides((prev) => updater(prev));
      setDirty(true);
    },
    []
  );

  /** 切换非核心区块在当前站点的显隐状态。 */
  const toggleBlockHidden = useCallback(
    (blockId: string, hide: boolean) => {
      const block = blockById.get(blockId);
      if (block?.locked) return;
      pushLocalUndo();
      const parentBlock = block?.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
      const exactKey = block ? resolveBlockTargetId(block) : blockId;
      const canonical = block
        ? resolveBlockCanonicalKey(block, activeLocale, parentBlock)
        : deriveCanonicalBlockKey(blockId, activeLocale);
      const scopedTypeKey =
        block && activePage ? `${activePage.page_type}:${block.block_type}` : "";
      const writeKey = resolveWriteKey(exactKey, canonical);
      setHiddenBlocks((prev) => {
        const set = new Set(prev);
        if (hide) {
          set.add(writeKey);
        } else {
          set.delete(blockId);
          set.delete(exactKey);
          set.delete(canonical);
          if (block?.canonical_key) set.delete(block.canonical_key);
          if (scopedTypeKey) set.delete(scopedTypeKey);
          if (block?.block_type) set.delete(block.block_type);
        }
        return [...set];
      });
      setDirty(true);
    },
    [pushLocalUndo, blockById, activeLocale, activePage, resolveWriteKey]
  );

  const layoutActions = useStudioLayoutActions({
    studio,
    activePage,
    activeLocale,
    localeScope,
    selectedTarget,
    pickerInsertAfter,
    topLevelBlocks,
    blockById,
    heroFirst,
    blockVariants,
    hiddenBlocks,
    pushLocalUndo,
    resolveWriteKey,
    patchBlockPresentation,
    setTokens,
    setBlockVariants,
    setHiddenBlocks,
    setCustomBlocks,
    setPageLayouts,
    setDirty,
    onSelectTarget,
    onPickerClosed,
    onNotify,
  });

  const liveContrast = useMemo(() => {
    if (!tokens) return null;
    const isDarkMood = tokens.surfaceMood === "dark-tech";
    if (isDarkMood) {
      const primary = Math.max(
        estimateContrastRatio(tokens.primaryColor, LIGHT_CANVAS),
        estimateContrastRatio(tokens.primaryColor, DARK_TECH_CANVAS)
      );
      const accentOnDark = estimateContrastRatio(tokens.accentColor, DARK_TECH_CANVAS);
      const accent = Math.max(
        accentOnDark,
        estimateContrastRatio(tokens.accentColor, LIGHT_CANVAS)
      );
      return {
        primary,
        accent,
        isDarkMood: true,
        accentOnDark,
        pass: primary >= 4.5 && accent >= 3.0,
      };
    }
    const primary = estimateContrastRatio(tokens.primaryColor, LIGHT_CANVAS);
    const accent = estimateContrastRatio(tokens.accentColor, LIGHT_CANVAS);
    return {
      primary,
      accent,
      isDarkMood: false,
      accentOnDark: accent,
      pass: primary >= 4.5 && accent >= 3.0,
    };
  }, [tokens]);

  const activeFontPairingId = useMemo(() => {
    if (!tokens) return undefined;
    return CURATED_FONT_PAIRINGS.find(
      (item) => item.headingFont === tokens.headingFont && item.bodyFont === tokens.bodyFont
    )?.id;
  }, [tokens]);

  const headingFontOptions = useMemo(() => {
    const set = new Set<string>(CURATED_HEADING_FONTS);
    if (tokens?.headingFont) set.add(tokens.headingFont);
    return [...set].map((font) => ({ value: font, label: font }));
  }, [tokens?.headingFont]);

  const bodyFontOptions = useMemo(() => {
    const set = new Set<string>(CURATED_BODY_FONTS);
    if (tokens?.bodyFont) set.add(tokens.bodyFont);
    return [...set].map((font) => ({ value: font, label: font }));
  }, [tokens?.bodyFont]);

  return {
    tokens,
    clearedOptionalTokens,
    overrides,
    blockVariants,
    blockOverrides,
    chromeOverrides,
    hiddenBlocks,
    customBlocks,
    pageLayouts,
    localUndoStack,
    localRedoStack,
    dirty,
    dirtyRef,
    orderedAllBlocks,
    topLevelBlocks,
    childrenByParent,
    blockById,
    heroFirst,
    liveContrast,
    activeFontPairingId,
    headingFontOptions,
    bodyFontOptions,
    hydrateDraft,
    pushLocalUndo,
    handleLocalUndo,
    handleLocalRedo,
    patchToken,
    patchThemeOverride,
    clearThemeOverrides,
    applyFontPairing,
    applyPreset,
    patchBlockPresentation,
    updateBlockOverride,
    updateHeroSlideOverride,
    updateChromeOverride,
    toggleBlockHidden,
    ...layoutActions,
  };
}
