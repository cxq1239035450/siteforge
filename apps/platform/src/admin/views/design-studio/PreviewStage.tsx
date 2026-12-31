"use client";

import React from "react";
import { Button, Card, Empty, Segmented, Space, Tag, Tooltip, Typography } from "antd";
import {
  ExportOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  SaveOutlined,
} from "@ant-design/icons";

export interface PreviewStageProps {
  viewport: "desktop" | "tablet" | "mobile";
  previewMode: "inspect" | "interact";
  stageZoom: "fit" | "75" | "100";
  stageFullscreen: boolean;
  zoomPercent: number;
  hasPreview: boolean;
  iframeSrc: string;
  openPreviewUrl: string;
  hasUnpublishedDraft: boolean;
  candidateRunId: string | null;
  isLivePreview: boolean;
  canManage: boolean;
  saving: boolean;
  frameWidth: number;
  frameHeight: number;
  effectiveScale: number;
  scaledWidth: number;
  scaledHeight: number;
  lastHotPatchMs: number | null;
  stageRef: React.RefObject<HTMLDivElement | null>;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  onStageZoomChange: (zoom: "fit" | "75" | "100") => void;
  onToggleFullscreen: () => void;
  onFrameLoad: () => void;
  onSaveDraft: () => void;
  onNavigateProfile?: () => void;
}

/** 中栏双视口双模式缩放实时预览画布（支持 `<50ms` 乐观热补丁状态指示与全屏展开）。 */
export function PreviewStage({
  viewport,
  previewMode,
  stageZoom,
  stageFullscreen,
  zoomPercent,
  hasPreview,
  iframeSrc,
  openPreviewUrl,
  hasUnpublishedDraft,
  candidateRunId,
  isLivePreview,
  canManage,
  saving,
  frameWidth,
  frameHeight,
  effectiveScale,
  scaledWidth,
  scaledHeight,
  lastHotPatchMs,
  stageRef,
  iframeRef,
  onStageZoomChange,
  onToggleFullscreen,
  onFrameLoad,
  onSaveDraft,
  onNavigateProfile,
}: PreviewStageProps) {
  return (
    <Card
      size="small"
      className="design-studio-canvas-card"
      title={
        <Space size={8} wrap>
          <span>实时预览画布</span>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {previewMode === "interact"
              ? "交互测试模式：链接、轮播、手风琴与筛选器可真实点击"
              : "选区编辑模式：点选任意区块、轮播单帧或页头页脚横幅，↑/↓ 切换层级，右键选上级"}
          </Typography.Text>
        </Space>
      }
      extra={
        <Space size={6} wrap>
          {lastHotPatchMs !== null ? (
            <Tooltip title="本次调色/间距/显隐/文案通过 postMessage 热补丁即时更新，点击「保存为预览草稿」后执行完整服务端编译">
              <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                热预览 {lastHotPatchMs < 1 ? "<1" : Math.round(lastHotPatchMs)}ms
              </Tag>
            </Tooltip>
          ) : null}
          <Tooltip title={`当前缩放比例 ${zoomPercent}%`}>
            <Segmented
              size="small"
              value={stageZoom}
              onChange={(val) => onStageZoomChange(val as "fit" | "75" | "100")}
              options={[
                { label: "自适应", value: "fit" },
                { label: "75%", value: "75" },
                { label: "100%", value: "100" },
              ]}
            />
          </Tooltip>
          <Tooltip title={stageFullscreen ? "退出全屏画布 (Esc)" : "全屏展开画布"}>
            <Button
              size="small"
              aria-label={stageFullscreen ? "退出全屏画布" : "全屏展开画布"}
              icon={stageFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
              onClick={onToggleFullscreen}
            />
          </Tooltip>
          <Tooltip title="在新标签页打开完整前台预览（无设计台选区框）">
            <Button
              size="small"
              icon={<ExportOutlined />}
              href={openPreviewUrl || undefined}
              target="_blank"
              rel="noopener noreferrer"
              disabled={!openPreviewUrl}
            >
              新标签
            </Button>
          </Tooltip>
          {hasUnpublishedDraft && candidateRunId ? (
            <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
              待发布草稿 · {candidateRunId.slice(0, 8)}
            </Tag>
          ) : isLivePreview ? (
            <Tag color="green" style={{ marginInlineEnd: 0 }}>
              线上正式版
            </Tag>
          ) : (
            <Tag style={{ marginInlineEnd: 0 }}>尚未生成预览</Tag>
          )}
        </Space>
      }
    >
      <div
        ref={stageRef}
        className={`design-studio-stage is-${viewport} is-zoom-${stageZoom} is-mode-${previewMode}`}
      >
        {!hasPreview ? (
          <Empty
            description="该站点尚未发布正式版本，且当前暂无待发布草稿预览"
            style={{ padding: "48px 16px" }}
          >
            <Space wrap>
              {canManage ? (
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  onClick={onSaveDraft}
                >
                  生成首个预览草稿
                </Button>
              ) : null}
              {onNavigateProfile ? (
                <Button onClick={onNavigateProfile}>前往企业资料查看状态</Button>
              ) : null}
            </Space>
          </Empty>
        ) : iframeSrc ? (
          <div
            className="design-studio-stage-scaler"
            style={{ width: scaledWidth, height: scaledHeight }}
          >
            <iframe
              ref={iframeRef}
              onLoad={onFrameLoad}
              style={{
                width: frameWidth,
                height: frameHeight,
                transform: `scale(${effectiveScale})`,
              }}
              key={iframeSrc}
              src={iframeSrc}
              title="SiteForge Visual Design Preview"
              className="design-studio-iframe"
            />
          </div>
        ) : (
          <Empty description="当前语种暂无可预览页面" />
        )}
      </div>
    </Card>
  );
}
