/** 管理员直接复核企业事实源与原件。所有证据均从源工作区取值，不打开建站候选。 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, extname, join, relative, sep } from "node:path";
import { z } from "zod";
import {
  CatalogActionSchema, CatalogConfirmationSchema, CatalogUploadSchema, EnterpriseDossierSchema,
  type CatalogAction, type CatalogEvidenceFile, type CatalogReviewWorkspace, type CatalogUpload, type EnterpriseDossier,
} from "@siteforge/contracts";
import { resolveTenantWorkspacePaths, type TenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError, requireTaskAdmin, resolveWorkspaceRoot } from "./admin-auth";
import { digest, writeJson } from "./build-files";
import { isUsableRasterBuffer } from "./material-media";
import { MATERIAL_BATCH_BYTES } from "./material-upload-limits";
import { assertSiteSlug, withSiteJobLock } from "./site-job-lock";

const format = "siteforge-manual-catalog-v1";
const draftSchema = z.object({ revision: z.string(), rows: z.array(CatalogConfirmationSchema) });
const proofSchema = z.object({
  format: z.literal(format), revision: z.string(), confirmations: z.array(CatalogConfirmationSchema),
  signed_at: z.string().datetime(), signed_by: z.string(), seal: z.string(),
}).passthrough();
const originalSchema = z.object({ products: z.array(z.object({ slug: z.string() }).passthrough()) }).passthrough();
const fileTypes = new Map([[".jpeg", "image/jpeg"], [".jpg", "image/jpeg"], [".png", "image/png"], [".webp", "image/webp"]]);
const extensions = new Set([".pdf", ".csv", ".txt", ".md", ".xlsx", ".docx", ".json", ".xls", ".doc", ".pptx", ...fileTypes.keys()]);
const invalidName = /[\\/:#\u0000-\u001f\u007f]/;
const message = "资料或核对进度已变化，请刷新后重新核对";

/** 从工作区根逐段检查，拒绝从链接、特殊文件或非本站目录提取证据。 */
function checkPath(path: string) {
  const root = resolveWorkspaceRoot();
  const parts = relative(root, path).split(sep);
  if (parts.includes("..") || parts.some(part => part.includes(":"))) throw new AdminHttpError(409, "复核文件位置异常");
  let cursor = root;
  for (const part of parts) {
    cursor = join(cursor, part);
    const stat = lstatSync(cursor, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1))) {
      throw new AdminHttpError(409, "原件复核不接受链接或特殊文件");
    }
  }
}

/** 复核仅用于标准站。源码候选使用独立的交付授权流程。 */
function filesFor(slug: string) {
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  const review = join(paths.dossierDir, "catalog-review.json");
  const store = join(paths.artifactsDir, "catalog-review");
  const draft = join(store, "progress.json");
  for (const name of [paths.dossierFile, review, draft, paths.rawMediaDir, join(paths.rawDir, "materials")]) checkPath(name);
  if (existsSync(join(paths.artifactsDir, "forge-candidate.json")))
    throw new AdminHttpError(409, "源码候选在设计台单独审批交付");
  return { paths, review, store, draft };
}

/** 列举上传原件，排除上传索引、隐藏文件和平台生成的档案。 */
function listSources(paths: TenantWorkspacePaths, dossier: EnterpriseDossier) {
  const documents = join(paths.rawDir, "materials");
  const sources = (existsSync(documents) ? readdirSync(documents, { withFileTypes: true }) : [])
    .filter(f => !f.name.startsWith(".") && !invalidName.test(f.name) && extensions.has(extname(f.name).toLowerCase()) &&
      !/^(?:catalog-review|dossier|site|structure|blueprint)\.json$/i.test(f.name) && !f.isDirectory())
    .map(f => ({ name: f.name, path: join(documents, f.name), photo: false }));
  const images = [...new Set(dossier.products.flatMap(p => p.mediaAssets.map(item => item.path)))];
  for (const image of images) {
    const name = basename(image);
    if (image !== "/media/" + name || invalidName.test(name) || name.startsWith(".") || !fileTypes.has(extname(name).toLowerCase())) continue;
    const path = join(paths.rawMediaDir, name);
    if (existsSync(path)) sources.push({ name, path, photo: true });
  }
  return sources.sort((a, b) => Number(a.photo) - Number(b.photo) || a.name.localeCompare(b.name));
}

type Source = ReturnType<typeof listSources>[number];

/** 文件标识同时绑定名字、用途和内容，不把磁盘路径作为路由参数。 */
function keyOf(source: Source) {
  return digest([source.photo, source.name]).slice(0, 32);
}

