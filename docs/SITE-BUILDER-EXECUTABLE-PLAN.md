# SiteForge 建站能力升级可执行工程方案（Windows / Node 26 / Next.js 16 适配版）

> **生成日期**：2026-12-30  
> **基准分支**：`main @ 2a5a583` + 当前工作区未提交的资料解析升级资产  
> **设计原则**：零空谈、零环境冲突（原生兼容 Windows 开发态与 Linux 容器生产态）、严守 B2B 单一事实源（SSOT）反幻觉红线、每个工作包可作为独立 PR 闭环交付并量化验收。

---

## 一、前置实查纠偏：哪些能力已在工作区落地（避免重复开发）

经逐文件核对当前工作区（`git status`），原调研文档中的 **「专题 1：Excel 嵌图绑款 + PDF CMYK/SMask + 方向邻近绑图 + 多模态视觉核验」核心代码已在工作区完成开发**，无需重造轮子，只需做**收口合入与死代码清理**：

| 已存在于工作区的模块 | 当前实际状态 | 剩余收口动作 |
| --- | --- | --- |
| `apps/platform/src/lib/material-unpacker.ts`<br>`apps/platform/src/lib/material-media.ts`<br>`apps/platform/src/lib/material-normalizer.ts` | 已接入 `exceljs@^4.4.0` 提取合并单元格与单元格锚定图片；已实现 `sharp` PDF `/SMask` 透明遮罩合成与 4 通道 CMYK 转 sRGB | 清理 `material-normalizer.ts` 中残留未删的旧正则函数 `parseXlsxBuffer` 与 `material-media.ts` 中残留的同步 `spawnSync` 兜底路径 |
| `apps/platform/src/lib/pdf-layout.ts` | 已实现 `ProximityMatchZone`（`inside \| below \| right \| top-left \| above`）方向性空间邻近匹配与歧义比阈值 | 无需引入重型 Python `Docling`/`MinerU` |
| `apps/platform/src/lib/agentic-ingestion.ts`<br>`apps/platform/src/lib/ingestion-verification-gate.ts` | 已实现 Layer 2 多模态视觉 SKU 选择题绑图 + Layer 3 SHA-256 白名单、Excel/CSV 漏行对账与注入清洗（附 3 套单测） | 跑通全量测试，接入 `site-profile-facts.ts` 的多行业属性模板并提交基准 Commit |
| `packages/storefront-ui/src/MotionRevealClient.tsx`<br>`packages/generator/src/standalone-templates.ts` | 已落地按需懒加载 `motion@^15.0.3` 与 `siteUsesMotionRuntime(site)` 独立站按需依赖裁剪 | 新增 B2B 前台变体直接复用该按需水合机制 |

---

## 二、不可行方案剔除与工程替代对照表

针对原调研中与本机（Windows + Node.js `v26.15.1`）或 Next.js 16 多租户架构冲突的方案，统一按以下可落地路径替换：

| 原调研提议 | 不可行 / 高风险原因 | 本方案采纳的可执行替代路径 |
| --- | --- | --- |
| 在 Web 进程内同步跑 `BiRefNet_lite` ONNX 抠图 | `onnxruntime-node` 在 Windows + Node 26 易出现原生二进制 ABI 不兼容；无 GPU 时单张 CPU 抠图耗时 2.5–8s、内存 1–2 GB，批量导入会卡死服务 | **主线程纯 `sharp` 异步管线（pHash 去重 + 清晰度检测 + AVIF + 阴影/背景合成）** + **独立子进程可选抠图插件**（仅对首屏/主推 Top 6 杂底图按需异步触发，失败 100% 回退原图） |
| 本地必装 IBM `Docling` / `MinerU` Python 服务 | 强依赖 Python 3.10+、PyTorch 与数 GB 权重，破坏纯 `pnpm` 单机开箱可用性 | **直接复用已落地的纯 Node Layer 1–3 摄入管线**；仅预留可选远程 HTTP Layout Adapter 接口供未来 Linux GPU 节点挂载 |
| Firecracker MicroVM / gVisor 路线 B 沙箱 | 二者均为 Linux 内核专属技术（KVM / `runsc`），Windows 原生无法运行 | **双模 `ForgeSandboxRunner`**：Windows 开发态采用「冻结依赖池 Junction + `--ignore-scripts` + `forge-locks.json` 哈希门禁 + 进程树超时强杀」；Linux 生产态切换为 `docker run --network=none --read-only` |
| 构建期按站点裁剪托管端 `storefront.css` | 平台多租户路由 `/sites/[tenantId]/...` 一套构建产物服务所有租户，`next build` 期无法预知单租户区块组合 | **双轨拆分**：① **Eject 独立导出站**在代码生成期按站点 `structure.json` 静态裁剪 CSS（体积减 60%+）；② **托管多租户端**保留 ~40 KB 首屏核心 CSS，重型低频区块拆分为 `next/dynamic` CSS Modules 按需加载 |
| 把整站编译器搬进浏览器实现 `<50ms` 预览 | 服务端编译器耦合文件与媒体核验，强塞浏览器导致包膨胀与双端逻辑漂移 | **`iframe postMessage` 乐观补丁通道**：设计台内调色、改文案、显隐、间距、排序通过 `postMessage` 在预览 iframe 内毫秒级热更新 DOM/CSS 变量；仅点击「保存候选」时落盘执行一次完整服务端编译 |

