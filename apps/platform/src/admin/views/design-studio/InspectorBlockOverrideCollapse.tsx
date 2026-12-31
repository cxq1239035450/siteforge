"use client";

import React from "react";
import { Button, Collapse, Input, Segmented, Slider, Space, Switch, Typography } from "antd";
import { PictureOutlined, SlidersOutlined } from "@ant-design/icons";
import type {
  BlockContentOverride,
  BlockLocalStyle,
  DesignStudioBlockItem,
} from "@siteforge/contracts";
import {
  BLOCK_TYPE_LABELS,
  MEDIA_PICKER_BLOCK_TYPES,
  type MediaPickerTarget,
} from "./studio-constants";
import { isValidInternalHref } from "./studio-helpers";

export interface InspectorBlockOverrideCollapseProps {
  canManage: boolean;
  effectiveLocale: string;
  previewBaseUrl: string | null;
  selectedBlock: DesignStudioBlockItem;
  selectedCanonicalKey: string;
  currentBlockOverride: BlockContentOverride;
  allLocalesCopyHint: React.ReactNode;
  onUpdateBlockOverride: (
    blockId: string,
    canonicalKey: string,
    updater: (current: BlockContentOverride) => BlockContentOverride
  ) => void;
  onOpenMediaPicker: (target: MediaPickerTarget) => void;
}

