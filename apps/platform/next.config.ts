import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  ...(process.env.SITEFORGE_NEXT_DIST_DIR ? { distDir: process.env.SITEFORGE_NEXT_DIST_DIR } : {}),
  outputFileTracingIncludes: {
    "/*": ["./src/components/editorial/*", "../../packages/storefront-ui/src/*"],
  },
  serverExternalPackages: ["pg", "bullmq", "unpdf", "mammoth"],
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
