"use client";

/**
 * @file 全局非阻塞资料上传与后台预处理状态协调器
 * @description 将 ~200 MB ZIP 的流式 XHR 上传与后台状态轮询托管于页面组件生命周期之外：
 * 管理员收起弹窗或切换任意后台菜单时，上传流与后台标准化持续运行不中断，并驱动右下角全局悬浮任务坞实时更新。
 */
import { useSyncExternalStore } from "react";
import type {
  MaterialIntakeDetail,
  MaterialIntakeEvent,
  MaterialIntakeJob,
  MaterialIntakeTreeNode,
} from "@siteforge/contracts";
import {
  actMaterialIntake,
  createMaterialIntake,
  fetchMaterialIntakeDetail,
  fetchMaterialIntakes,
  uploadMaterialIntakeFile,
} from "./api";

const STORAGE_KEY = "siteforge_active_intake_id";

export interface UploadTransferProgress {
  active: boolean;
  currentFileName: string;
  fileIndex: number;
  fileCount: number;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface IntakeCoordinatorState {
  intakeId: string | null;
  job: MaterialIntakeJob | null;
  tree: MaterialIntakeTreeNode[];
  events: MaterialIntakeEvent[];
  indexPreview: string;
  upload: UploadTransferProgress | null;
  wizardModalOpen: boolean;
  autoBuildAfterConfirm: boolean;
  dismissedDock: boolean;
  error: string;
}

const initialState: IntakeCoordinatorState = {
  intakeId: null,
  job: null,
  tree: [],
  events: [],
  indexPreview: "",
  upload: null,
  wizardModalOpen: false,
  autoBuildAfterConfirm: false,
  dismissedDock: false,
  error: "",
};

let state: IntakeCoordinatorState = { ...initialState };
const listeners = new Set<() => void>();
let pollTimer: number | null = null;
let uploadAbortController: AbortController | null = null;
let pollingInFlight = false;

function emit() {
  for (const listener of listeners) listener();
}

function setState(patch: Partial<IntakeCoordinatorState>) {
  state = { ...state, ...patch };
  emit();
}

function isRunningStage(stage: MaterialIntakeJob["stage"] | undefined): boolean {
  return (
    stage === "uploading" ||
    stage === "scanning" ||
    stage === "normalizing" ||
    stage === "vision_ocr" ||
    stage === "extracting_draft"
  );
}

function stopPolling() {
  if (pollTimer !== null && typeof window !== "undefined") {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

function ensurePolling() {
  if (typeof window === "undefined" || pollTimer !== null) return;
  pollTimer = window.setInterval(() => {
    void pollActiveIntakeOnce();
  }, 1200);
}

function applyDetail(detail: MaterialIntakeDetail, resetEvents = false) {
  const mergedEvents = resetEvents
    ? detail.events
    : [
        ...state.events,
        ...detail.events.filter(
          (ev) => !state.events.some((existing) => existing.seq === ev.seq)
        ),
      ].slice(-250);

  setState({
    intakeId: detail.job.intake_id,
    job: detail.job,
    tree: detail.tree.length ? detail.tree : state.tree,
    events: mergedEvents,
    indexPreview: detail.index_preview ?? state.indexPreview,
    error: detail.job.error ?? "",
  });

  if (!isRunningStage(detail.job.stage) && !state.upload?.active) {
    stopPolling();
  }
}

/** 执行单次增量状态同步。 */
export async function pollActiveIntakeOnce(forceFull = false): Promise<void> {
  const id = state.intakeId;
  if (!id || pollingInFlight) return;
  pollingInFlight = true;
  try {
    const lastSeq = forceFull ? 0 : (state.events.at(-1)?.seq ?? 0);
    const detail = await fetchMaterialIntakeDetail(id, lastSeq);
    if (state.intakeId !== id) return;
    applyDetail(detail, forceFull);
  } catch (err) {
    if (err && typeof err === "object" && "status" in err) {
      const status = (err as { status: number }).status;
      if (status === 404 || status === 410) {
        clearActiveIntake();
      }
    }
  } finally {
    pollingInFlight = false;
  }
}

/** 登录后或页面刷新时自动恢复最近一个未完成或待确认的可读目录任务。 */
export async function hydrateActiveMaterialIntake(): Promise<void> {
  if (typeof window === "undefined") return;
  const savedId = sessionStorage.getItem(STORAGE_KEY) || "";
  try {
    if (savedId) {
      const detail = await fetchMaterialIntakeDetail(savedId, 0);
      applyDetail(detail, true);
      if (isRunningStage(detail.job.stage)) ensurePolling();
      return;
    }
    const recent = await fetchMaterialIntakes();
    const resumable = recent.find(
      (j) =>
        isRunningStage(j.stage) ||
        j.stage === "ready_for_review"
    );
    if (resumable) {
      sessionStorage.setItem(STORAGE_KEY, resumable.intake_id);
      const detail = await fetchMaterialIntakeDetail(resumable.intake_id, 0);
      applyDetail(detail, true);
      if (isRunningStage(detail.job.stage)) ensurePolling();
    }
  } catch {
    // 忽略初始化恢复失败
  }
}

/** 同步向导弹窗开关状态，用来决定是否展示右下角悬浮任务坞。 */
export function setIntakeWizardModalOpen(open: boolean): void {
  setState({ wizardModalOpen: open });
}

/** 隐藏右下角已完结任务的悬浮卡片。 */
export function dismissIntakeFloatingDock(): void {
  setState({ dismissedDock: true });
}

/** 清空当前跟踪的资料任务（建站提交完成后或重新开始时调用）。 */
export function clearActiveIntake(): void {
  uploadAbortController?.abort();
  uploadAbortController = null;
  stopPolling();
  if (typeof window !== "undefined") {
    sessionStorage.removeItem(STORAGE_KEY);
  }
  state = { ...initialState, wizardModalOpen: state.wizardModalOpen };
  emit();
}

/** 从全局悬浮任务坞一键唤起建站向导并定位到可读目录树预览。 */
export function requestOpenIntakeWorkbench(): void {
  setState({ dismissedDock: false });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("siteforge-open-intake-workbench"));
  }
}

/**
 * 启动非阻塞流式上传与后台可读目录树预处理：
 * 即使调用后立刻关闭弹窗或切换后台菜单，200 MB 上传流与后续转译仍会在后台完整跑完。
 */
export async function launchBackgroundMaterialIntake(params: {
  files: File[];
  manualText?: string;
  title?: string;
}): Promise<string> {
  const { files, manualText, title } = params;
  uploadAbortController?.abort();
  stopPolling();

  const controller = new AbortController();
  uploadAbortController = controller;

  const job = await createMaterialIntake({
    title,
    files: files.map((f) => ({ name: f.name, size: f.size })),
    ...(manualText?.trim() ? { manual_text: manualText.trim() } : {}),
  });

  if (typeof window !== "undefined") {
    sessionStorage.setItem(STORAGE_KEY, job.intake_id);
  }

  const totalBytesAll = files.reduce((sum, f) => sum + f.size, 0);
  setState({
    intakeId: job.intake_id,
    job,
    tree: [],
    events: [
      {
        seq: 1,
        at: new Date().toISOString(),
        stage: "uploading",
        level: "info",
        message: `已创建工作区「${job.title}」，开始流式传输资料...`,
      },
    ],
    indexPreview: "",
    autoBuildAfterConfirm: false,
    dismissedDock: false,
    error: "",
    upload: files.length
      ? {
          active: true,
          currentFileName: files[0].name,
          fileIndex: 1,
          fileCount: files.length,
          loadedBytes: 0,
          totalBytes: totalBytesAll,
          percent: 0,
        }
      : null,
  });

  // 后台异步跑完所有文件流式上传并自动衔接 start 预处理，不阻塞 UI 调用栈
  void (async () => {
    try {
      let completedBytesBefore = 0;
      for (const [idx, file] of files.entries()) {
        controller.signal.throwIfAborted();
        setState({
          upload: {
            active: true,
            currentFileName: file.name,
            fileIndex: idx + 1,
            fileCount: files.length,
            loadedBytes: completedBytesBefore,
            totalBytes: totalBytesAll,
            percent:
              totalBytesAll > 0
                ? Math.min(99, Math.round((completedBytesBefore / totalBytesAll) * 100))
                : 0,
          },
        });

        const updatedJob = await uploadMaterialIntakeFile(
          job.intake_id,
          file,
          (loaded) => {
            const sumLoaded = completedBytesBefore + loaded;
            setState({
              upload: {
                active: true,
                currentFileName: file.name,
                fileIndex: idx + 1,
                fileCount: files.length,
                loadedBytes: sumLoaded,
                totalBytes: totalBytesAll,
                percent:
                  totalBytesAll > 0
                    ? Math.min(99, Math.round((sumLoaded / totalBytesAll) * 100))
                    : 99,
              },
            });
          },
          controller.signal
        );
        completedBytesBefore += file.size;
        if (state.intakeId === job.intake_id) {
          setState({ job: updatedJob });
        }
      }

      if (state.intakeId !== job.intake_id) return;
      setState({ upload: null });

      const started = await actMaterialIntake(job.intake_id, { action: "start" });
      if (state.intakeId !== job.intake_id) return;
      applyDetail(started, true);
      ensurePolling();
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "上传或启动后台预处理失败";
      setState({
        upload: null,
        error: msg,
        job: state.job ? { ...state.job, stage: "failed", error: msg } : null,
      });
    } finally {
      if (uploadAbortController === controller) {
        uploadAbortController = null;
      }
    }
  })();

  return job.intake_id;
}

/** 用户在「可读目录树预览」中确认所选目录后，启动后台 Agent 事实提取（可选标记提取完自动触发建站）。 */
export async function confirmIntakeDirectoryAndExtract(params: {
  selectedPaths: string[];
  autoBuild?: boolean;
}): Promise<void> {
  const id = state.intakeId;
  if (!id) return;
  setState({
    autoBuildAfterConfirm: Boolean(params.autoBuild),
    dismissedDock: false,
    error: "",
  });
  const detail = await actMaterialIntake(id, {
    action: "confirm",
    selected_paths: params.selectedPaths,
  });
  applyDetail(detail, false);
  ensurePolling();
}

/** 消费一次“提取完自动开始建站”标记，避免重复提交。 */
export function consumeAutoBuildFlag(): boolean {
  if (!state.autoBuildAfterConfirm) return false;
  setState({ autoBuildAfterConfirm: false });
  return true;
}

/** 取消当前上传流或后台预处理任务。 */
export async function cancelActiveMaterialIntake(): Promise<void> {
  uploadAbortController?.abort();
  uploadAbortController = null;
  stopPolling();
  const id = state.intakeId;
  if (!id) return;
  setState({ upload: null, autoBuildAfterConfirm: false });
  try {
    const detail = await actMaterialIntake(id, { action: "cancel" });
    applyDetail(detail, false);
  } catch {
    // ignore cancel error
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): IntakeCoordinatorState {
  return state;
}

/** React 订阅全局异步资料导入与可读目录树工作区状态。 */
export function useMaterialIntakeState(): IntakeCoordinatorState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
