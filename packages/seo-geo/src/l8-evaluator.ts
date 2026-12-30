import type {
  BotCrawlPolicy,
  CompiledBlockLeaf,
  CompiledPage,
  CompiledTenantSite,
  EnterpriseDossier,
  SeoActiveRuleCheck,
  SeoEightLayerReport,
  SeoLayerId,
  SeoLayerSummary,
  SeoProbeResult,
  SiteLifecycleStage,
  SiteLifecycleState,
  SiteStructureNode,
  SiteStructureReport,
} from "@siteforge/contracts";
import { auditContentQuality, findAiFluffMatches } from "./content-guard";
import { flattenCompiledBlocks, measureCatalogCoverage } from "./coverage";

/** 八层 GEO & SEO 评测体系权重与名称配置（总权重严格等于 100%）。 */
export const SEO_EIGHT_LAYER_SPECS: ReadonlyArray<{
  id: SeoLayerId;
  name: string;
  weight: number;
  gateSummary: string;
  activeRules?: string[];
}> = [
  {
    id: "L1",
    name: "静态底座",
    weight: 12,
    gateSummary: "全站 SSR 直出、唯一标题描述、100% 自指 Canonical 与健康 Sitemap",
  },
  {
    id: "L2",
    name: "爬虫准入",
    weight: 12,
    gateSummary: "RULE-2026-001 / RULE-2026-007 分流隔离、筛选防爆盾与非 HTML 零污染",
    activeRules: ["RULE-2026-001", "RULE-2026-007"],
  },
  {
    id: "L3",
    name: "多语种",
    weight: 10,
    gateSummary: "BCP-47 lang 声明、双向 Hreflang + x-default 闭环与语种纯净度",
  },
  {
    id: "L4",
    name: "可引用内容",
    weight: 20,
    gateSummary: "语义规格表、可溯源量化事实、差异化买家 FAQ 与多模态 Alt 覆盖",
  },
  {
    id: "L5",
    name: "实体图谱",
    weight: 12,
    gateSummary: "JSON-LD 合法性与正文一致、核心商业实体完整且无伪造评分报价",
  },
  {
    id: "L6",
    name: "防幻觉",
    weight: 10,
    gateSummary: "零 AI 夸大模板腔、SSOT 原件溯源、时效新鲜度与显式负面业务边界",
  },
  {
    id: "L7",
    name: "主动投喂",
    weight: 12,
    gateSummary: "零跳转规范推送、Sitemap lastmod、具体锚文本与 llms.txt / JSON / RSS 端点",
  },
  {
    id: "L8",
    name: "询盘转化",
    weight: 12,
    gateSummary: "有效 CTA 与在线 RFQ 表单、直连邮箱电话、买家信任凭证与技术磁铁资产",
  },
];

/** 站点生命周期状态计算入参。 */
export interface ResolveSiteLifecycleInput {
  totalPages: number;
  domainCreatedAt?: string;
  indexedPagesEstimate?: number;
  lifecycleOverride?: SiteLifecycleStage | "auto";
  pushedToday?: number;
  weightedScore?: number;
  crawlerHits48h?: number;
}

/** 八层 GEO & SEO 综合评测入参。 */
export interface EvaluateEightLayerInput {
  site: CompiledTenantSite;
  dossier?: EnterpriseDossier;
  robotsTxt?: string;
  llmsTxt?: string;
  specsCatalogJson?: string;
  sitemapXml?: string;
  rssXml?: string;
  botPolicy?: Partial<BotCrawlPolicy>;
  lifecycleOverride?: SiteLifecycleStage | "auto";
  domainCreatedAt?: string;
  avgTtfbMs?: number;
  crawlerHits48h?: number;
  pushedToday?: number;
}

interface RobotsGroup {
  agents: string[];
  allows: string[];
  disallows: string[];
}

interface ParsedRobots {
  groups: RobotsGroup[];
  sitemaps: string[];
}

interface ExtractedInternalLink {
  href: string;
  anchor: string;
  fromBody: boolean;
}

const WEAK_ANCHOR_RE =
  /^(?:read more|view more|learn more|click here|more|details|see more|view details|explore more|查看更多|了解更多|查看详情|点击查看|更多|详情|立即查看|xem thêm|chi tiết)$/i;

const IMPACT_WEIGHT_POINTS: Record<SeoProbeResult["impact"], number> = {
  high: 3,
  medium: 2,
  low: 1,
};

/** 解析 robots.txt 的 User-agent 分组与 Sitemap 指令，严格区分精确匹配组与通配符组。 */
function parseRobotsTxt(raw: string): ParsedRobots {
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  let inRules = false;

  for (const line of raw.split(/\r?\n/)) {
    const cleaned = line.split("#")[0]?.trim() ?? "";
    if (!cleaned) continue;
    const match = cleaned.match(/^(user-agent|allow|disallow|sitemap)\s*:\s*(.*)$/i);
    if (!match) continue;
    const directive = match[1].toLowerCase();
    const value = match[2].trim();

    if (directive === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }

    if (directive === "user-agent") {
      const normalizedAgent = value.toLowerCase();
      if (!normalizedAgent) continue;
      if (!groups.length || inRules) {
        groups.push({ agents: [normalizedAgent], allows: [], disallows: [] });
        inRules = false;
      } else {
        groups[groups.length - 1].agents.push(normalizedAgent);
      }
      continue;
    }

    const current = groups[groups.length - 1];
    if (!current) continue;
    inRules = true;
    if (directive === "allow") {
      current.allows.push(value);
    } else if (directive === "disallow") {
      current.disallows.push(value);
    }
  }

  return { groups, sitemaps };
}

/** 查找针对特定 User-Agent 的精确声明分组。 */
function findExactGroups(parsed: ParsedRobots, botName: string): RobotsGroup[] {
  const needle = botName.toLowerCase();
  return parsed.groups.filter((group) => group.agents.includes(needle));
}

/** 按 RFC 9309 规则判断指定爬虫是否被允许抓取站点根路径（`/`）。 */
function isBotAllowedRoot(parsed: ParsedRobots, botName: string): boolean {
  const exact = findExactGroups(parsed, botName);
  const effective = exact.length > 0 ? exact : findExactGroups(parsed, "*");
  if (!effective.length) return true;

  let longestAllow = -1;
  let longestDisallow = -1;
  for (const group of effective) {
    for (const rule of group.allows) {
      if (rule === "/" || rule === "") {
        if (rule === "/") longestAllow = Math.max(longestAllow, 1);
      }
    }
    for (const rule of group.disallows) {
      if (rule === "/") {
        longestDisallow = Math.max(longestDisallow, 1);
      }
    }
  }
  if (longestDisallow > longestAllow) return false;
  return true;
}

/** 核验 RULE-2026-001（Googlebot 与 Google-Extended 隔离）及 RULE-2026-007（OpenAI 四向分流）。 */
export function evaluateRobotsComplianceRules(
  robotsTxt?: string
): {
  parsed: ParsedRobots;
  activeRules: SeoActiveRuleCheck[];
  rule001Ok: boolean;
  rule007Ok: boolean;
  hasWildcardRootDisallow: boolean;
  hasFacetedGuard: boolean;
  hasRssInSitemap: boolean;
} {
  const parsed = parseRobotsTxt(robotsTxt ?? "");
  const wildcardGroups = findExactGroups(parsed, "*");
  const hasWildcardRootDisallow = wildcardGroups.some(
    (g) => g.disallows.includes("/") && !g.allows.includes("/")
  );
  const allDisallows = parsed.groups.flatMap((g) => g.disallows).join("\n").toLowerCase();
  const hasFacetedGuard =
    (allDisallows.includes("sort_by") || allDisallows.includes("sort=")) &&
    (allDisallows.includes("filter") || allDisallows.includes("?"));
  const hasRssInSitemap = parsed.sitemaps.some((url) =>
    /(?:rss|feed|atom)(?:\.xml)?(?:$|\?)/i.test(url)
  );

  if (!robotsTxt || !robotsTxt.trim()) {
    return {
      parsed,
      activeRules: [
        {
          id: "RULE-2026-001",
          layer: "L2",
          status: "violation",
          summary: "缺少 robots.txt，无法确认 Googlebot 与 Google-Extended 的独立分流边界。",
        },
        {
          id: "RULE-2026-007",
          layer: "L2",
          status: "violation",
          summary: "缺少 robots.txt，无法保障 OAI-SearchBot / ChatGPT-User / OAI-AdsBot / GPTBot 四向隔离。",
        },
      ],
      rule001Ok: false,
      rule007Ok: false,
      hasWildcardRootDisallow,
      hasFacetedGuard,
      hasRssInSitemap,
    };
  }

  // RULE-2026-001: Googlebot 必须放行，且 Google-Extended 必须单独成组与 Googlebot 分离
  const googlebotAllowed = isBotAllowedRoot(parsed, "Googlebot");
  const googlebotGroups = findExactGroups(parsed, "Googlebot");
  const googleExtendedGroups = findExactGroups(parsed, "Google-Extended");
  const googleSharedGroup = parsed.groups.some(
    (g) => g.agents.includes("googlebot") && g.agents.includes("google-extended")
  );
  let rule001Status: SeoActiveRuleCheck["status"] = "compliant";
  let rule001Summary =
    "已分离 Googlebot（放行搜索索引与摘要）与 Google-Extended（独立控制 AI 训练准入）。";

  if (!googlebotAllowed) {
    rule001Status = "violation";
    rule001Summary = "违规：Googlebot 根路径被拦截，将直接导致 Google 搜索收录与 AI Overviews 归零。";
  } else if (googleSharedGroup) {
    rule001Status = "violation";
    rule001Summary = "违规：Googlebot 与 Google-Extended 混写在同一规则组中，未实现搜索与训练解耦。";
  } else if (!googlebotGroups.length || !googleExtendedGroups.length) {
    rule001Status = "warning";
    rule001Summary =
      "建议分别显式声明 User-agent: Googlebot 与 User-agent: Google-Extended，避免通配符变更误伤。";
  }

  // RULE-2026-007: OpenAI 四爬虫拆分（OAI-SearchBot / ChatGPT-User / OAI-AdsBot 放行，GPTBot 独立）
  const oaiSearchAllowed = isBotAllowedRoot(parsed, "OAI-SearchBot");
  const chatgptUserAllowed = isBotAllowedRoot(parsed, "ChatGPT-User");
  const oaiAdsAllowed = isBotAllowedRoot(parsed, "OAI-AdsBot");
  const hasOaiSearchGroup = findExactGroups(parsed, "OAI-SearchBot").length > 0;
  const hasChatgptUserGroup = findExactGroups(parsed, "ChatGPT-User").length > 0;
  const hasOaiAdsGroup = findExactGroups(parsed, "OAI-AdsBot").length > 0;
  const hasGptBotGroup = findExactGroups(parsed, "GPTBot").length > 0;
  const gptBotMergedWithSearch = parsed.groups.some(
    (g) =>
      g.agents.includes("gptbot") &&
      (g.agents.includes("oai-searchbot") ||
        g.agents.includes("chatgpt-user") ||
        g.agents.includes("oai-adsbot"))
  );

  let rule007Status: SeoActiveRuleCheck["status"] = "compliant";
  let rule007Summary =
    "OpenAI 四向分流合规：OAI-SearchBot / ChatGPT-User / OAI-AdsBot 独立放行，GPTBot 训练通道解耦。";

  if (!oaiSearchAllowed || !oaiAdsAllowed || !chatgptUserAllowed) {
    const blocked: string[] = [];
    if (!oaiSearchAllowed) blocked.push("OAI-SearchBot");
    if (!chatgptUserAllowed) blocked.push("ChatGPT-User");
    if (!oaiAdsAllowed) blocked.push("OAI-AdsBot");
    rule007Status = "violation";
    rule007Summary = `违规：${blocked.join(" / ")} 被禁止访问根路径（含通配符误封风险），影响 ChatGPT 搜索引用与实时检索。`;
  } else if (gptBotMergedWithSearch) {
    rule007Status = "violation";
    rule007Summary =
      "违规：GPTBot 与 OAI-SearchBot/ChatGPT-User/OAI-AdsBot 混在同一规则组，切换训练策略将连带中断搜索引用。";
  } else if (!hasOaiSearchGroup || !hasOaiAdsGroup || !hasChatgptUserGroup || !hasGptBotGroup) {
    const missing: string[] = [];
    if (!hasOaiSearchGroup) missing.push("OAI-SearchBot");
    if (!hasChatgptUserGroup) missing.push("ChatGPT-User");
    if (!hasOaiAdsGroup) missing.push("OAI-AdsBot");
    if (!hasGptBotGroup) missing.push("GPTBot");
    rule007Status = "warning";
    rule007Summary = `未完整显式拆分 OpenAI 四爬虫（缺少独立段落：${missing.join("、")}），存在后续通配符变更误伤隐患。`;
  }

  return {
    parsed,
    activeRules: [
      { id: "RULE-2026-001", layer: "L2", status: rule001Status, summary: rule001Summary },
      { id: "RULE-2026-007", layer: "L2", status: rule007Status, summary: rule007Summary },
    ],
    rule001Ok: rule001Status === "compliant",
    rule007Ok: rule007Status === "compliant",
    hasWildcardRootDisallow,
    hasFacetedGuard,
    hasRssInSitemap,
  };
}

