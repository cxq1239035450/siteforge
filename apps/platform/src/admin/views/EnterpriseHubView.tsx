"use client";

import React, { useMemo } from "react";
import { Badge, Button, Card, Empty, Space, Tabs, Tag } from "antd";
import type { TabsProps } from "antd";
import {
  FormOutlined,
  IdcardOutlined,
  ShoppingOutlined,
} from "@ant-design/icons";
import type { SessionProfile, TenantSiteItem } from "@siteforge/contracts";
import type { AdminNavigateOptions } from "../SiteForgeAdminApp";
import { EnterpriseProfileView } from "./EnterpriseProfileView";
import { ProductsDossierView } from "./ProductsDossierView";
import { InquiriesView } from "./InquiriesView";

type EnterpriseSubTab = "profile" | "products" | "inquiries";

export interface EnterpriseHubViewProps {
  selectedSiteSlug: string;
  site?: TenantSiteItem;
  session: SessionProfile;
  activeSubTab?: string;
  onSubTabChange?: (sub: string) => void;
  focusProductSku?: string;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSiteChanged?: () => void;
}

/** 将外部传入的页签参数归一化为企业画像支柱支持的子页签键。 */
function resolveEnterpriseSubTab(raw?: string): EnterpriseSubTab {
  if (raw === "products" || raw === "inquiries") return raw;
  return "profile";
}

/** 渲染支柱一「企业画像」统一工作台：聚合企业档案与核验事实、产品实拍资产与客户询盘线索。 */
export function EnterpriseHubView({
  selectedSiteSlug,
  site,
  session,
  activeSubTab,
  onSubTabChange,
  focusProductSku,
  onNavigate,
  onSiteChanged,
}: EnterpriseHubViewProps) {
  const isAdmin = session.role === "admin";
  const resolvedTab = resolveEnterpriseSubTab(activeSubTab);
  const newInquiriesCount = site?.new_inquiries_count ?? 0;
  const pendingFactsCount = site?.pending_facts?.length ?? 0;

  /** 响应企业画像内部页签切换并同步给外层路由状态。 */
  const handleTabChange = (nextKey: string) => {
    onSubTabChange?.(resolveEnterpriseSubTab(nextKey));
  };

  const tabItems: TabsProps["items"] = useMemo(
    () => [
      {
        key: "profile",
        label: (
          <span className="pillar-tab-label">
            <IdcardOutlined />
            <span>企业档案与核验事实</span>
            {pendingFactsCount > 0 ? (
              <Tag color="gold" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                待补 {pendingFactsCount}
              </Tag>
            ) : null}
          </span>
        ),
        children:
          resolvedTab === "profile" ? (
            site && selectedSiteSlug ? (
              <EnterpriseProfileView
                key={selectedSiteSlug}
                slug={selectedSiteSlug}
                previewUrl={site.preview_url}
                focusProductSku={focusProductSku}
                onNavigate={onNavigate}
                onSiteChanged={onSiteChanged}
              />
            ) : (
              <Card className="panel-card">
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="当前没有可维护企业档案的站点，请先选择或新建企业独立站。"
                >
                  <Space wrap>
                    <Button
                      type="primary"
                      onClick={() =>
                        onNavigate?.("builder", { subTab: "sites" })
                      }
                    >
                      {isAdmin ? "前往新建与站点管理" : "查看我的站点"}
                    </Button>
                    <Button onClick={() => onNavigate?.("dashboard")}>
                      返回工作台
                    </Button>
                  </Space>
                </Empty>
              </Card>
            )
          ) : null,
      },
      {
        key: "products",
        label: (
          <span className="pillar-tab-label">
            <ShoppingOutlined />
            <span>产品目录与实拍资产</span>
            {typeof site?.products_count === "number" ? (
              <span className="pillar-tab-count">{site.products_count}</span>
            ) : null}
          </span>
        ),
        children:
          resolvedTab === "products" ? (
            <ProductsDossierView
              key={selectedSiteSlug || "empty-products"}
              selectedSiteSlug={selectedSiteSlug}
              onNavigate={onNavigate}
            />
          ) : null,
      },
      {
        key: "inquiries",
        label: (
          <span className="pillar-tab-label">
            <FormOutlined />
            <span>客户询盘线索</span>
            <Badge
              count={newInquiriesCount}
              size="small"
              overflowCount={99}
              color="#f59e0b"
            />
          </span>
        ),
        children:
          resolvedTab === "inquiries" ? (
            <InquiriesView
              key={selectedSiteSlug || "empty-inquiries"}
              selectedSiteSlug={selectedSiteSlug}
              session={session}
              isAdmin={isAdmin}
              onNavigate={onNavigate}
              onSiteChanged={onSiteChanged}
            />
          ) : null,
      },
    ],
    [
      focusProductSku,
      isAdmin,
      newInquiriesCount,
      onNavigate,
      onSiteChanged,
      pendingFactsCount,
      resolvedTab,
      selectedSiteSlug,
      session,
      site,
    ]
  );

  return (
    <div className="pillar-hub-view">
      <div className="pillar-hub-header">
        <div className="pillar-hub-copy">
          <div className="pillar-hub-title-row">
            <span className="pillar-step-badge">支柱 1</span>
            <h2>企业画像</h2>
            {site ? (
              <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                {site.name}
              </Tag>
            ) : null}
          </div>
          <p>
            集中维护企业核验档案、产品规格与实拍图库，并统一跟进买家询盘线索，让网站改版、SEO 优化和文章内容都有真实事实支撑。
          </p>
        </div>

        {site ? (
          <Space size={8} wrap className="pillar-hub-meta">
            <Tag style={{ marginInlineEnd: 0 }}>
              在册产品 {site.products_count} 款
            </Tag>
            <Tag
              color={newInquiriesCount > 0 ? "orange" : "default"}
              style={{ marginInlineEnd: 0 }}
            >
              待跟进询盘 {newInquiriesCount} 条
            </Tag>
          </Space>
        ) : null}
      </div>

      <Tabs
        className="pillar-hub-tabs"
        activeKey={resolvedTab}
        onChange={handleTabChange}
        items={tabItems}
      />
    </div>
  );
}
