/**
 * @file 路线 B 独立站 B2B 高转化组件模板库与确定性选型引擎
 * @description 零 React / 零 Ant Design 纯 TypeScript 蒸馏版 B2B 模板库，
 * 将管理端模块化模板资产（首屏 Banner、导航栏与多语切换、高转化小组件、L1 零 JS 动效）
 * 桥接至 Agent Forge 规划（AGT-04）、工作区 DESIGN.md 与 Coding Agent 源码生成（AGT-05）全链路。
 */
import type { EnterpriseDossier, MediaProfile } from "@siteforge/contracts";
import { detectDossierIndustry, detectDossierSubVertical, normalizeSubVertical } from "./compile/shared";

/** B2B 首屏 Banner 模板标识（含 10 款核心高频形态与画册/探厂扩展形态）。 */
export type ForgeB2bBannerPatternId =
  | "industrial-spec"
  | "catalog-search"
  | "inline-rfq"
  | "tabbed-category"
  | "oem-dual-track"
  | "bento-showcase"
  | "editorial-fullbleed"
  | "split"
  | "carousel-fullbleed"
  | "carousel-thumbs"
  | "lookbook-editorial";

/** 单个 B2B 首屏 Banner 模板的架构与转化规范。 */
export interface ForgeB2bBannerPattern {
  id: ForgeB2bBannerPatternId;
  name: string;
  englishName: string;
  isCarousel?: boolean;
  defaultTone: "light" | "dark" | "brand";
  bestIndustries: readonly string[];
  conversionLogic: string;
  structureChecklist: readonly string[];
  copyFormula: string;
  pitfallNote: string;
  tailwindV4Hints: readonly string[];
}

/** B2B 页头导航与多语言切换形态标识。 */
export type ForgeB2bNavPatternId =
  | "utility-industrial"
  | "split-enterprise"
  | "clean-floating"
  | "centered-editorial";

/** 单个 B2B 页头导航模板规范。 */
export interface ForgeB2bNavPattern {
  id: ForgeB2bNavPatternId;
  name: string;
  englishName: string;
  bestIndustries: readonly string[];
  summary: string;
  structureChecklist: readonly string[];
  localeSwitcherSpec: string;
  mobileSpec: string;
  tailwindV4Hints: readonly string[];
}

/** B2B 高转化小组件标识。 */
export type ForgeB2bWidgetPatternId =
  | "widget-consult-orb"
  | "widget-rfq-basket"
  | "widget-quick-sku-search"
  | "widget-cert-badge-strip"
  | "widget-mobile-sticky-bar"
  | "widget-process-timeline";

/** 单个 B2B 高转化小组件的挂载目标、SSOT 与移动端护栏规范。 */
export interface ForgeB2bWidgetPattern {
  id: ForgeB2bWidgetPatternId;
  name: string;
  englishName: string;
  componentName: string;
  /** 指定在现有 sourceManifest 文件清单中的挂载位置，避免新增白名单外文件。 */
  mountTarget: string;
  conversionGoal: string;
  bestIndustries: readonly string[];
  structureChecklist: readonly string[];
  ssotGuardrail: string;
  mobileGuardrail: string;
  tailwindV4Hints: readonly string[];
}

/** L1 纯 CSS 0KB 动效策略标识。 */
export type ForgeB2bMotionPatternId =
  | "l1-industrial-crisp"
  | "l1-card-lift-reveal"
  | "l1-editorial-zoom"
  | "l1-cleanroom-calm";

/** L1 纯 CSS 零运行时 JS 动效预设规范。 */
export interface ForgeB2bMotionPattern {
  id: ForgeB2bMotionPatternId;
  name: string;
  englishName: string;
  tier: "L1-pure-css-0kb";
  runtimeJsBytes: 0;
  bestIndustries: readonly string[];
  hoverBehavior: string;
  belowFoldReveal: string;
  heroGuardrail: string;
  reducedMotionRule: string;
  cssHints: readonly string[];
}

/** 一次建站选出的完整 B2B 模板组合（首屏 + 页头 + 2–4 个小组件 + L1 动效）。 */
export interface ForgeB2bPatternSelection {
  banner: ForgeB2bBannerPattern;
  nav: ForgeB2bNavPattern;
  widgets: ForgeB2bWidgetPattern[];
  motion: ForgeB2bMotionPattern;
  rationale?: string[];
}

/** `selectForgeB2bPatterns` 可选输入参数。 */
export interface SelectForgeB2bPatternsOptions {
  mediaProfile?: MediaProfile;
  designBrief?: string;
  preferredBanner?: string;
  preferredWidgets?: string[];
  preferredNav?: string;
  preferredMotion?: string;
  /** 是否强制锁定首页第一块为交互式多图轮播图（默认 true，严格执行定死建站约束）。 */
  enforceHeroCarousel?: boolean;
}

/** 从用户 `designBrief` 中解析出的结构化 B2B 模板偏好。 */
export interface ParsedDesignBriefB2bHints {
  bannerId?: ForgeB2bBannerPatternId;
  widgetIds: ForgeB2bWidgetPatternId[];
  navId?: ForgeB2bNavPatternId;
}

