import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SiteHeader from '../../../../components/SiteHeader';
import SiteFooter from '../../../../components/SiteFooter';
import InquiryForm from '../../../../components/InquiryForm';
import { buildAlternates, buildCanonical, dossier, getBrand, getCategories, getLocales, getProducts, getProductsByCategory, t } from '../../../../lib/dossier';

export const dynamicParams = false;

export function generateStaticParams() {
  return getLocales().flatMap((locale) => dossier.categories.map(({ slug }) => ({ locale, slug })));
}

type PageProps = { params: Promise<{ locale: string; slug: string }> };

function collectionFor(locale: string, slug: string) {
  const category = getCategories(locale).find((item) => item.slug === slug);
  if (!category || !getLocales().includes(locale)) notFound();
  const products = getProductsByCategory(slug, locale).sort((a, b) => a.sku.localeCompare(b.sku, 'en', { numeric: true }));
  const description = category.description || (locale.startsWith('zh') ? `探索${category.name}系列的版型、面料与细节，选择参考款并提交打样需求。` : `Explore the silhouettes, fabrics and details of the ${category.name} collection. Choose a reference look for your sample inquiry.`);
  return { category, products, description };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, slug } = await params;
  const { category, description } = collectionFor(locale, slug);
  const title = `${category.name} | ${getBrand(locale)}`;
  const canonical = buildCanonical(category.href);
  const cover = category.cover;
  return {
    title,
    description,
    alternates: { canonical, languages: buildAlternates(`/categories/${slug}`) },
    openGraph: {
      type: 'website', title, description, url: canonical, siteName: getBrand(locale),
      images: cover ? [{ url: buildCanonical(cover.path), width: cover.width, height: cover.height, alt: t(cover.alt, locale, category.name) }] : [],
    },
  };
}

