"use client";

import React from "react";
import { Button, Input, Slider, Space, Switch, Tag, Tooltip, Typography } from "antd";
import { PictureOutlined } from "@ant-design/icons";
import type {
  DesignStudioBlockItem,
  DesignStudioBlockSubitem,
  DesignStudioPageSummary,
  HeroSlideOverride,
  StudioTargetDescriptor,
} from "@siteforge/contracts";
import { BLOCK_TYPE_LABELS, type MediaPickerTarget } from "./studio-constants";
import { buildBlockDescriptor, isValidInternalHref } from "./studio-helpers";

export interface InspectorSubitemSectionProps {
  canManage: boolean;
  effectiveLocale: string;
  previewBaseUrl: string | null;
  activePage: DesignStudioPageSummary | null;
  selectedTarget: StudioTargetDescriptor;
  selectedBlock: DesignStudioBlockItem;
  selectedSubitem: DesignStudioBlockSubitem | null;
  selectedCanonicalKey: string;
  activeSlideKey: string | undefined;
  currentSlideOverride: HeroSlideOverride | undefined;
  allLocalesCopyHint: React.ReactNode;
  onUpdateHeroSlideOverride: (
    heroBlockId: string,
    heroCanonicalKey: string,
    slideKey: string,
    updater: (current: HeroSlideOverride) => HeroSlideOverride
  ) => void;
  onSelectTarget: (target: StudioTargetDescriptor) => void;
  onOpenMediaPicker: (target: MediaPickerTarget) => void;
}

