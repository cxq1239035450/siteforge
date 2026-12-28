/** 同资料建站、图片绑定、权限边界与只读对照，不访问真实任务库或模型。 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ForgeProvider, TaskItem } from "@siteforge/contracts";
import { buildDossierFromMaterials } from "@siteforge/ingestor";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import * as tasks from "../apps/platform/src/lib/task-store";
import { buildFiles, fileSetHash, writeJson } from "../apps/platform/src/lib/build-files";
import { forgeInputHash } from "../apps/platform/src/lib/forge-build";
import { compareForgeVersions, forgeCapturePair } from "../apps/platform/src/lib/forge-compare";
import { prepareForgeInput } from "../apps/platform/src/lib/forge-input";
import { inspectMaterialUpload } from "../apps/platform/src/lib/material-uploads";
import { enrichDossierWithMaterialMedia } from "../apps/platform/src/lib/material-media";

const actor = "creator";
const demo = "velaire-studio-lab";
let root: string;
const records = new Map<string, TaskItem>();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-forge-input-"));
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.spyOn(tasks, "getTask").mockImplementation(async (slug, id) => records.get(slug + id) ?? null);
  for (const file of ["docs/velaire/design-brief.txt", "workspaces/" + demo + "/dossier/raw/materials/collection.json",
    "workspaces/" + demo + "/dossier/raw/materials-draft.json",
    ...Array.from({ length: 6 }, (_, i) => "apps/platform/public/runway/look-" + (i + 1) + ".webp")]) {
    const dest = join(root, file);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(file, dest);
  }
});
afterEach(() => {
  records.clear();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** 模拟已完成的任务归档，复用平台实际的资料、图片匹配和完整性校验函数。 */
async function candidate(slug: string, provider: ForgeProvider, legacy = false) {
  const { input: prepared } = await prepareForgeInput({ kind: "velaire" }, actor);
  const input = { ...prepared, slug, forge_provider: provider, intake_id: randomUUID() };
  const id = randomUUID();
  const files = buildFiles(root, slug, id);
  const { dir } = inspectMaterialUpload(input.upload_id!, actor);
  cpSync(dir, files.upload, { recursive: true });
  cpSync(join(dir, "files"), join(files.source.rawDir, "materials"), { recursive: true });
  const { dossier } = buildDossierFromMaterials(input.materials, {
    tenantId: slug, domain: input.domain, locales: input.locales, defaultLocale: input.default_locale,
  });
  enrichDossierWithMaterialMedia({
    dossier, sourceDirs: [join(dir, "media")], rawMediaDir: files.source.rawMediaDir,
  });
  const site = join(files.dir, "candidate/site");
  const src = join(site, "src");
  const out = join(site, "out");
  writeJson(join(src, "data/dossier.json"), dossier);
  writeJson(files.source.dossierFile, dossier);
  writeJson(join(files.source.rawDir, "materials-draft.json"), input.materials);
  cpSync(src, join(files.source.siteDir, "src"), { recursive: true });
  cpSync(files.source.rawMediaDir, join(out, "media"), { recursive: true });
  mkdirSync(join(out, "en/contact"), { recursive: true });
  writeFileSync(join(out, "en/index.html"), "<h1>Home</h1>");
  writeFileSync(join(out, "en/contact/index.html"), legacy ? "<p>We respond within one working day.</p>" :
    "<p>Thank you.</p><script>We respond within one working day.</script>");
  writeJson(join(files.dir, "request.json"), input);
  writeJson(join(files.dir, "forge-result.json"), {
    run_id: id, provider, passed: true, inspections: [{ visits: 4, submissions: 2 }],
    response_time_checked: !legacy,
  });
  const snapshot = {
    id, locale: "en", hash: fileSetHash([out]), source_hash: fileSetHash([src]),
    ...(legacy ? {} : { provider, input_hash: forgeInputHash(input, files.upload), origin_id: id }),
  };
  writeJson(join(files.source.artifactsDir, "forge-candidate.json"), snapshot);
  records.set(slug + id, { id, tenant: slug, kind: "build", stage: "完成", state: "complete", actor,
    build: { mode: "forge", provider, progress: 6 }, attempts: 1, created_at: "", updated_at: "",
    revision: randomUUID(), units: 4, cost: 0, events: [] });
  return { ref: { slug, run_id: id }, dossier, input, files, out };
}

