"use client";

import { useCallback, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type {
  BlockContentOverride,
  BlockPresentation,
  ChromeOverrides,
  CustomBlockPlacement,
  DesignTokens,
  LocaleEditScope,
  PageType,
  StudioTargetDescriptor,
  ThemeOverrides,
} from "@siteforge/contracts";
import {
  AdminRequestError,
  optimizeSiteDesign,
  requestAdmin,
  saveDesignStudio,
  undoDesignStudio,
  undoOptimizeChange,
} from "../../api";
import type {
  ExtendedDesignStudioState,
  LastAiDiffState,
  NullableOptionalTokenKey,
} from "./studio-constants";
import {
  buildDesignTokensPatch,
  captureTargetScreenshotWebp,
  sanitizeBlockOverridesForSave,
  sanitizeChromeOverridesForSave,
} from "./studio-helpers";

interface UseStudioServerActionsArgs {
  slug: string;
  studio: ExtendedDesignStudioState | null;
  currentRoute: string;
  viewport: "desktop" | "tablet" | "mobile";
  localeScope: LocaleEditScope;
  selectedTarget: StudioTargetDescriptor | null;
  aiPrompt: string;
  setAiPrompt: Dispatch<SetStateAction<string>>;
  includeVisionRef: boolean;
  setLastAiDiff: Dispatch<SetStateAction<LastAiDiffState | null>>;
  iframeRef: MutableRefObject<HTMLIFrameElement | null>;
  tokens: DesignTokens | null;
  clearedOptionalTokens: Partial<Record<NullableOptionalTokenKey, true>>;
  overrides: ThemeOverrides;
  blockVariants: Record<string, BlockPresentation>;
  blockOverrides: Record<string, BlockContentOverride>;
  chromeOverrides: ChromeOverrides;
  hiddenBlocks: string[];
  customBlocks: CustomBlockPlacement[];
  pageLayouts: Array<{ pageType: PageType; sections: string[] }>;
  hydrateFromState: (data: ExtendedDesignStudioState, preferredRoute?: string) => void;
  loadStudio: (route?: string) => Promise<void>;
  bumpIframeTick: () => void;
  setSelectedReleaseCandidateId: Dispatch<SetStateAction<string>>;
  refreshReleaseContext: (canManage: boolean) => Promise<void>;
  onSiteChanged?: () => void;
  onNotify: (type: "success" | "warning" | "info" | "error", content: string) => void;
}

/** 封装设计台服务端变更动作：保存候选草稿、放弃修改、多步服务端撤销/重做/历史快照恢复以及选区 AI 改版。 */
export function useStudioServerActions({
  slug,
  studio,
  currentRoute,
  viewport,
  localeScope,
  selectedTarget,
  aiPrompt,
  setAiPrompt,
  includeVisionRef,
  setLastAiDiff,
  iframeRef,
  tokens,
  clearedOptionalTokens,
  overrides,
  blockVariants,
  blockOverrides,
  chromeOverrides,
  hiddenBlocks,
  customBlocks,
  pageLayouts,
  hydrateFromState,
  loadStudio,
  bumpIframeTick,
  setSelectedReleaseCandidateId,
  refreshReleaseContext,
  onSiteChanged,
  onNotify,
}: UseStudioServerActionsArgs) {
  const [saving, setSaving] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [redoing, setRedoing] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiUndoing, setAiUndoing] = useState(false);

  /** 放弃未保存修改并恢复至上次服务端保存状态。 */
  const handleDiscardDraft = useCallback(() => {
    if (!studio) return;
    hydrateFromState(studio, currentRoute);
    bumpIframeTick();
    onNotify("info", "已放弃未保存的修改并还原至上次保存状态");
  }, [studio, hydrateFromState, currentRoute, bumpIframeTick, onNotify]);

  /** 将当前本地设计草稿提交服务端持久化并触发隔离候选预览构建。 */
  const handleSaveDraft = useCallback(async () => {
    if (!tokens || !studio?.can_manage) return;
    const sanitizedBlocks = sanitizeBlockOverridesForSave(blockOverrides);
    if (sanitizedBlocks.error) {
      onNotify("error", sanitizedBlocks.error);
      return;
    }
    const sanitizedChrome = sanitizeChromeOverridesForSave(chromeOverrides);
    if (sanitizedChrome.error) {
      onNotify("error", sanitizedChrome.error);
      return;
    }
    setSaving(true);
    try {
      const changed = (next: unknown, old: unknown) => JSON.stringify(next) !== JSON.stringify(old);
      const tokenChanges = buildDesignTokensPatch(
        tokens,
        studio.design_tokens,
        clearedOptionalTokens
      );
      const layouts = pageLayouts.filter((layout) =>
        changed(
          layout.sections,
          studio.page_layouts.find((i) => i.pageType === layout.pageType)?.sections
        )
      );
      const res = await saveDesignStudio(slug, {
        base_revision: studio.revision,
        locale_scope: localeScope,
        ...(Object.keys(tokenChanges).length ? { design_tokens: tokenChanges } : {}),
        ...(changed(overrides, studio.theme_overrides) ? { theme_overrides: overrides } : {}),
        ...(changed(blockVariants, studio.block_variants) ? { block_variants: blockVariants } : {}),
        ...(changed(sanitizedBlocks.data, studio.block_overrides ?? {})
          ? { block_overrides: sanitizedBlocks.data }
          : {}),
        ...(changed(sanitizedChrome.data, studio.chrome_overrides ?? {})
          ? { chrome_overrides: sanitizedChrome.data }
          : {}),
        ...(changed(hiddenBlocks, studio.hidden_blocks) ? { hidden_blocks: hiddenBlocks } : {}),
        ...(changed(customBlocks, studio.custom_blocks ?? [])
          ? { custom_blocks: customBlocks }
          : {}),
        ...(studio.layout_editable && layouts.length ? { page_layouts: layouts } : {}),
      });
      hydrateFromState(res.state as ExtendedDesignStudioState, currentRoute);
      bumpIframeTick();
      setSelectedReleaseCandidateId(res.candidate_run_id);
      void refreshReleaseContext(res.state.can_manage);
      onSiteChanged?.();
      onNotify(
        "success",
        `已保存为待发布草稿 ${res.candidate_run_id.slice(0, 8)}（质量分 ${res.score_before} → ${res.score_after}）`
      );
    } catch (error) {
      onNotify("error", error instanceof AdminRequestError ? error.message : "保存草稿失败");
    } finally {
      setSaving(false);
    }
  }, [
    tokens,
    studio,
    blockOverrides,
    chromeOverrides,
    clearedOptionalTokens,
    pageLayouts,
    slug,
    localeScope,
    overrides,
    blockVariants,
    hiddenBlocks,
    customBlocks,
    hydrateFromState,
    currentRoute,
    bumpIframeTick,
    setSelectedReleaseCandidateId,
    refreshReleaseContext,
    onSiteChanged,
    onNotify,
  ]);

  /** 回退服务端统一版本栈一步并刷新候选预览。 */
  const handleServerUndo = useCallback(async () => {
    setUndoing(true);
    try {
      const res = await undoDesignStudio(slug);
      hydrateFromState(res.state as ExtendedDesignStudioState, currentRoute);
      bumpIframeTick();
      setSelectedReleaseCandidateId(res.candidate_run_id);
      void refreshReleaseContext(res.state.can_manage);
      onSiteChanged?.();
      onNotify("success", "已回退版本栈至上一步并刷新预览");
    } catch (error) {
      onNotify("error", error instanceof AdminRequestError ? error.message : "撤销失败");
    } finally {
      setUndoing(false);
    }
  }, [
    slug,
    hydrateFromState,
    currentRoute,
    bumpIframeTick,
    setSelectedReleaseCandidateId,
    refreshReleaseContext,
    onSiteChanged,
    onNotify,
  ]);

  /** 前进重做服务端统一版本栈一步并刷新候选预览。 */
  const handleServerRedo = useCallback(async () => {
    setRedoing(true);
    try {
      const res = await requestAdmin<{ state: ExtendedDesignStudioState; candidate_run_id: string }>(
        `/api/admin/sites/${encodeURIComponent(slug)}/design-studio`,
        { method: "POST", body: JSON.stringify({ action: "redo" }) }
      );
      hydrateFromState(res.state, currentRoute);
      bumpIframeTick();
      setSelectedReleaseCandidateId(res.candidate_run_id);
      void refreshReleaseContext(res.state.can_manage);
      onSiteChanged?.();
      onNotify("success", "已前进重做版本栈并刷新预览");
    } catch (error) {
      onNotify("error", error instanceof AdminRequestError ? error.message : "重做版本失败");
    } finally {
      setRedoing(false);
    }
  }, [
    slug,
    hydrateFromState,
    currentRoute,
    bumpIframeTick,
    setSelectedReleaseCandidateId,
    refreshReleaseContext,
    onSiteChanged,
    onNotify,
  ]);

  /** 恢复设计台历史版本栈中的任意已留存快照。 */
  const handleRestoreRevision = useCallback(
    async (revisionId: string) => {
      setUndoing(true);
      try {
        const res = await requestAdmin<{ state: ExtendedDesignStudioState; candidate_run_id: string }>(
          `/api/admin/sites/${encodeURIComponent(slug)}/design-studio`,
          { method: "POST", body: JSON.stringify({ action: "restore-revision", revision_id: revisionId }) }
        );
        hydrateFromState(res.state, currentRoute);
        bumpIframeTick();
        setSelectedReleaseCandidateId(res.candidate_run_id);
        void refreshReleaseContext(res.state.can_manage);
        onSiteChanged?.();
        onNotify("success", "已恢复至选定的设计台历史快照并刷新预览");
      } catch (error) {
        onNotify("error", error instanceof AdminRequestError ? error.message : "恢复历史快照失败");
      } finally {
        setUndoing(false);
      }
    },
    [
      slug,
      hydrateFromState,
      currentRoute,
      bumpIframeTick,
      setSelectedReleaseCandidateId,
      refreshReleaseContext,
      onSiteChanged,
      onNotify,
    ]
  );

  /** 对当前选中选区发起 AI 局部改版（可选附带真实 DOM 区块 WebP 截图）。 */
  const handleScopedAiOptimize = useCallback(async () => {
    if (!selectedTarget || !aiPrompt.trim() || !studio?.can_manage) return;
    setAiBusy(true);
    try {
      const screenshot =
        studio.vision_supported && includeVisionRef
          ? await captureTargetScreenshotWebp({
              slug,
              targetId: selectedTarget.target_id,
              route: currentRoute || undefined,
              viewport,
              frame: iframeRef.current,
            })
          : undefined;
      const res = await optimizeSiteDesign(slug, {
        message: aiPrompt.trim(),
        target: selectedTarget,
        locale_scope: localeScope,
        ...(screenshot ? { element_screenshot_base64: screenshot } : {}),
      });
      setLastAiDiff({
        status: res.turn.status,
        reply: res.turn.reply,
        warning: res.turn.warning,
        target: res.target ?? res.turn.target ?? selectedTarget,
        localeScope: res.turn.locale_scope ?? localeScope,
        diff: res.diff ?? res.turn.diff ?? [],
      });
      if (res.turn.status === "applied") {
        onNotify("success", res.turn.reply || "已完成当前选区的局部改版");
        setAiPrompt("");
        await loadStudio(currentRoute);
        bumpIframeTick();
        onSiteChanged?.();
      } else {
        onNotify("warning", res.turn.warning || res.turn.reply || "未应用改动");
      }
    } catch (error) {
      onNotify("error", error instanceof AdminRequestError ? error.message : "选区 AI 改版失败");
    } finally {
      setAiBusy(false);
    }
  }, [
    selectedTarget,
    aiPrompt,
    studio,
    includeVisionRef,
    slug,
    currentRoute,
    viewport,
    iframeRef,
    localeScope,
    setLastAiDiff,
    setAiPrompt,
    loadStudio,
    bumpIframeTick,
    onSiteChanged,
    onNotify,
  ]);

  /** 撤销最近一次 AI 局部改版结果。 */
  const handleUndoAiOptimize = useCallback(async () => {
    if (!studio?.can_manage) return;
    setAiUndoing(true);
    try {
      await undoOptimizeChange(slug);
      setLastAiDiff(null);
      await loadStudio(currentRoute);
      bumpIframeTick();
      onSiteChanged?.();
      onNotify("success", "已撤销上次 AI 局部改版并恢复预览");
    } catch (error) {
      onNotify("error", error instanceof AdminRequestError ? error.message : "撤销 AI 改版失败");
    } finally {
      setAiUndoing(false);
    }
  }, [studio?.can_manage, slug, setLastAiDiff, loadStudio, currentRoute, bumpIframeTick, onSiteChanged, onNotify]);

  return {
    saving,
    undoing,
    redoing,
    aiBusy,
    aiUndoing,
    handleDiscardDraft,
    handleSaveDraft,
    handleServerUndo,
    handleServerRedo,
    handleRestoreRevision,
    handleScopedAiOptimize,
    handleUndoAiOptimize,
  };
}
