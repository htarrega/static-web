# conceptos

The **Conceptos** site ("You can't ask your AI for what you don't know"): a
visual glossary of words worth knowing in order to ask an AI for things.
Everything is in English (page, concepts, code, docs); only the name stays
Spanish. No Spanish anywhere else, aliases included. It uses the same visual system as the `ai-and-narrative` workshop
(`tokens.css` is a copy of its tokens).

## Run locally

    node conceptos/server.mjs        # http://localhost:8787  (PORT=… to change)

A server is required: the page loads `concepts.json` with `fetch`, which does
not work from `file://`.

## Layout

| File | What it is |
|---|---|
| `concepts.json` | **All content**: categories and concepts. The only file to touch to change text |
| `doodles/*.svg` | Optional drawings, one per concept |
| `index.html`, `styles.css`, `app.js` | The page. Renders whatever is in `concepts.json` |
| `daily.html` | "Noted, thanks" page behind the daily-email interest button |
| `concepts.mjs` | CLI: add, remove, validate |
| `server.mjs` | Local preview server (static files only) |
| `lib.mjs` | Load, validate and save, shared by the two above |

`server.mjs` only serves the page files (allow-list). The live site serves the whole folder (GitHub Pages), which is fine: the repo is public.

## A concept

```jsonc
{
  "id": "unreliable-narrator",             // unique slug; used in the URL: #c/unreliable-narrator
  "term": "Unreliable narrator",
  "category": "narrator-voice",       // id of an existing category
  "aliases": ["untrustworthy narrator"], // optional; also searched
  "short": "The one telling the story can't be trusted.",   // ≤ 90 chars; searched, not shown
  "definition": "Two or three sentences.",
  "doodle": "unreliable-narrator.svg",       // optional, in doodles/
  "added": "2026-12-05"
}
```

To pin the concept of the day on a date, add it to `featured` at the top level of
`concepts.json`: `"featured": { "2026-12-05": "separation-of-concerns" }`. Other
days follow the rotation.

Each category has a `slot` (1–4): which of the four category colours (`--cat1`…`--cat4`) it uses.

## Adding a word (you or an agent)

    node conceptos/concepts.mjs add --term "Free indirect speech" --category narrator-voice \
      --short "The narrator slips into a character's voice." \
      --definition "Third-person narration that takes on a character's thoughts and words without quotes…" \
      --aliases "free indirect discourse"

Or edit `concepts.json` by hand and run:

    node conceptos/concepts.mjs check

`add` and `remove` validate before writing: if anything is wrong,
the file is left untouched.

## Suggestions

The "Suggest a word" form has no backend: sending it opens the visitor's email
app with a message to hugo@htarrega.me (`MAIL` in `app.js`), subject
`Conceptos: <word>`. Read it, and add the word with `concepts.mjs add` if it
belongs.

## Daily email: measuring interest first

It isn't built. The band's "I want this" button opens `daily.html`, a thank-you
page, and each visit to it counts as one vote in Cloudflare Web Analytics:

    node conceptos/analytics.mjs pages     # look for /conceptos/daily.html

If enough people click, build it (subscribers, provider, daily send); if not,
drop the band.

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

The daily-email band and the footer are on every page. It links out to htarrega.me; htarrega.me does not link here.

## Colours

`tokens.css` holds the palette ("cobalt": cobalt and tangerine with lilac and
mint, chosen 2026-12-05) as semantic roles: every fill has its own text colour
(`--top` / `--on-top`, `--cat1` / `--on-cat1`…). Keep each pair at WCAG AA
(≥ 4.5:1). Doodles are inlined by `app.js`, so their strokes (`--ink`) and fills
(`--d0`…`--d4`) follow the tokens.

## Analytics (Cloudflare Web Analytics, already on)

Cookie-free page-view counting, queried from the terminal: no dashboard needed.
htarrega.me has Web Analytics with **automatic setup**: Cloudflare injects the
beacon into every HTML page it serves, these included. Don't add a beacon
script to the pages, or every view counts twice.

To query it, create an API token with *Account › Account Analytics › Read* and
put it in `conceptos/.env.analytics` (gitignored):

    CF_API_TOKEN=…
    CF_ACCOUNT_ID=d29e9375031f8a9ac1a7cd64eb2abee0
    # site tag: Web Analytics › htarrega.me › Manage site
    CF_SITE_TAG=…

Then you, or an agent, can ask:

    node conceptos/analytics.mjs summary --days 30   # views and visits per day
    node conceptos/analytics.mjs pages               # most viewed paths
    node conceptos/analytics.mjs referrers | countries | devices

`summary`, `pages` and `referrers` were checked against the live API on
2026-12-05. If a query ever errors, run `node conceptos/analytics.mjs schema`.

Caveat:
- Pages are hash routes (`#/c/kerning`). Cloudflare most likely records only
  the path (`/conceptos/`), so per-concept counts probably won't show up. If
  they're wanted, the fix is either path-based URLs or our own small Worker +
  D1 counter.