/** 11 款 B2B 独立站核心首屏 Banner / Hero 模板目录（严格对齐 B2bComponentTemplates.ts）。 */
export const FORGE_B2B_BANNER_PATTERNS: readonly ForgeB2bBannerPattern[] = [
  {
    id: "industrial-spec",
    name: "工业规格 / 参数总览型",
    englishName: "Spec-First Engineering Banner",
    defaultTone: "light",
    bestIndustries: ["精密传感器", "工业阀门/流体", "工业元器件", "测试仪器与光学计量"],
    conversionLogic:
      "采购工程师反感空洞口号；左侧讲清品类与适配工况，右侧直接呈现基于 dossier 核验的工程指标卡（精度/公差/标准/认证）与清晰整机产品图，首屏即建立技术权威。",
    structureChecklist: [
      "左侧极简 4 要素：大写技术眉标 + 2 行紧凑 H1 + 1–2 行工况定位 + 主行动 CTA（获取工程报价/规格书）",
      "右侧结构化工程指标卡 + 完整防裁切产品舞台（object-fit: contain; padding: 12px）",
      "底部紧贴无框 4 列细竖线分隔等宽大数字条（tabular-nums），严禁套白底圆角盒子",
      "所有参数与标准代码 100% 源自 src/lib/dossier.ts，绝不虚构公差或认证编号",
    ],
    copyFormula: "【精密部件/技术品类】+【可核验公差/认证门槛】+【工程选型/规格书主 CTA】",
    pitfallNote: "严禁编造 dossier 未出现的测量精度、认证号或交期承诺；单体工业设备图切忌用 object-fit: cover 裁切表头或探杆。",
    tailwindV4Hints: [
      "grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-brand-surface border-b border-brand-border",
      "Left col: lg:col-span-6 space-y-5; Right spec panel + contain stage: lg:col-span-6 bg-brand-canvas p-5",
      "Metrics bar: grid grid-cols-2 lg:grid-cols-4 divide-x divide-brand-border tabular-nums",
    ],
  },
  {
    id: "catalog-search",
    name: "SKU / 参数直搜型",
    englishName: "Search-First Utility Hero",
    defaultTone: "light",
    bestIndustries: ["电子元器件", "紧固件/五金分销", "多 SKU 工业目录", "汽配/液压备件"],
    conversionLogic:
      "面向多料号采购商与工程师，首屏核心区直接提供即时型号/参数搜索框与高频分类快捷标签，1 秒定位目标 SKU 或规格文档，显著降低目录站跳出率。",
    structureChecklist: [
      "上方精炼标注真实品类覆盖与核验合规标准（严禁虚构不存在的 SKU 总量）",
      "首屏核心交互直搜栏支持按 SKU 型号、产品名、分类与关键参数即时过滤并直达产品详情页",
      "搜索框下方紧接基于 dossier.categories 动态生成的分类快捷入口标签",
      "无匹配结果时提供直达定制询盘（/${locale}/contact）的转化兜底链接",
    ],
    copyFormula: "【多系列产品矩阵定位】+【首屏 SKU/参数直搜框】+【高频真实分类直达胶囊】",
    pitfallNote: "搜索结果必须 100% 绑定 dossier.products 真实数据，切忌硬编码假 SKU 联想词或虚构当日发运承诺。",
    tailwindV4Hints: [
      "bg-brand-canvas border-b border-brand-border py-12 lg:py-16",
      "Search shell: max-w-3xl mx-auto flex flex-col sm:flex-row gap-2 bg-brand-surface border border-brand-border p-2",
      "Category chips: flex flex-wrap gap-2 justify-center mt-5",
    ],
  },
  {
    id: "inline-rfq",
    name: "首屏嵌入式快速询价型",
    englishName: "Inline RFQ / Quick Quote Hero",
    defaultTone: "light",
    bestIndustries: ["CNC 精密机加工", "PCB / 钣金定制", "模具注塑与包材 OEM", "按图定制工厂"],
    conversionLogic:
      "将首屏从静态展示升级为即时转化工作台：左侧用真实制造工艺、认证与检测能力建立信任，右侧直接嵌入轻量 InquiryForm（支持图纸附件与分流），少一次跳转。",
    structureChecklist: [
      "左侧聚焦按图定制/制造能力定位 + 3 条基于 dossier 的真实能力要点（绝不虚构回复时限）",
      "右侧高亮描边容器直接复用 src/components/InquiryForm.tsx（仅必填 fullName/email/requirements），文件上传采用自定义多语触发按钮（严禁原生 <input type=\"file\"> 在 /en/ 泄露中文「选择文件」）",
      "页头 CTA、Hero 主 CTA 与嵌入式表单提交按钮必须使用差异化行动文案，严禁首屏重复同一短语 3 次",
      "支持可选 CAD/PDF 图纸附件上传与 requestType 分流，保留空蜜罐 company_website_fax",
      "移动端 375px 自动转为紧凑单列并收紧内边距，确保 H1 与主行动按钮位于 812px 首折内、触控区 >= 44px 且零横向溢出",
    ],
    copyFormula: "【按图定制/制造定位】+【3 条可核验工艺与质检事实】∥【右侧即刻嵌入轻量询盘卡】",
    pitfallNote: "严禁在首屏表单或提示语中编造“24h 回复 / 2h 报价”等档案未核验的回复 SLA，提交后仅确认已收到询盘。",
    tailwindV4Hints: [
      "grid grid-cols-1 lg:grid-cols-12 gap-8 items-start py-10 lg:py-14 bg-brand-canvas",
      "Left proof column: lg:col-span-7 space-y-5; Right RFQ card: lg:col-span-5 bg-brand-surface border border-brand-border p-6",
    ],
  },
  {
    id: "tabbed-category",
    name: "交互分类切屏型",
    englishName: "Dynamic Category Switcher Hero",
    defaultTone: "light",
    bestIndustries: ["工业流体/气动", "仪器仪表集团", "电气开关/配电", "多产品线制造厂"],
    conversionLogic:
      "左侧浓缩品牌制造定位与主行动 CTA，右侧嵌入交互式分类切换橱窗，点击真实分类标签即可原地预览该系列主打产品图、核心规格与直达链接。",
    structureChecklist: [
      "左侧 2 行清晰 H1 + 简短价值主张 + 主次双 CTA（查看全量目录 / 获取工程报价）",
      "右侧顶部 3–5 个基于 dossier.categories 动态生成的分类切换按钮（aria-selected + 键盘可达）",
      "切换面板展示该分类代表产品实拍图（object-fit: contain; padding: 12px）、2 行关键规格与分类入口链接",
      "交互切换逻辑内置于 ProductShowcaseTabs.tsx 或 page.tsx 轻量客户端组件，不新增白名单外文件",
    ],
    copyFormula: "【综合多产品线制造定位】∥【右侧交互式真实品类快切橱窗】",
    pitfallNote: "品类 Tab 严控 3–5 项避免换行堆叠，禁止虚构库存现货数量或未核验交期标签。",
    tailwindV4Hints: [
      "grid grid-cols-1 lg:grid-cols-12 gap-8 items-center py-12 bg-brand-surface",
      "Tab rail: flex flex-wrap gap-2 border-b border-brand-border pb-3; Panel: bg-brand-canvas p-5 border border-brand-border",
    ],
  },
  {
    id: "oem-dual-track",
    name: "OEM / ODM 双轨分流型",
    englishName: "Wholesale + Custom Dual-Path Hero",
    defaultTone: "light",
    bestIndustries: ["消费电子 OEM", "服装/箱包 ODM", "工贸一体源头工厂", "智能硬件与五金制造"],
    conversionLogic:
      "精准承接「标准品批量采购」与「OEM/ODM 深度定制」两类外贸买手：首屏顶部确立工厂制造资质，下方左右双轨分流卡清晰指引各自目标页面与询盘意图。",
    structureChecklist: [
      "顶部紧凑眉标 + 2 行 H1 明确源头制造身份与实有合规认证",
      "左轨卡「标准系列 / 批量供货」链接至核心分类页或样品通道（?intent=sample）",
      "右轨卡「OEM / ODM 定制开发」链接至定制频道页或图纸报价通道（?intent=quote）",
      "卡片内仅展示 dossier 中可核验的能力与参数，缺失 MOQ/打样周期时不硬编占位数字",
    ],
    copyFormula: "【源头工厂核验定位】+【标准系列供货通道 ∥ OEM/ODM 定制通道】",
    pitfallNote: "双通道卡片严禁编造虚假 MOQ、打样天数或价格区间，所有能力事实须可溯源至 dossier.json。",
    tailwindV4Hints: [
      "py-12 lg:py-16 bg-brand-canvas space-y-8",
      "Dual track cards: grid grid-cols-1 md:grid-cols-2 gap-6; each card bg-brand-surface border border-brand-border p-6",
    ],
  },
  {
    id: "bento-showcase",
    name: "Bento 拼盘网格首屏",
    englishName: "Bento Showcase Grid",
    defaultTone: "light",
    bestIndustries: ["新能源储能/光伏", "智能硬件/机器人", "现代化多产线工厂", "B2B 解决方案商"],
    conversionLogic:
      "将主价值主张卡与产品实拍、工厂实景及深色核验指标强调卡组合成模块化 Bento 网格，满足采购、工程与管理多角色决策者的并行扫描需求。",
    structureChecklist: [
      "左侧主卡承载眉标、2 行 H1、核心简介与高对比主行动 CTA",
      "右侧 2×2 错落网格呈现：1 张主力产品图（contain 防裁切）、1 张实景/产线图（cover）与 1 枚深色主题色核验指标卡",
      "深色指标卡确保白字高对比度（>= 4.5:1）并使用 tabular-nums 排版",
      "375px 移动端优雅折叠为单列阅读流，核心 CTA 稳居首屏折叠线内",
    ],
    copyFormula: "【主卡核心定位 + 主 CTA】+【右侧三维实证：产品实拍 + 厂景实拍 + 核验指标卡】",
    pitfallNote: "右侧网格严控 3–4 枚证据块，避免塞满文字变成拥挤卡片墙。",
    tailwindV4Hints: [
      "grid grid-cols-1 lg:grid-cols-12 gap-4 py-10 bg-brand-canvas",
      "Hero primary card: lg:col-span-6 bg-brand-surface border border-brand-border p-8 flex flex-col justify-between",
      "Right bento stack: lg:col-span-6 grid grid-cols-2 gap-4",
    ],
  },
  {
    id: "editorial-fullbleed",
    name: "全幅暗底沉浸通栏",
    englishName: "Full-Bleed Cinematic Overlay",
    defaultTone: "dark",
    bestIndustries: ["重型装备/大厂官网", "出海品牌服饰画册", "自动化产线", "高端制造 OEM"],
    conversionLogic:
      "以高质感工厂产线或品牌实拍大片铺满首屏并叠加定向渐变遮罩（左深右透），第一秒建立规模感与头部品牌气场，右侧保留 55% 以上清晰画面。",
    structureChecklist: [
      "高分辨率真实场景主图（heroMedia）采用 object-fit: cover + 左侧定向深色渐变遮罩（文字对比度 >= 4.5:1）",
      "Hero 内极简 4 要素：细竖线眉标 + 2 行大字 H1 + 1–2 行副标题 + 1 个克制高对比主 CTA",
      "底部无缝紧贴无框 4 列细竖线大数字条（tabular-nums），呈现档案实有指标",
      "首屏主图立即渲染（严禁 opacity: 0 动画延迟），保障 LCP 与移动端首折表现",
    ],
    copyFormula: "【规模与工艺权威宣言】+【清晰实拍视觉留白】+【底部 4 栏核验指标条】",
    pitfallNote: "切勿用均匀全屏重黑遮罩压暗整张主图，也不得将 PDF 说明书白底整页图用作全幅 Hero 背景。",
    tailwindV4Hints: [
      "relative min-h-128 lg:min-h-144 overflow-hidden bg-brand-primary text-white flex items-center",
      "Background img: absolute inset-0 w-full h-full object-cover; Directional scrim overlay + left max-w-2xl z-10",
    ],
  },
  {
    id: "split",
    name: "左右分栏（左文右图 55/45）",
    englishName: "Two-Column Split Hero",
    defaultTone: "light",
    bestIndustries: ["医疗器械/洁净室", "工业标准设备", "精密科技企业", "通用 B2B 制造商"],
    conversionLogic:
      "契合 F 型阅读习惯与高白洁净/临床信任审美：左侧 3 秒讲清品类、核验资质与主次双 CTA，右侧完整呈现真实设备或洁净产线实拍图，无重黑压抑感。",
    structureChecklist: [
      "左栏 55%：合规/品类眉标 + 2 行清晰 H1 + 1–2 行价值摘要 + 主次双行动按钮（>= 44px 触控高度）",
      "右栏 45%：清晰实拍主图容器（单体设备用 object-fit: contain; padding: 12px，宽幅厂景用 object-fit: cover）",
      "下方紧接无框 4 列细竖线分隔实有能力指标条或合规认证带",
      "无冗余漂浮装饰徽章遮挡产品主体细节",
    ],
    copyFormula: "【合规/品类定位】+【核心产品矩阵与交付价值】+【清晰实拍主视觉】",
    pitfallNote: "禁止右侧使用外部图库摆拍图；移动端 375px 下控制右图高度（max-height: 240px），避免把主 CTA 顶出首折。",
    tailwindV4Hints: [
      "grid grid-cols-1 lg:grid-cols-12 gap-10 items-center py-12 lg:py-16 bg-brand-surface",
      "Copy col: lg:col-span-6 space-y-5; Media col: lg:col-span-6 bg-brand-canvas border border-brand-border overflow-hidden",
    ],
  },
  {
    id: "carousel-fullbleed",
    name: "全屏多图轮播 Banner",
    englishName: "Full-Width Hero Carousel",
    isCarousel: true,
    defaultTone: "dark",
    bestIndustries: ["多产线外贸大厂", "阀门/泵业/五金集团", "参展制造企业", "综合设备商"],
    conversionLogic:
      "首页第一块固定为交互式多图轮播图：第 1 帧主打核心制造定位，第 2–3 帧切换拳头产品线与工厂实景/品控实力，通过清晰左右切换与分页指示展示多维度实力而不拉长页面高度。",
    structureChecklist: [
      "必须作为首页 <main> 内第 1 个 <section data-sf-section=\"hero-carousel\" aria-roledescription=\"carousel\" data-sf-carousel=\"hero\">，由 src/components/ProductShowcaseTabs.tsx 具名导出客户端组件 HeroCarousel（严禁新增白名单外文件）",
      "固定 2–3 帧（每帧标 data-sf-slide=\"0|1|2\" 与 data-sf-slide-active=\"true|false\"），每帧严格使用不同实拍素材（绝不跨帧重复同一张图；厂景不足 2 张时第 2 帧用结构化工程规格展板）",
      "首帧（index 0）立即静态可见（严禁首屏 opacity: 0），暗底定向遮罩确保白字对比度 >= 4.5:1，375px 移动端首折内主 CTA 完整可见",
      "提供真实可点击的上一帧/下一帧按钮与分页圆点/指示按钮（触控区 >= 44×44px），支持键盘左右键、悬停/聚焦暂停与 prefers-reduced-motion 自动停止轮播",
    ],
    copyFormula: "帧 1【企业总定位与主 CTA】→ 帧 2【核心产品系列直达】→ 帧 3【制造实力/品控实景】",
    pitfallNote: "自动轮播间隔须 >= 6000ms，严禁降级为单帧静态 Hero 或跨帧重复用图，严禁在首页轮播图内叠加重复询盘表单。",
    tailwindV4Hints: [
      "relative min-h-128 lg:min-h-144 bg-brand-primary text-white overflow-hidden",
      "Controls: flex items-center gap-3 mt-6; prev/next buttons min-w-11 min-h-11 border border-white/40",
    ],
  },
  {
    id: "carousel-thumbs",
    name: "缩略图导航轮播 Banner",
    englishName: "Thumbnail Rail Hero Slider",
    isCarousel: true,
    defaultTone: "dark",
    bestIndustries: ["多系列工业机械", "激光/CNC 成套装备", "新能源储能矩阵", "建材与工程设备"],
    conversionLogic:
      "首页第一块固定为交互式多图轮播图，在全幅主舞台底部设置 2–3 枚带真实系列/主题标题的缩略导轨卡，消除传统圆点轮播盲点，让采购商一键切换并直达核心产品线与工艺页。",
    structureChecklist: [
      "必须作为首页 <main> 内第 1 个 <section data-sf-section=\"hero-carousel\" aria-roledescription=\"carousel\" data-sf-carousel=\"hero\">，由 src/components/ProductShowcaseTabs.tsx 具名导出客户端组件 HeroCarousel（严禁新增白名单外文件）",
      "2–3 帧主舞台（每帧标 data-sf-slide=\"0|1|2\" 与 data-sf-slide-active=\"true|false\"）严格使用互不重复的实拍素材（绝不跨帧重复同一张图），文字区高对比定向渐变护航且首帧 opacity: 1 立即呈现",
      "底部横向 2–3 枚可点击导轨按钮（标注 01 / 02 / 03 + 真实主题/系列名，高亮当前激活帧）配上一帧/下一帧按钮（>= 44×44px），移动端 375px 自动转为紧凑按钮不溢出",
      "支持键盘左右切换、悬停/聚焦暂停，遵循 prefers-reduced-motion 关闭自动切换，严禁在轮播内堆砌重复大表单",
    ],
    copyFormula: "主舞台【当前帧定位 + 差异化 CTA】+ 底部导轨【01 品牌总览 | 02 核心系列 | 03 制造品控】",
    pitfallNote: "底部导轨严格控制在 2–3 项真实主题/系列，严禁出现截断乱码、无图空占位或跨帧重复用图。",
    tailwindV4Hints: [
      "relative bg-brand-primary text-white overflow-hidden",
      "Thumbnail rail: grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-white/15 pt-4 mt-8",
    ],
  },
  {
    id: "lookbook-editorial",
    name: "B2B 品牌画册视觉型",
    englishName: "Editorial B2B Collection Lookbook",
    defaultTone: "light",
    bestIndustries: ["运动/针织服饰 ODM", "出海家居/灯饰", "高定包装与面料工坊"],
    conversionLogic:
      "将编辑杂志级留白与真实面料/工艺指标结合，在清晰呈现样衣/材质大图的同时直连型录下载（Line Sheet）与打样定制入口，兼顾品牌审美与 B2B 理性采购。",
    structureChecklist: [
      "左栏杂志风衬线/人文标题 + 工艺与面料核验亮点 + 申请样衣/索取型录双 CTA",
      "右栏 4:5 或 4:3 高质感棚拍主图（严禁重黑压暗），配合清晰材质/工艺事实标注",
      "无缝衔接下方支持按款号/面料筛选的产品画廊与定制流程步骤",
    ],
    copyFormula: "【系列工艺与材质定位】+【明亮画册实拍主图】+【样衣/型录双转化入口】",
    pitfallNote: "仅展示真实实拍图与档案已核验面料/工艺参数，严禁编造克重、起订量或打样天数。",
    tailwindV4Hints: [
      "grid grid-cols-1 lg:grid-cols-12 gap-10 items-center py-14 bg-brand-canvas",
      "Editorial copy: lg:col-span-5 space-y-6; Lookbook frame: lg:col-span-7 overflow-hidden",
    ],
  },
];

