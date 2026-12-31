/**
 * @file 路线 B 双模安全构建沙箱执行器（ForgeSandboxRunner）
 * @description 提供 Windows/开发态 `local` 模式与 Linux 生产态 `docker` 模式统一构建抽象：
 * - `local`：构建前后双次 SHA-256 校验 `forge-locks.json`（发现篡改立即自动回滚并拒收）、强制 `npm_config_ignore_scripts=true`、环境变量白名单与密钥清洗、超时进程树强杀（Windows `taskkill /T /F` / POSIX 进程组强杀）。
 * - `docker`：生成 `--network=none --cpus=2 --memory=4g --security-opt=no-new-privileges --cap-drop=ALL --read-only` 隔离容器参数，零宿主机凭据泄露。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, posix, resolve, sep } from "node:path";

/** 路线 B 独立站根目录锁定清单文件名。 */
export const FORGE_LOCKS_FILENAME = "forge-locks.json";

/** 双模构建沙箱运行模式。 */
export type ForgeSandboxMode = "local" | "docker";

/** `forge-locks.json` 完整性校验结果。 */
export interface ForgeLockIntegrityResult {
  ok: boolean;
  tampered: string[];
  missing: string[];
  checkedCount: number;
  manifestHash?: string;
}

/** 构造 Docker 隔离沙箱参数的输入契约。 */
export interface DockerSandboxArgsOptions {
  siteDir: string;
  image?: string;
  cpus?: string | number;
  memory?: string;
  pidsLimit?: number;
  command: string;
  args?: string[];
  containerWorkdir?: string;
  env?: Record<string, string | undefined>;
  readOnlyMounts?: Array<{ hostPath: string; containerPath: string }>;
}

/** 执行路线 B 沙箱构建的选项契约。 */
export interface ForgeSandboxBuildOptions {
  siteDir: string;
  command: string;
  args?: string[];
  mode?: ForgeSandboxMode;
  timeoutMs?: number;
  signal?: AbortSignal;
  extraEnv?: Record<string, string | undefined>;
  dockerImage?: string;
  dockerCpus?: string | number;
  dockerMemory?: string;
  dockerBin?: string;
  /** 是否在构建前后强制核验 `forge-locks.json`（默认 true）。 */
  verifyLocks?: boolean;
  /** 是否保留 `.next` 增量构建缓存（默认 true；仅显式设为 false 时清理）。 */
  preserveNextCache?: boolean;
  /** Windows 下调用 `.cmd`/脚本（如 `pnpm`）时可显式开启。 */
  shell?: boolean;
}

/** 沙箱构建执行结果。 */
export interface ForgeSandboxBuildResult {
  ok: boolean;
  mode: ForgeSandboxMode;
  exitCode: number | null;
  timedOut: boolean;
  aborted: boolean;
  durationMs: number;
  output: string;
  preLockCheck: ForgeLockIntegrityResult;
  postLockCheck: ForgeLockIntegrityResult;
  rolledBack: boolean;
  error?: string;
}

interface RawForgeLocksManifest {
  schemaVersion?: unknown;
  tenantId?: unknown;
  lockedFiles?: unknown;
}

const CORE_REQUIRED_LOCK_FILES = [
  "package.json",
  "src/data/dossier.json",
  "src/lib/dossier.ts",
  "src/app/api/inquiries/route.ts",
] as const;

const SAFE_HOST_ENV_ALLOWLIST = new Set([
  "PATH",
  "Path",
  "HOME",
  "USERPROFILE",
  "TEMP",
  "TMP",
  "TMPDIR",
  "SystemRoot",
  "ComSpec",
  "PATHEXT",
  "LOCALAPPDATA",
  "APPDATA",
  "PNPM_HOME",
  "NODE_OPTIONS",
  "LANG",
  "LC_ALL",
  "TZ",
]);

