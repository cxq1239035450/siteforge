"use client";

import React from "react";
import {
  Alert,
  Button,
  Card,
  Divider,
  Drawer,
  Empty,
  Popconfirm,
  Select,
  Skeleton,
  Space,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  CloudUploadOutlined,
  DownloadOutlined,
  HistoryOutlined,
  RedoOutlined,
  ReloadOutlined,
  RocketOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import type {
  BuildHistoryItem,
  BuildInspection,
  BuildVersions,
  ReleasePointer,
} from "@siteforge/contracts";
import { BUILD_STATE_LABELS, UUID_RE, type StudioRevisionHistory } from "./studio-constants";
import { formatDateTimeSafe } from "./studio-helpers";

export interface VersionHistoryDrawerProps {
  open: boolean;
  dirty: boolean;
  versions: BuildVersions | null;
  versionsLoading: boolean;
  selectedCandidateRecord: BuildHistoryItem | null;
  candidateInspection: BuildInspection | null;
  inspectionLoading: boolean;
  recentReleaseList: ReleasePointer[];
  hasExportableRelease: boolean;
  releaseBusy: "" | "verify" | "publish" | "rollback";
  ejectDownloading: boolean;
  revisionHistory: StudioRevisionHistory | null;
  revisionBusy: boolean;
  hasProfileNav: boolean;
  onClose: () => void;
  onRefreshVersions: () => void;
  onSelectCandidateId: (runId: string) => void;
  onVerifyCandidate: (runId: string) => void;
  onPublishCandidate: (runId: string) => void;
  onRollbackRelease: (release: ReleasePointer) => void;
  onDownloadEjectZip: () => void;
  onUndoRevision: () => void;
  onRedoRevision: () => void;
  onRestoreRevision: (revisionId: string) => void;
  onNavigateProfile?: () => void;
}

/** 发布与版本管理抽屉：集成多步追加式版本栈撤销/重做/恢复、候选一键复验发布、正式版回滚与独立包导出。 */
export function VersionHistoryDrawer({
  open,
  dirty,
  versions,
  versionsLoading,
  selectedCandidateRecord,
  candidateInspection,
  inspectionLoading,
  recentReleaseList,
  hasExportableRelease,
  releaseBusy,
  ejectDownloading,
  revisionHistory,
  revisionBusy,
  hasProfileNav,
  onClose,
  onRefreshVersions,
  onSelectCandidateId,
  onVerifyCandidate,
  onPublishCandidate,
  onRollbackRelease,
  onDownloadEjectZip,
  onUndoRevision,
  onRedoRevision,
  onRestoreRevision,
  onNavigateProfile,
}: VersionHistoryDrawerProps) {
  return (
    <Drawer
      title={
        <Space size={8}>
          <RocketOutlined />
          <span>发布与版本管理</span>
        </Space>
      }
      open={open}
      onClose={onClose}
      width={560}
      extra={
        <Button
          size="small"
          icon={<ReloadOutlined />}
          loading={versionsLoading}
          onClick={onRefreshVersions}
        >
          刷新版本
        </Button>
      }
    >
      <Space direction="vertical" size={16} style={{ width: "100%" }}>
        {dirty ? (
          <Alert
            type="warning"
            showIcon
            message="您当前还有未保存的页面修改"
            description="未保存修改尚未写入待发布草稿。如需把本次改动一起发布上线，请先关闭此抽屉并点击「保存为预览草稿」。"
          />
        ) : null}

        {versions?.active ? (
          <Alert
            type="info"
            showIcon
            message={`站点当前有后台任务运行中（${versions.active.stage}）`}
            description="请等待该构建任务完成后再执行复验、发布或回滚操作。"
          />
        ) : null}

        {/* 1) 统一追加式设计台多步修订历史栈（支持多步撤销 / 重做 / 一键恢复任意快照） */}
        <Card
          size="small"
          title={
            <Space size={6}>
              <HistoryOutlined />
              <span>设计台多步版本快照栈</span>
              {revisionHistory && revisionHistory.total > 0 ? (
                <Tag color="purple" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                  {revisionHistory.cursor + 1} / {revisionHistory.total}
                </Tag>
              ) : null}
            </Space>
          }
          extra={
            <Space size={6}>
              <Button
                size="small"
                icon={<UndoOutlined />}
                loading={revisionBusy}
                disabled={dirty || !revisionHistory?.can_undo}
                onClick={onUndoRevision}
              >
                撤销一步
              </Button>
              <Button
                size="small"
                icon={<RedoOutlined />}
                loading={revisionBusy}
                disabled={dirty || !revisionHistory?.can_redo}
                onClick={onRedoRevision}
              >
                重做一步
              </Button>
            </Space>
          }
        >
          {!revisionHistory || revisionHistory.entries.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无多步修订历史，保存任意样式或结构改动后将自动追加快照。"
            />
          ) : (
            <Space
              direction="vertical"
              size={6}
              style={{ width: "100%", maxHeight: 220, overflowY: "auto" }}
            >
              {[...revisionHistory.entries].reverse().map((rev) => (
                <div
                  key={rev.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "6px 8px",
                    borderRadius: 6,
                    border: rev.is_current ? "1px solid #93c5fd" : "1px solid #e2e8f0",
                    background: rev.is_current ? "#eff6ff" : "#ffffff",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <Space size={4} wrap>
                      <Typography.Text strong style={{ fontSize: 12 }}>
                        {rev.summary}
                      </Typography.Text>
                      {rev.is_current ? (
                        <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                          当前所在
                        </Tag>
                      ) : null}
                      {!rev.on_active_branch ? (
                        <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>历史分支</Tag>
                      ) : null}
                    </Space>
                    <div style={{ fontSize: 11, color: "#64748b" }}>
                      {formatDateTimeSafe(rev.created_at)} · {rev.actor} · #{rev.revision_hash.slice(0, 8)}
                    </div>
                  </div>
                  {!rev.is_current ? (
                    <Popconfirm
                      title="恢复至此设计台历史快照？"
                      description="将以追加方式生成新候选快照，不会销毁现有历史记录。"
                      okText="确认恢复"
                      cancelText="取消"
                      disabled={dirty || revisionBusy}
                      onConfirm={() => onRestoreRevision(rev.id)}
                    >
                      <Button size="small" disabled={dirty || revisionBusy} loading={revisionBusy}>
                        恢复
                      </Button>
                    </Popconfirm>
                  ) : null}
                </div>
              ))}
            </Space>
          )}
        </Card>

        {/* 2) 当前待发布草稿与一键复验 / 发布上线 */}
        <Card size="small" title="当前草稿复验与发布上线">
          {versionsLoading && !versions ? (
            <Skeleton active paragraph={{ rows: 3 }} />
          ) : !versions || versions.history.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无待发布草稿记录，请先保存设计台修改生成草稿。"
            />
          ) : (
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              <div>
                <div className="design-studio-field-label">选择要核验或发布的草稿版本</div>
                <Select
                  style={{ width: "100%" }}
                  aria-label="选择草稿版本"
                  value={selectedCandidateRecord?.run_id}
                  onChange={onSelectCandidateId}
                  options={versions.history.map((row) => {
                    const stateMeta = BUILD_STATE_LABELS[row.state];
                    const isLiveRow = row.run_id === versions.live;
                    return {
                      value: row.run_id,
                      label: [
                        formatDateTimeSafe(row.started_at),
                        row.run_id.slice(0, 8),
                        isLiveRow ? "当前线上版" : stateMeta.label,
                        row.score !== undefined ? `${row.score} 分` : "",
                        row.stale ? "资料已更新" : "",
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    };
                  })}
                />
              </div>

              {selectedCandidateRecord ? (
                <>
                  <Space wrap size={6}>
                    <Tag
                      color={
                        selectedCandidateRecord.run_id === versions.live
                          ? "green"
                          : BUILD_STATE_LABELS[selectedCandidateRecord.state].color
                      }
                      style={{ marginInlineEnd: 0 }}
                    >
                      {selectedCandidateRecord.run_id === versions.live
                        ? "当前线上正式版"
                        : BUILD_STATE_LABELS[selectedCandidateRecord.state].label}
                    </Tag>
                    <Tag
                      color={
                        selectedCandidateRecord.verified
                          ? "success"
                          : selectedCandidateRecord.verified_at
                            ? "error"
                            : "default"
                      }
                      style={{ marginInlineEnd: 0 }}
                    >
                      {selectedCandidateRecord.verified
                        ? "浏览器复验已通过"
                        : selectedCandidateRecord.verified_at
                          ? "浏览器复验未通过"
                          : "尚未执行复验"}
                    </Tag>
                    {selectedCandidateRecord.score !== undefined ? (
                      <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                        质量分 {selectedCandidateRecord.score}
                      </Tag>
                    ) : null}
                    {typeof selectedCandidateRecord.blockers === "number" ? (
                      <Tag
                        color={selectedCandidateRecord.blockers > 0 ? "warning" : "default"}
                        style={{ marginInlineEnd: 0 }}
                      >
                        待处理问题 {selectedCandidateRecord.blockers} 项
                      </Tag>
                    ) : null}
                  </Space>

                  {selectedCandidateRecord.stale ? (
                    <Alert
                      type="warning"
                      showIcon
                      message="该版本生成后企业资料已发生变更，需重新生成或完整重建后再发布。"
                    />
                  ) : null}
                  {selectedCandidateRecord.error ? (
                    <Alert type="error" showIcon message={selectedCandidateRecord.error} />
                  ) : null}

                  {inspectionLoading ? (
                    <Skeleton active paragraph={{ rows: 2 }} title={false} />
                  ) : candidateInspection?.verification ? (
                    <div
                      style={{
                        padding: "8px 10px",
                        borderRadius: 6,
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        fontSize: 12,
                      }}
                    >
                      <div style={{ marginBottom: 6 }}>
                        已核查页面 {candidateInspection.verification.checked}/
                        {candidateInspection.verification.expected} · 产品页{" "}
                        {candidateInspection.verification.products} · 链接{" "}
                        {candidateInspection.verification.anchors} · 图片{" "}
                        {candidateInspection.verification.images}
                      </div>
                      <Space wrap size={4}>
                        {candidateInspection.verification.views.map((view) => (
                          <Tag
                            key={`${view.locale}-${view.width}`}
                            color={view.passed ? "success" : "error"}
                            style={{ marginInlineEnd: 0, fontSize: 11 }}
                          >
                            {view.locale.toUpperCase()} {view.width}px{" "}
                            {view.passed ? "通过" : "未通过"}
                          </Tag>
                        ))}
                      </Space>
                      {candidateInspection.verification.errors > 0 ? (
                        <Alert
                          type="warning"
                          showIcon
                          style={{ marginTop: 8 }}
                          message={`复验发现 ${candidateInspection.verification.errors} 项异常`}
                          description={
                            candidateInspection.verification.affected.join("、") ||
                            "请查看构建详情后修复。"
                          }
                        />
                      ) : null}
                    </div>
                  ) : null}

                  <Space wrap size={8}>
                    <Button
                      icon={<SafetyCertificateOutlined />}
                      loading={releaseBusy === "verify"}
                      disabled={
                        Boolean(releaseBusy) ||
                        Boolean(versions.active) ||
                        Boolean(selectedCandidateRecord.stale) ||
                        !UUID_RE.test(selectedCandidateRecord.run_id)
                      }
                      onClick={() => onVerifyCandidate(selectedCandidateRecord.run_id)}
                    >
                      一键复验
                    </Button>

                    <Tooltip
                      title={
                        selectedCandidateRecord.run_id === versions.live
                          ? "该版本已是当前线上正式版"
                          : selectedCandidateRecord.stale
                            ? "资料已更新，请重新生成后再发布"
                            : !selectedCandidateRecord.verified
                              ? "请先点击「一键复验」通过浏览器验收后再发布上线"
                              : selectedCandidateRecord.state !== "deliverable"
                                ? "该版本存在阻断问题，暂不可发布"
                                : undefined
                      }
                    >
                      <Popconfirm
                        title="确认将此草稿发布为线上正式版？"
                        description={`正式站点将立即切换至版本 ${selectedCandidateRecord.run_id.slice(0, 8)}，历史正式版仍会保留可供随时回滚。`}
                        okText="确认发布上线"
                        cancelText="取消"
                        disabled={
                          Boolean(releaseBusy) ||
                          Boolean(versions.active) ||
                          Boolean(selectedCandidateRecord.stale) ||
                          selectedCandidateRecord.state !== "deliverable" ||
                          !selectedCandidateRecord.verified ||
                          versions.live === selectedCandidateRecord.run_id ||
                          !UUID_RE.test(selectedCandidateRecord.run_id)
                        }
                        onConfirm={() => onPublishCandidate(selectedCandidateRecord.run_id)}
                      >
                        <Button
                          type="primary"
                          icon={<CloudUploadOutlined />}
                          loading={releaseBusy === "publish"}
                          disabled={
                            Boolean(releaseBusy) ||
                            Boolean(versions.active) ||
                            Boolean(selectedCandidateRecord.stale) ||
                            selectedCandidateRecord.state !== "deliverable" ||
                            !selectedCandidateRecord.verified ||
                            versions.live === selectedCandidateRecord.run_id ||
                            !UUID_RE.test(selectedCandidateRecord.run_id)
                          }
                        >
                          一键发布上线
                        </Button>
                      </Popconfirm>
                    </Tooltip>
                  </Space>
                </>
              ) : null}
            </Space>
          )}
        </Card>

        {/* 3) 近期已发布正式版本与多版本一键回滚 */}
        <Card
          size="small"
          title={
            <Space size={6}>
              <HistoryOutlined />
              <span>近期正式版本与一键回滚</span>
            </Space>
          }
        >
          {recentReleaseList.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无可回滚的历史正式版本记录"
            />
          ) : (
            <Space direction="vertical" size={8} style={{ width: "100%" }}>
              {recentReleaseList.map((release) => {
                const isCurrentLive = release.id === versions?.live;
                const canRollback =
                  !isCurrentLive &&
                  UUID_RE.test(release.id) &&
                  !releaseBusy &&
                  !versions?.active;

                return (
                  <div
                    key={release.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: isCurrentLive ? "1px solid #86efac" : "1px solid #e2e8f0",
                      background: isCurrentLive ? "#f0fdf4" : "#ffffff",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <Space size={6} wrap>
                        <Typography.Text strong>版本 {release.id.slice(0, 8)}</Typography.Text>
                        {isCurrentLive ? (
                          <Tag color="success" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                            当前线上
                          </Tag>
                        ) : null}
                        {release.legacy ? (
                          <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>历史迁移版</Tag>
                        ) : null}
                      </Space>
                      <div style={{ fontSize: 11.5, color: "#64748b", marginTop: 2 }}>
                        发布时间：{formatDateTimeSafe(release.published_at)}
                      </div>
                    </div>

                    {!isCurrentLive && UUID_RE.test(release.id) ? (
                      <Popconfirm
                        title="确认回滚至该历史正式版？"
                        description={`线上正式站将立即切回版本 ${release.id.slice(0, 8)}，企业档案与草稿记录不受影响。`}
                        okText="确认回滚"
                        okButtonProps={{ danger: true }}
                        cancelText="取消"
                        disabled={!canRollback}
                        onConfirm={() => onRollbackRelease(release)}
                      >
                        <Button
                          size="small"
                          icon={<RollbackOutlined />}
                          loading={releaseBusy === "rollback"}
                          disabled={!canRollback}
                        >
                          回滚至此版本
                        </Button>
                      </Popconfirm>
                    ) : null}
                  </div>
                );
              })}
            </Space>
          )}
        </Card>

        {/* 4) 独立部署包导出 (.zip) */}
        <Card size="small" title="独立部署包导出">
          <Space direction="vertical" size={10} style={{ width: "100%" }}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              将当前已通过验收并发布的线上正式版打包为独立 Next.js + Docker 部署压缩包（.zip），即使后续在设计台保存了未上线草稿也不影响正式版导出。
            </Typography.Text>
            <Space wrap size={8}>
              <Button
                type="primary"
                ghost
                icon={<DownloadOutlined />}
                loading={ejectDownloading}
                disabled={!hasExportableRelease || Boolean(releaseBusy)}
                onClick={onDownloadEjectZip}
              >
                导出独立部署包 (.zip)
              </Button>
              {!hasExportableRelease ? (
                <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                  需先完成一次正式版复验并发布后才可导出
                </Typography.Text>
              ) : null}
            </Space>
          </Space>
        </Card>

        {hasProfileNav && onNavigateProfile ? (
          <>
            <Divider style={{ margin: "4px 0" }} />
            <Button block onClick={onNavigateProfile}>
              前往企业资料页查看完整构建记录
            </Button>
          </>
        ) : null}
      </Space>
    </Drawer>
  );
}
