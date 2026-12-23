/**
 * @file 公司资料上传暂存
 * @description 资料原件先暂存 24 小时，仅提交人可在建站时认领并移入站点工作区 dossier/raw/materials/。
 */
import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  lstatSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";

export const MATERIAL_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface StagedMaterialFile {
  name: string;
  sha256: string;
  size: number;
}

interface StagedMeta {
  actor: string;
  created_at: string;
  files: StagedMaterialFile[];
}

/** 暂存根目录，已在 .gitignore 中排除。 */
function stagingRoot(): string {
  return join(resolveWorkspaceRoot(), "apps", "platform", "data", "material-uploads");
}

/** 规范化上传文件名：仅保留基名，去除控制字符与路径分隔符，限长并在重名时追加序号。 */
export function sanitizeMaterialFileName(raw: string, used: Set<string>): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  let name = base
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .replace(/^\.+/, "")
    .trim();
  if (!name || name === "meta.json") name = `material-${used.size + 1}.txt`;
  if (name.length > 120) {
    const ext = name.match(/\.[A-Za-z0-9]{1,10}$/)?.[0] ?? "";
    name = name.slice(0, 120 - ext.length) + ext;
  }
  let candidate = name;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    candidate = `${stem.slice(0, 110 - ext.length)}-${counter}${ext}`;
    counter += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/** 计算原件摘要，供草稿来源与暂存清单使用。 */
export function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

/** 读取暂存清单，格式异常时视为不存在。 */
function readMeta(dir: string): StagedMeta | null {
  try {
    const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as StagedMeta;
    if (typeof meta.actor !== "string" || typeof meta.created_at !== "string" || !Array.isArray(meta.files)) return null;
    return meta;
  } catch {
    return null;
  }
}

/** 判断暂存是否已过期。 */
function isExpired(meta: StagedMeta, now = Date.now()): boolean {
  const created = Date.parse(meta.created_at);
  return !Number.isFinite(created) || created + MATERIAL_UPLOAD_TTL_MS <= now;
}

/** 顺带清理过期或清单损坏的暂存目录。 */
export function pruneExpiredMaterialUploads(): number {
  const root = stagingRoot();
  if (!existsSync(root)) return 0;
  let removed = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !UUID.test(entry.name)) continue;
    const dir = join(root, entry.name);
    const meta = readMeta(dir);
    if (!meta || isExpired(meta)) {
      rmSync(dir, { recursive: true, force: true });
      removed += 1;
    }
  }
  return removed;
}

/** 将本次上传原件及可选图片素材写入暂存目录并返回暂存编号与过期时间。 */
export function stageMaterialUpload(
  actor: string,
  files: Array<{ name: string; buffer: Buffer }>,
  mediaFiles: Array<{ name: string; buffer: Buffer }> = [],
): { upload_id: string; expires_at: string; files: StagedMaterialFile[] } {
  pruneExpiredMaterialUploads();
  const uploadId = randomUUID();
  const dir = join(stagingRoot(), uploadId);
  const filesDir = join(dir, "files");
  mkdirSync(filesDir, { recursive: true });
  if (mediaFiles.length > 0) {
    const mediaDir = join(dir, "media");
    mkdirSync(mediaDir, { recursive: true });
    for (const img of mediaFiles) {
      writeFileSync(join(mediaDir, img.name), img.buffer);
    }
  }
  const createdAt = new Date();
  const manifest = files.map((file) => {
    writeFileSync(join(filesDir, file.name), file.buffer);
    return { name: file.name, sha256: sha256Hex(file.buffer), size: file.buffer.length };
  });
  const meta: StagedMeta = { actor, created_at: createdAt.toISOString(), files: manifest };
  writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 2), "utf8");
  return {
    upload_id: uploadId,
    expires_at: new Date(createdAt.getTime() + MATERIAL_UPLOAD_TTL_MS).toISOString(),
    files: manifest,
  };
}

/** 流式计算磁盘文件的 SHA-256 摘要，避免大体积画册 PDF 全量读入内存。 */
async function sha256FileHex(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest("hex");
}

