import type {
  AdminDashboardSummary,
  AgentArchitecturePayload,
  ApiResponse,
  BlueprintClonePreview,
  CreateSiteFromDossierInput,
  CreateSiteFromMaterialsInput,
  CreateTenantAccountInput,
  DesignStudioSaveRequest,
  DesignStudioState,
  EnterpriseProfile,
  LoginParams,
  ProfileFactSaveRequest,
  ProfileFactSaveResult,
  ProfileExtractScope,
  ProfileFactSuggestions,
  LoginResult,
  MaintenanceExecutionSummary,
  CreateMaterialIntakeInput,
  MaterialIntakeAction,
  MaterialIntakeDetail,
  MaterialIntakeJob,
  MaterialIntakePreviewPayload,
  MaterialsParseResult,
  SessionProfile,
  SiteAuditPayload,
  SiteBuildRun, BuildDecision, BuildInspection, BuildJobReceipt, BuildPreview, BuildSubmit, BuildVersions, TaskItem,
  SiteInquiryCollection,
  SiteOptimizeHistory,
  SiteOptimizeRequest,
  SiteOptimizeTurn,
  SiteProductsPayload,
  SiteSupplementPayload,
  TemplateSiteCatalog,
  TenantAccountItem,
  TenantSiteItem,
  WorkspaceSnapshot,
  WorkspaceSyncResult, WorkspaceOperation,
  ReviewRequest,
  ReviewWorkspace,
  TaskAction,
  TaskCenter,
} from "@siteforge/contracts";

const TOKEN_STORAGE_KEY = "siteforge_admin_token";
const SELECTED_SITE_KEY = "siteforge_selected_site_slug";

/** 读取浏览器当前会话保存的后台访问令牌。 */
export function getStoredToken(): string {
  if (typeof window === "undefined") return "";
  return sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
}

/** 写入或清空后台访问令牌。 */
export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  if (token) {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

/** 读取当前选中的租户站点标识。 */
export function getSelectedSiteSlug(): string {
  if (typeof window === "undefined") return "";
  return sessionStorage.getItem(SELECTED_SITE_KEY) || "";
}

/** 切换当前工作台选中的租户站点并通知侧栏菜单同步。 */
export function setSelectedSiteSlug(slug: string): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(SELECTED_SITE_KEY, slug);
  window.dispatchEvent(new Event("siteforge-selected-site-changed"));
}

/** 保留状态码，便于工作区在授权变化时撤下缓存内容。 */
export class AdminRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** 统一携带 Bearer 令牌请求后台 `/api/admin/*` 接口并解包强类型响应。 */
async function requestAdmin<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  // FormData 必须由浏览器自动生成带 boundary 的 multipart 请求头。
  const isFormData =
    typeof FormData !== "undefined" && init.body instanceof FormData;
  if (!headers.has("Content-Type") && init.body && !isFormData) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(path, { ...init, headers });
  const payload = (await res.json().catch(() => ({
    code: -1,
    message: res.status === 413 ? "上传内容超过服务器限制" : "",
  }))) as ApiResponse<T>;
  if (!res.ok || payload.code !== 0) {
    if (res.status === 401 && token && token === getStoredToken()) {
      setStoredToken("");
      window.dispatchEvent(new Event("siteforge-session-ended"));
    }
    throw new AdminRequestError(payload.message || `请求失败 (${res.status})`, res.status);
  }
  return payload.data;
}

/** 提交账号密码登录后台控制台。 */
export function loginAdmin(params: LoginParams): Promise<LoginResult> {
  return requestAdmin<LoginResult>("/api/admin/auth/login", {
    method: "POST",
    body: JSON.stringify(params),
  });
}

/** 获取当前令牌的实时账号与站点授权信息。 */
export function fetchCurrentSession(): Promise<SessionProfile> {
  return requestAdmin<SessionProfile>("/api/admin/auth/me");
}

