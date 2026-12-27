# SiteForge 视觉自由度演进规划

本文定义 SiteForge 在守住「事实与风格分离、零幻觉溯源、SEO/GEO 与 WCAG 对比度门禁」前提下，逐步提升独立站视觉自由度的三阶段演进方案。

- **方案一（已落地基线）**：统一共享渲染包 `@siteforge/storefront-ui` + 多维 Design Token（气质、密度、节奏、按钮、图片画幅、排版体系）+ 高频区块变体矩阵（`presentation.variant` / `tone` / `columns` / `mediaRatio`）。
- **方案二（本文件详述 · 中期规划）**：区块级可视化设计台 + 受控局部样式覆盖。
- **方案三（本文件详述 · 高阶规划）**：受控「AI 区块锻造沙箱（Block Forge）」+ 多模态视觉 Critic 闭环。

三个阶段逐层叠加、互不冲突：方案一决定自动化建站的默认上限，方案二把精细审美控制权交还给运营/设计师，方案三用于突破固定区块库上限并将定制组件沉淀回平台标准变体。

---

## 一、方案一基线（已实现能力边界）

1. **单一渲染事实源**：将原先分散在 `apps/platform/src/components/{BlockRenderer,RfqFormClient}.tsx`、`apps/platform/src/app/globals.css` 与 `packages/generator/src/standalone-templates.ts` 的双份代码收敛至 `packages/storefront-ui`；托管 SSR 直接导入，独立站导出直接拷贝同源源码，保持零 `@siteforge/*` 外部依赖与双端 100% 视觉一致。
2. **多维正交 Design Tokens**：在 `DesignTokensSchema` 保留原有色板与 `radius` / `headerStyle` / `heroVariant` / `cardStyle` / `storefrontSkeleton` 的同时，新增：
   - `surfaceMood`: `"clean-white" | "warm-editorial" | "industrial-grid" | "dark-tech"`
   - `density`: `"airy" | "balanced" | "compact"`
   - `sectionRhythm`: `"uniform" | "alternating-tint" | "high-contrast-bands"`
   - `buttonStyle`: `"solid" | "pill" | "outline-mono" | "underline-editorial"`
   - `mediaFrame`: `"edge-to-edge" | "framed-border" | "studio-cutout"`
   - `typographyMood`: `"modern-sans" | "editorial-serif" | "technical-mono" | "geometric-bold"`
3. **区块级 `presentation` 协议与变体矩阵**：在 `CompiledBlockSchema` 增加可选 `presentation`（`variant`、`tone`、`columns`、`mediaRatio`），为 6 个高频区块（Hero、产品展示、核心优势、分类矩阵、工厂实景、工艺流程）提供多套结构迥异的版式，并与行业主题预设、骨架融合和对话优化打通。

---

## 二、方案二（已有可视化设计台）：区块级可视化设计台 + 受控局部样式覆盖

### 2.1 目标

解决「AI 黑盒出稿后，运营或设计师想精细调整某一屏的版式、顺序、明暗对比和图片裁切，却只能靠自然语言整站重抽」的痛点。借鉴 `Puck` 与 `Onlook` 的交互范式，大纲排序与显隐写入 `structure.json`，视觉参数写入 `design.json`，**绝不破坏企业事实源与出处锚点**。

### 2.2 核心架构设计

```mermaid
flowchart LR
  A[左侧：页面切换与区块大纲树<br/>拖拽排序 / 显隐切换] --> D[草稿 Blueprint State<br/>Undo/Redo 栈]
  B[中间：双视口实时预览 iframe<br/>1440px & 375px / 点击区块高亮] <-->|postMessage + data-sf-block-id| D
  C[右侧：选中区块 Schema 属性面板<br/>variant / tone / columns / mediaRatio + 局部 AI 指令] --> D
  D -->|保存为隔离候选| E[SiteGeneratorEngine 预编译]
  E --> F[对比度 / SEO-GEO 实时校验]
  F --> G[进入现有审批与发布链路]
```

### 2.3 详细实施清单

1. **预览态区块定位锚点**
   - 在 `@siteforge/storefront-ui` 的 `BlockRenderer` 中支持可选参数 `inspectable?: boolean`（仅在受 Cookie 保护的 `/preview/[tenantId]/[runId]/...` 模式下开启，正式公开 SSR HTML 保持纯净零冗余属性）。
   - 开启时为每个 `<section>` 注入 `data-sf-block-id`、`data-sf-block-type` 与 `data-sf-variant`，通过轻量级 `postMessage` 桥接支持画布内点击选中与悬停高亮。