---

## 三、分阶段可执行工作包清单（EXEC-00 ~ EXEC-08）

```mermaid
flowchart LR
  subgraph Sprint1["阶段一：止血收口与评测基线（第 1–2 周）"]
    E0["EXEC-00\n资料摄入 Layer 1-3 收口"]
    E1["EXEC-01\nBenchmark 修复 + axe-core"]
    E2["EXEC-02\n路线 B 去阀门风过拟合 + 附件上传"]
  end

  subgraph Sprint2["阶段二：前台真组件与视觉能力跃升（第 3–5 周）"]
    E3["EXEC-03\n补齐 6 大 B2B 核心变体 + Eject 平权"]
    E4["EXEC-04\njson-render 安全原子区块锻造"]
    E5["EXEC-05\n离线 6 行业骨架库 + Playwright DESIGN.md"]
    E6["EXEC-06\n媒体不可变缓存 + sharp 质检 + 异步修图"]
  end

  subgraph Sprint3["阶段三：极速设计台与双轨工程化（第 6–8 周）"]
    E7["EXEC-07\n拆分 7,983 行设计台 + postMessage 热预览 + 真选区截图"]
    E8["EXEC-08\n路线 B 共享 Tailwind v4 池 + TS AST 秒级直改 + 双模沙箱"]
  end

  E0 --> E1 --> E2 --> E3 --> E4
  E2 --> E5 --> E6 --> E7 --> E8
```

---

### 阶段一：止血收口与评测基线（高优 · 零新外部基建）

#### EXEC-00：工作区 Layer 1–3 资料摄入资产收口与死代码清理
- **解决痛点**：工作区已有 2,100+ 行新资料解析与视觉绑款代码处于未提交态，且旧正则解析函数与服装硬编码属性尚未清理。
- **涉及文件**：
  - `apps/platform/src/lib/material-normalizer.ts`
  - `apps/platform/src/lib/material-media.ts`
  - `apps/platform/src/lib/agentic-ingestion.ts`
  - `apps/platform/src/lib/ingestion-verification-gate.ts`
  - `apps/platform/src/lib/site-profile-facts.ts`
- **具体执行步骤**：
  1. 检查并移除 `material-normalizer.ts` 中已被 `exceljs` 取代的旧 `parseXlsxBuffer` 死路径（或仅保留为损坏 ZIP 的纯文本降级兜底并补充单测），对单工作簿内嵌图片增加 `<= 40 MB` 总缓冲熔断与逐图落盘后释放引用。
  2. 移除 `material-media.ts` 中任何同步 `spawnSync` 调 `sharp` 的阻塞调用，统一走进程内异步 `sharp` 实例（设置 `sharp.concurrency(2)` 防止挤占 SSR 线程）。
  3. 将 `site-profile-facts.ts` 中写死的 5 个服装属性替换为按 `dossier.industry` 读取行业属性模板（机械/光学/传感器/电子/服装/通用 B2B）。
