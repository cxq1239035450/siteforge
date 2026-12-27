import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { deflateRawSync } from "node:zlib";
import { NextResponse, type NextRequest } from "next/server";
import {
  AdminHttpError,
  handleAdminApiError,
  requireAdminSession,
} from "../../../../../../../lib/admin-auth";
import { exportApprovedSite } from "../../../../../../../lib/build-versions";
import { FORGE_SITE_FILES } from "../../../../../../../lib/forge-build";
import { approvedForgeDirectory } from "../../../../../../../lib/forge-revisions";
import { assertSiteSlug, withSiteJobLock } from "../../../../../../../lib/site-job-lock";

const EXCLUDED_DIRS = new Set(["node_modules", ".next", ".git", "out", ".build-stash"]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** 计算标准 IEEE 802.3 CRC-32 校验值。 */
function computeCrc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** 将时间戳转换为 PKZIP 标准 DOS 日期与时间字段。 */
function encodeDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

interface ArchiveEntry {
  name: string;
  data: Buffer;
  mtime: Date;
}

/** 安全递归收集待打包文件清单，严格禁止符号链接与目录越界。 */
function collectArchiveEntries(rootDir: string, allowed?: ReadonlySet<string>): ArchiveEntry[] {
  const realRoot = realpathSync(rootDir);
  const entries: ArchiveEntry[] = [];

  const visit = (dir: string) => {
    const items = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const item of items) {
      if (allowed && dir === realRoot && !allowed.has(item.name)) continue;
      if (/^\.env(?:\.|$)/i.test(item.name) || /\.(?:p12|key|pem)$/i.test(item.name)) continue;
      if (item.isSymbolicLink()) {
        throw new AdminHttpError(409, "导出目录包含符号链接，已拒绝打包下载");
      }
      const fullPath = join(dir, item.name);
      const stat = lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        throw new AdminHttpError(409, "导出目录包含符号链接，已拒绝打包下载");
      }
      const realPath = realpathSync(fullPath);
      if (!realPath.startsWith(realRoot + sep)) {
        throw new AdminHttpError(409, "导出文件路径越界，已拒绝打包下载");
      }
      if (stat.isDirectory()) {
        if (EXCLUDED_DIRS.has(item.name)) continue;
        visit(fullPath);
      } else if (stat.isFile()) {
        const relName = relative(realRoot, realPath).replace(/\\/g, "/");
        entries.push({ name: relName, data: readFileSync(realPath), mtime: stat.mtime });
      }
    }
  };

  visit(realRoot);
  return entries;
}

/** 使用纯 Node zlib.deflateRawSync 与 CRC-32 生成标准 PKZIP 2.0 归档缓冲。 */
function buildZipArchive(entries: ArchiveEntry[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const crc = computeCrc32(entry.data);
    const compressed = deflateRawSync(entry.data);
    const { dosTime, dosDate } = encodeDosDateTime(entry.mtime);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

/** 管理员下载当前审核通过正式版本的独立部署工程 ZIP 归档包。 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const admin = requireAdminSession(req);
    const { slug } = await params;
    assertSiteSlug(slug);

    const forge = new URL(req.url).searchParams.get("forge_run_id");
    const entries = await withSiteJobLock(slug, "build", admin.username, async () => {
      requireAdminSession(req);
      if (forge !== null) {
        const dir = approvedForgeDirectory(slug, forge);
        const files = collectArchiveEntries(dir, new Set(FORGE_SITE_FILES));
        approvedForgeDirectory(slug, forge);
        return files;
      }
      return collectArchiveEntries(exportApprovedSite(slug).output_dir);
    });
    const archive = buildZipArchive(entries);
    requireAdminSession(req);

    return new NextResponse(new Uint8Array(archive), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${slug}-standalone.zip"`,
        "Content-Length": String(archive.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
