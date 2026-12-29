"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Tooltip } from "antd";
import {
  AlertCircle,
  ArrowUpRight,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type { TenantSiteItem } from "@siteforge/contracts";
import { authorizePreview } from "../../api";
import type { LivePreviewMode } from "./MissionControlTypes";

const PREVIEW_VIRTUAL_WIDTH = 1440;
const PREVIEW_VIRTUAL_HEIGHT = 900;

export interface SiteLivePreviewCardProps {
  selectedSiteSlug: string;
  site?: TenantSiteItem;
  siteTitle: string;
  totalPages: number;
  releasesCount: number;
  onOpenStudio: () => void;
}

/** 渲染实时站点缩略预览卡片：等比缩放 1440×900 真实 SSR 独立站页面，支持正式站/候选草稿一键切换。 */
export function SiteLivePreviewCard({
  selectedSiteSlug,
  site,
  siteTitle,
  totalPages,
  releasesCount,
  onOpenStudio,
}: SiteLivePreviewCardProps) {
  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const candidatePreviewId = site?.candidate_id ?? site?.forge_candidate ?? "";
  const canShowLivePreview = site?.published !== false;

  const [previewMode, setPreviewMode] = useState<LivePreviewMode>(() =>
    !canShowLivePreview && Boolean(candidatePreviewId) ? "candidate" : "live"
  );
  const [candidatePreviewUrl, setCandidatePreviewUrl] = useState<string>("");
  const [candidatePreviewLoading, setCandidatePreviewLoading] =
    useState<boolean>(false);
  const [candidatePreviewError, setCandidatePreviewError] =
    useState<string>("");
  const [previewLoaded, setPreviewLoaded] = useState<boolean>(false);
  const [previewNonce, setPreviewNonce] = useState<number>(0);
  const [previewScale, setPreviewScale] = useState<number>(0.36);

  useEffect(() => {
    const nextDefault: LivePreviewMode =
      !canShowLivePreview && Boolean(candidatePreviewId) ? "candidate" : "live";
    setPreviewMode(nextDefault);
    setCandidatePreviewUrl("");
    setCandidatePreviewError("");
    setPreviewLoaded(false);
  }, [canShowLivePreview, candidatePreviewId, selectedSiteSlug]);

  const liveStorefrontUrl = useMemo(() => {
    if (!canShowLivePreview) return "";
    if (site?.preview_url) return site.preview_url;
    const defaultLocale = site?.default_locale || site?.locales?.[0] || "en";
    return `/sites/${encodeURIComponent(selectedSiteSlug)}/${encodeURIComponent(defaultLocale)}`;
  }, [
    canShowLivePreview,
    selectedSiteSlug,
    site?.default_locale,
    site?.locales,
    site?.preview_url,
  ]);

  /** 切至候选草稿预览或站点尚未正式发布时，向服务端签发短时候选预览授权地址。 */
  useEffect(() => {
    if (previewMode !== "candidate" || !candidatePreviewId || !selectedSiteSlug) {
      return;
    }
    let cancelled = false;
    setCandidatePreviewLoading(true);
    setCandidatePreviewError("");
    setPreviewLoaded(false);
    void authorizePreview(selectedSiteSlug, candidatePreviewId)
      .then(({ url }) => {
        if (!cancelled) setCandidatePreviewUrl(url);
      })
      .catch((err) => {
        if (!cancelled) {
          setCandidatePreviewError(
            err instanceof Error ? err.message : "候选预览授权失败"
          );
        }
      })
      .finally(() => {
        if (!cancelled) setCandidatePreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [candidatePreviewId, previewMode, previewNonce, selectedSiteSlug]);

  /** 监听预览容器宽度变化，将 1440×900 真实站点页面等比缩放入缩略视口。 */
  useEffect(() => {
    const node = previewStageRef.current;
    if (!node) return;
    const updateScale = () => {
      const width = node.clientWidth;
      if (width > 0) {
        setPreviewScale(width / PREVIEW_VIRTUAL_WIDTH);
      }
    };
    updateScale();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateScale);
    observer.observe(node);
    return () => observer.disconnect();
  }, [selectedSiteSlug]);

  const activePreviewUrl =
    previewMode === "candidate" ? candidatePreviewUrl : liveStorefrontUrl;

  /** 预览帧加载兜底：避免外链字体或慢图延迟触发 onLoad 时持续显示加载胶囊。 */
  useEffect(() => {
    if (!activePreviewUrl || previewLoaded) return;
    const timer = window.setTimeout(() => {
      setPreviewLoaded(true);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [activePreviewUrl, previewLoaded, previewNonce]);

  /** 手动刷新当前实时站点缩略预览帧。 */
  const handleRefreshPreview = useCallback(() => {
    setPreviewLoaded(false);
    setPreviewNonce((n) => n + 1);
  }, []);

  /** 在新标签页打开当前展示的线上正式站或候选草稿完整页面。 */
  const handleOpenPreviewExternal = useCallback(() => {
    if (!activePreviewUrl) return;
    window.open(activePreviewUrl, "_blank", "noopener,noreferrer");
  }, [activePreviewUrl]);

  const localesText = (site?.locales ?? ["en"])
    .map((l) => l.toUpperCase())
    .join(" / ");

  return (
    <section className="sf-mca-preview-panel" aria-label="实时站点缩略预览">
      <div className="sf-mca-panel-head is-preview-head">
        <div className="sf-mca-panel-title-group">
          <Globe
            size={15}
            color="#2563eb"
            aria-hidden="true"
            style={{ flexShrink: 0, marginTop: 2 }}
          />
          <div style={{ minInlineSize: 0 }}>
            <h2 className="sf-mca-panel-title">实时站点缩略预览</h2>
            <p
              className="sf-mca-panel-sub is-ellipsis"
              title={`${site?.domain || selectedSiteSlug} · ${localesText}`}
            >
              {site?.domain || selectedSiteSlug} · {localesText}
            </p>
          </div>
        </div>

        <div className="sf-mca-preview-controls">
          {canShowLivePreview && candidatePreviewId ? (
            <div className="sf-mcb-seg" role="tablist" aria-label="预览版本切换">
              <button
                type="button"
                role="tab"
                aria-selected={previewMode === "live"}
                className={`sf-mcb-seg-btn${previewMode === "live" ? " is-active" : ""}`}
                onClick={() => {
                  setPreviewLoaded(false);
                  setPreviewMode("live");
                }}
              >
                正式站
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={previewMode === "candidate"}
                className={`sf-mcb-seg-btn${previewMode === "candidate" ? " is-active" : ""}`}
                onClick={() => setPreviewMode("candidate")}
              >
                候选草稿
              </button>
            </div>
          ) : (
            <span
              className={`sf-mcb-status-pill ${
                previewMode === "candidate" ? "is-warn" : "is-ok"
              }`}
            >
              {previewMode === "candidate" ? "候选草稿" : "线上运行中"}
            </span>
          )}

          <Tooltip title="刷新实时缩略预览">
            <button
              type="button"
              className="sf-mca-icon-btn"
              aria-label="刷新实时站点缩略预览"
              onClick={handleRefreshPreview}
            >
              <RefreshCw size={13} aria-hidden="true" />
            </button>
          </Tooltip>

          <Tooltip title="在新标签页打开完整站点">
            <button
              type="button"
              className="sf-mca-icon-btn"
              aria-label="在新标签页打开站点"
              disabled={!activePreviewUrl}
              onClick={handleOpenPreviewExternal}
            >
              <ExternalLink size={13} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="sf-mca-preview-browser">
        <div className="sf-mca-browser-chrome">
          <span className="sf-mca-chrome-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="sf-mca-chrome-url" title={activePreviewUrl || "未发布"}>
            {activePreviewUrl || `/sites/${selectedSiteSlug}`}
          </span>
          <span
            className={`sf-mca-chrome-badge${
              previewMode === "candidate" ? " is-draft" : ""
            }`}
          >
            {previewMode === "candidate" ? "DRAFT" : "SSR LIVE"}
          </span>
        </div>

        <div
          className="sf-mca-preview-stage"
          ref={previewStageRef}
          style={{
            height: `${Math.min(276, Math.max(182, Math.round(PREVIEW_VIRTUAL_HEIGHT * previewScale)))}px`,
          }}
        >
          {candidatePreviewLoading ? (
            <div className="sf-mca-preview-placeholder">
              <Loader2 size={18} className="sf-mc-spin" aria-hidden="true" />
              <span>正在加载候选草稿授权预览…</span>
            </div>
          ) : candidatePreviewError ? (
            <div className="sf-mca-preview-placeholder is-error">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{candidatePreviewError}</span>
              <button
                type="button"
                className="sf-mcb-ghost-btn"
                onClick={handleRefreshPreview}
              >
                重新加载
              </button>
            </div>
          ) : activePreviewUrl ? (
            <>
              {!previewLoaded ? (
                <div className="sf-mca-preview-loading-pill" aria-live="polite">
                  <Loader2 size={12} className="sf-mc-spin" aria-hidden="true" />
                  <span>同步首屏…</span>
                </div>
              ) : null}
              <iframe
                key={`${activePreviewUrl}-${previewNonce}`}
                src={activePreviewUrl}
                title={`${siteTitle} 实时站点缩略预览`}
                tabIndex={-1}
                sandbox="allow-same-origin allow-scripts"
                className="sf-mca-preview-iframe"
                style={{
                  width: `${PREVIEW_VIRTUAL_WIDTH}px`,
                  height: `${PREVIEW_VIRTUAL_HEIGHT}px`,
                  transform: `scale(${previewScale})`,
                }}
                onLoad={() => setPreviewLoaded(true)}
              />
              <button
                type="button"
                className="sf-mca-preview-hit-cta"
                onClick={onOpenStudio}
              >
                <span>进入「选区改版」可视化编辑</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            </>
          ) : (
            <div className="sf-mca-preview-placeholder">
              <Globe size={18} aria-hidden="true" />
              <span>当前站点尚未发布线上版本，请先在选区改版中预览并发布</span>
            </div>
          )}
        </div>
      </div>

      <div className="sf-mca-preview-meta">
        <span>
          页面 <strong>{totalPages}</strong> · 产品{" "}
          <strong>{site?.products_count ?? 0}</strong>
        </span>
        <span>
          {candidatePreviewId
            ? "含待发布候选草稿"
            : `已发布 ${releasesCount} 版`}
        </span>
        <button type="button" className="sf-mca-link-btn" onClick={onOpenStudio}>
          选区改版 →
        </button>
      </div>
    </section>
  );
}
