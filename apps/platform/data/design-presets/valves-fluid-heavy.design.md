# DESIGN.md — Heavy Valves, Pumps & Fluid Control (`valves-fluid-heavy`)

> Offline Verified B2B Design Preset · Schema v1 · Zero Reference Brand Copy
> Target Vertical: Forged/cast steel industrial valves, high-pressure pumps, actuators, flanges, hydraulic manifolds, and oil/gas/chemical process fluid equipment.

## 1. Visual Thesis & Architectural Identity
- **Aesthetic Posture**: Heavy-duty forged engineering flagship — deep maritime navy steel chassis paired with a single high-contrast iron-oxide crimson CTA accent and strictly squared architectural surfaces.
- **Surface Mood**: `industrial-grid` (crisp pure white product stages alternating with cold machined-steel light gray bands and deep navy anchor sections).
- **Information Density**: `compact` — EPC buyers and process engineers immediately inspect pressure class (`PN`/`Class`), nominal diameter (`DN`/`NPS`), body metallurgy, and API/ASME compliance.
- **Header & Footer Shell**: `utility-industrial` dual-bar header (38px deep navy `#0D2533` direct contact bar + 78px white main bar with grouped valve series navigation and square `#C13922` RFQ CTA); `cta-banded` dark navy conversion section flowing seamlessly into a 3-column `#0C2330` footer.

## 2. Semantic Color System (OKLCH + WCAG AA Verified)
| Role | Token | Hex | OKLCH | WCAG Contrast | Usage |
| --- | --- | --- | --- | --- | --- |
| Deep Navy Chassis | `--sf-primary` | `#102C3C` | `oklch(0.2798 0.0448 236.5)` | 14.51:1 vs `#FFFFFF` | Dark header bar, master-detail sidebar, conversion band |
| Forged Crimson Accent | `--sf-accent` | `#C13922` | `oklch(0.5442 0.1765 32.1)` | 5.42:1 vs `#FFFFFF` / 4.90:1 vs canvas | Sole high-contrast RFQ CTA, active indicator rule |
| Steel Teal Support | `--sf-support` | `#17668B` | `oklch(0.4827 0.0932 234.6)` | 6.34:1 vs `#FFFFFF` / 5.74:1 vs canvas | Category count pills, numbered steps (`01`/`02`/`03`) |
| Primary Surface | `--sf-surface` | `#FFFFFF` | `oklch(1.0000 0.0000 0.0)` | Base surface | Valve catalog cards, engineering spec tables |
| Primary Canvas | `--sf-canvas` | `#F1F4F5` | `oklch(0.9652 0.0035 219.5)` | Alternating band | Operating-condition banners, technical downloads |
| Alternate Canvas | `--sf-canvas-alt` | `#E7EEF1` | `oklch(0.9447 0.0085 225.1)` | Subtle section step | OEM forging workflow band, sticky RFQ rail |
| Body Ink | `--sf-ink` | `#102C3C` | `oklch(0.2798 0.0448 236.5)` | 14.51:1 vs surface / 13.12:1 vs canvas | Headlines, body text, dimensional specs |
| Muted Ink | `--sf-ink-muted` | `#475569` | `oklch(0.4455 0.0374 257.3)` | 7.58:1 vs surface / 6.86:1 vs canvas | Standard designations, secondary annotations |
| Hairline Border | `--sf-border` | `#D1DBE0` | `oklch(0.8853 0.0128 228.9)` | Structural divider | 1px square card frames, vertical metrics separators |

