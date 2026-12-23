"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Alert, Button, Card, Col, Descriptions, Empty, Input, Popconfirm, Progress, Row, Skeleton, Space, Statistic, Tag, Typography, message,
} from "antd";
import { ReloadOutlined, RollbackOutlined, SendOutlined, ThunderboltOutlined } from "@ant-design/icons";
import type {
  EnterpriseProfile, OptimizableField, SiteOptimizeHistory, SiteOptimizeTurn, StorefrontSelectionChoice,
} from "@siteforge/contracts";
import {
  AdminRequestError, fetchEnterpriseProfile, fetchOptimizeHistory, rebuildSiteFromProfile, sendOptimizeMessage, undoOptimizeChange,
} from "../api";
import { BuildRunTimeline } from "./BuildRunTimeline";
import { PreviewButton } from "./BuildControls";
import { ProfileFactsPanel } from "./ProfileFactsPanel";

const CHOICE_LABELS: Record<keyof StorefrontSelectionChoice, { title: string; values: Record<string, string> }> = {
  hero: {
    title: "首屏版式",
    values: {
      split: "左文右图",
      banner: "整幅色块",
      centered: "居中标题",
      "editorial-fullbleed": "全幅画册深底",
      "bento-showcase": "拼盘网格",
      "industrial-spec": "工业规格总览",
    },
  },
  cards: { title: "卡片样式", values: { flat: "无边框", bordered: "描边", elevated: "投影浮起" } },
  journey: { title: "首页路径", values: { collections: "先系列目录", capabilities: "先工厂能力", comparison: "先参数对比" } },
  detail: { title: "详情页顺序", values: { evidence: "先工厂证据", sampling: "先选样问答" } },
  layout: { title: "目录版式", values: { editorial: "杂志式目录", standard: "标准目录" } },
  proof: { title: "证据顺序", values: { facilities: "先设施", process: "先工艺" } },
  question: { title: "问答依据", values: { features: "定性特征", specifications: "数值规格" } },
};

const VISUAL_TOKEN_VALUES: Record<string, Record<string, string>> = {
  surface_mood: {
    "clean-white": "纯白清爽",
    "warm-editorial": "暖调画册",
    "industrial-grid": "精密网格",
    "dark-tech": "深色科技",
  },
  density: { airy: "大留白", balanced: "标准", compact: "紧凑高密度" },
  section_rhythm: { uniform: "统一底色", "alternating-tint": "交替浅底", "high-contrast-bands": "深色对比带" },
  button_style: { solid: "实心按钮", pill: "胶囊圆弧", "outline-mono": "等宽线框", "underline-editorial": "编辑部底线" },
  media_frame: { "edge-to-edge": "满出血", "framed-border": "精密画框", "studio-cutout": "棚拍留白" },
  typography_mood: {
    "modern-sans": "现代无衬线",
    "editorial-serif": "优雅衬线",
    "technical-mono": "工程等宽",
    "geometric-bold": "粗黑几何",
  },
};

const FIELD_LABELS: Record<OptimizableField, string> = {
  hero: "首屏版式",
  cards: "卡片样式",
  journey: "首页路径",
  detail: "详情页顺序",
  primary_color: "主色",
  accent_color: "强调色",
  surface_mood: "视觉气质",
  density: "版面密度",
  section_rhythm: "区块节奏",
  button_style: "按钮形态",
  media_frame: "图片画框",
  typography_mood: "排版气质",
  block_variant: "区块变体",
  block_tone: "区块色调",
  block_columns: "区块列数",
  block_media_ratio: "区块画幅",
};

const TURN_STATUS: Record<SiteOptimizeTurn["status"], { color: string; label: string }> = {
  applied: { color: "success", label: "已应用" },
  rejected: { color: "error", label: "已拒绝" },
  "no-change": { color: "default", label: "无改动" },
  undone: { color: "warning", label: "已撤销" },
  failed: { color: "error", label: "失败" },
};

const LOCK_LABELS = { build: "自动建站", optimize: "对话优化", undo: "撤销", extract: "读图提取", facts: "保存补充事实" } as const;

