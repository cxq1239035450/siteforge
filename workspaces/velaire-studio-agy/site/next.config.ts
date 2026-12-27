import { resolve } from "node:path";
import type { NextConfig } from "next";

const isStaticExport = process.env.BUILD_TARGET === "static";
const isForgePreview = process.env.SITEFORGE_FORGE_PREVIEW === "1";
const rawBasePath = (process.env.SITEFORGE_PREVIEW_BASE_PATH ?? "").trim().replace(/\/+$/, "");
const previewBasePath = rawBasePath.startsWith("/") && rawBasePath.length > 1 ? rawBasePath : "";

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  devIndicators: false,
  output: isStaticExport ? "export" : "standalone",
  trailingSlash: isStaticExport,
  images: { unoptimized: true },
  ...(previewBasePath ? { basePath: previewBasePath, assetPrefix: previewBasePath } : {}),
  ...(isForgePreview
    ? {
        webpack(config) {
          const rules = config.module?.rules;
          if (Array.isArray(rules)) {
            rules.push({
              test: /\.(?:tsx|jsx)$/,
              include: [resolve(process.cwd(), "src")],
              enforce: "pre",
              use: [
                {
                  loader: resolve(process.cwd(), "scripts", "forge-source-loader.cjs"),
                  options: { rootDir: process.cwd() },
                },
              ],
            });
          }
          return config;
        },
      }
    : {}),
};

export default nextConfig;
