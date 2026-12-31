/**
 * @file 前台运行评测（200 分）
 * @description 把评测集各基准站编译后的独立站写入临时数据根目录，用生产构建的平台渲染，
 * 在无头浏览器中按 Lighthouse 移动端节流测量 LCP/CLS/传输体积，运行 axe-core WCAG 2.1 AA 扫描，
 * 并校验产品详情页（product-detail）、分类页、关于页与联系页的链接、可访问性与移动端布局。
 * 当 bench/sites.json 缺失时自动回退至 tools/bench/corpus/ 4 行业脱敏离线语料。
 * 用法：pnpm build:platform 后执行 pnpm bench:runtime [--port 3199] [--offline] [id...]。
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { CompiledTenantSite } from "../../packages/contracts/src/index";
import { IngestorEngine } from "../../packages/ingestor/src/index";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths } from "../../packages/generator/src/index";
import { HeadlessBrowser, type CdpMessage } from "./browser.ts";
import {
  applyBenchBlueprintOverrides,
  buildAxeRunExpression,
  buildPageProbeExpression,
  isMainModule,
  loadAxeCoreSource,
  loadBenchmarkSources,
  materializeSyntheticDossierMedia,
  scoreWcagAudit,
  selectBenchmarkRoutes,
  type AxeViolationSummary,
  type RuntimeHomeVisualSignature,
  type SelectedBenchRoute,
  type WcagAuditSummary,
} from "./common.ts";

export interface RuntimeScoreItem {
  key: string;
  weight: number;
  score: number | null;
  note: string;
}

export interface PageMetrics {
  url: string;
  route: string;
  pageType: SelectedBenchRoute["pageType"];
  status: number;
  lcp: number | null;
  cls: number;
  fcp: number | null;
  bytes: number;
  jsBytes: number;
  requests: number;
  errors: string[];
  a11y: WcagAuditSummary;
  mobile: { passed: number; total: number; failed: string[] };
  links: string[];
  homeVisual?: RuntimeHomeVisualSignature;
}

export interface PreparedBenchTenant {
  id: string;
  tenantId: string;
  sourceMode: "snapshots" | "offline-corpus";
  site: CompiledTenantSite;
}

interface RawPageProbeResult {
  lcp: number | null;
  cls: number;
  fcp: number | null;
  a11y: { passed: number; total: number; failed: string[] };
  mobile: { passed: number; total: number; failed: string[] };
  links: string[];
  homeVisual?: RuntimeHomeVisualSignature;
}

interface RawAxeResult {
  passes: number;
  criticalCount: number;
  seriousCount: number;
  moderateCount: number;
  minorCount: number;
  violations: AxeViolationSummary[];
}

const root = resolve(import.meta.dirname, "../..");
const runtimeRoot = join(root, "bench", "reports", "runtime-root");
const platformDir = join(root, "apps", "platform");

// Lighthouse 默认移动端节流：150ms RTT、1.6Mbps 下行、750kbps 上行、4 倍 CPU 降速。
const NETWORK = {
  offline: false,
  latency: 150,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
};
const CPU_RATE = 4;
const MOBILE = { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true };
const DESKTOP = { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false };

const PAGE_PROBE = buildPageProbeExpression();
const AXE_RUN_PROBE = buildAxeRunExpression();

const PERF_INIT = `window.__sfPerf = { lcp: null, cls: 0 };
try {
  new PerformanceObserver((list) => { const e = list.getEntries(); window.__sfPerf.lcp = e[e.length - 1].startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__sfPerf.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
} catch {}`;

/** 线性评分：≤good 得 1，≥poor 得 0。 */
export function grade(value: number, good: number, poor: number): number {
  if (value <= good) return 1;
  if (value >= poor) return 0;
  return (poor - value) / (poor - good);
}

/** 选取每站要测量的页面：首页（节流测性能）+ 分类、产品详情（product-detail）、关于、联系及补充导航页。 */
export function pagesOf(
  site: CompiledTenantSite,
  tenantId: string,
  baseUrl: string
): Array<{ url: string; route: string; pageType: SelectedBenchRoute["pageType"] }> {
  return selectBenchmarkRoutes(site).map((item) => ({
    route: item.route,
    pageType: item.pageType,
    url: `${baseUrl}/sites/${tenantId}${item.route}`,
  }));
}

