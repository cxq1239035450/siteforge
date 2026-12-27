import type { Metadata } from 'next';
import SiteHeader from '../../../components/SiteHeader';
import SiteFooter from '../../../components/SiteFooter';
import InquiryForm from '../../../components/InquiryForm';
import { buildAlternates, buildCanonical, buildOrganizationJsonLd, dossier, getBrand, getLocales, getProducts, t } from '../../../lib/dossier';

export const dynamicParams = false;
export function generateStaticParams() { return getLocales().map((locale) => ({ locale })); }

type PageProps = { params: Promise<{ locale: string }> };
const suffix = '/private-label';

function contentFor(locale: string) {
  const zh = locale.startsWith('zh');
  const minimum = dossier.trustSignals.factoryMetrics[1];
  const quantity = minimum ? `${minimum.value} ${minimum.unit || ''}`.trim() : '';
  return {
    title: zh ? '独立品牌的小批量生产' : 'Small-Batch Production for Independent Labels',
    subtitle: zh ? `${minimum ? `每款 ${minimum.value} 件起订，` : ''}从品牌织标与洗护标定制，到按确认样衣逐批检验。` : quantity ? `Start at ${quantity}, with custom woven and care labels and each batch checked against the approved sample.` : 'Custom woven and care labels, with each batch checked against the approved sample.',
  };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const { title, subtitle } = contentFor(locale);
  return { title: `${title} | ${getBrand(locale)}`, description: subtitle, alternates: { canonical: buildCanonical(`/${locale}${suffix}`), languages: buildAlternates(suffix) } };
}

export default async function PrivateLabelPage({ params }: PageProps) {
  const { locale } = await params;
  const zh = locale.startsWith('zh');
  const base = `/${locale}`;
  const page = `${base}${suffix}`;
  const { title, subtitle } = contentFor(locale);
  const look = getProducts(locale).find((product) => product.sku === 'VS-06');
  const image = look?.primaryImage;
  const [, minimum, capacity] = dossier.trustSignals.factoryMetrics;
  const minimumText = minimum ? `${minimum.value} ${minimum.unit || ''}`.trim() : '';
  const capacityText = capacity ? `${Number.isFinite(Number(capacity.value)) ? Number(capacity.value).toLocaleString(locale) : capacity.value} ${capacity.unit || ''}`.trim() : '';
  const planning = [minimumText, capacityText].filter(Boolean).join(', ').replace(/\b(pieces|style|month)\b/g, (word) => word[0].toUpperCase() + word.slice(1));
  const stages = [
    {
      key: 'private-label-brief',
      heading: zh ? '开发需求与款式资料' : 'Your Brief — Sketch, Fabric Direction, Sizes and Quantities',
      body: zh ? '从草图、参考成衣或技术包开始。按款式列出面料方向、尺码范围与目标数量，便于共同梳理打样与生产需求。' : 'Start with a sketch, reference garment or technical pack. List the fabric direction, size range and target quantity for each style so we can review the sampling and production brief together.',
    },
    {
      key: 'production-planning',
      heading: zh ? '小批量生产计划' : `Production Planning${planning ? ` — ${planning}` : ''}`,
      body: zh ? `${minimum ? `每款 ${minimum.value} 件起订。` : ''}${capacity ? `月产能为 ${Number(capacity.value).toLocaleString(locale)} 件。` : ''}请按款式与尺码说明目标数量，便于规划生产批次。` : `Plan quantities by style and size.${minimumText ? ` The minimum order is ${minimumText}.` : ''}${capacityText ? ` The studio’s small-batch capacity is ${capacityText}.` : ''} Share your intended breakdown when you submit the brief.`,
    },
    {
      key: 'woven-care-labels',
      heading: zh ? '织标与洗护标的设计和位置' : 'Woven Labels and Care Labels — Artwork and Placement',
      body: zh ? '提交品牌织标与洗护标的设计稿，并分别标注在成衣上的位置。请在生产确认时一起核对标签内容和位置。' : 'Provide the artwork for your woven brand label and care label. Mark where each should sit on the garment, then review the label details and placement as part of production approval.',
    },
    {
      key: 'production-approval',
      heading: zh ? '生产确认与包装要求' : 'Production Approval — Fit, Fabric, Colour, Labels and Packing',
      body: zh ? '复核试穿记录与修订样衣，确认版型、面料、颜色、标签和包装要求。确认样衣将作为后续批次的检验依据。' : 'Review the revised sample against your fitting notes. Sign off on fit, fabric, colour, labels and packing. The approved sample becomes the reference for batch inspection.',
    },
    {
      key: 'final-inspection',
      heading: zh ? '最终检验、包装与出货' : 'Final Inspection, Packing and Dispatch',
      body: zh ? '每批成衣在包装前均与确认样衣核对，按已确认的包装要求整理后出货。' : 'Each batch is checked against the approved sample before packing. The garments are then prepared for dispatch according to the agreed packing requirements.',
    },
  ];
  const schema = { '@context': 'https://schema.org', '@type': 'Service', name: title, description: subtitle, url: buildCanonical(page), provider: buildOrganizationJsonLd(locale) };
  return (
    <>
      <SiteHeader locale={locale} />
      <main lang={locale}>
        <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} />
        <section className='service-hero' data-sf-section='private-label-hero'>
          <div className='wrap service-hero-inner'>
            <div className='service-intro'>
              <div className='eyebrow'>{zh ? '贴牌与小批量生产' : 'Private Label'}</div>
              <h1>{title}</h1><p>{subtitle}</p>
              <a className='button' href={`${page}/#inquiry`}>{zh ? '提交开发需求' : 'Start an Inquiry'}<span className='arrow' aria-hidden='true' /></a>
            </div>
            {look && image && <figure className='service-photo'><img src={image.path} width={image.width} height={image.height} alt={t(image.alt, locale, look.name)} fetchPriority='high' /><figcaption className='sku'><a href={look.href}>{look.sku} · {look.name}</a></figcaption></figure>}
          </div>
        </section>
        <div className='wrap section-pad service-sections'>
          <div className='eyebrow'>{zh ? '生产流程' : 'Production Guide'}</div>
          {stages.map((stage, index) => <section className='service-stage' data-sf-section={stage.key} key={stage.key}>
            <span className='step-number'>{String(index + 1).padStart(2, '0')}</span><h2>{stage.heading}</h2>
            <div><p>{stage.body}</p>{index === 3 && <a href={`${base}/fit-development`} className='text-link'>{zh ? '了解样衣开发' : 'Explore Pattern & Fit'}<span className='arrow' aria-hidden='true' /></a>}</div>
          </section>)}
        </div>
        <section className='inquiry-band' id='inquiry' data-sf-section='private-label-inquiry'>
          <div className='wrap section-pad inquiry-layout'>
            <div className='inquiry-copy'><div className='eyebrow'>{zh ? '联系工作室' : 'Private Label'}</div><h2>{zh ? '提交贴牌生产需求' : 'Submit Your Private Label Inquiry'}</h2><p>{zh ? '请提供草图链接、面料方向、尺码范围与每款目标数量。欢迎一并提供织标与洗护标的设计稿及位置说明。' : 'Include a link to your sketch, fabric direction, size range and target quantity per style. Add artwork and placement notes for your woven and care labels if available.'}</p>{dossier.contact.email && <a className='text-link' href={`mailto:${dossier.contact.email}`}>{dossier.contact.email}</a>}</div>
            <InquiryForm locale={locale} productContext={{ sourcePage: page }} />
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
