---
name: siteforge-review
description: 在 SiteForge 接入 Rakazo Tasks、复核 Bot 建议、验证证据与租户权限、检查 FAQ 草稿审批或失效逻辑时使用。
---

# 复核结论与审批边界

先确定租户、当前账号、数据版本和任务阶段。检查 [接入说明](../../../docs/KNOWFRAME.md) 与 `apps/platform/src/app/api/admin/sites/[slug]/review/route.ts`。已授权租户可以读取本站结果。只有管理员可触发对外复核。读取报告不能触发外部任务。

1. 核对 `packages/adapters/src/rakazo.ts` 的任务 ID、状态、限流与追问。允许一次补充请求，禁止向新任务补发原始档案。停止本地等待不保证远端已取消。
2. 比对 `reviewToken` 与该阶段请求，检查编号只允许来自所选检查集。返回的检查编号不能重复。缺字段、口令错误、过期或跨站时拒绝采纳。不要把上游正文和令牌写到日志。
3. 分开记录 Mastra 初稿和 Bot 判断。verdict 仅允许 consistent、revise、insufficient。每项建议指出依据、待核实事实及目标工作区。证据不足时列出缺口。默认使用专用 Bot「SiteForge 站点复核」，不复用 KnowFrame 情报 Bot。若格式错误先核对 Bot 指令和任务编号，保留严格校验。
4. 区分复核完成与内容获批。即便结论一致，也只可让有本站权限的人核对 FAQ 原文和来源，通过原维护流程确认。过期草稿先重新巡检。复验清单、语言回链和待审数量。
5. 查询 [任务中心](../../../docs/TASKS.md) 的提交时证据与当前版本，历史建议仅供审计。服务连接检查不创建任务。只在已授权时使用真实联调命令。
6. 执行 `pnpm exec vitest run tests/rakazo-bridge.test.ts tests/automation-review.test.ts tests/workspace.test.ts`。覆盖未登录、未授权站点、角色差异、重复请求及中途变更。
