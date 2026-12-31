/** @file 源码候选版本管理。编辑只在隔离副本执行，管理员可撤销上一次工作区内的源码调整。 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { agentRevisionSettings, getAgentStatus, type AgentImageInput } from "@siteforge/adapters/src/agent";
import { withConfiguredForge } from "./forge-providers";
import { ForgeEditRequestSchema, type ForgeEditRequest, type ForgeWorkspace, type TaskItem, type ForgeDelivery } from "@siteforge/contracts";
import { forgeCustomSite, resolveForgeAllowedFiles, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError, requireTaskAdmin, resolveWorkspaceRoot } from "./admin-auth";
import { buildFiles, digest, fileSetHash, writeJson } from "./build-files";
import { FORGE_SITE_FILES, candidateProvider, forgeBaseHash, forgeCandidate, forgeFailure, requireForgeRuntime, type ForgeSnapshot } from "./forge-build";
import { approvedForgeExport } from "./inquiry-access";
import { assertSiteSlug, withSiteJobLock } from "./site-job-lock";
import { verifyWebpBuffer } from "./site-media-pool";
import { activeBuild, chargeTask, commitBuildTask, createTask, updateTask } from "./task-store";

/** 源码目录和导出文件都必须与已验收的快照一致。 */
function checkSnapshot(slug: string, version: ForgeSnapshot) {
  const dir = join(buildFiles(resolveWorkspaceRoot(), slug, version.id).dir, "candidate/site");
  if (!version.source_hash || fileSetHash([join(dir, "src")]) !== version.source_hash ||
      fileSetHash([join(dir, "out")]) !== version.hash) throw new AdminHttpError(409, "源码或预览快照已变化");
  return dir;
}

/** 比较当次操作基准和现有文件，拒绝覆盖手工修改或其他任务的新结果。 */
export function currentVersion(slug: string, expected: string) {
  const current = forgeCandidate(slug);
  if (!current || current.id !== expected) throw new AdminHttpError(409, "源码候选已变化，请刷新");
  checkSnapshot(slug, current);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  if (fileSetHash([join(paths.siteDir, "src")]) !== current.source_hash)
    throw new AdminHttpError(409, "工作区源码已被手工修改，已停止切换");
  if (current.base_hash && forgeBaseHash(paths.siteDir, paths.dossierFile) !== current.base_hash)
    throw new AdminHttpError(409, "工程底座或企业档案已变化，请重新验收");
  return current;
}

/** 候选目录只读，复制到同卷临时目录后替换，更新指针失败时还原旧目录。 */
function switchSource(slug: string, expected: string, target: ForgeSnapshot, undo: boolean) {
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  const dir = checkSnapshot(slug, target);
  const temp = mkdtempSync(join(paths.artifactsDir, "forge-swap-"));
  const next = join(temp, "src");
  const backup = join(temp, "previous");
  const src = join(paths.siteDir, "src");
  let safeToRemove = true;
  try {
    cpSync(join(dir, "src"), next, { recursive: true });
    if (fileSetHash([next]) !== target.source_hash) throw new AdminHttpError(409, "源码副本校验失败");
    const current = currentVersion(slug, expected);
    const { previous: _older, ...previous } = current;
    renameSync(src, backup);
    safeToRemove = false;
    try {
      renameSync(next, src);
      writeJson(join(paths.artifactsDir, "forge-candidate.json"), { ...target, ...(undo ? {} : { previous }) });
      safeToRemove = true;
    } catch (error) {
      if (existsSync(src)) renameSync(src, next);
      renameSync(backup, src);
      safeToRemove = true;
      throw error;
    }
  } finally { if (safeToRemove) rmSync(temp, { recursive: true, force: true, maxRetries: 3 }); }
}

/** 查询当前候选和上次实际改动的相对源码路径。 */
export async function forgeWorkspace(slug: string): Promise<ForgeWorkspace> {
  assertSiteSlug(slug);
  const current = forgeCandidate(slug);
  if (!current) throw new AdminHttpError(404, "本站没有已验收的源码候选");
  const file = join(buildFiles(resolveWorkspaceRoot(), slug, current.id).dir, "forge-result.json");
  const result = existsSync(file) ? z.object({ changed_files: z.array(z.string().max(240)).optional() })
    .parse(JSON.parse(readFileSync(file, "utf8"))) : undefined;
  const task = process.env.SITEFORGE_DATABASE_URL ? await activeBuild(slug) : null;
  const receipt = approvedForgeExport(resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug));
  return { run_id: current.id, approved_export: receipt?.id, can_undo: Boolean(current.previous), active: task?.build?.mode === "forge-edit" ? task : null,
    provider: candidateProvider(slug, current), changed_files: result?.changed_files ?? [] };
}

