/**
 * @file B2B 外贸设计技能配方引擎（Design Skill Recipe Engine）
 * @description 将企业档案按「细分赛道 × 买家决策链长度」路由至 4 大外贸标杆商业原型，
 * 并动态读取本地 `.agents/skills/<skill>/{DESIGN.md,SKILL.md}` 提炼精简的 60/30/10 配色、
 * 8pt 间距节律与 Do/Don't 约束，供路线 A 与路线 B 建站规划/编码共享消费。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { EnterpriseDossier } from "@siteforge/contracts";
import {
  detectDossierIndustry,
  detectDossierSubVertical,
  normalizeSubVertical,
} from "./compile/shared";
import { findSiteForgeRoot } from "./workspace-layout";

/** 四大 B2B 外贸独立站标杆商业原型。 */
export type B2bExportArchetype =
  | "oem-factory"
  | "industrial-equipment"
  | "architectural-editorial"
  | "light-custom-b2b";

/** 买家决策链对应的转化语气与漏斗策略。 */
export type B2bConversionTone =
  | "direct-quote"
  | "consultative-authority"
  | "dual-funnel";

/** 单个设计技能提炼出的精简规范摘录。 */
export interface B2bSkillExcerpt {
  skill: string;
  colorRule: string;
  spacingRule: string;
  doRules: string[];
  dontRules: string[];
}

/** 工业外贸「冷底盘 × 暖/高反差焦点色」色板指导契约。 */
export interface B2bPaletteGuidance {
  strategy: string;
  darkChassisHexes: string[];
  neutralSurfaceHexes: string[];
  primaryAccentHexes: string[];
  subtleSupportHex: string;
  antiPattern: string;
}

/** 面向路线 A 与路线 B 建站流水线的 B2B 设计技能配方契约。 */
export interface B2bDesignSkillRecipe {
  archetype: B2bExportArchetype;
  conversionTone: B2bConversionTone;
  benchmarkRef: string;
  skills: string[];
  recommendedFonts: { heading: string; body: string; mono: string };
  heroOverlayStrategy: "dark-scrim" | "frosted-card" | "split-clean";
  homepageProductLimit: { min: number; max: number };
  primaryCtaLabel: { zh: string; en: string };
  secondaryCtaLabel: { zh: string; en: string };
  paletteGuidance?: B2bPaletteGuidance;
  skillExcerpts: B2bSkillExcerpt[];
  promptSummary: string;
}

interface ArchetypeBlueprint {
  archetype: B2bExportArchetype;
  conversionTone: B2bConversionTone;
  benchmarkRef: string;
  skills: readonly string[];
  recommendedFonts: { heading: string; body: string; mono: string };
  heroOverlayStrategy: "dark-scrim" | "frosted-card" | "split-clean";
  homepageProductLimit: { min: number; max: number };
  primaryCtaLabel: { zh: string; en: string };
  secondaryCtaLabel: { zh: string; en: string };
  paletteGuidance: B2bPaletteGuidance;
}

