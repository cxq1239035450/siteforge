"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AutoComplete,
  Button,
  Card,
  Empty,
  Form,
  Image,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Segmented,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { MessageInstance } from "antd/es/message/interface";
import {
  CloseCircleOutlined,
  EyeOutlined,
  PictureOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  SearchOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import type {
  EnterpriseProfile,
  ProfileAttributeKey,
  ProfileExtractScope,
  ProfileFactSaveRequest,
  ProfileFactSaveResult,
  ProfileFactSuggestions,
  ProfileProductPhoto,
  ProfileProductRow,
  ProfileProductSpec,
  ProfileTextFact,
  SiteMediaAssetItem,
} from "@siteforge/contracts";
import {
  extractProfileSuggestions,
  fetchProfileSuggestions,
  fetchSiteMediaPool,
  saveProfileFacts,
} from "../api";

const ATTRIBUTE_NAMES: Record<ProfileAttributeKey, string> = {
  garment: "品类",
  color: "颜色",
  design: "款式特征",
  collar: "领型",
  sleeve: "袖型",
};

const SCOPE_OPTIONS: Array<{ value: ProfileExtractScope; label: string }> = [
  { value: "all", label: "公司信息 + 产品（约 2 次调用）" },
  { value: "company", label: "只读公司信息（约 1 次）" },
  { value: "products", label: "只读产品（约 1 次）" },
];

type CompanyKey = "legal_name" | "email" | "phone";
const COMPANY_FIELDS: Array<{
  key: CompanyKey;
  label: string;
  placeholder: string;
  inputType?: string;
  autoComplete?: string;
}> = [
  {
    key: "legal_name",
    label: "公司全称",
    placeholder: "如 深圳精密智造有限公司",
    autoComplete: "organization",
  },
  {
    key: "email",
    label: "联系邮箱",
    placeholder: "如 sales@company.com",
    inputType: "email",
    autoComplete: "email",
  },
  {
    key: "phone",
    label: "联系电话",
    placeholder: "如 +86 138 0000 0000",
    inputType: "tel",
    autoComplete: "tel",
  },
];

const MEDIA_ROLE_LABELS: Record<SiteMediaAssetItem["source_role"], string> = {
  hero: "首屏图",
  factory: "工厂图",
  product: "产品图",
  raw: "原始素材",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[\d\s()-]{6,30}$/;

interface RowDraft {
  zh: string;
  en: string;
  source: string;
  specs: ProfileProductSpec[];
  manualPhoto?: ProfileProductPhoto;
}

type Suggested = ProfileFactSuggestions["products"][number];

interface ProfileFactsPanelProps {
  slug: string;
  profile: EnterpriseProfile;
  locked: boolean;
  messageApi: MessageInstance;
  focusProductSku?: string;
  onBusyChange: (busy: boolean) => void;
  onSaved: (result: ProfileFactSaveResult) => void;
}

/** 构造受 HttpOnly 预览 Cookie 鉴权的原始素材预览路径，兼容未发布站点与新提取 PDF 图片。 */
function rawMediaUrl(slug: string, path: string): string {
  const filename = path.replace(/^\/media\//, "").replace(/^\/+/, "");
  return `/preview/${encodeURIComponent(slug)}/raw/media/${encodeURIComponent(filename)}`;
}

/** 构造已发布正式站媒体回退路径。 */
function liveMediaUrl(slug: string, path: string): string {
  const filename = path.replace(/^\/media\//, "").replace(/^\/+/, "");
  return `/sites/${encodeURIComponent(slug)}/media/${encodeURIComponent(filename)}`;
}

/** 校验公司联系字段格式，仅在值非空且与现有值不同时返回错误说明。 */
function validateCompanyField(
  key: CompanyKey,
  value: string,
  originalValue: string
): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === originalValue.trim()) return null;
  if (key === "email" && !EMAIL_RE.test(trimmed)) {
    return "邮箱格式不正确，例如 sales@company.com";
  }
  if (key === "phone" && !PHONE_RE.test(trimmed)) {
    return "电话格式不正确（6-30 位数字、空格、+、- 或括号）";
  }
  return null;
}

/** 判断单款产品是否存在待补缺项（占位名、缺图、缺参数或无外观属性）。 */
function isProductMissingFacts(product: ProfileProductRow): boolean {
  return (
    product.name_pending ||
    !product.photo ||
    product.specs === 0 ||
    product.attributes === 0
  );
}

/** 根据档案与 AI 建议构造单款产品的初始草稿行。 */
function buildInitialRowDraft(
  product: ProfileProductRow,
  hint?: Suggested
): RowDraft {
  if (product.name_pending && hint?.name) {
    return {
      zh: hint.name.zh,
      en: hint.name.en,
      source: hint.name.source,
      specs: [],
    };
  }
  return {
    zh: product.name_zh,
    en: product.name_en,
    source: "",
    specs: [],
  };
}

/** 根据档案与 AI 建议构造公司信息表单初始值。 */
function buildInitialCompanyDraft(
  profile: EnterpriseProfile,
  next: ProfileFactSuggestions | null
): Record<CompanyKey, ProfileTextFact> {
  const current: Record<CompanyKey, string> = {
    legal_name: profile.company.legal_name,
    email: profile.company.email,
    phone: profile.company.phone,
  };
  return Object.fromEntries(
    COMPANY_FIELDS.map(({ key }) => {
      const hint = next?.company[key];
      return [
        key,
        !current[key] && hint ? { ...hint } : { value: current[key], source: "" },
      ];
    })
  ) as Record<CompanyKey, ProfileTextFact>;
}

/** 带原始预览优先、正式站回退及无裂图占位符的产品缩略图。 */
function ProductFactThumb({
  slug,
  sku,
  path,
  overrideUrl,
}: {
  slug: string;
  sku: string;
  path: string;
  overrideUrl?: string;
}) {
  const [step, setStep] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    setStep(0);
  }, [slug, path, overrideUrl]);

  if (step === 2) {
    return (
      <div
        style={{
          inlineSize: 96,
          blockSize: 56,
          borderRadius: 6,
          border: "1px dashed #cbd5e1",
          background: "#f8fafc",
          color: "#64748b",
          display: "grid",
          placeItems: "center",
          fontSize: 11,
        }}
      >
        暂不可用
      </div>
    );
  }

  const src =
    step === 0
      ? overrideUrl ?? rawMediaUrl(slug, path)
      : liveMediaUrl(slug, path);

  return (
    <Image
      src={src}
      alt={`${sku} 产品图`}
      width={96}
      height={56}
      style={{
        objectFit: "cover",
        borderRadius: 6,
        border: "1px solid #e2e8f0",
        background: "#f8fafc",
      }}
      onError={() => setStep((prev) => (prev === 0 ? 1 : 2))}
    />
  );
}

