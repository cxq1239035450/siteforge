/**
 * @file 路线 B Coding Agent 实时源码建站流水线
 * @description 编排「不可变底座初始化 → 创意架构规划 → Coding Agent 受控写沙箱分轮编码 → 编译自愈循环 → 锁定与反幻觉门禁」。
 */
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, posix, relative, resolve, sep } from "node:path";
import { z } from "zod";
import {
  EnterpriseDossierSchema,
  type EnterpriseDossier,
  type ForgeTargetScope,
} from "@siteforge/contracts";
import { runAgyCliTask, type AgyImageInput } from "../../adapters/src/agy-cli";
import { runAgyWorkspaceForge, type AgyEffortLevel } from "../../adapters/src/agy-forge";
import {
  FORGE_LOCKS_FILE,
  materializeForgeScaffold,
  scanForgeSecurityAndFacts,
  verifyForgeLocks,
  type ForgeLocksManifest,
  type ForgeSecurityGateResult,
} from "./forge-scaffold";
import { resolveTenantWorkspacePaths } from "./workspace-layout";

const LocalizedBriefSchema = z.object({
  zh: z.string().min(1).max(240),
  en: z.string().min(1).max(240),
});

export const ForgeSitePlanSchema = z.object({
  brandPositioning: LocalizedBriefSchema,
  heroHeadline: LocalizedBriefSchema,
  heroSubheadline: LocalizedBriefSchema,
  designSystem: z.object({
    aesthetic: z.string().min(2).max(160),
    primaryHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    accentHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    surfaceHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    canvasHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    inkHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    headingStyle: z.string().min(2).max(120),
  }),
  navigation: z
    .array(
      z.object({
        key: z.string().min(1).max(40),
        label: LocalizedBriefSchema,
        hrefSuffix: z.string().max(120),
        children: z
          .array(
            z.object({
              label: LocalizedBriefSchema,
              hrefSuffix: z.string().max(120),
            })
          )
          .max(10),
      })
    )
    .min(4)
    .max(7),
  customPages: z
    .array(
      z.object({
        slug: z.string().regex(/^[a-z0-9-]+$/),
        title: LocalizedBriefSchema,
        subtitle: LocalizedBriefSchema,
        sections: z.array(z.string().min(2).max(120)).min(2).max(6),
      })
    )
    .min(1)
    .max(3),
  homeSections: z.array(z.string().min(2).max(160)).min(5).max(10),
});

export type ForgeSitePlan = z.infer<typeof ForgeSitePlanSchema>;

const PLAN_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["brandPositioning", "heroHeadline", "heroSubheadline", "designSystem", "navigation", "customPages", "homeSections"],
  properties: {
    brandPositioning: {
      type: "object",
      additionalProperties: false,
      required: ["zh", "en"],
      properties: { zh: { type: "string" }, en: { type: "string" } },
    },
    heroHeadline: {
      type: "object",
      additionalProperties: false,
      required: ["zh", "en"],
      properties: { zh: { type: "string" }, en: { type: "string" } },
    },
    heroSubheadline: {
      type: "object",
      additionalProperties: false,
      required: ["zh", "en"],
      properties: { zh: { type: "string" }, en: { type: "string" } },
    },
    designSystem: {
      type: "object",
      additionalProperties: false,
      required: ["aesthetic", "primaryHex", "accentHex", "surfaceHex", "canvasHex", "inkHex", "headingStyle"],
      properties: {
        aesthetic: { type: "string" },
        primaryHex: { type: "string" },
        accentHex: { type: "string" },
        surfaceHex: { type: "string" },
        canvasHex: { type: "string" },
        inkHex: { type: "string" },
        headingStyle: { type: "string" },
      },
    },
    navigation: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "label", "hrefSuffix", "children"],
        properties: {
          key: { type: "string" },
          label: {
            type: "object",
            additionalProperties: false,
            required: ["zh", "en"],
            properties: { zh: { type: "string" }, en: { type: "string" } },
          },
          hrefSuffix: { type: "string" },
          children: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "hrefSuffix"],
              properties: {
                label: {
                  type: "object",
                  additionalProperties: false,
                  required: ["zh", "en"],
                  properties: { zh: { type: "string" }, en: { type: "string" } },
                },
                hrefSuffix: { type: "string" },
              },
            },
          },
        },
      },
    },
    customPages: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["slug", "title", "subtitle", "sections"],
        properties: {
          slug: { type: "string" },
          title: {
            type: "object",
            additionalProperties: false,
            required: ["zh", "en"],
            properties: { zh: { type: "string" }, en: { type: "string" } },
          },
          subtitle: {
            type: "object",
            additionalProperties: false,
            required: ["zh", "en"],
            properties: { zh: { type: "string" }, en: { type: "string" } },
          },
          sections: { type: "array", items: { type: "string" } },
        },
      },
    },
    homeSections: { type: "array", items: { type: "string" } },
  },
};

export interface ForgeSiteOptions {
  workspaceRoot: string;
  targetSlug: string;
  /** 可选从已有站点复制企业事实与实拍图到 targetSlug。 */
  sourceSlug?: string;
  /** 增量改源码模式：传入一句修改要求，仅在现有 site/ 上局部修改并重新编译。 */
  editInstruction?: string;
  /** 选区局部改码作用域：限定 Coding Agent 仅可编辑目标模块关联的源码文件白名单。 */
  targetScope?: ForgeTargetScope;
  /** 允许在局部改码时放宽至页面级样式与组件依赖（仍严格受 src/ 与底座锁保护）。 */
  allowPageScope?: boolean;
  /** 可选视觉参考截图（供选区局部改码 Agent 直观感知当前视觉效果）。 */
  visualReferenceImages?: AgyImageInput[];
  /** 隔离候选运行编号：设置后将预览态静态产物输出至 builds/<candidateRunId>/candidate/site/out/，不覆盖正式 site/out/。 */
  candidateRunId?: string;
  /** 预览静态构建的路径前缀（默认当 candidateRunId 存在时自动设为 /forge-preview/<targetSlug>/<candidateRunId>）。 */
  previewBasePath?: string;
  /** 仅初始化不可变底座，不调用大模型。 */
  scaffoldOnly?: boolean;
  /** 仅执行编译、自愈与门禁检查（跳过规划与首次编码）。 */
  buildOnly?: boolean;
  /** 最大编译自愈轮次，默认 3。 */
  maxHealRounds?: number;
  /** AGY 推理强度覆盖（effort 优先，兼容历史 reasoning 字段）。 */
  effort?: AgyEffortLevel;
  reasoning?: "minimal" | AgyEffortLevel;
  onProgress?: (stage: string, detail: string) => void;
}

export interface ForgeRunReport {
  tenantId: string;
  sourceSlug?: string;
  mode: "full" | "edit" | "scaffold-only" | "build-only";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  siteDir: string;
  outDir: string;
  candidateRunId?: string;
  previewUrl?: string;
  changedFiles?: string[];
  allowedFiles?: string[];
  targetScope?: ForgeTargetScope;
  plan?: ForgeSitePlan;
  codingRounds: Array<{ name: string; runId: string; durationMs: number; summary: string }>;
  healAttempts: number;
  buildPassed: boolean;
  gate: ForgeSecurityGateResult;
}

