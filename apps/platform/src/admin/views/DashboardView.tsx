"use client";

import React, { useEffect, useState, type ReactNode } from "react";
import {
  Button,
  Card,
  Empty,
  Input,
  Progress,
  Skeleton,
  Space,
  Table,
  Tag,
  Tooltip,
  message,
} from "antd";
import type { TableProps } from "antd";
import {
  CheckCircleOutlined,
  ExportOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  FormOutlined,
  GlobalOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  ShoppingOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import type {
  AdminDashboardSummary,
  SessionProfile,
  TenantSiteItem,
} from "@siteforge/contracts";
import { fetchDashboard, setSelectedSiteSlug } from "../api";

interface KpiCardProps {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  tone: "indigo" | "sky" | "emerald" | "amber" | "violet";
  foot: string;
  hint?: string;
  loading?: boolean;
}

/** 渲染管理总览独立高密度指标卡片。 */
function KpiCard({
  icon,
  label,
  value,
  tone,
  foot,
  hint,
  loading,
}: KpiCardProps) {
  return (
    <div className="dashboard-kpi-card">
      {loading ? (
        <Skeleton active paragraph={{ rows: 1 }} title={{ width: "55%" }} />
      ) : (
        <>
          <div className="dashboard-kpi-top">
            <span className="dashboard-kpi-label">
              {label}
              {hint ? (
                <Tooltip title={hint}>
                  <QuestionCircleOutlined style={{ fontSize: 12 }} />
                </Tooltip>
              ) : null}
            </span>
            <span className={`dashboard-kpi-icon is-${tone}`}>{icon}</span>
          </div>
          <div className="dashboard-kpi-value">{value}</div>
          <div className="dashboard-kpi-foot">{foot}</div>
        </>
      )}
    </div>
  );
}

const emptySummary: AdminDashboardSummary = {
  sites_total: 0,
  pages_total: 0,
  products_total: 0,
  inquiries_total: 0,
  average_geo_score: 0,
  pending_faq_drafts: 0,
  sites: [],
};

interface DashboardViewProps {
  session: SessionProfile;
  onNavigate: (menuKey: string) => void;
}

/** 渲染按角色与站点授权聚合的高密度企业 SaaS 管理总览工作台。 */
export function DashboardView({ session, onNavigate }: DashboardViewProps) {
  const isAdmin = session.role === "admin";
  const [messageApi, contextHolder] = message.useMessage();
  const [summary, setSummary] = useState<AdminDashboardSummary>(emptySummary);
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchDashboard()
      .then(setSummary)
      .catch((err) =>
        messageApi.error(
          err instanceof Error ? err.message : "读取总览数据失败"
        )
      )
      .finally(() => setLoading(false));
  }, [isAdmin, messageApi]);

  /** 切换当前上下文站点并跳转到对应业务子页面。 */
  const jumpToSiteModule = (slug: string, targetKey: string) => {
    setSelectedSiteSlug(slug);
    onNavigate(targetKey);
  };

  const filteredSites = summary.sites.filter((item) =>
    [item.name, item.slug, item.domain]
      .join(" ")
      .toLowerCase()
      .includes(keyword.trim().toLowerCase())
  );

  const columns: TableProps<TenantSiteItem>["columns"] = [
    {
      title: "企业站点与工作区目录",
      dataIndex: "name",
      render: (_, record) => (
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ color: "#0f172a" }}>{record.name}</strong>
            <span className="mono-chip">
              {record.workspace_dir ?? `workspaces/${record.slug}`}
            </span>
          </div>
          <div className="muted-text" style={{ fontSize: 12, marginTop: 3 }}>
            {record.domain}
          </div>
        </div>
      ),
    },
    {
      title: "多语言路由",
      dataIndex: "locales",
      width: 170,
      render: (locales: string[], record) => (
        <Space size={4} wrap>
          {locales.map((loc) => (
            <Tag
              key={loc}
              color={loc === record.default_locale ? "geekblue" : undefined}
              style={{ marginInlineEnd: 0 }}
            >
              /{loc.toUpperCase()}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: "内容规模",
      width: 145,
      render: (_, record) => (
        <span style={{ fontVariantNumeric: "tabular-nums", color: "#334155" }}>
          <strong>{record.pages_count}</strong> 页 ·{" "}
          <strong>{record.products_count}</strong> 款产品
        </span>
      ),
    },
    {
      title: "SEO / GEO 准备度",
      dataIndex: "geo_score",
      width: 175,
      render: (score: number) => (
        <Progress
          percent={score}
          size="small"
          strokeColor={score >= 90 ? "#059669" : "#4f46e5"}
          status={score >= 90 ? "success" : "normal"}
        />
      ),
    },
    {
      title: "工作区与交付形态",
      dataIndex: "delivery_mode",
      width: 175,
      render: (mode: TenantSiteItem["delivery_mode"], record) =>
        mode !== "fleet-hosted" ? (
          <Space size={4} wrap>
            <Tag color="purple" style={{ marginInlineEnd: 0 }}>
              双态独立站就绪
            </Tag>
            {(record.customized_files_count ?? 0) > 0 ? (
              <Tag color="warning" style={{ marginInlineEnd: 0 }}>
                {record.customized_files_count} 项定制
              </Tag>
            ) : null}
          </Space>
        ) : (
          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
            多租户集群托管
          </Tag>
        ),
    },
    {
      title: "工作区快捷入口",
      width: 312,
      render: (_, record) => (
        <Space size={6} wrap>
          <Button
            size="small"
            icon={<ExportOutlined />}
            href={record.preview_url}
            target="_blank"
            rel="noopener noreferrer"
          >
            前台
          </Button>
          <Button
            size="small"
            onClick={() => jumpToSiteModule(record.slug, "products")}
          >
            档案
          </Button>
          <Button
            size="small"
            icon={<FileSearchOutlined />}
            onClick={() => jumpToSiteModule(record.slug, "seo-geo")}
          >
            GEO 体检
          </Button>
          <Button size="small" onClick={() => jumpToSiteModule(record.slug, "review")}>
            智能复核
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>{isAdmin ? "建站工厂与集群总览" : "我的独立站工作台"}</h1>
          <p>
            {isAdmin
              ? "集中监控全部托管企业独立站的 SSR 编译路由、6 层 SEO/GEO 准备度得分、工程询盘与运维飞轮状态。"
              : "查看已授权企业独立站的多语种页面、核验产品规格、客户精确询盘及搜索优化状态。"}
          </p>
        </div>
        {isAdmin ? (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => onNavigate("sites")}
          >
            新建自动化独立站
          </Button>
        ) : null}
      </div>

      <div className="dashboard-kpi-grid">
        <KpiCard
          loading={loading}
          icon={<GlobalOutlined />}
          label={isAdmin ? "托管独立站总数" : "已授权独立站"}
          value={summary.sites_total}
          tone="indigo"
          foot="独立域名映射与多语种子目录"
          hint="每个站点拥有独立域名与多语言子目录路由"
        />
        <KpiCard
          loading={loading}
          icon={<FileTextOutlined />}
          label="已编译 SSR 页面"
          value={summary.pages_total}
          tone="violet"
          foot="全量服务端直出 + 双向 Hreflang"
          hint="全量服务端直出 HTML + 双向自引用 Hreflang"
        />
        <KpiCard
          loading={loading}
          icon={<ShoppingOutlined />}
          label="核验产品实体"
          value={summary.products_total}
          tone="emerald"
          foot="绑定单一事实档案出处锚点"
          hint="全部技术规格均绑定单一事实档案来源锚点"
        />
        <KpiCard
          loading={loading}
          icon={<CheckCircleOutlined />}
          label="平均 SEO & GEO 得分"
          value={`${summary.average_geo_score} / 100`}
          tone="emerald"
          foot="6 层索引与 JSON-LD 对齐度"
          hint="基于 6 层索引准入、片段抽取度与 JSON-LD 文本对齐度计算"
        />
        <KpiCard
          loading={loading}
          icon={<FormOutlined />}
          label="累计精确询盘"
          value={summary.inquiries_total}
          tone="amber"
          foot="已过滤防垃圾蜜罐异常流量"
          hint="过滤蜜罐垃圾流量后的真实工程询盘记录"
        />
        <KpiCard
          loading={loading}
          icon={<SyncOutlined />}
          label="待审 FAQ 飞轮草案"
          value={summary.pending_faq_drafts}
          tone="sky"
          foot="基于核验规格生成 · 人工复核发布"
          hint="自动化运维飞轮生成的买家问答草稿，需人工确认后上线"
        />
      </div>

      <Card className="panel-card">
        <div className="sf-toolbar">
          <div className="sf-toolbar-title">
            <span>{isAdmin ? "集群站点运行矩阵" : "我的授权网站"}</span>
            <span className="sf-count-pill">{filteredSites.length}</span>
          </div>
          <search>
            <Input
              allowClear
              aria-label="筛选站点"
              prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
              placeholder="筛选企业名称、标识或域名"
              style={{ width: 260 }}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </search>
        </div>

        <Table<TenantSiteItem>
          rowKey="slug"
          loading={loading}
          columns={columns}
          dataSource={filteredSites}
          scroll={{ x: 940 }}
          pagination={false}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  keyword.trim() ? "没有匹配的独立站" : "当前暂无可用站点"
                }
              />
            ),
          }}
        />
      </Card>
    </div>
  );
}
