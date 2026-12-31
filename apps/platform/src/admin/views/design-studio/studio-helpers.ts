/**
 * @file 可视化设计台核心辅助工具：对比度估算、三层选区构造、postMessage 热补丁组装与真实 DOM 截图捕获。
 */
import {
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  type BlockContentOverride,
  type BlockPresentation,
  type ChromeOverrides,
  type CustomBlockPlacement,
  type DesignStudioBlockItem,
  type DesignStudioBlockSubitem,
  type DesignStudioPageSummary,
  type DesignStudioTokensPatch,
  type DesignTokens,
  type PageType,
  type StudioTargetDescriptor,
  type ThemeOverrides,
} from "@siteforge/contracts";
import { resolveShellLayouts, resolveStorefrontTheme } from "@siteforge/storefront-ui/theme";
import type {
  PreviewHotPatchPayload,
  PreviewHotPatchPresentation,
  PreviewHotPatchSpacing,
  PreviewHotPatchTextOverride,
} from "../../../components/PreviewHotPatchBridge";
import { requestAdmin } from "../../api";
import { mergeLibraryWithCatalog } from "../modular/ModularBlockCatalog";
import {
  BLOCK_LOCALIZED_FIELDS,
  BLOCK_TYPE_LABELS,
  CHROME_OUTLINE_ITEMS,
  NULLABLE_OPTIONAL_TOKEN_KEYS,
  PAGE_TYPE_LABELS,
  type ExtendedDesignStudioState,
  type NullableOptionalTokenKey,
} from "./studio-constants";
import { resolveMergedBlockOverride } from "./override-helpers";

export {
  applyBlockOverrideDelta,
  isValidInternalHref,
  resolveMergedBlockOverride,
  sanitizeBlockOverridesForSave,
  sanitizeChromeOverridesForSave,
} from "./override-helpers";

/** 提取预设卡片短标题，避免在窄栏中折行过长。 */
export function presetShortTitle(label: string): string {
  const cut = label.split(/[（(]/)[0]?.trim();
  return cut || label;
}

/** 计算十六进制颜色的 WCAG 2.1 相对亮度。 */
function relativeLuminance(hex: string): number | null {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return null;
  const ch = (i: number) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
}

/** 在客户端实时估算任意两种颜色间的 WCAG 对比度，保存前仍由服务端强制复核。 */
export function estimateContrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  if (lumA === null || lumB === null) return 1;
  const hi = Math.max(lumA, lumB);
  const lo = Math.min(lumA, lumB);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

/** 将服务端 ISO 时间戳安全格式化为本地可读时间，非法或空值时返回占位符。 */
export function formatDateTimeSafe(iso: string | undefined | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= 0) return "—";
  return parsed.toLocaleString();
}

/** 构造提交给服务端的全局令牌增量补丁，将被显式重置的可选令牌编码为 null 以便服务端删除键。 */
export function buildDesignTokensPatch(
  nextTokens: DesignTokens,
  baselineTokens: DesignTokens,
  clearedOptional: Partial<Record<NullableOptionalTokenKey, true>>
): DesignStudioTokensPatch {
  const patch: DesignStudioTokensPatch = {};
  const keys = Object.keys(nextTokens) as Array<keyof DesignTokens>;
  for (const key of keys) {
    if (key === "themeOverrides") continue;
    const nextVal = nextTokens[key];
    const baseVal = baselineTokens[key];
    if (nextVal !== undefined && nextVal !== baseVal) {
      (patch as Record<string, unknown>)[key] = nextVal;
    }
  }
  for (const optKey of NULLABLE_OPTIONAL_TOKEN_KEYS) {
    const nextVal = nextTokens[optKey];
    const baseVal = baselineTokens[optKey];
    if (nextVal === undefined && (clearedOptional[optKey] || baseVal !== undefined)) {
      patch[optKey] = null;
    }
  }
  return patch;
}

