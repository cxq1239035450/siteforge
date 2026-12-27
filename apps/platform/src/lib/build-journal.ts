import { randomUUID } from "node:crypto";
import { cpSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BuildRoleStepSchema, SiteBuildRunSchema, type BuildHistoryItem, type BuildRoleId, type BuildRoleStep, type EnterpriseDossier, type SiteBuildRun } from "@siteforge/contracts";
import { AdminHttpError } from "./admin-auth";
import { buildFiles, candidateRevision, digest, fileSetHash, prepareCandidate, sourceRevision, writeJson } from "./build-files";
import { getAgentStatus } from "@siteforge/adapters/src/agent";

export interface BuildControl {
  id?: string;
  parent?: string;
  from?: BuildRoleId;
  actor?: string;
  /** 仅由执行器指定的私有资料副本，禁止从 HTTP 请求体传入。 */
  uploadSnapshot?: string;
  signal?: AbortSignal;
  /** 异步任务回传进度时验证租约、账号权限和输入版本。 */
  progress?: (stage: string, completed: number) => Promise<void>;
  beforeModel?: () => Promise<void>;
  /** 只允许当前尝试完成归档；暂停或取消必须先于提交生效。 */
  commit?: (work: () => void, outcome: SiteBuildRun["outcome"]) => Promise<void>;
}

export interface BuildJournalData extends BuildHistoryItem {
  slug: string;
  input_hash: string;
  model_hash: string;
  mode: SiteBuildRun["mode"];
  steps: BuildRoleStep[];
  actor?: string;
}

/** 素材阶段核对实拍媒体。锻造阶段会添加或重绘 SVG，故在锻造阶段再核对全部文件。 */
function mediaRevision(dir: string, index: number, stages: { media: number; forge: number }) {
  if (index === stages.forge) return fileSetHash([dir]);
  if (index !== stages.media) return undefined;
  return fileSetHash(readdirSync(dir).filter(name => !/\.svg$/i.test(name)).sort().map(name => join(dir, name)));
}

/** 每次建站在第一步前分配编号。检查点只允许同租户、同输入和相同流程的受信任前缀。 */
export class BuildJournal {
  readonly files;
  readonly data: BuildJournalData;
  readonly steps: BuildRoleStep[] = [];
  readonly input: string;
  readonly control: BuildControl;
  readonly root: string;
  private readonly resumeFrom;
  private readonly prefix: number;
  private readonly parentInput?: string;
  /** 素材与锻造阶段的检查点序号（从 1 开始），用于媒体校验与模型阶段判定。 */
  private readonly stages: { media: number; forge: number };
  private readonly total: number;

  constructor(request: {
    workspaceRoot: string; slug: string; mode: SiteBuildRun["mode"]; dossier: EnterpriseDossier;
    control?: BuildControl;
  }, roles: ReadonlyArray<{ role: BuildRoleId }>) {
    const { workspaceRoot, slug, dossier, mode } = request;
    if (slug !== dossier.tenantId) throw new AdminHttpError(409, "站点与档案不一致");
    this.root = workspaceRoot;
    this.control = request.control ?? {};
    const { id = randomUUID(), parent, from, actor } = this.control;
    this.files = buildFiles(workspaceRoot, slug, id);
    this.input = sourceRevision(this.files.source);
    const { provider, engine } = getAgentStatus();
    const model = digest([provider, engine, process.env.CODEX_CLI_MODEL, process.env.CODEX_CLI_REASONING]);
    const prior = existsSync(this.files.journal)
      ? JSON.parse(readFileSync(this.files.journal, "utf8")) as BuildJournalData : undefined;
    if (prior && (prior.input_hash !== this.input || prior.slug !== slug || prior.mode !== mode || prior.model_hash !== model))
      throw new AdminHttpError(409, "建站资料已变化，请重新提交");
    this.resumeFrom = parent ? buildFiles(workspaceRoot, slug, parent) : undefined;
    this.prefix = from ? roles.findIndex(item => item.role === from) : roles.length;
    this.total = roles.length;
    const mediaIdx = roles.findIndex(
      (item) => item.role === "media-art-director-agent" || item.role === "media-curator-agent"
    );
    this.stages = {
      media: mediaIdx + 1,
      forge: roles.findIndex(item => item.role === "ui-forge-agent") + 1,
    };
    if (this.prefix < 0 || (from && !parent)) throw new AdminHttpError(409, "重跑需要有效的历史编号和职责");
    if (this.resumeFrom) {
      const ref = this.resumeFrom;
      const source = existsSync(ref.result) ? SiteBuildRunSchema.parse(JSON.parse(readFileSync(ref.result, "utf8")))
        : existsSync(ref.journal) ? JSON.parse(readFileSync(ref.journal, "utf8")) as BuildJournalData : null;
      if (!source || source.slug !== slug || source.input_hash !== this.input || parent === id ||
          source.run_id !== parent || (source.mode !== mode && this.prefix > 0 && !from))
        throw new AdminHttpError(409, "检查点缺失或资料已更新，请完整重建");
      const priorRoles = (source.steps as BuildRoleStep[]).filter(s => s.round === 0).map(s => s.role);
      if (this.prefix > 0 && roles.slice(0, Math.min(this.prefix, priorRoles.length)).some((item, i) => priorRoles[i] !== item.role))
        throw new AdminHttpError(409, "历史版本来自旧建站流程，不能续跑，请完整重建");
      // 新站首次开通时，队列输入尚无工作区。只在封存的首版与当前档案一致时映射到创建前的检查点。
      if ("candidate_hash" in source && (source.mode === "create" || source.mode === "optimize")) {
        const previous = JSON.parse(readFileSync(ref.journal, "utf8")) as BuildJournalData;
        if (previous.slug !== slug || previous.run_id !== parent || !previous.input_hash)
          throw new AdminHttpError(409, "历史建站档案不匹配");
        this.parentInput = previous.input_hash;
      }
      if (this.prefix >= this.stages.media && "candidate_hash" in source && candidateRevision(ref.candidate) !== source.candidate_hash)
        throw new AdminHttpError(409, "历史候选已变化，不能复用素材和检查点");
    }
    this.data = { slug, run_id: id, mode, input_hash: this.input, model_hash: model, parent, actor,
      started_at: prior?.started_at ?? new Date().toISOString(), state: "running", steps: this.steps, completed: 0 };
  }

