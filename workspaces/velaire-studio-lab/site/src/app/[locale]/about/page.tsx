import type { Metadata } from 'next';
import SiteHeader from '../../../components/SiteHeader';
import SiteFooter from '../../../components/SiteFooter';
import InquiryForm from '../../../components/InquiryForm';
import { buildAlternates, buildCanonical, buildOrganizationJsonLd, dossier, getBrand, getLocales, getProducts, t } from '../../../lib/dossier';

export const dynamicParams = false;

export function generateStaticParams() {
  return getLocales().map((locale) => ({ locale }));
}

type PageProps = { params: Promise<{ locale: string }> };
const suffix = '/about';

function copy(locale: string) {
  const zh = locale.startsWith('zh');
  return {
    title: zh ? '关于工作室' : 'The Studio',
    description: t(dossier.companyProfile?.summary, locale, zh ? '我们与独立女装品牌合作，从制版、样衣试穿到小批量成衣生产。' : 'We work with independent womenswear labels on pattern cutting, fit samples and small-batch production.'),
  };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const content = copy(locale);
  const title = `${content.title} | ${getBrand(locale)}`;
  const canonical = buildCanonical(`/${locale}${suffix}`);
  const image = dossier.factoryMedia?.find((item) => item.path.startsWith('/media/'));
  return {
    title, description: content.description,
    alternates: { canonical, languages: buildAlternates(suffix) },
    openGraph: { type: 'website', title, description: content.description, url: canonical, siteName: getBrand(locale), images: image ? [{ url: buildCanonical(image.path), width: image.width, height: image.height, alt: t(image.alt, locale, content.title) }] : [] },
  };
}

