import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config";

/** 编译快照单独运行，不进入默认测试范围；include 需覆盖而不是与默认范围合并。 */
const config = mergeConfig(base, defineConfig({}));
config.test = { ...config.test, include: ["tests/snapshots/**/*.check.ts"] };

export default config;
