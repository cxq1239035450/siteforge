# SiteForge 路线 B（Coding Agent 实时源码建站）可执行操作手册

本手册给出**从零环境检查、一键实时生成高端独立站、本地预览、对话增量改代码，到安全门禁与独立上线部署**的完整可执行命令。

---

## 一、前置环境

使用 Node.js 22、pnpm 10、可用的 Chromium 渠道和已登录的 Codex CLI 或 AGY CLI。本机运行 `pnpm infra:up` 后使用 `pnpm local:configure codex-cli` 或 `pnpm local:configure agy-cli`。通过 `CODEX_CLI_PATH` 或 `AGY_CLI_BIN` 指定原生程序路径。结构化模式将模型生成的源码按文件清单写入工程。原生写模式分别使用 `--sandbox workspace-write` 或 `--mode accept-edits --sandbox`。后台队列可用 `pnpm worker:local` 单独启动，`pnpm local:check` 检查 CLI 登录、任务表、队列和浏览器。完整生成和改版需要读图能力。使用低权限隔离环境。仅生成脚手架无需调用模型。

```dotenv
AGENT_PROVIDER=agy-cli
AGY_FORGE_MODE=structured
# AGENT_PROVIDER=codex-cli
# CODEX_FORGE_MODE=structured
# CODEX_FORGE_REASONING=medium
# CODEX_FORGE_TIMEOUT_MS=900000
# AGY_FORGE_MODEL=
# AGY_FORGE_EFFORT=medium
# AGY_FORGE_TIMEOUT_MS=600000
# BROWSER_CHANNEL=msedge
```

`pnpm site:forge` 读取 `apps/platform/.env.local` 与 `.env.siteforge-local`。后台队列模式的审批、下载、独立部署及询盘授权见[部署与验收手册](FORGE-OPS.md)。以下直接执行的 CLI 写入指定的本地工程，不能替代后台审批。

单次命令可加 `--provider codex-cli` 或 `--provider agy-cli`，无需修改默认引擎。完整建站可使用 `--brief-file docs/velaire/design-brief.txt` 读取 1 至 600 个字符的设计要求。仅使用可提供给模型的文本或 Markdown 文件。

后台的「同资料建站」支持两个任务复用同一份已核对的资料，保留原域名和设计要求。直接使用 `--from` 时新站会得到自己的示例域名。对照两座已验收的站点可在「新建与站点管理 → 源码站对照」选择设备、同步切换页面并下载验收截图。

## 二、核心执行命令（直接复制运行）

### 1. 基于已有企业资料，一键实时生成全新定制独立站

系统会自动完成：**复制核验事实源与实拍图 → 预置不可变底座 → 创意总监规划多级导航与专属频道 → Coding Agent 实时写 React/Next.js 源码 → 自动装包与 `tsc` + `build:static` 最多 3 轮编译自愈 → 底座防篡改与反幻觉门禁**。

```powershell
# 示例 A：用诺希服饰（nuoxi-arch）真实资料生成高端定制独立站 nuoxi-forge
pnpm site:forge nuoxi-forge --from nuoxi-arch

# 示例 B：用弈昇空气过滤框架（xg）真实资料生成高端工业定制站 xg-forge
pnpm site:forge xg-forge --from xg
```

> 预计耗时：约 2–5 分钟（取决于模型响应速度与产品路由数）。运行日志会实时打印每个阶段进度（`plan` → `scaffold` → `code-round-1` → `code-round-2` → `install` → `typecheck` → `build` → `self-heal`）。

### 2. 本地零依赖即时预览（含本地询盘测试）

生成通过后，预览服务仅监听回环地址，表单只做字段校验。

```powershell
# 默认端口 3020，打开 http://127.0.0.1:3020/
pnpm site:forge-preview nuoxi-forge

# 如需同时对比两座站点，可指定不同端口
pnpm site:forge-preview xg-forge --port 3021

# 后台队列通过验收后，读取本次已校验的候选
pnpm site:forge-preview xg-forge --candidate --port 3020
```

### 3. 对话式增量修改源码（不推倒重来，精准改页面/模块/导航）

预览后如果想新增顶栏 Tab、调整某屏布局、增加交互组件或换配色风格，直接用 `--edit` 下发中文指令，Coding Agent 会基于现有源码增量修改并自动重新编译自愈：

```powershell
# 示例 1：新增顶栏 Tab 与专属页面
pnpm site:forge nuoxi-forge --edit "在顶栏增加「品质认证」一级导航，对应 /quality 页面，展示全部真实认证与生产质检流程"

# 示例 2：改造首页某屏交互体验
pnpm site:forge nuoxi-forge --edit "把首页首屏改成深墨绿杂志全出血大图，并在产品橱窗区增加按款式关键词实时搜索框"

# 示例 3：局部调整配色与字距
pnpm site:forge xg-forge --edit "把全站改成浅灰白精密工业风，保留深海蓝主导航，增大参数表格文字可读性"
```

### 4. 分步调试与仅校验命令

