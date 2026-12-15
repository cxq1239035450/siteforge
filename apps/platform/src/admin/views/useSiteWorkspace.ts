import { useCallback, useEffect, useRef, useState } from "react";
import { AdminRequestError } from "../api";

/** 只轮询未结束的任务。写入会使旧读取失效，操作失败时绝不自动重交。 */
export function useSiteWorkspace<T, Input>(
  slug: string,
  read: (slug: string) => Promise<T>,
  write: (slug: string, input: Input) => Promise<T>,
  hasActiveTask: (data: T) => boolean,
) {
  const [data, setData] = useState<T>();
  const [reading, setReading] = useState(true);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date>();
  const sequence = useRef(0);
  const locked = useRef(false);
  const pending = !!data && hasActiveTask(data);

  /** 最新请求独占当前视图，权限变化后立即撤下本站数据。 */
  const request = useCallback(async (input?: Input) => {
    if (locked.current) return false;
    const id = ++sequence.current;
    const mutation = input !== undefined;
    locked.current = mutation;
    setWriting(mutation);
    setReading(!mutation);
    if (mutation) setActionError("");
    try {
      const next = mutation ? await write(slug, input) : await read(slug);
      if (sequence.current !== id) return false;
      setData(next);
      setUpdatedAt(new Date());
      setError("");
      return true;
    } catch (e) {
      if (sequence.current !== id) return false;
      const message = e instanceof Error ? e.message : "请求失败，请刷新后重试";
      if (e instanceof AdminRequestError && [401, 403, 404].includes(e.status)) {
        setData(undefined);
        setError(message);
      } else if (mutation) {
        setActionError(message);
      } else {
        setError(message);
      }
      return false;
    } finally {
      if (sequence.current === id) {
        locked.current = false;
        setWriting(false);
        setReading(false);
      }
    }
  }, [read, slug, write]);

  useEffect(() => {
    void request();
    return () => { sequence.current++; };
  }, [request]);

  useEffect(() => {
    if (!pending || reading || writing) return;
    const timer = window.setTimeout(() => void request(), 5000);
    return () => window.clearTimeout(timer);
  }, [pending, reading, writing, request]);

  /** 用户手动刷新时清除上一次操作提示。 */
  function refresh() {
    setActionError("");
    void request();
  }

  return { data, reading, writing, pending, error, actionError, updatedAt, refresh, submit: request };
}
