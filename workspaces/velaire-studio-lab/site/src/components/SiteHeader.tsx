'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { getBrand, getCategories, getLocales } from '../lib/dossier';

export interface SiteHeaderProps { locale: string }

export default function SiteHeader({ locale }: SiteHeaderProps) {
  const pathname = usePathname() || `/${locale}`;
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const desktopCollections = useRef<HTMLButtonElement>(null);
  const mobileCollections = useRef<HTMLButtonElement>(null);
  const languageRef = useRef<HTMLButtonElement>(null);
  const hoverOpened = useRef(false);
  const zh = locale.startsWith('zh');
  const base = `/${locale}`;
  const categories = getCategories(locale);
  const locales = getLocales();
  const brand = getBrand(locale);
  const words = brand.trim().split(/\s+/);
  const current = pathname.replace(/\/+$/, '');
  const suffix = pathname.slice(base.length);
  const inquiry = zh ? '提交开发需求' : 'Start an Inquiry';
  const links = [
    { href: base, label: zh ? '首页' : 'Home' },
    { href: `${base}/fit-development`, label: zh ? '制版与样衣' : 'Pattern & Fit' },
    { href: `${base}/private-label`, label: zh ? '贴牌与小批量生产' : 'Private Label' },
    { href: `${base}/about`, label: zh ? '关于工作室' : 'The Studio' },
  ];

  function closeAll() {
    setCollectionsOpen(false);
    setLanguageOpen(false);
    setDrawerOpen(false);
    hoverOpened.current = false;
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (collectionsOpen) {
          setCollectionsOpen(false);
          hoverOpened.current = false;
          (drawerOpen ? mobileCollections : desktopCollections).current?.focus();
        } else if (languageOpen) {
          setLanguageOpen(false);
          languageRef.current?.focus();
        } else if (drawerOpen) {
          setDrawerOpen(false);
          menuRef.current?.focus();
        }
      }
      if (event.key === 'Tab' && drawerOpen) {
        const nodes = headerRef.current?.querySelectorAll<HTMLElement>('.menu-toggle, .mobile-panel a, .mobile-panel button');
        if (!nodes?.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    function outside(event: PointerEvent) {
      if (!headerRef.current?.contains(event.target as Node)) closeAll();
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', outside);
    };
  }, [collectionsOpen, drawerOpen, languageOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const media = window.matchMedia('(min-width: 961px)');
    function resize() { if (media.matches) closeAll(); }
    media.addEventListener('change', resize);
    return () => {
      document.body.style.overflow = previous;
      media.removeEventListener('change', resize);
    };
  }, [drawerOpen]);

  function navigation(mobile: boolean) {
    const id = mobile ? 'mobile-collections' : 'desktop-collections';
    const link = (item: { href: string; label: string }) => (
      <li key={item.href}><a className='nav-link' href={item.href} aria-current={current === item.href ? 'page' : undefined} onClick={closeAll}>{item.label}</a></li>
    );
    return (
      <ul className='nav-list'>
        {link(links[0])}
        <li className='nav-group'
          onPointerEnter={(event) => {
            if (!mobile && event.pointerType === 'mouse' && !collectionsOpen) {
              hoverOpened.current = true;
              setLanguageOpen(false);
              setCollectionsOpen(true);
            }
          }}
          onPointerLeave={(event) => {
            if (!mobile && event.pointerType === 'mouse' && !event.currentTarget.contains(document.activeElement)) {
              hoverOpened.current = false;
              setCollectionsOpen(false);
            }
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setCollectionsOpen(false);
              hoverOpened.current = false;
            }
          }}>
          <button ref={mobile ? mobileCollections : desktopCollections} type='button' className={`nav-trigger${current.startsWith(`${base}/categories/`) ? ' active' : ''}`} aria-expanded={collectionsOpen} aria-controls={collectionsOpen ? id : undefined}
            onClick={() => {
              setLanguageOpen(false);
              if (hoverOpened.current) { hoverOpened.current = false; setCollectionsOpen(true); }
              else setCollectionsOpen(!collectionsOpen);
            }}>
            {zh ? '产品系列' : 'Collections'}<span className='chevron' aria-hidden='true' />
          </button>
          {collectionsOpen && <ul className='dropdown' id={id}>
            {categories.map((category) => <li key={category.slug}><a href={category.href} onClick={closeAll} aria-current={current === category.href ? 'page' : undefined}>{category.name}<span className='sku'>{String(category.count).padStart(2, '0')}</span></a></li>)}
          </ul>}
        </li>
        {links.slice(1).map(link)}
      </ul>
    );
  }

  const languages = locales.map((language) => <a key={language} href={`/${language}${suffix}`} hrefLang={language} lang={language} aria-current={language === locale ? 'true' : undefined}>{language.toUpperCase()}</a>);
  return (
    <header className='site-header' data-sf-section='site-header' ref={headerRef}>
      <div className='wrap header-inner'>
        <a className='wordmark' href={base} aria-label={brand} onClick={closeAll}>
          <span className='wordmark-main'>{words[0]}</span>
          {words.length > 1 && <span className='wordmark-sub'>{words.slice(1).join(' ')}</span>}
        </a>
        <nav className='desktop-nav' aria-label={zh ? '主导航' : 'Main navigation'}>{navigation(false)}</nav>
        <div className='header-tools'>
          {locales.length > 1 && <div className='locale-list' onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setLanguageOpen(false); }}>
            <button type='button' ref={languageRef} className='locale-trigger' aria-label={zh ? '切换语言' : 'Change language'} aria-expanded={languageOpen} onClick={() => { setLanguageOpen(!languageOpen); setCollectionsOpen(false); }}>{locale.toUpperCase()}<span className='chevron' aria-hidden='true' /></button>
            {languageOpen && <ul className='locale-menu'>{languages.map((item) => <li key={item.key}>{item}</li>)}</ul>}
          </div>}
          <a className='button header-cta' href={`${base}/contact`} onClick={closeAll}>{inquiry}</a>
          <button type='button' className='menu-toggle' ref={menuRef} aria-label={drawerOpen ? (zh ? '关闭菜单' : 'Close menu') : (zh ? '打开菜单' : 'Open menu')} aria-expanded={drawerOpen} aria-controls={drawerOpen ? 'mobile-navigation' : undefined} onClick={() => { setCollectionsOpen(false); setLanguageOpen(false); hoverOpened.current = false; setDrawerOpen(!drawerOpen); }}><span /><span /></button>
        </div>
      </div>
      {drawerOpen && <>
        <div className='drawer-backdrop' aria-hidden='true' onClick={closeAll} />
        <nav className='mobile-panel' id='mobile-navigation' aria-label={zh ? '移动端导航' : 'Mobile navigation'}>
          {navigation(true)}
          <a className='button' href={`${base}/contact`} onClick={closeAll}>{inquiry}<span className='arrow' aria-hidden='true' /></a>
          {locales.length > 1 && <div className='mobile-locales'>{languages}</div>}
        </nav>
      </>}
    </header>
  );
}

export { SiteHeader };
