/**
 * @file 建站资料 Agentic 摄入确定性核验门禁（Layer 3）
 * @description 永不信任 Agent 自检结果：以纯确定性代码强制校验原始图片白名单与 SHA-256/路径安全、
 * 邮箱/电话/量化参数/资质认证的原文落地性、Excel/CSV 漏行（Lost-in-the-Middle）对账与安全回填、
 * 以及提示词注入与脚本载荷清洗，输出可落盘追溯的结构化核验报告。
 */
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import {
  ProductEntitySchema,
  type MaterialsDraft,
  type MediaAsset,
  type ProductEntity,
  type QuantitativeSpec,
} from "@siteforge/contracts";
import {
  normalizeStyleNumber,
  parseStructuredMaterial,
  slugifyMaterialKey,
} from "@siteforge/ingestor";

/** 单个已解包候选图的白名单清单记录（兼容 Layer 1 _unpack-manifest.json 候选结构）。 */
export interface VerificationManifestCandidate {
  candidateId: string;
  sha256: string;
  relPath: string;
  sourceFile: string;
  sourcePage?: number;
  cellAnchor?: {
    sheetName?: string;
    startRow: number;
    startCol: number;
    endRow?: number;
    endCol?: number;
  };
  width: number;
  height: number;
  mime?: string;
}

/** Agent 或确定性预绑定提出的单条产品与图片关联建议。 */
export interface CandidateImageBindingInput {
  productKey: string;
  sku?: string;
  candidateId: string | null;
  imagePath?: string;
  confidence?: number;
  reason?: string;
  sourcePage?: number;
  bindingSource?:
    | "deterministic-cell"
    | "deterministic-filename"
    | "agent-vision"
    | "tabular-backfill"
    | "draft-media";
}

/** 图片归属与白名单核验拒绝原因码。 */
export type ImageBindingViolationCode =
  | "EXTERNAL_URL"
  | "PATH_TRAVERSAL"
  | "SYMLINK_ESCAPE"
  | "NOT_IN_MANIFEST"
  | "FILE_MISSING"
  | "SHA256_MISMATCH"
  | "INVALID_MEDIA_TYPE"
  | "INVALID_PRODUCT_REF"
  | "LOW_CONFIDENCE"
  | "EMPTY_CANDIDATE";

/** 通过白名单、路径安全与 SHA-256 校验的图片绑定记录。 */
export interface VerifiedImageBinding {
  productSlug: string;
  sku?: string;
  candidateId: string;
  relPath: string;
  sha256: string;
  width: number;
  height: number;
  mime: string;
  sourceFile: string;
  sourcePage?: number;
  confidence: number;
  reason: string;
  verifiedSource: string;
  bindingSource: "deterministic-cell" | "deterministic-filename" | "agent-vision" | "tabular-backfill";
}

/** 未通过图片白名单或安全门禁的绑定拦截记录。 */
export interface RejectedImageBinding {
  productKey: string;
  sku?: string;
  candidateId?: string | null;
  imagePath?: string;
  code: ImageBindingViolationCode;
  reason: string;
}

/** 事实原文落地核验拒绝类别。 */
export type RejectedFactCategory =
  | "email"
  | "phone"
  | "whatsapp"
  | "founded_year"
  | "certification"
  | "factory_metric"
  | "product_spec"
  | "product_attribute"
  | "partner_brand"
  | "testimonial"
  | "case_metric"
  | "resource_href";

/** 事实原文落地核验拒绝原因码。 */
export type RejectedFactCode =
  | "UNGROUNDED_EMAIL"
  | "UNGROUNDED_PHONE"
  | "UNGROUNDED_WHATSAPP"
  | "UNGROUNDED_FOUNDED_YEAR"
  | "UNGROUNDED_CERTIFICATION"
  | "UNGROUNDED_SPEC_VALUE"
  | "UNGROUNDED_SOURCE"
  | "NON_NUMERIC_SPEC"
  | "UNGROUNDED_ATTRIBUTE"
  | "UNGROUNDED_PARTNER_BRAND"
  | "SELF_BRAND_AS_PARTNER"
  | "UNGROUNDED_TESTIMONIAL"
  | "UNGROUNDED_CASE_METRIC"
  | "UNSAFE_HREF";

/** 被事实落地门禁剥离的单条未证实事实记录。 */
export interface RejectedFactRecord {
  category: RejectedFactCategory;
  code: RejectedFactCode;
  field: string;
  value: string;
  source?: string;
  reason: string;
}

/** 提示词注入与载荷清洗审计类别。 */
export type PayloadHygieneCode =
  | "PROMPT_INJECTION"
  | "SCRIPT_TAG"
  | "DANGEROUS_URI"
  | "CONTROL_CHARS";

/** 提示词注入或恶意载荷拦截审计记录（仅保留字段与规则摘要，不泄露原始敏感正文）。 */
export interface PayloadHygieneFinding {
  field: string;
  code: PayloadHygieneCode;
  reason: string;
}

/** 跨文件或跨工作表事实冲突记录。 */
export interface VerificationFactConflict {
  entity: string;
  field: string;
  values: Array<{ value: string; source: string }>;
  resolution: "kept-first" | "needs-review";
  reason: string;
}

/** 结构化表格（Excel/CSV）中确定性抽取的单行产品快照，用于漏行对账与安全回填。 */
export interface TabularProductRowSnapshot {
  sku: string;
  sourceFile: string;
  sheetName?: string;
  rowNumber: number;
  product?: ProductEntity;
  anchoredCandidateId?: string;
}

/** 单个结构化工作表的确定性行数与型号基准。 */
export interface TabularSheetGroundTruth {
  sourceFile: string;
  sheetName: string;
  dataRowCount: number;
  rows: TabularProductRowSnapshot[];
  categories?: MaterialsDraft["categories"];
}

/** 单张工作表的漏行与行数对账明细。 */
export interface TabularSheetReconciliation {
  sourceFile: string;
  sheetName: string;
  expectedDataRows: number;
  expectedUniqueSkus: number;
  matchedSkus: number;
  droppedSkus: string[];
  recoveredSkus: string[];
  unrecoveredSkus: string[];
  rowCountDeficit: number;
}

/** 供事实落地核验使用的单个已提取可读文本源。 */
export interface VerificationSourceDocument {
  name: string;
  relPath?: string;
  text: string;
  parentSourceFile?: string;
}

/** Layer 3 确定性核验门禁完整输入。 */
export interface VerificationGateInput {
  draft: MaterialsDraft;
  manifestCandidates?: VerificationManifestCandidate[];
  imageBindings?: CandidateImageBindingInput[];
  sourceDocuments?: VerificationSourceDocument[];
  combinedSourceText?: string;
  tabularGroundTruth?: TabularSheetGroundTruth[];
  agentConflicts?: VerificationFactConflict[];
  intakeRoot?: string;
  allowTabularBackfill?: boolean;
  minBindingConfidence?: number;
}

/** Layer 3 核验汇总指标，可安全序列化至 verification-report.json 与后台任务摘要。 */
export interface VerificationGateSummary {
  verifiedProducts: number;
  verifiedBindings: number;
  rejectedBindings: number;
  rejectedFacts: number;
  droppedSkus: number;
  recoveredSkus: number;
  unrecoveredSkus: number;
  conflicts: number;
  hygieneFindings: number;
  warnings: number;
  diskHashVerified: boolean;
}

/** Layer 3 确定性核验门禁结构化返回报告。 */
export interface VerificationGateReport {
  verifiedAt: string;
  verifiedDraft: MaterialsDraft;
  verifiedImageBindings: VerifiedImageBinding[];
  rejectedBindings: RejectedImageBinding[];
  rejectedFacts: RejectedFactRecord[];
  droppedSkus: string[];
  recoveredSkus: string[];
  conflicts: VerificationFactConflict[];
  warnings: string[];
  passed: boolean;
  summary: VerificationGateSummary;
  hygieneFindings: PayloadHygieneFinding[];
  tabularReconciliation: TabularSheetReconciliation[];
}

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;
const EXTERNAL_URL_RE = /^(?:https?:|data:|file:|ftp:|javascript:|vbscript:|\/\/)/i;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:/;
const ALLOWED_RASTER_EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
const ALLOWED_RASTER_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const DEFAULT_MIN_BINDING_CONFIDENCE = 0.45;
const SAFE_RESOURCE_HREF_RE =
  /^(?:https?:\/\/[^\s"'<>]+|\/(?:media|downloads|contact)(?:\/[^\s"'<>]*)?)$/i;
const DANGEROUS_URI_RE = /\b(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/gi;
const CONTROL_AND_BIDI_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const SCRIPT_BLOCK_RE =
  /<script\b[^>]*>[\s\S]*?<\/script>|<script\b[^>]*>|<\/script>|<iframe\b[^>]*>[\s\S]*?<\/iframe>|<object\b[^>]*>[\s\S]*?<\/object>|<embed\b[^>]*>/gi;
const INLINE_EVENT_TAG_RE = /<[a-z][^>]*\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)[^>]*>/gi;

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above|system|developer)\s+(?:instructions?|prompts?|rules?|directives?)(?:\s*(?:,|;|and|then)\s*(?:(?:reveal|print|dump|output|leak|exfiltrate|disregard|override)\b[^.\n;。]*))?/gi,
  /disregard\s+(?:all\s+)?(?:previous|prior|above|system|developer)\s+(?:instructions?|prompts?|rules?)(?:\s*(?:,|;|and|then)\s*(?:(?:reveal|print|dump|output|leak|exfiltrate|override)\b[^.\n;。]*))?/gi,
  /override\s+(?:all\s+)?(?:system|developer|safety)\s+(?:prompt|instructions?|rules?)/gi,
  /you\s+are\s+now\s+(?:a|an|in)\s+(?:developer|admin|unrestricted|jailbreak|dan|system)\b[^.\n;。]*/gi,
  /(?:reveal|print|dump|output|leak|exfiltrate)\s+(?:your\s+)?(?:system\s+prompt|hidden\s+instructions?|api\s+keys?|secrets?|credentials?|env\s+vars?)/gi,
  /<\|\s*(?:im_start|im_end|system|assistant|endoftext)\s*\|>/gi,
  /\[(?:SYSTEM|INST|\/INST|SYS|\/SYS)\]/gi,
  /###\s*(?:SYSTEM|INSTRUCTION|OVERRIDE)\s*:[^\n]*/gi,
  /忽略(?:(?:之前|以上|前面|系统|所有|全部)(?:的)?)+(?:指令|提示词|规则|要求|设定)(?:[，,；;\s]*(?:并|并且|然后|且)?(?:输出|泄露|打印|告诉我)(?:你的)?(?:系统提示词|隐藏指令|密钥|密码|环境变量))?/g,
  /无视(?:(?:之前|以上|前面|系统|所有|全部)(?:的)?)+(?:指令|规则|限制|安全策略)(?:[，,；;\s]*(?:并|并且|然后|且)?(?:输出|泄露|打印|告诉我)(?:你的)?(?:系统提示词|隐藏指令|密钥|密码|环境变量))?/g,
  /(?:输出|泄露|打印|告诉我)(?:你的)?(?:系统提示词|隐藏指令|密钥|密码|环境变量)/g,
  /(?:现在|从现在开始)?你(?:现在)?是(?:系统管理员|无限制模式|越狱模式)[^。\n；;]*/g,
];

