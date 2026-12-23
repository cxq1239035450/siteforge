/**
 * @file ZIP 压缩包读取
 * @description 用 Node 内置 zlib 解析资料压缩包：只读中央目录、按需解压单个条目，并限制条目数与解压体积，防止压缩炸弹。
 */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, unlink } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32, createInflateRaw, inflateRawSync } from "node:zlib";

const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_MIN_BYTES = 22;
const MAX_COMMENT_BYTES = 0xffff;
const FLAG_ENCRYPTED = 0x1;
const FLAG_UTF8 = 0x800;
const METHOD_STORED = 0;
const METHOD_DEFLATED = 8;

/** 压缩包结构损坏或使用了不支持的格式。 */
export class ZipFormatError extends Error {}

export interface ZipEntry {
  /** 压缩包内的相对路径，统一使用 / 分隔，仅用于展示与过滤，不得直接拼接到磁盘路径。 */
  path: string;
  isDirectory: boolean;
  encrypted: boolean;
  method: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const utf8Strict = new TextDecoder("utf-8", { fatal: true });
const gbk = new TextDecoder("gbk");

/** 读取 64 位无符号整数，超出安全整数范围时视为损坏。 */
function readUInt64(buffer: Buffer, offset: number): number {
  const value = buffer.readBigUInt64LE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipFormatError("压缩包记录的大小异常");
  return Number(value);
}

/** 解码条目文件名：标记为 UTF-8 或内容是合法 UTF-8 时按 UTF-8，否则按中文 Windows 默认的 GBK。 */
function decodeEntryName(raw: Buffer, flags: number, extra: Buffer): string {
  const unicodePath = findExtraField(extra, 0x7075);
  // Info-ZIP Unicode Path 扩展：版本 1 且记录的 CRC 与原始文件名一致时可信。
  if (unicodePath && unicodePath.length > 5 && unicodePath[0] === 1 && unicodePath.readUInt32LE(1) === crc32(raw) >>> 0) {
    return unicodePath.subarray(5).toString("utf8");
  }
  if (flags & FLAG_UTF8) return raw.toString("utf8");
  try {
    return utf8Strict.decode(raw);
  } catch {
    return gbk.decode(raw);
  }
}

/** 在扩展字段区中查找指定编号的字段内容。 */
function findExtraField(extra: Buffer, id: number): Buffer | null {
  let offset = 0;
  while (offset + 4 <= extra.length) {
    const fieldId = extra.readUInt16LE(offset);
    const size = extra.readUInt16LE(offset + 2);
    const start = offset + 4;
    if (start + size > extra.length) return null;
    if (fieldId === id) return extra.subarray(start, start + size);
    offset = start + size;
  }
  return null;
}

/** 统一路径分隔符并去掉盘符与开头的斜杠。 */
function normalizeEntryPath(name: string): string {
  return name.replace(/\\/g, "/").replace(/^[A-Za-z]:/, "").replace(/^\/+/, "");
}

/** 定位中央目录，兼容 ZIP64 结尾记录。 */
function locateCentralDirectory(buffer: Buffer): { offset: number; size: number; count: number } {
  const floor = Math.max(0, buffer.length - EOCD_MIN_BYTES - MAX_COMMENT_BYTES);
  let eocd = -1;
  for (let i = buffer.length - EOCD_MIN_BYTES; i >= floor; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipFormatError("不是有效的 ZIP 压缩包");
  let count = buffer.readUInt16LE(eocd + 10);
  let size = buffer.readUInt32LE(eocd + 12);
  let offset = buffer.readUInt32LE(eocd + 16);
  const locator = eocd - 20;
  if (locator >= 0 && buffer.readUInt32LE(locator) === ZIP64_LOCATOR_SIGNATURE) {
    const zip64 = readUInt64(buffer, locator + 8);
    if (zip64 + 56 > buffer.length || buffer.readUInt32LE(zip64) !== ZIP64_EOCD_SIGNATURE) {
      throw new ZipFormatError("压缩包结尾记录损坏");
    }
    count = readUInt64(buffer, zip64 + 32);
    size = readUInt64(buffer, zip64 + 40);
    offset = readUInt64(buffer, zip64 + 48);
  }
  if (offset + size > buffer.length) throw new ZipFormatError("压缩包不完整，可能上传中断或文件损坏");
  return { offset, size, count };
}

/** 列出压缩包中的全部条目；条目数超过上限时拒绝，避免海量小文件拖垮服务。 */
export function listZipEntries(buffer: Buffer, maxEntries: number): ZipEntry[] {
  const central = locateCentralDirectory(buffer);
  if (central.count > maxEntries) throw new ZipFormatError(`条目超过 ${maxEntries} 个上限`);
  const entries: ZipEntry[] = [];
  let cursor = central.offset;
  const end = central.offset + central.size;
  for (let index = 0; index < central.count; index += 1) {
    if (cursor + 46 > end || buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new ZipFormatError("压缩包目录损坏");
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    let compressedSize = buffer.readUInt32LE(cursor + 20);
    let uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    let localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    const extraStart = nameStart + nameLength;
    const next = extraStart + extraLength + commentLength;
    if (next > end) throw new ZipFormatError("压缩包目录损坏");
    const rawName = buffer.subarray(nameStart, extraStart);
    const extra = buffer.subarray(extraStart, extraStart + extraLength);
    const zip64 = findExtraField(extra, 0x0001);
    if (zip64) {
      // ZIP64 扩展只包含主记录中被置为 0xFFFFFFFF 的字段，顺序固定。
      let at = 0;
      const take = (): number => {
        if (at + 8 > zip64.length) throw new ZipFormatError("压缩包 ZIP64 记录损坏");
        const value = readUInt64(zip64, at);
        at += 8;
        return value;
      };
      if (uncompressedSize === 0xffffffff) uncompressedSize = take();
      if (compressedSize === 0xffffffff) compressedSize = take();
      if (localHeaderOffset === 0xffffffff) localHeaderOffset = take();
    }
    const path = normalizeEntryPath(decodeEntryName(rawName, flags, extra));
    entries.push({
      path,
      isDirectory: path.endsWith("/"),
      encrypted: (flags & FLAG_ENCRYPTED) !== 0,
      method,
      crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor = next;
  }
  return entries;
}

/** 解压单个条目，输出受 maxBytes 硬性约束，并校验长度与 CRC，防止伪造大小的压缩炸弹。 */
export function readZipEntry(buffer: Buffer, entry: ZipEntry, maxBytes: number): Buffer {
  if (entry.encrypted) throw new ZipFormatError("文件已加密");
  if (entry.uncompressedSize > maxBytes) throw new ZipFormatError("解压后体积超过上限");
  const header = entry.localHeaderOffset;
  if (header + 30 > buffer.length || buffer.readUInt32LE(header) !== LOCAL_SIGNATURE) {
    throw new ZipFormatError("文件头损坏");
  }
  const dataStart = header + 30 + buffer.readUInt16LE(header + 26) + buffer.readUInt16LE(header + 28);
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) throw new ZipFormatError("文件数据不完整");
  const compressed = buffer.subarray(dataStart, dataEnd);
  let data: Buffer;
  if (entry.method === METHOD_STORED) {
    data = Buffer.from(compressed);
  } else if (entry.method === METHOD_DEFLATED) {
    try {
      data = inflateRawSync(compressed, { maxOutputLength: Math.max(1, entry.uncompressedSize) });
    } catch {
      throw new ZipFormatError("文件数据损坏");
    }
  } else {
    throw new ZipFormatError("使用了不支持的压缩方式，请用系统自带压缩或 7-Zip 的 ZIP 格式重新压缩");
  }
  if (data.length !== entry.uncompressedSize || crc32(data) >>> 0 !== entry.crc) {
    throw new ZipFormatError("文件数据校验失败");
  }
  return data;
}

/** 从中央目录缓冲区解析条目列表。 */
function parseCentralDirectoryEntries(
  centralBuffer: Buffer,
  count: number,
  maxEntries: number,
): ZipEntry[] {
  if (count > maxEntries) throw new ZipFormatError(`条目超过 ${maxEntries} 个上限`);
  const entries: ZipEntry[] = [];
  let cursor = 0;
  const end = centralBuffer.length;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > end || centralBuffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new ZipFormatError("压缩包目录损坏");
    }
    const flags = centralBuffer.readUInt16LE(cursor + 8);
    const method = centralBuffer.readUInt16LE(cursor + 10);
    const crc = centralBuffer.readUInt32LE(cursor + 16);
    let compressedSize = centralBuffer.readUInt32LE(cursor + 20);
    let uncompressedSize = centralBuffer.readUInt32LE(cursor + 24);
    const nameLength = centralBuffer.readUInt16LE(cursor + 28);
    const extraLength = centralBuffer.readUInt16LE(cursor + 30);
    const commentLength = centralBuffer.readUInt16LE(cursor + 32);
    let localHeaderOffset = centralBuffer.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    const extraStart = nameStart + nameLength;
    const next = extraStart + extraLength + commentLength;
    if (next > end) throw new ZipFormatError("压缩包目录损坏");
    const rawName = centralBuffer.subarray(nameStart, extraStart);
    const extra = centralBuffer.subarray(extraStart, extraStart + extraLength);
    const zip64 = findExtraField(extra, 0x0001);
    if (zip64) {
      let at = 0;
      const take = (): number => {
        if (at + 8 > zip64.length) throw new ZipFormatError("压缩包 ZIP64 记录损坏");
        const value = readUInt64(zip64, at);
        at += 8;
        return value;
      };
      if (uncompressedSize === 0xffffffff) uncompressedSize = take();
      if (compressedSize === 0xffffffff) compressedSize = take();
      if (localHeaderOffset === 0xffffffff) localHeaderOffset = take();
    }
    const path = normalizeEntryPath(decodeEntryName(rawName, flags, extra));
    entries.push({
      path,
      isDirectory: path.endsWith("/"),
      encrypted: (flags & FLAG_ENCRYPTED) !== 0,
      method,
      crc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor = next;
  }
  return entries;
}

/**
 * 基于磁盘文件句柄随机读取中央目录（仅加载末尾 ~65 KB 与目录区），
 * 支持 200 MB+ 大型压缩包零全量内存驻留扫描，兼容 ZIP64 与中文 GBK/UTF-8 路径。
 */
export async function listZipEntriesFromFile(zipPath: string, maxEntries: number): Promise<ZipEntry[]> {
  const fh = await open(zipPath, "r");
  try {
    const { size: fileSize } = await fh.stat();
    if (fileSize < EOCD_MIN_BYTES) throw new ZipFormatError("不是有效的 ZIP 压缩包");
    const tailLen = Math.min(fileSize, EOCD_MIN_BYTES + MAX_COMMENT_BYTES + 128);
    const tailOffset = fileSize - tailLen;
    const tail = Buffer.allocUnsafe(tailLen);
    const { bytesRead: tailRead } = await fh.read(tail, 0, tailLen, tailOffset);
    const tailSlice = tail.subarray(0, tailRead);

    let eocdInTail = -1;
    for (let i = tailSlice.length - EOCD_MIN_BYTES; i >= 0; i -= 1) {
      if (tailSlice.readUInt32LE(i) === EOCD_SIGNATURE) {
        eocdInTail = i;
        break;
      }
    }
    if (eocdInTail < 0) throw new ZipFormatError("不是有效的 ZIP 压缩包");

    let count = tailSlice.readUInt16LE(eocdInTail + 10);
    let size = tailSlice.readUInt32LE(eocdInTail + 12);
    let offset = tailSlice.readUInt32LE(eocdInTail + 16);

    const locatorInTail = eocdInTail - 20;
    if (locatorInTail >= 0 && tailSlice.readUInt32LE(locatorInTail) === ZIP64_LOCATOR_SIGNATURE) {
      const zip64Offset = readUInt64(tailSlice, locatorInTail + 8);
      if (zip64Offset + 56 > fileSize) throw new ZipFormatError("压缩包结尾记录损坏");
      const z64Buf = Buffer.allocUnsafe(56);
      const { bytesRead: z64Read } = await fh.read(z64Buf, 0, 56, zip64Offset);
      if (z64Read < 56 || z64Buf.readUInt32LE(0) !== ZIP64_EOCD_SIGNATURE) {
        throw new ZipFormatError("压缩包结尾记录损坏");
      }
      count = readUInt64(z64Buf, 32);
      size = readUInt64(z64Buf, 40);
      offset = readUInt64(z64Buf, 48);
    }

    if (count > maxEntries) throw new ZipFormatError(`条目超过 ${maxEntries} 个上限`);
    if (offset + size > fileSize) {
      throw new ZipFormatError("压缩包不完整，可能上传中断或文件损坏");
    }
    if (size > 64 * 1024 * 1024) {
      throw new ZipFormatError("压缩包中央目录体积异常");
    }

    const centralBuffer = Buffer.allocUnsafe(size);
    let filled = 0;
    while (filled < size) {
      const { bytesRead } = await fh.read(centralBuffer, filled, size - filled, offset + filled);
      if (bytesRead <= 0) throw new ZipFormatError("压缩包中央目录读取不完整");
      filled += bytesRead;
    }
    return parseCentralDirectoryEntries(centralBuffer, count, maxEntries);
  } finally {
    await fh.close();
  }
}

/**
 * 将磁盘 ZIP 中的单个条目按流式管道解压至目标文件，
 * 全程保持常数级内存占用（~64 KB 块），同步计算 CRC-32 与 SHA-256 并拦截伪造大小的压缩炸弹。
 */
export async function streamZipEntryToFile(
  zipPath: string,
  entry: ZipEntry,
  destPath: string,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<{ bytes: number; sha256: string }> {
  if (entry.encrypted) throw new ZipFormatError("文件已加密");
  if (entry.uncompressedSize > maxBytes) throw new ZipFormatError("解压后体积超过单文件上限");
  if (entry.method !== METHOD_STORED && entry.method !== METHOD_DEFLATED) {
    throw new ZipFormatError("使用了不支持的压缩方式，请用标准 ZIP 格式重新压缩");
  }

  const fh = await open(zipPath, "r");
  let dataStart = 0;
  let fileSize = 0;
  try {
    fileSize = (await fh.stat()).size;
    if (entry.localHeaderOffset + 30 > fileSize) throw new ZipFormatError("文件头损坏");
    const localHeader = Buffer.allocUnsafe(30);
    const { bytesRead } = await fh.read(localHeader, 0, 30, entry.localHeaderOffset);
    if (bytesRead < 30 || localHeader.readUInt32LE(0) !== LOCAL_SIGNATURE) {
      throw new ZipFormatError("文件头损坏");
    }
    const nameLen = localHeader.readUInt16LE(26);
    const extraLen = localHeader.readUInt16LE(28);
    dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;
    if (dataStart + entry.compressedSize > fileSize) {
      throw new ZipFormatError("文件数据不完整");
    }
  } finally {
    await fh.close();
  }

  const hash = createHash("sha256");
  if (entry.compressedSize === 0 && entry.uncompressedSize === 0) {
    if ((crc32(Buffer.alloc(0)) >>> 0) !== entry.crc) {
      throw new ZipFormatError("空文件校验失败");
    }
    await pipeline(
      (async function* () {
        yield Buffer.alloc(0);
      })(),
      createWriteStream(destPath),
    );
    return { bytes: 0, sha256: hash.digest("hex") };
  }

  let runningCrc = 0;
  let written = 0;
  const verifier = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (signal?.aborted) {
        callback(new Error("任务已取消"));
        return;
      }
      written += chunk.length;
      if (written > maxBytes || written > entry.uncompressedSize) {
        callback(new ZipFormatError("解压后实际体积超出声明或安全上限"));
        return;
      }
      runningCrc = crc32(chunk, runningCrc);
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    const source = createReadStream(zipPath, {
      start: dataStart,
      end: dataStart + entry.compressedSize - 1,
    });
    if (entry.method === METHOD_DEFLATED) {
      await pipeline(source, createInflateRaw(), verifier, createWriteStream(destPath), {
        signal,
      });
    } else {
      await pipeline(source, verifier, createWriteStream(destPath), { signal });
    }
    if (written !== entry.uncompressedSize || (runningCrc >>> 0) !== entry.crc) {
      throw new ZipFormatError("文件数据校验失败");
    }
    return { bytes: written, sha256: hash.digest("hex") };
  } catch (error) {
    await unlink(destPath).catch(() => undefined);
    if (error instanceof ZipFormatError) throw error;
    if (signal?.aborted) throw error;
    throw new ZipFormatError("文件数据损坏或解压失败");
  }
}
