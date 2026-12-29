"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Avatar,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import type { TableProps } from "antd";
import {
  CheckCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  KeyOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  StopOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import type {
  CreateTenantAccountInput,
  SessionProfile,
  TenantAccountItem,
  TenantSiteItem,
  UpdateAccountRequest,
} from "@siteforge/contracts";
import {
  createTenantAccount,
  fetchSites,
  fetchTenantAccounts,
  removeTenantAccount,
  updateAccount,
} from "../api";

interface AccountsViewProps {
  session?: SessionProfile;
}

interface EditAccountFormValues {
  display_name: string;
  assigned_sites: string[];
  is_active: boolean;
}

interface ResetPasswordFormValues {
  new_password: string;
}

interface CredentialReceipt {
  title: string;
  username: string;
  displayName: string;
  password: string;
  roleLabel: string;
}

type StatusFilter = "all" | "active" | "disabled";

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{3,32}$/;

/** 生成包含大小写字母、数字与符号的随机强密码，便于管理员快速签发或重置账号密码。 */
function generateStrongPassword(length = 14): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "@#$%&*!?";
  const all = upper + lower + digits + symbols;

  const pick = (pool: string): string => {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return pool[buf[0] % pool.length];
    }
    return pool[Math.floor(Math.random() * pool.length)];
  };

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j =
      typeof crypto !== "undefined" && crypto.getRandomValues
        ? (() => {
            const buf = new Uint32Array(1);
            crypto.getRandomValues(buf);
            return buf[0] % (i + 1);
          })()
        : Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/** 将 ISO 时间格式化为中文可读时间，无效或空值时返回兜底文案。 */
function formatDateTime(value?: string, fallback = "-"): string {
  if (!value) return fallback;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getTime() <= 0) return fallback;
  return date.toLocaleString("zh-CN", { hour12: false });
}

/** 将文本安全复制到剪贴板，优先使用标准 Clipboard API 并兼容非安全上下文。 */
async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 回退到临时文本域复制
    }
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

