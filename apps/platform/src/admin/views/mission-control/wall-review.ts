import type { ForgeDelivery, ForgeWorkspace, OperationsWallReview, SiteArticle } from "@siteforge/contracts";
import {
  applySeoFixProposals, decideBuildVersion, decideSelfOperateProposals, dismissSeoFixProposals,
  fetchBuildVersions, fetchMaintenanceSnapshot, fetchSeoFixWorkspace, fetchSiteAnalytics, fetchSiteArticles,
  fetchSiteInquiries, getSelfOperateWorkspace, runMaintenanceAction, transitionSiteArticle, updateSiteBotPolicy,
  updateSiteInquiryCrm, requestAdmin,
} from "../../api";

export interface ReviewAction {
  label: string;
  impact: string;
  execute: () => Promise<string>;
}

export interface ReviewItem {
  id: string;
  title: string;
  lines: string[];
  actions: ReviewAction[];
  copy?: Record<string, { heading: string; text: string[] }[]>;
  preview?: boolean;
  revision?: string;
}

/** 对每一种语言分别组织标题、正文、表格与问答，防止不同语言的内容混读。 */
function articleCopy(article: SiteArticle) {
  return Object.fromEntries(article.locales.map(locale => [locale, [
    { heading: article.title[locale], text: [article.summary[locale]] },
    ...article.sections.map(section => ({
      heading: section.heading[locale],
      text: [section.body[locale], ...(section.bullets?.[locale] ?? []).map(b => "• " + b),
        section.tableHeaders?.[locale]?.join(" | "), ...(section.tableRows?.[locale]?.map(row => row.join(" | ")) ?? []),
        section.imageCaption?.[locale], section.ctaLabel?.[locale], section.ctaHref,
      ].filter((line): line is string => !!line),
    })),
    ...(article.faqs ?? []).map(f => ({ heading: f.question[locale], text: [f.answer[locale], f.sourceRef] })),
    { heading: "搜索标题与摘要", text: [article.seoTitle?.[locale] || article.title[locale],
      article.seoDescription?.[locale] || article.summary[locale]] },
  ]]));
}

