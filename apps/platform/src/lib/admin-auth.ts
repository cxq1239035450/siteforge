import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHmac,
} from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { NextResponse } from "next/server";
import { ZodError, type ZodIssue } from "zod";
import type {
  AccountRole,
  ApiResponse,
  CreateTenantAccountInput,
  LoginResult,
  SessionProfile,
  TenantAccountItem,
  UpdateAccountRequest,
} from "@siteforge/contracts";
import { listWorkspaceTenantIds } from "@siteforge/generator";

interface StoredAccountRecord {
  id: number;
  username: string;
  display_name: string;
  role: AccountRole;
  password_salt: string;
  password_hash: string;
  assigned_sites: string[];
  created_at: string;
  is_active?: boolean;
  last_login_at?: string;
}

interface StoredSessionRecord {
  token_id: string;
  account_id: number;
  expires_at: string;
}

export class AdminHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

const DEV_FALLBACK_SECRET =
  "siteforge-local-dev-hmac-secret-do-not-use-in-prod-2026";
const LOGIN_THROTTLE_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_THROTTLE_MAX_FAILURES = 10;
const LOGIN_THROTTLE_MAX_KEYS = 2000;

let warnedWeakProdSecret = false;
const loginFailures = new Map<string, number[]>();

/** 定位工作区根目录以统一读写持久化数据文件。 */
export function resolveWorkspaceRoot(): string {
  const override = process.env.SITEFORGE_ROOT?.trim();
  if (override && existsSync(override)) return resolve(override);
  const cwd = process.cwd();
  const markers = ["workspaces", "pnpm-workspace.yaml", "tenants"];
  if (markers.some((m) => existsSync(join(cwd, m)))) return cwd;
  const parent = resolve(cwd, "..", "..");
  if (markers.some((m) => existsSync(join(parent, m)))) return parent;
  return cwd;
}

/** 获取后台认证与会话存储目录。 */
function getAdminStoreDir(): string {
  const dir = join(resolveWorkspaceRoot(), "apps", "platform", "data", "admin");
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** 通过临时文件原子落盘 JSON，避免并发写入导致认证数据损坏。 */
function atomicWriteJson(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmpFile = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmpFile, JSON.stringify(data, null, 2), "utf-8");
    renameSync(tmpFile, file);
  } catch (error) {
    rmSync(tmpFile, { force: true });
    throw error;
  }
}

/** 获取服务端令牌签名密钥，生产环境缺失配置时打印服务端告警。 */
function getSigningSecret(): string {
  const configured = process.env.SITEFORGE_AUTH_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production" && !warnedWeakProdSecret) {
    warnedWeakProdSecret = true;
    console.warn(
      "[admin-auth] 生产环境未配置 SITEFORGE_AUTH_SECRET，当前正使用开发回退密钥，请尽快配置独立随机密钥。"
    );
  }
  return DEV_FALLBACK_SECRET;
}

/** 判断账号是否处于启用状态（兼容历史记录缺省字段，默认视为启用）。 */
function isAccountActive(account: StoredAccountRecord): boolean {
  return account.is_active !== false;
}

/** 校验磁盘中读取的账号记录结构是否完整。 */
function isStoredAccountRecord(value: unknown): value is StoredAccountRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "number" &&
    Number.isInteger(item.id) &&
    typeof item.username === "string" &&
    typeof item.display_name === "string" &&
    (item.role === "admin" || item.role === "tenant") &&
    typeof item.password_salt === "string" &&
    typeof item.password_hash === "string" &&
    Array.isArray(item.assigned_sites) &&
    typeof item.created_at === "string"
  );
}

/** 校验磁盘中读取的会话记录结构是否有效。 */
function isStoredSessionRecord(value: unknown): value is StoredSessionRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.token_id === "string" &&
    typeof item.account_id === "number" &&
    typeof item.expires_at === "string"
  );
}

