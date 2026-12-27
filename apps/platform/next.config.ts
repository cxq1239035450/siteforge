import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.SITEFORGE_NEXT_DIST_DIR ? { distDir: process.env.SITEFORGE_NEXT_DIST_DIR } : {}),
  // 保留服务监听地址，避免将回环 IP 规范化为 localhost 后把站内重写当成跨源转发。
  skipProxyUrlNormalize: true,
  outputFileTracingIncludes: {
    "/*": ["./src/components/editorial/*", "../../packages/storefront-ui/src/*"],
  },
  serverExternalPackages: ["pg", "bullmq", "unpdf", "mammoth", "playwright-core", "typescript", "nodemailer"],
  transpilePackages: [
    "@siteforge/adapters",
    "@siteforge/contracts",
    "@siteforge/blocks",
    "@siteforge/ingestor",
    "@siteforge/generator",
    "@siteforge/seo-geo",
    "@siteforge/maintainer",
    "@siteforge/storefront-ui",
  ],
};

export default nextConfig;
