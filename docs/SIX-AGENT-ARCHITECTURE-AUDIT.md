# SiteForge 六 Agent 建站架构问题诊断与优化清单

> **审计日期**：2026-12-31  
> **审计范围**：`ORCH-00` 总控主管 + `AGT-01` ~ `AGT-06` 源码锻造全链路（`apps/platform`、`packages/generator`），及建站态与运维指挥塔（Mission Control）的衔接断层  
> **性质**：基于实际代码逐行核查的现状问题盘点与分优先级补充优化建议

---

## 1. 核心诊断结论

当前 SiteForge 已成功将建站主路径收敛为 **「1 确定性总控主管（`ORCH-00`）+ 6 协作 Agent（`AGT-01` ~ `AGT-06`）源码锻造」**，但在代码落地层面存在**“名义 6 智能体协同，实际默认仅 3 个节点真实调用大模型，且上游抽取、质量门禁、返工回路与后期运维存在多处断层”**的问题：

1. **真实智能化深度不足**：建站运行时默认仅 `AGT-04`（规划）、`AGT-05`（写码）、`AGT-06`（VLM 看图）真调 LLM；`AGT-01` 建站内写死 `llm_calls: 0`、`AGT-03` 为 100% 规则启发式、`AGT-02` 的 LLM 开关默认关闭。
2. **多处“文档/元数据宣称已具备，实际代码未接通”**：
   - `ORCH-00` 宣称的质量棘轮（`quality-ratchet.ts`）未接入 Forge 流水线；
   - `AGT-06` 宣称的「6 层 SEO/GEO 验收」在 Forge 构建期并未调用 `@siteforge/seo-geo` 审计引擎；
   - 租户长期偏好记忆（`tenant-preferences.ts`）未接入 `AGT-04`。
3. **返工回路与人工确认缺失**：所有评审问题无论归属文案、选图还是结构，均只派发给 `AGT-05` 硬改源码；且缺乏阶段间人工拍板节点（HITL），错误要等到耗尽源码生成额度后才能暴露。
4. **建站态与运维态割裂**：建站 6 Agent 与运营大屏 5 专员（`seo / design / struct / writer / bot`）未共享统一租户记忆，也不支持新品资料变更后的增量局部重锻。

---

## 2. 当前「1 主管 + 6 Agent」实际运行全景对照

| 编号 | 角色名称 | 定义定位 | 实际默认运行真相 | 核心代码入口 |
| :--- | :--- | :--- | :--- | :--- |
| **ORCH-00** | 确定性总控主管 | 统一调度、单写入者隔离、质量棘轮、≤2 轮返工 | 主链路已通；但**未接质量棘轮**、**返工仅回流 AGT-05**、**无 HITL 确认闸门** | `apps/platform/src/lib/forge-build.ts` (`createForgeCandidate`) |
| **AGT-01** | 知识库与事实解析 | 流式拆封、多模态识图与事实抽取 | 建站流水线内**写死确定性（`llm_calls: 0`）**；真正多模态解析与冲突核验只在前置上传工作区，未贯通遥测与阻断 | `apps/platform/src/lib/forge-build.ts` (`L402-403, L1091-1117`)<br>`apps/platform/src/lib/agentic-ingestion.ts`<br>`apps/platform/src/lib/material-intake-workspace.ts` (`L1606`) |
| **AGT-03** | 美工图片二次优化 | 文档首图降级、WebP/AVIF、防裁切标注 | **100% 纯规则/像素启发式（`llm_calls: 0`）**，无 VLM 语义识图，无去底/光影归一化能力 | `packages/generator/src/forge-media-art-director.ts`<br>`apps/platform/src/lib/forge-build.ts` (`L452-453`) |
| **AGT-02** | 品牌多语文案 | LLM 多语原生创译 + Proof Guard | **LLM 默认关闭**（仅当 `SITEFORGE_FORGE_COPY_AI=1` 启用）；Schema 硬编码仅 `en / zh / vi` | `apps/platform/src/lib/forge-build.ts` (`L1173-1185`)<br>`apps/platform/src/lib/brand-copywriter-agent.ts` (`L354-358`) |
| **AGT-04** | UI 架构与 B2B 模板选型 | B2B 模板选型 + AI 架构规划 + `DESIGN.md` | **真调 LLM** 规划 `ForgeSitePlan`；但 Schema 写死仅 `zh / en`、未读租户长期偏好、简报超 6000 字静默截断 | `packages/generator/src/code-forge.ts` (`L68-135, L2185-2218`)<br>`packages/generator/src/forge-b2b-pattern-library.ts` |
| **AGT-05** | Coding Agent 源码锻造 | 手写 Next.js + Tailwind v4 独立站源码 | **真调 LLM（主力）**；但文件白名单过死、未预装 `motion` 动效库、缺 `llms.txt` 与完整 GEO Schema、无单页增量重锻 | `packages/generator/src/code-forge.ts` (`L154-169, L2048-2166`)<br>`packages/generator/src/forge-scaffold.ts` (`L44-58`) |
| **AGT-06** | 独立站点评审与返工官 | 6 层 SEO/GEO + 双视口 DOM + VLM 审稿 | DOM 防裁切/轮播/图片复现/VLM 很强；但**未调用 6 层 SEO/GEO 引擎**、**VLM 只审默认语种**、**未测全交互/性能/A11y** | `packages/generator/src/forge-critic.ts` (`L1049-1320`)<br>`packages/generator/src/code-forge.ts` (`L2507-2566`) |

