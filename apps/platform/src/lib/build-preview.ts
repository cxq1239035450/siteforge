import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CompiledTenantSiteSchema } from "@siteforge/contracts";
import { checkPreview, resolveWorkspaceRoot } from "./admin-auth";
import { buildFiles } from "./build-files";

export const PREVIEW_COOKIE = "sf_preview";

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

/** 页面、图片和试填接口都校验同一范围的授权，未完成的构建不开放。 */
export function previewPaths(slug: string, runId: string, token?: string) {
  if (!token) return null;
  try {
    const files = buildFiles(resolveWorkspaceRoot(), slug, runId);
    if (!checkPreview(token, slug, runId) && !verifierValid(files.dir, token)) return null;
    if (!existsSync(files.result)) return null;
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