```powershell
# 仅初始化不可变底座（不调用大模型，适合检查 dossier 与锁定文件）
pnpm site:forge demo-forge --from nuoxi-arch --scaffold-only

# 手工微调代码后，仅重跑锁定校验 + tsc + build:static + 安全反幻觉门禁
pnpm site:forge nuoxi-forge --build-only
```

---

## 三、产出目录与审核清单

每次执行后，所有文件均隔离在 `workspaces/<targetSlug>/` 中，绝不污染母仓：

```text
workspaces/<targetSlug>/
├─ dossier/
│  ├─ dossier.json                     # 单一企业事实源（锁定只读）
│  ├─ raw/media/                       # 原始核验实拍图
│  ├─ inquiries/                      # 仅保留正式询盘，测试提交不写入
│  └─ artifacts/
│     ├─ forge-plan.json               # Stage 1 创意总监规划（多级导航/频道/设计规范）
│     └─ forge-report.json             # 最终执行报告（耗时、自愈轮次、门禁结果）
└─ site/                               # 零母仓依赖的独立 Next.js 16 源码工程
   ├─ forge-locks.json                 # 不可变底座 SHA-256 锁定清单
   ├─ src/
   │  ├─ data/dossier.json             # 锁定事实源
   │  ├─ lib/dossier.ts                # 锁定事实读取与 SEO/JSON-LD 工具库
   │  ├─ app/api/inquiries/route.ts    # 锁定防垃圾蜜罐询盘接口
   │  ├─ app/**                        # Coding Agent 实时生成的多语种定制页面
   │  └─ components/**                 # Coding Agent 实时生成的多级导航与高端 B2B 组件
   ├─ public/media/                    # 站点实拍媒体资源
   └─ out/                             # 纯静态导出整站 HTML/CSS/JS（可直接上线）
```

### 上线前必查 5 项（对照 `forge-report.json` 与浏览器预览）
1. `buildPassed: true` 且 `gate.ok: true`（底座锁定 0 篡改、0 危险代码、0 占位词、0 外部图床）。
2. 浏览器 `1440px` 桌面与 `375px` 手机视口检查：多级下拉菜单展开正常、无横向滚动条、无裂图。
3. 核对中文 `/zh` 与英文 `/en` 切换是否保留当前路径后缀，无中英混杂。
4. 抽查 2–3 个产品详情页：规格参数与 `dossier.json` 原件来源锚点一致，无虚构参数。
5. 用本地预览提交测试表单并核对 `preview: true`。确认客户询盘记录数不变。

---

## 四、独立部署方式（两种模式任选）

`--build-only` 默认只校验编译与静态门禁。如需双视口与视觉打分，使用 `--build-only --vision`。这种校验不会自动改写源码。

### 方式 A：纯静态托管（Nginx / 宝塔 / Cloudflare Pages / OSS + CDN）
直接把 `workspaces/<targetSlug>/site/out/` 目录上传至静态托管服务即可。如需接收线上询盘，在构建前配置平台或外部网关地址：
```powershell
cd workspaces/nuoxi-forge/site
$env:NEXT_PUBLIC_INQUIRY_ENDPOINT = "https://your-platform-domain.com/api/inquiries"
pnpm build:static
```

### 方式 B：全栈独立服务 / Docker 容器（自带 `/api/inquiries` 接口）
```powershell
cd workspaces/nuoxi-forge/site
pnpm build:standalone
pnpm start
# 默认监听 http://127.0.0.1:3020
```

---

## 五、常见问题排查

| 现象 | 原因 | 解决方法 |
|---|---|---|
| CLI 未配置 | 未读取到本机配置 | 核查 `AGENT_PROVIDER`、原生 CLI 路径和 Worker 启动环境 |
| 模型请求失败 | 未登录或网络不可用 | 使用 `agy login --status` 或 `codex login status` 检查执行账户，核对代理和模型配额 |
| AGY 在生成文件时中断 | 结构化结果缺失、输出不完整或上游异常 | `AGY_FORGE_MODE=structured` 会逐批生成布局、组件、首页、专属频道和目录等文件。任务中心显示当前批次。已配置签名且有完整批次时，由原提交人重试失败的队列任务，继续未完成的批次。直接运行 CLI 时没有队列检查点 |
| 源码生成超时 | 复杂页面单轮耗时过长 | 按所选引擎调整 `AGY_FORGE_TIMEOUT_MS` 或 `CODEX_FORGE_TIMEOUT_MS`，并检查推理强度是否受模型支持 |
| `pnpm install --offline` 失败 | 本地 pnpm store 缺少某依赖 | 确保本机联网后重跑一次 `pnpm site:forge <slug> --build-only` |
| 3 轮自愈后仍构建失败 | 某组件存在顽固类型或导出冲突 | 查看 `workspaces/<slug>/dossier/artifacts/forge-report.json` 中的报错堆栈，执行 `pnpm site:forge <slug> --edit "修复 ... 报错"` 继续定向修复 |
