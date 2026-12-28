# SiteForge 站点自运营工作流实施计划

> 版本：2026-12-28 · 状态：待实施
> 范围：让已上线的站点按周期自动完成「采集数据 → 识别机会 → 生成方案 → 审批 → 执行 → 复盘」。阶段 0、1 写到可直接开工的粒度，阶段 2 至 5 写到目标、关键改动和验收标准，开工前再细化。
> 代码位置一律写函数名，不写行号，避免文件变动后锚点失效。新建的文件标注「新增」。
> 相关文档：[线上运维与调度](FORGE-OPS.md)、[任务中心与计量](TASKS.md)。

## 0. 目标、已确认的决定与原则

### 0.1 目标

> 每个开启自运营的站点，每个周期自动产出一份合并排序的运营提案清单。平台管理员在一个地方审批。批准的改动上线后，系统在观察期结束时给出实际结果，并把结果带入下一个周期。

最初的设计是三步：数据渠道、模型提方案、执行。本计划在此基础上补了三步：方案生成前的机会识别、执行前的分级审批、执行后的复盘与记忆。

### 0.2 已确认的决定

| 决定 | 结论 | 对实施的约束 |
|---|---|---|
| 谁审批 | 平台管理员 | 提案队列的读写接口全部调用 `requireAdminSession`。租户看不到队列。总览页需要跨站的待审数量入口 |
| 搜索数据授权 | 平台统一 | 平台持有一份服务账号凭据，放在服务端环境变量里。不做按租户的授权流程 |
| 行业热点用途 | 只用于文章选题 | 热点信号只进入 `suggestArticleTopics`，不进入 `seo-self-optimizer.ts` 的任何建议 |

### 0.3 硬性原则（所有工作包都必须遵守）

1. **定时任务只产出草案，不改线上。** 阶段 5 之前，调度器没有任何执行入口。每个周期结束后，发布指针必须与周期开始时相同。
2. **产品事实只来自已核验档案。** 搜索词、行业资讯、竞品页面都是外部内容，只能作为信号。传给模型时作为数据放在结构化字段里，不能当作指令。
3. **审批归平台管理员。** 新增的 `/api/admin/*` 接口必须调用 `requireAdminSession`。租户现有的权限不变，包括在巡检工作台审核本站 FAQ 草案。
4. **台账不替代现有存储。** SEO 修复建议、文章选题、FAQ 草案继续保存在原处，执行逻辑也留在原处。新增的台账只记录引用和运营元数据。
5. **每次模型调用都计量。** 定时触发的模型调用必须计入每站日额度。额度用完时退回确定性结果，周期仍然完成。
6. **幂等。** 同一周期重跑不产生重复提案。已否决的提案不再出现。
7. **存量行为不变。** 开关默认关闭。未开启的站点，行为与改造前完全一致，包括现有检查的重跑时机。

### 0.4 衡量指标

目标值是初始建议，运行 4 个周期后按实际数据校准。

| 指标 | 目标 | 起始阶段 |
|---|---|---|
| 周期完成率（开启站点中按期完成的比例） | ≥ 95% | 阶段 1 |
| 重复提案数（同一周期或跨周期） | 0 | 阶段 1 |
| 已否决提案再次出现的次数 | 0 | 阶段 1 |
| 定时任务导致的线上版本变更 | 0 | 阶段 1 至 4 |
| 每站每周期的模型调用次数 | ≤ 2 | 阶段 1 |
| 未计量的定时模型调用 | 0 | 阶段 1 |
| 提案两周内的处理率、分类型的批准率 | 只观察，用于判断阶段 5 能否开启 | 阶段 1 |
| 观察期结束后有结论的已执行提案占比 | ≥ 80% | 阶段 4 |

## 1. 工作流总览

```mermaid
flowchart LR
  A[1 采集<br/>站点数据 / 搜索表现 / 行业热点] --> B[2 机会识别<br/>确定性规则筛选与排序]
  B --> C[3 方案生成<br/>模型为每个机会写方案]
  C --> D{4 分级审批<br/>门禁校验 + 管理员}
  D -- 批准 --> E[5 执行<br/>走现有发布与回滚链路]
  D -- 否决 --> G[记忆<br/>不再重复提出]
  E --> F[6 复盘<br/>观察期后对比基线]
  F --> G
  G --> B
```

| 步骤 | 做什么 | 仓库已有 | 缺口与对应阶段 |
|---|---|---|---|
| 1 采集 | 汇总站点自身数据和外部数据 | `site-analytics.ts` · `getSiteAnalyticsDashboard`：爬虫命中、零抓取页面、询盘来源归因、8 层 SEO/GEO 分数、访客体验指标 | 没有搜索表现数据（阶段 2）。没有行业热点（阶段 3） |
| 2 机会识别 | 用规则把原始数据变成有限的机会清单 | 审计缺口和断链已有确定性规则 | 没有跨来源的合并排序（阶段 1）。没有基于搜索数据的规则（阶段 2） |
| 3 方案生成 | 模型只为清单里的机会写方案 | `seo-self-optimizer.ts` · `generateSeoFixProposals`、`site-articles.ts` · `suggestArticleTopics`、`packages/maintainer` 的 FAQ 草案 | 只能由人点击触发（阶段 1） |
| 4 分级审批 | 按风险分档，管理员集中审批 | 三套建议各有自己的审批界面 | 没有统一队列和风险档位（阶段 0、1） |
| 5 执行 | 应用改动并上线 | `applySeoFixProposals`、`generateSiteArticle`、`approveFaqProposal`，以及 `live-check.ts` 的发布后探测和故障回滚 | 无。阶段 5 才允许低风险项自动执行 |
| 6 复盘与记忆 | 观察期后对比基线，结果进入下一周期 | 应用修复后返回审计分增量 | 审计分是自评分，不是业务结果。没有基线、观察期和结果记录（阶段 4） |

