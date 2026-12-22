/**
 * @file 前台运行评测（200 分）
 * @description 把评测集各参考站生成的独立站写入临时数据根目录，用生产构建的平台渲染，
 * 在无头浏览器中按 Lighthouse 移动端节流测量 LCP/CLS/传输体积，并检查链接、可访问性与移动端布局。
 * 用法：pnpm build:platform 后执行 pnpm bench:runtime [--port 3199] [id...]。
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { EnterpriseDossierSchema, type CompiledTenantSite } from "../../packages/contracts/src/index";
import { IngestorEngine } from "../../packages/ingestor/src/index";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths } from "../../packages/generator/src/index";
import { HeadlessBrowser, type CdpMessage } from "./browser.ts";

interface Item { key: string; weight: number; score: number | null; note: string }

interface PageMetrics {
  url: string;
  status: number;
  lcp: number | null;
  cls: number;
  fcp: number | null;
  bytes: number;
  jsBytes: number;
  requests: number;
  errors: string[];
  a11y: { passed: number; total: number; failed: string[] };
  mobile: { passed: number; total: number; failed: string[] };
  links: string[];
}

const root = resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const portArg = args.indexOf("--port");
const port = portArg >= 0 ? Number(args[portArg + 1]) : 3199;
const only = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--port");
const runtimeRoot = join(root, "bench", "reports", "runtime-root");
const platformDir = join(root, "apps", "platform");
const base = `http://127.0.0.1:${port}`;

// Lighthouse 默认移动端节流：150ms RTT、1.6Mbps 下行、750kbps 上行、4 倍 CPU 降速。
const NETWORK = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };
const CPU_RATE = 4;
const MOBILE = { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true };
const DESKTOP = { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false };

/** 线性评分：≤good 得 1，≥poor 得 0。 */
function grade(value: number, good: number, poor: number): number {
  if (value <= good) return 1;
  if (value >= poor) return 0;
  return (poor - value) / (poor - good);
}

/** 把评测集参考站逐个编译为独立站，写入临时数据根目录，返回租户与首页路由。 */
function prepareTenants(): Array<{ id: string; tenantId: string; site: CompiledTenantSite }> {
  const sites = (JSON.parse(readFileSync(join(root, "bench", "sites.json"), "utf8")) as { sites: { id: string; url: string }[] }).sites
    .filter((s) => !only.length || only.includes(s.id));
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(join(root, "workspaces", "demo-industrial", "dossier", "dossier.json"), "utf8")));
  const ingestor = new IngestorEngine();
  const generator = new SiteGeneratorEngine();
  rmSync(runtimeRoot, { recursive: true, force: true });
  const out: Array<{ id: string; tenantId: string; site: CompiledTenantSite }> = [];
  for (const s of sites) {
    const dir = join(root, "bench", "snapshots", s.id);
    const meta = existsSync(join(dir, "meta.json")) ? JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as { ok: boolean; finalUrl?: string } : { ok: false };
    if (!meta.ok) continue;
    const html = readFileSync(join(dir, "page.html"), "utf8");
    const css = JSON.parse(readFileSync(join(dir, "styles.json"), "utf8")) as { texts: string[] };
    const { blueprint } = ingestor.analyzeHtmlToBlueprint(html, { sourceUrl: meta.finalUrl ?? s.url, cssTexts: css.texts });
    const tenantId = `bench-${s.id}`;
    const site = generator.compileSiteManifest({ ...dossier, tenantId } as typeof dossier, blueprint);
    const paths = resolveTenantWorkspacePaths(runtimeRoot, tenantId);
    mkdirSync(join(paths.siteCompiledJsonFile, ".."), { recursive: true });
    mkdirSync(paths.dossierDir, { recursive: true });
    writeFileSync(paths.siteCompiledJsonFile, JSON.stringify(site));
    writeFileSync(paths.dossierFile, JSON.stringify({ ...dossier, tenantId }));
    writeFileSync(paths.blueprintFile, JSON.stringify(blueprint));
    out.push({ id: s.id, tenantId, site });
  }
  return out;
}

