/**
 * @file 路线 B 行业视觉配方库与工作区 DESIGN.md 生成器
 * @description 将原写死在 code-forge.ts 中的深海蓝阀门风格抽离为 `industrial-heavy` 配方，
 * 并扩展 5 套差异化行业视觉配方（精密光学/半导体、服装画报、医疗洁净、新能源科技、通用制造），
 * 在 Stage 1 向独立站工作区根目录写出定制 `DESIGN.md`，供 Round 1/2 编码动态读取，彻底消除跨行业同质化。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EnterpriseDossier, MediaProfile } from "@siteforge/contracts";
import { detectDossierIndustry, detectDossierSubVertical, normalizeSubVertical } from "./compile/shared";
import type { B2bDesignSkillRecipe } from "./design-skill-recipe";
import {
  renderForgeB2bPatternGuidance,
  selectForgeB2bPatterns,
  type ForgeB2bPatternSelection,
} from "./forge-b2b-pattern-library";
import {
  buildForgeSiteGovernancePlan,
  renderForgeGovernanceMarkdown,
  type ForgeCustomPageSummary,
  type ForgeSiteGovernancePlan,
} from "./forge-site-governance";

/** 独立站工作区根目录生成的定制视觉规范文件名。 */
export const FORGE_DESIGN_DOC_FILE = "DESIGN.md";

/** 路线 B 支持的 6 大差异化行业视觉配方标识。 */
export type ForgeDesignRecipeId =
  | "industrial-heavy"
  | "optics-semiconductor"
  | "apparel-editorial"
  | "medical-cleanroom"
  | "green-energy-tech"
  | "general-industrial";

/** 单个行业视觉配方的完整语义色板契约（所有主强调色均须满足 WCAG AA >= 4.5:1）。 */
export interface ForgeDesignPalette {
  strategy: string;
  primaryHex: string;
  topBarHex: string;
  footerHex: string;
  panelActiveHex: string;
  accentHex: string;
  accentDecorationHex: string;
  supportHex: string;
  surfaceHex: string;
  canvasHex: string;
  altCanvasHex: string;
  mediaStageHex: string;
  borderHex: string;
  inkHex: string;
  mutedInkHex: string;
  heroScrimCss: string;
  antiPattern: string;
}

/** 单个行业视觉配方的完整版式、排版、首屏、段落与详情页蓝图契约。 */
export interface ForgeDesignRecipe {
  id: ForgeDesignRecipeId;
  label: string;
  industryProfile: string;
  archetype: "oem-factory" | "industrial-equipment" | "architectural-editorial" | "light-custom-b2b";
  conversionTone: "direct-quote" | "consultative-authority" | "dual-funnel";
  heroOverlayStrategy: "dark-scrim" | "frosted-card" | "split-clean";
  targetDesktopHeight: string;
  palette: ForgeDesignPalette;
  typography: {
    headingFont: string;
    bodyFont: string;
    monoFont: string;
    headingStyle: string;
    headingTracking: string;
    headingSizePx: string;
  };
  surfaces: {
    cardRadius: string;
    resourceRadius: string;
    buttonRadius: string;
    cardMediaAspect: string;
    headerHeightRange: string;
    headerWordmarkPattern: string;
    headerStyleNote: string;
  };
  heroBlueprint: {
    splitRatio: string;
    compositionRule: string;
    metricsBarRule: string;
  };
  homeSectionsBlueprint: readonly string[];
  productDetailBlueprint: {
    layoutName: string;
    heroRule: string;
    workbenchRule: string;
  };
  contactLayoutNote: string;
  planGuidance: {
    headerRule: string;
    heroRule: string;
    paletteRule: string;
    sectionsRule: string;
  };
}

/** 供 DESIGN.md 渲染消费的轻量 ForgeSitePlan 子集，避免与 code-forge.ts 循环依赖。 */
export interface ForgeDesignPlanContext {
  archetype?: string;
  conversionTone?: string;
  heroOverlayStrategy?: "dark-scrim" | "frosted-card" | "split-clean";
  featuredProductSlugs?: string[];
  designSystem: {
    aesthetic: string;
    primaryHex: string;
    accentHex: string;
    singleAccentHex?: string;
    surfaceHex: string;
    canvasHex: string;
    inkHex: string;
    headingStyle: string;
  };
  homeSections?: string[];
  customPages?: ForgeCustomPageSummary[];
}

