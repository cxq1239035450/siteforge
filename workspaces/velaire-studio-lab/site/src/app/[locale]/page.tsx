import type { Metadata } from 'next';
import SiteHeader from '../../components/SiteHeader';
import SiteFooter from '../../components/SiteFooter';
import InquiryForm from '../../components/InquiryForm';
import ProductShowcaseTabs from '../../components/ProductShowcaseTabs';
import { buildAlternates, buildCanonical, buildOrganizationJsonLd, dossier, getAllFaqs, getBrand, getLocales, getProducts, t } from '../../lib/dossier';

export const dynamicParams = false;
export function generateStaticParams() { return getLocales().map((locale) => ({ locale })); }

type PageProps = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const title = locale.startsWith('zh') ? '从精准样衣，到小批量成衣' : 'Womenswear, Refined Before Production';
  return {
    title: `${getBrand(locale)} | ${title}`,
    description: t(dossier.companyProfile?.summary, locale, title),
    alternates: { canonical: buildCanonical(`/${locale}`), languages: buildAlternates() },
  };
}

function jsonLd(value: unknown) { return JSON.stringify(value).replace(/</g, '\\u003c'); }

export default async function HomePage({ params }: PageProps) {
  const { locale } = await params;
  const zh = locale.startsWith('zh');
  const base = `/${locale}`;
  const products = getProducts(locale).sort((a, b) => a.sku.localeCompare(b.sku, 'en', { numeric: true }));
  const runway = products.slice(0, 3);
  const metrics = dossier.trustSignals.factoryMetrics;
  const [sample, minimum, capacity] = metrics;
  const sampleTime = sample ? `${sample.value} ${sample.unit || ''}`.trim() : '';
  const orderSize = minimum ? `${minimum.value} ${minimum.unit || ''}`.trim() : '';
  const formatNumber = (value: string) => Number.isFinite(Number(value)) ? Number(value).toLocaleString(locale) : value;
  const faqs = getAllFaqs(locale, 20);
  const topics = [/first sample|sample time|working days|首样/i, /minimum|per style|moq|起订/i, /capacity|per month|monthly|产能/i, /revision|adjust|fit review|alteration|修改/i, /private label|artwork|woven|care label|贴牌/i];
  const chosen = new Set<string>();
  const selectedFaqs: typeof faqs = [];
  for (const topic of topics) {
    const match = faqs.find((item) => !chosen.has(item.id) && topic.test(item.question)) || faqs.find((item) => !chosen.has(item.id) && topic.test(item.answer));
    if (match) { chosen.add(match.id); selectedFaqs.push(match); }
  }
  for (const item of faqs) {
    if (selectedFaqs.length >= 5) break;
    if (!chosen.has(item.id)) selectedFaqs.push(item);
  }
  const faqSchema = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: selectedFaqs.map((item) => ({ '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer } })) };
  const stories = [
    { product: products[3], title: zh ? '合身的艺术' : 'The Art of Fit', copy: zh ? '单肩褶裥的走向会改变整件礼服的垂坠感。制版师与样衣师一起观察试穿时的褶线、肩部位置与裙摆动态，再把调整记录到样衣上。' : 'On a one-shoulder gown, the direction of a pleat changes the way the fabric falls. Our pattern cutters and sample makers review the shoulder line and the movement of the skirt together, marking adjustments on the fit sample.' },
    { product: products[2], title: zh ? '比例与动态' : 'Proportion in Motion', copy: zh ? '长外套的肩线、衣长与内搭之间需要平衡。试穿时，我们对照共享尺寸表记录调整，并在投产前确认修订样衣。' : 'A long coat brings the shoulder, hem and layers beneath it into the same conversation. We review the silhouette in motion, record changes on a shared measurement sheet and return to the revised sample for approval.' },
  ];
  const processLook = products[4] || products[0];
  const metricLabels = zh ? [['工作日', '首件样衣'], ['件', '每款起订量'], ['件', '月产能']] : [['Working Days', 'First Sample'], ['Pieces', 'Per Style'], ['Pieces', 'Monthly Capacity']];
  return (
    <>
      <SiteHeader locale={locale} />
      <main lang={locale}>
        <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: jsonLd(buildOrganizationJsonLd(locale)) }} />
        {selectedFaqs.length > 0 && <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: jsonLd(faqSchema) }} />}
        <section className='hero' data-sf-section='hero-banner' aria-labelledby='hero-title'>
          <div className='wrap hero-inner'>
            <div className='hero-copy'>
              <div className='eyebrow'>{zh ? '独立品牌女装开发工作室' : 'Womenswear Development Studio'}</div>
              <h1 className='hero-title' id='hero-title'>{zh ? <><span>从精准样衣，</span><span>到<em>小批量成衣</em></span></> : <><span>Womenswear,</span><span><em>Refined</em> Before</span><span>Production</span></>}</h1>
              <p className='hero-description'>{zh ? `我们与独立品牌共同打磨垂坠感、比例与版型。${sample ? `首件样衣需 ${sample.value} 个工作日，` : ''}${minimum ? `每款 ${minimum.value} 件起订。` : ''}` : `We work with independent labels to refine drape, proportion and fit.${sampleTime && orderSize ? ` First samples in ${sampleTime}, with production starting at ${orderSize}.` : ''}`}</p>
              <div className='actions'>
                <a href={`${base}/#collection`} className='button'>{zh ? '查看系列' : 'View Collection'}<span className='arrow' aria-hidden='true' /></a>
                <a href={`${base}/#inquiry`} className='text-link'>{zh ? '提交开发需求' : 'Start an Inquiry'}</a>
              </div>
            </div>
            <div className='triptych' aria-label={zh ? '精选款式' : 'Selected looks'}>
              {runway.map((product) => {
                const image = product.primaryImage;
                return image ? <a className='runway-look' key={product.slug} href={product.href} aria-label={`${product.sku} — ${product.name}`}>
                  <div className='runway-photo'><img src={image.path} width={image.width} height={image.height} alt={t(image.alt, locale, product.name)} fetchPriority='high' /></div>
                  <span className='sku'>{product.sku}</span>
                </a> : null;
              })}
            </div>
          </div>
        </section>
        <section className='metrics' data-sf-section='metrics-strip' aria-label={zh ? '开发与生产能力' : 'Development and production capacity'}>
          <div className='wrap metric-grid'>
            {[sample, minimum, capacity].map((item, index) => item ? <div className='metric' key={item.key}>
              <span className='metric-value'>{formatNumber(item.value)}</span>
              <div className='metric-copy'><span className='metric-unit'>{metricLabels[index][0]}</span><span className='metric-caption'>{metricLabels[index][1]}</span></div>
            </div> : null)}
          </div>
        </section>
        <section className='wrap section-pad' id='collection' data-sf-section='product-showcase' aria-labelledby='collection-title'>
          <div className='showcase-head'><div><div className='eyebrow'>{zh ? '工作室款式' : 'Studio Lookbook'}</div><h2 id='collection-title'>{zh ? '产品系列' : 'The Collection'}</h2></div></div>
          <ProductShowcaseTabs locale={locale} />
        </section>
        <section className='section-surface' data-sf-section='craft-story' aria-labelledby='craft-title'>
          <div className='wrap section-pad'>
            {stories.map(({ product, title, copy }, index) => {
              const image = product?.primaryImage;
              return <div key={title} className={`story-row${index ? ' reverse' : ''}`}>
                {image && <figure className='story-visual'><img src={image.path} width={image.width} height={image.height} alt={t(image.alt, locale, product.name)} loading='lazy' /><figcaption className='sku'>{product.sku}</figcaption></figure>}
                <div className='story-copy'>
                  <div className='eyebrow'>{product?.name}</div>
                  {index === 0 ? <h2 id='craft-title'>{title}</h2> : <h3>{title}</h3>}
                  <p>{copy}</p>
                  <a className='text-link' href={index ? product?.href || `${base}/fit-development` : `${base}/fit-development`}>{index ? (zh ? '查看款式' : 'View the Look') : (zh ? '了解制版与样衣' : 'Explore Pattern & Fit')}<span className='arrow' aria-hidden='true' /></a>
                </div>
              </div>;
            })}
          </div>
        </section>
        <section className='wrap section-pad' data-sf-section='working-together' aria-labelledby='working-title'>
          <div className='eyebrow'>{zh ? '开发服务' : 'Studio Services'}</div>
          <h2 id='working-title'>{zh ? '合作方式' : 'Working Together'}</h2>
          <div className='bento-grid'>
            {dossier.highlights?.map((item, index) => <article className='bento-card' key={index}>
              <span className='step-number'>{String(index + 1).padStart(2, '0')}</span>
              <h3>{t(item.title, locale)}</h3><p>{t(item.description, locale)}</p>
              {index !== 1 && <a className='text-link' href={`${base}/${index === 0 ? 'fit-development' : 'private-label'}`}>{index === 0 ? (zh ? '制版与样衣' : 'Pattern & Fit') : (zh ? '贴牌与生产' : 'Private Label')}<span className='arrow' aria-hidden='true' /></a>}
            </article>)}
          </div>
        </section>
        <section className='process' data-sf-section='process-steps' aria-labelledby='process-title'>
          <div className='wrap section-pad split'>
            {processLook?.primaryImage && <div className='process-image'><img src={processLook.primaryImage.path} width={processLook.primaryImage.width} height={processLook.primaryImage.height} alt={t(processLook.primaryImage.alt, locale, processLook.name)} loading='lazy' /></div>}
            <div><div className='eyebrow'>{zh ? '合作流程' : 'Our Process'}</div><h2 id='process-title'>{zh ? '从需求到出货' : 'From Brief to Dispatch'}</h2>
              <ol className='steps'>{dossier.processSteps?.map((step, index) => <li key={index}><span className='step-number'>{String(index + 1).padStart(2, '0')}</span><div><h3>{t(step.title, locale)}</h3><p>{t(step.description, locale)}</p></div></li>)}</ol>
            </div>
          </div>
        </section>
        <section className='wrap section-pad faq-layout' data-sf-section='faq-section' aria-labelledby='faq-title'>
          <div><div className='eyebrow'>{zh ? '开发须知' : 'Studio Notes'}</div><h2 id='faq-title'>{zh ? '常见问题' : 'Frequently Asked Questions'}</h2></div>
          <div className='faq-list'>{selectedFaqs.map((item) => <details key={item.id}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</div>
        </section>
        <section className='inquiry-band' data-sf-section='inquiry-band' id='inquiry' aria-labelledby='inquiry-title'>
          <div className='wrap section-pad inquiry-layout'>
            <div className='inquiry-copy'><div className='eyebrow'>{zh ? '联系工作室' : 'Your Next Collection'}</div><h2 id='inquiry-title'>{zh ? '提交开发需求' : 'Start an Inquiry'}</h2><p>{zh ? '请提供草图或参考款链接，并说明面料方向、尺码范围与目标数量。' : 'Share a link to your sketch or reference garment, along with your fabric direction, size range and target quantities.'}</p>{dossier.contact.email && <a className='text-link' href={`mailto:${dossier.contact.email}`}>{dossier.contact.email}</a>}</div>
            <InquiryForm locale={locale} productContext={{ sourcePage: base }} />
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
