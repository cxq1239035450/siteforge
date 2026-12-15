"use client";

import React, { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Empty,
  Modal,
  Segmented,
  Space,
  Tag,
  message,
} from "antd";
import {
  ClockCircleOutlined,
  ReloadOutlined,
  ScanOutlined,
} from "@ant-design/icons";
import {
  DEFAULT_MAINTENANCE_PIPELINES,
  type FaqDraftProposalItem,
  type MaintenanceExecutionSummary,
} from "@siteforge/contracts";
import {
  approveSiteFaqDraft,
  fetchMaintenanceSnapshot,
  runSiteMaintenance,
} from "../api";
import "./maintenance.css";

interface MaintenanceFlywheelViewProps {
  selectedSiteSlug: string;
}

const cadenceNames = {
  hourly: "每小时",
  daily: "每天",
  weekly: "每周",
  monthly: "每月",
};
const languageNames: Record<string, string> = {
  zh: "简体中文 (ZH)",
  en: "英语 (EN)",
  vi: "越南语 (VI)",
};

/** 换站时销毁旧站的弹窗、选中项与异步请求上下文。 */
export function MaintenanceFlywheelView({
  selectedSiteSlug,
}: MaintenanceFlywheelViewProps) {
  return selectedSiteSlug ? (
    <SiteMaintenance key={selectedSiteSlug} selectedSiteSlug={selectedSiteSlug} />
  ) : (
    <Card className="panel-card">
      <Empty description="请先选择已授权的站点" />
    </Card>
  );
}