/** 4 款 B2B 独立站页头与多语言切换形态目录。 */
export const FORGE_B2B_NAV_PATTERNS: readonly ForgeB2bNavPattern[] = [
  {
    id: "utility-industrial",
    name: "工业双层实用导航栏（含直联顶条 + 多语切换）",
    englishName: "Two-Tier Industrial Utility Navbar",
    bestIndustries: ["工业阀门/泵业", "CNC/钣金/五金制造", "重型装备与外贸工厂"],
    summary:
      "上层深色直联信息条（严格读取 dossier.contact 真实邮箱/WhatsApp/电话）+ 下层白色主导航（品牌字标 + 5–6 买方主导航含产品系列分组下拉 + 语义 <a href> 多语切换器 + 高对比报价主 CTA）。",
    structureChecklist: [
      "上层 34–40px 直联条仅展示 dossier.contact 实有联系方式（mailto: / tel: / wa.me），缺失项不占位",
      "下层 72–80px 主导航支持桌面产品分类多列分组下拉（支持悬停/点击与 Esc 关闭）",
      "右侧固定双语/多语链接切换器 + 唯一高对比主 CTA（按钮最小尺寸 >= 44px×44px）",
      "data-sf-section=\"site-header\" 语义标记完整，严禁渲染遮挡页面的桌面底部悬浮胶囊栏",
    ],
    localeSwitcherSpec:
      "使用标准语义 <a href> 保留当前路径后缀（如 /en/products/x -> /zh/products/x），高亮 aria-current=\"true\"，确保搜索引擎可完整抓取全部语种路由。",
    mobileSpec:
      "@media (max-width: 768px) 隐藏或折叠上层直联条至移动端抽屉，使移动页头总高 <= 68px（严禁 white-space: nowrap; overflow: hidden 右侧裁断），汉堡菜单按钮严格位于 375px 视口内（右侧保留 >= 8px 边距不裁边），且菜单与语言切换均满足 min-width: 44px; min-height: 44px。",
    tailwindV4Hints: [
      "Top utility strip: bg-brand-topbar text-white/90 text-xs py-2 px-4 flex flex-wrap items-center justify-between gap-2",
      "Main bar: sticky top-0 z-40 bg-brand-surface/95 backdrop-blur border-b border-brand-border",
    ],
  },
  {
    id: "split-enterprise",
    name: "企业紧凑单层导航栏",
    englishName: "Split Enterprise Single-Row Header",
    bestIndustries: ["电子元器件/半导体", "精密光学/传感器", "工业物联网与 B2B 科技"],
    summary:
      "单层高效率布局（总高 68–76px，必要时配极简 32px 顶条）：左品牌标识、中清晰买方菜单与系列下拉、右集成快捷检索入口 + 多语切换器 + 高对比技术咨询 CTA，为首屏留出最大可视高度。",
    structureChecklist: [
      "单层主栏高度克制（68–76px），5–6 项顶层买方菜单绝不折行",
      "产品系列父项支持清晰下拉面板与键盘 Esc 退出",
      "右侧集成语种切换链接（保留当前路由后缀）与高对比技术方案/报价主按钮",
    ],
    localeSwitcherSpec:
      "紧凑胶囊或下拉多语链接（<a href>），保留当前内页路径与 aria-current 状态，触控区 >= 44px×44px。",
    mobileSpec:
      "移动端总高 <= 68px：左侧品牌字标 + 右侧 44×44px 汉堡抽屉按钮（严禁溢出 375px 右边缘），抽屉内收纳完整分类链接、多语切换与直联邮箱/询盘按钮。",
    tailwindV4Hints: [
      "sticky top-0 z-40 bg-brand-surface/95 backdrop-blur border-b border-brand-border h-18 flex items-center",
      "Inner row: max-w-7xl mx-auto w-full px-4 lg:px-8 flex items-center justify-between gap-6",
    ],
  },
  {
    id: "clean-floating",
    name: "洁净通透悬浮吸顶导航栏",
    englishName: "Clean Floating Translucent Header",
    bestIndustries: ["医疗器械/洁净室", "新能源储能/光伏", "高端科技出海品牌"],
    summary:
      "高白或柔和半透明吸顶主栏配合细腻 1px 描边与克制留白，视觉轻盈可信，适配临床洁净与清洁能源科技气质，同时严格守住 WCAG AA 文字与焦点对比度。",
    structureChecklist: [
      "顶部保留清晰 1px 边框与半透明白底（backdrop-filter: blur(12px)），滚动叠正文时始终高对比可读",
      "顶层导航聚焦买方视角（产品方案、应用场景、合规/实力、关于、联系），严禁杂乱图标堆砌",
      "右侧固定多语种链接切换与高对比主 CTA，全部可点击元素 >= 44px 高度",
    ],
    localeSwitcherSpec:
      "以柔和圆角胶囊呈现 <a href> 语种切换链接，保留当前页面路径后缀并标注 lang 属性。",
    mobileSpec:
      "移动端总高 <= 68px，退化为全宽贴顶简洁白栏（零外边距挤压 375px 宽度、汉堡键绝不裁出右边缘），点击汉堡键展开结构化抽屉菜单。",
    tailwindV4Hints: [
      "sticky top-0 z-40 bg-brand-surface/92 backdrop-blur-md border-b border-brand-border",
      "Nav container: max-w-7xl mx-auto px-4 lg:px-8 min-h-18 flex items-center justify-between gap-4",
    ],
  },
  {
    id: "centered-editorial",
    name: "居中品牌画册导航栏",
    englishName: "Centered Editorial Brand Header",
    bestIndustries: ["服装/针织 ODM", "家居/灯饰出口", "建筑美学与高定包装"],
    summary:
      "品牌衬线/定制字标居中强化品牌识别，左右均衡排布核心系列、工艺实力、多语切换与样品/询盘主动作，赋予 B2B 品牌站高定画报质感。",
    structureChecklist: [
      "桌面端三段式均衡排布：左 2–3 项系列/工艺导航，中居中品牌字标，右关于/联系 + 多语切换 + 胶囊主 CTA",
      "支持产品系列清晰分组下拉菜单（带 Esc 关闭）",
      "底部以 1px 暖调细线收口，保持大留白呼吸感",
    ],
    localeSwitcherSpec:
      "简洁胶囊式 <a href> 多语切换器（保留当前路径），使用原生语种名称（English / 中文），满足 >= 44px 触控高度。",
    mobileSpec:
      "移动端保持左汉堡菜单、中品牌字标、右快捷询盘/语言入口的紧凑三段式，零横向溢出。",
    tailwindV4Hints: [
      "sticky top-0 z-40 bg-brand-surface/95 backdrop-blur border-b border-brand-border",
      "Desktop 3-col bar: max-w-7xl mx-auto px-4 lg:px-8 min-h-19 grid grid-cols-3 items-center gap-4",
    ],
  },
];