/** 只授权工程下载和显式配置的回流，不将生成代码挂载到多租户后台域名。 */
export async function decideForgeDelivery(slug: string, actor: string, decision: ForgeDelivery) {
  assertSiteSlug(slug);
  requireTaskAdmin(actor);
  return withSiteJobLock(slug, "build", actor, async () => {
    const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
    const id = decision.base_run_id;
    const approved = decision.action === "approve-export";
    const prior = approvedForgeExport(paths);
    if (approved) {
      if (process.env.SITEFORGE_DATABASE_URL && await activeBuild(slug)) throw new AdminHttpError(409, "本站还有进行中的任务");
      const version = currentVersion(slug, id);
      if (!version.base_hash || (version.visual_score ?? 0) < 85 || !version.pages)
        throw new AdminHttpError(409, "源码验收记录不完整，不能导出");
    } else if (!prior || prior.id !== id) throw new AdminHttpError(409, "已批准的工程版本发生变化");
    requireTaskAdmin(actor);
    const domain = approved ? z.object({ domain: z.string().url() })
      .parse(JSON.parse(readFileSync(paths.dossierFile, "utf8"))).domain.replace(/\/$/, "") : prior!.domain;
    const receipt = { id, actor, approved, at: new Date().toISOString(), domain,
      dossier_hash: approved ? fileSetHash([paths.dossierFile]) : prior!.dossier_hash };
    writeJson(join(paths.artifactsDir, "forge-deliveries", randomUUID() + ".json"), receipt);
    writeJson(join(paths.artifactsDir, "forge-export.json"), receipt);
  });
}

/** 下载端再次验证当前已批准版本，打包时仅取已纳入验收摘要的工程文件。 */
export function approvedForgeDirectory(slug: string, id: string) {
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  if (approvedForgeExport(paths)?.id !== id || !currentVersion(slug, id).base_hash)
    throw new AdminHttpError(409, "只能下载当前已审批的源码候选");
  return paths.siteDir;
}

/** 撤销只切回上一已验收的源码版本，不修改线上部署或客户档案。 */
export async function undoForgeEdit(slug: string, actor: string, expected: string) {
  requireTaskAdmin(actor);
  return withSiteJobLock(slug, "undo", actor, async () => {
    const current = currentVersion(slug, expected);
    if (!current.previous) throw new AdminHttpError(409, "没有可撤销的改动");
    if (process.env.SITEFORGE_DATABASE_URL && await activeBuild(slug)) throw new AdminHttpError(409, "本站仍有进行中的建站任务");
    requireTaskAdmin(actor);
    switchSource(slug, expected, current.previous, true);
  });
}

/** 绑定完整输入版本，避免跨站或跨请求复用。 */
function editRevision(slug: string, input: ForgeEditRequest) {
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  return digest(["forge-edit-v2", slug, input, ...agentRevisionSettings(true),
    fileSetHash([paths.dossierFile, paths.rawMediaDir, join(paths.artifactsDir, "forge-plan.json"),
      ...FORGE_SITE_FILES.map(name => join(paths.siteDir, name))])]);
}

/** 限制可选的选区截图，只把通过格式校验的图像送入模型。 */
function referenceImages(input: ForgeEditRequest): AgentImageInput[] {
  const raw = input.element_screenshot_base64 ?? input.target_scope.optionalScreenshot;
  if (!raw) return [];
  const result = verifyWebpBuffer(raw, 400 * 1024);
  if (!result.ok) throw new AdminHttpError(400, result.error);
  return [{ data: result.buffer, ext: ".webp" }];
}

/** 改版与新建共享任务中心的互斥、权限、计量及暂停取消机制。 */
export async function queueForgeEdit(slug: string, actor: string, request: ForgeEditRequest) {
  assertSiteSlug(slug);
  requireTaskAdmin(actor);
  const input = ForgeEditRequestSchema.parse(request);
  if (!input.base_run_id) throw new AdminHttpError(400, "选区缺少基准版本");
  const current = currentVersion(slug, input.base_run_id);
  const provider = candidateProvider(slug, current);
  return withConfiguredForge(provider, () => enqueueEdit(slug, actor, input, provider));
}

/** 原站的生成引擎同时用于局部改版和后续重试。 */
async function enqueueEdit(slug: string, actor: string, input: ForgeEditRequest, provider: ForgeSnapshot["provider"]) {
  requireForgeRuntime();
  const id = randomUUID();
  const files = buildFiles(resolveWorkspaceRoot(), slug, id);
  try { resolveForgeAllowedFiles(files.source.siteDir, input.target_scope); }
  catch { throw new AdminHttpError(400, "该选区不在可修改的源码范围内"); }
  referenceImages(input);
  const revision = editRevision(slug, input);
  const file = join(files.dir, "forge-edit.json");
  writeJson(file, input);
  try {
    const task = await createTask({ id, tenant: slug, actor, kind: "build", needsQuota: true, revision,
      key: digest([actor, revision]), build: { mode: "forge-edit", provider, progress: 0 } });
    if (task.id !== id) rmSync(file, { force: true });
    return task;
  } catch (error) {
    if (error instanceof AdminHttpError && [400, 409, 429].includes(error.status)) rmSync(file, { force: true });
    throw error;
  }
}

