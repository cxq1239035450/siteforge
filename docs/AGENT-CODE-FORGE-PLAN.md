# SiteForge 路线 B：Coding Agent 实时源码建站引擎执行计划

> 阶段 1–5 的主要路径已接通。后台新建和改版通过 Worker 执行，产出私有候选。管理员审批后可下载独立工程，正式部署由独立域名的运维方完成。详见[部署与验收手册](FORGE-OPS.md)。

本文定义 SiteForge **路线 B（Coding Agent 实时源码建站）** 的完整技术架构、安全边界、分阶段执行计划与验收标准。

与标准模板路线（方案一/方案二：在固定 12 个区块和写死导航槽位里做组合）不同，路线 B 采取 **「底座锁死 + 前端彻底解放」** 策略：
- **平台锁死底座**：企业单一事实源 `dossier.json`、已审核本地实拍图 `/media/*`、防垃圾蜜罐 `/api/inquiries`、`robots.txt`、`sitemap.xml`、`package.json` 与双态构建脚本由平台预置并用 SHA-256 锁定，严禁篡改。
- **Coding Agent 实时编码前端**：由本机 `agy-cli`（在目录受限写沙箱中执行）针对每家企业动态规划**专属多级导航 Tab、页面树、高端 B2B 定制组件、品牌商业叙事与交互**，直接写出完整 Next.js 16 独立站源码，并自动经历 `tsc` + `build:static` 编译自愈循环。

---

## 1. 总体流水线

```mermaid
flowchart TB
  A[企业事实源 dossier.json + 实拍图 + 可选参考图] --> B[Stage 1 · 创意架构规划<br/>动态多级导航 / 专属业务频道 / 高端模块清单 / 视觉系统]
  B --> C[Stage 2 · 预置不可变底座<br/>注入只读 dossier.json / media / API / 构建脚本并登记锁定哈希]
  C --> D[Stage 3 · Coding Agent 受控写沙箱编码<br/>在隔离目录实时编写 Header / Footer / 定制组件与多语种页面]
  D --> E{Stage 4 · 构建自愈循环<br/>tsc --noEmit + build:static 最多 3 轮}
  E -- 编译报错 --> D
  E -- 构建通过 --> F{Stage 5 · 底座防篡改 + 反幻觉 + Playwright 视觉 Critic}
  F -- 不达标 ≤2轮 --> D
  F -- 通过 --> G[产出静态 out/ + 完整源码 site/<br/>平台 /forge-preview/ 零进程托管预览 + 审批导出独立工程]
```

---

## 2. 分阶段执行计划

### 阶段 1：受控写沙箱适配器 + 不可变底座脚手架（MVP 基础设施）
- 新增 `packages/adapters/src/agy-forge.ts`：
  - 保留 `agy-cli.ts` 原有只读沙箱不变；
  - 提供 `runAgyWorkspaceForge({ workDir, prompt, images, timeoutMs })`，在指定工作目录运行 `--mode accept-edits --sandbox --disable-slash-commands`，对子进程过滤环境变量。
- 新增 `packages/generator/src/forge-scaffold.ts`：
  - 预置不可变底座文件：`package.json`（含 `next`、`react`、`react-dom`、`lucide-react`、`tailwindcss`）、`next.config.ts`、`tsconfig.json`、`scripts/build-target.mjs`、`src/app/api/inquiries/route.ts`、`src/app/api/healthz/route.ts`、`src/data/dossier.json`、`src/lib/dossier.ts`、`public/media/*`、`public/robots.txt`、`public/sitemap.xml`。
  - 计算并保存 `forge-locks.json`（锁定底座 SHA-256 清单），生成后校验严禁被 Agent 修改。

### 阶段 2：实时源码生成引擎 + 编译自愈循环 + CLI 入口（MVP 闭环）
- 新增 `packages/generator/src/code-forge.ts`（或 `apps/platform/src/lib/code-forge.ts`）与 `tools/forge-site.ts`（`pnpm site:forge`）：
  - **规划阶段**：根据 `dossier.json` 生成企业专属 `forge-plan.json`（多级导航、专属业务页、各页高端模块与商业文案方向）；
  - **编码阶段**：分轮次在隔离沙箱编写设计系统、多级下拉导航、首页、行业专属频道页、分类与全部 SKU 详情页、联系与询盘页；
  - **编译自愈阶段**：自动安装依赖（复用本地 pnpm store）、运行 `tsc --noEmit` 与 `node scripts/build-target.mjs static`；遇错自动将错误摘要回传 Agent 修复（最多 3 轮）；
  - **门禁校验阶段**：锁定文件防篡改检查 + 危险 API/外链图/占位词静态扫描 + 静态导出 HTML 产出核对。
- **试点验收**：基于 `nuoxi-arch` 真实企业资料跑通首座路线 B 独立站（`nuoxi-forge`），产出可独立预览的 `out/` 与零母仓依赖源码 `site/`。

### 阶段 3：反幻觉深审 + Playwright 双视口多模态 Vision Critic
- 核对渲染 HTML 中的邮箱、电话、SKU、认证与 `dossier.json` 一致性；
- Playwright 自动巡检 `out/` 全部页面（零 404、零裂图、零横向溢出、零控制台报错、表单提交通畅）；
- 截取 `1440×900` 与 `375×812` 关键页面回喂多模态视觉模型打分，低于 85 分携带截图自动返工 1–2 轮。

### 阶段 4：零进程静态预览托管 + 对话式源码二次迭代
- 在平台新增 `/forge-preview/[tenantId]/[runId]/[[...path]]` 受 Cookie 保护静态分发路由，直接托管候选 `out/`（零常驻子进程、零端口管理）；
- 补齐平台 `/api/inquiries` CORS 预检，线上独立站在批准导出后按精确域名接收通用询盘，预览不落库；
- 支持管理员在后台发一句话增量修改定制源码 → 编译自愈 → 刷新预览 → 一键回退。

### 阶段 5：BullMQ 异步任务中心集成与双模式建站向导
- 纳入 PostgreSQL + BullMQ Worker 执行，在「任务中心」实时展示阶段进度与耗时；
- 建站向导提供「标准模式」与「AI 源码定制模式（路线 B）」双轨选择。
