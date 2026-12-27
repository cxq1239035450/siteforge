/** @file 源码任务的引擎选择只在服务器开启本机 CLI 时生效。 */
import { getAgentStatus, withForgeProvider } from "@siteforge/adapters/src/agent";
import { ForgeProviderSchema, type ForgeProvider } from "@siteforge/contracts";
import { AdminHttpError } from "./admin-auth";

/** 非默认引擎必须已在服务器上显式配置，不能用请求开启未授权的本机程序。 */
export function forgeProviders(): ForgeProvider[] {
  const current = ForgeProviderSchema.safeParse(process.env.AGENT_PROVIDER?.trim());
  if (!current.success) return [];
  return ForgeProviderSchema.options.filter(provider => {
    if (current.data !== provider &&
      !(provider === "agy-cli" ? process.env.AGY_CLI_BIN : process.env.CODEX_CLI_PATH)?.trim()) return false;
    const state = withForgeProvider(provider, getAgentStatus);
    return state.configured && state.provider === provider;
  });
}

/** 校验任务绑定的引擎，重试、改版、视觉审稿都不允许静默切换。 */
export function withConfiguredForge<T>(provider: ForgeProvider | undefined, work: () => T): T {
  if (provider && !forgeProviders().includes(provider)) {
    throw new AdminHttpError(409, "此任务所选的 " + (provider === "agy-cli" ? "AGY CLI" : "Codex CLI") +
      " 不可用，请核对 Web 与 Worker 的本机引擎配置。");
  }
  return withForgeProvider(provider, work);
}
