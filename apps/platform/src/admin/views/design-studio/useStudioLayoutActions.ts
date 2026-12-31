"use client";

import { useCallback, useState, type Dispatch, type SetStateAction } from "react";
import type {
  BlockPresentation,
  CustomBlockPlacement,
  DesignStudioBlockItem,
  DesignStudioPageSummary,
  DesignTokens,
  LocaleEditScope,
  PageType,
  StudioTargetDescriptor,
} from "@siteforge/contracts";
import {
  AI_ASSEMBLY_PRESETS,
  getBlockVariants,
  getModularBlockMeta,
  isRequiredModularBlock,
  type ModularPickerItem,
} from "../modular/ModularBlockCatalog";
import { BLOCK_TYPE_LABELS, type ExtendedDesignStudioState } from "./studio-constants";
import {
  buildBlockDescriptor,
  isBlockHiddenForPage,
  resolveBlockCanonicalKey,
  resolveBlockPresentationForPage,
  resolveBlockTargetId,
} from "./studio-helpers";

interface UseStudioLayoutActionsArgs {
  studio: ExtendedDesignStudioState | null;
  activePage: DesignStudioPageSummary | null;
  activeLocale: string;
  localeScope: LocaleEditScope;
  selectedTarget: StudioTargetDescriptor | null;
  pickerInsertAfter: string | undefined;
  topLevelBlocks: DesignStudioBlockItem[];
  blockById: Map<string, DesignStudioBlockItem>;
  heroFirst: boolean;
  blockVariants: Record<string, BlockPresentation>;
  hiddenBlocks: string[];
  pushLocalUndo: () => void;
  resolveWriteKey: (blockId: string, canonicalKey?: string) => string;
  patchBlockPresentation: (
    block: DesignStudioBlockItem,
    patch: Partial<BlockPresentation>
  ) => void;
  setTokens: Dispatch<SetStateAction<DesignTokens | null>>;
  setBlockVariants: Dispatch<SetStateAction<Record<string, BlockPresentation>>>;
  setHiddenBlocks: Dispatch<SetStateAction<string[]>>;
  setCustomBlocks: Dispatch<SetStateAction<CustomBlockPlacement[]>>;
  setPageLayouts: Dispatch<SetStateAction<Array<{ pageType: PageType; sections: string[] }>>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  onSelectTarget: (target: StudioTargetDescriptor | null) => void;
  onPickerClosed: () => void;
  onNotify: (type: "success" | "warning" | "info" | "error", content: string) => void;
}

