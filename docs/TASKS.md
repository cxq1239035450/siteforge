# SiteForge 任务中心与真实联调

建站的六个角色、候选历史、断点续跑、浏览器验收、审批与回退见[建站任务和版本交付](SITE-BUILD-P0.md)。

## 启动和停止

使用本机 AGY CLI 或 Codex CLI 和持久队列时，可以用 `pnpm dev:stack` 启动本地 Web 与 Worker，无需 KnowFrame。多节点、定时巡检、SMTP、源码站与区块审批配置见[部署与验收手册](FORGE-OPS.md)。下文为 KnowFrame 联动示例。

在项目根目录运行。需要 Node.js 22、pnpm 10 和可用的 Docker Compose。已有 PostgreSQL 与 Redis 时也可以显式提供独立的 `SITEFORGE_DATABASE_URL` 和 `SITEFORGE_REDIS_URL`，跳过本地容器初始化。首次使用本站仍需按 [README](../README.md) 配置登录签名密钥和初始密码。

```powershell
pnpm install --frozen-lockfile
pnpm infra:up
pnpm check:knowframe
pnpm build:platform
pnpm start:knowframe --hostname 127.0.0.1 -p 3111
```

开发时可用 `pnpm dev:knowframe --hostname 127.0.0.1 -p 3111` 替代最后两条命令。已有实例占用 3111 时请换端口。不要同时在两个 Web 实例中修改站点文件。原 `pnpm dev:platform` 未提供数据库连接时保留文件模式和同步复核。

