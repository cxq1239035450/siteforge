# DESIGN.md — Industrial Sensors & Automation (`industrial-sensors`)

> Offline Verified B2B Design Preset · Schema v1 · Zero Reference Brand Copy
> Target Vertical: Industrial sensors, photoelectric/inductive switches, PLC I/O modules, industrial encoders, machine-vision controllers, and factory automation hardware.

## 1. Visual Thesis & Architectural Identity
- **Aesthetic Posture**: High-clarity engineering instrumentation bench — crisp hairline grid lines, sharp corners, high-contrast tabular technical data, and rapid part-number/parameter lookup above the fold.
- **Surface Mood**: `industrial-grid` (`clean-white` primary surfaces alternating with cool anodized aluminum canvas bands).
- **Information Density**: `compact` to `balanced` — engineers evaluate sensing distance, repeatability, IP protection, and output interface within 5 seconds.
- **Header & Footer Shell**: `utility-industrial` dual-bar header (36px direct engineering desk bar + 72px crisp white navigation bar with series dropdown and direct quote CTA); `enterprise-4col` technical footer with datasheet and distributor anchors.

## 2. Semantic Color System (OKLCH + WCAG AA Verified)
| Role | Token | Hex | OKLCH | WCAG Contrast | Usage |
| --- | --- | --- | --- | --- | --- |
| Primary Chassis | `--sf-primary` | `#111827` | `oklch(0.2101 0.0318 264.7)` | 17.74:1 vs `#FFFFFF` | Top utility bar, spec table headers, dark footer |
| Signal Accent | `--sf-accent` | `#B91C1C` | `oklch(0.5054 0.1905 27.5)` | 6.47:1 vs `#FFFFFF` / 5.97:1 vs canvas | Primary RFQ & sample CTA, active tab underline |
| Telemetry Support | `--sf-support` | `#0369A1` | `oklch(0.5000 0.1193 242.7)` | 5.93:1 vs `#FFFFFF` / 5.48:1 vs canvas | Series count badges, step indices (`01`/`02`/`03`), spec chips |
| Primary Surface | `--sf-surface` | `#FFFFFF` | `oklch(1.0000 0.0000 0.0)` | Base surface | Product cards, spec comparison matrices, RFQ cards |
| Primary Canvas | `--sf-canvas` | `#F4F6F8` | `oklch(0.9722 0.0034 247.9)` | Alternating band | Application scenarios, FAQ & documentation bands |
| Alternate Canvas | `--sf-canvas-alt` | `#EAEFF3` | `oklch(0.9495 0.0076 241.7)` | Subtle contrast | Sticky engineering consultation sidebar, media stage |
| Body Ink | `--sf-ink` | `#0F172A` | `oklch(0.2077 0.0398 265.8)` | 17.85:1 vs surface / 16.48:1 vs canvas | Headlines, primary body copy, spec values |
| Muted Ink | `--sf-ink-muted` | `#475569` | `oklch(0.4455 0.0374 257.3)` | 7.58:1 vs surface / 6.99:1 vs canvas | Secondary labels, captions, unit descriptors |
| Hairline Border | `--sf-border` | `#CBD5E1` | `oklch(0.8690 0.0198 252.9)` | Structural divider | 1px card edges, parametric filter dividers, table rules |

## 3. Typography & Tabular Hierarchy
- **Heading Font**: `Space Grotesk` (fallback: `IBM Plex Sans`, system sans) — geometric precision, tight tracking `-0.03em`.
- **Body Font**: `Inter` (fallback: system sans) — neutral screen legibility across dense specification rows.
- **Mono Font**: `JetBrains Mono` (fallback: `IBM Plex Mono`, monospace) — mandatory `font-variant-numeric: tabular-nums` on SKU codes, sensing ranges (`mm`), response time (`μs`), and IP67/IP69K ratings.
- **Type Scale**:
  - `H1`: `48px` / line-height `1.12` (`54px`), weight `700`, max 2 lines.
  - `H2`: `32px` / line-height `1.22` (`39px`), weight `600`, tracking `-0.02em`.
  - `Body`: `16px` / line-height `1.6` (`25.6px`), weight `400`; spec table cells `14px` / `1.45`.
  - `Eyebrow`: `12px` uppercase, tracking `+0.10em`, mono weight `600`.

## 4. Hero Split Geometry & Surface Mechanics
- **Primary Hero Geometry**: `52/48` asymmetric split (`industrial-spec` or `catalog-search` variant) — left 52% carries eyebrow, 2-line H1, concise sensing/automation positioning, and primary CTA or part-number search bar; right 48% showcases crisp product hardware photography on `#EAEFF3` clean studio stage with 2–3 verified metric callouts.
- **Hero Height Target**: `560px–640px` desktop viewport coverage (`~68%` of 900px fold) so the metrics rail or category selector is visible above the fold.
- **Border Radius**: `sharp` (`2px` cards, `2px` buttons, `4px` search inputs and downloadable PDF cards).
- **Card Treatment**: `bordered` (`1px solid #CBD5E1`, zero blurry drop-shadows, subtle top-border accent highlight on hover).
- **Media Aspect Ratio**: `4:3` standardized hardware framing (`object-contain` for studio cutouts, `object-cover` for factory line installations).

## 5. B2B Conversion & Section Architecture
1. **Hero (`HeroMetricsBlock`)**: Engineering value proposition + rapid SKU/parameter entry or direct sample-evaluation CTA + flush 4-column tabular trust bar.
2. **Parametric Series Selector (`CategoryMatrixBlock` / `ComparisonMatrixBlock`)**: Filterable by sensing principle, housing size, output signal (`NPN`/`PNP`/`IO-Link`), and IP rating.
3. **Featured Hardware Grid (`ProductShowcaseGridBlock`)**: 3–4 columns, crisp 2-line spec preview per SKU, direct Datasheet & RFQ shortcuts.
4. **Operating Environment & Line Integration (`CaseStudiesBlock`)**: Real automation line deployments (packaging, lithium battery, automotive assembly) paired with verifiable throughput/accuracy metrics.
5. **Calibration, Burn-In & OEM Workflow (`ProcessTimelineBlock` + `FactoryProofGalleryBlock`)**: Numbered hairline steps (`01`–`04`) + EMC/environmental testing lab evidence and ISO/CE/UL certifications.
6. **Engineering Downloads & Technical FAQ (`ResourceDownloadsBlock` + `BuyerFaqAccordionBlock`)**: CAD/STEP/Datasheet direct links + wiring/compatibility/lead-time FAQ accordion.
7. **Direct Engineering RFQ (`RfqInquiryFormBlock`)**: Split-column inquiry bar supporting BOM / CAD attachment upload and honeypot spam protection.

## 6. Anti-Slop & Compliance Rules
- **No Generic SaaS Aesthetics**: Strictly forbid purple/cyan gradients, floating glassmorphism pills, abstract 3D blobs, or 24px rounded consumer cards.
- **No Card-Wall Monotony**: Alternate full-width comparison tables, numbered hairline process rails, asymmetric split labs, and bordered product matrices across consecutive bands.
- **Strict Fact Grounding**: Every sensing distance, repeatability figure, response time, and certification code must trace to verified tenant dossier specs — never invent placeholder numbers.
- **Zero Reference Copy**: Only visual geometry, contrast-calibrated tokens, and structural section rhythm are derived; never retain third-party slogans or brand text.
- **Accessibility Floor**: Maintain `>= 4.5:1` contrast for all buttons/badges/links and `>= 7.0:1` for primary body text; honor `prefers-reduced-motion` on every transition.
