import type { BlockPresentation, DesignStudioBlockItem, DesignTokens, ThemeOverrides } from "@siteforge/contracts";
import { resolveStorefrontTheme } from "@siteforge/storefront-ui/theme";

/** 仅修改受保护的同源候选画布，正式页没有这些定位属性。 */
export function previewStudioDraft(
  frame: HTMLIFrameElement, tokens: DesignTokens, overrides: ThemeOverrides,
  blocks: DesignStudioBlockItem[], variants: Record<string, BlockPresentation>, hidden: string[],
) {
  const root = frame.contentDocument?.querySelector<HTMLElement>('[data-sf-inspectable="true"]');
  if (!root) return;
  const sections = new Map(Array.from(root.querySelectorAll<HTMLElement>("main > [data-sf-block-id]"))
    .map(el => [el.dataset.sfBlockId, el]));
  const items = blocks.map(block => ({
    blockType: block.block_type,
    blockId: block.block_id,
    presentation: {
      ...block.presentation,
      ...(block.block_type === "HeroMetricsBlock" ? { variant: tokens.heroVariant } : {}),
      ...variants[block.block_type], ...variants[block.block_id],
    },
  }));
  const theme = resolveStorefrontTheme({ ...tokens, themeOverrides: overrides }, items);
  for (const name of ["data-mood", "data-density", "data-rhythm", "data-button", "data-media-frame", "data-typography"]) {
    root.removeAttribute(name);
  }
  for (const [key, value] of Object.entries(theme.dataAttributes)) root.setAttribute(key, value);
  for (const key of Array.from(root.style)) if (key.startsWith("--sf-")) root.style.removeProperty(key);
  for (const [key, value] of Object.entries(theme.style)) root.style.setProperty(key, value);
  let previous: HTMLElement | undefined;
  for (const { blockType, blockId, presentation } of items) {
    const section = sections.get(blockId);
    if (!section) continue;
    section.style.display = hidden.includes(blockId) || hidden.includes(blockType) ? "none" : "";
    const { variant, tone, columns, mediaRatio } = presentation;
    section.dataset.sfVariant = variant || "default";
    for (const [attr, value] of Object.entries({
      "data-variant": variant, "data-tone": tone, "data-columns": columns, "data-media-ratio": mediaRatio,
    })) {
      if (value && value !== "default" && value !== "auto") section.setAttribute(attr, value);
      else section.removeAttribute(attr);
    }
    if (previous && previous.nextElementSibling !== section) previous.after(section);
    previous = section;
  }
}