/** 局部源码改码作用域校验结果：越权变动时自动从快照回滚并上报违规文件列表。 */
export type ForgeScopeVerifyResult =
  | { ok: true; changedFiles: string[] }
  | { ok: false; violations: string[]; rolledBack: boolean };

const MAX_FORGE_EXTRA_IMPORT_FILES = 3;
const EDITABLE_SOURCE_EXTS = new Set([".ts", ".tsx", ".css"]);
const IMMUTABLE_SRC_PREFIXES = ["src/app/api/"];
const IMMUTABLE_SRC_FILES = new Set(["src/data/dossier.json", "src/lib/dossier.ts"]);

/** 读取独立站锁定清单中的文件集合，确保动态白名单永不放行锁定底座文件。 */
function readLockedFileSet(siteDir: string): Set<string> {
  const locked = new Set<string>(IMMUTABLE_SRC_FILES);
  const lockPath = join(siteDir, FORGE_LOCKS_FILE);
  if (!existsSync(lockPath)) return locked;
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf8")) as Partial<ForgeLocksManifest>;
    if (parsed.lockedFiles && typeof parsed.lockedFiles === "object") {
      for (const rel of Object.keys(parsed.lockedFiles)) {
        locked.add(rel.replace(/\\/g, "/").replace(/^\.\//, ""));
      }
    }
  } catch {
    // 锁定文件损坏时沿用内置不可变清单，后续由 verifyForgeLocks 拦截。
  }
  return locked;
}

/** 判断相对路径是否命中不可变锁定文件或禁止写入的接口目录。 */
function isLockedSourceRelPath(relPath: string, lockedSet: Set<string>): boolean {
  if (lockedSet.has(relPath)) return true;
  return IMMUTABLE_SRC_PREFIXES.some((prefix) => relPath.startsWith(prefix));
}

/** 校验并规范化 src/ 目录内的可编辑源码相对路径，拦截路径穿越、符号链接与锁定文件。 */
function normalizeSafeSrcRelPath(
  siteDir: string,
  rawPath: string,
  lockedSet: Set<string>
): string | null {
  const trimmed = rawPath.trim().replace(/\\/g, "/");
  if (!trimmed || trimmed.includes("\0") || trimmed.startsWith("/") || /^[A-Za-z]:/.test(trimmed)) {
    return null;
  }
  const normalized = posix.normalize(trimmed).replace(/^\.\//, "");
  if (
    !normalized.startsWith("src/") ||
    normalized === "src" ||
    normalized.includes("..") ||
    isLockedSourceRelPath(normalized, lockedSet)
  ) {
    return null;
  }
  const ext = extname(normalized).toLowerCase();
  if (!EDITABLE_SOURCE_EXTS.has(ext)) return null;

  const srcRoot = resolve(siteDir, "src");
  const absPath = resolve(siteDir, ...normalized.split("/"));
  if (!absPath.startsWith(srcRoot + sep)) return null;

  if (existsSync(absPath)) {
    try {
      const stat = lstatSync(absPath);
      if (stat.isSymbolicLink() || !stat.isFile()) return null;
      if (existsSync(srcRoot)) {
        const realSrc = realpathSync(srcRoot);
        const realFile = realpathSync(absPath);
        if (!realFile.startsWith(realSrc + sep)) return null;
      }
    } catch {
      return null;
    }
  }
  return normalized;
}

/** 从 TSX/TS 源码中提取相对路径 import/export 依赖（自动去除注释）。 */
function extractLocalImportSpecifiers(sourceCode: string): string[] {
  const stripped = sourceCode
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:\\])\/\/[^\r\n]*/g, "$1");
  const specifiers: string[] = [];
  const seen = new Set<string>();
  const importRe =
    /(?:^|[;\n])\s*(?:import|export)\s+(?:type\s+)?(?:[^;"']*?\s+from\s+)?["'](\.[^"'\r\n]+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = importRe.exec(stripped)) !== null) {
    const spec = match[1]?.trim();
    if (spec && !seen.has(spec)) {
      seen.add(spec);
      specifiers.push(spec);
    }
  }
  return specifiers;
}

/** 将相对于某源码文件的本地导入说明符解析为真实存在的 .css/.ts/.tsx 相对路径。 */
function resolveLocalImportTarget(
  siteDir: string,
  fromRelPath: string,
  specifier: string,
  lockedSet: Set<string>,
  requireSameOrChildDir: boolean
): string | null {
  if (!specifier.startsWith("./") && (!specifier.startsWith("../") || requireSameOrChildDir)) {
    return null;
  }
  const fromDir = posix.dirname(fromRelPath);
  const baseRel = posix.normalize(posix.join(fromDir, specifier));
  const candidates = EDITABLE_SOURCE_EXTS.has(extname(baseRel).toLowerCase())
    ? [baseRel]
    : [
        `${baseRel}.tsx`,
        `${baseRel}.ts`,
        `${baseRel}.css`,
        `${baseRel}/index.tsx`,
        `${baseRel}/index.ts`,
      ];

  for (const candidate of candidates) {
    const safeRel = normalizeSafeSrcRelPath(siteDir, candidate, lockedSet);
    if (!safeRel) continue;
    if (requireSameOrChildDir) {
      const candDir = posix.dirname(safeRel);
      if (candDir !== fromDir && !candDir.startsWith(`${fromDir}/`)) continue;
    }
    const abs = resolve(siteDir, ...safeRel.split("/"));
    if (existsSync(abs)) return safeRel;
  }
  return null;
}

/** 根据选区源码作用域计算动态可写文件白名单：主目标文件 + 最多 3 个同目录/子目录直接导入文件。 */
export function resolveForgeAllowedFiles(
  siteDir: string,
  targetScope: ForgeTargetScope
): string[] {
  const lockedSet = readLockedFileSet(siteDir);
  const primaryFile = normalizeSafeSrcRelPath(siteDir, targetScope.filePath, lockedSet);
  if (!primaryFile) {
    throw new Error(`目标源码路径无效或位于锁定底座内：${targetScope.filePath}`);
  }

  const allowed: string[] = [primaryFile];
  const seen = new Set<string>(allowed);
  const primaryAbs = resolve(siteDir, ...primaryFile.split("/"));

  if (existsSync(primaryAbs)) {
    try {
      const code = readFileSync(primaryAbs, "utf8");
      const specifiers = extractLocalImportSpecifiers(code);
      for (const spec of specifiers) {
        if (allowed.length >= 1 + MAX_FORGE_EXTRA_IMPORT_FILES) break;
        const resolvedRel = resolveLocalImportTarget(siteDir, primaryFile, spec, lockedSet, true);
        if (resolvedRel && !seen.has(resolvedRel)) {
          seen.add(resolvedRel);
          allowed.push(resolvedRel);
        }
      }
    } catch {
      // 主文件读取异常时保留主目标白名单，由后续编译门禁处理。
    }
  }

  return allowed;
}

