import { z } from "zod";
import type { MaterialsParseResult } from "./admin";

/** 异步资料预处理与可读目录工作区（Normalized Material Workspace）阶段定义。 */
export type MaterialIntakeStage =
  | "uploading"
  | "scanning"
  | "normalizing"
  | "vision_ocr"
  | "ready_for_review"
  | "extracting_draft"
  | "draft_ready"
  | "failed"
  | "cancelled";

export type MaterialIntakeNodeStatus =
  | "pending"
  | "processing"
  | "ready"
  | "vision_ocr"
  | "skipped"
  | "failed";

export type MaterialIntakeFileKind =
  | "directory"
  | "pdf"
  | "docx"
  | "xlsx"
  | "pptx"
  | "markdown"
  | "text"
  | "csv"
  | "json"
  | "image"
  | "other";

export interface MaterialIntakeMediaRef {
  name: string;
  rel_path: string;
  width: number;
  height: number;
  bytes: number;
  page?: number;
}

/** 标准化后的可读目录树节点，1:1 对应原始压缩包文件夹层级。 */
export interface MaterialIntakeTreeNode {
  id: string;
  name: string;
  rel_path: string;
  type: "directory" | "file";
  kind: MaterialIntakeFileKind;
  status: MaterialIntakeNodeStatus;
  size_bytes: number;
  readable_path?: string;
  csv_paths?: string[];
  media?: MaterialIntakeMediaRef[];
  chars?: number;
  pages?: number;
  scanned_pages?: number;
  sheets?: number;
  message?: string;
  selectable: boolean;
  default_selected: boolean;
  children?: MaterialIntakeTreeNode[];
}

export interface MaterialIntakeEvent {
  seq: number;
  at: string;
  stage: MaterialIntakeStage;
  level: "info" | "success" | "warning" | "error";
  file?: string;
  message: string;
}

export interface MaterialIntakeProgress {
  uploaded_files: number;
  expected_files: number;
  total_files: number;
  processed_files: number;
  ready_files: number;
  skipped_files: number;
  failed_files: number;
  extracted_images: number;
  scanned_pages_total: number;
  scanned_pages_recognized: number;
  current_file?: string;
  percent: number;
}

export interface MaterialIntakeJob {
  intake_id: string;
  actor: string;
  title: string;
  created_at: string;
  updated_at: string;
  expires_at: string;
  stage: MaterialIntakeStage;
  progress: MaterialIntakeProgress;
  index_markdown_path?: string;
  selected_paths?: string[];
  parse_result?: MaterialsParseResult;
  error?: string;
  ai: {
    configured: boolean;
    engine: string;
    vision_supported: boolean;
  };
}

export interface MaterialIntakeDetail {
  job: MaterialIntakeJob;
  tree: MaterialIntakeTreeNode[];
  events: MaterialIntakeEvent[];
  index_preview?: string;
}

export interface MaterialIntakePreviewPayload {
  rel_path: string;
  kind: MaterialIntakeFileKind | "index";
  readable_path?: string;
  content?: string;
  truncated?: boolean;
  csv_previews?: Array<{
    name: string;
    headers: string[];
    rows: string[][];
    total_rows: number;
  }>;
  media: Array<MaterialIntakeMediaRef & { media_path: string }>;
}

export const CreateMaterialIntakeInputSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    files: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(240),
            size: z.number().int().nonnegative(),
          })
          .strict()
      )
      .max(30)
      .default([]),
    manual_text: z.string().max(15 * 1024 * 1024).optional(),
  })
  .strict();

export type CreateMaterialIntakeInput = z.infer<typeof CreateMaterialIntakeInputSchema>;

export const ConfirmMaterialIntakeInputSchema = z
  .object({
    selected_paths: z.array(z.string().trim().min(1).max(400)).min(1).max(1000),
  })
  .strict();

export type ConfirmMaterialIntakeInput = z.infer<typeof ConfirmMaterialIntakeInputSchema>;

export const MaterialIntakeActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }).strict(),
  z.object({ action: z.literal("cancel") }).strict(),
  z
    .object({
      action: z.literal("confirm"),
      selected_paths: z.array(z.string().trim().min(1).max(400)).min(1).max(1000),
    })
    .strict(),
]);

export type MaterialIntakeAction = z.infer<typeof MaterialIntakeActionSchema>;
