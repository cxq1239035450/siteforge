import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import {
  BlockForgeRequestSchema,
  ForgedSectionSpecSchema,
  analyzeForgedNodeTree,
  isForgedNodeTree,
  type BlockForgeAction,
  type BlockForgeEntry,
  type BlockForgeEvidence,
  type BlockForgeRequest,
  type BlockForgeWorkspace,
  type ForgedBinding,
  type ForgedLayout,
  type ForgedNodeTree,
  type TaskItem,
  type VerifiedBlockData,
} from "@siteforge/contracts";
import {
  agentSupportsImages,
  getAgentStatus,
  runAgentTask,
  type AgentImageInput,
} from "@siteforge/adapters/src/agent";
import {
  inspectForgeExport,
  judgeForgeImages,
  resolveTenantWorkspacePaths,
  verifiedBlockData,
  writeWorkspaceBlueprint,
} from "@siteforge/generator";
import { AdminHttpError, requireTaskAdmin, resolveWorkspaceRoot } from "./admin-auth";
import { loadTenantDossier, readBlueprint } from "./admin-service";
import {
  FORGED_NODE_TREE_JSON_SCHEMA,
  buildBlockForgePrompt,
  parseForgedNodeTreeJson,
  scanBlockAst,
} from "./block-ast";
import { buildFiles, digest, fileSetHash, sourceRevision, writeJson } from "./build-files";
import { readSiteBuildRun } from "./site-build-orchestrator";
import { assertSiteSlug, withSiteJobLock } from "./site-job-lock";
import { verifyWebpBuffer } from "./site-media-pool";
import { activeBuild, chargeTask, commitBuildTask, createTask, updateTask } from "./task-store";

const uuid = z.string().uuid();
const layoutReceipt = z
  .object({
    id: uuid,
    page: BlockForgeRequestSchema.shape.page,
    binding: BlockForgeRequestSchema.shape.binding,
    score: z.number().int().min(0).max(100).optional(),
    layout: ForgedSectionSpecSchema.optional(),
    rounds: z.number().int().min(1).max(3),
    issues: z.array(z.string().max(320)).max(48),
    state: z.enum(["needs-human", "pending", "standard"]),
    facts: z.string().optional(),
    evidence_hash: z.string().length(64).optional(),
  })
  .strict();

export type LayoutReceiptRecord = z.infer<typeof layoutReceipt>;

/** 平台库只保存不含企业事实及图片的通用布局。 */
function directories(slug: string) {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  return {
    root,
    paths,
    local: join(paths.dossierDir, "custom-blocks"),
    standard: join(root, "apps/platform/data/admin/block-library"),
  };
}

/** 绑定当前档案、媒体和引擎版本，避免旧任务覆盖新资料。 */
function blockRevision(slug: string, request: BlockForgeRequest) {
  const { paths } = directories(slug);
  return digest([
    "block-v2-node-tree",
    request,
    sourceRevision(paths),
    getAgentStatus(),
    process.env.AGY_CLI_MODEL,
    process.env.MASTRA_VISION,
  ]);
}

/** 生成、审批和复用时都核对绑定来源。布局参数可以跨站，核验文案不可以。 */
function boundFacts(slug: string, binding: BlockForgeRequest["binding"]) {
  const { paths } = directories(slug);
  const dossier = loadTenantDossier(slug);
  const data = verifiedBlockData(dossier, binding, dossier.defaultLocale);
  if (!data) throw new AdminHttpError(422, "所选类型没有可核验的资料，请先补充原始来源");
  return {
    data,
    locale: dossier.defaultLocale,
    facts: fileSetHash([paths.dossierFile, paths.rawMediaDir]),
  };
}

/** 判断锻造布局是否需要把已核验产品/案例原图复制到隔离渲染目录。 */
function layoutNeedsItemImages(layout: ForgedLayout): boolean {
  if (isForgedNodeTree(layout)) {
    return analyzeForgedNodeTree(layout.root).hasImageBinding;
  }
  return layout.fields.includes("image");
}

/** 仅读取合法标识下已完成的区块记录。 */
function readEntry(dir: string, id: string): LayoutReceiptRecord {
  const file = join(dir, uuid.parse(id), "receipt.json");
  if (!existsSync(file)) throw new AdminHttpError(404, "区块记录不存在");
  const entry = layoutReceipt.parse(JSON.parse(readFileSync(file, "utf8")));
  if (entry.id !== id) throw new AdminHttpError(409, "区块归属不匹配");
  return entry;
}