/** 使用 scrypt 对明文密码与独立随机盐生成不可逆哈希。 */
function hashPassword(password: string, saltHex: string): string {
  return scryptSync(password, saltHex, 64).toString("hex");
}

/** 使用常量时间比对校验密码，防止时序侧信道探测。 */
function verifyPassword(
  password: string,
  saltHex: string,
  expectedHashHex: string
): boolean {
  const candidate = Buffer.from(hashPassword(password, saltHex), "hex");
  const expected = Buffer.from(expectedHashHex, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

/** 读取账号存储并在首次启动时初始化默认管理员与演示租户子账号。 */
function readAccountsStore(): StoredAccountRecord[] {
  const file = join(getAdminStoreDir(), "accounts.json");
  if (existsSync(file)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf-8"));
      if (!Array.isArray(parsed)) {
        throw new Error("accounts.json root is not an array");
      }
      return parsed.filter(isStoredAccountRecord);
    } catch (error) {
      console.error(
        "[admin-auth] 读取 accounts.json 失败:",
        error instanceof Error ? error.message : String(error)
      );
      throw new AdminHttpError(500, "账号存储数据异常，请联系系统管理员核查");
    }
  }

  const adminSalt = randomBytes(16).toString("hex");
  const tenantSalt = randomBytes(16).toString("hex");
  const adminPassword =
    process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD || "SiteForge@2026";
  const tenantPassword =
    process.env.SITEFORGE_BOOTSTRAP_TENANT_PASSWORD || "Tenant@2026";

  const initial: StoredAccountRecord[] = [
    {
      id: 1,
      username: "admin",
      display_name: "超级管理员",
      role: "admin",
      password_salt: adminSalt,
      password_hash: hashPassword(adminPassword, adminSalt),
      assigned_sites: [],
      created_at: new Date().toISOString(),
      is_active: true,
    },
    {
      id: 2,
      username: "demo_operator",
      display_name: "艾派克站点运营",
      role: "tenant",
      password_salt: tenantSalt,
      password_hash: hashPassword(tenantPassword, tenantSalt),
      assigned_sites: ["demo-industrial"],
      created_at: new Date().toISOString(),
      is_active: true,
    },
  ];

  if (
    existsSync(join(resolveWorkspaceRoot(), "workspaces", "huachen-laser"))
  ) {
    const huachenSalt = randomBytes(16).toString("hex");
    const huachenPassword =
      process.env.SITEFORGE_BOOTSTRAP_HUACHEN_PASSWORD || "Huachen@2026";
    initial.push({
      id: 3,
      username: "huachen_ops",
      display_name: "华辰激光海外运营专员",
      role: "tenant",
      password_salt: huachenSalt,
      password_hash: hashPassword(huachenPassword, huachenSalt),
      assigned_sites: ["huachen-laser"],
      created_at: new Date().toISOString(),
      is_active: true,
    });
  }

  atomicWriteJson(file, initial);
  return initial;
}

/** 原子持久化更新后的账号列表。 */
function writeAccountsStore(records: StoredAccountRecord[]): void {
  const file = join(getAdminStoreDir(), "accounts.json");
  atomicWriteJson(file, records);
}

/** 读取服务端有效会话表并自动清理过期记录，文件损坏时安全降级为空表。 */
function readSessionsStore(): StoredSessionRecord[] {
  const file = join(getAdminStoreDir(), "sessions.json");
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf-8"));
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed
      .filter(isStoredSessionRecord)
      .filter((s) => new Date(s.expires_at).getTime() > now);
  } catch (error) {
    console.warn(
      "[admin-auth] sessions.json 解析异常，已按空会话表安全降级:",
      error instanceof Error ? error.message : String(error)
    );
    return [];
  }
}

/** 原子写入服务端有效会话表。 */
function writeSessionsStore(records: StoredSessionRecord[]): void {
  const file = join(getAdminStoreDir(), "sessions.json");
  atomicWriteJson(file, records);
}