/** 扫描 src/ 目录全部文件并计算 SHA-256 哈希表，发现非法符号链接时抛出异常或记录违规。 */
function collectSrcFileHashes(siteDir: string): {
  hashes: Map<string, string>;
  symlinkViolations: string[];
} {
  const hashes = new Map<string, string>();
  const symlinkViolations: string[] = [];
  const srcRoot = resolve(siteDir, "src");
  if (!existsSync(srcRoot)) return { hashes, symlinkViolations };
  const realSrcRoot = realpathSync(srcRoot);

  function walk(dir: string) {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      const abs = join(dir, entry.name);
      const rel = relative(siteDir, abs).replace(/\\/g, "/");
      if (entry.isSymbolicLink()) {
        symlinkViolations.push(rel);
        continue;
      }
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      const realFile = realpathSync(abs);
      if (!realFile.startsWith(realSrcRoot + sep)) {
        symlinkViolations.push(rel);
        continue;
      }
      const digest = createHash("sha256").update(readFileSync(abs)).digest("hex");
      hashes.set(rel, digest);
    }
  }

  walk(srcRoot);
  return { hashes, symlinkViolations };
}

/** 将 src/ 目录恢复为编辑前快照，用于越权编辑或门禁失败后的原子回滚。 */
function restoreForgeSourceFromSnapshot(siteDir: string, snapshotDir: string): boolean {
  const snapshotSrc = join(snapshotDir, "src");
  if (!existsSync(snapshotSrc)) return false;
  const targetSrc = join(siteDir, "src");
  rmSync(targetSrc, { recursive: true, force: true });
  cpSync(snapshotSrc, targetSrc, { recursive: true });
  return true;
}

/** 编辑前对独立站 src/ 目录生成内容快照并返回全部文件的 SHA-256 哈希映射。 */
export async function snapshotForgeSource(
  siteDir: string,
  snapshotDir: string
): Promise<Map<string, string>> {
  const srcDir = join(siteDir, "src");
  const { hashes, symlinkViolations } = collectSrcFileHashes(siteDir);
  if (symlinkViolations.length > 0) {
    throw new Error(`源码目录包含非法符号链接：${symlinkViolations.join(", ")}`);
  }

  rmSync(snapshotDir, { recursive: true, force: true });
  mkdirSync(snapshotDir, { recursive: true });
  if (existsSync(srcDir)) {
    cpSync(srcDir, join(snapshotDir, "src"), { recursive: true });
  }
  const hashRecord: Record<string, string> = {};
  for (const [k, v] of hashes.entries()) hashRecord[k] = v;
  writeFileSync(join(snapshotDir, "hashes.json"), JSON.stringify(hashRecord, null, 2) + "\n", "utf8");
  return hashes;
}

