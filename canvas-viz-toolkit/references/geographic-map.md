# The geographic map

`assets/geomap.js`. Requires `canvas-core.js`.

## Why a dot matrix rather than filled coastlines

The land geometry in `scripts/world_geo.py` is hand-authored low-poly polygons —
nowhere near survey accuracy. Filled and outlined, that inaccuracy reads as a
mistake. Rendered as a regular grid of dots, the same geometry reads as a
deliberate stylisation, and nobody expects a dot matrix to resolve a coastline.
The constraint becomes the aesthetic.

It also compresses well. At `--step 1.5` the whole world is ~6,500 dots (~60KB
of JSON as a flat `[lon, lat, lon, lat, …]` array), which inlines comfortably
into a single-file page.

## Getting the geometry

```bash
python scripts/world_geo.py --ascii                     # ALWAYS check this first
python scripts/world_geo.py --step 1.5 --out land.json
```

Run `--ascii` before shipping. A mistyped polygon vertex is glaring in the ASCII
render and nearly invisible once the map is a field of scattered dots.

To add or fix a landmass, edit the `LAND` dict (filled) or `HOLES` dict
(subtracted — inland seas like the Caspian and Hudson Bay that would otherwise
render as land). Rings are `(lon, lat)` and need no closing vertex.

## Aspect ratio

Plate-carrée is linear in both axes, so degrees must stay square:

```js
canvas.height = CanvasViz.aspectFor(canvas.width, 80, -58);   // 1600 -> 613
```

Getting this wrong is the single most common mistake with this component. A
1600×800 canvas over a 138° latitude clip stretches everything ~30% vertically.
Nobody articulates *why* it looks off; they just distrust the map.

The default clip (80°N to 58°S) drops Antarctica and the empty high Arctic,
which is almost always right — they consume a third of the height and carry no
data.

## The antimeridian

A great circle from San Francisco to Tokyo crosses ±180°. Longitude jumps from
+179 to −179, and a naive `lineTo` draws a horizontal line back across the whole
map. `geomap.js` splits any arc segment that jumps more than half the canvas
width, which is why routes are passed as point paths rather than endpoints.

If you compute paths yourself, use `CanvasViz.greatCircle(lat1, lon1, lat2, lon2)`
or `world_geo.gc_points(...)` — both return dense `[[lat, lon], …]` paths.

Straight lines between distant cities are also just wrong. Real routes bow
toward the pole; London→Tokyo peaks near 71°N.

## Encoding: colour is worth three states, shape carries the rest

Map marks scatter, so any two can end up adjacent. That is the **all-pairs**
case for colourblind separation, and it is much stricter than the adjacent-only
case that bars and lines get. Three hues is the practical ceiling.

So split the encoding:

- **Colour** → a coarse 3-state posture (`live` / `deployed` / `at rest`,
  or `critical` / `warning` / `ok`). Validate with `--pairs all`.
- **Glyph** → the exact category: `circle`, `ring`, `triangle`, `square`,
  `diamond`.
- **Text** → repeat both in a legend and in a list beside the map. That list
  doubles as the accessible alternative to a canvas, which is otherwise opaque
  to screen readers — give the canvas an `aria-label` pointing at it.

Reserve the pulse (`pulse: true`) for genuinely live marks. If everything
pulses, nothing does.

## Hit-testing, hover and click in one call

```js
map.attach({
  tooltip: CanvasViz.createTooltip(canvas.parentElement),
  onSelect: p => p && selectRecord(p.id),
});
```

`attach()` wires mousemove/hover/tooltip and click for you, built on `pick()`
underneath. `pick()` stays exposed as the low-level primitive — reach for it
directly if your hover/click semantics don't fit the callback shape (or see
the manual-wiring pattern it replaces):

```js
canvas.addEventListener('mousemove', e => {
  const p = map.pick(e);           // the point object, or null
  canvas.style.cursor = p ? 'pointer' : 'crosshair';
  p ? tip.show(e, `<b>${p.label}</b>`) : tip.hide();
});
```

`pick` scales client coordinates into the backing store (a canvas is usually
`width:100%` with a fixed internal size) and returns the **nearest** hit within
its radius, not the first. With overlapping marks, first-hit picking makes
whichever mark is drawn on top unreachable wherever it overlaps a neighbour.

Hit radius is deliberately larger than the drawn mark. A 5px dot is unhittable
by hand; the picker uses `max(9, r + 5)`.

## Zoom and pan

Both are opt-in — pass `zoomable: true` to `attach()`:

```js
map.attach({ tooltip: tip, zoomable: true, onChange: paintZoomLabel });
document.getElementById('zoomIn').onclick = () =>
  map.zoomAbout(canvas.width / 2, canvas.height / 2, 1.25);
```

Leaving `zoomable` off (the default) means a map embedded in a page that
scrolls normally doesn't hijack the wheel, and doesn't grab a `tabindex` it
has no use for — most maps that only ever show one fixed view don't need
either.

`zoomAbout(px, py, factor)` zooms about a **fixed screen point** — the cursor
under a wheel event, or the canvas centre for a button — so whatever the
reader was looking at stays under the pointer. Zooming about the origin
instead makes the thing under the cursor slide away as they scroll, which is
the single most common way a hand-rolled zoom feels broken. `resetZoom()`
returns to zoom 1 (the whole world visible, which is also `zoomMin` — you
cannot zoom out further, since the whole world already fits). `getZoom()`
reads the current level, for a "137%" label.

Panning is clamped so the zoomed map always **fully covers the canvas** — you
can reveal a different part of the world, never a blank edge. That clamp is
the reason a map can't zoom out below 1: at any zoom less than 1 the world
would be smaller than the canvas, and there would be no pan position that
covers it. `world_geo.py`'s land dots stay on their original fixed
lat/lon grid at any zoom, so deep zoom spreads the same dots further apart
rather than resolving new coastline detail — expected, given the geometry
is deliberately low-poly to begin with (see above).

## Co-located marks

Two records in the same city land on the same pixel and one becomes
unselectable. Either jitter positions slightly at data-prep time
(`±0.9°` reads as natural spread at world zoom), or cluster them into one mark
labelled with a count and expand on click. Jitter is fine for presence; it is
not fine if the user might read exact positions.

## Options reference

```js
CanvasViz.createGeoMap(canvas, {
  land: [],                  // flat [lon,lat,...] from world_geo.py
  latMax: 80, latMin: -58,   // clip; must match the canvas aspect
  graticule: 30,             // degree spacing, or 0 for none
  dotScale: 520,             // larger -> smaller land dots
  tokens: { surface:'--surface', land:'--land', graticule:'--graticule',
            axis:'--line', accent:'--accent' }
});
```

`draw(state)` takes `{points, arcs}` fresh on every call, so the caller keeps a
single source of truth and the map can never hold a stale copy of the data.

- **point**: `{lat, lon, color, glyph, size, pulse, selected, ...}` — any extra
  fields come back from `pick()`.
- **arc**: `{path, color, alpha, width, dash}`.
