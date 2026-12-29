/**
 * @file AGT-06 多模态视觉与浏览器实测审稿引擎（Visual Critic）
 * @description 将 Playwright 1440px/375px 实测报告与截图接入建站闭环：
 * - 当配置了支持多模态读图的模型（本机 AGY CLI、Codex CLI 或启用 MASTRA_VISION=1 的 Mastra）且存在截图时，提交截图执行结构化视觉审美评审，输出带目标责任 Agent 的定向返工单；
 * - 未配置多模态模型时，确定性地将 Playwright DOM/裁切/溢出/占位符异常转化为带责任归属的结构化返工发现（100% 诚实上报 executionModeUsed 与 llmCalls）。
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import * as agentAdapter from "@siteforge/adapters/src/agent";
import type { AgentImageInput } from "@siteforge/adapters/src/agent";
import {
  VisualReviewReportSchema,
  type ActiveBuildRoleId,
  type BuildFinding,
  type CandidateLighthouseBudget,
  type VisualReviewIssue,
  type VisualReviewReport,
  type VisualReviewScreenshot,
} from "@siteforge/contracts";
import type { TenantWorkspacePaths } from "@siteforge/generator";
import { writeJson } from "./build-files";
import { describeFinding } from "./build-gates";
import { evaluateCandidateLighthouseBudget } from "./lighthouse-budget";

export const VISUAL_REVIEW_ARTIFACT_FILE = "visual-review.json";

const MAX_SCREENSHOTS = 4;
const MAX_SCREENSHOT_BYTES = 4 * 1024 * 1024;

/** 视觉/浏览器实测问题的责任 Agent 路由条目（严格对应实施计划 WP-12 五类返工表）。 */
export interface VisualIssueRouting {
  category: VisualReviewIssue["category"];
  owner: ActiveBuildRoleId;
  secondaryOwners: ActiveBuildRoleId[];
  owners: ActiveBuildRoleId[];
  autoFix: boolean;
  closeCondition: string;
}

/**
 * 按实施计划第 4 节 WP-12 路由表将视觉/浏览器问题编码映射至责任 Agent、自动返工策略与关闭条件：
 * 1. SKU/出处不符 -> fact-dossier-agent / media-art-director-agent
 * 2. 主体裁切/变形 -> media-art-director-agent / ui-forge-agent
 * 3. 标题压图/按钮遮挡/手机首屏不可用 -> site-architect-agent / ui-forge-agent
 * 4. 行业判断错误 -> fact-dossier-agent / brand-copywriter-agent / site-architect-agent
 * 5. 已禁用区块被重新加入 -> ui-forge-agent
 */