- **验证命令与量化 DoD**：
  - `pnpm.cmd exec vitest run tests/material-unpacker.test.ts tests/agentic-ingestion.test.ts tests/ingestion-verification-gate.test.ts` 100% 通过；
  - `pnpm.cmd typecheck` 零报错；带图 `.xlsx` 样本图-款同行自动绑定率 `>= 95%`。

---

#### EXEC-01：修复全链路 Benchmark 套件 + 接入 `axe-core` 与跨站多样性门禁
- **解决痛点**：`tools/bench/runtime.ts:205` 把 `"product-detail"` 写成 `"product"` 导致详情页零覆盖；缺离线语料无法开箱运行；改提示词缺量化回归对比。
- **涉及文件**：
  - `tools/bench/runtime.ts`
  - `tools/bench/score.ts`
  - `tools/verify-storefront.mjs`
  - `[NEW] tools/bench/corpus/{industrial-valve,optical-sensor,apparel-odm,cleanroom-medical}/dossier.json`
- **具体执行步骤**：
  1. 修复 `tools/bench/runtime.ts` 第 205 行 `p.pageType === "product"` → `p.pageType === "product-detail"`，并补充抽检 `category`、`about`、`contact` 页型。
  2. 在 `devDependencies` 安装 `@axe-core/playwright`（MPL-2.0），在 `runtime.ts` 页面探针中增加 WCAG 2.1 AA 扫描（`critical` / `serious` 违规数记入报告）。
  3. 新增 4 套脱敏离线合成基准档案（覆盖多图工业品、少图传感器、服装 ODM、医疗洁净设备），彻底消除 `bench/sites.json` 缺失报错。
  4. 在 `score.ts` 增加**跨站视觉去同质化指标**：对比 4 个基准站渲染后的首屏主色 OKLCH 色差、首屏 DOM 结构签名编辑距离，若两站高度雷同则告警扣分。
- **验证命令与量化 DoD**：
  - `pnpm.cmd bench:runtime` 与 `pnpm.cmd bench:score` 在断网环境下零报错跑完 4 套基准站；
  - 产品详情页评测覆盖率 `100%`，`axe-core` `critical` 违规 `= 0`。

---

#### EXEC-02：解除路线 B 深海蓝阀门过拟合 + 修复 AGY 3,800 字截断 + 三端安全图纸询盘
- **解决痛点**：`code-forge.ts` 硬编码 `#102C3C` 阀门风导致所有行业长一样；`site-designer-skill.ts` 在 AGY 引擎下把档案截断到 3,800 字符丢产品；路线 B 提示词要求上传图纸但后端接口拒收附件。
- **涉及文件**：
  - `packages/generator/src/code-forge.ts`
  - `packages/generator/src/forge-scaffold.ts`
  - `apps/platform/src/lib/site-designer-skill.ts`
  - `apps/platform/src/app/api/inquiries/route.ts`
  - `packages/contracts/src/admin.ts`
- **具体执行步骤**：
  1. **抽离 `#102C3C` 单一风格**：将 `code-forge.ts` 第 869–953 行写死的深海蓝 `#102C3C`、`6,200–7,400px` 和 8 段固定顺序下沉为 `recipes/industrial-heavy.ts`；新增至少 5 套差异化行业视觉配方（精密光学/半导体、服装纺织柔和画报、医疗洁净高白、新能源科技、通用机械），在 Stage 1 生成工作区根目录 `DESIGN.md` 驱动编码。
  2. **拉齐 AGY 上下文预算**：修改 `site-designer-skill.ts` 第 726–728 行，将 AGY 引擎下的 `3800` 字符硬截断提升至 `24000` 字符（与 Codex 同级分块摘要），避免超过 8 款产品时后半部产品被静默截断。
  3. **打通三端安全附件询盘**（平台托管端 `/api/inquiries` + 路线 B 脚手架 + Eject 独立站）：
     - 同时兼容 `application/json`（旧表单零破坏）与 `multipart/form-data`；
     - 严格校验附件：**扩展名白名单**（`.pdf`, `.step`, `.stp`, `.igs`, `.dxf`, `.dwg`, `.png`, `.jpg`, `.webp`, `.zip`）+ **文件头魔数核验**（拒绝伪装成图片的 HTML/SVG/EXE）+ **单文件 `<= 10 MB`、总计 `<= 25 MB`**；
     - 附件以 UUID 文件名存放在非公开数据目录 `tenants/<slug>/inquiry-attachments/`，通过受 `requireSiteAccess` 鉴权保护的后台下载接口读取，严禁直接放入 `public/`，并保留防垃圾蜜罐字段校验。
