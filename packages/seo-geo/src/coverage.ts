import type { CompiledBlockLeaf, CompiledTenantSite, EnterpriseDossier } from "@siteforge/contracts";

type Row = Record<string, unknown>;
type Entry = { locale: string; route: string; sku: string; rows: Row[]; specs: Row[]; faq: Row[] };

/** 支持任意层级嵌套槽位的编译区块节点类型。 */
export type SlottedBlock = CompiledBlockLeaf & {
  slots?: Record<string, ReadonlyArray<SlottedBlock>>;
};

/** 递归展开容器区块的嵌套槽位，避免分栏或 Bento 网格内的规格表与问答区块漏检。 */
export function flattenCompiledBlocks(blocks: ReadonlyArray<SlottedBlock>): SlottedBlock[] {
  const flattened: SlottedBlock[] = [];
  const visit = (list: ReadonlyArray<SlottedBlock>) => {
    for (const block of list) {
      flattened.push(block);
      if (!block.slots) continue;
      for (const children of Object.values(block.slots)) {
        if (Array.isArray(children) && children.length > 0) {
          visit(children);
        }
      }
    }
  };
  visit(blocks);
  return flattened;
}

/** 过滤空行及非标量值，避免把对象字符串化后当作正文或来源。 */
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

/** 保留清单内可检查的对象行。 */
function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((row): row is Row => !!row && typeof row === "object") : [];
}

/** 仅统计标明来源的数值规格，防止型号、空值与企业产量代替单品参数。 */
export function isSourcedMeasurement(row: Row, sku?: string) {
  const value = text(row.value);
  return hasSource(row) && value.toLowerCase() !== sku?.toLowerCase()
    && /^[~≈≥≤><±+\-−ΦφØø∅⌀\s]*\d/u.test(value);
}

/** 仅确认存在来源标记，文件及图款对应关系由独立交付复核检查。 */
function hasSource(row: Row) {
  return typeof row.verifiedSource === "string" && !/^(?:|n\/?a|unknown|pending|tbd|待核验|待补充|未知|-+)$/i.test(row.verifiedSource.trim());
}

/** 同语种内忽略标点、空白及大小写。 */
function normalized(value: unknown) {
  return text(value).normalize("NFKC").toLowerCase().replace(/[\s\p{P}]+/gu, "");
}

/** 同页重复的问题、答案和引流占位语不计，跨页仅替换款号的回答不增加内容多样性。 */
function validAnswers(entry: Entry) {
  const questions = new Set<string>();
  const answers = new Set<string>();
  const sku = normalized(entry.sku);
  for (const row of entry.faq) {
    const question = normalized(row.question);
    const answer = normalized(row.answer);
    if (!question || question === answer || questions.has(question)
        || /^(请联系|联系我们|提交询盘|contactus|pleasecontactus|viaouronline|anchoredtoverified)/i.test(answer)) continue;
    const body = sku.length >= 3 ? answer.replaceAll(sku, "") : answer;
    if (body.length < (entry.locale.startsWith("zh") ? 5 : 12) && !/\d/.test(body)) continue;
    if (!body || answers.has(body)) continue;
    questions.add(question);
    answers.add(body);
  }
  return answers;
}

/** 按适用详情页归一化，各语言分别计分，避免随目录增长累计扣分。 */
function summarize(entries: Entry[]) {
  let tables = 0, faqSlots = 0, completeFaqPages = 0, models = 0, measuredModels = 0, sourcedShare = 0;
  const answers = new Map<string, Set<string>>();
  const numericFacts = new Set<string>();
  const pages = new Map<string, { faq: number; numbered: boolean; measured: boolean; hasTable: boolean; missingSource: number }>();
  for (const entry of entries) {
    const { locale, route, sku } = entry;
    const usable = entry.rows.filter(row => text(row.value) && text(row.label));
    const sourced = usable.filter(hasSource);
    if (usable.length) {
      tables++;
      sourcedShare += sourced.length / entry.rows.length;
    }
    const metrics = entry.specs.filter(row => text(row.label) && isSourcedMeasurement(row, sku));
    for (const row of metrics) {
      numericFacts.add(JSON.stringify([route.split("/").at(-1), row.key, row.value, row.unit]));
    }
    if (sku) {
      models++;
      if (metrics.length) measuredModels++;
    }
    const local = validAnswers(entry);
    faqSlots += Math.min(2, local.size);
    if (local.size >= 2) completeFaqPages++;
    const unique = answers.get(locale) ?? new Set<string>();
    for (const a of [...local].slice(0, 2)) unique.add(a);
    answers.set(locale, unique);
    pages.set(route, { faq: local.size, numbered: !!sku, measured: !!metrics.length, hasTable: !!usable.length,
      missingSource: entry.rows.length - sourced.length });
  }
  const distinctSlots = [...answers.values()].reduce((n, unique) => n + unique.size, 0);
  const count = entries.length;
  // 可提取性按可读表格、有效问答覆盖、问答多样性分配 45/40/15。证据按逐页来源覆盖和逐款数值覆盖分配 60/40。
  const structure = count ? Math.round((45 * tables + 20 * faqSlots + 7.5 * distinctSlots) / count) : undefined;
  const facts = count ? Math.round(models ? 60 * sourcedShare / count + 40 * measuredModels / models
    : 100 * sourcedShare / count) : undefined;
  return {
    pages, structure, facts, productPages: count, tables, faqSlots, completeFaqPages, distinctSlots,
    models, measuredModels, quantitativeFactsCount: numericFacts.size,
    sourcedRowPercent: count ? Math.round(100 * sourcedShare / count) : undefined,
  };
}

/** 只度量编译清单所载详情页内容，不声称已核验 PDF 或实测渲染。 */
export function measureCatalogCoverage(site: CompiledTenantSite) {
  return summarize(site.pages.filter(page => page.pageType === "product-detail").map(page => {
    const blocks = flattenCompiledBlocks(page.blocks);
    const tables = blocks.filter(b => b.blockType === "ProductSpecTableBlock");
    const specs = tables.flatMap(b => rows(b.props.specs));
    const sku = text(tables[0]?.props.sku) || text(page.jsonLdGraph.find(item => item["@type"] === "Product")?.sku);
    return { route: page.route, locale: page.locale, sku, specs,
      rows: [...specs, ...tables.flatMap(b => rows(b.props.attributes))],
      faq: blocks.filter(b => b.blockType === "BuyerFaqAccordionBlock").flatMap(b => rows(b.props.items)) };
  }));
}

/** 档案预审与清单复用覆盖率逻辑，缺少对应语言的内容不以其他语言回填。 */
export function measureDossierCoverage(dossier: EnterpriseDossier) {
  return summarize(dossier.products.flatMap(product => dossier.locales.map(locale => {
    const specs = product.specs.map(row => ({ ...row, label: row.label[locale] }));
    return {
      locale, route: "/" + locale + "/products/" + product.slug, sku: product.sku ?? "", specs,
      rows: [...specs, ...(product.attributes ?? []).map(row => ({ ...row, label: row.label[locale], value: row.value[locale] }))],
      faq: product.faqs.map(row => ({ question: row.question[locale], answer: row.answer[locale] })),
    };
  })));
}
