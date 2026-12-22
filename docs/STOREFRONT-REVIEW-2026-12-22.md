# 弈昇与诺希的本地整改记录

2026-12-22 · 仅限本地预览。两站均未放行。资料缺口见下方逐项核对表与后台补件清单。浏览器模拟 POST 已拦截，服务端写入测试使用独立临时目录。未部署、未发送询盘、未批准 FAQ 草稿。

## 验收结论

| 站点 | 五维分 | 人工模板感，越低越好 | SEO/GEO 清单 | 路由 | 断链 / 语言回链异常 | 每种语言有效 FAQ |
| --- | --- | --- | --- | --- | --- | --- |
| 弈昇 | 100 → 82 | 17 → 9 | 80 | 96 | 0 / 0 | 英 5、中 5 |
| 诺希 | 100 → 90 | 20 → 10 | 80 | 90 | 0 / 0 | 英 3、中 3 |

人工评分沿用 anti-ai-slop 的 10 项顺序，分别评估视觉、排版、首屏、功能区、文案、结构、背书、交互状态、行业辨识度与风格一致性。整改前分数来自原评审。复核为本轮人工判断，无法与自动分互换。

- 弈昇为 1、1、1、1、1、1、0、1、1、1。型号筛选、尺寸矩阵和工程应用靠前，仍有连续规格卡和部分重复标题，缺真实图纸或配件照片。
- 诺希为 1、1、1、1、1、1、0、1、2、1。以系列实拍、面辅料工艺和打样引导为主。无图系列多，卡片和部分行动按钮仍使用共享样式。

## 复验方法与边界

- 原先弈昇 001 英文分类卡片可用宽 266 px、内容 313 px。原手机导航占 200–243 px。原先 8 组流程均丢失预填上下文。下表截图与尺寸来自本地生产构建。每站抽一条代表路径，弈昇为 001ISUN，诺希为 HY29916。静态校验覆盖 75 项双语卡片、详情、参数及询盘入口，浏览器抽测不等同于每款逐页人工验收。
- 开发预览在并发加载时偶发 React 水合报错，堆栈显示首页外层与隐藏的 Suspense 容器不一致。曾分别在两站桌面首页复现，分站重跑可通过。以本地生产构建进行独立验收，开发模式的偶发问题仍需跟踪。
- 浏览器检查首屏、移动导航、图片、表格标题、卡片边界和参数文字。检查页头、正文、页脚中的联系链接，并点击正文入口。核对表单及拦截请求中的产品名、型号、规格和来源页。弈昇额外测试组合搜索 030ISUN PS、空结果提示及重置 30 行。
- 全量 20 个测试文件共 197 项通过。并发运行时 8 MiB 页面耗时测试曾为 1524 ms，超过 1500 ms 限制。保留原门槛，单工作进程重跑为 549 ms。平台类型检查、Next.js 生产构建和两份独立工程的 TypeScript 检查通过。
- 单测在临时目录测试四组服务端写入和后台查询，拒绝伪造参数、无效来源、错误租户及蜜罐写入。覆盖原件页码、错类、错图、错文、材质丢失、裁切、漏传和过期实测记录。管理员及租户权限测试纳入全量测试。
- 慢加载时曾出现脚本就绪前直接发送原生表单的情况。现提交按钮和参数筛选均在脚本就绪后启用，禁用脚本时不支持在线提交。浏览器测试不修改后端数据。
- 原始问答条目弈昇 76、诺希 74，英文原本各有 8 个不同问句。现按语言规范化问句和答案，过滤缺少来源、空泛和过短的回答。弈昇另有 18 条待审草稿，未计入。
- 对照原件单独维护 catalog-review.json。文件摘要用于检测资料和商品图变动，商品事实按复核记录比对。语义判断依赖首次人工核实，禁止从待审输出直接覆盖复核记录。发现错类、严重图文不符、参数偏差、缺少实测或询盘传递失败即阻止交付。
- 本地预览运行时执行 `node tools/verify-storefront.mjs --tenant <slug> --port 3111 --save`。需要 playwright-core 与本机浏览器。再执行 `node --import tsx .agents/skills/siteforge-site-designer/scripts/audit-site-quality.ts <slug> --save`。未放行时返回非零退出码。重新生成站点后应重新实测。


