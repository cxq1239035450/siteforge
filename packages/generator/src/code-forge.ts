/**
 * @file 路线 B Coding Agent 实时源码建站流水线
 * @description 编排「不可变底座初始化 → 创意架构规划 → Coding Agent 受控写沙箱分轮编码 → 编译自愈循环 → 锁定与反幻觉门禁」。
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { z } from "zod";
import { EnterpriseDossierSchema, type EnterpriseDossier } from "@siteforge/contracts";
import { runCodexCli, type CodexImageInput } from "@siteforge/adapters/src/codex-cli";
import { runCodexWorkspaceForge } from "@siteforge/adapters/src/codex-forge";
import {
  materializeForgeScaffold,
  scanForgeSecurityAndFacts,
  verifyForgeLocks,
  type ForgeSecurityGateResult,
} from "./forge-scaffold";
import { resolveTenantWorkspacePaths } from "./workspace-layout";

const LocalizedBriefSchema = z.object({
  zh: z.string().min(1).max(240),
  en: z.string().min(1).max(240),
});

export const ForgeSitePlanSchema = z.object({
  brandPositioning: LocalizedBriefSchema,
  heroHeadline: LocalizedBriefSchema,
  heroSubheadline: LocalizedBriefSchema,
  designSystem: z.object({
    aesthetic: z.string().min(2).max(160),
    primaryHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    accentHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    surfaceHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    canvasHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    inkHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    headingStyle: z.string().min(2).max(120),
  }),
  navigation: z
    .array(
      z.object({
        key: z.string().min(1).max(40),
        label: LocalizedBriefSchema,
        hrefSuffix: z.string().max(120),
        children: z
          .array(
            z.object({
              label: LocalizedBriefSchema,
              hrefSuffix: z.string().max(120),
            })
          )
          .max(10),
      })
    )
    .min(4)
    .max(7),
  customPages: z
    .array(
      z.object({
        slug: z.string().regex(/^[a-z0-9-]+$/),
        title: LocalizedBriefSchema,
        subtitle: LocalizedBriefSchema,
        sections: z.array(z.string().min(2).max(120)).min(2).max(6),
      })
    )
    .min(1)
    .max(3),
  homeSections: z.array(z.string().min(2).max(160)).min(5).max(10),
});

export type ForgeSitePlan = z.infer<typeof ForgeSitePlanSchema>;

const PLAN_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["brandPositioning", "heroHeadline", "heroSubheadline", "designSystem", "navigation", "customPages", "homeSections"],
  properties: {
    brandPositioning: {
      type: "object",
      additionalProperties: false,
      required: ["zh", "en"],
      properties: { zh: { type: "string" }, en: { type: "string" } },
    },
    heroHeadline: {
      type: "object",
      additionalProperties: false,
      required: ["zh", "en"],
      properties: { zh: { type: "string" }, en: { type: "string" } },
    },
    heroSubheadline: {
      type: "object",
      additionalProperties: false,
      required: ["zh", "en"],
      properties: { zh: { type: "string" }, en: { type: "string" } },
    },
    designSystem: {
      type: "object",
      additionalProperties: false,
      required: ["aesthetic", "primaryHex", "accentHex", "surfaceHex", "canvasHex", "inkHex", "headingStyle"],
      properties: {
        aesthetic: { type: "string" },
        primaryHex: { type: "string" },
        accentHex: { type: "string" },
        surfaceHex: { type: "string" },
        canvasHex: { type: "string" },
        inkHex: { type: "string" },
        headingStyle: { type: "string" },
      },
    },
    navigation: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "label", "hrefSuffix", "children"],
        properties: {
          key: { type: "string" },
          label: {
            type: "object",
            additionalProperties: false,
            required: ["zh", "en"],
            properties: { zh: { type: "string" }, en: { type: "string" } },
          },
          hrefSuffix: { type: "string" },
          children: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "hrefSuffix"],
              properties: {
                label: {
                  type: "object",
                  additionalProperties: false,
                  required: ["zh", "en"],
                  properties: { zh: { type: "string" }, en: { type: "string" } },
                },
                hrefSuffix: { type: "string" },
              },
            },
          },
        },
      },
    },
    customPages: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["slug", "title", "subtitle", "sections"],
        properties: {
          slug: { type: "string" },
          title: {
            type: "object",
            additionalProperties: false,
            required: ["zh", "en"],
            properties: { zh: { type: "string" }, en: { type: "string" } },
          },
          subtitle: {
            type: "object",
            additionalProperties: false,
            required: ["zh", "en"],
            properties: { zh: { type: "string" }, en: { type: "string" } },
          },
          sections: { type: "array", items: { type: "string" } },
        },
      },
    },
    homeSections: { type: "array", items: { type: "string" } },
  },
};

export interface ForgeSiteOptions {
  workspaceRoot: string;
  targetSlug: string;
  /** 可选从已有站点复制企业事实与实拍图到 targetSlug。 */
  sourceSlug?: string;
  /** 增量改源码模式：传入一句修改要求，仅在现有 site/ 上局部修改并重新编译。 */
  editInstruction?: string;
  /** 仅初始化不可变底座，不调用大模型。 */
  scaffoldOnly?: boolean;
  /** 仅执行编译、自愈与门禁检查（跳过规划与首次编码）。 */
  buildOnly?: boolean;
  /** 最大编译自愈轮次，默认 3。 */
  maxHealRounds?: number;
  reasoning?: "minimal" | "low" | "medium" | "high" | "xhigh";
  onProgress?: (stage: string, detail: string) => void;
}