/** 编辑后核验全部 src/ 文件哈希：若存在任何白名单外的新增、修改或删除，立即回滚快照并返回违规清单。 */
export async function verifyAndEnforceForgeScope(
  siteDir: string,
  beforeHashes: Map<string, string>,
  allowedRelPaths: Set<string>,
  snapshotDir: string
): Promise<ForgeScopeVerifyResult> {
  const lockedSet = readLockedFileSet(siteDir);
  const effectiveAllowed = new Set<string>();
  for (const raw of allowedRelPaths) {
    const normalized = raw.trim().replace(/\\/g, "/").replace(/^\.\//, "");
    if (normalized.startsWith("src/") && !normalized.includes("..") && !isLockedSourceRelPath(normalized, lockedSet)) {
      effectiveAllowed.add(normalized);
    }
  }

  const { hashes: afterHashes, symlinkViolations } = collectSrcFileHashes(siteDir);
  const allKeys = Array.from(new Set([...beforeHashes.keys(), ...afterHashes.keys()])).sort();
  const changedFiles: string[] = [];
  const violations: string[] = [...symlinkViolations];

  for (const rel of allKeys) {
    const before = beforeHashes.get(rel);
    const after = afterHashes.get(rel);
    if (before === after) continue;
    changedFiles.push(rel);
    if (!effectiveAllowed.has(rel)) {
      violations.push(rel);
    }
  }

  if (violations.length > 0) {
    const rolledBack = restoreForgeSourceFromSnapshot(siteDir, snapshotDir);
    return {
      ok: false,
      violations: Array.from(new Set(violations)),
      rolledBack,
    };
  }

  return { ok: true, changedFiles };
}

/** 挑选最多 4 张代表性本地实拍图（Hero / 工厂 / 产品），供规划与编码 Agent 直观感知品牌风格。 */
function pickSampleImages(rawMediaDir: string, dossier: EnterpriseDossier): AgyImageInput[] {
  if (!existsSync(rawMediaDir)) return [];
  const candidates: string[] = [];
  if (dossier.heroMedia?.path) candidates.push(dossier.heroMedia.path);
  for (const m of (dossier.factoryMedia ?? []).slice(0, 2)) candidates.push(m.path);
  for (const p of dossier.products) {
    const img = p.mediaAssets.find((m) => m.path.startsWith("/media/"));
    if (img) candidates.push(img.path);
    if (candidates.length >= 6) break;
  }

  const out: AgyImageInput[] = [];
  const seen = new Set<string>();
  for (const rel of candidates) {
    const base = rel.replace(/^\/media\//, "");
    if (!base || seen.has(base)) continue;
    seen.add(base);
    const abs = join(rawMediaDir, base);
    if (!existsSync(abs)) continue;
    const ext = extname(abs).toLowerCase();
    if (ext !== ".jpg" && ext !== ".jpeg" && ext !== ".png" && ext !== ".webp") continue;
    const stat = statSync(abs);
    if (stat.size > 6 * 1024 * 1024) continue;
    out.push({
      data: readFileSync(abs),
      ext: ext === ".jpeg" ? ".jpg" : (ext as ".jpg" | ".png" | ".webp"),
    });
    if (out.length >= 4) break;
  }
  return out;
}

/** 压缩企业档案核心摘要，用于提示词输入（不含冗长原始数据）。 */
function summarizeDossierForPrompt(dossier: EnterpriseDossier) {
  return {
    tenantId: dossier.tenantId,
    industry: dossier.industry ?? "general",
    brandName: dossier.brandName,
    legalName: dossier.legalName,
    foundedYear: dossier.foundedYear,
    locales: dossier.locales,
    defaultLocale: dossier.defaultLocale,
    domain: dossier.domain,
    hasHeroMedia: Boolean(dossier.heroMedia?.path),
    heroMediaPath: dossier.heroMedia?.path,
    factoryMediaPaths: (dossier.factoryMedia ?? []).map((m) => m.path).slice(0, 8),
    companySummary: dossier.companyProfile?.summary,
    methodology: dossier.trustSignals.manufacturingMethodology,
    certifications: dossier.trustSignals.certifications,
    clientRegions: dossier.trustSignals.clientRegions,
    factoryMetrics: dossier.trustSignals.factoryMetrics.slice(0, 8).map((m) => ({
      label: m.label,
      value: m.value,
      unit: m.unit,
    })),
    highlights: (dossier.highlights ?? []).slice(0, 8).map((h) => ({
      title: h.title,
      description: h.description,
    })),
    processSteps: (dossier.processSteps ?? []).slice(0, 8).map((s) => ({
      title: s.title,
      description: s.description,
    })),
    categories: dossier.categories.map((c) => ({
      slug: c.slug,
      names: c.names,
      count: dossier.products.filter((p) => p.categorySlug === c.slug).length,
    })),
    productCount: dossier.products.length,
    productsWithImages: dossier.products.filter((p) => p.mediaAssets.length > 0).length,
    sampleProducts: dossier.products.slice(0, 8).map((p) => ({
      slug: p.slug,
      sku: p.sku,
      categorySlug: p.categorySlug,
      names: p.names,
      hasImage: p.mediaAssets.length > 0,
      imagePath: p.mediaAssets[0]?.path,
      specsCount: p.specs.length,
      attrsCount: p.attributes?.length ?? 0,
    })),
    contact: {
      hasEmail: Boolean(dossier.contact.email),
      hasPhone: Boolean(dossier.contact.phone),
      addressCount: dossier.contact.addresses.length,
    },
  };
}

function runCommandSync(
  cmd: string,
  args: string[],
  cwd: string,
  extraEnv?: Record<string, string | undefined>
): { ok: boolean; output: string } {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (extraEnv) {
    for (const [key, value] of Object.entries(extraEnv)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  }
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
    maxBuffer: 12 * 1024 * 1024,
    env,
  });
  const combined = `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim();
  return { ok: res.status === 0, output: combined };
}

/** 确保目标独立站目录已安装 node_modules（优先离线复用本机 pnpm 缓存）。 */
function ensureSiteDependenciesInstalled(siteDir: string, onProgress?: (stage: string, detail: string) => void) {
  if (existsSync(join(siteDir, "node_modules", "next"))) return;
  onProgress?.("install", "正在安装独立站依赖（优先离线缓存）...");
  const offline = runCommandSync("pnpm", ["install", "--offline", "--prefer-offline"], siteDir);
  if (offline.ok && existsSync(join(siteDir, "node_modules", "next"))) return;
  onProgress?.("install", "离线缓存未完全命中，切换标准 pnpm install...");
  const online = runCommandSync("pnpm", ["install"], siteDir);
  if (!online.ok) {
    throw new Error(`独立站依赖安装失败：\n${online.output.slice(-2000)}`);
  }
}

/** 构造 Stage 1 创意架构规划提示词。 */
function buildPlanPrompt(dossier: EnterpriseDossier): string {
  return [
    "你是顶级 B2B 外贸品牌官网创意总监与信息架构师。",
    "请根据下面的企业真实档案（及附带的实拍图片）为该企业量身定制一份高端 B2B 独立站架构与视觉方案，返回严格 JSON。",
    "硬性铁律：",
    "1. 绝不编造任何不存在的数字、认证、客户名称、联系方式或工厂地址。",
    "2. 顶栏导航 (navigation) 必须打破死板的 4 个固定链接：设计 5–6 个贴合本行业的频道，其中「产品系列」必须带 children 下拉子菜单（直接列出真实 categories 的 `/categories/<slug>` 链接），并规划 2 个本企业专属深度频道（放入 customPages，例如服装制造的 `oem-odm` 与 `craftsmanship`，或工业制造的 `solutions` 与 `quality-tooling`）。",
    "3. hrefSuffix 使用不含语种前缀的路径，例如首页用 \"\"，分类用 \"/categories/xxx\"，定制页用 \"/oem-odm\"，关于页用 \"/about\"，联系页用 \"/contact\"。",
    "4. heroHeadline 必须是凝练、有品牌力量与采购吸引力的主标题（中文 ≤ 22 字，英文 ≤ 10 词），严禁把多个产品分类名用顿号拼成一长串！",
    "5. 色彩体系必须满足 WCAG AA 对比度（primaryHex 与白字对比度 ≥ 4.5，inkHex 与 canvasHex 对比度 ≥ 7）。",
    "6. homeSections 规划 7–8 个错落有致的高端 B2B 首页板块（包含沉浸首屏、大数字实力条、可切换分类 Tab 的实拍产品橱窗、图文交替工艺/品牌叙事、应用场景/合作模式、生产基地实景、常见问题与直接询盘）。",
    "",
    "企业真实档案摘要：",
    JSON.stringify(summarizeDossierForPrompt(dossier), null, 2),
  ].join("\n");
}

/** 构造 Stage 2 Round 1 提示词：全局设计系统、多级导航、首页与专属频道页。 */
function buildRound1Prompt(dossier: EnterpriseDossier, plan: ForgeSitePlan): string {
  const customPageRoutes = plan.customPages
    .map((p) => `- src/app/[locale]/${p.slug}/page.tsx（${p.title.zh} / ${p.title.en}）`)
    .join("\n");
  return [
    "你是精通 Next.js 16 App Router、高级视觉排版与 B2B 转化架构的资深前端工程师。",
    "当前工作目录是一个独立的 Next.js 16 工程。请直接在该目录中创建和编写高质量源码。",
    "",
    "【不可变锁定文件 — 绝对禁止修改或删除】",
    "- package.json, tsconfig.json, next.config.ts, scripts/build-target.mjs, scripts/forge-source-loader.cjs, .npmrc",
    "- src/app/api/**, src/data/dossier.json, src/lib/dossier.ts, public/**, forge-locks.json",
    "- 严禁新增 package.json 依赖，严禁引用 @siteforge/* 或外部图床 URL（所有图片只允许使用 dossier.ts 返回的 `/media/...` 路径）。",
    "",
    "【可视化模块选区语义规范（必须遵守）】",
    "- 请为 `<header>`、`<footer>` 以及每个页面的顶层 `<section>` 赋予稳定、语义清晰的 `data-sf-section=\"...\"` 属性（kebab-case），例如：",
    "  - 页头：`data-sf-section=\"site-header\"`；页脚主体：`data-sf-section=\"site-footer\"`；页脚转化带：`data-sf-section=\"footer-cta\"`",
    "  - 首页典型板块：`data-sf-section=\"hero-banner\"`、`data-sf-section=\"metrics-strip\"`、`data-sf-section=\"product-showcase\"`、`data-sf-section=\"craft-story\"`、`data-sf-section=\"process-steps\"`、`data-sf-section=\"factory-gallery\"`、`data-sf-section=\"faq-section\"`、`data-sf-section=\"inquiry-band\"`",
    "- 该语义属性用于后台可视化点选与精准局部改码，每个主要独立区块都应具备唯一且易读的 `data-sf-section` 值。",
    "",
    "【数据读取规范】",
    "- 一切产品、分类、实拍图、参数、认证、工厂指标、FAQ、联系方式必须通过 `import { ... } from \"@/lib/dossier\"` 或相对路径 `../../lib/dossier` 从 `src/lib/dossier.ts` 动态读取（注意 tsconfig 未配 @/* 别名，请统一使用相对路径导入！）。",
    "- 严禁编造任何 dossier.json 里没有的电话、邮箱、地址、认证或虚构数字；缺失的联系字段不要硬编占位值。",
    "- 严禁使用 Lorem ipsum 或占位文本。",
    "- 因为要支持 `next build` 静态导出（`output: \"export\"`, `trailingSlash: true`），所有 `[locale]` 及动态路由页面都必须导出 `export const dynamicParams = false;` 与 `export function generateStaticParams()`，且使用标准 `<a href>` 与原生 `<img>`（不要用 next/image 远程优化）。",
    "- 所有站内链接必须以 `/${locale}` 开头，例如 `/${locale}/about`、`/${locale}/categories/${slug}`。",
    "",
    "【本轮（Round 1）必须创建的文件】",
    "1. `src/app/globals.css`：打造极具品牌辨识度的高端官网样式系统（CSS Custom Properties、优雅排版体系、多级下拉菜单样式、沉浸式首屏、分类 Tab 切换橱窗、图文交替叙事块、Bento 实力栅格、深浅节奏对比段、响应式移动端 375px 零横向溢出、清晰焦点环）。严格按 designSystem 配色执行。",
    "2. `src/app/layout.tsx`：简洁语义根布局，引入 `./globals.css`。",
    "3. `src/components/SiteHeader.tsx`（\"use client\"）：吸顶高质感导航栏，包含品牌标识、**多级下拉菜单**（完整实现下方 plan.navigation 的 5–6 个一级 Tab 及产品系列下拉子菜单，含点击/悬停展开与 Esc 关闭）、多语种切换器（保留当前路径后缀）、醒目主 CTA 按钮与移动端抽屉菜单。",
    "4. `src/components/SiteFooter.tsx`：高端 B2B 四栏企业页脚（品牌简介、产品分类直达、频道导航、真实联系方式与基地地址）。",
    "5. `src/components/InquiryForm.tsx`（\"use client\"）：工程/打样询盘表单组件，支持可选 `productContext`（含 `productName`, `sku`, `sourcePage`），内置防垃圾蜜罐字段 `company_website_fax`，通过 `POST /api/inquiries`（或 `process.env.NEXT_PUBLIC_INQUIRY_ENDPOINT || \"/api/inquiries\"`）提交 JSON，区分成功与错误提示状态。",
    "6. `src/components/ProductShowcaseTabs.tsx`（\"use client\"）：首页核心交互组件——支持按真实分类 Tab 一键切换浏览产品卡片 + 关键词快搜筛选，展示真实 `/media/*` 实拍图、款号 SKU、品类标签、核心属性/规格预览与直达详情链接。",
    "7. `src/app/[locale]/page.tsx`：极具高级感的多语种首页，完整呈现下方 `plan.homeSections` 规划的全部 7–8 个高端 B2B 模块（包括全幅沉浸首屏、实力大数字通栏、`ProductShowcaseTabs` 交互橱窗、图文交替工艺/工厂故事、定制/合作流程、精选 FAQ 与底部询盘区），并输出 `generateStaticParams`、`generateMetadata`（含 canonical & alternates）与 Organization + FAQ JSON-LD。",
    "8. 为每个专属业务频道创建真实页面（同样带 `SiteHeader`、`SiteFooter`、`generateStaticParams`、`generateMetadata`、唯一 `<h1>` 与 JSON-LD）：",
    customPageRoutes,
    "",
    "【创意总监方案 forge-plan.json】",
    JSON.stringify(plan, null, 2),
    "",
    "【企业档案摘要】",
    JSON.stringify(summarizeDossierForPrompt(dossier), null, 2),
    "",
    "请直接动手创建上述全部文件，确保 TypeScript 严格模式（strict: true）下零类型错误。完成后简短列出创建的文件。",
  ].join("\n");
}

