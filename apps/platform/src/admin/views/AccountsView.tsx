"use client";

import React, { useEffect, useState } from "react";
import {
  Avatar,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  message,
} from "antd";
import type { TableProps } from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import type {
  CreateTenantAccountInput,
  TenantAccountItem,
  TenantSiteItem,
} from "@siteforge/contracts";
import {
  createTenantAccount,
  fetchSites,
  fetchTenantAccounts,
  removeTenantAccount,
  updateAccountSites,
} from "../api";

/** 渲染系统管理员专属的租户子账号管理与站点权限分配页面。 */
export function AccountsView() {
  const [createForm] = Form.useForm<CreateTenantAccountInput>();
  const [assignForm] = Form.useForm<{ assigned_sites: string[] }>();
  const [messageApi, contextHolder] = message.useMessage();
  const [accounts, setAccounts] = useState<TenantAccountItem[]>([]);
  const [sites, setSites] = useState<TenantSiteItem[]>([]);
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingAccount, setEditingAccount] =
    useState<TenantAccountItem | null>(null);

  /** 加载全部账号及可分配的租户站点字典。 */
  const loadData = async () => {
    try {
      setLoading(true);
      const [accList, siteList] = await Promise.all([
        fetchTenantAccounts(),
        fetchSites(),
      ]);
      setAccounts(accList);
      setSites(siteList);
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "读取租户账号数据失败"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const siteOptions = sites.map((s) => ({
    value: s.slug,
    label: `${s.name} · /${s.slug}/`,
  }));

  /** 创建租户子账号并绑定初始授权站点。 */
  const handleCreate = async () => {
    try {
      const values = await createForm.validateFields();
      setSaving(true);
      const created = await createTenantAccount(values);
      setAccounts((prev) => [...prev, created]);
      createForm.resetFields();
      setCreateOpen(false);
      messageApi.success("租户子账号已创建，密码已按 scrypt 哈希加密存储");
    } catch (err) {
      if (err instanceof Error) messageApi.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  /** 打开指定子账号的站点授权编辑弹窗。 */
  const openAssignModal = (account: TenantAccountItem) => {
    setEditingAccount(account);
    assignForm.setFieldsValue({ assigned_sites: account.assigned_sites });
  };

  /** 提交更新子账号的站点分配，服务端实时生效。 */
  const handleSaveAssignment = async () => {
    if (!editingAccount) return;
    try {
      const values = await assignForm.validateFields();
      setSaving(true);
      const updated = await updateAccountSites(
        editingAccount.id,
        values.assigned_sites
      );
      setAccounts((prev) =>
        prev.map((a) => (a.id === updated.id ? updated : a))
      );
      setEditingAccount(null);
      messageApi.success("站点授权已更新并实时生效");
    } catch (err) {
      if (err instanceof Error) messageApi.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  /** 删除指定租户子账号并立即销毁其会话。 */
  const handleDelete = async (id: number) => {
    try {
      await removeTenantAccount(id);
      setAccounts((prev) => prev.filter((a) => a.id !== id));
      messageApi.success("子账号已删除并撤销会话");
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "删除失败");
    }
  };

  const filteredAccounts = accounts.filter((acc) =>
    [acc.username, acc.display_name, ...acc.assigned_sites]
      .join(" ")
      .toLowerCase()
      .includes(keyword.trim().toLowerCase())
  );

  const tenantCount = accounts.filter((a) => a.role === "tenant").length;

  const columns: TableProps<TenantAccountItem>["columns"] = [
    {
      title: "账号与人员名称",
      dataIndex: "display_name",
      width: 240,
      render: (_, item) => (
        <Space size={10}>
          <Avatar
            size={32}
            style={{
              background: item.role === "admin" ? "#eef2ff" : "#f1f5f9",
              color: item.role === "admin" ? "#4f46e5" : "#334155",
              fontWeight: 700,
              fontSize: 12,
            }}
          >
            {(item.display_name || item.username).slice(0, 2).toUpperCase()}
          </Avatar>
          <div>
            <strong style={{ display: "block", color: "#0f172a" }}>
              {item.display_name}
            </strong>
            <span className="mono-chip">@{item.username}</span>
          </div>
        </Space>
      ),
    },
    {
      title: "权限角色",
      dataIndex: "role",
      width: 140,
      render: (role: TenantAccountItem["role"]) =>
        role === "admin" ? (
          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
            超级管理员
          </Tag>
        ) : (
          <Tag color="green" style={{ marginInlineEnd: 0 }}>
            租户授权账号
          </Tag>
        ),
    },
    {
      title: "授权访问站点边界",
      dataIndex: "assigned_sites",
      render: (assigned: string[], item) =>
        item.role === "admin" ? (
          <Tag color="purple" style={{ marginInlineEnd: 0 }}>
            全部集群站点读写
          </Tag>
        ) : assigned.length === 0 ? (
          <span className="muted-text">尚未分配站点（无权访问业务数据）</span>
        ) : (
          <Space size={4} wrap>
            {assigned.map((slug) => (
              <span key={slug} className="mono-chip">
                /{slug}/
              </span>
            ))}
          </Space>
        ),
    },
    {
      title: "创建时间",
      dataIndex: "created_at",
      width: 180,
      render: (v: string) => (
        <span
          className="muted-text"
          style={{ fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}
        >
          {new Date(v).toLocaleString("zh-CN", { hour12: false })}
        </span>
      ),
    },
    {
      title: "管理操作",
      width: 210,
      render: (_, item) =>
        item.role === "admin" ? (
          <span className="muted-text" style={{ fontSize: 12.5 }}>
            系统内置根账号
          </span>
        ) : (
          <Space size={8}>
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => openAssignModal(item)}
            >
              分配站点
            </Button>
            <Popconfirm
              title="确认删除该租户子账号？"
              description="删除后该账号的活动会话将立即失效。"
              onConfirm={() => handleDelete(item.id)}
              okText="确认删除"
              cancelText="取消"
            >
              <Button size="small" danger icon={<DeleteOutlined />}>
                删除
              </Button>
            </Popconfirm>
          </Space>
        ),
    },
  ];

  return (
    <div>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>租户账号与站点授权</h1>
          <p>
            为客户企业或代运营专员签发独立子账号。租户账号仅能访问已分配站点的产品档案、工程询盘、GEO
            审计与 FAQ 审核，服务端按每次请求实时核验边界。
          </p>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => setCreateOpen(true)}
        >
          创建租户子账号
        </Button>
      </div>

      <Card className="panel-card">
        <div className="sf-toolbar">
          <div className="sf-toolbar-title">
            <span>系统账号名录</span>
            <span className="sf-count-pill">{filteredAccounts.length}</span>
            <span className="muted-text" style={{ fontSize: 12.5, fontWeight: 400 }}>
              （含 {tenantCount} 个租户子账号）
            </span>
          </div>
          <search>
            <Input
              allowClear
              aria-label="搜索账号"
              prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
              placeholder="搜索用户名、姓名或已分配站点"
              style={{ width: 270 }}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </search>
        </div>

        <Table<TenantAccountItem>
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={filteredAccounts}
          scroll={{ x: 880 }}
          pagination={false}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="未找到匹配的账号记录"
              />
            ),
          }}
        />
      </Card>

      <Modal
        title="创建租户子账号"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={handleCreate}
        okText="创建并授权"
        confirmLoading={saving}
      >
        <Form<CreateTenantAccountInput>
          form={createForm}
          layout="vertical"
          initialValues={{ assigned_sites: [] }}
          requiredMark="optional"
        >
          <Form.Item
            label="登录用户名"
            name="username"
            rules={[
              {
                required: true,
                message: "请输入 3-32 位字母、数字或下划线账号",
              },
            ]}
          >
            <Input placeholder="例如：chenglin_ops" />
          </Form.Item>
          <Form.Item
            label="人员或客户显示名称"
            name="display_name"
            rules={[{ required: true, message: "请输入显示名称" }]}
          >
            <Input placeholder="例如：铖霖自动化运营专员" />
          </Form.Item>
          <Form.Item
            label="初始登录密码（scrypt 独立随机盐加密）"
            name="password"
            rules={[{ required: true, min: 8, message: "密码至少 8 位" }]}
          >
            <Input.Password placeholder="请输入至少 8 位安全密码" />
          </Form.Item>
          <Form.Item label="分配可访问的独立站" name="assigned_sites">
            <Select
              mode="multiple"
              placeholder="选择一个或多个已开通的企业站点"
              options={siteOptions}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`分配授权站点 · ${editingAccount?.display_name ?? ""}`}
        open={Boolean(editingAccount)}
        onCancel={() => setEditingAccount(null)}
        onOk={handleSaveAssignment}
        okText="保存并实时生效"
        confirmLoading={saving}
      >
        <Form form={assignForm} layout="vertical">
          <Form.Item
            label="允许该子账号访问的企业独立站"
            name="assigned_sites"
            extra="移除站点后，该子账号对应的 API 访问权限将立即被服务端拦截。"
          >
            <Select
              mode="multiple"
              placeholder="选择授权站点"
              options={siteOptions}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
