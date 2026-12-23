"use client";

/**
 * @file 全局后台资料导入悬浮任务坞
 * @description 挂载在管理后台主壳层右下角：当管理员将 200 MB 资料导入弹窗收起到后台或切换到任意其他菜单时，
 * 持续展示实时上传/解压/扫描件识图进度，并在「可读目录树预览」就绪时提供一键唤起确认入口。
 */
import React, { useEffect } from "react";
import { Button, Progress, Space, Tag } from "antd";
import {
  CheckCircleOutlined,
  CloseOutlined,
  FolderViewOutlined,
  LoadingOutlined,
} from "@ant-design/icons";
import {
  dismissIntakeFloatingDock,
  hydrateActiveMaterialIntake,
  requestOpenIntakeWorkbench,
  useMaterialIntakeState,
} from "../intake-coordinator";

interface MaterialIntakeDockProps {
  onNavigateToSites: () => void;
}

/** 渲染跨菜单常驻的后台资料预处理悬浮胶囊。 */
export function MaterialIntakeDock({ onNavigateToSites }: MaterialIntakeDockProps) {
  const { job, upload, wizardModalOpen, dismissedDock } = useMaterialIntakeState();

  useEffect(() => {
    void hydrateActiveMaterialIntake();
  }, []);

  if (!job || wizardModalOpen || dismissedDock) return null;

  const isRunning =
    Boolean(upload?.active) ||
    job.stage === "uploading" ||
    job.stage === "scanning" ||
    job.stage === "normalizing" ||
    job.stage === "vision_ocr" ||
    job.stage === "extracting_draft";

  const isReadyToConfirm = job.stage === "ready_for_review";
  const isDraftReady = job.stage === "draft_ready";
  const percent = upload?.active ? upload.percent : job.progress.percent;

  const handleOpen = () => {
    onNavigateToSites();
    window.setTimeout(() => {
      requestOpenIntakeWorkbench();
    }, 30);
  };

  return (
    <div
      className="sf-intake-floating-dock"
      data-ready={isReadyToConfirm || isDraftReady ? "true" : "false"}
      role="status"
      aria-live="polite"
    >
      <div className="sf-intake-dock-head">
        <Space size={6}>
          {isRunning ? (
            <LoadingOutlined style={{ color: "#2563eb" }} />
          ) : (
            <CheckCircleOutlined
              style={{ color: isReadyToConfirm || isDraftReady ? "#16a34a" : "#dc2626" }}
            />
          )}
          <strong style={{ fontSize: 13, color: "#0f172a" }}>
            {job.title.slice(0, 22)}
          </strong>
          {isReadyToConfirm ? (
            <Tag color="success" style={{ marginInlineEnd: 0 }}>
              待预览确认
            </Tag>
          ) : isDraftReady ? (
            <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
              草稿就绪
            </Tag>
          ) : isRunning ? (
            <Tag color="processing" style={{ marginInlineEnd: 0 }}>
              后台处理中
            </Tag>
          ) : (
            <Tag color="error" style={{ marginInlineEnd: 0 }}>
              需关注
            </Tag>
          )}
        </Space>

        {!isRunning && (
          <Button
            type="text"
            size="small"
            aria-label="关闭悬浮卡片"
            icon={<CloseOutlined />}
            onClick={dismissIntakeFloatingDock}
          />
        )}
      </div>

      {isRunning && (
        <Progress
          percent={percent}
          size="small"
          status="active"
          style={{ marginBlock: 2 }}
        />
      )}

      <div className="sf-intake-dock-sub">
        {upload?.active
          ? `流式上传中 ${upload.percent}% · ${upload.currentFileName}`
          : isReadyToConfirm
            ? `已转译 ${job.progress.ready_files} 个可读文件 · ${job.progress.extracted_images} 张图片，请预览确认建站`
            : isDraftReady
              ? `已提取 ${job.parse_result?.draft.products.length ?? 0} 款产品，点击继续生成站点`
              : job.stage === "vision_ocr"
                ? `扫描件大模型识图中 (${job.progress.scanned_pages_recognized} 页) · ${job.progress.current_file ?? ""}`
                : job.progress.current_file
                  ? `正在处理：${job.progress.current_file}`
                  : job.error || "后台运行中..."}
      </div>

      <Button
        type={isReadyToConfirm || isDraftReady ? "primary" : "default"}
        size="small"
        block
        icon={<FolderViewOutlined />}
        onClick={handleOpen}
      >
        {isReadyToConfirm
          ? "打开可读目录树预览并确认建站"
          : isDraftReady
            ? "打开草稿并生成站点"
            : "查看实时执行流程与目录"}
      </Button>
    </div>
  );
}