/** 渲染 Hero 轮播单帧与 Bento 嵌套子单元专属检查器。 */
export function InspectorSubitemSection({
  canManage,
  effectiveLocale,
  previewBaseUrl,
  activePage,
  selectedTarget,
  selectedBlock,
  selectedSubitem,
  selectedCanonicalKey,
  activeSlideKey,
  currentSlideOverride,
  allLocalesCopyHint,
  onUpdateHeroSlideOverride,
  onSelectTarget,
  onOpenMediaPicker,
}: InspectorSubitemSectionProps) {
  if (selectedTarget.target_type !== "hero-slide" || !activeSlideKey) {
    return (
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          已选中嵌套子单元「{selectedTarget.label}」。可点击下方返回父级区块调整网格排版，或直接发起 AI 局部改版。
        </Typography.Text>
        <Button
          size="small"
          onClick={() => {
            if (!activePage) return;
            onSelectTarget(buildBlockDescriptor(selectedBlock, activePage.route, activePage.locale));
          }}
        >
          选中父级区块 ({BLOCK_TYPE_LABELS[selectedBlock.block_type] ?? selectedBlock.block_type})
        </Button>
      </Space>
    );
  }

  const slideCfg = currentSlideOverride ?? { slideKey: activeSlideKey };
  const effectiveImgPath = slideCfg.imagePath ?? selectedSubitem?.image_path;
  const previewImgUrl =
    effectiveImgPath && previewBaseUrl && effectiveImgPath.startsWith("/media/")
      ? `${previewBaseUrl}${effectiveImgPath}`
      : undefined;
  const ctaHrefValid = isValidInternalHref(slideCfg.ctaHref ?? "");
  const secondaryHrefValid = isValidInternalHref(slideCfg.secondaryCtaHref ?? "");

  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      <div className="design-studio-inline-row">
        <Space size={6}>
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
            第 {(slideCfg.order ?? selectedSubitem?.order ?? 0) + 1} 帧
          </Tag>
          <Tooltip title={`单帧技术标识：${activeSlideKey}`}>
            <Tag style={{ marginInlineEnd: 0, fontSize: 10, color: "#64748b", cursor: "help" }}>
              技术标识
            </Tag>
          </Tooltip>
        </Space>
        <Button
          type="link"
          size="small"
          style={{ padding: 0 }}
          onClick={() => {
            if (!activePage) return;
            onSelectTarget(buildBlockDescriptor(selectedBlock, activePage.route, activePage.locale));
          }}
        >
          返回首屏容器
        </Button>
      </div>

      <div className="design-studio-inline-row">
        <span>隐藏当前这一帧</span>
        <Switch
          disabled={!canManage}
          checked={slideCfg.hidden === true}
          onChange={(checked) =>
            onUpdateHeroSlideOverride(
              selectedBlock.block_id,
              selectedCanonicalKey,
              activeSlideKey,
              (cur) => ({ ...cur, hidden: checked })
            )
          }
        />
      </div>

      <div>
        <div className="design-studio-inline-row" style={{ marginBottom: 4 }}>
          <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
            轮播展示顺序
          </span>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            第 {(slideCfg.order ?? selectedSubitem?.order ?? 0) + 1} 位
          </Typography.Text>
        </div>
        <Slider
          disabled={!canManage}
          min={0}
          max={5}
          step={1}
          value={slideCfg.order ?? selectedSubitem?.order ?? 0}
          onChange={(val) =>
            onUpdateHeroSlideOverride(
              selectedBlock.block_id,
              selectedCanonicalKey,
              activeSlideKey,
              (cur) => ({ ...cur, order: val })
            )
          }
        />
      </div>

      <div>
        <div className="design-studio-field-label">单帧背景 / 主视觉图（已核验实拍库）</div>
        <div style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: 8, background: "#f8fafc" }}>
          {previewImgUrl ? (
            <img
              src={previewImgUrl}
              alt={selectedTarget.label}
              style={{ width: "100%", height: 96, objectFit: "cover", borderRadius: 6, marginBottom: 8, display: "block" }}
            />
          ) : null}
          <Typography.Text type="secondary" ellipsis style={{ fontSize: 11.5, display: "block", marginBottom: 6 }}>
            {effectiveImgPath ?? "沿用系统默认配图"}
          </Typography.Text>
          <Space size={6} wrap>
            <Button
              size="small"
              type="primary"
              ghost
              icon={<PictureOutlined />}
              onClick={() =>
                onOpenMediaPicker({
                  kind: "slide",
                  blockId: selectedBlock.block_id,
                  canonicalKey: selectedCanonicalKey,
                  slideKey: activeSlideKey,
                  label: selectedTarget.label,
                })
              }
            >
              {canManage ? "换图 / 上传新图" : "查看核验图库"}
            </Button>
            {canManage && slideCfg.imagePath ? (
              <Button
                size="small"
                onClick={() =>
                  onUpdateHeroSlideOverride(
                    selectedBlock.block_id,
                    selectedCanonicalKey,
                    activeSlideKey,
                    (cur) => {
                      const copy = { ...cur };
                      delete copy.imagePath;
                      return copy;
                    }
                  )
                }
              >
                还原默认图
              </Button>
            ) : null}
          </Space>
        </div>
      </div>

      {allLocalesCopyHint}

      {(
        [
          ["eyebrow", "眉标 / 徽标", 120, "留空沿用默认眉标"],
          ["headline", "主标题", 200, selectedSubitem?.headline || "输入单帧主标题"],
          ["ctaLabel", "主按钮文案", 80, selectedSubitem?.cta_label || "例如：查看规格参数"],
          ["secondaryCtaLabel", "次按钮文案", 80, "可选"],
        ] as const
      ).map(([field, label, maxLength, placeholder]) => (
        <div key={field}>
          <div className="design-studio-field-label">
            {label} ({effectiveLocale.toUpperCase()})
          </div>
          <Input
            disabled={!canManage}
            maxLength={maxLength}
            placeholder={placeholder}
            value={slideCfg[field]?.[effectiveLocale] ?? ""}
            onChange={(e) => {
              const value = e.target.value;
              onUpdateHeroSlideOverride(
                selectedBlock.block_id,
                selectedCanonicalKey,
                activeSlideKey,
                (cur) => ({
                  ...cur,
                  [field]: { ...(cur[field] ?? {}), [effectiveLocale]: value },
                })
              );
            }}
          />
        </div>
      ))}

      <div>
        <div className="design-studio-field-label">
          副标题 ({effectiveLocale.toUpperCase()})
        </div>
        <Input.TextArea
          rows={2}
          disabled={!canManage}
          maxLength={260}
          placeholder={selectedSubitem?.subheadline || "留空沿用默认副标题"}
          value={slideCfg.subheadline?.[effectiveLocale] ?? ""}
          onChange={(e) => {
            const value = e.target.value;
            onUpdateHeroSlideOverride(
              selectedBlock.block_id,
              selectedCanonicalKey,
              activeSlideKey,
              (cur) => ({
                ...cur,
                subheadline: { ...(cur.subheadline ?? {}), [effectiveLocale]: value },
              })
            );
          }}
        />
      </div>

      <div>
        <div className="design-studio-field-label">主按钮站内跳转路径</div>
        <Input
          disabled={!canManage}
          status={ctaHrefValid ? undefined : "error"}
          maxLength={240}
          placeholder={selectedSubitem?.cta_href || `/${effectiveLocale}/contact`}
          value={slideCfg.ctaHref ?? ""}
          onChange={(e) =>
            onUpdateHeroSlideOverride(
              selectedBlock.block_id,
              selectedCanonicalKey,
              activeSlideKey,
              (cur) => ({ ...cur, ctaHref: e.target.value })
            )
          }
        />
        {!ctaHrefValid ? (
          <Typography.Text type="danger" style={{ fontSize: 11 }}>
            仅允许以 / 或 # 开头的站内路径
          </Typography.Text>
        ) : null}
      </div>

      <div>
        <div className="design-studio-field-label">次按钮站内跳转路径</div>
        <Input
          disabled={!canManage}
          status={secondaryHrefValid ? undefined : "error"}
          maxLength={240}
          placeholder={`例如：/${effectiveLocale}/about`}
          value={slideCfg.secondaryCtaHref ?? ""}
          onChange={(e) =>
            onUpdateHeroSlideOverride(
              selectedBlock.block_id,
              selectedCanonicalKey,
              activeSlideKey,
              (cur) => ({ ...cur, secondaryCtaHref: e.target.value })
            )
          }
        />
        {!secondaryHrefValid ? (
          <Typography.Text type="danger" style={{ fontSize: 11 }}>
            仅允许以 / 或 # 开头的站内路径
          </Typography.Text>
        ) : null}
      </div>
    </Space>
  );
}
