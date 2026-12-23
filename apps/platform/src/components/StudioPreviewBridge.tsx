"use client";

import { useEffect } from "react";

/** 仅在可视化设计台预览 iframe 内挂载的同源通信桥接器：支持点击选中区块与父窗口高亮定位。 */
export function StudioPreviewBridge() {
  useEffect(() => {
    const origin = window.location.origin;

    const selectDomBlock = (blockId: string | null) => {
      for (const el of document.querySelectorAll<HTMLElement>("[data-sf-block-id]")) {
        if (blockId && el.dataset.sfBlockId === blockId) {
          el.setAttribute("data-sf-selected", "true");
        } else {
          el.removeAttribute("data-sf-selected");
        }
      }
    };

    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const section = target?.closest<HTMLElement>("[data-sf-block-id]");
      if (!section) return;
      event.preventDefault();
      event.stopPropagation();
      const blockId = section.dataset.sfBlockId ?? "";
      const blockType = section.dataset.sfBlockType ?? "";
      selectDomBlock(blockId);
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(
          { type: "sf-studio-select", blockId, blockType },
          origin
        );
      }
    };

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== window.parent) return;
      const data = event.data as { type?: string; blockId?: string } | null;
      if (data?.type !== "sf-studio-highlight") return;
      const blockId = typeof data.blockId === "string" ? data.blockId : null;
      selectDomBlock(blockId);
      if (blockId) {
        const el = document.querySelector<HTMLElement>(
          `[data-sf-block-id="${CSS.escape(blockId)}"]`
        );
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };

    document.addEventListener("click", handleClick, true);
    window.addEventListener("message", handleMessage);
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "sf-studio-ready" }, origin);
    }

    return () => {
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener("message", handleMessage);
    };
  }, []);

  return null;
}