- [本地控制台](http://127.0.0.1:3111) 的「智能复核」用于提交，「任务中心」用于查看证据、阶段、历史版本、用量、成本和操作人。管理员可以取消、重试、检查连接和修改配额。未关联站点的参考页预览及旧版外网审计单独记入「平台公共采集」。
- [健康检查](http://127.0.0.1:3111/api/health) 在启用任务中心后检查站点目录、任务数据库和执行器心跳，故障返回 503。轻量存活检查仍在 `/healthz`。管理端「检查连接」只读探测 Crawler Hub 插件、Mastra 工作流（选用本机 CLI 时按引擎检查 `agy login --status` 或 `codex login status`，不调用模型）与 Rakazo 服务。若本站有匹配当前配置的成功 Bot 任务，探测会核对该任务号和完成状态。没有历史任务时只验证入口可达，不能推断 Bot 就绪。
- [本地容器](../compose.siteforge.yml) 使用独立卷，PostgreSQL 和 Redis 只绑定 127.0.0.1，首选 55436 和 56386 端口。首次运行可指定 `SF_PG_PORT` 和 `SF_REDIS_PORT`，省略时优先探测可用端口。初次启动生成随机密码并写入被忽略的 `.env.siteforge-local`，请妥善保存。不要把此文件提交到版本库。远端爬虫、Mastra 和 Rakazo 凭据通过 [KnowFrame 启动器](../tools/knowframe.mjs) 按白名单加载。服务调用使用已有凭据，专用 Bot 的指令与会话独立，凭据轮换和远端最小权限需在相应服务管理端配置。
- Web 默认带一个独立执行器。单独管理进程时先设置 `SITEFORGE_EXTERNAL_WORKER=1`，另行执行 `pnpm worker:knowframe`。Web、执行器使用相同的工作区、数据库、命名空间、引擎和 Bot 设置。停止时先结束应用和执行器，再运行 `pnpm infra:stop`，保留数据卷。

## 任务模型

沿用 KnowFrame 的 PostgreSQL、Redis、BullMQ 分工和队列默认策略。本站数据库与队列独立，未修改 KnowFrame 的数据、配置或任务。实现见 [任务库](../apps/platform/src/lib/task-store.ts)、[队列](../apps/platform/src/lib/task-queue.ts)、[任务中心](../apps/platform/src/lib/task-center.ts) 和 [抓取计量](../apps/platform/src/lib/metered-crawl.ts)。

| 使用场景 | 行为 |
| --- | --- |
| 建站 | `pnpm site:build <slug>` 提交 1 个总控与 6 个角色的建站任务，`--verify <runId>` 实测候选，`--inspect <runId> --require-deliverable` 区分任务完成与可审批。 |
| 创建复核 | 先在 PostgreSQL 写入任务和提交时的检查证据，执行器每 2 秒补投。Redis 只传租户和任务号。服务端重新验证管理员角色、版本和阶段权限。 |
| 去重 | 站点、内容版本、复核范围、模式及服务配置共同确定请求。相同请求复用执行中或已成功的记录。同站不同复核同时进行会返回 409。 |
| 执行 | 默认并发 3。每阶段核对口令与检查编号，保留已通过校验的 Mastra 结果。Bot 与模型的结论由人核实，不自动发布。 |
| 失败恢复 | 临时 429、502、503、504 等上游错误指数退避，起始 5 秒，最多尝试 3 次。执行器超过 120 秒未续租后由数据库补投，旧尝试不能覆盖新尝试。已确认的上一阶段可复用。 |
| 取消 | 排队取消阻止领取，运行中取消停止等待并拦截后续阶段。已经提交给服务端的任务可能继续执行，已产生的用量保留。 |
| 结果不确定 | 业务格式错误、权限失效和版本变化不会自动放行。远端已执行但本地未收到结果时不能保证外部恰好执行一次，重试前需要核对任务状态。 |
| 网页抓取 | 后台建站、蓝图预览、单页审计按一次逻辑抓取记账，轮询不另计。需要即时返回 HTML，仍采用同步调用和心跳记录，超时后标失败，不自动重新发起。独立离线 CLI 不进入后台租户账本。 |
| 历史与保留 | PostgreSQL 保存任务版本、检查摘要、结果、外部任务号、耗时依据和操作记录。控制台读取最近 50 条任务、10 条配置事件。Redis 成功任务保留 7 天且最多 1000 条，失败保留 30 天。任务历史不等同于整站发布回滚。 |

## 限额与成本

每站默认 100 次 / UTC 自然日，北京时间每天 08:00 切换日期。管理员可在 0 至 100 万之间调整限额，0 表示暂停新调用。爬虫、Mastra、Bot 按次单独定价，人民币单价最多六位小数。以行锁和事务校验额度，每次实际发起服务阶段前计量，失败和重试也可能计费。同一任务的轮询不重复计量。默认单价为 0，表示没有设置价格。预估金额不代表供应商账单或真实 Token 成本。

## 真实联调记录

2026-12-15 在本机隔离工作区运行。参考网址为 [Example Domain](https://example.org/)，企业档案为测试数据。未发送客户原件、询盘或登录令牌。测试没有发布站点或发送群消息。

| 步骤 | 本次结果 |
| --- | --- |
| 独立采集 | Hub 返回 HTTP 200，原始 HTML 2,373 字节，读取实际的 result.native.rawHtml。审计识别缺少 canonical。 |
| 带参考页建站 | 批次 `b_79bfbc08af44`，生成 10 个英中双语测试页面。 |
| PostgreSQL 与 BullMQ | 联合任务 `4883a119-2d62-408e-ac2b-8574a17345cc`，北京时间 15:07:42 排队，15:08:32 完成。 |
| Mastra | 运行 `siteforge-b9c1ba89-954a-4465-a09f-4b832e1b5191`，基于 7 项检查返回 5 条建议。 |
| Rakazo | 专用 Bot「SiteForge 站点复核」，任务 `cmxocu0dnjry5zvyted3xo1jj`，返回 5 条建议，判断为 consistent。口令、检查编号和结构均通过。 |
| 用量与重放 | 采集、分析、复核各 1 次。重复提交复用同一条记录。联调完成后清理临时站点与数据库 schema，不写入客户历史。 |

上述结论仅代表这组测试资料与本次服务状态。Bot 判断一致不能代替对企业资料、网页内容和实际搜索效果的人工核验。

## 回归与联调命令

```powershell
pnpm test
pnpm typecheck
pnpm build:platform
pnpm test:store
pnpm test:queue
```

后两条使用本机隔离数据库和队列，外部 HTTP 模拟。覆盖并发争抢、重复提交、重试、权限撤回、历史版本失效、配额、取消与重启恢复。执行 `pnpm smoke:knowframe` 会真实抓取公开示例页、调用 Mastra 和专用 Bot，可能产生服务费用。此命令只用于已授权的真实联调。

建站下一步见 [三种产品方案和验收标准](BUILD-OPTIONS.md)。
