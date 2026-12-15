#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mode = process.argv[2] === "static" ? "static" : "standalone";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = resolve(root, "src", "app", "api");
const stashDir = resolve(root, ".build-stash", "api");
let stashed = false;

function restoreApiDir() {
  if (existsSync(stashDir) && !existsSync(apiDir)) {
    mkdirSync(dirname(apiDir), { recursive: true });
    renameSync(stashDir, apiDir);
    rmSync(resolve(root, ".build-stash"), { recursive: true, force: true });
  }
  stashed = false;
}

// 异常中断自愈：若上次进程被强杀遗留了暂存目录，启动时自动归位
restoreApiDir();

process.on("SIGINT", () => {
  restoreApiDir();
  process.exit(130);
});
process.on("SIGTERM", () => {
  restoreApiDir();
  process.exit(143);
});

try {
  if (mode === "static" && existsSync(apiDir)) {
    mkdirSync(dirname(stashDir), { recursive: true });
    renameSync(apiDir, stashDir);
    stashed = true;
  }

  const nextBin = resolve(
    root,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "next.cmd" : "next"
  );
  const cmd = existsSync(nextBin) ? nextBin : "npx";
  const args = existsSync(nextBin)
    ? ["build", "--webpack"]
    : ["next", "build", "--webpack"];

  const res = spawnSync(cmd, args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, BUILD_TARGET: mode },
  });

  if (res.status !== 0) {
    process.exitCode = res.status ?? 1;
  } else if (mode === "standalone") {
    const standaloneRoot = resolve(root, ".next", "standalone");
    const staticSrc = resolve(root, ".next", "static");
    const publicSrc = resolve(root, "public");
    if (existsSync(standaloneRoot)) {
      if (existsSync(staticSrc)) {
        cpSync(staticSrc, resolve(standaloneRoot, ".next", "static"), { recursive: true });
      }
      if (existsSync(publicSrc)) {
        cpSync(publicSrc, resolve(standaloneRoot, "public"), { recursive: true });
      }
    }
  }
} finally {
  if (stashed || existsSync(stashDir)) {
    restoreApiDir();
  }
}
