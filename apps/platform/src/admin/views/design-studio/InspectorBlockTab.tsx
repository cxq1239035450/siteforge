"use client";

import React from "react";
import { Button, Empty, Segmented, Select, Space, Switch, Tag, Tooltip, Typography } from "antd";
import { InfoCircleOutlined } from "@ant-design/icons";
import type {
  BlockContentOverride,
  BlockPresentation,
  ChromeOverrides,
  DesignStudioBlockItem,
  DesignStudioBlockSubitem,
  DesignStudioPageSummary,
  DesignTokens,
  HeroSlideOverride,
  LocaleEditScope,
  StudioTargetDescriptor,
} from "@siteforge/contracts";
import {
  MODULAR_COLUMNS_OPTIONS,
  MODULAR_DENSITY_OPTIONS,
  MODULAR_MEDIA_RATIO_OPTIONS,
  MODULAR_TONE_OPTIONS,
  getBlockVariants,
} from "../modular/ModularBlockCatalog";
import { BLOCK_TYPE_LABELS, type MediaPickerTarget } from "./studio-constants";
import { isBlockHiddenForPage } from "./studio-helpers";
import { InspectorChromeSection } from "./InspectorChromeSection";
import { InspectorSubitemSection } from "./InspectorSubitemSection";
import { InspectorBlockOverrideCollapse } from "./InspectorBlockOverrideCollapse";

export interface InspectorBlockTabProps {
  canManage: boolean;
  locales: string[];
  localeScope: LocaleEditScope;
  effectiveLocale: string;
  previewBaseUrl: string | null;
  activePage: DesignStudioPageSummary | null;
  tokens: DesignTokens;
  selectedTarget: StudioTargetDescriptor | null;
  selectedBlock: DesignStudioBlockItem | null;
  selectedSubitem: DesignStudioBlockSubitem | null;
  selectedBlockTargetId: string;
  selectedCanonicalKey: string;
  activeSlideKey: string | undefined;
  currentPres: BlockPresentation;
  currentBlockOverride: BlockContentOverride;
  currentSlideOverride: HeroSlideOverride | undefined;
  chromeOverrides: ChromeOverrides;
  hiddenBlocks: string[];
  onPatchToken: <K extends keyof DesignTokens>(key: K, value: DesignTokens[K]) => void;
  onPatchBlockPresentation: (
    block: DesignStudioBlockItem,
    patch: Partial<BlockPresentation>
  ) => void;
  onUpdateBlockOverride: (
    blockId: string,
    canonicalKey: string,
    updater: (current: BlockContentOverride) => BlockContentOverride
  ) => void;
  onUpdateHeroSlideOverride: (
    heroBlockId: string,
    heroCanonicalKey: string,
    slideKey: string,
    updater: (current: HeroSlideOverride) => HeroSlideOverride
  ) => void;
  onUpdateChromeOverride: (updater: (current: ChromeOverrides) => ChromeOverrides) => void;
  onToggleBlockHidden: (blockId: string, hide: boolean) => void;
  onSelectTarget: (target: StudioTargetDescriptor) => void;
  onOpenMediaPicker: (target: MediaPickerTarget) => void;
  onPushLocalUndo: () => void;
}