export function routeVisualIssueToOwner(code: string): VisualIssueRouting {
  const normalized = code.trim().toLowerCase();

  // 1. SKU 与实拍出处不符（示意图误作实拍、款号错绑、冲突实拍）
  if (
    normalized === "visual-sku-mismatch" ||
    normalized === "sku-mismatch" ||
    normalized === "photo-provenance-invalid" ||
    normalized === "photo-conflict" ||
    normalized === "media-source" ||
    normalized.includes("sku") ||
    normalized.includes("provenance")
  ) {
    return {
      category: "sku-provenance",
      owner: "media-art-director-agent",
      secondaryOwners: ["fact-dossier-agent"],
      owners: ["fact-dossier-agent", "media-art-director-agent"],
      autoFix: true,
      closeCondition: "原件关联和出处复核通过，页面绑定正确",
    };
  }

  // 1b. B2B 外贸 8 项 QA 专项问题路由（60/30/10 色彩失控、移动端触控、信任埋没、视觉隐喻混用、空泛 CTA）
  if (
    normalized === "visual-color-drift" ||
    normalized.includes("color-drift")
  ) {
    return {
      category: "layout-occlusion",
      owner: "site-architect-agent",
      secondaryOwners: ["ui-forge-agent"],
      owners: ["site-architect-agent", "ui-forge-agent"],
      autoFix: true,
      closeCondition: "全站色彩收敛为 60/30/10 中性面与单一品牌主强调色并双视口复验通过",
    };
  }

  if (
    normalized === "visual-mobile-tap-target" ||
    normalized.includes("tap-target")
  ) {
    return {
      category: "layout-occlusion",
      owner: "ui-forge-agent",
      secondaryOwners: [],
      owners: ["ui-forge-agent"],
      autoFix: true,
      closeCondition: "375x812 移动端主 CTA、表单按钮与导航触控目标均 >= 44px 且首屏 CTA 完整可见",
    };
  }

  if (
    normalized === "visual-trust-buried" ||
    normalized.includes("trust-buried")
  ) {
    return {
      category: "layout-occlusion",
      owner: "site-architect-agent",
      secondaryOwners: [],
      owners: ["site-architect-agent"],
      autoFix: true,
      closeCondition: "ISO/CE 等认证、量化产能指标、合作品牌或案例证据前置至首页前 3 屏",
    };
  }

  if (
    normalized === "visual-metaphor-mixed" ||
    normalized.includes("metaphor")
  ) {
    return {
      category: "subject-crop",
      owner: "media-art-director-agent",
      secondaryOwners: [],
      owners: ["media-art-director-agent"],
      autoFix: true,
      closeCondition: "整站产品图光影、背景底色、画框圆角与图标线宽保持一致无拼贴感",
    };
  }

  if (
    normalized === "visual-weak-cta" ||
    normalized.includes("weak-cta")
  ) {
    return {
      category: "industry-mismatch",
      owner: "brand-copywriter-agent",
      secondaryOwners: [],
      owners: ["brand-copywriter-agent"],
      autoFix: true,
      closeCondition: "主 CTA 与表单按钮替换为行动导向、结果明确的 B2B 外贸文案",
    };
  }

  // 2. 主体被裁切、图像变形
  if (
    normalized === "visual-image-crop" ||
    normalized === "visual-subject-crop" ||
    normalized === "visual-image-distortion" ||
    normalized.includes("crop") ||
    normalized.includes("distort")
  ) {
    return {
      category: "subject-crop",
      owner: "media-art-director-agent",
      secondaryOwners: ["ui-forge-agent"],
      owners: ["media-art-director-agent", "ui-forge-agent"],
      autoFix: true,
      closeCondition: "两个视口截图复验通过",
    };
  }

  // 3. 标题压图、按钮遮挡、手机首屏不可用、页头重叠、对比度或布局溢出
  if (
    normalized === "visual-text-overlap" ||
    normalized === "visual-button-occlusion" ||
    normalized === "visual-mobile-hero-broken" ||
    normalized === "visual-header-overlap" ||
    normalized === "visual-header-height" ||
    normalized === "visual-layout-overflow" ||
    normalized === "visual-contrast" ||
    normalized.includes("overlap") ||
    normalized.includes("occlusion") ||
    normalized.includes("mobile-hero") ||
    normalized.includes("title-over-image") ||
    normalized.includes("overflow")
  ) {
    const primary: ActiveBuildRoleId =
      normalized === "visual-layout-overflow" || normalized === "visual-contrast"
        ? "ui-forge-agent"
        : "site-architect-agent";
    const secondary: ActiveBuildRoleId =
      primary === "site-architect-agent" ? "ui-forge-agent" : "site-architect-agent";
    return {
      category: "layout-occlusion",
      owner: primary,
      secondaryOwners: [secondary],
      owners: ["site-architect-agent", "ui-forge-agent"],
      autoFix: true,
      closeCondition: "所有受影响语言和视口复验通过",
    };
  }

  // 4. 行业判断错误（跨行业错位文案/目录/专题）
  if (
    normalized === "visual-industry-mismatch" ||
    normalized === "industry-mismatch" ||
    normalized === "industry-conflict" ||
    normalized === "content-industry-conflict" ||
    normalized === "visual-placeholder-copy" ||
    normalized.includes("industry")
  ) {
    return {
      category: "industry-mismatch",
      owner: "brand-copywriter-agent",
      secondaryOwners: ["fact-dossier-agent", "site-architect-agent"],
      owners: ["fact-dossier-agent", "brand-copywriter-agent", "site-architect-agent"],
      autoFix: true,
      closeCondition: "纠正行业判断，受影响页面重新审查",
    };
  }

  // 5. 已禁用的区块被重新加入
  if (
    normalized === "visual-forbidden-block" ||
    normalized === "forbidden-block" ||
    normalized === "structure-forbidden-block" ||
    normalized === "manifest-forbidden-block" ||
    normalized.includes("forbidden-block") ||
    normalized.includes("forbidden")
  ) {
    return {
      category: "forbidden-block",
      owner: "ui-forge-agent",
      secondaryOwners: [],
      owners: ["ui-forge-agent"],
      autoFix: true,
      closeCondition: "试编译和正式产物都符合页面计划",
    };
  }

  // 6. Lighthouse 性能/无障碍预算超限
  if (normalized.includes("lighthouse")) {
    return {
      category: "lighthouse-budget",
      owner: "ui-forge-agent",
      secondaryOwners: ["media-art-director-agent"],
      owners: ["ui-forge-agent", "media-art-director-agent"],
      autoFix: false,
      closeCondition: "LCP、CLS 与无障碍评分满足候选构建预算",
    };
  }

  // 7. 损坏图片或浏览器执行缺失
  if (normalized === "visual-broken-image" || normalized === "browser-check") {
    const owner: ActiveBuildRoleId =
      normalized === "visual-broken-image" ? "media-art-director-agent" : "critic-qa-agent";
    return {
      category: "runtime-error",
      owner,
      secondaryOwners: [],
      owners: [owner],
      autoFix: false,
      closeCondition: "全语言双视口生产构建实测通过",
    };
  }

  return {
    category: "other",
    owner: "critic-qa-agent",
    secondaryOwners: [],
    owners: ["critic-qa-agent"],
    autoFix: false,
    closeCondition: "多模态视觉语义与对应实测检查通过",
  };
}

/** 建站闭环内生产构建浏览器实测配置解析结果。 */
export interface InLoopBrowserConfig {
  enabled: boolean;
  buildMode: "production" | "preview";
  port?: string;
  targetUrl?: string;
}

/**
 * 解析建站闭环浏览器实测开关：
 * - 当 SITEFORGE_IN_LOOP_BROWSER !== "0" 且配置了生产/预览候选服务时默认开启（优先隔离生产构建）；
 * - 在 Vitest 单元测试中若未显式开启或未配置专用验收地址则自动跳过，避免干扰离线单测。
 */
