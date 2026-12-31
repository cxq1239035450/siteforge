"use client";

import React from "react";
import { Card, Empty, Skeleton } from "antd";
import {
  deriveCanonicalSlideKey,
  type BlockContentOverride,
  type BlockPresentation,
  type HeroSlideOverride,
  type ReleasePointer,
} from "@siteforge/contracts";
import { ModularPickerModal } from "./modular/ModularPickerModal";
import { BlueprintExportModal } from "./modular/BlueprintExportModal";
import "./modular/modular-builder.css";
import {
  PAGE_TYPE_LABELS,
  UUID_RE,
  type AdminNavigateOptions,
  type DesignStudioViewProps,
} from "./design-studio/studio-constants";
import {
  resolveBlockCanonicalKey,
  resolveBlockPresentationForPage,
  resolveBlockTargetId,
  resolveMergedBlockOverride,
} from "./design-studio/studio-helpers";
import { useStudioController } from "./design-studio/useStudioController";
import { StudioToolbar } from "./design-studio/StudioToolbar";
import { OutlineTree } from "./design-studio/OutlineTree";
import { PreviewStage } from "./design-studio/PreviewStage";
import { InspectorPanel } from "./design-studio/InspectorPanel";
import { MediaUploadDrawer } from "./design-studio/MediaUploadDrawer";
import { VersionHistoryDrawer } from "./design-studio/VersionHistoryDrawer";

export type { AdminNavigateOptions };