/** 构造单轮结构化 ForgedNodeTree 生成请求（提示词 + JSON Schema），省去虚拟 TSX 编译链路。 */
export function buildBlockForgeSpecRequest(
  request: Pick<BlockForgeRequest, "brief" | "binding">,
  data: VerifiedBlockData,
  previousIssues: readonly string[] = []
): { prompt: string; jsonSchema: Record<string, unknown> } {
  const hasImages = data.items.some((item) => Boolean(item.image));
  return {
    prompt: buildBlockForgePrompt({
      brief: request.brief,
      binding: request.binding,
      itemCount: data.items.length,
      hasImages,
      previousIssues,
    }),
    jsonSchema: FORGED_NODE_TREE_JSON_SCHEMA,
  };
}

/** 单轮直接解析并校验模型输出的声明式安全原子组件树，零 TSX/CSS 中间编译。 */
export function forgeSinglePassNodeTree(
  rawModelText: string,
  binding: ForgedBinding
): ForgedNodeTree {
  return parseForgedNodeTreeJson(rawModelText, binding);
}

/** 收集参考站未匹配模块与骨架分析结果，供管理员筛选，不自动提交。 */
export async function blockWorkspace(slug: string): Promise<BlockForgeWorkspace> {
  const { root, paths, local, standard } = directories(slug);
  const approved = (await readBlueprint(slug)).forgedSections ?? [];
  const entries = new Map<string, BlockForgeEntry>();
  for (const dir of [standard, local]) {
    if (!existsSync(dir)) continue;
    for (const id of readdirSync(dir)) {
      if (!uuid.safeParse(id).success || !existsSync(join(dir, id, "receipt.json"))) continue;
      const { facts: _facts, evidence_hash: _hash, ...entry } = readEntry(dir, id);
      const onPage = approved.find((item) => item.id === id);
      entries.set(id, {
        ...entry,
        shared: dir === standard,
        ...(onPage ? { state: "approved", page: onPage.page } : {}),
      });
    }
  }
  const patterns = new Set(readSiteBuildRun(root, slug)?.skeleton?.future_patterns ?? []);
  if (existsSync(paths.referenceFile)) {
    const shape = z.object({
      unmatched_sections: z.array(z.object({ suggestedBlockName: z.string().max(120) })).optional(),
    });
    const reference = shape.safeParse(JSON.parse(readFileSync(paths.referenceFile, "utf8")));
    for (const item of reference.data?.unmatched_sections ?? []) {
      patterns.add(item.suggestedBlockName);
    }
  }
  const enabled = Boolean(
    process.env.SITEFORGE_REDIS_URL && process.env.SITEFORGE_DATABASE_URL && agentSupportsImages()
  );
  const task = process.env.SITEFORGE_DATABASE_URL ? await activeBuild(slug) : null;
  return {
    entries: [...entries.values()],
    patterns: [...patterns].slice(0, 24),
    enabled,
    active: task?.build?.mode === "block-forge" ? task : null,
  };
}

/** 将审核时的布局证据、双端截图与评审回执绑定（同时兼容新版 tree.json 与历史 TSX 证据）。 */
function evidenceHash(dir: string): string {
  const treeFile = join(dir, "tree.json");
  const sourceFiles = existsSync(treeFile)
    ? ["tree.json", "0.jpg", "1.jpg", "review.json"]
    : ["CustomBlock.tsx", "CustomBlock.module.css", "0.jpg", "1.jpg", "review.json"];
  const files = sourceFiles.map((name) => join(dir, name));
  if (!files.every((file) => existsSync(file))) {
    throw new AdminHttpError(409, "区块双端验收证据不完整");
  }
  return fileSetHash(files);
}

