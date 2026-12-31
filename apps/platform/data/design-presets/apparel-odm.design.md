# DESIGN.md — Apparel, Textile & Accessories OEM/ODM (`apparel-odm`)

> Offline Verified B2B Design Preset · Schema v1 · Zero Reference Brand Copy
> Target Vertical: Cut-and-sew garments, knitwear, activewear, outerwear, sustainable fabrics, private-label footwear, bags, and fashion OEM/ODM ateliers.

## 1. Visual Thesis & Architectural Identity
- **Aesthetic Posture**: Editorial lookbook atelier on warm linen paper — refined display serif headings, warm ivory surfaces, deep charcoal ink, generous breathing whitespace, and a restrained burnt-terracotta focal accent.
- **Surface Mood**: `warm-editorial` (ivory paper `#FFFDF9` alternating with warm unbleached linen `#FAF7F2` and soft sandstone `#F2ECE3`).
- **Information Density**: `airy` — brand buyers and sourcing directors judge drape, stitching craft, fabric GSM/handfeel, low-MOQ flexibility, and sampling speed visually before inspecting size charts.
- **Header & Footer Shell**: `centered-editorial` or `clean-floating` atelier header (32px warm charcoal `#292524` sampling desk bar + 74px ivory `#FFFDF9` main bar with serif wordmark and pill `#9A3412` sampling CTA); `minimal-editorial` 3-column charcoal `#1C1917` footer.

## 2. Semantic Color System (OKLCH + WCAG AA Verified)
| Role | Token | Hex | OKLCH | WCAG Contrast | Usage |
| --- | --- | --- | --- | --- | --- |
| Charcoal Editorial | `--sf-primary` | `#1C1917` | `oklch(0.2161 0.0061 56.0)` | 17.49:1 vs `#FFFFFF` / 17.21:1 vs surface | Top bar, lookbook case index, footer canvas |
| Burnt Terracotta | `--sf-accent` | `#9A3412` | `oklch(0.4698 0.1430 37.3)` | 7.31:1 vs `#FFFFFF` / 6.84:1 vs canvas | Primary sampling & custom ODM pill CTA |
| Warm Stone Support | `--sf-support` | `#57534E` | `oklch(0.4444 0.0096 73.6)` | 7.63:1 vs `#FFFFFF` / 7.14:1 vs canvas | Collection counts, craft step numbers (`01`–`04`) |
| Ivory Paper | `--sf-surface` | `#FFFDF9` | `oklch(0.9945 0.0057 84.6)` | Base surface | Lookbook cards, garment spec sheets, header main bar |
| Warm Linen Canvas | `--sf-canvas` | `#FAF7F2` | `oklch(0.9771 0.0074 80.7)` | Alternating band | Fabric craft narrative, line-sheet downloads, FAQ |
| Sandstone Tint | `--sf-canvas-alt` | `#F2ECE3` | `oklch(0.9453 0.0136 78.3)` | Warm step | Sampling-to-bulk workflow band, sticky advisor sidebar |
| Charcoal Ink | `--sf-ink` | `#1C1917` | `oklch(0.2161 0.0061 56.0)` | 17.21:1 vs surface / 16.37:1 vs canvas | Display serif titles, editorial body copy |
| Warm Muted Ink | `--sf-ink-muted` | `#57534E` | `oklch(0.4444 0.0096 73.6)` | 7.51:1 vs surface / 7.14:1 vs canvas | Fabric compositions, MOQ & lead-time captions |
| Linen Hairline | `--sf-border` | `#E2D9CE` | `oklch(0.8894 0.0179 73.1)` | Structural divider | Soft warm rules, minimal catalog separators |

## 3. Typography & Editorial Scale
- **Heading Font**: `Playfair Display` (fallback: `Georgia`, serif) — high-contrast editorial serif poise, tracking `-0.02em`.
- **Body Font**: `Plus Jakarta Sans` (fallback: `Inter`, system sans) — clean contemporary readability for fabric specs and MOQ tiers.
- **Mono Font**: `IBM Plex Mono` (fallback: monospace) — `tabular-nums` on GSM weights, MOQ quantities, sampling days, and Pantone/style codes.
- **Type Scale**:
  - `H1`: `50px` / line-height `1.12` (`56px`), weight `600`, max 2 lines, generous top/bottom margin.
  - `H2`: `34px` / line-height `1.20` (`41px`), weight `600`, tracking `-0.015em`.
  - `Body`: `16px` / line-height `1.70` (`27.2px`), weight `400`; garment spec tables `14px` / `1.5`.
  - `Eyebrow`: `11.5px` uppercase sans, tracking `+0.14em`, terracotta `#9A3412`.

