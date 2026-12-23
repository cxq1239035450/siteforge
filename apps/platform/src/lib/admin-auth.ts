import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHmac,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import type {
  AccountRole,
  ApiResponse,
  CreateTenantAccountInput,
  LoginResult,
  SessionProfile,
  TenantAccountItem,
} from "@siteforge/contracts";

interface StoredAccountRecord {
  id: number;
  username: string;
  display_name: string;
  role: AccountRole;
  password_salt: string;
  password_hash: string;
  assigned_sites: string[];
  created_at: string;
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

/** 获取服务端令牌签名密钥，避免在客户端或日志暴露。 */
function getSigningSecret(): string {
  return (
    process.env.SITEFORGE_AUTH_SECRET ||
    "siteforge-local-dev-hmac-secret-do-not-use-in-prod-2026"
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
    return JSON.parse(readFileSync(file, "utf-8")) as StoredAccountRecord[];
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
    });
  }

  writeFileSync(file, JSON.stringify(initial, null, 2), "utf-8");
  return initial;
}

/** 持久化更新后的账号列表。 */
function writeAccountsStore(records: StoredAccountRecord[]): void {
  const file = join(getAdminStoreDir(), "accounts.json");
  writeFileSync(file, JSON.stringify(records, null, 2), "utf-8");
}

/** 读取服务端有效会话表并自动清理过期会话。 */
function readSessionsStore(): StoredSessionRecord[] {
  const file = join(getAdminStoreDir(), "sessions.json");
  if (!existsSync(file)) return [];
  const now = Date.now();
  const list = JSON.parse(readFileSync(file, "utf-8")) as StoredSessionRecord[];
  return list.filter((s) => new Date(s.expires_at).getTime() > now);
}