/** 三栏区块/横幅/页头页脚可视化设计台：由专注子模块协同驱动热预览、多步版本栈、真实 DOM 截图与原地媒体上传。 */
export function DesignStudioView({
  slug,
  fromWall,
  initialRoute,
  onNavigate,
  onSiteChanged,
}: DesignStudioViewProps) {
  const ctrl = useStudioController({ slug, initialRoute, onSiteChanged });
  const { studio, draft } = ctrl;

  if (ctrl.loading && !studio) {
    return (
      <Card>
        <Skeleton active paragraph={{ rows: 10 }} />
      </Card>
    );
  }

  if (!studio || !draft.tokens) {
    return <Empty description="暂无可用的站点设计配置" />;
  }

  const effectiveLocale = ctrl.activePage?.locale || ctrl.activeLocale || studio.default_locale;
  const hasPreview = Boolean(studio.preview_ref && studio.preview_base_url);
  const iframeSrc =
    hasPreview && ctrl.activePage
      ? `${studio.preview_base_url}${ctrl.activePage.route}?studio=1&v=${ctrl.iframeTick}`
      : "";
  const openPreviewUrl =
    hasPreview && ctrl.activePage ? `${studio.preview_base_url}${ctrl.activePage.route}` : "";

  const selectedParentBlock = ctrl.selectedBlock?.parent_block_id
    ? draft.blockById.get(ctrl.selectedBlock.parent_block_id)
    : undefined;
  const selectedBlockTargetId = ctrl.selectedBlock ? resolveBlockTargetId(ctrl.selectedBlock) : "";
  const selectedCanonicalKey = ctrl.selectedBlock
    ? resolveBlockCanonicalKey(ctrl.selectedBlock, effectiveLocale, selectedParentBlock)
    : "";

  const currentPres: BlockPresentation = ctrl.selectedBlock
    ? resolveBlockPresentationForPage(
        ctrl.selectedBlock,
        ctrl.activePage?.page_type,
        draft.blockVariants,
        selectedBlockTargetId,
        selectedCanonicalKey
      )
    : {};

  const currentBlockOverride: BlockContentOverride = ctrl.selectedBlock
    ? resolveMergedBlockOverride(
        draft.blockOverrides,
        selectedBlockTargetId || ctrl.selectedBlock.block_id,
        selectedCanonicalKey,
        ctrl.selectedBlock.block_id
      )
    : {};

  const activeSlideKey =
    ctrl.selectedTarget?.kind === "subitem"
      ? ctrl.selectedTarget.slide_key ??
        ctrl.selectedSubitem?.slide_key ??
        (ctrl.selectedTarget.slide_id
          ? deriveCanonicalSlideKey(ctrl.selectedTarget.slide_id, effectiveLocale)
          : undefined)
      : undefined;

  const currentSlideOverride: HeroSlideOverride | undefined = activeSlideKey
    ? currentBlockOverride.slides?.find((s) => s.slideKey === activeSlideKey)
    : undefined;

  const liveVersionId = ctrl.versions?.live ?? null;
  const hasUnpublishedDraft =
    Boolean(studio.candidate_run_id) && studio.candidate_run_id !== liveVersionId;
  const isLivePreview =
    !hasUnpublishedDraft && (Boolean(liveVersionId) || studio.preview_ref === "live");
  const activeCandidateRecord =
    studio.candidate_run_id && ctrl.versions
      ? ctrl.versions.history.find((item) => item.run_id === studio.candidate_run_id) ?? null
      : null;
  const selectedCandidateRecord =
    ctrl.versions?.history.find((item) => item.run_id === ctrl.selectedReleaseCandidateId) ??
    ctrl.versions?.history[0] ??
    null;

  const recentReleaseList: ReleasePointer[] = (() => {
    const list = [...(ctrl.versions?.recent_releases ?? [])];
    if (
      ctrl.versions?.previous &&
      UUID_RE.test(ctrl.versions.previous) &&
      !list.some((item) => item.id === ctrl.versions?.previous)
    ) {
      list.push({ id: ctrl.versions.previous, published_at: "", hash: "" });
    }
    return list;
  })();
  const activeReleaseMeta = recentReleaseList.find((item) => item.id === ctrl.versions?.live);
  const hasExportableRelease = Boolean(
    ctrl.versions?.live && ctrl.versions.live !== "legacy" && !activeReleaseMeta?.legacy
  );

  const canUndoStudio = studio.can_manage && studio.can_undo;
  const canUndoAi = studio.can_manage && Boolean(ctrl.optimizeUndoTurnId);
  const activeUndoKind: "studio" | "ai" | null = canUndoStudio
    ? "studio"
    : canUndoAi
      ? "ai"
      : null;
  const canRedoServer = studio.can_manage && Boolean(studio.can_redo || studio.revision_history?.can_redo);
  const revisionHistory = studio.revision_history ?? null;
  const revisionCursorLabel =
    revisionHistory && revisionHistory.total > 0
      ? `${revisionHistory.cursor + 1}/${revisionHistory.total}`
      : null;
  const reshootCount = (studio.slot_media ?? []).filter((s) => s.action === "request-reshoot").length;

  const navigateProfileWithGuard = onNavigate
    ? () =>
        ctrl.confirmIfDirty("切换到企业资料页将放弃当前未保存的样式修改，是否继续？", () => {
          ctrl.setReleaseDrawerOpen(false);
          onNavigate("profile");
        })
    : undefined;

  return (
    <div className={`design-studio-root ${ctrl.stageFullscreen ? "is-stage-fullscreen" : ""}`}>
      {ctrl.contextHolder}
      {ctrl.modalContextHolder}

      <StudioToolbar
        fromWall={fromWall}
        toolsExpanded={ctrl.toolsExpanded}
        dirty={draft.dirty}
        hasUnpublishedDraft={hasUnpublishedDraft}
        isLivePreview={isLivePreview}
        candidateRunId={studio.candidate_run_id}
        liveVersionId={liveVersionId}
        activeCandidateRecord={activeCandidateRecord}
        canManage={studio.can_manage}
        layoutEditable={studio.layout_editable}
        reshootCount={reshootCount}
        locales={studio.locales}
        activeLocale={ctrl.activeLocale}
        activeRouteDisplay={ctrl.activePage?.route || ctrl.activeRoute}
        routeLoading={ctrl.routeLoading}
        localeRouteOptions={ctrl.localeRouteOptions}
        viewport={ctrl.viewport}
        previewMode={ctrl.previewMode}
        animationsPaused={ctrl.animationsPaused}
        hasPreview={hasPreview}
        liveContrast={draft.liveContrast}
        score={studio.score}
        localUndoCount={draft.localUndoStack.length}
        localRedoCount={draft.localRedoStack.length}
        activeUndoKind={activeUndoKind}
        activeUndoBusy={activeUndoKind === "studio" ? ctrl.undoing : ctrl.aiUndoing}
        canRedoServer={canRedoServer}
        redoingServer={ctrl.redoing}
        revisionCursorLabel={revisionCursorLabel}
        lastAppliedAiTurn={ctrl.lastAppliedAiTurn}
        saving={ctrl.saving}
        overflow={ctrl.overflow}
        onToggleToolsExpanded={() => ctrl.setToolsExpanded((v) => !v)}
        onDiscardDraft={ctrl.handleDiscardDraft}
        onOpenSlotMediaDrawer={() => {
          ctrl.setSlotMediaDrawerOpen(true);
          if (ctrl.mediaPool.length === 0) void ctrl.loadMediaPool();
        }}
        onOpenReleaseDrawer={ctrl.openReleaseDrawer}
        onLocaleChange={ctrl.handleLocaleChange}
        onRouteChange={ctrl.handleRouteChange}
        onViewportChange={ctrl.setViewport}
        onPreviewModeChange={ctrl.setPreviewMode}
        onToggleAnimationsPaused={ctrl.toggleAnimationsPaused}
        onLocalUndo={draft.handleLocalUndo}
        onLocalRedo={draft.handleLocalRedo}
        onAiSmartAssemble={draft.handleAiSmartAssemble}
        onOpenExportModal={() => ctrl.setExportModalOpen(true)}
        onRefreshCanvas={() => ctrl.setIframeTick((t) => t + 1)}
        onServerUndo={() => void ctrl.handleServerUndo()}
        onServerRedo={() => void ctrl.handleServerRedo()}
        onUndoAiOptimize={() => void ctrl.handleUndoAiOptimize()}
        onSaveDraft={() => void ctrl.handleSaveDraft()}
      />

      <div className="design-studio-grid">
        <OutlineTree
          canManage={studio.can_manage}
          layoutEditable={studio.layout_editable}
          previewBaseUrl={studio.preview_base_url}
          effectiveLocale={effectiveLocale}
          activePage={ctrl.activePage}
          topLevelBlocks={draft.topLevelBlocks}
          childrenByParent={draft.childrenByParent}
          blockById={draft.blockById}
          selectedTarget={ctrl.selectedTarget}
          selectedBlock={ctrl.selectedBlock}
          heroFirst={draft.heroFirst}
          leftPanelTab={ctrl.leftPanelTab}
          chromeSectionOpen={ctrl.chromeSectionOpen}
          expandedBlockIds={ctrl.expandedBlockIds}
          dragOverIdx={ctrl.dragOverIdx}
          chromeOverrides={draft.chromeOverrides}
          customBlocks={draft.customBlocks}
          hiddenBlocks={draft.hiddenBlocks}
          blockVariants={draft.blockVariants}
          blockOverrides={draft.blockOverrides}
          mergedLibraryItems={ctrl.mergedLibraryItems}
          onLeftPanelTabChange={ctrl.setLeftPanelTab}
          onToggleChromeSection={() => ctrl.setChromeSectionOpen((o) => !o)}
          onToggleBlockExpanded={(blockId) =>
            ctrl.setExpandedBlockIds((prev) => ({ ...prev, [blockId]: !prev[blockId] }))
          }
          onDragOverIdxChange={ctrl.setDragOverIdx}
          onSelectTarget={(target, opts) => {
            ctrl.selectAndHighlightTarget(target, opts);
            ctrl.setInspectorTab("block");
          }}
          onMoveBlockOrder={draft.moveBlockOrder}
          onToggleBlockHidden={draft.toggleBlockHidden}
          onDeleteOutlineBlock={draft.handleDeleteOutlineBlock}
          onRemoveCustomBlock={draft.handleRemoveCustomBlock}
          onOpenModularPicker={ctrl.openModularPicker}
          onAddLibraryBlock={(blockType, item, explicitAfter) =>
            draft.handleAddLibraryBlock(blockType, ctrl.selectedBlock, item, explicitAfter)
          }
        />

        <PreviewStage
          viewport={ctrl.viewport}
          previewMode={ctrl.previewMode}
          stageZoom={ctrl.stageZoom}
          stageFullscreen={ctrl.stageFullscreen}
          zoomPercent={ctrl.zoomPercent}
          hasPreview={hasPreview}
          iframeSrc={iframeSrc}
          openPreviewUrl={openPreviewUrl}
          hasUnpublishedDraft={hasUnpublishedDraft}
          candidateRunId={studio.candidate_run_id}
          isLivePreview={isLivePreview}
          canManage={studio.can_manage}
          saving={ctrl.saving}
          frameWidth={ctrl.frameWidth}
          frameHeight={ctrl.frameHeight}
          effectiveScale={ctrl.effectiveScale}
          scaledWidth={ctrl.scaledWidth}
          scaledHeight={ctrl.scaledHeight}
          lastHotPatchMs={ctrl.lastHotPatchMs}
          stageRef={ctrl.stageRef}
          iframeRef={ctrl.iframeRef}
          onStageZoomChange={ctrl.setStageZoom}
          onToggleFullscreen={() => ctrl.setStageFullscreen((v) => !v)}
          onFrameLoad={() => ctrl.setFrameReady((v) => v + 1)}
          onSaveDraft={() => void ctrl.handleSaveDraft()}
          onNavigateProfile={navigateProfileWithGuard}
        />

        <InspectorPanel
          inspectorTab={ctrl.inspectorTab}
          onInspectorTabChange={ctrl.setInspectorTab}
          selectedTarget={ctrl.selectedTarget}
          selectedAncestors={ctrl.selectedAncestors}
          locales={studio.locales}
          canManage={studio.can_manage}
          localeScope={ctrl.localeScope}
          effectiveLocale={effectiveLocale}
          onLocaleScopeChange={ctrl.setLocaleScope}
          onSelectTarget={(target) => ctrl.selectAndHighlightTarget(target)}
          blockTabProps={{
            canManage: studio.can_manage,
            locales: studio.locales,
            localeScope: ctrl.localeScope,
            effectiveLocale,
            previewBaseUrl: studio.preview_base_url,
            activePage: ctrl.activePage,
            tokens: draft.tokens,
            selectedTarget: ctrl.selectedTarget,
            selectedBlock: ctrl.selectedBlock,
            selectedSubitem: ctrl.selectedSubitem,
            selectedBlockTargetId,
            selectedCanonicalKey,
            activeSlideKey,
            currentPres,
            currentBlockOverride,
            currentSlideOverride,
            chromeOverrides: draft.chromeOverrides,
            hiddenBlocks: draft.hiddenBlocks,
            onPatchToken: draft.patchToken,
            onPatchBlockPresentation: draft.patchBlockPresentation,
            onUpdateBlockOverride: draft.updateBlockOverride,
            onUpdateHeroSlideOverride: draft.updateHeroSlideOverride,
            onUpdateChromeOverride: draft.updateChromeOverride,
            onToggleBlockHidden: draft.toggleBlockHidden,
            onSelectTarget: (target) => ctrl.selectAndHighlightTarget(target),
            onOpenMediaPicker: ctrl.openMediaPicker,
            onPushLocalUndo: draft.pushLocalUndo,
          }}
          scopedAiProps={{
            selectedTarget: ctrl.selectedTarget,
            canManage: studio.can_manage,
            visionSupported: studio.vision_supported,
            localeScope: ctrl.localeScope,
            effectiveLocale,
            dirty: draft.dirty,
            aiPrompt: ctrl.aiPrompt,
            aiBusy: ctrl.aiBusy,
            aiUndoing: ctrl.aiUndoing,
            includeVisionRef: ctrl.includeVisionRef,
            lastAiDiff: ctrl.lastAiDiff,
            canUndoAi,
            lastAppliedAiTurn: ctrl.lastAppliedAiTurn,
            aiInputRef: ctrl.aiInputRef,
            onAiPromptChange: ctrl.setAiPrompt,
            onIncludeVisionRefChange: ctrl.setIncludeVisionRef,
            onSubmitScopedAi: () => void ctrl.handleScopedAiOptimize(),
            onUndoAiOptimize: () => void ctrl.handleUndoAiOptimize(),
          }}
          globalTabProps={{
            canManage: studio.can_manage,
            tokens: draft.tokens,
            presets: studio.presets,
            activeFontPairingId: draft.activeFontPairingId,
            headingFontOptions: draft.headingFontOptions,
            bodyFontOptions: draft.bodyFontOptions,
            onApplyPreset: draft.applyPreset,
            onPatchToken: draft.patchToken,
            onApplyFontPairing: draft.applyFontPairing,
          }}
          overridesTabProps={{
            canManage: studio.can_manage,
            overrides: draft.overrides,
            onPatchOverride: draft.patchThemeOverride,
            onClearOverrides: draft.clearThemeOverrides,
          }}
        />
      </div>

      <MediaUploadDrawer
        slug={slug}
        canManage={studio.can_manage}
        previewRef={studio.preview_ref}
        slotMedia={studio.slot_media ?? []}
        mediaPickerTarget={ctrl.mediaPickerTarget}
        selectedBlockHeroImagePath={currentBlockOverride.heroImagePath}
        selectedSlideImagePath={currentSlideOverride?.imagePath}
        mediaPool={ctrl.mediaPool}
        filteredMediaPool={ctrl.filteredMediaPool}
        mediaLoading={ctrl.mediaLoading}
        mediaRoleFilter={ctrl.mediaRoleFilter}
        mediaSearch={ctrl.mediaSearch}
        slotMediaDrawerOpen={ctrl.slotMediaDrawerOpen}
        onCloseMediaPicker={() => ctrl.setMediaPickerTarget(null)}
        onMediaRoleFilterChange={ctrl.setMediaRoleFilter}
        onMediaSearchChange={ctrl.setMediaSearch}
        onRefreshMediaPool={() => void ctrl.loadMediaPool(true)}
        onPickVerifiedMedia={ctrl.handlePickVerifiedMedia}
        onMediaUploaded={ctrl.handleMediaUploaded}
        onCloseSlotDrawer={() => ctrl.setSlotMediaDrawerOpen(false)}
        onStudioStateUpdated={ctrl.setStudio}
        onNotify={ctrl.notify}
      />

      <ModularPickerModal
        open={ctrl.libraryOpen}
        onClose={ctrl.closeModularPicker}
        onSelect={(blockType, item) =>
          draft.handleAddLibraryBlock(blockType, ctrl.selectedBlock, item)
        }
        items={ctrl.mergedLibraryItems}
        existingBlockTypes={draft.topLevelBlocks.map((b) => b.block_type)}
        title={`选择要拼接的页面模块（${ctrl.activePage ? PAGE_TYPE_LABELS[ctrl.activePage.page_type] ?? ctrl.activePage.page_type : "首页"}）`}
        insertHint={ctrl.pickerInsertHint}
      />

      <BlueprintExportModal
        open={ctrl.exportModalOpen}
        onClose={() => ctrl.setExportModalOpen(false)}
        slug={slug}
        payload={ctrl.blueprintExportPayload}
      />

      {studio.can_manage ? (
        <VersionHistoryDrawer
          open={ctrl.releaseDrawerOpen}
          dirty={draft.dirty}
          versions={ctrl.versions}
          versionsLoading={ctrl.versionsLoading}
          selectedCandidateRecord={selectedCandidateRecord}
          candidateInspection={ctrl.candidateInspection}
          inspectionLoading={ctrl.inspectionLoading}
          recentReleaseList={recentReleaseList}
          hasExportableRelease={hasExportableRelease}
          releaseBusy={ctrl.releaseBusy}
          ejectDownloading={ctrl.ejectDownloading}
          revisionHistory={revisionHistory}
          revisionBusy={ctrl.undoing || ctrl.redoing}
          hasProfileNav={Boolean(onNavigate)}
          onClose={() => ctrl.setReleaseDrawerOpen(false)}
          onRefreshVersions={() => void ctrl.refreshReleaseContext(true)}
          onSelectCandidateId={ctrl.setSelectedReleaseCandidateId}
          onVerifyCandidate={(runId) => void ctrl.handleVerifyCandidate(runId)}
          onPublishCandidate={(runId) => void ctrl.handlePublishCandidate(runId)}
          onRollbackRelease={(rel) => void ctrl.handleRollbackRelease(rel)}
          onDownloadEjectZip={() => void ctrl.handleDownloadEjectZip()}
          onUndoRevision={() => void ctrl.handleServerUndo()}
          onRedoRevision={() => void ctrl.handleServerRedo()}
          onRestoreRevision={(revId) => void ctrl.handleRestoreRevision(revId)}
          onNavigateProfile={navigateProfileWithGuard}
        />
      ) : null}
    </div>
  );
}