const ARCHETYPE_BLUEPRINTS: Record<B2bExportArchetype, ArchetypeBlueprint> = {
  "oem-factory": {
    archetype: "oem-factory",
    conversionTone: "direct-quote",
    benchmarkRef: "Fictiv / DQS Valve (OEM/ODM Contract Manufacturing)",
    skills: ["corporate", "clean", "bento"],
    recommendedFonts: {
      heading: "IBM Plex Sans",
      body: "Inter",
      mono: "JetBrains Mono",
    },
    heroOverlayStrategy: "dark-scrim",
    homepageProductLimit: { min: 3, max: 6 },
    primaryCtaLabel: {
      zh: "上传图纸获取工程报价",
      en: "Get Engineering Quote",
    },
    secondaryCtaLabel: {
      zh: "下载工艺与 ISO 资质",
      en: "Download Specs & ISO",
    },
    paletteGuidance: {
      strategy: "冷底盘 × 暖/高反差焦点色",
      darkChassisHexes: ["#102C3C", "#0D2533"],
      neutralSurfaceHexes: ["#FFFFFF", "#F1F4F5", "#F3F7F9"],
      primaryAccentHexes: ["#D94932", "#EA580C"],
      subtleSupportHex: "#17668B",
      antiPattern: "禁止「深蓝+亮蓝+浅蓝底+浅蓝标签」全冷色同质化 SaaS 观感",
    },
  },
  "industrial-equipment": {
    archetype: "industrial-equipment",
    conversionTone: "consultative-authority",
    benchmarkRef: "Formlabs / Kempower (Industrial Equipment & Systems)",
    skills: ["premium", "spacious", "impeccable"],
    recommendedFonts: {
      heading: "Plus Jakarta Sans",
      body: "Inter",
      mono: "JetBrains Mono",
    },
    heroOverlayStrategy: "frosted-card",
    homepageProductLimit: { min: 3, max: 6 },
    primaryCtaLabel: {
      zh: "获取技术方案与选型报价",
      en: "Request Technical Proposal",
    },
    secondaryCtaLabel: {
      zh: "下载规格书与参数手册",
      en: "Get Spec Sheet & Pricing",
    },
    paletteGuidance: {
      strategy: "冷底盘 × 暖/高反差焦点色",
      darkChassisHexes: ["#102C3C", "#0F172A"],
      neutralSurfaceHexes: ["#FFFFFF", "#F1F4F5", "#F3F7F9"],
      primaryAccentHexes: ["#D94932", "#EA580C", "#B45309"],
      subtleSupportHex: "#17668B",
      antiPattern: "禁止「深蓝+亮蓝+浅蓝底+浅蓝标签」全冷色同质化 SaaS 观感",
    },
  },
  "architectural-editorial": {
    archetype: "architectural-editorial",
    conversionTone: "consultative-authority",
    benchmarkRef: "Deltalight (Architectural Materials & Design Projects)",
    skills: ["editorial", "refined", "glassmorphism"],
    recommendedFonts: {
      heading: "DM Sans",
      body: "Inter",
      mono: "IBM Plex Mono",
    },
    heroOverlayStrategy: "dark-scrim",
    homepageProductLimit: { min: 3, max: 6 },
    primaryCtaLabel: {
      zh: "咨询项目顾问并申请样块",
      en: "Consult Project Team",
    },
    secondaryCtaLabel: {
      zh: "下载 CAD / BIM 与型录",
      en: "Download CAD / BIM Package",
    },
    paletteGuidance: {
      strategy: "冷中性底盘 × 克制暖建筑强调色",
      darkChassisHexes: ["#111827", "#1C1917"],
      neutralSurfaceHexes: ["#FFFFFF", "#F5F5F4", "#F1F4F5"],
      primaryAccentHexes: ["#B45309", "#9A3412"],
      subtleSupportHex: "#475569",
      antiPattern: "禁止「深蓝+亮蓝+浅蓝底+浅蓝标签」全冷色同质化 SaaS 观感与多色拼贴",
    },
  },
  "light-custom-b2b": {
    archetype: "light-custom-b2b",
    conversionTone: "dual-funnel",
    benchmarkRef: "Packhelp (Light-Custom Packaging & ODM B2B)",
    skills: ["contemporary", "clean", "bento"],
    recommendedFonts: {
      heading: "Outfit",
      body: "Inter",
      mono: "JetBrains Mono",
    },
    heroOverlayStrategy: "split-clean",
    homepageProductLimit: { min: 3, max: 6 },
    primaryCtaLabel: {
      zh: "提交定制需求获取报价",
      en: "Start Custom Brief",
    },
    secondaryCtaLabel: {
      zh: "申请实物样品套装",
      en: "Request Sample Kit",
    },
    paletteGuidance: {
      strategy: "冷白灰底盘 × 高识别暖主强调色",
      darkChassisHexes: ["#102C3C", "#1E293B"],
      neutralSurfaceHexes: ["#FFFFFF", "#F3F7F9", "#F8FAFC"],
      primaryAccentHexes: ["#EA580C", "#D94932"],
      subtleSupportHex: "#17668B",
      antiPattern: "禁止「深蓝+亮蓝+浅蓝底+浅蓝标签」全冷色同质化 SaaS 观感",
    },
  },
};