/** 退出登录并通知服务端销毁当前会话。 */
export async function logoutAdmin(): Promise<void> {
  try {
    await requestAdmin("/api/admin/auth/logout", { method: "POST" });
  } finally {
    setStoredToken("");
  }
}

/** 获取本站当前证据及最近一次分析或复核。 */
export function fetchReview(slug: string): Promise<ReviewWorkspace> {
  return requestAdmin<ReviewWorkspace>("/api/admin/sites/" + encodeURIComponent(slug) + "/review", { cache: "no-store" });
}

/** 按指定版本发起管理员已确认的任务。 */
export function startReview(slug: string, params: ReviewRequest): Promise<ReviewWorkspace> {
  return requestAdmin<ReviewWorkspace>("/api/admin/sites/" + encodeURIComponent(slug) + "/review", {
    method: "POST", body: JSON.stringify(params),
  });
}

/** 读取本站任务和最近一次服务检查，刷新时不触发探测。 */
export function fetchTaskCenter(slug: string): Promise<TaskCenter> {
  return requestAdmin<TaskCenter>("/api/admin/sites/" + encodeURIComponent(slug) + "/tasks", { cache: "no-store" });
}

/** 提交一次管理员操作，使用服务端返回的最新状态更新任务中心。 */
export function applyTaskAction(slug: string, input: TaskAction): Promise<TaskCenter> {
  return requestAdmin<TaskCenter>("/api/admin/sites/" + encodeURIComponent(slug) + "/tasks", {
    method: "POST", body: JSON.stringify(input),
  });
}

/** 读取本站三项工作的校验快照，不启动任务。 */
export function fetchWorkspace(slug: string): Promise<WorkspaceSnapshot> {
  return requestAdmin<WorkspaceSnapshot>(`/api/admin/sites/${encodeURIComponent(slug)}/workspace`);
}

/** 获取管理总览统计与授权站点汇总。 */
export function fetchDashboard(): Promise<AdminDashboardSummary> {
  return requestAdmin<AdminDashboardSummary>("/api/admin/dashboard");
}

/** 获取当前账号可访问的站点列表。 */
export function fetchSites(): Promise<TenantSiteItem[]> {
  return requestAdmin<TenantSiteItem[]>("/api/admin/sites");
}

