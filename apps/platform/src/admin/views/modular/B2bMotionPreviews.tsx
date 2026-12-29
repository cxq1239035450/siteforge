"use client";

import React, { useEffect, useState } from "react";
import { LazyMotion, MotionConfig } from "motion/react";
import * as m from "motion/react-m";

/** 后台动效模板预览专用的异步分包加载器，避免主控制台包同步打入 Motion DOM 引擎。 */
const loadAdminMotionFeatures = () =>
  import("./admin-motion-features").then((mod) => mod.default);

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** 可一键重播的 Motion 滚动入场交互预览（真实运行 LazyMotion + motion/react-m）。 */
function MotionEnterDemo({ kind }: { kind: string }) {
  const [tick, setTick] = useState(0);

  const replayButton = (
    <button
      type="button"
      className="sf-mt-replay-btn"
      onClick={(e) => {
        e.stopPropagation();
        setTick((v) => v + 1);
      }}
    >
      ↻ 重播动效
    </button>
  );

  return (
    <LazyMotion features={loadAdminMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-motion">⚡ LazyMotion 实时演示</span>
            {replayButton}
          </div>

          {kind === "motion-stagger-grid" ? (
            <div key={tick} className="sf-mt-stagger-grid">
              {["PT-600 传感", "BV-316 球阀", "FL-310 流量"].map((label, idx) => (
                <m.div
                  key={label}
                  className="sf-mt-mini-card"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.36,
                    delay: idx * 0.09,
                    ease: EASE_OUT_EXPO,
                  }}
                >
                  <strong>0{idx + 1}</strong>
                  <span>{label}</span>
                </m.div>
              ))}
            </div>
          ) : kind === "motion-clip-reveal" ? (
            <m.div
              key={tick}
              className="sf-mt-clip-box"
              initial={{ opacity: 0.15, clipPath: "inset(0 0 85% 0)" }}
              animate={{ opacity: 1, clipPath: "inset(0 0 0% 0)" }}
              transition={{ duration: 0.65, ease: EASE_OUT_EXPO }}
            >
              <strong>30,000㎡ 自动化产线实景画幅</strong>
              <span>clip-path: inset() 线性蒙版平滑揭幕</span>
            </m.div>
          ) : kind === "motion-scale-in" ? (
            <m.div
              key={tick}
              className="sf-mt-spec-card"
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.34, ease: EASE_OUT_EXPO }}
            >
              <span>综合精度 ±0.05% FS</span>
              <strong>IP68 · CE · RoHS</strong>
            </m.div>
          ) : kind === "motion-slide-split" ? (
            <div key={tick} className="sf-mt-split-demo">
              <m.div
                className="sf-mt-mini-card"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
              >
                <strong>工艺说明</strong>
                <span>左侧轻推汇聚</span>
              </m.div>
              <m.div
                className="sf-mt-mini-card is-accent"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
              >
                <strong>产线实拍</strong>
                <span>右侧轻推汇聚</span>
              </m.div>
            </div>
          ) : (
            <m.div
              key={tick}
              className="sf-mt-spec-card"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.46, ease: EASE_OUT_EXPO }}
            >
              <span>首屏以下区块滚入触发 · 保护 Hero LCP</span>
              <strong>translateY(22px) → 0 · 合成层零重排</strong>
            </m.div>
          )}
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}

/** 数字视口递增可重播预览（遵循 tabular-nums 等宽不抖动）。 */
function MetricCountDemo() {
  const [tick, setTick] = useState(0);
  const [progress, setProgress] = useState(1);

  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const duration = 850;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setProgress(eased);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [tick]);

  return (
    <div className="sf-wt-stage sf-mt-stage">
      <div className="sf-mt-topbar">
        <span className="sf-mt-engine-pill is-motion">⚡ 等宽递增 · SSR 终值直出</span>
        <button
          type="button"
          className="sf-mt-replay-btn"
          onClick={(e) => {
            e.stopPropagation();
            setTick((v) => v + 1);
          }}
        >
          ↻ 重播计数
        </button>
      </div>
      <div className="sf-wt-stat-grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <div>
          <strong>{Math.round(18 * progress)}+</strong>
          <span>制造年限</span>
        </div>
        <div>
          <strong>{Math.round(65 * progress)}+</strong>
          <span>出口国家</span>
        </div>
        <div>
          <strong>{(99.8 * progress).toFixed(1)}%</strong>
          <span>出厂良率</span>
        </div>
      </div>
    </div>
  );
}

