import type { HeroVariant } from "@siteforge/contracts";
import { MODULAR_BLOCK_CATALOG } from "./ModularBlockCatalog";
import { B2B_WIDGET_TEMPLATES } from "./B2bWidgetTemplates";
import { B2B_MOTION_TEMPLATES } from "./B2bMotionTemplates";

export { B2B_WIDGET_TEMPLATES, B2B_MOTION_TEMPLATES };

/** B2B 首屏 Banner 所属业务场景大类，便于按行业与形态快速筛选。 */
export type B2bBannerSector =
  | "全部"
  | "轮播图"
  | "工业制造"
  | "外贸 OEM/ODM"
  | "批发目录"
  | "企业 SaaS"
  | "品牌画册";

/** 单个轮播帧演示文案，用于模块库内交互式切换预览。 */
export interface B2bBannerDemoSlide {
  badge: string;
  headline: string;
  subheadline: string;
  ctaLabel: string;
  metricTag: string;
}

/** 单个 B2B 首屏 Banner / 轮播图模板条目。 */
export interface B2bBannerCatalogItem {
  variant: HeroVariant;
  name: string;
  englishName: string;
  badge: string;
  badgeColor: string;
  recommendedTag: string;
  sectors: Exclude<B2bBannerSector, "全部">[];
  isCarousel?: boolean;
  conversionLogic: string;
  bestIndustries: string[];
  structureChecklist: string[];
  copyFormula: string;
  pitfallNote: string;
  defaultTone: "default" | "tinted" | "brand" | "dark";
  demoSlides?: B2bBannerDemoSlide[];
}

/** 通用 B2B 独立站小组件/外壳/动效模板分组。 */
export type B2bWidgetCategory = "header" | "locale" | "widget" | "motion" | "footer";

/** 小组件细分标签（用于顶栏、小组件与动效区二次筛选）。 */
export type B2bWidgetSubGroup =
  | "顶部联系通栏"
  | "主导航栏"
  | "多语言切换"
  | "咨询球与即时触达"
  | "选型与采购工具"
  | "信任背书与出海信用"
  | "导航交互与合规细节"
  | "滚动入场动效"
  | "悬停微交互"
  | "持续氛围与状态"
  | "滚动联动与浮层过渡"
  | "页脚架构";

/** B2B 独立站通用外壳/小组件模板条目。 */
export interface B2bComponentTemplateItem {
  id: string;
  category: B2bWidgetCategory;
  subGroup: B2bWidgetSubGroup;
  name: string;
  englishName: string;
  badge: string;
  badgeColor: string;
  summary: string;
  placement: string;
  bestFor: string[];
  checklist: string[];
  implementationNotes: string;
  sampleConfig: Record<string, unknown>;
}

export const BANNER_SECTORS: readonly B2bBannerSector[] = [
  "全部",
  "轮播图",
  "工业制造",
  "外贸 OEM/ODM",
  "批发目录",
  "企业 SaaS",
  "品牌画册",
];

