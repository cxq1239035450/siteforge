"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Tooltip } from "antd";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns3,
  GripVertical,
  List,
  RotateCcw,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import type { MaintenanceDrawerModule } from "@siteforge/contracts";
import {
  BOARD_MODULE_FILTERS,
  groupIssuesIntoKanbanColumns,
  type BoardModuleFilter,
  type BoardViewMode,
  type KanbanColumnKey,
  type TodayIssueItem,
  type TodayPriorityFilter,
} from "./MissionControlTypes";

export interface MissionControlKanbanBoardProps {
  initialIssueId?: string;
  issues: ReadonlyArray<TodayIssueItem>;
  viewMode: BoardViewMode;
  onViewModeChange: (mode: BoardViewMode) => void;
  moduleFilter: BoardModuleFilter;
  onModuleFilterChange: (next: BoardModuleFilter) => void;
  listSeverityFilter: TodayPriorityFilter;
  onListSeverityFilterChange: (next: TodayPriorityFilter) => void;
  canExecuteAdminActions: boolean;
  submittingCommand: boolean;
  onPrimaryAction: (issue: TodayIssueItem) => void;
  onSelectModule: (moduleKey: MaintenanceDrawerModule) => void;
  onMarkIssueDone: (issue: TodayIssueItem) => void;
  onReopenIssue: (issueId: string) => void;
  onRequestApprovalForDrop: (issue: TodayIssueItem) => void;
  onClearLocalDone: () => void;
  localDoneCount: number;
}

const MODULE_NAME_SHORT: Record<MaintenanceDrawerModule, string> = {
  analytics: "数据看板",
  studio: "选区改版",
  "seo-geo": "SEO/GEO",
  structure: "网站结构",
  articles: "文章发布",
  flywheel: "巡检与 FAQ",
  "self-operate": "运营提案",
};

