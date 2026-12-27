import { VitalSampleSchema } from "@siteforge/contracts";
import { acceptVital, fieldConfigured } from "../../../lib/field-vitals";

/** 只收取已开启租户的签名页面数值，不接收任意性能日志或用户信息。 */
export async function POST(req: Request) {
  const headers = { "Cache-Control": "no-store" };
  const respond = (status: number) => new Response(null, { status, headers });
  const length = Number(req.headers.get("content-length"));
  if (!fieldConfigured()) return respond(404);
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
      !Number.isSafeInteger(length) || length < 1 || length > 1024 || req.headers.has("content-encoding")) return respond(400);
  const input = VitalSampleSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return respond(400);
  try { return respond(await acceptVital(req.headers, input.data) ? 204 : 403); }
  catch { return respond(503); }
}