/** 复验验收目录内冻结的声明式节点树或历史 TSX 证据，不执行模型生成的任何代码。 */
export function verifyBlockEvidenceDir(
  dir: string,
  entry: LayoutReceiptRecord
): ForgedLayout {
  if (entry.evidence_hash !== evidenceHash(dir)) {
    throw new AdminHttpError(409, "区块验收证据已变化");
  }
  const treeFile = join(dir, "tree.json");
  const layout: ForgedLayout = existsSync(treeFile)
    ? forgeSinglePassNodeTree(readFileSync(treeFile, "utf8"), entry.binding)
    : scanBlockAst(
        readFileSync(join(dir, "CustomBlock.tsx"), "utf8"),
        readFileSync(join(dir, "CustomBlock.module.css"), "utf8"),
        entry.binding
      );
  const saved = layoutReceipt.parse(JSON.parse(readFileSync(join(dir, "review.json"), "utf8")));
  if (
    digest(layout) !== digest(entry.layout) ||
    saved.id !== entry.id ||
    saved.state !== entry.state ||
    saved.page !== entry.page ||
    saved.score !== entry.score ||
    saved.issues.length > 0 ||
    digest(saved.layout) !== digest(layout)
  ) {
    throw new AdminHttpError(409, "审核记录与待批准区块不一致");
  }
  return layout;
}

/** 复验站点本地区块目录内的验收证据。 */
function assertEvidence(local: string, entry: LayoutReceiptRecord): void {
  const dir = join(local, entry.id, String(entry.rounds));
  verifyBlockEvidenceDir(dir, entry);
}

/** 仅向管理员提供同一站点最近一次锻造的双视口截图。 */
export function blockEvidence(slug: string, id: string): BlockForgeEvidence {
  const { local } = directories(slug);
  const entry = readEntry(local, id);
  if (entry.state === "pending") assertEvidence(local, entry);
  const files = [0, 1].map((i) => join(local, id, String(entry.rounds), i + ".jpg"));
  return {
    screenshots: files
      .filter((f) => existsSync(f))
      .map((f) => "data:image/jpeg;base64," + readFileSync(f).toString("base64")),
  };
}

/** 管理员批准写入工作区结构，重建后另行发布。提升只复制布局白名单。 */
export async function decideBlock(
  slug: string,
  actor: string,
  action: Exclude<BlockForgeAction, BlockForgeRequest>
) {
  requireTaskAdmin(actor);
  return withSiteJobLock(slug, "optimize", actor, async () => {
    const { paths, local, standard } = directories(slug);
    const blueprint = await readBlueprint(slug);
    const sections = blueprint.forgedSections ?? [];
    const attached = sections.find((item) => item.id === action.id);
    if (action.action === "detach") {
      if (!attached) throw new AdminHttpError(404, "区块尚未启用");
      blueprint.forgedSections = sections.filter((item) => item.id !== action.id);
    } else {
      const entry = readEntry(action.action === "adopt" ? standard : local, action.id);
      if (
        !entry.layout ||
        entry.layout.binding !== entry.binding ||
        (entry.score ?? 0) < 85 ||
        entry.issues.length ||
        entry.state !== (action.action === "adopt" ? "standard" : "pending")
      ) {
        throw new AdminHttpError(409, "该区块未通过验收");
      }
      const { facts } = boundFacts(slug, entry.binding);
      if (action.action !== "adopt" && entry.facts !== facts) {
        throw new AdminHttpError(409, "资料已更新，请重新锻造");
      }
      if (action.action !== "adopt") assertEvidence(local, entry);
      if (action.action === "promote") {
        if (!attached || digest(attached.layout) !== digest(entry.layout)) {
          throw new AdminHttpError(409, "只能提升已批准并启用的区块");
        }
        writeJson(join(standard, entry.id, "receipt.json"), {
          id: entry.id,
          layout: entry.layout,
          binding: entry.binding,
          page: entry.page,
          state: "standard",
          score: entry.score,
          issues: [],
          rounds: entry.rounds,
        });
        return;
      }
      if (attached || sections.length >= 8) {
        throw new AdminHttpError(409, "区块已启用或达到站点上限");
      }
      blueprint.forgedSections = [
        ...sections,
        {
          id: entry.id,
          layout: entry.layout,
          page: action.action === "adopt" ? action.page ?? entry.page : entry.page,
        },
      ];
    }
    requireTaskAdmin(actor);
    writeWorkspaceBlueprint(paths, blueprint, ["structure"]);
  });
}

/** 校验参考图，原图仅保留在该站点的私有任务目录。 */
function references(request: BlockForgeRequest): AgentImageInput[] {
  if (!request.reference_webp) return [];
  const result = verifyWebpBuffer(request.reference_webp);
  if (!result.ok) throw new AdminHttpError(400, result.error);
  return [{ data: result.buffer, ext: ".webp" }];
}

