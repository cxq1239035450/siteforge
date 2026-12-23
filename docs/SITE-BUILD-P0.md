# SiteForge 建站任务和版本交付

在[控制台](http://127.0.0.1:3111)选择站点，打开「企业画像 → 建站版本与审批」。用「任务中心」查看队列和操作记录。服务初始化见[任务中心与联调](TASKS.md)。

## 1 个总控与 7 个角色

[总控](../apps/platform/src/lib/site-build-orchestrator.ts)依次执行下列职责，保存经过校验的检查点，编译隔离候选，必要时对特定问题返工。总控负责决策，角色数不代表模型调用次数。

| 阶段 | 角色标识 | 主要产出 |
| --- | --- | --- |
| AGT-01 | `fact-dossier-agent` | 区分款号、系列、带出处的规格、待核验项和联系方式 |
| AGT-02 | `reference-style-agent` | 新建时按输入解析参考站，重建时检查已存蓝图、路由和区块 |
| AGT-03 | `media-curator-agent` | 校验同款实拍图、文件摘要、来源页和重复绑定 |
| AGT-04 | `industry-architect-agent` | 按行业（服装、工业、通用）白名单与资料事实挑选最多 3 个专题页，写入蓝图 `industryPlan` |
| AGT-05 | `ia-cro-planner-agent` | 规划导航、首页和询盘路径，记录候选骨架、引擎与选择理由 |
| AGT-06 | `ui-forge-agent` | 编译页面、企业专属工程与样式，检查站点契约 |
| AGT-07 | `critic-qa-agent` | 独立复核，产生可定位的问题清单，复验返工结果 |

加入行业结构设计前封存的六步候选仍可复核与审批，但不能作为续跑的父版本，需完整重建。重编（rebuild）与对话优化沿用蓝图中已存的行业结构。

执行状态、契约校验和业务质量分开记录。每条问题有负责人、证据、后续动作及适用的页面或产品标识。最多自动返工两轮，新风险、增加的阻断、评分退步或无效契约会触发还原。无进展时停止。规格、联系方式、授权和人工原件核验不得由模型代签。

## 运行和恢复

- Web、独立执行器和命令行应使用同一工作区、数据库、队列命名空间、模型引擎及相关配置。选择本机 Codex 时统一设置 `AGENT_PROVIDER=codex-cli`。预览验收默认使用本机端口 3111，按需显式设置 `SITEFORGE_VERIFY_PORT`。
- PostgreSQL 负责状态、尝试号、用量、历史和并发限制。BullMQ 只携带租户与任务号。任务提交返回 HTTP 202。未配置数据库的旧文件模式仍可以同步生成隔离候选。命令行队列提交需要执行器心跳。
- 同站只能存在一个活跃建站任务，暂停仍占用该位置。在控制台暂停、继续、取消和重试。外部调用已产生的用量会保留。已取消任务不会切换正式站。
- 遇到进程中断，恢复时校验同站输入、角色顺序、模型配置、阶段内容和文件摘要。手动从某角色重跑会生成新的候选，复用可信的前置阶段，重算该角色及其下游。资料变化后请发起完整新任务。
- 本地命令需要有效管理员身份，可指定 `--actor`。首次运行后将下列 `$id` 改成实际的任务编号。建站命令不会批准发布。

```powershell
pnpm site:build nuoxi-arch
$id = '替换为本次运行 UUID'
pnpm site:build nuoxi-arch --task $id
pnpm site:build nuoxi-arch --inspect $id
pnpm site:build nuoxi-arch --verify $id
pnpm site:build nuoxi-arch --inspect $id --require-deliverable
pnpm site:build nuoxi-arch --parent $id --from ui-forge-agent
```

`--no-wait` 只用于提交。默认命令可以在任务完成但交付受阻时正常退出。Bot 或流水线应使用 `--require-deliverable` 并检查输出。退出码 0 表示满足本次命令要求，1 表示命令失败，2 表示严格模式未通过交付条件。`--rescore` 使用现有证据复算，`--verify` 会重新启动浏览器检查。模型和 Bot 复核的远程联调与建站角色执行分别记录，详见[任务中心](TASKS.md)。

## 预览、验收和发布

1. 在「查看建站历史」选择候选，点击「预览候选」。管理员和已分配本站的账号均可预览。服务端按站点、运行号和会话授予短时授权，每次访问重新检查权限。复制浏览器地址不会转移权限。候选禁止索引，试填询价只做本地验证。
2. 管理员运行浏览器验收。使用 Playwright 和本机 Edge，可按环境切换 `BROWSER_CHANNEL`。对所有语言的所有页面检查 SSR、内链、锚点、图片与表单。桌面和手机分别抽验代表款的真实选款与询价路径。报告中的交互数不等于全站页面数。
3. 正式放行要求源文件和候选未变化、验收证据匹配、交付分至少 85、没有阻断问题。管理员批准前会重新核验。首建站在审批前没有公开版本。重建旧站时固定旧版快照，候选失败、暂停、取消或被拒绝都不会覆盖正式页面。
4. 发布原子切换本站版本。管理员可回退到摘要匹配的上一正式版本。回退保留资料和建站历史。经过审批且复验有效的当前正式版才能导出到 `output-sites/<slug>/<runId>/site`。

| 接口 | 用途 |
| --- | --- |
| `POST /api/admin/sites/<slug>/build-run` | 管理员发起任务，可传 `request_id` 去重。指定角色时同时传 `parent` 和 `from` |
| `GET /api/admin/sites/<slug>/build-versions` | 已分配站点的历史，按 `?run=<uuid>` 获取详情，管理员可按 `?task=<uuid>` 查询任务 |
| `POST /api/admin/sites/<slug>/build-versions` | 请求体含 `action` 和 `run_id`。本站可预览 `preview`，只有管理员可 `verify`、`publish`、`rollback` |

## 私有材料和证据

- 每次运行保存在 `workspaces/<slug>/dossier/artifacts/builds/<runId>/`。检查 `journal.json`、`step-1.json` 至 `step-6.json`、`run.json` 和复验后的 `validation.json`。截图和浏览器结果位于 `browser/`。候选工程和企业档案位于该运行下的 `workspaces/<slug>/`。源资料、历史和验收目录均须保留在私有工作区。
- 正式指针位于 `dossier/artifacts/deployment.json`。请通过管理端操作。首次固定旧版只生成快照记录。未批准的候选不会成为正式版。
- 企业画像读取联系方式时，若原件含明确的联系页标题且文字层未给出邮箱，可用 Poppler 的 `pdftoppm` 在本机渲染整页，保留转曲小字。未安装时回退至原有页内图并提示复核。此项由「补充事实」发起，识别结果待确认，不会自动写入企业档案。
- 原件逐款复核使用 `dossier/catalog-review.json`。缺失时按实际资料补审，不从候选输出反向生成证明。
- 可选的 `dossier/highlights.en.draft.json` 仅供重建预览。字段 `source` 使用 [highlightRevision](../apps/platform/src/lib/catalog-repair.ts) 绑定租户、原段落和出处。`items` 为包含 `index`、`title`、`description` 的数组，只能替换旧系统的自动占位。草稿失配时不应用，草稿存在时禁止发布。人工复核后将认可的文案写回企业档案，移除草稿再重建。任何变更都会令旧候选过期。
- 服装新站将选款能力写入编译版本。标准版和目录版共用同一套搜索和三款对比组件，平台与独立工程保持一致。可在蓝图设置 `catalogFinder: false` 关闭标准版选款。

## 验收命令

```powershell
pnpm test
pnpm typecheck
pnpm build:platform
pnpm test:store
pnpm test:queue
pnpm test:staging nuoxi-arch $id
```

最后一项需要已完成浏览器验收的版本及可用的生产构建。若设置了 `SITEFORGE_NEXT_DIST_DIR`，使用与生产构建相同的目录。该命令在本机临时工作区检查实际 SSR、管理员和租户的登录权限、预览撤权、发布门禁、隔离询盘写入和 SEO/GEO 巡检，写入 `staging.json` 和 `seo-maintenance.json`。队列测试使用真实 PostgreSQL、Redis 和独立测试命名空间，外部模型与 Bot 使用受控测试端点。
