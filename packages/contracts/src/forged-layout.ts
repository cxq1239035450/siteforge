import { z } from "zod";

/** 原子组件树最大允许嵌套深度（根节点 Section 计为第 1 层）。 */
export const FORGED_TREE_MAX_DEPTH = 6;

/** 原子组件树最大允许节点总数（含根节点）。 */
export const FORGED_TREE_MAX_NODES = 80;

/** 严格受控的 14 个声明式原子组件原语清单。 */
export const FORGED_ATOMIC_PRIMITIVES = [
  "Section",
  "Container",
  "Grid",
  "Split",
  "Stack",
  "Card",
  "Heading",
  "Text",
  "StatItem",
  "Badge",
  "MediaBox",
  "SpecPairs",
  "TimelineStep",
  "SafeLink",
] as const;

export type ForgedNodeType = (typeof FORGED_ATOMIC_PRIMITIVES)[number];

/** 仅允许站内安全路由或页内锚点，严禁协议头、协议相对路径、目录穿越与脚本注入。 */
export const SAFE_INTERNAL_ROUTE_RE =
  /^(?:\/[a-z]{2}(?:-[a-zA-Z]{2})?(?:\/[a-z0-9-]+){0,4}(?:#[a-z0-9-]+)?|#[a-z][a-z0-9-]{0,48})$/;

/** 仅允许站内已核验的 /media/* 位图路径，拒绝 SVG 与路径穿越。 */
export const SAFE_FORGED_MEDIA_RE =
  /^\/media\/[a-z0-9_./-]+\.(?:webp|png|jpg|jpeg|avif)$/i;

export const ForgedBindingSchema = z.enum(["products", "cases", "testimonials"]);
export type ForgedBinding = z.infer<typeof ForgedBindingSchema>;

export const ForgedSurfaceTokenSchema = z.enum(["none", "bg", "surface", "accent-soft"]);
export type ForgedSurfaceToken = z.infer<typeof ForgedSurfaceTokenSchema>;

export const ForgedToneTokenSchema = z.enum(["ink", "muted", "accent"]);
export type ForgedToneToken = z.infer<typeof ForgedToneTokenSchema>;

export const ForgedBorderTokenSchema = z.enum([
  "none",
  "subtle",
  "accent-top",
  "accent-left",
  "accent",
]);
export type ForgedBorderToken = z.infer<typeof ForgedBorderTokenSchema>;

export const ForgedRadiusTokenSchema = z.enum(["none", "sm", "md", "lg", "pill"]);
export type ForgedRadiusToken = z.infer<typeof ForgedRadiusTokenSchema>;

export const ForgedSpaceTokenSchema = z.enum(["none", "xs", "sm", "md", "lg", "xl"]);
export type ForgedSpaceToken = z.infer<typeof ForgedSpaceTokenSchema>;

export const ForgedAlignTokenSchema = z.enum(["left", "center", "right"]);
export type ForgedAlignToken = z.infer<typeof ForgedAlignTokenSchema>;

export const ForgedTextBindingSchema = z.enum([
  "$data.title",
  "$data.subtitle",
  "$data.eyebrow",
  "$item.name",
  "$item.detail",
  "$item.badge",
  "$item.metricValue",
  "$item.metricLabel",
  "$item.stepNumber",
  "$stat.value",
  "$stat.label",
]);
export type ForgedTextBinding = z.infer<typeof ForgedTextBindingSchema>;

export const ForgedMediaBindingSchema = z.literal("$item.image");
export type ForgedMediaBinding = z.infer<typeof ForgedMediaBindingSchema>;

export const ForgedSpecsBindingSchema = z.enum(["$item.specs", "$data.stats"]);
export type ForgedSpecsBinding = z.infer<typeof ForgedSpecsBindingSchema>;

export const ForgedRepeatBindingSchema = z.enum(["$data.items", "$data.stats"]);
export type ForgedRepeatBinding = z.infer<typeof ForgedRepeatBindingSchema>;

export const ForgedLinkBindingSchema = z.enum([
  "$item.href",
  "$data.ctaHref",
  "$route.contact",
  "$route.about",
]);
export type ForgedLinkBinding = z.infer<typeof ForgedLinkBindingSchema>;

export const ForgedSafeRouteLiteralSchema = z
  .string()
  .min(2)
  .max(160)
  .regex(SAFE_INTERNAL_ROUTE_RE, "链接仅允许站内安全路由或页内锚点")
  .refine((value) => !value.includes("..") && !value.startsWith("//"), "链接包含非法路径段");

export const ForgedHrefSchema = z.union([
  ForgedLinkBindingSchema,
  ForgedSafeRouteLiteralSchema,
]);
export type ForgedHref = z.infer<typeof ForgedHrefSchema>;

export const ForgedLinkLabelKeySchema = z.enum([
  "viewDetails",
  "requestQuote",
  "viewSpecs",
  "exploreCase",
  "contactTeam",
]);
export type ForgedLinkLabelKey = z.infer<typeof ForgedLinkLabelKeySchema>;

export interface ForgedSectionNode {
  type: "Section";
  surface?: ForgedSurfaceToken;
  paddingY?: ForgedSpaceToken;
  align?: ForgedAlignToken;
  border?: ForgedBorderToken;
  children: ForgedNode[];
}

export interface ForgedContainerNode {
  type: "Container";
  maxWidth?: "narrow" | "default" | "wide";
  paddingX?: ForgedSpaceToken;
  children: ForgedNode[];
}

export interface ForgedGridNode {
  type: "Grid";
  columns?: number;
  gap?: ForgedSpaceToken;
  repeat?: ForgedRepeatBinding;
  children: ForgedNode[];
}

export interface ForgedSplitNode {
  type: "Split";
  ratio?: "50-50" | "60-40" | "40-60";
  gap?: ForgedSpaceToken;
  alignY?: "start" | "center" | "stretch";
  children: ForgedNode[];
}

export interface ForgedStackNode {
  type: "Stack";
  direction?: "vertical" | "horizontal";
  gap?: ForgedSpaceToken;
  align?: "start" | "center" | "end" | "stretch";
  wrap?: boolean;
  repeat?: ForgedRepeatBinding;
  children: ForgedNode[];
}

export interface ForgedCardNode {
  type: "Card";
  as?: "article" | "figure" | "blockquote" | "div";
  surface?: ForgedSurfaceToken;
  padding?: ForgedSpaceToken;
  radius?: ForgedRadiusToken;
  border?: ForgedBorderToken;
  gap?: ForgedSpaceToken;
  children: ForgedNode[];
}

export interface ForgedHeadingNode {
  type: "Heading";
  level?: 2 | 3 | 4;
  size?: "sm" | "md" | "lg" | "xl";
  tone?: ForgedToneToken;
  align?: ForgedAlignToken;
  text: ForgedTextBinding;
}

export interface ForgedTextNode {
  type: "Text";
  size?: "sm" | "md" | "lg";
  tone?: ForgedToneToken;
  align?: ForgedAlignToken;
  text: ForgedTextBinding;
}

export interface ForgedStatItemNode {
  type: "StatItem";
  value: ForgedTextBinding;
  label: ForgedTextBinding;
  tone?: ForgedToneToken;
  surface?: ForgedSurfaceToken;
  radius?: ForgedRadiusToken;
  border?: ForgedBorderToken;
}

export interface ForgedBadgeNode {
  type: "Badge";
  text: ForgedTextBinding;
  tone?: ForgedToneToken;
  radius?: ForgedRadiusToken;
}

export interface ForgedMediaBoxNode {
  type: "MediaBox";
  src: ForgedMediaBinding;
  alt?: "$item.name" | "$data.title";
  ratio?: "16:9" | "4:3" | "1:1" | "3:4";
  fit?: "cover" | "contain";
  radius?: ForgedRadiusToken;
}

export interface ForgedSpecPairsNode {
  type: "SpecPairs";
  source?: ForgedSpecsBinding;
  maxItems?: number;
  density?: "compact" | "normal";
  border?: ForgedBorderToken;
}

export interface ForgedTimelineStepNode {
  type: "TimelineStep";
  step?: "$item.stepNumber" | "$item.badge";
  title: ForgedTextBinding;
  description: ForgedTextBinding;
  accent?: ForgedToneToken;
}

export interface ForgedSafeLinkNode {
  type: "SafeLink";
  href: ForgedHref;
  labelKey?: ForgedLinkLabelKey;
  text?: ForgedTextBinding;
  variant?: "link" | "outline" | "subtle";
  radius?: ForgedRadiusToken;
}

export type ForgedNode =
  | ForgedSectionNode
  | ForgedContainerNode
  | ForgedGridNode
  | ForgedSplitNode
  | ForgedStackNode
  | ForgedCardNode
  | ForgedHeadingNode
  | ForgedTextNode
  | ForgedStatItemNode
  | ForgedBadgeNode
  | ForgedMediaBoxNode
  | ForgedSpecPairsNode
  | ForgedTimelineStepNode
  | ForgedSafeLinkNode;

export const ForgedHeadingNodeSchema = z
  .object({
    type: z.literal("Heading"),
    level: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
    size: z.enum(["sm", "md", "lg", "xl"]).optional(),
    tone: ForgedToneTokenSchema.optional(),
    align: ForgedAlignTokenSchema.optional(),
    text: ForgedTextBindingSchema,
  })
  .strict();

export const ForgedTextNodeSchema = z
  .object({
    type: z.literal("Text"),
    size: z.enum(["sm", "md", "lg"]).optional(),
    tone: ForgedToneTokenSchema.optional(),
    align: ForgedAlignTokenSchema.optional(),
    text: ForgedTextBindingSchema,
  })
  .strict();

export const ForgedStatItemNodeSchema = z
  .object({
    type: z.literal("StatItem"),
    value: ForgedTextBindingSchema,
    label: ForgedTextBindingSchema,
    tone: ForgedToneTokenSchema.optional(),
    surface: ForgedSurfaceTokenSchema.optional(),
    radius: ForgedRadiusTokenSchema.optional(),
    border: ForgedBorderTokenSchema.optional(),
  })
  .strict();

export const ForgedBadgeNodeSchema = z
  .object({
    type: z.literal("Badge"),
    text: ForgedTextBindingSchema,
    tone: ForgedToneTokenSchema.optional(),
    radius: ForgedRadiusTokenSchema.optional(),
  })
  .strict();

export const ForgedMediaBoxNodeSchema = z
  .object({
    type: z.literal("MediaBox"),
    src: ForgedMediaBindingSchema,
    alt: z.enum(["$item.name", "$data.title"]).optional(),
    ratio: z.enum(["16:9", "4:3", "1:1", "3:4"]).optional(),
    fit: z.enum(["cover", "contain"]).optional(),
    radius: ForgedRadiusTokenSchema.optional(),
  })
  .strict();

export const ForgedSpecPairsNodeSchema = z
  .object({
    type: z.literal("SpecPairs"),
    source: ForgedSpecsBindingSchema.optional(),
    maxItems: z.number().int().min(1).max(8).optional(),
    density: z.enum(["compact", "normal"]).optional(),
    border: ForgedBorderTokenSchema.optional(),
  })
  .strict();

export const ForgedTimelineStepNodeSchema = z
  .object({
    type: z.literal("TimelineStep"),
    step: z.enum(["$item.stepNumber", "$item.badge"]).optional(),
    title: ForgedTextBindingSchema,
    description: ForgedTextBindingSchema,
    accent: ForgedToneTokenSchema.optional(),
  })
  .strict();

export const ForgedSafeLinkNodeSchema = z
  .object({
    type: z.literal("SafeLink"),
    href: ForgedHrefSchema,
    labelKey: ForgedLinkLabelKeySchema.optional(),
    text: ForgedTextBindingSchema.optional(),
    variant: z.enum(["link", "outline", "subtle"]).optional(),
    radius: ForgedRadiusTokenSchema.optional(),
  })
  .strict();

export const ForgedNodeSchema: z.ZodType<ForgedNode> = z.lazy(() =>
  z.discriminatedUnion("type", [
    ForgedSectionNodeSchema,
    ForgedContainerNodeSchema,
    ForgedGridNodeSchema,
    ForgedSplitNodeSchema,
    ForgedStackNodeSchema,
    ForgedCardNodeSchema,
    ForgedHeadingNodeSchema,
    ForgedTextNodeSchema,
    ForgedStatItemNodeSchema,
    ForgedBadgeNodeSchema,
    ForgedMediaBoxNodeSchema,
    ForgedSpecPairsNodeSchema,
    ForgedTimelineStepNodeSchema,
    ForgedSafeLinkNodeSchema,
  ])
);

export const ForgedSectionNodeSchema = z
  .object({
    type: z.literal("Section"),
    surface: ForgedSurfaceTokenSchema.optional(),
    paddingY: ForgedSpaceTokenSchema.optional(),
    align: ForgedAlignTokenSchema.optional(),
    border: ForgedBorderTokenSchema.optional(),
    children: z.array(ForgedNodeSchema).min(1).max(FORGED_TREE_MAX_NODES),
  })
  .strict();

export const ForgedContainerNodeSchema = z
  .object({
    type: z.literal("Container"),
    maxWidth: z.enum(["narrow", "default", "wide"]).optional(),
    paddingX: ForgedSpaceTokenSchema.optional(),
    children: z.array(ForgedNodeSchema).min(1).max(FORGED_TREE_MAX_NODES),
  })
  .strict();

export const ForgedGridNodeSchema = z
  .object({
    type: z.literal("Grid"),
    columns: z.number().int().min(1).max(4).optional(),
    gap: ForgedSpaceTokenSchema.optional(),
    repeat: ForgedRepeatBindingSchema.optional(),
    children: z.array(ForgedNodeSchema).min(1).max(FORGED_TREE_MAX_NODES),
  })
  .strict();

export const ForgedSplitNodeSchema = z
  .object({
    type: z.literal("Split"),
    ratio: z.enum(["50-50", "60-40", "40-60"]).optional(),
    gap: ForgedSpaceTokenSchema.optional(),
    alignY: z.enum(["start", "center", "stretch"]).optional(),
    children: z.array(ForgedNodeSchema).length(2),
  })
  .strict();

export const ForgedStackNodeSchema = z
  .object({
    type: z.literal("Stack"),
    direction: z.enum(["vertical", "horizontal"]).optional(),
    gap: ForgedSpaceTokenSchema.optional(),
    align: z.enum(["start", "center", "end", "stretch"]).optional(),
    wrap: z.boolean().optional(),
    repeat: ForgedRepeatBindingSchema.optional(),
    children: z.array(ForgedNodeSchema).min(1).max(FORGED_TREE_MAX_NODES),
  })
  .strict();

export const ForgedCardNodeSchema = z
  .object({
    type: z.literal("Card"),
    as: z.enum(["article", "figure", "blockquote", "div"]).optional(),
    surface: ForgedSurfaceTokenSchema.optional(),
    padding: ForgedSpaceTokenSchema.optional(),
    radius: ForgedRadiusTokenSchema.optional(),
    border: ForgedBorderTokenSchema.optional(),
    gap: ForgedSpaceTokenSchema.optional(),
    children: z.array(ForgedNodeSchema).min(1).max(FORGED_TREE_MAX_NODES),
  })
  .strict();

export interface ForgedNodeTreeStats {
  nodeCount: number;
  maxDepth: number;
  hasNestedRepeat: boolean;
  hasImageBinding: boolean;
  primitivesUsed: ForgedNodeType[];
}

/** 迭代统计原子组件树的节点数、最大嵌套深度、嵌套循环与媒体绑定。 */
export function analyzeForgedNodeTree(root: ForgedNode): ForgedNodeTreeStats {
  let nodeCount = 0;
  let maxDepth = 0;
  let hasNestedRepeat = false;
  let hasImageBinding = false;
  const primitives = new Set<ForgedNodeType>();
  const stack: Array<{ node: ForgedNode; depth: number; inRepeat: boolean }> = [
    { node: root, depth: 1, inRepeat: false },
  ];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    const { node, depth, inRepeat } = current;
    nodeCount += 1;
    if (depth > maxDepth) maxDepth = depth;
    primitives.add(node.type);
    if (node.type === "MediaBox") hasImageBinding = true;

    const repeatsHere =
      (node.type === "Grid" || node.type === "Stack") && Boolean(node.repeat);
    if (repeatsHere && inRepeat) hasNestedRepeat = true;

    if ("children" in node && Array.isArray(node.children)) {
      const nextInRepeat = inRepeat || repeatsHere;
      for (let i = node.children.length - 1; i >= 0; i -= 1) {
        stack.push({ node: node.children[i], depth: depth + 1, inRepeat: nextInRepeat });
      }
    }
  }

  return {
    nodeCount,
    maxDepth,
    hasNestedRepeat,
    hasImageBinding,
    primitivesUsed: [...primitives],
  };
}

/** 仅允许可移植的 9 字段布局参数进入旧版发布清单，保持存量站点 100% 向后兼容。 */
export const LegacyForgedLayoutSchema = z
  .object({
    binding: ForgedBindingSchema,
    fields: z
      .array(z.enum(["image", "name", "detail", "link"]))
      .min(2)
      .max(4)
      .refine(
        (v) => new Set(v).size === v.length && v.includes("name") && v.includes("detail")
      ),
    columns: z.number().int().min(1).max(4),
    gap: z.number().int().min(8).max(64),
    padding: z.number().int().min(8).max(64),
    radius: z.number().int().min(0).max(40),
    accent: z.string().regex(/^#[a-f0-9]{6}$/i),
    align: z.enum(["left", "center", "right"]),
    variant: z.enum(["article", "figure", "blockquote"]),
  })
  .strict();
export type LegacyForgedLayout = z.infer<typeof LegacyForgedLayoutSchema>;

/** 声明式安全原子组件树契约（json-render v2）：强制深度 <= 6、节点数 <= 80 且禁止嵌套重复。 */
export const ForgedNodeTreeSchema = z
  .object({
    kind: z.literal("node-tree"),
    binding: ForgedBindingSchema,
    root: ForgedSectionNodeSchema,
  })
  .strict()
  .superRefine((tree, ctx) => {
    const stats = analyzeForgedNodeTree(tree.root);
    if (stats.maxDepth > FORGED_TREE_MAX_DEPTH) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["root"],
        message: `深度超过上限（当前 ${stats.maxDepth} 层，最大允许 ${FORGED_TREE_MAX_DEPTH} 层）`,
      });
    }
    if (stats.nodeCount > FORGED_TREE_MAX_NODES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["root"],
        message: `节点数超过上限（当前 ${stats.nodeCount} 个，最大允许 ${FORGED_TREE_MAX_NODES} 个）`,
      });
    }
    if (stats.hasNestedRepeat) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["root"],
        message: "禁止嵌套重复集合绑定（repeat）",
      });
    }
  });