/** 6 款核心高转化 B2B 独立站小组件目录（明确指定既有白名单文件挂载点，绝不破坏 sourceManifest）。 */
export const FORGE_B2B_WIDGET_PATTERNS: readonly ForgeB2bWidgetPattern[] = [
  {
    id: "widget-consult-orb",
    name: "悬浮呼吸咨询球（可展开多渠道抽屉）",
    englishName: "Floating Consultation Orb",
    componentName: "FloatingConsultOrb",
    mountTarget: "src/components/SiteFooter.tsx（在 SiteFooter.tsx 同文件或 SiteHeader.tsx 内部实现并挂载，严禁新建白名单外文件）",
    conversionGoal: "全站任意滚动深度一键展开 WhatsApp / 邮箱 / 电话 / 正式询盘快捷抽屉，捕获高意向 B2B 买家。",
    bestIndustries: ["通用外贸 B2B 工厂", "工业设备/阀门/传感", "OEM/ODM 定制站", "医疗与新能源出口"],
    structureChecklist: [
      "右下角固定悬浮触发球（52×52px 触控热区，z-index: 40），带 aria-expanded、aria-label 与 Esc 键盘收起",
      "展开抽屉仅渲染 dossier.contact 中真实存在的渠道（Email mailto: / Phone tel: / WhatsApp wa.me）+ 直达 /${locale}/contact 询盘入口",
      "脉冲呼吸光环仅在 @media (prefers-reduced-motion: no-preference) 下轻柔运行（周期 >= 2.4s），展开或悬停即停",
      "严禁默认自动弹出遮挡首屏，严禁在抽屉内硬编码未核验微信号、虚假电话或“2 小时回复”等虚构 SLA",
    ],
    ssotGuardrail: "所有邮箱、电话、WhatsApp 号码必须 100% 读取 src/lib/dossier.ts 的 dossier.contact；若某项缺失则不渲染对应按钮，绝不造假。",
    mobileGuardrail:
      "375px 移动端使用紧凑 44–48px 浮球并预留安全避让（独立存在时 bottom: 16px; right: 16px；与 MobileStickyBar 并存时抬升至 bottom: calc(76px + env(safe-area-inset-bottom)); right: 16px），且在移动端为 <main>/<footer> 增加 padding-bottom: 84px 安全净空，绝不遮挡正文文本、表单输入框或提交按钮。",
    tailwindV4Hints: [
      "fixed bottom-5 right-4 z-40 flex flex-col items-end gap-2",
      "Trigger button: w-13 h-13 rounded-full bg-brand-accent text-white shadow-lg flex items-center justify-center",
      "Drawer card: w-64 max-w-full bg-brand-surface text-brand-ink border border-brand-border shadow-xl p-4",
    ],
  },
  {
    id: "widget-rfq-basket",
    name: "多型号 BOM 询盘篮抽屉",
    englishName: "Multi-SKU BOM Inquiry Basket",
    componentName: "QuoteBasketDrawer",
    mountTarget: "src/components/ProductShowcaseTabs.tsx（内置轻量 localStorage 询盘清单与右下/顶栏入口，严禁新建白名单外文件）",
    conversionGoal: "替代 B2C 购物车，支持工程师/批发商跨产品勾选多个 SKU 并填写目标数量，一键带入正式询盘表单提交整单 BOM 报价。",
    bestIndustries: ["电子元器件/分销", "多 SKU 工业目录", "五金紧固件", "批发与工贸一体站"],
    structureChecklist: [
      "产品卡片与产品详情页提供「+ 加入询盘篮 / + Add to RFQ」按钮，localStorage 持久化已选 SKU 与数量",
      "展开紧凑清单抽屉支持调整各型号采购数量、移除项，点击「合并发起询盘」跳转 /${locale}/contact?skus=... 并自动预填 requirements",
      "全流程零价格捏造、零假库存显示，空状态优雅收起不占用首屏视觉空间",
    ],
    ssotGuardrail: "仅存储与提交 dossier.products 中真实存在的 slug、sku 与名称；严禁编造单价、阶梯价或库存数量。",
    mobileGuardrail: "移动端抽屉宽度限 max-w-[calc(100vw-1rem)] 且按钮高度 >= 44px，关闭按钮显著可见并避让咨询球。",
    tailwindV4Hints: [
      "Basket pill: inline-flex items-center gap-2 min-h-11 px-4 bg-brand-primary text-white text-sm font-medium",
      "Drawer panel: fixed inset-y-0 right-0 z-50 w-full max-w-md bg-brand-surface border-l border-brand-border p-6 overflow-y-auto",
    ],
  },
  {
    id: "widget-quick-sku-search",
    name: "型号 / 参数即时快搜筛选条",
    englishName: "Instant SKU & Spec Quick Filter Bar",
    componentName: "QuickSkuSearch",
    mountTarget: "src/components/ProductShowcaseTabs.tsx（与首页/目录产品选型中心一体化实现，严禁新建白名单外文件）",
    conversionGoal: "让带着明确型号、口径、材质或规格需求的 B2B 买家 1 秒筛出匹配产品，显著缩短选型路径。",
    bestIndustries: ["多系列工业设备", "传感器/仪器仪表", "电子元器件", "阀门管件与紧固件"],
    structureChecklist: [
      "单行高对比搜索框同步检索 dossier.products 的 SKU、名称、分类与 specs 参数键值，实时显示命中条数",
      "配合分类计数胶囊群支持组合筛选与一键清空条件",
      "0 命中时呈现清晰兜底引导：「未找到对应型号？携带参数直达工程定制询盘」链接至 /${locale}/contact",
    ],
    ssotGuardrail: "仅检索与展示 dossier.products 核验记录，严禁注入未在档案中出现的假 SKU 或假规格。",
    mobileGuardrail: "375px 移动端输入框宽度 100%、min-height: 44px、字体 >= 16px（防止 iOS 自动缩放）。",
    tailwindV4Hints: [
      "Search wrap: flex flex-col sm:flex-row gap-3 items-stretch sm:items-center",
      "Input: w-full min-h-11 px-3.5 bg-brand-surface border border-brand-border text-brand-ink text-base",
    ],
  },
  {
    id: "widget-cert-badge-strip",
    name: "国际合规认证徽章核验带",
    englishName: "Verified Certification & Compliance Strip",
    componentName: "CertBadgeStrip",
    mountTarget: "src/app/[locale]/page.tsx 与 src/app/[locale]/about/page.tsx（直接语义渲染，严禁新建白名单外文件）",
    conversionGoal: "在首屏下方或实力区以克制单色描边徽章亮出真实国际认证与出口区域，快速消除大客户合规风控顾虑。",
    bestIndustries: ["医疗器械/洁净室", "出口欧美工业制造", "新能源储能/电气", "汽配与合规敏感行业"],
    structureChecklist: [
      "横向克制排列低饱和度 1px 描边认证徽章（如 ISO 9001 / ISO 13485 / API / CE / RoHS 等，须源自 dossier）",
      "可附带 dossier.trustSignals.clientRegions 真实出口市场摘要或可下载资质 PDF 链接（来自 dossier.resources）",
      "当 dossier.trustSignals.certifications 为空时自动优雅省略整条，绝不展示空框",
    ],
    ssotGuardrail: "100% 绑定 dossier.trustSignals.certifications 实有数组；严禁硬编码 CE / UL / FDA / SGS 等档案中不存在的认证。",
    mobileGuardrail: "移动端使用 flex-wrap: wrap 自然折行，禁止溢出容器或产生横向滚动。",
    tailwindV4Hints: [
      "flex flex-wrap items-center gap-2.5 py-4 border-y border-brand-border",
      "Badge item: inline-flex items-center gap-1.5 px-3 py-1.5 border border-brand-border bg-brand-surface text-xs font-medium text-brand-ink",
    ],
  },
  {
    id: "widget-mobile-sticky-bar",
    name: "移动端底部固定快捷操作栏",
    englishName: "Mobile Sticky Bottom CTA Dock",
    componentName: "MobileStickyBar",
    mountTarget: "src/components/SiteFooter.tsx（仅在 @media (max-width: 768px) 显示，桌面端强制 display: none，严禁新建白名单外文件）",
    conversionGoal: "面向手机访问独立站的海外买手，在拇指热区常驻「产品目录 | 真实直联 | 立即询盘」3 键快捷入口，提升移动端询盘率。",
    bestIndustries: ["高移动占比外贸站", "展会扫码落地页", "消费品/五金/批发出口"],
    structureChecklist: [
      "桌面端 >= 768px 强制隐藏（display: none / md:hidden），绝不在桌面端出现悬浮底栏",
      "移动端仅放 3 个清晰触控键（>= 44×44px）：浏览产品（锚点/分类）、直联（真实 WhatsApp/Email/Phone）、获取报价（/${locale}/contact）",
      "底栏启用 padding-bottom: env(safe-area-inset-bottom) 并在移动端为 footer 预留 >= 76px 底部净空，避免遮盖页脚链接与提交按钮",
    ],
    ssotGuardrail: "直联按键仅使用 dossier.contact 真实 WhatsApp / 电话 / 邮箱；严禁硬编码无效号码。",
    mobileGuardrail: "必须给 footer / main 底部增加 >= 76px 安全留白，且若同时启用 FloatingConsultOrb，浮球必须抬升避让防止按钮重叠。",
    tailwindV4Hints: [
      "md:hidden fixed bottom-0 inset-x-0 z-40 bg-brand-surface border-t border-brand-border px-3 pt-2 pb-3",
      "Action grid: grid grid-cols-3 gap-2; buttons min-h-11 flex items-center justify-center text-xs font-semibold",
    ],
  },
  {
    id: "widget-process-timeline",
    name: "无框顶线编号制造 / 合作流程步进条",
    englishName: "Frameless Numbered Process Timeline",
    componentName: "ProcessTimeline",
    mountTarget: "src/app/[locale]/page.tsx 与 src/app/[locale]/about/page.tsx（无框顶线排布，严禁新建白名单外文件）",
    conversionGoal: "以 01 / 02 / 03 无框顶线编号步骤呈现 OEM/打样/质检/交付真实流程，打破页面卡片墙同质化并建立确定性合作预期。",
    bestIndustries: ["OEM/ODM 代工厂", "CNC/注塑/模具加工", "服装打样工坊", "工程交付项目站"],
    structureChecklist: [
      "3–5 列水平网格（移动端单列垂直时间线），每步仅由 1px 顶细线 + 等宽大序号（01 / 02 / 03, tabular-nums）+ 标题 + 简述组成",
      "严格无框设计：绝不给每个步骤套白底圆角边框盒子，形成与产品网格截然不同的视觉节奏",
      "数据优先绑定 dossier.processSteps 或 dossier.trustSignals.manufacturingMethodology，缺失时优雅跳过",
    ],
    ssotGuardrail: "流程文案严格来自 dossier.processSteps / manufacturingMethodology；严禁编造“7 天打样 / 24 小时报价”等档案未核验天数。",
    mobileGuardrail: "375px 移动端切换为单列纵向排布（gap: 20px），序号与标题左对齐，零裁切溢出。",
    tailwindV4Hints: [
      "grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-8",
      "Step item: border-t border-brand-border pt-4 space-y-2; index font-mono text-lg font-semibold tabular-nums text-brand-support",
    ],
  },
];

