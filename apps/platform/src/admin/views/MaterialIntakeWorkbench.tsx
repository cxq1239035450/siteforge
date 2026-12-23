"use client";

/**
 * @file 异步可读资料目录树工作台
 * @description 展示 ~200 MB 资料包的五阶段实时执行进度、实时事件日志、1:1 原始目录树勾选器与可读 Markdown/Excel 数据表/提取实拍图预览器；
 * 在「可读目录树预览」阶段暂停等待管理员点击确认后再提取草稿或直接开始建站。
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Empty,
  Progress,
  Segmented,
  Space,
  Spin,
  Steps,
  Table,
  Tag,
  Tree,
} from "antd";
import type { TreeDataNode } from "antd";
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FileImageOutlined,
  FileMarkdownOutlined,
  FilePdfOutlined,
  FilePptOutlined,
  FileTextOutlined,
  FileWordOutlined,
  FolderOpenOutlined,
  MinusSquareOutlined,
  RocketOutlined,
} from "@ant-design/icons";
import type {
  MaterialIntakeEvent,
  MaterialIntakeJob,
  MaterialIntakePreviewPayload,
  MaterialIntakeStage,
  MaterialIntakeTreeNode,
} from "@siteforge/contracts";
import {
  fetchMaterialIntakeMediaBlobUrl,
  fetchMaterialIntakePreview,
} from "../api";
import type { UploadTransferProgress } from "../intake-coordinator";

interface MaterialIntakeWorkbenchProps {
  job: MaterialIntakeJob;
  tree: MaterialIntakeTreeNode[];
  events: MaterialIntakeEvent[];
  upload: UploadTransferProgress | null;
  onMinimizeToBackground?: () => void;
  onCancel?: () => void;
  onConfirmExtractOnly: (selectedPaths: string[]) => void;
  onConfirmAndStartBuild: (selectedPaths: string[]) => void;
}

/** 阶段到 5 步流水线索引映射。 */
function stageStepIndex(stage: MaterialIntakeStage, uploading: boolean): number {
  if (uploading || stage === "uploading") return 0;
  if (stage === "scanning") return 1;
  if (stage === "normalizing" || stage === "vision_ocr") return 2;
  if (stage === "ready_for_review") return 3;
  return 4;
}

/** 格式化文件字节体积。 */
function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** 收集目录树中全部默认勾选的可读叶子文件相对路径。 */
function collectDefaultSelectedLeafPaths(nodes: MaterialIntakeTreeNode[]): string[] {
  const out: string[] = [];
  const walk = (list: MaterialIntakeTreeNode[]) => {
    for (const node of list) {
      if (node.type === "directory") {
        if (node.children?.length) walk(node.children);
      } else if (node.selectable && node.default_selected) {
        out.push(node.rel_path);
      }
    }
  };
  walk(nodes);
  return out;
}

/** 收集目录树中全部可选叶子文件路径。 */
function collectAllSelectableLeafPaths(nodes: MaterialIntakeTreeNode[]): string[] {
  const out: string[] = [];
  const walk = (list: MaterialIntakeTreeNode[]) => {
    for (const node of list) {
      if (node.type === "directory") {
        if (node.children?.length) walk(node.children);
      } else if (node.selectable) {
        out.push(node.rel_path);
      }
    }
  };
  walk(nodes);
  return out;
}

/** 按文件类型渲染图标。 */
function kindIcon(kind: MaterialIntakeTreeNode["kind"]) {
  switch (kind) {
    case "directory":
      return <FolderOpenOutlined style={{ color: "#2563eb" }} />;
    case "pdf":
      return <FilePdfOutlined style={{ color: "#dc2626" }} />;
    case "docx":
      return <FileWordOutlined style={{ color: "#2563eb" }} />;
    case "xlsx":
    case "csv":
      return <FileExcelOutlined style={{ color: "#16a34a" }} />;
    case "pptx":
      return <FilePptOutlined style={{ color: "#ea580c" }} />;
    case "image":
      return <FileImageOutlined style={{ color: "#0891b2" }} />;
    case "markdown":
      return <FileMarkdownOutlined style={{ color: "#4f46e5" }} />;
    default:
      return <FileTextOutlined style={{ color: "#64748b" }} />;
  }
}

