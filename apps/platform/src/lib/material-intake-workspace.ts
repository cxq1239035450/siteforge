/**
 * @file 异步建站资料预处理与可读目录工作区引擎
 * @description 支持 ~200 MB 资料包流式直传落盘、FD 随机读取解压、全格式转译为保留原目录结构的 readable/ 可读文件树、
 * 扫描件 PDF 视觉大模型直读，在「可读目录树预览」阶段暂停等待管理员确认勾选目录后，再由 Agent 按目录读取生成建站草稿。
 */
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  cpSync,
  createWriteStream,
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
import { mkdir, readFile } from "node:fs/promises";
import { basename, dirname, extname, join, posix } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { agentSupportsImages, getAgentStatus } from "@siteforge/adapters/src/agent";
import type {
  CreateMaterialIntakeInput,
  MaterialFileReport,
  MaterialIntakeDetail,
  MaterialIntakeEvent,
  MaterialIntakeJob,
  MaterialIntakePreviewPayload,
  MaterialIntakeStage,
  MaterialIntakeTreeNode,
  MaterialIntakeVerificationSummary,
  MaterialSkippedFile,
} from "@siteforge/contracts";
import { parseStructuredMaterial } from "@siteforge/ingestor";
import { AdminHttpError, requireTaskAdmin, resolveWorkspaceRoot } from "./admin-auth";
import { markTextLines } from "./material-extract";
import {
  runAgenticMaterialIngestion,
  type AgenticDocumentInput,
  type AgenticMediaCandidateRef,
  type AgenticPageRenderRef,
  type AgenticSheetSummary,
} from "./agentic-ingestion";
import {
  buildTabularGroundTruthFromCsv,
  verifyAgenticIngestionOutput,
  type CandidateImageBindingInput,
  type TabularSheetGroundTruth,
  type VerificationFactConflict,
  type VerificationGateReport,
  type VerificationManifestCandidate,
  type VerificationSourceDocument,
  type VerifiedImageBinding,
} from "./ingestion-verification-gate";
import {
  classifyMaterialFileKind,
  finalizeReadableWorkspaceIndex,
  isSystemArchiveEntry,
  normalizeSingleMaterialFile,
  resolveInsideRoot,
  sanitizeArchiveRelativePath,
  type NormalizedFileRecord,
} from "./material-normalizer";
import {
  UNPACK_MANIFEST_FILENAME,
  buildUnpackedWorkspaceManifest,
  readUnpackedWorkspaceManifest,
  writeUnpackedWorkspaceManifest,
} from "./material-unpacker";
import {
  INTAKE_ACCEPTED_EXTENSIONS,
  INTAKE_BATCH_BYTES,
  INTAKE_BATCH_MIB,
  INTAKE_EXTRACTED_BUDGET_BYTES,
  INTAKE_EXTRACTED_BUDGET_MIB,
  INTAKE_MAX_ARCHIVE_ENTRIES,
  INTAKE_MAX_NORMALIZED_FILES,
  INTAKE_SINGLE_DOC_BYTES,
  INTAKE_SINGLE_DOC_MIB,
  materialIntakeUploadSizeError,
} from "./material-upload-limits";
import {
  MATERIAL_UPLOAD_TTL_MS,
  sanitizeMaterialFileName,
  sha256Hex,
  stageMaterialUploadFromPaths,
} from "./material-uploads";
import {
  ZipFormatError,
  listZipEntriesFromFile,
  streamZipEntryToFile,
} from "./zip-archive";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_PREVIEW_CHARS = 120_000;
const MAX_CSV_PREVIEW_ROWS = 60;
const MAX_STAGED_MEDIA_COUNT = 220;

/** 持久化至资料工作区根目录的 Layer 3 确定性核验报告文件名。 */
export const VERIFICATION_REPORT_FILENAME = "verification-report.json";

/** 落盘留存的完整 Agentic 摄入核验追溯报告（不含原始文档长正文与敏感凭据）。 */
export interface PersistedIntakeVerificationReport {
  version: 1;
  intakeId: string;
  verifiedAt: string;
  passed: boolean;
  mode: "agentic" | "deterministic-fallback";
  engine: string;
  summary: VerificationGateReport["summary"];
  verifiedImageBindings: Array<VerifiedImageBinding & { stagedMediaName?: string }>;
  rejectedBindings: VerificationGateReport["rejectedBindings"];
  rejectedFacts: VerificationGateReport["rejectedFacts"];
  droppedSkus: VerificationGateReport["droppedSkus"];
  recoveredSkus: VerificationGateReport["recoveredSkus"];
  conflicts: VerificationGateReport["conflicts"];
  hygieneFindings: VerificationGateReport["hygieneFindings"];
  tabularReconciliation: VerificationGateReport["tabularReconciliation"];
  warnings: VerificationGateReport["warnings"];
  telemetry: {
    chunksProcessed: number;
    visualBindingsAttempted: number;
    deterministicBindingsCount: number;
    truncated: boolean;
    droppedSectionsCount: number;
  };
}
const GENERIC_FOLDER_NAMES = new Set([
  "资料",
  "建站资料",
  "公司资料",
  "企业资料",
  "产品",
  "产品资料",
  "产品中心",
  "画册",
  "产品画册",
  "目录",
  "文档",
  "products",
  "catalog",
  "catalogs",
  "materials",
  "docs",
  "files",
]);

interface UploadedInputEntry {
  slot: number;
  originalName: string;
  diskName: string;
  bytes: number;
}

interface InputsManifest {
  totalBytes: number;
  manualTextBytes: number;
  files: UploadedInputEntry[];
}

interface StoredWorkspaceRecords {
  records: NormalizedFileRecord[];
  skipped: Array<{ relPath: string; sizeBytes: number; reason: string }>;
}

interface GlobalIntakeRuntime {
  controllers: Map<string, AbortController>;
  tasks: Map<string, Promise<void>>;
}

/** 跨热更新保持后台任务取消句柄与运行 Promise。 */
function getRuntime(): GlobalIntakeRuntime {
  const g = globalThis as unknown as { __siteforgeIntakeRuntime?: GlobalIntakeRuntime };
  if (!g.__siteforgeIntakeRuntime) {
    g.__siteforgeIntakeRuntime = {
      controllers: new Map(),
      tasks: new Map(),
    };
  }
  return g.__siteforgeIntakeRuntime;
}

/** 异步资料工作区存储根目录（已在 .gitignore 排除）。 */
function intakesRoot(): string {
  return join(resolveWorkspaceRoot(), "apps", "platform", "data", "material-intakes");
}

/** 定位单个工作区目录。 */
function intakeDirOf(intakeId: string): string {
  if (!UUID_RE.test(intakeId)) {
    throw new AdminHttpError(400, "资料导入任务编号格式无效");
  }
  return join(intakesRoot(), intakeId.toLowerCase());
}