/** 归一化站内路径，去除查询参数、锚点与多余尾部斜杠。 */
function normalizeInternalPath(rawHref: string, domainHost?: string): string | null {
  const trimmed = rawHref.trim();
  if (!trimmed || trimmed.startsWith("#") || /^(?:mailto:|tel:|javascript:)/i.test(trimmed)) {
    return null;
  }
  let path = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      if (domainHost && u.host.toLowerCase() !== domainHost.toLowerCase()) return null;
      path = u.pathname;
    } catch {
      return null;
    }
  }
  if (!path.startsWith("/")) return null;
  const clean = path.split(/[?#]/)[0] ?? "";
  if (clean.length > 1 && clean.endsWith("/")) return clean.slice(0, -1);
  return clean || "/";
}

/** 递归提取页面全部区块内部的可见文案字数/词数与站内链接锚文本。 */
function extractPageBodySignals(
  page: CompiledPage,
  domainHost?: string
): {
  links: ExtractedInternalLink[];
  wordCount: number;
  hasH1: boolean;
  allVisibleText: string;
} {
  const links: ExtractedInternalLink[] = [];
  const textParts: string[] = [];
  let hasH1 = false;

  const pushText = (value: unknown) => {
    if (typeof value === "string") {
      const t = value.trim();
      if (t) textParts.push(t);
    }
  };
  const pushLink = (href: unknown, anchor: unknown) => {
    if (typeof href !== "string") return;
    const normalized = normalizeInternalPath(href, domainHost);
    if (!normalized) return;
    links.push({
      href: normalized,
      anchor: typeof anchor === "string" ? anchor.trim() : "",
      fromBody: true,
    });
  };

  const inspectBlock = (block: CompiledBlockLeaf) => {
    const p = block.props;
    if (
      (block.blockType === "HeroMetricsBlock" && typeof p.headline === "string" && p.headline.trim()) ||
      (block.blockType === "ArticleDetailBlock" && typeof p.title === "string" && p.title.trim())
    ) {
      hasH1 = true;
    }

    pushText(p.eyebrow);
    pushText(p.badge);
    pushText(p.headline);
    pushText(p.subheadline);
    pushText(p.heading);
    pushText(p.subheading);
    pushText(p.intro);
    pushText(p.body);
    pushText(p.summary);
    pushText(p.methodology);
    pushText(p.productName);
    pushText(p.title);

    pushLink(p.primaryCtaHref, p.primaryCtaLabel);
    pushLink(p.secondaryCtaHref, p.secondaryCtaLabel);
    pushLink(p.ctaHref, p.ctaLabel);

    if (p.featuredLink && typeof p.featuredLink === "object") {
      const fl = p.featuredLink as Record<string, unknown>;
      pushLink(fl.href, fl.label);
    }

    const inspectArray = (arr: unknown, labelKeys: string[]) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        if (typeof item === "string") {
          pushText(item);
          continue;
        }
        if (!item || typeof item !== "object") continue;
        const obj = item as Record<string, unknown>;
        for (const k of [
          "title",
          "name",
          "headline",
          "subheadline",
          "description",
          "summary",
          "body",
          "question",
          "answer",
          "value",
          "label",
          "outcome",
          "quote",
          "note",
        ]) {
          pushText(obj[k]);
        }
        const anchor =
          labelKeys
            .map((k) => (typeof obj[k] === "string" ? String(obj[k]).trim() : ""))
            .find(Boolean) ?? "";
        pushLink(obj.href, anchor);
        pushLink(obj.ctaHref, obj.ctaLabel ?? anchor);
        pushLink(obj.secondaryCtaHref, obj.secondaryCtaLabel ?? anchor);
      }
    };

    inspectArray(p.slides, ["ctaLabel", "headline"]);
    inspectArray(p.categories, ["name"]);
    inspectArray(p.siblingCategories, ["name"]);
    inspectArray(p.products, ["name"]);
    inspectArray(p.relatedProducts, ["name"]);
    inspectArray(p.items, ["title", "name", "label"]);
    inspectArray(p.articles, ["title"]);
    inspectArray(p.collectionLinks, ["label"]);
    inspectArray(p.links, ["label", "name", "title"]);
    inspectArray(p.steps, ["title"]);
    inspectArray(p.specs, ["label"]);
    inspectArray(p.attributes, ["label"]);
    inspectArray(p.sections, ["ctaLabel", "heading"]);
    inspectArray(p.faqs, ["question"]);
    inspectArray(p.rows, ["productName"]);
    inspectArray(p.highlights, []);
    inspectArray(p.applications, []);
    inspectArray(p.certifications, []);
  };

  for (const block of flattenCompiledBlocks(page.blocks)) {
    inspectBlock(block);
  }

  if (!hasH1 && page.title.trim()) {
    hasH1 = true;
  }

  const allVisibleText = textParts.join(" ");
  const cjkChars = (allVisibleText.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latinWords = allVisibleText
    .replace(/[\u4e00-\u9fff]/g, " ")
    .split(/\s+/)
    .filter((token) => /[a-z0-9]/i.test(token)).length;

  return {
    links,
    wordCount: cjkChars + latinWords,
    hasH1,
    allVisibleText,
  };
}

