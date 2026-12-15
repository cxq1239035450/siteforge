# Apex Precision Automation Co., Ltd. — 企业独立站工程

本目录为**零母仓私有包依赖**的自包含 Next.js 16 双态裁剪企业独立站，可直接拷贝至任意服务器、容器平台或静态托管服务独立运行。

- **站点标识**: `demo-industrial`
- **绑定域名**: `https://example-automation.com`
- **开通语种**: `en, zh, vi`（默认 `en`）
- **预编译路由数**: 15

## 运行与部署方式（双态裁剪内核）

### 模式 A：全栈独立服务 / Docker 容器（自带 `/api/inquiries` 询盘后端）
```bash
pnpm install
pnpm build:standalone
pnpm start
# 或一键启动 Docker 容器：
docker compose up -d --build
```

### 模式 B：纯静态预渲染 HTML 导出（可放入任意 Nginx / 宝塔 / OSS / CDN / Cloudflare Pages）
```bash
pnpm install
pnpm build:static
# 产出的 out/ 目录即为纯静态整站 HTML、CSS、robots.txt 与双向 Hreflang sitemap.xml
```
