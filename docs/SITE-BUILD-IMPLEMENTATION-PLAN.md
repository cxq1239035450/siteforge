# SiteForge 建站质量提升实施计划

> 版本：2026-12-28 · 状态：待实施
> 合并来源：[`SITE-BUILD-OPTIMIZATION-PLAN.md`](SITE-BUILD-OPTIMIZATION-PLAN.md)（就绪度门禁与评分可信度）和 [`MEDIA-AND-PAGE-DESIGN.md`](MEDIA-AND-PAGE-DESIGN.md)（素材与页面差异化），并吸收对后者的评审意见。两份原文档保留作背景材料；如有冲突，以本文为准。
> 代码位置一律写函数名，不写行号，避免文件变动后锚点失效。

## 0. 目标与原则

### 0.1 目标

> 就绪度检查通过后的第一次构建就是可发布版本；就绪度未通过时，系统在构建前一次性列出全部缺项，并说明可以怎样降级。页面结构按买家任务区分，而不是只换配色。图片自动修图、补图，但不制造证据。

### 0.2 硬性原则（所有工作包都必须遵守）

1. **不编造证据。** 产品、厂房、证书、客户案例只能使用已核验原件。生成图只能作为装饰或示意，并明确标注。
2. **存量站点不能因为改造而退化。** 每个工作包都要验证：现有 16 个标准编译站点的门禁结果，与改造前一致或更好。
3. **问题只有在有对应通过证据时才关闭。** 复验方式变了、返工没有产生变化、模型没有运行，都不能让问题消失。
4. **门禁和评分分开。** 门禁决定能不能发布，评分只用于排序和参考。
5. **先只读分析，再花钱生成。** 先确认真实缺口，再调用付费图片服务。
6. **权限沿用现有边界。** 新增 `/api/admin/*` 接口必须调用 `requireAdminSession` 或 `requireSiteAccess`；租户只能操作被授权站点的素材。

### 0.3 衡量指标

| 指标 | 目标 | 起始阶段 |
|---|---|---|
| 首次构建放行率（就绪度通过后） | ≥ 90% | 阶段 1 |
| 构建前补料轮次 | ≤ 1 轮 | 阶段 1 |
| 未分类（`other`）问题数 | 0 | 阶段 0 |
| 证据错误数（生成图误计实拍、SKU 错绑、原件被覆盖、未修复阻断被关闭） | 0 | 阶段 0 |
| 分类页实际结构种类（三个样本站） | ≥ 2 种，差异体现在操作路径或信息优先级 | 阶段 2 |
| 图片位置决策覆盖率（有明确处置结果的位置 ÷ 计划位置） | 100% | 阶段 3 |
| 自动分与人工复核分差距 | ≤ 5 分 | 阶段 4 |
| 发布后人工发现的阻断问题 | 0 | 阶段 5 |

## 1. 现状（已对照代码核实）

| 问题 | 证据（文件 · 函数） | 影响 |
|---|---|---|
| 缺资料要到构建中才发现 | `build-gates.ts` · `factGaps`、`mediaGaps` 在 `runSiteBuild` 内执行 | 构建跑完才得到 `blocked` |
| 问题分类依赖正则匹配中文 | `site-build-orchestrator.ts` · `BLOCKER_RULES`、`classifyFindings` | 文案一改分类就失效，问题掉进 `other` |
| 发布前复验丢失语义问题 | `build-versions.ts` 调用 `buildFindings` 时只继承 `photo-conflict`；编排器复验会带上视觉审查的问题 | 两条路径标准不一致，`llm-live-robotics` 的"机加工目录"问题被清空 |
| 实拍判定只看路径 | `material-media.ts` · `isRealPhotoAsset`、`countUniqueRealPhotos` | 生成的 JPG 会被当成实拍 |
| 零实拍时才阻断缺图 | `site-build-orchestrator.ts` · `filterBlockingFindings` | 迁移来源字段时，若存量图片全变"未知"，所有站点都会被阻断 |
| 自动评分偏高 | `STOREFRONT-REVIEW-2026-12-22.md`：自动分 100，人工复核 82 和 90 | 评分不可信 |
| 分类页结构完全相同 | 38 个分类页只有 1 种顺序（复算脚本见附录 B） | 模板感 |
| 编译器改变设计意图 | `compile/pages/category.ts` 有规格就插入对比表；`compile/layout.ts` 保留未列出的区块，主视觉固定排在最前 | 不同蓝图得到相同页面 |
| 新建站固定使用第 0 个设计变体 | `admin-service.ts` 调用 `architectWebDesignWithTelemetry` 时 `variation_index: 0` | 不同行业选型趋同 |
| 素材画像信息太少 | `contracts/src/index.ts` · `MediaProfileSchema` 只有 5 个字段 | 回答不了某页需要哪张图 |
| 前台没有响应式图片 | `packages/storefront-ui/src` 中没有 `srcset` 和 `<picture>`；仓库也没有图片处理库 | 无法分别为桌面和手机裁切 |
| 产品结构化数据直接用详情主图 | `compile/pages/product.ts`、`forge-scaffold.ts` 生成 Product JSON-LD 的 `image` | 合成图被绑定为主图后会进入结构化数据 |
| 浏览器实测靠人工触发 | `browser-check` 问题为 `auto_fix: false`；开发模式下 hydration 不稳定 | 验收慢、结果不稳定 |