/** 对会话 ID 生成 HMAC-SHA256 签名令牌。 */
function signSessionToken(tokenId: string): string {
  const sig = createHmac("sha256", getSigningSecret())
    .update(tokenId)
    .digest("hex");
  return `${tokenId}.${sig}`;
}

/** 校验签名令牌并提取会话 ID。 */
function verifySignedToken(rawToken: string): string | null {
  const parts = rawToken.split(".");
  if (parts.length !== 2) return null;
  const [tokenId, providedSig] = parts;
  if (!tokenId || !providedSig) return null;
  const expectedSig = createHmac("sha256", getSigningSecret())
    .update(tokenId)
    .digest("hex");
  const a = Buffer.from(providedSig, "hex");
  const b = Buffer.from(expectedSig, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return tokenId;
}

/** 从请求头提取并校验当前 Bearer 会话的内部 token_id。 */
export function getSessionTokenIdFromRequest(
  req: Pick<Request, "headers">
): string | null {
  const header = req.headers.get("authorization") ?? "";
  const raw = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return raw ? verifySignedToken(raw) : null;
}

/** 将内部账号记录脱敏转换为前端可见会话档案。 */
function toSessionProfile(account: StoredAccountRecord): SessionProfile {
  return {
    id: account.id,
    username: account.username,
    display_name: account.display_name,
    role: account.role,
    assigned_sites: account.assigned_sites,
  };
}

/** 将内部账号记录脱敏转换为管理列表项，绝不暴露密码哈希或盐值。 */
function toTenantAccountItem(account: StoredAccountRecord): TenantAccountItem {
  return {
    id: account.id,
    username: account.username,
    display_name: account.display_name,
    role: account.role,
    assigned_sites: account.assigned_sites,
    created_at: account.created_at,
    is_active: isAccountActive(account),
    ...(account.last_login_at ? { last_login_at: account.last_login_at } : {}),
  };
}

/** 清理并读取指定登录键在滑动窗口内的失败时间戳列表。 */
function readRecentLoginFailures(key: string, now: number): number[] {
  const cutoff = now - LOGIN_THROTTLE_WINDOW_MS;
  const current = loginFailures.get(key);
  if (!current) return [];
  const active = current.filter((ts) => ts > cutoff);
  if (active.length === 0) {
    loginFailures.delete(key);
  } else if (active.length !== current.length) {
    loginFailures.set(key, active);
  }
  return active;
}

/** 记录一次登录失败，并限制内存映射规模防止恶意 key 泛洪。 */
function recordLoginFailure(key: string, now: number): void {
  const active = readRecentLoginFailures(key, now);
  active.push(now);
  loginFailures.set(key, active);
  if (loginFailures.size > LOGIN_THROTTLE_MAX_KEYS) {
    const oldestKey = loginFailures.keys().next().value;
    if (oldestKey) loginFailures.delete(oldestKey);
  }
}

/** 校验待分配站点标识均已注册，返回去重后的站点列表。 */
function normalizeAndValidateAssignedSites(
  assignedSites: string[],
  strictValidate: boolean
): string[] {
  const deduped = Array.from(
    new Set(assignedSites.map((s) => s.trim()).filter(Boolean))
  );
  if (!strictValidate || deduped.length === 0) return deduped;
  const known = new Set(listWorkspaceTenantIds(resolveWorkspaceRoot()));
  const unknown = deduped.filter((slug) => !known.has(slug));
  if (unknown.length > 0) {
    throw new AdminHttpError(400, `存在未注册的站点标识：${unknown.join("、")}`);
  }
  return deduped;
}

/** 验证账号密码、执行滑动窗口防爆破限流与停用拦截，并签发服务端受控会话令牌。 */
export function authenticateAccount(
  username: string,
  password: string,
  clientIp?: string
): LoginResult {
  const normalizedUsername = username.trim().toLowerCase();
  const throttleKey = `${normalizedUsername}::${(clientIp ?? "default").trim() || "default"}`;
  const now = Date.now();
  const recentFailures = readRecentLoginFailures(throttleKey, now);
  if (recentFailures.length >= LOGIN_THROTTLE_MAX_FAILURES) {
    throw new AdminHttpError(429, "登录尝试过于频繁，请稍后再试");
  }

  const accounts = readAccountsStore();
  const hit = accounts.find(
    (a) => a.username.toLowerCase() === normalizedUsername
  );
  if (!hit || !verifyPassword(password, hit.password_salt, hit.password_hash)) {
    recordLoginFailure(throttleKey, now);
    throw new AdminHttpError(401, "账号或密码错误");
  }
  if (!isAccountActive(hit)) {
    throw new AdminHttpError(403, "账号已停用，请联系管理员");
  }

  loginFailures.delete(throttleKey);
  hit.last_login_at = new Date(now).toISOString();
  writeAccountsStore(accounts);

  const tokenId = randomBytes(24).toString("hex");
  const sessions = readSessionsStore();
  sessions.push({
    token_id: tokenId,
    account_id: hit.id,
    expires_at: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
  });
  writeSessionsStore(sessions);

  return {
    access_token: signSessionToken(tokenId),
    profile: toSessionProfile(hit),
  };
}

/** 撤销当前 Bearer 会话令牌，实现即时登出失效。 */
export function revokeSessionFromRequest(req: Pick<Request, "headers">): void {
  const tokenId = getSessionTokenIdFromRequest(req);
  if (!tokenId) return;
  const sessions = readSessionsStore().filter((s) => s.token_id !== tokenId);
  writeSessionsStore(sessions);
}

/** 实时核验请求会话并回查最新账号角色、启停状态及站点授权。 */
export function requireSession(req: Pick<Request, "headers">): SessionProfile {
  const header = req.headers.get("authorization") ?? "";
  const raw = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!raw) {
    throw new AdminHttpError(401, "未登录或会话凭证缺失");
  }

  const tokenId = verifySignedToken(raw);
  if (!tokenId) {
    throw new AdminHttpError(401, "会话签名无效，请重新登录");
  }

  const session = readSessionsStore().find((s) => s.token_id === tokenId);
  if (!session) {
    throw new AdminHttpError(401, "会话已过期或已撤销，请重新登录");
  }

  const account = readAccountsStore().find((a) => a.id === session.account_id);
  if (!account) {
    throw new AdminHttpError(401, "关联账号不存在或已被停用");
  }
  if (!isAccountActive(account)) {
    throw new AdminHttpError(401, "账号已被停用");
  }

  return toSessionProfile(account);
}

