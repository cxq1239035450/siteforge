/** @file 复用已核对的原始输入。每次创建新的上传副本，不复制候选源码、任务权限或审批状态。 */
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  CreateSiteFromMaterialsInputSchema, type CreateSiteFromMaterialsInput, type ForgeInputSource,
  type ForgePreparedInput, type ForgeProvider, type ForgeVersionRef,
} from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { buildFiles, digest, fileSetHash } from "./build-files";
import { candidateProvider, forgeInputHash, type ForgeSnapshot } from "./forge-build";
import { currentVersion } from "./forge-revisions";
import { inspectMaterialUpload, inspectQueuedUpload, sha256Hex, stageMaterialUploadFromPaths } from "./material-uploads";
import { assertSiteSlug } from "./site-job-lock";
import { getTask } from "./task-store";

type Attachment = { name: string; sourcePath: string };
interface Original {
  input: CreateSiteFromMaterialsInput;
  files: Attachment[];
  media: Attachment[];
  provider?: ForgeProvider;
}

/** 只允许读取工作区内的普通文件，包括父目录在内均不得经过链接。 */
function sourceFile(path: string) {
  const root = resolveWorkspaceRoot();
  const parts = relative(root, path).split(sep);
  let cursor = root;
  for (const part of parts) {
    if (!part || part === ".." || /[\\/:]/.test(part)) throw new AdminHttpError(409, "原件路径无效");
    cursor = join(cursor, part);
    const stat = lstatSync(cursor, { throwIfNoEntry: false });
    if (!stat || stat.isSymbolicLink() || (cursor === path ? !stat.isFile() || stat.nlink !== 1 : !stat.isDirectory()))
      throw new AdminHttpError(409, "原始资料缺失或包含链接，无法复用");
  }
  return cursor;
}

/** 示例中的六款产品已有明确的图款对应关系。仅当整份样例与仓库版本相符时使用这个映射。 */
function velaireExample(): Original {
  const root = resolveWorkspaceRoot();
  const { rawDir } = resolveTenantWorkspacePaths(root, "velaire-studio-lab");
  const collection = sourceFile(join(rawDir, "materials", "collection.json"));
  const draft = JSON.parse(readFileSync(sourceFile(join(rawDir, "materials-draft.json")), "utf8"));
  const brief = readFileSync(sourceFile(join(root, "docs/velaire/design-brief.txt")), "utf8").replace(/\r\n/g, "\n").trim();
  const media = Array.from({ length: 6 }, (_, i) => ({
    name: "VS-0" + (i + 1) + ".webp",
    sourcePath: sourceFile(join(root, "apps/platform/public/runway", "look-" + (i + 1) + ".webp")),
  }));
  const version = digest([draft, JSON.parse(readFileSync(collection, "utf8")), brief,
    media.map(file => sha256Hex(readFileSync(file.sourcePath)))]);
  if (version !== "ff1fd7376c673091b4fcdee522cc9ba0240d076710cb201f409db0e4aecda5c5")
    throw new AdminHttpError(409, "Velaire 示例内容与已核对版本不符，请检查示例文件");
  return {
    input: CreateSiteFromMaterialsInputSchema.parse({
      slug: "velaire-studio", domain: "https://velaire.example.com", build_track: "forge",
      locales: ["en"], default_locale: "en", materials: draft, design_brief: brief,
    }),
    files: [{ name: "collection.json", sourcePath: collection }], media,
  };
}