/** 计算区块在 DOM 选区协议中的完整目标 ID（嵌套槽位包含 parent/slots.slot/ 前缀）。 */
export function resolveBlockTargetId(block: DesignStudioBlockItem): string {
  if (block.parent_block_id && block.slot_name) {
    return `${block.parent_block_id}/slots.${block.slot_name}/${block.block_id}`;
  }
  return block.block_id;
}

/** 计算区块在跨语种覆写中的完整无碰撞键（嵌套槽位包含 parentCanonical/slots.slot/ 前缀）。 */
export function resolveBlockCanonicalKey(
  block: DesignStudioBlockItem,
  locale: string,
  parentBlock?: DesignStudioBlockItem
): string {
  const own = block.canonical_key?.trim() || deriveCanonicalBlockKey(block.block_id, locale);
  if (block.parent_block_id && block.slot_name) {
    const parentCanonical =
      parentBlock?.canonical_key?.trim() ||
      deriveCanonicalBlockKey(block.parent_block_id, locale);
    return `${parentCanonical}/slots.${block.slot_name}/${own}`;
  }
  return own;
}

/** 判断指定区块在当前页面草稿中是否处于隐藏状态。 */
export function isBlockHiddenForPage(
  block: DesignStudioBlockItem,
  pageType: PageType | undefined,
  hiddenList: readonly string[],
  blockTargetId: string,
  canonical: string
): boolean {
  if (block.locked) return false;
  const scopedTypeKey = pageType ? `${pageType}:${block.block_type}` : "";
  return (
    hiddenList.includes(block.block_id) ||
    hiddenList.includes(blockTargetId) ||
    hiddenList.includes(canonical) ||
    (block.canonical_key ? hiddenList.includes(block.canonical_key) : false) ||
    (scopedTypeKey ? hiddenList.includes(scopedTypeKey) : false) ||
    hiddenList.includes(block.block_type)
  );
}

/** 按优先级合并区块生效表现。 */
export function resolveBlockPresentationForPage(
  block: DesignStudioBlockItem,
  pageType: PageType | undefined,
  variantsMap: Record<string, BlockPresentation>,
  blockTargetId: string,
  canonical: string
): BlockPresentation {
  const scopedTypeKey = pageType ? `${pageType}:${block.block_type}` : "";
  return {
    ...block.presentation,
    ...(variantsMap[block.block_type] ?? {}),
    ...(scopedTypeKey ? variantsMap[scopedTypeKey] ?? {} : {}),
    ...(block.canonical_key ? variantsMap[block.canonical_key] ?? {} : {}),
    ...(variantsMap[block.block_id] ?? {}),
    ...(canonical ? variantsMap[canonical] ?? {} : {}),
    ...(blockTargetId ? variantsMap[blockTargetId] ?? {} : {}),
  };
}

/** 构造区块的标准选区描述符。 */
export function buildBlockDescriptor(
  block: DesignStudioBlockItem,
  pageRoute: string,
  locale: string,
  parentBlock?: DesignStudioBlockItem
): StudioTargetDescriptor {
  const targetId = resolveBlockTargetId(block);
  const canonicalKey = resolveBlockCanonicalKey(block, locale, parentBlock);
  return {
    kind: "block",
    target_id: targetId,
    canonical_key: canonicalKey,
    target_type: block.block_type,
    label: BLOCK_TYPE_LABELS[block.block_type] ?? block.block_type,
    page_route: pageRoute,
    locale,
    ...(block.parent_block_id ? { parent_target_id: block.parent_block_id } : {}),
    ...(block.slot_name ? { slot_name: block.slot_name } : {}),
  };
}

/** 构造区块内部子单元的标准选区描述符。 */
export function buildSubitemDescriptor(
  block: DesignStudioBlockItem,
  subitem: DesignStudioBlockSubitem,
  pageRoute: string,
  locale: string
): StudioTargetDescriptor {
  return {
    kind: "subitem",
    target_id: subitem.subitem_id,
    canonical_key: subitem.canonical_key,
    target_type: subitem.subitem_type,
    label: subitem.label,
    page_route: pageRoute,
    locale,
    parent_target_id: block.block_id,
    ...(subitem.slide_id ? { slide_id: subitem.slide_id } : {}),
    ...(subitem.slide_key
      ? { slide_key: subitem.slide_key }
      : subitem.slide_id
        ? { slide_key: deriveCanonicalSlideKey(subitem.slide_id, locale) }
        : {}),
  };
}