/** 把评测集各站逐个编译为独立站并写入临时数据根目录，断网语料模式同时物化合成 PNG 媒体。 */
export function prepareTenants(options: {
  only?: readonly string[];
  forceOffline?: boolean;
} = {}): { mode: "snapshots" | "offline-corpus"; tenants: PreparedBenchTenant[] } {
  const { mode, sources } = loadBenchmarkSources(root, {
    only: options.only,
    forceOffline: options.forceOffline,
  });
  const ingestor = new IngestorEngine();
  const generator = new SiteGeneratorEngine();
  rmSync(runtimeRoot, { recursive: true, force: true });

  const tenants: PreparedBenchTenant[] = [];
  for (const source of sources) {
    if (!source.crawledOk || !source.html.trim()) continue;
    const analyzed = ingestor.analyzeHtmlToBlueprint(source.html, {
      sourceUrl: source.finalUrl,
      cssTexts: source.cssTexts,
    });
    const blueprint = applyBenchBlueprintOverrides(
      analyzed.blueprint,
      source.designTokenOverrides
    );
    const tenantId = `bench-${source.id}`;
    const scopedDossier = { ...source.dossier, tenantId };
    const site = generator.compileSiteManifest(scopedDossier, blueprint);
    const paths = resolveTenantWorkspacePaths(runtimeRoot, tenantId);
    mkdirSync(join(paths.siteCompiledJsonFile, ".."), { recursive: true });
    mkdirSync(paths.dossierDir, { recursive: true });
    writeFileSync(paths.siteCompiledJsonFile, JSON.stringify(site));
    writeFileSync(paths.dossierFile, JSON.stringify(scopedDossier));
    writeFileSync(paths.blueprintFile, JSON.stringify(blueprint));

    if (source.sourceMode === "offline-corpus") {
      materializeSyntheticDossierMedia(
        scopedDossier,
        paths.sitePublicMediaDir,
        site.designTokens.primaryColor
      );
    }

    tenants.push({
      id: source.id,
      tenantId,
      sourceMode: source.sourceMode,
      site,
    });
  }
  return { mode, tenants };
}

/** 以生产模式启动平台，数据根目录指向临时工作区。 */
async function startPlatform(port: number, baseUrl: string): Promise<ChildProcess> {
  if (!existsSync(join(platformDir, ".next", "BUILD_ID"))) {
    throw new Error("缺少平台生产构建，请先执行 pnpm build:platform。");
  }
  const nextBin = join(platformDir, "node_modules", "next", "dist", "bin", "next");
  const proc = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: platformDir,
    env: { ...process.env, SITEFORGE_ROOT: runtimeRoot, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let log = "";
  proc.stdout?.on("data", (d) => {
    log += String(d);
  });
  proc.stderr?.on("data", (d) => {
    log += String(d);
  });
  for (let i = 0; i < 120; i += 1) {
    if (proc.exitCode !== null) throw new Error("平台进程提前退出：" + log.slice(-800));
    const ok = await fetch(`${baseUrl}/healthz`)
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) return proc;
    await delay(500);
  }
  stopPlatform(proc);
  throw new Error("平台 60 秒内未就绪：" + log.slice(-800));
}

/** 结束平台进程及其子进程。 */
function stopPlatform(proc: ChildProcess): void {
  if (proc.pid === undefined || proc.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    proc.kill("SIGTERM");
  }
}