export interface ForgeRunReport {
  tenantId: string;
  sourceSlug?: string;
  mode: "full" | "edit" | "scaffold-only" | "build-only";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  siteDir: string;
  outDir: string;
  plan?: ForgeSitePlan;
  codingRounds: Array<{ name: string; runId: string; durationMs: number; summary: string }>;
  healAttempts: number;
  buildPassed: boolean;
  gate: ForgeSecurityGateResult;
}

/** 挑选最多 4 张代表性本地实拍图（Hero / 工厂 / 产品），供规划与编码 Agent 直观感知品牌风格。 */
function pickSampleImages(rawMediaDir: string, dossier: EnterpriseDossier): CodexImageInput[] {
  if (!existsSync(rawMediaDir)) return [];
  const candidates: string[] = [];
  if (dossier.heroMedia?.path) candidates.push(dossier.heroMedia.path);
  for (const m of (dossier.factoryMedia ?? []).slice(0, 2)) candidates.push(m.path);
  for (const p of dossier.products) {
    const img = p.mediaAssets.find((m) => m.path.startsWith("/media/"));
    if (img) candidates.push(img.path);
    if (candidates.length >= 6) break;
  }

  const out: CodexImageInput[] = [];
  const seen = new Set<string>();
  for (const rel of candidates) {
    const base = rel.replace(/^\/media\//, "");
    if (!base || seen.has(base)) continue;
    seen.add(base);
    const abs = join(rawMediaDir, base);
    if (!existsSync(abs)) continue;
    const ext = extname(abs).toLowerCase();
    if (ext !== ".jpg" && ext !== ".jpeg" && ext !== ".png" && ext !== ".webp") continue;
    const stat = statSync(abs);
    if (stat.size > 6 * 1024 * 1024) continue;
    out.push({
      data: readFileSync(abs),
      ext: ext === ".jpeg" ? ".jpg" : (ext as ".jpg" | ".png" | ".webp"),
    });
    if (out.length >= 4) break;
  }
  return out;
}

/** 压缩企业档案核心摘要，用于提示词输入（不含冗长原始数据）。 */
function summarizeDossierForPrompt(dossier: EnterpriseDossier) {
  return {
    tenantId: dossier.tenantId,
    industry: dossier.industry ?? "general",
    brandName: dossier.brandName,
    legalName: dossier.legalName,
    foundedYear: dossier.foundedYear,
    locales: dossier.locales,
    defaultLocale: dossier.defaultLocale,
    domain: dossier.domain,
    hasHeroMedia: Boolean(dossier.heroMedia?.path),
    heroMediaPath: dossier.heroMedia?.path,
    factoryMediaPaths: (dossier.factoryMedia ?? []).map((m) => m.path).slice(0, 8),
    companySummary: dossier.companyProfile?.summary,
    methodology: dossier.trustSignals.manufacturingMethodology,
    certifications: dossier.trustSignals.certifications,
    clientRegions: dossier.trustSignals.clientRegions,
    factoryMetrics: dossier.trustSignals.factoryMetrics.slice(0, 8).map((m) => ({
      label: m.label,
      value: m.value,
      unit: m.unit,
    })),
    highlights: (dossier.highlights ?? []).slice(0, 8).map((h) => ({
      title: h.title,
      description: h.description,
    })),
    processSteps: (dossier.processSteps ?? []).slice(0, 8).map((s) => ({
      title: s.title,
      description: s.description,
    })),
    categories: dossier.categories.map((c) => ({
      slug: c.slug,
      names: c.names,
      count: dossier.products.filter((p) => p.categorySlug === c.slug).length,
    })),
    productCount: dossier.products.length,
    productsWithImages: dossier.products.filter((p) => p.mediaAssets.length > 0).length,
    sampleProducts: dossier.products.slice(0, 8).map((p) => ({
      slug: p.slug,
      sku: p.sku,
      categorySlug: p.categorySlug,
      names: p.names,
      hasImage: p.mediaAssets.length > 0,
      imagePath: p.mediaAssets[0]?.path,
      specsCount: p.specs.length,
      attrsCount: p.attributes?.length ?? 0,
    })),
    contact: {
      hasEmail: Boolean(dossier.contact.email),
      hasPhone: Boolean(dossier.contact.phone),
      addressCount: dossier.contact.addresses.length,
    },
  };
}

function runCommandSync(cmd: string, args: string[], cwd: string): { ok: boolean; output: string } {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
    maxBuffer: 12 * 1024 * 1024,
  });
  const combined = `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim();
  return { ok: res.status === 0, output: combined };
}

/** 确保目标独立站目录已安装 node_modules（优先离线复用本机 pnpm 缓存）。 */
function ensureSiteDependenciesInstalled(siteDir: string, onProgress?: (stage: string, detail: string) => void) {
  if (existsSync(join(siteDir, "node_modules", "next"))) return;
  onProgress?.("install", "正在安装独立站依赖（优先离线缓存）...");
  const offline = runCommandSync("pnpm", ["install", "--offline", "--prefer-offline"], siteDir);
  if (offline.ok && existsSync(join(siteDir, "node_modules", "next"))) return;
  onProgress?.("install", "离线缓存未完全命中，切换标准 pnpm install...");
  const online = runCommandSync("pnpm", ["install"], siteDir);
  if (!online.ok) {
    throw new Error(`独立站依赖安装失败：\n${online.output.slice(-2000)}`);
  }
}

/** 构造 Stage 1 创意架构规划提示词。 */
function buildPlanPrompt(dossier: EnterpriseDossier): string {
  return [
    "你是顶级 B2B 外贸品牌官网创意总监与信息架构师。",
    "请根据下面的企业真实档案（及附带的实拍图片）为该企业量身定制一份高端 B2B 独立站架构与视觉方案，返回严格 JSON。",
    "硬性铁律：",
    "1. 绝不编造任何不存在的数字、认证、客户名称、联系方式或工厂地址。",
    "2. 顶栏导航 (navigation) 必须打破死板的 4 个固定链接：设计 5–6 个贴合本行业的频道，其中「产品系列」必须带 children 下拉子菜单（直接列出真实 categories 的 `/categories/<slug>` 链接），并规划 2 个本企业专属深度频道（放入 customPages，例如服装制造的 `oem-odm` 与 `craftsmanship`，或工业制造的 `solutions` 与 `quality-tooling`）。",
    "3. hrefSuffix 使用不含语种前缀的路径，例如首页用 \"\"，分类用 \"/categories/xxx\"，定制页用 \"/oem-odm\"，关于页用 \"/about\"，联系页用 \"/contact\"。",
    "4. heroHeadline 必须是凝练、有品牌力量与采购吸引力的主标题（中文 ≤ 22 字，英文 ≤ 10 词），严禁把多个产品分类名用顿号拼成一长串！",
    "5. 色彩体系必须满足 WCAG AA 对比度（primaryHex 与白字对比度 ≥ 4.5，inkHex 与 canvasHex 对比度 ≥ 7）。",
    "6. homeSections 规划 7–8 个错落有致的高端 B2B 首页板块（包含沉浸首屏、大数字实力条、可切换分类 Tab 的实拍产品橱窗、图文交替工艺/品牌叙事、应用场景/合作模式、生产基地实景、常见问题与直接询盘）。",
    "",
    "企业真实档案摘要：",
    JSON.stringify(summarizeDossierForPrompt(dossier), null, 2),
  ].join("\n");
}

/** 构造 Stage 2 Round 1 提示词：全局设计系统、多级导航、首页与专属频道页。 */
function buildRound1Prompt(dossier: EnterpriseDossier, plan: ForgeSitePlan): string {
  const customPageRoutes = plan.customPages
    .map((p) => `- src/app/[locale]/${p.slug}/page.tsx（${p.title.zh} / ${p.title.en}）`)
    .join("\n");
  return [
    "你是精通 Next.js 16 App Router、高级视觉排版与 B2B 转化架构的资深前端工程师。",
    "当前工作目录是一个独立的 Next.js 16 工程。请直接在该目录中创建和编写高质量源码。",
    "",
    "【不可变锁定文件 — 绝对禁止修改或删除】",
    "- package.json, tsconfig.json, next.config.ts, scripts/build-target.mjs, .npmrc",
    "- src/app/api/**, src/data/dossier.json, src/lib/dossier.ts, public/**, forge-locks.json",
    "- 严禁新增 package.json 依赖，严禁引用 @siteforge/* 或外部图床 URL（所有图片只允许使用 dossier.ts 返回的 `/media/...` 路径）。",
    "",
    "【数据读取规范】",
    "- 一切产品、分类、实拍图、参数、认证、工厂指标、FAQ、联系方式必须通过 `import { ... } from \"@/lib/dossier\"` 或相对路径 `../../lib/dossier` 从 `src/lib/dossier.ts` 动态读取（注意 tsconfig 未配 @/* 别名，请统一使用相对路径导入！）。",
    "- 严禁编造任何 dossier.json 里没有的电话、邮箱、地址、认证或虚构数字；缺失的联系字段不要硬编占位值。",
    "- 严禁使用 Lorem ipsum 或占位文本。",
    "- 因为要支持 `next build` 静态导出（`output: \"export\"`, `trailingSlash: true`），所有 `[locale]` 及动态路由页面都必须导出 `export const dynamicParams = false;` 与 `export function generateStaticParams()`，且使用标准 `<a href>` 与原生 `<img>`（不要用 next/image 远程优化）。",
    "- 所有站内链接必须以 `/${locale}` 开头，例如 `/${locale}/about`、`/${locale}/categories/${slug}`。",
    "",
    "【本轮（Round 1）必须创建的文件】",
    "1. `src/app/globals.css`：打造极具品牌辨识度的高端官网样式系统（CSS Custom Properties、优雅排版体系、多级下拉菜单样式、沉浸式首屏、分类 Tab 切换橱窗、图文交替叙事块、Bento 实力栅格、深浅节奏对比段、响应式移动端 375px 零横向溢出、清晰焦点环）。严格按 designSystem 配色执行。",
    "2. `src/app/layout.tsx`：简洁语义根布局，引入 `./globals.css`。",
    "3. `src/components/SiteHeader.tsx`（\"use client\"）：吸顶高质感导航栏，包含品牌标识、**多级下拉菜单**（完整实现下方 plan.navigation 的 5–6 个一级 Tab 及产品系列下拉子菜单，含点击/悬停展开与 Esc 关闭）、多语种切换器（保留当前路径后缀）、醒目主 CTA 按钮与移动端抽屉菜单。",
    "4. `src/components/SiteFooter.tsx`：高端 B2B 四栏企业页脚（品牌简介、产品分类直达、频道导航、真实联系方式与基地地址）。",
    "5. `src/components/InquiryForm.tsx`（\"use client\"）：工程/打样询盘表单组件，支持可选 `productContext`（含 `productName`, `sku`, `sourcePage`），内置防垃圾蜜罐字段 `company_website_fax`，通过 `POST /api/inquiries`（或 `process.env.NEXT_PUBLIC_INQUIRY_ENDPOINT || \"/api/inquiries\"`）提交 JSON，区分成功与错误提示状态。",
    "6. `src/components/ProductShowcaseTabs.tsx`（\"use client\"）：首页核心交互组件——支持按真实分类 Tab 一键切换浏览产品卡片 + 关键词快搜筛选，展示真实 `/media/*` 实拍图、款号 SKU、品类标签、核心属性/规格预览与直达详情链接。",
    "7. `src/app/[locale]/page.tsx`：极具高级感的多语种首页，完整呈现下方 `plan.homeSections` 规划的全部 7–8 个高端 B2B 模块（包括全幅沉浸首屏、实力大数字通栏、`ProductShowcaseTabs` 交互橱窗、图文交替工艺/工厂故事、定制/合作流程、精选 FAQ 与底部询盘区），并输出 `generateStaticParams`、`generateMetadata`（含 canonical & alternates）与 Organization + FAQ JSON-LD。",
    "8. 为每个专属业务频道创建真实页面（同样带 `SiteHeader`、`SiteFooter`、`generateStaticParams`、`generateMetadata`、唯一 `<h1>` 与 JSON-LD）：",
    customPageRoutes,
    "",
    "【创意总监方案 forge-plan.json】",
    JSON.stringify(plan, null, 2),
    "",
    "【企业档案摘要】",
    JSON.stringify(summarizeDossierForPrompt(dossier), null, 2),
    "",
    "请直接动手创建上述全部文件，确保 TypeScript 严格模式（strict: true）下零类型错误。完成后简短列出创建的文件。",
  ].join("\n");
}