/** 取出初次建站任务的归档输入。改版只能沿用初始任务的资料，不能将编辑提示当成企业原件。 */
export async function originalForgeInput(ref: ForgeVersionRef, snapshot: ForgeSnapshot, actor: string): Promise<Original> {
  const id = snapshot.origin_id ?? snapshot.id;
  const task = await getTask(ref.slug, id);
  if (!task || task.state !== "complete" || task.build?.mode !== "forge" || task.actor !== actor ||
      task.id !== id || task.tenant !== ref.slug || ref.run_id !== snapshot.id)
    throw new AdminHttpError(403, "仅原建站任务提交人可以复用完整资料");
  const paths = buildFiles(resolveWorkspaceRoot(), ref.slug, id);
  const raw = JSON.parse(readFileSync(sourceFile(join(paths.dir, "request.json")), "utf8"));
  const parsed = CreateSiteFromMaterialsInputSchema.safeParse(raw);
  if (!parsed.success || parsed.data.slug !== ref.slug || parsed.data.build_track !== "forge" ||
      !isDeepStrictEqual(parsed.data.materials, JSON.parse(readFileSync(sourceFile(join(paths.source.rawDir, "materials-draft.json")), "utf8"))))
    throw new AdminHttpError(409, "已核对的建站资料和原始任务不一致");
  const input = parsed.data;
  const provider = candidateProvider(ref.slug, snapshot);
  if (snapshot.input_hash && snapshot.input_hash !== forgeInputHash(input, input.upload_id ? paths.upload : undefined))
    throw new AdminHttpError(409, "原始任务或图片与已验收版本不一致");
  if (!input.upload_id) return { input, provider, files: [], media: [] };
  sourceFile(join(paths.upload, "meta.json"));
  const rawFiles = join(paths.upload, "files");
  const mediaDir = join(paths.upload, "media");
  const original = join(paths.source.rawDir, "materials");
  if (!lstatSync(original, { throwIfNoEntry: false })?.isDirectory() || !lstatSync(rawFiles, { throwIfNoEntry: false })?.isDirectory() ||
      !isDeepStrictEqual(readdirSync(original).sort(), readdirSync(rawFiles).sort()))
    throw new AdminHttpError(409, "原件清单已变化，请重新上传");
  const { meta } = inspectQueuedUpload(paths.upload, actor);
  const files = meta.files.map(({ name, sha256 }) => {
    const sourcePath = sourceFile(join(rawFiles, name));
    if (sha256Hex(readFileSync(sourceFile(join(paths.source.rawDir, "materials", name)))) !== sha256)
      throw new AdminHttpError(409, "原件已变化，请重新上传");
    return { name, sourcePath };
  });
  if (files.length !== readdirSync(rawFiles).length) throw new AdminHttpError(409, "原件清单不完整");
  const media: Attachment[] = [];
  if (existsSync(mediaDir)) {
    fileSetHash([mediaDir]);
    const legacyHashes = new Set<string>();
    if (!snapshot.input_hash && existsSync(paths.source.rawMediaDir)) {
      for (const file of readdirSync(paths.source.rawMediaDir))
        legacyHashes.add(sha256Hex(readFileSync(sourceFile(join(paths.source.rawMediaDir, file)))));
    }
    for (const name of readdirSync(mediaDir).sort()) {
      if (!/^[^.][^/\\:]*\.(?:webp|jpe?g|png|avif|gif)$/i.test(name)) throw new AdminHttpError(409, "归档图片名称不合法");
      const sourcePath = sourceFile(join(mediaDir, name));
      if (!snapshot.input_hash && !legacyHashes.has(sha256Hex(readFileSync(sourcePath))))
        throw new AdminHttpError(409, "历史图片无法与原站素材核对，请重新上传");
      media.push({ name, sourcePath });
    }
  }
  return { input, provider, files, media };
}

/** 指纹包含文件名及实际内容，忽略账号、上传批次和时间。 */
export function attachmentDigest(attachments: Attachment[]) {
  return digest(attachments.map(({ name, sourcePath }) => [name, sha256Hex(readFileSync(sourcePath))])
    .sort(([a], [b]) => a.localeCompare(b)));
}

/** 生成可读的新站标识，避开已注册站点、候选和历史失败任务。提交时仍由队列锁检查并发冲突。 */
function suggestSlug(slug: string, provider: ForgeProvider) {
  const base = slug.replace(/-(?:lab|codex|agy)(?:-\d+)?$/, "").slice(0, 70).replace(/-+$/, "") ||
    "site";
  const prefix = base + (provider === "codex-cli" ? "-codex" : "-agy");
  for (let i = 1; i <= 500; i++) {
    const candidate = i === 1 ? prefix : prefix + "-" + i;
    const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), candidate);
    if (!existsSync(paths.siteDir) && !existsSync(paths.dossierDir)) return candidate;
  }
  throw new AdminHttpError(409, "示例站点标识已占用，请清理历史任务或换用其他资料");
}

/** 创建当前管理员独享的短期上传副本，返回供用户确认的草稿，不调用模型或启动建站。 */
export async function prepareForgeInput(source: ForgeInputSource, actor: string): Promise<ForgePreparedInput> {
  let original: Original;
  if (source.kind === "velaire") original = velaireExample();
  else {
    assertSiteSlug(source.slug);
    original = await originalForgeInput(source, currentVersion(source.slug, source.run_id), actor);
  }
  const { files, media, provider } = original;
  const input = { ...original.input };
  delete input.intake_id;
  delete input.upload_id;
  delete input.forge_provider;
  let expires_at: string | undefined;
  if (files.length || media.length || original.input.upload_id) {
    const expected = [attachmentDigest(files), attachmentDigest(media)];
    const copy = await stageMaterialUploadFromPaths(actor, files, media);
    const { dir } = inspectMaterialUpload(copy.upload_id, actor);
    for (const [index, group] of [files, media].entries()) {
      const target = join(dir, index === 0 ? "files" : "media");
      const actual = group.map(({ name }) => ({ name, sourcePath: sourceFile(join(target, name)) }));
      if (attachmentDigest(actual) !== expected[index]) throw new AdminHttpError(409, "资料暂存副本不完整");
    }
    input.upload_id = copy.upload_id;
    expires_at = copy.expires_at;
  }
  const suggested_slugs = { "codex-cli": suggestSlug(input.slug, "codex-cli"), "agy-cli": suggestSlug(input.slug, "agy-cli") };
  input.slug = suggested_slugs[provider === "codex-cli" ? "agy-cli" : "codex-cli"];
  return { input, suggested_slugs, expires_at, provider,
    media_count: media.length + files.filter(file => /\.(webp|png|jpe?g|avif|gif)$/i.test(file.name)).length };
}
