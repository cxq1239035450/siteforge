import type { CompiledTenantSite, EnterpriseDossier } from "@siteforge/contracts";

export type ManagedFilePolicy = "template" | "data-always";

export interface GeneratedSiteFile {
  relativePath: string;
  content: string;
  policy: ManagedFilePolicy;
}

const STANDALONE_GLOBALS_CSS = `:root {
  --in-oklab: ;
  --in-oklch: ;
  --sf-primary: #0f172a;
  --sf-accent: #4f46e5;
  --sf-surface: #f8fafc;
  --sf-canvas: #ffffff;
  --sf-border: #e2e8f0;
  --sf-border-strong: #cbd5e1;
  --sf-input-border: #64748b;
  --sf-text: #0f172a;
  --sf-text-secondary: #334155;
  --sf-muted: #475569;
  --sf-error: #dc2626;
  --sf-error-bg: #fef2f2;
  --sf-success: #059669;
  --sf-hover: #f1f5f9;
  --sf-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  --sf-shadow-xs: 0 1px 2px rgba(15, 23, 42, 0.04);
  --sf-shadow-card: 0 1px 2px rgba(15, 23, 42, 0.04), 0 6px 16px -4px rgba(15, 23, 42, 0.05);
  --sf-shadow-elevated: 0 4px 12px -2px rgba(15, 23, 42, 0.06), 0 20px 36px -8px rgba(15, 23, 42, 0.09);
}

@supports (background: linear-gradient(in oklab, white, black)) {
  :root {
    --in-oklab: in oklab;
    --in-oklch: in oklch;
  }
}

*, *::before, *::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--sf-text);
  background: var(--sf-canvas);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}

a {
  color: var(--sf-accent);
  text-decoration: none;
}

a:hover {
  text-decoration: underline;
}

.sf-storefront {
  --sf-accent-soft: #eef2ff;
  --sf-accent-border: #c7d2fe;
  --sf-accent-hover: #4338ca;
  --sf-primary-soft: #f1f5f9;
  min-block-size: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--sf-canvas);
  color: var(--sf-text);
}

@supports (color: color-mix(in oklab, #4f46e5 12%, white)) {
  .sf-storefront {
    --sf-accent-soft: color-mix(in oklab, var(--sf-accent) 10%, white);
    --sf-accent-border: color-mix(in oklab, var(--sf-accent) 26%, white);
    --sf-accent-hover: color-mix(in oklab, var(--sf-accent) 88%, black);
    --sf-primary-soft: color-mix(in oklab, var(--sf-primary) 7%, white);
  }
}

.sf-storefront > main { flex: 1; }

.sf-container {
  max-inline-size: 1200px;
  margin-inline: auto;
  padding-inline: clamp(1.25rem, 3vw, 2rem);
}

.sf-section {
  padding-block: clamp(3.25rem, 6vw, 4.75rem);
  border-block-end: 1px solid var(--sf-border);
}

.sf-section-alt { background: var(--sf-surface); }

.sf-section-header {
  max-inline-size: 68ch;
  margin-block-end: 2rem;
}

.sf-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--sf-accent);
  margin-block-end: 0.6rem;
}

.sf-section-title {
  margin: 0;
  font-size: clamp(1.55rem, 2.5vw, 2.1rem);
  font-weight: 800;
  letter-spacing: -0.025em;
  line-height: 1.25;
  color: var(--sf-primary);
}

.sf-section-subtitle {
  margin: 0.65rem 0 0;
  color: var(--sf-muted);
  font-size: 1rem;
  line-height: 1.65;
}

.visually-hidden:where(:not(:focus-within, :active)) {
  position: absolute !important;
  clip-path: inset(50%) !important;
  overflow: hidden !important;
  width: 1px !important;
  height: 1px !important;
  margin: -1px !important;
  padding: 0 !important;
  border: 0 !important;
  white-space: nowrap !important;
}

.sf-site-header {
  position: sticky;
  inset-block-start: 0;
  z-index: 30;
  border-block-end: 1px solid var(--sf-border);
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(14px);
}

.sf-header-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: safe center;
  justify-content: space-between;
  gap: 0.875rem 1.5rem;
  min-block-size: 4.25rem;
  padding-block: 0.625rem;
}

.sf-brand-link {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  font-weight: 800;
  font-size: 1.08rem;
  letter-spacing: -0.02em;
  color: var(--sf-primary);
}

.sf-brand-link:hover {
  text-decoration: none;
  color: var(--sf-accent);
}

.sf-brand-mark {
  display: grid;
  inline-size: 2rem;
  block-size: 2rem;
  flex: 0 0 2rem;
  place-items: center;
  border-radius: 0.55rem;
  background: var(--sf-primary);
  color: #ffffff;
  font-size: 0.78rem;
  font-weight: 800;
  box-shadow: var(--sf-shadow-xs);
}

.sf-nav-links {
  display: flex;
  flex-wrap: wrap;
  flex-wrap: balance;
  align-items: center;
  gap: 0.35rem;
}

.sf-nav-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 0.45rem 0.85rem;
  border-radius: 0.5rem;
  font-size: 0.925rem;
  font-weight: 500;
  color: var(--sf-text-secondary);
}

.sf-nav-link:hover {
  background: var(--sf-hover);
  color: var(--sf-primary);
  text-decoration: none;
}

.sf-nav-link:focus-visible,
.sf-lang-pill:focus-visible,
.sf-brand-link:focus-visible {
  outline: 3px solid var(--sf-accent);
  outline-offset: 2px;
}

.sf-nav-link[aria-current="page"] {
  font-weight: 700;
  color: var(--sf-accent);
  background: var(--sf-accent-soft);
}

.sf-nav-link[aria-current="page"]::after {
  content: "";
  position: absolute;
  inset-inline: 0.65rem;
  inset-block-end: 0.2rem;
  block-size: 2px;
  border-radius: 2px;
  background: var(--sf-accent);
}

.sf-lang-switch {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem;
  border-radius: 0.55rem;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
  gap: 0.2rem;
}

.sf-lang-pill {
  padding: 0.22rem 0.58rem;
  border-radius: 0.4rem;
  font-size: 0.76rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--sf-muted);
  border: 1px solid transparent;
}

.sf-lang-pill:hover {
  color: var(--sf-primary);
  text-decoration: none;
}

.sf-lang-pill[aria-current="true"] {
  background: #ffffff;
  color: var(--sf-primary);
  font-weight: 700;
  border-color: var(--sf-border-strong);
  box-shadow: var(--sf-shadow-xs);
}

.sf-hero {
  position: relative;
  overflow: clip;
  padding-block: clamp(3.5rem, 7vw, 5.5rem);
  border-block-end: 1px solid var(--sf-border);
  background:
    radial-gradient(circle at 10% 15%, var(--sf-accent-soft), transparent 42%),
    linear-gradient(180deg var(--in-oklab), #ffffff 0%, var(--sf-surface) 100%);
}

.sf-hero::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(to right, rgba(148, 163, 184, 0.11) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(148, 163, 184, 0.11) 1px, transparent 1px);
  background-size: 36px 36px;
  mask-image: radial-gradient(ellipse at 30% 25%, black 35%, transparent 82%);
  pointer-events: none;
}

.sf-hero-inner { position: relative; z-index: 1; }

.sf-hero-split {
  display: grid;
  gap: 2.5rem;
  align-items: center;
}

.sf-hero-split:has(.sf-hero-media) {
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
}

.sf-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.32rem 0.85rem;
  border-radius: 999px;
  background: var(--sf-accent-soft);
  border: 1px solid var(--sf-accent-border);
  color: var(--sf-accent);
  font-size: 0.82rem;
  font-weight: 700;
  margin-block: 0 1.1rem;
}

.sf-badge::before {
  content: "";
  inline-size: 0.45rem;
  block-size: 0.45rem;
  border-radius: 50%;
  background: var(--sf-accent);
}

.sf-hero-title {
  margin-block: 0 1.1rem;
  font-size: clamp(2rem, 3.8vw, 3.1rem);
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.03em;
  color: var(--sf-primary);
  max-inline-size: 24ch;
}

.sf-hero-lead {
  margin-block: 0 1.85rem;
  font-size: clamp(1.02rem, 1.4vw, 1.18rem);
  line-height: 1.7;
  color: var(--sf-muted);
  max-inline-size: 64ch;
}

.sf-cta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.875rem;
}

.sf-hero-media {
  border-radius: 1rem;
  overflow: clip;
  border: 1px solid var(--sf-border);
  background: #ffffff;
  box-shadow: var(--sf-shadow-elevated);
}

.sf-hero-media img {
  display: block;
  inline-size: 100%;
  block-size: auto;
  object-fit: cover;
}

.sf-metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1rem;
  margin: 2.5rem 0 0;
}

.sf-metric-card {
  position: relative;
  padding: 1.25rem 1.35rem;
  border-radius: 0.875rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-card);
}

.sf-metric-card::before {
  content: "";
  position: absolute;
  inset-block-start: 0;
  inset-inline: 1.25rem;
  block-size: 2px;
  border-radius: 2px;
  background: var(--sf-accent);
  opacity: 0.7;
}

.sf-metric-card dt {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--sf-muted);
}

.sf-metric-card dd {
  margin: 0.45rem 0 0;
  font-size: 1.6rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.15;
  color: var(--sf-primary);
  font-variant-numeric: tabular-nums;
}

.sf-metric-unit {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--sf-muted);
}

.sf-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  grid-auto-rows: auto;
  gap: 1.25rem;
}

.sf-card {
  grid-row: span 3;
  display: grid;
  grid-template-rows: auto 1fr auto;
  grid-template-rows: subgrid;
  gap: 0.75rem;
  padding: 1.5rem;
  border-radius: 0.95rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-card);
  transition: border-color 0.18s ease, box-shadow 0.18s ease, translate 0.18s ease;
}

.sf-card:has(a.sf-card-link) { position: relative; }
.sf-card a.sf-card-link { color: var(--sf-primary); text-decoration: none; }
.sf-card a.sf-card-link::after { content: ""; position: absolute; inset: 0; }
.sf-card a.sf-card-link:focus-visible { outline: none; }
.sf-card:has(a.sf-card-link:focus-visible) { outline: 3px solid var(--sf-accent); outline-offset: 2px; }
.sf-card:has(a.sf-card-link:hover) { border-color: var(--sf-accent-border); box-shadow: var(--sf-shadow-elevated); }

.sf-card h3 { margin: 0; font-size: 1.18rem; font-weight: 700; color: var(--sf-primary); }
.sf-card p { margin: 0; color: var(--sf-muted); font-size: 0.95rem; line-height: 1.65; }
.sf-card footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-block-start: 0.875rem;
  border-block-start: 1px solid var(--sf-border);
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--sf-accent);
}

.sf-pill-neutral {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.65rem;
  border-radius: 999px;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
  color: var(--sf-text-secondary);
  font-size: 0.78rem;
  font-weight: 600;
}

.sf-spec-meta-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-block-end: 1.25rem;
}

.table-wrapper {
  overflow: auto;
  max-inline-size: 100%;
  max-block-size: min(540px, 80dvh);
  container-type: inline-size;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
  border: 1px solid var(--sf-border);
  border-radius: 0.95rem;
  background: #ffffff;
  box-shadow: var(--sf-shadow-card);
}

.table-wrapper:focus-visible { outline: 3px solid var(--sf-accent); outline-offset: 2px; }

.sf-data-table {
  inline-size: 100%;
  border-collapse: separate;
  border-spacing: 0;
  text-align: start;
  font-size: 0.94rem;
}

.sf-data-table caption {
  padding: 0.95rem 1.25rem;
  font-weight: 700;
  font-size: 0.9rem;
  text-align: start;
  color: var(--sf-text-secondary);
  background: var(--sf-surface);
  border-block-end: 1px solid var(--sf-border);
}

.sf-data-table thead { position: sticky; inset-block-start: 0; z-index: 1; background: var(--sf-surface); }
.sf-data-table thead th {
  font-size: 0.78rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--sf-muted);
  background: var(--sf-surface);
}

.sf-data-table th, .sf-data-table td {
  padding: 0.9rem 1.25rem;
  border-block-end: 1px solid var(--sf-border);
  white-space: nowrap;
}

.sf-data-table tbody tr:last-child th, .sf-data-table tbody tr:last-child td { border-block-end: 0; }
.sf-data-table tbody tr:hover td, .sf-data-table tbody tr:hover th { background: #f8fafc; }
.sf-data-table tbody th { position: sticky; inset-inline-start: 0; background: #ffffff; font-weight: 600; color: var(--sf-primary); }

.sf-td-mono { font-family: var(--sf-mono); font-variant-numeric: tabular-nums; font-weight: 600; color: var(--sf-primary); }
.sf-td-source {
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.55rem;
  border-radius: 0.375rem;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
  color: var(--sf-muted);
  font-family: var(--sf-mono);
  font-size: 0.78rem;
}

@container (width < 600px) {
  .sf-data-table, .sf-data-table thead, .sf-data-table tbody, .sf-data-table tr, .sf-data-table th, .sf-data-table td {
    display: block;
    white-space: normal;
  }
  .sf-data-table thead { display: none; }
  .sf-data-table tr { margin: 0.75rem; border: 1px solid var(--sf-border); border-radius: 0.65rem; overflow: clip; }
  .sf-data-table tbody th { position: sticky; inset-block-start: 0; z-index: 2; background: var(--sf-surface); }
  .sf-data-table td:nth-child(2)::before { content: var(--label-2, "Value") ": "; font-weight: 600; color: var(--sf-muted); }
  .sf-data-table td:nth-child(3)::before { content: var(--label-3, "Source") ": "; font-weight: 600; color: var(--sf-muted); }
  .sf-data-table td:nth-child(4)::before { content: var(--label-4, "Spec") ": "; font-weight: 600; color: var(--sf-muted); }
  .sf-data-table td:nth-child(5)::before { content: var(--label-5, "Spec") ": "; font-weight: 600; color: var(--sf-muted); }
  .sf-data-table td:nth-child(6)::before { content: var(--label-6, "Spec") ": "; font-weight: 600; color: var(--sf-muted); }
}

.sf-factory-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  gap: 1.5rem;
  align-items: start;
}

.sf-factory-panel {
  padding: 1.75rem;
  border-radius: 1rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-card);
}

.sf-factory-entity { display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem; margin-block-end: 0.85rem; }
.sf-factory-entity strong { font-size: 1.15rem; color: var(--sf-primary); }
.sf-cert-grid { display: flex; flex-wrap: wrap; gap: 0.65rem; margin-block: 1.15rem 0; }
.sf-cert-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.45rem 0.9rem;
  border-radius: 0.6rem;
  background: var(--sf-accent-soft);
  border: 1px solid var(--sf-accent-border);
  color: var(--sf-primary);
  font-size: 0.88rem;
  font-weight: 600;
}
.sf-cert-check { color: var(--sf-accent); font-weight: 800; }
.sf-address-list { display: grid; gap: 0.75rem; }
.sf-address-card { padding: 1rem 1.15rem; border-radius: 0.75rem; background: var(--sf-surface); border: 1px solid var(--sf-border); }
.sf-address-head { display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; font-weight: 700; color: var(--sf-primary); margin-block-end: 0.3rem; }
.sf-address-card p { margin: 0; font-size: 0.9rem; color: var(--sf-muted); }

.sf-accordion-list { max-inline-size: 860px; }
.sf-accordion details {
  border: 1px solid var(--sf-border);
  border-radius: 0.85rem;
  margin-block-end: 0.85rem;
  background: #ffffff;
  box-shadow: var(--sf-shadow-xs);
}
.sf-accordion details[open] { border-color: var(--sf-accent-border); box-shadow: var(--sf-shadow-card); }
.sf-accordion summary {
  list-style: none;
  display: flex;
  align-items: center;
  gap: 0.75ch;
  padding: 1.1rem 1.35rem;
  font-weight: 600;
  color: var(--sf-primary);
  cursor: pointer;
}
.sf-accordion summary::-webkit-details-marker { display: none; }
.sf-accordion summary:hover { background: var(--sf-hover); border-radius: 0.85rem; }
.sf-accordion summary:focus-visible { outline: 3px solid var(--sf-accent); outline-offset: 2px; border-radius: 0.75rem; }
.sf-accordion summary::before {
  content: "";
  inline-size: 1.1em;
  block-size: 1.1em;
  flex-shrink: 0;
  background-color: var(--sf-accent);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='currentColor'%3E%3Cpath fill-rule='evenodd' d='M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z' clip-rule='evenodd'/%3E%3C/svg%3E") no-repeat center / contain;
  rotate: -90deg;
}
.sf-accordion details[open] > summary::before { rotate: 0deg; }
.sf-accordion-answer { padding: 0 1.35rem 1.25rem 2.75rem; color: var(--sf-muted); line-height: 1.7; }

.sf-rfq-layout {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 2.25rem;
  align-items: start;
}
.sf-rfq-contact-cards { display: grid; gap: 0.75rem; margin-block-start: 1.5rem; }
.sf-rfq-contact-item { padding: 1rem 1.15rem; border-radius: 0.8rem; background: #ffffff; border: 1px solid var(--sf-border); box-shadow: var(--sf-shadow-xs); }
.sf-rfq-contact-item span { display: block; font-size: 0.78rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--sf-muted); }
.sf-rfq-contact-item a { display: inline-block; margin-block-start: 0.2rem; font-size: 0.98rem; font-weight: 700; color: var(--sf-primary); }
.sf-rfq-form-card { padding: clamp(1.5rem, 3vw, 2.25rem); border-radius: 1.1rem; background: #ffffff; border: 1px solid var(--sf-border); box-shadow: var(--sf-shadow-elevated); }

.sf-form-group { display: flex; flex-direction: column; align-items: flex-start; gap: 0.28rem; margin-block-end: 1.25rem; }
.sf-form-group label { font-weight: 600; font-size: 0.92rem; color: var(--sf-primary); }
.sf-required-star { color: var(--sf-error); }
.sf-hint { display: block; color: var(--sf-muted); font-size: 0.84rem; }
.sf-input, .sf-textarea {
  inline-size: 100%;
  font: inherit;
  font-size: max(1rem, 1em);
  padding: 0.72rem 0.9rem;
  min-block-size: 48px;
  border: 1.5px solid var(--sf-input-border);
  border-radius: 0.6rem;
  background: #ffffff;
  color: var(--sf-text);
}
.sf-input:focus-visible, .sf-textarea:focus-visible, .sf-btn:focus-visible { outline: 3px solid var(--sf-accent); outline-offset: 2px; }
.sf-error-msg { display: none; color: var(--sf-error); font-size: 0.86rem; margin-block-start: 0.25rem; font-weight: 500; }
:is(.sf-input, .sf-textarea):is(:user-invalid, .user-invalid-fallback) { border-color: var(--sf-error); background-color: var(--sf-error-bg); }
:is(.sf-input, .sf-textarea):is(:user-invalid, .user-invalid-fallback) + .sf-error-msg { display: block; }
:is(.sf-input, .sf-textarea):is(:user-valid, .user-valid-fallback) { border-color: var(--sf-success); }

.sf-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-block-size: 48px;
  padding: 0.75rem 1.5rem;
  font: inherit;
  font-size: 0.95rem;
  font-weight: 600;
  border-radius: 0.6rem;
  border: 1px solid transparent;
  cursor: pointer;
  background: var(--sf-accent);
  color: #ffffff;
}
.sf-btn:hover { background: var(--sf-accent-hover); text-decoration: none; }
.sf-btn:disabled { opacity: 0.68; cursor: not-allowed; }
.sf-btn-block { inline-size: 100%; }
.sf-btn-secondary { background: #ffffff; color: var(--sf-primary); border: 1.5px solid var(--sf-border-strong); }
.sf-btn-secondary:hover { background: var(--sf-hover); }

.sf-site-footer { padding-block: 3rem 2rem; background: var(--sf-primary); color: #f8fafc; }
.sf-footer-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 1.1fr);
  gap: 2rem;
  padding-block-end: 2rem;
  border-block-end: 1px solid rgba(255, 255, 255, 0.12);
}
.sf-footer-brand { font-size: 1.12rem; font-weight: 800; margin: 0 0 0.65rem; color: #ffffff; }
.sf-footer-heading { font-size: 0.78rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #94a3b8; margin: 0 0 0.85rem; }
.sf-footer-links { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
.sf-footer-links a { color: #cbd5e1; font-size: 0.92rem; }
.sf-footer-links a:hover { color: #ffffff; }
.sf-footer-meta { margin: 0 0 0.5rem; color: #cbd5e1; font-size: 0.92rem; }
.sf-footer-addr { margin: 0.35rem 0 0; color: #94a3b8; font-size: 0.86rem; }
.sf-footer-bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-block-start: 1.25rem;
  font-size: 0.82rem;
  color: #94a3b8;
}

@media (max-width: 920px) {
  .sf-hero-split:has(.sf-hero-media),
  .sf-factory-grid,
  .sf-rfq-layout,
  .sf-footer-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
`;

