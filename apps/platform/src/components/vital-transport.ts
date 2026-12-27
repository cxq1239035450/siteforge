import type { VitalSample } from "@siteforge/contracts";

/** 只向当前站点发送指标，禁用跨地址重定向、Cookie 和页面地址。 */
export async function postVital(sample: VitalSample) {
  const response = await fetch("/api/vitals", {
    method: "POST", mode: "same-origin", redirect: "error", keepalive: true, credentials: "omit", referrerPolicy: "no-referrer",
    headers: { "content-type": "application/json" }, body: JSON.stringify(sample),
  });
  return response.status;
}
