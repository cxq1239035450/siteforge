import type { NextConfig } from "next";

const isStaticExport = process.env.BUILD_TARGET === "static";

const nextConfig: NextConfig = {
  output: isStaticExport ? "export" : "standalone",
  trailingSlash: isStaticExport,
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
