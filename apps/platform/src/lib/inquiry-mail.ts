/** @file 询盘通知只包含站点和记录编号。地址与凭据由运维配置，不接受公开表单指定的收件人。 */
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { TenantWorkspacePaths } from "@siteforge/generator";
import { writeJson } from "./build-files";

const Notice = z.object({
  id: z.string().uuid(), attempts: z.number().int().nonnegative(), retry_at: z.number(),
}).strict();
const maxAttempts = 5;
const mailbox = z.string().email().max(254).refine(value => !/[\r\n,;<>]/.test(value));

/** 严格按部署方的租户映射选取通知地址。 */
function recipient(slug: string, test: boolean) {
  try {
    const table: unknown = JSON.parse(process.env.SITEFORGE_MAIL_TO || "{}");
    const to = test ? process.env.SITEFORGE_TEST_INBOX :
      table && typeof table === "object" && Object.hasOwn(table, slug) ? (table as Record<string, unknown>)[slug] : undefined;
    return mailbox.parse(to);
  } catch { return undefined; }
}

/** 未配置 TLS 邮件服务或收件人时保持本地归档模式。 */
export function mailConfigured(slug: string, test = false) {
  const env = process.env;
  const port = Number(env.SITEFORGE_SMTP_PORT || 465);
  return Boolean(env.SITEFORGE_SMTP_HOST && Number.isInteger(port) && port > 0 && port <= 65535 &&
    env.SITEFORGE_SMTP_USER && env.SITEFORGE_SMTP_PASS && mailbox.safeParse(env.SITEFORGE_SMTP_FROM).success &&
    recipient(slug, test));
}

/** SMTP 接受指令仅代表服务器已接收，不代表最终到达收件箱。 */
export async function sendInquiryNotice(slug: string, id: string, confirmation?: string) {
  const env = process.env;
  const test = Boolean(confirmation);
  const to = recipient(slug, test);
  if (!to || !mailConfigured(slug, test)) throw new Error("邮件通知未配置");
  const { createTransport } = await import("nodemailer");
  const port = Number(env.SITEFORGE_SMTP_PORT || 465);
  const transport = createTransport({
    host: env.SITEFORGE_SMTP_HOST, port, secure: port === 465, requireTLS: true,
    auth: { user: env.SITEFORGE_SMTP_USER, pass: env.SITEFORGE_SMTP_PASS },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  try {
    const info = await transport.sendMail({
      from: env.SITEFORGE_SMTP_FROM, to, messageId: "<" + id + "@" + env.SITEFORGE_SMTP_FROM!.split("@")[1] + ">",
      subject: "[SiteForge] " + slug + (test ? " 询盘投递测试" : " 有新询盘"),
      text: test ? "这是线上探测邮件，未创建客户询盘。请在该站点的运维面板输入确认码 " + confirmation :
        "站点 " + slug + " 收到一条询盘。请登录后台查看，记录编号 " + id + "。",
    });
    if (!info.accepted.length || info.rejected.length) throw new Error("SMTP 拒收");
  } finally { transport.close(); }
}

/** 在询盘落盘后创建不含个人信息的持久通知。 */
export function enqueueInquiryNotice(paths: TenantWorkspacePaths, slug: string, id: string) {
  if (!mailConfigured(slug)) return;
  writeJson(join(paths.artifactsDir, "mail-outbox", z.string().uuid().parse(id) + ".json"), {
    id, attempts: 0, retry_at: 0,
  });
}

/** 忽略半写入的临时文件，损坏的通知保留供排查。 */
function notices(paths: TenantWorkspacePaths) {
  const dir = join(paths.artifactsDir, "mail-outbox");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(name => /^[a-f0-9-]{36}\.json$/.test(name)).map(name => {
    const file = join(dir, name);
    try {
      const item = Notice.parse(JSON.parse(readFileSync(file, "utf8")));
      if (item.id + ".json" === name) return { file, item };
    } catch { /* 保留错误记录 */ }
    return { file, item: undefined };
  });
}

/** 只向后台返回积压量，不读取或返回客户正文。 */
export function outboxStatus(paths: TenantWorkspacePaths) {
  const all = notices(paths);
  const failed = all.filter(({ item }) => !item || item.attempts >= maxAttempts).length;
  return { pending: all.length - failed, failed };
}

/** 由持有租户调度锁的 Worker 分批投递，失败指数退避，达到上限后保留原记录。 */
export async function flushInquiryNotices(paths: TenantWorkspacePaths, slug: string, send = sendInquiryNotice) {
  if (!mailConfigured(slug)) return;
  let count = 0;
  for (const { file, item } of notices(paths)) {
    if (!item || item.attempts >= maxAttempts || item.retry_at > Date.now()) continue;
    try {
      await send(slug, item.id);
      rmSync(file, { force: true });
    } catch {
      writeJson(file, { ...item, attempts: item.attempts + 1, retry_at: Date.now() + 60000 * 2 ** item.attempts });
    }
    if (++count >= 10) break;
  }
}