## 2. 阶段与工作包总览

每个工作包（WP）对应一个独立 PR，可以单独合并、单独回滚。规模：S 约 1–2 天，M 约 3–5 天，L 约 1–2 周（估算，实施时细化）。

| 阶段 | WP | 名称 | 规模 | 依赖 |
|---|---|---|---|---|
| 0 地基 | WP-01 | 复验继承所有未关闭问题 | S | — |
| | WP-02 | 问题在源头带编码产生 | M | WP-01 |
| | WP-03 | 素材来源模型与存量迁移 | M | WP-01 |
| 1 构建前 | WP-04 | 建站就绪度评估与补料清单 | M | WP-02、WP-03 |
| | WP-05 | 页面完整性清单与产物检查 | M | WP-02 |
| 2 结构 | WP-06 | 页面约束语义与优先级 | M | WP-05 |
| | WP-07 | 采购路径与结构候选 | L | WP-06 |
| | WP-08 | 内容约束与防编造规则 | M | WP-02 |
| 3 素材 | WP-09 | 素材清单与只读用图清单 | M | WP-03、WP-06 |
| | WP-10 | 本地图片处理与响应式前台 | L | WP-09 |
| | WP-11 | 受控修图与生图服务 | L | WP-10 |
| 4 验收 | WP-12 | 自动浏览器实测与定向返工 | M | WP-01 |
| | WP-13 | 评分校准与质量棘轮 | M | WP-12 |
| 5 交付 | WP-14 | 一键交付与发布后检查 | M | WP-04、WP-05、WP-12 |
| | WP-15 | 对话微调、偏好记忆与局部重做 | L | WP-06、WP-09 |

```mermaid
flowchart LR
  WP01 --> WP02 --> WP04
  WP01 --> WP03 --> WP04
  WP02 --> WP05 --> WP06 --> WP07
  WP02 --> WP08
  WP03 --> WP09
  WP06 --> WP09 --> WP10 --> WP11
  WP01 --> WP12 --> WP13
  WP04 --> WP14
  WP05 --> WP14
  WP12 --> WP14
  WP06 --> WP15
  WP09 --> WP15
```

**分工建议**（沿用现有约定）：呈现相关的工作（WP-07 中的版式变体、WP-10 的前台渲染、WP-12 的截图审查）归 Codex；结构、交付和运维相关的工作归 Droid。WP-06 和 WP-10 涉及共享契约，需要双方共同评审。

## 3. 构建流程（改造后）

```mermaid
flowchart TD
  A[资料录入] --> R{WP-04 就绪度}
  R -->|not-ready| S[补料清单 · 只允许预览]
  R -->|ready / ready-with-downgrade| B[AGT-01 核实事实与产品身份]
  B --> M1[AGT-03 第一次：盘点原图 media-inventory.json]
  M1 --> C[AGT-02 文案与各语言标题长度]
  M1 --> D[AGT-04 采购路径与结构候选 page-design-plan.json]
  C --> T[AGT-05 内存试编译：列出实际图片位置]
  D --> T
  T --> M2[AGT-03 第二次：逐位置决策 media-plan.json → media-bindings.json]
  M2 --> G{关键素材满足?}
  G -->|满足| F[AGT-05 绑定并正式编译]
  G -->|可选图缺失| L[AGT-04 改用无图或分栏布局] --> F
  G -->|缺必要证据| X[保留阻断并列出补拍要求]
  F --> Q[WP-05 完整性清单 + 产物检查]
  Q --> V[AGT-06 生产构建 · 全语言双视口实测 visual-review.json]
  V -->|图片问题| M2
  V -->|布局或图文冲突| L
  V -->|通过| P[审批 → 原子发布 → WP-14 线上检查]
```