## 弈昇逐项核对

[原件核对记录](../workspaces/xg/dossier/catalog-review.json) · [待补件](../workspaces/xg/dossier/artifacts/supplement.md) · [五维审计](../workspaces/xg/dossier/artifacts/skill-quality.json) · [巡检](../workspaces/xg/dossier/artifacts/maintenance.json) · [浏览器测量](../workspaces/xg/dossier/artifacts/storefront.json) · [整改前测量](../workspaces/xg/dossier/artifacts/qa-20261222/before.json)

| 语言和视口 | 首页 | 分类 | 详情 | 联系 | 吸顶高度 | 目标卡片宽度 / 内容宽度 | 预填 / 模拟提交 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| en 1440×900 | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-en-1440-home.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-en-1440-category.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-en-1440-detail.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-en-1440-contact.png) | 69 px | 377 / 377 px | 通过 / 通过 |
| zh 1440×900 | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-zh-1440-home.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-zh-1440-category.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-zh-1440-detail.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-zh-1440-contact.png) | 69 px | 377 / 377 px | 通过 / 通过 |
| en 375×812 | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-en-375-home.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-en-375-category.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-en-375-detail.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-en-375-contact.png) | 65 px | 333 / 333 px | 通过 / 通过 |
| zh 375×812 | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-zh-375-home.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-zh-375-category.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-zh-375-detail.png) | [截图](../workspaces/xg/dossier/artifacts/qa-20261222/xg-zh-375-contact.png) | 65 px | 333 / 333 px | 通过 / 通过 |

取消重复的型号数量卡后，五维评分器对弈昇首屏缺少单独量化指标卡扣了 3 分，实际型号数仍在导语和矩阵中。公司说明 L17–35 将 ISUN 列为品牌及国际销售主体，将 YUECHENG 列为自有制造基地。两者均已从客户背书移除。分类体系 L783 的 001–027 基本同号只作索引，替换前须核图。L447 与 L709 的 027 结构标注冲突，预览不宣称其 V 数。030 按 L499–509 展示 592×592 mm、96 mm Header、PS，未推算深度。

| 编号 | ISUN | YUECHENG |
| --- | --- | --- |
| 028 | 活性炭框，全 ABS，25 mm Header | 板式，PVC，46/70/90/120/150/220 mm Header |
| 029 | 活性炭圆筒，全 ABS，φ145×600 或 φ145×450 mm | 板式，PS，96 mm Header |
| 030 | 板式，PS，96 mm Header | 箱式，PVC，20/25 mm Header |

差异取自分类体系 L757–783。L833 要求发布前复核，仍缺 ISUN catalog.pdf 和 YueCheng catalogue.pptx。8 项产品线只在公司介绍中列名，单列处理。现有材料未提供可核实的商品图、客户证明、业务邮箱、电话及营业地址。保留在线询盘，未将资料中的待确认年份用于背书。

