# DESIGN.md — Medical Devices & Cleanroom Systems (`medical-cleanroom`)

> Offline Verified B2B Design Preset · Schema v1 · Zero Reference Brand Copy
> Target Vertical: Clinical medical devices, IVD diagnostics, sterile consumables, HEPA/ULPA cleanroom filtration, biosafety cabinets, and pharmaceutical GMP equipment.

## 1. Visual Thesis & Architectural Identity
- **Aesthetic Posture**: Sterile clinical authority — calm high-white breathing space, deep clinical teal structural anchors, reassuring medical jade CTAs, and transparent regulatory/certification hierarchy.
- **Surface Mood**: `clean-white` (luminous `#FFFFFF` clinical surfaces alternating with whisper-light ice-cyan `#F4FAFB` and `#E8F4F6` bands).
- **Information Density**: `airy` to `balanced` — hospital procurement officers, QA auditors, and GMP engineers scan ISO 13485, CE MDR, FDA 510(k), cleanroom ISO Class, and sterilization compatibility without visual noise.
- **Header & Footer Shell**: `utility-industrial` clinical bar (34px `#093A40` compliance & clinical desk strip + 72px pure white main bar with `#0F766E` 8px consultation button); `enterprise-4col` clinical `#083238` footer with regulatory document shortcuts.

## 2. Semantic Color System (OKLCH + WCAG AA Verified)
| Role | Token | Hex | OKLCH | WCAG Contrast | Usage |
| --- | --- | --- | --- | --- | --- |
| Clinical Deep Teal | `--sf-primary` | `#0C4A52` | `oklch(0.3762 0.0599 208.2)` | 9.92:1 vs `#FFFFFF` | Compliance strip, case study rail, dark footer anchor |
| Medical Jade Accent | `--sf-accent` | `#0F766E` | `oklch(0.5109 0.0861 186.4)` | 5.47:1 vs `#FFFFFF` / 5.19:1 vs canvas | Primary clinical consultation & sample CTA |
| Diagnostic Cyan | `--sf-support` | `#0E7490` | `oklch(0.5198 0.0936 223.1)` | 5.36:1 vs `#FFFFFF` / 5.08:1 vs canvas | Category counts, sterile validation steps (`01`–`04`) |
| Sterile White | `--sf-surface` | `#FFFFFF` | `oklch(1.0000 0.0000 0.0)` | Base surface | Device cards, IFU download panels, clinical spec tables |
| Ice-Cyan Canvas | `--sf-canvas` | `#F4FAFB` | `oklch(0.9809 0.0065 208.8)` | Alternating band | Clinical department scenarios, compliance FAQ band |
| Cleanroom Tint | `--sf-canvas-alt` | `#E8F4F6` | `oklch(0.9588 0.0130 208.8)` | Soft step | Cleanroom manufacturing workflow, sticky procurement rail |
| Clinical Ink | `--sf-ink` | `#0F292E` | `oklch(0.2630 0.0330 211.9)` | 15.25:1 vs surface / 14.46:1 vs canvas | Primary headings, body copy, performance specs |
| Muted Ink | `--sf-ink-muted` | `#415F65` | `oklch(0.4644 0.0365 211.4)` | 6.89:1 vs surface / 6.53:1 vs canvas | Regulatory references, clinical captions, metadata |
| Sterile Hairline | `--sf-border` | `#CFE4E7` | `oklch(0.9042 0.0227 207.1)` | Structural divider | Soft 1px borders, compliance matrix lines |

## 3. Typography & Clinical Clarity Scale
- **Heading Font**: `Plus Jakarta Sans` (fallback: system sans) — calm, approachable humanist precision, tracking `-0.025em`.
- **Body Font**: `Source Sans 3` (fallback: `Inter`, system sans) — exceptional legibility for clinical specifications, sterilization protocols, and regulatory tables.
- **Mono Font**: `IBM Plex Mono` (fallback: monospace) — `tabular-nums` on ISO Class ratings, filtration efficiency (`99.995%`), particle sizes (`0.3 μm`), and certificate numbers.
- **Type Scale**:
  - `H1`: `46px` / line-height `1.16` (`53px`), weight `600`, max 2 lines.
  - `H2`: `30px` / line-height `1.24` (`37px`), weight `600`, tracking `-0.02em`.
  - `Body`: `16px` / line-height `1.68` (`27px`), weight `400` — generous vertical line spacing for fatigue-free regulatory review.
  - `Eyebrow`: `12px` uppercase, tracking `+0.09em`, clinical teal `#0C4A52`.

