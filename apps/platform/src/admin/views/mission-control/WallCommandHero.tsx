"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  X,
} from "lucide-react";
import type {
  MaintenanceCopilotStateResponse,
  OperationsWallOrder,
  SiteAnalyticsDashboardResponse,
  SpecialistAgentState,
} from "@siteforge/contracts";
import type { TodayIssueItem } from "./MissionControlTypes";
import type { WallFacts } from "./wall-summary";
import {
  buildAgentReasoning,
  buildCommandTrendSeries,
  buildControlledPages,
  buildCrawlerRadar,
  buildGlobalMarketNodes,
  getRingAgent,
  WALL_RING_AGENTS,
  type CommandCausalEvent,
  type CommandTrendPoint,
  type CommandTrendRange,
  type GlobalMarketNode,
  type WallModuleKey,
} from "./wall-command-data";
import "./wall-command-hero.css";

export type { WallModuleKey };

/** 中央 Plan B AI 协同指挥中枢的共享组件契约。 */
export interface WallCommandHeroProps {
  analytics: SiteAnalyticsDashboardResponse;
  facts: WallFacts;
  specialists: readonly SpecialistAgentState[];
  activities: readonly MaintenanceCopilotStateResponse["activities"][number][];
  issues: readonly TodayIssueItem[];
  orders: readonly OperationsWallOrder[];
  focus?: TodayIssueItem;
  activeModule: WallModuleKey;
  onSelectModule: (module: WallModuleKey) => void;
  onEnterModule: (module: WallModuleKey) => void;
  onShowDetail: (kind: "sources" | "products" | "events") => void;
  dispatching: boolean;
  demo: boolean;
  motionPaused: boolean;
  onToggleMotion: () => void;
  expanded: boolean;
  onToggleExpand: () => void;
}

interface EarthDot {
  latRad: number;
  lonRad: number;
  land: boolean;
  asiaHub: boolean;
}

interface CanvasHitBox {
  x: number;
  y: number;
  w: number;
  h: number;
  moduleKey: WallModuleKey;
}

interface Point2D {
  x: number;
  y: number;
}

const SITE_ORIGIN_HUB = { lat: 31.2, lon: 121.5, dx: 46, dy: 18 } as const;

/** 真实世界主要大陆与群岛经纬度轮廓，用于生成高精度 3D 点阵地球。 */
const CONTINENT_POLYS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // 欧亚大陆主体
  [
    [-9, 37], [-9, 43], [-2, 48], [4, 52], [10, 55], [5, 61], [15, 69], [30, 71], [45, 68], [68, 72],
    [105, 75], [140, 73], [175, 66], [162, 56], [142, 54], [136, 44], [129, 35], [126, 38], [121, 40],
    [122, 31], [118, 24], [110, 20], [108, 12], [103, 1], [100, 8], [97, 16], [89, 22], [80, 8], [76, 8],
    [72, 21], [66, 25], [56, 26], [50, 29], [59, 22], [52, 15], [44, 12], [35, 28], [35, 36], [26, 38],
    [22, 37], [15, 40], [8, 44], [0, 39], [-5, 36],
  ],
  // 日本列岛
  [[130, 31], [135, 34], [141, 36], [145, 44], [141, 45], [139, 39], [132, 34]],
  // 不列颠与爱尔兰
  [[-6, 50], [2, 51], [1, 58], [-6, 58]],
  // 台湾与菲律宾群岛
  [[120, 22], [122, 22], [122, 25.3], [120.5, 25]],
  [[120, 18], [123, 14], [126, 7], [122, 7], [120, 14]],
  // 印尼群岛与新几内亚
  [[95, 5], [105, -6], [102, -6], [95, 2]],
  [[105, -6], [115, -8], [114, -9], [105, -7]],
  [[109, 2], [118, 6], [118, -3], [110, -3]],
  [[132, -2], [148, -9], [146, -10], [131, -4]],
  // 斯里兰卡
  [[79.8, 9.8], [81.8, 7.5], [80.5, 6.0], [79.7, 7.5]],
  // 非洲大陆
  [
    [-17, 15], [-12, 28], [-6, 36], [10, 37], [11, 33], [25, 31], [33, 31], [43, 12], [51, 11],
    [41, -2], [40, -15], [35, -26], [28, -33], [18, -35], [14, -22], [12, -6], [9, 4], [2, 6], [-8, 5], [-15, 11],
  ],
  // 马达加斯加
  [[44, -25], [49, -12], [50, -16], [47, -25]],
  // 澳大利亚
  [[114, -22], [122, -17], [130, -12], [136, -12], [142, -11], [149, -20], [154, -28], [150, -37], [141, -38], [135, -34], [128, -32], [115, -34], [113, -26]],
  // 新西兰
  [[167, -46], [174, -41], [178, -37], [173, -35], [170, -42]],
  // 北美洲与中美洲
  [
    [-168, 66], [-140, 70], [-95, 70], [-64, 60], [-55, 47], [-67, 44], [-75, 35], [-81, 25], [-84, 30],
    [-97, 26], [-97, 19], [-88, 16], [-79, 8], [-84, 9], [-92, 15], [-106, 20], [-112, 31], [-124, 41],
    [-125, 49], [-140, 60], [-160, 59],
  ],
  // 格陵兰
  [[-52, 60], [-40, 65], [-20, 76], [-35, 83], [-68, 78], [-55, 68]],
  // 南美洲
  [[-78, 9], [-62, 10], [-50, 1], [-35, -6], [-38, -15], [-42, -23], [-54, -35], [-65, -43], [-68, -55], [-74, -52], [-72, -35], [-71, -18], [-81, -5]],
];