const SECRET_ENV_PATTERNS: readonly RegExp[] = [
  /^SITEFORGE_(?:AUTH|DATABASE|REDIS|SMTP|BOOTSTRAP|WEBHOOK|API|SECRET|TOKEN|KEY|PASSWORD)/i,
  /(?:^|_)(?:SECRET|PASSWORD|PASS|TOKEN|API_KEY|APIKEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL|AUTH_KEY|CLIENT_SECRET|SIGNING_KEY|ENCRYPTION_KEY)(?:$|_)/i,
  /^(?:DATABASE_URL|REDIS_URL|PGPASSWORD|PGUSER|PGHOST|PGDATABASE|SMTP_|MAIL_|OPENAI_|ANTHROPIC_|GEMINI_|GOOGLE_API|FIRECRAWL_|AWS_|AZURE_|GCP_|GITHUB_|GH_TOKEN|NPM_TOKEN|STRIPE_|RESEND_|SENDGRID_|TWILIO_|SLACK_|RAKAZO_|AGY_API)/i,
];

const DEFAULT_DOCKER_IMAGE = "node:22-alpine";
const DEFAULT_SANDBOX_TIMEOUT_MS = 600_000;

/** 统一规范换行符并计算文本 SHA-256 摘要，与脚手架锁定清单保持一致。 */
export function sha256NormalizedContent(content: string): string {
  return createHash("sha256").update(content.replace(/\r\n/g, "\n"), "utf8").digest("hex");
}

/** 判断环境变量键名是否属于敏感凭据或密钥，属于则强制剥离。 */
function isSecretEnvKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return true;
  return SECRET_ENV_PATTERNS.some((re) => re.test(trimmed));
}

/** 校验并解析沙箱运行模式：Windows/本地默认 `local`，仅在显式指定或 `SITEFORGE_SANDBOX_MODE=docker` 时切至 `docker`。 */
export function resolveSandboxMode(
  requestedMode?: ForgeSandboxMode,
  env: Readonly<Record<string, string | undefined>> = process.env
): ForgeSandboxMode {
  if (requestedMode === "local" || requestedMode === "docker") {
    return requestedMode;
  }
  const configured = env.SITEFORGE_SANDBOX_MODE?.trim().toLowerCase();
  return configured === "docker" ? "docker" : "local";
}

/**
 * 构造严格受限的构建子进程环境变量：
 * 仅透传系统运行必需的白名单变量，剥离 `SITEFORGE_AUTH_SECRET`、数据库/Redis/SMTP/AI API Key 等一切凭据，
 * 并锁定 `npm_config_ignore_scripts=true` 禁止第三方生命周期脚本执行。
 */
export function sanitizeSandboxEnv(
  sourceEnv: Readonly<Record<string, string | undefined>> = process.env,
  extraEnv?: Readonly<Record<string, string | undefined>>
): Record<string, string> & { NODE_ENV: "production" } {
  const sanitized: Record<string, string> = {};

  for (const [key, value] of Object.entries(sourceEnv)) {
    if (typeof value !== "string") continue;
    if (!SAFE_HOST_ENV_ALLOWLIST.has(key)) continue;
    if (isSecretEnvKey(key)) continue;
    sanitized[key] = value;
  }

  if (extraEnv) {
    for (const [key, value] of Object.entries(extraEnv)) {
      if (typeof value !== "string") continue;
      if (isSecretEnvKey(key)) continue;
      if (key.toLowerCase() === "npm_config_ignore_scripts") continue;
      sanitized[key] = value;
    }
  }

  return {
    ...sanitized,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    CI: "1",
    npm_config_ignore_scripts: "true",
    NPM_CONFIG_IGNORE_SCRIPTS: "true",
  };
}