/** 4 款 L1 纯 CSS 0KB 动效策略预设（零 JS 运行时依赖、首屏 Hero 零隐藏、严格 prefers-reduced-motion）。 */
export const FORGE_B2B_MOTION_PATTERNS: readonly ForgeB2bMotionPattern[] = [
  {
    id: "l1-industrial-crisp",
    name: "L1 工业精密描边微交互（纯 CSS · 0KB）",
    englishName: "L1 Precision Border & CTA Arrow (0KB CSS)",
    tier: "L1-pure-css-0kb",
    runtimeJsBytes: 0,
    bestIndustries: ["工业阀门/重工", "精密传感器/仪器", "电子元器件/半导体"],
    hoverBehavior:
      "产品与参数卡悬停不剧烈位移，采用 160ms 精准描边点亮（border-color 切至主强调色）+ CTA 箭头平滑右移 4px（仅 transform/border-color）。",
    belowFoldReveal:
      "仅折叠线以下非关键区块允许极克制纯 CSS 过渡或原位显现，严禁长延迟动画拖慢工程师扫表。",
    heroGuardrail: "首屏 Hero 标题、主图与 CTA 强制初始 opacity: 1、transform: none，零延迟入场，保障 LCP 满分。",
    reducedMotionRule:
      "全部 transition/keyframes 包裹在 @media (prefers-reduced-motion: no-preference) 内，@media (prefers-reduced-motion: reduce) 下强制 animation: none; transition: none;。",
    cssHints: [
      "@media (prefers-reduced-motion: no-preference) { .sf-card { transition: border-color 160ms ease, box-shadow 160ms ease; } .sf-cta-arrow { transition: transform 160ms ease; } .sf-cta:hover .sf-cta-arrow { transform: translateX(4px); } }",
      "@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; } }",
    ],
  },
  {
    id: "l1-card-lift-reveal",
    name: "L1 卡片轻盈上浮 + 折叠线下柔和显现（纯 CSS · 0KB）",
    englishName: "L1 Subtle Hover Lift & Below-Fold Reveal (0KB CSS)",
    tier: "L1-pure-css-0kb",
    runtimeJsBytes: 0,
    bestIndustries: ["新能源储能/光伏", "通用制造与 CNC", "OEM/ODM 工厂站"],
    hoverBehavior:
      "卡片悬停在 180ms 内平滑上浮 translateY(-4px) 并增强柔和投影 + CTA 箭头推进 4px，零 layout shift。",
    belowFoldReveal:
      "仅首屏折叠线以下区块（非 Hero）可选用现代原生 CSS 渐进增强或轻量 IntersectionObserver 触发一次轻微淡入上浮，且无 JS 时保持完全可见。",
    heroGuardrail: "首屏 Hero 与顶部导航强制初始 opacity: 1、零隐藏，严禁 opacity: 0 位移入场，SSR HTML 首帧 100% 即刻可见。",
    reducedMotionRule:
      "全部动画严格置于 @media (prefers-reduced-motion: no-preference) 中，系统开启减弱动效时全部瞬时静止呈现。",
    cssHints: [
      "@media (prefers-reduced-motion: no-preference) { .sf-card { transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 180ms ease; } .sf-card:hover { transform: translateY(-4px); } }",
      "Hero invariant: [data-sf-section=\"hero-carousel\"], [data-sf-section=\"hero-banner\"] { opacity: 1 !important; transform: none !important; }",
    ],
  },
  {
    id: "l1-editorial-zoom",
    name: "L1 画册画框慢放大 + 原生手风琴过渡（纯 CSS · 0KB）",
    englishName: "L1 Contained Media Zoom & Smooth Accordion (0KB CSS)",
    tier: "L1-pure-css-0kb",
    runtimeJsBytes: 0,
    bestIndustries: ["服装/针织 ODM", "家居/建筑画册", "出海消费品品牌"],
    hoverBehavior:
      "外框 overflow: hidden 锁定边界，悬停时内部画册实拍以 480ms 平滑放大至 scale(1.035)（仅限场景/画册图，单体白底图不裁切）+ 原生 <details> FAQ 顺滑展开。",
    belowFoldReveal:
      "首屏以下叙事段落与画册图框保持沉稳克制，避免弹跳与频繁脉冲干扰品牌阅读质感。",
    heroGuardrail: "首屏画册主图与衬线 H1 强制零隐藏立即渲染，不阻断首屏绘制。",
    reducedMotionRule:
      "在 @media (prefers-reduced-motion: reduce) 下彻底关闭图片缩放与滚动平滑，保持静态高清呈现。",
    cssHints: [
      "@media (prefers-reduced-motion: no-preference) { .sf-editorial-media img { transition: transform 480ms cubic-bezier(0.22, 1, 0.36, 1); } .sf-editorial-media:hover img { transform: scale(1.035); } }",
      "Zero Hero hiding: hero imagery and H1 render immediately at opacity: 1.",
    ],
  },
  {
    id: "l1-cleanroom-calm",
    name: "L1 洁净临床静谧微交互（纯 CSS · 0KB）",
    englishName: "L1 Calm Clinical Elevation & Trust Reveal (0KB CSS)",
    tier: "L1-pure-css-0kb",
    runtimeJsBytes: 0,
    bestIndustries: ["医疗器械/临床设备", "洁净室/生物过滤", "高合规生命科学"],
    hoverBehavior:
      "极简安静的 160ms 描边与微投影过渡 + 合规徽章克制高亮 + 原生弹窗/抽屉 @starting-style 柔和显隐，零高频闪烁与浮夸动效。",
    belowFoldReveal:
      "不隐藏任何临床规格与法规正文，确保医生、医院采购与合规审计人员随时零等待读取。",
    heroGuardrail: "首屏 Hero 与认证指标 100% 初始可见（opacity: 1），零遮挡、零延迟。",
    reducedMotionRule:
      "严格遵循 @media (prefers-reduced-motion: reduce) 静态降级，禁止任何持续闪烁或弹跳动画。",
    cssHints: [
      "@media (prefers-reduced-motion: no-preference) { .sf-clinical-card { transition: border-color 160ms ease, box-shadow 160ms ease; } }",
      "No aggressive pulse or bounce; native details/dialog transitions degrade cleanly.",
    ],
  },
];

const BANNER_MAP: ReadonlyMap<ForgeB2bBannerPatternId, ForgeB2bBannerPattern> = new Map(
  FORGE_B2B_BANNER_PATTERNS.map((item) => [item.id, item])
);
const NAV_MAP: ReadonlyMap<ForgeB2bNavPatternId, ForgeB2bNavPattern> = new Map(
  FORGE_B2B_NAV_PATTERNS.map((item) => [item.id, item])
);
const WIDGET_MAP: ReadonlyMap<ForgeB2bWidgetPatternId, ForgeB2bWidgetPattern> = new Map(
  FORGE_B2B_WIDGET_PATTERNS.map((item) => [item.id, item])
);
const MOTION_MAP: ReadonlyMap<ForgeB2bMotionPatternId, ForgeB2bMotionPattern> = new Map(
  FORGE_B2B_MOTION_PATTERNS.map((item) => [item.id, item])
);

const BANNER_ALIAS_MAP: Readonly<Record<string, ForgeB2bBannerPatternId>> = {
  "industrial-spec": "industrial-spec",
  "spec-first": "industrial-spec",
  "catalog-search": "catalog-search",
  "sku-search": "catalog-search",
  "inline-rfq": "inline-rfq",
  "quick-quote": "inline-rfq",
  "tabbed-category": "tabbed-category",
  "category-tabs": "tabbed-category",
  "oem-dual-track": "oem-dual-track",
  "dual-track": "oem-dual-track",
  "bento-showcase": "bento-showcase",
  bento: "bento-showcase",
  "editorial-fullbleed": "editorial-fullbleed",
  "fullbleed": "editorial-fullbleed",
  "video-factory-tour": "editorial-fullbleed",
  split: "split",
  "asymmetric-proof": "split",
  "product-demo-split": "split",
  "carousel-fullbleed": "carousel-fullbleed",
  "carousel-split-product": "carousel-fullbleed",
  "carousel-tradeshow-promo": "carousel-fullbleed",
  "split-video-carousel": "carousel-fullbleed",
  carousel: "carousel-fullbleed",
  "carousel-thumbs": "carousel-thumbs",
  "thumbnail-carousel": "carousel-thumbs",
  "lookbook-editorial": "lookbook-editorial",
  lookbook: "lookbook-editorial",
};

const WIDGET_ALIAS_MAP: Readonly<Record<string, ForgeB2bWidgetPatternId>> = {
  "widget-consult-orb": "widget-consult-orb",
  "consult-orb": "widget-consult-orb",
  "floatingconsultorb": "widget-consult-orb",
  "widget-ai-chat-orb": "widget-consult-orb",
  "widget-floating-im": "widget-consult-orb",
  "widget-rfq-basket": "widget-rfq-basket",
  "rfq-basket": "widget-rfq-basket",
  "quotebasketdrawer": "widget-rfq-basket",
  "widget-quick-sku-search": "widget-quick-sku-search",
  "quick-sku-search": "widget-quick-sku-search",
  "widget-command-search": "widget-quick-sku-search",
  "widget-facet-filter": "widget-quick-sku-search",
  "widget-cert-badge-strip": "widget-cert-badge-strip",
  "cert-badge-strip": "widget-cert-badge-strip",
  "widget-cert-badges": "widget-cert-badge-strip",
  "widget-mobile-sticky-bar": "widget-mobile-sticky-bar",
  "mobile-sticky-bar": "widget-mobile-sticky-bar",
  "widget-mobile-bottom-bar": "widget-mobile-sticky-bar",
  "widget-process-timeline": "widget-process-timeline",
  "process-timeline": "widget-process-timeline",
  "widget-oem-stepper": "widget-process-timeline",
};

const NAV_ALIAS_MAP: Readonly<Record<string, ForgeB2bNavPatternId>> = {
  "utility-industrial": "utility-industrial",
  "nav-utility-industrial": "utility-industrial",
  "split-enterprise": "split-enterprise",
  "nav-split-enterprise": "split-enterprise",
  "clean-floating": "clean-floating",
  "nav-clean-floating": "clean-floating",
  "centered-editorial": "centered-editorial",
  "nav-centered-editorial": "centered-editorial",
};

