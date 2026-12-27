/** 复用站点任务库的提交、尝试号、阶段计量和取消机制。Redis 不接收客户原件、口令或模型输入。 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  CreateSiteFromDossierInputSchema, CreateSiteFromMaterialsInputSchema, ForgeProviderSchema, SiteBuildRunSchema,
  type BuildSubmit, type CreateSiteFromDossierInput, type CreateSiteFromMaterialsInput, type TaskItem,
} from "@siteforge/contracts";
import { agentRevisionSettings, getAgentStatus } from "@siteforge/adapters/src/agent";
import { AdminHttpError, requireTaskAdmin, resolveWorkspaceRoot } from "./admin-auth";
import { activeBuild, chargeTask, commitBuildTask, createTask, getTask, updateTask } from "./task-store";
import { buildFiles, digest, fileSetHash, sourceRevision, writeJson } from "./build-files";
import type { BuildControl } from "./build-journal";
import { createAndProvisionSite, createSiteFromMaterials } from "./admin-service";
import { rebuildSiteFromProfile } from "./site-profile";
import { assertSiteSlug, readSiteJobLock } from "./site-job-lock";
import { inspectMaterialUpload, inspectQueuedUpload } from "./material-uploads";
import { createForgeCandidate, forgeCandidate, requireForgeRuntime } from "./forge-build";
import { loadForgeSource } from "./forge-checkpoint";
import { withConfiguredForge } from "./forge-providers";

type Creation = CreateSiteFromDossierInput | CreateSiteFromMaterialsInput;

/** 版本包含来源与规划引擎；中途换模型不得续用旧检查点。 */
function revision(source: string, creation?: Creation, upload?: string) {
  const media = upload ? fileSetHash(["files", "media", "meta.json"].map(name => join(upload, name))) : null;
  const forge = creation && "materials" in creation && creation.build_track === "forge";
  return digest(["build-v3", source, creation, media, ...agentRevisionSettings(forge)]);
}

/** 同一站点只有一个未结束的建站任务。重复投递使用客户端请求号复用，不阻止人工新建版本。 */
export async function enqueueBuild(slug: string, actor: string, input: BuildSubmit = {}, creation?: Creation, retry?: TaskItem) {
  requireTaskAdmin(actor);
  const provider = creation && "materials" in creation ? creation.forge_provider : undefined;
  if (provider && (!creation || !("materials" in creation) || creation.build_track !== "forge"))
    throw new AdminHttpError(400, "只有源码定制任务可以指定本机 CLI");
  return withConfiguredForge(provider ?? retry?.build?.provider, () => enqueueSelectedBuild(slug, actor, input, creation, retry));
}