/** 渲染双模式运营任务工作区：支持四列状态泳道看板（拖拽 + 详情抽屉）与高密度优先级清单一键切换。 */
export function MissionControlKanbanBoard({
  initialIssueId,
  issues,
  viewMode,
  onViewModeChange,
  moduleFilter,
  onModuleFilterChange,
  listSeverityFilter,
  onListSeverityFilterChange,
  canExecuteAdminActions,
  submittingCommand,
  onPrimaryAction,
  onSelectModule,
  onMarkIssueDone,
  onReopenIssue,
  onRequestApprovalForDrop,
  onClearLocalDone,
  localDoneCount,
}: MissionControlKanbanBoardProps) {
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(initialIssueId ?? null);
  const [draggingIssueId, setDraggingIssueId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<KanbanColumnKey | null>(
    null
  );
  const [expandedListIds, setExpandedListIds] = useState<
    Record<string, boolean>
  >({});
  const [showAllList, setShowAllList] = useState<boolean>(false);

  const selectedIssue = useMemo(
    () => issues.find((item) => item.id === selectedIssueId) ?? null,
    [issues, selectedIssueId]
  );

  /** 按 Esc 键优先关闭当前打开的卡片详情抽屉，不干扰外层全屏专注模式。 */
  useEffect(() => {
    if (!selectedIssueId) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setSelectedIssueId(null);
      }
    };
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [selectedIssueId]);

  const kanbanBuckets = useMemo(
    () => groupIssuesIntoKanbanColumns(issues, moduleFilter),
    [issues, moduleFilter]
  );

  const moduleFilteredIssues = useMemo(() => {
    if (moduleFilter === "all") return issues;
    return issues.filter((item) => {
      if (moduleFilter === "flywheel" && item.targetModule === "self-operate") {
        return true;
      }
      return item.targetModule === moduleFilter;
    });
  }, [issues, moduleFilter]);

  const progressSummary = useMemo(() => {
    const total = moduleFilteredIssues.length;
    const done = moduleFilteredIssues.filter(
      (i) => i.kanbanColumn === "done"
    ).length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 100;
    return { total, done, pct };
  }, [moduleFilteredIssues]);

  const listCounts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let todo = 0;
    for (const item of moduleFilteredIssues) {
      if (item.kanbanColumn === "done") continue;
      if (item.severity === "critical") critical += 1;
      else if (item.severity === "warning") warning += 1;
      else todo += 1;
    }
    return {
      all: critical + warning + todo,
      critical,
      warning,
      todo,
    };
  }, [moduleFilteredIssues]);

  const filteredListIssues = useMemo(() => {
    const openItems = moduleFilteredIssues.filter(
      (item) => item.kanbanColumn !== "done"
    );
    if (listSeverityFilter === "all") return openItems;
    return openItems.filter((item) => item.severity === listSeverityFilter);
  }, [listSeverityFilter, moduleFilteredIssues]);

  const visibleListIssues = showAllList
    ? filteredListIssues
    : filteredListIssues.slice(0, 6);

  /** 处理泳道卡片释放逻辑：需要审批的写操作卡片安全拉起拍板抽屉，纯待办卡片则本地核销或移回原列。 */
  const handleDropToColumn = useCallback(
    (targetColumn: KanbanColumnKey, rawIssueId?: string) => {
      const id = rawIssueId || draggingIssueId;
      setDragOverColumn(null);
      setDraggingIssueId(null);
      if (!id) return;
      const issue = issues.find((item) => item.id === id);
      if (!issue || issue.kanbanColumn === targetColumn) return;

      if (targetColumn === "done") {
        if (issue.exceptionCard && issue.exceptionCard.actionKind !== "open_module") {
          onRequestApprovalForDrop(issue);
          return;
        }
        onMarkIssueDone(issue);
        return;
      }

      if (issue.kanbanColumn === "done" && issue.isLocallyCompleted) {
        onReopenIssue(issue.id);
      }
    },
    [
      draggingIssueId,
      issues,
      onMarkIssueDone,
      onReopenIssue,
      onRequestApprovalForDrop,
    ]
  );

  /** 切换清单视图内某条事项的「原因与修复方案」展开状态。 */
  const toggleListDetail = useCallback(
    (issueId: string, defaultExpanded: boolean) => {
      setExpandedListIds((prev) => {
        const current = prev[issueId] ?? defaultExpanded;
        return { ...prev, [issueId]: !current };
      });
    },
    []
  );

  return (
    <section
      className="sf-mck-board-panel"
      aria-label="今日运营任务看板与优先级问题清单"
    >
      {/* 看板头部：标题、进度条、视图切换与重置 */}
      <div className="sf-mck-head">
        <div className="sf-mck-head-left">
          <div className="sf-mca-panel-title-group">
            <Wrench size={16} color="#2563eb" aria-hidden="true" style={{ marginTop: 2 }} />
            <div>
              <h2 className="sf-mca-panel-title">
                今日运营任务看板 · Top Issues 流转与修复
              </h2>
              <p className="sf-mca-panel-sub">
                点击卡片查看「原因依据与修复方案」并一键推进；支持拖拽或按钮核销今日进度
              </p>
            </div>
          </div>

          <div className="sf-mck-progress-pill" aria-label="今日完成进度">
            <span>
              今日进度 <strong>{progressSummary.done}</strong> / {progressSummary.total}
            </span>
            <span className="sf-mck-progress-track" aria-hidden="true">
              <span
                className="sf-mck-progress-fill"
                style={{ width: `${progressSummary.pct}%` }}
              />
            </span>
          </div>
        </div>

        <div className="sf-mck-head-right">
          {localDoneCount > 0 ? (
            <Tooltip title="将今日手动核销的卡片恢复至对应待办泳道">
              <button
                type="button"
                className="sf-mcb-ghost-btn"
                onClick={onClearLocalDone}
              >
                <RotateCcw size={12} aria-hidden="true" />
                重置今日核销 ({localDoneCount})
              </button>
            </Tooltip>
          ) : null}

          <div className="sf-mcb-seg" role="tablist" aria-label="看板与清单视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "kanban"}
              className={`sf-mcb-seg-btn${viewMode === "kanban" ? " is-active" : ""}`}
              onClick={() => onViewModeChange("kanban")}
            >
              <Columns3 size={13} aria-hidden="true" />
              泳道看板
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "list"}
              className={`sf-mcb-seg-btn${viewMode === "list" ? " is-active" : ""}`}
              onClick={() => onViewModeChange("list")}
            >
              <List size={13} aria-hidden="true" />
              优先级清单
            </button>
          </div>
        </div>
      </div>

      {/* 板块筛选条 */}
      <div className="sf-mck-toolbar">
        <div
          className="sf-mca-filter-pills"
          role="group"
          aria-label="按运营板块筛选卡片"
        >
          {BOARD_MODULE_FILTERS.map((mod) => {
            const count =
              mod.key === "all"
                ? issues.length
                : issues.filter((i) =>
                    mod.key === "flywheel"
                      ? i.targetModule === "flywheel" ||
                        i.targetModule === "self-operate"
                      : i.targetModule === mod.key
                  ).length;
            return (
              <button
                key={mod.key}
                type="button"
                className={`sf-mca-filter-pill${moduleFilter === mod.key ? " is-active" : ""}`}
                aria-pressed={moduleFilter === mod.key}
                onClick={() => {
                  onModuleFilterChange(mod.key);
                  setShowAllList(false);
                }}
              >
                {mod.label} ({count})
              </button>
            );
          })}
        </div>

        {viewMode === "list" ? (
          <div
            className="sf-mca-filter-pills"
            role="group"
            aria-label="按优先级筛选清单"
          >
            {(
              [
                { key: "all", label: `待处理 (${listCounts.all})` },
                { key: "critical", label: `必改阻断 (${listCounts.critical})` },
                { key: "warning", label: `需关注 (${listCounts.warning})` },
                { key: "todo", label: `待审批/待办 (${listCounts.todo})` },
              ] as ReadonlyArray<{ key: TodayPriorityFilter; label: string }>
            ).map((pill) => (
              <button
                key={pill.key}
                type="button"
                className={`sf-mca-filter-pill${listSeverityFilter === pill.key ? " is-active" : ""}`}
                aria-pressed={listSeverityFilter === pill.key}
                onClick={() => {
                  onListSeverityFilterChange(pill.key);
                  setShowAllList(false);
                }}
              >
                {pill.label}
              </button>
            ))}
          </div>
        ) : (
          <span className="sf-mck-drag-tip">
            提示：拖动卡片至「今日已完成」可快速核销，涉及改站的卡片会先拉起人工拍板确认
          </span>
        )}
      </div>

      {/* 视图 A：四列状态泳道看板（Kanban Board） */}
      {viewMode === "kanban" ? (
        <div className="sf-mck-columns" role="region" aria-label="四列运营状态泳道">
          {kanbanBuckets.map((bucket) => {
            const isOver = dragOverColumn === bucket.meta.key;
            const acceptsDrop =
              Boolean(draggingIssueId) &&
              (bucket.meta.key === "done" ||
                issues.find((i) => i.id === draggingIssueId)?.isLocallyCompleted);

            return (
              <div
                key={bucket.meta.key}
                className={`sf-mck-col ${bucket.meta.toneClass}${
                  isOver && acceptsDrop ? " is-drag-over" : ""
                }`}
                onDragOver={(event) => {
                  if (!acceptsDrop) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (dragOverColumn !== bucket.meta.key) {
                    setDragOverColumn(bucket.meta.key);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverColumn === bucket.meta.key) {
                    setDragOverColumn(null);
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const droppedId = event.dataTransfer.getData("text/plain");
                  handleDropToColumn(bucket.meta.key, droppedId);
                }}
              >
                <div className="sf-mck-col-head">
                  <div className="sf-mck-col-title-row">
                    <span className={`sf-mck-col-dot ${bucket.meta.toneClass}`} />
                    <h3 className="sf-mck-col-title">{bucket.meta.title}</h3>
                    <span className="sf-mck-col-count">{bucket.items.length}</span>
                  </div>
                  <p className="sf-mck-col-sub">{bucket.meta.subtitle}</p>
                </div>

                <div className="sf-mck-col-body">
                  {bucket.items.length === 0 ? (
                    <div className="sf-mck-empty-lane">
                      {bucket.meta.key === "done"
                        ? "拖入卡片或批准执行后，今日已完成项将汇集在此"
                        : "当前泳道已清空"}
                    </div>
                  ) : (
                    bucket.items.map((issue) => {
                      const canDrag = !issue.isAutoCompleted;
                      const isDragging = draggingIssueId === issue.id;
                      const isSelected = selectedIssueId === issue.id;

                      return (
                        <article
                          key={issue.id}
                          draggable={canDrag}
                          className={`sf-mck-card${isDragging ? " is-dragging" : ""}${
                            isSelected ? " is-selected" : ""
                          }${issue.kanbanColumn === "done" ? " is-done" : ""}`}
                          onDragStart={(event) => {
                            if (!canDrag) return;
                            setDraggingIssueId(issue.id);
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", issue.id);
                          }}
                          onDragEnd={() => {
                            setDraggingIssueId(null);
                            setDragOverColumn(null);
                          }}
                        >
                          <div className="sf-mck-card-top">
                            <span className="sf-mca-issue-layer">
                              {issue.layerTag}
                            </span>
                            <span className="sf-mck-card-top-right">
                              <span className="sf-mck-mod-tag">
                                {MODULE_NAME_SHORT[issue.targetModule]}
                              </span>
                              {canDrag ? (
                                <GripVertical
                                  size={13}
                                  className="sf-mck-grip"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </span>
                          </div>

                          <button
                            type="button"
                            className="sf-mck-card-title-btn"
                            onClick={() => setSelectedIssueId(issue.id)}
                          >
                            {issue.title}
                          </button>

                          <p className="sf-mck-card-snippet">{issue.why}</p>

                          {issue.targetLabel ? (
                            <div
                              className="sf-mck-card-target"
                              title={issue.targetLabel}
                            >
                              {issue.targetLabel}
                            </div>
                          ) : null}

                          <div className="sf-mck-card-foot">
                            <button
                              type="button"
                              className="sf-mca-link-btn"
                              onClick={() => setSelectedIssueId(issue.id)}
                            >
                              原因与修法
                            </button>

                            {issue.kanbanColumn === "done" ? (
                              issue.isLocallyCompleted ? (
                                <button
                                  type="button"
                                  className="sf-mck-mini-btn"
                                  onClick={() => onReopenIssue(issue.id)}
                                >
                                  移回待办
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="sf-mck-mini-btn"
                                  onClick={() => onSelectModule(issue.targetModule)}
                                >
                                  查看板块 ↗
                                </button>
                              )
                            ) : (
                              <button
                                type="button"
                                className={
                                  issue.severity === "critical"
                                    ? "sf-mck-mini-btn is-primary"
                                    : "sf-mck-mini-btn"
                                }
                                disabled={submittingCommand}
                                onClick={() => onPrimaryAction(issue)}
                              >
                                {issue.actionLabel}
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* 视图 B：高密度优先级问题清单 */
        <div className="sf-mck-list-wrap">
          {visibleListIssues.length === 0 ? (
            <div className="sf-mca-issues-empty">
              <CheckCircle2 size={20} color="#059669" aria-hidden="true" />
              <div>
                <strong>当前筛选条件下无待处理问题</strong>
                <p>
                  可切换回「泳道看板」查看今日已完成成果，或点击「全部板块」查看全站事项。
                </p>
              </div>
            </div>
          ) : (
            <ul className="sf-mca-issue-list" role="list">
              {visibleListIssues.map((issue, idx) => {
                const defaultOpen = idx === 0 && issue.severity === "critical";
                const isExpanded = expandedListIds[issue.id] ?? defaultOpen;
                const sevLabel =
                  issue.severity === "critical"
                    ? "必改阻断"
                    : issue.severity === "warning"
                      ? "需关注"
                      : "待审批/待办";
                const sevClass =
                  issue.severity === "critical"
                    ? "is-danger"
                    : issue.severity === "warning"
                      ? "is-warn"
                      : "is-blue";

                return (
                  <li key={issue.id} className="sf-mca-issue-item">
                    <div className="sf-mca-issue-main">
                      <div className="sf-mca-issue-left">
                        <div className="sf-mca-issue-tags">
                          <span className={`sf-mcb-status-pill ${sevClass}`}>
                            {issue.severity === "critical" ? (
                              <AlertCircle size={11} aria-hidden="true" />
                            ) : issue.severity === "warning" ? (
                              <AlertTriangle size={11} aria-hidden="true" />
                            ) : (
                              <Clock size={11} aria-hidden="true" />
                            )}
                            {sevLabel}
                          </span>
                          <span className="sf-mca-issue-layer">
                            {issue.layerTag}
                          </span>
                          {issue.targetLabel ? (
                            <span
                              className="sf-mca-issue-target"
                              title={issue.targetLabel}
                            >
                              {issue.targetLabel}
                            </span>
                          ) : null}
                        </div>

                        <div className="sf-mca-issue-title">{issue.title}</div>

                        <button
                          type="button"
                          className="sf-mca-why-toggle"
                          aria-expanded={isExpanded}
                          onClick={() => toggleListDetail(issue.id, defaultOpen)}
                        >
                          <span>
                            {isExpanded
                              ? "收起原因与修复方案"
                              : "查看原因与修复方案"}
                          </span>
                          {isExpanded ? (
                            <ChevronUp size={13} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={13} aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      <div className="sf-mca-issue-actions">
                        <button
                          type="button"
                          className={
                            issue.severity === "critical"
                              ? "sf-mcb-primary-btn is-compact"
                              : "sf-mcb-ghost-btn"
                          }
                          disabled={submittingCommand}
                          onClick={() => onPrimaryAction(issue)}
                        >
                          {issue.actionLabel}
                        </button>
                        {!issue.exceptionCard ? (
                          <button
                            type="button"
                            className="sf-mcb-ghost-btn"
                            onClick={() => onMarkIssueDone(issue)}
                          >
                            标记完成
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="sf-mca-link-btn"
                          onClick={() => onSelectModule(issue.targetModule)}
                        >
                          进板块
                          <ArrowUpRight size={12} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {isExpanded ? (
                      <div className="sf-mca-issue-whyhow">
                        <div className="sf-mca-whyhow-row">
                          <span className="sf-mca-whyhow-label">原因依据</span>
                          <p>{issue.why}</p>
                        </div>
                        <div className="sf-mca-whyhow-row">
                          <span className="sf-mca-whyhow-label is-fix">
                            修复方案
                          </span>
                          <p>{issue.how}</p>
                        </div>
                        {issue.exceptionCard &&
                        issue.exceptionCard.diffLines.length > 0 ? (
                          <div
                            className="sf-mcb-diff-box"
                            aria-label="预计改动对比"
                          >
                            {issue.exceptionCard.diffLines
                              .slice(0, 4)
                              .map((line, dIdx) => (
                                <div
                                  key={`${issue.id}-ldiff-${dIdx}`}
                                  className={`sf-mcb-diff-line is-${line.kind}`}
                                >
                                  <span>
                                    {line.kind === "remove"
                                      ? "-"
                                      : line.kind === "add"
                                        ? "+"
                                        : " "}
                                  </span>
                                  <span>{line.text}</span>
                                </div>
                              ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {filteredListIssues.length > 6 ? (
            <div className="sf-mca-issues-foot">
              <button
                type="button"
                className="sf-mca-link-btn"
                onClick={() => setShowAllList((v) => !v)}
              >
                {showAllList
                  ? "收起部分事项"
                  : `展开其余 ${filteredListIssues.length - 6} 项待处理事项 ▾`}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* 右侧轻量卡片详情与修复抽屉 */}
      {selectedIssue ? (
        <div
          className="sf-mck-detail-backdrop"
          role="presentation"
          onClick={() => setSelectedIssueId(null)}
        >
          <aside
            className="sf-mck-detail-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={`任务详情：${selectedIssue.title}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sf-mck-detail-head">
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <span
                  className={`sf-mcb-status-pill ${
                    selectedIssue.kanbanColumn === "done"
                      ? "is-ok"
                      : selectedIssue.severity === "critical"
                        ? "is-danger"
                        : selectedIssue.severity === "warning"
                          ? "is-warn"
                          : "is-blue"
                  }`}
                >
                  {selectedIssue.kanbanColumn === "done"
                    ? "今日已完成"
                    : selectedIssue.severity === "critical"
                      ? "必改阻断"
                      : selectedIssue.severity === "warning"
                        ? "需关注优化"
                        : "待人工审批"}
                </span>
                <span className="sf-mca-issue-layer">
                  {selectedIssue.layerTag}
                </span>
                <span className="sf-mck-mod-tag">
                  {MODULE_NAME_SHORT[selectedIssue.targetModule]}
                </span>
              </div>
              <button
                type="button"
                className="sf-mcb-drawer-close"
                aria-label="关闭任务详情抽屉"
                onClick={() => setSelectedIssueId(null)}
              >
                <X size={14} aria-hidden="true" />
                关闭
              </button>
            </div>

            <div className="sf-mck-detail-body">
              <h3 className="sf-mck-detail-title">{selectedIssue.title}</h3>
              {selectedIssue.targetLabel ? (
                <div className="sf-mck-detail-target">
                  受影响目标：<code>{selectedIssue.targetLabel}</code>
                </div>
              ) : null}

              <div className="sf-mck-detail-block">
                <div className="sf-mck-detail-block-title">原因与诊断依据</div>
                <p>{selectedIssue.why}</p>
              </div>

              <div className="sf-mck-detail-block is-fix">
                <div className="sf-mck-detail-block-title">建议修复方案</div>
                <p>{selectedIssue.how}</p>
              </div>

              {selectedIssue.exceptionCard &&
              selectedIssue.exceptionCard.diffLines.length > 0 ? (
                <div className="sf-mck-detail-block">
                  <div className="sf-mck-detail-block-title">预计改动预览</div>
                  <div className="sf-mcb-diff-box">
                    {selectedIssue.exceptionCard.diffLines.map((line, idx) => (
                      <div
                        key={`${selectedIssue.id}-dd-${idx}`}
                        className={`sf-mcb-diff-line is-${line.kind}`}
                      >
                        <span>
                          {line.kind === "remove"
                            ? "-"
                            : line.kind === "add"
                              ? "+"
                              : " "}
                        </span>
                        <span>{line.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {!canExecuteAdminActions &&
              selectedIssue.exceptionCard &&
              selectedIssue.exceptionCard.actionKind !== "open_module" ? (
                <div className="sf-mck-readonly-note">
                  当前为租户只读视角，站内写操作需由系统管理员批准执行；您可先切入对应板块查看完整明细。
                </div>
              ) : null}
            </div>

            <div className="sf-mck-detail-foot">
              {selectedIssue.kanbanColumn !== "done" ? (
                <button
                  type="button"
                  className="sf-mcb-primary-btn"
                  disabled={submittingCommand}
                  onClick={() => {
                    const target = selectedIssue;
                    setSelectedIssueId(null);
                    onPrimaryAction(target);
                  }}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  {selectedIssue.actionLabel}
                </button>
              ) : null}

              <button
                type="button"
                className="sf-mcb-ghost-btn"
                onClick={() => {
                  const mod = selectedIssue.targetModule;
                  setSelectedIssueId(null);
                  onSelectModule(mod);
                }}
              >
                切至「{MODULE_NAME_SHORT[selectedIssue.targetModule]}」工作区
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>

              {selectedIssue.kanbanColumn === "done" ? (
                selectedIssue.isLocallyCompleted ? (
                  <button
                    type="button"
                    className="sf-mcb-ghost-btn"
                    onClick={() => {
                      onReopenIssue(selectedIssue.id);
                      setSelectedIssueId(null);
                    }}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    移回待办泳道
                  </button>
                ) : null
              ) : !selectedIssue.exceptionCard ||
                selectedIssue.exceptionCard.actionKind === "open_module" ? (
                <button
                  type="button"
                  className="sf-mcb-ghost-btn"
                  onClick={() => {
                    onMarkIssueDone(selectedIssue);
                    setSelectedIssueId(null);
                  }}
                >
                  <CheckCircle2 size={13} aria-hidden="true" />
                  标记今日已处理
                </button>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
