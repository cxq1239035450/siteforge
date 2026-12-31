# DESIGN.md — Precision Optics & Semiconductor Metrology (`optics-semiconductor`)

> Offline Verified B2B Design Preset · Schema v1 · Zero Reference Brand Copy
> Target Vertical: Optical lenses, laser systems, machine-vision optics, spectrometers, wafer inspection metrology, fiber-optic components, and precision electronic instruments.

## 1. Visual Thesis & Architectural Identity
- **Aesthetic Posture**: Calibrated laboratory metrology bench — obsidian dark instrument framing paired with crisp cool-white specification surfaces, precision cobalt focal controls, and optical-cyan calibration indicators.
- **Surface Mood**: `dark-tech` accent bands anchored by clean `industrial-grid` lab-white reading surfaces for glare-free optical specification inspection.
- **Information Density**: `balanced` — optical engineers require immediate visibility into wavelength band (`nm`), numerical aperture (`NA`), wavefront error (`λ`), repeatability (`μm`), and cleanroom assembly grade.
- **Header & Footer Shell**: `split-enterprise` header (32px obsidian `#090E1A` lab engineering strip + 68px white navigation bar with mono brand mark `BRAND // OPTICS` and `#1D4ED8` 6px technical consultation CTA); `enterprise-4col` obsidian `#070B14` footer.

## 2. Semantic Color System (OKLCH + WCAG AA Verified)
| Role | Token | Hex | OKLCH | WCAG Contrast | Usage |
| --- | --- | --- | --- | --- | --- |
| Obsidian Base | `--sf-primary` | `#0B1120` | `oklch(0.1802 0.0325 266.6)` | 18.83:1 vs `#FFFFFF` | Dark lab showcase bands, case index rail, footer |
| Calibrated Cobalt | `--sf-accent` | `#1D4ED8` | `oklch(0.4882 0.2172 264.4)` | 6.70:1 vs `#FFFFFF` / 6.19:1 vs canvas | Primary technical consultation CTA, active focus rings |
| Optical Cyan | `--sf-support` | `#0E7490` | `oklch(0.5198 0.0936 223.1)` | 5.36:1 vs `#FFFFFF` / 4.95:1 vs canvas | Wavelength tags, calibration step numbers, count badges |
| Lab Surface | `--sf-surface` | `#FFFFFF` | `oklch(1.0000 0.0000 0.0)` | Base surface | Optical spec sheets, instrument cards, comparison grids |
| Lab Canvas | `--sf-canvas` | `#F4F6FA` | `oklch(0.9728 0.0057 264.5)` | Alternating band | Application environments, datasheet & FAQ sections |
| Instrument Tint | `--sf-canvas-alt` | `#EBF0F7` | `oklch(0.9534 0.0108 256.7)` | Subtle elevation | Coating/calibration process band, sticky spec sidebar |
| Primary Ink | `--sf-ink` | `#0F172A` | `oklch(0.2077 0.0398 265.8)` | 17.85:1 vs surface / 16.50:1 vs canvas | Headings, body copy, optical specification tables |
| Muted Ink | `--sf-ink-muted` | `#475569` | `oklch(0.4455 0.0374 257.3)` | 7.58:1 vs surface / 7.00:1 vs canvas | Optical units, tolerance notes, secondary captions |
| Calibration Hairline | `--sf-border` | `#D5DCE6` | `oklch(0.8921 0.0157 257.2)` | Structural divider | 1px instrument dividers, bento grid rules |

## 3. Typography & Metrology Scale
- **Heading Font**: `Sora` (fallback: `Space Grotesk`, system sans) — geometric laboratory precision, tracking `-0.03em`.
- **Body Font**: `Inter` (fallback: system sans) — high clarity for technical whitepapers and wavelength tables.
- **Mono Font**: `JetBrains Mono` (fallback: monospace) — mandatory `tabular-nums` for `nm`, `μm`, `mW`, `dB`, and ISO cleanroom metrics.
- **Type Scale**:
  - `H1`: `46px` / line-height `1.14` (`52.5px`), weight `600`, max 2 lines.
  - `H2`: `30px` / line-height `1.22` (`36.6px`), weight `600`, tracking `-0.025em`.
  - `Body`: `16px` / line-height `1.62` (`26px`), weight `400`; optical parameter rows `13.5px`–`14px` mono-aligned.
  - `Eyebrow`: `11.5px` uppercase mono, tracking `+0.12em`, optical cyan `#0E7490`.