/** 原件按字节计算校验值，只有可识别的实拍图和小文本允许内嵌。 */
function inspectSource(source: Source) {
  checkPath(source.path);
  const stat = lstatSync(source.path);
  if (!stat.isFile() || !stat.size || stat.size > 128 * 1024 * 1024) throw new AdminHttpError(409, "原件为空、无效或超过 128 MiB，请核对上传文件");
  const bytes = readFileSync(source.path);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const ext = extname(source.name).toLowerCase();
  const kind = fileTypes.has(ext) && isUsableRasterBuffer(ext, bytes) ? "image" :
    [".txt", ".md", ".csv", ".json"].includes(ext) && bytes.length <= 2 * 1024 * 1024 ? "text" : "download";
  const file: CatalogEvidenceFile = { id: keyOf(source) + sha256.slice(0, 32), name: source.name, bytes: bytes.length, kind };
  return { file, bytes, sha256 };
}

/** 下载时再次匹配当前租户原件清单和内容，禁止通过请求指定目录。 */
export function catalogFile(slug: string, id: string) {
  const { paths } = filesFor(slug);
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(paths.dossierFile, "utf8")));
  const source = listSources(paths, dossier).find(item => id.startsWith(keyOf(item)));
  if (!source || dossier.tenantId !== slug) throw new AdminHttpError(404, "未找到本站原件");
  const { file, bytes } = inspectSource(source);
  if (file.id !== id) throw new AdminHttpError(409, message);
  const mime = file.kind === "image" ? fileTypes.get(extname(file.name).toLowerCase())! :
    file.kind === "text" ? "text/plain; charset=utf-8" : "application/octet-stream";
  return new Response(new Uint8Array(bytes), { headers: {
    "Content-Type": mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
    "Content-Security-Policy": "default-src 'none'; sandbox", "Referrer-Policy": "no-referrer",
  } });
}

/** 私有文件损坏时将旧记录视为失效。新签署前会原样留档。 */
function readStored(path: string): unknown {
  if (!existsSync(path)) return;
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch { return null; }
}

/** 将操作确认绑定到当前档案、原件和逐款图片。修改任一项会使旧进度失效。 */
function snapshot(slug: string) {
  const { paths, review, store, draft } = filesFor(slug);
  const data = readFileSync(paths.dossierFile, "utf8");
  const raw = originalSchema.parse(JSON.parse(data));
  const dossier = EnterpriseDossierSchema.parse(raw);
  if (dossier.tenantId !== slug) throw new AdminHttpError(409, "企业档案与站点不符");
  const documents: CatalogEvidenceFile[] = [];
  const photos = new Map<string, CatalogEvidenceFile>();
  const hashes = new Map<string, string>();
  for (const source of listSources(paths, dossier)) {
    const { file, sha256 } = inspectSource(source);
    hashes.set(file.id, sha256);
    if (source.photo) photos.set("/media/" + file.name, file);
    else documents.push(file);
  }
  const inputs = [...hashes];
  const sourceKey = digest([raw, inputs]);
  const saved = readStored(review);
  const revision = digest([sourceKey, saved]);
  const draftData = readStored(draft);
  const progress = draftSchema.safeParse(draftData);
  const proof = proofSchema.safeParse(saved);
  const signed = proof.success ? proof.data : undefined;
  let valid = false;
  if (signed && signed.revision === sourceKey && typeof saved === "object" && saved) {
    const body = Object.fromEntries(Object.entries(saved).filter(([key]) => key !== "seal"));
    valid = signed.seal === digest(body) && signed.confirmations.length === dossier.products.length;
  }
  const outdated = saved !== undefined && (proof.success || !saved || (typeof saved === "object" && "format" in saved));
  const status = valid ? "signed" : outdated ? "outdated" : saved !== undefined ? "legacy" :
    progress.success && progress.data.rows.length && progress.data.revision !== revision ? "outdated" : "unsigned";
  const rows = valid ? signed!.confirmations : progress.success && progress.data.revision === revision ? progress.data.rows : [];
  const blockers: string[] = [];
  if (!documents.length) blockers.push("缺少企业原件，请先补充原始画册、产品表或资料文档。");
  if (!dossier.products.length) blockers.push("企业档案暂无可核验商品。");
  if (new Set(dossier.products.map(p => p.slug)).size !== dossier.products.length) blockers.push("产品标识重复，请先修正档案。");
  const workspace: CatalogReviewWorkspace = {
    slug, documents, blockers, contact: dossier.contact, partners: dossier.partnerBrands ?? [], status,
    revision: digest([revision, draftData]), signed_by: valid ? signed?.signed_by : undefined,
    signed_at: valid ? signed?.signed_at : undefined,
    rows: dossier.products.map(p => {
      const { slug, sku, categorySlug, names, summaries, specs, attributes, verifiedSource } = p;
      const images = p.mediaAssets.map(asset => ({ path: asset.path, source: asset.verifiedSource ?? "", file: photos.get(asset.path) }));
      const issues: string[] = [];
      if (p.reviewNote?.trim()) issues.push("需先处理产品待核验备注 · " + p.reviewNote);
      if (images.some(item => item.file?.kind !== "image")) issues.push("缺少可识别的本地产品实拍，请先补充图片。");
      if (images.some(item => !item.source.trim())) issues.push("图片缺少来源，请先核对图片出处。");
      return { product: { slug, sku, categorySlug, names, summaries, specs, attributes, verifiedSource }, images,
        blockers: issues, confirmed: rows.find(item => item.product === slug && documents.some(doc => doc.id === item.document)) };
    }),
  };
  return { paths, review, store, draft, raw, data, inputs, hashes, revision, workspace };
}

