import React from "react";
import { Button, Tag } from "antd";
import type { ReviewRun, WorkspaceSnapshot } from "@siteforge/contracts";

export const areas = { all: "全部", build: "建站", "seo-geo": "SEO / GEO", maintain: "长期维护" };
export const modes = { joint: "Mastra 分析 + Bot 复核", mastra: "仅 Mastra 分析", bot: "仅 Bot 复核" };
const verdicts = { consistent: "与证据一致", revise: "需要修订", insufficient: "证据不足" };

interface ReviewResultsProps {
  run: ReviewRun;
  snapshot?: WorkspaceSnapshot;
  onNavigate?: (key: string) => void;
}

/** 保留原始版本的分析与复核建议，只有匹配当前证据的结果才提供工作区链接。 */
export function ReviewResults({ run, snapshot, onNavigate }: ReviewResultsProps) {
  const current = snapshot?.revision === run.revision && snapshot.tenant_id === run.tenant_id && run.state !== "stale";
  return <>
    {[run.plan, run.review].map((result, index) => result && (
      <section key={result.runId + index}>
        <h3>{index ? "Rakazo 复核" : "Mastra 分析"} {result.verdict &&
          <Tag color={result.verdict === "consistent" ? "green" : "orange"}>{verdicts[result.verdict]}</Tag>}
        </h3>
        <p>{result.summary}</p>
        {result.suggestions.map((item, i) => {
          const check = current && snapshot.checks.find(c => c.id === item.checkId);
          return <p key={item.checkId + i}>
            {check && onNavigate
              ? <Button type="link" size="small" onClick={() => onNavigate(check.next)}>{check.title}</Button>
              : <Tag>{item.checkId}</Tag>}
            {item.action}
          </p>;
        })}
      </section>
    ))}
  </>;
}