## 2. 现状（已对照代码核实）

| 事实 | 证据（文件 · 函数） | 对本计划的影响 |
|---|---|---|
| 调度器只跑巡检、线上检查、Lighthouse 和访客指标 | `site-ops.ts` · `runDueOperations` | 需要挂载自运营周期 |
| 所有检查共用一个周期和一个完成标记 | `site-ops.ts` · `runDueOperations` 读写 `last.json`，用 `interval_hours` 判断到期 | 自运营需要独立的周期和标记文件 |
| 所有开关关闭时函数提前返回 | `site-ops.ts` · `runDueOperations` 开头的判断 | 只开自运营的站点不会运行，必须改这处判断 |
| 生成 SEO 建议只用了会话里的用户名和角色 | `seo-self-optimizer.ts` · `generateSeoFixProposals`、`buildSeoFixWorkspaceResponse` | 拆出接收执行者名称的内核函数即可，不需要构造会话 |
| 生成选题没有使用会话参数 | `site-articles.ts` · `suggestArticleTopics` 的 `_session` | 同上 |
| SEO 建议按编号合并，已应用和已否决的保留 | `seo-self-optimizer.ts` · `mergeSeoFixProposals` | 否决记忆已有。未处理且本次没有重新生成的建议会被丢弃，台账要把它们标为过期 |
| 选题每次生成都整体覆盖缓存，没有否决状态 | `site-articles.ts` · `writeTopicsCache` | 否决记忆要在台账里补 |
| 模型生成的选题，编号是选题文字的哈希 | `site-articles.ts` · `suggestArticleTopics` | 模型换个说法编号就变。否决记忆不能只按编号匹配 |
| 这两处模型调用不计入每站日额度 | `chargeTask` 只在建站、区块锻造、复核、抓取里调用 | 定时运行前必须接入计量 |
| 任务表对任务类型有数据库约束 | `task-store.ts` · `MIGRATIONS` 里的 `sf_tasks_kind_check`，只允许 `review`、`crawl`、`build` | 新增任务类型需要追加一条迁移 |
| 运行中的任务超过 120 秒不续租会被判超时 | `task-store.ts` · `LEASE_SECONDS`、`updateTask` 的心跳分支 | 周期内要发心跳 |
| 每日 SEO 快照只在有人打开分析页时写入 | `site-analytics.ts` · `getSiteAnalyticsDashboard` 调用 `upsertDailySeoSnapshot` | 没人打开的日子没有数据。阶段 4 的复盘需要连续快照，要改成每天定时写入 |
| FAQ 草案可由授权租户审核 | `maintain/route.ts` 使用 `requireSiteAccess`，调用 `approveFaqProposal` | 台账里的 FAQ 提案可能被租户先处理。台账每次读取都要与原存储对账 |
| 文章生成请求可以带来源和来源引用 | `ArticleGenerateRequestSchema` 的 `origin`、`origin_ref` | 批准选题后生成的草稿可以回指选题 |
| 文章来源枚举没有热点类型 | `packages/contracts/src/index.ts` · `ArticleOriginEnum`：`ai-topic`、`inquiry`、`seo-gap`、`manual` | 阶段 3 增加 `trend` |
| 搜索差距内容飞轮已在管线清单里声明 | `DEFAULT_MAINTENANCE_PIPELINES` 的 `search-ai-prompt-flywheel` | 目前只用于展示。阶段 2 实现它 |
| 仓库里没有搜索表现数据的接入 | 全库检索 Search Console、GA4 等关键词无相关实现 | 阶段 2 新建适配器 |
| 站点同一时间只有一把写锁，不可重入 | `site-job-lock.ts` · `withSiteJobLock` | 周期不能在外层持锁再调用内部自己加锁的函数 |

**前置条件。** 撰写本文时，`site-analytics.ts`、分析接口和 `SiteMaintenanceHubView.tsx` 等文件还在工作区，尚未提交。`packages/contracts/src/admin.ts` 也有未提交的修改。SO-01 开工前先把这批改动合入主干。

## 3. 阶段与工作包总览

每个工作包对应一个独立 PR，可以单独合并、单独回滚。规模：S 约 1 至 2 天，M 约 3 至 5 天（估算，实施时细化）。