/** 校验锁定清单中声明的相对路径是否位于站点根目录内且非符号链接逃逸。 */
function resolveSafeLockedFilePath(siteDir: string, rawRel: string): string | null {
  const normalized = rawRel.trim().replace(/\\/g, "/");
  if (
    !normalized ||
    normalized.includes("\0") ||
    normalized.startsWith("/") ||
    /^[A-Za-z]:/.test(normalized)
  ) {
    return null;
  }
  const clean = posix.normalize(normalized).replace(/^\.\//, "");
  if (!clean || clean === "." || clean.startsWith("..") || clean.includes("/../")) {
    return null;
  }
  const baseDir = resolve(siteDir);
  const absPath = resolve(baseDir, ...clean.split("/"));
  if (!absPath.startsWith(baseDir + sep)) {
    return null;
  }
  return absPath;
}

/**
 * 核验 `forge-locks.json` 结构与全部不可变底座文件的 SHA-256 完整性，
 * 同时防御路径穿越与符号链接替换攻击。
 */
export function verifyForgeLockIntegrity(siteDir: string): ForgeLockIntegrityResult {
  const baseDir = resolve(siteDir);
  const lockPath = join(baseDir, FORGE_LOCKS_FILENAME);
  if (!existsSync(lockPath)) {
    return { ok: false, tampered: [], missing: [FORGE_LOCKS_FILENAME], checkedCount: 0 };
  }

  let realBaseDir: string;
  try {
    realBaseDir = realpathSync(baseDir);
    const lockStat = lstatSync(lockPath);
    if (lockStat.isSymbolicLink() || !lockStat.isFile()) {
      return { ok: false, tampered: [FORGE_LOCKS_FILENAME], missing: [], checkedCount: 0 };
    }
  } catch {
    return { ok: false, tampered: [FORGE_LOCKS_FILENAME], missing: [], checkedCount: 0 };
  }

  let rawManifest: string;
  let parsed: RawForgeLocksManifest;
  try {
    rawManifest = readFileSync(lockPath, "utf8");
    parsed = JSON.parse(rawManifest) as RawForgeLocksManifest;
  } catch {
    return { ok: false, tampered: [FORGE_LOCKS_FILENAME], missing: [], checkedCount: 0 };
  }

  const manifestHash = sha256NormalizedContent(rawManifest);
  if (
    parsed.schemaVersion !== 1 ||
    !parsed.lockedFiles ||
    typeof parsed.lockedFiles !== "object" ||
    Array.isArray(parsed.lockedFiles)
  ) {
    return {
      ok: false,
      tampered: [FORGE_LOCKS_FILENAME],
      missing: [],
      checkedCount: 0,
      manifestHash,
    };
  }

  const lockedMap = parsed.lockedFiles as Record<string, unknown>;
  const tampered: string[] = [];
  const missing: string[] = [];

  for (const requiredFile of CORE_REQUIRED_LOCK_FILES) {
    const expected = lockedMap[requiredFile];
    if (typeof expected !== "string" || !/^[a-f0-9]{64}$/i.test(expected)) {
      tampered.push(FORGE_LOCKS_FILENAME);
      break;
    }
  }

  let checkedCount = 0;
  for (const [rel, expectedHash] of Object.entries(lockedMap)) {
    checkedCount += 1;
    if (typeof expectedHash !== "string" || !/^[a-f0-9]{64}$/i.test(expectedHash)) {
      tampered.push(rel);
      continue;
    }
    const absPath = resolveSafeLockedFilePath(baseDir, rel);
    if (!absPath) {
      tampered.push(rel);
      continue;
    }
    if (!existsSync(absPath)) {
      missing.push(rel);
      continue;
    }
    try {
      const stat = lstatSync(absPath);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        tampered.push(rel);
        continue;
      }
      const realTarget = realpathSync(absPath);
      if (!realTarget.startsWith(realBaseDir + sep)) {
        tampered.push(rel);
        continue;
      }
      const actualHash = sha256NormalizedContent(readFileSync(absPath, "utf8"));
      if (actualHash !== expectedHash) {
        tampered.push(rel);
      }
    } catch {
      tampered.push(rel);
    }
  }

  return {
    ok: tampered.length === 0 && missing.length === 0,
    tampered: [...new Set(tampered)],
    missing: [...new Set(missing)],
    checkedCount,
    manifestHash,
  };
}