/** 只接受数据库指定的任务编号，禁止改写旧任务的编辑参数。 */
function editInput(task: TaskItem) {
  const file = join(buildFiles(resolveWorkspaceRoot(), task.tenant, task.id).dir, "forge-edit.json");
  const input = ForgeEditRequestSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  if (!input.base_run_id || editRevision(task.tenant, input) !== task.revision)
    throw new AdminHttpError(409, "源码或改版输入已变化");
  return { ...input, base_run_id: input.base_run_id };
}

/** 手动重试只允许原管理员在原始版本未变化时提交。 */
export function retryForgeEdit(task: TaskItem, actor: string) {
  if (task.actor !== actor || !["failed", "cancelled"].includes(task.state)) throw new AdminHttpError(409, "不可重试此次改版");
  return queueForgeEdit(task.tenant, actor, editInput(task));
}

/** 复制白名单文件到临时工作区。只有编译、范围、事实和视觉验收通过后才切换源文件。 */
export async function executeForgeEdit(task: TaskItem, signal: AbortSignal) {
  const { tenant: slug, actor, id, attempts, build } = task;
  if (build?.mode !== "forge-edit") throw new AdminHttpError(400, "非源码改版任务");
  requireTaskAdmin(actor);
  requireForgeRuntime();
  return withSiteJobLock(slug, "optimize", actor, async () => {
    const input = editInput(task);
    const initial = currentVersion(slug, input.base_run_id);
    const repoRoot = resolveWorkspaceRoot();
    const files = buildFiles(repoRoot, slug, id);
    const source = files.source;
    const scratch = mkdtempSync(join(tmpdir(), "sf-edit-"));
    const work = resolveTenantWorkspacePaths(scratch, slug);
    const authorize = () => { signal.throwIfAborted(); requireTaskAdmin(actor); };
    try {
      for (const file of FORGE_SITE_FILES) {
        const path = join(source.siteDir, file);
        if (existsSync(path)) cpSync(path, join(work.siteDir, file), { recursive: true });
      }
      for (const [from, to] of [[source.dossierFile, work.dossierFile], [source.rawMediaDir, work.rawMediaDir],
        [join(source.artifactsDir, "forge-plan.json"), join(work.artifactsDir, "forge-plan.json")]]) {
        if (existsSync(from)) cpSync(from, to, { recursive: true });
      }
      const result = await forgeCustomSite({
        workspaceRoot: scratch, sharedDepsRoot: repoRoot, skillsRoot: repoRoot, targetSlug: slug, candidateRunId: id, signal, editInstruction: input.instruction,
        targetScope: input.target_scope, allowPageScope: input.allow_page_scope, visualReferenceImages: referenceImages(input),
        vision: true,
        onStage: async (stage, progress) => {
          authorize();
          if (!await updateTask(slug, id, attempts, { stage, build: { ...build, progress } }))
            throw new AdminHttpError(409, "改版任务已停止");
        },
        beforeModel: async () => {
          authorize();
          await chargeTask(slug, id, attempts, "mastra");
          authorize();
        },
      });
      authorize();
      const passed = result.buildPassed && result.gate.ok && (result.inspections?.at(-1)?.verdict?.score ?? 0) >= 85;
      writeJson(join(files.dir, "forge-result.json"), { run_id: id, passed, provider: getAgentStatus().provider, changed_files: result.changedFiles,
          response_time_checked: true, recovered_calls: result.recoveredCalls, duration_ms: result.durationMs,
          blockers: result.gate.blockers, inspections: result.inspections });
      if (!passed) throw new AdminHttpError(422, forgeFailure(result) + "。已保留原版本");
      if (!result.changedFiles?.length) throw new AdminHttpError(422, "改版没有产生有效的源码变更");
      const candidate = join(files.dir, "candidate/site");
      const sourceHash = fileSetHash([join(work.siteDir, "src")]);
      const hash = fileSetHash([result.outDir]);
      if (!existsSync(candidate)) cpSync(join(result.outDir, ".."), candidate, { recursive: true });
      const evidence = join(result.outDir, "../../forge-qa");
      if (existsSync(evidence)) cpSync(evidence, join(files.dir, "forge-qa"), { recursive: true });
      await commitBuildTask(slug, id, attempts, "deliverable", () => {
        authorize();
        editInput(task);
        const last = result.inspections?.at(-1);
        switchSource(slug, initial.id, { id, locale: initial.locale, hash, source_hash: sourceHash,
          provider: build.provider, origin_id: initial.origin_id ?? initial.id, input_hash: initial.input_hash,
          evidence_hash: fileSetHash([join(files.dir, "forge-qa")]),
          pages: last?.pages, visual_score: last?.verdict?.score, base_hash: initial.base_hash }, false);
      });
    } finally { rmSync(scratch, { recursive: true, force: true, maxRetries: 3 }); }
  });
}