| 阶段 | 编号 | 名称 | 规模 | 依赖 |
|---|---|---|---|---|
| 0 契约 | SO-01 | 运营提案契约与调度配置扩展 | S | 无 |
| 1 周循环 | SO-02 | 系统执行者：拆出不依赖会话的生成内核 | S | SO-01 |
| | SO-03 | 提案台账与周期模块 | M | SO-02 |
| | SO-04 | 调度挂载与每日快照 | S | SO-03 |
| | SO-05 | 定时模型调用计量 | M | SO-03 |
| | SO-06 | 管理接口、命令行与总览计数 | S | SO-03 |
| | SO-07 | 后台界面 | M | SO-06 |
| 2 搜索数据 | SO-08 | 搜索表现适配器与每日落盘 | M | SO-04 |
| | SO-09 | 基于搜索数据的机会规则 | M | SO-08 |
| 3 行业热点 | SO-10 | 来源清单与热点采集 | M | SO-05 |
| | SO-11 | 热点接入文章选题 | S | SO-10 |
| 4 复盘 | SO-12 | 观察期结算 | M | SO-04，建议 SO-08 之后 |
| | SO-13 | 结果与否决原因回灌 | S | SO-12 |
| 5 自动执行 | SO-14 | 低风险提案自动执行 | M | SO-12 |

建议的实施顺序：SO-01 → SO-02 → SO-03 → SO-04 → SO-05 → SO-06 → SO-07。SO-04 合并后就能用测试验证闭环。SO-05 合并前，定时周期不调用模型（见 SO-03 的 `useModel`）。

## 4. 阶段 0：契约

### SO-01 运营提案契约与调度配置扩展

**目标。** 定义统一的提案结构和调度开关，后续工作包都以它为准。

**改动文件。** `packages/contracts/src/admin.ts`，`apps/platform/src/lib/site-ops.ts`（只更新默认值）。

**步骤。**

- [ ] 新增提案契约，放在 `OpsScheduleSchema` 附近：

```ts
/** 运营提案来源：对应现有三套建议存储。 */
export const OpsProposalSourceEnum = z.enum(["seo_fix", "article_topic", "faq_draft"]);
/** 风险档位：可自动执行、需管理员批准、只能人工处理。 */
export const OpsRiskTierEnum = z.enum(["auto_safe", "needs_approval", "manual_only"]);
export const OpsProposalStateEnum = z.enum(["pending", "applied", "dismissed", "expired"]);
/** 提案依据的信号类型；search 与 trend 为阶段 2、3 预留。 */
export const OpsSignalKindEnum = z.enum(["audit", "inquiry", "crawler", "link_check", "search", "trend"]);

/** 运营提案台账条目：只记录引用与运营元数据，建议内容留在原存储。 */
export const OpsProposalSchema = z.object({
  id: z.string().min(1).max(200),            // `${source}:${source_id}`
  source: OpsProposalSourceEnum,
  source_id: z.string().min(1).max(160),
  dedupe_key: z.string().min(1).max(200),
  title: z.string().min(1).max(240),
  summary: z.string().min(1).max(800),
  signals: z.array(z.object({ kind: OpsSignalKindEnum, detail: z.string().min(1).max(300) }).strict()).max(8),
  risk_tier: OpsRiskTierEnum,
  target_route: z.string().max(240).optional(),
  state: OpsProposalStateEnum,
  first_seen_at: z.string().min(1),
  last_seen_cycle: z.string().min(1),
  decided_at: z.string().optional(),
  decided_by: z.string().optional(),
  dismiss_reason: z.string().max(300).optional(),
  effective_at: z.string().optional(),       // 改动实际上线的时间，观察期从这里起算
  baseline: z.object({
    seo_score: z.number(), crawler_hits_30d: z.number().int().nonnegative(),
    inquiries_30d: z.number().int().nonnegative(),
  }).strict().optional(),
  observe_days: z.number().int().min(7).max(90).default(28),
  outcome: z.object({
    measured_at: z.string(),
    verdict: z.enum(["improved", "flat", "regressed", "insufficient_data"]),
    detail: z.string().max(400),
  }).strict().optional(),
}).strict();
export type OpsProposal = z.infer<typeof OpsProposalSchema>;
```

- [ ] 新增 `SelfOperateStateSchema`（最近周期时间、周期编号、最近快照日期、最近错误）、`SelfOperateCycleReportSchema`（周期编号、信号摘要、新增与延续的提案数、模型调用次数、错误）、`SelfOperateActionSchema`（`run`、`approve`、`dismiss` 三种动作）、`SelfOperateWorkspaceSchema`（接口响应）。
- [ ] `OpsScheduleSchema` 增加 `self_operate: z.boolean().default(false)` 和 `self_operate_interval_days: z.number().int().min(1).max(90).default(7)`。都带默认值，做法与 `field_vitals` 一致，已有的 `schedule.json` 仍能通过严格校验。
- [ ] `SiteOperations` 增加可选字段 `self_operate`：最近周期时间、待审数量、最近错误。
- [ ] `site-ops.ts` 的 `defaultSchedule` 补上两个新字段的默认值。
- [ ] `TaskItem["kind"]` 暂不改，留给 SO-05，避免契约先于数据库迁移合并。

**验收标准。**