/** 构造壳体区域的标准选区描述符。 */
export function buildChromeDescriptor(
  chromeId: string,
  pageRoute: string,
  locale: string
): StudioTargetDescriptor {
  const found = CHROME_OUTLINE_ITEMS.find((item) => item.target_id === chromeId);
  return {
    kind: "chrome",
    target_id: found?.target_id ?? chromeId,
    canonical_key: found?.target_id ?? chromeId,
    target_type: found?.target_type ?? chromeId.replace(/^chrome:/, ""),
    label: found?.label ?? chromeId,
    page_route: pageRoute,
    locale,
    ...(found?.parent_target_id ? { parent_target_id: found.parent_target_id } : {}),
  };
}

/** 将设计台本地草稿编译为 `<50ms` `PreviewHotPatchBridge` 可直接应用的增量 postMessage 补丁载荷。 */
export function buildPreviewHotPatchFromDraft(params: {
  tokens: DesignTokens;
  overrides: ThemeOverrides;
  blocks: DesignStudioBlockItem[];
  blockVariants: Record<string, BlockPresentation>;
  blockOverrides: Record<string, BlockContentOverride>;
  hiddenBlocks: string[];
  locale: string;
  pageType?: PageType;
}): PreviewHotPatchPayload {
  const {
    tokens,
    overrides,
    blocks,
    blockVariants,
    blockOverrides,
    hiddenBlocks,
    locale,
    pageType,
  } = params;

  const blockById = new Map(blocks.map((b) => [b.block_id, b]));
  const items = blocks.map((block) => {
    const parent = block.parent_block_id ? blockById.get(block.parent_block_id) : undefined;
    const targetId = resolveBlockTargetId(block);
    const canonical = resolveBlockCanonicalKey(block, locale, parent);
    const presentation = resolveBlockPresentationForPage(
      block,
      pageType,
      blockVariants,
      targetId,
      canonical
    );
    return {
      block,
      blockType: block.block_type,
      targetId,
      canonical,
      presentation:
        block.block_type === "HeroMetricsBlock" && !presentation.variant
          ? { ...presentation, variant: tokens.heroVariant }
          : presentation,
    };
  });

  const theme = resolveStorefrontTheme({ ...tokens, themeOverrides: overrides }, items);
  const { headerLayout, footerLayout } = resolveShellLayouts(
    tokens as unknown as Record<string, unknown>
  );

  const cssTokens: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(theme.style)) {
    if (k.startsWith("--sf-") && typeof v === "string") cssTokens[k] = v;
  }

  const rootAttributes: Record<string, string | null> = {
    ...theme.dataAttributes,
    "data-header-layout": headerLayout,
    "data-footer-layout": footerLayout,
    "data-layout": tokens.storefrontLayout ?? null,
  };

  const blockVisibility: Record<string, boolean> = {};
  const blockSpacing: Record<string, PreviewHotPatchSpacing> = {};
  const blockPresentations: Record<string, PreviewHotPatchPresentation> = {};
  const textOverrides: PreviewHotPatchTextOverride[] = [];
  const blockOrder: string[] = [];

  for (const { block, targetId, canonical, presentation } of items) {
    const hidden = isBlockHiddenForPage(block, pageType, hiddenBlocks, targetId, canonical);
    blockVisibility[targetId] = !hidden;
    blockPresentations[targetId] = {
      variant: presentation.variant,
      tone: presentation.tone,
      columns: presentation.columns,
      mediaRatio: presentation.mediaRatio,
    };

    const merged = resolveMergedBlockOverride(blockOverrides, targetId, canonical, block.block_id);
    const localStyle = merged.localStyle ?? block.local_style;
    if (localStyle) {
      blockSpacing[targetId] = {
        paddingScale: localStyle.paddingScale,
        maxWidth: localStyle.maxWidth,
        align: localStyle.align,
        overlayOpacity: localStyle.overlayOpacity,
      };
    }

    for (const field of BLOCK_LOCALIZED_FIELDS) {
      const map = merged[field];
      const text = map?.[locale]?.trim() || map?.en?.trim() || null;
      if (map !== undefined) textOverrides.push({ targetId, field, text });
    }

    if (!block.parent_block_id && (block.depth ?? 0) === 0) {
      blockOrder.push(block.block_id);
    }
  }

  return {
    cssTokens,
    rootAttributes,
    blockVisibility,
    blockSpacing,
    blockPresentations,
    textOverrides,
    blockOrder,
  };
}