const STANDALONE_RFQ_CLIENT_TSX = `"use client";

import React, { useEffect, useId, useRef, useState } from "react";

export interface RfqFormClientProps {
  headingId: string;
  tenantId: string;
  locale: string;
  submitEndpoint: string;
}

const LABELS: Record<
  string,
  {
    fullName: string;
    email: string;
    emailHint: string;
    emailError: string;
    phone: string;
    requirements: string;
    requirementsHint: string;
    requirementsError: string;
    nameError: string;
    submit: string;
    submitting: string;
    success: string;
  }
> = {
  en: {
    fullName: "Full Name & Company",
    email: "Work Email Address",
    emailHint: "Format: engineer@company.com",
    emailError: "Enter a valid work email address in the format engineer@company.com.",
    phone: "Phone / WhatsApp (Optional)",
    requirements: "Workpiece Specs & Target Cycle Time",
    requirementsHint: "Include material, max dimensions (mm), and daily output target.",
    requirementsError: "Please enter at least 10 characters describing your workpiece or application.",
    nameError: "Please enter your name or company name.",
    submit: "Send Engineering RFQ",
    submitting: "Submitting RFQ...",
    success: "Thank you. Your RFQ has been recorded and routed to our engineering team.",
  },
  zh: {
    fullName: "您的姓名与企业名称",
    email: "企业联系邮箱",
    emailHint: "格式示例：engineer@company.com",
    emailError: "请输入格式正确的联系邮箱，例如 engineer@company.com。",
    phone: "联系电话 / 微信 / WhatsApp（选填）",
    requirements: "工件材质、尺寸与节拍技术要求",
    requirementsHint: "请简要说明工件尺寸(mm)、材质及期望产能节拍。",
    requirementsError: "请至少输入 10 个字符描述您的工件或自动化工艺需求。",
    nameError: "请填写您的姓名或公司名称。",
    submit: "提交工程技术询盘",
    submitting: "正在提交询盘...",
    success: "提交成功！您的技术需求已登记并分发至自动化工程团队。",
  },
  vi: {
    fullName: "Họ tên & Tên công ty",
    email: "Email công việc",
    emailHint: "Định dạng: engineer@company.com",
    emailError: "Vui lòng nhập địa chỉ email hợp lệ theo định dạng engineer@company.com.",
    phone: "Số điện thoại / WhatsApp / Zalo (Tùy chọn)",
    requirements: "Kích thước phôi & Yêu cầu kỹ thuật",
    requirementsHint: "Ghi rõ vật liệu, kích thước tối đa (mm) và sản lượng mục tiêu.",
    requirementsError: "Vui lòng nhập ít nhất 10 ký tự mô tả yêu cầu gia công của bạn.",
    nameError: "Vui lòng nhập họ tên hoặc tên công ty.",
    submit: "Gửi yêu cầu báo giá kỹ thuật",
    submitting: "Đang gửi...",
    success: "Đã nhận yêu cầu! Đội ngũ kỹ sư sẽ phản hồi trong vòng 24 giờ làm việc.",
  },
};

/** 渲染支持本地容器接口与静态模式外部收件网关切换的无障碍工程询盘表单。 */
export function RfqFormClient({
  headingId,
  tenantId,
  locale,
  submitEndpoint,
}: RfqFormClientProps) {
  const uid = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const announcerRef = useRef<HTMLDivElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  const resolvedEndpoint =
    process.env.NEXT_PUBLIC_INQUIRY_ENDPOINT?.trim() || submitEndpoint;
  const t = LABELS[locale] ?? LABELS.en;

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;

    const supportsUserInvalid =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("selector(:user-invalid)");

    const dirtyState = new WeakMap<
      Element,
      { hasInteracted: boolean; hasBlurred: boolean }
    >();
    const flagged = new WeakSet<Element>();
    const announced = new WeakSet<Element>();
    let announceTimer: ReturnType<typeof setTimeout> | undefined;
    let announcedField: Element | null = null;

    const linkError = (
      el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
      shown: boolean
    ) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute("aria-describedby") || "")
        .split(/\\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
      else el.removeAttribute("aria-describedby");
    };

    const spokenText = (node: HTMLElement): string => {
      const copy = node.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
      copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
        n.replaceWith(\`\${n.getAttribute("aria-label")}: \`);
      });
      return (copy.textContent || "").replace(/\\s+/g, " ").trim();
    };

    const announceError = (
      el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    ) => {
      const errorId = el.dataset.error;
      const errorEl = errorId ? document.getElementById(errorId) : null;
      const announcer = announcerRef.current;
      if (!errorEl || !announcer) return;

      const label = el.labels?.[0] ? \`\${spokenText(el.labels[0])}: \` : "";
      clearTimeout(announceTimer);
      announcer.textContent = "";
      announcedField = el;
      announceTimer = setTimeout(() => {
        if (announcerRef.current) {
          announcerRef.current.textContent = label + spokenText(errorEl);
        }
      }, 500);
    };

    const syncField = (target: EventTarget | null, announce = false) => {
      if (
        !(
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement
        )
      ) {
        return;
      }

      let isInvalid = false;
      if (supportsUserInvalid) {
        isInvalid = target.matches(":user-invalid");
      } else {
        const st = dirtyState.get(target);
        if (st?.hasInteracted && st?.hasBlurred) {
          isInvalid = !target.validity.valid;
          target.classList.toggle("user-invalid-fallback", isInvalid);
          target.classList.toggle("user-valid-fallback", !isInvalid);
        }
      }

      if (isInvalid) {
        if (announce && !announced.has(target)) {
          announceError(target);
          announced.add(target);
        }
        target.setAttribute("aria-invalid", "true");
        linkError(target, true);
        flagged.add(target);
      } else if (
        flagged.has(target) ||
        target.getAttribute("aria-invalid") !== "true"
      ) {
        target.setAttribute("aria-invalid", "false");
        linkError(target, false);
        flagged.delete(target);
        announced.delete(target);
        if (announcedField === target && announcerRef.current) {
          clearTimeout(announceTimer);
          announcerRef.current.textContent = "";
        }
      }
    };

    form.querySelectorAll("input, select, textarea").forEach((el) => syncField(el, false));

    const onBlur = (e: Event) => {
      if (e.target instanceof Element) {
        const st = dirtyState.get(e.target) || { hasInteracted: false, hasBlurred: false };
        st.hasBlurred = true;
        dirtyState.set(e.target, st);
      }
      syncField(e.target, true);
    };

    const onInput = (e: Event) => {
      if (e.target instanceof Element) {
        const st = dirtyState.get(e.target) || { hasInteracted: false, hasBlurred: false };
        st.hasInteracted = true;
        dirtyState.set(e.target, st);
        if (e.target.hasAttribute("aria-invalid")) syncField(e.target, false);
      }
    };

    const onInvalid = (e: Event) => {
      if (e.target instanceof Element) {
        dirtyState.set(e.target, { hasInteracted: true, hasBlurred: true });
        announced.add(e.target);
        syncField(e.target, false);
      }
    };

    const onReset = () => {
      setTimeout(() => {
        form.querySelectorAll("input, select, textarea").forEach((el) => {
          dirtyState.delete(el);
          el.classList.remove("user-invalid-fallback", "user-valid-fallback");
          syncField(el, false);
        });
      });
    };

    form.addEventListener("blur", onBlur, true);
    form.addEventListener("input", onInput);
    form.addEventListener("invalid", onInvalid, true);
    form.addEventListener("reset", onReset, true);

    return () => {
      clearTimeout(announceTimer);
      form.removeEventListener("blur", onBlur, true);
      form.removeEventListener("input", onInput);
      form.removeEventListener("invalid", onInvalid, true);
      form.removeEventListener("reset", onReset, true);
    };
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      firstInvalid?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData(form);
      const res = await fetch(resolvedEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fd.entries())),
      });
      if (res.ok) {
        setSubmittedMsg(t.success);
        form.reset();
      }
    } finally {
      setSubmitting(false);
    }
  }

  const nameId = \`\${uid}-name\`;
  const nameErrId = \`\${uid}-name-err\`;
  const emailId = \`\${uid}-email\`;
  const emailHintId = \`\${uid}-email-hint\`;
  const emailErrId = \`\${uid}-email-err\`;
  const phoneId = \`\${uid}-phone\`;
  const reqId = \`\${uid}-req\`;
  const reqHintId = \`\${uid}-req-hint\`;
  const reqErrId = \`\${uid}-req-err\`;

  return (
    <>
      <div ref={announcerRef} aria-live="polite" className="visually-hidden" />
      <form
        ref={formRef}
        method="POST"
        action={resolvedEndpoint}
        aria-labelledby={headingId}
        onSubmit={handleSubmit}
      >
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="locale" value={locale} />
        <div aria-hidden="true" style={{ position: "absolute", insetInlineStart: "-9999px" }}>
          <input type="text" name="company_website_fax" tabIndex={-1} autoComplete="off" />
        </div>

        <div className="sf-form-group">
          <label htmlFor={nameId}>
            {t.fullName} <span className="sf-required-star" aria-hidden="true">*</span>
          </label>
          <input
            id={nameId}
            name="fullName"
            type="text"
            className="sf-input"
            required
            maxLength={120}
            autoComplete="name"
            enterKeyHint="next"
            aria-invalid="false"
            data-error={nameErrId}
          />
          <div id={nameErrId} className="sf-error-msg">
            <span role="img" aria-label="Error">❌</span> {t.nameError}
          </div>
        </div>

        <div className="sf-form-group">
          <label htmlFor={emailId}>
            {t.email} <span className="sf-required-star" aria-hidden="true">*</span>
          </label>
          <span id={emailHintId} className="sf-hint">{t.emailHint}</span>
          <input
            id={emailId}
            name="email"
            type="email"
            className="sf-input"
            required
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            aria-invalid="false"
            aria-describedby={emailHintId}
            data-error={emailErrId}
          />
          <div id={emailErrId} className="sf-error-msg">
            <span role="img" aria-label="Error">❌</span> {t.emailError}
          </div>
        </div>

        <div className="sf-form-group">
          <label htmlFor={phoneId}>{t.phone}</label>
          <input
            id={phoneId}
            name="phone"
            type="tel"
            className="sf-input"
            autoComplete="tel"
            enterKeyHint="next"
            aria-invalid="false"
          />
        </div>

        <div className="sf-form-group">
          <label htmlFor={reqId}>
            {t.requirements} <span className="sf-required-star" aria-hidden="true">*</span>
          </label>
          <span id={reqHintId} className="sf-hint">{t.requirementsHint}</span>
          <textarea
            id={reqId}
            name="requirements"
            rows={4}
            className="sf-textarea"
            required
            minLength={10}
            maxLength={2000}
            aria-invalid="false"
            aria-describedby={reqHintId}
            data-error={reqErrId}
          />
          <div id={reqErrId} className="sf-error-msg">
            <span role="img" aria-label="Error">❌</span> {t.requirementsError}
          </div>
        </div>

        <button type="submit" className="sf-btn sf-btn-block" disabled={submitting}>
          {submitting ? t.submitting : t.submit}
        </button>

        {submittedMsg ? (
          <p
            role="status"
            style={{
              marginBlock: "1rem 0",
              padding: "0.875rem 1rem",
              borderRadius: "0.6rem",
              background: "#ecfdf5",
              border: "1px solid #a7f3d0",
              color: "#065f46",
              fontWeight: 600,
              fontSize: "0.92rem",
            }}
          >
            {submittedMsg}
          </p>
        ) : null}
      </form>
    </>
  );
}
`;