## 3. Typography & Engineering Scale
- **Heading Font**: `IBM Plex Sans` (fallback: system sans) — industrial authority, compact tracking `-0.035em`.
- **Body Font**: `Inter` (fallback: system sans) — clean technical readability across material grades (`WCB`, `CF8M`, `F316`).
- **Mono Font**: `JetBrains Mono` (fallback: monospace) — `tabular-nums` on pressure classes, torque ratings, DN/NPS sizes, and API/ASME standards.
- **Type Scale**:
  - `H1`: `48px` / line-height `1.10` (`53px`), weight `700`, strictly 2 lines max.
  - `H2`: `32px` / line-height `1.20` (`38px`), weight `700`, tracking `-0.025em`.
  - `Body`: `16px` / line-height `1.62` (`26px`), weight `400`; tabular spec tables `14px` / `1.45`.
  - `Eyebrow`: `12px` uppercase, tracking `+0.12em`, vertical accent rule prefix.

## 4. Hero Split Geometry & Surface Mechanics
- **Primary Hero Geometry**: `42/58` directional dark-scrim banner (`banner` or `industrial-spec` variant) — left 42% holds high-contrast text over a directional navy gradient (`rgba(8,27,39,0.92)` to `rgba(8,27,39,0.12)`); right 58% leaves forged valves, machining centers, or hydrostatic test rigs unobstructed and bright.
- **Hero Height Target**: `580px–660px` desktop height, anchored immediately below by a flush, unboxed 4-column hairline-divided quantitative factory metrics rail.
- **Border Radius**: `sharp` (`0px` on product cards and process panels, `2px` on primary CTA buttons, `8px` solely on downloadable PDF/CAD resource cards).
- **Card Treatment**: `bordered` (`1px solid #D1DBE0`, flat elevation, `#F7F9FA` internal media stage).
- **Media Aspect Ratio**: `4:3` hardware showcase cards; `16:9` horizontal industrial process & plant photography.

## 5. B2B Conversion & Section Architecture
1. **Hero + Unboxed Metrics Rail (`HeroMetricsBlock`)**: 4 elements only (eyebrow, 2-line H1, concise capability subtitle, single primary quote CTA) + flush 4-column vertical-rule factory KPI rail.
2. **Product Selection Hub (`CategoryMatrixBlock` + `ProductShowcaseGridBlock`)**: Inline model search + steel-teal series count pills + 3-column square-corner catalog cards displaying max 2 critical specs (`Pressure Class`, `Size Range`).
3. **Industrial Operating Conditions (`CaseStudiesBlock`)**: 3-column full-bleed condition banners (petrochemical, cryogenic, high-temperature steam, desalination) + master-detail project dossier (`60/40` split with `#102C3C` dark index rail).
4. **Forging, Machining & Hydrostatic Testing (`ProcessTimelineBlock` + `FactoryProofGalleryBlock`)**: Asymmetric `1.1fr : 1fr` foundry/CNC workshop split + unboxed top-rule numbered steps (`01`–`05`) + API/ISO/PED/CE certification proof.
5. **Engineering Comparison & Datasheets (`ComparisonMatrixBlock` + `ResourceDownloadsBlock`)**: Side-by-side valve series comparison table + direct PDF catalog / STEP drawing downloads.
6. **Buyer Technical FAQ & Dual-Column RFQ (`BuyerFaqAccordionBlock` + `RfqInquiryFormBlock`)**: `1fr : 2fr` FAQ accordion + deep-navy `2fr : 1fr` conversion band with CAD/BOM upload and direct engineering desk contacts.

## 6. Anti-Slop & Compliance Rules
- **Forbid All-Blue SaaS Homogenization**: Never stack bright electric blue (`#2563EB` / `#3B82F6`) buttons onto navy backgrounds; keep `#C13922` as the single warm action focal point.
- **No Unboxed-vs-Boxed Confusion**: Keep KPI rails and numbered manufacturing steps unboxed with crisp hairline dividers — never wrap every statistic in rounded white pills.
- **Never Leak Internal Fact Paths**: Render verified specification values cleanly while omitting internal `verifiedSource` file paths from user-facing tables.
- **Zero Reference Copy**: Strip all third-party marketing copy; generate solely from verified tenant dossier facts and calibrated visual tokens.
- **Strict WCAG AA Floor**: Preserve `>= 4.5:1` contrast across buttons, dark-scrim overlays, and data labels.