/** 构造 Stage 2 Round 2 提示词：分类页、全量产品详情页、关于基地页与联系打样页。 */
function buildRound2Prompt(dossier: EnterpriseDossier, plan: ForgeSitePlan): string {
  return [
    "请继续在当前 Next.js 16 独立站目录中完成 Round 2 剩余页面开发，严格复用 Round 1 已写好的 `SiteHeader`、`SiteFooter`、`InquiryForm`、`globals.css` 与 `src/lib/dossier.ts`。",
    "所有相对路径导入务必准确，严禁修改任何锁定底座文件（`package.json`, `tsconfig.json`, `next.config.ts`, `scripts/build-target.mjs`, `scripts/forge-source-loader.cjs`, `src/lib/dossier.ts`, `src/data/dossier.json`, `src/app/api/**`, `public/**`）。",
    "请保持与 Round 1 一致的语义规范：为各页面顶层 `<section>` 赋予清晰 kebab-case `data-sf-section=\"...\"` 属性（如 `category-hero`、`product-detail-hero`、`spec-table`、`factory-overview`、`contact-inquiry`）。",
    "",
    "【本轮（Round 2）必须创建的文件】",
    "1. `src/app/[locale]/categories/[slug]/page.tsx`：",
    "   - 导出 `dynamicParams = false` 与 `generateStaticParams()`（遍历全部 `locales × dossier.categories`）。",
    "   - 展示面包屑、分类视觉头图与导语、该分类下全部产品的图文网格（或复用交互筛选组件），以及底部快速询盘。",
    "   - 输出完整 `generateMetadata` 与 `BreadcrumbList` JSON-LD。",
    "2. `src/app/[locale]/products/[slug]/page.tsx`：",
    "   - 导出 `dynamicParams = false` 与 `generateStaticParams()`（遍历全部 `locales × dossier.products`）。",
    "   - 高端产品详情页布局：面包屑、左侧产品主图与多图画廊、右侧 SKU/品类/定位摘要/核心属性标签与「立即询样」锚点按钮；下方展示带原件来源锚点（`verifiedSource`）的清晰规格参数表、适用场景、该产品 FAQ、同品类相关推荐产品，以及自动绑定当前 `productName`/`sku`/`sourcePage` 上下文的 `InquiryForm`。",
    "   - 输出完整 `generateMetadata` 与 `Product` + `BreadcrumbList` JSON-LD。",
    "3. `src/app/[locale]/about/page.tsx`：",
    "   - 导出 `dynamicParams = false` 与 `generateStaticParams()`（遍历 `locales`）。",
    "   - 高端企业与制造实力页：品牌历程、工厂大数字指标墙、真实车间/厂区实拍画廊（`dossier.factoryMedia`）、质量体系与认证展示、制造工艺与全球交付区域、工厂地址与底部询盘。",
    "4. `src/app/[locale]/contact/page.tsx`：",
    "   - 导出 `dynamicParams = false` 与 `generateStaticParams()`（遍历 `locales`）。",
    "   - 左右分栏联系与打样咨询页：左侧展示真实联系邮箱/电话/办公与工厂地址/合作须知，右侧展示完整 `InquiryForm`。",
    "",
    "请仔细核对所有 `navigation` 链接和站内 `<a href>` 路径，确保零死链、TypeScript 严格模式零报错。参考方案：",
    JSON.stringify({ locales: dossier.locales, navigation: plan.navigation, customPages: plan.customPages }, null, 2),
  ].join("\n");
}

