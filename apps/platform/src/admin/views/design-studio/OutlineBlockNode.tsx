"use client";

import React from "react";
import { Button, Space, Tag, Tooltip, Typography } from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CaretDownOutlined,
  CaretRightOutlined,
  DeleteOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  LockOutlined,
} from "@ant-design/icons";
import {
  deriveCanonicalSlideKey,
  type BlockContentOverride,
  type BlockPresentation,
  type DesignStudioBlockItem,
  type DesignStudioPageSummary,
  type StudioTargetDescriptor,
} from "@siteforge/contracts";
import { getModularBlockMeta, isRequiredModularBlock } from "../modular/ModularBlockCatalog";
import { BLOCK_TYPE_LABELS, SLOT_LABELS, TONE_LABELS, VARIANT_LABELS } from "./studio-constants";
import {
  buildBlockDescriptor,
  buildSubitemDescriptor,
  isBlockHiddenForPage,
  resolveBlockCanonicalKey,
  resolveBlockPresentationForPage,
  resolveBlockTargetId,
  resolveMergedBlockOverride,
} from "./studio-helpers";

export interface OutlineBlockNodeProps {
  block: DesignStudioBlockItem;
  idx: number;
  isTopLevel: boolean;
  canManage: boolean;
  layoutEditable: boolean;
  previewBaseUrl: string | null;
  effectiveLocale: string;
  activePage: DesignStudioPageSummary | null;
  topLevelCount: number;
  childrenByParent: Map<string, DesignStudioBlockItem[]>;
  blockById: Map<string, DesignStudioBlockItem>;
  selectedTarget: StudioTargetDescriptor | null;
  heroFirst: boolean;
  expandedBlockIds: Record<string, boolean>;
  dragOverIdx: number | null;
  hiddenBlocks: string[];
  blockVariants: Record<string, BlockPresentation>;
  blockOverrides: Record<string, BlockContentOverride>;
  onToggleBlockExpanded: (blockId: string) => void;
  onDragOverIdxChange: (idx: number | null) => void;
  onSelectTarget: (
    target: StudioTargetDescriptor,
    options?: { slideIndex?: number; scroll?: boolean }
  ) => void;
  onMoveBlockOrder: (from: number, to: number) => void;
  onToggleBlockHidden: (blockId: string, hide: boolean) => void;
  onDeleteOutlineBlock: (block: DesignStudioBlockItem) => void;
  onOpenModularPicker: (insertAfterBlockType?: string, insertHint?: string) => void;
}

