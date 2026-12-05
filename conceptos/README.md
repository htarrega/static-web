# conceptos

The **Conceptos** site ("You can't ask your AI for what you don't know"): a
visual glossary of words worth knowing in order to ask an AI for things.
Everything is in English (page, concepts, code, docs); only the name stays
Spanish. No Spanish anywhere else, aliases included. It uses the same visual system as the `ai-and-narrative` workshop
(`tokens.css` is a copy of its tokens).

## Run locally

    node conceptos/server.mjs        # http://localhost:8787  (PORT=… to change)

A server is required: the page loads `concepts.json` with `fetch`, which does
not work from `file://`. Proposals are only received while `server.mjs` runs.

## Layout

| File | What it is |
|---|---|
| `concepts.json` | **All content**: categories and concepts. The only file to touch to change text |
| `doodles/*.svg` | Optional drawings, one per concept |
| `index.html`, `styles.css`, `app.js` | The page. Renders whatever is in `concepts.json` |
| `concepts.mjs` | CLI: add, validate, review proposals |
| `server.mjs` | Local server: serves the site, accepts `POST /api/propose` |
| `lib.mjs` | Load, validate and save, shared by the two above |
| `inbox/pending.json` | Received proposals. **Gitignored**: the repo is public and proposals may carry names |

`server.mjs` only serves the page files (allow-list), never the tooling or the inbox.

## A concept

```jsonc
{
  "id": "low-angle-shot",             // unique slug; used in the URL: #c/low-angle-shot
  "term": "Low-angle shot",
  "category": "camera",               // id of an existing category
  "aliases": ["contrapicado"],        // optional; also searched
  "short": "The camera looks up from below.",   // ≤ 90 chars, shown on the concept page above the definition (tiles show only the word)
  "definition": "Two or three sentences.",
  "doodle": "low-angle-shot.svg",       // optional, in doodles/
  "added": "2026-12-05"
}
```

Each category has a `slot` (1–4): which of the four category colours (`--cat1`…`--cat4`) it uses.

## Adding a word (you or an agent)

    node conceptos/concepts.mjs add --term "Overhead shot" --category camera \
      --short "The camera looks straight down." \
      --definition "A shot taken vertically, from directly above…" \
      --aliases "top shot, bird's-eye view, plano cenital"

Or edit `concepts.json` by hand and run:

    node conceptos/concepts.mjs check

`add`, `accept` and `remove` validate before writing: if anything is wrong,
the file is left untouched.

## Reviewing proposals

The "Missing a word?" form writes to `inbox/pending.json`.
Nothing is published automatically:

    node conceptos/concepts.mjs pending
    node conceptos/concepts.mjs accept 3 --category camera --short "…"   # fill in what is missing
    node conceptos/concepts.mjs reject 4

The form has a honeypot field and a 5-second per-IP limit.

## Doodles

Only when they really help: visual concepts (shots, composition, typography).
Narrative concepts are explained fine in words. Style:

- SVG, `viewBox="0 0 240 160"`, black stroke, `stroke-width="3"`, round caps and joins.
- At most one or two fills from the palette (`#FFEB3B`, `#FF5252`, `#2196F3`, `#4CAF50`).
- A `<title>` describing the drawing in one sentence (accessibility).
- Simple, hand-drawn-looking shapes: stick figures, no detail.

## Pages

One `index.html`, a small hash router in `app.js`. Static copy for each page
lives in a `<template id="t-…">` in `index.html`; lists come from `concepts.json`.

| URL | Page |
|---|---|
| `#/` | Home: title, search with live matches, concept of the day, the categories |
| `#/categories` | Every category with its concepts |
| `#/category/<id>` | One category |
| `#/c/<id>` | One concept: definition, doodle, prev/next inside its category |
| `#/az?q=…&cat=…` | Alphabetical index with search and category filter |
| `#/suggest?term=…` | Suggestion form |

The daily-email band and the footer are on every page.

## Colours

`tokens.css` holds the palette ("cobalt": cobalt and tangerine with lilac and
mint, chosen 2026-12-05) as semantic roles: every fill has its own text colour
(`--top` / `--on-top`, `--cat1` / `--on-cat1`…). Keep each pair at WCAG AA
(≥ 4.5:1). Doodles are inlined by `app.js`, so their strokes (`--ink`) and fills
(`--d0`…`--d4`) follow the tokens.

## Analytics (Cloudflare Web Analytics, ready but off)

Cookie-free page-view counting, queried from the terminal: no dashboard needed.
Off until the site is published. To switch it on:

1. Cloudflare dashboard › Web Analytics › add the site (htarrega.me). Copy the
   **site token** (for the beacon) and the **site tag**.
2. Paste the token into `CF_BEACON_TOKEN` at the top of `app.js`. The beacon
   never loads on localhost.
3. Create an API token with *Account › Account Analytics › Read*, and put it in
   `conceptos/.env.analytics` (gitignored):

       CF_API_TOKEN=…
       CF_ACCOUNT_ID=…
       CF_SITE_TAG=…

Then you, or an agent, can ask:

    node conceptos/analytics.mjs summary --days 30   # views and visits per day
    node conceptos/analytics.mjs pages               # most viewed paths
    node conceptos/analytics.mjs referrers | countries | devices

Caveats, unverified until there is a token:
- The GraphQL field names in `analytics.mjs` were written from memory. If a
  query errors, run `node conceptos/analytics.mjs schema` and fix them.
- Pages are hash routes (`#/c/kerning`). Cloudflare most likely records only
  the path (`/conceptos/`), so per-concept counts probably won't show up. If
  they're wanted, the fix is either path-based URLs or our own small Worker +
  D1 counter.

## Not done yet

- **Daily concept by email**: the form exists but stores and sends nothing.
  Needs a backend (e.g. a Worker + D1 like the workshop's) and a mail provider.
- **Proposals in production**: GitHub Pages does not run `server.mjs`. Before
  publishing, move `POST /api/propose` to a Worker and point
  `window.CONCEPTOS_API` at it.
- **Content**: the 12 current concepts are placeholders until the real list arrives.