export default async function CategoryPage({ params }: PageProps) {
  const { locale, slug } = await params;
  const { category, products, description } = collectionFor(locale, slug);
  const zh = locale.startsWith('zh');
  const base = `/${locale}`;
  const categories = getCategories(locale);
  const runway = products.filter((product) => product.primaryImage).slice(0, 3);
  const otherLooks = getProducts(locale).filter((product) => product.categorySlug !== slug).sort((a, b) => a.sku.localeCompare(b.sku, 'en', { numeric: true }));
  const crumbs = [
    { name: zh ? '首页' : 'Home', href: base },
    { name: zh ? '产品系列' : 'Collections', href: `${base}/#collection` },
    { name: category.name, href: category.href },
  ];
  const breadcrumb = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((item, index) => ({ '@type': 'ListItem', position: index + 1, name: item.name, item: buildCanonical(item.href) })),
  };

  return (
    <>
      <SiteHeader locale={locale} />
      <main lang={locale} style={{ overflowWrap: 'anywhere' }}>
        <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb).replace(/</g, '\\u003c') }} />
        <section className='hero' data-sf-section='category-hero' aria-labelledby='category-title'>
          <nav className='wrap' aria-label={zh ? '面包屑' : 'Breadcrumb'} style={{ paddingTop: 25 }}>
            <ol style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12, color: 'var(--muted)' }}>
              {crumbs.map((item, index) => <li key={item.href}>{index > 0 && <span aria-hidden='true' style={{ marginRight: 12 }}>/</span>}{index === crumbs.length - 1 ? <span aria-current='page'>{item.name}</span> : <a href={item.href}>{item.name}</a>}</li>)}
            </ol>
          </nav>
          <div className='wrap hero-inner' style={{ minHeight: 'auto' }}>
            <div className='hero-copy'>
              <div className='eyebrow'>{zh ? '工作室款式' : 'Studio Lookbook'} · {String(products.length).padStart(2, '0')} {zh ? '款' : products.length === 1 ? 'Look' : 'Looks'}</div>
              <h1 className='hero-title' id='category-title'>{category.name}</h1>
              <p className='hero-description'>{description}</p>
              <div className='actions'>
                <a className='button' href='#looks'>{zh ? '查看款式' : 'View the Looks'}<span className='arrow' aria-hidden='true' /></a>
                <a className='text-link' href='#inquiry'>{zh ? '提交打样需求' : 'Start an Inquiry'}</a>
              </div>
            </div>
            {runway.length > 0 && <div className='triptych' style={{ gridTemplateColumns: `repeat(${runway.length}, minmax(0, 1fr))` }}>
              {runway.map((product) => {
                const image = product.primaryImage;
                return image ? <a className='runway-look' href={product.href} key={product.slug} aria-label={`${product.sku} · ${product.name}`} data-sku={product.sku}>
                  <div className='runway-photo'><img src={image.path} alt={t(image.alt, locale, product.name)} width={image.width} height={image.height} fetchPriority='high' /></div>
                  <span className='sku'>{product.sku}</span>
                  <span className='runway-caption' style={{ marginTop: 6 }}>{product.name}</span>
                </a> : null;
              })}
            </div>}
          </div>
        </section>
        <section className='wrap section-pad' id='looks' data-sf-section='category-products' aria-labelledby='looks-title'>
          <div className='eyebrow'>{zh ? '产品系列' : 'The Collection'}</div>
          <h2 id='looks-title'>{zh ? '全部款式' : 'All Looks'}</h2>
          <nav className='showcase-bar' aria-label={zh ? '浏览系列' : 'Browse collections'}>
            <div className='tabs' style={{ justifyContent: 'flex-start' }}>
              <a className='nav-link' href={`${base}/#collection`}>{zh ? '全部系列' : 'All Collections'}</a>
              {categories.map((item) => <a key={item.slug} className='nav-link' href={item.href} aria-current={item.slug === slug ? 'page' : undefined}>{item.name}</a>)}
            </div>
          </nav>
          <div className='product-grid'>
            {products.map((product) => {
              const image = product.primaryImage;
              const attribute = product.attributes?.[0];
              const spec = product.specs[0];
              return <a className='product-card' key={product.slug} href={product.href} data-sku={product.sku}>
                <div className='product-image'>
                  <span className='sku' aria-label={`SKU ${product.sku}`}>{product.sku}</span>
                  {image && <img src={image.path} alt={t(image.alt, locale, product.name)} width={image.width} height={image.height} loading='lazy' />}
                </div>
                <div className='card-meta'><h3>{product.name}</h3><span className='arrow' aria-hidden='true' /></div>
                {product.summary && <p style={{ fontSize: 14, lineHeight: 1.7 }}>{product.summary}</p>}
                {(attribute || spec) && <dl className='card-specs'>
                  {attribute && <div><dt>{t(attribute.label, locale, attribute.key)}</dt><dd>{t(attribute.value, locale)}</dd></div>}
                  {spec && <div><dt>{t(spec.label, locale, spec.key)}</dt><dd>{spec.value}{spec.unit ? ` ${spec.unit}` : ''}</dd></div>}
                </dl>}
              </a>;
            })}
          </div>
          {!products.length && <div className='empty-results'><p>{zh ? '此系列暂无款式。' : 'There are no looks in this collection yet.'}</p><a className='text-link' href={`${base}/#collection`}>{zh ? '查看全部系列' : 'View All Collections'}</a></div>}
          {otherLooks.length > 0 && <nav aria-labelledby='other-looks-title' style={{ marginTop: 52, paddingTop: 26, borderTop: '1px solid var(--line)' }}>
            <h3 className='small-label' id='other-looks-title' style={{ color: 'var(--accent)' }}>{zh ? '其他系列款号' : 'Other Collections by SKU'}</h3>
            <ul style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 32px', marginTop: 16 }}>
              {otherLooks.map((product) => <li key={product.slug}>
                <a className='text-link' href={product.href} data-sku={product.sku} aria-label={`${product.sku} · ${product.name}`} style={{ gap: 10, paddingTop: 8, paddingBottom: 8 }}>
                  <span className='sku'>{product.sku}</span><span>{product.categoryName}</span>
                </a>
              </li>)}
            </ul>
          </nav>}
        </section>
        <section className='inquiry-band' data-sf-section='category-inquiry' id='inquiry' aria-labelledby='inquiry-title'>
          <div className='wrap section-pad inquiry-layout'>
            <div className='inquiry-copy'>
              <div className='eyebrow'>{category.name}</div>
              <h2 id='inquiry-title'>{zh ? '提交打样需求' : 'Start a Sample Inquiry'}</h2>
              <p>{zh ? '请注明参考款号、希望调整的版型、面料方向、尺码范围与目标数量。' : 'Include the SKU of your reference look, the fit changes you have in mind, your fabric direction, size range and target quantities.'}</p>
              <a className='text-link' href={`${base}/fit-development`}>{zh ? '了解样衣开发' : 'Explore Pattern & Fit'}<span className='arrow' aria-hidden='true' /></a>
            </div>
            <InquiryForm locale={locale} productContext={{ sourcePage: category.href }} />
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