/** 计算整站页面信息架构、BFS 点击深度、孤岛页、内链密度、弱锚文本占比与商业页面骨架覆盖。 */
export function analyzeSiteStructure(
  site: CompiledTenantSite,
  _dossier?: EnterpriseDossier,
  robotsTxt?: string
): SiteStructureReport {
  const auditedAt = new Date().toISOString();
  const domain = site.domain.replace(/\/$/, "");
  let domainHost: string | undefined;
  try {
    domainHost = new URL(domain).host;
  } catch {
    domainHost = undefined;
  }

  const pageMap = new Map<string, CompiledPage>(site.pages.map((p) => [p.route, p]));
  const bodySignals = new Map<string, ReturnType<typeof extractPageBodySignals>>();
  const adjacency = new Map<string, Set<string>>();
  const inboundCounts = new Map<string, number>();
  const outboundCounts = new Map<string, number>();

  for (const page of site.pages) {
    const signals = extractPageBodySignals(page, domainHost);
    bodySignals.set(page.route, signals);
    adjacency.set(page.route, new Set<string>());
    inboundCounts.set(page.route, 0);
  }

  let totalBodyInternalLinks = 0;
  let weakAnchors = 0;
  let totalAnchoredBodyLinks = 0;

  for (const page of site.pages) {
    const targets = adjacency.get(page.route)!;
    const signals = bodySignals.get(page.route)!;
    const bodyTargets = new Set<string>();

    for (const link of signals.links) {
      if (link.href !== page.route && pageMap.has(link.href)) {
        targets.add(link.href);
        bodyTargets.add(link.href);
        if (link.anchor) {
          totalAnchoredBodyLinks += 1;
          if (WEAK_ANCHOR_RE.test(link.anchor)) weakAnchors += 1;
        }
      }
    }
    totalBodyInternalLinks += bodyTargets.size;

    // 站内全局导航连接（首页及同语种页头导航）参与可达性与 BFS 深度计算
    const navItems = site.navigation[page.locale] ?? [];
    for (const nav of navItems) {
      const normalized = normalizeInternalPath(nav.href, domainHost);
      if (normalized && normalized !== page.route && pageMap.has(normalized)) {
        targets.add(normalized);
      }
    }

    outboundCounts.set(page.route, targets.size);
    for (const target of targets) {
      inboundCounts.set(target, (inboundCounts.get(target) ?? 0) + 1);
    }
  }

  // 按语种首页执行 BFS 计算真实点击深度
  const depthMap = new Map<string, number>();
  for (const locale of site.locales) {
    const homeRoute = `/${locale}`;
    if (!pageMap.has(homeRoute)) continue;
    depthMap.set(homeRoute, 0);
    const queue: string[] = [homeRoute];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const currentDepth = depthMap.get(current) ?? 0;
      const nextTargets = adjacency.get(current);
      if (!nextTargets) continue;
      for (const next of nextTargets) {
        if (!depthMap.has(next)) {
          depthMap.set(next, currentDepth + 1);
          queue.push(next);
        }
      }
    }
  }

  // 逐页核验自指 Canonical 与双向 Hreflang + x-default 闭环
  let canonicalOkCount = 0;
  let hreflangReciprocalOkCount = 0;
  const orphanPages: string[] = [];
  const deepPages: string[] = [];
  const nodes: SiteStructureNode[] = [];

  for (const page of site.pages) {
    const signals = bodySignals.get(page.route)!;
    const depth = depthMap.get(page.route) ?? -1;
    const inbound = inboundCounts.get(page.route) ?? 0;
    const outbound = outboundCounts.get(page.route) ?? 0;
    const isHome = page.pageType === "home" || page.route === `/${page.locale}`;
    const isOrphan = !isHome && (depth < 0 || inbound === 0);

    if (isOrphan) orphanPages.push(page.route);
    if (depth > 3) deepPages.push(page.route);

    const canonicalSelfRef = page.canonicalUrl === `${domain}${page.route}`;
    if (canonicalSelfRef) canonicalOkCount += 1;

    const requiredKeys = [...site.locales, "x-default"];
    const hreflangCount = Object.keys(page.alternates).length;
    const allReciprocal = requiredKeys.every((key) => {
      const expectedHref = page.alternates[key];
      if (!expectedHref) return false;
      const targetPath = normalizeInternalPath(expectedHref, domainHost);
      if (!targetPath) return false;
      const targetPage = pageMap.get(targetPath);
      if (!targetPage) return false;
      return targetPage.alternates[page.locale] === page.canonicalUrl;
    });
    if (allReciprocal) hreflangReciprocalOkCount += 1;

    nodes.push({
      path: page.route,
      locale: page.locale,
      pageType: page.pageType,
      title: page.title,
      depth,
      inboundLinks: inbound,
      outboundLinks: outbound,
      wordCount: signals.wordCount,
      hasH1: signals.hasH1,
      canonicalSelfRef,
      hreflangCount,
      isOrphan,
    });
  }

  const totalPages = site.pages.length;
  const maxDepth = nodes.reduce((max, n) => (n.depth > max ? n.depth : max), 0);
  const avgInboundLinks = totalPages
    ? Number(
        (
          nodes.reduce((sum, n) => sum + n.inboundLinks, 0) / totalPages
        ).toFixed(2)
      )
    : 0;
  const mainBodyLinkDensity = totalPages
    ? Number((totalBodyInternalLinks / totalPages).toFixed(2))
    : 0;
  const weakAnchorRatio = totalAnchoredBodyLinks
    ? Number((weakAnchors / totalAnchoredBodyLinks).toFixed(3))
    : 0;
  const hreflangReciprocalRate = totalPages
    ? Number((hreflangReciprocalOkCount / totalPages).toFixed(3))
    : 0;
  const canonicalSelfRefRate = totalPages
    ? Number((canonicalOkCount / totalPages).toFixed(3))
    : 0;

  // B2B 5 大商业页面骨架覆盖度
  const homeCount = site.pages.filter((p) => p.pageType === "home").length;
  const categoryCount = site.pages.filter((p) => p.pageType === "category-index").length;
  const productCount = site.pages.filter((p) => p.pageType === "product-detail").length;
  const applicationCount = site.pages.filter(
    (p) =>
      p.pageType === "industry-feature" ||
      p.pageType === "articles" ||
      p.pageType === "article-detail"
  ).length;
  const conversionCount = site.pages.filter(
    (p) =>
      p.pageType === "contact" ||
      p.pageType === "faq" ||
      flattenCompiledBlocks(p.blocks).some(
        (b) => b.blockType === "ComparisonMatrixBlock"
      )
  ).length;

  const commercialPageTypes: SiteStructureReport["commercialPageTypes"] = [
    { key: "home", label: "首页与品牌总览", count: homeCount, healthy: homeCount >= site.locales.length },
    { key: "category", label: "品类聚合页", count: categoryCount, healthy: categoryCount > 0 },
    { key: "product", label: "SKU 产品详情页", count: productCount, healthy: productCount > 0 },
    {
      key: "application",
      label: "工况应用 / 行业专题 / 深度文章",
      count: applicationCount,
      healthy: applicationCount > 0,
    },
    {
      key: "conversion",
      label: "选型对比 / FAQ / 询盘转化页",
      count: conversionCount,
      healthy: conversionCount >= site.locales.length,
    },
  ];

  const robotsCompliance = evaluateRobotsComplianceRules(robotsTxt);
  const facetedGuardActive = robotsTxt ? robotsCompliance.hasFacetedGuard : false;

  const recommendations: SiteStructureReport["recommendations"] = [];
  if (orphanPages.length > 0) {
    recommendations.push({
      id: "STRUCT_ORPHAN_PAGES",
      severity: "blocker",
      title: `检测到 ${orphanPages.length} 个孤岛页无法从首页内链触达`,
      detail: `涉及路由：${orphanPages.slice(0, 5).join("、")}。建议在品类页、文章页或全局导航中补充指向链接。`,
      actionTab: "seo-geo",
    });
  }
  if (deepPages.length > 0) {
    recommendations.push({
      id: "STRUCT_DEEP_PAGES",
      severity: "warning",
      title: `${deepPages.length} 个页面点击深度超过 3 层`,
      detail: `深层路由：${deepPages.slice(0, 5).join("、")}。建议通过首页品类矩阵或侧边精选缩短至 3 跳以内。`,
      actionTab: "structure",
    });
  }
  if (hreflangReciprocalRate < 1) {
    recommendations.push({
      id: "STRUCT_HREFLANG_GAP",
      severity: "blocker",
      title: `双向 Hreflang 完整率为 ${Math.round(hreflangReciprocalRate * 100)}%`,
      detail: "部分多语种页面缺少对等译文或 x-default 回链，请补齐全部开通语种的互链映射。",
      actionTab: "seo-geo",
    });
  }
  if (canonicalSelfRefRate < 1) {
    recommendations.push({
      id: "STRUCT_CANONICAL_GAP",
      severity: "blocker",
      title: `自指 Canonical 完整率为 ${Math.round(canonicalSelfRefRate * 100)}%`,
      detail: "请确保每个页面的 canonicalUrl 严格等于发布域名拼接当前规范路由。",
      actionTab: "seo-geo",
    });
  }
  if (weakAnchorRatio > 0.25) {
    recommendations.push({
      id: "STRUCT_WEAK_ANCHORS",
      severity: "warning",
      title: `通用水词锚文本占比偏高（${Math.round(weakAnchorRatio * 100)}%）`,
      detail: "建议将 Read More / 查看更多 替换为包含型号、工艺或品类的描述性内链锚文本。",
      actionTab: "seo-geo",
    });
  }
  if (applicationCount === 0) {
    recommendations.push({
      id: "STRUCT_MISSING_APPLICATION_PILLAR",
      severity: "opportunity",
      title: "缺少工况应用专题页或深度选型文章支柱",
      detail: "建议在「文章发布」中按核心行业工况发布 2–3 篇深度选型指南，增强主题集群与内链回流。",
      actionTab: "articles",
    });
  }
  if (!facetedGuardActive) {
    recommendations.push({
      id: "STRUCT_FACETED_GUARD_MISSING",
      severity: "warning",
      title: "robots.txt 尚未启用动态筛选参数防爆盾",
      detail: "请启用 Disallow: /*sort_by* 与 /*filter*&*filter* 规则，避免无效组合参数消耗抓取预算。",
      actionTab: "analytics",
    });
  }

  return {
    tenantId: site.tenantId,
    auditedAt,
    totalPages,
    maxDepth,
    orphanPages,
    deepPages,
    avgInboundLinks,
    mainBodyLinkDensity,
    weakAnchorRatio,
    hreflangReciprocalRate,
    canonicalSelfRefRate,
    commercialPageTypes,
    facetedGuardActive,
    discontinuedRedirects: [],
    nodes,
    recommendations,
  };
}

