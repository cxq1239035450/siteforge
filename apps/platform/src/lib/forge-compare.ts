/** @file 在服务端核对双站来源与版本，只向管理员返回比较结论、路由及验收统计。 */
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse } from "node-html-parser";
import { z } from "zod";
import {
  EnterpriseDossierSchema, type EnterpriseDossier, type ForgeCapturePair, type ForgeCaptureRequest,
  type ForgeComparison, type ForgeComparisonRequest,
  type ForgeComparisonSite, type ForgeVersionRef,
} from "@siteforge/contracts";
import { forgeExportRoutes, unverifiedResponseTime } from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { buildFiles, fileSetHash } from "./build-files";
import { candidateProvider, type ForgeSnapshot } from "./forge-build";
import { inspectJpegDimensions } from "./material-media";
import { attachmentDigest, originalForgeInput } from "./forge-input";
import { currentVersion } from "./forge-revisions";
import { assertSiteSlug } from "./site-job-lock";

const count = z.number().int().nonnegative();
const Metrics = z.object({
  run_id: z.string().uuid(), passed: z.literal(true),
  duration_ms: count.optional(), recovered_calls: count.optional(), response_time_checked: z.boolean().optional(),
  inspections: z.array(z.object({ visits: count, submissions: count })).min(1).max(3),
});

const Evidence = z.object({
  issues: z.array(z.string()).length(0), verdict: z.object({ score: count }),
  captures: z.array(z.object({ route: z.string(), width: count, height: count })).max(6).optional(),
});

/** 截图只能来自通过验收的最后一轮。旧候选依原验收器的枚举次序匹配三个关键页。 */
function capturedPages(dir: string, version: ForgeSnapshot, routes: string[], dossier: EnterpriseDossier, round?: number) {
  const pages = new Map<string, { desktop: string; mobile: string }>();
  const qa = join(dir, "forge-qa");
  if (!round || !existsSync(qa)) return pages;
  const hash = fileSetHash([qa]);
  if (version.evidence_hash && hash !== version.evidence_hash) return pages;
  const folder = join(qa, String(round - 1));
  const receipt = join(folder, "result.json");
  if (!lstatSync(receipt, { throwIfNoEntry: false })?.isFile()) return pages;
  const result = Evidence.safeParse(JSON.parse(readFileSync(receipt, "utf8")));
  if (!result.success || result.data.verdict.score !== version.visual_score) return pages;
  const home = "/" + version.locale;
  const keys = [home, home + "/contact", ...(dossier.products.length ? [home + "/products/" + dossier.products[0].slug] : [])];
  const selected = routes.filter(route => keys.includes(route.replace(/\/$/, "")));
  if (selected.length !== keys.length) return pages;
  const devices = [{ width: 1440, height: 900 }, { width: 375, height: 812 }];
  const captures = result.data.captures ?? devices.flatMap(size => selected.map(route => ({ route, ...size })));
  for (const path of selected) {
    const pair = devices.map(({ width, height }) => {
      const index = captures.findIndex(item => item.route === path && item.width === width && item.height === height);
      if (index < 0) return;
      const file = join(folder, index + ".jpg");
      const stat = lstatSync(file, { throwIfNoEntry: false });
      if (stat?.isFile() && stat.nlink === 1 && stat.size <= 4_000_000) return file;
    });
    if (pair[0] && pair[1]) pages.set(path, { desktop: pair[0], mobile: pair[1] });
  }
  return pages;
}

