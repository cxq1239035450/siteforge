import type {
  AdminDashboardSummary,
  AgentArchitecturePayload,
  ApiResponse,
  ArticleCreateRequest,
  ArticleGenerateRequest,
  ArticleMutationResponse,
  ArticlePublishAction,
  ArticleTopicSuggestion,
  ArticleUpdateRequest,
  BuildReadiness,
  ChangeOwnPasswordRequest,
  CreateSiteFromDossierInput,
  CreateSiteFromMaterialsInput,
  CreateTenantAccountInput,
  DeleteSiteResult,
  DesignStudioSaveRequest,
  DesignStudioState,
  EnterpriseProfile,
  FaqDraftProposalItem,
  ForgeEditRequest,
  ForgeEditResponse,
  InquiryStatus,
  InquiryToFaqRequest,
  InquiryUpdateRequest,
  LoginParams,
  ProfileFactSaveRequest,
  ProfileFactSaveResult,
  ProfileExtractScope,
  ProfileFactSuggestions,
  LoginResult,
  MaintenanceAction,
  MaintenanceCopilotCommandRequest,
  MaintenanceCopilotCommandResponse,
  OperationsWallChatRequest,
  OperationsWallChatResponse,
  OperationsWallOrder,
  OperationsWallBatchRequest,
  OperationsWallAcknowledge,
  OperationsWallOrderRequest,
  MaintenanceCopilotStateResponse,
  MaintenanceExecutionSummary,
  CreateMaterialIntakeInput,
  MaterialIntakeAction,
  MaterialIntakeDetail,
  MaterialIntakeJob,
  MaterialIntakePreviewPayload,
  MaterialsParseResult,
  SeoFixApplyResult,
  SeoFixOverride,
  SeoFixWorkspaceResponse,
  SelfOperateAction,
  SelfOperateWorkspace,
  SessionProfile,
  SiteAnalyticsDashboardResponse,
  SiteArticle,
  SiteArticlesWorkspaceResponse,
  SiteAuditPayload,
  SiteBuildRun, BuildDecision, BuildInspection, BuildJobReceipt, BuildPreview, BuildSubmit, BuildVersions, TaskItem,
  SiteInquiryCollection,
  SiteInquiryItem,
  SiteMediaPoolResponse,
  SiteOptimizeHistory,
  SiteOptimizeRequest,
  SiteOptimizeResult,
  SiteOptimizeTurn,
  SiteProductsPayload,
  SiteSupplementPayload,
  TenantAccountItem,
  TenantSiteItem,
  UpdateAccountRequest,
  UpdateBotPolicyRequest,
  WebDesignArchitectRequest,
  WebDesignArchitecture,
  WorkspaceSnapshot,
  WorkspaceSyncResult, WorkspaceOperation,
  ReviewRequest,
  ReviewWorkspace,
  TaskAction,
  TaskCenter,
} from "@siteforge/contracts";

/** 浏览器保存后台访问令牌的存储键名。 */
export const TOKEN_STORAGE_KEY = "siteforge_admin_token";

/** 浏览器保存当前工作区选中站点标识的存储键名。 */
export const SELECTED_SITE_STORAGE_KEY = "siteforge_selected_site_slug";

/** 后台登录参数：支持在账号密码对象中附带持久化选项。 */
export interface LoginAdminParams extends LoginParams {
  remember?: boolean;
}

/** 当前登录账号自助修改个人密码的响应结果。 */
export interface ChangeOwnPasswordResult {
  updated: boolean;
  revoked_other_sessions: number;
}

/** 站点询盘列表的多维筛选与分页查询参数。 */
export interface SiteInquiriesQueryParams {
  keyword?: string;
  status?: InquiryStatus | "";
  locale?: string;
  page?: number;
  page_size?: number;
}

/** 站点询盘导出 CSV 的筛选参数。 */
export interface SiteInquiriesExportParams {
  keyword?: string;
  status?: InquiryStatus | string;
  locale?: string;
}

/** 将买家询盘转化为维护飞轮待审 FAQ 草案的响应结果。 */
export interface ConvertInquiryToFaqResult {
  draft_id: string;
  proposal: FaqDraftProposalItem;
  inquiry: SiteInquiryItem;
}

/** 发起智能复核的请求参数，支持可选强制重启旧版进行中复核任务。 */
export interface StartReviewParams extends ReviewRequest {
  force_restart?: boolean;
}

