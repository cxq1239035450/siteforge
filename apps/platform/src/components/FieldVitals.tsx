"use client";

import { useCallback } from "react";
import { useReportWebVitals } from "next/web-vitals";
import type { VitalTicket } from "@siteforge/contracts";
import { postVital } from "./vital-transport";

/** 只提交三项页面体验数值，忽略自动化浏览器、用户拒绝信号和其他性能条目。 */
export function FieldVitals({ ticket }: { ticket: VitalTicket }) {
  const report = useCallback<Parameters<typeof useReportWebVitals>[0]>(({ name, value }) => {
    if (navigator.webdriver || navigator.doNotTrack === "1" ||
        ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl === true) ||
        (name !== "LCP" && name !== "CLS" && name !== "INP") || !Number.isFinite(value)) return;
    void postVital({ ticket, name, value }).catch(() => undefined);
  }, [ticket]);
  useReportWebVitals(report);
  return null;
}