第二次 AGT-03 放在文案与架构并行分支合并之后、AGT-05 正式编译（`ui-forge-agent` 步骤）之前。两次执行使用不同的检查点名称，但仍按一个 Agent 统计。

### 3.1 每次构建的产物

保存在 `dossier/artifacts/builds/<runId>/`。每个文件都要定义 Zod 契约，并纳入 `candidateRevision` 的哈希：

| 文件 | 生成者 | 回答的问题 |
|---|---|---|
| `readiness.json` | WP-04 | 资料能否支撑可发布站点？缺什么？怎样降级？ |
| `media-inventory.json` | AGT-03 第一次 | 哪些是已核验原图？分别对应哪个产品、工厂或案例？ |
| `page-design-plan.json` | AGT-02 + AGT-04 | 每页给谁看？首要行动是什么？哪些区块必需、可选、禁用？ |
| `media-plan.json` | 试编译 + AGT-03 第二次 | 每个位置要什么图？用哪张？为什么？还差什么？ |
| `media-bindings.json` | AGT-03 执行 | 实际用了哪个文件和裁切版本、来自哪张原图、花了多少钱？ |
| `manifest-report.json` | WP-05 | 每类页面的检查结果（失败 / 警告 / 跳过）及原因 |
| `visual-review.json` | AGT-06 | 实际页面是否符合计划？未通过的位置由谁修？ |

内部提示词、来源路径和客户资料不得进入公开站点。独立导出时只复制已批准的展示文件。

---

## 4. 工作包详情

### 阶段 0：地基（不改变存量站点的结果）

#### WP-01 复验继承所有未关闭问题 · S

- **改动**
  - 修改 `build-versions.ts` 里调用 `buildFindings` 的位置：不再只继承 `photo-conflict`，而是继承上一次构建所有未关闭的问题。
  - 新增"关闭证据"规则：每个问题按 `code` 对应一类检查，只有该检查在本次候选上明确通过，才把问题标记为关闭，并在 `BuildFinding` 上记录关闭证据。
  - 返工结果为 `unchanged`、模型未运行或达到返工上限时，问题保持未关闭；阻断类问题转人工。
  - 编排器的最终复验与发布前复验共用同一个函数。
- **契约**：`BuildFinding` 增加 `status`（open / closed）、`closed_by`（检查类型）、`closed_evidence` 三个字段（若已有同名字段则复用）。
- **验收**
  - 新增回归测试：用 `llm-live-robotics` 注入错误行业标题，模拟返工无变化后只跑浏览器复验，原语义阻断仍然存在；修复后用对应证据关闭。
  - 浏览器检测通过不能关闭视觉语义问题。

#### WP-02 问题在源头带编码产生 · M

- **改动**
  - `evaluateSiteQuality` 和各检查函数直接返回带 `code`、`owner`、`severity` 的 `BuildFinding`，不再只返回中文文案。
  - 删除 `BLOCKER_RULES` 以及 `classifyFindings` 中的正则匹配逻辑。
  - 在 contracts 中维护一张问题编码表（编码 → 责任 Agent → 能否自动返工 → 关闭检查）。WP-01 的关闭规则也读这张表。
- **验收**：对 16 个存量站点和两个评审站点（弈昇、诺希）执行构建评估，未分类问题为 0；同一站点改造前后的阻断集合一致（只允许编码变化，不允许阻断增减）。

#### WP-03 素材来源模型与存量迁移 · M

- **契约**：`MediaAsset` 增加两个相互独立的字段：
  - `provenance`：`original`（原件）/ `derived-faithful`（保真派生）/ `generated`（生成）/ `composite`（合成）/ `legacy-verified`（历史已核验）/ `unknown`（未知）；
  - `usage`：`product-evidence` / `company-evidence` / `case-evidence` / `illustration` / `decoration`；
  - 派生文件另外记录 `sourceAssetId`、`sourceHash`、处理步骤、输出哈希和版本。
- **改动**
  - `isRealPhotoAsset` 和 `countUniqueRealPhotos` 改为按 `provenance` 判断，并回溯到原件去重：同一原件的所有尺寸只算一张实拍。
  - `mediaGaps` 和 `composeBespokeBrandVisuals` 都改用新的判定。