- **验证命令与量化 DoD**：
  - 用服装档案与光学档案分别跑 `ForgeSitePlan`，生成的 `DESIGN.md` 色板、圆角、首屏比例与段落编排完全分化；
  - 新增 `tests/inquiry-attachments-security.test.ts` 验证正常 PDF/STEP 上传成功、伪造 SVG/HTML 与超大文件 400 拦截、跨租户下载 403 拦截。

---

### 阶段二：前台真组件、区块锻造与视觉管线跃升

#### EXEC-03：补齐 6 大高转化 B2B 变体 JSX + 参数化选型器 + Eject 独立站 100% 平权
- **解决痛点**：契约声明 20 种 Hero 变体但 `BlockRenderer.tsx` 缺 14 种；Eject 导出站丢失 OG、JSON-LD 净化与外链字体离线化。
- **涉及文件**：
  - `packages/storefront-ui/src/BlockRenderer.tsx`
  - `packages/storefront-ui/src/theme.ts`
  - `[NEW] packages/storefront-ui/src/ParametricFilterClient.tsx`
  - `packages/storefront-ui/src/RfqFormClient.tsx`
  - `packages/generator/src/standalone-templates.ts`
- **具体执行步骤**：
  1. 在 `BlockRenderer.tsx` 真实落地 6 个最高转化率的 B2B 首屏变体 JSX：
     - `catalog-search`（首屏型号/参数直搜框 + 热门分类直达胶囊）
     - `inline-rfq`（左价值主张 + 右紧凑快速询价卡，直连蜜罐保护接口）
     - `tabbed-category`（按行业工况/产品系列切换精选产品预览）
     - `carousel-fullbleed` & `carousel-thumbs`（多张已核验产品/厂房实拍轮播，首张 SSR 直出保 LCP，切换交互按需懒加载，遵循 `prefers-reduced-motion` 并带暂停键）
     - `oem-dual-track`（标准品现货选型 vs OEM 图纸定制双分流入口）
  2. 新增**参数化选型器区块（`ParametricFilterClient.tsx`）**：在分类列表页根据当前分类产品实有 `specs` / `attributes` 自动聚合可筛选维度（如口径、压力、波段、材质、认证），支持多条件勾选过滤与“带已选参数一键跳询盘”。
  3. 建立**变体契约一致性单测**：遍历 `BLOCK_VARIANT_CATALOG` 已公开变体，断言 `BlockRenderer` 均能渲染出对应特征 DOM 属性（未实现的实验变体从公开目录显式标记 `experimental: true` 下架，彻底消灭“幽灵选项”）。
  4. **Eject 平权**：将托管端 `generatePageMetadata`、`sanitizeStorefrontJsonLdGraph`、`?product=` 询盘预填、附件接收及离线安全字体栈同步至 `standalone-templates.ts`，移除对 `fonts.googleapis.com` 的硬依赖。
- **验证命令与量化 DoD**：
  - `pnpm.cmd test` 新增变体渲染契约测试 100% 通过；
  - 执行 `pnpm.cmd site:eject <slug>` 导出的独立工程可独立 `next build` 成功，且包含完整 OG、净化 JSON-LD 与附件询盘接口。

---

#### EXEC-04：重塑 Block-Forge — 从 9 字段伪 TSX 升级为 `json-render` 声明式安全原子树
- **解决痛点**：`block-ast.ts` 跑 3 轮 LLM 写 TSX 却只提取 9 个字段，且 `ForgedSection.tsx` 写死白底 `#ffffff` 无法适配深色/暖色主题。
- **涉及文件**：
  - `packages/contracts/src/forged-layout.ts`
  - `apps/platform/src/lib/block-forge.ts`
  - `apps/platform/src/lib/block-ast.ts`
  - `packages/storefront-ui/src/ForgedSection.tsx`
