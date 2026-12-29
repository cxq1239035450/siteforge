"use client";

import React, { useMemo, useState } from "react";
import { Button, Select, Space, Tag, Tooltip, Typography } from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  PlusOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import type {
  BlockPresentation,
  CustomBlockPlacement,
  HeroVariant,
  WebDesignArchitecture,
} from "@siteforge/contracts";
import {
  AI_ASSEMBLY_PRESETS,
  MODULAR_COLUMNS_OPTIONS,
  MODULAR_MEDIA_RATIO_OPTIONS,
  MODULAR_TONE_OPTIONS,
  MODULAR_VARIANT_LABELS,
  getBlockVariants,
  getModularBlockMeta,
  isRequiredModularBlock,
  mergeLibraryWithCatalog,
  type AiAssemblyPreset,
  type ModularPickerItem,
} from "./ModularBlockCatalog";
import { BlockWireframeThumb } from "./BlockWireframeThumb";
import { ModularPickerModal } from "./ModularPickerModal";
import "./modular-builder.css";

const MIN_HOME_SECTIONS = 4;
const MAX_HOME_SECTIONS = 12;
const MAX_CUSTOM_BLOCKS = 8;

const HOME_DISALLOWED_PICKER_BLOCKS: ReadonlySet<string> = new Set([
  "ProductSpecTableBlock",
  "ArticleDetailBlock",
]);

const CONTAINER_BLOCK_TYPES: ReadonlySet<string> = new Set([
  "SplitLayoutBlock",
  "BentoGridBlock",
]);

const PROTECTED_SLOT_SOURCE_BLOCKS: ReadonlySet<string> = new Set([
  "HeroMetricsBlock",
  "RfqInquiryFormBlock",
  "ProductSpecTableBlock",
  "SplitLayoutBlock",
  "BentoGridBlock",
]);

const PREFERRED_SPLIT_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["FactoryProofGalleryBlock", "ResourceDownloadsBlock"],
  ["TestimonialsBlock", "BuyerFaqAccordionBlock"],
  ["FeatureHighlightsBlock", "ProcessTimelineBlock"],
  ["CaseStudiesBlock", "BuyerFaqAccordionBlock"],
];

const VALID_SPLIT_RATIOS: ReadonlySet<string> = new Set([
  "50-50",
  "60-40",
  "40-60",
  "sticky-left",
]);

const VALID_HERO_VARIANTS: ReadonlySet<HeroVariant> = new Set([
  "split",
  "centered",
  "banner",
  "editorial-fullbleed",
  "bento-showcase",
  "industrial-spec",
]);

const TONE_LABELS: Record<NonNullable<BlockPresentation["tone"]>, string> = {
  default: "纯白",
  tinted: "浅灰",
  brand: "品牌色",
  dark: "暗夜",
};

export interface WizardModularAssemblerProps {
  architecture: WebDesignArchitecture;
  onChange: (next: WebDesignArchitecture) => void;
  disabled?: boolean;
}

/** 构造首页作用域区块键（home:<BlockType>）。 */
function homeKey(blockType: string): string {
  return `home:${blockType}`;
}

/** 判断指定区块在当前首页架构中是否处于隐藏状态。 */
function isBlockHidden(hiddenBlocks: readonly string[], blockType: string): boolean {
  const scoped = homeKey(blockType);
  return hiddenBlocks.includes(scoped) || hiddenBlocks.includes(blockType);
}

/** 读取指定首页区块的当前视觉呈现参数，优先读取 home:<BlockType> 作用域键。 */
function readBlockPresentation(
  architecture: WebDesignArchitecture,
  blockType: string
): BlockPresentation {
  const variants = architecture.home_architecture.block_variants;
  const raw = variants[homeKey(blockType)] ?? variants[blockType] ?? {};
  if (blockType === "HeroMetricsBlock" && !raw.variant) {
    return {
      ...raw,
      variant: architecture.design_tokens.heroVariant,
    };
  }
  return raw;
}

/** 清理空字段，返回严格符合 BlockPresentationSchema 的呈现对象。 */
function sanitizePresentation(raw: BlockPresentation): BlockPresentation {
  const next: BlockPresentation = {};
  if (raw.variant && raw.variant.trim()) next.variant = raw.variant.trim();
  if (
    raw.tone === "default" ||
    raw.tone === "tinted" ||
    raw.tone === "dark" ||
    raw.tone === "brand"
  ) {
    next.tone = raw.tone;
  }
  if (raw.columns === "2" || raw.columns === "3" || raw.columns === "4") {
    next.columns = raw.columns;
  }
  if (
    raw.mediaRatio === "auto" ||
    raw.mediaRatio === "16:9" ||
    raw.mediaRatio === "4:3" ||
    raw.mediaRatio === "1:1" ||
    raw.mediaRatio === "3:4"
  ) {
    next.mediaRatio = raw.mediaRatio;
  }
  return next;
}

/** 根据最新的首页模块列表与显隐配置，同步生成合法的 narrative_steps（3–12 条）。 */
function syncNarrativeSteps(
  sections: readonly string[],
  hiddenBlocks: readonly string[],
  previousSteps: WebDesignArchitecture["home_architecture"]["narrative_steps"]
): WebDesignArchitecture["home_architecture"]["narrative_steps"] {
  const prevByType = new Map(previousSteps.map((step) => [step.block_type, step]));
  const visibleSections = sections.filter((blockType) => !isBlockHidden(hiddenBlocks, blockType));
  const sourceList = visibleSections.length >= 3 ? visibleSections : sections;

  return sourceList.slice(0, MAX_HOME_SECTIONS).map((blockType) => {
    const existing = prevByType.get(blockType);
    if (existing) return existing;
    const meta = getModularBlockMeta(blockType);
    return {
      title: meta.label.slice(0, 80),
      block_type: blockType,
      note: meta.description.slice(0, 240),
    };
  });
}

