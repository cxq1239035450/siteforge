---
name: siteforge-site-designer
description: >-
  在 SiteForge 诊断、设计、重构或评估企业独立站（workspaces/<slug>）的视觉美学、B2B 转化结构、多语种文案与图文丰满度时使用。
  融合前端反模板美学（Anti-AI-Slop）、B2B 转化架构（CRO）、Web Interface Guidelines 与 6 层 SEO/GEO 事实溯源规范。
  当用户要求优化新建站点、解决“全是文字/没有设计感/内容简陋/中英混杂/分类扁平”、应用行业主题预设、精修双态独立站组件或复查站点/建站质量时触发。
---

# SiteForge 企业独立站设计、事实复核与交付验收

本技能吸收了 GitHub 主流前端与转化技能的工程范式（`anthropics/skills/frontend-design` 反模板美学、`ui-ux-pro-max-skill` 本地预设检索、`vercel-labs/web-design-guidelines` 界面审计、`marketingskills/page-cro` B2B 转化叙事），并严格受 SiteForge **单一事实源（`dossier.json` SSOT 零编造）** 与 **双态哈希防覆盖机制（`siteforge.manifest.json`）** 约束。

> **双通道自动与交互触发机制**
> 1. 后台生成站点时通过 `invokeSiteDesignerSkill` 整理主题与双语文案，分别记录质量分和阻断项。缺失或冲突的产品事实转人工复核。
> 2. 存量站点先做只读审计，核对定制文件及原件后再决定是否使用 `--refine`。禁止为了得分补造图片、问答、客户及参数。

> **自由度分级（Degrees of Freedom）**
> - **低自由度（必须运行确定性脚本）**：基线诊断、PDF/DOCX 内嵌图提取、行业主题 Token 注入、五维 100 分质量验收——**严禁凭肉眼猜测分数或跳过脚本**。
> - **中自由度（遵循 B2B 转化结构与事实边界）**：产品线多级分类拆分、首屏 5 秒清晰度标题、基于已有事实推导买家 FAQ 与合作流程、中英双语对齐——**所有数值、认证、客户名必须 100% 回溯原件锚点**。
> - **高自由度（单站高定视觉组件锻造）**：在 `workspaces/<slug>/site/` 内定制行业专属版式、不对称 Bento 网格与微交互——**须先检索 `modern-web-guidance` 且保持零 `antd` / 零 `@siteforge/*` 依赖**。

---


## 新站默认流程 · AI 结构规划、证据复审与 v2 质量验收

开始前查阅 [集团与产品目录的设计依据](../../../docs/STOREFRONT-DESIGN.md)。将 Pentagram 的分类检索、Nike 的主题图与系列入口、Apple 的产品对比、Patagonia 的证据标注以及 Awwwards 移动体验原则按场景应用。先判断资料条件，再选择结构。只复用方法，企业图文来自本站。

- 新站通过 invokeSiteDesignerSkill 的 private 模式规划与复审。仅发送行业枚举、版式特征和检查信号。记录 storefront-plan.json 的两次调用编号、实际应用和回退情况。模型不可用时说明降级。保留参考站与手工定制，不因复审改写原件。
- 多系列服饰站使用 editorial 时，检查首图和分类直达、款号搜索、跨筛选比较最多三款、单款证据与双语询盘。不要把没有原始证明的数字、现行认证或合作关系写成事实。
- 逐款提取时可使用逐页脚本替代通用媒体匹配器。遇到 PDF 旋转、透明蒙版、图片内款号或错误页标题，按可见区域、真实页码、图款对应及源文件哈希校验，避免通用匹配覆盖已经核对的图片。
- 评分默认 v2。分别记录旧规则复算、问答与规格覆盖率、七项检查和浏览器实测。Lighthouse 实验室指标单列。缺少规格、图款独立复核或真实收件验证时，请明确测试范围。

## Phase 1 · 定量基线诊断（必跑脚本）

接手任何站点（`workspaces/<slug>`）前，先运行五维质量评分器获取 0–100 分基线与具体缺陷清单，切勿盲目改代码：