/** 校验当前候选后只列出可访问的站内静态路由。缺失历史任务时不声称原始资料相同。 */
async function inspectVersion(ref: ForgeVersionRef, actor: string) {
  assertSiteSlug(ref.slug);
  const version = currentVersion(ref.slug, ref.run_id);
  const { dir } = buildFiles(resolveWorkspaceRoot(), ref.slug, version.id);
  const site = join(dir, "candidate/site");
  const out = join(site, "out");
  const { tenantId, ...dossier } = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(join(site, "src/data/dossier.json"), "utf8")));
  if (tenantId !== ref.slug) throw new AdminHttpError(409, "候选企业标识不匹配");
  const ordered = forgeExportRoutes(out);
  const routes = ordered.filter(route => /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\/?$/.test(route)).sort();
  if (!routes.length) throw new AdminHttpError(409, "没有可供对照的静态页面");
  const receipt = join(dir, "forge-result.json");
  const parsed = existsSync(receipt) ? Metrics.safeParse(JSON.parse(readFileSync(receipt, "utf8"))) : undefined;
  const info = parsed?.success && parsed.data.run_id === version.id ? parsed.data : undefined;
  const last = info?.inspections.at(-1);
  const captures = capturedPages(dir, version, ordered, { tenantId, ...dossier }, info?.inspections.length);
  // 旧回执未检查提交回执内容，额外检查联系页的可见文字，并明确保留旧分数的时间语境。
  const contact = join(out, version.locale, "contact/index.html");
  let unsupported = false;
  if (existsSync(contact)) {
    const page = parse(readFileSync(contact, "utf8"));
    page.querySelectorAll("script,style,noscript,template").forEach(node => node.remove());
    unsupported = unverifiedResponseTime(page.structuredText, { tenantId, ...dossier });
  }
  const view: ForgeComparisonSite = {
    ...ref, provider: candidateProvider(ref.slug, version), routes, locale: version.locale,
    captured_routes: [...captures.keys()].filter(route => routes.includes(route)),
    visual_score: version.visual_score, visits: last?.visits, submissions: last?.submissions,
    duration_ms: info?.duration_ms, repair_rounds: info ? info.inspections.length - 1 : undefined,
    recovered_calls: info?.recovered_calls, response_time_checked: Boolean(info?.response_time_checked),
    unsupported_response_time: unsupported,
  };
  const original = await originalForgeInput(ref, version, actor).catch(error => {
    if (error instanceof AdminHttpError && [403, 409, 503].includes(error.status)) return undefined;
    throw error;
  });
  const inputs = original ? {
    materials: [original.input.materials, attachmentDigest(original.files), attachmentDigest(original.media)],
    brief: [original.input.design_brief, original.input.design_overrides, original.input.design_architecture, original.input.reference_url],
  } : undefined;
  return { view, dossier, captures, media: fileSetHash([join(out, "media")]), inputs };
}

/** 设备和页面只作为查找键，拒绝任意文件路径、已替换截图和非指定尺寸的图像。 */
export async function forgeCapturePair(input: ForgeCaptureRequest, actor: string): Promise<ForgeCapturePair> {
  if (input.left.slug === input.right.slug) throw new AdminHttpError(400, "请选择两个不同的站点");
  const images = await Promise.all([input.left, input.right].map(async ref => {
    const { captures } = await inspectVersion({ slug: ref.slug, run_id: ref.run_id }, actor);
    const path = captures.get(ref.route)?.[input.device];
    if (!path) throw new AdminHttpError(409, "该页没有当前版本的验收截图，请重新选择");
    const image = readFileSync(path);
    const size = inspectJpegDimensions(image);
    const desktop = input.device === "desktop";
    if (!size || size.width !== (desktop ? 1440 : 375) || size.height !== (desktop ? 900 : 812))
      throw new AdminHttpError(409, "验收截图格式不正确");
    return "data:image/jpeg;base64," + image.toString("base64");
  }));
  return { left: images[0], right: images[1] };
}

/** 同一份资料允许不同站点标识，域名、语言和企业档案仍逐项核对。 */
export async function compareForgeVersions(request: ForgeComparisonRequest, actor: string): Promise<ForgeComparison> {
  if (request.left.slug === request.right.slug) throw new AdminHttpError(400, "请选择两个不同的站点");
  const [a, b] = await Promise.all([inspectVersion(request.left, actor), inspectVersion(request.right, actor)]);
  return {
    left: a.view, right: b.view, same_dossier: isDeepStrictEqual(a.dossier, b.dossier), same_media: a.media === b.media,
    same_brief: a.inputs && b.inputs ? isDeepStrictEqual(a.inputs.brief, b.inputs.brief) : null,
    same_materials: a.inputs && b.inputs ? isDeepStrictEqual(a.inputs.materials, b.inputs.materials) : null,
  };
}