/** 以生产模式启动平台，数据根目录指向临时工作区。 */
async function startPlatform(): Promise<ChildProcess> {
  if (!existsSync(join(platformDir, ".next", "BUILD_ID"))) throw new Error("缺少平台生产构建，请先执行 pnpm build:platform。");
  const nextBin = join(platformDir, "node_modules", "next", "dist", "bin", "next");
  const proc = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: platformDir,
    env: { ...process.env, SITEFORGE_ROOT: runtimeRoot, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let log = "";
  proc.stdout?.on("data", (d) => { log += String(d); });
  proc.stderr?.on("data", (d) => { log += String(d); });
  for (let i = 0; i < 120; i++) {
    if (proc.exitCode !== null) throw new Error("平台进程提前退出：" + log.slice(-800));
    const ok = await fetch(`${base}/healthz`).then((r) => r.ok).catch(() => false);
    if (ok) return proc;
    await delay(500);
  }
  stopPlatform(proc);
  throw new Error("平台 60 秒内未就绪：" + log.slice(-800));
}

/** 结束平台进程及其子进程。 */
function stopPlatform(proc: ChildProcess): void {
  if (proc.pid === undefined || proc.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
  else proc.kill("SIGTERM");
}

const PAGE_PROBE = `(() => {
  const perf = window.__sfPerf || { lcp: null, cls: 0 };
  const fcp = performance.getEntriesByName("first-contentful-paint")[0];
  const a11y = [], mobile = [];
  const check = (list, name, ok) => list.push([name, !!ok]);
  check(a11y, "html[lang]", document.documentElement.lang || document.querySelector("[lang]"));
  check(a11y, "单个 h1", document.querySelectorAll("h1").length === 1);
  check(a11y, "图片 alt", [...document.images].every((img) => img.hasAttribute("alt")));
  check(a11y, "表单标签", [...document.querySelectorAll("input:not([type=hidden]):not([tabindex='-1']), select, textarea")]
    .filter((el) => el.offsetParent !== null)
    .every((el) => el.labels?.length || el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")));
  check(a11y, "链接与按钮可读名称", [...document.querySelectorAll("a[href], button")].every((el) => (el.innerText || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim()));
  check(a11y, "main 地标", document.querySelector("main"));
  check(a11y, "标题层级不跳级", (() => { let prev = 0; for (const h of document.querySelectorAll("h1,h2,h3,h4,h5,h6")) { const n = Number(h.tagName[1]); if (prev && n > prev + 1) return false; prev = n; } return true; })());
  const vp = document.querySelector("meta[name=viewport]")?.getAttribute("content") || "";
  check(mobile, "viewport meta", /width=device-width/.test(vp));
  check(mobile, "无横向溢出", document.documentElement.scrollWidth <= window.innerWidth + 1);
  check(mobile, "正文字号≥12px", [...document.querySelectorAll("p, li")].slice(0, 200).every((el) => parseFloat(getComputedStyle(el).fontSize) >= 12));
  const summary = (list) => ({ passed: list.filter((c) => c[1]).length, total: list.length, failed: list.filter((c) => !c[1]).map((c) => c[0]) });
  const links = [...new Set([...document.querySelectorAll("a[href]")].map((a) => a.href).filter((h) => h.startsWith(location.origin)))];
  return { lcp: perf.lcp, cls: perf.cls, fcp: fcp ? fcp.startTime : null, a11y: summary(a11y), mobile: summary(mobile), links };
})()`;

const PERF_INIT = `window.__sfPerf = { lcp: null, cls: 0 };
try {
  new PerformanceObserver((list) => { const e = list.getEntries(); window.__sfPerf.lcp = e[e.length - 1].startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__sfPerf.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
} catch {}`;

/** 在独立标签页中加载页面并采集性能、可访问性与移动端指标。 */
async function measure(browser: HeadlessBrowser, url: string, throttled: boolean): Promise<PageMetrics> {
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" }) as { targetId: string };
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true }) as { sessionId: string };
  const types = new Map<string, string>();
  let status = 0;
  let bytes = 0;
  let jsBytes = 0;
  let requests = 0;
  let loaded = false;
  const errors: string[] = [];
  const off = browser.on((msg: CdpMessage) => {
    if (msg.sessionId !== sessionId || !msg.params) return;
    const p = msg.params as Record<string, unknown>;
    if (msg.method === "Network.responseReceived") {
      const response = p.response as { status: number; url: string };
      types.set(String(p.requestId), String(p.type));
      if (p.type === "Document" && !status) status = response.status;
      if (response.status >= 400) errors.push(`${response.status} ${response.url.slice(0, 120)}`);
    } else if (msg.method === "Network.loadingFinished") {
      const size = Number(p.encodedDataLength) || 0;
      bytes += size;
      requests++;
      if (types.get(String(p.requestId)) === "Script") jsBytes += size;
    } else if (msg.method === "Runtime.exceptionThrown") {
      const d = p.exceptionDetails as { text?: string; exception?: { description?: string } };
      errors.push((d.exception?.description ?? d.text ?? "exception").slice(0, 160));
    } else if (msg.method === "Runtime.consoleAPICalled" && p.type === "error") {
      errors.push(String((p.args as Array<{ value?: unknown; description?: string }>)?.[0]?.value ?? "console.error").slice(0, 160));
    } else if (msg.method === "Page.loadEventFired") loaded = true;
  });
  try {
    await browser.send("Page.enable", {}, sessionId);
    await browser.send("Network.enable", {}, sessionId);
    await browser.send("Runtime.enable", {}, sessionId);
    await browser.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId);
    await browser.send("Emulation.setDeviceMetricsOverride", throttled ? MOBILE : DESKTOP, sessionId);
    if (throttled) {
      await browser.send("Network.emulateNetworkConditions", NETWORK, sessionId);
      await browser.send("Emulation.setCPUThrottlingRate", { rate: CPU_RATE }, sessionId);
    }
    await browser.send("Page.addScriptToEvaluateOnNewDocument", { source: PERF_INIT }, sessionId);
    await browser.send("Page.navigate", { url }, sessionId);
    const deadline = Date.now() + 60_000;
    while (!loaded && Date.now() < deadline) await delay(100);
    await delay(throttled ? 2500 : 800);
    const res = await browser.send("Runtime.evaluate", { expression: PAGE_PROBE, returnByValue: true }, sessionId) as { result?: { value?: Omit<PageMetrics, "url" | "status" | "bytes" | "jsBytes" | "requests" | "errors"> } };
    const v = res.result?.value;
    if (!v) throw new Error("页面探针无返回");
    return { url, status, bytes, jsBytes, requests, errors, ...v };
  } finally {
    off();
    await browser.send("Target.closeTarget", { targetId }).catch(() => undefined);
  }
}

