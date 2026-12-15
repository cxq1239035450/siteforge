# SiteForge v2 系统架构蓝图（开源生态融合版）

## 1. 为什么要升级为 v2 融合架构？

深入拆解 GitHub 上的主流开源项目后，可以看到单靠任何一个现成项目都有明显短板：
* 只用 **`open-lovable`** -> AI 直接吐裸 React 页面代码，**没有 CMS 后台、极易编造虚假产品参数、生成 50 个站就有 50 套无法统一修 Bug 的碎片代码**；
* 只用 **`vercel/platforms`** -> 解决了单集群托管多域名（Multi-Tenancy），但没有企业资料自动灌装、参考站区块逆向和 B2B 内容管理；
* 只用 **`Unlighthouse` / `SiteOne Crawler`** -> 解决了传统性能与死链巡检，但缺乏针对 **AI 搜索引擎（Google AI Overviews / AI Mode / ChatGPT / Perplexity）的量化事实密度与 JSON-LD 可见文本对齐校验**。

因此，**SiteForge v2** 采用**「站在开源巨人肩膀上 + 自研防幻觉事实核与 GEO 飞轮」**的组合架构。

---

## 2. 开源项目能力映射矩阵（谁负责什么？）

| 架构分层 | 采纳/融合的开源方案 | 在 SiteForge v2 中的职责 | 规避了什么坑？ |
| :--- | :--- | :--- | :--- |
| **多站点运行时与交付底座** | **[vercel/platforms](https://github.com/vercel/platforms)** + **[Payload CMS 3 Multi-Tenant](https://github.com/payloadcms/payload)** | `apps/platform`：通过 Hostname 中间件重写（`/_sites/[tenant]/[locale]`）+ PostgreSQL 租户隔离，**一套代码托管上百个独立域名**；同时保留 `site:eject` 一键剥离成独立单站仓库。 | 彻底解决“建了 30 个独立站后，升级一个 SEO 组件要改 30 个仓库”的长期运维噩梦！ |
| **参考站抓取与区块生成** | **[Firecrawl](https://github.com/firecrawl/firecrawl)** + **[Open-Lovable](https://github.com/firecrawl/open-lovable)**（受控沙箱模式） | `@siteforge/adapters` + `@siteforge/blocks`：用 Firecrawl 抽取参考站路由与 DOM 语义树；**90% 区块直接匹配标准库，仅对 10% 陌生区块启用 Open-Lovable 模式在沙箱中锻造新标准组件并沉淀入库**。 | 既保留参考站克隆的视觉表现力，又杜绝整站自由生成带来的编译报错与不可维护代码。 |
| **页面拼装与可视化二改** | **Payload Layout Builder** / **[Puck](https://github.com/puckeditor/puck)** JSON 协议 | `@siteforge/blocks`：大模型不写死页面 JSX，而是输出强类型校验的 **Block JSON 树**，客户可在后台可视化拖拽/改字。 | 代码零耦合、天然 SSR 服务端直出 HTML（保障无 JS 的 AI 爬虫 100% 可读）。 |
| **高速技术巡检与死链扫描** | **[SiteOne Crawler](https://github.com/janreges/siteone-crawler)**（Rust） | `@siteforge/maintainer` 日级任务：秒级并发扫描全站 404/软 404、重定向链、Canonical 异常、Hreflang 回链缺失与安全头。 | 免去手写爬虫，直接获得开源版 Screaming Frog 级别的工业级扫描速度。 |
| **全站性能与 CWV 监控** | **[Unlighthouse](https://github.com/unlighthouse/unlighthouse)** | `@siteforge/maintainer` 周级任务：自动按 `sitemap.xml` 并发扫描整站所有页面的 LCP / CLS / INP / A11y / 基础 SEO。 | 克服普通 Lighthouse 只能测首页的盲区，客户后台传大图拖慢内页也能立刻抓出。 |
| **企业防幻觉与 AI 搜索增长** | **自研核心壁垒**（融合 KDD GEO 论文 `arXiv:2311.09735` + Google Search Central 官方规范 + `whywontai`） | `@siteforge/contracts` (`EnterpriseDossier`) + `@siteforge/seo-geo`：带页码溯源的企业事实库 + 6 层 SEO/GEO 门禁 + 月度长尾问答草稿飞轮。 | 杜绝 AI 瞎编公差/证书、杜绝无效 `llms.txt` 玄学与降权的关键词堆砌。 |

---

## 3. SiteForge v2 全景架构图

```mermaid
flowchart TB
    subgraph Inputs["1. 双源输入层"]
        URL["参考网站 URL / 行业标杆站"]
        DOCS["企业原始资料包<br/>(PDF画册 / Excel规格表 / 证书 / 工厂实拍)"]
    end

    subgraph IngestLayer["2. 逆向与事实归一化层 (@siteforge/ingestor + @siteforge/adapters)"]
        FC["Firecrawl / Crawler-Hub<br/>抓取 Sitemap / DOM 区块树 / 视觉 Token"]
        MATCH{"区块匹配器<br/>命中 @siteforge/blocks?"}
        FORGE["Open-Lovable 沙箱区块锻造器<br/>仅锻造缺失的新 React Block -> 通过测试后沉淀入库"]
        DOSSIER["EnterpriseDossier (SSOT 单一事实源)<br/>多语言产品实体 + 带来源页码锚点的量化参数"]

        URL --> FC --> MATCH
        MATCH -- "未命中 (10%)" --> FORGE
        DOCS --> DOSSIER
    end

    subgraph BuildLayer["3. JSON 区块组装与双模式交付层 (@siteforge/blocks + @siteforge/generator)"]
        JSONTREE["强类型 Page Layout JSON 树<br/>(Payload Blocks / Puck Schema + 关联事实溯源指针)"]
        MATCH -- "已命中 (90%)" --> JSONTREE
        FORGE --> JSONTREE
        DOSSIER --> JSONTREE

        MODE{"选择交付与托管模式"}
        JSONTREE --> MODE

        FLEET["模式 A：Multi-Tenant 托管集群 (apps/platform)<br/>vercel/platforms 动态域名路由 + Payload Multi-Tenant<br/>【推荐：一套代码长期集中维护 N 个独立站】"]
        EJECT["模式 B：Standalone 独立仓库导出 (output-sites/*)<br/>一键导出单租户 Next.js 16 + Payload 3 + Docker<br/>【适用：大客户私有化买断移交，如 chenglin/yueli】"]

        MODE -- "provision" --> FLEET
        MODE -- "eject" --> EJECT
    end

    subgraph AuditOpsLayer["4. 三擎联合审计与长期自治运维层 (@siteforge/seo-geo + @siteforge/maintainer)"]
        S1["SiteOne Crawler (Rust)<br/>日级：全站死链 / 重定向链 / Hreflang 回链"]
        UL["Unlighthouse<br/>周级：全站 Sitemap 并发 LCP / CLS / A11y"]
        GEO6["自研 6 层 SEO & GEO 引擎<br/>无 JS 爬虫直出 HTML / 量化参数密度 / JSON-LD 100% 文本对齐"]
        FLY["月度搜索与 AI 问题飞轮<br/>GSC + Bing + whywontai 买家问题差距 -> 自动生成 FAQ/对比草稿"]

        FLEET & EJECT --> S1 & UL & GEO6
        GEO6 --> FLY
        FLY -. "人工审核通过后写回" .-> DOSSIER
    end
```

---

## 4. 四大关键架构决策细解

### 决策一：为什么采用「`vercel/platforms` 多租户托管 + `eject` 单站剥离」双模式？
这是针对你**“支持长期自动化维护”**诉求最核心的架构升级：
* 如果建 20 个企业站就复制 20 份独立代码仓库，半年后 Next.js 安全更新、Google 结构化数据规范调整或修复一个表单 Bug，你需要去 20 个仓库里逐个拉分支部署，维护成本指数级爆炸。
* 引入 **`vercel/platforms` Hostname Rewrite + Payload Multi-Tenant** 后：
  * 平时所有标准客户站点都跑在 `apps/platform` 这一套统一集群里（通过域名识别租户，数据与媒体按 `tenantId` 严格隔离，每个客户依然有自己独立的 `/admin` 后台视图和独立域名 `https://client-brand.com/en/...`）；
  * **修一次 Bug、加一个新区块、升级一次 GEO 算法，所有托管独立站瞬间同步受益**；
  * 当某个大客户要求“源码+数据库私有化买断交付”时，执行 `pnpm site:eject <tenantId>`，即可把该租户的主题配置、区块组件、WebP 静态资源与数据库种子导出为一个干净独立的单站工程（与你现在的 `chenglinautomation` 结构完全一致）。

### 决策二：如何把 `Open-Lovable` 改造得可控、可生产落地？
`Open-Lovable` 最大的亮点是“看一眼参考站就能还原漂亮组件”，最大的问题是“整站自由生成不可控”。我们在架构中把它约束为 **“Block Forge（单区块锻造器）”**：
1. **90% 复用**：标准区块库 `@siteforge/blocks` 内置 B2B 独立站核心高转化组件（首屏产能看板、服务端 HTML 技术参数表、分类矩阵、型号对比表、证书车间画廊、买家 FAQ、询盘表单），通过 CSS 变量与字体 Token 千站千面。
2. **10% 锻造并复利沉淀**：当参考站里出现一个很出彩但库里没有的区块（比如“工序流程交互时间轴”），才调用 Open-Lovable 工作流**仅针对这一个区块**生成标准化的 Payload Block 组件（包含 Zod Props Schema + SSR React 组件），通过无 JS 爬虫可读性测试后注册入库——**每多仿一个优秀参考站，你的母版区块库就永久变强一次**。

### 决策三：三合一 SEO + GEO 审计流水线（SiteOne + Unlighthouse + 6-Layer GEO）
上线前门禁（CI Gate）与上线后定时巡检统一串联三个引擎：
1. **第一棒：`SiteOne Crawler`（查连通与链接图谱）**
   * 检查 HTTP 状态码、死链、重定向跳数、孤岛页面、多语言 `hreflang` 双向互指完整性（缺一条回链 Google 就会丢弃整组多语言关联）。
2. **第二棒：`Unlighthouse`（查全站体验与渲染性能）**
   * 并发跑全站每一个产品页和分类页的 Core Web Vitals，拦截未压缩原图、布局偏移（CLS）和移动端点击目标过小问题。
3. **第三棒：`@siteforge/seo-geo`（查 AI 搜索引用资格与事实密度）**
   * **Raw HTML 爬虫视角测试**：不执行客户端 JS 直接抓取服务端响应，确保 `GPTBot`、`ClaudeBot`、`PerplexityBot` 与 `Googlebot` 第一波抓取就能直接读到完整的技术规格 `<table>` 和问答正文；
   * **GEO 量化密度检查**：扫描正文是否充斥空洞营销词，对照 `EnterpriseDossier` 提示注入真实公差、功率、节拍、认证编号（实证提升最高 +40% 生成式引用率，且绝不堆砌关键词）；
   * **JSON-LD 零偏差校验**：确保 `Organization`、`Product`、`FAQPage`、`BreadcrumbList` 里的每一项属性值都能在当前页面可见 HTML 中找到原文。

### 决策四：分级自治的长期维护策略（不越界、不添乱）
在 `@siteforge/maintainer` 中将运维动作严格分为三档策略：
* **`alert-only`（只报警）**：小时级网站宕机、SSL 证书不足 14 天、询盘表单/SMTP 投递失败 -> 立即推送企业微信/飞书/邮件告警。
* **`auto-apply-safe`（全自动静默自愈）**：发现后台新上传了未压缩 PNG 大图自动转 WebP；产品改 URL 后自动在 Payload Redirects 表插入 `301` 映射并刷新推送 `sitemap.xml`。
* **`draft-pr-review`（生成草稿待人工一键确认）**：每月从 Google Search Console、Bing Webmaster 及 `whywontai` 提取海外买家真实高频搜索但站内缺失的长尾问题（例如 *"4-station vs rotary table polishing machine cycle time"*），基于 `EnterpriseDossier` 自动撰写带参数对比表的选型文章或 FAQ 扩充项，存入 Payload CMS **`draft`（草稿状态）**，客户或运营审核无误后一键发布。

---

## 5. 推荐落地实施顺序

1. **Step 1（底座定型，最快出活）**：在 `apps/platform` 落地 Next.js 16 + Payload CMS 3 + `@payloadcms/plugin-multi-tenant`，把你现有的 `chenglin` / `yueli` 核心区块抽入 `@siteforge/blocks`。
2. **Step 2（接通开源巡检双神器）**：在 `@siteforge/adapters` 实装 `SiteOne Crawler` 与 `Unlighthouse` 的子进程调用与 JSON 报告解析器，叠加上 `@siteforge/seo-geo` 的 6 层规则，立刻就能对你现有的 `chenglinautomation` 和 `yueliautomation` 跑出全自动体检。
3. **Step 3（接通输入端自动化）**：接入 `Firecrawl` / `crawler-hub` + PDF/表格多模态解析器，实现“丢入参考站 URL + 企业资料文件夹 -> 自动生成 `dossier.json` 与 `Page Layout JSON` -> 集群秒级开站”。
4. **Step 4（开启月度增长飞轮）**：配置定时任务 Worker，接入 GSC / Bing API 与 `whywontai`，让站点进入长期自我进化状态。