## 4. Hero Split Geometry & Surface Mechanics
- **Primary Hero Geometry**: `48/52` vertical-first lookbook split (`editorial-fullbleed`, `carousel-thumbs`, or `oem-dual-track` variant) — left 48% on warm linen `#FAF7F2` holds serif H1, atelier capability summary, and single pill CTA; right 52% presents sunlit vertical `4:5` garment or fabric-drape photography with zero heavy black overlays.
- **Hero Height Target**: `580px–680px` desktop height, followed by a minimalist warm-hairline 4-column atelier capability bar (MOQ, sample turnaround, monthly capacity, OEKO-TEX/BSCI/GOTS certs).
- **Border Radius**: `round` (`12px` lookbook and resource cards, `999px` pill CTA buttons and collection filter chips).
- **Card Treatment**: `flat` (unbordered warm-paper photography stages `#F5F1EB` with crisp typography underneath, avoiding heavy drop shadows or industrial boxes).
- **Media Aspect Ratio**: `4:5` portrait framing for garments & silhouettes (`object-cover` with top-weighted focal alignment); `16:10` for sewing atelier and fabric mill scenes.

## 5. B2B Conversion & Section Architecture
1. **Editorial Lookbook Hero (`HeroMetricsBlock`)**: `48/52` sunlit garment split or full-bleed atelier showcase + thin warm-rule 4-column MOQ/sampling strip.
2. **Curated Collection Gallery (`ProductShowcaseGridBlock` + `CategoryMatrixBlock`)**: Pill category toggles + 3-column `4:5` portrait lookbook cards displaying max 2 fabric/MOQ anchors (`GSM`, `MOQ`).
3. **Fabric Craft & Pattern Engineering (`MediaStoryBlock` + `FeatureHighlightsBlock`)**: `1.2fr : 1fr` editorial story band showcasing textile mills, stitch construction, dyeing, and private-label trim customization.
4. **Private-Label & Brand Co-Creation (`CaseStudiesBlock` + `BrandLogoWallBlock`)**: Master-detail `60/40` brand lookbook archive (`#1C1917` charcoal index rail) + verified client/partner mark strip.
5. **Tech Pack to Bulk Delivery (`ProcessTimelineBlock` + `FactoryProofGalleryBlock`)**: Sandstone `#F2ECE3` workflow band with unboxed numbered steps (`01` Tech Pack -> `02` Proto Sample -> `03` Fit & Lab Dip -> `04` Bulk QC) + audit-ready factory gallery (`BSCI`, `SEDEX`, `OEKO-TEX`, `GOTS`).
6. **Line Sheets & Sourcing FAQ (`ResourceDownloadsBlock` + `BuyerFaqAccordionBlock`)**: 12px PDF line-sheet/swatchbook cards + buyer sourcing FAQ accordion (MOQ, grading, private labels, freight).
7. **Sampling & Tech Pack RFQ (`RfqInquiryFormBlock`)**: Charcoal `#1C1917` dual-column inquiry band supporting Tech Pack / BOM / pattern PDF attachments.

## 6. Anti-Slop & Compliance Rules
- **Forbid Cold Heavy-Industrial Blue Templates**: Never apply `#102C3C` navy, sharp `0px` mechanical tables, or harsh neon accents to apparel & textile brands.
- **Protect Garment Photography Framing**: Always prefer `4:5` or `3:4` vertical frames for clothing rather than cropping heads/hems into `16:9` banners.
- **Authentic Craft Facts Only**: Every MOQ, fabric weight (GSM), lead time, and sustainability certificate must come verbatim from verified dossier records.
- **Zero Reference Copy**: Strip all external fashion brand names, seasonal slogans, and third-party prose; emit tokens and layout geometry only.
- **WCAG AA Compliance**: Maintain `>= 6.8:1` contrast on terracotta `#9A3412` CTAs across ivory and linen surfaces, and `>= 16:1` on primary charcoal typography.