/** 抓取构建前锁定文件与锁定清单字节快照，供构建后篡改检测触发自动回滚。 */
function captureLockedFilesSnapshot(siteDir: string): Map<string, Buffer> {
  const snapshots = new Map<string, Buffer>();
  const baseDir = resolve(siteDir);
  const lockPath = join(baseDir, FORGE_LOCKS_FILENAME);
  if (!existsSync(lockPath)) return snapshots;

  try {
    const manifestBytes = readFileSync(lockPath);
    snapshots.set(FORGE_LOCKS_FILENAME, manifestBytes);
    const parsed = JSON.parse(manifestBytes.toString("utf8")) as RawForgeLocksManifest;
    if (parsed.lockedFiles && typeof parsed.lockedFiles === "object" && !Array.isArray(parsed.lockedFiles)) {
      for (const rel of Object.keys(parsed.lockedFiles as Record<string, unknown>)) {
        const absPath = resolveSafeLockedFilePath(baseDir, rel);
        if (!absPath || !existsSync(absPath)) continue;
        const stat = lstatSync(absPath);
        if (stat.isSymbolicLink() || !stat.isFile()) continue;
        snapshots.set(rel, readFileSync(absPath));
      }
    }
  } catch {
    // 预检阶段会阻断损坏清单，此处无需额外抛出。
  }
  return snapshots;
}

/** 将构建前快照中的不可变底座文件与清单恢复至磁盘。 */
function restoreLockedFilesSnapshot(siteDir: string, snapshots: Map<string, Buffer>): boolean {
  if (snapshots.size === 0) return false;
  const baseDir = resolve(siteDir);
  let restoredAny = false;
  for (const [rel, bytes] of snapshots.entries()) {
    const absPath =
      rel === FORGE_LOCKS_FILENAME
        ? join(baseDir, FORGE_LOCKS_FILENAME)
        : resolveSafeLockedFilePath(baseDir, rel);
    if (!absPath) continue;
    try {
      mkdirSync(dirname(absPath), { recursive: true });
      if (existsSync(absPath) && lstatSync(absPath).isSymbolicLink()) {
        rmSync(absPath, { force: true });
      }
      writeFileSync(absPath, bytes);
      restoredAny = true;
    } catch {
      // 继续尽力恢复其余受保护文件。
    }
  }
  return restoredAny;
}

/** 校验资源限制与容器参数字符集，防止参数注入。 */
function assertSafeDockerToken(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || /[\s\r\n\0]/.test(trimmed)) {
    throw new Error(`Docker 沙箱参数非法（${label}）`);
  }
  return trimmed;
}

/**
 * 构造 Linux 生产态 `docker run` 安全隔离参数数组（纯函数，无 Docker 守护进程也可单测）：
 * 强制无网（`--network=none`）、CPU/内存/进程数上限、禁止提权（`--security-opt=no-new-privileges`）、
 * 丢弃全部 Linux Capabilities、只读根文件系统（`--read-only`）+ 显式工作区挂载，且零宿主机密钥泄露。
 */
export function buildDockerSandboxArgs(options: DockerSandboxArgsOptions): string[] {
  const workdir = assertSafeDockerToken(options.containerWorkdir ?? "/workspace", "containerWorkdir");
  const cpus = assertSafeDockerToken(String(options.cpus ?? 2), "cpus");
  const memory = assertSafeDockerToken(options.memory ?? "4g", "memory");
  const pidsLimit = Math.max(32, Math.min(2048, Math.trunc(options.pidsLimit ?? 256)));
  const image = assertSafeDockerToken(
    options.image ?? process.env.SITEFORGE_SANDBOX_DOCKER_IMAGE ?? DEFAULT_DOCKER_IMAGE,
    "image"
  );
  const command = assertSafeDockerToken(options.command, "command");
  const hostSiteDir = resolve(options.siteDir);

  const args: string[] = [
    "run",
    "--rm",
    "--network=none",
    `--cpus=${cpus}`,
    `--memory=${memory}`,
    `--pids-limit=${pidsLimit}`,
    "--security-opt=no-new-privileges",
    "--cap-drop=ALL",
    "--read-only",
    "--tmpfs",
    "/tmp:rw,noexec,nosuid,size=512m",
    "-v",
    `${hostSiteDir}:${workdir}:rw`,
  ];

  for (const mount of options.readOnlyMounts ?? []) {
    const containerPath = assertSafeDockerToken(mount.containerPath, "readOnlyMount");
    args.push("-v", `${resolve(mount.hostPath)}:${containerPath}:ro`);
  }

  args.push("-w", workdir);

  // 容器内环境变量仅来自空白源 + 安全过滤后的显式覆写，彻底杜绝宿主机密钥泄露
  const containerEnv = sanitizeSandboxEnv({}, options.env);
  for (const [key, value] of Object.entries(containerEnv)) {
    args.push("-e", `${key}=${value}`);
  }

  args.push(image, command, ...(options.args ?? []));
  return args;
}