- **具体执行步骤**：
  1. 在 `forged-layout.ts` 新增向后兼容的联合契约 `ForgedSectionSpecSchema = z.union([LegacyForgedLayoutSchema, ForgedNodeTreeSchema])`。
  2. 定义 **14 个严格受控原子节点**：`Section`、`Container`、`Grid`、`Split`、`Stack`、`Card`、`Heading`、`Text`、`StatItem`、`Badge`、`MediaBox`、`SpecPairs`、`TimelineStep`、`SafeLink`：
     - 约束树最大深度 `<= 6`、总节点数 `<= 80`；
     - 所有颜色/圆角/字号仅允许枚举语义 Token（映射到 `--sf-bg`、`--sf-surface`、`--sf-ink`、`--sf-accent`、`--sf-border`），彻底告别硬编码 `#ffffff`；
     - 所有业务文本与图片仅允许绑定只读事实路径（如 `$data.title`、`$item.name`、`$item.specs`、`$item.image`），**禁止自由编造事实字面量、禁止任何脚本或事件属性、链接强制匹配站内安全路由正则**。
  3. 改造 `block-forge.ts` 直接让模型按 JSON Schema 单轮生成 `ForgedNodeTree`，省去虚拟 TS 编译环节，生成耗时降低 60%+。
- **验证命令与量化 DoD**：
  - 旧版 9 字段存档站点渲染 100% 兼容不报错；
  - 新锻造区块在深色工业主题与浅色洁净主题下对比度均达 WCAG AA，且托管端与 Eject 端输出 HTML 完全一致。

---

#### EXEC-05：建设 6 大 B2B 垂直行业离线骨架库 + Playwright 参考站 `DESIGN.md` 提取器
- **解决痛点**：现有 `skeleton-library.json` 15/18 是 SaaS 站且 50% 在线抓取失败，工业大厂因反爬网关实时抓取全灭。
- **涉及文件**：
  - `apps/platform/data/skeleton-library.json`
  - `[NEW] apps/platform/data/design-presets/*.design.md`
  - `packages/ingestor/src/reference-style.ts`
  - `packages/ingestor/src/skeleton-fusion.ts`
- **具体执行步骤**：
  1. **离线优先行业骨架库**：替换 SaaS 样本，离线固化 **6 大 B2B 行业 × 每行业 4 套** 经人工核验的结构基因与 W3C DTCG 设计 Token（工业传感器/自动化、阀门泵管件/重工、光学激光/半导体、医疗器械/洁净室、服装箱包 ODM、新能源/电力电气），建站时 100% 离线毫秒级命中，零外网抓取依赖。
  2. **Playwright 渲染态 Design DNA 提取（面向客户自有旧站/无反爬参考站）**：
     - 使用已有的 `playwright-core` 打开目标 URL（严格遵守合规边界：遇到 Cloudflare Turnstile / CAPTCHA / 403 立即停止并回退行业离线先验，绝不尝试绕过验证）；
     - 在页面上下文读取真实渲染后的 `getComputedStyle`（背景色、主文字色、主按钮色、H1/H2/正文计算字号与行高、圆角、首屏左右分栏几何占比），做 WCAG AA 对比度自动修正后输出 `design.json` + 200 行以内的 `DESIGN.md`（**只提视觉 Token 与几何版式，零参考站文案入库**）。
- **验证命令与量化 DoD**：
  - 骨架库离线可用率从 `50%` 提升至 `100%`；
  - 参考站提取遇到 403/超时在 `5s` 内干净降级至对应行业离线 `DESIGN.md`，建站流程零中断。

---

#### EXEC-06：媒体分发性能优化 + `sharp` 本地感知质检 + 可选异步抠图插件
- **解决痛点**：`/media/derived/*` 每次重验无 `immutable` 缓存且 `readFileSync` 阻塞；`image-service.ts` 本地合成器为空实现。
- **涉及文件**：
  - `apps/platform/src/lib/storefront-media.ts`
  - `apps/platform/src/lib/media-inventory.ts`
  - `packages/adapters/src/image-service.ts`
  - `packages/generator/src/media-processor.ts`
