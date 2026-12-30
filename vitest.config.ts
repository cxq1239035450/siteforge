import { defineConfig } from "vitest/config";
import { resolve } from "node:path";
import { createRequire } from "node:module";

const platformRequire = createRequire(resolve(__dirname, "apps/platform/package.json"));

export default defineConfig({
  resolve: {
    alias: {
      "next/server": platformRequire.resolve("next/server"),
      "@siteforge/contracts": resolve(__dirname, "packages/contracts/src/index.ts"),
      "@siteforge/blocks": resolve(__dirname, "packages/blocks/src/index.ts"),
      "@siteforge/adapters/src/mastra": resolve(__dirname, "packages/adapters/src/mastra.ts"),
      "@siteforge/adapters/src/agent": resolve(__dirname, "packages/adapters/src/agent.ts"),
      "@siteforge/adapters/src/codex-cli": resolve(__dirname, "packages/adapters/src/codex-cli.ts"),
      "@siteforge/adapters/src/rakazo": resolve(__dirname, "packages/adapters/src/rakazo.ts"),
      "@siteforge/adapters": resolve(__dirname, "packages/adapters/src/index.ts"),
      "@siteforge/ingestor/src/spec-table": resolve(__dirname, "packages/ingestor/src/spec-table.ts"),
      "@siteforge/ingestor/src/materials-template": resolve(__dirname, "packages/ingestor/src/materials-template.ts"),
      "@siteforge/ingestor/src/materials": resolve(__dirname, "packages/ingestor/src/materials.ts"),
      "@siteforge/ingestor": resolve(__dirname, "packages/ingestor/src/index.ts"),
      "@siteforge/generator": resolve(__dirname, "packages/generator/src/index.ts"),
      "@siteforge/seo-geo": resolve(__dirname, "packages/seo-geo/src/index.ts"),
      "@siteforge/maintainer": resolve(__dirname, "packages/maintainer/src/index.ts"),
      "@siteforge/storefront-ui/theme": resolve(__dirname, "packages/storefront-ui/src/theme.ts"),
      "@siteforge/storefront-ui": resolve(__dirname, "packages/storefront-ui/src/index.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    // 控制 PDF 解析和多站点文件复制的并发，避免磁盘争用导致用例超时。
    maxWorkers: 2,
    // 测试不访问外网抓取骨架样本，需要时在用例内显式开启。
    env: { SITEFORGE_SKELETON_LIVE_CRAWL: "off" },
  },
});
