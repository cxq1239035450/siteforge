"use client";

import { useEffect, useRef } from "react";
import {
  BarChart3,
  FileText,
  GitFork,
  LayoutGrid,
  LoaderCircle,
  Palette,
  RefreshCw,
  ScanSearch,
} from "lucide-react";
import type { MaintenanceDrawerModule } from "@siteforge/contracts";
import type { OperatorNavBadge } from "./wall-operator-copy";

type ModuleKey = Exclude<MaintenanceDrawerModule, "self-operate">;

export interface WallModule {
  key: ModuleKey;
  name: string;
  shortName: string;
  agentLabel: string;
}

export const WALL_ICONS = {
  analytics: BarChart3,
  studio: Palette,
  "seo-geo": ScanSearch,
  structure: GitFork,
  articles: FileText,
  flywheel: RefreshCw,
};

export type WallTopNavVariant = "inline" | "bar";

export interface WallTopNavProps {
  modules: readonly WallModule[];
  active: ModuleKey | "overview";
  badges?: Partial<Record<ModuleKey, OperatorNavBadge>>;
  variant?: WallTopNavVariant;
  className?: string;
  onSelectOverview: () => void;
  onSelectModule: (key: ModuleKey) => void;
}

/** 将紧急数字角标压缩为紧凑数字（如「1 必改」显示为「1」），完整含义通过隐藏文本与提示保留。 */
function formatCompactBadge(badge: OperatorNavBadge): { visible: string; hiddenSuffix: string } {
  if (badge.tone === "urgent") {
    const matched = badge.text.match(/^(\d+)\s+(.+)$/);
    if (matched) {
      return { visible: matched[1], hiddenSuffix: matched[2] };
    }
  }
  return { visible: badge.text, hiddenSuffix: "" };
}

/** 顶部「运营总览 + 六大运营模块」单行导航栏，支持嵌入顶栏居中或作为独立横条在窄屏平滑横向滚动。 */
export function WallTopNav({
  modules,
  active,
  badges,
  variant = "inline",
  className,
  onSelectOverview,
  onSelectModule,
}: WallTopNavProps) {
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth) return;
    const current = nav.querySelector<HTMLButtonElement>('[aria-current="page"]');
    if (!current) return;
    const left = current.offsetLeft;
    const right = left + current.offsetWidth;
    if (left < nav.scrollLeft) {
      nav.scrollTo({ left: Math.max(0, left - 16), behavior: "instant" });
    } else if (right > nav.scrollLeft + nav.clientWidth) {
      nav.scrollTo({ left: right - nav.clientWidth + 16, behavior: "instant" });
    }
  }, [active]);

  const navClassName = className ? `sf-ops-topnav ${className}` : "sf-ops-topnav";

  return (
    <nav
      className={navClassName}
      data-variant={variant}
      aria-label="站点运营六大模块"
      ref={navRef}
    >
      <div className="sf-ops-topnav-list">
        <button
          type="button"
          className="sf-ops-nav-btn"
          data-module="overview"
          aria-current={active === "overview" ? "page" : undefined}
          onClick={onSelectOverview}
        >
          <LayoutGrid className="sf-ops-nav-icon" aria-hidden="true" />
          <span>运营总览</span>
        </button>

        {modules.map((item) => {
          const Icon = WALL_ICONS[item.key];
          const badge = badges?.[item.key];
          const badgeCopy = badge ? formatCompactBadge(badge) : null;
          const isCurrent = active === item.key;
          const fullTitle = badge ? `${item.name}（${badge.text}）` : item.name;
          return (
            <button
              key={item.key}
              type="button"
              className="sf-ops-nav-btn"
              data-module={item.key}
              aria-current={isCurrent ? "page" : undefined}
              title={fullTitle}
              onClick={() => onSelectModule(item.key)}
            >
              <Icon className="sf-ops-nav-icon" aria-hidden="true" />
              <span>{item.shortName}</span>
              {badge && badgeCopy && (
                <span
                  className="sf-ops-nav-badge"
                  data-tone={badge.tone}
                  data-running={badge.running ? "true" : undefined}
                >
                  {badge.running && <LoaderCircle className="sf-wall-rotating" aria-hidden="true" />}
                  {badgeCopy.visible}
                  {badgeCopy.hiddenSuffix && (
                    <span className="sf-ops-sr-only"> {badgeCopy.hiddenSuffix}</span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
