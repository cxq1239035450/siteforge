# DESIGN.md — New Energy, BESS & Grid Power Systems (`new-energy-power`)

> Offline Verified B2B Design Preset · Schema v1 · Zero Reference Brand Copy
> Target Vertical: Battery energy storage systems (BESS), commercial/utility inverters, PV modules, EV fast-charging infrastructure, hydrogen electrolyzers, and smart grid switchgear.

## 1. Visual Thesis & Architectural Identity
- **Aesthetic Posture**: Modern clean-energy engineering platform — deep forest pine structural foundations, crisp ecological mint-tinted white canvas, high-visibility solar amber conversion actions, and disciplined tabular power telemetry.
- **Surface Mood**: `clean-white` modular engineering surfaces alternating with fresh ecological mist canvas bands (`#F2F8F5` / `#E7F2EC`) and deep forest pine authority sections.
- **Information Density**: `balanced` — EPC contractors, utility developers, and C&I energy managers immediately compare rated power (`kW`/`MW`), storage capacity (`kWh`/`MWh`), round-trip efficiency (`%`), cycle life, and UL/IEC grid compliance.
- **Header & Footer Shell**: `split-enterprise` dual-bar header (34px deep forest `#042A1F` engineering contact strip + 74px white navigation bar with system-series menu and `#B45309` solar amber CTA); `cta-banded` `#063729` sizing band joining a 3-column `#04241B` footer.

## 2. Semantic Color System (OKLCH + WCAG AA Verified)
| Role | Token | Hex | OKLCH | WCAG Contrast | Usage |
| --- | --- | --- | --- | --- | --- |
| Deep Forest Pine | `--sf-primary` | `#063729` | `oklch(0.3013 0.0563 168.7)` | 13.24:1 vs `#FFFFFF` | Top bar, project dossier rail, conversion band, footer |
| Solar Amber Accent | `--sf-accent` | `#B45309` | `oklch(0.5553 0.1455 49.0)` | 5.02:1 vs `#FFFFFF` / 4.67:1 vs canvas | Primary project sizing & EPC quote CTA |
| Clean Emerald Support | `--sf-support` | `#0F766E` | `oklch(0.5109 0.0861 186.4)` | 5.47:1 vs `#FFFFFF` / 5.09:1 vs canvas | System count badges, delivery stages (`01`–`04`) |
| Clean Surface | `--sf-surface` | `#FFFFFF` | `oklch(1.0000 0.0000 0.0)` | Base surface | BESS/inverter product cards, electrical spec tables |
| Eco-Mist Canvas | `--sf-canvas` | `#F2F8F5` | `oklch(0.9738 0.0075 164.9)` | Alternating band | Grid deployment scenarios, certification & FAQ bands |
| Sage Tint Canvas | `--sf-canvas-alt` | `#E7F2EC` | `oklch(0.9512 0.0141 162.5)` | Subtle section step | Turnkey commissioning band, sticky sizing sidebar |
| Forest Ink | `--sf-ink` | `#0A241C` | `oklch(0.2371 0.0357 170.2)` | 16.38:1 vs surface / 15.23:1 vs canvas | Headings, body copy, electrical specifications |
| Muted Forest Ink | `--sf-ink-muted` | `#3D5A50` | `oklch(0.4413 0.0383 171.0)` | 7.56:1 vs surface / 7.03:1 vs canvas | Grid standards, thermal ratings, secondary notes |
| Sage Hairline | `--sf-border` | `#CCE0D6` | `oklch(0.8890 0.0253 164.4)` | Structural divider | 1px modular card borders, comparison matrix dividers |

## 3. Typography & Telemetry Scale
- **Heading Font**: `Plus Jakarta Sans` (fallback: `Space Grotesk`, system sans) — modern clean-tech authority, tracking `-0.03em`.
- **Body Font**: `Inter` (fallback: system sans) — crisp legibility across multi-column electrical and BMS specifications.
- **Mono Font**: `JetBrains Mono` (fallback: monospace) — mandatory `tabular-nums` for `MW`, `MWh`, `VDC`, `kA`, cycle counts, and UL 9540A / IEC 62619 certifications.
- **Type Scale**:
  - `H1`: `48px` / line-height `1.12` (`54px`), weight `700`, max 2 lines.
  - `H2`: `32px` / line-height `1.22` (`39px`), weight `600`, tracking `-0.025em`.
  - `Body`: `16px` / line-height `1.64` (`26.2px`), weight `400`; electrical datasheet tables `14px` / `1.48`.
  - `Eyebrow`: `12px` uppercase, tracking `+0.10em`, emerald `#0F766E`.