export function resolveInLoopBrowserConfig(options: {
  inLoopBrowserCheck?: boolean;
  port?: string;
  productionBuildUrl?: string;
} = {}): InLoopBrowserConfig {
  if (options.inLoopBrowserCheck === false || process.env.SITEFORGE_IN_LOOP_BROWSER === "0") {
    return { enabled: false, buildMode: "preview" };
  }

  const productionUrl = options.productionBuildUrl || process.env.SITEFORGE_PRODUCTION_VERIFY_URL;
  if (productionUrl) {
    let port = options.port;
    try {
      const parsed = new URL(productionUrl);
      port = port || parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    } catch {
      // 保留传入端口
    }
    return {
      enabled: true,
      buildMode: "production",
      ...(port ? { port } : {}),
      targetUrl: productionUrl,
    };
  }

  const explicitPort = options.port || process.env.SITEFORGE_VERIFY_PORT;
  const isProductionRuntime =
    process.env.SITEFORGE_VERIFY_MODE === "production" || process.env.NODE_ENV === "production";
  if (options.inLoopBrowserCheck === true || process.env.SITEFORGE_IN_LOOP_BROWSER === "1") {
    const port = explicitPort || process.env.PORT || "3111";
    return {
      enabled: true,
      buildMode: isProductionRuntime ? "production" : "preview",
      port,
      targetUrl: `http://127.0.0.1:${port}`,
    };
  }

  if (explicitPort) {
    return {
      enabled: true,
      buildMode: isProductionRuntime ? "production" : "preview",
      port: explicitPort,
      targetUrl: `http://127.0.0.1:${explicitPort}`,
    };
  }

  if (!process.env.VITEST && process.env.PORT) {
    return {
      enabled: true,
      buildMode: isProductionRuntime ? "production" : "preview",
      port: process.env.PORT,
      targetUrl: `http://127.0.0.1:${process.env.PORT}`,
    };
  }

  return { enabled: false, buildMode: isProductionRuntime ? "production" : "preview" };
}

/** 从 builds/<runId>/media-bindings.json 收集本次发生修图/派生的页面路由，供 Playwright 额外核验。 */
export function resolveExtraMediaRoutes(buildDir?: string): string[] {
  if (!buildDir) return [];
  const file = join(buildDir, "media-bindings.json");
  if (!existsSync(file)) return [];
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as {
      bindings?: Array<{
        route?: string;
        action?: string;
        desktop?: unknown;
        mobile?: unknown;
        steps?: string[];
      }>;
    };
    const routes = new Set<string>();
    for (const entry of raw.bindings ?? []) {
      const modified =
        entry.action === "derive" ||
        entry.action === "generate-illustration" ||
        Boolean(entry.desktop || entry.mobile) ||
        Boolean(entry.steps?.some((step) => /derive|crop|generate|composite/i.test(step)));
      if (modified && entry.route && entry.route.startsWith("/") && !entry.route.includes("..")) {
        routes.add(entry.route);
      }
    }
    return [...routes].slice(0, 12);
  } catch {
    return [];
  }
}

const VisualCritiqueOwnerEnum = z.enum([
  "brand-copywriter-agent",
  "media-art-director-agent",
  "site-architect-agent",
  "ui-forge-agent",
]);

const VisualCritiqueItemSchema = z.object({
  owner: VisualCritiqueOwnerEnum,
  code: z.string().trim().min(2).max(60),
  severity: z.enum(["blocker", "warning"]).default("warning"),
  page: z.string().max(120).optional(),
  message: z.string().trim().min(4).max(300),
  next_action: z.string().trim().min(4).max(300),
  auto_fix: z.boolean().default(false),
});

const VisualCritiqueResponseSchema = z.object({
  overall_visual_score: z.number().min(0).max(100),
  summary: z.string().trim().min(4).max(300),
  findings: z.array(VisualCritiqueItemSchema).max(12).default([]),
});

export type VisualCritiqueFinding = z.infer<typeof VisualCritiqueItemSchema>;

export interface VisualCritiqueResult {
  executed: boolean;
  browserChecked: boolean;
  browserPassed: boolean;
  buildMode: "production" | "preview";
  executionModeUsed: "llm" | "deterministic" | "skipped";
  llmCalls: number;
  engine?: string;
  runId?: string;
  screenshotsInspected: number;
  /** 仅作参考展示，绝不参与发布阻断（WP-13）。 */
  visualScore?: number;
  lighthouseBudget?: CandidateLighthouseBudget;
  visualReviewReport?: VisualReviewReport;
  findings: BuildFinding[];
  summary: string;
}

export interface RunVisualCritiqueOptions {
  root: string;
  slug: string;
  runId: string;
  candidatePaths: TenantWorkspacePaths;
  browserDir: string;
  /** 构建私有目录 builds/<runId>/，用于读取 media-bindings.json 与写入 visual-review.json。 */
  buildDir?: string;
  /** 站点多语种列表，用于构建 visual-review.json 元数据。 */
  locales?: string[];
  /** 是否在建站闭环内主动唤起本地 Playwright 验收脚本（默认当配置了生产/预览服务且未显式禁用时开启）。 */
  inLoopBrowserCheck?: boolean;
  /** 隔离候选生产构建服务地址（优先于开发模式预览端口）。 */
  productionBuildUrl?: string;
  /** 显式附加需实测的改图页面路由列表。 */
  extraMediaRoutes?: string[];
  /** 可选自定义候选 Lighthouse 执行器（用于单测或受控生产探测）。 */
  lighthouseRunner?: (url: string) => Promise<unknown>;
  port?: string;
  aiMode?: "private" | "off" | "source-refinement";
  signal?: AbortSignal;
  beforeModel?: () => Promise<void>;
}