/** 渲染单区块折叠式“文案、图片与间距微调”表单区。 */
export function InspectorBlockOverrideCollapse({
  canManage,
  effectiveLocale,
  previewBaseUrl,
  selectedBlock,
  selectedCanonicalKey,
  currentBlockOverride,
  allLocalesCopyHint,
  onUpdateBlockOverride,
  onOpenMediaPicker,
}: InspectorBlockOverrideCollapseProps) {
  const isHero = selectedBlock.block_type === "HeroMetricsBlock";
  const isSplit = selectedBlock.block_type === "SplitLayoutBlock";
  const supportsImagePicker = MEDIA_PICKER_BLOCK_TYPES.has(selectedBlock.block_type);
  const localStyle = currentBlockOverride.localStyle ?? selectedBlock.local_style ?? {};
  const primaryHrefValid = isValidInternalHref(currentBlockOverride.primaryCtaHref ?? "");
  const secondaryHrefValid = isValidInternalHref(currentBlockOverride.secondaryCtaHref ?? "");
  const blockHeroPreviewUrl =
    currentBlockOverride.heroImagePath && previewBaseUrl
      ? `${previewBaseUrl}${currentBlockOverride.heroImagePath}`
      : undefined;

  return (
    <Collapse
      size="small"
      defaultActiveKey={isHero || isSplit ? ["override"] : []}
      items={[
        {
          key: "override",
          label: (
            <Space size={6}>
              <SlidersOutlined />
              <span>文案、图片与间距微调</span>
            </Space>
          ),
          children: (
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              {supportsImagePicker ? (
                <div>
                  <div className="design-studio-field-label">主视觉图片（已核验实拍库）</div>
                  <div style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: 8, background: "#f8fafc" }}>
                    {blockHeroPreviewUrl ? (
                      <img
                        src={blockHeroPreviewUrl}
                        alt={selectedBlock.heading}
                        style={{ width: "100%", height: 88, objectFit: "cover", borderRadius: 6, marginBottom: 6, display: "block" }}
                      />
                    ) : null}
                    <Typography.Text type="secondary" ellipsis style={{ fontSize: 11.5, display: "block", marginBottom: 6 }}>
                      {currentBlockOverride.heroImagePath ?? "沿用系统默认实拍图"}
                    </Typography.Text>
                    <Space size={6} wrap>
                      <Button
                        size="small"
                        type="primary"
                        ghost
                        icon={<PictureOutlined />}
                        onClick={() =>
                          onOpenMediaPicker({
                            kind: "block",
                            blockId: selectedBlock.block_id,
                            canonicalKey: selectedCanonicalKey,
                            label: BLOCK_TYPE_LABELS[selectedBlock.block_type] ?? selectedBlock.block_type,
                          })
                        }
                      >
                        {canManage ? "换图 / 上传新图" : "查看核验图库"}
                      </Button>
                      {canManage && currentBlockOverride.heroImagePath ? (
                        <Button
                          size="small"
                          onClick={() =>
                            onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => {
                              const copy = { ...cur };
                              delete copy.heroImagePath;
                              return copy;
                            })
                          }
                        >
                          还原默认
                        </Button>
                      ) : null}
                    </Space>
                  </div>
                </div>
              ) : null}

              {isHero ? (
                <>
                  <div className="design-studio-inline-row">
                    <span>显示核心数据指标卡</span>
                    <Switch
                      disabled={!canManage}
                      checked={currentBlockOverride.showMetrics !== false}
                      onChange={(checked) =>
                        onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                          ...cur,
                          showMetrics: checked,
                        }))
                      }
                    />
                  </div>
                  <div className="design-studio-inline-row">
                    <span>无图时展示核心能力亮条</span>
                    <Switch
                      disabled={!canManage}
                      checked={currentBlockOverride.showSpotlight !== false}
                      onChange={(checked) =>
                        onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                          ...cur,
                          showSpotlight: checked,
                        }))
                      }
                    />
                  </div>
                  <div>
                    <div className="design-studio-field-label">首屏轮播开关</div>
                    <Segmented
                      block
                      disabled={!canManage}
                      value={currentBlockOverride.carouselMode ?? "auto"}
                      onChange={(val) =>
                        onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                          ...cur,
                          carouselMode: val as "auto" | "on" | "off",
                        }))
                      }
                      options={[
                        { label: "自动", value: "auto" },
                        { label: "开启轮播", value: "on" },
                        { label: "单屏固定", value: "off" },
                      ]}
                    />
                  </div>
                  <div>
                    <div className="design-studio-inline-row">
                      <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
                        轮播切换间隔
                      </span>
                      <code>{(currentBlockOverride.carouselIntervalMs ?? 5500) / 1000}s</code>
                    </div>
                    <Slider
                      disabled={!canManage}
                      min={4000}
                      max={12000}
                      step={500}
                      value={currentBlockOverride.carouselIntervalMs ?? 5500}
                      onChange={(val) =>
                        onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                          ...cur,
                          carouselIntervalMs: val,
                        }))
                      }
                    />
                  </div>
                </>
              ) : null}

              {isSplit ? (
                <div>
                  <div className="design-studio-field-label">左右两栏宽度比例</div>
                  <Segmented
                    block
                    disabled={!canManage}
                    value={currentBlockOverride.splitRatio ?? "50-50"}
                    onChange={(val) =>
                      onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                        ...cur,
                        splitRatio: val as BlockContentOverride["splitRatio"],
                      }))
                    }
                    options={[
                      { label: "50/50", value: "50-50" },
                      { label: "60/40", value: "60-40" },
                      { label: "40/60", value: "40-60" },
                      { label: "左吸顶", value: "sticky-left" },
                    ]}
                  />
                </div>
              ) : null}

              {allLocalesCopyHint}

              <div>
                <div className="design-studio-field-label">
                  展示主标题 ({effectiveLocale.toUpperCase()})
                </div>
                <Input
                  disabled={!canManage}
                  maxLength={200}
                  placeholder={selectedBlock.heading}
                  value={currentBlockOverride.headline?.[effectiveLocale] ?? ""}
                  onChange={(e) =>
                    onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                      ...cur,
                      headline: { ...(cur.headline ?? {}), [effectiveLocale]: e.target.value },
                    }))
                  }
                />
              </div>

              <div>
                <div className="design-studio-field-label">
                  展示副标题 ({effectiveLocale.toUpperCase()})
                </div>
                <Input.TextArea
                  rows={2}
                  disabled={!canManage}
                  maxLength={260}
                  placeholder="留空则沿用系统默认文案"
                  value={currentBlockOverride.subheadline?.[effectiveLocale] ?? ""}
                  onChange={(e) =>
                    onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                      ...cur,
                      subheadline: { ...(cur.subheadline ?? {}), [effectiveLocale]: e.target.value },
                    }))
                  }
                />
              </div>

              <div>
                <div className="design-studio-field-label">
                  {isHero ? "徽标 / 眉标" : "眉标"} ({effectiveLocale.toUpperCase()})
                </div>
                <Input
                  disabled={!canManage}
                  maxLength={120}
                  placeholder="留空沿用默认"
                  value={
                    (isHero
                      ? currentBlockOverride.badge?.[effectiveLocale]
                      : currentBlockOverride.eyebrow?.[effectiveLocale]) ?? ""
                  }
                  onChange={(e) => {
                    const value = e.target.value;
                    onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) =>
                      isHero
                        ? { ...cur, badge: { ...(cur.badge ?? {}), [effectiveLocale]: value } }
                        : { ...cur, eyebrow: { ...(cur.eyebrow ?? {}), [effectiveLocale]: value } }
                    );
                  }}
                />
              </div>

              <div>
                <div className="design-studio-field-label">
                  主按钮文案 ({effectiveLocale.toUpperCase()})
                </div>
                <Input
                  disabled={!canManage}
                  maxLength={80}
                  placeholder="留空沿用默认按钮文案"
                  value={currentBlockOverride.primaryCtaLabel?.[effectiveLocale] ?? ""}
                  onChange={(e) =>
                    onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                      ...cur,
                      primaryCtaLabel: {
                        ...(cur.primaryCtaLabel ?? {}),
                        [effectiveLocale]: e.target.value,
                      },
                    }))
                  }
                />
              </div>

              <div>
                <div className="design-studio-field-label">主按钮站内跳转路径</div>
                <Input
                  disabled={!canManage}
                  status={primaryHrefValid ? undefined : "error"}
                  maxLength={240}
                  placeholder={`例如：/${effectiveLocale}/contact`}
                  value={currentBlockOverride.primaryCtaHref ?? ""}
                  onChange={(e) =>
                    onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                      ...cur,
                      primaryCtaHref: e.target.value,
                    }))
                  }
                />
                {!primaryHrefValid ? (
                  <Typography.Text type="danger" style={{ fontSize: 11 }}>
                    仅允许以 / 或 # 开头的站内路径
                  </Typography.Text>
                ) : null}
              </div>

              {isHero ? (
                <>
                  <div>
                    <div className="design-studio-field-label">
                      次按钮文案 ({effectiveLocale.toUpperCase()})
                    </div>
                    <Input
                      disabled={!canManage}
                      maxLength={80}
                      placeholder="可选"
                      value={currentBlockOverride.secondaryCtaLabel?.[effectiveLocale] ?? ""}
                      onChange={(e) =>
                        onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                          ...cur,
                          secondaryCtaLabel: {
                            ...(cur.secondaryCtaLabel ?? {}),
                            [effectiveLocale]: e.target.value,
                          },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <div className="design-studio-field-label">次按钮站内跳转路径</div>
                    <Input
                      disabled={!canManage}
                      status={secondaryHrefValid ? undefined : "error"}
                      maxLength={240}
                      placeholder={`例如：/${effectiveLocale}/about`}
                      value={currentBlockOverride.secondaryCtaHref ?? ""}
                      onChange={(e) =>
                        onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                          ...cur,
                          secondaryCtaHref: e.target.value,
                        }))
                      }
                    />
                    {!secondaryHrefValid ? (
                      <Typography.Text type="danger" style={{ fontSize: 11 }}>
                        仅允许以 / 或 # 开头的站内路径
                      </Typography.Text>
                    ) : null}
                  </div>
                </>
              ) : null}

              <div>
                <div className="design-studio-field-label">区块上下留白</div>
                <Segmented
                  block
                  disabled={!canManage}
                  value={localStyle.paddingScale ?? "normal"}
                  onChange={(val) =>
                    onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                      ...cur,
                      localStyle: {
                        ...cur.localStyle,
                        paddingScale: val as BlockLocalStyle["paddingScale"],
                      },
                    }))
                  }
                  options={[
                    { label: "紧凑", value: "compact" },
                    { label: "标准", value: "normal" },
                    { label: "宽敞", value: "spacious" },
                  ]}
                />
              </div>

              <div>
                <div className="design-studio-field-label">内容宽度</div>
                <Segmented
                  block
                  disabled={!canManage}
                  value={localStyle.maxWidth ?? "default"}
                  onChange={(val) =>
                    onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                      ...cur,
                      localStyle: {
                        ...cur.localStyle,
                        maxWidth: val as BlockLocalStyle["maxWidth"],
                      },
                    }))
                  }
                  options={[
                    { label: "窄栏", value: "narrow" },
                    { label: "默认", value: "default" },
                    { label: "宽幅", value: "wide" },
                  ]}
                />
              </div>

              <div>
                <div className="design-studio-field-label">标题对齐方式</div>
                <Segmented
                  block
                  disabled={!canManage}
                  value={localStyle.align ?? "left"}
                  onChange={(val) =>
                    onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                      ...cur,
                      localStyle: { ...cur.localStyle, align: val as BlockLocalStyle["align"] },
                    }))
                  }
                  options={[
                    { label: "左对齐", value: "left" },
                    { label: "居中对齐", value: "center" },
                  ]}
                />
              </div>

              {isHero ? (
                <div>
                  <div className="design-studio-inline-row">
                    <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
                      暗角遮罩
                    </span>
                    <code>{Math.round((localStyle.overlayOpacity ?? 0.55) * 100)}%</code>
                  </div>
                  <Slider
                    disabled={!canManage}
                    min={0.25}
                    max={0.85}
                    step={0.05}
                    value={localStyle.overlayOpacity ?? 0.55}
                    onChange={(val) =>
                      onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
                        ...cur,
                        localStyle: { ...cur.localStyle, overlayOpacity: val },
                      }))
                    }
                  />
                </div>
              ) : null}
            </Space>
          ),
        },
      ]}
    />
  );
}