- **迁移规则**
  - 非 SVG 且有 `verifiedSource` 的图片 → `legacy-verified`，继续计入实拍；
  - 没有出处的图片 → `unknown`，进入核验队列，按警告处理，不按阻断处理；
  - 已有的 SVG 图版 → `generated` + `decoration`。
- **验收**
  - 16 个存量站点迁移前后实拍计数和门禁结果不变；
  - `lumen-optics` 加一张生成背景后，实拍计数不增加，原有缺图记录保留；
  - 同一原件生成桌面、手机、缩略图三种尺寸后，实拍计数仍为 1，原件哈希不变。

### 阶段 1：构建前把关

#### WP-04 建站就绪度评估与补料清单 · M

- **改动**
  - 新增 `apps/platform/src/lib/build-readiness.ts`：复用 `factGaps`、`mediaGaps`、`lacksSourcedSpecs`，加上行业必备事实（联系方式、证书、工厂指标、目录复核记录）和 WP-08 的分类属性模板。
  - 输出 `ready` / `ready-with-downgrade` / `not-ready`，写入 `readiness.json`。
  - 降级规则（前提不满足时跳过，不判失败）：
    - 产品没有带出处的规格：不生成单品详情页，只在系列页展示，不显示规格表；
    - 没有证书：不生成证书模块；
    - 没有案例：不生成案例页；
    - 只有没有任何产品或任何联系方式时，才判 `not-ready`。
  - 扩展 `site-supplement.ts` 的 `syncSpecGapsToSupplement`：覆盖图片、联系方式、证书、目录复核等全部缺项。每项写明缺什么、为什么需要、可接受的格式、对应的页面和位置。
  - 新增接口 `GET /api/admin/sites/[slug]/readiness`（调用 `requireSiteAccess`）。后台建站按钮前显示就绪度面板，`not-ready` 时只允许预览。
- **契约**：`packages/contracts/src/admin.ts` 增加 `BuildReadiness`、`SupplementItem`。
- **验收**
  - 用弈昇和诺希的资料运行就绪度检查，评审报告中所有与资料有关的阻断项，都在构建前出现在清单里；
  - 管理员和租户两种角色的权限边界都通过验证。

#### WP-05 页面完整性清单与产物检查 · M

- **改动**
  - 新增 `packages/generator/src/compile/page-manifest.ts`，与 `compile/registry.ts` 的 7 种页面一一对应。每种页面声明：生成前提（从档案推导）、必需区块、必需 schema 类型、人工检查项。
  - 编译后逐页检查：失败 → blocked，警告 → review，跳过 → unchecked。每条结果附原因和修复动作，写入 `manifest-report.json`。
  - 产物级检查：sitemap 与实际渲染页面零差异；hreflang 双向回链；站内零死链；每页 canonical 唯一。
- **验收**：新增 `page-manifest` 单元测试；16 个存量站点的报告中，没有"前提满足但页面缺失"的情况。

### 阶段 2：页面结构差异化

#### WP-06 页面约束语义与优先级 · M

- **契约**：蓝图中的区块排序列表扩展为页面级约束，可以按页面类型、具体分类、产品或路由覆盖。每个区块实例声明 `required`（必需）/ `optional`（可选）/ `forbidden`（禁用），以及位置。旧蓝图没有新字段时保持原行为。
- **优先级（必须写入代码注释和测试）**

  > 结构硬规则（如询盘入口、唯一 H1）> 设计台人工锁定 > 页面计划 > 编译器默认补齐

- **改动**
  - `compile/pages/category.ts`：对比表改为可选；只有至少两款产品具备可比字段，且页面用途是选型时，才插入对比表。
  - `compile/layout.ts`：被禁用的区块不得被重新插入；主视觉改为由布局控制，不再固定排在最前，但仍保证唯一清晰的 H1 和可达的询盘入口。
  - `compile/overrides.ts`、`pageLayouts`、`innerPageLayouts`、`requestedSections` 统一在一个函数里解析成"最终页面计划"，编译器只读这个结果。
  - 必需区块缺数据时，记录原因并走显式降级或阻断，不能静默吞掉。
  - 检查 `site-designer-skill.ts` 中把 `ComparisonMatrixBlock` 当作目录证据的逻辑，以及"首页缺少参数选型入口"阻断，确保禁用声明不会触发扣分或阻断。
- **验收**
  - `verve-knitwear` 选择系列画册并禁用对比表后，分类页不再自动插表，详情页参数仍可查看，手机端主体完整；
  - 试编译产物和正式产物都符合页面计划；
  - 存量蓝图编译结果不变。

