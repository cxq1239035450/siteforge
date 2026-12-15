"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  List,
  Progress,
  Segmented,
  Skeleton,
  Space,
  Tag,
} from "antd";
import {
  FileSearchOutlined,
  GlobalOutlined,
  ReadOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import type {
  AuditFinding,
  SessionProfile,
  SiteAuditPayload,
} from "@siteforge/contracts";
import { runSiteAudit } from "../api";
import "./seo-audit.css";

interface SeoGeoAuditViewProps {
  session: SessionProfile;
  selectedSiteSlug: string;
}

const checks = {
  "gatekeeper-indexing": [
    "SEO",
    "索引准入与规范网址",
    "校验 Canonical 规范网址与编译路由一致性",
    "校验 Canonical、meta robots 与索引指令",
  ],
  "i18n-hreflang": [
    "SEO",
    "多语种 Hreflang 互链",
    "校验 x-default 默认语言、译文路由与双向回链",
    "校验 html[lang]、多语言 alternate 与目录规范",
  ],
  "cwv-performance": [
    "SEO",
    "首屏媒体与图像标记",
    "",
    "校验 LCP 主图 fetchpriority、懒加载冲突与 alt 属性",
  ],
  "snippability-parsing": [
    "GEO",
    "AI 片段抽取与语义结构",
    "校验产品规格表与买家 FAQ 问答区块完整性",
    "校验唯一 H1 主标题、语义化 HTML 表格与折叠问答",
  ],
  "eeat-geo-evidence": [
    "GEO",
    "量化事实与溯源锚点",
    "核对每项规格是否绑定原始资料出处字段",
    "统计量化技术参数密度并拦截无依据夸大宣传词",
  ],
  "schema-parity": [
    "GEO",
    "JSON-LD 与正文一致性",
    "交叉核对 Product / FAQPage 结构化数据与区块字段",
    "交叉核对页面 JSON-LD 脚本与可见静态正文文本",
  ],
} as const;
const layers = Object.keys(checks) as AuditFinding["layer"][];
const levels = { blocker: "阻断项", warning: "需核实", opportunity: "可优化" };
const colors = { blocker: "error", warning: "warning", opportunity: "geekblue" };

/** 按站点切换重建视图，避免显示上一家企业的审计报告。 */
export function SeoGeoAuditView(props: SeoGeoAuditViewProps) {
  return (
    <AuditWorkspace
      key={props.selectedSiteSlug + ":" + props.session.role}
      {...props}
    />
  );
}

/** 把站点编译清单诊断和外部单页 HTML 抓取诊断放在隔离的请求上下文中。 */
function AuditWorkspace({ session, selectedSiteSlug }: SeoGeoAuditViewProps) {
  const [mode, setMode] = useState("site");
  const [target, setTarget] = useState("");
  const [task, setTask] = useState("all");
  const [layer, setLayer] = useState<AuditFinding["layer"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<SiteAuditPayload | null>(null);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const external = session.role === "admin" && mode === "url";

  /** 仅最后一次请求可以更新报告，失败时不保留旧检查结论。 */
  async function execute(url?: string) {
    const id = ++requestId.current;
    setError("");
    setLoading(true);
    setReport(null);
    setLayer(null);
    try {
      const result = await runSiteAudit(selectedSiteSlug, url);
      if (requestId.current === id) setReport(result);
    } catch (err) {
      if (requestId.current === id)
        setError(
          err instanceof Error ? err.message : "检查未完成，请稍后重试。"
        );
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }

  useEffect(() => {
    if (selectedSiteSlug && !external) void execute();
    return () => {
      requestId.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [external, selectedSiteSlug]);

  /** 清除过期报告，切换范围时取消尚未返回的结果。 */
  function clearResult() {
    requestId.current++;
    setReport(null);
    setError("");
    setLoading(false);
    setTask("all");
    setLayer(null);
  }

  if (!selectedSiteSlug) {
    return (
      <Card className="panel-card">
        <Empty description="请先选择要检查的站点" />
      </Card>
    );
  }

  const findings = report
    ? [...report.confirmedBlockers, ...report.recommendations]
    : [];
  const filtered = findings.filter((f) =>
    layer ? f.layer === layer : task === "all" || checks[f.layer][0] === task
  );
  const html = report?.scope === "html";

  return (
    <div className="sf-audit">
      <div className="page-heading">
        <div>
          <h1>6 层技术 SEO &amp; GEO 审计</h1>
          <p>
            系统排查多语言 Hreflang 索引准入、AI 回答引擎片段抽取度及 JSON-LD
            结构化数据与静态正文的事实一致性。
          </p>
        </div>
        {session.role === "admin" && (
          <Segmented
            value={mode}
            options={[
              { label: "当前站点编译清单", value: "site" },
              { label: "外部 URL 抓取", value: "url" },
            ]}
            onChange={(v) => {
              clearResult();
              setMode(String(v));
            }}
          />
        )}
      </div>

      <Card className="sf-audit-bar">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void execute(external ? target.trim() : undefined);
          }}
        >
          {external ? (
            <Input
              required
              type="url"
              aria-label="外部页面网址"
              placeholder="https://example.com/en/products/ap-400"
              value={target}
              onChange={(event) => {
                clearResult();
                setTarget(event.target.value);
              }}
            />
          ) : (
            <div>
              <strong style={{ color: "#0f172a" }}>
                已编译多语种整站清单审计
              </strong>
              <div className="sf-audit-note">
                静态校验全部已生成路由、双向 Hreflang、规格溯源锚点与 JSON-LD
                图谱，不发起外部网络请求。
              </div>
            </div>
          )}
          <Button
            type="primary"
            htmlType="submit"
            icon={external ? <FileSearchOutlined /> : <ReloadOutlined />}
            disabled={external && !target.trim()}
            loading={loading}
          >
            {external ? "抓取并审计单页" : "重新执行审计"}
          </Button>
        </form>
        {external && (
          <div className="sf-audit-note">
            爬虫可能返回渲染后的 HTML。若网址与本站清单中的规范网址完全一致，会保存最近一页的检查摘要供智能复核。
          </div>
        )}
      </Card>

      {error && <Alert type="error" showIcon message={error} />}
      {loading && (
        <Card>
          <Skeleton active paragraph={{ rows: 5 }} />
        </Card>
      )}

      {report && (
        <>
          <div className="sf-audit-summary-grid">
            <div className="sf-audit-summary-tile">
              <div>
                <div className="sf-audit-summary-label">综合准备度评分</div>
                <div className="sf-audit-summary-val">
                  {report.overallScore} <span style={{ fontSize: 14, fontWeight: 500, color: "#64748b" }}>/ 100</span>
                </div>
                <div className="sf-audit-summary-sub">
                  {html ? "单页 HTML · " + report.extractionMode : "站点编译清单"}
                  {html && <div>{report.workspaceEvidenceSaved ? "摘要已纳入本站复核" : "仅本次查看"}</div>}
                </div>
              </div>
              <Progress
                type="circle"
                size={58}
                percent={report.overallScore}
                strokeColor={report.overallScore >= 90 ? "#059669" : "#4f46e5"}
              />
            </div>

            <div className="sf-audit-summary-tile is-metric">
              <span className="sf-audit-summary-label">覆盖页面 / 路由</span>
              <strong className="sf-audit-summary-val">
                {report.metrics.pagesAudited}
              </strong>
              <span className="sf-audit-summary-sub">
                {new Date(report.auditedAt).toLocaleString("zh-CN", {
                  hour12: false,
                })}
              </span>
            </div>

            <div className="sf-audit-summary-tile is-metric">
              <span className="sf-audit-summary-label">量化参数与规格表</span>
              <strong className="sf-audit-summary-val">
                {report.metrics.quantitativeFactsCount}
              </strong>
              <span className="sf-audit-summary-sub">
                关联 {report.metrics.tablesCount} 张结构化表格
              </span>
            </div>

            <div className="sf-audit-summary-tile is-metric">
              <span className="sf-audit-summary-label">JSON-LD 实体与问答</span>
              <strong className="sf-audit-summary-val">
                {report.metrics.jsonLdEntitiesValidated}
              </strong>
              <span className="sf-audit-summary-sub">
                含 {report.metrics.faqItemsCount} 条可抽取 FAQ
              </span>
            </div>
          </div>

          <div className="sf-audit-groups">
            {(["SEO", "GEO"] as const).map((group) => (
              <Card key={group} className="sf-audit-group">
                <h2>
                  {group === "SEO" ? <GlobalOutlined /> : <ReadOutlined />}
                  {group === "SEO"
                    ? "SEO · 搜索索引准入与多语言架构"
                    : "GEO · AI 回答引擎引用与事实对齐"}
                </h2>
                {layers
                  .filter((key) => checks[key][0] === group)
                  .map((key) => {
                    const count = findings.filter((f) => f.layer === key).length;
                    const checked = report.checkedLayers?.includes(key);
                    return (
                      <button
                        type="button"
                        className="sf-audit-check"
                        key={key}
                        aria-pressed={layer === key}
                        disabled={!checked}
                        onClick={() => {
                          setTask(group);
                          setLayer(layer === key ? null : key);
                        }}
                      >
                        <span>
                          <strong>{checks[key][1]}</strong>
                          <span className="sf-audit-note">
                            {checks[key][html ? 3 : 2] || "需在 HTML 单页模式下检测"}
                          </span>
                        </span>
                        <span
                          className={`sf-audit-badge ${
                            !checked
                              ? "is-muted"
                              : count
                                ? "is-attention"
                                : "is-ok"
                          }`}
                        >
                          {!checked
                            ? "未纳入"
                            : count
                              ? `${count} 项发现`
                              : "通过"}
                        </span>
                      </button>
                    );
                  })}
              </Card>
            ))}
          </div>

          <Card className="sf-audit-findings">
            <div className="sf-audit-meta">
              <Space wrap size={10}>
                <h2>诊断发现与整改建议</h2>
                <Tag
                  color={report.confirmedBlockers.length ? "error" : "success"}
                  style={{ marginInlineEnd: 0 }}
                >
                  {report.confirmedBlockers.length} 项阻断
                </Tag>
                <Tag style={{ marginInlineEnd: 0 }}>
                  {report.recommendations.length} 项优化建议
                </Tag>
                {layer && (
                  <Tag
                    color="geekblue"
                    closable
                    onClose={() => setLayer(null)}
                    style={{ marginInlineEnd: 0 }}
                  >
                    筛选：{checks[layer][1]}
                  </Tag>
                )}
              </Space>

              <Segmented
                value={layer ? "" : task}
                onChange={(value) => {
                  setTask(String(value));
                  setLayer(null);
                }}
                options={[{ label: "全部层级", value: "all" }, "SEO", "GEO"]}
              />
            </div>

            <List
              dataSource={filtered}
              pagination={
                filtered.length > 6
                  ? { pageSize: 6, showSizeChanger: false }
                  : false
              }
              key={layer || task}
              locale={{
                emptyText: (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description="当前筛选层级下未发现阻断或待优化问题"
                  />
                ),
              }}
              renderItem={(item) => (
                <List.Item>
                  <div className="sf-audit-item">
                    <div className="sf-audit-item-head">
                      <Tag
                        color={colors[item.severity]}
                        style={{ marginInlineEnd: 0 }}
                      >
                        {levels[item.severity]}
                      </Tag>
                      <strong style={{ color: "#0f172a" }}>
                        {item.message}
                      </strong>
                      <span className="sf-audit-item-layer">
                        {checks[item.layer][0]} · {checks[item.layer][1]}
                      </span>
                      <span className="mono-chip">{item.urlOrFile}</span>
                    </div>
                    {item.evidence && (
                      <div className="sf-audit-item-row">
                        <b>实测证据</b>
                        <span className="sf-audit-evidence">
                          {item.evidence}
                        </span>
                      </div>
                    )}
                    <div className="sf-audit-item-row">
                      <b>整改建议</b>
                      <span>{item.remediation}</span>
                    </div>
                  </div>
                </List.Item>
              )}
            />
          </Card>
        </>
      )}
    </div>
  );
}