/** 将引擎、模型版本与资料副本绑定到同一条任务，执行器不再依赖提交后的全局配置。 */
async function enqueueSelectedBuild(slug: string, actor: string, input: BuildSubmit, creation?: Creation, retry?: TaskItem) {
  const isForge = creation && "materials" in creation && creation.build_track === "forge";
  if (isForge) requireForgeRuntime();
  if (!process.env.SITEFORGE_REDIS_URL) throw new AdminHttpError(503, "未配置建站队列");
  const root = resolveWorkspaceRoot();
  const id = randomUUID();
  const files = buildFiles(root, slug, id);
  let upload: string | undefined;
  if (creation) {
    if (creation.slug !== slug || existsSync(files.source.dossierFile) ||
        (isForge && [files.source.siteDir, files.source.rawDir, join(files.source.artifactsDir, "forge-candidate.json")].some(path => existsSync(path))))
      throw new AdminHttpError(409, "站点已存在，请换用新的站点标识");
    if ("upload_id" in creation && creation.upload_id) {
      if (retry && (retry.actor !== actor || retry.tenant !== slug)) throw new AdminHttpError(403, "仅资料提交人可以重试");
      upload = retry ? inspectQueuedUpload(buildFiles(root, slug, retry.id).upload, actor).dir
        : inspectMaterialUpload(creation.upload_id, actor).dir;
    }
  } else {
    assertSiteSlug(slug);
    if (forgeCandidate(slug)) throw new AdminHttpError(409, "源码站请从源码设计台提交改版，不能以模板重建");
  }
  const source = sourceRevision(files.source);
  const rev = revision(source, creation, upload);
  const current = await activeBuild(slug);
  if (current) {
    if (current.revision === rev && current.build?.from === input.from &&
        current.build?.parent === input.parent && current.actor === actor) return current;
    throw new AdminHttpError(409, "本站已有建站任务，请先处理当前任务");
  }
  if (readSiteJobLock(slug).busy) throw new AdminHttpError(409, "本站正在执行其他任务");
  if (input.parent) {
    const prior = buildFiles(root, slug, input.parent);
    const file = existsSync(prior.result) ? prior.result : prior.journal;
    if (!existsSync(file) || JSON.parse(readFileSync(file, "utf8")).input_hash !== source)
      throw new AdminHttpError(409, "检查点不存在或企业资料已变更，请完整重建");
  }
  // 重试时仅承接同一创建者和同一输入版本的已签名源码，外部请求不能指定源码路径。
  const resume = isForge && retry?.state === "failed" && retry.build?.mode === "forge" &&
    retry.actor === actor && retry.tenant === slug && retry.revision === rev && loadForgeSource(retry) ? retry.id : undefined;
  const request = join(files.dir, "request.json");
  const discard = () => {
    rmSync(request, { force: true });
    if (upload) rmSync(files.upload, { recursive: true, force: true });
  };
  try {
    if (creation) writeJson(request, creation);
    if (upload) {
      cpSync(upload, files.upload, { recursive: true, force: false, errorOnExist: true });
      inspectQueuedUpload(files.upload, actor);
      if (rev !== revision(source, creation, files.upload)) throw new AdminHttpError(409, "资料副本校验失败");
    }
    const submitted = await createTask({
      id, tenant: slug, actor, kind: "build", revision: rev,
      needsQuota: Boolean(creation?.reference_url || getAgentStatus().configured),
      key: digest([actor, input.request_id ?? id, input.from, input.parent]),
      build: { mode: isForge ? "forge" : creation ? "create" : "replan",
        provider: isForge ? ForgeProviderSchema.parse(getAgentStatus().provider) : undefined,
        parent: resume ?? input.parent, from: input.from, progress: 0 },
    });
    if (creation && submitted.id !== id) discard();
    return submitted;
  } catch (error) {
    // 只有明确被拒绝时才清理，提交结果不确定时保留请求供已入库的任务读取。
    if (creation && error instanceof AdminHttpError && [400, 409, 429].includes(error.status))
      discard();
    throw error;
  }
}

/** 只从本站的服务端目录恢复经契约校验的建站请求。 */
function creationFor(task: TaskItem) {
  if (task.build?.mode !== "create" && task.build?.mode !== "forge") return;
  const dir = buildFiles(resolveWorkspaceRoot(), task.tenant, task.id).dir;
  const body = JSON.parse(readFileSync(join(dir, "request.json"), "utf8"));
  const input = body.materials ? CreateSiteFromMaterialsInputSchema.parse(body) : CreateSiteFromDossierInputSchema.parse(body);
  if (input.slug !== task.tenant) throw new AdminHttpError(409, "站点不匹配");
  return input;
}

/** 人工重试新建独立任务，前一次失败记录和计量保持原样。 */
export async function retryBuild(task: TaskItem, actor: string) {
  requireTaskAdmin(actor);
  return withConfiguredForge(task.build?.provider, () => retrySelectedBuild(task, actor));
}

/** 在原始引擎的配置作用域内核对版本和恢复条件。 */
async function retrySelectedBuild(task: TaskItem, actor: string) {
  if (task.build?.mode === "forge-edit") return (await import("./forge-revisions")).retryForgeEdit(task, actor);
  if (task.build?.mode === "block-forge") return (await import("./block-forge")).retryBlockTask(task, actor);
  if (!task.build || !["failed", "cancelled"].includes(task.state)) throw new AdminHttpError(409, "当前任务不可重试");
  const files = buildFiles(resolveWorkspaceRoot(), task.tenant, task.id);
  const creation = creationFor(task);
  const upload = creation && "upload_id" in creation && creation.upload_id ? files.upload : undefined;
  if (revision(sourceRevision(files.source), creation, upload) !== task.revision)
    throw new AdminHttpError(409, "输入或模型配置已变更，请重新建站");
  return enqueueBuild(task.tenant, actor, existsSync(files.journal) ? { parent: task.id } : {}, creation, task);
}