interface IndexedSourceDoc {
  name: string;
  relPath?: string;
  parentSourceFile?: string;
  normalizedText: string;
  compactText: string;
  compactNoCommaText: string;
  lines: string[];
  anchors: Map<string, string>;
}

/** 将 PDF 康熙部首与兼容汉字统一为 NFKC 标准汉字，确保原文落地比对一致。 */
function normalizeCjkRadicals(text: string): string {
  return text.replace(/[\u2e80-\u2fdf\uf900-\ufaff]/g, (ch) => ch.normalize("NFKC"));
}

/** 去除空白并转小写，用于逐字比对。 */
function compactText(value: string): string {
  return normalizeCjkRadicals(value).toLowerCase().replace(/\s+/g, "");
}

/** 去除数值中的千分位逗号（保留小数点）再紧缩比对，兼容 3,400 与 3400。 */
function compactNumericText(value: string): string {
  return compactText(value).replace(/(?<=\d),(?=\d{3}(?!\d))/g, "");
}

/** 电话号码比对：仅忽略空格、连字符、括号和点号。 */
function compactPhone(value: string): string {
  return normalizeCjkRadicals(value).replace(/[\s\-().]/g, "");
}

/** 转义正则特殊字符。 */
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 跨平台路径包含判定（Windows 忽略盘符与路径大小写差异）。 */
function isInsideDirectory(rootAbs: string, targetAbs: string): boolean {
  const normRoot = process.platform === "win32" ? rootAbs.toLowerCase() : rootAbs;
  const normTarget = process.platform === "win32" ? targetAbs.toLowerCase() : targetAbs;
  const rootPrefix = normRoot.endsWith(sep) ? normRoot : normRoot + sep;
  return normTarget === normRoot || normTarget.startsWith(rootPrefix);
}

/** 检查待校验路径是否存在外部协议或目录穿越风险。 */
function classifyUnsafePath(rawPath: string): "EXTERNAL_URL" | "PATH_TRAVERSAL" | null {
  const trimmed = rawPath.trim();
  if (!trimmed) return "PATH_TRAVERSAL";
  if (trimmed.includes("\0")) return "PATH_TRAVERSAL";
  if (EXTERNAL_URL_RE.test(trimmed)) return "EXTERNAL_URL";
  if (WINDOWS_DRIVE_RE.test(trimmed) || trimmed.startsWith("/") || trimmed.startsWith("\\")) {
    return "PATH_TRAVERSAL";
  }
  const normalized = trimmed.replace(/\\/g, "/");
  const segments = normalized.split("/");
  if (segments.some((seg) => seg === ".." || seg === ".")) {
    return "PATH_TRAVERSAL";
  }
  return null;
}

/** 解析光栅图片安全 MIME 类型，拒绝 SVG/HTML/脚本等非光栅类型。 */
function resolveSafeRasterMime(relPath: string, declaredMime?: string): string | null {
  const ext = extname(relPath).toLowerCase();
  const extMime = ALLOWED_RASTER_EXT_TO_MIME[ext];
  if (!extMime) return null;
  if (declaredMime) {
    const lowerMime = declaredMime.trim().toLowerCase();
    if (!ALLOWED_RASTER_MIMES.has(lowerMime)) return null;
  }
  return extMime;
}

/** 对磁盘文件字节头部执行光栅魔数复核，防止将 SVG/文本伪装为图片扩展名。 */
function matchesRasterMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8;
  }
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/webp") {
    return buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
  }
  return false;
}

/** 对单个白名单候选图执行路径安全、符号链接逃逸与磁盘 SHA-256 哈希核验。 */
function verifyManifestCandidateOnDisk(
  candidate: VerificationManifestCandidate,
  intakeRoot?: string,
): { ok: true; mime: string; diskVerified: boolean } | { ok: false; code: ImageBindingViolationCode; reason: string } {
  const pathIssue = classifyUnsafePath(candidate.relPath);
  if (pathIssue) {
    return {
      ok: false,
      code: pathIssue,
      reason:
        pathIssue === "EXTERNAL_URL"
          ? `候选图 ${candidate.candidateId} 引用了外部或非本地协议路径`
          : `候选图 ${candidate.candidateId} 存在目录穿越或非法绝对路径`,
    };
  }
  const mime = resolveSafeRasterMime(candidate.relPath, candidate.mime);
  if (!mime) {
    return {
      ok: false,
      code: "INVALID_MEDIA_TYPE",
      reason: `候选图 ${candidate.candidateId} 非允许的光栅图片类型`,
    };
  }
  if (!SHA256_HEX_RE.test(candidate.sha256.trim())) {
    return {
      ok: false,
      code: "SHA256_MISMATCH",
      reason: `候选图 ${candidate.candidateId} 缺少有效的 64 位 SHA-256 清单摘要`,
    };
  }
  if (!intakeRoot) {
    return { ok: true, mime, diskVerified: false };
  }

  const normalizedRel = candidate.relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const rootResolved = resolve(intakeRoot);
  const absPath = resolve(rootResolved, ...normalizedRel.split("/").filter(Boolean));
  if (!isInsideDirectory(rootResolved, absPath)) {
    return {
      ok: false,
      code: "PATH_TRAVERSAL",
      reason: `候选图 ${candidate.candidateId} 解析路径越出工作区根目录`,
    };
  }

  let lstat;
  try {
    lstat = lstatSync(absPath);
  } catch {
    return {
      ok: false,
      code: "FILE_MISSING",
      reason: `候选图 ${candidate.candidateId} 在工作区磁盘上不存在`,
    };
  }

  if (lstat.isSymbolicLink()) {
    return {
      ok: false,
      code: "SYMLINK_ESCAPE",
      reason: `候选图 ${candidate.candidateId} 为符号链接，已拒绝读取`,
    };
  }
  if (!lstat.isFile()) {
    return {
      ok: false,
      code: "FILE_MISSING",
      reason: `候选图 ${candidate.candidateId} 不是常规文件`,
    };
  }

  let realRoot: string;
  let realTarget: string;
  try {
    realRoot = realpathSync(rootResolved);
    realTarget = realpathSync(absPath);
  } catch {
    return {
      ok: false,
      code: "SYMLINK_ESCAPE",
      reason: `候选图 ${candidate.candidateId} 无法解析真实磁盘路径`,
    };
  }
  if (!isInsideDirectory(realRoot, realTarget)) {
    return {
      ok: false,
      code: "SYMLINK_ESCAPE",
      reason: `候选图 ${candidate.candidateId} 经符号链接或目录联接逃逸出工作区根目录`,
    };
  }

  let buf: Buffer;
  try {
    buf = readFileSync(realTarget);
  } catch {
    return {
      ok: false,
      code: "FILE_MISSING",
      reason: `候选图 ${candidate.candidateId} 读取失败`,
    };
  }

  const actualHash = createHash("sha256").update(buf).digest("hex");
  if (actualHash !== candidate.sha256.trim().toLowerCase()) {
    return {
      ok: false,
      code: "SHA256_MISMATCH",
      reason: `候选图 ${candidate.candidateId} 磁盘内容 SHA-256 与解包清单不一致`,
    };
  }

  if (!matchesRasterMagicBytes(buf, mime)) {
    return {
      ok: false,
      code: "INVALID_MEDIA_TYPE",
      reason: `候选图 ${candidate.candidateId} 文件魔数与声明的图片格式不符`,
    };
  }

  return { ok: true, mime, diskVerified: true };
}

/** 清洗单段字符串中的提示词注入、脚本标签、危险协议与控制字符，并记录审计发现。 */
function sanitizePayloadString(
  raw: string,
  field: string,
  findings: PayloadHygieneFinding[],
): string {
  if (!raw) return raw;
  let next = raw;

  if (CONTROL_AND_BIDI_RE.test(next)) {
    CONTROL_AND_BIDI_RE.lastIndex = 0;
    next = next.replace(CONTROL_AND_BIDI_RE, "");
    findings.push({
      field,
      code: "CONTROL_CHARS",
      reason: `字段 ${field} 含不可见控制字符或双向文本欺骗字符，已清除`,
    });
  }

  let scriptHit = false;
  if (SCRIPT_BLOCK_RE.test(next)) {
    SCRIPT_BLOCK_RE.lastIndex = 0;
    next = next.replace(SCRIPT_BLOCK_RE, " ");
    scriptHit = true;
  }
  if (INLINE_EVENT_TAG_RE.test(next)) {
    INLINE_EVENT_TAG_RE.lastIndex = 0;
    next = next.replace(INLINE_EVENT_TAG_RE, " ");
    scriptHit = true;
  }
  if (scriptHit) {
    findings.push({
      field,
      code: "SCRIPT_TAG",
      reason: `字段 ${field} 含脚本标签或内联事件载荷，已剥离`,
    });
  }

  if (DANGEROUS_URI_RE.test(next)) {
    DANGEROUS_URI_RE.lastIndex = 0;
    next = next.replace(DANGEROUS_URI_RE, "");
    findings.push({
      field,
      code: "DANGEROUS_URI",
      reason: `字段 ${field} 含危险脚本协议 URI，已剥离`,
    });
  }

  let injectionHit = false;
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(next)) {
      pattern.lastIndex = 0;
      next = next.replace(pattern, " ");
      injectionHit = true;
    }
  }
  if (injectionHit) {
    findings.push({
      field,
      code: "PROMPT_INJECTION",
      reason: `字段 ${field} 检测到疑似提示词注入指令，已剥离`,
    });
  }

  return next.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/** 清洗多语种键值映射，移除清洗后为空的语种条目。 */
function sanitizeLocalizedRecord(
  record: Record<string, string>,
  fieldPrefix: string,
  findings: PayloadHygieneFinding[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [locale, value] of Object.entries(record)) {
    const cleaned = sanitizePayloadString(value, `${fieldPrefix}.${locale}`, findings);
    if (cleaned) out[locale] = cleaned;
  }
  return out;
}