/** 校验当前请求必须由系统超级管理员发起。 */
export function requireAdminSession(
  req: Pick<Request, "headers">
): SessionProfile {
  const profile = requireSession(req);
  if (profile.role !== "admin") {
    throw new AdminHttpError(403, "当前租户账号无权执行系统级管理操作");
  }
  return profile;
}

/** 后台任务继承提交人的管理员身份，每个外部阶段前回查账号，不持久化登录令牌。 */
export function requireTaskAdmin(username: string): void {
  const account = readAccountsStore().find((a) => a.username === username);
  if (!account || account.role !== "admin" || !isAccountActive(account)) {
    throw new AdminHttpError(403, "任务发起账号已失去管理员权限");
  }
}

/** 校验当前账号是否拥有目标租户站点的访问与操作授权。 */
export function requireSiteAccess(
  req: Pick<Request, "headers">,
  siteSlug: string
): SessionProfile {
  const profile = requireSession(req);
  if (profile.role === "admin") return profile;
  if (!profile.assigned_sites.includes(siteSlug)) {
    throw new AdminHttpError(403, `当前账号未被授权访问站点 "${siteSlug}"`);
  }
  return profile;
}

/** 预览授权仅在指定站点、版本及短期有效。凭证中不包含登录令牌和会话编号。 */
function previewSignature(scope: string, expires: number, id: string) {
  return createHmac("sha256", getSigningSecret())
    .update(JSON.stringify(["preview", scope, expires, id]))
    .digest();
}

