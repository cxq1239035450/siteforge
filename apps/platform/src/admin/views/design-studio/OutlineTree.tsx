"use client";

import React from "react";
import { Button, Card, Space, Tabs, Tag, Tooltip, Typography } from "antd";
import {
  AppstoreOutlined,
  CaretDownOutlined,
  CaretRightOutlined,
  DeleteOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import type {
  BlockContentOverride,
  BlockPresentation,
  ChromeOverrides,
  CustomBlockPlacement,
  DesignStudioBlockItem,
  DesignStudioPageSummary,
  StudioTargetDescriptor,
} from "@siteforge/contracts";
import {
  MODULAR_CATEGORY_ORDER,
  type ModularPickerItem,
} from "../modular/ModularBlockCatalog";
import { BlockWireframeThumb } from "../modular/BlockWireframeThumb";
import {
  BLOCK_TYPE_LABELS,
  CHROME_OUTLINE_ITEMS,
  PAGE_TYPE_LABELS,
  TONE_LABELS,
} from "./studio-constants";
import { buildChromeDescriptor } from "./studio-helpers";
import { OutlineBlockNode } from "./OutlineBlockNode";

export interface OutlineTreeProps {
  canManage: boolean;
  layoutEditable: boolean;
  previewBaseUrl: string | null;
  effectiveLocale: string;
  activePage: DesignStudioPageSummary | null;
  topLevelBlocks: DesignStudioBlockItem[];
  childrenByParent: Map<string, DesignStudioBlockItem[]>;
  blockById: Map<string, DesignStudioBlockItem>;
  selectedTarget: StudioTargetDescriptor | null;
  selectedBlock: DesignStudioBlockItem | null;
  heroFirst: boolean;
  leftPanelTab: "outline" | "library";
  chromeSectionOpen: boolean;
  expandedBlockIds: Record<string, boolean>;
  dragOverIdx: number | null;
  chromeOverrides: ChromeOverrides;
  customBlocks: CustomBlockPlacement[];
  hiddenBlocks: string[];
  blockVariants: Record<string, BlockPresentation>;
  blockOverrides: Record<string, BlockContentOverride>;
  mergedLibraryItems: ModularPickerItem[];
  onLeftPanelTabChange: (tab: "outline" | "library") => void;
  onToggleChromeSection: () => void;
  onToggleBlockExpanded: (blockId: string) => void;
  onDragOverIdxChange: (idx: number | null) => void;
  onSelectTarget: (
    target: StudioTargetDescriptor,
    options?: { slideIndex?: number; scroll?: boolean }
  ) => void;
  onMoveBlockOrder: (from: number, to: number) => void;
  onToggleBlockHidden: (blockId: string, hide: boolean) => void;
  onDeleteOutlineBlock: (block: DesignStudioBlockItem) => void;
  onRemoveCustomBlock: (customId: string) => void;
  onOpenModularPicker: (insertAfterBlockType?: string, insertHint?: string) => void;
  onAddLibraryBlock: (
    blockType: string,
    item?: ModularPickerItem,
    explicitInsertAfter?: string
  ) => void;
}

/** 左栏模块拼接工作栏：切换页面大纲树与按分类组织的模块积木库。 */
export function OutlineTree({
  canManage,
  layoutEditable,
  previewBaseUrl,
  effectiveLocale,
  activePage,
  topLevelBlocks,
  childrenByParent,
  blockById,
  selectedTarget,
  selectedBlock,
  heroFirst,
  leftPanelTab,
  chromeSectionOpen,
  expandedBlockIds,
  dragOverIdx,
  chromeOverrides,
  customBlocks,
  hiddenBlocks,
  blockVariants,
  blockOverrides,
  mergedLibraryItems,
  onLeftPanelTabChange,
  onToggleChromeSection,
  onToggleBlockExpanded,
  onDragOverIdxChange,
  onSelectTarget,
  onMoveBlockOrder,
  onToggleBlockHidden,
  onDeleteOutlineBlock,
  onRemoveCustomBlock,
  onOpenModularPicker,
  onAddLibraryBlock,
}: OutlineTreeProps) {
  return (
    <Card
      size="small"
      className="design-studio-outline"
      title={
        <Space size={6}>
          <span>模块拼接工作栏</span>
          <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
            {topLevelBlocks.length} 屏
          </Tag>
        </Space>
      }
      extra={
        canManage ? (
          <Button
            type="primary"
            size="small"
            icon={<PlusOutlined />}
            onClick={() =>
              onOpenModularPicker(
                selectedBlock && selectedBlock.block_type !== "RfqInquiryFormBlock"
                  ? selectedBlock.block_type
                  : undefined,
                selectedBlock
                  ? `插入到「${BLOCK_TYPE_LABELS[selectedBlock.block_type] ?? selectedBlock.block_type}」下方`
                  : "添加到当前页面"
              )
            }
          >
            添模块
          </Button>
        ) : null
      }
    >
      <Tabs
        size="small"
        activeKey={leftPanelTab}
        onChange={(key) => onLeftPanelTabChange(key as "outline" | "library")}
        items={[
          {
            key: "outline",
            label: "页面大纲",
            children: (
              <>
                <div style={{ marginBottom: 12 }}>
                  <button
                    type="button"
                    onClick={onToggleChromeSection}
                    aria-expanded={chromeSectionOpen}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      width: "100%",
                      padding: "4px 2px",
                      border: 0,
                      background: "transparent",
                      cursor: "pointer",
                      fontSize: 12,
                      fontWeight: 600,
                      color: "#334155",
                    }}
                  >
                    <Space size={5}>
                      {chromeSectionOpen ? <CaretDownOutlined /> : <CaretRightOutlined />}
                      <AppstoreOutlined />
                      <span>页头与页脚横幅</span>
                    </Space>
                    <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                      {CHROME_OUTLINE_ITEMS.length} 项
                    </Typography.Text>
                  </button>

                  {chromeSectionOpen ? (
                    <div className="design-studio-block-list" style={{ marginTop: 6 }}>
                      {CHROME_OUTLINE_ITEMS.map((item) => {
                        const isSelected =
                          selectedTarget?.kind === "chrome" &&
                          selectedTarget.target_id === item.target_id;
                        const isDisabled =
                          (item.target_id === "chrome:utility-banner" &&
                            chromeOverrides.utilityBanner?.enabled === false) ||
                          (item.target_id === "chrome:footer-cta" &&
                            chromeOverrides.footerCta?.enabled === false);
                        const tone =
                          item.target_id === "chrome:utility-banner"
                            ? chromeOverrides.utilityBanner?.tone
                            : item.target_id === "chrome:footer-cta"
                              ? chromeOverrides.footerCta?.tone
                              : undefined;

                        return (
                          <div
                            key={item.target_id}
                            className={`design-studio-block-item ${isSelected ? "is-selected" : ""} ${isDisabled ? "is-hidden" : ""}`}
                            style={{ padding: "6px 8px" }}
                            onClick={() => {
                              if (!activePage) return;
                              onSelectTarget(
                                buildChromeDescriptor(
                                  item.target_id,
                                  activePage.route,
                                  activePage.locale
                                )
                              );
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                if (!activePage) return;
                                onSelectTarget(
                                  buildChromeDescriptor(
                                    item.target_id,
                                    activePage.route,
                                    activePage.locale
                                  )
                                );
                              }
                            }}
                          >
                            <div className="design-studio-block-meta">
                              <Space size={5} wrap>
                                <Tag color="gold" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                  页头/页脚
                                </Tag>
                                <strong style={{ fontSize: 12.5 }}>{item.label}</strong>
                                {isDisabled ? (
                                  <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>已隐藏</Tag>
                                ) : null}
                                {tone ? (
                                  <Tag color="geekblue" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                                    {TONE_LABELS[tone] ?? tone}
                                  </Tag>
                                ) : null}
                              </Space>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                {customBlocks.filter((c) => c.pageType === activePage?.page_type).length > 0 ? (
                  <div style={{ marginBottom: 10 }}>
                    <div className="design-studio-field-label">自定义插入的扩展区块 / 容器</div>
                    <Space direction="vertical" size={6} style={{ width: "100%" }}>
                      {customBlocks
                        .filter((c) => c.pageType === activePage?.page_type)
                        .map((item) => (
                          <div key={item.id} className="design-studio-block-item">
                            <div className="design-studio-block-meta">
                              <Space size={4} wrap>
                                <strong>
                                  {BLOCK_TYPE_LABELS[item.blockType] ?? item.blockType}
                                </strong>
                                <Tag color="purple" className="design-studio-custom-badge">
                                  自定义
                                </Tag>
                                <Tooltip title={`自定义区块标识：${item.id}`}>
                                  <Tag
                                    style={{
                                      marginInlineEnd: 0,
                                      fontSize: 10,
                                      color: "#64748b",
                                      cursor: "help",
                                    }}
                                  >
                                    技术标识
                                  </Tag>
                                </Tooltip>
                              </Space>
                            </div>
                            {canManage ? (
                              <Button
                                type="text"
                                danger
                                size="small"
                                aria-label="移除自定义区块"
                                icon={<DeleteOutlined />}
                                onClick={() => onRemoveCustomBlock(item.id)}
                              />
                            ) : null}
                          </div>
                        ))}
                    </Space>
                  </div>
                ) : null}

                <div className="design-studio-field-label">
                  当前页模块（
                  {activePage
                    ? PAGE_TYPE_LABELS[activePage.page_type] ?? activePage.page_type
                    : "当前页"}
                  ）· 支持拖拽排序
                </div>
                <div className="design-studio-block-list">
                  {topLevelBlocks.map((block, idx) => (
                    <OutlineBlockNode
                      key={block.block_id}
                      block={block}
                      idx={idx}
                      isTopLevel
                      canManage={canManage}
                      layoutEditable={layoutEditable}
                      previewBaseUrl={previewBaseUrl}
                      effectiveLocale={effectiveLocale}
                      activePage={activePage}
                      topLevelCount={topLevelBlocks.length}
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
              </>
            ),
          },
          {
            key: "library",
            label: "+ 模块积木库",
            children: (
              <div>
                <Typography.Paragraph
                  type="secondary"
                  style={{ fontSize: 11.5, margin: "0 0 8px" }}
                >
                  点击任意模块卡片即可直接拼接到当前选中模块下方，自动绑定已核验企业事实源。
                </Typography.Paragraph>
                {MODULAR_CATEGORY_ORDER.map((cat) => {
                  const catItems = mergedLibraryItems.filter((item) => item.category === cat);
                  if (catItems.length === 0) return null;
                  return (
                    <div key={cat}>
                      <div className="sf-mod-lib-group-title">{cat}</div>
                      <div className="sf-mod-lib-list">
                        {catItems.map((item) => {
                          const disabled = !canManage || !item.available;
                          return (
                            <button
                              key={item.blockType}
                              type="button"
                              disabled={disabled}
                              className={`sf-mod-lib-card ${disabled ? "is-disabled" : ""}`}
                              onClick={() =>
                                onAddLibraryBlock(
                                  item.blockType,
                                  item,
                                  selectedBlock &&
                                    selectedBlock.block_type !== "RfqInquiryFormBlock"
                                    ? selectedBlock.block_type
                                    : undefined
                                )
                              }
                            >
                              <BlockWireframeThumb
                                blockType={item.blockType}
                                wireframeKind={item.wireframeKind}
                              />
                              <div style={{ minWidth: 0 }}>
                                <div className="sf-mod-lib-card-title">
                                  <span>{item.label}</span>
                                  {!item.available ? (
                                    <Tag
                                      color="warning"
                                      style={{
                                        marginInlineEnd: 0,
                                        fontSize: 10,
                                        lineHeight: "15px",
                                      }}
                                    >
                                      待补档案
                                    </Tag>
                                  ) : null}
                                </div>
                                <div className="sf-mod-lib-card-desc">{item.description}</div>
                                {!item.available && item.reason ? (
                                  <div className="sf-mod-lib-card-reason">{item.reason}</div>
                                ) : null}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ),
          },
        ]}
      />
    </Card>
  );
}