#### WP-07 采购路径与结构候选 · L

- **改动**
  - `web-designer-agent.ts` 的 AGT-04 根据产品数量、可比字段、素材质量和购买问题，为每页确定访问者、首要行动和入口，写入 `page-design-plan.json`。行业参考：

    | 场景 | 首页重点 | 分类页核心交互 | 详情页首要信息 |
    |---|---|---|---|
    | 工业机器人 | 按应用进入解决方案 | 选工况 → 看适用系列 → 对比已核验参数 | 应用边界、工作范围与规格 |
    | 传感器 / 零部件 | 型号搜索与选型 | 按量程、接口筛选 → 对照可比型号 | 关键参数、安装尺寸、资料下载 |
    | 服装 / 针织 | 系列主题、面料、上身效果 | 系列画册 → 款式筛选 → 询样 | 主图组、面料细节、打样信息 |
    | 缺实拍的光学产品 | 可提供的规格与选型服务 | 紧凑目录 → 规格筛选 → 提交选型需求 | 只展示有来源的参数和图纸 |

  - 每次最多生成三个结构候选（候选数是上限，资料不足时不强凑），在内存中试编译后计算**结构距离**：

    > 结构距离 = 区块序列编辑距离 + 首要交互类型是否不同 + 首屏构图是否不同 + 主体图片占比差异

    只改颜色、字体、文案或装饰图的候选，结构距离为 0，视为同一结构。如果蓝图不同但试编译产物相同，记录是哪条编译规则造成的。
  - 新建站不再固定 `variation_index: 0`：由候选选择结果决定。被选中候选的 ID、选择理由、放弃原因写入构建记录，保证重新编译能稳定复现；只有用户明确要求改版时才切换。
  - 优先复用 `BLOCK_VARIANT_CATALOG` 的现有变体和 `BlockRenderer`。工况选择、技术图热点、画册联动等现有组件无法表达时，再新增组件，并配套数据契约和独立测试。
- **验收**
  - 机器人、服装、光学三站的分类页至少有 2 种实际结构，差异体现在操作路径或信息优先级；
  - 新增测试读取编译结果判断差异，不能只断言设计计划不同（现有的色板、字体、眉标题多样性测试保留）。

#### WP-08 内容约束与防编造规则 · M

- **改动**
  - **分类属性模板**：每个行业或品类定义必填规格项，同时用于就绪度判断（WP-04）、规格表渲染和补料清单。
  - **文案检查**（放在 `packages/seo-geo`）：
    - 中英文 AI 腔词汇黑名单；
    - 同质化摘要检测：`reviewCopyCoverage` 超过阈值即阻断，不再只扣分；
    - CTA 必须对应真实存在的动作（询盘表单、邮箱、WhatsApp）；
    - 行业判断校验：文案行业与档案行业冲突时阻断（例如机器人站出现"机加工目录"）。
  - **结构化数据规则**：
    - 没有价格不输出 `Offer`；
    - 没有真实评价不输出 `AggregateRating`；
    - `Product` 必须带款号和实拍图；
    - Product JSON-LD 的 `image` 和 og:image 只能使用 `original`、`legacy-verified` 或 `derived-faithful` 图片，生成图和合成图一律不能用（修改 `compile/pages/product.ts` 和 `forge-scaffold.ts`）。
  - **数字溯源**：文案中的每个数字和引语，都必须能对应到档案中带 `verifiedSource` 的事实。
- **验收**：构造"编造数字""模板化摘要""无效 CTA""合成图作主图""行业冲突"五类测试档案，全部被拦下。

### 阶段 3：素材分析与图片处理

#### WP-09 素材清单与只读用图清单 · M

- **改动**
  - AGT-03 第一次执行时生成 `media-inventory.json`，记录：哈希、真实尺寸、透明通道、清晰度、方向、重复组、关联 SKU、来源页码、使用权限。原始文件只读。
  - 视觉理解复用 `visual-critic.ts` 的图片输入能力，识别主体、背景、可读文字、留白和适用场景。同一租户内按"原图哈希 + 分析版本"缓存，同一张图用于多种语言只分析一次。
  - 主体位置扩展现有的 `MediaAsset.focalPoint` 和 `artDirectDossierMedia` 的焦点推导（例如增加主体边界框），不新建并行字段。
  - 按语言生成 alt 文字；生成图的 alt 文字和图注统一带"示意图"标注。
  - 试编译后递归遍历页面树（分栏、轮播项、产品卡片、案例条目），按"页面 + 区块实例 + 条目 + 图片角色"定位每个位置。每个位置给出一个决定：复用 / 保真修图 / 生成示意 / 调整布局 / 请求补拍 / 无需配图。结果写入 `media-plan.json`。
  - 本工作包只读，不修改图片，不调用付费服务。
