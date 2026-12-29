"use client";

import React, { useMemo } from "react";
import { Button, Modal, Space, Typography, message } from "antd";
import { CopyOutlined, DownloadOutlined } from "@ant-design/icons";
import "./modular-builder.css";

export interface BlueprintExportModalProps {
  open: boolean;
  onClose: () => void;
  slug: string;
  payload: Record<string, unknown>;
}

/** 导出与复制当前设计台完整蓝图协议（structure.json + design.json）的弹窗组件。 */
export function BlueprintExportModal({
  open,
  onClose,
  slug,
  payload,
}: BlueprintExportModalProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const formattedJson = useMemo(() => JSON.stringify(payload, null, 2), [payload]);

  /** 复制完整蓝图 JSON 到系统剪贴板，并在不支持 Clipboard API 时降级提示。 */
  const handleCopyJson = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(formattedJson);
        messageApi.success("蓝图 JSON 已复制到剪贴板");
        return;
      }
    } catch {
      // 回退至文本选中拷贝
    }
    try {
      const textarea = document.createElement("textarea");
      textarea.value = formattedJson;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
      messageApi.success("蓝图 JSON 已复制到剪贴板");
    } catch {
      messageApi.warning("浏览器限制了剪贴板写入，请手动全选下方 JSON 复制");
    }
  };

  /** 将当前蓝图 JSON 下载为本地文件以便归档或跨站复用。 */
  const handleDownloadJson = () => {
    const blob = new Blob([formattedJson], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${slug || "siteforge"}-blueprint.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    messageApi.success("蓝图 JSON 文件已开始下载");
  };

  return (
    <>
      {contextHolder}
      <Modal
        title="导出的蓝图协议（structure.json + design.json）"
        open={open}
        onCancel={onClose}
        width={740}
        footer={
          <Space>
            <Button icon={<DownloadOutlined />} onClick={handleDownloadJson}>
              下载 JSON
            </Button>
            <Button type="primary" icon={<CopyOutlined />} onClick={() => void handleCopyJson()}>
              复制 JSON
            </Button>
            <Button onClick={onClose}>完成</Button>
          </Space>
        }
      >
        <Space direction="vertical" size={10} style={{ width: "100%" }}>
          <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12.5 }}>
            与 SiteForge 平台协议一致：页面蓝图仅保存「模块顺序、显隐、变体、配色和受控文案覆写」，企业业务事实始终保存在独立的{" "}
            <code>dossier.json</code>。
          </Typography.Paragraph>
          <pre className="sf-mod-json-pre">{formattedJson}</pre>
        </Space>
      </Modal>
    </>
  );
}