| 名称 | 分类 | 尺寸及边框，单位 mm | 材质 | 原件位置 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 001ISUN 5V 顶部 25mm 有头框架 | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×292，边框 25 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L139 | 按分类体系核对 |
| 002ISUN 5V 有头框架，610 系列 | V 型有头过滤器框架 | 尺寸 610×(610/490/287/Custom)×292，边框 25 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L149 | 按分类体系核对 |
| 003ISUN 标准 4V 有头框架 | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×292，边框 25 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L171 | 按分类体系核对 |
| 004ISUN 20mm 窄边 4V 框架 | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×292，边框 20 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L181 | 按分类体系核对 |
| 005ISUN 四面注胶型 4V 框架 | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×292，边框 20 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L191 | 按分类体系核对 |
| 006ISUN 四面注胶型 4V 框架（加深款） | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×292，边框 20 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L201 | 按分类体系核对 |
| 007ISUN 标准 4V 有头框架 | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×292，边框 20 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L211 | 按分类体系核对 |
| 008ISUN 标准 4V 有头框架 | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×292，边框 25 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L221 | 按分类体系核对 |
| 009ISUN 4V 框架，深度 400 | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×400，边框 25 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L231 | 按分类体系核对 |
| 010ISUN 3V 有头框架，ABS+PVC | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×292，边框 25 | ABS+PVC | ISUN_官网产品分类体系.docx#L253 | 按分类体系核对 |
| 011ISUN 3V 框架，深度 400 | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×400，边框 25 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L263 | 按分类体系核对 |
| 012ISUN 3V 框架，490 宽度系列 | V 型有头过滤器框架 | 尺寸 490×(592/490/287/Custom)×292，边框 25 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L273 | 按分类体系核对 |
| 013ISUN 3V 框架，395 宽度系列 | V 型有头过滤器框架 | 尺寸 395×(592/490/287/Custom)×292，边框 25 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L283 | 按分类体系核对 |
| 014ISUN 2V 有头框架，ABS+PVC | V 型有头过滤器框架 | 尺寸 592×(592/490/287/Custom)×292，边框 20 | ABS+PVC | ISUN_官网产品分类体系.docx#L305 | 按分类体系核对 |
| 015ISUN 2V 框架，287 宽度系列 | V 型有头过滤器框架 | 尺寸 287×(592/490/287/Custom)×292，边框 25 | 全 ABS 或 ABS+PVC | ISUN_官网产品分类体系.docx#L315 | 按分类体系核对 |
| 016ISUN 绿色初效过滤框，带褶状滤网支撑 | 初效框架与模块 | 尺寸 592×592×130 | 全 ABS | ISUN_官网产品分类体系.docx#L343 | 按分类体系核对 |
| 017ISUN 顶出式模块框架 | 初效框架与模块 | 尺寸 300×300×295 | 全 ABS | ISUN_官网产品分类体系.docx#L355 | 按分类体系核对 |
| 018ISUN 长条型模块框架 | 初效框架与模块 | 尺寸 300×440×145 / 591×440×145 | 全 ABS | ISUN_官网产品分类体系.docx#L367 | 按分类体系核对 |
| 019ISUN 大风量无头 HEPA 框架 2V | 大风量 HEPA 框架 | 尺寸 292×287×610 | ABS+PVC | ISUN_官网产品分类体系.docx#L395 | 按分类体系核对 |
| 020ISUN 大风量无头 HEPA 框架 4V 或 5V | 大风量 HEPA 框架 | 尺寸 292×305×610 | ABS+PVC | ISUN_官网产品分类体系.docx#L413 | 按分类体系核对 |
| 021ISUN 大风量无头 HEPA 框架 4V 或 5V | 大风量 HEPA 框架 | 尺寸 490×592×292 | ABS+PVC | ISUN_官网产品分类体系.docx#L421 | 按分类体系核对 |
| 022ISUN 大风量无头 HEPA 框架 4V 或 5V | 大风量 HEPA 框架 | 尺寸 610×610×292 | ABS+PVC | ISUN_官网产品分类体系.docx#L429 | 按分类体系核对 |
| 023ISUN 大风量无头 HEPA 框架 4V 或 5V | 大风量 HEPA 框架 | 尺寸 610×610×292 | ABS+PVC | ISUN_官网产品分类体系.docx#L437 | 按分类体系核对 |
| 024ISUN 大风量无头 HEPA 框架 6V | 大风量 HEPA 框架 | 尺寸 610×610×292 | ABS+PVC | ISUN_官网产品分类体系.docx#L463 | 按分类体系核对 |
| 025ISUN 板式框架，无 Header | 板式与卡式框架 | 尺寸 592×592×292 | 全 ABS | ISUN_官网产品分类体系.docx#L487 | 按分类体系核对 |
| 026ISUN 25mm Header 卡式框，带金属护网 | 板式与卡式框架 | 尺寸 592×592×292，边框 25 | 全 ABS | ISUN_官网产品分类体系.docx#L511 | 按分类体系核对 |
| 027ISUN 大风量无头 HEPA 框架 | 大风量 HEPA 框架 | 尺寸 610×400×150 | ABS+PVC | ISUN_官网产品分类体系.docx#L445 | 明细 L447 标 IV，速查表 L709 标 4V，须复核结构 |
| 028ISUN 25mm Header 活性炭框 | 活性炭产品 | 尺寸 592×287×292 / 287×287×292，边框 25 | 全 ABS | ISUN_官网产品分类体系.docx#L539 | 按 §5 分列双品牌。原件 L833 要求发布前对照两本原始目录再确认 |
| 029ISUN 圆筒式活性炭过滤器外壳 | 活性炭产品 | 尺寸 φ145×600 / φ145×450 | 全 ABS | ISUN_官网产品分类体系.docx#L551 | 按 §5 分列双品牌。原件 L833 要求发布前对照两本原始目录再确认 |
| 030ISUN 96mm Header 板式框架 | 板式与卡式框架 | 尺寸 592×592，边框 96 | PS | ISUN_官网产品分类体系.docx#L499 | 按 §5 分列双品牌。原件 L833 要求发布前对照两本原始目录再确认 |
| 塑料过滤器框架 | 暖通与过滤产品线 | 产品线 | 未提供 | ISUN_AboutUs_公司描述.docx#L45 | 公司简介列明的产品线，无独立型号或逐项规格 |
| 中央空调过滤器 | 暖通与过滤产品线 | 产品线 | 未提供 | ISUN_AboutUs_公司描述.docx#L45 | 公司简介列明的产品线，无独立型号或逐项规格 |
| 普通及耐高温插件过滤器 | 暖通与过滤产品线 | 产品线 | 未提供 | ISUN_AboutUs_公司描述.docx#L45 | 公司简介列明的产品线，无独立型号或逐项规格 |
| 空调送风净化元件 | 暖通与过滤产品线 | 产品线 | 未提供 | ISUN_AboutUs_公司描述.docx#L45 | 公司简介列明的产品线，无独立型号或逐项规格 |
| 标准 V 型框架 | 暖通与过滤产品线 | 产品线 | 未提供 | ISUN_AboutUs_公司描述.docx#L45 | 公司简介列明的产品线，无独立型号或逐项规格 |
| 大风量 HEPA 框架产品线概览 | 暖通与过滤产品线 | 产品线 | 未提供 | ISUN_AboutUs_公司描述.docx#L45 | 公司简介列明的产品线，无独立型号或逐项规格 |
| 板式与卡式框架产品线概览 | 暖通与过滤产品线 | 产品线 | 未提供 | ISUN_AboutUs_公司描述.docx#L45 | 公司简介列明的产品线，无独立型号或逐项规格 |
| 活性炭产品系列概览 | 暖通与过滤产品线 | 产品线 | 未提供 | ISUN_AboutUs_公司描述.docx#L45 | 公司简介列明的产品线，无独立型号或逐项规格 |