/** 根据模板与企业资料自动化生成并开通新独立站。 */
export function createSite(
  input: CreateSiteFromDossierInput
): Promise<TenantSiteItem | BuildJobReceipt> {
  return requestAdmin<TenantSiteItem | BuildJobReceipt>("/api/admin/sites", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** 上传公司资料文件与手动粘贴文本，返回待核对的资料草稿。 */
export function parseMaterials(
  files: File[],
  manualText?: string
): Promise<MaterialsParseResult> {
  const body = new FormData();
  files.forEach((file) => body.append("files", file, file.name));
  if (manualText?.trim()) body.append("manual_text", manualText);
  return requestAdmin<MaterialsParseResult>("/api/admin/materials", {
    method: "POST",
    body,
  });
}

/** 以核对后的公司资料与模板站点设计生成并开通新独立站。 */
export function createSiteFromMaterials(
  input: CreateSiteFromMaterialsInput
): Promise<TenantSiteItem | BuildJobReceipt> {
  return requestAdmin<TenantSiteItem | BuildJobReceipt>("/api/admin/sites", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** 按受管文件 SHA-256 指纹增量同步目标工作区内的双态企业独立站工程。 */
export function ejectSiteRepo(
  slug: string,
  options: WorkspaceOperation = { action: "export" }
): Promise<WorkspaceSyncResult> {
  return requestAdmin<WorkspaceSyncResult>(
    `/api/admin/sites/${encodeURIComponent(slug)}/eject`,
    {
      method: "POST",
      body: JSON.stringify(options),
    }
  );
}

/** 获取按六大维度整理并排名的标杆模板站库。 */
export function fetchTemplateSites(params?: {
  dimension?: string;
  keyword?: string;
}): Promise<TemplateSiteCatalog> {
  const qs = new URLSearchParams();
  if (params?.dimension) qs.set("dimension", params.dimension);
  if (params?.keyword) qs.set("q", params.keyword);
  const query = qs.toString();
  return requestAdmin<TemplateSiteCatalog>(
    `/api/admin/templates${query ? `?${query}` : ""}`
  );
}

/** 获取当前多 Agent 协作架构清单与脱敏实时接入状态。 */
export function fetchAgentArchitecture(): Promise<AgentArchitecturePayload> {
  return requestAdmin<AgentArchitecturePayload>("/api/admin/agents", {
    cache: "no-store",
  });
}

/** 逆向抓取参考网站蓝图与区块映射关系。 */
export function cloneReferenceBlueprint(
  referenceUrl: string
): Promise<BlueprintClonePreview> {
  return requestAdmin<BlueprintClonePreview>("/api/admin/blueprint/clone", {
    method: "POST",
    body: JSON.stringify({ reference_url: referenceUrl }),
  });
}

/** 获取站点建站时生成的待补充资料。 */
export function fetchSiteSupplement(slug: string): Promise<SiteSupplementPayload> {
  return requestAdmin<SiteSupplementPayload>(
    `/api/admin/sites/${encodeURIComponent(slug)}/supplement`
  );
}

/** 获取站点最近一次建站总控记录（七类职责执行、返工与遗留问题）。 */
export function fetchSiteBuildRun(slug: string): Promise<SiteBuildRun> {
  return requestAdmin<SiteBuildRun>(
    `/api/admin/sites/${encodeURIComponent(slug)}/build-run`,
    { cache: "no-store" }
  );
}

/** 获取站点企业画像：公司信息、证据覆盖、版式配色与最近一次建站过程。 */
export function fetchEnterpriseProfile(slug: string): Promise<EnterpriseProfile> {
  return requestAdmin<EnterpriseProfile>(
    `/api/admin/sites/${encodeURIComponent(slug)}/profile`,
    { cache: "no-store" }
  );
}

/** 管理员按企业画像重新跑完整七类职责建站。 */
export function rebuildSiteFromProfile(slug: string, input: BuildSubmit = {}) {
  return requestAdmin<SiteBuildRun | BuildJobReceipt>(
    "/api/admin/sites/" + encodeURIComponent(slug) + "/build-run",
    { method: "POST", body: JSON.stringify(input) }
  );
}

/** 按站点隔离历史、任务查询和审批操作。 */
function versionsPath(slug: string) {
  return "/api/admin/sites/" + encodeURIComponent(slug) + "/build-versions";
}

/** 读取候选历史及当前发布指针。 */
export function fetchBuildVersions(slug: string) {
  return requestAdmin<BuildVersions>(versionsPath(slug), { cache: "no-store" });
}

/** 读取本次运行的阶段、质量证据和返工记录。 */
export function fetchBuildInspection(slug: string, id: string) {
  return requestAdmin<BuildInspection>(versionsPath(slug) + "?run=" + encodeURIComponent(id), { cache: "no-store" });
}

/** 新建站点在注册前也能按任务编号读取进度。 */
export function fetchBuildTask(slug: string, id: string) {
  return requestAdmin<TaskItem>(versionsPath(slug) + "?task=" + encodeURIComponent(id), { cache: "no-store" });
}

/** 建立仅供指定版本浏览的临时授权。 */
export function authorizePreview(slug: string, id: string) {
  return requestAdmin<BuildPreview>(versionsPath(slug), {
    method: "POST", body: JSON.stringify({ action: "preview", run_id: id }),
  });
}

/** 提交经过二次确认的审批操作，或启动浏览器复验。 */
export function decideBuildVersion(slug: string, action: Exclude<BuildDecision["action"], "preview">, run_id: string) {
  return requestAdmin<BuildVersions>(versionsPath(slug), { method: "POST", body: JSON.stringify({ action, run_id }) });
}

/** 获取站点对话优化记录。 */
export function fetchOptimizeHistory(slug: string): Promise<SiteOptimizeHistory> {
  return requestAdmin<SiteOptimizeHistory>(
    `/api/admin/sites/${encodeURIComponent(slug)}/optimize`,
    { cache: "no-store" }
  );
}

/** 发送一句话调整站点版式与配色。 */
export function sendOptimizeMessage(slug: string, input: SiteOptimizeRequest): Promise<{ turn: SiteOptimizeTurn; history: SiteOptimizeHistory }> {
  return requestAdmin<{ turn: SiteOptimizeTurn; history: SiteOptimizeHistory }>(
    `/api/admin/sites/${encodeURIComponent(slug)}/optimize`,
    { method: "POST", body: JSON.stringify(input) }
  );
}

/** 撤销最近一次对话改动。 */
export function undoOptimizeChange(slug: string): Promise<{ turn: SiteOptimizeTurn; history: SiteOptimizeHistory }> {
  return requestAdmin<{ turn: SiteOptimizeTurn; history: SiteOptimizeHistory }>(
    `/api/admin/sites/${encodeURIComponent(slug)}/optimize/undo`,
    { method: "POST" }
  );
}

/** 读取可视化设计台状态并续签当前隔离候选预览凭证。 */
export function fetchDesignStudio(slug: string): Promise<DesignStudioState> {
  return requestAdmin<DesignStudioState>(
    `/api/admin/sites/${encodeURIComponent(slug)}/design-studio`,
    { cache: "no-store" }
  );
}

/** 保存可视化设计台草稿并生成新的隔离候选。 */
export function saveDesignStudio(
  slug: string,
  input: DesignStudioSaveRequest
): Promise<{
  state: DesignStudioState;
  candidate_run_id: string;
  score_before: number;
  score_after: number;
}> {
  return requestAdmin(
    `/api/admin/sites/${encodeURIComponent(slug)}/design-studio`,
    { method: "PUT", body: JSON.stringify(input) }
  );
}

/** 撤销最近一次可视化设计台保存。 */
export function undoDesignStudio(
  slug: string
): Promise<{ state: DesignStudioState; candidate_run_id: string }> {
  return requestAdmin(
    `/api/admin/sites/${encodeURIComponent(slug)}/design-studio`,
    { method: "POST", body: JSON.stringify({ action: "undo" }) }
  );
}

/** 获取最近一次读图提取的待确认建议，没有时为 null。 */
export function fetchProfileSuggestions(slug: string): Promise<ProfileFactSuggestions | null> {
  return requestAdmin<ProfileFactSuggestions | null>(
    `/api/admin/sites/${encodeURIComponent(slug)}/profile/suggestions`,
    { cache: "no-store" }
  );
}

/** 让模型读取本站原件页面图片，按范围生成补充事实建议。 */
export function extractProfileSuggestions(slug: string, scope: ProfileExtractScope = "all"): Promise<ProfileFactSuggestions> {
  return requestAdmin<ProfileFactSuggestions>(
    `/api/admin/sites/${encodeURIComponent(slug)}/profile/suggestions`,
    { method: "POST", body: JSON.stringify({ scope }) }
  );
}

/** 保存管理员确认或手工填写的补充事实。 */
export function saveProfileFacts(slug: string, input: ProfileFactSaveRequest): Promise<ProfileFactSaveResult> {
  return requestAdmin<ProfileFactSaveResult>(
    `/api/admin/sites/${encodeURIComponent(slug)}/profile/facts`,
    { method: "POST", body: JSON.stringify(input) }
  );
}

/** 获取指定站点的核验产品列表与量化规格参数。 */
export function fetchSiteProducts(slug: string): Promise<SiteProductsPayload> {
  return requestAdmin<SiteProductsPayload>(
    `/api/admin/sites/${encodeURIComponent(slug)}/products`
  );
}

/** 分页获取指定站点的精确询盘列表。 */
export function fetchSiteInquiries(
  slug: string,
  params: { keyword?: string; page?: number; page_size?: number }
): Promise<SiteInquiryCollection> {
  const qs = new URLSearchParams();
  if (params.keyword) qs.set("keyword", params.keyword);
  if (params.page) qs.set("page", String(params.page));
  if (params.page_size) qs.set("page_size", String(params.page_size));
  return requestAdmin<SiteInquiryCollection>(
    `/api/admin/sites/${encodeURIComponent(slug)}/inquiries?${qs.toString()}`
  );
}

/** 对指定站点或页面 URL 运行 6 层 SEO & GEO 联合审计。 */
export function runSiteAudit(
  slug: string,
  targetUrl?: string
): Promise<SiteAuditPayload> {
  return requestAdmin<SiteAuditPayload>(
    `/api/admin/sites/${encodeURIComponent(slug)}/audit`,
    {
      method: "POST",
      body: JSON.stringify(targetUrl ? { target_url: targetUrl } : {}),
    }
  );
}

/** 只读上次巡检结果，进入页面时不触发写操作。 */
export function fetchMaintenanceSnapshot(slug: string): Promise<MaintenanceExecutionSummary | null> {
  return requestAdmin<MaintenanceExecutionSummary | null>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintain`
  );
}

/** 手动检查站内链接和语言回链，并更新 FAQ 草稿。 */
export function runSiteMaintenance(
  slug: string
): Promise<MaintenanceExecutionSummary> {
  return requestAdmin<MaintenanceExecutionSummary>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintain`,
    { method: "POST" }
  );
}

/** 审核通过单条 FAQ 草案并同步发布到站点。 */
export function approveSiteFaqDraft(
  slug: string,
  draftId: string
): Promise<MaintenanceExecutionSummary> {
  return requestAdmin<MaintenanceExecutionSummary>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintain`,
    {
      method: "PUT",
      body: JSON.stringify({ draft_id: draftId }),
    }
  );
}

/** 获取全部账号与站点授权列表。 */
export function fetchTenantAccounts(): Promise<TenantAccountItem[]> {
  return requestAdmin<TenantAccountItem[]>("/api/admin/accounts");
}

/** 创建新的租户子账号并分配站点。 */
export function createTenantAccount(
  input: CreateTenantAccountInput
): Promise<TenantAccountItem> {
  return requestAdmin<TenantAccountItem>("/api/admin/accounts", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** 更新指定租户子账号的授权站点列表。 */
export function updateAccountSites(
  id: number,
  assignedSites: string[]
): Promise<TenantAccountItem> {
  return requestAdmin<TenantAccountItem>(`/api/admin/accounts/${id}`, {
    method: "PUT",
    body: JSON.stringify({ assigned_sites: assignedSites }),
  });
}

/** 删除指定租户子账号。 */
export function removeTenantAccount(id: number): Promise<{ deleted: boolean }> {
  return requestAdmin<{ deleted: boolean }>(`/api/admin/accounts/${id}`, {
    method: "DELETE",
  });
}

/** 获取当前管理员最近的异步资料预处理与可读目录工作区列表。 */
export function fetchMaterialIntakes(): Promise<MaterialIntakeJob[]> {
  return requestAdmin<MaterialIntakeJob[]>("/api/admin/materials/intakes", {
    cache: "no-store",
  });
}

/** 创建异步资料预处理工作区会话（支持 ~200 MB 压缩包流式直传）。 */
export function createMaterialIntake(
  input: CreateMaterialIntakeInput
): Promise<MaterialIntakeJob> {
  return requestAdmin<MaterialIntakeJob>("/api/admin/materials/intakes", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/**
 * 使用 XMLHttpRequest 流式上传单个大体积文件至工作区，
 * 实时回调已传输字节进度，服务端流式直写磁盘不占用 FormData 堆内存。
 */
export function uploadMaterialIntakeFile(
  intakeId: string,
  file: File,
  onProgress?: (loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal
): Promise<MaterialIntakeJob> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const url = `/api/admin/materials/intakes/${encodeURIComponent(intakeId)}/upload?name=${encodeURIComponent(file.name)}`;
    xhr.open("PUT", url, true);
    const token = getStoredToken();
    if (token) {
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    }
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");

    xhr.upload.onprogress = (event) => {
      const total = event.lengthComputable && event.total > 0 ? event.total : file.size;
      onProgress?.(event.loaded, total);
    };

    const handleAbort = () => {
      xhr.abort();
      reject(new AdminRequestError("已取消文件上传", 499));
    };
    if (signal) {
      if (signal.aborted) {
        handleAbort();
        return;
      }
      signal.addEventListener("abort", handleAbort, { once: true });
    }

    xhr.onload = () => {
      signal?.removeEventListener("abort", handleAbort);
      let payload: ApiResponse<MaterialIntakeJob> | null = null;
      try {
        payload = JSON.parse(xhr.responseText) as ApiResponse<MaterialIntakeJob>;
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload && payload.code === 0) {
        resolve(payload.data);
        return;
      }
      if (xhr.status === 401 && token && token === getStoredToken()) {
        setStoredToken("");
        window.dispatchEvent(new Event("siteforge-session-ended"));
      }
      reject(
        new AdminRequestError(
          payload?.message ||
            (xhr.status === 413 ? "上传资料体积超出上限" : `上传失败 (${xhr.status})`),
          xhr.status || 500
        )
      );
    };

    xhr.onerror = () => {
      signal?.removeEventListener("abort", handleAbort);
      reject(new AdminRequestError("网络异常导致文件流上传中断", 0));
    };

    xhr.send(file);
  });
}

/** 查询工作区实时进度、标准化目录树与增量执行事件流。 */
export function fetchMaterialIntakeDetail(
  intakeId: string,
  afterSeq = 0
): Promise<MaterialIntakeDetail> {
  const qs = afterSeq > 0 ? `?after_seq=${afterSeq}` : "";
  return requestAdmin<MaterialIntakeDetail>(
    `/api/admin/materials/intakes/${encodeURIComponent(intakeId)}${qs}`,
    { cache: "no-store" }
  );
}

/** 执行工作区阶段控制：启动后台标准化（start）、确认所选目录提取草稿（confirm）或取消任务（cancel）。 */
export function actMaterialIntake(
  intakeId: string,
  action: MaterialIntakeAction
): Promise<MaterialIntakeDetail> {
  return requestAdmin<MaterialIntakeDetail>(
    `/api/admin/materials/intakes/${encodeURIComponent(intakeId)}`,
    {
      method: "POST",
      body: JSON.stringify(action),
    }
  );
}

/** 读取可读目录树节点的 Markdown 正文、CSV 数据表抽样与提取图片清单。 */
export function fetchMaterialIntakePreview(
  intakeId: string,
  targetPath: string
): Promise<MaterialIntakePreviewPayload> {
  return requestAdmin<MaterialIntakePreviewPayload>(
    `/api/admin/materials/intakes/${encodeURIComponent(intakeId)}/preview?path=${encodeURIComponent(targetPath)}`,
    { cache: "no-store" }
  );
}

/** 按 Bearer 令牌安全拉取工作区内提取图片并生成本地 Blob 预览地址。 */
export async function fetchMaterialIntakeMediaBlobUrl(
  intakeId: string,
  mediaPath: string,
  signal?: AbortSignal
): Promise<string> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(
    `/api/admin/materials/intakes/${encodeURIComponent(intakeId)}/media?path=${encodeURIComponent(mediaPath)}`,
    { headers, signal, cache: "force-cache" }
  );
  if (!res.ok) {
    throw new AdminRequestError(`加载图片失败 (${res.status})`, res.status);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
