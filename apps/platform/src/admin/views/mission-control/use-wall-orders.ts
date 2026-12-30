import { useCallback, useEffect, useMemo, useState } from "react";
import type { OperationsWallOrder } from "@siteforge/contracts";
import { fetchWallOrderProgress } from "../../api";
import { isWallOrderActive } from "../../../lib/wall-tasks";

/** 合并当前派单和站点快照。已完成的任务不因在途轮询退回排队，已处理的审核以最新快照为准。 */
export function useWallOrders(slug: string, demo: boolean, stored: OperationsWallOrder[] | undefined,
  dispatching: boolean, refresh: () => Promise<void>) {
  const [receipts, setReceipts] = useState<OperationsWallOrder[]>([]);
  const [progressError, setProgressError] = useState(false);
  const orders = useMemo(() => {
    const recent = new Map(receipts.map(order => [order.id, order]));
    for (const order of stored ?? []) {
      const local = recent.get(order.id);
      if (local?.checkedAt && !order.checkedAt) continue;
      if (local && isWallOrderActive(order) && (!isWallOrderActive(local) ||
        (order.status === "queued" && local.status === "running"))) continue;
      recent.set(order.id, order);
    }
    return [...recent.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  }, [receipts, stored]);
  const current = orders.find(isWallOrderActive);
  const activeId = current?.batch?.id ?? current?.id;
  const receive = useCallback((batch: OperationsWallOrder[]) => {
    setReceipts(previous => {
      const updates = batch.filter(order => {
        const existing = previous.find(item => item.id === order.id);
        return !existing || !isWallOrderActive(order) || (isWallOrderActive(existing) &&
          !(existing.status === "running" && order.status === "queued"));
      });
      return [...updates, ...previous.filter(item => !updates.some(order => order.id === item.id))].slice(0, 60);
    });
  }, []);

  // 只追踪本站当前派单，重载后也能恢复。每次请求完成再安排下一次，避免慢网络下重叠。
  useEffect(() => {
    if (demo || !slug || !activeId) return;
    const controller = new AbortController();
    let timer: number;
    let reading = false;
    const read = async () => {
      if (document.hidden || reading || controller.signal.aborted) return;
      window.clearTimeout(timer);
      reading = true;
      try {
        const batch = await fetchWallOrderProgress(slug, activeId, controller.signal);
        if (controller.signal.aborted) return;
        setProgressError(false);
        if (batch.length) {
          receive(batch);
          if (!batch.some(isWallOrderActive)) {
            if (!dispatching) await refresh();
            return;
          }
        }
      } catch {
        if (!controller.signal.aborted) setProgressError(true);
      } finally {
        reading = false;
      }
      if (!controller.signal.aborted) timer = window.setTimeout(read, 1200);
    };
    timer = window.setTimeout(read, 650);
    document.addEventListener("visibilitychange", read);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [slug, activeId, demo, dispatching, receive, refresh]);

  return { orders, activeId, progressError: !!activeId && progressError, receive, setReceipts };
}
