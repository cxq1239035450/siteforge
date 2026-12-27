import type { ReactNode } from 'react';
import { getDefaultLocale } from '../lib/dossier';
import './globals.css';

const presentation = `
  .runway-caption {
    display: block;
    min-height: 2.8em;
    margin-top: 17px;
    padding-inline: 5px;
    color: var(--primary);
    font: 400 clamp(14px, 1.2vw, 19px)/1.4 var(--serif);
    text-align: center;
  }
  .runway-look:hover .runway-caption { color: var(--accent); }
  .studio-certifications {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 16px 40px;
    margin-top: 42px;
    padding-top: 25px;
    border-top: 1px solid rgba(241,236,229,.24);
  }
  .studio-certifications .footer-heading { margin-bottom: 0; }
  .studio-certifications ul {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 30px;
    color: var(--surface);
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .studio-certifications + .footer-bottom { margin-top: 30px; }
  .inquiry-form input:not([type='hidden']), .inquiry-form textarea {
    border-bottom-color: #756159;
    color: var(--ink);
  }
  .inquiry-form input::placeholder, .inquiry-form textarea::placeholder {
    color: #65534b;
    opacity: 1;
  }
  .inquiry-form input:not([type='hidden']):focus, .inquiry-form textarea:focus {
    border-bottom-color: var(--accent);
  }
  @media (min-width: 961px) {
    [data-sf-section='product-detail-hero'] .service-hero-inner > .service-intro {
      align-self: center;
      padding-block: clamp(24px, 2.5vw, 44px) !important;
    }
    [data-sf-section='product-detail-hero'] .service-intro > .eyebrow {
      margin-bottom: 28px;
    }
    [data-sf-section='product-detail-hero'] .service-intro > p {
      margin-top: 28px;
      max-width: 510px;
      line-height: 1.85;
    }
    [data-sf-section='product-detail-hero'] .service-intro > dl {
      margin-top: 34px !important;
    }
    [data-sf-section='product-detail-hero'] .service-intro > .actions {
      margin-top: 40px !important;
    }
    [data-sf-section='product-detail-hero'] .service-intro > div:last-child {
      margin-top: 42px !important;
      padding-top: 25px !important;
    }
    [data-sf-section='product-detail-hero'] .service-hero-inner:has(#look-2) > .service-intro {
      align-self: start;
    }
  }
  @media (max-width: 760px) {
    main .eyebrow, main .hero-copy .eyebrow {
      font-size: 11px;
      line-height: 1.55;
      letter-spacing: .115em;
      color: #702b38;
      gap: 12px;
    }
    main .process .eyebrow { color: var(--surface); }
    main .eyebrow:before { width: 28px; }
    main .hero-copy .eyebrow:before { width: 22px; }
    main .sku, main .runway-look .sku, main .product-image .sku,
    main .story-visual figcaption.sku, main .service-photo figcaption.sku {
      font-size: 11px;
      line-height: 1.5;
      letter-spacing: .115em;
      color: #57443c;
    }
    main .small-label, main .product-card .small-label {
      font-size: 11px;
      line-height: 1.5;
      letter-spacing: .115em;
    }
    main .hero-title, main #product-title {
      letter-spacing: -.025em;
      line-height: 1.065;
    }
    main .hero-title { margin-left: -.025em; }
    main #product-title { text-wrap: balance; }
    .site-header .header-tools { gap: 15px; }
    .site-header .header-cta {
      min-height: 42px;
      padding: 12px 15px;
      font-size: 12px;
      letter-spacing: .02em;
      white-space: nowrap;
    }
    .site-header .menu-toggle { width: 32px; flex: none; }
    .site-header .header-inner { gap: 12px; }
    .runway-caption { font-size: 14px; margin-top: 12px; }
    .inquiry-form input:not([type='hidden']), .inquiry-form textarea { font-size: 16px; }
  }
  @media (max-width: 360px) {
    .site-header .header-tools { gap: 10px; }
    .site-header .header-cta { padding-inline: 10px; font-size: 11px; }
    .site-header .wordmark-main { font-size: 20px; }
    main .hero-copy .eyebrow { font-size: 10px; letter-spacing: .09em; }
  }
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={getDefaultLocale()}>
      <body><style>{presentation}</style>{children}</body>
    </html>
  );
}
