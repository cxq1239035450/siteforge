import { useCallback, useEffect, useRef, useState } from "react";
import { AdminRequestError } from "../api";

interface WorkspaceState<T> {
  slug: string;
  data: T | undefined;
  reading: boolean;
  writing: boolean;
  error: string;
  actionError: string;
  updatedAt: Date | undefined;
}

/**
 * 站点工作区读写与轮询钩子：仅轮询未结束任务，写入与读取按请求序号隔离，
 * 切换站点或卸载时立即释放写锁并清空上一站点的过期数据，操作失败时绝不自动重交。
 */
export function useSiteWorkspace<T, Input>(
  slug: string,
  read: (slug: string) => Promise<T>,
  write: (slug: string, input: Input) => Promise<T>,
  hasActiveTask: (data: T) => boolean,
) {
  const [state, setState] = useState<WorkspaceState<T>>(() => ({
    slug,
    data: undefined,
    reading: true,
    writing: false,
    error: "",
    actionError: "",
    updatedAt: undefined,
  }));
  const sequence = useRef(0);
  const activeMutationId = useRef<number | null>(null);

  const isCurrentSlug = state.slug === slug;
  const data = isCurrentSlug ? state.data : undefined;
  const reading = isCurrentSlug ? state.reading : true;
  const writing = isCurrentSlug ? state.writing : false;
  const error = isCurrentSlug ? state.error : "";
  const actionError = isCurrentSlug ? state.actionError : "";
  const updatedAt = isCurrentSlug ? state.updatedAt : undefined;
  const pending = !!data && hasActiveTask(data);

  /** 最新请求独占当前视图，写入期间阻断并发读写，权限变化后立即撤下本站数据。 */
  const request = useCallback(async (input?: Input) => {
    if (activeMutationId.current !== null) return false;
    const id = ++sequence.current;
    const mutation = input !== undefined;
    if (mutation) {
      activeMutationId.current = id;
    }
    setState((prev) => ({
      slug,
      data: prev.slug === slug ? prev.data : undefined,
      reading: !mutation,
      writing: mutation,
      error: prev.slug === slug ? prev.error : "",
      actionError: mutation || prev.slug !== slug ? "" : prev.actionError,
      updatedAt: prev.slug === slug ? prev.updatedAt : undefined,
    }));
    try {
      const next = mutation ? await write(slug, input) : await read(slug);
      if (sequence.current !== id) return false;
      setState((prev) => ({
        ...prev,
        slug,
        data: next,
        updatedAt: new Date(),
        error: "",
      }));
      return true;
    } catch (e) {
      if (sequence.current !== id) return false;
      const message = e instanceof Error ? e.message : "请求失败，请刷新后重试";
      if (e instanceof AdminRequestError && [401, 403, 404].includes(e.status)) {
        setState((prev) => ({
          ...prev,
          slug,
          data: undefined,
          error: message,
        }));
      } else if (mutation) {
        setState((prev) => ({
          ...prev,
          slug,
          actionError: message,
        }));
      } else {
        setState((prev) => ({
          ...prev,
          slug,
          error: message,
        }));
      }
      return false;
    } finally {
      if (activeMutationId.current === id) {
        activeMutationId.current = null;
      }
      if (sequence.current === id) {
        setState((prev) =>
          prev.slug === slug
            ? { ...prev, writing: false, reading: false }
            : prev
        );
      }
    }
  }, [read, slug, write]);

  useEffect(() => {
    setState((prev) =>
      prev.slug === slug
        ? prev
        : {
            slug,
            data: undefined,
            reading: true,
            writing: false,
            error: "",
            actionError: "",
            updatedAt: undefined,
          }
    );
    void request();
    return () => {
      sequence.current += 1;
      activeMutationId.current = null;
    };
  }, [request, slug]);

  useEffect(() => {
    if (!pending || reading || writing) return;
    const timer = window.setTimeout(() => void request(), 5000);
    return () => window.clearTimeout(timer);
  }, [pending, reading, writing, request]);

  /** 用户手动刷新时清除上一次操作提示。 */
  const refresh = useCallback(() => {
    setState((prev) =>
      prev.slug === slug ? { ...prev, actionError: "" } : prev
    );
    void request();
  }, [request, slug]);

  return { data, reading, writing, pending, error, actionError, updatedAt, refresh, submit: request };
}