/** 原子写入 JSON 文件，防止并发轮询读到半截内容。 */
function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmp = `${filePath}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  renameSync(tmp, filePath);
}

/** 读取任务元数据，损坏或不存在时返回 null。 */
function readJobOrNull(dir: string): MaterialIntakeJob | null {
  try {
    const file = join(dir, "job.json");
    if (!existsSync(file)) return null;
    const job = JSON.parse(readFileSync(file, "utf8")) as MaterialIntakeJob;
    if (!job || typeof job.intake_id !== "string" || typeof job.actor !== "string") return null;
    return job;
  } catch {
    return null;
  }
}

/** 判断工作区是否已过 24 小时有效期。 */
function isJobExpired(job: MaterialIntakeJob, now = Date.now()): boolean {
  const exp = Date.parse(job.expires_at);
  return !Number.isFinite(exp) || exp <= now;
}

/** 清理过期或元数据损坏的资料预处理工作区。 */
export function pruneExpiredMaterialIntakes(): number {
  const root = intakesRoot();
  if (!existsSync(root)) return 0;
  const runtime = getRuntime();
  let removed = 0;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !UUID_RE.test(entry.name)) continue;
    if (runtime.tasks.has(entry.name)) continue;
    const dir = join(root, entry.name);
    const job = readJobOrNull(dir);
    if (!job || isJobExpired(job)) {
      rmSync(dir, { recursive: true, force: true });
      removed += 1;
    }
  }
  return removed;
}

/** 读取并校验指定管理员名下的工作区任务。 */
function requireOwnedJob(intakeId: string, actor: string): { dir: string; job: MaterialIntakeJob } {
  const dir = intakeDirOf(intakeId);
  const job = readJobOrNull(dir);
  if (!job || job.actor !== actor) {
    throw new AdminHttpError(404, "资料预处理任务不存在或无权访问");
  }
  if (isJobExpired(job)) {
    rmSync(dir, { recursive: true, force: true });
    throw new AdminHttpError(410, "资料预处理工作区已过 24 小时有效期，请重新导入");
  }
  return { dir, job };
}

/** 读取事件日志流，支持按起始序号增量拉取。 */
function readEvents(dir: string, afterSeq = 0): MaterialIntakeEvent[] {
  const file = join(dir, "events.jsonl");
  if (!existsSync(file)) return [];
  try {
    const raw = readFileSync(file, "utf8");
    const out: MaterialIntakeEvent[] = [];
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as MaterialIntakeEvent;
        if (parsed.seq > afterSeq) out.push(parsed);
      } catch {
        // 忽略单行损坏记录
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** 追加一条实时事件日志。 */
function appendEvent(
  dir: string,
  event: Omit<MaterialIntakeEvent, "seq" | "at">,
): MaterialIntakeEvent {
  const current = readEvents(dir, 0);
  const seq = (current.at(-1)?.seq ?? 0) + 1;
  const full: MaterialIntakeEvent = {
    seq,
    at: new Date().toISOString(),
    ...event,
  };
  appendFileSync(join(dir, "events.jsonl"), JSON.stringify(full) + "\n", "utf8");
  return full;
}

/** 更新任务状态机并持久化。 */
function saveJob(dir: string, job: MaterialIntakeJob): MaterialIntakeJob {
  const next: MaterialIntakeJob = {
    ...job,
    updated_at: new Date().toISOString(),
  };
  writeJsonAtomic(join(dir, "job.json"), next);
  return next;
}

/** 读取上传输入清单。 */
function readInputsManifest(dir: string): InputsManifest {
  const file = join(dir, "inputs-manifest.json");
  if (!existsSync(file)) return { totalBytes: 0, manualTextBytes: 0, files: [] };
  try {
    return JSON.parse(readFileSync(file, "utf8")) as InputsManifest;
  } catch {
    return { totalBytes: 0, manualTextBytes: 0, files: [] };
  }
}

/** 读取目录树 JSON。 */
function readTree(dir: string): MaterialIntakeTreeNode[] {
  const file = join(dir, "tree.json");
  if (!existsSync(file)) return [];
  try {
    return JSON.parse(readFileSync(file, "utf8")) as MaterialIntakeTreeNode[];
  } catch {
    return [];
  }
}

/** 读取内部转译记录清单。 */
function readStoredRecords(dir: string): StoredWorkspaceRecords {
  const file = join(dir, "records.json");
  if (!existsSync(file)) return { records: [], skipped: [] };
  try {
    return JSON.parse(readFileSync(file, "utf8")) as StoredWorkspaceRecords;
  } catch {
    return { records: [], skipped: [] };
  }
}

/** 列出当前管理员最近的资料导入与可读目录任务，供全局悬浮任务坞与向导恢复进度。 */
export function listMaterialIntakes(actor: string): MaterialIntakeJob[] {
  pruneExpiredMaterialIntakes();
  const root = intakesRoot();
  if (!existsSync(root)) return [];
  const jobs: MaterialIntakeJob[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !UUID_RE.test(entry.name)) continue;
    const job = readJobOrNull(join(root, entry.name));
    if (job && job.actor === actor && !isJobExpired(job)) {
      jobs.push(job);
    }
  }
  return jobs
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 12);
}

/** 创建新的异步资料预处理会话，支持后续流式上传大体积 ZIP 或多文件。 */
export function createMaterialIntakeSession(
  actor: string,
  input: CreateMaterialIntakeInput,
): MaterialIntakeJob {
  pruneExpiredMaterialIntakes();
  const manualText = input.manual_text?.trim() ?? "";
  const manualBytes = manualText ? Buffer.byteLength(manualText, "utf8") : 0;

  if (!input.files.length && !manualBytes) {
    throw new AdminHttpError(400, "请选择要导入的资料包/文件或粘贴资料文本");
  }
  for (const f of input.files) {
    const lower = f.name.trim().toLowerCase();
    if (!INTAKE_ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      throw new AdminHttpError(
        400,
        `不支持「${f.name}」的格式，支持 ${INTAKE_ACCEPTED_EXTENSIONS.join(" ")}`
      );
    }
  }
  const sizeErr = materialIntakeUploadSizeError(input.files, manualBytes);
  if (sizeErr) throw new AdminHttpError(413, sizeErr);

  const intakeId = randomUUID();
  const dir = intakeDirOf(intakeId);
  mkdirSync(join(dir, "inputs"), { recursive: true });
  mkdirSync(join(dir, "extracted"), { recursive: true });
  mkdirSync(join(dir, "readable"), { recursive: true });

  const manifest: InputsManifest = {
    totalBytes: manualBytes,
    manualTextBytes: manualBytes,
    files: [],
  };
  if (manualText) {
    writeFileSync(join(dir, "inputs", "manual-input.md"), manualText, "utf8");
  }
  writeJsonAtomic(join(dir, "inputs-manifest.json"), manifest);

  const now = new Date();
  const agent = getAgentStatus();
  const defaultTitle =
    input.title?.trim() ||
    (input.files.length === 1
      ? basename(input.files[0].name)
      : input.files.length > 1
        ? `${basename(input.files[0].name)} 等 ${input.files.length} 个文件`
        : "手动粘贴建站资料");

  const job: MaterialIntakeJob = {
    intake_id: intakeId,
    actor,
    title: defaultTitle.slice(0, 140),
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
    expires_at: new Date(now.getTime() + MATERIAL_UPLOAD_TTL_MS).toISOString(),
    stage: "uploading",
    progress: {
      uploaded_files: 0,
      expected_files: input.files.length,
      total_files: 0,
      processed_files: 0,
      ready_files: 0,
      skipped_files: 0,
      failed_files: 0,
      extracted_images: 0,
      scanned_pages_total: 0,
      scanned_pages_recognized: 0,
      percent: input.files.length === 0 ? 100 : 0,
    },
    ai: {
      configured: agent.configured,
      engine: agent.engine,
      vision_supported: agentSupportsImages(),
    },
  };
  saveJob(dir, job);
  appendEvent(dir, {
    stage: "uploading",
    level: "info",
    message: `已创建资料工作区「${job.title}」，准备接收文件流...`,
  });
  return job;
}

/**
 * 以原始二进制流方式将单个文件（如 ~200 MB .zip）直接落盘，
 * 全程避免 `req.formData()` 将整包缓冲进 V8 堆内存。
 */
export async function receiveStreamedIntakeFile(params: {
  intakeId: string;
  actor: string;
  fileName: string;
  bodyStream: ReadableStream<Uint8Array> | null;
  declaredBytes?: number;
}): Promise<MaterialIntakeJob> {
  const { intakeId, actor, fileName, bodyStream, declaredBytes } = params;
  const { dir, job } = requireOwnedJob(intakeId, actor);
  if (job.stage !== "uploading") {
    throw new AdminHttpError(409, "当前任务已进入处理阶段，不能继续追加上传文件");
  }
  if (!bodyStream) {
    throw new AdminHttpError(400, "上传请求体为空");
  }

  const rawBase = basename(fileName.replace(/\\/g, "/")).trim() || "资料包.zip";
  const lower = rawBase.toLowerCase();
  if (!INTAKE_ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    throw new AdminHttpError(
      400,
      `不支持的文件类型「${rawBase}」，请上传 ${INTAKE_ACCEPTED_EXTENSIONS.join(" ")}`
    );
  }
  const isZip = lower.endsWith(".zip");
  const singleCap = isZip ? INTAKE_BATCH_BYTES : INTAKE_SINGLE_DOC_BYTES;
  if (declaredBytes !== undefined && Number.isFinite(declaredBytes) && declaredBytes > singleCap) {
    throw new AdminHttpError(
      413,
      isZip
        ? `压缩包超过 ${INTAKE_BATCH_MIB} MiB 上限`
        : `单文件超过 ${INTAKE_SINGLE_DOC_MIB} MiB 上限`
    );
  }

  const manifest = readInputsManifest(dir);
  if (manifest.files.length >= 30) {
    throw new AdminHttpError(400, "单次任务最多上传 30 个顶层文件");
  }
  const slot = manifest.files.length + 1;
  const usedNames = new Set(manifest.files.map((f) => f.diskName.toLowerCase()));
  const safeBase = sanitizeMaterialFileName(rawBase, usedNames);
  const diskName = `${String(slot).padStart(2, "0")}-${safeBase}`;
  const destPath = join(dir, "inputs", diskName);

  let received = 0;
  const remainingBatch = INTAKE_BATCH_BYTES - manifest.totalBytes;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      received += chunk.length;
      if (received > singleCap) {
        cb(
          new AdminHttpError(
            413,
            isZip
              ? `压缩包超过 ${INTAKE_BATCH_MIB} MiB 上限`
              : `文件「${rawBase}」超过 ${INTAKE_SINGLE_DOC_MIB} MiB 单文件上限`
          )
        );
        return;
      }
      if (received > remainingBatch) {
        cb(new AdminHttpError(413, `整批资料超过 ${INTAKE_BATCH_MIB} MiB 总量上限`));
        return;
      }
      cb(null, chunk);
    },
  });

  try {
    const nodeStream = Readable.fromWeb(bodyStream as unknown as WebReadableStream);
    await pipeline(nodeStream, limiter, createWriteStream(destPath));
  } catch (error) {
    try {
      if (existsSync(destPath)) unlinkSync(destPath);
    } catch {
      // ignore cleanup error
    }
    if (error instanceof AdminHttpError) throw error;
    throw new AdminHttpError(400, "文件流传输中断或失败，请重试");
  }

  const latestManifest = readInputsManifest(dir);
  latestManifest.files.push({
    slot,
    originalName: rawBase,
    diskName,
    bytes: received,
  });
  latestManifest.totalBytes += received;
  writeJsonAtomic(join(dir, "inputs-manifest.json"), latestManifest);

  const freshJob = requireOwnedJob(intakeId, actor).job;
  const uploadedCount = latestManifest.files.length;
  const expected = Math.max(freshJob.progress.expected_files, uploadedCount);
  freshJob.progress.uploaded_files = uploadedCount;
  freshJob.progress.expected_files = expected;
  freshJob.progress.percent = Math.min(100, Math.round((uploadedCount / Math.max(1, expected)) * 100));
  const saved = saveJob(dir, freshJob);

  const mibLabel = (received / (1024 * 1024)).toFixed(received >= 1024 * 1024 ? 1 : 2);
  appendEvent(dir, {
    stage: "uploading",
    level: "success",
    file: rawBase,
    message: `文件《${rawBase}》（${mibLabel} MiB）已流式写入工作区磁盘`,
  });
  return saved;
}

/** 获取工作区完整状态、可读目录树与增量事件流。 */
export function getMaterialIntakeDetail(
  intakeId: string,
  actor: string,
  afterSeq = 0,
): MaterialIntakeDetail {
  const { dir, job } = requireOwnedJob(intakeId, actor);
  const indexFile = join(dir, "INDEX.md");
  return {
    job,
    tree: readTree(dir),
    events: readEvents(dir, afterSeq),
    ...(existsSync(indexFile)
      ? { index_preview: readFileSync(indexFile, "utf8").slice(0, MAX_PREVIEW_CHARS) }
      : {}),
  };
}

/** 等待指定工作区的当前后台任务完成（供单元测试与同步诊断使用）。 */
export async function waitForMaterialIntakeIdle(intakeId: string): Promise<void> {
  const task = getRuntime().tasks.get(intakeId.toLowerCase());
  if (task) await task;
}

/** 取消正在运行的后台预处理或 Agent 抽取任务。 */
export function cancelMaterialIntake(intakeId: string, actor: string): MaterialIntakeDetail {
  const id = intakeId.toLowerCase();
  const { dir, job } = requireOwnedJob(id, actor);
  const runtime = getRuntime();
  runtime.controllers.get(id)?.abort();
  runtime.controllers.delete(id);

  if (job.stage !== "ready_for_review" && job.stage !== "draft_ready" && job.stage !== "cancelled") {
    job.stage = "cancelled";
    saveJob(dir, job);
    appendEvent(dir, {
      stage: "cancelled",
      level: "warning",
      message: "管理员已取消当前资料处理任务",
    });
  }
  return getMaterialIntakeDetail(id, actor);
}

/** 启动后台解压与全格式标准化流水线，立即返回任务状态而不阻塞前端请求。 */
export function startMaterialIntakeNormalization(
  intakeId: string,
  actor: string,
): MaterialIntakeDetail {
  const id = intakeId.toLowerCase();
  const { dir, job } = requireOwnedJob(id, actor);
  if (job.stage === "scanning" || job.stage === "normalizing" || job.stage === "vision_ocr") {
    return getMaterialIntakeDetail(id, actor);
  }
  if (job.stage !== "uploading" && job.stage !== "failed") {
    return getMaterialIntakeDetail(id, actor);
  }

  const manifest = readInputsManifest(dir);
  const hasManual = existsSync(join(dir, "inputs", "manual-input.md"));
  if (!manifest.files.length && !hasManual) {
    throw new AdminHttpError(400, "尚未上传任何资料文件或粘贴文本");
  }

  const agent = getAgentStatus();
  job.ai = {
    configured: agent.configured,
    engine: agent.engine,
    vision_supported: agentSupportsImages(),
  };
  job.stage = "scanning";
  job.error = undefined;
  job.progress = {
    ...job.progress,
    processed_files: 0,
    ready_files: 0,
    skipped_files: 0,
    failed_files: 0,
    extracted_images: 0,
    scanned_pages_total: 0,
    scanned_pages_recognized: 0,
    percent: 3,
    current_file: undefined,
  };
  saveJob(dir, job);
  appendEvent(dir, {
    stage: "scanning",
    level: "info",
    message: "已启动后台非阻塞预处理：正在扫描目录树与解压有效文件...",
  });

  const runtime = getRuntime();
  const controller = new AbortController();
  runtime.controllers.set(id, controller);
  const promise = executeNormalizationPipeline(id, controller.signal)
    .catch(() => undefined)
    .finally(() => {
      runtime.controllers.delete(id);
      runtime.tasks.delete(id);
    });
  runtime.tasks.set(id, promise);

  return getMaterialIntakeDetail(id, actor);
}

/** 后台执行 Stage 1（FD 随机读取流式解压）与 Stage 2（全格式可读转译 + 扫描件 LLM 直读），完成后停在 ready_for_review。 */
async function executeNormalizationPipeline(
  intakeId: string,
  signal: AbortSignal,
): Promise<void> {
  const dir = intakeDirOf(intakeId);
  let job = readJobOrNull(dir);
  if (!job) return;

  try {
    requireTaskAdmin(job.actor);
    const manifest = readInputsManifest(dir);
    const extractedRoot = join(dir, "extracted");
    const readableRoot = join(dir, "readable");
    await mkdir(extractedRoot, { recursive: true });
    await mkdir(readableRoot, { recursive: true });

    interface QueuedSourceFile {
      relPath: string;
      diskPath: string;
      sizeBytes: number;
    }

    const queued: QueuedSourceFile[] = [];
    const skipped: Array<{ relPath: string; sizeBytes: number; reason: string }> = [];
    const usedRelPaths = new Set<string>();
    let extractedBudgetUsed = 0;

    const allocateUniqueRel = (preferredRel: string): string => {
      let candidate = preferredRel;
      let counter = 2;
      while (usedRelPaths.has(candidate.toLowerCase())) {
        const ext = posix.extname(preferredRel);
        const dirPart = posix.dirname(preferredRel);
        const stem = posix.basename(preferredRel, ext);
        const nextBase = `${stem}-${counter}${ext}`;
        candidate = dirPart === "." ? nextBase : `${dirPart}/${nextBase}`;
        counter += 1;
      }
      usedRelPaths.add(candidate.toLowerCase());
      return candidate;
    };

    // 1. 扫描并流式解压每个输入文件
    for (const uploaded of manifest.files) {
      signal.throwIfAborted();
      const inputPath = join(dir, "inputs", uploaded.diskName);
      if (!existsSync(inputPath)) continue;

      if (uploaded.originalName.toLowerCase().endsWith(".zip")) {
        appendEvent(dir, {
          stage: "scanning",
          level: "info",
          file: uploaded.originalName,
          message: `正在按文件句柄随机读取压缩包《${uploaded.originalName}》中央目录...`,
        });

        let entries;
        try {
          entries = await listZipEntriesFromFile(inputPath, INTAKE_MAX_ARCHIVE_ENTRIES);
        } catch (err) {
          const reason = err instanceof ZipFormatError ? err.message : "压缩包损坏或格式不支持";
          throw new Error(`压缩包《${uploaded.originalName}》${reason}`);
        }

        const validEntries = entries
          .filter((e) => !e.isDirectory && !isSystemArchiveEntry(e.path))
          .sort((a, b) => {
            // 文档与表格优先于纯图片排入处理配额，避免几百张产品图挤掉后置联系方式或画册 PDF
            const aIsImg = classifyMaterialFileKind(a.path) === "image" ? 1 : 0;
            const bIsImg = classifyMaterialFileKind(b.path) === "image" ? 1 : 0;
            if (aIsImg !== bIsImg) return aIsImg - bIsImg;
            return a.path.localeCompare(b.path, "zh-CN", { numeric: true });
          });

        appendEvent(dir, {
          stage: "scanning",
          level: "info",
          file: uploaded.originalName,
          message: `《${uploaded.originalName}》发现 ${validEntries.length} 个业务文件（已自动忽略系统隐藏与临时锁文件）`,
        });

        // 若同一任务上传了多个 ZIP，用压缩包名作外层目录避免冲突；单 ZIP 直接保留其内部原始目录层级
        const zipPrefix =
          manifest.files.filter((f) => f.originalName.toLowerCase().endsWith(".zip")).length > 1
            ? sanitizeArchiveRelativePath(basename(uploaded.originalName, extname(uploaded.originalName)))
            : null;

        for (const entry of validEntries) {
          signal.throwIfAborted();
          const rawEntryRel = zipPrefix ? `${zipPrefix}/${entry.path}` : entry.path;
          const safeRel = sanitizeArchiveRelativePath(rawEntryRel);
          if (!safeRel) {
            skipped.push({
              relPath: entry.path,
              sizeBytes: entry.uncompressedSize,
              reason: "路径包含非法越界片段，已拦截",
            });
            continue;
          }

          const ext = extname(safeRel).toLowerCase();
          if (ext === ".zip" || ext === ".rar" || ext === ".7z") {
            skipped.push({
              relPath: safeRel,
              sizeBytes: entry.uncompressedSize,
              reason: "不递归解压嵌套压缩包，请直接放入文件夹后打包",
            });
            continue;
          }
          if (entry.encrypted) {
            skipped.push({
              relPath: safeRel,
              sizeBytes: entry.uncompressedSize,
              reason: "压缩条目已加密，请移除密码",
            });
            continue;
          }
          if (classifyMaterialFileKind(safeRel) === "other") {
            skipped.push({
              relPath: safeRel,
              sizeBytes: entry.uncompressedSize,
              reason: `暂不转译 ${ext || "无扩展名"} 类型文件`,
            });
            continue;
          }
          if (entry.uncompressedSize > INTAKE_SINGLE_DOC_BYTES) {
            skipped.push({
              relPath: safeRel,
              sizeBytes: entry.uncompressedSize,
              reason: `解压后超过 ${INTAKE_SINGLE_DOC_MIB} MiB 单文件上限`,
            });
            continue;
          }
          if (queued.length >= INTAKE_MAX_NORMALIZED_FILES) {
            skipped.push({
              relPath: safeRel,
              sizeBytes: entry.uncompressedSize,
              reason: `超出单次 ${INTAKE_MAX_NORMALIZED_FILES} 个有效文件处理上限`,
            });
            continue;
          }
          if (extractedBudgetUsed + entry.uncompressedSize > INTAKE_EXTRACTED_BUDGET_BYTES) {
            skipped.push({
              relPath: safeRel,
              sizeBytes: entry.uncompressedSize,
              reason: `超出单次 ${INTAKE_EXTRACTED_BUDGET_MIB} MiB 解压总容量预算`,
            });
            continue;
          }

          const uniqueRel = allocateUniqueRel(safeRel);
          const extractedAbs = resolveInsideRoot(extractedRoot, uniqueRel);
          await mkdir(dirname(extractedAbs), { recursive: true });
          try {
            const res = await streamZipEntryToFile(
              inputPath,
              entry,
              extractedAbs,
              INTAKE_SINGLE_DOC_BYTES,
              signal,
            );
            extractedBudgetUsed += res.bytes;
            queued.push({
              relPath: uniqueRel,
              diskPath: extractedAbs,
              sizeBytes: res.bytes,
            });
          } catch (err) {
            if (signal.aborted) throw err;
            skipped.push({
              relPath: uniqueRel,
              sizeBytes: entry.uncompressedSize,
              reason: err instanceof ZipFormatError ? err.message : "流式解压失败",
            });
          }
        }
      } else {
        const safeRel = allocateUniqueRel(
          sanitizeArchiveRelativePath(uploaded.originalName) ?? "uploaded-material.txt"
        );
        queued.push({
          relPath: safeRel,
          diskPath: inputPath,
          sizeBytes: uploaded.bytes,
        });
      }
    }

    const manualPath = join(dir, "inputs", "manual-input.md");
    if (existsSync(manualPath)) {
      const sz = statSync(manualPath).size;
      if (sz > 0) {
        queued.push({
          relPath: allocateUniqueRel("手动补充资料.md"),
          diskPath: manualPath,
          sizeBytes: sz,
        });
      }
    }

    if (!queued.length) {
      const sample = skipped
        .slice(0, 3)
        .map((s) => `${s.relPath}（${s.reason}）`)
        .join("；");
      throw new Error(
        skipped.length
          ? `未找到可转译的有效资料文件，已跳过 ${skipped.length} 项：${sample}`
          : "压缩包为空或未包含可识别文件"
      );
    }

    // 2. 逐个文件标准化转译为 readable/ 下的可直接读取文件（含扫描件 PDF 视觉大模型直读）
    job = readJobOrNull(dir);
    if (!job) return;
    job.stage = "normalizing";
    job.progress.total_files = queued.length;
    job.progress.skipped_files = skipped.length;
    job.progress.percent = 12;
    job = saveJob(dir, job);

    appendEvent(dir, {
      stage: "normalizing",
      level: "info",
      message: `流式解压完成（共 ${queued.length} 个待转译文件），开始构建可直接读取的文件目录树...`,
    });

    const records: NormalizedFileRecord[] = [];
    const docImageOcrBudget = { used: 0 };
    const hasDocumentFiles = queued.some((q) => {
      const k = classifyMaterialFileKind(q.relPath);
      return k !== "image" && k !== "other";
    });

    for (const [idx, item] of queued.entries()) {
      signal.throwIfAborted();
      // 让出一次事件循环，保障同进程后台管理 API 毫秒级响应
      await new Promise<void>((r) => setImmediate(r));

      const currentJob = readJobOrNull(dir);
      if (!currentJob || currentJob.stage === "cancelled") return;
      currentJob.stage = "normalizing";
      currentJob.progress.current_file = item.relPath;
      currentJob.progress.percent = Math.min(
        94,
        12 + Math.round((idx / Math.max(1, queued.length)) * 80)
      );
      saveJob(dir, currentJob);

      appendEvent(dir, {
        stage: "normalizing",
        level: "info",
        file: item.relPath,
        message: `[${idx + 1}/${queued.length}] 正在转译 ${item.relPath}...`,
      });

      const rec = await normalizeSingleMaterialFile({
        relPath: item.relPath,
        sourceFilePath: item.diskPath,
        sizeBytes: item.sizeBytes,
        readableRoot,
        docImageOcrBudget,
        hasDocumentFiles,
        signal,
        onProgress: (ev) => {
          const live = readJobOrNull(dir);
          if (!live || live.stage === "cancelled") return;
          if (ev.stage === "vision_ocr") live.stage = "vision_ocr";
          if (ev.extractedImagesDelta) {
            live.progress.extracted_images += ev.extractedImagesDelta;
          }
          if (ev.scannedPagesDelta) {
            live.progress.scanned_pages_recognized += ev.scannedPagesDelta;
          }
          saveJob(dir, live);
          appendEvent(dir, {
            stage: ev.stage,
            level: ev.level ?? "info",
            file: ev.file ?? item.relPath,
            message: ev.message,
          });
        },
      });

      records.push(rec);

      const afterFile = readJobOrNull(dir);
      if (!afterFile || afterFile.stage === "cancelled") return;
      afterFile.progress.processed_files = idx + 1;
      if (rec.status === "ready" || rec.status === "vision_ocr") {
        afterFile.progress.ready_files += 1;
      } else if (rec.status === "skipped") {
        afterFile.progress.skipped_files += 1;
      } else if (rec.status === "failed") {
        afterFile.progress.failed_files += 1;
      }
      if (rec.scannedPages) {
        afterFile.progress.scanned_pages_total += rec.scannedPages;
      }
      afterFile.progress.percent = Math.min(
        96,
        12 + Math.round(((idx + 1) / Math.max(1, queued.length)) * 82)
      );
      saveJob(dir, afterFile);

      if (rec.status === "failed") {
        appendEvent(dir, {
          stage: "normalizing",
          level: "warning",
          file: item.relPath,
          message: `《${item.relPath}》转译未成功：${rec.message ?? "文件异常"}`,
        });
      }
    }

    // 3. 生成图片目录 _gallery.md、tree.json、总索引 INDEX.md 与 Layer 1 拆包清单 _unpack-manifest.json，并停在“可读目录树预览”阶段等待用户确认
    signal.throwIfAborted();
    writeJsonAtomic(join(dir, "records.json"), { records, skipped } satisfies StoredWorkspaceRecords);

    const { unpackManifest } = await finalizeReadableWorkspaceIndex({
      title: job.title,
      intakeRoot: dir,
      readableRoot,
      records,
      skipped,
    });
    if (!existsSync(join(dir, UNPACK_MANIFEST_FILENAME))) {
      await writeUnpackedWorkspaceManifest(dir, unpackManifest);
    }

    const finalJob = readJobOrNull(dir);
    if (!finalJob || finalJob.stage === "cancelled") return;
    finalJob.stage = "ready_for_review";
    finalJob.index_markdown_path = "INDEX.md";
    finalJob.progress.current_file = undefined;
    finalJob.progress.percent = 100;
    saveJob(dir, finalJob);

    appendEvent(dir, {
      stage: "ready_for_review",
      level: "success",
      message: `可读目录树与无损拆包清单构建完成（${finalJob.progress.ready_files} 个可读文件，提取 ${finalJob.progress.extracted_images} 张图片，白名单候选图 ${unpackManifest.stats.totalCandidates} 张${
        finalJob.progress.scanned_pages_recognized
          ? `，大模型直读 ${finalJob.progress.scanned_pages_recognized} 页扫描件`
          : ""
      }）。请预览目录并点击确认开始建站。`,
    });
  } catch (error) {
    const latest = readJobOrNull(dir);
    if (!latest) return;
    if (signal.aborted || latest.stage === "cancelled") {
      latest.stage = "cancelled";
      latest.progress.current_file = undefined;
      saveJob(dir, latest);
      return;
    }
    const reason = error instanceof Error ? error.message : "资料标准化过程中发生异常";
    latest.stage = "failed";
    latest.error = reason;
    latest.progress.current_file = undefined;
    saveJob(dir, latest);
    appendEvent(dir, {
      stage: "failed",
      level: "error",
      message: `预处理中止：${reason}`,
    });
  }
}

/** 简单解析 CSV 文本用于右侧表格预览面板。 */
function parseCsvForPreview(csvText: string): {
  headers: string[];
  rows: string[][];
  total_rows: number;
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return { headers: [], rows: [], total_rows: 0 };

  const splitCsvLine = (line: string): string[] => {
    const cols: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        cols.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    return cols;
  };

  const parsed = lines.slice(0, MAX_CSV_PREVIEW_ROWS + 1).map(splitCsvLine);
  return {
    headers: parsed[0] ?? [],
    rows: parsed.slice(1),
    total_rows: Math.max(0, lines.length - 1),
  };
}

/** 读取可读目录树中单个文件或目录的转译文本、表格数据与提取图片清单，供预览器即时展示。 */
export function readMaterialIntakePreview(
  intakeId: string,
  actor: string,
  targetPath: string,
): MaterialIntakePreviewPayload {
  const { dir } = requireOwnedJob(intakeId, actor);
  const readableRoot = join(dir, "readable");
  const normalizedTarget = targetPath.trim().replace(/^\/+/, "");

  if (!normalizedTarget || normalizedTarget === "INDEX.md") {
    const indexFile = join(dir, "INDEX.md");
    const raw = existsSync(indexFile) ? readFileSync(indexFile, "utf8") : "（总目录索引尚未生成）";
    return {
      rel_path: "INDEX.md",
      kind: "index",
      readable_path: "INDEX.md",
      content: raw.slice(0, MAX_PREVIEW_CHARS),
      truncated: raw.length > MAX_PREVIEW_CHARS,
      media: [],
    };
  }

  const { records } = readStoredRecords(dir);
  const hit = records.find((r) => r.relPath === normalizedTarget);

  // 若点击的是文件夹节点，尝试展示该目录下的 _gallery.md 或汇总子文件清单
  if (!hit) {
    const safeDir = sanitizeArchiveRelativePath(normalizedTarget);
    if (!safeDir) throw new AdminHttpError(400, "预览路径无效");
    const galleryInside = `${safeDir}/_gallery.md`;
    let galleryAbs = "";
    try {
      galleryAbs = resolveInsideRoot(readableRoot, galleryInside);
    } catch {
      throw new AdminHttpError(400, "预览路径越界");
    }
    const dirChildren = records.filter((r) => r.relPath.startsWith(`${safeDir}/`));
    const dirMedia = dirChildren
      .flatMap((r) => r.media)
      .slice(0, 36)
      .map((m) => ({
        ...m,
        media_path: m.rel_path.replace(/^readable\//, ""),
      }));
    const content = existsSync(galleryAbs)
      ? readFileSync(galleryAbs, "utf8")
      : [
          `# 目录：${safeDir}`,
          "",
          `包含 ${dirChildren.length} 个已处理文件：`,
          ...dirChildren.map(
            (c) => `- \`${c.relPath}\`（${c.summaryLine ?? c.message ?? c.kind}）`
          ),
        ].join("\n");
    return {
      rel_path: safeDir,
      kind: "directory",
      ...(existsSync(galleryAbs) ? { readable_path: `readable/${galleryInside}` } : {}),
      content,
      media: dirMedia,
    };
  }

  let content: string | undefined;
  let truncated = false;
  if (hit.readablePath) {
    const inside = hit.readablePath.replace(/^readable\//, "");
    const abs = resolveInsideRoot(readableRoot, inside);
    if (existsSync(abs)) {
      const raw = readFileSync(abs, "utf8");
      content = raw.slice(0, MAX_PREVIEW_CHARS);
      truncated = raw.length > MAX_PREVIEW_CHARS;
    }
  }

  const csvPreviews: NonNullable<MaterialIntakePreviewPayload["csv_previews"]> = [];
  if (hit.csvPaths?.length) {
    for (const csvRel of hit.csvPaths.slice(0, 8)) {
      const inside = csvRel.replace(/^readable\//, "");
      const abs = resolveInsideRoot(readableRoot, inside);
      if (!existsSync(abs)) continue;
      const parsedCsv = parseCsvForPreview(readFileSync(abs, "utf8"));
      csvPreviews.push({
        name: posix.basename(inside),
        ...parsedCsv,
      });
    }
  }

  const media = hit.media.map((m) => ({
    ...m,
    media_path: m.rel_path.replace(/^readable\//, ""),
  }));

  return {
    rel_path: hit.relPath,
    kind: hit.kind,
    ...(hit.readablePath ? { readable_path: hit.readablePath } : {}),
    ...(content !== undefined ? { content, truncated } : {}),
    ...(csvPreviews.length ? { csv_previews: csvPreviews } : {}),
    media,
  };
}

/** 安全读取工作区 readable/ 目录下的提取图片字节流，严格校验管理员归属与路径边界。 */
export function readMaterialIntakeMediaAsset(
  intakeId: string,
  actor: string,
  mediaInsideReadable: string,
): { buffer: Buffer; contentType: string } {
  const { dir } = requireOwnedJob(intakeId, actor);
  const readableRoot = join(dir, "readable");
  const cleanRel = sanitizeArchiveRelativePath(mediaInsideReadable);
  if (!cleanRel) throw new AdminHttpError(400, "图片路径无效");
  const ext = extname(cleanRel).toLowerCase();
  const mime =
    ext === ".png"
      ? "image/png"
      : ext === ".webp"
        ? "image/webp"
        : ext === ".jpg" || ext === ".jpeg"
          ? "image/jpeg"
          : "";
  if (!mime) throw new AdminHttpError(400, "仅允许预览转换提取的光栅图片");
  let abs = "";
  try {
    abs = resolveInsideRoot(readableRoot, cleanRel);
  } catch {
    throw new AdminHttpError(400, "图片路径越界");
  }
  if (!existsSync(abs)) throw new AdminHttpError(404, "预览图片不存在");
  return { buffer: readFileSync(abs), contentType: mime };
}

/** 从文件所在目录层级推断候选产品分类名称（支持 01_足球_Soccer 双语命名拆解，过滤顶层泛化目录名）。 */
function inferFolderCategoryHint(relPath: string): string | null {
  const dirPart = posix.dirname(relPath);
  if (!dirPart || dirPart === ".") return null;
  const segments = dirPart
    .split("/")
    .map((s) =>
      s
        .replace(/^\d+[-_.\s]*/, "")
        .replace(/([\p{Script=Han}])_+([A-Za-z])/gu, "$1 / $2")
        .replace(/_+/g, " ")
        .trim()
    )
    .filter((s) => {
      if (s.length < 2) return false;
      const plain = s.split("/")[0]?.trim().toLowerCase() ?? "";
      return !GENERIC_FOLDER_NAMES.has(s.toLowerCase()) && !GENERIC_FOLDER_NAMES.has(plain);
    });
  return segments.at(-1) ?? null;
}

/**
 * 管理员在「可读目录树预览」中勾选确认目录后触发 Stage 3：
 * 后台按确认的 readable/ 可读文件与目录语义由 Agent 提取结构化建站草稿并打包 upload_id。
 */
export function confirmMaterialIntakeSelection(
  intakeId: string,
  actor: string,
  selectedPaths: string[],
): MaterialIntakeDetail {
  const id = intakeId.toLowerCase();
  const { dir, job } = requireOwnedJob(id, actor);
  if (job.stage === "extracting_draft") {
    return getMaterialIntakeDetail(id, actor);
  }
  if (job.stage !== "ready_for_review" && job.stage !== "draft_ready") {
    throw new AdminHttpError(409, "请等待可读目录树转译完成后再确认目录");
  }

  const normalizedSelected = selectedPaths
    .map((p) => p.trim().replace(/^\/+/, ""))
    .filter(Boolean);
  if (!normalizedSelected.length) {
    throw new AdminHttpError(400, "请至少勾选一个可读文件或目录用于建站");
  }

  const { records } = readStoredRecords(dir);
  const matched = records.filter(
    (rec) =>
      (rec.status === "ready" || rec.status === "vision_ocr") &&
      normalizedSelected.some(
        (sel) => rec.relPath === sel || rec.relPath.startsWith(`${sel}/`)
      )
  );
  const matchedDocs = matched.filter((rec) => Boolean(rec.readablePath));
  if (!matchedDocs.length) {
    throw new AdminHttpError(
      400,
      "所勾选的目录中不包含可读文档或表格（仅勾选纯照片无法提取公司与产品文字事实），请一并勾选介绍/参数文档"
    );
  }

  job.stage = "extracting_draft";
  job.selected_paths = normalizedSelected;
  job.error = undefined;
  job.progress.current_file = matchedDocs[0]?.relPath;
  job.progress.percent = 8;
  saveJob(dir, job);

  appendEvent(dir, {
    stage: "extracting_draft",
    level: "info",
    message: `已确认 ${matched.length} 项资料（含 ${matchedDocs.length} 份可读文档/表格），Agent 开始按目录树提取建站事实草稿...`,
  });

  const runtime = getRuntime();
  const controller = new AbortController();
  runtime.controllers.set(id, controller);
  const promise = executeConfirmedDraftExtraction(id, matched, controller.signal)
    .catch(() => undefined)
    .finally(() => {
      runtime.controllers.delete(id);
      runtime.tasks.delete(id);
    });
  runtime.tasks.set(id, promise);

  return getMaterialIntakeDetail(id, actor);
}

/** 后台按 Layer 1（拆包清单）→ Layer 2（多模态 Agent 抽取与视觉绑定）→ Layer 3（确定性核验门禁）流水线提取并验证建站草稿。 */
async function executeConfirmedDraftExtraction(
  intakeId: string,
  confirmedRecords: NormalizedFileRecord[],
  signal: AbortSignal,
): Promise<void> {
  const dir = intakeDirOf(intakeId);
  const readableRoot = join(dir, "readable");
  const job = readJobOrNull(dir);
  if (!job) return;

  try {
    requireTaskAdmin(job.actor);
    const { records: allRecords, skipped: archiveSkipped } = readStoredRecords(dir);
    const agent = getAgentStatus();
    const usedDocNames = new Set<string>();
    const usedMediaNames = new Set<string>();

    // 读取或重建 Layer 1 确定性拆包清单，并严格按管理员勾选的 confirmedRecords 裁剪作用域
    let unpackManifest = await readUnpackedWorkspaceManifest(dir);
    if (!unpackManifest) {
      unpackManifest = buildUnpackedWorkspaceManifest({
        title: job.title,
        records: allRecords,
      });
      await writeUnpackedWorkspaceManifest(dir, unpackManifest);
    }

    const confirmedRelSet = new Set(confirmedRecords.map((r) => r.relPath));
    const scopedCandidates = unpackManifest.candidates.filter((c) =>
      confirmedRelSet.has(c.sourceFile),
    );
    const scopedPageRenders = unpackManifest.pageRenders.filter((p) =>
      confirmedRelSet.has(p.sourceFile),
    );
    const scopedTabularSheets = unpackManifest.tabularRowCounts.filter((s) =>
      confirmedRelSet.has(s.sourceFile),
    );

    const docsToStage: Array<{ name: string; sourcePath: string; rec: NormalizedFileRecord }> = [];
    for (const rec of confirmedRecords) {
      if (!rec.readablePath) continue;
      // 保留原文件（如 PDF/DOCX）供下游 build-gates 校对页面图片坐标；Excel/PPT/识图图片同步暂存可读 Markdown/CSV
      const readableAbs = resolveInsideRoot(
        readableRoot,
        rec.readablePath.replace(/^readable\//, ""),
      );
      const preferOriginal =
        (rec.kind === "pdf" ||
          rec.kind === "docx" ||
          rec.kind === "markdown" ||
          rec.kind === "text" ||
          rec.kind === "csv" ||
          rec.kind === "json") &&
        rec.sourceFilePath &&
        existsSync(rec.sourceFilePath);

      const sourcePath = preferOriginal ? rec.sourceFilePath! : readableAbs;
      const desiredName = preferOriginal ? rec.name : `${rec.name}.md`;
      const stagedName = sanitizeMaterialFileName(desiredName, usedDocNames);
      docsToStage.push({ name: stagedName, sourcePath, rec });
    }

    const agenticDocuments: AgenticDocumentInput[] = [];
    const agenticSheetSummaries: AgenticSheetSummary[] = [];
    const sourceDocuments: VerificationSourceDocument[] = [];
    const tabularGroundTruth: TabularSheetGroundTruth[] = [];
    const reportByOrigin = new Map<string, MaterialFileReport>();

    for (const [idx, item] of docsToStage.entries()) {
      signal.throwIfAborted();
      await new Promise<void>((r) => setImmediate(r));

      const live = readJobOrNull(dir);
      if (!live || live.stage === "cancelled") return;
      live.progress.current_file = item.rec.relPath;
      live.progress.percent = Math.min(
        45,
        10 + Math.round((idx / Math.max(1, docsToStage.length)) * 32),
      );
      saveJob(dir, live);

      appendEvent(dir, {
        stage: "extracting_draft",
        level: "info",
        file: item.rec.relPath,
        message: `[${idx + 1}/${docsToStage.length}] 正在装载可读文件 ${item.rec.readablePath}...`,
      });

      const readableAbs = resolveInsideRoot(
        readableRoot,
        item.rec.readablePath!.replace(/^readable\//, ""),
      );
      const readableText = await readFile(readableAbs, "utf8");
      const sha = sha256Hex(await readFile(item.sourcePath));

      const isBlankReadable =
        !readableText.trim() ||
        (readableText.includes("（本页无可用文字层）") &&
          readableText
            .replace(/\[\[p\d+\]\]|（本页无可用文字层）|!\[[^\]]*\]\([^)]+\)/g, "")
            .trim().length === 0);

      if (isBlankReadable) {
        reportByOrigin.set(item.rec.relPath, {
          name: item.name,
          origin: item.rec.relPath,
          kind: "ai-extracted",
          status: "empty",
          chars: 0,
          ...(item.rec.pages ? { pages: item.rec.pages } : {}),
          message: "可读文本为空（若为纯图片扫描件，请启用本机 AGY CLI 或 Codex CLI 视觉识图）",
        });
        continue;
      }

      const needsLineAnchors =
        (item.rec.kind === "text" || item.rec.kind === "markdown") &&
        !/^\[\[(?:p|L)\d+\]\]/m.test(readableText) &&
        !parseStructuredMaterial(item.name, readableText).recognized;
      const effectiveDocText = needsLineAnchors ? markTextLines(readableText) : readableText;

      sourceDocuments.push({
        name: item.name,
        relPath: item.rec.relPath,
        text: effectiveDocText,
      });

      // 装载结构化表格摘要与确定性行数基准（Excel / CSV）
      const matchingManifestSheets = scopedTabularSheets.filter(
        (sheet) => sheet.sourceFile === item.rec.relPath,
      );
      if (matchingManifestSheets.length) {
        for (const sheet of matchingManifestSheets) {
          let csvText: string | undefined;
          if (sheet.csvRelPath) {
            try {
              const csvAbs = resolveInsideRoot(dir, sheet.csvRelPath);
              if (existsSync(csvAbs)) {
                csvText = await readFile(csvAbs, "utf8");
                sourceDocuments.push({
                  name: posix.basename(sheet.csvRelPath),
                  relPath: sheet.csvRelPath,
                  text: csvText,
                  parentSourceFile: item.name,
                });
              }
            } catch {
              // 越界或不可读路径跳过
            }
          }

          const anchoredByRow = new Map<number, string>();
          const anchoredBySku = new Map<string, string>();
          for (const row of sheet.rows) {
            if (row.anchoredCandidateIds.length) {
              anchoredByRow.set(row.rowNumber, row.anchoredCandidateIds[0]);
              if (row.inferredSku?.trim()) {
                anchoredBySku.set(row.inferredSku.trim().toLowerCase(), row.anchoredCandidateIds[0]);
              }
            }
          }

          if (csvText) {
            const truth = buildTabularGroundTruthFromCsv({
              sourceFile: item.name,
              sheetName: sheet.sheetName,
              csvText,
              anchoredCandidatesByRow: anchoredByRow,
              anchoredCandidatesBySku: anchoredBySku,
            });
            if (truth) tabularGroundTruth.push(truth);
          }

          agenticSheetSummaries.push({
            sourceFile: sheet.sourceFile,
            sheetName: sheet.sheetName,
            headers: sheet.headers,
            rowCount: sheet.dataRowCount,
            rows: sheet.rows.map((row) => {
              const cells: Record<string, string> = {};
              sheet.headers.forEach((header, colIdx) => {
                const key = header.trim();
                const val = row.cells[colIdx]?.trim() ?? "";
                if (key && val) cells[key] = val;
              });
              return {
                rowNumber: row.rowNumber,
                ...(row.inferredSku ? { sku: row.inferredSku } : {}),
                cells,
              };
            }),
            ...(csvText ? { csvText } : {}),
          });
        }
      } else if (item.rec.kind === "xlsx" && item.rec.csvPaths?.length) {
        for (const [csvIdx, csvRel] of item.rec.csvPaths.entries()) {
          const csvAbs = resolveInsideRoot(readableRoot, csvRel.replace(/^readable\//, ""));
          if (!existsSync(csvAbs)) continue;
          const csvText = await readFile(csvAbs, "utf8");
          const sheetName = posix.basename(csvRel, ".csv") || `Sheet${csvIdx + 1}`;
          sourceDocuments.push({
            name: posix.basename(csvRel),
            relPath: csvRel,
            text: csvText,
            parentSourceFile: item.name,
          });
          const truth = buildTabularGroundTruthFromCsv({
            sourceFile: item.name,
            sheetName,
            csvText,
          });
          if (truth) tabularGroundTruth.push(truth);
          agenticSheetSummaries.push({
            sourceFile: item.rec.relPath,
            sheetName,
            headers: (csvText.split(/\r?\n/, 1)[0] ?? "").split(",").map((c) => c.trim()),
            rowCount: Math.max(0, csvText.split(/\r?\n/).filter((l) => l.trim()).length - 1),
            csvText,
          });
        }
      } else if (item.rec.kind === "csv") {
        const truth = buildTabularGroundTruthFromCsv({
          sourceFile: item.name,
          sheetName: basename(item.name, extname(item.name)),
          csvText: readableText,
        });
        if (truth) tabularGroundTruth.push(truth);
      }

      const folderCategoryHint = inferFolderCategoryHint(item.rec.relPath) ?? undefined;
      const docKind: AgenticDocumentInput["kind"] =
        item.rec.kind === "directory" ? "other" : item.rec.kind;
      agenticDocuments.push({
        name: item.name,
        relPath: item.rec.relPath,
        kind: docKind,
        text: effectiveDocText,
        sha256: sha,
        ...(item.rec.pages ? { pages: item.rec.pages } : {}),
        ...(item.rec.hybridPages?.length ? { ocrPages: item.rec.hybridPages.map((h) => h.page) } : {}),
        ...(folderCategoryHint ? { folderCategoryHint } : {}),
      });
    }

    const agenticMediaCandidates: AgenticMediaCandidateRef[] = scopedCandidates.map((c) => {
      let absPath: string | undefined;
      try {
        absPath = resolveInsideRoot(dir, c.relPath);
      } catch {
        absPath = undefined;
      }
      return {
        candidateId: c.candidateId,
        relPath: c.relPath,
        ...(absPath ? { absPath } : {}),
        fileName: posix.basename(c.relPath),
        sourceFile: c.sourceFile,
        ...(c.sourcePage !== undefined ? { sourcePage: c.sourcePage } : {}),
        ...(c.cellAnchor ? { cellAnchor: c.cellAnchor } : {}),
        width: c.width,
        height: c.height,
        mime: c.mime,
        sha256: c.sha256,
        ...(c.bindingHint?.sku || c.bindingHint?.label
          ? { nearbyLabel: c.bindingHint.sku ?? c.bindingHint.label }
          : {}),
      };
    });

    const agenticPageRenders: AgenticPageRenderRef[] = scopedPageRenders.map((r) => {
      let absPath: string | undefined;
      try {
        absPath = resolveInsideRoot(dir, r.relPath);
      } catch {
        absPath = undefined;
      }
      return {
        sourceFile: r.sourceFile,
        sourcePage: r.sourcePage,
        relPath: r.relPath,
        ...(absPath ? { absPath } : {}),
        ext: ".png",
        width: r.width,
        height: r.height,
      };
    });

    const indexPath = join(dir, "INDEX.md");
    const indexMarkdown = existsSync(indexPath) ? readFileSync(indexPath, "utf8") : undefined;

    const midJob = readJobOrNull(dir);
    if (!midJob || midJob.stage === "cancelled") return;
    midJob.progress.percent = 52;
    saveJob(dir, midJob);
    appendEvent(dir, {
      stage: "extracting_draft",
      level: "info",
      message: agent.configured
        ? `启动 Layer 2 多模态 Agent 语义解析与视觉 SKU 绑定（${agenticDocuments.length} 份可读文档，${agenticMediaCandidates.length} 张候选原图）...`
        : `未检测到可用解析 Agent，自动切换至 Layer 2 确定性降级解析（${agenticDocuments.length} 份可读文档）...`,
    });

    // Layer 2: 多模态 Agent 语义解析、跨文件冲突检测与选择题式视觉 SKU 绑定（未配置 Agent 时自动降级）
    const agenticResult = await runAgenticMaterialIngestion({
      input: {
        indexMarkdown,
        documents: agenticDocuments,
        sheetSummaries: agenticSheetSummaries,
        mediaCandidates: agenticMediaCandidates,
        pageRenders: agenticPageRenders,
      },
      signal,
      allowedMediaRoot: dir,
    });

    signal.throwIfAborted();
    const preGateJob = readJobOrNull(dir);
    if (!preGateJob || preGateJob.stage === "cancelled") return;
    preGateJob.progress.percent = 82;
    saveJob(dir, preGateJob);

    // Layer 3: 确定性核验门禁（原图白名单/SHA-256/符号链接防逃逸 + 事实落地反幻觉 + 表格漏行对账回填 + 提示词注入清洗）
    const manifestForGate: VerificationManifestCandidate[] = scopedCandidates.map((c) => ({
      candidateId: c.candidateId,
      sha256: c.sha256,
      relPath: c.relPath,
      sourceFile: c.sourceFile,
      ...(c.sourcePage !== undefined ? { sourcePage: c.sourcePage } : {}),
      ...(c.cellAnchor ? { cellAnchor: c.cellAnchor } : {}),
      width: c.width,
      height: c.height,
      mime: c.mime,
    }));

    const bindingsForGate: CandidateImageBindingInput[] = agenticResult.imageBindings.map((b) => ({
      productKey: b.productKey,
      ...(b.sku ? { sku: b.sku } : {}),
      candidateId: b.candidateId,
      confidence: b.confidence,
      reason: b.reason,
      ...(b.sourcePage !== undefined ? { sourcePage: b.sourcePage } : {}),
      bindingSource:
        b.method === "cell-anchor"
          ? "deterministic-cell"
          : b.method === "exact-sku-filename"
            ? "deterministic-filename"
            : "agent-vision",
    }));

    const conflictsForGate: VerificationFactConflict[] = agenticResult.crossFileConflicts.map((c) => ({
      entity: c.productKey ?? c.category,
      field: c.field,
      values: [
        { value: c.primaryValue, source: c.primarySource },
        { value: c.conflictingValue, source: c.conflictingSource },
      ],
      resolution: "needs-review",
      reason: c.note || c.label,
    }));

    const verificationReport = verifyAgenticIngestionOutput({
      draft: agenticResult.draft,
      manifestCandidates: manifestForGate,
      imageBindings: bindingsForGate,
      sourceDocuments,
      tabularGroundTruth,
      agentConflicts: conflictsForGate,
      intakeRoot: dir,
      allowTabularBackfill: true,
    });

    const verifiedDraft = verificationReport.verifiedDraft;

    // 汇总每个文档的处理报告，保持与既有 MaterialFileReport 契约 100% 兼容
    const extractedSourceByName = new Map(verifiedDraft.sources.map((s) => [s.name, s]));
    const reports: MaterialFileReport[] = docsToStage.map((item) => {
      const preset = reportByOrigin.get(item.rec.relPath);
      if (preset) return preset;
      const hitSource = extractedSourceByName.get(item.name);
      if (hitSource) {
        return {
          name: item.name,
          origin: item.rec.relPath,
          kind: hitSource.kind,
          status: "parsed",
          chars: hitSource.chars,
          ...(item.rec.pages ? { pages: item.rec.pages } : {}),
          ...(item.rec.scannedPages
            ? { message: `含大模型直读 ${item.rec.scannedPages} 页扫描图` }
            : item.rec.kind === "xlsx"
              ? { message: "已按标准参数表直接解析" }
              : !agent.configured && item.rec.kind !== "markdown" && item.rec.kind !== "csv" && item.rec.kind !== "json"
                ? { message: "未配置解析 Agent，已使用确定性降级抽取" }
                : {}),
        };
      }
      const isPureStructured = item.rec.kind === "csv" || item.rec.kind === "json";
      return {
        name: item.name,
        origin: item.rec.relPath,
        kind: isPureStructured ? "structured" : "ai-extracted",
        status: "failed",
        chars: item.rec.chars ?? 0,
        ...(item.rec.pages ? { pages: item.rec.pages } : {}),
        message: isPureStructured
          ? "非标准产品参数表格式，已跳过结构化导入"
          : "未能从该文件抽取有效事实",
      };
    });

    // 优先应用 Layer 3 已通过白名单与 SHA-256 核验的 SKU-图片绑定，其次按 SKU 同名与工厂/高清原图补齐
    const selectedMedia: Array<{ name: string; sourcePath: string }> = [];
    const chosenSourcePaths = new Set<string>();
    const boundProductSlugs = new Set<string>();
    const stagedMediaByBindingKey = new Map<string, string>();

    const bindingPriority = (src: VerifiedImageBinding["bindingSource"]): number => {
      if (src === "deterministic-cell" || src === "tabular-backfill") return 3;
      if (src === "deterministic-filename") return 2;
      return 1;
    };
    const sortedVerifiedBindings = [...verificationReport.verifiedImageBindings].sort(
      (a, b) =>
        bindingPriority(b.bindingSource) - bindingPriority(a.bindingSource) ||
        b.confidence - a.confidence,
    );

    for (const binding of sortedVerifiedBindings) {
      if (selectedMedia.length >= MAX_STAGED_MEDIA_COUNT) break;
      if (boundProductSlugs.has(binding.productSlug)) continue;
      let absPath: string;
      try {
        absPath = resolveInsideRoot(dir, binding.relPath);
      } catch {
        continue;
      }
      if (!existsSync(absPath) || chosenSourcePaths.has(absPath)) continue;

      const ext =
        extname(binding.relPath).toLowerCase() ||
        (binding.mime === "image/png" ? ".png" : binding.mime === "image/webp" ? ".webp" : ".jpg");
      const preferredStem =
        binding.sku && /^[A-Za-z0-9._-]+$/.test(binding.sku)
          ? binding.sku
          : binding.productSlug;
      const stagedName = sanitizeMaterialFileName(`${preferredStem}${ext}`, usedMediaNames);
      chosenSourcePaths.add(absPath);
      boundProductSlugs.add(binding.productSlug);
      stagedMediaByBindingKey.set(`${binding.productSlug}::${binding.candidateId}`, stagedName);
      selectedMedia.push({ name: stagedName, sourcePath: absPath });
    }

    // 补充未通过显式绑定覆盖的同名 SKU 原图、工厂图与高分实拍图
    const skuTokens = new Set(
      verifiedDraft.products
        .filter((p) => !boundProductSlugs.has(p.slug))
        .flatMap((p) => [p.sku, p.slug])
        .map((s) => s?.trim().toLowerCase())
        .filter((s): s is string => Boolean(s)),
    );

    interface RawMediaPoolItem {
      rawName: string;
      stemLower: string;
      relPath: string;
      sourcePath: string;
      area: number;
      isFactory: boolean;
      isSlideScreenshot: boolean;
    }
    const rawPool: RawMediaPoolItem[] = [];
    for (const rec of confirmedRecords) {
      for (const m of rec.media) {
        const inside = m.rel_path.replace(/^readable\//, "");
        const abs = resolveInsideRoot(readableRoot, inside);
        if (!existsSync(abs)) continue;
        const stemLower = m.name.replace(/\.[^.]+$/, "").trim().toLowerCase();
        rawPool.push({
          rawName: m.name,
          stemLower,
          relPath: rec.relPath,
          sourcePath: abs,
          area: m.width * m.height,
          isFactory: /工厂|车间|产线|样品间|factory|workshop/i.test(rec.relPath) && !/截图/i.test(rec.relPath),
          isSlideScreenshot: /页面截图|简介截图/i.test(rec.relPath),
        });
      }
    }

    const bestSkuPhoto = new Map<string, RawMediaPoolItem>();
    for (const item of rawPool) {
      if (chosenSourcePaths.has(item.sourcePath) || !skuTokens.has(item.stemLower)) continue;
      const prev = bestSkuPhoto.get(item.stemLower);
      if (!prev || item.area > prev.area) {
        bestSkuPhoto.set(item.stemLower, item);
      }
    }

    for (const item of bestSkuPhoto.values()) {
      if (selectedMedia.length >= MAX_STAGED_MEDIA_COUNT) break;
      chosenSourcePaths.add(item.sourcePath);
      selectedMedia.push({
        name: sanitizeMaterialFileName(item.rawName, usedMediaNames),
        sourcePath: item.sourcePath,
      });
    }

    const hasRealPhotos = rawPool.some((p) => !p.isSlideScreenshot);
    const remainingPool = rawPool
      .filter(
        (p) =>
          !chosenSourcePaths.has(p.sourcePath) &&
          !bestSkuPhoto.has(p.stemLower) &&
          (!hasRealPhotos || !p.isSlideScreenshot),
      )
      .sort((a, b) => Number(b.isFactory) - Number(a.isFactory) || b.area - a.area);

    for (const item of remainingPool) {
      if (selectedMedia.length >= MAX_STAGED_MEDIA_COUNT) break;
      chosenSourcePaths.add(item.sourcePath);
      selectedMedia.push({
        name: sanitizeMaterialFileName(item.rawName, usedMediaNames),
        sourcePath: item.sourcePath,
      });
    }

    // 持久化完整的 Layer 3 核验报告至工作区目录，提供全链路可审计追溯
    const persistedReport: PersistedIntakeVerificationReport = {
      version: 1,
      intakeId,
      verifiedAt: verificationReport.verifiedAt,
      passed: verificationReport.passed,
      mode: agenticResult.telemetry.mode,
      engine: agenticResult.telemetry.engine,
      summary: verificationReport.summary,
      verifiedImageBindings: verificationReport.verifiedImageBindings.map((b) => {
        const stagedMediaName = stagedMediaByBindingKey.get(`${b.productSlug}::${b.candidateId}`);
        return stagedMediaName ? { ...b, stagedMediaName } : b;
      }),
      rejectedBindings: verificationReport.rejectedBindings,
      rejectedFacts: verificationReport.rejectedFacts,
      droppedSkus: verificationReport.droppedSkus,
      recoveredSkus: verificationReport.recoveredSkus,
      conflicts: verificationReport.conflicts,
      hygieneFindings: verificationReport.hygieneFindings,
      tabularReconciliation: verificationReport.tabularReconciliation,
      warnings: verificationReport.warnings,
      telemetry: {
        chunksProcessed: agenticResult.telemetry.chunksProcessed,
        visualBindingsAttempted: agenticResult.telemetry.visualBindingsAttempted,
        deterministicBindingsCount: agenticResult.telemetry.deterministicBindingsCount,
        truncated: agenticResult.telemetry.truncated,
        droppedSectionsCount: agenticResult.telemetry.droppedSections.length,
      },
    };
    writeJsonAtomic(join(dir, VERIFICATION_REPORT_FILENAME), persistedReport);

    const staged = await stageMaterialUploadFromPaths(
      job.actor,
      docsToStage.map(({ name, sourcePath }) => ({ name, sourcePath })),
      selectedMedia,
    );

    const unselectedSkipped: MaterialSkippedFile[] = [
      ...archiveSkipped.map((s) => ({ path: s.relPath, reason: s.reason })),
      ...allRecords
        .filter((r) => r.status === "skipped")
        .map((r) => ({ path: r.relPath, reason: r.message ?? "已跳过" })),
      ...allRecords
        .filter(
          (r) =>
            (r.status === "ready" || r.status === "vision_ocr") &&
            !confirmedRecords.some((c) => c.relPath === r.relPath),
        )
        .map((r) => ({ path: r.relPath, reason: "管理员在目录树预览中未勾选" })),
    ];

    const verificationSummary: MaterialIntakeVerificationSummary = {
      passed: verificationReport.passed,
      mode: agenticResult.telemetry.mode,
      verified_products: verificationReport.summary.verifiedProducts,
      verified_bindings: verificationReport.summary.verifiedBindings,
      rejected_bindings: verificationReport.summary.rejectedBindings,
      rejected_facts: verificationReport.summary.rejectedFacts,
      dropped_skus: verificationReport.summary.droppedSkus,
      recovered_skus: verificationReport.summary.recoveredSkus,
      unrecovered_skus: verificationReport.summary.unrecoveredSkus,
      conflicts: verificationReport.summary.conflicts,
      hygiene_findings: verificationReport.summary.hygieneFindings,
      warnings_count: verificationReport.summary.warnings,
      disk_hash_verified: verificationReport.summary.diskHashVerified,
      report_path: VERIFICATION_REPORT_FILENAME,
    };

    const finalJob = readJobOrNull(dir);
    if (!finalJob || finalJob.stage === "cancelled") return;
    finalJob.stage = "draft_ready";
    finalJob.progress.current_file = undefined;
    finalJob.progress.percent = 100;
    finalJob.parse_result = {
      upload_id: staged.upload_id,
      expires_at: staged.expires_at,
      draft: verifiedDraft,
      files: reports,
      skipped: unselectedSkipped,
      ai: { configured: agent.configured, engine: agent.engine },
      verification: verificationSummary,
    };
    saveJob(dir, finalJob);

    appendEvent(dir, {
      stage: "draft_ready",
      level: verificationReport.passed ? "success" : "warning",
      message: `建站事实提取与 Layer 3 核验完成（${agenticResult.telemetry.mode}）：共核验 ${verifiedDraft.products.length} 款产品、${verifiedDraft.categories.length} 个分类、${selectedMedia.length} 张配图素材（已核验 SKU 绑定 ${verificationReport.summary.verifiedBindings} 项，拦截未落地事实 ${verificationReport.summary.rejectedFacts} 项，回填漏行 ${verificationReport.summary.recoveredSkus} 项）。`,
    });
  } catch (error) {
    const latest = readJobOrNull(dir);
    if (!latest) return;
    if (signal.aborted || latest.stage === "cancelled") {
      latest.stage = "cancelled";
      latest.progress.current_file = undefined;
      saveJob(dir, latest);
      return;
    }
    const reason = error instanceof Error ? error.message : "建站事实提取异常";
    latest.stage = "failed";
    latest.error = reason;
    latest.progress.current_file = undefined;
    saveJob(dir, latest);
    appendEvent(dir, {
      stage: "failed",
      level: "error",
      message: `事实提取中止：${reason}`,
    });
  }
}

/** 读取指定资料工作区落盘的 Layer 3 确定性核验报告，严格校验管理员归属与有效期。 */
export function readMaterialIntakeVerificationReport(
  intakeId: string,
  actor: string,
): PersistedIntakeVerificationReport | null {
  const { dir } = requireOwnedJob(intakeId, actor);
  const file = join(dir, VERIFICATION_REPORT_FILENAME);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as PersistedIntakeVerificationReport;
  } catch {
    return null;
  }
}

/** 在站点正式开通后，将工作区完整的可读文件目录树与 Layer 1/3 审计产物归档至站点 dossier/raw/normalized/。 */
export function archiveMaterialIntakeToWorkspace(
  intakeId: string,
  actor: string,
  destNormalizedDir: string,
): void {
  const { dir } = requireOwnedJob(intakeId, actor);
  mkdirSync(destNormalizedDir, { recursive: true });
  for (const item of [
    "INDEX.md",
    "tree.json",
    UNPACK_MANIFEST_FILENAME,
    VERIFICATION_REPORT_FILENAME,
    "readable",
  ]) {
    const src = join(dir, item);
    if (!existsSync(src)) continue;
    cpSync(src, join(destNormalizedDir, item), { recursive: true, force: true });
  }
}