/** 删除指定独立站文章后的响应结果。 */
export interface DeleteSiteArticleResult {
  deleted: boolean;
  id: string;
  live_updated: boolean;
  published_release_id?: string;
}

/** 读取浏览器保存的后台访问令牌（优先当前会话，再回退持久化存储）。 */
export function getStoredToken(): string {
  if (typeof window === "undefined") return "";
  try {
    const sessionToken = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (sessionToken) return sessionToken;
  } catch {
    // 忽略受限环境下的存储读取异常
  }
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

/** 写入或清空后台访问令牌；remember 为真时持久化到 localStorage，否则仅保存在当前会话。 */
export function setStoredToken(token: string, remember = false): void {
  if (typeof window === "undefined") return;
  if (!token) {
    try {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // 忽略受限环境下的存储清理异常
    }
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // 忽略受限环境下的存储清理异常
    }
    return;
  }
  if (remember) {
    try {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // 忽略受限环境下的存储清理异常
    }
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } catch {
      try {
        sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
      } catch {
        // 忽略受限环境下的存储写入异常
      }
    }
    return;
  }
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // 忽略受限环境下的存储清理异常
  }
  try {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // 忽略受限环境下的存储写入异常
  }
}

/** 读取当前选中的租户站点标识。 */
export function getSelectedSiteSlug(): string {
  if (typeof window === "undefined") return "";
  try {
    return sessionStorage.getItem(SELECTED_SITE_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

/** 清空浏览器保存的当前工作区站点选择记录并通知界面同步。 */
export function clearSelectedSiteStorage(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(SELECTED_SITE_STORAGE_KEY);
  } catch {
    // 忽略受限环境下的存储清理异常
  }
  try {
    localStorage.removeItem(SELECTED_SITE_STORAGE_KEY);
  } catch {
    // 忽略受限环境下的存储清理异常
  }
  window.dispatchEvent(new Event("siteforge-selected-site-changed"));
}

/** 切换当前工作台选中的租户站点并通知侧栏菜单同步。 */
export function setSelectedSiteSlug(slug: string): void {
  if (typeof window === "undefined") return;
  try {
    if (slug) {
      sessionStorage.setItem(SELECTED_SITE_STORAGE_KEY, slug);
    } else {
      sessionStorage.removeItem(SELECTED_SITE_STORAGE_KEY);
    }
  } catch {
    // 忽略受限环境下的存储写入异常
  }
  window.dispatchEvent(new Event("siteforge-selected-site-changed"));
}

/** 保留状态码，便于工作区在授权变化时撤下缓存内容。 */
export class AdminRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** 令牌失效时统一清空本地凭证与站点选择，并通知控制台退出当前工作区。 */
function handleUnauthorizedSession(): void {
  setStoredToken("");
  clearSelectedSiteStorage();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("siteforge-session-ended"));
  }
}

/** 从响应头解析安全的文件名，缺失或非法时回退至默认文件名。 */
function resolveDownloadFilename(
  contentDisposition: string | null,
  fallbackFilename: string
): string {
  if (!contentDisposition) return fallbackFilename;
  const match = contentDisposition.match(/filename="([^"]+)"/i);
  const candidate = match?.[1]?.trim();
  if (!candidate || /[/\\]/.test(candidate)) return fallbackFilename;
  return candidate;
}

/** 携带 Bearer 令牌请求二进制或 CSV 文件响应并触发浏览器本地保存。 */
async function downloadAuthenticatedFile(
  path: string,
  fallbackFilename: string
): Promise<void> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(path, {
    method: "GET",
    headers,
    cache: "no-store",
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as
      | Partial<ApiResponse<unknown>>
      | null;
    if (res.status === 401 && token && token === getStoredToken()) {
      handleUnauthorizedSession();
    }
    throw new AdminRequestError(
      payload?.message || `下载失败 (${res.status})`,
      res.status
    );
  }
  const blob = await res.blob();
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const filename = resolveDownloadFilename(
    res.headers.get("Content-Disposition"),
    fallbackFilename
  );
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

/** 统一携带 Bearer 令牌请求后台 `/api/admin/*` 接口并解包强类型响应。 */
export async function requestAdmin<T>(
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
      handleUnauthorizedSession();
    }
    throw new AdminRequestError(payload.message || `请求失败 (${res.status})`, res.status);
  }
  return payload.data;
}

