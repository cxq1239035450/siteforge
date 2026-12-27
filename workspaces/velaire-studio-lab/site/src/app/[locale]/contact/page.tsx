import type { Metadata } from 'next';
import SiteHeader from '../../../components/SiteHeader';
import SiteFooter from '../../../components/SiteFooter';
import InquiryForm from '../../../components/InquiryForm';
import { buildAlternates, buildCanonical, buildOrganizationJsonLd, dossier, getBrand, getLocales, t } from '../../../lib/dossier';

export const dynamicParams = false;

export function generateStaticParams() {
  return getLocales().map((locale) => ({ locale }));
}

type PageProps = { params: Promise<{ locale: string }> };
const suffix = '/contact';

function copy(locale: string) {
  const zh = locale.startsWith('zh');
  return {
    title: zh ? '提交开发需求' : 'Start an Inquiry',
    description: zh ? '联系工作室，讨论女装制版、样衣试穿、贴牌与小批量生产需求。' : `Contact ${getBrand(locale)} to discuss womenswear patterns, fit samples, private labels and small-batch production.`,
  };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const content = copy(locale);
  const canonical = buildCanonical(`/${locale}${suffix}`);
  const title = `${content.title} | ${getBrand(locale)}`;
  return {
    title, description: content.description,
    alternates: { canonical, languages: buildAlternates(suffix) },
    openGraph: { type: 'website', title, description: content.description, url: canonical, siteName: getBrand(locale) },
  };
}

export default async function ContactPage({ params }: PageProps) {
  const { locale } = await params;
  const zh = locale.startsWith('zh');
  const base = `/${locale}`;
  const page = `${base}${suffix}`;
  const brand = getBrand(locale);
  const { title, description } = copy(locale);
  const { email, phone, whatsapp, addresses } = dossier.contact;
  const telephone = phone?.replace(/[^+\d]/g, '');
  const whatsappNumber = whatsapp?.replace(/\D/g, '');
  const [sample, minimum] = dossier.trustSignals.factoryMetrics;
  const schema = { '@context': 'https://schema.org', '@type': 'ContactPage', name: title, description, url: buildCanonical(page), mainEntity: buildOrganizationJsonLd(locale) };

  return (
    <>
      <SiteHeader locale={locale} />
      <main lang={locale} style={{ overflowWrap: 'anywhere' }}>
        <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} />
        <section className='wrap section-pad inquiry-layout' data-sf-section='contact-inquiry' aria-labelledby='contact-title' style={{ paddingTop: 'clamp(55px, 6.8vw, 120px)' }}>
          <div className='inquiry-copy' style={{ minWidth: 0 }}>
            <div className='eyebrow'>{zh ? '联系工作室' : 'Contact the Studio'}</div>
            <h1 className='editorial-title' id='contact-title' style={{ fontSize: 'clamp(49px, 5.8vw, 98px)' }}>{zh ? title : <>Start an <em>Inquiry</em></>}</h1>
            <p>{description}</p>
            <a className='text-link' href='#inquiry'>{zh ? '填写询盘表单' : 'Go to Inquiry Form'}<span className='arrow' aria-hidden='true' /></a>
            <div style={{ marginTop: 42, borderTop: '1px solid var(--line)', paddingTop: 28 }}>
              <h2 className='small-label' style={{ color: 'var(--accent)', marginBottom: 18 }}>{brand}</h2>
              <dl style={{ display: 'grid', gap: 18 }}>
                {email && <div><dt className='small-label' style={{ color: 'var(--muted)' }}>{zh ? '电子邮箱' : 'Email'}</dt><dd><a href={`mailto:${email}`} className='text-link' style={{ marginTop: 6, fontFamily: 'var(--serif)', fontSize: 'clamp(20px, 1.8vw, 29px)', letterSpacing: '-.02em', maxWidth: '100%' }}>{email}</a></dd></div>}
                {phone && telephone && <div><dt className='small-label' style={{ color: 'var(--muted)' }}>{zh ? '联系电话' : 'Telephone'}</dt><dd><a href={`tel:${telephone}`} className='text-link' style={{ marginTop: 6, fontSize: 16 }}>{phone}</a></dd></div>}
                {whatsapp && whatsappNumber && <div><dt className='small-label' style={{ color: 'var(--muted)' }}>WhatsApp</dt><dd><a href={`https://wa.me/${whatsappNumber}`} className='text-link' style={{ marginTop: 6, fontSize: 16 }}>{whatsapp}</a></dd></div>}
              </dl>
              {addresses.map((address, index) => {
                const fullAddress = t(address.fullAddress, locale);
                return fullAddress ? <div key={`${address.label}-${index}`} style={{ marginTop: 25 }}>
                  <h3 className='small-label' style={{ color: 'var(--accent)' }}>{address.label || (zh ? '地址' : 'Address')}</h3>
                  <address style={{ fontStyle: 'normal', whiteSpace: 'pre-line', marginTop: 9, color: 'var(--muted)', maxWidth: 420 }}>{fullAddress}</address>
                </div> : null;
              })}
            </div>
            <div style={{ marginTop: 36, borderTop: '1px solid var(--line)', paddingTop: 28 }}>
              <h2 style={{ fontSize: 'clamp(30px, 2.8vw, 46px)' }}>{zh ? '合作须知' : 'Before You Inquire'}</h2>
              <p style={{ marginTop: 16, fontSize: 14 }}>{zh ? '您可以从草图、参考成衣或技术包开始。请附上可供查看的链接，并说明希望保留或调整的版型细节。' : 'Start with a sketch, reference garment or technical pack. Include a link we can open and describe the fit details you want to keep or change.'}</p>
              {(sample || minimum) && <dl style={{ marginTop: 22, display: 'grid', gap: 12 }}>
                {[sample, minimum].map((metric, index) => metric ? <div key={metric.key} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '4px 16px', borderBottom: '1px solid var(--line)', paddingBottom: 12, fontSize: 14 }}>
                  <dt>{t(metric.label, locale, index === 0 ? (zh ? '首件样衣' : 'First Sample') : (zh ? '每款起订量' : 'Minimum Order'))}</dt>
                  <dd style={{ color: 'var(--accent)' }}>{metric.value} {zh ? (index === 0 ? '个工作日' : '件 / 款') : metric.unit}</dd>
                </div> : null)}
              </dl>}
              <div className='actions' style={{ gap: '12px 24px', marginTop: 24 }}>
                <a className='text-link' style={{ marginTop: 0 }} href={`${base}/fit-development`}>{zh ? '制版与样衣' : 'Pattern & Fit'}</a>
                <a className='text-link' style={{ marginTop: 0 }} href={`${base}/private-label`}>{zh ? '贴牌与生产' : 'Private Label'}</a>
              </div>
            </div>
          </div>
          <div id='inquiry' className='section-surface' style={{ minWidth: 0, padding: 'clamp(22px, 4vw, 68px)', borderTop: '1px solid var(--accent)' }}>
            <div className='eyebrow'>{zh ? '打样与生产' : 'Sampling & Production'}</div>
            <h2 style={{ fontSize: 'clamp(36px, 3.8vw, 64px)' }}>{zh ? '您的开发需求' : 'Your Project Brief'}</h2>
            <p style={{ marginBlock: '20px 36px', maxWidth: 480 }}>{zh ? '请说明款式或参考款号、面料方向、尺码范围及每款目标数量。如需定制织标或洗护标，也可一并注明。' : 'Tell us about your silhouette or reference SKU, fabric direction, size range and quantity per style. Include any woven label or care label requirements.'}</p>
            <InquiryForm locale={locale} productContext={{ sourcePage: page }} />
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
