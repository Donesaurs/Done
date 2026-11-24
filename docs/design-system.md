# Design system

Draft 1. The source of truth for every screen and every line of UI code. Tokens live in `design/tokens/` in the W3C design tokens format.

## Character

Calm, dark and warm, with one playful character. The interface stays quiet so the dino and the user's progress can be the bright spots. Green means growth and done, gold means celebration and attention, cream is the voice.

## UX rules

These apply to every screen. A screen that breaks one needs a written reason.

1. **One tap to log.** Water, a meal, a set, a finished task: one tap from Today or the widget, with undo. Never a form for something you do ten times a day.
2. **Today first.** The app opens on what matters now: the next block, what is due, habits left. Everything else is one level away.
3. **Cards, not paragraphs.** When the assistant proposes something, it shows cards with an action (Add, Skip, Move). Long text is for study guides and summaries only.
4. **One primary action per screen.** Drawn with `accent.fill`. Everything else is secondary or quiet.
5. **Undo over confirm.** Reversible actions happen at once with an undo toast. Destructive or outward actions (posting a reply, deleting history) use hold-to-confirm.
6. **Motion explains.** Things move to show where they came from or went: a logged glass fills the ring, a finished task slides into the done pile. No decorative motion. Everything respects reduced motion.
7. **Celebrate real progress.** The dino celebrates completed goals, streak milestones and a cleared day. Never for opening the app.
8. **Speak plainly.** Short sentences, the user's words ("Study for Cálculo"), no system terms. Errors say what happened and what to do next.
9. **Show where AI was used.** Anything written by the assistant carries a small mark and can be rated. Numbers and dates come from code, never from the model.
10. **Empty states teach.** An empty screen shows what will appear there and the one action to start.

## Tokens

Three layers:

- **Primitives** (`primitives.tokens.json`): raw palette, spacing, radius, type, motion. Never used directly in components.
- **Theme** (`theme.dark.tokens.json`, `theme.light.tokens.json`): roles such as `bg.surface`, `text.secondary`, `accent.fill`, `habit.water`. Components use only these.
- **Component** (later): per-component decisions when a role is not enough.

Dark is the default theme; light is designed, not inverted.

### Color roles

| Role | Use |
| --- | --- |
| `bg.canvas` / `bg.surface` / `bg.raised` / `bg.sunken` | Page, cards, sheets and popovers, wells and inputs |
| `border.subtle` / `border.strong` / `border.focus` | Dividers, control outlines, keyboard focus |
| `text.primary` / `text.secondary` / `text.muted` | Body, supporting, hints. `text.muted` only on canvas and surface |
| `accent.fill` / `accent.text` / `accent.soft` | The one primary action, links, selected states |
| `accent.celebrate` | Streaks, milestones, the period in "Done." |
| `status.success` / `warning` / `danger` | Outcomes only, never decoration |
| `habit.water` / `sleep` / `meals` / `move` / `study` | Each habit keeps its color everywhere: ring, chart, widget |

All text roles meet WCAG AA (4.5:1) on their intended backgrounds in both themes.

### Type

- Display: **Fredoka** (rounded, matches the logo) for titles and big numbers.
- Body: **Figtree** for everything else.
- Mono: **JetBrains Mono** for code in work summaries.

| Token | Size / line | Use |
| --- | --- | --- |
| `type.number` | 48 / 52 | The one big number on a card (1.75 L) |
| `type.display` | 34 / 40 | Screen titles on Today and Review |
| `type.headline` | 26 / 32 | Section headers |
| `type.title` | 20 / 26 | Card titles |
| `type.body-lg` | 17 / 24 | Study guides, chat |
| `type.body` / `type.body-strong` | 15 / 22 | Default |
| `type.label` | 13 / 18 | Buttons, chips, tabs |
| `type.caption` | 12 / 16 | Timestamps, units |

Numbers use tabular figures.

### Space, radius, size

- Spacing on a 4 px grid: 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.
- Radius: 6 chips, 10 controls, 14 cards, 20 sheets, 28 hero cards, pill for toggles and tags.
- Touch targets at least 44 px.