/** 计算布局容器在首页 sections 中紧随其后的锚点区块，供编译器 materializeCustomBlocks 定位。 */
function resolveContainerInsertAfter(
  sections: readonly string[],
  containerType: string
): string | undefined {
  const idx = sections.indexOf(containerType);
  if (idx <= 0) return sections[0] === containerType ? undefined : sections[0];
  for (let i = idx - 1; i >= 0; i -= 1) {
    const candidate = sections[i];
    if (!CONTAINER_BLOCK_TYPES.has(candidate)) return candidate;
  }
  return sections[0] !== containerType ? sections[0] : undefined;
}

/** 从当前首页已选的非必选业务区块中挑选双栏容器的左右槽位来源，防止空 SplitLayout 被编译器跳过。 */
function resolveSplitSlotBlocks(
  sections: readonly string[],
  hiddenBlocks: readonly string[]
): Record<string, string[]> | undefined {
  const candidates = sections.filter(
    (blockType) =>
      !PROTECTED_SLOT_SOURCE_BLOCKS.has(blockType) &&
      !isBlockHidden(hiddenBlocks, blockType)
  );
  if (candidates.length === 0) return undefined;
  const candidateSet = new Set(candidates);
  for (const [left, right] of PREFERRED_SPLIT_PAIRS) {
    if (candidateSet.has(left) && candidateSet.has(right)) {
      return { left: [left], right: [right] };
    }
  }
  if (candidates.length >= 2) {
    return {
      left: [candidates[candidates.length - 2]],
      right: [candidates[candidates.length - 1]],
    };
  }
  return { left: [candidates[0]] };
}

/** 为首页新增的 SplitLayoutBlock / BentoGridBlock 生成符合 CustomBlockPlacementSchema 的物化声明。 */
function createContainerPlacement(
  blockType: "SplitLayoutBlock" | "BentoGridBlock",
  sections: readonly string[],
  hiddenBlocks: readonly string[],
  presentation: BlockPresentation,
  existingCustomBlocks: readonly CustomBlockPlacement[]
): CustomBlockPlacement {
  const baseId =
    blockType === "SplitLayoutBlock" ? "wizard-split-layout" : "wizard-bento-grid";
  const usedIds = new Set(existingCustomBlocks.map((item) => item.id));
  let id = baseId;
  let seq = 2;
  while (usedIds.has(id)) {
    id = `${baseId}-${seq}`;
    seq += 1;
  }
  const insertAfter = resolveContainerInsertAfter(sections, blockType);
  const cleanedPres = sanitizePresentation(presentation);

  if (blockType === "SplitLayoutBlock") {
    const ratio =
      cleanedPres.variant && VALID_SPLIT_RATIOS.has(cleanedPres.variant)
        ? cleanedPres.variant
        : "50-50";
    const slotBlocks = resolveSplitSlotBlocks(sections, hiddenBlocks);
    return {
      id,
      pageType: "home",
      blockType,
      ...(insertAfter ? { insertAfter } : {}),
      config: { ratio },
      ...(slotBlocks ? { slotBlocks } : {}),
      ...(Object.keys(cleanedPres).length > 0 ? { presentation: cleanedPres } : {}),
    };
  }

  return {
    id,
    pageType: "home",
    blockType,
    ...(insertAfter ? { insertAfter } : {}),
    ...(Object.keys(cleanedPres).length > 0 ? { presentation: cleanedPres } : {}),
  };
}

/** 同步首页布局容器对应的 custom_blocks（维护 insertAfter、ratio、slotBlocks 与 presentation，并清理已移除项）。 */
function syncContainerCustomBlocks(
  sections: readonly string[],
  hiddenBlocks: readonly string[],
  blockVariants: Record<string, BlockPresentation>,
  customBlocks: readonly CustomBlockPlacement[]
): CustomBlockPlacement[] {
  const sectionSet = new Set(sections);
  const next: CustomBlockPlacement[] = [];

  for (const item of customBlocks) {
    if (item.pageType === "home" && CONTAINER_BLOCK_TYPES.has(item.blockType)) {
      if (!sectionSet.has(item.blockType)) continue;
      const pres = sanitizePresentation(
        blockVariants[homeKey(item.blockType)] ??
          blockVariants[item.blockType] ??
          item.presentation ??
          {}
      );
      const insertAfter = resolveContainerInsertAfter(sections, item.blockType);
      const updated: CustomBlockPlacement = {
        ...item,
        ...(insertAfter ? { insertAfter } : {}),
      };
      if (Object.keys(pres).length > 0) {
        updated.presentation = pres;
      } else {
        delete updated.presentation;
      }
      if (item.blockType === "SplitLayoutBlock") {
        const nextRatio =
          pres.variant && VALID_SPLIT_RATIOS.has(pres.variant)
            ? pres.variant
            : typeof item.config?.ratio === "string" &&
                VALID_SPLIT_RATIOS.has(item.config.ratio)
              ? item.config.ratio
              : "50-50";
        updated.config = { ...(item.config ?? {}), ratio: nextRatio };

        const existingRefs = Object.values(item.slotBlocks ?? {}).flat();
        const hasValidSlotRef = existingRefs.some(
          (ref) =>
            sectionSet.has(ref) &&
            !PROTECTED_SLOT_SOURCE_BLOCKS.has(ref) &&
            !isBlockHidden(hiddenBlocks, ref)
        );
        if (!hasValidSlotRef) {
          const fallbackSlots = resolveSplitSlotBlocks(sections, hiddenBlocks);
          if (fallbackSlots) updated.slotBlocks = fallbackSlots;
        }
      }
      next.push(updated);
      continue;
    }
    next.push(item);
  }

  return next.slice(0, MAX_CUSTOM_BLOCKS);
}