### 当前流水线拓扑与断层示意

```mermaid
flowchart LR
    U["上传企业资料"] --> Intake["前置工作区: 多模态抽取/视觉绑图"]
    Intake -. "遥测与冲突未直通建站态" .-> A1["AGT-01 事实解析 (建站内 llm_calls=0)"]
    A1 --> A3["AGT-03 美工优化 (100% 规则, 无 VLM)"]
    A3 --> A2["AGT-02 多语文案 (LLM 默认关, 仅 en/zh/vi)"]
    A3 --> A4["AGT-04 架构选型 (仅 zh/en, 缺租户记忆)"]
    A2 --> A5["AGT-05 Coding Agent (白名单僵硬, 无 motion)"]
    A4 --> A5
    A5 --> A6["AGT-06 站点评审 (缺真 6 层 SEO/GEO, VLM 只审默认语种)"]
    A6 -- "所有问题一律硬塞回 AGT-05 (无棘轮保底)" --> A5
    A6 -. "未回流 AGT-01/02/03/04" .-> A2
    A6 -. "记忆与增量更新断层" .-> Ops["运营指挥塔 5 专员"]
```

---

## 3. 逐个 Agent 现存问题明细

### 3.1 AGT-01：知识库与事实解析 Agent

* **问题 1：建站主链路内“空壳化”，与前置解析割裂**
  * **代码证据**：真正的多模态跨文件抽取、视觉 SKU-图片选择题绑定（`apps/platform/src/lib/agentic-ingestion.ts`）与 Layer-3 原文落地核验门禁（`apps/platform/src/lib/ingestion-verification-gate.ts`）仅在 `material-intake-workspace.ts:1606` 调用；进入正式建站 `forge-build.ts:1091-1117` 后，Stage 1 仅调用纯确定性 `buildDossierFromMaterials`，且 `forge-build.ts:402-403` 硬编码 `execution_mode_used: "deterministic"`、`llm_calls: 0`。
  * **影响**：建站记录无法真实反映知识库解析质量、模型调用量与抽取风险。
* **问题 2：跨文件事实冲突缺少“阻断式”人工裁决**
  * **现象**：当产品画册 PDF 与报价 Excel 对同一 SKU 的参数、认证、MOQ 或交期不一致时，冲突记录不会在 Stage 1 强拦截确认，而是静默流向下游。
* **问题 3：只抽取“企业已有资料”，缺少“市场与买家视角知识”**
  * **现象**：未在知识库层提炼目标市场采购搜索词、拳头引流 SKU 优先级、核心差异化壁垒，导致下游文案与首页排布平均用力、重点不突出。

### 3.2 AGT-03：美工图片二次优化 Agent

