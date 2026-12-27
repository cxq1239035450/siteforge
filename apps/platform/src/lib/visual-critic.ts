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
import type { BuildFinding } from "@siteforge/contracts";
import type { TenantWorkspacePaths } from "@siteforge/generator";
import { describeFinding } from "./build-gates";

const MAX_SCREENSHOTS = 4;
const MAX_SCREENSHOT_BYTES = 4 * 1024 * 1024;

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
  executionModeUsed: "llm" | "deterministic" | "skipped";
  llmCalls: number;
  engine?: string;
  runId?: string;
  screenshotsInspected: number;
  visualScore?: number;
  findings: BuildFinding[];
  summary: string;
}

export interface RunVisualCritiqueOptions {
  root: string;
  slug: string;
  runId: string;
  candidatePaths: TenantWorkspacePaths;
  browserDir: string;
  /** 是否在建站闭环内主动唤起本地 Playwright 验收脚本（需要本机预跑平台服务端口）。 */
  inLoopBrowserCheck?: boolean;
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
  errors: z.array(z.string()).default([]),
  runs: z
    .array(
      z.object({
        locale: z.string(),
        width: z.number(),
        passed: z.boolean(),
        pages: z.array(BrowserRunPageSchema).default([]),
      })
    )
    .default([]),
});