/** 构造受控作用域的局部改码提示词，聚焦目标模块与允许修改的文件白名单。 */
function buildScopedEditPrompt(
  editInstruction: string,
  targetScope: ForgeTargetScope,
  allowedFiles: string[]
): string {
  const lineRange = targetScope.endLine
    ? `${targetScope.startLine}–${targetScope.endLine}`
    : `${targetScope.startLine}`;
  return [
    "请根据下方管理员修改要求，对当前 Next.js 16 独立站执行严格受控的局部源码改版（优先最小化 search-replace 精准修改，绝不重构无关区块）。",
    "",
    "【硬性作用域文件白名单 — 越权将立即触发服务端自动回滚并拒收】",
    "本轮修改**仅允许**改动以下文件，严禁新建、删除或修改任何其他文件：",
    ...allowedFiles.map((file) => `- ${file}`),
    "",
    "【不可变锁定文件 — 绝对禁止触碰】",
    "- package.json, tsconfig.json, next.config.ts, scripts/build-target.mjs, scripts/forge-source-loader.cjs, .npmrc",
    "- src/app/api/**, src/data/dossier.json, src/lib/dossier.ts, public/**, forge-locks.json",
    "- 禁止编造任何 dossier.json 中不存在的企业事实、数字、认证或外部图片 URL（仅可使用 `/media/...` 实拍图）。",
    "- 请保留目标区块的 `data-sf-section` 语义属性，并保持 `output: \"export\"` 静态导出与 TypeScript strict 模式零报错。",
    "",
    "【目标选区上下文】",
    `- Section ID: ${targetScope.sectionId}`,
    `- 源文件: ${targetScope.filePath} (行号: ${lineRange})`,
    ...(targetScope.componentName ? [`- 组件名: ${targetScope.componentName}`] : []),
    ...(targetScope.ancestors?.length ? [`- 祖先层级: ${targetScope.ancestors.join(" > ")}`] : []),
    ...(targetScope.domSnippet ? [`- 当前 DOM 片段:\n\`\`\`html\n${targetScope.domSnippet.slice(0, 2000)}\n\`\`\``] : []),
    "",
    `【管理员修改要求】\n${editInstruction}`,
  ].join("\n");
}

/** 计算包含可选页面级放宽后的可写白名单。 */
function computeEffectiveAllowedFiles(
  siteDir: string,
  targetScope: ForgeTargetScope,
  allowPageScope?: boolean
): string[] {
  const base = resolveForgeAllowedFiles(siteDir, targetScope);
  if (!allowPageScope) return base;
  const lockedSet = readLockedFileSet(siteDir);
  const allowed = [...base];
  const seen = new Set<string>(allowed);

  // 页面级作用域额外放行全局样式表及目标文件直接引用的 src/ 内本地模块（上限 8 个文件）
  const globalsRel = normalizeSafeSrcRelPath(siteDir, "src/app/globals.css", lockedSet);
  if (globalsRel && existsSync(join(siteDir, globalsRel)) && !seen.has(globalsRel)) {
    seen.add(globalsRel);
    allowed.push(globalsRel);
  }
  const primaryAbs = resolve(siteDir, ...base[0].split("/"));
  if (existsSync(primaryAbs)) {
    try {
      const specs = extractLocalImportSpecifiers(readFileSync(primaryAbs, "utf8"));
      for (const spec of specs) {
        if (allowed.length >= 8) break;
        const resolvedRel = resolveLocalImportTarget(siteDir, base[0], spec, lockedSet, false);
        if (resolvedRel && !seen.has(resolvedRel)) {
          seen.add(resolvedRel);
          allowed.push(resolvedRel);
        }
      }
    } catch {
      // 忽略读取异常
    }
  }
  return allowed;
}