* **问题 4：缺乏视觉语义理解（“盲人美工”）**
  * **代码证据**：`packages/generator/src/forge-media-art-director.ts` 完全依赖像素亮暗比例、高频边缘切换密度和文件名正则（`FACTORY_SCENE_HINT_RE` / `CUTOUT_HINT_RE`）做判断，零 VLM 参与。
  * **影响**：
    * 无法识别图片模糊、过曝、倒置、带微信/阿里/第三方水印或无关杂图；
    * 无法核实“图里的实体产品是否真对应当前 SKU”；
    * 无法判断厂景/实拍图的构图主体在左还是在右，导致首页轮播叠字遮挡主体画面。
* **问题 5：仅有格式转码与裁切提示，缺少真正的图片二次美化能力**
  * **现象**：外贸企业上传的大量手机杂乱背景图、灰暗车间图、偏黄白底产品图无法做自动抠图换纯净棚拍底、柔和接触阴影与全站色温/曝光归一化，导致成站视觉档次受制于原始脏图。

### 3.3 AGT-02：品牌多语文案 Agent

* **问题 6：建站流水线中 LLM 文案精修默认关闭**
  * **代码证据**：`apps/platform/src/lib/forge-build.ts:1173` 写明 `const copyAiEnabled = process.env.SITEFORGE_FORGE_COPY_AI === "1"`；未配置该变量时 `aiMode` 固定为 `"off"`，只跑正则清洗与模板拼接。
  * **影响**：多款产品的摘要与首屏价值主张读起来偏生硬、模板腔重，缺乏真正面向海外采购决策者的说服力。
* **问题 7：目标语种被 Schema 写死，不支持主流小语种扩张**
  * **代码证据**：`apps/platform/src/lib/brand-copywriter-agent.ts:354-358` 的 `CopyLocalizedSchema` 仅允许 `en / zh / vi` 三个键。
  * **影响**：面对德（`de`）、西（`es`）、法（`fr`）、日（`ja`）、阿（`ar`）、俄（`ru`）等出海市场无法走原生 LLM 创译。
* **问题 8：文案覆盖维度偏窄，缺少高转化与 GEO 核心资产**
  * **现状**：仅覆盖首屏主张、公司简介、分类描述、产品摘要与 RFQ 文案。
  * **缺失**：未系统生成**面向买家采购痛点的差异化产品/行业 FAQ**（GEO 引用核心）、**逐页 SEO Title/Meta Description**、以及工程案例的 **Challenge → Solution → Verified Outcome** 叙事结构。

### 3.4 AGT-04：UI 架构与 B2B 模板选型 Agent

* **问题 9：架构规划 Schema 写死仅 `zh / en` 双语**
  * **代码证据**：`packages/generator/src/code-forge.ts:68-71` 中 `LocalizedBriefSchema` 仅包含 `{ zh, en }`。
  * **影响**：多语种独立站的导航标签、专属频道标题与首屏轮播副标题无法在规划层输出非中英内容。
* **问题 10：未接通租户长期偏好记忆**
  * **代码证据**：`tenant-preferences.ts` 仅接入了 `brand-copywriter-agent.ts` 和旧版 `web-designer-agent.ts`，未在 `code-forge.ts` 注入给 AGT-04。
  * **影响**：客户在设计台或历史建站中沉淀的视觉禁忌、偏好布局、禁用板块在重建时无法继承。
* **问题 11：设计简报拼接后存在静默截断风险**
  * **代码证据**：`apps/platform/src/lib/forge-build.ts:1229-1237` 将 `design_brief`、`mediaBrief.summary`、`design_overrides`、`design_architecture` 拼接后直接 `.slice(0, 6000)`。
  * **影响**：产品与媒体约束较多时，后段的用户设计覆盖参数可能被无声截断。
* **问题 12：B2B 首屏模板库与“强锁轮播”存在能力浪费**
  * **代码证据**：`packages/generator/src/forge-b2b-pattern-library.ts:117` 默认 `enforceHeroCarousel = true`，导致除 `carousel-fullbleed` / `carousel-thumbs` 外的 9 款 B2B 高转化首屏形态（如 SKU 直搜、首屏嵌入询价、OEM 双轨分流、Bento 拼盘等）在默认流程中被覆写，未能作为可切换模式或轮播帧内组合能力复用。

