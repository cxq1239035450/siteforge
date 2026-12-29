"use client";

import React, { useState } from "react";
import type { HeroVariant } from "@siteforge/contracts";
import type { B2bBannerDemoSlide } from "./B2bComponentTemplates";
import { renderExtraComponentPreview } from "./B2bWidgetPreviewsExtra";
import { renderMotionTemplatePreview } from "./B2bMotionPreviews";

/** 渲染 20 款 B2B 首屏 Banner 与轮播图的高精度交互式预览（轮播类型支持真实点击切换帧）。 */
export function BannerLayoutPreview({
  variant,
  demoSlides,
  large = false,
  mobile = false,
}: {
  variant: HeroVariant;
  demoSlides?: B2bBannerDemoSlide[];
  large?: boolean;
  mobile?: boolean;
}) {
  const [slideIndex, setSlideIndex] = useState(0);
  const slides = demoSlides && demoSlides.length > 0 ? demoSlides : [];
  const safeIndex = slides.length > 0 ? slideIndex % slides.length : 0;
  const activeSlide = slides[safeIndex];

  const handleStep = (delta: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (slides.length <= 1) return;
    setSlideIndex((prev) => (prev + delta + slides.length) % slides.length);
  };

  const browserClass = [
    "sf-banner-browser",
    large ? "is-large" : "",
    mobile ? "is-mobile" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const renderCanvas = () => {
    switch (variant) {
      case "carousel-fullbleed":
        return (
          <div className="sf-bp is-dark sf-bp-carousel">
            <div className="sf-bp-carousel-head">
              <span className="sf-bp-badge">
                {activeSlide?.badge ?? "01 / 源头制造 · ISO 9001"}
              </span>
              <span className="sf-bp-slide-counter">
                {safeIndex + 1} / {Math.max(1, slides.length)}
              </span>
            </div>
            <div className="sf-bp-h1">
              {activeSlide?.headline ?? "工业级流体阀门与高精度控制系统全球直供"}
            </div>
            <div className="sf-bp-sub">
              {activeSlide?.subheadline ?? "API 6D / CE 认证产线，覆盖 60+ 国家项目交付。"}
            </div>
            <div className="sf-bp-cta-row">
              <span className="sf-bp-btn-primary">
                {activeSlide?.ctaLabel ?? "获取工程报价"}
              </span>
              <span className="sf-bp-btn-ghost">
                {activeSlide?.metricTag ?? "99.8% 良率"}
              </span>
            </div>
            <div className="sf-bp-carousel-controls">
              <button
                type="button"
                className="sf-bp-nav-arrow"
                aria-label="上一帧"
                onClick={(e) => handleStep(-1, e)}
              >
                ‹
              </button>
              <div className="sf-bp-dots">
                {slides.map((s, idx) => (
                  <button
                    key={s.badge}
                    type="button"
                    aria-label={`切换到第 ${idx + 1} 帧`}
                    className={`sf-bp-dot${idx === safeIndex ? " is-active" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSlideIndex(idx);
                    }}
                  />
                ))}
              </div>
              <button
                type="button"
                className="sf-bp-nav-arrow"
                aria-label="下一帧"
                onClick={(e) => handleStep(1, e)}
              >
                ›
              </button>
            </div>
          </div>
        );

      case "carousel-thumbs":
        return (
          <div className="sf-bp is-dark sf-bp-carousel">
            <div className="sf-bp-carousel-head">
              <span className="sf-bp-badge">
                {activeSlide?.badge ?? "01 · 光纤激光切割"}
              </span>
              <span className="sf-bp-slide-counter">
                {activeSlide?.metricTag ?? "12kW–30kW"}
              </span>
            </div>
            <div className="sf-bp-h1">
              {activeSlide?.headline ?? "万瓦级高速光纤激光切割成套装备"}
            </div>
            <div className="sf-bp-sub">
              {activeSlide?.subheadline ?? "定位精度 ±0.02mm，支持批量稳定切割。"}
            </div>
            <div className="sf-bp-thumb-rail">
              {slides.map((s, idx) => (
                <button
                  key={s.badge}
                  type="button"
                  className={`sf-bp-thumb-btn${idx === safeIndex ? " is-active" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSlideIndex(idx);
                  }}
                >
                  <span>{s.badge}</span>
                </button>
              ))}
            </div>
          </div>
        );

      case "carousel-split-product":
        return (
          <div className="sf-bp">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">源头制造 · 固定价值区</span>
                <div className="sf-bp-h1">工业传感与自动化核心部件直供</div>
                <div className="sf-bp-sub">左侧定位固定，右侧支持多款拳头型号轮播展示。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">获取全系报价</span>
                </div>
              </div>
              <div className="sf-bp-prod-slider">
                <div className="sf-bp-carousel-head">
                  <span className="sf-bp-stock-badge">
                    {activeSlide?.badge ?? "SKU · PT-600X"}
                  </span>
                  <div style={{ display: "inline-flex", gap: 3 }}>
                    <button
                      type="button"
                      className="sf-bp-nav-arrow is-light"
                      aria-label="上一款产品"
                      onClick={(e) => handleStep(-1, e)}
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      className="sf-bp-nav-arrow is-light"
                      aria-label="下一款产品"
                      onClick={(e) => handleStep(1, e)}
                    >
                      ›
                    </button>
                  </div>
                </div>
                <strong style={{ fontSize: 9.5, color: "#0f172a" }}>
                  {activeSlide?.headline ?? "工业级防爆压力变送器"}
                </strong>
                <span style={{ fontSize: 7.5, color: "#475569", lineHeight: 1.4 }}>
                  {activeSlide?.subheadline ?? "±0.05% FS · IP68 防护"}
                </span>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: 2,
                  }}
                >
                  <span style={{ fontSize: 7.5, fontWeight: 700, color: "#1d4ed8" }}>
                    {activeSlide?.metricTag ?? "MOQ 10 pcs"}
                  </span>
                  <span style={{ fontSize: 7.5, color: "#2563eb", fontWeight: 600 }}>
                    {activeSlide?.ctaLabel ?? "查看详情"} →
                  </span>
                </div>
              </div>
            </div>
          </div>
        );

      case "carousel-tradeshow-promo":
        return (
          <div className="sf-bp is-dark sf-bp-carousel">
            <div className="sf-bp-carousel-head">
              <span
                className="sf-bp-badge"
                style={
                  safeIndex === 0
                    ? {
                        background: "rgba(245, 158, 11, 0.2)",
                        borderColor: "rgba(251, 191, 36, 0.45)",
                        color: "#fef3c7",
                      }
                    : undefined
                }
              >
                {activeSlide?.badge ?? "EXHIBITION · 2026 CANTON FAIR"}
              </span>
              <span className="sf-bp-slide-counter">
                {activeSlide?.metricTag ?? "Apr 15–19"}
              </span>
            </div>
            <div className="sf-bp-h1">
              {activeSlide?.headline ?? "诚邀莅临第 139 届广交会 · 展位 12.1 B08"}
            </div>
            <div className="sf-bp-sub">
              {activeSlide?.subheadline ?? "在线预约展位面谈免费领取工程样册。"}
            </div>
            <div className="sf-bp-carousel-controls" style={{ justifyContent: "space-between" }}>
              <span className="sf-bp-btn-primary">
                {activeSlide?.ctaLabel ?? "预约展位会面"}
              </span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                {slides.map((s, idx) => (
                  <button
                    key={s.badge}
                    type="button"
                    className={`sf-bp-pill-switch${idx === safeIndex ? " is-active" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSlideIndex(idx);
                    }}
                  >
                    {idx === 0 ? "展会帧" : "工厂帧"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );

      case "split-video-carousel":
        return (
          <div className="sf-bp">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">动静混合验厂轮播</span>
                <div className="sf-bp-h1">15s 自动化产线短片 + 质检与证书原件</div>
                <div className="sf-bp-sub">右侧点击切换视频帧、实验室实拍与资质证明。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">预约视频验厂</span>
                </div>
              </div>
              <div
                className="sf-bp-demo-ui"
                style={{ background: "linear-gradient(145deg, #0b1f3a, #103262)" }}
              >
                <div className="sf-bp-demo-bar">
                  <span>{activeSlide?.badge ?? "VIDEO · 15s"}</span>
                  <span>{activeSlide?.metricTag ?? "▶ 00:15"}</span>
                </div>
                <div style={{ fontSize: 8.5, fontWeight: 700, color: "#ffffff", lineHeight: 1.35 }}>
                  {activeSlide?.headline ?? "全自动 SMT 与三坐标全检"}
                </div>
                <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
                  {slides.map((s, idx) => (
                    <button
                      key={s.badge}
                      type="button"
                      className={`sf-bp-pill-switch${idx === safeIndex ? " is-active" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSlideIndex(idx);
                      }}
                    >
                      {idx === 0 ? "视频" : idx === 1 ? "质检" : "证书"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );

      case "editorial-fullbleed":
        return (
          <div className="sf-bp is-dark">
            <span className="sf-bp-badge">ISO 9001 · 全球制造基地</span>
            <div className="sf-bp-h1">面向严苛工业场景的精密传感与自动化系统</div>
            <div className="sf-bp-sub">
              全自动标定产线覆盖 60+ 出口国家，支持 OEM/ODM 深度定制与 72 小时工程出样。
            </div>
            <div className="sf-bp-cta-row">
              <span className="sf-bp-btn-primary">获取工程报价</span>
              <span className="sf-bp-btn-ghost">参观产线实景</span>
            </div>
            <div className="sf-bp-metric-row">
              <div className="sf-bp-metric-cell">
                <strong>99.8%</strong>
                <span>出厂良率</span>
              </div>
              <div className="sf-bp-metric-cell">
                <strong>45 天</strong>
                <span>批量交付</span>
              </div>
              <div className="sf-bp-metric-cell">
                <strong>60+</strong>
                <span>出口国家</span>
              </div>
            </div>
          </div>
        );

      case "industrial-spec":
        return (
          <div className="sf-bp">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">PT-600 SERIES · IP68</span>
                <div className="sf-bp-h1">高精度工业压力变送器与防爆传感矩阵</div>
                <div className="sf-bp-sub">激光焊接 316L 膜片，出厂逐支附溯源标定报告。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">下载规格书 PDF</span>
                  <span className="sf-bp-btn-ghost">申请样品</span>
                </div>
              </div>
              <div className="sf-bp-spec-box">
                <div className="sf-bp-spec-row">
                  <span>综合精度</span>
                  <strong>±0.05% FS</strong>
                </div>
                <div className="sf-bp-spec-row">
                  <span>响应时间</span>
                  <strong>&lt; 2 ms</strong>
                </div>
                <div className="sf-bp-spec-row">
                  <span>防护等级</span>
                  <strong>IP68 / Ex d</strong>
                </div>
                <div className="sf-bp-spec-row">
                  <span>合规认证</span>
                  <strong>CE · RoHS</strong>
                </div>
              </div>
            </div>
          </div>
        );

      case "catalog-search":
        return (
          <div className="sf-bp is-centered">
            <span className="sf-bp-badge">20,000+ 认证料号 · 当日发运</span>
            <div className="sf-bp-h1">工业紧固件、连接器与精密备件一站式直采</div>
            <div className="sf-bp-search-tabs">
              <span className="sf-bp-search-tab is-active">全部料号</span>
              <span className="sf-bp-search-tab">规格参数</span>
              <span className="sf-bp-search-tab">PDF 手册</span>
            </div>
            <div className="sf-bp-search-bar">
              <span>输入 SKU / 型号 / 材质（如 M6 316L / IP68）…</span>
              <span className="sf-bp-search-btn">搜索料号</span>
            </div>
            <div className="sf-bp-trust-strip" style={{ width: "92%" }}>
              <span>热搜: 316L 不锈钢</span>
              <span>DIN 912</span>
              <span>防水接头</span>
              <span>RoHS 证书</span>
            </div>
          </div>
        );

      case "oem-dual-track":
        return (
          <div className="sf-bp">
            <span className="sf-bp-badge">ISO 9001 源头厂 · 现货 + 贴牌双轨</span>
            <div className="sf-bp-h1">全球出口直供：小单现货快发 ∥ OEM/ODM 深度定制</div>
            <div className="sf-bp-dual-track">
              <div className="sf-bp-track-card">
                <div className="sf-bp-track-title">现货批发 · Ready-to-Ship</div>
                <div className="sf-bp-track-meta">低 MOQ 50 件起 · 48h 发出</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-ghost">浏览现货目录</span>
                </div>
              </div>
              <div className="sf-bp-track-card is-accent">
                <div className="sf-bp-track-title">OEM/ODM 贴牌定制</div>
                <div className="sf-bp-track-meta">支持打样 15 天 · 定制 Logo/包装</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">提交定制需求</span>
                </div>
              </div>
            </div>
          </div>
        );

      case "video-factory-tour":
        return (
          <div className="sf-bp is-dark">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-video-play">▶ 90s 云探厂实拍 · 产线 / QA 实验室</span>
                <div className="sf-bp-h1">30,000㎡ 自动化洁净制造基地在线验厂</div>
                <div className="sf-bp-sub">海外买手零差旅直击注塑、SMT 与三坐标全检流程。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">预约视频验厂</span>
                  <span className="sf-bp-btn-ghost">查看质检报告</span>
                </div>
              </div>
              <div className="sf-bp-glass-card">
                <div style={{ fontSize: 8, color: "#7dd3fc", fontWeight: 700 }}>
                  LIVE TELEMETRY · 产能遥测
                </div>
                <div className="sf-bp-metric-cell">
                  <strong>12 条全自动线</strong>
                  <span>月产能 450,000 件</span>
                </div>
                <div className="sf-bp-metric-cell">
                  <strong>99.92% 合格率</strong>
                  <span>ISO 13485 / IATF 16949</span>
                </div>
              </div>
            </div>
          </div>
        );

      case "tabbed-category":
        return (
          <div className="sf-bp">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">四大工业产品线</span>
                <div className="sf-bp-h1">流体控制与自动化核心部件直供</div>
                <div className="sf-bp-sub">右侧按品类实时切换主推型号、现货状态与技术资料。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">下载总目录</span>
                </div>
              </div>
              <div className="sf-bp-copy" style={{ gap: 5 }}>
                <div className="sf-bp-cat-tabs">
                  <span className="sf-bp-cat-tab is-active">传感</span>
                  <span className="sf-bp-cat-tab">液压</span>
                  <span className="sf-bp-cat-tab">阀件</span>
                  <span className="sf-bp-cat-tab">电控</span>
                </div>
                <div className="sf-bp-visual" style={{ minBlockSize: 66 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: 8.5 }}>工业压力变送器系列</strong>
                    <span className="sf-bp-stock-badge">现货可发</span>
                  </div>
                  <span style={{ fontSize: 7.5, color: "#475569" }}>
                    38 款在册型号 · 支持 4-20mA / RS485 →
                  </span>
                </div>
              </div>
            </div>
          </div>
        );

      case "lookbook-editorial":
        return (
          <div className="sf-bp">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">2026 SS · ODM LOOKBOOK</span>
                <div className="sf-bp-h1">功能性运动服饰与无缝针织代工系列</div>
                <div className="sf-bp-sub">附工艺热点标注，支持品牌主一键索取 Line Sheet 与样衣。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">索取完整画册</span>
                  <span className="sf-bp-btn-ghost">申请色卡</span>
                </div>
              </div>
              <div className="sf-bp-lookbook-stage">
                <span className="sf-bp-hotspot is-a">● 320g 重磅速干面料</span>
                <span className="sf-bp-hotspot is-b">● 支持热转印 Logo 定制</span>
                <span style={{ fontSize: 8, color: "#334155", fontWeight: 600 }}>
                  系列棚拍画册主视觉 · MOQ 200/色
                </span>
              </div>
            </div>
          </div>
        );

      case "product-demo-split":
        return (
          <div className="sf-bp">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">SOC 2 · 工业 AI 平台</span>
                <div className="sf-bp-h1">自动化 80% 供应链合规与设备巡检流程</div>
                <div className="sf-bp-sub">首屏即交互界面预览，降低企业采购评估门槛。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">免费试用</span>
                  <span className="sf-bp-btn-ghost">预约演示</span>
                </div>
              </div>
              <div className="sf-bp-demo-ui">
                <div className="sf-bp-demo-bar">
                  <span>LIVE WORKFLOW</span>
                  <span>99.98% SLA</span>
                </div>
                <div className="sf-bp-demo-row">
                  <span>节点 #01 产线采集</span>
                  <span style={{ color: "#4ade80" }}>ONLINE</span>
                </div>
                <div className="sf-bp-demo-row">
                  <span>合规报告自动生成</span>
                  <span style={{ color: "#38bdf8" }}>1.4s</span>
                </div>
              </div>
            </div>
          </div>
        );

      case "centered":
        return (
          <div className="sf-bp is-centered">
            <span className="sf-bp-badge">ENTERPRISE PLATFORM</span>
            <div className="sf-bp-h1">用可核验工程数据，重建 B2B 采购信任</div>
            <div className="sf-bp-sub">
              统一产品规格、合规认证与全球交付网络，缩短大客户选型评估周期。
            </div>
            <div className="sf-bp-cta-row">
              <span className="sf-bp-btn-primary">预约方案演示</span>
              <span className="sf-bp-btn-ghost">浏览产品体系</span>
            </div>
            <div className="sf-bp-wide-frame">16:9 宽幅产品系统主图 / 品牌客户 Logo 信任带</div>
          </div>
        );

      case "bento-showcase":
        return (
          <div className="sf-bp">
            <div className="sf-bp-bento">
              <div className="sf-bp-bento-main">
                <span className="sf-bp-badge">BENTO 制造矩阵</span>
                <div className="sf-bp-h1">一站式工业部件研发与规模量产</div>
                <div className="sf-bp-sub">涵盖精密加工、表面处理与全检装配。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">立即询盘</span>
                  <span className="sf-bp-btn-ghost">核心目录</span>
                </div>
              </div>
              <div className="sf-bp-bento-side">
                <div className="sf-bp-bento-tile">
                  <span>主推产品</span>
                  <span style={{ opacity: 0.7 }}>4:3 实拍</span>
                </div>
                <div className="sf-bp-bento-tile">
                  <span>无尘产线</span>
                  <span style={{ opacity: 0.7 }}>实景图</span>
                </div>
                <div className="sf-bp-bento-tile is-span">
                  <span>30 万㎡基地 · ISO 13485 · 72h 打样</span>
                </div>
              </div>
            </div>
          </div>
        );

      case "industry-pathway":
        return (
          <div className="sf-bp is-centered">
            <span className="sf-bp-badge">MULTI-INDUSTRY OEM</span>
            <div className="sf-bp-h1">覆盖四大严苛行业的精密核心部件供应商</div>
            <div className="sf-bp-sub">选择您的应用场景，直达对应材料标准、认证体系与产品目录：</div>
            <div className="sf-bp-pathway-grid">
              <div className="sf-bp-pathway-chip">
                <span>航空航天</span>
                <span>→</span>
              </div>
              <div className="sf-bp-pathway-chip">
                <span>医疗洁净</span>
                <span>→</span>
              </div>
              <div className="sf-bp-pathway-chip">
                <span>新能源汽车</span>
                <span>→</span>
              </div>
              <div className="sf-bp-pathway-chip">
                <span>工业自动化</span>
                <span>→</span>
              </div>
            </div>
          </div>
        );

      case "inline-rfq":
        return (
          <div className="sf-bp">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">24h 工程评估 · 按图定制</span>
                <div className="sf-bp-h1">CNC 精密机加工与小批量快速打样</div>
                <div className="sf-bp-sub">
                  ✓ 最小起订 1 件 · ✓ 三坐标全检报告 · ✓ 严格 NDA 保密
                </div>
              </div>
              <div className="sf-bp-rfq-card">
                <div className="sf-bp-rfq-title">快速获取报价 / 图纸评估</div>
                <div className="sf-bp-rfq-input">企业邮箱 (name@company.com)</div>
                <div className="sf-bp-rfq-input">材质 / 数量 / 图纸说明…</div>
                <div className="sf-bp-rfq-submit">立即提交询价</div>
              </div>
            </div>
          </div>
        );

      case "asymmetric-proof":
        return (
          <div className="sf-bp">
            <div className="sf-bp-asym">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">FLAGSHIP SERIES</span>
                <div className="sf-bp-h1">高定光学与工业级精密组件</div>
                <div className="sf-bp-sub">严控批次一致性，助力全球品牌稳定交付。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">获取样品</span>
                  <span className="sf-bp-btn-ghost">查看案例</span>
                </div>
              </div>
              <div className="sf-bp-float-wrap">
                <span className="sf-bp-float-pill is-top">交期 14 天</span>
                <div className="sf-bp-visual">
                  <span style={{ fontSize: 8.5, fontWeight: 600, color: "#1e3a8a" }}>
                    主产品近景实拍图
                  </span>
                </div>
                <span className="sf-bp-float-pill is-bottom">ISO 9001 · 99.7% 良率</span>
              </div>
            </div>
          </div>
        );

      case "banner":
        return (
          <div className="sf-bp is-brand-band">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">NEW RELEASE · 2026</span>
                <div className="sf-bp-h1">新一代工业智能传感与全球交付方案</div>
                <div className="sf-bp-sub">高对比品牌主色通栏舞台，聚焦核心产品系列与展会首发。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">立即咨询</span>
                  <span className="sf-bp-btn-ghost">查看新品</span>
                </div>
              </div>
              <div
                className="sf-bp-visual"
                style={{
                  background: "rgba(255,255,255,0.12)",
                  borderColor: "rgba(255,255,255,0.28)",
                }}
              >
                <span
                  className="sf-bp-visual-chip"
                  style={{
                    background: "rgba(15,23,42,0.45)",
                    color: "#ffffff",
                    borderColor: "rgba(255,255,255,0.28)",
                  }}
                >
                  BRAND STAGE
                </span>
                <span style={{ fontSize: 8.5, color: "#e0f2fe" }}>反白强记忆视觉区</span>
              </div>
            </div>
          </div>
        );

      case "split":
      default:
        return (
          <div className="sf-bp">
            <div className="sf-bp-split">
              <div className="sf-bp-copy">
                <span className="sf-bp-badge">ISO 9001:2015 · 源头工厂</span>
                <div className="sf-bp-h1">工业级传感与精密自动化成套设备</div>
                <div className="sf-bp-sub">覆盖研发、标定与全球出口认证，支持快速定制打样。</div>
                <div className="sf-bp-cta-row">
                  <span className="sf-bp-btn-primary">获取报价</span>
                  <span className="sf-bp-btn-ghost">查看规格</span>
                </div>
              </div>
              <div className="sf-bp-visual">
                <span className="sf-bp-visual-chip">4:3 实拍</span>
                <span style={{ fontSize: 8.5, color: "#1e3a8a" }}>主打设备 / 产线主图</span>
              </div>
            </div>
            <div className="sf-bp-trust-strip">
              <span>ISO 9001</span>
              <span>CE / UL</span>
              <span>30+ 出口国</span>
              <span>72h 出样</span>
            </div>
          </div>
        );
    }
  };

  return (
    <div className={browserClass} aria-label={`${variant} Banner 排版示意图`}>
      <div className="sf-banner-chrome">
        <span className="sf-banner-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="sf-banner-url">hero · {variant}</span>
      </div>
      {renderCanvas()}
    </div>
  );
}

/** 渲染顶部通栏、导航栏、多语言/币种切换、40 类 B2B 细节小组件与 5 类页脚的专属高精度预览画布。 */
export function ComponentTemplatePreview({
  templateId,
  large = false,
  mobile = false,
}: {
  templateId: string;
  large?: boolean;
  mobile?: boolean;
}) {
  const browserClass = [
    "sf-banner-browser",
    large ? "is-large" : "",
    mobile ? "is-mobile" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const renderContent = () => {
    const motionNode = renderMotionTemplatePreview(templateId);
    if (motionNode) return motionNode;
    const extra = renderExtraComponentPreview(templateId);
    if (extra) return extra;

    switch (templateId) {
      /* ── 顶部联系通栏 & 导航栏 ── */
      case "utility-contact-social":
        return (
          <div className="sf-wt-stage">
            <div className="sf-wt-util-bar is-deep">
              <div className="sf-wt-util-left">
                <span>✉ sales@dqsvalve.com</span>
                <span className="sf-wt-sep">|</span>
                <span style={{ color: "#4ade80" }}>● WhatsApp: +86 15659808680</span>
                <span className="sf-wt-sep">|</span>
                <span style={{ color: "#7dd3fc" }}>☎ Tel: +86 17605054885</span>
              </div>
              <div className="sf-wt-util-right">
                <span style={{ opacity: 0.72, fontSize: 7.5 }}>FOLLOW US</span>
                <span className="sf-wt-soc">in</span>
                <span className="sf-wt-soc">▶</span>
                <span className="sf-wt-soc">f</span>
                <span className="sf-wt-soc">♪</span>
              </div>
            </div>
            <div className="sf-wt-nav-row is-dim">
              <strong>LOGO</strong>
              <span>Home · Products · OEM · Quality · Contact</span>
              <span className="sf-bp-btn-primary">Get Quote</span>
            </div>
          </div>
        );

      case "utility-announcement":
        return (
          <div className="sf-wt-stage">
            <div className="sf-wt-util-bar is-brand">
              <span>🟢 Factory Online (GMT+8) · Fast 2h Quote Reply</span>
              <span style={{ textDecoration: "underline", fontWeight: 700 }}>
                2026 Canton Fair Hall 12 B08 →
              </span>
            </div>
            <div className="sf-wt-nav-row is-dim">
              <strong>BRAND</strong>
              <span>Products · Solutions · Factory · FAQ</span>
              <span className="sf-wt-lang-pill">🌐 EN ▾</span>
            </div>
          </div>
        );

      case "utility-cert-shipping":
        return (
          <div className="sf-wt-stage">
            <div className="sf-wt-util-bar is-surface">
              <span>✓ ISO 9001:2015 · CE · RoHS · FDA</span>
              <span>✈ DHL / FedEx / Sea FOB & CIF Worldwide</span>
            </div>
            <div className="sf-wt-nav-row is-dim">
              <strong>MANUFACTURER</strong>
              <span>Catalog · OEM/ODM · Downloads · About</span>
              <span className="sf-bp-btn-primary">RFQ</span>
            </div>
          </div>
        );

      case "nav-utility-industrial":
        return (
          <div className="sf-wt-stage">
            <div className="sf-wt-util-bar is-deep">
              <span>✉ sales@factory.com · WhatsApp +86 156…</span>
              <span>FOLLOW US [in] [▶] [f]</span>
            </div>
            <div className="sf-wt-nav-row">
              <strong style={{ color: "#1d4ed8" }}>◈ SITEFORGE</strong>
              <span className="sf-wt-nav-links">Products ▾ · Industries · Factory · Quality · News</span>
              <div style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                <span className="sf-wt-lang-pill">EN | 中</span>
                <span className="sf-bp-btn-primary">Get Quote</span>
              </div>
            </div>
          </div>
        );

      case "nav-mega-menu":
        return (
          <div className="sf-wt-stage" style={{ gap: 0 }}>
            <div className="sf-wt-nav-row">
              <strong>◈ CORP</strong>
              <span className="sf-wt-nav-links">
                Home · <b style={{ color: "#2563eb" }}>Products ▴</b> · Solutions · About
              </span>
              <span className="sf-bp-btn-primary">Quote</span>
            </div>
            <div className="sf-wt-megamenu">
              <div>
                <div className="sf-wt-mm-head">按产品系列</div>
                <div>▪ 压力变送器 (28)</div>
                <div>▪ 电磁流量计 (19)</div>
                <div>▪ 防爆球阀 (34)</div>
              </div>
              <div>
                <div className="sf-wt-mm-head">按应用行业</div>
                <div>▪ 石油化工 API</div>
                <div>▪ 医疗洁净 ISO13485</div>
                <div>▪ 新能源储能</div>
              </div>
              <div className="sf-wt-mm-promo">
                <div className="sf-wt-mm-head" style={{ color: "#1d4ed8" }}>2026 总目录</div>
                <div>下载全系选型 PDF</div>
                <span className="sf-bp-btn-primary" style={{ marginTop: 4, inlineSize: "fit-content" }}>
                  下载手册 ↓
                </span>
              </div>
            </div>
          </div>
        );

      case "nav-split-enterprise":
        return (
          <div className="sf-wt-stage" style={{ padding: 12 }}>
            <div className="sf-wt-nav-row" style={{ borderRadius: 6, border: "1px solid #e2e8f0" }}>
              <strong style={{ color: "#0f172a" }}>◆ APEX TECH</strong>
              <span className="sf-wt-nav-links">Platform · Solutions · Pricing · Docs</span>
              <div style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                <span className="sf-wt-lang-pill">🌐 EN</span>
                <span className="sf-bp-btn-ghost">Demo</span>
                <span className="sf-bp-btn-primary">Get Quote</span>
              </div>
            </div>
          </div>
        );

      case "nav-clean-floating":
        return (
          <div
            className="sf-wt-stage"
            style={{
              padding: 16,
              background: "linear-gradient(135deg, #0b1f3a 0%, #1d4ed8 100%)",
            }}
          >
            <div className="sf-wt-floating-nav">
              <strong>LUMINA</strong>
              <span>Products · Craft · Cases · Contact</span>
              <span className="sf-bp-btn-primary" style={{ borderRadius: 999 }}>
                Inquire →
              </span>
            </div>
          </div>
        );

      case "nav-centered-editorial":
        return (
          <div className="sf-wt-stage" style={{ padding: 12 }}>
            <div className="sf-wt-nav-row" style={{ borderBottom: "1px solid #e2e8f0" }}>
              <span className="sf-wt-nav-links">Collections · Fabrics · Atelier</span>
              <strong style={{ letterSpacing: "0.14em", fontSize: 10 }}>VELAIRE</strong>
              <div style={{ display: "inline-flex", gap: 5, alignItems: "center" }}>
                <span className="sf-wt-lang-pill">EN / 中</span>
                <span className="sf-wt-lang-pill">🛍 样衣篮 (2)</span>
              </div>
            </div>
          </div>
        );

      case "nav-search-commerce":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-nav-row" style={{ gap: 6 }}>
              <strong style={{ color: "#1d4ed8" }}>FASTEN</strong>
              <div className="sf-wt-inline-search">
                <span>🔍 搜索 SKU / DIN 型号 / 材质…</span>
                <span className="sf-bp-search-btn">搜</span>
              </div>
              <span className="sf-wt-lang-pill" style={{ background: "#eff6ff", color: "#1d4ed8" }}>
                🛒 询盘篮 3
              </span>
              <span className="sf-wt-lang-pill">EN ▾</span>
            </div>
          </div>
        );

      /* ── 多语言切换组件 ── */
      case "lang-dropdown-flag":
        return (
          <div className="sf-wt-stage is-center">
            <div className="sf-wt-dropdown-demo">
              <div className="sf-wt-dropdown-trigger">
                <span>🌐 English (EN)</span>
                <span>▴</span>
              </div>
              <div className="sf-wt-dropdown-menu">
                <div className="is-active">✓ English · Global</div>
                <div>简体中文 · 中国</div>
                <div>Español · LATAM</div>
                <div>Deutsch · DACH</div>
                <div>العربية · RTL</div>
              </div>
            </div>
          </div>
        );

      case "lang-inline-pills":
        return (
          <div className="sf-wt-stage is-center">
            <div className="sf-wt-pill-group">
              <span className="is-active">EN</span>
              <span>中文</span>
              <span>ES</span>
              <span>DE</span>
              <span>VI</span>
            </div>
            <div style={{ fontSize: 8, color: "#64748b", marginTop: 6 }}>
              原生 &lt;a href&gt; + hreflang 互链 · 零点击展开
            </div>
          </div>
        );

      case "lang-region-modal":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-region-box">
              <div style={{ fontSize: 8.5, fontWeight: 700, marginBottom: 6 }}>
                🌐 选择区域与参考币种
              </div>
              <div className="sf-wt-region-grid">
                <div className="is-active">
                  <strong>Americas</strong>
                  <span>EN / ES · USD</span>
                </div>
                <div>
                  <strong>Europe</strong>
                  <span>DE / FR · EUR</span>
                </div>
                <div>
                  <strong>Asia-Pacific</strong>
                  <span>中文 / VI · CNY</span>
                </div>
                <div>
                  <strong>Middle East</strong>
                  <span>AR / EN · USD</span>
                </div>
              </div>
            </div>
          </div>
        );

      case "lang-floating-corner":
        return (
          <div className="sf-wt-stage" style={{ padding: 12 }}>
            <div className="sf-wt-suggest-bar">
              <span>🌐 检测到您的浏览器语言为 Español，是否切换西语版？</span>
              <div style={{ display: "inline-flex", gap: 4 }}>
                <span className="sf-bp-btn-primary">切换 ES</span>
                <span className="sf-bp-btn-ghost">留在本页</span>
              </div>
            </div>
          </div>
        );

      /* ── 14 款 B2B 核心小组件 ── */
      case "widget-floating-im":
        return (
          <div className="sf-wt-stage" style={{ padding: 10, position: "relative" }}>
            <div className="sf-wt-page-wire">
              <div className="sf-wt-wire-line" style={{ width: "60%" }} />
              <div className="sf-wt-wire-line" style={{ width: "42%" }} />
              <div className="sf-wt-floating-dock">
                <span className="is-wa">WhatsApp</span>
                <span className="is-wc">WeChat</span>
                <span className="is-mail">Email</span>
                <span className="is-rfq">RFQ</span>
                <span>↑</span>
              </div>
            </div>
          </div>
        );

      case "widget-sticky-rfq-bar":
        return (
          <div className="sf-wt-stage" style={{ padding: 10, justifyContent: "flex-end" }}>
            <div className="sf-wt-sticky-bar">
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span className="sf-wt-thumb-sq">PT</span>
                <div>
                  <strong style={{ display: "block", fontSize: 8.5 }}>PT-600X 压力变送器</strong>
                  <span style={{ fontSize: 7, color: "#64748b" }}>IP68 · ±0.05% FS</span>
                </div>
              </div>
              <div style={{ display: "inline-flex", gap: 4 }}>
                <span className="sf-bp-btn-ghost" style={{ color: "#15803d", borderColor: "#86efac" }}>
                  WhatsApp
                </span>
                <span className="sf-bp-btn-ghost">+ 询盘篮</span>
                <span className="sf-bp-btn-primary">立即报价</span>
              </div>
            </div>
          </div>
        );

      case "widget-rfq-basket":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-basket-drawer">
              <div className="sf-wt-basket-head">
                <strong>询盘篮 Inquiry Basket (2)</strong>
                <span style={{ color: "#2563eb" }}>FOB / CIF</span>
              </div>
              <div className="sf-wt-basket-row">
                <span>PT-600X 变送器</span>
                <span className="sf-wt-qty">Qty: 100</span>
              </div>
              <div className="sf-wt-basket-row">
                <span>BV-316L 球阀 DN50</span>
                <span className="sf-wt-qty">Qty: 50</span>
              </div>
              <div className="sf-bp-rfq-submit" style={{ marginTop: 4 }}>
                合并提交正式报价单 (RFQ) →
              </div>
            </div>
          </div>
        );

      case "widget-product-compare":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-compare-bar">
              <div className="sf-wt-compare-items">
                <span>☑ PT-600</span>
                <span>☑ PT-700</span>
                <span>☑ PT-850</span>
              </div>
              <span className="sf-bp-btn-primary">并排对比 (3/3)</span>
            </div>
          </div>
        );

      case "widget-sample-moq-calc":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-tier-grid">
              <div>
                <span className="sf-wt-tier-label">工程打样</span>
                <strong>1–10 pcs</strong>
                <span>3–5 天发出</span>
              </div>
              <div className="is-active">
                <span className="sf-wt-tier-label">小批试单</span>
                <strong>50–200 pcs</strong>
                <span>10–14 天</span>
              </div>
              <div>
                <span className="sf-wt-tier-label">批量 OEM</span>
                <strong>500+ pcs</strong>
                <span>支持定制包装</span>
              </div>
            </div>
          </div>
        );

      case "widget-spec-pdf-bar":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-dl-list">
              <div className="sf-wt-dl-row">
                <span>📄 PT-600 Datasheet v2.4 (PDF · 1.8MB)</span>
                <span className="sf-bp-btn-ghost">直下 ↓</span>
              </div>
              <div className="sf-wt-dl-row">
                <span>🧊 3D CAD Model (STEP / DWG)</span>
                <span className="sf-bp-btn-primary">获取图纸</span>
              </div>
            </div>
          </div>
        );

      case "widget-cert-badges":
        return (
          <div className="sf-wt-stage is-center">
            <div className="sf-wt-cert-row">
              <span>ISO 9001</span>
              <span>CE</span>
              <span>RoHS</span>
              <span>UL</span>
              <span>IATF 16949</span>
            </div>
            <div style={{ fontSize: 7.5, color: "#64748b", marginTop: 6 }}>
              点击徽章可核验原件编号与检测机构出处
            </div>
          </div>
        );

      case "widget-global-map-stats":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-stat-grid">
              <div>
                <strong>18+</strong>
                <span>制造年限</span>
              </div>
              <div>
                <strong>30,000㎡</strong>
                <span>自有厂房</span>
              </div>
              <div>
                <strong>65+</strong>
                <span>出口国家</span>
              </div>
              <div>
                <strong>24h</strong>
                <span>工程报价</span>
              </div>
            </div>
          </div>
        );

      case "widget-tradeshow-calendar":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-event-card">
              <div className="sf-wt-event-date">
                <strong>APR</strong>
                <span>15–19</span>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ display: "block", fontSize: 8.5 }}>第 139 届中国进出口广交会</strong>
                <span style={{ fontSize: 7.5, color: "#64748b" }}>广州 · 展位 12.1 B08</span>
              </div>
              <span className="sf-bp-btn-primary">预约面谈</span>
            </div>
          </div>
        );

      case "widget-factory-audit-strip":
        return (
          <div className="sf-wt-stage is-center">
            <div className="sf-wt-audit-pill">
              <span>✓ SGS 实地验厂</span>
              <span>·</span>
              <span>TÜV 报告可查</span>
              <span>·</span>
              <span>参数 100% 原件溯源</span>
            </div>
          </div>
        );

      case "widget-breadcrumb-schema":
        return (
          <div className="sf-wt-stage" style={{ padding: 12 }}>
            <div className="sf-wt-breadcrumb">
              <span>Home</span>
              <span>/</span>
              <span>Industrial Sensors</span>
              <span>/</span>
              <strong>PT-600X Pressure Transmitter</strong>
            </div>
            <div style={{ fontSize: 7.5, color: "#059669", marginTop: 5, fontFamily: "var(--adm-mono)" }}>
              + JSON-LD BreadcrumbList Schema
            </div>
          </div>
        );

      case "widget-facet-filter":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-facet-bar">
              <span className="is-active">全部 (42)</span>
              <span>材质: 316L ▾</span>
              <span>防护: IP68 ▾</span>
              <span>认证: CE ▾</span>
              <span style={{ marginInlineStart: "auto", color: "#2563eb" }}>重置</span>
            </div>
          </div>
        );

      case "widget-cookie-gdpr":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-cookie-box">
              <span style={{ fontSize: 7.5, color: "#334155", flex: 1 }}>
                We use essential cookies to improve B2B browsing & RFQ reliability.
              </span>
              <div style={{ display: "inline-flex", gap: 4 }}>
                <span className="sf-bp-btn-ghost">Essential Only</span>
                <span className="sf-bp-btn-primary">Accept All</span>
              </div>
            </div>
          </div>
        );

      case "widget-newsletter-catalog":
        return (
          <div className="sf-wt-stage" style={{ padding: 10 }}>
            <div className="sf-wt-news-bar">
              <strong style={{ fontSize: 8.5 }}>📥 获取 2026 完整电子产品手册 (PDF)</strong>
              <div className="sf-bp-search-bar" style={{ width: "100%", marginTop: 4 }}>
                <span>输入您的企业邮箱…</span>
                <span className="sf-bp-search-btn">免费发送</span>
              </div>
            </div>
          </div>
        );

      /* ── 4 款页脚架构 ── */
      case "footer-enterprise-4col":
        return (
          <div className="sf-wt-footer is-dark">
            <div className="sf-wt-footer-cols is-4">
              <div>
                <strong>BRAND</strong>
                <span>ISO 9001 制造商</span>
                <span>[in] [▶] [f]</span>
              </div>
              <div>
                <strong>产品目录</strong>
                <span>压力传感</span>
                <span>流量仪表</span>
              </div>
              <div>
                <strong>公司实力</strong>
                <span>工厂实景</span>
                <span>资质下载</span>
              </div>
              <div>
                <strong>联系我们</strong>
                <span>sales@co.com</span>
                <span>WA: +86 156…</span>
              </div>
            </div>
          </div>
        );

      case "footer-cta-banded":
        return (
          <div className="sf-wt-stage" style={{ gap: 0 }}>
            <div className="sf-wt-footer-cta">
              <div>
                <strong style={{ fontSize: 9 }}>需要工程选型或 OEM 报价？</strong>
                <span style={{ display: "block", fontSize: 7.5, opacity: 0.85 }}>
                  24 小时内由资深工程师回复
                </span>
              </div>
              <span className="sf-bp-btn-primary" style={{ background: "#ffffff", color: "#1d4ed8" }}>
                立即获取报价 →
              </span>
            </div>
            <div className="sf-wt-footer is-dark" style={{ paddingBlock: 7 }}>
              <div className="sf-wt-footer-cols is-4">
                <span>BRAND · 社媒</span>
                <span>Products</span>
                <span>Capabilities</span>
                <span>Contact & Address</span>
              </div>
            </div>
          </div>
        );

      case "footer-minimal-editorial":
        return (
          <div className="sf-wt-footer is-light">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ letterSpacing: "0.14em", fontSize: 9.5 }}>VELAIRE</strong>
              <span style={{ fontSize: 7.5, color: "#64748b" }}>
                Collections · Atelier · Sustainability · Contact
              </span>
            </div>
            <div
              style={{
                borderTop: "1px solid #e2e8f0",
                marginTop: 8,
                paddingTop: 6,
                display: "flex",
                justifyContent: "space-between",
                fontSize: 7,
                color: "#94a3b8",
              }}
            >
              <span>© 2026 All Rights Reserved</span>
              <span>hello@brand.com · EN / 中文</span>
            </div>
          </div>
        );

      case "footer-compact-3col":
      default:
        return (
          <div className="sf-wt-footer is-dark">
            <div className="sf-wt-footer-cols is-3">
              <div>
                <strong>源头制造</strong>
                <span>ISO 9001 · CE · RoHS</span>
              </div>
              <div>
                <strong>快捷导航</strong>
                <span>Products · OEM · FAQ</span>
              </div>
              <div>
                <strong>外贸直连</strong>
                <span>sales@co.com · WhatsApp</span>
              </div>
            </div>
          </div>
        );
    }
  };

  return (
    <div className={browserClass} aria-label={`${templateId} 组件排版示意图`}>
      <div className="sf-banner-chrome">
        <span className="sf-banner-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="sf-banner-url">{templateId}</span>
      </div>
      {renderContent()}
    </div>
  );
}
