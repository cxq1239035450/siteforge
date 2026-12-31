"use client";

import React, { useRef } from "react";
import { Button, Empty, Input, Modal, Segmented, Skeleton, Space, Tag, Typography } from "antd";
import { ReloadOutlined, UploadOutlined } from "@ant-design/icons";
import type { SiteMediaAssetItem } from "@siteforge/contracts";
import { MEDIA_ROLE_LABELS, type MediaPickerTarget } from "./studio-constants";

export interface MediaPickerModalProps {
  canManage: boolean;
  uploading: boolean;
  mediaPickerTarget: MediaPickerTarget | null;
  selectedBlockHeroImagePath: string | undefined;
  selectedSlideImagePath: string | undefined;
  mediaPool: SiteMediaAssetItem[];
  filteredMediaPool: SiteMediaAssetItem[];
  mediaLoading: boolean;
  mediaRoleFilter: string;
  mediaSearch: string;
  onClose: () => void;
  onMediaRoleFilterChange: (role: string) => void;
  onMediaSearchChange: (q: string) => void;
  onRefreshMediaPool: () => void;
  onPickVerifiedMedia: (asset: SiteMediaAssetItem) => void;
  onUploadFile: (file: File | undefined, applyImmediately: boolean) => void;
}

/** 已核验 `/media/*` 实拍图库选择器模态框（集成管理员原地上传与即时应用）。 */
export function MediaPickerModal({
  canManage,
  uploading,
  mediaPickerTarget,
  selectedBlockHeroImagePath,
  selectedSlideImagePath,
  mediaPool,
  filteredMediaPool,
  mediaLoading,
  mediaRoleFilter,
  mediaSearch,
  onClose,
  onMediaRoleFilterChange,
  onMediaSearchChange,
  onRefreshMediaPool,
  onPickVerifiedMedia,
  onUploadFile,
}: MediaPickerModalProps) {
  const pickerFileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <Modal
      title={`已核验实拍图库（${mediaPickerTarget?.label ?? "当前选区"}）`}
      open={Boolean(mediaPickerTarget)}
      onCancel={onClose}
      footer={null}
      width={760}
    >
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            所有候选图片均来自本租户工作区已核验的 <code>/media/*</code> 资产池（仅放行真实 PNG/JPEG/WebP，≤ 10 MB）。
          </Typography.Text>
          {canManage ? (
            <>
              <input
                ref={pickerFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  onUploadFile(file, true);
                }}
              />
              <Button
                size="small"
                type="primary"
                icon={<UploadOutlined />}
                loading={uploading}
                onClick={() => pickerFileInputRef.current?.click()}
              >
                上传新实拍图并应用
              </Button>
            </>
          ) : null}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <Segmented
            size="small"
            value={mediaRoleFilter}
            onChange={(val) => onMediaRoleFilterChange(String(val))}
            options={[
              { label: `全部 (${mediaPool.length})`, value: "all" },
              { label: "首屏", value: "hero" },
              { label: "工厂", value: "factory" },
              { label: "产品", value: "product" },
              { label: "素材", value: "raw" },
            ]}
          />
          <Space size={6}>
            <Input.Search
              size="small"
              allowClear
              placeholder="按标签、SKU 或文件名筛选"
              style={{ width: 210 }}
              value={mediaSearch}
              onChange={(e) => onMediaSearchChange(e.target.value)}
            />
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={mediaLoading}
              onClick={onRefreshMediaPool}
            >
              刷新
            </Button>
          </Space>
        </div>

        {mediaLoading && mediaPool.length === 0 ? (
          <Skeleton active paragraph={{ rows: 4 }} />
        ) : filteredMediaPool.length === 0 ? (
          <Empty description="当前筛选条件下暂无已核验实拍图片" />
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(168px, 1fr))",
              gap: 10,
              maxHeight: 420,
              overflowY: "auto",
              padding: 2,
            }}
          >
            {filteredMediaPool.map((asset) => {
              const isSelectedAsset =
                mediaPickerTarget?.kind === "slide"
                  ? selectedSlideImagePath === asset.path
                  : selectedBlockHeroImagePath === asset.path;

              return (
                <button
                  key={asset.path}
                  type="button"
                  disabled={!canManage}
                  onClick={() => onPickVerifiedMedia(asset)}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    padding: 8,
                    borderRadius: 8,
                    textAlign: "start",
                    border: isSelectedAsset ? "2px solid #2563eb" : "1px solid #e2e8f0",
                    background: isSelectedAsset ? "#eff6ff" : "#ffffff",
                    cursor: canManage ? "pointer" : "default",
                  }}
                >
                  <img
                    src={asset.preview_url}
                    alt={asset.label}
                    loading="lazy"
                    style={{
                      width: "100%",
                      height: 98,
                      objectFit: "cover",
                      borderRadius: 5,
                      background: "#f1f5f9",
                    }}
                  />
                  <Typography.Text strong ellipsis style={{ fontSize: 12, width: "100%" }}>
                    {asset.label}
                  </Typography.Text>
                  <Space size={4} wrap>
                    <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>
                      {MEDIA_ROLE_LABELS[asset.source_role]}
                    </Tag>
                    {asset.width > 0 && asset.height > 0 ? (
                      <Tag color="default" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                        {asset.width}×{asset.height}
                      </Tag>
                    ) : null}
                    {asset.related_sku ? (
                      <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                        {asset.related_sku}
                      </Tag>
                    ) : null}
                  </Space>
                  <Typography.Text type="secondary" ellipsis style={{ fontSize: 10.5, width: "100%" }}>
                    {asset.path}
                  </Typography.Text>
                </button>
              );
            })}
          </div>
        )}
      </Space>
    </Modal>
  );
}