const BUILTIN_SKILL_FALLBACKS: Record<string, Omit<B2bSkillExcerpt, "skill">> = {
  corporate: {
    colorRule:
      "60/30/10 中性白灰底（surface #FFFFFF, ink #111827）+ 单一品牌主强调色（参考 primary #3B82F6）",
    spacingRule: "8pt baseline grid (sm 8px / md 16px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "keep interaction states explicit",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid decorative motion without purpose",
      "avoid mixing multiple visual metaphors",
    ],
  },
  clean: {
    colorRule:
      "高留白极简中性面（surface #FFFFFF, ink #111827）+ 克制单一强调色减少视觉噪音",
    spacingRule: "8pt baseline grid (sm 8px / md 16px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "keep interaction states explicit",
      "design for empty/loading/error states",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid decorative motion without purpose",
      "avoid ambiguous labels",
    ],
  },
  bento: {
    colorRule:
      "模块化柔和中性卡片对比（subtle surface contrast, ink #111827）+ 统一品牌主强调色",
    spacingRule: "4/8/12/16/24/32 scale (sm 4px / md 8px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "keep interaction states explicit",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid ambiguous labels",
    ],
  },
  premium: {
    colorRule:
      "精密硬件中性画布（surface #FFFFFF, ink #111827）+ 优先取自产品物理色的单一强调色",
    spacingRule: "4/8/12/16/24/32 scale (sm 4px / md 8px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "keep interaction states explicit",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid ambiguous labels",
    ],
  },
  spacious: {
    colorRule:
      "大留白呼吸感中性色盘（surface #FFFFFF, ink #111827）+ 克制主品牌色",
    spacingRule: "8pt baseline grid (sm 8px / md 16px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "ensure responsive behavior by default",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid decorative motion without purpose",
      "avoid mixing multiple visual metaphors",
    ],
  },
  impeccable: {
    colorRule:
      "高对比明暗区块交替（surface #FFFFFF, ink #111827）+ 清晰高识别品牌强调色（参考 #CC8800）",
    spacingRule: "4/8/12/16/24/32 scale (sm 4px / md 8px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "keep interaction states explicit",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid ambiguous labels",
    ],
  },
  editorial: {
    colorRule:
      "低饱和黑白灰画册基调（primary #111111, secondary #f1f1f1, surface #FFFFFF）+ 克制单点缀色",
    spacingRule: "8pt baseline grid (sm 8px / md 16px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "ensure responsive behavior by default",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid ambiguous labels",
    ],
  },
  refined: {
    colorRule:
      "克制建筑感单色中性基底（surface #FFFFFF, ink #111827）+ 极简单一品牌强调色",
    spacingRule: "4/8/12/16/24/32 scale (sm 4px / md 8px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "keep interaction states explicit",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid ambiguous labels",
    ],
  },
  glassmorphism: {
    colorRule:
      "轻透毛玻璃悬浮导航与叠层底卡（surface #FFFFFF, ink #141414）+ 单一强调色保障清晰对比",
    spacingRule: "comfortable 8pt rhythm (sm 8px / md 16px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "keep interaction states explicit",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid decorative motion without purpose",
      "avoid mixing multiple visual metaphors",
    ],
  },
  contemporary: {
    colorRule:
      "现代极简冷白灰画布（surface #FFFFFF, ink #111827）+ 单一高识别主行动按钮强调色",
    spacingRule: "comfortable 8pt rhythm (sm 8px / md 16px, radius 4px/8px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "keep interaction states explicit",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid ambiguous labels",
    ],
  },
};