/** 把枚举值翻译为中文；颜色字段原样显示色值。 */
function valueLabel(field: OptimizableField, value: string) {
  if (field === "primary_color" || field === "accent_color") return value;
  if (field in VISUAL_TOKEN_VALUES) return VISUAL_TOKEN_VALUES[field][value] ?? value;
  return CHOICE_LABELS[field as keyof StorefrontSelectionChoice]?.values[value] ?? value;
}

/** 色块加色值，便于肉眼核对主色与强调色。 */
function Swatch({ color }: { color: string }) {
  return (
    <Space size={6}>
      <span aria-hidden style={{ display: "inline-block", inlineSize: 16, blockSize: 16, borderRadius: 4, background: color, border: "1px solid #e2e8f0" }} />
      <code>{color}</code>
    </Space>
  );
}

/** 单轮对话：管理员原话、模型解读、实际改动、质量分与问题数前后对比。 */
function TurnItem({ turn }: { turn: SiteOptimizeTurn }) {
  const scoreDiff = turn.score_before !== null && turn.score_after !== null ? turn.score_after - turn.score_before : null;
  return (
    <div className="profile-turn">
      <div className="profile-turn-user">
        <span className="muted-text" style={{ fontSize: 12 }}>{turn.actor} · {new Date(turn.at).toLocaleString()}</span>
        <div>{turn.message}</div>
      </div>
      <div className="profile-turn-reply">
        <Space size={6} wrap>
          <Tag color={TURN_STATUS[turn.status].color} style={{ marginInlineEnd: 0 }}>{TURN_STATUS[turn.status].label}</Tag>
          <span>{turn.reply}</span>
        </Space>
        {turn.changes.length ? (
          <ul className="profile-turn-changes">
            {turn.changes.map((c) => (
              <li key={c.field}>{FIELD_LABELS[c.field]}：{valueLabel(c.field, c.before)} → {valueLabel(c.field, c.after)}</li>
            ))}
          </ul>
        ) : null}
        {turn.ignored.length ? <div className="muted-text" style={{ fontSize: 12 }}>未执行：{turn.ignored.join("；")}</div> : null}
        {turn.score_before !== null && turn.score_after !== null ? (
          <div className="muted-text" style={{ fontSize: 12 }}>
            质量分 {turn.score_before} → {turn.score_after}
            {scoreDiff ? `（${scoreDiff > 0 ? "+" : ""}${scoreDiff}）` : ""} · 问题 {turn.findings_before ?? "-"} → {turn.findings_after ?? "-"}
          </div>
        ) : null}
        {turn.warning ? <Alert type={turn.status === "rejected" ? "error" : "warning"} showIcon message={turn.warning} style={{ marginTop: 6 }} /> : null}
      </div>
    </div>
  );
}