- **具体执行步骤**：
  1. **分级缓存与流式读取**：改造 `storefront-media.ts` 改用异步 `stat` + Web `ReadableStream`：
     - 预览态（`preview === true`）：保持 `private, no-store`；
     - 内容哈希派生图（路径位于 `derived/` 且含哈希段）：下发 `Cache-Control: public, max-age=31536000, immutable`；
     - 普通原始媒体（`/media/<name>.jpg`）：下发 `ETag` + `If-None-Match` `304` 协商缓存（`public, max-age=300, stale-while-revalidate=86400`），兼顾性能与换图即时生效。
  2. **纯 `sharp` 本地确定性增强（零大模型阻塞）**：
     - 在 `media-inventory.ts` 用 `sharp` 64×64 灰度缩略实现 **64-bit dHash 感知去重**（自动折叠同图不同尺寸副本）与 **拉普拉斯边缘方差清晰度评分**（拦截严重模糊缩略图上首屏）；
     - 实现 `image-service.ts` 的 `defaultLocalCompositor`：对已带透明通道的 PNG/WebP（含 PDF `/SMask` 提取出的透明产品图）用 `sharp` 真实合成品牌中性工业展台底色 + 底部柔和接触阴影，并输出 AVIF + WebP 双格式。
  3. **可选异步抠图接口**：在 `tools/local-worker.mjs` 预留异步 `cutout_top_products` 任务槽位（可按需配置本地独立服务或受控前景锁定 API），严禁阻塞 Web 请求线程。
- **验证命令与量化 DoD**：
  - 重复请求 `/sites/<slug>/media/derived/...` 返回 `immutable` 头，普通图带 `If-None-Match` 返回 `304`；
  - 透明底 `/SMask` 产品图自动合成带柔和阴影的统一规格卡片图，100% 不改动产品前景像素。

---

### 阶段三：极速设计台重构与路线 B 工程化提速

#### EXEC-07：拆分 7,983 行 `DesignStudioView` + `postMessage` `<50ms` 热预览 + 真选区 DOM 截图
- **解决痛点**：`DesignStudioView.tsx` 7,983 行/140 Hooks 维护困难；每次微调触发全站重编；`tryCaptureTargetWebp` 只截首张 `<img>` 导致 AI 看不见真实排版；`/media` 接口不支持上传。
- **涉及文件**：
  - `apps/platform/src/admin/views/DesignStudioView.tsx`（拆分为 `apps/platform/src/admin/views/design-studio/{StudioStore,OutlineTree,PreviewStage,InspectorPanel,VersionHistoryDrawer,MediaUploadDrawer}.tsx`）
  - `apps/platform/src/app/api/admin/sites/[slug]/media/route.ts`
  - `apps/platform/src/lib/site-build-orchestrator.ts`
  - `packages/storefront-ui/src/StorefrontPage.tsx`（仅预览态挂载轻量 `postMessage` 监听桥）
- **具体执行步骤**：
  1. **模块化拆解与统一多步版本栈**：将 `DesignStudioView.tsx` 按视图职责拆成 6 个 `< 600` 行的专注组件，合并现有 3 套单步 undo JSON 为统一的追加式版本快照栈（支持多步撤销/重做，消除 409 状态互冲）。
  2. **`<50ms` 预览热补丁桥**：在预览 URL（仅限受鉴权 `/preview/...` 路由，正式站零注入）挂载 80 行客户端监听桥，设计台调节颜色 Token、字体、间距、显隐、文案覆写时通过 `iframe.contentWindow.postMessage` 即时更新 DOM/CSS 变量，点击「保存候选」才落盘编译一次。
  3. **真实选区 DOM 截图 & 原地媒体上传**：
     - 替换 `tryCaptureTargetWebp` 为服务端复用 Playwright 对 `[data-sf-block-id="<id>"]` 节点执行 `locator.screenshot({ type: "webp" })`；
     - 为 `/api/admin/sites/[slug]/media` 新增受 `requireSiteAccess` + `requireAdminSession` 鉴权的 `POST` 图片上传与自动 `sharp` 派生处理。
  4. **编排器编译缓存**：对 `compileSiteManifest` 按输入内容哈希做构建期记忆化，单次建站重复编译次数从 `5–10 次` 降至 `<= 2 次`。