const VISUAL_CRITIQUE_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["overall_visual_score", "summary", "findings"],
  properties: {
    overall_visual_score: { type: "number" },
    summary: { type: "string" },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["owner", "code", "severity", "page", "message", "next_action", "auto_fix"],
        properties: {
          owner: {
            type: "string",
            enum: [
              "brand-copywriter-agent",
              "media-art-director-agent",
              "site-architect-agent",
              "ui-forge-agent",
            ],
          },
          code: { type: "string" },
          severity: { type: "string", enum: ["blocker", "warning"] },
          page: { type: "string" },
          message: { type: "string" },
          next_action: { type: "string" },
          auto_fix: { type: "boolean" },
        },
      },
    },
  },
};

const BrowserRunPageSchema = z.object({
  kind: z.string(),
  path: z.string().optional(),
  screenshotFile: z.string().optional(),
  blockIds: z.array(z.string()).default([]),
  modifiedMediaRoute: z.boolean().optional(),
  headerHeight: z.number().optional(),
  overflow: z.number().optional(),
  clippedCards: z.array(z.string()).default([]),
  clippedFacts: z.array(z.string()).default([]),
  cropped: z.array(z.string()).default([]),
  wrappedCodes: z.array(z.string()).default([]),
  brokenImages: z.array(z.string()).default([]),
  contrastFailures: z
    .array(
      z.object({
        tag: z.string().optional(),
        className: z.string().optional(),
        text: z.string().optional(),
        ratio: z.number().optional(),
        required: z.number().optional(),
      })
    )
    .default([]),
  headerOverlaps: z
    .array(
      z.object({
        a: z.string().optional(),
        b: z.string().optional(),
        overlapPx: z.number().optional(),
      })
    )
    .default([]),
  placeholder: z.boolean().optional(),
});

const BrowserReportSchema = z.object({
  passed: z.boolean(),
  buildMode: z.enum(["production", "preview"]).optional(),
  extraMediaRoutes: z.array(z.string()).optional(),
  localesChecked: z.array(z.string()).optional(),
  viewportsChecked: z.array(z.string()).optional(),
  errors: z.array(z.string()).default([]),
  runs: z
    .array(
      z.object({
        locale: z.string(),
        width: z.number(),
        height: z.number().optional(),
        passed: z.boolean(),
        pages: z.array(BrowserRunPageSchema).default([]),
      })
    )
    .default([]),
});