/** B2B 独立站 20 款常用首屏 Banner 与轮播图模板目录。 */
export const B2B_BANNER_CATALOG: readonly B2bBannerCatalogItem[] = [
  {
    variant: "carousel-fullbleed",
    name: "全屏多图轮播 Banner",
    englishName: "Full-Width Hero Carousel",
    badge: "经典轮播",
    badgeColor: "blue",
    recommendedTag: "3–5 帧产线/主推切换",
    sectors: ["轮播图", "工业制造", "外贸 OEM/ODM"],
    isCarousel: true,
    conversionLogic:
      "外贸制造独立站最高频的首屏轮播形态：第 1 帧主打核心制造定位，第 2–3 帧轮播拳头产品线与国际认证/展会资讯，附左右切换箭头与进度指示条。",
    bestIndustries: ["通用外贸工厂", "阀门/泵业/五金", "多品类设备制造商", "集团官网"],
    structureChecklist: [
      "首帧优先加载并关闭懒加载（fetchPriority=high），避免拖慢 LCP",
      "每帧保持独立 H1/副标题/双 CTA，暗底线性遮罩保障文字对比度 ≥ 4.5:1",
      "支持悬停暂停、键盘左右切换与 prefers-reduced-motion 静态降级",
      "最多控制 3–4 帧，避免第 4 帧以后无人观看造成素材浪费",
    ],
    copyFormula: "帧 1【核心品类与工厂规模】→ 帧 2【拳头系列与参数】→ 帧 3【验厂/展会邀约】",
    pitfallNote: "切忌自动轮播间隔短于 5 秒，留足买家阅读标题与点击按钮的时间。",
    defaultTone: "dark",
    demoSlides: [
      {
        badge: "01 / 源头制造 · ISO 9001",
        headline: "工业级流体阀门与高精度控制系统全球直供",
        subheadline: "API 6D / CE 认证产线，覆盖 60+ 国家油气与化工项目交付。",
        ctaLabel: "获取工程报价",
        metricTag: "99.8% 试压合格率",
      },
      {
        badge: "02 / 核心产品线 · PT 系列",
        headline: "高温高压锻钢球阀与防爆执行机构全系现货",
        subheadline: "DN15–DN600 全规格覆盖，支持 316L / 双相钢按图定制。",
        ctaLabel: "下载型号手册",
        metricTag: "72h 快速出样",
      },
      {
        badge: "03 / 2026 展会邀约",
        headline: "相约汉诺威工业展 & 广交会现场技术交流",
        subheadline: "提前预约展位一对一选型评估，享现场样品优先排产通道。",
        ctaLabel: "预约展会面谈",
        metricTag: "展位 Hall 12 · B08",
      },
    ],
  },
  {
    variant: "carousel-thumbs",
    name: "缩略图导航轮播 Banner",
    englishName: "Thumbnail Rail Hero Slider",
    badge: "可控轮播",
    badgeColor: "cyan",
    recommendedTag: "底部带标题进度导轨",
    sectors: ["轮播图", "工业制造", "批发目录"],
    isCarousel: true,
    conversionLogic:
      "在全幅轮播舞台底部放置 3–4 枚带系列标题的缩略图进度卡片，解决传统圆点轮播「不知道下一帧是什么」的盲点，让采购商直接点选感兴趣的产品线。",
    bestIndustries: ["多系列工业机械", "激光/CNC 装备", "新能源储能系统", "建材与工程设备"],
    structureChecklist: [
      "上方大舞台展示当前系列的实景主图、定位与双 CTA",
      "底部横向 3–4 枚缩略导轨卡，高亮当前帧并显示切换进度线",
      "每枚缩略卡标注「01 核心系列名 + 一句关键词」，支持一键直切",
      "移动端自动降级为横向可滑动胶囊，不遮挡主视觉",
    ],
    copyFormula: "主舞台【当前系列价值主张】+ 底部导轨【01 系列 A | 02 系列 B | 03 系列 C】",
    pitfallNote: "底部缩略导轨控制在 3–4 项，过多会导致标签截断拥挤。",
    defaultTone: "dark",
    demoSlides: [
      {
        badge: "01 · 光纤激光切割",
        headline: "万瓦级高速光纤激光切割成套装备",
        subheadline: "定位精度 ±0.02mm，支持 40mm 碳钢稳定批量切割。",
        ctaLabel: "查看机型参数",
        metricTag: "12kW–30kW",
      },
      {
        badge: "02 · 自动切管产线",
        headline: "全自动上下料三维五轴激光切管机",
        subheadline: "零尾料卡盘设计，无缝对接 MES 排产系统。",
        ctaLabel: "预约打样测试",
        metricTag: "效率提升 45%",
      },
      {
        badge: "03 · 手持激光焊接",
        headline: "风冷便携工业激光焊接与清洗一体机",
        subheadline: "免耗材环保焊缝，CE/FDA 双重安全互锁认证。",
        ctaLabel: "索取出口报价",
        metricTag: "现货 48h 发运",
      },
    ],
  },
  {
    variant: "carousel-split-product",
    name: "左文右产品轮播 Banner",
    englishName: "Split Value Prop + Product Carousel",
    badge: "爆款轮播",
    badgeColor: "geekblue",
    recommendedTag: "左稳定位 · 右轮推品",
    sectors: ["轮播图", "外贸 OEM/ODM", "批发目录"],
    isCarousel: true,
    conversionLogic:
      "左侧锁定品牌价值主张与核心询盘 CTA 不跳动，右侧独立轮播 3–4 款拳头主打产品卡片（含型号、核心参数与直达链接），既稳定阅读又不失多产品曝光。",
    bestIndustries: ["传感器/仪表", "五金工具/紧固件", "医疗器械", "消费电子 OEM"],
    structureChecklist: [
      "左侧文案与询盘 CTA 固定不动，避免轮播切字打断访客阅读",
      "右侧产品轮播卡片展示清晰实拍图、SKU 型号、2 项关键参数与直达链接",
      "右上角提供紧凑 `1 / 3` 计数器与前后翻页按钮",
      "非常适合已有 3–6 款高清实拍主推产品的企业站",
    ],
    copyFormula: "左侧固定【源头工厂总定位 + 双 CTA】∥ 右侧轮播【拳头产品 A / B / C】",
    pitfallNote: "右侧所有轮播产品图应保持统一画幅（如 4:3）与干净背景，防止切换抖动。",
    defaultTone: "default",
    demoSlides: [
      {
        badge: "SKU · PT-600X",
        headline: "工业级防爆压力变送器",
        subheadline: "±0.05% FS 精度 · IP68 防护 · 316L 隔离膜片",
        ctaLabel: "查看该型号",
        metricTag: "MOQ 10 pcs",
      },
      {
        badge: "SKU · TS-820",
        headline: "高精度红外测温传感模块",
        subheadline: "响应 < 2ms · -40°C ~ 1200°C 宽温区测量",
        ctaLabel: "查看该型号",
        metricTag: "CE · RoHS",
      },
      {
        badge: "SKU · FL-310",
        headline: "超声波夹持式流量计",
        subheadline: "非接触式安装 · 支持 RS485 / Modbus 工业协议",
        ctaLabel: "查看该型号",
        metricTag: "72h 出样",
      },
    ],
  },
  {
    variant: "carousel-tradeshow-promo",
    name: "外贸展会与新品双帧轮播",
    englishName: "Trade Show & New Launch Slider",
    badge: "外贸大促/展会",
    badgeColor: "orange",
    recommendedTag: "日常工厂 + 展会专题",
    sectors: ["轮播图", "外贸 OEM/ODM", "品牌画册"],
    isCarousel: true,
    conversionLogic:
      "专为常年参展（广交会、汉诺威、杜塞尔多夫、CES）的外贸企业设计：无需大改首页，通过轮播第 1 帧置顶展会邀请/新品首发，第 2 帧无缝承接常态化制造实力介绍。",
    bestIndustries: ["高频参展外贸商", "季节性新品工厂", "跨境品牌出海", "工程机械出口"],
    structureChecklist: [
      "展会帧突出「展会名 + 展期 + 展馆展位号 + 预约面谈 CTA」",
      "常态帧保留完整企业核心制造定位与产品目录入口",
      "展会结束后一键隐藏展会帧即可恢复常规首屏，零重构成本",
      "底部保留全年认证标与出口覆盖统计带",
    ],
    copyFormula: "展会帧【展会名 + 展位号 + 免费领样预约】∥ 工厂帧【常规制造与产品矩阵】",
    pitfallNote: "展会结束后务必及时下线过期展会帧，避免让买家误以为网站长期无人维护。",
    defaultTone: "dark",
    demoSlides: [
      {
        badge: "EXHIBITION · 2026 CANTON FAIR",
        headline: "诚邀莅临第 139 届广交会 · 展位 12.1 B08",
        subheadline: "现场发布 2026 节能伺服新品，在线预约面谈免费领取工程样册。",
        ctaLabel: "立即预约展位会面",
        metricTag: "Apr 15–19 · Guangzhou",
      },
      {
        badge: "FACTORY DIRECT · 20 YEARS",
        headline: "二十年专注精密工业传动部件 OEM/ODM 制造",
        subheadline: "通过 ISO 9001 & IATF 16949 双体系认证，远销欧美 45 国。",
        ctaLabel: "浏览全量产品",
        metricTag: "45+ Export Countries",
      },
    ],
  },
  {
    variant: "split-video-carousel",
    name: "视频 + 实拍混合轮播 Banner",
    englishName: "Hybrid Video & Photo Carousel",
    badge: "动静结合",
    badgeColor: "purple",
    recommendedTag: "产线短片 + 认证实拍",
    sectors: ["轮播图", "工业制造", "外贸 OEM/ODM"],
    isCarousel: true,
    conversionLogic:
      "左侧陈述制造与品控优势，右侧采用「第 1 帧 15 秒产线实拍短片 + 第 2 帧质检实验室 + 第 3 帧国际认证证书墙」混合轮播，兼顾首屏加载速度与沉浸式验厂冲击力。",
    bestIndustries: ["OEM/ODM 源头大厂", "医疗/食品洁净厂", "新能源/电池制造", "精密注塑与模具"],
    structureChecklist: [
      "视频帧默认静音+提供清晰首帧封面图，点击播放或轻量循环不阻塞首屏",
      "与静态高清车间/证书照片同轨轮播，覆盖买家最关心的三大验厂维度",
      "右侧附明确媒体类型标签（VIDEO / QA LAB / CERT）",
      "左侧保留主询盘按钮与「申请在线视频验厂」次按钮",
    ],
    copyFormula: "左侧【制造实力与验厂承诺】∥ 右侧【产线视频 → 实验室实拍 → 证书原件】",
    pitfallNote: "视频文件务必压缩至 ≤ 3MB MP4/WebM，移动端默认展示静态封面按需播放。",
    defaultTone: "default",
    demoSlides: [
      {
        badge: "VIDEO · 15s 自动化产线",
        headline: "全自动 SMT 与三坐标精密全检实时运作",
        subheadline: "点击切换查看无尘组装车间、老化测试室与原厂认证文件。",
        ctaLabel: "播放探厂短片",
        metricTag: "▶ 00:15 HD",
      },
      {
        badge: "QA LAB · 质检实验室",
        headline: "每批次出厂均经盐雾、高低温与 72h 老化测试",
        subheadline: "随货提供可追溯的出厂检验报告与第三方检测认证。",
        ctaLabel: "查看品控体系",
        metricTag: "100% 全检",
      },
      {
        badge: "CERTIFIED · 资质原件",
        headline: "ISO 9001 · CE · UL · RoHS 全球合规直通欧美",
        subheadline: "支持协助客户完成目标市场清关与定制合规认证。",
        ctaLabel: "下载资质合集",
        metricTag: "6 项国际认证",
      },
    ],
  },
  {
    variant: "split",
    name: "左右分栏（左文右图 55/45）",
    englishName: "Two-Column Split Hero",
    badge: "最通用",
    badgeColor: "blue",
    recommendedTag: "容错率最高",
    sectors: ["工业制造", "外贸 OEM/ODM", "企业 SaaS"],
    conversionLogic:
      "契合 F 型阅读习惯，左侧 3 秒讲清品类、制造定位与主次双 CTA，右侧立即给真实设备/产品或带标注的系统图作为视觉证明。",
    bestIndustries: ["工业设备", "传感器/仪器", "B2B SaaS", "标准品工厂"],
    structureChecklist: [
      "左上角微信任资质眉标（如 ISO 9001:2015 · 源头制造）",
      "H1 明确品类与交付结果，拒绝空洞口号",
      "主按钮（获取报价/预约演示）+ 次按钮（查看规格/画册）",
      "右侧高清实拍产品/产线图，底部紧贴认证与客户 Logo 带",
    ],
    copyFormula: "【品牌/认证定位】+【核心产品矩阵/工艺能力】+【量化交付优势】",
    pitfallNote: "避免右侧放无标注的通用图库图或戴安全帽握手摆拍图。",
    defaultTone: "default",
  },
  {
    variant: "editorial-fullbleed",
    name: "全幅暗底沉浸通栏",
    englishName: "Full-Bleed Cinematic Overlay",
    badge: "大厂气场",
    badgeColor: "geekblue",
    recommendedTag: "重工/OEM/画册",
    sectors: ["工业制造", "外贸 OEM/ODM", "品牌画册"],
    conversionLogic:
      "以高质感工厂产线、洁净室或品牌画册大片铺满首屏并叠加深色渐变遮罩，第一时间建立规模感与头部制造实力背书。",
    bestIndustries: ["重型装备", "OEM/ODM 大厂", "自动化产线", "出海品牌服饰"],
    structureChecklist: [
      "高分辨率真实场景主图 + 左侧深色线性遮罩（确保文字对比度 ≥ 4.5:1）",
      "凝练的品牌规模声明 + 3 项硬核产能/出口数字",
      "纯白高对比主 CTA + 透明描边次 CTA",
      "底部半透明指标卡或系列直达胶囊",
    ],
    copyFormula: "【全球规模/制造实力陈述】+【3 项可核验产能与良率数字】",
    pitfallNote: "严禁未压缩的大体积视频背景拖垮 LCP，需保留静态首帧兜底。",
    defaultTone: "dark",
  },
  {
    variant: "industrial-spec",
    name: "工业规格 / 参数总览型",
    englishName: "Spec-First Engineering Banner",
    badge: "工程师首选",
    badgeColor: "cyan",
    recommendedTag: "硬核参数前置",
    sectors: ["工业制造", "批发目录"],
    conversionLogic:
      "采购工程师最反感空泛营销词；将核心公差、测量精度、防护等级与认证标准直接拉进首屏表格卡片，大幅降低技术客群跳出率。",
    bestIndustries: ["精密传感器", "工业元器件", "测试仪器", "特种化工材料"],
    structureChecklist: [
      "左侧清晰型号系列定位、适配工况与技术优势",
      "右侧结构化工程指标卡（公差 / 响应 / 防护 / 标准）",
      "CTA 直指「下载规格书 PDF」与「申请工程样品」",
      "底部紧凑无间隙参数横带，全量使用等宽数字 tabular-nums",
    ],
    copyFormula: "【精密部件/技术品类】+【关键公差与标准认证门槛】",
    pitfallNote: "每项数值必须 100% 溯源 dossier.json 原件，严禁虚构公差或认证号。",
    defaultTone: "default",
  },
  {
    variant: "catalog-search",
    name: "SKU / 参数直搜型",
    englishName: "Search-First Utility Hero",
    badge: "多料号必选",
    badgeColor: "blue",
    recommendedTag: "B2B 批发 / 分销",
    sectors: ["批发目录", "工业制造"],
    conversionLogic:
      "面对拥有数百至数万 SKU 的采购商与工程师，首屏正中直接放置带范围页签（全部产品/料号/规格书）的高亮搜索框，1 秒直达目标型号。",
    bestIndustries: ["紧固件/五金分销", "电子元器件", "工业耗材目录", "汽配/液压备件"],
    structureChecklist: [
      "顶部清晰标注认证料号总量与现货发运时效（如 2M+ SKU 当日发运）",
      "搜索框内置上下文范围切换（产品 / 料号 SKU / OEM 定制 / PDF 规格书）",
      "下方紧接高频热搜关键词与核心类目直达标签",
      "支持按技术属性检索（如「12V 防水连接器」「6061 铝合金」）",
    ],
    copyFormula: "【SKU 覆盖规模与合规标准】+【中央智能直搜框】+【高频品类快捷入口】",
    pitfallNote: "搜索框必须足够醒目且位于首屏核心视觉区，避免被冗余横幅挤压。",
    defaultTone: "default",
  },
  {
    variant: "oem-dual-track",
    name: "OEM / ODM 双轨分流型",
    englishName: "Wholesale + Custom Dual-Path Hero",
    badge: "外贸工贸一体",
    badgeColor: "green",
    recommendedTag: "现货 + 定制双通道",
    sectors: ["外贸 OEM/ODM", "批发目录"],
    conversionLogic:
      "外贸买家天然分为「小批量现货试单」与「大客户贴牌定制」两类；首屏左右双轨卡同步亮出 MOQ、打样天数与工厂直供价，精准承接两类询盘。",
    bestIndustries: ["消费电子工厂", "服装/箱包 ODM", "智能家居出海", "工贸一体外贸商"],
    structureChecklist: [
      "顶部明确 ISO 认证、出厂直供与出口覆盖声明",
      "左卡「现货批发通道」：低 MOQ、快速出货、一键查现货目录",
      "右卡「OEM/ODM 定制通道」：LOGO 定制、15 天打样、专属工程对接",
      "底部锚定 CE/RoHS/FDA 与 DHL/Maersk 全球物流信任带",
    ],
    copyFormula: "【认证源头工厂定位】+【现货低 MOQ 通道 ∥ OEM/ODM 定制通道】",
    pitfallNote: "双通道卡片的 MOQ 与打样天数必须核实真实产能，避免承诺无法兑现。",
    defaultTone: "default",
  },
  {
    variant: "video-factory-tour",
    name: "云探厂视频沉浸型",
    englishName: "Virtual Factory Tour + Telemetry",
    badge: "验厂信任利器",
    badgeColor: "geekblue",
    recommendedTag: "产线实拍 + 玻璃遥测",
    sectors: ["工业制造", "外贸 OEM/ODM"],
    conversionLogic:
      "解决海外大客户无法实地验厂的核心信任障碍：以自动化产线/质检实验室实景为底，叠加毛玻璃遥测数据卡与一键播放云探厂视频入口。",
    bestIndustries: ["大型出口制造厂", "医疗洁净车间", "新能源电池/储能", "汽车 Tier-1 供应商"],
    structureChecklist: [
      "全幅静音循环产线实景（配低带宽静态首帧兜底，保障首屏性能）",
      "毛玻璃遥测数据面板：厂房面积、全检良率、自动化设备数",
      "「观看 90 秒云探厂视频」与「预约线上视频验厂」双转化按钮",
      "支持按「研发车间 / 模具产线 / 质检实验室」分切查看",
    ],
    copyFormula: "【透明工厂实力宣言】+【毛玻璃产能遥测卡】+【一键云探厂入口】",
    pitfallNote: "切勿用 AI 生成的假工厂动画，真实摄影实拍产线信任度远高于渲染图。",
    defaultTone: "dark",
  },
  {
    variant: "bento-showcase",
    name: "Bento 拼盘网格首屏",
    englishName: "Bento Showcase Grid",
    badge: "高信息密度",
    badgeColor: "blue",
    recommendedTag: "多卖点实力厂",
    sectors: ["工业制造", "企业 SaaS", "外贸 OEM/ODM"],
    conversionLogic:
      "将主价值主张卡与产品实拍、工厂实景、认证/交期深色强调卡组合成模块化 Bento 网格，满足采购、技术、财务多角色决策委员会的并行扫描。",
    bestIndustries: ["多产线实力工厂", "现代化 B2B 平台", "智能硬件/机器人", "供应链服务商"],
    structureChecklist: [
      "左侧主卡承载标题、核心定位与双 CTA",
      "右侧 2×2 错落网格分别放主打产品图、产线实拍与深色产能数据卡",
      "相邻卡片用清晰 1px 描边与明暗对比拉开视觉重心",
      "移动端自动折叠为纵向阅读流，避免小屏挤压",
    ],
    copyFormula: "【主卡核心定位】+【右侧 3 维证据：产品 + 工厂 + 量化产能】",
    pitfallNote: "右侧小卡不超过 3–4 枚，避免把整页信息硬塞进首屏。",
    defaultTone: "default",
  },
  {
    variant: "industry-pathway",
    name: "行业 / 应用场景分流型",
    englishName: "Application-Led Multi-Pathway",
    badge: "精准分流",
    badgeColor: "cyan",
    recommendedTag: "跨多行业供货",
    sectors: ["工业制造", "批发目录"],
    conversionLogic:
      "不同细分行业买家关注的认证与材质截然不同（如医疗看 ISO 13485、汽车看 IATF 16949），在首屏直接提供 4 个行业直达入口可显著提升询盘精准度。",
    bestIndustries: ["密封件/紧固件", "特种合金/塑胶材料", "洁净过滤系统", "多行业 OEM 元器件"],
    structureChecklist: [
      "顶部居中说清核心制造能力与跨行业供货背景",
      "首屏下半区直接列出 3–4 个核心应用行业/系列直达卡片",
      "每枚行业入口清晰标注适用场景或对应产品数",
      "下方紧接通用认证标准与快速询盘入口",
    ],
    copyFormula: "【通用核心部件/材料】+「选择您的应用行业，直达对应规格与认证」",
    pitfallNote: "行业入口严格基于企业真实产品分类，不堆砌未涉足的空分类。",
    defaultTone: "default",
  },
  {
    variant: "inline-rfq",
    name: "首屏嵌入式快速询价型",
    englishName: "Inline RFQ / Quick Quote Hero",
    badge: "强转化落地",
    badgeColor: "orange",
    recommendedTag: "广告投放 / 按图定制",
    sectors: ["外贸 OEM/ODM", "工业制造"],
    conversionLogic:
      "将首屏从静态「展示牌」升级为即时「转化工具」：左侧用交期、打样与品控清单建立信心，右侧直接嵌入快速询价/工程评估入口，减少一次页面跳转。",
    bestIndustries: ["CNC 精密机加工", "PCB / 钣金定制", "包材 / 服装 OEM", "Google / LinkedIn 投放落地页"],
    structureChecklist: [
      "左侧聚焦按图定制能力、最小起订量与打样周期承诺",
      "3 条勾选式确定性保障（如 24h 工程评估、全检报告、NDA 保密）",
      "右侧高亮描边快速询价/选型卡（仅保留必要字段降低填表阻力）",
      "明确提示回复时效与数据保密协议",
    ],
    copyFormula: "【按图定制/快反能力】+【明确打样与响应时效】+【右侧即时报价卡】",
    pitfallNote: "首屏快捷表单字段不超过 3–4 项，复杂长表单留给底部完整询盘区。",
    defaultTone: "default",
  },
  {
    variant: "tabbed-category",
    name: "交互分类切屏型",
    englishName: "Dynamic Category Switcher Hero",
    badge: "多产品线直达",
    badgeColor: "blue",
    recommendedTag: "品类切换 + 现货标",
    sectors: ["批发目录", "工业制造"],
    conversionLogic:
      "左侧浓缩品牌定位与双 CTA，右侧嵌入交互式产品分类 Tab 面板（如液压/传感/阀件），点击无需跳页即可实时预览该品类主推产品、现货状态与起订参数。",
    bestIndustries: ["工业流体/气动", "仪器仪表集团", "电气开关/配电", "综合机电批发"],
    structureChecklist: [
      "左侧精简 25 字内价值主张 +「查全量目录」「联系选型」双按钮",
      "右侧顶部 3–4 个核心品类切换标签（Tab）",
      "当前选中品类展示实拍图、现货/定制标签与关键规格摘要",
      "底部直达该分类详情页的快捷链接",
    ],
    copyFormula: "【综合产品线定位】+【右侧交互式品类快切橱窗】",
    pitfallNote: "品类 Tab 建议控制在 3–5 个核心大类，避免换行堆叠。",
    defaultTone: "default",
  },
  {
    variant: "lookbook-editorial",
    name: "B2B 品牌画册热点型",
    englishName: "Shoppable B2B Collection Lookbook",
    badge: "画册视觉驱动",
    badgeColor: "purple",
    recommendedTag: "服饰 / 家居 / 消费 ODM",
    sectors: ["品牌画册", "外贸 OEM/ODM"],
    conversionLogic:
      "不同于纯感性 B2C 画册，在杂志级产品大片上标注「面料克重」「可定制 Logo 位置」「阶梯 MOQ」热点标签，同时打动品牌买手的审美与采购理性。",
    bestIndustries: ["运动/功能服饰 ODM", "出海家居/灯饰", "高定包装盒", "消费电子外观定制"],
    structureChecklist: [
      "左侧编辑杂志风标题、季别/系列编号与工艺说明",
      "右侧 3:4 或 4:3 高质感系列画册大片 + 2 枚工艺/定制热点标注",
      "CTA 聚焦「索取完整 Line Sheet」与「申请免费色卡/样衣」",
      "支持无缝衔接下方「款号搜索 + 跨筛选对比」产品目录",
    ],
    copyFormula: "【系列定位与材质美学】+【画册主图 + 工艺/定制热点标注】",
    pitfallNote: "画册主图务必使用真实样衣/实拍棚拍，标注工艺参数需可核对。",
    defaultTone: "default",
  },
  {
    variant: "product-demo-split",
    name: "产品即演示交互型",
    englishName: "Product-is-the-Demo Hero",
    badge: "SaaS / IoT 标配",
    badgeColor: "cyan",
    recommendedTag: "无需预约先看界面",
    sectors: ["企业 SaaS", "工业制造"],
    conversionLogic:
      "不再逼访客填表才能看产品：左侧直击业务痛点与量化提效结果，右侧直接嵌入高保真带功能标注的产品界面/实时监控面板，让首屏本身就是 Demo。",
    bestIndustries: ["工业物联网 / MES", "企业级 AI / SaaS", "跨境供应链系统", "开发者/API 平台"],
    structureChecklist: [
      "左侧清晰定义「为谁解决什么核心流程 + 量化提效百分比」",
      "双路径 CTA：自助体验（免费试用）+ 企业通道（预约方案演示）",
      "右侧真实 UI 面板截图并附关键指标标注（非空壳模板图）",
      "底部列出集成生态或安全合规认证（SOC 2 / ISO 27001）",
    ],
    copyFormula: "【一句话品类与结果】+【自助/企业双 CTA】+【带标注真实界面卡】",
    pitfallNote: "界面示意中切忌放假乱码数据，应展示贴近买家真实业务场景的界面。",
    defaultTone: "default",
  },
  {
    variant: "asymmetric-proof",
    name: "非对称主图 + 浮动信任卡",
    englishName: "Asymmetric Hero + Floating Proof",
    badge: "差异化品牌",
    badgeColor: "green",
    recommendedTag: "高辨识度出海",
    sectors: ["品牌画册", "工业制造", "外贸 OEM/ODM"],
    conversionLogic:
      "通过 45/55 非对称比例突出产品主视觉，并在主图对角叠加 2 枚高对比微型背书浮卡（交期/良率/权威认证），打破呆板网格并把信任锚点钉在视线焦点上。",
    bestIndustries: ["出海自主品牌 B2B", "高端医疗/光学设备", "新能源储能", "高定包装/面料"],
    structureChecklist: [
      "左侧克制留白与高可读价值主张 + 双 CTA",
      "右侧占比略大的高质感主产品实拍图",
      "右上与左下各嵌 1 枚紧凑信任浮卡（如 14 天交付 / ISO 认证）",
      "底部重叠微悬浮的 3 栏核心指标带，强化层次感",
    ],
    copyFormula: "【高端定位/差异化卖点】+【产品近景实拍】+【2 枚硬核背书浮卡】",
    pitfallNote: "浮卡不得遮挡产品主体关键细节，且文字不超过 8 个字。",
    defaultTone: "default",
  },
  {
    variant: "centered",
    name: "居中极简大字型",
    englishName: "Centered Typography-First",
    badge: "极简权威",
    badgeColor: "blue",
    recommendedTag: "强品牌背书",
    sectors: ["企业 SaaS", "品牌画册"],
    conversionLogic:
      "用超大字号高对比标题与充足留白强行收敛访客注意力，零视觉干扰直击价值主张，下方衔接宽幅产品图或系统界面预览。",
    bestIndustries: ["企业级咨询", "高端科技品牌", "金融/合规服务", "设计驱动型出海"],
    structureChecklist: [
      "顶部居中极简定位胶囊",
      "1–2 行极度直白的大字 H1 + 单行机制副标题",
      "居中对齐的主次双 CTA 按钮组",
      "下方 16:9 宽幅核心产品/系统界面视觉框与信任 Logo 带",
    ],
    copyFormula: "【一句话定义品类】+【可量化结果承诺】",
    pitfallNote: "仅适合标题极其清晰的企业；若主标题抽象空洞会导致高跳出率。",
    defaultTone: "default",
  },
  {
    variant: "banner",
    name: "品牌主色通栏强调型",
    englishName: "Brand Accent Full-Width Banner",
    badge: "强视觉记忆",
    badgeColor: "geekblue",
    recommendedTag: "新品发布 / 展会专题",
    sectors: ["品牌画册", "工业制造"],
    conversionLogic:
      "整屏铺设高对比品牌主色渐变并叠细工程网格底纹，搭配反白标题与白色实心主按钮，适合品牌识别度强、强调主推系列或展会专题页的场景。",
    bestIndustries: ["展会专题页", "核心新品首发", "集团品牌主站", "能源/工业解决方案"],
    structureChecklist: [
      "品牌高对比通栏底色 + 低透明度细网格底纹",
      "纯白大字标题 + 清晰次级说明（严格校验 WCAG AA 对比度）",
      "反白实心主按钮 + 白色细描边次按钮",
      "右侧搭配简洁产品视觉或能力聚光面板",
    ],
    copyFormula: "【品牌/专题核心主张】+【一句话价值摘要】+【强对比反白 CTA】",
    pitfallNote: "品牌主色偏浅时切勿直接配白字，需由主题系统自动校准对比度。",
    defaultTone: "brand",
  },
];