/** 管理页面区块结构动作：顶层重排、变体轮换、模块删除/恢复、积木库插入与 AI 智能拼接预设。 */
export function useStudioLayoutActions({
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
}: UseStudioLayoutActionsArgs) {
  const [aiAssembleIndex, setAiAssembleIndex] = useState(0);

  /** 按顶层可见大纲移动区块。 */
  const moveBlockOrder = useCallback(
    (from: number, to: number) => {
      if (
        !activePage ||
        !studio?.can_manage ||
        !studio.layout_editable ||
        from === to ||
        !topLevelBlocks[from] ||
        !topLevelBlocks[to] ||
        (heroFirst && (from === 0 || to === 0))
      ) {
        return;
      }
      pushLocalUndo();
      const order = topLevelBlocks.map((b) => b.block_type);
      const [moved] = order.splice(from, 1);
      order.splice(to, 0, moved);
      setPageLayouts((prev) =>
        prev.map((layout) =>
          layout.pageType === activePage.page_type
            ? { ...layout, sections: [...new Set([...order, ...layout.sections])] }
            : layout
        )
      );
      setDirty(true);
    },
    [activePage, studio, topLevelBlocks, heroFirst, pushLocalUndo, setPageLayouts, setDirty]
  );

  /** 循环切换指定模块的版式变体。 */
  const handleCycleBlockVariant = useCallback(
    (targetBlock: DesignStudioBlockItem) => {
      if (!studio?.can_manage) {
        onNotify("info", "当前为只读预览账号，不可修改模块版式");
        return;
      }
      const variants = getBlockVariants(targetBlock.block_type, targetBlock.allowed_variants);
      if (variants.length === 0) {
        onNotify("info", "该模块当前采用标准固定排版，可在右侧调整色调与留白密度");
        return;
      }
      const parentBlock = targetBlock.parent_block_id
        ? blockById.get(targetBlock.parent_block_id)
        : undefined;
      const targetId = resolveBlockTargetId(targetBlock);
      const canonical = resolveBlockCanonicalKey(targetBlock, activeLocale, parentBlock);
      const merged = resolveBlockPresentationForPage(
        targetBlock,
        activePage?.page_type,
        blockVariants,
        targetId,
        canonical
      );
      const curIdx = variants.findIndex((v) => v.id === merged.variant);
      const next = variants[(curIdx + 1) % variants.length];
      patchBlockPresentation(targetBlock, { variant: next.id });
      const blockLabel =
        BLOCK_TYPE_LABELS[targetBlock.block_type] ??
        getModularBlockMeta(targetBlock.block_type).label;
      onNotify("success", `已将「${blockLabel}」切换为「${next.label}」`);
    },
    [
      studio?.can_manage,
      blockById,
      activeLocale,
      activePage?.page_type,
      blockVariants,
      patchBlockPresentation,
      onNotify,
    ]
  );

  /** 移除非必选顶层模块（自定义块彻底移除，内置块按作用域隐藏）。 */
  const handleDeleteOutlineBlock = useCallback(
    (block: DesignStudioBlockItem) => {
      if (!studio?.can_manage || !activePage) return;
      if (
        block.locked ||
        isRequiredModularBlock(block.block_type) ||
        block.block_type === "ProductSpecTableBlock"
      ) {
        onNotify("warning", "核心首屏、规格表与询盘模块受转化护栏保护，不可移除");
        return;
      }
      pushLocalUndo();
      const parentBlock = block.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
      const exactKey = resolveBlockTargetId(block);
      const canonical = resolveBlockCanonicalKey(block, activeLocale, parentBlock);

      if (block.custom_block_id) {
        setCustomBlocks((prev) => prev.filter((item) => item.id !== block.custom_block_id));
        setHiddenBlocks((prev) =>
          prev.filter(
            (key) =>
              key !== block.block_id &&
              key !== exactKey &&
              key !== canonical &&
              key !== block.canonical_key
          )
        );
      } else {
        const scopedKey =
          localeScope === "all-locales"
            ? `${activePage.page_type}:${block.block_type}`
            : resolveWriteKey(exactKey, canonical);
        setHiddenBlocks((prev) => [...new Set([...prev, scopedKey])]);
      }

      if (
        selectedTarget?.kind === "block" &&
        (selectedTarget.target_id === block.block_id || selectedTarget.target_id === exactKey)
      ) {
        const fallback = topLevelBlocks.find((item) => item.block_id !== block.block_id);
        onSelectTarget(
          fallback ? buildBlockDescriptor(fallback, activePage.route, activePage.locale) : null
        );
      }
      setDirty(true);
      const label =
        BLOCK_TYPE_LABELS[block.block_type] ?? getModularBlockMeta(block.block_type).label;
      onNotify(
        "info",
        block.custom_block_id
          ? `已删除自定义模块「${label}」（可随时点击本地撤销恢复）`
          : `已在本页隐藏「${label}」（可随时点击本地撤销或恢复显示）`
      );
    },
    [
      studio,
      activePage,
      pushLocalUndo,
      blockById,
      activeLocale,
      localeScope,
      resolveWriteKey,
      selectedTarget,
      topLevelBlocks,
      setCustomBlocks,
      setHiddenBlocks,
      setDirty,
      onSelectTarget,
      onNotify,
    ]
  );

  /** 向当前页面指定锚点下方插入模块或双层受控布局容器。 */
  const handleAddLibraryBlock = useCallback(
    (
      blockType: string,
      selectedBlock: DesignStudioBlockItem | null,
      item?: ModularPickerItem,
      explicitInsertAfter?: string
    ) => {
      if (!activePage || !studio?.can_manage) return;
      pushLocalUndo();

      const anchorBlock =
        explicitInsertAfter ??
        pickerInsertAfter ??
        (selectedBlock && selectedBlock.block_type !== "RfqInquiryFormBlock"
          ? selectedBlock.block_type
          : undefined);

      const isContainer = blockType === "SplitLayoutBlock" || blockType === "BentoGridBlock";
      const baselineLayout = studio.page_layouts.find((l) => l.pageType === activePage.page_type);
      const allowedInOriginalLayout = Boolean(baselineLayout?.sections.includes(blockType));
      const scopedTypeKey = `${activePage.page_type}:${blockType}`;
      const matchingBlocks = topLevelBlocks.filter((b) => b.block_type === blockType);
      const wasHiddenInPage =
        hiddenBlocks.includes(blockType) ||
        hiddenBlocks.includes(scopedTypeKey) ||
        matchingBlocks.some((b) =>
          isBlockHiddenForPage(
            b,
            activePage.page_type,
            hiddenBlocks,
            resolveBlockTargetId(b),
            resolveBlockCanonicalKey(b, activeLocale)
          )
        );

      if (studio.layout_editable && !isContainer && allowedInOriginalLayout && wasHiddenInPage) {
        const keysToClear = new Set<string>([blockType, scopedTypeKey]);
        for (const b of matchingBlocks) {
          keysToClear.add(b.block_id);
          keysToClear.add(resolveBlockTargetId(b));
          keysToClear.add(resolveBlockCanonicalKey(b, activeLocale));
          if (b.canonical_key) keysToClear.add(b.canonical_key);
        }
        setHiddenBlocks((prev) => prev.filter((key) => !keysToClear.has(key)));
        setPageLayouts((prev) =>
          prev.map((layout) => {
            if (layout.pageType !== activePage.page_type) return layout;
            const without = layout.sections.filter((s) => s !== blockType);
            if (anchorBlock && without.includes(anchorBlock)) {
              const next = [...without];
              next.splice(without.indexOf(anchorBlock) + 1, 0, blockType);
              return { ...layout, sections: next };
            }
            const rfqIdx = without.indexOf("RfqInquiryFormBlock");
            if (rfqIdx >= 0) {
              const next = [...without];
              next.splice(rfqIdx, 0, blockType);
              return { ...layout, sections: next };
            }
            return { ...layout, sections: [...without, blockType] };
          })
        );
      } else if (item?.canInsertCustom === false) {
        if (allowedInOriginalLayout && matchingBlocks[0]) {
          onSelectTarget(
            buildBlockDescriptor(matchingBlocks[0], activePage.route, activePage.locale)
          );
          onPickerClosed();
          onNotify(
            "info",
            `「${item.label}」已在当前页面中，已为您定位选中，可直接在大纲调整顺序或版式`
          );
          return;
        }
        onNotify("warning", `「${item.label}」属于专页内置模块，不支持在当前页面额外自定义插入`);
        return;
      } else {
        const suffix = `${blockType.replace(/Block$/, "").toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
        const placement: CustomBlockPlacement = {
          id: suffix,
          blockType,
          pageType: activePage.page_type,
          ...(anchorBlock ? { insertAfter: anchorBlock } : {}),
          ...(blockType === "SplitLayoutBlock"
            ? {
                config: { ratio: "50-50" },
                slotBlocks: {
                  left: ["FactoryProofGalleryBlock"],
                  right: ["ProcessTimelineBlock"],
                },
              }
            : {}),
        };
        setCustomBlocks((prev) => [...prev, placement]);
      }

      if (item?.defaultPresentation) {
        const defPres = item.defaultPresentation;
        setBlockVariants((prev) => {
          if (prev[scopedTypeKey] || prev[blockType]) return prev;
          const seeded: BlockPresentation = {
            ...(defPres.variant ? { variant: defPres.variant } : {}),
            ...(defPres.tone && defPres.tone !== "default" ? { tone: defPres.tone } : {}),
            ...(defPres.columns ? { columns: defPres.columns } : {}),
            ...(defPres.mediaRatio && defPres.mediaRatio !== "auto"
              ? { mediaRatio: defPres.mediaRatio }
              : {}),
          };
          if (Object.keys(seeded).length === 0) return prev;
          return { ...prev, [scopedTypeKey]: seeded };
        });
      }

      setDirty(true);
      onPickerClosed();
      const label =
        item?.label ?? BLOCK_TYPE_LABELS[blockType] ?? getModularBlockMeta(blockType).label;
      onNotify(
        "success",
        `已拼接「${label}」${anchorBlock ? `（位于 ${BLOCK_TYPE_LABELS[anchorBlock] ?? anchorBlock} 下方）` : ""}，点击“保存为预览草稿”后将在画布中完整渲染`
      );
    },
    [
      activePage,
      studio,
      pushLocalUndo,
      pickerInsertAfter,
      topLevelBlocks,
      hiddenBlocks,
      activeLocale,
      setHiddenBlocks,
      setPageLayouts,
      setCustomBlocks,
      setBlockVariants,
      setDirty,
      onSelectTarget,
      onPickerClosed,
      onNotify,
    ]
  );

  /** 移除自定义扩展区块或双栏布局容器。 */
  const handleRemoveCustomBlock = useCallback(
    (customId: string) => {
      pushLocalUndo();
      setCustomBlocks((prev) => prev.filter((item) => item.id !== customId));
      setDirty(true);
    },
    [pushLocalUndo, setCustomBlocks, setDirty]
  );

  /** AI 智能拼接：轮换多套行业页面结构、显隐与变体预设。 */
  const handleAiSmartAssemble = useCallback(() => {
    if (!studio?.can_manage || !activePage) return;
    pushLocalUndo();
    const backendPresets = studio.assembly_presets;
    const totalPresets =
      backendPresets && backendPresets.length > 0
        ? backendPresets.length
        : AI_ASSEMBLY_PRESETS.length;
    const nextIdx = (aiAssembleIndex + 1) % totalPresets;
    setAiAssembleIndex(nextIdx);

    const backendPreset = backendPresets?.[nextIdx];
    const fallbackPreset = AI_ASSEMBLY_PRESETS[nextIdx % AI_ASSEMBLY_PRESETS.length];
    const presetLabel = backendPreset?.label ?? fallbackPreset.label;
    const presetSections = backendPreset?.sections ?? fallbackPreset.sections;
    const presetHidden = backendPreset?.hidden_block_types ?? fallbackPreset.hiddenBlocks;
    const presetVariants = backendPreset?.block_variants ?? fallbackPreset.blockVariants;
    const presetDensity = backendPreset?.design_tokens_patch?.density ?? fallbackPreset.density;
    const presetHeroVariant = backendPreset?.design_tokens_patch?.heroVariant;
    const presetRhythm = backendPreset?.design_tokens_patch?.sectionRhythm;
    const pageType = activePage.page_type;

    const baselineLayout = studio.page_layouts.find((l) => l.pageType === pageType);
    if (studio.layout_editable && baselineLayout) {
      const allowedSet = new Set<string>(baselineLayout.sections);
      for (const block of topLevelBlocks) allowedSet.add(block.block_type);
      const ordered: string[] = [];
      const pushUnique = (bt: string) => {
        if (allowedSet.has(bt) && !ordered.includes(bt)) ordered.push(bt);
      };
      if (pageType === "home" || baselineLayout.sections[0] === "HeroMetricsBlock") {
        pushUnique("HeroMetricsBlock");
      }
      for (const bt of presetSections) pushUnique(bt);
      for (const bt of baselineLayout.sections) pushUnique(bt);
      setPageLayouts((prev) =>
        prev.map((layout) =>
          layout.pageType === pageType ? { ...layout, sections: ordered } : layout
        )
      );
    }

    const pageBlockTypes = new Set(topLevelBlocks.map((b) => b.block_type));
    const lockedTypes = new Set(topLevelBlocks.filter((b) => b.locked).map((b) => b.block_type));
    const presetHiddenSet = new Set(
      presetHidden.filter(
        (bt) =>
          !lockedTypes.has(bt) &&
          !isRequiredModularBlock(bt) &&
          bt !== "ProductSpecTableBlock" &&
          pageBlockTypes.has(bt)
      )
    );
    setHiddenBlocks((prev) => {
      const nextSet = new Set(prev);
      for (const block of topLevelBlocks) {
        if (
          block.locked ||
          isRequiredModularBlock(block.block_type) ||
          block.block_type === "ProductSpecTableBlock"
        ) {
          continue;
        }
        const exactKey = resolveBlockTargetId(block);
        const canonical = resolveBlockCanonicalKey(block, activeLocale);
        const scopedTypeKey = `${pageType}:${block.block_type}`;
        if (presetHiddenSet.has(block.block_type)) {
          nextSet.add(scopedTypeKey);
        } else {
          nextSet.delete(block.block_id);
          nextSet.delete(exactKey);
          nextSet.delete(canonical);
          if (block.canonical_key) nextSet.delete(block.canonical_key);
          nextSet.delete(block.block_type);
          nextSet.delete(scopedTypeKey);
        }
      }
      return [...nextSet];
    });

    setBlockVariants((prev) => {
      const next: Record<string, BlockPresentation> = { ...prev };
      for (const [rawKey, pres] of Object.entries(presetVariants)) {
        const colonIdx = rawKey.indexOf(":");
        const keyPage = colonIdx > 0 ? rawKey.slice(0, colonIdx) : "";
        const bType = colonIdx > 0 ? rawKey.slice(colonIdx + 1) : rawKey;
        if (!keyPage || keyPage === pageType) {
          next[`${pageType}:${bType}`] = { ...pres };
        }
      }
      for (const block of topLevelBlocks) {
        const matched =
          presetVariants[`${pageType}:${block.block_type}`] ?? presetVariants[block.block_type];
        if (!matched) continue;
        const exactKey = resolveBlockTargetId(block);
        const canonical = resolveBlockCanonicalKey(block, activeLocale);
        next[block.block_id] = { ...matched };
        if (exactKey !== block.block_id) next[exactKey] = { ...matched };
        if (canonical) next[canonical] = { ...matched };
        if (block.canonical_key) next[block.canonical_key] = { ...matched };
      }
      return next;
    });

    setTokens((prev) =>
      prev
        ? {
            ...prev,
            density: presetDensity,
            ...(presetHeroVariant ? { heroVariant: presetHeroVariant } : {}),
            ...(presetRhythm ? { sectionRhythm: presetRhythm } : {}),
          }
        : prev
    );

    setDirty(true);
    onNotify(
      "success",
      `AI 智能拼接已套用「${presetLabel}」，画布已实时更新，点击“保存为预览草稿”持久化`
    );
  }, [
    studio,
    activePage,
    pushLocalUndo,
    aiAssembleIndex,
    topLevelBlocks,
    activeLocale,
    setPageLayouts,
    setHiddenBlocks,
    setBlockVariants,
    setTokens,
    setDirty,
    onNotify,
  ]);

  return {
    moveBlockOrder,
    handleCycleBlockVariant,
    handleDeleteOutlineBlock,
    handleAddLibraryBlock,
    handleRemoveCustomBlock,
    handleAiSmartAssemble,
  };
}