/** 校验并同步更新整站架构的首页模块序列、显隐、变体与叙事编排。 */
function commitHomeArchitecture(
  architecture: WebDesignArchitecture,
  patch: {
    sections?: string[];
    hidden_blocks?: string[];
    block_variants?: Record<string, BlockPresentation>;
    custom_blocks?: WebDesignArchitecture["home_architecture"]["custom_blocks"];
    heroVariant?: HeroVariant;
    density?: WebDesignArchitecture["design_tokens"]["density"];
  }
): WebDesignArchitecture {
  const nextSections = (patch.sections ?? architecture.home_architecture.sections).slice(
    0,
    MAX_HOME_SECTIONS
  );
  const nextHidden = (patch.hidden_blocks ?? architecture.home_architecture.hidden_blocks).slice(
    0,
    20
  );
  const nextVariants = patch.block_variants ?? architecture.home_architecture.block_variants;
  const nextCustomBlocks = syncContainerCustomBlocks(
    nextSections,
    nextHidden,
    nextVariants,
    patch.custom_blocks ?? architecture.home_architecture.custom_blocks
  );
  const nextSteps = syncNarrativeSteps(
    nextSections,
    nextHidden,
    architecture.home_architecture.narrative_steps
  );

  const nextTokens = {
    ...architecture.design_tokens,
    ...(patch.heroVariant ? { heroVariant: patch.heroVariant } : {}),
    ...(patch.density ? { density: patch.density } : {}),
  };

  const nextGrammar = architecture.design_grammar
    ? {
        ...architecture.design_grammar,
        ...(patch.heroVariant ? { hero_style: patch.heroVariant } : {}),
        content_driven_sections: nextSections.filter(
          (blockType) => !isBlockHidden(nextHidden, blockType)
        ),
      }
    : undefined;

  return {
    ...architecture,
    design_tokens: nextTokens,
    ...(nextGrammar ? { design_grammar: nextGrammar } : {}),
    home_architecture: {
      ...architecture.home_architecture,
      sections: nextSections,
      hidden_blocks: nextHidden,
      block_variants: nextVariants,
      custom_blocks: nextCustomBlocks,
      narrative_steps: nextSteps,
    },
  };
}

/** 判断当前首页模块组合是否与某套 AI 智能拼接预设一致。 */
function detectActivePresetId(
  architecture: WebDesignArchitecture
): AiAssemblyPreset["id"] | null {
  const current = architecture.home_architecture.sections.join("|");
  const matched = AI_ASSEMBLY_PRESETS.find((preset) => preset.sections.join("|") === current);
  return matched ? matched.id : null;
}