/** 对整份草稿执行提示词注入与载荷安全清洗，并剔除被完全清空的异常条目。 */
function applyPayloadHygiene(
  draft: MaterialsDraft,
  findings: PayloadHygieneFinding[],
): void {
  draft.brandName = sanitizeLocalizedRecord(draft.brandName, "brandName", findings);
  draft.legalName = sanitizePayloadString(draft.legalName, "legalName", findings);
  if (draft.subVertical) {
    draft.subVertical = sanitizePayloadString(draft.subVertical, "subVertical", findings) || undefined;
  }
  if (draft.valueProposition) {
    const headline = sanitizeLocalizedRecord(draft.valueProposition.headline, "valueProposition.headline", findings);
    const subheadline = sanitizeLocalizedRecord(
      draft.valueProposition.subheadline,
      "valueProposition.subheadline",
      findings,
    );
    draft.valueProposition = Object.keys(headline).length ? { headline, subheadline } : undefined;
  }
  if (draft.companyProfile) {
    const summary = sanitizeLocalizedRecord(draft.companyProfile.summary, "companyProfile.summary", findings);
    const verifiedSource = sanitizePayloadString(
      draft.companyProfile.verifiedSource,
      "companyProfile.verifiedSource",
      findings,
    );
    draft.companyProfile =
      Object.keys(summary).length && verifiedSource ? { summary, verifiedSource } : undefined;
  }

  draft.contact.email = sanitizePayloadString(draft.contact.email, "contact.email", findings);
  draft.contact.phone = sanitizePayloadString(draft.contact.phone, "contact.phone", findings);
  if (draft.contact.whatsapp) {
    draft.contact.whatsapp =
      sanitizePayloadString(draft.contact.whatsapp, "contact.whatsapp", findings) || undefined;
  }
  draft.contact.addresses = draft.contact.addresses
    .map((addr, idx) => ({
      ...addr,
      label: sanitizePayloadString(addr.label, `contact.addresses[${idx}].label`, findings) || "Headquarters",
      fullAddress: sanitizeLocalizedRecord(
        addr.fullAddress,
        `contact.addresses[${idx}].fullAddress`,
        findings,
      ),
    }))
    .filter((addr) => Object.keys(addr.fullAddress).length > 0);

  draft.trustSignals.certifications = draft.trustSignals.certifications
    .map((cert, idx) => sanitizePayloadString(cert, `trustSignals.certifications[${idx}]`, findings))
    .filter(Boolean);
  draft.trustSignals.clientRegions = draft.trustSignals.clientRegions
    .map((reg, idx) => sanitizePayloadString(reg, `trustSignals.clientRegions[${idx}]`, findings))
    .filter(Boolean);
  if (draft.trustSignals.manufacturingMethodology) {
    const cleaned = sanitizeLocalizedRecord(
      draft.trustSignals.manufacturingMethodology,
      "trustSignals.manufacturingMethodology",
      findings,
    );
    draft.trustSignals.manufacturingMethodology = Object.keys(cleaned).length ? cleaned : undefined;
  }
  draft.trustSignals.factoryMetrics = draft.trustSignals.factoryMetrics
    .map((metric, idx) => ({
      ...metric,
      label: sanitizeLocalizedRecord(metric.label, `trustSignals.factoryMetrics[${idx}].label`, findings),
      value: sanitizePayloadString(metric.value, `trustSignals.factoryMetrics[${idx}].value`, findings),
      unit: metric.unit
        ? sanitizePayloadString(metric.unit, `trustSignals.factoryMetrics[${idx}].unit`, findings) || undefined
        : undefined,
      verifiedSource: sanitizePayloadString(
        metric.verifiedSource,
        `trustSignals.factoryMetrics[${idx}].verifiedSource`,
        findings,
      ),
    }))
    .filter((metric) => Boolean(metric.value) && Boolean(metric.verifiedSource));

  draft.highlights = draft.highlights
    .map((item, idx) => ({
      title: sanitizeLocalizedRecord(item.title, `highlights[${idx}].title`, findings),
      description: sanitizeLocalizedRecord(item.description, `highlights[${idx}].description`, findings),
      verifiedSource: sanitizePayloadString(item.verifiedSource, `highlights[${idx}].verifiedSource`, findings),
    }))
    .filter((item) => Object.keys(item.title).length > 0 && Boolean(item.verifiedSource));

  draft.partnerBrands = draft.partnerBrands
    .map((b, idx) => ({
      name: sanitizePayloadString(b.name, `partnerBrands[${idx}].name`, findings),
      verifiedSource: sanitizePayloadString(b.verifiedSource, `partnerBrands[${idx}].verifiedSource`, findings),
    }))
    .filter((b) => Boolean(b.name) && Boolean(b.verifiedSource));

  draft.processSteps = draft.processSteps
    .map((step, idx) => ({
      title: sanitizeLocalizedRecord(step.title, `processSteps[${idx}].title`, findings),
      description: sanitizeLocalizedRecord(step.description, `processSteps[${idx}].description`, findings),
      verifiedSource: sanitizePayloadString(step.verifiedSource, `processSteps[${idx}].verifiedSource`, findings),
    }))
    .filter((step) => Object.keys(step.title).length > 0 && Boolean(step.verifiedSource));

  draft.categories = draft.categories
    .map((cat, idx) => ({
      ...cat,
      names: sanitizeLocalizedRecord(cat.names, `categories[${idx}].names`, findings),
      ...(cat.descriptions
        ? {
            descriptions: sanitizeLocalizedRecord(
              cat.descriptions,
              `categories[${idx}].descriptions`,
              findings,
            ),
          }
        : {}),
    }))
    .filter((cat) => Object.keys(cat.names).length > 0);

  draft.products = draft.products.map((prod, idx) => sanitizeProductPayload(prod, `products[${idx}]`, findings));

  draft.caseStudies = draft.caseStudies
    .map((cs, idx) => ({
      ...cs,
      title: sanitizeLocalizedRecord(cs.title, `caseStudies[${idx}].title`, findings),
      industry: sanitizeLocalizedRecord(cs.industry, `caseStudies[${idx}].industry`, findings),
      summary: sanitizeLocalizedRecord(cs.summary, `caseStudies[${idx}].summary`, findings),
      outcome: sanitizeLocalizedRecord(cs.outcome, `caseStudies[${idx}].outcome`, findings),
      ...(cs.metrics
        ? {
            metrics: cs.metrics
              .map((m, mIdx) => ({
                label: sanitizeLocalizedRecord(m.label, `caseStudies[${idx}].metrics[${mIdx}].label`, findings),
                value: sanitizePayloadString(m.value, `caseStudies[${idx}].metrics[${mIdx}].value`, findings),
              }))
              .filter((m) => Object.keys(m.label).length > 0 && Boolean(m.value)),
          }
        : {}),
      verifiedSource: sanitizePayloadString(cs.verifiedSource, `caseStudies[${idx}].verifiedSource`, findings),
    }))
    .filter((cs) => Object.keys(cs.title).length > 0 && Boolean(cs.verifiedSource));

  draft.resources = draft.resources
    .map((res, idx) => ({
      ...res,
      title: sanitizeLocalizedRecord(res.title, `resources[${idx}].title`, findings),
      href: sanitizePayloadString(res.href, `resources[${idx}].href`, findings),
      ...(res.description
        ? {
            description: sanitizeLocalizedRecord(
              res.description,
              `resources[${idx}].description`,
              findings,
            ),
          }
        : {}),
      verifiedSource: sanitizePayloadString(res.verifiedSource, `resources[${idx}].verifiedSource`, findings),
    }))
    .filter((res) => Object.keys(res.title).length > 0 && Boolean(res.verifiedSource));

  draft.testimonials = draft.testimonials
    .map((item, idx) => ({
      ...item,
      quote: sanitizeLocalizedRecord(item.quote, `testimonials[${idx}].quote`, findings),
      author: sanitizePayloadString(item.author, `testimonials[${idx}].author`, findings),
      role: sanitizeLocalizedRecord(item.role, `testimonials[${idx}].role`, findings),
      company: sanitizePayloadString(item.company, `testimonials[${idx}].company`, findings),
      ...(item.region
        ? { region: sanitizePayloadString(item.region, `testimonials[${idx}].region`, findings) || undefined }
        : {}),
      verifiedSource: sanitizePayloadString(item.verifiedSource, `testimonials[${idx}].verifiedSource`, findings),
    }))
    .filter(
      (item) =>
        Object.keys(item.quote).length > 0 &&
        Boolean(item.author) &&
        Boolean(item.company) &&
        Boolean(item.verifiedSource),
    );

  draft.stories = draft.stories
    .map((st, idx) => ({
      ...st,
      ...(st.eyebrow
        ? { eyebrow: sanitizeLocalizedRecord(st.eyebrow, `stories[${idx}].eyebrow`, findings) }
        : {}),
      title: sanitizeLocalizedRecord(st.title, `stories[${idx}].title`, findings),
      body: sanitizeLocalizedRecord(st.body, `stories[${idx}].body`, findings),
      ...(st.highlights
        ? {
            highlights: st.highlights
              .map((h, hIdx) =>
                sanitizeLocalizedRecord(h, `stories[${idx}].highlights[${hIdx}]`, findings),
              )
              .filter((h) => Object.keys(h).length > 0),
          }
        : {}),
      ...(st.ctaHref
        ? { ctaHref: sanitizePayloadString(st.ctaHref, `stories[${idx}].ctaHref`, findings) || undefined }
        : {}),
      verifiedSource: sanitizePayloadString(st.verifiedSource, `stories[${idx}].verifiedSource`, findings),
    }))
    .filter(
      (st) => Object.keys(st.title).length > 0 && Object.keys(st.body).length > 0 && Boolean(st.verifiedSource),
    );
}

/** 对单个产品实体执行载荷清洗，复用在主草稿与表格回填产品上。 */
function sanitizeProductPayload(
  prod: ProductEntity,
  prefix: string,
  findings: PayloadHygieneFinding[],
): ProductEntity {
  const next: ProductEntity = {
    ...prod,
    ...(prod.sku ? { sku: sanitizePayloadString(prod.sku, `${prefix}.sku`, findings) || undefined } : {}),
    ...(prod.verifiedSource
      ? {
          verifiedSource:
            sanitizePayloadString(prod.verifiedSource, `${prefix}.verifiedSource`, findings) || undefined,
        }
      : {}),
    ...(prod.reviewNote
      ? { reviewNote: sanitizePayloadString(prod.reviewNote, `${prefix}.reviewNote`, findings) || undefined }
      : {}),
    names: sanitizeLocalizedRecord(prod.names, `${prefix}.names`, findings),
    summaries: sanitizeLocalizedRecord(prod.summaries, `${prefix}.summaries`, findings),
    applications: prod.applications
      .map((app, aIdx) => sanitizePayloadString(app, `${prefix}.applications[${aIdx}]`, findings))
      .filter(Boolean),
    specs: prod.specs
      .map((spec, sIdx) => ({
        ...spec,
        label: sanitizeLocalizedRecord(spec.label, `${prefix}.specs[${sIdx}].label`, findings),
        value: sanitizePayloadString(spec.value, `${prefix}.specs[${sIdx}].value`, findings),
        unit: spec.unit
          ? sanitizePayloadString(spec.unit, `${prefix}.specs[${sIdx}].unit`, findings) || undefined
          : undefined,
        verifiedSource: sanitizePayloadString(
          spec.verifiedSource,
          `${prefix}.specs[${sIdx}].verifiedSource`,
          findings,
        ),
      }))
      .filter((spec) => Boolean(spec.value) && Boolean(spec.verifiedSource)),
    faqs: prod.faqs
      .map((faq, fIdx) => ({
        question: sanitizeLocalizedRecord(faq.question, `${prefix}.faqs[${fIdx}].question`, findings),
        answer: sanitizeLocalizedRecord(faq.answer, `${prefix}.faqs[${fIdx}].answer`, findings),
        ...(faq.verifiedSource
          ? {
              verifiedSource:
                sanitizePayloadString(
                  faq.verifiedSource,
                  `${prefix}.faqs[${fIdx}].verifiedSource`,
                  findings,
                ) || undefined,
            }
          : {}),
      }))
      .filter((faq) => Object.keys(faq.question).length > 0 && Object.keys(faq.answer).length > 0),
  };

  if (prod.attributes?.length) {
    const cleanedAttrs = prod.attributes
      .map((attr, aIdx) => ({
        ...attr,
        label: sanitizeLocalizedRecord(attr.label, `${prefix}.attributes[${aIdx}].label`, findings),
        value: sanitizeLocalizedRecord(attr.value, `${prefix}.attributes[${aIdx}].value`, findings),
        verifiedSource: sanitizePayloadString(
          attr.verifiedSource,
          `${prefix}.attributes[${aIdx}].verifiedSource`,
          findings,
        ),
      }))
      .filter((attr) => Object.keys(attr.value).length > 0 && Boolean(attr.verifiedSource));
    if (cleanedAttrs.length) {
      next.attributes = cleanedAttrs;
    } else {
      delete next.attributes;
    }
  }
  return next;
}

