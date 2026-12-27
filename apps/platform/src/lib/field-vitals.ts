/** 仅对已授权且选择参与的正式版本统计第一方 Core Web Vitals。 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  OpsScheduleSchema, VitalNameSchema, type FieldVitalsReport, type OpsSchedule, type VitalName, type VitalSample, type VitalTicket,
} from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { resolveWorkspaceRoot } from "./admin-auth";
import { digest } from "./build-files";
import { configuredOrigin } from "./live-check";
import { deployment } from "./release-store";
import { recordVital, vitalPercentiles } from "./task-store";

const minimum = 30;
const maxAge = 3_600_000;

/** 独立签名密钥和数据库同时就绪才开放站点级开关。 */
export function fieldConfigured() {
  return Boolean(process.env.SITEFORGE_DATABASE_URL?.trim() && (process.env.SITEFORGE_VITALS_SECRET?.length ?? 0) >= 32);
}

/** 探测、浏览器预取和用户拒绝信号均不计入现场数据。 */
function allowed(headers: Pick<Headers, "get">) {
  return fieldConfigured() && headers.get("dnt") !== "1" && headers.get("sec-gpc") !== "1" &&
    !headers.get("x-siteforge-live-check") && !headers.get("next-router-prefetch") &&
    headers.get("purpose") !== "prefetch" && !headers.get("sec-purpose")?.includes("prefetch");
}

/** 渲染和接收时分别核验站点开关与当前版本，配置缺失时不影响页面响应。 */
function current(slug: string, host: string) {
  try {
    const origin = configuredOrigin(slug);
    if (!origin || new URL(origin).host !== host) return;
    const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
    const schedule = OpsScheduleSchema.parse(JSON.parse(readFileSync(join(paths.artifactsDir, "operations/schedule.json"), "utf8")));
    if (!schedule.field_vitals) return;
    const active = deployment(paths)?.active;
    if (active) return { release: active.id, origin };
  } catch { return; }
}

/** 绑定文档、来源、租户和版本，不复用管理端签名密钥。 */
function sign(ticket: Omit<VitalTicket, "signature">, origin: string) {
  return createHmac("sha256", process.env.SITEFORGE_VITALS_SECRET!)
    .update(JSON.stringify([origin, ticket.slug, ticket.release, ticket.at, ticket.nonce])).digest();
}

/** 正式 SSR 文档只签发短效指标票据，不传递账号、设备信息或页面路径。 */
export function issueVitalTicket(slug: string, headers: Pick<Headers, "get">, domain: string): VitalTicket | undefined {
  if (!allowed(headers)) return;
  const state = current(slug, headers.get("x-siteforge-public-host") || "");
  if (!state || state.origin !== domain.replace(/\/$/, "")) return;
  const ticket = { slug, release: state.release, at: Date.now(), nonce: randomUUID() };
  return { ...ticket, signature: sign(ticket, state.origin).toString("hex") };
}

/** 同源提交仅入统计桶，重复投递不增加样本总数。 */
export async function acceptVital(headers: Headers, { ticket, name, value }: VitalSample) {
  const host = headers.get("host")?.toLowerCase();
  const origin = headers.get("origin");
  if (!allowed(headers) || !host || origin !== "https://" + host ||
      (headers.has("sec-fetch-site") && headers.get("sec-fetch-site") !== "same-origin") ||
      ticket.at < Date.now() - maxAge || ticket.at > Date.now() + 30_000 ||
      !timingSafeEqual(sign(ticket, origin), Buffer.from(ticket.signature, "hex"))) return false;
  const state = current(ticket.slug, host);
  if (state?.release !== ticket.release || state.origin !== origin) return false;
  const bucket = name === "CLS" ? Math.min(10_000, Math.round(value * 1000)) : Math.min(60_000, Math.round(value));
  return recordVital(ticket.slug, ticket.release, name, bucket, digest([ticket.nonce, name]));
}

/** 只有达到样本量的指标才给出结论。不会把没数据解释成达标。 */
export async function fieldReport(slug: string, release: string, schedule: OpsSchedule): Promise<FieldVitalsReport> {
  const values = await vitalPercentiles(slug, release);
  const limits: Record<VitalName, number> = { LCP: schedule.max_lcp_ms, CLS: schedule.max_cls, INP: schedule.max_inp_ms };
  return {
    checked_at: new Date().toISOString(), release, days: 28, minimum,
    readings: VitalNameSchema.options.map(name => {
      const found = values.find(value => value.name === name);
      const budget = limits[name];
      const p75 = found && found.samples >= minimum ? found.p75 / (name === "CLS" ? 1000 : 1) : null;
      return { name, budget, samples: found?.samples ?? 0, p75,
        state: p75 === null ? "insufficient" : p75 > budget ? "over" : "within" };
    }),
  };
}
