"use client";

import React, { useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Drawer,
  Empty,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  DownloadOutlined,
  LockOutlined,
  PictureOutlined,
  ReloadOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import type {
  DesignStudioSlotMediaItem,
  DesignStudioState,
  SiteMediaAssetItem,
} from "@siteforge/contracts";
import { requestAdmin } from "../../api";
import type { MediaPickerTarget, UploadedMediaResult } from "./studio-constants";
import { MediaPickerModal } from "./MediaPickerModal";

export interface MediaUploadDrawerProps {
  slug: string;
  canManage: boolean;
  previewRef: string | null;
  slotMedia: DesignStudioSlotMediaItem[];
  mediaPickerTarget: MediaPickerTarget | null;
  selectedBlockHeroImagePath: string | undefined;
  selectedSlideImagePath: string | undefined;
  mediaPool: SiteMediaAssetItem[];
  filteredMediaPool: SiteMediaAssetItem[];
  mediaLoading: boolean;
  mediaRoleFilter: string;
  mediaSearch: string;
  slotMediaDrawerOpen: boolean;
  onCloseMediaPicker: () => void;
  onMediaRoleFilterChange: (role: string) => void;
  onMediaSearchChange: (q: string) => void;
  onRefreshMediaPool: () => void;
  onPickVerifiedMedia: (asset: SiteMediaAssetItem) => void;
  onMediaUploaded: (result: UploadedMediaResult, applyImmediately: boolean) => void;
  onCloseSlotDrawer: () => void;
  onStudioStateUpdated: (nextState: DesignStudioState, refreshCanvas?: boolean) => void;
  onNotify: (type: "success" | "error" | "info", content: string) => void;
}

/**
 * 集成原地 multipart 图片上传（`POST /api/admin/sites/[slug]/media`）的素材槽位对照、锁定、单槽位局部重做抽屉
 * 与已核验图库选择器弹窗。
 */
export function MediaUploadDrawer({
  slug,
  canManage,
  previewRef,
  slotMedia,
  mediaPickerTarget,
  selectedBlockHeroImagePath,
  selectedSlideImagePath,
  mediaPool,
  filteredMediaPool,
  mediaLoading,
  mediaRoleFilter,
  mediaSearch,
  slotMediaDrawerOpen,
  onCloseMediaPicker,
  onMediaRoleFilterChange,
  onMediaSearchChange,
  onRefreshMediaPool,
  onPickVerifiedMedia,
  onMediaUploaded,
  onCloseSlotDrawer,
  onStudioStateUpdated,
  onNotify,
}: MediaUploadDrawerProps) {
  const [uploading, setUploading] = useState(false);
  const [slotMediaFilter, setSlotMediaFilter] = useState<"all" | "reshoot" | "locked">("all");
  const [slotActionBusyKey, setSlotActionBusyKey] = useState<string>("");
  const [slotReworkAssetMap, setSlotReworkAssetMap] = useState<Record<string, string>>({});
  const [slotReworkFallbackMap, setSlotReworkFallbackMap] = useState<
    Record<string, "fit" | "stack" | "">
  >({});
  const [reshootExporting, setReshootExporting] = useState<"" | "markdown" | "json">("");
  const drawerFileInputRef = useRef<HTMLInputElement | null>(null);

  /** 向 `/api/admin/sites/[slug]/media` 执行 multipart 原地图片上传并自动刷新媒体池。 */
  const handleUploadImage = async (file: File | undefined, applyToPickerTarget: boolean) => {
    if (!file || !canManage) return;
    if (file.size > 10 * 1024 * 1024) {
      onNotify("error", "图片体积超过 10 MB 上限，请压缩后重新上传");
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await requestAdmin<UploadedMediaResult>(
        `/api/admin/sites/${encodeURIComponent(slug)}/media`,
        { method: "POST", body: formData }
      );
      onMediaUploaded(res, applyToPickerTarget);
      onNotify(
        "success",
        res.derived_webp_path
          ? `已上传 ${res.asset.label} 并生成优化 WebP 派生图`
          : `已上传实拍图 ${res.asset.label} 至租户已核验媒体池`
      );
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "上传图片失败");
    } finally {
      setUploading(false);
      if (drawerFileInputRef.current) drawerFileInputRef.current.value = "";
    }
  };

  /** 导出当前站点全部待补拍槽位清单（Markdown 或 JSON）。 */
  const handleExportReshootChecklist = async (format: "markdown" | "json") => {
    setReshootExporting(format);
    try {
      const res = await requestAdmin<{ filename: string; content: string; total: number }>(
        `/api/admin/sites/${encodeURIComponent(slug)}/design-studio`,
        {
          method: "POST",
          body: JSON.stringify({ action: "export-reshoot-checklist", format }),
        }
      );
      const mime =
        format === "markdown"
          ? "text/markdown;charset=utf-8"
          : "application/json;charset=utf-8";
      const blob = new Blob([res.content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify("success", `已导出${format === "json" ? " JSON " : ""}补拍清单（${res.total} 项）`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : "导出补拍清单失败");
    } finally {
      setReshootExporting("");
    }
  };

  const filteredSlots = slotMedia.filter((item) => {
    if (slotMediaFilter === "reshoot") return item.action === "request-reshoot";
    if (slotMediaFilter === "locked") return item.locked;
    return true;
  });

  const previewUrlOf = (src?: string) => {
    if (!src) return undefined;
    if (src.startsWith("/media/") && previewRef) {
      return `/preview/${encodeURIComponent(slug)}/${encodeURIComponent(previewRef)}${src}`;
    }
    return src;
  };

  return (
    <>
      <MediaPickerModal
        canManage={canManage}
        uploading={uploading}
        mediaPickerTarget={mediaPickerTarget}
        selectedBlockHeroImagePath={selectedBlockHeroImagePath}
        selectedSlideImagePath={selectedSlideImagePath}
        mediaPool={mediaPool}
        filteredMediaPool={filteredMediaPool}
        mediaLoading={mediaLoading}
        mediaRoleFilter={mediaRoleFilter}
        mediaSearch={mediaSearch}
        onClose={onCloseMediaPicker}
        onMediaRoleFilterChange={onMediaRoleFilterChange}
        onMediaSearchChange={onMediaSearchChange}
        onRefreshMediaPool={onRefreshMediaPool}
        onPickVerifiedMedia={onPickVerifiedMedia}
        onUploadFile={(file, apply) => void handleUploadImage(file, apply)}
      />

      <Drawer
        title={
          <Space size={8}>
            <PictureOutlined />
            <span>素材槽位与原地上传</span>
          </Space>
        }
        open={slotMediaDrawerOpen}
        onClose={onCloseSlotDrawer}
        width={640}
        extra={
          <Space size={6}>
            {canManage ? (
              <>
                <input
                  ref={drawerFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  style={{ display: "none" }}
                  onChange={(e) => void handleUploadImage(e.target.files?.[0], false)}
                />
                <Button
                  size="small"
                  type="primary"
                  icon={<UploadOutlined />}
                  loading={uploading}
                  onClick={() => drawerFileInputRef.current?.click()}
                >
                  上传实拍图
                </Button>
              </>
            ) : null}
            <Button
              size="small"
              icon={<DownloadOutlined />}
              loading={reshootExporting === "markdown"}
              onClick={() => void handleExportReshootChecklist("markdown")}
            >
              导出补拍清单 (.md)
            </Button>
            <Button
              size="small"
              icon={<DownloadOutlined />}
              loading={reshootExporting === "json"}
              onClick={() => void handleExportReshootChecklist("json")}
            >
              JSON
            </Button>
          </Space>
        }
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            支持原地上传 PNG/JPEG/WebP 实拍图（自动异步派生 WebP）、对比原图与桌面/移动派生变体、锁定槽位防止重建覆盖，以及仅重做单个素材槽位。
          </Typography.Text>

          <Segmented
            size="small"
            value={slotMediaFilter}
            onChange={(v) => setSlotMediaFilter(v as "all" | "reshoot" | "locked")}
            options={[
              { label: `全部槽位 (${slotMedia.length})`, value: "all" },
              {
                label: `需补拍 (${slotMedia.filter((s) => s.action === "request-reshoot").length})`,
                value: "reshoot",
              },
              { label: `已锁定 (${slotMedia.filter((s) => s.locked).length})`, value: "locked" },
            ]}
          />

          {filteredSlots.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="当前筛选条件下暂无素材槽位" />
          ) : (
            <Space direction="vertical" size={10} style={{ width: "100%" }}>
              {filteredSlots.map((slotItem) => {
                const busy = slotActionBusyKey === slotItem.slot_key;
                const chosenAsset =
                  slotReworkAssetMap[slotItem.slot_key] ?? slotItem.original_src ?? "";
                const chosenFallback =
                  slotReworkFallbackMap[slotItem.slot_key] ?? slotItem.layout_fallback ?? "";

                return (
                  <Card
                    key={slotItem.slot_key}
                    size="small"
                    title={
                      <Space size={6} wrap>
                        <Typography.Text strong style={{ fontSize: 12.5 }}>
                          {slotItem.route} · {slotItem.slot}
                        </Typography.Text>
                        <Tag
                          color={
                            slotItem.action === "request-reshoot"
                              ? "error"
                              : slotItem.action === "derive"
                                ? "blue"
                                : "default"
                          }
                          style={{ marginInlineEnd: 0, fontSize: 11 }}
                        >
                          {slotItem.action}
                        </Tag>
                        <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>
                          {slotItem.provenance}
                        </Tag>
                        {slotItem.layout_fallback ? (
                          <Tag color="warning" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                            回退：{slotItem.layout_fallback}
                          </Tag>
                        ) : null}
                      </Space>
                    }
                    extra={
                      <Tooltip
                        title={
                          slotItem.locked
                            ? "已锁定：重建或重做不会覆盖此槽位"
                            : "未锁定：允许重建或单槽位重做"
                        }
                      >
                        <Switch
                          size="small"
                          checked={slotItem.locked}
                          disabled={!canManage || busy}
                          checkedChildren={<LockOutlined />}
                          onChange={async (checked) => {
                            setSlotActionBusyKey(slotItem.slot_key);
                            try {
                              const res = await requestAdmin<{ state: DesignStudioState }>(
                                `/api/admin/sites/${encodeURIComponent(slug)}/design-studio`,
                                {
                                  method: "POST",
                                  body: JSON.stringify({
                                    action: "lock-slot",
                                    slot_key: slotItem.slot_key,
                                    locked: checked,
                                  }),
                                }
                              );
                              onStudioStateUpdated(res.state, false);
                              onNotify("success", checked ? "已锁定该素材槽位" : "已解锁该素材槽位");
                            } catch (err) {
                              onNotify("error", err instanceof Error ? err.message : "切换槽位锁定失败");
                            } finally {
                              setSlotActionBusyKey("");
                            }
                          }}
                        />
                      </Tooltip>
                    }
                  >
                    <Space direction="vertical" size={8} style={{ width: "100%" }}>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                          gap: 8,
                        }}
                      >
                        <div style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: 6 }}>
                          <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>
                            原图 ({slotItem.original_width ?? 0}×{slotItem.original_height ?? 0})
                          </div>
                          {slotItem.original_src ? (
                            <img
                              src={previewUrlOf(slotItem.original_src)}
                              alt="原图"
                              style={{ width: "100%", height: 72, objectFit: "cover", borderRadius: 4, background: "#f8fafc" }}
                            />
                          ) : (
                            <div style={{ fontSize: 11, color: "#94a3b8", padding: "22px 0", textAlign: "center" }}>
                              暂无原图
                            </div>
                          )}
                        </div>
                        <div style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: 6 }}>
                          <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>
                            桌面派生 ({slotItem.desktop ? `${slotItem.desktop.width}×${slotItem.desktop.height}` : "—"})
                          </div>
                          {slotItem.desktop ? (
                            <img
                              src={previewUrlOf(slotItem.desktop.src)}
                              alt="桌面派生图"
                              style={{ width: "100%", height: 72, objectFit: "cover", borderRadius: 4, background: "#f8fafc" }}
                            />
                          ) : (
                            <div style={{ fontSize: 11, color: "#94a3b8", padding: "22px 0", textAlign: "center" }}>
                              未派生
                            </div>
                          )}
                        </div>
                        <div style={{ border: "1px solid #e2e8f0", borderRadius: 6, padding: 6 }}>
                          <div style={{ fontSize: 11, color: "#64748b", marginBottom: 4 }}>
                            移动派生 ({slotItem.mobile ? `${slotItem.mobile.width}×${slotItem.mobile.height}` : "—"})
                          </div>
                          {slotItem.mobile ? (
                            <img
                              src={previewUrlOf(slotItem.mobile.src)}
                              alt="移动派生图"
                              style={{ width: "100%", height: 72, objectFit: "cover", borderRadius: 4, background: "#f8fafc" }}
                            />
                          ) : (
                            <div style={{ fontSize: 11, color: "#94a3b8", padding: "22px 0", textAlign: "center" }}>
                              未派生
                            </div>
                          )}
                        </div>
                      </div>

                      {slotItem.reshoot_spec ? (
                        <Alert
                          type="warning"
                          showIcon
                          message={`待补拍要求：${slotItem.reshoot_spec.sku ? `SKU ${slotItem.reshoot_spec.sku} · ` : ""}${slotItem.reshoot_spec.angle} · 最低 ${slotItem.reshoot_spec.min_width}×${slotItem.reshoot_spec.min_height}`}
                        />
                      ) : null}

                      {canManage ? (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <Select
                            size="small"
                            allowClear
                            placeholder="选择已核验实拍图（可选）"
                            style={{ flex: 1, minWidth: 180 }}
                            disabled={slotItem.locked || busy}
                            value={chosenAsset || undefined}
                            onChange={(val) =>
                              setSlotReworkAssetMap((prev) => ({ ...prev, [slotItem.slot_key]: val ?? "" }))
                            }
                            options={mediaPool.map((m) => ({
                              value: m.path,
                              label: `${m.label} (${m.path})`,
                            }))}
                          />
                          <Select
                            size="small"
                            allowClear
                            placeholder="构图回退"
                            style={{ width: 110 }}
                            disabled={slotItem.locked || busy}
                            value={chosenFallback || undefined}
                            onChange={(val) =>
                              setSlotReworkFallbackMap((prev) => ({
                                ...prev,
                                [slotItem.slot_key]: (val as "fit" | "stack" | undefined) ?? "",
                              }))
                            }
                            options={[
                              { value: "fit", label: "完整适配 fit" },
                              { value: "stack", label: "上下堆叠 stack" },
                            ]}
                          />
                          <Button
                            size="small"
                            type="primary"
                            ghost
                            icon={<ReloadOutlined />}
                            loading={busy}
                            disabled={slotItem.locked}
                            onClick={async () => {
                              setSlotActionBusyKey(slotItem.slot_key);
                              try {
                                const payload: {
                                  action: "rework-slot";
                                  slot_key: string;
                                  source_asset_path?: string;
                                  layout_fallback?: "fit" | "stack";
                                } = {
                                  action: "rework-slot",
                                  slot_key: slotItem.slot_key,
                                  ...(chosenAsset ? { source_asset_path: chosenAsset } : {}),
                                  ...(chosenFallback
                                    ? { layout_fallback: chosenFallback as "fit" | "stack" }
                                    : {}),
                                };
                                const res = await requestAdmin<{
                                  state: DesignStudioState;
                                  untouched_pages_count: number;
                                }>(`/api/admin/sites/${encodeURIComponent(slug)}/design-studio`, {
                                  method: "POST",
                                  body: JSON.stringify(payload),
                                });
                                onStudioStateUpdated(res.state, true);
                                onNotify(
                                  "success",
                                  `单槽位局部重做完成（其余 ${res.untouched_pages_count} 个页面保持不变）`
                                );
                              } catch (err) {
                                onNotify("error", err instanceof Error ? err.message : "单槽位局部重做失败");
                              } finally {
                                setSlotActionBusyKey("");
                              }
                            }}
                          >
                            局部重做
                          </Button>
                        </div>
                      ) : null}
                    </Space>
                  </Card>
                );
              })}
            </Space>
          )}
        </Space>
      </Drawer>
    </>
  );
}
