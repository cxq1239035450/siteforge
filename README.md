# SiteForge · 企业站点工作台

为运营人员提供三个工作区。选择站点后，从工作清单进入待处理项，查看依据和下一步。切换站点时重建当前页面的操作上下文。

| 工作区 | 主要操作 | 交接结果 |
| --- | --- | --- |
| 建站 | 录入企业资料 → 核对参数来源 → 分析参考页 → 生成多语言预览 | 企业档案、页面蓝图、托管站点清单 |
| SEO / GEO | 核对规范网址、语言回链、参数、问答和结构化数据 | 区分阻断、需核实、可优化和未检测项 |
| 长期维护 | 手动巡检、查看询盘、审核多语言 FAQ | 上次巡检记录、待审问答及已通过记录 |

[建站任务、审批与回退](docs/SITE-BUILD-P0.md) · [建站三种方案](docs/BUILD-OPTIONS.md) · [任务中心与联调记录](docs/TASKS.md) · [工作区架构](docs/ARCHITECTURE.md) · [KnowFrame 接入与技能](docs/KNOWFRAME.md)

## 本地使用

使用 Node.js 22 和 pnpm 10。首次初始化前，设置独立的 `SITEFORGE_AUTH_SECRET`、`SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD` 和 `SITEFORGE_BOOTSTRAP_TENANT_PASSWORD`。初始账号创建后，修改环境变量不会修改已有账号。

```powershell
pnpm install --frozen-lockfile
pnpm site:provision demo-industrial
pnpm dev:platform
```

访问 [本地工作台](http://localhost:3111) 或 [演示站中文预览](http://localhost:3111/sites/demo-industrial/zh)。开发模式的演示账号填充仅适用于未自定义初始凭据的本地示例。客户站点仍需单独配置域名、网络与部署。

本机运行 `pnpm infra:up` 后，用 `pnpm local:configure codex-cli` 或 `pnpm local:configure agy-cli` 选择引擎。分别运行 `pnpm dev:platform` 和 `pnpm worker:local` 可在切换时等在途任务结束再重载执行器。也可一次运行 `pnpm dev:stack` 同时启动 Web 和 Worker，切换后需重启该进程。运行 `pnpm local:check` 可检查两个 CLI 的登录、任务库、Redis、Worker 心跳与浏览器，无需调用模型。源码定制、区块锻造和自动运维的开关、权限与验收步骤见[部署与验收手册](docs/FORGE-OPS.md)。

[Velaire 双站样例](docs/velaire/README.md)收录了 Codex CLI 和 AGY CLI 用相同资料生成的两个完整工程、桌面与手机截图，以及无需模型账号的本地预览步骤。

## 复用 KnowFrame 服务

同级目录有 KnowFrame 时，可在 SiteForge 根目录选择联动启动。

```powershell
pnpm infra:up
pnpm check:knowframe
pnpm dev:knowframe
```

联动版默认访问 [SiteForge 控制台](http://127.0.0.1:3111)。首次启动需要 Docker。第一条启动独立 PostgreSQL 和 Redis，第二条检查本地配置，第三条同时启动控制台和 BullMQ 执行器。联动模式按白名单加载 KnowFrame 服务配置，默认使用专用 Bot「SiteForge 站点复核」。在「任务中心」查看历史、配额和连接状态。后台进入「智能复核」，选择建站、SEO / GEO 或长期维护。管理员确认后可执行分析、Bot 复核或联合任务。租户只能查看授权站点的结果。详见 [配置和验收说明](docs/KNOWFRAME.md)。

## 校验与批处理

```powershell
pnpm test
pnpm typecheck
pnpm build:platform
pnpm site:audit demo-industrial
pnpm site:maintain demo-industrial
```

- `site:clone <urlOrHtmlPath>` 分析配色和区块，仅输出建议。后台建站向导会保存生成时的蓝图。
- `site:build <tenantId>` 通过任务中心运行 1 个总控与 6 个角色，生成隔离候选。在企业画像中预览和验收，管理员批准后发布。
- `site:forge <新站> --from <已有站>` 使用选中的本机 CLI 执行独立源码建站。用 `site:forge-preview <站点>` 在回环端口测试静态导出。后台向导另有队列模式，保留版本与审批记录。队列验收通过后用 `pnpm site:forge-preview <站点> --candidate` 查看真实交互，预览询盘不会入库。
- `check:live <tenantId> [--lighthouse]` 对已授权域名检查正式版本、首页、robots、站点地图与可选签名询盘。手动探测不会回滚。
- `site:migrate-design <tenantId|--all>` 只读比对分层前后的编译清单。追加 `--apply` 后按站点写入 `dossier/structure.json` 和 `dossier/design.json`，保留旧蓝图与旧样式文件。详见[迁移与版本说明](docs/UPGRADE-FRAMEWORK.md#旧站迁移)。
- `site:provision <tenantId>` 沿用企业档案和已存蓝图在本地编译候选，不切换正式版本。
- `site:audit <tenantId>` 校验档案与清单，存在阻断时返回非零。传入完整网址时检查爬虫返回的单页 HTML。
- `site:maintain <tenantId>` 扫描清单链接并更新问答草稿。后台巡检另存最近一次摘要。
- `site:eject <tenantId>` 复验已获批准的正式版本，按运行编号保存至 `output-sites/<tenantId>/<runId>/site/`。现有导出内容与候选不一致时停止。

## 当前范围

任务状态和用量存入 PostgreSQL。Web 和多个 BullMQ Worker 需共享数据库、Redis、队列名及可原子重命名的私有工作区。账号和站点文件仍由一个 Web 实例写入。管理员可选择标准托管或独立源码交付，后者需要在独立域名部署。区块库只保存校验后的布局，复用时重新绑定目标站资料。

定时巡检、线上探测、故障回滚、签名询盘、SMTP 和 Lighthouse 按配置启用。托管正式站可单独开启第一方访客体验测量，按租户和版本报告最近 28 天的 LCP、CLS 和 INP。实验室测量与真实样本分开显示。测试邮件被服务器接收后，仍需收件人确认收件。演示数据仅供功能验证。