### Motion

| Token | ms | Use |
| --- | --- | --- |
| `duration.instant` | 90 | Press feedback |
| `duration.quick` | 160 | Toggles, chips |
| `duration.base` | 240 | Cards, sheets |
| `duration.slow` | 380 | Screen transitions, ring fills |
| `duration.celebrate` | 900 | The "DOOOONE!" moment |

Easings: `standard` for most things, `enter` and `exit` for appearing and leaving, `bounce` only for the mascot and celebrations.

## Themes

Every theme is a set of values for the same roles, so components never change when the theme does.

- **Presets:** Forest (default, the brand green), Ocean, Dusk, Ember and Graphite, each with a dark and a light version.
- **Custom accent:** the user picks one color. The theme engine builds the full palette from its hue in OKLCH (canvas, surfaces, borders, accent, accent text) for both modes, then checks every text role against its background. A palette that fails AA is adjusted before it is offered.
- **Fixed across themes:** habit colors (water is always blue) and `accent.celebrate` (gold), tuned per mode for contrast.
- **Format:** a theme is a small JSON file in the W3C tokens format that only sets theme roles. Built-in and community themes use the same format.

## Mascot packs

The mascot is replaceable. A pack is a folder:

```
packs/mascots/<id>/
  mascot.json
  idle.webp   cheer.webp   celebrate.webp   sleepy.webp   curious.webp   nudge.webp
  icon.png
```

- `mascot.json` holds the name, author, license, and the file for each state. Each state can be a still image, an animated WebP or a Lottie file.
- Missing states fall back: `celebrate` to `cheer`, everything else to `idle`.
- The app icon can follow the active mascot (alternate icons on Android, the dock icon on the Mac).
- **Per area:** the user can assign a different mascot to study, work and habits; the Today screen uses the default one.
- **Dino customizer:** the built-in dino is drawn in layers (body, belly, spikes, eyes, accessories), so the user can recolor it and add accessories without drawing.
- **Community packs** are added to the repository by pull request. An automatic check validates the manifest, file types and sizes, image dimensions, and that a license is declared. Packs use their own license (Creative Commons is typical); the Done dino stays with the project.

## Components (first set)

Each component ships with these states: default, pressed, focused, disabled, loading, empty, error.

| Component | Notes |
| --- | --- |
| Button | Primary, secondary, quiet; hold-to-confirm variant |
| Icon button | 44 px target |
| Chip / Tag | Filters, categories, AI mark |
| Card | Surface container with title, body, actions |
| Habit ring | Progress ring in the habit's color, tap to log, long-press for amount |
| Quick log button | One-tap increment with undo toast |
| Timeline block | A calendar block with time, title, source (class, study, work) |
| Task row | Checkbox, title, due, source; swipe to reschedule |
| Proposal card | Assistant suggestion with Add / Change / Skip |
| Stat tile | Number, unit, trend |
| Chart | Bar (week), line (trend), heatmap (streaks) in habit colors |
| Sheet | Bottom sheet for details and forms |
| Toast | Undo and short confirmations |
| Composer | Text field with voice button for chat and quick capture |
| Mascot | Renders the active pack for the current area, see Mascot packs |
| Empty state | Mascot pose, one line, one action |

## Mascot

States are driven by real events and rendered from the active mascot pack.

| State | When |
| --- | --- |
| Idle | Default, slow breathing |
| Cheer | A habit goal is reached |
| DOOOONE! | Every task and habit for the day is done, or a streak milestone. Full-screen burst, optional sound |
| Sleepy | Evening wrap-up |
| Curious | The assistant is working on something |
| Nudge | Something is due soon |

Celebrations are skipped under reduced motion and replaced with a still pose and a short message.

## Enforcement

The rules are checked by tools, not by memory:

- Lint rules reject color literals, raw numbers in spacing and radius, and inline styles outside the primitives package.
- Components accept token names only (`tone="water"`, `space={4}`).
- A catalog screen renders every component in every state, in both themes.
- Screenshot tests on the web build catch visual changes.
- `AGENTS.md` points coding agents to this file; the lint rules make it binding.