describe("源码建站资料与版本对照", () => {
  it("示例按已核对的款号绑定六张图，与原始档案一致且不会启动任务", async () => {
    const result = await candidate("new-codex", "codex-cli");
    const original = JSON.parse(readFileSync("workspaces/" + demo + "/dossier/dossier.json", "utf8"));
    // WP-03 新绑定原图显式标注 provenance/usage；对比历史预存档案时剥离新增可选溯源字段并单独断言其正确性
    expect(result.dossier.heroMedia).toMatchObject({ provenance: "original", usage: "company-evidence" });
    expect(result.dossier.products.every((item) =>
      item.mediaAssets[0].provenance === "original" && item.mediaAssets[0].usage === "product-evidence"
    )).toBe(true);
    const stripped = JSON.parse(JSON.stringify(result.dossier));
    if (stripped.heroMedia) {
      delete stripped.heroMedia.provenance;
      delete stripped.heroMedia.usage;
      if (!original.heroMedia?.verifiedSource) delete stripped.heroMedia.verifiedSource;
    }
    for (const item of stripped.products) {
      for (const m of item.mediaAssets) {
        delete m.provenance;
        delete m.usage;
      }
    }
    expect(stripped).toEqual({ ...original, tenantId: "new-codex" });
    expect(result.dossier.products.map(item => item.mediaAssets[0].verifiedSource))
      .toEqual(result.dossier.products.map(item => item.sku + ".webp"));
    const copy = await prepareForgeInput({ ...result.ref, kind: "candidate" }, actor);
    expect(copy.provider).toBe("codex-cli");
    expect(copy.input.materials).toEqual(result.input.materials);
    expect(copy.input.design_brief).toBe(result.input.design_brief);
    expect(copy.input.upload_id).not.toBe(result.input.upload_id);
    expect(copy.input.forge_provider).toBeUndefined();
    expect(copy.input.intake_id).toBeUndefined();
    expect(copy.input.slug).toBe("new-agy");
    expect(copy.suggested_slugs["codex-cli"]).toBe("new-codex-2");
    const staged = inspectMaterialUpload(copy.input.upload_id!, actor);
    expect(readdirSync(join(staged.dir, "media"))).toHaveLength(6);
    expect(() => inspectMaterialUpload(copy.input.upload_id!, "other")).toThrow("不属于");
    expect(existsSync(resolveTenantWorkspacePaths(root, copy.input.slug).siteDir)).toBe(false);
  });
  it("不能从其他管理员或已替换的原件、图片、样例和快照恢复", async () => {
    const { ref, files, out } = await candidate("auth", "agy-cli");
    const request = { ...ref, kind: "candidate" } as const;
    await expect(prepareForgeInput(request, "other")).rejects.toMatchObject({ status: 403 });
    await expect(prepareForgeInput({ ...request, run_id: randomUUID() }, actor)).rejects.toMatchObject({ status: 409 });
    writeFileSync(join(files.upload, "media/VS-01.webp"), "different");
    await expect(prepareForgeInput(request, actor)).rejects.toThrow("已验收版本");
    writeFileSync(join(root, "apps/platform/public/runway/look-1.webp"), "bad");
    await expect(prepareForgeInput({ kind: "velaire" }, actor)).rejects.toThrow("已核对版本");
    writeFileSync(join(out, "en/index.html"), "changed");
    await expect(prepareForgeInput(request, actor)).rejects.toThrow("快照");
  });
  it("兼容旧候选，比较全部输入并区分新版验收和旧站承诺，不向浏览器带出资料正文", async () => {
    const a = await candidate("first", "codex-cli");
    const b = await candidate("second", "agy-cli", true);
    const request = { left: a.ref, right: b.ref };
    const report = await compareForgeVersions(request, actor);
    expect(report).toMatchObject({ same_dossier: true, same_media: true, same_materials: true, same_brief: true,
      left: { provider: "codex-cli", routes: ["/en/", "/en/contact/"], visits: 4, submissions: 2,
        unsupported_response_time: false, response_time_checked: true },
      right: { provider: "agy-cli", unsupported_response_time: true, response_time_checked: false } });
    expect(JSON.stringify(report)).not.toContain(a.input.design_brief);
    expect(JSON.stringify(report)).not.toContain("upload_id");
    expect(await compareForgeVersions(request, "other")).toMatchObject({ same_brief: null, same_materials: null });
    await expect(compareForgeVersions({ left: a.ref, right: a.ref }, actor)).rejects.toMatchObject({ status: 400 });
    writeJson(join(b.files.dir, "request.json"), { ...b.input, design_brief: "different" });
    expect((await compareForgeVersions(request, actor)).same_brief).toBe(false);
    await expect(forgeCapturePair({
      left: { ...a.ref, route: "../../.env" }, right: { ...b.ref, route: "/en/" }, device: "desktop",
    }, actor)).rejects.toMatchObject({ status: 409 });
    writeFileSync(join(b.out, "index.html"), "<script></script>");
    await expect(compareForgeVersions(request, actor)).rejects.toMatchObject({ status: 409 });
  });
});