export type ForgedNodeTree = z.infer<typeof ForgedNodeTreeSchema>;

/** 向后兼容的锻造区块规范联合契约：同时支持历史 9 字段布局与新版 14 原语安全组件树。 */
export const ForgedSectionSpecSchema = z.union([
  LegacyForgedLayoutSchema,
  ForgedNodeTreeSchema,
]);
export type ForgedSectionSpec = z.infer<typeof ForgedSectionSpecSchema>;

/** 兼容既有导出名 ForgedLayoutSchema / ForgedLayout，统一指向向后兼容联合契约。 */
export const ForgedLayoutSchema = ForgedSectionSpecSchema;
export type ForgedLayout = ForgedSectionSpec;

/** 判断锻造布局是否为新版声明式原子组件树。 */
export function isForgedNodeTree(layout: ForgedSectionSpec): layout is ForgedNodeTree {
  return "kind" in layout && layout.kind === "node-tree";
}

/** 判断锻造布局是否为历史 9 字段布局。 */
export function isLegacyForgedLayout(
  layout: ForgedSectionSpec
): layout is LegacyForgedLayout {
  return !isForgedNodeTree(layout);
}

export const ForgedPlacementSchema = z
  .object({
    id: z.string().uuid(),
    page: z.enum(["home", "about", "contact"]),
    layout: ForgedSectionSpecSchema,
  })
  .strict();