/** 只返回授权模块中仍待处理的记录，所有提交沿用各自的鉴权、审核和发布保护。 */
export async function loadReviewItems(slug: string, review: OperationsWallReview, admin: boolean,
  forgeId?: string): Promise<ReviewItem[]> {
  const { kind, id } = review;
  const matches = (value: string) => (!id || value === id) && (!review.ids || review.ids.includes(value));
  switch (kind) {
    case "leads": {
      const data = await fetchSiteInquiries(slug, { status: "new", page_size: 50 });
      return data.list.filter(row => row.status === "new" || !row.status)
        .sort((a, b) => a.received_at.localeCompare(b.received_at)).map(row => ({
          id: row.id, revision: row.updated_at,
          title: (row.product_context?.product_name || row.product_context?.sku || "站点询盘") + " · " + row.id.slice(-8),
          lines: ["收到时间 · " + new Date(row.received_at).toLocaleString("zh-CN"), "语言 · " + row.locale,
            "投屏已隐藏买家联系方式和留言，仅登记实际完成的跟进。"],
          actions: (["contacted", "quoted"] as const).map(status => {
            const label = status === "contacted" ? "已联系" : "已报价";
            return { label: "登记" + label, impact: "将此询盘更新为「" + label + "」，不会向买家发消息。",
              execute: async () => {
                const updated = await updateSiteInquiryCrm(slug, { id: row.id, status });
                if (updated.status !== status) throw new Error("跟进状态未更新，请重新核对。");
                return "已登记为「" + label + "」，没有发送消息。";
              } };
          }),
        }));
    }
    case "faq": {
      const data = await fetchMaintenanceSnapshot(slug);
      return (data?.proposals ?? []).filter(p => p.status === "draft_pending_review" && (!id || id === p.id)).map(p => ({
        id: p.id, title: p.proposedFaq.question.zh || Object.values(p.proposedFaq.question)[0],
        lines: ["产品 · " + p.productSlug, "事实依据 · " + p.groundedSourceRefs.join("、"),
          ...Object.entries(p.proposedFaq.question).flatMap(([lang, q]) => [lang.toUpperCase() + " · " + q, p.proposedFaq.answer[lang]])],
        actions: [
          { label: "批准 FAQ", impact: "将此问答写入对应产品，已上线站点会同步更新。", execute: async () => {
            const updated = await runMaintenanceAction(slug, { action: "approve", proposal_id: p.id });
            return updated.live_updated ? "FAQ 已批准并更新线上页面。" : "FAQ 已批准，未更新线上页面。";
          } },
          { label: "驳回 FAQ", impact: "拒绝这条草稿并移出待审队列。", execute: async () => {
            await runMaintenanceAction(slug, { action: "reject", proposal_id: p.id });
            return "已驳回该条 FAQ。";
          } },
        ],
      }));
    }
    case "articles": {
      const data = await fetchSiteArticles(slug);
      return data.articles.filter(a => a.status === "draft" && matches(a.id)).map(a => ({
        id: a.id, title: a.title.zh || a.title[a.locales[0]], revision: a.updatedAt, copy: articleCopy(a),
        lines: ["事实来源 · " + (a.sourceRefs.join("、") || "请人工核对"), "关联产品 · " + (a.relatedProductSlugs.join("、") || "无")],
        actions: admin ? [{ label: "发布文章", impact: "发布这篇文章的 " + a.locales.length + " 个语言版本，已上线站点会同步更新。",
          execute: async () => {
            const result = await transitionSiteArticle(slug, a.id, "publish");
            if (result.article.status !== "published") throw new Error("文章仍未发布，请核对审核状态。");
            return result.live_updated ? "文章已发布并更新线上页面。" : "文章已标为发布，未更新线上页面。";
          } },
          { label: "归档草稿", impact: "将这篇草稿移出待审队列，保留归档内容，线上文章不变。",
            execute: async () => {
              const result = await transitionSiteArticle(slug, a.id, "archive");
              if (result.article.status !== "archived") throw new Error("文章仍未归档，请核对审核状态。");
              return "草稿已归档，未发布。";
            } },
        ] : [],
      }));
    }
    case "links":
    case "seo": {
      if (!admin) return [];
      const data = await fetchSeoFixWorkspace(slug);
      return data.proposals.filter(p => p.status === "pending" && matches(p.id) &&
        (kind === "seo" || p.kind === "internal_link")).map(p => {
        const actions: ReviewAction[] = [];
        if (p.auto_applicable) actions.push({
          label: "应用修复", impact: p.kind === "article_topic" ? "根据此选题生成草稿。" : "仅应用这一项改动，可能更新线上页面。",
          execute: async () => {
            const result = await applySeoFixProposals(slug, [p.id]);
            if (!result.applied_ids.includes(p.id)) throw new Error("本次未应用该修复项，请重新核对。");
            return "已应用修复，" + (result.live_updated ? "已更新线上页面。" : "未更新线上页面。");
          },
        });
        actions.push({ label: "忽略方案", impact: "移出待审队列，不修改线上内容。", execute: async () => {
          await dismissSeoFixProposals(slug, [p.id]);
          return "已忽略该方案。";
        } });
        return { id: p.id, title: p.title, actions,
          lines: [
            p.layer + " · " + (p.target_route || p.target_label), p.description,
            "当前 · " + (p.before_preview || "暂无"), "建议 · " + (p.after_preview || p.expected_impact),
            "预期影响 · " + p.expected_impact, p.auto_applicable ? "" : "此项需要人工修改。",
          ].filter(Boolean) };
      });
    }
    case "proposals": {
      if (!admin) return [];
      const data = await getSelfOperateWorkspace(slug);
      return data.proposals.filter(p => p.state === "pending" && matches(p.id)).map(p => {
        const manual = p.risk_tier === "manual_only";
        const actions = (["approve", "dismiss"] as const).filter(a => !manual || a === "dismiss").map(action => ({
          label: action === "approve" ? "批准提案" : "驳回提案",
          impact: action === "dismiss" ? "将这项提案移出待审队列。" : p.source === "article_topic" ?
            "通过选题并生成待审文章草稿。" : "应用这项提案，可能更新线上页面。",
          execute: async () => {
            const result = await decideSelfOperateProposals(slug, { action, ids: [p.id] });
            if (!result.proposals.some(r => r.id === p.id && r.state === (action === "approve" ? "applied" : "dismissed")))
              throw new Error("提案状态未确认，请重新核对。");
            return action === "approve" ? "提案已批准并执行。" : "提案已驳回。";
          },
        }));
        return { id: p.id, title: p.title, actions,
          lines: [p.target_route ?? "", p.summary, ...p.signals.map(s => s.detail), manual ? "本项需人工处理。" : ""].filter(Boolean) };
      });
    }
    case "candidate": {
      if (!id) return [];
      if (admin && id === forgeId) {
        const endpoint = "/api/admin/sites/" + encodeURIComponent(slug) + "/forge-edit";
        const state = await requestAdmin<ForgeWorkspace>(endpoint, { cache: "no-store" });
        if (state.run_id !== id || state.approved_export === id) return [];
        const active = state.active && ["queued", "running", "paused"].includes(state.active.state);
        return [{
          id, title: "源码候选 · " + id.slice(0, 12), preview: true,
          lines: ["此版本独立交付，不会在本站直接上线。", active ? "改版正在执行，请完成后重新核对。" :
            "请预览页面并核对独立工程中的企业资料。", ...state.changed_files.map(file => "变更 · " + file)],
          actions: active ? [] : [{ label: "批准独立交付",
            impact: "授权管理员下载此版本的独立工程及企业档案，允许已配置域名回流通用询盘。不会自动部署。",
            execute: async () => {
              const payload: ForgeDelivery = { action: "approve-export", base_run_id: id };
              const result = await requestAdmin<ForgeWorkspace>(endpoint, { method: "POST", body: JSON.stringify(payload) });
              if (result.approved_export !== id) throw new Error("未确认交付授权，请重新核对。");
              return "已批准当前版本独立交付，未自动部署。";
            } }],
        }];
      }
      const data = await fetchBuildVersions(slug);
      const build = data.history.find(b => b.run_id === id);
      if (data.live === id || build?.stale || build?.state === "stale") return [];
      const actions: ReviewAction[] = [];
      if (admin && data.can_manage && build && !data.active && ["deliverable", "blocked"].includes(build.state)) {
        if (build.verified && build.state === "deliverable" && !build.blockers) actions.push({
          label: "发布候选稿", impact: "用此版本替换当前线上站点，发布前会再次检查交付条件。", execute: async () => {
            const result = await decideBuildVersion(slug, "publish", id);
            if (result.live !== id) throw new Error("线上版本未更新，请复核构建状态。");
            return "已发布该版本。";
          },
        });
        else actions.push({ label: "运行复验", impact: "重新执行浏览器验收，复验不会发布。", execute: async () => {
          const result = await decideBuildVersion(slug, "verify", id);
          return result.history.find(b => b.run_id === id)?.verified ? "已完成浏览器复验，请核对后再发布。" : "版本尚未通过复验。";
        } });
      }
      return [{ id, title: "改版候选稿 · " + id.slice(0, 12), preview: true, actions,
        lines: ["当前线上版本 · " + (data.live || "未上线"),
          build ? "质量评分 " + (build.score ?? "—") + " · 阻断 " + (build.blockers ?? "—") + " 项" : "请核对候选预览。",
          build?.verified ? "已通过浏览器复验" : "未确认浏览器复验结果"] }];
    }
    case "bots": {
      if (!admin) return [];
      const policy = (await fetchSiteAnalytics(slug)).botPolicy;
      const allowed = [policy.allowGptBot && "GPTBot", policy.allowClaudeBot && "ClaudeBot",
        policy.allowCcBot && "CCBot", policy.allowBytespider && "Bytespider"].filter(Boolean);
      if (!allowed.length) return [];
      return [{ id: "training", title: "拦截训练爬虫",
        lines: ["当前允许 · " + allowed.join("、"), "拟拦截 GPTBot、ClaudeBot、CCBot、Bytespider。检索爬虫策略不变。"],
        actions: [{ label: "拦截训练爬虫", impact: "更新本站的爬虫访问策略。", execute: async () => {
          const result = await updateSiteBotPolicy(slug, {
            allow_gpt_bot: false, allow_claude_bot: false, allow_cc_bot: false, allow_bytespider: false,
          });
          const p = result.botPolicy;
          if (p.allowGptBot || p.allowClaudeBot || p.allowCcBot || p.allowBytespider) throw new Error("策略仍有差异，请重新核对。");
          return "已更新四种训练爬虫的访问策略。";
        } }],
      }];
    }
  }
}