## 诺希逐项核对

[原件核对记录](../workspaces/nuoxi-preview/dossier/catalog-review.json) · [待补件](../workspaces/nuoxi-preview/dossier/artifacts/supplement.md) · [五维审计](../workspaces/nuoxi-preview/dossier/artifacts/skill-quality.json) · [巡检](../workspaces/nuoxi-preview/dossier/artifacts/maintenance.json) · [浏览器测量](../workspaces/nuoxi-preview/dossier/artifacts/storefront.json) · [整改前测量](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/before.json)

| 语言和视口 | 首页 | 分类 | 详情 | 联系 | 吸顶高度 | 目标卡片宽度 / 内容宽度 | 预填 / 模拟提交 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| zh 1440×900 | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-zh-1440-home.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-zh-1440-category.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-zh-1440-detail.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-zh-1440-contact.png) | 69 px | 268 / 268 px | 通过 / 通过 |
| en 1440×900 | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-en-1440-home.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-en-1440-category.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-en-1440-detail.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-en-1440-contact.png) | 69 px | 268 / 268 px | 通过 / 通过 |
| zh 375×812 | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-zh-375-home.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-zh-375-category.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-zh-375-detail.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-zh-375-contact.png) | 65 px | 335 / 335 px | 通过 / 通过 |
| en 375×812 | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-en-375-home.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-en-375-category.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-en-375-detail.png) | [截图](../workspaces/nuoxi-preview/dossier/artifacts/qa-20261222/nuoxi-preview-en-375-contact.png) | 65 px | 335 / 335 px | 通过 / 通过 |

足球画册第 2 页仅有 7 个款号和图片。按版面对应提取透明底商品图，未按图片出现顺序分配。公司简介第 8 页给出品类，第 9 页起的系列图只在有依据时使用。全目录 14 项有对应图片，23 项留空，含 6 项瑜伽健身条目。37 项均无可追溯逐款数值规格。未将货号、工厂人数或年产量当作尺码或克重。