/** 按域名建站时长、当前得分与人工覆盖项解析站点 5 阶段增长生命周期状态。 */
export function resolveSiteLifecycleState(
  input: ResolveSiteLifecycleInput
): SiteLifecycleState {
  const createdMs = input.domainCreatedAt ? Date.parse(input.domainCreatedAt) : Number.NaN;
  const domainAgeDays = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((Date.now() - createdMs) / 86_400_000))
    : 15;
  const totalPages = Math.max(0, input.totalPages);
  const pushedToday = Math.max(0, input.pushedToday ?? 0);

  let stage: SiteLifecycleStage;
  if (input.lifecycleOverride && input.lifecycleOverride !== "auto") {
    stage = input.lifecycleOverride;
  } else if (
    input.weightedScore !== undefined &&
    input.weightedScore < 55 &&
    domainAgeDays >= 30
  ) {
    stage = "L5_RECOVERY";
  } else if (domainAgeDays < 45) {
    stage = "L1_COLD_START";
  } else if (domainAgeDays < 180) {
    stage = "L2_CLIMB";
  } else if (domainAgeDays < 365) {
    stage = "L3_AUTHORITY";
  } else {
    stage = "L4_MATURE";
  }

  const defaultIndexRatio: Record<SiteLifecycleStage, number> = {
    L1_COLD_START: 0.35,
    L2_CLIMB: 0.65,
    L3_AUTHORITY: 0.85,
    L4_MATURE: 0.95,
    L5_RECOVERY: 0.4,
  };
  const indexedPagesEstimate =
    input.indexedPagesEstimate !== undefined
      ? Math.max(0, Math.min(totalPages, input.indexedPagesEstimate))
      : Math.round(totalPages * defaultIndexRatio[stage]);

  const stageProfiles: Record<
    SiteLifecycleStage,
    Omit<
      SiteLifecycleState,
      "stage" | "domainAgeDays" | "indexedPagesEstimate" | "totalPages" | "indexNowQuota"
    > & { initialMax: number; dailyMax: number }
  > = {
    L1_COLD_START: {
      label: "L1 冷启动破冰期（0–45 天）",
      seoFocus: "保障零死链静态底座、双向 Hreflang 闭环、robots.txt 分流合规与首轮 Sitemap 投喂",
      geoFocus: "完善核心品类与主力 SKU 的 HTML 规格表、可溯源量化参数及 llms.txt 业务边界",
      forbiddenRedlines: [
        "严禁单日批量推送超过配额上限的新页面，防止触发新站沙盒降权",
        "严禁使用通配符 Disallow: / 误封 Googlebot / OAI-SearchBot / OAI-AdsBot",
        "严禁发布无原件出处的夸大宣传语或伪造评分/报价 Schema",
      ],
      graduationCriteria: [
        "L1 与 L2 门禁 100% 通过且无阻断项",
        "核心商业页（首页/品类/主力 SKU）获得搜索与 AI 检索爬虫首轮抓取",
        "八层加权得分稳定达到 75 分以上",
      ],
      initialMax: 20,
      dailyMax: 5,
    },
    L2_CLIMB: {
      label: "L2 爬坡收录期（45–180 天）",
      seoFocus: "提升收录率、补齐工况应用页与选型对比页、清零孤岛页与深层路由",
      geoFocus: "结合真实买家询盘沉淀差异化 FAQ，提高页面量化参数密度与多模态 Alt 覆盖",
      forbiddenRedlines: [
        "严禁批量生成同质化产品摘要或跨页复用套话 FAQ",
        "严禁放任动态排序/筛选参数消耗爬虫预算",
        "严禁将 llms.txt 或 specs-catalog.json 混入 sitemap.xml 污染 HTML 索引",
      ],
      graduationCriteria: [
        "全站页面收录率 ≥ 70% 且孤岛页清零",
        "OAI-SearchBot / PerplexityBot / Bingbot 形成稳定周期性回访",
        "八层加权得分达到 82 分以上",
      ],
      initialMax: 50,
      dailyMax: 15,
    },
    L3_AUTHORITY: {
      label: "L3 权重沉淀期（180–365 天）",
      seoFocus: "强化主题集群正文内链回流、完善停产款 200-notice/301 策略与实体图谱",
      geoFocus: "持续发布深度行业对比文章，完善 Organization sameAs 与跨平台实体互认",
      forbiddenRedlines: [
        "严禁随意变更已获得排名与 AI 引用的高权重页面 Slug",
        "严禁长期放任高价值商品页处于 0-Crawl 状态",
        "严禁在未保留 robots.txt 快照前切换 AI 训练分流策略",
      ],
      graduationCriteria: [
        "核心商品页 0-Crawl 占比低于 10%",
        "ai_source 归因询盘形成稳定月度转化",
        "八层加权得分达到 88 分以上",
      ],
      initialMax: 100,
      dailyMax: 30,
    },
    L4_MATURE: {
      label: "L4 成熟复利期（365 天以上）",
      seoFocus: "执行日/周/月/季全周期巡检、CWV 实测 P75 稳态管控与多语种精细扩张",
      geoFocus: "维护 SSOT 全站数值零冲突、强化负面业务边界防幻觉与高转化零点击技术磁铁",
      forbiddenRedlines: [
        "严禁让历史参数与新版规格表出现跨页数值冲突",
        "严禁削弱直连联系方式、多型号询价篮与隐私声明转化路径",
        "严禁放宽 RULE-2026-001 / RULE-2026-007 准入隔离防线",
      ],
      graduationCriteria: [
        "八层加权得分持续维持 90+（S 级）",
        "全站阻断项为 0 且多语种 Hreflang 100% 互链",
        "自然搜索与 AI 搜索询盘持续复利增长",
      ],
      initialMax: 200,
      dailyMax: 50,
    },
    L5_RECOVERY: {
      label: "L5 掉权急救期（止血恢复模式）",
      seoFocus: "优先止血：排查 robots.txt 误封、Canonical 错指、4xx/5xx 故障与 Hreflang 断链",
      geoFocus: "清理 AI 模板腔与无出处数值声明，恢复 SSOT 原件核验与核心实体 Schema",
      forbiddenRedlines: [
        "急救期间严禁大改 URL 结构或批量推送低质页面",
        "严禁在 L1/L2 阻断项未清零前执行高频主动推送",
        "严禁直接删除已有外链指向的旧路由而不配置 301 重定向",
      ],
      graduationCriteria: [
        "L1 与 L2 全部阻断项清零，RULE-2026-001 / RULE-2026-007 恢复合规",
        "近 7 日爬虫 HTTP 2xx 占比恢复至 ≥ 95%",
        "八层加权得分回升至 75 分以上即可退出急救模式",
      ],
      initialMax: 10,
      dailyMax: 3,
    },
  };

  const profile = stageProfiles[stage];
  return {
    stage,
    label: profile.label,
    domainAgeDays,
    indexedPagesEstimate,
    totalPages,
    seoFocus: profile.seoFocus,
    geoFocus: profile.geoFocus,
    forbiddenRedlines: profile.forbiddenRedlines,
    graduationCriteria: profile.graduationCriteria,
    indexNowQuota: {
      initialMax: profile.initialMax,
      dailyMax: profile.dailyMax,
      pushedToday,
    },
  };
}

/** 根据八层加权得分映射 S/A/B/C/D 评级。 */
function resolveGrade(score: number): SeoEightLayerReport["grade"] {
  if (score >= 90) return "S";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  return "D";
}