const STANDALONE_BLOCK_RENDERER_TSX = `import React from "react";
import { RfqFormClient } from "./RfqFormClient";

export interface StandaloneBlock {
  blockId: string;
  blockType: string;
  props: Record<string, unknown>;
}

interface HeroProps {
  badge?: string;
  headline: string;
  subheadline: string;
  primaryCtaLabel: string;
  primaryCtaHref: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  heroImage?: { src: string; alt: string; width: number; height: number };
  metrics: Array<{ label: string; value: string; unit?: string; verifiedSource: string }>;
}

interface CategoryProps {
  heading: string;
  categories: Array<{
    slug: string;
    name: string;
    description: string;
    productCount: number;
    href: string;
  }>;
}

interface SpecTableProps {
  heading: string;
  caption: string;
  productName: string;
  sku?: string;
  summary: string;
  applications: string[];
  specs: Array<{
    key: string;
    label: string;
    value: string;
    unit?: string;
    verifiedSource: string;
  }>;
}

interface FactoryProps {
  heading: string;
  legalName: string;
  foundedYear?: number;
  methodology?: string;
  certifications: string[];
  clientRegions: string[];
  addresses: Array<{ label: string; countryCode: string; fullAddress: string }>;
}

interface ComparisonProps {
  heading: string;
  caption: string;
  specColumns: Array<{ key: string; label: string }>;
  rows: Array<{
    productName: string;
    sku: string;
    href: string;
    values: Record<string, string>;
  }>;
}

interface FaqProps {
  heading: string;
  items: Array<{ id: string; question: string; answer: string }>;
}

interface RfqProps {
  heading: string;
  subheading: string;
  tenantId: string;
  locale: string;
  contactEmail: string;
  contactPhone: string;
  submitEndpoint: string;
}

/** 渲染完全解耦母仓依赖的独立站语义化 SSR 区块。 */
export function BlockRenderer({ blocks }: { blocks: StandaloneBlock[] }) {
  return (
    <>
      {blocks.map((block, index) => {
        const HeadingTag = index === 0 ? "h1" : "h2";

        switch (block.blockType) {
          case "HeroMetricsBlock": {
            const p = block.props as unknown as HeroProps;
            const hasValidImage =
              p.heroImage &&
              (p.heroImage.src.startsWith("http") || p.heroImage.src.startsWith("/"));

            return (
              <section key={block.blockId} className="sf-hero">
                <div className="sf-container sf-hero-inner">
                  <div className="sf-hero-split">
                    <div>
                      {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                      <HeadingTag className="sf-hero-title">{p.headline}</HeadingTag>
                      <p className="sf-hero-lead">{p.subheadline}</p>
                      <div className="sf-cta-row">
                        <a className="sf-btn" href={p.primaryCtaHref}>
                          {p.primaryCtaLabel}
                        </a>
                        {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                          <a className="sf-btn sf-btn-secondary" href={p.secondaryCtaHref}>
                            {p.secondaryCtaLabel}
                          </a>
                        ) : null}
                      </div>
                    </div>

                    {hasValidImage && p.heroImage ? (
                      <div className="sf-hero-media">
                        <img
                          src={p.heroImage.src}
                          alt={p.heroImage.alt}
                          width={p.heroImage.width}
                          height={p.heroImage.height}
                          fetchPriority={index === 0 ? "high" : undefined}
                          loading={index === 0 ? undefined : "lazy"}
                        />
                      </div>
                    ) : null}
                  </div>

                  {p.metrics.length > 0 ? (
                    <dl className="sf-metrics-grid">
                      {p.metrics.map((m) => (
                        <div key={\`\${m.label}-\${m.value}\`} className="sf-metric-card">
                          <dt>{m.label}</dt>
                          <dd>
                            {m.value}
                            {m.unit ? <span className="sf-metric-unit"> {m.unit}</span> : null}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </div>
              </section>
            );
          }

          case "CategoryMatrixBlock": {
            const p = block.props as unknown as CategoryProps;
            return (
              <section key={block.blockId} className="sf-section">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">PRODUCT PORTFOLIO</span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                  </div>
                  <div className="sf-card-grid">
                    {p.categories.map((cat) => (
                      <article key={cat.slug} className="sf-card">
                        <h3>
                          <a className="sf-card-link" href={cat.href}>
                            {cat.name}
                          </a>
                        </h3>
                        <p>{cat.description}</p>
                        <footer>
                          <span className="sf-pill-neutral">
                            {cat.productCount} models verified
                          </span>
                          <span aria-hidden="true">→</span>
                        </footer>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "ProductSpecTableBlock": {
            const p = block.props as unknown as SpecTableProps;
            const captionId = \`\${block.blockId}-caption\`;
            return (
              <section key={block.blockId} className="sf-section">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">VERIFIED DATASHEET</span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                    {p.summary ? <p className="sf-section-subtitle">{p.summary}</p> : null}
                  </div>

                  {p.sku || p.applications.length > 0 ? (
                    <div className="sf-spec-meta-bar">
                      {p.sku ? <span className="sf-pill-neutral">Model: {p.sku}</span> : null}
                      {p.applications.map((app) => (
                        <span key={app} className="sf-pill-neutral">{app}</span>
                      ))}
                    </div>
                  ) : null}

                  <div tabIndex={0} role="region" aria-labelledby={captionId} className="table-wrapper">
                    <table
                      className="sf-data-table"
                      style={
                        {
                          "--label-2": '"Specification Value"',
                          "--label-3": '"Verified Dossier Source"',
                        } as React.CSSProperties
                      }
                    >
                      <caption id={captionId}>{p.caption}</caption>
                      <thead>
                        <tr>
                          <th scope="col">Parameter</th>
                          <th scope="col">Value</th>
                          <th scope="col">Source Anchor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.specs.map((spec) => (
                          <tr key={spec.key}>
                            <th scope="row">{spec.label}</th>
                            <td className="sf-td-mono">
                              {spec.value}
                              {spec.unit ? \` \${spec.unit}\` : ""}
                            </td>
                            <td>
                              <span className="sf-td-source">{spec.verifiedSource}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            );
          }

          case "ComparisonMatrixBlock": {
            const p = block.props as unknown as ComparisonProps;
            if (p.rows.length === 0) return null;
            const captionId = \`\${block.blockId}-caption\`;
            const cssVars: Record<string, string> = { "--label-2": '"SKU"' };
            p.specColumns.forEach((col, i) => {
              cssVars[\`--label-\${i + 3}\`] = \`"\${col.label.replace(/"/g, "")}"\`;
            });

            return (
              <section key={block.blockId} className="sf-section sf-section-alt">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">PARAMETER MATRIX</span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                  </div>
                  <div tabIndex={0} role="region" aria-labelledby={captionId} className="table-wrapper">
                    <table className="sf-data-table" style={cssVars as React.CSSProperties}>
                      <caption id={captionId}>{p.caption}</caption>
                      <thead>
                        <tr>
                          <th scope="col">Model</th>
                          <th scope="col">SKU</th>
                          {p.specColumns.map((col) => (
                            <th key={col.key} scope="col">{col.label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {p.rows.map((row) => (
                          <tr key={row.sku}>
                            <th scope="row">
                              <a href={row.href}>{row.productName}</a>
                            </th>
                            <td className="sf-td-mono">{row.sku}</td>
                            {p.specColumns.map((col) => (
                              <td key={col.key} className="sf-td-mono">
                                {row.values[col.key] ?? "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            );
          }

          case "FactoryProofGalleryBlock": {
            const p = block.props as unknown as FactoryProps;
            return (
              <section key={block.blockId} className="sf-section">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">MANUFACTURING &amp; QUALITY</span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                  </div>

                  <div className="sf-factory-grid">
                    <div className="sf-factory-panel">
                      <div className="sf-factory-entity">
                        <strong>{p.legalName}</strong>
                        {p.foundedYear ? (
                          <span className="sf-pill-neutral">Est. {p.foundedYear}</span>
                        ) : null}
                      </div>
                      {p.methodology ? (
                        <p style={{ margin: 0, color: "var(--sf-muted)", lineHeight: 1.7 }}>
                          {p.methodology}
                        </p>
                      ) : null}
                      {p.certifications.length > 0 ? (
                        <div className="sf-cert-grid">
                          {p.certifications.map((cert) => (
                            <span key={cert} className="sf-cert-pill">
                              <span className="sf-cert-check" aria-hidden="true">✓</span>
                              <span>{cert}</span>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="sf-address-list">
                      {p.addresses.map((addr) => (
                        <div key={addr.label} className="sf-address-card">
                          <div className="sf-address-head">
                            <span>{addr.label}</span>
                            <span className="sf-pill-neutral">{addr.countryCode}</span>
                          </div>
                          <p>{addr.fullAddress}</p>
                        </div>
                      ))}
                      {p.clientRegions && p.clientRegions.length > 0 ? (
                        <div className="sf-address-card">
                          <div className="sf-address-head">
                            <span>Service &amp; Delivery Regions</span>
                          </div>
                          <p>{p.clientRegions.join(" · ")}</p>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          case "BuyerFaqAccordionBlock": {
            const p = block.props as unknown as FaqProps;
            const headingId = \`\${block.blockId}-heading\`;
            return (
              <section
                key={block.blockId}
                className="sf-section sf-section-alt sf-accordion"
                aria-labelledby={headingId}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">TECHNICAL Q&amp;A</span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>
                  <div className="sf-accordion-list">
                    {p.items.map((item) => (
                      <details key={item.id}>
                        <summary>{item.question}</summary>
                        <div className="sf-accordion-answer">
                          <p style={{ margin: 0 }}>{item.answer}</p>
                        </div>
                      </details>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "RfqInquiryFormBlock": {
            const p = block.props as unknown as RfqProps;
            const headingId = \`\${block.blockId}-rfq-heading\`;
            return (
              <section key={block.blockId} className="sf-section sf-section-alt">
                <div className="sf-container">
                  <div className="sf-rfq-layout">
                    <div>
                      <span className="sf-eyebrow">ENGINEERING RFQ</span>
                      <HeadingTag id={headingId} className="sf-section-title">
                        {p.heading}
                      </HeadingTag>
                      <p className="sf-section-subtitle">{p.subheading}</p>

                      <div className="sf-rfq-contact-cards">
                        <div className="sf-rfq-contact-item">
                          <span>Direct Engineering Email</span>
                          <a href={\`mailto:\${p.contactEmail}\`}>{p.contactEmail}</a>
                        </div>
                        <div className="sf-rfq-contact-item">
                          <span>Factory Phone / WhatsApp</span>
                          <a href={\`tel:\${p.contactPhone}\`}>{p.contactPhone}</a>
                        </div>
                      </div>
                    </div>

                    <div className="sf-rfq-form-card">
                      <RfqFormClient
                        headingId={headingId}
                        tenantId={p.tenantId}
                        locale={p.locale}
                        submitEndpoint={p.submitEndpoint}
                      />
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          default:
            return null;
        }
      })}
    </>
  );
}
`;

