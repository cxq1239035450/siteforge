"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** 浏览器不支持全屏时铺满当前窗口，让背景导航暂时退出键盘顺序。 */
function isolateScreen(root: HTMLElement) {
  const hidden: HTMLElement[] = [];
  let node: HTMLElement | null = root;
  while (node && node !== document.body) {
    for (const sibling of Array.from(node.parentElement?.children ?? [])) {
      if (sibling instanceof HTMLElement && sibling !== node && !sibling.inert) {
        sibling.inert = true;
        hidden.push(sibling);
      }
    }
    node = node.parentElement;
  }
  const previous = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  return () => {
    document.body.style.overflow = previous;
    for (const sibling of hidden) sibling.inert = false;
  };
}

/** 只有显式点击才进入演示模式，兼容浏览器主动退出、嵌入窗口限制和路由切换。 */
export function useWallDisplay() {
  const screen = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<"inline" | "fullscreen" | "window">("inline");

  const leave = useCallback(() => {
    if (screen.current && document.fullscreenElement === screen.current) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setMode("inline");
    button.current?.focus({ preventScroll: true });
  }, []);

  /** 先请求系统全屏，权限受限时继续提供同版式的浏览器窗口展示。 */
  const toggle = async () => {
    if (mode !== "inline") return leave();
    const root = screen.current;
    if (!root) return;
    if (document.fullscreenEnabled && root.requestFullscreen) {
      try {
        await root.requestFullscreen();
        if (document.fullscreenElement === root) setMode("fullscreen");
        return;
      } catch {
        // 嵌入式浏览器可能禁止 Fullscreen API。
      }
    }
    if (root.isConnected) setMode("window");
  };

  useEffect(() => {
    const root = screen.current;
    const sync = () => {
      if (root && document.fullscreenElement === root) setMode("fullscreen");
      else setMode(current => current === "fullscreen" ? "inline" : current);
    };
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  useEffect(() => {
    const root = screen.current;
    if (mode === "inline" || !root) return;
    const restore = isolateScreen(root);
    button.current?.focus({ preventScroll: true });
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !root.querySelector("dialog[open]")) leave();
    };
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("keydown", close);
      restore();
    };
  }, [leave, mode]);

  return { screen, button, mode, toggle, leave };
}

/** 只读刷新不与在途请求重叠，后台标签页暂停，恢复可见时再按数据时间补刷。 */
export function useWallRefresh(enabled: boolean, refresh: () => Promise<void>, generatedAt?: string) {
  useEffect(() => {
    if (!enabled) return;
    let busy = false;
    let last = Date.parse(generatedAt ?? "") || Date.now();
    const update = async () => {
      if (busy || document.hidden || Date.now() - last < 59_000) return;
      busy = true;
      last = Date.now();
      try { await refresh(); } finally { busy = false; }
    };
    const timer = window.setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [enabled, refresh, generatedAt]);
}