/** 返回可显示的资料和进度，不向前端返回本机路径或签署文件内容。 */
export function catalogWorkspace(slug: string) {
  return snapshot(slug).workspace;
}

/** 检查补传内容与后缀是否相符，不执行原件内嵌脚本或自动解析压缩包。 */
function suitable(name: string, bytes: Buffer) {
  const ext = extname(name).toLowerCase();
  if (fileTypes.has(ext)) return isUsableRasterBuffer(ext, bytes);
  if (ext === ".pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-" && bytes.subarray(-4096).includes("%%EOF");
  if (ext === ".docx" || ext === ".xlsx") {
    return bytes.readUInt16LE(0) === 0x4b50 && bytes.includes("[Content_Types].xml") &&
      bytes.includes(ext === ".xlsx" ? "xl/workbook.xml" : "word/document.xml");
  }
  try { return !bytes.includes(0) && Boolean(new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim()); }
  catch { return false; }
}

/** 只追加新的企业原件，拒绝覆盖同名文件。不从新上传的文档自动生成核验凭据。 */
export async function addCatalogDocument(slug: string, actor: string, input: CatalogUpload, bytes: Buffer) {
  const { name, size, revision } = CatalogUploadSchema.parse(input);
  if (size !== bytes.length || size < 2 || /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name) || !suitable(name, bytes)) {
    throw new AdminHttpError(400, "文件与所选原件格式不符，请使用有效文档或 UTF-8 文本");
  }
  filesFor(slug);
  return withSiteJobLock(slug, "catalog", actor, async () => {
    requireTaskAdmin(actor);
    const state = snapshot(slug);
    if (state.workspace.revision !== revision) throw new AdminHttpError(409, message);
    if (state.workspace.status === "signed" || state.workspace.status === "legacy")
      throw new AdminHttpError(409, "当前存在已签署的复核记录，请先完成复核撤回或历史资料迁移");
    const dir = join(state.paths.rawDir, "materials");
    mkdirSync(dir, { recursive: true });
    if (readdirSync(dir).some(item => item.toLowerCase() === name.toLowerCase()))
      throw new AdminHttpError(409, "同名文件已存在，请更换名称，原件不会被覆盖");
    if (state.workspace.documents.reduce((sum, doc) => sum + doc.bytes, size) > MATERIAL_BATCH_BYTES)
      throw new AdminHttpError(413, "原件总量超过资料额度，请先整理原始文档");
    const log = join(state.store, "uploads", randomUUID() + ".json");
    checkPath(log);
    const file = join(dir, name);
    checkPath(file);
    writeFileSync(file, bytes, { flag: "wx" });
    writeJson(log, { actor, name, at: new Date().toISOString(), sha256: createHash("sha256").update(bytes).digest("hex") });
    return catalogWorkspace(slug);
  });
}

/** 仅对带平台复核版本的记录追加时效检查，历史交付仍走原有逐字段校验。 */
export function catalogOutdated(slug: string) {
  assertSiteSlug(slug);
  const review = join(resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug).dossierDir, "catalog-review.json");
  checkPath(review);
  const prior = readStored(review);
  return prior !== undefined && (!prior || (typeof prior === "object" && "format" in prior && prior.format === format &&
    snapshot(slug).workspace.status !== "signed"));
}

