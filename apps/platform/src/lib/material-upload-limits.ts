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

/** 异步可读目录工作区的大包与单文件额度（支持 ~200 MB 企业资料包及大体积产品画册 PDF）。 */
export const INTAKE_BATCH_MIB = 250;
export const INTAKE_SINGLE_DOC_MIB = 120;
export const INTAKE_EXTRACTED_BUDGET_MIB = 600;
export const INTAKE_MAX_UPLOAD_FILES = 30;
export const INTAKE_MAX_ARCHIVE_ENTRIES = 5000;
export const INTAKE_MAX_NORMALIZED_FILES = 1000;
export const INTAKE_BATCH_BYTES = INTAKE_BATCH_MIB * MIB;
export const INTAKE_SINGLE_DOC_BYTES = INTAKE_SINGLE_DOC_MIB * MIB;
export const INTAKE_EXTRACTED_BUDGET_BYTES = INTAKE_EXTRACTED_BUDGET_MIB * MIB;

export const INTAKE_ACCEPTED_EXTENSIONS = [
  ".zip",
  ".pdf",
  ".docx",
  ".xlsx",
  ".pptx",
  ".md",
  ".markdown",
  ".txt",
  ".csv",
  ".tsv",
  ".json",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
] as const;

/** 校验异步资料工作区上传批次的格式与容量上限。 */
export function materialIntakeUploadSizeError(
  files: ReadonlyArray<{ name: string; size?: number }>,
  textBytes = 0,
): string | undefined {
  if (files.length > INTAKE_MAX_UPLOAD_FILES) {
    return `单次最多直接拖入 ${INTAKE_MAX_UPLOAD_FILES} 个顶层文件，多文件建议打包为 .zip 上传`;
  }
  if (textBytes > MATERIAL_FILE_BYTES) {
    return `粘贴的资料文本超过 ${MATERIAL_FILE_MIB} MiB 上限`;
  }
  let total = textBytes;
  for (const file of files) {
    const size = file.size ?? 0;
    const lower = file.name.trim().toLowerCase();
    if (!lower.endsWith(".zip") && size > INTAKE_SINGLE_DOC_BYTES) {
      return `单个文件「${file.name}」超过 ${INTAKE_SINGLE_DOC_MIB} MiB 上限`;
    }
    total += size;
  }
  if (total > INTAKE_BATCH_BYTES) {
    return `上传资料包总大小超过 ${INTAKE_BATCH_MIB} MiB 上限`;
  }
  return undefined;
}