## 4. Hero Split Geometry & Surface Mechanics
- **Primary Hero Geometry**: `45/55` modular energy split or clean directional-gradient hero (`split`, `bento-showcase`, or `inline-rfq` variant) — left 45% communicates grid-ready value proposition and `#B45309` solar amber quote CTA; right 55% showcases real BESS containers, C&I cabinets, or PV/charging installations clearly.
- **Hero Height Target**: `560px–640px` desktop height, paired seamlessly with an unboxed 4-column tabular energy KPI strip (deployed GWh/MWh, efficiency, safety standards, service countries).
- **Border Radius**: `soft` (`8px`–`10px` modular equipment cards, `8px` CTA buttons, `10px` grid-certificate PDF cards).
- **Card Treatment**: `bordered` (`1px solid #CCE0D6` on `#FFFFFF` with `#F5FAF7` equipment stage, optional subtle elevation on bento system modules).
- **Media Aspect Ratio**: `4:3` modular cabinet/inverter cards; `16:9` utility-scale substation and C&I microgrid site installations.

## 5. B2B Conversion & Section Architecture
1. **Clean Energy Hero + Telemetry Rail (`HeroMetricsBlock`)**: `45/55` layout + flush 4-column hairline power/capacity KPI bar.
2. **Modular Power & Storage Catalog (`CategoryMatrixBlock` + `ProductShowcaseGridBlock`)**: Filterable by power tier (Residential / C&I / Utility), voltage class, cooling architecture (Liquid / Air), and grid certification; 3-column 8px cards with 2 critical electrical specs.
3. **Electrical Comparison Matrix (`ComparisonMatrixBlock`)**: Side-by-side kW/kWh, C-rate, IP/NEMA protection, and operating temperature comparison for EPC engineers.
4. **Grid-Connected Project Dossier (`CaseStudiesBlock`)**: Master-detail `60/40` commissioned project archive (`#063729` deep forest selector rail `01 / N`) showing verified site capacity and grid-service role.
5. **Gigafactory, Thermal Safety & Turnkey Commissioning (`ProcessTimelineBlock` + `FactoryProofGalleryBlock`)**: Asymmetric `1.1fr : 1fr` manufacturing & safety testing lab split + unboxed top-rule numbered phases (`01` Sizing -> `04` Grid Commissioning) + UL/IEC/UN38.3 certification proof.
6. **Grid Certificates, Datasheets & EPC FAQ (`ResourceDownloadsBlock` + `BuyerFaqAccordionBlock`)**: Direct PDF downloads for datasheets, single-line diagrams, and grid-code certificates + `1fr : 2fr` FAQ accordion.
7. **EPC Project Sizing & RFQ (`RfqInquiryFormBlock`)**: `#063729` dual-column conversion band supporting load-profile / single-line diagram PDF uploads.

## 6. Anti-Slop & Compliance Rules
- **No Generic Petrochemical Navy or Neon-Green Slop**: Strictly distinguish from `#102C3C` oil-and-gas valve themes and avoid radioactive `#00FF88` neon greens that fail WCAG AA contrast.
- **No Unverified Sustainability Claims**: Only cite cycle life, round-trip efficiency, UL 9540 / IEC 62619 certifications, and deployed MWh that are verified in the tenant dossier.
- **Anti-Card-Wall Rhythm**: Alternate modular system cards with structured electrical tables, numbered hairline commissioning steps, and master-detail substation dossiers.
- **Zero Reference Copy**: Extract visual geometry and calibrated tokens only — never retain external brand names or marketing text.
- **WCAG AA Compliance**: Maintain `>= 4.6:1` contrast for solar amber `#B45309` on both white and eco-mist canvas, and `>= 15:1` for primary forest ink.