/** 在独立标签页中加载页面并采集性能、axe-core WCAG 2.1 AA 可访问性与移动端指标。 */
async function measure(
  browser: HeadlessBrowser,
  target: { url: string; route: string; pageType: SelectedBenchRoute["pageType"] },
  throttled: boolean,
  axeSource: string | null,
  stubExternalHttps: boolean
): Promise<PageMetrics> {
  const { targetId } = (await browser.send("Target.createTarget", { url: "about:blank" })) as {
    targetId: string;
  };
  const { sessionId } = (await browser.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  })) as { sessionId: string };
  const types = new Map<string, string>();
  let status = 0;
  let bytes = 0;
  let jsBytes = 0;
  let requests = 0;
  let loaded = false;
  const errors: string[] = [];

  const off = browser.on((msg: CdpMessage) => {
    if (msg.sessionId !== sessionId || !msg.params) return;
    const p = msg.params;
    if (msg.method === "Fetch.requestPaused" && stubExternalHttps) {
      const requestId = String(p.requestId ?? "");
      if (requestId) {
        void browser
          .send(
            "Fetch.fulfillRequest",
            {
              requestId,
              responseCode: 200,
              responseHeaders: [{ name: "Content-Type", value: "text/css; charset=utf-8" }],
              body: "",
            },
            sessionId
          )
          .catch(() => undefined);
      }
      return;
    }
    if (msg.method === "Network.responseReceived") {
      const response = p.response as { status: number; url: string };
      types.set(String(p.requestId), String(p.type));
      if (p.type === "Document" && !status) status = response.status;
      if (response.status >= 400) errors.push(`${response.status} ${response.url.slice(0, 120)}`);
    } else if (msg.method === "Network.loadingFinished") {
      const size = Number(p.encodedDataLength) || 0;
      bytes += size;
      requests += 1;
      if (types.get(String(p.requestId)) === "Script") jsBytes += size;
    } else if (msg.method === "Runtime.exceptionThrown") {
      const d = p.exceptionDetails as { text?: string; exception?: { description?: string } };
      errors.push((d.exception?.description ?? d.text ?? "exception").slice(0, 160));
    } else if (msg.method === "Runtime.consoleAPICalled" && p.type === "error") {
      errors.push(
        String(
          (p.args as Array<{ value?: unknown; description?: string }>)?.[0]?.value ??
            "console.error"
        ).slice(0, 160)
      );
    } else if (msg.method === "Page.loadEventFired") {
      loaded = true;
    }
  });

  try {
    await browser.send("Page.enable", {}, sessionId);
    await browser.send("Network.enable", {}, sessionId);
    await browser.send("Runtime.enable", {}, sessionId);
    if (stubExternalHttps) {
      await browser.send(
        "Fetch.enable",
        { patterns: [{ urlPattern: "https://*" }] },
        sessionId
      );
    }
    await browser.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId);
    await browser.send("Emulation.setDeviceMetricsOverride", throttled ? MOBILE : DESKTOP, sessionId);
    if (throttled) {
      await browser.send("Network.emulateNetworkConditions", NETWORK, sessionId);
      await browser.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE }, sessionId);
    }
    await browser.send("Page.addScriptToEvaluateOnNewDocument", { source: PERF_INIT }, sessionId);
    await browser.send("Page.navigate", { url: target.url }, sessionId);
    const deadline = Date.now() + 60_000;
    while (!loaded && Date.now() < deadline) await delay(100);
    await delay(throttled ? 2500 : 800);

    const probeRes = (await browser.send(
      "Runtime.evaluate",
      { expression: PAGE_PROBE, returnByValue: true },
      sessionId
    )) as { result?: { value?: RawPageProbeResult } };
    const probe = probeRes.result?.value;
    if (!probe) throw new Error("页面探针无返回");

    let a11y: WcagAuditSummary = {
      engine: "dom-fallback",
      wcagLevel: "2.1-AA",
      passed: probe.a11y.passed,
      total: probe.a11y.total,
      failed: [...probe.a11y.failed],
      criticalCount: 0,
      seriousCount: 0,
      moderateCount: 0,
      minorCount: 0,
      violations: [],
    };

    if (axeSource) {
      try {
        await browser.send(
          "Runtime.evaluate",
          { expression: axeSource, returnByValue: false },
          sessionId
        );
        const axeRes = (await browser.send(
          "Runtime.evaluate",
          { expression: AXE_RUN_PROBE, awaitPromise: true, returnByValue: true },
          sessionId
        )) as { result?: { value?: RawAxeResult | null } };
        const axe = axeRes.result?.value;
        if (axe) {
          const axeFailedLabels = axe.violations
            .filter((v) => v.impact === "critical" || v.impact === "serious")
            .map((v) => `axe[${v.impact}]:${v.id}(${v.nodes})`);
          a11y = {
            engine: "axe-core",
            wcagLevel: "2.1-AA",
            passed: probe.a11y.passed,
            total: probe.a11y.total,
            failed: [...probe.a11y.failed, ...axeFailedLabels],
            criticalCount: axe.criticalCount,
            seriousCount: axe.seriousCount,
            moderateCount: axe.moderateCount,
            minorCount: axe.minorCount,
            violations: axe.violations,
          };
        }
      } catch (axeError) {
        errors.push(`axe-core 扫描异常: ${(axeError as Error).message.slice(0, 120)}`);
      }
    }

    return {
      url: target.url,
      route: target.route,
      pageType: target.pageType,
      status,
      bytes,
      jsBytes,
      requests,
      errors,
      lcp: probe.lcp,
      cls: probe.cls,
      fcp: probe.fcp,
      a11y,
      mobile: probe.mobile,
      links: probe.links,
      ...(target.pageType === "home" && probe.homeVisual ? { homeVisual: probe.homeVisual } : {}),
    };
  } finally {
    off();
    await browser.send("Target.closeTarget", { targetId }).catch(() => undefined);
  }
}

