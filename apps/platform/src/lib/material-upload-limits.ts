/** 资料上传按文件净大小计量，multipart 边界由接口另行预留。 */
export const MATERIAL_BATCH_MIB = 200;
export const MATERIAL_DOCUMENTS_MIB = 40;
export const MATERIAL_FILE_MIB = 15;
export const MATERIAL_FILES = 10;
const MIB = 1024 * 1024;
export const MATERIAL_BATCH_BYTES = MATERIAL_BATCH_MIB * MIB;
export const MATERIAL_FILE_BYTES = MATERIAL_FILE_MIB * MIB;

/** ZIP 与普通资料共用整批额度，普通文件和粘贴文本仍受原有额度限制。 */
export function materialUploadSizeError(
  files: ReadonlyArray<{ name: string; size?: number }>,
  textBytes = 0,
): string | undefined {
  if (textBytes > MATERIAL_FILE_BYTES) return `粘贴的资料文本超过 ${MATERIAL_FILE_MIB} MiB 上限`;
  let documents = textBytes;
  let total = textBytes;
  for (const file of files) {
    const size = file.size ?? 0;
    if (!file.name.trim().toLowerCase().endsWith(".zip")) {
      if (size > MATERIAL_FILE_BYTES) return `文件「${file.name}」超过 ${MATERIAL_FILE_MIB} MiB 上限`;
      documents += size;
    }
    total += size;
  }
  if (total > MATERIAL_BATCH_BYTES) return `上传内容超过 ${MATERIAL_BATCH_MIB} MiB 总量上限`;
  if (documents > MATERIAL_DOCUMENTS_MIB * MIB) return `普通文件与粘贴文本合计超过 ${MATERIAL_DOCUMENTS_MIB} MiB 上限`;
}
