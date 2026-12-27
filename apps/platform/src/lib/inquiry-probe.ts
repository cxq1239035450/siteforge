/** @file 签名探测只能验证刚上线的版本。探测和正式询盘共用表单校验，独立留存回执。 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { LiveReport } from "@siteforge/contracts";
import type { TenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError } from "./admin-auth";
import { digest, writeJson } from "./build-files";
import { mailConfigured, sendInquiryNotice } from "./inquiry-mail";
import { deployment } from "./release-store";

export const probeHeader = "x-siteforge-probe";

/** 最短密钥不足时禁用主动提交。 */
export function probeEnabled() {
  return (process.env.SITEFORGE_PROBE_SECRET?.length ?? 0) >= 32;
}

/** 签名绑定完整请求、租户、版本、时间和一次性编号。 */
function signature(body: Record<string, string>) {
  return createHmac("sha256", process.env.SITEFORGE_PROBE_SECRET!)
    .update(JSON.stringify(Object.entries(body).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))).digest("hex");
}

/** 构造与真实表单字段相同的无客户信息探测。 */
export function createInquiryProbe(tenantId: string, locale: string, release: string) {
  if (!probeEnabled()) throw new Error("未启用询盘探测");
  const body = {
    tenantId, locale, fullName: "SiteForge delivery check", email: "probe@example.invalid",
    requirements: "SiteForge automated delivery test", company_website_fax: "",
    probe_id: randomUUID(), probe_release: release, probe_at: String(Date.now()),
  };
  return { body, signature: signature(body) };
}

/** 校验一次性凭据，仅向单独配置的测试邮箱发送确认码。 */
export async function acceptInquiryProbe(
  paths: TenantWorkspacePaths, body: Record<string, string>, provided: string | null, send = sendInquiryNotice,
) {
  const id = z.string().uuid().safeParse(body.probe_id);
  if (!probeEnabled() || !id.success || !provided || !/^[a-f0-9]{64}$/.test(provided) ||
      !/^\d{13}$/.test(body.probe_at) || Math.abs(Date.now() - Number(body.probe_at)) > 120_000 ||
      !timingSafeEqual(Buffer.from(signature(body), "hex"), Buffer.from(provided, "hex")) ||
      !body.probe_release || deployment(paths)?.active?.id !== body.probe_release) return null;

  const dir = join(paths.artifactsDir, "probes");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, id.data + ".json");
  const record = { release: body.probe_release, at: Date.now(), id: id.data };
  try { writeFileSync(file, JSON.stringify(record), { flag: "wx" }); }
  catch { return null; }
  let mail: LiveReport["mail"] = "not-configured";
  if (mailConfigured(body.tenantId, true)) {
    const code = randomUUID();
    try {
      await send(body.tenantId, id.data, code);
      writeJson(file, { ...record, code_hash: digest(code) });
      mail = "accepted";
    } catch { mail = "failed"; }
  } else if (process.env.SITEFORGE_TEST_INBOX) mail = "unconfirmed";
  return { ok: true, probe: id.data, release: body.probe_release, mail };
}

/** 管理员用最近一封测试邮件中的确认码证明收件箱已实际收到通知。 */
export function confirmProbeMail(paths: TenantWorkspacePaths, latest: LiveReport | undefined, code: string) {
  if (latest?.probe_id && latest.mail === "accepted" && z.string().uuid().safeParse(latest.probe_id).success) {
    try {
      const file = join(paths.artifactsDir, "probes", latest.probe_id + ".json");
      const record = JSON.parse(readFileSync(file, "utf8"));
      if (record.id === latest.probe_id && record.release === latest.release && Date.now() - record.at < 86_400_000 &&
          record.code_hash === digest(code)) {
        return { ...latest, mail: "confirmed" as const };
      }
    } catch { /* 对调用方统一返回确认失败 */ }
  }
  throw new AdminHttpError(409, "请使用最新一封测试邮件中的确认码，确认码 24 小时内有效");
}
