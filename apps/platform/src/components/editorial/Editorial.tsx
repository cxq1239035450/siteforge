import type { CSSProperties, ReactNode } from "react";
import Image from "next/image";
import { Finder, type Item, type Picture } from "./Finder";

type BlockPresentation = {
  variant?: string;
  tone?: "default" | "tinted" | "dark" | "brand";
  columns?: "2" | "3" | "4";
  mediaRatio?: "auto" | "16:9" | "4:3" | "1:1" | "3:4";
};
type Block = { blockId: string; blockType: string; props: unknown; presentation?: BlockPresentation };
type Page = { route: string; locale: string; pageType: string; blocks: Block[] };
type Context = {
  blocks: Block[]; pages: Page[]; brand: string; locale: string; pageType: string;
  linkPrefix?: string; mediaPrefix?: string; catalogOnly?: boolean;
};
type MediaPicture = Picture & {
  mediaRole?: "cutout" | "scene" | "diagram" | "hero";
  focalPoint?: string;
};
type Hero = {
  headline: string; subheadline: string; heroImage?: MediaPicture; primaryCtaLabel: string;
  primaryCtaHref: string; secondaryCtaHref?: string; secondaryCtaLabel?: string;
  badge?: string; metrics: { value: string; unit?: string; label: string }[];
};
type Category = { name: string; href: string; description: string; productCount: number; coverImage?: MediaPicture };
type Grid = { heading: string; subheading?: string; products: Array<Item & { image?: MediaPicture }> };
type Row = { label: string; value: string; unit?: string; verifiedSource: string };

const SAFE_FOCAL_POINT_RE =
  /^(?:left|right|top|bottom|center|\d{1,3}(?:\.\d+)?%)(?:\s+(?:left|right|top|bottom|center|\d{1,3}(?:\.\d+)?%))?$/i;

/** 将区块视觉表现透传为标准 data-* 属性，避免编辑部模板覆盖时丢失变体、色调、列数与画幅。 */
function presentationAttrs(presentation?: BlockPresentation): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (presentation?.variant) attrs["data-variant"] = presentation.variant;
  if (presentation?.tone && presentation.tone !== "default") attrs["data-tone"] = presentation.tone;
  if (presentation?.columns) attrs["data-columns"] = presentation.columns;
  if (presentation?.mediaRatio && presentation.mediaRatio !== "auto") {
    attrs["data-media-ratio"] = presentation.mediaRatio;
  }
  return attrs;
}

/** 从可选的媒体角色与焦点坐标构造安全的图片排版样式。 */
function imageStyle(p: MediaPicture): CSSProperties | undefined {
  const style: CSSProperties = {};
  if (p.mediaRole === "cutout" || p.mediaRole === "diagram") {
    style.objectFit = "contain";
  }
  if (typeof p.focalPoint === "string" && SAFE_FOCAL_POINT_RE.test(p.focalPoint.trim())) {
    style.objectPosition = p.focalPoint.trim();
  }
  return Object.keys(style).length > 0 ? style : undefined;
}

/** 产品资料只展示原件中有记录的属性；文件名和内部锚点不直接暴露给访客。 */
function evidence(source: string, zh: boolean) {
  const page = /#p(?:age)?[=:]?(\d+)/i.exec(source)?.[1];
  return page ? (zh ? "画册第 " + page + " 页" : "Catalogue, p. " + page) : (zh ? "产品资料" : "Product notes");
}