/** 选取每站要测量的页面：首页（节流测性能）+ 导航中的其余页面与首个产品详情页。 */
function pagesOf(site: CompiledTenantSite, tenantId: string): string[] {
  const locale = site.defaultLocale;
  const routes = site.pages.filter((p) => p.locale === locale);
  const home = routes.find((p) => p.pageType === "home")?.route ?? `/${locale}`;
  const nav = (site.navigation[locale] ?? []).map((n) => n.href).filter((h) => h !== home);
  const detail = routes.find((p) => p.pageType === "product")?.route;
  const picked = [...new Set([home, ...nav.slice(0, 3), ...(detail ? [detail] : [])])];
  return picked.map((r) => `${base}/sites/${tenantId}${r}`);
}

const tenants = prepareTenants();
if (!tenants.length) throw new Error("没有可用的评测快照，请先执行 pnpm bench:capture。");
const server = await startPlatform();
const browser = await HeadlessBrowser.launch();
const perSite: Array<{ id: string; pages: PageMetrics[]; brokenLinks: string[] }> = [];
try {
  for (const t of tenants) {
    const urls = pagesOf(t.site, t.tenantId);
    const pages: PageMetrics[] = [];
    for (const [i, url] of urls.entries()) {
      try {
        pages.push(await measure(browser, url, i === 0));
      } catch (error) {
        pages.push({ url, status: 0, lcp: null, cls: 0, fcp: null, bytes: 0, jsBytes: 0, requests: 0, errors: [(error as Error).message], a11y: { passed: 0, total: 1, failed: ["无法加载"] }, mobile: { passed: 0, total: 1, failed: ["无法加载"] }, links: [] });
      }
    }
    const links = [...new Set(pages.flatMap((p) => p.links))].filter((l) => !l.includes("#")).slice(0, 80);
    const brokenLinks: string[] = [];
    for (const link of links) {
      const res = await fetch(link, { redirect: "follow" }).catch(() => null);
      if (!res || res.status >= 400) brokenLinks.push(`${res?.status ?? "ERR"} ${link.replace(base, "")}`);
    }
    const home = pages[0];
    console.log(`■ ${t.id.padEnd(10)} LCP ${home.lcp?.toFixed(0) ?? "-"}ms CLS ${home.cls.toFixed(3)} ${(home.bytes / 1024).toFixed(0)}KB JS ${(home.jsBytes / 1024).toFixed(0)}KB 请求 ${home.requests} · 页面 ${pages.length} 链接 ${links.length} 失效 ${brokenLinks.length}` +
      (brokenLinks.length ? `\n   失效: ${brokenLinks.slice(0, 3).join(" | ")}` : "") +
      pages.filter((p) => p.errors.length || p.a11y.failed.length || p.mobile.failed.length).map((p) => `\n   ${p.url.replace(base, "")}: ${[...p.a11y.failed, ...p.mobile.failed, ...p.errors.slice(0, 2)].join("；")}`).join(""));
    perSite.push({ id: t.id, pages, brokenLinks });
  }
} finally {
  await browser.close();
  stopPlatform(server);
}