/** 服务端 Playwright 不可用时的客户端兜底截屏。 */
function fallbackCaptureClientTargetWebp(
  frame: HTMLIFrameElement | null,
  targetId: string
): string | undefined {
  try {
    const doc = frame?.contentDocument;
    if (!doc) return undefined;
    const el =
      doc.querySelector<HTMLElement>(`[data-sf-target="${CSS.escape(targetId)}"]`) ??
      doc.querySelector<HTMLElement>(`[data-sf-block-id="${CSS.escape(targetId)}"]`);
    if (!el) return undefined;

    const img = el.querySelector<HTMLImageElement>("img");
    if (!img || !img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
      return undefined;
    }
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/webp", 0.78);
    if (!dataUrl.startsWith("data:image/webp;base64,") || dataUrl.length > 520_000) {
      return undefined;
    }
    return dataUrl;
  } catch {
    return undefined;
  }
}

/** 优先调用服务端 Playwright 真实 DOM 区块截图接口，浏览器不可用时优雅降级至客户端兜底。 */
export async function captureTargetScreenshotWebp(params: {
  slug: string;
  targetId: string;
  route?: string;
  viewport: "desktop" | "tablet" | "mobile";
  frame: HTMLIFrameElement | null;
}): Promise<string | undefined> {
  try {
    const res = await requestAdmin<{
      ok: boolean;
      data_url?: string;
      fallback_required?: boolean;
    }>(`/api/admin/sites/${encodeURIComponent(params.slug)}/design-studio`, {
      method: "POST",
      body: JSON.stringify({
        action: "capture-block-screenshot",
        block_id: params.targetId,
        ...(params.route ? { route: params.route } : {}),
        viewport: params.viewport,
      }),
    });
    if (res.ok && res.data_url?.startsWith("data:image/webp;base64,")) {
      return res.data_url;
    }
  } catch {
    // 服务端截图失败时静默降级至客户端兜底
  }
  return fallbackCaptureClientTargetWebp(params.frame, params.targetId);
}

/** 沿父级节点链向上回溯并生成选区面包屑路径（最多 6 层防循环）。 */
export function resolveTargetAncestors(
  target: StudioTargetDescriptor,
  activePage: DesignStudioPageSummary | null,
  blockById: Map<string, DesignStudioBlockItem>
): StudioTargetDescriptor[] {
  if (!activePage) return [target];
  const chain: StudioTargetDescriptor[] = [target];
  let parentId = target.parent_target_id;
  let guard = 0;
  while (parentId && guard < 6) {
    guard += 1;
    if (parentId.startsWith("chrome:")) {
      const parentDesc = buildChromeDescriptor(parentId, activePage.route, activePage.locale);
      chain.unshift(parentDesc);
      parentId = parentDesc.parent_target_id;
      continue;
    }
    const parentBlock = blockById.get(parentId);
    if (!parentBlock) break;
    const grandParent = parentBlock.parent_block_id
      ? blockById.get(parentBlock.parent_block_id)
      : undefined;
    chain.unshift(
      buildBlockDescriptor(parentBlock, activePage.route, activePage.locale, grandParent)
    );
    parentId = parentBlock.parent_block_id;
  }
  return chain;
}