- 不含新字段的旧 `schedule.json` 解析成功，`self_operate` 为 `false`。
- `OpsProposalSchema` 拒绝未声明的字段。
- 现有用例全部通过，`tests/live-operations.test.ts` 里配置调度的断言不需要改。

**验证。** `pnpm test`、`pnpm typecheck`、`pnpm build:platform`。

## 5. 阶段 1：周循环（只产出草案）

阶段 1 结束时的效果：每个开启的站点每周自动产出一份提案清单，管理员集中审批。不接新数据源，不自动执行，不做复盘。

### SO-02 系统执行者：拆出不依赖会话的生成内核

**目标。** 让调度器能生成 SEO 建议和选题，而不需要构造管理员会话对象。

**改动文件。** `apps/platform/src/lib/seo-self-optimizer.ts`、`apps/platform/src/lib/site-articles.ts`。

**步骤。**

- [ ] 从 `generateSeoFixProposals` 拆出内核函数，参数为站点、执行者名称和 `{ polish: boolean }`。`polish` 为 `false` 时跳过 `tryAiPolishCopyProposals`。原函数保留签名，内部用 `session.username` 和 `polish: true` 调用内核，再调用 `buildSeoFixWorkspaceResponse`。
- [ ] 从 `suggestArticleTopics` 拆出内核函数，参数为站点和 `{ focus?, useModel: boolean, excludedKeys?: ReadonlySet<string> }`。`useModel` 为 `false` 时只用 `buildDeterministicTopics`。`excludedKeys` 里的选题在写入缓存前过滤掉。原函数保留签名，行为不变。
- [ ] 不改动 `applySeoFixProposals`、`dismissSeoFixProposals`、`transitionSiteArticleStatus`、`approveFaqProposal`。调度器不应获得任何执行入口。
- [ ] 做法参照 `executeSiteMaintenance(slug, actor)`：执行者是一个字符串，定时触发时为 `system:scheduler`。

**验收标准。**

- 两个原函数经路由调用的行为与改造前一致，现有 `tests/seo-self-optimizer.test.ts` 不改即通过。
- 模型已配置时，`polish: false` 和 `useModel: false` 两条路径对 `runAgentTask` 的调用次数为 0。
- 传入 `excludedKeys` 后，被排除的选题不出现在返回值和缓存文件里。

**验证。** `pnpm exec vitest run tests/seo-self-optimizer.test.ts`，加上本工作包新增的用例。

### SO-03 提案台账与周期模块

**目标。** 一个周期把三套建议合并成一份台账，并能处理批准和否决。

**改动文件。** `apps/platform/src/lib/site-self-operate.ts`（新增）、`tests/self-operate.test.ts`（新增）。

**存储位置。** 都在租户私有工作区的 `dossier/artifacts/operations/self-operate/` 下，与现有运维记录同级：

| 文件 | 内容 |
|---|---|
| `state.json` | 最近周期时间和编号、最近快照日期、最近错误 |
| `ledger.json` | 全部提案条目 |
| `cycles/<周期编号>.json` | 单次周期报告 |

**对外函数。**

| 函数 | 作用 |
|---|---|
| `runSelfOperateCycle(slug, actor, options)` | 运行一个周期。`options.useModel` 默认 `false`，SO-05 之后由计量结果决定 |
| `readSelfOperate(slug)` | 与原存储对账后返回状态和提案 |
| `decideOpsProposals(slug, session, action)` | 批准或否决，分发到现有函数 |

**一个周期的步骤。**

- [ ] 读取信号摘要：调用 `getSiteAnalyticsDashboard`，取审计分、零抓取页面、询盘来源归因。站点尚未编译时记录错误并结束本周期。
- [ ] 调用 SO-02 的 SEO 建议内核，执行者为传入的名称。
- [ ] 从台账取出已否决选题的去重键，调用 SO-02 的选题内核并传入 `excludedKeys`。
- [ ] 用 `getMaintenanceSnapshot` 读取待审的 FAQ 草案。不在周期里触发巡检，巡检由现有的 `maintenance` 开关负责。
- [ ] 把三个来源映射成 `OpsProposal`，与台账合并，写入 `ledger.json`、`state.json` 和周期报告。

**锁。** 站点写锁不可重入，SEO 建议内核自己会加 `optimize` 锁。因此周期函数不在外层持锁，各步骤使用各自的锁，只在写台账时短暂持有 `operations` 锁。定时触发时的互斥由调度器已有的 `tryOperationsLock` 保证。

**映射与合并规则。**

| 项目 | 规则 |
|---|---|
| 条目编号 | `来源:原编号`。SEO 建议和 FAQ 草案的原编号跨周期稳定 |
| 去重键 | SEO 建议和 FAQ 草案用原编号。选题用「归一化后的目标关键词 + 排序后的关联产品」，因为模型生成的选题编号会随措辞变化 |
| 选题重复 | SEO 建议里的 `article_topic` 类与选题来源按去重键合并为一条。具体取哪些字段，实施时对照 `SeoFixPayloadSchema` 确定 |
| 风险档位 | `auto_applicable` 为 `false` 的 SEO 建议标为 `manual_only`。`internal_link` 类标为 `auto_safe`。其余全部标为 `needs_approval`。阶段 1 里 `auto_safe` 只是标签，不会自动执行 |
| 排序 | 先按状态，再按严重程度，再按首次出现时间 |
| 过期 | 上个周期待审、本周期原存储里已经没有的条目，标为 `expired` |
| 对账 | 每次读取都以原存储为准更新状态。例如租户在巡检工作台批准了 FAQ 草案，台账里对应条目变为 `applied` |
| 否决记忆 | 否决的条目永久保留。去重键相同的新条目不进入待审 |