/** 携带 Bearer 令牌加载提取图片缩略图。 */
function AuthenticatedIntakeImage({
  intakeId,
  mediaPath,
  alt,
}: {
  intakeId: string;
  mediaPath: string;
  alt: string;
}) {
  const [blobUrl, setBlobUrl] = useState<string>("");

  useEffect(() => {
    const ctrl = new AbortController();
    let currentUrl = "";
    fetchMaterialIntakeMediaBlobUrl(intakeId, mediaPath, ctrl.signal)
      .then((url) => {
        currentUrl = url;
        setBlobUrl(url);
      })
      .catch(() => undefined);
    return () => {
      ctrl.abort();
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [intakeId, mediaPath]);

  if (!blobUrl) {
    return <div className="sf-intake-media-thumb" />;
  }
  return <img src={blobUrl} alt={alt} className="sf-intake-media-thumb" loading="lazy" />;
}

/** 渲染五段式实时流水线与双栏可读目录树预览器。 */
export function MaterialIntakeWorkbench({
  job,
  tree,
  events,
  upload,
  onMinimizeToBackground,
  onCancel,
  onConfirmExtractOnly,
  onConfirmAndStartBuild,
}: MaterialIntakeWorkbenchProps) {
  const [checkedKeys, setCheckedKeys] = useState<string[]>([]);
  const [activePath, setActivePath] = useState<string>("INDEX.md");
  const [preview, setPreview] = useState<MaterialIntakePreviewPayload | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewTab, setPreviewTab] = useState<"text" | "table" | "media">("text");
  const [showLog, setShowLog] = useState(true);
  const logRef = useRef<HTMLDivElement | null>(null);

  const allSelectableLeaves = useMemo(
    () => collectAllSelectableLeafPaths(tree),
    [tree]
  );

  useEffect(() => {
    if (!tree.length) return;
    setCheckedKeys((prev) =>
      prev.length ? prev : collectDefaultSelectedLeafPaths(tree)
    );
  }, [tree]);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [events.length]);

  useEffect(() => {
    if (!tree.length) return;
    let cancelled = false;
    setPreviewLoading(true);
    fetchMaterialIntakePreview(job.intake_id, activePath)
      .then((res) => {
        if (cancelled) return;
        setPreview(res);
        if (res.csv_previews?.length && !res.content) setPreviewTab("table");
        else if (!res.content && res.media.length) setPreviewTab("media");
        else setPreviewTab("text");
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [job.intake_id, activePath, tree.length, job.stage]);

  const isRunning =
    Boolean(upload?.active) ||
    job.stage === "uploading" ||
    job.stage === "scanning" ||
    job.stage === "normalizing" ||
    job.stage === "vision_ocr" ||
    job.stage === "extracting_draft";

  const stepCurrent = stageStepIndex(job.stage, Boolean(upload?.active));

  const leafSet = useMemo(() => new Set(allSelectableLeaves), [allSelectableLeaves]);
  const selectedLeafPaths = useMemo(
    () => checkedKeys.filter((k) => leafSet.has(k)),
    [checkedKeys, leafSet]
  );

  const antTreeData: TreeDataNode[] = useMemo(() => {
    const mapNodes = (nodes: MaterialIntakeTreeNode[]): TreeDataNode[] =>
      nodes.map((node) => {
        const isDir = node.type === "directory";
        const badge =
          node.status === "vision_ocr" ? (
            <Tag color="purple" style={{ marginInlineEnd: 0 }}>
              LLM识图 {node.scanned_pages ? `${node.scanned_pages}页` : ""}
            </Tag>
          ) : node.status === "ready" && !isDir ? (
            <Tag
              color={node.kind === "xlsx" || node.kind === "csv" ? "green" : node.kind === "image" ? "cyan" : "geekblue"}
              style={{ marginInlineEnd: 0 }}
            >
              {node.kind === "xlsx"
                ? `表格(${node.sheets ?? 1})`
                : node.kind === "image"
                  ? "高清图"
                  : "可读 .md"}
            </Tag>
          ) : node.status === "skipped" && !isDir ? (
            <Tag style={{ marginInlineEnd: 0 }}>已跳过</Tag>
          ) : node.status === "failed" ? (
            <Tag color="error" style={{ marginInlineEnd: 0 }}>
              失败
            </Tag>
          ) : null;

        const metaParts: string[] = [];
        if (!isDir) {
          if (node.pages) metaParts.push(`${node.pages}页`);
          if (node.chars) metaParts.push(`${node.chars.toLocaleString("zh-CN")}字`);
          if (node.media?.length && node.kind !== "image") metaParts.push(`${node.media.length}图`);
          if (!metaParts.length) metaParts.push(formatBytes(node.size_bytes));
        }

        return {
          key: node.rel_path,
          disableCheckbox: !node.selectable || job.stage !== "ready_for_review",
          title: (
            <span className="sf-intake-tree-node" title={node.message || node.rel_path}>
              {kindIcon(node.kind)}
              <span style={{ color: node.status === "skipped" ? "#94a3b8" : "#0f172a" }}>
                {node.name}
              </span>
              {badge}
              {metaParts.length > 0 && (
                <span className="sf-intake-tree-meta">{metaParts.join(" · ")}</span>
              )}
            </span>
          ),
          ...(isDir && node.children ? { children: mapNodes(node.children) } : {}),
        };
      });
    return mapNodes(tree);
  }, [tree, job.stage]);

  const progressPercent = upload?.active ? upload.percent : job.progress.percent;

  return (
    <div className="sf-intake-workbench">
      <div className="sf-intake-wb-head">
        <div className="sf-intake-wb-head-top">
          <Space wrap size={8}>
            <strong style={{ color: "#0f172a" }}>📦 资料可读化工作区：{job.title}</strong>
            {job.stage === "ready_for_review" ? (
              <Tag color="success" icon={<CheckCircleOutlined />}>
                已停在可读目录树预览 · 待确认后开始建站
              </Tag>
            ) : job.stage === "draft_ready" ? (
              <Tag color="geekblue" icon={<CheckCircleOutlined />}>
                建站事实草稿已生成
              </Tag>
            ) : job.stage === "failed" ? (
              <Tag color="error" icon={<CloseCircleOutlined />}>
                处理中止
              </Tag>
            ) : job.stage === "cancelled" ? (
              <Tag color="warning">已取消</Tag>
            ) : (
              <Tag color="processing">
                {upload?.active
                  ? `流式上传中 (${formatBytes(upload.loadedBytes)} / ${formatBytes(upload.totalBytes)})`
                  : job.stage === "vision_ocr"
                    ? "扫描件 PDF 视觉大模型直接识图中"
                    : job.stage === "extracting_draft"
                      ? "Agent 按确认目录提取事实中"
                      : "后台转译可读文件与目录中"}
              </Tag>
            )}
            {job.progress.extracted_images > 0 && (
              <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
                已提取 {job.progress.extracted_images} 张图片
              </Tag>
            )}
            {job.progress.scanned_pages_recognized > 0 && (
              <Tag color="purple" style={{ marginInlineEnd: 0 }}>
                LLM 直读 {job.progress.scanned_pages_recognized} 页扫描件
              </Tag>
            )}
          </Space>

          <Space size={8} wrap>
            <Button size="small" type="text" onClick={() => setShowLog((v) => !v)}>
              {showLog ? "收起执行日志" : `展开执行日志 (${events.length})`}
            </Button>
            {isRunning && onMinimizeToBackground && (
              <Button
                size="small"
                icon={<MinusSquareOutlined />}
                onClick={onMinimizeToBackground}
              >
                收起到后台（自由操作其他页面）
              </Button>
            )}
            {isRunning && onCancel && (
              <Button size="small" danger onClick={onCancel}>
                取消任务
              </Button>
            )}
          </Space>
        </div>

        <Steps
          size="small"
          current={stepCurrent}
          status={job.stage === "failed" ? "error" : undefined}
          responsive={false}
          items={[
            { title: "流式直传落盘" },
            { title: "目录扫描解压" },
            { title: "转译可读文件 & 扫描件识图" },
            { title: "可读目录树预览确认" },
            { title: "提取事实并建站" },
          ]}
        />

        {isRunning && (
          <div style={{ marginTop: 10 }}>
            <Progress
              percent={progressPercent}
              size="small"
              status="active"
            />
            <div className="muted-text" style={{ fontSize: 12 }}>
              {upload?.active
                ? `正在流式上传 [${upload.fileIndex}/${upload.fileCount}] ${upload.currentFileName}（${formatBytes(upload.loadedBytes)} / ${formatBytes(upload.totalBytes)}）...`
                : job.progress.current_file
                  ? `当前文件：${job.progress.current_file}（已完成 ${job.progress.processed_files}/${job.progress.total_files || "?"}）`
                  : "正在初始化后台工作区..."}
            </div>
          </div>
        )}

        {job.error && (
          <Alert
            style={{ marginTop: 10 }}
            type="error"
            showIcon
            message={job.error}
          />
        )}

        {showLog && events.length > 0 && (
          <div className="sf-intake-wb-log" ref={logRef}>
            {events.map((ev) => (
              <div
                key={ev.seq}
                className="sf-intake-wb-log-item"
                data-level={ev.level}
              >
                <span className="sf-intake-wb-log-time">
                  {new Date(ev.at).toLocaleTimeString("zh-CN", { hour12: false })}
                </span>
                <span>{ev.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {tree.length > 0 && (
        <div className="sf-intake-wb-explorer">
          <div className="sf-intake-wb-tree-pane">
            <div className="sf-intake-wb-tree-toolbar">
              <span>
                已勾选 <strong>{selectedLeafPaths.length}</strong> / {allSelectableLeaves.length} 项可读资料
              </span>
              {job.stage === "ready_for_review" && (
                <Space size={4}>
                  <Button
                    size="small"
                    type="link"
                    style={{ paddingInline: 4 }}
                    onClick={() => setCheckedKeys(allSelectableLeaves)}
                  >
                    全选
                  </Button>
                  <Button
                    size="small"
                    type="link"
                    style={{ paddingInline: 4 }}
                    onClick={() => setCheckedKeys([])}
                  >
                    清空
                  </Button>
                </Space>
              )}
            </div>

            <button
              type="button"
              className={`sf-intake-wb-index-btn ${activePath === "INDEX.md" ? "is-active" : ""}`}
              onClick={() => setActivePath("INDEX.md")}
            >
              <Space size={6}>
                <EyeOutlined style={{ color: "#2563eb" }} />
                <strong>INDEX.md（可读总目录索引）</strong>
              </Space>
              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                Agent 入口
              </Tag>
            </button>

            <div className="sf-intake-wb-tree-scroll">
              <Tree
                checkable={job.stage === "ready_for_review"}
                defaultExpandAll
                checkedKeys={checkedKeys}
                selectedKeys={activePath === "INDEX.md" ? [] : [activePath]}
                onCheck={(checked) => {
                  const list = Array.isArray(checked) ? checked : checked.checked;
                  setCheckedKeys(list.map(String));
                }}
                onSelect={(selected) => {
                  if (selected[0]) setActivePath(String(selected[0]));
                }}
                treeData={antTreeData}
              />
            </div>
          </div>

          <div className="sf-intake-wb-preview-pane">
            <div className="sf-intake-wb-preview-head">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13, color: "#0f172a" }}>
                  {preview?.rel_path ?? activePath}
                </div>
                {preview?.readable_path && (
                  <div className="muted-text" style={{ fontSize: 11.5 }}>
                    可直接读取路径：<code>{preview.readable_path}</code>
                  </div>
                )}
              </div>

              {preview && (
                <Segmented
                  size="small"
                  value={previewTab}
                  onChange={(val) => setPreviewTab(val as "text" | "table" | "media")}
                  options={[
                    {
                      label: "可读文本 (.md)",
                      value: "text",
                      disabled: !preview.content,
                    },
                    ...(preview.csv_previews?.length
                      ? [
                          {
                            label: `参数表格 (${preview.csv_previews.length})`,
                            value: "table",
                          },
                        ]
                      : []),
                    ...(preview.media.length
                      ? [
                          {
                            label: `提取图片 (${preview.media.length})`,
                            value: "media",
                          },
                        ]
                      : []),
                  ]}
                />
              )}
            </div>

            <div className="sf-intake-wb-preview-body">
              {previewLoading ? (
                <div style={{ padding: 48, textAlign: "center" }}>
                  <Spin tip="正在读取转译后的可读文件..." />
                </div>
              ) : !preview ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="点击左侧目录树中的任意文件或文件夹预览可直接读取的内容"
                />
              ) : previewTab === "table" && preview.csv_previews?.length ? (
                <Space direction="vertical" style={{ width: "100%" }} size={14}>
                  {preview.csv_previews.map((sheet) => (
                    <div key={sheet.name}>
                      <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 6 }}>
                        📊 {sheet.name}（共 {sheet.total_rows} 行数据）
                      </div>
                      <Table
                        size="small"
                        bordered
                        pagination={false}
                        scroll={{ x: true, y: 280 }}
                        rowKey={(_, idx) => `${sheet.name}-${idx}`}
                        columns={sheet.headers.map((h, colIdx) => ({
                          title: h || `列 ${colIdx + 1}`,
                          dataIndex: colIdx,
                          key: `${sheet.name}-col-${colIdx}`,
                          ellipsis: true,
                        }))}
                        dataSource={sheet.rows.map((r) =>
                          Object.fromEntries(r.map((cell, cIdx) => [cIdx, cell]))
                        )}
                      />
                    </div>
                  ))}
                </Space>
              ) : previewTab === "media" && preview.media.length ? (
                <div className="sf-intake-media-grid">
                  {preview.media.map((m) => (
                    <div key={m.rel_path} className="sf-intake-media-card">
                      <AuthenticatedIntakeImage
                        intakeId={job.intake_id}
                        mediaPath={m.media_path}
                        alt={m.name}
                      />
                      <div className="sf-intake-media-caption" title={m.name}>
                        {m.page ? `p${m.page} · ` : ""}
                        {m.width}×{m.height} · {m.name}
                      </div>
                    </div>
                  ))}
                </div>
              ) : preview.content ? (
                <>
                  {preview.truncated && (
                    <Alert
                      type="info"
                      showIcon
                      style={{ marginBottom: 8 }}
                      message="文件较长，当前预览前 120,000 字符；完整可读文件已落盘供 Agent 完整读取。"
                    />
                  )}
                  <pre className="sf-intake-readable-pre">{preview.content}</pre>
                </>
              ) : (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="该条目已跳过或无文本正文"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {job.stage === "ready_for_review" && (
        <div className="sf-intake-wb-confirm-bar">
          <div>
            <div style={{ fontWeight: 600, color: "#14532d", fontSize: 13.5 }}>
              可读文件与目录树已准备就绪，请核对上方预览并点击确认
            </div>
            <div style={{ fontSize: 12, color: "#166534" }}>
              可在左侧目录树勾选或剔除文件夹；确认后 Agent 将直接读取这些标准化文件提取产品、参数与配图并进入建站。
            </div>
          </div>

          <Space wrap>
            <Button
              disabled={!selectedLeafPaths.length}
              onClick={() => onConfirmExtractOnly(selectedLeafPaths)}
            >
              确认目录，生成核对草稿
            </Button>
            <Button
              type="primary"
              icon={<RocketOutlined />}
              disabled={!selectedLeafPaths.length}
              onClick={() => onConfirmAndStartBuild(selectedLeafPaths)}
            >
              确认可读目录并开始建站
            </Button>
          </Space>
        </div>
      )}
    </div>
  );
}
