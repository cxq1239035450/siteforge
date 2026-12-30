import { useState } from "react";
import type { OperationsWallOrder, OperationsWallReview } from "@siteforge/contracts";
import type { TodayIssueItem } from "./MissionControlTypes";

const EXAMPLES: Record<OperationsWallReview["kind"], { title: string; check: string; accept: string; decline?: string }> = {
  articles: { title: "低温阀门选型指南", check: "核对介质最低工作温度，确认阀盖结构和密封材料与设计工况匹配。投用前请工程师复核规格书。", accept: "模拟通过", decline: "模拟驳回" },
  candidate: { title: "蝶阀详情页剖面图", check: "改动前 · 手机端阀座标注遮挡阀板。\n改动后 · 将标注移到剖面图外侧，放大阀座细节。", accept: "模拟通过", decline: "模拟驳回" },
  leads: { title: "新询盘跟进", check: "球阀 2 条、蝶阀 1 条。请在实际联系买家后再登记跟进，本次仅演练登记流程。", accept: "模拟登记已联系" },
  seo: { title: "产品详情页搜索摘要", check: "当前 · 产品页缺少摘要。\n建议 · 介绍球阀的连接方式、阀体材质和规格资料下载入口。", accept: "模拟应用", decline: "模拟忽略" },
  links: { title: "为 4 个页面补充内链", check: "从产品分类页补充 3 个产品入口，从下载中心补充 1 个规格书入口。", accept: "模拟应用", decline: "模拟忽略" },
  faq: { title: "球阀询价常见问题", check: "询价时请一并提供介质、压力等级、口径和连接方式。", accept: "模拟通过", decline: "模拟驳回" },
  bots: { title: "训练爬虫访问策略", check: "拦截训练爬虫，保留原有搜索引擎的抓取权限。", accept: "模拟拦截" },
  proposals: { title: "运营提案", check: "修复下载链接并补充选型指南。确认前请检查英文规格书和适用温度说明。", accept: "模拟通过", decline: "模拟驳回" },
};

/** 单独的演练面板不加载真实记录，也不持有写入站点的 API。 */
export function WallDemoReview({ review, issue, order, complete, close }: {
  review: OperationsWallReview; issue?: TodayIssueItem; order?: OperationsWallOrder;
  complete: (result: string) => void; close: () => void;
}) {
  const [decision, setDecision] = useState("");
  const example = EXAMPLES[review.kind];
  const title = order?.task === "design_draft" ? "页面改版候选稿" : issue?.title ?? example.title;
  const custom = order?.task === "design_draft" || order?.task === "article_draft";
  return <div className="sf-review">
    <h3>{title}</h3>
    <div className="sf-review-copy">
      <p>{order?.summary ?? issue?.why}</p>
      {custom ? order.details.map((text, i) => <p key={i}>{text}</p>) : <p>{example.check}</p>}
      {issue && <p>{issue.how}</p>}
    </div>
    {decision ? <div className="sf-confirm">
      <h4>确认{decision}？</h4>
      <p>仅更新当前演示的卡片和待办，切换数据源后重置。</p>
      <footer>
        <button type="button" onClick={() => setDecision("")}>取消</button>
        <button type="button" className="sf-wall-present" onClick={() => complete(decision + " · " + title)}>确认{decision}</button>
      </footer>
    </div> : <footer>
      <button type="button" onClick={close}>返回大屏</button>
      {example.decline && <button type="button" onClick={() => setDecision(example.decline!)}>{example.decline}</button>}
      <button type="button" className="sf-wall-present" onClick={() => setDecision(example.accept)}>{example.accept}</button>
    </footer>}
  </div>;
}
