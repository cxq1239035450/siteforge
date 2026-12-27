/** 建站私有文件。一次运行一个目录，未发布的文件不进入托管路由。 */
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, lstatSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { z } from "zod";
import { blueprintFiles, resolveTenantWorkspacePaths, type TenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError } from "./admin-auth";

/** 同卷写临时文件后切换，读者只能看见完整 JSON。 */
export function writeJson(file: string, data: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  const pending = file + "." + randomUUID().slice(0, 8) + ".tmp";
  writeFileSync(pending, JSON.stringify(data, null, 2), { encoding: "utf8", flag: "wx" });
  renameSync(pending, file);
}

/** 按可序列化的数据计算版本，不把原始值写入调度队列。 */
export function digest(data: unknown) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

/** 摘要覆盖文件名、内容与缺失状态，拒绝把链接指向的外部文件混入证据。 */
export function fileSetHash(files: string[]) {
  const hash = createHash("sha256");
  function visit(path: string, key: string) {
    hash.update(JSON.stringify(key));
    if (!existsSync(path)) { hash.update("missing"); return; }
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw new AdminHttpError(409, "资料目录包含链接，请核对原件");
    if (stat.isDirectory()) {
      const entries = readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const item of entries) {
        if (item.isSymbolicLink()) throw new AdminHttpError(409, "资料目录包含链接，请核对原件");
        visit(join(path, item.name), key + "/" + item.name);
      }
    } else {
      hash.update(createHash("sha256").update(readFileSync(path)).digest());
    }
  }
  files.forEach((file, i) => visit(file, i + "/" + basename(file)));
  return hash.digest("hex");
}

export const HIGHLIGHT_DRAFT = "highlights.en.draft.json";

/** 仅有草稿时才加入摘要，兼容尚未启用翻译草稿的历史版本。 */
function optionalCopy(paths: TenantWorkspacePaths) {
  const copy = join(paths.dossierDir, HIGHLIGHT_DRAFT);
  return existsSync(copy) ? [copy] : [];
}

/** 运行输入只包含源文件，排除日志、生成报告和询盘等无关变动。 */
export function sourceRevision(paths: TenantWorkspacePaths) {
  return fileSetHash([paths.dossierFile, ...blueprintFiles(paths), paths.rawDir,
    join(paths.dossierDir, "catalog-review.json"), paths.referenceFile, ...optionalCopy(paths)]);
}

/** 所有由外部传入的历史编号只接受 UUID，且须位于当前站点内。 */
export function buildFiles(root: string, slug: string, id: string) {
  if (!/^[a-z0-9-]+$/.test(slug) || !z.string().uuid().safeParse(id).success)
    throw new AdminHttpError(400, "建站标识无效");
  const source = resolveTenantWorkspacePaths(root, slug);
  const dir = join(source.artifactsDir, "builds", id);
  const candidate = resolveTenantWorkspacePaths(dir, slug);
  return {
    dir, source, candidate,
    upload: join(dir, "upload"),
    journal: join(dir, "journal.json"), result: join(dir, "run.json"),
    previewReady: join(dir, "preview-ready.json"),
    validation: join(dir, "validation.json"),
    checkpoint: (n: number) => join(dir, "step-" + n + ".json"),
  };
}

/** 编译结果、企业快照和全部交付文件共同决定候选版本。浏览器验收报告单独校验。 */
export function candidateRevision(paths: TenantWorkspacePaths) {
  return fileSetHash([paths.dossierFile, ...blueprintFiles(paths), paths.siteDir, paths.rawMediaDir,
    join(paths.dossierDir, "catalog-review.json"), join(paths.rawDir, "materials"), ...optionalCopy(paths)]);
}

/** 复制构建所需的原件与媒体，不复制会话、历史、询盘或密钥。 */
export function prepareCandidate(source: TenantWorkspacePaths, target: TenantWorkspacePaths) {
  mkdirSync(target.rawMediaDir, { recursive: true });
  for (const rel of ["raw/media", "raw/materials", "catalog-review.json", HIGHLIGHT_DRAFT]) {
    const input = join(source.dossierDir, rel);
    if (existsSync(input)) cpSync(input, join(target.dossierDir, rel), { recursive: true });
  }
  // 受管文件和定制源代码参与候选交付，排除运行时数据、依赖及开发凭据。
  if (existsSync(source.siteDir)) {
    cpSync(source.siteDir, target.siteDir, {
      recursive: true,
      filter: (path) => {
        const name = basename(path);
        if (["node_modules", ".next", ".git", "out", ".build-stash"].includes(name) ||
            (name.startsWith(".env") && name !== ".env.example") || path === join(source.siteDir, "data")) return false;
        if (lstatSync(path).isSymbolicLink()) throw new AdminHttpError(409, "站点包含外部链接，请核对工程");
        return true;
      },
    });
  }
}
