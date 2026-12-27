/** @file 发布后只检查管理员事先配置且与发布物一致的 HTTPS 源，禁止跟随跳转。 */
import { readFileSync } from "node:fs";
import { request } from "node:https";
import { join } from "node:path";
import { z } from "zod";
import { parse } from "node-html-parser";
import { publicLookup, validateCrawlTarget as publicPage } from "@siteforge/adapters";
import type { LiveReport } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths, type TenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError } from "./admin-auth";
import { writeJson } from "./build-files";
import { createInquiryProbe, probeEnabled, probeHeader } from "./inquiry-probe";
import { deployment, liveDirectory, rollbackVersion } from "./release-store";

const Site = z.object({
  tenantId: z.string(), domain: z.string().url(), defaultLocale: z.string().regex(/^[a-zA-Z0-9-]+$/),
  pages: z.array(z.object({ canonicalUrl: z.string().url() })).min(1),
});

export interface LiveTarget {
  slug: string; origin: string; locale: string; home: string; release: string; urls: string[];
}
interface LiveResponse { status: number; text: string; release?: string }
type LiveTransport = (url: string, probe?: ReturnType<typeof createInquiryProbe>) => Promise<LiveResponse>;

/** 每个租户必须显式授权，空配置不会发出任何网络请求。 */
export function configuredOrigin(slug: string): string | undefined {
  const raw = process.env.SITEFORGE_LIVE_ORIGINS?.trim();
  if (!raw) return;
  try {
    const origins = z.record(z.string()).parse(JSON.parse(raw));
    if (!Object.hasOwn(origins, slug)) return;
    const url = publicPage(origins[slug]);
    if (url.protocol !== "https:" || url.port || url.username || url.password ||
        ![url.origin, url.origin + "/"].includes(origins[slug])) throw new Error();
    return url.origin;
  } catch { throw new AdminHttpError(409, "线上探测配置无效，请为租户指定精确的 HTTPS 公网源"); }
}

/** 在发布指针切换前阻止域名错配，绝不由表单中的 URL 直接决定探测目标。 */
export function assertLiveConfiguration(slug: string, dir: string) {
  const origin = configuredOrigin(slug);
  if (!origin) return;
  try {
    const site = Site.parse(JSON.parse(readFileSync(join(dir, "src/data/site.json"), "utf8")));
    const urls = site.pages.map(page => page.canonicalUrl);
    const home = origin + "/" + site.defaultLocale;
    if (site.tenantId !== slug || site.domain.replace(/\/$/, "") !== origin ||
      !urls.includes(home) || urls.some(url => new URL(url).origin !== origin)) throw new Error();
    return { slug, origin, locale: site.defaultLocale, home, urls };
  } catch { throw new AdminHttpError(409, "待测站点、默认首页或规范域名与授权源不符，已停止探测"); }
}

/** 手动与定时探测仅针对正式发布指针。 */
export function liveTarget(root: string, slug: string): LiveTarget {
  const paths = resolveTenantWorkspacePaths(root, slug);
  const dir = liveDirectory(root, slug);
  const active = deployment(paths)?.active;
  if (!dir || !active) throw new AdminHttpError(409, "需要已发布的正式版本");
  const target = assertLiveConfiguration(slug, dir);
  if (!target) throw new AdminHttpError(409, "未为本站配置 SITEFORGE_LIVE_ORIGINS");
  return { ...target, release: active.id };
}

/** 使用受限 DNS、系统证书和总超时，独立连接不转发会话或 Authorization。 */
const fetchLive: LiveTransport = (url, probe) => new Promise((resolve, reject) => {
  const target = publicPage(url);
  if (target.protocol !== "https:") return reject(new Error("仅支持 HTTPS"));
  const req = request(target, {
    agent: false, lookup: publicLookup, signal: AbortSignal.timeout(probe ? 25_000 : 10_000),
    method: probe ? "POST" : "GET", rejectUnauthorized: true,
    headers: {
      "x-siteforge-live-check": "1", "cache-control": "no-cache", "accept-encoding": "identity",
      ...(probe ? { [probeHeader]: probe.signature, "content-type": "application/json" } : {}),
    },
  }, response => {
    const chunks: Buffer[] = [];
    let size = 0;
    response.on("error", reject);
    response.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) return response.destroy(new Error("响应过大"));
      chunks.push(chunk);
    });
    response.on("end", () => resolve({
      status: response.statusCode || 0, text: Buffer.concat(chunks).toString("utf8"),
      release: response.headers["x-siteforge-release"]?.toString(),
    }));
  });
  req.on("error", reject);
  req.end(probe ? JSON.stringify(probe.body) : undefined);
});

/** 对账正式页面清单，避免只检查 sitemap 存在却漏掉产品页。 */
function validSitemap(xml: string, target: LiveTarget) {
  if (!/<urlset\b/i.test(xml) || !/<\/urlset>/i.test(xml)) return false;
  const urls = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map(match => match[1].replaceAll("&amp;", "&"));
  const unique = new Set(urls);
  return urls.length === target.urls.length && unique.size === urls.length && target.urls.every(url => unique.has(url));
}