/** 新建自动化站点向导第 3 步的「可视化选模块拼接」面板：支持拖拽排序、任意位插入、显隐/移除、单模块变体调优与 AI 智能拼接预设。 */
export function WizardModularAssembler({
  architecture,
  onChange,
  disabled = false,
}: WizardModularAssemblerProps) {
  const sections = architecture.home_architecture.sections;
  const hiddenBlocks = architecture.home_architecture.hidden_blocks;

  const [selectedBlock, setSelectedBlock] = useState<string>(sections[0] ?? "HeroMetricsBlock");
  const [dragFromIndex, setDragFromIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [pickerInsertIndex, setPickerInsertIndex] = useState<number | null>(null);
  const [presetCycleIndex, setPresetCycleIndex] = useState<number>(0);

  const activeBlockType = sections.includes(selectedBlock)
    ? selectedBlock
    : (sections[0] ?? "");
  const heroLockedFirst = sections[0] === "HeroMetricsBlock";
  const visibleCount = sections.filter(
    (blockType) => !isBlockHidden(hiddenBlocks, blockType)
  ).length;
  const canInsertMore = sections.length < MAX_HOME_SECTIONS;
  const activePresetId = useMemo(
    () => detectActivePresetId(architecture),
    [architecture]
  );

  const pickerItems = useMemo<ModularPickerItem[]>(() => {
    const customBlocksCount = architecture.home_architecture.custom_blocks.length;
    const splitSlotCandidates = resolveSplitSlotBlocks(sections, hiddenBlocks);

    return mergeLibraryWithCatalog(undefined, sections)
      .filter((item) => !HOME_DISALLOWED_PICKER_BLOCKS.has(item.blockType))
      .map((item) => {
        if (!CONTAINER_BLOCK_TYPES.has(item.blockType)) return item;
        if (customBlocksCount >= MAX_CUSTOM_BLOCKS) {
          return {
            ...item,
            available: false,
            reason: `自定义布局容器已达上限（最多 ${MAX_CUSTOM_BLOCKS} 个）`,
          };
        }
        if (item.blockType === "SplitLayoutBlock" && !splitSlotCandidates) {
          return {
            ...item,
            available: false,
            reason: "首页需至少保留 1 个可见非必选业务模块，方可并入双栏容器",
          };
        }
        return item;
      });
  }, [architecture.home_architecture.custom_blocks.length, hiddenBlocks, sections]);

  const selectedMeta = activeBlockType ? getModularBlockMeta(activeBlockType) : null;
  const selectedPresentation = activeBlockType
    ? readBlockPresentation(architecture, activeBlockType)
    : {};
  const selectedVariants = activeBlockType ? getBlockVariants(activeBlockType) : [];
  const selectedHidden = activeBlockType
    ? isBlockHidden(hiddenBlocks, activeBlockType)
    : false;
  const selectedRequired = activeBlockType
    ? isRequiredModularBlock(activeBlockType)
    : false;
  const selectedNarrative = architecture.home_architecture.narrative_steps.find(
    (step) => step.block_type === activeBlockType
  );

  /** 将指定索引的模块移动至目标索引，自动保护首屏模块固定在首位。 */
  const moveSection = (fromIdx: number, toIdx: number) => {
    if (disabled) return;
    if (fromIdx === toIdx || fromIdx < 0 || fromIdx >= sections.length) return;
    if (heroLockedFirst && (fromIdx === 0 || toIdx === 0)) return;
    const clampedTo = Math.max(heroLockedFirst ? 1 : 0, Math.min(toIdx, sections.length - 1));
    if (fromIdx === clampedTo) return;
    const nextSections = [...sections];
    const [moved] = nextSections.splice(fromIdx, 1);
    nextSections.splice(clampedTo, 0, moved);
    onChange(commitHomeArchitecture(architecture, { sections: nextSections }));
  };

  /** 切换非必选模块的首页显示或隐藏状态，同步写回 hidden_blocks。 */
  const toggleVisibility = (blockType: string) => {
    if (disabled || isRequiredModularBlock(blockType)) return;
    const scoped = homeKey(blockType);
    const currentlyHidden = isBlockHidden(hiddenBlocks, blockType);
    const nextHidden = currentlyHidden
      ? hiddenBlocks.filter((item) => item !== scoped && item !== blockType)
      : [...hiddenBlocks.filter((item) => item !== blockType), scoped];
    onChange(commitHomeArchitecture(architecture, { hidden_blocks: nextHidden }));
  };

  /** 移除非必选模块，同时保证首页至少保留 4 个模块并清理关联配置。 */
  const removeSection = (blockType: string) => {
    if (disabled || isRequiredModularBlock(blockType) || sections.length <= MIN_HOME_SECTIONS) {
      return;
    }
    const idx = sections.indexOf(blockType);
    if (idx < 0) return;
    const nextSections = sections.filter((item) => item !== blockType);
    const scoped = homeKey(blockType);
    const nextHidden = hiddenBlocks.filter((item) => item !== scoped && item !== blockType);
    const nextVariants = { ...architecture.home_architecture.block_variants };
    delete nextVariants[scoped];
    delete nextVariants[blockType];
    const nextCustomBlocks = architecture.home_architecture.custom_blocks.filter(
      (item) => !(item.pageType === "home" && item.blockType === blockType)
    );

    if (activeBlockType === blockType) {
      const fallback = nextSections[Math.max(0, idx - 1)] ?? nextSections[0] ?? "";
      setSelectedBlock(fallback);
    }

    onChange(
      commitHomeArchitecture(architecture, {
        sections: nextSections,
        hidden_blocks: nextHidden,
        block_variants: nextVariants,
        custom_blocks: nextCustomBlocks,
      })
    );
  };

  /** 在指定插槽位置插入新模块并初始化其默认视觉呈现参数。 */
  const handleInsertBlock = (blockType: string, item: ModularPickerItem) => {
    if (disabled || !canInsertMore || sections.includes(blockType)) return;
    const rawIdx = pickerInsertIndex ?? sections.length;
    const minIdx = heroLockedFirst ? 1 : 0;
    const insertIdx = Math.max(minIdx, Math.min(rawIdx, sections.length));

    const nextSections = [...sections];
    nextSections.splice(insertIdx, 0, blockType);

    const scoped = homeKey(blockType);
    const nextHidden = hiddenBlocks.filter((entry) => entry !== scoped && entry !== blockType);

    const nextVariants = { ...architecture.home_architecture.block_variants };
    const defaultPres = sanitizePresentation({
      variant: item.defaultPresentation.variant,
      tone: item.defaultPresentation.tone,
      columns: item.defaultPresentation.columns,
      mediaRatio: item.defaultPresentation.mediaRatio,
    });
    if (Object.keys(defaultPres).length > 0) {
      nextVariants[scoped] = defaultPres;
    }

    let nextCustomBlocks = [...architecture.home_architecture.custom_blocks];
    if (
      (blockType === "SplitLayoutBlock" || blockType === "BentoGridBlock") &&
      nextCustomBlocks.length < MAX_CUSTOM_BLOCKS
    ) {
      const hasHomePlacement = nextCustomBlocks.some(
        (entry) => entry.pageType === "home" && entry.blockType === blockType
      );
      if (!hasHomePlacement) {
        nextCustomBlocks.push(
          createContainerPlacement(
            blockType,
            nextSections,
            nextHidden,
            defaultPres,
            nextCustomBlocks
          )
        );
      }
    }

    setSelectedBlock(blockType);
    setPickerInsertIndex(null);
    onChange(
      commitHomeArchitecture(architecture, {
        sections: nextSections,
        hidden_blocks: nextHidden,
        block_variants: nextVariants,
        custom_blocks: nextCustomBlocks,
      })
    );
  };

  /** 更新当前选中模块的版式变体、色调、列数或画幅并写回 block_variants["home:<BlockType>"]。 */
  const updateSelectedPresentation = (patch: Partial<BlockPresentation>) => {
    if (disabled || !activeBlockType) return;
    const scoped = homeKey(activeBlockType);
    const current = readBlockPresentation(architecture, activeBlockType);
    const merged = sanitizePresentation({ ...current, ...patch });

    const nextVariants = { ...architecture.home_architecture.block_variants };
    delete nextVariants[activeBlockType];
    if (Object.keys(merged).length > 0) {
      nextVariants[scoped] = merged;
    } else {
      delete nextVariants[scoped];
    }

    let nextHeroVariant: HeroVariant | undefined;
    if (
      activeBlockType === "HeroMetricsBlock" &&
      merged.variant &&
      VALID_HERO_VARIANTS.has(merged.variant as HeroVariant)
    ) {
      nextHeroVariant = merged.variant as HeroVariant;
    }

    onChange(
      commitHomeArchitecture(architecture, {
        block_variants: nextVariants,
        ...(nextHeroVariant ? { heroVariant: nextHeroVariant } : {}),
      })
    );
  };

  /** 恢复当前选中模块为目录默认视觉呈现。 */
  const resetSelectedPresentation = () => {
    if (disabled || !activeBlockType || !selectedMeta) return;
    const defaultPres = sanitizePresentation({
      variant: selectedMeta.defaultPresentation.variant,
      tone: selectedMeta.defaultPresentation.tone,
      columns: selectedMeta.defaultPresentation.columns,
      mediaRatio: selectedMeta.defaultPresentation.mediaRatio,
    });
    const scoped = homeKey(activeBlockType);
    const nextVariants = { ...architecture.home_architecture.block_variants };
    delete nextVariants[activeBlockType];
    if (Object.keys(defaultPres).length > 0) {
      nextVariants[scoped] = defaultPres;
    } else {
      delete nextVariants[scoped];
    }
    const nextHeroVariant =
      activeBlockType === "HeroMetricsBlock" &&
      defaultPres.variant &&
      VALID_HERO_VARIANTS.has(defaultPres.variant as HeroVariant)
        ? (defaultPres.variant as HeroVariant)
        : undefined;

    onChange(
      commitHomeArchitecture(architecture, {
        block_variants: nextVariants,
        ...(nextHeroVariant ? { heroVariant: nextHeroVariant } : {}),
      })
    );
  };

  /** 一键套用指定的 AI 智能拼接推荐模块组合。 */
  const applyAiPreset = (preset: AiAssemblyPreset) => {
    if (disabled) return;
    const nextSections = [...preset.sections].slice(0, MAX_HOME_SECTIONS);
    const nextHidden = preset.hiddenBlocks
      .filter((blockType) => !nextSections.includes(blockType))
      .map((blockType) => (blockType.startsWith("home:") ? blockType : homeKey(blockType)));

    const nextVariants: Record<string, BlockPresentation> = {};
    for (const [blockType, rawPres] of Object.entries(preset.blockVariants)) {
      const cleaned = sanitizePresentation(rawPres);
      if (Object.keys(cleaned).length > 0) {
        const key = blockType.includes(":") ? blockType : homeKey(blockType);
        nextVariants[key] = cleaned;
      }
    }

    const heroVariantRaw = preset.blockVariants.HeroMetricsBlock?.variant;
    const nextHeroVariant =
      heroVariantRaw && VALID_HERO_VARIANTS.has(heroVariantRaw as HeroVariant)
        ? (heroVariantRaw as HeroVariant)
        : undefined;

    const nextCustomBlocks = architecture.home_architecture.custom_blocks.filter(
      (item) => item.pageType !== "home" || nextSections.includes(item.blockType)
    );

    const presetIdx = AI_ASSEMBLY_PRESETS.findIndex((item) => item.id === preset.id);
    if (presetIdx >= 0) setPresetCycleIndex(presetIdx);
    setSelectedBlock(nextSections[0] ?? "");

    onChange(
      commitHomeArchitecture(architecture, {
        sections: nextSections,
        hidden_blocks: nextHidden,
        block_variants: nextVariants,
        custom_blocks: nextCustomBlocks,
        density: preset.density,
        ...(nextHeroVariant ? { heroVariant: nextHeroVariant } : {}),
      })
    );
  };

  /** 按序轮换套用 3 套 AI 智能拼接预设。 */
  const cycleAiPreset = () => {
    const currentIdx = activePresetId
      ? AI_ASSEMBLY_PRESETS.findIndex((item) => item.id === activePresetId)
      : presetCycleIndex - 1;
    const nextIdx = (currentIdx + 1 + AI_ASSEMBLY_PRESETS.length) % AI_ASSEMBLY_PRESETS.length;
    applyAiPreset(AI_ASSEMBLY_PRESETS[nextIdx]);
  };

  /** 计算插入弹窗的顶部位置提示文案。 */
  const insertHintLabel = useMemo(() => {
    if (pickerInsertIndex === null) return undefined;
    if (pickerInsertIndex >= sections.length) return "将插入到首页末尾";
    const beforeType = sections[pickerInsertIndex - 1];
    if (beforeType) {
      return `将插入到「${getModularBlockMeta(beforeType).label}」下方`;
    }
    return `将插入到第 ${pickerInsertIndex + 1} 位`;
  }, [pickerInsertIndex, sections]);

  return (
    <div
      style={{
        marginTop: 16,
        paddingTop: 14,
        borderTop: "1px solid #e2e8f0",
      }}
    >
      {/* 顶部标题与 AI 智能拼接条 */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          marginBottom: 10,
        }}
      >
        <Space size={8} wrap>
          <strong style={{ fontSize: 13.5, color: "#0f172a" }}>
            可视化选模块拼接（首页）
          </strong>
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
            可见 {visibleCount} / 已拼 {sections.length} 屏
          </Tag>
          <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
            支持拖拽排序、任意位置插入与单模块版式微调（范围 {MIN_HOME_SECTIONS}–{MAX_HOME_SECTIONS} 屏）
          </Typography.Text>
        </Space>
        <Space size={8} wrap>
          <Button
            size="small"
            className="sf-mod-btn-ai"
            icon={<ThunderboltOutlined />}
            disabled={disabled}
            onClick={cycleAiPreset}
          >
            AI 智能拼接
          </Button>
          <Tooltip
            title={
              canInsertMore
                ? "在首页任意位置选择新模块插入"
                : `首页最多拼接 ${MAX_HOME_SECTIONS} 个模块`
            }
          >
            <Button
              size="small"
              type="primary"
              ghost
              icon={<PlusOutlined />}
              disabled={disabled || !canInsertMore}
              onClick={() => {
                const rfqIdx = sections.indexOf("RfqInquiryFormBlock");
                setPickerInsertIndex(rfqIdx > 0 ? rfqIdx : sections.length);
              }}
            >
              插入模块
            </Button>
          </Tooltip>
        </Space>
      </div>

      {/* 3 套 AI 推荐模块组合快选条 */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 8,
          marginBottom: 12,
        }}
      >
        {AI_ASSEMBLY_PRESETS.map((preset) => {
          const isCurrent = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              aria-pressed={isCurrent}
              onClick={() => applyAiPreset(preset)}
              style={{
                textAlign: "left",
                padding: "8px 10px",
                borderRadius: 8,
                border: isCurrent ? "1px solid #2563eb" : "1px solid #e2e8f0",
                background: isCurrent ? "#eff6ff" : "#f8fafc",
                boxShadow: isCurrent ? "0 0 0 1px #2563eb" : "none",
                cursor: disabled ? "not-allowed" : "pointer",
                opacity: disabled ? 0.55 : 1,
                fontFamily: "inherit",
                transition: "border-color 0.15s ease, background-color 0.15s ease",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                  marginBottom: 3,
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: isCurrent ? "#1d4ed8" : "#0f172a",
                  }}
                >
                  {preset.label}
                </span>
                <Tag
                  color={isCurrent ? "blue" : "default"}
                  style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}
                >
                  {preset.badge}
                </Tag>
              </div>
              <div
                style={{
                  fontSize: 11,
                  lineHeight: 1.4,
                  color: "#64748b",
                }}
              >
                {preset.description}
              </div>
            </button>
          );
        })}
      </div>

      {/* 左右双栏：左侧已拼接模块大纲 + 右侧选中模块检查器 */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.15fr) minmax(270px, 0.95fr)",
          gap: 14,
          alignItems: "start",
        }}
      >
        {/* 左侧：首页模块拼接列表 */}
        <div
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: 10,
            background: "#f8fafc",
            padding: 10,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 8,
            }}
          >
            <span style={{ fontSize: 11.5, fontWeight: 700, color: "#475569" }}>
              首页模块序列（拖拽手柄调序，悬停缝隙插入）
            </span>
            <span style={{ fontSize: 11, color: "#64748b" }}>
              共 {sections.length} 项
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {sections.map((blockType, idx) => {
              const meta = getModularBlockMeta(blockType);
              const pres = readBlockPresentation(architecture, blockType);
              const hidden = isBlockHidden(hiddenBlocks, blockType);
              const required = isRequiredModularBlock(blockType);
              const isSelected = activeBlockType === blockType;
              const isHeroRow = heroLockedFirst && idx === 0;
              const isDragTarget = dragOverIndex === idx && dragFromIndex !== idx;
              const variantLabel = pres.variant
                ? (MODULAR_VARIANT_LABELS[pres.variant] ?? pres.variant)
                : "标准结构";
              const toneLabel = pres.tone ? TONE_LABELS[pres.tone] : "默认底色";

              return (
                <React.Fragment key={blockType}>
                  <div
                    role="button"
                    tabIndex={0}
                    draggable={!disabled && !isHeroRow}
                    onClick={() => setSelectedBlock(blockType)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedBlock(blockType);
                      }
                    }}
                    onDragStart={(event) => {
                      if (disabled || isHeroRow) {
                        event.preventDefault();
                        return;
                      }
                      setDragFromIndex(idx);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", String(idx));
                    }}
                    onDragOver={(event) => {
                      if (disabled || dragFromIndex === null || isHeroRow) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      if (dragOverIndex !== idx) setDragOverIndex(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOverIndex === idx) setDragOverIndex(null);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDragOverIndex(null);
                      if (dragFromIndex !== null && !isHeroRow) {
                        moveSection(dragFromIndex, idx);
                      }
                      setDragFromIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragFromIndex(null);
                      setDragOverIndex(null);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "7px 8px",
                      borderRadius: 8,
                      border: isSelected
                        ? "1px solid #2563eb"
                        : "1px solid #e2e8f0",
                      borderTop: isDragTarget
                        ? "3px solid #2563eb"
                        : isSelected
                          ? "1px solid #2563eb"
                          : "1px solid #e2e8f0",
                      background: isSelected
                        ? "#eff6ff"
                        : hidden
                          ? "#f1f5f9"
                          : "#ffffff",
                      boxShadow: isSelected ? "0 0 0 1px #2563eb" : "none",
                      opacity: hidden ? 0.58 : 1,
                      cursor: disabled ? "not-allowed" : "pointer",
                      transition: "border-color 0.15s ease, background-color 0.15s ease",
                    }}
                  >
                    <Tooltip
                      title={isHeroRow ? "首屏固定排在第一位" : "按住拖拽排序"}
                    >
                      <span
                        className="sf-mod-drag-handle"
                        style={{
                          opacity: isHeroRow ? 0.3 : 1,
                          cursor: isHeroRow ? "default" : "grab",
                        }}
                        aria-hidden="true"
                      >
                        ⋮⋮
                      </span>
                    </Tooltip>

                    <BlockWireframeThumb
                      blockType={blockType}
                      size="sm"
                      active={isSelected}
                    />

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 5,
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: "#64748b",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          #{idx + 1}
                        </span>
                        <span
                          style={{
                            fontSize: 12.5,
                            fontWeight: 600,
                            color: "#0f172a",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {meta.label}
                        </span>
                        {required ? (
                          <Tag
                            color="geekblue"
                            style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}
                          >
                            必选
                          </Tag>
                        ) : null}
                        {hidden ? (
                          <Tag
                            color="default"
                            style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}
                          >
                            已隐藏
                          </Tag>
                        ) : null}
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#64748b",
                          marginTop: 1,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {variantLabel} · {toneLabel}
                        {pres.columns ? ` · ${pres.columns}列` : ""}
                        {pres.mediaRatio && pres.mediaRatio !== "auto"
                          ? ` · ${pres.mediaRatio}`
                          : ""}
                      </div>
                    </div>

                    <Space
                      size={2}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Tooltip title="上移">
                        <Button
                          type="text"
                          size="small"
                          aria-label={`上移 ${meta.label}`}
                          icon={<ArrowUpOutlined />}
                          disabled={
                            disabled ||
                            isHeroRow ||
                            idx === 0 ||
                            (heroLockedFirst && idx === 1)
                          }
                          onClick={() => moveSection(idx, idx - 1)}
                        />
                      </Tooltip>
                      <Tooltip title="下移">
                        <Button
                          type="text"
                          size="small"
                          aria-label={`下移 ${meta.label}`}
                          icon={<ArrowDownOutlined />}
                          disabled={
                            disabled || isHeroRow || idx === sections.length - 1
                          }
                          onClick={() => moveSection(idx, idx + 1)}
                        />
                      </Tooltip>
                      <Tooltip
                        title={
                          required
                            ? "首屏与询盘为站点必选模块，不可隐藏"
                            : hidden
                              ? "在首页显示此模块"
                              : "在首页暂时隐藏此模块"
                        }
                      >
                        <Button
                          type="text"
                          size="small"
                          aria-label={hidden ? `显示 ${meta.label}` : `隐藏 ${meta.label}`}
                          icon={hidden ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                          disabled={disabled || required}
                          onClick={() => toggleVisibility(blockType)}
                        />
                      </Tooltip>
                      <Tooltip
                        title={
                          required
                            ? "必选模块不可移除"
                            : sections.length <= MIN_HOME_SECTIONS
                              ? `首页至少保留 ${MIN_HOME_SECTIONS} 个模块`
                              : "从首页移除此模块"
                        }
                      >
                        <Button
                          type="text"
                          size="small"
                          danger
                          aria-label={`移除 ${meta.label}`}
                          icon={<DeleteOutlined />}
                          disabled={
                            disabled ||
                            required ||
                            sections.length <= MIN_HOME_SECTIONS
                          }
                          onClick={() => removeSection(blockType)}
                        />
                      </Tooltip>
                    </Space>
                  </div>

                  {/* 模块间任意位置「+ 插入模块」槽位 */}
                  {canInsertMore ? (
                    <div
                      className={`sf-mod-insert-slot ${
                        idx === sections.length - 1 ? "is-always-visible" : ""
                      }`}
                    >
                      <button
                        type="button"
                        className="sf-mod-insert-slot-btn"
                        disabled={disabled}
                        onClick={() => setPickerInsertIndex(idx + 1)}
                      >
                        + 插入模块
                      </button>
                    </div>
                  ) : null}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* 右侧：选中模块版式与呈现检查器 */}
        <div
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: 10,
            background: "#ffffff",
            padding: 12,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          {selectedMeta && activeBlockType ? (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  paddingBottom: 10,
                  borderBottom: "1px solid #f1f5f9",
                }}
              >
                <BlockWireframeThumb
                  blockType={activeBlockType}
                  size="md"
                  active
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      flexWrap: "wrap",
                    }}
                  >
                    <strong style={{ fontSize: 13.5, color: "#0f172a" }}>
                      {selectedMeta.label}
                    </strong>
                    <Tag
                      color={selectedMeta.category === "布局容器" ? "purple" : "blue"}
                      style={{ marginInlineEnd: 0, fontSize: 10.5 }}
                    >
                      {selectedMeta.category}
                    </Tag>
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "#64748b",
                      marginTop: 2,
                      lineHeight: 1.45,
                    }}
                  >
                    {selectedNarrative?.note ?? selectedMeta.description}
                  </div>
                </div>
              </div>

              {/* 版式变体快选 */}
              <div>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: "#475569",
                    marginBottom: 6,
                  }}
                >
                  版式变体（一键切换结构）
                </div>
                {selectedVariants.length > 0 ? (
                  <div className="sf-mod-variant-grid">
                    {selectedVariants.map((variant) => {
                      const pressed = selectedPresentation.variant === variant.id;
                      return (
                        <button
                          key={variant.id}
                          type="button"
                          disabled={disabled}
                          className="sf-mod-variant-pill"
                          aria-pressed={pressed}
                          onClick={() =>
                            updateSelectedPresentation({ variant: variant.id })
                          }
                        >
                          {variant.label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div
                    style={{
                      padding: "7px 10px",
                      borderRadius: 7,
                      background: "#f8fafc",
                      border: "1px dashed #cbd5e1",
                      fontSize: 11.5,
                      color: "#64748b",
                    }}
                  >
                    该模块采用标准语义化结构，可直接在下方调整色调、列数与画幅。
                  </div>
                )}
              </div>

              {/* 明暗色调（Tone）四色快选 */}
              <div>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: "#475569",
                    marginBottom: 6,
                  }}
                >
                  区块色调（Tone）
                </div>
                <div className="sf-mod-tone-swatches">
                  {MODULAR_TONE_OPTIONS.map((tone) => {
                    const active = (selectedPresentation.tone ?? "default") === tone.value;
                    return (
                      <button
                        key={tone.value}
                        type="button"
                        disabled={disabled}
                        className="sf-mod-tone-btn"
                        aria-pressed={active}
                        onClick={() =>
                          updateSelectedPresentation({ tone: tone.value })
                        }
                      >
                        <span
                          className="sf-mod-tone-dot"
                          style={{ background: tone.swatch }}
                        />
                        <span>{tone.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 网格列数 & 图片画幅 */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 10,
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: "#475569",
                      marginBottom: 5,
                    }}
                  >
                    网格列数
                  </div>
                  <Select<BlockPresentation["columns"]>
                    size="small"
                    style={{ width: "100%" }}
                    allowClear
                    placeholder="自动默认"
                    disabled={disabled}
                    value={selectedPresentation.columns}
                    options={MODULAR_COLUMNS_OPTIONS.map((opt) => ({
                      label: opt.label,
                      value: opt.value,
                    }))}
                    onChange={(val) =>
                      updateSelectedPresentation({ columns: val })
                    }
                  />
                </div>
                <div>
                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      color: "#475569",
                      marginBottom: 5,
                    }}
                  >
                    图片画幅
                  </div>
                  <Select<BlockPresentation["mediaRatio"]>
                    size="small"
                    style={{ width: "100%" }}
                    allowClear
                    placeholder="自动原比例"
                    disabled={disabled}
                    value={selectedPresentation.mediaRatio}
                    options={MODULAR_MEDIA_RATIO_OPTIONS.map((opt) => ({
                      label: opt.label,
                      value: opt.value,
                    }))}
                    onChange={(val) =>
                      updateSelectedPresentation({ mediaRatio: val })
                    }
                  />
                </div>
              </div>

              {/* 快捷操作行 */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingTop: 4,
                }}
              >
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  disabled={disabled}
                  onClick={resetSelectedPresentation}
                >
                  恢复模块默认样式
                </Button>
                {!selectedRequired ? (
                  <Button
                    size="small"
                    type={selectedHidden ? "primary" : "default"}
                    ghost={selectedHidden}
                    icon={selectedHidden ? <EyeOutlined /> : <EyeInvisibleOutlined />}
                    disabled={disabled}
                    onClick={() => toggleVisibility(activeBlockType)}
                  >
                    {selectedHidden ? "取消隐藏" : "暂时隐藏"}
                  </Button>
                ) : (
                  <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                    核心必选模块
                  </Tag>
                )}
              </div>

              {/* 事实源护栏说明 */}
              <div className="sf-mod-fact-guard">
                <strong>事实源护栏已开启：</strong>
                所有拼接顺序、显隐与 <code>block_variants</code> 实时写入建站架构，生成站点时自动绑定已核验企业档案（<code>dossier.json</code>），绝不编造参数。
              </div>
            </>
          ) : (
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              请从左侧首页模块列表中点击任意模块以调整版式、色调、列数与画幅。
            </Typography.Text>
          )}
        </div>
      </div>

      {/* 共享「选择模块插入」画廊弹窗 */}
      <ModularPickerModal
        open={pickerInsertIndex !== null}
        onClose={() => setPickerInsertIndex(null)}
        onSelect={handleInsertBlock}
        items={pickerItems}
        existingBlockTypes={sections}
        allowDuplicate={false}
        title="向首页插入新模块"
        insertHint={insertHintLabel}
      />
    </div>
  );
}