/** 可递归缩进渲染的单区块大纲节点（支持拖拽排序、嵌套槽位子区块与 Hero 轮播单帧展开）。 */
export function OutlineBlockNode({
  block,
  idx,
  isTopLevel,
  canManage,
  layoutEditable,
  previewBaseUrl,
  effectiveLocale,
  activePage,
  topLevelCount,
  childrenByParent,
  blockById,
  selectedTarget,
  heroFirst,
  expandedBlockIds,
  dragOverIdx,
  hiddenBlocks,
  blockVariants,
  blockOverrides,
  onToggleBlockExpanded,
  onDragOverIdxChange,
  onSelectTarget,
  onMoveBlockOrder,
  onToggleBlockHidden,
  onDeleteOutlineBlock,
  onOpenModularPicker,
}: OutlineBlockNodeProps) {
  const parentBlock = block.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
  const blockTargetId = resolveBlockTargetId(block);
  const canonical = resolveBlockCanonicalKey(block, effectiveLocale, parentBlock);
  const isSelected =
    selectedTarget?.kind === "block" &&
    (selectedTarget.target_id === blockTargetId || selectedTarget.target_id === block.block_id);
  const isHidden = isBlockHiddenForPage(
    block,
    activePage?.page_type,
    hiddenBlocks,
    blockTargetId,
    canonical
  );
  const pres = resolveBlockPresentationForPage(
    block,
    activePage?.page_type,
    blockVariants,
    blockTargetId,
    canonical
  );
  const childBlocks = childrenByParent.get(block.block_id) ?? [];
  const subitems = block.subitems ?? [];
  const hasNested = childBlocks.length > 0 || subitems.length > 0;
  const isExpanded = expandedBlockIds[block.block_id] ?? false;
  const blockMergedOverride = resolveMergedBlockOverride(
    blockOverrides,
    blockTargetId,
    canonical,
    block.block_id
  );

  const isTopDraggable = isTopLevel && canManage && layoutEditable && !(heroFirst && idx === 0);
  const canDeleteBlock =
    isTopLevel &&
    canManage &&
    !block.locked &&
    !isRequiredModularBlock(block.block_type) &&
    block.block_type !== "ProductSpecTableBlock";
  const blockDisplayLabel =
    BLOCK_TYPE_LABELS[block.block_type] ?? getModularBlockMeta(block.block_type).label;

  return (
    <div
      style={{
        marginInlineStart: isTopLevel ? 0 : 14,
        borderInlineStart: isTopLevel ? undefined : "2px solid #e2e8f0",
        paddingInlineStart: isTopLevel ? 0 : 8,
      }}
    >
      <div
        draggable={isTopDraggable}
        onDragStart={(e) => {
          if (isTopLevel) {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("application/x-siteforge-block", String(idx));
          }
        }}
        onDragOver={(e) => {
          if (isTopLevel && e.dataTransfer.types.includes("application/x-siteforge-block")) {
            e.preventDefault();
            if (dragOverIdx !== idx) onDragOverIdxChange(idx);
          }
        }}
        onDragLeave={() => {
          if (dragOverIdx === idx) onDragOverIdxChange(null);
        }}
        onDragEnd={() => onDragOverIdxChange(null)}
        onDrop={(e) => {
          if (!isTopLevel) return;
          e.preventDefault();
          onDragOverIdxChange(null);
          const from = e.dataTransfer.getData("application/x-siteforge-block");
          if (from) onMoveBlockOrder(Number(from), idx);
        }}
        className={`design-studio-block-item ${isSelected ? "is-selected" : ""} ${isHidden ? "is-hidden" : ""} ${isTopLevel && dragOverIdx === idx ? "is-drag-over" : ""}`}
        onClick={() => {
          if (!activePage) return;
          onSelectTarget(
            buildBlockDescriptor(block, activePage.route, activePage.locale, parentBlock)
          );
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (!activePage) return;
            onSelectTarget(
              buildBlockDescriptor(block, activePage.route, activePage.locale, parentBlock)
            );
          }
        }}
      >
        {isTopDraggable ? (
          <span className="sf-mod-drag-handle" aria-hidden="true" title="按住拖拽排序">
            ⋮⋮
          </span>
        ) : null}
        <div className="design-studio-block-meta">
          <Space size={5} wrap>
            {hasNested ? (
              <Button
                type="text"
                size="small"
                style={{ width: 20, height: 20, padding: 0 }}
                aria-label={isExpanded ? "收起子级" : "展开子级"}
                aria-expanded={isExpanded}
                icon={isExpanded ? <CaretDownOutlined /> : <CaretRightOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleBlockExpanded(block.block_id);
                }}
              />
            ) : null}
            {block.slot_name ? (
              <Tag color="purple" style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}>
                {SLOT_LABELS[block.slot_name] ?? block.slot_name}
              </Tag>
            ) : null}
            <strong>{blockDisplayLabel}</strong>
            {block.locked ? (
              <Tooltip title="核心事实/转化区块禁止隐藏或删除">
                <LockOutlined style={{ color: "#94a3b8", fontSize: 12 }} />
              </Tooltip>
            ) : null}
          </Space>
          <Typography.Text type="secondary" ellipsis style={{ fontSize: 12 }}>
            {block.heading}
          </Typography.Text>
          <Space size={4} wrap>
            {pres.variant ? (
              <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>
                {VARIANT_LABELS[pres.variant] ?? pres.variant}
              </Tag>
            ) : null}
            {pres.tone && pres.tone !== "default" ? (
              <Tag color="geekblue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                {TONE_LABELS[pres.tone] ?? pres.tone}
              </Tag>
            ) : null}
            {subitems.length > 0 ? (
              <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                {subitems.length} 帧
              </Tag>
            ) : null}
            {childBlocks.length > 0 ? (
              <Tag color="purple" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                {childBlocks.length} 子区块
              </Tag>
            ) : null}
          </Space>
        </div>

        {canManage ? (
          <Space size={2} onClick={(e) => e.stopPropagation()}>
            {isTopLevel && layoutEditable ? (
              <>
                <Button
                  type="text"
                  size="small"
                  aria-label="上移区块"
                  disabled={idx === 0 || (heroFirst && idx <= 1)}
                  icon={<ArrowUpOutlined />}
                  onClick={() => onMoveBlockOrder(idx, idx - 1)}
                />
                <Button
                  type="text"
                  size="small"
                  aria-label="下移区块"
                  disabled={idx === topLevelCount - 1 || (heroFirst && idx === 0)}
                  icon={<ArrowDownOutlined />}
                  onClick={() => onMoveBlockOrder(idx, idx + 1)}
                />
              </>
            ) : null}
            {!block.locked ? (
              <Tooltip title={isHidden ? "恢复显示该区块" : "隐藏该区块"}>
                <Button
                  type="text"
                  size="small"
                  aria-label={isHidden ? "恢复显示该区块" : "隐藏该区块"}
                  icon={isHidden ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                  onClick={() => onToggleBlockHidden(block.block_id, !isHidden)}
                />
              </Tooltip>
            ) : null}
            {canDeleteBlock ? (
              <Tooltip title="从当前页面移除该模块">
                <Button
                  type="text"
                  danger
                  size="small"
                  aria-label="删除模块"
                  icon={<DeleteOutlined />}
                  onClick={() => onDeleteOutlineBlock(block)}
                />
              </Tooltip>
            ) : null}
          </Space>
        ) : null}
      </div>

      {isTopLevel && canManage ? (
        <div className={`sf-mod-insert-slot ${idx === topLevelCount - 1 ? "is-always-visible" : ""}`}>
          <button
            type="button"
            className="sf-mod-insert-slot-btn"
            onClick={() =>
              onOpenModularPicker(block.block_type, `插入到「${blockDisplayLabel}」下方`)
            }
          >
            + 在此插入模块
          </button>
        </div>
      ) : null}

      {isExpanded && childBlocks.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
          {childBlocks.map((child, childIdx) => (
            <OutlineBlockNode
              key={child.block_id}
              block={child}
              idx={childIdx}
              isTopLevel={false}
              canManage={canManage}
              layoutEditable={layoutEditable}
              previewBaseUrl={previewBaseUrl}
              effectiveLocale={effectiveLocale}
              activePage={activePage}
              topLevelCount={topLevelCount}
              childrenByParent={childrenByParent}
              blockById={blockById}
              selectedTarget={selectedTarget}
              heroFirst={heroFirst}
              expandedBlockIds={expandedBlockIds}
              dragOverIdx={dragOverIdx}
              hiddenBlocks={hiddenBlocks}
              blockVariants={blockVariants}
              blockOverrides={blockOverrides}
              onToggleBlockExpanded={onToggleBlockExpanded}
              onDragOverIdxChange={onDragOverIdxChange}
              onSelectTarget={onSelectTarget}
              onMoveBlockOrder={onMoveBlockOrder}
              onToggleBlockHidden={onToggleBlockHidden}
              onDeleteOutlineBlock={onDeleteOutlineBlock}
              onOpenModularPicker={onOpenModularPicker}
            />
          ))}
        </div>
      ) : null}

      {isExpanded && subitems.length > 0 ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 5,
            marginTop: 6,
            marginInlineStart: 14,
            borderInlineStart: "2px solid #bfdbfe",
            paddingInlineStart: 8,
          }}
        >
          {subitems.map((sub) => {
            const subSelected =
              selectedTarget?.kind === "subitem" && selectedTarget.target_id === sub.subitem_id;
            const sKey =
              sub.slide_key ??
              (sub.slide_id ? deriveCanonicalSlideKey(sub.slide_id, effectiveLocale) : "");
            const slideOverrideEntry = sKey
              ? blockMergedOverride.slides?.find((item) => item.slideKey === sKey)
              : undefined;
            const subHidden = slideOverrideEntry?.hidden ?? sub.hidden ?? false;
            const resolvedImgPath = slideOverrideEntry?.imagePath ?? sub.image_path;
            const thumbUrl =
              resolvedImgPath && previewBaseUrl && resolvedImgPath.startsWith("/media/")
                ? `${previewBaseUrl}${resolvedImgPath}`
                : undefined;

            return (
              <div
                key={sub.subitem_id}
                className={`design-studio-block-item ${subSelected ? "is-selected" : ""} ${subHidden ? "is-hidden" : ""}`}
                style={{ padding: "6px 8px" }}
                onClick={() => {
                  if (!activePage) return;
                  onSelectTarget(
                    buildSubitemDescriptor(block, sub, activePage.route, activePage.locale),
                    { slideIndex: sub.order }
                  );
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    if (!activePage) return;
                    onSelectTarget(
                      buildSubitemDescriptor(block, sub, activePage.route, activePage.locale),
                      { slideIndex: sub.order }
                    );
                  }
                }}
              >
                {thumbUrl ? (
                  <img
                    src={thumbUrl}
                    alt={sub.label}
                    style={{
                      width: 34,
                      height: 24,
                      objectFit: "cover",
                      borderRadius: 4,
                      flex: "none",
                      border: "1px solid #e2e8f0",
                    }}
                  />
                ) : null}
                <div className="design-studio-block-meta">
                  <Space size={4} wrap>
                    <Tag
                      color={sub.subitem_type === "hero-slide" ? "blue" : "cyan"}
                      style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}
                    >
                      {sub.subitem_type === "hero-slide" ? `第 ${sub.order + 1} 帧` : "单元格"}
                    </Tag>
                    <Typography.Text strong style={{ fontSize: 12 }} ellipsis>
                      {sub.label}
                    </Typography.Text>
                    {subHidden ? <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>已隐藏</Tag> : null}
                  </Space>
                  {sub.headline ? (
                    <Typography.Text type="secondary" ellipsis style={{ fontSize: 11 }}>
                      {sub.headline}
                    </Typography.Text>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
