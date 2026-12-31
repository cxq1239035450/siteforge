"use client";

import React from "react";
import { Alert, Button, Input, Popconfirm, Space, Switch, Tag, Tooltip, Typography } from "antd";
import type { TextAreaRef } from "antd/es/input/TextArea";
import { SendOutlined, UndoOutlined } from "@ant-design/icons";
import type { LocaleEditScope, SiteOptimizeTurn, StudioTargetDescriptor } from "@siteforge/contracts";
import { SCOPED_AI_QUICK_PROMPTS } from "../modular/ModularBlockCatalog";
import { KIND_LABELS, type LastAiDiffState } from "./studio-constants";

export interface ScopedAiCardProps {
  selectedTarget: StudioTargetDescriptor | null;
  canManage: boolean;
  visionSupported: boolean;
  localeScope: LocaleEditScope;
  effectiveLocale: string;
  dirty: boolean;
  aiPrompt: string;
  aiBusy: boolean;
  aiUndoing: boolean;
  includeVisionRef: boolean;
  lastAiDiff: LastAiDiffState | null;
  canUndoAi: boolean;
  lastAppliedAiTurn: SiteOptimizeTurn | null;
  aiInputRef: React.RefObject<TextAreaRef | null>;
  onAiPromptChange: (value: string) => void;
  onIncludeVisionRefChange: (checked: boolean) => void;
  onSubmitScopedAi: () => void;
  onUndoAiOptimize: () => void;
}

