import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SiteHeader from '../../../../components/SiteHeader';
import SiteFooter from '../../../../components/SiteFooter';
import InquiryForm from '../../../../components/InquiryForm';
import { buildAlternates, buildCanonical, buildProductJsonLd, dossier, getBrand, getCategories, getLocales, getProductBySlug, getProductsByCategory, t } from '../../../../lib/dossier';

export const dynamicParams = false;

export function generateStaticParams() {
  return getLocales().flatMap((locale) => dossier.products.map(({ slug }) => ({ locale, slug })));
}

type PageProps = { params: Promise<{ locale: string; slug: string }> };

function productFor(locale: string, slug: string) {
  const product = getProductBySlug(slug, locale);
  if (!product || !getLocales().includes(locale)) notFound();
  return product;
}

function jsonLd(value: unknown) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale, slug } = await params;
  const product = productFor(locale, slug);
  const title = `${product.name} · ${product.sku} | ${getBrand(locale)}`;
  const description = product.summary || `${product.name} · ${product.categoryName} · ${getBrand(locale)}`;
  const canonical = buildCanonical(product.href);
  const images = product.mediaAssets.filter((image) => image.path.startsWith('/media/')).map((image) => ({ url: buildCanonical(image.path), width: image.width, height: image.height, alt: t(image.alt, locale, product.name) }));
  return {
    title, description,
    alternates: { canonical, languages: buildAlternates(`/products/${slug}`) },
    openGraph: { type: 'website', title, description, url: canonical, siteName: getBrand(locale), images },
  };
}