const BUILD_TARGET_SCRIPT_MJS = `#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mode = process.argv[2] === "static" ? "static" : "standalone";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = resolve(root, "src", "app", "api");
const stashDir = resolve(root, ".build-stash", "api");
let stashed = false;

function restoreApiDir() {
  if (existsSync(stashDir) && !existsSync(apiDir)) {
    mkdirSync(dirname(apiDir), { recursive: true });
    renameSync(stashDir, apiDir);
    rmSync(resolve(root, ".build-stash"), { recursive: true, force: true });
  }
  stashed = false;
}

// 异常中断自愈：若上次进程被强杀遗留了暂存目录，启动时自动归位
restoreApiDir();

process.on("SIGINT", () => {
  restoreApiDir();
  process.exit(130);
});
process.on("SIGTERM", () => {
  restoreApiDir();
  process.exit(143);
});

try {
  if (mode === "static" && existsSync(apiDir)) {
    mkdirSync(dirname(stashDir), { recursive: true });
    renameSync(apiDir, stashDir);
    stashed = true;
  }

  const nextBin = resolve(
    root,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "next.cmd" : "next"
  );
  const cmd = existsSync(nextBin) ? nextBin : "npx";
  const args = existsSync(nextBin)
    ? ["build", "--webpack"]
    : ["next", "build", "--webpack"];

  const res = spawnSync(cmd, args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, BUILD_TARGET: mode },
  });

  if (res.status !== 0) {
    process.exitCode = res.status ?? 1;
  } else if (mode === "standalone") {
    const standaloneRoot = resolve(root, ".next", "standalone");
    const staticSrc = resolve(root, ".next", "static");
    const publicSrc = resolve(root, "public");
    if (existsSync(standaloneRoot)) {
      if (existsSync(staticSrc)) {
        cpSync(staticSrc, resolve(standaloneRoot, ".next", "static"), { recursive: true });
      }
      if (existsSync(publicSrc)) {
        cpSync(publicSrc, resolve(standaloneRoot, "public"), { recursive: true });
      }
    }
  }
} finally {
  if (stashed || existsSync(stashDir)) {
    restoreApiDir();
  }
}
`;

