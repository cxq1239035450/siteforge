"use client";

import React, { useEffect, useRef, useState } from "react";
import { LazyMotion, MotionConfig } from "motion/react";
import * as m from "motion/react-m";

export type StorefrontMotionEnter =
  | "none"
  | "fade-up"
  | "fade-in"
  | "stagger-grid"
  | "clip-reveal"
  | "scale-in"
  | "slide-left"
  | "slide-right";

export type StorefrontMotionDuration = "fast" | "base" | "slow";

export interface MotionRevealClientProps {
  enter: StorefrontMotionEnter;
  duration?: StorefrontMotionDuration;
  delayMs?: number;
  children: React.ReactNode;
}

const DURATION_SECONDS: Record<StorefrontMotionDuration, number> = {
  fast: 0.28,
  base: 0.48,
  slow: 0.72,
};

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** 异步懒加载 Motion domAnimation 特征分包，仅在页面真正挂载非首屏动效区块后才拉取。 */
const loadMotionFeatures = () =>
  import("./motion-features").then((mod) => mod.default);

/** 根据预设名生成仅操作 GPU 合成层属性的初始与目标状态（零布局重排，保护 CLS）。 */
function resolveMotionStates(enter: StorefrontMotionEnter) {
  switch (enter) {
    case "fade-in":
      return {
        initial: { opacity: 0 },
        visible: { opacity: 1 },
      };
    case "scale-in":
      return {
        initial: { opacity: 0, scale: 0.96 },
        visible: { opacity: 1, scale: 1 },
      };
    case "slide-left":
      return {
        initial: { opacity: 0, x: 28 },
        visible: { opacity: 1, x: 0 },
      };
    case "slide-right":
      return {
        initial: { opacity: 0, x: -28 },
        visible: { opacity: 1, x: 0 },
      };
    case "clip-reveal":
      return {
        initial: { opacity: 0.01, clipPath: "inset(0 0 14% 0)" },
        visible: { opacity: 1, clipPath: "inset(0 0 0% 0)" },
      };
    case "stagger-grid":
    case "fade-up":
    default:
      return {
        initial: { opacity: 0, y: 22 },
        visible: { opacity: 1, y: 0 },
      };
  }
}

/**
 * 独立站前台按需懒加载滚动入场容器：
 * 1. SSR 与首屏可见内容默认保持 100% 静态可见（零 opacity:0 爬虫风险、零首屏 LCP 延迟）。
 * 2. 仅当区块在客户端实测位于首屏折叠线以下且用户未开启减弱动效时，才异步加载 LazyMotion 特征包并执行单次视口入场。
 */
export function MotionRevealClient({
  enter,
  duration = "base",
  delayMs = 0,
  children,
}: MotionRevealClientProps) {
  const probeRef = useRef<HTMLDivElement | null>(null);
  const [shouldAnimate, setShouldAnimate] = useState(false);

  useEffect(() => {
    if (enter === "none") return;
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const el = probeRef.current;
    if (!el) return;
    // 严格保护首屏可视区：已落入首屏的区块绝不隐藏重播，仅对折叠线以下区块启用滚入动效
    const rect = el.getBoundingClientRect();
    if (rect.top > window.innerHeight * 0.92) {
      setShouldAnimate(true);
    }
  }, [enter]);

  if (enter === "none" || !shouldAnimate) {
    return (
      <div ref={probeRef} className="sf-motion-slot">
        {children}
      </div>
    );
  }

  const states = resolveMotionStates(enter);
  const durationSec = DURATION_SECONDS[duration] ?? DURATION_SECONDS.base;
  const delaySec = Math.min(0.8, Math.max(0, delayMs / 1000));

  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <m.div
          ref={probeRef}
          className="sf-motion-slot"
          initial={states.initial}
          whileInView={states.visible}
          viewport={{ once: true, amount: 0.12 }}
          transition={{
            duration: durationSec,
            delay: delaySec,
            ease: EASE_OUT_EXPO,
          }}
        >
          {children}
        </m.div>
      </MotionConfig>
    </LazyMotion>
  );
}