/** 6 大差异化 B2B 行业视觉配方库（`industrial-heavy` 保留原深海蓝工业阀门风格，其余 5 套完全独立分化）。 */
export const FORGE_DESIGN_RECIPES: Readonly<Record<ForgeDesignRecipeId, ForgeDesignRecipe>> = {
  "industrial-heavy": {
    id: "industrial-heavy",
    label: "重工阀门与流程流体旗舰（深海蓝冷底盘 × 工业赤红焦点）",
    industryProfile: "工业阀门、高压泵、管件法兰、油气化工流体控制、重型液压与锻铸装备",
    archetype: "oem-factory",
    conversionTone: "direct-quote",
    heroOverlayStrategy: "dark-scrim",
    targetDesktopHeight: "6,200–7,400px",
    palette: {
      strategy: "冷底盘 × 暖/高反差焦点色",
      primaryHex: "#102C3C",
      topBarHex: "#0D2533",
      footerHex: "#0C2330",
      panelActiveHex: "#183C52",
      accentHex: "#C13922",
      accentDecorationHex: "#D94932",
      supportHex: "#17668B",
      surfaceHex: "#FFFFFF",
      canvasHex: "#F1F4F5",
      altCanvasHex: "#F3F7F9",
      mediaStageHex: "#F7F9FA",
      borderHex: "#D8E0E4",
      inkHex: "#102C3C",
      mutedInkHex: "#475569",
      heroScrimCss:
        "linear-gradient(90deg, rgba(8,27,39,0.92) 0%, rgba(8,27,39,0.78) 42%, rgba(8,27,39,0.12) 100%)",
      antiPattern: "严禁「深蓝+亮蓝+浅蓝底+浅蓝标签」全冷色同质化 SaaS 观感，严禁混入额外亮蓝色（如 #2563EB/#3B82F6）",
    },
    typography: {
      headingFont: "IBM Plex Sans",
      bodyFont: "Inter",
      monoFont: "JetBrains Mono",
      headingStyle: "compact industrial sans, -0.035em tracking, uppercase technical eyebrows",
      headingTracking: "-0.035em",
      headingSizePx: "48px",
    },
    surfaces: {
      cardRadius: "0",
      resourceRadius: "8px",
      buttonRadius: "2px",
      cardMediaAspect: "4 / 3",
      headerHeightRange: "112–128px",
      headerWordmarkPattern: "BRAND | SUB（中间带 #C13922 强调色细竖线）",
      headerStyleNote:
        "双层外贸工业权威页头：上层 36–40px #0D2533 深海蓝直联工具条（仅展示档案真实邮箱、WhatsApp、电话与精简标语），下层 76–84px #FFFFFF 主栏（BRAND | SUB 分色字标 + 5–6 买方主导航 + 产品系列多列分组下拉 + 双语切换 + 矩形 #C13922 主 CTA）",
    },
    heroBlueprint: {
      splitRatio: "42%/58%",
      compositionRule:
        "42%/58% 左文右景定向渐变分权（左侧 rgba(8,27,39,0.92) → rgba(8,27,39,0.78) → 右侧 rgba(8,27,39,0.12)），让右侧 55% 以上重工阀门/产线实拍清晰亮出；Hero 内极简 4 要素：细竖线大写眉标 + 2 行 48px 紧凑 H1 + 1–2 行副标题 + 1 个克制主动作，禁塞分类芯片与暂停键",
      metricsBarRule:
        "Hero 底部无缝紧贴无框 4 列细竖线分隔大数字条（tabular-nums，前置档案实有 factoryMetrics/certifications/partnerBrands，严禁包白底圆角盒子）",
    },
    homeSectionsBlueprint: [
      "1) Hero Banner（42%/58% 左文右景定向渐变分权）+ 无框 4 栏细竖线分隔大数字条",
      "2) 产品选型中心（#FFFFFF，左标题 + 右嵌入式快搜框 → 带 #17668B 计数徽章的分类胶囊群 → 3 列直角极简产品卡 border-radius: 0, 1px solid #D8E0E4, #F7F9FA 图片舞台, 严格 2 行关键规格）",
      "3) 工况场景区（#F1F4F5，3 列 180px cover 横幅工况图卡 + 底部补充工况标签带）",
      "4) 客户案例区（#FFFFFF，交互式主从案例档案柜 Master-Detail Dossier：左 60% 主案例大图卡 + 右 40% #102C3C 深色标题 01 / N 缩略图切换列表，激活态 background: #183C52 + #D94932 左竖条）",
      "5) OEM 与制造流程区（#F3F7F9，1.1fr : 1fr 左文右大图非对称分栏 + 下方 3–5 列无框顶线编号步骤 01 / 02 / 03，#17668B 等宽序号，严禁包白框卡片）",
      "6) 制造实力与质保区（#FFFFFF，50/50 非对称分栏：左厂房实景图 + 右企业简介、认证与 3 条满宽细线目录链接）",
      "7) 技术资料与 FAQ 区（#F3F7F9，3 列 8px 微圆角 PDF 直下资源卡 + 桌面 1fr 2fr 网格 FAQ 手风琴）",
      "8) 深海蓝双栏转化收尾带（#102C3C，2fr : 1fr 竖线隔开左内嵌 InquiryForm 与右 WhatsApp/图纸快联）无缝衔接 #0C2330 3 栏精简深海蓝页脚",
    ],
    productDetailBlueprint: {
      layoutName: "工程工作台风（dqsvalve 工业精密选型工作台）",
      heroRule:
        "2 列工程主视觉：左 #F7F9FA 浅灰舞台大图与画廊（移动端 max-height: 220px），右 SKU 眉标、H1、1–2 行定位、仅 2 个最关键规格锚点（tabular-nums）、#C13922 主报价钮与 Datasheet PDF 直下钮",
      workbenchRule:
        "下半部 2fr : 1fr 工程工作台双栏：左 2fr 规格参数表（绝不泄露 verifiedSource 内部路径）、工况说明、资料直下与 FAQ；右 1fr #F3F7F9 吸顶（position: sticky）技术咨询侧栏内嵌 InquiryForm",
    },
    contactLayoutNote:
      "紧接页头使用紧凑页眉与 1.25fr 1fr 双栏网格，左侧首屏直达轻量分流 InquiryForm（支持图纸附件与 ?intent= 预选），右侧真实邮箱/WhatsApp/地址与 PDF 资质直链，链接统一使用 #102C3C 或 #C13922（严禁混入额外亮蓝）",
    planGuidance: {
      headerRule:
        "双层外贸工业权威页头（总高 112–128px）：上层 36–40px #0D2533 直联工具条（仅展示档案真实邮箱、WhatsApp、电话），下层 76–84px #FFFFFF 主栏（BRAND | SUB 分色字标 + 5–6 买方主导航含产品系列分组下拉 + 双语切换 + #C13922 主 CTA）；严禁悬浮底栏胶囊导航。",
      heroRule:
        "Hero Banner 42%/58% 左文右景定向渐变分权 + 极简 4 要素：heroHeadline 严格 2 行内（中文 ≤ 22 字，英文 ≤ 10 词，48px -0.035em），仅放细竖线大写眉标 + H1 + 1–2 行副标题 + 1 个克制主动作，底部紧贴无框 4 列细竖线大数字条。",
      paletteRule:
        "60/30/10「冷底盘 × 暖/高反差焦点色」：深海蓝主色 #102C3C + 中性冷灰白表面（#FFFFFF / #F1F4F5 / #F3F7F9，墨色 #102C3C）+ 唯一工业红橙强调色 #C13922（singleAccentHex 锁定 WCAG AA >= 4.5:1，#D94932 仅作激活竖条）+ 低饱和钢青 #17668B 仅标 01/02/03 序号与分类计数；严禁全冷色深蓝+亮蓝+浅蓝 SaaS 观感。",
      sectionsRule:
        "首页 8 段强制 5 类异构版式（一屏一形态 Anti-Card-Wall，目标桌面总高 6,200–7,400px）：1) 42%/58% 定向渐变 Hero + 无框 4 栏数字条；2) 产品选型中心（快搜 + 计数胶囊 + 3 列直角产品卡，3–6 款）；3) #F1F4F5 工况场景 180px 横幅卡；4) 交互式主从案例档案柜 Master-Detail Dossier（左 60% 主图 + 右 40% #102C3C 01/N 列表）；5) #F3F7F9 1.1fr:1fr OEM 分栏 + 无框顶线 01/02/03 步骤；6) 50/50 厂房实力分栏；7) 8px PDF 资源卡 + 1fr 2fr FAQ；8) #102C3C 2fr:1fr 双栏转化带无缝接 #0C2330 3 栏页脚（保留 Become a Reseller 入口）。",
    },
  },

  "optics-semiconductor": {
    id: "optics-semiconductor",
    label: "精密光学与半导体仪器（深曜石暗夜 × 精密钴蓝 × 校准网格）",
    industryProfile: "光学镜头、激光光电、工业视觉传感器、半导体晶圆检测、精密计量仪器与高精密电子",
    archetype: "industrial-equipment",
    conversionTone: "consultative-authority",
    heroOverlayStrategy: "split-clean",
    targetDesktopHeight: "5,600–6,800px",
    palette: {
      strategy: "曜石实验室暗基座 × 精密仪器钴蓝焦点 × 光学青标尺",
      primaryHex: "#0B1120",
      topBarHex: "#090E1A",
      footerHex: "#070B14",
      panelActiveHex: "#162038",
      accentHex: "#1D4ED8",
      accentDecorationHex: "#2563EB",
      supportHex: "#0E7490",
      surfaceHex: "#FFFFFF",
      canvasHex: "#F4F6FA",
      altCanvasHex: "#EDF1F7",
      mediaStageHex: "#F8FAFC",
      borderHex: "#D5DCE6",
      inkHex: "#0F172A",
      mutedInkHex: "#475569",
      heroScrimCss:
        "linear-gradient(100deg, rgba(11,17,32,0.92) 0%, rgba(11,17,32,0.72) 45%, rgba(11,17,32,0.18) 100%)",
      antiPattern: "严禁照搬重工深海蓝阀门配色或廉价霓虹发光渐变，坚持精密实验室仪器克制高对比度与等宽参数排版",
    },
    typography: {
      headingFont: "Sora",
      bodyFont: "Inter",
      monoFont: "JetBrains Mono",
      headingStyle: "geometric lab precision sans, -0.03em tracking, mono parameter tags",
      headingTracking: "-0.03em",
      headingSizePx: "46px",
    },
    surfaces: {
      cardRadius: "6px",
      resourceRadius: "8px",
      buttonRadius: "6px",
      cardMediaAspect: "4 / 3",
      headerHeightRange: "96–108px",
      headerWordmarkPattern: "BRAND // OPTICS（细斜杠或等宽科技标）",
      headerStyleNote:
        "精密仪器分体页头：上层 32–36px #090E1A 曜石实验室直联栏（真实邮箱/电话/技术支持语）+ 下层 66–72px #FFFFFF 主导航栏（单排买方分类下拉 + 双语切换 + #1D4ED8 6px 圆角技术选型主 CTA）",
    },
    heroBlueprint: {
      splitRatio: "50%/50%",
      compositionRule:
        "50%/50% 精密光学分屏实验台（左纯白或深曜石高对比价值主张 + 右整洁仪器/光路实拍展台，无均匀重黑遮罩），Hero 严格 4 要素：光学青 #0E7490 等宽参数眉标 + 2 行 46px H1 + 1–2 行精度/波段定位 + 1 个钴蓝主技术方案 CTA",
      metricsBarRule:
        "Hero 下方紧接 4 列 1px 校准刻度线分隔的等宽参数条（tabular-nums 突出波长/精度/洁净等级/认证，禁止圆角白盒）",
    },
    homeSectionsBlueprint: [
      "1) 50%/50% 精密分屏光学 Hero + 4 列校准刻度等宽指标条",
      "2) 参数化产品矩阵（#FFFFFF，左标题 + 右型号/波长快搜 → 带 #0E7490 计数徽章的系列筛选胶囊 → 3 列 6px 精密仪器卡，1px solid #D5DCE6，#F8FAFC 舞台，2 行等宽核心光学/传感指标）",
      "3) 光学与半导体应用场景（#F4F6FA，3 列 180px cover 实验/产线工况卡 + 适用波段/行业标签带）",
      "4) 标杆验证案例档案柜（#FFFFFF，Master-Detail 60/40：左 60% 主验证案例卡 + 右 40% #0B1120 曜石切换列表 01 / N，激活态 #162038 + #2563EB 激活条）",
      "5) 光学镀膜/标定与洁净制造流程（#EDF1F7，1fr : 1.15fr 非对称工艺分栏 + 下方无框顶线 01 / 02 / 03 #0E7490 编号校准步骤）",
      "6) 计量实验室与质量认证暗带（#0B1120 深曜石 50/50 对比分栏，白字与高对比浅灰副文，展示检测设备实拍与 ISO/CE 认证）",
      "7) 规格书 Datasheet / STEP 资料与技术 FAQ（#F4F6FA，3 列 8px PDF 规格书卡 + 1fr 2fr 技术 FAQ 手风琴）",
      "8) 深曜石双栏光学工程询盘带（#0B1120，2fr : 1fr 左内嵌 InquiryForm 支持图纸/光路规范上传 + 右工程师直联）接 #070B14 3 栏页脚",
    ],
    productDetailBlueprint: {
      layoutName: "光学与传感参数实验台（Optical Spec Bench）",
      heroRule:
        "2 列精密仪器主视觉：左 #F8FAFC 仪器多角度画廊（移动端 max-height: 220px），右型号眉标、H1、核心性能摘要、2 个核心光学/精度锚点（tabular-nums）、#1D4ED8 获取技术方案主钮与 Datasheet 下载钮",
      workbenchRule:
        "下半部 2fr : 1fr 参数工作台：左 2fr 等宽光学/电气规格表（隐藏 verifiedSource 内部路径）、应用工况与 FAQ；右 1fr #EDF1F7 吸顶工程咨询侧栏与 InquiryForm",
    },
    contactLayoutNote:
      "紧凑实验台页眉 + 1.25fr 1fr 双栏网格，左侧首屏直达支持光路图/STEP 附件上传的 InquiryForm，右侧光学工程师直联通道与可下载规格书中心",
    planGuidance: {
      headerRule:
        "精密仪器双层/分体页头（总高 96–108px）：上层 32–36px #090E1A 曜石直联栏 + 下层 66–72px #FFFFFF 导航栏（5–6 买方主导航含产品系列分组下拉 + 双语切换 + #1D4ED8 钴蓝主 CTA）；严禁底部悬浮胶囊导航。",
      heroRule:
        "50%/50% 精密光学分屏 Hero（split-clean）+ 4 列等宽校准参数条：heroHeadline 严格 2 行内（46px, -0.03em），仅保留参数眉标 + H1 + 1–2 行精度摘要 + 1 个钴蓝主动作，无冗余芯片。",
      paletteRule:
        "60/30/10「曜石暗基座 × 精密钴蓝焦点」：主暗色 #0B1120 + 纯白/实验室冷灰表面（#FFFFFF / #F4F6FA / #EDF1F7，墨色 #0F172A）+ 唯一主强调色 #1D4ED8（WCAG AA >= 4.5:1）+ 光学青 #0E7490 专用于编号与计数徽章；严禁使用阀门重工深海蓝系配色。",
      sectionsRule:
        "首页 8 段异构实验室版式（一屏一形态 Anti-Card-Wall，目标桌面总高 5,600–6,800px）：1) 50/50 精密分屏 Hero + 校准参数条；2) 参数化产品矩阵（快搜 + #0E7490 计数胶囊 + 3 列 6px 仪器卡，3–6 款）；3) #F4F6FA 光学应用场景卡；4) #0B1120 主从验证案例柜 Master-Detail Dossier；5) #EDF1F7 1fr:1.15fr 标定工艺分栏 + 无框 01/02/03 步骤；6) #0B1120 暗底 50/50 计量实验室实力带；7) 8px 规格书 PDF 卡 + 1fr 2fr FAQ；8) #0B1120 2fr:1fr 双栏询盘带接 #070B14 3 栏页脚（保留 Become a Reseller 入口）。",
    },
  },

  "apparel-editorial": {
    id: "apparel-editorial",
    label: "服装纺织与品牌画报工坊（暖石纸面 × 炭黑衬线 × 赤陶焦点）",
    industryProfile: "成衣 OEM/ODM、针织毛衣、运动服饰、鞋服箱包、功能面料与高质感家居/建筑美学定制",
    archetype: "light-custom-b2b",
    conversionTone: "dual-funnel",
    heroOverlayStrategy: "split-clean",
    targetDesktopHeight: "5,200–6,400px",
    palette: {
      strategy: "暖亚麻画册纸面 × 炭黑编辑部衬线 × 赤陶暖焦点",
      primaryHex: "#1C1917",
      topBarHex: "#292524",
      footerHex: "#1C1917",
      panelActiveHex: "#36312E",
      accentHex: "#9A3412",
      accentDecorationHex: "#C2410C",
      supportHex: "#57534E",
      surfaceHex: "#FFFDF9",
      canvasHex: "#FAF7F2",
      altCanvasHex: "#F3EDE4",
      mediaStageHex: "#F5F1EB",
      borderHex: "#E2D9CE",
      inkHex: "#1C1917",
      mutedInkHex: "#57534E",
      heroScrimCss:
        "linear-gradient(90deg, rgba(28,25,23,0.78) 0%, rgba(28,25,23,0.46) 46%, rgba(28,25,23,0.08) 100%)",
      antiPattern: "严禁套用冷硬重工蓝灰卡片墙或冰冷机械仪表风，保持高呼吸感暖纸画册、大留白与柔和圆角质感",
    },
    typography: {
      headingFont: "Playfair Display",
      bodyFont: "Plus Jakarta Sans",
      monoFont: "IBM Plex Mono",
      headingStyle: "refined editorial serif headings paired with airy humanist sans body",
      headingTracking: "-0.02em",
      headingSizePx: "50px",
    },
    surfaces: {
      cardRadius: "12px",
      resourceRadius: "12px",
      buttonRadius: "999px",
      cardMediaAspect: "4 / 5",
      headerHeightRange: "96–112px",
      headerWordmarkPattern: "BRAND · ATELIER（衬线字标 + 极简间隔符）",
      headerStyleNote:
        "画报工坊页头：上层 32px #292524 暖炭石轻盈直联栏 + 下层 72–76px #FFFDF9 象牙白主栏（衬线品牌字标 + 4–6 买方系列导航含分类分组下拉 + 胶囊双语切换 + 胶囊形 #9A3412 赤陶主 CTA）",
    },
    heroBlueprint: {
      splitRatio: "48%/52%",
      compositionRule:
        "48%/52% 暖纸画册分屏或柔和渐变 Lookbook 首屏：左侧 #FAF7F2 暖调大留白区呈现赤陶眉标 + 2 行 50px 衬线 H1 + 1–2 行面料/打样能力简介 + 1 个赤陶胶囊主行动按钮，右侧高画幅 4:5/16:10 实拍成衣/面料大片完整呈现无重黑压暗",
      metricsBarRule:
        "Hero 下方紧接极简暖灰细线分隔的 4 列工坊硬指标带（仅呈现档案实有起订量、打样天数、产能、环保认证，无厚重边框盒）",
    },
    homeSectionsBlueprint: [
      "1) 暖调画册分屏 Lookbook Hero（48%/52%）+ 极简细线 4 列工坊能力条",
      "2) 精选款式与面料画廊（#FFFDF9，左标题 + 右款号/面料快搜 → 暖调圆角分类胶囊带 #57534E 计数 → 3 列 12px 柔角 Lookbook 产品卡，4:5 画幅 #F5F1EB 摄影纸底，2 行面料克重/MOQ/工艺规格）",
      "3) 面料工艺与版型叙事（#FAF7F2，1.2fr : 1fr 杂志感非对称图文分栏 + 核心工艺标签带）",
      "4) 品牌联名与 OEM 案例画册（#FFFDF9，交互式 Master-Detail 60/40：左 60% 主成衣/项目画幅 + 右 40% #1C1917 暖炭黑切换目录 01 / N，激活态 #36312E + #C2410C 竖条）",
      "5) 打样到大货生产旅程（#F3EDE4 砂岩浅底，1.1fr : 1fr 制衣车间图文分栏 + 下方无框顶线 01 / 02 / 03 #57534E 序号步骤，绝不包白框）",
      "6) 合规工厂与可持续认证（#FFFDF9，50/50 车间与质检分栏 + OEKO-TEX / BSCI / GOTS 等实有认证与 3 条细线目录链）",
      "7) 型录 Line Sheet 与采购 FAQ（#FAF7F2，3 列 12px 电子型录 PDF 卡 + 1fr 2fr 买方 FAQ 手风琴）",
      "8) 暖炭黑双栏打样与定制收尾带（#1C1917，2fr : 1fr 左内嵌 InquiryForm 支持 Tech Pack / 版单附件上传 + 右打样顾问直联）接 #1C1917 极简 3 栏画报页脚",
    ],
    productDetailBlueprint: {
      layoutName: "工坊型录规格页（Atelier Lookbook Spec Sheet）",
      heroRule:
        "2 列画册主视觉：左 #F5F1EB 竖幅/4:5 成衣细节多图画廊（移动端 max-height: 240px），右款号眉标、衬线 H1、设计定位、2 个关键面料/起订锚点、#9A3412 申请样品/报价胶囊主钮与 Line Sheet PDF 下载钮",
      workbenchRule:
        "下半部 2fr : 1fr 定制规格台：左 2fr 尺码/面料成分/包装与洗标参数表（隐藏 verifiedSource）、适用渠道与 FAQ；右 1fr #F3EDE4 吸顶打样顾问侧栏内嵌 InquiryForm",
    },
    contactLayoutNote:
      "暖纸紧凑页眉 + 1.25fr 1fr 双栏网格，左侧首屏直达支持 Tech Pack / 工艺单附件的 InquiryForm（支持样品/OEM/经销分流），右侧打样间直联与电子型录下载",
    planGuidance: {
      headerRule:
        "画报工坊页头（总高 96–112px）：上层 32px #292524 暖炭石轻盈直联栏 + 下层 72–76px #FFFDF9 象牙白主栏（衬线品牌字标 + 4–6 买方系列导航含分类分组下拉 + 胶囊双语切换 + #9A3412 胶囊主 CTA）；严禁底部悬浮胶囊导航。",
      heroRule:
        "48%/52% 暖调画册 Lookbook 分屏 Hero（split-clean）+ 极简细线 4 列工坊能力条：heroHeadline 2 行衬线大字（50px, -0.02em），仅保留赤陶眉标 + H1 + 1–2 行面料/定制主张 + 1 个赤陶主动作，右侧成衣实拍明亮通透。",
      paletteRule:
        "60/30/10「暖亚麻画册纸面 × 炭黑衬线 × 赤陶暖焦点」：暖炭黑主色 #1C1917 + 象牙纸面与暖亚麻表面（#FFFDF9 / #FAF7F2 / #F3EDE4，墨色 #1C1917）+ 唯一赤陶主强调色 #9A3412（WCAG AA >= 4.5:1，#C2410C 仅作装饰竖条）+ 暖灰褐 #57534E 用于编号与计数；严禁套用深海蓝冷工业配色。",
      sectionsRule:
        "首页 8 段画报工坊异构版式（一屏一形态 Anti-Card-Wall，目标桌面总高 5,200–6,400px）：1) 48%/52% 暖调 Lookbook Hero + 细线 4 列能力条；2) 精选款式画廊（快搜 + 胶囊筛选 + 3 列 12px 柔角 4:5 款式卡，3–6 款）；3) #FAF7F2 1.2fr:1fr 面料与版型杂志分栏；4) #1C1917 品牌 OEM 案例主从画册 Master-Detail Dossier；5) #F3EDE4 1.1fr:1fr 车间分栏 + 无框顶线 01/02/03 打样到批量步骤；6) 50/50 工厂合规与认证分栏；7) 12px Line Sheet PDF 卡 + 1fr 2fr FAQ；8) #1C1917 2fr:1fr 双栏打样定制带接 #1C1917 3 栏极简页脚（保留 Become a Reseller 入口）。",
    },
  },

  "medical-cleanroom": {
    id: "medical-cleanroom",
    label: "医疗器械与洁净室系统（临床高白 × 深青绿 × 冰青微表面）",
    industryProfile: "医疗器械、手术临床设备、体外诊断 IVD、无菌耗材、洁净室净化过滤 HEPA 与制药装备",
    archetype: "industrial-equipment",
    conversionTone: "consultative-authority",
    heroOverlayStrategy: "frosted-card",
    targetDesktopHeight: "5,400–6,600px",
    palette: {
      strategy: "高白无菌临床表面 × 深临床青绿权威 × 医疗碧青焦点",
      primaryHex: "#0C4A52",
      topBarHex: "#093A40",
      footerHex: "#083238",
      panelActiveHex: "#125E68",
      accentHex: "#0F766E",
      accentDecorationHex: "#0D9488",
      supportHex: "#0E7490",
      surfaceHex: "#FFFFFF",
      canvasHex: "#F4FAFB",
      altCanvasHex: "#EAF5F6",
      mediaStageHex: "#F7FCFC",
      borderHex: "#CFE4E7",
      inkHex: "#0F292E",
      mutedInkHex: "#415F65",
      heroScrimCss:
        "linear-gradient(90deg, rgba(12,74,82,0.90) 0%, rgba(12,74,82,0.68) 44%, rgba(12,74,82,0.10) 100%)",
      antiPattern: "严禁压抑暗黑重工业质感或刺眼警示红橙主色，坚持临床无菌高白呼吸感与严谨合规层级",
    },
    typography: {
      headingFont: "Plus Jakarta Sans",
      bodyFont: "Source Sans 3",
      monoFont: "IBM Plex Mono",
      headingStyle: "clean clinical humanist sans, -0.025em tracking, calm regulatory clarity",
      headingTracking: "-0.025em",
      headingSizePx: "46px",
    },
    surfaces: {
      cardRadius: "10px",
      resourceRadius: "10px",
      buttonRadius: "8px",
      cardMediaAspect: "4 / 3",
      headerHeightRange: "100–112px",
      headerWordmarkPattern: "BRAND | MED（临床深青绿字标）",
      headerStyleNote:
        "洁净临床双层页头：上层 34px #093A40 临床直联与合规条（仅档案真实邮箱/电话/实有认证代码）+ 下层 72px #FFFFFF 纯白导航栏（5–6 临床买方导航含分类分组下拉 + 双语切换 + #0F766E 8px 圆角临床咨询主 CTA）",
    },
    heroBlueprint: {
      splitRatio: "50%/50%",
      compositionRule:
        "高白洁净 50%/50% 临床分屏或左侧半透明磨砂白卡（frosted-card）首屏：确保设备与洁净室实拍明亮通透，左侧极简 4 要素（合规眉标 + 2 行 46px 清晰 H1 + 1–2 行临床价值摘要 + 1 个 #0F766E 主动作），无噪点徽章堆砌",
      metricsBarRule:
        "Hero 下方紧接高白无框 4 列冰青细竖线分隔合规指标带（展示实有洁净等级、ISO 13485/CE/FDA 认证、临床覆盖等真实数字）",
    },
    homeSectionsBlueprint: [
      "1) 洁净临床 50/50（或磨砂白卡）Hero + 4 列冰青细线合规指标条",
      "2) 临床与洁净产品目录（#FFFFFF，左标题 + 右型号/标准快搜 → 带 #0E7490 计数徽章的分类胶囊 → 3 列 10px 柔和临床卡，1px solid #CFE4E7，#F7FCFC 净白图舞台，2 行核心合规与性能参数）",
      "3) 临床科室与洁净区场景（#F4FAFB，3 列 180px cover 临床/洁净室场景卡 + 适用科室/洁净等级标签带）",
      "4) 医院与合规验证案例档案柜（#FFFFFF，Master-Detail 60/40：左 60% 主验证案例 + 右 40% #0C4A52 深青切换栏 01 / N，激活态 #125E68 + #0D9488 左竖条）",
      "5) 洁净室制造与无菌验证流程（#EAF5F6，1.1fr : 1fr 洁净产线分栏 + 下方无框顶线 01 / 02 / 03 #0E7490 编号验证流程）",
      "6) 质量体系与法规合规实力（#FFFFFF，50/50 洁净车间/检测实验室分栏 + ISO 13485 / MDR / 实有认证与 3 条细线目录链）",
      "7) IFU 说明书、检测证书与临床 FAQ（#F4FAFB，3 列 10px PDF 合规文件直下卡 + 1fr 2fr FAQ 手风琴）",
      "8) 深临床青绿双栏采购咨询带（#0C4A52，2fr : 1fr 左内嵌 InquiryForm 支持注册需求/规格附件 + 右法规与采购顾问直联）接 #083238 3 栏临床页脚",
    ],
    productDetailBlueprint: {
      layoutName: "临床合规技术档案台（Clinical Technical Dossier）",
      heroRule:
        "2 列洁净主视觉：左 #F7FCFC 净白舞台产品画廊（移动端 max-height: 220px），右型号/法规眉标、H1、临床定位、2 个关键灭菌/等级/精度锚点、#0F766E 获取临床方案主钮与 IFU/CoA PDF 直下钮",
      workbenchRule:
        "下半部 2fr : 1fr 技术档案台：左 2fr 临床与性能规格表（不暴露 verifiedSource 内部路径）、合规声明、下载资料与 FAQ；右 1fr #EAF5F6 吸顶合规采购侧栏内嵌 InquiryForm",
    },
    contactLayoutNote:
      "洁净高白紧凑页眉 + 1.25fr 1fr 双栏网格，左侧首屏直达支持规格/图纸附件的 InquiryForm，右侧合规采购直联与 IFU/认证 PDF 下载中心",
    planGuidance: {
      headerRule:
        "洁净临床双层页头（总高 100–112px）：上层 34px #093A40 合规直联栏 + 下层 72px #FFFFFF 高白导航栏（5–6 买方导航含产品系列分组下拉 + 双语切换 + #0F766E 主 CTA）；严禁底部悬浮胶囊导航。",
      heroRule:
        "高白洁净 50%/50% 分屏或磨砂白卡 Hero（frosted-card）+ 4 列无框冰青细线合规指标条：heroHeadline 2 行清晰无衬线（46px, -0.025em），仅放合规眉标 + H1 + 1–2 行摘要 + 1 个主动作。",
      paletteRule:
        "60/30/10「高白临床面 × 深临床青绿 × 医疗碧青焦点」：主色 #0C4A52 + 高白与冰青表面（#FFFFFF / #F4FAFB / #EAF5F6，墨色 #0F292E）+ 唯一主强调色 #0F766E（WCAG AA >= 4.5:1）+ 临床青 #0E7490 标序号与计数；严禁使用重工深海蓝或刺眼红橙主色。",
      sectionsRule:
        "首页 8 段临床洁净异构版式（一屏一形态 Anti-Card-Wall，目标桌面总高 5,400–6,600px）：1) 洁净 Hero + 无框 4 栏合规数字条；2) 产品目录（快搜 + #0E7490 计数胶囊 + 3 列 10px 洁净卡，3–6 款）；3) #F4FAFB 临床场景 180px 横幅卡；4) #0C4A52 主从验证案例柜 Master-Detail Dossier；5) #EAF5F6 1.1fr:1fr 洁净制造分栏 + 无框顶线 01/02/03 步骤；6) 50/50 质量体系与车间分栏；7) 10px IFU/证书 PDF 卡 + 1fr 2fr FAQ；8) #0C4A52 2fr:1fr 双栏临床咨询带接 #083238 3 栏页脚（保留 Become a Reseller 入口）。",
    },
  },

  "green-energy-tech": {
    id: "green-energy-tech",
    label: "新能源与储能电力科技（森林深绿 × 阳光琥珀 × 浅青生态画布）",
    industryProfile: "储能系统 BESS、光伏组件与逆变器、充电桩、氢能电解槽、电力电气与微电网解决方案",
    archetype: "industrial-equipment",
    conversionTone: "consultative-authority",
    heroOverlayStrategy: "frosted-card",
    targetDesktopHeight: "5,800–6,900px",
    palette: {
      strategy: "深森林能源底盘 × 浅青生态画布 × 阳光琥珀主焦点",
      primaryHex: "#063729",
      topBarHex: "#042A1F",
      footerHex: "#04241B",
      panelActiveHex: "#0D4F3C",
      accentHex: "#B45309",
      accentDecorationHex: "#D97706",
      supportHex: "#0F766E",
      surfaceHex: "#FFFFFF",
      canvasHex: "#F2F8F5",
      altCanvasHex: "#E9F3EE",
      mediaStageHex: "#F5FAF7",
      borderHex: "#CCE0D6",
      inkHex: "#0A241C",
      mutedInkHex: "#3D5A50",
      heroScrimCss:
        "linear-gradient(95deg, rgba(6,55,41,0.92) 0%, rgba(6,55,41,0.74) 44%, rgba(6,55,41,0.12) 100%)",
      antiPattern: "严禁套用传统石化阀门深海蓝底盘或全蓝白 SaaS 模板，突出清洁能源森林绿稳重感与高识别琥珀 CTA",
    },
    typography: {
      headingFont: "Plus Jakarta Sans",
      bodyFont: "Inter",
      monoFont: "JetBrains Mono",
      headingStyle: "modern clean-tech geometric sans, -0.03em tracking, tabular power metrics",
      headingTracking: "-0.03em",
      headingSizePx: "48px",
    },
    surfaces: {
      cardRadius: "10px",
      resourceRadius: "10px",
      buttonRadius: "8px",
      cardMediaAspect: "4 / 3",
      headerHeightRange: "104–116px",
      headerWordmarkPattern: "BRAND | ENERGY（森林绿与琥珀分隔符字标）",
      headerStyleNote:
        "新能源科技双层页头：上层 34px #042A1F 深森林直联工具条 + 下层 74px #FFFFFF 主导航栏（5–6 买方方案与系统导航含产品系列分组下拉 + 双语切换 + #B45309 阳光琥珀圆角主 CTA）",
    },
    heroBlueprint: {
      splitRatio: "45%/55%",
      compositionRule:
        "45%/55% 清洁能源定向渐变或左磨砂卡（frosted-card）首屏：左侧呈现高对比能源方案价值主张（眉标 + 2 行 48px H1 + 1–2 行装机/效率摘要 + 1 个 #B45309 方案报价 CTA），右侧清晰展现储能柜/光伏电站实景",
      metricsBarRule:
        "Hero 下方紧接无框 4 列细竖线能源绩效数字条（tabular-nums 突出 MW/MWh 装机、循环寿命、并网认证等档案实有指标，严禁白底圆角盒）",
    },
    homeSectionsBlueprint: [
      "1) 清洁能源 45%/55%（frosted-card / 森林绿定向渐变）Hero + 无框 4 栏能源绩效条",
      "2) 模块化系统产品中心（#FFFFFF，左标题 + 右功率/容量快搜 → 带 #0F766E 计数徽章的圆角系列胶囊 → 3 列 10px 现代系统卡，1px solid #CCE0D6，#F5FAF7 图片舞台，2 行核心电气/容量规格）",
      "3) 源网荷储部署场景（#F2F8F5，3 列 180px cover 工商业/电网场景图卡 + 应用场景标签带）",
      "4) 标杆并网项目案例柜（#FFFFFF，Master-Detail 60/40：左 60% 主电站项目卡 + 右 40% #063729 深森林切换列表 01 / N，激活态 #0D4F3C + #D97706 左竖条）",
      "5) 系统集成与交钥匙交付流程（#E9F3EE，1.1fr : 1fr 智造与测试分栏 + 下方无框顶线 01 / 02 / 03 #0F766E 编号阶段）",
      "6) 超级工厂与安全测试实力（#FFFFFF，50/50 产线与热失控测试室分栏 + UL/IEC/UN38.3 实有认证与 3 条细线目录链）",
      "7) 并网认证、规格书 PDF 与工程 FAQ（#F2F8F5，3 列 10px PDF 直下资源卡 + 1fr 2fr FAQ 手风琴）",
      "8) 深森林绿双栏项目选型收尾带（#063729，2fr : 1fr 左内嵌 InquiryForm 支持负载单/图纸上传 + 右储能方案工程师直联）接 #04241B 3 栏精简页脚",
    ],
    productDetailBlueprint: {
      layoutName: "系统架构规格工作台（System Architecture Spec Bench）",
      heroRule:
        "2 列系统主视觉：左 #F5FAF7 浅青图舞台设备画廊（移动端 max-height: 220px），右型号眉标、H1、系统定位、2 个关键额定功率/容量锚点（tabular-nums）、#B45309 获取选型方案主钮与并网规格书 PDF 直下钮",
      workbenchRule:
        "下半部 2fr : 1fr 电气工作台：左 2fr 电气/热管理/保护等级参数表（不输出 verifiedSource 原始路径）、适用场景与 FAQ；右 1fr #E9F3EE 吸顶项目选型侧栏内嵌 InquiryForm",
    },
    contactLayoutNote:
      "紧凑生态页眉 + 1.25fr 1fr 双栏网格，左侧首屏直达支持负荷曲线/场地 PDF 上传的 InquiryForm，右侧能源工程师直联与认证/型录直下中心",
    planGuidance: {
      headerRule:
        "新能源双层科技页头（总高 104–116px）：上层 34px #042A1F 深森林直联条 + 下层 74px #FFFFFF 主栏（5–6 买方主导航含产品系列分组下拉 + 双语切换 + #B45309 琥珀主 CTA）；严禁底部悬浮胶囊导航。",
      heroRule:
        "45%/55% 清洁能源 Hero（frosted-card 或森林绿定向渐变）+ 无框 4 列能源绩效数字条：heroHeadline 2 行内（48px, -0.03em），仅放眉标 + H1 + 1–2 行摘要 + 1 个主动作。",
      paletteRule:
        "60/30/10「深森林能源底盘 × 浅青生态画布 × 阳光琥珀焦点」：主色 #063729 + 纯白与浅青生态表面（#FFFFFF / #F2F8F5 / #E9F3EE，墨色 #0A241C）+ 唯一主强调色 #B45309（WCAG AA >= 4.5:1，#D97706 仅作装饰竖条）+ 清洁青绿 #0F766E 专用于序号与计数；严禁使用重工深海蓝底盘或全蓝 SaaS 模板。",
      sectionsRule:
        "首页 8 段清洁能源异构版式（一屏一形态 Anti-Card-Wall，目标桌面总高 5,800–6,900px）：1) 45%/55% 能源 Hero + 无框 4 栏绩效条；2) 模块化系统产品中心（快搜 + #0F766E 计数胶囊 + 3 列 10px 系统卡，3–6 款）；3) #F2F8F5 部署场景 180px 横幅卡；4) #063729 并网案例主从档案柜 Master-Detail Dossier；5) #E9F3EE 1.1fr:1fr 集成交付分栏 + 无框顶线 01/02/03 步骤；6) 50/50 智造工厂与安全认证分栏；7) 10px 认证/规格书 PDF 卡 + 1fr 2fr FAQ；8) #063729 2fr:1fr 双栏选型带接 #04241B 3 栏页脚（保留 Become a Reseller 入口）。",
    },
  },

  "general-industrial": {
    id: "general-industrial",
    label: "精密制造与通用 B2B 工业（石墨灰底盘 × 机加工铜橙 × 铝灰表面）",
    industryProfile: "CNC 精密机加工、钣金冲压、模具注塑、紧固件五金、自动化产线、包装机械与综合 B2B 制造",
    archetype: "oem-factory",
    conversionTone: "direct-quote",
    heroOverlayStrategy: "dark-scrim",
    targetDesktopHeight: "5,800–7,000px",
    palette: {
      strategy: "石墨灰工程底盘 × 拉丝铝灰中性表面 × 机加工铜橙焦点",
      primaryHex: "#1E293B",
      topBarHex: "#151E2C",
      footerHex: "#111827",
      panelActiveHex: "#2B3B52",
      accentHex: "#C2410C",
      accentDecorationHex: "#EA580C",
      supportHex: "#334155",
      surfaceHex: "#FFFFFF",
      canvasHex: "#F4F5F7",
      altCanvasHex: "#ECEFF3",
      mediaStageHex: "#F8F9FA",
      borderHex: "#D6DCE3",
      inkHex: "#111827",
      mutedInkHex: "#4B5563",
      heroScrimCss:
        "linear-gradient(90deg, rgba(21,30,44,0.90) 0%, rgba(21,30,44,0.72) 44%, rgba(21,30,44,0.14) 100%)",
      antiPattern: "严禁全站平铺白底圆角卡片墙或套用重工深海蓝阀门配色，保持中性石墨工程克制与高对比铜橙转化焦点",
    },
    typography: {
      headingFont: "DM Sans",
      bodyFont: "Inter",
      monoFont: "JetBrains Mono",
      headingStyle: "structured engineering sans, -0.03em tracking, crisp tabular tolerances",
      headingTracking: "-0.03em",
      headingSizePx: "46px",
    },
    surfaces: {
      cardRadius: "4px",
      resourceRadius: "8px",
      buttonRadius: "4px",
      cardMediaAspect: "4 / 3",
      headerHeightRange: "106–118px",
      headerWordmarkPattern: "BRAND | MFG（石墨与铜橙分隔线字标）",
      headerStyleNote:
        "制造工程双层页头：上层 36px #151E2C 石墨直联工具条（真实邮箱/WhatsApp/电话）+ 下层 74px #FFFFFF 主栏（5–6 买方制造导航含产品系列分组下拉 + 双语切换 + #C2410C 4px 微倒角报价主 CTA）",
    },
    heroBlueprint: {
      splitRatio: "46%/54%",
      compositionRule:
        "46%/54% 左文右车间定向石墨渐变首屏（rgba(21,30,44,0.90) → rgba(21,30,44,0.14)），右侧 54% 清晰展示 CNC/模具/产线实拍，左侧极简 4 要素（铜橙细线眉标 + 2 行 46px H1 + 1–2 行公差/交付定位 + 1 个上传图纸报价主 CTA）",
      metricsBarRule:
        "Hero 下方无缝衔接无框 4 列细竖线工厂能力大数字条（tabular-nums 呈现加工公差、设备台数、认证与服务国家，禁做圆角白盒）",
    },
    homeSectionsBlueprint: [
      "1) 46%/54% 车间定向石墨渐变 Hero + 无框 4 栏制造能力条",
      "2) 产品与加工能力中心（#FFFFFF，左标题 + 右型号/工艺快搜 → 带 #334155 计数徽章的分类胶囊 → 3 列 4px 微倒角产品卡，1px solid #D6DCE3，#F8F9FA 图舞台，2 行核心公差/材质规格）",
      "3) 服务行业与典型部件（#F4F5F7，3 列 180px cover 行业场景卡 + 适用材质/行业标签带）",
      "4) 量产与定制项目档案柜（#FFFFFF，Master-Detail 60/40：左 60% 主交付案例 + 右 40% #1E293B 石墨切换列表 01 / N，激活态 #2B3B52 + #EA580C 竖条）",
      "5) 图纸到量产交付流程（#ECEFF3，1.1fr : 1fr 车间分栏 + 下方无框顶线 01 / 02 / 03 #334155 编号流程步骤）",
      "6) 加工装备与三坐标质检实力（#FFFFFF，50/50 工厂与质检室分栏 + 实有认证与 3 条细线目录链）",
      "7) 能力手册 PDF 与工程 FAQ（#F4F5F7，3 列 8px PDF 直下卡 + 1fr 2fr FAQ 手风琴）",
      "8) 石墨灰双栏图纸报价收尾带（#1E293B，2fr : 1fr 左内嵌 InquiryForm 支持 STEP/DXF/PDF 图纸上传 + 右业务工程师直联）接 #111827 3 栏页脚",
    ],
    productDetailBlueprint: {
      layoutName: "精密部件工程规格页（Precision Part Engineering Sheet）",
      heroRule:
        "2 列工程主视觉：左 #F8F9FA 零件多图舞台（移动端 max-height: 220px），右 SKU/工艺眉标、H1、简介、2 个关键材质/公差锚点（tabular-nums）、#C2410C 图纸报价主钮与规格书 PDF 下载钮",
      workbenchRule:
        "下半部 2fr : 1fr 工程规格台：左 2fr 参数与公差表（不暴露 verifiedSource 原始路径）、适用行业、资料直下与 FAQ；右 1fr #ECEFF3 吸顶报价侧栏内嵌 InquiryForm",
    },
    contactLayoutNote:
      "紧凑石墨页眉 + 1.25fr 1fr 双栏网格，左侧首屏直达支持 STEP/DXF/PDF 图纸上传的 InquiryForm，右侧销售工程师直联与能力手册下载",
    planGuidance: {
      headerRule:
        "精密制造双层页头（总高 106–118px）：上层 36px #151E2C 石墨直联条 + 下层 74px #FFFFFF 主栏（5–6 买方导航含产品系列分组下拉 + 双语切换 + #C2410C 铜橙主 CTA）；严禁底部悬浮胶囊导航。",
      heroRule:
        "46%/54% 车间定向石墨渐变 Hero + 无框 4 列能力数字条：heroHeadline 2 行内（46px, -0.03em），仅放眉标 + H1 + 1–2 行摘要 + 1 个主动作。",
      paletteRule:
        "60/30/10「石墨灰底盘 × 拉丝铝灰面 × 机加工铜橙焦点」：主色 #1E293B + 中性白与铝灰表面（#FFFFFF / #F4F5F7 / #ECEFF3，墨色 #111827）+ 唯一主强调色 #C2410C（WCAG AA >= 4.5:1，#EA580C 仅作装饰竖条）+ 钢灰 #334155 标序号与计数；严禁使用重工深海蓝底盘或全蓝 SaaS 模板。",
      sectionsRule:
        "首页 8 段制造工程异构版式（一屏一形态 Anti-Card-Wall，目标桌面总高 5,800–7,000px）：1) 46%/54% 车间 Hero + 无框 4 栏能力条；2) 产品与能力中心（快搜 + #334155 计数胶囊 + 3 列 4px 产品卡，3–6 款）；3) #F4F5F7 服务行业 180px 横幅卡；4) #1E293B 量产案例主从档案柜 Master-Detail Dossier；5) #ECEFF3 1.1fr:1fr OEM 分栏 + 无框顶线 01/02/03 步骤；6) 50/50 加工与质检实力分栏；7) 8px 能力手册 PDF 卡 + 1fr 2fr FAQ；8) #1E293B 2fr:1fr 双栏报价带接 #111827 3 栏页脚（保留 Become a Reseller 入口）。",
    },
  },
};