/** 签发浏览器专用预览凭证。每次使用仍需回查会话和站点归属。 */
export function signPreview(
  req: Pick<Request, "headers">,
  slug: string,
  run: string
): string {
  requireSiteAccess(req, slug);
  const id = getSessionTokenIdFromRequest(req)!;
  const expires = Date.now() + 15 * 60 * 1000;
  return (
    expires +
    "." +
    previewSignature(slug + "/" + run, expires, id).toString("hex")
  );
}

/** 凭证不能跨版本使用，注销、账号停用或取消站点授权立即撤销预览。 */
export function checkPreview(
  token: string,
  slug: string,
  run: string
): boolean {
  if (!/^\d{13}\.[a-f0-9]{64}$/.test(token)) return false;
  const [time, signature] = token.split(".");
  const expires = Number(time);
  if (expires <= Date.now()) return false;
  const session = readSessionsStore().find((s) =>
    timingSafeEqual(
      Buffer.from(signature, "hex"),
      previewSignature(slug + "/" + run, expires, s.token_id)
    )
  );
  if (!session) return false;
  const account = readAccountsStore().find((a) => a.id === session.account_id);
  return (
    !!account &&
    isAccountActive(account) &&
    (account.role === "admin" || account.assigned_sites.includes(slug))
  );
}

/** 查询全部租户账号脱敏列表（仅管理员可调用）。 */
export function listTenantAccounts(): TenantAccountItem[] {
  return readAccountsStore().map(toTenantAccountItem);
}

/** 创建新的租户子账号并绑定授权站点。 */
export function createTenantSubAccount(
  input: CreateTenantAccountInput,
  options?: { validateSites?: boolean }
): TenantAccountItem {
  const accounts = readAccountsStore();
  if (
    accounts.some(
      (a) => a.username.toLowerCase() === input.username.toLowerCase()
    )
  ) {
    throw new AdminHttpError(409, `账号 "${input.username}" 已存在`);
  }
  const assignedSites = normalizeAndValidateAssignedSites(
    input.assigned_sites,
    options?.validateSites ?? false
  );
  const nextId =
    accounts.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  const salt = randomBytes(16).toString("hex");
  const record: StoredAccountRecord = {
    id: nextId,
    username: input.username,
    display_name: input.display_name.trim(),
    role: "tenant",
    password_salt: salt,
    password_hash: hashPassword(input.password, salt),
    assigned_sites: assignedSites,
    created_at: new Date().toISOString(),
    is_active: true,
  };
  accounts.push(record);
  writeAccountsStore(accounts);

  return toTenantAccountItem(record);
}

