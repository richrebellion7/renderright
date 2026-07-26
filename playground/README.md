# Lumen Playground

A small, polished-looking React + Tailwind fixture app for a fictional accessories brand,
"Lumen." It exists to be a realistic, static e-commerce-style UI with a few precisely
seeded, known-location visual defects — see [`docs/environment-contract.md`](../docs/environment-contract.md)
for exactly what's broken and where.

## Stack

- React 18 + TypeScript, via Vite
- Tailwind CSS
- React Router (`react-router-dom`)

## Getting started

```
npm install
npm run dev
```

The dev server runs on `http://localhost:5173`.

## Routes

- `/` — Home page with a hero banner and 3 featured products
- `/products` — full catalog of all 6 products
