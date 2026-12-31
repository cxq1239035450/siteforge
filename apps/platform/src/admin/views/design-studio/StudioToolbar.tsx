"use client";

import React from "react";
import { Alert, Button, Popconfirm, Segmented, Select, Space, Tag, Tooltip, Typography } from "antd";
import {
  AimOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  CloudUploadOutlined,
  CodeOutlined,
  DesktopOutlined,
  InteractionOutlined,
  MobileOutlined,
  PauseCircleOutlined,
  PictureOutlined,
  PlayCircleOutlined,
  RedoOutlined,
  ReloadOutlined,
  RocketOutlined,
  RollbackOutlined,
  SaveOutlined,
  TabletOutlined,
  ThunderboltOutlined,
  UndoOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import type { BuildHistoryItem, PageType, SiteOptimizeTurn } from "@siteforge/contracts";

export interface StudioToolbarProps {
  fromWall?: boolean;
  toolsExpanded: boolean;
  dirty: boolean;
  hasUnpublishedDraft: boolean;
  isLivePreview: boolean;
  candidateRunId: string | null;
  liveVersionId: string | null;
  activeCandidateRecord: BuildHistoryItem | null;
  canManage: boolean;
  layoutEditable: boolean;
  reshootCount: number;
  locales: string[];
  activeLocale: string;
  activeRouteDisplay: string;
  routeLoading: boolean;
  localeRouteOptions: Array<{ value: string; label: string; pageType: PageType }>;
  viewport: "desktop" | "tablet" | "mobile";
  previewMode: "inspect" | "interact";
  animationsPaused: boolean;
  hasPreview: boolean;
  liveContrast: {
    primary: number;
    accent: number;
    isDarkMood: boolean;
    pass: boolean;
  } | null;
  score: number | null;
  localUndoCount: number;
  localRedoCount: number;
  activeUndoKind: "studio" | "ai" | null;
  activeUndoBusy: boolean;
  canRedoServer: boolean;
  redoingServer: boolean;
  revisionCursorLabel: string | null;
  lastAppliedAiTurn: SiteOptimizeTurn | null;
  saving: boolean;
  overflow: number;
  onToggleToolsExpanded: () => void;
  onDiscardDraft: () => void;
  onOpenSlotMediaDrawer: () => void;
  onOpenReleaseDrawer: () => void;
  onLocaleChange: (locale: string) => void;
  onRouteChange: (route: string) => void;
  onViewportChange: (viewport: "desktop" | "tablet" | "mobile") => void;
  onPreviewModeChange: (mode: "inspect" | "interact") => void;
  onToggleAnimationsPaused: () => void;
  onLocalUndo: () => void;
  onLocalRedo: () => void;
  onAiSmartAssemble: () => void;
  onOpenExportModal: () => void;
  onRefreshCanvas: () => void;
  onServerUndo: () => void;
  onServerRedo: () => void;
  onUndoAiOptimize: () => void;
  onSaveDraft: () => void;
}

/** 设计台顶部版本状态条、核心编辑工具栏与实时门禁提示条。 */
export function StudioToolbar({
  fromWall,
  toolsExpanded,
  dirty,
  hasUnpublishedDraft,
  isLivePreview,
  candidateRunId,
  liveVersionId,
  activeCandidateRecord,
  canManage,
  layoutEditable,
  reshootCount,
  locales,
  activeLocale,
  activeRouteDisplay,
  routeLoading,
  localeRouteOptions,
  viewport,
  previewMode,
  animationsPaused,
  hasPreview,
  liveContrast,
  score,
  localUndoCount,
  localRedoCount,
  activeUndoKind,
  activeUndoBusy,
  canRedoServer,
  redoingServer,
  revisionCursorLabel,
  lastAppliedAiTurn,
  saving,
  overflow,
  onToggleToolsExpanded,
  onDiscardDraft,
  onOpenSlotMediaDrawer,
  onOpenReleaseDrawer,
  onLocaleChange,
  onRouteChange,
  onViewportChange,
  onPreviewModeChange,
  onToggleAnimationsPaused,
  onLocalUndo,
  onLocalRedo,
  onAiSmartAssemble,
  onOpenExportModal,
  onRefreshCanvas,
  onServerUndo,
  onServerRedo,
  onUndoAiOptimize,
  onSaveDraft,
}: StudioToolbarProps) {
  return (
    <>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          padding: "9px 14px",
          borderRadius: 10,
          border: dirty
            ? "1px solid #fcd34d"
            : hasUnpublishedDraft
              ? "1px solid #93c5fd"
              : isLivePreview
                ? "1px solid #86efac"
                : "1px solid #e2e8f0",
          background: dirty
            ? "#fffbeb"
            : hasUnpublishedDraft
              ? "#eff6ff"
              : isLivePreview
                ? "#ecfdf5"
                : "#f8fafc",
        }}
      >
        <Space wrap size={8}>
          {dirty ? (
            <Tag color="warning" icon={<WarningOutlined />} style={{ marginInlineEnd: 0 }}>
              有未保存修改
            </Tag>
          ) : hasUnpublishedDraft ? (
            <Tag color="processing" icon={<CloudUploadOutlined />} style={{ marginInlineEnd: 0 }}>
              未上线草稿（线上仍为旧版）
            </Tag>
          ) : isLivePreview ? (
            <Tag color="success" icon={<CheckCircleOutlined />} style={{ marginInlineEnd: 0 }}>
              线上正式版
            </Tag>
          ) : (
            <Tag style={{ marginInlineEnd: 0 }}>尚未生成预览</Tag>
          )}

          {hasUnpublishedDraft && candidateRunId ? (
            <Tag color="blue" style={{ marginInlineEnd: 0 }}>
              草稿 {candidateRunId.slice(0, 8)}
            </Tag>
          ) : null}

          {liveVersionId ? (
            <Tag color="green" style={{ marginInlineEnd: 0 }}>
              线上版 {liveVersionId === "legacy" ? "历史版" : liveVersionId.slice(0, 8)}
            </Tag>
          ) : (
            <Tag style={{ marginInlineEnd: 0 }}>线上尚未发布</Tag>
          )}

          {revisionCursorLabel ? (
            <Tag color="purple" style={{ marginInlineEnd: 0 }}>
              版本栈 {revisionCursorLabel}
            </Tag>
          ) : null}

          {hasUnpublishedDraft && activeCandidateRecord ? (
            <Tag
              color={
                activeCandidateRecord.stale
                  ? "warning"
                  : activeCandidateRecord.verified
                    ? "success"
                    : "default"
              }
              style={{ marginInlineEnd: 0 }}
            >
              {activeCandidateRecord.stale
                ? "资料已更新，需重新生成"
                : activeCandidateRecord.verified
                  ? "已通过复验，可发布"
                  : "待复验"}
            </Tag>
          ) : null}

          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {dirty
              ? "画布正通过热补丁实时预演草稿修改，点击「保存为预览草稿」执行完整服务端编译，不会直接改动线上站点。"
              : hasUnpublishedDraft
                ? liveVersionId
                  ? "当前画布为待发布草稿，线上访客看到的仍是旧版，确认无误后可一键复验并发布上线。"
                  : "当前画布为待发布草稿，站点尚未上线，确认无误后可一键复验并发布。"
                : isLivePreview
                  ? "当前画布与线上正式站一致（无未上线草稿），所有编辑均会先保存为隔离草稿。"
                  : "该站点暂无正式版或草稿预览，请先保存生成首个预览草稿。"}
          </Typography.Text>
        </Space>

        <Space wrap size={8}>
          {canManage && dirty ? (
            <Popconfirm
              title="放弃所有未保存的修改？"
              description="将还原为最近一次保存的设计状态，当前未保存调整将被清空。"
              okText="确认放弃"
              okButtonProps={{ danger: true }}
              cancelText="保留修改"
              onConfirm={onDiscardDraft}
            >
              <Button size="small" danger icon={<CloseCircleOutlined />}>
                放弃修改
              </Button>
            </Popconfirm>
          ) : null}

          <Button size="small" icon={<PictureOutlined />} onClick={onOpenSlotMediaDrawer}>
            素材槽位与上传{reshootCount > 0 ? ` (${reshootCount} 待补拍)` : ""}
          </Button>

          {canManage ? (
            <Button
              size="small"
              type={hasUnpublishedDraft && !dirty ? "primary" : "default"}
              icon={<RocketOutlined />}
              onClick={onOpenReleaseDrawer}
            >
              发布与版本管理
            </Button>
          ) : (
            <Tag style={{ marginInlineEnd: 0 }}>只读预览模式</Tag>
          )}
        </Space>
      </div>

      <div className="design-studio-toolbar" data-expanded={fromWall ? toolsExpanded : undefined}>
        {fromWall ? (
          <div className="sf-wall-studio-tools">
            <span>{activeRouteDisplay || "站点预览"}</span>
            <Button aria-expanded={toolsExpanded} onClick={onToggleToolsExpanded}>
              {toolsExpanded ? "收起工具" : dirty ? "编辑与保存" : "展开编辑工具"}
            </Button>
          </div>
        ) : null}
        <Space wrap size={10}>
          <Select
            size="middle"
            style={{ width: 92 }}
            aria-label="站点语种"
            value={activeLocale}
            onChange={onLocaleChange}
            options={locales.map((l) => ({ value: l, label: l.toUpperCase() }))}
          />
          <Select
            size="middle"
            showSearch
            loading={routeLoading}
            optionFilterProp="label"
            style={{ width: 220 }}
            aria-label="页面路由选择"
            value={activeRouteDisplay || undefined}
            onChange={onRouteChange}
            options={localeRouteOptions}
          />
          <Segmented
            value={viewport}
            onChange={(val) => onViewportChange(val as "desktop" | "tablet" | "mobile")}
            options={[
              { label: "桌面", value: "desktop", icon: <DesktopOutlined /> },
              { label: "平板 768", value: "tablet", icon: <TabletOutlined /> },
              { label: "手机 390", value: "mobile", icon: <MobileOutlined /> },
            ]}
          />
          <Segmented
            value={previewMode}
            onChange={(val) => onPreviewModeChange(val as "inspect" | "interact")}
            options={[
              { label: "选区编辑", value: "inspect", icon: <AimOutlined /> },
              { label: "交互测试", value: "interact", icon: <InteractionOutlined /> },
            ]}
          />
          <Tooltip title="暂停首屏轮播与过渡动画，方便稳定点选单帧画面">
            <Button
              type={animationsPaused ? "primary" : "default"}
              ghost={animationsPaused}
              icon={animationsPaused ? <PlayCircleOutlined /> : <PauseCircleOutlined />}
              disabled={!hasPreview}
              onClick={onToggleAnimationsPaused}
            >
              {animationsPaused ? "已暂停动画" : "暂停动画"}
            </Button>
          </Tooltip>
          {liveContrast ? (
            <Tooltip
              title={
                liveContrast.isDarkMood
                  ? `深色主题已结合暗底与浅色文字校核：主色对比度 ${liveContrast.primary}:1，强调色对比度 ${liveContrast.accent}:1`
                  : `主色对比度 ${liveContrast.primary}:1（需 ≥ 4.5:1），强调色对比度 ${liveContrast.accent}:1（需 ≥ 3.0:1）`
              }
            >
              <Tag
                icon={liveContrast.pass ? <CheckCircleOutlined /> : <WarningOutlined />}
                color={liveContrast.pass ? "success" : "error"}
                style={{ marginInlineEnd: 0 }}
              >
                配色对比度 {liveContrast.pass ? "合格" : "不足"} ({liveContrast.primary}:1)
              </Tag>
            </Tooltip>
          ) : null}
          {score !== null ? (
            <Tag color={score >= 85 ? "geekblue" : "warning"} style={{ marginInlineEnd: 0 }}>
              质量分 {score}
            </Tag>
          ) : null}
        </Space>

        <Space wrap size={8}>
          {canManage ? (
            <>
              <Tooltip title="撤销本地草稿编辑">
                <Button
                  icon={<UndoOutlined />}
                  disabled={localUndoCount === 0}
                  onClick={onLocalUndo}
                >
                  撤销
                </Button>
              </Tooltip>
              <Tooltip title="重做已撤销的本地草稿编辑">
                <Button
                  aria-label="重做本地草稿编辑"
                  icon={<RedoOutlined />}
                  disabled={localRedoCount === 0}
                  onClick={onLocalRedo}
                />
              </Tooltip>
              <Tooltip title="一键轮换 3 套行业结构预设（高转化短节奏 / 采购参数优先 / B2B 旗舰标准）">
                <Button
                  className="sf-mod-btn-ai"
                  icon={<ThunderboltOutlined />}
                  onClick={onAiSmartAssemble}
                >
                  AI 智能拼接
                </Button>
              </Tooltip>
            </>
          ) : null}
          <Tooltip title="查看并复制当前页面的 structure.json + design.json 蓝图协议">
            <Button icon={<CodeOutlined />} onClick={onOpenExportModal}>
              导出蓝图 JSON
            </Button>
          </Tooltip>
          <Button icon={<ReloadOutlined />} disabled={!hasPreview} onClick={onRefreshCanvas}>
            刷新画布
          </Button>
          {canManage && activeUndoKind ? (
            <Popconfirm
              title={
                activeUndoKind === "studio"
                  ? "回退设计台多步版本栈至上一步？"
                  : "撤销上次 AI 局部改版？"
              }
              description={
                activeUndoKind === "studio"
                  ? "将回退到上一份已保存版本，并保留重做指针以便随时前进恢复。"
                  : lastAppliedAiTurn?.reply
                    ? `将回退上次 AI 改动（${lastAppliedAiTurn.reply}）。`
                    : "将回退最近一次 AI 局部改版并恢复先前预览。"
              }
              okText="确认撤销"
              cancelText="取消"
              onConfirm={activeUndoKind === "studio" ? onServerUndo : onUndoAiOptimize}
            >
              <Tooltip title="支持多步撤销已保存版本（无单步冲突，可连续回退）">
                <Button icon={<RollbackOutlined />} loading={activeUndoBusy} disabled={dirty}>
                  {activeUndoKind === "studio" ? "撤销上次保存" : "撤销上次 AI 改版"}
                </Button>
              </Tooltip>
            </Popconfirm>
          ) : canManage ? (
            <Tooltip title="暂无可撤销的保存或 AI 改版记录">
              <Button icon={<RollbackOutlined />} disabled>
                撤销上次保存 / AI 改版
              </Button>
            </Tooltip>
          ) : null}
          {canManage && canRedoServer ? (
            <Tooltip title="前进重做设计台已撤销的已保存版本">
              <Button
                icon={<RedoOutlined />}
                loading={redoingServer}
                disabled={dirty}
                onClick={onServerRedo}
              >
                重做版本
              </Button>
            </Tooltip>
          ) : null}
          {canManage ? (
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={saving}
              disabled={
                (!dirty && Boolean(candidateRunId)) ||
                (dirty && (overflow > 1 || !liveContrast?.pass))
              }
              onClick={onSaveDraft}
            >
              保存为预览草稿
            </Button>
          ) : null}
        </Space>
      </div>

      {dirty && overflow > 1 ? (
        <Alert
          type="error"
          showIcon
          message={`当前视口横向溢出 ${overflow}px，请调整样式后保存`}
        />
      ) : null}
      {dirty && !liveContrast?.pass ? (
        <Alert
          type="error"
          showIcon
          message={
            liveContrast?.isDarkMood
              ? "暗色主题配色对比度不足：主色需相对白字或暗底达到 4.5:1，强调色需达到 3:1"
              : "配色对比度不足，主色需达到 4.5:1，强调色需达到 3:1"
          }
        />
      ) : null}
      {!layoutEditable ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 4 }}
          message="当前站点基于参考站授权蓝图构建：顶层区块顺序已锁定，仍可自由点选修改轮播单帧、页头与页脚横幅及单区块样式。"
        />
      ) : null}
    </>
  );
}