export type ForgedPlacement = z.infer<typeof ForgedPlacementSchema>;

export const VerifiedBlockSpecPairSchema = z
  .object({
    label: z.string().min(1).max(120),
    value: z.string().min(1).max(160),
  })
  .strict();
export type VerifiedBlockSpecPair = z.infer<typeof VerifiedBlockSpecPairSchema>;

export const VerifiedBlockStatSchema = z
  .object({
    label: z.string().min(1).max(120),
    value: z.string().min(1).max(80),
    unit: z.string().max(40).optional(),
  })
  .strict();
export type VerifiedBlockStat = z.infer<typeof VerifiedBlockStatSchema>;

export const VerifiedBlockItemSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    detail: z.string().min(1),
    image: z
      .string()
      .regex(SAFE_FORGED_MEDIA_RE)
      .refine((v) => !v.includes(".."))
      .optional(),
    href: z
      .string()
      .regex(SAFE_INTERNAL_ROUTE_RE)
      .refine((v) => !v.includes("..") && !v.startsWith("//"))
      .optional(),
    badge: z.string().min(1).max(80).optional(),
    metricValue: z.string().min(1).max(80).optional(),
    metricLabel: z.string().min(1).max(120).optional(),
    stepNumber: z.string().min(1).max(24).optional(),
    specs: z.array(VerifiedBlockSpecPairSchema).max(12).optional(),
  })
  .strict();
export type VerifiedBlockItem = z.infer<typeof VerifiedBlockItemSchema>;

export const VerifiedBlockDataSchema = z
  .object({
    title: z.string().min(1),
    subtitle: z.string().min(1).max(320).optional(),
    eyebrow: z.string().min(1).max(120).optional(),
    ctaHref: z
      .string()
      .regex(SAFE_INTERNAL_ROUTE_RE)
      .refine((v) => !v.includes("..") && !v.startsWith("//"))
      .optional(),
    stats: z.array(VerifiedBlockStatSchema).max(8).optional(),
    items: z.array(VerifiedBlockItemSchema).min(1).max(12),
  })
  .strict();
export type VerifiedBlockData = z.infer<typeof VerifiedBlockDataSchema>;

export const ForgedSectionSchema = ForgedPlacementSchema.extend({
  data: VerifiedBlockDataSchema,
});
export type ForgedSection = z.infer<typeof ForgedSectionSchema>;