### 3.5 AGT-05：Coding Agent 源码锻造引擎

* **问题 13：可写文件白名单过于僵硬，强迫无关组件耦合**
  * **代码证据**：`packages/generator/src/code-forge.ts:154-169` 的 `sourceManifest` 仅允许 `SiteHeader.tsx`、`SiteFooter.tsx`、`InquiryForm.tsx`、`ProductShowcaseTabs.tsx` 四个组件文件。
  * **影响**：首页轮播被迫塞进 `ProductShowcaseTabs.tsx`，悬浮咨询球/移动端底栏被迫塞进 `SiteFooter.tsx`，单文件膨胀，且破坏后期运营指挥塔“选区局部改版”的精准文件隔离。
* **问题 14：底座未集成 `motion` 动效库（仅有 L1 纯 CSS）**
  * **代码证据**：`packages/generator/src/forge-scaffold.ts:44-58` 的 `FORGE_PINNED_BASE_DEPS` 仅包含 `next / react / tailwindcss / lucide-react`，未预装轻量化 `motion`（`LazyMotion` + `domAnimation` 按需懒加载）。
* **问题 15：底座 SEO/GEO 基础设施不完整**
  * **代码证据**：`forge-scaffold.ts` 已生成 `robots.txt`、`sitemap.xml` 及 `Product` JSON-LD 助手，但**缺失 `public/llms.txt` 自动生成**，且未在底座强制提供 `Organization`、`BreadcrumbList`、`FAQPage` 等完整结构化数据校验。
* **问题 16：缺乏单页 / 单模块粒度增量重锻能力**
  * **现状**：仅支持整站重锻或单句 `editInstruction` 粗粒度补丁，缺少“仅重做某个专属频道或产品详情页并保留其余页面零变更”的精细编排。

### 3.6 AGT-06：独立站点评审与视觉返工官

* **问题 17：建站期未真正运行「6 层 SEO/GEO 审计引擎」**
  * **代码证据**：`agent-architecture.ts:421` 宣称 AGT-06 在 Stage 4 校验 6 层 SEO/GEO，但 `forge-build.ts`、`code-forge.ts`、`forge-critic.ts` **全链路均未导入或调用 `@siteforge/seo-geo`**；目前只检查了 `sitemap.xml`、H1 与 `Product` JSON-LD 禁含虚假 Offer/Rating。
  * **影响**：Canonical、Hreflang 互指完整性、Meta 长度/重复、GEO 实体权威度与问答覆盖等问题要到上线后在运营大屏才暴露。
* **问题 18：VLM 视觉审稿只检查默认语种，存在多语种排版盲区**
  * **代码证据**：`packages/generator/src/forge-critic.ts:1049-1068` 的 `planViewportCaptureSlots` 仅截取 `/${dossier.defaultLocale}` 路由。
  * **影响**：英文版面正常但中文/越文/德文卡片撑破换行、按钮折行或导航溢出的问题在 VLM 评审阶段完全不可见。
* **问题 19：交互验收仅测轮播和询盘表单，遗漏关键 B2B 交互**
  * **缺失**：未自动化点击验证移动端汉堡抽屉菜单、产品分类多级下拉、产品筛选 Tab / SKU 搜索、询盘篮（RFQ Basket）加减、悬浮咨询球开关、语言切换跨路由保持路径等核心功能。
* **问题 20：缺少性能（CWV）与无障碍（A11y）量化门禁**
  * **缺失**：未在验收期实测 LCP、CLS、首屏 JS Bundle 体积预算，也未接入 `axe-core` 检查键盘导航焦点陷阱、ARIA 标签及表单控件无障碍绑定。

---

## 4. 系统级与跨 Agent 架构缺口（`ORCH-00` 层面）

1. **返工回路单一派发（无多 Agent 归因回流）**
   * **代码证据**：`packages/generator/src/code-forge.ts:2539-2566` 与 `apps/platform/src/lib/forge-build.ts:758-773` 将所有评审问题一律 `dispatched` 给 `ui-forge-agent (AGT-05)`。
   * **后果**：文案问题、选图不当、信息架构失衡全部让写代码的 Agent 硬打补丁，治标不治本且容易引入新 Bug。
