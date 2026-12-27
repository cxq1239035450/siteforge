import React from "react";
import { Button, Tag } from "antd";
import { ArrowRightOutlined } from "@ant-design/icons";
import type { ReviewRun, WorkspaceSnapshot } from "@siteforge/contracts";
import type { AdminNavigateOptions } from "./SeoGeoAuditView";

export const areas = {
  all: "全部",
  build: "建站",
  "seo-geo": "SEO / GEO",
  maintain: "长期维护",
} as const;

export const modes = {
  joint: "AI 分析 + 智能复核",
  mastra: "仅 AI 分析",
  bot: "仅智能复核",
} as const;

const verdicts: Record<
  NonNullable<NonNullable<ReviewRun["review"]>["verdict"]>,
  { label: string; color: string }
> = {
  consistent: { label: "与证据一致", color: "success" },
  revise: { label: "需要修订", color: "warning" },
  insufficient: { label: "证据不足", color: "gold" },
};

/** 跨模块跳转按钮的明确中文目的地文案，避免使用模糊的「查看」。 */
export const DESTINATION_LABELS: Record<string, string> = {
  profile: "前往企业资料",
  studio: "前往页面设计",
  maintain: "前往运维飞轮",
  "seo-geo": "前往 SEO 体检",
  products: "前往产品档案",
  sites: "前往站点管理",
  inquiries: "前往精确询盘",
  review: "前往复核中心",
  tasks: "前往任务中心",
};

/** 共享确定性检查项中文元信息，防止在任务历史等无快照上下文中泄露原始 checkId。 */
export const CHECK_META: Record<
  string,
  {
    title: string;
    next: WorkspaceSnapshot["checks"][number]["next"];
    destinationLabel: string;
  }
> = {
  "build.catalog": {
    title: "产品资料",
    next: "profile",
    destinationLabel: "前往企业资料",
  },
  "build.pages": {
    title: "页面与语言",
    next: "studio",
    destinationLabel: "前往页面设计",
  },
  "seo.manifest": {
    title: "站点清单",
    next: "seo-geo",
    destinationLabel: "前往 SEO 体检",
  },
  "geo.sources": {
    title: "GEO · 问答依据",
    next: "maintain",
    destinationLabel: "前往运维飞轮",
  },
  "seo.live": {
    title: "单页 HTML 抽检",
    next: "seo-geo",
    destinationLabel: "前往 SEO 体检",
  },
  "maintain.links": {
    title: "链接与语言回链",
    next: "maintain",
    destinationLabel: "前往运维飞轮",
  },
  "maintain.faq": {
    title: "内容审批",
    next: "maintain",
    destinationLabel: "前往运维飞轮",
  },
};

/** 依据当前快照或共享元数据解析检查项的中文标题与目标模块，永不回退裸内部 ID。 */
export function resolveCheckMeta(
  checkId: string,
  snapshot?: WorkspaceSnapshot
): {
  title: string;
  next?: WorkspaceSnapshot["checks"][number]["next"];
  destinationLabel: string;
} {
  const fromSnapshot = snapshot?.checks.find((item) => item.id === checkId);
  const fromTable = CHECK_META[checkId];
  const next = fromSnapshot?.next ?? fromTable?.next;
  return {
    title: fromSnapshot?.title ?? fromTable?.title ?? "站点核查项",
    next,
    destinationLabel:
      (next && DESTINATION_LABELS[next]) ??
      fromTable?.destinationLabel ??
      "前往核查",
  };
}

interface ReviewResultsProps {
  run: ReviewRun;
  snapshot?: WorkspaceSnapshot;
  isAdmin?: boolean;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}

/** 以结构化卡片呈现 AI 分析与交叉复核建议，隐藏内部原始检查 ID，并仅在匹配当前版本时开放工作区直达链接。 */
export function ReviewResults({
  run,
  snapshot,
  isAdmin = false,
  onNavigate,
}: ReviewResultsProps) {
  const current =
    snapshot?.revision === run.revision &&
    snapshot.tenant_id === run.tenant_id &&
    run.state !== "stale";

  const sections = [
    run.plan
      ? {
          key: `plan-${run.plan.runId}`,
          title: "AI 分析建议",
          result: run.plan,
        }
      : null,
    run.review
      ? {
          key: `review-${run.review.runId}`,
          title: isAdmin ? "智能交叉复核" : "交叉复核结论",
          result: run.review,
        }
      : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  if (!sections.length) return null;

  return (
    <div className="sf-review-results">
      {sections.map(({ key, title, result }) => {
        const verdictMeta = result.verdict ? verdicts[result.verdict] : null;
        return (
          <section key={key} className="sf-review-result-card">
            <div className="sf-review-result-head">
              <h3>{title}</h3>
              {verdictMeta && (
                <Tag color={verdictMeta.color} style={{ marginInlineEnd: 0 }}>
                  {verdictMeta.label}
                </Tag>
              )}
            </div>
            <p className="sf-review-summary">{result.summary}</p>
            {result.suggestions.length > 0 ? (
              <ul className="sf-review-suggestion-list">
                {result.suggestions.map((item, idx) => {
                  const meta = resolveCheckMeta(
                    item.checkId,
                    current ? snapshot : undefined
                  );
                  const matchedInSnapshot =
                    current &&
                    snapshot?.checks.some((c) => c.id === item.checkId);
                  return (
                    <li
                      key={`${item.checkId}-${idx}`}
                      className="sf-review-suggestion-card"
                    >
                      <div className="sf-review-suggestion-top">
                        <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                          {meta.title}
                        </Tag>
                        {matchedInSnapshot && meta.next && onNavigate && (
                          <Button
                            type="link"
                            size="small"
                            icon={<ArrowRightOutlined />}
                            iconPosition="end"
                            onClick={() => onNavigate(meta.next!)}
                          >
                            {meta.destinationLabel}
                          </Button>
                        )}
                      </div>
                      <div className="sf-review-suggestion-body">
                        {item.action}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="muted-text" style={{ fontSize: 12.5 }}>
                本环节未提出额外整改建议。
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