/** 读取站点最近一次巡检记录，只有手动操作才发起巡检与问答发布。 */
function SiteMaintenance({
  selectedSiteSlug: slug,
}: MaintenanceFlywheelViewProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [snapshot, setSnapshot] = useState<MaintenanceExecutionSummary | null>(
    null
  );
  const [status, setStatus] = useState<
    "reading" | "running" | "publishing" | "idle"
  >("reading");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [history, setHistory] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchMaintenanceSnapshot(slug)
      .then((result) => {
        if (result && result.tenant_id !== slug)
          throw new Error("站点已切换，请刷新记录");
        if (active) setSnapshot(result);
      })
      .catch((err) => {
        if (active)
          setError(err instanceof Error ? err.message : "无法读取巡检记录");
      })
      .finally(() => {
        if (active) setStatus("idle");
      });
    return () => {
      active = false;
    };
  }, [slug, refresh]);

  const busy = status !== "idle";
  const pending =
    snapshot?.proposals.filter(
      (item) => item.status === "draft_pending_review"
    ) ?? [];
  const approved =
    snapshot?.proposals.filter((item) => item.status === "approved") ?? [];
  const rows = history ? approved : pending;
  const selected = rows.find((item) => item.id === selectedId);
  const sources = [
    ...new Set(
      selected?.groundedSourceRefs.filter((ref) => ref.trim()) ?? []
    ),
  ];
  const languages =
    snapshot?.locales ?? Object.keys(selected?.proposedFaq.question ?? {});
  const missingContent =
    !languages.length ||
    languages.some(
      (lang) =>
        !selected?.proposedFaq.question[lang]?.trim() ||
        !selected.proposedFaq.answer[lang]?.trim()
    );
  const canApprove =
    selected?.status === "draft_pending_review" &&
    snapshot?.tenant_id === slug &&
    !snapshot.snapshot_stale &&
    sources.length > 0 &&
    !missingContent &&
    !error;

  /** 使用只读接口重新加载，清除过期审批上下文。 */
  const reload = () => {
    setSelectedId("");
    setConfirmed(false);
    setStatus("reading");
    setError("");
    setRefresh((value) => value + 1);
  };

  /** 执行清单巡检，不自动应用重定向或发布草稿。 */
  const run = async () => {
    if (busy || selected) return;
    setStatus("running");
    setError("");
    try {
      const result = await runSiteMaintenance(slug);
      if (result.tenant_id !== slug)
        throw new Error("巡检结果不属于当前站点，请刷新记录");
      setSnapshot(result);
      setHistory(false);
      messageApi.success(`巡检完成，已核验 ${result.scanned_pages} 个编译页面`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "巡检失败，请重新读取记录"
      );
    } finally {
      setStatus("idle");
    }
  };

  /** 仅对用户确认过的当前版本草稿发起发布，过期后要求重新核对。 */
  const publish = async () => {
    if (busy || !selected || !confirmed || !canApprove) return;
    setStatus("publishing");
    try {
      const result = await approveSiteFaqDraft(slug, selected.id);
      if (result.tenant_id !== slug)
        throw new Error("发布结果与当前站点不符，请刷新记录");
      setSnapshot(result);
      messageApi.success(`已发布 ${selected.productSlug} 的多语种买家问答`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "发布未确认，请刷新记录后检查"
      );
    } finally {
      setSelectedId("");
      setConfirmed(false);
      setStatus("idle");
    }
  };

  /** 每次打开都需对本条草稿重新确认。 */
  const openDraft = (draft: FaqDraftProposalItem) => {
    setConfirmed(false);
    setSelectedId(draft.id);
  };

  return (
    <div className="sf-maintain">
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>自动化运维与 FAQ 飞轮</h1>
          <p>
            巡检多语言路由内链与双向 Hreflang 完整性，基于最新核验规格起草买家常见问题并在人工审批后重新编译整站。
          </p>
        </div>
        <Space wrap>
          <Button icon={<ReloadOutlined />} disabled={busy} onClick={reload}>
            刷新快照
          </Button>
          <Button
            type="primary"
            icon={<ScanOutlined />}
            loading={status === "running"}
            disabled={busy || !!selected}
            onClick={run}
          >
            执行整站巡检
          </Button>
        </Space>
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            <Button size="small" disabled={busy} onClick={reload}>
              重新读取
            </Button>
          }
        />
      )}
      {snapshot?.snapshot_stale && (
        <Alert
          type="warning"
          showIcon
          message="站点事实档案已发生变更，旧批次草稿暂不可直接发布；请点击右上角「执行整站巡检」重新对齐最新参数。"
        />
      )}

      <Card className="panel-card" loading={status === "reading"}>
        <div className="sf-maintain-head">
          <strong>最近一次整站巡检快照</strong>
          <Tag color={snapshot?.executed_at ? "geekblue" : "default"}>
            {snapshot?.executed_at
              ? `执行于 ${new Date(snapshot.executed_at).toLocaleString("zh-CN", { hour12: false })}`
              : "尚未执行巡检"}
          </Tag>
        </div>
        {snapshot?.executed_at ? (
          <dl className="sf-check-grid">
            <div className="sf-check-tile is-neutral">
              <dt>扫描 SSR 页面</dt>
              <dd>{snapshot.scanned_pages}</dd>
            </div>
            <div className="sf-check-tile">
              <dt>站内失效链接</dt>
              <dd data-issue={!!snapshot.broken_links}>
                {snapshot.broken_links}
              </dd>
            </div>
            <div className="sf-check-tile">
              <dt>Hreflang 互链异常</dt>
              <dd data-issue={!!snapshot.broken_hreflang_pairs}>
                {snapshot.broken_hreflang_pairs}
              </dd>
            </div>
            <div className="sf-check-tile">
              <dt>6 层审计阻断项</dt>
              <dd data-issue={!!snapshot.blockers_count}>
                {snapshot.blockers_count}
              </dd>
            </div>
          </dl>
        ) : null}
        <p className="muted-text sf-check-note">
          手动巡检针对已编译整站路由图谱运行静态核验，并根据在册量化规格生成待审买家问答草案，不会擅自篡改线上配置。
        </p>
      </Card>

      <Card className="panel-card" loading={status === "reading"}>
        <div className="sf-maintain-head">
          <Space size={8}>
            <strong>买家 FAQ 飞轮草案</strong>
            <span className="sf-count-pill">{rows.length}</span>
          </Space>
          <Segmented
            value={history ? "approved" : "pending"}
            options={[
              { label: `待人工审核 (${pending.length})`, value: "pending" },
              { label: `已审批上线 (${approved.length})`, value: "approved" },
            ]}
            onChange={(value) => setHistory(value === "approved")}
          />
        </div>

        {rows.length === 0 ? (
          <div style={{ paddingBlock: 18 }}>
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                error
                  ? "暂时无法读取问答记录"
                  : history
                    ? "暂无已审批上线的历史问答"
                    : "当前无待审核问答（可点击「执行整站巡检」扫描新草案）"
              }
            />
          </div>
        ) : (
          <div className="sf-draft-list">
            {rows.map((item) => (
              <div key={item.id} className="sf-draft-row">
                <div>
                  <div className="sf-draft-meta">
                    <span className="mono-chip">{item.productSlug}</span>
                    <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                      {new Set(item.groundedSourceRefs).size} 处参数依据
                    </Tag>
                    {history && (
                      <Tag color="success" style={{ marginInlineEnd: 0 }}>
                        已写入档案并上线
                      </Tag>
                    )}
                  </div>
                  <div className="sf-draft-question">
                    {item.proposedFaq.question.zh ??
                      item.proposedFaq.question.en ??
                      Object.values(item.proposedFaq.question)[0]}
                  </div>
                </div>
                <Button
                  type={history || snapshot?.snapshot_stale ? "default" : "primary"}
                  ghost={!history && !snapshot?.snapshot_stale}
                  disabled={busy}
                  onClick={() => openDraft(item)}
                >
                  {history || snapshot?.snapshot_stale
                    ? "查看内容"
                    : "审核并发布"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="panel-card">
        <div className="sf-maintain-head">
          <strong>标准周期巡检流水线规划</strong>
          <Tag icon={<ClockCircleOutlined />}>规划参考 · 需外部 Cron 触发</Tag>
        </div>
        <p className="muted-text sf-check-note">
          可通过 CLI 命令 <code>pnpm site:maintain {slug}</code> 接入外部定时调度器按以下建议周期执行：
        </p>
        <div className="sf-plan-grid">
          {DEFAULT_MAINTENANCE_PIPELINES.map((job) => (
            <div className="sf-plan-card" key={job.id}>
              <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                {cadenceNames[job.cadence]}
              </Tag>
              <span>{job.name}</span>
            </div>
          ))}
        </div>
      </Card>

      <Modal
        open={!!selected}
        width={700}
        title={history ? "已上线买家问答详情" : "审核并发布多语种买家问答"}
        onCancel={() => setSelectedId("")}
        closable={!busy}
        maskClosable={!busy}
        keyboard={!busy}
        footer={
          history ? null : (
            <Space wrap>
              <Button onClick={() => setSelectedId("")} disabled={busy}>
                取消
              </Button>
              <Button
                type="primary"
                loading={status === "publishing"}
                disabled={!confirmed || !canApprove || busy}
                onClick={publish}
              >
                确认核验并发布上线
              </Button>
            </Space>
          )
        }
      >
        {selected && (
          <div className="sf-faq-review">
            <Space wrap size={8}>
              <span className="muted-text">目标站点</span>
              <span className="mono-chip">/{slug}/</span>
              <span className="muted-text">关联产品</span>
              <span className="mono-chip">{selected.productSlug}</span>
            </Space>

            {!history && (
              <Alert
                type={snapshot?.snapshot_stale ? "warning" : "info"}
                showIcon
                message={
                  snapshot?.snapshot_stale
                    ? "当前草稿已过期，请先重新执行整站巡检"
                    : "批准后将写入该租户 dossier.json 单一事实源，并自动重编译首页、产品详情页及 FAQPage JSON-LD。"
                }
              />
            )}

            <div>
              <strong style={{ fontSize: 13, color: "#334155" }}>
                绑定事实溯源锚点
              </strong>
              <div className="sf-faq-refs">
                {sources.length
                  ? sources.map((ref) => <code key={ref}>{ref}</code>)
                  : "未提供溯源锚点"}
              </div>
            </div>

            {languages.map((lang) => (
              <section key={lang} className="sf-faq-lang-card">
                <Tag color="geekblue">{languageNames[lang] ?? lang}</Tag>
                <strong>
                  {selected.proposedFaq.question[lang] || "缺少该语种问题"}
                </strong>
                <p>{selected.proposedFaq.answer[lang] || "缺少该语种回答"}</p>
              </section>
            ))}

            {!history && (!sources.length || missingContent) && (
              <Alert
                type="warning"
                message="缺少溯源出处或部分语种译文，服务端禁止直接发布"
                showIcon
              />
            )}

            {!history && (
              <div className="sf-faq-confirm-box">
                <Checkbox
                  checked={confirmed}
                  disabled={busy || !canApprove}
                  onChange={(event) => setConfirmed(event.target.checked)}
                >
                  我已对照原始手册核验上述全部语种问答参数无误，确认对外发布
                </Checkbox>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