/** 构造 Stage 2 Round 2 提示词：分类页、全量产品详情页、关于基地页与联系打样页。 */
function buildRound2Prompt(dossier: EnterpriseDossier, plan: ForgeSitePlan): string {
  return [
    "请继续在当前 Next.js 16 独立站目录中完成 Round 2 剩余页面开发，严格复用 Round 1 已写好的 `SiteHeader`、`SiteFooter`、`InquiryForm`、`globals.css` 与 `src/lib/dossier.ts`。",
    "所有相对路径导入务必准确，严禁修改任何锁定底座文件（`package.json`, `tsconfig.json`, `next.config.ts`, `src/lib/dossier.ts`, `src/data/dossier.json`, `src/app/api/**`, `public/**`）。",
    "",
    "【本轮（Round 2）必须创建的文件】",
    "1. `src/app/[locale]/categories/[slug]/page.tsx`：",
    "   - 导出 `dynamicParams = false` 与 `generateStaticParams()`（遍历全部 `locales × dossier.categories`）。",
    "   - 展示面包屑、分类视觉头图与导语、该分类下全部产品的图文网格（或复用交互筛选组件），以及底部快速询盘。",
    "   - 输出完整 `generateMetadata` 与 `BreadcrumbList` JSON-LD。",
    "2. `src/app/[locale]/products/[slug]/page.tsx`：",
    "   - 导出 `dynamicParams = false` 与 `generateStaticParams()`（遍历全部 `locales × dossier.products`）。",
    "   - 高端产品详情页布局：面包屑、左侧产品主图与多图画廊、右侧 SKU/品类/定位摘要/核心属性标签与「立即询样」锚点按钮；下方展示带原件来源锚点（`verifiedSource`）的清晰规格参数表、适用场景、该产品 FAQ、同品类相关推荐产品，以及自动绑定当前 `productName`/`sku`/`sourcePage` 上下文的 `InquiryForm`。",
    "   - 输出完整 `generateMetadata` 与 `Product` + `BreadcrumbList` JSON-LD。",
    "3. `src/app/[locale]/about/page.tsx`：",
    "   - 导出 `dynamicParams = false` 与 `generateStaticParams()`（遍历 `locales`）。",
    "   - 高端企业与制造实力页：品牌历程、工厂大数字指标墙、真实车间/厂区实拍画廊（`dossier.factoryMedia`）、质量体系与认证展示、制造工艺与全球交付区域、工厂地址与底部询盘。",
    "4. `src/app/[locale]/contact/page.tsx`：",
    "   - 导出 `dynamicParams = false` 与 `generateStaticParams()`（遍历 `locales`）。",
    "   - 左右分栏联系与打样咨询页：左侧展示真实联系邮箱/电话/办公与工厂地址/合作须知，右侧展示完整 `InquiryForm`。",
    "",
    "请仔细核对所有 `navigation` 链接和站内 `<a href>` 路径，确保零死链、TypeScript 严格模式零报错。参考方案：",
    JSON.stringify({ locales: dossier.locales, navigation: plan.navigation, customPages: plan.customPages }, null, 2),
  ].join("\n");
}