/** 提交账号密码登录后台控制台，并按 remember 选项将访问令牌写入会话或持久化存储。 */
export function loginAdmin(
  params: LoginAdminParams,
  remember?: boolean
): Promise<LoginResult>;
export function loginAdmin(
  username: string,
  password: string,
  remember?: boolean
): Promise<LoginResult>;
export async function loginAdmin(
  paramsOrUsername: LoginAdminParams | string,
  passwordOrRemember?: string | boolean,
  rememberArg?: boolean
): Promise<LoginResult> {
  const username =
    typeof paramsOrUsername === "string"
      ? paramsOrUsername
      : paramsOrUsername.username;
  const password =
    typeof paramsOrUsername === "string"
      ? typeof passwordOrRemember === "string"
        ? passwordOrRemember
        : ""
      : paramsOrUsername.password;
  const remember =
    typeof paramsOrUsername === "string"
      ? Boolean(rememberArg)
      : Boolean(
          typeof passwordOrRemember === "boolean"
            ? passwordOrRemember
            : paramsOrUsername.remember
        );

  const result = await requestAdmin<LoginResult>("/api/admin/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  if (result.access_token) {
    setStoredToken(result.access_token, remember);
  }
  return result;
}

/** 获取当前令牌的实时账号与站点授权信息。 */
export function fetchCurrentSession(): Promise<SessionProfile> {
  return requestAdmin<SessionProfile>("/api/admin/auth/me", {
    cache: "no-store",
  });
}

