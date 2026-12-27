# Velaire Studio 源码建站对照

两次任务都使用 SiteForge 的源码定制模式。站点标识不同，企业档案、6 款商品、3 个分类、6 张原图和[设计要求](design-brief.txt)相同。企业和联系方式均为演示数据。两个站点都未发布。

| 引擎 | 完整工程 | 适合对照的页面 |
| --- | --- | --- |
| Codex CLI | [velaire-studio-lab](../../workspaces/velaire-studio-lab/site/) | `/en/fit-development/`、`/en/private-label/` |
| AGY CLI | [velaire-studio-agy](../../workspaces/velaire-studio-agy/site/) | `/en/craftsmanship/`、`/en/small-batch/` |

![桌面首页对照，左侧为 Codex，右侧为 AGY](desktop.png)

[查看手机首页对照](mobile.png)

## 在后台用同一份资料重新建站

1. 按[本机配置说明](../FORGE-OPS.md#ai-源码定制)启动平台和 Worker。使用管理员账号进入「建站与更新 → 新建与站点管理 → 同资料建站」。
2. 选择「Velaire Studio · 内置服装示例」，点击「读取并核对资料」。平台校验演示档案、设计要求与原图，按已确认的对应关系绑定 `VS-01` 到 `VS-06` 六款产品。这个映射只用于内置示例。
3. 勾选一个或两个引擎，检查新站标识。只有提交才会使用模型额度。两个任务独立执行，原有站点不会被替换。已有本机任务的原提交人也可选择某座源码站作为输入来源。
4. 两个候选通过验收后打开「源码站对照」。可检查原始资料、档案、图片和设计要求是否相同，同步切换页面和滚动，或分别选择不同的专属频道。选择首页、联系页或首款产品页后，可用「保存验收对照图」下载所选设备的对照图。

## 从源码预览

在新检出的仓库根目录使用 Node.js 22 和 pnpm 10。以下步骤只构建已保存的页面，无需 CLI 登录、数据库、队列或模型调用。

```sh
pnpm install --frozen-lockfile
pnpm --dir workspaces/velaire-studio-lab/site --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --dir workspaces/velaire-studio-lab/site --ignore-workspace run build:static
pnpm --dir workspaces/velaire-studio-agy/site --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --dir workspaces/velaire-studio-agy/site --ignore-workspace run build:static
```

分别在两个终端启动预览。端口已有服务时，可用 `--port` 指定其他空闲端口。

```sh
pnpm site:forge-preview velaire-studio-lab --port 3020
```

```sh
pnpm site:forge-preview velaire-studio-agy --port 3021
```

打开 [Codex 首页](http://127.0.0.1:3020/en/) 和 [AGY 首页](http://127.0.0.1:3021/en/)，搜索 `VS-03`，进入 Alba Long Coat 商品页并测试询盘。这里的静态预览只校验输入，模拟询盘不入库。仓库没有提交本机审批记录和任务签名，预览时无需加 `--candidate`。

## 样例如何生成

- **输入准备**　测试时整理了虚构的[企业与商品资料](../../workspaces/velaire-studio-lab/dossier/raw/materials/collection.json)，将仓库 [runway](../../apps/platform/public/runway/) 的 `look-1.webp` 至 `look-6.webp` 按顺序重命名为 `VS-01.webp` 至 `VS-06.webp`。原上传包的根目录放置这 6 张图片和 `collection.json`。两次请求均为英文站，示例域名为 `https://velaire.example.com`。
- **平台流程**　通过后台管理 API 提交任务。SiteForge 解析资料并生成脚手架，队列调用所选 CLI 规划页面并生成源码，随后编译、运行 Playwright 双视口检查和模拟询盘，并根据审稿结果返工。脚手架负责路由基础设施、资料读取、健康检查和询盘接口。
- **调试介入**　Codex 版经历了构建失败和服装术语、款号误判。修正平台校验规则后，从已签名的源码重试。AGY 首次生成中断，调整为分批写入。自动返工后修复了标题与导航跨行导致的 SKU 误判，暂停并恢复任务，再次验收。两次都保留了 CLI 生成的页面，未手改页面来通过验收。对比截图由额外的本地工具制作。
- **验收范围**　提交前逐一核对了每站 13 个生成文件与各自的签名检查点。每站均导出 14 个内容页和 1 个语言入口，完成 30 次浏览器访问和 30 次模拟询盘。重新调用模型可能产生不同页面，复现本次结果请使用上方的已保存源码。

**发布前需核实**　AGY 版的联系页和询盘成功提示承诺一个工作日内回复。原资料只提供了首样需要 10 个工作日的信息。这里保留了原始文案，以便对照。更新后的流程会同时检查联系页和提交回执，并要求生成引擎定向修复。历史分数没有包含这项检查。

### 开发回归检查

在安装好构建依赖与 Playwright 浏览器后，可在仓库根目录用 PowerShell 回放本组样例。测试在临时目录重建两份前台工程，模拟规划、源码回执、定向修复和评分，实际执行编译、双视口浏览和模拟询盘。此项不调用外部模型。

```powershell
$env:SITEFORGE_TEST_VELAIRE = "1"
pnpm exec vitest run tests/forge-flow.test.ts -t "离线回放 Velaire"
Remove-Item -LiteralPath Env:SITEFORGE_TEST_VELAIRE
```

每个样例的 `dossier/` 包含演示档案和原始资料，`site/` 是独立 Next.js 工程。只有选定的演示文件进入版本库。客户资料、私有任务目录、询盘、环境变量、依赖和构建产物继续留在本机。试用其他企业资料时请新建站点，避免覆盖样例或将真实数据写入已跟踪的文件。
