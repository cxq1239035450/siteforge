import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg", "bullmq"],
  transpilePackages: [
    "@siteforge/adapters",
    "@siteforge/contracts",
    "@siteforge/blocks",
    "@siteforge/ingestor",
    "@siteforge/generator",
    "@siteforge/seo-geo",
    "@siteforge/maintainer",
  ],
};

export default nextConfig;