/** 构建双态裁剪（Next.js 16 generateStaticParams + standalone / static export）独立站的全部工程文件清单。 */
export function buildStandaloneSiteFiles(params: {
  site: CompiledTenantSite;
  dossier: EnterpriseDossier;
  robotsTxt: string;
  sitemapXml: string;
}): GeneratedSiteFile[] {
  const { site, dossier, robotsTxt, sitemapXml } = params;
  const defaultBrand =
    site.brandName[site.defaultLocale] ??
    site.brandName.en ??
    dossier.legalName;

  return [
    {
      relativePath: "package.json",
      policy: "template",
      content: JSON.stringify(
        {
          name: `${site.tenantId}-site`,
          version: "1.0.0",
          private: true,
          type: "module",
          description: `${dossier.legalName} — Dual-Mode Standalone Enterprise Website`,
          scripts: {
            dev: "next dev --webpack -p 3010",
            build: "node scripts/build-target.mjs standalone",
            "build:standalone": "node scripts/build-target.mjs standalone",
            "build:static": "node scripts/build-target.mjs static",
            start: "node .next/standalone/server.js",
            typecheck: "tsc --noEmit",
          },
          dependencies: {
            next: "16.3.0",
            react: "19.2.6",
            "react-dom": "19.2.6",
          },
          devDependencies: {
            "@types/node": "22.19.9",
            "@types/react": "19.2.14",
            "@types/react-dom": "19.2.3",
            typescript: "5.7.3",
          },
        },
        null,
        2
      ),
    },
    {
      relativePath: "tsconfig.json",
      policy: "template",
      content: JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            lib: ["dom", "dom.iterable", "esnext"],
            allowJs: false,
            skipLibCheck: true,
            strict: true,
            noEmit: true,
            incremental: true,
            esModuleInterop: true,
            module: "esnext",
            moduleResolution: "bundler",
            resolveJsonModule: true,
            isolatedModules: true,
            jsx: "react-jsx",
            plugins: [{ name: "next" }],
          },
          include: [
            "next-env.d.ts",
            "src/**/*.ts",
            "src/**/*.tsx",
            ".next/types/**/*.ts",
            ".next/dev/types/**/*.ts",
          ],
          exclude: ["node_modules", ".build-stash", "out"],
        },
        null,
        2
      ),
    },
    {
      relativePath: "next.config.ts",
      policy: "template",
      content: [
        'import type { NextConfig } from "next";',
        "",
        'const isStaticExport = process.env.BUILD_TARGET === "static";',
        "",
        "const nextConfig: NextConfig = {",
        '  output: isStaticExport ? "export" : "standalone",',
        "  trailingSlash: isStaticExport,",
        "  images: {",
        "    unoptimized: true,",
        "  },",
        "};",
        "",
        "export default nextConfig;",
        "",
      ].join("\n"),
    },
    {
      relativePath: "scripts/build-target.mjs",
      policy: "template",
      content: BUILD_TARGET_SCRIPT_MJS,
    },
    {
      relativePath: ".npmrc",
      policy: "template",
      content: [
        "node-linker=hoisted",
        "",
      ].join("\n"),
    },
    {
      relativePath: ".gitignore",
      policy: "template",
      content: [
        "node_modules/",
        ".next/",
        "out/",
        ".build-stash/",
        "data/inquiries/",
        ".env",
        ".env.local",
        "*.log",
        "",
      ].join("\n"),
    },
    {
      relativePath: ".dockerignore",
      policy: "template",
      content: [
        "node_modules",
        ".next",
        "out",
        ".build-stash",
        ".git",
        "*.log",
        "",
      ].join("\n"),
    },
    {
      relativePath: ".env.example",
      policy: "template",
      content: [
        `NEXT_PUBLIC_SITE_URL=${site.domain}`,
        "# 静态直出模式 (pnpm build:static) 下可指向 SiteForge 总控或其他外部收件网关",
        "# NEXT_PUBLIC_INQUIRY_ENDPOINT=https://platform.example.com/api/inquiries",
        "# 容器全栈模式 (pnpm build) 下可选开启询盘实时回流总控台 Webhook",
        "# SITEFORGE_WEBHOOK_URL=https://platform.example.com/api/inquiries",
        "",
      ].join("\n"),
    },
    {
      relativePath: "Dockerfile",
      policy: "template",
      content: [
        "FROM node:22-alpine AS builder",
        "WORKDIR /app",
        "COPY package.json ./",
        "RUN corepack enable && pnpm install",
        "COPY . .",
        "RUN pnpm run build:standalone",
        "",
        "FROM node:22-alpine AS runner",
        "WORKDIR /app",
        "ENV NODE_ENV=production",
        "ENV PORT=3010",
        "ENV HOSTNAME=0.0.0.0",
        "COPY --from=builder /app/.next/standalone ./",
        "EXPOSE 3010",
        'CMD ["node", "server.js"]',
        "",
      ].join("\n"),
    },
    {
      relativePath: "docker-compose.yml",
      policy: "template",
      content: [
        "services:",
        `  ${site.tenantId}-web:`,
        "    build: .",
        "    restart: unless-stopped",
        "    ports:",
        '      - "3010:3010"',
        "    environment:",
        "      - NODE_ENV=production",
        "      - PORT=3010",
        `      - NEXT_PUBLIC_SITE_URL=${site.domain}`,
        "    volumes:",
        "      - ./data/inquiries:/app/data/inquiries",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/globals.css",
      policy: "template",
      content: STANDALONE_GLOBALS_CSS,
    },
    {
      relativePath: "src/components/RfqFormClient.tsx",
      policy: "template",
      content: STANDALONE_RFQ_CLIENT_TSX,
    },
    {
      relativePath: "src/components/BlockRenderer.tsx",
      policy: "template",
      content: STANDALONE_BLOCK_RENDERER_TSX,
    },
    {
      relativePath: "src/app/layout.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import type { Metadata } from "next";',
        'import siteData from "../data/site.json";',
        'import "./globals.css";',
        "",
        "export const metadata: Metadata = {",
        `  title: ${JSON.stringify(`${defaultBrand} | ${dossier.legalName}`)},`,
        `  description: ${JSON.stringify(`${defaultBrand} verified technical specifications and engineering RFQ portal.`)},`,
        "};",
        "",
        "export default function RootLayout({",
        "  children,",
        "}: {",
        "  children: React.ReactNode;",
        "}) {",
        "  return (",
        "    <html lang={siteData.defaultLocale}>",
        "      <body>{children}</body>",
        "    </html>",
        "  );",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/page.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import siteData from "../data/site.json";',
        "",
        "/** 渲染兼容静态导出与全栈容器的根路径多语种可抓取入口并自动引导默认语种。 */",
        "export default function RootLocaleEntryPage() {",
        "  const target = `/${siteData.defaultLocale}`;",
        "  const brand =",
        "    (siteData.brandName as Record<string, string>)[siteData.defaultLocale] ??",
        "    siteData.tenantId;",
        "  return (",
        '    <main className="sf-container" style={{ paddingBlock: "4rem" }}>',
        "      <meta httpEquiv=\"refresh\" content={`0; url=${target}`} />",
        '      <h1 className="sf-section-title">{brand}</h1>',
        '      <p className="sf-section-subtitle">',
        "        Select your preferred language edition:",
        "      </p>",
        '      <nav aria-label="Language editions" style={{ display: "flex", gap: "0.75rem", marginTop: "1.5rem" }}>',
        "        {siteData.locales.map((loc) => (",
        "          <a key={loc} className=\"sf-btn sf-btn-secondary\" href={`/${loc}`} hrefLang={loc}>",
        "            {loc.toUpperCase()}",
        "          </a>",
        "        ))}",
        "      </nav>",
        "    </main>",
        "  );",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/[locale]/[[...slug]]/page.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import { notFound } from "next/navigation";',
        'import type { Metadata } from "next";',
        'import siteData from "../../../data/site.json";',
        'import { BlockRenderer, type StandaloneBlock } from "../../../components/BlockRenderer";',
        "",
        "export const dynamicParams = false;",
        "",
        "interface RouteParams {",
        "  locale: string;",
        "  slug?: string[];",
        "}",
        "",
        "const FOOTER_LABELS: Record<string, { nav: string; contact: string; directDesc: string }> = {",
        "  en: {",
        '    nav: "Navigation",',
        '    contact: "Engineering & Contact",',
        '    directDesc: "Verified industrial equipment specifications, technical parameters, and direct factory RFQ support.",',
        "  },",
        "  zh: {",
        '    nav: "站点导航",',
        '    contact: "工程联络与工厂地址",',
        '    directDesc: "提供经核验的工业自动化设备技术参数、选型对比矩阵与工厂直连工程报价服务。",',
        "  },",
        "  vi: {",
        '    nav: "Điều hướng",',
        '    contact: "Liên hệ kỹ thuật & Nhà máy",',
        '    directDesc: "Thông số kỹ thuật thiết bị tự động hóa đã kiểm chứng và hỗ trợ báo giá trực tiếp từ nhà máy.",',
        "  },",
        "};",
        "",
        "/** 在编译期枚举整站全部语种与业务路由，实现 100% 静态预编译与编译期错误阻断。 */",
        "export function generateStaticParams(): RouteParams[] {",
        "  return siteData.pages.map((p) => {",
        '    const segments = p.route.split("/").filter(Boolean);',
        "    const [locale, ...rest] = segments;",
        "    return rest.length > 0 ? { locale, slug: rest } : { locale, slug: [] };",
        "  });",
        "}",
        "",
        "function findCompiledPage(locale: string, slug?: string[]) {",
        '  const route = "/" + [locale, ...(slug ?? [])].join("/");',
        "  return siteData.pages.find((p) => p.route === route);",
        "}",
        "",
        "export async function generateMetadata({",
        "  params,",
        "}: {",
        "  params: Promise<RouteParams>;",
        "}): Promise<Metadata> {",
        "  const { locale, slug } = await params;",
        "  const page = findCompiledPage(locale, slug);",
        "  if (!page) return {};",
        "  return {",
        "    title: page.title,",
        "    description: page.description,",
        "    alternates: {",
        "      canonical: page.canonicalUrl,",
        "      languages: page.alternates,",
        "    },",
        "  };",
        "}",
        "",
        "export default async function StandaloneStorefrontPage({",
        "  params,",
        "}: {",
        "  params: Promise<RouteParams>;",
        "}) {",
        "  const { locale, slug } = await params;",
        "  const page = findCompiledPage(locale, slug);",
        "  if (!page) notFound();",
        "",
        '  const route = "/" + [locale, ...(slug ?? [])].join("/");',
        "  const brandMap = siteData.brandName as Record<string, string>;",
        "  const brand = brandMap[locale] ?? brandMap.en ?? siteData.tenantId;",
        '  const monogram = brand.replace(/[^a-zA-Z0-9\\u4e00-\\u9fa5]/g, "").slice(0, 2).toUpperCase() || "SF";',
        "  const navMap = siteData.navigation as Record<string, Array<{ label: string; href: string }>>;",
        "  const navItems = navMap[locale] ?? [];",
        '  const suffixAfterLocale = slug && slug.length > 0 ? `/${slug.join("/")}` : "";',
        "  const fl = FOOTER_LABELS[locale] ?? FOOTER_LABELS.en;",
        "",
        "  return (",
        "    <div",
        "      lang={locale}",
        '      className="sf-storefront"',
        "      style={",
        "        {",
        '          "--sf-primary": siteData.designTokens.primaryColor,',
        '          "--sf-accent": siteData.designTokens.accentColor,',
        '          "--sf-surface": siteData.designTokens.surfaceColor,',
        "        } as React.CSSProperties",
        "      }",
        "    >",
        "      <script",
        '        type="application/ld+json"',
        "        dangerouslySetInnerHTML={{",
        "          __html: JSON.stringify({",
        '            "@context": "https://schema.org",',
        '            "@graph": page.jsonLdGraph,',
        '          }).replace(/</g, "\\\\u003c"),',
        "        }}",
        "      />",
        "",
        '      <header className="sf-site-header">',
        '        <div className="sf-container sf-header-inner">',
        '          <a href={`/${locale}`} className="sf-brand-link">',
        '            <span className="sf-brand-mark" aria-hidden="true">{monogram}</span>',
        "            <span>{brand}</span>",
        "          </a>",
        "",
        '          <nav aria-label="Primary" className="sf-nav-links">',
        "            {navItems.map((item) => (",
        "              <a",
        "                key={item.href}",
        "                href={item.href}",
        '                className="sf-nav-link"',
        '                aria-current={item.href === route ? "page" : undefined}',
        "              >",
        "                {item.label}",
        "              </a>",
        "            ))}",
        "          </nav>",
        "",
        '          <nav aria-label="Language switcher" className="sf-lang-switch">',
        "            {siteData.locales.map((loc) => (",
        "              <a",
        "                key={loc}",
        "                href={`/${loc}${suffixAfterLocale}`}",
        "                hrefLang={loc}",
        '                className="sf-lang-pill"',
        '                aria-current={loc === locale ? "true" : undefined}',
        "              >",
        "                {loc}",
        "              </a>",
        "            ))}",
        "          </nav>",
        "        </div>",
        "      </header>",
        "",
        "      <main>",
        "        <BlockRenderer blocks={page.blocks as unknown as StandaloneBlock[]} />",
        "      </main>",
        "",
        '      <footer className="sf-site-footer">',
        '        <div className="sf-container">',
        '          <div className="sf-footer-grid">',
        "            <div>",
        '              <p className="sf-footer-brand">{brand}</p>',
        '              <p className="sf-footer-addr">{fl.directDesc}</p>',
        "            </div>",
        "            <div>",
        '              <p className="sf-footer-heading">{fl.nav}</p>',
        '              <ul className="sf-footer-links">',
        "                {navItems.map((item) => (",
        "                  <li key={item.href}>",
        "                    <a href={item.href}>{item.label}</a>",
        "                  </li>",
        "                ))}",
        "              </ul>",
        "            </div>",
        "            <div>",
        '              <p className="sf-footer-heading">{fl.contact}</p>',
        '              <p className="sf-footer-meta">',
        "                Email: {siteData.contact.email} · Tel: {siteData.contact.phone}",
        "              </p>",
        "              {siteData.contact.addresses.map((a) => (",
        '                <p key={a.label} className="sf-footer-addr">',
        "                  {a.label}: {(a.fullAddress as Record<string, string>)[locale] ?? a.fullAddress.en}",
        "                </p>",
        "              ))}",
        "            </div>",
        "          </div>",
        '          <div className="sf-footer-bottom">',
        "            <span>© {new Date().getFullYear()} {brand}. All technical parameters verified.</span>",
        "            <span>{siteData.domain}</span>",
        "          </div>",
        "        </div>",
        "      </footer>",
        "    </div>",
        "  );",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/api/healthz/route.ts",
      policy: "template",
      content: [
        'import { NextResponse } from "next/server";',
        'import siteData from "../../../data/site.json";',
        "",
        "export async function GET() {",
        "  return NextResponse.json({",
        '    status: "ok",',
        "    tenantId: siteData.tenantId,",
        "    pagesCount: siteData.pages.length,",
        "    timestamp: new Date().toISOString(),",
        "  });",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/api/inquiries/route.ts",
      policy: "template",
      content: [
        'import { NextResponse, type NextRequest } from "next/server";',
        'import { appendFileSync, mkdirSync } from "node:fs";',
        'import { join, resolve } from "node:path";',
        'import siteData from "../../../data/site.json";',
        "",
        "/** 独立站自带防垃圾蜜罐询盘接收接口，支持本地持久化与可选总控台 Webhook 回流。 */",
        "export async function POST(req: NextRequest) {",
        "  const body = (await req.json()) as Record<string, string>;",
        "",
        '  if (body.company_website_fax && body.company_website_fax.trim() !== "") {',
        "    return NextResponse.json({ ok: true, filtered: true });",
        "  }",
        "",
        '  const fullName = (body.fullName || "").trim();',
        '  const email = (body.email || "").trim();',
        '  const requirements = (body.requirements || "").trim();',
        "",
        '  if (!fullName || !email.includes("@") || requirements.length < 5) {',
        "    return NextResponse.json(",
        '      { ok: false, error: "Invalid inquiry fields." },',
        "      { status: 400 }",
        "    );",
        "  }",
        "",
        '  const outDir = resolve(process.cwd(), "data", "inquiries");',
        "  mkdirSync(outDir, { recursive: true });",
        "  const record = {",
        "    receivedAt: new Date().toISOString(),",
        "    tenantId: siteData.tenantId,",
        '    locale: body.locale || siteData.defaultLocale || "en",',
        "    fullName,",
        "    email,",
        '    phone: body.phone || "",',
        "    requirements,",
        "  };",
        "  appendFileSync(",
        "    join(outDir, `${siteData.tenantId}.jsonl`),",
        '    JSON.stringify(record) + "\\n",',
        '    "utf-8"',
        "  );",
        "",
        "  const webhook = process.env.SITEFORGE_WEBHOOK_URL?.trim();",
        "  if (webhook) {",
        "    void fetch(webhook, {",
        '      method: "POST",',
        '      headers: { "Content-Type": "application/json" },',
        "      body: JSON.stringify(record),",
        "    }).catch(() => undefined);",
        "  }",
        "",
        "  return NextResponse.json({ ok: true });",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "README.md",
      policy: "template",
      content: [
        `# ${dossier.legalName} — 企业独立站工程`,
        "",
        "本目录为**零母仓私有包依赖**的自包含 Next.js 16 双态裁剪企业独立站，可直接拷贝至任意服务器、容器平台或静态托管服务独立运行。",
        "",
        `- **站点标识**: \`${site.tenantId}\``,
        `- **绑定域名**: \`${site.domain}\``,
        `- **开通语种**: \`${site.locales.join(", ")}\`（默认 \`${site.defaultLocale}\`）`,
        `- **预编译路由数**: ${site.pages.length}`,
        "",
        "## 运行与部署方式（双态裁剪内核）",
        "",
        "### 模式 A：全栈独立服务 / Docker 容器（自带 `/api/inquiries` 询盘后端）",
        "```bash",
        "pnpm install",
        "pnpm build:standalone",
        "pnpm start",
        "# 或一键启动 Docker 容器：",
        "docker compose up -d --build",
        "```",
        "",
        "### 模式 B：纯静态预渲染 HTML 导出（可放入任意 Nginx / 宝塔 / OSS / CDN / Cloudflare Pages）",
        "```bash",
        "pnpm install",
        "pnpm build:static",
        "# 产出的 out/ 目录即为纯静态整站 HTML、CSS、robots.txt 与双向 Hreflang sitemap.xml",
        "```",
        "",
      ].join("\n"),
    },
    {
      relativePath: "public/robots.txt",
      policy: "data-always",
      content: robotsTxt,
    },
    {
      relativePath: "public/sitemap.xml",
      policy: "data-always",
      content: sitemapXml,
    },
    {
      relativePath: "src/data/site.json",
      policy: "data-always",
      content: JSON.stringify(site, null, 2),
    },
  ];
}
