import type { Metadata } from 'next';
import SiteHeader from '../../../components/SiteHeader';
import SiteFooter from '../../../components/SiteFooter';
import InquiryForm from '../../../components/InquiryForm';
import { buildAlternates, buildCanonical, buildOrganizationJsonLd, dossier, getBrand, getLocales, getProducts, t } from '../../../lib/dossier';

export const dynamicParams = false;
export function generateStaticParams() { return getLocales().map((locale) => ({ locale })); }

type PageProps = { params: Promise<{ locale: string }> };
const suffix = '/fit-development';

function copy(locale: string) {
  const zh = locale.startsWith('zh');
  return {
    title: zh ? '从纸样到合身样衣' : 'From Pattern to Fit Sample',
    subtitle: zh ? '制版师与样衣师协同工作，在投产前逐步调整服装的垂坠感、比例与合身度。' : 'Our pattern cutters and sample makers work side by side to refine drape, proportion and fit before production.',
  };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const content = copy(locale);
  return {
    title: `${content.title} | ${getBrand(locale)}`,
    description: content.subtitle,
    alternates: { canonical: buildCanonical(`/${locale}${suffix}`), languages: buildAlternates(suffix) },
  };
}

export default async function FitDevelopmentPage({ params }: PageProps) {
  const { locale } = await params;
  const zh = locale.startsWith('zh');
  const base = `/${locale}`;
  const page = `${base}${suffix}`;
  const { title, subtitle } = copy(locale);
  const look = getProducts(locale).find((product) => product.sku === 'VS-04');
  const image = look?.primaryImage;
  const firstSample = dossier.trustSignals.factoryMetrics[0];
  const time = firstSample ? `${firstSample.value} ${firstSample.unit || ''}`.trim() : '';
  const stages = [
    {
      key: 'reference-garment',
      heading: zh ? '从参考成衣或技术包开始' : 'Starting with a Reference Garment or Technical Pack',
      body: zh ? '请指出希望保留的轮廓、比例与穿着效果。制版师根据参考成衣或技术包开始制版，样衣师据此制作试穿样衣。' : 'Tell us which lines and proportions you want to keep. A reference garment or technical pack gives the pattern cutter a starting point and guides the sample maker through the first silhouette.',
    },
    {
      key: 'fabric-swatches',
      heading: zh ? '面料小样与垂坠感' : 'Fabric Swatches — Drape, Movement and Hand Feel',
      body: zh ? '结合款式比较面料小样，观察褶裥如何落下、裙摆怎样随步伐摆动，以及面料的触感。' : 'Compare swatches against the intended silhouette. Consider how a fold settles, how a hem moves as you walk and how the fabric feels against the skin.',
    },
    {
      key: 'first-sample',
      heading: zh ? `首件样衣${firstSample ? ` — ${firstSample.value} 个工作日` : ''}` : `The First Sample${time ? ` — ${time.replace(/\b\w/g, (letter) => letter.toUpperCase())}` : ''}`,
      body: zh ? '首样让纸样呈现为可以试穿的成衣。试穿时，重点观察衣身平衡、活动余量与整体比例。' : 'The first sample brings the pattern into three dimensions. Use the fitting to check the balance of the garment, ease of movement and the relationship between lengths.',
    },
    {
      key: 'fit-review',
      heading: zh ? '试穿评审与共享尺寸记录' : 'Fit Review and Shared Measurement Notes',
      body: zh ? '对照样衣一起记录需要调整的位置，在共享尺寸表中标注修改意见，方便制版师与样衣师核对。' : 'Mark adjustments on a shared measurement sheet as you review the sample. Indicate where the fit needs to change and describe how the garment should move after the revision.',
    },
    {
      key: 'fit-approval',
      heading: zh ? '修订样衣与版型确认' : 'Revised Sample and Fit Approval',
      body: zh ? '根据试穿意见复核修订后的样衣。确认合身度、面料与颜色后，再核对品牌标签与包装要求，进入生产环节。' : 'Review the revised sample against your measurement notes. Once the fit is approved, confirm fabric, colour, labels and packing before moving into production.',
    },
  ];
  const schema = { '@context': 'https://schema.org', '@type': 'Service', name: title, description: subtitle, url: buildCanonical(page), provider: buildOrganizationJsonLd(locale) };
  return (
    <>
      <SiteHeader locale={locale} />
      <main lang={locale}>
        <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} />
        <section className='service-hero' data-sf-section='fit-development-hero'>
          <div className='wrap service-hero-inner'>
            <div className='service-intro'>
              <div className='eyebrow'>{zh ? '制版与样衣' : 'Pattern & Fit'}</div>
              <h1>{title}</h1><p>{subtitle}</p>
              <a className='button' href={`${page}/#inquiry`}>{zh ? '提交打样需求' : 'Start a Sample Inquiry'}<span className='arrow' aria-hidden='true' /></a>
            </div>
            {look && image && <figure className='service-photo'><img src={image.path} width={image.width} height={image.height} alt={t(image.alt, locale, look.name)} fetchPriority='high' /><figcaption className='sku'><a href={look.href}>{look.sku} · {look.name}</a></figcaption></figure>}
          </div>
        </section>
        <div className='wrap section-pad service-sections'>
          <div className='eyebrow'>{zh ? '样衣开发流程' : 'Sample Development'}</div>
          {stages.map((stage, index) => <section key={stage.key} className='service-stage' data-sf-section={stage.key}>
            <span className='step-number'>{String(index + 1).padStart(2, '0')}</span><h2>{stage.heading}</h2>
            <div><p>{stage.body}</p>{index === stages.length - 1 && <a className='text-link' href={`${base}/private-label`}>{zh ? '了解小批量生产' : 'Explore Private Label'}<span className='arrow' aria-hidden='true' /></a>}</div>
          </section>)}
        </div>
        <section className='inquiry-band' id='inquiry' data-sf-section='fit-sample-inquiry'>
          <div className='wrap section-pad inquiry-layout'>
            <div className='inquiry-copy'><div className='eyebrow'>{zh ? '联系工作室' : 'Pattern & Fit'}</div><h2>{zh ? '提交打样需求' : 'Start a Sample Inquiry'}</h2><p>{zh ? '请提供参考成衣或技术包链接，并说明需要调整的版型、面料方向与尺码范围。' : 'Share a link to your technical pack or reference garment. Tell us about the fit you have in mind, your fabric direction and size range.'}</p></div>
            <InquiryForm locale={locale} productContext={{ sourcePage: page }} />
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