/** 渲染系统管理员专属的账号生命周期管理、站点授权分配与安全自锁防护视图。 */
export function AccountsView({ session }: AccountsViewProps) {
  const [createForm] = Form.useForm<CreateTenantAccountInput>();
  const [editForm] = Form.useForm<EditAccountFormValues>();
  const [resetForm] = Form.useForm<ResetPasswordFormValues>();
  const [messageApi, contextHolder] = message.useMessage();
  const [accounts, setAccounts] = useState<TenantAccountItem[]>([]);
  const [sites, setSites] = useState<TenantSiteItem[]>([]);
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingAccount, setEditingAccount] =
    useState<TenantAccountItem | null>(null);
  const [resetTarget, setResetTarget] = useState<TenantAccountItem | null>(
    null
  );
  const [credentialReceipt, setCredentialReceipt] =
    useState<CredentialReceipt | null>(null);

  /** 加载全部账号名录与可分配站点字典。 */
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");
      const [accList, siteList] = await Promise.all([
        fetchTenantAccounts(),
        fetchSites(),
      ]);
      setAccounts(accList);
      setSites(siteList);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "读取账号与站点授权数据失败";
      setLoadError(msg);
      messageApi.error(msg);
    } finally {
      setLoading(false);
    }
  }, [messageApi]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const siteBySlug = useMemo(
    () => new Map(sites.map((site) => [site.slug, site])),
    [sites]
  );

  const siteOptions = useMemo(
    () =>
      sites.map((site) => ({
        value: site.slug,
        label: `${site.name}（${site.slug}）`,
      })),
    [sites]
  );

  const activeAdminCount = useMemo(
    () =>
      accounts.filter(
        (acc) => acc.role === "admin" && acc.is_active !== false
      ).length,
    [accounts]
  );

  const statusCounts = useMemo(() => {
    let active = 0;
    let disabled = 0;
    for (const acc of accounts) {
      if (acc.is_active === false) {
        disabled += 1;
      } else {
        active += 1;
      }
    }
    return { all: accounts.length, active, disabled };
  }, [accounts]);

  /** 判断指定账号是否触发管理员自锁保护（当前登录账号或最后一个启用中的管理员）。 */
  const getLockoutReason = (item: TenantAccountItem): string | null => {
    if (session && item.id === session.id) {
      return "不能停用或删除当前正在使用的登录账号";
    }
    if (
      item.role === "admin" &&
      item.is_active !== false &&
      activeAdminCount <= 1
    ) {
      return "系统至少需要保留一个启用中的超级管理员账号";
    }
    return null;
  };

  /** 关闭新建账号弹窗并清空输入内容，防止密码残留。 */
  const closeCreateModal = () => {
    setCreateOpen(false);
    createForm.resetFields();
  };

  /** 创建租户运营子账号并弹出一次性登录凭据便于复制交付。 */
  const handleCreate = async () => {
    try {
      const values = await createForm.validateFields();
      setSaving(true);
      const created = await createTenantAccount({
        username: values.username.trim(),
        display_name: values.display_name.trim(),
        password: values.password,
        assigned_sites: values.assigned_sites ?? [],
      });
      setAccounts((prev) => [...prev, created]);
      setCreateOpen(false);
      setCredentialReceipt({
        title: "租户运营账号已创建",
        username: created.username,
        displayName: created.display_name,
        password: values.password,
        roleLabel: "租户运营专员",
      });
      createForm.resetFields();
      messageApi.success("租户账号已创建");
    } catch (err) {
      if (err instanceof Error) messageApi.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  /** 打开编辑账号弹窗并填充当前显示名称、授权站点及启用状态。 */
  const openEditModal = (account: TenantAccountItem) => {
    setEditingAccount(account);
    editForm.setFieldsValue({
      display_name: account.display_name,
      assigned_sites: account.assigned_sites.filter((slug) =>
        siteBySlug.has(slug)
      ),
      is_active: account.is_active !== false,
    });
  };

  /** 关闭编辑账号弹窗并重置表单状态。 */
  const closeEditModal = () => {
    setEditingAccount(null);
    editForm.resetFields();
  };

  /** 提交账号基本信息、站点授权与启用状态变更并实时生效。 */
  const handleSaveEdit = async () => {
    if (!editingAccount) return;
    try {
      const values = await editForm.validateFields();
      setSaving(true);
      const payload: UpdateAccountRequest = {
        display_name: values.display_name.trim(),
      };
      if (editingAccount.role === "tenant") {
        payload.assigned_sites = values.assigned_sites ?? [];
      }
      if (!getLockoutReason(editingAccount)) {
        payload.is_active = Boolean(values.is_active);
      }
      const updated = await updateAccount(editingAccount.id, payload);
      setAccounts((prev) =>
        prev.map((acc) => (acc.id === updated.id ? updated : acc))
      );
      closeEditModal();
      messageApi.success("账号设置已更新并实时生效");
    } catch (err) {
      if (err instanceof Error) messageApi.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  /** 打开指定账号的密码重置弹窗并默认清空旧输入。 */
  const openResetModal = (account: TenantAccountItem) => {
    setResetTarget(account);
    resetForm.resetFields();
  };

  /** 关闭密码重置弹窗并清空已输入的新密码。 */
  const closeResetModal = () => {
    setResetTarget(null);
    resetForm.resetFields();
  };

  /** 提交密码重置并弹出可一键复制的登录信息凭据。 */
  const handleResetPassword = async () => {
    if (!resetTarget) return;
    try {
      const values = await resetForm.validateFields();
      setSaving(true);
      const updated = await updateAccount(resetTarget.id, {
        new_password: values.new_password,
      });
      setAccounts((prev) =>
        prev.map((acc) => (acc.id === updated.id ? updated : acc))
      );
      const target = resetTarget;
      closeResetModal();
      setCredentialReceipt({
        title: "登录密码已重置",
        username: target.username,
        displayName: updated.display_name,
        password: values.new_password,
        roleLabel: target.role === "admin" ? "超级管理员" : "租户运营专员",
      });
      messageApi.success("密码已重置，该账号旧登录会话已立即失效");
    } catch (err) {
      if (err instanceof Error) messageApi.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  /** 切换指定账号的启用/停用状态，停用后立即踢出活跃会话。 */
  const handleToggleActive = async (item: TenantAccountItem) => {
    const nextActive = item.is_active === false;
    try {
      setTogglingId(item.id);
      const updated = await updateAccount(item.id, { is_active: nextActive });
      setAccounts((prev) =>
        prev.map((acc) => (acc.id === updated.id ? updated : acc))
      );
      messageApi.success(
        nextActive ? "账号已重新启用" : "账号已停用，活动会话已立即失效"
      );
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "状态更新失败");
    } finally {
      setTogglingId(null);
    }
  };

  /** 删除指定租户子账号并立即销毁其全部会话。 */
  const handleDelete = async (id: number) => {
    try {
      await removeTenantAccount(id);
      setAccounts((prev) => prev.filter((acc) => acc.id !== id));
      messageApi.success("账号已删除并撤销全部登录会话");
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "删除失败");
    }
  };

  /** 将新建或重置后的账号登录信息复制到剪贴板，便于直接发送给客户或运营同事。 */
  const handleCopyCredentials = async (receipt: CredentialReceipt) => {
    const loginUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${window.location.pathname}`
        : "";
    const text = [
      `SiteForge 运营控制台登录信息`,
      `人员名称：${receipt.displayName}`,
      `权限角色：${receipt.roleLabel}`,
      `登录账号：${receipt.username}`,
      `登录密码：${receipt.password}`,
      ...(loginUrl ? [`后台地址：${loginUrl}`] : []),
      `建议首次登录后在右上角菜单中修改个人密码。`,
    ].join("\n");

    const ok = await copyTextToClipboard(text);
    if (ok) {
      messageApi.success("已复制登录信息，可直接粘贴发送");
    } else {
      messageApi.warning("浏览器未能自动复制，请手动选择复制");
    }
  };

  const filteredAccounts = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return accounts.filter((acc) => {
      const isActive = acc.is_active !== false;
      if (statusFilter === "active" && !isActive) return false;
      if (statusFilter === "disabled" && isActive) return false;
      if (!query) return true;
      const siteNames = acc.assigned_sites
        .map((slug) => siteBySlug.get(slug)?.name ?? "")
        .join(" ");
      return [acc.username, acc.display_name, ...acc.assigned_sites, siteNames]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [accounts, keyword, siteBySlug, statusFilter]);

  const tenantCount = useMemo(
    () => accounts.filter((acc) => acc.role === "tenant").length,
    [accounts]
  );

  const columns: TableProps<TenantAccountItem>["columns"] = [
    {
      title: "账号与人员名称",
      dataIndex: "display_name",
      width: 240,
      render: (_, item) => {
        const isSelf = session ? item.id === session.id : false;
        return (
          <Space size={10}>
            <Avatar
              size={34}
              style={{
                background: item.role === "admin" ? "#eff6ff" : "#f1f5f9",
                color: item.role === "admin" ? "#1d4ed8" : "#334155",
                fontWeight: 700,
                fontSize: 12,
                opacity: item.is_active === false ? 0.55 : 1,
              }}
            >
              {(item.display_name || item.username).slice(0, 2).toUpperCase()}
            </Avatar>
            <div>
              <Space size={6} wrap>
                <strong style={{ color: "#0f172a" }}>{item.display_name}</strong>
                {isSelf ? (
                  <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                    当前账号
                  </Tag>
                ) : null}
              </Space>
              <div style={{ marginTop: 2 }}>
                <span className="mono-chip">@{item.username}</span>
              </div>
            </div>
          </Space>
        );
      },
    },
    {
      title: "角色与状态",
      width: 155,
      render: (_, item) => {
        const isActive = item.is_active !== false;
        return (
          <Space direction="vertical" size={4}>
            {item.role === "admin" ? (
              <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                超级管理员
              </Tag>
            ) : (
              <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
                租户运营专员
              </Tag>
            )}
            {isActive ? (
              <Tag
                color="success"
                icon={<CheckCircleOutlined />}
                style={{ marginInlineEnd: 0 }}
              >
                启用中
              </Tag>
            ) : (
              <Tag
                color="default"
                icon={<StopOutlined />}
                style={{ marginInlineEnd: 0 }}
              >
                已停用
              </Tag>
            )}
          </Space>
        );
      },
    },
    {
      title: "授权访问站点",
      dataIndex: "assigned_sites",
      render: (assigned: string[], item) =>
        item.role === "admin" ? (
          <Tag color="purple" style={{ marginInlineEnd: 0 }}>
            全部企业站点读写权限
          </Tag>
        ) : assigned.length === 0 ? (
          <span className="muted-text">暂未分配站点（无权查看业务数据）</span>
        ) : (
          <Space size={6} wrap>
            {assigned.map((slug) => {
              const site = siteBySlug.get(slug);
              if (site) {
                return (
                  <Tooltip key={slug} title={`站点标识：${slug}`}>
                    <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                      {site.name}
                    </Tag>
                  </Tooltip>
                );
              }
              return (
                <Tooltip
                  key={slug}
                  title={`站点标识「${slug}」对应目录已不存在，建议编辑账号清理无效授权`}
                >
                  <Tag
                    color="warning"
                    icon={<WarningOutlined />}
                    style={{ marginInlineEnd: 0 }}
                  >
                    已失效站点（{slug}）
                  </Tag>
                </Tooltip>
              );
            })}
          </Space>
        ),
    },
    {
      title: "最近登录 / 创建时间",
      width: 195,
      render: (_, item) => (
        <div
          style={{
            fontSize: 12.5,
            fontVariantNumeric: "tabular-nums",
            lineHeight: 1.55,
          }}
        >
          <div style={{ color: item.last_login_at ? "#0f172a" : "#64748b" }}>
            最近：{formatDateTime(item.last_login_at, "尚未登录")}
          </div>
          <div className="muted-text">
            创建：{formatDateTime(item.created_at, "-")}
          </div>
        </div>
      ),
    },
    {
      title: "管理操作",
      width: 280,
      render: (_, item) => {
        const isActive = item.is_active !== false;
        const lockoutReason = getLockoutReason(item);
        const toggleButton = (
          <Button
            size="small"
            disabled={Boolean(lockoutReason)}
            loading={togglingId === item.id}
            icon={isActive ? <StopOutlined /> : <CheckCircleOutlined />}
          >
            {isActive ? "停用" : "启用"}
          </Button>
        );

        return (
          <Space size={6} wrap>
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => openEditModal(item)}
            >
              编辑
            </Button>
            <Button
              size="small"
              icon={<KeyOutlined />}
              onClick={() => openResetModal(item)}
            >
              重置密码
            </Button>
            {lockoutReason ? (
              <Tooltip title={lockoutReason}>{toggleButton}</Tooltip>
            ) : (
              <Popconfirm
                title={
                  isActive ? "确认停用该账号？" : "确认重新启用该账号？"
                }
                description={
                  isActive
                    ? "停用后该账号的活动登录会话将立即失效，无法继续访问后台。"
                    : "启用后该账号可使用原用户名和密码重新登录。"
                }
                onConfirm={() => void handleToggleActive(item)}
                okText={isActive ? "确认停用" : "确认启用"}
                cancelText="取消"
              >
                {toggleButton}
              </Popconfirm>
            )}
            {item.role === "tenant" ? (
              lockoutReason ? (
                <Tooltip title={lockoutReason}>
                  <Button
                    size="small"
                    danger
                    disabled
                    icon={<DeleteOutlined />}
                  >
                    删除
                  </Button>
                </Tooltip>
              ) : (
                <Popconfirm
                  title="确认删除该租户子账号？"
                  description="删除后该账号无法恢复，所有活动会话将立即失效。"
                  onConfirm={() => void handleDelete(item.id)}
                  okText="确认删除"
                  cancelText="取消"
                >
                  <Button size="small" danger icon={<DeleteOutlined />}>
                    删除
                  </Button>
                </Popconfirm>
              )
            ) : null}
          </Space>
        );
      },
    },
  ];

  const editLockoutReason = editingAccount
    ? getLockoutReason(editingAccount)
    : null;

  return (
    <div>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>账号与权限管理</h1>
          <p>
            为客户企业或运营专员分配独立登录账号并精细控制可访问站点，支持随时调整授权、启停账号与一键重置密码。
          </p>
        </div>
        <Space wrap>
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => void loadData()}
          >
            刷新
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateOpen(true)}
          >
            新建租户账号
          </Button>
        </Space>
      </div>

      <div className="accounts-role-guide">
        <div className="accounts-role-card is-admin">
          <div className="accounts-role-card-head">
            <SafetyCertificateOutlined />
            <strong>超级管理员</strong>
            <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
              全局读写
            </Tag>
          </div>
          <p>
            可管理全部企业站点，执行自动建站、页面设计修改、正式版发布与回滚、独立部署包导出、账号权限分配以及查看系统架构。
          </p>
        </div>
        <div className="accounts-role-card is-tenant">
          <div className="accounts-role-card-head">
            <TeamOutlined />
            <strong>租户运营专员</strong>
            <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
              按站点隔离
            </Tag>
          </div>
          <p>
            仅可访问被授权的企业站点，用于跟进与导出客户询盘、核对产品档案、查看
            SEO/GEO 体检并审核上线买家 FAQ 草案，无法访问其他企业站点或系统设置。
          </p>
        </div>
      </div>

      <Card className="panel-card">
        <div className="sf-toolbar">
          <Space size={10} wrap align="center">
            <div className="sf-toolbar-title">
              <span>账号列表</span>
              <span className="sf-count-pill">{filteredAccounts.length}</span>
              <span
                className="muted-text"
                style={{ fontSize: 12.5, fontWeight: 400 }}
              >
                （含 {tenantCount} 个租户账号）
              </span>
            </div>
            <Segmented<StatusFilter>
              size="small"
              value={statusFilter}
              onChange={(val) => setStatusFilter(val)}
              options={[
                { label: `全部 (${statusCounts.all})`, value: "all" },
                { label: `启用中 (${statusCounts.active})`, value: "active" },
                {
                  label: `已停用 (${statusCounts.disabled})`,
                  value: "disabled",
                },
              ]}
            />
          </Space>
          <search>
            <Input
              allowClear
              aria-label="搜索账号或授权站点"
              prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
              placeholder="搜索用户名、显示名称或站点名"
              style={{ width: 270 }}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </search>
        </div>

        {loadError ? (
          <Alert
            type="error"
            showIcon
            message="账号数据加载失败"
            description={loadError}
            action={
              <Button size="small" onClick={() => void loadData()}>
                重试加载
              </Button>
            }
            style={{ marginBottom: 14 }}
          />
        ) : null}

        <Table<TenantAccountItem>
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={filteredAccounts}
          scroll={{ x: 960 }}
          pagination={false}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="没有符合条件的账号记录"
              />
            ),
          }}
        />
      </Card>

      <Modal
        title="新建租户运营账号"
        open={createOpen}
        onCancel={closeCreateModal}
        onOk={() => void handleCreate()}
        okText="创建并授权"
        cancelText="取消"
        confirmLoading={saving}
        destroyOnClose
      >
        <Form<CreateTenantAccountInput>
          form={createForm}
          layout="vertical"
          initialValues={{ assigned_sites: [] }}
          requiredMark="optional"
        >
          <Form.Item
            label="登录账号"
            name="username"
            extra="支持 3-32 位字母、数字、下划线或连字符，创建后不可更改。"
            rules={[
              { required: true, message: "请输入登录账号" },
              {
                pattern: USERNAME_PATTERN,
                message: "账号需为 3-32 位字母、数字、下划线或连字符",
              },
            ]}
          >
            <Input
              placeholder="例如：huachen_ops"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </Form.Item>
          <Form.Item
            label="人员或客户显示名称"
            name="display_name"
            rules={[
              { required: true, message: "请输入显示名称" },
              { min: 2, message: "显示名称至少 2 个字符" },
            ]}
          >
            <Input placeholder="例如：华辰激光运营专员" />
          </Form.Item>
          <Form.Item
            label="初始登录密码（至少 8 位）"
            required
            style={{ marginBottom: 16 }}
          >
            <Space.Compact style={{ width: "100%" }}>
              <Form.Item
                name="password"
                noStyle
                rules={[
                  { required: true, message: "请输入初始登录密码" },
                  { min: 8, message: "密码长度至少 8 位" },
                ]}
              >
                <Input.Password
                  placeholder="请输入至少 8 位安全密码"
                  autoComplete="new-password"
                />
              </Form.Item>
              <Button
                type="default"
                icon={<ThunderboltOutlined />}
                onClick={() =>
                  createForm.setFieldValue("password", generateStrongPassword())
                }
              >
                随机生成
              </Button>
            </Space.Compact>
          </Form.Item>
          <Form.Item label="分配可访问的企业站点" name="assigned_sites">
            <Select
              mode="multiple"
              placeholder="选择一个或多个已开通的企业站点"
              options={siteOptions}
              optionFilterProp="label"
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`编辑账号 · ${editingAccount?.display_name ?? ""}`}
        open={Boolean(editingAccount)}
        onCancel={closeEditModal}
        onOk={() => void handleSaveEdit()}
        okText="保存并立即生效"
        cancelText="取消"
        confirmLoading={saving}
        destroyOnClose
      >
        <Form<EditAccountFormValues>
          form={editForm}
          layout="vertical"
          requiredMark="optional"
        >
          <Form.Item
            label="人员或客户显示名称"
            name="display_name"
            rules={[
              { required: true, message: "请输入显示名称" },
              { min: 2, message: "显示名称至少 2 个字符" },
            ]}
          >
            <Input placeholder="输入人员或客户显示名称" />
          </Form.Item>

          {editingAccount?.role === "tenant" ? (
            <Form.Item
              label="授权访问的企业站点"
              name="assigned_sites"
              extra="移除站点后，该账号对被移除站点的访问权限将立即失效。"
            >
              <Select
                mode="multiple"
                placeholder="选择授权站点"
                options={siteOptions}
                optionFilterProp="label"
              />
            </Form.Item>
          ) : (
            <Alert
              type="info"
              showIcon
              message="超级管理员默认拥有全部企业站点的管理权限，无需逐一分配站点。"
              style={{ marginBottom: 16 }}
            />
          )}

          <Form.Item
            label="账号启用状态"
            name="is_active"
            valuePropName="checked"
            extra={
              editLockoutReason ??
              "关闭后该账号将无法登录，已有活跃会话也会立即退出。"
            }
          >
            <Switch
              checkedChildren="启用中"
              unCheckedChildren="已停用"
              disabled={Boolean(editLockoutReason)}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`重置登录密码 · ${resetTarget?.display_name ?? ""}`}
        open={Boolean(resetTarget)}
        onCancel={closeResetModal}
        onOk={() => void handleResetPassword()}
        okText="确认重置密码"
        cancelText="取消"
        confirmLoading={saving}
        destroyOnClose
      >
        <Alert
          type="warning"
          showIcon
          message="重置后，该账号当前已登录的所有会话将立即失效，需使用新密码重新登录。"
          style={{ marginBottom: 16 }}
        />
        <Form<ResetPasswordFormValues>
          form={resetForm}
          layout="vertical"
          requiredMark={false}
        >
          <Form.Item label="设置新密码（至少 8 位）" required>
            <Space.Compact style={{ width: "100%" }}>
              <Form.Item
                name="new_password"
                noStyle
                rules={[
                  { required: true, message: "请输入新密码" },
                  { min: 8, message: "新密码长度至少 8 位" },
                  { max: 128, message: "新密码长度不超过 128 位" },
                ]}
              >
                <Input.Password
                  placeholder="请输入至少 8 位新密码或点击右侧生成"
                  autoComplete="new-password"
                />
              </Form.Item>
              <Button
                icon={<ThunderboltOutlined />}
                onClick={() =>
                  resetForm.setFieldValue(
                    "new_password",
                    generateStrongPassword()
                  )
                }
              >
                生成强密码
              </Button>
            </Space.Compact>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={credentialReceipt?.title ?? "登录信息"}
        open={Boolean(credentialReceipt)}
        onCancel={() => setCredentialReceipt(null)}
        footer={[
          <Button
            key="copy"
            type="primary"
            icon={<CopyOutlined />}
            onClick={() => {
              if (credentialReceipt) {
                void handleCopyCredentials(credentialReceipt);
              }
            }}
          >
            复制登录信息
          </Button>,
          <Button key="close" onClick={() => setCredentialReceipt(null)}>
            关闭
          </Button>,
        ]}
      >
        {credentialReceipt ? (
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Alert
              type="success"
              showIcon
              message="请及时复制并安全发送给对应人员，关闭此弹窗后系统不再明文展示该密码。"
            />
            <div className="accounts-credential-box">
              <div>
                <span className="muted-text">人员名称：</span>
                <strong>{credentialReceipt.displayName}</strong>
              </div>
              <div>
                <span className="muted-text">权限角色：</span>
                <span>{credentialReceipt.roleLabel}</span>
              </div>
              <div>
                <span className="muted-text">登录账号：</span>
                <Typography.Text code copyable>
                  {credentialReceipt.username}
                </Typography.Text>
              </div>
              <div>
                <span className="muted-text">登录密码：</span>
                <Typography.Text code copyable>
                  {credentialReceipt.password}
                </Typography.Text>
              </div>
            </div>
          </Space>
        ) : null}
      </Modal>
    </div>
  );
}