/** 写入服务端有效会话表。 */
function writeSessionsStore(records: StoredSessionRecord[]): void {
  const file = join(getAdminStoreDir(), "sessions.json");
  writeFileSync(file, JSON.stringify(records, null, 2), "utf-8");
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
  const expectedSig = createHmac("sha256", getSigningSecret())
    .update(tokenId)
    .digest("hex");
  const a = Buffer.from(providedSig, "hex");
  const b = Buffer.from(expectedSig, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return tokenId;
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

/** 验证账号密码并签发服务端受控会话令牌。 */
export function authenticateAccount(
  username: string,
  password: string
): LoginResult {
  const accounts = readAccountsStore();
  const hit = accounts.find(
    (a) => a.username.toLowerCase() === username.trim().toLowerCase()
  );
  if (!hit || !verifyPassword(password, hit.password_salt, hit.password_hash)) {
    throw new AdminHttpError(401, "账号或密码错误");
  }

  const tokenId = randomBytes(24).toString("hex");
  const sessions = readSessionsStore();
  sessions.push({
    token_id: tokenId,
    account_id: hit.id,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  writeSessionsStore(sessions);

  return {
    access_token: signSessionToken(tokenId),
    profile: toSessionProfile(hit),
  };
}

/** 撤销当前 Bearer 会话令牌，实现即时登出失效。 */
export function revokeSessionFromRequest(req: Pick<Request, "headers">): void {
  const header = req.headers.get("authorization") ?? "";
  const raw = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const tokenId = raw ? verifySignedToken(raw) : null;
  if (!tokenId) return;
  const sessions = readSessionsStore().filter((s) => s.token_id !== tokenId);
  writeSessionsStore(sessions);
}

/** 实时核验请求会话并回查最新账号角色及站点授权。 */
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

  return toSessionProfile(account);
}

/** 校验当前请求必须由系统超级管理员发起。 */
export function requireAdminSession(req: Pick<Request, "headers">): SessionProfile {
  const profile = requireSession(req);
  if (profile.role !== "admin") {
    throw new AdminHttpError(403, "当前租户账号无权执行系统级管理操作");
  }
  return profile;
}

/** 后台任务继承提交人的管理员身份，每个外部阶段前回查账号，不持久化登录令牌。 */
export function requireTaskAdmin(username: string) {
  const account = readAccountsStore().find(a => a.username === username);
  if (!account || account.role !== "admin") throw new AdminHttpError(403, "任务发起账号已失去管理员权限");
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
  return createHmac("sha256", getSigningSecret()).update(JSON.stringify(["preview", scope, expires, id])).digest();
}

/** 签发浏览器专用预览凭证。每次使用仍需回查会话和站点归属。 */
export function signPreview(req: Pick<Request, "headers">, slug: string, run: string) {
  requireSiteAccess(req, slug);
  const id = verifySignedToken(req.headers.get("authorization")!.slice(7).trim())!;
  const expires = Date.now() + 15 * 60 * 1000;
  return expires + "." + previewSignature(slug + "/" + run, expires, id).toString("hex");
}

/** 凭证不能跨版本使用，注销、账号停用或取消站点授权立即撤销预览。 */
export function checkPreview(token: string, slug: string, run: string) {
  if (!/^\d{13}\.[a-f0-9]{64}$/.test(token)) return false;
  const [time, signature] = token.split(".");
  const expires = Number(time);
  if (expires <= Date.now()) return false;
  const session = readSessionsStore().find(s => timingSafeEqual(Buffer.from(signature, "hex"),
    previewSignature(slug + "/" + run, expires, s.token_id)));
  if (!session) return false;
  const account = readAccountsStore().find(a => a.id === session.account_id);
  return !!account && (account.role === "admin" || account.assigned_sites.includes(slug));
}

/** 查询全部租户账号脱敏列表（仅管理员可调用）。 */
export function listTenantAccounts(): TenantAccountItem[] {
  return readAccountsStore().map((a) => ({
    id: a.id,
    username: a.username,
    display_name: a.display_name,
    role: a.role,
    assigned_sites: a.assigned_sites,
    created_at: a.created_at,
  }));
}

/** 创建新的租户子账号并绑定授权站点。 */
export function createTenantSubAccount(
  input: CreateTenantAccountInput
): TenantAccountItem {
  const accounts = readAccountsStore();
  if (
    accounts.some(
      (a) => a.username.toLowerCase() === input.username.toLowerCase()
    )
  ) {
    throw new AdminHttpError(409, `账号 "${input.username}" 已存在`);
  }
  const nextId =
    accounts.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  const salt = randomBytes(16).toString("hex");
  const record: StoredAccountRecord = {
    id: nextId,
    username: input.username,
    display_name: input.display_name,
    role: "tenant",
    password_salt: salt,
    password_hash: hashPassword(input.password, salt),
    assigned_sites: Array.from(new Set(input.assigned_sites)),
    created_at: new Date().toISOString(),
  };
  accounts.push(record);
  writeAccountsStore(accounts);

  return {
    id: record.id,
    username: record.username,
    display_name: record.display_name,
    role: record.role,
    assigned_sites: record.assigned_sites,
    created_at: record.created_at,
  };
}

/** 更新指定租户子账号的站点授权列表，实时生效。 */
export function updateTenantSubAccountSites(
  accountId: number,
  assignedSites: string[]
): TenantAccountItem {
  const accounts = readAccountsStore();
  const target = accounts.find((a) => a.id === accountId);
  if (!target) {
    throw new AdminHttpError(404, "目标账号不存在");
  }
  if (target.role === "admin") {
    throw new AdminHttpError(400, "超级管理员默认拥有全部站点权限，无需单独分配");
  }
  target.assigned_sites = Array.from(new Set(assignedSites));
  writeAccountsStore(accounts);

  return {
    id: target.id,
    username: target.username,
    display_name: target.display_name,
    role: target.role,
    assigned_sites: target.assigned_sites,
    created_at: target.created_at,
  };
}

/** 删除租户子账号并同步撤销其所有活跃会话。 */
export function deleteTenantSubAccount(accountId: number): void {
  const accounts = readAccountsStore();
  const target = accounts.find((a) => a.id === accountId);
  if (!target) {
    throw new AdminHttpError(404, "目标账号不存在");
  }
  if (target.role === "admin") {
    throw new AdminHttpError(400, "禁止删除系统超级管理员账号");
  }
  writeAccountsStore(accounts.filter((a) => a.id !== accountId));
  writeSessionsStore(
    readSessionsStore().filter((s) => s.account_id !== accountId)
  );
}

/** 构造统一成功 JSON 响应。 */
export function okJson<T>(data: T, status = 200) {
  const payload: ApiResponse<T> = { code: 0, message: "ok", data };
  return NextResponse.json(payload, { status });
}

/** 将业务或鉴权异常统一转换为安全的 HTTP 响应，避免泄露底层堆栈。 */
export function handleAdminApiError(error: unknown) {
  if (error instanceof AdminHttpError) {
    return NextResponse.json(
      { code: error.status, message: error.message, data: null },
      { status: error.status }
    );
  }
  if (error instanceof Error && error.message.startsWith("域名已分配")) {
    return NextResponse.json({ code: 409, message: error.message, data: null }, { status: 409 });
  }
  const message =
    error instanceof Error ? error.message : "服务内部处理失败，请稍后重试";
  return NextResponse.json({ code: 500, message, data: null }, { status: 500 });
}
