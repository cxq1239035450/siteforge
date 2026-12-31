"use client";

import { Button, Slider, Space, Typography } from "antd";
import type { ThemeOverrides } from "@siteforge/contracts";

export interface InspectorOverridesTabProps {
  canManage: boolean;
  overrides: ThemeOverrides;
  onPatchOverride: (patch: Partial<ThemeOverrides>) => void;
  onClearOverrides: () => void;
}

/** 渲染右侧检查器“精细尺寸”面板（白名单 `--sf-*` CSS 变量数值滑块）。 */
export function InspectorOverridesTab({
  canManage,
  overrides,
  onPatchOverride,
  onClearOverrides,
}: InspectorOverridesTabProps) {
  return (
    <Space direction="vertical" size={14} style={{ width: "100%" }}>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        以下尺寸微调会即时通过热补丁预演，并同步生效于预览草稿、线上正式站与独立部署包，数值已限定在安全范围内。
      </Typography.Text>

      <div>
        <div className="design-studio-inline-row">
          <span>容器最大宽度</span>
          <code>{overrides.containerMaxPx ?? 1200}px</code>
        </div>
        <Slider
          disabled={!canManage}
          min={960}
          max={1440}
          step={20}
          value={overrides.containerMaxPx ?? 1200}
          onChange={(v) => onPatchOverride({ containerMaxPx: v })}
        />
      </div>

      <div>
        <div className="design-studio-inline-row">
          <span>区块上下间距</span>
          <code>{overrides.sectionPyPx ?? 64}px</code>
        </div>
        <Slider
          disabled={!canManage}
          min={32}
          max={120}
          step={4}
          value={overrides.sectionPyPx ?? 64}
          onChange={(v) => onPatchOverride({ sectionPyPx: v })}
        />
      </div>

      <div>
        <div className="design-studio-inline-row">
          <span>卡片圆角覆写</span>
          <code>{overrides.cardRadiusPx ?? 12}px</code>
        </div>
        <Slider
          disabled={!canManage}
          min={0}
          max={32}
          step={2}
          value={overrides.cardRadiusPx ?? 12}
          onChange={(v) => onPatchOverride({ cardRadiusPx: v })}
        />
      </div>

      <div>
        <div className="design-studio-inline-row">
          <span>标题字号比例</span>
          <code>{(overrides.headingScale ?? 1).toFixed(2)}×</code>
        </div>
        <Slider
          disabled={!canManage}
          min={0.85}
          max={1.3}
          step={0.05}
          value={overrides.headingScale ?? 1}
          onChange={(v) => onPatchOverride({ headingScale: v })}
        />
      </div>

      <div>
        <div className="design-studio-inline-row">
          <span>标题字距</span>
          <code>{(overrides.headingLetterSpacingEm ?? -0.02).toFixed(2)}em</code>
        </div>
        <Slider
          disabled={!canManage}
          min={-0.06}
          max={0.12}
          step={0.01}
          value={overrides.headingLetterSpacingEm ?? -0.02}
          onChange={(v) => onPatchOverride({ headingLetterSpacingEm: v })}
        />
      </div>

      <div>
        <div className="design-studio-inline-row">
          <span>卡片边框粗细</span>
          <code>{overrides.borderWidthPx ?? 1}px</code>
        </div>
        <Slider
          disabled={!canManage}
          min={0}
          max={3}
          step={1}
          value={overrides.borderWidthPx ?? 1}
          onChange={(v) => onPatchOverride({ borderWidthPx: v })}
        />
      </div>

      {canManage ? (
        <Button block onClick={onClearOverrides}>
          清空全部变量覆写
        </Button>
      ) : null}
    </Space>
  );
}