const MEDICAL_RE =
  /\b(?:medical|surgical|clinical|diagnostic|sterile|cleanroom|hepa|iso\s*13485|ce\s*mdr|fda\s*510|hospital|ivd|biotech|biosafety|pharmaceutical)\b|医疗|医用|手术|临床|诊断|无菌|洁净室|净化|生物安全|医疗器械|制药/i;
const ELECTRONICS_OPTICS_RE =
  /\b(?:electronics?|electronic\s+components?|semiconductors?|wafers?|pcba?|smt\b|connectors?|resistors?|capacitors?|ic\b|optics?|optical|photonics?|lasers?|sensors?|transmitters?|metrology|lidar|iot|instrumentation)\b|电子|元器件|半导体|晶圆|电路板|连接器|芯片|光学|光电|激光|传感器|变送器|精密仪器/i;
const GREEN_ENERGY_RE =
  /\b(?:solar|photovoltaic|\bpv\b|bess|energy\s+storage|lithium|battery\s+packs?|inverters?|ev\s+charg|hydrogen|renewable|microgrid)\b|光伏|储能|新能源|锂电|电池包|逆变器|充电桩|氢能|风电|微电网/i;
const APPAREL_RE =
  /\b(?:apparel|garments?|knitwear|activewear|sportswear|athleisure|denim|fashion|textiles?|fabrics?|footwear|clothing|atelier|private\s+label\s+apparel)\b|服装|服饰|成衣|针织|纺织|面料|运动服|鞋服|箱包/i;
const HEAVY_VALVE_RE =
  /\b(?:valves?|ball\s+valves?|butterfly\s+valves?|gate\s+valves?|control\s+valves?|pumps?|pipelines?|actuators?|flanges?|hydraulics?|forged\s+steel|api\s*6d|oil\s*&\s*gas|petrochemical)\b|阀门|球阀|蝶阀|闸阀|调节阀|流体控制|高压泵|管线|锻钢/i;
const PROCESS_INSTRUMENTATION_RE =
  /\b(?:pressure\s*(?:and\s*(?:level|flow|temperature)\s*)?transmitters?|differential\s*pressure|flowmeters?|flow\s*meters?|level\s*transmitters?|temperature\s*transmitters?|process\s*instrumentation|process\s*control\s*instruments?|industrial\s*sensors?|industrial\s*transmitters?|coriolis\s*flow|electromagnetic\s*flow|vortex\s*flow|ultrasonic\s*level)\b|压力变送器|差压变送器|流量计|液位变送器|温度变送器|过程仪表|工业传感器|工业变送器|变送器/i;
const CUSTOM_RFQ_CNC_RE =
  /\b(?:cnc|machining|sheet\s+metal|stamping|die\s+casting|injection\s+molding|rapid\s+prototyping|custom\s+parts?|contract\s+manufacturing)\b|机加工|钣金|冲压|压铸|注塑|模具|按图定制|来图加工/i;
const WHOLESALE_DISTRIBUTOR_RE =
  /\b(?:wholesale|distributor|fasteners?|bolts?|nuts?|screws?|hardware\s+catalog|spare\s+parts?|multi[\s-]sku|bulk\s+supply)\b|紧固件|标准件|五金批发|分销|备件|多料号/i;

/** 将原始 Banner ID 或别名规整为标准 `ForgeB2bBannerPatternId`。 */
function resolveBannerId(raw?: string): ForgeB2bBannerPatternId | undefined {
  if (!raw) return undefined;
  const key = raw.trim().toLowerCase().replace(/[_\s]+/g, "-");
  return BANNER_ALIAS_MAP[key];
}

/** 将原始 Widget ID 或别名规整为标准 `ForgeB2bWidgetPatternId`。 */
function resolveWidgetId(raw?: string): ForgeB2bWidgetPatternId | undefined {
  if (!raw) return undefined;
  const compact = raw.trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (WIDGET_ALIAS_MAP[compact]) return WIDGET_ALIAS_MAP[compact];
  const squashed = raw.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  return WIDGET_ALIAS_MAP[squashed];
}

/** 将原始 Nav ID 或别名规整为标准 `ForgeB2bNavPatternId`。 */
function resolveNavId(raw?: string): ForgeB2bNavPatternId | undefined {
  if (!raw) return undefined;
  const key = raw.trim().toLowerCase().replace(/[_\s]+/g, "-");
  return NAV_ALIAS_MAP[key];
}

/** 判断自由文本中关键词是否带有显式否定前缀（如“不要轮播” / “no carousel”）。 */
function matchesPositiveKeyword(text: string, keywordRe: RegExp): boolean {
  const match = keywordRe.exec(text);
  if (!match) return false;
  const prefix = text.slice(Math.max(0, match.index - 16), match.index);
  return !/(?:不要|禁用|不用|无需|避免|严禁|\bno\s+|\bwithout\s+|\bavoid\s+|\bdisable\s+)$/i.test(
    prefix.trimEnd()
  );
}

/** 从用户自由填写或后台拼接的 `designBrief` 中解析显式 B2B Banner / Widget / Nav 模板指令。 */
export function parseDesignBriefB2bHints(designBrief?: string): ParsedDesignBriefB2bHints {
  const brief = designBrief?.trim();
  if (!brief) return { widgetIds: [] };

  let bannerId: ForgeB2bBannerPatternId | undefined;
  let navId: ForgeB2bNavPatternId | undefined;
  const widgetIds: ForgeB2bWidgetPatternId[] = [];
  const pushWidget = (id?: ForgeB2bWidgetPatternId) => {
    if (id && !widgetIds.includes(id)) widgetIds.push(id);
  };

  // 1. 解析后台显式结构化标签：[B2B Banner: ...] / [B2B Widgets: ...] / [B2B Nav: ...]
  const bannerTagMatch = /\[\s*B2B\s+Banner\s*:\s*([^\]\r\n]+)\]/i.exec(brief);
  if (bannerTagMatch?.[1]) {
    bannerId = resolveBannerId(bannerTagMatch[1]);
  }
  const navTagMatch = /\[\s*B2B\s+Nav\s*:\s*([^\]\r\n]+)\]/i.exec(brief);
  if (navTagMatch?.[1]) {
    navId = resolveNavId(navTagMatch[1]);
  }
  const widgetTagMatch = /\[\s*B2B\s+Widgets?\s*:\s*([^\]\r\n]+)\]/i.exec(brief);
  if (widgetTagMatch?.[1]) {
    for (const token of widgetTagMatch[1].split(/[,、;|]+/)) {
      pushWidget(resolveWidgetId(token));
    }
  }

  // 2. 解析自由文本中显式提及的 Banner 标识或中文/英文关键词
  if (!bannerId) {
    const bannerMatchers: ReadonlyArray<[RegExp, ForgeB2bBannerPatternId]> = [
      [/\bcarousel-thumbs\b|缩略图(?:导航)?轮播|thumbnail\s+(?:rail|slider)/i, "carousel-thumbs"],
      [/\bcarousel-fullbleed\b|全屏多图轮播|多图轮播|首屏轮播|轮播图|轮播|\bhero\s+carousel\b|\bcarousel\b/i, "carousel-fullbleed"],
      [/\bcatalog-search\b|型号快搜首屏|料号直搜|直搜首屏|sku\s+search\s+hero/i, "catalog-search"],
      [/\binline-rfq\b|首屏嵌入式?询价|首屏询盘|快速询价首屏|inline\s+rfq|quick\s+quote\s+hero/i, "inline-rfq"],
      [/\btabbed-category\b|交互分类切屏|分类切屏|品类切换首屏|tabbed\s+hero/i, "tabbed-category"],
      [/\boem-dual-track\b|双轨分流|现货.{0,4}定制双轨|dual[\s-]track\s+hero/i, "oem-dual-track"],
      [/\bbento-showcase\b|bento\s*拼盘|bento\s*首屏|拼盘网格首屏/i, "bento-showcase"],
      [/\bindustrial-spec\b|工业规格.{0,4}首屏|参数总览首屏|spec[\s-]first\s+hero/i, "industrial-spec"],
      [/\blookbook-editorial\b|品牌画册首屏|lookbook\s+hero/i, "lookbook-editorial"],
      [/\beditorial-fullbleed\b|全幅暗底|沉浸通栏|full[\s-]?bleed\s+hero/i, "editorial-fullbleed"],
      [/\bsplit\s+hero\b|左右分栏首屏/i, "split"],
    ];
    for (const [regex, id] of bannerMatchers) {
      if (matchesPositiveKeyword(brief, regex)) {
        bannerId = id;
        break;
      }
    }
  }

  // 3. 解析自由文本中显式提及的高转化小组件标识或中英文关键词
  const widgetMatchers: ReadonlyArray<[RegExp, ForgeB2bWidgetPatternId]> = [
    [/\bwidget-consult-orb\b|FloatingConsultOrb|悬浮呼吸咨询球|悬浮咨询球|呼吸咨询球|咨询球|consult(?:ation)?\s+orb/i, "widget-consult-orb"],
    [/\bwidget-rfq-basket\b|QuoteBasketDrawer|多产品询盘篮|询盘篮|询价篮|bom\s*车|inquiry\s+basket|rfq\s+basket/i, "widget-rfq-basket"],
    [/\bwidget-quick-sku-search\b|\bwidget-command-search\b|ctrl\+k|型号快搜|料号快搜|参数快搜|sku\s+filter/i, "widget-quick-sku-search"],
    [/\bwidget-cert-badge-strip\b|\bwidget-cert-badges\b|认证徽章带?|合规徽章|certification\s+badge/i, "widget-cert-badge-strip"],
    [/\bwidget-mobile-sticky-bar\b|\bwidget-mobile-bottom-bar\b|移动端底部(?:快捷)?操作栏|移动端底栏|mobile\s+(?:sticky|bottom)\s+bar/i, "widget-mobile-sticky-bar"],
    [/\bwidget-process-timeline\b|\bwidget-oem-stepper\b|编号流程|合作流程图|制造流程步进|process\s+timeline/i, "widget-process-timeline"],
  ];
  for (const [regex, id] of widgetMatchers) {
    if (matchesPositiveKeyword(brief, regex)) {
      pushWidget(id);
    }
  }

  // 4. 解析自由文本中显式提及的 Nav 形态
  if (!navId) {
    const navMatchers: ReadonlyArray<[RegExp, ForgeB2bNavPatternId]> = [
      [/\butility-industrial\b|工业双层导航/i, "utility-industrial"],
      [/\bsplit-enterprise\b|紧凑单层导航/i, "split-enterprise"],
      [/\bclean-floating\b|悬浮玻璃态?导航/i, "clean-floating"],
      [/\bcentered-editorial\b|居中品牌画册导航/i, "centered-editorial"],
    ];
    for (const [regex, id] of navMatchers) {
      if (matchesPositiveKeyword(brief, regex)) {
        navId = id;
        break;
      }
    }
  }

  return { bannerId, widgetIds, navId };
}