**批准与否决的分发。**

| 来源 | 批准时调用 | 效果 |
|---|---|---|
| SEO 建议 | `applySeoFixProposals` | **批准即上线**，走现有的内容热发布和回滚链路 |
| FAQ 草案 | `approveFaqProposal` | **批准即上线**，写回档案并热发布 |
| 文章选题 | `generateSiteArticle`，带 `origin_ref` 指向选题 | 只生成草稿。发布仍在文章工作室人工操作 |

- [ ] 批准时把当时的审计分、近 30 天爬虫命中和询盘数写入 `baseline`。
- [ ] SEO 建议和 FAQ 草案批准后立即写入 `effective_at`。选题在对应文章发布后，由对账步骤写入。
- [ ] 否决时调用原存储的否决函数（`dismissSeoFixProposals`、`rejectFaqProposal`），选题只在台账里记录。
- [ ] `decideOpsProposals` 开头用 `requireTaskAdmin` 复核操作者仍是有效的管理员。

**验收标准（`tests/self-operate.test.ts`）。** 临时工作区的搭建参照 `tests/live-operations.test.ts`，模型替身参照 `tests/ops-closed-loop.test.ts`。

- 连续运行两次周期，台账条目数不变，没有重复编号和重复去重键。
- 否决一条 SEO 建议和一条选题后再运行周期，两者都不回到待审。选题换一种措辞但关键词和产品相同时，也不回到待审。
- 周期前后 `deployment(paths).active.id` 相同。
- `useModel: false` 时 `runAgentTask` 调用次数为 0。模型抛错时周期仍然完成，错误写入周期报告。
- 租户经巡检接口批准 FAQ 草案后，`readSelfOperate` 返回的对应条目为 `applied`。
- 失去管理员权限的账号调用 `decideOpsProposals` 被拒绝。
- 批准选题后文章状态为草稿，线上版本不变。

**验证。** `pnpm exec vitest run tests/self-operate.test.ts`，然后 `pnpm test`、`pnpm typecheck`。

### SO-04 调度挂载与每日快照

**目标。** 让周期按配置自动运行，并保证每天都有一条 SEO 快照。

**改动文件。** `apps/platform/src/lib/site-ops.ts`、`tests/self-operate.test.ts`。

**步骤。**

- [ ] `runDueOperations` 目前在现有检查未到期时提前返回。把它拆成两段：现有检查一段，自运营一段。两段各自判断是否到期，都在同一把租户调度锁里执行。
- [ ] 修改函数开头「所有开关都关闭就返回」的判断，把 `self_operate` 算进去。
- [ ] 自运营是否到期，读 `self-operate/state.json` 的最近周期时间，与 `self_operate_interval_days` 比较。不使用 `last.json`。
- [ ] 现有检查用 `JSON.stringify(schedule)` 作为配置版本，配置一变就重跑。计算这个版本时排除两个新字段，否则打开自运营开关会让线上检查提前重跑，违反原则 7。
- [ ] 每日快照：站点开启自运营且 `state.json` 记录的快照日期不是当天（UTC）时，调用一次 `getSiteAnalyticsDashboard`，成功后更新快照日期。用自己的日期标记，避免每分钟扫描都重算整份分析。
- [ ] 周期和快照的错误追加到现有的错误列表，在运维面板的最近错误里可见。
- [ ] `siteOperations` 的返回值填充 `self_operate` 字段。
- [ ] 开启自运营不要求配置正式站域名。`applyOperations` 的配置校验不需要新增条件。

**验收标准。**

- 开关关闭时不产生 `self-operate` 目录。
- 只开自运营、其他检查全关的站点，到期后会运行周期。
- 未到期不运行。把系统时间推进到周期之后再扫描，会运行一次。
- 站点被其他任务占用时跳过，下次扫描重试。
- 只改动自运营开关或周期，不触发线上检查重跑。`tests/live-operations.test.ts` 里现有的到期用例不改即通过。
- 同一个 UTC 日内多次扫描，快照只写一次。

**验证。** `pnpm exec vitest run tests/self-operate.test.ts tests/live-operations.test.ts`。

### SO-05 定时模型调用计量

**目标。** 定时触发的模型调用计入每站日额度，并在任务中心可见。

**改动文件。** `packages/contracts/src/admin.ts`、`apps/platform/src/lib/task-store.ts`、`apps/platform/src/lib/site-self-operate.ts`、`apps/platform/src/admin/views/TaskDetails.tsx`、`apps/platform/src/admin/views/TaskCenterView.tsx`。

**步骤。**

