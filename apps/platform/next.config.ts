import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: { "/*": ["./src/components/editorial/*"] },
  serverExternalPackages: ["pg", "bullmq", "unpdf", "mammoth"],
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