const SUB_VERTICAL_TO_FORGE_RECIPE: Readonly<Record<string, ForgeDesignRecipeId>> = {
  "industrial-heavy": "industrial-heavy",
  "valve-fluid": "industrial-heavy",
  "fluid-control": "industrial-heavy",
  "flow-control": "industrial-heavy",
  "process-instrumentation": "industrial-heavy",
  "industrial-sensors": "industrial-heavy",
  instrumentation: "industrial-heavy",
  "process-control": "industrial-heavy",
  "pressure-flow": "industrial-heavy",
  "heavy-machinery": "industrial-heavy",
  "hydraulic-pneumatic": "industrial-heavy",
  "foundry-forging": "industrial-heavy",
  "optics-semiconductor": "optics-semiconductor",
  "laser-photonics": "optics-semiconductor",
  "optics-vision": "optics-semiconductor",
  "semiconductor": "optics-semiconductor",
  "sensors": "optics-semiconductor",
  "electronics-oem": "optics-semiconductor",
  "apparel-editorial": "apparel-editorial",
  "activewear-odm": "apparel-editorial",
  "knitwear-atelier": "apparel-editorial",
  "apparel-odm": "apparel-editorial",
  "textile-custom": "apparel-editorial",
  "architectural-materials": "apparel-editorial",
  "architectural-editorial": "apparel-editorial",
  "architectural-lighting": "apparel-editorial",
  "medical-cleanroom": "medical-cleanroom",
  "medical-clean": "medical-cleanroom",
  "cleanroom-medical": "medical-cleanroom",
  "filtration-hvac": "medical-cleanroom",
  "green-energy-tech": "green-energy-tech",
  "new-energy-bess": "green-energy-tech",
  "solar-pv": "green-energy-tech",
  "energy-storage": "green-energy-tech",
  "ev-charging": "green-energy-tech",
  "general-industrial": "general-industrial",
  "cnc-machining": "general-industrial",
  "sheet-metal": "general-industrial",
  "injection-molding": "general-industrial",
  "hardware-oem": "general-industrial",
  "packaging-oem": "general-industrial",
  "food-beverage-machinery": "general-industrial",
  "robotics": "general-industrial",
};

