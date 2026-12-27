"use client";

import { useId, useState, type CSSProperties } from "react";
import Image from "next/image";

export type Picture = {
  src: string;
  alt: string;
  width: number;
  height: number;
  mediaRole?: "cutout" | "scene" | "diagram" | "hero";
  focalPoint?: string;
};
export type Item = {
  name: string; sku?: string; summary?: string; categoryName?: string; href: string; image?: Picture;
  keyFacts: { label: string; value: string }[];
};

const SAFE_FOCAL_POINT_RE =
  /^(?:left|right|top|bottom|center|\d{1,3}(?:\.\d+)?%)(?:\s+(?:left|right|top|bottom|center|\d{1,3}(?:\.\d+)?%))?$/i;

/** 根据图片纵横比、媒体角色与焦点坐标推导选款卡片图片属性，避免竖图服饰被强制压缩留白边或裁切畸变。 */
function resolveFinderImageMeta(image: Picture): {
  orientation: "portrait" | "landscape" | "square";
  style?: CSSProperties;
} {
  const isPortrait = image.height > image.width;
  const orientation = isPortrait ? "portrait" : image.height === image.width ? "square" : "landscape";
  const style: CSSProperties = {};
  if (image.mediaRole === "cutout" || image.mediaRole === "diagram") {
    style.objectFit = "contain";
  } else if (isPortrait && image.width > 0 && image.height > 0) {
    const intrinsic = image.width / image.height;
    if (Math.abs(0.75 / intrinsic - 1) > 0.04) {
      style.aspectRatio = `${image.width} / ${image.height}`;
    }
  }
  if (typeof image.focalPoint === "string" && SAFE_FOCAL_POINT_RE.test(image.focalPoint.trim())) {
    style.objectPosition = image.focalPoint.trim();
  }
  return { orientation, style: Object.keys(style).length > 0 ? style : undefined };
}

/** 以产品链接为稳定标识，跨搜索和分类切换保留本页对比项。 */
export function Finder({ items, zh, heading, intro, categoryPage, catalogOnly, primary }: {
  items: Item[]; zh: boolean; heading: string; intro?: string; categoryPage: boolean; catalogOnly?: boolean; primary?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [limit, setLimit] = useState(8);
  const id = useId();
  const groups = Array.from(new Set(items.map(p => p.categoryName).filter(Boolean)));
  const text = query.trim().toLowerCase();
  const found = items.filter(p => (!group || p.categoryName === group) &&
    [p.name, p.sku, p.categoryName, ...p.keyFacts.map(f => f.value)].join(" ").toLowerCase().includes(text));
  const shown = categoryPage ? found : found.slice(0, limit);
  const picks = items.filter(p => selected.includes(p.href));
  const Title = (primary ?? categoryPage) ? "h1" : "h2";
  const labels = Array.from(new Set(picks.flatMap(p => p.keyFacts.map(f => f.label))));
  /** 最多选三款，避免小屏横向对照难以阅读。 */
  function toggle(href: string) {
    setSelected(prev => prev.includes(href) ? prev.filter(v => v !== href) : prev.length < 3 ? [...prev, href] : prev);
  }
  return <section className={catalogOnly ? "ed-wrap ed-picker sf-picker" : "ed-wrap ed-picker"} id="finder" aria-labelledby={id}>
    <div className="ed-eyebrow">{zh ? "产品选型" : "Product index"}</div>
    <Title id={id}>{heading}</Title>
    {intro && <p>{intro}</p>}
    <div className="ed-tools" role="search">
      <input type="search" value={query} aria-label={zh ? "查找款式" : "Search styles"}
        onChange={e => { setQuery(e.target.value); setLimit(8); }}
        placeholder={zh ? "输入款号、品名或款式细节" : "Search codes, names or details"} />
      {groups.length > 1 && <select value={group} aria-label={zh ? "筛选品类" : "Filter collection"}
        onChange={e => { setGroup(e.target.value); setLimit(8); }}>
        <option value="">{zh ? "全部品类" : "All collections"}</option>
        {groups.map(g => <option key={g}>{g}</option>)}
      </select>}
      <output aria-live="polite">{found.length}{zh ? " 条结果" : " results"}</output>
    </div>
    {picks.length > 0 && <div className="ed-compare">
      <div role="status">{zh ? "选款对比" : "Compare"} · {picks.length}/3
        <button type="button" onClick={() => setSelected([])}>{zh ? "清空" : "Clear all"}</button></div>
      <div tabIndex={0} role="region" aria-label={zh ? "款式差异" : "Style differences"}>
        <table><thead><tr><th scope="col">{zh ? "款式" : "Style"}</th>
          {picks.map(p => <th key={p.href} scope="col"><a href={p.href}>{p.sku || p.name} ↗</a>
            <button type="button" onClick={() => toggle(p.href)} aria-label={(zh ? "移除 " : "Remove ") + p.name}>×</button></th>)}
        </tr></thead>
        <tbody>{labels.map(label => <tr key={label}><th scope="row">{label}</th>
          {picks.map(p => <td key={p.href}>{p.keyFacts.find(f => f.label === label)?.value || "—"}</td>)}</tr>)}</tbody></table>
      </div>
    </div>}
    {!found.length && <p>{zh ? "未找到匹配款式。" : "No styles found. "}
      <button type="button" onClick={() => { setGroup(""); setQuery(""); }}>{zh ? "清除筛选" : "Reset filters"}</button></p>}
    <div className="ed-products">{shown.map((p, index) => {
      const chosen = selected.includes(p.href);
      const eager = categoryPage && index === 0;
      const imgMeta = p.image ? resolveFinderImageMeta(p.image) : undefined;
      return <article className="sf-product-card ed-item" key={p.href}>
        <a href={p.href}>
          {p.image && <Image className="ed-style-photo" src={p.image.src} alt={p.image.alt} width={p.image.width} height={p.image.height}
            data-orientation={imgMeta?.orientation} data-media-role={p.image.mediaRole} style={imgMeta?.style}
            sizes="(max-width:600px) 90vw, (max-width:1199px) 45vw, 22vw"
            unoptimized={!/^\/(?:sites\/[a-z0-9-]+\/)?media\//.test(p.image.src)}
            loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} />}
          <small>{p.sku || (zh ? "系列参考" : "Collection")}</small>
          <h3>{p.name} ↗</h3>
        </a>
        {p.summary && <p className="ed-summary">{p.summary}</p>}
        <dl className="sf-product-facts">{p.keyFacts.map(f => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
        <button type="button" aria-label={(chosen ? (zh ? "移出对比 " : "Remove ") : (zh ? "加入对比 " : "Compare ")) + (p.sku || p.name)} disabled={!chosen && picks.length >= 3} aria-pressed={chosen}
          onClick={() => toggle(p.href)}>{chosen ? (zh ? "− 移出对比" : "− Remove") : (zh ? "＋ 加入对比" : "+ Compare")}</button>
      </article>;
    })}</div>
    {shown.length < found.length && <button className="ed-more" type="button" onClick={() => setLimit(limit + 8)}>
      {zh ? "查看更多款式" : "Load more styles"}　{shown.length}/{found.length}</button>}
  </section>;
}
