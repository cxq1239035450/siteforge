"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, BarChart3, Inbox } from "lucide-react";
import { WALL_ICONS, type WallModule } from "./WallModules";
import "./wall-workspace.css";

type ModuleKey = WallModule["key"];
export type WallWorkspaceMode = "wall" | "inquiries";
const COMPACT_LABELS: Record<ModuleKey, string> = {
  analytics: "数据", studio: "改版", "seo-geo": "SEO", structure: "结构", articles: "文章", flywheel: "巡检",
};

interface WallWorkspaceProps {
  siteName: string;
  demo: boolean;
  modules: readonly WallModule[];
  active: ModuleKey;
  onSelect: (module: ModuleKey) => void;
  onBack: () => void;
  extra?: ReactNode;
  renderPanel: (module: ModuleKey, mode: WallWorkspaceMode) => ReactNode;
}

/** 卡片直接打开本站专项工具。只在用户主动进入询盘列表后才读取买家信息。 */
export function WallWorkspace({ siteName, demo, modules, active, onSelect, onBack, extra, renderPanel }: WallWorkspaceProps) {
  const [inquiries, setInquiries] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const module = modules.find(item => item.key === active);
  const showInquiries = active === "analytics" && inquiries;
  const sample = active === "analytics" && demo && !showInquiries;
  useEffect(() => {
    if (active !== "analytics") setInquiries(false);
    const selected = nav.current?.querySelector<HTMLButtonElement>('[aria-current="page"]');
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: "nearest", inline: "nearest" });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [active]);

  return <section className="sf-wall-desk" aria-label={"当前板块：" + module?.name} data-workspace={active}>
    <header className="sf-wall-desk-head">
      <button type="button" className="sf-wall-desk-back" onClick={onBack}><ArrowLeft aria-hidden />返回大屏</button>
      <nav aria-label="切换运营板块" ref={nav}>
        {modules.map(item => {
          const Icon = WALL_ICONS[item.key];
          return <button type="button" key={item.key} aria-current={active === item.key ? "page" : undefined}
            title={item.name} aria-label={item.name} onClick={() => onSelect(item.key)}>
            <Icon aria-hidden /><span>{item.shortName}</span>
            <span className="sf-wall-desk-short">{COMPACT_LABELS[item.key]}</span>
          </button>;
        })}
      </nav>
      <div className="sf-wall-desk-context">
        <span title={siteName}>{siteName}</span>
        <strong data-sample={sample}>{sample ? "模拟演示" : "本站数据"}</strong>
      </div>
      {active === "analytics" && <button type="button" className="sf-wall-desk-inbox"
        onClick={() => { setInquiries(!inquiries); window.scrollTo({ top: 0, behavior: "instant" }); }}>
        {showInquiries ? <><BarChart3 aria-hidden />返回数据看板</> : <><Inbox aria-hidden />查看本站询盘</>}
      </button>}
      {extra}
    </header>
    <div className="sf-wall-desk-panel">
      {renderPanel(active, showInquiries ? "inquiries" : "wall")}
    </div>
  </section>;
}