const INDUSTRIAL_HEAVY_RE =
  /\b(?:valves?|ball\s+valves?|butterfly\s+valves?|gate\s+valves?|control\s+valves?|check\s+valves?|valve\s+manifolds?|pumps?|pipelines?|actuators?|flanges?|hydraulics?|forged\s+steel|api\s*6d|api\s*600|api\s*598|asme\s*b16|oil\s*&\s*gas|petrochemical)\b|阀门|球阀|蝶阀|闸阀|调节阀|截止阀|阀组|流体控制|高压泵|管线|锻钢/i;

const PROCESS_INSTRUMENTATION_RE =
  /\b(?:pressure\s*(?:and\s*(?:level|flow|temperature)\s*)?transmitters?|differential\s*pressure|flowmeters?|flow\s*meters?|level\s*transmitters?|temperature\s*transmitters?|process\s*instrumentation|process\s*control\s*instruments?|industrial\s*sensors?|industrial\s*transmitters?|coriolis\s*flow|electromagnetic\s*flow|vortex\s*flow|ultrasonic\s*level)\b|压力变送器|差压变送器|流量计|液位变送器|温度变送器|过程仪表|工业传感器|工业变送器|变送器/i;

const MEDICAL_CLEANROOM_RE =
  /\b(?:medical|surgical|clinical|diagnostic|sterile|cleanroom|hepa|iso\s*13485|ce\s*mdr|fda\s*510|hospital|dental|ivd|biotech|biosafety|laminar\s+flow|healthcare|pharmaceutical)\b|医疗|医用|手术|临床|诊断|无菌|洁净室|净化|生物安全|医疗器械|制药|体外诊断/i;