/** 强制终止子进程及其完整派生进程树（Windows 使用 `taskkill /T /F`，POSIX 终止整个进程组）。 */
export function killProcessTree(child: ChildProcess): void {
  const pid = child.pid;
  if (!pid) {
    try {
      child.kill("SIGKILL");
    } catch {
      // 进程已退出
    }
    return;
  }

  if (process.platform === "win32") {
    try {
      const killer = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      killer.unref();
    } catch {
      // 回退直接终止主子进程
    }
    try {
      child.kill("SIGKILL");
    } catch {
      // 进程已退出
    }
    return;
  }

  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // 进程已退出
    }
  }
}

/** 为宿主机 `docker` CLI 进程构造最小必需环境（不含 SiteForge 任何敏感密钥）。 */
function buildMinimalDockerCliEnv(
  sourceEnv: Readonly<Record<string, string | undefined>> = process.env
): NodeJS.ProcessEnv {
  const cliEnv: NodeJS.ProcessEnv = { NODE_ENV: "production" };
  for (const key of ["PATH", "Path", "HOME", "USERPROFILE", "DOCKER_HOST", "DOCKER_CONTEXT", "SystemRoot", "TEMP", "TMP"]) {
    const value = sourceEnv[key];
    if (typeof value === "string") {
      cliEnv[key] = value;
    }
  }
  return cliEnv;
}

/**
 * 双模安全沙箱构建入口：
 * - `local`：本地隔离环境 + `npm_config_ignore_scripts=true` + 前后双次 `forge-locks.json` 校验与篡改回滚 + 进程树超时强杀；
 * - `docker`：无网只读受限容器执行构建，前后同样校验 `forge-locks.json` 完整性并防止任何篡改落盘。
 */