/** 队列只传递标识，模型调用按次扣减站点配额。 */
export async function queueBlock(slug: string, actor: string, input: BlockForgeRequest) {
  requireTaskAdmin(actor);
  const request = BlockForgeRequestSchema.parse(input);
  const { root } = directories(slug);
  references(request);
  if (
    !process.env.SITEFORGE_DATABASE_URL ||
    !process.env.SITEFORGE_REDIS_URL ||
    !agentSupportsImages()
  ) {
    throw new AdminHttpError(503, "请先配置视觉模型、数据库和队列");
  }
  boundFacts(slug, request.binding);
  const id = randomUUID();
  const revision = blockRevision(slug, request);
  const file = join(buildFiles(root, slug, id).dir, "block-request.json");
  writeJson(file, request);
  try {
    const task = await createTask({
      id,
      tenant: slug,
      actor,
      kind: "build",
      revision,
      key: digest([actor, revision]),
      needsQuota: true,
      build: { mode: "block-forge", progress: 0 },
    });
    if (task.id !== id) rmSync(file, { force: true });
    return task;
  } catch (error) {
    if (error instanceof AdminHttpError && [400, 409, 429].includes(error.status)) {
      rmSync(file, { force: true });
    }
    throw error;
  }
}

/** 按任务的站点、版本与提交人重新装载私有请求。 */
function loadRequest(task: TaskItem) {
  const file = join(buildFiles(resolveWorkspaceRoot(), task.tenant, task.id).dir, "block-request.json");
  const request = BlockForgeRequestSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  if (blockRevision(task.tenant, request) !== task.revision) {
    throw new AdminHttpError(409, "资料或模型配置已变更");
  }
  return request;
}

/** 只允许原管理员重试同站点已终止任务。 */
export function retryBlockTask(task: TaskItem, actor: string) {
  requireTaskAdmin(actor);
  if (actor !== task.actor || !["failed", "cancelled"].includes(task.state)) {
    throw new AdminHttpError(409, "当前任务不可重试");
  }
  return queueBlock(task.tenant, actor, loadRequest(task));
}