/** 将 Playwright DOM 实测报告确定性转换为带精准责任 Agent 的结构化返工发现（按问题编码路由 auto_fix）。 */
export function parseBrowserReportToFindings(rawReport: unknown): {
  valid: boolean;
  browserPassed: boolean;
  buildMode: "production" | "preview";
  localesChecked: string[];
  viewportsChecked: string[];
  pagesChecked: string[];
  extraMediaRoutes: string[];
  screenshots: VisualReviewScreenshot[];
  findings: BuildFinding[];
} {
  const parsed = BrowserReportSchema.safeParse(rawReport);
  if (!parsed.success) {
    return {
      valid: false,
      browserPassed: false,
      buildMode: "preview",
      localesChecked: [],
      viewportsChecked: [],
      pagesChecked: [],
      extraMediaRoutes: [],
      screenshots: [],
      findings: [],
    };
  }
  const findings: BuildFinding[] = [];
  const localesSet = new Set<string>(parsed.data.localesChecked ?? []);
  const viewportsSet = new Set<string>(parsed.data.viewportsChecked ?? []);
  const pagesSet = new Set<string>();
  const screenshots: VisualReviewScreenshot[] = [];

  for (const run of parsed.data.runs) {
    localesSet.add(run.locale);
    const viewportLabel = `${run.width}x${run.height ?? (run.width === 375 ? 812 : 900)}`;
    viewportsSet.add(viewportLabel);
    for (const page of run.pages) {
      const routeLabel = page.path || `/${run.locale}/${page.kind}`;
      pagesSet.add(routeLabel);
      if (page.screenshotFile) {
        screenshots.push({
          route: routeLabel,
          locale: run.locale,
          viewport: viewportLabel,
          file: page.screenshotFile,
          block_ids: page.blockIds,
          ...(page.modifiedMediaRoute ? { modified_media_route: true } : {}),
        });
      }
      const viewportTag = `${run.width}px`;
      if (page.cropped.length > 0) {
        const route = routeVisualIssueToOwner("visual-image-crop");
        findings.push(
          describeFinding({
            code: "visual-image-crop",
            owner: route.owner,
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 存在 ${page.cropped.length} 张产品实拍图裁切异常（${page.cropped.slice(0, 2).join(", ")}）`,
            evidence: `${viewportTag} cropped=${page.cropped.join(",")}`,
            next_action: "调整媒体焦点坐标 focalPoint、按槽位比例重裁或切分栏布局后重新编译",
            auto_fix: route.autoFix,
          })
        );
      }
      if (page.brokenImages.length > 0) {
        const route = routeVisualIssueToOwner("visual-broken-image");
        findings.push(
          describeFinding({
            code: "visual-broken-image",
            owner: route.owner,
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 存在 ${page.brokenImages.length} 张损坏或无法加载图片`,
            evidence: page.brokenImages.slice(0, 3).join(", "),
            next_action: "核对 raw-media 文件完整性与 /media 路径映射后重新建站",
            auto_fix: route.autoFix,
          })
        );
      }
      if (page.placeholder) {
        const route = routeVisualIssueToOwner("visual-placeholder-copy");
        findings.push(
          describeFinding({
            code: "visual-placeholder-copy",
            owner: route.owner,
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 检出待补充占位文案或跨行业错位用语`,
            evidence: `${viewportTag} ${routeLabel}`,
            next_action: "由品牌文案与架构 Agent 清理占位与跨行业错位用语并仅保留已核验事实",
            auto_fix: route.autoFix,
          })
        );
      }
      if ((page.overflow ?? 0) > 1 || page.clippedCards.length > 0 || page.clippedFacts.length > 0 || page.wrappedCodes.length > 0) {
        const route = routeVisualIssueToOwner("visual-layout-overflow");
        const parts = [
          (page.overflow ?? 0) > 1 ? `水平溢出 ${page.overflow}px` : "",
          page.clippedCards.length ? `卡片裁切 ${page.clippedCards.length}` : "",
          page.clippedFacts.length ? `参数文字截断 ${page.clippedFacts.length}` : "",
          page.wrappedCodes.length ? `款号拆行 ${page.wrappedCodes.join("/")}` : "",
        ].filter(Boolean);
        findings.push(
          describeFinding({
            code: "visual-layout-overflow",
            owner: route.owner,
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 布局溢出或截断（${parts.join("，")}）`,
            evidence: `${viewportTag} ${parts.join("; ")}`,
            next_action: "调整响应式网格列数、卡片内边距或参数换行策略后重新验证",
            auto_fix: route.autoFix,
          })
        );
      }
      if (page.contrastFailures.length > 0) {
        const route = routeVisualIssueToOwner("visual-contrast");
        const sample = page.contrastFailures
          .slice(0, 2)
          .map((c) => `${c.tag ?? "el"}(${c.ratio ?? "?"}:1<${c.required ?? 4.5}:1)`)
          .join(", ");
        findings.push(
          describeFinding({
            code: "visual-contrast",
            owner: route.owner,
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 存在 ${page.contrastFailures.length} 处真实计算样式 WCAG 对比度不达标（${sample}）`,
            evidence: `${viewportTag} contrastFailures=${sample}`,
            next_action: "校准前景色与实际渲染画布对比度（正文 >= 4.5:1，大标题 >= 3.0:1）后重新编译",
            auto_fix: route.autoFix,
          })
        );
      }
      if (page.headerOverlaps.length > 0) {
        const route = routeVisualIssueToOwner("visual-header-overlap");
        const sample = page.headerOverlaps
          .slice(0, 2)
          .map((o) => `${o.a ?? "nav"}×${o.b ?? "action"}(${o.overlapPx ?? 0}px)`)
          .join(", ");
        findings.push(
          describeFinding({
            code: "visual-header-overlap",
            owner: route.owner,
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 页头导航与右侧控件发生物理重叠（${sample}）`,
            evidence: `${viewportTag} headerOverlaps=${sample}`,
            next_action: "收敛顶栏导航项或启用紧凑导航布局，确保多语种标签不与语言切换器碰撞",
            auto_fix: route.autoFix,
          })
        );
      }
      if (typeof page.headerHeight === "number" && (page.headerHeight <= 0 || page.headerHeight > 100)) {
        const route = routeVisualIssueToOwner("visual-header-height");
        findings.push(
          describeFinding({
            code: "visual-header-height",
            owner: route.owner,
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 导航栏高度 ${page.headerHeight}px 超出合理范围`,
            evidence: `${viewportTag} headerHeight=${page.headerHeight}`,
            next_action: "收敛主导航项数量或切换紧凑页头原型",
            auto_fix: route.autoFix,
          })
        );
      }
    }
  }
  return {
    valid: true,
    browserPassed: parsed.data.passed,
    buildMode: parsed.data.buildMode ?? "preview",
    localesChecked: [...localesSet],
    viewportsChecked: [...viewportsSet],
    pagesChecked: [...pagesSet],
    extraMediaRoutes: parsed.data.extraMediaRoutes ?? [],
    screenshots,
    findings: [...new Map(findings.map((f) => [f.id, f])).values()],
  };
}

/** 构造通过 VisualReviewReportSchema 校验的 visual-review.json 产物对象（记录版本、截图、区块 ID、检查依据与责任路由）。 */
export function buildVisualReviewArtifact(params: {
  tenantId: string;
  buildRunId: string;
  buildMode: "production" | "preview";
  localesChecked: string[];
  viewportsChecked?: string[];
  pagesChecked: string[];
  extraMediaRoutes?: string[];
  screenshots: VisualReviewScreenshot[];
  findings: ReadonlyArray<BuildFinding>;
  browserChecked: boolean;
  browserPassed: boolean;
  lighthouseBudget?: CandidateLighthouseBudget;
  visualScoreReference?: number | null;
}): VisualReviewReport {
  const issues: VisualReviewIssue[] = params.findings.map((finding) => {
    const routing = routeVisualIssueToOwner(finding.code);
    const viewportMatch = (finding.evidence ?? finding.message).match(/\b(1440|375)(?:px|x\d+)?\b/);
    return {
      code: finding.code,
      category: routing.category,
      severity: finding.severity ?? "blocker",
      owner: routing.owner,
      ...(routing.secondaryOwners.length ? { secondary_owners: routing.secondaryOwners } : {}),
      close_condition: routing.closeCondition,
      ...(finding.page ? { route: finding.page } : {}),
      ...(viewportMatch ? { viewport: viewportMatch[1] === "375" ? "375x812" : "1440x900" } : {}),
      basis: (finding.evidence || finding.next_action || finding.message).slice(0, 300),
      message: finding.message.slice(0, 500),
      auto_fix: finding.auto_fix,
    };
  });

  if (params.lighthouseBudget?.status === "failed") {
    const routing = routeVisualIssueToOwner("visual-lighthouse-budget");
    for (const failure of params.lighthouseBudget.failures) {
      issues.push({
        code: "visual-lighthouse-budget",
        category: routing.category,
        severity: "warning",
        owner: routing.owner,
        secondary_owners: routing.secondaryOwners,
        close_condition: routing.closeCondition,
        basis: `LCP=${params.lighthouseBudget.lcp_ms ?? "n/a"}ms, CLS=${params.lighthouseBudget.cls ?? "n/a"}, A11y=${params.lighthouseBudget.accessibility ?? "n/a"}`,
        message: failure.slice(0, 500),
        auto_fix: routing.autoFix,
      });
    }
  }

  const hasBlockerIssue = issues.some((issue) => issue.severity === "blocker");
  const passed = params.browserChecked && params.browserPassed && !hasBlockerIssue;

  return VisualReviewReportSchema.parse({
    schema_version: 1,
    tenant_id: params.tenantId,
    build_run_id: params.buildRunId,
    build_mode: params.buildMode,
    generated_at: new Date().toISOString(),
    locales_checked: params.localesChecked,
    viewports_checked: params.viewportsChecked?.length ? params.viewportsChecked : ["1440x900", "375x812"],
    pages_checked: params.pagesChecked,
    ...(params.extraMediaRoutes?.length ? { extra_media_routes: params.extraMediaRoutes } : {}),
    screenshots: params.screenshots,
    ...(params.lighthouseBudget ? { lighthouse_budget: params.lighthouseBudget } : {}),
    ...(params.visualScoreReference !== undefined ? { visual_score_reference: params.visualScoreReference } : {}),
    issues,
    passed,
  });
}

/** 将 visual-review.json 原子落盘至 builds/<runId>/visual-review.json（纳入 candidateRevision 哈希）。 */
export function writeVisualReviewArtifact(buildDir: string, report: VisualReviewReport): VisualReviewReport {
  const validated = VisualReviewReportSchema.parse(report);
  writeJson(join(buildDir, VISUAL_REVIEW_ARTIFACT_FILE), validated);
  return validated;
}

/** 从浏览器验收输出目录挑选最具代表性的 1440px 与 375px 截图送审，受大小和数量上限保护。 */
function collectScreenshots(browserDir: string): Array<{ file: string; input: AgentImageInput }> {
  if (!existsSync(browserDir)) return [];
  const files = readdirSync(browserDir)
    .filter((f) => /\.png$/i.test(f))
    .sort((a, b) => {
      const rank = (name: string) =>
        /-1440-home\.png$/i.test(name)
          ? 0
          : /-375-home\.png$/i.test(name)
            ? 1
            : /-1440-detail\.png$/i.test(name)
              ? 2
              : /-1440-category\.png$/i.test(name)
                ? 3
                : 9;
      return rank(a) - rank(b) || a.localeCompare(b);
    });

  const picked: Array<{ file: string; input: AgentImageInput }> = [];
  for (const file of files) {
    if (picked.length >= MAX_SCREENSHOTS) break;
    try {
      const data = readFileSync(join(browserDir, file));
      if (data.byteLength === 0 || data.byteLength > MAX_SCREENSHOT_BYTES) continue;
      picked.push({ file, input: { data, ext: ".png" } });
    } catch {
      continue;
    }
  }
  return picked;
}

/** 安全探测当前解析 Agent 是否支持多模态读图，兼容仅模拟文本接口的测试替身。 */
function safeAgentSupportsImages(): boolean {
  try {
    return typeof agentAdapter.agentSupportsImages === "function" ? agentAdapter.agentSupportsImages() : false;
  } catch {
    return false;
  }
}
/** 在本机已运行生产构建或预览端口的前提下触发隔离候选的 Playwright 全语言双视口与改图页面实测。 */
async function tryCaptureInLoopBrowser(
  options: RunVisualCritiqueOptions,
  config: InLoopBrowserConfig,
  extraMediaRoutes: string[]
): Promise<boolean> {
  const port = config.port || options.port || process.env.SITEFORGE_VERIFY_PORT || process.env.PORT || "3111";
  // 先做极短健康探测，避免本地无运行服务时白等 Playwright 启动超时
  try {
    const healthUrl = config.targetUrl
      ? new URL("/healthz", config.targetUrl).toString()
      : `http://127.0.0.1:${port}/healthz`;
    const health = await fetch(healthUrl, {
      signal: AbortSignal.timeout(1200),
      cache: "no-store",
    });
    if (!health.ok) return false;
  } catch {
    return false;
  }

  const args = [
    "tools/verify-storefront.mjs",
    "--port",
    port,
    "--tenant",
    options.slug,
    "--run",
    options.runId,
    "--build-mode",
    config.buildMode,
    "--save",
    "--out",
    options.browserDir,
  ];
  if (extraMediaRoutes.length > 0) {
    args.push("--extra-routes", extraMediaRoutes.join(","));
  }

  try {
    await promisify(execFile)(
      process.execPath,
      args,
      {
        cwd: options.root,
        windowsHide: true,
        timeout: 180_000,
        maxBuffer: 1024 * 1024,
        env: {
          NODE_ENV: config.buildMode === "production" ? "production" : process.env.NODE_ENV,
          ...Object.fromEntries(
            Object.entries(process.env).filter(([key]) =>
              /^(?:PATH|PATHEXT|SystemRoot|TEMP|TMP|USERPROFILE|LOCALAPPDATA|ProgramFiles(?:\(x86\))?|BROWSER_CHANNEL|PLAYWRIGHT_BROWSERS_PATH)$/i.test(
                key
              )
            )
          ),
        },
      }
    );
    return existsSync(join(options.candidatePaths.artifactsDir, "storefront.json"));
  } catch {
    return existsSync(join(options.candidatePaths.artifactsDir, "storefront.json"));
  }
}

/** 构造 AGT-06 多模态视觉与 B2B 外贸 8 项 QA 审稿提示词。 */
export function buildVisualCritiquePrompt(screenshotFiles: readonly string[]): string {
  return [
    "你是 SiteForge 多模态视觉与质量审稿官（AGT-06 Visual & SEO/GEO Critic · B2B 外贸 8 项 QA 审稿）。",
    "请审阅以下独立站 1440px 桌面端与 375px 移动端实测截图，逐项核查 B2B 外贸上线前核心红线与基础版面问题：",
    "1. 7 秒清晰度：首屏能否在 7 秒内看懂“卖什么、核心优势、下一步点哪里”，须同时具备明确品类主标题、副定位/量化卖点与可见主 CTA；",
    "2. 60/30/10 单强调色（问题码 visual-color-drift）：是否严守黑白灰中性面 + 1 个品牌主强调色，出现多高饱和色失控时输出 visual-color-drift；",
    "3. 叠图对比度与可读性（问题码 visual-contrast）：叠加在实景图/产品图上的文字必须具备压暗蒙层或半透明底卡，杜绝裸字压图与低对比；",
    "4. 前 3 屏信任证据（问题码 visual-trust-buried）：ISO/CE/UL/RoHS/FSC 认证、量化交付/MOQ/交期、合作品牌或案例是否前置至首屏或前 3 屏，若被埋在页尾输出 visual-trust-buried；",
    "5. 视觉隐喻一致性（问题码 visual-metaphor-mixed）：产品图光影、背景底色、画框圆角与图标线宽是否统一，出现白底抠图与实景/劣质插画拼贴时输出 visual-metaphor-mixed；",
    "6. 移动端 ≥44px 触控与展会体验（问题码 visual-mobile-tap-target）：375px 移动端主按钮/表单按钮/导航触控区须 >= 44px 且首屏主 CTA 一眼可见，否则输出 visual-mobile-tap-target；",
    "7. 行动导向 CTA 文案（问题码 visual-weak-cta）：拦截 Learn More / Submit / Click Here / Read More / Best Quality 等空泛套话按钮，输出 visual-weak-cta；",
    "8. 基础版面与合规红线：图片裁切失真、标题压图或按钮遮挡、行业定位错位、已禁用区块误入。",
    "按给定 JSON Schema 输出客观参考评分（0-100，仅作参考不作阻断）及具体返工单，每条发现必须准确指定责任 Agent：",
    "- brand-copywriter-agent（文案空洞、空泛 CTA visual-weak-cta、过长撑爆卡片、语种混杂、行业错位）",
    "- media-art-director-agent（SKU/出处不符、图片裁切失真、视觉隐喻混用 visual-metaphor-mixed、焦点偏移、撞图或清晰度不足）",
    "- site-architect-agent（导航臃肿、标题压图、手机首屏不可用、信任证据埋没 visual-trust-buried、色彩失控 visual-color-drift、区块明暗节律撞色）",
    "- ui-forge-agent（移动端触控不足 44px visual-mobile-tap-target、组件间距、响应式对齐、已禁用区块误入、对比度异常）",
    `已附截图：${screenshotFiles.join(", ")}`,
  ].join("\n");
}

/**
 * 运行 AGT-06 视觉与浏览器实测审稿：
 * - 按 resolveInLoopBrowserConfig 决定是否自动对隔离生产构建执行 Playwright 全语言双视口与改图页面实测；
 * - 将 DOM 断言通过 routeVisualIssueToOwner 路由至对应责任 Agent；
 * - 集成可选候选 Lighthouse 预算评估（无外部 CLI 时优雅 skipped）；
 * - 若支持多模态读图且有截图，提交视觉大模型给出仅作参考的视觉评分与定向返工单，并产出 visual-review.json。
 */
export async function runVisualCritique(
  options: RunVisualCritiqueOptions
): Promise<VisualCritiqueResult> {
  options.signal?.throwIfAborted();
  const browserConfig = resolveInLoopBrowserConfig({
    inLoopBrowserCheck: options.inLoopBrowserCheck,
    port: options.port,
    productionBuildUrl: options.productionBuildUrl,
  });
  const extraMediaRoutes = options.extraMediaRoutes ?? resolveExtraMediaRoutes(options.buildDir);
  const reportFile = join(options.candidatePaths.artifactsDir, "storefront.json");

  if (!existsSync(reportFile) && browserConfig.enabled) {
    await tryCaptureInLoopBrowser(options, browserConfig, extraMediaRoutes);
  }

  let browserChecked = false;
  let browserPassed = false;
  let effectiveBuildMode: "production" | "preview" = browserConfig.buildMode;
  let localesChecked: string[] = options.locales ?? [];
  let viewportsChecked: string[] = ["1440x900", "375x812"];
  let pagesChecked: string[] = [];
  let screenshots: VisualReviewScreenshot[] = [];
  const findings: BuildFinding[] = [];

  if (existsSync(reportFile)) {
    try {
      const raw = JSON.parse(readFileSync(reportFile, "utf8")) as unknown;
      const dom = parseBrowserReportToFindings(raw);
      if (dom.valid) {
        browserChecked = true;
        browserPassed = dom.browserPassed;
        effectiveBuildMode = dom.buildMode;
        if (dom.localesChecked.length) localesChecked = dom.localesChecked;
        if (dom.viewportsChecked.length) viewportsChecked = dom.viewportsChecked;
        pagesChecked = dom.pagesChecked;
        screenshots = dom.screenshots;
        findings.push(...dom.findings);
      }
    } catch {
      // 报告损坏时按未实测处理
    }
  }

  const shots = collectScreenshots(options.browserDir);
  if (screenshots.length === 0 && shots.length > 0) {
    for (const s of shots) {
      const m = s.file.match(/-([a-z]{2})-(1440|375)-([a-z0-9-]+)\.png$/i);
      screenshots.push({
        route: m ? `/${m[1]}/${m[3]}` : `/${s.file}`,
        locale: m?.[1] ?? (localesChecked[0] || "en"),
        viewport: m?.[2] === "375" ? "375x812" : "1440x900",
        file: s.file,
        block_ids: [],
      });
    }
  }

  let llmCalls = 0;
  let engine: string | undefined;
  let runId: string | undefined;
  let visualScore: number | undefined;
  let llmSummary: string | undefined;

  if (shots.length > 0 && options.aiMode !== "off" && safeAgentSupportsImages()) {
    try {
      await options.beforeModel?.();
      const prompt = buildVisualCritiquePrompt(shots.map((s) => s.file));
      const res = await agentAdapter.runAgentTask(
        prompt,
        options.signal,
        VISUAL_CRITIQUE_JSON_SCHEMA,
        shots.map((s) => s.input)
      );
      llmCalls = 1;
      engine = res.engine;
      runId = res.runId;
      const parsed = VisualCritiqueResponseSchema.safeParse(JSON.parse(res.text));
      if (parsed.success) {
        // WP-13：截图视觉评分严格仅作参考展示，绝不转化为阻断发现
        visualScore = parsed.data.overall_visual_score;
        llmSummary = parsed.data.summary;
        for (const item of parsed.data.findings) {
          const code = item.code.startsWith("visual-") ? item.code : `visual-${item.code}`;
          const routed = routeVisualIssueToOwner(code);
          findings.push(
            describeFinding({
              code,
              owner: routed.category !== "other" ? routed.owner : item.owner,
              severity: item.severity,
              status: item.severity === "blocker" ? "blocked" : "review",
              ...(item.page ? { page: item.page } : {}),
              message: item.message,
              next_action: item.next_action,
              auto_fix: item.auto_fix || routed.autoFix,
            })
          );
        }
      }
    } catch (error) {
      options.signal?.throwIfAborted();
      if (error instanceof Error && options.signal?.aborted) throw error;
    }
  }

  const lighthouseTargetUrl =
    browserChecked && browserConfig.targetUrl
      ? `${browserConfig.targetUrl.replace(/\/$/, "")}/preview/${options.slug}/${options.runId}/${localesChecked[0] || "en"}`
      : undefined;
  const lighthouseBudget = await evaluateCandidateLighthouseBudget({
    targetUrl: lighthouseTargetUrl,
    runner: options.lighthouseRunner,
  });

  const deduped = [...new Map(findings.map((f) => [f.id, f])).values()];
  const visualReviewReport = buildVisualReviewArtifact({
    tenantId: options.slug,
    buildRunId: options.runId,
    buildMode: effectiveBuildMode,
    localesChecked,
    viewportsChecked,
    pagesChecked,
    extraMediaRoutes,
    screenshots,
    findings: deduped,
    browserChecked,
    browserPassed,
    lighthouseBudget,
    visualScoreReference: visualScore ?? null,
  });

  const executionModeUsed: VisualCritiqueResult["executionModeUsed"] =
    llmCalls > 0 ? "llm" : browserChecked ? "deterministic" : "skipped";

  const summary =
    llmSummary ??
    (browserChecked
      ? `浏览器双视口实测（${effectiveBuildMode}）${browserPassed ? "通过" : "未通过"}，审阅截图 ${shots.length} 张，视觉发现 ${deduped.length} 项`
      : "未触发或未检出匹配版本的浏览器实测报告（仅执行静态清单质量门禁）");

  return {
    executed: browserChecked || llmCalls > 0,
    browserChecked,
    browserPassed,
    buildMode: effectiveBuildMode,
    executionModeUsed,
    llmCalls,
    ...(engine ? { engine } : {}),
    ...(runId ? { runId } : {}),
    screenshotsInspected: shots.length,
    ...(visualScore !== undefined ? { visualScore } : {}),
    lighthouseBudget,
    visualReviewReport,
    findings: deduped,
    summary,
  };
}