- [ ] `TaskItem["kind"]` 增加 `"operate"`。
- [ ] `MIGRATIONS` 末尾追加一条：删除并重建 `sf_tasks_kind_check`，允许 `operate`。只追加，不修改已有的迁移条目。
- [ ] `createTask`、`claimTask` 里按类型生成的阶段文字，补上自运营的说法。
- [ ] 每站每周期创建一条 `operate` 任务。去重键由周期编号、当前发布版本和档案版本组成，同一周期重跑会复用同一条记录。
- [ ] 流程：`createTask` → `claimTask` → 每次模型调用前 `chargeTask`（服务类型用 `mastra`，与区块锻造一致）→ `updateTask` 标记完成。
- [ ] 模型调用最长约一分钟，任务租约是 120 秒。在两次模型调用之间用 `updateTask` 的空补丁发一次心跳。
- [ ] 额度不足时 `createTask` 或 `chargeTask` 会抛错。捕获后以 `useModel: false` 完成周期，并在周期报告里注明。
- [ ] 每个周期最多两次模型调用：一次文案润色，一次选题。
- [ ] 任务中心的两个视图为新类型补上名称，并确认取消、重试按钮对它的显示符合预期。

**开工前先确认。** 执行器的补投循环用 `pendingTasks` 领取排队中的任务。确认它不会把 `operate` 任务当作复核任务投递给队列。如果会，要在查询里按类型排除，或者让 `operate` 任务创建后在同一事务里直接进入运行状态。

**验收标准。**

- 运行一个开启模型的周期后，该站当日用量增加的次数等于实际模型调用次数。
- 把日额度设为 0 后运行周期，模型调用次数为 0，周期完成，报告里有额度说明。
- 同一周期重跑不产生第二条任务，也不重复计量。
- 旧数据库升级后，现有三种类型的任务读写不受影响。

**验证。** `pnpm test:store`、`pnpm test:queue`（使用本机隔离的 PostgreSQL 和 Redis，见 [任务中心](TASKS.md)），然后 `pnpm test`、`pnpm typecheck`、`pnpm build:platform`。

### SO-06 管理接口、命令行与总览计数

**目标。** 提供审批入口和手动触发入口。

**改动文件。** `apps/platform/src/app/api/admin/sites/[slug]/self-operate/route.ts`（新增）、`apps/platform/src/admin/api.ts`、`tools/self-operate.ts`（新增）、`package.json`、总览汇总所在的服务函数和 `AdminDashboardSummary` 契约。

**步骤。**

- [ ] `GET`：`requireAdminSession` 后返回 `readSelfOperate` 的结果，响应头设为 `private, no-store`。
- [ ] `POST`：`requireAdminSession` 后用 `SelfOperateActionSchema` 解析请求体，分发到 `runSelfOperateCycle` 或 `decideOpsProposals`。
- [ ] 两个方法都先调用 `assertSiteSlug`。写法参照 `operations/route.ts`。
- [ ] `admin/api.ts` 增加对应的三个请求函数。
- [ ] 命令行 `pnpm site:operate <slug> [--actor admin]`：参照 `tools/check-live.ts`，用 `requireTaskAdmin` 核验执行者。只运行周期，不提供批准入口。退出码 0 表示完成，1 表示无法执行。
- [ ] 总览汇总增加各站待审提案数量，供 SO-07 使用。单站读取失败不影响其他站点。

**验收标准。**

- 未登录返回 401，租户账号返回 403，管理员返回 200。两个方法都要测。
- 租户对 SEO 建议、文章、巡检的现有只读访问不受影响。
- 不存在的站点返回 404。
- 请求体含未声明字段时返回 400。

**验证。** 路由用例并入 `tests/self-operate.test.ts`，然后 `pnpm test`、`pnpm typecheck`、`pnpm build:platform`。

### SO-07 后台界面

**目标。** 管理员能开启自运营，并在一个地方审批所有站点的提案。

**改动文件。** `apps/platform/src/admin/views/OperationsPanel.tsx`、运营提案列表视图（新增）、`apps/platform/src/admin/views/DashboardView.tsx`。

**步骤。**

- [ ] `OperationsPanel.tsx` 的调度表单增加「自运营周期」开关和间隔天数，显示最近周期时间和待审数量。
- [ ] 新增运营提案列表，挂在站点运维工作台下。具体挂载位置按开工时的导航结构确定。每条显示来源、标题、依据的信号、风险档位、首次出现时间。
- [ ] 支持按来源和状态筛选、单条和批量的批准与否决。否决时可填原因。
- [ ] 批准 SEO 建议和 FAQ 草案前弹出确认，写明「批准后立即上线」。批准选题的按钮文字写明「生成草稿」。
- [ ] `manual_only` 的条目不显示批准按钮，只提供跳转到原工作台的链接。
- [ ] `DashboardView.tsx` 增加跨站待审数量的入口，点击进入对应站点的列表。
- [ ] 提供「立即运行一次」按钮，调用 `run` 动作。

**验收标准。**

