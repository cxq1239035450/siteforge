/**
 * @file 评测集采集
 * @description 按生产路径经爬虫中心抓取参考站首页与外链样式，并用本机无头浏览器读取渲染后的计算样式作为独立真值。
 * 用法：node --env-file=.env.siteforge-local --import tsx tools/bench/capture.ts [--force | --pages] [id...]
 * --force 重抓页面与真值；--pages 只重抓页面。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CrawlerBlockedError, extractWebPage } from "../../packages/adapters/src/index";
import { HeadlessBrowser } from "./browser.ts";

interface BenchSite { id: string; url: string }

const root = resolve(import.meta.dirname, "../..");
const sitesFile = join(root, "bench", "sites.json");
const snapDir = join(root, "bench", "snapshots");
const oracleScript = readFileSync(join(import.meta.dirname, "oracle-script.js"), "utf8");
const args = process.argv.slice(2);
const force = args.includes("--force");
const forcePages = force || args.includes("--pages");
const only = args.filter((a) => !a.startsWith("--"));
const sites = (JSON.parse(readFileSync(sitesFile, "utf8")) as { sites: BenchSite[] }).sites
  .filter((s) => !only.length || only.includes(s.id));

/** 经爬虫中心抓取单站，保存原始 HTML、样式与抓取元数据。 */
async function capturePage(site: BenchSite, dir: string): Promise<string> {
  if (!forcePages && existsSync(join(dir, "meta.json"))) return "cached";
  const started = Date.now();
  try {
    const page = await extractWebPage(site.url).catch((error: unknown) => {
      if (error instanceof CrawlerBlockedError) throw error;
      return extractWebPage(site.url);
    });
    writeFileSync(join(dir, "page.html"), page.rawHtml);
    writeFileSync(join(dir, "styles.json"), JSON.stringify({ urls: page.stylesheetUrls ?? [], texts: page.stylesheets ?? [] }));
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ ok: true, url: site.url, finalUrl: page.url, mode: page.mode, engine: page.engine ?? null, attempts: page.attempts ?? [], batchId: page.batchId ?? null, bytes: page.rawHtml.length, stylesheets: page.stylesheets?.length ?? 0, ms: Date.now() - started, fetchedAt: new Date().toISOString() }, null, 2));
    return `${page.engine ?? page.mode} ${Math.round(page.rawHtml.length / 1024)}KB css=${page.stylesheets?.length ?? 0} ${Date.now() - started}ms`;
  } catch (error) {
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ ok: false, url: site.url, blocked: error instanceof CrawlerBlockedError, attempts: (error as { attempts?: unknown }).attempts ?? [], error: error instanceof Error ? error.message : String(error), ms: Date.now() - started, fetchedAt: new Date().toISOString() }, null, 2));
    return "FAILED " + (error instanceof Error ? error.message : String(error));
  }
}

/** 用本机浏览器渲染同一网址，记录计算样式、导航与版块真值。 */
async function captureOracle(browser: HeadlessBrowser, site: BenchSite, dir: string): Promise<string> {
  if (!force && existsSync(join(dir, "oracle.json"))) return "cached";
  try {
    const value = await browser.evaluate<Record<string, unknown>>(site.url, `(async () => { ${oracleScript} })()`, { timeoutMs: 45_000 });
    writeFileSync(join(dir, "oracle.json"), JSON.stringify({ ok: true, capturedAt: new Date().toISOString(), ...value }, null, 2));
    return `sections=${(value.sections as unknown[]).length} nav=${(value.nav as unknown[]).length}`;
  } catch (error) {
    writeFileSync(join(dir, "oracle.json"), JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }, null, 2));
    return "ORACLE FAILED " + (error instanceof Error ? error.message : String(error));
  }
}

const browser = await HeadlessBrowser.launch();
try {
  const queue = [...sites];
  const worker = async () => {
    for (let site = queue.shift(); site; site = queue.shift()) {
      const dir = join(snapDir, site.id);
      mkdirSync(dir, { recursive: true });
      const [page, oracle] = await Promise.all([capturePage(site, dir), captureOracle(browser, site, dir)]);
      console.log(`${site.id.padEnd(10)} page: ${page} | oracle: ${oracle}`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
} finally {
  await browser.close();
}
