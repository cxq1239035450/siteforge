import { dossier, getBrand, getCategories, t } from '../lib/dossier';

export default function SiteFooter({ locale }: { locale: string }) {
  const brand = getBrand(locale);
  const words = brand.trim().split(/\s+/);
  const base = `/${locale}`;
  const zh = locale.startsWith('zh');
  const contact = dossier.contact;
  const summary = t(dossier.companyProfile?.summary, locale);
  const certifications = Array.from(new Set(dossier.trustSignals.certifications.map((item) => item.trim()).filter(Boolean)));
  const channels = [
    { href: base, title: zh ? '首页' : 'Home' },
    { href: `${base}/fit-development`, title: zh ? '制版与样衣' : 'Pattern & Fit' },
    { href: `${base}/private-label`, title: zh ? '贴牌与小批量生产' : 'Private Label' },
    { href: `${base}/about`, title: zh ? '关于工作室' : 'The Studio' },
    { href: `${base}/contact`, title: zh ? '提交开发需求' : 'Start an Inquiry' },
  ];
  return (
    <footer className='site-footer' data-sf-section='site-footer'>
      <div className='wrap'>
        <div className='footer-grid'>
          <div className='footer-brand'>
            <a className='wordmark' href={base} aria-label={brand}><span className='wordmark-main'>{words[0]}</span>{words.length > 1 && <span className='wordmark-sub'>{words.slice(1).join(' ')}</span>}</a>
            {summary && <p>{summary}</p>}
          </div>
          <nav aria-label={zh ? '产品分类' : 'Collection links'}>
            <h2 className='footer-heading'>{zh ? '产品系列' : 'Collections'}</h2>
            <ul>{getCategories(locale).map((category) => <li key={category.slug}><a href={category.href}>{category.name}</a></li>)}</ul>
          </nav>
          <nav aria-label={zh ? '工作室导航' : 'Studio links'}>
            <h2 className='footer-heading'>{zh ? '工作室' : 'Studio'}</h2>
            <ul>{channels.map((item) => <li key={item.href}><a href={item.href}>{item.title}</a></li>)}</ul>
          </nav>
          <div className='footer-contact'>
            <h2 className='footer-heading'>{zh ? '联系方式' : 'Contact'}</h2>
            <ul>
              {contact.email && <li><a href={`mailto:${contact.email}`}>{contact.email}</a></li>}
              {contact.phone && <li><a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`}>{contact.phone}</a></li>}
              {contact.whatsapp && <li><a href={`https://wa.me/${contact.whatsapp.replace(/\D/g, '')}`}>WhatsApp {contact.whatsapp}</a></li>}
            </ul>
            {contact.addresses.map((address, index) => {
              const value = t(address.fullAddress, locale);
              return value ? <address key={`${address.label}-${index}`}>{value}</address> : null;
            })}
          </div>
        </div>
        <section className='studio-certifications' data-sf-section='certifications' aria-labelledby='footer-certifications'>
          <h2 className='footer-heading' id='footer-certifications'>{zh ? '工作室认证' : 'Studio Certifications'}</h2>
          {certifications.length > 0 ? <ul aria-labelledby='footer-certifications'>
            {certifications.map((certification) => <li key={certification} data-certification={certification}>{certification}</li>)}
          </ul> : <p style={{ color: 'var(--surface)', fontSize: 13 }}>{zh ? '暂无列出的认证。' : 'No certifications listed.'}</p>}
        </section>
        <div className='footer-bottom'><span>© {new Date().getFullYear()} {dossier.legalName || brand}</span>{dossier.foundedYear && <span>{zh ? '创立于' : 'Established'} {dossier.foundedYear}</span>}</div>
      </div>
    </footer>
  );
}

export { SiteFooter };