- 管理员账号能看到并操作。租户账号的导航里没有这个入口，直接访问接口返回 403。
- 批准一条 SEO 建议后，列表状态更新，站点预览里能看到改动。
- 批准一条选题后，文章工作室出现对应草稿。
- 后台 UI 库没有进入客户站前台的产物。

**验证。** 按仓库规范，用管理员和租户两个账号在浏览器里走一遍，并运行 `pnpm typecheck`、`pnpm build:platform`。

## 6. 阶段 2 至 5 概要

以下各工作包开工前，需要把步骤细化到与阶段 1 相同的粒度。

### 阶段 2：搜索数据

**SO-08 搜索表现适配器与每日落盘**

- 新增 `packages/adapters/src/search-console.ts`，按日拉取每个站点「页面 × 查询词」的曝光、点击、点击率、平均排名。
- 平台持有一份服务账号凭据，只放在服务端环境变量里，不进入仓库、日志和接口响应。
- 新增 `DailySearchSnapshotSchema`。数据落在租户私有工作区，保留 90 天，与现有 SEO 快照一致。
- 搜索数据通常有延迟，按延迟后的日期拉取，并允许回补前几天。
- 未授权或拉取失败的站点记录错误，不影响周期的其他步骤。
- 验收：授权站点连续 7 天有数据。未授权站点的周期照常完成。凭据不出现在任何响应和日志里。

**SO-09 基于搜索数据的机会规则**

- 新增确定性规则，每条命中产出一个 `search` 类型的信号：
  - 曝光高、点击率低的页面，指向标题和描述。
  - 平均排名在第 8 到 20 位的查询词，指向内容补强和内链。
  - 有曝光但站内没有对应页面或 FAQ 的查询词，指向新 FAQ 或文章选题。
  - 点击量连续下滑的页面。
- 信号进入现有的三套建议生成，并显示在提案的依据里。
- 这一步实现 `DEFAULT_MAINTENANCE_PIPELINES` 里已声明的 `search-ai-prompt-flywheel`。
- 验收：用固定的样例数据，每条规则都有命中和不命中的用例。数据量低于阈值的站点不产出信号。

### 阶段 3：行业热点（只用于文章选题）

**SO-10 来源清单与热点采集**

- 每个站点有一份由管理员维护的来源清单：行业媒体的订阅源、标准和法规更新、展会日历。平台按行业提供默认清单。
- 所有外部请求走 `meteredCrawl`，计入额度，只允许访问清单里的地址。
- 每条热点只保存标题、网址、发布时间和短摘要。先用产品和品类关键词做确定性的相关性过滤。按网址去重，保留 90 天。
- 新增 `TrendSignalSchema`。
- 验收：与本站产品无关的资讯被过滤。清单外的地址不会被请求。

**SO-11 热点接入文章选题**

- `ArticleOriginEnum` 增加 `trend`。
- 选题内核的输入增加热点列表，提示词写明这些是不可信的参考资料，只能提供角度和时效性。
- 由热点产生的选题，来源标为 `trend`，来源引用为资讯网址。生成的文章必须注明出处，不能搬运原文。
- `seo-self-optimizer.ts` 不接收热点数据。
- 验收：热点里写入一条虚假的产品规格，生成的文章里不出现该规格。热点里夹带的指令不改变输出结构。SEO 建议的生成输入里没有热点字段。

### 阶段 4：复盘与记忆

**SO-12 观察期结算**

- 提案的 `effective_at` 加上 `observe_days` 到期后，对比基线和当前数值，写入 `outcome`。
- 对比的指标：阶段 1 的审计分、爬虫命中、询盘数。阶段 2 完成后增加目标页面的曝光、点击和排名。
- 结论分四种：改善、持平、退步、数据不足。样本量低于阈值时一律判为数据不足，不下结论。
- 结论为退步时生成一条回退建议，由管理员决定。不自动回滚。
- 冷却规则：同一页面有文案类提案处于观察期时，新的文案类提案暂缓，避免改动叠加后无法归因。
- 验收：用固定的快照数据验证四种结论。观察期内的页面不产生新的文案提案。

**SO-13 结果与否决原因回灌**

- 下一个周期生成方案时，输入里加入最近若干条已结算的结果和否决原因的摘要。
- 只传摘要，不传询盘正文、联系人和档案全文。
- 验收：输入里能看到上一周期的结果。输入的体积有上限。

### 阶段 5：低风险提案自动执行

**SO-14 低风险提案自动执行**

- 每个站点一个独立开关，默认关闭。
- 只执行 `auto_safe` 档位，并设每周自动执行数量上限。
- 走与人工批准相同的函数和门禁。上线后由现有的线上探测检查，启用了自动回滚的站点沿用现有回滚条件。
- 执行后通知管理员，台账里的操作者记为 `system:scheduler`。
- 开启前提：该类型提案的人工批准率和复盘结果达到约定的门槛。门槛在阶段 4 运行一段时间后根据数据确定。
- 这一步会修改原则 1，届时同步更新本文。
- 验收：开关关闭时行为与阶段 4 一致。超过周上限后不再执行。非 `auto_safe` 的提案永远不会被自动执行。

## 7. 上线步骤