2. **后台三栏「可视化设计台」视图**
   - **左栏（页面与区块大纲）**：切换首页、分类、产品详情、关于、联系页；支持拖拽重排区块顺序（仍强制锁定硬规则：首屏第一、询盘不丢失），一键折叠/隐藏非必要装饰区块。
   - **中栏（双视口实时画布）**：嵌入当前站点的隔离候选预览，提供 `Desktop 1440` / `Mobile 375` 一键切换与区块边框标尺。
   - **右栏（Schema 驱动属性面板）**：
     - 全局区：调整主题预设、主/辅色（实时显示 WCAG AA 对比度数值）、`surfaceMood`、`density`、`sectionRhythm`、`buttonStyle`、`mediaFrame`、`typographyMood`。
     - 区块区：仅暴露选中区块合法的 `presentation.variant`、`presentation.tone`（`light | tinted | dark | brand`）、`columns`（`2 | 3 | 4`）、`mediaRatio`（`16:9 | 4:3 | 1:1 | 3:4 | auto`）。
3. **升级对话优化为“选区级局部改版”**
   - 扩展 `POST /api/admin/sites/[slug]/optimize`，允许附带 `target_block_id`。
   - 当指定 `target_block_id` 时，模型仅输出针对该区块的 `presentation` JSON Patch（受严格 Zod 枚举约束），改动粒度精确到单屏，且继续复用 [site-optimizer.ts](../apps/platform/src/lib/site-optimizer.ts) 的质量前后打分与多步撤销栈。
4. **租户级受控 CSS 变量覆写层（`dossier/design.json` 中的 `designTokens.themeOverrides`）**
   - 仅允许白名单内的 CSS Custom Properties（如 `--sf-container-max`、`--sf-section-py`、`--sf-radius-card`、`--sf-heading-scale`、`--sf-letter-spacing-heading`），服务端校验数值范围与单位，编译期自动注入托管端与独立导出站，杜绝任意 CSS 注入或破坏移动端布局。

### 2.4 验收标准

- 设计师无需手写代码，5 分钟内可将同一份企业档案调整出 3 套差异显著的视觉稿。
- 任意修改保存均生成隔离候选，不直接覆盖线上正式版；违反对比度或引入横向溢出时实时红字阻断。
- 托管预览、正式发布站与 `eject` 独立导出站 100% 保持视觉一致。

---

## 三、方案三 受控区块锻造与多模态复核

> 当前可用范围见[部署与验收手册](FORGE-OPS.md)。已接入任务、AST、类型检查、双视口复核与审批。通过审核的布局可以在托管端和独立导出端共用。模型生成的 TSX 仅作解析输入，平台渲染器接收严格约束的布局参数。当前支持产品、案例与证言数据，在首页、关于、联系页放置。下面保留长期规划，其中自由 TSX 运行、任意 CSS 和任意插槽仍未开放。

### 3.1 目标

解决「高客单品牌定制站或参考站中出现平台尚未内置的独特布局（如互动参数选型器、视频故事墙、工程案例时间轴、客户证言墙），现有固定区块库无法表达」的上限问题。真正闭环项目早已预留的 `unmatchedSectionsForForge` 与 `futurePatterns`，并取代当前手工在 `workspaces/<slug>/site/` 硬写专属组件（如 `Group.tsx`）导致托管端无法渲染的割裂状态。

### 3.2 核心安全原则：数据与表现强隔离

> **AI 只能锻造“展示壳层”，绝对不能触碰或编造业务事实。**

- 平台先将 `dossier.json` 中已核验的事实封装为只读、强类型的 `VerifiedBlockData`（含产品列表、带出处参数、已审核本地 `/media/*` 图片、合规文案与链接）。
- AI 锻造的组件文件（`CustomBlock.tsx` + `CustomBlock.module.css`）只能通过 `props.data` 读取渲染数据，**严禁在代码字面量中写入公司名、电话、邮箱、认证名称或未经溯源的数字**。

### 3.3 锻造与视觉评审闭环

