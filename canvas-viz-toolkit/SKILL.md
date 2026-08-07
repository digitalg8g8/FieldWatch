---
name: canvas-viz-toolkit
description: Dependency-free canvas building blocks for data visuals that must run with no CDN, no map tiles and no charting library — a dot-matrix world map with great-circle routes and opt-in zoom/pan, a re-rootable radial hierarchy explorer ("relationship orbit") with its own zoom/pan, a draggable splitter for resizing two panels against each other, and a computable colour-palette validator. Use this whenever plotting geographic points, sites, shipments or routes on a world map; building an explorable hierarchy, org tree, network or drill-down view; adding zoom/pan to either; letting a user drag-resize two panels in a layout; or choosing series colours for any chart. Especially reach for it when the page is a published Artifact, an offline or air-gapped report, an emailed dashboard, or anything under a strict Content-Security-Policy, since Leaflet, Mapbox, D3, Plotly and Chart.js all fail there. Also use it before picking chart colours at all, because it can prove a palette is colourblind-safe instead of guessing. Works against the user's own data (CSV, JSON, database rows) — ask for their data if none was supplied.
---

# Canvas viz toolkit

Building blocks for visuals that have to survive with **zero external
dependencies**: no tile server, no CDN, no charting library. Everything renders
from plain arrays of numbers on a `<canvas>`.

That constraint is not hypothetical. Published Artifacts run under a CSP that
blocks every external host. Offline reports, air-gapped dashboards, and pages
emailed as a single file have the same problem. In all of them `L.map(...)` and
`d3.select(...)` are simply unavailable, and reaching for them wastes a cycle
before you discover that.

## What's in the box

| File | What it gives you |
|---|---|
| `assets/canvas-core.js` | Theme-aware colour reads, hit-testing, an idling render loop, tooltips, halo text, great-circle paths |
| `assets/geomap.js` | World map: land dot matrix, graticule, glyph markers, pulsing "live" marks, route arcs, opt-in zoom/pan |
| `assets/orbit.js` | Re-rootable radial hierarchy explorer with transitions, breadcrumbs, opt-in zoom/pan |
| `assets/splitter.js` | A draggable divider that resizes two panels against each other via one CSS custom property |
| `assets/example.html` | A complete working page wiring all four — read this first |
| `scripts/world_geo.py` | Generates the land geometry; also `gc_points` for routes |
| `scripts/validate_palette.py` | Proves a palette is colourblind-safe. Run it; don't eyeball it |

`canvas-core.js` is required by the map, orbit and splitter. Inline the files
you need directly into the page (`<script>…</script>`) so the result stays
one file.

`examples/field-watch-dashboard/dashboard.html` is a full working app built
from these pieces — open it directly if you want to see the destination
before wiring your own.

## Start with the user's data

These components render *the user's* data. If none was supplied, ask for it
before building anything — a file path, a query, a paste. Do not invent a
dataset and present it as theirs; a plausible-looking dashboard full of made-up
records is worse than no dashboard, because it invites decisions.

If they want a demo with no data behind it, say so plainly, label it as sample
data in the UI itself, and keep the shape obviously synthetic.

Once you have real data, profile it before designing:

```bash
python -c "import pandas as pd; d=pd.read_csv('their.csv'); print(d.dtypes); print(d.head()); print(d.nunique())"
```

Then map the columns onto the roles the components need. Most datasets have
these even when the names are unrecognisable:

- **Position** — latitude/longitude, or a place name you can resolve to a
  fixed lookup table you write into the page. Never geocode over the network.
- **State** — the small categorical column that decides a mark's colour
  (status, stage, health, severity). Usually 3–5 distinct values.
- **Type** — what kind of record it is, which becomes mark *shape*, not colour.
- **Hierarchy** — the parent/child columns the orbit nests by (region → team →
  account). Any two or three categorical columns form one.
- **Magnitude** — the numeric column for sizing or for a separate bar chart.

If a role has no column, drop that encoding rather than faking it.

## The geographic map

```bash
python scripts/world_geo.py --ascii                    # sanity-check the shapes
python scripts/world_geo.py --step 1.5 --out land.json # ~6.5k dots, ~60KB
```

```js
const map = CanvasViz.createGeoMap(canvas, { land: LAND, latMax: 80, latMin: -58 });
map.draw({
  points: rows.map(r => ({ lat: r.lat, lon: r.lon, color: colorFor(r.status),
                           glyph: shapeFor(r.kind), pulse: r.isLive, id: r.id })),
  arcs:   legs.map(l => ({ path: CanvasViz.greatCircle(l.a[0], l.a[1], l.b[0], l.b[1]),
                           color: accent, alpha: .5, dash: [7, 6] }))
});
```

Two things reliably go wrong if you don't plan for them:

**Set the canvas height to match the latitude clip**, or the world comes out
stretched and everyone reads it as subtly wrong without being able to say why.
`CanvasViz.aspectFor(width, latMax, latMin)` returns the correct height —
e.g. 1600 × 613 for the default clip, not 1600 × 800.

**Colour carries at most three states on a map.** Marks are scattered, so any
pair of colours can end up adjacent — that is the all-pairs case, and past three
hues it fails colourblind separation (see below). Carry the exact category in
the *glyph* (`circle`, `ring`, `triangle`, `square`, `diamond`) and repeat it as
text in a legend or a list beside the map. Colour then adds redundancy instead
of carrying meaning alone.

Wire hover/click/zoom in one call with `map.attach({ tooltip, onSelect, zoomable: true })` —
`zoomable` is opt-in, so a map that only ever shows one fixed view doesn't
hijack the page's scroll wheel for nothing.