/** 将 Playwright DOM 实测报告确定性转换为带精准责任 Agent 的结构化返工发现。 */
export function parseBrowserReportToFindings(rawReport: unknown): {
  valid: boolean;
  browserPassed: boolean;
  findings: BuildFinding[];
} {
  const parsed = BrowserReportSchema.safeParse(rawReport);
  if (!parsed.success) return { valid: false, browserPassed: false, findings: [] };
  const findings: BuildFinding[] = [];
  for (const run of parsed.data.runs) {
    for (const page of run.pages) {
      const routeLabel = page.path || `/${run.locale}/${page.kind}`;
      const viewportTag = `${run.width}px`;
      if (page.cropped.length > 0) {
        findings.push(
          describeFinding({
            code: "visual-image-crop",
            owner: "media-art-director-agent",
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 存在 ${page.cropped.length} 张产品实拍图裁切异常（${page.cropped.slice(0, 2).join(", ")}）`,
            evidence: `${viewportTag} cropped=${page.cropped.join(",")}`,
            next_action: "调整媒体焦点坐标 focalPoint、mediaRole 或匹配容器画幅比例后重新编译",
            auto_fix: true,
          })
        );
      }
      if (page.brokenImages.length > 0) {
        findings.push(
          describeFinding({
            code: "visual-broken-image",
            owner: "media-art-director-agent",
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 存在 ${page.brokenImages.length} 张损坏或无法加载图片`,
            evidence: page.brokenImages.slice(0, 3).join(", "),
            next_action: "核对 raw-media 文件完整性与 /media 路径映射后重新建站",
            auto_fix: false,
          })
        );
      }
      if (page.placeholder) {
        findings.push(
          describeFinding({
            code: "visual-placeholder-copy",
            owner: "brand-copywriter-agent",
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 检出待补充占位文案或跨行业错位用语`,
            evidence: `${viewportTag} ${routeLabel}`,
            next_action: "由品牌文案 Agent 清理占位与跨行业套话并仅保留已核验事实",
            auto_fix: true,
          })
        );
      }
      if ((page.overflow ?? 0) > 1 || page.clippedCards.length > 0 || page.clippedFacts.length > 0 || page.wrappedCodes.length > 0) {
        const parts = [
          (page.overflow ?? 0) > 1 ? `水平溢出 ${page.overflow}px` : "",
          page.clippedCards.length ? `卡片裁切 ${page.clippedCards.length}` : "",
          page.clippedFacts.length ? `参数文字截断 ${page.clippedFacts.length}` : "",
          page.wrappedCodes.length ? `款号拆行 ${page.wrappedCodes.join("/")}` : "",
        ].filter(Boolean);
        findings.push(
          describeFinding({
            code: "visual-layout-overflow",
            owner: "ui-forge-agent",
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 布局溢出或截断（${parts.join("，")}）`,
            evidence: `${viewportTag} ${parts.join("; ")}`,
            next_action: "调整响应式网格列数、卡片内边距或参数换行策略后重新验证",
            auto_fix: false,
          })
        );
      }
      if (page.contrastFailures.length > 0) {
        const sample = page.contrastFailures
          .slice(0, 2)
          .map((c) => `${c.tag ?? "el"}(${c.ratio ?? "?"}:1<${c.required ?? 4.5}:1)`)
          .join(", ");
        findings.push(
          describeFinding({
            code: "visual-contrast",
            owner: "ui-forge-agent",
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 存在 ${page.contrastFailures.length} 处真实计算样式 WCAG 对比度不达标（${sample}）`,
            evidence: `${viewportTag} contrastFailures=${sample}`,
            next_action: "校准前景色与实际渲染画布对比度（正文 >= 4.5:1，大标题 >= 3.0:1）后重新编译",
            auto_fix: true,
          })
        );
      }
      if (page.headerOverlaps.length > 0) {
        const sample = page.headerOverlaps
          .slice(0, 2)
          .map((o) => `${o.a ?? "nav"}×${o.b ?? "action"}(${o.overlapPx ?? 0}px)`)
          .join(", ");
        findings.push(
          describeFinding({
            code: "visual-header-overlap",
            owner: "site-architect-agent",
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 页头导航与右侧控件发生物理重叠（${sample}）`,
            evidence: `${viewportTag} headerOverlaps=${sample}`,
            next_action: "收敛顶栏导航项或启用紧凑导航布局，确保多语种标签不与语言切换器碰撞",
            auto_fix: false,
          })
        );
      }
      if (typeof page.headerHeight === "number" && (page.headerHeight <= 0 || page.headerHeight > 100)) {
        findings.push(
          describeFinding({
            code: "visual-header-height",
            owner: "site-architect-agent",
            severity: "blocker",
            status: "blocked",
            page: routeLabel,
            message: `${viewportTag} ${page.kind} 导航栏高度 ${page.headerHeight}px 超出合理范围`,
            evidence: `${viewportTag} headerHeight=${page.headerHeight}`,
            next_action: "收敛主导航项数量或切换紧凑页头原型",
            auto_fix: false,
          })
        );
      }
    }
  }
  return {
    valid: true,
    browserPassed: parsed.data.passed,
    findings: [...new Map(findings.map((f) => [f.id, f])).values()],
  };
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
/** 在本机已运行预览端口的前提下触发隔离候选的 Playwright 双视口验收。 */
async function tryCaptureInLoopBrowser(options: RunVisualCritiqueOptions): Promise<boolean> {
  const port = options.port || process.env.SITEFORGE_VERIFY_PORT || process.env.PORT || "3111";
  // 先做极短健康探测，避免本地无运行服务时白等 Playwright 启动超时
  try {
    const health = await fetch(`http://127.0.0.1:${port}/healthz`, {
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    });
    if (!health.ok) return false;
  } catch {
    return false;
  }

  try {
    await promisify(execFile)(
      process.execPath,
      [
        "tools/verify-storefront.mjs",
        "--port",
        port,
        "--tenant",
        options.slug,
        "--run",
        options.runId,
        "--save",
        "--out",
        options.browserDir,
      ],
      {
        cwd: options.root,
        windowsHide: true,
        timeout: 180_000,
        maxBuffer: 1024 * 1024,
        env: {
          NODE_ENV: process.env.NODE_ENV,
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

/**
 * 运行 AGT-06 视觉与浏览器实测审稿：
 * - 读取或按需触发 Playwright 1440px/375px 验收；
 * - 将 DOM 断言转为带责任归属的返工发现；
 * - 若支持多模态读图且有截图，提交视觉大模型给出结构化视觉评审与定向返工单。
 */
export async function runVisualCritique(
  options: RunVisualCritiqueOptions
): Promise<VisualCritiqueResult> {
  options.signal?.throwIfAborted();
  const reportFile = join(options.candidatePaths.artifactsDir, "storefront.json");

  if (!existsSync(reportFile) && options.inLoopBrowserCheck) {
    await tryCaptureInLoopBrowser(options);
  }

  let browserChecked = false;
  let browserPassed = false;
  const findings: BuildFinding[] = [];

  if (existsSync(reportFile)) {
    try {
      const raw = JSON.parse(readFileSync(reportFile, "utf8")) as unknown;
      const dom = parseBrowserReportToFindings(raw);
      if (dom.valid) {
        browserChecked = true;
        browserPassed = dom.browserPassed;
        findings.push(...dom.findings);
      }
    } catch {
      // 报告损坏时按未实测处理
    }
  }

  const shots = collectScreenshots(options.browserDir);
  let llmCalls = 0;
  let engine: string | undefined;
  let runId: string | undefined;
  let visualScore: number | undefined;
  let llmSummary: string | undefined;

  if (shots.length > 0 && options.aiMode !== "off" && safeAgentSupportsImages()) {
    try {
      await options.beforeModel?.();
      const prompt = [
        "你是 SiteForge 多模态视觉与质量审稿官（AGT-06 Visual & SEO/GEO Critic）。",
        "请审阅以下独立站 1440px 桌面端与 375px 移动端实测截图，重点检查：首屏信息层级、图文对比度、图片是否裁切失真、区块明暗节律是否连续撞色、文案是否溢出或留白失衡。",
        "按给定 JSON Schema 输出客观评分（0-100）及具体返工单，每条发现必须准确指定责任 Agent：",
        "- brand-copywriter-agent（文案空洞、过长撑爆卡片、语种混杂）",
        "- media-art-director-agent（图片裁切失真、焦点偏移、撞图或清晰度不足）",
        "- site-architect-agent（导航臃肿、首页/内页结构失衡、区块明暗节律撞色）",
        "- ui-forge-agent（组件间距、响应式对齐、字体或对比度异常）",
        `已附截图：${shots.map((s) => s.file).join(", ")}`,
      ].join("\n");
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
        visualScore = parsed.data.overall_visual_score;
        llmSummary = parsed.data.summary;
        for (const item of parsed.data.findings) {
          findings.push(
            describeFinding({
              code: item.code.startsWith("visual-") ? item.code : `visual-${item.code}`,
              owner: item.owner,
              severity: item.severity,
              status: item.severity === "blocker" ? "blocked" : "review",
              ...(item.page ? { page: item.page } : {}),
              message: item.message,
              next_action: item.next_action,
              auto_fix: item.auto_fix,
            })
          );
        }
      }
    } catch (error) {
      options.signal?.throwIfAborted();
      if (error instanceof Error && options.signal?.aborted) throw error;
    }
  }

  const deduped = [...new Map(findings.map((f) => [f.id, f])).values()];
  const executionModeUsed: VisualCritiqueResult["executionModeUsed"] =
    llmCalls > 0 ? "llm" : browserChecked ? "deterministic" : "skipped";

  const summary =
    llmSummary ??
    (browserChecked
      ? `浏览器双视口实测${browserPassed ? "通过" : "未通过"}，审阅截图 ${shots.length} 张，视觉发现 ${deduped.length} 项`
      : "未触发或未检出匹配版本的浏览器实测报告（仅执行静态清单质量门禁）");

  return {
    executed: browserChecked || llmCalls > 0,
    browserChecked,
    browserPassed,
    executionModeUsed,
    llmCalls,
    ...(engine ? { engine } : {}),
    ...(runId ? { runId } : {}),
    screenshotsInspected: shots.length,
    ...(visualScore !== undefined ? { visualScore } : {}),
    findings: deduped,
    summary,
  };
}