const GREEN_ENERGY_RE =
  /\b(?:solar|photovoltaic|\bpv\b|bess|energy\s+storage|lithium[\s-]ion|battery\s+packs?|inverters?|ev\s+charg|charging\s+station|wind\s+turbine|hydrogen|electrolyzer|renewable|microgrid|substation)\b|光伏|储能|新能源|锂电|电池包|逆变器|充电桩|氢能|风电|微电网|环保新材/i;

const OPTICS_SEMICONDUCTOR_RE =
  /\b(?:optics?|optical|photonics?|lasers?|lidar|spectrometers?|lenses?|interferomet|semiconductors?|wafers?|pcba?|smt\b|sensors?|transmitters?|metrology|machine\s+vision|fiber\s+optic|photodiodes?|wavelength)\b|光学|光电|激光|镜头|透镜|光纤|半导体|晶圆|传感器|变送器|光谱|机器视觉|精密仪器|电路板/i;

const APPAREL_EDITORIAL_RE =
  /\b(?:apparel|garments?|knitwear|activewear|sportswear|athleisure|denim|fashion|textiles?|fabrics?|footwear|sneakers?|jackets?|clothing|atelier|cut[\s-]and[\s-]sew|private\s+label\s+apparel)\b|服装|服饰|成衣|针织|纺织|面料|运动服|童装|女装|男装|鞋服|箱包/i;

