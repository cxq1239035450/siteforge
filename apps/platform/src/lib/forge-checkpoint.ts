/** @file 私有前台源码检查点。只对同一资料版本和任务持有人开放编译重试，不能用于直接预览或发布。 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { TaskItem } from "@siteforge/contracts";
import type { ForgeSourceCheckpoint } from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { buildFiles, writeJson } from "./build-files";

type Origin = Pick<TaskItem, "id" | "tenant" | "actor" | "revision">;
const envelope = z.object({ content: z.string(), signature: z.string().regex(/^[a-f0-9]{64}$/) }).strict();

/** 以服务端会话密钥签名并绑定原站、原任务、原创建者和版本，签名仅用于校验私有检查点。 */
function signature(task: Origin, content: string, secret: string) {
  return createHmac("sha256", secret).update("siteforge-forge-source-v1\0")
    .update(JSON.stringify([task.tenant, task.id, task.actor, task.revision])).update("\0").update(content).digest();
}

/** 源码记录单独放在任务私有目录，不包含原件、已编译资产和托管脚本。 */
function checkpointPath(task: Origin) {
  return join(buildFiles(resolveWorkspaceRoot(), task.tenant, task.id).dir, "forge-source.json");
}

/** 有服务密钥时保留已核对的完整批次或全站源码，重试时只恢复校验通过的进度。 */
export function saveForgeSource(task: Origin, source: ForgeSourceCheckpoint) {
  const secret = process.env.SITEFORGE_AUTH_SECRET?.trim();
  if (!secret) return;
  const content = JSON.stringify(source);
  const record = { content, signature: signature(task, content, secret).toString("hex") };
  if (Buffer.byteLength(JSON.stringify(record)) > 5_000_000) return;
  writeJson(checkpointPath(task), record);
}

/** 先检查文件和签名，恢复时还会按当前脚手架的文件清单逐项验证。 */
export function loadForgeSource(task: Origin): ForgeSourceCheckpoint | undefined {
  const file = checkpointPath(task);
  if (!existsSync(file)) return;
  try {
    const stat = lstatSync(file);
    const secret = process.env.SITEFORGE_AUTH_SECRET?.trim();
    if (!secret || !stat.isFile() || stat.nlink !== 1 || stat.size > 5_100_000) throw new Error();
    const record = envelope.parse(JSON.parse(readFileSync(file, "utf8")));
    if (!timingSafeEqual(signature(task, record.content, secret), Buffer.from(record.signature, "hex"))) throw new Error();
    return JSON.parse(record.content) as ForgeSourceCheckpoint;
  } catch {
    throw new AdminHttpError(409, "源码检查点已变化或无法验证，请重新发起完整建站");
  }
}