const avg = (values: number[]) => values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
const homes = perSite.map((s) => s.pages[0]);
const all = perSite.flatMap((s) => s.pages);
const items: Item[] = [
  { key: "lcp", weight: 40, score: avg(homes.map((p) => p.lcp == null ? 0 : grade(p.lcp, 2500, 4000))), note: `首页 LCP 均值 ${avg(homes.map((p) => p.lcp ?? 0)).toFixed(0)}ms（移动端节流）` },
  { key: "cls", weight: 30, score: avg(homes.map((p) => grade(p.cls, 0.1, 0.25))), note: `CLS 均值 ${avg(homes.map((p) => p.cls)).toFixed(3)}` },
  { key: "weight", weight: 30, score: avg(homes.map((p) => grade(p.bytes, 500 * 1024, 1600 * 1024))), note: `首页传输 ${(avg(homes.map((p) => p.bytes)) / 1024).toFixed(0)}KB` },
  { key: "js", weight: 20, score: avg(homes.map((p) => grade(p.jsBytes, 150 * 1024, 450 * 1024))), note: `首页脚本 ${(avg(homes.map((p) => p.jsBytes)) / 1024).toFixed(0)}KB` },
  { key: "links", weight: 30, score: avg(perSite.map((s) => { const n = new Set(s.pages.flatMap((p) => p.links)).size; return n ? 1 - s.brokenLinks.length / n : 0; })), note: `失效链接 ${perSite.reduce((n, s) => n + s.brokenLinks.length, 0)} 条` },
  { key: "a11y", weight: 20, score: avg(all.map((p) => p.a11y.passed / p.a11y.total)), note: `${all.filter((p) => !p.a11y.failed.length).length}/${all.length} 页全部通过` },
  { key: "mobile", weight: 20, score: avg(all.map((p) => p.mobile.passed / p.mobile.total)), note: `${all.filter((p) => !p.mobile.failed.length).length}/${all.length} 页全部通过` },
  { key: "errors", weight: 10, score: avg(all.map((p) => (p.status === 200 && !p.errors.length ? 1 : 0))), note: `${all.filter((p) => p.errors.length || p.status !== 200).length} 页有报错或非 200` },
];
const score = items.reduce((s, i) => s + i.weight * (i.score ?? 0), 0);
console.log("\n前台运行各项：");
for (const i of items) console.log(`   ${i.key.padEnd(8)} ${(i.weight * (i.score ?? 0)).toFixed(1).padStart(5)}/${i.weight}  ${i.note}`);
console.log(`前台运行 ${score.toFixed(1)} / 200（站点 ${perSite.length}，页面 ${all.length}）`);
writeFileSync(join(root, "bench", "reports", "runtime.json"), JSON.stringify({ score, items, measuredAt: new Date().toISOString(), sites: perSite }, null, 2));