/** Motion 共享滑块指示条可交互预览：点击切换品类标签观看丝滑位移动画。 */
function MotionTabIndicatorDemo() {
  const tabs = ["传感", "阀门", "液压", "电控"] as const;
  const [active, setActive] = useState<string>(tabs[0]);

  return (
    <LazyMotion features={loadAdminMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-motion">⚡ 点击标签体验滑动指示器</span>
          </div>
          <div className="sf-mt-tab-rail" role="tablist" aria-label="动效 Tab 演示">
            {tabs.map((tab) => {
              const isSelected = active === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`sf-mt-tab-btn${isSelected ? " is-active" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActive(tab);
                  }}
                >
                  {isSelected ? (
                    <m.span
                      layoutId="sf-admin-motion-tab-pill"
                      className="sf-mt-tab-pill-bg"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    />
                  ) : null}
                  <span style={{ position: "relative", zIndex: 1 }}>{tab}</span>
                </button>
              );
            })}
          </div>
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}

/** 渲染 20 款 B2B 动效与微交互模板的实时交互演示画布。 */
export function renderMotionTemplatePreview(templateId: string): React.ReactNode | null {
  switch (templateId) {
    /* ── 分组 1：Motion 滚入动效 ── */
    case "motion-fade-up":
    case "motion-stagger-grid":
    case "motion-clip-reveal":
    case "motion-scale-in":
    case "motion-slide-split":
      return <MotionEnterDemo kind={templateId} />;

    /* ── 分组 2：纯 CSS 悬停微交互 ── */
    case "motion-hover-lift":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">纯 CSS · 0KB · 移入卡片体验</span>
          </div>
          <div className="sf-mt-hover-row">
            <div className="sf-mt-hover-card is-lift">
              <strong>PT-600X</strong>
              <span>悬停上浮 4px</span>
            </div>
            <div className="sf-mt-hover-card is-lift">
              <strong>BV-316L</strong>
              <span>柔和投影跃升</span>
            </div>
          </div>
        </div>
      );

    case "motion-hover-border-glow":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">纯 CSS · 0KB · 零位移高亮描边</span>
          </div>
          <div className="sf-mt-hover-row">
            <div className="sf-mt-hover-card is-glow">
              <strong>DN50 防爆阀</strong>
              <span>移入点亮主色边</span>
            </div>
            <div className="sf-mt-hover-card is-glow">
              <strong>IP68 变送器</strong>
              <span>克制工业质感</span>
            </div>
          </div>
        </div>
      );

    case "motion-hover-image-zoom":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">纯 CSS · 0KB · 画框内慢放大</span>
          </div>
          <div className="sf-mt-zoom-frame">
            <div className="sf-mt-zoom-inner">
              <span>移入画面 · 外框锁死 · 内图 1.05x 柔滑缩放</span>
            </div>
          </div>
        </div>
      );

    case "motion-hover-cta-arrow":
      return (
        <div className="sf-wt-stage sf-mt-stage" style={{ alignItems: "center" }}>
          <div className="sf-mt-topbar" style={{ width: "100%" }}>
            <span className="sf-mt-engine-pill is-css">纯 CSS · 0KB · 悬停推进箭头</span>
          </div>
          <span className="sf-mt-cta-arrow-btn">
            <span>获取工程报价</span>
            <span className="sf-mt-arrow" aria-hidden="true">→</span>
          </span>
        </div>
      );

    case "motion-hover-cert-tilt":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">纯 CSS · 0KB · 移入还原主色</span>
          </div>
          <div className="sf-mt-cert-hover-row">
            <span>ISO 9001</span>
            <span>CE</span>
            <span>UL</span>
            <span>RoHS</span>
          </div>
        </div>
      );

    /* ── 分组 3：持续氛围与状态 ── */
    case "motion-loop-marquee":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">纯 CSS · 悬停自动暂停</span>
          </div>
          <div className="sf-mt-marquee-mask">
            <div className="sf-mt-marquee-track">
              <span>SIEMENS</span>
              <span>BOSCH</span>
              <span>ABB</span>
              <span>EMERSON</span>
              <span>SCHNEIDER</span>
              <span aria-hidden="true">SIEMENS</span>
              <span aria-hidden="true">BOSCH</span>
              <span aria-hidden="true">ABB</span>
              <span aria-hidden="true">EMERSON</span>
              <span aria-hidden="true">SCHNEIDER</span>
            </div>
          </div>
        </div>
      );

    case "motion-loop-orb-pulse":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">纯 CSS · 2.4s 温和呼吸光环</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, paddingBlock: 4 }}>
            <span className="sf-wt-orb-btn" style={{ cursor: "default" }}>
              <span className="sf-wt-orb-pulse" aria-hidden="true" />
              <span>💬</span>
            </span>
            <span style={{ fontSize: 8, color: "#475569" }}>
              温和外扩光环 · 悬停暂停 · reduced-motion 自动静态
            </span>
          </div>
        </div>
      );

    case "motion-loop-online-ping":
      return (
        <div className="sf-wt-stage sf-mt-stage" style={{ alignItems: "center" }}>
          <div className="sf-mt-topbar" style={{ width: "100%" }}>
            <span className="sf-mt-engine-pill is-css">纯 CSS · 0KB 在线心跳灯</span>
          </div>
          <div className="sf-mt-online-pill">
            <span className="sf-mt-ping-dot" aria-hidden="true" />
            <span>Factory Online (GMT+8) · 2h Fast RFQ Reply</span>
          </div>
        </div>
      );

    case "motion-loop-cta-sheen":
      return (
        <div className="sf-wt-stage sf-mt-stage" style={{ alignItems: "center" }}>
          <div className="sf-mt-topbar" style={{ width: "100%" }}>
            <span className="sf-mt-engine-pill is-css">纯 CSS · 全页限唯一主 CTA</span>
          </div>
          <span className="sf-mt-sheen-btn">立即获取 OEM 工程报价 →</span>
        </div>
      );

    case "motion-loop-metric-count":
      return <MetricCountDemo />;

    /* ── 分组 4：滚动联动与浮层过渡 ── */
    case "motion-scroll-progress":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">原生 CSS scroll() · 0 JS 监听</span>
          </div>
          <div className="sf-mt-progress-demo">
            <span className="sf-mt-progress-fill" />
          </div>
          <span style={{ fontSize: 7.5, color: "#64748b", textAlign: "center" }}>
            顶部 3px 品牌进度线随页面滚动实时推进（合成层零卡顿）
          </span>
        </div>
      );

    case "motion-header-shrink":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">纯 CSS · 滚动收缩毛玻璃</span>
          </div>
          <div className="sf-mt-header-morph">
            <div className="sf-mt-hm-top">滚动前: 76px 完整双层导航 + 顶部通栏</div>
            <div className="sf-mt-hm-compact">
              <strong>◈ BRAND</strong>
              <span>滚动后: 60px 毛玻璃吸顶</span>
              <span className="sf-bp-btn-primary">报价</span>
            </div>
          </div>
        </div>
      );

    case "motion-tab-indicator":
      return <MotionTabIndicatorDemo />;

    case "motion-dialog-pop":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">原生 @starting-style · 0KB</span>
          </div>
          <div className="sf-mt-dialog-demo">
            <strong>原生 &lt;dialog&gt; 丝滑入出场</strong>
            <span>transition-behavior: allow-discrete · 自动淡入微缩放</span>
          </div>
        </div>
      );

    case "motion-accordion-smooth":
      return (
        <div className="sf-wt-stage sf-mt-stage">
          <div className="sf-mt-topbar">
            <span className="sf-mt-engine-pill is-css">纯 CSS · 语义化 &lt;details&gt;</span>
          </div>
          <div className="sf-wt-faq-list">
            <details open onClick={(e) => e.stopPropagation()}>
              <summary>Q: 建站时启用动效会影响独立站速度吗？</summary>
              <p>悬停/循环走 0KB 纯 CSS；滚入动效按需异步分包 LazyMotion，首屏零阻塞。</p>
            </details>
          </div>
        </div>
      );

    default:
      return null;
  }
}
