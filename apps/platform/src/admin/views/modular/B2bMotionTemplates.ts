import type { B2bComponentTemplateItem } from "./B2bComponentTemplates";

/**
 * B2B 独立站动效与微交互模板库（共 20 款）。
 * 严格区分 L1（纯 CSS 0KB 零依赖）与 L2（Motion LazyMotion 异步按需分包），
 * 并内置首屏 Hero 零隐藏、折叠线以下触发、reducedMotion="user" 与导出按需依赖裁剪规范。
 */
export const B2B_MOTION_TEMPLATES: readonly B2bComponentTemplateItem[] = [
  /* ════════════════════════════════════════════════════════════════
     分组 1：滚动入场动效（5 款 · Motion LazyMotion 按需懒加载）
     ════════════════════════════════════════════════════════════════ */
  {
    id: "motion-fade-up",
    category: "motion",
    subGroup: "滚动入场动效",
    name: "柔和淡入上移 (Fade Up)",
    englishName: "Viewport Fade-Up Reveal",
    badge: "Motion 懒加载",
    badgeColor: "blue",
    summary:
      "B2B 独立站最稳重克制的区块滚入动效：仅对首屏折叠线以下模块触发 22px 轻柔上浮 + 淡入，首屏 Hero 与 SSR 静态 HTML 保持 100% 立即展示，绝不影响 LCP 与爬虫抓取。",
    placement: "首屏以下的全部正文区块（严禁用于首屏 Hero）",
    bestFor: ["通用外贸制造站", "企业官网", "工业设备与工程方案页"],
    checklist: [
      "仅操作 `opacity` 与 `y` 合成层属性，零布局重排（CLS = 0）",
      "使用 `motion/react-m` + 异步 `<LazyMotion features={() => import('./motion-features')}>` 按需加载",
      "仅在客户端检测到位于折叠线以下时激活，单次触发 `viewport={{ once: true }}`",
      "自动包裹 `<MotionConfig reducedMotion=\"user\">`，尊重系统减弱动效设置",
    ],
    implementationNotes:
      "对应 `presentation.motion.enter = \"fade-up\"`；未启用该字段的站点导出零 `motion` 依赖。",
    sampleConfig: {
      designTokens: { motionProfile: "editorial" },
      presentation: {
        motion: { enter: "fade-up", duration: "base" },
      },
      loadingStrategy: "lazy-motion-async-chunk",
    },
  },
  {
    id: "motion-stagger-grid",
    category: "motion",
    subGroup: "滚动入场动效",
    name: "产品与优势卡片错峰瀑布入场 (Stagger Grid)",
    englishName: "Staggered Bento / Product Card Reveal",
    badge: "Motion 懒加载",
    badgeColor: "blue",
    summary:
      "多列产品卡、核心优势卡或认证卡按 60–80ms 微弱错峰依次浮现，赋予页面精密的工业节律感，同时将总完成时长严格收敛在 600ms 内，绝不拖慢买家扫读速度。",
    placement: "产品展示网格 / 核心优势 3–4 栏 / 行业应用卡片区",
    bestFor: ["多产品线展示页", "核心制造优势矩阵", "Bento 亮点网格"],
    checklist: [
      "单卡间隔控制在 0.06–0.08s，最多错峰前 6 张，避免长列表末尾等待过久",
      "使用 `cubic-bezier(0.22, 1, 0.36, 1)` 快出慢收曲线，显得利落高级",
      "仅作用于折叠线以下区块，进入视口后只播放一次",
    ],
    implementationNotes: "对应 `presentation.motion.enter = \"stagger-grid\"`。",
    sampleConfig: {
      presentation: {
        motion: { enter: "stagger-grid", duration: "base" },
      },
      staggerMs: 70,
      loadingStrategy: "lazy-motion-async-chunk",
    },
  },
  {
    id: "motion-clip-reveal",
    category: "motion",
    subGroup: "滚动入场动效",
    name: "工厂实景 / 品牌画册蒙版揭幕 (Clip Reveal)",
    englishName: "Editorial Clip-Path Curtain Reveal",
    badge: "Motion 懒加载",
    badgeColor: "purple",
    summary:
      "以杂志画册级 `clip-path: inset()` 线性裁切方式优雅揭开工厂实景大图或服饰/家居棚拍大片，比单纯透明度渐变更具高级品牌辨识度。",
    placement: "产线实景画廊 / 品牌故事叙事区 / 标杆案例大图",
    bestFor: ["出海自主品牌", "服饰/家居 ODM 画册站", "高端医疗与光学设备"],
    checklist: [
      "使用 GPU 加速的 `clip-path: inset(0 0 14% 0)` → `inset(0 0 0% 0)`",
      "焦点边框绘制在未裁切的父级容器上，防止 `clip-path` 截断键盘焦点环",
      "禁止用于首屏 Hero 主图，防止拖慢 LCP 首帧绘制",
    ],
    implementationNotes: "对应 `presentation.motion.enter = \"clip-reveal\"`。",
    sampleConfig: {
      presentation: {
        motion: { enter: "clip-reveal", duration: "slow" },
      },
      loadingStrategy: "lazy-motion-async-chunk",
    },
  },
  {
    id: "motion-scale-in",
    category: "motion",
    subGroup: "滚动入场动效",
    name: "技术参数与指标卡微缩放浮现 (Scale In)",
    englishName: "Subtle Scale-In Engineering Card",
    badge: "Motion 懒加载",
    badgeColor: "cyan",
    summary:
      "从 `scale: 0.96` 轻柔落定至 `1.0` 配合透明度显现，微幅克制无弹跳夸张感，最契合技术参数卡片、资质证书墙与数据面板的严谨工程气质。",
    placement: "规格参数区 / 工厂产能数字卡 / 资质证书区",
    bestFor: ["精密仪器与传感器", "工业自动化", "企业级 B2B SaaS"],
    checklist: [
      "缩放幅度严控在 0.95–1.0 之间，避免夸张弹性破坏 B2B 专业可信度",
      "配合 `transform-origin: center` 防止文字渲染抖动",
    ],
    implementationNotes: "对应 `presentation.motion.enter = \"scale-in\"`。",
    sampleConfig: {
      presentation: {
        motion: { enter: "scale-in", duration: "fast" },
      },
      loadingStrategy: "lazy-motion-async-chunk",
    },
  },
  {
    id: "motion-slide-split",
    category: "motion",
    subGroup: "滚动入场动效",
    name: "图文分栏左右交汇入场 (Slide Split)",
    englishName: "Directional Split-Column Entrance",
    badge: "Motion 懒加载",
    badgeColor: "geekblue",
    summary:
      "用于左文右图或右文左图的制造故事/工艺解析区：文案侧与实拍图侧沿水平方向轻推 28px 汇聚定格，自然引导视线在文字与产品图之间建立关联。",
    placement: "品牌工艺叙事块 / 双栏 OEM 能力介绍",
    bestFor: ["OEM/ODM 制造流程页", "核心设备结构拆解双栏"],
    checklist: [
      "外层容器设置 `overflow-x: clip`，防止水平位移动画在移动端撑出横向滚动条",
      "水平偏移量限制 ≤ 28px，保持端庄沉稳",
    ],
    implementationNotes: "对应 `presentation.motion.enter = \"slide-left\" | \"slide-right\"`。",
    sampleConfig: {
      presentation: {
        motion: { enter: "slide-left", duration: "base" },
      },
      overflowGuard: "clip",
      loadingStrategy: "lazy-motion-async-chunk",
    },
  },

  /* ════════════════════════════════════════════════════════════════
     分组 2：悬停微交互（5 款 · 纯 CSS 0 KB JS 零依赖）
     ════════════════════════════════════════════════════════════════ */
  {
    id: "motion-hover-lift",
    category: "motion",
    subGroup: "悬停微交互",
    name: "产品卡片轻盈上浮 + 柔和投影 (Card Lift)",
    englishName: "GPU Card Hover Elevation",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "鼠标移入产品卡、分类卡或案例卡时，卡片在 160ms 内平滑上浮 4px 并点亮柔和投影，即时传达「可点击查看规格」的物理反馈，零 JS 依赖。",
    placement: "产品网格 / 分类矩阵 / 案例与文章卡片",
    bestFor: ["全部 B2B 独立站", "高密度产品目录"],
    checklist: [
      "100% 纯 CSS 驱动，通过 `data-motion-hover=\"lift\"` 直接生效",
      "仅过渡 `transform`、`box-shadow` 与 `border-color`，零重排开销",
      "自动包在 `@media (prefers-reduced-motion: no-preference)` 内",
    ],
    implementationNotes: "前台 `storefront.css` 已原生内置，零额外体积。",
    sampleConfig: {
      presentation: { motion: { hover: "lift" } },
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-hover-border-glow",
    category: "motion",
    subGroup: "悬停微交互",
    name: "工业参数卡高精度边框点亮 (Border Glow)",
    englishName: "Precision Border Accent Glow",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "面向硬核工业与 SaaS 站点：不移动卡片位置，悬停时仅精准点亮 1px 品牌主色描边与柔和微光晕，极其克制冷静，适合直角极简工业风。",
    placement: "直角工业产品卡 / 技术方案卡 / 参数对比表",
    bestFor: ["阀门/机电/仪器等工业制造站", "技术型 SaaS 平台"],
    checklist: [
      "零位移变化，鼠标移动过程中页面视觉纹丝不动，极其专业",
      "颜色自动读取主题 CSS 变量 `var(--sf-primary)` 保持整站色板统一",
    ],
    implementationNotes: "前台 `storefront.css` 已原生内置 `data-motion-hover=\"border-glow\"`。",
    sampleConfig: {
      presentation: { motion: { hover: "border-glow" } },
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-hover-image-zoom",
    category: "motion",
    subGroup: "悬停微交互",
    name: "产品实拍 / 工厂画册平滑慢放大 (Image Zoom)",
    englishName: "Contained Media Slow Zoom",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "画框外框保持固定不动，悬停时内部高清产品图或车间实拍以 520ms 缓慢放大至 `scale(1.04)`，强化工艺细节质感且绝不破坏网格对齐。",
    placement: "产品目录图框 / 工厂实景画廊 / 品牌画册",
    bestFor: ["服饰/面料 ODM", "机械与外观工艺展示", "案例大图卡片"],
    checklist: [
      "媒体容器必须设置 `overflow: hidden`，确保放大不溢出圆角或边框",
      "倍率严控在 1.03–1.05，避免放大过度造成像素模糊",
    ],
    implementationNotes: "前台 `storefront.css` 已原生内置 `data-motion-hover=\"image-zoom\"`。",
    sampleConfig: {
      presentation: { motion: { hover: "image-zoom" } },
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-hover-cta-arrow",
    category: "motion",
    subGroup: "悬停微交互",
    name: "询盘 CTA 按钮箭头顺滑推进 (CTA Arrow Slide)",
    englishName: "Directional CTA Arrow Nudge",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "悬停在「获取工程报价 →」「查看规格书 →」等行动按钮上时，右侧箭头顺滑右移 4px，强化前进与转化心理暗示，微小却极其提质感。",
    placement: "首屏主按钮 / 卡片底部链接 / 页脚转化横幅",
    bestFor: ["所有强转化导向的 B2B 独立站"],
    checklist: [
      "箭头符号添加 `aria-hidden=\"true\"`，避免屏幕阅读器朗读多余符号",
      "悬停态同步保持文本对比度 ≥ 4.5:1",
    ],
    implementationNotes: "前台 `storefront.css` 已原生内置 `data-motion-hover=\"cta-arrow\"`。",
    sampleConfig: {
      presentation: { motion: { hover: "cta-arrow" } },
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-hover-cert-tilt",
    category: "motion",
    subGroup: "悬停微交互",
    name: "认证徽章 / 客户 Logo 灰度还原点亮",
    englishName: "Monochrome-to-Color Trust Reveal",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "默认以低饱和度高级灰克制排列合作品牌与 ISO/CE 认证，避免五颜六色破坏视觉秩序；当买家鼠标移至具体徽章时平滑还原色彩并轻抬 2px。",
    placement: "合作客户墙 / 国际合规认证条",
    bestFor: ["多认证大厂", "拥有知名终端客户/供应链伙伴的站点"],
    checklist: [
      "使用 `filter: grayscale(1)` 与 `opacity` 平滑过渡，零 JS 成本",
      "触屏设备默认保持清晰可读对比度，不依赖悬停才能辨认",
    ],
    implementationNotes: "纯 CSS 过渡实现，非常适合搭配客户 Logo 墙和认证带。",
    sampleConfig: {
      cssClass: "sf-trust-reveal",
      defaultGrayscale: true,
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },

  /* ════════════════════════════════════════════════════════════════
     分组 3：持续氛围与状态动效（5 款 · 纯 CSS 主力 + 数字计数懒加载）
     ════════════════════════════════════════════════════════════════ */
  {
    id: "motion-loop-marquee",
    category: "motion",
    subGroup: "持续氛围与状态",
    name: "合作客户 Logo 双轨无缝跑马灯 (Marquee)",
    englishName: "Pause-on-Hover Infinite Logo Marquee",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "双份轨道纯 CSS `translateX(-50%)` 匀速无缝滚动，两侧配 `mask-image` 柔边渐隐；悬停或聚焦立即暂停（满足 WCAG 2.2.2 暂停规范），减弱动效时降级为静态网格。",
    placement: "首屏正下方 / 品牌背书带",
    bestFor: ["外贸大厂合作客户墙", "全球认证与物流伙伴带"],
    checklist: [
      "必须支持 `:hover` 与 `:focus-within` 暂停，并提供可见暂停控制",
      "复制轨道打上 `aria-hidden=\"true\"`，防止屏幕阅读器重复朗读两遍",
      "仅使用 `transform: translateX()`，全程 GPU 60fps 零主线程占用",
    ],
    implementationNotes: "纯 CSS 驱动，零 JS 定时器，不阻塞页面主线程。",
    sampleConfig: {
      presentation: { motion: { loop: "marquee" } },
      pauseOnHover: true,
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-loop-orb-pulse",
    category: "motion",
    subGroup: "持续氛围与状态",
    name: "悬浮咨询球温和呼吸脉冲光环 (Orb Pulse)",
    englishName: "Consultation Orb Breathing Halo",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "为右下角悬浮咨询球或核心 WhatsApp 按钮叠加每 2.4 秒一次的柔和外扩光环，既能在长页面浏览时自然提醒「随时可咨询」，又绝不高频闪烁令人烦躁。",
    placement: "悬浮咨询球 / 快捷客服主按钮",
    bestFor: ["外贸 B2B 询盘转化浮球"],
    checklist: [
      "周期 ≥ 2 秒且柔和透明扩散，严格低于 WCAG 2.3.1 三次闪烁安全红线",
      "用户悬停或展开咨询菜单后自动停止呼吸脉冲",
      "在 `prefers-reduced-motion: reduce` 下自动保持静态清晰",
    ],
    implementationNotes: "对应 `data-motion-loop=\"pulse\"`，零 JS 体积。",
    sampleConfig: {
      presentation: { motion: { loop: "pulse" } },
      cycleSeconds: 2.4,
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-loop-online-ping",
    category: "motion",
    subGroup: "持续氛围与状态",
    name: "工厂在线状态绿点心跳指示灯 (Live Ping)",
    englishName: "Factory Live Online Status Ping",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "贴合顶部通告栏「Factory Online (GMT+8)」或业务员名片旁的 8px 绿色呼吸信号点，传递「此刻有真人工程师在岗、发询盘很快会回」的即时安全感。",
    placement: "顶部联系通栏 / 外贸经理名片 / AI 对话球顶栏",
    bestFor: ["跨时区外贸站", "高响应时效承诺页"],
    checklist: [
      "必须搭配清晰文字（如 Online · 2h Reply），不单靠绿点传递状态",
      "零 JS，纯 CSS `::after` 伪元素缩放扩散实现",
    ],
    implementationNotes: "可与全球时区对照组件联动，非办公时段自动切为静态蓝/琥珀态。",
    sampleConfig: {
      cssClass: "sf-live-ping",
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-loop-cta-sheen",
    category: "motion",
    subGroup: "持续氛围与状态",
    name: "主询盘 CTA 按钮极细高光扫过 (CTA Sheen)",
    englishName: "Subtle Specular CTA Sheen",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "每 3.6 秒有一道半透明斜向微光轻轻掠过唯一主按钮（如「获取工程报价」），在克制干净的企业页面中悄然把视线拉向唯一转化出口。",
    placement: "页脚转化带主按钮 / 落地页核心主 CTA（全页最多 1 处）",
    bestFor: ["SEM 广告落地页", "高转化询盘转化带"],
    checklist: [
      "全页严格只给 1 个主 CTA 开启，切忌全站所有按钮同时扫光变成廉价网页",
      "悬停时暂停扫光保持稳定点击感",
    ],
    implementationNotes: "前台 `storefront.css` 已原生内置 `data-motion-loop=\"shimmer\"`。",
    sampleConfig: {
      presentation: { motion: { loop: "shimmer" } },
      maxPerPage: 1,
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-loop-metric-count",
    category: "motion",
    subGroup: "持续氛围与状态",
    name: "工厂产能与出口规模数字视口递增 (Count Up)",
    englishName: "Viewport Tabular Metric Counter",
    badge: "Motion 懒加载",
    badgeColor: "blue",
    summary:
      "当「18+ 年制造经验 / 30,000㎡ 厂房 / 65+ 出口国 / 99.8% 良率」滚入视口时，在 900ms 内平滑递增至核验真实数值；SSR 首屏直接输出真实终值，零 SEO 缺失。",
    placement: "全球出口网络与产能数字带 / 关于我们实力指标区",
    bestFor: ["源头制造实力大厂", "集团出海官网"],
    checklist: [
      "强制设置 `font-variant-numeric: tabular-nums` 防止数字滚动时宽度左右跳动",
      "SSR HTML 必须直接渲染最终核验数字（如 `30,000`），绝不渲染 `0` 误导搜索引擎",
      "仅滚入视口播放一次，开启减弱动效时直接显示终值",
    ],
    implementationNotes: "通过按需懒加载 Client Island 实现，数字严格读取核验档案。",
    sampleConfig: {
      widget: "MetricCountUpIsland",
      durationMs: 900,
      ssrFinalValue: true,
      tabularNums: true,
      loadingStrategy: "lazy-motion-async-chunk",
    },
  },

  /* ════════════════════════════════════════════════════════════════
     分组 4：滚动联动与浮层过渡（5 款 · 原生 CSS & Motion 按需懒加载）
     ════════════════════════════════════════════════════════════════ */
  {
    id: "motion-scroll-progress",
    category: "motion",
    subGroup: "滚动联动与浮层过渡",
    name: "顶部 3px 滚动阅读进度条 (Scroll Progress)",
    englishName: "CSS Scroll-Driven Reading Progress",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "利用现代原生 CSS Scroll-Driven Animations（`animation-timeline: scroll()`）驱动顶部 3px 品牌色进度线，全程在浏览器合成线程执行，零 `scroll` JS 监听、零掉帧。",
    placement: "吸顶导航栏正下方（产品长详情页 / 技术文章页）",
    bestFor: ["长规格产品详情页", "深度 SEO/GEO 选型指南与博客"],
    checklist: [
      "优先使用 `@supports (animation-timeline: scroll())` 纯 CSS `scaleX(0→1)` 驱动",
      "不支持的旧浏览器静默优雅降级隐藏，不引入多余 polyfill 负担",
    ],
    implementationNotes: "零主线程滚动回调，完全不影响页面 INP 响应度。",
    sampleConfig: {
      cssFeature: "animation-timeline: scroll()",
      transformOrigin: "left center",
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-header-shrink",
    category: "motion",
    subGroup: "滚动联动与浮层过渡",
    name: "吸顶导航栏滚动收缩 + 毛玻璃切换",
    englishName: "Scroll-Linked Compact Sticky Header",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "页面向下滚动后，顶部深色联系通栏平滑收起，主导航栏由 76px 收缩至紧凑 60px 并激活半透明毛玻璃背景与底阴影，为下方产品参数表释放宝贵阅读空间。",
    placement: "全站顶部 Sticky 导航栏",
    bestFor: ["双层工业导航栏", "全幅大图首屏站点"],
    checklist: [
      "使用轻量 `IntersectionObserver` 哨兵切换单类名或原生 CSS 滚动时间线，绝不监听高频 `window.onscroll`",
      "收缩过渡时间控制在 200ms 内，避免视觉滞后感",
    ],
    implementationNotes: "提升中长页面的有效首屏内容占比。",
    sampleConfig: {
      headerBehavior: "compact-on-scroll",
      backdropBlurPx: 12,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-tab-indicator",
    category: "motion",
    subGroup: "滚动联动与浮层过渡",
    name: "品类切屏 Tab 弹簧滑块指示条 (Shared Layout)",
    englishName: "Motion Shared-Element Tab Pill",
    badge: "Motion 懒加载",
    badgeColor: "blue",
    summary:
      "切换「压力传感 / 液压阀件 / 流量仪表 / 电控系统」产品分类 Tab 时，高亮背景胶囊沿着轨道丝滑弹性滑动至目标项，赋予 B2B 选型台媲美顶级 SaaS 的细腻手感。",
    placement: "交互分类切屏首屏 / 产品详情页规格 Tab / 筛选栏",
    bestFor: ["多产品线选型中心", "技术参数多页签切换"],
    checklist: [
      "仅在挂载 Tab 组件的页面按需懒加载 Motion，通过 `layoutId` 共享滑块元素",
      "点击支持键盘左右方向键与 `role=\"tablist\"` 无障碍属性",
    ],
    implementationNotes: "可在右侧卡片直接点击不同分类 Tab 体验真实 Motion 滑块过渡。",
    sampleConfig: {
      component: "MotionTabIndicator",
      spring: { stiffness: 420, damping: 32 },
      loadingStrategy: "lazy-motion-async-chunk",
    },
  },
  {
    id: "motion-dialog-pop",
    category: "motion",
    subGroup: "滚动联动与浮层过渡",
    name: "询盘弹窗与抽屉原生丝滑入出场 (@starting-style)",
    englishName: "Native @starting-style Dialog & Drawer",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "使用现代原生 CSS `@starting-style` 与 `transition-behavior: allow-discrete`，让原生 `<dialog>` 询盘弹窗、询盘篮抽屉与视频灯箱零 JS 动画库即可实现平滑缩放淡入与淡出。",
    placement: "快捷询盘弹窗 / 询盘篮抽屉 / 视频验厂灯箱 / 地区选择弹窗",
    bestFor: ["全部 B2B 独立站浮层交互"],
    checklist: [
      "使用 `transition: opacity 0.2s ease-out, transform 0.2s ease-out, display 0.2s allow-discrete, overlay 0.2s allow-discrete`",
      "不支持 `@starting-style` 的旧浏览器自动退化为瞬时显示/关闭，零报错零兼容成本",
    ],
    implementationNotes: "现代 Web 平台原生能力，彻底替代重型 Modal 动画封装。",
    sampleConfig: {
      cssFeature: "@starting-style + allow-discrete",
      durationMs: 200,
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
  {
    id: "motion-accordion-smooth",
    category: "motion",
    subGroup: "滚动联动与浮层过渡",
    name: "B2B FAQ 手风琴丝滑展开折叠",
    englishName: "Smooth Grid-Row Accordion Transition",
    badge: "纯 CSS · 0KB",
    badgeColor: "green",
    summary:
      "解决传统原生 `<details>` 展开生硬跳变的问题：通过 CSS `interpolate-size: allow-keywords`（或 `grid-template-rows: 0fr → 1fr`）+ 箭头平滑旋转 180°，零 JS 实现丝滑问答展开。",
    placement: "产品 FAQ 手风琴 / 移动端抽屉二级分类菜单",
    bestFor: ["SEO/GEO 买家问答板块", "长规格折叠说明"],
    checklist: [
      "保留原生语义化 `<details>/<summary>` 结构，确保搜索引擎 100% 抓取折叠内容",
      "展开时间 ≤ 240ms，干脆利落不拖泥带水",
    ],
    implementationNotes: "兼顾 SEO 爬虫 100% 可读性与高端交互手感。",
    sampleConfig: {
      cssFeature: "grid-template-rows / interpolate-size",
      durationMs: 220,
      runtimeJsBytes: 0,
      loadingStrategy: "pure-css-zero-js",
    },
  },
];