/** 每一步在授权与有效租约内执行；成功落盘后进程异常时只补登记，不重发模型请求。 */
export async function executeBuildTask(task: TaskItem, signal: AbortSignal) {
  return withConfiguredForge(task.build?.provider, () => executeSelectedBuild(task, signal));
}

/** 通过任务上下文向生成、验收与返工的所有异步步骤传递同一引擎。 */
async function executeSelectedBuild(task: TaskItem, signal: AbortSignal) {
  if (task.build?.mode === "block-forge") return (await import("./block-forge")).executeBlockTask(task, signal);
  const { tenant, actor, id, attempts, build } = task;
  if (!build) throw new AdminHttpError(400, "缺少建站任务");
  const files = buildFiles(resolveWorkspaceRoot(), tenant, id);
  const authorize = () => { signal.throwIfAborted(); requireTaskAdmin(actor); };
  authorize();
  if (build.mode === "forge" || build.mode === "forge-edit") {
    const saved = forgeCandidate(tenant, id);
    if (saved && saved.source_hash && fileSetHash([join(files.source.siteDir, "src")]) === saved.source_hash) {
      await commitBuildTask(tenant, id, attempts, "deliverable", authorize);
      return;
    }
    if (build.mode === "forge-edit") return (await import("./forge-revisions")).executeForgeEdit(task, signal);
  }
  if (existsSync(files.result)) {
    const run = SiteBuildRunSchema.parse(JSON.parse(readFileSync(files.result, "utf8")));
    if (run.slug !== tenant || run.run_id !== id) throw new AdminHttpError(409, "任务结果不匹配");
    await commitBuildTask(tenant, id, attempts, run.outcome, authorize);
    return;
  }
  const creation = creationFor(task);
  const uploadSnapshot = creation && "upload_id" in creation && creation.upload_id ? files.upload : undefined;
  const check = () => {
    authorize();
    if (revision(sourceRevision(files.source), creation, uploadSnapshot) !== task.revision)
      throw new AdminHttpError(409, "建站资料或模型配置已变更");
  };
  check();
  const control: BuildControl = {
    id, actor, parent: build.parent, from: build.from, signal, uploadSnapshot,
    progress: async (stage, progress) => {
      authorize();
      if (!await updateTask(tenant, id, attempts, { stage, build: { ...build, progress } }))
        throw new AdminHttpError(409, "建站任务已停止");
    },
    beforeModel: async () => {
      check();
      await chargeTask(tenant, id, attempts, "mastra");
      authorize();
    },
    commit: async (work, outcome) => {
      await commitBuildTask(tenant, id, attempts, outcome, () => { check(); work(); });
    },
  };
  if (creation) {
    if (build.mode === "forge") {
      if (!("materials" in creation) || creation.build_track !== "forge") throw new AdminHttpError(409, "源码任务资料不匹配");
      const previous = build.parent ? await getTask(tenant, build.parent) : undefined;
      if (build.parent && (!previous || previous.build?.mode !== "forge" || previous.state !== "failed" ||
          previous.actor !== actor || previous.revision !== task.revision)) {
        throw new AdminHttpError(409, "源码检查点与当前任务不匹配");
      }
      // 暂停恢复或租约重新领取时，优先使用本任务已签名的新进度，避免重复执行已计量的模型调用。
      const saved = attempts > 1 ? loadForgeSource(task) : undefined;
      const source = saved ?? (previous ? loadForgeSource(previous) : undefined);
      if (previous && !source) throw new AdminHttpError(409, "源码检查点不可用，请重新发起完整建站");
      await createForgeCandidate(creation, task, control, source);
      return;
    }
    const access = { actor, signal, authorize };
    if ("materials" in creation) await createSiteFromMaterials(creation, access, actor, control);
    else await createAndProvisionSite(creation, access, control);
  } else await rebuildSiteFromProfile(tenant, actor, control);
}

/** 创建阶段还没有站点档案，管理员可凭准确的站点与任务编号读取其进度。 */
export async function readBuildTask(slug: string, id: string) {
  const task = await getTask(slug, id);
  if (!task?.build) throw new AdminHttpError(404, "建站任务不存在");
  return task;
}