/** B2B 顶部联系通栏与主导航栏模板目录（共 10 款，含外贸经典深色联系+社媒通栏、Mega Menu 与移动端抽屉菜单）。 */
export const B2B_HEADER_NAV_TEMPLATES: readonly B2bComponentTemplateItem[] = [
  {
    id: "utility-contact-social",
    category: "header",
    subGroup: "顶部联系通栏",
    name: "顶部联系信息 + 社媒图标通栏",
    englishName: "Top Utility Contact & Social Bar",
    badge: "外贸标配",
    badgeColor: "blue",
    summary:
      "深色高对比顶部信息条：左侧集中呈现外贸邮箱、WhatsApp 号码与国际直拨电话，右侧排布 FOLLOW US 与 LinkedIn / YouTube / Facebook / TikTok 方形图标按钮，买家打开网站 0 秒即可直连业务员。",
    placement: "主导航栏正上方（全站全局常驻）",
    bestFor: ["工业阀门/泵业/机械", "外贸 B2B 工厂", "出海批发商", "社媒矩阵获客站"],
    checklist: [
      "邮箱使用 `mailto:`，WhatsApp 使用 `https://wa.me/<号码>`，电话使用 `tel:`",
      "右侧社媒图标带清晰 `aria-label` 与新标签安全属性 `rel=\"noopener noreferrer\"`",
      "移动端自动收起次要电话或折叠为单行 WhatsApp + 邮箱快捷点击",
      "直接对应 SiteForge `chrome_overrides.utilityBanner` 原生字段",
    ],
    implementationNotes: "复制下方标准配置即可在新建或改版时启用深色联系社媒顶栏。",
    sampleConfig: {
      chromeOverrides: {
        utilityBanner: {
          enabled: true,
          tone: "deep",
          showSocials: true,
        },
      },
      contact: {
        email: "sales@example.com",
        whatsapp: "+86 15659808680",
        phone: "+86 17605054885",
        socials: ["linkedin", "youtube", "facebook", "tiktok"],
      },
    },
  },
  {
    id: "utility-announcement",
    category: "header",
    subGroup: "顶部联系通栏",
    name: "展会公告 / 工厂在线状态通告条",
    englishName: "Announcement & Live Factory Status Bar",
    badge: "时区信任",
    badgeColor: "green",
    summary:
      "在顶栏展示实时工厂办公状态（如 GMT+8 在线 · 2 小时内回复）或最新展会/交期公告，并附直达预约链接，消除海外买家的跨时区等待焦虑。",
    placement: "主导航栏正上方",
    bestFor: ["欧美/中东跨时区出口", "参展通知", "新品上市通告"],
    checklist: [
      "公告文案控制在 60 字符以内，避免换行撑高首屏",
      "附绿点在线状态与回复时效承诺（如 Replying within 2h）",
      "支持按语种独立配置双语/多语公告内容",
    ],
    implementationNotes: "通过 `chrome_overrides.utilityBanner.announcement` 配置多语公告。",
    sampleConfig: {
      chromeOverrides: {
        utilityBanner: {
          enabled: true,
          tone: "primary",
          announcement: {
            en: "Factory Online (GMT+8) · Fast 2h RFQ Reply",
            zh: "工厂在线 (GMT+8) · 2 小时快速响应报价",
          },
        },
      },
    },
  },
  {
    id: "utility-cert-shipping",
    category: "header",
    subGroup: "顶部联系通栏",
    name: "国际认证 + 全球物流信任顶栏",
    englishName: "Compliance & Global Logistics Top Bar",
    badge: "合规背书",
    badgeColor: "cyan",
    summary:
      "浅灰精致顶栏：左侧展示 ISO 9001 / CE / RoHS / FDA 核心合规标识，右侧显示全球发运方式（DHL / FedEx / 海运 FOB & CIF）与语言入口。",
    placement: "主导航栏正上方",
    bestFor: ["医疗/电气合规敏感行业", "标准品全球小包+整柜出口"],
    checklist: [
      "仅展示企业真实持有的认证徽章，不虚标 FDA/UL",
      "清晰标注支持的贸易条款（EXW / FOB / CIF / DDP）",
    ],
    implementationNotes: "启用浅色表面通栏并结合 `utility-industrial` 导航结构。",
    sampleConfig: {
      chromeOverrides: {
        utilityBanner: { enabled: true, tone: "surface", showSocials: false },
      },
      badges: ["ISO 9001:2015", "CE", "RoHS", "FOB / CIF Worldwide"],
    },
  },
  {
    id: "nav-utility-industrial",
    category: "header",
    subGroup: "主导航栏",
    name: "工业双层实用导航栏",
    englishName: "Two-Tier Industrial Utility Navbar",
    badge: "制造业首选",
    badgeColor: "blue",
    summary:
      "上层深色联系/社媒条 + 下层白色主导航（Logo + 6 项核心菜单 + 询盘篮 + 多语言切换 + 高对比 Get Quote 按钮），吸顶滚动始终保留询盘入口。",
    placement: "全站顶部 Sticky 吸顶",
    bestFor: ["工业装备", "阀门/传感/自动化", "重型制造企业"],
    checklist: [
      "顶层菜单项严格控制在 5–7 个，避免折行",
      "右侧保留唯一高对比主 CTA（获取报价）与语言切换器",
      "滚动吸顶时自动收起上层联系条，仅保留紧凑主导航以释放阅读空间",
    ],
    implementationNotes: "原生对应 SiteForge `headerLayout: \"utility-industrial\"`。",
    sampleConfig: { designTokens: { headerLayout: "utility-industrial" } },
  },
  {
    id: "nav-mega-menu",
    category: "header",
    subGroup: "主导航栏",
    name: "B2B 巨型多列分类下拉导航 (Mega Menu)",
    englishName: "Industrial Catalog Mega Menu",
    badge: "多产品线必配",
    badgeColor: "geekblue",
    summary:
      "悬停或点击「Products」展开宽幅多列面板：左列按应用行业索引、中列带产品缩略图展示二级分类、右列置顶「定制 OEM/ODM」与「下载 PDF 目录」。",
    placement: "主导航栏 Products 展开层",
    bestFor: ["100+ SKU 制造集团", "跨行业元器件商", "工业自动化综合厂"],
    checklist: [
      "同时提供「按产品线」与「按应用行业」双维度入口",
      "支持键盘 Esc 关闭、Tab 顺序聚焦与触屏点击展开",
      "右侧卡片放置 1 个主推新系列缩略图或 PDF 总目录下载入口",
    ],
    implementationNotes: "可搭配 `utility-industrial` 或 `split-enterprise` 主导航启用。",
    sampleConfig: {
      navigationStyle: "mega-menu-catalog",
      columns: ["By Product Family", "By Industry", "Featured & PDF Catalog"],
    },
  },
  {
    id: "nav-split-enterprise",
    category: "header",
    subGroup: "主导航栏",
    name: "企业紧凑单层导航栏",
    englishName: "Split Enterprise Single-Row Header",
    badge: "SaaS / 现代企业",
    badgeColor: "cyan",
    summary:
      "极简高效率单层布局：左侧品牌标识、中间清晰菜单、右侧集成了快捷搜索图标、语言切换器与主次双按钮（登录/预约演示或询盘）。",
    placement: "全站顶部 Sticky 吸顶",
    bestFor: ["B2B SaaS / IoT", "精密科技公司", "现代出海品牌"],
    checklist: [
      "总高度控制在 64–72px，给首屏留出最大折叠线可视区",
      "移动端自动切换为简洁汉堡抽屉 + 保留主 CTA",
    ],
    implementationNotes: "原生对应 SiteForge `headerLayout: \"split-enterprise\"`。",
    sampleConfig: { designTokens: { headerLayout: "split-enterprise" } },
  },
  {
    id: "nav-clean-floating",
    category: "header",
    subGroup: "主导航栏",
    name: "极简悬浮玻璃态导航栏",
    englishName: "Clean Floating Glass Header",
    badge: "高定通透",
    badgeColor: "blue",
    summary:
      "圆角悬浮胶囊导航栏配轻量毛玻璃背景，与全幅大图或渐变首屏无缝融合，视觉轻盈高级，适合设计感强的高客单价 B2B 品牌。",
    placement: "首屏上方悬浮吸顶",
    bestFor: ["品牌化出海企业", "高端医疗/光学", "新能源与科技解决方案"],
    checklist: [
      "滚动后自动增强背景不透明度与描边，确保正文叠加清晰可读",
      "焦点环与对比度严格满足 WCAG AA",
    ],
    implementationNotes: "原生对应 SiteForge `headerLayout: \"clean-floating\"`。",
    sampleConfig: { designTokens: { headerLayout: "clean-floating" } },
  },
  {
    id: "nav-centered-editorial",
    category: "header",
    subGroup: "主导航栏",
    name: "居中品牌画册导航栏",
    englishName: "Centered Editorial Brand Header",
    badge: "画册/服饰首选",
    badgeColor: "purple",
    summary:
      "品牌 Logo 居中强化品牌记忆，左侧排布系列/工艺/关于导航，右侧排布搜索、多语言切换与样品车/询盘篮图标。",
    placement: "全站顶部",
    bestFor: ["运动/时尚服饰 ODM", "家居/灯饰出海", "高定包装与面料"],
    checklist: [
      "左右菜单数量保持视觉平衡（各 2–3 项）",
      "移动端保持 Logo 居中、左汉堡菜单、右询盘篮的经典三段式",
    ],
    implementationNotes: "原生对应 SiteForge `headerLayout: \"centered-editorial\"`。",
    sampleConfig: { designTokens: { headerLayout: "centered-editorial" } },
  },
  {
    id: "nav-search-commerce",
    category: "header",
    subGroup: "主导航栏",
    name: "带内嵌料号搜索框的工业商城顶栏",
    englishName: "B2B Catalog Search-Integrated Header",
    badge: "分销目录标配",
    badgeColor: "orange",
    summary:
      "主导航中部直接嵌入宽幅「型号 / SKU / 参数」搜索框，右侧配「询盘篮 (含件数徽标)」与多语言下拉，让采购商在任意内页都能秒搜下一个料号。",
    placement: "全站顶部 Sticky 吸顶",
    bestFor: ["多 SKU 工业分销", "五金/紧固件/接插件", "汽配与耗材批发"],
    checklist: [
      "搜索框支持回车直搜与料号前缀实时联想",
      "询盘篮图标实时显示已加入产品数量，点击侧滑打开清单",
    ],
    implementationNotes: "适合与 `catalog-search` 首屏和 `widget-rfq-basket` 询盘篮组合使用。",
    sampleConfig: {
      headerVariant: "search-header-b2b",
      features: ["inline-sku-search", "rfq-basket-badge", "locale-dropdown"],
    },
  },
  {
    id: "nav-mobile-drawer",
    category: "header",
    subGroup: "主导航栏",
    name: "移动端侧滑多级抽屉导航菜单",
    englishName: "Mobile Slide-Out Multi-Level Drawer Menu",
    badge: "手机端标配",
    badgeColor: "green",
    summary:
      "专为移动端小屏打造的侧滑导航抽屉：顶部内置型号快捷搜索框、中部支持手风琴展开二级产品分类、底部固定多语言切换胶囊与 WhatsApp / 立即报价双 CTA。",
    placement: "移动端汉堡菜单点击展开",
    bestFor: ["所有响应式外贸独立站", "高移动端流量占比站点"],
    checklist: [
      "展开后锁定背景滚动并管理焦点陷阱，点击遮罩或按 Esc 可顺滑关闭",
      "二级分类折叠项触控高度 ≥ 44px，避免单手点错",
      "抽屉底部内置直连邮箱与 WhatsApp 按钮，缩短移动询盘路径",
    ],
    implementationNotes: "确保手机端与桌面端拥有同等完整的选品和直连体验。",
    sampleConfig: {
      navigationVariant: "mobile-slide-drawer",
      includesSearch: true,
      nestedAccordion: true,
      footerActions: ["locale-pills", "whatsapp", "request-quote"],
    },
  },
];