const SUB_VERTICAL_TO_ARCHETYPE: Record<string, B2bExportArchetype> = {
  "cnc-machining": "oem-factory",
  "electronics-oem": "oem-factory",
  "valve-fluid": "oem-factory",
  "fluid-control": "oem-factory",
  "sheet-metal": "oem-factory",
  "injection-molding": "oem-factory",
  "hardware-oem": "oem-factory",
  "oem-factory": "oem-factory",
  "laser-photonics": "industrial-equipment",
  "optics-vision": "industrial-equipment",
  "new-energy-bess": "industrial-equipment",
  "medical-clean": "industrial-equipment",
  "filtration-hvac": "industrial-equipment",
  "food-beverage-machinery": "industrial-equipment",
  "industrial-equipment": "industrial-equipment",
  instrumentation: "industrial-equipment",
  sensors: "industrial-equipment",
  robotics: "industrial-equipment",
  "architectural-materials": "architectural-editorial",
  "knitwear-atelier": "architectural-editorial",
  "architectural-editorial": "architectural-editorial",
  lighting: "architectural-editorial",
  "architectural-lighting": "architectural-editorial",
  "doors-windows": "architectural-editorial",
  "packaging-oem": "light-custom-b2b",
  "activewear-odm": "light-custom-b2b",
  "light-custom-b2b": "light-custom-b2b",
  "apparel-odm": "light-custom-b2b",
  "textile-custom": "light-custom-b2b",
};

const ARCHITECTURAL_CORPUS_RE =
  /\b(?:architectural\s+lighting|luminaire|fenestration|curtain\s+wall|commercial\s+furniture|sintered\s+stone|porcelain\s+slabs?|terrazzo|travertine|marble\s+slabs?|facade\s+panels?)\b|建筑照明|灯具|系统门窗|幕墙|商业家具|岩板|石材|瓷砖|水磨石/i;

const LIGHT_CUSTOM_CORPUS_RE =
  /\b(?:packaging|rigid\s+box|gift\s+box|corrugated|molded[- ]pulp|activewear|sportswear|athleisure|apparel|garment|textile|custom\s+merch)\b|包装|礼盒|彩盒|纸塑|运动服|服饰|服装|纺织|礼品定制/i;

const OEM_FACTORY_CORPUS_RE =
  /\b(?:cnc|machining|sheet\s+metal|stamping|die[- ]casting|injection\s+molding|pcba?|smt\b|valves?|fasteners?|oem\s+parts?)\b|数控|机加工|钣金|冲压|压铸|注塑|开模|五金|汽配|阀门|电路板/i;

/** 将原始子行业字符串规整为小写短横线格式，便于跨表查找。 */
function normalizeRawSubVerticalKey(value?: string): string | undefined {
  if (!value) return undefined;
  const key = value.trim().toLowerCase().replace(/[_\s]+/g, "-");
  return key || undefined;
}

/** 结合显式子行业、档案自动识别与行业兜底规则，判定 B2B 外贸标杆商业原型。 */
function resolveExportArchetype(
  dossier: EnterpriseDossier,
  explicitSubVertical?: string
): B2bExportArchetype {
  const candidates = [explicitSubVertical, dossier.subVertical];
  for (const raw of candidates) {
    const rawKey = normalizeRawSubVerticalKey(raw);
    if (rawKey && SUB_VERTICAL_TO_ARCHETYPE[rawKey]) {
      return SUB_VERTICAL_TO_ARCHETYPE[rawKey];
    }
    const normalized = normalizeSubVertical(raw);
    if (normalized && normalized !== "default" && SUB_VERTICAL_TO_ARCHETYPE[normalized]) {
      return SUB_VERTICAL_TO_ARCHETYPE[normalized];
    }
  }

  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const detectedSub = detectDossierSubVertical(dossier, industry);
  if (detectedSub !== "default" && SUB_VERTICAL_TO_ARCHETYPE[detectedSub]) {
    return SUB_VERTICAL_TO_ARCHETYPE[detectedSub];
  }

  const corpus = [
    ...Object.values(dossier.brandName),
    dossier.legalName,
    ...Object.values(dossier.companyProfile?.summary ?? {}),
    ...dossier.categories.flatMap((c) => Object.values(c.names)),
    ...dossier.products.slice(0, 10).flatMap((p) => [
      ...Object.values(p.names),
      ...Object.values(p.summaries),
    ]),
  ].join(" ");

  if (ARCHITECTURAL_CORPUS_RE.test(corpus)) return "architectural-editorial";
  if (industry === "apparel" || LIGHT_CUSTOM_CORPUS_RE.test(corpus)) {
    return "light-custom-b2b";
  }
  if (industry === "components" || OEM_FACTORY_CORPUS_RE.test(corpus)) {
    return "oem-factory";
  }
  return "industrial-equipment";
}