/** 渲染右侧检查器“选中目标”Tab，将壳体通栏、轮播单帧与页面区块委派至各自专注子面板。 */
export function InspectorBlockTab(props: InspectorBlockTabProps) {
  const {
    canManage,
    locales,
    localeScope,
    effectiveLocale,
    previewBaseUrl,
    activePage,
    tokens,
    selectedTarget,
    selectedBlock,
    selectedSubitem,
    selectedBlockTargetId,
    selectedCanonicalKey,
    activeSlideKey,
    currentPres,
    currentBlockOverride,
    currentSlideOverride,
    chromeOverrides,
    hiddenBlocks,
    onPatchToken,
    onPatchBlockPresentation,
    onUpdateBlockOverride,
    onUpdateHeroSlideOverride,
    onUpdateChromeOverride,
    onToggleBlockHidden,
    onSelectTarget,
    onOpenMediaPicker,
    onPushLocalUndo,
  } = props;

  const allLocalesCopyHint =
    localeScope === "all-locales" && locales.length > 1 ? (
      <div
        style={{
          padding: "6px 8px",
          borderRadius: 6,
          background: "#f0f9ff",
          border: "1px solid #bae6fd",
          color: "#0369a1",
          fontSize: 11.5,
          lineHeight: 1.5,
        }}
      >
        <Space size={5} align="start">
          <InfoCircleOutlined style={{ marginTop: 2, flex: "none" }} />
          <span>
            已开启「同步全语言」：版式、色调、间距与图片修改会自动同步到全部语种；手动输入的文字仅更新当前语种（
            <strong>{effectiveLocale.toUpperCase()}</strong>
            ），如需自动同步多语种文案请使用「AI 选区局部改版」。
          </span>
        </Space>
      </div>
    ) : null;

  if (!selectedTarget) {
    return <Empty description="请在左侧大纲或画布中点选模块、轮播单帧或页头页脚横幅" />;
  }

  if (selectedTarget.kind === "chrome") {
    return (
      <InspectorChromeSection
        canManage={canManage}
        effectiveLocale={effectiveLocale}
        activePage={activePage}
        tokens={tokens}
        selectedTarget={selectedTarget}
        chromeOverrides={chromeOverrides}
        allLocalesCopyHint={allLocalesCopyHint}
        onPatchToken={onPatchToken}
        onUpdateChromeOverride={onUpdateChromeOverride}
        onSelectTarget={onSelectTarget}
      />
    );
  }

  if (selectedTarget.kind === "subitem" && selectedBlock) {
    return (
      <InspectorSubitemSection
        canManage={canManage}
        effectiveLocale={effectiveLocale}
        previewBaseUrl={previewBaseUrl}
        activePage={activePage}
        selectedTarget={selectedTarget}
        selectedBlock={selectedBlock}
        selectedSubitem={selectedSubitem}
        selectedCanonicalKey={selectedCanonicalKey}
        activeSlideKey={activeSlideKey}
        currentSlideOverride={currentSlideOverride}
        allLocalesCopyHint={allLocalesCopyHint}
        onUpdateHeroSlideOverride={onUpdateHeroSlideOverride}
        onSelectTarget={onSelectTarget}
        onOpenMediaPicker={onOpenMediaPicker}
      />
    );
  }

  if (!selectedBlock) {
    return <Empty description="请在左侧大纲或画布中点选模块、轮播单帧或页头页脚横幅" />;
  }

  const localStyle = currentBlockOverride.localStyle ?? selectedBlock.local_style ?? {};
  const technicalIdTooltip =
    selectedCanonicalKey && selectedCanonicalKey !== selectedBlock.block_id
      ? `区块标识：${selectedBlock.block_id} · 跨语种键：${selectedCanonicalKey}`
      : `区块标识：${selectedBlock.block_id}`;
  const variantOptions = getBlockVariants(selectedBlock.block_type, selectedBlock.allowed_variants);

  return (
    <Space direction="vertical" size={14} style={{ width: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <Typography.Text strong>
          {BLOCK_TYPE_LABELS[selectedBlock.block_type] ?? selectedBlock.block_type}
        </Typography.Text>
        <Tooltip title={technicalIdTooltip}>
          <Tag style={{ marginInlineEnd: 0, fontSize: 10.5, color: "#64748b", cursor: "help" }}>
            技术标识
          </Tag>
        </Tooltip>
      </div>

      {variantOptions.length === 0 ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          该区块使用标准排版，仍可调整明暗色调、网格列数、留白密度与受控文案。
        </Typography.Text>
      ) : (
        <div>
          <div className="design-studio-inline-row" style={{ marginBottom: 6 }}>
            <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
              版式变体（一键切换结构）
            </span>
            {canManage && currentPres.variant ? (
              <Button
                type="link"
                size="small"
                style={{ padding: 0, height: "auto", fontSize: 11 }}
                onClick={() => onPatchBlockPresentation(selectedBlock, { variant: undefined })}
              >
                恢复自动
              </Button>
            ) : null}
          </div>
          <div className="sf-mod-variant-grid" role="group" aria-label="模块版式变体">
            {variantOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={!canManage}
                aria-pressed={currentPres.variant === opt.id}
                className="sf-mod-variant-pill"
                onClick={() => onPatchBlockPresentation(selectedBlock, { variant: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="design-studio-field-label">区块明暗色调（Tone）</div>
        <div className="sf-mod-tone-swatches" role="group" aria-label="区块明暗色调四色快选">
          {MODULAR_TONE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={!canManage}
              aria-pressed={(currentPres.tone ?? "default") === opt.value}
              className="sf-mod-tone-btn"
              onClick={() => onPatchBlockPresentation(selectedBlock, { tone: opt.value })}
            >
              <span className="sf-mod-tone-dot" style={{ background: opt.swatch }} aria-hidden="true" />
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <div>
          <div className="design-studio-field-label">网格列数</div>
          <Select
            size="small"
            style={{ width: "100%" }}
            disabled={!canManage}
            value={currentPres.columns ?? ""}
            onChange={(val) =>
              onPatchBlockPresentation(selectedBlock, {
                columns: (val || undefined) as BlockPresentation["columns"],
              })
            }
            options={[
              { value: "", label: "自动列数" },
              ...MODULAR_COLUMNS_OPTIONS.map((c) => ({ value: c.value, label: c.label })),
            ]}
          />
        </div>
        <div>
          <div className="design-studio-field-label">图片画幅</div>
          <Select
            size="small"
            style={{ width: "100%" }}
            disabled={!canManage}
            value={currentPres.mediaRatio ?? "auto"}
            onChange={(val) =>
              onPatchBlockPresentation(selectedBlock, {
                mediaRatio: val as BlockPresentation["mediaRatio"],
              })
            }
            options={MODULAR_MEDIA_RATIO_OPTIONS.map((r) => ({ value: r.value, label: r.label }))}
          />
        </div>
      </div>

      <div>
        <div className="design-studio-field-label">留白密度（Density）</div>
        <Segmented
          block
          size="small"
          disabled={!canManage}
          value={
            localStyle.paddingScale === "compact"
              ? "compact"
              : localStyle.paddingScale === "spacious"
                ? "airy"
                : "balanced"
          }
          onChange={(val) => {
            const targetOpt = MODULAR_DENSITY_OPTIONS.find((item) => item.value === val);
            if (!targetOpt) return;
            onPushLocalUndo();
            onUpdateBlockOverride(selectedBlock.block_id, selectedCanonicalKey, (cur) => ({
              ...cur,
              localStyle: { ...cur.localStyle, paddingScale: targetOpt.paddingScale },
            }));
          }}
          options={MODULAR_DENSITY_OPTIONS.map((opt) => ({ label: opt.label, value: opt.value }))}
        />
      </div>

      {!selectedBlock.locked ? (
        <div className="design-studio-inline-row">
          <span>在站点中隐藏该区块</span>
          <Switch
            disabled={!canManage}
            checked={isBlockHiddenForPage(
              selectedBlock,
              activePage?.page_type,
              hiddenBlocks,
              selectedBlockTargetId,
              selectedCanonicalKey
            )}
            onChange={(checked) =>
              onToggleBlockHidden(selectedBlockTargetId || selectedBlock.block_id, checked)
            }
          />
        </div>
      ) : null}

      <InspectorBlockOverrideCollapse
        canManage={canManage}
        effectiveLocale={effectiveLocale}
        previewBaseUrl={previewBaseUrl}
        selectedBlock={selectedBlock}
        selectedCanonicalKey={selectedCanonicalKey}
        currentBlockOverride={currentBlockOverride}
        allLocalesCopyHint={allLocalesCopyHint}
        onUpdateBlockOverride={onUpdateBlockOverride}
        onOpenMediaPicker={onOpenMediaPicker}
      />
    </Space>
  );
}