More detail, including hit-testing, zoom/pan and the antimeridian:
`references/geographic-map.md`.

## The relationship orbit

A radial node-link tree where **radius is relationship distance** from the node
at the centre and **angle is lineage** — children sit inside their parent's arc.
Clicking any node re-roots the layout around it. Good for ownership, lineage and
"what connects to what"; bad at comparing magnitudes, so keep quantities in bars.

```js
const orbit = CanvasViz.createOrbit(canvas, {
  root: { type: 'root', id: null, label: 'All accounts' },
  buildModel(focus) {
    if (focus.type === 'root') return {
      center: { label: 'All accounts', sub: `${rows.length} records` },
      ringLabels: ['REGION', 'OWNER', 'ACCOUNT'],
      tree: groupBy(rows, 'region').map(g => ({
        id: g.key, label: g.key, type: 'region', ref: { type: 'region', id: g.key },
        children: /* owners, each with account children */
      }))
    };
    if (focus.type === 'region') {
      const sub = rows.filter(r => r.region === focus.id);
      if (!sub.length) return null;          // record gone -> fall back to root
      return { /* … */ };
    }
  },
  onFocus: (focus, trail) => renderBreadcrumbs(trail)
});
orbit.attach({ tooltip: CanvasViz.createTooltip(wrap), zoomable: true });
orbit.rebuild();
```

The distinction that matters most: `buildModel` returns **`null`** only when the
focused record genuinely no longer exists. A record that exists but has nothing
under it in the current filter should return a model with an empty `tree` — the
orbit then shows an empty state and stays put. Collapsing both cases into "go
back to root" means filtering silently teleports the user and loses their place,
which feels like a bug even when it is deliberate.

`zoomable: true` adds wheel-zoom, drag-to-pan and keyboard shortcuts, same as
the map's — worth turning on for any orbit whose outer ring can get crowded
enough that some nodes land off-canvas with no way to reach them.

More detail, including why it stops at three rings and how its zoom differs
from the map's: `references/relationship-orbit.md`.

## Resizing two panels against each other

A map and an orbit side by side almost always want to be user-resizable —
neither one's "right" size is knowable in advance. `splitter.js` writes a
single CSS custom property; your grid decides what it controls:

```css
.row { display: grid; grid-template-columns: minmax(320px,1fr) 14px minmax(320px, var(--split-w, 480px)); }
```
```js
CanvasViz.createSplitter(handleEl, {
  container: document.querySelector('.row'), property: '--split-w',
  default: 480, min: 320, maxMargin: 340,
  invert: true,   // true when the sized panel sits to the RIGHT of the handle
});
```

Get `invert` backwards and the drag direction feels wrong from the very first
interaction — see `references/splitter.md` for exactly which value to use
where.

## Colour is computable — compute it

```bash
python scripts/validate_palette.py "#2a78d6,#eb6834,#1baf7a" \
    --mode dark --surface "#0f1520" --pairs all
```

Pick `--pairs` by what the reader's eye actually has to compare:

- `adjacent` — bars, lines, stacked segments. Only neighbours touch.
- `all` — **maps, scatter, bubble, small multiples.** Any two marks can end up
  side by side. This is far stricter, and roughly three hues is the practical
  ceiling; a fourth almost always fails.

Also `--kind ordinal` for one-hue ramps (stages, tiers) and `--kind diverging`
for two-armed scales around a neutral midpoint (sentiment, variance).

Run it against **the surface the marks actually sit on**. Results against the
wrong background are meaningless, and a palette that passes on white can fail on
a dark panel. When a check fails, re-step the colour — don't ship it and hope.

Full rules and the failure modes: `references/palette.md`.

## Theme handling

Canvas has no cascade, so a colour captured at setup survives a theme flip and
silently goes wrong. Read tokens **at draw time** via `CanvasViz.cssVar('--x')`,
and register `CanvasViz.onThemeChange(...)` to repaint. That helper covers both
routes a theme changes by — an explicit `data-theme` stamp and the OS preference
when nothing is stamped. Miss the second and canvases go stale on an OS switch,
because no mutation event ever fires.

## Running several canvases on one page

```js
CanvasViz.createLoop([
  { draw: () => map.draw(state) },                    // animates: redraw always
  { draw: orbit.draw, isDirty: orbit.isDirty }        // static: idles at zero
]).start();
```

A layer that reports `isDirty() === false` costs nothing, which is what makes it
safe to keep several live canvases on one page. Give anything with ambient
animation (a pulse, a marching dash) no `isDirty` so it redraws every frame.

## Before you call it done

Open the page and exercise it. These components are interactive, and the
failures that matter are not visible in the source:

- Hover a mark — does the tooltip appear and follow, and flip near the edges?
- Click through the orbit to a leaf and back — does the breadcrumb stay honest?
- Filter until something is empty — does it show an empty state or silently jump?
- Flip the theme — do both canvases repaint?
- If `zoomable` is on: does scroll-zoom keep the point under the cursor fixed,
  not slide away? Does drag-to-pan work, and does releasing over a mark select
  it only when you *didn't* just drag (a drag has to suppress the click after
  it)?
- If a splitter is in play: drag it to an extreme in both directions — does
  the flexible side ever get squeezed to nothing? Does the sized panel's own
  content (a square orbit canvas, a fixed-aspect map) still fit inside it?
- Check the console for errors, and confirm the page doesn't scroll sideways.

Verify these yourself rather than asking the user to check.