2. **质量棘轮（Quality Ratchet）与“最佳轮次保留”未接入 Forge**
   * **代码证据**：`apps/platform/src/lib/quality-ratchet.ts` 仅在旧版 `site-build-orchestrator.ts` 与 `build-versions.ts` 中调用，未在 `forge-build.ts` / `code-forge.ts` 接入。
   * **后果**：若第 2 轮视觉返工得分反低于第 1 轮，流水线不会自动回滚保留更高分快照。
3. **缺少中途人工确认闸门（HITL Checkpoints）**
   * **后果**：从上传资料到产出整站源码全过程黑盒运行 5~10 分钟，上游 SKU 绑图错误或设计风格偏离无法在进入高消耗的 Stage 3 Coding Agent 前拦截纠正。
4. **建站态（6 Agent）与运维态（5 专员）数据与能力断层**
   * **现状**：上线后运营指挥塔（`apps/platform/src/lib/maintenance-copilot.ts`）维护 5 位专员（`seo / design / struct / writer / bot`），但运营阶段产生的真实流量热榜、高转化词、人工审批通过的 FAQ/文章、选区改版偏好无法反哺建站知识库；且客户更新一份新品表格时，不支持 **Delta 增量重锻**（仅重编变更 SKU/分类页）。
5. **Token、成本与视觉回归可观测性不足**
   * **现状**：`build-run.json` 仅记录 `llm_calls` 与耗时，缺乏分 Agent 的 Input/Output Token、估算费用及返工前后同视口截图 Diff 对比。

---

## 5. 可补充能力与分优先级优化路线

> **架构演化建议**：不要盲目把 6 个 Agent 拆成 10+ 个（会显著放大协同成本与上下文损耗）。推荐路线为：**“先做实 ORCH-00 闭环与现有 6 个 Agent 的真实深度，再前置增补 1 位 `AGT-07 SEO/GEO 增长策略专员`（共 7 专员），并与运营态 5 专员打通同一套租户记忆层。”**

### P0 级（必补项：直接决定成品质量与一次通过率）

| 编号 | 优化事项 | 主要改动文件 | 预期效果与验收标准 |
| :--- | :--- | :--- | :--- |
| **P0-1** | **建站期接通真 6 层 SEO/GEO 门禁 + `llms.txt` / 完整 Schema** | `packages/generator/src/forge-scaffold.ts`<br>`packages/generator/src/forge-critic.ts`<br>`packages/generator/src/code-forge.ts` | 出站即自带 `llms.txt`、`Organization` + `Product` + `BreadcrumbList` + `FAQPage` JSON-LD；Stage 4 真正调用 `@siteforge/seo-geo` 审计并拦截关键阻断项 |
| **P0-2** | **ORCH-00 多 Agent 归因返工路由 + 最佳快照保底（质量棘轮）** | `packages/generator/src/code-forge.ts`<br>`apps/platform/src/lib/forge-build.ts`<br>`apps/platform/src/lib/quality-ratchet.ts` | 文案/串语回 AGT-02，图片不适配回 AGT-03，样式/代码回 AGT-05；每轮保存源码快照，返工掉分自动保留最优轮次并更新 `quality-ratchet.json` |
| **P0-3** | **默认开启 AGT-02 LLM 创译 + 全面解除 `zh/en/vi` 语种硬编码** | `apps/platform/src/lib/forge-build.ts`<br>`apps/platform/src/lib/brand-copywriter-agent.ts`<br>`packages/generator/src/code-forge.ts` | 配置模型后默认运行 AGT-02 AI 创译；`AGT-02` 与 `AGT-04` Schema 按 `dossier.locales` 动态支持任意小语种；补充产品差异化 FAQ 与逐页 SEO Meta |
| **P0-4** | **解放 AGT-05 标准组件白名单（模块化拆分）** | `packages/generator/src/code-forge.ts` | 允许在 `src/components/` 独立生成 `HeroCarousel.tsx`、`ConsultOrb.tsx`、`RfqBasket.tsx`、`SkuQuickSearch.tsx` 等标准件，降低单文件耦合，提升选区改版命中精度 |