export async function runForgeSandboxedBuild(
  options: ForgeSandboxBuildOptions
): Promise<ForgeSandboxBuildResult> {
  const startedAt = Date.now();
  const mode = resolveSandboxMode(options.mode);
  const shouldVerifyLocks = options.verifyLocks !== false;
  const timeoutMs = Math.max(500, options.timeoutMs ?? DEFAULT_SANDBOX_TIMEOUT_MS);

  const emptyLockOk: ForgeLockIntegrityResult = {
    ok: true,
    tampered: [],
    missing: [],
    checkedCount: 0,
  };

  if (options.signal?.aborted) {
    return {
      ok: false,
      mode,
      exitCode: null,
      timedOut: false,
      aborted: true,
      durationMs: Date.now() - startedAt,
      output: "",
      preLockCheck: emptyLockOk,
      postLockCheck: emptyLockOk,
      rolledBack: false,
      error: "构建任务已取消",
    };
  }

  const preLockCheck = shouldVerifyLocks ? verifyForgeLockIntegrity(options.siteDir) : emptyLockOk;
  if (shouldVerifyLocks && !preLockCheck.ok) {
    const detail = [
      preLockCheck.tampered.length ? `已篡改：${preLockCheck.tampered.join(", ")}` : "",
      preLockCheck.missing.length ? `缺失：${preLockCheck.missing.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("；");
    return {
      ok: false,
      mode,
      exitCode: null,
      timedOut: false,
      aborted: false,
      durationMs: Date.now() - startedAt,
      output: "",
      preLockCheck,
      postLockCheck: preLockCheck,
      rolledBack: false,
      error: `构建前底座锁定校验失败（${detail}），已拒绝执行构建`,
    };
  }

  const preSnapshot = shouldVerifyLocks ? captureLockedFilesSnapshot(options.siteDir) : new Map<string, Buffer>();

  if (options.preserveNextCache === false) {
    rmSync(join(options.siteDir, ".next"), { recursive: true, force: true });
  }

  const spawnCmd = mode === "docker" ? (options.dockerBin ?? "docker") : options.command;
  const containerCommand = options.command === process.execPath ? "node" : options.command;
  const spawnArgs =
    mode === "docker"
      ? buildDockerSandboxArgs({
          siteDir: options.siteDir,
          image: options.dockerImage,
          cpus: options.dockerCpus,
          memory: options.dockerMemory,
          command: containerCommand,
          args: options.args,
          env: options.extraEnv,
        })
      : (options.args ?? []);
  const spawnEnv: NodeJS.ProcessEnv =
    mode === "docker"
      ? buildMinimalDockerCliEnv(process.env)
      : sanitizeSandboxEnv(process.env, options.extraEnv);

  const execOutcome = await new Promise<{
    exitCode: number | null;
    output: string;
    timedOut: boolean;
    aborted: boolean;
    spawnError?: string;
  }>((resolveRun) => {
    let output = "";
    let timedOut = false;
    let aborted = false;
    let settled = false;

    const child = spawn(spawnCmd, spawnArgs, {
      cwd: options.siteDir,
      env: spawnEnv,
      windowsHide: true,
      detached: process.platform !== "win32",
      shell: mode === "local" ? Boolean(options.shell) : false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const appendOutput = (chunk: Buffer) => {
      output = (output + chunk.toString("utf8")).slice(-16_000);
    };
    child.stdout?.on("data", appendOutput);
    child.stderr?.on("data", appendOutput);

    const onAbort = () => {
      if (settled) return;
      aborted = true;
      killProcessTree(child);
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      killProcessTree(child);
    }, timeoutMs);

    const finish = (exitCode: number | null, spawnError?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolveRun({ exitCode, output, timedOut, aborted, spawnError });
    };

    child.once("error", (err) => finish(null, err.message));
    child.once("close", (code) => finish(code));
  });

  let postLockCheck = shouldVerifyLocks ? verifyForgeLockIntegrity(options.siteDir) : emptyLockOk;
  let rolledBack = false;

  if (
    shouldVerifyLocks &&
    preLockCheck.manifestHash &&
    postLockCheck.manifestHash !== preLockCheck.manifestHash
  ) {
    postLockCheck = {
      ...postLockCheck,
      ok: false,
      tampered: [...new Set([...postLockCheck.tampered, FORGE_LOCKS_FILENAME])],
    };
  }

  if (shouldVerifyLocks && !postLockCheck.ok) {
    rolledBack = restoreLockedFilesSnapshot(options.siteDir, preSnapshot);
    const detail = [
      postLockCheck.tampered.length ? `已篡改：${postLockCheck.tampered.join(", ")}` : "",
      postLockCheck.missing.length ? `缺失：${postLockCheck.missing.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("；");
    return {
      ok: false,
      mode,
      exitCode: execOutcome.exitCode,
      timedOut: execOutcome.timedOut,
      aborted: execOutcome.aborted,
      durationMs: Date.now() - startedAt,
      output: execOutcome.output,
      preLockCheck,
      postLockCheck,
      rolledBack,
      error: `构建期间检测到底座锁定文件被篡改（${detail}），${rolledBack ? "已自动回滚锁定文件" : "已拒绝本次构建"}`,
    };
  }

  const ok = !execOutcome.timedOut && !execOutcome.aborted && !execOutcome.spawnError && execOutcome.exitCode === 0;
  const error = execOutcome.timedOut
    ? `沙箱构建超时（>${timeoutMs}ms），已强杀完整进程树`
    : execOutcome.aborted
      ? "沙箱构建已被中断取消"
      : execOutcome.spawnError
        ? `沙箱构建进程启动失败：${execOutcome.spawnError}`
        : execOutcome.exitCode !== 0
          ? `沙箱构建返回非零退出码（${execOutcome.exitCode}）`
          : undefined;

  return {
    ok,
    mode,
    exitCode: execOutcome.exitCode,
    timedOut: execOutcome.timedOut,
    aborted: execOutcome.aborted,
    durationMs: Date.now() - startedAt,
    output: execOutcome.output,
    preLockCheck,
    postLockCheck,
    rolledBack,
    ...(error ? { error } : {}),
  };
}