/** 射线法判定给定经纬度坐标是否落入陆地多边形内。 */
function pointInPoly(lon: number, lat: number, poly: ReadonlyArray<readonly [number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** 预计算 3D 地球等距经纬点阵，仅在模块首次加载时执行一次。 */
const EARTH_DOTS: readonly EarthDot[] = (() => {
  const dots: EarthDot[] = [];
  for (let lat = -76; lat <= 78; lat += 2.6) {
    const latRad = (lat * Math.PI) / 180;
    const stepLon = 2.6 / Math.max(0.24, Math.cos(latRad));
    for (let lon = -180; lon < 180; lon += stepLon) {
      let land = false;
      for (let i = 0; i < CONTINENT_POLYS.length; i += 1) {
        if (pointInPoly(lon, lat, CONTINENT_POLYS[i])) {
          land = true;
          break;
        }
      }
      if (!land && (Math.round(lat) + Math.round(lon)) % 3 !== 0) continue;
      dots.push({
        latRad,
        lonRad: (lon * Math.PI) / 180,
        land,
        asiaHub: land && lat > 2 && lat < 54 && lon > 68 && lon < 146,
      });
    }
  }
  return dots;
})();

/** 兼容绘制圆角矩形路径，避免在缺少原生 roundRect 的上下文抛错。 */
function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/** 将球面经纬度转换为单位三维方向向量。 */
function latLonToVec(latRad: number, lonRad: number): { x: number; y: number; z: number } {
  return {
    x: Math.cos(latRad) * Math.sin(lonRad),
    y: Math.sin(latRad),
    z: Math.cos(latRad) * Math.cos(lonRad),
  };
}

/** 正交球面投影，将球面坐标（含弧线抬升倍率）映射至 2D Canvas 坐标。 */
function projectGeo(
  latRad: number,
  lonRad: number,
  cLatRad: number,
  cLonRad: number,
  cx: number,
  cy: number,
  radius: number,
  lift = 1,
): { x: number; y: number; z: number } {
  const dLon = lonRad - cLonRad;
  const cosLat = Math.cos(latRad);
  const sinLat = Math.sin(latRad);
  const cosC = Math.cos(cLatRad);
  const sinC = Math.sin(cLatRad);
  const cosD = Math.cos(dLon);
  const sinD = Math.sin(dLon);
  const x = cosLat * sinD;
  const y = cosC * sinLat - sinC * cosLat * cosD;
  const z = sinC * sinLat + cosC * cosLat * cosD;
  return { x: cx + x * radius * lift, y: cy - y * radius * lift, z };
}

/** 将折线点列转换为平滑的 Catmull-Rom 三次贝塞尔 SVG 路径。 */
function smoothPath(pts: readonly Point2D[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

/** 估算中英文混排事件胶囊宽度，避免 SVG 文本截断或外溢。 */
function measurePillWidth(label: string): number {
  let width = 22;
  for (const ch of label) {
    width += ch.charCodeAt(0) > 127 ? 11.4 : 6.8;
  }
  return Math.max(88, Math.ceil(width));
}

/** 仅按连续已采集的自然日分段绘制曲线，避免断采区间被误画成跌落至零。 */
function buildCollectedSegments(
  points: readonly CommandTrendPoint[],
  xAt: (index: number) => number,
  yAt: (value: number) => number,
  field: "visits" | "crawls",
): Point2D[][] {
  const segments: Point2D[][] = [];
  let current: Point2D[] = [];
  points.forEach((pt, idx) => {
    if (!pt.trafficCollected) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      return;
    }
    current.push({ x: xAt(idx), y: yAt(pt[field]) });
  });
  if (current.length > 0) segments.push(current);
  return segments;
}

const CHART_W = 1180;
const CHART_H = 202;
const PAD_L = 42;
const PAD_R = 46;
const PAD_T = 36;
const PAD_B = 26;

/** Plan B 中央指挥中枢：3D 点阵地球、AI 专员协同环、双侧透光玻璃翼与全景因果走势图。 */
export function WallCommandHero({
  analytics,
  facts,
  specialists,
  activities,
  issues,
  orders,
  focus,
  activeModule,
  onSelectModule,
  onEnterModule,
  onShowDetail,
  dispatching,
  demo,
  motionPaused,
  onToggleMotion,
  expanded,
  onToggleExpand,
}: WallCommandHeroProps) {
  const [range, setRange] = useState<CommandTrendRange>(30);
  const [showForecast, setShowForecast] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [activeEvent, setActiveEvent] = useState<{ event: CommandCausalEvent; xFrac: number } | null>(null);
  const [systemReduced, setSystemReduced] = useState(false);
  const [userToggledMotion, setUserToggledMotion] = useState(false);
  const [prevMotionPaused, setPrevMotionPaused] = useState(motionPaused);

  if (prevMotionPaused !== motionPaused) {
    setPrevMotionPaused(motionPaused);
    if (prevMotionPaused && !motionPaused) {
      setUserToggledMotion(true);
    }
  }

  const arenaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hitBoxesRef = useRef<CanvasHitBox[]>([]);
  const simTimeRef = useRef(1.65);
  const dispatchBoostRef = useRef(0);
  const prevDispatchingRef = useRef(false);

  const uid = useId().replace(/:/g, "");
  const gradVisitId = `${uid}-visit-area`;
  const gradCrawlId = `${uid}-crawl-area`;
  const gradForecastId = `${uid}-forecast-zone`;

  const effectivePaused = motionPaused || (systemReduced && !userToggledMotion);
  const activeAgent = getRingAgent(activeModule);

  const reasoning = useMemo(
    () =>
      buildAgentReasoning(activeModule, {
        specialists,
        issues,
        orders,
        activities,
        facts,
        analytics,
        focus,
      }),
    [activeModule, specialists, issues, orders, activities, facts, analytics, focus],
  );

  const crawlerRadar = useMemo(() => buildCrawlerRadar(analytics), [analytics]);
  const controlledPages = useMemo(
    () => buildControlledPages(analytics, facts, issues),
    [analytics, facts, issues],
  );
  const markets = useMemo(
    () => buildGlobalMarketNodes(facts, analytics, demo),
    [facts, analytics, demo],
  );
  const trend = useMemo(
    () => buildCommandTrendSeries(analytics, facts, range),
    [analytics, facts, range],
  );

  const latestDrawInputsRef = useRef({
    activeModule,
    markets,
    dispatching,
    effectivePaused,
    online: facts.online,
  });
  latestDrawInputsRef.current = {
    activeModule,
    markets,
    dispatching,
    effectivePaused,
    online: facts.online,
  };

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setSystemReduced(mq.matches);
    const onChange = (ev: MediaQueryListEvent) => {
      setSystemReduced(ev.matches);
      if (ev.matches) setUserToggledMotion(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    setActiveEvent(null);
    setHoveredIdx(null);
  }, [analytics.slug, demo]);

  useEffect(() => {
    if (dispatching && !prevDispatchingRef.current) {
      dispatchBoostRef.current = 1.0;
    }
    prevDispatchingRef.current = dispatching;
  }, [dispatching]);

  /** 绘制单帧 3D 点阵地球、上海主站信标、6 条测地线光弧、外圈专员协同环与光缆脉冲。 */
  const renderCanvasFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const arena = arenaRef.current;
    if (!canvas || !arena) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { activeModule: focusedMod, markets: marketData, effectivePaused: isPaused, online: siteOnline } =
      latestDrawInputsRef.current;
    const W = arena.clientWidth || 960;
    const H = arena.clientHeight || 360;
    if (W <= 0 || H <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.floor(W * dpr));
    const targetH = Math.max(1, Math.floor(H * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = W * 0.5;
    const cy = H * 0.5;
    const hasWings = W >= 720;
    const wingReserve = W >= 1060 ? 536 : hasWings ? 444 : 24;
    const openHalfW = Math.max(140, (W - wingReserve) * 0.5);
    const R = Math.max(46, Math.min(H * 0.285, openHalfW * 0.44, 112));
    const ringRx = Math.min(R * 1.92, openHalfW * 0.64);
    const ringRy = Math.min(H * 0.34, R * 1.22, Math.max(44, H * 0.5 - 42));
    const pillScale = Math.max(0.72, Math.min(1, R / 112));

    const simTime = simTimeRef.current;
    const boost = dispatchBoostRef.current;
    const centerLonDeg = 94 + (isPaused ? 0 : Math.sin(simTime * 0.24) * 3.2);
    const centerLatDeg = 18;
    const cLatRad = (centerLatDeg * Math.PI) / 180;
    const cLonRad = (centerLonDeg * Math.PI) / 180;

    const nextHits: CanvasHitBox[] = [];
    ctx.clearRect(0, 0, W, H);

    // LAYER 1: 极克制中性底光（去掉高饱和赛博蓝紫光斑、四角准星与装饰英文码）
    ctx.save();
    const bgGlow = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 2.2);
    bgGlow.addColorStop(0, `rgba(56, 211, 174, ${(0.07 + boost * 0.06).toFixed(3)})`);
    bgGlow.addColorStop(0.5, "rgba(71, 85, 105, 0.05)");
    bgGlow.addColorStop(1, "rgba(8, 12, 18, 0)");
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // LAYER 2: 贴合地球外缘的 6 模块精准分段状态弧轨（去掉穿墙光纤）
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, ringRx, ringRy, 0, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(100, 116, 139, 0.28)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const dockPositions: Partial<Record<WallModuleKey, Point2D>> = {};
    WALL_RING_AGENTS.forEach((sp) => {
      const isAct = sp.key === focusedMod;
      const sideSign = sp.side === "left" ? -1 : 1;
      const nx = cx + Math.cos(sp.angle) * ringRx;
      const ny = cy + Math.sin(sp.angle) * ringRy;
      dockPositions[sp.key] = { x: nx, y: ny };

      const accentColor = isAct ? "#38D3AE" : "#64748B";
      ctx.beginPath();
      ctx.ellipse(cx, cy, ringRx, ringRy, 0, sp.angle - 0.2, sp.angle + 0.2);
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = isAct ? 0.95 : 0.36;
      ctx.lineWidth = isAct ? 2.6 : 1.4;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.font = "600 11px 'PingFang SC', 'Microsoft YaHei UI', 'Segoe UI', sans-serif";
      const tw = ctx.measureText(sp.label).width;
      const pw = Math.ceil(tw + 20);
      const ph = 22;
      const gap = 8;
      const pillX = sideSign < 0 ? nx - gap - pw : nx + gap;
      const pillY = ny - ph / 2;

      ctx.beginPath();
      ctx.moveTo(sideSign < 0 ? pillX + pw : pillX, ny);
      ctx.lineTo(nx, ny);
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = isAct ? 0.85 : 0.42;
      ctx.lineWidth = isAct ? 1.4 : 1;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(nx, ny, isAct ? 3.8 : 2.6, 0, Math.PI * 2);
      ctx.fillStyle = isAct ? "#38D3AE" : "#94A3B8";
      ctx.fill();

      ctx.fillStyle = isAct ? "#131C28" : "#0D131C";
      ctx.strokeStyle = isAct ? "#38D3AE" : "#243040";
      ctx.lineWidth = isAct ? 1.25 : 1;
      traceRoundedRect(ctx, pillX, pillY, pw, ph, 5);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pillX + 8.5, ny, 2.3, 0, Math.PI * 2);
      ctx.fillStyle = isAct ? "#38D3AE" : "#64748B";
      ctx.fill();

      ctx.fillStyle = isAct ? "#F1F5F9" : "#94A3B8";
      ctx.font = `${isAct ? "650" : "500"} 11px 'PingFang SC', 'Microsoft YaHei UI', 'Segoe UI', sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(sp.label, pillX + 15, ny + 0.5);

      nextHits.push({ x: pillX - 4, y: pillY - 4, w: pw + 8, h: ph + 8, moduleKey: sp.key });
    });
    ctx.restore();

    // LAYER 3: 3D 点阵地球（真实大洲轮廓 + 海洋高光 + 经纬网 + 边缘菲涅尔光晕）
    ctx.save();
    const limbHalo = ctx.createRadialGradient(cx, cy, R * 0.82, cx, cy, R * 1.24);
    limbHalo.addColorStop(0, "rgba(82, 232, 192, 0.06)");
    limbHalo.addColorStop(0.55, "rgba(56, 189, 248, 0.22)");
    limbHalo.addColorStop(0.82, "rgba(82, 232, 192, 0.09)");
    limbHalo.addColorStop(1, "rgba(6, 13, 22, 0)");
    ctx.fillStyle = limbHalo;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.24, 0, Math.PI * 2);
    ctx.fill();

    const oceanGrad = ctx.createRadialGradient(cx - R * 0.34, cy - R * 0.32, R * 0.08, cx, cy, R);
    oceanGrad.addColorStop(0, "#1D4A76");
    oceanGrad.addColorStop(0.35, "#112D4E");
    oceanGrad.addColorStop(0.75, "#08192E");
    oceanGrad.addColorStop(1, "#040D19");
    ctx.fillStyle = oceanGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R - 0.5, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = "rgba(96, 178, 248, 0.13)";
    ctx.lineWidth = 0.75;
    for (let lat = -60; lat <= 60; lat += 30) {
      const latR = (lat * Math.PI) / 180;
      ctx.beginPath();
      let started = false;
      for (let lon = -180; lon <= 180; lon += 5) {
        const p = projectGeo(latR, (lon * Math.PI) / 180, cLatRad, cLonRad, cx, cy, R);
        if (p.z > 0.01) {
          if (!started) {
            ctx.moveTo(p.x, p.y);
            started = true;
          } else {
            ctx.lineTo(p.x, p.y);
          }
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }
    for (let lon = -180; lon < 180; lon += 30) {
      const lonR = (lon * Math.PI) / 180;
      ctx.beginPath();
      let started = false;
      for (let lat = -85; lat <= 85; lat += 5) {
        const p = projectGeo((lat * Math.PI) / 180, lonR, cLatRad, cLonRad, cx, cy, R);
        if (p.z > 0.01) {
          if (!started) {
            ctx.moveTo(p.x, p.y);
            started = true;
          } else {
            ctx.lineTo(p.x, p.y);
          }
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }

    for (let i = 0; i < EARTH_DOTS.length; i += 1) {
      const d = EARTH_DOTS[i];
      const p = projectGeo(d.latRad, d.lonRad, cLatRad, cLonRad, cx, cy, R);
      if (d.land) {
        if (p.z <= 0.02) {
          if (p.z > -0.55 && i % 2 === 0) {
            ctx.fillStyle = "rgba(86, 168, 232, 0.07)";
            ctx.beginPath();
            ctx.arc(p.x, p.y, 0.9, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }
        const alpha = Math.min(0.96, 0.28 + p.z * 0.68);
        const dotR = (1.0 + p.z * 0.65) * Math.max(0.82, pillScale);
        ctx.fillStyle = d.asiaHub
          ? `rgba(128, 240, 232, ${alpha.toFixed(2)})`
          : `rgba(104, 206, 255, ${(alpha * 0.92).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, dotR, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.z > 0.12) {
        ctx.fillStyle = `rgba(74, 138, 206, ${(0.04 + p.z * 0.06).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const fresnel = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    fresnel.addColorStop(0, "rgba(56, 189, 248, 0)");
    fresnel.addColorStop(0.84, "rgba(56, 189, 248, 0.10)");
    fresnel.addColorStop(1, "rgba(82, 232, 192, 0.36)");
    ctx.fillStyle = fresnel;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(98, 224, 244, 0.56)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // LAYER 4: 本站主核信标 + 真实爬虫/来源渠道测地光弧与标牌（零虚假城市）
    const hqLat = (SITE_ORIGIN_HUB.lat * Math.PI) / 180;
    const hqLon = (SITE_ORIGIN_HUB.lon * Math.PI) / 180;
    const hqPt = projectGeo(hqLat, hqLon, cLatRad, cLonRad, cx, cy, R);
    const hqVec = latLonToVec(hqLat, hqLon);

    const projectedMarkets: Array<{
      node: GlobalMarketNode;
      pt: { x: number; y: number; z: number };
      isFocused: boolean;
      hasActivity: boolean;
    }> = [];

    marketData.nodes.forEach((node, mIdx) => {
      const mLat = (node.lat * Math.PI) / 180;
      const mLon = (node.lon * Math.PI) / 180;
      const mPt = projectGeo(mLat, mLon, cLatRad, cLonRad, cx, cy, R);
      const mVec = latLonToVec(mLat, mLon);
      const isFocused = node.moduleKey === focusedMod;
      const hasActivity = (node.visits !== null && node.visits > 0) || node.alert;
      projectedMarkets.push({ node, pt: mPt, isFocused, hasActivity });

      const dot = Math.max(-1, Math.min(1, hqVec.x * mVec.x + hqVec.y * mVec.y + hqVec.z * mVec.z));
      const omega = Math.acos(dot);
      const liftPeak = 0.14 + Math.min(0.24, omega * 0.22);
      const steps = 28;
      const arcPts: Point2D[] = [];

      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps;
        const sinO = Math.sin(omega) || 1;
        const w1 = Math.sin((1 - t) * omega) / sinO;
        const w2 = Math.sin(t * omega) / sinO;
        const vx = hqVec.x * w1 + mVec.x * w2;
        const vy = hqVec.y * w1 + mVec.y * w2;
        const vz = hqVec.z * w1 + mVec.z * w2;
        const len = Math.hypot(vx, vy, vz) || 1;
        const latS = Math.asin(Math.max(-1, Math.min(1, vy / len)));
        const lonS = Math.atan2(vx / len, vz / len);
        const altitude = 1 + liftPeak * Math.sin(Math.PI * t);
        const proj = projectGeo(latS, lonS, cLatRad, cLonRad, cx, cy, R, altitude);
        arcPts.push({ x: proj.x, y: proj.y });
      }

      const arcGrad = ctx.createLinearGradient(hqPt.x, hqPt.y, mPt.x, mPt.y);
      arcGrad.addColorStop(0, "#38D3AE");
      arcGrad.addColorStop(1, hasActivity ? node.color : "#475569");

      const nodeAlpha = hasActivity ? 1 : 0.34;

      ctx.beginPath();
      arcPts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = arcGrad;
      ctx.globalAlpha = (isFocused ? 0.92 : node.alert ? 0.88 : 0.72) * nodeAlpha;
      ctx.lineWidth = isFocused && hasActivity ? 1.9 : hasActivity ? 1.4 : 1.0;
      if (node.alert || !hasActivity) ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      if (hasActivity) {
        const pktSpeed = (isFocused ? 0.38 : 0.25) + (isFocused ? boost * 0.32 : 0);
        const u = (simTime * pktSpeed + mIdx * 0.19) % 1;
        for (let tail = 3; tail >= 0; tail -= 1) {
          const tu = Math.max(0, u - tail * 0.032);
          const fIdx = Math.min(steps - 1, Math.floor(tu * steps));
          const frac = tu * steps - fIdx;
          const a = arcPts[fIdx];
          const b = arcPts[fIdx + 1];
          const px = a.x + (b.x - a.x) * frac;
          const py = a.y + (b.y - a.y) * frac;
          ctx.beginPath();
          ctx.arc(px, py, (isFocused ? 3.0 : 2.2) * (1 - tail * 0.18), 0, Math.PI * 2);
          ctx.fillStyle = tail === 0 ? "#FFFFFF" : node.color;
          ctx.globalAlpha = 1 - tail * 0.24;
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      const dockPt = dockPositions[node.moduleKey];
      if (isFocused && dockPt && hasActivity) {
        ctx.beginPath();
        ctx.moveTo(dockPt.x, dockPt.y);
        ctx.lineTo(mPt.x, mPt.y);
        ctx.strokeStyle = node.color;
        ctx.globalAlpha = 0.36 + boost * 0.28;
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
    });

    // 本站主核青绿信标
    const pulse1 = (simTime * 0.55) % 1;
    const pulse2 = (simTime * 0.55 + 0.5) % 1;
    ctx.beginPath();
    ctx.arc(hqPt.x, hqPt.y, 11.5, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(56, 211, 174, 0.72)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    [pulse1, pulse2].forEach((pVal) => {
      ctx.beginPath();
      ctx.arc(hqPt.x, hqPt.y, 8 + pVal * 16, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(56, 211, 174, ${((1 - pVal) * 0.55).toFixed(2)})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.arc(hqPt.x, hqPt.y, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = "#38D3AE";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(hqPt.x, hqPt.y, 2.0, 0, Math.PI * 2);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();

    // 6 路真实来源标点与防重叠标签胶囊
    projectedMarkets.forEach(({ node, pt, isFocused, hasActivity }) => {
      const displayColor = hasActivity ? node.color : "#475569";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isFocused || node.alert ? 7.6 : 5.4, 0, Math.PI * 2);
      ctx.strokeStyle = displayColor;
      ctx.globalAlpha = hasActivity ? (isFocused || node.alert ? 0.65 : 0.42) : 0.28;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isFocused && hasActivity ? 3.9 : 3.0, 0, Math.PI * 2);
      ctx.fillStyle = displayColor;
      ctx.fill();
      if (hasActivity) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.4, 0, Math.PI * 2);
        ctx.fillStyle = "#FFFFFF";
        ctx.fill();
      }

      const lx = pt.x + node.dx * pillScale;
      const ly = pt.y + node.dy * pillScale;
      ctx.font = "600 10.5px 'PingFang SC', 'Microsoft YaHei UI', 'Segoe UI', sans-serif";
      const nameW = ctx.measureText(node.name).width;
      ctx.font = "700 10px 'JetBrains Mono', 'Cascadia Mono', Consolas, monospace";
      const statW = ctx.measureText(node.statLabel).width;
      const pw = Math.ceil(nameW + statW + 22);
      const ph = 20;
      const px = lx - pw / 2;
      const py = ly - ph / 2;

      const nearX = Math.max(px, Math.min(px + pw, pt.x));
      const nearY = Math.max(py, Math.min(py + ph, pt.y));
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(nearX, nearY);
      ctx.strokeStyle = displayColor;
      ctx.globalAlpha = hasActivity ? 0.55 : 0.28;
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = node.alert
        ? "rgba(28, 14, 18, 0.94)"
        : hasActivity
          ? "rgba(13, 19, 28, 0.94)"
          : "rgba(11, 16, 24, 0.82)";
      ctx.strokeStyle = displayColor;
      ctx.globalAlpha = hasActivity ? (isFocused || node.alert ? 0.92 : 0.65) : 0.42;
      ctx.lineWidth = isFocused && hasActivity ? 1.3 : 1;
      traceRoundedRect(ctx, px, py, pw, ph, 5);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(px + 7, ly, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = displayColor;
      ctx.fill();

      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.font = "600 10.5px 'PingFang SC', 'Microsoft YaHei UI', 'Segoe UI', sans-serif";
      ctx.fillStyle = hasActivity ? "#EEF2F6" : "#64748B";
      ctx.fillText(node.name, px + 12.5, ly + 0.5);

      ctx.font = "700 10px 'JetBrains Mono', 'Cascadia Mono', Consolas, monospace";
      ctx.fillStyle = hasActivity ? node.color : "#64748B";
      ctx.fillText(node.statLabel, px + 12.5 + nameW + 4.5, ly + 0.5);

      nextHits.push({ x: px - 2, y: py - 2, w: pw + 4, h: ph + 4, moduleKey: node.moduleKey });
    });

    // 本站主核标签
    {
      const siteHubLabel = siteOnline ? "本站 · 在线" : "本站 · 待发布";
      const lx = hqPt.x + SITE_ORIGIN_HUB.dx * pillScale;
      const ly = hqPt.y + SITE_ORIGIN_HUB.dy * pillScale;
      ctx.font = "700 11px 'PingFang SC', 'Microsoft YaHei UI', 'Segoe UI', sans-serif";
      const tw = ctx.measureText(siteHubLabel).width;
      const pw = Math.ceil(tw + 20);
      const ph = 22;
      const px = lx - pw / 2;
      const py = ly - ph / 2;

      ctx.beginPath();
      ctx.moveTo(hqPt.x, hqPt.y);
      ctx.lineTo(Math.max(px, Math.min(px + pw, hqPt.x)), Math.max(py, Math.min(py + ph, hqPt.y)));
      ctx.strokeStyle = "#38D3AE";
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = "rgba(10, 22, 24, 0.96)";
      ctx.strokeStyle = "#38D3AE";
      ctx.lineWidth = 1.3;
      traceRoundedRect(ctx, px, py, pw, ph, 5);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px + 8.5, ly, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = "#38D3AE";
      ctx.fill();

      ctx.fillStyle = "#7CEAD0";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(siteHubLabel, px + 14.5, ly + 0.5);
    }

    ctx.restore();
    hitBoxesRef.current = nextHits;
  }, []);

  // 响应容器尺寸变化（含展开/收起侧翼），暂停动效时亦即时重绘静态高分帧。
  useEffect(() => {
    const arena = arenaRef.current;
    if (!arena) return;
    renderCanvasFrame();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => renderCanvasFrame());
    ro.observe(arena);
    return () => ro.disconnect();
  }, [renderCanvasFrame]);

  // 动效主循环：暂停或系统减弱动效时彻底停止 rAF，零空转耗电。
  useEffect(() => {
    renderCanvasFrame();
    if (effectivePaused) return;
    let rafId = 0;
    let lastTs = 0;

    const tick = (ts: number) => {
      if (!lastTs) lastTs = ts;
      const dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;
      simTimeRef.current += dt;
      if (latestDrawInputsRef.current.dispatching) {
        dispatchBoostRef.current = Math.max(0.55, dispatchBoostRef.current - dt * 0.3);
      } else if (dispatchBoostRef.current > 0) {
        dispatchBoostRef.current = Math.max(0, dispatchBoostRef.current - dt * 0.65);
      }
      renderCanvasFrame();
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [effectivePaused, activeModule, markets, dispatching, renderCanvasFrame]);

  /** 点击画布外圈专员胶囊或地球城市标点时切换当前联动专员。 */
  function handleCanvasClick(event: React.MouseEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    for (const hit of hitBoxesRef.current) {
      if (mx >= hit.x && mx <= hit.x + hit.w && my >= hit.y && my <= hit.y + hit.h) {
        onSelectModule(hit.moduleKey);
        return;
      }
    }
  }

  /** 鼠标掠过画布交互节点时切换手型光标。 */
  function handleCanvasPointerMove(event: React.MouseEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    const isOver = hitBoxesRef.current.some(
      (h) => mx >= h.x && mx <= h.x + h.w && my >= h.y && my <= h.y + h.h,
    );
    canvas.style.cursor = isOver ? "pointer" : "default";
  }

  /** 切换动效开关并记录用户主动覆写系统减弱动效偏好。 */
  function handleToggleMotionClick(): void {
    setUserToggledMotion(true);
    onToggleMotion();
  }

  /** 切换趋势周期并重置当前因果弹窗与悬停点。 */
  function handleSelectRange(nextRange: CommandTrendRange): void {
    setRange(nextRange);
    setActiveEvent(null);
    setHoveredIdx(null);
  }

  /** 切换 7 日 AI 推演视锥（样本不足时保持不可用并提示原因）。 */
  function handleToggleForecast(): void {
    if (!trend.forecast) return;
    setShowForecast((prev) => !prev);
  }

  /** 支持使用左右方向键、Home/End 与 Esc 浏览走势图单日明细。 */
  function handleChartKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (!trend.hasSignal || trend.points.length === 0) return;
    const lastIndex = trend.points.length - 1;
    const current = hoveredIdx ?? lastIndex;
    if (event.key === "Escape") {
      setActiveEvent(null);
      setHoveredIdx(null);
      return;
    }
    const targets: Record<string, number> = {
      ArrowLeft: Math.max(0, current - 1),
      ArrowDown: Math.max(0, current - 1),
      ArrowRight: Math.min(lastIndex, current + 1),
      ArrowUp: Math.min(lastIndex, current + 1),
      Home: 0,
      End: lastIndex,
    };
    if (Object.hasOwn(targets, event.key)) {
      event.preventDefault();
      setHoveredIdx(targets[event.key]);
    }
  }

  // 全景走势图 SVG 几何计算
  const forecastActive = showForecast && trend.forecast !== null;
  const forecastCount = forecastActive && trend.forecast ? trend.forecast.points.length : 0;
  const totalCols = Math.max(1, trend.points.length + forecastCount);
  const plotW = CHART_W - PAD_L - PAD_R;
  const plotH = CHART_H - PAD_T - PAD_B;
  const baseY = PAD_T + plotH;

  const xAt = useCallback(
    (idx: number): number =>
      totalCols <= 1 ? PAD_L + plotW / 2 : PAD_L + (idx / (totalCols - 1)) * plotW,
    [totalCols, plotW],
  );
  const yAt = useCallback(
    (val: number): number =>
      PAD_T + plotH - (Math.max(0, val) / Math.max(1, trend.maxTraffic)) * plotH,
    [plotH, trend.maxTraffic],
  );

  const yTicks = useMemo(() => {
    const step = Math.max(1, Math.round(trend.maxTraffic / 3));
    return [0, step, step * 2, trend.maxTraffic];
  }, [trend.maxTraffic]);

  const visitSegments = useMemo(
    () => (trend.hasSignal ? buildCollectedSegments(trend.points, xAt, yAt, "visits") : []),
    [trend.hasSignal, trend.points, xAt, yAt],
  );
  const crawlSegments = useMemo(
    () => (trend.hasSignal ? buildCollectedSegments(trend.points, xAt, yAt, "crawls") : []),
    [trend.hasSignal, trend.points, xAt, yAt],
  );

  const lastPointIdx = Math.max(0, trend.points.length - 1);
  const lastPoint = trend.points[lastPointIdx];
  const barWidth = Math.max(8, Math.min(16, (plotW / Math.max(2, totalCols)) * 0.34));
  const xTickStep = Math.max(1, Math.floor(trend.points.length / 5));

  const forecastGeo = useMemo(() => {
    if (!forecastActive || !trend.forecast || !lastPoint) return null;
    const fVisitPts: Point2D[] = [
      { x: xAt(lastPointIdx), y: yAt(lastPoint.visits) },
      ...trend.forecast.points.map((pt, k) => ({
        x: xAt(lastPointIdx + 1 + k),
        y: yAt(pt.visits),
      })),
    ];
    const fCrawlPts: Point2D[] = [
      { x: xAt(lastPointIdx), y: yAt(lastPoint.crawls) },
      ...trend.forecast.points.map((pt, k) => ({
        x: xAt(lastPointIdx + 1 + k),
        y: yAt(pt.crawls),
      })),
    ];
    const upper = fVisitPts
      .map((p, k) => `${p.x.toFixed(1)},${Math.max(PAD_T, p.y - k * 5.2).toFixed(1)}`)
      .join(" L ");
    const lower = [...fVisitPts]
      .reverse()
      .map((p, k) => {
        const rk = fVisitPts.length - 1 - k;
        return `${p.x.toFixed(1)},${Math.min(baseY, p.y + rk * 6.8).toFixed(1)}`;
      })
      .join(" L ");
    const endPt = fVisitPts[fVisitPts.length - 1];
    const sign = trend.forecast.deltaPct > 0 ? "+" : "";
    return {
      dividerX: fVisitPts[0].x,
      conePath: `M ${upper} L ${lower} Z`,
      visitPath: smoothPath(fVisitPts),
      crawlPath: smoothPath(fCrawlPts),
      endPt,
      badgeText: `线性外推 ${sign}${trend.forecast.deltaPct}%`,
    };
  }, [forecastActive, trend.forecast, lastPoint, lastPointIdx, xAt, yAt, baseY]);

  const hoveredPoint = hoveredIdx !== null ? trend.points[hoveredIdx] : undefined;
  const hoveredValueText = hoveredPoint
    ? `${hoveredPoint.date}${hoveredPoint.daysMerged > 1 ? ` 至 ${hoveredPoint.endDate}` : ""}，真人访问 ${
        hoveredPoint.trafficCollected ? `${hoveredPoint.visits} 次` : "未采集"
      }，爬虫抓取 ${
        hoveredPoint.trafficCollected ? `${hoveredPoint.crawls} 次` : "未采集"
      }，询盘 ${hoveredPoint.inquiries} 条（AI ${hoveredPoint.aiInquiries} 条）`
    : "使用左右方向键查看走势图各周期数据";

  const snapshotTime = useMemo(() => {
    const parsed = Date.parse(analytics.generatedAt);
    if (!Number.isFinite(parsed)) return "当前快照";
    return new Date(parsed).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  }, [analytics.generatedAt]);

  const recentColdEvents = analytics.history.events.slice(0, 2);

  return (
    <section
      className="sf-cmd-stage"
      data-paused={effectivePaused ? "true" : "false"}
      data-expanded={expanded ? "true" : "false"}
      aria-label="站点运行态势与增长走势"
    >
      {/* 顶部克制工具条 */}
      <header className="sf-cmd-header">
        <div className="sf-cmd-header-left">
          <h2 className="sf-cmd-title">站点运行态势与走势</h2>
          <span className="sf-cmd-status-note" title={reasoning.pulseText}>
            {dispatching
              ? `正在向「${reasoning.specialistName}」派发任务…`
              : `当前聚焦：${reasoning.specialistName}`}
          </span>
        </div>

        <div className="sf-cmd-header-right">
          <div className="sf-cmd-seg-group" role="group" aria-label="走势周期切换">
            {([7, 30, 90] as const).map((r) => (
              <button
                key={r}
                type="button"
                className="sf-cmd-seg-btn"
                aria-pressed={range === r}
                onClick={() => handleSelectRange(r)}
              >
                {r}天
              </button>
            ))}
          </div>

          <button
            type="button"
            className="sf-cmd-ctrl-btn"
            data-active={forecastActive ? "true" : "false"}
            aria-pressed={forecastActive}
            aria-disabled={!trend.forecast}
            title={
              trend.forecast
                ? `按近 ${trend.forecast.basisDays} 个有效采集日斜率线性外推 7 天，仅供参考`
                : "需至少 4 天有效访问或抓取样本后可开启线性外推"
            }
            onClick={handleToggleForecast}
          >
            <span>趋势外推</span>
          </button>

          <button
            type="button"
            className="sf-cmd-ctrl-btn"
            title={effectivePaused ? "恢复星图旋转动效" : "暂停星图旋转动效"}
            onClick={handleToggleMotionClick}
          >
            {effectivePaused ? <Play size={12} aria-hidden /> : <Pause size={12} aria-hidden />}
            <span>{effectivePaused ? "恢复动效" : "暂停动效"}</span>
          </button>

          <button
            type="button"
            className="sf-cmd-ctrl-btn"
            title={expanded ? "还原两侧模块栏" : "收起两侧模块栏并放大主内容区"}
            onClick={onToggleExpand}
          >
            {expanded ? <Minimize2 size={12} aria-hidden /> : <Maximize2 size={12} aria-hidden />}
            <span>{expanded ? "还原全景" : "放大内容区"}</span>
          </button>
        </div>
      </header>

      {/* 上半区：3D 全球态势画布 + 左侧核验摘要 + 右侧爬虫与重点页 */}
      <div className="sf-cmd-arena" ref={arenaRef}>
        <canvas
          ref={canvasRef}
          className="sf-cmd-canvas"
          aria-hidden="true"
          onClick={handleCanvasClick}
          onMouseMove={handleCanvasPointerMove}
        />

        {/* 键盘可访问的模块快捷切换条（仅键盘聚焦时浮现） */}
        <div className="sf-cmd-kbd-ring" role="group" aria-label="站点模块快捷切换">
          {WALL_RING_AGENTS.map((sp) => (
            <button
              key={sp.key}
              type="button"
              aria-pressed={activeModule === sp.key}
              onClick={() => onSelectModule(sp.key)}
            >
              {sp.label}
            </button>
          ))}
        </div>

        {/* 左侧信息面板：当前模块核验摘要（去掉表演式三段思考链与重复城市卡片） */}
        <div className="sf-cmd-hud-wing is-left">
          <div className="sf-cmd-glass-cluster">
            <div className="sf-cmd-gc-head">
              <span className="sf-cmd-gc-title">{reasoning.specialistName} · 核验摘要</span>
              <span className="sf-cmd-gc-sub sf-cmd-mono">{snapshotTime}</span>
            </div>
            <ul className="sf-cmd-fact-list">
              {reasoning.steps.map((step, idx) => (
                <li key={`${activeModule}-${idx}`} className="sf-cmd-fact-item">
                  <div className="sf-cmd-fact-meta">
                    <span className="sf-cmd-fact-tag">{step.tag}</span>
                    {step.highlight && <strong className="sf-cmd-fact-hl">{step.highlight}</strong>}
                  </div>
                  <p className="sf-cmd-fact-text">{step.text}</p>
                </li>
              ))}
            </ul>
            <div className="sf-cmd-fact-foot">
              <button
                type="button"
                className="sf-cmd-fact-enter"
                onClick={() => onEnterModule(activeModule)}
              >
                <span>进入{activeAgent.fullTitle}</span>
                <ChevronRight size={13} aria-hidden />
              </button>
            </div>
          </div>
        </div>

        {/* 右侧信息面板：爬虫抓取分布 + 重点监测页面 */}
        <div className="sf-cmd-hud-wing is-right">
          <div className="sf-cmd-glass-cluster">
            <div className="sf-cmd-gc-head">
              <span className="sf-cmd-gc-title">爬虫抓取分布</span>
              <span className="sf-cmd-gc-sub sf-cmd-mono">
                {crawlerRadar.totalHits > 0
                  ? `${crawlerRadar.totalHits.toLocaleString("zh-CN")} 次`
                  : crawlerRadar.collected
                    ? "0 次"
                    : "待采集"}
              </span>
            </div>
            <div className="sf-cmd-crawler-rows">
              {crawlerRadar.rows.map((row) => (
                <div key={row.id} className="sf-cmd-crawler-row">
                  <span className="sf-cmd-crawler-name" title={row.name}>
                    {row.name}
                  </span>
                  <div className="sf-cmd-crawler-track" aria-hidden>
                    <div
                      className="sf-cmd-crawler-fill"
                      style={{ width: `${Math.round(row.ratio * 100)}%` }}
                    />
                  </div>
                  <span className="sf-cmd-crawler-val sf-cmd-mono">
                    {row.statusText}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="sf-cmd-glass-cluster sf-cmd-secondary-cluster">
            <div className="sf-cmd-gc-head is-tight">
              <span className="sf-cmd-gc-title">重点监测页面</span>
              <span className="sf-cmd-gc-sub">点击聚焦</span>
            </div>
            <div className="sf-cmd-page-rows">
              {controlledPages.map((page) => {
                const modInfo = getRingAgent(page.moduleKey);
                return (
                  <div
                    key={page.id}
                    className="sf-cmd-page-row"
                    data-active={activeModule === page.moduleKey ? "true" : "false"}
                  >
                    <button
                      type="button"
                      className="sf-cmd-page-main"
                      title={`${page.name} · ${page.subtitle}（单击聚焦模块，双击进入）`}
                      onClick={() => onSelectModule(page.moduleKey)}
                      onDoubleClick={() => onEnterModule(page.moduleKey)}
                    >
                      <span className="sf-cmd-page-l">
                        <span className="sf-cmd-page-name">{page.name}</span>
                        <span className="sf-cmd-page-sub">{page.subtitle}</span>
                      </span>
                      <span className={`sf-cmd-page-badge is-${page.tone}`}>{page.badge}</span>
                    </button>
                    <button
                      type="button"
                      className="sf-cmd-page-go"
                      aria-label={`进入${modInfo.fullTitle}`}
                      title={`进入${modInfo.fullTitle}`}
                      onClick={() => onEnterModule(page.moduleKey)}
                    >
                      <ChevronRight size={13} aria-hidden />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 下半区：克制锐利的多维增长走势图（去掉加速紫块、发光滤镜与大矩形药丸墙） */}
      <div className="sf-cmd-trend-deck">
        <div className="sf-cmd-td-head">
          <div className="sf-cmd-td-left">
            <span className="sf-cmd-td-title">近 {range} 天访问、抓取与询盘走势</span>
            {facts.inquirySources.length > 0 && (
              <button
                type="button"
                className="sf-cmd-td-link"
                onClick={() => onShowDetail("sources")}
              >
                询盘渠道明细 ›
              </button>
            )}
          </div>
          <div className="sf-cmd-td-legend" aria-hidden="true">
            <span className="sf-cmd-leg-item">
              <span className="sf-cmd-leg-line" />
              真人访问
            </span>
            <span className="sf-cmd-leg-item">
              <span className="sf-cmd-leg-line is-ai" />
              爬虫抓取
            </span>
            <span className="sf-cmd-leg-item">
              <span className="sf-cmd-leg-bar" />
              每日询盘
            </span>
            {forecastActive && (
              <span className="sf-cmd-leg-item">
                <span className="sf-cmd-leg-forecast" />
                7日线性外推
              </span>
            )}
          </div>
        </div>

        <div
          className="sf-cmd-chart-wrap"
          role="slider"
          tabIndex={trend.hasSignal ? 0 : -1}
          aria-label="站点增长走势与变更节点"
          aria-valuemin={1}
          aria-valuemax={Math.max(1, trend.points.length)}
          aria-valuenow={hoveredIdx !== null ? hoveredIdx + 1 : Math.max(1, trend.points.length)}
          aria-valuetext={hoveredValueText}
          onKeyDown={handleChartKeyDown}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {trend.hasSignal ? (
            <>
              <svg
                className="sf-cmd-chart-svg"
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label={`近 ${range} 天访问、抓取与询盘走势`}
                onClick={() => setActiveEvent(null)}
              >
                <defs>
                  <linearGradient id={gradVisitId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#5B9CF0" stopOpacity="0.11" />
                    <stop offset="100%" stopColor="#5B9CF0" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id={gradCrawlId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#94A3B8" stopOpacity="0.08" />
                    <stop offset="100%" stopColor="#94A3B8" stopOpacity="0" />
                  </linearGradient>
                  <linearGradient id={gradForecastId} x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#38D3AE" stopOpacity="0.09" />
                    <stop offset="100%" stopColor="#38D3AE" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {/* 水平参考网格与左纵轴 */}
                {yTicks.map((val, idx) => {
                  const y = yAt(val);
                  return (
                    <g key={`ytick-${idx}`}>
                      <line
                        x1={PAD_L}
                        y1={y}
                        x2={CHART_W - PAD_R}
                        y2={y}
                        stroke="rgba(51, 65, 85, 0.45)"
                        strokeDasharray={val === 0 ? undefined : "3 5"}
                      />
                      <text
                        x={PAD_L - 10}
                        y={val === 0 ? y + 1 : y + 4}
                        textAnchor="end"
                        fill="#64748B"
                        fontSize="11"
                        className="sf-cmd-mono"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* 右纵轴（询盘刻度） */}
                <text
                  x={CHART_W - PAD_R + 8}
                  y={PAD_T + 8}
                  fill="#38D3AE"
                  fontSize="11"
                  className="sf-cmd-mono"
                >
                  {trend.maxInquiries}条
                </text>
                <text
                  x={CHART_W - PAD_R + 8}
                  y={baseY + 3}
                  fill="#64748B"
                  fontSize="11"
                  className="sf-cmd-mono"
                >
                  0
                </text>

                {/* 每日询盘柱（克制实色，无霓虹光晕） */}
                {trend.points.map((pt, i) => {
                  if (pt.inquiries <= 0) return null;
                  const cx = xAt(i);
                  const totalH = (pt.inquiries / Math.max(1, trend.maxInquiries)) * (plotH * 0.56);
                  const aiH = (pt.aiInquiries / Math.max(1, trend.maxInquiries)) * (plotH * 0.56);
                  const orgH = Math.max(0, totalH - aiH);
                  return (
                    <g key={`bar-${pt.date}`}>
                      {orgH > 0 && (
                        <rect
                          x={cx - barWidth / 2}
                          y={baseY - orgH}
                          width={barWidth}
                          height={orgH}
                          rx="1.5"
                          fill="rgba(56, 211, 174, 0.24)"
                          stroke="rgba(56, 211, 174, 0.42)"
                          strokeWidth="0.75"
                        />
                      )}
                      {aiH > 0 && (
                        <rect
                          x={cx - barWidth / 2}
                          y={baseY - orgH - aiH - (orgH > 0 ? 1.5 : 0)}
                          width={barWidth}
                          height={aiH}
                          rx="1.5"
                          fill="#38D3AE"
                        />
                      )}
                    </g>
                  );
                })}

                {/* 真人访问与爬虫抓取锐利折线（去模糊发光） */}
                {visitSegments.map((seg, sIdx) => {
                  if (seg.length === 1) {
                    return (
                      <circle
                        key={`vdot-${sIdx}`}
                        cx={seg[0].x}
                        cy={seg[0].y}
                        r="3.2"
                        fill="#5B9CF0"
                      />
                    );
                  }
                  const linePath = smoothPath(seg);
                  const areaPath = `${linePath} L ${seg[seg.length - 1].x.toFixed(1)} ${baseY} L ${seg[0].x.toFixed(1)} ${baseY} Z`;
                  return (
                    <g key={`vseg-${sIdx}`}>
                      <path d={areaPath} fill={`url(#${gradVisitId})`} />
                      <path
                        d={linePath}
                        fill="none"
                        stroke="#5B9CF0"
                        strokeWidth="1.9"
                      />
                    </g>
                  );
                })}

                {crawlSegments.map((seg, sIdx) => {
                  if (seg.length === 1) {
                    return (
                      <circle
                        key={`cdot-${sIdx}`}
                        cx={seg[0].x}
                        cy={seg[0].y}
                        r="2.8"
                        fill="#9D86E8"
                      />
                    );
                  }
                  const linePath = smoothPath(seg);
                  const areaPath = `${linePath} L ${seg[seg.length - 1].x.toFixed(1)} ${baseY} L ${seg[0].x.toFixed(1)} ${baseY} Z`;
                  return (
                    <g key={`cseg-${sIdx}`}>
                      <path d={areaPath} fill={`url(#${gradCrawlId})`} />
                      <path
                        d={linePath}
                        fill="none"
                        stroke="#9D86E8"
                        strokeWidth="1.6"
                        strokeDasharray="5 4"
                      />
                    </g>
                  );
                })}

                {/* 右侧 7 日线性外推（仅主动开启时呈现） */}
                {forecastGeo && (
                  <g>
                    <line
                      x1={forecastGeo.dividerX}
                      y1={PAD_T}
                      x2={forecastGeo.dividerX}
                      y2={baseY}
                      stroke="rgba(148, 163, 184, 0.35)"
                      strokeDasharray="3 3"
                    />
                    <path d={forecastGeo.conePath} fill={`url(#${gradForecastId})`} />
                    <path
                      d={forecastGeo.visitPath}
                      fill="none"
                      stroke="#38D3AE"
                      strokeWidth="1.6"
                      strokeDasharray="4 4"
                    />
                    <path
                      d={forecastGeo.crawlPath}
                      fill="none"
                      stroke="#9D86E8"
                      strokeWidth="1.35"
                      strokeDasharray="3 4"
                      opacity="0.7"
                    />
                    <circle
                      cx={forecastGeo.endPt.x}
                      cy={forecastGeo.endPt.y}
                      r="3.2"
                      fill="#38D3AE"
                    />
                    <text
                      x={Math.min(CHART_W - PAD_R - 4, forecastGeo.endPt.x)}
                      y={PAD_T + 12}
                      textAnchor="end"
                      fill="#94A3B8"
                      fontSize="10.5"
                      fontWeight="500"
                    >
                      {forecastGeo.badgeText}（仅供参考）
                    </text>
                  </g>
                )}

                {/* 实测末端锚点 */}
                {lastPoint?.trafficCollected && (
                  <g>
                    <circle
                      cx={xAt(lastPointIdx)}
                      cy={yAt(lastPoint.visits)}
                      r="3.4"
                      fill="#0E141D"
                      stroke="#5B9CF0"
                      strokeWidth="1.8"
                    />
                    <circle
                      cx={xAt(lastPointIdx)}
                      cy={yAt(lastPoint.crawls)}
                      r="3"
                      fill="#0E141D"
                      stroke="#9D86E8"
                      strokeWidth="1.6"
                    />
                  </g>
                )}

                {/* X 轴日期刻度 */}
                {trend.points.map((pt, i) => {
                  if (i !== 0 && i !== lastPointIdx && i % xTickStep !== 0) return null;
                  return (
                    <text
                      key={`xt-${pt.date}`}
                      x={xAt(i)}
                      y={CHART_H - 6}
                      textAnchor="middle"
                      fill="#64748B"
                      fontSize="11"
                      className="sf-cmd-mono"
                    >
                      {pt.label}
                    </text>
                  );
                })}
                {forecastActive && (
                  <text
                    x={xAt(totalCols - 1)}
                    y={CHART_H - 6}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="11"
                    className="sf-cmd-mono"
                  >
                    +7日外推
                  </text>
                )}

                {/* 悬停准星 */}
                {hoveredIdx !== null && hoveredPoint && (
                  <line
                    x1={xAt(hoveredIdx)}
                    y1={PAD_T}
                    x2={xAt(hoveredIdx)}
                    y2={baseY}
                    stroke="rgba(148, 163, 184, 0.45)"
                    strokeDasharray="2 3"
                  />
                )}

                {/* 透明逐列悬停热区 */}
                {trend.points.map((pt, i) => {
                  const sliceW = plotW / Math.max(1, totalCols);
                  return (
                    <rect
                      key={`hit-${pt.date}`}
                      x={xAt(i) - sliceW / 2}
                      y={PAD_T}
                      width={sliceW}
                      height={plotH}
                      fill="transparent"
                      style={{ cursor: "crosshair" }}
                      onMouseEnter={() => setHoveredIdx(i)}
                    />
                  );
                })}

                {/* 极简事件锚点（无大矩形药丸墙，点击展开完整详情） */}
                {trend.events.map((ev) => {
                  const pt = trend.points[ev.idx];
                  if (!pt) return null;
                  const ex = xAt(ev.idx);
                  const ey = yAt(Math.max(pt.visits, pt.crawls));
                  const shortText = ev.label.length > 9 ? `${ev.label.slice(0, 8)}…` : ev.label;
                  const isOpened = activeEvent?.event.id === ev.id;
                  const openEv = () => setActiveEvent({ event: ev, xFrac: ex / CHART_W });
                  return (
                    <g
                      key={ev.id}
                      className="sf-cmd-ev-pin"
                      role="button"
                      tabIndex={0}
                      aria-label={`${ev.tag}：${ev.label}，${ev.date}，点击查看详情`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEv();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openEv();
                        }
                      }}
                    >
                      <line
                        x1={ex}
                        y1={20}
                        x2={ex}
                        y2={baseY}
                        stroke={isOpened ? "#38D3AE" : "#475569"}
                        strokeOpacity={isOpened ? 0.85 : 0.55}
                        strokeDasharray="2 3"
                      />
                      <polygon
                        points={`${ex},${ey - 5.5} ${ex + 5.5},${ey} ${ex},${ey + 5.5} ${ex - 5.5},${ey}`}
                        fill={isOpened ? "#38D3AE" : "#0E141D"}
                        stroke={isOpened ? "#38D3AE" : ev.color}
                        strokeWidth="1.6"
                      />
                      <text
                        x={Math.max(PAD_L + 36, Math.min(CHART_W - PAD_R - 36, ex))}
                        y={15}
                        textAnchor="middle"
                        fill={isOpened ? "#F1F5F9" : "#94A3B8"}
                        fontSize="10.5"
                        fontWeight={isOpened ? "600" : "500"}
                      >
                        {shortText}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* 悬停读数浮窗 */}
              {hoveredIdx !== null && hoveredPoint && (
                <div
                  className="sf-cmd-tooltip"
                  style={{
                    left: `${Math.min(76, Math.max(4, (xAt(hoveredIdx) / CHART_W) * 100 + 1.5))}%`,
                  }}
                >
                  <div className="sf-cmd-ct-date">
                    <span className="sf-cmd-mono">
                      {hoveredPoint.daysMerged > 1
                        ? `${hoveredPoint.date.slice(5)} ~ ${hoveredPoint.endDate.slice(5)}`
                        : `${hoveredPoint.date.slice(5)} UTC`}
                    </span>
                    <span className="sf-cmd-ct-badge">
                      {hoveredPoint.daysMerged > 1 ? `日均/${hoveredPoint.daysMerged}日` : "日统计"}
                    </span>
                  </div>
                  <div className="sf-cmd-ct-row">
                    <span>真人访问</span>
                    <strong className="sf-cmd-mono" style={{ color: "#5B9CF0" }}>
                      {hoveredPoint.trafficCollected ? `${hoveredPoint.visits} 次` : "未采集"}
                    </strong>
                  </div>
                  <div className="sf-cmd-ct-row">
                    <span>爬虫抓取</span>
                    <strong className="sf-cmd-mono" style={{ color: "#9D86E8" }}>
                      {hoveredPoint.trafficCollected ? `${hoveredPoint.crawls} 次` : "未采集"}
                    </strong>
                  </div>
                  <div className="sf-cmd-ct-row">
                    <span>{hoveredPoint.daysMerged > 1 ? "区间询盘" : "当日询盘"}</span>
                    <strong className="sf-cmd-mono" style={{ color: "#38D3AE" }}>
                      {hoveredPoint.inquiries} 条（AI {hoveredPoint.aiInquiries} 条）
                    </strong>
                  </div>
                </div>
              )}

              {/* 点击事件节点展开的详情浮层 */}
              {activeEvent && (
                <div
                  className="sf-cmd-event-popover"
                  role="dialog"
                  aria-label="事件详情"
                  style={{
                    left: `${Math.max(22, Math.min(78, activeEvent.xFrac * 100)).toFixed(1)}%`,
                  }}
                >
                  <div className="sf-cmd-ep-head">
                    <span className="sf-cmd-ep-tag">
                      {activeEvent.event.tag} · {activeEvent.event.date}
                    </span>
                    <button
                      type="button"
                      className="sf-cmd-ep-close"
                      aria-label="关闭详情浮层"
                      onClick={() => setActiveEvent(null)}
                    >
                      <X size={14} aria-hidden />
                    </button>
                  </div>
                  <div className="sf-cmd-ep-title">{activeEvent.event.label}</div>
                  <p className="sf-cmd-ep-desc">{activeEvent.event.desc}</p>
                  <div className="sf-cmd-ep-impact">关联记录：{activeEvent.event.impact}</div>
                  <div className="sf-cmd-ep-foot">
                    <button
                      type="button"
                      className="sf-cmd-ep-action"
                      onClick={() => {
                        setActiveEvent(null);
                        onShowDetail("events");
                      }}
                    >
                      <span>查看全部站点变更记录</span>
                      <ChevronRight size={13} aria-hidden />
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* 冷启动诚实空态 */
            <div className="sf-cmd-empty-stage">
              <svg
                className="sf-cmd-empty-grid"
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {[0.2, 0.5, 0.8].map((ratio) => (
                  <line
                    key={ratio}
                    x1={PAD_L}
                    y1={PAD_T + plotH * ratio}
                    x2={CHART_W - PAD_R}
                    y2={PAD_T + plotH * ratio}
                    stroke="rgba(51, 65, 85, 0.36)"
                    strokeDasharray="3 6"
                  />
                ))}
                <line
                  x1={PAD_L}
                  y1={baseY}
                  x2={CHART_W - PAD_R}
                  y2={baseY}
                  stroke="rgba(51, 65, 85, 0.52)"
                />
              </svg>

              <div className="sf-cmd-empty-card">
                <div className="sf-cmd-empty-head">
                  <strong>访问与询盘日志待采集</strong>
                  <span className="sf-cmd-empty-score sf-cmd-mono">
                    {facts.layers > 0
                      ? `八层体检 ${facts.score} 分 · ${facts.passed}/${facts.layers} 层通过 · ${facts.pages} 页`
                      : `技术体检 ${facts.score} 分 · ${facts.pages} 页`}
                  </span>
                </div>
                <div className="sf-cmd-empty-body">
                  {recentColdEvents.length > 0 ? (
                    <ul className="sf-cmd-empty-events">
                      {recentColdEvents.map((ev) => (
                        <li key={ev.id}>
                          <time className="sf-cmd-mono">{ev.date}</time>
                          <span>{ev.title}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="sf-cmd-empty-note">
                      正式上线并产生访问日志后，此处将绘制真人访问、爬虫抓取与每日询盘走势。
                    </p>
                  )}
                  <div className="sf-cmd-empty-actions">
                    <button
                      type="button"
                      className="sf-cmd-empty-btn"
                      onClick={() => onShowDetail("events")}
                    >
                      <span>查看近期变化</span>
                      <ChevronRight size={13} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="sf-cmd-empty-btn is-accent"
                      onClick={() => onEnterModule("seo-geo")}
                    >
                      <span>进入 SEO/GEO 诊断</span>
                      <ChevronRight size={13} aria-hidden />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