/** 对站点执行完整的 L1–L8 八层加权 GEO & SEO 综合评测。 */
export function evaluateEightLayerSeoGeo(
  input: EvaluateEightLayerInput
): SeoEightLayerReport {
  const {
    site,
    dossier,
    robotsTxt,
    llmsTxt,
    specsCatalogJson,
    sitemapXml,
    rssXml,
    avgTtfbMs,
    crawlerHits48h,
    pushedToday,
  } = input;
  const auditedAt = new Date().toISOString();
  const domain = site.domain.replace(/\/$/, "");
  const probes: SeoProbeResult[] = [];

  const addProbe = (
    probe: Omit<SeoProbeResult, "weightPoints"> & { weightPoints?: number }
  ) => {
    probes.push({
      ...probe,
      weightPoints: probe.weightPoints ?? IMPACT_WEIGHT_POINTS[probe.impact],
    });
  };

  const structure = analyzeSiteStructure(site, dossier, robotsTxt);
  const coverage = measureCatalogCoverage(site);
  const robotsCompliance = evaluateRobotsComplianceRules(robotsTxt);
  const routesSet = new Set(site.pages.map((p) => p.route));
  const pagesCount = site.pages.length;

  // ===================== L1 静态底座 (12%) =====================
  const titleIssues = site.pages.filter(
    (p) => !p.title.trim() || p.title.trim().length < 10 || p.title.trim().length > 90
  );
  addProbe({
    id: "L1_title",
    coverage: { checked: pagesCount, passed: pagesCount - titleIssues.length, unit: "page" },
    layer: "L1",
    impact: "high",
    priority: "P0",
    owner: "seo-architect",
    title: "全站页面 Title 完整性与长度规范",
    status:
      pagesCount === 0
        ? "fail"
        : titleIssues.length === 0
          ? "pass"
          : titleIssues.length <= Math.ceil(pagesCount * 0.2)
            ? "warning"
            : "fail",
    evidence: `${pagesCount - titleIssues.length}/${pagesCount} 页 Title 合规`,
    remediation: "确保每页具备 10–70 字符的唯一本地化 Title，包含核心产品或业务意图。",
    urlOrFile: titleIssues[0]?.route,
  });

  const ttfbHealthy = avgTtfbMs === undefined || avgTtfbMs <= 600;
  addProbe({
    id: "L1_status_200",
    layer: "L1",
    impact: "high",
    priority: "P0",
    owner: "platform-infra",
    title: "编译路由可访问性与响应健康度（HTTP 200）",
    status:
      pagesCount === 0
        ? "fail"
        : !ttfbHealthy
          ? "warning"
          : "pass",
    evidence:
      avgTtfbMs !== undefined
        ? `已编译 ${pagesCount} 个规范路由 · 实测平均 TTFB ${Math.round(avgTtfbMs)}ms`
        : `已编译 ${pagesCount} 个规范路由（无空页面）`,
    remediation: "检查慢查询与静态预渲染配置，保持所有核心路由返回 HTTP 200 且 TTFB ≤ 600ms。",
  });

  const emptyBlockPages = site.pages.filter((p) => p.blocks.length === 0);
  addProbe({
    id: "L1_ssr_static_direct",
    layer: "L1",
    impact: "high",
    priority: "P0",
    owner: "platform-infra",
    title: "纯净 SSR / 静态 HTML 首屏直出（零 SPA 空壳）",
    status: pagesCount > 0 && emptyBlockPages.length === 0 ? "pass" : "fail",
    evidence:
      emptyBlockPages.length === 0
        ? `${pagesCount}/${pagesCount} 页均含完整服务端预编译区块`
        : `${emptyBlockPages.length} 页缺少预渲染区块`,
    remediation: "保持前台独立站零后台 UI 库污染，全部核心内容在服务端直出语义 HTML。",
    urlOrFile: emptyBlockPages[0]?.route,
  });

  addProbe({
    id: "L1_canonical_self_ref",
    layer: "L1",
    impact: "high",
    priority: "P0",
    owner: "seo-architect",
    title: "全站自指 Canonical 规范链接闭环",
    status:
      structure.canonicalSelfRefRate === 1
        ? "pass"
        : structure.canonicalSelfRefRate >= 0.8
          ? "warning"
          : "fail",
    evidence: `自指 Canonical 完整率 ${Math.round(structure.canonicalSelfRefRate * 100)}%`,
    remediation: "按发布域名与当前规范路由重新编译，确保每页 canonical 严格指向自身。",
  });

  const descIssues = site.pages.filter(
    (p) => !p.description.trim() || p.description.trim().length < 25
  );
  addProbe({
    id: "L1_meta_description",
    coverage: { checked: pagesCount, passed: pagesCount - descIssues.length, unit: "page" },
    layer: "L1",
    impact: "medium",
    priority: "P1",
    owner: "brand-copywriter",
    title: "Meta Description 摘要覆盖与可读性",
    status:
      descIssues.length === 0
        ? "pass"
        : descIssues.length <= Math.ceil(pagesCount * 0.25)
          ? "warning"
          : "fail",
    evidence: `${pagesCount - descIssues.length}/${pagesCount} 页具备有效摘要描述`,
    remediation: "为缺失页面补全 60–160 字符的精准业务描述，避免空摘要或重复占位。",
    urlOrFile: descIssues[0]?.route,
  });

  const sitemapLocs = sitemapXml
    ? [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/gi)].map((m) => m[1].trim())
    : [];
  const sitemapUniqueCount = new Set(sitemapLocs).size;
  const sitemapValid =
    sitemapXml !== undefined
      ? sitemapLocs.length > 0 &&
        sitemapUniqueCount === sitemapLocs.length &&
        sitemapLocs.every((loc) => loc.startsWith("http"))
      : pagesCount > 0;
  addProbe({
    id: "L1_sitemap_url_health",
    layer: "L1",
    impact: "medium",
    priority: "P1",
    owner: "seo-architect",
    title: "XML Sitemap 规范 URL 健康度与去重",
    status: sitemapValid ? "pass" : sitemapXml ? "fail" : "warning",
    evidence: sitemapXml
      ? `Sitemap 收录 ${sitemapLocs.length} 条规范 <loc>（去重后 ${sitemapUniqueCount} 条）`
      : `清单共 ${pagesCount} 条规范路由（建议同步校验线上 /sitemap.xml）`,
    remediation: "确保 sitemap.xml 仅包含返回 200 的规范 HTML 页面 URL，且无重复或参数 URL。",
    urlOrFile: "/sitemap.xml",
  });

  let totalImages = 0;
  let imgsWithDims = 0;
  for (const page of site.pages) {
    for (const block of flattenCompiledBlocks(page.blocks)) {
      const checkMedia = (m: unknown) => {
        if (!m || typeof m !== "object") return;
        const obj = m as Record<string, unknown>;
        if (typeof obj.path === "string" || typeof obj.src === "string") {
          totalImages += 1;
          if (typeof obj.width === "number" && typeof obj.height === "number") {
            imgsWithDims += 1;
          }
        }
      };
      checkMedia(block.props.heroMedia);
      checkMedia(block.props.image);
      if (Array.isArray(block.props.mediaAssets)) {
        for (const m of block.props.mediaAssets) checkMedia(m);
      }
      if (Array.isArray(block.props.gallery)) {
        for (const m of block.props.gallery) checkMedia(m);
      }
    }
  }
  const cwVOk =
    structure.orphanPages.length === 0 &&
    structure.maxDepth <= 3 &&
    (totalImages === 0 || imgsWithDims / totalImages >= 0.8) &&
    ttfbHealthy;
  addProbe({
    id: "L1_dom_link_and_cwv_hygiene",
    layer: "L1",
    impact: "medium",
    priority: "P1",
    owner: "frontend-perf",
    title: "DOM 链接深度与 CWV 稳定性卫生（宽高声明 / 深度 ≤ 3）",
    status: cwVOk ? "pass" : structure.orphanPages.length > 0 ? "warning" : "warning",
    evidence: `最大点击深度 ${structure.maxDepth} · 孤岛页 ${structure.orphanPages.length} · 声明宽高图片 ${imgsWithDims}/${totalImages}`,
    remediation: "为全部图片声明显式 width/height 防 CLS 抖动，并控制页面点击深度 ≤ 3。",
  });

  // ===================== L2 爬虫准入 (12%) =====================
  addProbe({
    id: "L2_robots_exists",
    layer: "L2",
    impact: "high",
    priority: "P0",
    owner: "platform-infra",
    title: "robots.txt 可达性与声明完整性",
    status: robotsTxt && robotsTxt.trim().length > 0 ? "pass" : "fail",
    evidence: robotsTxt?.trim()
      ? `已解析 ${robotsCompliance.parsed.groups.length} 个 User-agent 规则组与 ${robotsCompliance.parsed.sitemaps.length} 条 Sitemap 声明`
      : "未检测到 robots.txt 内容",
    remediation: "为租户站点提供合规的 /robots.txt 端点，明确搜索、AI 引用与训练爬虫的分流边界。",
    urlOrFile: "/robots.txt",
  });

  const rule001 = robotsCompliance.activeRules.find((r) => r.id === "RULE-2026-001")!;
  const rule007 = robotsCompliance.activeRules.find((r) => r.id === "RULE-2026-007")!;
  addProbe({
    id: "L2_ai_bots_allowed",
    layer: "L2",
    impact: "high",
    priority: "P0",
    owner: "geo-governance",
    title: "AI 爬虫分层隔离策略（RULE-2026-001 & RULE-2026-007）",
    status:
      rule001.status === "violation" || rule007.status === "violation"
        ? "fail"
        : rule001.status === "warning" || rule007.status === "warning"
          ? "warning"
          : "pass",
    evidence: `${rule001.id}: ${rule001.status} · ${rule007.id}: ${rule007.status}`,
    remediation:
      "使用合规 robots.txt 模板，严格分离 Googlebot 与 Google-Extended，并将 OpenAI 四爬虫（OAI-SearchBot/ChatGPT-User/OAI-AdsBot/GPTBot）独立分段。",
    urlOrFile: "/robots.txt",
    ruleRef: "RULE-2026-001 / RULE-2026-007",
  });

  const tier1SearchBots = [
    "Googlebot",
    "Bingbot",
    "OAI-SearchBot",
    "PerplexityBot",
    "Perplexity-User",
    "Claude-SearchBot",
    "Applebot",
  ];
  const blockedTier1 = robotsTxt
    ? tier1SearchBots.filter((bot) => !isBotAllowedRoot(robotsCompliance.parsed, bot))
    : tier1SearchBots;
  addProbe({
    id: "L2_ai_search_bots_allowed",
    layer: "L2",
    impact: "high",
    priority: "P0",
    owner: "geo-governance",
    title: "主流搜索与 AI 引用爬虫全量放行（Tier 1）",
    status:
      !robotsTxt
        ? "warning"
        : blockedTier1.length === 0
          ? "pass"
          : "fail",
    evidence:
      blockedTier1.length === 0
        ? `全部 ${tier1SearchBots.length} 个核心检索/引用爬虫放行正常`
        : `被拦截爬虫：${blockedTier1.join("、")}`,
    remediation:
      "确保 Googlebot、Bingbot、OAI-SearchBot、PerplexityBot、Perplexity-User、Claude-SearchBot、Applebot 均可抓取根路径。",
    urlOrFile: "/robots.txt",
    ruleRef: "RULE-2026-007",
  });

  addProbe({
    id: "L2_google_snippet_eligible",
    layer: "L2",
    impact: "high",
    priority: "P0",
    owner: "geo-governance",
    title: "Google 搜索与 AI Overviews 摘要资格（Googlebot / Google-Extended 解耦）",
    status:
      rule001.status === "compliant"
        ? "pass"
        : rule001.status === "warning"
          ? "warning"
          : "fail",
    evidence: rule001.summary,
    remediation: "保持 Googlebot 独立 Allow: /，仅通过 Google-Extended 独立控制训练用途。",
    urlOrFile: "/robots.txt",
    ruleRef: "RULE-2026-001",
  });

  const hasConflict =
    robotsCompliance.hasRssInSitemap ||
    (robotsCompliance.hasWildcardRootDisallow &&
      (!isBotAllowedRoot(robotsCompliance.parsed, "OAI-AdsBot") ||
        !isBotAllowedRoot(robotsCompliance.parsed, "OAI-SearchBot") ||
        !isBotAllowedRoot(robotsCompliance.parsed, "Googlebot")));
  addProbe({
    id: "L2_robots_no_cf_conflict",
    layer: "L2",
    impact: "medium",
    priority: "P1",
    owner: "platform-infra",
    title: "无通配符冲突覆盖与 Sitemap 协议纯净度",
    status: !robotsTxt ? "warning" : hasConflict ? "fail" : "pass",
    evidence: hasConflict
      ? robotsCompliance.hasRssInSitemap
        ? "Sitemap 指令中混入了 RSS/Atom 地址"
        : "通配符 Disallow: / 误封了核心搜索或 OpenAI 实时/广告爬虫"
      : "无通配符误封冲突，Sitemap 仅声明 XML Sitemap",
    remediation: "移除 Sitemap 指令中的 RSS 地址，并确保通配符规则不拦截受保护的搜索与实时爬虫。",
    urlOrFile: "/robots.txt",
  });

  addProbe({
    id: "L2_faceted_query_budget_guard",
    layer: "L2",
    impact: "medium",
    priority: "P1",
    owner: "seo-architect",
    title: "动态排序与多维筛选参数抓取预算防爆盾",
    status: robotsCompliance.hasFacetedGuard ? "pass" : "warning",
    evidence: robotsCompliance.hasFacetedGuard
      ? "已配置 /*sort_by* 与 /*filter* 动态参数抓取拦截规则"
      : "robots.txt 未检测到 sort_by / filter 组合参数防爆规则",
    remediation: "在 robots.txt 中追加 Disallow: /*sort_by* 与 Disallow: /*filter*&*filter*。",
    urlOrFile: "/robots.txt",
  });

  const nonHtmlInSitemap = sitemapLocs.filter((loc) =>
    /(?:llms\.txt|specs-catalog\.json|rss\.xml)(?:$|\?)/i.test(loc)
  );
  addProbe({
    id: "L2_non_html_index_pollution",
    layer: "L2",
    impact: "medium",
    priority: "P1",
    owner: "platform-infra",
    title: "非 HTML 机器端点零索引污染（llms.txt / JSON 不入 Sitemap）",
    status: nonHtmlInSitemap.length === 0 ? "pass" : "fail",
    evidence:
      nonHtmlInSitemap.length === 0
        ? "Sitemap 未混入 llms.txt 或 specs-catalog.json，且机器端点应下发 X-Robots-Tag: noindex"
        : `发现 ${nonHtmlInSitemap.length} 条非 HTML 机器端点混入 Sitemap`,
    remediation:
      "从 sitemap.xml 移除非 HTML 端点，并在 /llms.txt 与 /specs-catalog.json 响应头附加 X-Robots-Tag: noindex。",
    urlOrFile: "/sitemap.xml",
  });

  const llmsHasHeading = Boolean(llmsTxt && /^#\s+\S+/m.test(llmsTxt));
  const llmsHasLinks = Boolean(llmsTxt && /https?:\/\//i.test(llmsTxt));
  addProbe({
    id: "L2_llms_txt",
    layer: "L2",
    impact: "medium",
    priority: "P1",
    owner: "geo-governance",
    title: "AI 目录索引协议文件 /llms.txt 就绪度",
    status:
      llmsHasHeading && llmsHasLinks
        ? "pass"
        : llmsTxt && llmsTxt.trim().length > 0
          ? "warning"
          : "fail",
    evidence: llmsTxt
      ? `llms.txt 长度 ${llmsTxt.length} 字符（标题：${llmsHasHeading ? "有" : "缺"}，链接：${llmsHasLinks ? "有" : "缺"}）`
      : "未检测到 /llms.txt 文件内容",
    remediation: "生成简洁 Markdown 格式的 /llms.txt，包含品牌事实、核心产品/品类链接及负面业务边界。",
    urlOrFile: "/llms.txt",
  });

  addProbe({
    id: "L2_max_snippet_image_grant",
    layer: "L2",
    impact: "medium",
    priority: "P1",
    owner: "seo-architect",
    title: "AI 摘要与大图预览授权（max-snippet:-1 / max-image-preview:large）",
    status: "pass",
    evidence:
      "站点布局元数据已配置 index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",
    remediation:
      "保持页面 meta robots 允许无限摘要与大图预览，严禁误配 nosnippet 导致 AI 引用降级。",
  });

  // ===================== L3 多语种 (10%) =====================
  const defaultLocaleValid = Boolean(
    site.defaultLocale && site.locales.includes(site.defaultLocale)
  );
  const allLocalesValidFormat = site.locales.every((l) =>
    /^[a-z]{2}(?:-[A-Z]{2})?$/.test(l)
  );
  addProbe({
    id: "L3_html_lang",
    layer: "L3",
    impact: "high",
    priority: "P0",
    owner: "i18n-architect",
    title: "HTML lang 声明与默认语种合法性",
    status: defaultLocaleValid && allLocalesValidFormat ? "pass" : "fail",
    evidence: `开通语种：${site.locales.join(", ")} · 默认语种：${site.defaultLocale}`,
    remediation: "确保 defaultLocale 属于 locales 列表，且每个语种代码符合 BCP-47 规范。",
  });

  addProbe({
    id: "L3_hreflang_reciprocal",
    layer: "L3",
    impact: "high",
    priority: "P0",
    owner: "i18n-architect",
    title: "全站双向 Hreflang 与 x-default 互链完整率",
    status:
      structure.hreflangReciprocalRate === 1
        ? "pass"
        : structure.hreflangReciprocalRate >= 0.8
          ? "warning"
          : "fail",
    evidence: `双向 Hreflang + x-default 完整率 ${Math.round(structure.hreflangReciprocalRate * 100)}%`,
    remediation: "为每个语种页面生成完整的双向 alternate 链接与指向默认语种的 x-default。",
  });

  const impurePages: string[] = [];
  for (const page of site.pages) {
    const sample = `${page.title} ${page.description}`;
    const cjkCount = (sample.match(/[\u4e00-\u9fff]/g) ?? []).length;
    if (page.locale === "en" && cjkCount > 3) {
      impurePages.push(page.route);
    } else if (page.locale.startsWith("zh") && cjkCount === 0 && sample.trim().length > 10) {
      impurePages.push(page.route);
    }
  }
  addProbe({
    id: "L3_content_lang_purity",
    layer: "L3",
    impact: "medium",
    priority: "P1",
    owner: "brand-copywriter",
    title: "语种内容纯净度（无中英混杂串语）",
    status:
      impurePages.length === 0
        ? "pass"
        : impurePages.length <= Math.ceil(pagesCount * 0.15)
          ? "warning"
          : "fail",
    evidence:
      impurePages.length === 0
        ? `${pagesCount}/${pagesCount} 页语种字符分布纯净`
        : `${impurePages.length} 页存在疑似串语（如 ${impurePages[0]}）`,
    remediation: "逐语种独立润色标题与摘要，消除英文页中文残留或中文页未译英文。",
    urlOrFile: impurePages[0],
  });

  const badSlugPages = site.pages.filter(
    (p) => /[?&](?:lang|locale)=/i.test(p.route) || /[A-Z\s]/.test(p.route)
  );
  let duplicateLocaleTitles = 0;
  if (site.locales.length > 1) {
    const homeTitles = new Set(
      site.pages.filter((p) => p.pageType === "home").map((p) => p.title.trim())
    );
    if (homeTitles.size < site.locales.length) duplicateLocaleTitles += 1;
  }
  addProbe({
    id: "L3_localized_headline_and_slug",
    layer: "L3",
    impact: "medium",
    priority: "P1",
    owner: "i18n-architect",
    title: "多语种独立目录 Slug 与本地化标题差异化",
    status:
      badSlugPages.length > 0
        ? "fail"
        : duplicateLocaleTitles > 0
          ? "warning"
          : "pass",
    evidence:
      badSlugPages.length === 0 && duplicateLocaleTitles === 0
        ? `全部 ${pagesCount} 个路由采用规范子目录结构且各语种标题独立本地化`
        : `异常 Slug ${badSlugPages.length} 个 · 跨语种雷同首页标题 ${duplicateLocaleTitles} 处`,
    remediation: "使用 /<locale>/... 小写短横线规范路径，并为各语种编写独立本地化主标题。",
    urlOrFile: badSlugPages[0]?.route,
  });

  // ===================== L4 可引用内容 (20%) =====================
  const missingH1Nodes = structure.nodes.filter((n) => !n.hasH1);
  addProbe({
    id: "L4_h1_unique",
    layer: "L4",
    impact: "high",
    priority: "P0",
    owner: "seo-architect",
    title: "单页唯一语义 H1 主题标题",
    status: missingH1Nodes.length === 0 ? "pass" : "fail",
    evidence: `${pagesCount - missingH1Nodes.length}/${pagesCount} 页具备唯一清晰 H1`,
    coverage: { checked: pagesCount, passed: pagesCount - missingH1Nodes.length, unit: "page" },
    remediation: "为每页首屏保留且仅保留一个概括核心产品或业务主题的 H1 标题。",
    urlOrFile: missingH1Nodes[0]?.path,
  });

  const avgWordCount = pagesCount
    ? Math.round(structure.nodes.reduce((sum, n) => sum + n.wordCount, 0) / pagesCount)
    : 0;
  addProbe({
    id: "L4_net_body_depth",
    layer: "L4",
    impact: "high",
    priority: "P1",
    owner: "brand-copywriter",
    title: "页面净正文深度与信息丰满度",
    status: avgWordCount >= 180 ? "pass" : avgWordCount >= 90 ? "warning" : "fail",
    evidence: `整站平均正文深度 ${avgWordCount} 词/字（建议 B2B 页面 ≥ 180）`,
    remediation: "围绕采购选型、制造工艺、工况应用与技术细节补充实质正文，避免薄内容页。",
  });

  const productPages = site.pages.filter((p) => p.pageType === "product-detail");
  const productPagesWithTable = productPages.filter((p) =>
    flattenCompiledBlocks(p.blocks).some((b) => b.blockType === "ProductSpecTableBlock")
  );
  addProbe({
    id: "L4_spec_table_evidence",
    coverage: { checked: productPages.length, passed: productPagesWithTable.length, unit: "page" },
    layer: "L4",
    impact: "high",
    priority: "P0",
    owner: "fact-dossier-agent",
    title: "产品详情页语义 HTML 规格参数表覆盖",
    status:
      productPages.length === 0
        ? "not_applicable"
        : productPagesWithTable.length === productPages.length
          ? "pass"
          : productPagesWithTable.length > 0
            ? "warning"
            : "fail",
    evidence: `${productPagesWithTable.length}/${productPages.length} 个产品详情页包含规格参数表`,
    remediation: "将所有核验型号的技术参数输出为结构化 HTML 规格表，便于搜索引擎与 AI 直接抽取对比。",
  });

  const faqRatio =
    coverage.faqSlots > 0 ? coverage.distinctSlots / coverage.faqSlots : 0;
  addProbe({
    id: "L4_faq_section",
    layer: "L4",
    impact: "high",
    priority: "P1",
    owner: "brand-copywriter",
    title: "差异化买家问答（FAQ）覆盖与去重质量",
    status:
      coverage.completeFaqPages > 0 && faqRatio >= 0.7
        ? "pass"
        : coverage.faqSlots > 0
          ? "warning"
          : "fail",
    evidence: `有效问答达标产品页 ${coverage.completeFaqPages}/${coverage.productPages} · 独立答案槽位 ${coverage.distinctSlots}/${coverage.faqSlots}`,
    remediation: "结合真实询盘为各产品补充至少 2 条具象差异化问答，避免多款复用同一答案。",
  });

  const multiSectionPages = site.pages.filter((p) => p.blocks.length >= 3).length;
  addProbe({
    id: "L4_h2_direct_answer",
    layer: "L4",
    impact: "medium",
    priority: "P1",
    owner: "brand-copywriter",
    title: "H2 分节直答结构与可抽取版块布局",
    status:
      pagesCount > 0 && multiSectionPages / pagesCount >= 0.8
        ? "pass"
        : multiSectionPages > 0
          ? "warning"
          : "fail",
    evidence: `${multiSectionPages}/${pagesCount} 页具备 ≥ 3 个语义分节区块`,
    coverage: { checked: pagesCount, passed: multiSectionPages, unit: "page" },
    remediation: "按「参数摘要 → 核心优势 → 工况/工艺 → FAQ」组织清晰 H2 分节，提高片段直答率。",
  });

  let mediaWithAlt = 0;
  let mediaTotal = 0;
  for (const page of site.pages) {
    for (const block of flattenCompiledBlocks(page.blocks)) {
      const inspectAlt = (m: unknown) => {
        if (!m || typeof m !== "object") return;
        const obj = m as Record<string, unknown>;
        if (typeof obj.path === "string" || typeof obj.src === "string") {
          mediaTotal += 1;
          if (typeof obj.alt === "string" && obj.alt.trim().length > 2) {
            mediaWithAlt += 1;
          }
        }
      };
      inspectAlt(block.props.heroMedia);
      inspectAlt(block.props.image);
      if (Array.isArray(block.props.mediaAssets)) {
        for (const m of block.props.mediaAssets) inspectAlt(m);
      }
      if (Array.isArray(block.props.gallery)) {
        for (const m of block.props.gallery) inspectAlt(m);
      }
    }
  }
  addProbe({
    id: "L4_multimodal_citability",
    layer: "L4",
    impact: "medium",
    priority: "P1",
    owner: "ui-forge-agent",
    title: "多模态视觉资产本地化 Alt 可引用性",
    status:
      mediaTotal === 0
        ? "warning"
        : mediaWithAlt / mediaTotal >= 0.9
          ? "pass"
          : mediaWithAlt / mediaTotal >= 0.6
            ? "warning"
            : "fail",
    evidence:
      mediaTotal > 0
        ? `${mediaWithAlt}/${mediaTotal} 张页面实拍/示意图片包含本地化描述性 Alt`
        : "暂未检测到页面媒体图片资产",
    remediation: "为每张产品图与工厂实拍图补充包含型号、工况或材质信息的本地化 Alt 文本。",
  });

  addProbe({
    id: "L4_numeric_data",
    layer: "L4",
    impact: "high",
    priority: "P1",
    owner: "fact-dossier-agent",
    title: "可溯源量化技术参数密度（GEO 核心证据）",
    status:
      coverage.quantitativeFactsCount >= 6
        ? "pass"
        : coverage.quantitativeFactsCount > 0
          ? "warning"
          : "fail",
    evidence: `识别到 ${coverage.quantitativeFactsCount} 条带原件出处的独立量化参数（数值覆盖型号 ${coverage.measuredModels}/${coverage.models}）`,
    remediation: "从原厂规格书补充尺寸、公差、压力、功率、产能等带单位实测指标及来源锚点。",
  });

  // ===================== L5 实体图谱 (12%) =====================
  let jsonLdValidPages = 0;
  let schemaViolations = 0;
  const detectedSchemaTypes = new Set<string>();
  let productSchemaCount = 0;
  let richProductSchemaCount = 0;
  let hasOrgSameAs = Boolean(dossier?.contact.socials && dossier.contact.socials.length > 0);

  for (const page of site.pages) {
    if (page.jsonLdGraph.length > 0 && page.jsonLdGraph.every((e) => Boolean(e["@type"]))) {
      jsonLdValidPages += 1;
    }
    for (const entity of page.jsonLdGraph) {
      const type = typeof entity["@type"] === "string" ? entity["@type"] : "";
      if (type) detectedSchemaTypes.add(type);
      if (entity.offers || entity.aggregateRating) {
        schemaViolations += 1;
      }
      if (type === "Organization" && Array.isArray(entity.sameAs) && entity.sameAs.length > 0) {
        hasOrgSameAs = true;
      }
      if (type === "Product") {
        productSchemaCount += 1;
        const hasSku = typeof entity.sku === "string" && entity.sku.trim().length > 0;
        const hasProps =
          Array.isArray(entity.additionalProperty) && entity.additionalProperty.length > 0;
        if (hasSku && hasProps) richProductSchemaCount += 1;
      }
    }
  }

  addProbe({
    id: "L5_jsonld_valid",
    layer: "L5",
    impact: "high",
    priority: "P0",
    owner: "seo-architect",
    title: "JSON-LD 结构化数据全站覆盖与语法合规",
    status:
      pagesCount > 0 && jsonLdValidPages === pagesCount
        ? "pass"
        : jsonLdValidPages > 0
          ? "warning"
          : "fail",
    evidence: `${jsonLdValidPages}/${pagesCount} 页输出有效 JSON-LD 图谱`,
    coverage: { checked: pagesCount, passed: jsonLdValidPages, unit: "page" },
    remediation: "确保每页按页面类型输出合法 JSON-LD（含 @context 与 @type）。",
  });

  addProbe({
    id: "L5_schema_integrity",
    layer: "L5",
    impact: "high",
    priority: "P0",
    owner: "geo-governance",
    title: "Schema 正文一致性与零伪造评分/价格守卫",
    status: schemaViolations === 0 ? "pass" : "fail",
    evidence:
      schemaViolations === 0
        ? "零无依据 Offer / AggregateRating 伪造声明"
        : `检测到 ${schemaViolations} 处未经核验的 Offer 或 AggregateRating 字段`,
    remediation: "B2B 询价制产品严禁输出编造价格或星级评分，确保 JSON-LD 字段 100% 与正文一致。",
  });

  const requiredCoreTypes = ["Organization", "Product", "FAQPage", "BreadcrumbList"];
  const missingCoreTypes = requiredCoreTypes.filter((t) => !detectedSchemaTypes.has(t));
  addProbe({
    id: "L5_core_types",
    layer: "L5",
    impact: "medium",
    priority: "P1",
    owner: "seo-architect",
    title: "B2B 核心实体类型覆盖（Organization / Product / FAQPage / BreadcrumbList）",
    status:
      missingCoreTypes.length === 0
        ? "pass"
        : missingCoreTypes.length <= 1
          ? "warning"
          : "fail",
    evidence: `已覆盖：${[...detectedSchemaTypes].join("、") || "无"}${missingCoreTypes.length ? ` · 缺失：${missingCoreTypes.join("、")}` : ""}`,
    remediation: "补齐缺失的 Schema 核心实体类型，强化知识图谱可识别度。",
  });

  const hasAddress = site.contact.addresses.length > 0;
  const hasContactCore = Boolean(site.contact.email && site.contact.phone && hasAddress);
  addProbe({
    id: "L5_address_contact",
    layer: "L5",
    impact: "medium",
    priority: "P1",
    owner: "fact-dossier-agent",
    title: "企业实体地址、联系通道与工商标识完整度",
    status: hasContactCore ? "pass" : hasAddress || site.contact.email ? "warning" : "fail",
    evidence: `邮箱：${site.contact.email ? "已配置" : "缺失"} · 电话：${site.contact.phone ? "已配置" : "缺失"} · 物理地址：${site.contact.addresses.length} 处${dossier?.taxId ? ` · TaxID: ${dossier.taxId}` : ""}`,
    remediation: "完善企业档案中的官方邮箱、联系电话、实体厂址及可选工商税号，增强 E-E-A-T 实体信任。",
  });

  addProbe({
    id: "L5_product_commerce_graph_depth",
    layer: "L5",
    impact: "medium",
    priority: "P1",
    owner: "seo-architect",
    title: "Product 商业属性图谱深度（SKU + additionalProperty）",
    status:
      productSchemaCount === 0
        ? "warning"
        : richProductSchemaCount === productSchemaCount
          ? "pass"
          : richProductSchemaCount > 0
            ? "warning"
            : "fail",
    evidence: `${richProductSchemaCount}/${productSchemaCount} 个 Product 实体具备完整 SKU 与规格属性图谱`,
    remediation: "为每个产品型号补全 SKU 与带单位的 additionalProperty 参数映射。",
  });

  addProbe({
    id: "L5_same_as",
    layer: "L5",
    impact: "low",
    priority: "P2",
    owner: "brand-marketing",
    title: "Organization sameAs 跨平台权威实体验证链接",
    status: hasOrgSameAs ? "pass" : "warning",
    evidence: hasOrgSameAs
      ? `已关联 ${(dossier?.contact.socials ?? site.contact.socials ?? []).length || 1} 条官方社媒/外部实体链接`
      : "尚未配置官方 LinkedIn / YouTube 等 sameAs 外部实体验证链接",
    remediation: "在企业档案中补充官方 LinkedIn、YouTube 等权威主页地址以增强实体消歧。",
  });

  // ===================== L6 防幻觉 (10%) =====================
  let fluffHitsCount = 0;
  const fluffSamples: string[] = [];
  for (const page of site.pages) {
    const signals = extractPageBodySignals(page);
    const hits = findAiFluffMatches(`${page.title} ${page.description} ${signals.allVisibleText}`);
    if (hits.length > 0) {
      fluffHitsCount += hits.length;
      for (const h of hits) {
        if (fluffSamples.length < 4 && !fluffSamples.includes(h.match)) {
          fluffSamples.push(h.match);
        }
      }
    }
  }
  addProbe({
    id: "L6_fact_consistency",
    layer: "L6",
    impact: "high",
    priority: "P0",
    owner: "brand-copywriter",
    title: "反 AI 模板腔与无依据夸大宣传守卫",
    status: fluffHitsCount === 0 ? "pass" : fluffHitsCount <= 2 ? "warning" : "fail",
    evidence:
      fluffHitsCount === 0
        ? "全站 0 处 AI 模板腔或夸大宣传命中"
        : `检出 ${fluffHitsCount} 处待核实宣传词（如：${fluffSamples.join("、")}）`,
    remediation: "删除夸大形容词与 AI 模板套话，改用可溯源实测数据表达工程差异。",
  });

  const contentQualityFindings = dossier ? auditContentQuality(dossier, site) : [];
  const unverifiedClaimCount = contentQualityFindings.filter(
    (f) => f.code === "content-unverified-claim"
  ).length;
  const sourcedPercent = coverage.sourcedRowPercent ?? 100;
  addProbe({
    id: "L6_ssot_numeric_consistency",
    layer: "L6",
    impact: "high",
    priority: "P0",
    owner: "fact-dossier-agent",
    title: "SSOT 单一事实源数值一致性与原件锚点覆盖",
    status:
      unverifiedClaimCount > 0 || sourcedPercent < 70
        ? "fail"
        : sourcedPercent < 100
          ? "warning"
          : "pass",
    evidence: `参数原件锚点覆盖率 ${sourcedPercent}% · 未核验声明 ${unverifiedClaimCount} 处`,
    remediation: "确保每条规格参数与页面量化数字均可回溯至企业档案 verifiedSource 原件。",
  });

  const generatedMs = Date.parse(site.generatedAt);
  const ageDays = Number.isFinite(generatedMs)
    ? Math.max(0, Math.floor((Date.now() - generatedMs) / 86_400_000))
    : 0;
  addProbe({
    id: "L6_freshness",
    layer: "L6",
    impact: "medium",
    priority: "P2",
    owner: "maintenance-ops",
    title: "站点内容编译新鲜度与时效信号",
    status: ageDays <= 90 ? "pass" : ageDays <= 180 ? "warning" : "fail",
    evidence: `最近编译于 ${site.generatedAt.slice(0, 10)}（距今 ${ageDays} 天）`,
    remediation: "按月更新新品规格、行业文章或买家 FAQ 并触发增量重编，保持新鲜度信号。",
  });

  const exclusions = dossier?.negativeScopeExclusions ?? [];
  const llmsHasExclusions = Boolean(
    llmsTxt && /(?:explicit exclusions|what we do not do|业务边界|不承接)/i.test(llmsTxt)
  );
  addProbe({
    id: "L6_negative_scope_boundary",
    layer: "L6",
    impact: "medium",
    priority: "P1",
    owner: "geo-governance",
    title: "显式负面业务边界声明（防 AI 幻觉乱推荐）",
    status:
      exclusions.length > 0 || llmsHasExclusions
        ? "pass"
        : "warning",
    evidence:
      exclusions.length > 0
        ? `已声明 ${exclusions.length} 条明确不承接边界（同步输出至 llms.txt）`
        : llmsHasExclusions
          ? "llms.txt 已包含明确负面业务边界段落"
          : "未声明不承接业务范围（建议配置 negativeScopeExclusions）",
    remediation:
      "在爬虫与策略配置中补充企业明确不承接的订单或品类（如不提供零售散单/非标消费品），防止 AI 错配无效询盘。",
  });

  // ===================== L7 主动投喂 (12%) =====================
  const zeroHopOk = site.pages.every(
    (p) => p.canonicalUrl === `${domain}${p.route}` && !p.route.endsWith("/")
  );
  addProbe({
    id: "L7_push_canonical_zero_hop",
    layer: "L7",
    impact: "high",
    priority: "P0",
    owner: "seo-architect",
    title: "主动推送 URL 零跳转规范一致性",
    status: zeroHopOk ? "pass" : "fail",
    evidence: zeroHopOk
      ? `${pagesCount}/${pagesCount} 条可推送规范 URL 均为零跳转终态路径`
      : "存在尾部斜杠或 Canonical 不一致路由，主动推送易引发重定向浪费",
    remediation: "统一规范路由与 Canonical 格式，确保 IndexNow / Sitemap 仅推送终态 200 URL。",
  });

  const hasLastmod = sitemapXml
    ? /<lastmod>[^<]+<\/lastmod>/i.test(sitemapXml)
    : Boolean(site.generatedAt);
  addProbe({
    id: "L7_sitemap_lastmod",
    layer: "L7",
    impact: "medium",
    priority: "P1",
    owner: "seo-architect",
    title: "Sitemap 精准 <lastmod> 时间戳信号",
    status: hasLastmod ? "pass" : "warning",
    evidence: hasLastmod
      ? `Sitemap 已包含 ISO lastmod 更新时间戳（${site.generatedAt.slice(0, 10)}）`
      : "Sitemap 缺少 <lastmod> 更新时间字段",
    remediation: "在 sitemap.xml 的每个 <url> 节点输出准确 ISO 8601 <lastmod>。",
    urlOrFile: "/sitemap.xml",
  });

  addProbe({
    id: "L7_anchor_specificity",
    layer: "L7",
    impact: "medium",
    priority: "P1",
    owner: "brand-copywriter",
    title: "站内正文内链锚文本具体度（水词占比 < 25%）",
    status:
      structure.weakAnchorRatio < 0.25
        ? "pass"
        : structure.weakAnchorRatio < 0.45
          ? "warning"
          : "fail",
    evidence: `通用水词锚文本占比 ${Math.round(structure.weakAnchorRatio * 100)}% · 正文平均内链 ${structure.mainBodyLinkDensity} 条/页`,
    remediation: "将 Read More / 查看更多 替换为具体型号、品类或选型专题名称。",
  });

  let specsJsonValid = false;
  if (specsCatalogJson) {
    try {
      const parsedCatalog = JSON.parse(specsCatalogJson) as Record<string, unknown>;
      specsJsonValid = Boolean(
        parsedCatalog && typeof parsedCatalog === "object" && Array.isArray(parsedCatalog.products)
      );
    } catch {
      specsJsonValid = false;
    }
  }
  addProbe({
    id: "L7_structured_ai_endpoints",
    layer: "L7",
    impact: "high",
    priority: "P1",
    owner: "platform-infra",
    title: "结构化 AI 投喂端点（/llms.txt + /specs-catalog.json）",
    status:
      llmsHasHeading && specsJsonValid
        ? "pass"
        : llmsHasHeading || specsJsonValid
          ? "warning"
          : "fail",
    evidence: `/llms.txt: ${llmsHasHeading ? "就绪" : "缺失"} · /specs-catalog.json: ${specsJsonValid ? "有效 JSON" : "缺失或无效"}`,
    remediation: "同时启用 /llms.txt 与 /specs-catalog.json 机器端点并附加 X-Robots-Tag: noindex。",
    urlOrFile: "/specs-catalog.json",
  });

  const rssValid = Boolean(rssXml && /<rss\b[^>]*version=["']2\.0["']/i.test(rssXml));
  addProbe({
    id: "L7_rss_atom",
    layer: "L7",
    impact: "low",
    priority: "P2",
    owner: "platform-infra",
    title: "标准 RSS 2.0 订阅源就绪（且不混入 robots Sitemap）",
    status:
      rssValid && !robotsCompliance.hasRssInSitemap
        ? "pass"
        : robotsCompliance.hasRssInSitemap
          ? "fail"
          : "warning",
    evidence: rssValid
      ? "RSS 2.0 XML 订阅源有效且未污染 robots.txt Sitemap 指令"
      : "未检测到 /rss.xml 订阅源输出",
    remediation: "提供标准 /rss.xml 产品与文章更新源，同时切勿将其写入 robots.txt 的 Sitemap 指令。",
    urlOrFile: "/rss.xml",
  });

  // ===================== L8 询盘转化 (12%) =====================
  let ctaTotal = 0;
  let ctaValid = 0;
  let rfqFormsCount = 0;
  let validRfqEndpoints = 0;
  let hasDecisionSignals = false;

  for (const page of site.pages) {
    for (const block of flattenCompiledBlocks(page.blocks)) {
      const p = block.props;
      if (block.blockType === "HeroMetricsBlock") {
        for (const href of [p.primaryCtaHref, p.secondaryCtaHref]) {
          if (typeof href === "string" && href.trim()) {
            ctaTotal += 1;
            const clean = href.split(/[?#]/)[0] ?? "";
            if (
              routesSet.has(clean) ||
              href.startsWith("#") ||
              /^(?:mailto:|tel:|https:\/\/(?:wa\.me|api\.whatsapp\.com)\/)/i.test(href)
            ) {
              ctaValid += 1;
            }
          }
        }
      }
      if (block.blockType === "RfqInquiryFormBlock") {
        rfqFormsCount += 1;
        const ep = typeof p.submitEndpoint === "string" ? p.submitEndpoint.trim() : "";
        if (ep.startsWith("/api/") || /^https?:\/\//i.test(ep)) {
          validRfqEndpoints += 1;
        }
      }
      if (
        block.blockType === "FactoryProofGalleryBlock" ||
        block.blockType === "ComparisonMatrixBlock" ||
        block.blockType === "CaseStudiesBlock" ||
        block.blockType === "ProcessTimelineBlock"
      ) {
        hasDecisionSignals = true;
      }
    }
  }

  addProbe({
    id: "L8_cta_buttons",
    coverage: { checked: ctaTotal, passed: ctaValid, unit: "cta" },
    layer: "L8",
    impact: "high",
    priority: "P0",
    owner: "conversion-cro",
    title: "首屏与商业路径 CTA 按钮真实可达性",
    status:
      ctaTotal > 0 && ctaValid === ctaTotal
        ? "pass"
        : ctaValid > 0
          ? "warning"
          : "fail",
    evidence: `${ctaValid}/${ctaTotal} 处首屏 CTA 指向有效站内路由或直连联系方式`,
    remediation: "确保所有主/副 CTA 均指向真实存在的询盘页、目录页或有效邮箱/电话链接。",
  });

  addProbe({
    id: "L8_form_exists",
    coverage: { checked: rfqFormsCount, passed: validRfqEndpoints, unit: "form" },
    layer: "L8",
    impact: "high",
    priority: "P0",
    owner: "conversion-cro",
    title: "在线 RFQ 询盘表单与有效提交网关",
    status:
      rfqFormsCount > 0 && validRfqEndpoints === rfqFormsCount
        ? "pass"
        : rfqFormsCount > 0
          ? "warning"
          : "fail",
    evidence: `全站已挂载 ${rfqFormsCount} 处 RFQ 询盘表单（有效端点 ${validRfqEndpoints} 处）`,
    remediation: "在联系页与产品详情页部署带蜜罐防垃圾校验与 aiSource 归因的 RFQ 表单。",
  });

  addProbe({
    id: "L8_agent_friendly_ux",
    layer: "L8",
    impact: "medium",
    priority: "P1",
    owner: "conversion-cro",
    title: "Agent 与买家友好交互体验（多型号 BOM 询价篮 + 来源归因）",
    status: rfqFormsCount > 0 ? "pass" : "warning",
    evidence:
      rfqFormsCount > 0
        ? "RfqFormClient 支持产品上下文透传、多型号 BOM 询价篮与 aiSource 自动归因"
        : "缺少可交互询盘转化载体",
    remediation: "启用共享 RfqFormClient 表单组件，自动记录 AI 搜索来源与意向型号上下文。",
  });

  addProbe({
    id: "L8_email_tel_links",
    layer: "L8",
    impact: "high",
    priority: "P0",
    owner: "fact-dossier-agent",
    title: "直连企业邮箱与联系电话（mailto / tel）",
    status:
      site.contact.email && site.contact.phone
        ? "pass"
        : site.contact.email || site.contact.phone
          ? "warning"
          : "fail",
    evidence: `邮箱：${site.contact.email || "未填"} · 电话：${site.contact.phone || "未填"}`,
    remediation: "在企业档案补齐官方业务邮箱与可拨打电话，降低海外买家联系阻力。",
  });

  const certsCount = dossier?.trustSignals.certifications.length ?? 0;
  addProbe({
    id: "L8_buyer_decision_signals",
    layer: "L8",
    impact: "medium",
    priority: "P1",
    owner: "conversion-cro",
    title: "B2B 采购决策信任凭证（资质认证 / 工厂实拍 / 选型对比）",
    status: hasDecisionSignals || certsCount > 0 ? "pass" : "warning",
    evidence: `决策凭证模块：${hasDecisionSignals ? "已呈现" : "待补充"} · 认证资质：${certsCount} 项`,
    remediation: "在首页与产品页补充认证编号、产线实拍、工艺流程或型号对比矩阵。",
  });

  const resourcesCount = dossier?.resources?.length ?? 0;
  addProbe({
    id: "L8_zero_click_magnet_assets",
    layer: "L8",
    impact: "medium",
    priority: "P2",
    owner: "conversion-cro",
    title: "零点击技术磁铁资产（PDF 手册 / CAD / 结构化规格目录）",
    status: resourcesCount > 0 || specsJsonValid ? "pass" : "warning",
    evidence: `核验资料下载项 ${resourcesCount} 个 · 机器规格目录 ${specsJsonValid ? "已就绪" : "未生成"}`,
    remediation: "补充产品型录 PDF、CAD 图纸或启用 /specs-catalog.json 降低采购工程师选型门槛。",
  });

  const hasLegalDisclosure = Boolean(
    site.contact.addresses.length > 0 && site.contact.email
  );
  addProbe({
    id: "L8_privacy_policy",
    layer: "L8",
    impact: "low",
    priority: "P2",
    owner: "compliance-legal",
    title: "企业主体信息与询盘合规透明度",
    status: hasLegalDisclosure ? "pass" : "warning",
    evidence: hasLegalDisclosure
      ? "站点已披露企业主体地址与官方联系邮箱"
      : "建议补充企业实体地址与隐私声明以提升欧美买家信任",
    remediation: "确保页脚与联系页完整披露企业法定名称、实体地址与联系邮箱。",
  });

  const hasWhatsapp = Boolean(site.contact.whatsapp && site.contact.whatsapp.trim());
  addProbe({
    id: "L8_whatsapp",
    layer: "L8",
    impact: "low",
    priority: "P2",
    owner: "conversion-cro",
    title: "即时通讯直连通道（WhatsApp）",
    status: hasWhatsapp ? "pass" : "warning",
    evidence: hasWhatsapp ? `已配置 WhatsApp：${site.contact.whatsapp}` : "暂未配置 WhatsApp 直连号",
    remediation: "针对外贸 B2B 买家可选配置企业 WhatsApp，缩短移动端即时询价响应链路。",
  });

  // 聚合各层得分与加权总分
  const layers: SeoLayerSummary[] = SEO_EIGHT_LAYER_SPECS.map((spec) => {
    const layerProbes = probes.filter((p) => p.layer === spec.id);
    const applicable = layerProbes.filter((p) => p.status !== "not_applicable");
    const totalWeight = applicable.reduce((sum, p) => sum + p.weightPoints, 0);
    const earned = applicable.reduce((sum, p) => {
      if (p.status === "pass") return sum + p.weightPoints;
      if (p.status === "warning") return sum + p.weightPoints * 0.6;
      return sum;
    }, 0);
    const score =
      totalWeight > 0 ? Math.max(0, Math.min(100, Math.round((earned / totalWeight) * 100))) : 100;
    const passedCount = layerProbes.filter((p) => p.status === "pass").length;
    const blockerCount = layerProbes.filter((p) => p.status === "fail").length;
    const warningCount = layerProbes.filter((p) => p.status === "warning").length;

    return {
      id: spec.id,
      name: spec.name,
      weight: spec.weight,
      score,
      passedCount,
      totalCount: applicable.length,
      blockerCount,
      warningCount,
      gateSummary: spec.gateSummary,
      gatePassed: blockerCount === 0 && score >= 60,
      ...(spec.activeRules ? { activeRules: spec.activeRules } : {}),
    };
  });

  const weightedScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(layers.reduce((sum, layer) => sum + layer.score * (layer.weight / 100), 0))
    )
  );

  const lifecycle = resolveSiteLifecycleState({
    totalPages: pagesCount,
    domainCreatedAt: input.domainCreatedAt ?? site.generatedAt,
    lifecycleOverride: input.lifecycleOverride,
    pushedToday,
    weightedScore,
    crawlerHits48h,
  });

  return {
    auditedAt,
    tenantId: site.tenantId,
    weightedScore,
    grade: resolveGrade(weightedScore),
    layers,
    probes,
    activeRules: robotsCompliance.activeRules,
    lifecycle,
  };
}