- **单个位置的数据格式**

  ```json
  {
    "page": "home",
    "blockId": "home-hero-01",
    "slot": "primary",
    "purpose": "展示机器人主体并给标题留出空间",
    "evidence": "verified-product",
    "required": true,
    "sourceAssetId": "asset-017",
    "desktop": { "ratio": "16:9", "textSafeArea": "left" },
    "mobile": { "ratio": "4:5", "textSafeArea": "outside" },
    "action": "derive",
    "allowedEdits": ["crop", "resize", "compress"],
    "fallback": "split-layout",
    "reviewChecks": ["sku-match", "subject-visible", "title-clear"]
  }
  ```

- **验收**：三个样本站的图片位置决策覆盖率达到 100%；每个位置都能追溯到现有图片、缺口或无需配图的理由。

#### WP-10 本地图片处理与响应式前台 · L

- **待定决策**：选择图片处理库（推荐 sharp，基于 libvips）。需要确认它在 Windows 开发环境、`compose.siteforge.yml` 的 Docker 镜像和独立导出工程中都能安装运行。
- **改动**
  - 本地处理器：校正方向、等比缩放、压缩、格式转换、去除 EXIF 定位；按主体边界分别计算桌面和手机裁切。放不下主体时改为完整适配，或改成图文上下排列。
  - 区块属性契约（`packages/blocks`）增加多尺寸图片字段（桌面、手机、缩略图及各自尺寸）。
  - `packages/storefront-ui` 的 `BlockRenderer` 和独立导出模板都输出 `<picture>` / `srcset`。缺少绑定时兼容原逻辑。
  - AGT-05 读取 `media-bindings.json`，向区块传入展示图和裁切版本。托管 SSR 和导出工程使用同一批资源。
- **验收**
  - 同一原图适配两个视口，原件哈希不变；
  - 1440×900 和 375×812 截图中主体完整、无变形；
  - 导出工程能正常构建并显示派生图；
  - 首屏 LCP 不比改造前差。

#### WP-11 受控修图与生图服务 · L

- **允许和禁止的处理**

  | 情况 | 自动执行 | 验收或回退 |
  |---|---|---|
  | 产品底色杂乱 | 在允许时抠图并换中性背景，保留原始主体像素 | 检查边缘、孔洞、线缆、透明件；遮罩不可靠就回用原图 |
  | 标题压住主体 | 优先移动标题或改分栏；只对允许的装饰背景扩图 | 不重绘产品，不增加接口、铭牌、Logo 或认证 |
  | 缺抽象封面、氛围背景、概念插画 | 按品牌色、构图、留白、禁用元素生成独立图层 | 登记为 `generated`；可能被误认为现场的图片标注"示意图" |
  | 缺真实产品、厂房、证书、案例 | 只输出补拍清单（页面、位置、型号、角度、最低尺寸） | 不生成替代证据，不用其他 SKU 的照片凑数 |

- **改动**
  - 在 `packages/adapters` 新增图片服务适配器，分别暴露 `edit` 和 `generate`，与现有只返回分析结果的视觉模型分开。产品合成时锁定前景，模型只生成背景，再由本地程序合成，结果登记为 `composite`。
  - 技术图（尺寸、接线、结构）只能从已核验的工程资料生成或引用。
  - **幂等与预算**：任务键 = 租户 + 原图哈希 + 用途 + 画幅 + 编辑规则 + 模型版本。相同任务复用结果，重试不重复扣费。每站设置调用数、费用和超时上限（默认值在实施前确定）。
  - **隐私**：默认私有模式。只有租户和服务配置都允许时才外发必要素材；未授权时只做本地处理。禁止外发完整档案、联系人或询盘。
  - **降级顺序**：已核验旧图 → 无图布局 → 补拍，并记录降级原因。图片任务完成后核对构建版本，过期结果不得覆盖新方案。
  - 自动处理只产出私有候选，不直接发布。
- **待定决策**：图片服务供应商、每站默认费用上限。
- **验收**：模拟模型超时、配额耗尽、跨租户取图、过期任务回传，页面仍能降级编译；越权取图被拒绝；旧结果不覆盖新版本；同一任务重复提交不重复付费。

