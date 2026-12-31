"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type {
  BlockContentOverride,
  HeroSlideOverride,
  SiteMediaAssetItem,
} from "@siteforge/contracts";
import { AdminRequestError, fetchSiteMediaPool } from "../../api";
import type {
  ExtendedDesignStudioState,
  MediaPickerTarget,
  UploadedMediaResult,
} from "./studio-constants";

interface UseStudioMediaActionsArgs {
  slug: string;
  slugRef: MutableRefObject<string>;
  studio: ExtendedDesignStudioState | null;
  updateBlockOverride: (
    blockId: string,
    canonicalKey: string,
    updater: (current: BlockContentOverride) => BlockContentOverride
  ) => void;
  updateHeroSlideOverride: (
    heroBlockId: string,
    heroCanonicalKey: string,
    slideKey: string,
    updater: (current: HeroSlideOverride) => HeroSlideOverride
  ) => void;
  onNotify: (type: "success" | "warning" | "info" | "error", content: string) => void;
}

/** 管理设计台已核验媒体池查询、筛选、槽位选图与应用以及就地上传后的媒体同步。 */
export function useStudioMediaActions({
  slug,
  slugRef,
  studio,
  updateBlockOverride,
  updateHeroSlideOverride,
  onNotify,
}: UseStudioMediaActionsArgs) {
  const [mediaPickerTarget, setMediaPickerTarget] = useState<MediaPickerTarget | null>(null);
  const [mediaPool, setMediaPool] = useState<SiteMediaAssetItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaRoleFilter, setMediaRoleFilter] = useState("all");
  const [mediaSearch, setMediaSearch] = useState("");
  const [slotMediaDrawerOpen, setSlotMediaDrawerOpen] = useState(false);

  const mediaRequestSeqRef = useRef(0);
  const mediaPoolCacheKeyRef = useRef("");

  /** 切换站点时清空本地缓存的媒体池与选图上下文。 */
  const resetMediaState = useCallback(() => {
    setMediaPool([]);
    mediaPoolCacheKeyRef.current = "";
    setMediaPickerTarget(null);
  }, []);

  /** 拉取当前站点（含候选预览构建产物）的已核验媒体列表。 */
  const loadMediaPool = useCallback(
    async (force = false) => {
      const targetSlug = slug;
      const previewRef = studio?.preview_ref ?? null;
      const cacheKey = `${targetSlug}::${previewRef ?? "raw"}`;
      if (!force && mediaPoolCacheKeyRef.current === cacheKey && mediaPool.length > 0) return;
      const seq = ++mediaRequestSeqRef.current;
      setMediaLoading(true);
      try {
        const res = await fetchSiteMediaPool(targetSlug, previewRef);
        if (seq !== mediaRequestSeqRef.current || slugRef.current !== targetSlug) return;
        mediaPoolCacheKeyRef.current = cacheKey;
        setMediaPool(res.items);
      } catch (error) {
        if (seq !== mediaRequestSeqRef.current || slugRef.current !== targetSlug) return;
        onNotify(
          "error",
          error instanceof AdminRequestError ? error.message : "加载已核验媒体池失败"
        );
      } finally {
        if (seq === mediaRequestSeqRef.current && slugRef.current === targetSlug) {
          setMediaLoading(false);
        }
      }
    },
    [slug, slugRef, studio?.preview_ref, mediaPool.length, onNotify]
  );

  useEffect(() => {
    setMediaPool([]);
    mediaPoolCacheKeyRef.current = "";
    if (mediaPickerTarget) void loadMediaPool(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, studio?.preview_ref]);

  /** 打开指定区块或轮播帧的媒体池选图弹窗。 */
  const openMediaPicker = useCallback(
    (target: MediaPickerTarget) => {
      setMediaPickerTarget(target);
      setMediaRoleFilter("all");
      setMediaSearch("");
      void loadMediaPool(true);
    },
    [loadMediaPool]
  );

  /** 将选中的已核验实拍图绑定到当前目标区块或 Hero 轮播帧。 */
  const handlePickVerifiedMedia = useCallback(
    (asset: SiteMediaAssetItem) => {
      if (!mediaPickerTarget || !studio?.can_manage) return;
      if (mediaPickerTarget.kind === "slide" && mediaPickerTarget.slideKey) {
        updateHeroSlideOverride(
          mediaPickerTarget.blockId,
          mediaPickerTarget.canonicalKey,
          mediaPickerTarget.slideKey,
          (cur) => ({ ...cur, imagePath: asset.path })
        );
      } else {
        updateBlockOverride(mediaPickerTarget.blockId, mediaPickerTarget.canonicalKey, (cur) => ({
          ...cur,
          heroImagePath: asset.path,
        }));
      }
      setMediaPickerTarget(null);
      onNotify(
        "success",
        `已选择已核验实拍图 ${asset.label}（画布已实时更新，保存为预览草稿后生效）`
      );
    },
    [
      mediaPickerTarget,
      studio?.can_manage,
      updateHeroSlideOverride,
      updateBlockOverride,
      onNotify,
    ]
  );

  /** 处理新图片上传完成事件，更新媒体池并可选立即应用至当前选图目标。 */
  const handleMediaUploaded = useCallback(
    (result: UploadedMediaResult, applyImmediately: boolean) => {
      setMediaPool(result.items);
      mediaPoolCacheKeyRef.current = `${slug}::${studio?.preview_ref ?? "raw"}`;
      if (applyImmediately && mediaPickerTarget && studio?.can_manage) {
        handlePickVerifiedMedia(result.asset);
      }
    },
    [slug, studio?.preview_ref, studio?.can_manage, mediaPickerTarget, handlePickVerifiedMedia]
  );

  const filteredMediaPool = useMemo(() => {
    const q = mediaSearch.trim().toLowerCase();
    return mediaPool.filter((item) => {
      if (mediaRoleFilter !== "all" && item.source_role !== mediaRoleFilter) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q) ||
        (item.related_sku ?? "").toLowerCase().includes(q)
      );
    });
  }, [mediaPool, mediaRoleFilter, mediaSearch]);

  return {
    mediaPickerTarget,
    setMediaPickerTarget,
    mediaPool,
    filteredMediaPool,
    mediaLoading,
    mediaRoleFilter,
    setMediaRoleFilter,
    mediaSearch,
    setMediaSearch,
    slotMediaDrawerOpen,
    setSlotMediaDrawerOpen,
    resetMediaState,
    loadMediaPool,
    openMediaPicker,
    handlePickVerifiedMedia,
    handleMediaUploaded,
  };
}