- **验证命令与量化 DoD**：
  - 拆分后每个子组件 `< 600` 行，`pnpm.cmd typecheck` 与 `pnpm.cmd build:platform` 零报错；
  - 设计台调节主色/圆角/标题文字到画面响应延迟 `< 50ms`。

---

#### EXEC-08：路线 B 提速（共享依赖池 Tailwind v4 + 原生 TS AST 秒级直改 + 双模构建沙箱）
- **解决痛点**：路线 B 手写千行原生 CSS 慢且易出响应式 Bug；改几个字也要调大模型重写整文件等 10 分钟；Windows 与 Linux 缺少统一安全构建边界。
- **涉及文件**：
  - `packages/generator/src/forge-scaffold.ts`
  - `packages/generator/src/code-forge.ts`
  - `[NEW] apps/platform/src/lib/forge-ast-fastpath.ts`
  - `[NEW] packages/adapters/src/forge-sandbox-runner.ts`
  - `apps/platform/src/admin/views/ForgeStudioView.tsx`
- **具体执行步骤**：
  1. **共享依赖池 + Tailwind v4 `@theme`**：在平台缓存目录 `.cache/forge-base-deps/` 预装唯一一份锁定版本的 `next` + `react` + `tailwindcss@4` + `lucide-react`，新建源码候选工作区时在 Windows 下通过目录 Junction（Linux 下 symlink）秒级挂载 `node_modules`，磁盘零重复膨胀，生成期 CSS 代码量减少 60%+。
  2. **原生 TypeScript AST 秒级内联编辑（0 Token）**：利用 `forge-source-loader.cjs` 已注入的 `data-sf-source="file:line:col"` 与仓库已安装的 `typescript@5.7.3`，在 `forge-ast-fastpath.ts` 中定位目标 JSX 文本节点或 `src`/`className` 字面量做精确字符偏移替换，保留 `.next` 缓存增量构建，改字/换图耗时从 `10+ 分钟` 压至 `3–8 秒`。
  3. **双模 `ForgeSandboxRunner`**：
     - Windows 本地态：强制 `--ignore-scripts` + 校验 `forge-locks.json` 不可变文件 SHA-256 + 独立工作目录边界 + 超时进程树强杀；
     - Linux 生产态（通过环境变量 `SITEFORGE_SANDBOX_MODE=docker` 启用）：在 `--network=none --cpus=2 --memory=4g --security-opt=no-new-privileges` 容器内执行 `next build`。
- **验证命令与量化 DoD**：
  - `ForgeStudioView` 内联修改标题文案与替换 `/media/...` 图片在 `10s` 内完成热更新且消耗 `0` 模型 Token；
  - 篡改 `forge-locks.json` 保护文件或注入恶意脚本被沙箱门禁 100% 拦截回滚。

---

## 四、全局验收总闸门（每次合并必跑）

任何工作包合入 `main` 前必须同时通过以下 4 项检查（遵循 `AGENTS.md` 规范）：

```powershell
# 1. 全量 TypeScript 类型检查（零 any 扩散）
pnpm.cmd typecheck

# 2. 单元与安全边界测试（含摄入门禁、变体契约、附件魔数、RBAC 权限隔离）
pnpm.cmd test

# 3. 平台生产构建与双端隔离检查（确保 /sites/... 前台零 antd 污染）
pnpm.cmd build:platform

# 4. 离线 4 行业基准站端到端评测（EXEC-01 落地后常驻执行）
pnpm.cmd bench:runtime
pnpm.cmd bench:score
```

---

## 五、推荐立项节奏（下一步怎么开干）

- **今日即可启动（耗时最短、收益最确定）**：**`EXEC-00` + `EXEC-01` + `EXEC-02`**（把工作区已写好的 Excel/PDF 图-款绑定管线干净收口入库，修好 Benchmark 评测尺子，同时解开路线 B 深海蓝单一风格锁死与三端图纸附件上传）。
- **紧随其后（前台视觉与转化质变）**：**`EXEC-03` + `EXEC-04` + `EXEC-05`**（补齐 6 大真 B2B 首屏与参数选型器、`json-render` 原子区块锻造、6 大 B2B 行业离线骨架库）。
- **收官提效（编辑器与源码站提速）**：**`EXEC-06` + `EXEC-07` + `EXEC-08`**。
