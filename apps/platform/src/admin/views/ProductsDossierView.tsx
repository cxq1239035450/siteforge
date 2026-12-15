"use client";

import React, { useEffect, useState } from "react";
import { Alert, Card, Collapse, Empty, Space, Table, Tag } from "antd";
import { FileProtectOutlined, FileTextOutlined } from "@ant-design/icons";
import type { ProductEntity, SiteProductsPayload } from "@siteforge/contracts";
import { fetchSiteProducts } from "../api";
import "./intake.css";

interface ProductsDossierViewProps {
  selectedSiteSlug: string;
}

/** 将原稿行号和原始资料页码显示为便于人工复核的溯源徽标。 */
function SourceLabel({ source }: { source?: string }) {
  if (!source?.trim()) return <Tag color="warning">未记录来源</Tag>;
  const line = source.match(/^admin-dossier-intake\.md#L(\d+)$/);
  if (line) {
    return (
      <span className="sf-source-pill" title={source}>
        <FileTextOutlined style={{ color: "#4f46e5" }} />
        建站录入表 · 第 {line[1]} 行
      </span>
    );
  }
  const page = source.match(/^([^#]+)#p(\d+)$/i);
  if (page) {
    return (
      <span className="sf-source-pill" title={source}>
        <FileProtectOutlined style={{ color: "#4f46e5" }} />
        {page[1]} · 第 {page[2]} 页
      </span>
    );
  }
  return (
    <span className="sf-source-pill">
      <FileProtectOutlined style={{ color: "#64748b" }} />
      {source}
    </span>
  );
}

/** 将产品名、应用场景、参数表与已核验买家问答并排呈现，方便人工逐项核对。 */
function ProductCard({ product }: { product: ProductEntity }) {
  const name = product.names.zh || product.names.en || product.slug;
  const duplicateKeys = new Set<string>();
  const seen = new Set<string>();
  for (const spec of product.specs) {
    if (seen.has(spec.key)) duplicateKeys.add(spec.key);
    seen.add(spec.key);
  }

  return (
    <Card className="panel-card sf-intake-card sf-spec-product">
      <div className="sf-intake-row">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 16, color: "#0f172a" }}>{name}</strong>
            {product.sku && <span className="mono-chip">SKU: {product.sku}</span>}
          </div>
          {product.names.en && product.names.en !== name && (
            <div className="muted-text" style={{ fontSize: 13, marginTop: 3 }}>
              {product.names.en}
            </div>
          )}
        </div>
        <Space wrap size={6}>
          <Tag color="geekblue">{product.specs.length} 项量化参数</Tag>
          <Tag>{product.faqs.length} 条买家问答</Tag>
        </Space>
      </div>

      {(product.summaries.zh || product.summaries.en) && (
        <p className="sf-product-summary">
          {product.summaries.zh || product.summaries.en}
        </p>
      )}

      {product.applications.length > 0 && (
        <div style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span className="muted-text" style={{ fontSize: 12.5 }}>
            适用工艺场景：
          </span>
          {product.applications.map((app) => (
            <Tag key={app}>{app}</Tag>
          ))}
        </div>
      )}

      <Table
        size="small"
        rowKey="id"
        pagination={false}
        scroll={{ x: 580 }}
        dataSource={product.specs.map((spec, id) => ({ ...spec, id }))}
        locale={{ emptyText: "尚未录入产品技术参数" }}
        columns={[
          {
            title: "技术参数名称",
            render: (_, spec) => (
              <div>
                <div style={{ fontWeight: 500, color: "#0f172a", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span>{spec.label.zh || spec.label.en || spec.key}</span>
                  {duplicateKeys.has(spec.key) && (
                    <Tag color="warning">重名待核对</Tag>
                  )}
                </div>
                {spec.label.zh &&
                  spec.label.en &&
                  spec.label.zh !== spec.label.en && (
                    <div className="muted-text" style={{ fontSize: 12 }}>
                      {spec.label.en}
                    </div>
                  )}
              </div>
            ),
          },
          {
            title: "核验数值与单位",
            width: 210,
            render: (_, spec) =>
              spec.value.trim() ? (
                <strong className="sf-spec-value">
                  {spec.value}
                  {spec.unit ? ` ${spec.unit}` : ""}
                </strong>
              ) : (
                <Tag color="warning">未填数值</Tag>
              ),
          },
          {
            title: "资料溯源依据",
            width: 240,
            render: (_, spec) => <SourceLabel source={spec.verifiedSource} />,
          },
        ]}
      />

      {product.faqs.length > 0 && (
        <Collapse
          size="small"
          style={{ marginTop: 16, background: "#f8fafc" }}
          items={product.faqs.map((faq, index) => ({
            key: String(index),
            label: (
              <span style={{ fontWeight: 500, color: "#0f172a" }}>
                {faq.question.zh || faq.question.en}
              </span>
            ),
            children: (
              <Space direction="vertical" size={6} style={{ width: "100%" }}>
                <div style={{ color: "#334155", lineHeight: 1.65 }}>
                  {faq.answer.zh || faq.answer.en}
                </div>
                {faq.answer.zh &&
                  faq.answer.en &&
                  faq.answer.zh !== faq.answer.en && (
                    <div className="muted-text" style={{ fontSize: 12.5 }}>
                      {faq.answer.en}
                    </div>
                  )}
                <div style={{ marginTop: 4 }}>
                  <SourceLabel source={faq.verifiedSource} />
                </div>
              </Space>
            ),
          }))}
        />
      )}
    </Card>
  );
}

/** 切换站点时清除旧档案，避免延迟响应把上一家企业的资料写回当前视图。 */
export function ProductsDossierView({
  selectedSiteSlug,
}: ProductsDossierViewProps) {
  const [payload, setPayload] = useState<SiteProductsPayload | null>(null);
  const [error, setError] = useState("");
  const active = payload?.site_slug === selectedSiteSlug ? payload : null;

  useEffect(() => {
    let disposed = false;
    setPayload(null);
    setError("");
    if (!selectedSiteSlug) return;
    fetchSiteProducts(selectedSiteSlug)
      .then((data) => {
        if (!disposed) setPayload(data);
      })
      .catch((err) => {
        if (!disposed)
          setError(err instanceof Error ? err.message : "读取产品资料失败");
      });
    return () => {
      disposed = true;
    };
  }, [selectedSiteSlug]);

  const totalSpecs =
    active?.products.reduce((sum, p) => sum + p.specs.length, 0) ?? 0;
  const totalFaqs =
    active?.products.reduce((sum, p) => sum + p.faqs.length, 0) ?? 0;

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>产品与事实档案 (SSOT)</h1>
          <p>
            集中核验当前站点的单一事实源产品实体、量化技术参数表与买家常见问题，杜绝前台与结构化数据出现无依据参数。
          </p>
        </div>
        {active && active.certifications.length > 0 && (
          <Space wrap size={6}>
            <span className="muted-text" style={{ fontSize: 12.5 }}>
              企业认证资质：
            </span>
            {active.certifications.map((cert) => (
              <Tag key={cert} color="geekblue" style={{ marginInlineEnd: 0 }}>
                {cert}
              </Tag>
            ))}
          </Space>
        )}
      </div>

      {active && active.products.length > 0 && (
        <div className="sf-dossier-stats">
          <div className="sf-dossier-stat-tile">
            <span>在册核验产品</span>
            <strong>{active.products.length}</strong>
          </div>
          <div className="sf-dossier-stat-tile">
            <span>量化技术参数</span>
            <strong>{totalSpecs}</strong>
          </div>
          <div className="sf-dossier-stat-tile">
            <span>已发布买家问答</span>
            <strong>{totalFaqs}</strong>
          </div>
          <div className="sf-dossier-stat-tile">
            <span>国际认证记录</span>
            <strong>{active.certifications.length}</strong>
          </div>
        </div>
      )}

      {error ? (
        <Alert showIcon type="error" message={error} />
      ) : !active?.products.length ? (
        <Card
          className="panel-card sf-intake-card"
          loading={!!selectedSiteSlug && !active}
        >
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              selectedSiteSlug
                ? "当前站点尚未录入核验产品"
                : "请先在上方选择站点查看产品档案"
            }
          />
        </Card>
      ) : (
        <>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message="溯源核验提示：每项参数均关联原始检验文件页码或建站录入表行号；对外交付前请对照原件做最终人工复核。"
          />
          {active.products.map((product) => (
            <ProductCard key={product.slug} product={product} />
          ))}
        </>
      )}
    </div>
  );
}
