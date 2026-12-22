/**
 * @file ZIP 压缩包读取
 * @description 用 Node 内置 zlib 解析资料压缩包：只读中央目录、按需解压单个条目，并限制条目数与解压体积，防止压缩炸弹。
 */
import { crc32, inflateRawSync } from "node:zlib";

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
