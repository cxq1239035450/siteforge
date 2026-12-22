import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@siteforge/contracts": resolve(__dirname, "packages/contracts/src/index.ts"),
      "@siteforge/blocks": resolve(__dirname, "packages/blocks/src/index.ts"),
      "@siteforge/adapters/src/mastra": resolve(__dirname, "packages/adapters/src/mastra.ts"),
      "@siteforge/adapters/src/agent": resolve(__dirname, "packages/adapters/src/agent.ts"),
      "@siteforge/adapters/src/codex-cli": resolve(__dirname, "packages/adapters/src/codex-cli.ts"),
      "@siteforge/adapters/src/rakazo": resolve(__dirname, "packages/adapters/src/rakazo.ts"),
      "@siteforge/adapters": resolve(__dirname, "packages/adapters/src/index.ts"),
      "@siteforge/ingestor/src/spec-table": resolve(__dirname, "packages/ingestor/src/spec-table.ts"),
      "@siteforge/ingestor/src/materials-template": resolve(__dirname, "packages/ingestor/src/materials-template.ts"),
      "@siteforge/ingestor": resolve(__dirname, "packages/ingestor/src/index.ts"),
      "@siteforge/generator": resolve(__dirname, "packages/generator/src/index.ts"),
      "@siteforge/seo-geo": resolve(__dirname, "packages/seo-geo/src/index.ts"),
      "@siteforge/maintainer": resolve(__dirname, "packages/maintainer/src/index.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
