"use client";

import React, { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import {
  BarChart,
  GaugeChart,
  LineChart,
  PieChart,
  RadarChart,
  ScatterChart,
  type BarSeriesOption,
  type GaugeSeriesOption,
  type LineSeriesOption,
  type PieSeriesOption,
  type RadarSeriesOption,
  type ScatterSeriesOption,
} from "echarts/charts";
import {
  AxisPointerComponent,
  DataZoomInsideComponent,
  DataZoomSliderComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  MarkPointComponent,
  RadarComponent,
  TooltipComponent,
  type AxisPointerComponentOption,
  type DataZoomComponentOption,
  type GridComponentOption,
  type LegendComponentOption,
  type MarkLineComponentOption,
  type MarkPointComponentOption,
  type RadarComponentOption,
  type TooltipComponentOption,
} from "echarts/components";
import { LabelLayout } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  RadarChart,
  GaugeChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  AxisPointerComponent,
  DataZoomInsideComponent,
  DataZoomSliderComponent,
  MarkLineComponent,
  MarkPointComponent,
  RadarComponent,
  CanvasRenderer,
  LabelLayout,
]);

export type DashboardChartOption = echarts.ComposeOption<
  | BarSeriesOption
  | LineSeriesOption
  | PieSeriesOption
  | RadarSeriesOption
  | GaugeSeriesOption
  | ScatterSeriesOption
  | GridComponentOption
  | TooltipComponentOption
  | LegendComponentOption
  | AxisPointerComponentOption
  | DataZoomComponentOption
  | MarkLineComponentOption
  | MarkPointComponentOption
  | RadarComponentOption
>;

export interface EChartClickPayload {
  componentType?: string;
  componentSubType?: string;
  seriesName?: string;
  name?: string;
  dataIndex?: number;
  data?: unknown;
}

export interface EChartPanelProps {
  option: DashboardChartOption;
  height?: number;
  ariaLabel: string;
  className?: string;
  onChartClick?: (params: EChartClickPayload) => void;
}

/** 封装按需引入的 ECharts 容器组件，自动响应容器尺寸变化、支持节点点击交互并兼容减弱动态效果偏好。 */
export function EChartPanel({
  option,
  height = 260,
  ariaLabel,
  className,
  onChartClick,
}: EChartPanelProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);
  const clickHandlerRef = useRef<EChartPanelProps["onChartClick"]>(onChartClick);

  useEffect(() => {
    clickHandlerRef.current = onChartClick;
  }, [onChartClick]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const chart = echarts.init(el, undefined, { renderer: "canvas" });
    instanceRef.current = chart;

    const handleClick = (params: echarts.ECElementEvent) => {
      clickHandlerRef.current?.({
        componentType: params.componentType,
        componentSubType: params.componentSubType,
        seriesName: params.seriesName,
        name: params.name,
        dataIndex: params.dataIndex,
        data: params.data,
      });
    };
    chart.on("click", handleClick);

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            chart.resize();
          })
        : null;
    observer?.observe(el);

    return () => {
      chart.off("click", handleClick);
      observer?.disconnect();
      chart.dispose();
      instanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart) return;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    chart.setOption(
      {
        animation: !prefersReducedMotion,
        animationDuration: prefersReducedMotion ? 0 : 420,
        textStyle: {
          fontFamily:
            'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        },
        ...option,
      },
      { notMerge: true, lazyUpdate: true }
    );
    chart.resize();
  }, [option]);

  return (
    <div
      ref={hostRef}
      role="img"
      aria-label={ariaLabel}
      className={className ? `sf-echart-host ${className}` : "sf-echart-host"}
      style={{ blockSize: height }}
    />
  );
}