总部见简介第 5 页，业务邮箱见第 29 页。集团含三家公司，签约主体及电话待核。第 6 页有合作品牌拼写差异，未对外展示该项。页脚已清除跨行业文案。

| 名称 | 分类 | 原件位置 | 对应图 | 缺口 |
| --- | --- | --- | --- | --- |
| HY29916 白色短袖足球衣 | 足球与训练服 | E001_足球_Soccer_Collection.pdf#p2 | p2@HY29916 | 缺原厂尺码表、克重及成分，禁止推定 |
| HY29806 黑色长款连帽外套 | 外套与日常服装 | E001_足球_Soccer_Collection.pdf#p2 | p2@HY29806 | 缺原厂尺码表、克重及成分，禁止推定 |
| 3125FL0010-M 藏蓝半拉链训练上衣 | 足球与训练服 | E001_足球_Soccer_Collection.pdf#p2 | p2@3125FL0010-M | 缺原厂尺码表、克重及成分，禁止推定 |
| HY30206 黑色运动背心 | 足球与训练服 | E001_足球_Soccer_Collection.pdf#p2 | p2@HY30206 | 缺原厂尺码表、克重及成分，禁止推定 |
| HY30307 黑色运动短裤 | 足球与训练服 | E001_足球_Soccer_Collection.pdf#p2 | p2@HY30307 | 缺原厂尺码表、克重及成分，禁止推定 |
| 3156FL0373 黑色连帽夹克 | 外套与日常服装 | E001_足球_Soccer_Collection.pdf#p2 | p2@3156FL0373 | 缺原厂尺码表、克重及成分，禁止推定 |
| 3136FL4162 黑色短款绗缝外套 | 外套与日常服装 | E001_足球_Soccer_Collection.pdf#p2 | p2@3136FL4162 | 缺原厂尺码表、克重及成分，禁止推定 |
| 男女时尚运动鞋 | 运动鞋 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及鞋款规格、对应商品图 |
| 男女专业跑鞋 | 运动鞋 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及鞋款规格、对应商品图 |
| 男女飞织鞋 | 运动鞋 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及鞋款规格、对应商品图 |
| 童鞋 | 运动鞋 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及鞋款规格、对应商品图 |
| 女士瑜伽紧身裤 | 瑜伽与健身 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 紧身衣 | 瑜伽与健身 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 运动文胸 | 瑜伽与健身 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 健身衣 | 瑜伽与健身 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 健身裤 | 瑜伽与健身 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 男士针梭织短裤 | 足球与训练服 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 女士棒球裙 | 瑜伽与健身 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| T恤衫 | 足球与训练服 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 休闲时尚T恤衫 | 足球与训练服 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 短袖足球运动套装 | 足球与训练服 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 功能T恤 | 足球与训练服 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 梭织棉衣 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 羽绒服 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 马甲 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 针织羊羔绒夹克 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 针梭织复合夹克 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p8 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 运动休闲装系列 | 足球与训练服 | 诺希集团简介_v3.0.pdf#p9 | p9 | 系列资料，缺逐款编号、尺码及克重、面料成分 |
| POLO休闲系列套 | 足球与训练服 | 诺希集团简介_v3.0.pdf#p10 | p10 | 系列资料，缺逐款编号、尺码及克重、面料成分 |
| 童装系列 | 足球与训练服 | 诺希集团简介_v3.0.pdf#p11 | p11 | 系列资料，缺逐款编号、尺码及克重、面料成分 |
| 棉羽系列 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p18 | p18 | 系列资料，缺逐款编号、尺码及克重、面料成分 |
| 摇粒绒系列 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p17 | p17 | 系列资料，缺逐款编号、尺码及克重、面料成分 |
| 开衫系列 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p20 | p20 | 系列资料，缺逐款编号、尺码及克重、面料成分 |
| 长款棉服系列 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p21 | p21 | 系列资料，缺逐款编号、尺码及克重、面料成分 |
| 夹克 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p26 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 牛仔裤 | 外套与日常服装 | 诺希集团简介_v3.0.pdf#p26 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
| 针织卫衣 | 足球与训练服 | 诺希集团简介_v3.0.pdf#p26 | 无 | 系列资料，缺逐款编号、尺码及克重、面料成分、对应商品图 |