/** 执行路线 B 完整流水线：底座初始化 → 规划 → Coding Agent 实时写源码 → 编译自愈 → 安全与反幻觉门禁。 */
export async function forgeCustomSite(options: ForgeSiteOptions): Promise<ForgeRunReport> {
  const startedAt = Date.now();
  const startedIso = new Date(startedAt).toISOString();
  const mode: ForgeRunReport["mode"] = options.scaffoldOnly
    ? "scaffold-only"
    : options.buildOnly
      ? "build-only"
      : options.editInstruction
        ? "edit"
        : "full";

  const dstPaths = resolveTenantWorkspacePaths(options.workspaceRoot, options.targetSlug);
  mkdirSync(dstPaths.rawMediaDir, { recursive: true });
  mkdirSync(dstPaths.artifactsDir, { recursive: true });
  mkdirSync(dstPaths.draftsDir, { recursive: true });
  mkdirSync(dstPaths.inquiriesDir, { recursive: true });

  // 若指定 sourceSlug，从源站点复制企业真实档案与实拍图到目标工作区
  if (options.sourceSlug && (!existsSync(dstPaths.dossierFile) || mode === "full" || mode === "scaffold-only")) {
    const srcPaths = resolveTenantWorkspacePaths(options.workspaceRoot, options.sourceSlug);
    if (!existsSync(srcPaths.dossierFile)) {
      throw new Error(`源站点档案不存在：${srcPaths.dossierFile}`);
    }
    const raw = JSON.parse(readFileSync(srcPaths.dossierFile, "utf8"));
    raw.tenantId = options.targetSlug;
    raw.domain = `https://${options.targetSlug}.example.com`;
    raw.customHostnames = [];
    const parsed = EnterpriseDossierSchema.parse(raw);
    writeFileSync(dstPaths.dossierFile, JSON.stringify(parsed, null, 2), "utf8");
    if (existsSync(srcPaths.rawMediaDir)) {
      cpSync(srcPaths.rawMediaDir, dstPaths.rawMediaDir, { recursive: true, force: true });
    }
  }

  if (!existsSync(dstPaths.dossierFile)) {
    throw new Error(`目标站点缺少企业档案：${dstPaths.dossierFile}（可通过 --from <sourceSlug> 复制已有企业资料）`);
  }

  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(dstPaths.dossierFile, "utf8")));
  const siteDir = dstPaths.siteDir;
  const outDir = join(siteDir, "out");
  const planFile = join(dstPaths.artifactsDir, "forge-plan.json");
  const reportFile = join(dstPaths.artifactsDir, "forge-report.json");
  const codingRounds: ForgeRunReport["codingRounds"] = [];
  let plan: ForgeSitePlan | undefined = existsSync(planFile)
    ? ForgeSitePlanSchema.safeParse(JSON.parse(readFileSync(planFile, "utf8"))).data
    : undefined;

  // Stage 0：仅初始化底座模式
  if (mode === "scaffold-only") {
    options.onProgress?.("scaffold", `初始化不可变底座至 ${siteDir}`);
    materializeForgeScaffold({
      siteDir,
      dossier,
      rawMediaDir: dstPaths.rawMediaDir,
      extraPageSlugs: plan?.customPages.map((p) => p.slug) ?? [],
    });
    const report: ForgeRunReport = {
      tenantId: dossier.tenantId,
      sourceSlug: options.sourceSlug,
      mode,
      startedAt: startedIso,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      siteDir,
      outDir,
      plan,
      codingRounds,
      healAttempts: 0,
      buildPassed: false,
      gate: { ok: true, blockers: [], warnings: ["仅初始化了不可变底座，尚未执行编码与构建"], stats: { htmlPages: 0, pagesWithH1: 0, pagesWithJsonLd: 0, sourceFilesChecked: 0 } },
    };
    writeFileSync(reportFile, JSON.stringify(report, null, 2), "utf8");
    return report;
  }

  const sampleImages = pickSampleImages(dstPaths.rawMediaDir, dossier);

  // Stage 1：完整生成模式先由创意总监 Agent 输出多级导航与专属频道规划
  if (mode === "full") {
    options.onProgress?.("plan", `调用创意总监 Agent 规划多级导航与专属业务页面（附带 ${sampleImages.length} 张实拍图）...`);
    const planRes = await runCodexCli(buildPlanPrompt(dossier), {
      schema: PLAN_JSON_SCHEMA,
      images: sampleImages,
    });
    plan = ForgeSitePlanSchema.parse(JSON.parse(planRes.text));
    writeFileSync(planFile, JSON.stringify(plan, null, 2), "utf8");

    options.onProgress?.("scaffold", `预置不可变底座与 ${dossier.products.length} 款产品事实源...`);
    materializeForgeScaffold({
      siteDir,
      dossier,
      rawMediaDir: dstPaths.rawMediaDir,
      extraPageSlugs: plan.customPages.map((p) => p.slug),
    });

    // Stage 2 · Round 1：设计系统 + 多级导航 + 首页 + 专属业务页
    options.onProgress?.("code-round-1", "Coding Agent 正在实时编写设计系统、多级导航、首页与专属业务频道...");
    const r1 = await runCodexWorkspaceForge({
      workDir: siteDir,
      prompt: buildRound1Prompt(dossier, plan),
      images: sampleImages,
      reasoning: options.reasoning ?? "medium",
    });
    codingRounds.push({ name: "round-1-shell-home-channels", runId: r1.runId, durationMs: r1.durationMs, summary: r1.summaryText.slice(0, 600) });

    // Stage 2 · Round 2：分类页 + 全部产品详情页 + 关于基地 + 联系打样页
    options.onProgress?.("code-round-2", "Coding Agent 正在实时编写分类页、产品详情页、制造基地与联系页...");
    const r2 = await runCodexWorkspaceForge({
      workDir: siteDir,
      prompt: buildRound2Prompt(dossier, plan),
      reasoning: options.reasoning ?? "medium",
    });
    codingRounds.push({ name: "round-2-catalog-detail-pages", runId: r2.runId, durationMs: r2.durationMs, summary: r2.summaryText.slice(0, 600) });
  } else if (mode === "edit" && options.editInstruction) {
    if (!existsSync(join(siteDir, "src", "app"))) {
      throw new Error(`站点尚未执行首次锻造，无法增量修改：${siteDir}`);
    }
    options.onProgress?.("edit", `Coding Agent 正在按指令增量修改源码：${options.editInstruction}`);
    const editRes = await runCodexWorkspaceForge({
      workDir: siteDir,
      prompt: [
        "请根据下方管理员修改要求，在当前 Next.js 16 独立站源码上执行精准的局部增量修改。",
        "硬性约束：绝对不要修改锁定底座文件（package.json, tsconfig.json, next.config.ts, scripts/build-target.mjs, src/app/api/**, src/data/dossier.json, src/lib/dossier.ts, public/**, forge-locks.json）；不要编造任何原档案中不存在的企业事实；保持 `output: \"export\"` 静态导出与严格 TypeScript 零报错。",
        "",
        `修改要求：${options.editInstruction}`,
      ].join("\n"),
      reasoning: options.reasoning ?? "medium",
    });
    codingRounds.push({ name: "incremental-edit", runId: editRes.runId, durationMs: editRes.durationMs, summary: editRes.summaryText.slice(0, 600) });
  }

  // Stage 3：自动安装依赖 + 编译与自愈循环（最多 maxHealRounds 轮）
  ensureSiteDependenciesInstalled(siteDir, options.onProgress);
  const maxHeal = options.maxHealRounds ?? 3;
  let healAttempts = 0;
  let buildPassed = false;
  let lastBuildError = "";

  for (let attempt = 0; attempt <= maxHeal; attempt++) {
    // 每次构建前自动校验底座锁，若被误改则自动恢复锁定文件
    const lockCheck = verifyForgeLocks(siteDir);
    if (!lockCheck.ok) {
      options.onProgress?.("restore-locks", `检测到锁定底座被修改（${[...lockCheck.tampered, ...lockCheck.missing].join(", ")}），自动还原底座...`);
      materializeForgeScaffold({
        siteDir,
        dossier,
        rawMediaDir: dstPaths.rawMediaDir,
        extraPageSlugs: plan?.customPages.map((p) => p.slug) ?? [],
      });
    }

    options.onProgress?.("typecheck", `第 ${attempt + 1} 轮 TypeScript 严格检查...`);
    const tscBin = join(siteDir, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
    const tscRes = runCommandSync(existsSync(tscBin) ? tscBin : "npx", existsSync(tscBin) ? ["--noEmit"] : ["tsc", "--noEmit"], siteDir);
    if (!tscRes.ok) {
      lastBuildError = `TypeScript 报错：\n${tscRes.output.slice(-3800)}`;
    } else {
      options.onProgress?.("build", `第 ${attempt + 1} 轮 Next.js 静态构建（build:static）...`);
      const buildRes = runCommandSync("node", ["scripts/build-target.mjs", "static"], siteDir);
      if (buildRes.ok) {
        buildPassed = true;
        break;
      }
      lastBuildError = `Next.js 静态构建报错：\n${buildRes.output.slice(-3800)}`;
    }

    if (attempt < maxHeal && mode !== "build-only") {
      healAttempts++;
      options.onProgress?.("self-heal", `构建未通过，派发第 ${healAttempts}/${maxHeal} 轮 Coding Agent 自动自愈...`);
      const healRes = await runCodexWorkspaceForge({
        workDir: siteDir,
        prompt: [
          "当前 Next.js 16 独立站类型检查或静态构建失败，请只修复以下报错，不要改动任何锁定底座文件（package.json, tsconfig.json, next.config.ts, src/app/api/**, src/data/dossier.json, src/lib/dossier.ts, public/**）。",
          "",
          lastBuildError,
        ].join("\n"),
        reasoning: "low",
      });
      codingRounds.push({ name: `self-heal-${healAttempts}`, runId: healRes.runId, durationMs: healRes.durationMs, summary: healRes.summaryText.slice(0, 400) });
    }
  }

  // Stage 4：最终锁定校验 + 安全与反幻觉静态门禁
  const gate = scanForgeSecurityAndFacts(siteDir, outDir, dossier);
  if (!buildPassed) {
    gate.ok = false;
    gate.blockers.unshift(`构建未通过：${lastBuildError.slice(0, 400)}`);
  }

  const report: ForgeRunReport = {
    tenantId: dossier.tenantId,
    sourceSlug: options.sourceSlug,
    mode,
    startedAt: startedIso,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    siteDir,
    outDir,
    plan,
    codingRounds,
    healAttempts,
    buildPassed,
    gate,
  };
  writeFileSync(reportFile, JSON.stringify(report, null, 2), "utf8");
  return report;
}