export default async function ProductPage({ params }: PageProps) {
  const { locale, slug } = await params;
  const product = productFor(locale, slug);
  const zh = locale.startsWith('zh');
  const base = `/${locale}`;
  const category = getCategories(locale).find((item) => item.slug === product.categorySlug);
  const categoryHref = category?.href || `${base}/#collection`;
  const gallery = product.mediaAssets.filter((image) => image.path.startsWith('/media/'));
  const attributes = (product.attributes || []).filter((item) => t(item.value, locale));
  const faqs = product.faqs.map((item) => ({ question: t(item.question, locale), answer: t(item.answer, locale) })).filter((item) => item.question && item.answer);
  const related = getProductsByCategory(product.categorySlug, locale).filter((item) => item.slug !== slug).sort((a, b) => a.sku.localeCompare(b.sku, 'en', { numeric: true }));
  const rows = product.specs.map((spec) => ({ label: t(spec.label, locale, spec.key), value: `${spec.value}${spec.unit ? ` ${spec.unit}` : ''}`, source: spec.verifiedSource?.trim() || product.verifiedSource?.trim() || '' })).concat(attributes.map((attribute) => ({ label: t(attribute.label, locale, attribute.key), value: t(attribute.value, locale), source: attribute.verifiedSource?.trim() || product.verifiedSource?.trim() || '' })));
  const sources = Array.from(new Set(rows.map((row) => row.source).filter(Boolean)));
  const crumbs = [
    { name: zh ? '首页' : 'Home', href: base },
    { name: category?.name || (zh ? '产品系列' : 'Collections'), href: categoryHref },
    { name: product.name, href: product.href },
  ];
  const breadcrumb = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((item, index) => ({ '@type': 'ListItem', position: index + 1, name: item.name, item: buildCanonical(item.href) })),
  };
  const schema = Object.assign({}, buildProductJsonLd(product, locale), { url: buildCanonical(product.href), category: product.categoryName });
  const faqSchema = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((faq) => ({ '@type': 'Question', name: faq.question, acceptedAnswer: { '@type': 'Answer', text: faq.answer } })) };

  return (
    <>
      <SiteHeader locale={locale} />
      <main lang={locale} style={{ overflowWrap: 'anywhere' }}>
        <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: jsonLd(schema) }} />
        <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumb) }} />
        {faqs.length > 0 && <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: jsonLd(faqSchema) }} />}
        <section className='wrap' data-sf-section='product-detail-hero' aria-labelledby='product-title'>
          <nav aria-label={zh ? '面包屑' : 'Breadcrumb'} style={{ paddingBlock: '26px 34px' }}>
            <ol style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12, color: 'var(--muted)' }}>
              {crumbs.map((item, index) => <li key={item.href}>{index > 0 && <span aria-hidden='true' style={{ marginRight: 12 }}>/</span>}{index === crumbs.length - 1 ? <span aria-current='page'>{item.name}</span> : <a href={item.href}>{item.name}</a>}</li>)}
            </ol>
          </nav>
          <div className='service-hero-inner' style={{ paddingTop: 0, paddingBottom: 'clamp(60px, 7vw, 120px)', alignItems: 'start' }}>
            {gallery.length > 0 && <div style={{ minWidth: 0 }}>
              <figure className='story-visual' id='look-1' style={{ background: 'var(--surface)', paddingBottom: 45 }}>
                <img src={gallery[0].path} width={gallery[0].width} height={gallery[0].height} alt={t(gallery[0].alt, locale, product.name)} fetchPriority='high' />
                <figcaption className='sku'>{product.sku}{gallery.length > 1 ? ` · 01 / ${String(gallery.length).padStart(2, '0')}` : ''}</figcaption>
              </figure>
              {gallery.length > 1 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginTop: 12 }}>
                {gallery.slice(1).map((image, index) => <figure key={`${image.path}-${index}`} className='product-image' id={`look-${index + 2}`}>
                  <img src={image.path} width={image.width} height={image.height} alt={t(image.alt, locale, `${product.name} ${index + 2}`)} loading='lazy' />
                  <figcaption className='sku'>{String(index + 2).padStart(2, '0')}</figcaption>
                </figure>)}
              </div>}
            </div>}
            <div className='service-intro' style={{ minWidth: 0, paddingBlock: 'clamp(12px, 4vw, 72px)', gridColumn: gallery.length ? undefined : '1 / -1' }}>
              <div className='eyebrow'><a href={categoryHref}>{product.categoryName}</a><span>·</span><span>{product.sku}</span></div>
              <h1 id='product-title' style={{ fontSize: 'clamp(43px, 5.1vw, 86px)' }}>{product.name}</h1>
              {product.summary && <p>{product.summary}</p>}
              {attributes.length > 0 && <dl style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 28 }}>
                {attributes.map((attribute) => <div key={attribute.key} style={{ border: '1px solid var(--line)', padding: '10px 15px', maxWidth: '100%' }}>
                  <dt className='small-label' style={{ color: 'var(--accent)' }}>{t(attribute.label, locale, attribute.key)}</dt>
                  <dd style={{ marginTop: 4, fontSize: 14 }}>{t(attribute.value, locale)}</dd>
                </div>)}
              </dl>}
              <div className='actions' style={{ marginTop: 34 }}>
                <a className='button' style={{ marginTop: 0 }} href='#inquiry'>{zh ? '立即询样' : 'Request a Sample'}<span className='arrow' aria-hidden='true' /></a>
                {rows.length > 0 && <a className='text-link' href='#specifications'>{zh ? '查看规格' : 'View Specifications'}</a>}
              </div>
              <div style={{ marginTop: 36, borderTop: '1px solid var(--line)', paddingTop: 20 }}>
                <a className='text-link' href={`${base}/fit-development`}>{zh ? '了解制版与试穿' : 'Pattern & Fit Development'}<span className='arrow' aria-hidden='true' /></a>
              </div>
            </div>
          </div>
        </section>
        {rows.length > 0 && <section className='section-surface' id='specifications' data-sf-section='spec-table' aria-labelledby='spec-title'>
          <div className='wrap section-pad faq-layout'>
            <div><div className='eyebrow'>{product.sku}</div><h2 id='spec-title'>{zh ? '款式规格' : 'Specifications'}</h2></div>
            <div style={{ minWidth: 0 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', textAlign: 'left', fontSize: 14 }}>
                <caption className='sr-only'>{product.name} · {zh ? '规格参数' : 'Specifications'}</caption>
                <thead><tr style={{ borderBlock: '1px solid var(--line)' }}>
                  <th scope='col' className='small-label' style={{ width: '38%', paddingBlock: 16 }}>{zh ? '项目' : 'Detail'}</th>
                  <th scope='col' className='small-label' style={{ paddingBlock: 16 }}>{zh ? '参数' : 'Value'}</th>
                  {sources.length > 0 && <th scope='col' className='small-label' style={{ width: 72, textAlign: 'right' }}>{zh ? '来源' : 'Source'}</th>}
                </tr></thead>
                <tbody>{rows.map((row, index) => {
                  const sourceNumber = sources.indexOf(row.source) + 1;
                  return <tr key={`${row.label}-${index}`} style={{ borderBottom: '1px solid var(--line)' }}>
                    <th scope='row' style={{ padding: '19px 12px 19px 0', fontWeight: 500 }}>{row.label}</th>
                    <td style={{ color: 'var(--muted)', paddingBlock: 19 }}>{row.value}</td>
                    {sources.length > 0 && <td style={{ textAlign: 'right' }}>{sourceNumber > 0 && <a className='text-link' href={`#source-${sourceNumber}`} aria-label={`${zh ? '查看来源' : 'View source'} ${sourceNumber} · ${row.label}`} style={{ color: 'var(--accent)' }}>[{sourceNumber}]</a>}</td>}
                  </tr>;
                })}</tbody>
              </table>
              {sources.length > 0 && <div style={{ marginTop: 30 }}>
                <h3 className='small-label' style={{ color: 'var(--accent)', marginBottom: 12 }}>{zh ? '原件来源' : 'Source References'}</h3>
                <ol style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.8 }}>
                  {sources.map((source, index) => <li key={source} id={`source-${index + 1}`} style={{ paddingBlock: 5 }}>[{index + 1}] {source}</li>)}
                </ol>
              </div>}
            </div>
          </div>
        </section>}
        {product.applications.length > 0 && <section className='wrap section-pad faq-layout' data-sf-section='product-applications' aria-labelledby='applications-title'>
          <div><div className='eyebrow'>{product.categoryName}</div><h2 id='applications-title'>{zh ? '适用场景' : 'Occasions'}</h2></div>
          <ul style={{ borderTop: '1px solid var(--line)' }}>
            {product.applications.map((application, index) => <li key={`${application}-${index}`} style={{ display: 'flex', alignItems: 'center', gap: 24, borderBottom: '1px solid var(--line)', paddingBlock: 22 }}>
              <span className='step-number' style={{ margin: 0 }}>{String(index + 1).padStart(2, '0')}</span><span style={{ fontFamily: 'var(--serif)', fontSize: 'clamp(24px, 2.3vw, 38px)', lineHeight: 1.2 }}>{application}</span>
            </li>)}
          </ul>
        </section>}
        {faqs.length > 0 && <section className='wrap section-pad faq-layout' data-sf-section='product-faq' aria-labelledby='faq-title' style={{ borderTop: '1px solid var(--line)' }}>
          <div><div className='eyebrow'>{zh ? '开发须知' : 'Studio Notes'}</div><h2 id='faq-title'>{zh ? '常见问题' : 'Frequently Asked Questions'}</h2></div>
          <div className='faq-list'>{faqs.map((faq, index) => <details key={index}><summary>{faq.question}</summary><p>{faq.answer}</p></details>)}</div>
        </section>}
        {related.length > 0 && <section className='wrap section-pad' data-sf-section='related-products' aria-labelledby='related-title' style={{ borderTop: '1px solid var(--line)' }}>
          <div className='eyebrow'>{product.categoryName}</div>
          <div className='showcase-head' style={{ flexWrap: 'wrap', marginBottom: 38 }}>
            <h2 id='related-title'>{zh ? '同系列款式' : 'Related Looks'}</h2>
            <a className='text-link' href={categoryHref}>{zh ? '查看系列' : 'View Collection'}<span className='arrow' aria-hidden='true' /></a>
          </div>
          <div className='product-grid'>{related.map((item) => {
            const image = item.primaryImage;
            return <a className='product-card' href={item.href} key={item.slug}>
              <div className='product-image'><span className='sku'>{item.sku}</span>{image && <img src={image.path} alt={t(image.alt, locale, item.name)} width={image.width} height={image.height} loading='lazy' />}</div>
              <div className='card-meta'><h3>{item.name}</h3><span className='arrow' aria-hidden='true' /></div>
              <span className='small-label'>{item.categoryName}</span>
            </a>;
          })}</div>
        </section>}
        <section className='inquiry-band' id='inquiry' data-sf-section='product-inquiry' aria-labelledby='inquiry-title'>
          <div className='wrap section-pad inquiry-layout'>
            <div className='inquiry-copy'><div className='eyebrow'>{zh ? '联系工作室' : 'Sample Development'}</div><h2 id='inquiry-title'>{zh ? '立即询样' : 'Request a Sample'}</h2>
              <p>{zh ? '请说明希望保留或调整的款式细节，并提供面料方向、尺码范围与目标数量。' : 'Tell us which details you would like to keep or adjust. Include your preferred fabric, size range and target quantities.'}</p>
              {dossier.contact.email && <a className='text-link' href={`mailto:${dossier.contact.email}`}>{dossier.contact.email}</a>}
            </div>
            <InquiryForm locale={locale} productContext={{ productName: product.name, sku: product.sku, sourcePage: product.href }} />
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
