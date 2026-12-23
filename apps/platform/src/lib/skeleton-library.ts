/**
 * @file 整站骨架库：缓存 18 个标杆站与管理员添加站点的结构骨架（只存区块顺序、首屏、节奏与导航），
 * 建站时以缓存为主检索样本，样本不足时实时抓取少量站点补充；遇到人机校验直接跳过。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  SkeletonLibrarySchema,
  type SkeletonLibrary,
  type SkeletonLibraryRefreshResult,
  type SkeletonSample,
} from "@siteforge/contracts";
import {
  extractSkeletonSample,
  retrieveSkeletonSamples,
  unavailableSkeletonSample,
  type SkeletonFeatures,
  type SkeletonSampleMeta,
} from "@siteforge/ingestor";
import { CrawlerBlockedError } from "@siteforge/adapters";
import { resolveWorkspaceRoot } from "./admin-auth";
import { CURATED_TEMPLATE_SITES } from "./template-catalog";

export const SKELETON_LIBRARY_FILE = "skeleton-library.json";
/** 超过该天数的样本视为过期，刷新与实时补充时优先重抓。 */
export const SKELETON_STALE_DAYS = 7;
/** 检索到的可用样本少于该数量时触发实时补充。 */
export const SKELETON_MIN_SAMPLES = 5;
const LIVE_CRAWL_LIMIT = 3;
const REFRESH_CONCURRENCY = 3;
/** 单页抓取上限；实时补充整体上限，超时的站点记为失败，不拖慢建站。 */
const PAGE_TIMEOUT_MS = 20_000;
const LIVE_BUDGET_MS = 45_000;

/** 实时补充开关：SITEFORGE_SKELETON_LIVE_CRAWL=off 时建站只用缓存库。 */
export function liveSkeletonCrawlEnabled(env: NodeJS.ProcessEnv = process.env) {
  return !/^(off|false|0|no)$/i.test(env.SITEFORGE_SKELETON_LIVE_CRAWL?.trim() ?? "");
}

/** 给一次抓取加超时，避免单个站点挂起拖住整批。 */
function withTimeout<T>(task: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("抓取超时")), ms);
  });
  return Promise.race([task, timeout]).finally(() => clearTimeout(timer));
}

/** 抓取一页的函数：返回原始 HTML 与外链样式，供结构分析使用。 */
export type SkeletonPageFetcher = (url: string) => Promise<{ html: string; css: string[] }>;

/** 骨架库文件位置，与后台其他持久化数据同在 apps/platform/data。 */
export function skeletonLibraryPath(root = resolveWorkspaceRoot()) {
  return join(root, "apps", "platform", "data", SKELETON_LIBRARY_FILE);
}

/** 读取骨架库；文件缺失或损坏时返回空库。 */
export function readSkeletonLibrary(file = skeletonLibraryPath()): SkeletonLibrary {
  const empty: SkeletonLibrary = { schema_version: 1, refreshed_at: null, admin_urls: [], samples: [] };
  if (!existsSync(file)) return empty;
  try {
    const parsed = SkeletonLibrarySchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return parsed.success ? parsed.data : empty;
  } catch {
    return empty;
  }
}

/** 原子写入骨架库，避免并发读到半份文件。 */
export function writeSkeletonLibrary(library: SkeletonLibrary, file = skeletonLibraryPath()) {
  const parsed = SkeletonLibrarySchema.parse(library);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(parsed, null, 2), "utf8");
  renameSync(tmp, file);
}

/** 全部抓取目标：18 个标杆站在前，管理员添加的站点在后。 */
export function skeletonTargets(library: SkeletonLibrary): SkeletonSampleMeta[] {
  const catalog = CURATED_TEMPLATE_SITES.map((site) => ({
    id: site.id, url: site.url, source: "catalog" as const, dimension: site.dimension,
  }));
  const known = new Set(catalog.map((t) => t.url));
  const admin = library.admin_urls.filter((url) => !known.has(url)).map((url) => ({
    id: "admin-" + new URL(url).hostname.replace(/^www\./, "").slice(0, 80), url, source: "admin" as const,
  }));
  return [...catalog, ...admin];
}

/** 样本是否需要重抓：没有记录、抓取失败或超过保鲜期。人机校验的站点同样按保鲜期再试。 */
export function isSampleStale(sample: SkeletonSample | undefined, now = Date.now()) {
  if (!sample) return true;
  return now - Date.parse(sample.captured_at) > SKELETON_STALE_DAYS * 86_400_000;
}

/** 抓取并抽取单个目标；人机校验与其他失败分别登记，不重试、不绕过。 */
async function captureSample(meta: SkeletonSampleMeta, fetchPage: SkeletonPageFetcher): Promise<SkeletonSample> {
  const at = new Date().toISOString();
  try {
    const { html, css } = await withTimeout(fetchPage(meta.url), PAGE_TIMEOUT_MS);
    return extractSkeletonSample(html, css, meta, at);
  } catch (error) {
    if (error instanceof CrawlerBlockedError) return unavailableSkeletonSample(meta, "blocked", error.message, at);
    const status = (error as { status?: number } | null)?.status;
    const message = error instanceof Error ? error.message : String(error);
    // 计量抓取把人机校验转成 422 业务错误，这里同样按跳过处理。
    return unavailableSkeletonSample(meta, status === 422 ? "blocked" : "failed", message, at);
  }
}