/** 构造当前语种下可供切换的页面路由下拉选项。 */
export function deriveLocaleRouteOptions(
  studio: ExtendedDesignStudioState | null,
  activeLocale: string,
  pagesInLocale: DesignStudioPageSummary[]
): Array<{ value: string; label: string; pageType: PageType }> {
  const routes = (studio?.available_routes ?? []).filter((r) => r.locale === activeLocale);
  if (routes.length > 0) {
    return routes.map((r) => ({
      value: r.route,
      label: r.label || `${PAGE_TYPE_LABELS[r.page_type as PageType] ?? r.page_type} · ${r.route}`,
      pageType: r.page_type as PageType,
    }));
  }
  return pagesInLocale.map((p) => ({
    value: p.route,
    label: `${PAGE_TYPE_LABELS[p.page_type] ?? p.page_type} · ${p.route}`,
    pageType: p.page_type,
  }));
}

/** 合并服务端区块库与本地积木目录并按当前页面类型过滤不可自定义插入的专页模块。 */
export function deriveMergedLibraryItems(
  studio: ExtendedDesignStudioState | null,
  topLevelBlocks: DesignStudioBlockItem[],
  activePage: DesignStudioPageSummary | null
) {
  const raw = mergeLibraryWithCatalog(
    studio?.library_blocks ?? studio?.available_library_blocks,
    topLevelBlocks.map((b) => b.block_type)
  );
  const baselineLayout = activePage
    ? studio?.page_layouts.find((l) => l.pageType === activePage.page_type)
    : undefined;
  return raw.map((item) => {
    if (item.canInsertCustom !== false) return item;
    if (baselineLayout?.sections.includes(item.blockType)) return item;
    return {
      ...item,
      available: false,
      reason: item.reason ?? "该内置模块仅适用于对应专页，当前页面不支持插入",
    };
  });
}

/** 构造供“查看当前蓝图 JSON”弹窗展示与导出的结构化双层蓝图快照。 */
export function buildBlueprintExportPayload(params: {
  slug: string;
  revision: string;
  tokens: DesignTokens | null;
  overrides: ThemeOverrides;
  activePage: DesignStudioPageSummary | null;
  activeRoute: string;
  activeLocale: string;
  pageLayouts: Array<{ pageType: PageType; sections: string[] }>;
  hiddenBlocks: string[];
  customBlocks: CustomBlockPlacement[];
  blockVariants: Record<string, BlockPresentation>;
  blockOverrides: Record<string, BlockContentOverride>;
  chromeOverrides: ChromeOverrides;
  orderedAllBlocks: DesignStudioBlockItem[];
}) {
  return {
    tenantId: params.slug,
    revision: params.revision,
    design: { designTokens: params.tokens, themeOverrides: params.overrides },
    structure: {
      activeRoute: params.activePage?.route ?? params.activeRoute,
      activeLocale: params.activePage?.locale ?? params.activeLocale,
      pageLayouts: params.pageLayouts,
      hiddenBlocks: params.hiddenBlocks,
      customBlocks: params.customBlocks,
      blockVariants: params.blockVariants,
      blockOverrides: params.blockOverrides,
      chromeOverrides: params.chromeOverrides,
      activePageBlocks: params.orderedAllBlocks.map((b) => {
        const bTargetId = resolveBlockTargetId(b);
        const bCanonical = resolveBlockCanonicalKey(b, params.activePage?.locale ?? params.activeLocale);
        return {
          blockId: b.block_id,
          canonicalKey: b.canonical_key,
          blockType: b.block_type,
          hidden: isBlockHiddenForPage(
            b,
            params.activePage?.page_type,
            params.hiddenBlocks,
            bTargetId,
            bCanonical
          ),
          presentation: resolveBlockPresentationForPage(
            b,
            params.activePage?.page_type,
            params.blockVariants,
            bTargetId,
            bCanonical
          ),
        };
      }),
    },
  };
}
