import type {
  AdminDashboardSummary,
  AgentArchitecturePayload,
  ApiResponse,
  BlueprintClonePreview,
  CreateSiteFromDossierInput,
  CreateSiteFromMaterialsInput,
  CreateTenantAccountInput,
  LoginParams,
  LoginResult,
  MaintenanceExecutionSummary,
  MaterialsParseResult,
  SessionProfile,
  SiteAuditPayload,
  SiteBuildRun,
  SiteInquiryCollection,
  SiteProductsPayload,
  SiteSupplementPayload,
  TemplateSiteCatalog,
  TenantAccountItem,
  TenantSiteItem,
  WorkspaceSnapshot,
  WorkspaceSyncResult,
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
): Promise<TenantSiteItem> {
  return requestAdmin<TenantSiteItem>("/api/admin/sites", {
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
): Promise<TenantSiteItem> {
  return requestAdmin<TenantSiteItem>("/api/admin/sites", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** 按受管文件 SHA-256 指纹增量同步目标工作区内的双态企业独立站工程。 */
export function ejectSiteRepo(
  slug: string,
  options: { force?: boolean } = {}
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

/** 获取站点最近一次建站总控记录（六类职责执行、返工与遗留问题）。 */
export function fetchSiteBuildRun(slug: string): Promise<SiteBuildRun> {
  return requestAdmin<SiteBuildRun>(
    `/api/admin/sites/${encodeURIComponent(slug)}/build-run`,
    { cache: "no-store" }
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