/** 汇总企业档案用于 B2B 模板选型的主行业与产品品类语料（刻意排除下游 `products[].applications`，防止应用工况词反劫持主行业）。 */
function buildDossierSelectionCorpus(dossier: EnterpriseDossier): string {
  return [
    dossier.industry ?? "",
    dossier.subVertical ?? "",
    ...Object.values(dossier.brandName),
    dossier.legalName,
    ...Object.values(dossier.companyProfile?.summary ?? {}),
    ...dossier.categories.flatMap((c) => [...Object.values(c.names), ...Object.values(c.descriptions ?? {})]),
    ...dossier.products.slice(0, 12).flatMap((p) => [
      ...Object.values(p.names),
      ...Object.values(p.summaries),
    ]),
  ].join(" ");
}

type SelectionIndustryTrack =
  | "apparel"
  | "medical"
  | "electronics"
  | "green-energy"
  | "heavy-industrial"
  | "custom-oem"
  | "general-industrial";

const RAW_SUB_VERTICAL_TO_TRACK: Readonly<Record<string, SelectionIndustryTrack>> = {
  "apparel-odm": "apparel",
  "activewear-odm": "apparel",
  "knitwear-atelier": "apparel",
  "textile-custom": "apparel",
  "apparel-editorial": "apparel",
  "medical-clean": "medical",
  "medical-cleanroom": "medical",
  "cleanroom-medical": "medical",
  "filtration-hvac": "medical",
  "new-energy-bess": "green-energy",
  "green-energy-tech": "green-energy",
  "solar-pv": "green-energy",
  "energy-storage": "green-energy",
  "ev-charging": "green-energy",
  "optics-vision": "electronics",
  "optics-semiconductor": "electronics",
  "laser-photonics": "electronics",
  semiconductor: "electronics",
  sensors: "electronics",
  "electronics-oem": "electronics",
  "process-instrumentation": "heavy-industrial",
  "industrial-sensors": "heavy-industrial",
  instrumentation: "heavy-industrial",
  "flow-control": "heavy-industrial",
  "process-control": "heavy-industrial",
  "valve-fluid": "heavy-industrial",
  "fluid-control": "heavy-industrial",
  "industrial-heavy": "heavy-industrial",
  "heavy-machinery": "heavy-industrial",
  "hydraulic-pneumatic": "heavy-industrial",
  "cnc-machining": "custom-oem",
  "sheet-metal": "custom-oem",
  "injection-molding": "custom-oem",
};

/** 确定性判定企业档案对应的 B2B 模板选型赛道。 */
function classifySelectionTrack(dossier: EnterpriseDossier): SelectionIndustryTrack {
  const rawSubKey = dossier.subVertical?.trim().toLowerCase().replace(/[_\s]+/g, "-");
  if (rawSubKey && Object.hasOwn(RAW_SUB_VERTICAL_TO_TRACK, rawSubKey)) {
    return RAW_SUB_VERTICAL_TO_TRACK[rawSubKey];
  }

  const corpus = buildDossierSelectionCorpus(dossier);
  const isProcessInstrumentation = PROCESS_INSTRUMENTATION_RE.test(corpus);
  const normalizedSub = normalizeSubVertical(dossier.subVertical);
  const detectedIndustry = dossier.industry ?? detectDossierIndustry(dossier);
  const detectedSub =
    normalizedSub && normalizedSub !== "default"
      ? normalizedSub
      : detectDossierSubVertical(dossier, detectedIndustry);

  if (
    isProcessInstrumentation &&
    (detectedSub === "medical-clean" ||
      detectedSub === "filtration-hvac" ||
      detectedSub === "food-beverage-machinery")
  ) {
    return "heavy-industrial";
  }
  if (detectedIndustry === "apparel" || detectedSub === "activewear-odm") {
    return "apparel";
  }
  if (detectedSub === "medical-clean" || detectedSub === "filtration-hvac") {
    return "medical";
  }
  if (detectedSub === "new-energy-bess") {
    return "green-energy";
  }
  if (
    detectedIndustry === "components" ||
    detectedSub === "laser-photonics" ||
    detectedSub === "electronics-oem"
  ) {
    return "electronics";
  }
  if (detectedSub === "valve-fluid") {
    return "heavy-industrial";
  }
  if (detectedSub === "cnc-machining") {
    return "custom-oem";
  }

  if (HEAVY_VALVE_RE.test(corpus) || isProcessInstrumentation) return "heavy-industrial";
  if (MEDICAL_RE.test(corpus)) return "medical";
  if (APPAREL_RE.test(corpus)) return "apparel";
  if (GREEN_ENERGY_RE.test(corpus)) return "green-energy";
  if (ELECTRONICS_OPTICS_RE.test(corpus)) return "electronics";
  if (CUSTOM_RFQ_CNC_RE.test(corpus)) return "custom-oem";
  return "general-industrial";
}

/** 判断企业档案是否包含至少一项可核验直联联系方式。 */
function hasVerifiedContactChannel(dossier: EnterpriseDossier): boolean {
  return Boolean(
    dossier.contact.email?.trim() ||
      dossier.contact.phone?.trim() ||
      dossier.contact.whatsapp?.trim()
  );
}

/**
 * 确定性为目标企业档案挑选最匹配的 B2B 首屏 Banner、导航栏、2–3 个高转化小组件与 L1 零 JS 动效策略。
 * 优先级：显式参数（`preferredBanner` / `preferredWidgets`）> `designBrief` 显式指令与关键词 > 行业/媒体画像确定性规则。
 */
