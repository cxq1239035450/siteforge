"use client";

import React from "react";
import { Card, Empty, Segmented, Space, Tabs, Tag, Typography } from "antd";
import { GlobalOutlined } from "@ant-design/icons";
import type { LocaleEditScope, StudioTargetDescriptor } from "@siteforge/contracts";
import { KIND_LABELS, SLOT_LABELS } from "./studio-constants";
import { InspectorBlockTab, type InspectorBlockTabProps } from "./InspectorBlockTab";
import {
  InspectorGlobalTab,
  type InspectorGlobalTabProps,
} from "./InspectorGlobalTab";
import {
  InspectorOverridesTab,
  type InspectorOverridesTabProps,
} from "./InspectorOverridesTab";
import { ScopedAiCard, type ScopedAiCardProps } from "./ScopedAiCard";

export interface InspectorPanelProps {
  inspectorTab: string;
  onInspectorTabChange: (tab: string) => void;
  selectedTarget: StudioTargetDescriptor | null;
  selectedAncestors: StudioTargetDescriptor[];
  locales: string[];
  canManage: boolean;
  localeScope: LocaleEditScope;
  effectiveLocale: string;
  onLocaleScopeChange: (scope: LocaleEditScope) => void;
  onSelectTarget: (target: StudioTargetDescriptor) => void;
  blockTabProps: InspectorBlockTabProps;
  scopedAiProps: ScopedAiCardProps;
  globalTabProps: InspectorGlobalTabProps;
  overridesTabProps: InspectorOverridesTabProps;
}

/** 右栏样式与属性检查器容器：组合三层面包屑条、语种作用域、分层属性编辑器、AI 局部改版与精细变量滑块。 */
export function InspectorPanel({
  inspectorTab,
  onInspectorTabChange,
  selectedTarget,
  selectedAncestors,
  locales,
  canManage,
  localeScope,
  effectiveLocale,
  onLocaleScopeChange,
  onSelectTarget,
  blockTabProps,
  scopedAiProps,
  globalTabProps,
  overridesTabProps,
}: InspectorPanelProps) {
  return (
    <Card size="small" className="design-studio-inspector" title="样式与属性检查器">
      {selectedTarget ? (
        <div
          style={{
            padding: "6px 8px",
            marginBottom: 10,
            borderRadius: 6,
            background: "#f8fafc",
            border: "1px solid #dbeafe",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 4,
              fontSize: 12,
            }}
          >
            <Tag color="blue" style={{ marginInlineEnd: 2, fontSize: 10 }}>
              {KIND_LABELS[selectedTarget.kind]}
            </Tag>
            {(selectedAncestors.length > 0 ? selectedAncestors : [selectedTarget]).map(
              (crumb, idx) => {
                const isCurrent = crumb.target_id === selectedTarget.target_id;
                return (
                  <React.Fragment key={crumb.target_id}>
                    {idx > 0 ? (
                      <span style={{ color: "#94a3b8", userSelect: "none" }}>›</span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onSelectTarget(crumb)}
                      style={{
                        border: 0,
                        padding: "1px 4px",
                        borderRadius: 4,
                        background: isCurrent ? "#dbeafe" : "transparent",
                        color: isCurrent ? "#1d4ed8" : "#475569",
                        fontWeight: isCurrent ? 600 : 400,
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      {crumb.slot_name ? `[${SLOT_LABELS[crumb.slot_name] ?? crumb.slot_name}] ` : ""}
                      {crumb.label}
                    </button>
                  </React.Fragment>
                );
              }
            )}
          </div>
        </div>
      ) : null}

      <Tabs
        size="small"
        activeKey={inspectorTab}
        onChange={onInspectorTabChange}
        items={[
          {
            key: "block",
            label: "选中目标",
            children: selectedTarget ? (
              <Space direction="vertical" size={14} style={{ width: "100%" }}>
                {locales.length > 1 ? (
                  <div>
                    <div className="design-studio-inline-row" style={{ marginBottom: 4 }}>
                      <Space size={4}>
                        <GlobalOutlined style={{ color: "#64748b", fontSize: 12 }} />
                        <span className="design-studio-field-label" style={{ marginBottom: 0 }}>
                          修改生效语种范围
                        </span>
                      </Space>
                      <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                        {localeScope === "all-locales"
                          ? "样式/图片同步全语言"
                          : `仅 ${effectiveLocale.toUpperCase()}`}
                      </Typography.Text>
                    </div>
                    <Segmented
                      block
                      size="small"
                      disabled={!canManage}
                      value={localeScope}
                      onChange={(val) => onLocaleScopeChange(val as LocaleEditScope)}
                      options={[
                        {
                          label: `仅当前语言 (${effectiveLocale.toUpperCase()})`,
                          value: "current-locale",
                        },
                        { label: "同步全语言", value: "all-locales" },
                      ]}
                    />
                  </div>
                ) : null}

                <InspectorBlockTab {...blockTabProps} />
                <ScopedAiCard {...scopedAiProps} />
              </Space>
            ) : (
              <Empty description="请在左侧大纲或画布中选中模块、Banner 或通栏" />
            ),
          },
          {
            key: "global",
            label: "全局风格",
            children: <InspectorGlobalTab {...globalTabProps} />,
          },
          {
            key: "overrides",
            label: "精细尺寸",
            children: <InspectorOverridesTab {...overridesTabProps} />,
          },
        ]}
      />
    </Card>
  );
}
