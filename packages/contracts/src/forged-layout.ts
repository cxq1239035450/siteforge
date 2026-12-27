import { z } from "zod";

/** 仅允许可移植的布局参数进入发布清单，不保存可执行源码或任意 CSS。 */
export const ForgedLayoutSchema = z.object({
  binding: z.enum(["products", "cases", "testimonials"]),
  fields: z.array(z.enum(["image", "name", "detail", "link"])).min(2).max(4)
    .refine(v => new Set(v).size === v.length && v.includes("name") && v.includes("detail")),
  columns: z.number().int().min(1).max(4),
  gap: z.number().int().min(8).max(64),
  padding: z.number().int().min(8).max(64),
  radius: z.number().int().min(0).max(40),
  accent: z.string().regex(/^#[a-f0-9]{6}$/i),
  align: z.enum(["left", "center", "right"]),
  variant: z.enum(["article", "figure", "blockquote"]),
}).strict();
export type ForgedLayout = z.infer<typeof ForgedLayoutSchema>;
export const ForgedPlacementSchema = z.object({
  id: z.string().uuid(), page: z.enum(["home", "about", "contact"]), layout: ForgedLayoutSchema,
}).strict();
export type ForgedPlacement = z.infer<typeof ForgedPlacementSchema>;
export const VerifiedBlockDataSchema = z.object({
  title: z.string().min(1),
  items: z.array(z.object({
    id: z.string().min(1), name: z.string().min(1), detail: z.string().min(1),
    image: z.string().regex(/^\/media\/[a-z0-9_./-]+\.(?:webp|png|jpg|jpeg|avif)$/i).refine(v => !v.includes("..")).optional(),
    href: z.string().regex(/^\/[a-z-]+\/products\/[a-z0-9-]+$/).optional(),
  }).strict()).min(1).max(12),
}).strict();
export type VerifiedBlockData = z.infer<typeof VerifiedBlockDataSchema>;
export const ForgedSectionSchema = ForgedPlacementSchema.extend({ data: VerifiedBlockDataSchema });
export type ForgedSection = z.infer<typeof ForgedSectionSchema>;