/** 企业画像：租户只读查看本站画像与建站过程；管理员可按画像自动建站，并用对话调整版式与配色。 */
export function EnterpriseProfileView({ slug, previewUrl, onSiteChanged }: {
  slug: string;
  previewUrl?: string;
  onSiteChanged?: () => void;
}) {
  const [profile, setProfile] = useState<EnterpriseProfile | null>(null);
  const [history, setHistory] = useState<SiteOptimizeHistory | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "build" | "optimize" | "undo">("");
  const [jobId, setJobId] = useState<string>();
  const [draft, setDraft] = useState("");
  const [showAllFacts, setShowAllFacts] = useState(false);
  const [factsBusy, setFactsBusy] = useState(false);
  const [messageApi, contextHolder] = message.useMessage();

  /** 重新读取画像与对话记录。 */
  const refresh = useCallback(async () => {
    try {
      const next = await fetchEnterpriseProfile(slug);
      setProfile(next);
      setError("");
      if (next.can_manage) setHistory(await fetchOptimizeHistory(slug));
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取企业画像失败");
    }
  }, [slug]);

  useEffect(() => {
    setProfile(null);
    setJobId(undefined);
    setHistory(null);
    void refresh();
  }, [refresh]);

  /** 按画像重新跑完整七类职责，完成后刷新时间线。 */
  async function runBuild() {
    setBusy("build");
    try {
      const run = await rebuildSiteFromProfile(slug);
      if ("task" in run) {
        setJobId(run.task.id);
        messageApi.success("已提交建站任务，可在版本记录或任务中心跟踪");
      } else {
        messageApi.success("候选已生成，质量分 " + run.quality.total_score);
        onSiteChanged?.();
      }
    } catch (err) {
      messageApi.error(err instanceof AdminRequestError || err instanceof Error ? err.message : "自动建站失败");
    } finally {
      setBusy("");
      await refresh();
    }
  }

  /** 发送一句话给模型解读并应用版式与配色调整。 */
  async function send() {
    const text = draft.trim();
    if (text.length < 2) return;
    setBusy("optimize");
    try {
      const { turn, history: next } = await sendOptimizeMessage(slug, { message: text });
      setHistory(next);
      setDraft("");
      if (turn.status === "applied") onSiteChanged?.();
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "发送失败");
    } finally {
      setBusy("");
      await refresh();
    }
  }

  /** 撤销最近一次已应用的对话改动。 */
  async function undo() {
    setBusy("undo");
    try {
      const { history: next } = await undoOptimizeChange(slug);
      setHistory(next);
      messageApi.success("已恢复到改动前");
      onSiteChanged?.();
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "撤销失败");
    } finally {
      setBusy("");
      await refresh();
    }
  }

  if (!profile) {
    return error ? <Alert type="error" showIcon message={error} action={<Button onClick={() => void refresh()}>重试</Button>} />
      : <Skeleton active paragraph={{ rows: 8 }} />;
  }

  const { company, counts, design, lock } = profile;
  const locked = lock.busy || Boolean(busy) || factsBusy || Boolean(jobId);
  const { completeness } = profile;
  const photoPercent = counts.products ? Math.round((counts.products_with_photos / counts.products) * 100) : 0;
  const sourcedPercent = counts.specs_total ? Math.round((counts.sourced_specs / counts.specs_total) * 100) : 0;
  const run = profile.build_run;
  const intakeCategories = run?.steps.find((s) => s.role === "fact-dossier-agent" && s.round === 0)?.outputs.categories;
  const categoryNote = typeof intakeCategories === "number" && intakeCategories !== counts.categories
    ? `资料原有 ${intakeCategories} 个，锻造后按证据归为 ${counts.categories} 个` : undefined;

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }} className="profile-view">
      {contextHolder}
      <Card>
        <Space direction="vertical" size={8} style={{ width: "100%" }}>
          <Space size={8} wrap style={{ justifyContent: "space-between", width: "100%" }}>
            <Space size={8} wrap>
              <Typography.Title level={4} style={{ margin: 0 }}>{company.brand_name}</Typography.Title>
              <Tag color="geekblue">{company.industry}</Tag>
              {lock.busy ? <Tag color="processing">{LOCK_LABELS[lock.kind ?? "build"]}进行中 · {lock.actor}</Tag> : null}
            </Space>
            <Space size={8} wrap>
              <PreviewButton slug={slug} href={previewUrl} id={run?.candidate_hash ? run.run_id : undefined} />
              <Button icon={<ReloadOutlined />} onClick={() => void refresh()} disabled={Boolean(busy)}>刷新</Button>
              {profile.can_manage ? (
                <Popconfirm
                  title="按画像自动建站"
                  description="将重新核验资料与配图，生成独立候选。正式站保持当前版本，需通过复验并批准后才会切换。"
                  okText="开始"
                  cancelText="取消"
                  onConfirm={() => void runBuild()}
                  disabled={locked}
                >
                  <Button type="primary" icon={<ThunderboltOutlined />} loading={busy === "build"} disabled={locked && busy !== "build"}>
                    按画像自动建站
                  </Button>
                </Popconfirm>
              ) : null}
            </Space>
          </Space>
          <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
            <Descriptions.Item label="公司全称">{company.legal_name}</Descriptions.Item>
            <Descriptions.Item label="域名">{company.domain}</Descriptions.Item>
            <Descriptions.Item label="语种">{company.locales.map((l) => l === company.default_locale ? `${l}（默认）` : l).join("、")}</Descriptions.Item>
            <Descriptions.Item label="邮箱">{company.email || "未提供"}</Descriptions.Item>
            <Descriptions.Item label="电话">{company.phone || "未提供"}</Descriptions.Item>
            <Descriptions.Item label="地址">{company.addresses} 条</Descriptions.Item>
          </Descriptions>
        </Space>
      </Card>

      <Card size="small" title="建站版本与审批">
        <BuildRunTimeline slug={slug} key={slug} submittedJob={jobId} revision={jobId ?? run?.run_id} onChange={() => {
          setJobId(undefined); void refresh(); onSiteChanged?.();
        }} />
      </Card>

      <Card size="small" title="资料完整度">
        <Row gutter={[24, 16]} align="middle">
          <Col xs={24} md={6} style={{ textAlign: "center" }}>
            <Progress type="dashboard" percent={completeness.score} format={(p) => `${p} 分`}
              status={completeness.score < 60 ? "exception" : "normal"} aria-label={`资料完整度 ${completeness.score} 分`} />
          </Col>
          <Col xs={24} md={18}>
            <div className="profile-completeness">
              {completeness.items.map((item) => (
                <div key={item.key} className="profile-completeness-item">
                  <span>{item.label}<span className="muted-text" style={{ fontSize: 12 }}> · 占 {item.weight} 分</span></span>
                  <Progress size="small" percent={item.total ? Math.round((item.done / item.total) * 100) : 0}
                    format={() => `${item.done}/${item.total}`} status={item.done === item.total ? "success" : "normal"} />
                </div>
              ))}
            </div>
          </Col>
        </Row>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={12} md={6}><Card size="small"><Statistic title="产品" value={counts.products} suffix="款" /></Card></Col>
        <Col xs={12} md={6}><Card size="small">
          <Statistic title="分类" value={counts.categories} suffix="个" />
          {categoryNote ? <div className="muted-text" style={{ fontSize: 12 }}>{categoryNote}</div> : null}
        </Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="认证" value={counts.certifications} suffix="项" /></Card></Col>
        <Col xs={12} md={6}><Card size="small"><Statistic title="产品问答" value={counts.faqs} suffix="条" /></Card></Col>
        <Col xs={24} md={12}>
          <Card size="small" title="参数出处覆盖">
            <Progress percent={sourcedPercent} format={() => `${counts.sourced_specs}/${counts.specs_total}`} />
            <Space size={[6, 6]} wrap style={{ marginTop: 8 }}>
              {profile.spec_sources.length
                ? profile.spec_sources.map((s) => <Tag key={s.source}>{s.source} · {s.count} 条</Tag>)
                : <span className="muted-text">暂无带出处的参数</span>}
            </Space>
          </Card>
        </Col>
        <Col xs={24} md={12}>
          <Card size="small" title="实拍图覆盖">
            <Progress percent={photoPercent} status={photoPercent < 50 ? "exception" : "normal"}
              format={() => `${counts.products_with_photos}/${counts.products}`} />
            <div className="muted-text" style={{ marginTop: 8 }}>
              工厂实景 {counts.factory_photos} 张 · 首屏实拍图{counts.hero_photo ? "已有" : "缺失"}
            </div>
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card size="small" title={`待补充事实（${profile.pending_facts.length} 项）`}>
            {profile.pending_facts.length ? (
              <>
                <ul className="profile-pending">
                  {(showAllFacts ? profile.pending_facts : profile.pending_facts.slice(0, 8)).map((fact) => <li key={fact}>{fact}</li>)}
                </ul>
                {profile.pending_facts.length > 8 ? (
                  <Button type="link" size="small" style={{ paddingInline: 0 }} onClick={() => setShowAllFacts((v) => !v)}>
                    {showAllFacts ? "收起" : `展开全部 ${profile.pending_facts.length} 项`}
                  </Button>
                ) : null}
              </>
            ) : <span className="muted-text">没有待补充事实。</span>}
            <div className="muted-text" style={{ fontSize: 12, marginTop: 8 }}>
              事实类内容只能通过补充资料修改，对话优化不会改动。{profile.can_manage ? "可在下方“补充事实”中填写。" : ""}
            </div>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title={design.candidate_run_id ? "候选版式与配色 · " + design.candidate_run_id.slice(0, 8) : "编辑版式与配色"}>
            <Descriptions size="small" column={2}>
              <Descriptions.Item label="主色"><Swatch color={design.primary_color} /></Descriptions.Item>
              <Descriptions.Item label="强调色"><Swatch color={design.accent_color} /></Descriptions.Item>
              <Descriptions.Item label="首屏版式">{CHOICE_LABELS.hero.values[design.hero_variant] ?? design.hero_variant}</Descriptions.Item>
              <Descriptions.Item label="卡片样式">{CHOICE_LABELS.cards.values[design.card_style] ?? design.card_style}</Descriptions.Item>
              {design.surface_mood ? (
                <Descriptions.Item label="视觉气质">{VISUAL_TOKEN_VALUES.surface_mood[design.surface_mood] ?? design.surface_mood}</Descriptions.Item>
              ) : null}
              {design.density ? (
                <Descriptions.Item label="版面密度">{VISUAL_TOKEN_VALUES.density[design.density] ?? design.density}</Descriptions.Item>
              ) : null}
              {design.typography_mood ? (
                <Descriptions.Item label="排版气质">{VISUAL_TOKEN_VALUES.typography_mood[design.typography_mood] ?? design.typography_mood}</Descriptions.Item>
              ) : null}
              {design.button_style ? (
                <Descriptions.Item label="按钮形态">{VISUAL_TOKEN_VALUES.button_style[design.button_style] ?? design.button_style}</Descriptions.Item>
              ) : null}
              {design.selection ? (["journey", "detail", "layout", "proof"] as const).map((key) => (
                <Descriptions.Item key={key} label={CHOICE_LABELS[key].title}>
                  {CHOICE_LABELS[key].values[design.selection![key]] ?? design.selection![key]}
                </Descriptions.Item>
              )) : null}
            </Descriptions>
            <div className="muted-text" style={{ fontSize: 12 }}>
              {design.engine ? `规划引擎 ${design.engine}` : "尚无模型规划记录"}{design.planning ? ` · ${design.planning}` : ""}
              {design.layout_editable ? "" : " · 参考站蓝图，区块顺序不可改"}
            </div>
          </Card>
        </Col>
      </Row>

      {profile.can_manage ? (
        <ProfileFactsPanel slug={slug} profile={profile} locked={locked && !factsBusy} messageApi={messageApi}
          onBusyChange={setFactsBusy} onSaved={() => void refresh()} />
      ) : null}

      {profile.can_manage ? (
        <Card size="small" title="对话优化（版式与配色）" extra={history?.undo_turn_id ? (
          <Popconfirm title="撤销上一次改动？" okText="撤销" cancelText="取消" onConfirm={() => void undo()} disabled={locked}>
            <Button size="small" icon={<RollbackOutlined />} loading={busy === "undo"} disabled={locked && busy !== "undo"}>撤销上一次改动</Button>
          </Popconfirm>
        ) : null}>
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            {history?.turns.length ? (
              <div className="profile-chat" aria-live="polite">
                {history.turns.slice(-20).map((turn) => <TurnItem key={turn.id} turn={turn} />)}
              </div>
            ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="例如：首屏改成左文右图，卡片加投影，主色换深蓝" />}
            <Space.Compact style={{ width: "100%" }}>
              <Input.TextArea
                aria-label="对话优化消息"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={500}
                autoSize={{ minRows: 1, maxRows: 4 }}
                placeholder="用一句话描述想调整的首屏、卡片、首页路径、详情页顺序或配色"
                disabled={locked}
                onPressEnter={(e) => { if (!e.shiftKey) { e.preventDefault(); void send(); } }}
              />
              <Button type="primary" icon={<SendOutlined />} loading={busy === "optimize"} disabled={locked || draft.trim().length < 2} onClick={() => void send()}>
                发送
              </Button>
            </Space.Compact>
          </Space>
        </Card>
      ) : null}


    </Space>
  );
}