```bash
# 仅审计当前站点五维得分（0–100 分）
node --import tsx .agents/skills/siteforge-site-designer/scripts/audit-site-quality.ts <slug>

# 可选操作，会修改档案并重编站点，执行后需要重新复核和实测
node --import tsx .agents/skills/siteforge-site-designer/scripts/audit-site-quality.ts <slug> --refine
```

重点关注报告中的 5 类高频缺陷：
1. **`[Visual]` 零媒体或区块单调**：缺首屏主图/工厂实景图，或首页少于 5 类异构区块；
2. **`[Aesthetic]` 默认靛蓝模板感（AI Slop）**：未配置参考站时回落到默认 `#0F172A + #4F46E5` 紫蓝配色与默认字体，缺乏行业性格；
3. **`[IA & CRO]` 分类扁平与首屏货号化**：超过 6 款多品类产品挤在单一 `core-equipment`，首屏 H1 拼接纯 SKU 货号，或缺少买家 FAQ / 工艺流程 / 客户背书；
4. **`[Bilingual]` 伪双语串语**：`/en` 英文站残留中文段落，或 `/zh` 中文站直接照搬英文长句；
5. **`[SEO/GEO]` 事实溯源或结构化漂移**：缺少 `verifiedSource`、含夸张违禁词（`world-class` / `行业顶尖`）或 JSON-LD 与正文不一致。

---

## Phase 2 · 视觉素材提取与补齐（必跑脚本）

若站点存在原始 PDF 画册、Word（`.docx`）或解压图片目录，运行内嵌媒体提取器自动抽取高清实拍图并按原文页码绑定：

```bash
node --import tsx .agents/skills/siteforge-site-designer/scripts/enrich-site-media.ts <slug> [可选额外资料目录]
```

- **原件无图时的处置**：若原件为纯文本无任何内嵌图，默认保留内置「能力聚光面板 + 品牌色几何网格封面」；若用户明确要求配图，可调用 `image-generator` 或 `dreamina-canvas-cli` 生成**无虚假第三方商标**的行业场景氛围图存入 `workspaces/<slug>/dossier/raw-media/`，并在 `dossier.json` 中以 `/media/<文件名>` 引用。

---

## Phase 3 · 美学方向锁定与反模板主题（Anti-AI-Slop）

查阅 [行业视觉预设与反模板美学手册](./references/industry-playbooks.md)，拒绝千篇一律的紫蓝白底模板，使用主题预设脚本一键注入经 WCAG AA（对比度 >= 4.5:1）校准的行业设计系统并开启 `/faq` 路由布局：

```bash
# 查看全部内置行业美学预设
node --import tsx .agents/skills/siteforge-site-designer/scripts/apply-theme-preset.ts --list

# 为指定站点注入预设并启用 FAQ 独立页布局（如运动鞋服 athletic-craft、洁净过滤 cleanroom-hvac 等）
node --import tsx .agents/skills/siteforge-site-designer/scripts/apply-theme-preset.ts <slug> <presetId> --enable-faq-page
```

**反模板设计红线（Anti-Slop Rules）**：
- 若参考站未提取出有效品牌色，**禁止**保留 `#4F46E5` 默认靛蓝作为制造业/鞋服/配件站点的强调色；
- 标题与正文须具备字阶对比与字体性格区分（如人文衬线/几何无衬线搭配，等宽表格数字 `tabular-nums`）；
- 相邻区块必须形成「首屏舞台 → 浅底品牌信任带 → 白底图标优势 → 浅底分类/流程 → 白底画廊卡片 → 深色页脚」的呼吸节奏，禁止连续 4 个同底色纯文字区块堆叠。

---

## Phase 4 · B2B 转化架构与档案事实深挖（CRO + SSOT）

按 [B2B 转化文案与档案深挖规范](./references/b2b-cro-and-copy-rubric.md) 精修 `workspaces/<slug>/dossier/dossier.json`：

1. **5 秒首屏清晰度（Hero Formula）**：
   - `valueProposition.headline` 采用「**品牌 + 核心产品矩阵/制造定位**」（12–28 字），绝不把单个 SKU 编号拼进主标题；
   - `valueProposition.subheadline` 用原件真实产能/基地/合作背书说明「为什么选我们」（35–90 字）。