/** 右侧检查器中的选区级 AI 局部改版卡片、快捷指令胶囊、真实 DOM 截图开关与事实源护栏条。 */
export function ScopedAiCard({
  selectedTarget,
  canManage,
  visionSupported,
  localeScope,
  effectiveLocale,
  dirty,
  aiPrompt,
  aiBusy,
  aiUndoing,
  includeVisionRef,
  lastAiDiff,
  canUndoAi,
  lastAppliedAiTurn,
  aiInputRef,
  onAiPromptChange,
  onIncludeVisionRefChange,
  onSubmitScopedAi,
  onUndoAiOptimize,
}: ScopedAiCardProps) {
  if (!selectedTarget) return null;

  return (
    <>
      {canManage ? (
        <div className="sf-mod-ai-box" style={{ marginTop: 6 }}>
          <Space
            size={6}
            wrap
            style={{ width: "100%", justifyContent: "space-between", marginBottom: 4 }}
          >
            <span
              className="design-studio-field-label"
              style={{ marginBottom: 0, color: "#1e3a8a" }}
            >
              ✦ 选区级 AI 局部改版
            </span>
            <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
              {KIND_LABELS[selectedTarget.kind]} · {selectedTarget.label}
            </Tag>
          </Space>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
              fontSize: 11.5,
              color: "#475569",
              marginBottom: 4,
              flexWrap: "wrap",
            }}
          >
            <span>
              仅改版当前选中区域 ·{" "}
              {localeScope === "all-locales"
                ? "多语种同步生效"
                : `仅 ${effectiveLocale.toUpperCase()}`}
            </span>
            <Tooltip title={`技术标识：${selectedTarget.canonical_key}`}>
              <Tag style={{ marginInlineEnd: 0, fontSize: 10, color: "#64748b", cursor: "help" }}>
                技术标识
              </Tag>
            </Tooltip>
          </div>

          <div className="sf-mod-chip-row" aria-label="选区 AI 快捷指令">
            {SCOPED_AI_QUICK_PROMPTS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                className="sf-mod-prompt-chip"
                disabled={aiBusy}
                title={chip.command}
                onClick={() => {
                  onAiPromptChange(chip.command);
                  window.setTimeout(() => aiInputRef.current?.focus(), 30);
                }}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <Input.TextArea
            ref={aiInputRef}
            rows={2}
            maxLength={400}
            value={aiPrompt}
            onChange={(e) => onAiPromptChange(e.target.value)}
            placeholder={
              selectedTarget.kind === "subitem"
                ? "例如：把这帧 Banner 换成工厂实拍图，标题更突出精密制造能力"
                : selectedTarget.kind === "chrome"
                  ? "例如：把页脚询盘带改成深色高对比，强调 24 小时工程报价"
                  : "例如：把这一屏改成深色背景的 Bento 网格，或收紧上下间距"
            }
          />

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              marginTop: 8,
              flexWrap: "wrap",
            }}
          >
            {visionSupported ? (
              <Tooltip title="开启后将调用服务端 Playwright 对当前选区 DOM 节点实时渲染 WebP 截图，提升多模态排版理解">
                <Space size={6}>
                  <Switch
                    size="small"
                    checked={includeVisionRef}
                    onChange={onIncludeVisionRefChange}
                  />
                  <span style={{ fontSize: 11.5, color: "#475569" }}>附带真实 DOM 截图</span>
                </Space>
              </Tooltip>
            ) : (
              <span style={{ fontSize: 11, color: "#94a3b8" }}>结构化上下文硬锁定模式</span>
            )}

            <Button
              type="primary"
              size="small"
              icon={<SendOutlined />}
              loading={aiBusy}
              disabled={dirty || !aiPrompt.trim()}
              title={dirty ? "请先保存当前手工草稿再执行 AI 局部改版" : undefined}
              onClick={onSubmitScopedAi}
            >
              仅改版当前选区
            </Button>
          </div>

          {lastAiDiff ? (
            <div
              style={{
                marginTop: 10,
                padding: 8,
                borderRadius: 6,
                background: "#ffffff",
                border: "1px solid #cbd5e1",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                  marginBottom: 6,
                }}
              >
                <Space size={4}>
                  <Tag
                    color={lastAiDiff.status === "applied" ? "success" : "warning"}
                    style={{ marginInlineEnd: 0, fontSize: 11 }}
                  >
                    {lastAiDiff.status === "applied" ? "已应用" : "未生效"}
                  </Tag>
                  <Typography.Text strong style={{ fontSize: 12 }}>
                    变更对比 ({lastAiDiff.diff.length})
                  </Typography.Text>
                </Space>
                {lastAiDiff.status === "applied" ? (
                  <Popconfirm
                    title="撤销上一次 AI 选区改版？"
                    okText="撤销"
                    cancelText="取消"
                    onConfirm={onUndoAiOptimize}
                  >
                    <Button
                      type="link"
                      size="small"
                      danger
                      icon={<UndoOutlined />}
                      loading={aiUndoing}
                      style={{ padding: 0, height: "auto" }}
                    >
                      一键撤销
                    </Button>
                  </Popconfirm>
                ) : null}
              </div>
              <Typography.Paragraph style={{ fontSize: 12, marginBottom: 6 }}>
                {lastAiDiff.reply}
              </Typography.Paragraph>
              {lastAiDiff.warning ? (
                <Alert
                  type="warning"
                  showIcon
                  message={lastAiDiff.warning}
                  style={{ marginBottom: 6, padding: "4px 8px", fontSize: 11.5 }}
                />
              ) : null}
              {lastAiDiff.diff.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {lastAiDiff.diff.map((item, idx) => (
                    <div
                      key={`${item.target_id}-${item.field}-${item.locale ?? ""}-${idx}`}
                      style={{
                        fontSize: 11.5,
                        padding: "4px 6px",
                        borderRadius: 4,
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                      }}
                    >
                      <Space size={4} wrap>
                        <strong>{item.label}</strong>
                        {item.locale ? (
                          <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>
                            {item.locale.toUpperCase()}
                          </Tag>
                        ) : null}
                      </Space>
                      <div style={{ marginTop: 2, wordBreak: "break-word" }}>
                        <span style={{ color: "#94a3b8", textDecoration: "line-through" }}>
                          {item.before || "（默认）"}
                        </span>
                        <span style={{ marginInline: 6, color: "#64748b" }}>→</span>
                        <span style={{ color: "#1d4ed8", fontWeight: 600 }}>
                          {item.after || "（清除）"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {!lastAiDiff && canUndoAi ? (
            <div
              style={{
                marginTop: 8,
                padding: "6px 8px",
                borderRadius: 6,
                background: "#ffffff",
                border: "1px dashed #cbd5e1",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
                flexWrap: "wrap",
              }}
            >
              <Typography.Text type="secondary" ellipsis style={{ fontSize: 11.5, flex: 1 }}>
                {lastAppliedAiTurn?.reply
                  ? `上次 AI 改版：${lastAppliedAiTurn.reply}`
                  : "存在可撤销的 AI 局部改版记录"}
              </Typography.Text>
              <Popconfirm
                title="撤销上次 AI 局部改版？"
                okText="确认撤销"
                cancelText="取消"
                onConfirm={onUndoAiOptimize}
              >
                <Button
                  type="link"
                  size="small"
                  danger
                  icon={<UndoOutlined />}
                  loading={aiUndoing}
                  style={{ padding: 0, height: "auto" }}
                >
                  撤销上次 AI 改版
                </Button>
              </Popconfirm>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="sf-mod-fact-guard" role="note" style={{ marginTop: 8 }}>
        <strong>事实源护栏已开启：</strong>本面板仅修改 <code>structure.json</code> 与{" "}
        <code>design.json</code>；产品规格、SKU 与认证由 <code>dossier.json</code>{" "}
        只读注入，防止拼接改版产生虚假参数。
      </div>
    </>
  );
}