/** 执行完整前台运行期评测并输出 bench/reports/runtime.json。 */
export async function runRuntimeBench(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const portArg = argv.indexOf("--port");
  const port = portArg >= 0 ? Number(argv[portArg + 1]) : 3199;
  const forceOffline = argv.includes("--offline") || argv.includes("--corpus");
  const only = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--port");
  const baseUrl = `http://127.0.0.1:${port}`;

  const { mode, tenants } = prepareTenants({ only, forceOffline });
  if (!tenants.length) {
    throw new Error("没有可用的评测站点或离线基准语料。");
  }

  const axeSource = loadAxeCoreSource();
  const stubExternalHttps = mode === "offline-corpus" || forceOffline;
  console.log(
    `[bench:runtime] 模式=${mode} 站点数=${tenants.length} WCAG引擎=${axeSource ? "axe-core (WCAG 2.1 AA)" : "dom-fallback"}`
  );

  const server = await startPlatform(port, baseUrl);
  const browser = await HeadlessBrowser.launch();
  const perSite: Array<{
    id: string;
    tenantId: string;
    pages: PageMetrics[];
    brokenLinks: string[];
    homeVisual?: RuntimeHomeVisualSignature;
  }> = [];

  try {
    for (const t of tenants) {
      const targets = pagesOf(t.site, t.tenantId, baseUrl);
      const pages: PageMetrics[] = [];
      for (const [i, target] of targets.entries()) {
        try {
          pages.push(await measure(browser, target, i === 0, axeSource, stubExternalHttps));
        } catch (error) {
          pages.push({
            url: target.url,
            route: target.route,
            pageType: target.pageType,
            status: 0,
            lcp: null,
            cls: 0,
            fcp: null,
            bytes: 0,
            jsBytes: 0,
            requests: 0,
            errors: [(error as Error).message],
            a11y: {
              engine: axeSource ? "axe-core" : "dom-fallback",
              wcagLevel: "2.1-AA",
              passed: 0,
              total: 1,
              failed: ["无法加载"],
              criticalCount: 1,
              seriousCount: 0,
              moderateCount: 0,
              minorCount: 0,
              violations: [],
            },
            mobile: { passed: 0, total: 1, failed: ["无法加载"] },
            links: [],
          });
        }
      }

      const links = [...new Set(pages.flatMap((p) => p.links))]
        .filter((l) => !l.includes("#"))
        .slice(0, 80);
      const brokenLinks: string[] = [];
      for (const link of links) {
        const res = await fetch(link, { redirect: "follow" }).catch(() => null);
        if (!res || res.status >= 400) {
          brokenLinks.push(`${res?.status ?? "ERR"} ${link.replace(baseUrl, "")}`);
        }
      }

      const home = pages[0]!;
      const siteCrit = pages.reduce((n, p) => n + p.a11y.criticalCount, 0);
      const siteSer = pages.reduce((n, p) => n + p.a11y.seriousCount, 0);
      const hasDetail = pages.some((p) => p.pageType === "product-detail" && p.status === 200);

      console.log(
        `■ ${t.id.padEnd(18)} LCP ${home.lcp?.toFixed(0) ?? "-"}ms CLS ${home.cls.toFixed(3)} ${(home.bytes / 1024).toFixed(0)}KB JS ${(home.jsBytes / 1024).toFixed(0)}KB · 页面 ${pages.length} 详情覆盖 ${hasDetail ? "OK" : "MISS"} · axe critical=${siteCrit} serious=${siteSer} · 链接 ${links.length} 失效 ${brokenLinks.length}` +
          (brokenLinks.length ? `\n   失效: ${brokenLinks.slice(0, 3).join(" | ")}` : "") +
          pages
            .filter(
              (p) =>
                p.errors.length ||
                p.a11y.failed.length ||
                p.mobile.failed.length ||
                p.a11y.criticalCount > 0 ||
                p.a11y.seriousCount > 0
            )
            .map(
              (p) =>
                `\n   [${p.pageType}] ${p.url.replace(baseUrl, "")}: ${[
                  ...p.a11y.failed,
                  ...p.mobile.failed,
                  ...p.errors.slice(0, 2),
                ].join("；")}`
            )
            .join("")
      );

      perSite.push({
        id: t.id,
        tenantId: t.tenantId,
        pages,
        brokenLinks,
        ...(home.homeVisual ? { homeVisual: home.homeVisual } : {}),
      });
    }
  } finally {
    await browser.close();
    stopPlatform(server);
  }

  const avg = (values: number[]) =>
    values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
  const homes = perSite.map((s) => s.pages[0]!);
  const all = perSite.flatMap((s) => s.pages);
  const detailExpectedSites = tenants.filter((t) =>
    t.site.pages.some((p) => p.locale === t.site.defaultLocale && p.pageType === "product-detail")
  ).length;
  const detailMeasuredSites = perSite.filter((s) =>
    s.pages.some((p) => p.pageType === "product-detail" && p.status === 200)
  ).length;
  const productDetailCoverage =
    detailExpectedSites > 0 ? detailMeasuredSites / detailExpectedSites : 1;

  const axeSummary = {
    engine: axeSource ? ("axe-core" as const) : ("dom-fallback" as const),
    wcagLevel: "2.1-AA" as const,
    totalCritical: all.reduce((n, p) => n + p.a11y.criticalCount, 0),
    totalSerious: all.reduce((n, p) => n + p.a11y.seriousCount, 0),
    totalModerate: all.reduce((n, p) => n + p.a11y.moderateCount, 0),
    totalMinor: all.reduce((n, p) => n + p.a11y.minorCount, 0),
    pagesWithCritical: all.filter((p) => p.a11y.criticalCount > 0).length,
    pagesWithSerious: all.filter((p) => p.a11y.seriousCount > 0).length,
  };

  const items: RuntimeScoreItem[] = [
    {
      key: "lcp",
      weight: 40,
      score: avg(homes.map((p) => (p.lcp == null ? 0 : grade(p.lcp, 2500, 4000)))),
      note: `首页 LCP 均值 ${avg(homes.map((p) => p.lcp ?? 0)).toFixed(0)}ms（移动端节流）`,
    },
    {
      key: "cls",
      weight: 30,
      score: avg(homes.map((p) => grade(p.cls, 0.1, 0.25))),
      note: `CLS 均值 ${avg(homes.map((p) => p.cls)).toFixed(3)}`,
    },
    {
      key: "weight",
      weight: 30,
      score: avg(homes.map((p) => grade(p.bytes, 500 * 1024, 1600 * 1024))),
      note: `首页传输 ${(avg(homes.map((p) => p.bytes)) / 1024).toFixed(0)}KB`,
    },
    {
      key: "js",
      weight: 20,
      score: avg(homes.map((p) => grade(p.jsBytes, 150 * 1024, 450 * 1024))),
      note: `首页脚本 ${(avg(homes.map((p) => p.jsBytes)) / 1024).toFixed(0)}KB`,
    },
    {
      key: "links",
      weight: 30,
      score: avg(
        perSite.map((s) => {
          const n = new Set(s.pages.flatMap((p) => p.links)).size;
          return n ? Math.max(0, 1 - s.brokenLinks.length / n) : 0;
        })
      ),
      note: `失效链接 ${perSite.reduce((n, s) => n + s.brokenLinks.length, 0)} 条`,
    },
    {
      key: "a11y",
      weight: 20,
      score: avg(all.map((p) => scoreWcagAudit(p.a11y))),
      note: `${axeSummary.engine} critical=${axeSummary.totalCritical} serious=${axeSummary.totalSerious} · ${all.filter((p) => !p.a11y.failed.length).length}/${all.length} 页通过`,
    },
    {
      key: "mobile",
      weight: 20,
      score: avg(all.map((p) => p.mobile.passed / p.mobile.total)),
      note: `${all.filter((p) => !p.mobile.failed.length).length}/${all.length} 页全部通过`,
    },
    {
      key: "errors",
      weight: 10,
      score: avg(all.map((p) => (p.status === 200 && !p.errors.length ? 1 : 0))),
      note: `${all.filter((p) => p.errors.length || p.status !== 200).length} 页有报错或非 200`,
    },
  ];

  const score = items.reduce((s, i) => s + i.weight * (i.score ?? 0), 0);
  console.log("\n前台运行各项：");
  for (const i of items) {
    console.log(`   ${i.key.padEnd(8)} ${(i.weight * (i.score ?? 0)).toFixed(1).padStart(5)}/${i.weight}  ${i.note}`);
  }
  console.log(
    `产品详情页覆盖率 ${(productDetailCoverage * 100).toFixed(0)}%（${detailMeasuredSites}/${detailExpectedSites}） · WCAG 2.1 AA critical=${axeSummary.totalCritical} serious=${axeSummary.totalSerious}`
  );
  console.log(`前台运行 ${score.toFixed(1)} / 200（站点 ${perSite.length}，页面 ${all.length}）`);

  const reportDir = join(root, "bench", "reports");
  mkdirSync(reportDir, { recursive: true });
  writeFileSync(
    join(reportDir, "runtime.json"),
    JSON.stringify(
      {
        mode,
        score,
        productDetailCoverage,
        axeSummary,
        items,
        measuredAt: new Date().toISOString(),
        sites: perSite,
      },
      null,
      2
    )
  );
}

if (isMainModule(import.meta.url)) {
  await runRuntimeBench();
}
