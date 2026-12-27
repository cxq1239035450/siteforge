'use client';

import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { dossier } from '../lib/dossier';

export interface ProductContext {
  productName?: string;
  sku?: string;
  sourcePage?: string;
}

export interface InquiryFormProps {
  locale: string;
  productContext?: ProductContext;
}

type SubmissionState = 'idle' | 'sending' | 'success' | 'error';

export default function InquiryForm({ locale, productContext }: InquiryFormProps) {
  const [status, setStatus] = useState<SubmissionState>('idle');
  const id = useId();
  const zh = locale.startsWith('zh');
  const product = [productContext?.sku, productContext?.productName].filter(Boolean).join(' · ');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === 'sending') return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const read = (name: string) => String(fields.get(name) ?? '').trim();
    if (read('company_website_fax')) return;
    const fullName = read('fullName');
    const email = read('email');
    const requirements = read('requirements');
    if (!fullName || !email || !requirements) {
      const empty = !fullName ? 'fullName' : !email ? 'email' : 'requirements';
      const field = form.elements.namedItem(empty);
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        field.setCustomValidity(zh ? '请填写此字段。' : 'Please complete this field.');
        field.reportValidity();
      }
      return;
    }
    setStatus('sending');
    try {
      const response = await fetch('/api/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          tenantId: dossier.tenantId,
          locale,
          fullName,
          email,
          requirements,
          company_website_fax: '',
          productContext,
          productName: productContext?.productName,
          sku: productContext?.sku,
          sourcePage: productContext?.sourcePage || window.location.pathname,
        }),
      });
      if (!response.ok) throw new Error('Inquiry request failed');
      if (response.headers.get('content-type')?.includes('application/json')) {
        const result: unknown = await response.json();
        if (result && typeof result === 'object' && (('success' in result && result.success === false) || ('ok' in result && result.ok === false))) throw new Error('Inquiry was declined');
      }
      form.reset();
      setStatus('success');
    } catch {
      setStatus('error');
    }
  }

  return (
    <form className='inquiry-form' method='post' action='/api/inquiries' onSubmit={submit} aria-busy={status === 'sending'} onInput={(event) => {
      const field = event.target;
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.setCustomValidity('');
      if (status === 'success' || status === 'error') setStatus('idle');
    }}>
      {product && <p className='product-context'>{product}</p>}
      <div className='fax-field' aria-hidden='true'>
        <label htmlFor={`${id}-fax`}>Company website fax</label>
        <input id={`${id}-fax`} type='text' name='company_website_fax' tabIndex={-1} autoComplete='off' defaultValue='' />
      </div>
      <div className='form-pair'>
        <label htmlFor={`${id}-name`}>{zh ? '姓名' : 'Full name'}<input id={`${id}-name`} name='fullName' autoComplete='name' required disabled={status === 'sending'} /></label>
        <label htmlFor={`${id}-email`}>{zh ? '电子邮箱' : 'Email address'}<input id={`${id}-email`} name='email' type='email' autoComplete='email' required disabled={status === 'sending'} /></label>
      </div>
      <label htmlFor={`${id}-requirements`}>{zh ? '开发需求' : 'Project requirements'}
        <textarea id={`${id}-requirements`} name='requirements' required rows={5} disabled={status === 'sending'} placeholder={zh ? '请描述款式、面料方向、尺码范围与目标数量。' : 'Describe your silhouette, fabric direction, size range and target quantities.'} />
      </label>
      <button type='submit' className='button' disabled={status === 'sending'}>{status === 'sending' ? (zh ? '正在提交' : 'Sending') : (zh ? '提交询盘' : 'Send Inquiry')}<span className='arrow' aria-hidden='true' /></button>
      <div aria-live='polite' aria-atomic='true'>
        {status === 'success' && <p className='form-status' role='status'>{zh ? '感谢您的来信，开发需求已提交。' : 'Thank you. Your inquiry has been received.'}</p>}
        {status === 'error' && <p className='form-status form-error' role='alert'>{zh ? '提交失败，请重试。' : 'We couldn’t send your inquiry. Please try again.'}{dossier.contact.email && <> <a className='text-link' href={`mailto:${dossier.contact.email}`}>{dossier.contact.email}</a></>}</p>}
      </div>
    </form>
  );
}

export { InquiryForm };