  /** 首次创建运行目录。恢复时保留候选的私有文件和已完成阶段。 */
  start() {
    if (existsSync(this.files.result)) throw new AdminHttpError(409, "该运行已完成，不能覆盖");
    const fresh = !existsSync(this.files.journal);
    writeJson(this.files.journal, this.data);
    if (fresh || !existsSync(this.files.checkpoint(1))) prepareCandidate(this.files.source, this.files.candidate);
    if (this.resumeFrom && this.prefix >= this.stages.media && !existsSync(this.files.checkpoint(this.stages.media)) && existsSync(this.resumeFrom.candidate.rawMediaDir)) {
      cpSync(this.resumeFrom.candidate.rawMediaDir, this.files.candidate.rawMediaDir, { recursive: true });
    }
  }

  /** 异常只保留阶段与原因类别，不写原始上游内容。 */
  fail(error: unknown) {
    if (existsSync(this.files.result)) return;
    this.data.state = this.control.signal?.aborted ? "cancelled" :
      error instanceof AdminHttpError && error.status === 409 ? "stale" : "failed";
    this.data.error = (this.data.step ?? "准备建站") + " 未完成，请校验输入和执行记录";
    writeJson(this.files.journal, this.data);
  }

  /** 每次进入或离开一个阶段前确认当前执行权。 */
  async progress(label: string) {
    this.control.signal?.throwIfAborted();
    this.data.step = label;
    this.data.completed = this.steps.filter(s => s.round === 0 && s.status !== "failed").length;
    await this.control.progress?.(label, this.data.completed);
    this.control.signal?.throwIfAborted();
    writeJson(this.files.journal, this.data);
  }

  /** 优先本次尝试，其次显式指定的历史前缀。损坏的检查点不允许成为后续输入。 */
  restore<T>(index: number, role: BuildRoleId) {
    const local = this.files.checkpoint(index);
    const prior = index <= this.prefix ? this.resumeFrom?.checkpoint(index) : undefined;
    const file = existsSync(local) ? local : prior;
    if (!file || !existsSync(file)) {
      if (this.control.from && index <= this.prefix) throw new AdminHttpError(409, "前置职责缺少检查点，不能跳过");
      return;
    }
    const entry = JSON.parse(readFileSync(file, "utf8")) as { payload: T; step: BuildRoleStep; hash: string; slug: string;
      input_hash: string; model_hash: string; media_hash?: string; previous?: string };
    const step = BuildRoleStepSchema.parse(entry.step);
    if (step.role !== role || step.status === "failed" || step.round !== 0 || entry.slug !== this.data.slug ||
        entry.input_hash !== (file === local ? this.input : this.parentInput ?? this.input) || entry.previous !== this.steps.at(-1)?.digest ||
        (index > this.stages.media && entry.model_hash !== this.data.model_hash) ||
        entry.media_hash !== mediaRevision(this.files.candidate.rawMediaDir, index, this.stages) ||
        digest(entry.payload) !== entry.hash || step.digest !== entry.hash)
      throw new AdminHttpError(409, "检查点校验失败，请重新建站");
    if (file !== local) writeJson(local, { ...entry, input_hash: this.input });
    this.steps.push({ ...step, reused: true, duration_ms: 0, started_at: new Date().toISOString() });
    return entry.payload;
  }

  /** 检查点位于服务端，公开步骤只有摘要哈希和有限的标量信息。 */
  record(step: BuildRoleStep, payload: unknown) {
    const hash = digest(payload);
    const parsed = BuildRoleStepSchema.parse({ ...step, digest: hash });
    if (!step.round) {
      const index = this.steps.length + 1;
      writeJson(this.files.checkpoint(index), {
        slug: this.data.slug, step: parsed, hash, payload, input_hash: this.input, model_hash: this.data.model_hash,
        previous: this.steps.at(-1)?.digest,
        media_hash: mediaRevision(this.files.candidate.rawMediaDir, index, this.stages),
      });
    }
    this.steps.push(parsed);
  }

  /** 同一版本的运行结果只写一次，后续实测结果独立保存。 */
  finish(run: SiteBuildRun) {
    writeJson(this.files.result, run);
    this.data.state = run.outcome;
    this.data.completed = this.total;
    this.data.score = run.quality.total_score;
    writeJson(this.files.journal, this.data);
  }
}