/** B2B 多语言、地区与结算币种切换组件模板目录（共 6 款）。 */
export const B2B_LOCALE_SWITCHER_TEMPLATES: readonly B2bComponentTemplateItem[] = [
  {
    id: "lang-dropdown-flag",
    category: "locale",
    subGroup: "多语言切换",
    name: "国旗 + 原生语种名称下拉切换器",
    englishName: "Native-Script Locale Dropdown",
    badge: "多语种首选",
    badgeColor: "blue",
    summary:
      "显示当前语种代码（如 EN / 中文），点击展开原生文字列表（English / 简体中文 / Español / Deutsch / Français / العربية / Tiếng Việt），自带对应目录路由与 hreflang 互链。",
    placement: "顶栏右上角 / 主导航右侧",
    bestFor: ["3 种以上多语种外贸站", "全球多区域 SEO/GEO 站点"],
    checklist: [
      "必须使用目标语言的原生名称（如 Español 而非 Spanish），方便当地买家识别",
      "切换后保留当前页面路径（如 `/en/products/pt-600` → `/de/products/pt-600`），不硬跳首页",
      "支持键盘上下键选择、Esc 关闭与 `aria-expanded` 状态播报",
      "阿拉伯语等 RTL 语种自动标注 `dir=\"rtl\"` 提示",
    ],
    implementationNotes: "与 SiteForge 多语种 `/sites/[tenantId]/[locale]/...` 路由和 `hreflang` 自动对齐。",
    sampleConfig: {
      component: "LocaleSwitcher",
      variant: "dropdown-flag",
      preservePath: true,
      locales: [
        { code: "en", nativeLabel: "English", region: "Global" },
        { code: "zh", nativeLabel: "简体中文", region: "China" },
        { code: "es", nativeLabel: "Español", region: "LATAM / Spain" },
        { code: "de", nativeLabel: "Deutsch", region: "DACH" },
        { code: "vi", nativeLabel: "Tiếng Việt", region: "Vietnam" },
      ],
    },
  },
  {
    id: "lang-inline-pills",
    category: "locale",
    subGroup: "多语言切换",
    name: "顶部紧凑双语 / 三语直切胶囊",
    englishName: "Inline Compact Locale Pills",
    badge: "零点击直达",
    badgeColor: "cyan",
    summary:
      "以 `EN | 中文 | ES` 紧凑胶囊直接平铺在导航栏右侧，无需展开下拉菜单，一眼看清站点支持语种，点击即切，最适合 2–3 语种独立站。",
    placement: "顶部联系栏右侧 / 主导航右侧",
    bestFor: ["中英双语站", "英/西/中三语外贸站", "移动端极简顶栏"],
    checklist: [
      "当前激活语种使用 `aria-current=\"true\"` 与高对比高亮",
      "每个按钮触控热区 ≥ 28×28px，移动端自适应放大",
      "使用标准 `<a href>` 链接而非纯 JS 跳转，利于 Googlebot 抓取全语种页面",
    ],
    implementationNotes: "SiteForge 默认双语站点已原生内置此类 SEO 友好链接切换。",
    sampleConfig: {
      component: "LocaleSwitcher",
      variant: "inline-pills",
      seoLinkMode: "anchor-hreflang",
      locales: ["en", "zh", "es"],
    },
  },
  {
    id: "lang-region-modal",
    category: "locale",
    subGroup: "多语言切换",
    name: "全球大区 + 语言 / 结算币种选择弹窗",
    englishName: "Global Region, Language & Currency Modal",
    badge: "出海大厂标配",
    badgeColor: "geekblue",
    summary:
      "点击地球图标弹出按大区（Americas / Europe / APAC / Middle East）分组的选择面板，同时支持切换页面语种与参考报价币种（USD / EUR / GBP / CNY）。",
    placement: "顶栏地球图标 / 页脚区域入口",
    bestFor: ["全球分公司/海外仓集团", "5+ 语种跨国制造企业", "多币种批发门户"],
    checklist: [
      "使用原生 `<dialog>` 或无障碍模态弹窗，焦点自动进入并支持 Esc 返回",
      "大区分组清晰，同时可联动展示对应区域的海外仓/当地销售联系信息",
    ],
    implementationNotes: "建议在拥有 5 种以上语种或海外办事处时选用。",
    sampleConfig: {
      component: "LocaleSwitcher",
      variant: "region-modal",
      regions: ["Americas (USD)", "Europe (EUR)", "Asia-Pacific (CNY/USD)", "Middle East (AED/USD)"],
    },
  },
  {
    id: "lang-floating-corner",
    category: "locale",
    subGroup: "多语言切换",
    name: "智能语种建议条 + 底部悬浮切换器",
    englishName: "Non-Intrusive Locale Suggestion Bar",
    badge: "温和引导",
    badgeColor: "green",
    summary:
      "检测到浏览器语言与当前页不一致时，在顶部或左下角弹出不打断阅读的轻提示条（如「检测到您的浏览器为 Español，是否切换至西语版？」），绝不强制重定向影响 SEO 爬虫。",
    placement: "首访顶部轻提示条 / 左下角悬浮胶囊",
    bestFor: ["拉美/欧洲小语种投放页", "自然搜索流量为主的独立站"],
    checklist: [
      "严禁按 IP 强制 302 跳转（会导致 Googlebot 无法索引其他语种）",
      "用户关闭或选择后写入轻量偏好，同一会话不反复打扰",
    ],
    implementationNotes: "完全符合 Google 多区域 SEO 规范，兼顾体验与收录。",
    sampleConfig: {
      component: "LocaleSuggestionBar",
      variant: "non-intrusive-banner",
      autoRedirect: false,
      persistDismiss: true,
    },
  },
  {
    id: "lang-currency-switcher",
    category: "locale",
    subGroup: "多语言切换",
    name: "外贸参考结算币种切换器 (USD / EUR / GBP / CNY)",
    englishName: "B2B Reference Currency Switcher",
    badge: "批发/现货实用",
    badgeColor: "orange",
    summary:
      "紧邻语言切换器的紧凑币种下拉控件：支持在 `USD ($)`、`EUR (€)`、`GBP (£)`、`CNY (¥)` 间切换参考单价与样品费显示，并标注「参考汇率，正式合同以 PI 为准」。",
    placement: "顶栏语言切换器右侧 / 现货目录顶部",
    bestFor: ["带阶梯参考价的批发站", "样品在线估价与分销目录"],
    checklist: [
      "明确提示「Reference rate only; final pricing per Proforma Invoice」避免汇率纠纷",
      "支持键盘选择并将用户币种偏好带入询盘单",
    ],
    implementationNotes: "仅在有真实参考价或样品费的站点开启，无公开价站点保持纯 RFQ 模式。",
    sampleConfig: {
      component: "CurrencySwitcher",
      currencies: ["USD", "EUR", "GBP", "CNY"],
      disclaimer: "Reference only; final settlement per PI",
    },
  },
  {
    id: "lang-footer-matrix",
    category: "locale",
    subGroup: "多语言切换",
    name: "页脚全量多语种与国家站点直达矩阵",
    englishName: "Footer Multi-Locale SEO Matrix",
    badge: "多语收录利器",
    badgeColor: "purple",
    summary:
      "在全站页脚底部铺开全部支持语种与区域分站的语义化 `<a href hreflang=\"...\">` 链接矩阵，确保搜索引擎爬虫从任意页面都能一跳发现全量语种版本。",
    placement: "全站页脚最底部版权行上方",
    bestFor: ["6–15 语种出海品牌站", "重视多语种自然搜索收录的站点"],
    checklist: [
      "每个语种链接同时携带 `lang` 与 `hreflang` 属性",
      "原生语种名称清晰排布，避免使用容易产生政治争议的单一国旗代替语言",
    ],
    implementationNotes: "与顶栏下拉切换器互补，形成完整多语种 SEO 互链闭环。",
    sampleConfig: {
      component: "FooterLocaleMatrix",
      locales: ["English", "简体中文", "Español", "Deutsch", "Français", "日本語", "العربية", "Português"],
      emitHreflangAttrs: true,
    },
  },
];

