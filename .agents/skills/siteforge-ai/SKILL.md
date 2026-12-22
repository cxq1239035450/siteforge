---
name: siteforge-ai
description: 在 SiteForge 实现、调试或评估 Mastra 的 agy 或 Codex 站点分析、快照选择、结构化结果和幂等控制时使用。
---

# 按版本分析站点

先读 [接入说明](../../../docs/KNOWFRAME.md)，按 `packages/contracts/src/admin.ts` 的 ReviewRequestSchema 确定范围与模式。优先在本地快照或演示站复现。服务配置齐备不表示已发任务。

- 从 `apps/platform/src/lib/workspace.ts` 追踪检查编号。区分建站资料、SEO/GEO 和维护记录。只向模型传本次范围内的检查编号、标题、状态、汇总证据。禁止附加询盘正文、联系人、密钥、全量档案和客户端自由提示词。
- 沿 `apps/platform/src/lib/task-queue.ts` 和 `automation-review.ts` 检查服务端授权、站点互斥、数据版本及引擎配置版本。联动模式按本站、版本、范围、模式和服务配置复用排队、执行中或成功的记录。切换引擎、Bot 或工作流后不能沿用旧结论。修改提示词语义时同步更新复核协议版本。
- 对照 `packages/adapters/src/mastra.ts` 的创建、启动、轮询和超时取消。保留 plan 模式、关闭搜索、独立运行编号和 JSON Schema。远端执行权限需在服务端另行约束。禁止把超长任务写入共享文件。
- `AGENT_PROVIDER=codex-cli` 时由 `packages/adapters/src/codex-cli.ts` 调用本机 `codex exec`，调用方统一走 `agent.ts`。保留只读沙箱、`--ignore-user-config`、关闭搜索与命令工具、独立临时目录、环境变量白名单和 JSON Schema，不得改成加载用户配置或放开沙箱。
- 核对本次 reviewToken、唯一且有效的 checkId 以及字段长度。每一步重新核对授权和资料版本。变化时停止后续复核，提示刷新。模型输出只能展示为文字，站点更新和审批必须走现有人工流程。
- 对照 [任务中心](../../../docs/TASKS.md) 排查队列与数据库。先核对 PostgreSQL 的任务号、尝试号和执行器心跳，再查 BullMQ 投递。失败时先查已经成功的阶段与配额。使用 `pnpm test:queue` 验证重启恢复，真实联调会产生调用费用。
- 执行 `pnpm exec vitest run tests/mastra-bridge.test.ts tests/codex-cli.test.ts tests/automation-review.test.ts`，区分协议模拟、配置检查与真实服务实测。提交结论时注明模式、证据范围、版本、未验证事项。