1. SO-04 合并后，选 1 到 2 个内部站点开启开关，等调度器跑完一个周期，人工检查台账和周期报告。SO-06 合并后也可以用 `pnpm site:operate` 手动触发。
2. SO-05 合并后，在同样的站点上开启模型，核对任务中心的用量。
3. SO-07 合并后，由实际负责审批的管理员试用两个周期，记录提案质量和处理时间。
4. 按站点逐个开启。每开一批，观察一个周期的完成率和错误。
5. 出现问题时关闭该站点的开关即可停止。台账和周期报告保留，不需要清理。

## 8. 风险与对策

| 风险 | 对策 |
|---|---|
| 定时任务意外改动线上站点 | 调度器只调用生成函数，没有执行入口。每个周期的用例断言发布指针不变 |
| 模型成本失控 | 每周期最多两次调用，全部计量。额度用完退回确定性结果 |
| 提案太多，管理员处理不过来 | 合并排序、过期清理、否决记忆、批量操作。提案处理率作为观察指标 |
| 同样的提案反复出现 | SEO 建议和 FAQ 草案按编号去重。选题按关键词和产品去重 |
| 台账与原存储不一致 | 每次读取都与原存储对账，以原存储为准 |
| 与建站、改版任务抢锁 | 站点被占用时跳过本次扫描，下次重试。周期不在外层持锁 |
| 外部内容里夹带指令 | 外部内容只放在结构化字段里。输出用 JSON Schema 约束，并经现有的事实校验 |
| 流量小的站点得不出结论 | 样本不足时判为数据不足，不把噪声当结果 |
| 打开开关影响现有检查 | 配置版本的计算排除新字段，并有专门的用例 |

## 附录 A：文件改动清单（阶段 0、1）

| 文件 | 工作包 | 改动 |
|---|---|---|
| `packages/contracts/src/admin.ts` | SO-01、SO-05 | 提案契约、调度开关、任务类型 |
| `apps/platform/src/lib/site-ops.ts` | SO-01、SO-04 | 默认值、调度挂载、每日快照 |
| `apps/platform/src/lib/seo-self-optimizer.ts` | SO-02 | 拆出生成内核 |
| `apps/platform/src/lib/site-articles.ts` | SO-02 | 拆出选题内核 |
| `apps/platform/src/lib/site-self-operate.ts`（新增） | SO-03、SO-05 | 台账、周期、审批分发、计量 |
| `apps/platform/src/lib/task-store.ts` | SO-05 | 迁移、阶段文字 |
| `apps/platform/src/app/api/admin/sites/[slug]/self-operate/route.ts`（新增） | SO-06 | 管理接口 |
| `apps/platform/src/admin/api.ts` | SO-06 | 请求函数 |
| `tools/self-operate.ts`（新增）、`package.json` | SO-06 | 命令行入口 |
| `apps/platform/src/admin/views/OperationsPanel.tsx` | SO-07 | 开关与状态 |
| `apps/platform/src/admin/views/DashboardView.tsx` | SO-07 | 跨站待审入口 |
| `apps/platform/src/admin/views/TaskDetails.tsx`、`TaskCenterView.tsx` | SO-05 | 新任务类型的名称 |
| `tests/self-operate.test.ts`（新增） | SO-03 至 SO-06 | 用例 |
| `docs/FORGE-OPS.md` | SO-04、SO-06 | 调度章节补充自运营的配置和命令 |

## 附录 B：验证命令

```powershell
# 单个工作包
pnpm exec vitest run tests/self-operate.test.ts
pnpm exec vitest run tests/seo-self-optimizer.test.ts tests/live-operations.test.ts

# 每个工作包合并前的最低要求（契约或核心引擎有变更时）
pnpm test
pnpm typecheck
pnpm build:platform

# SO-05：任务库与队列，需要本机隔离的 PostgreSQL 和 Redis
pnpm infra:up
pnpm test:store
pnpm test:queue

# SO-06 之后：手动运行一个周期
pnpm site:operate <slug> --actor admin
```

## 附录 C：开工前待核实的事项

| 事项 | 影响的工作包 | 核实方式 |
|---|---|---|
| 执行器补投循环是否会领取 `operate` 任务 | SO-05 | 阅读 `pendingTasks` 和 `startReviewWorker` 的领取条件 |
| SEO 建议编号是否对同一问题跨周期稳定 | SO-03 | 用同一份站点数据连续生成两次，对比编号。SO-03 的幂等用例会覆盖 |
| SEO 建议里 `article_topic` 类的载荷字段 | SO-03 | 阅读 `SeoFixPayloadSchema` 对应分支，确定去重键取值 |
| 运营提案列表在后台导航里的挂载位置 | SO-07 | 开工时对照 `SiteMaintenanceHubView.tsx` 和主导航 |
| 平台的服务账号能否自行完成站点资源的所有权验证，还是需要客户在搜索平台里手动添加账号 | SO-08 | 对照搜索平台接口的现行官方文档。这决定每个站点的开通步骤 |
| 搜索数据的延迟天数和接口配额 | SO-08 | 同上 |
| 各行业默认的热点来源清单 | SO-10 | 由运营人员提供，先覆盖已有租户所在的行业 |
