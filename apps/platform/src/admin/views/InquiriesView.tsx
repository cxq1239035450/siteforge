"use client";

import React, { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { TableProps } from "antd";
import {
  EyeOutlined,
  MailOutlined,
  PhoneOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import type {
  SiteInquiryCollection,
  SiteInquiryItem,
} from "@siteforge/contracts";
import { fetchSiteInquiries } from "../api";

interface InquiriesViewProps {
  selectedSiteSlug: string;
}

const emptyCollection: SiteInquiryCollection = {
  list: [],
  total: 0,
  page: 1,
  page_size: 15,
};

/** 切换站点时一并销毁旧列表、分页、搜索词与详情抽屉。 */
export function InquiriesView({ selectedSiteSlug }: InquiriesViewProps) {
  return selectedSiteSlug ? (
    <SiteInquiries key={selectedSiteSlug} selectedSiteSlug={selectedSiteSlug} />
  ) : (
    <Card className="panel-card">
      <Empty description="请先选择已授权的站点" />
    </Card>
  );
}

/** 查看站内精确工程询盘，按联系人或采购需求检索往来信息。 */
function SiteInquiries({ selectedSiteSlug }: InquiriesViewProps) {
  const [error, setError] = useState("");
  const [collection, setCollection] =
    useState<SiteInquiryCollection>(emptyCollection);
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<SiteInquiryItem | null>(null);

  useEffect(() => {
    if (!selectedSiteSlug) return;
    let active = true;
    setLoading(true);
    setError("");
    const timer = window.setTimeout(() => {
      fetchSiteInquiries(selectedSiteSlug, {
        keyword: keyword.trim() || undefined,
        page,
        page_size: 15,
      })
        .then((data) => {
          if (!active) return;
          if (data.list.some((entry) => entry.tenant_id !== selectedSiteSlug)) {
            throw new Error("询盘记录与当前站点不符，请重新读取");
          }
          setCollection(data);
        })
        .catch((err) => {
          if (active) {
            setCollection(emptyCollection);
            setError(err instanceof Error ? err.message : "读取站点询盘失败");
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [selectedSiteSlug, keyword, page, revision]);

  const columns: TableProps<SiteInquiryItem>["columns"] = [
    {
      title: "提交时间",
      dataIndex: "received_at",
      width: 175,
      render: (val: string) => (
        <span
          className="muted-text"
          style={{ fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}
        >
          {new Date(val).getTime() > 0
            ? new Date(val).toLocaleString("zh-CN", { hour12: false })
            : "-"}
        </span>
      ),
    },
    {
      title: "来源语种",
      dataIndex: "locale",
      width: 100,
      render: (loc: string) => (
        <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
          /{loc.toUpperCase()}
        </Tag>
      ),
    },
    {
      title: "联系人与企业",
      dataIndex: "full_name",
      width: 190,
      render: (name: string) => (
        <strong style={{ color: "#0f172a" }}>{name}</strong>
      ),
    },
    {
      title: "直联通道",
      width: 230,
      render: (_, item) => (
        <Space direction="vertical" size={2}>
          {item.email ? (
            <a href={`mailto:${item.email}`} style={{ fontSize: 13 }}>
              <MailOutlined /> {item.email}
            </a>
          ) : null}
          {item.phone ? (
            <a
              href={`tel:${item.phone}`}
              style={{ fontSize: 12.5, color: "#475569" }}
            >
              <PhoneOutlined /> {item.phone}
            </a>
          ) : null}
        </Space>
      ),
    },
    {
      title: "工件材质、尺寸与节拍技术需求",
      dataIndex: "requirements",
      ellipsis: true,
    },
    {
      title: "操作",
      width: 100,
      render: (_, item) => (
        <Button
          size="small"
          icon={<EyeOutlined />}
          onClick={() => setSelected(item)}
        >
          详情
        </Button>
      ),
    },
  ];

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>精确工程询盘</h1>
          <p>
            集中查看经防垃圾蜜罐过滤后的真实买家 RFQ 技术需求，支持按工件规格检索并一键邮件或电话跟进。
          </p>
        </div>
        <Button
          icon={<ReloadOutlined />}
          loading={loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          刷新询盘
        </Button>
      </div>

      {error ? (
        <Alert type="error" message={error} showIcon />
      ) : (
        <Card className="panel-card">
          <div className="sf-toolbar">
            <div className="sf-toolbar-title">
              <span>站内询盘列表</span>
              <span className="sf-count-pill">{collection.total}</span>
            </div>
            <search>
              <Input
                allowClear
                aria-label="搜索询盘"
                prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
                placeholder="搜索联系人、邮箱、电话或工件需求"
                style={{ width: 310 }}
                value={keyword}
                onChange={(e) => {
                  setPage(1);
                  setKeyword(e.target.value);
                }}
              />
            </search>
          </div>

          <Table<SiteInquiryItem>
            rowKey="id"
            loading={loading}
            scroll={{ x: 980 }}
            columns={columns}
            dataSource={collection.list}
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    keyword.trim()
                      ? "没有匹配的询盘，请更换关键词"
                      : "当前站点尚未收到工程询盘"
                  }
                />
              ),
            }}
            pagination={{
              current: collection.page,
              pageSize: collection.page_size,
              total: collection.total,
              showSizeChanger: false,
              showTotal: (total) => `共 ${total} 条询盘`,
              onChange: (nextPage) => setPage(nextPage),
            }}
          />
        </Card>
      )}

      <Drawer
        title="工程技术询盘详情"
        width="min(540px, 100dvw)"
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <strong style={{ fontSize: 16, color: "#0f172a" }}>
                    {selected.full_name}
                  </strong>
                  <div className="muted-text" style={{ fontSize: 12.5, marginTop: 4 }}>
                    提交于{" "}
                    {new Date(selected.received_at).toLocaleString("zh-CN", {
                      hour12: false,
                    })}
                  </div>
                </div>
                <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                  /{selected.locale.toUpperCase()} 语种入口
                </Tag>
              </div>
              <Space wrap size={8} style={{ marginTop: 14 }}>
                {selected.email ? (
                  <Button
                    type="primary"
                    size="small"
                    icon={<MailOutlined />}
                    href={`mailto:${selected.email}`}
                  >
                    发送邮件回复
                  </Button>
                ) : null}
                {selected.phone ? (
                  <Button
                    size="small"
                    icon={<PhoneOutlined />}
                    href={`tel:${selected.phone}`}
                  >
                    拨打电话
                  </Button>
                ) : null}
              </Space>
            </div>

            <Descriptions
              column={1}
              bordered
              size="small"
              style={{ overflowWrap: "anywhere" }}
            >
              <Descriptions.Item label="所属站点">
                <span className="mono-chip">/{selected.tenant_id}/</span>
              </Descriptions.Item>
              <Descriptions.Item label="联系人与公司">
                <Typography.Text copyable>{selected.full_name}</Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="联系邮箱">
                <Typography.Text copyable={{ text: selected.email }}>
                  <a href={`mailto:${selected.email}`}>{selected.email}</a>
                </Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="电话 / WhatsApp">
                {selected.phone ? (
                  <Typography.Text copyable={{ text: selected.phone }}>
                    <a href={`tel:${selected.phone}`}>{selected.phone}</a>
                  </Typography.Text>
                ) : (
                  "-"
                )}
              </Descriptions.Item>
            </Descriptions>

            <div>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: "#334155",
                  marginBottom: 8,
                }}
              >
                完整工件规格与目标节拍要求
              </div>
              <div
                style={{
                  padding: "14px 16px",
                  borderRadius: 10,
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                }}
              >
                <Typography.Paragraph
                  copyable
                  style={{
                    marginBottom: 0,
                    whiteSpace: "pre-wrap",
                    color: "#0f172a",
                    lineHeight: 1.65,
                  }}
                >
                  {selected.requirements}
                </Typography.Paragraph>
              </div>
            </div>
          </Space>
        ) : null}
      </Drawer>
    </div>
  );
}