/** 支持从站点已有资料文档一键选择或手输页码的来源输入框。 */
function SourceTemplateInput({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  size,
  style,
  ariaLabel,
  status,
}: {
  value?: string;
  onChange?: (next: string) => void;
  options: Array<{ value: string; label: string }>;
  placeholder: string;
  disabled?: boolean;
  size?: "small" | "middle";
  style?: React.CSSProperties;
  ariaLabel: string;
  status?: "error" | "warning" | "";
}) {
  return (
    <AutoComplete
      value={value}
      onChange={(next) => onChange?.(next)}
      options={options}
      disabled={disabled}
      style={style}
      filterOption={(inputValue, option) =>
        (option?.value ?? "")
          .toLowerCase()
          .includes(inputValue.trim().toLowerCase())
      }
      popupMatchSelectWidth={false}
    >
      <Input
        size={size}
        aria-label={ariaLabel}
        placeholder={placeholder}
        status={status}
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
      />
    </AutoComplete>
  );
}

/** 补充核验事实：支持 AI 读图、防丢失草稿保护、人工图库选图、参数标签管理与来源模板快选。 */
export function ProfileFactsPanel({
  slug,
  profile,
  locked,
  messageApi,
  focusProductSku,
  onBusyChange,
  onSaved,
}: ProfileFactsPanelProps) {
  const [suggestions, setSuggestions] = useState<ProfileFactSuggestions | null>(
    null
  );
  const [busy, setBusy] = useState<"" | "extract" | "save">("");
  const [scope, setScope] = useState<ProfileExtractScope>("all");
  const [company, setCompany] = useState<Record<CompanyKey, ProfileTextFact>>(
    () => buildInitialCompanyDraft(profile, null)
  );
  const [dirtyCompany, setDirtyCompany] = useState<
    Partial<Record<CompanyKey, boolean>>
  >({});
  const [touchedCompany, setTouchedCompany] = useState<
    Partial<Record<CompanyKey, boolean>>
  >({});

  const [rows, setRows] = useState<Record<string, RowDraft>>({});
  const [dirtyRows, setDirtyRows] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<React.Key[]>([]);

  const [productSearch, setProductSearch] = useState(focusProductSku ?? "");
  const [onlyMissing, setOnlyMissing] = useState(false);

  const [specFor, setSpecFor] = useState<ProfileProductRow | null>(null);
  const [specForm] = Form.useForm<ProfileProductSpec>();

  const [mediaPickerFor, setMediaPickerFor] =
    useState<ProfileProductRow | null>(null);
  const [mediaPool, setMediaPool] = useState<SiteMediaAssetItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaLoadedSlug, setMediaLoadedSlug] = useState("");
  const [mediaRoleFilter, setMediaRoleFilter] = useState<
    "all" | SiteMediaAssetItem["source_role"]
  >("all");
  const [mediaSearch, setMediaSearch] = useState("");
  const [mediaChoicePath, setMediaChoicePath] = useState("");
  const [mediaChoiceSource, setMediaChoiceSource] = useState("");
  const [pickedPreviewUrls, setPickedPreviewUrls] = useState<
    Record<string, string>
  >({});

  const activeSlugRef = useRef<string>("");
  const resetOnNextProfileRef = useRef(false);
  const dirtyCompanyRef = useRef(dirtyCompany);
  dirtyCompanyRef.current = dirtyCompany;
  const dirtyRowsRef = useRef(dirtyRows);
  dirtyRowsRef.current = dirtyRows;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  const suggestedBySlug = useMemo(
    () =>
      new Map((suggestions?.products ?? []).map((p) => [p.slug, p] as const)),
    [suggestions]
  );

  /** 从已有参数出处和 AI 读图建议中提取快捷来源模板选项，免去重复手敲文件名。 */
  const sourceTemplateOptions = useMemo(() => {
    const items = new Map<string, string>();
    const addTemplate = (val: string, desc?: string) => {
      const cleaned = val.trim();
      if (cleaned.length < 3 || items.has(cleaned)) return;
      items.set(cleaned, desc ? `${cleaned}（${desc}）` : cleaned);
    };

    for (const src of profile.spec_sources) {
      const base = src.source.trim();
      if (!base) continue;
      addTemplate(base.includes("#") ? base : `${base}#p1`, `${src.count} 条参数引用`);
      addTemplate(base, "原件文件名");
    }
    if (suggestions) {
      for (const field of Object.values(suggestions.company)) {
        if (field?.source) addTemplate(field.source, "AI 读图来源");
      }
      for (const prod of suggestions.products) {
        if (prod.name?.source) addTemplate(prod.name.source, "AI 读图来源");
        if (prod.photo?.source) addTemplate(prod.photo.source, "AI 读图来源");
      }
    }
    addTemplate("企业核验资料#人工确认", "通用人工核验来源");

    return [...items.entries()].map(([value, label]) => ({ value, label }));
  }, [profile.spec_sources, suggestions]);

  /** 全量重置表单为当前档案 + 指定 AI 建议，并清空脏标记。 */
  const applyFullReset = useCallback(
    (
      targetProfile: EnterpriseProfile,
      nextSuggestions: ProfileFactSuggestions | null
    ) => {
      setCompany(buildInitialCompanyDraft(targetProfile, nextSuggestions));
      setDirtyCompany({});
      setTouchedCompany({});
      const bySlug = new Map(
        (nextSuggestions?.products ?? []).map((p) => [p.slug, p] as const)
      );
      setRows(
        Object.fromEntries(
          targetProfile.products.map((p) => [
            p.slug,
            buildInitialRowDraft(p, bySlug.get(p.slug)),
          ])
        )
      );
      setDirtyRows({});
      setSelected(
        targetProfile.products
          .filter((p) => bySlug.has(p.slug))
          .map((p) => p.slug)
      );
    },
    []
  );

  /** 在保留未保存脏编辑的前提下，将最新档案或读图建议安全合并到干净字段。 */
  const mergeNonDirtyDrafts = useCallback(
    (
      targetProfile: EnterpriseProfile,
      nextSuggestions: ProfileFactSuggestions | null,
      applySuggestedSelection: boolean
    ) => {
      const freshCompany = buildInitialCompanyDraft(
        targetProfile,
        nextSuggestions
      );
      setCompany((prev) => {
        const next = { ...prev };
        for (const { key } of COMPANY_FIELDS) {
          if (!dirtyCompanyRef.current[key]) {
            next[key] = freshCompany[key];
          }
        }
        return next;
      });

      const bySlug = new Map(
        (nextSuggestions?.products ?? []).map((p) => [p.slug, p] as const)
      );
      setRows((prev) => {
        const next: Record<string, RowDraft> = {};
        for (const p of targetProfile.products) {
          const existing = prev[p.slug];
          const isDirty =
            Boolean(dirtyRowsRef.current[p.slug]) ||
            Boolean(existing?.specs.length) ||
            Boolean(existing?.manualPhoto);
          if (existing && isDirty) {
            next[p.slug] = existing;
          } else {
            next[p.slug] = buildInitialRowDraft(p, bySlug.get(p.slug));
          }
        }
        return next;
      });

      setSelected((prev) => {
        const validSlugs = new Set(targetProfile.products.map((p) => p.slug));
        const kept = prev.filter((k) => validSlugs.has(String(k)));
        if (!applySuggestedSelection) return kept;
        const keptSet = new Set(kept.map(String));
        for (const p of targetProfile.products) {
          if (
            bySlug.has(p.slug) &&
            !dirtyRowsRef.current[p.slug] &&
            !keptSet.has(p.slug)
          ) {
            kept.push(p.slug);
          }
        }
        return kept;
      });
    },
    []
  );

  const latestProfileRef = useRef(profile);
  latestProfileRef.current = profile;

  /** 切换站点时独立拉取 AI 读图建议，避免父级刷新打断在途请求。 */
  useEffect(() => {
    let alive = true;
    setSuggestions(null);
    fetchProfileSuggestions(slug)
      .then((next) => {
        if (!alive) return;
        setSuggestions(next);
        mergeNonDirtyDrafts(latestProfileRef.current, next, true);
      })
      .catch(() => {
        // 无历史建议时维持当前初始化草稿即可
      });
    return () => {
      alive = false;
    };
  }, [slug, mergeNonDirtyDrafts]);

  /** 切换站点时完整重置表单；同站点后台刷新时仅同步未修改字段，绝不覆盖未保存草稿。 */
  useEffect(() => {
    if (activeSlugRef.current !== slug) {
      activeSlugRef.current = slug;
      resetOnNextProfileRef.current = false;
      setMediaPool([]);
      setMediaLoadedSlug("");
      setPickedPreviewUrls({});
      setMediaPickerFor(null);
      setSpecFor(null);
      if (!focusProductSku) {
        setProductSearch("");
        setOnlyMissing(false);
      }
      applyFullReset(profile, null);
      return;
    }

    if (resetOnNextProfileRef.current) {
      resetOnNextProfileRef.current = false;
      applyFullReset(profile, suggestions);
      return;
    }

    mergeNonDirtyDrafts(profile, suggestions, false);
  }, [slug, profile, suggestions, focusProductSku, applyFullReset, mergeNonDirtyDrafts]);

  useEffect(() => {
    if (focusProductSku) {
      setProductSearch(focusProductSku);
      setOnlyMissing(false);
    }
  }, [focusProductSku]);

  /** 加载或刷新当前站点的已核验图库池。 */
  const loadMediaPool = useCallback(
    async (force = false) => {
      if (!force && mediaLoadedSlug === slug && mediaPool.length > 0) return;
      setMediaLoading(true);
      try {
        const res = await fetchSiteMediaPool(slug);
        setMediaPool(res.items);
        setMediaLoadedSlug(slug);
      } catch (err) {
        messageApi.error(
          err instanceof Error ? err.message : "读取核验图库失败"
        );
      } finally {
        setMediaLoading(false);
      }
    },
    [slug, mediaLoadedSlug, mediaPool.length, messageApi]
  );

  /** 调用模型读取原件页面图片生成建议，只更新未被手工修改的字段。 */
  async function extract() {
    setBusy("extract");
    onBusyChange(true);
    try {
      const next = await extractProfileSuggestions(slug, scope);
      setSuggestions(next);
      mergeNonDirtyDrafts(profile, next, true);
      messageApi.success(
        `读图完成：公司信息 ${Object.keys(next.company).length} 项，产品 ${next.products.length} 款`
      );
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "读图提取失败");
    } finally {
      setBusy("");
      onBusyChange(false);
    }
  }

  /** 更新公司单个字段并标记为已修改，防止后台刷新覆盖。 */
  function updateCompanyField(
    key: CompanyKey,
    patch: Partial<ProfileTextFact>
  ) {
    setDirtyCompany((prev) => ({ ...prev, [key]: true }));
    setCompany((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  }

  /** 更新产品行草稿，标记脏状态并自动勾选该行，防止忘记勾选导致编辑丢失。 */
  const updateRow = useCallback(
    (slugKey: string, patch: Partial<RowDraft>) => {
      setDirtyRows((prev) => ({ ...prev, [slugKey]: true }));
      setRows((prev) => {
        const current = prev[slugKey] ?? { zh: "", en: "", source: "", specs: [] };
        return { ...prev, [slugKey]: { ...current, ...patch } };
      });
      setSelected((prev) =>
        prev.includes(slugKey) ? prev : [...prev, slugKey]
      );
    },
    []
  );

  /** 移除某款产品待保存队列中的指定参数条目。 */
  function removeQueuedSpec(slugKey: string, index: number) {
    setDirtyRows((prev) => ({ ...prev, [slugKey]: true }));
    setRows((prev) => {
      const current = prev[slugKey];
      if (!current) return prev;
      return {
        ...prev,
        [slugKey]: {
          ...current,
          specs: current.specs.filter((_, idx) => idx !== index),
        },
      };
    });
  }

  /** 撤销某款产品从核验图库临时选择的待保存图片。 */
  function clearManualPhoto(slugKey: string) {
    setRows((prev) => {
      const current = prev[slugKey];
      if (!current) return prev;
      const { manualPhoto: _removed, ...rest } = current;
      return { ...prev, [slugKey]: rest };
    });
  }

  /** 打开指定产品的「从核验图库选图」弹窗。 */
  function openMediaPicker(product: ProfileProductRow) {
    const existingPick = rowsRef.current[product.slug]?.manualPhoto;
    setMediaPickerFor(product);
    setMediaChoicePath(existingPick?.path ?? product.photo ?? "");
    setMediaChoiceSource(
      existingPick?.source ??
        sourceTemplateOptions[0]?.value ??
        "核验图库#人工选定"
    );
    setMediaRoleFilter("all");
    setMediaSearch("");
    void loadMediaPool(false);
  }

  /** 确认将图库选中的已核验图片绑定到该产品并自动勾选。 */
  function confirmMediaPick() {
    if (!mediaPickerFor || !mediaChoicePath) return;
    const sourceText = mediaChoiceSource.trim();
    if (sourceText.length < 3) {
      messageApi.warning("请填写至少 3 个字符的图片来源说明");
      return;
    }
    const chosenAsset = mediaPool.find((item) => item.path === mediaChoicePath);
    if (chosenAsset) {
      setPickedPreviewUrls((prev) => ({
        ...prev,
        [chosenAsset.path]: chosenAsset.preview_url,
      }));
    }
    updateRow(mediaPickerFor.slug, {
      manualPhoto: { path: mediaChoicePath, source: sourceText },
    });
    setMediaPickerFor(null);
  }

  /** 把手工填写的参数暂存到对应产品，并自动勾选该产品随“保存”一并提交。 */
  async function addSpec() {
    const values = await specForm.validateFields();
    if (!specFor) return;
    const currentSpecs = rowsRef.current[specFor.slug]?.specs ?? [];
    updateRow(specFor.slug, {
      specs: [
        ...currentSpecs,
        {
          label_zh: values.label_zh.trim(),
          label_en: values.label_en.trim(),
          value: values.value.trim(),
          ...(values.unit?.trim() ? { unit: values.unit.trim() } : {}),
          source: values.source.trim(),
        },
      ],
    });
    setSpecFor(null);
    specForm.resetFields();
  }

  /** 校验公司联系邮箱与电话格式，提交前与失焦后均提供明确中文提示。 */
  const companyErrors = useMemo((): Partial<Record<CompanyKey, string>> => {
    const current: Record<CompanyKey, string> = {
      legal_name: profile.company.legal_name,
      email: profile.company.email,
      phone: profile.company.phone,
    };
    const errs: Partial<Record<CompanyKey, string>> = {};
    for (const { key } of COMPANY_FIELDS) {
      const msg = validateCompanyField(
        key,
        company[key]?.value ?? "",
        current[key]
      );
      if (msg) errs[key] = msg;
    }
    return errs;
  }, [company, profile.company]);

  const hasCompanyValidationError = Object.keys(companyErrors).length > 0;

  /** 汇总变更：公司字段只提交改动过的值，产品提交勾选行、手工选图及暂存参数。 */
  const request = useMemo((): ProfileFactSaveRequest => {
    const current: Record<CompanyKey, string> = {
      legal_name: profile.company.legal_name,
      email: profile.company.email,
      phone: profile.company.phone,
    };
    const companyFacts: ProfileFactSaveRequest["company"] = {};
    for (const { key } of COMPANY_FIELDS) {
      const fact = company[key];
      if (fact && fact.value.trim() && fact.value.trim() !== current[key]) {
        companyFacts[key] = {
          value: fact.value.trim(),
          source: fact.source.trim(),
        };
      }
    }

    const products: ProfileFactSaveRequest["products"] = [];
    for (const p of profile.products) {
      const draft = rows[p.slug];
      if (!draft) continue;
      const hint = suggestedBySlug.get(p.slug);
      const picked = selected.includes(p.slug);
      const nameChanged =
        Boolean(draft.zh.trim()) &&
        Boolean(draft.en.trim()) &&
        (draft.zh.trim() !== p.name_zh ||
          draft.en.trim() !== p.name_en ||
          p.name_pending);
      const fact: ProfileFactSaveRequest["products"][number] = { slug: p.slug };
      if (picked && nameChanged) {
        fact.name = {
          zh: draft.zh.trim(),
          en: draft.en.trim(),
          source: draft.source.trim(),
        };
      }
      if (picked && hint?.attributes.length) {
        fact.attributes = hint.attributes;
      }
      if (picked && draft.manualPhoto) {
        fact.photo = {
          path: draft.manualPhoto.path,
          source: draft.manualPhoto.source.trim(),
        };
      } else if (picked && hint?.photo && !p.photo) {
        fact.photo = { path: hint.photo.path, source: hint.photo.source };
      }
      if (draft.specs.length) {
        fact.specs = draft.specs;
      }
      if (fact.name || fact.attributes || fact.photo || fact.specs) {
        products.push(fact);
      }
    }
    return { company: companyFacts, products };
  }, [company, rows, selected, profile, suggestedBySlug]);

  const pendingCount =
    Object.keys(request.company).length +
    request.products.reduce(
      (sum, p) =>
        sum +
        (p.name ? 1 : 0) +
        (p.attributes?.length ?? 0) +
        (p.photo ? 1 : 0) +
        (p.specs?.length ?? 0),
      0
    );

  const missingSource =
    Object.values(request.company).some((f) => Boolean(f && f.source.length < 3)) ||
    request.products.some(
      (p) =>
        Boolean(p.name && p.name.source.length < 3) ||
        Boolean(p.photo && p.photo.source.length < 3)
    );

  const hasDirtyEdits =
    Object.values(dirtyCompany).some(Boolean) ||
    Object.values(dirtyRows).some(Boolean) ||
    Object.values(rows).some(
      (r) => r.specs.length > 0 || Boolean(r.manualPhoto)
    );

  /** 保存后标记在下次档案刷新时重置草稿，并回调父组件刷新时间线与站点状态。 */
  async function save() {
    setTouchedCompany({ legal_name: true, email: true, phone: true });
    if (hasCompanyValidationError) {
      messageApi.warning("请先修正公司联系邮箱或电话格式后再保存");
      return;
    }
    setBusy("save");
    onBusyChange(true);
    try {
      const result = await saveProfileFacts(slug, request);
      resetOnNextProfileRef.current = true;
      setDirtyCompany({});
      setDirtyRows({});
      setRows((prev) =>
        Object.fromEntries(
          Object.entries(prev).map(([key, row]) => [
            key,
            { zh: row.zh, en: row.en, source: row.source, specs: [] },
          ])
        )
      );
      messageApi.success(
        `已写入 ${result.saved_fields} 项事实，消除 ${result.removed_gaps} 项待补；保存前的档案已自动备份`
      );
      onSaved(result);
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy("");
      onBusyChange(false);
    }
  }

  /** 显式放弃未保存草稿，恢复为当前服务端档案与读图建议状态。 */
  function discardDrafts() {
    applyFullReset(profile, suggestions);
    messageApi.info("已放弃未保存修改");
  }

  const missingProductsCount = useMemo(
    () => profile.products.filter(isProductMissingFacts).length,
    [profile.products]
  );

  const filteredProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    return profile.products.filter((p) => {
      if (onlyMissing && !isProductMissingFacts(p)) return false;
      if (!query) return true;
      const draft = rows[p.slug];
      return [
        p.sku,
        p.slug,
        p.name_zh,
        p.name_en,
        draft?.zh ?? "",
        draft?.en ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [profile.products, onlyMissing, productSearch, rows]);

  const filteredMediaItems = useMemo(() => {
    const query = mediaSearch.trim().toLowerCase();
    const currentSku = mediaPickerFor?.sku?.toLowerCase() ?? "";
    return mediaPool
      .filter((item) => {
        if (mediaRoleFilter !== "all" && item.source_role !== mediaRoleFilter) {
          return false;
        }
        if (!query) return true;
        return [item.label, item.path, item.related_sku ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .sort((a, b) => {
        const aMatch =
          currentSku && a.related_sku?.toLowerCase() === currentSku ? 1 : 0;
        const bMatch =
          currentSku && b.related_sku?.toLowerCase() === currentSku ? 1 : 0;
        return bMatch - aMatch;
      });
  }, [mediaPool, mediaRoleFilter, mediaSearch, mediaPickerFor]);

  const disabled = locked || Boolean(busy);
  const normalizedFocus = focusProductSku?.trim().toLowerCase() ?? "";

  return (
    <Card
      size="small"
      title={
        <Space size={8} wrap>
          <span>补充核验事实</span>
          {hasDirtyEdits ? <Tag color="processing">有未保存修改</Tag> : null}
        </Space>
      }
      extra={
        <Space size={8} wrap>
          {hasDirtyEdits ? (
            <Popconfirm
              title="放弃当前未保存修改？"
              description="将还原为档案中已保存的值和最近一次读图建议，不会影响已保存的数据。"
              okText="确认放弃"
              cancelText="保留编辑"
              onConfirm={discardDrafts}
              disabled={disabled}
            >
              <Button size="small" icon={<UndoOutlined />} disabled={disabled}>
                放弃修改
              </Button>
            </Popconfirm>
          ) : null}
          <Popconfirm
            title="AI 读图提取建议"
            description={
              <Space direction="vertical" size={6}>
                <span>
                  将读取本站上传原件的页面图片（1–5 分钟）。结果仅填充未手工修改的字段，需你确认后才会写入档案。
                </span>
                <Radio.Group
                  aria-label="读图范围"
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                >
                  <Space direction="vertical" size={2}>
                    {SCOPE_OPTIONS.map((o) => (
                      <Radio key={o.value} value={o.value}>
                        {o.label}
                      </Radio>
                    ))}
                  </Space>
                </Radio.Group>
              </Space>
            }
            okText="开始"
            cancelText="取消"
            onConfirm={() => void extract()}
            disabled={disabled}
          >
            <Button
              size="small"
              icon={<EyeOutlined />}
              loading={busy === "extract"}
              disabled={disabled && busy !== "extract"}
            >
              AI 读图提取建议
            </Button>
          </Popconfirm>
        </Space>
      }
    >
      <Space direction="vertical" size={14} style={{ width: "100%" }}>
        <div className="muted-text" style={{ fontSize: 12 }}>
          {suggestions
            ? `最近一次读图：${new Date(suggestions.generated_at).toLocaleString()} · ${suggestions.engine} · ${suggestions.calls} 次模型调用${
                suggestions.scope && suggestions.scope !== "all"
                  ? `（只重读了${suggestions.scope === "company" ? "公司信息" : "产品"}）`
                  : ""
              } · ${suggestions.actor}`
            : "还没有读图建议。也可以直接手工填写或从来源下拉中快选文档名，格式如「画册.pdf#p12」。"}{" "}
          修改任一产品名称、来源、配图或参数时会自动勾选该行，防止遗漏保存。
        </div>

        {suggestions?.warnings.length ? (
          <Alert
            type="warning"
            showIcon
            message={suggestions.warnings.join("；")}
          />
        ) : null}

        <Typography.Text strong>公司信息</Typography.Text>
        <Space direction="vertical" size={10} style={{ width: "100%" }}>
          {COMPANY_FIELDS.map(
            ({ key, label, placeholder, inputType, autoComplete }) => {
              const hint = suggestions?.company[key];
              const fact = company[key] ?? { value: "", source: "" };
              const fromAi =
                Boolean(hint) &&
                fact.value === hint?.value &&
                fact.source === hint?.source;
              const fieldError = companyErrors[key];
              const showFieldError = Boolean(
                fieldError && (touchedCompany[key] || dirtyCompany[key])
              );
              const changed =
                Boolean(fact.value.trim()) &&
                fact.value.trim() !== profile.company[key].trim();
              const sourceMissing = changed && fact.source.trim().length < 3;
              const errorId = `company-${key}-error`;

              return (
                <div key={key}>
                  <Space wrap align="center" style={{ width: "100%" }}>
                    <span style={{ display: "inline-block", inlineSize: 72 }}>
                      {label}
                    </span>
                    <Input
                      type={inputType}
                      autoComplete={autoComplete}
                      aria-label={label}
                      aria-invalid={showFieldError ? "true" : "false"}
                      aria-describedby={showFieldError ? errorId : undefined}
                      status={showFieldError ? "error" : undefined}
                      style={{ inlineSize: 280, maxWidth: "100%" }}
                      value={fact.value}
                      placeholder={placeholder}
                      onChange={(e) =>
                        updateCompanyField(key, { value: e.target.value })
                      }
                      onBlur={() =>
                        setTouchedCompany((prev) => ({ ...prev, [key]: true }))
                      }
                      disabled={disabled}
                      autoCorrect={key === "email" ? "off" : undefined}
                      autoCapitalize={key === "email" ? "none" : undefined}
                      spellCheck={key === "email" ? false : undefined}
                    />
                    <SourceTemplateInput
                      ariaLabel={`${label}来源`}
                      value={fact.source}
                      onChange={(next) =>
                        updateCompanyField(key, { source: next })
                      }
                      options={sourceTemplateOptions}
                      placeholder="来源，如 公司简介.pdf#p29"
                      status={sourceMissing ? "warning" : ""}
                      style={{ inlineSize: 270, maxWidth: "100%" }}
                      disabled={disabled}
                    />
                    {fromAi ? <Tag color="purple">AI 读图</Tag> : null}
                    {dirtyCompany[key] ? <Tag color="blue">已修改</Tag> : null}
                    {!hint && suggestions ? (
                      <span className="muted-text" style={{ fontSize: 12 }}>
                        读图未找到
                      </span>
                    ) : null}
                  </Space>
                  {showFieldError ? (
                    <div
                      id={errorId}
                      role="alert"
                      style={{
                        color: "#cf1322",
                        fontSize: 12,
                        marginTop: 4,
                        paddingInlineStart: 80,
                      }}
                    >
                      <CloseCircleOutlined style={{ marginInlineEnd: 4 }} />
                      {fieldError}
                    </div>
                  ) : null}
                </div>
              );
            }
          )}
        </Space>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            marginTop: 4,
          }}
        >
          <Typography.Text strong>
            产品核验事实（编辑名称、选图或补参数会自动勾选）
          </Typography.Text>
          <search
            aria-label="筛选待补充产品"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 10,
            }}
          >
            <Input
              allowClear
              size="small"
              aria-label="按款号或名称筛选产品"
              prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
              placeholder="按款号 (SKU) 或产品名搜索..."
              style={{ inlineSize: 230 }}
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <Space size={6}>
              <Switch
                size="small"
                checked={onlyMissing}
                onChange={setOnlyMissing}
                aria-label="仅看缺项产品"
              />
              <span style={{ fontSize: 12.5 }}>
                仅看缺项产品 ({missingProductsCount}/{profile.products.length})
              </span>
            </Space>
          </search>
        </div>

        <Table<ProfileProductRow>
          size="small"
          rowKey="slug"
          dataSource={filteredProducts}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          scroll={{ x: 1080 }}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: setSelected,
            preserveSelectedRowKeys: true,
            getCheckboxProps: () => ({ disabled }),
          }}
          locale={{
            emptyText: productSearch || onlyMissing
              ? "没有匹配当前筛选条件的产品"
              : "暂无产品记录",
          }}
          columns={[
            {
              title: "款号",
              dataIndex: "sku",
              width: 130,
              render: (sku: string, p) => {
                const isFocused =
                  Boolean(normalizedFocus) &&
                  (sku.toLowerCase() === normalizedFocus ||
                    p.slug.toLowerCase() === normalizedFocus);
                return (
                  <Space direction="vertical" size={4}>
                    <span className="mono-chip">{sku}</span>
                    {isFocused ? <Tag color="processing">当前定位</Tag> : null}
                  </Space>
                );
              },
            },
            {
              title: "名称（中 / 英）",
              width: 290,
              render: (_, p) => {
                const draft = rows[p.slug];
                const hint: Suggested | undefined = suggestedBySlug.get(p.slug);
                if (!draft) return null;
                return (
                  <Space direction="vertical" size={4} style={{ width: "100%" }}>
                    <Input
                      size="small"
                      aria-label={`${p.sku} 中文名`}
                      value={draft.zh}
                      onChange={(e) =>
                        updateRow(p.slug, { zh: e.target.value })
                      }
                      disabled={disabled}
                    />
                    <Input
                      size="small"
                      aria-label={`${p.sku} 英文名`}
                      value={draft.en}
                      onChange={(e) =>
                        updateRow(p.slug, { en: e.target.value })
                      }
                      disabled={disabled}
                    />
                    <Space size={4} wrap>
                      {p.name_pending ? (
                        <Tag color="orange">当前为占位名</Tag>
                      ) : (
                        <Tag color="green">已确认</Tag>
                      )}
                      {hint?.name &&
                      draft.zh === hint.name.zh &&
                      draft.en === hint.name.en ? (
                        <Tag color="purple">AI 读图</Tag>
                      ) : null}
                      {dirtyRows[p.slug] ? <Tag color="blue">已修改</Tag> : null}
                    </Space>
                  </Space>
                );
              },
            },
            {
              title: "名称来源",
              width: 210,
              render: (_, p) =>
                rows[p.slug] ? (
                  <SourceTemplateInput
                    size="small"
                    ariaLabel={`${p.sku} 名称来源`}
                    value={rows[p.slug].source}
                    onChange={(next) => updateRow(p.slug, { source: next })}
                    options={sourceTemplateOptions}
                    placeholder="选择或输入 文件名#页码"
                    style={{ width: "100%" }}
                    disabled={disabled}
                  />
                ) : null,
            },
            {
              title: "外观属性",
              width: 190,
              render: (_, p) => {
                const hint = suggestedBySlug.get(p.slug);
                return hint?.attributes.length ? (
                  <Space size={[4, 4]} wrap>
                    {hint.attributes.map((a) => (
                      <Tag key={a.key} title={a.en}>
                        {ATTRIBUTE_NAMES[a.key]}：{a.zh}
                      </Tag>
                    ))}
                  </Space>
                ) : (
                  <span className="muted-text">
                    {p.attributes ? `已有 ${p.attributes} 条` : "待补充"}
                  </span>
                );
              },
            },
            {
              title: "产品实拍图",
              width: 165,
              render: (_, p) => {
                const draft = rows[p.slug];
                const manualPhoto = draft?.manualPhoto;
                const suggestedPhoto = suggestedBySlug.get(p.slug)?.photo;
                const displayPath =
                  manualPhoto?.path ?? p.photo ?? suggestedPhoto?.path;
                const statusLabel = manualPhoto
                  ? "新选待保存"
                  : p.photo
                    ? "已有实拍"
                    : suggestedPhoto
                      ? "AI 建议"
                      : "缺实拍图";

                return (
                  <Space direction="vertical" size={4}>
                    {displayPath ? (
                      <ProductFactThumb
                        slug={slug}
                        sku={p.sku}
                        path={displayPath}
                        overrideUrl={pickedPreviewUrls[displayPath]}
                      />
                    ) : (
                      <Tag color="error">缺实拍图</Tag>
                    )}
                    <Space size={4} wrap>
                      <span className="muted-text" style={{ fontSize: 11.5 }}>
                        {statusLabel}
                      </span>
                      {manualPhoto ? (
                        <Button
                          type="link"
                          size="small"
                          style={{ padding: 0, fontSize: 11.5, blockSize: "auto" }}
                          onClick={() => clearManualPhoto(p.slug)}
                          disabled={disabled}
                        >
                          撤销
                        </Button>
                      ) : null}
                    </Space>
                    <Button
                      size="small"
                      icon={<PictureOutlined />}
                      onClick={() => openMediaPicker(p)}
                      disabled={disabled}
                    >
                      从核验图库选图
                    </Button>
                  </Space>
                );
              },
            },
            {
              title: "量化参数",
              width: 220,
              render: (_, p) => {
                const added = rows[p.slug]?.specs ?? [];
                return (
                  <Space direction="vertical" size={6} style={{ width: "100%" }}>
                    <span className="muted-text" style={{ fontSize: 12 }}>
                      已有 {p.specs} 条
                      {added.length ? ` · 待保存 ${added.length} 条` : ""}
                    </span>
                    {added.length > 0 ? (
                      <Space size={[4, 4]} wrap>
                        {added.map((spec, idx) => (
                          <Tooltip
                            key={`${spec.label_zh}-${spec.value}-${idx}`}
                            title={`${spec.label_en} · 来源：${spec.source}`}
                          >
                            <Tag
                              color="blue"
                              closable={!disabled}
                              onClose={(e) => {
                                e.preventDefault();
                                removeQueuedSpec(p.slug, idx);
                              }}
                            >
                              {spec.label_zh}：{spec.value}
                              {spec.unit ? ` ${spec.unit}` : ""}
                            </Tag>
                          </Tooltip>
                        ))}
                      </Space>
                    ) : null}
                    <Button
                      size="small"
                      icon={<PlusOutlined />}
                      onClick={() => {
                        setSpecFor(p);
                        specForm.setFieldsValue({
                          source: sourceTemplateOptions[0]?.value ?? "",
                        });
                      }}
                      disabled={disabled}
                    >
                      补参数
                    </Button>
                  </Space>
                );
              },
            },
          ]}
        />

        <Space wrap align="center">
          <Popconfirm
            title={`保存 ${pendingCount} 项核验事实？`}
            description="写入本站档案前会自动备份当前版本；保存后请在上方点击「生成候选并预览」让新内容生效。"
            okText="确认保存"
            cancelText="取消"
            onConfirm={() => void save()}
            disabled={
              disabled ||
              !pendingCount ||
              missingSource ||
              hasCompanyValidationError
            }
          >
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={busy === "save"}
              disabled={
                disabled ||
                !pendingCount ||
                missingSource ||
                hasCompanyValidationError
              }
            >
              保存选中的事实（{pendingCount} 项）
            </Button>
          </Popconfirm>
          {hasCompanyValidationError ? (
            <span role="alert" style={{ fontSize: 12, color: "#cf1322" }}>
              请修正公司联系邮箱或电话格式后再保存
            </span>
          ) : null}
          {missingSource ? (
            <span role="alert" style={{ fontSize: 12, color: "#cf1322" }}>
              每条修改的事实或选图都要填写至少 3 个字符的来源（如 文件名#页码）
            </span>
          ) : null}
        </Space>
      </Space>

      <Modal
        title={specFor ? `补参数：${specFor.sku}` : "补参数"}
        open={Boolean(specFor)}
        okText="加入待保存"
        cancelText="取消"
        onOk={() => void addSpec()}
        onCancel={() => {
          setSpecFor(null);
          specForm.resetFields();
        }}
        destroyOnHidden
      >
        <Form form={specForm} layout="vertical" preserve={false}>
          <Form.Item
            name="label_zh"
            label="参数名（中文）"
            rules={[{ required: true, message: "请填写中文参数名" }]}
          >
            <Input placeholder="如 克重 / 额定功率" />
          </Form.Item>
          <Form.Item
            name="label_en"
            label="参数名（英文）"
            rules={[{ required: true, message: "请填写英文参数名" }]}
          >
            <Input placeholder="如 Fabric weight / Rated Power" />
          </Form.Item>
          <Form.Item
            name="value"
            label="数值"
            rules={[
              {
                required: true,
                pattern: /\d/,
                message: "数值必须包含数字",
              },
            ]}
          >
            <Input placeholder="如 180 或 220-240" />
          </Form.Item>
          <Form.Item name="unit" label="单位（选填）">
            <Input placeholder="如 g/m² / kW / mm" />
          </Form.Item>
          <Form.Item
            name="source"
            label="资料来源"
            rules={[
              {
                required: true,
                min: 3,
                message: "请填写至少 3 个字符的来源（文件名#页码）",
              },
            ]}
          >
            <SourceTemplateInput
              ariaLabel="参数来源"
              options={sourceTemplateOptions}
              placeholder="选择或输入来源，如 规格书.pdf#p3"
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={
          mediaPickerFor
            ? `从核验图库选图 · ${mediaPickerFor.sku}`
            : "从核验图库选图"
        }
        open={Boolean(mediaPickerFor)}
        width={780}
        okText="选定此图（待保存）"
        cancelText="取消"
        okButtonProps={{
          disabled: !mediaChoicePath || mediaChoiceSource.trim().length < 3,
        }}
        onOk={confirmMediaPick}
        onCancel={() => setMediaPickerFor(null)}
        destroyOnHidden
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Space wrap size={8}>
              <Input
                allowClear
                size="small"
                prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
                placeholder="按文件名、标签或关联款号搜索..."
                style={{ inlineSize: 240 }}
                value={mediaSearch}
                onChange={(e) => setMediaSearch(e.target.value)}
              />
              <Segmented
                size="small"
                value={mediaRoleFilter}
                onChange={(val) =>
                  setMediaRoleFilter(
                    val as "all" | SiteMediaAssetItem["source_role"]
                  )
                }
                options={[
                  { value: "all", label: "全部" },
                  { value: "product", label: "产品图" },
                  { value: "factory", label: "工厂图" },
                  { value: "hero", label: "首屏图" },
                  { value: "raw", label: "原始素材" },
                ]}
              />
            </Space>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={mediaLoading}
              onClick={() => void loadMediaPool(true)}
            >
              刷新图库
            </Button>
          </div>

          <Space wrap align="center" style={{ width: "100%" }}>
            <Typography.Text strong style={{ fontSize: 12.5 }}>
              图片来源标注：
            </Typography.Text>
            <SourceTemplateInput
              size="small"
              ariaLabel="图片来源标注"
              value={mediaChoiceSource}
              onChange={setMediaChoiceSource}
              options={sourceTemplateOptions}
              placeholder="如 产品画册.pdf#p8 或 核验图库#人工选定"
              status={mediaChoiceSource.trim().length < 3 ? "warning" : ""}
              style={{ inlineSize: 320, maxWidth: "100%" }}
            />
            {mediaChoicePath ? (
              <Tag color="geekblue">{mediaChoicePath}</Tag>
            ) : (
              <span className="muted-text" style={{ fontSize: 12 }}>
                请在下方点选一张已核验实拍图
              </span>
            )}
          </Space>

          {mediaLoading ? (
            <Card loading size="small" />
          ) : filteredMediaItems.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="当前筛选下没有可选的已核验实拍图"
            />
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(156px, 1fr))",
                gap: 10,
                maxBlockSize: 380,
                overflowY: "auto",
                padding: 2,
              }}
            >
              {filteredMediaItems.map((item) => {
                const isPicked = mediaChoicePath === item.path;
                const isSameSku =
                  Boolean(mediaPickerFor?.sku) &&
                  item.related_sku?.toLowerCase() ===
                    mediaPickerFor?.sku.toLowerCase();
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => setMediaChoicePath(item.path)}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      padding: 8,
                      borderRadius: 8,
                      border: isPicked
                        ? "2px solid #4f46e5"
                        : "1px solid #e2e8f0",
                      background: isPicked ? "#eef2ff" : "#ffffff",
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                  >
                    <div
                      style={{
                        inlineSize: "100%",
                        aspectRatio: "4 / 3",
                        borderRadius: 6,
                        overflow: "hidden",
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                      }}
                    >
                      <img
                        src={item.preview_url}
                        alt={item.label}
                        loading="lazy"
                        style={{
                          inlineSize: "100%",
                          blockSize: "100%",
                          objectFit: "cover",
                          display: "block",
                        }}
                      />
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 500,
                        color: "#0f172a",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={item.label}
                    >
                      {item.label}
                    </div>
                    <Space size={4} wrap>
                      <Tag style={{ fontSize: 10.5, marginInlineEnd: 0 }}>
                        {MEDIA_ROLE_LABELS[item.source_role]}
                      </Tag>
                      {isSameSku ? (
                        <Tag
                          color="success"
                          style={{ fontSize: 10.5, marginInlineEnd: 0 }}
                        >
                          匹配款号
                        </Tag>
                      ) : item.related_sku ? (
                        <Tag
                          color="default"
                          style={{ fontSize: 10.5, marginInlineEnd: 0 }}
                        >
                          {item.related_sku}
                        </Tag>
                      ) : null}
                      {item.width > 0 && item.height > 0 ? (
                        <span className="muted-text" style={{ fontSize: 10.5 }}>
                          {item.width}×{item.height}
                        </span>
                      ) : null}
                    </Space>
                  </button>
                );
              })}
            </div>
          )}
        </Space>
      </Modal>
    </Card>
  );
}
