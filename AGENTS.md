# SiteForge 多租户建站与运维后台工程规范

## 项目定位

这是一个使用 pnpm workspace 管理的多租户自动化建站、长期运维与 SEO/GEO 诊断平台。仓库同时包含：
- **Ant Design v5 管理后台与服务端 API**（`apps/platform`）：提供总管理端与租户子账号双角色工作台、动态域名多租户独立站 SSR 渲染（`/sites/[tenantId]/[locale]/[[...slug]]`）以及受鉴权保护的 `/api/admin/*` 接口。
- **CLI 编排中心**（`apps/cli`）：提供批量建站、参考站逆向、单站仓库剥离导出与定时巡检入口。
- **前后端共享契约与核心引擎**（`packages/*`）：共享数据类型、区块协议、资料解析、建站编译、6 层 SEO/GEO 审计与自动化运维飞轮。

## 工作区结构

```text
siteforge/
├─ apps/
│  ├─ platform/             Ant Design 5 后台控制台 + Next.js 16 多租户 SSR 运行时与管理 API
│  └─ cli/                  命令行批处理编排入口
├─ packages/
│  ├─ contracts/            前后端与引擎共享的接口、DTO 和 Zod 契约
│  ├─ blocks/               可视化 JSON 区块协议与 Props 校验器
│  ├─ adapters/             Firecrawl、SiteOne Crawler、Unlighthouse 适配层
│  ├─ ingestor/             参考站结构抽取与企业资料事实解析器
│  ├─ generator/            多租户集群开通与单站独立工程导出引擎
│  ├─ seo-geo/              6 层技术 SEO 与 AI 搜索 (GEO) 审计引擎
│  └─ maintainer/           长期自动化死链/Hreflang 巡检与买家 FAQ 飞轮引擎
├─ tenants/                 各租户单一事实源档案 (dossier.json) 与待审草案 (drafts/)
├─ output-sites/            剥离导出的单客户独立 Next.js + Docker 工程仓库
├─ AGENTS.md                后台工程、权限边界与安全规范说明
└─ docs/ARCHITECTURE.md     v2 开源生态融合架构设计蓝图
```

## 业务与权限边界

- **系统管理员 (`admin`)**：负责账号管理、租户站点授权分配、参考站蓝图逆向、模板+企业资料自动化新建独立站、单站仓库剥离导出（Eject）以及任意外部 URL 的 SSR 抓取审计。
- **租户账号 (`tenant`)**：只能访问被分配的企业站点（`assigned_sites`），查看本站在册核验产品规格、精确询盘、站内 6 层 SEO/GEO 审计报告及审核本站 FAQ 飞轮草案。
- **服务端强制鉴权**：新增或修改 `/api/admin/*` 接口时必须调用 `requireAdminSession` 或 `requireSiteAccess` 按请求实时核验账号状态与站点边界，**严禁仅依赖前端隐藏菜单控制权限**。
- **前后端 UI 隔离**：Ant Design v5（`antd` + `@ant-design/icons`）仅挂载在后台管理端路由，客户独立站前台（`/sites/...`）保持零后台 UI 库污染的纯净语义 SSR HTML，保障 LCP 性能与爬虫可读性。

## 健康检查

- `GET /api/health`：检查服务、租户事实库目录与集群站点注册状态。
- `GET /healthz`：供外层 Nginx 或容器编排器确认 Web 服务存活。

## 常用开发与校验命令

```bash
pnpm install
pnpm dev:platform
pnpm typecheck
pnpm test
pnpm build:platform
```

CLI 批处理命令：

```bash
pnpm site:clone <referenceUrl>
pnpm site:provision <tenantId>
pnpm site:eject <tenantId>
pnpm site:audit <tenantId>
pnpm site:maintain <tenantId>
```

## 编码约定

- TypeScript 优先使用明确类型，禁止在新增代码中扩散 `any`。
- 管理后台请求与响应的共享结构统一放入 `packages/contracts/src/admin.ts` 并由 `@siteforge/contracts` 导出，不在前端视图和 API 路由中重复定义。
- 业务方法、组件和组件内命名交互函数前使用简洁中文 JSDoc（`/** ... */`），说明业务目的，不复述语法。
- 不给匿名回调、表格 `render`、DTO 字段和配置对象添加机械注释。
- 注释必须随实现同步更新。

## 修改后的最低验证要求

- 共享 `contracts` 或核心引擎包变更：运行 `pnpm test`、`pnpm typecheck` 与 `pnpm build:platform`。
- 后台视图或 `/api/admin/*` 接口变更：验证管理员与租户子账号双角色的权限边界、类型检查及 Next.js 生产构建。

## 安全要求

- 不提交 `.env`、生产 `SITEFORGE_AUTH_SECRET`、真实管理员密码、SMTP 密钥或第三方 API Key。
- 账号密码必须使用 `scrypt` + 独立随机盐哈希存储，使用常量时间比对（`timingSafeEqual`）校验；严禁将密码哈希、盐值或会话密钥返回浏览器或打印至日志。
- 公开询盘接口必须启用防垃圾蜜罐校验与服务端字段校验。
