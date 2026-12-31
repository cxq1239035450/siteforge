"use client";

import { useCallback, useEffect, useState, type MutableRefObject } from "react";
import type {
  BuildInspection,
  BuildVersions,
  ReleasePointer,
  SiteOptimizeTurn,
} from "@siteforge/contracts";
import {
  AdminRequestError,
  decideBuildVersion,
  downloadEjectZip,
  fetchBuildInspection,
  fetchBuildVersions,
  fetchOptimizeHistory,
} from "../../api";
import { UUID_RE, type ExtendedDesignStudioState } from "./studio-constants";

interface UseStudioReleaseActionsArgs {
  slug: string;
  slugRef: MutableRefObject<string>;
  studio: ExtendedDesignStudioState | null;
  dirtyRef: MutableRefObject<boolean>;
  currentRoute: string;
  onReloadStudio: (route?: string) => Promise<void>;
  onRefreshCanvas: () => void;
  onSiteChanged?: () => void;
  onNotify: (type: "success" | "warning" | "info" | "error", content: string) => void;
}

/** 管理候选版本复验、发布上线、历史回滚、AI 优化历史同步与独立部署包导出。 */
export function useStudioReleaseActions({
  slug,
  slugRef,
  studio,
  dirtyRef,
  currentRoute,
  onReloadStudio,
  onRefreshCanvas,
  onSiteChanged,
  onNotify,
}: UseStudioReleaseActionsArgs) {
  const [versions, setVersions] = useState<BuildVersions | null>(null);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [releaseDrawerOpen, setReleaseDrawerOpen] = useState(false);
  const [selectedReleaseCandidateId, setSelectedReleaseCandidateId] = useState("");
  const [candidateInspection, setCandidateInspection] = useState<BuildInspection | null>(null);
  const [inspectionLoading, setInspectionLoading] = useState(false);
  const [releaseBusy, setReleaseBusy] = useState<"" | "verify" | "publish" | "rollback">("");
  const [ejectDownloading, setEjectDownloading] = useState(false);
  const [optimizeUndoTurnId, setOptimizeUndoTurnId] = useState<string | null>(null);
  const [lastAppliedAiTurn, setLastAppliedAiTurn] = useState<SiteOptimizeTurn | null>(null);

  /** 切换站点时重置发布抽屉与历史版本状态。 */
  const resetReleaseState = useCallback(() => {
    setVersions(null);
    setSelectedReleaseCandidateId("");
    setCandidateInspection(null);
    setOptimizeUndoTurnId(null);
    setLastAppliedAiTurn(null);
    setReleaseDrawerOpen(false);
  }, []);

  /** 拉取站点构建版本列表与最新 AI 改版历史。 */
  const refreshReleaseContext = useCallback(
    async (canManage: boolean) => {
      const targetSlug = slug;
      setVersionsLoading(true);
      try {
        const [verRes, optRes] = await Promise.all([
          fetchBuildVersions(targetSlug).catch(() => null),
          canManage ? fetchOptimizeHistory(targetSlug).catch(() => null) : Promise.resolve(null),
        ]);
        if (slugRef.current !== targetSlug) return;
        if (verRes) setVersions(verRes);
        if (canManage && optRes) {
          setOptimizeUndoTurnId(optRes.undo_turn_id ?? null);
          setLastAppliedAiTurn(
            optRes.undo_turn_id
              ? optRes.turns.find((t) => t.id === optRes.undo_turn_id) ?? null
              : null
          );
        } else if (!canManage) {
          setOptimizeUndoTurnId(null);
          setLastAppliedAiTurn(null);
        }
      } finally {
        if (slugRef.current === targetSlug) setVersionsLoading(false);
      }
    },
    [slug, slugRef]
  );

  /** 打开版本管理与发布抽屉并刷新版本列表。 */
  const openReleaseDrawer = useCallback(() => {
    if (!studio?.can_manage) return;
    setReleaseDrawerOpen(true);
    void refreshReleaseContext(true);
  }, [studio?.can_manage, refreshReleaseContext]);

  useEffect(() => {
    if (!versions) return;
    const preferred =
      (studio?.candidate_run_id &&
      versions.history.some((i) => i.run_id === studio.candidate_run_id)
        ? studio.candidate_run_id
        : "") ||
      versions.history[0]?.run_id ||
      "";
    setSelectedReleaseCandidateId((prev) =>
      prev && versions.history.some((i) => i.run_id === prev) ? prev : preferred
    );
  }, [versions, studio?.candidate_run_id]);

  useEffect(() => {
    if (
      !releaseDrawerOpen ||
      !selectedReleaseCandidateId ||
      !UUID_RE.test(selectedReleaseCandidateId)
    ) {
      setCandidateInspection(null);
      return;
    }
    let alive = true;
    const targetSlug = slug;
    setInspectionLoading(true);
    fetchBuildInspection(targetSlug, selectedReleaseCandidateId)
      .then((detail) => {
        if (alive && slugRef.current === targetSlug) setCandidateInspection(detail);
      })
      .catch(() => {
        if (alive && slugRef.current === targetSlug) setCandidateInspection(null);
      })
      .finally(() => {
        if (alive && slugRef.current === targetSlug) setInspectionLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [releaseDrawerOpen, selectedReleaseCandidateId, slug, slugRef, versions]);

  /** 对指定候选版本触发服务端浏览器验收检查。 */
  const handleVerifyCandidate = useCallback(
    async (runId: string) => {
      if (!studio?.can_manage || !UUID_RE.test(runId)) return;
      setReleaseBusy("verify");
      try {
        setVersions(await decideBuildVersion(slug, "verify", runId));
        onNotify("success", "浏览器复验已完成，请查看下方验收结论");
      } catch (error) {
        onNotify("error", error instanceof AdminRequestError ? error.message : "复验失败");
      } finally {
        setReleaseBusy("");
      }
    },
    [studio?.can_manage, slug, onNotify]
  );

  /** 将已通过验收的候选版本发布为线上正式版。 */
  const handlePublishCandidate = useCallback(
    async (runId: string) => {
      if (!studio?.can_manage || !UUID_RE.test(runId)) return;
      setReleaseBusy("publish");
      try {
        setVersions(await decideBuildVersion(slug, "publish", runId));
        if (!dirtyRef.current) {
          await onReloadStudio(currentRoute);
          onRefreshCanvas();
        }
        onSiteChanged?.();
        onNotify("success", `已将版本 ${runId.slice(0, 8)} 发布为线上正式版`);
      } catch (error) {
        onNotify("error", error instanceof AdminRequestError ? error.message : "发布上线失败");
      } finally {
        setReleaseBusy("");
      }
    },
    [
      studio?.can_manage,
      slug,
      dirtyRef,
      onReloadStudio,
      currentRoute,
      onRefreshCanvas,
      onSiteChanged,
      onNotify,
    ]
  );

  /** 将线上正式站指针回滚至指定的历史发布版本。 */
  const handleRollbackRelease = useCallback(
    async (release: ReleasePointer) => {
      if (!studio?.can_manage || !UUID_RE.test(release.id)) return;
      setReleaseBusy("rollback");
      try {
        setVersions(await decideBuildVersion(slug, "rollback", release.id, release.id));
        if (!dirtyRef.current) {
          await onReloadStudio(currentRoute);
          onRefreshCanvas();
        }
        onSiteChanged?.();
        onNotify("success", `已将线上正式站回滚至版本 ${release.id.slice(0, 8)}`);
      } catch (error) {
        onNotify("error", error instanceof AdminRequestError ? error.message : "回滚版本失败");
      } finally {
        setReleaseBusy("");
      }
    },
    [
      studio?.can_manage,
      slug,
      dirtyRef,
      onReloadStudio,
      currentRoute,
      onRefreshCanvas,
      onSiteChanged,
      onNotify,
    ]
  );

  /** 导出当前站点的单客户独立 Next.js + Docker 部署压缩包。 */
  const handleDownloadEjectZip = useCallback(async () => {
    if (!studio?.can_manage) return;
    setEjectDownloading(true);
    try {
      await downloadEjectZip(slug);
      onNotify("success", "独立部署包（.zip）已开始下载");
    } catch (error) {
      onNotify("error", error instanceof AdminRequestError ? error.message : "导出独立部署包失败");
    } finally {
      setEjectDownloading(false);
    }
  }, [studio?.can_manage, slug, onNotify]);

  return {
    versions,
    versionsLoading,
    releaseDrawerOpen,
    setReleaseDrawerOpen,
    selectedReleaseCandidateId,
    setSelectedReleaseCandidateId,
    candidateInspection,
    inspectionLoading,
    releaseBusy,
    ejectDownloading,
    optimizeUndoTurnId,
    lastAppliedAiTurn,
    resetReleaseState,
    refreshReleaseContext,
    openReleaseDrawer,
    handleVerifyCandidate,
    handlePublishCandidate,
    handleRollbackRelease,
    handleDownloadEjectZip,
  };
}