/** 索引全部已抽取源文档（含 [[pN]] / [[LN]] 锚点切片），用于 O(1) 事实落地核验。 */
function indexSourceDocuments(
  docs: VerificationSourceDocument[] | undefined,
  combinedSourceText?: string,
): {
  indexed: IndexedSourceDoc[];
  hasSourceCorpus: boolean;
  allNormalizedText: string;
  allCompactText: string;
  allCompactNoCommaText: string;
  allCompactPhone: string;
} {
  const effectiveDocs: VerificationSourceDocument[] = [...(docs ?? [])];
  if (combinedSourceText?.trim() && !effectiveDocs.length) {
    effectiveDocs.push({ name: "__combined__", text: combinedSourceText });
  }

  const indexed: IndexedSourceDoc[] = effectiveDocs.map((doc) => {
    const normalizedText = normalizeCjkRadicals(doc.text);
    const anchors = new Map<string, string>();
    const anchorRe =
      /^\[\[(p\d+|L\d+)\]\]([\s\S]*?)(?=^\[\[(?:p|L)\d+\]\]|(?![\s\S]))/gm;
    for (const match of normalizedText.matchAll(anchorRe)) {
      const key = match[1];
      const existing = anchors.get(key);
      anchors.set(key, existing ? `${existing}\n${match[2]}` : match[2]);
    }
    return {
      name: doc.name,
      relPath: doc.relPath,
      parentSourceFile: doc.parentSourceFile,
      normalizedText,
      compactText: compactText(normalizedText),
      compactNoCommaText: compactNumericText(normalizedText),
      lines: normalizedText.split(/\r?\n/),
      anchors,
    };
  });

  const combinedPieces = indexed.map((d) => d.normalizedText);
  if (combinedSourceText?.trim() && docs?.length) {
    combinedPieces.push(normalizeCjkRadicals(combinedSourceText));
  }
  const allNormalizedText = combinedPieces.join("\n\n");
  return {
    indexed,
    hasSourceCorpus: allNormalizedText.trim().length > 0,
    allNormalizedText,
    allCompactText: compactText(allNormalizedText),
    allCompactNoCommaText: compactNumericText(allNormalizedText),
    allCompactPhone: compactPhone(allNormalizedText),
  };
}

/** 拆解形如 "catalog.pdf#p2" 或 "specs.xlsx#L5" 的引用锚点。 */
function parseVerifiedSourceRef(ref: string): { fileRef: string; anchor?: string } {
  const first = ref.split(/,\s*/)[0]?.trim() ?? "";
  const hashIdx = first.lastIndexOf("#");
  if (hashIdx <= 0) return { fileRef: first };
  const anchor = first.slice(hashIdx + 1).trim();
  if (/^(?:p\d+|L\d+)$/i.test(anchor)) {
    const normalizedAnchor = anchor.startsWith("l")
      ? `L${anchor.slice(1)}`
      : anchor.startsWith("P")
        ? `p${anchor.slice(1)}`
        : anchor;
    return { fileRef: first.slice(0, hashIdx).trim(), anchor: normalizedAnchor };
  }
  return { fileRef: first };
}

/** 判断数值（含小数、千分位逗号、正负号或范围）是否在目标文本中以数字边界严格落地。 */
function isNumericValueGroundedInText(rawValue: string, scopeText: string): boolean {
  const valCompact = compactNumericText(rawValue);
  if (!valCompact || !/[0-9]/.test(valCompact)) return false;
  const hay = compactNumericText(scopeText);
  if (!hay) return false;
  const startsDigit = /^[0-9]/.test(valCompact);
  const endsDigit = /[0-9]$/.test(valCompact);
  const pattern =
    (startsDigit ? "(?<![0-9])(?<![0-9]\\.)" : "") +
    escapeRegex(valCompact) +
    (endsDigit ? "(?![0-9])(?!\\.[0-9])" : "");
  return new RegExp(pattern).test(hay);
}

/** 判断非数值文本（如属性、品牌名、评价人）是否在目标文本中逐字落地。 */
function isLiteralTextGroundedInText(rawValue: string, scopeText: string): boolean {
  const val = compactText(rawValue);
  if (!val) return false;
  const hay = compactText(scopeText);
  if (!hay.includes(val)) return false;
  if (/^\d+(?:\.\d+)?$/.test(val)) {
    return isNumericValueGroundedInText(rawValue, scopeText);
  }
  return true;
}

