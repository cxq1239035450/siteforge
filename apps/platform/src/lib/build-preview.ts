import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CompiledTenantSiteSchema } from "@siteforge/contracts";
import { checkPreview, resolveWorkspaceRoot } from "./admin-auth";
import { buildFiles } from "./build-files";
import { liveDirectory } from "./release-store";

export const PREVIEW_COOKIE = "sf_preview";
export const LIVE_PREVIEW_RUN_ID = "live";

const SAFE_SITE_SLUG_RE = /^[a-z0-9-]+$/;

/** 预览路由读取站点清单与静态媒体所需的最小路径集合。 */
export interface PreviewSitePaths {
  siteDir: string;
  siteCompiledJsonFile: string;
  sitePublicMediaDir: string;
  siteRobotsFile: string;
  siteSitemapFile: string;
}

/** 命令行验收使用仅限该次运行的临时凭证，磁盘只存随机值的摘要。 */
function verifierValid(dir: string, token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const proof = createHash("sha256").update(token).digest();
  const file = join(dir, "verifiers", proof.toString("hex") + ".json");
  if (!existsSync(file)) return false;
  const grant = JSON.parse(readFileSync(file, "utf8"));
  return Number.isSafeInteger(grant.expires) && Date.now() < grant.expires &&
    /^[a-f0-9]{64}$/.test(grant.hash) && timingSafeEqual(proof, Buffer.from(grant.hash, "hex"));
}

/** 判断指定站点是否存在可供正式态预览的已发布版本目录。 */
export function hasLiveRelease(root: string, slug: string): boolean {
  if (!SAFE_SITE_SLUG_RE.test(slug)) return false;
  try {
    const liveDir = liveDirectory(root, slug);
    return Boolean(liveDir && existsSync(join(liveDir, "src", "data", "site.json")));
  } catch {
    return false;
  }
}

/** 页面、图片和试填接口都校验同一范围的授权，未完成的构建不开放；正式态预览严格仅接受会话签发凭证。 */
export function previewPaths(slug: string, runId: string, token?: string): PreviewSitePaths | null {
  if (!token) return null;
  if (runId === LIVE_PREVIEW_RUN_ID) {
    if (!SAFE_SITE_SLUG_RE.test(slug)) return null;
    if (!checkPreview(token, slug, LIVE_PREVIEW_RUN_ID)) return null;
    try {
      const liveDir = liveDirectory(resolveWorkspaceRoot(), slug);
      if (!liveDir) return null;
      const siteCompiledJsonFile = join(liveDir, "src", "data", "site.json");
      if (!existsSync(siteCompiledJsonFile)) return null;
      return {
        siteDir: liveDir,
        siteCompiledJsonFile,
        sitePublicMediaDir: join(liveDir, "public", "media"),
        siteRobotsFile: join(liveDir, "public", "robots.txt"),
        siteSitemapFile: join(liveDir, "public", "sitemap.xml"),
      };
    } catch {
      return null;
    }
  }
  try {
    const files = buildFiles(resolveWorkspaceRoot(), slug, runId);
    if (!checkPreview(token, slug, runId) && !verifierValid(files.dir, token)) return null;
    // 支持终版封存预览与 Stage 3 落盘后的在途构建预览（preview-ready.json），均受会话或一次性验收令牌保护
    if (!existsSync(files.result) && !existsSync(files.previewReady)) return null;
    if (!existsSync(files.candidate.siteCompiledJsonFile)) return null;
    return files.candidate;
  } catch { return null; }
}

/** 读取已完成候选，租户或版本不符时拒绝响应。 */
export function previewSite(slug: string, runId: string, token?: string) {
  const paths = previewPaths(slug, runId, token);
  if (!paths || !existsSync(paths.siteCompiledJsonFile)) return null;
  const site = CompiledTenantSiteSchema.parse(JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf8")));
  return site.tenantId === slug ? site : null;
}