/** 仅替换有明确数据来源的目录模块，保留 AI 编排的顺序、区块视觉属性、其他默认区块及询盘校验。 */
export function editorialSections({ blocks, pages, brand, locale, pageType, linkPrefix = "", mediaPrefix = "", catalogOnly = false }: Context) {
  const sections: Record<string, ReactNode> = {};
  const zh = locale === "zh";
  const home = pageType === "home";
  const categoryPage = pageType === "category-index";
  const nextImg = (p: MediaPicture) => ({
    src: p.src.startsWith("/media/") ? mediaPrefix + p.src : p.src,
    alt: p.alt,
    width: p.width,
    height: p.height,
  });
  const finderPicture = (p: MediaPicture): Picture => ({
    ...nextImg(p),
    ...(p.mediaRole ? { mediaRole: p.mediaRole } : {}),
    ...(p.focalPoint ? { focalPoint: p.focalPoint } : {}),
  });
  const directory = blocks.find(b => b.blockType === "CategoryMatrixBlock")?.props as {categories: Category[]} | undefined;
  const categories = directory?.categories ?? [];
  const hasFinder = blocks.some(b => b.blockType === "ProductShowcaseGridBlock");
  const base = linkPrefix + "/" + locale;
  for (const [index, block] of blocks.entries()) {
    const Heading = index === 0 ? "h1" : "h2";
    const { blockId, props, blockType, presentation } = block;
    const presAttrs = presentationAttrs(presentation);
    if (catalogOnly && blockType !== "ProductShowcaseGridBlock") continue;
    if (home && blockType === "HeroMetricsBlock") {
      const hero = props as Hero;
      if (!hero.heroImage) continue;
      sections[blockId] = <>
        <section className="ed-hero" {...presAttrs}>
          <Image {...nextImg(hero.heroImage)} style={imageStyle(hero.heroImage)}
            data-media-role={hero.heroImage.mediaRole}
            sizes="100vw" fetchPriority="high" loading="eager"
            unoptimized={mediaPrefix.startsWith("/preview/") || !hero.heroImage.src.startsWith("/media/")} />
          <div className="ed-wrap">
            <div className="ed-label">{brand}{hero.badge && "　/　" + hero.badge}</div>
            <Heading>{hero.headline}</Heading>
            <p>{hero.subheadline}</p>
            <div className="ed-buttons">
              {hero.secondaryCtaHref && <a href={linkPrefix + hero.secondaryCtaHref}>{hero.secondaryCtaLabel} <span aria-hidden="true">↓</span></a>}
              <a href={linkPrefix + hero.primaryCtaHref}>{hero.primaryCtaLabel} <span aria-hidden="true">↗</span></a>
            </div>
          </div>
        </section>
        {categories.length > 0 && <nav className="ed-quick ed-wrap" aria-label={zh ? "常用品类" : "Collection shortcuts"}>
          {categories.slice(0,4).map(c => <a key={c.href} href={linkPrefix+c.href}>{c.name}<sup>{c.productCount}</sup></a>)}
          {hasFinder && <a href="#finder"><svg width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 7 7"/></svg>
            {zh ? "按款号搜索" : "Find a style"}</a>}
        </nav>}
      </>;
    }
    if (home && blockType === "CategoryMatrixBlock") {
      sections[blockId] = <section id="catalog" className="ed-wrap ed-catalog" {...presAttrs}>
        <div className="ed-eyebrow">{zh ? "系列目录" : "Collections"}</div>
        <Heading>{zh ? "按品类选款" : "Explore the range"}</Heading>
        <div className="ed-grid">
          {categories.map(c => <a href={linkPrefix+c.href} key={c.href}>
            {c.coverImage && <Image {...nextImg(c.coverImage)} style={imageStyle(c.coverImage)}
              data-media-role={c.coverImage.mediaRole}
              data-orientation={c.coverImage.height > c.coverImage.width ? "portrait" : "landscape"}
              sizes="(max-width:800px) 46vw, (max-width:1120px) 30vw, 18vw"
              unoptimized={mediaPrefix.startsWith("/preview/") || !c.coverImage.src.startsWith("/media/")} loading="lazy" alt="" />}
            <div><strong>{c.name}　↗</strong><p>{c.description}</p></div>
          </a>)}
        </div>
      </section>;
    }
    if ((home || categoryPage) && blockType === "ProductShowcaseGridBlock") {
      const grid = props as Grid;
      const collections = home ? pages.filter(p=>p.locale===locale && p.pageType==="category-index")
        .map(p=>p.blocks.find(b=>b.blockType==="ProductShowcaseGridBlock")?.props as Grid | undefined) : [];
      // 按系列轮换第一款，首批可见结果不会被同一系列占满。
      const all = collections.flatMap(c=>c?.products.map((p,i)=>({p,i})) ?? []).sort((a,b)=>a.i-b.i).map(row=>row.p);
      // 标准版首批沿用总控选出的实拍款，其余系列也能从首页直接搜索。
      const featured = new Set(grid.products.map(p => p.href));
      const pool = catalogOnly ? [...grid.products, ...all.filter(p => !featured.has(p.href))] : all;
      const items = (pool.length ? pool : grid.products).map(({name,sku,href,image:photo,categoryName,keyFacts,summary})=>
        ({name,sku,categoryName,href:linkPrefix+href,image:photo && finderPicture(photo),keyFacts,summary:catalogOnly ? summary : undefined}));
      const finderEl = <Finder zh={zh} categoryPage={categoryPage} items={items} catalogOnly={catalogOnly} primary={index === 0}
        heading={home ? (zh ? "查找与比较款式" : "Find and compare styles") : grid.heading}
        intro={home ? (zh ? "可同时对比三款，选定后进入详情咨询样品。" : "Compare up to three styles, then open a style to ask for a sample.") : grid.subheading} />;
      const needsHost = (home && !categories.length) || Object.keys(presAttrs).length > 0;
      sections[blockId] = needsHost
        ? <div id={home && !categories.length ? "catalog" : undefined} {...presAttrs}>{finderEl}</div>
        : finderEl;
    }
    if (blockType === "ProductSpecTableBlock") {
      const data = props as {specs: Row[]; attributes?: Row[]; productName:string; gallery?:MediaPicture[]};
      const rows = [...data.specs, ...(data.attributes ?? [])];
      if (!rows.length || (data.gallery?.length ?? 0)>1) continue;
      sections[blockId] = <section className="ed-wrap ed-facts" {...presAttrs}>
        <Heading>{zh ? "选款依据" : "Style details"}</Heading>
        <table><caption>{data.productName}</caption><tbody>
          {rows.map(r=><tr key={r.label}><th scope="row">{r.label}</th>
            <td className="sf-td-mono">{r.value} {r.unit}</td><td>{evidence(r.verifiedSource, zh)}</td></tr>)}
        </tbody></table>
      </section>;
    }
    if (blockType === "FactoryProofGalleryBlock" && (home || pageType==="about")) {
      const data = props as {heading:string;methodology?:string;gallery?:MediaPicture[];metrics?:Hero["metrics"];certifications:string[];clientRegions:string[]};
      if (!data.gallery?.length || data.certifications.length || data.clientRegions.length) continue;
      sections[blockId] = <section className="ed-factory" {...presAttrs}><div className="ed-wrap">
        <div className="ed-label">{zh ? "生产基地" : "Manufacturing"}</div>
        <Heading>{data.heading}</Heading>
        {data.methodology && <p>{data.methodology}</p>}
        <dl>{data.metrics?.map(m=><div key={m.label}><dt>{m.label}</dt><dd>{m.value} {m.unit}</dd></div>)}</dl>
        <div className="ed-photos">{data.gallery.slice(0,home ? 3 : undefined).map((p,i)=>
          <figure key={p.src}><Image {...nextImg(p)} style={imageStyle(p)} data-media-role={p.mediaRole}
            sizes="(max-width:800px) 90vw, 30vw"
            unoptimized={mediaPrefix.startsWith("/preview/") || !p.src.startsWith("/media/")} loading={i===0 && index===0?"eager":"lazy"} /><figcaption>{p.alt}</figcaption></figure>)}</div>
        {home && <a href={base+"/about"}>{zh ? "了解集团与生产基地" : "Explore the group and facilities"} ↗</a>}
      </div></section>;
    }
  }
  return sections;
}
