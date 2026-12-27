import React from "react";

export interface SectionContent {
  id: string;
  layout: {
    variant: "article" | "figure" | "blockquote";
    columns: number; radius: number; gap: number; padding: number; accent: string;
    align: "left" | "center" | "right";
    fields: Array<"name" | "detail" | "image" | "link">;
  };
  data: {
    title: string;
    items: Array<{ id: string; name: string; detail: string; image?: string; href?: string }>;
  };
}

/** 预览、托管与导出共用的区块解释器。仅渲染允许的结构和本地链接。 */
export function ForgedSection({ section, linkPrefix = "", mediaPrefix = "", locale }: {
  section: SectionContent; linkPrefix?: string; mediaPrefix?: string; locale: string;
}) {
  const { data, layout } = section;
  const Card = layout.variant === "blockquote" ? "blockquote" : layout.variant === "figure" ? "figure" : "article";
  const label = locale === "zh" ? "查看详情" : locale === "vi" ? "Chi tiết" : "View details";
  return <section data-sf-forged={section.id} style={{
    maxWidth: 1280, margin: "0 auto", padding: "clamp(24px,5vw,72px) 5%", color: "#172634",
    boxSizing: "border-box", textAlign: layout.align, overflowWrap: "anywhere", backgroundColor: "#ffffff",
  }}>
    <h2 style={{ fontSize: "clamp(26px,3vw,44px)", margin: "0 0 1em", color: "inherit" }}>{data.title}</h2>
    <div style={{ display: "grid", gap: layout.gap,
      gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, max(220px,calc((100% - " +
        (layout.columns - 1) * layout.gap + "px) / " + layout.columns + "))),1fr))" }}>
      {data.items.map(item => <Card key={item.id} style={{
        margin: 0, minWidth: 0, borderRadius: layout.radius, padding: layout.padding, background: "#f3f6f8",
        borderTop: "4px solid " + layout.accent, display: "flex", flexDirection: "column", gap: 12, alignItems: "stretch",
      }}>
        {layout.fields.map(field => {
          if (field === "image" && item.image?.startsWith("/media/") && !item.image.includes(".."))
            return <img key={field} src={mediaPrefix + item.image} alt={item.name} loading="lazy" style={{ width: "100%", aspectRatio: "4/3", objectFit: "cover", borderRadius: layout.radius / 2 }} />;
          if (field === "name") return <h3 key={field} style={{ fontSize: 20, color: "inherit", margin: 0 }}>{item.name}</h3>;
          if (field === "detail") return <p key={field} style={{ fontSize: 16, color: "inherit", lineHeight: 1.6, margin: 0 }}>{item.detail}</p>;
          if (field === "link" && item.href && /^\/[a-z-]+\/products\/[a-z0-9-]+$/.test(item.href))
            return <a key={field} href={linkPrefix + item.href} style={{ color: "#134974", textDecoration: "underline", marginTop: "auto" }}>{label}</a>;
          return null;
        })}
      </Card>)}
    </div>
  </section>;
}