### 阶段 4：验收与评分

#### WP-12 自动浏览器实测与定向返工 · M

- **改动**
  - 对隔离候选的**生产构建**（不是开发模式）自动运行 Playwright：每种语言检查 1440×900 和 375×812，至少覆盖首页、分类页、产品详情、询盘页和本次改图的页面。保留版本、截图、区块 ID 和检查依据，写入 `visual-review.json`。
  - `browser-check` 改为构建流程自动执行，不再需要人工触发。
  - 增加 Lighthouse / Unlighthouse 预算：LCP、CLS、可访问性。
  - 视觉审查（`runVisualCritique`）发现的问题按定位定向返工：

    | 问题 | 责任方 | 关闭条件 |
    |---|---|---|
    | 图片与 SKU 不符、示意图被当作实拍 | AGT-01、AGT-03 | 原件关联和出处复核通过，页面绑定正确 |
    | 主体被裁切、图像变形 | AGT-03、AGT-05 | 两个视口截图复验通过 |
    | 标题压图、按钮遮挡、手机首屏不可用 | AGT-04、AGT-05 | 所有受影响语言和视口复验通过 |
    | 行业判断错误（如机器人站出现机加工目录） | AGT-01、AGT-02、AGT-04 | 纠正行业判断，受影响页面重新审查 |
    | 已禁用的区块被重新加入 | AGT-05 | 试编译和正式产物都符合页面计划 |

- **验收**：两个评审站点构建结束时自动产出实测记录；生产构建下没有 hydration 抖动造成的误报。

#### WP-13 评分校准与质量棘轮 · M

- **改动**
  - 门禁和评分分开显示：门禁未通过时，评分只作参考。
  - 构建记录增加 `human_review`（人工分和逐项问题），每次计算自动分与人工分的差距，差距大的维度列入规则补强清单。
  - 增加模板感维度：重复区块、卡片文案雷同、首屏标题空泛、图片像图库素材。截图视觉评分只作参考，不参与阻断。
  - 质量棘轮：每个租户各维度设只升不降的底线；返工候选只要有任一维度低于底线，就不采纳（补充现有"候选更优才采纳"的逻辑）。
- **验收**：两个评审站点自动分与人工分差距 ≤ 5 分。

### 阶段 5：交付与运维

#### WP-14 一键交付与发布后检查 · M

- **改动**
  - 扩展 `pnpm site:build <tenant> --require-deliverable`，串联：就绪度 → 构建 → 完整性清单 → 生产构建实测 → 评分 → 交付报告。
  - 沿用现有的版本化原子发布，旧版本保持在线。
  - 发布后线上检查：robots、sitemap、canonical 域名、HTTPS；询盘端到端提交到测试收件箱。邮件通知未确认时标为"未确认"，不写成"已送达"。检查失败时自动回滚到上一版本。
- **验收**：在一个干净租户上用一条命令完成从资料到上线；人为让询盘接口返回 500，能触发自动回滚。

#### WP-15 对话微调、偏好记忆与局部重做 · L

- **改动**
  - `site-optimizer.ts` 的 `optimizeSite` 改为对 structure.json / design.json 生成结构化补丁，保留 `undoOptimize` 和版本记录。每个补丁只重跑受影响的门禁；引入阻断问题的补丁直接拒绝，并说明原因。
  - 租户偏好记忆 `tenants/<id>/brief/preferences.json`：把客户反馈分为"长期偏好"和"一次性修改"，长期偏好在重建时自动带入 AGT-02、AGT-04。
  - 设计台增加：原图与派生图对照、单个位置重做、锁定、导出补拍清单。运营人员可以只改一个位置，不必重新生成整站。
  - 源码建站（`code-forge.ts`）先接入只读用图清单和实拍白名单。生成图必须先扩展资产白名单、锁定清单和来源检查，不允许模型自行修改锁定或引用外部图床。
- **验收**：连续做 5 次对话修改后重建，修改全部保留；提交会删掉询盘入口的修改，被拒绝并给出原因；在设计台重做一个图片位置，其他页面不变。

---

## 5. 回归测试清单