/** 把新样本按网址合并进骨架库。 */
function upsert(library: SkeletonLibrary, samples: SkeletonSample[]): SkeletonLibrary {
  const byUrl = new Map(library.samples.map((s) => [s.url, s]));
  for (const sample of samples) {
    const previous = byUrl.get(sample.url);
    // 重抓失败时保留上一次成功的结构，只更新失败原因不覆盖可用样本。
    if (sample.status !== "ok" && previous?.status === "ok") continue;
    byUrl.set(sample.url, sample);
  }
  return { ...library, samples: [...byUrl.values()].slice(-200) };
}

/** 按并发上限依次抓取目标。 */
async function captureAll(targets: SkeletonSampleMeta[], fetchPage: SkeletonPageFetcher, signal?: AbortSignal, budgetMs = Infinity) {
  const out: SkeletonSample[] = [];
  const deadline = Date.now() + budgetMs;
  for (let i = 0; i < targets.length; i += REFRESH_CONCURRENCY) {
    signal?.throwIfAborted();
    if (Date.now() >= deadline) break;
    out.push(...await Promise.all(targets.slice(i, i + REFRESH_CONCURRENCY).map((t) => captureSample(t, fetchPage))));
  }
  return out;
}

/** 定期刷新：重抓全部（或过期的）目标并落盘，返回成功、跳过与失败统计。 */
export async function refreshSkeletonLibrary(fetchPage: SkeletonPageFetcher, options: {
  onlyStale?: boolean; file?: string; signal?: AbortSignal;
} = {}): Promise<SkeletonLibraryRefreshResult> {
  const file = options.file ?? skeletonLibraryPath();
  const library = readSkeletonLibrary(file);
  const byUrl = new Map(library.samples.map((s) => [s.url, s]));
  const targets = skeletonTargets(library).filter((t) => !options.onlyStale || isSampleStale(byUrl.get(t.url)));
  const captured = await captureAll(targets, fetchPage, options.signal);
  const refreshedAt = new Date().toISOString();
  writeSkeletonLibrary({ ...upsert(readSkeletonLibrary(file), captured), refreshed_at: refreshedAt }, file);
  return {
    refreshed_at: refreshedAt,
    ok: captured.filter((s) => s.status === "ok").length,
    blocked: captured.filter((s) => s.status === "blocked").length,
    failed: captured.filter((s) => s.status === "failed").length,
    skipped: captured.filter((s) => s.status !== "ok").map((s) => ({ url: s.url, reason: s.reason ?? s.status })),
  };
}

/** 管理员添加或移除自选骨架站点。 */
export function updateSkeletonAdminUrls(action: "add" | "remove", url: string, file = skeletonLibraryPath()) {
  const library = readSkeletonLibrary(file);
  const normalized = new URL(url).href;
  const admin = library.admin_urls.filter((u) => u !== normalized);
  if (action === "add") admin.push(normalized);
  const samples = action === "remove"
    ? library.samples.filter((s) => !(s.source === "admin" && s.url === normalized)) : library.samples;
  writeSkeletonLibrary({ ...library, admin_urls: admin.slice(-50), samples }, file);
  return readSkeletonLibrary(file);
}

export interface SkeletonSampleSet {
  samples: SkeletonSample[];
  librarySamples: number;
  liveSamples: number;
  liveSkipped: Array<{ url: string; reason: string }>;
}

/** 建站检索：缓存库为主；可用样本不足且开关开启时，按相关度实时抓取至多 3 个缺失或过期的站点并写回缓存。 */
export async function collectSkeletonSamples(features: SkeletonFeatures, options: {
  fetchPage?: SkeletonPageFetcher; file?: string; signal?: AbortSignal;
} = {}): Promise<SkeletonSampleSet> {
  const file = options.file ?? skeletonLibraryPath();
  let library = readSkeletonLibrary(file);
  let samples = retrieveSkeletonSamples(library.samples, features);
  const librarySamples = samples.length;
  if (samples.length >= SKELETON_MIN_SAMPLES || !options.fetchPage || !liveSkeletonCrawlEnabled()) {
    return { samples, librarySamples, liveSamples: 0, liveSkipped: [] };
  }
  const byUrl = new Map(library.samples.map((s) => [s.url, s]));
  const wanted = (meta: SkeletonSampleMeta) =>
    (meta.dimension === "industrial-b2b" && ["industrial", "components"].includes(features.industry) ? 2 : 0) +
    (meta.dimension === "design-leaders" && (features.industry === "apparel" || features.photoRatio >= 0.5) ? 2 : 0) +
    (meta.dimension === "cro-conversion" ? 1 : 0) + (meta.source === "admin" ? 1 : 0);
  const targets = skeletonTargets(library)
    .filter((t) => isSampleStale(byUrl.get(t.url)) || byUrl.get(t.url)?.status === "failed")
    .sort((a, b) => wanted(b) - wanted(a))
    .slice(0, LIVE_CRAWL_LIMIT);
  const captured = await captureAll(targets, options.fetchPage, options.signal, LIVE_BUDGET_MS);
  library = upsert(readSkeletonLibrary(file), captured);
  writeSkeletonLibrary(library, file);
  samples = retrieveSkeletonSamples(library.samples, features);
  return {
    samples,
    librarySamples,
    liveSamples: captured.filter((s) => s.status === "ok").length,
    liveSkipped: captured.filter((s) => s.status !== "ok").map((s) => ({ url: s.url, reason: (s.reason ?? s.status).slice(0, 200) })),
  };
}
