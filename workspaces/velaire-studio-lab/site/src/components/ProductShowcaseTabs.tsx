'use client';

import { useState } from 'react';
import { getCategories, getProducts, t } from '../lib/dossier';

export default function ProductShowcaseTabs({ locale }: { locale: string }) {
  const [active, setActive] = useState('');
  const [query, setQuery] = useState('');
  const zh = locale.startsWith('zh');
  const categories = getCategories(locale);
  const products = getProducts(locale).sort((a, b) => a.sku.localeCompare(b.sku, 'en', { numeric: true }));
  const keyword = query.trim().toLowerCase();
  const filtered = products.filter((product) => {
    if (active && product.categorySlug !== active) return false;
    const searchable = [product.name, product.sku, product.categoryName, product.summary,
      ...product.specs.map((spec) => `${t(spec.label, locale)} ${spec.value} ${spec.unit || ''}`),
      ...(product.attributes || []).map((attribute) => `${t(attribute.label, locale)} ${t(attribute.value, locale)}`),
    ].join(' ').toLowerCase();
    return keyword.split(/\s+/).every((part) => searchable.includes(part));
  });

  return (
    <div className='showcase'>
      <div className='showcase-bar'>
        <div className='tabs' role='group' aria-label={zh ? '按品类筛选' : 'Filter by collection'}>
          <button type='button' aria-pressed={!active} onClick={() => setActive('')}>{zh ? '全部款式' : 'All Looks'}</button>
          {categories.map((category) => <button key={category.slug} type='button' aria-pressed={active === category.slug} onClick={() => setActive(category.slug)}>{category.name}</button>)}
        </div>
        <div className='search-field'>
          <input type='search' value={query} onChange={(event) => setQuery(event.target.value)} aria-label={zh ? '搜索款式或款号' : 'Search the collection'} placeholder={zh ? '搜索款式或款号' : 'Search by style or SKU'} />
          {query && <button type='button' onClick={() => setQuery('')}>{zh ? '清除' : 'Clear'}</button>}
        </div>
      </div>
      <div className='sr-only' role='status' aria-live='polite'>{filtered.length} {zh ? '款' : 'looks'}</div>
      <div className='product-grid'>
        {filtered.map((product) => {
          const image = product.primaryImage;
          const attribute = product.attributes?.[0];
          const spec = product.specs[0];
          return (
            <a key={product.slug} className='product-card' href={product.href}>
              <div className='product-image'>
                <span className='sku'>{product.sku}</span>
                {image && <img src={image.path} alt={t(image.alt, locale, product.name)} width={image.width} height={image.height} loading='lazy' />}
              </div>
              <div className='card-meta'><h3>{product.name}</h3><span className='arrow' aria-hidden='true' /></div>
              <span className='small-label'>{product.categoryName}</span>
              {(attribute || spec) && <dl className='card-specs'>
                {attribute && <div><dt>{t(attribute.label, locale, attribute.key)}</dt><dd>{t(attribute.value, locale)}</dd></div>}
                {spec && <div><dt>{t(spec.label, locale, spec.key)}</dt><dd>{spec.value}{spec.unit ? ` ${spec.unit}` : ''}</dd></div>}
              </dl>}
            </a>
          );
        })}
      </div>
      {!filtered.length && <div className='empty-results'><p>{zh ? '未找到匹配的款式。' : 'No looks match your search.'}</p><button type='button' className='text-link' onClick={() => { setQuery(''); setActive(''); }}>{zh ? '查看所有款式' : 'Show all looks'}</button></div>}
    </div>
  );
}

export { ProductShowcaseTabs };