2. **多级分类重构（Taxonomy Splitting）**：
   - 按可核实的系列建立语义化英文 `slug` 分类（如 `athletic-footwear`、`yoga-activewear`、`team-soccer-kits`、`woven-outerwear`），并为每个分类补齐中英 `names` 与 `descriptions`。
3. **产品卡片去货号化与定性规格补全**：
   - 按页码、图文位置和款号逐一核对。足球画册第 2 页的 `HY29916` 是白色绿金拼色 V 领球衣。不得按货号前缀猜品类，或按图片顺序、邻页和公司介绍配商品图。低置信度项保留 `reviewNote`，缺图留空。
   - 非纯数字的真实规格（面料、材质、表面处理、颜色定制、结构类型）写入 `products[].attributes`，全部绑定原件页码/行号 `verifiedSource`。
4. **信任前置与异议消除（Social Proof + Process + Buyer FAQs）**：
   - 仅原件明确证明客户合作关系的品牌可进入 `partnerBrands`。自有品牌、销售公司、生产工厂及同号产品分别说明。
   - 若原件无现成问答，**严格基于档案已有的产能、基地、认证、定制能力与联系方式**推导 3–6 条高频买家 FAQ（交期/产能、OEM/ODM 打样流程、出口市场/验厂），`verifiedSource` 指向对应事实原件页码，**严禁编造原件未提及的起订量数字或证书编号**。
5. **双语纯净度（Zero Locale Leakage）**：
   - `locales` 含 `en` 时，所有 `.en` 字段（品牌名、地址、简介、优势、分类、产品名、参数标签、问答）必须翻译为地道专业的 B2B 英文，不得残留中文汉字；`.zh` 字段同理不得残留未译英文长句。

完成后重新编译工作区：

```bash
node --import tsx apps/cli/src/index.ts provision <slug>
```

---

## Phase 5 · 单站高定组件扩展（可选，双态哈希保护）

当客户需要超越标准 11 类区块的专属定制界面（如尺码对照交互表、工况选型筛选器、全幅图文故事流）时：

1. **前置检索**：修改任何 HTML/CSS 前**必须先调用** `modern-web-guidance`（如需真实商业 App/Web 版式灵感，可联动 `redesign-screen`）。
2. **定制位置**：直接编辑 `workspaces/<slug>/site/src/components/BlockRenderer.tsx` 与 `src/app/globals.css`：
   - 严禁引入 `@siteforge/*`、`workspace:*` 或 `antd`；
   - 交互元素必须具备清晰 `:focus-visible` 焦点环、移动端 `>= 48px` 触控目标与 `@media (prefers-reduced-motion: no-preference)` 动效保护；
   - 定制后**切勿**携带 `--force` 执行 `site:sync`，让 `siteforge.manifest.json` 自动锁定保护定制代码。

---

## Phase 6 · 五维质量复验与浏览器实测闭环

1. **必跑自动化验收组**：
   ```bash
   node tools/verify-storefront.mjs --tenant <slug> --port 3111 --save
   node --import tsx .agents/skills/siteforge-site-designer/scripts/audit-site-quality.ts <slug> --save
   node --import tsx apps/cli/src/index.ts maintain <slug>
   node ./node_modules/typescript/bin/tsc -p apps/platform/tsconfig.json --noEmit
   ```
   **放行标准**要求质量分至少 85、`delivery_blockers` 为空且 `deliverable` 为真。逐款人工核对原件、图文、品类和参数，将材料摘要与审核值记录在 `dossier/catalog-review.json`。按语言去重并检查 FAQ 来源和信息量。实测两个视口的全部语言，保留 `artifacts/storefront.json`。错类、错图、参数异常及询盘故障均独立阻断，满分也不能放行。
2. **可视化渲染抽检（本地服务运行时）**：
   - 若本地开发服务（`localhost:3111`）已启动，委派 `browser` 子代理或 `chrome-devtools` / `a11y-debugging` 打开 `/sites/<slug>/<defaultLocale>` 与 `/sites/<slug>/en`，实测首屏折线以上（Above-the-Fold）视觉层级、图片加载状态与移动端（375px）响应式折行。
