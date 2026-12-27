# KnowFrame 接入与验收

SiteForge 沿用同级目录 KnowFrame 的 Crawler Hub、Mastra 工作流和 Rakazo Tasks 协议。适配器在本仓库实现，运行时直接调用服务。两个项目各自管理站点、会话、数据库和文件。Bot 的职责是复核站点建议，不具备聊天群管理、自动发布或修改产品的权限。

## 启动

在 SiteForge 根目录执行。首次运行先按 [README](../README.md) 初始化本站账号和凭据。建议使用 Node.js 22.1 以上版本。

```powershell
pnpm infra:up
pnpm check:knowframe
pnpm dev:knowframe
```

- 开发和生产联动启动默认使用 [3111 端口](http://127.0.0.1:3111)，可用 `-p` 覆盖。
- [任务中心运行说明与真实联调记录](TASKS.md) 介绍数据库、队列、配额及专用 Bot。联动模式需要先启动独立 Docker 服务或配置本站专用数据库和 Redis。
- 配置检查仅验证本地必需字段及格式，缺少任何一项时退出码为 1。部分服务可单独启用。普通的 `pnpm dev:platform` 仍按原方式运行。
- 默认读取 `../KnowFrame/apps/server/.env` 和相应的 `.env.development`，生产启动读取 `.env.production`。进程环境优先，其次为指定环境文件，最后是基础文件。指定 `SITEFORGE_KNOWFRAME_ENV` 时只读取该文件和进程环境。生产运行前可设置 `$env:NODE_ENV = "production"` 校验目标配置。先运行 `pnpm build:platform`，再运行 `pnpm start:knowframe`。
- [启动器](../tools/knowframe.mjs) 从外部文件按白名单注入子进程，不导入 KnowFrame 的数据库、会话、存储、消息推送或其他供应商配置。换服务地址时请同时提供对应的密钥。生产建议向独立进程注入专用凭据，避免授予整个 KnowFrame 目录读取权限。
- 本地可用 `pnpm forge:knowframe audit demo-industrial` 验证 CLI 和本地清单。只有提交外部 URL、从参考站建站或管理员确认复核后才会调用相应服务。不要把带令牌的私有页面当作参考站。

| 能力 | 服务端配置 | 注意事项 |
| --- | --- | --- |
| Crawler Hub | `CRAWLER_PROVIDER=crawler-hub`、`CRAWLER_HUB_URL`、`CRAWLER_HUB_API_KEY` | 走单页 Firecrawl 任务与批次轮询。需要 rawHtml 或 html，单独提供 Markdown 时终止。 |
| 独立抓取 | `CRAWLER_PROVIDER=firecrawl`、`FIRECRAWL_API_URL`、`FIRECRAWL_API_KEY`，或显式选择 `direct` | 无提供方和服务地址时默认直连。远端失败不会自动降级。仅 CLI 的蓝图命令支持本地 HTML。 |
| Mastra | `AGENT_PROVIDER=mastra`、`MASTRA_API_URL`、可选 `MASTRA_API_KEY` | 引擎优先用 `MASTRA_ASSISTANT_ENGINE`，其次 `MASTRA_ENGINE`，默认 agy。可配置 `MASTRA_AGY_WORKFLOW_ID`、`MASTRA_CODEX_WORKFLOW_ID`，默认 agy-task、codex-task。 |
| 本机 Codex CLI | `AGENT_PROVIDER=codex-cli`，`CODEX_CLI_PATH`、`CODEX_CLI_MODEL`、`CODEX_CLI_REASONING`、`CODEX_CLI_TIMEOUT_MS` 和 `CODEX_CLI_CONCURRENCY` | 运行 `codex login status` 检查登录。解析与审稿通过独立临时目录、只读沙箱、标准输入和 JSON Schema 执行。关闭外部工具与用户配置。 |
| 本机 AGY CLI | `AGENT_PROVIDER=agy-cli`，可选 `AGY_CLI_BIN`（默认 `agy`）、`AGY_CLI_MODEL`、`AGY_CLI_EFFORT`（`none\|low\|medium\|high\|xhigh\|max`）、`AGY_CLI_TIMEOUT_MS`（默认 180000）、`AGY_CLI_CONCURRENCY`（默认 2）、`AGY_CLI_NO_SERVER`（可选 `1`） | 替代 Mastra 承担资料解析、品牌文案、多模态视觉审稿与智能复核分析阶段，同一进程只选择一个执行引擎，不会自动降级。需先在运行服务的账号下执行 `agy login`（`agy login --status` 核验登录）。每次任务在独立临时目录中以 `agy --mode plan --sandbox --disable-slash-commands --output-format json --json-schema <file> --print <prompt>` 运行：只读 plan 沙箱、禁用斜杠命令、隔离 `--add-dir` 图片与超长提示词目录、子进程环境变量严格白名单过滤。不可使用 `.cmd/.bat/.ps1` 垫片，请确保 `AGY_CLI_BIN` 指向原生 `agy`/`agy.exe` 可执行文件。 |
| Rakazo | `REVIEWER_PROVIDER=rakazo`、`RAKAZO_URL`、`RAKAZO_API_KEY`、`RAKAZO_SITEFORGE_BOT` | 联动启动默认使用已创建的「SiteForge 站点复核」，不再复用情报评分 Bot。普通启动需显式指定。 |

更换 Bot 可在启动前设置 `$env:RAKAZO_SITEFORGE_BOT = "已创建的站点复核 Bot 名称"`。独立 Bot 应仅按当前请求所附检查证据返回 JSON。原情报评分 Bot 可能仍按情报维度返回 pass 或 fail，这类结果会被拒收。不要放宽校验来适配旧结果。

## 证据如何流转

1. **建站**　管理员在「站点与建站工坊」分析公开参考网址。建站时重新抓取，保存蓝图和 `tenants/<slug>/reference.json` 中的最终来源、采集方式、时间及内容摘要。参考网页不能充当企业认证或产品参数依据。
2. **SEO / GEO**　在「SEO & GEO 审计」选择外部 URL 抓取。站点专属接口只把输入网址与爬虫报告网址一致、精确匹配本站规范网址、无查询参数和片段的单页摘要写入 `artifacts/html-audit.json`。存储页面网址摘要、清单摘要、采集时间、提供方、阻断和建议数量。编译内容变化后不再引用。外站、CLI 和旧版独立审计仅展示本次结果。爬虫可能返回渲染或清洗后的 HTML。抽检不证明全站可访问、已收录或被 AI 引用。
3. **长期维护**　在「自动化运维飞轮」手动巡检。检查链接、语言回链和待审 FAQ。回到「智能复核」查看七项规则检查，选择全部或单个方向。打开页面、刷新和导出快照均不向外部提交任务。
4. **分析和复核**　管理员可以只分析、只复核或先分析再复核。联合模式先运行 Mastra，校验站点版本与会话后将建议交给 Rakazo。服务端只发所选检查项的编号、状态、标题、汇总证据，以及联合模式中的分析建议。不会发送原始网页、租户标识、询盘、联系方式或会话密钥。Bot 只提供建议，运营人员需要回到对应模块核实和处理。
5. **结果与失效**　联动模式在 PostgreSQL 中保留历史任务、证据和结果。独立文件模式在每站 `artifacts/review.json` 只保留最近一次任务。运行号、版本、状态和经过校验的结论留在本站。联动模式下相同版本、复核配置、范围和模式复用执行中或成功的任务，同站并发的不同复核返回 409。检查数据、引擎或 Bot 变化后旧建议隐藏。失败可重试，联合复核失败时保留已验证的 Mastra 初稿和失败提示。

## 复核协议

`GET /api/admin/sites/{slug}/review` 仅限本站授权账号。返回当前快照与最近记录。只有管理员能发起 `POST`，请求体只接受 `revision`、`area` 和 `mode`。版本取自 GET 响应，范围为 all、build、seo-geo 或 maintain，模式为 mastra、bot 或 joint。调用端要同时检查 HTTP 状态与 `data.latest.state`，任务失败或过期不能当作通过。

以下为 Bot 回答示意。Mastra 省略 verdict。每阶段均需原样回传当次随机口令，示意值不可复用。

```json
{
  "reviewToken": "0123456789abcdef",
  "summary": "问答来源仍待核实。",
  "suggestions": [{ "checkId": "geo.sources", "action": "请对照已批准的产品说明书补全来源。" }],
  "verdict": "insufficient"
}
```

仅接受 consistent、revise、insufficient。逐项检查口令、检查编号、重复项、字段和长度。格式通过只能证明结果符合当前任务契约，不能证明结论真实。服务端不会把建议当作命令或审批凭据。Mastra 以 plan 模式运行并关闭搜索，远端工作流本身还需限制文件、工具和网络权限。远端爬虫应单独落实出站访问策略。

联动模式下由独立执行器异步复核，网页抓取仍同步返回。独立文件模式保持同步复核。单次执行等待上限 20 分钟。中断会停止本地等待，Mastra 尝试取消，Rakazo 仍可能在远端执行。重试前核查原任务状态，避免重复费用。

## 项目技能与验收

| 源自 KnowFrame | SiteForge 技能 | 回归入口 |
| --- | --- | --- |
| knowframe-intelligence | [采集与证据](../.agents/skills/siteforge-intelligence/SKILL.md) | `tests/crawler-bridge.test.ts` |
| knowframe-ai | [分析与编排](../.agents/skills/siteforge-ai/SKILL.md) | `tests/mastra-bridge.test.ts`、`tests/agy-cli.test.ts`、`tests/codex-cli.test.ts` |
| knowframe-review | [复核与审批](../.agents/skills/siteforge-review/SKILL.md) | `tests/rakazo-bridge.test.ts` |

`tests/automation-review.test.ts` 使用临时站点和模拟 HTTP 检查双角色、资料版本、跨站隔离、重复提交及错误回复。生产启用前用授权的公开演示页和专用 Bot 小范围验收，核对抓取 HTML、Mastra 输出、Bot 决议、失败提示、租户只读权限和费用。配置检查及模拟测试均不代表生产服务已经连通。

## 后续优化顺序

P0 的服务联调、专用 Bot、持久队列、计量与运行历史已实现，具体范围和限制见 [任务中心](TASKS.md)。

| 优先级 | 工作 | 验收条件 |
| --- | --- | --- |
| P1 建站 | 固定参考页快照版本、来源审核和生成前后差异 | 预览与建站来源变化时可比较，缺失来源的事实不能直接发布 |
| P1 SEO / GEO | 站点地图分层抽样、跨语言回链检查、真实搜索与性能指标 | 分开呈现清单、抓取、搜索收录、性能和引用证据，标出覆盖率与数据时间 |
| P1 长期维护 | 定时巡检、异常去重、负责人通知、审批后复验与回滚 | 同一问题只提醒一次，恢复后有记录，变更有版本可回退 |