### P1 级（提质项：显著提升视觉档次、交付可控性与验收完整度）

| 编号 | 优化事项 | 主要改动文件 | 预期效果与验收标准 |
| :--- | :--- | :--- | :--- |
| **P1-1** | **升级 AGT-03 为「VLM 视觉质检 + 真美工处理」混合 Agent** | `packages/generator/src/forge-media-art-director.ts`<br>`packages/generator/src/media-processor.ts` | VLM 批量筛除模糊/水印/错绑/倒置图并标注构图留白方向；可选白底抠图、阴影与色温一致性归一化（严守不篡改产品真实外观细节） |
| **P1-2** | **增加 2 个可选中途人工确认节点（HITL Checkpoints）** | `apps/platform/src/lib/forge-build.ts`<br>`apps/platform/src/lib/task-queue.ts` | 节点 A（Stage 1.5 后确认冲突事实与 SKU-图片绑定）；节点 B（Stage 2 后确认 `DESIGN.md`、色板、轮播选图与频道结构）再进入耗时的 Stage 3 |
| **P1-3** | **补全 AGT-06 全语种抽样 + 全交互实测 + CWV/A11y 门禁** | `packages/generator/src/forge-critic.ts` | 非默认语种至少抽查首页与详情页截图；Playwright 实测移动端抽屉、下拉导航、筛选/搜索、语言切换与悬浮球；接入 `axe-core` 与首屏 JS/LCP 预算检查 |
| **P1-4** | **贯通 AGT-01 前置多模态解析遥测 + 租户记忆接入 AGT-04** | `apps/platform/src/lib/material-intake-workspace.ts`<br>`apps/platform/src/lib/forge-build.ts`<br>`packages/generator/src/code-forge.ts` | `build-run.json` 诚实继承前置多模态解析调用数、冲突数与核验率；`tenant-preferences.ts` 自动注入 AGT-04；消除 `designBrief` 6000 字符静默截断 |

### P2 级（进阶项：构建 B2B 获客增长闭环与运维一体化）

| 编号 | 优化事项 | 说明 |
| :--- | :--- | :--- |
| **P2-1** | **前置增补 `AGT-07 SEO/GEO 增长策略与竞品对标专员`** | 在 Stage 2 并行介入，结合目标出海区域与参考站（复用现有 `site:clone`/Crawler 能力）输出关键词映射表、H1/H2 蓝图、买家痛点 FAQ 题纲与内链规划，同步喂给 AGT-02/AGT-04/AGT-05 |
| **P2-2** | **打通建站 Agent ↔ 运营指挥塔统一记忆 + Delta 增量重锻** | 运营期新增文章/FAQ、选区改版偏好、真实访客与转化漏斗数据反哺知识库；客户仅更新产品表或证书时，只重编变更 SKU/分类页，保留已审版面 |
| **P2-3** | **接入按需懒加载 `motion`（L2 动效）与全链路 Token/成本/Diff 面板** | 共享依赖池按需支持轻量化 `motion`（`LazyMotion`）；在任务中心展示分 Agent Token 消耗、预估费用与返工前后同视口视觉对比 |

---

## 6. 建议落地排期 Checklists

- [ ] **Phase 1（P0 底座补齐）**：P0-1 真 6 层 SEO/GEO 建站门禁 → P0-2 多 Agent 返工路由与质量棘轮 → P0-3 默认开启 AGT-02 AI 创译与全语种动态 Schema → P0-4 AGT-05 标准组件拆分白名单
- [ ] **Phase 2（P1 视觉与可控性升级）**：P1-1 AGT-03 VLM 视觉质检与美工归一 → P1-2 HITL 双确认节点 → P1-3 全语种/全交互/性能/A11y 验收 → P1-4 AGT-01 遥测贯通与 AGT-04 记忆注入
- [ ] **Phase 3（P2 增长与运维闭环）**：P2-1 增补 AGT-07 SEO/GEO 策略专员 → P2-2 建站/运营记忆打通与 Delta 增量重锻 → P2-3 L2 懒加载动效与 Token/成本可观测性