/** 隔离渲染经声明式校验的纯数据区块，不在服务进程执行任何生成脚本。 */
async function renderBlock(
  slug: string,
  layout: BlockForgeEntry["layout"],
  id: string,
  signal: AbortSignal
) {
  if (!layout) throw new Error("缺少布局");
  const { root, paths } = directories(slug);
  const { data, locale } = boundFacts(slug, layout.binding);
  const dir = mkdtempSync(join(tmpdir(), "sf-block-"));
  try {
    const manifest = join(dir, "section.json");
    const out = join(dir, "out");
    mkdirSync(out);
    writeJson(manifest, { id, layout, page: "home", data });
    const needsImages = layoutNeedsItemImages(layout);
    for (const item of data.items) {
      if (!item.image || !needsImages) continue;
      const src = join(paths.rawMediaDir, item.image.slice(7));
      if (!existsSync(src)) throw new AdminHttpError(422, "核验图片未找到，请补齐原图");
      fileSetHash([src]);
      const dest = join(out, item.image);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(src, dest);
    }
    const script = "apps/platform/scripts/block-harness.tsx";
    const codeRoot = existsSync(join(process.cwd(), script)) ? process.cwd() : root;
    const env: NodeJS.ProcessEnv = { NODE_ENV: "production" };
    for (const key of ["PATH", "SystemRoot", "TEMP", "TMP", "TMPDIR", "USERPROFILE", "HOME"]) {
      if (process.env[key]) env[key] = process.env[key];
    }
    await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", script, manifest, join(out, "index.html"), locale],
      { cwd: codeRoot, signal, timeout: 30000, windowsHide: true, env }
    );
    return await inspectForgeExport({ dir: out, block: true, signal });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** 单轮结构化生成 ForgedNodeTree 并进入隔离双视口视觉审稿，失败时最多重试 3 轮。 */
export async function executeBlockTask(task: TaskItem, signal: AbortSignal) {
  const { tenant, actor, id, attempts, build } = task;
  if (build?.mode !== "block-forge") throw new AdminHttpError(400, "非区块任务");
  const verify = () => {
    signal.throwIfAborted();
    requireTaskAdmin(actor);
    return loadRequest(task);
  };
  const request = verify();
  const refs = references(request);
  const { local } = directories(tenant);
  const { facts, data } = boundFacts(tenant, request.binding);
  const folder = join(local, id);
  if (existsSync(join(folder, "receipt.json"))) {
    const saved = readEntry(local, id);
    if (saved.state === "pending") assertEvidence(local, saved);
    await commitBuildTask(
      tenant,
      id,
      attempts,
      saved.state === "pending" ? "deliverable" : "blocked",
      () => {
        verify();
      }
    );
    return;
  }
  const entry: BlockForgeEntry = {
    id,
    page: request.page,
    binding: request.binding,
    state: "needs-human",
    rounds: 0,
    issues: [],
  };
  const before = async (stage: string, progress: number) => {
    verify();
    if (!(await updateTask(tenant, id, attempts, { stage, build: { ...build, progress } }))) {
      throw new AdminHttpError(409, "任务已失效");
    }
    await chargeTask(tenant, id, attempts, "mastra");
    verify();
  };
  for (let round = 1; round <= 3; round++) {
    const dir = join(folder, String(round));
    const review = join(dir, "review.json");
    if (existsSync(review)) {
      const archived = layoutReceipt.parse(JSON.parse(readFileSync(review, "utf8")));
      if (
        archived.id !== id ||
        archived.rounds !== round ||
        archived.binding !== request.binding ||
        archived.page !== request.page
      ) {
        throw new AdminHttpError(409, "区块检查点与当前任务不符");
      }
      Object.assign(entry, archived);
      if (archived.state === "pending") break;
      continue;
    }
    mkdirSync(dir, { recursive: true });
    entry.rounds = round;
    if (existsSync(join(dir, "started.json"))) {
      entry.issues = ["上一轮执行中断，本轮不再重复生成"];
      continue;
    }
    await before("区块原子树生成与安全校验 " + round + "/3", (round - 1) * 2);
    writeFileSync(join(dir, "started.json"), JSON.stringify({ attempt: attempts }), { flag: "wx" });
    const specRequest = buildBlockForgeSpecRequest(request, data, entry.issues);
    const response = await runAgentTask(specRequest.prompt, signal, specRequest.jsonSchema, refs);
    entry.issues = [];
    delete entry.layout;
    delete entry.score;
    try {
      const layout = forgeSinglePassNodeTree(response.text, request.binding);
      writeFileSync(join(dir, "tree.json"), JSON.stringify(layout, null, 2));
      const inspection = await renderBlock(tenant, layout, id, signal);
      inspection.images.forEach((img, i) => writeFileSync(join(dir, i + ".jpg"), img.data));
      await before("区块双视口视觉审稿 " + round + "/3", round * 2 - 1);
      const verdict = await judgeForgeImages(
        [...refs, ...inspection.images],
        (refs.length ? "第一张为参考，后两张为双视口。" : "桌面与手机双视口。") +
          inspection.issues.join("；"),
        signal
      );
      entry.score = verdict.score;
      entry.issues = [
        ...inspection.issues,
        ...(verdict.score < 85 ? ["视觉评分不足 85", ...verdict.issues] : []),
      ].slice(0, 48);
      if (!entry.issues.length && inspection.visits === 2 && inspection.images.length === 2) {
        entry.state = "pending";
        entry.layout = layout;
      }
    } catch (err) {
      signal.throwIfAborted();
      if (err instanceof AdminHttpError) throw err;
      entry.issues = [
        err instanceof Error &&
        /^(组件|只允许|缺少允许|TSX|CSS|区块|节点|深度|禁止|链接|样式|数据绑定)/.test(err.message)
          ? err.message.slice(0, 240)
          : "未通过原子树安全校验或视觉验收，请按声明式协议重新生成并检查双端排版",
      ];
    }
    verify();
    if (!(await updateTask(tenant, id, attempts, {}))) {
      throw new AdminHttpError(409, "区块任务已停止");
    }
    writeJson(review, entry);
    if (entry.state === "pending") break;
  }
  await commitBuildTask(
    tenant,
    id,
    attempts,
    entry.state === "pending" ? "deliverable" : "blocked",
    () => {
      verify();
      const evidence_hash =
        entry.state === "pending" ? evidenceHash(join(folder, String(entry.rounds))) : undefined;
      writeJson(join(folder, "receipt.json"), layoutReceipt.parse({ ...entry, facts, evidence_hash }));
    }
  );
}