/** 将原始子行业名称规整为小写短横线键。 */
function normalizeSubVerticalKey(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[_\s]+/g, "-");
  return cleaned || undefined;
}

/** 汇总企业档案的主行业与产品品类文本语料（刻意排除下游 `products[].applications`，避免工况词反劫持主行业配方）。 */
function buildDossierIndustryCorpus(dossier: EnterpriseDossier): string {
  return [
    dossier.industry ?? "",
    dossier.subVertical ?? "",
    ...Object.values(dossier.brandName),
    dossier.legalName,
    ...Object.values(dossier.companyProfile?.summary ?? {}),
    ...dossier.categories.flatMap((c) => [...Object.values(c.names), ...Object.values(c.descriptions ?? {})]),
    ...dossier.products.slice(0, 14).flatMap((p) => [
      ...Object.values(p.names),
      ...Object.values(p.summaries),
    ]),
  ].join(" ");
}

/**
 * 按企业档案行业、细分赛道与真实产品语料解析路线 B 差异化视觉配方。
 * 工业过程仪表/变送器/流量计/阀门流体进入 `industrial-heavy`，绝不被下游洁净室/制药/食品应用词误判为 `medical-cleanroom`。
 */
export function resolveForgeDesignRecipe(
  dossier: EnterpriseDossier,
  options?: { subVertical?: string; recipeId?: ForgeDesignRecipeId }
): ForgeDesignRecipe {
  if (options?.recipeId && Object.hasOwn(FORGE_DESIGN_RECIPES, options.recipeId)) {
    return FORGE_DESIGN_RECIPES[options.recipeId];
  }

  for (const candidate of [options?.subVertical, dossier.subVertical]) {
    const rawKey = normalizeSubVerticalKey(candidate);
    if (rawKey && Object.hasOwn(SUB_VERTICAL_TO_FORGE_RECIPE, rawKey)) {
      return FORGE_DESIGN_RECIPES[SUB_VERTICAL_TO_FORGE_RECIPE[rawKey]];
    }
    const normalized = normalizeSubVertical(candidate);
    if (normalized && normalized !== "default" && Object.hasOwn(SUB_VERTICAL_TO_FORGE_RECIPE, normalized)) {
      return FORGE_DESIGN_RECIPES[SUB_VERTICAL_TO_FORGE_RECIPE[normalized]];
    }
  }

  const corpus = buildDossierIndustryCorpus(dossier);
  const isProcessInstrumentation = PROCESS_INSTRUMENTATION_RE.test(corpus);
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const detectedSub = detectDossierSubVertical(dossier, industry);
  if (
    isProcessInstrumentation &&
    (detectedSub === "medical-clean" ||
      detectedSub === "filtration-hvac" ||
      detectedSub === "food-beverage-machinery")
  ) {
    return FORGE_DESIGN_RECIPES["industrial-heavy"];
  }
  if (detectedSub !== "default" && Object.hasOwn(SUB_VERTICAL_TO_FORGE_RECIPE, detectedSub)) {
    return FORGE_DESIGN_RECIPES[SUB_VERTICAL_TO_FORGE_RECIPE[detectedSub]];
  }

  if (industry === "apparel") {
    return FORGE_DESIGN_RECIPES["apparel-editorial"];
  }

  if (INDUSTRIAL_HEAVY_RE.test(corpus) || isProcessInstrumentation) {
    return FORGE_DESIGN_RECIPES["industrial-heavy"];
  }
  if (MEDICAL_CLEANROOM_RE.test(corpus)) return FORGE_DESIGN_RECIPES["medical-cleanroom"];
  if (GREEN_ENERGY_RE.test(corpus)) return FORGE_DESIGN_RECIPES["green-energy-tech"];
  if (OPTICS_SEMICONDUCTOR_RE.test(corpus)) return FORGE_DESIGN_RECIPES["optics-semiconductor"];
  if (APPAREL_EDITORIAL_RE.test(corpus)) return FORGE_DESIGN_RECIPES["apparel-editorial"];

  return FORGE_DESIGN_RECIPES["general-industrial"];
}