/** 执行路线 B 完整流水线：底座初始化 → 规划 → Coding Agent 实时写源码 → 编译自愈 → 安全与反幻觉门禁。 */
export async function forgeCustomSite(options: ForgeSiteOptions): Promise<ForgeRunReport> {
  const startedAt = Date.now();
  const startedIso = new Date(startedAt).toISOString();
  const mode: ForgeRunReport["mode"] = options.scaffoldOnly
    ? "scaffold-only"
    : options.buildOnly
      ? "build-only"
      : options.editInstruction
        ? "edit"
        : "full";

  const dstPaths = resolveTenantWorkspacePaths(options.workspaceRoot, options.targetSlug);
  mkdirSync(dstPaths.rawMediaDir, { recursive: true });
  mkdirSync(dstPaths.artifactsDir, { recursive: true });
  mkdirSync(dstPaths.draftsDir, { recursive: true });
  mkdirSync(dstPaths.inquiriesDir, { recursive: true });

  // 若指定 sourceSlug，从源站点复制企业真实档案与实拍图到目标工作区
  if (options.sourceSlug && (!existsSync(dstPaths.dossierFile) || mode === "full" || mode === "scaffold-only")) {
    const srcPaths = resolveTenantWorkspacePaths(options.workspaceRoot, options.sourceSlug);
    if (!existsSync(srcPaths.dossierFile)) {
      throw new Error(`源站点档案不存在：${srcPaths.dossierFile}`);
    }
    const raw = JSON.parse(readFileSync(srcPaths.dossierFile, "utf8"));
    raw.tenantId = options.targetSlug;
    raw.domain = `https://${options.targetSlug}.example.com`;
    raw.customHostnames = [];
    const parsed = EnterpriseDossierSchema.parse(raw);
    writeFileSync(dstPaths.dossierFile, JSON.stringify(parsed, null, 2), "utf8");
    if (existsSync(srcPaths.rawMediaDir)) {
      cpSync(srcPaths.rawMediaDir, dstPaths.rawMediaDir, { recursive: true, force: true });
    }
  }

  if (!existsSync(dstPaths.dossierFile)) {
    throw new Error(`目标站点缺少企业档案：${dstPaths.dossierFile}（可通过 --from <sourceSlug> 复制已有企业资料）`);
  }

  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(dstPaths.dossierFile, "utf8")));
  const siteDir = dstPaths.siteDir;
  const candidateRunId = options.candidateRunId?.trim() || undefined;
  const effectivePreviewBasePath =
    options.previewBasePath?.trim() ||
    (candidateRunId ? `/forge-preview/${options.targetSlug}/${candidateRunId}` : undefined);
  const isCandidatePreviewBuild = Boolean(candidateRunId || effectivePreviewBasePath);
  const candidateSiteDir = candidateRunId
    ? join(dstPaths.artifactsDir, "builds", candidateRunId, "candidate", "site")
    : undefined;
  const outDir = candidateSiteDir ? join(candidateSiteDir, "out") : join(siteDir, "out");
  const planFile = join(dstPaths.artifactsDir, "forge-plan.json");
  const reportFile = join(dstPaths.artifactsDir, "forge-report.json");
  const codingRounds: ForgeRunReport["codingRounds"] = [];
  let plan: ForgeSitePlan | undefined = existsSync(planFile)
    ? ForgeSitePlanSchema.safeParse(JSON.parse(readFileSync(planFile, "utf8"))).data
    : undefined;

  // Stage 0：仅初始化底座模式
  if (mode === "scaffold-only") {
    options.onProgress?.("scaffold", `初始化不可变底座至 ${siteDir}`);
    materializeForgeScaffold({
      siteDir,
      dossier,
      rawMediaDir: dstPaths.rawMediaDir,
      extraPageSlugs: plan?.customPages.map((p) => p.slug) ?? [],
    });
    const report: ForgeRunReport = {
      tenantId: dossier.tenantId,
      sourceSlug: options.sourceSlug,
      mode,
      startedAt: startedIso,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      siteDir,
      outDir,
      plan,
      codingRounds,
      healAttempts: 0,
      buildPassed: false,
      gate: { ok: true, blockers: [], warnings: ["仅初始化了不可变底座，尚未执行编码与构建"], stats: { htmlPages: 0, pagesWithH1: 0, pagesWithJsonLd: 0, sourceFilesChecked: 0 } },
    };
    writeFileSync(reportFile, JSON.stringify(report, null, 2), "utf8");
    return report;
  }

  const sampleImages = pickSampleImages(dstPaths.rawMediaDir, dossier);
  let snapshotDir: string | undefined;
  let beforeHashes: Map<string, string> | undefined;
  let allowedFiles: string[] | undefined;
  let allowedSet: Set<string> | undefined;
  let changedFiles: string[] = [];

  // Stage 1：完整生成模式先由创意总监 Agent 输出多级导航与专属频道规划
  if (mode === "full") {
    options.onProgress?.("plan", `调用创意总监 Agent 规划多级导航与专属业务页面（附带 ${sampleImages.length} 张实拍图）...`);
    const planRes = await runAgyCliTask(
      buildPlanPrompt(dossier),
      undefined,
      PLAN_JSON_SCHEMA,
      sampleImages
    );
    plan = ForgeSitePlanSchema.parse(JSON.parse(planRes.text));
    writeFileSync(planFile, JSON.stringify(plan, null, 2), "utf8");

    options.onProgress?.("scaffold", `预置不可变底座与 ${dossier.products.length} 款产品事实源...`);
    materializeForgeScaffold({
      siteDir,
      dossier,
      rawMediaDir: dstPaths.rawMediaDir,
      extraPageSlugs: plan.customPages.map((p) => p.slug),
    });

    // Stage 2 · Round 1：设计系统 + 多级导航 + 首页 + 专属业务页
    options.onProgress?.("code-round-1", "Coding Agent 正在实时编写设计系统、多级导航、首页与专属业务频道...");
    const r1 = await runAgyWorkspaceForge({
      workDir: siteDir,
      prompt: buildRound1Prompt(dossier, plan),
      images: sampleImages,
      effort: options.effort,
      reasoning: options.reasoning ?? "medium",
    });
    codingRounds.push({ name: "round-1-shell-home-channels", runId: r1.runId, durationMs: r1.durationMs, summary: r1.summaryText.slice(0, 600) });

    // Stage 2 · Round 2：分类页 + 全部产品详情页 + 关于基地 + 联系打样页
    options.onProgress?.("code-round-2", "Coding Agent 正在实时编写分类页、产品详情页、制造基地与联系页...");
    const r2 = await runAgyWorkspaceForge({
      workDir: siteDir,
      prompt: buildRound2Prompt(dossier, plan),
      effort: options.effort,
      reasoning: options.reasoning ?? "medium",
    });
    codingRounds.push({ name: "round-2-catalog-detail-pages", runId: r2.runId, durationMs: r2.durationMs, summary: r2.summaryText.slice(0, 600) });
  } else if (mode === "edit" && options.editInstruction) {
    if (!existsSync(join(siteDir, "src", "app"))) {
      throw new Error(`站点尚未执行首次锻造，无法增量修改：${siteDir}`);
    }
    // 候选预览构建前若旧站点尚未升级新版锁定底座（如缺少 forge-source-loader.cjs），安全刷新锁定底座文件
    if (isCandidatePreviewBuild && !existsSync(join(siteDir, "scripts", "forge-source-loader.cjs"))) {
      options.onProgress?.("scaffold-upgrade", "正在升级锁定底座以启用预览态源码定位打标...");
      materializeForgeScaffold({
        siteDir,
        dossier,
        rawMediaDir: dstPaths.rawMediaDir,
        extraPageSlugs: plan?.customPages.map((p) => p.slug) ?? [],
      });
    }

    const editRunKey = candidateRunId ?? randomUUID();
    snapshotDir = join(dstPaths.artifactsDir, "builds", editRunKey, "pre-edit-snapshot");
    beforeHashes = await snapshotForgeSource(siteDir, snapshotDir);

    if (options.targetScope) {
      allowedFiles = computeEffectiveAllowedFiles(siteDir, options.targetScope, options.allowPageScope);
      allowedSet = new Set(allowedFiles);
      options.onProgress?.(
        "edit-scoped",
        `Coding Agent 正在按选区白名单（${allowedFiles.length} 个文件）执行局部改码：${options.targetScope.sectionId}`
      );
      let editRes;
      try {
        editRes = await runAgyWorkspaceForge({
          workDir: siteDir,
          prompt: buildScopedEditPrompt(options.editInstruction, options.targetScope, allowedFiles),
          images: options.visualReferenceImages,
          effort: options.effort,
          reasoning: options.reasoning ?? "medium",
        });
      } catch (err) {
        restoreForgeSourceFromSnapshot(siteDir, snapshotDir);
        throw err;
      }
      codingRounds.push({
        name: "scoped-incremental-edit",
        runId: editRes.runId,
        durationMs: editRes.durationMs,
        summary: editRes.summaryText.slice(0, 600),
      });

      const scopeCheck = await verifyAndEnforceForgeScope(siteDir, beforeHashes, allowedSet, snapshotDir);
      if (!scopeCheck.ok) {
        throw new Error(
          `局部改码越权触碰白名单外文件并已自动回滚：${scopeCheck.violations.join(", ")}`
        );
      }
      changedFiles = scopeCheck.changedFiles;
    } else {
      options.onProgress?.("edit", `Coding Agent 正在按指令增量修改源码：${options.editInstruction}`);
      const editRes = await runAgyWorkspaceForge({
        workDir: siteDir,
        prompt: [
          "请根据下方管理员修改要求，在当前 Next.js 16 独立站源码上执行精准的局部增量修改。",
          "硬性约束：绝对不要修改锁定底座文件（package.json, tsconfig.json, next.config.ts, scripts/build-target.mjs, scripts/forge-source-loader.cjs, src/app/api/**, src/data/dossier.json, src/lib/dossier.ts, public/**, forge-locks.json）；不要编造任何原档案中不存在的企业事实；保留页面区块的 `data-sf-section` 属性；保持 `output: \"export\"` 静态导出与严格 TypeScript 零报错。",
          "",
          `修改要求：${options.editInstruction}`,
        ].join("\n"),
        images: options.visualReferenceImages,
        effort: options.effort,
        reasoning: options.reasoning ?? "medium",
      });
      codingRounds.push({
        name: "incremental-edit",
        runId: editRes.runId,
        durationMs: editRes.durationMs,
        summary: editRes.summaryText.slice(0, 600),
      });
      const { hashes: afterHashes } = collectSrcFileHashes(siteDir);
      const allKeys = Array.from(new Set([...beforeHashes.keys(), ...afterHashes.keys()])).sort();
      changedFiles = allKeys.filter((rel) => beforeHashes?.get(rel) !== afterHashes.get(rel));
    }
  }

  // Stage 3：自动安装依赖 + 编译与自愈循环（最多 maxHealRounds 轮）
  ensureSiteDependenciesInstalled(siteDir, options.onProgress);
  const maxHeal = options.maxHealRounds ?? 3;
  let healAttempts = 0;
  let buildPassed = false;
  let lastBuildError = "";

  // 隔离候选输出保护：执行预览构建前暂存 live site/out，结束后原子还原，确保绝不覆盖现有正式静态产物
  const siteOutDir = join(siteDir, "out");
  const liveOutStashDir = candidateSiteDir
    ? join(siteDir, `.live-out-stash-${candidateRunId ?? randomUUID()}`)
    : undefined;
  let stashedLiveOut = false;

  const buildEnv: Record<string, string | undefined> = isCandidatePreviewBuild
    ? {
        SITEFORGE_FORGE_PREVIEW: "1",
        SITEFORGE_PREVIEW_BASE_PATH: effectivePreviewBasePath,
      }
    : {
        SITEFORGE_FORGE_PREVIEW: undefined,
        SITEFORGE_PREVIEW_BASE_PATH: undefined,
      };

  try {
    if (liveOutStashDir && existsSync(siteOutDir)) {
      rmSync(liveOutStashDir, { recursive: true, force: true });
      renameSync(siteOutDir, liveOutStashDir);
      stashedLiveOut = true;
    }

    for (let attempt = 0; attempt <= maxHeal; attempt++) {
      // 每次构建前自动校验底座锁，若被误改则自动恢复锁定文件
      const lockCheck = verifyForgeLocks(siteDir);
      if (!lockCheck.ok) {
        options.onProgress?.("restore-locks", `检测到锁定底座被修改（${[...lockCheck.tampered, ...lockCheck.missing].join(", ")}），自动还原底座...`);
        materializeForgeScaffold({
          siteDir,
          dossier,
          rawMediaDir: dstPaths.rawMediaDir,
          extraPageSlugs: plan?.customPages.map((p) => p.slug) ?? [],
        });
      }

      options.onProgress?.("typecheck", `第 ${attempt + 1} 轮 TypeScript 严格检查...`);
      const tscBin = join(siteDir, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
      const tscRes = runCommandSync(existsSync(tscBin) ? tscBin : "npx", existsSync(tscBin) ? ["--noEmit"] : ["tsc", "--noEmit"], siteDir);
      if (!tscRes.ok) {
        lastBuildError = `TypeScript 报错：\n${tscRes.output.slice(-3800)}`;
      } else {
        // 切换预览/正式构建时清理 .next 缓存，确保源码定位 loader 与生产产物互不污染
        rmSync(join(siteDir, ".next"), { recursive: true, force: true });
        options.onProgress?.(
          "build",
          isCandidatePreviewBuild
            ? `第 ${attempt + 1} 轮 Next.js 预览静态构建（SITEFORGE_FORGE_PREVIEW=1）...`
            : `第 ${attempt + 1} 轮 Next.js 静态构建（build:static）...`
        );
        const buildRes = runCommandSync("node", ["scripts/build-target.mjs", "static"], siteDir, buildEnv);
        if (buildRes.ok) {
          buildPassed = true;
          break;
        }
        lastBuildError = `Next.js 静态构建报错：\n${buildRes.output.slice(-3800)}`;
      }

      if (attempt < maxHeal && mode !== "build-only") {
        healAttempts++;
        options.onProgress?.("self-heal", `构建未通过，派发第 ${healAttempts}/${maxHeal} 轮 Coding Agent 自动自愈...`);
        const healScopeGuard = allowedFiles
          ? `\n本轮自愈同样严格受限于白名单文件（越权将触发回滚）：\n${allowedFiles.map((f) => `- ${f}`).join("\n")}\n`
          : "";
        const healRes = await runAgyWorkspaceForge({
          workDir: siteDir,
          prompt: [
            "当前 Next.js 16 独立站类型检查或静态构建失败，请只修复以下报错，不要改动任何锁定底座文件（package.json, tsconfig.json, next.config.ts, scripts/build-target.mjs, scripts/forge-source-loader.cjs, src/app/api/**, src/data/dossier.json, src/lib/dossier.ts, public/**）。",
            healScopeGuard,
            lastBuildError,
          ].join("\n"),
          effort: "low",
        });
        codingRounds.push({ name: `self-heal-${healAttempts}`, runId: healRes.runId, durationMs: healRes.durationMs, summary: healRes.summaryText.slice(0, 400) });

        if (beforeHashes && allowedSet && snapshotDir) {
          const healScopeCheck = await verifyAndEnforceForgeScope(siteDir, beforeHashes, allowedSet, snapshotDir);
          if (!healScopeCheck.ok) {
            throw new Error(
              `自愈修复阶段越权修改白名单外文件并已自动回滚：${healScopeCheck.violations.join(", ")}`
            );
          }
          changedFiles = healScopeCheck.changedFiles;
        }
      }
    }

    // 若启用候选目录隔离，将本次生成的静态 out/ 转移至 builds/<candidateRunId>/candidate/site/out/
    if (candidateSiteDir) {
      rmSync(outDir, { recursive: true, force: true });
      if (buildPassed && existsSync(siteOutDir)) {
        mkdirSync(dirname(outDir), { recursive: true });
        cpSync(siteOutDir, outDir, { recursive: true });
        // 同步保存候选 src/ 快照供审核对比
        const candidateSrcDir = join(candidateSiteDir, "src");
        rmSync(candidateSrcDir, { recursive: true, force: true });
        cpSync(join(siteDir, "src"), candidateSrcDir, { recursive: true });
      }
      rmSync(siteOutDir, { recursive: true, force: true });
    }
  } finally {
    if (stashedLiveOut && liveOutStashDir && existsSync(liveOutStashDir)) {
      rmSync(siteOutDir, { recursive: true, force: true });
      renameSync(liveOutStashDir, siteOutDir);
    }
  }

  // 最终作用域复核（防止任何构建期异常改动）
  if (beforeHashes && allowedSet && snapshotDir) {
    const finalScopeCheck = await verifyAndEnforceForgeScope(siteDir, beforeHashes, allowedSet, snapshotDir);
    if (!finalScopeCheck.ok) {
      throw new Error(
        `局部改码最终核验发现白名单外文件变动并已自动回滚：${finalScopeCheck.violations.join(", ")}`
      );
    }
    changedFiles = finalScopeCheck.changedFiles;
  }

  // Stage 4：最终锁定校验 + 安全与反幻觉静态门禁
  const gate = scanForgeSecurityAndFacts(siteDir, outDir, dossier);
  if (!buildPassed) {
    gate.ok = false;
    gate.blockers.unshift(`构建未通过：${lastBuildError.slice(0, 400)}`);
  }

  // 若局部作用域改码未通过构建或门禁，自动从编辑前快照回滚 src/，保障工作区零损坏
  if (options.targetScope && snapshotDir && (!buildPassed || !gate.ok)) {
    restoreForgeSourceFromSnapshot(siteDir, snapshotDir);
  }

  const previewUrl = candidateRunId
    ? `${effectivePreviewBasePath}/${dossier.defaultLocale}/?studio=1`
    : undefined;

  const report: ForgeRunReport = {
    tenantId: dossier.tenantId,
    sourceSlug: options.sourceSlug,
    mode,
    startedAt: startedIso,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    siteDir,
    outDir,
    ...(candidateRunId ? { candidateRunId, previewUrl } : {}),
    ...(mode === "edit" ? { changedFiles } : {}),
    ...(allowedFiles ? { allowedFiles } : {}),
    ...(options.targetScope ? { targetScope: options.targetScope } : {}),
    plan,
    codingRounds,
    healAttempts,
    buildPassed,
    gate,
  };
  writeFileSync(reportFile, JSON.stringify(report, null, 2), "utf8");
  if (candidateSiteDir) {
    mkdirSync(candidateSiteDir, { recursive: true });
    writeFileSync(join(candidateSiteDir, "..", "forge-report.json"), JSON.stringify(report, null, 2), "utf8");
  }
  return report;
}
