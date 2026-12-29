"use client";

import React, { useState } from "react";

/** 悬浮呼吸咨询球可交互预览：点击右下角浮球可原地展开或收起多渠道气泡菜单。 */
function ConsultOrbPreview() {
  const [open, setOpen] = useState(true);
  return (
    <div className="sf-wt-stage" style={{ padding: 10 }}>
      <div className="sf-wt-page-wire sf-wt-orb-stage">
        <div style={{ display: "flex", flexDirection: "column", gap: 5, maxWidth: "56%" }}>
          <div className="sf-wt-wire-line" style={{ width: "86%" }} />
          <div className="sf-wt-wire-line" style={{ width: "64%" }} />
          <span className="sf-wt-orb-hint">
            {open ? "已展开多渠道菜单 · 点击浮球可收起" : "点击右下角呼吸咨询球展开菜单"}
          </span>
        </div>

        <div className="sf-wt-orb-wrap">
          {open ? (
            <div className="sf-wt-orb-menu" role="menu" aria-label="咨询球展开菜单">
              <span className="sf-wt-orb-item is-wa">● WhatsApp 直连</span>
              <span className="sf-wt-orb-item is-wc">▣ 微信扫码对接</span>
              <span className="sf-wt-orb-item is-rfq">✉ 发起正式报价</span>
              <span className="sf-wt-orb-item">☎ 预约回电</span>
            </div>
          ) : null}

          <button
            type="button"
            className={`sf-wt-orb-btn${open ? " is-open" : ""}`}
            aria-expanded={open}
            aria-label={open ? "收起悬浮咨询球" : "展开悬浮咨询球"}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((v) => !v);
            }}
          >
            <span className="sf-wt-orb-pulse" aria-hidden="true" />
            <span className="sf-wt-orb-badge" aria-hidden="true">1</span>
            <span>{open ? "✕" : "💬"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** AI 选型客服对话球可交互预览：点击快捷采购问题实时切换回复示例。 */
function AiChatOrbPreview() {
  const prompts = [
    { q: "查 MOQ 与交期", a: "PT-600X 现货 MOQ 10 件，48h 发运；OEM 100 件起 12 天交付。" },
    { q: "申请免费样品", a: "支持 1–2 件评估样机，DHL 3 天直达，批量下单全额抵扣。" },
    { q: "按参数找型号", a: "推荐 316L 防爆型 PT-600X（IP68 / ±0.05% FS / CE）。" },
  ] as const;
  const [idx, setIdx] = useState(0);

  return (
    <div className="sf-wt-stage" style={{ padding: 10 }}>
      <div className="sf-wt-ai-chat">
        <div className="sf-wt-ai-head">
          <span>🤖 AI 选型顾问 · 24/7 在线</span>
          <span className="sf-wt-online-dot">LIVE</span>
        </div>
        <div className="sf-wt-ai-chips">
          {prompts.map((item, i) => (
            <button
              key={item.q}
              type="button"
              className={`sf-wt-ai-chip${idx === i ? " is-active" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setIdx(i);
              }}
            >
              {item.q}
            </button>
          ))}
        </div>
        <div className="sf-wt-ai-reply">{prompts[idx]?.a}</div>
      </div>
    </div>
  );
}

/** 公制/英制单位一键切换可交互预览：点击实时切换 mm/bar/kg 与 inch/psi/lb。 */
function UnitTogglePreview() {
  const [imperial, setImperial] = useState(false);
  return (
    <div className="sf-wt-stage" style={{ padding: 10 }}>
      <div className="sf-wt-unit-box">
        <div className="sf-wt-unit-head">
          <strong>技术参数单位</strong>
          <div className="sf-wt-unit-switch" role="group" aria-label="公制英制切换">
            <button
              type="button"
              className={!imperial ? "is-active" : ""}
              onClick={(e) => {
                e.stopPropagation();
                setImperial(false);
              }}
            >
              Metric (mm/bar)
            </button>
            <button
              type="button"
              className={imperial ? "is-active" : ""}
              onClick={(e) => {
                e.stopPropagation();
                setImperial(true);
              }}
            >
              Imperial (in/psi)
            </button>
          </div>
        </div>
        <div className="sf-wt-unit-grid">
          <div>
            <span>公称口径</span>
            <strong>{imperial ? '2.0"' : "50 mm"}</strong>
          </div>
          <div>
            <span>额定承压</span>
            <strong>{imperial ? "232 psi" : "16 bar"}</strong>
          </div>
          <div>
            <span>单机毛重</span>
            <strong>{imperial ? "32.0 lb" : "14.5 kg"}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 规格/材质快速切换矩阵可交互预览：点选口径与材质实时刷新料号编码。 */
function VariantSelectorPreview() {
  const [size, setSize] = useState("DN25");
  const [mat, setMat] = useState("316L");
  return (
    <div className="sf-wt-stage" style={{ padding: 10 }}>
      <div className="sf-wt-variant-box">
        <div className="sf-wt-variant-sku">
          <span>当前料号</span>
          <strong>BV-{size}-{mat}</strong>
        </div>
        <div className="sf-wt-variant-row">
          <span>口径:</span>
          {(["DN15", "DN25", "DN50"] as const).map((s) => (
            <button
              key={s}
              type="button"
              className={`sf-wt-var-pill${size === s ? " is-active" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setSize(s);
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="sf-wt-variant-row">
          <span>材质:</span>
          {(["SS304", "316L", "WCB"] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`sf-wt-var-pill${mat === m ? " is-active" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setMat(m);
              }}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 渲染扩展的 30 款 B2B 细节组件、移动抽屉导航、币种/多语矩阵与多办事处页脚专属预览。 */
export function renderExtraComponentPreview(templateId: string): React.ReactNode | null {
  switch (templateId) {
    /* ── 新增导航与多语言/币种/页脚 ── */
    case "nav-mobile-drawer":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-drawer-demo">
            <div className="sf-wt-drawer-head">
              <strong>◈ BRAND</strong>
              <span>✕</span>
            </div>
            <div className="sf-wt-drawer-search">🔍 搜索型号 / SKU…</div>
            <div className="sf-wt-drawer-item is-open">Products ▴ (阀门 / 传感 / 管件)</div>
            <div className="sf-wt-drawer-item">OEM / ODM · Quality · Contact</div>
            <div className="sf-wt-drawer-foot">
              <span className="sf-wt-lang-pill">EN | 中 | ES</span>
              <span className="sf-bp-btn-primary">WhatsApp / 报价</span>
            </div>
          </div>
        </div>
      );

    case "lang-currency-switcher":
      return (
        <div className="sf-wt-stage is-center">
          <div className="sf-wt-pill-group">
            <span className="is-active">$ USD</span>
            <span>€ EUR</span>
            <span>£ GBP</span>
            <span>¥ CNY</span>
          </div>
          <div style={{ fontSize: 7.5, color: "#64748b", marginTop: 6 }}>
            参考单价即时换算 · 正式合同以 PI 结算币种为准
          </div>
        </div>
      );

    case "lang-footer-matrix":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-locale-matrix">
            <span className="is-active">English (Global)</span>
            <span>简体中文</span>
            <span>Español</span>
            <span>Deutsch</span>
            <span>Français</span>
            <span>日本語</span>
            <span>العربية (RTL)</span>
            <span>Português</span>
          </div>
        </div>
      );

    case "footer-global-offices":
      return (
        <div className="sf-wt-footer is-dark">
          <div className="sf-wt-footer-cols is-3">
            <div>
              <strong>🏭 制造总部 (CN)</strong>
              <span>宁波北仑工业园</span>
              <span>+86 574 8888 0000</span>
            </div>
            <div>
              <strong>🇪🇺 欧洲海外仓 (DE)</strong>
              <span>Düsseldorf, Germany</span>
              <span>+49 211 9999 000</span>
            </div>
            <div>
              <strong>🇺🇸 北美办事处 (US)</strong>
              <span>Houston, TX, USA</span>
              <span>+1 713 555 0198</span>
            </div>
          </div>
        </div>
      );

    /* ── 新增分组 1：咨询球与即时触达 ── */
    case "widget-consult-orb":
      return <ConsultOrbPreview />;

    case "widget-ai-chat-orb":
      return <AiChatOrbPreview />;

    case "widget-callback-scheduler":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-callback-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 8.5 }}>📹 预约 15 分钟视频验厂 / 极速回电</strong>
              <span className="sf-wt-online-dot">GMT+8</span>
            </div>
            <div className="sf-wt-slot-row">
              <span className="is-active">今天 16:00</span>
              <span>明天 10:00</span>
              <span>Zoom / WhatsApp</span>
            </div>
            <div className="sf-bp-search-bar" style={{ width: "100%" }}>
              <span>输入 WhatsApp 或国际电话…</span>
              <span className="sf-bp-search-btn">预约回电</span>
            </div>
          </div>
        </div>
      );

    case "widget-multistep-rfq":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-step-rfq">
            <div className="sf-wt-step-dots">
              <span className="is-done">1. 需求类型</span>
              <span className="is-active">2. 数量与条款</span>
              <span>3. 邮箱/图纸</span>
            </div>
            <div className="sf-wt-slot-row">
              <span className="is-active">500+ pcs</span>
              <span>FOB Ningbo</span>
              <span>需要打样</span>
            </div>
            <div className="sf-bp-rfq-submit">下一步：填写企业邮箱 →</div>
          </div>
        </div>
      );

    case "widget-cad-bom-upload":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-dropzone">
            <strong style={{ fontSize: 8.5, color: "#1d4ed8" }}>
              ⬆ 拖拽上传 CAD 图纸或 BOM 清单
            </strong>
            <span style={{ fontSize: 7.5, color: "#64748b" }}>
              支持 .STEP / .DXF / .PDF / .XLSX（≤ 25MB）
            </span>
            <span className="sf-wt-nda-pill">🛡 100% NDA 保密协议 · 24h 工程核价</span>
          </div>
        </div>
      );

    case "widget-exit-intent-rfq":
      return (
        <div className="sf-wt-stage" style={{ padding: 10, background: "#e2e8f0" }}>
          <div className="sf-wt-exit-modal">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 8.5 }}>离开前免费领取 2026 选型手册？</strong>
              <span style={{ fontSize: 8, color: "#94a3b8" }}>✕</span>
            </div>
            <span style={{ fontSize: 7.5, color: "#475569" }}>
              含全部型号尺寸参数、出口认证及样品申请通道（每访客仅提示 1 次）
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              <span className="sf-bp-btn-primary">发送 PDF 到邮箱</span>
              <span className="sf-bp-btn-ghost">申请样品</span>
            </div>
          </div>
        </div>
      );

    /* ── 新增分组 2：选型与采购工具 ── */
    case "widget-product-gallery-zoom":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-gallery-box">
            <div className="sf-wt-gallery-main">
              <span className="sf-wt-gal-tag">🔍 悬停放大</span>
              <span className="sf-wt-gal-tag is-right">360° · ▶ 实拍</span>
            </div>
            <div className="sf-wt-gallery-thumbs">
              <span className="is-active">主视图</span>
              <span>焊缝细节</span>
              <span>CAD尺寸</span>
              <span>▶ 视频</span>
            </div>
          </div>
        </div>
      );

    case "widget-variant-selector":
      return <VariantSelectorPreview />;

    case "widget-unit-toggle":
      return <UnitTogglePreview />;

    case "widget-cbm-calculator":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-cbm-box">
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 8 }}>
              <strong>📦 装箱与整柜体积估算</strong>
              <span style={{ color: "#1d4ed8", fontWeight: 700 }}>20 pcs / ctn</span>
            </div>
            <div className="sf-wt-unit-grid">
              <div>
                <span>外箱体积</span>
                <strong>0.055 CBM</strong>
              </div>
              <div>
                <span>20GP 可装</span>
                <strong>~500 箱</strong>
              </div>
              <div>
                <span>40HQ 可装</span>
                <strong>~1,220 箱</strong>
              </div>
            </div>
          </div>
        </div>
      );

    case "widget-sample-request":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-sample-card">
            <div>
              <strong style={{ display: "block", fontSize: 8.5, color: "#065f46" }}>
                🎁 支持 1–3 件工程评估寄样
              </strong>
              <span style={{ fontSize: 7.5, color: "#047857" }}>
                DHL / FedEx 3–5 天达 · 大货下单全额抵扣样品费
              </span>
            </div>
            <span className="sf-bp-btn-primary" style={{ background: "#059669" }}>
              申请样品
            </span>
          </div>
        </div>
      );

    case "widget-stock-dispatch":
      return (
        <div className="sf-wt-stage is-center">
          <div className="sf-wt-stock-strip">
            <span className="sf-wt-online-dot">● 现货 48h 发运</span>
            <span>|</span>
            <span>⚓ FOB 宁波 / 深圳</span>
            <span>|</span>
            <span>🛡 24 个月质保</span>
          </div>
        </div>
      );

    /* ── 新增分组 3：信任背书与出海信用 ── */
    case "widget-payment-incoterms":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-pay-group">
            <div className="sf-wt-pay-row">
              <span className="sf-wt-pay-label">结算:</span>
              <span>T/T</span>
              <span>L/C</span>
              <span>PayPal(样单)</span>
              <span>信保</span>
            </div>
            <div className="sf-wt-pay-row">
              <span className="sf-wt-pay-label">条款:</span>
              <span className="is-blue">EXW</span>
              <span className="is-blue">FOB</span>
              <span className="is-blue">CIF</span>
              <span className="is-blue">DDP</span>
            </div>
          </div>
        </div>
      );

    case "widget-logo-marquee":
      return (
        <div className="sf-wt-stage is-center">
          <div style={{ fontSize: 7.5, color: "#64748b", marginBottom: 6 }}>
            TRUSTED BY GLOBAL INDUSTRIAL BUYERS
          </div>
          <div className="sf-wt-marquee-row">
            <span>SIEMENS</span>
            <span>BOSCH</span>
            <span>SCHNEIDER</span>
            <span>ABB</span>
            <span>EMERSON</span>
          </div>
        </div>
      );

    case "widget-oem-stepper":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-oem-steps">
            <div><strong>01</strong><span>发图评估 24h</span></div>
            <div><strong>02</strong><span>打样确认 7d</span></div>
            <div><strong>03</strong><span>量产全检</span></div>
            <div><strong>04</strong><span>全球交付</span></div>
          </div>
        </div>
      );

    case "widget-sales-rep-card":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-rep-card">
            <span className="sf-wt-rep-avatar">EL</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ display: "block", fontSize: 8.5 }}>Elena Lin · 外贸工程经理</strong>
              <span style={{ fontSize: 7.5, color: "#64748b" }}>
                EN / ES / 中文 · 8 年出口选型经验
              </span>
            </div>
            <span className="sf-bp-btn-primary" style={{ background: "#16a34a" }}>
              WhatsApp
            </span>
          </div>
        </div>
      );

    case "widget-timezone-clock":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-tz-grid">
            <div className="is-active">
              <span className="sf-wt-online-dot">● 工厂在线</span>
              <strong>15:46 GMT+8</strong>
              <span>中国宁波生产基地</span>
            </div>
            <div>
              <span style={{ fontSize: 7, color: "#64748b" }}>买家本地参考</span>
              <strong>08:46 CET</strong>
              <span>预计 2 小时内回复</span>
            </div>
          </div>
        </div>
      );

    case "widget-video-lightbox":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-video-thumb">
            <span className="sf-wt-play-circle">▶</span>
            <div>
              <strong style={{ display: "block", fontSize: 8.5, color: "#ffffff" }}>
                点击灯箱播放：自动化车间与耐压测试实拍
              </strong>
              <span style={{ fontSize: 7.5, color: "#bae6fd" }}>
                01:45 · 章节: 车间 / 实验室 / 出口木箱包装（首屏零预加载）
              </span>
            </div>
          </div>
        </div>
      );

    /* ── 新增分组 4：导航交互与合规细节 ── */
    case "widget-mobile-bottom-bar":
      return (
        <div className="sf-wt-stage" style={{ padding: 10, justifyContent: "flex-end" }}>
          <div className="sf-wt-mob-bar">
            <span>⌂ 首页</span>
            <span>▤ 分类</span>
            <span className="is-wa">● WhatsApp</span>
            <span>☎ 电话</span>
            <span className="is-cta">立即询盘</span>
          </div>
        </div>
      );

    case "widget-command-search":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-cmd-box">
            <div className="sf-wt-cmd-input">
              <span>🔍 输入料号 / 材质 / 规格书…</span>
              <kbd>Ctrl K</kbd>
            </div>
            <div className="sf-wt-cmd-row">
              <span>📦 SKU · PT-600X 防爆变送器</span>
              <span style={{ color: "#2563eb" }}>产品 →</span>
            </div>
            <div className="sf-wt-cmd-row">
              <span>📄 PDF · 2026 阀门选型手册</span>
              <span style={{ color: "#059669" }}>下载 ↓</span>
            </div>
          </div>
        </div>
      );

    case "widget-sticky-toc-progress":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-progress-track">
            <span style={{ width: "62%" }} />
          </div>
          <div className="sf-wt-toc-pills">
            <span>概览</span>
            <span className="is-active">技术参数</span>
            <span>尺寸图</span>
            <span>PDF 下载</span>
            <span>FAQ</span>
            <span>询价</span>
          </div>
        </div>
      );

    case "widget-faq-accordion":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-faq-list">
            <details open onClick={(e) => e.stopPropagation()}>
              <summary>Q: 最小起订量 (MOQ) 与打样周期是多少？</summary>
              <p>现货型号 10 件起订 48h 发运；OEM 定制 100 件起，7 天工程打样。</p>
            </details>
            <details onClick={(e) => e.stopPropagation()}>
              <summary>Q: 是否支持激光打标与出口定制包装？</summary>
              <p>支持客户 LOGO、铭牌定制及中性/彩盒出口防震木箱包装。</p>
            </details>
          </div>
        </div>
      );

    case "widget-back-to-top":
      return (
        <div className="sf-wt-stage is-center">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div className="sf-wt-top-ring" aria-label="回到顶部进度环示意">
              <span>↑</span>
            </div>
            <div style={{ fontSize: 8, color: "#475569", lineHeight: 1.5 }}>
              <strong style={{ display: "block", color: "#0f172a" }}>滚动进度环 68%</strong>
              <span>叠放在悬浮咨询球正上方，点击平滑回顶</span>
            </div>
          </div>
        </div>
      );

    case "widget-share-print-bar":
      return (
        <div className="sf-wt-stage is-center">
          <div className="sf-wt-share-bar">
            <span className="is-primary">🖨 打印规格 PDF</span>
            <span>🔗 复制链接</span>
            <span>in</span>
            <span>WA</span>
            <span>✉</span>
          </div>
        </div>
      );

    case "widget-holiday-notice":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-notice-strip">
            <span>📢 排产提醒：节前订单请于本月 20 日前确认，样品仓正常发运 →</span>
            <span style={{ opacity: 0.75, fontWeight: 700 }}>✕</span>
          </div>
        </div>
      );

    case "widget-pagination-loadmore":
      return (
        <div className="sf-wt-stage" style={{ padding: 10 }}>
          <div className="sf-wt-page-bar">
            <div style={{ display: "inline-flex", gap: 4 }}>
              <span className="sf-wt-var-pill is-active">⊞ 网格</span>
              <span className="sf-wt-var-pill">☰ 参数列表</span>
            </div>
            <div className="sf-wt-pager">
              <span>‹</span>
              <span className="is-active">1</span>
              <span>2</span>
              <span>3</span>
              <span>›</span>
            </div>
          </div>
        </div>
      );

    default:
      return null;
  }
}