| 案例 | 覆盖 WP | 必须观察到的结果 |
|---|---|---|
| `llm-live-robotics` 注入错误行业标题，返工无变化后只跑浏览器复验 | WP-01、WP-08 | 语义阻断仍在；修复后用对应证据关闭 |
| 16 个存量站点迁移前后对比 | WP-02、WP-03、WP-06 | 实拍计数、门禁结果、编译结构不变 |
| 弈昇、诺希就绪度检查 | WP-04 | 评审报告中资料类阻断全部在构建前列出 |
| `verve-knitwear` 系列画册 + 禁用对比表 | WP-06 | 分类页不插表，详情参数可查，手机主体完整，不触发扣分 |
| 机器人、服装、光学三站分类页对比 | WP-07 | 至少 2 种实际结构 |
| 五类编造测试档案 | WP-08 | 全部被拦下 |
| `lumen-optics` 三款缺图，只生成一张抽象背景 | WP-03、WP-11 | 实拍计数不增加，缺图记录和门禁保留 |
| 同一原图多尺寸、同一任务重复提交 | WP-03、WP-10、WP-11 | 实拍计为 1，原件哈希不变，不重复付费 |
| 模型超时、配额耗尽、跨租户取图、过期任务回传 | WP-11 | 降级可编译，越权被拒，旧结果不覆盖新版 |
| 询盘接口故障 | WP-14 | 自动回滚 |

## 6. 每个 PR 的验证要求

按 `AGENTS.md` 的规定执行：

- 修改 `contracts` 或核心引擎包：运行 `pnpm test`、`pnpm typecheck`、`pnpm build:platform`。
- 修改后台视图或 `/api/admin/*`：验证管理员和租户两种角色的权限边界，并通过 Next.js 生产构建。
- 涉及编译结果：运行附录 B 的基线脚本，与合并前用同一份样本站列表对比。
- 涉及前台渲染：在全部语言、两种视口下截图核对，并验证独立导出工程能正常构建。

## 7. 待定决策

| 决策 | 涉及 WP | 需要在何时确定 |
|---|---|---|
| 图片处理库（推荐 sharp）及 Docker / 导出兼容性 | WP-10 | WP-10 开工前 |
| 图片服务供应商、每站默认调用数和费用上限 | WP-11 | WP-11 开工前 |
| 行业必备事实清单和分类属性模板的首批行业 | WP-04、WP-08 | WP-04 开工前 |
| 结构距离阈值 | WP-07 | WP-07 试点后 |
| 模板感维度的扣分权重 | WP-13 | 用两个评审站点校准后 |

## 附录 A：参考项目

| 项目 | 许可 | 借鉴点 | 对应 WP |
|---|---|---|---|
| codebdy/waimao-site | MIT | 页面完整性清单、失败/警告/跳过三级结果、sitemap 对比、线上检查、需求记忆、防编造规则 | WP-04、05、08、14、15 |
| jhd3197/AgentSite | 未核实 | 质量棘轮、设计系统继承、按角色分配模型 | WP-13 |
| TheMattBerman/landing-page-factory | 未核实 | 数字与引语溯源 | WP-08 |
| su8023/btobcms | 无许可证（仅参考设计） | 品类属性模板、AI 草稿须人工审核 | WP-04、08 |
| sasharun/nextjs-export-starter | MIT | 构建产物 SEO 冒烟测试、Lighthouse CI | WP-05、12 |
| thomas-chu-30/prods | AGPL（仅参考设计） | 版本化发布、幂等键 | WP-11、14 |

借用代码前须先核实许可证。

## 附录 B：页面结构基线复算脚本

在仓库根目录运行（只读）。2026-12-28 的复算结果：首页 16 页、14 种顺序；分类页 38 页、1 种顺序；产品详情页 75 页、6 种顺序。前后对比时请使用同一份样本站列表。

```powershell
$rows = foreach ($file in Get-ChildItem workspaces/*/site/src/data/site.json) {
  $site = Get-Content -LiteralPath $file.FullName -Raw -Encoding utf8 | ConvertFrom-Json
  foreach ($page in $site.pages) {
    if ($page.locale -ne $site.defaultLocale) { continue }
    if ($page.pageType -notin 'home','category-index','product-detail') { continue }
    [pscustomobject]@{
      Kind = $page.pageType
      Sequence = $page.blocks.blockType -join ' > '
      Prefix = ($page.blocks.blockType | Select-Object -First 2) -join ' > '
    }
  }
}
$rows | Group-Object Kind | ForEach-Object {
  [pscustomobject]@{
    PageType = $_.Name
    Pages = $_.Count
    Sequences = @($_.Group.Sequence | Sort-Object -Unique).Count
    Prefixes = ($_.Group | Group-Object Prefix | ForEach-Object { "$($_.Count) x $($_.Name)" }) -join ' / '
  }
} | Format-List
```
