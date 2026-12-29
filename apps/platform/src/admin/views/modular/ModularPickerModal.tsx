"use client";

import React, { useMemo, useState } from "react";
import { Empty, Input, Modal, Segmented, Space, Tag, Typography } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import {
  MODULAR_CATEGORY_ORDER,
  mergeLibraryWithCatalog,
  type ModularBlockCategory,
  type ModularPickerItem,
} from "./ModularBlockCatalog";
import { BlockWireframeThumb } from "./BlockWireframeThumb";
import "./modular-builder.css";

export interface ModularPickerModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (blockType: string, item: ModularPickerItem) => void;
  items?: readonly ModularPickerItem[];
  existingBlockTypes?: readonly string[];
  title?: string;
  subtitle?: string;
  insertHint?: string;
  allowDuplicate?: boolean;
}

/** 带微型线框缩略图与分类筛选的「选择模块插入」可视化画廊弹窗（设计台与新建向导共用）。 */
export function ModularPickerModal({
  open,
  onClose,
  onSelect,
  items,
  existingBlockTypes,
  title = "选择要拼接的页面模块",
  subtitle = "点击任意模块即可插入当前位置，所有产品参数、认证与联系信息自动绑定已核验的企业事实源（dossier.json）。",
  insertHint,
  allowDuplicate = true,
}: ModularPickerModalProps) {
  const [category, setCategory] = useState<"all" | ModularBlockCategory>("all");
  const [keyword, setKeyword] = useState("");

  const resolvedItems = useMemo(() => {
    const base =
      items && items.length > 0
        ? items.map((item) => ({
            ...item,
            alreadyAdded:
              item.alreadyAdded ??
              Boolean(existingBlockTypes?.includes(item.blockType)),
          }))
        : mergeLibraryWithCatalog(undefined, existingBlockTypes);
    return base;
  }, [items, existingBlockTypes]);

  const categoriesPresent = useMemo(() => {
    const present = new Set(resolvedItems.map((item) => item.category));
    return MODULAR_CATEGORY_ORDER.filter((cat) => present.has(cat));
  }, [resolvedItems]);

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return resolvedItems.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.blockType.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [resolvedItems, category, keyword]);

  /** 选定目标模块后关闭画廊并通知调用方在指定位置插入。 */
  const handlePick = (item: ModularPickerItem) => {
    if (!item.available) return;
    if (!allowDuplicate && item.alreadyAdded) return;
    onSelect(item.blockType, item);
    onClose();
  };

  return (
    <Modal
      title={
        <Space size={8} wrap>
          <span>{title}</span>
          {insertHint ? (
            <Tag color="blue" style={{ marginInlineEnd: 0, fontWeight: 500 }}>
              {insertHint}
            </Tag>
          ) : null}
        </Space>
      }
      open={open}
      onCancel={onClose}
      footer={null}
      width={760}
      destroyOnClose
    >
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12.5 }}>
          {subtitle}
        </Typography.Paragraph>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <Segmented
            size="small"
            value={category}
            onChange={(val) => setCategory(val as "all" | ModularBlockCategory)}
            options={[
              { label: `全部 (${resolvedItems.length})`, value: "all" },
              ...categoriesPresent.map((cat) => ({ label: cat, value: cat })),
            ]}
          />
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
            placeholder="搜索模块名称或用途..."
            style={{ width: 200 }}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </div>

        {filteredItems.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="当前筛选条件下暂无匹配模块"
          />
        ) : (
          <div className="sf-mod-picker-grid">
            {filteredItems.map((item) => {
              const disabled = !item.available || (!allowDuplicate && Boolean(item.alreadyAdded));
              return (
                <button
                  key={item.blockType}
                  type="button"
                  disabled={disabled}
                  className={`sf-mod-lib-card ${disabled ? "is-disabled" : ""}`}
                  onClick={() => handlePick(item)}
                >
                  <BlockWireframeThumb
                    blockType={item.blockType}
                    wireframeKind={item.wireframeKind}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="sf-mod-lib-card-title">
                      <span>{item.label}</span>
                      <Tag
                        color={item.category === "布局容器" ? "purple" : "default"}
                        style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}
                      >
                        {item.category}
                      </Tag>
                      {item.alreadyAdded ? (
                        <Tag
                          color="blue"
                          style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}
                        >
                          已在页面
                        </Tag>
                      ) : null}
                      {!item.available ? (
                        <Tag
                          color="warning"
                          style={{ marginInlineEnd: 0, fontSize: 10, lineHeight: "16px" }}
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
        )}
      </Space>
    </Modal>
  );
}