/** B2B 独立站页脚架构模板目录（共 5 款，覆盖 4 种标准页脚与跨国多办事处集团页脚）。 */
export const B2B_FOOTER_TEMPLATES: readonly B2bComponentTemplateItem[] = [
  {
    id: "footer-enterprise-4col",
    category: "footer",
    subGroup: "页脚架构",
    name: "4 列企业全览页脚",
    englishName: "4-Column Enterprise Directory Footer",
    badge: "企业标配",
    badgeColor: "blue",
    summary:
      "经典 4 栏架构：品牌简介与社媒图标 / 核心产品分类 / 公司实力与文档下载 / 工厂地址、邮箱、WhatsApp 与电话，信息全而不乱。",
    placement: "全站底部",
    bestFor: ["中大型 B2B 制造商", "多产品线企业官网"],
    checklist: [
      "底部保留完整法定公司名、工厂地址、邮箱与多语种快速入口",
      "社媒图标与顶部联系条保持一致",
    ],
    implementationNotes: "原生对应 SiteForge `footerLayout: \"enterprise-4col\"`。",
    sampleConfig: { designTokens: { footerLayout: "enterprise-4col" } },
  },
  {
    id: "footer-cta-banded",
    category: "footer",
    subGroup: "页脚架构",
    name: "顶部强转化 CTA 横幅 + 企业页脚",
    englishName: "Pre-Footer Conversion CTA Band + Footer",
    badge: "高转化推荐",
    badgeColor: "orange",
    summary:
      "在页脚正上方叠加一条高对比深色或品牌色「准备好启动定制/询价了吗？」转化横幅，承接滑到底部的全部意向访客，再衔接清晰 4 列页脚。",
    placement: "全站底部",
    bestFor: ["强询盘转化导向的 B2B 独立站", "广告落地与 OEM 站"],
    checklist: [
      "CTA 横幅重申回复时效（如 24 小时工程报价）与双按钮",
      "支持按站独立配置横幅文案与配色",
    ],
    implementationNotes: "原生对应 SiteForge `footerLayout: \"cta-banded\"`。",
    sampleConfig: {
      designTokens: { footerLayout: "cta-banded" },
      chromeOverrides: { footerCta: { enabled: true, tone: "brand" } },
    },
  },
  {
    id: "footer-minimal-editorial",
    category: "footer",
    subGroup: "页脚架构",
    name: "极简品牌画册页脚",
    englishName: "Minimal Editorial Brand Footer",
    badge: "品牌美学",
    badgeColor: "purple",
    summary:
      "大留白单层/双层精简排版：醒目品牌标识 + 横向核心导航 + 联系邮箱与社媒外链，克制高级，适合服饰/设计/咨询类高定独立站。",
    placement: "全站底部",
    bestFor: ["品牌画册站", "服饰/家居 ODM", "高端咨询与科技公司"],
    checklist: [
      "依然保留联系邮箱、隐私政策与合规版权声明",
      "移动端居中堆叠，保持极佳阅读呼吸感",
    ],
    implementationNotes: "原生对应 SiteForge `footerLayout: \"minimal-editorial\"`。",
    sampleConfig: { designTokens: { footerLayout: "minimal-editorial" } },
  },
  {
    id: "footer-compact-3col",
    category: "footer",
    subGroup: "页脚架构",
    name: "经典 3 列工业外贸页脚",
    englishName: "Compact 3-Column Export Footer",
    badge: "紧凑实用",
    badgeColor: "cyan",
    summary:
      "3 列均衡排布：左列企业资质与简介、中列核心产品与快速链接、右列外贸联系方式（邮箱 / WhatsApp / 电话 / 工厂地址），紧凑不冗长。",
    placement: "全站底部",
    bestFor: ["中小型外贸工厂", "单品类精密制造商", "快速上线独立站"],
    checklist: [
      "联系方式支持直接点击拉起邮件或 WhatsApp",
      "底部版权行附 Sitemap / Privacy / Terms 链接",
    ],
    implementationNotes: "原生对应 SiteForge `footerLayout: \"compact-3col\"`。",
    sampleConfig: { designTokens: { footerLayout: "compact-3col" } },
  },
  {
    id: "footer-global-offices",
    category: "footer",
    subGroup: "页脚架构",
    name: "制造总部 + 海外仓 / 分公司多地址页脚",
    englishName: "Global Factory & Regional Offices Footer",
    badge: "出海集团标配",
    badgeColor: "green",
    summary:
      "专为拥有国内生产基地与欧洲/北美/东南亚海外仓或办事处的出口集团设计：并列呈现总部工厂与各区域办事处地址、当地直线电话、支付/认证徽标与全语种矩阵。",
    placement: "全站底部",
    bestFor: ["跨境集团/多厂区企业", "拥有欧美海外仓或展厅的品牌商"],
    checklist: [
      "严格区分「制造工厂地址 (Factory)」与「海外仓/办事处 (Regional Office)」",
      "每个地址同步输出 `Organization / LocalBusiness` 结构化数据",
    ],
    implementationNotes: "大幅增强海外大买家对本地化售后与快速备件交付的信心。",
    sampleConfig: {
      footerVariant: "global-offices-directory",
      locations: [
        { role: "HQ & Factory", city: "Ningbo, China", phone: "+86 574 8888 0000" },
        { role: "EU Warehouse", city: "Düsseldorf, Germany", phone: "+49 211 9999 000" },
        { role: "US Sales Office", city: "Houston, TX, USA", phone: "+1 713 555 0198" },
      ],
    },
  },
];

/** 全部外壳、Banner、小组件与动效模板总计（不含 19 类全页积木）。 */
export const B2B_TOTAL_TEMPLATE_COUNT =
  B2B_BANNER_CATALOG.length +
  B2B_HEADER_NAV_TEMPLATES.length +
  B2B_LOCALE_SWITCHER_TEMPLATES.length +
  B2B_WIDGET_TEMPLATES.length +
  B2B_MOTION_TEMPLATES.length +
  B2B_FOOTER_TEMPLATES.length;

/** 模板库全部收录总数（外壳/Banner/小组件/动效 + 19 类核心页面积木 = 120）。 */
export const B2B_LIBRARY_TOTAL_COUNT =
  B2B_TOTAL_TEMPLATE_COUNT + MODULAR_BLOCK_CATALOG.length;