```mermaid
flowchart TB
  A[触发来源：参考站 unmatchedSections / 设计师定制描述] --> B[提取目标区域参考截图 + 绑定只读 VerifiedBlockData Schema]
  B --> C[AI 锻造 Agent 生成纯展示 TSX + Scoped CSS]
  C --> D{AST 安全扫描与契约校验}
  D -- 命中黑名单/写死业务数据 --> C
  D -- 通过 --> E[隔离沙箱构建 tsc + Next.js 单区块 Harness]
  E -- 编译/运行报错 --> C
  E -- 构建通过 --> F[Playwright 渲染 1440×900 与 375×812 截图 + 无溢出/对比度测量]
  F --> G[多模态 Vision Critic 对比参考截图与实拍截图打分]
  G -- 未达阈值且轮次≤3 --> C
  G -- 达标 --> H[写入租户专属区块清单 + 人工确认]
  H --> I[同步注册到托管端动态加载表 & 独立站导出包]
  H -. 可选 .-> J[管理员一键「提升为平台标准区块」反哺 @siteforge/storefront-ui]
```

### 3.4 关键工程护栏

1. **AST 静态安全门禁（零妥协）**
   - 解析生成的 TSX 语法树，强制拦截：`dangerouslySetInnerHTML`、`eval`、`new Function`、`fetch` / `XMLHttpRequest`、`document.cookie`、`window.location`、内联 `<script>`、非白名单 `import`（仅允许 `react` 与同目录 `*.module.css`）。
   - 事实泄漏检查：禁止组件字面量文本中出现未在 `VerifiedBlockData` 或静态 UI 标签词典内的长文本/量化数值。
2. **隔离沙箱与自愈限额**
   - 单次锻造在临时隔离目录运行（复用 BullMQ Worker 队列与成本计量），最多允许 **3 轮**（编译错误自愈 + 视觉 Critic 返工），超过上限直接标记 `needs-human` 并保留中间诊断产物，避免无限消耗 Token。
3. **多模态视觉 Critic 评分标准**
   - 复用具备图像输入能力的执行引擎（如本机 `codex-cli` 或支持视觉的 Mastra 节点），同时输入：参考区块截图 + 桌面 1440 渲染图 + 移动 375 渲染图 + DOM 测量数据（横向溢出、文本截断、对比度、图片拉伸比）。
   - 输出结构化扣分项（排版层次、视觉呼吸感、响应式对齐、参考风格契合度），每条问题必须定位到具体 CSS 属性或 DOM 结构。
4. **双端统一加载与资产沉淀飞轮**
   - 过审的自定义区块以标准格式落盘在 `workspaces/<slug>/dossier/custom-blocks/<blockId>/`，由构建流水线同步编译进独立站，并在平台受控白名单中注册预览/托管映射，消除托管站与独立站双端分叉。
   - 当某定制区块经实战验证转化效果好，管理员可将其抽象为通用变体合入 `packages/storefront-ui`，持续扩大方案一的免费能力边界。

### 3.5 验收标准

- 给定任意带参考截图的 `unmatchedSection`（如案例墙、证言墙、对比工艺带），能在 3 轮内自动锻造出通过 AST 安全检查、TypeScript 编译、双视口无溢出且 Vision Critic ≥ 85 分的纯展示区块。
- 注入恶意代码或试图硬编码虚假参数的对抗测试用例 100% 被 AST 与事实门禁拦截。
- 锻造产物在平台 `/preview/`、正式托管站及 `eject` 独立站三处渲染结果完全一致。

---

## 四、演进路线与依赖关系

| 阶段 | 前置依赖 | 预计周期 | 核心交付物 |
|---|---|---|---|
| **方案一（基线）** | 无 | 1.5–2 周 | `@siteforge/storefront-ui` 共享包、扩展 Design Tokens、6 区块变体矩阵、规划器与预设升级 |
| **方案二（中期）** | 方案一的 `presentation` 协议与共享渲染包 | 2.5–3 周 | 后台三栏可视化设计台、选区级 AI 局部改版、`designTokens.themeOverrides` 白名单覆盖 |
| **方案三（高阶）** | 方案一共享包 + BullMQ 异步队列 + Playwright 浏览器验收 | 4–6 周 | AST 安全扫描器、单区块锻造沙箱、多模态 Vision Critic、自定义区块双端加载与提升机制 |
