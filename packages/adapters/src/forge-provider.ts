/** @file 单次源码任务使用独立的异步上下文，避免并发 Worker 互相改写进程配置。 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { ForgeProvider } from "@siteforge/contracts";

const selection = new AsyncLocalStorage<ForgeProvider>();

/** 未指定任务引擎时沿用服务器默认值，普通 Agent 和 Mastra 不受影响。 */
export function selectedAgentProvider() {
  return selection.getStore() ?? process.env.AGENT_PROVIDER?.trim();
}

/** 在整个建站调用链中固定引擎，异步异常和并发任务均不会污染其他请求。 */
export function withForgeProvider<T>(provider: ForgeProvider | undefined, work: () => T): T {
  return provider ? selection.run(provider, work) : work();
}