/** 并行验证域名首页、robots 和 sitemap，版本匹配后才提交测试表单。 */
export async function inspectLive(target: LiveTarget, transport: LiveTransport = fetchLive): Promise<LiveReport> {
  const failures: string[] = [];
  const report: LiveReport = {
    release: target.release, checked_at: new Date().toISOString(), failures, ok: false,
    inquiry: "skipped", mail: "not-configured", rollback: "none",
  };
  const mapUrl = target.origin + "/sitemap.xml";
  const [home, robots, sitemap] = await Promise.all([target.home, target.origin + "/robots.txt", mapUrl]
    .map(async url => { try { return await transport(url); } catch { return null; } }));
  if (home?.status !== 200) failures.push("HTTPS 首页访问失败");
  else {
    if (home.release !== target.release) failures.push("线上响应未确认当前发布版本");
    const page = parse(home.text);
    const links = page.querySelectorAll('link[rel="canonical"]');
    if (links.length !== 1 || links[0].getAttribute("href") !== target.home)
      failures.push("首页 canonical 与正式地址不一致");
    const internal = page.querySelectorAll("a[href]").some(link => {
      try {
        const url = new URL(link.getAttribute("href")!, target.home);
        return url.origin === target.origin && (/^\/(?:forge-preview|preview)\//.test(url.pathname) ||
          /^\/sites\/[^/]+\/(?!media(?:\/|$))/.test(url.pathname));
      } catch { return false; }
    });
    if (internal) failures.push("首页导航包含平台内部预览路径");
  }
  if (robots?.status !== 200 || !/^\s*User-agent:\s*\*\s*$/im.test(robots.text) ||
      /^\s*Disallow:\s*\/\s*(?:#.*)?$/im.test(robots.text) ||
      !robots.text.split(/\r?\n/).some(line => line.replace(/^\s*Sitemap:\s*/i, "").trim() === mapUrl && /^\s*Sitemap:/i.test(line)))
    failures.push("robots 缺失、禁止收录或站点地图地址不符");
  if (sitemap?.status !== 200 || !validSitemap(sitemap.text, target)) failures.push("站点地图与正式页面清单不一致");
  if (probeEnabled() && home?.status === 200 && home.release === target.release) {
    const probe = createInquiryProbe(target.slug, target.locale, target.release);
    report.probe_id = probe.body.probe_id;
    try {
      const response = await transport(target.origin + "/api/inquiries", probe);
      const receipt = z.object({
        ok: z.literal(true), release: z.literal(target.release), probe: z.literal(probe.body.probe_id),
        mail: z.enum(["not-configured", "unconfirmed", "accepted", "failed"]),
      }).parse(JSON.parse(response.text));
      if (response.status !== 200) throw new Error();
      report.inquiry = "verified";
      report.mail = receipt.mail;
      if (receipt.mail === "failed") failures.push("测试邮件未被 SMTP 接收");
    } catch {
      report.inquiry = "failed";
      failures.push("询盘接口未返回有效的当次探测回执");
    }
  }
  report.ok = failures.length === 0;
  return report;
}

/** 当前报告及各次发布证据分别保留。 */
export function saveLiveReport(paths: TenantWorkspacePaths, report: LiveReport) {
  const dir = join(paths.artifactsDir, "operations");
  writeJson(join(dir, "history", report.checked_at.replace(/[:.]/g, "-") + "-live.json"), report);
  writeJson(join(dir, "live.json"), report);
}

/** 在发布者已有的站点写锁内执行。仅回退本次切换，手动复查和周期巡检均不调用此方法。 */
export async function guardLiveRelease(
  root: string, slug: string, release: string, previous: string | null, transport?: LiveTransport,
) {
  if (!configuredOrigin(slug) || previous === release) return;
  const paths = resolveTenantWorkspacePaths(root, slug);
  const target = liveTarget(root, slug);
  if (target.release !== release) throw new AdminHttpError(409, "发布版本已变化，跳过本次探测");
  const report = await inspectLive(target, transport);
  const now = deployment(paths);
  if (now?.active?.id !== release || (now.previous?.id ?? null) !== previous) {
    report.rollback = "superseded";
    report.ok = false;
    report.failures.push("发布指针已变化，未执行回滚");
  } else if (!report.ok && process.env.SITEFORGE_AUTO_ROLLBACK === "1") {
    if (!previous) report.rollback = "no-previous";
    else {
      try { rollbackVersion(paths, previous, "system:check-live"); report.rollback = "restored"; }
      catch { report.rollback = "failed"; }
    }
  }
  saveLiveReport(paths, report);
  if (!report.ok) {
    const status = {
      restored: "已回滚到上一版本", "no-previous": "首发无上一版本，新版本仍在线", superseded: "未修改后续版本",
      failed: "回滚失败，请立即核对线上版本", none: "自动回滚未启用，新版本仍在线",
    };
    throw new AdminHttpError(409, report.failures.join("，") + "。" + status[report.rollback]);
  }
  return report;
}