/** 从 Markdown 文本的指定二级标题段提取无序列表条目。 */
function extractMarkdownBullets(markdown: string, heading: string): string[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const target = heading.trim().toLowerCase();
  const items: string[] = [];
  let inSection = false;
  for (const line of lines) {
    const headingMatch = line.match(/^##\s+(.+?)\s*$/);
    if (headingMatch) {
      if (inSection) break;
      if (headingMatch[1].trim().toLowerCase() === target) {
        inSection = true;
      }
      continue;
    }
    if (!inSection) continue;
    const bullet = line.match(/^\s*[-*]\s+(.+?)\s*$/);
    if (bullet?.[1]) {
      items.push(bullet[1].replace(/\*\*/g, "").trim());
    }
  }
  return items;
}

/** 从 YAML frontmatter 或正文中提取单字段文本值。 */
function extractFieldMatch(text: string, regex: RegExp): string | undefined {
  const match = text.match(regex);
  return match?.[1]?.trim().replace(/^["']|["']$/g, "");
}

/** 解析单个本地 `.agents/skills/<skill>/{DESIGN.md,SKILL.md}` 文件，缺失时优雅降级至内置规范。 */
function loadSkillExcerpt(skill: string, skillsRoot: string): B2bSkillExcerpt {
  const fallback = BUILTIN_SKILL_FALLBACKS[skill] ?? {
    colorRule: "60/30/10 中性底面 + 1 个高对比品牌主强调色",
    spacingRule: "8pt baseline grid (sm 8px / md 16px)",
    doRules: [
      "prefer semantic tokens over raw values",
      "preserve visual hierarchy",
      "keep interaction states explicit",
    ],
    dontRules: [
      "avoid low contrast text",
      "avoid inconsistent spacing rhythm",
      "avoid decorative motion without purpose",
    ],
  };

  const skillDir = join(skillsRoot, skill);
  const designFile = join(skillDir, "DESIGN.md");
  const skillFile = join(skillDir, "SKILL.md");

  let designText = "";
  let skillText = "";
  try {
    if (existsSync(designFile)) designText = readFileSync(designFile, "utf8").replace(/\r\n/g, "\n");
  } catch {
    designText = "";
  }
  try {
    if (existsSync(skillFile)) skillText = readFileSync(skillFile, "utf8").replace(/\r\n/g, "\n");
  } catch {
    skillText = "";
  }

  if (!designText && !skillText) {
    return { skill, ...fallback };
  }

  const primaryHex = extractFieldMatch(designText, /^\s*primary:\s*["']?(#[0-9a-fA-F]{6})["']?/m);
  const surfaceHex = extractFieldMatch(designText, /^\s*surface:\s*["']?(#[0-9a-fA-F]{6})["']?/m);
  const textHex = extractFieldMatch(designText, /^\s*text:\s*["']?(#[0-9a-fA-F]{6})["']?/m);
  const paletteDesc = extractFieldMatch(designText, /^\s*-\s*\*\*Color palette:\*\*\s*(.+)$/m);

  const spacingBlock = designText.match(/^spacing:\s*$([\s\S]*?)(?=^[a-zA-Z0-9_-]+:|---)/m)?.[1] ?? "";
  const spacingSm = extractFieldMatch(spacingBlock, /^\s*sm:\s*([^\r\n]+)/m);
  const spacingMd = extractFieldMatch(spacingBlock, /^\s*md:\s*([^\r\n]+)/m);
  const spacingScale =
    extractFieldMatch(spacingBlock, /^\s*sourceScale:\s*([^\r\n]+)/m) ??
    extractFieldMatch(designText, /^\s*-\s*\*\*Spacing scale:\*\*\s*(.+)$/m);
  const roundedBlock = designText.match(/^rounded:\s*$([\s\S]*?)(?=^[a-zA-Z0-9_-]+:|---)/m)?.[1] ?? "";
  const radiusSm = extractFieldMatch(roundedBlock, /^\s*sm:\s*([^\r\n]+)/m);
  const radiusMd = extractFieldMatch(roundedBlock, /^\s*md:\s*([^\r\n]+)/m);

  const colorParts: string[] = [];
  if (surfaceHex || textHex) {
    colorParts.push(`neutral surface ${surfaceHex ?? "#FFFFFF"} / ink ${textHex ?? "#111827"}`);
  }
  if (primaryHex) {
    colorParts.push(`single brand accent (skill ref ${primaryHex})`);
  }
  if (paletteDesc) {
    colorParts.push(`roles: ${paletteDesc}`);
  }
  const colorRule = colorParts.length > 0 ? colorParts.join("; ") : fallback.colorRule;

  const spacingParts: string[] = [];
  if (spacingScale) spacingParts.push(spacingScale);
  if (spacingSm || spacingMd) {
    spacingParts.push(`step ${spacingSm ?? "8px"}/${spacingMd ?? "16px"}`);
  }
  if (radiusSm || radiusMd) {
    spacingParts.push(`radius ${radiusSm ?? "4px"}/${radiusMd ?? "8px"}`);
  }
  const spacingRule = spacingParts.length > 0 ? spacingParts.join(", ") : fallback.spacingRule;

  const parsedDo = extractMarkdownBullets(skillText, "Rules: Do").slice(0, 6);
  const parsedDont = extractMarkdownBullets(skillText, "Rules: Don't").slice(0, 6);

  return {
    skill,
    colorRule,
    spacingRule,
    doRules: parsedDo.length > 0 ? parsedDo : [...fallback.doRules],
    dontRules: parsedDont.length > 0 ? parsedDont : [...fallback.dontRules],
  };
}

/** 聚合多技能摘录中的核心 Do/Don't 规则并去重，控制输出长度避免上下文膨胀。 */
function collectUniqueRules(
  excerpts: readonly B2bSkillExcerpt[],
  field: "doRules" | "dontRules",
  limit: number
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const excerpt of excerpts) {
    for (const rule of excerpt[field]) {
      const norm = rule.trim().toLowerCase();
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(rule.trim());
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** 组装精简高密度的工业旗舰设计技能提示词摘要，注入冷底暖点配色与一屏一形态异构容器铁律。 */
function buildPromptSummary(
  blueprint: ArchetypeBlueprint,
  excerpts: readonly B2bSkillExcerpt[]
): string {
  const mergedDo = collectUniqueRules(excerpts, "doRules", 3);
  const mergedDont = collectUniqueRules(excerpts, "dontRules", 4);
  const primarySpacing = excerpts[0]?.spacingRule ?? "8pt baseline grid";
  const palette = blueprint.paletteGuidance;
  const heroOverlayHint =
    blueprint.heroOverlayStrategy === "dark-scrim"
      ? "dark-scrim（42%/58% 定向渐变 rgba(8,27,39,0.92)→0.12 保 WCAG AA 并亮出右侧实景）"
      : blueprint.heroOverlayStrategy === "frosted-card"
        ? "frosted-card（左半透明白底卡保 WCAG AA，右侧露实拍设备）"
        : "split-clean（左纯底文案右实拍分屏保 WCAG AA）";

  return [
    `【B2B外贸设计技能配方】原型=${blueprint.archetype}（${blueprint.benchmarkRef}）| 策略=${blueprint.conversionTone} | 技能=${blueprint.skills.join(" + ")}`,
    `• 字体与首屏：${blueprint.recommendedFonts.heading}/${blueprint.recommendedFonts.body}/${blueprint.recommendedFonts.mono}（H1 -0.035em、眉标 0.1em、数值 tabular-nums）；首屏 ${heroOverlayHint}；首页限 ${blueprint.homepageProductLimit.min}-${blueprint.homepageProductLimit.max} 张产品卡。`,
    `• 60/30/10 ${palette.strategy}：冷底 ${palette.darkChassisHexes.join("/")} + 冷灰白 ${palette.neutralSurfaceHexes.join("/")} + 唯一暖主强调色（色系 ${palette.primaryAccentHexes.join("/")}，白字按钮与浅底眉标取 #C13922/#C2410C 保 WCAG AA >=4.5:1）供主 CTA/眉标/激活态，钢青 ${palette.subtleSupportHex} 仅标 01/02/03 序号与分类计数；${palette.antiPattern}。`,
    `• 一屏一形态（Anti-Card-Wall）：严禁连续两段白底圆角卡片墙，交替用 5 类异构容器：(1)无框数据流（4栏竖线数字条/顶线编号 01/02/03）、(2)直角产品卡（radius:0, 1px 框, #F7F9FA 浅灰舞台, 2行规格）、(3)主从案例柜（Master-Detail）、(4)非对称图文分栏、(5)8px 资源卡 + 深海蓝双栏转化带（2fr:1fr）。`,
    `• 8pt 节律与视觉隐喻：${primarySpacing}，统一图舞台与线性图标，禁混插画/3D/无目的动效。`,
    `• 行动 CTA：主「${blueprint.primaryCtaLabel.zh} / ${blueprint.primaryCtaLabel.en}」，次「${blueprint.secondaryCtaLabel.zh} / ${blueprint.secondaryCtaLabel.en}」；禁用 Learn More / Submit / Best Quality；移动端 >=44px。`,
    `• Do：${mergedDo.join("; ")}。`,
    `• Don't：${mergedDont.join("; ")}。`,
  ].join("\n");
}

/**
 * 按企业档案与细分赛道解析 B2B 外贸设计技能配方：
 * 动态读取 `.agents/skills/<skill>/{DESIGN.md,SKILL.md}` 并输出结构化契约与精简 Prompt 摘要，
 * 技能目录缺失时优雅降级为内置规范，永不抛出未捕获文件系统异常。
 */
export function resolveB2bDesignSkillRecipe(
  dossier: EnterpriseDossier,
  options?: { workspaceRoot?: string; subVertical?: string }
): B2bDesignSkillRecipe {
  const archetype = resolveExportArchetype(dossier, options?.subVertical);
  const blueprint = ARCHETYPE_BLUEPRINTS[archetype];
  const rootDir = options?.workspaceRoot ?? findSiteForgeRoot();
  const skillsRoot = join(rootDir, ".agents", "skills");

  const skillExcerpts = blueprint.skills.map((skill) => loadSkillExcerpt(skill, skillsRoot));
  const promptSummary = buildPromptSummary(blueprint, skillExcerpts);

  return {
    archetype: blueprint.archetype,
    conversionTone: blueprint.conversionTone,
    benchmarkRef: blueprint.benchmarkRef,
    skills: [...blueprint.skills],
    recommendedFonts: { ...blueprint.recommendedFonts },
    heroOverlayStrategy: blueprint.heroOverlayStrategy,
    homepageProductLimit: { ...blueprint.homepageProductLimit },
    primaryCtaLabel: { ...blueprint.primaryCtaLabel },
    secondaryCtaLabel: { ...blueprint.secondaryCtaLabel },
    paletteGuidance: {
      strategy: blueprint.paletteGuidance.strategy,
      darkChassisHexes: [...blueprint.paletteGuidance.darkChassisHexes],
      neutralSurfaceHexes: [...blueprint.paletteGuidance.neutralSurfaceHexes],
      primaryAccentHexes: [...blueprint.paletteGuidance.primaryAccentHexes],
      subtleSupportHex: blueprint.paletteGuidance.subtleSupportHex,
      antiPattern: blueprint.paletteGuidance.antiPattern,
    },
    skillExcerpts,
    promptSummary,
  };
}
