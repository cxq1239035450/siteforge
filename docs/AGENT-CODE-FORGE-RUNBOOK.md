# SiteForge 路线 B（Coding Agent 实时源码建站）可执行操作手册

本手册给出**从零环境检查、一键实时生成高端独立站、本地预览、对话增量改代码，到安全门禁与独立上线部署**的完整可执行命令。

---

## 一、前置环境核对（只需检查一次）

1. **Node.js 22 + pnpm 10**，已在仓库根目录完成 `pnpm install`。
2. **本机 Codex CLI 已安装并登录**（路线 B 使用受限目录写沙箱 `--sandbox workspace-write`）：

```powershell
# 1. 确认 codex 可执行文件在 PATH 中
where.exe codex

# 2. 检查登录态（未登录则先执行 codex login）
codex login status
```

3. **确认环境变量已开启 `codex-cli`**（仓库已默认写在 `apps/platform/.env.local` 中，`pnpm site:forge` 会自动读取）：

```env
AGENT_PROVIDER=codex-cli
# 可选：指定模型与推理强度（默认 medium，超时 600000ms）
# CODEX_FORGE_MODEL=gpt-5.4
# CODEX_FORGE_REASONING=medium
# CODEX_FORGE_TIMEOUT_MS=600000
```

---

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

生成通过后，直接拉起零依赖静态预览服务，在浏览器查看完整多级导航、交互橱窗、实拍产品详情与移动端效果：

```powershell
# 默认端口 3020，打开 http://127.0.0.1:3020/
pnpm site:forge-preview nuoxi-forge

# 如需同时对比两座站点，可指定不同端口
pnpm site:forge-preview xg-forge --port 3021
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
│  ├─ inquiries/inquiries.jsonl        # 本地预览测试询盘记录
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
5. 提交一条测试询盘，确认在 `workspaces/<targetSlug>/dossier/inquiries/inquiries.jsonl` 正常落盘。

---

## 四、独立部署方式（两种模式任选）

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
| 报错 `需要配置 AGENT_PROVIDER=codex-cli` | 未读取到本机 env | 确认 `apps/platform/.env.local` 含 `AGENT_PROVIDER=codex-cli`，或在终端执行 `$env:AGENT_PROVIDER="codex-cli"` |
| 报错 `Coding Agent 退出码 1` | Codex 未登录或网络代理不可达 | 先运行 `codex login status` 核查登录态，或检查终端 `HTTP_PROXY`/`HTTPS_PROXY` |
| 报错 `Coding Agent 执行超时` | 复杂页面单轮耗时超过 10 分钟 | 调大超时 `$env:CODEX_FORGE_TIMEOUT_MS="900000"` 或用 `--reasoning low` 加速 |
| `pnpm install --offline` 失败 | 本地 pnpm store 缺少某依赖 | 确保本机联网后重跑一次 `pnpm site:forge <slug> --build-only` |
| 3 轮自愈后仍构建失败 | 某组件存在顽固类型或导出冲突 | 查看 `workspaces/<slug>/dossier/artifacts/forge-report.json` 中的报错堆栈，执行 `pnpm site:forge <slug> --edit "修复 ... 报错"` 继续定向修复 |
