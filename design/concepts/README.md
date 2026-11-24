# Design concepts (November 2026)

Three directions for the Done. Today screen on the Mac and on Android. Open `index.html` in a browser: one tab per concept, a Dark/Light switch, a Mac mockup (1280 × 800), an Android mockup (390 × 844), the mascot treatment and a "DOOOONE!" moment. Everything is drawn with HTML, CSS, SVG filters and canvas; the only network request is Google Fonts, and the page falls back to system fonts offline. All names, numbers and dates in the mockups are example data.

Screenshots of each concept, desktop and phone, dark and light, are in `shots/`.

## References

| Reference | What it is | What we took |
| --- | --- | --- |
| "Ardia browser" | [Ardia](https://ardia.dev), a free GPL-3.0 Chromium browser for the Mac ("Arc's sidebar, Dia's polish"), source at `mantrakp04/ardia`. | The landing page is a painted meadow: thick palette-knife impasto hills, a gold sun, wildflowers, grass drawn live on a canvas, a paper ground with grain blended in soft-light, and torn paint edges made with SVG masks. The app icon is the same scene in a squircle: gold sun over two green hills. Its palette (paper, forest and sage greens, sun gold `#fbb927`) sits very close to Done's green and gold. |
| desdivj, post 2120464164854608106 | A video of a dark admin dashboard concept ("What if your admin dashboards were fun to play with?"). | Near-black panels with one pastel hero card carrying the big number, a bubble chart where size is the value, and a table-to-cards switch that morphs with blur and a staggered lift. |
| desdivj, post 2113243953197977970 | A video of a Mac menu-bar AI panel clearing large files ("One click. One question. 4.87 GB GONE!"). | Smoked translucent glass over a soft, out-of-focus bamboo wallpaper; a glow at the bottom of the panel while the assistant works; the result as one quiet line with an undo shortcut. |
| [open-bot-avatar](https://github.com/DominikScholz/open-bot-avatar) | MIT-licensed JSON spec and renderer for agent avatars. | An avatar is one SVG path in a 0 to 100 box plus an eye position; the renderer infers volume from the outline, animates states (idle, thinking, working, waiting, blocked, done) and moods, follows the pointer, offers a fluffy fur material and validates imported definitions. |

Reference images are not stored in this repository. The two X posts are videos by their author with no stated license, and Ardia's artwork is part of a GPL-3.0 project, so they are described here instead. The concept page draws its own approximations of these techniques.

## The concepts

### Meadow

Your day is a painted landscape: the sun crosses the sky as the hours pass, and the dino lives in the grass at the edge of it. Lists stay calm and paper-like; the painting and the gold sun carry the warmth.

- Type: Caprasimo (display), Figtree (body).
- Texture: SVG `feTurbulence` + `feDisplacementMap` for paint edges, `feDiffuseLighting` for brush relief, seeded canvas grass. Cards and highlights get a light rough edge; text is never filtered.
- Mascot: the brand dino rebuilt as layered SVG and painted by a filter; per-area accessories (cap, glasses, sweatband); states animate the layers.
- Risks: filter cost on large areas (prerender per theme), drifting toward a generic cream look in light mode, Skia needed on Android.

### Glasshouse

Smoked glass panels float over a soft, out-of-focus painting of leaves. One pastel mint card holds the day's main number, everything else is quiet glass, and the dino peeks out from behind panels.

- Type: Fredoka (numbers and wordmark), Onest (UI).
- Texture: canvas leaf painting in depth layers with blur, `backdrop-filter` glass at 80 to 82% opacity.
- Mascot: same layered dino, lit with a specular filter so it looks soft and slightly 3D.
- Includes a menu-bar quick capture panel.
- Risks: `backdrop-filter` battery cost on an all-day window, contrast over a busy backdrop, closest to current trends.

### Pocket Pals (the bold one)

Each area has its own small character defined as one outline plus two eyes: a dino for habits, a book for study, a mug for work. Big color blocks per area and heavy grotesque type.

- Type: Bricolage Grotesque (display), Atkinson Hyperlegible Next (body).
- Texture: flat color; optional fluffy coat via an SVG filter.
- Mascot: pals follow the open-bot-avatar contract (`body.path` + `eyes`), stacked for volume, pill eyes that blink and follow the pointer, happy arcs when done. A mascot pack is a folder of small JSON files.
- Risks: furthest from the current brand, three loud blocks in an all-day app, user-made pals need validation.

## Recommendation

Build **Meadow** as the default look, and take two parts from the others:

1. From Pocket Pals, the open-bot-avatar contract for user-made and per-area mascots. It is MIT, has no dependencies, validates imported files, and fits the planned mascot packs far better than drawing image sets for six states. The painted dino stays the brand mascot for Today and for DOOOONE!; pals cover areas, widgets and community packs.
2. From Glasshouse, the menu-bar panel and the table-to-cards morph.

Why Meadow: it is the only concept where the decoration does a job (the sky is a clock), it keeps the logo's green and gold and the dino front and center, and it does not look like other productivity apps. Its main cost, filter rendering, is solved by rendering the scene once per theme and size.

## Contrast

Every palette lives in `index.html` (`<script id="palettes">`) and is checked with the `contrast` function from `packages/core/src/theme.ts`:

```sh
bun design/concepts/check-contrast.ts
```

It checks `text.primary`, `text.secondary` and `text.muted` on `bg.canvas`, `bg.surface` and `bg.raised`, text on accent, celebrate, hero and area fills (4.5:1), and habit colors on `bg.surface` as graphics (3:1). Glass surfaces are checked after blending over the lightest and darkest backdrop color. All 130 pairs pass; the lowest text pair is 5.11:1 (Meadow light).