/** 更新账号的显示名称、授权站点、启停状态或重置密码，并执行自锁防护与会话即时撤销。 */
export function updateAccount(
  accountId: number,
  patch: UpdateAccountRequest,
  actorSession?: SessionProfile
): TenantAccountItem {
  const accounts = readAccountsStore();
  const target = accounts.find((a) => a.id === accountId);
  if (!target) {
    throw new AdminHttpError(404, "目标账号不存在");
  }

  const hasOtherFields =
    patch.display_name !== undefined ||
    patch.is_active !== undefined ||
    patch.new_password !== undefined;

  if (patch.assigned_sites !== undefined) {
    if (target.role === "admin") {
      if (patch.assigned_sites.length > 0 || !hasOtherFields) {
        throw new AdminHttpError(
          400,
          "超级管理员默认拥有全部站点权限，无需单独分配"
        );
      }
    } else {
      target.assigned_sites = normalizeAndValidateAssignedSites(
        patch.assigned_sites,
        true
      );
    }
  }

  if (patch.is_active === false) {
    if (actorSession && target.id === actorSession.id) {
      throw new AdminHttpError(400, "不能停用当前正在使用的登录账号");
    }
    if (target.role === "admin") {
      const otherActiveAdmins = accounts.filter(
        (a) => a.role === "admin" && isAccountActive(a) && a.id !== target.id
      );
      if (otherActiveAdmins.length === 0) {
        throw new AdminHttpError(400, "至少需保留一个启用状态的超级管理员账号");
      }
    }
  }

  let shouldRevokeAllSessions = false;
  if (patch.display_name !== undefined) {
    target.display_name = patch.display_name.trim();
  }
  if (patch.is_active !== undefined) {
    target.is_active = patch.is_active;
    if (patch.is_active === false) {
      shouldRevokeAllSessions = true;
    }
  }
  if (patch.new_password !== undefined) {
    const salt = randomBytes(16).toString("hex");
    target.password_salt = salt;
    target.password_hash = hashPassword(patch.new_password, salt);
    shouldRevokeAllSessions = true;
  }

  writeAccountsStore(accounts);
  if (shouldRevokeAllSessions) {
    writeSessionsStore(
      readSessionsStore().filter((s) => s.account_id !== target.id)
    );
  }

  return toTenantAccountItem(target);
}

/** 更新指定租户子账号的站点授权列表，实时生效。 */
export function updateTenantSubAccountSites(
  accountId: number,
  assignedSites: string[]
): TenantAccountItem {
  return updateAccount(accountId, { assigned_sites: assignedSites });
}

/** 删除租户子账号并同步撤销其所有活跃会话，禁止自锁或删除最后一个管理员。 */
export function deleteTenantSubAccount(
  accountId: number,
  actorSession?: SessionProfile
): void {
  const accounts = readAccountsStore();
  const target = accounts.find((a) => a.id === accountId);
  if (!target) {
    throw new AdminHttpError(404, "目标账号不存在");
  }
  if (actorSession && target.id === actorSession.id) {
    throw new AdminHttpError(400, "不能删除当前正在使用的登录账号");
  }
  if (target.role === "admin") {
    throw new AdminHttpError(400, "禁止删除系统超级管理员账号");
  }
  writeAccountsStore(accounts.filter((a) => a.id !== accountId));
  writeSessionsStore(
    readSessionsStore().filter((s) => s.account_id !== accountId)
  );
}

/** 站点删除后同步清理所有租户账号中对该站点的授权引用，返回受影响账号数。 */
export function removeSiteFromAccountAssignments(slug: string): number {
  const accounts = readAccountsStore();
  let updated = 0;
  for (const account of accounts) {
    if (!account.assigned_sites.includes(slug)) continue;
    account.assigned_sites = account.assigned_sites.filter((item) => item !== slug);
    updated += 1;
  }
  if (updated > 0) {
    writeAccountsStore(accounts);
  }
  return updated;
}

/** 当前登录账号自助修改密码：常量时间校验原密码，重置哈希并撤销本人其他会话。 */
export function changeOwnPassword(
  session: SessionProfile,
  currentPassword: string,
  newPassword: string,
  keepTokenId?: string | null
): { updated: true; revoked_other_sessions: number } {
  if (!newPassword || newPassword.length < 8) {
    throw new AdminHttpError(400, "新密码长度至少 8 位");
  }
  const accounts = readAccountsStore();
  const target = accounts.find((a) => a.id === session.id);
  if (!target || !isAccountActive(target)) {
    throw new AdminHttpError(401, "关联账号不存在或已被停用");
  }
  if (
    !verifyPassword(currentPassword, target.password_salt, target.password_hash)
  ) {
    throw new AdminHttpError(400, "当前密码不正确");
  }

  const salt = randomBytes(16).toString("hex");
  target.password_salt = salt;
  target.password_hash = hashPassword(newPassword, salt);
  writeAccountsStore(accounts);

  const sessions = readSessionsStore();
  let preservedTokenId = keepTokenId ?? null;
  if (!preservedTokenId) {
    const ownSessions = sessions
      .filter((s) => s.account_id === target.id)
      .sort(
        (a, b) =>
          new Date(b.expires_at).getTime() - new Date(a.expires_at).getTime()
      );
    preservedTokenId = ownSessions[0]?.token_id ?? null;
  }

  const remaining = sessions.filter(
    (s) => s.account_id !== target.id || s.token_id === preservedTokenId
  );
  const revokedCount = sessions.length - remaining.length;
  if (revokedCount > 0) {
    writeSessionsStore(remaining);
  }

  return { updated: true, revoked_other_sessions: revokedCount };
}