/** 当前登录账号自助修改个人密码，保留当前会话并撤销本人其他设备会话。 */
export function changeOwnPassword(
  payload: ChangeOwnPasswordRequest
): Promise<ChangeOwnPasswordResult> {
  return requestAdmin<ChangeOwnPasswordResult>("/api/admin/auth/password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** 退出登录并通知服务端销毁当前会话，即使网络异常也必定清理本地凭证与站点选择。 */
export async function logoutAdmin(): Promise<void> {
  try {
    await requestAdmin("/api/admin/auth/logout", { method: "POST" });
  } catch {
    // 忽略网络或服务端异常，确保前端退出流程不会阻塞用户
  } finally {
    setStoredToken("");
    clearSelectedSiteStorage();
  }
}

/** 获取本站当前证据及最近一次分析或复核。 */
export function fetchReview(slug: string): Promise<ReviewWorkspace> {
  return requestAdmin<ReviewWorkspace>("/api/admin/sites/" + encodeURIComponent(slug) + "/review", { cache: "no-store" });
}

/** 按指定版本发起管理员已确认的复核任务，可选强制取消并重启旧版复核。 */
export function startReview(
  slug: string,
  params: StartReviewParams
): Promise<ReviewWorkspace> {
  return requestAdmin<ReviewWorkspace>("/api/admin/sites/" + encodeURIComponent(slug) + "/review", {
    method: "POST",
    body: JSON.stringify(params),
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
  return requestAdmin<WorkspaceSnapshot>(
    `/api/admin/sites/${encodeURIComponent(slug)}/workspace`,
    { cache: "no-store" }
  );
}

/** 获取管理总览统计与授权站点汇总。 */
export function fetchDashboard(): Promise<AdminDashboardSummary> {
  return requestAdmin<AdminDashboardSummary>("/api/admin/dashboard", {
    cache: "no-store",
  });
}

/** 获取当前账号可访问的站点列表。 */
export function fetchSites(): Promise<TenantSiteItem[]> {
  return requestAdmin<TenantSiteItem[]>("/api/admin/sites", {
    cache: "no-store",
  });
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

/** 管理员永久删除指定企业站点工作区、域名注册及租户授权引用。 */
export function deleteSite(slug: string): Promise<DeleteSiteResult> {
  return requestAdmin<DeleteSiteResult>(
    `/api/admin/sites/${encodeURIComponent(slug)}`,
    {
      method: "DELETE",
    }
  );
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

/** 下载当前已审核发布正式版本的独立部署工程 ZIP 压缩包。 */
export function downloadEjectZip(slug: string, forgeRunId?: string): Promise<void> {
  return downloadAuthenticatedFile(
    `/api/admin/sites/${encodeURIComponent(slug)}/eject/download` + (forgeRunId ? "?forge_run_id=" + encodeURIComponent(forgeRunId) : ""),
    `${slug}-standalone.zip`
  );
}

/** 呼叫首席网页设计师 Agent 实时构思整站视觉方向、精简导航与异构首页区块编排。 */
export function architectSiteDesign(
  input: WebDesignArchitectRequest
): Promise<WebDesignArchitecture> {
  return requestAdmin<WebDesignArchitecture>("/api/admin/designer/architect", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** 获取当前多 Agent 协作架构清单与脱敏实时接入状态。 */
export function fetchAgentArchitecture(): Promise<AgentArchitecturePayload> {
  return requestAdmin<AgentArchitecturePayload>("/api/admin/agents", {
    cache: "no-store",
  });
}

/** 获取站点建站前就绪度评估、三档产品分层与客户补料清单。 */
export function fetchSiteReadiness(slug: string): Promise<BuildReadiness> {
  return requestAdmin<BuildReadiness>(
    `/api/admin/sites/${encodeURIComponent(slug)}/readiness`,
    { cache: "no-store" }
  );
}

/** 管理员在新建站前对资料草稿执行就绪度预检。 */
export function assessDraftReadiness(input: {
  slug: string;
  domain: string;
  locales: Array<"en" | "zh" | "vi">;
  default_locale: "en" | "zh" | "vi";
  materials: CreateSiteFromMaterialsInput["materials"];
}): Promise<BuildReadiness> {
  return requestAdmin<BuildReadiness>("/api/admin/sites/readiness", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** 获取站点建站时生成的待补充资料。 */
export function fetchSiteSupplement(slug: string): Promise<SiteSupplementPayload> {
  return requestAdmin<SiteSupplementPayload>(
    `/api/admin/sites/${encodeURIComponent(slug)}/supplement`,
    { cache: "no-store" }
  );
}

/** 获取站点最近一次建站总控记录（各角色执行、返工与遗留问题）。 */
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

/** 管理员按企业画像重新跑完整六角色建站。 */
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

/** 提交经过二次确认的审批、浏览器复验或指定历史版本回退操作。 */
export function decideBuildVersion(
  slug: string,
  action: Exclude<BuildDecision["action"], "preview">,
  run_id: string,
  target_release_id?: string
): Promise<BuildVersions> {
  const payload = target_release_id
    ? { action, run_id, target_release_id }
    : { action, run_id };
  return requestAdmin<BuildVersions>(versionsPath(slug), {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** 获取站点对话优化记录。 */
export function fetchOptimizeHistory(slug: string): Promise<SiteOptimizeHistory> {
  return requestAdmin<SiteOptimizeHistory>(
    `/api/admin/sites/${encodeURIComponent(slug)}/optimize`,
    { cache: "no-store" }
  );
}

/** 发送一句话调整站点版式与配色，支持传入结构化选区 target、多语种作用域与可选视觉参考图。 */
export function sendOptimizeMessage(
  slug: string,
  input: SiteOptimizeRequest
): Promise<SiteOptimizeResult> {
  return requestAdmin<SiteOptimizeResult>(
    `/api/admin/sites/${encodeURIComponent(slug)}/optimize`,
    { method: "POST", body: JSON.stringify(input) }
  );
}

/** 面向可视化设计台的选区局部 AI 改版入口（与 sendOptimizeMessage 共用强类型契约）。 */
export function optimizeSiteDesign(
  slug: string,
  input: SiteOptimizeRequest
): Promise<SiteOptimizeResult> {
  return sendOptimizeMessage(slug, input);
}

/** 撤销最近一次对话改动。 */
export function undoOptimizeChange(
  slug: string
): Promise<{ turn: SiteOptimizeTurn; history: SiteOptimizeHistory }> {
  return requestAdmin<{ turn: SiteOptimizeTurn; history: SiteOptimizeHistory }>(
    `/api/admin/sites/${encodeURIComponent(slug)}/optimize/undo`,
    { method: "POST" }
  );
}

/** 读取可视化设计台状态并续签当前预览凭证，支持通过可选 route 加载指定具体页面大纲。 */
export function fetchDesignStudio(slug: string, route?: string): Promise<DesignStudioState> {
  const qs = route ? `?route=${encodeURIComponent(route)}` : "";
  return requestAdmin<DesignStudioState>(
    `/api/admin/sites/${encodeURIComponent(slug)}/design-studio${qs}`,
    { cache: "no-store" }
  );
}

/** 获取指定站点已核验 `/media/*` 实拍图资产池（管理员与授权租户只读可见）。 */
export function fetchSiteMediaPool(
  slug: string,
  previewRef?: string | null
): Promise<SiteMediaPoolResponse> {
  const qs = previewRef ? `?preview_ref=${encodeURIComponent(previewRef)}` : "";
  return requestAdmin<SiteMediaPoolResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/media${qs}`,
    { cache: "no-store" }
  );
}

/** 保存可视化设计台草稿（含 block_overrides / chrome_overrides / locale_scope）并生成新的隔离候选。 */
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

/** 兼容原有同步选区改版请求。排队改版由源码设计台提交。 */
export function triggerForgeEdit(
  slug: string,
  payload: ForgeEditRequest
): Promise<ForgeEditResponse> {
  return requestAdmin<ForgeEditResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/forge-edit`,
    { method: "POST", body: JSON.stringify(payload) }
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

/** 获取指定站点的核验产品列表、目录分类与量化规格参数。 */
export function fetchSiteProducts(slug: string): Promise<SiteProductsPayload> {
  return requestAdmin<SiteProductsPayload>(
    `/api/admin/sites/${encodeURIComponent(slug)}/products`,
    { cache: "no-store" }
  );
}

/** 分页并按状态、语种或关键词筛选获取指定站点的精确询盘列表。 */
export function fetchSiteInquiries(
  slug: string,
  params: SiteInquiriesQueryParams = {}
): Promise<SiteInquiryCollection> {
  const qs = new URLSearchParams();
  if (params.keyword?.trim()) qs.set("keyword", params.keyword.trim());
  if (params.status) qs.set("status", params.status);
  if (params.locale?.trim()) qs.set("locale", params.locale.trim());
  if (params.page) qs.set("page", String(params.page));
  if (params.page_size) qs.set("page_size", String(params.page_size));
  const query = qs.toString();
  return requestAdmin<SiteInquiryCollection>(
    `/api/admin/sites/${encodeURIComponent(slug)}/inquiries${query ? `?${query}` : ""}`,
    { cache: "no-store" }
  );
}

/** 更新指定询盘的 CRM 跟进状态、备注或负责人。 */
export function updateSiteInquiryCrm(
  slug: string,
  payload: InquiryUpdateRequest
): Promise<SiteInquiryItem> {
  return requestAdmin<SiteInquiryItem>(
    `/api/admin/sites/${encodeURIComponent(slug)}/inquiries`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

/** 将买家询盘转化为维护飞轮待审 FAQ 草案并回写关联标识。 */
export function convertInquiryToFaq(
  slug: string,
  payload: InquiryToFaqRequest
): Promise<ConvertInquiryToFaqResult> {
  return requestAdmin<ConvertInquiryToFaqResult>(
    `/api/admin/sites/${encodeURIComponent(slug)}/inquiries`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

/** 按筛选条件导出带 UTF-8 BOM 的站点询盘 CSV 文件并触发浏览器下载。 */
export function downloadSiteInquiriesCsv(
  slug: string,
  params?: SiteInquiriesExportParams
): Promise<void> {
  const qs = new URLSearchParams({ format: "csv" });
  if (params?.keyword?.trim()) qs.set("keyword", params.keyword.trim());
  if (params?.status?.trim()) qs.set("status", params.status.trim());
  if (params?.locale?.trim()) qs.set("locale", params.locale.trim());
  return downloadAuthenticatedFile(
    `/api/admin/sites/${encodeURIComponent(slug)}/inquiries?${qs.toString()}`,
    `${slug}-inquiries.csv`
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
    `/api/admin/sites/${encodeURIComponent(slug)}/maintain`,
    { cache: "no-store" }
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

/** 执行 FAQ 飞轮草案单条审批（支持编辑后发布）、驳回或批量审批/驳回。 */
export function runMaintenanceAction(
  slug: string,
  payload: MaintenanceAction
): Promise<MaintenanceExecutionSummary> {
  return requestAdmin<MaintenanceExecutionSummary>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintain`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    }
  );
}

/** 审核通过单条 FAQ 草案并同步发布到站点（向下兼容旧调用）。 */
export function approveSiteFaqDraft(
  slug: string,
  draftId: string
): Promise<MaintenanceExecutionSummary> {
  return runMaintenanceAction(slug, { draft_id: draftId });
}

/** 兼容别名：审核通过单条 FAQ 草案并同步发布到站点。 */
export const approveFaqProposal = approveSiteFaqDraft;

/** 获取指定站点的独立站文章列表、统计计数与缓存选题建议（不触发写操作）。 */
export function fetchSiteArticles(
  slug: string
): Promise<SiteArticlesWorkspaceResponse> {
  return requestAdmin<SiteArticlesWorkspaceResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/articles`,
    { cache: "no-store" }
  );
}

/** 获取指定站点单篇文章详情（管理员与授权租户只读可见）。 */
export function fetchSiteArticle(
  slug: string,
  articleId: string
): Promise<{ article: SiteArticle }> {
  return requestAdmin<{ article: SiteArticle }>(
    `/api/admin/sites/${encodeURIComponent(slug)}/articles/${encodeURIComponent(articleId)}`,
    { cache: "no-store" }
  );
}

/** 调用 AI 结合企业档案、产品目录、买家询盘与 SEO 缺口推荐文章选题。 */
export function suggestSiteArticleTopics(
  slug: string,
  focus?: string
): Promise<{ topics: ArticleTopicSuggestion[] }> {
  const trimmedFocus = focus?.trim();
  return requestAdmin<{ topics: ArticleTopicSuggestion[] }>(
    `/api/admin/sites/${encodeURIComponent(slug)}/articles`,
    {
      method: "POST",
      body: JSON.stringify(
        trimmedFocus
          ? { action: "suggest_topics", focus: trimmedFocus }
          : { action: "suggest_topics" }
      ),
    }
  );
}

/** 触发 AI 按站内核验事实与媒体池自主生成并排版多语种文章草稿。 */
export function generateSiteArticle(
  slug: string,
  payload: Omit<ArticleGenerateRequest, "action">
): Promise<ArticleMutationResponse> {
  return requestAdmin<ArticleMutationResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/articles`,
    {
      method: "POST",
      body: JSON.stringify({ ...payload, action: "generate" }),
    }
  );
}

/** 手工创建单篇独立站文章草稿（支持完整 SiteArticle 或服务端补齐默认字段的草稿输入）。 */
export function createSiteArticle(
  slug: string,
  article: ArticleCreateRequest["article"]
): Promise<ArticleMutationResponse> {
  return requestAdmin<ArticleMutationResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/articles`,
    {
      method: "POST",
      body: JSON.stringify({ action: "create", article }),
    }
  );
}

/** 编辑单篇文章内容、SEO 元信息与自主排版，已发布文章将自动热发布同步线上版本。 */
export function updateSiteArticle(
  slug: string,
  articleId: string,
  patch: ArticleUpdateRequest
): Promise<ArticleMutationResponse> {
  return requestAdmin<ArticleMutationResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/articles/${encodeURIComponent(articleId)}`,
    {
      method: "PUT",
      body: JSON.stringify(patch),
    }
  );
}

/** 切换单篇文章发布状态（publish / unpublish / archive），涉及线上可见性变更时自动热发布。 */
export function transitionSiteArticle(
  slug: string,
  articleId: string,
  action: ArticlePublishAction["action"]
): Promise<ArticleMutationResponse> {
  return requestAdmin<ArticleMutationResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/articles/${encodeURIComponent(articleId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ action }),
    }
  );
}

/** 删除指定独立站文章，若删除已发布文章则自动重编更新线上版本。 */
export function deleteSiteArticle(
  slug: string,
  articleId: string
): Promise<DeleteSiteArticleResult> {
  return requestAdmin<DeleteSiteArticleResult>(
    `/api/admin/sites/${encodeURIComponent(slug)}/articles/${encodeURIComponent(articleId)}`,
    { method: "DELETE" }
  );
}

/** 获取指定站点的 SEO/GEO 实时得分与自主修复建议工作台数据（不触发写操作）。 */
export function fetchSeoFixWorkspace(
  slug: string
): Promise<SeoFixWorkspaceResponse> {
  return requestAdmin<SeoFixWorkspaceResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/seo-fix`,
    { cache: "no-store" }
  );
}

/** 管理员触发重新诊断并生成最新一批可执行 SEO/GEO 修复建议。 */
export function generateSeoFixProposals(
  slug: string
): Promise<SeoFixWorkspaceResponse> {
  return requestAdmin<SeoFixWorkspaceResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/seo-fix`,
    {
      method: "POST",
      body: JSON.stringify({ action: "generate" }),
    }
  );
}

/** 管理员批量一键应用选中的 SEO/GEO 修复建议（支持附带人工微调覆写）并实时热发布。 */
export function applySeoFixProposals(
  slug: string,
  proposalIds: string[],
  overrides?: Record<string, SeoFixOverride>
): Promise<SeoFixApplyResult> {
  return requestAdmin<SeoFixApplyResult>(
    `/api/admin/sites/${encodeURIComponent(slug)}/seo-fix`,
    {
      method: "POST",
      body: JSON.stringify(
        overrides
          ? { action: "apply", proposal_ids: proposalIds, overrides }
          : { action: "apply", proposal_ids: proposalIds }
      ),
    }
  );
}

/** 管理员批量忽略选中的 SEO/GEO 修复建议，后续重新诊断不再重复弹出。 */
export function dismissSeoFixProposals(
  slug: string,
  proposalIds: string[]
): Promise<SeoFixWorkspaceResponse> {
  return requestAdmin<SeoFixWorkspaceResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/seo-fix`,
    {
      method: "POST",
      body: JSON.stringify({
        action: "dismiss",
        proposal_ids: proposalIds,
      }),
    }
  );
}

/** 读取指定站点的自运营工作台状态、周期报告与提案台账（仅管理员可访问）。 */
export function getSelfOperateWorkspace(
  slug: string
): Promise<SelfOperateWorkspace> {
  return requestAdmin<SelfOperateWorkspace>(
    `/api/admin/sites/${encodeURIComponent(slug)}/self-operate`,
    { cache: "no-store" }
  );
}

/** 手动触发一次站点自运营周期并返回最新工作台状态（仅管理员可调用）。 */
export function runSelfOperateCycleApi(
  slug: string,
  options?: { use_model?: boolean }
): Promise<SelfOperateWorkspace> {
  const payload: Extract<SelfOperateAction, { action: "run" }> =
    options?.use_model !== undefined
      ? { action: "run", use_model: options.use_model }
      : { action: "run" };
  return requestAdmin<SelfOperateWorkspace>(
    `/api/admin/sites/${encodeURIComponent(slug)}/self-operate`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

/** 提交管理员对运营提案的批量批准或否决决策并返回最新工作台状态。 */
export function decideSelfOperateProposals(
  slug: string,
  payload: Extract<SelfOperateAction, { action: "approve" | "dismiss" }>
): Promise<SelfOperateWorkspace> {
  return requestAdmin<SelfOperateWorkspace>(
    `/api/admin/sites/${encodeURIComponent(slug)}/self-operate`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

/** 获取指定站点的每日爬虫抓取、L1–L8 八层评测趋势、网站拓扑结构与询盘 AI 归因数据看板。 */
export function fetchSiteAnalytics(
  slug: string,
  days = 30
): Promise<SiteAnalyticsDashboardResponse> {
  const qs = new URLSearchParams({ days: String(days) });
  return requestAdmin<SiteAnalyticsDashboardResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/analytics?${qs.toString()}`,
    { cache: "no-store" }
  );
}

/** 执行指定站点的今日多爬虫探针拨测与 L1–L8 八层实时体检，并返回最新数据看板。 */
export function runSiteAnalyticsProbe(
  slug: string,
  days = 30
): Promise<SiteAnalyticsDashboardResponse> {
  const qs = new URLSearchParams({ days: String(days) });
  return requestAdmin<SiteAnalyticsDashboardResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/analytics?${qs.toString()}`,
    {
      method: "POST",
      body: JSON.stringify({ action: "probe" }),
    }
  );
}

/** 仅刷新指定站点的 L1–L8 八层评测与网站结构诊断快照，不发起外部探针拨测。 */
export function refreshSiteEightLayerAudit(
  slug: string,
  days = 30
): Promise<SiteAnalyticsDashboardResponse> {
  const qs = new URLSearchParams({ days: String(days) });
  return requestAdmin<SiteAnalyticsDashboardResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/analytics?${qs.toString()}`,
    {
      method: "POST",
      body: JSON.stringify({ action: "refresh_l8" }),
    }
  );
}

/** 一键回滚指定站点上一次保存的 robots.txt 爬虫分流策略快照。 */
export function rollbackSiteRobotsPolicy(
  slug: string,
  days = 30
): Promise<SiteAnalyticsDashboardResponse> {
  const qs = new URLSearchParams({ days: String(days) });
  return requestAdmin<SiteAnalyticsDashboardResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/analytics?${qs.toString()}`,
    {
      method: "POST",
      body: JSON.stringify({ action: "rollback_robots" }),
    }
  );
}

/** 更新指定站点的 AI 训练爬虫分流策略、生命周期阶段覆写或负面业务边界声明。 */
export function updateSiteBotPolicy(
  slug: string,
  payload: UpdateBotPolicyRequest,
  days = 30
): Promise<SiteAnalyticsDashboardResponse> {
  const qs = new URLSearchParams({ days: String(days) });
  return requestAdmin<SiteAnalyticsDashboardResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/analytics?${qs.toString()}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

/** 获取指定站点的 5 专家 AI 运营指挥塔状态、待拍板异常与实时运行脉搏。 */
export function fetchMaintenanceCopilotState(
  slug: string,
  days = 30
): Promise<MaintenanceCopilotStateResponse> {
  const qs = new URLSearchParams({ days: String(days) });
  return requestAdmin<MaintenanceCopilotStateResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintenance-copilot?${qs.toString()}`,
    { cache: "no-store" }
  );
}

/** 在大屏内询问站点数据，切站时取消请求。 */
export function askOperationsWall(slug: string, input: OperationsWallChatRequest, signal: AbortSignal) {
  return requestAdmin<OperationsWallChatResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintenance-copilot/chat`,
    { method: "POST", body: JSON.stringify(input), signal, cache: "no-store" }
  );
}

/** 仅向当前授权站点提交明确的模块任务，回执可在大屏重新查看。 */
export function dispatchOperationsWallOrder(slug: string, input: OperationsWallOrderRequest) {
  return requestAdmin<OperationsWallOrder>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintenance-copilot/orders`,
    { method: "POST", body: JSON.stringify(input), cache: "no-store" }
  );
}

/** 整批提交后由服务端按模块逐项执行，离开对话也不会遗漏后面的任务。 */
export function dispatchOperationsWallBatch(slug: string, input: OperationsWallBatchRequest) {
  return requestAdmin<OperationsWallOrder[]>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintenance-copilot/orders`,
    { method: "POST", body: JSON.stringify(input), cache: "no-store" }
  );
}

/** 仅在批次尚未结束时按单号追踪进度。 */
export function fetchWallOrderProgress(slug: string, id: string, signal?: AbortSignal) {
  return requestAdmin<OperationsWallOrder[]>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintenance-copilot/orders?id=${encodeURIComponent(id)}`,
    { cache: "no-store", signal }
  );
}

/** 签收检查报告，不替代草稿或改动的审批。 */
export function acknowledgeWallReport(slug: string, requestId: string) {
  const payload: OperationsWallAcknowledge = { requestId, action: "acknowledge" };
  return requestAdmin<OperationsWallOrder>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintenance-copilot/orders`,
    { method: "PATCH", body: JSON.stringify(payload), cache: "no-store" }
  );
}

/** 向指定站点的 AI 运营指挥塔发送多专员指令、审批执行异常项、调整自主度或撤销变更。 */
export function sendMaintenanceCopilotCommand(
  slug: string,
  payload: MaintenanceCopilotCommandRequest
): Promise<MaintenanceCopilotCommandResponse> {
  return requestAdmin<MaintenanceCopilotCommandResponse>(
    `/api/admin/sites/${encodeURIComponent(slug)}/maintenance-copilot`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

/** 获取全部账号与站点授权列表。 */
export function fetchTenantAccounts(): Promise<TenantAccountItem[]> {
  return requestAdmin<TenantAccountItem[]>("/api/admin/accounts", {
    cache: "no-store",
  });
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

/** 更新指定账号的显示名称、授权站点、启停状态或重置密码（仅管理员可调用）。 */
export function updateAccount(
  id: number,
  payload: UpdateAccountRequest
): Promise<TenantAccountItem> {
  return requestAdmin<TenantAccountItem>(`/api/admin/accounts/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

/** 更新指定租户子账号的授权站点列表。 */
export function updateAccountSites(
  id: number,
  assignedSites: string[]
): Promise<TenantAccountItem> {
  return updateAccount(id, { assigned_sites: assignedSites });
}

/** 兼容别名：更新指定租户子账号的授权站点列表。 */
export const updateTenantAccountSites = updateAccountSites;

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
        handleUnauthorizedSession();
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
    if (res.status === 401 && token && token === getStoredToken()) {
      handleUnauthorizedSession();
    }
    throw new AdminRequestError(`加载图片失败 (${res.status})`, res.status);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
