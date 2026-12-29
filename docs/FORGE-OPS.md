# SiteForge 建站、独立交付与线上运维

## 启动与权限

使用 Node.js 22、pnpm 10。在仓库根目录运行命令。把实际配置放入服务端环境或仅本机可读的 `apps/platform/.env.local`，示例键见 [环境模板](../.env.example)。不要提交凭据、工作区、验收截图或客户导出包。

| 需要做什么 | 使用的命令 | 前置条件 |
| --- | --- | --- |
| 开启普通后台 | `pnpm dev:platform` | 默认访问 [本机 3111](http://localhost:3111/) |
| 初次准备本地持久队列 | `pnpm infra:up` | Docker 可用，也可直接配置已有 PostgreSQL 和 Redis |
| 同时运行本地 Web 和独立 Worker | `pnpm dev:stack` | 读取本地环境和 `.env.siteforge-local`，默认只监听回环地址。不要与同端口的 Web 并行启动 |
| 核对本机源码建站环境 | `pnpm local:check` | 读取本机配置，自检 CLI 登录、PostgreSQL 任务表、Redis、Worker 心跳与 Playwright 浏览器 |
| 在其他节点只运行 Worker | `pnpm worker:platform` | 与 Web 共享数据库、Redis、队列名称和私有工作区 |
| 复用 KnowFrame | `pnpm dev:knowframe` | 单独读取指定服务端环境中的白名单键，详见[任务说明](TASKS.md) |

Web 对每次管理请求复核会话。只有系统管理员能创建工程、执行或审批改版、管理区块、下载源码、修改调度、主动发起探测及确认收件。租户只读被授权的站点与已获预览授权的内容。任务提交、重试和实际执行分别核验操作者、版本与配额。

开发登录页提供账号选择。选择账号会清空密码框，请使用当前密码或密码管理器。账号与站点授权不会随启动或建站自动重置。

## 商品原件复核

管理员进入标准站「企业画像 → 企业档案与核验事实 → 资料健康度与待补缺口 → 逐款核对原件」。这里读取企业源档案与原始上传资料，和建站预览分开管理。

1. 选择商品和对应原件。缺少资料时可先「补传原件」，支持单份 15 MiB 以内的 PDF、DOCX、XLSX、UTF-8 文本或栅格图片。同名文件不会覆盖，补传后需要重新核对。补传不会把图片自动绑定给商品。小型文本可直接对照，图片可以放大，其他文件请下载到本地核验。上传索引和生成的复核文件不会作为原件。原件的私有存放位置为 `workspaces/<slug>/dossier/raw/materials/`，产品实拍位于 `raw/media/`。
2. 从原件输入款号，无款号时输入完整品名，并填写可追溯的位置，例如页码、表格行或图号。核对品类、各语言名称与摘要、规格、属性及逐张产品图。错误或缺失的资料请先修正，不要用建站候选反证企业事实。
3. 保存本款确认。尚未签署时可撤回并继续。进度保存在本站私有工作区，记录账号和时间。源档案、原件、实拍图发生变化后，旧进度失效。多人同时操作时，后提交的过期版本需刷新后再核对。
4. 全部商品确认后，再核对联络方式和背书，签署整份目录。系统只更新源档案中确认的商品出处并生成 `catalog-review.json`，旧档案和旧复核记录保存在 `dossier/artifacts/catalog-review/history/`。记录使用内容摘要验证时效，属于平台内人工确认，不提供第三方数字签名。
5. 签署后重新建站，经过浏览器、质量与发布验收。签署和撤回均不切换线上站点。已有的旧格式记录继续按原契约校验，使用新面板重签时会另存旧记录。已签署的记录可撤回，撤回后需要重新逐款确认。

原件、图片、复核历史与企业联络信息仅限获授权的内部人员查看。定期按企业的资料保留要求备份和清理历史记录。

## 三种工作方式

### 标准建站与发布

在新建向导选择标准模式。[总控](SITE-BUILD-P0.md)按依赖调度六个角色，媒体探测在文案和架构并行处理前执行。最多两轮定向返工。旧七角色记录保留可读性。若希望在建站中使用浏览器截图，需开启 `SITEFORGE_IN_LOOP_BROWSER=1` 或在请求内开启，并让 Worker 在 `SITEFORGE_VERIFY_PORT` 访问本机预览服务。正式交付以版本绑定的验收证据为准。

```powershell
pnpm site:build <slug> --check-readiness
pnpm site:build <slug> --require-deliverable
pnpm site:build <slug> --verify <run-id> --require-deliverable
```

默认不发布。管理员可在版本面板批准，也可在建站或 `--verify` 时显式传入 `--require-deliverable --publish`。命令会复验资料、候选、质量和版本。自动流程不会替人确认规格或联系方式。退出码 2 表示严格交付条件未通过，1 表示执行失败。探测报错时请核对控制台的实际发布指针与回滚结果。

### AI 源码定制

源码站需要已登录且支持读图的 Codex CLI 或 AGY CLI。Web 和 Worker 需要为任务所选引擎配置相同的模型和运行模式，并使用相同的站点目录、数据库、Redis 和队列名。安装 pnpm 和可用的 Chromium 渠道，默认 `BROWSER_CHANNEL=msedge`。Mastra 可用于标准站或区块审稿。

本机首选以下步骤。已运行的平台无需重复启动。

```powershell
pnpm infra:up
pnpm local:configure codex-cli
pnpm dev:platform
# 在另一个终端运行
pnpm worker:local
```

- `pnpm local:configure` 会记录能找到的两个本机程序，命令参数决定默认引擎。管理员可以为每个源码任务单独选用 Codex CLI 或 AGY CLI。另一个引擎必须在服务端明确设置程序路径。未启用本机 CLI 的服务器不会响应切换请求。
- 任务记录保存引擎。规划、编码、审稿、返工、重试和选区改版均沿用所选引擎。改动全局设置前先确认旧任务已经结束。更新后的 `worker:local` 会监听服务端建站源码和本机配置，等在途任务结束再重载子进程。更换启动器本身时需重新启动一次。由父进程预置变量的 Web、`dev:stack` 和 `worker:platform` 需单独重启以更新配置。
- 本机命令从 `.env.siteforge-local` 读取独立容器的回环地址，写入受忽略的 `apps/platform/.env.local`。保留账号和自定义设置，若已有不同的数据库地址则停止。两套 CLI 均可指定原生程序绝对路径，分别使用 `CODEX_CLI_PATH`、`AGY_CLI_BIN`。通过 `codex login status` 和 `agy login --status` 核对服务账号。
- 本机生成的配置默认启用 `CODEX_FORGE_MODE=structured` 和 `AGY_FORGE_MODE=structured`。模型按约束返回完整文件，平台核对路径、链接、允许范围和缺失文件后写入临时工程。AGY 在结构化模式下按依赖顺序分批生成，每批返回一个或两个完整文件。队列会记录当前批次，并对每次实际模型调用分别检查权限和计量。配置为 `workspace-write` 时使用原生 CLI 写沙箱。两种方式均不跨引擎降级。
- 启动 Worker 后执行 `pnpm local:check`。只检查两个 CLI 的登录状态，不调用模型，不投递任务，不显示连接串。退出码 0 表示当前 CLI 及建站依赖可用，未选中的 CLI 缺失不影响退出码。切换后请在管理端再看一次所选引擎。自检进程不能判断另一个运行中的进程是否已重载。
- 通过 `CODEX_FORGE_MODEL`、`CODEX_FORGE_REASONING`、`CODEX_FORGE_TIMEOUT_MS` 调整 Codex 源码任务。AGY 使用 `AGY_FORGE_MODEL`、`AGY_FORGE_EFFORT`、`AGY_FORGE_TIMEOUT_MS`。解析和审稿沿用各自的 `*_CLI_*` 配置。

1. 以管理员身份在新建向导选「AI 源码定制模式」，选择已配置的引擎。向导检查 Web 所在机器的 CLI 登录状态、服务配置与 Worker 心跳。独立机器上的 Worker 需要分别核对登录。核对档案、语言与域名，填写设计要求并确认提交。可在任务中心查看阶段、耗时和计量。源码站和其他站点使用不同的 slug。
2. Worker 在临时目录生成源码，对受保护文件做指纹校验，安装依赖、类型检查和静态编译。编译错误最多自动修复三次。Playwright 在隔离的静态源中检查页面清单、链接、图片、文本溢出、控制台、联系方式和表单。关键页面使用 1440×900 和 375×812 两种视口。检查同时覆盖联系页、弹窗和询盘提交后出现的文案。回复时限必须能在经核对的公司介绍、服务优势或业务流程中找到依据，打样和交付周期不能替代回复承诺。先修复浏览器发现的问题，再调用多模态评审。浏览器有阻断或视觉分低于 85 分时，合计最多返工两轮。失败不会替换当前候选。
3. 在设计台选择带定位信息的模块，提交局部修改。完成后可检查变动文件并撤销最近一次改版。源码、底座或档案出现手工变更时拒绝覆盖。后台预览只允许平台选区脚本运行，表单不能写入客户记录。
4. 管理员点击「批准独立交付」，下载包含企业档案的源码 ZIP。仅打包验收范围内的工程，排除依赖、密钥、客户询盘和后台证据。解压后检查源码，使用 `pnpm install --frozen-lockfile --ignore-scripts`，再按部署方式运行 `pnpm build:static` 或 `pnpm build:standalone`。在独立域名部署。此操作不修改多租户 SSR 发布指针，不把候选路径当成生产地址。
5. 静态站如需回流通用询盘，在平台配置 `SITEFORGE_INQUIRY_ORIGINS`，域名须与批准时档案一致。构建静态站时将 `NEXT_PUBLIC_INQUIRY_ENDPOINT` 指向平台公开的 `/api/inquiries`，同时核对生成的表单使用这一变量。或反向代理同一路径并保留原始 Origin。只允许 POST JSON，必须带 tenantId、locale、fullName、email、requirements 与空蜜罐 company_website_fax。独立源码站不使用模板站的产品上下文。撤销授权会停止后续工程下载及平台回流，已下载的副本和外部服务器需单独管理。

#### 同资料新建与对照

在「建站与更新 → 新建与站点管理」打开「同资料建站」。资料来源可以是[内置 Velaire 示例](velaire/README.md)，也可以是本人提交并已完成的源码站。选择后点击「读取并核对资料」。原站的企业资料、图片、语言、域名和设计要求保持一致。每次读取都创建独立的临时上传副本，有效期为 24 小时。读取和对照不会调用模型。

选一个或两个引擎，为每个任务指定未占用的标识。提交后任务各自排队并计量。只有部分任务成功入队时，窗口会标出已排队项，可单独重试其余项。不会复制原站的审批记录，也不会发布。两个站都经过验收后，打开「源码站对照」，选择桌面或手机并同步滚动。页面可同步切换，专属频道可分别选择。首页、联系页、首款产品页有对应验收图片时可保存原分辨率对照图。

对照需要当前的验收快照，单独从 Git 检出的历史示例不含本机任务库或审批记录。缺少原始任务、来源属其他管理员或原件校验失败时，输入一致性显示「未核对」。旧版视觉分使用历史回执，额外的联系页文字检查不代表完整复验。

#### 自动恢复和人工重试

规划、结构化源码或审稿的只读调用遇到临时中断、缺文件或不完整结果时，单次执行最多局部重试两次。每次重新核对权限和额度。用户取消、未登录、权限不足或未获授权的写入不会触发此类重试。原生写沙箱不做局部重放。

当 Web 和 Worker 配置同一 `SITEFORGE_AUTH_SECRET` 时，队列会在当前任务私有目录保留已签名的 `forge-source.json`。暂停后继续执行或由原管理员重试失败的任务时，若站点、档案、引擎和模型版本一致，可从已生成源码继续。规划完成、双轮模式的首页阶段完成、AGY 每批输出完整和全站源码生成后均可保存检查点。AGY 分批任务只恢复已通过文件清单与完整性验证的批次，未完成的批次重新生成。恢复后仍需重新编译、双视口验收与视觉审稿。签名校验失败时，需在向导中完整重建。旧任务证据仍保留，恢复源码不会批准交付或发布。

模型生成的源码在构建期间会运行。生产环境使用低权限隔离执行器，限制网络出口和可读目录，避免与持有关键凭据的进程共享系统权限。CLI 目录沙箱、AST 检查与环境变量过滤不能替代操作系统隔离。

本地试验命令见[独立工程手册](AGENT-CODE-FORGE-RUNBOOK.md)。`pnpm site:forge <新站> --from <已有站> --scaffold-only` 只生成脚手架。`--build-only --vision` 只复查现有源码。`pnpm site:forge-preview <slug>` 默认监听 127.0.0.1 的 3020 端口。队列建站验收通过后可用 `pnpm site:forge-preview <slug> --candidate --port 3020` 加载本站当前候选，启动时验证静态文件摘要。预览表单校验字段后返回 preview 标记，不写正式询盘。

### 单区块锻造

在标准站的建站工作台打开区块锻造面板。可选取未匹配的参考区块或待补骨架作为提示，也可直接输入需求。选定首页、关于或联系页及产品、案例或证言数据。可选参考图为不超过 400 KiB 的 WebP。

生成与复核总共最多三轮。TypeScript AST、类型检查和样式白名单把候选约束为布局参数。受信任组件在两种视口渲染，未通过视觉检查或证据变动均无法批准。原始 TSX 不会在客户站运行。审批写入本站结构，需重新生成候选、验收与发布。提升为标准区块只共享布局。目标站采纳后从自己的档案绑定数据，不复制其他租户的照片与内容。托管 SSR 与独立导出复用同一渲染器。

## 正式站探测与故障回滚

以下开关默认不触发外部请求。实际配置中将示例站点和域名成对替换。每个域名使用完整 HTTPS 源，不能包含路径、端口、凭据或通配符。

```dotenv
SITEFORGE_LIVE_ORIGINS='{"sample":"https://www.example.com"}'
SITEFORGE_INQUIRY_ORIGINS='{"independent":"https://independent.example.com"}'
SITEFORGE_AUTO_ROLLBACK=0
SITEFORGE_SCHEDULER=0
SITEFORGE_WORKER_CONCURRENCY=3
```

- 仅托管正式版本参加版本探测。反向代理应保留客户 Host 和 `x-siteforge-live-check` 请求头，不缓存探测响应，并透传 `x-siteforge-release`。故障切换前先用 `pnpm check:live <slug>` 核对代理和版本头。SiteForge 内部根据租户注册表传递匹配的域名，反向代理只需保留原始 Host，无需自行添加 `x-siteforge-public-host`。命令仅复查，不执行回滚。返回 0 表示通过，2 表示检测到失败，1 表示无法执行。
- 已配置的站点在标准发布和内容发布切换后探测公开 HTTPS 首页、版本号、唯一 canonical、首页导航、robots 和 sitemap 全量网址。导航指向站内预览路径会报告故障。媒体链接仍可使用 `/sites/<slug>/media/`。默认只保留报告。启用 `SITEFORGE_AUTO_ROLLBACK=1` 后，仅在当前发布指针仍指向本次版本、上一版存在且摘要校验通过时恢复上一版。首次发布没有上一版会明确报告，切换后的版本继续在线。手动与定时复查均不切换版本。
- Web 与探测端设置相同的独立随机 `SITEFORGE_PROBE_SECRET`（至少 32 字符）后开启签名测试询盘。签名校验绑定时间、版本、租户、内容和一次性编号。探测回执独立保存，不进入客户询盘。未配置密钥时跳过此项。
- SMTP 需配置主机、端口、账号、密码、发件人和按租户映射的收件人。465 使用 TLS，其他端口要求 STARTTLS。真实询盘先归档，通知只携带站点和编号。每次每站最多处理 10 封，指数退避，最多尝试 5 次，失败记录保留待排查。进程在服务器接收后意外退出时可能重投。
- 探测邮件只发送至单独的 `SITEFORGE_TEST_INBOX`。SMTP 接收与收件箱确认分开记录。管理员在 24 小时内输入最近一次探测邮件的验证码才会标记已确认。未配置或尚未确认收件不会标记为已送达。
- Lighthouse 需要可信的本地 CLI 入口文件绝对路径 `SITEFORGE_LIGHTHOUSE_CLI`，可另设 `CHROME_PATH`。使用 `pnpm check:live <slug> --lighthouse`，或在运维面板单独检查。默认预算为首页 LCP ≤ 2500 ms、CLS ≤ 0.1、无障碍 ≥ 90 分。超时、最终网址不符或缺失指标会记录失败，不能代替真实用户的长周期 CWV/INP 统计。预算结果不触发自动回滚。

## 真实访客体验与预算

默认关闭。在已授权的托管正式域名上，Web 端需使用 PostgreSQL 和独立随机密钥 `SITEFORGE_VITALS_SECRET`（至少 32 字符）。管理员在「线上检查与定时任务」里勾选「采集正式站访客体验指标」并保存。启用前请核对站点的隐私告知和同意流程。首次启用后重新加载正式页面，代理需保留原始 Host 与 Origin，禁用含短效票据的 SSR 页面缓存。

- 使用 Next.js 的 `useReportWebVitals` 获取 LCP、CLS、INP。只接收同源、当前版本、一小时内的签名数值。每个文档每项指标只计一次。浏览器自动化、预览、主动探测及声明 DNT 或 GPC 的浏览器不参与采集。
- `/api/vitals` 不携带登录 Cookie 或 Referer。只记录按 UTC 日期分桶的指标次数，去重摘要独立保存。Worker 周期清理超过 65 分钟的摘要和超出统计窗口的数据。Web 服务器访问日志需按部署环境另行管理。
- 按当前租户与发布版本汇总最近 28 个 UTC 日的样本。每项指标独立达到 30 个样本才计算第 75 百分位。LCP 和 CLS 预算沿用站点设置，INP 默认 200 ms。毫秒值按整数记录，最长按 60 秒归桶。CLS 取三位小数，最大按 10 归桶。
- 真实样本随运维面板刷新汇总。启用定时调度后，超预算项也会写入本轮检查结果。报告仅反映已采集的本站流量，样本不足不会被判为达标，也不会触发发布回滚。

## 调度与多节点运行

Web 与 Worker 使用同一 PostgreSQL、Redis、`SITEFORGE_QUEUE_NAME` 及部署版本。多个节点使用相同的私有存储卷，确保独占创建、目录重命名及修改时间语义一致，设置正确的 `SITEFORGE_ROOT`。保留单个写入账号文件的 Web 实例。每个 Worker 默认并发 3，可调至 1–12。通过 Redis 心跳统计节点数量，任务尝试号和数据库租约避免已失效任务提交。站点写锁阻止同租户并发修改。

至少在一个 Worker 上启用 `SITEFORGE_SCHEDULER=1`。管理员在站点运维面板按站配置巡检、线上检查和 Lighthouse，周期为 1–720 小时。Worker 每分钟扫描，按租户申请 PostgreSQL 咨询锁。改动计划或切换发布版本会在下一次扫描重新检查。正式询盘通知由配置 SMTP 的 Worker 独立处理，无需开启周期巡检。

### 站点自运营周期与命令行

调度配置支持按站独立开启自运营周期（`self_operate`，默认 `false`）及间隔天数（`self_operate_interval_days`，1–90 天，默认 7 天）。开启自运营不要求配置正式站域名，调整这两个字段也不会重置或提前触发原有线上检查与 `operations/last.json`。

- 启用 `SITEFORGE_SCHEDULER=1` 后，开启自运营的站点每个 UTC 自然日自动采集一次 L1–L8 SEO 趋势快照（落盘至 `dossier/analytics/daily-seo.json`），并在到达间隔天数时运行自运营周期，汇总 SEO/GEO 修复建议、文章选题与维护飞轮 FAQ 草案，写入 `dossier/artifacts/operations/self-operate/` 下的 `state.json`、`ledger.json` 与 `cycles/<cycle_id>.json`。
- 定时周期仅产出提案草案与报告，绝不修改线上发布指针；定时模型调用经 `operate` 任务计入每站日额度，未配置任务数据库或当日额度耗尽时自动退回确定性规则完成周期，错误信息记录在 `self-operate/state.json` 并合并展示于运维面板。
- 管理员可通过命令行手动触发单站周期（校验管理员权限，只生成提案，不提供批准入口，退出码 `0` 表示完成、`1` 表示无法执行）：

```powershell
pnpm site:operate <slug> [--actor admin] [--use-model]
```

- 提案审批与否决仅限系统管理员在后台「站点维护 → 运营提案队列」（`/api/admin/sites/<slug>/self-operate`）集中操作。批准 SEO 修复或 FAQ 草案走既有热发布与回滚链路，批准文章选题仅生成草稿。

在工作区的 `dossier/artifacts/` 下查看 `operations/`、`mail-outbox/`、`probes/` 和各次建站证据。敏感档案请按企业保留政策单独备份和清理。

## 回归验证

- `pnpm test`、`pnpm typecheck`、`pnpm build:platform` 为基础检查。
- `pnpm test:live` 需要已构建的平台。与构建时使用相同的 `SITEFORGE_NEXT_DIST_DIR`。它在回环端口创建临时生产站，通过真实反向路由、SSR 与签名回执验证，再用缺页的地图触发回滚。不会访问示例域名或发信。如提供仅指向本机一次性 PostgreSQL 的 `SITEFORGE_TEST_DATABASE_URL`，还会在独立临时 schema 下核验正式页面的指标票据、去重、拒绝跟踪和关闭采集。
- `SITEFORGE_TEST_BROWSER=1` 开启浏览器用例，运行 `test:live` 时还会登录临时管理员与租户验证控制台。设置 `SITEFORGE_TEST_LIGHTHOUSE_CLI` 和 `CHROME_PATH` 可通过真实 Lighthouse CLI 检查回环端口的样例页，输出用于验证采集，不代表生产站预算结果。
- `pnpm test:mail` 仅连接本机临时 STARTTLS 接收器。要求支持 `tls.setDefaultCACertificates` 的 Node.js 和 OpenSSL，命令不在 PATH 时用 `SITEFORGE_TEST_OPENSSL` 指定位置。
- `SITEFORGE_TEST_FORGE_BUILD=1` 和 `SITEFORGE_TEST_INSTALL=1` 开启隔离安装、独立区块工程静态导出、连续编译与两轮视觉返工。模型返回使用固定样例。
- 队列验证只使用独立的测试 PostgreSQL 和 Redis。用 `pnpm test:store`、`pnpm test:queue` 测试租约、配额、Worker 和审批。开启浏览器用例时包含区块锻造。额外设置仅指向本机一次性服务的 `SITEFORGE_TEST_DATABASE_URL`、`SITEFORGE_TEST_REDIS_URL` 和 `SITEFORGE_TEST_FORGE_QUEUE=1`，运行 `pnpm exec vitest run tests/forge-flow.test.ts` 验证异步源码交付。
