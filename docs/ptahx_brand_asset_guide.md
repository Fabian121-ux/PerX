# PtahX Brand Asset Guide

## Official Spelling

Visible product copy must use `PtahX`.

Use the exact spelling and capitalization above. Do not display legacy center lettering or unrelated product names in the UI.

## Source Files

- Official brand/wordmark source: `public/image_ux_ux/MAIN_LOGO.jpg`
- Official app icon/favicon source: `public/main_app_logo.png`
- Source archive copy: `public/brand/source/ptahx-original-reference.jpg`
- Desktop UI reference: `public/image_ux_ux/IMG-20260423-WA0067.jpg`
- Mobile/light reference: `public/image_ux_ux/IMG-20260502-WA0073.jpg`
- Dark reference: `public/image_ux_ux/IMG-20260502-WA0074.jpg`

## Logo Construction

The logo source contains a metallic infinity ribbon:

- Black/charcoal left loop.
- Gold right loop.
- Layered metallic ribbon construction.
- Central crossing structure.
- Strong symmetry and continuity symbolism.

The source JPEG contains legacy center text. Derivatives mask that text and pair the mark with a correct `PtahX` wordmark. The result remains derived from the approved source and is not a generic infinity replacement.

## Generated Assets

Run:

```bash
npm run brand:generate
```

Generated brand files:

- `public/brand/ptahx-logo.png`
- `public/brand/ptahx-logo-light.png`
- `public/brand/ptahx-logo-dark.png`
- `public/brand/ptahx-logo-horizontal.png`
- `public/brand/ptahx-logo-horizontal-light.png`
- `public/brand/ptahx-logo-horizontal-dark.png`
- `public/brand/ptahx-symbol.png`
- `public/brand/ptahx-symbol-light.png`
- `public/brand/ptahx-symbol-dark.png`
- `public/brand/ptahx-symbol-monochrome.png`
- `public/brand/ptahx-wordmark.png`
- `public/brand/ptahx-wordmark-light.png`
- `public/brand/ptahx-wordmark-dark.png`

Generated icons:

- `public/favicon.ico`
- `public/icons/favicon-16x16.png`
- `public/icons/favicon-32x32.png`
- `public/icons/apple-touch-icon.png`
- `public/icons/icon-192.png`
- `public/icons/icon-512.png`
- `public/icons/maskable-icon-192.png`
- `public/icons/maskable-icon-512.png`

## Usage

- Full/horizontal logo: public header, expanded app sidebar, admin sidebar, auth pages, offline page and footer.
- Symbol only: collapsed sidebar, mobile menu trigger, favicon, PWA icons and small app markers. Uses `main_app_logo.png` or its derivatives.
- Wordmark only: constrained horizontal spaces where the symbol would be visually redundant.

All React rendering should go through `src/components/brand-logo.tsx`.

## Colour Tokens

The primary identity is gold, white and black. Light and dark appearance share the same brand language.

- Gold action: `#d4af37` with black text; hover `#e9c65a`.
- Deep gold: `#805b0e` for readable light-mode accents and legacy white-text buttons.
- Black navigation: `#111111`.
- Light page: `#faf9f6`; surface: `#ffffff`.
- Dark page: `#101010`; surface: `#191919`; elevated: `#292929`.
- Dark accent text: `#f0cf73`.
- Green and red are reserved for semantic success and error states.

Semantic variables live in `src/app/globals.css`.

## Typography and Components

- Font: Geist Sans with Geist Mono for code-like data where needed.
- Cards: 16px base radius, subtle borders, soft shadows, compact metadata.
- Buttons: gold primary system; light/dark secondary surfaces; visible focus rings.
- Mobile: black header, visible search, padded horizontal scrollers, safe bottom navigation.

## Prohibited Logo Changes

- Reversing the black and gold sides.
- Stretching or rotating the mark.
- Replacing it with a generic infinity symbol.
- Using unrelated colours.
- Showing `PER` as the product name.
- Using the white-background JPEG directly in the interface.
- Creating a favicon with unreadable full wordmark text.
- Using any obsolete SVG or temporary icon.

## Known Limitation

The current source has text over the crossing. Generated derivatives mask the text, but minor crossing artifacts remain. A future transparent official source would allow cleaner derivatives without changing the visual identity.