export function selectForgeB2bPatterns(
  dossier: EnterpriseDossier,
  options?: SelectForgeB2bPatternsOptions
): ForgeB2bPatternSelection {
  const rationale: string[] = [];
  const hints = parseDesignBriefB2bHints(options?.designBrief);
  const track = classifySelectionTrack(dossier);
  const corpus = buildDossierSelectionCorpus(dossier);
  const productCount = dossier.products.length;
  const categoryCount = dossier.categories.length;
  const hasCerts = dossier.trustSignals.certifications.length > 0;
  const hasContact = hasVerifiedContactChannel(dossier);
  const hasProcessEvidence = Boolean(
    (dossier.processSteps?.length ?? 0) >= 2 ||
      dossier.trustSignals.manufacturingMethodology?.zh ||
      dossier.trustSignals.manufacturingMethodology?.en
  );
  const hasHeroPhoto = options?.mediaProfile?.hasHeroPhoto ?? Boolean(dossier.heroMedia?.path);
  const hasFactoryPhoto =
    options?.mediaProfile?.hasFactoryPhoto ?? (dossier.factoryMedia?.length ?? 0) > 0;
  const hasRichSpecs = dossier.products.some((p) => p.specs.length >= 2);
  const isWholesaleCatalog = productCount >= 8 || categoryCount >= 4 || WHOLESALE_DISTRIBUTOR_RE.test(corpus);

  // 1. 解析首屏 Banner（默认严格执行定死规则：首页第一块强制为交互式轮播图 carousel-fullbleed / carousel-thumbs）
  const enforceHeroCarousel = options?.enforceHeroCarousel ?? true;
  const explicitBanner = resolveBannerId(options?.preferredBanner) ?? hints.bannerId;
  const promotedWidgetsFromBanner: ForgeB2bWidgetPatternId[] = [];
  let bannerId: ForgeB2bBannerPatternId;
  if (enforceHeroCarousel) {
    if (explicitBanner === "carousel-thumbs" || explicitBanner === "carousel-fullbleed") {
      bannerId = explicitBanner;
      rationale.push(`首页首块轮播图响应显式偏好选择 ${bannerId}`);
    } else {
      const preferThumbs =
        categoryCount >= 3 ||
        track === "heavy-industrial" ||
        track === "electronics" ||
        track === "green-energy";
      bannerId = preferThumbs ? "carousel-thumbs" : "carousel-fullbleed";
      if (explicitBanner === "catalog-search") {
        promotedWidgetsFromBanner.push("widget-quick-sku-search");
      } else if (explicitBanner === "inline-rfq") {
        promotedWidgetsFromBanner.push("widget-consult-orb");
      }
      rationale.push(
        `定死规则锁定首页第一块为交互式轮播图 ${bannerId}${explicitBanner ? `（原偏好 ${explicitBanner} 已转交下层板块/小组件承接）` : ""}`
      );
    }
  } else if (explicitBanner) {
    bannerId = explicitBanner;
    rationale.push(`Banner 响应显式偏好选择 ${bannerId}`);
  } else if (track === "apparel") {
    bannerId = hasHeroPhoto ? "editorial-fullbleed" : "oem-dual-track";
    rationale.push(`服装/画册赛道匹配 ${bannerId}`);
  } else if (track === "medical") {
    bannerId = "split";
    rationale.push("医疗洁净赛道优先高白 55/45 分栏 split，兼顾临床可读性与合规权威");
  } else if (track === "green-energy") {
    bannerId = "bento-showcase";
    rationale.push("新能源储能赛道匹配模块化 bento-showcase 呈现系统与绩效证据");
  } else if (track === "electronics") {
    if (isWholesaleCatalog) {
      bannerId = "catalog-search";
      rationale.push(`电子元器件/多料号目录（${productCount} SKU / ${categoryCount} 类目）匹配 catalog-search`);
    } else if (categoryCount >= 3) {
      bannerId = "tabbed-category";
      rationale.push(`多产品线电子/光学站（${categoryCount} 类目）匹配 tabbed-category`);
    } else {
      bannerId = "industrial-spec";
      rationale.push("精密电子/传感/光学站匹配参数前置 industrial-spec");
    }
  } else if (track === "heavy-industrial") {
    if (categoryCount >= 4) {
      bannerId = "tabbed-category";
      rationale.push(`多系列重工流体站（${categoryCount} 类目）匹配 tabbed-category`);
    } else if (hasRichSpecs) {
      bannerId = "industrial-spec";
      rationale.push("重工阀门/流程流体具备核验参数，匹配 industrial-spec");
    } else if (hasHeroPhoto && hasFactoryPhoto) {
      bannerId = "editorial-fullbleed";
      rationale.push("具备主图与厂景实拍，匹配 editorial-fullbleed 建立大厂规模感");
    } else {
      bannerId = "split";
      rationale.push("重工制造默认稳健分栏 split");
    }
  } else if (track === "custom-oem") {
    bannerId = CUSTOM_RFQ_CNC_RE.test(corpus) ? "inline-rfq" : "oem-dual-track";
    rationale.push(`按图定制/机加工 OEM 赛道匹配 ${bannerId}`);
  } else {
    if (isWholesaleCatalog) {
      bannerId = "catalog-search";
      rationale.push("多 SKU 批发/目录型制造站匹配 catalog-search");
    } else if (categoryCount >= 3) {
      bannerId = "tabbed-category";
      rationale.push("多品类制造站匹配 tabbed-category");
    } else {
      bannerId = "oem-dual-track";
      rationale.push("通用 B2B 外贸制造匹配 oem-dual-track 兼顾标准品与定制通道");
    }
  }

  // 2. 解析页头导航形态
  const explicitNav = resolveNavId(options?.preferredNav) ?? hints.navId;
  let navId: ForgeB2bNavPatternId;
  if (explicitNav) {
    navId = explicitNav;
  } else if (track === "apparel") {
    navId = "centered-editorial";
  } else if (track === "medical" || track === "green-energy") {
    navId = "clean-floating";
  } else if (track === "electronics") {
    navId = "split-enterprise";
  } else {
    navId = "utility-industrial";
  }

  // 3. 解析高转化小组件（保留显式选择，并按行业确定性补齐至 2–3 个，显式多选上限 4 个）
  const selectedWidgetIds: ForgeB2bWidgetPatternId[] = [];
  const addWidget = (id?: ForgeB2bWidgetPatternId, maxCount = 4) => {
    if (id && !selectedWidgetIds.includes(id) && selectedWidgetIds.length < maxCount) {
      selectedWidgetIds.push(id);
    }
  };

  for (const raw of options?.preferredWidgets ?? []) {
    addWidget(resolveWidgetId(raw), 4);
  }
  for (const hintWidget of hints.widgetIds) {
    addWidget(hintWidget, 4);
  }
  for (const promoted of promotedWidgetsFromBanner) {
    addWidget(promoted, 4);
  }
  if (selectedWidgetIds.length > 0) {
    rationale.push(`保留显式小组件：${selectedWidgetIds.join(", ")}`);
  }

  const industryDefaultWidgets: ForgeB2bWidgetPatternId[] = [];
  if (track === "apparel") {
    if (hasContact) industryDefaultWidgets.push("widget-consult-orb");
    industryDefaultWidgets.push("widget-process-timeline");
    if (hasCerts) industryDefaultWidgets.push("widget-cert-badge-strip");
    else if (productCount >= 3) industryDefaultWidgets.push("widget-rfq-basket");
  } else if (track === "medical") {
    if (hasCerts) industryDefaultWidgets.push("widget-cert-badge-strip");
    if (hasContact) industryDefaultWidgets.push("widget-consult-orb");
    industryDefaultWidgets.push(productCount >= 3 ? "widget-quick-sku-search" : "widget-process-timeline");
  } else if (track === "electronics") {
    industryDefaultWidgets.push("widget-quick-sku-search", "widget-rfq-basket");
    if (hasCerts) industryDefaultWidgets.push("widget-cert-badge-strip");
    else if (hasContact) industryDefaultWidgets.push("widget-consult-orb");
  } else if (track === "green-energy") {
    if (hasCerts) industryDefaultWidgets.push("widget-cert-badge-strip");
    if (hasContact) industryDefaultWidgets.push("widget-consult-orb");
    industryDefaultWidgets.push(hasProcessEvidence ? "widget-process-timeline" : "widget-quick-sku-search");
  } else if (track === "heavy-industrial") {
    if (hasContact) industryDefaultWidgets.push("widget-consult-orb");
    if (productCount >= 3) industryDefaultWidgets.push("widget-quick-sku-search");
    if (hasCerts) industryDefaultWidgets.push("widget-cert-badge-strip");
    industryDefaultWidgets.push("widget-process-timeline");
  } else if (track === "custom-oem") {
    if (hasContact) industryDefaultWidgets.push("widget-consult-orb");
    industryDefaultWidgets.push("widget-process-timeline");
    if (hasCerts) industryDefaultWidgets.push("widget-cert-badge-strip");
    else industryDefaultWidgets.push("widget-rfq-basket");
  } else {
    if (hasContact) industryDefaultWidgets.push("widget-consult-orb");
    if (productCount >= 3) industryDefaultWidgets.push("widget-quick-sku-search");
    if (hasCerts) industryDefaultWidgets.push("widget-cert-badge-strip");
    industryDefaultWidgets.push("widget-rfq-basket");
  }

  // 自动补齐到 3 个（但若用户已显式挑选 3–4 个则不额外叠加）
  const autoFillCap = Math.max(3, selectedWidgetIds.length);
  for (const candidate of industryDefaultWidgets) {
    if (selectedWidgetIds.length >= autoFillCap) break;
    addWidget(candidate, autoFillCap);
  }
  // 极端空档案兜底确保至少 2 个有效小组件
  for (const fallback of ["widget-consult-orb", "widget-quick-sku-search", "widget-process-timeline"] as const) {
    if (selectedWidgetIds.length >= 2) break;
    addWidget(fallback, 2);
  }

  // 4. 解析 L1 纯 CSS 0KB 动效预设
  const motionKey = options?.preferredMotion?.trim().toLowerCase() as ForgeB2bMotionPatternId | undefined;
  let motionId: ForgeB2bMotionPatternId;
  if (motionKey && MOTION_MAP.has(motionKey)) {
    motionId = motionKey;
  } else if (track === "apparel") {
    motionId = "l1-editorial-zoom";
  } else if (track === "medical") {
    motionId = "l1-cleanroom-calm";
  } else if (track === "heavy-industrial" || track === "electronics") {
    motionId = "l1-industrial-crisp";
  } else {
    motionId = "l1-card-lift-reveal";
  }

  const banner = BANNER_MAP.get(bannerId) ?? FORGE_B2B_BANNER_PATTERNS[0];
  const nav = NAV_MAP.get(navId) ?? FORGE_B2B_NAV_PATTERNS[0];
  const widgets = selectedWidgetIds
    .map((id) => WIDGET_MAP.get(id))
    .filter((item): item is ForgeB2bWidgetPattern => Boolean(item));
  const motion = MOTION_MAP.get(motionId) ?? FORGE_B2B_MOTION_PATTERNS[0];

  return { banner, nav, widgets, motion, rationale };
}

/**
 * 将选定的 B2B 组件模板组合渲染为高信噪比 Markdown 蓝图，
 * 作为工作区 `DESIGN.md` 的单一真源片段，严格锚定 `src/lib/dossier.ts` 零编造规范，
 * 并在 `tailwindV4: true` 时彻底剔除 `.sf-*` 纯手写 CSS 规则。
 */
export function renderForgeB2bPatternGuidance(
  selection: ForgeB2bPatternSelection,
  options?: { tailwindV4?: boolean }
): string {
  const { banner, nav, widgets, motion } = selection;
  const useTailwindV4 = options?.tailwindV4 === true;
  const hasOrbAndMobileDock =
    widgets.some((w) => w.id === "widget-consult-orb") &&
    widgets.some((w) => w.id === "widget-mobile-sticky-bar");

  const shortMountTarget = (raw: string) => raw.split("（")[0]?.trim() || raw;
  const widgetLines = widgets.map((w) => {
    const mobileNote =
      w.id === "widget-consult-orb"
        ? "375px: 44–48px orb + `padding-bottom: 84px` on `<main>`/`<footer>`"
        : w.id === "widget-mobile-sticky-bar"
          ? "375px only (`md:hidden`), reserve `>= 76px` bottom clearance"
          : w.mobileGuardrail.split("，")[0];
    return [
      `- **\`${w.id}\` (\`${w.componentName}\`)** @ \`${shortMountTarget(w.mountTarget)}\`: ${w.structureChecklist.slice(0, 2).join("；")} | Mobile: ${mobileNote}`,
      ...(useTailwindV4 ? [`  - TW4: ${w.tailwindV4Hints.join(" | ")}`] : []),
    ].join("\n");
  });

  const motionLine = useTailwindV4
    ? `${motion.hoverBehavior} | Hero invariant: \`[data-sf-section="hero-carousel"], [data-sf-section="hero-banner"] { opacity: 1 !important; transform: none !important; }\` | Use Tailwind v4 \`motion-safe:\` / \`motion-reduce:transition-none\` (\`@media (prefers-reduced-motion: no-preference)\`).`
    : `${motion.hoverBehavior} | ${motion.heroGuardrail} | ${motion.reducedMotionRule} | CSS: ${motion.cssHints[0] ?? ""}`;

  return [
    `### Banner: \`${banner.id}\` (${banner.name} / ${banner.englishName})`,
    `- **Formula**: ${banner.copyFormula}`,
    `- **Checklist**: ${banner.structureChecklist.join("；")}`,
    `- **Pitfall**: ${banner.pitfallNote}`,
    ...(useTailwindV4 ? [`- **TW4**: ${banner.tailwindV4Hints.join(" | ")}`] : []),
    "",
    `### Header & Locale: \`${nav.id}\` (${nav.name})`,
    `- **Checklist**: ${nav.structureChecklist.slice(0, 3).join("；")}`,
    `- **Locale & 375px**: ${nav.localeSwitcherSpec.split("，")[0]}；${nav.mobileSpec}`,
    ...(useTailwindV4 ? [`- **TW4**: ${nav.tailwindV4Hints.join(" | ")}`] : []),
    "",
    `### Widgets (${widgets.length}, Mount ONLY in Existing \`sourceManifest\` Files)`,
    ...widgetLines,
    ...(hasOrbAndMobileDock
      ? [
          `- **Dual-Widget Clearance**: On \`< 768px\`, elevate \`FloatingConsultOrb\` to \`bottom: calc(76px + env(safe-area-inset-bottom)); right: 16px;\` and keep \`padding-bottom: 84px\` on \`<main>\`/\`<footer>\`.`,
        ]
      : []),
    "",
    `### L1 Motion: \`${motion.id}\` (${motion.runtimeJsBytes}KB JS)`,
    `- ${motionLine}`,
    "",
    "### B2B SSOT Contract",
    "- Ground 100% of contacts, certifications, factoryMetrics, processSteps, and products strictly in `src/lib/dossier.ts`; NEVER invent reply SLAs, fake contacts, prices, or external URLs; NEVER create extra files outside `sourceManifest`.",
  ].join("\n");
}