## 4. Hero Split Geometry & Surface Mechanics
- **Primary Hero Geometry**: `50/50` luminous clinical split (`split`, `industrial-spec`, or `inline-rfq` variant) — left 50% presents regulatory eyebrow, calm H1, concise clinical benefit, and single `#0F766E` CTA; right 50% shows bright cleanroom/device photography with zero heavy dark vignette.
- **Hero Height Target**: `540px–600px` desktop height, paired immediately with a high-white 4-column hairline compliance metrics strip (verified ISO/CE/FDA certs, cleanroom area, clinical deployment count).
- **Border Radius**: `soft` (`10px` device cards, `8px` CTA buttons, `10px` IFU/CoA PDF cards) — approachable clinical geometry without toy-like pill excess.
- **Card Treatment**: `bordered` (`1px solid #CFE4E7` on `#FFFFFF` with `#F7FCFC` sterile media stage, optional gentle elevation on interactive RFQ cards).
- **Media Aspect Ratio**: `4:3` standardized medical equipment frames; bright neutral backgrounds without harsh shadows.

## 5. B2B Conversion & Section Architecture
1. **Clean Clinical Hero (`HeroMetricsBlock`)**: `50/50` luminous split or frosted compliance overlay + 4-column hairline certification & capacity rail.
2. **Department & Cleanroom Catalog (`CategoryMatrixBlock` + `ProductShowcaseGridBlock`)**: Filterable by clinical department, ISO Cleanroom Class, or filtration/sterilization standard; 3-column 10px cards with 2 verified compliance/performance anchors.
3. **Quality Management & Regulatory Proof (`FactoryProofGalleryBlock` + `ComparisonMatrixBlock`)**: Real cleanroom assembly/QC lab photography paired with verified ISO 13485 / GMP / CE certification evidence and technical parameter matrix.
4. **Validated Hospital & Pharma Deployments (`CaseStudiesBlock`)**: Master-detail `60/40` clinical case dossier (`#0C4A52` deep teal selector rail) documenting measurable particulate/sterility outcomes.
5. **Sterile Manufacturing & Validation Protocol (`ProcessTimelineBlock`)**: `1.1fr : 1fr` cleanroom workflow split + unboxed numbered validation steps (`01` IQ/OQ/PQ -> `04` Lot Traceability).
6. **IFU, Certificates & Procurement FAQ (`ResourceDownloadsBlock` + `BuyerFaqAccordionBlock`)**: Direct PDF downloads for Instructions for Use (IFU), Certificates of Analysis (CoA), and ISO audit summaries + regulatory FAQ accordion.
7. **Clinical & GMP Procurement Inquiry (`RfqInquiryFormBlock`)**: `#0C4A52` dual-column inquiry section accepting specification/registration attachments and direct QA/procurement desk routing.

## 6. Anti-Slop & Compliance Rules
- **Forbid Alarmist Red/Orange CTAs & Heavy Dark Themes**: Never use warning-red primary buttons or gloomy charcoal/black full-page backgrounds that conflict with sterile medical trust.
- **Strict Regulatory Non-Hallucination**: Never claim FDA clearance, CE MDR class, ISO 13485 certification, or clinical efficacy unless explicitly present with verified provenance in the tenant dossier.
- **Clean Scannable Whitespace**: Preserve generous section padding (`72px–96px` desktop) and avoid crowded badge walls.
- **Zero Reference Copy**: Only computed palette, typography scale, border radii, and layout geometry are extracted; zero third-party copy enters outputs.
- **WCAG AA Compliance**: Maintain `>= 5.0:1` contrast across clinical teal/jade interactive elements and `>= 14:1` on primary clinical copy.