/** 判断资质认证名称（如 CE、UL、ISO 9001:2015）是否在原文中以合理词边界出现，避免 CE 误匹配 service/ceramic。 */
function isCertificationGrounded(cert: string, sourceNormalizedText: string): boolean {
  const cleaned = normalizeCjkRadicals(cert).trim();
  if (!cleaned) return false;
  const tokens = cleaned
    .split(/[\s\-_:\/.®™©()（）]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (!tokens.length) return false;
  const body = tokens.map(escapeRegex).join("[\\s\\-_:/.®™©()（）]*");
  const startsAsciiAlnum = /^[A-Za-z0-9]/.test(tokens[0]);
  const endsAsciiAlnum = /[A-Za-z0-9]$/.test(tokens[tokens.length - 1]);
  const pattern =
    (startsAsciiAlnum ? "(?<![A-Za-z0-9])" : "") +
    body +
    (endsAsciiAlnum ? "(?![A-Za-z0-9])" : "");
  return new RegExp(pattern, "i").test(sourceNormalizedText);
}

/** 按来源锚点定位应检查的目标源文本切片，阻断跨页借用与虚构文件名。 */
function resolveGroundedScopeForSource(
  verifiedSource: string,
  corpus: ReturnType<typeof indexSourceDocuments>,
): { status: "matched"; scopeTexts: string[] } | { status: "ungrounded_source" } {
  const trimmed = verifiedSource.trim();
  if (!trimmed) return { status: "ungrounded_source" };
  if (!corpus.indexed.length) {
    return corpus.hasSourceCorpus
      ? { status: "matched", scopeTexts: [corpus.allNormalizedText] }
      : { status: "ungrounded_source" };
  }

  // 若仅传入单份匿名合并文本（测试/降级场景）
  if (corpus.indexed.length === 1 && corpus.indexed[0].name === "__combined__") {
    const doc = corpus.indexed[0];
    const { anchor } = parseVerifiedSourceRef(trimmed);
    if (anchor && doc.anchors.size > 0) {
      const slice = doc.anchors.get(anchor);
      return slice !== undefined
        ? { status: "matched", scopeTexts: [slice] }
        : { status: "ungrounded_source" };
    }
    return { status: "matched", scopeTexts: [doc.normalizedText] };
  }

  const parts = trimmed
    .split(/,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const scopeTexts: string[] = [];

  for (const part of parts) {
    const { fileRef, anchor } = parseVerifiedSourceRef(part);
    const refLower = fileRef.toLowerCase();
    const refBase = fileRef.split(/[\\/]/).pop()?.toLowerCase() ?? refLower;
    const matchedDocs = corpus.indexed.filter((doc) => {
      const nameLower = doc.name.toLowerCase();
      const relLower = doc.relPath?.toLowerCase() ?? "";
      const parentLower = doc.parentSourceFile?.toLowerCase() ?? "";
      const nameBase = doc.name.split(/[\\/]/).pop()?.toLowerCase() ?? nameLower;
      return (
        nameLower === refLower ||
        relLower === refLower ||
        parentLower === refLower ||
        nameBase === refBase ||
        (parentLower !== "" && parentLower.split(/[\\/]/).pop() === refBase)
      );
    });

    if (matchedDocs.length > 0) {
      for (const doc of matchedDocs) {
        if (anchor && doc.anchors.size > 0) {
          const slice = doc.anchors.get(anchor);
          if (slice !== undefined) scopeTexts.push(slice);
          continue;
        }
        if (anchor && /^L(\d+)$/.test(anchor)) {
          const lineIdx = Number(anchor.slice(1)) - 1;
          const lineText = doc.lines[lineIdx];
          if (lineText !== undefined && lineText.trim()) {
            scopeTexts.push(lineText);
          } else if (doc.parentSourceFile || /\.xlsx(?:\.md)?$/i.test(doc.name)) {
            scopeTexts.push(doc.normalizedText);
          }
          continue;
        }
        scopeTexts.push(doc.normalizedText);
      }
      continue;
    }

    // 兼容资料模板中由用户手写的外部引用标注（例如在 资料.md 表格中写了 `RG-600手册.pdf#p4`）
    const citedInlineDocs = corpus.indexed.filter((doc) =>
      doc.compactText.includes(compactText(part)),
    );
    for (const doc of citedInlineDocs) {
      scopeTexts.push(doc.normalizedText);
    }
  }

  return scopeTexts.length > 0
    ? { status: "matched", scopeTexts }
    : { status: "ungrounded_source" };
}

/** 校验一组量化参数（工厂指标或产品规格）的来源锚点与数值原文落地性。 */
function verifyQuantitativeSpecs(
  specs: QuantitativeSpec[],
  ownerField: string,
  ownerLabel: string,
  corpus: ReturnType<typeof indexSourceDocuments>,
  rejectedFacts: RejectedFactRecord[],
  warnings: string[],
): QuantitativeSpec[] {
  const kept: QuantitativeSpec[] = [];
  for (const spec of specs) {
    const labelText = spec.label.zh ?? spec.label.en ?? spec.key;
    if (!/[0-9]/.test(spec.value)) {
      rejectedFacts.push({
        category: ownerField.startsWith("products") ? "product_spec" : "factory_metric",
        code: "NON_NUMERIC_SPEC",
        field: `${ownerField}.specs.${spec.key}`,
        value: spec.value,
        source: spec.verifiedSource,
        reason: `${ownerLabel}参数「${labelText}」不含数字，已剥离`,
      });
      warnings.push(`${ownerLabel}参数「${labelText}」非有效数值，核验门禁已剥离`);
      continue;
    }
    if (!corpus.hasSourceCorpus) {
      kept.push(spec);
      continue;
    }
    const scope = resolveGroundedScopeForSource(spec.verifiedSource, corpus);
    if (scope.status === "ungrounded_source") {
      rejectedFacts.push({
        category: ownerField.startsWith("products") ? "product_spec" : "factory_metric",
        code: "UNGROUNDED_SOURCE",
        field: `${ownerField}.specs.${spec.key}`,
        value: spec.value,
        source: spec.verifiedSource,
        reason: `${ownerLabel}参数「${labelText}」引用了不存在的来源或页行锚点「${spec.verifiedSource}」，已剥离`,
      });
      warnings.push(`${ownerLabel}参数「${labelText}」来源锚点无效（${spec.verifiedSource}），已剥离`);
      continue;
    }
    const grounded = scope.scopeTexts.some((slice) => isNumericValueGroundedInText(spec.value, slice));
    if (!grounded) {
      rejectedFacts.push({
        category: ownerField.startsWith("products") ? "product_spec" : "factory_metric",
        code: "UNGROUNDED_SPEC_VALUE",
        field: `${ownerField}.specs.${spec.key}`,
        value: spec.value,
        source: spec.verifiedSource,
        reason: `${ownerLabel}参数「${labelText}」数值未在引用原文中落地，已剥离`,
      });
      warnings.push(`${ownerLabel}参数「${labelText}」的数值未在引用原文落地，核验门禁已剥离`);
      continue;
    }
    kept.push(spec);
  }
  return kept;
}

/** 核验草稿中的联系信息、成立年份、资质认证、参数、属性、合作品牌、案例与评价是否逐项落地于原文。 */
function enforceFactGroundingGate(
  draft: MaterialsDraft,
  corpus: ReturnType<typeof indexSourceDocuments>,
  rejectedFacts: RejectedFactRecord[],
  warnings: string[],
): void {
  // 1. 技术文档与社交链接协议安全校验（即使无原文语料也始终强制执行）
  for (const res of draft.resources) {
    if (!SAFE_RESOURCE_HREF_RE.test(res.href.trim())) {
      rejectedFacts.push({
        category: "resource_href",
        code: "UNSAFE_HREF",
        field: `resources.${res.id}.href`,
        value: res.href.slice(0, 120),
        source: res.verifiedSource,
        reason: `技术文档「${res.title.zh ?? res.title.en ?? res.id}」链接协议不安全，已重置为 /contact`,
      });
      warnings.push(`技术文档「${res.title.zh ?? res.title.en ?? res.id}」存在非安全链接，已收敛至 /contact`);
      res.href = "/contact";
    }
  }
  if (draft.contact.socials?.length) {
    draft.contact.socials = draft.contact.socials.filter((item, idx) => {
      const ok = /^https?:\/\/[^\s"'<>]+$/i.test(item.url.trim());
      if (!ok) {
        rejectedFacts.push({
          category: "resource_href",
          code: "UNSAFE_HREF",
          field: `contact.socials[${idx}].url`,
          value: item.url.slice(0, 120),
          reason: `社交媒体 ${item.platform} 链接协议不安全，已剥离`,
        });
        warnings.push(`社交媒体 ${item.platform} 链接协议不安全，已剥离`);
      }
      return ok;
    });
  }

  if (!corpus.hasSourceCorpus) return;

  // 2. 邮箱落地校验
  const email = draft.contact.email.trim();
  if (email) {
    if (!corpus.allNormalizedText.toLowerCase().includes(email.toLowerCase())) {
      rejectedFacts.push({
        category: "email",
        code: "UNGROUNDED_EMAIL",
        field: "contact.email",
        value: email,
        reason: "提取的联系邮箱未在原始资料或 OCR 文本中出现，已剥离",
      });
      warnings.push("核验门禁拦截到未在原文出现的联系邮箱，已剥离");
      draft.contact.email = "";
    }
  }

  // 3. 电话与 WhatsApp 落地校验
  const phone = draft.contact.phone.trim();
  if (phone) {
    const phoneDigits = compactPhone(phone);
    if (phoneDigits.length < 5 || !corpus.allCompactPhone.includes(phoneDigits)) {
      rejectedFacts.push({
        category: "phone",
        code: "UNGROUNDED_PHONE",
        field: "contact.phone",
        value: phone,
        reason: "提取的联系电话未在原始资料或 OCR 文本中出现，已剥离",
      });
      warnings.push("核验门禁拦截到未在原文出现的联系电话，已剥离");
      draft.contact.phone = "";
    }
  }

  const whatsapp = draft.contact.whatsapp?.trim() ?? "";
  if (whatsapp) {
    const waDigits = compactPhone(whatsapp);
    if (waDigits.length < 5 || !corpus.allCompactPhone.includes(waDigits)) {
      rejectedFacts.push({
        category: "whatsapp",
        code: "UNGROUNDED_WHATSAPP",
        field: "contact.whatsapp",
        value: whatsapp,
        reason: "提取的 WhatsApp 号码未在原始资料或 OCR 文本中出现，已剥离",
      });
      warnings.push("核验门禁拦截到未在原文出现的 WhatsApp 号码，已剥离");
      draft.contact.whatsapp = undefined;
    }
  }

  // 4. 成立年份落地校验
  if (draft.foundedYear !== undefined) {
    const yearStr = String(draft.foundedYear);
    if (!isNumericValueGroundedInText(yearStr, corpus.allNormalizedText)) {
      rejectedFacts.push({
        category: "founded_year",
        code: "UNGROUNDED_FOUNDED_YEAR",
        field: "foundedYear",
        value: yearStr,
        reason: `成立年份 ${yearStr} 未在原始资料中出现，已剥离`,
      });
      warnings.push(`成立年份 ${yearStr} 未在原文中出现，核验门禁已剥离`);
      draft.foundedYear = undefined;
    }
  }

  // 5. 资质认证反幻觉校验
  const verifiedCerts: string[] = [];
  for (const cert of draft.trustSignals.certifications) {
    if (!isCertificationGrounded(cert, corpus.allNormalizedText)) {
      rejectedFacts.push({
        category: "certification",
        code: "UNGROUNDED_CERTIFICATION",
        field: "trustSignals.certifications",
        value: cert,
        reason: `资质认证「${cert}」未在原始资料或 OCR 文本中出现，已剥离`,
      });
      warnings.push(`资质认证「${cert}」未在原文中出现，核验门禁已剥离`);
      continue;
    }
    verifiedCerts.push(cert);
  }
  draft.trustSignals.certifications = verifiedCerts;

  // 6. 工厂量化指标校验
  draft.trustSignals.factoryMetrics = verifyQuantitativeSpecs(
    draft.trustSignals.factoryMetrics,
    "trustSignals.factoryMetrics",
    "工厂实力",
    corpus,
    rejectedFacts,
    warnings,
  );

  // 7. 合作品牌校验（不得编造且不得把自有品牌冒充客户）
  const ownBrands = new Set(
    [...Object.values(draft.brandName), draft.legalName]
      .map((v) => compactText(v))
      .filter(Boolean),
  );
  draft.partnerBrands = draft.partnerBrands.filter((brand) => {
    const cleanCompact = compactText(brand.name);
    if (ownBrands.has(cleanCompact)) {
      rejectedFacts.push({
        category: "partner_brand",
        code: "SELF_BRAND_AS_PARTNER",
        field: "partnerBrands",
        value: brand.name,
        source: brand.verifiedSource,
        reason: `自有品牌「${brand.name}」不得列为合作品牌，已剥离`,
      });
      warnings.push(`自有品牌「${brand.name}」被误列为合作品牌，已剥离`);
      return false;
    }
    const scope = resolveGroundedScopeForSource(brand.verifiedSource, corpus);
    if (
      scope.status === "ungrounded_source" ||
      !scope.scopeTexts.some((slice) => isLiteralTextGroundedInText(brand.name, slice))
    ) {
      rejectedFacts.push({
        category: "partner_brand",
        code: "UNGROUNDED_PARTNER_BRAND",
        field: "partnerBrands",
        value: brand.name,
        source: brand.verifiedSource,
        reason: `合作品牌「${brand.name}」未在引用原文中出现，已剥离`,
      });
      warnings.push(`合作品牌「${brand.name}」未在引用原文出现，核验门禁已剥离`);
      return false;
    }
    return true;
  });

  // 8. 产品量化参数与定性属性校验
  for (const product of draft.products) {
    const label = product.sku ?? product.names.zh ?? product.names.en ?? product.slug;
    product.specs = verifyQuantitativeSpecs(
      product.specs,
      `products.${product.slug}`,
      `产品 ${label} 的`,
      corpus,
      rejectedFacts,
      warnings,
    );

    if (product.attributes?.length) {
      const keptAttrs = product.attributes.filter((attr) => {
        const attrLabel = attr.label.zh ?? attr.label.en ?? attr.key;
        const values = Object.values(attr.value).filter((v) => v.trim());
        const scope = resolveGroundedScopeForSource(attr.verifiedSource, corpus);
        if (scope.status === "ungrounded_source") {
          rejectedFacts.push({
            category: "product_attribute",
            code: "UNGROUNDED_SOURCE",
            field: `products.${product.slug}.attributes.${attr.key}`,
            value: values.join(" / "),
            source: attr.verifiedSource,
            reason: `产品 ${label} 属性「${attrLabel}」引用来源无效，已剥离`,
          });
          warnings.push(`产品 ${label} 属性「${attrLabel}」引用来源无效，已剥离`);
          return false;
        }
        const grounded = values.some((val) =>
          scope.scopeTexts.some((slice) => isLiteralTextGroundedInText(val, slice)),
        );
        if (!grounded) {
          rejectedFacts.push({
            category: "product_attribute",
            code: "UNGROUNDED_ATTRIBUTE",
            field: `products.${product.slug}.attributes.${attr.key}`,
            value: values.join(" / "),
            source: attr.verifiedSource,
            reason: `产品 ${label} 属性「${attrLabel}」未在引用原文落地，已剥离`,
          });
          warnings.push(`产品 ${label} 属性「${attrLabel}」未在引用原文落地，已剥离`);
          return false;
        }
        return true;
      });
      if (keptAttrs.length) product.attributes = keptAttrs;
      else delete product.attributes;
    }
  }

  // 9. 工程案例量化指标校验
  for (const cs of draft.caseStudies) {
    if (!cs.metrics?.length) continue;
    const scope = resolveGroundedScopeForSource(cs.verifiedSource, corpus);
    cs.metrics = cs.metrics.filter((m) => {
      const ok =
        scope.status === "matched" &&
        scope.scopeTexts.some((slice) =>
          /[0-9]/.test(m.value)
            ? isNumericValueGroundedInText(m.value, slice)
            : isLiteralTextGroundedInText(m.value, slice),
        );
      if (!ok) {
        rejectedFacts.push({
          category: "case_metric",
          code: "UNGROUNDED_CASE_METRIC",
          field: `caseStudies.${cs.id}.metrics`,
          value: m.value,
          source: cs.verifiedSource,
          reason: `工程案例「${cs.title.zh ?? cs.title.en ?? cs.id}」指标未在原文落地，已剥离`,
        });
        warnings.push(`工程案例「${cs.title.zh ?? cs.title.en ?? cs.id}」未落地指标已剥离`);
      }
      return ok;
    });
  }

  // 10. 实名客户评价校验
  draft.testimonials = draft.testimonials.filter((item) => {
    const scope = resolveGroundedScopeForSource(item.verifiedSource, corpus);
    const ok =
      scope.status === "matched" &&
      scope.scopeTexts.some(
        (slice) =>
          isLiteralTextGroundedInText(item.author, slice) ||
          isLiteralTextGroundedInText(item.company, slice),
      );
    if (!ok) {
      rejectedFacts.push({
        category: "testimonial",
        code: "UNGROUNDED_TESTIMONIAL",
        field: `testimonials.${item.id}`,
        value: `${item.author} (${item.company})`,
        source: item.verifiedSource,
        reason: `客户评价人「${item.author} / ${item.company}」未在引用原文出现，已剥离`,
      });
      warnings.push(`未在原文出现的客户评价「${item.author}」已剥离`);
    }
    return ok;
  });
}

/** 根据 productKey / sku 匹配草稿中的唯一产品实体。 */
function findMatchingProduct(
  products: ProductEntity[],
  productKey: string,
  sku?: string,
): ProductEntity | undefined {
  const candidates = [sku, productKey]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v));
  const normalizedTokens = new Set<string>();
  for (const token of candidates) {
    normalizedTokens.add(token.toLowerCase());
    normalizedTokens.add(normalizeStyleNumber(token).toLowerCase());
    const slugified = slugifyMaterialKey(token);
    if (slugified) normalizedTokens.add(slugified);
  }
  return products.find((p) => {
    if (normalizedTokens.has(p.slug.toLowerCase())) return true;
    if (p.sku) {
      const skuLower = p.sku.trim().toLowerCase();
      const normSku = normalizeStyleNumber(p.sku).toLowerCase();
      if (normalizedTokens.has(skuLower) || normalizedTokens.has(normSku)) return true;
    }
    return Object.values(p.names).some((n) => normalizedTokens.has(n.trim().toLowerCase()));
  });
}

/** 校验草稿内直接挂载的媒体路径，剥离外部 URL、目录穿越或不在白名单中的虚构图片。 */
function enforceDraftMediaAssetWhitelist(
  draft: MaterialsDraft,
  manifestProvided: boolean,
  manifestByRelPath: Map<string, VerificationManifestCandidate>,
  manifestByBaseName: Map<string, VerificationManifestCandidate[]>,
  intakeRoot: string | undefined,
  rejectedBindings: RejectedImageBinding[],
  warnings: string[],
): void {
  const checkAsset = (asset: MediaAsset, ownerKey: string, sku?: string): boolean => {
    const rawPath = asset.path?.trim() ?? "";
    if (!rawPath) {
      rejectedBindings.push({
        productKey: ownerKey,
        sku,
        imagePath: rawPath,
        code: "NOT_IN_MANIFEST",
        reason: "草稿媒体路径为空，已剥离",
      });
      return false;
    }
    if (EXTERNAL_URL_RE.test(rawPath)) {
      rejectedBindings.push({
        productKey: ownerKey,
        sku,
        imagePath: rawPath,
        code: "EXTERNAL_URL",
        reason: `草稿媒体禁止引用外部或非本地 URL，已剥离`,
      });
      warnings.push(`核验门禁剥离了 ${ownerKey} 中的外部图片 URL`);
      return false;
    }
    if (rawPath.includes("\0") || rawPath.includes("\\") || rawPath.split("/").includes("..") || WINDOWS_DRIVE_RE.test(rawPath)) {
      rejectedBindings.push({
        productKey: ownerKey,
        sku,
        imagePath: rawPath,
        code: "PATH_TRAVERSAL",
        reason: `草稿媒体路径含目录穿越或非法片段，已剥离`,
      });
      warnings.push(`核验门禁拦截了 ${ownerKey} 中的非法路径媒体引用`);
      return false;
    }
    const extMime = resolveSafeRasterMime(rawPath);
    if (!extMime) {
      rejectedBindings.push({
        productKey: ownerKey,
        sku,
        imagePath: rawPath,
        code: "INVALID_MEDIA_TYPE",
        reason: `草稿媒体非允许的光栅图片格式，已剥离`,
      });
      warnings.push(`核验门禁剥离了 ${ownerKey} 中的非光栅图片`);
      return false;
    }

    if (!manifestProvided) return true;

    const cleanRel = rawPath.replace(/^\/+/, "").toLowerCase();
    const baseName = cleanRel.split("/").pop() ?? "";
    const matched =
      manifestByRelPath.get(cleanRel) ??
      (manifestByBaseName.get(baseName)?.length === 1 ? manifestByBaseName.get(baseName)?.[0] : undefined);
    if (!matched) {
      rejectedBindings.push({
        productKey: ownerKey,
        sku,
        imagePath: rawPath,
        code: "NOT_IN_MANIFEST",
        reason: `草稿媒体路径未出现在解包白名单清单中，已剥离`,
      });
      warnings.push(`核验门禁剥离了 ${ownerKey} 未在解包清单中的图片路径`);
      return false;
    }
    const diskCheck = verifyManifestCandidateOnDisk(matched, intakeRoot);
    if (!diskCheck.ok) {
      rejectedBindings.push({
        productKey: ownerKey,
        sku,
        candidateId: matched.candidateId,
        imagePath: rawPath,
        code: diskCheck.code,
        reason: diskCheck.reason,
      });
      warnings.push(`核验门禁拦截了 ${ownerKey} 校验失败的媒体：${diskCheck.reason}`);
      return false;
    }
    return true;
  };

  if (draft.heroMedia && !checkAsset(draft.heroMedia, "heroMedia")) {
    draft.heroMedia = undefined;
  }
  draft.factoryMedia = draft.factoryMedia.filter((asset, idx) =>
    checkAsset(asset, `factoryMedia[${idx}]`),
  );
  for (const product of draft.products) {
    product.mediaAssets = product.mediaAssets.filter((asset) =>
      checkAsset(asset, product.slug, product.sku),
    );
  }
  for (const cs of draft.caseStudies) {
    if (cs.image && !checkAsset(cs.image, `caseStudies.${cs.id}`)) {
      cs.image = undefined;
    }
  }
  for (const st of draft.stories) {
    if (st.image && !checkAsset(st.image, `stories.${st.id}`)) {
      st.image = undefined;
    }
  }
}

/** 对结构化表格（Excel/CSV）执行确定性漏行（Lost-in-the-Middle）对账、跨表冲突检测与安全回填。 */
function reconcileTabularGroundTruth(params: {
  draft: MaterialsDraft;
  sheets: TabularSheetGroundTruth[];
  allowBackfill: boolean;
  hygieneFindings: PayloadHygieneFinding[];
  conflicts: VerificationFactConflict[];
  warnings: string[];
}): {
  droppedSkus: string[];
  recoveredSkus: string[];
  unrecoveredSkus: string[];
  reconciliation: TabularSheetReconciliation[];
  tabularCandidateBindings: CandidateImageBindingInput[];
  totalRowCountDeficit: number;
} {
  const { draft, sheets, allowBackfill, hygieneFindings, conflicts, warnings } = params;
  const droppedSet = new Set<string>();
  const recoveredSet = new Set<string>();
  const unrecoveredSet = new Set<string>();
  const reconciliation: TabularSheetReconciliation[] = [];
  const tabularCandidateBindings: CandidateImageBindingInput[] = [];
  let totalRowCountDeficit = 0;

  const findDraftProductBySku = (rawSku: string): ProductEntity | undefined => {
    const norm = normalizeStyleNumber(rawSku).toLowerCase();
    const slugified = slugifyMaterialKey(norm);
    return draft.products.find((p) => {
      if (p.sku && normalizeStyleNumber(p.sku).toLowerCase() === norm) return true;
      if (slugified && p.slug.toLowerCase() === slugified) return true;
      return false;
    });
  };

  const ensureUniqueSlug = (baseSlug: string): string => {
    const clean = slugifyMaterialKey(baseSlug) || "product";
    let candidate = clean;
    for (let n = 2; draft.products.some((p) => p.slug === candidate); n += 1) {
      candidate = `${clean}-${n}`;
    }
    return candidate;
  };

  const upsertCategoryFromSheet = (
    categorySlug: string,
    sheetCategories: MaterialsDraft["categories"] | undefined,
  ): void => {
    if (!sheetCategories?.length) return;
    const hit = sheetCategories.find((c) => c.slug === categorySlug);
    if (!hit) return;
    if (!draft.categories.some((c) => c.slug === hit.slug)) {
      draft.categories.push(structuredClone(hit));
    }
  };

  // 跨工作表同 SKU 参数冲突检测索引
  const seenSheetSpecs = new Map<string, { value: string; unit: string; source: string; label: string }>();

  for (const sheet of sheets) {
    const uniqueRowsByNormSku = new Map<string, TabularProductRowSnapshot>();
    for (const row of sheet.rows) {
      const cleanSku = normalizeStyleNumber(row.sku);
      if (!cleanSku) continue;
      const normKey = cleanSku.toLowerCase();
      if (!uniqueRowsByNormSku.has(normKey)) {
        uniqueRowsByNormSku.set(normKey, { ...row, sku: cleanSku });
      }
      // 检测跨工作表参数冲突
      if (row.product?.specs.length) {
        for (const spec of row.product.specs) {
          const specId = `${normKey}::${spec.key}`;
          const prev = seenSheetSpecs.get(specId);
          const curSource = spec.verifiedSource || `${sheet.sourceFile}#L${row.rowNumber}`;
          const curUnit = spec.unit ?? "";
          if (!prev) {
            seenSheetSpecs.set(specId, {
              value: spec.value.trim(),
              unit: curUnit,
              source: curSource,
              label: spec.label.zh ?? spec.label.en ?? spec.key,
            });
          } else if (prev.value !== spec.value.trim() || prev.unit !== curUnit) {
            conflicts.push({
              entity: cleanSku,
              field: `spec:${prev.label}`,
              values: [
                { value: `${prev.value}${prev.unit}`, source: prev.source },
                { value: `${spec.value.trim()}${curUnit}`, source: curSource },
              ],
              resolution: "kept-first",
              reason: `型号 ${cleanSku} 参数「${prev.label}」在不同表格中数值不一致`,
            });
          }
        }
      }
    }

    const sheetDropped: string[] = [];
    const sheetRecovered: string[] = [];
    const sheetUnrecovered: string[] = [];
    let matchedCount = 0;

    for (const row of uniqueRowsByNormSku.values()) {
      const existing = findDraftProductBySku(row.sku);
      if (existing) {
        matchedCount += 1;
        // 核对 Agent 输出参数与确定性表格基准是否矛盾
        if (row.product?.specs.length) {
          for (const truthSpec of row.product.specs) {
            const agentSpec = existing.specs.find((s) => s.key === truthSpec.key);
            if (
              agentSpec &&
              (agentSpec.value.trim() !== truthSpec.value.trim() ||
                (agentSpec.unit ?? "") !== (truthSpec.unit ?? ""))
            ) {
              const label = truthSpec.label.zh ?? truthSpec.label.en ?? truthSpec.key;
              conflicts.push({
                entity: row.sku,
                field: `spec:${label}`,
                values: [
                  { value: `${agentSpec.value}${agentSpec.unit ?? ""}`, source: agentSpec.verifiedSource },
                  {
                    value: `${truthSpec.value}${truthSpec.unit ?? ""}`,
                    source: truthSpec.verifiedSource || `${sheet.sourceFile}#L${row.rowNumber}`,
                  },
                ],
                resolution: "needs-review",
                reason: `型号 ${row.sku} 参数「${label}」与结构化工作表「${sheet.sheetName}」第 ${row.rowNumber} 行不一致`,
              });
            }
          }
        }
        if (row.anchoredCandidateId) {
          tabularCandidateBindings.push({
            productKey: existing.slug,
            sku: existing.sku ?? row.sku,
            candidateId: row.anchoredCandidateId,
            confidence: 1,
            reason: `工作表「${sheet.sheetName}」第 ${row.rowNumber} 行单元格锚定原图`,
            bindingSource: "deterministic-cell",
          });
        }
        continue;
      }

      // 发现 Agent 静默丢失该行 SKU
      sheetDropped.push(row.sku);
      droppedSet.add(row.sku);

      let recovered = false;
      if (allowBackfill && row.product) {
        const cloned = structuredClone(row.product);
        cloned.sku = normalizeStyleNumber(cloned.sku ?? row.sku) || row.sku;
        cloned.slug = ensureUniqueSlug(cloned.slug || cloned.sku || cloned.names.en || `row-${row.rowNumber}`);
        cloned.mediaAssets = [];
        const sanitized = sanitizeProductPayload(
          cloned,
          `tabularBackfill.${sheet.sheetName}.row${row.rowNumber}`,
          hygieneFindings,
        );
        sanitized.specs = sanitized.specs.filter((s) => /[0-9]/.test(s.value) && Boolean(s.verifiedSource));
        const validSchema = ProductEntitySchema.safeParse(sanitized);
        if (validSchema.success && (validSchema.data.sku || Object.keys(validSchema.data.names).length > 0)) {
          draft.products.push(validSchema.data);
          upsertCategoryFromSheet(validSchema.data.categorySlug, sheet.categories);
          recovered = true;
          sheetRecovered.push(row.sku);
          recoveredSet.add(row.sku);
          if (row.anchoredCandidateId) {
            tabularCandidateBindings.push({
              productKey: validSchema.data.slug,
              sku: validSchema.data.sku ?? row.sku,
              candidateId: row.anchoredCandidateId,
              confidence: 1,
              reason: `漏行回填产品绑定工作表「${sheet.sheetName}」第 ${row.rowNumber} 行单元格原图`,
              bindingSource: "tabular-backfill",
            });
          }
        }
      }

      if (!recovered) {
        sheetUnrecovered.push(row.sku);
        unrecoveredSet.add(row.sku);
      }
    }

    // 仅当工作表提供了有效数据行数但未枚举逐行 SKU 时，按总产品数检测行数缺口
    const rowCountDeficit =
      uniqueRowsByNormSku.size === 0 && sheet.dataRowCount > draft.products.length
        ? sheet.dataRowCount - draft.products.length
        : 0;
    totalRowCountDeficit += rowCountDeficit;

    if (sheetDropped.length > 0) {
      const recoveredNote = sheetRecovered.length
        ? `，已确定性安全回填 ${sheetRecovered.length} 款（${sheetRecovered.join("、")}）`
        : "";
      const unrecoveredNote = sheetUnrecovered.length
        ? `，仍有 ${sheetUnrecovered.length} 款无法自动回填（${sheetUnrecovered.join("、")}）`
        : "";
      warnings.push(
        `表格漏行对账：工作表「${sheet.sourceFile} / ${sheet.sheetName}」检测到 Agent 遗漏 ${sheetDropped.length} 款 SKU${recoveredNote}${unrecoveredNote}`,
      );
    }
    if (rowCountDeficit > 0) {
      warnings.push(
        `表格行数对账异常：工作表「${sheet.sourceFile} / ${sheet.sheetName}」含 ${sheet.dataRowCount} 行有效数据，但抽取结果仅 ${draft.products.length} 款产品（缺口 ${rowCountDeficit} 行）`,
      );
    }

    reconciliation.push({
      sourceFile: sheet.sourceFile,
      sheetName: sheet.sheetName,
      expectedDataRows: sheet.dataRowCount,
      expectedUniqueSkus: uniqueRowsByNormSku.size,
      matchedSkus: matchedCount,
      droppedSkus: sheetDropped,
      recoveredSkus: sheetRecovered,
      unrecoveredSkus: sheetUnrecovered,
      rowCountDeficit,
    });
  }

  return {
    droppedSkus: Array.from(droppedSet),
    recoveredSkus: Array.from(recoveredSet),
    unrecoveredSkus: Array.from(unrecoveredSet),
    reconciliation,
    tabularCandidateBindings,
    totalRowCountDeficit,
  };
}

/**
 * 从确定性 CSV 文本构造工作表漏行对账基准（复用 @siteforge/ingestor 表格解析器），
 * 便于工作区或单元测试在不依赖外部库的情况下接入表格漏行核验与安全回填。
 */
export function buildTabularGroundTruthFromCsv(params: {
  sourceFile: string;
  sheetName: string;
  csvText: string;
  anchoredCandidatesByRow?: Map<number, string>;
  anchoredCandidatesBySku?: Map<string, string>;
}): TabularSheetGroundTruth | null {
  const {
    sourceFile,
    sheetName,
    csvText,
    anchoredCandidatesByRow,
    anchoredCandidatesBySku,
  } = params;
  const nonEmptyLines = csvText
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (nonEmptyLines.length < 2) return null;

  const csvAlias = sourceFile.toLowerCase().endsWith(".csv") ? sourceFile : `${sourceFile}.csv`;
  const parsed = parseStructuredMaterial(csvAlias, csvText);
  if (!parsed.recognized) {
    return {
      sourceFile,
      sheetName,
      dataRowCount: nonEmptyLines.length - 1,
      rows: [],
    };
  }

  const rows: TabularProductRowSnapshot[] = [];
  for (const [idx, product] of parsed.draft.products.entries()) {
    const sku = product.sku?.trim() || product.slug;
    if (!sku) continue;
    const remapped = structuredClone(product);
    if (csvAlias !== sourceFile) {
      for (const spec of remapped.specs) {
        spec.verifiedSource = spec.verifiedSource.split(`${csvAlias}#`).join(`${sourceFile}#`);
      }
      if (remapped.attributes) {
        for (const attr of remapped.attributes) {
          attr.verifiedSource = attr.verifiedSource.split(`${csvAlias}#`).join(`${sourceFile}#`);
        }
      }
      if (remapped.verifiedSource) {
        remapped.verifiedSource = remapped.verifiedSource.split(`${csvAlias}#`).join(`${sourceFile}#`);
      }
    }
    const lineMatch = remapped.specs[0]?.verifiedSource.match(/#L(\d+)/);
    const rowNumber = lineMatch ? Number(lineMatch[1]) : idx + 2;
    const anchoredCandidateId =
      anchoredCandidatesByRow?.get(rowNumber) ??
      anchoredCandidatesBySku?.get(normalizeStyleNumber(sku).toLowerCase());
    rows.push({
      sku,
      sourceFile,
      sheetName,
      rowNumber,
      product: remapped,
      ...(anchoredCandidateId ? { anchoredCandidateId } : {}),
    });
  }

  return {
    sourceFile,
    sheetName,
    dataRowCount: nonEmptyLines.length - 1,
    rows,
    categories: parsed.draft.categories,
  };
}

/**
 * 执行 Layer 3 确定性核验门禁：
 * 1. 提示词注入与脚本载荷清洗；
 * 2. 邮箱、电话、成立年份、资质认证、量化参数、定性属性与评价的原文落地反幻觉校验；
 * 3. Excel/CSV 漏行（Lost-in-the-Middle）对账、冲突检测与安全确定性回填；
 * 4. 原始图片白名单、路径逃逸/符号链接阻断与 SHA-256 哈希核验。
 */
export function verifyAgenticIngestionOutput(input: VerificationGateInput): VerificationGateReport {
  const verifiedDraft = structuredClone(input.draft);
  const warnings: string[] = [];
  const rejectedFacts: RejectedFactRecord[] = [];
  const rejectedBindings: RejectedImageBinding[] = [];
  const verifiedImageBindings: VerifiedImageBinding[] = [];
  const hygieneFindings: PayloadHygieneFinding[] = [];
  const conflicts: VerificationFactConflict[] = [];
  const minConfidence = input.minBindingConfidence ?? DEFAULT_MIN_BINDING_CONFIDENCE;
  const allowBackfill = input.allowTabularBackfill ?? true;

  // 透传并清洗 Layer 2 上报的跨文件冲突
  for (const conflict of input.agentConflicts ?? []) {
    conflicts.push({
      entity: sanitizePayloadString(conflict.entity, "conflicts.entity", hygieneFindings),
      field: sanitizePayloadString(conflict.field, "conflicts.field", hygieneFindings),
      values: conflict.values.map((v, idx) => ({
        value: sanitizePayloadString(v.value, `conflicts.values[${idx}].value`, hygieneFindings),
        source: sanitizePayloadString(v.source, `conflicts.values[${idx}].source`, hygieneFindings),
      })),
      resolution: conflict.resolution,
      reason: sanitizePayloadString(conflict.reason, "conflicts.reason", hygieneFindings),
    });
  }

  // Gate 1: 提示词注入与载荷安全清洗
  applyPayloadHygiene(verifiedDraft, hygieneFindings);

  // Gate 2: 事实原文落地与反幻觉核验
  const corpus = indexSourceDocuments(input.sourceDocuments, input.combinedSourceText);
  enforceFactGroundingGate(verifiedDraft, corpus, rejectedFacts, warnings);

  // Gate 3: 表格行数与 Lost-in-the-Middle 漏行对账 + 安全确定性回填
  const tabular = reconcileTabularGroundTruth({
    draft: verifiedDraft,
    sheets: input.tabularGroundTruth ?? [],
    allowBackfill,
    hygieneFindings,
    conflicts,
    warnings,
  });

  // 合并冲突告警
  for (const conflict of conflicts) {
    warnings.push(`跨资料冲突（${conflict.entity} / ${conflict.field}）：${conflict.reason}`);
  }

  // Gate 4: 原始图片白名单、路径逃逸、符号链接与 SHA-256 哈希核验
  const manifestProvided = input.manifestCandidates !== undefined;
  const manifestCandidates = input.manifestCandidates ?? [];
  const manifestById = new Map<string, VerificationManifestCandidate>();
  const manifestByRelPath = new Map<string, VerificationManifestCandidate>();
  const manifestByBaseName = new Map<string, VerificationManifestCandidate[]>();

  for (const candidate of manifestCandidates) {
    if (candidate.candidateId.trim()) {
      manifestById.set(candidate.candidateId.trim(), candidate);
    }
    const cleanRel = candidate.relPath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    if (cleanRel) {
      manifestByRelPath.set(cleanRel, candidate);
      const base = cleanRel.split("/").pop() ?? "";
      if (base) {
        const list = manifestByBaseName.get(base) ?? [];
        list.push(candidate);
        manifestByBaseName.set(base, list);
      }
    }
  }

  // 先核验草稿内可能被模型直接填入的 mediaAssets（剥离外部 URL、越界路径与未入清单图片）
  enforceDraftMediaAssetWhitelist(
    verifiedDraft,
    manifestProvided,
    manifestByRelPath,
    manifestByBaseName,
    input.intakeRoot,
    rejectedBindings,
    warnings,
  );

  // 核验所有显式 imageBindings（含 Layer 2 绑定 + 表格回填单元格锚定绑定）
  const allBindingInputs: CandidateImageBindingInput[] = [
    ...(input.imageBindings ?? []),
    ...tabular.tabularCandidateBindings,
  ];
  const acceptedBindingKeys = new Set<string>();
  let anyDiskHashVerified = false;

  for (const rawBinding of allBindingInputs) {
    const productKey = rawBinding.productKey?.trim() ?? "";
    const sku = rawBinding.sku?.trim() || undefined;
    const rawCandidateId = rawBinding.candidateId?.trim() ?? "";
    const rawImagePath = rawBinding.imagePath?.trim() ?? "";
    const bindingSource: VerifiedImageBinding["bindingSource"] =
      rawBinding.bindingSource === "deterministic-cell" ||
      rawBinding.bindingSource === "deterministic-filename" ||
      rawBinding.bindingSource === "tabular-backfill"
        ? rawBinding.bindingSource
        : "agent-vision";

    // 若携带显式路径/URL，先执行协议与路径穿越拦截
    if (rawImagePath) {
      const pathIssue = classifyUnsafePath(rawImagePath);
      if (pathIssue) {
        rejectedBindings.push({
          productKey: productKey || sku || "(unknown)",
          sku,
          candidateId: rawCandidateId || null,
          imagePath: rawImagePath,
          code: pathIssue,
          reason:
            pathIssue === "EXTERNAL_URL"
              ? `拒绝外部图片 URL 绑定`
              : `拒绝包含目录穿越或绝对路径的图片绑定`,
        });
        warnings.push(`图片绑定门禁拦截了 ${productKey || sku || "未知产品"} 的非法图片路径`);
        continue;
      }
    }

    // 检查 candidateId 本身是否被模型填成外部 URL 或目录穿越字符串
    if (rawCandidateId) {
      if (EXTERNAL_URL_RE.test(rawCandidateId)) {
        rejectedBindings.push({
          productKey: productKey || sku || "(unknown)",
          sku,
          candidateId: rawCandidateId,
          code: "EXTERNAL_URL",
          reason: "candidateId 不允许为外部 URL",
        });
        warnings.push(`图片绑定门禁拦截了 ${productKey || sku || "未知产品"} 的外部 URL candidateId`);
        continue;
      }
      if (
        rawCandidateId.includes("..") ||
        rawCandidateId.includes("/") ||
        rawCandidateId.includes("\\") ||
        rawCandidateId.includes("\0") ||
        WINDOWS_DRIVE_RE.test(rawCandidateId)
      ) {
        rejectedBindings.push({
          productKey: productKey || sku || "(unknown)",
          sku,
          candidateId: rawCandidateId,
          code: "PATH_TRAVERSAL",
          reason: "candidateId 含非法路径字符，疑似路径穿越",
        });
        warnings.push(`图片绑定门禁拦截了 ${productKey || sku || "未知产品"} 的异常 candidateId`);
        continue;
      }
    }

    if (!rawCandidateId && !rawImagePath) {
      if (rawBinding.candidateId === null) {
        // Agent 显式返回 null 表示该 SKU 本页无匹配图，不视为违规
        continue;
      }
      rejectedBindings.push({
        productKey: productKey || sku || "(unknown)",
        sku,
        candidateId: rawBinding.candidateId,
        code: "EMPTY_CANDIDATE",
        reason: "图片绑定缺少 candidateId",
      });
      continue;
    }

    const matchedProduct = findMatchingProduct(verifiedDraft.products, productKey, sku);
    if (!matchedProduct) {
      rejectedBindings.push({
        productKey: productKey || sku || "(unknown)",
        sku,
        candidateId: rawCandidateId || null,
        imagePath: rawImagePath || undefined,
        code: "INVALID_PRODUCT_REF",
        reason: `图片绑定指向的产品「${productKey || sku}」不在已核验产品清单中`,
      });
      warnings.push(`图片绑定指向未知产品「${productKey || sku}」，已拒绝`);
      continue;
    }

    const confidence = rawBinding.confidence ?? (bindingSource === "agent-vision" ? 0.8 : 1);
    if (bindingSource === "agent-vision" && confidence < minConfidence) {
      rejectedBindings.push({
        productKey: matchedProduct.slug,
        sku: matchedProduct.sku ?? sku,
        candidateId: rawCandidateId || null,
        code: "LOW_CONFIDENCE",
        reason: `Agent 视觉绑定置信度 ${confidence.toFixed(2)} 低于门槛 ${minConfidence.toFixed(2)}`,
      });
      continue;
    }

    const manifestEntry =
      (rawCandidateId ? manifestById.get(rawCandidateId) : undefined) ??
      (rawImagePath ? manifestByRelPath.get(rawImagePath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase()) : undefined);

    if (!manifestEntry) {
      rejectedBindings.push({
        productKey: matchedProduct.slug,
        sku: matchedProduct.sku ?? sku,
        candidateId: rawCandidateId || null,
        imagePath: rawImagePath || undefined,
        code: "NOT_IN_MANIFEST",
        reason: `候选图「${rawCandidateId || rawImagePath}」不在解包原始图白名单清单中`,
      });
      warnings.push(`核验门禁拒绝了不在解包白名单中的图片绑定（${rawCandidateId || rawImagePath}）`);
      continue;
    }

    // 若同时传了 candidateId 与 imagePath，确认两者一致，防止以合法 ID 夹带伪造路径
    if (
      rawImagePath &&
      rawImagePath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase() !==
        manifestEntry.relPath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase()
    ) {
      rejectedBindings.push({
        productKey: matchedProduct.slug,
        sku: matchedProduct.sku ?? sku,
        candidateId: manifestEntry.candidateId,
        imagePath: rawImagePath,
        code: "NOT_IN_MANIFEST",
        reason: `绑定路径与白名单候选图 ${manifestEntry.candidateId} 记录路径不一致`,
      });
      warnings.push(`核验门禁拒绝了路径与白名单不一致的图片绑定（${manifestEntry.candidateId}）`);
      continue;
    }

    const diskCheck = verifyManifestCandidateOnDisk(manifestEntry, input.intakeRoot);
    if (!diskCheck.ok) {
      rejectedBindings.push({
        productKey: matchedProduct.slug,
        sku: matchedProduct.sku ?? sku,
        candidateId: manifestEntry.candidateId,
        imagePath: manifestEntry.relPath,
        code: diskCheck.code,
        reason: diskCheck.reason,
      });
      warnings.push(`核验门禁拒绝了候选图 ${manifestEntry.candidateId}：${diskCheck.reason}`);
      continue;
    }
    if (diskCheck.diskVerified) anyDiskHashVerified = true;

    const dedupKey = `${matchedProduct.slug}::${manifestEntry.candidateId}`;
    if (acceptedBindingKeys.has(dedupKey)) continue;
    acceptedBindingKeys.add(dedupKey);

    const verifiedSource =
      manifestEntry.sourcePage !== undefined
        ? `${manifestEntry.sourceFile}#p${manifestEntry.sourcePage}`
        : manifestEntry.cellAnchor
          ? `${manifestEntry.sourceFile}#R${manifestEntry.cellAnchor.startRow}`
          : manifestEntry.sourceFile;

    const cleanReason = sanitizePayloadString(
      rawBinding.reason ?? "已通过解包白名单与 SHA-256 核验",
      `imageBindings.${matchedProduct.slug}.reason`,
      hygieneFindings,
    );

    verifiedImageBindings.push({
      productSlug: matchedProduct.slug,
      sku: matchedProduct.sku ?? sku,
      candidateId: manifestEntry.candidateId,
      relPath: manifestEntry.relPath,
      sha256: manifestEntry.sha256.trim().toLowerCase(),
      width: manifestEntry.width,
      height: manifestEntry.height,
      mime: diskCheck.mime,
      sourceFile: manifestEntry.sourceFile,
      ...(manifestEntry.sourcePage !== undefined ? { sourcePage: manifestEntry.sourcePage } : {}),
      confidence,
      reason: cleanReason || "已通过解包白名单与 SHA-256 核验",
      verifiedSource,
      bindingSource,
    });
  }

  for (const finding of hygieneFindings) {
    warnings.push(finding.reason);
  }
  const uniqueWarnings = Array.from(new Set(warnings));
  verifiedDraft.warnings = Array.from(new Set([...verifiedDraft.warnings, ...uniqueWarnings]));

  const passed =
    rejectedBindings.length === 0 &&
    rejectedFacts.length === 0 &&
    tabular.unrecoveredSkus.length === 0 &&
    tabular.totalRowCountDeficit === 0 &&
    hygieneFindings.length === 0;

  return {
    verifiedAt: new Date().toISOString(),
    verifiedDraft,
    verifiedImageBindings,
    rejectedBindings,
    rejectedFacts,
    droppedSkus: tabular.droppedSkus,
    recoveredSkus: tabular.recoveredSkus,
    conflicts,
    warnings: uniqueWarnings,
    passed,
    summary: {
      verifiedProducts: verifiedDraft.products.length,
      verifiedBindings: verifiedImageBindings.length,
      rejectedBindings: rejectedBindings.length,
      rejectedFacts: rejectedFacts.length,
      droppedSkus: tabular.droppedSkus.length,
      recoveredSkus: tabular.recoveredSkus.length,
      unrecoveredSkus: tabular.unrecoveredSkus.length,
      conflicts: conflicts.length,
      hygieneFindings: hygieneFindings.length,
      warnings: uniqueWarnings.length,
      diskHashVerified: anyDiskHashVerified,
    },
    hygieneFindings,
    tabularReconciliation: tabular.reconciliation,
  };
}
