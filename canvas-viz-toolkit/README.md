# canvas-viz-toolkit

A [Claude Code](https://claude.com/claude-code) skill: dependency-free canvas
building blocks for data visuals that have to run with **no CDN, no map tiles
and no charting library**.

That constraint is not hypothetical. Published Artifacts run under a Content
Security Policy that blocks every external host. Offline reports, air-gapped
dashboards and pages emailed as a single file have the same problem. In all of
them `L.map(...)` and `d3.select(...)` simply fail, and you find out late.

Everything here renders from plain arrays of numbers onto a `<canvas>`.

## What's in it

| Component | What it does |
|---|---|
| `assets/geomap.js` | World map — land dot matrix, graticule, glyph markers, pulsing live marks, great-circle route arcs, antimeridian handling, opt-in zoom/pan |
| `assets/orbit.js` | Re-rootable radial hierarchy explorer: click any node to make it the centre and re-derive the rings around it. Its own opt-in zoom/pan |
| `assets/splitter.js` | A draggable divider that resizes two panels against each other via one CSS custom property — pairs naturally with the map + orbit sitting side by side |
| `assets/canvas-core.js` | Shared plumbing — theme-aware colour reads, nearest-hit picking, an idling render loop, tooltips, halo text |
| `assets/example.html` | A complete working page using all four. Read this first |
| `scripts/world_geo.py` | Generates the land geometry (~6.5k dots, ~60KB) plus great-circle paths. No dependencies |
| `scripts/validate_palette.py` | Proves a palette is colourblind-safe. Categorical, ordinal and diverging modes. Standard library only |

Four reference docs in `references/` go deeper on each.

**Want to see it as a real, complete app before wiring your own?**
[`examples/field-watch-dashboard/`](examples/field-watch-dashboard/) is a full
situational-awareness dashboard built from these components — open
`dashboard.html` directly, no build step. Synthetic data throughout.

## Install

Clone into your Claude Code skills directory:

```bash
git clone https://github.com/digitalg8g8/canvas-viz-toolkit.git \
  ~/.claude/skills/canvas-viz-toolkit
```

It becomes available automatically. Ask for a world map, an explorable
hierarchy, or a colour-safety check and it triggers.

## Using the pieces directly

The scripts are useful on their own, with no Claude involved:

```bash
# eyeball the land mask before shipping — a polygon typo is obvious here
# and nearly invisible once the map is drawn as scattered dots
python scripts/world_geo.py --ascii

python scripts/world_geo.py --step 1.5 --out land.json

# is this palette safe on a scatter plot against a dark panel?
python scripts/validate_palette.py "#2a78d6,#eb6834,#1baf7a" \
    --mode dark --surface "#0f1520" --pairs all
```

Exit code 0 means every hard gate passed.

## The one idea worth stealing

**Whether a palette works for colourblind readers is measurable, not a matter of
taste.** Reasoning about it produces confident wrong answers.

The `--pairs` flag is the decision that matters most. Bars and lines only ever
put *neighbouring* series next to each other, so only adjacent pairs need
checking. Scatter plots, maps and radial layouts scatter their marks, so *any*
two colours can end up side by side — every pair has to clear the bar.

That difference is larger than it sounds. Exhaustively searching the bundled
8-hue reference palette on a dark surface:

| Subset size | Clean pass, all-pairs |
|---|---|
| 6 of 8 | **0 / 28** |
| 5 of 8 | **0 / 56** |
| 4 of 8 | 0 / 70 (2 in the warn band only) |
| 3 of 8 | 10 / 56 |

A palette that comfortably carries eight series in a bar chart supports **three**
on a map. Using the adjacent test for a scatter is the quiet failure mode: the
report comes back clean and the chart is still unreadable.

The same applies to the reflexive traffic-light choice for status. Red against
green measures ΔE ~7 under deuteranopia, below the target of 8 — which is why
`example.html` uses green / blue / orange-red instead.

## Status

The components are verified working in a browser: projection round-trips,
hit-testing, antimeridian splitting, orbit drill-down, and an idle render loop
that costs zero draws when nothing changes. `validate_palette.py` reproduces its
reference implementation's published figures exactly.

Zoom/pan on both the map and the orbit are verified the same way, not just
smoke-tested: the zoom-about-cursor invariant (whatever's under the pointer
stays under the pointer) measures exact — `0.0000px` drift — confirmed via the
components' own public API rather than by eyeballing a screenshot. Drag-to-pan
was verified through genuinely dispatched DOM events landing on the actual
listener-owning element (canvas, not `window` — an easy thing to get backwards
in a test and have it silently prove nothing), with the resulting screen
position checked against the CSS-to-backing-store scale factor rather than just
"no error was thrown." The splitter's `invert` handling and its persistence to
`localStorage` are verified the same way.

The evaluation suite in `evals/` is **incomplete** — the with-skill/without-skill
comparison runs were cut short and no eval has both sides finished, so there is
no benchmark evidence here yet, only absolute scores. Treat `evals/` as a set of
realistic test prompts and data, not as results.

## Licence

Not yet chosen — add one before depending on this.