/** 根据像素采样主色（经 WCAG AA >= 4.5:1 校验）、规划与配方基线解析当前主强调色。 */
export function resolveActiveAccentHex(
  recipe: ForgeDesignRecipe,
  plan?: ForgeDesignPlanContext,
  mediaProfile?: MediaProfile
): {
  accentHex: string;
  sampledAccentAccepted: boolean;
  sampledAccentRatio: number;
  rawSampledAccent?: string;
} {
  const surfaceHex = plan?.designSystem.surfaceHex ?? recipe.palette.surfaceHex;
  const rawSampledAccent = mediaProfile?.suggestedAccentHex?.trim() || undefined;
  const sampledAccentRatio = rawSampledAccent
    ? computeHexContrastRatio(rawSampledAccent, surfaceHex)
    : 0;
  const sampledAccentAccepted =
    Boolean(rawSampledAccent) && isWcagAaCompliantHex(rawSampledAccent ?? "", surfaceHex);
  const accentHex =
    (sampledAccentAccepted && rawSampledAccent ? rawSampledAccent : undefined) ??
    plan?.designSystem.singleAccentHex ??
    plan?.designSystem.accentHex ??
    recipe.palette.accentHex;
  return { accentHex, sampledAccentAccepted, sampledAccentRatio, rawSampledAccent };
}

/** 动态协调行业配方的页头与首屏规范与已选 B2B Banner/Nav 模板，彻底消除提示词内部自相矛盾。 */
export function reconcileHeroAndHeaderForPatterns(
  recipe: ForgeDesignRecipe,
  b2bPatterns: ForgeB2bPatternSelection,
  overlayStrategy: "dark-scrim" | "frosted-card" | "split-clean"
): {
  headerHeightRange: string;
  headerSpec: string;
  heroUsesInteractiveBanner: boolean;
  heroSpec: string;
  section1Line: string;
} {
  const { banner, nav } = b2bPatterns;
  const headerHeightRange =
    nav.id === "utility-industrial"
      ? recipe.surfaces.headerHeightRange
      : nav.id === "centered-editorial"
        ? "72–84px"
        : "68–76px";
  const headerSpec =
    nav.id === "utility-industrial"
      ? recipe.surfaces.headerStyleNote
      : `${nav.name}（\`${nav.id}\`）：${nav.summary}`;

  const interactiveBanners = new Set([
    "inline-rfq",
    "catalog-search",
    "tabbed-category",
    "oem-dual-track",
    "bento-showcase",
    "carousel-fullbleed",
    "carousel-thumbs",
  ]);
  const heroUsesInteractiveBanner = interactiveBanners.has(banner.id);
  const heroSpec = banner.isCarousel
    ? `【定死要求】首页第 1 块必须为交互式多图轮播图 \`${banner.id}\`（${banner.name}，承袭本行业 ${recipe.heroBlueprint.splitRatio} 定向蒙层构图与色彩基调）：${banner.conversionLogic} 文案公式：${banner.copyFormula}`
    : heroUsesInteractiveBanner
      ? `严格按已选 B2B 首屏模板 \`${banner.id}\`（${banner.name}）编排，禁止强套静态极简 4 要素或禁用表单/分类切换：${banner.conversionLogic} 文案公式：${banner.copyFormula}`
      : `${recipe.heroBlueprint.splitRatio}（策略 \`${overlayStrategy}\`）— ${recipe.heroBlueprint.compositionRule}`;
  const section1Line = heroUsesInteractiveBanner
    ? `1) Hero Carousel（定死首页第 1 块：\`${banner.id}\` · ${banner.name}：${banner.copyFormula}）+ ${recipe.heroBlueprint.metricsBarRule}`
    : recipe.homeSectionsBlueprint[0];

  return { headerHeightRange, headerSpec, heroUsesInteractiveBanner, heroSpec, section1Line };
}

/** 构造不包含硬编码深海蓝泄露的 B2B 技能配方摘要，对齐当前行业视觉配方与像素采样主强调色。 */
export function formatSkillGuidanceForForge(
  skillRecipe: B2bDesignSkillRecipe,
  forgeRecipe: ForgeDesignRecipe,
  mediaProfile?: MediaProfile
): string {
  const palette = forgeRecipe.palette;
  const { accentHex, sampledAccentAccepted } = resolveActiveAccentHex(forgeRecipe, undefined, mediaProfile);
  const doRules = Array.from(
    new Set(skillRecipe.skillExcerpts.flatMap((item) => item.doRules).map((r) => r.trim()).filter(Boolean))
  ).slice(0, 3);
  const dontRules = Array.from(
    new Set(skillRecipe.skillExcerpts.flatMap((item) => item.dontRules).map((r) => r.trim()).filter(Boolean))
  ).slice(0, 3);
  const spacingRule = skillRecipe.skillExcerpts[0]?.spacingRule ?? "8pt baseline grid";
  const antiPatternNote = sampledAccentAccepted
    ? "严禁在主色与实拍核验主强调色之外引入杂乱多色相或低对比霓虹色"
    : palette.antiPattern;

  return [
    `【B2B外贸设计技能配方】配方=${forgeRecipe.id}（${forgeRecipe.label}）| 原型=${skillRecipe.archetype}（${skillRecipe.benchmarkRef}）| 语气=${skillRecipe.conversionTone} | 技能=${skillRecipe.skills.join(" + ")}`,
    `• 排版与控量：${forgeRecipe.typography.headingFont}/${forgeRecipe.typography.bodyFont}/${forgeRecipe.typography.monoFont}（H1 ${forgeRecipe.typography.headingSizePx} ${forgeRecipe.typography.headingTracking}，数值 tabular-nums）；首页产品卡限 ${skillRecipe.homepageProductLimit.min}-${skillRecipe.homepageProductLimit.max} 张。`,
    `• 60/30/10 ${palette.strategy}：底盘 ${palette.primaryHex}/${palette.topBarHex} + 表面 ${palette.surfaceHex}/${palette.canvasHex}/${palette.altCanvasHex} + 唯一主强调色 ${accentHex}（WCAG AA >= 4.5:1${sampledAccentAccepted ? "，实拍主色优先激活" : ""}）+ 辅助标尺 ${palette.supportHex}；${antiPatternNote}。`,
    `• 一屏一形态（Anti-Card-Wall）：严禁连续两段白底圆角卡片墙，${spacingRule}；CTA 主「${skillRecipe.primaryCtaLabel.zh} / ${skillRecipe.primaryCtaLabel.en}」、次「${skillRecipe.secondaryCtaLabel.zh} / ${skillRecipe.secondaryCtaLabel.en}」，禁用 Learn More / Submit / Best Quality。`,
    ...(doRules.length ? [`• Do：${doRules.join("; ")}。`] : []),
    ...(dontRules.length ? [`• Don't：${dontRules.join("; ")}。`] : []),
  ].join("\n");
}

/** 供 DESIGN.md 渲染消费的可选 B2B 模板选型、治理规划与媒体画像扩展上下文。 */
export interface ForgeDesignMarkdownExtras {
  b2bPatterns?: ForgeB2bPatternSelection;
  governance?: ForgeSiteGovernancePlan;
  mediaProfile?: MediaProfile;
  mediaDirectivesSummary?: string;
  tailwindV4?: boolean;
}

