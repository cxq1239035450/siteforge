import { z } from "zod";
import type { NextRequest } from "next/server";
import { ForgeProviderSchema, MaterialsDraftSchema, type ForgeRuntimeStatus } from "@siteforge/contracts";
import { forgeProviders } from "../../../../../lib/forge-providers";
import { getAgentStatus, probeAgentReadiness, withForgeProvider } from "@siteforge/adapters/src/agent";
import { workerPresence } from "../../../../../lib/task-queue";
import { AdminHttpError, handleAdminApiError, okJson, requireAdminSession } from "../../../../../lib/admin-auth";
import { assessMaterialsDraftReadiness } from "../../../../../lib/build-readiness";

const DraftReadinessInputSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/).default("preview-draft"),
  domain: z.string().url().default("https://preview.example.com"),
  locales: z.array(z.enum(["en", "zh", "vi"])).min(1).default(["en", "zh"]),
  default_locale: z.enum(["en", "zh", "vi"]).default("en"),
  materials: MaterialsDraftSchema,
});

/** 只返回执行条件和心跳数量，不发起模型请求，也不返回可执行文件或数据库地址。 */
export async function GET(req: NextRequest) {
  try {
    requireAdminSession(req);
    const agent = getAgentStatus();
    const selected = ForgeProviderSchema.safeParse(agent.provider);
    const { workers } = await workerPresence();
    const state: ForgeRuntimeStatus = {
      providers: forgeProviders(),
      default_provider: selected.success ? selected.data : undefined,
      agy: agent.provider === "agy-cli" && agent.configured,
      codex: agent.provider === "codex-cli" && agent.configured, workers,
      database: Boolean(process.env.SITEFORGE_DATABASE_URL?.trim()),
      redis: Boolean(process.env.SITEFORGE_REDIS_URL?.trim()),
    };
    if (new URL(req.url).searchParams.get("probe") === "1") {
      state.logins = Object.fromEntries(await Promise.all((state.providers ?? []).map(async provider => {
        const result = await withForgeProvider(provider, probeAgentReadiness).catch(() => undefined);
        return [provider, result?.status ?? "error"];
      })));
    }
    const res = okJson(state);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (error) { return handleAdminApiError(error); }
}

/** 管理员在正式提交新建站前，预检资料草稿的就绪度与缺口补料清单。 */
export async function POST(req: NextRequest) {
  try {
    requireAdminSession(req);
    const body = await req.json().catch(() => null);
    const parsed = DraftReadinessInputSchema.safeParse(body);
    if (!parsed.success) {
      throw new AdminHttpError(400, "资料草稿格式不正确，无法评估就绪度");
    }
    return okJson(assessMaterialsDraftReadiness(parsed.data));
  } catch (error) {
    return handleAdminApiError(error);
  }
}