## 4. Hero Split Geometry & Surface Mechanics
- **Primary Hero Geometry**: `50/50` clean lab split bench (`split`, `bento-showcase`, or `catalog-search` variant) — left 50% renders high-contrast headline, optical precision eyebrow, and cobalt consultation CTA; right 50% frames crisp optical hardware or beam-path photography on an unobstructed `#F8FAFC` / `#0B1120` calibrated stage.
- **Hero Height Target**: `540px–620px` desktop height, paired with a 4-column 1px-ticked monospace calibration metrics bar underneath.
- **Border Radius**: `soft` (`6px` instrument cards, `6px` CTA buttons, `8px` technical PDF datasheet cards).
- **Card Treatment**: `bordered` (`1px solid #D5DCE6`, crisp architectural alignment, optional subtle `bento` asymmetry on hero/ecosystem band).
- **Media Aspect Ratio**: `4:3` instrument photography; `16:9` cleanroom metrology and interferometry inspection visuals.

## 5. B2B Conversion & Section Architecture
1. **Calibrated Split Hero (`HeroMetricsBlock`)**: `50/50` bench layout + 4-column monospace metric strip (wavelength coverage, flatness tolerance, cleanroom class, QA certs).
2. **Wavelength & Series Comparison (`ComparisonMatrixBlock` + `CategoryMatrixBlock`)**: Parametric matrix letting engineers filter by spectral range, focal length, interface mount, or inspection resolution.
3. **Precision Instrument Lineup (`ProductShowcaseGridBlock`)**: 3-column 6px precision cards displaying max 2 verified optical specs per card + direct Datasheet & Engineering Quote links.
4. **Semiconductor & Photonics Applications (`CaseStudiesBlock`)**: Master-detail `60/40` verification dossier with `#0B1120` obsidian selector rail (`01 / N`) highlighting validated fab/lab outcomes.
5. **Optical Coating, Metrology & QA Lab (`ProcessTimelineBlock` + `FactoryProofGalleryBlock`)**: Asymmetric `1fr : 1.15fr` optical manufacturing split + dark obsidian `#0B1120` metrology lab authority band (high-contrast white ink `#F8FAFC`).
6. **Datasheets, Optical Drawings & Technical FAQ (`ResourceDownloadsBlock` + `BuyerFaqAccordionBlock`)**: PDF/Zemax/STEP document cards + `1fr : 2fr` technical FAQ accordion.
7. **Optical Engineering RFQ (`RfqInquiryFormBlock`)**: Obsidian `#0B1120` dual-column inquiry band supporting optical drawing/STEP specification upload.

## 6. Anti-Slop & Compliance Rules
- **No Cyberpunk / Neon Glow Clichés**: Strictly forbid neon cyan glow drop-shadows, purple laser gradients, or decorative dark-mode fog; precision optics communicate trust through measured contrast and hairline grids.
- **Distinct from Heavy Valves**: Never reuse `#102C3C` navy or `#C13922` iron-red valve aesthetics; maintain obsidian + cobalt + optical cyan separation.
- **Zero Unverified Specs**: Never fabricate wavelength ranges, MTF curves, or ISO cleanroom numbers outside the tenant dossier.
- **Zero Reference Copy**: Extract only computed color, scale, radius, and geometry tokens — never store reference page prose or slogans.
- **WCAG AA Guarantee**: Enforce `>= 4.5:1` on cobalt buttons (`#1D4ED8` vs `#FFFFFF` = `6.70:1`) and `>= 14:1` on obsidian dark-band white typography.