/** 构造统一成功 JSON 响应。 */
export function okJson<T>(data: T, status = 200) {
  const payload: ApiResponse<T> = { code: 0, message: "ok", data };
  return NextResponse.json(payload, { status });
}

/** 递归展开 Zod 联合校验问题，提取对运营人员可读的中文错误提示。 */
function formatZodErrorMessage(issues: ReadonlyArray<ZodIssue>): string {
  const flat: ZodIssue[] = [];
  const collect = (list: ReadonlyArray<ZodIssue>) => {
    for (const issue of list) {
      if (issue.code === "invalid_union" && Array.isArray(issue.unionErrors)) {
        for (const sub of issue.unionErrors) {
          collect(sub.issues);
        }
      } else {
        flat.push(issue);
      }
    }
  };
  collect(issues);

  const chineseIssue = flat.find(
    (issue) => /[\u4e00-\u9fa5]/.test(issue.message)
  );
  if (chineseIssue) return chineseIssue.message;

  const first = flat[0] ?? issues[0];
  if (!first) return "提交参数格式无效，请检查后重试";

  const field = first.path.length > 0 ? first.path.join(".") : "";
  const prefix = field ? `字段「${field}」` : "提交参数";

  switch (first.code) {
    case "invalid_type":
      return first.received === "undefined"
        ? `${prefix}不能为空`
        : `${prefix}类型不正确`;
    case "too_small":
      return `${prefix}长度或数量不足`;
    case "too_big":
      return `${prefix}长度或数量超出上限`;
    case "invalid_enum_value":
      return `${prefix}取值不在允许范围内`;
    case "invalid_string":
      return `${prefix}格式不正确`;
    case "unrecognized_keys":
      return "请求包含未支持的字段，请刷新页面后重试";
    default:
      return "提交参数校验未通过，请检查填写内容";
  }
}

/** 将业务、校验或鉴权异常统一转换为安全的中文 HTTP 响应，避免泄露底层堆栈或原始 JSON。 */
export function handleAdminApiError(error: unknown) {
  if (error instanceof AdminHttpError) {
    return NextResponse.json(
      { code: error.status, message: error.message, data: null },
      { status: error.status }
    );
  }
  if (
    error instanceof ZodError ||
    (error instanceof Error &&
      error.name === "ZodError" &&
      Array.isArray((error as { issues?: unknown }).issues))
  ) {
    const issues = (error as ZodError).issues;
    return NextResponse.json(
      { code: 400, message: formatZodErrorMessage(issues), data: null },
      { status: 400 }
    );
  }
  if (
    error instanceof SyntaxError ||
    (error instanceof Error && error.name === "SyntaxError")
  ) {
    return NextResponse.json(
      { code: 400, message: "请求体 JSON 格式错误", data: null },
      { status: 400 }
    );
  }
  if (error instanceof Error && error.message.startsWith("域名已分配")) {
    return NextResponse.json(
      { code: 409, message: error.message, data: null },
      { status: 409 }
    );
  }
  console.error(
    "[admin-api] 未预期服务端异常:",
    error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  );
  return NextResponse.json(
    { code: 500, message: "服务内部处理失败，请稍后重试", data: null },
    { status: 500 }
  );
}
