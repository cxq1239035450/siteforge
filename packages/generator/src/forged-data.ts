import { VerifiedBlockDataSchema, type EnterpriseDossier, type ForgedLayout, type VerifiedBlockData } from "@siteforge/contracts";

const titles = {
  products: { en: "Product specifications", zh: "产品规格", vi: "Thông số sản phẩm" },
  cases: { en: "Projects", zh: "项目案例", vi: "Dự án" },
  testimonials: { en: "Customer stories", zh: "客户评价", vi: "Phản hồi của khách hàng" },
};

/** 按语种重新绑定当前站点有来源的事实。平台模板永远不携带租户内容。 */
export function verifiedBlockData(dossier: EnterpriseDossier, binding: ForgedLayout["binding"], locale: string): VerifiedBlockData | undefined {
  const title = titles[binding][locale === "zh" || locale === "vi" ? locale : "en"];
  const items: VerifiedBlockData["items"] = [];
  if (binding === "products") {
    for (const product of dossier.products) {
      const spec = product.specs.find(s => s.verifiedSource.trim() && s.label[locale] && s.value.trim());
      if (!spec || !product.names[locale]) continue;
      const image = product.mediaAssets.find(m => m.verifiedSource && /^\/media\/[\w./-]+\.(png|webp|jpe?g|avif)$/i.test(m.path))?.path;
      items.push({ id: product.slug, name: product.names[locale], detail: [spec.label[locale], spec.value, spec.unit].filter(Boolean).join(" "),
        href: "/" + locale + "/products/" + product.slug, ...(image ? { image } : {}) });
    }
  } else if (binding === "cases") {
    for (const study of dossier.caseStudies ?? []) {
      if (study.verifiedSource.trim() && study.title[locale] && study.summary[locale])
        items.push({ id: study.id, name: study.title[locale], detail: study.summary[locale],
          ...(study.image?.verifiedSource && !study.image.path.endsWith(".svg") ? { image: study.image.path } : {}) });
    }
  } else {
    for (const entry of dossier.testimonials ?? []) {
      if (entry.verifiedSource.trim() && entry.quote[locale]) items.push({ id: entry.id, name: entry.author, detail: entry.quote[locale] });
    }
  }
  return items.length ? VerifiedBlockDataSchema.parse({ title, items: items.slice(0, 12) }) : undefined;
}
