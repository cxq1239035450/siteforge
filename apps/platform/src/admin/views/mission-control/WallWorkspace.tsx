"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { ArrowLeft, BarChart3, ChevronDown, Inbox } from "lucide-react";
import { WallTopNav, type WallModule } from "./WallModules";
import type { OperatorModuleBanner, OperatorNavBadge } from "./wall-operator-copy";
import "./wall-workspace.css";

type ModuleKey = WallModule["key"];
export type WallWorkspaceMode = "wall" | "inquiries";

export interface WallWorkspaceSiteStatus {
  label: string;
  tone: "ok" | "warn";
}

interface WallWorkspaceProps {
  siteName: string;
  demo: boolean;
  modules: readonly WallModule[];
  active: ModuleKey;
  navBadges?: Partial<Record<ModuleKey, OperatorNavBadge>>;
  siteStatus?: WallWorkspaceSiteStatus;
  banner?: OperatorModuleBanner | null;
  onSelect: (module: ModuleKey) => void;
  onBack: () => void;
  extra?: ReactNode;
  renderPanel: (module: ModuleKey, mode: WallWorkspaceMode) => ReactNode;
}

/** 单模块工作区外壳：复用深蓝大屏同源顶栏导航与模块摘要条，下方保留高可读浅色交互操作区。 */
export function WallWorkspace({
  siteName,
  demo,
  modules,
  active,
  navBadges,
  siteStatus,
  banner,
  onSelect,
  onBack,
  extra,
  renderPanel,
}: WallWorkspaceProps) {
  const [inquiries, setInquiries] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const factsId = useId();
  const activeModule = modules.find((item) => item.key === active);
  const showInquiries = active === "analytics" && inquiries;
  const sample = active === "analytics" && demo && !showInquiries;

  useEffect(() => {
    if (active !== "analytics") setInquiries(false);
    setFactsOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [active]);

  const statusLabel = sample ? "模拟演示" : (siteStatus?.label ?? "本站真实数据");
  const statusTone = sample ? "warn" : (siteStatus?.tone ?? "ok");

  return (
    <section
      className="sf-wall-desk"
      aria-label={"当前板块：" + (activeModule?.name ?? "")}
      data-workspace={active}
    >
      <header className="sf-wall-desk-head">
        <div className="sf-wall-desk-hd">
          <div className="sf-wall-desk-brand">
            <span className="sf-wall-desk-site" title={siteName}>{siteName}</span>
            <span
              className="sf-wall-desk-status"
              data-tone={statusTone}
              data-sample={sample || undefined}
            >
              <i aria-hidden="true" />
              {statusLabel}
            </span>
          </div>

          <WallTopNav
            modules={modules}
            active={active}
            badges={navBadges}
            variant="inline"
            onSelectOverview={onBack}
            onSelectModule={onSelect}
          />

          <div className="sf-wall-desk-actions">
            {active === "analytics" && (
              <button
                type="button"
                className="sf-wall-desk-inbox"
                onClick={() => {
                  setInquiries(!inquiries);
                  window.scrollTo({ top: 0, behavior: "instant" });
                }}
              >
                {showInquiries ? (
                  <>
                    <BarChart3 aria-hidden="true" />
                    <span>返回数据看板</span>
                  </>
                ) : (
                  <>
                    <Inbox aria-hidden="true" />
                    <span>查看本站询盘</span>
                  </>
                )}
              </button>
            )}
            {extra}
            <button type="button" className="sf-wall-desk-back" onClick={onBack}>
              <ArrowLeft aria-hidden="true" />
              <span>返回总览</span>
            </button>
          </div>
        </div>
      </header>

      {banner && !showInquiries && (
        <div className="sf-desk-brief">
          <div className="sf-desk-brief-card">
            <div className="sf-desk-brief-main">
              <div className="sf-desk-brief-lead">
                <span className="sf-desk-tag" data-tone={banner.tone}>{banner.tag}</span>
                <h2 className="sf-desk-brief-title">
                  {activeModule?.shortName ?? activeModule?.name}
                </h2>
                <p className="sf-desk-brief-sum">{banner.summary}</p>
              </div>

              <div className="sf-desk-brief-right">
                {banner.kpis.length > 0 && (
                  <div className="sf-desk-brief-kpis" aria-label="本模块核心指标">
                    {banner.kpis.map((kpi) => {
                      const isWord = !/^[\d,./%+<>−-]+$/.test(kpi.value);
                      return (
                        <div key={kpi.label} className="sf-desk-kpi" data-tone={kpi.tone}>
                          <span className="sf-desk-kpi-lbl">{kpi.label}</span>
                          <strong className="sf-desk-kpi-val" data-word={isWord || undefined}>
                            {kpi.value}
                            {kpi.unit && <small>{kpi.unit}</small>}
                          </strong>
                        </div>
                      );
                    })}
                  </div>
                )}

                {banner.facts.length > 0 && (
                  <button
                    type="button"
                    className="sf-desk-facts-btn"
                    aria-expanded={factsOpen}
                    aria-controls={factsId}
                    onClick={() => setFactsOpen((prev) => !prev)}
                  >
                    <span>现状要点</span>
                    <ChevronDown className="sf-desk-facts-chevron" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {banner.facts.length > 0 && (
              <ul id={factsId} className="sf-desk-facts" hidden={!factsOpen}>
                {banner.facts.map((fact) => (
                  <li key={fact}>{fact}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="sf-wall-desk-panel">
        {renderPanel(active, showInquiries ? "inquiries" : "wall")}
      </div>
    </section>
  );
}
