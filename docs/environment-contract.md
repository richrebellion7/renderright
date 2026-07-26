# Environment Contract — RenderRight Playground

This document describes how to run the Playground fixture app and exactly what is broken in it
on purpose. It's written so a later reader (human or automated system) can act on it without
reading any component source code.

## Running the app

```
cd playground
npm install
npm run dev
```

The dev server always starts on **port 5173** (pinned explicitly in `playground/vite.config.ts`,
not left to Vite's default-port-fallback behavior). Open `http://localhost:5173`.

## Routes

| Route | Page | Description |
|---|---|---|
| `/` | Home | Navbar, Hero banner, "Featured Products" grid (first 3 products), Footer |
| `/products` | Products | Navbar, "All Products" heading, full grid (all 6 products), Footer |

## Seeded defects

The Playground contains exactly **3** intentional visual defects. Nothing else in the app should
be considered broken — any other visual issue is a regression, not an expected defect.

| # | Defect | File | Location | Where it's visible |
|---|---|---|---|---|
| 1 | **Missing product image.** The `desk-lamp` product's `imageUrl` points to `/images/desk-lamp-walnut.svg`, a file that does not exist in `public/images/`. Every other product's image file exists; this one deliberately does not. | `playground/src/data/products.ts` | The `imageUrl` field of the product with `id: "desk-lamp"` | `/products` only (desk-lamp is index 4 of 6, so it's not part of the Home page's "first 3 featured" slice). Same at both 1440px and 390px. |
| 2 | **Text overflow.** The `over-ear-headphones` product has a deliberately long name ("Premium Noise-Cancelling Wireless Headphones — Studio Edition"). Its `<h3>` is rendered with `whitespace-nowrap` and no `truncate`, `overflow-hidden`, or `line-clamp` class, and its container has no width-clipping, so the title renders on one line and visibly overflows the card's boundary. | `playground/src/components/ProductCard.tsx` | The `<h3>` element rendering `product.name` | Both `/` (it's product #2 of the featured 3) and `/products`. Same at both 1440px and 390px. |
| 3 | **Feature badge overlap (root cause: missing `flex-wrap`).** The container around the 4 feature pill badges ("New Arrivals", "Sale", "Limited Edition", "Free Shipping") uses `className="flex gap-2 px-4 py-2"` with no `flex-wrap`. At narrow widths the 4 badges don't have room to sit side by side, so they overlap each other and spill past the viewport edge instead of wrapping to a second line. | `playground/src/components/FeatureBadges.tsx` | The outer `<div>` wrapping the 4 badge `<span>`s | Mobile only (390px width). Appears on **every page**, since `FeatureBadges` is rendered inside `Navbar`. Not visible at 1440px — there's enough width for all 4 badges to fit on one line even without wrapping. |

## What is *not* a defect

- `ProductGrid` reflowing from 3 columns (desktop) → 2 (tablet) → 1 column (mobile) is normal
  responsive behavior, not a bug.
- The `Footer` component and every product other than `desk-lamp` and `over-ear-headphones`
  render cleanly at both 1440px and 390px.
