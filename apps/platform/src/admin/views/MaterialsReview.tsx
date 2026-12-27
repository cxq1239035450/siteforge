"use client";

import React from "react";
import { Alert, Descriptions, Empty, Space, Table, Tag } from "antd";
import type { TableProps } from "antd";
import type {
  MaterialFileReport,
  MaterialsParseResult,
  ProductEntity,
} from "@siteforge/contracts";

type Spec = ProductEntity["specs"][number];

const kindTags: Record<MaterialFileReport["kind"], { label: string; color?: string }> = {
  structured: { label: "结构化", color: "geekblue" },
  "ai-extracted": { label: "AI 抽取", color: "purple" },
  manual: { label: "手动" },
};

const statusTags: Record<MaterialFileReport["status"], { label: string; color: string }> = {
  parsed: { label: "已解析", color: "success" },
  empty: { label: "无可用内容", color: "warning" },
  failed: { label: "解析失败", color: "error" },
};

/** 按中文、英文优先级读取多语言文本。 */
export function pickText(record: Record<string, string> | undefined): string {
  if (!record) return "";
  return record.zh || record.en || Object.values(record).find(Boolean) || "";
}

/** 展示资料解析结果：文件状态、提取警告、公司概况、产品参数与优势认证。 */
export function MaterialsReview({ result }: { result: MaterialsParseResult }) {
  const { draft, files } = result;
  const hasAiSource =
    files.some((file) => file.kind === "ai-extracted") ||
    draft.sources.some((source) => source.kind === "ai-extracted");
  const categoryName = (slug: string) =>
    pickText(draft.categories.find((item) => item.slug === slug)?.names) || slug;
  const address = draft.contact.addresses[0];

  const fileColumns: TableProps<MaterialFileReport>["columns"] = [
    {
      title: "文件",
      ellipsis: true,
      render: (_, file) => (
        <div>
          <div>{file.name}</div>
          {file.origin && (
            <div className="muted-text" style={{ fontSize: 12 }} title={file.origin}>
              {file.origin}
            </div>
          )}
        </div>
      ),
    },
    {
      title: "方式",
      width: 92,
      render: (_, file) => (
        <Tag color={kindTags[file.kind].color}>{kindTags[file.kind].label}</Tag>
      ),
    },
    {
      title: "状态",
      width: 104,
      render: (_, file) => (
        <Tag color={statusTags[file.status].color}>{statusTags[file.status].label}</Tag>
      ),
    },
    {
      title: "内容量",
      width: 120,
      render: (_, file) => (
        <span className="sf-tabular">
          {file.pages ? `${file.pages} 页 · ` : ""}
          {file.chars.toLocaleString("zh-CN")} 字
        </span>
      ),
    },
    {
      title: "说明",
      render: (_, file) => (
        <span className="muted-text" style={{ fontSize: 12.5 }}>
          {file.message || "-"}
        </span>
      ),
    },
  ];

  const productColumns: TableProps<ProductEntity>["columns"] = [
    {
      title: "产品名称",
      render: (_, product) => (
        <div>
          <strong>{product.names.zh || product.names.en || product.slug}</strong>
          {product.names.zh && product.names.en && (
            <div className="muted-text" style={{ fontSize: 12 }}>
              {product.names.en}
            </div>
          )}
        </div>
      ),
    },
    {
      title: "型号",
      width: 110,
      render: (_, product) =>
        product.sku ? <span className="mono-chip">{product.sku}</span> : "-",
    },
    {
      title: "分类",
      width: 130,
      render: (_, product) => categoryName(product.categorySlug),
    },
    {
      title: "参数",
      width: 70,
      render: (_, product) => (
        <Tag color={product.specs.length ? "geekblue" : "error"}>
          {product.specs.length}
        </Tag>
      ),
    },
    { title: "FAQ", width: 64, render: (_, product) => product.faqs.length },
  ];

  const specColumns: TableProps<Spec>["columns"] = [
    { title: "参数", render: (_, spec) => pickText(spec.label) || spec.key },
    {
      title: "数值",
      render: (_, spec) => (
        <span className="sf-spec-value">
          {[spec.value, spec.unit].filter(Boolean).join(" ")}
        </span>
      ),
    },
    {
      title: "来源",
      render: (_, spec) => <span className="sf-source-pill">{spec.verifiedSource}</span>,
    },
  ];

  return (
    <div className="sf-materials-review">
      <div className="sf-intake-section-title">解析文件</div>
      <Table<MaterialFileReport>
        size="small"
        rowKey={(file, index) => `${file.name}-${index}`}
        pagination={false}
        columns={fileColumns}
        dataSource={files}
        scroll={{ x: 600 }}
      />

      {result.skipped.length > 0 && (
        <Alert
          className="sf-intake-alert"
          type="info"
          showIcon
          message={`已跳过 ${result.skipped.length} 个文件，未纳入资料草稿`}
          description={
            <ul className="sf-warning-list sf-skipped-list">
              {result.skipped.map((file, index) => (
                <li key={`${file.path}-${index}`}>
                  <span className="sf-skipped-path">{file.path}</span>
                  <span className="muted-text">：{file.reason}</span>
                </li>
              ))}
            </ul>
          }
        />
      )}

      {!result.ai.configured && files.some((file) => file.status === "failed") && (
        <Alert
          className="sf-intake-alert"
          type="info"
          showIcon
          message="未配置 AI 抽取（本机 AGY CLI、Codex CLI 或 Mastra），PDF 和 Word 文件无法读取。可改传 Markdown / CSV，或手动粘贴资料。"
        />
      )}

      {draft.warnings.length > 0 && (
        <Alert
          className="sf-intake-alert"
          type={hasAiSource ? "warning" : "info"}
          showIcon
          message={hasAiSource ? "AI 抽取的内容请逐项核对" : "解析提示"}
          description={
            <ul className="sf-warning-list">
              {draft.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          }
        />
      )}

      <div className="sf-intake-section-title">公司概况</div>
      <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
        <Descriptions.Item label="品牌">
          {[draft.brandName.en, draft.brandName.zh].filter(Boolean).join(" / ") || "未识别"}
        </Descriptions.Item>
        <Descriptions.Item label="公司全称">{draft.legalName || "未识别"}</Descriptions.Item>
        <Descriptions.Item label="联系邮箱">{draft.contact.email || "未识别"}</Descriptions.Item>
        <Descriptions.Item label="联系电话">
          {[draft.contact.phone, draft.contact.whatsapp && `WhatsApp ${draft.contact.whatsapp}`]
            .filter(Boolean)
            .join(" · ") || "未识别"}
        </Descriptions.Item>
        <Descriptions.Item label="地址" span={2}>
          {address ? pickText(address.fullAddress) : "未识别"}
        </Descriptions.Item>
        {draft.foundedYear && (
          <Descriptions.Item label="成立年份">{draft.foundedYear}</Descriptions.Item>
        )}
        {draft.trustSignals.clientRegions.length > 0 && (
          <Descriptions.Item label="服务地区">
            {draft.trustSignals.clientRegions.join("、")}
          </Descriptions.Item>
        )}
        {draft.trustSignals.factoryMetrics.length > 0 && (
          <Descriptions.Item label="工厂实力" span={2}>
            {draft.trustSignals.factoryMetrics
              .map((metric) =>
                `${pickText(metric.label) || metric.key} ${[metric.value, metric.unit].filter(Boolean).join(" ")}`
              )
              .join("；")}
          </Descriptions.Item>
        )}
        {draft.companyProfile && (
          <Descriptions.Item label="公司简介" span={2}>
            <span className="sf-clamp-text">{pickText(draft.companyProfile.summary)}</span>
          </Descriptions.Item>
        )}
      </Descriptions>

      <div className="sf-intake-section-title">
        产品（{draft.products.length}）
      </div>
      <Table<ProductEntity>
        size="small"
        rowKey="slug"
        pagination={false}
        columns={productColumns}
        dataSource={draft.products}
        scroll={{ x: 560 }}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="未识别到产品，请检查资料中的产品标题与参数表"
            />
          ),
        }}
        expandable={{
          rowExpandable: (product) => product.specs.length > 0,
          expandedRowRender: (product) => (
            <Table<Spec>
              size="small"
              rowKey={(spec, index) => `${spec.key}-${index}`}
              pagination={false}
              columns={specColumns}
              dataSource={product.specs}
              scroll={{ x: 480 }}
            />
          ),
        }}
      />

      {(draft.highlights.length > 0 || draft.trustSignals.certifications.length > 0) && (
        <div className="sf-materials-extras">
          {draft.highlights.length > 0 && (
            <div>
              <div className="sf-intake-section-title">核心优势</div>
              <ul className="sf-highlight-list">
                {draft.highlights.map((item, index) => (
                  <li key={index}>
                    <strong>{pickText(item.title)}</strong>
                    <span>{pickText(item.description)}</span>
                    <span className="sf-source-pill">{item.verifiedSource}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {draft.trustSignals.certifications.length > 0 && (
            <div>
              <div className="sf-intake-section-title">认证资质</div>
              <Space wrap size={[6, 6]}>
                {draft.trustSignals.certifications.map((item) => (
                  <Tag key={item} color="green">
                    {item}
                  </Tag>
                ))}
              </Space>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
