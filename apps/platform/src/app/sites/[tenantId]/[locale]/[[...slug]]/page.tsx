import type { Metadata } from "next";
import { headers } from "next/headers";
import StorefrontPage, {
  generateMetadata as generateBaseMetadata,
} from "../../../../../components/StorefrontPage";
import { recordSiteCrawlerHit } from "../../../../../lib/site-analytics";

interface SiteRouteParams {
  tenantId: string;
  locale: string;
  slug?: string[];
}

/** 补充公开独立站最大摘要与大图预览放行元标签，满足 L2 检索摘要准入规范。 */
export async function generateMetadata(props: {
  params: Promise<SiteRouteParams>;
}): Promise<Metadata> {
  const base = await generateBaseMetadata(props);
  if (!base || Object.keys(base).length === 0) return base;
  return {
    ...base,
    robots: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
      googleBot: {
        index: true,
        follow: true,
        "max-snippet": -1,
        "max-image-preview": "large",
        "max-video-preview": -1,
      },
    },
  };
}

/** 渲染公开独立站 SSR 页面，并安全采集真实访客与搜索/AI 爬虫抓取遥测。 */
export default async function SiteStorefrontPage(props: {
  params: Promise<SiteRouteParams>;
  searchParams: Promise<{ product?: string | string[]; studio?: string | string[] }>;
}) {
  const startedAt = Date.now();
  const { tenantId, locale, slug } = await props.params;
  const rendered = await StorefrontPage(props);

  try {
    const hdrs = await headers();
    if (hdrs.get("x-siteforge-telemetry-probe") !== "1") {
      const routePath = "/" + [locale, ...(slug ?? [])].join("/");
      recordSiteCrawlerHit(tenantId, {
        userAgent: hdrs.get("user-agent") ?? "",
        path: routePath,
        status: 200,
        ttfbMs: Math.max(1, Date.now() - startedAt),
        source: "live_traffic",
      });
    }
  } catch {
    // 遥测写入失败绝不阻断独立站前台 SSR 渲染
  }

  return rendered;
}