const SIX_HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** 将 6 位十六进制色值转为 WCAG 2.1 相对亮度（0..1），非法色值返回 null。 */
function hexRelativeLuminance(hex: string): number | null {
  if (!SIX_HEX_RE.test(hex)) return null;
  const channels = [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  ].map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/** 计算两个 6 位十六进制色值之间的 WCAG 2.1 对比度（1..21），非法输入返回 0。 */
export function computeHexContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = hexRelativeLuminance(fgHex);
  const l2 = hexRelativeLuminance(bgHex);
  if (l1 === null || l2 === null) return 0;
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** 校验强调色在白底与浅表面上是否同时满足 WCAG AA（>= 4.5:1）对比度要求。 */
export function isWcagAaCompliantHex(
  fgHex: string,
  surfaceHex = "#FFFFFF",
  minRatio = 4.5
): boolean {
  if (!SIX_HEX_RE.test(fgHex)) return false;
  const onWhite = computeHexContrastRatio(fgHex, "#FFFFFF");
  const onSurface = SIX_HEX_RE.test(surfaceHex)
    ? computeHexContrastRatio(fgHex, surfaceHex)
    : onWhite;
  return onWhite >= minRatio && onSurface >= minRatio;
}

/** 根据企业档案、行业视觉配方、B2B 模板选型与媒体画像渲染定制化的工作区 `DESIGN.md`（唯一视觉与 B2B 模式真源）。 */
export function renderForgeDesignMarkdown(
  dossier: EnterpriseDossier,
  recipe: ForgeDesignRecipe,
  plan?: ForgeDesignPlanContext,
  extras?: ForgeDesignMarkdownExtras
): string {
  const brandEn = dossier.brandName.en || dossier.legalName;
  const brandZh = dossier.brandName.zh || brandEn;
  const p = recipe.palette;
  const primaryHex = plan?.designSystem.primaryHex ?? p.primaryHex;
  const surfaceHex = plan?.designSystem.surfaceHex ?? p.surfaceHex;
  const canvasHex = plan?.designSystem.canvasHex ?? p.canvasHex;
  const inkHex = plan?.designSystem.inkHex ?? p.inkHex;

  const { accentHex, sampledAccentAccepted, sampledAccentRatio, rawSampledAccent } =
    resolveActiveAccentHex(recipe, plan, extras?.mediaProfile);
  const activeDecorationHex = sampledAccentAccepted ? accentHex : p.accentDecorationHex;
  const antiPatternNote = sampledAccentAccepted
    ? `严禁在主底盘（\`${primaryHex}\`）与实拍核验主强调色（\`${accentHex}\`）之外混入冲突多色相或低对比霓虹色。`
    : p.antiPattern;

  const aesthetic = plan?.designSystem.aesthetic ?? recipe.label;
  const headingStyle = plan?.designSystem.headingStyle ?? recipe.typography.headingStyle;
  const overlayStrategy = plan?.heroOverlayStrategy ?? recipe.heroOverlayStrategy;
  const effectivePatterns =
    extras?.b2bPatterns ?? selectForgeB2bPatterns(dossier, { mediaProfile: extras?.mediaProfile });
  const effectiveGovernance =
    extras?.governance ?? buildForgeSiteGovernancePlan(dossier, plan?.customPages ?? []);
  const governanceMarkdown = renderForgeGovernanceMarkdown(effectiveGovernance);
  const reconciled = reconcileHeroAndHeaderForPatterns(recipe, effectivePatterns, overlayStrategy);
  const homeSections = [reconciled.section1Line, ...recipe.homeSectionsBlueprint.slice(1)]
    .map((line) => `- ${line}`)
    .join("\n");
  const useTailwindV4 = Boolean(extras?.tailwindV4);
  const patternBlueprint = renderForgeB2bPatternGuidance(effectivePatterns, {
    tailwindV4: useTailwindV4,
  });
  const mediaProfile = extras?.mediaProfile;
  const sampledAccentLine = rawSampledAccent
    ? sampledAccentAccepted
      ? `- **Media Pixel-Sampled Accent (WCAG AA Verified)** — **Active Primary Accent**: \`${rawSampledAccent}\` (contrast \`${sampledAccentRatio.toFixed(2)}:1\` on \`${surfaceHex}\`; ACTIVE primary accent for CTAs, eyebrows, and key highlights, replacing recipe fallback \`${p.accentHex}\`)`
      : `- **Media Pixel-Sampled Accent Rejected (WCAG AA < 4.5:1)**: raw \`${rawSampledAccent}\` (\`${sampledAccentRatio.toFixed(2)}:1\`) fails AA contrast; retaining recipe AA baseline \`${p.accentHex}\`.`
    : null;
  const mediaProfileLines: string[] = [];
  if (mediaProfile) {
    mediaProfileLines.push(
      `- **Media Profile**: \`uniqueRealPhotos=${mediaProfile.uniqueRealPhotos}\`, \`hasHeroPhoto=${mediaProfile.hasHeroPhoto}\`, \`hasFactoryPhoto=${mediaProfile.hasFactoryPhoto}\`, \`productOrientation=${mediaProfile.productOrientation}\`${mediaProfile.visualMetaphorMode ? `, \`visualMetaphorMode=${mediaProfile.visualMetaphorMode}\`` : ""}${mediaProfile.dominantProductRatio ? `, \`dominantProductRatio=${mediaProfile.dominantProductRatio.toFixed(2)}\`` : ""}.`
    );
  }
  if (extras?.mediaDirectivesSummary?.trim()) {
    mediaProfileLines.push(
      `- **Per-Asset Framing Directives**:\n${extras.mediaDirectivesSummary
        .trim()
        .split(/\r?\n/)
        .map((line) => `  ${line}`)
        .join("\n")}`
    );
  }
  const cssEngineLine = useTailwindV4
    ? '- Tailwind v4 `@theme` Mode: author `src/app/globals.css` starting with `@import "tailwindcss";` and `@theme` semantic brand tokens, paired with `lucide-react` icons (explicit `size` / `w-4 h-4`); never use legacy `@tailwind base/components/utilities` or legacy hand-written class prefixes.'
    : "- Zero Tailwind CSS: author all styling via semantic `.sf-*` CSS classes in `src/app/globals.css`; never write `@tailwind` directives.";

  return [
    `# DESIGN.md — ${brandEn} (${brandZh})`,
    `> Single source of truth. Recipe: \`${recipe.id}\` (${recipe.label}) | Archetype: \`${plan?.archetype ?? recipe.archetype}\` | Tone: \`${plan?.conversionTone ?? recipe.conversionTone}\` | Target Desktop Height: \`${recipe.targetDesktopHeight}\`.`,
    "",
    "## 1. Color System (60/30/10 & WCAG AA >= 4.5:1)",
    `- **Chassis**: Primary \`${primaryHex}\` | TopBar \`${p.topBarHex}\` | Footer \`${p.footerHex}\` | Active Panel \`${p.panelActiveHex}\` (white/slate-200 ink)`,
    `- **Primary Active Accent**: \`${accentHex}\` (decoration: \`${activeDecorationHex}\`, recipe AA baseline: \`${p.accentHex}\`)`,
    ...(sampledAccentLine ? [sampledAccentLine] : []),
    `- **Surfaces & Ink**: support \`${p.supportHex}\` | surface \`${surfaceHex}\` | canvas \`${canvasHex}\` | alt \`${p.altCanvasHex}\` | stage \`${p.mediaStageHex}\` | border \`${p.borderHex}\` | ink \`${inkHex}\` / muted \`${p.mutedInkHex}\``,
    `- **Hero Scrim**: \`${overlayStrategy}\` — \`${p.heroScrimCss}\` | **Anti-Pattern**: ${antiPatternNote}`,
    "",
    "## 2. Typography, Surfaces & Mobile 375px UX",
    `- **Fonts (Offline-Safe)**: Heading \`${recipe.typography.headingFont}\` (\`${recipe.typography.headingSizePx}\`, \`${recipe.typography.headingTracking}\`, ${headingStyle}), Body \`${recipe.typography.bodyFont}\`, Mono \`${recipe.typography.monoFont}\` (\`tabular-nums\`).`,
    `- **Geometry**: card \`border-radius: ${recipe.surfaces.cardRadius}\`, \`1px solid ${p.borderHex}\`, stage \`${p.mediaStageHex}\`, aspect \`${recipe.surfaces.cardMediaAspect}\` | resource \`border-radius: ${recipe.surfaces.resourceRadius}\` | button \`border-radius: ${recipe.surfaces.buttonRadius}\`.`,
    "- **Mobile 375px Product Card**: Under `@media (max-width: 640px)`, use `display: grid; grid-template-columns: 100px minmax(0, 1fr); align-items: start; gap: 12px;` with fixed `width: 100px; height: 100px; flex-shrink: 0; align-self: start; overflow: hidden;` (never rely solely on `aspect-ratio` inside `align-items: stretch`).",
    "- **Mobile 375px UX**: Collapse top contact utility bar into drawer so mobile header height stays `<= 68px`, hide the wordmark divider together with the wordmark subtitle (never leave an orphaned `|` divider on mobile), and hamburger NEVER clips off right edge; compact hero carousel so Slide 1 primary CTA is above the 812px fold; keep `FloatingConsultOrb` `44–48px` with `padding-bottom: 84px` on mobile `<main>`/`<footer>`; use distinct above-the-fold CTA labels (never repeat the same phrase 3×).",
    "",
    "## 3. Header, Hero & Footer (Reconciled with Selected B2B Patterns)",
    `- **Header (${reconciled.headerHeightRange}, Nav \`${effectivePatterns.nav.id}\`)**: ${reconciled.headerSpec} | Wordmark: ${recipe.surfaces.headerWordmarkPattern}. Min tap target \`min-width: 44px; min-height: 44px;\`; never clip mobile contacts with \`white-space: nowrap; overflow: hidden;\`.`,
    `- **Hero (Banner \`${effectivePatterns.banner.id}\`)**: ${reconciled.heroSpec} | Metrics: ${recipe.heroBlueprint.metricsBarRule}`,
    `- **Footer**: 3-column compact footer on \`${p.footerHex}\` with PDF direct links and \`Become a Reseller\` (\`/{locale}/contact?intent=reseller\`). No desktop floating bottom capsule nav.`,
    "",
    "## 4. B2B Component Pattern Blueprint (Single Source of Truth)",
    patternBlueprint,
    "",
    "## 5. Product Image Anti-Crop & `<picture>` Media Contract",
    `- **\`getMediaRenderProps()\` + \`<picture>\`**: Render \`<picture>\` (\`avifSrc\` + \`webpSrc\` + \`<img>\`) with \`objectFit\` & \`objectPosition\` from \`src/lib/dossier.ts\`. Standalone product images MUST use stage \`${p.mediaStageHex}\` + \`object-fit: contain; padding: 12px;\`; reserve \`object-fit: cover\` ONLY for wide factory/scene banners. Never use A4 PDF catalog pages as Hero.`,
    ...mediaProfileLines,
    "",
    "## 6. Locked Site-Wide Governance (Carousel #1, <=2 Image Reuse & Planned Section Matrix)",
    governanceMarkdown,
    "",
    "## 7. Homepage Visual Cadence Reference (Filtered by Locked Section Matrix Above)",
    homeSections,
    "",
    "## 8. Product Detail, Contact, Inquiry & Guardrails",
    `- **Product Detail (${recipe.productDetailBlueprint.layoutName})**: ${recipe.productDetailBlueprint.heroRule} | ${recipe.productDetailBlueprint.workbenchRule}`,
    `- **Contact & Inquiry**: ${recipe.contactLayoutNote} | POST \`process.env.NEXT_PUBLIC_INQUIRY_ENDPOINT || "/api/inquiries"\` (\`application/json\` or \`multipart/form-data\`, required \`fullName\`/\`email\`/\`requirements\` + \`tenantId\`/\`locale\`/empty \`company_website_fax\`). Render a **custom localized file-upload button** paired with hidden \`<input type="file">\` (never leak raw browser Chinese \`选择文件\` on \`/en/\`).`,
    cssEngineLine,
    "- Consume `getValueProposition(locale)`, `getSectionCopy(blockKey, locale)`, `getRfqCopy(locale)` from `src/lib/dossier.ts`; zero external font CDNs/URLs; strict SSOT; never show raw `verifiedSource` paths.",
    "",
  ].join("\n");
}

/** 将定制化 `DESIGN.md` 写入路线 B 独立站工作区根目录（`<siteDir>/DESIGN.md`）。 */
export function writeForgeDesignMarkdown(
  siteDir: string,
  dossier: EnterpriseDossier,
  recipe: ForgeDesignRecipe,
  plan?: ForgeDesignPlanContext,
  extras?: ForgeDesignMarkdownExtras
): { filePath: string; content: string } {
  mkdirSync(siteDir, { recursive: true });
  const filePath = join(siteDir, FORGE_DESIGN_DOC_FILE);
  const content = renderForgeDesignMarkdown(dossier, recipe, plan, extras);
  writeFileSync(filePath, content, "utf8");
  return { filePath, content };
}

/** 从路线 B 独立站工作区根目录读取已生成的 `DESIGN.md`，不存在时返回 null。 */
export function readForgeDesignMarkdown(siteDir: string): string | null {
  const filePath = join(siteDir, FORGE_DESIGN_DOC_FILE);
  if (!existsSync(filePath)) return null;
  try {
    const content = readFileSync(filePath, "utf8").trim();
    return content || null;
  } catch {
    return null;
  }
}