/** 归档旧记录，仅更新显式确认过的商品原件位置，保留档案的其他扩展字段。 */
function sign(state: ReturnType<typeof snapshot>, actor: string) {
  const { workspace, review, raw, inputs, hashes, paths, store } = state;
  if (workspace.blockers.length || !workspace.rows.length ||
      workspace.rows.some(item => item.blockers.length || !item.confirmed)) throw new AdminHttpError(409, "请先逐款完成原件核对");
  const products = workspace.rows.map(({ product: p, images, confirmed }, index) => {
    const document = workspace.documents.find(doc => doc.id === confirmed!.document)!;
    const source = document.name + "#" + confirmed!.location;
    raw.products[index].verifiedSource = source;
    return {
      slug: p.slug, sku: p.sku ?? "", category: p.categorySlug, names: p.names, summaries: p.summaries,
      specs: p.specs, attributes: p.attributes, source, review: "",
      images: images.map(image => ({ path: image.path, source: image.source, sha256: hashes.get(image.file!.id)! })),
    };
  });
  const record = {
    format, revision: digest([raw, inputs]), signed_by: actor, signed_at: new Date().toISOString(),
    confirmations: workspace.rows.map(item => item.confirmed), documents: Object.fromEntries(workspace.documents.map(doc => [doc.name, hashes.get(doc.id)])),
    products, contact: workspace.contact, partnerBrands: workspace.partners,
  };
  const history = join(store, "history", randomUUID());
  checkPath(history);
  mkdirSync(history, { recursive: true });
  writeFileSync(join(history, "dossier.json"), state.data, { flag: "wx" });
  if (existsSync(review)) writeFileSync(join(history, "catalog-review.json"), readFileSync(review), { flag: "wx" });
  if (readFileSync(paths.dossierFile, "utf8") !== state.data) throw new AdminHttpError(409, message);
  writeJson(paths.dossierFile, raw);
  try { writeJson(review, { ...record, seal: digest(record) }); }
  catch (error) {
    if (readFileSync(paths.dossierFile, "utf8") === JSON.stringify(raw, null, 2)) {
      const undo = join(history, "restore-" + randomUUID());
      writeFileSync(undo, state.data, { flag: "wx" });
      renameSync(undo, paths.dossierFile);
    }
    throw error;
  }
}

/** 会话确认、并发版本比较和资料快照核验都在同一站点写锁内完成。 */
export async function applyCatalogReview(slug: string, actor: string, input: CatalogAction) {
  const action = CatalogActionSchema.parse(input);
  filesFor(slug);
  return withSiteJobLock(slug, "catalog", actor, async () => {
    requireTaskAdmin(actor);
    const state = snapshot(slug);
    const { workspace, draft, revision } = state;
    if (workspace.revision !== action.revision) throw new AdminHttpError(409, message);
    if (action.action === "reopen") {
      if (workspace.status !== "signed") throw new AdminHttpError(409, "当前没有可撤回的后台签署记录");
      const dir = join(state.store, "history", randomUUID());
      checkPath(dir);
      mkdirSync(dir, { recursive: true });
      writeJson(join(dir, "withdrawal.json"), { actor, at: new Date().toISOString(), revision });
      writeJson(draft, { revision, rows: [] });
      renameSync(state.review, join(dir, "catalog-review.json"));
      return catalogWorkspace(slug);
    }
    if (workspace.status === "signed") throw new AdminHttpError(409, "本版已签署，无需重复签署");
    if (action.action === "sign") sign(state, actor);
    else {
      const item = workspace.rows.find(entry => entry.product.slug === action.product);
      if (!item) throw new AdminHttpError(404, "查无该商品");
      const rows = workspace.rows.flatMap(r => r.confirmed && r.product.slug !== action.product ? [r.confirmed] : []);
      if (action.action === "verify") {
        if (item.blockers.length || workspace.blockers.length) throw new AdminHttpError(409, "请先处理原件或商品缺口");
        if (!workspace.documents.some(doc => doc.id === action.document)) throw new AdminHttpError(409, "请选择当前站点的原件");
        const names = item.product.sku?.trim() ? [item.product.sku] : Object.values(item.product.names);
        if (!names.some(value => value.trim() === action.identity)) throw new AdminHttpError(409, "录入的款号或品名与档案不符，请核对后再确认");
        rows.push({ product: action.product, document: action.document, location: action.location, actor, checked_at: new Date().toISOString() });
      }
      writeJson(draft, { revision, rows });
    }
    return catalogWorkspace(slug);
  });
}