/** 直接从磁盘路径复制原件与图片到暂存目录，供大包异步工作区零内存峰值交接建站。 */
export async function stageMaterialUploadFromPaths(
  actor: string,
  files: Array<{ name: string; sourcePath: string }>,
  mediaFiles: Array<{ name: string; sourcePath: string }> = [],
): Promise<{ upload_id: string; expires_at: string; files: StagedMaterialFile[] }> {
  pruneExpiredMaterialUploads();
  const uploadId = randomUUID();
  const dir = join(stagingRoot(), uploadId);
  const filesDir = join(dir, "files");
  mkdirSync(filesDir, { recursive: true });
  if (mediaFiles.length > 0) {
    const mediaDir = join(dir, "media");
    mkdirSync(mediaDir, { recursive: true });
    for (const img of mediaFiles) {
      if (!existsSync(img.sourcePath)) continue;
      copyFileSync(img.sourcePath, join(mediaDir, img.name));
    }
  }
  const createdAt = new Date();
  const manifest: StagedMaterialFile[] = [];
  for (const file of files) {
    if (!existsSync(file.sourcePath)) continue;
    const dest = join(filesDir, file.name);
    copyFileSync(file.sourcePath, dest);
    const size = statSync(dest).size;
    const sha256 = await sha256FileHex(dest);
    manifest.push({ name: file.name, sha256, size });
  }
  const meta: StagedMeta = { actor, created_at: createdAt.toISOString(), files: manifest };
  writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 2), "utf8");
  return {
    upload_id: uploadId,
    expires_at: new Date(createdAt.getTime() + MATERIAL_UPLOAD_TTL_MS).toISOString(),
    files: manifest,
  };
}

/** 校验暂存编号格式、提交人与有效期，返回暂存目录与清单。 */
export function inspectMaterialUpload(uploadId: string, actor: string): { dir: string; meta: StagedMeta } {
  if (!UUID.test(uploadId)) throw new AdminHttpError(400, "资料暂存编号格式无效");
  const dir = join(stagingRoot(), uploadId.toLowerCase());
  const meta = existsSync(dir) ? readMeta(dir) : null;
  if (!meta || meta.actor !== actor || isExpired(meta)) {
    throw new AdminHttpError(409, "资料暂存已过期或不属于当前账号，请重新上传");
  }
  return { dir, meta };
}

/** 已提交任务的私有副本不受暂存区清理影响，读取前复核所有权、清单和文件摘要。 */
export function inspectQueuedUpload(dir: string, actor: string) {
  const meta = readMeta(dir);
  if (!meta || meta.actor !== actor) throw new AdminHttpError(409, "建站资料与提交账号不匹配");
  for (const file of meta.files) {
    if (typeof file.name !== "string" || !file.name || /[/\\:]/.test(file.name) || file.name.startsWith("."))
      throw new AdminHttpError(409, "建站原件名称无效");
    const path = join(dir, "files", file.name);
    if (!existsSync(path) || !lstatSync(path).isFile() || sha256Hex(readFileSync(path)) !== file.sha256)
      throw new AdminHttpError(409, "建站资料内容已变化，请重新上传");
  }
  return { dir, meta };
}

/** 认领暂存资料：移入站点工作区目录后删除暂存目录，返回移入的文件名。清单写入以点开头的文件，上传文件名无法与之重名。 */
export function claimMaterialUpload(uploadId: string, actor: string, destDir: string, snapshot?: string): string[] {
  if (!UUID.test(uploadId)) throw new AdminHttpError(400, "资料暂存编号格式无效");
  const { dir, meta } = snapshot ? inspectQueuedUpload(snapshot, actor) : inspectMaterialUpload(uploadId, actor);
  mkdirSync(destDir, { recursive: true });
  const moved: string[] = [];
  for (const file of meta.files) {
    const from = join(dir, "files", file.name);
    if (!existsSync(from)) continue;
    const to = join(destDir, file.name);
    if (snapshot) {
      copyFileSync(from, to);
      moved.push(file.name);
      continue;
    }
    try {
      renameSync(from, to);
    } catch {
      // 跨磁盘分区时 rename 不可用，改为复制后删除。
      copyFileSync(from, to);
      unlinkSync(from);
    }
    moved.push(file.name);
  }
  writeFileSync(
    join(destDir, ".upload-manifest.json"),
    JSON.stringify({ upload_id: uploadId, actor: meta.actor, created_at: meta.created_at, claimed_at: new Date().toISOString(), files: meta.files }, null, 2),
    "utf8",
  );
  const original = join(stagingRoot(), uploadId.toLowerCase());
  if (!snapshot || JSON.stringify(readMeta(original)) === JSON.stringify(meta))
    rmSync(original, { recursive: true, force: true });
  return moved;
}
