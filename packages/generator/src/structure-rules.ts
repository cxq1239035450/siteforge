import {
  deriveCanonicalBlockKey,
  type CompiledBlock,
  type CompiledTenantSite,
  type SiteStructure,
} from "@siteforge/contracts";

/** 首屏、核验参数和询盘是页面的必备内容，不能通过显隐配置移除。 */
export const REQUIRED_BLOCK_TYPES = new Set([
  "HeroMetricsBlock", "ProductSpecTableBlock", "RfqInquiryFormBlock",
]);

/** 递归展开页面区块及其双层容器槽位中的所有子区块，供结构规则与显隐校验统一遍历。 */
export function flattenPageBlocks(blocks: CompiledBlock[]): CompiledBlock[] {
  const out: CompiledBlock[] = [];
  for (const block of blocks) {
    out.push(block);
    if (block.slots) {
      for (const children of Object.values(block.slots)) {
        for (const child of children) out.push(child);
      }
    }
  }
  return out;
}

/** 只允许重排已有区块，包括编译器按资料附加或通过 customBlocks 插入的受控区块。 */
export function structureEditIssue(
  structure: SiteStructure,
  outline: CompiledTenantSite,
  edits: { pageLayouts?: Pick<SiteStructure["pageLayouts"][number], "pageType" | "sections">[]; hiddenBlocks?: string[] },
): string | undefined {
  const ids = new Map<string, string>();
  for (const page of outline.pages) {
    for (const block of page.blocks) {
      const parentCanonical =
        block.canonicalKey ?? deriveCanonicalBlockKey(block.blockId, page.locale);
      ids.set(block.blockId, block.blockType);
      if (parentCanonical) ids.set(parentCanonical, block.blockType);
      if (block.slots) {
        for (const [slotName, children] of Object.entries(block.slots)) {
          for (const child of children) {
            const childCanonical =
              child.canonicalKey ?? deriveCanonicalBlockKey(child.blockId, page.locale);
            ids.set(child.blockId, child.blockType);
            if (childCanonical) ids.set(childCanonical, child.blockType);
            ids.set(`${block.blockId}/slots.${slotName}/${child.blockId}`, child.blockType);
            if (parentCanonical && childCanonical) {
              ids.set(`${parentCanonical}/slots.${slotName}/${childCanonical}`, child.blockType);
            }
          }
        }
      }
    }
  }
  const types = new Set(ids.values());
  for (const key of edits.hiddenBlocks ?? []) {
    const colonIdx = key.indexOf(":");
    const stripped = colonIdx > 0 ? key.slice(colonIdx + 1) : key;
    const type = ids.get(key) ?? stripped;
    if (REQUIRED_BLOCK_TYPES.has(type)) return "首屏、规格表和询盘区块不可隐藏";
    if (!types.has(type) && !structure.hiddenBlocks?.includes(key)) return "不能隐藏未知区块";
  }
  const seen = new Set<string>();
  for (const { pageType, sections } of edits.pageLayouts ?? []) {
    const layout = structure.pageLayouts.find(l => l.pageType === pageType);
    if (!layout || seen.has(pageType)) return "页面类型不存在或重复";
    seen.add(pageType);
    const allowed = new Set(layout.sections);
    for (const page of outline.pages) {
      if (page.pageType === pageType) for (const block of flattenPageBlocks(page.blocks)) allowed.add(block.blockType);
    }
    if (new Set(sections).size !== sections.length || sections.some(type => !allowed.has(type))) {
      return "页面包含重复或不属于该页面的区块";
    }
    if ((pageType === "home" || layout.sections[0] === "HeroMetricsBlock") && sections[0] !== "HeroMetricsBlock") {
      return "首屏必须排在第一位";
    }
    if (layout.sections.some(type => !sections.includes(type))) return "排序不能删除原有区块，请通过显隐设置调整非核心区块";
  }
}

/** 复查实际页面，防止骨架过滤或隐藏操作令核心区块消失；整站硬规则只拦截本次编辑新增的问题。 */
export function compiledStructureIssue(before: CompiledTenantSite, after: CompiledTenantSite): string | undefined {
  const previous = new Map(before.pages.map(page => [page.route, page]));
  for (const page of after.pages) {
    const original = previous.get(page.route);
    if (!page.blocks.length) return "不能隐藏页面全部区块";
    if ((page.pageType === "home" || original?.blocks[0]?.blockType === "HeroMetricsBlock") &&
        page.blocks[0].blockType !== "HeroMetricsBlock") return "首屏必须排在第一位";
    const visible = new Set(flattenPageBlocks(page.blocks).map(block => block.blockId));
    if (original && flattenPageBlocks(original.blocks).some(block => REQUIRED_BLOCK_TYPES.has(block.blockType) && !visible.has(block.blockId))) {
      return "不能移除首屏、规格表或询盘区块";
    }
  }
  for (const links of Object.values(after.navigation)) {
    const labels = links.map(link => link.label.trim().toLowerCase());
    if (new Set(labels).size !== labels.length) return "导航中存在同名入口";
  }
  const existing = new Set(siteStructureIssues(before).map(issue => issue.message));
  return siteStructureIssues(after).find(issue => !existing.has(issue.message))?.message;
}

export interface StructureIssue {
  code: "empty-page" | "hero-order" | "rfq-missing" | "spec-missing" | "nav-duplicate" | "nav-broken" | "topic-empty";
  message: string;
  page?: string;
}

/** 首屏与询盘之外的区块才算专题内容，只剩这两块的专题页视为空页。 */
const FRAME_BLOCK_TYPES = new Set(["HeroMetricsBlock", "RfqInquiryFormBlock"]);

/** 整站结构硬规则：编译结果本身必须满足，建站流程与设计台共用同一套判断。 */
export function siteStructureIssues(site: CompiledTenantSite): StructureIssue[] {
  const issues: StructureIssue[] = [];
  const routes = new Set(site.pages.map(page => page.route));
  for (const page of site.pages) {
    const at = { page: page.route };
    if (!page.blocks.length) {
      issues.push({ code: "empty-page", message: page.route + " 没有任何区块", ...at });
      continue;
    }
    const allBlocks = flattenPageBlocks(page.blocks);
    const types = allBlocks.map(block => block.blockType);
    if (types.includes("HeroMetricsBlock") && page.blocks[0].blockType !== "HeroMetricsBlock") {
      issues.push({ code: "hero-order", message: page.route + " 首屏未排在第一位", ...at });
    }
    if (!types.includes("RfqInquiryFormBlock")) {
      issues.push({ code: "rfq-missing", message: page.route + " 缺少询盘区", ...at });
    }
    if (page.pageType === "product-detail" && !types.includes("ProductSpecTableBlock")) {
      issues.push({ code: "spec-missing", message: page.route + " 缺少规格表", ...at });
    }
    if (page.pageType === "industry-feature" && types.every(type => FRAME_BLOCK_TYPES.has(type))) {
      issues.push({ code: "topic-empty", message: page.route + " 专题页没有实际内容", ...at });
    }
  }
  for (const [locale, links] of Object.entries(site.navigation)) {
    const seen = new Set<string>();
    for (const link of links) {
      const label = link.label.trim().toLowerCase();
      if (seen.has(label)) issues.push({ code: "nav-duplicate", message: locale + " 导航中存在同名入口：" + link.label });
      seen.add(label);
      const target = link.href.split(/[?#]/)[0];
      if (target.startsWith("/") && !routes.has(target)) {
        issues.push({ code: "nav-broken", message: locale + " 导航指向不存在的页面：" + link.href });
      }
    }
  }
  return issues;
}
