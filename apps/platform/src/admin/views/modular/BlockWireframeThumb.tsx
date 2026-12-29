"use client";

import React from "react";
import { getModularBlockMeta, type ModularWireframeKind } from "./ModularBlockCatalog";
import "./modular-builder.css";

export interface BlockWireframeThumbProps {
  blockType?: string;
  wireframeKind?: ModularWireframeKind | string;
  size?: "sm" | "md";
  active?: boolean;
  className?: string;
}

/** 纯 CSS 微型模块结构线框缩略图组件，用于积木库卡片与选择插入画廊。 */
export function BlockWireframeThumb({
  blockType,
  wireframeKind,
  size = "md",
  active = false,
  className,
}: BlockWireframeThumbProps) {
  const resolvedKind =
    wireframeKind || (blockType ? getModularBlockMeta(blockType).wireframeKind : "feature-highlights");

  const classes = [
    "sf-mod-wire",
    size === "sm" ? "is-sm" : "",
    active ? "is-active" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const renderShape = () => {
    switch (resolvedKind) {
      case "hero-split":
        return (
          <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "1.15fr 0.85fr" }}>
            <div className="sf-mod-wire-col">
              <span className="sf-mod-wire-bar is-accent" />
              <span className="sf-mod-wire-bar" style={{ width: "78%" }} />
              <span className="sf-mod-wire-bar is-soft" style={{ width: "54%" }} />
            </div>
            <span className="sf-mod-wire-box is-tall is-accent" />
          </div>
        );

      case "brand-logos":
        return (
          <>
            <span className="sf-mod-wire-bar is-soft" style={{ width: "42%", marginInline: "auto" }} />
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
              <span className="sf-mod-wire-box" />
              <span className="sf-mod-wire-box" />
              <span className="sf-mod-wire-box" />
              <span className="sf-mod-wire-box" />
            </div>
          </>
        );

      case "product-grid":
        return (
          <>
            <span className="sf-mod-wire-bar is-accent" style={{ width: "44%" }} />
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
              <span className="sf-mod-wire-box is-tall" />
              <span className="sf-mod-wire-box is-tall" />
              <span className="sf-mod-wire-box is-tall" />
            </div>
          </>
        );

      case "category-matrix":
        return (
          <>
            <span className="sf-mod-wire-bar is-dark" style={{ width: "48%" }} />
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
              <span className="sf-mod-wire-box is-accent" />
              <span className="sf-mod-wire-box" />
              <span className="sf-mod-wire-box" />
            </div>
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
              <span className="sf-mod-wire-bar is-soft" />
              <span className="sf-mod-wire-bar is-soft" />
              <span className="sf-mod-wire-bar is-soft" />
            </div>
          </>
        );

      case "comparison-matrix":
      case "spec-table":
        return (
          <>
            <span className="sf-mod-wire-bar is-accent" />
            <span className="sf-mod-wire-bar" />
            <span className="sf-mod-wire-bar is-soft" />
            <span className="sf-mod-wire-bar" style={{ width: "82%" }} />
          </>
        );

      case "process-timeline":
        return (
          <>
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
              <span className="sf-mod-wire-bar is-accent" />
              <span className="sf-mod-wire-bar is-accent" />
              <span className="sf-mod-wire-bar is-accent" />
              <span className="sf-mod-wire-bar is-accent" />
            </div>
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
              <span className="sf-mod-wire-box" />
              <span className="sf-mod-wire-box" />
              <span className="sf-mod-wire-box" />
              <span className="sf-mod-wire-box" />
            </div>
          </>
        );

      case "factory-proof":
        return (
          <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "1.1fr 0.9fr" }}>
            <span className="sf-mod-wire-box is-tall is-dark" />
            <div className="sf-mod-wire-col">
              <span className="sf-mod-wire-box" style={{ height: 10 }} />
              <span className="sf-mod-wire-box is-accent" style={{ height: 10 }} />
            </div>
          </div>
        );

      case "case-studies":
        return (
          <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <span className="sf-mod-wire-box is-tall" />
            <span className="sf-mod-wire-box is-tall is-accent" />
          </div>
        );

      case "resource-downloads":
        return (
          <>
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "1fr 14px" }}>
              <span className="sf-mod-wire-bar is-dark" />
              <span className="sf-mod-wire-bar is-accent" />
            </div>
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "1fr 14px" }}>
              <span className="sf-mod-wire-bar" />
              <span className="sf-mod-wire-bar is-accent" />
            </div>
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "1fr 14px" }}>
              <span className="sf-mod-wire-bar is-soft" />
              <span className="sf-mod-wire-bar is-accent" />
            </div>
          </>
        );

      case "testimonials":
        return (
          <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div className="sf-mod-wire-col">
              <span className="sf-mod-wire-bar is-accent" style={{ width: "36%" }} />
              <span className="sf-mod-wire-box" />
            </div>
            <div className="sf-mod-wire-col">
              <span className="sf-mod-wire-bar is-accent" style={{ width: "36%" }} />
              <span className="sf-mod-wire-box" />
            </div>
          </div>
        );

      case "media-story":
        return (
          <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "0.9fr 1.1fr" }}>
            <span className="sf-mod-wire-box is-tall" />
            <div className="sf-mod-wire-col">
              <span className="sf-mod-wire-bar is-accent" style={{ width: "65%" }} />
              <span className="sf-mod-wire-bar" />
              <span className="sf-mod-wire-bar is-soft" style={{ width: "75%" }} />
            </div>
          </div>
        );

      case "split-layout":
        return (
          <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <span className="sf-mod-wire-box is-tall is-accent" />
            <span className="sf-mod-wire-box is-tall" />
          </div>
        );

      case "bento-grid":
        return (
          <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "1.2fr 0.8fr" }}>
            <span className="sf-mod-wire-box is-tall is-accent" />
            <div className="sf-mod-wire-col">
              <span className="sf-mod-wire-box" style={{ height: 10 }} />
              <span className="sf-mod-wire-box" style={{ height: 10 }} />
            </div>
          </div>
        );

      case "faq-accordion":
        return (
          <>
            <span className="sf-mod-wire-bar is-accent" style={{ width: "42%" }} />
            <span className="sf-mod-wire-box" style={{ height: 7 }} />
            <span className="sf-mod-wire-box" style={{ height: 7 }} />
            <span className="sf-mod-wire-box" style={{ height: 7 }} />
          </>
        );

      case "rfq-form":
        return (
          <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "0.9fr 1.1fr" }}>
            <div className="sf-mod-wire-col">
              <span className="sf-mod-wire-bar is-accent" />
              <span className="sf-mod-wire-bar" />
              <span className="sf-mod-wire-bar is-soft" style={{ width: "65%" }} />
            </div>
            <span className="sf-mod-wire-box is-tall is-dark" />
          </div>
        );

      case "topic-index":
      case "article-list":
      case "feature-highlights":
      default:
        return (
          <>
            <span className="sf-mod-wire-bar is-accent" style={{ width: "46%" }} />
            <div className="sf-mod-wire-row" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
              <span className="sf-mod-wire-box" />
              <span className="sf-mod-wire-box is-accent" />
              <span className="sf-mod-wire-box" />
            </div>
          </>
        );
    }
  };

  return (
    <div className={classes} aria-hidden="true">
      {renderShape()}
    </div>
  );
}