export default async function AboutPage({ params }: PageProps) {
  const { locale } = await params;
  const zh = locale.startsWith('zh');
  const base = `/${locale}`;
  const page = `${base}${suffix}`;
  const brand = getBrand(locale);
  const { title, description } = copy(locale);
  const { factoryMetrics, manufacturingMethodology, certifications, clientRegions } = dossier.trustSignals;
  const methodology = t(manufacturingMethodology, locale);
  const gallery = (dossier.factoryMedia || []).filter((image) => image.path.startsWith('/media/'));
  const runway = getProducts(locale).filter((product) => product.primaryImage).sort((a, b) => a.sku.localeCompare(b.sku, 'en', { numeric: true })).slice(0, 3);
  const addresses = dossier.contact.addresses.filter((address) => t(address.fullAddress, locale));
  const stages = dossier.processSteps || [];
  const schema = { '@context': 'https://schema.org', '@type': 'AboutPage', name: title, description, url: buildCanonical(page), mainEntity: buildOrganizationJsonLd(locale) };
  const formatMetric = (value: string) => value.trim() && Number.isFinite(Number(value)) ? Number(value).toLocaleString(locale) : value;

  return (
    <>
      <SiteHeader locale={locale} />
      <main lang={locale} style={{ overflowWrap: 'anywhere' }}>
        <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} />
        <section className='hero' data-sf-section='factory-overview' aria-labelledby='studio-title'>
          <div className='wrap hero-inner'>
            <div className='hero-copy'>
              <div className='eyebrow'>{brand}{dossier.foundedYear ? ` · ${zh ? '创立于' : 'Est.'} ${dossier.foundedYear}` : ''}</div>
              <h1 className='hero-title editorial-title' id='studio-title'>{zh ? title : <>The <em>Studio</em></>}</h1>
              <p className='hero-description'>{description}</p>
              {dossier.legalName && dossier.legalName !== brand && <p className='small-label' style={{ marginTop: 20 }}>{dossier.legalName}</p>}
              <div className='actions'>
                <a className='button' href={`${base}/#collection`}>{zh ? '查看系列' : 'View Collection'}<span className='arrow' aria-hidden='true' /></a>
                <a className='text-link' href='#inquiry'>{zh ? '提交开发需求' : 'Start an Inquiry'}</a>
              </div>
            </div>
            {runway.length > 0 && <div className='triptych' style={{ gridTemplateColumns: `repeat(${runway.length}, minmax(0, 1fr))` }}>
              {runway.map((product) => {
                const image = product.primaryImage;
                return image ? <a className='runway-look' key={product.slug} href={product.href} aria-label={`${product.sku} · ${product.name}`}>
                  <div className='runway-photo'><img src={image.path} width={image.width} height={image.height} alt={t(image.alt, locale, product.name)} fetchPriority='high' /></div>
                  <span className='sku'>{product.sku}</span>
                </a> : null;
              })}
            </div>}
          </div>
        </section>
        {factoryMetrics.length > 0 && <section className='metrics' data-sf-section='factory-metrics' aria-label={zh ? '打样与生产能力' : 'Sampling and production capacity'}>
          <div className='wrap metric-grid' style={{ rowGap: 26 }}>
            {factoryMetrics.map((metric) => <div className='metric' key={metric.key}>
              <span className='metric-value'>{formatMetric(metric.value)}</span>
              <div className='metric-copy'>{metric.unit && <span className='metric-unit'>{metric.unit}</span>}<span className='metric-caption'>{t(metric.label, locale, metric.key)}</span></div>
            </div>)}
          </div>
        </section>}
        {gallery.length > 0 && <section className='wrap section-pad' data-sf-section='factory-gallery' aria-labelledby='gallery-title'>
          <div className='eyebrow'>{brand}</div>
          <h2 id='gallery-title'>{zh ? '走进车间' : 'Inside the Workshop'}</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '36px 22px', marginTop: 44 }}>
            {gallery.map((image, index) => {
              const caption = t(image.alt, locale, `${brand} · ${zh ? '车间' : 'Workshop'} ${index + 1}`);
              return <figure key={`${image.path}-${index}`}>
                <div style={{ background: 'var(--surface)', display: 'grid', placeItems: 'center', aspectRatio: '4 / 3' }}>
                  <img src={image.path} width={image.width} height={image.height} alt={caption} loading='lazy' style={{ width: '100%', height: '100%', objectFit: 'contain', minHeight: 0 }} />
                </div>
                <figcaption style={{ display: 'flex', alignItems: 'baseline', gap: 14, paddingTop: 16, fontSize: 13, color: 'var(--muted)' }}><span className='sku'>{String(index + 1).padStart(2, '0')}</span>{caption}</figcaption>
              </figure>;
            })}
          </div>
        </section>}
        <section className='process' data-sf-section='manufacturing-process' aria-labelledby='process-title'>
          <div className='wrap section-pad inquiry-layout'>
            <div className='inquiry-copy'>
              <div className='eyebrow'>{zh ? '制造工艺' : 'Our Process'}</div>
              <h2 id='process-title'>{zh ? '从纸样到成衣' : 'From Pattern to Production'}</h2>
              {methodology && <p>{methodology}</p>}
              <a className='text-link' style={{ color: 'var(--canvas)' }} href={`${base}/fit-development`}>{zh ? '制版与样衣' : 'Explore Pattern & Fit'}<span className='arrow' aria-hidden='true' /></a>
            </div>
            {stages.length > 0 ? <ol className='steps' style={{ marginTop: 0 }}>
              {stages.map((stage, index) => <li key={index}><span className='step-number'>{String(index + 1).padStart(2, '0')}</span><div><h3>{t(stage.title, locale)}</h3><p>{t(stage.description, locale)}</p></div></li>)}
            </ol> : <div className='inquiry-copy'><h3>{zh ? '版型确认' : 'Fit Approval'}</h3><p>{zh ? '制版师和样衣师共同核对垂坠感与比例，在共享尺寸表中记录修改意见，复核修订样衣后再投产。' : 'Pattern cutters and sample makers review drape and proportion together. We record fit adjustments on a shared measurement sheet and review the revised sample before production.'}</p></div>}
          </div>
        </section>
        <section className='wrap section-pad' data-sf-section='quality-assurance' aria-labelledby='quality-title'>
          <div className='eyebrow'>{zh ? '生产与检验' : 'Production & Inspection'}</div>
          <div className='faq-layout'>
            <div><h2 id='quality-title'>{zh ? '质量管理' : 'Quality Control'}</h2></div>
            <div className='inquiry-copy'>
              <h3>{zh ? '以确认样衣为准' : 'The Approved Sample'}</h3>
              <p>{zh ? '投产前核对版型、面料、颜色、织标、洗护标与包装要求。每批成衣在包装前均与确认样衣比对，核对后按约定方式包装并出货。' : 'Before production, we confirm fit, fabric, colour, woven labels, care labels and packing requirements. Each batch is checked against the approved sample before packing and dispatch.'}</p>
              <a className='text-link' href={`${base}/private-label`}>{zh ? '了解贴牌生产' : 'Explore Private Label'}<span className='arrow' aria-hidden='true' /></a>
              {certifications.length > 0 && <div style={{ borderTop: '1px solid var(--line)', marginTop: 36, paddingTop: 28 }}>
                <h3>{zh ? '认证' : 'Certifications'}</h3>
                <ul style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 22 }}>{certifications.map((item, index) => <li key={index} style={{ border: '1px solid var(--line)', padding: '12px 19px', color: 'var(--accent)' }}>{item}</li>)}</ul>
              </div>}
            </div>
          </div>
        </section>
        {clientRegions.length > 0 && <section className='section-surface' data-sf-section='global-delivery' aria-labelledby='regions-title'>
          <div className='wrap section-pad faq-layout'>
            <div><div className='eyebrow'>{brand}</div><h2 id='regions-title'>{zh ? '客户所在地区' : 'Where Our Clients Are Based'}</h2></div>
            <ul style={{ borderTop: '1px solid var(--line)' }}>{clientRegions.map((region, index) => <li key={index} style={{ borderBottom: '1px solid var(--line)', paddingBlock: 20, display: 'flex', alignItems: 'center', gap: 24 }}><span className='step-number' style={{ margin: 0 }}>{String(index + 1).padStart(2, '0')}</span><span style={{ fontFamily: 'var(--serif)', fontSize: 'clamp(27px, 2.7vw, 44px)', lineHeight: 1.2 }}>{region}</span></li>)}</ul>
          </div>
        </section>}
        {addresses.length > 0 && <section className='wrap section-pad faq-layout' data-sf-section='factory-addresses' aria-labelledby='addresses-title'>
          <div><div className='eyebrow'>{zh ? '联系我们' : 'Contact'}</div><h2 id='addresses-title'>{zh ? '工作室与工厂地址' : 'Studio & Factory Locations'}</h2></div>
          <div>{addresses.map((address, index) => <div key={`${address.label}-${index}`} style={{ borderTop: '1px solid var(--line)', paddingBlock: 26 }}>
            <h3>{address.label || brand}</h3><address style={{ marginTop: 14, fontStyle: 'normal', color: 'var(--muted)', whiteSpace: 'pre-line' }}>{t(address.fullAddress, locale)}</address>
          </div>)}<a className='text-link' href={`${base}/contact`}>{zh ? '联系方式' : 'Contact the Studio'}<span className='arrow' aria-hidden='true' /></a></div>
        </section>}
        <section className='inquiry-band' id='inquiry' data-sf-section='about-inquiry' aria-labelledby='inquiry-title'>
          <div className='wrap section-pad inquiry-layout'>
            <div className='inquiry-copy'><div className='eyebrow'>{zh ? '与工作室合作' : 'Work With Us'}</div><h2 id='inquiry-title'>{zh ? '提交开发需求' : 'Start an Inquiry'}</h2><p>{zh ? '请提供草图或参考成衣链接，并说明面料方向、尺码范围与每款目标数量。' : 'Share a link to your sketch or reference garment, along with your fabric direction, size range and target quantity per style.'}</p>{dossier.contact.email && <a className='text-link' href={`mailto:${dossier.contact.email}`}>{dossier.contact.email}</a>}</div>
            <InquiryForm locale={locale} productContext={{ sourcePage: page }} />
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
